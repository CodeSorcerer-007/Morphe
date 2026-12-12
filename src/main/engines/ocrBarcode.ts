import fs from 'node:fs';
import path from 'node:path';
import jsQR from 'jsqr';
import {
  BinaryBitmap,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource,
} from '@zxing/library';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import type { BarcodeResult, OcrResult } from '../../shared/types';
import { ensureDirectory } from '../security/paths';

export async function runLocalOcr(options: {
  imagePath: string;
  modelsDir: string;
  lang?: string;
}): Promise<OcrResult> {
  const lang = options.lang ?? 'eng';
  const tessCacheDir = ensureDirectory(path.join(options.modelsDir, 'tessdata'));

  // Tesseract.js loads local traineddata from cachePath if present, or downloads & caches locally on explicit user OCR action
  const worker = await createWorker(lang, 1, {
    cachePath: tessCacheDir,
    gzip: true,
    logger: () => {
      // suppress verbose stdout
    },
  });

  try {
    // Normalize image to clean PNG buffer for reliable orientation & color handling
    const pngBuffer = await sharp(options.imagePath)
      .rotate()
      .toColourspace('srgb')
      .png()
      .toBuffer();

    const { data } = await worker.recognize(pngBuffer);
    const trimmed = data.text.trim();
    const wordsCount = trimmed ? trimmed.split(/\s+/).length : 0;

    return {
      text: trimmed,
      confidence: Math.round((data.confidence ?? 0) * 10) / 10,
      wordsCount,
      language: lang,
      source: 'tesseract_local',
    };
  } finally {
    await worker.terminate();
  }
}

export async function detectBarcodesAndQr(imagePath: string): Promise<BarcodeResult[]> {
  const { data, info } = await sharp(imagePath)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const results: BarcodeResult[] = [];
  const seen = new Set<string>();

  // 1. Fast QR detector (jsQR)
  const qr = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), info.width, info.height);
  if (qr?.data) {
    seen.add(`QR_CODE:${qr.data}`);
    results.push({ format: 'QR_CODE', text: qr.data });
  }

  // 2. Multi-format 1D/2D barcode reader (ZXing)
  try {
    const lum = new Uint8ClampedArray(info.width * info.height);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      lum[p] = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!);
    }
    const source = new RGBLuminanceSource(lum, info.width, info.height);
    const bitmap = new BinaryBitmap(new HybridBinarizer(source));
    const reader = new MultiFormatReader();
    const zRes = reader.decode(bitmap);
    if (zRes) {
      const format = String(zRes.getBarcodeFormat());
      const text = zRes.getText();
      const key = `${format}:${text}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ format, text });
      }
    }
  } catch {
    // No 1D/2D barcode found by ZXing
  }

  return results;
}

export function isTessdataCached(modelsDir: string, lang = 'eng'): boolean {
  const file = path.join(modelsDir, 'tessdata', `${lang}.traineddata`);
  const gz = path.join(modelsDir, 'tessdata', `${lang}.traineddata.gz`);
  return fs.existsSync(file) || fs.existsSync(gz);
}
