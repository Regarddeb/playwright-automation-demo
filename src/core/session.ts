import fs from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { config } from '../config';
import { LoginPage } from '../pages/LoginPage';
import { Logger, rootLogger } from './logger';

export interface SessionOptions {
  baseUrl?: string;
  authFile?: string;
  username?: string;
  password?: string;
  logger?: Logger;
}

/**
 * Manages a logged-in browser session.
 *
 * Logging in through the UI on every run is slow and can trip rate limits or
 * lockouts. Instead we save the session (cookies + localStorage) to a
 * "storage state" file after the first login and reuse it. Before reusing it
 * we make one cheap API call to check it is still valid; if it has expired we
 * log in again and refresh the file. The same check runs if a long job gets
 * bounced to the login page halfway through.
 */
export class SessionManager {
  private readonly baseUrl: string;
  private readonly authFile: string;
  private readonly username: string;
  private readonly password: string;
  private readonly logger: Logger;

  constructor(
    private readonly browser: Browser,
    options: SessionOptions = {},
  ) {
    this.baseUrl = options.baseUrl ?? config.baseUrl;
    this.authFile = options.authFile ?? config.paths.authFile;
    this.username = options.username ?? config.credentials.username;
    this.password = options.password ?? config.credentials.password;
    this.logger = (options.logger ?? rootLogger).child({ component: 'session', user: this.username });
  }

  /** A browser context that is guaranteed to be logged in. */
  async newAuthenticatedContext(): Promise<BrowserContext> {
    if (fs.existsSync(this.authFile)) {
      const context = await this.newContext(this.authFile);
      if (await this.isValid(context)) {
        this.logger.info('reusing saved session', { authFile: path.relative(process.cwd(), this.authFile) });
        return context;
      }
      this.logger.warn('saved session is no longer valid, logging in again');
      await context.close();
    }
    const context = await this.newContext();
    await this.login(await context.newPage());
    return context;
  }

  /**
   * Call this when a page may have been redirected to the login screen
   * (session timed out mid-run). Logs back in and returns true if it had to.
   */
  async recoverIfLoggedOut(page: Page): Promise<boolean> {
    if (!new URL(page.url()).pathname.startsWith('/login')) return false;
    this.logger.warn('session expired during the run, logging in again', { url: page.url() });
    await this.login(page);
    return true;
  }

  private newContext(storageState?: string): Promise<BrowserContext> {
    return this.browser.newContext({ baseURL: this.baseUrl, storageState });
  }

  /** One lightweight request with the context's cookies; no page load needed. */
  private async isValid(context: BrowserContext): Promise<boolean> {
    const res = await context.request.get('/api/session');
    return res.ok();
  }

  private async login(page: Page) {
    const started = Date.now();
    await new LoginPage(page).login(this.username, this.password);
    fs.mkdirSync(path.dirname(this.authFile), { recursive: true });
    await page.context().storageState({ path: this.authFile });
    this.logger.info('logged in and saved session', { ms: Date.now() - started });
  }
}
