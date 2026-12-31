import type { Colours } from '../art';
import { store, type Settings } from '../store';
import { showBackdrop } from './backdrop';
import { cssProblem } from './css';
import { findTheme, type Theme } from './theme';

let report: (message: string) => void = () => {};
export const onThemeError = (f: (message: string) => void): void => { report = f; };

/** Your CSS. Reaches the music page and Tunepane's own parts, which each add this sheet. */
export const customCss = new CSSStyleSheet();
let customText = '';

/** Colours that stand in for the theme's own, from the Album Colours plugin. */
let borrowed: Colours | null = null;
export function borrowColours(c: Colours | null): void {
  borrowed = c;
  applyTheme(store.get());
}

export function applyTheme(s: Settings): void {
  const own = findTheme(s.theme, s.themes);
  const t = borrowed ? { ...own, accent: borrowed[0], backdrop: { ...own.backdrop, colors: borrowed } } : own;
  const root = document.documentElement;
  const vars: Record<string, string> = {
    '--b-p': t.accent, '--b-on-p': onColour(t.accent), '--b-bg': t.bg, '--b-surface': t.surface,
    '--b-ink': t.text, '--b-muted': t.muted, '--b-r': `${t.radius}px`, '--b-glass': `${t.glass}px`,
  };
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
  if (t.font) root.style.setProperty('--b-font', `"${t.font}", "Segoe UI", system-ui, sans-serif`);
  else root.style.removeProperty('--b-font');
  root.dataset.bycoHover = t.hover;
  showBackdrop(t.backdrop, s.lowRam, (m) => report(m));
  applyCss(t);
}

function applyCss(t: Theme): void {
  const text = cssProblem(t.css) ? '' : t.css;
  if (text === customText) return;
  customText = text;
  if (!document.adoptedStyleSheets.includes(customCss)) document.adoptedStyleSheets.push(customCss);
  customCss.replaceSync(text);
}

/** Black or white, whichever reads better on the colour. */
export function onColour(hex: string): string {
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5) > 0.183 ? '#000' : '#fff';
}
