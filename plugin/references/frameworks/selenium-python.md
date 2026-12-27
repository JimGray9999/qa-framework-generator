# Selenium + Python (pytest)

Needs Python 3.10 or later. Packages: `selenium`, `pytest`. Selenium Manager, built into Selenium 4, finds the driver, so do not add `webdriver-manager`.

```
pages/__init__.py, <name>_page.py
tests/test_<area>.py
conftest.py  pytest.ini  requirements.txt  .env.example  README.md
```

## Setup and run

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/pytest
BROWSER=firefox HEADED=true .venv/bin/pytest
```

`pytest.ini`: `testpaths = tests`, `pythonpath = .`, and any markers.

## Driver fixture

Function-scoped `driver` in `conftest.py`: build options from `BROWSER` and `HEADED`, use `--headless=new` for Chrome and `-headless` for Firefox, set the window size, `yield`, then `quit()`. A session-scoped driver leaks state between tests.

For login pages in Chrome, turn off the password manager, or its breach warning blocks the page after a known password: `options.add_experimental_option("prefs", {"credentials_enable_service": False, "profile.password_manager_enabled": False, "profile.password_manager_leak_detection": False})`.

Save a screenshot on failure from a `pytest_runtest_makereport` hook.

## Code

- Page objects take `driver` and `base_url`. Keep locators as tuples: `USERNAME = (By.CSS_SELECTOR, '[data-test="username"]')`.
- Use `WebDriverWait(driver, 10).until(EC....)` before every interaction that follows a page change. Do not set an implicit wait as well; the two combine into unpredictable delays.
- `find_element` returns the first match without complaint. Check that the locator is unique.
- Look elements up when needed instead of storing them. Stored elements go stale after a re-render.
- Click with `element_to_be_clickable`. JavaScript clicks hide real problems, so avoid them.
- `assert` does not retry. Wait for the state first, then assert.
- Alerts: `WebDriverWait(...).until(EC.alert_is_present()).accept()`.
- Frames: switch in, act, then `switch_to.default_content()`.
