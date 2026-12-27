# Rules for generated code

**Versions.** Look up the current stable version when you write the dependency file (`npm view <pkg> version`, `pip index versions <pkg>`, Maven Central, `dotnet package search <id> --exact-match`). Do not write versions from memory. Use ranges or a lockfile where the ecosystem expects them; Maven and NuGet need exact versions.

**Waiting.** Wait for a condition, never for a length of time. Use the framework's own waiting. If a fixed sleep seems to be the only thing that works, the real condition has not been found yet.

**Isolation.** Each test gets a fresh browser context or driver and sets up its own state. No test depends on another having run.

**Assertions** live in tests, not in page objects. Assert specific values. A test needs at least one assertion that would fail if the feature broke.

**Configuration** comes from the environment: `BASE_URL` (defaults to the target site), `BROWSER`, `HEADED`. Tests use paths relative to the base URL.

**Credentials** come from environment variables, with an `.env.example` that lists the names and no values. A test whose credentials are missing should skip with a message that names the variable. Never write a real credential into a file. Publicly documented demo credentials may be defaults if the user agreed to use them.

**Overlays.** Do not write tests that depend on cookie banners, promotions or chat widgets appearing. If one blocks the page, handle it in one place, and only if it is there.

**Size.** Write what the test cases need. No base class with a single subclass, no wrappers around framework calls, no utilities nobody calls.

**Failures.** Capture a screenshot, or a trace where the framework has them, when a test fails.

**Safety.** Generated projects do not run shell commands from tests, add install hooks, or fetch scripts from the network.
