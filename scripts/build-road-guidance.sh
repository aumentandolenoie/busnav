#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/valhalla
IMAGE=ghcr.io/valhalla/valhalla-scripted:latest
# Country borders must be complete BEFORE building routing tiles. A Nord-Est
# extract can omit the Italian country relation and corrupt drive_on_right.
# The Italy file and its admin boundaries are kept for the week in build/osm (Actions
# cache, shared with deviazioni.yml); when they are not there they are downloaded from
# Geofabrik, or from the openstreetmap.fr mirror when Geofabrik is down or very slow.
fetch() {
  local out=$1; shift
  for url in "$@"; do
    curl -fL --retry 2 --retry-delay 15 --speed-limit 1500000 --speed-time 120 "$url" -o "$out" && return 0
    echo "Unavailable or too slow: $url"; rm -f "$out"
  done
  return 1
}
mkdir -p build/osm
if [ -s build/osm/italy.osm.pbf ] && [ -s build/osm/admins.sqlite ]; then
  echo 'Italy OSM and admin boundaries from the weekly cache'
else
  fetch build/osm/italy.osm.pbf \
    https://download.geofabrik.de/europe/italy-latest.osm.pbf \
    https://download.openstreetmap.fr/extracts/europe/italy-latest.osm.pbf
  docker run --rm --entrypoint /bin/bash -v "$PWD/build/osm:/custom_files" "$IMAGE" -ec '
    valhalla_build_config --mjolnir-admin /custom_files/admins.sqlite > /custom_files/admin-config.json
    valhalla_build_admins --config /custom_files/admin-config.json /custom_files/italy.osm.pbf
  '
  sudo chown -R "$(id -u)" build/osm 2>/dev/null || true
fi
python3 scripts/check-road-admins.py build/osm/admins.sqlite
cp build/osm/admins.sqlite build/valhalla/admins.sqlite
# Routing graph: the Nord-Est area cut from the same Italy file (no second download).
command -v osmium >/dev/null || (sudo apt-get update -qq && sudo apt-get install -y -qq osmium-tool)
osmium extract --bbox 9.19,43.72,13.94,47.11 --strategy complete_ways --overwrite \
  build/osm/italy.osm.pbf -o build/valhalla/nord-est-latest.osm.pbf

# Use upstream's scripted image; no dependency on a public routing demo or API key.
# It builds the tiles from the local .pbf in /custom_files.
docker run -d --name busnav-valhalla -p 127.0.0.1:8002:8002 \
  -v "$PWD/build/valhalla:/custom_files" \
  -e server_threads=2 -e build_elevation=False -e build_time_zones=False \
  -e build_admins=False "$IMAGE"
ready=false
for attempt in $(seq 1 150); do
  if curl -sf http://127.0.0.1:8002/status > /dev/null; then ready=true; break; fi
  if ! docker inspect -f '{{.State.Running}}' busnav-valhalla | grep -q true; then
    docker logs --tail 100 busnav-valhalla; exit 1
  fi
  echo "Valhalla: preparazione grafo OSM ($attempt/150)"
  sleep 10
done
if [ "$ready" != true ]; then docker logs --tail 150 busnav-valhalla; exit 1; fi
python3 scripts/check-road-graph.py --endpoint http://127.0.0.1:8002
python3 -m pip install osmium
pbf=$(find build/valhalla -maxdepth 2 -name 'nord-est-latest.osm.pbf' -print -quit)
test -n "$pbf"
python3 scripts/road_safety.py "$pbf" build/road-safety.json
python3 scripts/enrich_catalog.py --endpoint http://127.0.0.1:8002 --road-safety build/road-safety.json
# Speed limit coverage per GPX and per reliability tier (cartello / mappato / legale).
python3 scripts/speed_limit_report.py road-guidance reports/speed-limit-coverage
