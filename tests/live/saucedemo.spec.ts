import { expect, test } from '@playwright/test';

/**
 * Optional suite against public practice sites made for automation testing.
 * Run with: npm run test:live   (needs internet access)
 */

test.describe('saucedemo.com (reuses the saved session)', () => {
  test('opens the store already logged in', async ({ page }) => {
    await page.goto('/inventory.html');
    await expect(page.getByTestId('title')).toHaveText('Products');
    await expect(page.getByTestId('inventory-item')).toHaveCount(6);
  });

  test('sorts by price and the prices really are ascending', async ({ page }) => {
    await page.goto('/inventory.html');
    await page.getByTestId('product-sort-container').selectOption('lohi');

    const prices = (await page.getByTestId('inventory-item-price').allTextContents()).map((p) => Number(p.replace('$', '')));
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });

  test('adds two items to the cart and checks the cart contents', async ({ page }) => {
    await page.goto('/inventory.html');
    await page.getByTestId('add-to-cart-sauce-labs-backpack').click();
    await page.getByTestId('add-to-cart-sauce-labs-bike-light').click();
    await expect(page.getByTestId('shopping-cart-badge')).toHaveText('2');

    await page.getByTestId('shopping-cart-link').click();
    await expect(page.getByTestId('inventory-item-name')).toHaveText(['Sauce Labs Backpack', 'Sauce Labs Bike Light']);
  });
});

test.describe('saucedemo.com (fresh, logged-out browser)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('a locked-out user sees a clear error', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('username').fill('locked_out_user');
    await page.getByTestId('password').fill('secret_sauce');
    await page.getByTestId('login-button').click();
    await expect(page.getByTestId('error')).toContainText('locked out');
  });
});

test.describe('books.toscrape.com (scraping across pages)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('collects titles and prices from the first three pages', async ({ page }) => {
    const books: { title: string; price: number }[] = [];
    await page.goto('https://books.toscrape.com/');

    for (let i = 0; i < 3; i++) {
      await expect(page.locator('article.product_pod').first()).toBeVisible();
      books.push(
        ...(await page.locator('article.product_pod').evaluateAll((cards) =>
          cards.map((card) => ({
            title: card.querySelector('h3 a')?.getAttribute('title') ?? '',
            price: Number((card.querySelector('.price_color')?.textContent ?? '').replace(/[^\d.]/g, '')),
          })),
        )),
      );
      await page.locator('li.next a').click();
    }

    expect(books).toHaveLength(60);
    expect(books.every((b) => b.title && b.price > 0)).toBe(true);
  });
});
