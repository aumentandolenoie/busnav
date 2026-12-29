#!/usr/bin/env python3
"""Road guidance of the GPX added after the last full build, without touching the others.

  python3 scripts/missing_road_guidance.py --list                  ids without a valid file
  python3 scripts/missing_road_guidance.py --endpoint URL --road-safety build/road-safety.json
"""
import argparse
import json
import pathlib
from datetime import datetime, timezone

import enrich_road_guidance as road
import road_safety

ROOT = pathlib.Path(__file__).resolve().parent.parent


def missing():
    out = []
    for r in road.load_catalog():
        f = ROOT / 'road-guidance' / f"{r['id']}.json"
        if not f.exists() and any((ROOT / 'road-guidance').glob('[0-9]*.json')):
            out.append(r)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--endpoint')
    ap.add_argument('--road-safety', type=pathlib.Path)
    a = ap.parse_args()
    todo = missing()
    if a.list:
        print(' '.join(str(r['id']) for r in todo))
        return
    safety = road_safety.index_catalog(json.loads(a.road_safety.read_text())) if a.road_safety else None
    for r in todo:
        data, attempts = road.annotate_route(r, a.endpoint, safety)
        if not data:
            print('senza guida:', r['id'], r['name'], attempts)
            continue
        data = road.refine_roundabouts(r, data, a.endpoint)
        ranges = data['coverage']['ranges']   # same clean-up as enrich_catalog.py
        data['speedLimits'] = [[x, y, *rest] for x, y, *rest in data['speedLimits'] if any(lo <= x < y <= hi for lo, hi in ranges)]
        cameras = []
        for c in sorted(data['roadCameras'], key=lambda c: c['at']):
            if any(lo <= c['at'] <= hi for lo, hi in ranges) and not any(k['id'] == c['id'] and abs(k['at'] - c['at']) < 25 for k in cameras):
                cameras.append(c)
        data['roadCameras'] = cameras
        data['generatedAt'] = datetime.now(timezone.utc).isoformat()
        data['speedLimitPolicy'] = road_safety.SPEED_LIMIT_POLICY
        (ROOT / 'road-guidance' / f"{r['id']}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
        print('guida:', r['id'], r['name'], len(data['turns']), 'manovre', data['coverage']['percent'], '%', data['validation'])


if __name__ == '__main__':
    main()
