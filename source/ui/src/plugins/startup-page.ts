import { currentPage, go, type MusicPage } from '../music';
import type { Plugin } from './types';

let used = false;

export const startupPage: Plugin = {
  id: 'startup-page',
  name: 'Custom Startup Page',
  category: 'Convenience',
  description: 'Choose what Tunepane shows first when it opens.',
  compatibility: 'Library needs you to be signed in',
  resources: 'None',
  permissions: ['Change page'],
  options: [
    {
      key: 'page', label: 'Open on', type: 'select', default: 'library',
      choices: [{ value: 'library', label: 'Library' }, { value: 'explore', label: 'Explore' }],
    },
  ],
  start(ctx) {
    // Only at launch: not when switched on later, and not after a reload.
    if (used || sessionStorage.getItem('byco-started')) return;
    used = true;
    if (currentPage() === 'home') go(ctx.option<MusicPage>('page'));
  },
};
