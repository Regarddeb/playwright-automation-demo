import type { Locator, Page } from '@playwright/test';

export interface InventoryRow {
  sku: string;
  name: string;
  category: string;
  stock: number;
}

export class InventoryPage {
  readonly table: Locator;
  readonly rows: Locator;
  readonly loading: Locator;
  readonly nextPage: Locator;
  readonly pageIndicator: Locator;
  readonly toast: Locator;

  constructor(private readonly page: Page) {
    this.table = page.getByTestId('inventory-table');
    this.rows = this.table.locator('tbody tr');
    this.loading = page.getByTestId('loading');
    this.nextPage = page.getByTestId('next-page');
    this.pageIndicator = page.getByTestId('page-indicator');
    this.toast = page.getByTestId('toast');
  }

  async goto(pageNumber = 1) {
    await this.page.goto(`/inventory?page=${pageNumber}`);
    await this.waitUntilLoaded();
  }

  /**
   * The table is filled in by JavaScript after an unpredictable delay.
   * Instead of sleeping for "long enough", wait for the real signal:
   * the loading message is gone and the table is visible.
   */
  async waitUntilLoaded() {
    await this.loading.waitFor({ state: 'detached' });
    await this.table.waitFor({ state: 'visible' });
  }

  async readRows(): Promise<InventoryRow[]> {
    // One round trip to the browser instead of one per cell.
    return this.rows.evaluateAll((trs) =>
      trs.map((tr) => {
        const cells = Array.from(tr.querySelectorAll('td')).map((td) => td.textContent?.trim() ?? '');
        return { sku: cells[0], name: cells[1], category: cells[2], stock: Number(cells[3]) };
      }),
    );
  }

  /** Walk every page of the table and return all rows. */
  async readAllRows(): Promise<InventoryRow[]> {
    await this.goto(1);
    const all: InventoryRow[] = [];
    for (;;) {
      all.push(...(await this.readRows()));
      if ((await this.nextPage.count()) === 0) break;
      const before = await this.pageIndicator.textContent();
      await this.nextPage.click();
      await this.waitUntilLoaded();
      // Guard against a pager that silently doesn't move (would loop forever).
      if ((await this.pageIndicator.textContent()) === before) throw new Error(`Pagination did not advance past "${before}"`);
    }
    return all;
  }

  stockCell(sku: string): Locator {
    return this.table.locator(`tr[data-sku="${sku}"]`).getByTestId('stock');
  }
}
