import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { ApiError } from '../src/core/errors';
import { SessionManager } from '../src/core/session';
import { syncStock } from '../src/tasks/syncStock';
import { expect, test } from './support/fixtures';

/**
 * Real automations fail in boring, predictable ways: a flaky upstream API,
 * slow pages, sessions that time out, a selector that stops matching.
 * These tests inject each failure on purpose and check the system copes,
 * or fails loudly with enough evidence to fix it.
 */
test.describe('resilience', () => {
  test('retries a flaky API and still completes', async ({ page, browser, api, logger, chaos }, testInfo) => {
    await chaos({ failNext: 2, failStatus: 503 }); // the feed fails twice, then works

    const report = await syncStock({ page, session: new SessionManager(browser, { logger }), logger, api, outputDir: testInfo.outputPath() });

    expect(report.failed).toEqual([]);
    expect(report.updated).toHaveLength(3);
  });

  test('gives up after the retry budget with a clear error', async ({ api, chaos }) => {
    await chaos({ failNext: 10, failStatus: 503 });

    const error = await api.getStockFeed().catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(503);
  });

  test('does not retry client errors', async ({ api, chaos }) => {
    await chaos({ failNext: 1, failStatus: 400 });
    const started = Date.now();

    await expect(api.getStockFeed()).rejects.toMatchObject({ status: 400 });
    expect(Date.now() - started).toBeLessThan(1_000); // failed fast, no backoff
    // The next call works, proving only one request was spent.
    await expect(api.getStockFeed()).resolves.toHaveLength(4);
  });

  test('waits for a slow page without any fixed sleep', async ({ inventoryPage, chaos }) => {
    await chaos({ slowMs: 2_500 }); // every API call now takes 2.5 s

    await inventoryPage.goto(1);
    await expect(inventoryPage.rows).toHaveCount(5);
  });

  test('recovers when the saved session has expired', async ({ browser, expireSessions }, testInfo) => {
    // Use a second account and its own session file so the shared session stays valid.
    const options = { username: 'auditor.user', password: 'demo-pass-456', authFile: testInfo.outputPath('auditor.json') };

    // First run logs in and saves the session.
    const first = await new SessionManager(browser, options).newAuthenticatedContext();
    await first.close();
    const savedSid = JSON.parse(fs.readFileSync(options.authFile, 'utf8')).cookies[0].value;

    // The server forgets the session (timeout, redeploy, admin logout...).
    await expireSessions('auditor.user');

    // Next run notices, logs in again, and refreshes the file.
    const context = await new SessionManager(browser, options).newAuthenticatedContext();
    const page = await context.newPage();
    await page.goto('/inventory');
    await expect(page.getByTestId('current-user')).toHaveText('auditor.user');
    expect(JSON.parse(fs.readFileSync(options.authFile, 'utf8')).cookies[0].value).not.toBe(savedSid);
    await context.close();
  });

  test('logs back in when the session expires in the middle of a task', async ({ browser, api, logger, expireSessions }, testInfo) => {
    const options = { username: 'auditor.user', password: 'demo-pass-456', authFile: testInfo.outputPath('auditor.json'), logger };
    const session = new SessionManager(browser, options);
    const context = await session.newAuthenticatedContext();
    const taskPage = context.pages()[0];

    await expireSessions('auditor.user'); // expires before the task starts its UI work

    const report = await syncStock({ page: taskPage, session, logger, api, outputDir: testInfo.outputPath() });
    expect(report.failed).toEqual([]);
    expect(report.updated).toHaveLength(3);
    await context.close();
  });

  test('a failing task leaves a screenshot, trace and log behind', async () => {
    // Run the task through the real runner in a separate process, exactly as
    // `npm run task` would (and outside the test runner's own tracing).
    const output = execFileSync(process.execPath, [require.resolve('tsx/cli'), 'tests/support/run-broken-task.ts'], {
      encoding: 'utf8',
      env: { ...process.env, LOG_LEVEL: 'error' },
    });
    const run = JSON.parse(output.split('\nRESULT ')[1]);

    expect(run.ok).toBe(false);
    expect(run.error).toContain('Export to Excel');
    for (const file of [run.artifacts.screenshot, run.artifacts.html, run.artifacts.trace, run.artifacts.log]) {
      expect(file && fs.existsSync(file), String(file)).toBeTruthy();
    }
    const log = fs.readFileSync(run.artifacts.log, 'utf8');
    expect(log).toContain('"msg":"task failed"');
    fs.rmSync(run.outputDir, { recursive: true, force: true });
  });
});
