# QA Framework Generator — Project Context for Claude Code

## Project overview

AI-powered QA framework generator. A web app analyzes a target website, generates a
complete test automation framework in the chosen language + framework, and executes
the tests with live streaming output and a pass/fail report.

**Repo:** https://github.com/JimGray9999/qa-framework-generator

### Tech stack

- **Frontend:** React (Vite), single-file IDE-style 3-panel layout — config, file tree/code viewer, test report
- **Backend:** Express.js with a pluggable AI provider layer
- **Test execution:** language-specific subprocesses (venv + pytest for Python, `dotnet test` for C#); Docker for packaging
- **Streaming:** Server-Sent Events (SSE) for real-time test output
- **Reporting:** JSON report from pytest-json-report / parsed TRX for .NET, normalized to a common shape
- **Export:** ZIP download of the generated framework

---

## AI provider architecture

The generator is not tied to the Anthropic API. Provider selection lives in `providers.js`
and is chosen via the Settings modal (⚙ in the header). Selection persists in
`localStorage` and is sent with each `/api/generate` request.

| Provider | ID | Auth | Notes |
|---|---|---|---|
| Claude (Local CLI) | `claude-local` | Subscription via `claude` CLI | Default. Spawns `claude -p --output-format text`. No key required. **Does not work inside Docker.** |
| Anthropic API | `anthropic-api` | `ANTHROPIC_API_KEY` (env or Settings) | Uses `@anthropic-ai/sdk`. `QAFG_ANTHROPIC_MODEL` overrides the model. |
| OpenAI (ChatGPT) | `openai` | `OPENAI_API_KEY` (env or Settings) | Uses the chat-completions endpoint. |

Key implementation details:

- `claudeBin.js` → `resolveClaudeBin()` checks `CLAUDE_BIN`, then known install paths (`~/.local/bin/claude`, Homebrew, `~/.claude/local/claude`; on Windows `claude.exe` in `~/.local/bin` and `~/.claude/local`, and `%APPDATA%\npm\claude.cmd`), then searches `PATH` (Windows: `.exe`/`.cmd`/`.bat`), then falls back to bare `claude`. `spawnClaude()` runs `.cmd`/`.bat` wrappers through a shell on Windows.
- When spawning `claude-local`, `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are **stripped from the child env** so Claude Code uses subscription auth instead of paid API-key auth. Don't undo this — it's load-bearing.
- `GET /api/providers` reports availability (detects the local CLI, flags whether env keys exist) so the UI can disable unavailable options.

---

## Skills (experimental)

Generation prompts are being migrated from `getLanguagePrompt()` in `server.js` to
skills under `skills/<name>/SKILL.md`. `skills.js` loads a language skill (`## Files`
and `## Rules` sections, `{{targetUrl}}` placeholder) and appends `skills/qa-conventions`.
All five languages have a skill (`qa-playwright-python|csharp|java|javascript|typescript`); the inline prompt stays as the fallback
if a `SKILL.md` is missing or malformed. `SKILL.md` files may use CRLF (Windows checkouts); `parseSkill` normalises it.
Enable via the Settings checkbox (`useSkills` in the `/api/generate` body) or `QAFG_USE_SKILLS=true`.
The response includes `promptSource` so runs can be compared.

---

## Claude Code plugin

`plugin/` is a standalone Claude Code plugin (`qa-framework`), listed in `.claude-plugin/marketplace.json`.
It is separate from root `skills/`, which holds prompt fragments that `skills.js` loads for the web app.
Framework references live in `plugin/references/frameworks/`. Check changes with `claude plugin validate --strict plugin`.

---

## Repo analysis (optional pipeline input)

The Agents tab can take the app's source code (public GitHub URL or an uploaded zip). A **Repo Analyst** agent
reads it and produces a validated `repoContext` (pages, forms, auth, how to run, candidate flows, verified
selectors) that the Planner, Architect and Engineer prompts include. The live URL becomes optional: without one
the base URL found in the code (localhost only) or `http://localhost:3000` is used, and no live page is fetched.

Security properties (do not weaken):
- **Archives are untrusted and never touch the disk.** `repo/zipReader.js` is a small in-house reader (stored/deflate
  only; no ZIP64, encryption or symlinks). Entries are read selectively into memory with a hard per-entry output cap
  (`maxOutputLength`, whatever sizes the archive declares), an entry-count cap and bounds-checked offsets. Paths are
  normalised because they appear in prompts.
- **GitHub downloads** (`repo/github.js`): only `github.com` URLs are accepted; the request is built from validated
  `owner/repo/ref` and goes to `api.github.com`; redirects are followed manually and each hop must be `https` on
  `api.github.com` or `codeload.github.com`. Size (`QAFG_MAX_REPO_ZIP_BYTES`, default 25 MB) and time are capped.
  Not verified against the live GitHub API from the dev sandbox (it could not reach GitHub).
- **Secret filtering is best-effort, not a guarantee** (`repo/digest.js`): `.env*`, keys, certs, `credentials*`, etc.
  are never read, and credential-like strings are pattern-redacted. Redaction covers EVERYTHING that leaves the server
  (file samples, scripts, routes, selectors, paths, the rendered prompt, and the analysis that is passed on), runs on
  whole files before clipping (so a secret cannot straddle the cut), and drops metadata that looks like a credential.
  Patterns cannot catch every secret; the UI tells users the source goes to their selected provider and not to attach
  code they would not share with it.
- **Text-only execution for source-derived prompts.** Prompt instructions do not enforce a boundary, so the repository
  routes and every agent that consumes `repoContext` call the provider with `isolated: true`. For the local Claude CLI
  (`claudeIsolation.js`) that means `--tools ""`, `--strict-mcp-config`, `--disable-slash-commands`,
  `--no-session-persistence`, `--settings '{"disableAllHooks":true}'`, an empty scratch cwd and an allow-listed
  environment (`QAFG_CLAUDE_ENV_PASSTHROUGH=A,B` adds names; `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` are never passed).
  Verified against `claude` 2.1.332: under the default flags user- and project-level hooks and MCP servers all ran; under
  these none did. `--bare` is not used because it disables subscription login. On Windows the npm `.cmd` wrapper is
  refused in isolated mode (arguments cannot be quoted reliably through a shell); use the native `claude.exe` or an API
  provider (tool-free by construction). Re-check the flags when upgrading the CLI.
- **Prompt injection:** repository text is fenced in `<<<FILE ...>>>` markers, the analyst prompt treats it as data, its
  output is validated and size-capped, and selectors it cites must appear in the deterministic extraction. The
  repo-derived base URL is parsed with `URL` and restricted to loopback hosts (no credentials, valid port). The existing
  human review gates still apply. Fencing is mitigation only; the isolation above is what limits the damage.
- **Resource bounds:** archive inflation is async (zlib thread pool) with a per-entry output cap; every read attempt,
  failed or not, is charged to a decompression budget; overlapping entries are refused; extraction regexes are bounded and
  files are scanned in bounded slices with the event loop yielded between files; each prompt section has a character
  budget and the whole prompt has a hard cap (`DIGEST_LIMITS`).
- Uploads use a per-route raw body parser mounted after auth and the rate limiter, so unauthenticated requests are never buffered.

### Live pages and `/api/generate` (same threat model)

Text from a live page is attacker-controlled too, so the manual and agent paths that analyse one are hardened alike:
- **Isolation:** when a live page was fetched, the prompt runs `isolated` (the local Claude CLI gets no tools, MCP or hooks).
  Downstream stages (Architect, Engineer) stay isolated whenever the URL came from the user, even if their own fetch fails
  (e.g. the analysis cache expired): the plan and architecture they receive were derived from page text.
  `QAFG_ISOLATE_LIVE_PAGES=false` turns this off for live pages only (e.g. Windows with only the npm `.cmd` wrapper, which
  isolated mode refuses); repository content is always isolated and has no such switch.
- **Page text** (`analyzePage`): control characters stripped, whitespace collapsed, credential-like strings redacted, each field
  length-capped, the fence marker removed, and the block fenced as untrusted data. Extraction patterns are bounded (a hostile page
  with 17,000 unclosed `<input ` tags took the old pattern over a second; the new one tens of ms) and at most 120 KB is scanned.
- **`/api/generate` input** (audit item L5): `normalizeGenerateInput` accepts only a known language/framework pair and a real
  http(s) URL without credentials, canonicalised before it reaches a prompt or generated code. The canonical URL is also
  literal-safe (`literalSafeUrl`): `'`, `"`, backtick, `\`, `$`, `|`, `^`, `{`, `}`, `<`, `>` are percent-encoded, because the prompts
  embed it inside string literals in several languages and `URL.toString()` keeps e.g. apostrophes in paths.
- **Rendered pages** (`pageRender.js`): a client-side app (e.g. Sauce Demo) serves an empty shell, so the plain fetch finds no
  inputs or buttons. When the static pass finds nothing interactive, the page is rendered in headless Chromium and the same bounded
  extraction runs on the resulting DOM (`pageData.rendered`, set only when the render found something). **Once Playwright is installed this is ON by
  default (`QAFG_RENDER_PAGES=auto`): the server will browse user-supplied URLs; set `QAFG_RENDER_PAGES=off` to disable.** At most one render
  runs and two wait; further requests skip rendering. Optional: Playwright is loaded on demand and is NOT in `package.json`
  (the lockfile must stay in sync); install with `npm install --no-save playwright && npx playwright install chromium`. Without it,
  or with `QAFG_RENDER_PAGES=off`, the static result is kept. The browser is hostile-page exposure on the server, so: every request
  it makes goes through a loopback proxy (`safeProxy.js`) that resolves, checks and connects in one step, which covers redirects, WebSockets,
  workers and DNS rebinding; WebRTC and QUIC, which bypass proxies, are disabled; traffic per render is capped; the browser gets none of the
  server's environment; images/media/fonts and service workers are blocked; each render uses a throw-away browser under one 15 s deadline,
  one at a time. `tests/pageRender.test.js` attacks this with real Chromium (skipped without Playwright, so run it after changing either file). Tested against a local client-rendered fixture with real Chromium; not yet
  exercised through `/api/generate` or against a real site.
- **Plain fetch** (`safeFetch.js`): resolves DNS once, checks every address (IPv4 and IPv6), connects to exactly those addresses, and
  checks every redirect hop, so DNS rebinding cannot get through.
- **Published demo credentials** (`demoCredentials.js`): sites like Sauce Demo print their own test logins ("Accepted usernames are: ...",
  "Password for all users: ..."). This is a deliberate, narrow exception to credential redaction. The extractor needs an explicit
  accepted/demo/test/sample phrase AND a later "password ... :" phrase, takes at most 8 username tokens from `[A-Za-z0-9_.@+-]`, and a
  password only from characters that are safe inside a string literal in every generated language; nothing else from the page passes.
  It is heuristic (labelled so in the prompt) and can take a few plain words after the phrase as usernames. The credentials are for the
  site under test only. Tested on Sauce Demo style markup and hostile inputs; not yet run end to end through a model.
- **Model output and file destinations** (`agents/generated.js`): ONE resolver (`resolveGeneratedPath`) decides where a file goes, and
  validation, `/api/generate`, the Engineer, `/api/run-tests` staging and `/api/download-zip` export all use it (it used to be three
  different formulas). `name` may carry a directory; if it repeats or extends `path` (by whole segments) it wins, else it is appended.
  Rejected: `..`, absolute or drive paths, backslashes, control characters, Windows-reserved names (CON, NUL, COM1-9, LPT1-9, also
  with an extension), `< > : " | ? *` (including NTFS `:stream`), trailing dots/spaces in a directory segment, case-insensitive
  duplicates, over-long paths, and out-of-bounds counts/sizes. The canonical `{name, path, content}` is what is returned and stored.
- **Errors:** the generate route returns only deliberately user-facing messages; provider stderr and internals stay in the log.
- **Local CLI timeout:** `QAFG_CLAUDE_TIMEOUT_MS` (default 5 min) stops a CLI that never answers. The CLI runs in its own process group
  (POSIX) and the whole tree is killed (`taskkill /T` on Windows, untested) and confirmed gone BEFORE the request fails, so the scratch dir
  is never removed under a live process.
  Observed on `claude` 2.1.332: in isolated mode a prompt that asks the model to use a tool it does not have sometimes makes the CLI
  stall instead of answering (cause unknown); the timeout bounds it.

---

## Hosted mode (public website)

`QAFG_HOSTED=true` turns the app into a public generate-and-download site (`hosted.js`, `Dockerfile.hosted`). Do not weaken:
- **Visitors bring their own AI key.** `checkHostedRequest` runs before any page fetch or upload and again in `generateWithProvider`.
  Keys in the server's environment and the local Claude CLI are never used, and the server does not store or log visitor keys.
- **Keys stay out of the log.** Errors go through `logError` (`logError.js`), which on a public site logs only the error's type, status and
  location: a provider's reply, a failed request object or node's JSON errors can contain the key. Never `console.error` an error object
  or its message in code hosted mode reaches. `tests/keyLeak.test.js` makes every route fail in many ways and searches the log and replies.
- **The page loads nothing from other sites** (fonts are in `public/fonts`), and API answers are `no-store`.
- **No generated code runs.** `/api/run-tests` answers 403 and the UI hides the Tests tab.
- **It fails closed.** The server will not start without `QAFG_PUBLIC_ORIGIN` (https, except localhost) and `QAFG_TRUST_PROXY` (number of
  reverse proxies; a wrong value either merges all visitors into one rate limit or lets them forge their address).
- `/api/session` gives any visitor a token, so the token is not a login. Protection is having nothing valuable behind it, plus limits:
  per-address rate limits and `QAFG_MAX_CONCURRENT_GENERATIONS` (default 8) model calls at once. Both live in memory, so run one instance.
- **Page rendering is on when Playwright is present** (`Dockerfile.hosted` includes it) and Chromium's own sandbox is REQUIRED there. If the
  host does not allow it (Docker's default seccomp profile blocks it for non-root users), rendering fails, the log says so, and the static
  result is used. Either allow user namespaces (for Docker: Playwright's seccomp profile, or `--cap-add=SYS_ADMIN`), or accept the risk with
  `QAFG_CHROMIUM_SANDBOX=off`: a page that exploits Chromium could then read visitors' API keys from the server's memory.
- **Not verified:** the Docker image build, a real hosting platform, and a real provider call. Tested with a stand-in for the Anthropic SDK.

---

## HTTP API

| Endpoint | Purpose |
|---|---|
| `POST /api/generate` | Body: `{ language, framework, targetUrl, provider?, apiKey? }`. Returns generated files as JSON. |
| `POST /api/run-tests` | Writes files to a tempdir, installs deps, runs tests. Streams output via SSE. |
| `POST /api/download-zip` | Streams a zip of the provided files. |
| `POST /api/agents/repo/github` | Body: `{ url }` (public `https://github.com/owner/repo[/tree/ref]`). Downloads the repo zip and runs the Repo Analyst. Returns `{ repoContext, info }`. |
| `POST /api/agents/repo/zip` | Raw `application/zip` body (headers `X-QAFG-Filename`, `X-QAFG-Provider`, `X-QAFG-Api-Key`). Same result as the GitHub route. |
| `POST /api/agents/{intake,plan,architect,engineer}` | The agent pipeline. `plan`/`architect`/`engineer` accept an optional `repoContext`; `intake` accepts `hasRepo`. |
| `GET /api/providers` | Lists providers and their availability. |
| `GET /api/health` | Liveness. |

---

## Running locally

```bash
npm install
npm run dev:all   # Vite on :5173, Express on :3001
```

- `.env` is optional. The server boots without any keys — `claude-local` is the default provider.
- If `claude` isn't on the default PATH, set `CLAUDE_BIN=/full/path/to/claude` or prepend `~/.local/bin` to PATH.
- Python test runs need Python 3. `pythonBin.js` probes `python`, `py -3` and `python3` (Windows) or `python3` and `python` (elsewhere) with the run-scoped spawn, keeps those that report Python 3.x, and uses each one's own absolute `sys.executable` path (so launch never depends on the working directory). The Windows `python3` Store placeholder (exit code 9009) is skipped. Venv creation tries each interpreter in turn, so one without `venv`/`ensurepip` (e.g. Debian without `python3-venv`) falls back to the next. Override with `QAFG_PYTHON=/full/path/to/python`.
- `npm run docker:build && npm run docker:up` for containerized runs — but remember `claude-local` won't work inside the container.

---

## Current build status

Python / Playwright is the most mature path. C# / Playwright runs end-to-end via `dotnet test`.
Java and JavaScript/TypeScript prompts exist but have not been validated end-to-end.

Every generated framework now includes:

- Dependency file (`requirements.txt`, `.csproj`, `pom.xml`, `package.json`)
- 2–3 Page Object files and 2 test files (2 tests each)
- **`README.md`** with language-specific prerequisites, install commands, run command, browser/headed toggle, and project tree
- For Python: `conftest.py` with session-scoped `base_url`

**Known working demo targets:** Sauce Demo, The Internet (Dave Haeffner), DemoQA.
**Bot-protected sites:** The server pre-fetches the page's HTML and extracts real selectors
(titles, inputs, buttons, forms) before prompting the model — never guess selectors from URL alone.

---

## Phase 1 objectives — Playwright across all 5 languages

Consistent Playwright support across: **Python, Java, JavaScript, TypeScript, C# / .NET**.

Each language follows the same sequence: project setup → Page Object Model → test authoring
→ reporting → Docker support.

### Language-specific notes

**Python** (reference implementation)
- Runner: `pytest` + `pytest-playwright`
- Fixtures: session-scoped `base_url`, page objects injected via `conftest.py`
- **Sync Playwright API only** — `from playwright.sync_api import Page`. No `async/await`, no `@pytest.mark.asyncio`.
- Test execution: venv created per-run in a tempdir (see `runPythonTests` in `server.js`)

**C# / .NET**
- Runner: NUnit. All test methods are `async Task`.
- Browser install via `dotnet exec bin/Release/net8.0/playwright.dll install <browser>` after build.
- Browser/headed switching reads `Environment.GetEnvironmentVariable("BROWSER" / "HEADED")`.
- Test execution: `dotnet restore` → `dotnet build -c Release` → `dotnet test --logger trx`; TRX parsed to the common report shape.

**Java** — Maven + JUnit 5, sync Playwright API. Not yet validated end-to-end.

**JavaScript / TypeScript** — `@playwright/test` native runner. Not yet validated end-to-end.

---

## Code generation rules

These rules apply to all AI-generated framework output (encoded in the prompts in `server.js`):

1. **Do not pin package versions** unless the language requires it (C# PackageReference versions are pinned).
2. **Python sync API only.**
3. **Session-scoped `base_url` fixture** in Python `conftest.py`.
4. **No `base_page.py`** in simple scaffolds — keep the initial scaffold lean.
5. **Target demo sites by default.** Saucedemo is the primary default.
6. **Fetch and analyze actual HTML** before generating selectors for any custom URL.
7. **Always include a README.md** tailored to language + framework with prerequisites, install commands, run command, browser/headed toggle, and project tree.
8. **Defensive selectors and `is_loaded()` checks** — prefer `data-testid` / `aria-label` / CSS; use `page.title()` / `page.url` / `.count() > 0` rather than assuming specific elements.
9. **Never invent credentials; no modal/cookie-banner interaction.** A login test is written only when the page analysis lists demo
   credentials the page itself publishes (`demoCredentials.js`), defined once in a constant that an environment variable can override.
   Otherwise login is skipped. Modals and banners are unpredictable and break tests.

---

## Folder structure conventions

Generated frameworks follow this pattern (adapted per language):

```
<framework-name>/
  pages/                 # or Pages/ for C#
    login_page.<ext>
    inventory_page.<ext>
    cart_page.<ext>
  tests/                 # or Tests/ for C#
    test_login.<ext>
    test_navigation.<ext>
  conftest.<ext>          # Python only
  <deps-file>             # requirements.txt / pom.xml / package.json / .csproj
  README.md               # always present
```

---

## Phase roadmap (beyond Phase 1)

| Phase | Scope |
|-------|-------|
| Phase 1 | Playwright E2E across all 5 languages (current — Python and C# validated) |
| Phase 2 | Unit test runners + BDD (pytest, JUnit 5/TestNG, Jest/Vitest, SpecFlow) |
| Phase 3 | REST API testing (Requests+pytest, Rest-Assured, Supertest, RestSharp) |
| Phase 4 | Performance / load testing (Locust, Gatling, k6, NBomber) |

Phase 2+ should not start until all 5 Phase 1 language implementations are validated
end-to-end with passing tests on Sauce Demo.

---

## Security audit — remaining work

Only the remainder of C3 is outstanding.

### ✅ Done
- [x] **C1** Bind Express to `127.0.0.1`; lock CORS to Vite origin; per-process bearer token + `/api/session` bootstrap
- [x] **C4** Path-traversal guard (`safeJoin`) on file write and zip packaging; null-byte + `..` rejection
- [x] **H1** SSRF guard (`assertSafeUrl`): scheme allow-list, private-IP/IMDS block, DNS resolution check, 8s timeout, 200 KB cap
- [x] **C2** `npm install --ignore-scripts`; static scan (`scanGeneratedFiles`) rejects lifecycle hooks, shell-exec patterns, MSBuild `<Exec>`, curl/wget
- [x] **M3/M4** Subprocess hard-kill timeout (`runWithTimeout`, 10 min, env-configurable); tempdir `rm -rf` in `finally`
- [x] **M5 (partial)** Run-tests endpoint now returns generic "Test run failed" instead of raw error message
- [x] **L5** `/api/generate` validates `language`/`framework` against the known matrix and canonicalises the URL (`normalizeGenerateInput`).
- [x] **H4** Rate limiting via in-house `middleware/rateLimit.js` (per-IP fixed window, separate bucket per route group): `/api/agents/*` 15/min, `/api/generate` 10/min, `/api/run-tests` 5/min. Env overrides: `QAFG_{AGENT,GENERATE,RUNTESTS}_RATE_MAX` and `_RATE_WINDOW_MS` (validated by `config.js`: positive integers, window up to 2^31-1 ms; invalid values warn and fall back to the defaults). Routing is case-sensitive and the limiters sit behind `requireAuth`. Concurrent test runs are capped separately (`middleware/concurrencyGate.js`, `QAFG_MAX_CONCURRENT_RUNS`, default 2): extra requests get a 429. Every run executes under one deadline (`processScope.js`, `QAFG_RUN_TIMEOUT_MS`, default 20 min, covering install/download/build/test for every stack). Subprocesses are tracked per run (process group on POSIX, `taskkill /T` on Windows); on deadline, failure or timeout the whole tree is killed and reaped before the slot is released, and a cancelled run cannot start new processes. A run whose client disconnects keeps its slot until it finishes or hits the deadline. Windows tree-kill is untested.

- [x] **H3** API key moved to `sessionStorage` (`src/settingsStorage.js`; provider and flags stay in `localStorage`); a key left in `localStorage` by an older version is migrated out; the settings dialog warns when the page is not served from localhost. The dialog's draft lives in component state and is discarded when it closes without saving. Storage objects are obtained through `safeStorage` because merely reading `window.localStorage` can throw when storage is denied; settings then live in memory only.
- [x] **M1** Security headers with a strict CSP (`middleware/securityHeaders.js`, in-house so no new dependency; `helmet` is an option once installable). `style-src` keeps `'unsafe-inline'` for React inline styles; `script-src` is `'self'` only. Not exercised against a production build in a browser.
- [x] **M5** `/api/providers` no longer returns a raw error message (the rest were done earlier); a test fails if a route answers with `error.message`.
- [x] **M6** Startup key-status logs and content-bearing logs (raw model response, received file list, requirements content) are gated behind `DEBUG=qafg:*` (`debug.js`). Operational logs are unchanged.
- [x] **L3** `archiver` errors no longer throw inside an event callback: a clean 500 if nothing was sent, else the connection is dropped.
- [x] **L4** `detectProviders()` caches the `claude --version` probe for 30 s, counted from when the probe finishes. One pending probe is shared by all callers until it settles (never replaced), and a hung CLI is killed with its process tree after `QAFG_PROBE_TIMEOUT_MS` (default 10 s) and reported unavailable.
- [x] **L6** No `dangerouslySetInnerHTML`, `innerHTML`, `eval` or similar in `src/`; `tests/security.test.js` fails if one appears.

Tests: `npm test` (node's built-in runner with its own file discovery). Fixtures that are POSIX shell scripts skip themselves on Windows.

- [~] **C3** Sandboxed test execution, **Python only, opt-in, not yet run against a real Docker daemon** (`sandbox.js`, `sandbox/python.Dockerfile`). See below.

### Sandboxed test execution (C3)

`QAFG_SANDBOX=docker` runs a Python test run inside throwaway Docker containers instead of on the host. Build the image once with `npm run sandbox:build`. Default is `off` (unchanged behavior); a value other than `docker` or `off` is an error, so a typo cannot turn the protection off.

- **Two phases.** Install (network: `pip install`, browser download) and test. Each is a fresh container.
- **Hardening** (`dockerRunArgs`, tested as data): `--cap-drop ALL`, `no-new-privileges`, `--read-only` root with a small `/tmp` tmpfs, `--pids-limit 512`, memory and CPU caps (`QAFG_SANDBOX_MEMORY`, `QAFG_SANDBOX_CPUS`, swap equals memory), the server's own uid, and exactly one bind mount (the run's temp directory at `/work`). Only an explicit environment is passed, so none of the server's environment (API keys) reaches generated code.
- **Network deviates from the original audit text.** The audit asked for `--network=none` during tests, but the tests must reach the site under test, so the test phase keeps network (`bridge`) by default. That means generated code can still make outbound requests (exfiltration, internal-network probing). `QAFG_SANDBOX_TEST_NETWORK=none` removes the network for runs that need none. Closing this properly needs an egress allow-list (only the target host), which is not built.
- **Fail closed.** With the sandbox on, JavaScript, TypeScript, Java and C# runs are refused with a message; they are not run on the host. Headed mode is not available (no display); runs are headless.
- **Cleanup.** Each container is named and removed with `docker rm -f` after its phase (on success, failure, timeout or disk-limit stop; `QAFG_SANDBOX_PHASE_TIMEOUT_MS`, default 10 min). The removal is bounded, retried, and must be CONFIRMED ("no such container" counts); if it cannot be, the phase fails rather than passing silently. Killing the `docker run` client does not stop its container, so the teardown is also registered with the run scope (`registerCleanup` in `processScope.js`) and `runWithDeadline` awaits it before the slot is freed.
- **Setup phase** (the network-enabled one) does not execute anything from the generated project: it starts in `/` with `python -I`, deletes `venv`, `.browsers` and `.home` from the workspace first, runs `pip --isolated install --only-binary=:all:` (no config files, no `PIP_*` variables, wheels only so no dependency `setup.py` runs), and `requirements.txt` must be plain requirement lines (no pip options, URLs, VCS links or paths). Egress in this phase is not restricted.
- **Disk.** `/work` is a host bind mount. A watchdog (every 2 s) stops the container if the workspace exceeds `QAFG_SANDBOX_DISK_MB` (default 3072) or 300,000 entries. This is a watchdog, not a hard quota: a fast writer can overshoot between checks. A hard quota needs a size-limited volume (for example an XFS project quota or a loop-mounted image), not built.
- **Report is untrusted.** The pytest report comes from a container-writable directory, so the host opens it without following links (`O_NOFOLLOW`, plus an `lstat` check), requires a regular file, caps it at 5 MB, and forwards only a capped, typed shape (2000 tests, 20,000 chars per text field).
- **Local targets.** A framework whose files point at `localhost`, `127.x`, `[::1]` or `0.0.0.0` is refused up front, because inside the container those are the container itself. Use a URL the container can reach or `QAFG_SANDBOX=off`.
- **Reported settings.** The report shows the effective browser settings (always headless, no slow motion in the sandbox), not the requested ones.
- **Not verified:** nothing here was run against a real Docker daemon (none was available). Tested with a fake `docker` on `PATH` that records its calls. The image build, `python -I -m playwright install` and `pip --isolated` inside the container, Chromium in a read-only container, bind-mount ownership and the O_NOFOLLOW behavior on Windows are untested.
- Does not apply when the server itself runs in the provided Docker image (no Docker socket there); use it on a host with Docker.

### 🔲 To do

| ID | Severity | Item |
|----|----------|------|
| C3 | Critical | Remaining: sandbox runners for JavaScript/TypeScript, Java and C#; an egress allow-list for the setup and test phases; a hard disk quota; verify against a real Docker daemon. |

---

## Portfolio context

Portfolio piece targeting QA engineers and senior devs. Code quality, UX polish, and
real-world usability matter. Avoid toy implementations — handle actual constraints
(bot protection, browser compatibility, multi-provider AI, Docker reproducibility).
