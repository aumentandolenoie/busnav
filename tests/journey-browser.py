"""Back-to-back trips on one GPX (P034 saturday: Padova → Noale 05:30, Noale → Treviso 06:04,
same bus, no stop): one navigation on "Padova - Noale - Treviso", the shift moves to the
Noale → Treviso trip on its own at Noale without stopping, the terminus sheet comes only at
Treviso. A stop at the change (P408 weekday Este → Monselice + Monselice → Conselve, 8 min)
opens the usual terminus sheet."""
import importlib.util, pathlib, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sv', ROOT / 'tests' / 'safari-voice-browser.py')
sv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sv)
ENGINES = [a for a in sys.argv[1:] if not a.startswith('--')] or ['chromium', 'webkit']
channel = 'chrome' if '--chrome' in sys.argv else None


def open_shift(page, base, code):
    page.fill('#shiftSearch', code)
    page.press('#shiftSearch', 'Enter')
    page.wait_for_selector('#shiftResult .shift-sim', timeout=20000)


def run(engine):
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    out = ROOT / 'build'
    out.mkdir(exist_ok=True)
    try:
        with sync_playwright() as p:
            browser = getattr(p, engine).launch(**({'channel': channel} if channel and engine == 'chromium' else {}))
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
            sv.all_views(page)
            page.wait_for_function("Catalog.ready", timeout=30000)
            # Timetable read but without these trips: the wait for the stops is in tests/shift-wait-browser.py.
            page.evaluate("feed={routes:[],routesById:new Map(),tripsByRoute:new Map(),timesByTrip:new Map(),stopsById:new Map(),shapesById:new Map(),calendar:[],calendarDates:[]}")
            open_shift(page, base, 'P034')
            listing = page.inner_text('#shiftResult')
            # Noale → Treviso has two GPX (with or without Hub Madonnina): until one is chosen
            # the journey cannot be built, and the list says so.
            assert 'Scegli il GPX della corsa delle 06:04' in listing, listing
            page.evaluate("(()=>{const s=currentShift()||shiftShown;for(const l of s.legs)if(l.desc==='NOALE - TREVISO')shiftChoices[Turni.tripKey(l)]=516;saveShiftChoices();renderShift()})()")
            listing = page.inner_text('#shiftResult')
            assert 'Prosegue senza fermarsi con la corsa successiva' in listing, listing
            page.screenshot(path=str(out / f'journey-list-{engine}.png'), full_page=True)
            page.evaluate("setShiftSimSpeed(10)")
            page.click('.shift-sim')
            page.wait_for_function("!!simulation&&shiftRun&&shiftRun.split!=null", timeout=20000)
            first = page.evaluate("({route:current.academy.id,index:shiftRun.index,split:shiftRun.split,dep:currentShift().legs[shiftRun.index].dep,total:current.dists.at(-1)})")
            assert first['route'] in (516, 517) and first['dep'] == '05:30', first
            assert 20000 < first['split'] < first['total'] - 10000, first
            # Jump close to Noale: the trip changes on its own, navigation goes on.
            page.evaluate("simIndex=shiftRun.split-200")
            page.wait_for_function("currentShift().legs[shiftRun.index].dep==='06:04'", timeout=20000)
            assert page.evaluate("!!simulation&&current.academy.id") == first['route']
            assert page.is_hidden('#shiftSheet')
            # Treviso: the terminus sheet for the Noale → Treviso trip.
            page.evaluate("simIndex=current.dists.at(-1)-150")
            page.wait_for_function("!document.getElementById('shiftSheet').hidden", timeout=20000)
            assert page.evaluate("shiftRun.done") == page.evaluate("shiftRun.index")
            page.screenshot(path=str(out / f'journey-terminus-{engine}.png'))
            page.evaluate("endShift();showWizardStep(0)")
            # A stop at the change of trip: the usual terminus sheet at the intermediate place.
            page.clock.set_system_time('2026-12-02T13:00:00')  # Wednesday
            page.evaluate("fillShiftDays&&fillShiftDays()")
            # Any weekday shift whose journey resolves and has a stop at the change of trip.
            code = page.evaluate("""(()=>{for(const [c,s] of Object.entries(turniData.days.weekday.shifts)){const sh={...s,code:c,day:'weekday'};
               for(let i=0;i<s.legs.length;i++){const j=s.legs[i].journey;if(j&&j.part===0&&j.pause>0&&shiftJourney(i,sh))return c}}return null})()""")
            assert code, 'no weekday journey with a stop'
            open_shift(page, base, code)
            idx = page.evaluate("""(()=>{const s=currentShift()||shiftShown;return s.legs.findIndex((l,i)=>l.journey&&l.journey.part===0&&l.journey.pause>0&&shiftJourney(i,s))})()""")
            page.evaluate(f"(()=>{{const s=currentShift()||shiftShown;shiftRun={{code:s.code,day:s.day,date:s.date,index:{idx},sim:true}};startShiftLeg({idx})}})()")
            page.wait_for_function("!!simulation&&shiftRun.split!=null&&shiftRun.splitPause", timeout=20000)
            page.evaluate("simIndex=shiftRun.split-150")
            page.wait_for_function("!document.getElementById('shiftSheet').hidden", timeout=20000)
            assert page.evaluate("shiftRun.done") == idx
            print('pause at the change of trip:', code, idx)
            page.evaluate("endShift();showWizardStep(0)")
            # Padova → Noale with the whole Padova - Noale - Treviso GPX chosen by hand, the
            # Noale → Treviso GPX not chosen: still one journey. At Treviso the next trip is
            # Treviso → Noale, never Noale → Treviso again (field report 1 Dec 2026).
            page.clock.set_system_time('2026-12-05T05:00:00')  # Saturday
            page.evaluate("fillShiftDays&&fillShiftDays()")
            page.evaluate("for(const k of Object.keys(shiftChoices))delete shiftChoices[k];saveShiftChoices()")
            open_shift(page, base, 'P034')
            page.evaluate("(()=>{const s=currentShift()||shiftShown;const a=s.legs.find(l=>l.dep==='05:30');shiftChoices[Turni.legKey(a)]=516;saveShiftChoices();renderShift()})()")
            assert 'Prosegue senza fermarsi con la corsa successiva' in page.inner_text('#shiftResult')
            for missed in (False, True):
                page.click('.shift-sim')
                page.wait_for_function("!!simulation&&shiftRun&&shiftRun.split!=null", timeout=20000)
                assert page.evaluate("current.academy.id") == 516
                if missed:   # the change of trip at Noale not detected: arrival at Treviso
                    page.evaluate("shiftArrived()")
                else:
                    page.evaluate("simIndex=shiftRun.split-200")
                    page.wait_for_function("currentShift().legs[shiftRun.index].dep==='06:04'", timeout=20000)
                    page.evaluate("simIndex=current.dists.at(-1)-150")
                page.wait_for_function("!document.getElementById('shiftSheet').hidden", timeout=20000)
                state = page.evaluate("(()=>{const s=currentShift();return [s.legs[shiftRun.done].desc,s.legs[Turni.nextDriven(s,shiftRun.done)].desc]})()")
                assert state == ['NOALE - TREVISO', 'TREVISO - NOALE'], (missed, state)
                assert 'TREVISO' in page.inner_text('#shiftSheet').upper()
                page.evaluate("endShift();showWizardStep(0);shiftRun=null;localStorage.removeItem('lineapilot-shift-run')")
                open_shift(page, base, 'P034')
            print('whole GPX chosen for the first trip: one journey')
            # Field report 29 Dec 2026 (P004): the whole GPX chosen for both trips, or already
            # there for both (P335), or the second one still to choose (Sottomarina - Piove -
            # Padova): at the end the next trip is the one after, never the second again.
            page.clock.set_system_time('2026-12-30T05:00:00')  # Wednesday, no school
            page.evaluate("fillShiftDays&&fillShiftDays()")
            for code, dep, gpx, done, nxt in (('P004', '14:00', 968, '14:30', '15:30'), ('P004', '14:00', 530, '14:30', '15:30'),
                                              ('P335', '17:25', None, '18:10', '18:55'), ('P001', '13:05', None, '13:47', None),
                                              ('P110', '07:05', 967, '07:58', None)):
                state = page.evaluate("""async([code,dep,gpx])=>{
                  for(const k of Object.keys(shiftChoices))delete shiftChoices[k];
                  const f=Turni.find(turniData,'weekdayns',code),s=shiftShown={...f,date:todayISO(),legs:f.legs.map(l=>({...l}))},i=s.legs.findIndex(l=>l.dep===dep);
                  if(gpx)for(const l of [s.legs[i],s.legs[i+1]])shiftChoices[Turni.legKey(l)]=gpx;
                  shiftRun={code,day:'weekdayns',date:s.date,index:i,end:Turni.endClock(s)};startShiftLeg(i);
                  const t=current.dists.at(-1);for(let m=0;m<t;m+=25)shiftTrack(m,3);shiftTrack(t-5,3);
                  const n=Turni.nextDriven(s,shiftRun.done),r=[s.legs[shiftRun.done].dep,n<0?null:s.legs[n].dep];closeShiftSheet();stopNavigation();shiftRun=null;return r}""", [code, dep, gpx])
                assert state[0] == done and (nxt is None or state[1] == nxt), (code, gpx, state)
            # Out and back is two trips, whatever the choice.
            assert page.evaluate("""()=>{const out=[];for(const [d,x] of Object.entries(turniData.days))for(const [c,f] of Object.entries(x.shifts))for(let i=0;i<f.legs.length-1;i++){
              const a=f.legs[i],b=f.legs[i+1];if(a.kind!=='service'||b.kind!=='service'||!Number.isInteger(b.route))continue;const p=Turni.places(a.desc)[0],q=Turni.places(b.desc).at(-1);
              if(!p||!q||p[0]!==q[0])continue;const s={...f,code:c,day:d,date:todayISO()};shiftShown=s;for(const k of Object.keys(shiftChoices))delete shiftChoices[k];
              shiftChoices[Turni.legKey(a)]=shiftChoices[Turni.legKey(b)]=b.route;if(shiftJourney(i,s)?.part===0)out.push(c+' '+a.dep)}
              for(const k of Object.keys(shiftChoices))delete shiftChoices[k];return out}""") == []
            # A temporary detour of the whole GPX is kept, and the change of trip stays in place.
            if page.evaluate("(deviazioniData?.routes||[]).some(r=>r.base===526&&r.communication===722)"):
                page.clock.set_system_time('2026-12-31T19:00:00')
                state = page.evaluate("""()=>{const f=Turni.find(turniData,'weekdayns','P120'),s=shiftShown={...f,date:'2026-12-31',legs:f.legs.map(l=>({...l}))},i=s.legs.findIndex(l=>l.dep==='19:20');
                  for(const l of [s.legs[i],s.legs[i+1]])shiftChoices[Turni.legKey(l)]=526;
                  shiftRun={code:'P120',day:'weekdayns',date:s.date,index:i,end:Turni.endClock(s)};startShiftLeg(i);
                  const j=shiftJourney(i,s),p=pointAt(j.route.points.map(([lat,lng])=>({lat,lng})),shapeMetrics(j.route.points.map(([lat,lng])=>({lat,lng}))),j.split),q=pointAt(current.points,current.dists,shiftRun.split);
                  const r=[current.academy.id,metres(p,q)];const t=current.dists.at(-1);for(let m=0;m<t;m+=25)shiftTrack(m,3);shiftTrack(t-5,3);r.push(shiftRun.done-i);closeShiftSheet();stopNavigation();shiftRun=null;
                  for(const k of Object.keys(shiftChoices))delete shiftChoices[k];return r}""")
                assert state[0] == 722526 and state[1] < 60 and state[2] == 1, state
            page.clock.set_system_time('2026-12-05T05:00:00')  # Saturday
            page.evaluate("fillShiftDays&&fillShiftDays()")
            print('whole GPX on both trips: one journey, out and back never')
            # P023 saturday: Padova → Maserà (GPX to choose), Maserà → Olmo → Anguillara → S. Siro →
            # Agna (no GPX of its own). The company GPX "21 | Padova - Olmo - Anguillara - S. Siro -
            # Agna (deviazione)" can be chosen for the second trip alone, or for the first so the
            # two are driven as one.
            page.evaluate("endShift();showWizardStep(0);shiftRun=null;localStorage.removeItem('lineapilot-shift-run')")
            open_shift(page, base, 'P023')
            res = page.evaluate("""(()=>{const s=currentShift()||shiftShown;const g=academy.find(r=>r.name==='21 | Padova - Olmo - Anguillara - S. Siro - Agna (deviazione)');
              const a=s.legs.findIndex(l=>l.dep==='14:00'),b=s.legs.findIndex(l=>l.dep==='14:30');
              const selA=document.querySelector('#shiftResult select[aria-label="GPX della corsa delle 14:00"]'),selB=document.querySelector('#shiftResult select[aria-label="GPX della corsa delle 14:30"]');
              const inB=!!selB&&[...selB.options].some(o=>+o.value===g.id),inA=!!selA&&[...selA.options].some(o=>+o.value===g.id);
              shiftChoices[Turni.legKey(s.legs[a])]=g.id;saveShiftChoices();renderShift();
              const j=shiftJourney(a,s),jb=shiftJourney(b,s);
              const text=document.getElementById('shiftResult').innerText;
              delete shiftChoices[Turni.legKey(s.legs[a])];saveShiftChoices();renderShift();
              return {inA,inB,route:j&&j.route.id===g.id,b:j&&j.b===b,part1:jb&&jb.part===1,split:j?Math.round(j.split):null,text:/Prosegue senza fermarsi con la corsa successiva/.test(text)}})()""")
            print('P023 Maserà:', res)
            assert res['inA'] and res['inB'] and res['route'] and res['b'] and res['part1'] and res['text'] and 4000 < res['split'] < 20000, res
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
    print('Journey checks passed on', engine)


for engine in ENGINES:
    run(engine)
