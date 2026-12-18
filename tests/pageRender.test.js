import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { renderPage, renderingEnabled, loadChromium } from "../pageRender.js";

const chromium = await loadChromium();
const needsBrowser = chromium ? {} : { skip: "playwright (and a Chromium build) is not installed" };

function serve(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, "127.0.0.1", () =>
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}
const quiet = () => {};

test("renderingEnabled is on unless QAFG_RENDER_PAGES=off", () => {
  assert.equal(renderingEnabled({}), true);
  assert.equal(renderingEnabled({ QAFG_RENDER_PAGES: "auto" }), true);
  assert.equal(renderingEnabled({ QAFG_RENDER_PAGES: "OFF" }), false);
});

test("a browser that fails to launch yields null, not an exception", async () => {
  const fake = { launch: async () => { throw new Error("no browser"); } };
  const out = await renderPage("http://example.test/", { assertSafe: async () => {}, chromium: fake, log: quiet });
  assert.equal(out, null);
});

test("a browser that launches after the deadline is still closed", async () => {
  let closed = false;
  const fake = {
    launch: () => new Promise((resolve) => setTimeout(() => resolve({ close: async () => { closed = true; } }), 150))
  };
  const out = await renderPage("http://example.test/", { assertSafe: async () => {}, chromium: fake, timeoutMs: 40, log: quiet });
  assert.equal(out, null);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(closed, true);
});

test("an unsafe start URL is refused before any browser starts", async () => {
  let launched = false;
  const fake = { launch: async () => { launched = true; } };
  await assert.rejects(
    renderPage("http://internal.test/", { assertSafe: async () => { throw new Error("private"); }, chromium: fake, log: quiet }),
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
    const html = await renderPage(app.origin, { assertSafe: async () => {}, chromium, log: quiet });
    assert.ok(html && html.includes('id="user-name"'), "rendered DOM contains the input");
  } finally { app.server.close(); }
});

test("sub-requests the guard rejects are never sent", needsBrowser, async () => {
  let hits = 0;
  const secret = await serve((req, res) => { hits++; res.setHeader("access-control-allow-origin", "*"); res.end("secret"); });
  const app = await serve((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><div id="r">pending</div><script>
      fetch(${JSON.stringify(secret.origin + "/x")}).then(()=>r.textContent='reached',()=>r.textContent='blocked')</script>`);
  });
  const blockedOrigin = new URL(secret.origin).origin;
  const assertSafe = async (u) => { if (new URL(u).origin === blockedOrigin) throw new Error("private"); };
  try {
    const html = await renderPage(app.origin, { assertSafe, chromium, log: quiet });
    assert.ok(html.includes("blocked"), "the page saw the request fail");
    assert.equal(hits, 0, "the internal server was never contacted");
  } finally { app.server.close(); secret.server.close(); }
});

test("a burst of renders is bounded: extra requests skip rendering instead of queueing", async () => {
  let launches = 0;
  const fake = { launch: async () => { launches++; await new Promise((r) => setTimeout(r, 80)); throw new Error("stop"); } };
  const results = await Promise.all(
    Array.from({ length: 8 }, () => renderPage("http://example.test/", { assertSafe: async () => {}, chromium: fake, log: quiet }))
  );
  assert.ok(results.every((r) => r === null));
  assert.equal(launches, 3, "one running + two waiting; the other five never launched a browser");
});
