import { native } from '../store';
import { cssProblem } from './css';
import { normalise, type Theme } from './theme';
import { addWallpaper, fromBase64 } from './wallpaper';

const FORMAT = 1;

/** Saves one file with everything the theme needs, wallpaper included. Returns where. */
export async function exportTheme(theme: Theme): Promise<string> {
  const { id: _, ...rest } = theme;
  const image = theme.backdrop.kind === 'image' ? theme.backdrop.image : null;
  const file = { tunepaneTheme: FORMAT, theme: rest, wallpaper: image ? await native.loadWallpaper(image) : undefined };
  return native.exportTheme(theme.name, JSON.stringify(file, null, 2));
}

export async function importTheme(file: File): Promise<Theme> {
  if (file.size > 16 * 1024 * 1024) throw new Error('That file is too big to be a Tunepane theme.');
  return readTheme(await file.text());
}

/** Files made while the app was called Byco still work. */
export const modern = (text: string) => text.replace(/^(\s*\{\s*")byco(?=(Theme|Plugin|Catalogue)")/, '$1tunepane');

export async function readTheme(text: string): Promise<Theme> {
  let data: { tunepaneTheme?: unknown; theme?: unknown; wallpaper?: unknown } | null;
  try { data = JSON.parse(modern(text)); } catch { data = null; }
  if (typeof data?.tunepaneTheme !== 'number') throw new Error('That isn’t a Tunepane theme file.');
  if (data.tunepaneTheme > FORMAT) throw new Error('That theme was made with a newer version of Tunepane.');
  const theme = normalise(data.theme);
  const problem = cssProblem(theme.css);
  if (problem) throw new Error(`That theme wasn’t added. ${problem}`);
  if (theme.backdrop.kind === 'image') {
    // Decoded and re-encoded like any other picture, never trusted as it is.
    theme.backdrop.image = typeof data.wallpaper === 'string' ? await addWallpaper(fromBase64(data.wallpaper)) : null;
  }
  return theme;
}
