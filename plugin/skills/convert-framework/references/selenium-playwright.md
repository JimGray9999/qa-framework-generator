# Selenium and Playwright

Playwright names are shown in their TypeScript form. Python uses snake_case, C# adds `Async`, and Java matches TypeScript apart from options objects.

| Selenium | Playwright |
|---|---|
| `driver.get(url)` | `page.goto(path)` with `baseURL` |
| `By.id("x")` | `locator('#x')` |
| `By.name("x")` | `locator('[name="x"]')` |
| `By.className("x")` | `locator('.x')` |
| `By.linkText("x")` | `getByRole('link', { name: 'x', exact: true })` |
| `By.partialLinkText("x")` | `getByRole('link', { name: 'x' })` |
| `By.xpath("//x")` | `locator('xpath=//x')` |
| `sendKeys(text)` | `fill(text)` |
| `clear()` then `sendKeys` | `fill(text)` |
| `sendKeys(Keys.ENTER)` | `press('Enter')` |
| `sendKeys(filePath)` on a file input | `setInputFiles(path)` |
| `getText()` | `expect(locator).toHaveText()` to assert, `innerText()` to read |
| `getAttribute("value")` | `expect(locator).toHaveValue()`, `inputValue()` |
| `isDisplayed()` | `expect(locator).toBeVisible()`, `isVisible()` |
| `findElements(...).size()` | `expect(locator).toHaveCount(n)`, `count()` |
| `new Select(el).selectByVisibleText("x")` | `selectOption({ label: 'x' })` |
| `selectByValue("x")` / `selectByIndex(1)` | `selectOption('x')` / `selectOption({ index: 1 })` |
| `getFirstSelectedOption().getText()` | `locator('option:checked')` |
| `Actions.moveToElement(el)` | `hover()` |
| `Actions.dragAndDrop(a, b)` | `a.dragTo(b)` |
| `Actions.doubleClick` / `contextClick` | `dblclick()` / `click({ button: 'right' })` |
| `executeScript(js, el)` | Often unnecessary. Otherwise `locator.evaluate(fn)` |
| `getCurrentUrl()` | `expect(page).toHaveURL()` |
| `getTitle()` | `expect(page).toHaveTitle()` |
| `addCookie` / `deleteAllCookies` | `context.addCookies` / a new context |
| `getScreenshotAs` on failure | `screenshot: 'only-on-failure'` in config |
| `RemoteWebDriver` or Grid | `connect()` to a Playwright service, or the cloud vendor's own setup. Report it; do not guess the settings |

`sendKeys` types into existing text, while `fill` replaces it. If the page reacts to individual keys, such as an autocomplete, use `pressSequentially`.

`isVisible()`, `count()` and `innerText()` do not wait for the state you want. A Selenium wait followed by `isDisplayed` has to become a retrying `expect`.

## Structures that change shape

**Alert**: the handler goes before the trigger.

```ts
const message = new Promise<string>(resolve =>
  page.once('dialog', async d => { const m = d.message(); await d.accept(); resolve(m); }));
await page.getByRole('button', { name: 'Delete' }).click();
expect(await message).toBe('Are you sure?');
```

Do not put assertions inside the handler. A failure there may not fail the test, and if no dialog opens the assertion never runs. For a prompt, use `d.accept('text')`.

**New window**

```ts
const popupPromise = page.waitForEvent('popup');
await page.getByRole('link', { name: 'Open' }).click();
const popup = await popupPromise;
await expect(popup).toHaveTitle('Details');
```

**Iframe**: `page.frameLocator('#editor').locator('body')`. Nothing to switch back from.

**Basic auth in the URL**: `httpCredentials` in the context options.

## Playwright to Selenium

Everything Playwright did silently has to be written out:
- An explicit wait before each interaction that follows a page change.
- `getByRole` and `getByLabel` have no equivalent. Find a stable CSS selector on the live page, and check that it matches one element.
- Strictness is gone, so check uniqueness while converting.
- `toHaveText` becomes `WebDriverWait` with `textToBe`, then an assertion.
- `page.route` network mocking has no simple equivalent. Report those tests instead of dropping the mock.
- `storageState` becomes a login through the UI, or cookies added by hand.
- Traces are lost. Take a screenshot on failure.
