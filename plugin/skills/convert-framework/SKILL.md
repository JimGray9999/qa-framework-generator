---
name: convert-framework
description: Convert or migrate an existing test automation suite to a different framework, language or both, such as Selenium to Playwright, Cypress to Playwright, or Java to TypeScript, keeping every test and assertion accounted for. Use whenever someone wants to migrate, port, convert, translate, rewrite or move their existing UI or E2E tests, page objects or automation framework to another tool or language.
argument-hint: "<path to existing suite> <target framework> [target language] [page pattern] [output dir]"
---

# Convert a test framework

Request: $ARGUMENTS

A conversion succeeds when the new suite checks what the old one checked. Code that merely looks right is the main risk: a dropped assertion still passes. So count first, convert, then account for every test.

## 1. Settle the inputs

- **Source path**: ask if it is missing. Detect its framework, language, runner and page pattern from the files.
- **Target framework**: ask if it is missing.
- **Target language**: keep the source language unless the user names another or the target does not support it. Check `${CLAUDE_PLUGIN_ROOT}/references/targets.md`.
- **Page pattern**: keep the source's structure unless asked to change it. If it has none and locators repeat across tests, use POM and say so.
- **Output directory**: a new one next to the source, named `<source>-<target framework>`. Work out its absolute path now and use that throughout, so that a `cd` cannot move it.

Never edit the source suite. The user needs it to compare against, and to keep running until they trust the new one.

## 2. Take inventory

```bash
node "${CLAUDE_SKILL_DIR}/scripts/inventory.mjs" <source> --out <output>/.qa/source-inventory.json
```

This lists each test with its assertion count, and flags sleeps, alerts, frames, windows and similar. It matches patterns, so treat it as a checklist to confirm and not as the truth. Read every source file as well. Look for what it cannot see:
- assertions inside page objects or helpers
- hooks, fixtures, data providers and custom commands
- base classes, driver factories, listeners, Grid or cloud settings, and CI files
- tests that are disabled, and why

For a large suite (more than about 40 tests), convert shared code and one representative test file first, get that running, then continue file by file.

## 3. Get a baseline

Run the source suite if its tools are available. Record passed, failed and skipped in `.qa/`. Without a baseline you cannot tell a conversion mistake from a test that was already broken. If it cannot be run, say so in the report and continue.

If running it could change real data, ask first.

## 4. Convert

Read the target's file from `${CLAUDE_PLUGIN_ROOT}/references/frameworks/`, `${CLAUDE_PLUGIN_ROOT}/references/quality.md`, and:
- `references/semantics.md` for every conversion
- `references/selenium-playwright.md` for Selenium and Playwright, either way
- `references/cypress.md` when Cypress is the source or the target

Those three are in `${CLAUDE_SKILL_DIR}`.

Work in this order: configuration, fixtures and hooks, page objects, helpers, tests.

- **Convert meaning, not syntax.** An explicit wait before a click usually disappears in Playwright. A wait that proved something happened becomes an assertion.
- **Keep locator values** unless they fail. Changing locators and framework together makes failures hard to trace. List weak ones as follow-ups.
- **Keep test names** recognizable, and keep tags, groups and data-driven cases.
- **Keep disabled tests disabled**, with their reason.
- **Keep the source's bugs visible.** If a source test asserts nothing or cannot fail, convert it as it is and report it.
- **Do not copy secrets.** Move hard-coded credentials to environment variables and tell the user where they were.

Where something has no equivalent, leave a skipped test with a reason. Do not leave it out.

## 5. Run and compare

Install and run the new suite, then investigate failures as described in the "Run it" section of the `qa-framework:build-framework` skill. Do not weaken assertions to get to green.

Run the inventory on the new suite:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/inventory.mjs" <output> --out <output>/.qa/target-inventory.json
```

Compare the two test by test. Fewer tests or fewer assertions needs an explanation for each one. Then change one expected value per file, confirm that the test fails, and restore it.

## 6. Write the report

Save `<output>/MIGRATION.md`:

```markdown
# Migration: <source> to <target>

| | Source | Target |
|---|---|---|
| Tests (data-driven cases counted) | | |
| Assertions | | |
| Last run: passed / failed / skipped | | |

## Test mapping
| Source test | Target test | Assertions (source → target) | Status | Notes |

## Changed on purpose
Waits removed, sleeps replaced, behavior that differs

## Not converted
Item, reason, suggested next step

## Found in the source suite
Tests that cannot fail, hard-coded secrets, weak locators

## Still to do
CI pipeline, Grid or cloud settings, team setup
```

Status is `converted`, `converted, differs`, `skipped` or `not converted`. Every source test has a row.

In your reply, give the two run results side by side, anything not converted, and the command to run the new suite.
