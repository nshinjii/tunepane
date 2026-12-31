import type { Section } from './pages/index';

/** Lets plugins open and close Tunepane's pages, and open Lyric Glass. The shell fills this in, which avoids a circular import. */
export const shell: { show(id: Section): void; close(): void; lyrics(): void } = { show() {}, close() {}, lyrics() {} };
