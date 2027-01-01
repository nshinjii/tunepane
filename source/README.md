# Tunepane for Windows

A light desktop music app. Rust and Tauri run the window; a small TypeScript interface runs
inside YouTube Music's own web player, so there's only one page in memory.

## Run it

You need [Rust](https://rustup.rs), [Node.js](https://nodejs.org) 20 or newer, and Visual Studio's
"Desktop development with C++" tools. Windows 10 and 11 normally include WebView2 already.

```powershell
cd source
npm ci
npm run dev      # run it while working on it
npm run build    # make the installer
```

The installer lands in `source\target\release\bundle\nsis\`. 

## Where things are

| Path | What |
|---|---|
| `core/` | Everything that needs no window, with tests: settings, links, the local server, Discord, scrobbling |
| `core/src/addons.rs` | The closed-off engine Marketplace plugins run in |
| `core/web/` | The phone remote and OBS overlay |
| `src-tauri/src/integrations.rs`, `market.rs`, `mini.rs` | Commands for other apps, the Marketplace and the mini player |
| `src-tauri/src/main.rs` | Window, commands, sign-out, start-up |
| `ui/src/tidy.ts` | Lets go of pages you've left, which YouTube Music keeps in memory |
| `src-tauri/src/memory.rs` | Asks WebView2 to release memory when hidden, and starts it smaller in Low RAM Mode |
| `src-tauri/src/updates.rs` | Finds, checks and installs new versions |
| `src-tauri/src/tray.rs` | Tray icon and menu |
| `src-tauri/capabilities/main.json` | What the page may ask Rust to do |
| `ui/src/shell.ts` | Top bar, tools folder and Tunepane's own pages |
| `ui/src/frame.ts`, `src-tauri/src/frame.rs` | The window's own buttons, and moving it without a title bar |
| `ui/src/page.css` | YouTube Music's page in glass; its layout follows two heights set at the top |
| `ui/src/pages/` | One file per section |
| `ui/src/theme/` | Themes, backdrops, wallpapers, import and export |
| `ui/src/audio/engine.ts` | The one audio path all sound plugins share |
| `ui/src/lyrics/` | Finding lyrics and working out their timing |
| `ui/src/plugins/` | The plugin system and each plugin; `layout.ts` has the ones that rearrange the window |
| `ui/src/visuals/` | Visualizers and the Now Playing screen. `hear.ts` turns the sound into numbers, `draw.ts` has the styles |
| `ui/src/listens.ts` | What's playing, for other apps, and when a song counts as listened to |
| `ui/src/own.ts`, `core/src/keep.rs` | Your own playlists, kept on this PC without an account |
| `ui/src/play.ts` | Plays any list of songs through YouTube Music's queue |
| `ui/src/save.ts`, `pages/playlist.ts`, `pages/share.ts` | Saving whole playlists, their own pages, and sharing them as codes |
| `ui/src/transfer.ts` | Playlists from Spotify and elsewhere, from an exported file |
| `ui/src/market/` | The Marketplace's own collection, and installed plugins |
| `ui/src/art.ts` | The current artwork and its colours |
| `ui/src/library.ts` | Your playlists and the songs you played last |
| `ui/src/player.ts`, `music.ts`, `account.ts` | The only files that touch YouTube Music's page |

On your PC:

| Path | What |
|---|---|
| `%APPDATA%\dev.byco.desktop\settings.json` | Settings, your themes and plugin options |
| `%APPDATA%\dev.byco.desktop\wallpapers\` | Pictures you chose as backdrops |
| `%APPDATA%\dev.byco.desktop\plugins\` | Plugins and looks from the Marketplace |
| `%APPDATA%\dev.byco.desktop\playlists.json` | Your playlists, with the version before in `playlists.old.json` |
| `%APPDATA%\dev.byco.desktop\history.json` | Listening Stats, if you use it |
| Windows Credential Manager, names ending `.Tunepane` | Last.fm, ListenBrainz and phone remote keys |
| `%LOCALAPPDATA%\dev.byco.desktop\session\` | WebView2's profile, including the Google session |

## Add a plugin

Create a file in `ui/src/plugins/` that exports a `Plugin` (see `types.ts`; `auto-replay.ts` is the
shortest example) and list it in `manager.ts`. Its switch, options and details appear by themselves.
Pass `ctx.signal` to every listener so switching it off really stops it.

## Themes

Built-in themes are in `ui/src/theme/theme.ts`. An exported theme is one `.tunepane-theme` file with its
wallpaper inside. Imported files are checked like anything else from outside: bad values fall back to
defaults, pictures are re-encoded, and custom CSS that would load something from the internet is
refused. If a theme makes Tunepane unusable, the tray icon has "Use the default theme".

## Sound and lyrics

Sound plugins add nodes to one Web Audio chain. It's only built once a sound plugin is switched on.
From then until Tunepane restarts, sound goes through that chain, even with every plugin off again,
because browsers don't allow undoing it.

Synced lyrics come from [lrclib.net](https://lrclib.net), which gets the song's title and artist and
only while lyrics are on screen: the Lyrics tab, Lyric Glass or the Now Playing sidebar. YouTube Music's own untimed lyrics are the fallback.

## Sign-in

Google's own page handles sign-in. Tunepane never sees the password and doesn't read or copy the
session: it stays in WebView2's profile, whose cookies are encrypted with a key tied to the Windows
account. Tunepane's commands can't be called from Google's pages.

## Test

```powershell
npm run check               # TypeScript
cargo test -p byco-core     # settings and link rules
npm run test:lyrics         # reading and matching lyrics
npm run test:collection     # Marketplace plugins in the real engine
npm run test:ui             # interface on the live page (needs Playwright)
```

`ui/test/windows.test.mjs` drives the real app on Windows and runs on GitHub.

## Stages

1. **Foundation (1.0):** playback, sections, account, settings, plugin system
2. **Themes (1.1):** theme editor, backdrops, wallpapers, import and export
3. **Sound and lyrics (1.2):** equaliser and seven other sound plugins, synced lyrics with karaoke
   - **1.3:** glass look lit by the album art, menu along the top, lyrics in the song's own Lyrics tab
   - **1.4:** layout plugins: Hide Recommendations, Library Sidebar, Now Playing Sidebar, Compact Player, Next Song Preview
4. **Visuals (1.5):** visualizers from the real sound, a Now Playing screen, stars, particles, fluid and video backdrops, Album Colours
5. **Library and integrations (1.6):** playlist tools, listening stats, mini player, phone remote, OBS overlay, Stream Deck and scripts, Discord, Last.fm, ListenBrainz, notifications, global shortcuts
6. **Marketplace (1.7, this version):** 18 themes, plugins and looks to add, other people's from a link, file or catalogue, updates, and a closed-off engine for plugins. [Making your own](docs/plugins.md)

## Licence

GPL-3.0 or later: see [LICENSE](../LICENSE). The code is what the released version is built from. The key that signs updates isn't here.
