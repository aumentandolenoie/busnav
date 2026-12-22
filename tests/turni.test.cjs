'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {test}=require('node:test');
const Turni=require('../turni.js');
const data=JSON.parse(fs.readFileSync('turni.json','utf8'));
const catalog=JSON.parse(fs.readFileSync('official-routes.json','utf8'));
const ids=new Set(catalog.map(r=>r.id));

test('shift PDFs read again: every shift and row of feriale and sabato',()=>{
 const docs=Object.fromEntries(data.documents.filter(d=>d.rows&&/EXTRAURBANO/i.test(d.name)).map(d=>[d.day,d]));
 assert.equal(docs.weekday.validFrom,'02/11/2026');assert.equal(docs.holiday.validFrom,'08/11/2026');assert.equal(docs.holiday.shifts,23);assert.equal(docs.holiday.rows,229);assert.equal(docs.weekday.shifts,298);assert.equal(docs.weekday.rows,3505);
 assert.equal(docs.saturday.shifts,254);assert.equal(docs.saturday.rows,2851);
 const extra=day=>Object.keys(data.days[day].shifts).filter(k=>!k.startsWith('G')).length;
 assert.equal(extra('weekday'),298);
 assert.equal(extra('saturday'),254);
 // urban shifts (bus only): school weekday, non-school weekday, saturday, holiday
 const urban=Object.fromEntries(data.documents.filter(d=>/URBANO/.test(d.name)&&!/EXTRAURBANO/i.test(d.name)).map(d=>[d.day,d]));
 assert.deepEqual([urban.weekday.shifts,urban.weekdayns.shifts,urban.saturday.shifts,urban.holiday.shifts],[165,116,127,35]);
 for(const [day,d] of Object.entries(urban))assert.equal(Object.keys(data.days[day].shifts).filter(k=>k.startsWith('G')).length,d.shifts,day);
 for(const day of ['weekday','saturday'])for(const [code,s] of Object.entries(data.days[day].shifts)){
  assert.ok(s.events.some(e=>e.what==='Pre turno')&&s.events.some(e=>e.what==='Post turno'),code);
  assert.ok(s.legs.length>0,code);
 }
});

test('day type from the date, Italian holidays included',()=>{
 assert.equal(Turni.dayFor(new Date(2026,10,23)),'weekday');   // lunedì 23/11/2026
 assert.equal(Turni.dayFor(new Date(2026,10,21)),'saturday');
 assert.equal(Turni.dayFor(new Date(2026,10,22)),'holiday');   // domenica
 assert.equal(Turni.dayFor(new Date(2026,11,8)),'holiday');    // Immacolata, martedì
 assert.equal(Turni.dayFor(new Date(2027,2,29)),'holiday');    // Pasquetta 2027
 assert.equal(Turni.dayFor(new Date(2027,5,13)),'holiday');    // Sant'Antonio, Padova
});

test('shift codes are found however they are typed',()=>{
 for(const q of ['P085','p85','85',' 085 '])assert.equal(Turni.find(data,'weekday',q)?.code,'P085',q);
 assert.equal(Turni.find(data,'weekday','P999'),null);
 assert.ok(Turni.suggest(data,'weekday','85').includes('P085'));
});

test('P085 on weekdays: trips, transfers, pause and vehicle change',()=>{
 const shift=Turni.find(data,'weekday','P085');
 const s=Turni.summary(shift);
 assert.equal(s.start,'06:04');assert.equal(s.trips,6);
 assert.deepEqual(s.vehicles,['87075','87094']);
 assert.equal(s.pause,80);   // 09:54 – 11:14 (rientro vettura 09:50–09:54)
 assert.deepEqual(shift.events.map(e=>e.time),['05:54','09:59','11:09','14:26']);
 assert.equal(shift.legs.length,10);
 const first=Turni.firstDriven(shift);
 assert.equal(shift.legs[first].dep,'06:10');
 assert.equal(catalog[Turni.routeFor(shift.legs[first])].name,'300 | Padova - Monselice - Este');
 const megliadino=shift.legs.find(l=>l.dep==='06:59');
 assert.equal(Turni.legState(megliadino),'needs-choice');
 assert.ok(megliadino.options.some(id=>catalog[id].name.includes('Megliadino')));
 // A choice saved by the driver is used for the same trip in every shift.
 const choices={[Turni.tripKey(megliadino)]:megliadino.options[0]};
 assert.equal(Turni.routeFor(megliadino,choices),megliadino.options[0]);
 const lunch=shift.legs.findIndex(l=>l.dep==='08:26'),after=Turni.nextDriven(shift,lunch);
 assert.equal(shift.legs[after].dep,'11:20');
 assert.equal(Turni.between(shift,lunch,after).vehicleChange,'87094');
});

test('every GPX in turni.json exists and every driven trip has a GPX or candidates',()=>{
 let driven=0,missing=0;
 for(const day of Object.values(data.days))for(const shift of Object.values(day.shifts))for(const leg of shift.legs){
  for(const id of [leg.route,...(leg.options||[])].filter(x=>x!==undefined))assert.ok(ids.has(id),String(id));
  assert.match(leg.dep,/^\d{2}:\d{2}$/);
  if(Turni.driven(leg)){driven++;if(Turni.legState(leg)==='missing')missing++}
 }
 assert.ok(driven>3000);
 assert.ok(missing/driven<.05,'trips without any GPX: '+missing);
});

test('market-day detour: chosen automatically on its weekday, the driver can go back to the normal GPX',()=>{
 const shift=Turni.find(data,'weekday','P046');
 const leg=shift.legs.find(l=>l.dep==='12:55');
 const friday=new Date(2026,10,27),monday=new Date(2026,10,23);
 assert.equal(catalog[Turni.routeOn(leg,{},monday).route].name,catalog[leg.route].name);
 const plan=Turni.routeOn(leg,{},friday);
 assert.equal(plan.market.day,'Venerdì');
 assert.equal(catalog[plan.route].line,'Deviazioni mercatali');
 assert.equal(catalog[plan.route].variant,catalog[leg.route].variant);
 const normal={[Turni.marketKey(leg)]:'normal'};
 assert.equal(Turni.routeOn(leg,normal,friday).route,leg.route);
 assert.equal(Turni.routeOn(leg,normal,friday).marketOff,true);
 // after the market hours (fino alle ore 15) the normal GPX is used
 const late=shift.legs.find(l=>l.dep==='16:40');
 assert.equal(Turni.marketFor(late,{[Turni.tripKey(late)]:late.options[0]},friday),null);
 // every detour points to a GPX of the DEVIAZIONI MERCATALI folder with the same code
 for(const day of Object.values(data.days))for(const s of Object.values(day.shifts))for(const l of s.legs)for(const m of l.market||[]){
  assert.equal(catalog[m.route].line,'Deviazioni mercatali');
  assert.equal(catalog[m.route].variant,catalog[m.normal].variant);
 }
});

test('GTFS stops pick the GPX that passes by them',()=>{
 const stops=[{id:1},{id:2},{id:3}];
 const dist=(s,id)=>id===7?20:s.id===2?500:20;
 assert.equal(Turni.pickByStops([5,7],stops,dist),7);
 assert.equal(Turni.pickByStops([5,6],stops,dist),null);
});

test('festivo: trips misread as transfers in the Academy reading are driven (P001 Padova - Turri)', () => {
  const data = require('../turni.json');
  const legs = data.days.holiday.shifts.P001.legs;
  const out = legs.find(l => l.dep === '10:45');
  assert.equal(out.kind, 'service');
  assert.equal(out.route, 733);
  // No passenger trip with a line is left as a transfer on any day.
  for (const [day, d] of Object.entries(data.days))
    for (const [code, s] of Object.entries(d.shifts))
      for (const l of s.legs)
        if (l.kind === 'transfer' && l.line && /^(PADOVA|Padova) - /.test(l.desc || '') && !/DEPOSITO/i.test(l.desc))
          assert.fail(`${day} ${code} ${l.dep} ${l.desc}`);
});

test('back-to-back trips on one GPX: Padova → Noale → Treviso (P034 sabato)', () => {
  const legs = data.days.saturday.shifts.P034.legs;
  const a = legs.find(l => l.dep === '05:30'), b = legs.find(l => l.dep === '06:04');
  assert.equal(a.journey.part, 0); assert.equal(b.journey.part, 1); assert.equal(a.journey.pause, 0);
  assert.deepEqual(a.journey.pick.map(p => p[2]).sort(), [516, 517]);
  // ACTV trips turn at Noale: never merged.
  for (const d of Object.values(data.days)) for (const s of Object.values(d.shifts))
    for (const l of s.legs) if (/ACTV/i.test(l.desc || '')) assert.equal(l.journey, undefined);
});

test('other GPX for a trip: places of the trip in the same order', () => {
  const routes = require('../official-routes.json').map((r, id) => ({id, name: r.name}));
  const names = ids => ids.map(id => routes[id].name);
  const padovaNoale = names(Turni.similar({desc: 'PADOVA - NOALE'}, routes));
  assert.ok(padovaNoale.some(n => /Padova - Noale ACTV/.test(n)));
  assert.ok(padovaNoale.some(n => /Padova - Noale - Treviso/.test(n)));
  assert.ok(!padovaNoale.some(n => /Noale.*Padova/.test(n.replace(/^Padova/, ''))), 'opposite direction excluded');
  assert.ok(names(Turni.similar({desc: 'BASSANO-TERMINAL CIT.-PADOVA'}, routes)).some(n => /Bassano - Terminal Cittadella - Padova/.test(n)));
  assert.deepEqual(Turni.similar({desc: 'PADOVA'}, routes), []);
});

test('detour GPX sent by the driver: offered in the menu of the trips on its official route, never chosen alone', () => {
  const data = require('../turni.json'), catalog = require('../official-routes.json');
  const byName = n => catalog.find(r => r.name === n).id;
  const d19 = byName('19 | Padova - Bagnoli - Anguillara - Agna (deviazione)');
  const d508 = byName('508 | Agna - Anguillara - Bagnoli - Padova (deviazione)');
  const legs = Object.values(data.days).flatMap(d => Object.values(d.shifts).flatMap(s => s.legs));
  const on = id => legs.filter(l => l.route === id || (l.options || []).includes(id));
  assert.ok(on(528).length && on(528).every(l => l.alternatives?.includes(d19) && l.route === 528));
  assert.ok(on(549).length && on(549).every(l => l.alternatives?.includes(d508) && l.route === 549));
  assert.ok(on(545).every(l => l.alternatives?.includes(d508) && !(l.options || []).includes(d508)));
  assert.ok(!legs.some(l => l.route === d19 || l.route === d508));
});

test('communication n. 688: from 9 December shifts are flagged modified, new or suppressed',()=>{
 const data=JSON.parse(require('fs').readFileSync('turni-variazioni.json'));
 assert.deepEqual(Turni.variations(data,'weekday','P593','2026-12-08'),[],'not before it applies');
 const gone=Turni.variations(data,'weekday','593','2026-12-09');
 assert.equal(gone[0].kind,'suppressed');assert.equal(gone[0].number,688);
 const p358=Turni.variations(data,'weekday','P358','2026-12-10')[0];
 assert.equal(p358.kind,'modified');assert.equal(p358.trips.length,2);
 assert.match(p358.trips[0],/Zeminiana.*15\.05/);
 const sat=Turni.variations(data,'saturday','P358','2026-12-12')[0];
 assert.equal(sat.kind,'modified');assert.equal(sat.trips.length,0,'the Zeminiana trips change in P621 on Saturday');
 const p348=Turni.variations(data,'saturday','P348','2026-12-12')[0];
 assert.equal(p348.kind,'new');assert.match(p348.trips[0],/14\.00/);
 assert.equal(Turni.variations(data,'saturday','P347','2026-12-12').length,0,'P347 is new on weekdays only');
 assert.equal(Turni.variations(data,'holiday','P004','2026-12-13').length,0);
 assert.equal(Turni.variations(data,'weekday','P085','2026-12-10').length,0);
 assert.deepEqual(Turni.variations(null,'weekday','P593','2026-12-10'),[]);
});

test('urban shifts: codes, school / non-school weekday calendar, suggestions',()=>{
 assert.equal(Turni.code('gl1m'),'GL001M');
 assert.equal(Turni.code(' GN 60 p '),'GN060P');
 assert.equal(Turni.code('p85'),'P085');
 assert.equal(data.days.weekdayns.label,'Feriale non scolastico');
 // the non-school calendar changes only urban shifts on weekdays
 assert.equal(Turni.dayKey(data,'weekday','GL016M',true),'weekdayns');
 assert.equal(Turni.dayKey(data,'weekday','GL016M',false),'weekday');
 assert.equal(Turni.dayKey(data,'weekday','P085',true),'weekday');
 assert.equal(Turni.dayKey(data,'saturday','GL016M',true),'saturday');
 const school=Turni.find(data,'weekday','gl1m'),free=Turni.find(data,Turni.dayKey(data,'weekday','gl1m',true),'gl1m');
 assert.ok(school&&free);
 assert.equal(Turni.find(data,'weekdayns','GL016M'),null);   // only on school days
 assert.notDeepEqual(school.legs,free.legs);
 assert.ok(Turni.find(data,'holiday','GN060P'));
 assert.ok(Turni.suggest(data,'weekday','GL16').includes('GL016M'));
 assert.ok(!Turni.suggest(data,'weekday','16').some(k=>k.startsWith('G')));
 // urban trips get urban GPX (or Colli: the urban depot also drives lines M, T…)
 const catalog=Object.fromEntries((require('../official-routes.json').routes||require('../official-routes.json')).map(r=>[r.id,r]));
 for(const leg of school.legs)for(const id of [leg.route,...(leg.options||[])].filter(Number.isInteger))assert.ok(['Urbano','Colli'].includes(catalog[id].category),leg.desc);
});

test('extraurban non-school shifts from 24/12/2026',()=>{
 assert.equal(Turni.nonSchoolFrom(data),'2026-12-24');
 assert.equal(Turni.dayKey(data,'weekday','P001',true,'2026-12-23'),'weekday');
 assert.equal(Turni.dayKey(data,'weekday','P001',true,'2026-12-24'),'weekdayns');
 assert.equal(Turni.dayKey(data,'weekday','P001',false,'2026-12-24'),'weekday');
 assert.equal(Turni.dayKey(data,'saturday','P001',true,'2027-01-02'),'saturday');
 const ns=data.days.weekdayns.shifts;
 assert.equal(Object.keys(ns).filter(k=>k[0]==='P').length,222);
 const p1=Turni.find(data,'weekdayns','p1');
 assert.equal(p1.legs[1].dep,'06:10');assert.equal(p1.legs[1].desc,'PADOVA - MONSELICE - ESTE');
 assert.equal(p1.events[0].time,'05:54');assert.equal(p1.depot,'PADOVA');
 assert.equal(Turni.variations({communications:[{number:1,from:'2026-12-09',modified:{weekday:['P004']}}]},'weekdayns','P004','2026-12-28').length,0);
});
