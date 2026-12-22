#!/usr/bin/env python3
"""Add a GPX sent by the driver as the detour version of an official route.

  python3 scripts/add_detour_gpx.py gpx-aggiunti/19_Padova_Anguillara_Agna.gpx \
      --base 528 --name "Padova - Bagnoli - Anguillara - Agna" [--also 545]

The route is appended to official-routes.json (next free id, ids stay 0..N-1) as
"<variant> | <name> (deviazione)", same category, line and variant as the base route.
Its evidence copies the indicator of the base route (the bus display does not change)
and records detourOf: the base route and --also routes. The GPX is stored as read
(rounded to 1e-6°, consecutive duplicates removed), like the OneDrive import.
Shift trips that use one of those routes offer it in their GPX menu
(add_detour_alternatives), without choosing it automatically.
Running it again with the same GPX does nothing.
"""
import argparse
import hashlib
import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from import_mappe import points_of  # noqa: E402


def write_catalog(catalog):
    text = json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + '\n'
    (ROOT / 'official-routes.json').write_text(text)
    return hashlib.sha256((ROOT / 'official-routes.json').read_bytes()).hexdigest()


def add_detour_alternatives(turni_path=ROOT / 'turni.json'):
    """Shift trips on a base route get its detour GPX in alternatives (manual choice only)."""
    evidence = json.loads((ROOT / 'academy-evidence.json').read_text())
    detours = {}
    for rid, ev in evidence['routes'].items():
        for base in ev.get('detourOf') or []:
            detours.setdefault(base, []).append(int(rid))
    data = json.loads(pathlib.Path(turni_path).read_text())
    added = 0
    for day in data['days'].values():
        for shift in day['shifts'].values():
            for leg in shift['legs']:
                ids = [leg.get('route'), *(leg.get('options') or [])]
                alt = sorted({d for i in ids if isinstance(i, int) for d in detours.get(i, []) if d not in ids})
                if alt:
                    added += leg.get('alternatives') != alt
                    leg['alternatives'] = alt
                elif 'alternatives' in leg:
                    del leg['alternatives']
    pathlib.Path(turni_path).write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
    return added


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('gpx', type=pathlib.Path)
    ap.add_argument('--base', type=int, required=True, help='id of the official route it replaces')
    ap.add_argument('--name', required=True, help='places, e.g. "Padova - Bagnoli - Anguillara - Agna"')
    ap.add_argument('--also', type=int, nargs='*', default=[], help='other routes whose trips may use it')
    ap.add_argument('--label', default='deviazione', help='suffix in brackets, e.g. "nuovo percorso" for a permanent route change')
    args = ap.parse_args()
    catalog = json.loads((ROOT / 'official-routes.json').read_text())
    evidence = json.loads((ROOT / 'academy-evidence.json').read_text())
    base = catalog[args.base]
    assert base['id'] == args.base
    points = points_of(args.gpx.read_bytes())
    if any(r['points'] == points for r in catalog):
        print('already in the catalog:', args.gpx.name)
        return
    rid = len(catalog)
    prefix = f"{base['variant']} | " if base['variant'] else ''
    name = f"{prefix}{args.name} ({args.label})"
    filename = (f"{base['variant']} _ " if base['variant'] else '') + f"{args.name} ({args.label})"
    catalog.append({'id': rid, 'category': base['category'], 'line': base['line'], 'variant': base['variant'],
                    'name': name, 'filename': filename, 'points': points})
    base_ev = evidence['routes'].get(str(args.base), {})
    evidence['routes'][str(rid)] = {
        'sourcePaths': ['GPX aggiunti/' + args.gpx.name],
        'indicatorRecords': base_ev.get('indicatorRecords', []),
        'serviceStatus': base_ev.get('serviceStatus', 'passenger-or-unspecified'),
        'lineAliases': base_ev.get('lineAliases', []),
        'shiftMatches': [],
        'detourOf': [args.base, *args.also],
    }
    cat = evidence['catalog']
    cat['original'] = cat['total'] = len(catalog)
    cat['categories'][base['category']] = cat['categories'].get(base['category'], 0) + 1
    evidence['originalCatalogSHA256'] = write_catalog(catalog)
    (ROOT / 'academy-evidence.json').write_text(json.dumps(evidence, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'added {rid}: {name} ({len(points)} points)')
    subprocess.run([sys.executable, str(ROOT / 'scripts' / 'build_catalog.py')], check=True)   # the form the app reads
    print('shift trips with the new GPX in their menu:', add_detour_alternatives())


if __name__ == '__main__':
    main()
