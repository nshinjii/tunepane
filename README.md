<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/logo-white.svg">
    <img src="images/logo-dark.svg" width="420" alt="Tunepane">
  </picture>
</h1>
<p align="center">A light YouTube Music player for Windows and Linux that you can rearrange and restyle.</p>
<p align="center">
  <a href="https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.7-setup.exe"><img alt="Download for Windows" src="https://img.shields.io/badge/Download_for_Windows-27c4b2?style=for-the-badge"></a>
  <a href="https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.7-x86_64.AppImage"><img alt="Download for Linux (beta)" src="https://img.shields.io/badge/Download_for_Linux_(beta)-27c4b2?style=for-the-badge"></a>
  <img alt="Version 1.8.7" src="https://img.shields.io/badge/Version-1.8.7-17191b?style=for-the-badge">
</p>

<p align="center"><img src="images/home.png" width="900" alt="Tunepane with a song playing: your library on the left, your playlists in the middle, and the cover, lyrics and next song on the right. The song is a made-up example."></p>

## Install on Windows

1. Download [Tunepane-1.8.7-setup.exe](https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.7-setup.exe). If your browser blocks it, use [the zip](https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.7-setup.zip) and open the file inside.
2. Open it. Windows may say **Windows protected your PC**, because the installer doesn't have a paid certificate yet. Choose **More info**, then **Run anyway**.
3. Open Tunepane and play something. You don't need an account: playlists you save are kept on your PC.

It works on Windows 10 and 11. If you had Byco, Tunepane's old name, the installer replaces it and keeps your settings.

New versions download by themselves and install when you quit. You can switch that off in **Settings**.

## Install on Linux (beta)

There are two versions. Both are for 64-bit Intel and AMD computers.

**Flatpak** is a 3 MB download. It uses GNOME's shared runtime, which takes over 1 GB and which Flatpak fetches from Flathub if you don't have it yet.

1. Download [Tunepane-1.8.7.flatpak](https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.7.flatpak).
2. Run `flatpak install --user Tunepane-1.8.7.flatpak`, then open Tunepane from your apps.

It doesn't update by itself yet. Download the new file here when there's one.

**AppImage** is one 90 MB file with nothing to install, and it updates by itself. It needs Ubuntu 22.04, Debian 12, Fedora 36 or newer.

1. Download [Tunepane-1.8.7-x86_64.AppImage](https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.7-x86_64.AppImage).
2. Right-click it, open **Properties** and allow it to run as a program. In a terminal, that's `chmod +x Tunepane-1.8.7-x86_64.AppImage`.
3. Open it. If it says it needs FUSE, run it with `--appimage-extract-and-run` after its name.

The Linux version is new. It's been tested on a virtual screen, not yet on people's own computers, so expect rough edges:

- You stay signed in only if your desktop has a keyring, such as GNOME Keyring or KWallet. Tunepane won't save your sign-in anywhere less safe.
- YouTube Music forgets its volume when you close Tunepane.
- Low RAM Mode does less than on Windows.
- Shortcuts that work outside the app need an X11 desktop.
- The AppImage can't connect through a web proxy. The Flatpak can.

[Tell us](https://github.com/nshinjii/tunepane/issues) what breaks.

## What it looks like

<details open>
<summary>Lyric Glass</summary>
<br>
<img src="images/lyric-glass.png" width="720" alt="Lyric Glass: the cover and controls on the left, large lyrics lighting up word by word on the right">
<p>Press <b>Lyrics</b> to fill the screen with the song's words. Timed lyrics light up as they're sung. The song here is a made-up example.</p>
</details>

<details>
<summary>The tools folder</summary>
<br>
<img src="images/folder.png" width="720" alt="The folder in the top bar, open, with Plugins, Themes, Marketplace, Visualizers, Performance, Account, Settings, Playlists and Stats">
<p>Plugins, themes and settings stay out of the way until you want them.</p>
</details>

<details>
<summary>Themes</summary>
<br>
<img src="images/themes.png" width="720" alt="The Themes page, with eleven built-in themes">
<p>Pick one of eleven, then change its colours, backdrop and font. You can export your theme as a file and share it.</p>
</details>

<details>
<summary>Plugins</summary>
<br>
<img src="images/plugins.png" width="720" alt="The Plugins page, with switches for changing the layout">
<p>Hide recommendations, add a library sidebar, shrink the player, set a sleep timer and more. A plugin that's switched off runs no code.</p>
</details>

<details>
<summary>Marketplace</summary>
<br>
<img src="images/marketplace.png" width="720" alt="The Marketplace page, with themes to add">
<p>Extra themes, plugins and small looks. Marketplace plugins run on their own, away from your account, your files and the internet.</p>
</details>

## What else it does

- Keeps your library, playlists, lyrics and next song in one window, in colours taken from the cover. Each part can be switched off in Plugins
- Keeps your own playlists without an account. Save any public playlist, search for songs to add, or combine playlists
- Brings playlists over from Spotify, from a file you export
- Copies playlists as a code you can send to a friend, who presses Ctrl+V to get their own copy
- Shows how long you've listened and your top songs, once you switch that on in **Stats**. It stays on your PC
- Closes YouTube Music's Premium trial pop-ups for you
- Draws a visualizer behind your music
- Shrinks to a mini player that stays on top of other windows
- Lets you control the music from your phone, on the same Wi-Fi
- Shows what you're playing on Discord, Last.fm and ListenBrainz
- Has a Low RAM Mode for older computers
- Clears away pages you've left, which YouTube Music keeps in memory

## How much memory it uses

This is Tunepane on an ordinary Windows 11 PC with a song on and Low RAM Mode switched on, from its own Performance page:

<img src="images/performance.png" width="720" alt="The Performance page: 289 MB of memory and 0.3% of the processor, while a song plays">

| Same PC | Performance page | Task Manager |
|---|---|---|
| Normal | 511 MB | 311 MB |
| Low RAM Mode | 289 MB | 115 MB |

Task Manager's number is lower because the Performance page counts memory that Tunepane's parts share more than once. Yours will vary.

## Your account

You don't need one. Playlists you save in Tunepane are private and stay on that PC, so copy them as a code to move them to another.

If you'd like your YouTube playlists too, sign in from the Account page. You do that on Google's own page, inside Tunepane. Tunepane never sees or saves your password. Keys for other services, such as Last.fm, are kept in Windows Credential Manager, or in your keyring on Linux.

## Good to know

- Tunepane isn't made by, or connected to, Google or YouTube. YouTube Music is a trademark of Google LLC.
- It plays music through YouTube Music's own web player, so ads play as they normally do. A plugin called Ad-free for Guests can skip them while you're not signed in. It's off unless you switch it on, and YouTube's terms don't allow blocking ads, so that's your choice to make.

## Open source

Tunepane's code is in [`source`](source), with [how to build it](source/README.md). You can use it, change it and share it under the [GPL, version 3 or later](LICENSE). If you share your own version, you have to share its code too.

Found a problem? [Tell us about it](https://github.com/nshinjii/tunepane/issues).
