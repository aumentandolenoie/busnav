"""Shift of the day from the Bacheca (bacheca.js): the real reading script on a page like the
company's (made-up employee), the native bridge replaced by a second page of the browser."""
import importlib.util, json, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec); spec.loader.exec_module(sv)
HEAD = ['Turno', 'Ora<br>Part.', 'Ora<br>Arr.', 'Desc corsa turno', 'Vettura', 'Tipo<br>Corsa', 'Codice<br>Corsa', 'Codice<br>Linea', 'Turno<br>Vettura', 'Note']
LOGIN = '<h1>Bacheca Aziendale</h1><form>Username <input name=u> Password <input type=password name=p> <label><input type=checkbox> Resta Connesso</label></form>'


def trips(code, change=None):
    data = json.loads((ROOT / 'turni.json').read_text())['days']['weekdayns']['shifts'][code]['legs']
    rows = [[code, l['dep'], change if change and l['dep'] == '18:20' else l['arr'], l['desc'], '41166', '13' if l['kind'] != 'service' else '10', '', l['line'], l['vehicle'], ''] for l in data]
    return rows


def day(date, codes, rows):
    tr = lambda cells, t='td': '<tr>' + ''.join(f'<{t}>{c}</{t}>' for c in cells) + '</tr>'
    return ('<table><tr><td><h2>Servizio Previsto per ROSSI MARIO (12345) (°) il ' + date + '</h2>'
            '<table>' + tr(['', 'Dipendente', 'Turno', 'Vetture', 'Note'], 'th') + ''.join(tr(['Nessun report abilitato', 'ROSSI MARIO', c, '41166', '']) for c in codes) + '</table>'
            '<h3>Corse</h3><table>' + tr(HEAD, 'th') + ''.join(tr(r) for r in rows) + '</table></td></tr></table>')


def run(engine):
    server = sv.serve(); base = f'http://127.0.0.1:{server.server_address[1]}'
    try:
        with sync_playwright() as p:
            browser = getattr(p, engine).launch()
            ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
            site = browser.new_page()   # the company's page

            def start(clock='2026-12-30T12:00:00', html=LOGIN, keep=None):
                page = ctx.new_page(); page.clock.install(time=clock)
                page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else
                           r.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB) if 'leaflet' in r.request.url and r.request.url.endswith('.js') else r.abort())
                page.add_init_script("window.__sent=[];window.webkit=Object.assign(window.webkit||{},{messageHandlers:{lineaPilot:{postMessage:m=>window.__sent.push(m)}}})")
                errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
                page.goto(base + '/index.html'); page.wait_for_function('Catalog.ready&&window.LineaUI&&window.Bacheca', timeout=30000)
                page.clock.run_for(3000); page.errors = errors
                return page

            def asked(page): return page.evaluate("window.__sent.filter(m=>m.type==='bacheca').map(m=>m.act)")

            def answer(page, html):
                """The native app: runs the script the page sent, in the page of the Bacheca."""
                m = page.evaluate("window.__sent.filter(m=>m.type==='bacheca'&&m.script).at(-1)")
                assert m['url'].startswith('https://bachecabiv.fsbusitalia.com/')
                site.set_content(html); text = site.evaluate(m['script'])
                assert 'ROSSI' not in text and '12345' not in text, text   # never the employee
                page.evaluate("async t=>{lineaPilotNativeReceive('bacheca',{page:t});await new Promise(r=>r())}", text)
                page.clock.run_for(3000); page.wait_for_timeout(300)
                return json.loads(text)

            shown = "[shiftShown?.code??null,shiftShown?.date??null,shiftShown?.day??null]"
            # Not connected: nothing is asked by itself; the row on Oggi starts the sign-in.
            page = start(); assert asked(page) == []
            page.click('.ui-bacheca .ui-row'); assert asked(page) == ['login']
            r = answer(page, day('30/12/2026', ['P063'], trips('P063')))
            assert r['shifts'] == [{'code': 'P063', 'bus': '41166'}] and len(r['trips']) == 10, r
            assert page.evaluate(shown) == ['P063', '2026-12-30', 'weekdayns'], page.evaluate(shown)
            st = page.evaluate('Bacheca.state'); assert st['state'] == 'ok' and st['linked'] and not st['note'], st
            assert 'vettura prevista 41166' in page.inner_text('.ui-bacheca')
            assert page.evaluate('shiftRun') is None      # chosen, never started
            out = ROOT / 'build' / 'bacheca'; out.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(out / 'oggi.png'), full_page=True)
            page.click('.ui-tab[data-view=altro]'); assert 'non legge e non salva' in page.inner_text('#view-altro')
            assert 'ROSSI' not in page.evaluate('JSON.stringify(localStorage)')
            assert not page.errors, page.errors
            page.close()

            # Next opening: asked by itself, without a window; a shift changed by the company is said.
            page = start(clock='2026-12-30T13:00:00'); assert asked(page) == ['check'], asked(page)
            answer(page, day('30/12/2026', ['P063'], trips('P063', '19:40')))
            assert page.evaluate(shown)[0] == 'P063' and 'corse sono diverse' in page.evaluate('Bacheca.state.note')
            # Another shift chosen by hand today: offered, not replaced.
            page.evaluate("$('shiftSearch').value='P004';searchShift()"); page.clock.run_for(1000); page.wait_for_timeout(200)
            page.evaluate('Bacheca.check(true)'); answer(page, day('30/12/2026', ['P063'], trips('P063')))
            assert page.evaluate(shown)[0] == 'P004' and page.evaluate('Bacheca.state.offer') == ['P063']
            page.click('.ui-bacheca .ui-primary'); page.wait_for_timeout(300); assert page.evaluate(shown)[0] == 'P063'
            page_night = max(((c, page.evaluate('c=>Turni.endClock(Turni.find(turniData,"weekdayns",c))', c)) for c in ['P076', 'P037']), key=lambda x: x[1])
            # School calendar when the page has those times.
            wk = json.loads((ROOT / 'turni.json').read_text())['days']; code = next(c for c, s in wk['weekday']['shifts'].items() if c in wk['weekdayns']['shifts'] and [l['dep'] for l in s['legs']] != [l['dep'] for l in wk['weekdayns']['shifts'][c]['legs']] and c.startswith('P'))
            legs = [[code, l['dep'], l['arr'], l['desc'], '1', '0', '', l['line'], '', ''] for l in wk['weekday']['shifts'][code]['legs']]
            page.evaluate("$('shiftSearch').value='';searchShift()"); page.wait_for_timeout(200)
            page.evaluate('Bacheca.check(true)'); answer(page, day('30/12/2026', [code], legs))
            assert page.evaluate(shown) == [code, '2026-12-30', 'weekday'], (code, page.evaluate(shown), page.evaluate('Bacheca.state'))
            # Day off, access expired, no network, page of another day: said, nothing changes.
            page.evaluate("$('shiftSearch').value='';searchShift()"); page.wait_for_timeout(200)
            for html, want in ((day('30/12/2026', ['RIPOSO'], []), 'RIPOSO'), (day('29/12/2026', ['P063'], trips('P063')), '29/12/2026')):
                page.evaluate('Bacheca.check(true)'); answer(page, html)
                assert want in page.evaluate('Bacheca.state.note') and page.evaluate(shown)[0] is None
            page.evaluate("Bacheca.check(true);lineaPilotNativeReceive('bacheca',{page:'{\"none\":true}'})"); assert 'non c’è un turno' in page.evaluate('Bacheca.state.note')
            page.evaluate('Bacheca.check(true)'); answer(page, LOGIN); assert page.evaluate('Bacheca.state.state') == 'login'
            page.evaluate("Bacheca.check(true);lineaPilotNativeReceive('bacheca',{error:true})"); assert page.evaluate('Bacheca.state.state') == 'error'
            # During a trip nothing is asked.
            n = len(asked(page)); page.evaluate("shiftRun={code:'P063'};Bacheca.check(true)"); assert len(asked(page)) == n; page.evaluate('shiftRun=null')
            # Disconnect: the native app deletes the access, a late answer changes nothing.
            page.click('.ui-tab[data-view=altro]'); page.click('text=Scollega la Bacheca')
            assert asked(page)[-1] == 'logout' and not page.evaluate('Bacheca.state.linked')
            page.evaluate("lineaPilotNativeReceive('bacheca',{error:true})"); assert page.evaluate('Bacheca.state.state') == ''
            assert not page.errors, page.errors
            page.close()

            # A shift that ends after midnight stays until it ends, whatever today's page says.
            night, end = page_night
            legs = wk['weekdayns']['shifts'][night]['legs']; nrows = [[night, l['dep'], l['arr'], l['desc'], '1', '0', '', l['line'], '', ''] for l in legs]
            page = start(clock='2026-12-29T20:00:00'); page.evaluate("localStorage.clear();shiftShown=null;$('shiftSearch').value='';Bacheca.connect()"); answer(page, day('29/12/2026', [night], nrows))
            assert page.evaluate(shown) == [night, '2026-12-29', 'weekdayns'], (night, page.evaluate(shown)); page.close()
            for state in ('remembered', 'running', 'lost'):
                page = start(clock='2026-12-30T00:01:00')      # app closed, updated and opened again
                assert page.evaluate(shown)[:2] == [night, '2026-12-29'], page.evaluate(shown)
                if state == 'running':
                    page.evaluate("shiftRun={code:%r,day:'weekdayns',date:'2026-12-29',index:0,end:%d};saveShiftRun();shiftRun=null" % (night, end))
                if state == 'lost':     # list not drawn yet when the answer comes
                    page.evaluate("shiftShown=null")
                page.evaluate('Bacheca.check(true)'); answer(page, day('30/12/2026', ['P063'], trips('P063')))
                assert page.evaluate(shown)[0] in (night, None) and 'ancora in corso' in page.evaluate('Bacheca.state.note'), (state, page.evaluate('Bacheca.state.note'))
                if state != 'lost':
                    assert page.evaluate(shown)[:2] == [night, '2026-12-29']
                page.evaluate("localStorage.removeItem('lineapilot-shift-run')"); page.close()
            # The page still on the evening's day after midnight, nothing chosen: that shift.
            page = start(clock='2026-12-30T00:01:00'); page.evaluate("localStorage.removeItem('lineapilot-ui-shift');shiftShown=null;$('shiftSearch').value=''")
            page.evaluate('Bacheca.check(true)'); answer(page, day('29/12/2026', [night], nrows)); assert page.evaluate(shown)[:2] == [night, '2026-12-29']
            # Ended by the driver: the shift of the new day is chosen, without asking the page again.
            page.evaluate('Bacheca.check(true)'); answer(page, day('30/12/2026', ['P063'], trips('P063'))); assert page.evaluate(shown)[0] == night
            n = len(asked(page)); page.evaluate('LineaUI.forgetShift()'); page.clock.run_for(61000); page.wait_for_timeout(500)
            assert page.evaluate(shown)[:2] == ['P063', '2026-12-30'] and len(asked(page)) == n, page.evaluate(shown)
            assert not page.errors, page.errors
            page.close()

            # On the web the section does not exist.
            web = browser.new_page(); web.goto(base + '/index.html'); web.wait_for_function('window.LineaUI', timeout=30000)
            assert not web.evaluate("document.querySelector('.ui-bacheca')||[...document.querySelectorAll('.ui-section-title')].some(e=>e.textContent.includes('Bacheca'))")
            browser.close()
            print(engine, 'ok')
    finally:
        server.shutdown()


for e in [a for a in sys.argv[1:] if not a.startswith('--')] or ['chromium', 'webkit']:
    run(e)
