// End-to-end check of POST /api/run-tests: starts the real server and runs a small Python
// project through it. A stand-in interpreter replaces Python, pip, Playwright and pytest, so
// this needs no network, packages or browser. It guards the route itself: server.js once lost
// helpers that only this route uses, and nothing noticed until a user clicked Run Tests.
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = "run-tests-token";

// Answers the calls runPythonTests makes: probe, venv, pip, playwright install, pytest.
const FAKE_PYTHON = `#!/bin/sh
case "$1 $2" in
  "-c "*) echo "QAFG 3 $0" ;;
  "-m venv") mkdir -p "$3/bin" && cp "$0" "$3/bin/python" && cp "$0" "$3/bin/pip" ;;
  "install -r") echo "fake pip" ;;
  "-m playwright") echo "fake playwright" ;;
  "-m pytest")
    [ -f tests/test_demo.py ] || exit 9
    echo "fake pytest"
    for a in "$@"; do case "$a" in --json-report-file=*) out="\${a#*=}" ;; esac; done
    echo '{"duration":0.5,"summary":{"total":2,"passed":1,"failed":1},"tests":[{"nodeid":"tests/test_demo.py::test_ok","outcome":"passed"},{"nodeid":"tests/test_demo.py::test_bad","outcome":"failed"}]}' > "$out"
    exit 1 ;;
  *) exit 8 ;;
esac
`;

async function freePort() {
  const s = net.createServer().listen(0, "127.0.0.1");
  await once(s, "listening");
  const { port } = s.address();
  s.close();
  await once(s, "close");
  return port;
}

test("run-tests: a Python project runs end to end and streams its report", {
  skip: process.platform === "win32" && "POSIX shell fixture",
  timeout: 60_000,
}, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "qafg-runtests-"));
  const python = join(dir, "fakepython");
  writeFileSync(python, FAKE_PYTHON, { mode: 0o755 });

  const port = await freePort();
  const server = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: {
      ...process.env, PORT: String(port), QAFG_HOST: "127.0.0.1", QAFG_TOKEN: TOKEN,
      QAFG_PYTHON: python, QAFG_SANDBOX: "off", QAFG_HOSTED: "false", NODE_ENV: "test",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  const exited = once(server, "exit");
  t.after(async () => {
    server.kill("SIGKILL");
    await exited;
    rmSync(dir, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${port}`;
  for (let ready = false; !ready;) {
    assert.equal(server.exitCode, null, `the server stopped while starting:\n${log}`);
    ready = await fetch(`${base}/api/health`).then((r) => r.ok, () => false);
    if (!ready) await new Promise((r) => setTimeout(r, 50));
  }

  const run = async () => {
    const res = await fetch(`${base}/api/run-tests`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        files: [
          { name: "requirements.txt", path: "", content: "pytest\n" },
          { name: "test_demo.py", path: "tests/", content: "def test_ok():\n    assert True\n" },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    return { status: res.status, body: await res.text() };
  };
  const { status, body } = await run().catch((e) => assert.fail(`${e.message}\nserver log:\n${log}`));

  assert.equal(status, 200, `${body}\nserver log:\n${log}`);
  const events = body.split("\n\n").filter(Boolean).map((e) => JSON.parse(e.replace(/^data: /, "")));
  const of = (type) => events.filter((e) => e.type === type).map((e) => e.data);
  assert.deepEqual(of("error"), []);
  assert.match(of("test").join(""), /fake pytest/);
  const [report] = of("report");
  assert.equal(report.summary.passed, 1);
  assert.equal(report.summary.failed, 1);
  assert.deepEqual(report.tests.map((x) => x.outcome), ["passed", "failed"]);
  assert.equal(report.browser, "chromium");
  assert.deepEqual(of("complete"), [{ exitCode: 1 }]);
  assert.equal(server.exitCode, null, `the server stopped after the run:\n${log}`);
});
