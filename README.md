<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/logo-white.svg">
    <img src="images/logo-dark.svg" width="420" alt="Tunepane">
  </picture>
</h1>
<p align="center">A light YouTube Music player for Windows and Linux that you can rearrange and restyle.</p>
<p align="center">
  <a href="https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.1-setup.exe"><img alt="Download for Windows" src="https://img.shields.io/badge/Download_for_Windows-27c4b2?style=for-the-badge"></a>
  <a href="https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.1-x86_64.AppImage"><img alt="Download for Linux (beta)" src="https://img.shields.io/badge/Download_for_Linux_(beta)-27c4b2?style=for-the-badge"></a>
  <img alt="Version 1.8.1" src="https://img.shields.io/badge/Version-1.8.1-17191b?style=for-the-badge">
</p>

<p align="center"><img src="images/song.png" width="900" alt="A song playing in Tunepane, with the artwork on the left and the queue on the right"></p>

## Install on Windows

1. Download [Tunepane-1.8.1-setup.exe](https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.1-setup.exe). If your browser blocks it, use [the zip](https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.1-setup.zip) and open the file inside.
2. Open it. Windows may say **Windows protected your PC**, because the installer doesn't have a paid certificate yet. Choose **More info**, then **Run anyway**.
3. Open Tunepane and sign in with Google if you want your own playlists. You can listen without an account too.

It works on Windows 10 and 11. If you had Byco, Tunepane's old name, the installer replaces it and keeps your settings.

New versions download by themselves and install when you quit. You can switch that off in **Settings**.

## Install on Linux (beta)

There are two versions. Both are for 64-bit Intel and AMD computers.

**Flatpak** is a 3 MB download. It uses GNOME's shared runtime, which takes over 1 GB and which Flatpak fetches from Flathub if you don't have it yet.

1. Download [Tunepane-1.8.1.flatpak](https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.1.flatpak).
2. Run `flatpak install --user Tunepane-1.8.1.flatpak`, then open Tunepane from your apps.

It doesn't update by itself yet. Download the new file here when there's one.

**AppImage** is one 90 MB file with nothing to install, and it updates by itself. It needs Ubuntu 22.04, Debian 12, Fedora 36 or newer.

1. Download [Tunepane-1.8.1-x86_64.AppImage](https://github.com/nshinjii/tunepane/raw/main/downloads/Tunepane-1.8.1-x86_64.AppImage).
2. Right-click it, open **Properties** and allow it to run as a program. In a terminal, that's `chmod +x Tunepane-1.8.1-x86_64.AppImage`.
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

- Shows lyrics that follow the song
- Draws a visualizer behind your music
- Shrinks to a mini player that stays on top of other windows
- Lets you control the music from your phone, on the same Wi-Fi
- Shows what you're playing on Discord, Last.fm and ListenBrainz
- Has a Low RAM Mode for older computers

## How much memory it uses

| | Memory |
|---|---|
| Window open | 304 MB |
| Low RAM Mode | 186 MB |
| Hidden in the tray, in Low RAM Mode | 13 MB |

These were measured on a Windows test machine with no song playing. Yours will vary.

## Your account

You sign in on Google's own page, inside Tunepane. Tunepane never sees or saves your password. Keys for other services, such as Last.fm, are kept in Windows Credential Manager, or in your keyring on Linux.

## Good to know

- Tunepane isn't made by, or connected to, Google or YouTube. YouTube Music is a trademark of Google LLC.
- It plays music through YouTube Music's own web player, so ads play as they normally do.
- This page holds the downloads. Tunepane's code isn't public.

Found a problem? [Tell us about it](https://github.com/nshinjii/tunepane/issues).
