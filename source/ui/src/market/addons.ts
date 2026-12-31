// Installed add-ons as Tunepane plugins. Their code runs in Rust; here are only their switches,
// settings and looks.
import { now, report } from '../listens';
import type { Option, Plugin, PluginContext } from '../plugins/types';
import { native, type Addon, type Installed } from '../store';
import { cssProblem } from '../theme/css';

export const CAN = { control: 'Play, pause, skip, seek and change the volume', notify: 'Show notifications', look: 'Change how Tunepane looks' } as const;
/** In plain words. Every plugin with code can see the song. */
export const permissions = (a: Addon): string[] => [...(a.code ? ['See which song is playing'] : []), ...a.permissions.map((p) => CAN[p])];

const sheets = new Set<CSSStyleSheet>();
const running = new Map<string, { ctx: PluginContext; look: CSSStyleSheet }>();
const settle = () => {
  document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((s) => !sheets.has(s)), ...[...running.values()].map((r) => r.look)];
};

export function asPlugin({ addon: a }: Installed): Plugin {
  return {
    id: `addon-${a.id}`,
    name: a.name,
    category: 'From the Marketplace',
    description: a.description || 'No description.',
    compatibility: `Tunepane plugin format 1, by ${a.author || 'an unnamed author'}`,
    resources: a.code ? 'Low' : 'None',
    permissions: permissions(a),
    options: a.options as unknown as Option[],
    version: a.version,
    start(ctx) {
      const look = new CSSStyleSheet();
      if (a.css && !cssProblem(a.css)) look.replaceSync(a.css);
      sheets.add(look);
      running.set(a.id, { ctx, look });
      settle();
      if (a.code) {
        report(ctx.signal);
        const options = Object.fromEntries((a.options as unknown as Option[]).map((o) => [o.key, ctx.option(o.key)]));
        native.addonStart(a.id, options, now()).catch((e: unknown) => ctx.status(String(e)));
      }
      return () => {
        running.delete(a.id);
        sheets.delete(look);
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== look);
        if (a.code) void native.addonStop(a.id);
      };
    },
  };
}

/** Rust passes on what a running add-on says. */
export function heard(id: string, kind: string, text: string): void {
  const r = running.get(id);
  if (!r) return;
  if (kind === 'status') r.ctx.status(text);
  if (kind === 'failed') r.ctx.status(`Stopped: ${text}.`);
  if (kind === 'css') {
    const problem = cssProblem(text);
    if (problem) r.ctx.status(problem);
    else r.look.replaceSync(text);
  }
}
