---
name: qa-playwright-csharp
description: Generate a C# + Playwright + NUnit test framework with async page objects, a .csproj, and a Makefile for browser and headed switching.
---

# Playwright (C# / .NET)

Placeholders: `{{targetUrl}}` is the site under test.

## Files

Generate these files (keep code concise):
1. .csproj - SDK-style project with REQUIRED packages:
   <PackageReference Include="Microsoft.Playwright" Version="1.48.0" />
   <PackageReference Include="NUnit" Version="4.0.1" />
   <PackageReference Include="NUnit3TestAdapter" Version="4.5.0" />
   <PackageReference Include="Microsoft.NET.Test.Sdk" Version="17.8.0" />
2. .env file at project root with exactly:
     BROWSER=chromium
     HEADED=false
3. Makefile at project root with these targets (use tab indentation, not spaces):
     Top of file:
       ifneq (,$(wildcard .env))
         include .env
         export
       endif
       BROWSER ?= chromium
       HEADED ?= false
     Targets (each runs: BROWSER=<value> HEADED=<value> dotnet test -c Release):
       .PHONY: test test-chromium test-firefox test-webkit test-headed test-firefox-headed test-webkit-headed
       test: -> uses $(BROWSER) and $(HEADED)
       test-chromium / test-firefox / test-webkit -> override BROWSER, pass $(HEADED)
       test-headed -> $(BROWSER) with HEADED=true
       test-firefox-headed / test-webkit-headed -> override both
4. Page object .cs files in Pages/ - 2-3 page classes for this site
5. Test .cs files in Tests/ - 2 test files with 2 tests each using NUnit [Test]
6. README.md MUST document: editing .env to change defaults, plus "make test-firefox" / "make test-headed" / etc. for one-off overrides.

## Rules

CRITICAL RULES for C#:
- The .csproj MUST use <TargetFramework>net10.0</TargetFramework> — .NET 8 is NOT installed on this machine
- EVERY test file MUST start with: using NUnit.Framework; using Microsoft.Playwright;
- EVERY page object MUST start with: using Microsoft.Playwright;
- Use Microsoft.Playwright and NUnit. Use async/await for all Playwright calls
- Page object constructors take IPage and base URL; expose async Task<bool> IsLoaded()
- Tests use [Test], [SetUp], [OneTimeSetUp], [TearDown], [OneTimeTearDown] attributes
- Test classes use [TestFixture] attribute
- All test methods must be async Task, not void
- Base URL for tests: "{{targetUrl}}"
- Use the REAL selectors from the page analysis above
- For IsLoaded(): check await page.TitleAsync() or page.Url contains expected text, or await locator.CountAsync() > 0
- Do NOT invent credentials. Write a login test ONLY when the page analysis above lists demo credentials the page itself publishes; use exactly those, defined once in a single constant or test-data helper that an environment variable can override. Otherwise skip login. Do NOT interact with cookie banners or modals
- Keep tests SIMPLE: verify page loads, title, key navigation
- Use await locator.First when multiple matches possible; prefer data-testid, aria-label, or CSS selectors
- Browser selection: Environment.GetEnvironmentVariable("BROWSER") ?? "chromium"
- Headed mode: Environment.GetEnvironmentVariable("HEADED") == "true"
- SlowMo: float.TryParse(Environment.GetEnvironmentVariable("SLOWMO"), out var sm) ? sm : 0
- In test setup: await playwright.Chromium/Firefox/Webkit.LaunchAsync(new() { Headless = !headed, SlowMo = slowMo })
