#!/bin/bash
# Makes target/Tunepane-<version>.flatpak from what build.sh made. Needs flatpak-builder, and
# org.gnome.Platform and org.gnome.Sdk 50 from Flathub.
set -euo pipefail
cd "$(dirname "$0")/.."
id=dev.tunepane.Tunepane
version=$(node -p 'require("./src-tauri/tauri.conf.json").version')
out=target/flatpak
rm -rf "$out/files" && mkdir -p "$out/files/lib"
cp target/release/Tunepane linux/$id.desktop "$out/files/"
cp src-tauri/icons/icon.png "$out/files/icon.png"
# The tray icon's libraries, which GNOME's runtime doesn't have.
for name in libayatana-appindicator3 libayatana-indicator3 libayatana-ido3-0.4 libdbusmenu-glib libdbusmenu-gtk3; do
  cp target/release/bundle/appimage/Tunepane.AppDir/usr/lib/$name.so.? "$out/files/lib/"
done
flatpak-builder --force-clean --disable-rofiles-fuse --state-dir="$out/state" --repo="$out/repo" "$out/build" linux/$id.yml
flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo "$out/repo" "target/Tunepane-$version.flatpak" $id
