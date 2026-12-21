#!/usr/bin/env python3
"""Piano di guida: the events of a trip are one list for web, iOS and Android. A trip with
two detours (Padova - Vicenza) gets a question near each detour and a spoken note where
each detour ends; the web player fires each event once, in its window.

  python3 tests/plan-browser.py [chromium|webkit] [--chrome]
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

SETUP = """()=>{
 const base=academy.find(r=>r.id===645),pts=base.points;
 const bend=(a,b)=>pts.slice(a,b).map(([la,ln])=>[la+0.0006,ln]);
 const comms=[{number:9704,date:'2026-12-14',title:'Prova A',status:'valida',windows:[{from:'2026-12-15T08:30',to:'2026-12-17T14:00'}],detours:[]},
              {number:9705,date:'2026-12-14',title:'Prova B',status:'valida',windows:[{from:'2026-12-01T00:00',to:null}],detours:[]}];
 const A={id:9704645,base:645,communication:9704,category:base.category,line:base.line,variant:base.variant,name:base.name+' Deviazione',filename:'a.gpx',
  points:[...pts.slice(0,40),...bend(40,120),...pts.slice(120)],direction:'a',text:'t',leaveAtM:900,rejoinAtM:3000,baseLengthM:40000,offsetM:150};
 const B={...A,id:9705645,communication:9705,points:[...pts.slice(0,200),...bend(200,260),...pts.slice(260)],leaveAtM:20000,rejoinAtM:22000,offsetM:100};
 const both={...A,id:900006459,combined:true,name:base.name+' Deviazioni',
  parts:[{route:A.id,communication:9704,leaveAtM:900,rejoinAtM:3150,direction:'a',text:'t'},{route:B.id,communication:9705,leaveAtM:20150,rejoinAtM:22250,direction:'b',text:'u'}],
  points:[...pts.slice(0,40),...bend(40,120),...pts.slice(120,200),...bend(200,260),...pts.slice(260)]};
 deviazioniData={version:1,updatedAt:'2026-12-14T00:00:00Z',communications:comms,routes:[A,B,both]};
 detourRoutes.clear();detourManualOff.clear();
 pickAcademyRoute(base,false);
 return current.academy.id;
}"""


def main():
    server = sv.serve()
    base = f'http://127.0.0.1:{server.server_address[1]}'
    with sync_playwright() as p:
        browser = getattr(p, engine).launch(**({'channel': channel} if channel and engine == 'chromium' else {}))
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        page.clock.install(time='2026-12-16T10:00:00')

        def route(r):
            u = r.request.url
            if u.startswith(base):
                return r.continue_()
            if 'leaflet' in u and u.endswith('.js'):
                return r.fulfill(status=200, content_type='application/javascript', body=sv.LEAFLET_STUB)
            return r.abort()
        page.route('**/*', route)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(base + '/index.html')
        sv.all_views(page)
        page.wait_for_function('academy.length>0&&deviazioniData', timeout=30000)
        assert page.evaluate(SETUP) == 900006459
        plan = page.evaluate("nativeAlternative().prompts.map(p=>[p.ask===false?'say':'ask',Math.round(p.promptAt),p.part])")
        assert plan == [['ask', 900, 9704], ['say', 3150, None], ['ask', 20150, 9705], ['say', 22250, None]], plan
        # "Prossima cosa da fare" on the driving screen (same list and labels on the phones).
        nxt = page.evaluate("currentAlt=routeAlternative(),[nextEventText(300),nextEventText(2000),nextEventText(5000),nextEventText(19000)]")
        assert nxt[0].startswith('Tra 600 m: Deviazione ') and '9704' in nxt[0], nxt
        assert nxt[1] == 'Tra 1,2 km: Fine deviazione', nxt
        assert nxt[2] == '' and '9705' in nxt[3], nxt
        # v2 drive screen: the next event in its own orange line, the stop time and its deviation,
        # the night colours from the sun at the place.
        chip = page.evaluate("driveNextEvent='Tra 600 m: Fine deviazione';renderDriveStatus();[driveNext.hidden,driveNext.textContent]")
        assert chip == [False, 'Tra 600 m: Fine deviazione'], chip
        times = page.evaluate("""(()=>{const s={arrival:'07:48:00'},out=[];
          for(const d of [null,20,130,-70]){stopDelaySec=d;out.push(stopTimeInfo(s).text)}
          stopDelaySec=null;out.push(stopTimeInfo({arrival:'25:05:00'}).text,String(stopTimeInfo({})));return out})()""")
        assert times == ['prevista 07:48','in orario · 07:48','2 min in ritardo · 07:48','1 min in anticipo · 07:48','prevista 01:05','null'], times
        sun = page.evaluate("""[sunBelowHorizon(45.41,11.88,new Date(Date.UTC(2026,11,18,11))),sunBelowHorizon(45.41,11.88,new Date(Date.UTC(2026,11,18,19))),
          sunBelowHorizon(45.41,11.88,new Date(Date.UTC(2026,5,21,6))),sunBelowHorizon(45.41,11.88,new Date(Date.UTC(2026,5,21,20,30)))]""")
        assert sun == [False, True, False, True], sun
        # Web player: each event once, in its window; the spoken ones do not open the sheet.
        fired = page.evaluate("""()=>{
          const said=[];const orig=enqueueVoice;enqueueVoice=(t)=>said.push(t);
          document.getElementById('voiceToggle').checked=true;
          currentAlt=routeAlternative();switchPrompted=new Set();
          const asked=[];
          for(const a of [100,500,500,3120,3150,3200,19700,22240,22300]){
            document.getElementById('driveSwitchPrompt').hidden=true;
            switchPromptCheck(a,10);
            if(!document.getElementById('driveSwitchPrompt').hidden)asked.push([a,switchPromptPart]);
          }
          enqueueVoice=orig;return {said,asked};
        }""")
        assert fired['asked'] == [[500, 9704], [19700, 9705]], fired
        assert len(fired['said']) == 2 and all('Fine della deviazione' in t for t in fired['said']), fired
        assert not errors, errors
        browser.close()
    server.shutdown()
    print('Plan events checks passed on', engine)


if __name__ == '__main__':
    main()
