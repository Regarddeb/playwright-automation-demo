import 'dotenv/config';
import path from 'node:path';

/**
 * All runtime settings come from environment variables (or a .env file),
 * so the same code runs locally, headed for debugging, or headless in CI.
 */

function str(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

function num(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && process.env[name] !== '' && process.env[name] !== undefined ? value : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const value = process.env[name]?.toLowerCase();
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value);
}

const baseUrl = str('BASE_URL', 'http://localhost:4173');

export const config = {
  baseUrl,
  apiUrl: str('API_URL', baseUrl),
  apiToken: str('API_TOKEN', 'demo-api-token'),

  credentials: {
    username: str('APP_USERNAME', 'ops.user'),
    password: str('APP_PASSWORD', 'demo-pass-123'),
  },

  browser: {
    headless: bool('HEADLESS', true),
    slowMo: num('SLOW_MO_MS', 0),
    executablePath: process.env.PW_CHROMIUM_PATH || undefined,
    actionTimeoutMs: num('ACTION_TIMEOUT_MS', 10_000),
    navigationTimeoutMs: num('NAVIGATION_TIMEOUT_MS', 30_000),
  },

  retry: {
    attempts: num('RETRY_ATTEMPTS', 3),
    baseDelayMs: num('RETRY_BASE_DELAY_MS', 300),
    maxDelayMs: num('RETRY_MAX_DELAY_MS', 5_000),
  },

  log: {
    level: str('LOG_LEVEL', 'info') as 'debug' | 'info' | 'warn' | 'error',
    format: str('LOG_FORMAT', 'pretty') as 'json' | 'pretty',
  },

  keepTraceOnSuccess: bool('TRACE', false),

  paths: {
    authFile: path.resolve(str('AUTH_FILE', '.auth/session.json')),
    artifactsDir: path.resolve(str('ARTIFACTS_DIR', 'artifacts')),
  },
} as const;

export type Config = typeof config;
