#!/usr/bin/env bash
# XcodeGen ready to use (official package, checked): "brew install" compiled it from its source,
# 6-7 minutes of every iPhone build.
set -euo pipefail
VERSION=2.45.4
SHA=090ec29491aad50aec10631bf6e62253fed733c50f3aab0f5ffc86bc170bdbef
DIR="${RUNNER_TEMP:-/tmp}/xcodegen-$VERSION"
if [ ! -x "$DIR/xcodegen/bin/xcodegen" ]; then
  mkdir -p "$DIR"
  curl -fsSL --retry 4 --retry-all-errors -o "$DIR/xcodegen.zip" "https://github.com/yonaskolb/XcodeGen/releases/download/$VERSION/xcodegen.zip"
  echo "$SHA  $DIR/xcodegen.zip" | shasum -a 256 --check --quiet
  unzip -oq "$DIR/xcodegen.zip" -d "$DIR"
fi
cd "$(dirname "$0")/../ios"
"$DIR/xcodegen/bin/xcodegen" generate
