#!/usr/bin/env python3
"""Bring road-guidance/coverage.json up to date with GPX added after the last full build.

Every file is first compared with its GPX (fingerprint of all the points), so an index
marked as current never covers instructions made for another path.
"""
import json
import pathlib

import enrich_road_guidance as road

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main():
    folder = ROOT / 'road-guidance'
    index = json.loads((folder / 'coverage.json').read_text())
    old = {r['id']: r for r in index['routes']}
    rows, added = [], []
    for route in road.load_catalog():
        row = old.get(route['id'])
        path = folder / f"{route['id']}.json"
        data = json.loads(path.read_text()) if path.exists() else None
        if data and data['fingerprint'] != road.fingerprint(route['points']):
            raise SystemExit(f"{route['id']}: la guida vocale non corrisponde al GPX")
        if not row or (row['status'] == 'unavailable') != (data is None):
            row = {'id': route['id'], 'name': route['name'], 'category': route['category'], 'line': route['line']}
            if data:
                row.update(status='validated' if data['coverage']['complete'] else 'partial', turns=len(data['turns']),
                           hasSpeedLimits=bool(data['speedLimits']), coverage=data['coverage'], solution=data['solution'])
            else:
                row.update(status='unavailable', reason='No valid trace')
            added.append(route['id'])
        rows.append(row)
    index['routes'] = rows
    index['gpxSHA256'] = road.catalog_digest()
    for status in ('validated', 'partial', 'unavailable'):
        index[status] = sum(r['status'] == status for r in rows)
    (folder / 'coverage.json').write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n')
    print(len(rows), 'GPX controllati, aggiunti:', added)


if __name__ == '__main__':
    main()
