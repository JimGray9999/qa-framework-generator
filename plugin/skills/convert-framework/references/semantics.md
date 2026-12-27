# What changes besides syntax

These differences turn a line-by-line translation into a suite that passes for the wrong reason or fails at random.

| Topic | Selenium | Playwright | Cypress |
|---|---|---|---|
| Several matches | Uses the first | Error on actions and single-element assertions | Yields all; `click` errors |
| Waiting | You write it | Built into actions and `expect` | Built into `get` and `should` |
| Element handles | Can go stale | Locators re-query | Re-query within a chain |
| Isolation | Whatever your fixture does | New context per test | Storage cleared per test |
| Alerts | Handle after they open | Register the handler before | Accepted automatically |
| New tab | Switch window handle | Popup event | Not supported |
| Frames | Switch in and out | Frame locator | Reach into the document |
| Hidden elements | `getText` returns empty | `textContent` returns the text, `innerText` does not | `have.text` includes hidden text |

## Consequences

**Hidden text.** Selenium's `getText` returns only rendered text, so a text check there also proves the element is visible. Playwright's `toHaveText` and `toContainText` match hidden text. Add `toBeVisible` where the source relied on that.

**First match.** A Selenium locator that quietly matched three elements raises a strict mode error in Playwright. Find out which one the test meant and narrow the locator. `.first()` keeps the old behavior exactly, but may also keep an old bug, so note it when you use it.

**Shared state.** Suites with one driver per class or session often have tests that rely on an earlier test's login. They fail once each test starts clean. Give each test its own setup, or reuse a saved login (`storageState` in Playwright, `cy.session` in Cypress). Do not recreate the ordering.

**Waits.**
- Wait for clickable or visible, then act: drop the wait when the target waits by itself.
- Wait for text, URL or a count: turn it into a retrying assertion.
- Wait for something to disappear: assert that it is hidden.
- Implicit wait: drop it.
- Fixed sleep: find what it was waiting for, and wait for that.

**Timeouts.** Playwright's `expect` retries for 5 seconds by default. If the source waited 30 seconds for a slow operation, pass a timeout on that assertion only.

**Absence checks.** `findElements(...).isEmpty()` right after an action can pass before the page has reacted. Assert something positive first, then the absence.

**Text.** Playwright's `toHaveText` normalizes whitespace, and Selenium's `getText` returns rendered text, including CSS uppercase. Exact comparisons can differ.

**Assertion strength.** Keep it equal. Equals must not become contains. A soft assertion stays soft.

## Changing language as well

- **Naming** follows the target language. Keep the original test name in the mapping table.
- **Async.** Moving to TypeScript, JavaScript or C# with an async API means awaiting every call, including in helpers and page objects. A missing `await` on an assertion is a test that cannot fail. Turn on a lint rule or type check that catches it.
- **Data-driven tests**

  | pytest | JUnit 5 | TestNG | NUnit | Playwright Test / Mocha |
  |---|---|---|---|---|
  | `parametrize` | `@ParameterizedTest` with a source | `@DataProvider` | `[TestCase]` | loop that calls `test()` |

- **Hooks**

  | pytest | JUnit 5 | TestNG | NUnit | Playwright Test |
  |---|---|---|---|---|
  | fixture with `yield` | `@BeforeEach` / `@AfterEach` | `@BeforeMethod` / `@AfterMethod` | `[SetUp]` / `[TearDown]` | `test.extend` or `beforeEach` |
  | session fixture | `@BeforeAll` or extension | `@BeforeSuite` | `[OneTimeSetUp]` | worker fixture or global setup |

- **Order and dependencies.** TestNG's `dependsOnMethods` and `priority` have no direct equivalent. Make the tests independent, or combine true sequences into one test with steps.
- **Tags** become markers, groups, categories, or `tag` in Playwright Test.
- **Inheritance.** A `BaseTest` hierarchy usually becomes fixtures in pytest and Playwright Test.
