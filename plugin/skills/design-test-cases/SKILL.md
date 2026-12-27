---
name: design-test-cases
description: Design prioritized, traceable UI test cases (smoke, regression, negative and edge cases) from an analysis of a real website. Use when someone asks for test cases, test scenarios, a test plan or coverage ideas for a site or page, or as the second stage of generating a test framework.
argument-hint: "[output dir or url] [scope]"
---

# Design test cases

Request: $ARGUMENTS

Reads `<output>/.qa/site-analysis.json`. If it does not exist, run `qa-framework:analyze-site` first. Writes `<output>/.qa/test-cases.md` in the format given in `${CLAUDE_PLUGIN_ROOT}/references/artifacts.md`.

## What makes a case worth having

Each case answers "what would a user or the business lose if this broke?" A test that only checks that a page loads is worth one smoke case per key page, not a suite.

Work outward from the main journeys:
1. **Smoke**: each key page loads and shows the thing it exists for.
2. **Core journeys**: the paths users come for, through to an observable outcome.
3. **Negative**: invalid, missing and rejected input, with the actual error.
4. **Edge**: boundaries the page suggests, such as sort order, empty states, quantity limits and state kept across pages.

Aim for 8 to 15 cases on a typical site, or fewer if there is little to test. Follow the user's scope if they gave one.

## Rules

- **Expected results come from observation.** Copy titles, headings, messages and URLs from the analysis. If you expect a behavior but have not seen it, observe it with an analyzer steps file, or mark the case `unverified`.
- **Assert outcomes, not actions.** "Cart badge shows 1" tests something. "Click add to cart" does not.
- **Cases are independent.** Each sets up its own state and can run alone, in any order.
- **Leave unstable content alone**: ads, dates, stock levels, promotional text, cookie banners. Check structure or relationships instead, such as "prices are in ascending order".
- **No destructive cases** against a site that is not a test environment.
- Cases that need credentials the user did not give go under "Not covered", with what is needed to add them.

If the site behaves in a way that looks wrong, put it under "Possible defects". Do not write a case that locks the bug in as expected behavior.
