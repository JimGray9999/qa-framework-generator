#!/usr/bin/env node
// Render pages in a real browser and record what is there, with match counts
// for every candidate locator. Read-only unless --steps is given.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";

const USAGE = `Usage: node analyze.mjs --url <url> --out <dir> [options]
  --page <url>       Also analyze this URL (repeatable)
  --max-pages <n>    Pages to visit by following same-origin links (default 5)
  --steps <file>     JSON steps to reach pages behind a login or interaction
  --env-file <file>  NAME=value lines that \${ENV:NAME} can read, such as a .env file
  --headed           Show the browser
  --setup            Download Chromium if no usable browser is found
Steps file: [{"action":"goto|fill|click|select|press|snapshot", "selector":"css",
  "value":"text or \${ENV:NAME}", "url":"...", "label":"name for snapshot"}]`;

function parseArgs(argv) {
  const o = { pages: [], maxPages: 5 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) fail(`${a} needs a value`);
      return v;
    };
    if (a === "--url") o.url = next();
    else if (a === "--out") o.out = next();
    else if (a === "--page") o.pages.push(next());
    else if (a === "--max-pages") o.maxPages = Number(next());
    else if (a === "--steps") o.steps = next();
    else if (a === "--env-file") o.envFile = next();
    else if (a === "--headed") o.headed = true;
    else if (a === "--setup") o.setup = true;
    else if (a === "--help") { console.log(USAGE); process.exit(0); }
    else fail(`Unknown option ${a}`);
  }
  if (!o.url || !o.out) fail("--url and --out are required");
  if (!Number.isInteger(o.maxPages) || o.maxPages < 1) fail("--max-pages must be a positive integer");
  for (const u of [o.url, ...o.pages]) {
    let p;
    try { p = new URL(u); } catch { fail(`Not a URL: ${u}`); }
    if (!/^https?:$/.test(p.protocol)) fail(`Only http and https are supported: ${u}`);
  }
  return o;
}
function fail(msg) { console.error(`${msg}\n\n${USAGE}`); process.exit(2); }

// Playwright lives in a cache directory so nothing is installed in the plugin
// or in the user's project.
function loadPlaywright() {
  const cache = process.env.QA_FRAMEWORK_CACHE || join(homedir(), ".cache", "qa-framework-plugin");
  mkdirSync(cache, { recursive: true });
  if (!existsSync(join(cache, "node_modules", "playwright"))) {
    console.error(`Installing playwright into ${cache} (first run only)`);
    if (!existsSync(join(cache, "package.json"))) writeFileSync(join(cache, "package.json"), '{"private":true}\n');
    execFileSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "playwright"],
      { cwd: cache, stdio: ["ignore", 2, 2], shell: process.platform === "win32" });
  }
  const pw = createRequire(join(cache, "package.json"))("playwright");
  return { pw, cache };
}

async function launch(opts) {
  const { pw, cache } = loadPlaywright();
  const headless = !opts.headed;
  const attempts = [{}, { channel: "chrome" }, { channel: "msedge" }];
  for (const extra of attempts) {
    try { return await pw.chromium.launch({ headless, ...extra }); } catch { /* try the next browser */ }
  }
  const cli = join(cache, "node_modules", "playwright", "cli.js");
  if (opts.setup) {
    execFileSync(process.execPath, [cli, "install", "chromium"], { stdio: ["ignore", 2, 2] });
    return pw.chromium.launch({ headless });
  }
  console.error("No usable browser found (tried Playwright Chromium, Chrome, Edge). Rerun with --setup to download Chromium.");
  process.exit(3);
}

const TEST_ATTRS = ["data-testid", "data-test", "data-test-id", "data-qa", "data-cy", "data-automation-id"];

// Runs in the page. Collects facts only; uniqueness is measured afterwards.
function collect(testAttrs) {
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim().slice(0, 120);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const labelOf = (el) => {
    const by = el.getAttribute("aria-labelledby");
    if (by) return clean(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" "));
    return clean(el.labels?.[0]?.textContent);
  };
  const css = (sel) => { try { return document.querySelectorAll(sel).length; } catch { return -1; } };
  const generated = (id) => /\d{4,}|[0-9a-f]{8,}|^:r|^radix-|^headlessui-|^ember\d|^react-select/i.test(id);

  const describe = (el) => {
    const tag = el.tagName.toLowerCase();
    const type = el.getAttribute("type") || undefined;
    const candidates = [];
    const add = (strategy, selector) => {
      const matches = css(selector);
      if (matches > 0) candidates.push({ strategy, selector, matches });
    };
    for (const a of testAttrs) {
      const v = el.getAttribute(a);
      if (v) add("test-attribute", `[${a}=${JSON.stringify(v)}]`);
    }
    if (el.id) add(generated(el.id) ? "id (looks generated)" : "id", `#${CSS.escape(el.id)}`);
    if (el.getAttribute("name")) add("name", `${tag}[name=${JSON.stringify(el.getAttribute("name"))}]`);
    if (el.getAttribute("aria-label")) add("aria-label", `${tag}[aria-label=${JSON.stringify(el.getAttribute("aria-label"))}]`);
    if (el.getAttribute("placeholder")) add("placeholder", `${tag}[placeholder=${JSON.stringify(el.getAttribute("placeholder"))}]`);
    if (tag === "a" && el.getAttribute("href")) add("href", `a[href=${JSON.stringify(el.getAttribute("href"))}]`);
    if (el.classList.length) add("class", `${tag}.${[...el.classList].slice(0, 3).map((c) => CSS.escape(c)).join(".")}`);
    const button = tag === "input" && ["submit", "button", "reset"].includes(type);
    return {
      tag, type,
      role: el.getAttribute("role") || undefined,
      text: clean(button ? el.value : tag === "input" || tag === "select" || tag === "textarea" ? "" : el.innerText) || undefined,
      label: labelOf(el) || undefined,
      placeholder: el.getAttribute("placeholder") || undefined,
      ariaLabel: el.getAttribute("aria-label") || undefined,
      href: tag === "a" ? el.getAttribute("href") : undefined,
      options: tag === "select" ? [...el.options].slice(0, 25).map((o) => ({ value: o.value, text: clean(o.textContent) })) : undefined,
      required: el.required || undefined,
      disabled: el.disabled || undefined,
      visible: visible(el),
      candidates,
    };
  };

  const all = (sel) => [...document.querySelectorAll(sel)];
  const interactive = all('a[href],button,input:not([type="hidden"]),select,textarea,[role="button"],[role="link"],[role="tab"],[role="checkbox"],[role="menuitem"],[role="combobox"],[role="switch"],[contenteditable="true"]');
  const tagged = all(testAttrs.map((a) => `[${a}]`).join(",")).filter((e) => !interactive.includes(e));
  const MAX = 150;
  let shadow = 0;
  for (const el of all("*")) if (el.shadowRoot) shadow++;
  return {
    headings: all("h1,h2,h3").filter(visible).slice(0, 30).map((h) => ({ level: Number(h.tagName[1]), text: clean(h.innerText) })),
    messages: all('[role="alert"],[role="status"],[aria-live]').slice(0, 10).map(describe),
    forms: all("form").slice(0, 20).map((f) => ({ id: f.id || undefined, action: f.getAttribute("action") || undefined, method: f.method, fields: f.elements.length })),
    interactive: interactive.slice(0, MAX).map(describe),
    taggedContent: tagged.slice(0, MAX).map(describe),
    truncated: interactive.length > MAX || tagged.length > MAX ? { interactive: interactive.length, taggedContent: tagged.length } : undefined,
    tables: all("table").slice(0, 10).map((t) => ({ id: t.id || undefined, headers: [...t.querySelectorAll("th")].slice(0, 20).map((h) => clean(h.innerText)), rows: t.rows.length })),
    iframes: all("iframe").slice(0, 10).map((f) => ({ id: f.id || undefined, name: f.name || undefined, src: f.getAttribute("src") || undefined })),
    shadowRoots: shadow,
    links: all("a[href]").map((a) => a.href),
  };
}

const slug = (s) => s.replace(/^https?:\/\//, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "page";
const settle = async (page) => {
  await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(300);
};
const BLOCKED = /captcha|just a moment|attention required|access denied|verify you are human|are you a robot|unusual traffic/i;
// Following these could end a session or change data.
const SKIP_LINK = /log-?out|sign-?out|delete|remove|unsubscribe|cancel|\.(pdf|zip|dmg|exe|csv|xlsx?|png|jpe?g|svg|mp4)(\?|$)/i;
const stripHash = (u) => u.replace(/#(?![/!]).*$/, "");

// Values typed from ${ENV:NAME}. Accessibility snapshots include what is in a
// field, passwords too, and a GET form puts it in the URL. Neither may be saved.
const typed = new Set();
const REDACTED = "[redacted]";
function redactFields(aria, secrets) {
  return aria.split("\n").map((line) => {
    const field = line.match(/^(\s*- (?:textbox|searchbox|combobox|spinbutton)\b(?: "(?:\\.|[^"\\])*")?(?: \[[^\]]*\])*:) (.+)$/);
    if (!field) return line;
    const hit = secrets.some((s) => field[2].includes(s) || field[2].includes(JSON.stringify(s).slice(1, -1)));
    return hit ? `${field[1]} ${REDACTED}` : line;
  }).join("\n");
}
function redactUrl(raw) {
  const u = new URL(raw);
  let changed = false;
  for (const [k, v] of [...u.searchParams]) if (typed.has(v)) { u.searchParams.set(k, REDACTED); changed = true; }
  return changed ? u.href : raw;
}

async function snapshot(page, { out, label, status, errors, index }) {
  const data = await page.evaluate(collect, TEST_ATTRS);
  const title = await page.title();
  const body = (await page.locator("body").innerText().catch(() => "")).slice(0, 3000);
  const shot = join("screenshots", `${String(index).padStart(2, "0")}-${slug(label || redactUrl(page.url()))}.png`);
  await page.screenshot({ path: join(out, shot) }).catch(() => {});
  const passwords = await page.locator('input[type="password"]').evaluateAll((els) => els.map((e) => e.value)).catch(() => []);
  const secrets = [...typed, ...passwords].filter(Boolean);
  const aria = redactFields(await page.locator("body").ariaSnapshot().catch(() => ""), secrets);
  const { links, ...rest } = data;
  return {
    links,
    record: {
      label: label || undefined, url: redactUrl(page.url()), status, title, ...rest,
      ariaSnapshot: aria.length > 6000 ? `${aria.slice(0, 6000)}\n[truncated]` : aria,
      possibleBotBlock: status === 403 || status === 429 || BLOCKED.test(title) || (body.length < 600 && BLOCKED.test(body)) || undefined,
      errors: errors.splice(0).slice(0, 10),
      screenshot: shot,
    },
  };
}

function expand(v) {
  return String(v ?? "").replace(/\$\{ENV:([A-Z0-9_]+)\}/gi, (_, n) => {
    const value = process.env[n] ?? fileEnv[n];
    if (!value) throw new Error(`environment variable ${n} is not set`);
    typed.add(value);
    return value;
  });
}

async function runSteps(page, steps, take) {
  for (const [i, s] of steps.entries()) {
    try {
      const target = s.selector && page.locator(s.selector);
      if (s.action === "goto") await page.goto(s.url, { waitUntil: "domcontentloaded" });
      else if (s.action === "fill") await target.fill(expand(s.value));
      else if (s.action === "click") await target.click();
      else if (s.action === "select") await target.selectOption(expand(s.value));
      else if (s.action === "press") await target.press(s.value);
      else if (s.action === "snapshot") { await settle(page); await take(s.label || `step-${i + 1}`); continue; }
      else throw new Error(`unknown action "${s.action}"`);
      await settle(page);
    } catch (e) {
      throw new Error(`Step ${i + 1} (${s.action} ${s.selector || s.url || ""}) failed: ${e.message.split("\n")[0]}`);
    }
  }
}

const opts = parseArgs(process.argv.slice(2));
const fileEnv = {};
if (opts.envFile) {
  for (const line of readFileSync(opts.envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (m) fileEnv[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
}
const steps = opts.steps ? JSON.parse(readFileSync(opts.steps, "utf8")) : null;
const out = resolve(opts.out);
mkdirSync(join(out, "screenshots"), { recursive: true });
const browser = await launch(opts);
const result = { target: opts.url, analyzedAt: new Date().toISOString(), pages: [], notReached: [] };
let exit = 0;
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message.slice(0, 200)}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text().slice(0, 200)}`); });

  const queue = [opts.url, ...opts.pages];
  const limit = Math.max(opts.maxPages, queue.length);
  const seen = new Set(queue.map(stripHash));
  const landed = new Set();
  let origin = new URL(opts.url).origin;
  let index = 0;
  while (queue.length && result.pages.length < limit) {
    const url = queue.shift();
    try {
      const res = await page.goto(url, { waitUntil: "domcontentloaded" });
      await settle(page);
      if (index === 0) origin = new URL(page.url()).origin; // follow www/https redirects
      const final = stripHash(page.url());
      if (landed.has(final)) continue; // redirected to a page already recorded
      landed.add(final);
      const { links, record } = await snapshot(page, { out, status: res?.status(), errors, index: ++index });
      record.requestedUrl = url === record.url ? undefined : url;
      result.pages.push(record);
      for (const l of links.map(stripHash)) {
        if (seen.has(l) || !l.startsWith(`${origin}/`) || SKIP_LINK.test(l)) continue;
        seen.add(l);
        queue.push(l);
      }
    } catch (e) {
      result.notReached.push({ url, reason: e.message.split("\n")[0] });
    }
  }
  if (queue.length) result.linksNotVisited = queue.slice(0, 40);
  if (steps) {
    try {
      await page.goto(opts.url, { waitUntil: "domcontentloaded" });
      await settle(page);
      await runSteps(page, steps, async (label) => {
        const { record } = await snapshot(page, { out, label, errors, index: ++index });
        result.pages.push(record);
      });
    } catch (e) {
      result.stepsError = e.message;
      exit = 4;
    }
  }
} finally {
  await browser.close();
}
if (!result.pages.length) exit = 1;
// One element per line keeps the file readable without the size of full indentation.
const json = JSON.stringify(result, null, 1).replace(/\n {4,}([^\n]*)/g, (_, rest) => (rest.startsWith("{") ? `\n    ${rest}` : rest)).replace(/\n {3}([\]}],?)/g, "$1");
writeFileSync(join(out, "site-analysis.json"), `${json}\n`);
for (const p of result.pages) {
  console.log(`${p.status ?? "-"}  ${p.label ? `[${p.label}] ` : ""}${p.url}  "${p.title}"  interactive=${p.interactive.length} tagged=${p.taggedContent.length}${p.possibleBotBlock ? "  POSSIBLE BOT BLOCK" : ""}`);
}
for (const n of result.notReached) console.log(`NOT REACHED  ${n.url}  ${n.reason}`);
if (result.stepsError) console.log(`STEPS STOPPED  ${result.stepsError}`);
console.log(`Wrote ${join(out, "site-analysis.json")}`);
process.exit(exit);
