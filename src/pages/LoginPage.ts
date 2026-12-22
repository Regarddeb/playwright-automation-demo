import type { Locator, Page } from '@playwright/test';
import { NonRetryableError } from '../core/errors';

/**
 * Page objects keep selectors and page mechanics in one place, so when the UI
 * changes only one file changes. Locators prefer what a user sees (labels,
 * roles) over brittle CSS paths.
 */
export class LoginPage {
  readonly username: Locator;
  readonly password: Locator;
  readonly submit: Locator;
  readonly error: Locator;
  readonly signedInUser: Locator;

  constructor(private readonly page: Page) {
    this.signedInUser = page.getByTestId('current-user');
    this.username = page.getByLabel('Username');
    this.password = page.getByLabel('Password');
    this.submit = page.getByRole('button', { name: 'Sign in' });
    this.error = page.getByTestId('login-error');
  }

  async goto() {
    await this.page.goto('/login');
  }

  /** Fill and submit the form without asserting the outcome (useful for negative tests). */
  async submitCredentials(username: string, password: string) {
    await this.username.fill(username);
    await this.password.fill(password);
    await this.submit.click();
  }

  /** Log in and wait until we've actually left the login page. */
  async login(username: string, password: string) {
    if (!this.page.url().includes('/login')) await this.goto();
    await this.submitCredentials(username, password);
    // Wait for whichever appears first: the signed-in header, or an error message.
    await this.signedInUser.or(this.error).waitFor({ state: 'visible' });
    if (await this.error.isVisible()) {
      // Wrong credentials will not fix themselves: don't retry.
      throw new NonRetryableError(`Login failed for "${username}": ${await this.error.textContent()}`);
    }
  }
}
