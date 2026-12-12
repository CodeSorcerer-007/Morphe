import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ModelCatalogItem } from '../../shared/types';
import {
  commitTempFileAtomic,
  ensureDirectory,
  getFreeDiskSpaceBytes,
  safeUnlink,
} from '../security/paths';

const BASE_MODEL_CATALOG: Omit<ModelCatalogItem, 'installed' | 'localPath' | 'verified'>[] = [
  {
    id: 'espcn-x3-sr',
    name: 'ONNX ESPCN Super-Resolution (3x Fast)',
    version: 'opset-10',
    task: 'upscale',
    scaleFactor: 3,
    description: 'Compact 240 KB luminance super-resolution CNN for fast local upscaling via DirectML or CPU.',
    license: 'BSD-3-Clause (ONNX Model Zoo)',
    sourceUrl: 'https://github.com/onnx/models/tree/main/validated/vision/super_resolution/sub_pixel_cnn_2016',
    downloadUrl:
      'https://github.com/onnx/models/raw/main/validated/vision/super_resolution/sub_pixel_cnn_2016/model/super-resolution-10.onnx',
    sha256: '85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e',
    sizeBytes: 240078,
    fileName: 'super-resolution-10.onnx',
    inputShapeNote: 'Tiled 224×224 luminance (Y channel) → 3× output',
    limitations: 'Enhances luminance sharpness; chromatic channels use Lanczos3 interpolation. Generated detail is inferred.',
  },
  {
    id: 'swin2sr-x2',
    name: 'Swin2SR Classical 2x Super-Resolution',
    version: '1.0',
    task: 'upscale',
    scaleFactor: 2,
    description: 'Transformer-based 2x image restoration & super-resolution ONNX model (Apache-2.0).',
    license: 'Apache-2.0',
    sourceUrl: 'https://huggingface.co/Xenova/swin2SR-classical-sr-x2-64',
    downloadUrl: 'https://huggingface.co/Xenova/swin2SR-classical-sr-x2-64/resolve/main/onnx/model.onnx',
    sha256: '6dde3fe2440543ccae7c40d175609f83c18aeaa3d8456745c4329ef97ae744bd',
    sizeBytes: 54428699,
    fileName: 'swin2sr-classical-sr-x2-64.onnx',
    inputShapeNote: 'Tiled 64×64 RGB → 128×128 RGB',
    limitations: 'Compute-intensive on CPU; runs noticeably faster on DirectML GPU. Inferred detail is AI-reconstructed.',
  },
  {
    id: 'u2netp-bg-remove',
    name: 'U2-Net-p Subject Segmentation (BG Removal)',
    version: '1.0',
    task: 'bg_remove',
    description: 'Compact 4.5 MB foreground saliency segmentation network for automatic subject cutout.',
    license: 'Apache-2.0',
    sourceUrl: 'https://github.com/danielgatis/rembg',
    downloadUrl: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx',
    sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
    sizeBytes: 4574861,
    fileName: 'u2netp.onnx',
    inputShapeNote: '320×320 RGB → 320×320 alpha matte upsampled to original resolution',
    limitations: 'Fine hair strands or complex semi-transparent edges may show soft mask feathering.',
  },
];

export class ModelManager {
  private readonly modelsDir: string;

  constructor(userDataDir: string) {
    this.modelsDir = ensureDirectory(path.join(userDataDir, 'models'));
  }

  getModelsDir(): string {
    return this.modelsDir;
  }

  listCatalog(): ModelCatalogItem[] {
    return BASE_MODEL_CATALOG.map((item) => {
      const localPath = path.join(this.modelsDir, item.fileName);
      const installed = fs.existsSync(localPath) && fs.statSync(localPath).size === item.sizeBytes;
      return {
        ...item,
        installed,
        localPath: installed ? localPath : undefined,
        verified: installed,
      };
    });
  }

  getInstalledModelPath(modelId: string): string | null {
    const entry = BASE_MODEL_CATALOG.find((m) => m.id === modelId);
    if (!entry) return null;
    const localPath = path.join(this.modelsDir, entry.fileName);
    if (fs.existsSync(localPath) && fs.statSync(localPath).size === entry.sizeBytes) {
      return localPath;
    }
    return null;
  }

  async downloadModel(
    modelId: string,
    onProgress?: (pct: number, downloadedBytes: number, totalBytes: number) => void,
    signal?: AbortSignal
  ): Promise<ModelCatalogItem> {
    const entry = BASE_MODEL_CATALOG.find((m) => m.id === modelId);
    if (!entry) throw new Error(`Unknown model ID: ${modelId}`);

    if (!entry.downloadUrl.startsWith('https://')) {
      throw new Error('Model download blocked: only HTTPS sources are permitted.');
    }

    const freeBytes = getFreeDiskSpaceBytes(this.modelsDir);
    if (freeBytes >= 0 && freeBytes < entry.sizeBytes * 2) {
      throw new Error(
        `Insufficient disk space to download ${entry.name} (${Math.round(entry.sizeBytes / (1024 * 1024))} MB needed).`
      );
    }

    const destPath = path.join(this.modelsDir, entry.fileName);
    const tempPath = `${destPath}.download.${Date.now()}.tmp`;

    try {
      const response = await fetch(entry.downloadUrl, { signal, redirect: 'follow' });
      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status} downloading ${entry.name}`);
      }

      const contentLen = Number(response.headers.get('content-length') ?? entry.sizeBytes);
      const hash = crypto.createHash('sha256');
      const writer = fs.createWriteStream(tempPath);
      const reader = response.body.getReader();
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (signal?.aborted) {
          writer.destroy();
          throw new Error('CANCELLED');
        }
        if (value) {
          const buf = Buffer.from(value);
          hash.update(buf);
          await new Promise<void>((resolve, reject) => {
            writer.write(buf, (err) => (err ? reject(err) : resolve()));
          });
          received += buf.length;
          const pct = contentLen > 0 ? Math.min(99, Math.round((received / contentLen) * 100)) : 0;
          onProgress?.(pct, received, contentLen);
        }
      }

      await new Promise<void>((resolve, reject) => {
        writer.end((err?: Error | null) => (err ? reject(err) : resolve()));
      });

      const actualSha = hash.digest('hex').toLowerCase();
      if (actualSha !== entry.sha256.toLowerCase()) {
        throw new Error(
          `SHA-256 verification failed for ${entry.fileName}! Expected ${entry.sha256}, got ${actualSha}.`
        );
      }

      commitTempFileAtomic(tempPath, destPath);
      onProgress?.(100, received, contentLen);
      return {
        ...entry,
        installed: true,
        localPath: destPath,
        verified: true,
      };
    } catch (err) {
      safeUnlink(tempPath);
      throw err;
    }
  }

  removeModel(modelId: string): boolean {
    const entry = BASE_MODEL_CATALOG.find((m) => m.id === modelId);
    if (!entry) return false;
    const localPath = path.join(this.modelsDir, entry.fileName);
    if (fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
      return true;
    }
    return false;
  }

  clearAllModels(): number {
    let freed = 0;
    for (const file of fs.readdirSync(this.modelsDir)) {
      const full = path.join(this.modelsDir, file);
      try {
        const st = fs.statSync(full);
        if (st.isFile()) {
          freed += st.size;
          fs.unlinkSync(full);
        } else if (st.isDirectory()) {
          fs.rmSync(full, { recursive: true, force: true });
        }
      } catch {
        // ignore
      }
    }
    return freed;
  }
}
