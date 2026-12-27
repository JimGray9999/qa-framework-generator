# Playwright + C# (NUnit)

Packages: `Microsoft.Playwright.NUnit`, `NUnit`, `NUnit3TestAdapter`, `Microsoft.NET.Test.Sdk`. Run `dotnet --list-sdks` and set `TargetFramework` to match an installed SDK's major version; the wrong one builds and then fails to start.

```
Pages/<Name>Page.cs
Tests/<Area>Tests.cs
<Project>.csproj  .runsettings  .env.example  README.md
```

## Setup and run

```bash
dotnet build
pwsh bin/Debug/<tfm>/playwright.ps1 install chromium
dotnet test
BROWSER=firefox HEADED=1 dotnet test
```

Without PowerShell, install browsers by running the bundled driver: `bin/Debug/<tfm>/.playwright/node/<platform>/node bin/Debug/<tfm>/.playwright/package/cli.js install chromium`. It ships without the execute bit on some systems; add it with `chmod +x`.

Set `ImplicitUsings` and `Nullable` to `enable`, and `IsPackable` to `false`.

## Structure

Test classes inherit `PageTest`, which gives each test a new `Page` and `Context` and reads the `BROWSER` and `HEADED` variables. Set the base URL there:

```csharp
public override BrowserNewContextOptions ContextOptions() => new()
{
    BaseURL = Environment.GetEnvironmentVariable("BASE_URL") ?? "https://example.com"
};
```

## Code

- All tests are `async Task`. `async void` tests are not awaited.
- `await Expect(locator).ToHaveTextAsync(...)` retries. `Assert.That(await locator.InnerTextAsync(), ...)` does not.
- Locators are strict. Narrow with `.Filter(new() { HasText = "..." })`.
- `Page.Dialog += (_, d) => d.AcceptAsync();` goes before the action that opens the dialog.
- New tab: `var popup = await Page.RunAndWaitForPopupAsync(async () => ...)`.
- For parallel runs, use `[Parallelizable(ParallelScope.Self)]` on fixtures. `PageTest` does not support running the tests of one class in parallel unless each has its own instance.
- Skip for missing credentials with `Assert.Ignore(...)`.
