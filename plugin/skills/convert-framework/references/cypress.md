# Cypress as source or target

## Cypress to Playwright

| Cypress | Playwright |
|---|---|
| `cy.visit('/x')` | `await page.goto('/x')` |
| `cy.get('.x')` | `page.locator('.x')` |
| `cy.contains('x')` | `page.getByText('x').first()` |
| `cy.contains('button', 'x')` | `page.locator('button', { hasText: 'x' }).first()` |
| `.find('.y')` | `.locator('.y')` |
| `.within(() => ...)` | a parent locator |
| `.eq(n)` / `.first()` | `.nth(n)` / `.first()` |
| `.type('x')` | `fill('x')`, or `pressSequentially` if keys matter |
| `.type('{enter}')` | `press('Enter')` |
| `.select('x')` | `selectOption('x')`, which matches value or label |
| `.should('be.visible')` | `await expect(l).toBeVisible()` |
| `.should('not.exist')` | `await expect(l).toHaveCount(0)` |
| `.should('have.text', 'x')` | `await expect(l).toHaveText('x')` |
| `.should('contain', 'x')` | `await expect(l).toContainText('x')` |
| `.should('have.length', n)` | `await expect(l).toHaveCount(n)` |
| `cy.url().should('include', x)` | `await expect(page).toHaveURL(new RegExp(...))` |
| `cy.intercept` with a stub | `page.route` with `route.fulfill`, before navigation |
| `cy.intercept` then `cy.wait('@a')` | `page.waitForResponse` created before the action |
| `cy.fixture('u.json')` | import the JSON |
| `cy.request` | the `request` fixture |
| `cy.session` | `storageState` with a setup project |
| `Cypress.Commands.add` | a page object method, fixture or function |
| `cy.wait(2000)` | wait for the real condition |
| `cy.clock` / `cy.tick` | `page.clock` |
| `cy.task` | a plain Node function |

Chained commands become separate awaited statements, and values from `.then()` become variables. Aliases become locators or variables.

`cy.contains` prefers the deepest element and returns the first match. `getByText` can match several and raise an error, so check what the original found.

Cypress accepts `confirm` dialogs and Playwright dismisses them. A test that relied on this without mentioning it needs `page.once('dialog', d => d.accept())`.

An uncaught error in the site fails a Cypress test but not a Playwright test. If the suite counted on that, collect `pageerror` events in a fixture and assert that there are none.

## Moving to Cypress

- Only JavaScript and TypeScript. A suite in another language changes language as well.
- Tests that use two tabs or two browsers have no direct equivalent. Test the link's target, or leave them skipped with a reason.
- Tests that visit several origins need `cy.origin`.
- Remove `async` and `await` from test code. Values stay inside `.then()`.
- Hover has no command. Trigger the event the site listens for, or assert on the element with `{ force: true }` and note the difference.
- Explicit waits disappear into `.should()`.
