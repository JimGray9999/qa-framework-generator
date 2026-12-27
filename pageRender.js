// Renders a live page in headless Chromium so client-side apps (React, Vue, ...) expose the
// inputs and buttons that a plain HTTP fetch never sees.
//
// Security (a hostile page runs JavaScript on the server here):
// - every request the browser makes is checked with the same SSRF guard as the plain fetch
//   (redirects, scripts, XHR, iframes), and anything unsafe is aborted;
// - images, media and fonts are never loaded; service workers and downloads are blocked;
// - a fresh, throw-away browser context per render, closed in `finally`, under one deadline;
// - one render at a time, so a burst of requests cannot start many browsers.
// Limits: the guard resolves DNS itself, so a rebinding host could still differ from what the
// browser resolves (the plain fetch in safeFetch.js does not have this gap); WebSocket connections are not intercepted.
//
// Playwright is an OPTIONAL dependency: it is loaded on demand, and without it (or without a
// browser) the caller keeps the static analysis. Install with:
//   npm install --no-save playwright && npx playwright install chromium

import { isHosted } from "./hosted.js";

const MAX_HTML = 200_000;
const SKIPPED_TYPES = new Set(["image", "media", "font"]);
const PASS_THROUGH = /^(data|blob|about):/i;

// Hosted mode: off unless asked for, because the browser resolves DNS itself, so the guard's check can be
// sidestepped by DNS rebinding.
export function renderingEnabled(env = process.env) {
  return String(env.QAFG_RENDER_PAGES || (isHosted(env) ? "off" : "auto")).toLowerCase() !== "off";
}

export async function loadChromium() {
  try {
    const mod = await import("playwright");
    return mod.chromium ?? mod.default?.chromium ?? null;
  } catch {
    return null;
  }
}

let queue = Promise.resolve();
let pending = 0; // renders running or waiting
const MAX_PENDING = 3; // one running + two waiting: a burst waits at most ~3 deadlines, the rest skip rendering

// Returns the rendered HTML (capped), or null when rendering is unavailable or failed.
// `assertSafe(url)` must throw for URLs that may not be requested.
export function renderPage(url, { assertSafe, chromium, timeoutMs = 15_000, log = console.log } = {}) {
  if (pending >= MAX_PENDING) {
    log("Page rendering skipped: too many renders already waiting.");
    return Promise.resolve(null);
  }
  pending++;
  const run = queue.then(() => doRender(url, { assertSafe, chromium, timeoutMs, log }));
  queue = run.catch(() => {});
  return run.finally(() => { pending--; });
}

async function doRender(url, { assertSafe, chromium, timeoutMs, log }) {
  const engine = chromium || (await loadChromium());
  if (!engine) {
    log("Page rendering skipped: playwright is not installed (npm install --no-save playwright).");
    return null;
  }
  await assertSafe(url);

  let browser;
  let timer;
  let abandoned = false; // set once the deadline passed, so a late launch closes itself
  const verdicts = new Map(); // origin -> Promise<boolean>, so each host is resolved once
  const allowed = (target) => {
    if (PASS_THROUGH.test(target)) return Promise.resolve(true);
    let key;
    try { key = new URL(target).origin; } catch { return Promise.resolve(false); }
    if (!verdicts.has(key)) verdicts.set(key, assertSafe(target).then(() => true, () => false));
    return verdicts.get(key);
  };

  const work = (async () => {
    const launched = await engine.launch({ headless: true });
    if (abandoned) { await launched.close().catch(() => {}); throw new Error("abandoned"); }
    browser = launched;
    const context = await browser.newContext({
      serviceWorkers: "block",
      acceptDownloads: false,
      userAgent: "Mozilla/5.0 (compatible; QAFrameworkGenerator/1.0)"
    });
    await context.route("**/*", async (route) => {
      const req = route.request();
      if (SKIPPED_TYPES.has(req.resourceType())) return route.abort();
      return (await allowed(req.url())) ? route.continue() : route.abort("blockedbyclient");
    });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    // Client-side apps mount after load: wait for something interactive, but do not hang.
    await page
      .waitForSelector("input, button, select, textarea, form, a[href]", { timeout: 6000 })
      .catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    return (await page.content()).slice(0, MAX_HTML);
  })();

  try {
    return await Promise.race([
      work,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("render timed out")), timeoutMs); })
    ]);
  } catch (error) {
    log("Page rendering failed:", error.message);
    return null;
  } finally {
    clearTimeout(timer);
    abandoned = true;
    work.catch(() => {}); // the race may have abandoned it
    if (browser) await browser.close().catch(() => {});
  }
}
