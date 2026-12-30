"""A shift trip starts only when its stops are there; without network the driver can still leave.
Also the colours of the stop time: green on time, red late, orange early."""
import importlib.util, pathlib, sys
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec); spec.loader.exec_module(sv)
JSZIP = next(pathlib.Path(c).read_text() for c in ['/opt/node-tools/node_modules/jszip/dist/jszip.min.js', '/opt/npm-tools/node_modules/jszip/dist/jszip.min.js', str(ROOT / 'node_modules/jszip/dist/jszip.min.js'), str(ROOT / 'vendor/jszip.js')] if pathlib.Path(c).exists())
ZIP = (ROOT / 'tests/fixtures/busitalia-patterns-2026-11-08.zip').read_bytes()
START = """async()=>{await loadTurni();await academyReady;const f=Turni.find(turniData,'weekdayns','P063');shiftShown={...f,date:todayISO(),legs:f.legs.map(l=>({...l}))};
  const i=shiftShown.legs.findIndex(l=>l.dep==='17:05'&&l.kind==='service');shiftRun={code:'P063',day:'weekdayns',date:shiftShown.date,index:i,end:Turni.endClock(shiftShown)};startShiftLeg(i);return i}"""
server = sv.serve(); base = f'http://127.0.0.1:{server.server_address[1]}'
with sync_playwright() as p:
    b = getattr(p, next((a for a in sys.argv[1:] if not a.startswith('--')), 'chromium')).launch()
    def boot():
        net = {'ok': False, 'held': []}
        page = b.new_context(viewport={'width': 390, 'height': 844}).new_page(); page.clock.install(time='2026-12-30T17:00:00')
        # GPS that is searching: without it the browser refuses and the navigation closes by itself.
        page.add_init_script('navigator.geolocation.watchPosition=()=>7;navigator.geolocation.clearWatch=()=>{};navigator.geolocation.getCurrentPosition=()=>{}')
        def route(r):
            u = r.request.url
            if u.startswith(base): return r.continue_()
            if 'gtfs.zip' in u: return net['held'].append(r) if net['ok'] == 'hold' else r.fulfill(status=200, content_type='application/zip', body=ZIP) if net['ok'] else r.abort()
            if 'jszip' in u: return r.fulfill(status=200, content_type='application/javascript', body=JSZIP)
            if 'leaflet' in u and u.endswith('.js'): return r.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB)
            return r.abort()
        page.route('**/*', route); page.errors = []; page.on('pageerror', lambda e: page.errors.append(str(e)))
        return page, net
    shown = "!shiftSheet.hidden&&shiftSheetState==='stops'"
    text = "shiftSheetBody.innerText"

    # Slow network: it waits, then starts by itself with the stops.
    page, net = boot(); net['ok'] = 'hold'; page.goto(base + '/index.html'); page.wait_for_function('window.LineaUI&&Catalog.ready', timeout=30000)
    page.evaluate(START); assert page.evaluate(shown) and 'Carico le fermate' in page.evaluate(text)
    assert not page.evaluate('navigationFullscreen') and 'Avvia senza fermate' not in page.evaluate(text)
    (ROOT / 'build').mkdir(exist_ok=True); page.screenshot(path=str(ROOT / 'build/shift-wait.png'))
    page.clock.run_for(12500); assert 'Avvia senza fermate' in page.evaluate(text)
    page.wait_for_timeout(300); assert net['held'], 'no download'; net['ok'] = True
    for r in net['held']: r.fulfill(status=200, content_type='application/zip', body=ZIP)
    for _ in range(60):
        page.clock.run_for(200); page.wait_for_timeout(100)
        if page.evaluate('navigationFullscreen'): break
    assert page.evaluate('navigationFullscreen') and page.evaluate('shiftSheet.hidden')
    assert page.evaluate('[current.academy.id,current.stops.length]') == [733, 41], page.evaluate('[current.academy.id,current.stops.length]')
    # Stops already there: no window.
    page.evaluate('stopNavigation()'); page.evaluate(START); assert page.evaluate("shiftSheet.hidden&&shiftSheetState!=='stops'&&current.stops.length") == 41
    page.wait_for_function('navigationFullscreen', timeout=10000)
    # Colours, day and night.
    rgb = "s=>{const e=document.querySelector('.drive-stop-time');e.dataset.state=s;return getComputedStyle(e).color}"
    page.evaluate("document.querySelectorAll('.drive-night').forEach(e=>e.classList.remove('drive-night'))")
    assert [page.evaluate(rgb, s) for s in ('ok', 'late', 'early')] == ['rgb(21, 128, 61)', 'rgb(200, 30, 30)', 'rgb(191, 80, 0)']
    page.evaluate("document.querySelector('.drive-stop-time').closest('.drive-bottom').parentElement.classList.add('drive-night')")
    assert [page.evaluate(rgb, s) for s in ('ok', 'late', 'early')] == ['rgb(74, 222, 128)', 'rgb(248, 113, 113)', 'rgb(251, 171, 60)']
    assert not page.errors, page.errors
    page.close()

    # No network: said, tried again, or left without stops by choice only. Closing cancels.
    page, net = boot(); page.goto(base + '/index.html'); page.wait_for_function("window.LineaUI&&Catalog.ready&&feedDot.dataset.state==='error'", timeout=30000)
    i = page.evaluate(START); page.wait_for_function("shiftSheetBody.innerText.includes('Riprova')", timeout=20000)
    assert not page.evaluate('navigationFullscreen')
    page.click('#shiftSheetClose'); net['ok'] = True; page.evaluate('initializeGTFS()'); page.wait_for_function('!!feed', timeout=30000)
    assert not page.evaluate('navigationFullscreen')
    page.evaluate('feed=null'); net['ok'] = False
    page.evaluate("new Promise((r,j)=>{const q=indexedDB.open('lineapilot-db');q.onsuccess=()=>{const t=q.result.transaction('feeds','readwrite');t.objectStore('feeds').clear();t.oncomplete=()=>{q.result.close();r()}}})")
    page.evaluate('i=>startShiftLeg(i)', i); page.wait_for_function("shiftSheetBody.innerText.includes('Riprova')", timeout=20000)
    page.click('#shiftStopsWait .shift-secondary'); page.wait_for_function('navigationFullscreen&&!current.stops?.length', timeout=10000)
    page.evaluate('stopNavigation()'); page.evaluate('i=>startShiftLeg(i)', i); page.wait_for_function("shiftSheetBody.innerText.includes('Riprova')", timeout=20000)
    net['ok'] = True; page.click('#shiftStopsWait .shift-start'); page.wait_for_function('navigationFullscreen&&current?.stops?.length===41', timeout=30000)
    assert not page.errors, page.errors
    b.close(); print('ok')
server.shutdown()
