"""Shift of the day from the Bacheca (bacheca.js): the real reading script on a page like the
company's (made-up employee), the native bridge replaced by a second page of the browser."""
import importlib.util, json, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec); spec.loader.exec_module(sv)
LOGIN = '<h1>Bacheca Aziendale</h1><form>Username <input name=u> Password <input type=password name=p> <label><input type=checkbox> Resta Connesso</label></form>'


def trips(code, change=None, bus='41166', cal='weekdayns'):
    """Rows of the page: line, bus, type, turno vettura, description, times, note."""
    legs = json.loads((ROOT / 'turni.json').read_text())['days'][cal]['shifts'][code]['legs']
    at = bus if callable(bus) else lambda l: bus
    return [(l['line'], at(l), '13' if l['kind'] != 'service' else '10', l['vehicle'], l['desc'] or '-', l['dep'],
             change if change and l['dep'] == '18:20' else l['arr'], l.get('note') or '') for l in legs]


def day(codes, rows, active='Oggi', flat=False):
    """The mobile page: tabs, "Turno/Vetture", filter, list with the line written sideways."""
    tab = lambda t: f'<li style="flex:1"><a class="ui-btn{" ui-btn-active" if t == active else ""}">{t}</a></li>'
    def item(r):
        line, bus, kind, tv, desc, dep, arr, note = r
        side = f'<div style="position:absolute;left:0;bottom:0;width:26px;writing-mode:vertical-rl;transform:rotate(180deg)">{line}</div>'
        body = (f'<div style="margin-left:40px"><p><span><i class=car>\uf1b9</i>{bus}</span> <span class=type>TIPO CORSA {kind}</span> <span class=road><i>\uf018</i>{tv}</span></p>'
                f'<h3>{desc}</h3><p><b class=dep>{dep}</b> <b style="float:right">{arr}</b></p>' + (f'<p>{note}</p>' if note else '') + '</div>')
        return f'<li style="position:relative;min-height:90px;list-style:none">{body + side if flat else side + body}</li>'
    return ('<div data-role=page><h1>Servizio</h1><ul style="display:flex">' + ''.join(tab(t) for t in ('Oggi', 'Domani', 'Dopo Domani')) + '</ul>'
            f'<div><span>Turno: <b>{";".join(codes)}</b></span> <span>Vetture: <b>{";".join(sorted({r[1] for r in rows}))}</b></span></div><input placeholder="Filter items...">'
            '<ul style="padding:0">' + (f'<li>Turno: <b>{codes[0]}</b></li>' if rows else '') + ''.join(item(r) for r in rows) + '</ul>'
            '<div style="display:none"><li><span>99999</span><span>TIPO CORSA 10</span><b>01:00</b><b>02:00</b></li></div>'
            '<footer>MARIO (°) ROSSI 12345</footer></div>')


def run(engine):
    server = sv.serve(); base = f'http://127.0.0.1:{server.server_address[1]}'
    try:
        with sync_playwright() as p:
            browser = getattr(p, engine).launch()
            ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
            site = browser.new_page(viewport={'width': 390, 'height': 844}); site.clock.install(time='2026-12-30T12:00:00')   # the company's page

            def start(clock='2026-12-30T12:00:00', html=LOGIN, keep=None):
                page = ctx.new_page(); page.clock.install(time=clock)
                page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else
                           r.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB) if 'leaflet' in r.request.url and r.request.url.endswith('.js') else r.abort())
                page.add_init_script("window.__sent=[];window.webkit=Object.assign(window.webkit||{},{messageHandlers:{lineaPilot:{postMessage:m=>window.__sent.push(m)}}})")
                errors = []; page.on('pageerror', lambda e: errors.append(str(e))); page.on('console', lambda m: errors.append(m.text) if 'bacheca' in m.text else None)
                page.goto(base + '/index.html'); page.wait_for_function('Catalog.ready&&window.LineaUI&&window.Bacheca', timeout=30000)
                page.clock.run_for(3000); page.wait_for_timeout(900); page.errors = errors
                return page

            def asked(page): return page.evaluate("window.__sent.filter(m=>m.type==='bacheca').map(m=>m.act)")

            def answer(page, html):
                """The native app: runs the script the page sent, in the page of the Bacheca."""
                m = page.evaluate("window.__sent.filter(m=>m.type==='bacheca'&&m.script).at(-1)")
                assert m['url'] == 'https://bachecabiv.fsbusitalia.com/Mobile/Servizio'
                site.clock.set_system_time(page.evaluate('new Date().toISOString()'))
                site.set_content(html); site.evaluate('delete window.__lineaPilotSeen')
                for _ in range(12):     # looked at again until the list has stopped growing
                    text = site.evaluate(m['script'])
                    if json.loads(text).get('ready') or json.loads(text)['login']: break
                assert 'ROSSI' not in text and '12345' not in text, text   # never the employee
                page.evaluate("async t=>{lineaPilotNativeReceive('bacheca',{page:t});await new Promise(r=>r())}", text)
                page.clock.run_for(3000); page.wait_for_timeout(900)
                return json.loads(text)

            shown = "[shiftShown?.code??null,shiftShown?.date??null,shiftShown?.day??null]"
            # Not connected: nothing is asked by itself; the row on Oggi starts the sign-in.
            page = start(); assert asked(page) == []
            page.click('.ui-bacheca .ui-row'); assert asked(page) == ['login']
            r = answer(page, day(['P063'], trips('P063')))
            assert r['shifts'] == [{'code': 'P063'}] and len(r['trips']) == 10 and {t['bus'] for t in r['trips']} == {'41166'}, r
            assert page.evaluate(shown) == ['P063', '2026-12-30', 'weekdayns'], (page.evaluate(shown), page.evaluate('Bacheca.state'), page.errors)
            st = page.evaluate('Bacheca.state'); assert st['state'] == 'ok' and st['linked'] and not st['note'], st
            assert 'vettura 41166' in page.inner_text('.ui-bacheca')
            assert page.evaluate('shiftRun') is None      # chosen, never started
            out = ROOT / 'build' / 'bacheca'; out.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(out / 'oggi.png'), full_page=True)
            page.click('.ui-tab[data-view=altro]'); assert 'non legge e non salva' in page.inner_text('#view-altro')
            assert 'ROSSI' not in page.evaluate('JSON.stringify(localStorage)')
            assert not page.errors, page.errors
            page.close()

            # Next opening: asked by itself, without a window; a shift changed by the company is said.
            page = start(clock='2026-12-30T13:00:00'); assert asked(page) == ['check'], asked(page)
            answer(page, day(['P063'], trips('P063', '19:40')))
            assert page.evaluate(shown)[0] == 'P063' and 'corse sono diverse' in page.evaluate('Bacheca.state.note')
            # Another shift chosen by hand today: offered, not replaced.
            page.evaluate("$('shiftSearch').value='P004';searchShift()"); page.clock.run_for(1000); page.wait_for_timeout(200)
            page.evaluate('Bacheca.check(true)'); answer(page, day(['P063'], trips('P063')))
            assert page.evaluate(shown)[0] == 'P004' and page.evaluate('Bacheca.state.offer') == ['P063']
            page.click('.ui-bacheca .ui-primary'); page.wait_for_timeout(300); assert page.evaluate(shown)[0] == 'P063'
            page_night = max(((c, page.evaluate('c=>Turni.endClock(Turni.find(turniData,"weekdayns",c))', c)) for c in ['P076', 'P037']), key=lambda x: x[1])
            # School calendar when the page has those times.
            wk = json.loads((ROOT / 'turni.json').read_text())['days']; code = next(c for c, s in wk['weekday']['shifts'].items() if c in wk['weekdayns']['shifts'] and [l['dep'] for l in s['legs']] != [l['dep'] for l in wk['weekdayns']['shifts'][c]['legs']] and c.startswith('P'))
            legs = trips(code, cal='weekday')
            page.evaluate("$('shiftSearch').value='';searchShift()"); page.wait_for_timeout(200)
            page.evaluate('Bacheca.check(true)'); answer(page, day([code], legs))
            assert page.evaluate(shown) == [code, '2026-12-30', 'weekday'], (code, page.evaluate(shown), page.evaluate('Bacheca.state'))
            # Day off, access expired, no network, page of another day: said, nothing changes.
            page.evaluate("$('shiftSearch').value='';searchShift()"); page.wait_for_timeout(200)
            for html, want in ((day(['RIPOSO'], []), 'RIPOSO'),):
                page.evaluate('Bacheca.check(true)'); answer(page, html)
                assert want in page.evaluate('Bacheca.state.note') and page.evaluate(shown)[0] is None
            page.evaluate("Bacheca.check(true);lineaPilotNativeReceive('bacheca',{page:'{\"none\":true}'})"); assert 'non c’è un turno' in page.evaluate('Bacheca.state.note')
            page.evaluate('Bacheca.check(true)'); answer(page, LOGIN); assert page.evaluate('Bacheca.state.state') == 'login'
            page.evaluate("Bacheca.check(true);lineaPilotNativeReceive('bacheca',{error:true})"); assert page.evaluate('Bacheca.state.state') in ('error', 'ok')
            # During a trip nothing is asked.
            n = len(asked(page)); page.evaluate("nativeActive=true;Bacheca.check(true)"); assert len(asked(page)) == n; page.evaluate('nativeActive=false')
            # Disconnect: the native app deletes the access, a late answer changes nothing.
            page.click('.ui-tab[data-view=altro]'); page.click('text=Scollega la Bacheca')
            assert asked(page)[-1] == 'logout' and not page.evaluate('Bacheca.state.linked')
            page.evaluate("lineaPilotNativeReceive('bacheca',{error:true})"); assert page.evaluate('Bacheca.state.state') == ''
            assert not page.errors, page.errors
            page.close()

            # A shift that ends after midnight stays until it ends, whatever today's page says.
            night, end = page_night
            nrows = trips(night, bus='70001')
            page = start(clock='2026-12-29T20:00:00'); page.evaluate("localStorage.clear();shiftShown=null;$('shiftSearch').value='';Bacheca.connect()"); answer(page, day([night], nrows))
            assert page.evaluate(shown) == [night, '2026-12-29', 'weekdayns'], (night, page.evaluate(shown)); page.close()
            for state in ('remembered', 'running', 'lost'):
                page = start(clock='2026-12-30T00:01:00')      # app closed, updated and opened again
                assert page.evaluate(shown)[:2] == [night, '2026-12-29'], page.evaluate(shown)
                if state == 'running':
                    page.evaluate("shiftRun={code:%r,day:'weekdayns',date:'2026-12-29',index:0,end:%d};saveShiftRun();shiftRun=null" % (night, end))
                if state == 'lost':     # list not drawn yet when the answer comes
                    page.evaluate("shiftShown=null")
                page.evaluate('Bacheca.check(true)'); answer(page, day(['P063'], trips('P063')))
                assert page.evaluate(shown)[0] in (night, None) and 'ancora in corso' in page.evaluate('Bacheca.state.note'), (state, page.evaluate('Bacheca.state.note'))
                if state != 'lost':     # its bus is still the one read in the evening
                    assert page.evaluate("Bacheca.bus(shiftShown,shiftShown.legs.at(-1))") == '70001'
                    assert page.evaluate(shown)[:2] == [night, '2026-12-29']
                page.evaluate("localStorage.removeItem('lineapilot-shift-run')"); page.close()
            # The page still on the evening's day just after midnight: not taken for today's.
            page = start(clock='2026-12-30T00:01:00')
            page.evaluate("(()=>{const v=JSON.parse(localStorage.getItem('lineapilot-bacheca'));delete v.buses['2026-12-30'];localStorage.setItem('lineapilot-bacheca',JSON.stringify(v))})()")
            page.evaluate('Bacheca.check(true)'); answer(page, day([night], nrows)); assert 'servizio di ieri' in page.evaluate('Bacheca.state.note')
            assert page.evaluate(shown)[:2] == [night, '2026-12-29']
            # Ended by the driver: the shift of the new day is chosen, without asking the page again.
            page.evaluate('Bacheca.check(true)'); answer(page, day(['P063'], trips('P063'))); assert page.evaluate(shown)[0] == night
            n = len(asked(page)); page.evaluate('LineaUI.forgetShift()'); page.clock.run_for(61000); page.wait_for_timeout(500)
            assert page.evaluate(shown)[:2] == ['P063', '2026-12-30'] and len(asked(page)) == n, page.evaluate(shown)
            assert not page.errors, page.errors
            page.close()

            # The page of the photos (P032): bus on the left, turno vettura on the right, line sideways.
            bus = lambda l: '87098' if l['dep'] < '15:00' else '46015'
            for flat in (False, True):
                page = start(clock='2026-12-31T08:00:00'); page.evaluate("localStorage.clear();shiftShown=null;$('shiftSearch').value='';Bacheca.connect()")
                r = answer(page, day(['P032'], trips('P032', bus=bus), flat=flat))
                assert [(t['line'], t['bus'], t['dep'], t['arr'], t['desc'], t['type'], t['shift']) for t in r['trips'][:2] + r['trips'][6:7] + r['trips'][8:9]] == [
                    ('E003', '87098', '13:34', '13:40', '', '13', 'P032'), ('E003B', '87098', '13:40', '14:09', 'PADOVA - AGRIPOLIS', '10', 'P032'),
                    ('A', '46015', '17:30', '18:30', 'Monteortone - Padova (via Giarre)', '10', 'P032'), ('', '46015', '18:54', '19:00', 'PADOVA DEPOSITO - PADOVA AUTOSTAZIONE', '13', 'P032')], r['trips']
                assert page.evaluate(shown) == ['P032', '2026-12-31', 'weekdayns'] and not page.evaluate('Bacheca.state.note'), (page.evaluate(shown), page.evaluate('Bacheca.state.note'), page.evaluate('Bacheca.state.offer'))
                if not flat: page.close()
            assert 'Vettura 87098 · turno vettura T87098' in page.inner_text('.ui-hero') and 'cambio: vettura 46015 · turno vettura 46010' in page.inner_text('.ui-timeline')
            assert 'vetture 87098, 46015 · turni vettura T87098, 46010' in page.evaluate("shiftResult.textContent"), page.evaluate("shiftResult.textContent")
            page.wait_for_timeout(300); page.screenshot(path=str(out / 'turno.png'))
            # Every 10 minutes by itself; a field being written keeps the keyboard; same page, nothing redrawn.
            n = len(asked(page)); page.clock.run_for(9 * 60000); assert len(asked(page)) == n
            page.evaluate("window.__hero=document.querySelector('.ui-hero')"); page.clock.run_for(70000); assert asked(page)[n:] == ['check'], asked(page)[n:]
            answer(page, day(['P032'], trips('P032', bus=bus))); assert page.evaluate("__hero===document.querySelector('.ui-hero')")
            # The bus is changed during the day: said until "Ho visto", also at the terminus.
            page.clock.run_for(11 * 60000); new = lambda l: '87098' if l['dep'] < '15:00' else '46020'
            page.evaluate("shiftRun={code:'P032',day:'weekdayns',date:'2026-12-31',index:2,done:2,end:Turni.endClock(shiftShown)};saveShiftRun();openShiftSheet('arrived')")
            assert 'Passa a: vettura 46015' in page.inner_text('#shiftSheet')
            answer(page, day(['P032'], trips('P032', bus=new)))
            want = 'Vettura cambiata: 46020 al posto di 46015 dalle 16:19'
            assert want in page.inner_text('#shiftSheet') and 'Passa a: vettura 46020 · turno vettura 46010' in page.inner_text('#shiftSheet'), page.inner_text('#shiftSheet')
            page.wait_for_timeout(300); page.screenshot(path=str(out / 'capolinea.png'))
            assert page.evaluate('shiftRun.index') == 2      # the shift goes on
            page.click('#shiftSheet .bacheca-alert button'); assert not page.query_selector('.bacheca-alert')
            # A reading that fails leaves the buses; the company changes the shift: said, not replaced.
            page.clock.run_for(11 * 60000); page.evaluate("lineaPilotNativeReceive('bacheca',{error:true})")
            assert page.evaluate("[Bacheca.state.state,Bacheca.bus(shiftShown,shiftShown.legs[5])]") == ['ok', '46020']
            page.evaluate('Bacheca.check(true)'); answer(page, day(['P063'], trips('P063')))
            assert 'ora indica il turno P063' in page.evaluate('Bacheca.state.note') and page.evaluate(shown)[0] == 'P032'
            # Signed out by the site: said above the shift and at the terminus, with the time of the bus.
            page.evaluate("closeShiftSheet();LineaUI.refresh()"); page.clock.run_for(1000)
            page.evaluate('Bacheca.check(true)'); answer(page, day(['P032'], trips('P032', bus=new))); assert not page.query_selector('#uiHome > .bacheca-warning')
            page.clock.run_for(11 * 60000); page.evaluate("openShiftSheet('arrived')"); answer(page, LOGIN)
            assert 'Bacheca scollegata' in page.inner_text('#shiftSheet') and 'potrebbe essere cambiata' in page.inner_text('#shiftSheet')
            page.evaluate("closeShiftSheet();LineaUI.refresh()"); page.wait_for_timeout(4000); page.evaluate("scrollTo(0,0)"); page.screenshot(path=str(out / 'scollegata.png'))
            box = page.query_selector('#uiHome > .bacheca-warning').bounding_box(); hero = page.query_selector('.ui-home .ui-hero, .ui-home .ui-card').bounding_box()
            assert box['y'] + box['height'] <= hero['y'] and box['y'] < 400 and page.evaluate("uiHome.children[1].className") == 'bacheca-warning out'
            # Opened again: said at once, before the page answers; a closed sign-in keeps it.
            again = start(clock='2026-12-31T13:00:00'); assert 'Bacheca scollegata' in again.inner_text('#uiHome > .bacheca-warning'); again.close()
            page.evaluate("Bacheca.connect();lineaPilotNativeReceive('bacheca',{closed:true})"); assert page.query_selector('#uiHome > .bacheca-warning')
            page.click('#uiHome > .bacheca-warning button'); assert asked(page)[-1] == 'login'
            answer(page, day(['P032'], trips('P032', bus=new))); page.wait_for_timeout(500); assert not page.query_selector('#uiHome > .bacheca-warning')
            # No network: not for one reading missed, only when the bus is older than half an hour.
            page.evaluate("Bacheca.check(true);lineaPilotNativeReceive('bacheca',{error:true})"); assert not page.query_selector('#uiHome > .bacheca-warning')
            page.clock.run_for(5000)
            for _ in range(4): page.clock.run_for(11 * 60000); page.evaluate("lineaPilotNativeReceive('bacheca',{error:true})")
            page.wait_for_timeout(500); assert 'Bacheca non raggiungibile' in page.inner_text('#uiHome > .bacheca-warning')
            page.evaluate('Bacheca.check(true)'); answer(page, day(['P032'], trips('P032', bus=new))); page.wait_for_timeout(500); assert not page.query_selector('#uiHome > .bacheca-warning')
            # Tomorrow's tab open while signing in: not read as today.
            site.set_content(day(['P004'], trips('P004'), active='Domani'))
            script = page.evaluate("window.__sent.filter(m=>m.script).at(-1).script")
            assert all(not json.loads(site.evaluate(script))['ready'] for _ in range(12))
            # The driver reads tomorrow's shift: the regular reading does not take it away.
            page.evaluate("closeShiftSheet();localStorage.removeItem('lineapilot-shift-run');shiftRun=null;Bacheca.check(true)"); answer(page, day(['P032'], trips('P032', bus=new)))
            page.evaluate("shiftDay.value='2027-01-01';$('shiftSearch').value='P032';searchShift()"); page.wait_for_timeout(300); before = page.evaluate(shown)
            page.clock.run_for(11 * 60000); answer(page, day(['P032'], trips('P032', bus=new))); assert page.evaluate(shown) == before, before
            assert not page.errors, page.errors
            page.close()

            # Day off (photo of 1/1/2027): any code, one row 12:00 - 12:00 without bus nor TIPO CORSA.
            off = lambda code, kind='': (day([code], []).replace('<footer>', f'<ul><li>Turno: <b>{code}</b></li><li>{kind}<h3>-</h3><b>12:00</b><b>12:00</b></li></ul><footer>'))
            page = start(clock='2027-01-01T19:50:00'); page.evaluate("localStorage.clear();closeShiftSheet();shiftShown=null;$('shiftSearch').value='';Bacheca.connect()")
            r = answer(page, off('801')); assert r['rest'] is True and not r['trips'] and r['shifts'] == [{'code': '801'}], r
            box = page.inner_text('#uiHome > .bacheca-rest'); assert 'Oggi sei di riposo' in box and 'Turno 801' in box, box
            assert page.evaluate("uiHome.children[1].classList.contains('bacheca-rest')&&!shiftShown&&!$('shiftSearch').value") and 'riposo' in page.inner_text('.ui-bacheca') and not page.evaluate('Bacheca.state.note')
            assert page.evaluate("[...document.querySelectorAll('.bacheca-rest,.bacheca-rest strong,.bacheca-rest small')].map((e,i)=>getComputedStyle(e)[i?'color':'backgroundColor'])") == ['rgb(20, 83, 45)', 'rgb(255, 255, 255)', 'rgb(255, 255, 255)']
            page.wait_for_timeout(4000); page.screenshot(path=str(out / 'riposo.png'))
            assert page.evaluate("uiHome.firstElementChild.className") == 'shifts-warning'
            page.evaluate('Bacheca.check(true)'); r = answer(page, off('P063', '<span>TIPO CORSA 13</span>')); assert r['rest'] and not page.evaluate('shiftShown')
            again = start(clock='2027-01-01T21:00:00'); assert again.query_selector('#uiHome > .bacheca-rest')     # opened again
            again.evaluate('Bacheca.check(true)'); answer(again, day(['P004'], trips('P004', cal='holiday')) if 'P004' in json.loads((ROOT / 'turni.json').read_text())['days'].get('holiday', {}).get('shifts', {}) else day(['RIPOSO'], []))
            assert not again.query_selector('#uiHome > .bacheca-rest')      # the company gave a shift
            again.close(); next_day = start(clock='2027-01-02T08:00:00'); assert not next_day.query_selector('#uiHome > .bacheca-rest'); next_day.close()
            # A real trip that starts or ends at 12:00 is not a day off.
            page.evaluate('Bacheca.check(true)'); rows12 = [('A', '1', '10', '2', 'X', '11:00', '12:00', ''), ('A', '1', '10', '2', 'Y', '12:00', '13:00', '')]
            assert answer(page, day(['P063'], rows12))['rest'] is False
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
