// Hosted mode (public website) and the SSRF-guarded fetch. No dependencies needed.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import zlib from "node:zlib";
import { isHosted, hostedConfig } from "../hosted.js";
import { isPublicAddress, resolveSafe, fetchPageSafely } from "../safeFetch.js";
import { chromiumSandbox } from "../pageRender.js";
import { securityHeaders } from "../middleware/securityHeaders.js";

const OK = { QAFG_HOSTED: "true", QAFG_PUBLIC_ORIGIN: "https://qa.example.com/", QAFG_TRUST_PROXY: "1" };

test("hosted: off by default, and a typo is an error rather than local mode", () => {
  assert.equal(isHosted({}), false);
  assert.equal(isHosted({ QAFG_HOSTED: "false" }), false);
  assert.equal(isHosted({ QAFG_HOSTED: " TRUE " }), true);
  for (const v of ["1", "yes", "ture"]) assert.throws(() => isHosted({ QAFG_HOSTED: v }), /QAFG_HOSTED/);
});

test("hosted: an incomplete or insecure setup does not start", () => {
  assert.deepEqual(hostedConfig(OK), { hosted: true, publicOrigin: "https://qa.example.com", trustProxy: 1 });
  assert.equal(hostedConfig({ ...OK, QAFG_PUBLIC_ORIGIN: "http://localhost:3001" }).publicOrigin, "http://localhost:3001");
  for (const o of [undefined, "", "qa.example.com", "http://qa.example.com", "ftp://qa.example.com"]) {
    assert.throws(() => hostedConfig({ ...OK, QAFG_PUBLIC_ORIGIN: o }), /QAFG_PUBLIC_ORIGIN/);
  }
  for (const h of [undefined, "", "true", "-1", "10"]) assert.throws(() => hostedConfig({ ...OK, QAFG_TRUST_PROXY: h }), /QAFG_TRUST_PROXY/);
});

test("hosted: Chromium's sandbox is on unless switched off explicitly", () => {
  assert.equal(chromiumSandbox({}), false);
  assert.equal(chromiumSandbox(OK), true);
  assert.equal(chromiumSandbox({ ...OK, QAFG_CHROMIUM_SANDBOX: "maybe" }), true);
  assert.equal(chromiumSandbox({ ...OK, QAFG_CHROMIUM_SANDBOX: "off" }), false);
});

test("hosted: the page may only talk to its own origin", () => {
  const headers = {};
  securityHeaders({ hosted: true })({}, { setHeader: (k, v) => (headers[k] = v), removeHeader() {} }, () => {});
  assert.match(headers["Content-Security-Policy"], /connect-src 'self';/);
  assert.ok(headers["Strict-Transport-Security"]);
});

test("SSRF: internal addresses are refused in every notation", async () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "fe80::1", "fd00::1", "fc00::1", "ff02::1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "nope", ""]) {
    assert.equal(isPublicAddress(a), false, a);
  }
  for (const a of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "2a00:1450:4001:81b::200e"]) assert.equal(isPublicAddress(a), true, a);
  // URL parsing turns the odd spellings into an address before the check.
  for (const u of ["http://[::1]:3001/", "http://[::ffff:127.0.0.1]/", "http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "file:///etc/passwd", "nonsense"]) {
    await assert.rejects(resolveSafe(u), undefined, u);
  }
  // One internal address among public ones is enough to refuse the name.
  const lookup = async () => [{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.1", family: 4 }];
  await assert.rejects(resolveSafe("http://mixed.test/", { lookup }), /private\/internal/);
});

// A local server stands in for the internet: "public.test" resolves to 127.0.0.1, which the test allows.
async function withServer(handler, run) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  let lookups = 0;
  const lookup = async (host) => {
    lookups++;
    if (host === "public.test") return [{ address: "127.0.0.1", family: 4 }];
    if (host === "internal.test") return [{ address: "10.0.0.1", family: 4 }];
    throw new Error("ENOTFOUND");
  };
  const isAllowed = (a) => a === "127.0.0.1";
  try {
    await run({ base: `http://public.test:${port}`, port, opts: { lookup, isAllowed }, lookups: () => lookups });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("safe fetch: connects to the address that was checked, resolving the name once", async () => {
  await withServer((req, res) => res.end(`host=${req.headers.host}`), async ({ base, port, opts, lookups }) => {
    // public.test does not exist in real DNS, so this only works if the checked address is reused.
    assert.equal(await fetchPageSafely(`${base}/`, opts), `host=public.test:${port}`);
    assert.equal(lookups(), 1);
  });
});

test("safe fetch: every redirect is checked again", async () => {
  await withServer((req, res) => {
    const to = { "/ok": "/page", "/internal": "http://internal.test/", "/metadata": "http://169.254.169.254/latest/", "/file": "file:///etc/passwd", "/loop": "/loop" }[req.url];
    if (to) { res.writeHead(302, { location: to }); return res.end(); }
    res.end("landed");
  }, async ({ base, opts }) => {
    assert.equal(await fetchPageSafely(`${base}/ok`, opts), "landed");
    await assert.rejects(fetchPageSafely(`${base}/internal`, opts), /private\/internal/);
    await assert.rejects(fetchPageSafely(`${base}/metadata`, opts), /private\/internal/);
    await assert.rejects(fetchPageSafely(`${base}/file`, opts), /Only http/);
    await assert.rejects(fetchPageSafely(`${base}/loop`, opts), /Too many redirects/);
  });
});

test("safe fetch: size is capped after decompression, and time is capped", async () => {
  const big = "a".repeat(5_000_000);
  await withServer((req, res) => {
    if (req.url === "/slow") { res.write("x"); return; } // never ends
    const enc = { "/gzip": zlib.gzipSync, "/br": zlib.brotliCompressSync }[req.url];
    if (enc) { res.setHeader("content-encoding", req.url.slice(1)); return res.end(enc(big)); }
    if (req.url === "/odd") { res.setHeader("content-encoding", "zstd"); return res.end("?"); }
    res.end(big);
  }, async ({ base, opts }) => {
    for (const path of ["/plain", "/gzip", "/br"]) assert.equal((await fetchPageSafely(base + path, { ...opts, maxBytes: 1000 })).length, 1000, path);
    await assert.rejects(fetchPageSafely(`${base}/odd`, opts), /encoding/);
    await assert.rejects(fetchPageSafely(`${base}/slow`, { ...opts, timeoutMs: 300 }));
  });
});
