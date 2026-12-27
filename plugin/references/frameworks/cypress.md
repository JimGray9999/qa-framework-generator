# Cypress + TypeScript or JavaScript

Needs Node 20 or later. Dev dependencies: `cypress`, and for TypeScript also `typescript`.

```
cypress/e2e/<area>.cy.ts
cypress/pages/<name>.page.ts
cypress/support/e2e.ts, commands.ts
cypress.config.ts  tsconfig.json  package.json  .env.example  README.md
```

## Setup and run

```bash
npm install
npx cypress run
npx cypress run --browser firefox
npx cypress open
```

`cypress.config.ts`: `e2e.baseUrl` from `BASE_URL`, `video: false`, and `specPattern` left at its default. Cypress reads only environment variables that start with `CYPRESS_`, so pass others through in the config, and keep passwords out of the command log with `{ log: false }`.

If npm install scripts are blocked, the Cypress binary is missing. Run `npx cypress install`.

## Code

- Commands are queued, not promises. Do not `await` them or assign their results to variables. Use `.then()` or aliases.
- `cy.get(...).should(...)` retries. Assertions inside `.then()` do not.
- `cy.get` returns every match, and `click()` fails on several. Narrow with `cy.contains(selector, text)` or `.filter()`.
- Page objects return chainables from getters: `get username() { return cy.get('[data-test="username"]') }`. Do not store results.
- Native `alert` and `confirm` are accepted automatically. Assert the text with `cy.on('window:alert', ...)`; return false from `window:confirm` to cancel.
- No second tab. Check the link's `href`, or remove its `target` attribute and continue in the same tab.
- Another origin in the same test needs `cy.origin()`.
- Iframes: get `0.contentDocument.body`, check it is not empty, and wrap it. Same origin only.
- An uncaught error in the site fails the test. If the error has nothing to do with the test, filter that one message in `uncaught:exception` instead of turning the check off.
- Cookies and storage are cleared between tests. Use `cy.session()` to reuse a login.
