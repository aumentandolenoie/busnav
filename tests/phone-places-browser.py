"""«Dove va?» in the apps: the maps of the phone add the places missing from the list
(Hotel Terme Milano, asked on the A for Abano on 31/12/2026). The answers of Apple Maps and of
the Android geocoder are simulated; the web asks nothing to the phone."""
import importlib.util, json, pathlib, sys
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec); spec.loader.exec_module(sv)
ZIP = (ROOT / 'tests/fixtures/busitalia-patterns-2026-11-08.zip').read_bytes()
NATIVE = {'apple': "window.__sent=[];window.webkit={messageHandlers:{lineaPilot:{postMessage:m=>__sent.push(JSON.parse(JSON.stringify(m)))}}};",
          'android': "window.__sent=[];window.LineaPilotAndroid={postMessage:m=>__sent.push(JSON.parse(m))};", 'web': "window.__sent=[];"}
MILANO = {'name': 'Milano', 'kind': 'Hotel', 'street': 'Viale delle Terme 169', 'town': 'Abano Terme', 'lat': 45.3533, 'lon': 11.7819}
PADOVA = {'name': 'Hotel Milano', 'street': 'Via Pilade Bronzetti 62', 'town': 'Padova', 'lat': 45.41207, 'lon': 11.86349}
FAR = {'name': 'Hotel Milano', 'street': 'Via Roma 1', 'town': 'Verona', 'lat': 45.44, 'lon': 10.99}
TOWN = {'name': 'Abano Terme', 'street': '', 'town': 'Abano Terme', 'lat': 45.3593, 'lon': 11.7888}
OTHER = {'name': 'Pasticceria Rossi', 'street': 'Via Roma 2', 'town': 'Abano Terme', 'lat': 45.354, 'lon': 11.785}
server = sv.serve(); base = f'http://127.0.0.1:{server.server_address[1]}'
with sync_playwright() as p:
    b = getattr(p, next((a for a in sys.argv[1:] if not a.startswith('--')), 'chromium')).launch()
    def boot(kind):
        page = b.new_context(viewport={'width': 390, 'height': 844}).new_page(); page.add_init_script(NATIVE[kind]); page.osm = [[]]
        page.add_init_script('navigator.geolocation.watchPosition=()=>7;navigator.geolocation.clearWatch=()=>{};navigator.geolocation.getCurrentPosition=()=>{}')
        def route(r):
            u = r.request.url
            if u.startswith(base): return r.continue_()
            if 'nominatim' in u: return r.abort() if page.osm[0] is None else r.fulfill(status=200, content_type='application/json', body=json.dumps(page.osm[0]))
            if 'gtfs.zip' in u: return r.fulfill(status=200, content_type='application/zip', body=ZIP)
            if 'leaflet' in u and u.endswith('.js'): return r.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB)
            return r.abort()
        page.route('**/*', route); page.errors = []; page.on('pageerror', lambda e: page.errors.append(str(e)))
        page.goto(base + '/index.html'); page.wait_for_function('window.LineaUI&&Catalog.ready', timeout=30000); page.evaluate("DataStore.get('comuni.json').then(d=>{LineaUI.comuni||LineaUI.setComuni(d)})")
        # The real GPX of Padova - Monteortone, 3 km after the start.
        page.evaluate("""async()=>{const r=(await(await fetch('official-routes.json')).json()).find(x=>x.id===712),pts=r.points.map(p=>({lat:p[0],lng:p[1]})),d=[0];
          for(let i=1;i<pts.length;i++)d.push(d[i-1]+DoveVa.metres([pts[i-1].lat,pts[i-1].lng],[pts[i].lat,pts[i].lng]));
          current={academy:{id:712,line:'A'},points:pts,dists:d,stops:[],offsets:[]};nativeActive=true}""")
        return page
    def ask(page, seq, act, q): page.evaluate("d=>lineaPilotNativeReceive('doveVa',d)", {'seq': seq, 'act': act, 'q': q, 'along': 3000, 'stop': 0, 'delay': 0})
    views = lambda page, seq: page.evaluate("s=>__sent.filter(m=>m.type==='doveVa'&&m.seq===s).map(m=>m.view)", seq)
    def wait(page, seq, n): page.wait_for_function("([s,n])=>__sent.filter(m=>m.type==='doveVa'&&m.seq===s).length>=n", arg=[seq, n], timeout=15000); return views(page, seq)[n - 1]
    def asked(page, n): page.wait_for_function("n=>__sent.filter(m=>m.type==='placeSearch').length>=n", arg=n, timeout=8000); return page.evaluate("__sent.filter(m=>m.type==='placeSearch').at(-1)")
    def answer(page, m, results, kind='apple'): page.evaluate("d=>lineaPilotNativeReceive('placeSearch',d)", {'id': m['id'], 'source': kind, 'results': results} if results is not None else {'id': m['id'], 'error': True})
    rows = lambda v: [x['t'] for x in v['blocks'] if x['k'] == 'row']

    for kind, name in (('apple', 'Da Apple Mappe'), ('android', 'Dalle mappe del telefono')):
        page = boot(kind)
        ask(page, 1, 'search', 'hotel milano'); first = wait(page, 1, 1); assert not any('Abano' in (x.get('s') or '') for x in first['blocks']) and not first.get('more')
        m = asked(page, 1); q = [a['q'] for a in m['asks']]; box = m['asks'][0]['box']
        assert q[0] == 'hotel milano' and 'hotel milano Abano Terme' in q and 2 <= len(q) <= 4 and box[0] < 45.35 < box[2] and box[1] < 11.78 < box[3], m
        answer(page, m, [FAR, PADOVA, OTHER, TOWN, MILANO, MILANO], kind); v = wait(page, 1, 2)
        assert v['more'] and rows(v)[:len(rows(first)) - 2] == rows(first)[:-2], (rows(first), rows(v))    # what was there does not move
        i = next(n for n, x in enumerate(v['blocks']) if x['k'] == 'sec' and x['t'] == name)
        assert v['blocks'][i + 1]['t'] == 'Hotel Milano' and v['blocks'][i + 1]['s'] == 'Viale delle Terme 169 · Abano Terme', v['blocks'][i:]
        assert [x['s'].split(' · ')[-1] for x in v['blocks'] if x.get('t') == 'Hotel Milano'] == ['Padova', 'Abano Terme'] and 'Abano Terme' not in rows(v) and 'Pasticceria Rossi' not in rows(v)
        # Chosen: an answer like any other place.
        ask(page, 2, v['blocks'][i + 1]['a'], 'hotel milano'); a = wait(page, 2, 1); assert a['title'] == 'Hotel Milano' and not a.get('search'), a
        # Typed on: only the last words are asked; an answer arrived late is dropped.
        n = page.evaluate("__sent.filter(m=>m.type==='placeSearch').length")
        ask(page, 3, 'search', 'hotel mil'); ask(page, 4, 'search', 'hotel milano ab'); wait(page, 4, 1); m = asked(page, n + 1); page.wait_for_timeout(700)
        assert page.evaluate("__sent.filter(m=>m.type==='placeSearch').length") == n + 1 and m['asks'][0]['q'] == 'hotel milano ab'
        ask(page, 5, 'search', 'via'); wait(page, 5, 1); answer(page, m, [MILANO], kind); page.wait_for_timeout(600); assert len(views(page, 4)) == 1 and len(views(page, 5)) == 1
        # Nothing from the phone: the list stays as it was.
        ask(page, 6, 'search', 'hotel milano'); wait(page, 6, 1); answer(page, asked(page, n + 2), None); page.wait_for_timeout(500); assert len(views(page, 6)) == 1
        # "Cerca in internet": phone and OpenStreetMap together; also with one of the two missing.
        for osm, own, want in (([{'name': 'Milano', 'lat': '45.41', 'lon': '11.87', 'display_name': 'Milano', 'address': {'road': 'Corso Milano', 'city': 'Padova'}}], [MILANO], ['Hotel Milano', 'Milano']), (None, [MILANO], ['Hotel Milano']), ([], None, [])):
            page.osm[0] = osm; n = page.evaluate("__sent.filter(m=>m.type==='placeSearch').length"); s = 10 + n
            ask(page, s, 'net', 'hotel milano'); answer(page, asked(page, n + 1), own, kind); v = wait(page, s, 1); assert rows(v)[:-1] == want, (rows(v), want)
        assert not page.errors, page.errors; page.close()

    page = boot('web')
    r = page.evaluate("async()=>{const v=await Passeggeri.respond('search','hotel milano');return v.blocks.filter(b=>b.a==='net').map(b=>b.s)}")
    assert r == ['OpenStreetMap, anche con il numero civico'] and not page.evaluate('__sent.length') and not page.errors, (r, page.errors)
    b.close(); print('ok')
server.shutdown()
