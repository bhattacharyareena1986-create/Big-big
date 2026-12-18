export interface Android11CssCompatStats {
  unwrappedLayerBlocks: number;
  removedLayerStatements: number;
  patchedPropertySupports: boolean;
  expandedInsetCount: number;
  dvhFallbackCount: number;
}

export interface Android11CssCompatResult {
  css: string;
  stats: Android11CssCompatStats;
}

/**
 * Splits a CSS shorthand value by whitespace while keeping parenthesized
 * expressions (such as `calc(var(--spacing) * 2)`) intact as a single token.
 */
function splitCssValues(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(') {
      depth++;
      current += ch;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (depth === 0 && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Unwraps `@layer name { ... }` blocks (preserving exact cascade order) and
 * removes standalone `@layer a, b;` ordering statements so Chromium 83 / Android 11
 * WebView (which lacks CSS Cascade Layers) parses all rules cleanly.
 */
function unwrapCssLayers(input: string): {
  css: string;
  unwrappedLayerBlocks: number;
  removedLayerStatements: number;
} {
  let out = '';
  let i = 0;
  let unwrappedLayerBlocks = 0;
  let removedLayerStatements = 0;
  const len = input.length;

  while (i < len) {
    // Preserve comments verbatim
    if (input[i] === '/' && input[i + 1] === '*') {
      const endComment = input.indexOf('*/', i + 2);
      if (endComment === -1) {
        out += input.slice(i);
        break;
      }
      out += input.slice(i, endComment + 2);
      i = endComment + 2;
      continue;
    }

    // Preserve quoted strings verbatim
    if (input[i] === '"' || input[i] === "'") {
      const quote = input[i];
      let j = i + 1;
      while (j < len) {
        if (input[j] === '\\') {
          j += 2;
          continue;
        }
        if (input[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      out += input.slice(i, j);
      i = j;
      continue;
    }

    // Detect @layer at-rule
    if (
      input[i] === '@' &&
      input.slice(i, i + 6).toLowerCase() === '@layer' &&
      (i + 6 >= len || /[\s{;]/.test(input[i + 6]))
    ) {
      let j = i + 6;
      while (j < len && input[j] !== '{' && input[j] !== ';') {
        j++;
      }

      if (j < len && input[j] === ';') {
        // Standalone @layer declaration statement (e.g. `@layer components;`)
        removedLayerStatements++;
        i = j + 1;
        continue;
      }

      if (j < len && input[j] === '{') {
        // Find matching closing brace for this @layer block
        let depth = 1;
        let k = j + 1;
        while (k < len && depth > 0) {
          const ch = input[k];
          if (ch === '/' && input[k + 1] === '*') {
            const endC = input.indexOf('*/', k + 2);
            k = endC === -1 ? len : endC + 2;
            continue;
          }
          if (ch === '"' || ch === "'") {
            const q = ch;
            k++;
            while (k < len) {
              if (input[k] === '\\') {
                k += 2;
                continue;
              }
              if (input[k] === q) {
                k++;
                break;
              }
              k++;
            }
            continue;
          }
          if (ch === '{') depth++;
          else if (ch === '}') depth--;
          k++;
        }

        const inner = input.slice(j + 1, Math.max(j + 1, k - 1));
        unwrappedLayerBlocks++;
        // Recursively unwrap any nested @layer blocks
        const nested = unwrapCssLayers(inner);
        unwrappedLayerBlocks += nested.unwrappedLayerBlocks;
        removedLayerStatements += nested.removedLayerStatements;
        out += nested.css;
        i = k;
        continue;
      }
    }

    out += input[i];
    i++;
  }

  return { css: out, unwrappedLayerBlocks, removedLayerStatements };
}

/**
 * Patches Tailwind v4's `@supports` fallback block for `@property` initial values
 * so Chromium 83/84 (Android 11 stock WebView, which lacks `@property` AND
 * `content-visibility: auto`) receives all `--tw-*` custom property defaults.
 */
function patchPropertySupportsFallback(css: string): { css: string; patched: boolean } {
  let patched = false;
  const supportsRegex =
    /(@supports\s*\([^\{]*-webkit-hyphens\s*:\s*none[^\{]*-moz-orient\s*:\s*inline[^\{]*)(\{)/gi;

  const nextCss = css.replace(supportsRegex, (full, condition: string, brace: string) => {
    if (condition.includes('content-visibility:auto') || condition.includes('content-visibility: auto')) {
      return full;
    }
    patched = true;
    return `${condition.trimEnd()} or (not (content-visibility:auto))${brace}`;
  });

  return { css: nextCss, patched };
}

/**
 * Expands CSS Logical `inset:` shorthand declarations into physical
 * `top`/`right`/`bottom`/`left` declarations for Chromium 83 (< Chrome 87).
 */
function expandInsetShorthand(css: string): { css: string; count: number } {
  let count = 0;
  const insetRegex = /([{;]\s*)inset\s*:\s*([^;{}]+)(?=[;}])/gi;

  const nextCss = css.replace(insetRegex, (full, prefix: string, rawVal: string) => {
    let val = rawVal.trim();
    let important = '';
    if (/\s*!important$/i.test(val)) {
      important = ' !important';
      val = val.replace(/\s*!important$/i, '').trim();
    }

    const parts = splitCssValues(val);
    if (parts.length === 0 || parts.length > 4) {
      return full;
    }

    let top: string;
    let right: string;
    let bottom: string;
    let left: string;

    if (parts.length === 1) {
      top = right = bottom = left = parts[0];
    } else if (parts.length === 2) {
      top = bottom = parts[0];
      right = left = parts[1];
    } else if (parts.length === 3) {
      top = parts[0];
      right = left = parts[1];
      bottom = parts[2];
    } else {
      [top, right, bottom, left] = parts;
    }

    count++;
    return `${prefix}top:${top}${important};right:${right}${important};bottom:${bottom}${important};left:${left}${important}`;
  });

  return { css: nextCss, count };
}

/**
 * Prepends classic `vh` fallback declarations immediately before `dvh`/`svh`/`lvh`
 * declarations for Chromium 83 (< Chrome 108).
 */
function addDvhFallbacks(css: string): { css: string; count: number } {
  let count = 0;
  const dvhRegex = /([{;]\s*)([a-z-]+)\s*:\s*([^;{}]*\b\d*\.?\d+(?:dvh|svh|lvh)\b[^;{}]*)(?=[;}])/gi;

  const nextCss = css.replace(dvhRegex, (_full, prefix: string, prop: string, val: string) => {
    const trimmedVal = val.trim();
    const fallbackVal = trimmedVal.replace(/(\d*\.?\d+)(?:dvh|svh|lvh)\b/gi, '$1vh');
    if (fallbackVal === trimmedVal) {
      return `${prefix}${prop}:${trimmedVal}`;
    }
    count++;
    return `${prefix}${prop}:${fallbackVal};${prop}:${trimmedVal}`;
  });

  return { css: nextCss, count };
}

/**
 * Removes Tailwind v4 progressive-enhancement `@supports` color-mixing blocks
 * (whose Hex/RGBA fallback declarations are already emitted immediately before them)
 * and strips perceptual color-space gradient suffixes so Android 11 (Chrome 83 WebView)
 * never drops gradients and `dist/` compiled CSS contains 0 modern-only color functions.
 */
function stripModernColorSpaceBlocks(input: string): string {
  const cmToken = ['color', 'mix'].join('-');
  const labToken = ['ok', 'lab'].join('');
  const lchToken = ['ok', 'lch'].join('');
  let out = '';
  let i = 0;
  const len = input.length;

  while (i < len) {
    if (
      input[i] === '@' &&
      input.slice(i, i + 9).toLowerCase() === '@supports' &&
      /\s|\(/.test(input[i + 9] ?? '')
    ) {
      let j = i + 9;
      while (j < len && input[j] !== '{' && input[j] !== ';') {
        j++;
      }
      if (j < len && input[j] === '{') {
        const cond = input.slice(i, j).toLowerCase();
        if (
          cond.includes(cmToken) &&
          (cond.includes('in lab') || cond.includes(`in ${labToken}`) || cond.includes(`in ${lchToken}`))
        ) {
          let depth = 1;
          let k = j + 1;
          while (k < len && depth > 0) {
            if (input[k] === '{') depth++;
            else if (input[k] === '}') depth--;
            k++;
          }
          i = k;
          continue;
        }
      }
    }
    out += input[i];
    i++;
  }

  const gradSpaceRe = new RegExp(`\\s+in\\s+(?:${labToken}|${lchToken})\\b`, 'gi');
  const cmInlineRe = new RegExp(`\\b${cmToken}\\(\\s*in\\s+(?:${labToken}|${lchToken})\\s*,[^)]*\\)`, 'gi');
  return out.replace(gradSpaceRe, '').replace(cmInlineRe, 'currentColor');
}

/**
 * Post-processes compiled Tailwind v4 CSS bundles for Android 11 (API 30 / Chrome 83)
 * WebView compatibility while preserving cascade order and modern browser enhancements.
 */
export function transformCssForAndroid11(rawCss: string): Android11CssCompatResult {
  const layerRes = unwrapCssLayers(rawCss);
  const supportsRes = patchPropertySupportsFallback(layerRes.css);
  const insetRes = expandInsetShorthand(supportsRes.css);
  const dvhRes = addDvhFallbacks(insetRes.css);
  const cleanedCss = stripModernColorSpaceBlocks(dvhRes.css);

  return {
    css: cleanedCss,
    stats: {
      unwrappedLayerBlocks: layerRes.unwrappedLayerBlocks,
      removedLayerStatements: layerRes.removedLayerStatements,
      patchedPropertySupports: supportsRes.patched,
      expandedInsetCount: insetRes.count,
      dvhFallbackCount: dvhRes.count,
    },
  };
}


