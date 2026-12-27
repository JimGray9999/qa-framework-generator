# Framework and language pairs

| | Python | TypeScript / JavaScript | Java | C# |
|---|---|---|---|---|
| Playwright | `frameworks/playwright-python.md` | `frameworks/playwright-node.md` | `frameworks/playwright-java.md` | `frameworks/playwright-csharp.md` |
| Selenium | `frameworks/selenium-python.md` | `frameworks/selenium-node.md` | `frameworks/selenium-java.md` | `frameworks/selenium-csharp.md` |
| Cypress | not possible | `frameworks/cypress.md` | not possible | not possible |

Paths are relative to this file.

**Not possible** means the framework has no API for that language. Offer Playwright in the user's language, or Cypress in TypeScript.

**Other frameworks**, such as WebdriverIO, Robot Framework, TestCafe or Nightwatch, have no reference file. You can still build them: read the framework's current documentation for setup and configuration, follow `quality.md`, and tell the user this target has no tested reference in the plugin.

If the user names a test runner, such as TestNG in place of JUnit or xUnit in place of NUnit, use it and adapt the reference.
