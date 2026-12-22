import { ApiClient } from '../api/apiClient';
import { withRetry } from '../core/retry';
import { EditProductPage } from '../pages/EditProductPage';
import type { TaskContext } from './types';

export interface SyncStockReport {
  checked: number;
  updated: { sku: string; from: number; to: number }[];
  unchanged: string[];
  failed: { sku: string; error: string }[];
}

/**
 * Example workflow: an upstream system (ERP, supplier feed...) publishes the
 * correct stock levels through an API, but the back-office app only lets you
 * change them through its web UI. This task bridges the two:
 *
 *   1. Pull the feed from the API (retried if the upstream is flaky).
 *   2. For each item, open its edit page and compare the current value.
 *   3. Update only what differs, then confirm the change through the API.
 *
 * One bad item doesn't stop the run: it is retried, then recorded as failed,
 * and the task carries on. Running it twice is safe (idempotent).
 */
export async function syncStock({ page, session, logger, api = new ApiClient() }: TaskContext): Promise<SyncStockReport> {
  const feed = await api.getStockFeed();
  logger.info('fetched stock feed', { items: feed.length });

  const report: SyncStockReport = { checked: 0, updated: [], unchanged: [], failed: [] };
  const editPage = new EditProductPage(page);

  for (const { sku, stock: target } of feed) {
    const log = logger.child({ sku });
    report.checked++;
    try {
      await withRetry(
        `sync ${sku}`,
        async () => {
          await editPage.goto(sku);
          if (await session.recoverIfLoggedOut(page)) await editPage.goto(sku);

          const current = await editPage.currentStock();
          if (current === target) {
            log.info('already up to date', { stock: current });
            report.unchanged.push(sku);
            return;
          }

          await editPage.setStock(target);

          // Trust, but verify: read the value back from the system of record.
          const saved = await api.getProduct(sku);
          if (saved.stock !== target) {
            throw new Error(`UI reported success but API shows stock ${saved.stock}, expected ${target}`);
          }
          log.info('stock updated', { from: current, to: target });
          report.updated.push({ sku, from: current, to: target });
        },
        { logger: log },
      );
    } catch (err) {
      report.failed.push({ sku, error: err instanceof Error ? err.message : String(err) });
    }
  }

  logger.info('stock sync finished', {
    checked: report.checked,
    updated: report.updated.length,
    unchanged: report.unchanged.length,
    failed: report.failed.length,
  });
  return report;
}
