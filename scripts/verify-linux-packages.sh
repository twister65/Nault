#!/usr/bin/env bash
# Verify native Linux archives contain a freedesktop application launcher.
# This checks packaging only; hardware Ledger USB/BLE tests remain manual.
set -euo pipefail

cd "$(dirname "$0")/.."
output="desktop-app/build"
deb="$(find "$output" -maxdepth 1 -type f -name '*.deb' -print -quit)"
rpm="$(find "$output" -maxdepth 1 -type f -name '*.rpm' -print -quit)"
pacman="$(find "$output" -maxdepth 1 -type f -name '*.pkg.tar.zst' -print -quit)"
appimage="$(find "$output" -maxdepth 1 -type f -name '*.AppImage' -print -quit)"
for archive in "$deb" "$rpm" "$pacman" "$appimage"; do
  if test -z "$archive" || ! test -s "$archive"; then
    echo "::error::Missing or empty Linux release artifact"
    exit 1
  fi
done

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
dpkg-deb -x "$deb" "$tmp/deb"
desktop_file="$tmp/deb/usr/share/applications/cc.nault.desktop"
test -s "$desktop_file"
grep -qx 'Name=Nault by Twister' "$desktop_file"
grep -Eq '^Exec=.*nault([[:space:]]|$)' "$desktop_file"
grep -Eq '^Icon=[^[:space:]]+' "$desktop_file"
grep -Eq '^Categories=.*Office' "$desktop_file"
grep -Eq '^StartupWMClass=cc\.nault$' "$desktop_file"
test -n "$(find "$tmp/deb/usr/share/icons" -type f -name '*.png' -print -quit)"
dpkg-deb -f "$deb" Package Version Architecture
# Check the actual DEB payload, not just the build directory.
legal_root="$(find "$tmp/deb" -type f -path '*/resources/legal/THIRD-PARTY-NOTICES.txt' -print -quit)"
test -n "$legal_root"
resource_dir="$(dirname "$(dirname "$legal_root")")"
cmp LICENSE "$resource_dir/LICENSE"
for legal_file in THIRD-PARTY-NOTICES.txt SBOM.cdx.json notices.json license-review.json; do
  test -s "$resource_dir/legal/$legal_file"
  cmp "dist/legal/$legal_file" "$resource_dir/legal/$legal_file"
done

# Materialize archive manifests first. With pipefail, grep -q can close
# stdout before tar finishes reading the valid archive (SIGPIPE / exit 2).
rpm -qpl "$rpm" > "$tmp/rpm-files.txt"
tar -I zstd -tf "$pacman" > "$tmp/pacman-files.txt"
grep -Eq '/usr/share/applications/cc\.nault\.desktop$' "$tmp/rpm-files.txt"
grep -Eq '/usr/share/icons/.+\.png$' "$tmp/rpm-files.txt"
grep -Eq '(^|/)usr/share/applications/cc\.nault\.desktop$' "$tmp/pacman-files.txt"
grep -Eq '(^|/)usr/share/icons/.+\.png$' "$tmp/pacman-files.txt"

# The two other native archive manifests must include the same legal files.
for manifest in "$tmp/rpm-files.txt" "$tmp/pacman-files.txt"; do
  grep -Eq '(^|/)resources/LICENSE$' "$manifest"
  for legal_file in THIRD-PARTY-NOTICES.txt SBOM.cdx.json notices.json license-review.json; do
    grep -F "/resources/legal/$legal_file" "$manifest" >/dev/null
  done
done
echo "Linux release artifacts and native package launchers/legal resources checked."
