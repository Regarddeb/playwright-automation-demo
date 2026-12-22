import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { Logger } from './logger';

export interface FailureArtifacts {
  screenshot?: string;
  html?: string;
  url?: string;
}

/**
 * Capture what the browser was showing at the moment something failed.
 * Together with the Playwright trace, this usually answers "what went wrong?"
 * without having to reproduce the failure.
 */
export async function captureFailure(page: Page | undefined, dir: string, logger: Logger): Promise<FailureArtifacts> {
  if (!page || page.isClosed()) return {};
  fs.mkdirSync(dir, { recursive: true });
  const artifacts: FailureArtifacts = { url: page.url() };
  try {
    artifacts.screenshot = path.join(dir, 'failure.png');
    await page.screenshot({ path: artifacts.screenshot, fullPage: true });
  } catch (err) {
    logger.warn('could not take failure screenshot', { error: err });
    delete artifacts.screenshot;
  }
  try {
    artifacts.html = path.join(dir, 'failure.html');
    fs.writeFileSync(artifacts.html, await page.content());
  } catch (err) {
    logger.warn('could not save page HTML', { error: err });
    delete artifacts.html;
  }
  return artifacts;
}
