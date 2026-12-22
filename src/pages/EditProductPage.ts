import type { Locator, Page } from '@playwright/test';

export class EditProductPage {
  readonly heading: Locator;
  readonly stock: Locator;
  readonly save: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { level: 1 });
    this.stock = page.getByLabel('Stock on hand');
    this.save = page.getByRole('button', { name: 'Save' });
  }

  async goto(sku: string) {
    // No explicit wait here: the app may bounce us to /login if the session
    // expired, and the caller decides how to handle that.
    await this.page.goto(`/products/${encodeURIComponent(sku)}/edit`);
  }

  /** inputValue() auto-waits for the field to appear. */
  async currentStock(): Promise<number> {
    return Number(await this.stock.inputValue());
  }

  /** Change the stock and wait for the app's own confirmation, not a timer. */
  async setStock(value: number) {
    await this.stock.fill(String(value));
    await this.save.click();
    await this.page.waitForURL(/\/inventory/);
    await this.page.getByTestId('toast').waitFor({ state: 'visible' });
  }
}
