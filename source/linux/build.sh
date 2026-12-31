#!/bin/bash
# Builds the AppImage. Run on Ubuntu 22.04, or in a container of it: an AppImage only opens on
# systems at least as new as the one it was built on. Needs Node, Rust and the packages in packages.txt.
set -euo pipefail
cd "$(dirname "$0")/.."

# Only the sound and picture parts YouTube Music needs. All of them would add about 70 MB,
# and GitHub refuses files over 100 MB.
from=/usr/lib/x86_64-linux-gnu/gstreamer-1.0
plugins=$(mktemp -d)
trap 'rm -rf "$plugins"' EXIT
for name in coreelements typefindfunctions playback app gio rawparse volume pbtypes \
  audioconvert audioresample audiorate audiomixer audiotestsrc audioparsers audiofx interleave level \
  videoconvert videoscale videorate videofilter videoparsersbad debugutilsbad autoconvert opengl \
  autodetect pulseaudio alsa \
  matroska isomp4 ogg wavparse subenc id3demux icydemux \
  opus opusparse vorbis vpx faad mpg123 openh264; do
  cp "$from/libgst$name.so" "$plugins/"
done

# The packer's own strip tool breaks on newer libraries.
export GSTREAMER_PLUGINS_DIR=$plugins NO_STRIP=1 APPIMAGE_EXTRACT_AND_RUN=1
npx tauri build --bundles appimage "$@"
