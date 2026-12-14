---
name: qa-playwright-java
description: Generate a Java + Playwright + JUnit 5 + Maven test framework with page objects and a Makefile for browser and headed switching.
---

# Playwright (Java)

Placeholders: `{{targetUrl}}` is the site under test.

## Files

Generate these files (keep code concise):
1. pom.xml with:
   - groupId=com.example, artifactId=qa-framework, version=1.0.0, packaging=jar
   - <properties>: maven.compiler.source=17, maven.compiler.target=17, project.build.sourceEncoding=UTF-8
   - Dependencies: com.microsoft.playwright:playwright:1.48.0 (scope default), org.junit.jupiter:junit-jupiter:5.10.2 (scope test)
   - <build><plugins>: maven-compiler-plugin 3.13.0, maven-surefire-plugin 3.2.5 (surefire MUST have <configuration><useModulePath>false</useModulePath></configuration> so JUnit 5 runs).
   - Surefire also sets systemPropertyVariables so BROWSER, HEADED, and SLOWMO env vars propagate: <configuration><environmentVariables><BROWSER>${env.BROWSER}</BROWSER><HEADED>${env.HEADED}</HEADED><SLOWMO>${env.SLOWMO}</SLOWMO></environmentVariables></configuration>
2. .env file at project root with exactly:
     BROWSER=chromium
     HEADED=false
3. Makefile at project root (tab indentation) with top:
     ifneq (,$(wildcard .env))
       include .env
       export
     endif
     BROWSER ?= chromium
     HEADED ?= false
   Targets:
     .PHONY: test test-chromium test-firefox test-webkit test-headed test-firefox-headed test-webkit-headed
     test: -> BROWSER=$(BROWSER) HEADED=$(HEADED) mvn -q test
     test-chromium / test-firefox / test-webkit -> override BROWSER
     test-headed -> HEADED=true
     test-firefox-headed / test-webkit-headed -> both
4. Page object .java files in src/main/java/pages/ - 2-3 page classes. Package "pages". Each class has a constructor taking (com.microsoft.playwright.Page page) only — do NOT pass base URL. Methods are regular (sync) methods. Provide an isLoaded() -> boolean with defensive checks.
5. Test .java files in src/test/java/ - 2 test classes with 2 tests each. Package "tests". Each class uses JUnit 5 @Test, with @BeforeAll static setUp() / @AfterAll static tearDown() that:
   - Creates Playwright via Playwright.create()
   - Reads browser name from System.getenv().getOrDefault("BROWSER", "chromium")
   - Reads headed from "true".equals(System.getenv("HEADED"))
   - Reads slowMo via: double slowMo = 0; try { slowMo = Double.parseDouble(System.getenv("SLOWMO")); } catch (Exception ignore) {}
   - Selects browser via switch on name (chromium / firefox / webkit -> playwright.chromium()/firefox()/webkit())
   - Launches with new BrowserType.LaunchOptions().setHeadless(!headed).setSlowMo(slowMo)
   - @BeforeEach creates a new BrowserContext and Page; @AfterEach closes them. Use page.navigate("{{targetUrl}}") as the base.
6. README.md MUST document: prerequisites (JDK 17+, Maven 3.8+), install (mvn install -DskipTests), editing .env, using make targets (make test-firefox / make test-headed / etc.), and direct "BROWSER=firefox mvn test" as a fallback.

## Rules

CRITICAL RULES for Java:
- Use com.microsoft.playwright (sync API — the only Java API) and JUnit 5 (org.junit.jupiter.api).
- Page objects take ONE constructor arg: Page. Do NOT pass baseURL to constructors.
- Tests drive navigation via page.navigate("{{targetUrl}}" + "/path") — the base URL is embedded in test code (Playwright Java has no native baseURL option).
- Browser selection via System.getenv; default chromium.
- Use the REAL selectors from the page analysis above
- For isLoaded(): check page.title() contains expected text, or page.url() contains expected path, or page.locator(...).count() > 0
- Do NOT invent credentials. Write a login test ONLY when the page analysis above lists demo credentials the page itself publishes; use exactly those, defined once in a single constant or test-data helper that an environment variable can override. Otherwise skip login. Do NOT interact with cookie banners or modals
- Keep tests SIMPLE; prefer data-testid, aria-label, or CSS selectors
- Every test class needs a static Playwright+Browser created in @BeforeAll and closed in @AfterAll. Use try-with-resources only inside helpers; static fields + @AfterAll is the correct pattern here.
