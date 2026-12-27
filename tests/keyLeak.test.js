// A visitor's API key must not reach the log or a response, whatever fails. Runs the real server in
// hosted mode with a stand-in for the AI providers (fixtures/providerStub.mjs).
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const PORT = 3197;
const BASE = `http://localhost:${PORT}`;
const MARK = "sk-CANARY";
const SERVER_SECRET = "SERVER-OWN-KEY";
let server, token, log = "";

before(async () => {
  server = spawn(process.execPath, ["--import", new URL("./fixtures/providerStub.mjs", import.meta.url).href, join(root, "server.js")], {
    cwd: root,
    env: {
      ...process.env, PORT, QAFG_HOST: "127.0.0.1", QAFG_HOSTED: "true", QAFG_PUBLIC_ORIGIN: BASE, QAFG_TRUST_PROXY: "1",
      QAFG_RENDER_PAGES: "off", OPENAI_API_KEY: SERVER_SECRET, ANTHROPIC_API_KEY: SERVER_SECRET, XAI_API_KEY: SERVER_SECRET, DEBUG: "",
      QAFG_MAX_CONCURRENT_GENERATIONS: "50",
    },
  });
  const started = new Promise((resolve, reject) => {
    const onData = (d) => { log += d; if (log.includes("Server running")) resolve(); };
    server.stdout.on("data", onData);
    server.stderr.on("data", onData);
    server.on("exit", (code) => reject(new Error(`server exited with ${code}: ${log.slice(0, 500)}`)));
  });
  await started;
  token = (await (await fetch(`${BASE}/api/session`)).json()).token;
});
after(() => server?.kill("SIGKILL"));

let visitor = 0;
const post = (path, body, headers = {}) => fetch(BASE + path, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Forwarded-For": `10.9.${visitor >> 8}.${visitor++ & 255}`, ...headers },
  body: typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body),
});
const target = { language: "typescript", framework: "playwright", targetUrl: "http://127.0.0.1:1/" };
test("a key pasted into the wrong field is not logged", async () => {
  await (await post("/api/generate", { ...target, language: `${MARK}-wrong-field`, provider: "openai", apiKey: "sk-other-0000" })).text();
  await settle();
  assert.ok(!log.includes("wrong-field"));
});

const settle = () => new Promise((r) => setTimeout(r, 200));

test("no failure puts a visitor's key, or the server's own, in the log or a response", async () => {
  const plan = { scenarios: [{ id: "TC-1", title: "t", steps: ["s"], expected: "e" }] };
  const requests = [];
  for (const kind of ["http400", "http401", "http500", "network", "nothttp", "garbage", "fine"]) {
    for (const provider of ["openai", "grok", "perplexity"]) {
      const auth = { provider, apiKey: `${MARK}-${kind}-0000` };
      requests.push(
        ["/api/generate", { ...target, ...auth }],
        ["/api/agents/intake", { messages: [{ role: "user", content: "hi" }], ...auth }],
        ["/api/agents/plan", { request: target, ...auth }],
        ["/api/agents/architect", { request: target, testPlan: plan, ...auth }],
        ["/api/agents/engineer", { request: target, testPlan: plan, architecture: {}, ...auth }],
        ["/api/agents/repo/github", { url: "https://evil.test/a/b", ...auth }],
      );
    }
    requests.push(["/api/agents/repo/zip", Buffer.from("PK not a zip"), {
      "Content-Type": "application/zip", "X-QAFG-Provider": "openai", "X-QAFG-Api-Key": `${MARK}-${kind}-0000`,
    }]);
  }
  requests.push(
    ["/api/generate", { ...target, provider: `${MARK}-in-provider`, apiKey: `${MARK}-0000` }],
    // Broken bodies: node's JSON error message quotes the text around the mistake.
    ["/api/generate", `{"apiKey":"${MARK}`],
    ["/api/generate", `{"apiKey":${MARK}-0000}`],
    ["/api/agents/plan", `${MARK}-0000`],
    ["/api/generate", { apiKey: `${MARK}-0000` }, { Origin: "https://evil.test" }],
  );
  const leaks = [];
  await Promise.all(requests.map(async ([path, body, headers]) => {
    const res = await post(path, body, headers);
    const text = await res.text() + JSON.stringify([...res.headers]);
    assert.ok(res.status < 502, `${path} answered ${res.status}`);
    if (text.includes(MARK) || text.includes(SERVER_SECRET)) leaks.push(`response of ${path}: ${text.slice(0, 200)}`);
  }));
  await settle();
  for (const line of log.split("\n")) if (line.includes(MARK) || line.includes(SERVER_SECRET)) leaks.push(`log: ${line.slice(0, 200)}`);
  assert.deepEqual([...new Set(leaks)], []);
});

test("visitors at the same time each get their own result", async () => {
  await Promise.all(Array.from({ length: 40 }, async (_, i) => {
    const id = String(1000 + i);
    const res = await post("/api/generate", { ...target, provider: "openai", apiKey: `sk-visitor-${id}` });
    assert.match(await res.text(), new RegExp(`for ${id}`));
  }));
});

test("API answers are never cached", async () => {
  for (const path of ["/api/session", "/api/health"]) assert.equal((await fetch(BASE + path)).headers.get("cache-control"), "no-store");
});
