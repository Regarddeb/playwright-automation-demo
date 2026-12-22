import fs from 'node:fs';
import path from 'node:path';
import { ApiClient } from '../api/apiClient';
import { InventoryPage, type InventoryRow } from '../pages/InventoryPage';
import type { TaskContext } from './types';

export interface ExportInventoryResult {
  rows: number;
  csvPath: string;
}

/**
 * Example workflow: extract a paginated table from the UI into a CSV file,
 * then reconcile the row count with the API so a half-scraped export can
 * never pass silently.
 */
export async function exportInventory({ page, session, logger, outputDir, api = new ApiClient() }: TaskContext): Promise<ExportInventoryResult> {
  const inventory = new InventoryPage(page);
  await page.goto('/inventory');
  await session.recoverIfLoggedOut(page);

  const rows = await inventory.readAllRows();
  const { total } = await api.listProducts(1, 1);
  if (rows.length !== total) {
    throw new Error(`Exported ${rows.length} rows but the API reports ${total} products`);
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const csvPath = path.join(outputDir, 'inventory.csv');
  fs.writeFileSync(csvPath, toCsv(rows));
  logger.info('inventory exported', { rows: rows.length, csvPath: path.relative(process.cwd(), csvPath) });
  return { rows: rows.length, csvPath };
}

function toCsv(rows: InventoryRow[]): string {
  const escape = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const header = ['sku', 'name', 'category', 'stock'];
  return [header.join(','), ...rows.map((r) => [r.sku, r.name, r.category, r.stock].map(escape).join(','))].join('\n') + '\n';
}
