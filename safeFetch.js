// SSRF guard and the guarded page fetch. The server requests URLs that users type in, so it must
// never be steered to an internal address:
// - only http(s), and only public addresses (IPv4 and IPv6, including IPv4 written as IPv6);
// - DNS is resolved once, checked, and the connection goes to exactly the checked addresses, so a
//   name that resolves differently a moment later (DNS rebinding) cannot get through;
// - redirects are followed by hand and every hop is checked again.
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const blocked4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blocked4.addSubnet(net, bits, "ipv4");

// IPv6 is an allow-list: only global unicast (2000::/3). That leaves out loopback, link-local, private,
// multicast and IPv4-mapped addresses. Ranges inside it that embed an IPv4 address (Teredo, 6to4) or
// are documentation-only are blocked.
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const blocked6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) blocked6.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !blocked4.check(address, "ipv4");
  if (family === 6) return global6.check(address, "ipv6") && !blocked6.check(address, "ipv6");
  return false;
}

// Checks a URL and returns { url, addresses }: the public addresses its host resolved to. Throws otherwise.
export async function resolveSafe(raw, { lookup = dnsLookup, isAllowed = isPublicAddress } = {}) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid URL");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only http:// and https:// URLs are allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  if (family) {
    if (!isAllowed(host)) throw new Error("Requests to private/internal IP addresses are not allowed");
    return { url, addresses: [{ address: host, family }] };
  }
  let addresses;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname: ${host}`);
  }
  if (!addresses.length) throw new Error(`Could not resolve hostname: ${host}`);
  if (addresses.some((a) => !isAllowed(a.address))) throw new Error(`Hostname ${host} resolves to a private/internal address`);
  return { url, addresses };
}

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; QAFrameworkGenerator/1.0)",
  Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
  "Accept-Encoding": "gzip, deflate, br",
};
const DECODERS = { gzip: zlib.createGunzip, "x-gzip": zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };

// A `lookup` for net/http that answers with addresses that were already checked, never asking DNS again.
export const pinnedLookup = (addresses) => (_host, opts, cb) =>
  (opts.all ? cb(null, addresses) : cb(null, addresses[0].address, addresses[0].family));

function requestOnce({ url, addresses }, signal) {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === "https:" ? https : http).get(url, { agent: false, lookup: pinnedLookup(addresses), signal, headers: HEADERS }, resolve);
    req.on("error", reject);
  });
}

// Reads at most maxBytes of the DECODED body, so a small compressed response cannot expand without limit.
function readCapped(res, maxBytes) {
  return new Promise((resolve, reject) => {
    const encoding = String(res.headers["content-encoding"] || "identity").toLowerCase().trim();
    const decoder = DECODERS[encoding]?.();
    if (!decoder && encoding !== "identity") {
      res.destroy();
      return reject(new Error("Unsupported content encoding"));
    }
    const body = decoder ? res.pipe(decoder) : res;
    const chunks = [];
    let total = 0;
    let done = false;
    const settle = (error) => {
      if (done) return;
      done = true;
      res.destroy();
      decoder?.destroy();
      error ? reject(error) : resolve(new TextDecoder().decode(Buffer.concat(chunks)));
    };
    body.on("data", (chunk) => {
      if (done) return;
      const part = chunk.subarray(0, maxBytes - total);
      chunks.push(part);
      total += part.length;
      if (total >= maxBytes) settle();
    });
    body.on("end", () => settle());
    body.on("error", settle);
    res.on("error", settle);
    res.on("close", () => { if (!res.complete) settle(new Error("Connection closed early")); });
  });
}

// `lookup` and `isAllowed` can be replaced in tests.
export async function fetchPageSafely(targetUrl, { timeoutMs = 8000, maxBytes = 200_000, maxRedirects = 5, lookup, isAllowed } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  let next = targetUrl;
  for (let hop = 0; ; hop++) {
    const target = await resolveSafe(next, { lookup, isAllowed });
    signal.throwIfAborted();
    const res = await requestOnce(target, signal);
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
      res.destroy();
      if (hop >= maxRedirects) throw new Error("Too many redirects");
      next = new URL(res.headers.location, target.url).toString();
      continue;
    }
    return readCapped(res, maxBytes);
  }
}
