# Selenium + Java (JUnit 5, Maven)

Needs JDK 17 or later and Maven 3.8 or later. Dependencies: `org.seleniumhq.selenium:selenium-java`, `org.junit.jupiter:junit-jupiter`. Selenium Manager finds the driver, so do not add WebDriverManager.

```
src/main/java/<pkg>/pages/<Name>Page.java
src/test/java/<pkg>/tests/<Area>Test.java
src/test/java/<pkg>/support/DriverFactory.java, BaseTest.java
pom.xml  .env.example  README.md
```

## Setup and run

```bash
mvn test
BROWSER=firefox HEADED=true mvn test
```

Set `maven.compiler.release` and pin `maven-surefire-plugin` 3.x. Older defaults find no JUnit 5 tests and still report success. Class names must match `*Test`, `Test*`, `*Tests` or `*TestCase`.

## Structure

`BaseTest` creates the driver in `@BeforeEach` and quits it in `@AfterEach`. `DriverFactory` builds it from `BROWSER` and `HEADED`, with `--headless=new` for Chrome. For login pages in Chrome, set the prefs `credentials_enable_service`, `profile.password_manager_enabled` and `profile.password_manager_leak_detection` to false, or a breach warning can block the page.

## Code

- Page objects take the `WebDriver` and hold `private final By` fields. Skip `PageFactory` and `@FindBy`; the Selenium project advises against them, and they hide stale elements.
- `new WebDriverWait(driver, Duration.ofSeconds(10)).until(ExpectedConditions....)`. Do not combine with an implicit wait.
- `findElement` returns the first match without complaint. Check that the locator is unique.
- Use `Select` for native select elements only.
- With parallel execution, each test instance needs its own driver. No static driver fields.
- Skip for missing credentials with `Assumptions.assumeTrue(...)`.
