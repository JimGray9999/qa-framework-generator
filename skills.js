import { readFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const SKILLS_DIR = join(dirname(fileURLToPath(import.meta.url)), "skills");

// Every supported language has a skill; getLanguagePrompt() stays as the fallback
// if a SKILL.md is missing or malformed.
const LANGUAGE_SKILLS = {
  python: "qa-playwright-python",
  csharp: "qa-playwright-csharp",
  "c#": "qa-playwright-csharp",
  java: "qa-playwright-java",
  javascript: "qa-playwright-javascript",
  typescript: "qa-playwright-typescript"
};

export function skillNameFor(language) {
  return LANGUAGE_SKILLS[(language || "python").toLowerCase()] || null;
}

// Parses SKILL.md text into { "<heading, lowercased>": body }. Accepts LF or CRLF:
// git on Windows checks files out with CRLF, which used to defeat the heading match.
export function parseSkill(text) {
  const raw = String(text).replace(/\r\n?/g, "\n");
  const body = raw.replace(/^---\n[\s\S]*?\n---\n/, "");
  const sections = {};
  let current = null;
  for (const line of body.split("\n")) {
    const m = line.match(/^## (.+)$/);
    if (m) { current = m[1].trim().toLowerCase(); sections[current] = []; }
    else if (current) sections[current].push(line);
  }
  for (const k of Object.keys(sections)) sections[k] = sections[k].join("\n").trim();
  return sections;
}

function readSkill(name) {
  const file = join(SKILLS_DIR, name, "SKILL.md");
  if (!existsSync(file)) return null;
  return parseSkill(readFileSync(file, "utf8"));
}

// Returns { fileList, rules } in the same shape as getLanguagePrompt(), or null
// if the language has no skill (or its SKILL.md is missing/incomplete).
export function loadLanguageSkill(language, targetUrl) {
  const name = skillNameFor(language);
  if (!name) return null;
  const lang = readSkill(name);
  if (!lang?.files || !lang?.rules) return null;
  const shared = readSkill("qa-conventions");
  const fill = (s) => s.replaceAll("{{targetUrl}}", () => targetUrl);
  return {
    fileList: fill(lang.files),
    rules: fill([lang.rules, shared?.rules].filter(Boolean).join("\n")),
    skill: name
  };
}
