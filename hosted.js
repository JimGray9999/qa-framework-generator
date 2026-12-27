// Hosted mode (QAFG_HOSTED=true): the settings for running this app as a public website.
//
// It generates and downloads only. Visitors bring their own AI key; the server never uses its own keys
// or a local Claude login, and never runs generated code. See "Hosted mode" in CLAUDE.md.

// Strict on purpose: a typo must stop the server, not quietly start it with local-mode permissions.
export function isHosted(env = process.env) {
  const value = String(env.QAFG_HOSTED ?? "").trim().toLowerCase();
  if (value === "" || value === "false") return false;
  if (value === "true") return true;
  throw new Error(`QAFG_HOSTED must be "true" or "false", got "${env.QAFG_HOSTED}"`);
}

export function hostedConfig(env = process.env) {
  if (!isHosted(env)) return { hosted: false, publicOrigin: null, trustProxy: 0 };

  let url;
  try { url = new URL(env.QAFG_PUBLIC_ORIGIN); } catch { url = null; }
  const local = url && ["localhost", "127.0.0.1"].includes(url.hostname);
  // Visitors send API keys to this origin, so plain http is accepted only for a local trial run.
  if (!url || url.origin === "null" || !(url.protocol === "https:" || (url.protocol === "http:" && local))) {
    throw new Error("Hosted mode needs QAFG_PUBLIC_ORIGIN set to the site's https address, for example https://qa.example.com");
  }

  // How many reverse proxies sit in front. Too low and all visitors share one rate limit; too high and
  // a visitor can forge their address, so it has to be stated, not guessed.
  const hops = String(env.QAFG_TRUST_PROXY ?? "").trim();
  if (!/^\d$/.test(hops)) {
    throw new Error("Hosted mode needs QAFG_TRUST_PROXY set to the number of reverse proxies in front of the app (0 if none; it differs per platform, see README.md)");
  }
  return { hosted: true, publicOrigin: url.origin, trustProxy: Number(hops) };
}
