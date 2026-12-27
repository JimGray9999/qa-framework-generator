import test from "node:test";
import assert from "node:assert/strict";
import dgram from "node:dgram";
import http from "node:http";
import net from "node:net";
import { renderPage, renderingEnabled, loadChromium } from "../pageRender.js";
import { resolveSafe } from "../safeFetch.js";
import { startSafeProxy } from "../safeProxy.js";

const chromium = await loadChromium();
const needsBrowser = chromium ? {} : { skip: "playwright (and a Chromium build) is not installed" };

function serve(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, "127.0.0.1", () =>
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}
const quiet = () => {};
// Stand-in for safeFetch's resolveSafe: every name is this machine, so tests need no internet.
const here = [{ address: "127.0.0.1", family: 4 }];
const anywhere = async (u) => ({ url: new URL(u), addresses: here });

test("renderingEnabled is on unless QAFG_RENDER_PAGES=off", () => {
  assert.equal(renderingEnabled({}), true);
  assert.equal(renderingEnabled({ QAFG_RENDER_PAGES: "auto" }), true);
  assert.equal(renderingEnabled({ QAFG_RENDER_PAGES: "OFF" }), false);
});

test("a browser that fails to launch yields null, not an exception", async () => {
  const fake = { launch: async () => { throw new Error("no browser"); } };
  const out = await renderPage("http://example.test/", { resolve: anywhere, chromium: fake, log: quiet });
  assert.equal(out, null);
});

test("a browser that launches after the deadline is still closed", async () => {
  let closed = false;
  const fake = {
    launch: () => new Promise((resolve) => setTimeout(() => resolve({ close: async () => { closed = true; } }), 150))
  };
  const out = await renderPage("http://example.test/", { resolve: anywhere, chromium: fake, timeoutMs: 40, log: quiet });
  assert.equal(out, null);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(closed, true);
});

test("an unsafe start URL is refused before any browser starts", async () => {
  let launched = false;
  const fake = { launch: async () => { launched = true; } };
  await assert.rejects(
    renderPage("http://internal.test/", { resolve: async () => { throw new Error("private"); }, chromium: fake, log: quiet }),
    /private/
  );
  assert.equal(launched, false);
});

test("a client-rendered page exposes its inputs after rendering", needsBrowser, async () => {
  const app = await serve((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>Shell</title><div id="root"></div>
      <script>setTimeout(()=>{document.getElementById('root').innerHTML=
        '<input id="user'+'-name" placeholder="Username"><button id="go">Login</button>'},200)</script>`);
  });
  try {
    const staticHtml = await (await fetch(app.origin)).text();
    assert.ok(!staticHtml.includes('id="user-name"'), "the plain fetch must not contain the input");
    const html = await renderPage(app.origin, { resolve: anywhere, chromium, log: quiet });
    assert.ok(html && html.includes('id="user-name"'), "rendered DOM contains the input");
  } finally { app.server.close(); }
});

// A hostile page tries every way it has to reach a service on the server's own machine.
test("no kind of browser traffic reaches an internal address", needsBrowser, async () => {
  let connections = 0;
  const secret = net.createServer((s) => { connections++; s.destroy(); });
  await new Promise((r) => secret.listen(0, "127.0.0.1", r));
  const port = secret.address().port;
  let datagrams = 0;
  const udp = dgram.createSocket("udp4").on("message", () => datagrams++);
  await new Promise((r) => udp.bind(port, "127.0.0.1", r));

  const seen = [];
  const app = await serve((req, res) => {
    seen.push(req.url);
    if (req.url === "/redirect") { res.writeHead(302, { location: `http://127.0.0.1:${port}/` }); return res.end(); }
    if (req.url === "/worker.js") {
      res.setHeader("content-type", "text/javascript");
      return res.end(`fetch("http://127.0.0.1:${port}/w").catch(()=>{}); try { new WebSocket("ws://127.0.0.1:${port}/w") } catch {}; fetch("/worker-ran");`);
    }
    if (req.url === "/wait") return setTimeout(() => res.end("ok"), 2500); // keeps the page open
    if (req.url !== "/") return res.end("ok");
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><button>x</button><iframe src="http://127.0.0.1:${port}/frame"></iframe>
      <link rel="preconnect" href="http://127.0.0.1:${port}"><script src="http://localhost:${port}/s.js"></script><script>
      const u = "127.0.0.1:${port}", keep = [];
      const t = (f) => { try { keep.push(Promise.resolve(f()).catch(() => {})); } catch {} };
      for (const h of [u, "localhost:${port}", "[::1]:${port}", "rebind.test:${port}"]) {
        t(() => fetch("http://" + h, { mode: "no-cors" })); t(() => fetch("https://" + h, { mode: "no-cors" }));
        t(() => { new WebSocket("ws://" + h); }); t(() => { new WebSocket("wss://" + h); });
      }
      fetch("/wait");
      t(() => fetch("/redirect", { mode: "no-cors" }));
      t(() => navigator.sendBeacon("http://" + u, "x"));
      t(() => { new EventSource("http://" + u); });
      t(() => { new Worker("/worker.js"); });
      t(() => new WebTransport("https://" + u).ready);
      const f = document.createElement("iframe"); document.body.append(f);
      for (const w of [window, f.contentWindow]) t(async () => {
        const c = new w.RTCPeerConnection({ iceServers: [{ urls: "stun:" + u }, { urls: "turn:" + u + "?transport=tcp", username: "a", credential: "b" }] });
        c.createDataChannel("x"); await c.setLocalDescription(await c.createOffer());
      });
      setTimeout(() => fetch("/done"), 1500); // some attempts never settle</script>`);
  });

  // The guard as in production, except that public.test is the test page. rebind.test answers with a public
  // address the first time and an internal one after that.
  const asked = {};
  const lookup = async (host) => {
    asked[host] = (asked[host] || 0) + 1;
    if (host === "public.test") return [{ address: "198.51.100.7", family: 4 }];
    if (host === "rebind.test" && asked[host] === 1) return [{ address: "198.51.100.8", family: 4 }];
    return here;
  };
  const resolve = async (u) => {
    const target = await resolveSafe(u, { lookup, isAllowed: (a) => a.startsWith("198.51.100.") });
    return target.url.hostname === "public.test" ? { ...target, addresses: here } : target;
  };
  try {
    const html = await renderPage(app.origin.replace("127.0.0.1", "public.test"), { resolve, chromium, log: quiet });
    assert.ok(html?.includes("<button>"), "the page itself rendered");
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(seen.includes("/done") && seen.includes("/redirect") && seen.includes("/worker-ran"), `the attempts ran: ${seen}`);
    assert.equal(connections, 0, "no TCP connection reached the internal service");
    assert.equal(datagrams, 0, "no UDP packet reached the internal service");
  } finally { app.server.close(); app.server.closeAllConnections(); secret.close(); udp.close(); }
});

test("the browser process does not inherit the server's secrets, and the sandbox setting is passed on", async () => {
  process.env.QAFG_TEST_SECRET = "sk-secret";
  let options;
  const fake = { launch: async (o) => { options = o; throw new Error("stop"); } };
  try {
    await renderPage("http://example.test/", { resolve: anywhere, chromium: fake, log: quiet });
  } finally { delete process.env.QAFG_TEST_SECRET; }
  assert.ok(!JSON.stringify(options.env).includes("sk-secret"));
  assert.equal(options.chromiumSandbox, false);
  assert.match(options.proxy.server, /^http:\/\/127\.0\.0\.1:\d+$/);
});

test("the proxy tunnels, refuses unsafe targets, and stops at its traffic cap", async () => {
  const site = await serve((req, res) => res.end("y".repeat(req.url === "/big" ? 500_000 : 10)));
  const port = new URL(site.origin).port;
  const resolve = async (u) => { if (new URL(u).hostname !== "ok.test") throw new Error("private"); return anywhere(u); };
  const proxy = await startSafeProxy({ resolve, maxBytes: 100_000 });
  const via = (path) => new Promise((ok) => http.get({ host: "127.0.0.1", port: new URL(proxy.url).port, path, agent: false }, (r) => {
    let n = 0; r.on("data", (d) => (n += d.length)); r.on("error", () => ok("cut")); r.on("end", () => ok([r.statusCode, n]));
  }).on("error", () => ok("cut")));
  const tunnel = (target) => new Promise((ok) => http.request({ host: "127.0.0.1", port: new URL(proxy.url).port, method: "CONNECT", path: target, agent: false })
    .on("connect", (r, s) => { s.destroy(); ok(r.statusCode); }).on("error", () => ok("cut")).end());
  try {
    assert.deepEqual(await via(`http://ok.test:${port}/`), [200, 10]);
    assert.deepEqual(await via(`http://bad.test:${port}/`), [403, 0]);
    assert.equal(await tunnel(`ok.test:${port}`), 200);
    assert.equal(await tunnel(`bad.test:${port}`), 403);
    assert.equal(await via(`http://ok.test:${port}/big`), "cut");
  } finally { proxy.close(); site.server.close(); site.server.closeAllConnections(); }
});

test("a burst of renders is bounded: extra requests skip rendering instead of queueing", async () => {
  let launches = 0;
  const fake = { launch: async () => { launches++; await new Promise((r) => setTimeout(r, 80)); throw new Error("stop"); } };
  const results = await Promise.all(
    Array.from({ length: 8 }, () => renderPage("http://example.test/", { resolve: anywhere, chromium: fake, log: quiet }))
  );
  assert.ok(results.every((r) => r === null));
  assert.equal(launches, 3, "one running + two waiting; the other five never launched a browser");
});
