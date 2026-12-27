# Selenium + C# (NUnit)

Packages: `Selenium.WebDriver`, `Selenium.Support`, `NUnit`, `NUnit3TestAdapter`, `Microsoft.NET.Test.Sdk`. Selenium Manager finds the driver, so do not add driver packages. Run `dotnet --list-sdks` and set `TargetFramework` to match an installed SDK's major version.

```
Pages/<Name>Page.cs
Tests/<Area>Tests.cs
Support/DriverFactory.cs, BaseTest.cs
<Project>.csproj  .env.example  README.md
```

## Setup and run

```bash
dotnet test
BROWSER=firefox HEADED=true dotnet test
```

## Structure

`BaseTest` creates the driver in `[SetUp]` and calls `Quit()` and `Dispose()` in `[TearDown]`. `DriverFactory` builds it from `BROWSER` and `HEADED`, with `--headless=new` for Chrome. For login pages in Chrome, set the user profile preferences `credentials_enable_service`, `profile.password_manager_enabled` and `profile.password_manager_leak_detection` to false.

## Code

- Page objects take `IWebDriver` and hold `private static readonly By` fields. `PageFactory` was removed from Selenium's .NET packages.
- `ExpectedConditions` was removed too. Pass a lambda: `wait.Until(d => d.FindElement(By...).Displayed)`. Add `wait.IgnoreExceptionTypes(typeof(NoSuchElementException), typeof(StaleElementReferenceException))`.
- Do not combine an implicit wait with `WebDriverWait`.
- `FindElement` returns the first match without complaint. Check that the locator is unique.
- NUnit reuses one instance per class by default, so a driver field is not safe with `ParallelScope.All`.
- Skip for missing credentials with `Assert.Ignore(...)`.
