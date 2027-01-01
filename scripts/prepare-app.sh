#!/usr/bin/env bash
# The shared part of LineaPilot (pages, code, data) copied inside an app: one script for both.
#   scripts/prepare-app.sh ios       -> ios/Web
#   scripts/prepare-app.sh android   -> android/app/src/main/assets
# LINEAPILOT_CHANNEL: "preview" = the app colleagues install (default), "beta" = LineaPilot Beta.
# The files are those of sw.js (code) and datastore.js (data): nothing to list again here.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  ios) DEST=ios/Web ;;
  android) DEST=android/app/src/main/assets ;;
  *) echo 'uso: prepare-app.sh ios|android' >&2; exit 2 ;;
esac
# (official-routes.json, 17 MB, stays the source: the app reads the same points, checked here,
# from catalog-index.json and catalog-geometry.json.)
python3 scripts/build_catalog.py --check
sha256sum --check --quiet vendor/SHA256SUMS 2>/dev/null || shasum -a 256 --check --quiet vendor/SHA256SUMS
python3 scripts/app_files.py copy "$DEST"
# Only validated guidance files may be bundled; official GPX remains unchanged.
mkdir -p "$DEST/road-guidance"
find road-guidance -maxdepth 1 -type f -name '*.json' -exec cp {} "$DEST/road-guidance/" \;
test -s "$DEST/catalog-geometry.json"
# SHA-1 of the data inside this build: later copies published on GitHub replace them
# without a new installation (datastore.js).
python3 scripts/build_data_bundle.py "$DEST"
# The same for the code (CodeUpdate.swift / CodeUpdate.java), and the identity of this build.
python3 scripts/app_files.py identity "$DEST" "$1" "${LINEAPILOT_CHANNEL:-preview}" "${GITHUB_SHA:-}"
