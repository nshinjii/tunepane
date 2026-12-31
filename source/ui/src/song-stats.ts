// Turns what YouTube's player says about itself into plain words.
export interface Raw {
  codecs?: string; volume?: string; buffer_health_seconds?: string; bandwidth_kbps?: string; resolution?: string; video_id_and_cpn?: string;
}

/** YouTube's own numbers for each kind of sound it sends, with roughly how much detail it has. */
const SOUND: Record<string, string> = {
  139: 'AAC, about 48 kbps', 140: 'AAC, about 128 kbps', 141: 'AAC, about 256 kbps',
  249: 'Opus, about 50 kbps', 250: 'Opus, about 70 kbps', 251: 'Opus, about 160 kbps', 774: 'Opus, about 256 kbps',
};

export function songStats(raw: Raw): [label: string, value: string][] {
  const out: [string, string][] = [];
  // "video (248) / opus (251)", or only the sound.
  const kinds = raw.codecs?.split('/').map((s) => s.trim()).filter(Boolean) ?? [];
  const sound = kinds.find((k) => /opus|mp4a|ec-3|ac-3/i.test(k));
  if (sound) out.push(['Sound', SOUND[/\((\d+)/.exec(sound)?.[1] ?? ''] ?? sound]);
  // "100% / 63% (content loudness 4.0dB)": yours, then what's left after evening songs out.
  const [, yours, after] = /(\d+)%\s*\/\s*(\d+)%/.exec(raw.volume ?? '') ?? [];
  if (yours && after) out.push(['Volume', Number(after) < Number(yours) ? `${yours}%, turned down to ${after}% to match other songs` : `${yours}%`]);
  const ahead = parseFloat(raw.buffer_health_seconds ?? '');
  if (ahead > 0) out.push(['Loaded ahead', `${Math.round(ahead)} seconds`]);
  const speed = parseFloat(raw.bandwidth_kbps ?? '');
  if (speed > 0) out.push(['Connection', speed >= 1000 ? `${(speed / 1000).toFixed(1)} Mbps` : `${Math.round(speed)} kbps`]);
  const [, wide, high] = /^(\d+)x(\d+)/.exec(raw.resolution ?? '') ?? [];
  if (Number(wide) > 0 && kinds.length > 1) out.push(['Picture', `${wide} by ${high}`]);
  return out;
}
