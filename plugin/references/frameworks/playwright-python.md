# Playwright + Python (pytest)

Needs Python 3.10 or later. Packages: `pytest`, `pytest-playwright`.

```
pages/__init__.py, <name>_page.py
tests/test_<area>.py
conftest.py  pytest.ini  requirements.txt  .env.example  README.md
```

## Setup and run

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/playwright install chromium
.venv/bin/pytest
.venv/bin/pytest --browser firefox --headed
```

## Configuration

`pytest.ini`: set `testpaths = tests`, `pythonpath = .`, any markers you use, and `addopts = --screenshot only-on-failure --tracing retain-on-failure`.

`conftest.py`: override `base_url`. It must be session-scoped, because pytest-base-url declares it that way and a narrower scope raises ScopeMismatch.

```python
@pytest.fixture(scope="session")
def base_url() -> str:
    return os.environ.get("BASE_URL", "https://example.com")
```

`page.goto("/login")` then resolves against it. Give page objects to tests as function-scoped fixtures built from `page`.

`--browser` and `--headed` are options of the plugin. Use them instead of reading `BROWSER` and `HEADED` yourself.

## Code

- Sync API only: `from playwright.sync_api import Page, expect`. The pytest plugin is synchronous, and mixing in async fails with a running event loop error.
- Page objects take `page` and define locators in `__init__`. Locators are lazy, so this is safe before navigation.
- `expect(locator).to_have_text(...)` retries. `assert locator.inner_text() == ...` reads once and is flaky.
- Locators are strict: an action on one that matches several elements raises an error. Narrow it with `.filter(has_text=...)`. Use `.first` only when any match will do.
- For `data-test` attributes, use CSS (`page.locator('[data-test="x"]')`) or call `playwright.selectors.set_test_id_attribute("data-test")` once in a session fixture.
- Register `page.once("dialog", lambda d: d.accept())` before the action that opens the dialog. Unhandled dialogs are dismissed.
- New tab: `with page.expect_popup() as info: ...`, then `info.value`.
- Iframe: `page.frame_locator("#id").locator(...)`.
