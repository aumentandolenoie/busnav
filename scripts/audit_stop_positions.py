#!/usr/bin/env python3
"""How precisely the Busitalia GTFS stops sit along the official GPX.

Reference: the bus stops mapped in OpenStreetMap (highway=bus_stop /
public_transport=platform), matched to each GTFS stop by name within 250 m.
For every stop of the stop sequences associated with the official GPX
(reports/stop-coverage.json) the GTFS position and the OSM position are both
projected on the GPX: the difference is how far ahead (+) or behind (-) the app
places the stop.

A correction is written to stop-fixes.json only when it is reliable:
  * the OSM stop has the same name (or the same stop code in ref),
  * the OSM stop is on the right of the bus (Italy drives on the right),
  * the OSM stop is on the GPX (<= 20 m) on every route using the stop,
  * the shift is 20-120 m and in the same direction on every route, and the stop stays
    between the previous and the next stop of every sequence,
  * no GTFS stop with another name stands within 25 m of the OSM stop,
  * no other GTFS stop claims the same OSM stop.

  python3 scripts/audit_stop_positions.py osm-stops.geojson [live-feed.json]
"""
import json
import math
import pathlib
import re
import sys
import unicodedata
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
R = 6371000.0
GENERIC = {'via', 'v', 'viale', 'vle', 'piazza', 'p', 'pza', 'p.za', 'fermata', 'bus', 'r', 'della', 'del', 'di', 'da',
           'de', 'dei', 'delle', 'la', 'il', 'lo', 'le', 'e', 'a', 'al', 'alla', 'bv', 'incrocio', 'inc'}


def words(text):
    t = unicodedata.normalize('NFD', str(text or '')).encode('ascii', 'ignore').decode().lower()
    return [w for w in re.split(r'[^a-z0-9]+', t) if w]


def keywords(name):
    ws = words(name)
    if ws and ws[-1] == 'r':        # Busitalia: " R" = stop of the return direction
        ws = ws[:-1]
    return [w for w in ws if w not in GENERIC and len(w) >= 2]


def similarity(a, b):
    a, b = keywords(a), keywords(b)
    if not a or not b:
        return 0.0
    def hit(x, ys):
        return any(x == y or (len(x) >= 3 and len(y) >= 3 and (x.startswith(y) or y.startswith(x))) for y in ys)
    common = sum(1 for x in a if hit(x, b))
    return common / min(len(a), len(b)) * (0.6 + 0.4 * common / max(len(a), len(b)))


def metres(a, b):
    lat = math.radians((a[0] + b[0]) / 2)
    return math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * math.cos(lat))


class Line:
    def __init__(self, pts):
        self.pts = pts
        self.cum = [0.0]
        for i in range(1, len(pts)):
            self.cum.append(self.cum[-1] + metres(pts[i - 1], pts[i]))

    def projections(self, p, max_d):
        out = []
        for i in range(len(self.pts) - 1):
            a, b = self.pts[i], self.pts[i + 1]
            sc = 111320 * math.cos(math.radians(a[0]))
            x, y = (b[1] - a[1]) * sc, (b[0] - a[0]) * 111320
            px, py = (p[1] - a[1]) * sc, (p[0] - a[0]) * 111320
            ll = x * x + y * y
            t = max(0.0, min(1.0, (px * x + py * y) / ll)) if ll else 0.0
            d = math.hypot(px - x * t, py - y * t)
            if d <= max_d:
                # side of the road in the driving direction: > 0 right, < 0 left
                side = -(x * py - y * px)
                out.append((self.cum[i] + t * (self.cum[i + 1] - self.cum[i]), d, 1 if side > 0 else -1))
        return out

    def along_near(self, p, expect, max_d=30, window=300):
        """Projection of p on the line within max_d m, nearest to the expected position."""
        best = None
        for along, d, side in self.projections(p, max_d):
            if abs(along - expect) > window:
                continue
            # the closest point of the line (a road passed twice is told apart by the window)
            if best is None or d < best[1] - 0.5 or (abs(d - best[1]) <= 0.5 and abs(along - expect) < abs(best[0] - expect)):
                best = (along, d, side)
        return best


def load_osm(path):
    data = json.loads(pathlib.Path(path).read_text())
    out = []
    for f in data['features']:
        p = f.get('properties') or {}
        name = p.get('name') or p.get('official_name') or ''
        g = f['geometry']
        if g['type'] == 'Point':
            lng, lat = g['coordinates']
        else:   # platform drawn as a way: its centre
            cs = g['coordinates'][0] if g['type'] == 'Polygon' else g['coordinates']
            if g['type'] == 'MultiPolygon':
                cs = g['coordinates'][0][0]
            lng = sum(c[0] for c in cs) / len(cs)
            lat = sum(c[1] for c in cs) / len(cs)
        refs = {str(p[k]).strip() for k in ('ref', 'ref:busitalia', 'gtfs:stop_id', 'gtfs:stop_code', 'local_ref') if p.get(k)}
        out.append({'id': f.get('id') or p.get('@id'), 'name': name, 'lat': lat, 'lng': lng, 'refs': refs})
    return out


def grid(items):
    g = defaultdict(list)
    for it in items:
        g[(int(it['lat'] * 200), int(it['lng'] * 200))].append(it)
    return g


def nearby(g, lat, lng, radius):
    ci, cj = int(lat * 200), int(lng * 200)
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            for it in g.get((ci + di, cj + dj), []):
                d = metres((lat, lng), (it['lat'], it['lng']))
                if d <= radius:
                    yield it, d


def main():
    osm = load_osm(sys.argv[1])
    print('OSM bus stops', len(osm))
    cov = json.loads((ROOT / 'reports' / 'stop-coverage.json').read_text())
    stops = cov['stops']
    codes = {}
    if len(sys.argv) > 2 and pathlib.Path(sys.argv[2]).exists():
        live = json.loads(pathlib.Path(sys.argv[2]).read_text())
        for s in live['stops']:
            if s['stop_id'] in stops:
                stops[s['stop_id']]['lat'], stops[s['stop_id']]['lng'] = float(s['stop_lat']), float(s['stop_lon'])
            codes[s['stop_id']] = s.get('stop_code') or ''
    routes = {i: r for i, r in enumerate(json.loads((ROOT / 'official-routes.json').read_text()))}
    g = grid(osm)
    gs = grid([{'id': k, 'lat': v['lat'], 'lng': v['lng']} for k, v in stops.items()])

    def gstops_near(lat, lng):
        for it, _ in nearby(gs, lat, lng, 40):
            yield it['id'], stops[it['id']]

    # 1. Name match of each GTFS stop used on the GPX.
    used = defaultdict(list)    # stop_id -> [(route id, offset)]
    for r in cov['routes']:
        props = [p for p in r.get('proposals', []) if not p.get('reviewRequired')] or r.get('proposals', [])[:1]
        for p in props[:3]:
            offs = p['offsetsM']
            for k, (sid, off) in enumerate(zip(p['stopIds'], offs)):
                used[sid].append((r['id'], off, offs[k - 1] if k else None, offs[k + 1] if k + 1 < len(offs) else None))
    match = {}
    for sid in used:
        s = stops.get(sid)
        if not s:
            continue
        cands = []
        for it, d in nearby(g, s['lat'], s['lng'], 250):
            ref = codes.get(sid) and codes[sid] in it['refs']
            sim = 1.0 if ref else similarity(s['name'], it['name'])
            if sim >= 0.85:
                cands.append({'osm': it, 'd': d, 'sim': sim, 'ref': bool(ref)})
        nearest_any = min((d for _, d in nearby(g, s['lat'], s['lng'], 60)), default=None)
        match[sid] = {'cands': sorted(cands, key=lambda c: (-c['sim'], c['d'])), 'nearestAny': nearest_any}

    # 2. Position along each GPX: GTFS vs OSM.
    lines = {}
    rows = []
    per_stop = defaultdict(list)
    for sid, uses in used.items():
        m = match.get(sid)
        if not m or not m['cands']:
            continue
        for rid, off, prev_off, next_off in uses:
            route = routes.get(rid)
            if not route:
                continue
            line = lines.get(rid) or lines.setdefault(rid, Line([tuple(p) for p in route['points']]))
            s = stops[sid]
            gt = line.along_near((s['lat'], s['lng']), off, max_d=160, window=60)
            if gt is None:
                continue
            alongs = []
            for c in m['cands']:
                hit = line.along_near((c['osm']['lat'], c['osm']['lng']), gt[0], max_d=30, window=250)
                if hit:
                    alongs.append((c, hit))
            if not alongs:
                continue
            # Same-name poles of the two directions: the one nearest along the road to the GTFS stop
            # Same-name poles of the two directions: the one on the right of the bus (Italy
            # drives on the right), nearest along the road to the GTFS stop.
            right = [a for a in alongs if a[1][2] > 0 and a[1][1] >= 2.5]
            best_c, (along, dist, side) = min(right or alongs, key=lambda x: (not x[0]['ref'], abs(x[1][0] - gt[0])))
            spread = max(a[1][0] for a in alongs) - min(a[1][0] for a in alongs)
            row = {'stop': sid, 'name': s['name'], 'route': rid, 'routeName': route['name'], 'deltaM': round(along - gt[0], 1),
                   'gtfsOffGpxM': round(gt[1], 1), 'osmOffGpxM': round(dist, 1), 'osm': best_c['osm']['id'],
                   'osmName': best_c['osm']['name'], 'sim': round(best_c['sim'], 2), 'ref': best_c['ref'],
                   'twinSpreadM': round(spread, 1), 'osmLat': best_c['osm']['lat'], 'osmLng': best_c['osm']['lng'],
                   'gtfsToOsmM': round(best_c['d'], 1), 'osmRightSide': bool(right),
                   # the stop stays between the previous and the next stop of the sequence
                   'keepsOrder': (prev_off is None or along >= prev_off + 15) and (next_off is None or along <= next_off - 15),
                   'rightSpreadM': round(max(a[1][0] for a in right) - min(a[1][0] for a in right), 1) if right else None}
            rows.append(row)
            per_stop[sid].append(row)

    # 3. Reliable corrections.
    fixes, claimed = {}, defaultdict(list)
    for sid, rs in per_stop.items():
        deltas = [r['deltaM'] for r in rs]
        if not all(20 <= abs(d) <= 120 for d in deltas):
            continue
        if not (all(d > 0 for d in deltas) or all(d < 0 for d in deltas)):
            continue
        if max(deltas) - min(deltas) > 25:
            continue
        if any(r['osmOffGpxM'] > 20 or not r['osmRightSide'] or r['rightSpreadM'] > 25 or not r['keepsOrder'] for r in rs):
            continue
        # another GTFS stop right at that OSM pole: the pole is probably that stop
        r0 = rs[0]
        if any(o != sid and keywords(st['name']) != keywords(r0['name'])
               and metres((r0['osmLat'], r0['osmLng']), (st['lat'], st['lng'])) < 25
               for o, st in gstops_near(r0['osmLat'], r0['osmLng'])):
            continue
        osm_ids = {r['osm'] for r in rs}
        if len(osm_ids) != 1:
            continue
        claimed[r0['osm']].append(sid)
        fixes[sid] = {'name': r0['name'], 'lat': round(r0['osmLat'], 6), 'lng': round(r0['osmLng'], 6),
                      'from': [stops[sid]['lat'], stops[sid]['lng']], 'shiftM': round(sum(deltas) / len(deltas)),
                      'routes': len(rs), 'osm': r0['osm'], 'osmName': r0['osmName'], 'byRef': r0['ref']}
    # Stops moved by a company communication (stop-fixes-src/comunicazioni.json) win over
    # OpenStreetMap: kept at every run.
    manual = ROOT / 'stop-fixes-src' / 'comunicazioni.json'
    manual = json.loads(manual.read_text()).get('stops', {}) if manual.exists() else {}
    for osm_id, sids in claimed.items():
        if len(sids) > 1:     # two GTFS stops on one OSM pole: not reliable
            for sid in sids:
                fixes.pop(sid, None)

    absd = sorted(abs(r['deltaM']) for r in rows)
    def pct(x):
        return round(100 * sum(1 for d in absd if d <= x) / len(absd), 1) if absd else 0
    stops_compared = len(per_stop)
    summary = {
        'gtfsStopsOnGpx': len(used), 'withOsmNameMatch': stops_compared,
        'stopRouteComparisons': len(rows),
        'medianAbsShiftM': absd[len(absd) // 2] if absd else None,
        'p90AbsShiftM': absd[int(len(absd) * .9)] if absd else None,
        'within10m%': pct(10), 'within20m%': pct(20), 'within30m%': pct(30), 'within50m%': pct(50),
        'over50m': sum(1 for d in absd if d > 50), 'reliableFixes': len(fixes),
    }
    print(json.dumps(summary, indent=1))
    worst = sorted(rows, key=lambda r: -abs(r['deltaM']))
    report = {'summary': summary, 'source': 'OpenStreetMap contributors (ODbL), bus stops; Busitalia GTFS',
              'worst': worst[:300], 'fixes': fixes}
    out = ROOT / 'reports'
    (out / 'stop-positions.json').write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n')
    (ROOT / 'stop-fixes.json').write_text(json.dumps(
        {'version': 1, 'source': 'OpenStreetMap contributors (ODbL), fermate autobus con lo stesso nome',
         'stops': dict(sorted({**{k: {'lat': v['lat'], 'lng': v['lng'], 'from': [round(v['from'][0], 6), round(v['from'][1], 6)],
                                      'shiftM': v['shiftM'], 'name': v['name']} for k, v in fixes.items()},
                               **{k: {'lat': v['lat'], 'lng': v['lng'], 'from': v['from'], 'shiftM': v['shiftM'], 'name': v['name'],
                                      'communication': v['communication']} for k, v in manual.items()}}.items()))},
        ensure_ascii=False, separators=(',', ':')) + '\n')
    lines_md = ['# Posizione delle fermate sul GPX (GTFS Busitalia vs OpenStreetMap)', '',
                f"Fermate GTFS sui GPX ufficiali: {summary['gtfsStopsOnGpx']}; con fermata OSM dello stesso nome: {stops_compared}.",
                f"Confronti fermata×GPX: {summary['stopRouteComparisons']}. Scarto lungo la strada: mediana {summary['medianAbsShiftM']} m, 90% entro {summary['p90AbsShiftM']} m.",
                f"Entro 10 m {summary['within10m%']}% · 20 m {summary['within20m%']}% · 30 m {summary['within30m%']}% · 50 m {summary['within50m%']}% · oltre 50 m: {summary['over50m']}.",
                f"Correzioni affidabili (stop-fixes.json): {summary['reliableFixes']}.", '',
                '| Fermata | GPX | Scarto (m, + = GTFS indietro) | Fermata OSM | Corretta |', '|---|---|---|---|---|']
    for r in worst[:60]:
        lines_md.append(f"| {r['name']} | {r['routeName']} | {r['deltaM']:+.0f} | {r['osmName']} | {'sì' if r['stop'] in fixes else 'no'} |")
    (out / 'stop-positions.md').write_text('\n'.join(lines_md) + '\n')


if __name__ == '__main__':
    main()
