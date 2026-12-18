---
name: qa-playwright-javascript
description: Generate a JavaScript + @playwright/test framework with page objects and npm scripts for browser and headed switching.
---

# Playwright (JavaScript)

Placeholders: `{{targetUrl}}` is the site under test.

## Files

Generate these files (keep code concise):
1. package.json with "type":"module", devDependencies "@playwright/test": "^1.48.0" and "dotenv": "^16.4.5". Scripts MUST include exactly these, in this form (plain env var prefix, no cross-env):
     "test": "playwright test",
     "test:chromium": "BROWSER=chromium playwright test",
     "test:firefox": "BROWSER=firefox playwright test",
     "test:webkit": "BROWSER=webkit playwright test",
     "test:headed": "HEADED=true playwright test",
     "test:firefox:headed": "BROWSER=firefox HEADED=true playwright test",
     "test:webkit:headed": "BROWSER=webkit HEADED=true playwright test"
2. .env file at project root with exactly these two lines:
     BROWSER=chromium
     HEADED=false
3. playwright.config.js - MUST import 'dotenv/config' at the very top as a side-effect import, then import defineConfig from '@playwright/test', and export default defineConfig({ testDir: './tests', testMatch: '**/*.js', use: { baseURL: process.env.BASE_URL || '{{targetUrl}}', headless: process.env.HEADED !== 'true', browserName: process.env.BROWSER || 'chromium', launchOptions: { slowMo: parseInt(process.env.SLOWMO || '0', 10) } }, projects: [{ name: process.env.BROWSER || 'chromium' }] }). Do NOT use devices. testMatch MUST be '**/*.js' so test_*.js files are discovered.
4. Page object .js files in pages/ - 2-3 page classes. Each class exported with ES module syntax (export class LoginPage {}). Constructor takes (page) only — baseURL comes from config. Methods are async.
5. Test .js files in tests/ - 2 test files with 2 tests each using @playwright/test (import { test, expect } from '@playwright/test').
6. README.md MUST document: editing .env to change defaults, and running "npm run test:firefox", "npm run test:headed", etc. for one-off overrides.

## Rules

CRITICAL RULES for JavaScript:
- Use @playwright/test ONLY (not raw playwright, not Jest/Mocha). Tests use: import { test, expect } from '@playwright/test'
- Use ES modules (package.json has "type":"module"). All imports use import/export, not require.
- Relative imports MUST include the .js extension (e.g. import { LoginPage } from '../pages/login_page.js'); native ES modules do not resolve extensionless paths.
- Page object constructors take ONE argument: (page). Do NOT pass baseURL to constructors — Playwright's config handles it, tests use relative paths like page.goto('/').
- Tests MUST use async functions: test('name', async ({ page }) => { ... })
- Use await on every Playwright call
- Use the REAL selectors from the page analysis above
- For assertions, prefer expect(page).toHaveTitle(...), expect(page).toHaveURL(...), expect(locator).toBeVisible() — these auto-retry
- Do NOT use waitForSelector or waitForTimeout in tests; rely on auto-retrying matchers
- Do NOT invent credentials. Write a login test ONLY when the page analysis above lists demo credentials the page itself publishes; use exactly those, defined once in a single constant or test-data helper that an environment variable can override. Otherwise skip login. Do NOT interact with cookie banners or modals
- Keep tests SIMPLE; prefer data-testid, aria-label, or CSS selectors over text matching
- playwright.config.js MUST NOT pin a reporter (the runner passes --reporter at invocation time)
