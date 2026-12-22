import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config';

/**
 * Minimal structured logger. Every line is one JSON object (or a readable line
 * with LOG_FORMAT=pretty), carrying the run id and any context fields such as
 * the task name or SKU being processed. That makes a failed overnight run easy
 * to grep, ship to a log platform, or attach to a bug report.
 */

type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export type LogContext = Record<string, unknown>;

export class Logger {
  private fileStream?: fs.WriteStream;

  constructor(
    private readonly context: LogContext = {},
    private readonly level: Level = config.log.level,
    private readonly format: 'json' | 'pretty' = config.log.format,
    fileStream?: fs.WriteStream,
  ) {
    this.fileStream = fileStream;
  }

  /** A logger that adds fields to every line, e.g. logger.child({ sku }). */
  child(extra: LogContext): Logger {
    return new Logger({ ...this.context, ...extra }, this.level, this.format, this.fileStream);
  }

  /** Also write every line (always as JSON) to a file, e.g. artifacts/<run>/run.log. */
  toFile(filePath: string): Logger {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    return new Logger(this.context, this.level, this.format, fs.createWriteStream(filePath, { flags: 'a' }));
  }

  close(): Promise<void> {
    const stream = this.fileStream;
    if (!stream) return Promise.resolve();
    return new Promise((resolve) => stream.end(resolve));
  }

  debug(msg: string, fields?: LogContext) {
    this.write('debug', msg, fields);
  }
  info(msg: string, fields?: LogContext) {
    this.write('info', msg, fields);
  }
  warn(msg: string, fields?: LogContext) {
    this.write('warn', msg, fields);
  }
  error(msg: string, fields?: LogContext) {
    this.write('error', msg, fields);
  }

  private write(level: Level, msg: string, fields: LogContext = {}) {
    const entry = { ts: new Date().toISOString(), level, msg, ...this.context, ...serialize(fields) };
    const line = JSON.stringify(entry);
    this.fileStream?.write(line + '\n');
    if (ORDER[level] < ORDER[this.level]) return;
    const out = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
    if (this.format === 'pretty') {
      // runId and task are on every line of run.log; leave them out of the console.
      const { ts, level: _l, msg: _m, runId: _r, task: _t, ...rest } = entry as Record<string, unknown> & { ts: string };
      const extras = Object.keys(rest).length ? ' ' + JSON.stringify(rest) : '';
      out.write(`${ts.slice(11, 23)} ${level.toUpperCase().padEnd(5)} ${msg}${extras}\n`);
    } else {
      out.write(line + '\n');
    }
  }
}

/** Errors don't JSON.stringify nicely; flatten them. */
function serialize(fields: LogContext): LogContext {
  const out: LogContext = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = value instanceof Error ? { name: value.name, message: value.message } : value;
  }
  return out;
}

export const rootLogger = new Logger();
