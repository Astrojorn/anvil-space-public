#!/usr/bin/env bash
set -euo pipefail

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

test_window "$1"
