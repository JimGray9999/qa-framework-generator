// Renders a live page in headless Chromium so client-side apps (React, Vue, ...) expose the
// inputs and buttons that a plain HTTP fetch never sees.
//
// Security (a hostile page runs JavaScript on the server here):
// - all browser traffic goes through safeProxy.js, which resolves, checks and connects in one step, so
//   redirects, sub-requests, WebSockets and DNS rebinding cannot reach an internal address; WebRTC and
//   QUIC, which could bypass a proxy, are switched off;
// - images, media and fonts are never loaded; service workers and downloads are blocked;
// - the browser process gets none of the server's environment (API keys);
// - hosted mode keeps Chromium's own sandbox on (see chromiumSandbox below);
// - a fresh, throw-away browser per render, closed in `finally`, under one deadline;
// - one render at a time, so a burst of requests cannot start many browsers.
//
// Playwright is an OPTIONAL dependency: it is loaded on demand, and without it (or without a
// browser) the caller keeps the static analysis. Install with:
//   npm install --no-save playwright && npx playwright install chromium

import { isHosted } from "./hosted.js";
import { resolveSafe } from "./safeFetch.js";
import { startSafeProxy } from "./safeProxy.js";

const MAX_HTML = 200_000;
const SKIPPED_TYPES = new Set(["image", "media", "font"]);

export function renderingEnabled(env = process.env) {
  return String(env.QAFG_RENDER_PAGES || "auto").toLowerCase() !== "off";
}

// Chromium's sandbox contains a page that exploits the browser itself. A public site takes URLs from
// strangers, so it is on there, and if the host does not allow it the render fails rather than running
// without. QAFG_CHROMIUM_SANDBOX=on|off overrides. Local default: off, Playwright's own default.
export function chromiumSandbox(env = process.env) {
  const value = String(env.QAFG_CHROMIUM_SANDBOX || "").toLowerCase();
  if (value === "on" || value === "off") return value === "on";
  return isHosted(env);
}

// What Chromium needs to start, and nothing else from the server's environment.
const browserEnv = () => Object.fromEntries(
  ["PATH", "HOME", "TMPDIR", "TEMP", "TMP", "LANG", "SYSTEMROOT", "WINDIR", "LOCALAPPDATA", "APPDATA", "USERPROFILE", "PROGRAMFILES", "PROGRAMFILES(X86)", "LD_LIBRARY_PATH", "FONTCONFIG_PATH"]
    .filter((name) => process.env[name] !== undefined).map((name) => [name, process.env[name]]));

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
// `resolve(url)` checks a URL and returns the addresses to connect to, or throws (safeFetch.js). It can be
// replaced in tests.
export function renderPage(url, { resolve = resolveSafe, chromium, timeoutMs = 15_000, log = console.log } = {}) {
  if (pending >= MAX_PENDING) {
    log("Page rendering skipped: too many renders already waiting.");
    return Promise.resolve(null);
  }
  pending++;
  const run = queue.then(() => doRender(url, { resolve, chromium, timeoutMs, log }));
  queue = run.catch(() => {});
  return run.finally(() => { pending--; });
}

async function doRender(url, { resolve, chromium, timeoutMs, log }) {
  const engine = chromium || (await loadChromium());
  if (!engine) {
    log("Page rendering skipped: playwright is not installed (npm install --no-save playwright).");
    return null;
  }
  await resolve(url);

  let browser;
  let proxy;
  let timer;
  let abandoned = false; // set once the deadline passed, so a late launch closes itself
  const work = (async () => {
    proxy = await startSafeProxy({ resolve });
    if (abandoned) { proxy.close(); throw new Error("abandoned"); }
    const launched = await engine.launch({
      headless: true,
      chromiumSandbox: chromiumSandbox(),
      env: browserEnv(),
      // Chromium skips the proxy for loopback addresses unless told otherwise.
      proxy: { server: proxy.url, bypass: "<-loopback>" },
      // The WebRTC switch has a different name in full Chrome and in the headless build.
      args: ["--disable-quic", "--webrtc-ip-handling-policy=disable_non_proxied_udp", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
    });
    if (abandoned) { await launched.close().catch(() => {}); throw new Error("abandoned"); }
    browser = launched;
    const context = await browser.newContext({
      serviceWorkers: "block",
      acceptDownloads: false,
      userAgent: "Mozilla/5.0 (compatible; QAFrameworkGenerator/1.0)"
    });
    await context.route("**/*", async (route) => {
      if (SKIPPED_TYPES.has(route.request().resourceType())) return route.abort();
      return route.continue(); // the proxy decides what may be reached
    });
    await context.addInitScript(() => { delete globalThis.RTCPeerConnection; delete globalThis.webkitRTCPeerConnection; });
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
    const launchFailed = !browser && !/timed out/.test(error.message);
    log("Page rendering failed:", error.message.split("\n")[0],
      launchFailed && chromiumSandbox() ? "(Chromium's sandbox is on; the host may not allow it, see Hosted mode in CLAUDE.md)" : "");
    return null;
  } finally {
    clearTimeout(timer);
    abandoned = true;
    work.catch(() => {}); // the race may have abandoned it
    if (browser) await browser.close().catch(() => {});
    proxy?.close();
  }
}
