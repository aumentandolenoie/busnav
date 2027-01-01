"""Notice "the shifts of the app are not those assigned": first thing on Oggi, always there,
also without network and with a shift open; taken away only by app-status.json."""
import importlib.util, json, pathlib, sys
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec); spec.loader.exec_module(sv)
server = sv.serve(); base = f'http://127.0.0.1:{server.server_address[1]}'
STATUS = json.loads((ROOT / 'app-status.json').read_text())
(ROOT / 'build').mkdir(exist_ok=True)
with sync_playwright() as p:
    b = getattr(p, next((a for a in sys.argv[1:] if not a.startswith('--')), 'chromium')).launch()
    for size in ((320, 568), (390, 844)):
        answer = [None]; page = b.new_context(viewport={'width': size[0], 'height': size[1]}).new_page()
        def route(r):
            u = r.request.url
            if 'app-status.json' in u: return r.abort() if answer[0] is None else r.fulfill(status=200, content_type='application/json', body=json.dumps(answer[0]))
            if u.startswith(base): return r.continue_()
            if 'leaflet' in u and u.endswith('.js'): return r.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB)
            return r.abort()
        page.route('**/*', route); errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(base + '/index.html'); page.wait_for_function('window.LineaUI&&Catalog.ready', timeout=30000)
        first = lambda: page.evaluate("uiHome.firstElementChild.className")
        assert first() == 'shifts-warning'; text = page.inner_text('.shifts-warning')
        assert 'non corrispondono a quelli assegnati' in text and 'solo corse singole' in text and 'Bacheca' in text and not page.query_selector('.shifts-warning button')
        box = page.query_selector('.shifts-warning').bounding_box(); assert box['y'] + box['height'] < size[1] * .6 and box['x'] >= 0 and box['x'] + box['width'] <= size[0], box
        page.evaluate("shiftDay.value=shiftDay.options[0].value;document.getElementById('shiftSearch').value='P063';searchShift().then(()=>LineaUI.refresh())"); page.wait_for_timeout(1500); assert first() == 'shifts-warning'
        page.screenshot(path=str(ROOT / f'build/avviso-turni-{size[0]}.png'))
        answer[0] = json.loads(json.dumps(STATUS)); page.evaluate('LineaStatus.check()'); page.wait_for_timeout(400); assert first() == 'shifts-warning'      # file as it is today
        for c in answer[0]['channels'].values(): c['shiftsWarning'] = False
        answer[0]['updatedAt'] = '2027-02-01T00:00:00Z'; page.evaluate('LineaStatus.check()'); page.wait_for_timeout(400); assert not page.query_selector('.shifts-warning')
        page.reload(); page.wait_for_function('window.LineaUI&&Catalog.ready', timeout=30000); assert not page.query_selector('.shifts-warning')
        # In the Beta only when the file asks for it.
        page.evaluate("localStorage.clear()"); answer[0] = None; page.route('**/app-build.json*', lambda r: r.fulfill(status=200, content_type='application/json', body='{}'))
        for c, on in (('ios-beta', False), ('android-beta', False), ('ios-preview', True), ('android-preview', True)):
            assert page.evaluate("async c=>{await LineaStatus.start({channel:c,builtAt:null,busy:()=>false});return !!LineaStatus.shiftsWarning()}", c) is on, c
        assert not errors, errors
    b.close(); print('ok')
server.shutdown()
