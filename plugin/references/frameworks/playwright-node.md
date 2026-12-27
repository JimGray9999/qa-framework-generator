# Playwright + TypeScript or JavaScript (@playwright/test)

Needs Node 18 or later. Dev dependencies: `@playwright/test`, and for TypeScript also `typescript` and `@types/node`.

```
pages/<name>.page.ts
tests/<area>.spec.ts
fixtures.ts  playwright.config.ts  tsconfig.json  package.json  .env.example  README.md
```

JavaScript uses the same layout with `.js`, `"type": "module"`, and no tsconfig.

## Setup and run

```bash
npm install
npx playwright install chromium
npx playwright test
npx playwright test --project=firefox --headed
```

## Configuration

`playwright.config.ts`: `testDir: './tests'`, `use.baseURL` from `BASE_URL`, `trace: 'retain-on-failure'`, `screenshot: 'only-on-failure'`, `forbidOnly: !!process.env.CI`, and a project each for chromium, firefox and webkit. With several projects a plain `npx playwright test` runs them all, so make the `test` script `playwright test --project=chromium` and add a `test:all`.

Match existing `testMatch` defaults (`*.spec.ts`), or files are silently ignored. Check that the number of tests reported is the number you wrote.

For `data-test` attributes, set `use.testIdAttribute: 'data-test'` and use `getByTestId`.

`.env` is not loaded automatically. Use `process.loadEnvFile()` (Node 20.12 or later) if the file exists, or add `dotenv`.

## Code

- Provide page objects through `test.extend` in `fixtures.ts`. Tests import `test` and `expect` from there.
- Page objects take `page: Page` and expose `readonly` locators.
- Always `await` actions and `expect(locator)` assertions. A missing `await` on an assertion lets the test pass without checking.
- Web-first assertions (`await expect(locator).toHaveText()`) retry. `expect(await locator.textContent())` does not.
- Locators are strict. Narrow with `.filter({ hasText })`; use `.first()` only when any match will do.
- Register `page.once('dialog', d => d.accept())` before the action that opens it.
- New tab: `const popup = page.waitForEvent('popup')`, act, then `await popup`.
- Iframe: `page.frameLocator('#id').locator(...)`.
- Add a `typecheck` script (`tsc --noEmit`) and run it. Playwright strips types without checking them.
