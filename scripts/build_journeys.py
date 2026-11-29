#!/usr/bin/env python3
"""Trips run back to back become one journey on one GPX (turni.json, in place).

Two consecutive trips of a shift are one journey on the road when the same vehicle goes
on from where the first ends (A → B, then B → C with C not back towards A), at most
MAX_GAP_MIN minutes later, and one official GPX starts at A, passes B and ends at C
(e.g. "Padova - Noale - Treviso" for Padova → Noale + Noale → Treviso). The app then
navigates the whole journey on that GPX and changes trip at B: on its own when there is
no stop, with the usual terminus sheet (pause) when the shift has a stop there.

Each of the two trips gets
  journey = {"part": 0|1, "pause": minutes at B,
             "pick": [[trip A GPX, trip B GPX, journey GPX, metres along it where B is]]}
"pick" lists every combination of the GPX the two trips can resolve to (chosen,
market-day, alternatives): the app uses the journey only when the GPX the shift resolved
for both trips are in it, so a different choice keeps today's behaviour.
Trips that name the ACTV terminus are never merged (they turn there).
Writes reports/corse-unite.json with every journey.
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import enrich_road_guidance as road  # noqa: E402
from report_corse_concatenate import COVER, MAX_GAP_MIN, NEAR_END_M, ON_M, minutes, places  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent


def resolvable(leg):
    ids = [leg['route']] if leg.get('route') else []
    ids += [i for i in leg.get('options') or [] if i not in ids]
    ids += [m['route'] for m in leg.get('market') or [] if m.get('route') and m['route'] not in ids]
    return ids


def main(path=ROOT / 'turni.json'):
    turni = json.loads(path.read_text())
    catalog = {r['id']: r for r in json.loads((ROOT / 'official-routes.json').read_text())}
    dist = {}

    def dd(i):
        if i not in dist:
            dist[i] = road.cumulative(catalog[i]['points'])
        return dist[i]

    on_cache = {}

    def on(short, long):
        key = (short, long)
        if key not in on_cache:
            pts, lp, ld = catalog[short]['points'], catalog[long]['points'], dd(long)
            idx = list(range(0, len(pts), 3))
            hits = alongs = None
            res = [road.project(pts[i], lp, ld) for i in idx]
            hits = sum(1 for dev, _ in res if dev <= ON_M)
            on_cache[key] = (hits / len(res), res[0][1], res[-1][1])
        return on_cache[key]

    journey_cache = {}

    def journey(a, b):
        """Best GPX for trip GPX a followed by trip GPX b, and where b starts on it."""
        if (a, b) in journey_cache:
            return journey_cache[(a, b)]
        start, end = catalog[a]['points'][0], catalog[b]['points'][-1]
        best = None
        for cid, c in catalog.items():
            if road.distance(c['points'][0], start) > NEAR_END_M or road.distance(c['points'][-1], end) > NEAR_END_M:
                continue
            sa, _, a1 = on(a, cid)
            sb, b0, _ = on(b, cid)
            total = dd(cid)[-1]
            inner = [x for x in (a1, b0) if 0.03 * total < x < 0.97 * total]
            if sa < COVER or sb < COVER or not inner:
                continue
            split = min(inner, key=lambda x: abs(x - total / 2))
            score = (min(sa, sb), sa + sb, -total)
            if best is None or score > best[0]:
                best = (score, cid, round(split))
        journey_cache[(a, b)] = best and (best[1], best[2])
        return journey_cache[(a, b)]

    report = []
    for day, data in turni['days'].items():
        for code, shift in data['shifts'].items():
            legs = shift['legs']
            for leg in legs:
                leg.pop('journey', None)
            for i in range(len(legs) - 1):
                a, b = legs[i], legs[i + 1]
                if a.get('kind') != 'service' or b.get('kind') != 'service' or a.get('journey'):
                    continue
                if 'ACTV' in f"{a.get('desc')} {b.get('desc')}".upper():
                    continue
                ma, mb = minutes(a.get('arr')), minutes(b.get('dep'))
                if ma is None or mb is None or a.get('vehicle') != b.get('vehicle'):
                    continue
                gap = (mb - ma) % 1440
                if gap > MAX_GAP_MIN:
                    continue
                a0, a1 = places(a.get('desc'))
                b0, b1 = places(b.get('desc'))
                if not (a1 & b0) or (b1 & a0):
                    continue
                pick = []
                for ra in resolvable(a):
                    for rb in resolvable(b):
                        j = journey(ra, rb)
                        if j:
                            pick.append([ra, rb, j[0], j[1]])
                if not pick:
                    continue
                a['journey'] = {'part': 0, 'pause': gap, 'pick': pick}
                b['journey'] = {'part': 1, 'pause': gap, 'pick': pick}
                report.append({'day': day, 'shift': code, 'a': f"{a['dep']} {a.get('line')} {a.get('desc')}",
                               'b': f"{b['dep']} {b.get('line')} {b.get('desc')}", 'pause': gap,
                               'gpx': sorted({f"{p[2]} {catalog[p[2]]['name']}" for p in pick})})
    turni.setdefault('stats', {})['journeys'] = len(report)
    path.write_text(json.dumps(turni, ensure_ascii=False, separators=(',', ':')) + '\n')
    (ROOT / 'reports').mkdir(exist_ok=True)
    (ROOT / 'reports' / 'corse-unite.json').write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n')
    print(f'corse unite: {len(report)} coppie '
          f'(senza sosta {sum(1 for r in report if r["pause"] == 0)}, con sosta {sum(1 for r in report if r["pause"] > 0)})')


if __name__ == '__main__':
    main()
