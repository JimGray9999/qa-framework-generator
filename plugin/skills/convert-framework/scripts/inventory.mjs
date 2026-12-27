#!/usr/bin/env node
// List the tests in a suite with assertion counts and things that need care.
// Pattern matching, not parsing: a checklist to confirm by reading the code.
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const outFile = outAt >= 0 ? args.splice(outAt, 2)[1] : null;
if (args.length !== 1 || (outAt >= 0 && !outFile)) {
  console.error("Usage: node inventory.mjs <suite dir> [--out <file.json>]");
  process.exit(2);
}
const root = resolve(args[0]);

const SKIP = new Set(["node_modules", "target", "bin", "obj", "dist", "build", "out", "venv", "env", "__pycache__", "test-results", "playwright-report", "coverage"]);
const LANG = { ".py": "python", ".java": "java", ".cs": "csharp", ".ts": "node", ".tsx": "node", ".js": "node", ".jsx": "node", ".mjs": "node", ".cjs": "node" };

const TEST = {
  python: /^[ \t]*(?:async[ \t]+)?def[ \t]+(test\w*)[ \t]*\(/gm,
  java: /@(?:Test|ParameterizedTest|RepeatedTest)\b[\s\S]{0,600}?\bvoid\s+(\w+)\s*\(/g,
  csharp: /\[(?:Test|TestCase|TestCaseSource|Fact|Theory|TestMethod|DataTestMethod)\b[\s\S]{0,600}?\b(?:void|Task)\s+(\w+)\s*\(/g,
  node: /(?<![\w.$])(?:test|x?it|xtest|x?specify)(?:\.(?:only|skip|fixme|fail))?\s*\(\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1/g,
};
const ASSERT = {
  python: /^\s*assert\b|(?<![\w.])expect\s*\(|\.assert\w+\s*\(|pytest\.raises/gm,
  java: /(?<!import static [\w.]*)\bassert\w+\s*\(|\bAssert\w*\.\w+\s*\(|\bfail\s*\(/g,
  csharp: /\b(?:Assert|StringAssert|CollectionAssert|ClassicAssert)\.(?!Ignore|Inconclusive|Multiple)\w+\s*\(|(?<![\w.])Expect\s*\(|\.Should\(\)/g,
  node: /(?<![\w.$])expect(?:\.soft|\.poll)?\s*\(|(?<![\w.$])assert(?:\.\w+)?\s*\(|\.should\s*\(|\.and\s*\(/g,
};
const FLAGS = {
  sleep: /time\.sleep|Thread\.sleep|Task\.Delay|waitForTimeout|wait_for_timeout|WaitForTimeout|cy\.wait\(\s*\d|driver\.sleep/g,
  implicitWait: /implicitly_?wait|ImplicitWait|setTimeouts\(\s*\{\s*implicit/gi,
  explicitWait: /WebDriverWait|FluentWait|driver\.wait\(|wait_for_selector|waitForSelector/g,
  alert: /switch_to\.alert|switchTo\(\)\.alert|SwitchTo\(\)\.Alert|alert_is_present|alertIsPresent|["']dialog["']|onDialog|onceDialog|window:(?:alert|confirm)/g,
  frame: /switch_to\.frame|switchTo\(\)\.frame|SwitchTo\(\)\.Frame|frame_?[lL]ocator|FrameLocator|contentFrame/g,
  window: /window_handles|getWindowHandles|WindowHandles|getAllWindowHandles|expect_popup|waitForPopup|["']popup["']|RunAndWaitForPopup/g,
  selectElement: /\bSelect\s*\(|SelectElement|select_?[oO]ption|SelectOption|\.select\(/g,
  actionsApi: /ActionChains|new Actions\(|\.actions\(|drag_?[tT]o|DragTo/g,
  javascript: /execute_?[sS]cript|ExecuteScript|\.evaluate\(/g,
  network: /cy\.intercept|page\.route|\.RouteAsync/g,
  remote: /RemoteWebDriver|webdriver\.Remote|usingServer|browserstack|saucelabs|lambdatest/gi,
  dataDriven: /parametrize|@DataProvider|dataProvider\s*=|@\w+Source\b|\[TestCase|\[InlineData|\.each\(/g,
  disabled: /pytest\.mark\.(?:skip|xfail)|@Disabled|@Ignore|\[Ignore|enabled\s*=\s*false|\b(?:test|it|describe)\.(?:skip|fixme)\b|\bx(?:it|describe)\b/g,
  forcedOrder: /dependsOnMethods|priority\s*=|@Order|\[Order|mark\.(?:order|dependency)/g,
  possibleSecret: /(?:password|passwd|secret|api_?key|token)\w*["']?\s*[:=]\s*["'][^"'\s$<{\[#.]{4,}["']/gi,
};

// Blank out comments but keep line numbers. Leaves "//" inside URLs alone.
function strip(src, lang) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  if (lang === "python") return src.replace(/^[ \t]*#.*$/gm, blank);
  return src.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, blank).replace(/(^|[\s;{}])\/\/.*$/gm, (m, p) => p + blank(m.slice(p.length)));
}
const lineAt = (src, i) => src.slice(0, i).split("\n").length;
const count = (src, re) => (src.match(re) || []).length;

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (LANG[extname(name)] && !name.endsWith(".d.ts")) yield p;
  }
}

// Where a test ends: the next line indented no deeper (Python), or the closing
// brace of its body. Falls back to the start of the next test.
function endOf(src, lang, start, fallback) {
  if (lang === "python") {
    const line = src.lastIndexOf("\n", start - 1) + 1;
    const indent = src.slice(line).match(/^[ \t]*/)[0].length;
    const sig = src.slice(start).match(/\)[^\n]*:[^\n]*\n/);
    if (!sig) return fallback;
    let pos = start + sig.index + sig[0].length;
    while (pos < fallback) {
      const eol = src.indexOf("\n", pos);
      const text = src.slice(pos, eol < 0 ? undefined : eol);
      if (text.trim() && text.match(/^[ \t]*/)[0].length <= indent) return pos;
      if (eol < 0) return fallback;
      pos = eol + 1;
    }
    return fallback;
  }
  const params = lang === "node" ? src.slice(start, fallback).search(/=>\s*\{|function[^{]*\{|\)\s*\{/) : 0;
  let i = src.indexOf("{", start + Math.max(params, 0));
  if (lang === "node" && params >= 0) i = start + params + src.slice(start + params).indexOf("{");
  if (i < 0 || i > fallback) return fallback;
  let depth = 0;
  let quote = null;
  for (; i < fallback; i++) {
    const c = src[i];
    if (quote) { if (c === "\\") i++; else if (c === quote || (c === "\n" && quote !== "`")) quote = null; continue; }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
  }
  return fallback;
}

const files = [];
for (const path of walk(root)) {
  const lang = LANG[extname(path)];
  const src = strip(readFileSync(path, "utf8"), lang);
  const starts = [];
  for (const m of src.matchAll(TEST[lang])) {
    const nameAt = lang === "node" ? m.index : m.index + m[0].length - 1;
    const name = lang === "node" ? m[2] : m[1];
    if (starts.some((s) => s.nameAt === nameAt)) continue;
    starts.push({ name, nameAt, from: m.index });
  }
  let covered = 0;
  const tests = starts.map((s, i) => {
    const body = src.slice(s.nameAt, endOf(src, lang, s.nameAt, starts[i + 1]?.from ?? src.length));
    const assertions = count(body, ASSERT[lang]);
    covered += assertions;
    return { name: s.name, line: lineAt(src, s.nameAt), assertions };
  });
  const flags = {};
  for (const [k, re] of Object.entries(FLAGS)) {
    const lines = [...new Set([...src.matchAll(re)].map((m) => lineAt(src, m.index)))];
    if (lines.length) flags[k] = lines;
  }
  const total = count(src, ASSERT[lang]);
  if (!tests.length && !total && !Object.keys(flags).length) continue;
  files.push({ file: relative(root, path), language: lang, tests, assertionsOutsideTests: total - covered, flags });
}

const all = files.flatMap((f) => f.tests);
const summary = {
  files: files.length,
  tests: all.length,
  assertionsInTests: all.reduce((n, t) => n + t.assertions, 0),
  assertionsOutsideTests: files.reduce((n, f) => n + f.assertionsOutsideTests, 0),
  testsWithoutDirectAssertions: all.filter((t) => !t.assertions).length,
};
if (outFile) {
  mkdirSync(dirname(resolve(outFile)), { recursive: true });
  writeFileSync(outFile, `${JSON.stringify({ root, summary, files }, null, 2)}\n`);
}
for (const f of files) {
  console.log(`\n${f.file}${f.assertionsOutsideTests ? `  (+${f.assertionsOutsideTests} assertions outside tests)` : ""}`);
  for (const t of f.tests) console.log(`  ${String(t.line).padStart(4)}  ${t.name}  assertions=${t.assertions}${t.assertions ? "" : "  <- none found here"}`);
  for (const [k, lines] of Object.entries(f.flags)) console.log(`        ${k}: line ${lines.join(", ")}`);
}
console.log(`\n${Object.entries(summary).map(([k, v]) => `${k}=${v}`).join("  ")}`);
console.log("Data-driven tests count once here. Multiply by their cases when comparing with runner totals.");
if (!all.length) { console.error("No tests found. Check the path."); process.exit(1); }
