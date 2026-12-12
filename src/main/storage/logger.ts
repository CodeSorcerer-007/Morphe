import fs from 'node:fs';
import path from 'node:path';
import { ensureDirectory, redactPrivatePath } from '../security/paths';

export type LogLevel = 'info' | 'warn' | 'error';

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  category: string;
  jobId?: string;
  message: string;
  details?: string;
}

export class AppLogger {
  private readonly logDir: string;
  private readonly buffer: StructuredLogEntry[] = [];
  private readonly maxBuffer = 600;

  constructor(userDataDir: string) {
    this.logDir = ensureDirectory(path.join(userDataDir, 'logs'));
  }

  private getCurrentLogFile(): string {
    const day = new Date().toISOString().slice(0, 10);
    return path.join(this.logDir, `morphe-${day}.log`);
  }

  log(level: LogLevel, category: string, message: string, jobId?: string, details?: string): void {
    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      category,
      jobId,
      message,
      details,
    };

    this.buffer.push(entry);
    if (this.buffer.length > this.maxBuffer) {
      this.buffer.shift();
    }

    try {
      fs.appendFileSync(this.getCurrentLogFile(), `${JSON.stringify(entry)}\n`, 'utf8');
    } catch {
      // avoid throwing during logging
    }
  }

  info(category: string, message: string, jobId?: string, details?: string): void {
    this.log('info', category, message, jobId, details);
  }

  warn(category: string, message: string, jobId?: string, details?: string): void {
    this.log('warn', category, message, jobId, details);
  }

  error(category: string, message: string, jobId?: string, details?: string): void {
    this.log('error', category, message, jobId, details);
  }

  getRecentEntries(limit = 200): StructuredLogEntry[] {
    return this.buffer.slice(-limit);
  }

  exportRedactedReport(extraInfo: Record<string, unknown>): string {
    const lines = this.buffer.map((entry) => ({
      ...entry,
      message: redactPrivatePath(entry.message),
      details: entry.details ? redactPrivatePath(entry.details) : undefined,
    }));

    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        note: 'Personal home paths have been redacted. Review before sharing.',
        systemSummary: extraInfo,
        recentLogs: lines,
      },
      null,
      2
    );
  }

  clearAllLogs(): number {
    this.buffer.length = 0;
    let deleted = 0;
    try {
      for (const file of fs.readdirSync(this.logDir)) {
        if (file.endsWith('.log')) {
          fs.unlinkSync(path.join(this.logDir, file));
          deleted++;
        }
      }
    } catch {
      // ignore
    }
    return deleted;
  }
}
