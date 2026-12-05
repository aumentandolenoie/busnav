"""Company communication n. 688 in the Turno page: from 9 December suppressed shifts are not
offered, new ones are announced, modified ones carry a notice with the trip changes."""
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
            page.clock.install(time='2026-12-07T06:00:00')   # Monday: the 9th is in the day list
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
            page.goto(base + '/index.html')
            page.wait_for_function('academy.length>0&&window.LineaUI', timeout=30000)
            page.evaluate("LineaUI.show&&LineaUI.show('turno')")

            def search(day, code):
                page.select_option('#shiftDay', day)
                page.fill('#shiftSearch', code)
                page.press('#shiftSearch', 'Enter')
                page.wait_for_timeout(400)
                return page.inner_text('#shiftHint'), page.locator('#shiftResult .shift-notice').count()

            hint, notices = search('2026-12-07', 'P593')
            assert hint == '' and notices == 0 and page.is_visible('#shiftResult'), 'before the 9th nothing changes'
            hint, notices = search('2026-12-09', 'P593')
            assert 'soppresso dal 9 dicembre (comunicazione n. 688)' in hint and page.is_hidden('#shiftResult'), hint
            hint, notices = search('2026-12-09', 'P346')
            assert 'nuovo dal 9 dicembre' in hint and 'Portale Movimento' in hint, hint
            hint, notices = search('2026-12-09', 'P358')
            assert hint == '' and notices == 1, (hint, notices)
            text = page.inner_text('#shiftResult .shift-notice')
            assert 'Turno modificato dal 9 dicembre · comunicazione n. 688' in text and '15.05' in text and '16.05' in text, text
            assert page.locator('#shiftResult .shift-notice li').count() == 2
            assert page.locator('#shiftResult .shift-leg').count() > 3, 'the previous version stays usable'
            page.screenshot(path=str(ROOT / 'build' / f'variazioni-{engine}.png'), full_page=False)
            assert not errors, errors
            browser.close()
            print(engine, 'ok')
    finally:
        server.shutdown()


for e in ENGINES:
    run(e)
