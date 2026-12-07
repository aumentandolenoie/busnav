#!/usr/bin/env python3
"""comuni.json: simplified boundaries of the comuni crossed by the official GPX.

Used to group the stops of a trip by place (Padova, Albignasego, Monselice, Este, ...):
stop names in the Busitalia timetable do not always name the town ("Castello del
Catajo", "Santa Croce"), the position does. Source: OpenStreetMap administrative
boundaries (admin_level=8), simplified to about 40 m; a stop is assigned to the comune
whose boundary contains it.

  osmium tags-filter italy.osm.pbf r/boundary=administrative -o boundaries.osm.pbf
  osmium export boundaries.osm.pbf -f geojson -o boundaries.geojson
  python3 scripts/build_comuni.py boundaries.geojson [places.geojson]

With the OSM place nodes (city, town, village, hamlet, suburb, quarter, neighbourhood)
each comune also lists its localities near the GPX ("Tencarola" in Selvazzano Dentro),
so the stops can be shown by frazione as well:

  osmium tags-filter italy.osm.pbf n/place=city,town,village,hamlet,suburb,quarter,neighbourhood -o places.osm.pbf
  osmium export places.osm.pbf -f geojson -o places.geojson
"""
import json
import pathlib
import sys

from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = pathlib.Path(__file__).resolve().parent.parent
TOLERANCE = 0.0004   # degrees, about 40 m


def rings(geom):
    polys = [geom] if geom.geom_type == 'Polygon' else list(geom.geoms)
    out = []
    for poly in polys:
        for ring in [poly.exterior, *poly.interiors]:
            pts = [[round(y, 5), round(x, 5)] for x, y in ring.coords]
            if len(pts) >= 4:
                out.append(pts)
    return out


PLACE_KINDS = ('city', 'town', 'village', 'hamlet', 'suburb', 'quarter', 'neighbourhood')
PLACE_NEAR_GPX_M = 2500


def main(path, places_path=None):
    data = json.loads(pathlib.Path(path).read_text())
    comuni = []
    for f in data['features']:
        p = f.get('properties') or {}
        if str(p.get('admin_level')) != '8' or not p.get('name') or p.get('boundary') != 'administrative':
            continue
        g = shape(f['geometry'])
        if g.geom_type not in ('Polygon', 'MultiPolygon') or g.is_empty:
            continue
        comuni.append((p['name'], g))
    print('comuni OSM', len(comuni))
    tree = STRtree([g for _, g in comuni])
    used = set()
    for r in json.loads((ROOT / 'official-routes.json').read_text()):
        for lat, lng in r['points'][::8] + [r['points'][-1]]:
            pt = Point(lng, lat)
            for i in tree.query(pt):
                if comuni[i][1].contains(pt):
                    used.add(int(i))
                    break
    # Localities (OSM place nodes) inside each used comune, near the GPX.
    places = {}
    if places_path:
        gpx = []
        for r in json.loads((ROOT / 'official-routes.json').read_text()):
            gpx += [Point(lng, lat) for lat, lng in r['points'][::4]]
        gtree = STRtree(gpx)
        deg = PLACE_NEAR_GPX_M / 111000
        for f in json.loads(pathlib.Path(places_path).read_text())['features']:
            p = f.get('properties') or {}
            kind, pname = p.get('place'), p.get('name')
            if kind not in PLACE_KINDS or not pname or (f.get('geometry') or {}).get('type') != 'Point':
                continue
            x, y = f['geometry']['coordinates']
            pt = Point(x, y)
            if not len(gtree.query(pt.buffer(deg))):
                continue
            for i in tree.query(pt):
                if int(i) in used and comuni[i][1].contains(pt):
                    places.setdefault(int(i), []).append({'n': pname, 'k': kind, 'p': [round(y, 5), round(x, 5)]})
                    break
        print('localita OSM vicino ai GPX', sum(len(v) for v in places.values()))
    out = []
    for i in sorted(used, key=lambda i: comuni[i][0]):
        name, g = comuni[i]
        s = g.simplify(TOLERANCE, preserve_topology=True)
        w, so, e, n = s.bounds
        c = {'n': name, 'b': [round(so, 5), round(w, 5), round(n, 5), round(e, 5)], 'r': rings(s)}
        if places.get(i):
            c['l'] = sorted(places[i], key=lambda x: (x['k'], x['n']))
        out.append(c)
    doc = {'version': 2 if places else 1,
           'source': 'OpenStreetMap contributors (ODbL), confini comunali admin_level=8'
                     + (' e località (place)' if places else ''),
           'comuni': out}
    (ROOT / 'comuni.json').write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'comuni.json: {len(out)} comuni, {sum(len(x) for c in out for x in c["r"])} punti, '
          f'{(ROOT / "comuni.json").stat().st_size // 1024} KB')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
