import { test as base, expect } from '@playwright/test';
import { ApiClient } from '../../src/api/apiClient';
import { config } from '../../src/config';
import { Logger } from '../../src/core/logger';
import { EditProductPage } from '../../src/pages/EditProductPage';
import { InventoryPage } from '../../src/pages/InventoryPage';

interface Chaos {
  failNext?: number;
  failStatus?: number;
  slowMs?: number;
}

interface Fixtures {
  api: ApiClient;
  inventoryPage: InventoryPage;
  editPage: EditProductPage;
  logger: Logger;
  /** Make the demo app misbehave (fail the next N feed calls, add latency...). */
  chaos: (settings: Chaos) => Promise<void>;
  /** Log out every session of a user, as if they timed out on the server. */
  expireSessions: (username: string) => Promise<void>;
}

/**
 * Custom fixtures: tests ask for what they need by name and Playwright builds
 * it. Data is reset before every test so tests never depend on each other.
 */
export const test = base.extend<Fixtures & { resetData: void }>({
  resetData: [
    async ({ request }, use) => {
      await request.post('/__test/reset');
      await use();
    },
    { auto: true },
  ],
  api: async ({}, use) => use(new ApiClient(config.apiUrl, config.apiToken, new Logger({ source: 'test' }, 'warn'))),
  inventoryPage: async ({ page }, use) => use(new InventoryPage(page)),
  editPage: async ({ page }, use) => use(new EditProductPage(page)),
  logger: async ({}, use, testInfo) => use(new Logger({ test: testInfo.title }, 'warn')),
  chaos: async ({ request }, use) => {
    await use(async (settings) => {
      const res = await request.post('/__test/chaos', { data: settings });
      expect(res.ok()).toBeTruthy();
    });
  },
  expireSessions: async ({ request }, use) => {
    await use(async (username) => {
      const res = await request.post('/__test/expire-sessions', { data: { username } });
      expect(res.ok()).toBeTruthy();
    });
  },
});

export { expect };
