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

test_mcp() {
  local workspace="$1"
  shift
  echo "Testing MCP with $workspace"
  printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25"}}' |
    timeout 60 "$@" --workspace "$workspace" |
    python3 -c 'import json,sys; reply=json.load(sys.stdin); assert reply["id"]==1 and "serverInfo" in reply["result"]'
}

# Wait for a real WebKit -> Rust round trip, not just an empty GTK window.
test_window() (
  set -eo pipefail
  export HOME="$(mktemp -d)"
  export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-$(mktemp -d)}"
  export XDG_CONFIG_HOME="$HOME/.config" XDG_DATA_HOME="$HOME/.local/share"
  export XDG_CACHE_HOME="$HOME/.cache"
  echo "Starting $1 on $GDK_BACKEND"
  "$1" &
  pid=$!
  trap 'kill "$pid" 2>/dev/null || true' EXIT
  if [[ $GDK_BACKEND == x11 ]]; then
    timeout 60 xdotool search --sync --onlyvisible --name 'Anvil Space'
  fi
  for i in {1..60}; do
    kill -0 "$pid"
    if [[ -s "$XDG_CONFIG_HOME/dev.tela.app/config.md" ]] &&
       find "$HOME" -name board.md -type f -size +0c -print -quit | grep -q .; then
      echo "Workspace initialized"
      workspace=$(find "$HOME" -name workspace.md -type f -size +0c -printf '%h' -quit)
      test -s "$workspace/board.md"
      if [[ "$1" == /usr/bin/anvil-space ]]; then
        test_mcp "$workspace" /usr/bin/anvil-space-mcp
      else
        test_mcp "$workspace" "$1" --mcp
      fi
      return 0
    fi
    sleep 1
  done
  echo "Workspace was not initialized" >&2
  return 1
)
export -f test_window test_mcp

smoke_test() {
  GDK_BACKEND=x11 dbus-run-session -- xvfb-run -a bash -ec 'test_window "$1"' _ "$1"
  XDG_RUNTIME_DIR="$(mktemp -d)" GDK_BACKEND=wayland dbus-run-session -- bash -ec '
    export WAYLAND_DISPLAY=anvil-test
    weston --backend=headless-backend.so --socket="$WAYLAND_DISPLAY" --idle-time=0 &
    compositor=$!
    trap "kill $compositor 2>/dev/null || true" EXIT
    for i in {1..50}; do
      [[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]] && break
      sleep 0.1
    done
    test_window "$1"
  ' _ "$1"
}

sudo apt-get install -y "./${deb[0]}"
desktop=$(dpkg -L "$package" | grep -E '^/usr/share/applications/.+\.desktop$')
desktop-file-validate "$desktop"
smoke_test /usr/bin/anvil-space
sudo apt-get remove -y "$package"
test ! -e /usr/bin/anvil-space
test ! -e /usr/bin/anvil-space-mcp

# Test the portable package independently, without requiring kernel FUSE on CI.
(cd "$work" && "$appimage" --appimage-extract >/dev/null)
test -x "$work/squashfs-root/usr/bin/anvil-space-mcp"
smoke_test "$work/squashfs-root/AppRun"

mkdir -p dist-linux
cp "${deb[0]}" "dist-linux/Anvil-Space-$version-Linux-Preview-amd64.deb"
cp "$appimage" "dist-linux/Anvil-Space-$version-Linux-Preview-x86_64.AppImage"
(cd dist-linux && sha256sum *.deb *.AppImage > SHA256SUMS.txt)
