// A forward proxy on loopback that a headless browser is made to use for ALL of its traffic. The browser
// hands over host names instead of resolving them, so the proxy resolves, checks and connects in one step
// (see safeFetch.js): DNS rebinding, redirects, WebSockets and workers all go through the same check.
// One proxy per render, closed with it. Traffic and connections are capped.
import http from "node:http";
import net from "node:net";
import { resolveSafe, pinnedLookup } from "./safeFetch.js";

const HOP_BY_HOP = ["connection", "proxy-connection", "proxy-authorization", "proxy-authenticate", "keep-alive", "te", "trailer", "transfer-encoding", "upgrade"];
const withoutHopByHop = (headers) => {
  const out = { ...headers };
  for (const name of HOP_BY_HOP) delete out[name];
  return out;
};

export async function startSafeProxy({ resolve = resolveSafe, maxBytes = 30_000_000, maxConnections = 100, connectTimeoutMs = 8000 } = {}) {
  const sockets = new Set();
  let bytes = 0;
  let closed = false;

  const closeAll = () => { closed = true; for (const s of sockets) s.destroy(); };
  const track = (socket) => {
    if (closed || sockets.size >= maxConnections * 2) { socket.destroy(); return; } // browser side + site side
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.destroy());
  };
  const count = (chunk) => { bytes += chunk.length; if (bytes > maxBytes) closeAll(); };

  // Plain http:// requests arrive with the full URL.
  const server = http.createServer(async (req, res) => {
    const refuse = (code) => { if (!res.headersSent) res.writeHead(code); res.end(); };
    try {
      const { url, addresses } = await resolve(req.url);
      if (url.protocol !== "http:") return refuse(403);
      if (closed || req.destroyed) return;
      const upstream = http.request(url, {
        method: req.method, headers: { ...withoutHopByHop(req.headers), host: url.host }, agent: false,
        lookup: pinnedLookup(addresses), timeout: connectTimeoutMs,
      }, (reply) => {
        res.writeHead(reply.statusCode, withoutHopByHop(reply.headers));
        reply.on("data", count);
        reply.on("error", () => res.destroy());
        reply.pipe(res);
      });
      upstream.on("socket", track);
      upstream.on("timeout", () => upstream.destroy());
      upstream.on("error", () => refuse(502));
      res.on("close", () => upstream.destroy());
      req.pipe(upstream);
    } catch {
      refuse(403);
    }
  });
  server.on("connection", track);
  server.on("clientError", (_error, socket) => socket.destroy());

  // https:// and WebSockets ask for a tunnel to host:port.
  server.on("connect", async (req, client, head) => {
    try {
      const { url, addresses } = await resolve(`https://${req.url}/`);
      if (closed || client.destroyed) return client.destroy();
      const host = url.hostname.replace(/^\[|\]$/g, "");
      const upstream = net.connect({ host, port: Number(url.port) || 443, lookup: pinnedLookup(addresses) });
      track(upstream);
      const timer = setTimeout(() => upstream.destroy(), connectTimeoutMs);
      upstream.on("connect", () => {
        clearTimeout(timer);
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream.write(head);
        upstream.on("data", count);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on("close", () => { clearTimeout(timer); client.destroy(); });
      client.on("close", () => upstream.destroy());
    } catch {
      client.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    }
  });

  await new Promise((ok, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", ok); });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => { closeAll(); server.close(); },
  };
}
