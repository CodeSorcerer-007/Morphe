import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { DuplicateGroup, MediaProbe } from '../../shared/types';
import { renderNamingTemplate } from '../../shared/naming';
import { isSupportedMediaExtension } from './mediaProbe';

export interface FolderScanOptions {
  folderPath: string;
  recursive: boolean;
  includeImages: boolean;
  includeVideos: boolean;
  includeGifs: boolean;
  maxFiles?: number;
}

export function scanMediaFolder(options: FolderScanOptions): string[] {
  const results: string[] = [];
  const maxFiles = options.maxFiles ?? 5000;
  const visitedDirs = new Set<string>();

  function walk(dir: string) {
    if (results.length >= maxFiles) return;
    let realDir = dir;
    try {
      realDir = fs.realpathSync(dir);
    } catch {
      return;
    }
    if (visitedDirs.has(realDir)) return;
    visitedDirs.add(realDir);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (options.recursive) walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!isSupportedMediaExtension(ext)) continue;
        const isGif = ext === '.gif';
        const isVid = ['.mp4', '.mkv', '.mov', '.webm', '.avi', '.m4v', '.wmv', '.flv', '.ts', '.mts', '.m2ts', '.mpg', '.mpeg', '.3gp'].includes(ext);
        const isImg = !isGif && !isVid;
        if ((isGif && options.includeGifs) || (isVid && options.includeVideos) || (isImg && options.includeImages)) {
          results.push(fullPath);
        }
      }
    }
  }

  walk(options.folderPath);
  return results;
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function computeImageDHash(filePath: string): Promise<bigint | null> {
  try {
    // 9x8 grayscale for 64-bit horizontal gradient difference hash
    const { data } = await sharp(filePath, { failOn: 'none' })
      .rotate()
      .resize(9, 8, { fit: 'fill' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    let hash = 0n;
    let bit = 0n;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const left = data[y * 9 + x]!;
        const right = data[y * 9 + x + 1]!;
        if (left > right) {
          hash |= 1n << bit;
        }
        bit++;
      }
    }
    return hash;
  } catch {
    return null;
  }
}

function hammingDistance64(a: bigint, b: bigint): number {
  let xor = a ^ b;
  let count = 0;
  while (xor > 0n) {
    count += Number(xor & 1n);
    xor >>= 1n;
  }
  return count;
}

export async function findDuplicateAndSimilarMedia(
  items: MediaProbe[],
  options: { checkExact: boolean; checkSimilarImages: boolean; maxHammingDistance?: number }
): Promise<DuplicateGroup[]> {
  const groups: DuplicateGroup[] = [];

  // 1. Exact duplicates by size pre-grouping then SHA-256
  if (options.checkExact) {
    const bySize = new Map<number, MediaProbe[]>();
    for (const item of items) {
      if (item.sizeBytes <= 0) continue;
      const arr = bySize.get(item.sizeBytes) ?? [];
      arr.push(item);
      bySize.set(item.sizeBytes, arr);
    }

    for (const [, sameSize] of bySize) {
      if (sameSize.length < 2) continue;
      const byHash = new Map<string, MediaProbe[]>();
      for (const item of sameSize) {
        try {
          const sha = await computeFileSha256(item.filePath);
          const list = byHash.get(sha) ?? [];
          list.push(item);
          byHash.set(sha, list);
        } catch {
          // ignore unreadable
        }
      }
      for (const [sha, matches] of byHash) {
        if (matches.length >= 2) {
          groups.push({
            hash: sha,
            kind: 'exact',
            similarityPct: 100,
            files: matches.map((m) => ({
              filePath: m.filePath,
              fileName: m.fileName,
              sizeBytes: m.sizeBytes,
              width: m.width,
              height: m.height,
              modifiedMs: m.modifiedMs,
            })),
          });
        }
      }
    }
  }

  // 2. Visually similar images via 64-bit dHash
  if (options.checkSimilarImages) {
    const maxDist = options.maxHammingDistance ?? 7; // >= 89% similarity
    const imageItems = items.filter((i) => i.kind === 'image' && i.status !== 'corrupt');
    const hashed: Array<{ item: MediaProbe; dhash: bigint }> = [];

    for (const item of imageItems) {
      const d = await computeImageDHash(item.filePath);
      if (d !== null) hashed.push({ item, dhash: d });
    }

    const assigned = new Set<string>();
    for (let i = 0; i < hashed.length; i++) {
      const seed = hashed[i]!;
      if (assigned.has(seed.item.filePath)) continue;

      const cluster: Array<{ item: MediaProbe; dist: number }> = [{ item: seed.item, dist: 0 }];
      for (let j = i + 1; j < hashed.length; j++) {
        const cand = hashed[j]!;
        if (assigned.has(cand.item.filePath)) continue;
        const dist = hammingDistance64(seed.dhash, cand.dhash);
        if (dist <= maxDist) {
          cluster.push({ item: cand.item, dist });
        }
      }

      if (cluster.length >= 2) {
        for (const c of cluster) assigned.add(c.item.filePath);
        const avgDist = cluster.reduce((a, c) => a + c.dist, 0) / Math.max(1, cluster.length - 1);
        const simPct = Math.round(((64 - avgDist) / 64) * 100);
        groups.push({
          hash: `dhash_${seed.dhash.toString(16)}`,
          kind: 'similar',
          similarityPct: simPct,
          files: cluster.map((c) => ({
            filePath: c.item.filePath,
            fileName: c.item.fileName,
            sizeBytes: c.item.sizeBytes,
            width: c.item.width,
            height: c.item.height,
            modifiedMs: c.item.modifiedMs,
          })),
        });
      }
    }
  }

  return groups;
}

export function previewBatchRename(
  items: MediaProbe[],
  template: string
): Array<{ oldPath: string; newPath: string; conflict: boolean }> {
  const seen = new Set<string>();
  return items.map((item, idx) => {
    const dir = path.dirname(item.filePath);
    const rendered = renderNamingTemplate(template, {
      inputPath: item.filePath,
      outputDir: dir,
      targetExt: item.ext,
      seqIndex: idx + 1,
      width: item.width,
      height: item.height,
      codec: item.videoCodec,
    });
    const key = rendered.toLowerCase();
    const conflict =
      seen.has(key) ||
      (rendered.toLowerCase() !== item.filePath.toLowerCase() && fs.existsSync(rendered));
    seen.add(key);
    return {
      oldPath: item.filePath,
      newPath: rendered,
      conflict,
    };
  });
}

export function executeBatchRename(
  plan: Array<{ oldPath: string; newPath: string; conflict: boolean }>
): { renamed: number; skipped: number; errors: string[] } {
  let renamed = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const row of plan) {
    if (row.conflict || row.oldPath === row.newPath) {
      skipped++;
      continue;
    }
    try {
      fs.renameSync(row.oldPath, row.newPath);
      renamed++;
    } catch (err) {
      errors.push(`${path.basename(row.oldPath)}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { renamed, skipped, errors };
}
