import Anthropic from "@anthropic-ai/sdk";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { resolveClaudeBin, spawnClaude } from "./claudeBin.js";
import { isolatedClaudeSpec } from "./claudeIsolation.js";
import { envInt, MAX_TIMER_MS } from "./config.js";
import { killTree, markOwnGroup } from "./processScope.js";
import { isHosted } from "./hosted.js";
import { createConcurrencyGate } from "./middleware/concurrencyGate.js";

// Errors the user can act on (missing key, CLI not installed) are safe to show verbatim.
function exposed(message) {
  const err = new Error(message);
  err.expose = true;
  return err;
}

const SYSTEM_PROMPT = `You are a code generation assistant that outputs ONLY valid JSON.

CRITICAL RULES FOR VALID JSON:
1. All strings must use double quotes
2. Inside string values, escape double quotes as \\"
3. Inside string values, escape newlines as \\n
4. Inside string values, escape backslashes as \\\\
5. No trailing commas
6. No comments
7. Keep code CONCISE - no lengthy docstrings, minimal comments

Your entire response must be a single valid JSON object, nothing else.`;

const API_TIMEOUT_MS = 300_000;

// Provider failures the user can fix get a clear message; the provider's own text stays out of it.
function providerError(label, status) {
  if (status === 401 || status === 403) return exposed(`${label} rejected the API key. Check it in Settings.`);
  if (status === 429) return exposed(`${label} says this key is over its rate limit or out of credit. Try again later or check your account.`);
  return null;
}

async function callAnthropicAPI({ apiKey, userPrompt, system = SYSTEM_PROMPT }) {
  const key = apiKey || process.env.ANTHROPIC_API_KEY;
  if (!key) throw exposed("No Anthropic API key provided. Enter one in Settings or choose a different provider.");
  // Hosted: use the visitor's key alone, never a token from the server's environment.
  const client = new Anthropic({ apiKey: key, timeout: API_TIMEOUT_MS, maxRetries: 1, ...(isHosted() ? { authToken: null } : {}) });
  let message;
  try {
    // Streamed because the output can be long; max_tokens includes the model's thinking.
    message = await client.messages.stream({
      model: process.env.QAFG_ANTHROPIC_MODEL || "claude-sonnet-5-6",
      max_tokens: 32000,
      system,
      messages: [{ role: "user", content: userPrompt }]
    }).finalMessage();
  } catch (error) {
    throw providerError("Anthropic", error?.status) || error;
  }
  if (message.stop_reason === "refusal") throw exposed("The model declined this request.");
  if (message.stop_reason === "max_tokens") throw exposed("The model's answer was too long and got cut off. Try again, or ask for fewer tests.");
  // The first block can be a thinking block, so pick out the text.
  return message.content.filter((block) => block.type === "text").map((block) => block.text).join("");
}

async function callOpenAICompatible({ apiKey, userPrompt, model, url, providerLabel, system = SYSTEM_PROMPT }) {
  if (!apiKey) throw exposed(`No ${providerLabel} API key provided. Enter one in Settings or choose a different provider.`);
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      max_tokens: 8000,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userPrompt }
      ]
    })
  });
  if (!response.ok) {
    const err = await response.text();
    throw providerError(providerLabel, response.status) || new Error(`${providerLabel} API error ${response.status}: ${err}`);
  }
  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

async function callOpenAI({ apiKey, userPrompt, model = "gpt-4o", system }) {
  return callOpenAICompatible({
    apiKey: apiKey || process.env.OPENAI_API_KEY,
    userPrompt, model, system,
    url: "https://api.openai.com/v1/chat/completions",
    providerLabel: "OpenAI"
  });
}

async function callGrok({ apiKey, userPrompt, model = "grok-2-latest", system }) {
  return callOpenAICompatible({
    apiKey: apiKey || process.env.XAI_API_KEY || process.env.GROK_API_KEY,
    userPrompt, model, system,
    url: "https://api.x.ai/v1/chat/completions",
    providerLabel: "Grok (xAI)"
  });
}

async function callPerplexity({ apiKey, userPrompt, model = "sonar-pro", system }) {
  return callOpenAICompatible({
    apiKey: apiKey || process.env.PERPLEXITY_API_KEY,
    userPrompt, model, system,
    url: "https://api.perplexity.ai/chat/completions",
    providerLabel: "Perplexity"
  });
}

// Calls the locally installed Claude Code CLI (`claude -p`) which uses the user's
// logged-in session — no API key required.
async function callClaudeLocal({ userPrompt, system = SYSTEM_PROMPT, isolated = false }) {
  const claudeBin = resolveClaudeBin();
  // Isolated mode (untrusted source-derived prompts): no tools, MCP servers or hooks, an
  // allow-listed environment and an empty scratch directory (see claudeIsolation.js).
  // Anything else is launched exactly as before.
  let args = ["-p", "--output-format", "text"];
  let childEnv;
  let cwd;
  if (isolated) {
    const spec = isolatedClaudeSpec({ bin: claudeBin });
    args = spec.args;
    childEnv = spec.env;
    cwd = await mkdtemp(join(tmpdir(), "qafg-claude-"));
  } else {
    // Strip ANTHROPIC_API_KEY from env so claude uses the subscription login
    // instead of falling back to API-key billing (which may be out of credits).
    childEnv = { ...process.env };
    delete childEnv.ANTHROPIC_API_KEY;
    delete childEnv.ANTHROPIC_AUTH_TOKEN;
  }
  try {
    return await new Promise((resolve, reject) => {
      const fullPrompt = `${system}\n\n${userPrompt}`;
      console.log(`[claude-local] using binary: ${claudeBin}${isolated ? " (isolated: no tools, MCP or hooks)" : ""}`);
      const proc = spawnClaude(claudeBin, args, {
        stdio: ["pipe", "pipe", "pipe"],
        env: childEnv,
        ...(cwd ? { cwd } : {}),
        // POSIX: own process group, so a timeout can stop the CLI and anything it started.
        // (Windows uses taskkill /T, which covers the cmd.exe shell of a .cmd wrapper.)
        detached: process.platform !== "win32",
      });
      markOwnGroup(proc);
      let stdout = "";
      let stderr = "";
      // A CLI that never answers (stalled network, a prompt it cannot act on) must not pin the
      // request, the process and the scratch directory forever.
      const timeoutMs = envInt("QAFG_CLAUDE_TIMEOUT_MS", 300_000, { max: MAX_TIMER_MS });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        // Stop the whole process tree and wait until it is confirmed gone BEFORE rejecting: the
        // caller's `finally` removes the scratch directory, which must not race a live process.
        killTree(proc).then(() => reject(exposed(`The local Claude CLI did not respond within ${Math.round(timeoutMs / 1000)} seconds and was stopped. Try again, or choose a different provider.`)));
      }, timeoutMs);
      proc.stdout.on("data", (d) => (stdout += d.toString()));
      proc.stderr.on("data", (d) => (stderr += d.toString()));
      proc.on("error", (err) => {
        if (timedOut) return;
        clearTimeout(timer);
        if (err.code === "ENOENT") {
          reject(exposed("Local Claude CLI not found. Install Claude Code (https://claude.com/claude-code), set CLAUDE_BIN to its full path, or pick a different provider."));
        } else {
          reject(err);
        }
      });
      proc.on("close", (code) => {
        if (timedOut) return;
        clearTimeout(timer);
        if (code !== 0) {
          reject(new Error(`claude CLI exited ${code}: ${stderr || stdout}`));
        } else {
          resolve(stdout);
        }
      });
      // If the CLI exits immediately (not logged in, bad binary) writing to its stdin raises
      // EPIPE; swallow it so the "close" handler reports the CLI's real error instead of
      // the unhandled stream error taking the whole server down.
      proc.stdin.on("error", () => {});
      proc.stdin.write(fullPrompt);
      proc.stdin.end();
    });
  } finally {
    if (cwd) await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}

// `isolated` marks a prompt that contains untrusted content (repository source). Only the
// local Claude CLI needs special handling; the API providers are tool-free by construction.
export async function generateWithProvider(args) {
  if (!isHosted()) return callProvider(args);
  checkHostedRequest(args);
  hostedGate ??= createConcurrencyGate(envInt("QAFG_MAX_CONCURRENT_GENERATIONS", 8));
  const release = hostedGate.tryAcquire();
  if (!release) throw exposed("The site is busy right now. Try again in a minute.");
  try {
    return await callProvider(args);
  } finally {
    release();
  }
}

// Public site: only API providers, only with the visitor's own key. Without this check the calls below
// would fall back to keys in the server's environment, or to the operator's Claude login.
const HOSTED_PROVIDERS = new Set(["anthropic-api", "openai", "grok", "perplexity"]);
let hostedGate = null;
export function checkHostedRequest({ provider, apiKey }) {
  if (!HOSTED_PROVIDERS.has(String(provider || "anthropic-api").toLowerCase())) {
    throw exposed("That AI provider is not available on this site. Choose another one in Settings.");
  }
  if (typeof apiKey !== "string" || !/^[\x21-\x7e]{8,512}$/.test(apiKey)) {
    throw exposed("This site needs your own API key. Add it in Settings.");
  }
}

async function callProvider({ provider, apiKey, userPrompt, model, system, isolated = false }) {
  switch ((provider || "anthropic-api").toLowerCase()) {
    case "claude-local":
      return await callClaudeLocal({ userPrompt, system, isolated });
    case "openai":
      return await callOpenAI({ apiKey, userPrompt, model, system });
    case "grok":
      return await callGrok({ apiKey, userPrompt, model, system });
    case "perplexity":
      return await callPerplexity({ apiKey, userPrompt, model, system });
    case "anthropic-api":
    default:
      return await callAnthropicAPI({ apiKey, userPrompt, system });
  }
}

// `claude --version` is a process spawn, and the UI polls this route, so the probe result is cached
// for 30 s (audit L4). Concurrent callers share one in-flight probe. Key flags are read fresh.
// `claude --version` is a process spawn, and the UI polls this route, so the result is cached for 30 s
// (audit L4). The 30 s starts when a probe FINISHES, and one pending probe is shared by every caller
// until it settles, so a slow CLI can never cause a second spawn. The probe is bounded: a CLI that
// hangs is killed (with anything it started) and reported unavailable.
const DETECT_TTL_MS = 30_000;
let claudeCache = null;   // { at, value }: the last finished probe
let claudePending = null; // the probe in flight, shared
export function clearProviderCache() { claudeCache = null; claudePending = null; }

function probeClaude() {
  return new Promise((resolve) => {
    const bin = resolveClaudeBin();
    const timeoutMs = envInt("QAFG_PROBE_TIMEOUT_MS", 10_000, { max: MAX_TIMER_MS });
    const proc = spawnClaude(bin, ["--version"], { stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    markOwnGroup(proc);
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { killTree(proc).then(() => finish(false)); }, timeoutMs);
    proc.on("error", () => finish(false));
    proc.on("close", (code) => finish(code === 0));
  });
}

async function claudeAvailable(probe) {
  if (claudeCache && Date.now() - claudeCache.at < DETECT_TTL_MS) return claudeCache.value;
  if (!claudePending) {
    const pending = new Promise((resolve) => resolve(probe())).catch(() => false).then((value) => {
      claudeCache = { at: Date.now(), value };
      return value;
    }).finally(() => { if (claudePending === pending) claudePending = null; });
    claudePending = pending;
  }
  return claudePending;
}

// `probe` can be replaced in tests.
export async function detectProviders({ probe = probeClaude } = {}) {
  if (isHosted()) {
    const needsKey = (label) => ({ available: true, requiresKey: true, hasEnvKey: false, label });
    return {
      "anthropic-api": needsKey("Anthropic API (Claude)"),
      "openai": needsKey("OpenAI (ChatGPT)"),
      "grok": needsKey("Grok (xAI)"),
      "perplexity": needsKey("Perplexity"),
    };
  }
  const claudeLocal = await claudeAvailable(probe);
  return {
    "claude-local": { available: claudeLocal, requiresKey: false, label: "Claude (Local CLI)" },
    "anthropic-api": { available: true, requiresKey: true, hasEnvKey: !!process.env.ANTHROPIC_API_KEY, label: "Anthropic API (Claude)" },
    "openai": { available: true, requiresKey: true, hasEnvKey: !!process.env.OPENAI_API_KEY, label: "OpenAI (ChatGPT)" },
    "grok": { available: true, requiresKey: true, hasEnvKey: !!(process.env.XAI_API_KEY || process.env.GROK_API_KEY), label: "Grok (xAI)" },
    "perplexity": { available: true, requiresKey: true, hasEnvKey: !!process.env.PERPLEXITY_API_KEY, label: "Perplexity" }
  };
}
