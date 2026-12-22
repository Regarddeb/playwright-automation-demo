import { errors as playwrightErrors } from '@playwright/test';

/** Raised by the API client for non-2xx responses. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly url: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Marks a failure that retrying will never fix (bad credentials, bad input...). */
export class NonRetryableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'NonRetryableError';
  }
}

/**
 * Decide whether an error is worth retrying. Transient problems (timeouts,
 * network resets, 5xx, 429) are; logic errors and 4xx are not, because
 * retrying them only wastes time and hides the real problem.
 */
export function isRetryable(err: unknown): boolean {
  if (err instanceof NonRetryableError) return false;
  if (err instanceof ApiError) return err.status >= 500 || err.status === 429;
  if (err instanceof playwrightErrors.TimeoutError) return true;
  if (err instanceof Error) {
    return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|socket hang up|net::ERR_|Target page, context or browser has been closed/i.test(
      err.message,
    );
  }
  return false;
}
