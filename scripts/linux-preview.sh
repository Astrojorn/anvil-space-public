#!/usr/bin/env bash
# Run on a disposable CI host only: installs and removes the generated Debian package.
set -euo pipefail
shopt -s nullglob
deb=(target/release/bundle/deb/*.deb)
image=(target/release/bundle/appimage/*.AppImage)
[[ ${#deb[@]} == 1 && ${#image[@]} == 1 ]]
dpkg-deb --info "${deb[0]}"
package=$(dpkg-deb -f "${deb[0]}" Package)
version=$(dpkg-deb -f "${deb[0]}" Version)
[[ "$package" == anvil-space && $(dpkg-deb -f "${deb[0]}" Architecture) == amd64 ]]
appimage=$(realpath "${image[0]}")
work=$(mktemp -d)

smoke_test() {
  GDK_BACKEND=x11 dbus-run-session -- xvfb-run -a bash scripts/linux-window.sh "$1"
  XDG_RUNTIME_DIR="$(mktemp -d)" GDK_BACKEND=wayland dbus-run-session -- bash -ec '
    export WAYLAND_DISPLAY=anvil-test
    weston --backend=headless-backend.so --socket="$WAYLAND_DISPLAY" --idle-time=0 &
    compositor=$!
    trap "kill $compositor 2>/dev/null || true" EXIT
    for i in {1..50}; do
      [[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]] && break
      sleep 0.1
    done
    bash scripts/linux-window.sh "$1"
  ' _ "$1"
}

sudo apt-get install -y "./${deb[0]}"
desktop=$(dpkg -L "$package" | grep -E '^/usr/share/applications/.+\.desktop$')
desktop-file-validate "$desktop"
python3 scripts/check-offline.py --run /usr/bin/anvil-space
smoke_test /usr/bin/anvil-space
sudo apt-get remove -y "$package"
test ! -e /usr/bin/anvil-space
test ! -e /usr/bin/anvil-space-mcp

# Test the portable package independently, without requiring kernel FUSE on CI.
(cd "$work" && "$appimage" --appimage-extract >/dev/null)
test -x "$work/squashfs-root/usr/bin/anvil-space-mcp"
python3 scripts/check-offline.py --run --launcher "$work/squashfs-root/AppRun" "$work/squashfs-root/usr/bin/anvil-space"
smoke_test "$work/squashfs-root/AppRun"

mkdir -p dist-linux
cp "${deb[0]}" "dist-linux/Anvil-Space-$version-Linux-Preview-amd64.deb"
cp "$appimage" "dist-linux/Anvil-Space-$version-Linux-Preview-x86_64.AppImage"
(cd dist-linux && sha256sum *.deb *.AppImage > SHA256SUMS.txt)
