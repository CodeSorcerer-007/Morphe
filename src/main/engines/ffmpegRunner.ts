import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface FfmpegProgressInfo {
  mode: 'determinate' | 'indeterminate';
  pct: number;
  outTimeSec: number;
  fps?: number;
  speed?: string;
}

export interface FfmpegRunOptions {
  ffmpegPath: string;
  args: string[];
  durationSec?: number;
  signal?: AbortSignal;
  onProgress?: (info: FfmpegProgressInfo) => void;
}

export interface FfmpegRunResult {
  exitCode: number;
  stderrSummary: string;
  stderrFull: string;
}

export function killProcessTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {
      // ignore if already exited
    });
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // ignore
      }
    }
  }
}

export function extractFfmpegErrorSummary(stderr: string): string {
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const errorLines = lines.filter((l) =>
    /(error|invalid|cannot|failed|no such|corrupt|unsupported|unable|permission|denied|moov atom not found)/i.test(l)
  );
  if (errorLines.length > 0) {
    return errorLines.slice(-4).join(' | ');
  }
  return lines.slice(-3).join(' | ') || 'FFmpeg exited with a non-zero status.';
}

export function runFfmpeg(options: FfmpegRunOptions): Promise<FfmpegRunResult> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }

    const fullArgs = ['-hide_banner', '-nostdin', '-progress', 'pipe:1', ...options.args];
    const child = spawn(options.ffmpegPath, fullArgs, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const stderrLines: string[] = [];
    let stdoutBuffer = '';
    let latestSpeed: string | undefined;
    let latestFps: number | undefined;
    let cancelled = false;

    const onAbort = () => {
      cancelled = true;
      try {
        if (child.stdin && !child.stdin.destroyed) {
          child.stdin.write('q\n');
        }
      } catch {
        // ignore
      }
      setTimeout(() => {
        if (!child.killed) {
          killProcessTree(child.pid);
        }
      }, 600);
    };

    if (options.signal) {
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString('utf8');
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx);
        const val = line.slice(eqIdx + 1).trim();

        if (key === 'speed' && val !== 'N/A') {
          latestSpeed = val;
        } else if (key === 'fps') {
          const parsedFps = Number.parseFloat(val);
          if (Number.isFinite(parsedFps)) latestFps = parsedFps;
        } else if (key === 'out_time_us' || key === 'out_time_ms') {
          const num = Number.parseInt(val, 10);
          if (Number.isFinite(num) && num >= 0) {
            const outSec = num / 1_000_000;
            if (options.durationSec && options.durationSec > 0) {
              const pct = Math.max(0, Math.min(99, (outSec / options.durationSec) * 100));
              options.onProgress?.({
                mode: 'determinate',
                pct,
                outTimeSec: outSec,
                fps: latestFps,
                speed: latestSpeed,
              });
            } else {
              options.onProgress?.({
                mode: 'indeterminate',
                pct: 0,
                outTimeSec: outSec,
                fps: latestFps,
                speed: latestSpeed,
              });
            }
          }
        } else if (key === 'progress' && val === 'end') {
          options.onProgress?.({
            mode: options.durationSec && options.durationSec > 0 ? 'determinate' : 'indeterminate',
            pct: 100,
            outTimeSec: options.durationSec ?? 0,
            fps: latestFps,
            speed: latestSpeed,
          });
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) {
          stderrLines.push(line);
          if (stderrLines.length > 160) {
            stderrLines.shift();
          }
        }
      }
    });

    child.on('error', (err) => {
      options.signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    child.on('close', (code) => {
      options.signal?.removeEventListener('abort', onAbort);
      if (cancelled || options.signal?.aborted) {
        reject(new Error('CANCELLED'));
        return;
      }
      const stderrFull = stderrLines.join('\n');
      if (code === 0) {
        resolve({
          exitCode: 0,
          stderrSummary: '',
          stderrFull,
        });
      } else {
        const summary = extractFfmpegErrorSummary(stderrFull);
        const err = new Error(summary) as Error & { details?: string };
        err.details = stderrFull;
        reject(err);
      }
    });
  });
}

export async function runFfprobeRaw(
  ffprobePath: string,
  filePath: string
): Promise<Record<string, unknown>> {
  const { stdout } = await execFileAsync(
    ffprobePath,
    [
      '-v',
      'error',
      '-show_format',
      '-show_streams',
      '-show_chapters',
      '-of',
      'json',
      filePath,
    ],
    {
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
      timeout: 15000,
    }
  );
  return JSON.parse(stdout) as Record<string, unknown>;
}
