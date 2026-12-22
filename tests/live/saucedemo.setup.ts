import { test as setup, expect } from '@playwright/test';

/**
 * Same session-reuse pattern as the main suite, against Sauce Labs' public
 * practice store. The demo credentials are printed on its login page.
 */
setup('log in to saucedemo and save session', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('username').fill(process.env.SAUCE_USERNAME ?? 'standard_user');
  await page.getByTestId('password').fill(process.env.SAUCE_PASSWORD ?? 'secret_sauce');
  await page.getByTestId('login-button').click();
  await expect(page.getByTestId('title')).toHaveText('Products');
  await page.context().storageState({ path: '.auth/saucedemo.json' });
});
