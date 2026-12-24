#!/usr/bin/env python3
"""Temporary detours (deviazioni-src/<n>.json → deviazioni.json).

Each source file is one company communication: validity windows, the
communications it cancels/replaces (or extends) and, for every official GPX it
touches, the streets of the detour in order, each with an approximate point.

The official GPX is never modified. A detour GPX is:
  official GPX up to where the routed detour leaves it
  + Valhalla route forced through the named streets
  + official GPX from where the detour rejoins it.
The result is refused (job fails) unless the route really uses the named
streets in that order, keeps away from the closed stretch and makes no U-turn.
Road guidance comes from the same annotate_route() used for every official GPX.
"""
import argparse
import json
import math
import re
import pathlib
import sys
import unicodedata
import urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import enrich_road_guidance as road  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'deviazioni-src'
OUT = ROOT / 'deviazioni.json'
REPORTS = ROOT / 'reports' / 'deviazioni'
ON_BASE_M = 35.0          # a routed point this close to the official GPX is "still on it"
SEAM_M = 10.0              # hand over between official GPX and routed road this close
CLOSED_CLEARANCE_M = 80.0  # the detour must stay this far from the closed stretch
SNAP_RADIUS_M = 800.0      # an approximate street point must be this close to the street
BUS_KMH = 30.0


def norm(name):
    text = unicodedata.normalize('NFKD', str(name or '')).encode('ascii', 'ignore').decode().lower()
    return ' '.join(text.replace("'", ' ').replace('’', ' ').split())


def bearing(a, b):
    lat1, lat2 = math.radians(a[0]), math.radians(b[0])
    dl = math.radians(b[1] - a[1])
    x = math.sin(dl) * math.cos(lat2)
    y = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(dl)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def angle_diff(a, b):
    return abs((a - b + 180) % 360 - 180)


def load_sources():
    sources = []
    for path in sorted(SRC.glob('*.json'), key=lambda p: int(p.stem) if p.stem.isdigit() else 0):
        data = json.loads(path.read_text())
        if int(data['number']) != int(path.stem):
            raise SystemExit(f'{path.name}: number {data["number"]} differs from the file name')
        sources.append(data)
    return sources


def street_index(pbf, names):
    """Node polylines of highways named like the detour streets (OSM ids preserved)."""
    import osmium
    wanted = {norm(n) for n in names}
    found = {n: [] for n in wanted}

    class Ways(osmium.SimpleHandler):
        def way(self, w):
            if 'highway' not in w.tags:
                return
            labels = {norm(w.tags.get(k)) for k in ('name', 'alt_name', 'official_name', 'old_name') if w.tags.get(k)}
            oneway = w.tags.get('oneway')
            # one-way for cars but open to buses both ways (contraflow bus lane): two-way here
            if any(w.tags.get(k) == 'no' for k in ('oneway:bus', 'oneway:psv')) or w.tags.get('busway') == 'opposite_lane' \
                    or w.tags.get('busway:left') == 'opposite_lane' or w.tags.get('busway:right') == 'opposite_lane':
                oneway = 'no'
            sense = -1 if oneway == '-1' else 1 if oneway in ('yes', 'true', '1') or w.tags.get('junction') in ('roundabout', 'circular') \
                or (w.tags.get('highway') in ('motorway', 'motorway_link') and oneway != 'no') else 0
            for label in labels & wanted:
                try:
                    found[label].append({'points': [(n.lat, n.lon) for n in w.nodes], 'oneway': sense})
                except osmium.InvalidLocationError:
                    pass
    Ways().apply_file(str(pbf), locations=True)
    return found


def snap_via(via, ways, prev_point, next_point):
    """Closest node of the named street to the approximate point, on a carriageway
    that can be driven in the direction of travel (dual carriageways are two one-way
    ways: the wrong one would force a U-turn), and the street direction there."""
    # An explicit heading (degrees) forces the side of a roundabout to pass, e.g. to go
    # all around a narrow one as the communication says.
    travel = float(via['heading']) if via.get('heading') is not None else bearing(prev_point, next_point)
    # "street": null: an exact point with its direction (on a roundabout the ring often has
    # no name of its own, so the nearest node of the named street is on another carriageway).
    if via.get('street') is None:
        return {'lat': via['near'][0], 'lon': via['near'][1], 'type': 'through', 'street': None,
                'heading': round(travel), 'heading_tolerance': 30, 'radius': 3}
    best = None
    for way in ways.get(norm(via['street']), []):
        line = way['points']
        for i, p in enumerate(line):
            a, b = (line[i], line[i + 1]) if i + 1 < len(line) else (line[i - 1], line[i])
            along = bearing(a, b) if way['oneway'] >= 0 else bearing(b, a)
            if way['oneway']:
                if angle_diff(along, travel) > 90:
                    continue
                heading = along
            else:
                heading = along if angle_diff(along, travel) <= 90 else (along + 180) % 360
            d = road.distance(p, via['near'])
            if best is None or d < best[0]:
                best = (d, p, heading)
    if best is None or best[0] > SNAP_RADIUS_M:
        raise SystemExit(f"{via['street']}: nessuna strada percorribile con questo nome entro {SNAP_RADIUS_M:.0f} m da {via['near']}")
    _, p, heading = best
    return {'lat': p[0], 'lon': p[1], 'type': 'through', 'street': via['street'],
            'heading': round(heading), 'heading_tolerance': 45, 'radius': 10}


def valhalla_route(endpoint, locations, ignore_restrictions=False):
    body = {'locations': locations, 'costing': 'bus', 'roundabout_exits': True,
            # a turn the communication orders that OSM forbids (closed square: buses turn
            # where cars may not); one-way streets still hold
            # (and access limits: a stretch closed to traffic but open to buses during the event)
            **({'costing_options': {'bus': {'ignore_restrictions': True, 'ignore_access': True}}} if ignore_restrictions else {}),
            'directions_options': {'language': 'it-IT', 'units': 'kilometers'}}
    req = urllib.request.Request(endpoint.rstrip('/') + '/route', json.dumps(body).encode(),
                                 {'Content-Type': 'application/json'}, method='POST')
    with urllib.request.urlopen(req, timeout=60) as reply:
        trip = json.load(reply)['trip']
    shape, maneuvers = [], []
    for leg in trip['legs']:
        pts = [[round(lat, 6), round(lon, 6)] for lat, lon in road.decode_polyline(leg['shape'], 6)]
        offset = len(shape) - (1 if shape else 0)
        shape += pts[1:] if shape else pts
        for m in leg['maneuvers']:
            maneuvers.append({**m, 'begin_shape_index': m['begin_shape_index'] + offset})
    return shape, maneuvers


def route_with_fixed(endpoint, locations, ignore_restrictions=False):
    """Valhalla between the locations; a via {"fixed": [[lat, lng], ...]} is a stretch of road
    given point by point (OSM nodes), for a manoeuvre the router will not make on the OSM
    data (largo Europa: in from the roundabout of via Matteotti, out onto corso Garibaldi
    northbound, which buses do while piazza Garibaldi is closed)."""
    shape, maneuvers, group = [], [], []
    def run(locs):
        nonlocal shape
        part, man = valhalla_route(endpoint, locs, ignore_restrictions)
        offset = len(shape) - (1 if shape else 0)
        maneuvers.extend({**m, 'begin_shape_index': m['begin_shape_index'] + offset} for m in man)
        shape += part[1:] if shape else part
    for loc in locations:
        if 'fixed' not in loc:
            group.append(loc)
            continue
        f = [[round(x, 6), round(y, 6)] for x, y in loc['fixed']]
        arrive = {'lat': f[0][0], 'lon': f[0][1], 'type': 'break'}
        if loc.get('arriveHeading') is not None:
            arrive.update(heading=loc['arriveHeading'], heading_tolerance=40)
        run(group + [arrive])
        shape += f[1:]
        group = [{'lat': f[-1][0], 'lon': f[-1][1], 'type': 'break',
                  'heading': round(bearing(f[-2], f[-1])), 'heading_tolerance': 30}]
    run(group)
    return shape, maneuvers


def splice(base, routed, closed):
    """Official points before the detour + routed detour + official points after it."""
    before, after = base[:closed[0] + 1], base[closed[1]:]
    d_before, d_after = road.cumulative(before), road.cumulative(after)
    if road.project(routed[0], before, d_before)[0] > ON_BASE_M:
        raise SystemExit('Il percorso calcolato non parte sul GPX ufficiale')
    if road.project(routed[-1], after, d_after)[0] > ON_BASE_M:
        raise SystemExit('Il percorso calcolato non termina sul GPX ufficiale')
    k = 0
    while k + 1 < len(routed) and road.project(routed[k + 1], before, d_before)[0] <= ON_BASE_M:
        k += 1
    j = len(routed) - 1
    while j - 1 > k and road.project(routed[j - 1], after, d_after)[0] <= ON_BASE_M:
        j -= 1
    # The official GPX (GPS trace) and the road geometry differ by a few metres: hand over
    # where the routed road is still within SEAM_M of the official line, else the official
    # GPX runs on along the motorway while the ramp has already left it (corner cut).
    r_d = road.cumulative(routed)
    for back in range(k, -1, -1):
        if r_d[k] - r_d[back] > 400:
            break
        if road.project(routed[back], before, d_before)[0] <= SEAM_M:
            k = back
            break
    for ahead in range(j, len(routed)):
        if r_d[ahead] - r_d[j] > 400:
            break
        if road.project(routed[ahead], after, d_after)[0] <= SEAM_M:
            j = ahead
            break
    leave_at = road.project(routed[k], before, d_before)[1]
    rejoin_local = road.project(routed[j], after, d_after)[1]
    i_leave = max(i for i, d in enumerate(d_before) if d <= leave_at)
    i_rejoin = min(i for i, d in enumerate(d_after) if d >= rejoin_local)
    # routed[k] and routed[j] are the last road points shared with the official GPX:
    # leaving them out drew a straight line across the exit ramp.
    joined = before[:i_leave + 1] + routed[k:j + 1] + after[i_rejoin:]
    points = [joined[0]] + [q for prev, q in zip(joined, joined[1:]) if road.distance(prev, q) > 0.5]
    base_d = road.cumulative(base)
    return points, {'leaveAtM': round(leave_at), 'rejoinAtM': round(base_d[closed[1]] + rejoin_local),
                    'baseLengthM': round(base_d[-1]), 'routedFrom': k, 'routedTo': j}


def guidance_for(route, endpoint, safety):
    data, attempts = road.annotate_route(route, endpoint, safety)
    if not data:
        return None, attempts
    data = road.refine_roundabouts(route, data, endpoint)
    ranges = data['coverage']['ranges']
    data['speedLimits'] = [[a, b, *rest] for a, b, *rest in data['speedLimits'] if any(lo <= a < b <= hi for lo, hi in ranges)]
    cameras = []
    for camera in sorted(data['roadCameras'], key=lambda c: c['at']):
        if any(lo <= camera['at'] <= hi for lo, hi in ranges) and not any(
                c['id'] == camera['id'] and abs(c['at'] - camera['at']) < 25 for c in cameras):
            cameras.append(camera)
    data['roadCameras'] = cameras
    import road_safety
    data['speedLimitPolicy'] = road_safety.SPEED_LIMIT_POLICY
    data['generatedAt'] = datetime.now(timezone.utc).isoformat()
    return data, attempts


def stops_beside(candidates, path, max_m=30):
    """Stops within max_m of the path, on its right-hand side, in order along it."""
    k = math.cos(math.radians(path[0][0]))
    xy = lambda p: (p[1] * 111320 * k, p[0] * 110540)
    pts = [xy(p) for p in path]
    out = []
    for c in candidates:
        q = xy(c['near'])
        best = None
        along = 0.0
        for i in range(len(pts) - 1):
            (ax, ay), (bx, by) = pts[i], pts[i + 1]
            vx, vy = bx - ax, by - ay
            seg = math.hypot(vx, vy)
            if seg == 0:
                continue
            t = max(0.0, min(1.0, ((q[0] - ax) * vx + (q[1] - ay) * vy) / seg ** 2))
            d = math.hypot(ax + t * vx - q[0], ay + t * vy - q[1])
            if best is None or d < best[0]:
                best = (d, vx * (q[1] - ay) - vy * (q[0] - ax), along + t * seg)
            along += seg
        if best and best[0] <= max_m and best[1] < 0:
            out.append((best[2], best[0], {'name': c['name'], 'near': c['near']}))
    # Two stops of the two sides a few metres apart (positions in the data are approximate):
    # the one further to the right.
    kept = []
    for along, side, stop in sorted(out, key=lambda x: x[0]):
        if kept and along - kept[-1][0] < 40:
            if side > kept[-1][1]:
                kept[-1] = (along, side, stop)
            continue
        kept.append((along, side, stop))
    return [s for _, _, s in kept]


def build_trim(source, detour, base, endpoint, safety, report):
    """"trim": {"to": i} or {"from": i}: the trip ends (or starts) earlier on the official
    GPX, at its point i, because the terminus cannot be entered. No new road: the points
    are the official ones without the closed end."""
    pts = base['points']
    a, b = detour['trim'].get('from', 0), detour['trim'].get('to', len(pts) - 1)
    if not (0 <= a < b < len(pts)) or (a == 0) == (b == len(pts) - 1):
        raise SystemExit(f"{source['number']}/{base['id']}: trim non coerente")
    base_d, points = road.cumulative(pts), pts[a:b + 1]
    rid = int(source['number']) * 1000 + base['id']
    route = {'id': rid, 'category': base['category'], 'line': base['line'], 'variant': base['variant'],
             'name': base['name'] + ' Deviazione',
             'filename': base['filename'].rsplit('.', 1)[0] + ' Deviazione.gpx', 'points': points}
    guidance, _ = guidance_for(route, endpoint, safety)
    length = road.cumulative(points)[-1]
    row = {'id': rid, 'base': base['id'], 'name': base['name'], 'trim': detour['trim'],
           'baseLengthM': round(base_d[-1]), 'detourLengthM': round(length),
           'guidance': 'none' if not guidance else f"{guidance['coverage']['percent']}%",
           'turns': [[round(t['at']), t['text']] for t in (guidance or {}).get('turns', []) if t['at'] < 800 or t['at'] > length - 800]}
    report.append(row)
    print(json.dumps(row, ensure_ascii=False, indent=1), flush=True)
    # No "rejoinAtM": the bus does not go back to the official route (nothing to announce).
    return {**route, 'base': base['id'], 'communication': int(source['number']),
            'direction': detour['direction'], 'text': detour['text'],
            'leaveAtM': round(length) if a == 0 else 0, 'baseLengthM': round(base_d[-1]),
            'offsetM': round(length - base_d[-1]), 'guidance': guidance,
            **{k: detour[k] for k in ('suspendedStops', 'temporaryStops') if detour.get(k)}}


def project(q, pts):
    """(distance m, segment index) of the nearest place of the line to q."""
    k = math.cos(math.radians(q[0])) * 111320
    best = (float('inf'), 0)
    for i in range(len(pts) - 1):
        ax, ay = (pts[i][1] - q[1]) * k, (pts[i][0] - q[0]) * 110540
        vx, vy = (pts[i + 1][1] - pts[i][1]) * k, (pts[i + 1][0] - pts[i][0]) * 110540
        seg = vx * vx + vy * vy
        t = max(0.0, min(1.0, -(ax * vx + ay * vy) / seg)) if seg else 0.0
        best = min(best, (math.hypot(ax + t * vx, ay + t * vy), i))
    return best


def build_splice(source, detour, base, catalog, endpoint, safety, report):
    """"splice": {"route": id, "from": i, "to": j}: the detour is a stretch of another official
    GPX (a market-day one), taken as it is between its points i and j, both on this GPX.
    "splice": {"path": [[lat, lng]…]}: the same with a stretch drawn point by point, where
    there is no street to route on (the lanes of a bus station)."""
    sp, pts = detour['splice'], base['points']
    other = sp.get('path') or next(r for r in catalog if r['id'] == sp['route'])['points'][sp['from']:sp['to'] + 1]
    (da, a), (db, b) = project(other[0], pts), project(other[-1], pts)
    if da > 12 or db > 12 or a >= b:
        raise SystemExit(f"{source['number']}/{base['id']}: il tratto non si innesta ({da:.0f} m, {db:.0f} m, {a}-{b})")
    joined = pts[:a + 1] + other + pts[b + 1:]
    points = [p for i, p in enumerate(joined) if i == 0 or p != joined[i - 1]]
    base_d, dist = road.cumulative(pts), road.cumulative(points)
    rid = int(source['number']) * 1000 + base['id']
    route = {'id': rid, 'category': base['category'], 'line': base['line'], 'variant': base['variant'],
             'name': base['name'] + ' Deviazione',
             'filename': base['filename'].rsplit('.', 1)[0] + ' Deviazione.gpx', 'points': points}
    guidance, _ = guidance_for(route, endpoint, safety)
    leave = base_d[a]
    row = {'id': rid, 'base': base['id'], 'name': base['name'], 'splice': {k: v for k, v in sp.items() if k != 'path'}, 'joinM': [round(da), round(db)],
           'leaveAtM': round(leave), 'rejoinAtM': round(base_d[b + 1]), 'baseLengthM': round(base_d[-1]),
           'detourLengthM': round(dist[-1]),
           'guidance': 'none' if not guidance else f"{guidance['coverage']['percent']}%",
           'turns': [[round(t['at']), t['text']] for t in (guidance or {}).get('turns', [])
                     if leave - 400 <= t['at'] <= leave + base_d[b + 1] - base_d[a] + dist[-1] - base_d[-1] + 400]}
    report.append(row)
    print(json.dumps(row, ensure_ascii=False, indent=1), flush=True)
    return {**route, 'base': base['id'], 'communication': int(source['number']),
            'direction': detour['direction'], 'text': detour['text'],
            'leaveAtM': round(leave), 'rejoinAtM': round(base_d[b + 1]), 'baseLengthM': round(base_d[-1]),
            'offsetM': round(dist[-1] - base_d[-1]), 'guidance': guidance,
            **{k: detour[k] for k in ('suspendedStops', 'temporaryStops') if detour.get(k)}}


def build_detour(source, detour, catalog, endpoint, ways, safety, report):
    base = next(r for r in catalog if r['id'] == detour['base'])
    if detour.get('splice'):
        return build_splice(source, detour, base, catalog, endpoint, safety, report)
    if detour.get('trim'):
        return build_trim(source, detour, base, endpoint, safety, report)
    pts = base['points']
    a, b = detour['cut']['from'], detour['cut']['to']
    closed = detour['closed']
    if not (0 <= a < closed[0] < closed[1] < b < len(pts)):
        raise SystemExit(f"{source['number']}/{base['id']}: indici cut/closed non coerenti")
    start = {'lat': pts[a][0], 'lon': pts[a][1], 'type': 'break',
             'heading': round(bearing(pts[a], pts[min(a + 3, len(pts) - 1)])), 'heading_tolerance': 45}
    # The direction of the official GPX at the end too: next to a parallel carriageway (a bus
    # lane the other way) the end would otherwise be matched on the wrong one.
    end = {'lat': pts[b][0], 'lon': pts[b][1], 'type': 'break',
           'heading': round(bearing(pts[max(b - 3, 0)], pts[b])), 'heading_tolerance': 45}
    anchors = [pts[a]] + [v['near'] if 'fixed' not in v else v['fixed'][0] for v in detour['via']] + [pts[b]]
    vias = [v if 'fixed' in v else snap_via(v, ways, anchors[i], anchors[i + 2]) for i, v in enumerate(detour['via'])]
    routed, maneuvers = route_with_fixed(endpoint, [start, *vias, end], bool(detour.get('ignoreTurnRestrictions')))
    # Base cut [a, b] only: splice works on the official points around it.
    sub = pts[a:b + 1]
    points_sub, info = splice(sub, routed, [closed[0] - a, closed[1] - a])
    points = pts[:a] + points_sub + pts[b + 1:]
    base_d = road.cumulative(pts)
    info['leaveAtM'] += round(base_d[a]); info['rejoinAtM'] += round(base_d[a])
    info['baseLengthM'] = round(base_d[-1])
    # Checks: named streets in order, no U-turn, away from the closed stretch.
    streets = []
    for m in maneuvers:
        for name in m.get('street_names') or []:
            if not streets or streets[-1] != name:
                streets.append(name)
    order, pos = [], 0
    # "check": false: a point that only forces the path (another node of the same street,
    # e.g. the far side of a roundabout), not a new street to find in the list.
    for v in [v for v in detour['via'] if v.get('check', True) and 'fixed' not in v]:
        hit = next((i for i in range(pos, len(streets)) if norm(streets[i]) == norm(v['street'])), None)
        order.append({'street': v['street'], 'found': hit is not None})
        if hit is not None:
            pos = hit + 1
    # "uturnOk": streets where the router's U-turn is only how OSM draws a plain turn
    # (the entry of a square on the other carriageway): those are not counted.
    ok = [norm(x) for x in detour.get('uturnOk', [])]
    uturns = [m.get('instruction') for m in maneuvers if m.get('type') in (12, 13)
              and not any(x and x in norm(m.get('instruction') or '') for x in ok)]
    closed_pts = pts[closed[0]:closed[1] + 1]
    detour_pts = routed[info['routedFrom']:info['routedTo'] + 1]
    clearance = min(min(road.distance(p, q) for q in closed_pts) for p in detour_pts)
    # "Do every stop along the detour": of the stops given (both sides of the street), the
    # ones right beside the detour on the right-hand side (where the bus stops) are added.
    if detour.get('stopCandidates'):
        detour = {**detour, 'temporaryStops': stops_beside(detour['stopCandidates'], detour_pts)}
    rid = int(source['number']) * 1000 + base['id']
    row = {'id': rid, 'base': base['id'], 'name': base['name'], 'streets': streets, 'order': order,
           'uturns': uturns, 'closedClearanceM': round(clearance),
           'instructions': [m.get('instruction') for m in maneuvers], **info,
           'detourLengthM': round(road.cumulative(points)[-1])}
    report.append(row)
    print(json.dumps(row, ensure_ascii=False, indent=1), flush=True)
    problems = [f"strada non usata: {o['street']}" for o in order if not o['found']]
    # "avoidStreets": streets a wrong path would take (a loop to turn round, a way back)
    problems += [f'passa da {x}' for x in detour.get('avoidStreets', []) if any(norm(x) == norm(y) for y in streets)]
    if uturns:
        problems.append('inversione a U nel percorso calcolato')
    # A short closed stretch whose detour rejoins right at its end (a side street at the
    # junction) can set a smaller "clearanceM" of its own.
    need = float(detour.get('clearanceM', CLOSED_CLEARANCE_M))
    if clearance < need:
        problems.append(f'passa a {clearance:.0f} m dal tratto chiuso')
    if problems:
        raise SystemExit(f"{source['number']}/{base['id']}: " + '; '.join(problems))
    route = {'id': rid, 'category': base['category'], 'line': base['line'], 'variant': base['variant'],
             'name': base['name'] + ' Deviazione',
             'filename': base['filename'].rsplit('.', 1)[0] + ' Deviazione.gpx', 'points': points}
    guidance, attempts = guidance_for(route, endpoint, safety)
    if guidance:
        row['roundaboutsBySign'] = sign_roundabouts(guidance, points, routed, maneuvers)
    row['guidance'] = 'none' if not guidance else ('complete' if guidance['coverage']['complete'] else f"partial {guidance['coverage']['percent']}%")
    if guidance:
        row['turns'] = [[round(t['at']), t['text']] for t in guidance['turns'] if t['at'] >= info['leaveAtM'] - 300]
        print('Manovre:', json.dumps(row['turns'], ensure_ascii=False, indent=1), flush=True)
    else:
        print('Nessuna istruzione stradale valida:', attempts[-3:], flush=True)
    return {**route, 'base': base['id'], 'communication': int(source['number']),
            'direction': detour['direction'], 'text': detour['text'],
            'leaveAtM': info['leaveAtM'], 'rejoinAtM': info['rejoinAtM'], 'baseLengthM': info['baseLengthM'],
            # metres the detour adds (or saves): where later points of the official GPX are on it
            'offsetM': round(road.cumulative(points)[-1] - base_d[-1]),
            'guidance': guidance,
            # Stops of the communication: suspended (GTFS ids or names) and temporary ones.
            **{k: detour[k] for k in ('suspendedStops', 'temporaryStops') if detour.get(k)}}


def overlap(a, b):
    """Two communications in force at the same time (a window with no end runs on)."""
    far = datetime.max
    for x in a.get('windows', []):
        for y in b.get('windows', []):
            x0, y0 = datetime.fromisoformat(x['from']), datetime.fromisoformat(y['from'])
            x1 = datetime.fromisoformat(x['to']) if x.get('to') else far
            y1 = datetime.fromisoformat(y['to']) if y.get('to') else far
            if x0 < y1 and y0 < x1:
                return True
    return False


def combine(base, parts, endpoint, safety):
    """One official GPX with two (or more) detours of different communications in force
    together (Padova - Vicenza: concert in piazza Garibaldi and viale Margherita): the
    official points with every detoured stretch replaced, in order along the route."""
    pts = base['points']
    pieces, cursor, shift, out_parts = [], 0, 0, []
    for r in sorted(parts, key=lambda x: x['leaveAtM']):
        q = r['points']
        pre = 0
        while pre < min(len(q), len(pts)) and q[pre] == pts[pre]:
            pre += 1
        suf = 0
        while suf < min(len(q), len(pts)) - pre and q[-1 - suf] == pts[-1 - suf]:
            suf += 1
        start, end = pre, len(pts) - suf          # official points [start, end) replaced
        if start < cursor:
            return None                            # the detoured stretches overlap
        pieces += pts[cursor:start] + q[pre:len(q) - suf]
        cursor = end
        out_parts.append({'route': r['id'], 'communication': r['communication'], 'direction': r['direction'], 'text': r['text'],
                          'leaveAtM': r['leaveAtM'] + shift, 'rejoinAtM': r['rejoinAtM'] + r['offsetM'] + shift,
                          **{k: r[k] for k in ('suspendedStops', 'temporaryStops') if r.get(k)}})
        shift += r['offsetM']
    pieces += pts[cursor:]
    points = [pieces[0]] + [p for a, p in zip(pieces, pieces[1:]) if road.distance(a, p) > 0.5]
    first = parts[0]
    rid = 900_000_000 + base['id'] * 10 + len(parts)
    route = {'id': rid, 'category': first['category'], 'line': first['line'], 'variant': first['variant'],
             'name': base['name'] + ' Deviazioni', 'filename': base['filename'].rsplit('.', 1)[0] + ' Deviazioni.gpx',
             'points': points}
    guidance, attempts = guidance_for(route, endpoint, safety)
    print(f"Percorso con {len(parts)} deviazioni su {base['id']}: {round(road.cumulative(points)[-1])} m, istruzioni "
          + ('assenti' if not guidance else ('complete' if guidance['coverage']['complete'] else f"parziali {guidance['coverage']['percent']}%")), flush=True)
    merged = lambda key: [x for r in parts for x in (r.get(key) or [])]
    return {**route, 'base': base['id'], 'combined': True, 'parts': out_parts,
            'direction': ' · '.join(dict.fromkeys(r['direction'] for r in parts)),
            'text': ' — '.join(r['text'] for r in parts),
            'leaveAtM': out_parts[0]['leaveAtM'], 'rejoinAtM': out_parts[-1]['rejoinAtM'], 'baseLengthM': first['baseLengthM'],
            'offsetM': shift, 'guidance': guidance,
            **{k: merged(k) for k in ('suspendedStops', 'temporaryStops') if merged(k)}}


def sign_roundabouts(guidance, points, routed, maneuvers):
    """On the detour, roundabouts are announced by the signposted exit ("verso
    Forte Carpenedo", "per Via Triestina") instead of a count: communications name
    the signs, and exit counts can differ from how the company counts them."""
    dist = road.cumulative(points)
    changed = []
    for m in maneuvers:
        text = m.get('instruction') or ''
        match = re.search(r"prendi la \d+a uscita (verso|per) (.+?)\.?$", text)
        if m.get('type') != 26 or not match:
            continue
        deviation, at = road.project(routed[m['begin_shape_index']], points, dist)
        if deviation > 30:
            continue
        turn = min((t for t in guidance['turns'] if t['kind'] == 'roundabout'), key=lambda t: abs(t['at'] - at), default=None)
        if not turn or abs(turn['at'] - at) > 80:
            continue
        target = re.sub(r'\s*/\s*', ', ', match.group(2)).strip()
        new = (f"Alla rotonda, prendi l'uscita {match.group(1)} {target}")[:160]
        changed.append([round(turn['at']), turn['text'], new])
        turn['text'] = new
    return changed


def statuses(sources):
    by_number = {int(s['number']): s for s in sources}
    out = {}
    for s in sources:
        for old in s.get('replaces', []):
            if old not in by_number:
                raise SystemExit(f"{s['number']}: sostituisce la n.{old}, che non è in deviazioni-src")
            out[int(old)] = {'status': 'sostituita', 'replacedBy': int(s['number'])}
    return out


def preview(route, base, closed, path):
    """PNG with OpenStreetMap tiles: official GPX grey, closed stretch red, detour blue."""
    from PIL import Image, ImageDraw
    import io
    pts = route['points']
    lats = [p[0] for p in pts if p not in base] + [p[0] for p in closed]
    lons = [p[1] for p in pts if p not in base] + [p[1] for p in closed]
    pad = 0.006
    s, n, w, e = min(lats) - pad, max(lats) + pad, min(lons) - pad, max(lons) + pad
    z = 14

    def xy(lat, lon):
        x = (lon + 180) / 360 * 2 ** z * 256
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** z * 256
        return x, y
    x0, y0 = xy(n, w); x1, y1 = xy(s, e)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    img = Image.new('RGB', ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256), 'white')
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            req = urllib.request.Request(f'https://tile.openstreetmap.org/{z}/{tx}/{ty}.png',
                                         headers={'User-Agent': 'LineaPilot detour preview (github.com/aumentandolenoie/busnav)'})
            with urllib.request.urlopen(req, timeout=30) as r:
                img.paste(Image.open(io.BytesIO(r.read())).convert('RGB'), ((tx - tx0) * 256, (ty - ty0) * 256))
    draw = ImageDraw.Draw(img, 'RGBA')

    def line(points, color, width):
        coords = [(xy(*p)[0] - tx0 * 256, xy(*p)[1] - ty0 * 256) for p in points]
        draw.line(coords, fill=color, width=width, joint='curve')
    line(base, (90, 90, 90, 150), 5)
    line(closed, (220, 30, 30, 220), 7)
    line(pts, (25, 90, 230, 230), 5)
    ax, ay = xy(*pts[0]); draw.text((10, 10), route['name'] + '  (grigio: normale, rosso: chiuso, blu: deviazione)', fill='black')
    img = img.crop((int(x0 - tx0 * 256), int(y0 - ty0 * 256), int(x1 - tx0 * 256), int(y1 - ty0 * 256)))
    img.save(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--endpoint', required=True)
    parser.add_argument('--pbf', required=True)
    parser.add_argument('--road-safety', type=pathlib.Path)
    parser.add_argument('--no-preview', action='store_true')
    args = parser.parse_args()
    import road_safety
    safety = road_safety.index_catalog(json.loads(args.road_safety.read_text())) if args.road_safety else None
    sources = load_sources()
    catalog = road.load_catalog()
    names = {v['street'] for s in sources for d in s.get('detours', []) for v in d.get('via', []) if v.get('street')}
    ways = street_index(args.pbf, names)
    for name, lines in ways.items():
        print(f'Strada "{name}": {len(lines)} tratti OSM ({sum(1 for w in lines if w["oneway"])} a senso unico)', flush=True)
    status = statuses(sources)
    previous = json.loads(OUT.read_text()) if OUT.exists() else {}
    REPORTS.mkdir(parents=True, exist_ok=True)
    report, routes, communications, errors = [], [], [], []
    # Expired communications (all windows over, or replaced by one that is over) stay in
    # deviazioni-src as history but are not published: the app must not show them.
    now = datetime.now(ZoneInfo('Europe/Rome')).replace(tzinfo=None)
    # A window with "to": null has no end yet ("fino a nuovo avviso"): never expires by itself.
    last_end = {int(x['number']): None if any(w.get('to') is None for w in x.get('windows', []))
                else max((datetime.fromisoformat(w['to']) for w in x.get('windows', [])), default=None) for x in sources}

    def expired(number):
        st = status.get(number)
        if st and st.get('replacedBy') is not None:
            return expired(st['replacedBy'])
        end = last_end.get(number)
        return end is not None and end <= now

    for s in sources:
        number = int(s['number'])
        if expired(number):
            print(f'Com. n.{number}: scaduta, non pubblicata', flush=True)
            continue
        st = status.get(number, {'status': 'valida'})
        detours = []
        if st['status'] == 'valida':
            for d in s.get('detours', []):
                # One detour that cannot be built stops the publication, but every other one
                # is still built and checked, so one run lists all the problems.
                try:
                    route = build_detour(s, d, catalog, args.endpoint, ways, safety, report)
                except SystemExit as error:
                    errors.append(str(error)); print('ERRORE', error, flush=True)
                    continue
                except Exception as error:
                    errors.append(f"{number}/{d['base']}: {error}"); print('ERRORE', number, d['base'], error, flush=True)
                    continue
                routes.append(route)
                detours.append({'route': route['id'], 'base': d['base'], 'direction': d['direction']})
                if not args.no_preview:
                    base = next(r for r in catalog if r['id'] == d['base'])['points']
                    try:
                        t = d.get('trim')
                        shut = [t.get('to', 0), t.get('from', len(base) - 1)] if t else d.get('closed', [0, 0])
                        preview(route, base, base[shut[0]:shut[1] + 1], REPORTS / f"{route['id']}.png")
                    except Exception as error:  # the map picture is only a check aid
                        print('Anteprima non creata:', error, flush=True)
        communications.append({k: s[k] for k in ('number', 'label', 'date', 'title', 'lines', 'summary', 'windowsText', 'windows',
                                                  'replaces', 'relation', 'windowsNote', 'extends', 'oldAppsOnly') if k in s}
                              | st | {'detours': detours})
    # Detours of different communications on the same official GPX, in force together:
    # one more GPX with all of them, so the driver can keep each one or not.
    by_number = {int(x['number']): x for x in sources}
    by_base = {}
    for r in routes:
        by_base.setdefault(r['base'], {}).setdefault(r['communication'], r)
    for base_id, per_comm in sorted(by_base.items()):
        singles = sorted(per_comm.values(), key=lambda r: r['leaveAtM'])
        if len(singles) < 2:
            continue
        if not all(overlap(by_number[a['communication']], by_number[b['communication']])
                   for i, a in enumerate(singles) for b in singles[i + 1:]):
            continue
        base = next(r for r in catalog if r['id'] == base_id)
        both = combine(base, singles, args.endpoint, safety)
        if both:
            routes.append(both)
        else:
            print(f'GPX {base_id}: deviazioni sovrapposte, nessun percorso combinato', flush=True)
    data = {'version': 1, 'updatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
            'communications': communications, 'routes': routes}
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n')
    (REPORTS / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n')
    print(f'deviazioni.json: {len(communications)} comunicazioni, {len(routes)} GPX di deviazione '
          f'(prima: {len(previous.get("routes", []))})', flush=True)
    if errors:
        print(f'{len(errors)} deviazioni non costruite:', *errors, sep='\n', flush=True)
        sys.exit(1)


if __name__ == '__main__':
    main()
