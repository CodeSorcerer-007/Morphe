export interface NamingTemplateContext {
  inputPath: string;
  outputDir: string;
  targetExt: string; // with leading dot e.g. ".webp"
  seqIndex?: number; // 1-based
  width?: number;
  height?: number;
  codec?: string;
  presetName?: string;
  suffix?: string;
  preserveSubpath?: string;
}

const INVALID_WIN_CHARS = /[<>:"/\\|?*\x00-\x1F]/g;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function parsePathCompat(filePath: string): { dir: string; name: string; ext: string } {
  const clean = filePath.replace(/[\\/]+$/, '');
  const sepIdx = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
  const dir = sepIdx >= 0 ? clean.slice(0, sepIdx) : '';
  const base = sepIdx >= 0 ? clean.slice(sepIdx + 1) : clean;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) {
    return { dir, name: base, ext: '' };
  }
  return { dir, name: base.slice(0, dotIdx), ext: base.slice(dotIdx) };
}

function joinPathCompat(...parts: string[]): string {
  const sep = parts.some((p) => p.includes('\\')) ? '\\' : '/';
  return parts
    .filter(Boolean)
    .map((part, idx) => {
      let p = part;
      if (idx > 0) p = p.replace(/^[\\/]+/, '');
      if (idx < parts.length - 1) p = p.replace(/[\\/]+$/, '');
      return p;
    })
    .filter(Boolean)
    .join(sep);
}

export function sanitizeFileNameSegment(segment: string): string {
  let clean = segment.replace(INVALID_WIN_CHARS, '_').replace(/[. ]+$/g, '');
  if (!clean) clean = 'output';
  if (WINDOWS_RESERVED_NAMES.test(clean)) {
    clean = `_${clean}`;
  }
  return clean;
}

export function renderNamingTemplate(
  template: string,
  ctx: NamingTemplateContext
): string {
  const parsed = parsePathCompat(ctx.inputPath);
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const timeStr = `${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

  const normalizedExt = ctx.targetExt.startsWith('.') ? ctx.targetExt : `.${ctx.targetExt}`;
  const seqStr = String(ctx.seqIndex ?? 1).padStart(3, '0');
  const dimsStr = ctx.width && ctx.height ? `${ctx.width}x${ctx.height}` : 'orig';

  const effectiveTemplate = template.trim() || '{name}_morphe';
  let stem = effectiveTemplate
    .replaceAll('{name}', parsed.name)
    .replaceAll('{origExt}', parsed.ext.replace(/^\./, ''))
    .replaceAll('{ext}', normalizedExt.replace(/^\./, ''))
    .replaceAll('{seq}', seqStr)
    .replaceAll('{date}', dateStr)
    .replaceAll('{time}', timeStr)
    .replaceAll('{dims}', dimsStr)
    .replaceAll('{width}', ctx.width ? String(ctx.width) : '')
    .replaceAll('{height}', ctx.height ? String(ctx.height) : '')
    .replaceAll('{codec}', ctx.codec ?? '')
    .replaceAll('{preset}', ctx.presetName ?? '')
    .replaceAll('{suffix}', ctx.suffix ?? '');

  stem = sanitizeFileNameSegment(stem);

  // Strip duplicate extension if template ended with .{ext}
  if (stem.toLowerCase().endsWith(normalizedExt.toLowerCase())) {
    stem = stem.slice(0, -normalizedExt.length);
  }

  const subDir = ctx.preserveSubpath ? joinPathCompat(ctx.outputDir, ctx.preserveSubpath) : ctx.outputDir;
  return joinPathCompat(subDir, `${stem}${normalizedExt}`);
}

export function resolveCollisionPath(
  candidatePath: string,
  inputPath: string,
  existsFn: (p: string) => boolean,
  policy: 'rename' | 'skip' | 'overwrite',
  explicitOverwrite: boolean
): { resolvedPath: string; action: 'write' | 'skip'; reason?: string } {
  const normCandidate = candidatePath.replaceAll('/', '\\').toLowerCase();
  const normInput = inputPath.replaceAll('/', '\\').toLowerCase();
  const sameFile = normCandidate === normInput;

  // Never overwrite the original source file unless user explicitly toggled overwrite
  if (sameFile && !explicitOverwrite) {
    const parsed = parsePathCompat(candidatePath);
    let idx = 1;
    let nextPath = joinPathCompat(parsed.dir, `${parsed.name}_out${parsed.ext}`);
    while (existsFn(nextPath)) {
      idx++;
      nextPath = joinPathCompat(parsed.dir, `${parsed.name}_out_${idx}${parsed.ext}`);
    }
    return { resolvedPath: nextPath, action: 'write' };
  }

  if (!existsFn(candidatePath)) {
    return { resolvedPath: candidatePath, action: 'write' };
  }

  if (policy === 'overwrite' && explicitOverwrite) {
    return { resolvedPath: candidatePath, action: 'write' };
  }

  if (policy === 'skip') {
    return {
      resolvedPath: candidatePath,
      action: 'skip',
      reason: 'Output already exists (skipped per conflict policy)',
    };
  }

  const parsed = parsePathCompat(candidatePath);
  let counter = 1;
  let nextPath = joinPathCompat(parsed.dir, `${parsed.name} (${counter})${parsed.ext}`);
  while (existsFn(nextPath)) {
    counter++;
    nextPath = joinPathCompat(parsed.dir, `${parsed.name} (${counter})${parsed.ext}`);
  }
  return { resolvedPath: nextPath, action: 'write' };
}
