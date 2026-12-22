import type { Page } from '@playwright/test';
import type { ApiClient } from '../api/apiClient';
import type { Logger } from '../core/logger';
import type { SessionManager } from '../core/session';

/** Everything a task needs, handed to it by the runner (or by a test). */
export interface TaskContext {
  page: Page;
  session: SessionManager;
  logger: Logger;
  /** Directory for this run's outputs (reports, exports, failure artifacts). */
  outputDir: string;
  api?: ApiClient;
}

export type Task<T = unknown> = (ctx: TaskContext) => Promise<T>;
