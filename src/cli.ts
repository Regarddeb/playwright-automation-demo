import path from 'node:path';
import { runTask } from './runner';
import { exportInventory } from './tasks/exportInventory';
import { syncStock } from './tasks/syncStock';
import type { Task } from './tasks/types';

/**
 * Command-line entry point, e.g. for cron or a CI schedule:
 *
 *   npm run task -- sync-stock
 *   npm run task -- export-inventory
 *
 * Exit code 0 = success, 1 = the task failed or reported failed items,
 * 2 = unknown task.
 */
const tasks: Record<string, Task> = {
  'sync-stock': syncStock,
  'export-inventory': exportInventory,
};

async function main() {
  const name = process.argv[2];
  if (!name || !tasks[name]) {
    console.error(`Usage: npm run task -- <${Object.keys(tasks).join(' | ')}>`);
    process.exit(2);
  }

  const run = await runTask(name, tasks[name]);
  const partialFailure = run.ok && Array.isArray((run.result as { failed?: unknown[] })?.failed) && (run.result as { failed: unknown[] }).failed.length > 0;

  console.log(`\n${run.ok && !partialFailure ? 'OK' : 'FAILED'}: ${name} (${run.durationMs} ms)`);
  console.log(`Report: ${path.relative(process.cwd(), path.join(run.outputDir, 'report.json'))}`);
  if (run.artifacts?.trace) console.log(`Trace:  npx playwright show-trace ${path.relative(process.cwd(), run.artifacts.trace)}`);
  process.exit(run.ok && !partialFailure ? 0 : 1);
}

main();
