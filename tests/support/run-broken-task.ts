/**
 * Runs a deliberately broken task through the real runner, in its own
 * process (outside the test runner), and prints the RunResult as JSON.
 * Used by resilience.spec.ts to check what a failed run leaves behind.
 */
import { runTask } from '../../src/runner';
import type { Task } from '../../src/tasks/types';

const brokenTask: Task = async ({ page }) => {
  await page.goto('/inventory');
  // Simulate a UI change that broke a selector.
  await page.getByRole('button', { name: 'Export to Excel' }).click({ timeout: 2_000 });
};

runTask('broken-demo', brokenTask).then((run) => {
  process.stdout.write('\nRESULT ' + JSON.stringify(run) + '\n');
});
