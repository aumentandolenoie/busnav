"""Direction arrows in the web app: the AT Torreglia GPX shows them in the preview and,
while driving, only around the next fork; the native payloads carry the same arrows."""
import importlib.util, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sv)
ENGINES = [a for a in sys.argv[1:] if not a.startswith('--')] or ['chromium', 'webkit']


def run(engine):
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    try:
        with sync_playwright() as p:
            browser = getattr(p, engine).launch()
            page = browser.new_page(viewport={'width': 390, 'height': 844})
            def route(request):
                url = request.request.url
                if url.startswith(base):
                    return request.continue_()
                if 'leaflet' in url and url.endswith('.js'):
                    return request.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB)
                return request.abort()
            page.route('**/*', route)
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            # As inside the iPhone/Android app, fetch() cannot read the bundled comuni.json:
            # the town data must still load (XHR fallback), or the stops are not grouped.
            page.add_init_script("const f=window.fetch;window.fetch=(u,...a)=>String(u).includes('comuni.json')?Promise.reject(new TypeError('Load failed')):f(u,...a)")
            page.goto(base + '/index.html')
            page.wait_for_function('academy.length>0&&window.RouteArrows', timeout=30000)
            got = page.evaluate("""()=>{
              const r=academy.find(x=>x.id===719);pickAcademyRoute(r,false);showAcademyRoute(false);
              const all=routeArrows(),preview=RouteArrows.visible(all,null).length,layer=!!arrowLayer;
              splitWebRoute(20);const start=RouteArrows.visible(all,20).length;
              splitWebRoute(600);const middle=RouteArrows.visible(all,600).length,midLayer=!!arrowLayer;
              resetRouteSplit();const back=!!arrowLayer;
              return {all:all.length,preview,layer,start,middle,midLayer,back};
            }""")
            assert got['all'] > 10 and got['preview'] >= 6 and got['layer'], got
            assert got['start'] >= 3, got
            assert got['middle'] == 0 and not got['midLayer'], got
            assert got['back'], got
            page.wait_for_function('!!window.LineaUI?.comuni?.comuni?.length', timeout=20000)
            assert not errors, errors
            browser.close()
            print(engine, 'ok', got)
    finally:
        server.shutdown()


for e in ENGINES:
    run(e)
