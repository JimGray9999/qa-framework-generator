---
name: generate-framework
description: Generate a complete, runnable test automation framework for a website from its URL, a test framework (Playwright, Selenium, Cypress) and a language (Python, TypeScript, JavaScript, Java, C#). Analyzes the live site, designs test cases, builds a page model and writes, runs and verifies the project. Use whenever someone wants to generate, scaffold, bootstrap or create test automation, E2E tests, UI tests or a QA framework for a site or URL, even if they do not say "framework". To move an existing suite to another framework, use convert-framework instead.
argument-hint: "<url> <framework> <language> [page pattern] [output dir]"
---

# Generate a test framework

Request: $ARGUMENTS

This skill runs four stages in order. Each one reads the previous stage's file from `<output>/.qa/`, so a stage can be redone without starting over. File formats: `${CLAUDE_PLUGIN_ROOT}/references/artifacts.md`.

## 1. Settle the inputs

Take these from the request, in whatever order or wording they appear:

| Input | If missing |
|---|---|
| Site URL | Ask. Nothing works without it. |
| Framework and language | Ask for whichever is missing, together in one question. If the current project already has a test stack, suggest that one. If you cannot ask, use Playwright with TypeScript and say so. |
| Page pattern | Page Object Model |
| Output directory | `./<site-name>-tests` |
| Scope, such as "checkout only" | The main journeys on the pages you can reach |
| Test credentials | Work on public pages only |

Check the framework and language pair in `${CLAUDE_PLUGIN_ROOT}/references/targets.md`. Some pairs cannot exist (Cypress has no Python API). Say so and offer the closest valid pair, rather than silently switching.

Always create a directory for the project, rather than writing into the folder the user started in, unless they asked for that. Turn it into an absolute path now, based on that starting folder, and use the absolute path in every command and every stage. A `cd` along the way can otherwise put files somewhere the user will not find them.

If the output directory exists and has files in it, do not overwrite them. Pick a new name or ask.

Credentials come from the user only. If a login page prints demo credentials, as Sauce Demo does, tell the user you saw them and ask whether to use them. They may already have said so in the request.

## 2. Run the stages

Invoke each skill with the Skill tool, passing the inputs it needs and the output directory:

1. `qa-framework:analyze-site` writes `.qa/site-analysis.json`
2. `qa-framework:design-test-cases` writes `.qa/test-cases.md`
3. `qa-framework:build-page-model` writes `.qa/page-model.json`
4. `qa-framework:build-framework` writes the project, then runs it

Go straight from one stage to the next. Stop between stages only when:
- the site could not be reached or served a bot check, because everything after that would be guesswork
- the user asked to review the test cases before code is written

## 3. Report

Give the user:
- where the project is, and the command that runs it
- the real result of the last run: passed, failed, skipped
- what is covered, in a line or two
- what is not covered and why, such as pages behind a login you had no credentials for
- likely bugs in the site found along the way, kept apart from test failures

If the tests were not run, or some fail, lead with that.
