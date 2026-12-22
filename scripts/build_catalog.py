#!/usr/bin/env python3
"""catalog-index.json and catalog-geometry.json: the official GPX in the form the app reads.

official-routes.json (17 MB) stays the source, never changed. The app opens with the small
index (names, lines, indicators) and reads the lines from the geometry file, where every GPX
is an encoded polyline with 6 decimals: the same points, 4 times smaller. This script decodes
what it wrote and stops if a single point differs from official-routes.json.

  python3 scripts/build_catalog.py            write the two files
  python3 scripts/build_catalog.py --check    only check that they match the source
"""
import hashlib
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
KEEP = ('serviceStatus', 'lineAliases', 'detourOf', 'marketDay', 'marketPlace', 'sameGeometryAs')


def encode(points):
    out, prev = [], (0, 0)
    for p in points:
        cur = tuple(round(v * 1e6) for v in p)
        for now, old in zip(cur, prev):
            v = (now - old) << 1
            if now - old < 0:
                v = ~v
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1f)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        prev = cur
    return ''.join(out)


def decode(text):
    out, i, lat, lng = [], 0, 0, 0
    while i < len(text):
        pair = []
        for _ in range(2):
            shift = value = 0
            while True:
                b = ord(text[i]) - 63
                i += 1
                value |= (b & 0x1f) << shift
                shift += 5
                if b < 0x20:
                    break
            pair.append(~(value >> 1) if value & 1 else value >> 1)
        lat += pair[0]
        lng += pair[1]
        out.append([lat / 1e6, lng / 1e6])
    return out


def slim(ev):
    out = {k: ev[k] for k in KEEP if ev.get(k) not in (None, [], '')}
    if ev.get('indicatorRecords'):
        out['indicatorRecords'] = [{k: r[k] for k in ('code', 'display', 'fixed', 'outOfService') if r.get(k)}
                                   for r in ev['indicatorRecords']]
    # Market-day detours: the folder gives the day when the evidence does not.
    if 'marketDay' not in out:
        for path in ev.get('sourcePaths', []):
            m = re.search(r'deviazioni mercatali\s*/\s*\d+\s+([^/]+?)\s*/', path, re.I)
            if m:
                out['marketDay'] = m.group(1).strip()
                break
    return out


def build():
    raw = (ROOT / 'official-routes.json').read_bytes()
    extra = (ROOT / 'academy-supplemental-routes.json').read_bytes()
    evidence = json.loads((ROOT / 'academy-evidence.json').read_text())
    routes = json.loads(raw) + json.loads(extra)
    source = hashlib.sha256(raw + b'\0' + extra).hexdigest()
    index = {'version': 1, 'source': source, 'total': evidence['catalog']['total'], 'categories': evidence['catalog']['categories'],
             'routes': [{**{k: r[k] for k in ('id', 'category', 'line', 'variant', 'name', 'filename')}, 'n': len(r['points']),
                         '_evidence': slim(evidence['routes'].get(str(r['id']), {}))} for r in routes]}
    geometry = {'version': 1, 'source': source, 'precision': 6, 'lines': {str(r['id']): encode(r['points']) for r in routes}}
    for r in routes:
        assert decode(geometry['lines'][str(r['id'])]) == r['points'], ('GPX changed by the encoding', r['id'])
    assert len(routes) == index['total']
    return [(ROOT / n, json.dumps(d, ensure_ascii=False, separators=(',', ':')) + '\n')
            for n, d in (('catalog-index.json', index), ('catalog-geometry.json', geometry))]


def main():
    check = '--check' in sys.argv
    for path, text in build():
        if check:
            assert path.exists() and path.read_text() == text, f'{path.name} non aggiornato: python3 scripts/build_catalog.py'
        else:
            path.write_text(text)
        print(path.name, len(text.encode()), 'byte', '(verificato)' if check else '')


if __name__ == '__main__':
    main()
