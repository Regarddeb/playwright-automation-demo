import { expect, test } from './support/fixtures';

test.describe('inventory', () => {
  test('starts logged in thanks to the saved session', async ({ page }) => {
    await page.goto('/inventory');
    await expect(page).toHaveURL(/\/inventory/);
    await expect(page.getByTestId('current-user')).toBeVisible();
  });

  test('table waits for async data and matches the API', async ({ inventoryPage, api }) => {
    await inventoryPage.goto(1);

    const uiRows = await inventoryPage.readRows();
    const apiPage = await api.listProducts(1, 5);

    expect(uiRows).toEqual(apiPage.items);
  });

  test('walking every page returns every product exactly once', async ({ inventoryPage, api }) => {
    const uiRows = await inventoryPage.readAllRows();
    const apiRows = await api.allProducts();

    expect(uiRows.map((r) => r.sku)).toEqual(apiRows.map((r) => r.sku));
    expect(new Set(uiRows.map((r) => r.sku)).size).toBe(uiRows.length);
  });

  test('editing stock in the UI is reflected in the API', async ({ editPage, inventoryPage, api }) => {
    await editPage.goto('SKU-006');
    await editPage.setStock(42);

    await expect(inventoryPage.toast).toHaveText('Saved SKU-006');
    expect((await api.getProduct('SKU-006')).stock).toBe(42);
  });
});
