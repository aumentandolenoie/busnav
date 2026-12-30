#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p ios/Web
# Copy originals, never alter the Academy catalog.
# (official-routes.json, 17 MB, stays the source: the app reads the same points, checked here,
# from catalog-index.json and catalog-geometry.json.)
python3 scripts/build_catalog.py --check
cp index.html datastore.js catalog.js status.js gpx-tracker.js app.js route-stops.js route-arrows.js tickets.js corsie.js turni.js turni.json turni-variazioni.json deviazioni.js deviazioni.json comuni.js comuni.json stop-fixes.json vie.json dovesiva.js passeggeri.js bacheca.js ui.js ui.css style.css sw.js manifest.webmanifest icon.svg catalog-index.json catalog-geometry.json ios/Web/
cp apple-touch-icon.png "ios/Web/"
# On-board ticket calculator data (polimetriche), read by the web layer.
mkdir -p "ios/Web/fares"
cp fares/polimetriche-padova.json "ios/Web/fares/"
mkdir -p "ios/Web/icons"
cp icons/*.png "ios/Web/icons/"
if [ -n "${GITHUB_SHA:-}" ]; then
  # Channel: "preview" = the app colleagues install, "beta" = LineaPilot Beta (only the tester).
  TAG="ios-${LINEAPILOT_CHANNEL:-preview}-${GITHUB_SHA:0:12}"
  { printf "window.LINEAPILOT_BUILD_TAG='%s';\n" "$TAG"; cat ios/Web/app.js; } > ios/Web/app.js.versioned
  mv ios/Web/app.js.versioned ios/Web/app.js
fi
# Only validated guidance files may be bundled; official GPX remains unchanged.
if [ -d road-guidance ]; then
  mkdir -p ios/Web/road-guidance
  find road-guidance -maxdepth 1 -type f -name '*.json' -exec cp {} ios/Web/road-guidance/ \;
fi
test -s ios/Web/catalog-geometry.json
python3 - <<'PY'
import hashlib,json
original=open('official-routes.json','rb').read()
routes=json.loads(original);extra=json.load(open('academy-supplemental-routes.json'))
evidence=json.load(open('academy-evidence.json'))
catalog=evidence['catalog']
# The catalog must match the counts and digest written by scripts/import_mappe.py.
assert len(routes)+len(extra)==catalog['total'] and len({r['id'] for r in routes+extra})==catalog['total']
assert {c:sum(r['category']==c for r in routes+extra) for c in catalog['categories']}==catalog['categories']
assert hashlib.sha256(original).hexdigest()==evidence['originalCatalogSHA256']
assert len(evidence['routes'])==catalog['total']
print('Catalogo GPX:',catalog['total'],'percorsi',catalog['categories'])
PY


# Bundle runtime libraries: the route picker starts without a CDN connection.
bash scripts/bundle-web-libraries.sh ios/Web
# SHA-1 of the data inside this build: later copies published on GitHub replace them
# without a new installation (datastore.js).
python3 scripts/build_data_bundle.py ios/Web
