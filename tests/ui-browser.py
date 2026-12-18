"""Tabbed interface (ui.js): Oggi with the day's shift, Turno, Linee with the map, Altro,
Deviazioni, recent lines, and the drive screen "Fermate" list grouped by town."""
import importlib.util, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sv)
ENGINES = [a for a in sys.argv[1:] if not a.startswith('--')] or ['chromium', 'webkit']

STOPS = """(()=>{
 const mk=(n,lat,lng)=>({stop:{stop_name:n,lat,lng}});
 current={stops:[mk('Padova Autostazione',45.4180,11.8800),mk('Padova Bassanello',45.3840,11.8790),
  mk('Monselice Autostazione',45.2400,11.7810),mk('Este Motta',45.2270,11.6550),mk('Montagnana',45.2320,11.4660)],
  offsets:[0,3000,20000,30000,45000],academy:academy[0],points:[],dists:[]};
 lastAlong=4000;nextStopIdx=2;LineaUI.stopsChanged();
})()"""


def big_enough(page, scope):
    # Measured in one pass inside the page: the home page may re-render while data arrives.
    problems = page.evaluate("""scope=>{const out=[];for(const b of document.querySelectorAll(scope+' button')){
      const st=getComputedStyle(b);if(b.offsetParent===null&&st.position!=='fixed')continue;
      b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();if(!r.width||!r.height)continue;
      if(r.width<43.9||r.height<43.9)out.push([b.textContent.trim(),'size',r.width,r.height]);
      const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(!(b===h||b.contains(h)))out.push([b.textContent.trim(),'covered'])}
      return out}""", scope)
    assert not problems, (scope, problems)


def run(engine):
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    out = ROOT / 'build' / 'ui-browser'
    out.mkdir(parents=True, exist_ok=True)
    try:
        with sync_playwright() as p:
            browser = getattr(p, engine).launch()
            page = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2).new_page()
            page.clock.install(time='2026-12-05T05:00:00')   # Saturday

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
            page.wait_for_function("academy.length>0&&window.LineaUI", timeout=30000)
            # Oggi: four tabs, shift search on the home page.
            assert page.locator('.ui-tab').count() == 4
            assert page.get_attribute('.ui-tab[data-view=oggi]', 'aria-current') == 'page'
            assert page.is_visible('#view-oggi') and not page.is_visible('#view-turno')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            # The day opens the picker on Oggi itself and drives the shift search.
            assert page.locator('.ui-day select option').count() == page.locator('#shiftDay option').count()
            day = page.locator('#shiftDay option').nth(1).get_attribute('value')
            page.select_option('.ui-day select', day)
            assert page.input_value('#shiftDay') == day and page.is_visible('#view-oggi')
            page.select_option('.ui-day select', page.locator('#shiftDay option').first.get_attribute('value'))
            page.fill('.ui-shift-form input', 'P034')
            page.click('.ui-shift-form button')
            page.wait_for_selector('#uiHome .ui-hero', timeout=20000)
            home = page.inner_text('#uiHome')
            assert 'P034' in home and 'PRIMA CORSA' in home and '05:30 Padova' in home and 'Noale' in home, home
            # v2: the whole shift as a time line, from the start to the end of the shift.
            assert page.locator('#uiHome .ui-tl-row').count() >= 3 and 'Fine turno' in home, home
            assert '463' in page.inner_text('#uiHome .ui-led'), home
            assert page.is_visible('#uiHome .ui-primary') and page.is_visible('#uiHome .ui-sim')
            big_enough(page, '#view-oggi')
            page.screenshot(path=str(out / f'{engine}-oggi.png'))
            page.evaluate("for(const e of document.querySelectorAll('*'))if(e.scrollTop)e.scrollTop=0;scrollTo(0,0)")
            page.screenshot(path=str(out / f'{engine}-oggi-top.png'))
            # The shift is remembered for the day: reopening the app shows it again.
            page.reload()
            page.wait_for_selector('#uiHome .ui-hero', timeout=30000)
            # Turno: the full list with the sticky start.
            page.click('text=Vedi tutte le corse del turno')
            assert page.is_visible('#view-turno') and page.is_visible('#shiftResult .shift-leg')
            assert page.get_attribute('.ui-tab[data-view=turno]', 'aria-current') == 'page'
            assert page.locator('#shiftResult .chip.led').count() > 0
            # GPX chosen automatically, others with the same places selectable by hand.
            sel = page.locator('#shiftResult select[aria-label="GPX della corsa delle 05:30"]')
            assert sel.input_value() != ''
            other = sel.locator('optgroup option', has_text='Padova - Noale - Treviso').first
            assert 'Altri GPX con Padova, Noale' in sel.locator('optgroup').first.get_attribute('label')
            assert sel.locator('optgroup[label^="Tutti i GPX della linea"]').count() == 1
            value = other.get_attribute('value')
            sel.select_option(value)
            page.wait_for_timeout(200)
            sel = page.locator('#shiftResult select[aria-label="GPX della corsa delle 05:30"]')
            assert sel.input_value() == value
            page.screenshot(path=str(out / f'{engine}-turno.png'))
            # Linee: map above the controls, recent line on the home page.
            page.click('.ui-tab[data-view=linee]')
            assert page.is_visible('.map-wrap') and page.is_visible('#academySearch')
            page.evaluate("pickAcademyRoute(academy.find(r=>r.id===1278)||academy[0])")
            # iPhone app: the native map is above the page, the web map must not appear too.
            page.evaluate("document.body.classList.add('native-preview')")
            assert not page.is_visible('.map-wrap')
            pad = page.evaluate("parseFloat(getComputedStyle(document.querySelector('.sidebar-scroll')).paddingTop)/innerHeight")
            assert 0.4 < pad < 0.48, pad   # free space under the native map, the page keeps its size
            page.evaluate("document.body.classList.remove('native-preview')")
            # Turno fields inside their box (no overlap of number and day).
            page.click('.ui-tab[data-view=turno]')
            a, b = page.locator('#shiftSearch').bounding_box(), page.locator('#shiftDay').bounding_box()
            assert a['y'] + a['height'] <= b['y'] + 0.5 or a['x'] + a['width'] <= b['x'] + 0.5, (a, b)
            page.click('.ui-tab[data-view=linee]')
            page.click('.ui-tab[data-view=oggi]')
            assert not page.is_visible('.map-wrap')
            assert page.locator('#uiHome .ui-chip').count() == 1
            cards = page.locator('#uiHome > .ui-card').all()
            for x, y in zip(cards, cards[1:]):
                bx, by = x.bounding_box(), y.bounding_box()
                assert bx['y'] + bx['height'] + 8 <= by['y'], ('home cards overlap', bx, by)
            # Deviazioni from Oggi, back to Oggi.
            page.click('.ui-detour-row')
            assert page.is_visible('#view-deviazioni')
            # v2: filters and one card per communication, with its type.
            assert page.locator('#view-deviazioni .comm-filter').count() >= 3 and page.locator('#view-deviazioni .comm-card').count() >= 1
            page.wait_for_timeout(700)
            assert page.locator('#view-deviazioni .comm-thumb').count() >= 1  # map preview of the detours
            page.screenshot(path=str(out / f'{engine}-comunicazioni.png'))
            page.click('#view-deviazioni .ui-back')
            assert page.is_visible('#view-oggi')
            # Altro: voice settings, data, version.
            page.click('.ui-tab[data-view=altro]')
            assert page.is_visible('#voiceToggle') and page.is_visible('#checkUpdates') and page.is_visible('#uiVersion')
            big_enough(page, '#view-altro')
            page.screenshot(path=str(out / f'{engine}-altro.png'))
            # Fermate (drive screen): grouped by town, towns behind the bus folded.
            page.wait_for_function("LineaUI.comuni", timeout=20000)
            page.click('.ui-tab[data-view=linee]')
            page.evaluate(STOPS)
            assert page.evaluate("JSON.stringify(LineaUI.stopTowns())") == '["Padova","Padova","Monselice","Este","Montagnana"]'
            page.evaluate("document.body.classList.add('navigating')")
            page.evaluate("document.getElementById('driveStops').click()")
            page.wait_for_selector('#uiStopsSheet:not([hidden])')
            assert page.is_visible('#uiStopsSheet'), 'the stops sheet opens during the navigation'
            towns = page.locator('.ui-stops-town strong').all_inner_texts()
            assert towns == ['Padova', 'Monselice', 'Este', 'Montagnana'], towns
            assert '2 fermate passate' in page.inner_text('.ui-stops-group.passed')
            assert page.locator('.ui-stops-group.passed .ui-stop').first.is_hidden()
            nxt = page.inner_text('.ui-stop.next')
            assert 'Monselice Autostazione' in nxt and '16 km' in nxt and 'prossima' in nxt.lower(), nxt
            assert 'Padova → Monselice → Este → Montagnana' == page.inner_text('#uiStopsRoute'), page.inner_text('#uiStopsRoute')
            big_enough(page, '#uiStopsSheet')
            page.screenshot(path=str(out / f'{engine}-fermate.png'))
            page.click('.ui-stop:has-text("Este Motta")')
            assert page.is_hidden('#uiStopsSheet') and not page.is_checked('#followToggle')
            page.evaluate("document.getElementById('driveStops').click()")
            assert page.is_visible('#uiStopsSheet')
            page.evaluate("document.body.classList.remove('navigating')")
            page.wait_for_timeout(100)
            assert page.is_hidden('#uiStopsSheet'), 'closed when the navigation ends, not shown on the next screen'
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
    print('UI checks passed on', engine)


for engine in ENGINES:
    run(engine)
