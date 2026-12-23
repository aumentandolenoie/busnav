#!/usr/bin/env python3
"""Lost GPS, old positions, off-route voice, communications left open, offline start, no
second reading of the data, shifts after midnight, interrupted trip, recovery of the page
inside the native apps.

  python3 tests/reliability-browser.py [chromium|webkit] [--chrome]
"""
import datetime
import hashlib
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
READY = "typeof Catalog!=='undefined'&&Catalog.ready&&window.LineaUI&&deviazioniData"
FAKE_GPS = """window.__gps={asked:0};navigator.geolocation.watchPosition=(ok,er)=>{__gps.ok=ok;__gps.er=er;return 7};
navigator.geolocation.clearWatch=()=>{};navigator.geolocation.getCurrentPosition=(ok,er)=>{__gps.asked++;if(__gps.answer)ok(__gps.answer())};"""


def sha(data):
    return hashlib.sha1(b'blob %d\0' % len(data) + data).hexdigest()


def main():
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    names = ['turni.json', 'turni-variazioni.json', 'deviazioni.json', 'stop-fixes.json', 'catalog-index.json',
             'catalog-geometry.json', 'comuni.json']
    tree = json.dumps({'tree': [{'path': p, 'type': 'blob', 'sha': sha((ROOT / p).read_bytes()), 'size': (ROOT / p).stat().st_size} for p in names]})
    with sync_playwright() as p:
        browser = getattr(p, engine).launch(**({'channel': channel} if channel and engine == 'chromium' else {}))

        def new_page(sw='block', init='', **kw):
            context = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers=sw, **kw)

            def route(r):
                u = r.request.url
                if u.startswith(base):
                    return r.continue_()
                if 'api.github.com' in u:
                    return r.fulfill(status=200, content_type='application/json', body=tree, headers={'Access-Control-Allow-Origin': '*'})
                return r.abort()                       # no other site: the app must work anyway
            if sw == 'block':
                context.route('**/*', route)
            page = context.new_page()
            page.errors = []
            page.on('pageerror', lambda e: page.errors.append(str(e)))
            if init:
                page.add_init_script(init)
            page.goto(base + '/')
            page.wait_for_function(READY, timeout=30000)
            return context, page

        # 1. The data is read once, then kept: a check online and a new opening read nothing again.
        context, page = new_page()
        page.wait_for_timeout(1500)
        asked = []
        page.on('request', lambda r: asked.append(r.url) if r.url.startswith(base) and r.url.split('?')[0].endswith('.json') else None)
        assert page.evaluate('DataStore.refresh(true)') == []
        page.reload()
        page.wait_for_function(READY, timeout=30000)
        page.wait_for_timeout(500)
        assert not [u for u in asked if any(u.endswith(n) for n in names)], asked
        assert not page.errors, page.errors

        # 2. An open communication, and the GPX picked in it, stay as they are.
        got = page.evaluate("""()=>{commFilter='all';LineaUI.show('deviazioni');renderDetourList();
          const d=[...document.querySelectorAll('#detourList details')].find(x=>x.querySelector('select')&&x.querySelector('select').options.length>1)||document.querySelector('#detourList details');
          d.open=true;const s=d.querySelector('select');if(s)s.value='1';const key=commKey(d),same=d;
          renderDetourList();const quiet=document.contains(same);          // nothing changed: not even redrawn
          deviazioniData={...deviazioniData};renderDetourList();            // new data
          const n=[...document.querySelectorAll('#detourList details')].find(x=>commKey(x)===key);
          return {quiet,open:n.open,pick:n.querySelector('select')?.value??null,had:!!s}}""")
        assert got['quiet'] and got['open'] and (not got['had'] or got['pick'] == '1'), got

        # 2b. Oggi redrawn by data that arrives: the text being typed and the tap are not lost.
        page.evaluate("LineaUI.show('oggi')")
        page.focus('.ui-shift-form input')
        page.keyboard.type('P0')
        page.evaluate('LineaUI.refresh()')
        page.keyboard.type('85')
        assert page.input_value('.ui-shift-form input') == 'P085'
        box = page.locator('.ui-detour-row').bounding_box()
        page.mouse.move(box['x'] + 40, box['y'] + box['height'] / 2)
        page.mouse.down()
        page.evaluate('LineaUI.refresh()')
        page.mouse.up()
        page.wait_for_function("LineaUI.view==='deviazioni'", timeout=3000)
        page.evaluate("LineaUI.show('oggi');document.querySelector('#uiHome').dataset.x='1';document.querySelector('.ui-detour-row').id='old'")
        page.wait_for_timeout(400)
        page.evaluate('LineaUI.refresh()')
        assert page.locator('#old').count() == 0, 'with no finger on it the page is redrawn at once'
        context.close()

        # 3. GPS: old positions ignored, silence announced, standing still is not a lost signal,
        #    off-route said once.
        context, page = new_page(init=FAKE_GPS)
        got = page.evaluate("""async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms)),out={};
          const route=academy.find(r=>r.category==='Extraurbano'&&r.points.length>300);pickAcademyRoute(route,false);await roadGuidanceReady;await startGPS();
          const pos=(m,age=0,off=0)=>{const q=pointAt(current.points,current.dists,m);return {coords:{latitude:q.lat+off,longitude:q.lng+off,accuracy:8,speed:12,heading:0},timestamp:Date.now()-age}};
          for(let i=0;i<4;i++){__gps.ok(pos(1000+i*12));await wait(300)}
          out.at=lastAlong;__gps.ok(pos(1300,60000));out.old=lastAlong;
          __gps.answer=()=>pos(1036);await wait(16000);out.still=$('driveDistance').textContent;out.asked=__gps.asked;
          __gps.answer=null;await wait(23500);out.lost=[$('driveDistance').textContent,$('gpsStatus').textContent,$('driveStopDistance').textContent,voicePositionOk];
          __gps.ok(pos(1060));out.back=[$('driveDistance').textContent,$('gpsStatus').textContent,voicePositionOk];
          const said=[],speak=enqueueVoice;enqueueVoice=m=>{said.push(m);return true};
          for(let i=0;i<5;i++){__gps.ok(pos(1080+i*12,0,.01));await wait(150)}
          enqueueVoice=speak;out.said=said;endNavigationNow();out.timer=gpsTimer;return out}""")
        assert abs(got['old'] - got['at']) < 1, got
        assert got['asked'] >= 1 and 'assente' not in got['still'], got
        assert got['lost'][0] == 'Segnale GPS assente' and got['lost'][2] == '' and got['lost'][3] is False, got
        assert 'assente' not in got['back'][0] and got['back'][2] is True, got
        assert len(got['said']) == 1 and 'fuori dal percorso' in got['said'][0], got
        assert got['timer'] is None and not page.errors, (got, page.errors)

        # 4. A trip interrupted by the phone is offered again; one ended by the driver is not.
        page.evaluate("async()=>{pickAcademyRoute(academy.find(r=>r.points.length>300),false);await startGPS()}")
        page.reload()
        page.wait_for_function(READY, timeout=30000)
        page.wait_for_selector('.ui-interrupted', timeout=5000)
        page.click('.ui-interrupted .ui-primary')
        page.wait_for_function('navigationFullscreen&&watcher!==null', timeout=15000)
        page.evaluate('endNavigationNow()')
        page.reload()
        page.wait_for_function(READY, timeout=30000)
        page.wait_for_timeout(500)
        assert page.locator('.ui-interrupted').count() == 0 and not page.errors, page.errors
        context.close()

        # 5. After midnight the shift of the evening goes on until its last trip.
        clock = """(()=>{const real=Date,t0=real.now(),start=new real(%s).getTime();
          globalThis.Date=class extends real{constructor(...a){super(...(a.length?a:[start+real.now()-t0]))}static now(){return start+real.now()-t0}}})();"""
        context, page = new_page(init=clock % '2027,0,20,23,55')
        page.evaluate("async()=>{setShiftDate('2027-01-20');shiftSearch.value='P059';await searchShift()}")
        evening = page.evaluate("[shiftShown.legs[shiftIndexNow(shiftShown)]?.dep,shiftActions().now?.label||shiftActions().start.label]")
        assert evening[0] == '23:50' and '23:50' in evening[1], evening
        page.evaluate("()=>{shiftRun={code:'P059',day:'weekday',date:'2027-01-20',index:shiftIndexNow(shiftShown),end:Turni.endClock(shiftShown)};saveShiftRun()}")
        page.close()                                    # app opened again 25 minutes later
        page = context.new_page()
        page.errors = []
        page.on('pageerror', lambda e: page.errors.append(str(e)))
        page.add_init_script(clock % '2027,0,21,0,20')
        page.goto(base + '/')
        page.wait_for_function(READY, timeout=30000)
        assert page.evaluate("!!savedShiftRun()&&new Date().getDate()===21")
        page.evaluate("restoreShiftRun()")
        page.wait_for_function("shiftShown?.code==='P059'", timeout=10000)
        assert page.evaluate("[shiftShown.date,shiftIsNow(shiftShown),shiftActions().running,shiftShown.legs[shiftIndexNow(shiftShown)].dep,shiftShown.legs.at(-1).dep]") == ['2027-01-20', True, True, '23:50', '00:35']
        assert page.evaluate("shiftDayOpen('2027-01-20',1000)") is False
        assert not page.errors, page.errors
        context.close()

        # 5b. The frame and Oggi point to the trip to drive, like the main button: in the pause
        #     after the 07:25 of P096 it is the 14:35, not the trip just finished.
        context, page = new_page(init=clock % '2026,11,23,7,30')
        page.evaluate("async()=>{setShiftDate('2026-12-23');$('shiftSchool').value='school';shiftSearch.value='P096';await searchShift()}")
        framed = "[...document.querySelectorAll('#shiftResult .shift-leg.current .shift-time')].map(e=>e.textContent.slice(0,5))"
        page.evaluate("LineaUI.show('turno')")
        assert page.evaluate(framed) == ['07:25'], page.evaluate(framed)
        page.evaluate("async()=>{navigator.geolocation.watchPosition=()=>7;navigator.geolocation.clearWatch=()=>{};shiftActions().now.run();await new Promise(r=>setTimeout(r,2500))}")
        assert page.evaluate(framed) == ['07:25'], 'the trip being driven'
        page.evaluate("()=>{shiftArrived()}")
        page.wait_for_timeout(500)
        page.evaluate("()=>{pauseShift?.()}") if page.evaluate("typeof pauseShift==='function'") else page.evaluate("()=>{closeShiftSheet()}")
        page.evaluate("LineaUI.show('turno')")
        assert page.evaluate(framed) == ['14:35'], page.evaluate(framed)
        assert '14:35' in page.evaluate("shiftActions().start.label")
        page.evaluate("LineaUI.show('oggi')")
        home = page.inner_text('#uiHome')
        assert 'PROSSIMA CORSA' in home and 'partita alle' not in home, home
        assert not page.errors, page.errors
        context.close()

        # 6. Inside the native apps: the page closed by the phone finds the trip again.
        native = """window.__posted=[];window.webkit={messageHandlers:{lineaPilot:{postMessage:m=>__posted.push(JSON.parse(JSON.stringify(m)))}}};"""
        context, page = new_page(init=native)
        page.evaluate("async()=>{pickAcademyRoute(academy.find(r=>r.points.length>300),false);await startGPS()}")
        run = page.evaluate("__posted.find(m=>m.type==='start').resume")
        assert run and run['id'] is not None, run
        page.reload()
        page.wait_for_function(READY, timeout=30000)
        page.wait_for_function("__posted.some(m=>m.type==='webReady')", timeout=5000)
        page.evaluate("run=>window.lineaPilotNativeReceive('resume',{run})", run)
        page.wait_for_function("__posted.some(m=>m.type==='webResumed')", timeout=15000)
        assert page.evaluate("[nativeActive,current.academy.id]") == [True, run['id']]
        assert not page.evaluate("__posted.some(m=>m.type==='stop')"), 'the native guide must not be stopped'
        assert not page.errors, page.errors
        context.close()

        # 7. Second opening without network, after a single visit (service worker + device data).
        if engine == 'chromium':
            context, page = new_page(sw='allow')
            page.wait_for_function("navigator.serviceWorker.ready.then(r=>!!r.active)", timeout=20000)
            page.wait_for_timeout(1500)
            context.set_offline(True)
            page.reload()
            page.wait_for_function(READY, timeout=20000)
            got = page.evaluate("async()=>{pickAcademyRoute(academy.find(r=>r.points.length>300),false);const d=await loadTurni();return [academy.length,!!current,Object.keys(d.days).length>0,typeof L.map]}")
            assert got[0] > 900 and got[1] and got[2] and got[3] == 'function', got
            assert not page.errors, page.errors
            context.close()

        # 9. Timetable: downloaded again after a day, replaced only by a complete and valid one.
        context, page = new_page()
        got = page.evaluate("""async()=>{
          const zip=async(trips,end)=>{const z=new JSZip();z.file('routes.txt','route_id,route_short_name,route_type\\nr1,E001,3\\n');
            z.file('trips.txt','route_id,service_id,trip_id\\n'+Array.from({length:trips},(_,i)=>'r1,s,t'+i).join('\\n')+'\\n');
            z.file('stops.txt','stop_id,stop_name,stop_lat,stop_lon\\na,A,45.1,11.8\\nb,B,45.2,11.9\\n');
            z.file('stop_times.txt','trip_id,arrival_time,departure_time,stop_id,stop_sequence\\n'+Array.from({length:trips},(_,i)=>'t'+i+',08:00:00,08:00:00,a,1\\nt'+i+',08:10:00,08:10:00,b,2').join('\\n')+'\\n');
            z.file('calendar.txt','service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\\ns,1,1,1,1,1,1,1,20200101,'+end+'\\n');
            return z.generateAsync({type:'blob'})};
          let next=await zip(40,'20991231'),n=0;downloadGTFSBlob=async()=>{n++;return next};
          const out={};await initializeGTFS(true);out.first=feed.tripsByRoute.get('r1').length;
          out.sameDay=[await refreshGTFSDaily(),n];
          const later=()=>saveGtfsMeta({checked:0,tried:0});
          next=await zip(3,'20991231');later();out.broken=[await refreshGTFSDaily(),feed.tripsByRoute.get('r1').length];
          next=await zip(45,'20210101');later();out.expired=await refreshGTFSDaily();
          next=await zip(50,'20991130');later();navigationFullscreen=true;out.driving=await refreshGTFSDaily();navigationFullscreen=false;
          later();out.good=[await refreshGTFSDaily(),feed.tripsByRoute.get('r1').length,gtfsDateText()];
          later();out.unchanged=[await refreshGTFSDaily(),!!gtfsMeta().checked];return out}""")
        assert got['first'] == 40 and got['sameDay'] == [False, 1], got
        assert got['broken'] == [False, 40] and got['expired'] is False and got['driving'] is False, got
        assert got['good'][:2] == [True, 50] and '30/11/2099' in got['good'][2] and got['unchanged'] == [False, True], got
        context.close()

        # 8. Newest version: read from the short list, whatever the installed one is.
        context, page = new_page()
        got = page.evaluate("""async()=>{const real=fetch;window.LINEAPILOT_BUILD_TAG='android-preview-000000000000';
          window.fetch=(u,o)=>String(u).includes('app-versions.json')?Promise.resolve(new Response(JSON.stringify({'android-preview':{tag:'android-preview-111111111111',url:'https://github.com/aumentandolenoie/busnav/releases/download/x/LineaPilot-debug.apk',published:'2026-12-22T17:35:00Z'}}))):real(u,o);
          await checkForAppUpdates(true);return [$('appUpdateBanner').hidden,availableUpdate?.tag]}""")
        assert got == [False, 'android-preview-111111111111'], got
        context.close()
        browser.close()
    server.shutdown()
    print('Reliability checks passed on', engine, datetime.date.today())


if __name__ == '__main__':
    main()
