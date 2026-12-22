import { chromium, type Browser } from '@playwright/test';
import { config } from '../config';

/** Launch Chromium with the settings from config (headless, slowMo, custom binary). */
export function launchBrowser(): Promise<Browser> {
  return chromium.launch({
    headless: config.browser.headless,
    slowMo: config.browser.slowMo,
    executablePath: config.browser.executablePath,
  });
}
