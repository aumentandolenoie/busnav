#!/usr/bin/env python3
"""Page side of the automatic updates and of the drive screen described in config.js (avvio.js).

  python3 tests/code-update-browser.py [chromium|webkit] [--chrome] [--shots DIR]
"""
import importlib.util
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
NATIVE = """window.__posted=[];window.LINEAPILOT_BUNDLE=true;
window.webkit={messageHandlers:{lineaPilot:{postMessage:m=>__posted.push(JSON.parse(JSON.stringify(m)))}}};"""
ACTS = "__posted.filter(m=>m.type==='code').map(m=>m.act)"
STATE = "{version:0,next:0,installed:1767300000,enabled:true,updated:false,checked:false}"


def main():
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    with sync_playwright() as p:
        browser = getattr(p, engine).launch(**({'channel': channel} if channel and engine == 'chromium' else {}))

        def new_page(native=True, broken=None):
            context = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')

            def route(r):
                u = r.request.url
                if broken and u.startswith(base) and u.split('?')[0].endswith('/' + broken[0]):
                    return r.fulfill(status=200, content_type='application/javascript', body=broken[1])
                return r.continue_() if u.startswith(base) else r.abort()
            context.route('**/*', route)
            page = context.new_page()
            page.errors = []
            page.on('pageerror', lambda e: page.errors.append(str(e)))
            if native:
                page.add_init_script(NATIVE)
            page.goto(base + '/index.html')
            return page

        page = new_page()
        page.wait_for_function(ACTS + ".includes('started')", timeout=20000)
        sent = page.evaluate("__posted.find(m=>m.type==='screen').screen")
        assert [b['id'] for b in sent['buttons']] == ['stops', 'repeat', 'tickets', 'where'] and sent['texts']['drive.end'] == 'Termina corsa', sent
        assert page.errors == [], page.errors
        send = lambda more: page.evaluate("m=>lineaPilotNativeReceive('code',{..." + STATE + ",...m})", more)

        # first answer: what is installed, in Altro
        send({})
        assert 'installata' in page.text_content('#uiAltroCodice small') and page.query_selector('#uiAltroCodiceTorna') is None
        # just opened, nothing touched: the new version is used at once
        send({'next': 1767400000})
        assert page.evaluate(ACTS).count('apply') == 1
        # a shift under way: it waits, and says so when asked
        page.evaluate("window.__posted.length=0;window.__busy=appBusy;appBusy=()=>true")
        send({'next': 1767400000})
        page.evaluate("LineaUI.show('altro')")
        page.click('#uiAltroCodice')
        assert page.evaluate(ACTS) == [], page.evaluate(ACTS)
        page.evaluate("appBusy=window.__busy")
        # touched by the driver: no change under his fingers, a tap uses it
        send({'next': 1767400000})
        assert page.evaluate(ACTS) == []
        assert 'pronta' in page.text_content('#uiAltroCodice small')
        if shots:
            page.screenshot(path=str(shots / 'altro-aggiornamento.png'))
        page.click('#uiAltroCodice')
        assert page.evaluate(ACTS) == ['apply']
        # back to the app after a while on Oggi: used
        page.evaluate("window.__posted.length=0;LineaUI.show('oggi')")
        page.evaluate("""()=>{const now=Date.now();let hidden=true;Object.defineProperty(document,'hidden',{get:()=>hidden,configurable:true});
          document.dispatchEvent(new Event('visibilitychange'));const real=Date.now;Date.now=()=>now+45000;hidden=false;document.dispatchEvent(new Event('visibilitychange'));Date.now=real}""")
        assert 'apply' in page.evaluate(ACTS)
        # updated: said once, and the way back is there
        send({'version': 1767400000, 'updated': True})
        assert 'aggiornato' in page.text_content('#toast')
        page.evaluate("window.__posted.length=0;LineaUI.show('altro')")
        page.click('#uiAltroCodiceTorna')
        assert page.evaluate(ACTS) == ['reset']
        if shots:
            page.screenshot(path=str(shots / 'altro-aggiornata.png'))

        # a version with a file that cannot be read never says that it has started
        for broken in (('app.js', "'use strict';let x=;"), ('ui.js', 'throw Error("x")'), ('avvio.js', '(')):
            bad = new_page(broken=broken)
            bad.wait_for_timeout(3000)
            assert 'started' not in bad.evaluate(ACTS), broken
            bad.context.close()

        # drive screen from config.js: words, colours, order, a new button, hidden parts
        config = (ROOT / 'config.js').read_text()
        changed = config.replace("'drive.end':'Termina corsa'", "'drive.end':'Fine'").replace("main:['#0b63f6'", "main:['#112233'") \
            .replace('hidden:[]', "hidden:['status']").replace("    {id:'where'", "    {id:'nuovo',text:'Nuovo',label:'Prova',icon:{}},\n    {id:'where'")
        assert changed.count('#112233') == 1 and "id:'nuovo'" in changed
        web = new_page(native=False, broken=('config.js', changed))
        web.wait_for_function("window.LineaDrive&&window.LineaUI")
        assert web.errors == [], web.errors
        web.evaluate("document.body.classList.add('navigating');$('driveView').hidden=false;LineaDrive.on('nuovo',d=>{window.__tap=d.id})")
        texts = web.evaluate("[...document.querySelectorAll('.drive-actions button')].filter(b=>!b.hidden).map(b=>b.textContent.trim())")
        assert texts == ['Fermate', 'Ripeti', 'Biglietti', 'Nuovo', 'Dove va?'], texts
        assert web.text_content('#exitNavigation').strip() == 'Fine'
        web.evaluate("document.querySelector('[data-action=nuovo]').click()")
        assert web.evaluate('window.__tap') == 'nuovo'
        assert web.evaluate("getComputedStyle($('driveRepeat')).backgroundColor") == 'rgb(17, 34, 51)'
        assert web.evaluate("getComputedStyle($('driveStatus')).display") == 'none'
        browser.close()
    server.shutdown()
    print(engine, 'aggiornamenti e schermata di guida ok')


if __name__ == '__main__':
    main()
