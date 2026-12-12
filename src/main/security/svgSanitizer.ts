export interface SvgSanitizeResult {
  sanitized: string;
  warnings: string[];
  modified: boolean;
}

/**
 * Strips scripts, foreignObject, inline event handlers, javascript: URIs,
 * and external remote/file resource references from untrusted SVG content.
 */
export function sanitizeSvgContent(rawSvg: string): SvgSanitizeResult {
  const warnings: string[] = [];
  let svg = rawSvg;

  const stripPattern = (regex: RegExp, warningMsg: string, replacement = '') => {
    if (regex.test(svg)) {
      warnings.push(warningMsg);
      svg = svg.replace(regex, replacement);
    }
  };

  stripPattern(/<script\b[^>]*>[\s\S]*?<\/script>/gi, 'Removed embedded <script> block from SVG.');
  stripPattern(/<script\b[^>]*\/\s*>/gi, 'Removed self-closing <script/> tag from SVG.');
  stripPattern(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, 'Removed <foreignObject> element from SVG.');
  stripPattern(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, 'Removed inline event handler attribute(s) from SVG.');
  stripPattern(/javascript\s*:/gi, 'Blocked javascript: URI inside SVG.', 'blocked:');
  stripPattern(
    /((?:xlink:)?href\s*=\s*["'])\s*(?:https?:|file:|\/\/)[^"']*(["'])/gi,
    'Blocked external URL reference inside SVG.',
    '$1$2'
  );
  stripPattern(
    /url\(\s*["']?\s*(?:https?:|file:|\/\/)[^)]*\)/gi,
    'Removed external CSS url(...) reference inside SVG.',
    'none'
  );

  return {
    sanitized: svg,
    warnings: Array.from(new Set(warnings)),
    modified: warnings.length > 0,
  };
}
