import { config } from '../config';
import { isRetryable } from './errors';
import { Logger, rootLogger } from './logger';

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  shouldRetry?: (err: unknown) => boolean;
  logger?: Logger;
}

/**
 * Run `fn` and retry it with exponential backoff and jitter when it fails
 * with a transient error. Every retry is logged, so flaky steps show up in
 * the logs instead of silently slowing runs down.
 *
 * This is for genuinely transient failures (a 503, a dropped connection).
 * It is NOT a replacement for proper waiting: element waits are handled by
 * Playwright's auto-waiting locators, never by sleeps or blind retries.
 */
export async function withRetry<T>(label: string, fn: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const {
    attempts = config.retry.attempts,
    baseDelayMs = config.retry.baseDelayMs,
    maxDelayMs = config.retry.maxDelayMs,
    shouldRetry = isRetryable,
    logger = rootLogger,
  } = options;

  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const retryable = shouldRetry(err);
      if (!retryable || attempt === attempts) {
        logger.error(`${label} failed`, { attempt, attempts, retryable, error: err });
        break;
      }
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1)) * (0.75 + Math.random() * 0.5);
      logger.warn(`${label} failed, retrying`, { attempt, attempts, delayMs: Math.round(delay), error: err });
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}
