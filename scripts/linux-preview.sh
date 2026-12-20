#!/usr/bin/env bash
set -euo pipefail
shopt -s nullglob
deb=(target/release/bundle/deb/*.deb)
image=(target/release/bundle/appimage/*.AppImage)
[[ ${#deb[@]} == 1 && ${#image[@]} == 1 ]]
dpkg-deb --info "${deb[0]}"
dpkg-deb --contents "${deb[0]}"
sudo apt-get install -y "./${deb[0]}"
work=$(mktemp -d)
appimage=$(realpath "${image[0]}")
(cd "$work" && "$appimage" --appimage-extract >/dev/null)
ls -l "$work/squashfs-root/usr/bin"
for bin in /usr/bin "$work/squashfs-root/usr/bin"; do
  "$bin/anvil-space-mcp" --help
  test -x "$bin/anvil-space"
done
for app in /usr/bin/anvil-space "$work/squashfs-root/AppRun"; do
  export HOME="$(mktemp -d)"
  dbus-run-session -- xvfb-run -a bash -ec '
    "$1" &
    pid=$!
    trap "kill $pid 2>/dev/null || true" EXIT
    timeout 60 xdotool search --sync --onlyvisible --name "Anvil Space"
    sleep 5
    kill -0 "$pid"
  ' _ "$app"
done
version=$(dpkg-deb -f "${deb[0]}" Version)
mkdir -p dist-linux
cp "${deb[0]}" "dist-linux/Anvil-Space-$version-Linux-Preview-amd64.deb"
cp "$appimage" "dist-linux/Anvil-Space-$version-Linux-Preview-x86_64.AppImage"
(cd dist-linux && sha256sum *.deb *.AppImage > SHA256SUMS.txt)
