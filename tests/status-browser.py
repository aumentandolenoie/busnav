#!/usr/bin/env python3
"""App status decided by the manager: open, closing, closed, minimum version, 30 days offline.

  python3 tests/status-browser.py [chromium|webkit] [--chrome] [--shots DIR]
"""
import importlib.util
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sv)
engine = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'chromium'
channel = 'chrome' if '--chrome' in sys.argv else None
shots = pathlib.Path(sys.argv[sys.argv.index('--shots') + 1]) if '--shots' in sys.argv else None
READY = "typeof Catalog!=='undefined'&&Catalog.ready&&window.LineaUI&&deviazioniData"
CORS = {'Access-Control-Allow-Origin': '*'}
TAG = 'ios-preview-000000000000'
NATIVE = f"""window.__posted=[];window.LINEAPILOT_BUILD_TAG='{TAG}';window.LINEAPILOT_BUNDLE=true;
window.webkit={{messageHandlers:{{lineaPilot:{{postMessage:m=>__posted.push(JSON.parse(JSON.stringify(m)))}}}}}};"""
NEW = {'tag': 'ios-preview-111111111111', 'published': '2027-01-05T10:00:00Z',
       'url': 'https://github.com/aumentandolenoie/busnav/releases/download/ios-preview-111111111111/LineaPilot-unsigned.ipa'}


def main():
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    state = {'channel': None, 'raw': True, 'n': 0}

    def status_file():
        state['n'] += 1
        return json.dumps({'version': 1, 'updatedAt': f'2027-01-01T00:00:{state["n"] % 60:02d}Z', 'channels': {'web': state['channel'], 'ios-preview': state['channel']}})

    with sync_playwright() as p:
        browser = getattr(p, engine).launch(**({'channel': channel} if channel and engine == 'chromium' else {}))

        def new_page(init=''):
            context = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')

            def route(r):
                u = r.request.url
                if 'app-status.json' in u:
                    if not state['raw']:
                        return r.abort()
                    return r.fulfill(status=200, content_type='application/json', body=status_file(), headers=CORS)
                if 'app-versions.json' in u:
                    return r.fulfill(status=200, content_type='application/json', body=json.dumps({'ios-preview': NEW}), headers=CORS)
                if 'data-bundle.json' in u:
                    return r.fulfill(status=200, content_type='application/json', body=json.dumps({'files': {}, 'guidance': {}, 'builtAt': '2026-12-20T10:00:00Z'}))
                return r.continue_() if u.startswith(base) else r.abort()
            context.route('**/*', route)
            page = context.new_page()
            page.errors = []
            page.on('pageerror', lambda e: page.errors.append(str(e)))
            if init:
                page.add_init_script(init)
            page.goto(base + '/')
            page.wait_for_function(READY, timeout=30000)
            return context, page

        def again(page):
            page.reload()
            page.wait_for_function(READY, timeout=30000)

        def shot(page, name):
            if shots:
                shots.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(shots / f'{name}.png'))

        # Open: nothing on the screen.
        state['channel'] = {'state': 'active', 'message': ''}
        context, page = new_page()
        page.wait_for_timeout(500)
        assert page.locator('#appGate,#appNotice').count() == 0
        page.evaluate("LineaUI.show('altro')")
        assert 'Attiva' in page.locator('#uiAltroStato').inner_text()
        # Closing: a notice on the first page at every opening; "Ho capito" hides it for this one.
        state['channel'] = {'state': 'closing', 'closesOn': '2099-06-30', 'message': 'Grazie a tutti.'}
        again(page)
        page.wait_for_selector('#appNotice')
        assert '30/06/2099' in page.locator('#appNotice').inner_text() and 'Grazie a tutti.' in page.locator('#appNotice').inner_text()
        shot(page, 'in-chiusura')
        assert page.is_visible('#view-oggi') and page.locator('#appNotice').bounding_box()['y'] < 100
        page.click('#appNotice button')
        assert page.evaluate('LineaStatus.check()') is True
        assert page.locator('#appNotice').count() == 0
        again(page)
        page.wait_for_selector('#appNotice')
        # Closed: only the message; not over a trip under way, but right after it.
        state['channel'] = {'state': 'active', 'message': ''}
        again(page)
        page.evaluate("async()=>{navigator.geolocation.watchPosition=()=>7;navigator.geolocation.clearWatch=()=>{};pickAcademyRoute(academy.find(r=>r.points.length>300),false);await startGPS()}")
        state['channel'] = {'state': 'closed', 'message': 'L’app è stata chiusa.'}
        assert page.evaluate('LineaStatus.check()') is True
        assert page.locator('#appGate').count() == 0 and page.evaluate('navigationFullscreen')
        page.evaluate('endNavigationNow()')
        page.wait_for_selector('#appGate', timeout=20000)
        assert page.evaluate("[document.querySelector('main').inert,LineaStatus.blocked]") == [True, True]
        page.evaluate('startGPS()')
        assert page.evaluate('navigationFullscreen') is False
        shot(page, 'chiusa')
        # Closed without network too; open again as soon as the file says so.
        state['raw'] = False
        again(page)
        page.wait_for_selector('#appGate')
        page.click('#appGate button:text-is("Riprova")')
        page.wait_for_function("document.querySelector('.app-gate-info')?.textContent.includes('Nessuna connessione')")
        state.update(raw=True, channel={'state': 'active', 'message': ''})
        page.click('#appGate button:text-is("Riprova")')
        page.wait_for_function("!document.getElementById('appGate')&&!document.querySelector('main').inert")
        # No answer: nothing for 25 days, a notice, then the request to connect.
        state['raw'] = False
        for days, expected in ((10, None), (27, '#appNotice'), (31, '#appGate')):
            page.evaluate("d=>{const k='lineapilot-app-status',s=JSON.parse(localStorage.getItem(k));s.at=Date.now()-d*864e5;localStorage.setItem(k,JSON.stringify(s))}", days)
            again(page)
            page.wait_for_timeout(400)
            assert page.locator('#appGate,#appNotice').count() == (1 if expected else 0), days
            assert not expected or page.locator(expected).count() == 1, days
        shot(page, 'senza-rete')
        state['raw'] = True
        page.click('#appGate button:text-is("Riprova")')
        page.wait_for_function("!document.getElementById('appGate')")
        assert not page.errors, page.errors
        context.close()

        # A simple update: same place, at every opening.
        state['channel'] = {'state': 'active', 'message': ''}
        context, page = new_page(NATIVE)
        page.wait_for_selector('#appUpdateBanner:not([hidden])', timeout=10000)
        assert page.is_visible('#view-oggi') and page.locator('#appUpdateBanner').bounding_box()['y'] < 100
        shot(page, 'aggiornamento')
        page.click('#appUpdateDismiss')
        page.evaluate('checkForAppUpdates()')
        page.wait_for_timeout(500)
        assert not page.is_visible('#appUpdateBanner')
        again(page)
        page.wait_for_selector('#appUpdateBanner:not([hidden])', timeout=10000)
        assert not page.errors, page.errors
        context.close()

        # Minimum version in the installed apps: date, then block, with the link of the new build.
        state['channel'] = {'state': 'active', 'message': '', 'minimum': {'tag': NEW['tag'], 'builtAfter': '2027-01-05T09:00:00Z', 'from': '2099-01-20', 'message': ''}}
        context, page = new_page(NATIVE)
        page.wait_for_selector('#appNotice')
        assert 'Aggiorna entro il 20/01/2099' in page.locator('#appNotice').inner_text()
        page.wait_for_timeout(5000)
        assert not page.locator('#appUpdateBanner').is_visible(), 'one notice only'
        shot(page, 'versione-minima-avviso')
        state['channel']['minimum']['from'] = '2026-01-01'
        # A shift under way finishes first.
        page.evaluate("()=>{localStorage.setItem('lineapilot-shift-run',JSON.stringify({code:'P085',day:'weekday',date:todayISO(),index:0,end:1439}))}")
        assert page.evaluate('LineaStatus.check()') is True
        assert page.evaluate('!!savedShiftRun()') is True and page.locator('#appGate').count() == 0
        page.evaluate("()=>{localStorage.removeItem('lineapilot-shift-run');LineaStatus.allows()}")
        page.wait_for_selector('#appGate')
        assert page.evaluate("__posted.filter(m=>m.type==='previewLayout').at(-1).visible") is False
        page.click('#appGate button:text-is("Scarica aggiornamento")')
        page.wait_for_function("u=>__posted.some(m=>m.type==='openUpdate'&&m.url===u)", arg=NEW['url'])
        shot(page, 'versione-minima-blocco')
        assert not page.errors, page.errors
        context.close()
        browser.close()
    server.shutdown()
    print('App status checks passed on', engine)


if __name__ == '__main__':
    main()
