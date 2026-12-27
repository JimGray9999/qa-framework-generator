---
name: build-framework
description: Write a runnable test automation project from a page model and test cases, in Playwright, Selenium or Cypress and Python, TypeScript, JavaScript, Java or C#, then install it, run it and fix it until the results are real. Use when a page model or test cases already exist and need to become code, or as the last stage of generating a test framework.
argument-hint: "[output dir] <framework> <language>"
---

# Build the framework

Request: $ARGUMENTS

Reads `site-analysis.json`, `test-cases.md` and `page-model.json` from `<output>/.qa/`, running the earlier stages if they are missing.

## 1. Read the references

- `${CLAUDE_PLUGIN_ROOT}/references/targets.md` to find the framework file for this pair
- that framework file, for layout, configuration, commands and known traps
- `${CLAUDE_PLUGIN_ROOT}/references/quality.md`, for the rules all generated code follows

## 2. Check the tools on this machine

Check that the runtime exists and is new enough before writing files that depend on it. The default command can be an old version while a newer one is installed beside it, so look for both (`python3 --version`, then `python3.13`, `python3.12` and so on). If the runtime is missing, still write the project, and tell the user it has not been run.

## 3. Write the project

Write it into `<output>`, next to `.qa/`. Implement every case in `test-cases.md` and put its ID in the test, so that a failure leads back to the case. Use the locators in `page-model.json` as they are.

Include a README with prerequisites, install and run commands, browser and headed options, required environment variables, and the project tree. Include a `.gitignore` covering dependencies, reports, `.env` and `.qa/screenshots/`.

## 4. Run it

Install the dependencies and run the whole suite headless. When a test fails, find out why before changing anything:

- **Wrong locator or timing**: fix the page model or the wait. Update `page-model.json` too, so the two stay in step.
- **Wrong expectation**: look at the page again and correct both the case and the test.
- **The site is wrong**: leave the test failing, or mark it as an expected failure with a reason, and report a possible defect.

Do not get to green by weakening an assertion, adding a sleep, skipping a test or adding retries. A suite that passes that way is worse than one that fails, because people will trust it.

If the same test still fails after three different fixes, stop and report what you found.

## 5. Prove the tests can fail

Pick one test per file, change its expected value, and check that it fails. Then restore the value and run the full suite once more. A test that passes with the wrong expectation is checking nothing.

## 6. Report

Give the location, the run command, the actual counts from the final run, which case IDs are implemented, and anything skipped or unverified.
