import { defineConfig, devices } from '@playwright/test';
import { config } from './src/config';

// Keep test output readable; the automation's own logs still go to run.log files.
process.env.LOG_LEVEL ??= 'warn';

const isLocalTarget = /localhost|127\.0\.0\.1/.test(config.baseUrl);
const video = (process.env.VIDEO ?? 'retain-on-failure') as 'retain-on-failure' | 'off';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },

  // The demo app keeps state in memory and tests reset it, so run serially.
  // Against a real system you would give each worker its own data instead.
  fullyParallel: false,
  workers: 1,

  // Retry in CI only: locally you want to see a flaky failure, not hide it.
  retries: process.env.CI ? 2 : 0,
  forbidOnly: !!process.env.CI,

  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }], ['github']] : [['list'], ['html', { open: 'never' }]],

  use: {
    baseURL: config.baseUrl,
    headless: config.browser.headless,
    actionTimeout: config.browser.actionTimeoutMs,
    navigationTimeout: config.browser.navigationTimeoutMs,
    // Debugging aids, kept only when a test fails:
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video,
    launchOptions: {
      slowMo: config.browser.slowMo,
      executablePath: config.browser.executablePath,
    },
  },

  projects: [
    // 1. Log in once and save the session to .auth/session.json
    { name: 'setup', testMatch: /auth\.setup\.ts/ },

    // 2. Every other test starts already logged in, reusing that session.
    {
      name: 'chromium',
      testIgnore: [/auth\.setup\.ts/, /live\//],
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], storageState: config.paths.authFile },
    },

    // 3. Optional: the same techniques against public practice sites.
    //    Run with `npm run test:live` (needs internet access).
    ...(process.env.LIVE
      ? [
          {
            name: 'live-setup',
            testDir: './tests/live',
            testMatch: /saucedemo\.setup\.ts/,
            use: { baseURL: 'https://www.saucedemo.com', testIdAttribute: 'data-test' },
          },
          {
            name: 'live',
            testDir: './tests/live',
            dependencies: ['live-setup'],
            use: {
              ...devices['Desktop Chrome'],
              baseURL: 'https://www.saucedemo.com',
              testIdAttribute: 'data-test',
              storageState: '.auth/saucedemo.json',
            },
          },
        ]
      : []),
  ],

  // Start the bundled demo app automatically when testing against it.
  webServer: isLocalTarget
    ? {
        command: 'node demo-app/server.mjs',
        url: `${config.baseUrl}/health`,
        reuseExistingServer: !process.env.CI,
        timeout: 15_000,
        env: { DEMO_PORT: new URL(config.baseUrl).port || '4173' },
      }
    : undefined,
});
