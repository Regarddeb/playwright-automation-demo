import { config } from '../config';
import { ApiError } from '../core/errors';
import { Logger, rootLogger } from '../core/logger';
import { withRetry } from '../core/retry';

export interface Product {
  sku: string;
  name: string;
  category: string;
  stock: number;
}

export interface ProductPage {
  items: Product[];
  total: number;
  page: number;
  pages: number;
}

export interface StockUpdate {
  sku: string;
  stock: number;
}

/**
 * Thin, typed client for the app's REST API. Each call has a timeout and is
 * retried on transient failures (5xx, 429, network errors) with backoff.
 * 4xx responses fail fast because retrying them cannot help.
 */
export class ApiClient {
  constructor(
    private readonly baseUrl: string = config.apiUrl,
    private readonly token: string = config.apiToken,
    private readonly logger: Logger = rootLogger,
    private readonly timeoutMs = 10_000,
  ) {}

  getStockFeed(): Promise<StockUpdate[]> {
    return this.get<{ updates: StockUpdate[] }>('/api/stock-feed').then((r) => r.updates);
  }

  getProduct(sku: string): Promise<Product> {
    return this.get<Product>(`/api/products/${encodeURIComponent(sku)}`);
  }

  listProducts(page = 1, limit = 100): Promise<ProductPage> {
    return this.get<ProductPage>(`/api/products?page=${page}&limit=${limit}`);
  }

  /** Every product, following pagination. */
  async allProducts(): Promise<Product[]> {
    const first = await this.listProducts(1);
    const rest = await Promise.all(Array.from({ length: first.pages - 1 }, (_, i) => this.listProducts(i + 2)));
    return [first, ...rest].flatMap((p) => p.items);
  }

  private get<T>(path: string): Promise<T> {
    const url = new URL(path, this.baseUrl).toString();
    const log = this.logger.child({ api: path });
    return withRetry(
      `GET ${path}`,
      async () => {
        const started = Date.now();
        const res = await fetch(url, {
          headers: { authorization: `Bearer ${this.token}`, accept: 'application/json' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        log.debug('api response', { status: res.status, ms: Date.now() - started });
        if (!res.ok) throw new ApiError(`GET ${path} returned ${res.status}`, res.status, url);
        return (await res.json()) as T;
      },
      { logger: log },
    );
  }
}
