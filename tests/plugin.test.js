// Checks for the Claude Code plugin in plugin/. The analyzer tests need a
// browser and Playwright in the analyzer's cache; without them they skip.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PLUGIN = join(ROOT, "plugin");
const SKILLS = join(PLUGIN, "skills");
const ANALYZER = join(SKILLS, "analyze-site", "scripts", "analyze.mjs");
const INVENTORY = join(SKILLS, "convert-framework", "scripts", "inventory.mjs");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

// Asynchronous, so the fixture server in this process can answer the browser.
const run = (script, args) => new Promise((done) => {
  execFile(process.execPath, [script, ...args], { timeout: 60_000 }, (err, stdout, stderr) =>
    done({ code: err ? err.code : 0, stdout, stderr }));
});
const tempDir = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qafw-plugin-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test("plugin: the marketplace entry points at the plugin", () => {
  const market = readJson(join(ROOT, ".claude-plugin", "marketplace.json"));
  const plugin = readJson(join(PLUGIN, ".claude-plugin", "plugin.json"));
  const entry = market.plugins.find((p) => p.name === plugin.name);
  assert.ok(entry, `${plugin.name} is not listed`);
  assert.equal(join(ROOT, entry.source), PLUGIN);
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
});

test("plugin: the marketplace also exposes the root generator plugin", () => {
  const market = readJson(join(ROOT, ".claude-plugin", "marketplace.json"));
  const plugin = readJson(join(ROOT, ".claude-plugin", "plugin.json"));
  const entry = market.plugins.find((p) => p.name === plugin.name);
  assert.ok(entry, `${plugin.name} is not listed`);
  assert.equal(resolve(ROOT, entry.source), ROOT);
});

test("plugin: every skill has a matching name and a description", () => {
  for (const dir of readdirSync(SKILLS)) {
    const text = readFileSync(join(SKILLS, dir, "SKILL.md"), "utf8");
    const front = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
    assert.ok(front, `${dir}: no frontmatter`);
    assert.equal(front.match(/^name: (.+)$/m)?.[1], dir);
    assert.ok(front.match(/^description: (.+)$/m)?.[1].length > 40, `${dir}: description is missing or too short`);
  }
});

test("plugin: files and skills that the instructions mention exist", () => {
  const docs = readdirSync(PLUGIN, { recursive: true }).filter((f) => f.endsWith(".md")).map((f) => join(PLUGIN, f));
  let checked = 0;
  const exists = (path, from) => { checked++; assert.ok(existsSync(path), `${from} mentions a missing file: ${path}`); };
  for (const doc of docs) {
    const text = readFileSync(doc, "utf8");
    for (const [, p] of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]*\w)/g)) exists(join(PLUGIN, p), doc);
    for (const [, p] of text.matchAll(/\$\{CLAUDE_SKILL_DIR\}\/([\w./-]*\w)/g)) exists(join(dirname(doc), p), doc);
    for (const [, s] of text.matchAll(/`qa-framework:([\w-]+)`/g)) exists(join(SKILLS, s, "SKILL.md"), doc);
    if (doc.endsWith("targets.md")) for (const [, p] of text.matchAll(/`(frameworks\/[\w-]+\.md)`/g)) exists(join(dirname(doc), p), doc);
    if (doc.endsWith(join("convert-framework", "SKILL.md"))) for (const [, p] of text.matchAll(/`(references\/[\w-]+\.md)`/g)) exists(join(dirname(doc), p), doc);
  }
  assert.ok(checked > 20, `only ${checked} references found; have the patterns gone stale?`);
});

test("plugin: inventory counts tests and assertions in each language", async (t) => {
  const dir = tempDir(t);
  const files = {
    "test_a.py": "def test_one(driver):\n    # assert False\n    assert driver.title == 'x'\n    time.sleep(2)\n\n\ndef helper():\n    assert True\n",
    "ATest.java": 'class ATest {\n  // @Test void off() { assertEquals(1, 1); }\n  @Test\n  void one() { driver.get("https://a.b/c"); assertEquals("a", p.t()); }\n  @Test(dataProvider = "d")\n  public void two(String a) { p.open(a); }\n}\n',
    "BTests.cs": 'class BTests {\n  [TestCase("a")]\n  [TestCase("b")]\n  public async Task Foo(string s) { await Expect(Page).ToHaveTitleAsync(s); Assert.That(1, Is.EqualTo(1)); }\n}\n',
    "c.spec.ts": "test('has { brace', async ({ page }) => {\n  await expect(page).toHaveTitle('x'); // expect(nothing)\n});\ntest.skip(\"it's off\", async () => { expect(1).toBe(1); });\n",
    "d.cy.js": "it('works', () => { cy.get('.a').should('be.visible').and('have.text', 'b'); });\nxit('off', () => { cy.get('b').should('exist'); });\n",
  };
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  mkdirSync(join(dir, "node_modules"));
  writeFileSync(join(dir, "node_modules", "x.spec.js"), "test('ignored', () => { expect(1).toBe(1); });");

  const out = join(dir, "out", "inventory.json");
  const res = await run(INVENTORY, [dir, "--out", out]);
  assert.equal(res.code, 0, res.stderr);
  const report = readJson(out);
  const found = Object.fromEntries(report.files.map((f) => [f.file, f.tests.map((x) => [x.name, x.assertions])]));
  assert.deepEqual(found, {
    "test_a.py": [["test_one", 1]],
    "ATest.java": [["one", 1], ["two", 0]],
    "BTests.cs": [["Foo", 2]],
    "c.spec.ts": [["has { brace", 1], ["it's off", 1]],
    "d.cy.js": [["works", 2], ["off", 1]],
  });
  const byFile = Object.fromEntries(report.files.map((f) => [f.file, f]));
  assert.equal(byFile["test_a.py"].assertionsOutsideTests, 1);
  assert.deepEqual(byFile["test_a.py"].flags.sleep, [4]);
  assert.ok(byFile["ATest.java"].flags.dataDriven);
  assert.ok(byFile["c.spec.ts"].flags.disabled);
  assert.ok(byFile["d.cy.js"].flags.disabled);
});

test("plugin: inventory fails when there are no tests", async (t) => {
  assert.equal((await run(INVENTORY, [tempDir(t)])).code, 1);
});

test("plugin: the analyzer rejects bad arguments before starting a browser", async (t) => {
  const out = tempDir(t);
  for (const args of [["--out", out], ["--url", "file:///etc/hosts", "--out", out], ["--url", "http://localhost", "--out", out, "--nope"]]) {
    assert.equal((await run(ANALYZER, args)).code, 2, args.join(" "));
  }
});

// Fields and links are added by script, as on a client-rendered site.
const FIXTURE = `<!doctype html><title>Fixture</title><h1>Hi admin</h1><div id="root"></div>
<script>document.getElementById("root").innerHTML = \`
  <form method="get">
    <label>User <input name="user" data-test="user"></label>
    <label>Shown <input name="shown" type="text"></label>
    <label>Password <input type="password" id="pw"></label>
    <button class="btn">Go</button><button class="btn" type="button">Other</button>
  </form>
  <a href="/about">About</a> <a href="/logout">Log out</a>\`;</script>`;

const cache = process.env.QA_FRAMEWORK_CACHE || join(homedir(), ".cache", "qa-framework-plugin");
const noPlaywright = existsSync(join(cache, "node_modules", "playwright")) ? false : `Playwright is not in ${cache}; run the analyzer once to install it`;

test("plugin: the analyzer reads rendered pages and never saves typed secrets", { skip: noPlaywright }, async (t) => {
  const dir = tempDir(t);
  const requested = [];
  const server = http.createServer((req, res) => {
    requested.push(req.url);
    res.setHeader("content-type", "text/html");
    res.end(FIXTURE);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });

  // Quotes, a colon and & check that escaping does not hide the value.
  const secret = 'Zq9"Leak: 77&x';
  writeFileSync(join(dir, ".env"), `T_USER=admin\nT_SECRET=${secret}\n`);
  writeFileSync(join(dir, "steps.json"), JSON.stringify([
    { action: "fill", selector: "[name=user]", value: "${ENV:T_USER}" },
    { action: "fill", selector: "[name=shown]", value: "${ENV:T_SECRET}" },
    { action: "fill", selector: "#pw", value: "LiteralPw55" },
    { action: "snapshot", label: "filled" },
    { action: "click", selector: "form button >> nth=0" },
    { action: "snapshot", label: "submitted" },
  ]));
  const res = await run(ANALYZER, ["--url", `http://127.0.0.1:${server.address().port}/`, "--out", dir,
    "--steps", join(dir, "steps.json"), "--env-file", join(dir, ".env")]);
  if (res.code === 3) return t.skip("no usable browser");
  assert.equal(res.code, 0, res.stdout + res.stderr);

  const raw = readFileSync(join(dir, "site-analysis.json"), "utf8");
  const { pages } = JSON.parse(raw);
  const matches = (sel) => pages[0].interactive.flatMap((e) => e.candidates).find((c) => c.selector === sel)?.matches;
  assert.equal(matches('[data-test="user"]'), 1);
  assert.equal(matches("button.btn"), 2);

  assert.ok(requested.includes("/about"), "same-origin links are followed");
  assert.ok(!requested.includes("/logout"), "logout links are not followed");

  const filled = pages.find((p) => p.label === "filled");
  const submitted = pages.find((p) => p.label === "submitted");
  // The form really was filled and sent, so finding no secret means something.
  assert.ok(requested.some((u) => u.includes("Zq9")), "the form was submitted with the secret");
  assert.equal(filled.ariaSnapshot.match(/\[redacted\]/g)?.length, 3);
  assert.equal(new URL(submitted.url).searchParams.get("shown"), "[redacted]");
  for (const text of [raw, res.stdout, res.stderr]) assert.doesNotMatch(text, /Zq9|LiteralPw55/);
  assert.match(filled.ariaSnapshot, /Hi admin/, "ordinary page text is left alone");
});
