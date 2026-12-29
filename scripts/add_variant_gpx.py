#!/usr/bin/env python3
"""Add a missing variant of a line, made of stretches of official GPX.

Not a detour: the variant is in the timetable, only its GPX was missing from the company
folder. It gets the next free id, its own indicator code and no "(deviazione)" switch.
The official GPX are not changed. Running it again does nothing.

  python3 scripts/add_variant_gpx.py
"""
import json
import subprocess
import sys

from add_detour_gpx import ROOT, write_catalog

# TL via Mandria (timetable "Padova - Torreglia - Luvigliano (via Mandria)" and back):
# the T via Mandria between Padova and Abano, the TL between Abano and Luvigliano. The two
# GPX share the point where they join (Abano, first/last point given here).
VARIANTS = [
    {'code': 'TLC', 'name': 'TL | Padova - Torreglia - Luvignano via Mandria', 'like': 741,
     'parts': [(737, None, (45.36217, 11.79026)), (741, (45.36217, 11.79026), None)]},
    {'code': 'TLD', 'name': 'TL | Luvignano - Torreglia - Padova via Mandria', 'like': 740,
     'parts': [(740, None, (45.36201, 11.79035)), (739, (45.36201, 11.79035), None)]},
]


def main():
    catalog = json.loads((ROOT / 'official-routes.json').read_text())
    evidence = json.loads((ROOT / 'academy-evidence.json').read_text())
    for v in VARIANTS:
        if any(r['name'] == v['name'] for r in catalog):
            print('already in the catalog:', v['name'])
            continue
        points = []
        for rid, start, end in v['parts']:
            pts = catalog[rid]['points']
            at = lambda q: next(i for i, p in enumerate(pts) if abs(p[0] - q[0]) < 2e-6 and abs(p[1] - q[1]) < 2e-6)
            piece = pts[at(start) if start else 0:(at(end) if end else len(pts) - 1) + 1]
            points += piece[1:] if points and points[-1] == piece[0] else piece
        like, rid = catalog[v['like']], len(catalog)
        filename = f"[{v['code']}] " + v['name'].replace(' | ', ' _ ')
        catalog.append({'id': rid, 'category': like['category'], 'line': like['line'], 'variant': v['code'],
                        'name': v['name'], 'filename': filename, 'points': points})
        base = evidence['routes'][str(v['like'])]
        evidence['routes'][str(rid)] = {
            'sourcePaths': ['GPX aggiunti/' + filename + '.gpx'],
            'indicatorRecords': [x for x in evidence['indicators'] if x['code'] == v['code'] and x['kind'] == 'colli'],
            'serviceStatus': base['serviceStatus'], 'lineAliases': base['lineAliases'], 'shiftMatches': [],
            'composedOf': [p[0] for p in v['parts']]}
        cat = evidence['catalog']
        cat['original'] = cat['total'] = len(catalog)
        cat['categories'][like['category']] += 1
        gpx = ''.join(f'<trkpt lat="{p[0]}" lon="{p[1]}"/>\n' for p in points)
        (ROOT / 'gpx-aggiunti' / (v['name'].replace(' | ', '_').replace(' - ', '_').replace(' ', '_') + '.gpx')).write_text(
            f'<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="LineaPilot" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>{v["name"]}</name><trkseg>\n{gpx}</trkseg></trk></gpx>\n')
        print(f"added {rid}: {v['name']} ({len(points)} points)")
    evidence['originalCatalogSHA256'] = write_catalog(catalog)
    (ROOT / 'academy-evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, separators=(',', ':')) + '\n')
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'build_catalog.py')], check=True)
    # The shift trips "TL … (via Mandria)" had the TL via Tencarola: the timetable has their stops in Mandria.
    ids = {r['variant']: r['id'] for r in catalog if r['variant'] in ('TLC', 'TLD')}
    swap = {741: ids['TLC'], 740: ids['TLD']}
    path = ROOT / 'turni.json'; data = json.loads(path.read_text()); n = 0
    for day in data['days'].values():
        for shift in day['shifts'].values():
            for leg in shift['legs']:
                if leg['line'] == 'TL' and 'via mandria' in leg['desc'].lower() and leg.get('route') in swap:
                    leg['route'] = swap[leg['route']]; leg['routeFrom'] = 'gtfs'; n += 1
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
    print('shift trips corrected:', n)


if __name__ == '__main__':
    main()
