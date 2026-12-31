import { native } from '../store';

const MAX_SIDE = 2560;
let cached: { id: string; url: string } | null = null;

/** Only the wallpaper in use is kept in memory. */
export async function loadWallpaper(id: string): Promise<string> {
  if (cached?.id === id) return cached.url;
  const blob = fromBase64(await native.loadWallpaper(id));
  if (cached) URL.revokeObjectURL(cached.url);
  cached = { id, url: URL.createObjectURL(blob) };
  return cached.url;
}

/** Shrinks and re-encodes a picture, then saves it. Also drops hidden data like its location. */
export async function addWallpaper(file: Blob): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('That file isn’t a picture Tunepane can open.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return native.saveWallpaper(await toBase64(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 })));
}

export function fromBase64(data: string): Blob {
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('That picture couldn’t be read.'));
    reader.readAsDataURL(blob);
  });
}
