#!/bin/bash
set -euo pipefail
shopt -s nullglob

bundle=target/universal-apple-darwin/release/bundle
app="$bundle/macos/Anvil Space.app"
images=("$bundle"/dmg/*.dmg)
if [[ ${#images[@]} != 1 ]]; then
  echo "Expected exactly one DMG in $bundle/dmg" >&2
  exit 1
fi
dmg=${images[0]}

verify_app() {
  local name binary
  for name in "Anvil Space" anvil-space-mcp; do
    binary="$1/Contents/MacOS/$name"
    [[ -f "$binary" && -x "$binary" ]] || { echo "Missing executable $binary" >&2; exit 1; }
    lipo -info "$binary"
    lipo "$binary" -verify_arch arm64 x86_64
  done
}

verify_app "$app"
desktop="$app/Contents/MacOS/Anvil Space"
for arch in arm64 x86_64; do
  slice="$RUNNER_TEMP/anvil-offline-$arch"
  lipo "$desktop" -thin "$arch" -output "$slice"
  python3 scripts/check-offline.py "$slice"
done
python3 scripts/check-offline.py --run "$desktop"
hdiutil verify "$dmg"
mount=$(mktemp -d "$RUNNER_TEMP/anvil.XXXXXX")
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$dmg"
trap 'hdiutil detach "$mount"' EXIT
verify_app "$mount/Anvil Space.app"
for name in "Anvil Space" anvil-space-mcp; do
  cmp "$app/Contents/MacOS/$name" "$mount/Anvil Space.app/Contents/MacOS/$name"
done
hdiutil detach "$mount"
trap - EXIT

out=target/macos-preview
mkdir "$out"
ditto -c -k --sequesterRsrc --keepParent "$app" "$out/Anvil-Space-universal.app.zip"
cp "$dmg" "$out/Anvil-Space-universal.dmg"
cd "$out"
shasum -a 256 ./*.zip ./*.dmg > SHA256SUMS
shasum -a 256 -c SHA256SUMS
