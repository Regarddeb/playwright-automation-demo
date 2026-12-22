import fs from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { ApiClient } from './api/apiClient';
import { config } from './config';
import { captureFailure, type FailureArtifacts } from './core/artifacts';
import { launchBrowser } from './core/browser';
import { rootLogger } from './core/logger';
import { SessionManager } from './core/session';
import type { Task } from './tasks/types';

export interface RunResult<T> {
  runId: string;
  task: string;
  ok: boolean;
  durationMs: number;
  outputDir: string;
  result?: T;
  error?: string;
  artifacts?: FailureArtifacts & { trace?: string; log: string };
}

export interface RunOptions {
  /** Reuse an already-launched browser (tests do this); otherwise one is launched and closed. */
  browser?: Browser;
  authFile?: string;
  username?: string;
  password?: string;
}

/**
 * Runs one automation task with everything a production job needs around it:
 *
 *   - a unique run id and output folder: artifacts/<task>-<timestamp>/
 *   - structured logs to the console and to run.log in that folder
 *   - a logged-in browser context (saved session reused when still valid)
 *   - a Playwright trace that is kept when the run fails
 *   - a screenshot + HTML snapshot of the page at the moment of failure
 *   - report.json summarising the outcome
 *
 * It never throws: the caller gets a RunResult and decides the exit code.
 */
export async function runTask<T>(name: string, task: Task<T>, options: RunOptions = {}): Promise<RunResult<T>> {
  const runId = `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const outputDir = path.join(config.paths.artifactsDir, runId);
  const logFile = path.join(outputDir, 'run.log');
  const logger = rootLogger.child({ runId, task: name }).toFile(logFile);
  const started = Date.now();

  const ownsBrowser = !options.browser;
  let browser: Browser | undefined = options.browser;
  let context: BrowserContext | undefined;
  let page: Page | undefined;
  let tracing = false;
  let result: RunResult<T>;

  logger.info('task started');
  try {
    browser ??= await launchBrowser();
    const session = new SessionManager(browser, {
      logger,
      authFile: options.authFile,
      username: options.username,
      password: options.password,
    });
    context = await session.newAuthenticatedContext();
    context.setDefaultTimeout(config.browser.actionTimeoutMs);
    context.setDefaultNavigationTimeout(config.browser.navigationTimeoutMs);
    try {
      await context.tracing.start({ screenshots: true, snapshots: true, sources: true, title: runId });
      tracing = true;
    } catch (err) {
      // e.g. when called from inside Playwright Test, which already traces the context.
      logger.debug('tracing already active, not starting our own', { error: err });
    }
    page = context.pages()[0] ?? (await context.newPage());

    const value = await task({ page, session, logger, outputDir, api: new ApiClient(config.apiUrl, config.apiToken, logger) });

    let trace: string | undefined;
    if (tracing && config.keepTraceOnSuccess) {
      trace = path.join(outputDir, 'trace.zip');
      await context.tracing.stop({ path: trace });
    } else if (tracing) {
      await context.tracing.stop();
    }
    result = { runId, task: name, ok: true, durationMs: Date.now() - started, outputDir, result: value, artifacts: { trace, log: logFile } };
    logger.info('task succeeded', { durationMs: result.durationMs });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failure = await captureFailure(page, outputDir, logger);
    let trace: string | undefined;
    if (context && tracing) {
      trace = path.join(outputDir, 'trace.zip');
      await context.tracing.stop({ path: trace }).catch(() => (trace = undefined));
    }
    result = { runId, task: name, ok: false, durationMs: Date.now() - started, outputDir, error: message, artifacts: { ...failure, trace, log: logFile } };
    logger.error('task failed', {
      error: err,
      screenshot: failure.screenshot && path.relative(process.cwd(), failure.screenshot),
      trace: trace && path.relative(process.cwd(), trace),
      hint: trace ? `npx playwright show-trace ${path.relative(process.cwd(), trace)}` : undefined,
    });
  } finally {
    await context?.close().catch(() => {});
    if (ownsBrowser) await browser?.close().catch(() => {});
  }

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, 'report.json'), JSON.stringify(result, null, 2));
  await logger.close();
  return result;
}
