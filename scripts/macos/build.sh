#!/bin/bash
set -euo pipefail
version=159.0.8154.107-1.1
arch=$(uname -m)
case "$arch" in
  arm64) digest=a8317876f4aa44ea96097ad82989ac209b059c3055c84799a45126946d6539bb ;;
  x86_64) digest=87daaaa63068967e469b3769263fd21d9257cdace246301715cfa8f74b4fa3fd ;;
  *) exit 1 ;;
esac
work=$(mktemp -d)
mount="$work/mount"
stage="$work/image"
app="$stage/Nault.app"
browser="$app/Contents/Helpers/Chromium.app"
mkdir -p "$mount" "$app/Contents/"{MacOS,Helpers,Resources}
url="https://github.com/ungoogled-software/ungoogled-chromium-macos/releases/download/$version"
curl -fLSs --retry 3 "$url/ungoogled-chromium_${version}_${arch}-macos.dmg" -o "$work/browser.dmg"
echo "$digest  $work/browser.dmg" | shasum -a 256 -c -
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$work/browser.dmg"
trap 'hdiutil detach "$mount"' EXIT
ditto --norsrc "$mount/Chromium.app" "$browser"
hdiutil detach "$mount"
trap - EXIT
exe="$browser/Contents/MacOS/Chromium"
lipo "$exe" -verify_arch "$arch"
# macOS checks the process requesting Bluetooth access, including the nested browser.
browser_plist="$browser/Contents/Info.plist"
if ! plutil -extract NSBluetoothAlwaysUsageDescription raw "$browser_plist" >/dev/null 2>&1; then
  plutil -insert NSBluetoothAlwaysUsageDescription -string 'Connect to your Ledger Nano X.' "$browser_plist"
  codesign --force --preserve-metadata=entitlements --sign - "$browser"
fi
plutil -extract NSBluetoothAlwaysUsageDescription raw "$browser_plist"
swiftc scripts/macos/main.swift -o "$app/Contents/MacOS/Nault"
icons="$work/Nault.iconset"
mkdir "$icons"
for size in 16 32 128 256 512; do
  double=$((size * 2))
  sips -z "$size" "$size" desktop-app/assets/icon.png --out "$icons/icon_${size}x${size}.png"
  sips -z "$double" "$double" desktop-app/assets/icon.png --out "$icons/icon_${size}x${size}@2x.png"
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/Nault.icns"
plist="$app/Contents/Info.plist"
plutil -create xml1 "$plist"
plutil -insert CFBundleIdentifier -string cc.nault.chromium "$plist"
plutil -insert CFBundleName -string Nault "$plist"
plutil -insert CFBundleExecutable -string Nault "$plist"
plutil -insert CFBundleIconFile -string Nault.icns "$plist"
plutil -insert CFBundlePackageType -string APPL "$plist"
plutil -insert CFBundleVersion -string "${GITHUB_RUN_NUMBER:-1}" "$plist"
plutil -insert LSUIElement -bool YES "$plist"
plutil -insert NSBluetoothAlwaysUsageDescription -string 'Connect to your Ledger Nano X.' "$plist"
codesign --verify --deep --strict "$browser" || codesign --force --deep --preserve-metadata=entitlements --sign - "$browser"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"

# Probe secure-context browser APIs without requesting access to any device.
echo '<script>document.write(["usb","hid","bluetooth"].every(k => typeof navigator[k]?.requestDevice === "function"))</script>' > "$work/check.html"
"$exe" --headless --no-first-run --user-data-dir="$work/test" --dump-dom "file://$work/check.html" > "$work/result"
grep -q 'true' "$work/result"
ln -s /Applications "$stage/Applications"
mkdir -p artifacts
dmg="Nault-Chromium-$version-$arch.dmg"
hdiutil create -volname Nault -srcfolder "$stage" -format UDZO "artifacts/$dmg"
cd artifacts
hdiutil verify "$dmg"
shasum -a 256 "$dmg" > SHA256SUMS.txt
