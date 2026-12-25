#!/usr/bin/env bash
# Verify actual Apple Silicon release bundles, including both archive formats.
set -euo pipefail
test "$(uname -m)" = arm64
version="$(node -p "require('./package.json').version")"
out="$PWD/desktop-app/build-macos-arm64"
base="Nault-macOS-${version}-arm64-experimental"
app_path="$out/mac-arm64/Nault.app"
tmp="$(mktemp -d)"
mnt="$tmp/dmg"
mounted=0
cleanup() {
  if [[ "$mounted" = 1 ]]; then hdiutil detach "$mnt" >/dev/null || return; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
mkdir -p "$mnt" "$tmp/zip"
shopt -s nullglob
dmgs=("$out"/*.dmg)
zips=("$out"/*.zip)
test "${#dmgs[@]}" -eq 1
test "${#zips[@]}" -eq 1
test -s "$out/$base.dmg"
test -s "$out/$base.zip"
test -z "$(find "$out" -maxdepth 1 -name 'latest-mac*.yml' -print)"
verify_bundle() {
  local bundle="$1" plist binary sig_info
  local nested="$bundle/Contents/Helpers/Nault Unlock.app"
  local helper="$nested/Contents/MacOS/Nault"
  test -s "$nested/Contents/Resources/Nault.icns"
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleDisplayName' "$nested/Contents/Info.plist")" = Nault
  codesign --verify --strict "$nested"
  test -x "$helper"
  test "$(lipo -archs "$helper")" = arm64
  codesign --verify --strict "$helper"
  printf '%s' '{"action":"available"}' | "$helper" | grep -Eq '"available":"(yes|no)"'
  plist="$bundle/Contents/Info.plist"
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist")" = cc.nault
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")" = "$version"
  binary="$bundle/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$plist")"
  test "$(lipo -archs "$binary")" = arm64
  /usr/libexec/PlistBuddy -c 'Print :NSCameraUsageDescription' "$plist"
  /usr/libexec/PlistBuddy -c 'Print :CFBundleURLTypes' "$plist"
  test ! -e "$bundle/Contents/Resources/app-update.yml"
  codesign --verify --deep --strict --verbose=2 "$bundle"
  sig_info="$(codesign -d --verbose=4 "$bundle" 2>&1)"
  if [[ "${NAULT_MACOS_SIGNED:-0}" = 1 ]]; then
    grep -q '^Authority=Developer ID Application:' <<<"$sig_info"
    grep -Fxq "TeamIdentifier=$APPLE_TEAM_ID" <<<"$sig_info"
    grep -Eq '^CodeDirectory .*flags=.*runtime' <<<"$sig_info"
    xcrun stapler validate "$bundle"
    spctl --assess --type execute --verbose=4 "$bundle"
  else
    grep -Fxq 'Signature=adhoc' <<<"$sig_info"
  fi
}
verify_bundle "$app_path"
binary="$app_path/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app_path/Contents/Info.plist")"
export NAULT_SMOKE_APP="$app_path/Contents/Resources/app.asar"
ELECTRON_RUN_AS_NODE=1 "$binary" -e '
  const fs = require("fs"), p = require("path"), app = process.env.NAULT_SMOKE_APP;
  if (process.arch !== "arm64") throw Error("Expected arm64 Electron");
  for (const f of ["dist/index.html", "desktop-app/dist/desktop-app.js", "desktop-app/dist/preload.js", "desktop-app/dist/lib/wallet-permissions.js", "desktop-app/dist/lib/web-hid.js"]) {
    if (!fs.existsSync(p.join(app, f))) throw Error("Missing " + f);
  }
  const manifest = JSON.parse(fs.readFileSync(p.join(app, "package.json"), "utf8"));
  if (manifest.name !== "nault") throw Error("Expected release app identity");
  const req = require("module").createRequire(p.join(app, "package.json"));
  req("node-hid"); req("usb"); req("@ledgerhq/hw-transport-node-hid-noevents");
  console.log("ARM64 Electron", process.versions.electron, "native modules OK");
'
ditto -x -k "$out/$base.zip" "$tmp/zip"
verify_bundle "$tmp/zip/Nault.app"
hdiutil attach "$out/$base.dmg" -readonly -nobrowse -mountpoint "$mnt"
mounted=1
verify_bundle "$mnt/Nault.app"
hdiutil detach "$mnt"
mounted=0
echo 'PASS: macOS ARM64 DMG and ZIP, verified signatures, no updater feed'
