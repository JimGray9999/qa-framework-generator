# Playwright + Java (JUnit 5, Maven)

Needs JDK 17 or later and Maven 3.8 or later. Dependencies: `com.microsoft.playwright:playwright`, `org.junit.jupiter:junit-jupiter`.

```
src/main/java/<pkg>/pages/<Name>Page.java
src/test/java/<pkg>/tests/<Area>Test.java
src/test/java/<pkg>/support/TestOptions.java
pom.xml  .env.example  README.md
```

## Setup and run

```bash
mvn -q test-compile
mvn -q exec:java -Dexec.mainClass=com.microsoft.playwright.CLI -Dexec.args="install chromium"
mvn test
BROWSER=firefox HEADED=true mvn test
```

Playwright for Java downloads every browser the first time a test creates it. Set `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` in Surefire's `environmentVariables`, so that only the browsers installed above are used.

`mvn exec:java` resolves without configuration, but pin `exec-maven-plugin` in the pom. Set `maven.compiler.release` and pin `maven-surefire-plugin` 3.x, since old defaults find no JUnit 5 tests and still report success. Surefire only picks up `*Test`, `Test*`, `*Tests` and `*TestCase` classes.

## Structure

Use the built-in JUnit integration instead of managing Playwright by hand:

```java
@UsePlaywright(TestOptions.class)
class LoginTest {
  @Test
  void validUserSeesProducts(Page page) { ... }
}
```

`TestOptions implements OptionsFactory` and returns `new Options().setBaseURL(...).setBrowserName(...).setHeadless(...)`, read from the environment. Each test receives a new context and page.

## Code

- The API is synchronous and not thread-safe. One Playwright instance per thread.
- Assertions: `import static com.microsoft.playwright.assertions.PlaywrightAssertions.assertThat`. They retry, while `assertEquals(x, locator.innerText())` does not.
- Locators are strict. Narrow with `new Locator.FilterOptions().setHasText(...)`.
- `page.onceDialog(Dialog::accept)` goes before the action that opens the dialog.
- New tab: `Page popup = page.waitForPopup(() -> ...)`.
- Skip for missing credentials with `Assumptions.assumeTrue(...)`.
