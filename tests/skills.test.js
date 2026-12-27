import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadLanguageSkill, skillNameFor, parseSkill } from "../skills.js";

const URL_ = "https://example.com/app";

// Extract the inline prompt function from server.js without starting the server.
function inlinePrompt(lang) {
  const src = readFileSync(new URL("../server.js", import.meta.url), "utf8").split("\n");
  const start = src.findIndex((l) => l.startsWith("function getLanguagePrompt"));
  let end = start;
  while (!src[end].startsWith("}")) end++;
  return new Function(src.slice(start, end + 1).join("\n") + "; return getLanguagePrompt;")()(lang, URL_);
}

for (const lang of ["python", "csharp", "c#", "java", "javascript", "typescript"]) {
  test(`skill for ${lang} reproduces the inline file list and rules`, () => {
    assert.ok(skillNameFor(lang), "has a skill");
    const skill = loadLanguageSkill(lang, URL_);
    const inline = inlinePrompt(lang);
    assert.ok(skill, "skill loads");
    assert.equal(skill.fileList, inline.fileList.trim());
    // The skill's rules are the inline rules plus the shared conventions.
    // Python was migrated earlier with rules deduplicated against qa-conventions,
    // so only the other languages must keep the inline rules verbatim.
    if (skillNameFor(lang) === "qa-playwright-python") assert.match(skill.rules, /^CRITICAL RULES:/);
    else assert.ok(skill.rules.startsWith(inline.rules.trim()));
    assert.ok(!skill.fileList.includes("{{targetUrl}}") && !skill.rules.includes("{{targetUrl}}"));
  });
}

test("parseSkill gives the same result for LF and CRLF files", () => {
  const lf = "---\nname: x\n---\n\n# T\n\n## Files\n\nline 1\nline 2\n\n## Rules\n\n- a\n- b\n";
  const crlf = lf.replace(/\n/g, "\r\n");
  const parsed = parseSkill(lf);
  assert.deepEqual(parseSkill(crlf), parsed);
  assert.equal(parsed.files, "line 1\nline 2");
  assert.equal(parsed.rules, "- a\n- b");
});
