// Sign-in happens on Google's own page and the session stays in WebView2's profile.
// Tunepane never sees the password and never reads, copies or stores the session.
export interface Account { signedIn: boolean; name: string; handle: string; photo: string }

const HOME = 'https://music.youtube.com/';

declare global {
  interface Window { ytcfg?: { get(key: string): unknown } }
}

export function signedIn(): boolean {
  return window.ytcfg?.get('LOGGED_IN') === true;
}

export function signIn(): void {
  const next = `https://www.youtube.com/signin?action_handle_signin=true&app=desktop&next=${encodeURIComponent(HOME)}`;
  location.assign(`https://accounts.google.com/ServiceLogin?service=youtube&continue=${encodeURIComponent(next)}`);
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Name and handle, as YouTube Music shows them in its own account menu. */
export async function readAccount(): Promise<Account> {
  const out: Account = { signedIn: signedIn(), name: '', handle: '', photo: '' };
  if (!out.signedIn) return out;
  const button = document.querySelector<HTMLElement>('ytmusic-settings-button');
  out.photo = safePhoto(button?.querySelector('img')?.src);
  const header = () => document.querySelector<HTMLElement>('ytd-active-account-header-renderer, ytmusic-active-account-header-renderer');
  if (!header()) {
    // The menu fills itself in the first time it opens. Open it, read it, close it.
    const opener = button?.querySelector<HTMLElement>('tp-yt-paper-icon-button, yt-icon-button, button');
    opener?.click();
    for (let i = 0; i < 20 && !header(); i++) await wait(100);
    opener?.click();
  }
  const text = (s: string) => header()?.querySelector(s)?.textContent?.trim() ?? '';
  out.name = text('#account-name');
  out.handle = text('#email') || text('#channel-handle');
  out.photo ||= safePhoto(header()?.querySelector('img')?.src);
  return out;
}

function safePhoto(src: string | undefined): string {
  return src?.startsWith('https://') ? src : '';
}
