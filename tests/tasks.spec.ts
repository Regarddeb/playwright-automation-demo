import fs from 'node:fs';
import { SessionManager } from '../src/core/session';
import { exportInventory } from '../src/tasks/exportInventory';
import { syncStock } from '../src/tasks/syncStock';
import { expect, test } from './support/fixtures';

/**
 * The automation tasks are plain async functions, so they can be tested
 * directly with Playwright's page and browser fixtures.
 */
test.describe('automation tasks', () => {
  test('sync-stock applies the API feed through the UI and is idempotent', async ({ page, browser, api, logger }, testInfo) => {
    const session = new SessionManager(browser, { logger });
    const ctx = { page, session, logger, api, outputDir: testInfo.outputPath() };

    const first = await syncStock(ctx);
    expect(first.failed).toEqual([]);
    expect(first.updated).toEqual([
      { sku: 'SKU-003', from: 4, to: 10 },
      { sku: 'SKU-005', from: 3, to: 8 },
      { sku: 'SKU-011', from: 8, to: 14 },
    ]);
    expect(first.unchanged).toEqual(['SKU-009']);

    for (const { sku, stock } of await api.getStockFeed()) {
      expect((await api.getProduct(sku)).stock, sku).toBe(stock);
    }

    // Running again changes nothing.
    const second = await syncStock(ctx);
    expect(second.updated).toEqual([]);
    expect(second.unchanged).toHaveLength(4);
  });

  test('export-inventory writes a CSV of every row', async ({ page, browser, api, logger }, testInfo) => {
    const session = new SessionManager(browser, { logger });
    const result = await exportInventory({ page, session, logger, api, outputDir: testInfo.outputPath() });

    expect(result.rows).toBe(12);
    const lines = fs.readFileSync(result.csvPath, 'utf8').trim().split('\n');
    expect(lines[0]).toBe('sku,name,category,stock');
    expect(lines).toHaveLength(13);
    expect(lines[1]).toBe('SKU-001,Laptop 14-inch,IT Equipment,12');
  });
});
