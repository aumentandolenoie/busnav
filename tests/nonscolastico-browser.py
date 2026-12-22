"""Extraurban non-school shifts: the calendar choice picks them from 24/12/2026, not before."""
import importlib.util, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sv)
LOOK = """async([d,s,q])=>{setShiftDate(d);if(s)setShiftSchool(s==='nonschool');$('shiftSearch').value=q;await searchShift();
  return {day:shiftShown&&shiftShown.day,legs:shiftShown&&shiftShown.legs.length,hint:$('shiftHint').textContent,
          kicker:document.querySelector('.ui-kicker')?.textContent||'',home:document.getElementById('uiHome')?.innerText||''}}"""

for engine in [a for a in sys.argv[1:] if not a.startswith('--')] or ['chromium', 'webkit']:
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    try:
        with sync_playwright() as p:
            browser = getattr(p, engine).launch()
            page = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block', timezone_id='Europe/Rome').new_page()
            page.clock.install(time='2026-12-22T15:00:00+01:00')
            page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else
                       r.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB)
                       if 'leaflet' in r.request.url and r.request.url.endswith('.js') else r.abort())
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(base + '/index.html')
            page.wait_for_function('academy.length>0&&window.LineaUI', timeout=60000)
            look = lambda *a: page.evaluate(LOOK, list(a))
            assert look('2026-12-23', 'nonschool', 'P004')['day'] == 'weekday'
            free = look('2026-12-24', 'nonschool', 'P004')
            assert free['day'] == 'weekdayns' and 'non scolastico' in free['kicker'] and '14:00' in free['home'], free
            page.screenshot(path=str(ROOT / 'build' / f'nonscolastico-{engine}.png'))
            school = look('2026-12-24', 'school', 'P004')
            assert school['day'] == 'weekday' and 'scolastico' in school['kicker'] and 'non scolastico' not in school['kicker'], school
            only = look('2026-12-24', 'school', 'P001')
            assert only['day'] is None and 'calendario non scolastico' in only['hint'], only
            assert look('2026-12-28', 'nonschool', 'P001')['day'] == 'weekdayns'
            assert look('2027-01-02', 'nonschool', 'P149')['day'] == 'saturday'
            # Christmas holidays start on "Non scolastico"; a change stays among the closed days.
            page.evaluate("localStorage.clear();shiftSchoolClosed=null")
            assert look('2026-12-23', '', 'P004')['day'] == 'weekday'
            assert look('2026-12-24', '', 'P004')['day'] == 'weekdayns'
            assert look('2027-01-05', '', 'P004')['day'] == 'weekdayns'
            assert look('2027-01-07', '', 'P004')['day'] == 'weekday'
            assert look('2026-12-28', 'school', 'P004')['day'] == 'weekday'
            assert look('2026-12-29', '', 'P004')['day'] == 'weekday'
            page.evaluate("localStorage.removeItem('lineapilot-shift-school-closed')")
            assert look('2027-01-07', 'nonschool', 'P004')['day'] == 'weekdayns'
            assert look('2026-12-30', '', 'P004')['day'] == 'weekdayns'
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
    print('Non-school shift checks passed on', engine)
