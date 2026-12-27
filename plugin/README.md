# qa-framework

A Claude Code plugin that does two things:

- **Generates** a test automation framework from a live website
- **Converts** an existing suite to another framework, language or both

It is the plugin version of the [QA Framework Generator](../README.md) web app. The two are independent, and the plugin does not need the app.

## Install

From GitHub, once this is on the default branch:

```bash
claude plugin install qa-framework --marketplace JimGray9999/qa-framework-generator
```

To try a local checkout without installing it:

```bash
claude --plugin-dir ./plugin
```

You need Node 18 or later, plus the tools for the language you are generating.

## Use

Ask in plain words, or call a skill directly:

```
/qa-framework:generate-framework https://www.saucedemo.com playwright python
/qa-framework:generate-framework https://example.com selenium java, screenplay pattern, checkout only
/qa-framework:convert-framework ./selenium-tests to playwright typescript
```

If you leave out the framework or language, Claude asks. The page pattern is Page Object Model unless you name another.

## Skills

| Skill | What it does | Output |
|---|---|---|
| `generate-framework` | Runs the four stages below in order | A tested project |
| `analyze-site` | Renders pages in a real browser and counts matches for each locator | `.qa/site-analysis.json`, screenshots |
| `design-test-cases` | Writes prioritized cases from what was observed | `.qa/test-cases.md` |
| `build-page-model` | Chooses verified locators and applies the page pattern | `.qa/page-model.json` |
| `build-framework` | Writes the code, runs it, and proves that the tests can fail | The project |
| `convert-framework` | Migrates a suite and accounts for every test and assertion | A new project, `MIGRATION.md` |

Each stage also works alone. You can stop after `design-test-cases` to edit the cases, then run the rest.

## Supported targets

| | Python | TypeScript / JavaScript | Java | C# |
|---|---|---|---|---|
| Playwright | tested | tested (TypeScript, by conversion) | tested | tested |
| Selenium | reference only | reference only | tested | reference only |
| Cypress | not possible | tested (TypeScript) | not possible | not possible |

"Tested" means a fresh Claude session used the plugin to produce a suite for a public demo site, and the suite passed in a separate run on macOS with Chromium, Chrome or Electron. "Reference only" means the instructions exist but have not been tried end to end.

Conversions tested: Selenium Python to Playwright TypeScript, and Selenium Java to Playwright Python. Conversions to or from Cypress, and from Playwright to Selenium, have instructions but have not been tried.

Other frameworks, such as WebdriverIO or Robot Framework, may work, but have no reference file.

Page Object Model and fluent page objects have been tried. The other patterns have not, and neither have Firefox, WebKit or headed runs.

## Good to know

- **Credentials** go in environment variables, and Claude uses only the ones you give it. Pages behind a login are listed as not covered if you give none.
- **Bot checks** are reported, not bypassed. Use a staging URL or an allow-listed address.
- **Conversion never edits the source suite.** The result goes in a new directory.
- The analyzer keeps its copy of Playwright in `~/.cache/qa-framework-plugin`. Set `QA_FRAMEWORK_CACHE` to move it.

## Extend it

To add a target, write `references/frameworks/<name>.md` and add it to `references/targets.md`. The skills pick it up from there.
