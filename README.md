# Playwright Automation Demo

A small, production-style **browser automation system** built with **Playwright + TypeScript**.

It automates a realistic back-office workflow: pull data from an API, log in to a web app (reusing a saved session), update records through the UI, verify the result against the API, and export a paginated table to CSV. Around that it has the things real automations need to run unattended: retries with backoff, explicit waits instead of sleeps, session-expiry recovery, structured logs, and screenshots + traces when something breaks.

Everything runs against a **bundled practice app**, so you can clone it and run it offline in under a minute. An optional suite shows the same techniques on public practice sites built for automation testing.

```
npm install
npx playwright install chromium
npm test                    # 16 tests: sessions, API checks, tasks, failure handling
npm run task -- sync-stock  # run an automation job from the command line
```

---

## What it demonstrates

| Requirement                          | Where to look                                                                                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Automating repetitive browser tasks  | [`src/tasks/syncStock.ts`](src/tasks/syncStock.ts), [`src/tasks/exportInventory.ts`](src/tasks/exportInventory.ts), run from [`src/cli.ts`](src/cli.ts) |
| Integrating APIs                     | [`src/api/apiClient.ts`](src/api/apiClient.ts): typed client with timeouts and retries; tasks pull data from the API and verify UI changes against it |
| Managing browser sessions            | [`src/core/session.ts`](src/core/session.ts): log in once, save `storageState`, validate before reuse, re-login when it expires (even mid-run)          |
| Troubleshooting automation errors    | [`src/runner.ts`](src/runner.ts): per-run folder with `run.log`, `report.json`, and on failure a screenshot, HTML snapshot and Playwright trace         |
| Stable, efficient automation         | Locator-based waits (no `waitForTimeout`), retries only for transient errors, page objects in [`src/pages/`](src/pages)                               |
| Working independently / maintainable | Config via env vars, strict TypeScript, CI workflow, tests that inject failures on purpose ([`tests/resilience.spec.ts`](tests/resilience.spec.ts)) |

---

## The example workflow

The bundled app ("Stockroom", in [`demo-app/server.mjs`](demo-app/server.mjs)) is a tiny inventory tool. Its stock levels can only be changed through the web UI, while an upstream system publishes the correct levels through an API. The **sync-stock** task bridges the two:

1. Fetch the stock feed from the API (retried if the upstream returns 503).
2. Open a logged-in browser, reusing the saved session if it is still valid.
3. For each item, open its edit page and compare the current value.
4. Update only what differs, wait for the app's own confirmation, then re-read the value from the API to confirm it really saved.
5. Record each item as updated, unchanged or failed. One bad item doesn't stop the run, and running it twice is safe.

```
$ npm run task -- sync-stock
INFO  task started
INFO  logged in and saved session      {"user":"ops.user","ms":198}
INFO  fetched stock feed               {"items":4}
INFO  stock updated                    {"sku":"SKU-003","from":4,"to":10}
INFO  stock updated                    {"sku":"SKU-005","from":3,"to":8}
INFO  already up to date               {"sku":"SKU-009","stock":5}
INFO  stock updated                    {"sku":"SKU-011","from":8,"to":14}
INFO  stock sync finished              {"checked":4,"updated":3,"unchanged":1,"failed":0}
INFO  task succeeded                   {"durationMs":951}

OK: sync-stock (951 ms)
Report: artifacts/sync-stock-2026-12-22T01-24-51-002Z/report.json
```

**export-inventory** walks every page of the asynchronously loaded table, writes `inventory.csv`, and fails if the row count doesn't match the API, so a half-scraped export can never pass silently.

---

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npx playwright install chromium
cp .env.example .env        # optional: every setting has a default
```

### Run the tests

```bash
npm test                    # headless; starts the demo app automatically
npm run test:headed         # watch the browser
npm run report              # open the HTML report from the last run
npm run typecheck
```

### Run an automation task

The tasks need the demo app running:

```bash
npm run demo-app            # terminal 1: http://localhost:4173 (user: ops.user / demo-pass-123)
npm run task -- sync-stock  # terminal 2
npm run task -- export-inventory
```

Each run writes to `artifacts/<task>-<timestamp>/`:

| File           | When              | What                                                       |
| -------------- | ----------------- | ---------------------------------------------------------- |
| `run.log`      | always            | JSON lines with run id, task, SKU and timing on every line |
| `report.json`  | always            | outcome, duration, task result, paths to artifacts         |
| `failure.png`  | on failure        | full-page screenshot at the moment it failed               |
| `failure.html` | on failure        | the page's HTML at that moment                             |
| `trace.zip`    | on failure        | Playwright trace: open with `npx playwright show-trace`    |
| `inventory.csv`| export-inventory  | the exported table                                         |

Exit codes: `0` success, `1` failure or failed items, `2` unknown task. That makes it easy to schedule with cron, a CI schedule, or any job runner.

---

## Configuration

All settings are environment variables (or a `.env` file). See [`.env.example`](.env.example).

| Variable                          | Default                  | Purpose                                         |
| --------------------------------- | ------------------------ | ----------------------------------------------- |
| `BASE_URL` / `API_URL`            | `http://localhost:4173`  | target app and its API                          |
| `APP_USERNAME` / `APP_PASSWORD`   | demo credentials         | login used by the session manager               |
| `API_TOKEN`                       | `demo-api-token`         | bearer token for the API                        |
| `HEADLESS`                        | `true`                   | `false` to watch the browser                    |
| `SLOW_MO_MS`                      | `0`                      | slow every action down for debugging            |
| `PW_CHROMIUM_PATH`                | Playwright's Chromium    | use an existing Chrome/Chromium binary          |
| `RETRY_ATTEMPTS`                  | `3`                      | attempts for transient failures                 |
| `RETRY_BASE_DELAY_MS`             | `300`                    | first backoff delay (doubles each time, jittered)|
| `LOG_LEVEL` / `LOG_FORMAT`        | `info` / `pretty`        | `json` for machine-readable console output (run.log is always JSON) |
| `TRACE`                           | `off`                    | `on` keeps a trace for successful runs too      |
| `VIDEO`                           | `retain-on-failure`      | video of failing tests (`off` to disable)       |

Secrets never live in code: in CI they come from the platform's secret store.

---

## Project structure

```
demo-app/server.mjs        the practice app the automation targets (no dependencies)
src/
  config.ts                env-based settings
  cli.ts                   `npm run task -- <name>` entry point
  runner.ts                run wrapper: logs, session, tracing, failure artifacts, report
  core/
    session.ts             login once, save/validate/refresh storageState
    retry.ts               exponential backoff with jitter for transient errors
    errors.ts              which errors are worth retrying, and which are not
    logger.ts              structured JSON logger with child contexts
    artifacts.ts           screenshot + HTML capture on failure
    browser.ts             browser launch from config
  api/apiClient.ts         typed REST client with timeouts and retries
  pages/                   page objects: LoginPage, InventoryPage, EditProductPage
  tasks/                   the automation jobs themselves
tests/
  auth.setup.ts            logs in once; every other test reuses the session
  support/fixtures.ts      custom fixtures (API client, page objects, failure injection)
  login.spec.ts            redirects, bad credentials
  inventory.spec.ts        async table, pagination, UI vs API consistency
  tasks.spec.ts            both tasks end to end, including idempotency
  resilience.spec.ts       flaky API, slow pages, expired sessions, broken selector
  live/                    optional suite against public practice sites
.github/workflows/         CI: typecheck + tests, report uploaded on failure
```

---

## Design decisions

**Sessions are reused, not re-created.** Logging in through the UI on every run is slow and can trigger rate limits or account lockouts. The session manager saves cookies and storage after the first login and, before reusing them, makes one cheap API call to check they're still valid. If the server has expired the session (timeout, redeploy, admin logout), it logs in again and refreshes the file. If a long job gets bounced to the login page halfway through, `recoverIfLoggedOut()` handles that too. Both cases are covered by tests.

**No fixed sleeps.** The practice app loads its table after a random delay on purpose. Every wait is on a real signal: an element appearing, a loading message disappearing, a URL changing, or the app's own "Saved" confirmation. A test adds 2.5 seconds of latency to every API call to prove nothing depends on timing.

**Retry what is transient, fail fast on everything else.** A 503 or a dropped connection is retried with exponential backoff and jitter. A 400, wrong credentials or a missing element are not, because retrying them only hides the real problem and wastes time. Every retry is logged. Test retries are enabled only in CI, so flaky behaviour stays visible locally.

**Verify, don't assume.** After changing a record through the UI, the task reads it back from the API. The export reconciles its row count with the API total. Pagination is guarded against a pager that silently stops moving.

**Failures leave evidence.** When a run fails, you get the error, a screenshot, the page HTML and a full Playwright trace (DOM snapshots, network, console, every action) in one folder, plus a ready-to-paste `show-trace` command in the log.

**Page objects keep selectors in one place.** Locators use what a user sees (labels, roles) or stable test ids, never brittle CSS paths, so a UI change usually means editing one file.

---

## Troubleshooting a failed run

```bash
cat artifacts/<run>/report.json             # what failed and where the evidence is
npx playwright show-trace artifacts/<run>/trace.zip
HEADLESS=false SLOW_MO_MS=500 npm run task -- sync-stock   # watch it happen
LOG_LEVEL=debug npm run task -- sync-stock                 # include API timings
```

On Windows PowerShell, set variables first, or put them in `.env`:

```powershell
$env:HEADLESS="false"; $env:SLOW_MO_MS="500"; npm run task -- sync-stock
```

For tests, the HTML report (`npm run report`) links each failure to its trace, screenshot and video.

---

## Optional: public practice sites

`tests/live/` applies the same patterns to sites built for automation practice:

- **saucedemo.com**: log in once and reuse the session, sort and verify prices, cart flow, locked-out user error.
- **books.toscrape.com**: scrape titles and prices across three pages.

```bash
npm run test:live           # needs internet access
```

---

## Using it responsibly

This project only targets its own bundled app and public sites that exist for automation practice. For real work the same rule applies: automate only systems you are authorised to use, respect each site's terms and rate limits, and keep credentials in a secret store.

## License

MIT
