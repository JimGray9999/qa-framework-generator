---
name: build-page-model
description: Turn a site analysis and test cases into a page model with verified locators, using Page Object Model by default or another pattern on request (component objects, Screenplay, fluent page objects, app actions, plain functions). Use when someone asks for page objects, a POM, a page model or locators organized for a site, or as the third stage of generating a test framework.
argument-hint: "[output dir] [pattern]"
---

# Build a page model

Request: $ARGUMENTS

Reads `site-analysis.json` and `test-cases.md` from `<output>/.qa/`, running the earlier stages if they are missing. Writes `<output>/.qa/page-model.json` in the format given in `${CLAUDE_PLUGIN_ROOT}/references/artifacts.md`.

The model does not depend on a framework or language. That way the same model can be built in Playwright today and Selenium later.

## Model only what the test cases use

For each case, list the elements it touches and the actions it takes. Those are the model's elements and actions. Page objects full of unused locators cost maintenance and hide what matters.

Put something that appears on several pages, such as a header, menu or cart badge, in a component and reference it from each page.

## Choose locators

Pick from the candidates in the analysis, in this order:
1. Test attribute (`data-testid`, `data-test`, `data-qa`)
2. Stable `id` or `name`
3. Accessible role and name, or label. In Playwright this can come first.
4. Placeholder, `aria-label`, `href`
5. Short CSS path through a stable parent

Use a candidate with `matches: 1` for a single element. If the element is one of many, such as a product card, set `many: true` and record the expected matches, plus how to pick one out, such as by the product's name.

Avoid ids marked as looking generated, classes that describe appearance, positional XPath, and text that is likely to change or be translated.

Never add a locator that is not in the analysis. If a case needs one, analyze that page or state first.

## Patterns

| Pattern | Shape | Suits |
|---|---|---|
| `pom` (default) | A class per page: locators, plus actions named for what the user does | Most suites |
| `component` | POM built from reusable component classes | Design systems, widget-heavy apps |
| `fluent` | POM whose actions return the next page | Long linear journeys, Java and C# teams |
| `screenplay` | Actors perform tasks and ask questions | Large suites with several user roles |
| `app-actions` | Functions that set state directly, UI only where it is under test | Cypress suites |
| `functions` | Plain functions and a locator map | Small suites |

Use the pattern the user named. If they named one that is not listed, follow its usual conventions and record its name in the model.

In every pattern, assertions stay in the tests. Actions perform a step or return a value, so the same action serves both positive and negative cases.
