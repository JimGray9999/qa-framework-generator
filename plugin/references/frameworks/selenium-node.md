# Selenium + TypeScript or JavaScript (Mocha)

Needs Node 20 or later. Dev dependencies: `selenium-webdriver`, `mocha`, and for TypeScript also `typescript`, `tsx`, `@types/selenium-webdriver`, `@types/mocha`, `@types/node`. Use Node's built-in `node:assert/strict`. Selenium Manager finds the driver, so do not add `chromedriver` or `geckodriver`.

```
pages/<name>.page.ts
tests/<area>.test.ts
support/driver.ts
.mocharc.json  tsconfig.json  package.json  .env.example  README.md
```

## Setup and run

```bash
npm install
npm test
BROWSER=firefox HEADED=true npm test
```

`.mocharc.json`: `{ "spec": "tests/**/*.test.ts", "timeout": 60000, "import": "tsx" }`. For JavaScript, drop `import` and use `.js`. Mocha's 2 second default timeout is too short for a browser. Use `"type": "module"`.

## Structure

`support/driver.ts` exports `createDriver()`, which uses `Builder` with options from `BROWSER` and `HEADED` (`--headless=new` for Chrome). Create the driver in `beforeEach` and `await driver.quit()` in `afterEach`. For login pages in Chrome, use `options.setUserPreferences` to turn off `credentials_enable_service`, `profile.password_manager_enabled` and `profile.password_manager_leak_detection`.

## Code

- Everything returns a promise. A missing `await` makes a test pass or fail at random.
- Use `function ()` rather than arrow functions where you need `this.skip()` or `this.timeout()`.
- `await driver.wait(until.elementLocated(by), 10000)`, then `until.elementIsVisible(element)`.
- `findElement` returns the first match without complaint. Check that the locator is unique.
- Look elements up when needed; stored ones go stale after a re-render.
