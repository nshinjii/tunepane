import type { OptionValue } from '../store';

export interface Preset { label: string; gains: number[] }

export type Option = { /** Shown only while another option has this value. */ when?: { key: string; is: OptionValue } } & (
  | { key: string; label: string; type: 'range'; min: number; max: number; step: number; default: number; unit?: string }
  | { key: string; label: string; type: 'toggle'; default: boolean }
  | { key: string; label: string; type: 'text'; default: string; placeholder?: string }
  | { key: string; label: string; type: 'select'; default: string; choices: { value: string; label: string }[] }
  /** Equaliser levels in dB, saved as "0,3,-2". Presets are given for ten bands. */
  | { key: string; label: string; type: 'bands'; default: string; bands: number[]; presets: Preset[] }
);

export interface PluginContext {
  /** Aborted when the plugin is switched off. Pass it to every listener. */
  signal: AbortSignal;
  /** The current value of an option, or its default. */
  option<T extends OptionValue>(key: string): T;
  /** A short live message shown on the plugin's card. */
  status(text: string): void;
}

export interface Plugin {
  id: string;
  name: string;
  category: 'Layout' | 'Playback' | 'Sound' | 'Library' | 'Integrations' | 'Convenience' | 'From the Marketplace';
  description: string;
  compatibility: string;
  /** Honest cost while switched on. A plugin that's off runs no code. */
  resources: 'None' | 'Very low' | 'Low' | 'Medium' | 'High';
  /** What it can touch, in plain words. */
  permissions: string[];
  options: Option[];
  /** Only for plugins from the Marketplace. The rest update with Tunepane. */
  version?: string;
  /** Switched off again at each launch. */
  thisSessionOnly?: true;
  /** Runs when switched on, and again when an option changes unless there's `update`. May return a clean-up. */
  start(ctx: PluginContext): void | (() => void);
  /** Applies changed options without a restart, so sliders can work live. */
  update?(ctx: PluginContext): void;
  /** More for the plugin's card while it's on: buttons, results, instructions. */
  panel?(): HTMLElement;
}
