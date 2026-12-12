import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';

export interface SafeInputCheck {
  valid: boolean;
  resolvedPath: string;
  isSymlink: boolean;
  sizeBytes: number;
  modifiedMs: number;
  error?: string;
}

export function validateInputPath(rawPath: string): SafeInputCheck {
  if (!rawPath || typeof rawPath !== 'string' || rawPath.includes('\0')) {
    return {
      valid: false,
      resolvedPath: '',
      isSymlink: false,
      sizeBytes: 0,
      modifiedMs: 0,
      error: 'Invalid or empty file path.',
    };
  }

  try {
    const normalized = path.resolve(rawPath);
    if (!fs.existsSync(normalized)) {
      return {
        valid: false,
        resolvedPath: normalized,
        isSymlink: false,
        sizeBytes: 0,
        modifiedMs: 0,
        error: `File does not exist: ${normalized}`,
      };
    }

    const lstat = fs.lstatSync(normalized);
    const isSymlink = lstat.isSymbolicLink();
    const real = isSymlink ? fs.realpathSync(normalized) : normalized;
    const stat = fs.statSync(real);

    if (!stat.isFile()) {
      return {
        valid: false,
        resolvedPath: real,
        isSymlink,
        sizeBytes: 0,
        modifiedMs: 0,
        error: 'Path is not a regular file.',
      };
    }

    return {
      valid: true,
      resolvedPath: real,
      isSymlink,
      sizeBytes: stat.size,
      modifiedMs: stat.mtimeMs,
    };
  } catch (err) {
    return {
      valid: false,
      resolvedPath: rawPath,
      isSymlink: false,
      sizeBytes: 0,
      modifiedMs: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function ensureDirectory(dirPath: string): string {
  const resolved = path.resolve(dirPath);
  fs.mkdirSync(resolved, { recursive: true });
  return resolved;
}

export function createTempPath(baseTempDir: string, ext: string): string {
  ensureDirectory(baseTempDir);
  const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
  const token = crypto.randomBytes(8).toString('hex');
  return path.join(baseTempDir, `morphe-${process.pid}-${token}${cleanExt}`);
}

export function createSiblingTempPath(targetOutputPath: string): string {
  const parsed = path.parse(path.resolve(targetOutputPath));
  ensureDirectory(parsed.dir);
  const token = crypto.randomBytes(6).toString('hex');
  return path.join(parsed.dir, `.${parsed.name}.morphe-${token}.tmp${parsed.ext}`);
}

export function commitTempFileAtomic(tempPath: string, finalPath: string): void {
  const resolvedFinal = path.resolve(finalPath);
  ensureDirectory(path.dirname(resolvedFinal));

  if (!fs.existsSync(tempPath)) {
    throw new Error('Temporary output file is missing before commit.');
  }
  const stat = fs.statSync(tempPath);
  if (stat.size <= 0) {
    safeUnlink(tempPath);
    throw new Error('Processing produced an empty output file (0 bytes).');
  }

  try {
    fs.renameSync(tempPath, resolvedFinal);
  } catch (err) {
    // Cross-device rename or transient Windows AV/handle lock fallback: copy then unlink
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EXDEV' || code === 'EPERM' || code === 'EBUSY') {
      const staged = createSiblingTempPath(resolvedFinal);
      fs.copyFileSync(tempPath, staged);
      fs.renameSync(staged, resolvedFinal);
      safeUnlink(tempPath);
    } else {
      throw err;
    }
  }
}

export function safeUnlink(targetPath: string | undefined): void {
  if (!targetPath) return;
  try {
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  } catch {
    // best-effort cleanup
  }
}

export function cleanupAbandonedTempFiles(tempDir: string): number {
  let removed = 0;
  try {
    if (!fs.existsSync(tempDir)) return 0;
    const entries = fs.readdirSync(tempDir, { withFileTypes: true });
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const entry of entries) {
      if (entry.isFile() && (entry.name.startsWith('morphe-') || entry.name.includes('.morphe-'))) {
        const full = path.join(tempDir, entry.name);
        try {
          const st = fs.statSync(full);
          if (st.mtimeMs < cutoff || !entry.name.includes(`-${process.pid}-`)) {
            fs.unlinkSync(full);
            removed++;
          }
        } catch {
          // ignore locked temp file from another active run
        }
      }
    }
  } catch {
    // ignore
  }
  return removed;
}

export function getFreeDiskSpaceBytes(targetPath: string): number {
  try {
    let checkDir = path.resolve(targetPath);
    while (!fs.existsSync(checkDir)) {
      const parent = path.dirname(checkDir);
      if (parent === checkDir) break;
      checkDir = parent;
    }
    const stats = fs.statfsSync(checkDir);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return -1;
  }
}

export function redactPrivatePath(input: string): string {
  const userHome = os.homedir();
  const userName = path.basename(userHome);
  let out = input;
  if (userHome) {
    out = out.split(userHome).join('%USERPROFILE%');
  }
  if (userName) {
    out = out.replace(new RegExp(`\\\\Users\\\\${userName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'gi'), '\\Users\\<USER>');
  }
  return out;
}

export function preserveFileTimestamps(sourcePath: string, outputPath: string): void {
  try {
    const stat = fs.statSync(sourcePath);
    fs.utimesSync(outputPath, stat.atime, stat.mtime);
  } catch {
    // best effort
  }
}
