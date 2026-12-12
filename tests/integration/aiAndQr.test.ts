import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detectCapabilities } from '../../src/main/capabilities/detector';
import { runAiImageTask } from '../../src/main/engines/aiEngine';
import { ModelManager } from '../../src/main/engines/modelManager';

describe('Local ONNX Runtime DirectML AI integration', () => {
  let workDir: string;
  let samplePng: string;

  beforeAll(async () => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morphe-ai-int-'));
    samplePng = path.join(workDir, 'tiny_scene.png');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#1e293b"/><circle cx="48" cy="48" r="26" fill="#3b82f6"/></svg>`;
    await sharp(Buffer.from(svg)).png().toFile(samplePng);
  });

  afterAll(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('downloads ESPCN-x3 ONNX model with SHA-256 verification and runs local DirectML/CPU super-resolution', async () => {
    const mm = new ModelManager(workDir);
    const downloaded = await mm.downloadModel('espcn-x3-sr');
    expect(downloaded.installed).toBe(true);
    expect(downloaded.verified).toBe(true);
    expect(fs.existsSync(downloaded.localPath!)).toBe(true);

    const caps = await detectCapabilities({
      tempDir: workDir,
      outputDir: workDir,
      models: mm.listCatalog(),
      forceRefresh: true,
    });
    expect(caps.aiEngine.ortAvailable).toBe(true);

    const outUpscaled = path.join(workDir, 'ai_upscaled_2x.png');
    const res = await runAiImageTask({
      inputPath: samplePng,
      outputPath: outUpscaled,
      task: 'upscale',
      scaleFactor: 2,
      modelId: 'espcn-x3-sr',
      modelManager: mm,
      capabilities: caps,
    });

    expect(fs.existsSync(res.outputPath)).toBe(true);
    expect(res.warnings.some((w) => w.includes('ESPCN-x3'))).toBe(true);
    const outMeta = await sharp(res.outputPath).metadata();
    expect(outMeta.width).toBe(192);
    expect(outMeta.height).toBe(192);

    expect(mm.removeModel('espcn-x3-sr')).toBe(true);
    expect(mm.getInstalledModelPath('espcn-x3-sr')).toBeNull();
  });
});
