import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { estimateVideoSizeBytes, formatBytes, formatDuration } from '../../src/shared/formats';
import { renderNamingTemplate, resolveCollisionPath, sanitizeFileNameSegment } from '../../src/shared/naming';
import {
  BUILT_IN_PRESETS,
  BUILT_IN_WORKFLOWS,
  createDefaultGifOperation,
  createDefaultImageOperation,
  createDefaultVideoOperation,
} from '../../src/shared/presets';
import { validateGifOperation, validateImageOperation, validateVideoOperation } from '../../src/shared/validation';
import { createWorkflowStep, validateWorkflow } from '../../src/shared/workflow';
import { sanitizeSvgContent } from '../../src/main/security/svgSanitizer';
import {
  commitTempFileAtomic,
  redactPrivatePath,
  validateInputPath,
} from '../../src/main/security/paths';
import { SettingsStore } from '../../src/main/storage/settingsStore';

describe('Naming templates and Windows collision safety', () => {
  it('sanitizes Windows reserved names and invalid characters', () => {
    expect(sanitizeFileNameSegment('CON')).toBe('_CON');
    expect(sanitizeFileNameSegment('nul')).toBe('_nul');
    expect(sanitizeFileNameSegment('bad<file>:name*?')).toBe('bad_file__name__');
    expect(sanitizeFileNameSegment('trailing... ')).toBe('trailing');
  });

  it('renders template tokens including Unicode and spaces', () => {
    const out = renderNamingTemplate('{name}_{dims}_{seq}', {
      inputPath: 'C:\\Users\\Demo\\Pictures\\café photo (1).png',
      outputDir: 'D:\\Exports\\My Folder',
      targetExt: '.webp',
      seqIndex: 7,
      width: 1920,
      height: 1080,
    });
    expect(out).toBe('D:\\Exports\\My Folder\\café photo (1)_1920x1080_007.webp');
  });

  it('never overwrites input file unless explicitly allowed', () => {
    const input = 'E:\\Photos\\sample.png';
    const res = resolveCollisionPath(input, input, (p) => p === input, 'overwrite', false);
    expect(res.action).toBe('write');
    expect(res.resolvedPath).not.toBe(input);
    expect(res.resolvedPath).toContain('_out.png');
  });

  it('handles rename, skip, and explicit overwrite policies accurately', () => {
    const existing = new Set(['E:\\Out\\a.webp', 'E:\\Out\\a (1).webp']);
    const rRename = resolveCollisionPath('E:\\Out\\a.webp', 'E:\\In\\a.png', (p) => existing.has(p), 'rename', false);
    expect(rRename.resolvedPath).toBe('E:\\Out\\a (2).webp');

    const rSkip = resolveCollisionPath('E:\\Out\\a.webp', 'E:\\In\\a.png', (p) => existing.has(p), 'skip', false);
    expect(rSkip.action).toBe('skip');

    const rOverwrite = resolveCollisionPath('E:\\Out\\a.webp', 'E:\\In\\a.png', (p) => existing.has(p), 'overwrite', true);
    expect(rOverwrite.action).toBe('write');
    expect(rOverwrite.resolvedPath).toBe('E:\\Out\\a.webp');
  });
});

describe('Validation and format helpers', () => {
  it('warns when flattening alpha onto JPEG and when changing DPI alone', () => {
    const spec = createDefaultImageOperation({
      format: 'jpeg',
      resize: { enabled: true, mode: 'percent', percent: 100, keepAspect: true, fit: 'inside', dpi: 300 },
    });
    const fakeProbe = {
      id: '1',
      filePath: 'a.png',
      fileName: 'a.png',
      ext: '.png',
      sizeBytes: 1024,
      modifiedMs: 1,
      kind: 'image' as const,
      status: 'ready' as const,
      format: 'png',
      hasAlpha: true,
      streams: [],
      chapters: [],
      metadata: { hasExif: false, hasGps: false, tags: {} },
      warnings: [],
      errors: [],
    };
    const issues = validateImageOperation(fakeProbe, spec);
    expect(issues.some((i) => i.level === 'warning' && i.message.includes('transparency'))).toBe(true);
    expect(issues.some((i) => i.level === 'warning' && i.message.includes('DPI'))).toBe(true);
  });

  it('rejects incompatible video container and codec pairs', () => {
    const spec = createDefaultVideoOperation({
      container: 'webm',
      videoCodec: 'h264',
    });
    const issues = validateVideoOperation(null, spec, null);
    expect(issues.some((i) => i.level === 'error' && i.message.includes('WebM'))).toBe(true);
  });

  it('validates GIF bounds and estimates video size accurately', () => {
    const gifErrs = validateGifOperation(createDefaultGifOperation({ fps: 90, maxColors: 512 }));
    expect(gifErrs.filter((i) => i.level === 'error').length).toBe(2);

    const est = estimateVideoSizeBytes(10, 2000, 128);
    expect(est).toBeGreaterThan(2_600_000);
    expect(formatBytes(1536)).toBe('1.50 KB');
    expect(formatDuration(65.4)).toBe('01:05.4');
  });
});

describe('Workflow validation', () => {
  it('validates built-in workflows and presets', () => {
    expect(BUILT_IN_PRESETS.length).toBeGreaterThanOrEqual(12);
    for (const wf of BUILT_IN_WORKFLOWS) {
      const res = validateWorkflow(wf);
      expect(res.valid).toBe(true);
    }
  });

  it('catches incompatible step transitions', () => {
    const badWf = {
      ...BUILT_IN_WORKFLOWS[0]!,
      targetMedia: 'image' as const,
      steps: [
        createWorkflowStep('strip_metadata', 's1'),
        createWorkflowStep('video_transcode', 's2'),
      ],
    };
    const res = validateWorkflow(badWf);
    expect(res.valid).toBe(false);
    expect(res.errors[0]).toContain('expects video input');
  });
});

describe('Security, SVG sanitizer, path checks, and settings persistence', () => {
  it('strips active scripts and external references from untrusted SVGs', () => {
    const malicious = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" onload="alert(1)"><script>fetch('http://evil')</script><image href="https://evil.example/x.png"/><rect width="64" height="64" fill="#2563eb"/></svg>`;
    const res = sanitizeSvgContent(malicious);
    expect(res.modified).toBe(true);
    expect(res.sanitized).not.toContain('<script');
    expect(res.sanitized).not.toContain('onload');
    expect(res.sanitized).not.toContain('https://evil');
    expect(res.sanitized).toContain('<rect');
  });

  it('validates paths, rejects 0-byte atomic commit, and redacts user profile paths', () => {
    expect(validateInputPath('bad\0path').valid).toBe(false);
    expect(validateInputPath('Z:\\definitely-non-existent-file-12345.png').valid).toBe(false);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morphe-sec-'));
    try {
      const emptyTmp = path.join(tmpDir, 'empty.tmp');
      const finalOut = path.join(tmpDir, 'out.png');
      fs.writeFileSync(emptyTmp, Buffer.alloc(0));
      expect(() => commitTempFileAtomic(emptyTmp, finalOut)).toThrow(/empty output file/);
      expect(fs.existsSync(finalOut)).toBe(false);

      const redacted = redactPrivatePath(path.join(os.homedir(), 'Pictures', 'secret.png'));
      expect(redacted).toContain('%USERPROFILE%');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('persists settings, clamps concurrency, and restores defaults', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'morphe-settings-'));
    try {
      const store = new SettingsStore(dir);
      const updated = store.updateSettings({ maxConcurrency: 99, theme: 'light' });
      expect(updated.maxConcurrency).toBe(16);
      expect(updated.theme).toBe('light');

      const reloaded = new SettingsStore(dir);
      expect(reloaded.getSettings().theme).toBe('light');

      const defaults = reloaded.restoreDefaults();
      expect(defaults.theme).toBe('system');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
