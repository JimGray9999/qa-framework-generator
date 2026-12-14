// Finds demo credentials that a page publishes about ITSELF ("Accepted usernames are: ...",
// "Password for all users: ...", as on Sauce Demo), so generated login tests can use them
// instead of guessing or skipping login.
//
// This is a deliberate, narrow exception to credential redaction. Page text is attacker-controlled,
// so the extractor is strict: it needs an explicit "accepted/demo/test/sample ... usernames|logins|
// credentials ... :" phrase AND a "password ... :" phrase after it, takes at most MAX_USERS tokens
// from a small character set, and a password only from a set that is safe inside a string literal in
// every generated language. Nothing else from the page can ride along. The match is heuristic, so the
// prompt labels it as such.

const MAX_USERS = 8;
const INTRO = /\b(?:accepted|demo|test|sample|example|valid|available)\s+(?:user\s*names?|logins?|credentials|accounts?|users)\b[^:]{0,40}:/i;
const USER_TOKEN = /^[A-Za-z0-9_.@+-]{2,40}$/;
const PASSWORD_PHRASE = /\bpass(?:word)?s?\b[^:]{0,40}:\s*([A-Za-z0-9_.@+!=-]{2,40})(?![^\s])/i;

export function extractDemoCredentials(html) {
  // Bounded tag stripping: a tag longer than 300 characters is left as text rather than scanned.
  const text = String(html ?? "")
    .slice(0, 120_000)
    .replace(/<[^>]{0,300}>/g, " ")
    .replace(/&[a-z#0-9]{1,8};/gi, " ")
    .replace(/\s+/g, " ")
    .slice(0, 60_000);

  const intro = INTRO.exec(text);
  if (!intro) return null;
  const tail = text.slice(intro.index + intro[0].length, intro.index + intro[0].length + 600);

  const pw = PASSWORD_PHRASE.exec(tail);
  if (!pw) return null;

  const usernames = [];
  for (const raw of tail.slice(0, pw.index).split(/[\s,;]+/)) {
    if (!raw) continue;
    if (!USER_TOKEN.test(raw) || usernames.length >= MAX_USERS) break;
    if (!usernames.includes(raw)) usernames.push(raw);
  }
  // Plain English words after the phrase are not usernames: need two names, or one that looks like an account id.
  if (usernames.length < 2 && !usernames.some((u) => /[_.@\d-]/.test(u))) return null;
  return { usernames, password: pw[1] };
}
