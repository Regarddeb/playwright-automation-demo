import { test as setup, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config';
import { LoginPage } from '../src/pages/LoginPage';

/**
 * Runs once before the suite: log in through the real UI and save the session.
 * All other tests load this file as their storageState and start logged in,
 * which keeps them fast and avoids hammering the login form.
 */
setup('log in and save session', async ({ page }) => {
  const login = new LoginPage(page);
  await login.goto();
  await login.login(config.credentials.username, config.credentials.password);
  await expect(page.getByTestId('current-user')).toHaveText(config.credentials.username);

  fs.mkdirSync(path.dirname(config.paths.authFile), { recursive: true });
  await page.context().storageState({ path: config.paths.authFile });
});
