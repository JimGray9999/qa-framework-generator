// Loaded with `node --import` into a server under test: stands in for the OpenAI-compatible providers.
// The visitor's key picks the behavior, and every failure repeats the key back, as a careless provider might.
const real = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  if (!/^https:\/\/api\.(openai\.com|x\.ai|perplexity\.ai)\//.test(String(url))) return real(url, options);
  const key = options.headers.Authorization.replace("Bearer ", "");
  const reply = (status, text) => new Response(text, { status });
  if (key.includes("http400")) return reply(400, `bad request for ${key}`);
  if (key.includes("http401")) return reply(401, `Incorrect API key provided: ${key}`);
  if (key.includes("http500")) return reply(500, `upstream crash, authorization was ${key}`);
  if (key.includes("network")) throw Object.assign(new TypeError(`fetch failed for ${key}`), { cause: { headers: options.headers } });
  if (key.includes("nothttp")) return reply(200, `<html>${key}</html>`);
  const content = key.includes("garbage")
    ? `${key} is not JSON`
    : JSON.stringify({ files: [{ name: "README.md", path: "", content: `for ${key.slice(-4)}` }], summary: "ok" });
  await new Promise((r) => setTimeout(r, Math.random() * 60));
  return reply(200, JSON.stringify({ choices: [{ message: { content } }] }));
};
