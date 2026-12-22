import { config } from '../src/config';
import { NonRetryableError } from '../src/core/errors';
import { LoginPage } from '../src/pages/LoginPage';
import { expect, test } from './support/fixtures';

// These tests need a logged-OUT browser, so drop the shared session.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('login', () => {
  test('protected pages redirect to login and come back after signing in', async ({ page }) => {
    await page.goto('/products/SKU-002/edit');
    await expect(page).toHaveURL(/\/login\?next=/);

    await new LoginPage(page).login(config.credentials.username, config.credentials.password);
    await expect(page).toHaveURL(/\/products\/SKU-002\/edit$/);
    await expect(page.getByTestId('product-name')).toHaveText('Office Chair');
  });

  test('wrong password shows an error and is not retried', async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();

    const attempt = login.login(config.credentials.username, 'wrong-password');
    await expect(attempt).rejects.toBeInstanceOf(NonRetryableError);
    await expect(login.error).toHaveText('Invalid username or password');
    await expect(page).toHaveURL(/\/login/);
  });
});
