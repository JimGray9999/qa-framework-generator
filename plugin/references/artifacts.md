# Files passed between stages

All of them live in `<output>/.qa/`. They are worth committing, except `screenshots/`.

## site-analysis.json

Written by the analyzer script. Do not edit it by hand; run the script again.

```
target, analyzedAt
pages[]
  label?          set for snapshots taken by a steps file
  url, requestedUrl?, status, title
  headings[]      { level, text }
  messages[]      alerts and live regions
  forms[]         { id, action, method, fields }
  interactive[]   links, buttons, fields. See "element" below
  taggedContent[] other elements that carry a test attribute
  tables[], iframes[], shadowRoots (count)
  ariaSnapshot    accessibility tree as text
  truncated?, possibleBotBlock?, errors[], screenshot
notReached[]      { url, reason }
linksNotVisited?  same-origin links beyond the page limit
stepsError?       why the steps file stopped

element: { tag, type, role, text, label, placeholder, ariaLabel, href, options, required, disabled, visible,
           candidates[]: { strategy, selector, matches } }
```

`selector` is always CSS. `matches` is how many elements it found when the page was analyzed.

A repeat run overwrites the file. To add pages, pass the earlier pages again, or use another output directory and read both files.

## test-cases.md

```markdown
# Test cases: <site>

Analyzed <date> from <url>. Environment: <production | demo | staging>.

| ID | Title | Type | Priority |
|---|---|---|---|
| LOGIN-01 | Valid user reaches the product list | smoke | P1 |

## LOGIN-01: Valid user reaches the product list
- **Type / priority:** smoke / P1
- **Pages:** Login, Inventory
- **Preconditions:** Signed out. Needs TEST_USERNAME and TEST_PASSWORD.
- **Steps:**
  1. Open the login page
  2. Sign in with valid credentials
- **Expected:** URL ends with /inventory.html, and the page title reads "Products"
- **Evidence:** observed (snapshot "inventory")

## Not covered
- Payment: needs a test card

## Possible defects
- none
```

Types: smoke, regression, negative, edge. Evidence is `observed` or `unverified`.

## page-model.json

```json
{
  "target": "https://example.com",
  "pattern": "pom",
  "pages": [
    {
      "name": "LoginPage",
      "path": "/login",
      "loadedWhen": { "element": "submit" },
      "components": [],
      "elements": [
        { "name": "username", "kind": "input", "locator": "[data-test=\"username\"]", "strategy": "test-attribute", "matches": 1 },
        { "name": "resultRows", "kind": "text", "locator": ".row", "strategy": "class", "matches": 6, "many": true, "pickBy": "text" }
      ],
      "actions": [
        { "name": "signIn", "params": ["username", "password"], "steps": ["fill username", "fill password", "click submit"], "usedBy": ["LOGIN-01"] }
      ]
    }
  ],
  "components": []
}
```

Names use camelCase here. Convert them to the target language's convention when writing code. An element inside an iframe also has `"frame": "<css of the iframe>"`.
