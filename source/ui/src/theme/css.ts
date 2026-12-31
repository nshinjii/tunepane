import { MAX_CSS } from './theme';

/**
 * Custom CSS can change how anything looks, but may not load anything from the internet:
 * a theme from someone else could otherwise use that to track you.
 * Returns what's wrong, or an empty string.
 */
export function cssProblem(css: string): string {
  // The rules store limits in bytes, so count them the same way.
  if (new TextEncoder().encode(css).length > MAX_CSS) return `That’s too long. The limit is ${MAX_CSS.toLocaleString()} characters.`;
  // Undo escapes first, so "\75rl(" is seen as "url(".
  const plain = css
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, code: string) => {
      const n = parseInt(code, 16);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/\\(.)/g, '$1')
    .replace(/\/\*[\s\S]*?(\*\/|$)/g, '');
  if (/@import|image-set\s*\(|\bsrc\s*\(|url\(\s*(?!\s|["']?\s*data:)/i.test(plain)) {
    return 'Custom CSS can’t load files from the internet. Use the wallpaper option for pictures.';
  }
  return '';
}
