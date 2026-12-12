import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const binOutDir = path.join(root, 'resources', 'bin');
const licOutDir = path.join(root, 'resources', 'licenses');

fs.mkdirSync(binOutDir, { recursive: true });
fs.mkdirSync(licOutDir, { recursive: true });

function resolveExecutable(name) {
  try {
    const out = execFileSync('where.exe', [name], { encoding: 'utf8' }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (!first) return null;
    // Resolve WinGet symlink/reparse target if applicable
    try {
      const real = fs.realpathSync(first);
      if (fs.existsSync(real)) return real;
    } catch {
      // ignore
    }
    return fs.existsSync(first) ? first : null;
  } catch {
    return null;
  }
}

const ffmpegSrc = resolveExecutable('ffmpeg.exe');
const ffprobeSrc = resolveExecutable('ffprobe.exe');

if (ffmpegSrc && ffprobeSrc) {
  const ffmpegDest = path.join(binOutDir, 'ffmpeg.exe');
  const ffprobeDest = path.join(binOutDir, 'ffprobe.exe');

  if (!fs.existsSync(ffmpegDest) || fs.statSync(ffmpegDest).size !== fs.statSync(ffmpegSrc).size) {
    fs.copyFileSync(ffmpegSrc, ffmpegDest);
    console.log(`[prepare-resources] Copied ffmpeg.exe (${ffmpegSrc})`);
  }
  if (!fs.existsSync(ffprobeDest) || fs.statSync(ffprobeDest).size !== fs.statSync(ffprobeSrc).size) {
    fs.copyFileSync(ffprobeSrc, ffprobeDest);
    console.log(`[prepare-resources] Copied ffprobe.exe (${ffprobeSrc})`);
  }

  // Copy FFmpeg LICENSE if adjacent to package root
  const pkgRoot = path.resolve(path.dirname(ffmpegSrc), '..');
  const licCandidate = path.join(pkgRoot, 'LICENSE');
  const readmeCandidate = path.join(pkgRoot, 'README.txt');
  if (fs.existsSync(licCandidate)) {
    fs.copyFileSync(licCandidate, path.join(licOutDir, 'FFMPEG-LICENSE.txt'));
    fs.copyFileSync(licCandidate, path.join(root, 'LICENSE'));
  }
  if (fs.existsSync(readmeCandidate)) {
    fs.copyFileSync(readmeCandidate, path.join(licOutDir, 'FFMPEG-README.txt'));
  }
} else {
  console.warn('[prepare-resources] Warning: ffmpeg.exe or ffprobe.exe not found on PATH; packaged build will rely on runtime detection unless provided in resources/bin.');
}

// Generate build icon if missing
const icoPath = path.join(root, 'build', 'icon.ico');
if (!fs.existsSync(icoPath)) {
  execFileSync(process.execPath, [path.join(root, 'scripts', 'generate-icon.mjs')], { stdio: 'inherit' });
}
