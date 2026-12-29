#!/usr/bin/env python3
"""vie.json: streets and places near the bus lines, for "Dove va?" (dovesiva.js), offline.

  python3 scripts/build_vie.py <regional .osm.pbf, e.g. geofabrik nord-est>

Streets: every named OSM road within ~1 km of a Busitalia stop or of an official GPX, with
its simplified line, one entry per street and comune. Places: hotels, hospitals, schools,
stations, offices, shops… with their address when OSM has it. Only numpy is needed.
"""
import json, math, multiprocessing as mp, pathlib, re, struct, sys, unicodedata, zipfile, zlib, csv, io
from collections import defaultdict
from datetime import date
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[1]
CELL = .01          # ~1 km: a road or place counts in the cells near a stop or a GPX
PBF = None
CELLS = None        # sorted array of the wanted cell codes
IDS = None

# kind: label shown to the driver. The first match wins.
KINDS = ['Hotel', 'Ospedale', 'Stazione ferroviaria', 'Autostazione', 'Scuola', 'Università', 'Municipio',
         'Ufficio pubblico', 'Centro commerciale', 'Supermercato', 'Museo o monumento', 'Teatro o cinema',
         'Impianto sportivo', 'Chiesa', 'Cimitero', 'Poste', 'Farmacia', 'Ambulatorio', 'Parco', 'Terme', 'Aeroporto', 'Campeggio', 'Negozio']


def kind_of(t):
    a, tour, shop, leis, rail = (t.get(k, '') for k in ('amenity', 'tourism', 'shop', 'leisure', 'railway'))
    if tour in ('hotel', 'motel', 'guest_house', 'hostel', 'apartment'): return 0
    if a == 'hospital': return 1
    if rail in ('station', 'halt') and t.get('station') not in ('subway', 'light_rail'): return 2
    if a == 'bus_station': return 3
    if a in ('school', 'kindergarten'): return 4
    if a in ('university', 'college'): return 5
    if a == 'townhall': return 6
    if a in ('courthouse', 'police', 'library', 'community_centre') or t.get('office') == 'government': return 7
    if shop in ('mall', 'department_store'): return 8
    if shop == 'supermarket': return 9
    if tour in ('museum', 'attraction', 'gallery', 'zoo', 'theme_park') or t.get('historic') in ('castle', 'monument', 'villa', 'monastery', 'manor'): return 10
    if a in ('theatre', 'cinema', 'arts_centre', 'conference_centre', 'exhibition_centre'): return 11
    if leis in ('stadium', 'sports_centre', 'water_park', 'ice_rink', 'swimming_pool'): return 12
    if a == 'place_of_worship': return 13
    if a == 'grave_yard' or t.get('landuse') == 'cemetery': return 14
    if a == 'post_office': return 15
    if a == 'pharmacy': return 16
    if a in ('clinic', 'doctors', 'nursing_home', 'social_facility') or t.get('healthcare') in ('clinic', 'centre', 'hospital', 'laboratory'): return 17
    if leis in ('park', 'garden', 'nature_reserve'): return 18
    if a == 'public_bath' or t.get('leisure') == 'spa': return 19
    if t.get('aeroway') in ('aerodrome', 'terminal'): return 20
    if tour in ('camp_site', 'caravan_site'): return 21
    if shop in ('furniture', 'doityourself', 'electronics', 'garden_centre', 'sports'): return 22
    return None


# ---- OSM PBF reader -------------------------------------------------------------
def rv(b, i):
    s = r = 0
    while 1:
        c = b[i]; i += 1; r |= (c & 127) << s; s += 7
        if c < 128: return r, i


def fields(b):
    i, n = 0, len(b)
    while i < n:
        k, i = rv(b, i); w = k & 7
        if w == 0: v, i = rv(b, i)
        elif w == 2: l, i = rv(b, i); v = b[i:i + l]; i += l
        elif w == 5: v = b[i:i + 4]; i += 4
        else: v = b[i:i + 8]; i += 8
        yield k >> 3, v


def packed(b, zigzag=True):
    a = np.frombuffer(b, np.uint8)
    if not len(a): return np.zeros(0, np.int64)
    end = np.flatnonzero(a < 128); st = np.r_[0, end[:-1] + 1]; pos = np.arange(len(a)) - np.repeat(st, end - st + 1)
    v = np.add.reduceat((a & 127).astype(np.uint64) << (7 * pos).astype(np.uint64), st)
    return ((v >> np.uint64(1)).astype(np.int64) ^ -(v & np.uint64(1)).astype(np.int64)) if zigzag else v.astype(np.int64)


def blobs(f):
    with open(f, 'rb') as h:
        while 1:
            x = h.read(4)
            if not x: return
            hd = dict(fields(h.read(struct.unpack('>I', x)[0]))); p = h.tell(); yield hd[1], p, hd[3]; h.seek(p + hd[3])


def groups(a):
    with open(PBF, 'rb') as h:
        h.seek(a[0]); d = dict(fields(h.read(a[1])))
    S, G, g, o1, o2 = [], [], 100, 0, 0
    for k, v in fields(zlib.decompress(d[3]) if 3 in d else d[1]):
        if k == 1: S = [x for _, x in fields(v)]
        elif k == 2: G.append(v)
        elif k == 17: g = v
        elif k == 19: o1 = v
        elif k == 20: o2 = v
    return S, G, g, o1, o2


def code(la, lo): return np.floor(la / CELL).astype(np.int64) * 100000 + np.floor(lo / CELL).astype(np.int64)
def wanted(c): return CELLS[np.minimum(np.searchsorted(CELLS, c), len(CELLS) - 1)] == c


def read_nodes(a):
    S, G, g, o1, o2 = groups(a); ids, la, lo, pois = [], [], [], []
    for x in G:
        for k, v in fields(x):
            if k != 2: continue
            d = dict(fields(v)); i = np.cumsum(packed(d[1]))
            y = (np.cumsum(packed(d[8])) * g + o1) * 1e-9; z = (np.cumsum(packed(d[9])) * g + o2) * 1e-9
            m = wanted(code(y, z)); ids.append(i[m]); la.append(y[m]); lo.append(z[m])
            kv = packed(d[10], False) if d.get(10) else np.zeros(0, np.int64)
            if not len(kv) or not m.any(): continue
            zero = np.flatnonzero(kv == 0)
            # pairs of a node end with a 0; keys never are 0, values neither
            start = np.r_[0, zero[:-1] + 1]
            for n in np.flatnonzero(m & (zero - start > 3 if len(zero) == len(m) else False)):
                p = kv[start[n]:zero[n]]; t = {S[p[q]].decode(): S[p[q + 1]].decode() for q in range(0, len(p), 2)}
                if 'name' in t and kind_of(t) is not None: pois.append((t, float(y[n]), float(z[n])))
    cat = lambda q, ty: np.concatenate(q) if q else np.zeros(0, ty)
    return cat(ids, np.int64), cat(la, float), cat(lo, float), pois


def read_ways(a):
    S, G, *_ = groups(a); out = []
    name = S.index(b'name') if b'name' in S else -1
    if name < 0: return out
    for x in G:
        for k, v in fields(x):
            if k != 3: continue
            d = dict(fields(v))
            if 2 not in d or 8 not in d: continue
            ks = packed(d[2], False)
            if name not in ks: continue
            t = {S[p].decode(): S[q].decode() for p, q in zip(ks, packed(d[3], False))}
            road = t.get('highway') in ROADS
            if not road and kind_of(t) is None: continue
            r = np.cumsum(packed(d[8]))
            if (IDS[np.minimum(np.searchsorted(IDS, r), len(IDS) - 1)] == r).any(): out.append((t, road, r))
    return out


def read_relations(a):
    """Buildings with a courtyard and the like (multipolygons): tags and member ways."""
    S, G, *_ = groups(a); out = []
    name = S.index(b'name') if b'name' in S else -1
    if name < 0: return out
    for x in G:
        for k, v in fields(x):
            if k != 4: continue
            d = dict(fields(v))
            if 2 not in d or 9 not in d or name not in packed(d[2], False): continue
            t = {S[p].decode(): S[q].decode() for p, q in zip(packed(d[2], False), packed(d[3], False))}
            if kind_of(t) is None: continue
            out.append((t, [int(i) for i, ty in zip(np.cumsum(packed(d[9])), packed(d[10], False)) if ty == 1]))
    return out


def way_points(a):
    """First node of the ways that belong to a relation."""
    _, G, *_ = groups(a); out = []
    for x in G:
        for k, v in fields(x):
            if k != 3: continue
            d = dict(fields(v))
            if d[1] in MEMBERS and 8 in d: out.append((d[1], np.cumsum(packed(d[8]))))
    return out


MEMBERS = frozenset()
ROADS = {'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'pedestrian',
         'service', 'road', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'footway', 'track', 'cycleway', 'busway', 'steps'}


# ---- geometry ---------------------------------------------------------------------
KX = 111320 * math.cos(math.radians(45.4)); KY = 111195


def simplify(p, tol=7):
    if len(p) < 3: return p
    a, b = p[0], p[-1]; dx, dy = (b[1] - a[1]) * KX, (b[0] - a[0]) * KY; L = math.hypot(dx, dy); best = 0; at = 0
    for i in range(1, len(p) - 1):
        ex, ey = (p[i][1] - a[1]) * KX, (p[i][0] - a[0]) * KY
        h = abs(ex * dy - ey * dx) / L if L > .1 else math.hypot(ex, ey)
        if h > best: best, at = h, i
    if best <= tol: return [a, b]
    return simplify(p[:at + 1], tol)[:-1] + simplify(p[at:], tol)


def encode(p):
    """Google polyline format, 5 decimals."""
    o = []; y = x = 0
    for la, lo in p:
        for v, q in ((round(la * 1e5), y), (round(lo * 1e5), x)):
            n = v - q; n = ~(n << 1) if n < 0 else n << 1
            while n >= 32: o.append(chr((32 | n & 31) + 63)); n >>= 5
            o.append(chr(n + 63))
        y, x = round(la * 1e5), round(lo * 1e5)
    return ''.join(o)


def join(ways):
    """Ways of one street joined end to end, so that fewer pieces are stored."""
    ends = defaultdict(list); left = {i: list(w) for i, w in enumerate(ways)}
    for i, w in left.items(): ends[w[0]].append(i); ends[w[-1]].append(i)
    out = []
    while left:
        i, w = left.popitem()
        for flip in (0, 1):
            while 1:
                c = [j for j in ends[w[-1]] if j in left]
                if len(c) != 1: break
                q = left.pop(c[0]); w += (q if q[0] == w[-1] else q[::-1])[1:]
            w.reverse()
        out.append(w)
    return out


def fold(s): return re.sub(r'[^a-z0-9]+', ' ', unicodedata.normalize('NFD', s).encode('ascii', 'ignore').decode().lower()).strip()


def comuni():
    data = json.loads((ROOT / 'comuni.json').read_text())['comuni']; grid = defaultdict(list)
    for n, c in enumerate(data):
        s, w, no, e = c['b']
        for i in range(int(s / CELL), int(no / CELL) + 1):
            for j in range(int(w / CELL), int(e / CELL) + 1): grid[i, j].append(n)

    def at(la, lo):
        for n in grid.get((int(la / CELL), int(lo / CELL)), ()):
            hit = False
            for r in data[n]['r']:
                j = len(r) - 1
                for i in range(len(r)):
                    (ay, ax), (by, bx) = r[i], r[j]
                    if (ay > la) != (by > la) and lo < (bx - ax) * (la - ay) / (by - ay) + ax: hit = not hit
                    j = i
            if hit: return n
        return -1
    return [c['n'] for c in data], at


def cells():
    want = set()
    def add(la, lo, r=1):
        i, j = math.floor(la / CELL), math.floor(lo / CELL)
        for a in range(-r, r + 1):
            for b in range(-r, r + 1): want.add((i + a) * 100000 + j + b)
    for r in json.loads((ROOT / 'official-routes.json').read_text()):
        for p in r['points']: add(p[0], p[1])
    z = zipfile.ZipFile(ROOT / 'tests/fixtures/busitalia-patterns-2026-11-08.zip')
    for s in csv.DictReader(io.TextIOWrapper(z.open('stops.txt'), 'utf-8-sig')): add(float(s['stop_lat']), float(s['stop_lon']))
    return np.array(sorted(want))


def main():
    global PBF, CELLS, IDS, MEMBERS
    PBF = sys.argv[1]; CELLS = cells()
    blocks = [(p, l) for t, p, l in blobs(PBF) if t == b'OSMData']; pool = mp.get_context('fork').Pool
    with pool(mp.cpu_count()) as P: got = P.map(read_nodes, blocks, 16)
    ids = np.concatenate([g[0] for g in got]); la = np.concatenate([g[1] for g in got]); lo = np.concatenate([g[2] for g in got])
    order = np.argsort(ids); IDS, la, lo = ids[order], la[order], lo[order]
    pois = [p for g in got for p in g[3]]; del got
    print(len(CELLS), 'celle,', len(IDS), 'nodi,', len(pois), 'luoghi (nodi)', flush=True)
    with pool(mp.cpu_count()) as P: ways = [w for g in P.imap_unordered(read_ways, blocks, 16) for w in g]
    with pool(mp.cpu_count()) as P: rel = [r for g in P.imap_unordered(read_relations, blocks, 16) for r in g]
    MEMBERS = frozenset(i for _, m in rel for i in m)
    with pool(mp.cpu_count()) as P: member = dict(w for g in P.imap_unordered(way_points, blocks, 16) for w in g)
    ways += [(t, False, np.concatenate([member[i] for i in m if i in member])) for t, m in rel if any(i in member for i in m)]
    names, comune = comuni(); streets = defaultdict(list)
    for t, road, r in ways:
        k = np.minimum(np.searchsorted(IDS, r), len(IDS) - 1); ok = IDS[k] == r
        p = [(float(la[i]), float(lo[i])) for i, y in zip(k, ok) if y]
        if not p: continue
        if road:
            if len(p) > 1:
                m = p[len(p) // 2]; c = comune(*m)
                # outside the known comuni: one entry per area, not one for the whole region
                streets[fold(t['name']), c, 0 if c >= 0 else (round(m[0] * 25), round(m[1] * 25))].append((t['name'], p))
        if kind_of(t) is not None and not road:
            pois.append((t, sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)))
    vie = []
    for (f, c, _), v in streets.items():
        if len(f) < 3: continue
        label = max({n for n, _ in v}, key=lambda n: sum(q[0] == n for q in v))
        vie.append([label[0].upper() + label[1:], c, ' '.join(encode(simplify(w)) for w in join([p for _, p in v]))])
    vie.sort(key=lambda v: (v[1], fold(v[0])))
    seen, luoghi = set(), []
    for t, y, x in pois:
        k = kind_of(t); f = fold(t['name'])
        if (f, round(y * 400), round(x * 400)) in seen or len(f) < 3: continue
        seen.add((f, round(y * 400), round(x * 400)))
        addr = ' '.join(q for q in (t.get('addr:street', ''), t.get('addr:housenumber', '')) if q)
        luoghi.append([t['name'], k, comune(y, x), round(y, 5), round(x, 5)] + ([addr] if addr else []))
    luoghi.sort(key=lambda p: (p[2], p[1], fold(p[0])))
    out = {'version': 1, 'updatedAt': date.today().isoformat(), 'source': '© OpenStreetMap contributors (ODbL)',
           'comuni': names, 'tipi': KINDS, 'vie': vie, 'luoghi': luoghi}
    (ROOT / 'vie.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(len(vie), 'vie,', len(luoghi), 'luoghi,', (ROOT / 'vie.json').stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
