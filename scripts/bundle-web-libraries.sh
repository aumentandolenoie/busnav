#!/usr/bin/env bash
# Leaflet, its rotation plugin and JSZip are in vendor/ (published files, unchanged): the web
# app and both native apps use the same copies, without any other site.
set -euo pipefail
cd "$(dirname "$0")/.."
DESTINATION="$1"
sha256sum --check --quiet vendor/SHA256SUMS 2>/dev/null || shasum -a 256 --check --quiet vendor/SHA256SUMS
mkdir -p "$DESTINATION/vendor"
cp vendor/leaflet.js vendor/leaflet.css vendor/leaflet-rotate.js vendor/jszip.js "$DESTINATION/vendor/"
