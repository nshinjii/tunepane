import { native } from '../store';

export const MAX_VIDEO = 40 * 1024 * 1024;
let cached: { id: string; url: string; gif: boolean } | null = null;

/** Only the video in use is kept, and the browser keeps large ones on disk. */
export async function loadVideo(id: string): Promise<{ url: string; gif: boolean }> {
  if (cached?.id === id) return cached;
  const data = new Uint8Array(await native.loadVideo(id));
  // Checked again by Rust when it was saved.
  const gif = data[0] === 0x47;
  const type = gif ? 'image/gif' : data[0] === 0x1a ? 'video/webm' : 'video/mp4';
  if (cached) URL.revokeObjectURL(cached.url);
  cached = { id, gif, url: URL.createObjectURL(new Blob([data], { type })) };
  return cached;
}

export async function addVideo(file: File): Promise<string> {
  if (file.size > MAX_VIDEO) throw new Error('That file is too big. The limit is 40 MB, and a short loop works best.');
  return native.saveVideo(new Uint8Array(await file.arrayBuffer()));
}
