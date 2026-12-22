/* Driver shifts (turni.json): find a shift, pick the GPX of each trip, follow
   the shift trip by trip. Shared by the web app and, through it, iOS and Android. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.Turni=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const DRIVEN=new Set(['service','empty']);

 // Easter Sunday (Gregorian computus), for Pasquetta.
 function easter(year){
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),
   h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),
   month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;
  return new Date(year,month-1,day);
 }
 /** 'weekday' | 'saturday' | 'holiday' for a date (Italian holidays and Padova's patron, 13 June). */
 function dayFor(date){
  const d=new Date(date.getFullYear(),date.getMonth(),date.getDate()),md=(d.getMonth()+1)+'-'+d.getDate();
  const fixed=new Set(['1-1','1-6','4-25','5-1','6-2','6-13','8-15','11-1','12-8','12-25','12-26']);
  const monday=easter(d.getFullYear());monday.setDate(monday.getDate()+1);
  if(d.getDay()===0||fixed.has(md)||d.getTime()===monday.getTime())return 'holiday';
  return d.getDay()===6?'saturday':'weekday';
 }
 /** 'p85', '85', 'P085 ' → 'P085'; urban 'gl1m', 'GL 16 m' → 'GL001M', 'GL016M'. */
 function code(query){
  const text=String(query||'');
  const u=/^\s*(g[lnp])\s*0*(\d{1,3})\s*([mps])\s*$/i.exec(text);
  if(u)return (u[1]+u[2].padStart(3,'0')+u[3]).toUpperCase();
  const m=/^\s*([a-z]?)\s*0*(\d{1,4})\s*$/i.exec(text);
  return m?(m[1]||'P').toUpperCase()+m[2].padStart(3,'0'):text.trim().toUpperCase();
 }
 const urban=key=>/^G[LNP]\d{3}[MPS]$/.test(key);
 /** Day of turni.json to look in: on a weekday the driver picks school or non-school
     days. Urban shifts (codes G…) always have both calendars; the extraurban ones only
     from the date of their non-school document (24/12/2026): before it, the only one. */
 function dayKey(data,day,query,nonSchool=false,dateISO=''){
  if(day!=='weekday'||!nonSchool||!data?.days?.weekdayns)return day;
  if(urban(code(query))||/^\s*g/i.test(String(query||'')))return 'weekdayns';
  const from=nonSchoolFrom(data);
  return from&&dateISO&&dateISO>=from?'weekdayns':day;
 }
 /** Is this day (ISO) in a school closure? Periods from turni.json, else the ones known here. */
 function schoolClosed(data,dateISO){
  return (data?.schoolClosed||[['2026-12-24','2027-01-05']]).some(([a,b])=>dateISO>=a&&dateISO<=b);
 }
 /** First day (ISO) of the extraurban non-school shifts, '' when they are not in the data. */
 function nonSchoolFrom(data){
  const doc=(data?.days?.weekdayns?.documents||[]).find(d=>/EXTRAURBANO/i.test(d.name));
  return doc?.validFrom?doc.validFrom.split('/').reverse().join('-'):'';
 }
 /** Trips in the order they are driven: those after midnight (00:15) close the shift that
     started the evening before, they do not open it. */
 function inOrder(shift){
  const legs=shift?.legs||[],pre=minutes((shift?.events||[]).find(e=>/^pre turno/i.test(e.what))?.time);
  if(pre===null)return legs;
  const next=l=>minutes(l.dep)<pre-60;
  return legs.some(next)?[...legs.filter(l=>!next(l)),...legs.filter(next)]:legs;
 }
 function find(data,day,query){
  const shifts=data?.days?.[day]?.shifts||{},key=code(query);
  return shifts[key]?{code:key,day,...shifts[key],legs:inOrder(shifts[key])}:null;
 }
 /** Shift codes starting like the query, for suggestions. */
 function suggest(data,day,query,limit=6){
  const keys=Object.keys(data?.days?.[day]?.shifts||{}),raw=String(query||'').trim().toUpperCase().replace(/\s+/g,'');
  if(!raw)return [];
  if(/^G/.test(raw)){
   // 'GL16' → GL016M, GL016P…; 'GN1' → GN001…, GN010…, GN100…
   const m=/^(G[LNP]?)0*(\d*)([MPS]?)$/.exec(raw);if(!m)return [];
   return keys.filter(k=>k.startsWith(m[1])&&k.slice(2,5).replace(/^0+/,'').startsWith(m[2])&&(!m[3]||k.endsWith(m[3]))).slice(0,limit);
  }
  const q=raw.replace(/^P?0*/,'');
  return keys.filter(k=>!urban(k)&&k.replace(/^P0*/,'').startsWith(q)).slice(0,limit);
 }
 const driven=leg=>DRIVEN.has(leg?.kind);
 function legKey(leg){return [leg.line,leg.desc,leg.dep].join('|')}
 function tripKey(leg){return [leg.line,leg.desc].join('|')}
 /** GPX id for a trip: the driver's earlier choice, the sure match, or null. */
 function routeFor(leg,choices={}){
  if(!driven(leg))return null;
  const saved=choices[legKey(leg)]??choices[tripKey(leg)];
  if(Number.isInteger(saved))return saved;
  return Number.isInteger(leg.route)?leg.route:null;
 }
 /** Market-day detour for this trip on this date ({route, normal, day, place, until}),
     or null. It follows the normal GPX the trip uses; with no normal GPX chosen yet it
     is used when only one detour GPX fits. */
 function marketFor(leg,choices={},date=null){
  if(!leg?.market?.length||!(date instanceof Date))return null;
  const entries=leg.market.filter(m=>m.weekday===date.getDay());
  if(!entries.length)return null;
  const normal=routeFor(leg,choices);
  if(normal!==null)return entries.find(m=>m.normal===normal)||null;
  return new Set(entries.map(m=>m.route)).size===1?entries[0]:null;
 }
 function marketKey(leg){return legKey(leg)+'|market'}
 /** The GPX to drive on a date: the market-day detour unless the driver chose the normal route. */
 function routeOn(leg,choices={},date=null){
  const normal=routeFor(leg,choices),market=marketFor(leg,choices,date);
  const off=choices[marketKey(leg)]==='normal';
  return {route:market&&!off?market.route:normal,normal,market,marketOff:!!(market&&off)};
 }
 /** 'needs-choice' when several GPX fit, 'missing' when none, else 'ok'. */
 function legState(leg,choices={},date=null){
  if(!driven(leg))return 'info';
  if(routeOn(leg,choices,date).route!==null)return 'ok';
  return leg.options?.length?'needs-choice':'missing';
 }
 /** Other GPX a driver may pick for a trip: every route whose name has the places of the
     trip in the same order ("PADOVA - NOALE" → "Padova - Noale ACTV", "Padova - Noale -
     Treviso", …), or a GPX that starts before the first place and has all the others in
     order. Abbreviations count as the start of a word ("PIOVE S." → Piove di Sacco,
     "IST." → Istituti). Best matches first; at most `limit`. */
 function words(text){
  return String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
   .replace(/[^a-z0-9]+/g,' ').trim().split(' ').filter(Boolean);
 }
 // Urban trips start with the trip code ("100101 Ferrovia - Sarmeola", "M1-1 Padova - Turri").
 const TRIP_CODE=/^\s*(?:\d{5,6}|EX\d{4}|[A-Z]{1,3}\d{0,2}-\d{1,3})\s+/;
 function tripText(desc){return String(desc||'').replace(TRIP_CODE,'')}
 function places(desc){
  return tripText(desc).split(/\s+-\s+|\s*-\s*(?=[A-Z])/).map(p=>words(p).filter(w=>w.length>=3)).filter(p=>p.length);
 }
 function similar(leg,routes,limit=40){
  const want=places(leg?.desc);
  if(want.length<2)return [];
  const first=want[0][0],last=want[want.length-1][0];
  const out=[];
  for(const r of routes||[]){
   const name=words(r.name);
   const at=t=>name.findIndex(w=>w.startsWith(t));
   const a=at(first);
   let b=a<0?-1:name.findIndex((w,i)=>i>a&&w.startsWith(last));
   if(b<0){
    // A GPX that starts earlier on the same road (MASERA' - OLMO - … - AGNA on "Padova -
    // Olmo - … - Agna"): every other place of the trip in order, the last one included.
    if(want.length<3)continue;
    let pos=-1,found=0;
    for(const p of want.slice(1)){const k=name.findIndex((w,i)=>i>pos&&w.startsWith(p[0]));if(k<0){found=-1;break}pos=k;found++}
    if(found!==want.length-1)continue;
   }
   // last place after the first one (same direction); a round trip "Padova - Padova" needs it twice
   let score=0,missing=0;
   for(const p of want)for(const t of p)if(name.some(w=>w.startsWith(t)))score++;else missing++;
   // middle places of the trip not on the route make it a weaker match, extra places too
   out.push({id:r.id,score:score*10-missing*6-Math.max(0,name.length-score)});
  }
  out.sort((x,y)=>y.score-x.score||x.id-y.id);
  return out.slice(0,limit).map(x=>x.id);
 }
 function minutes(hhmm){const m=/^(\d{1,2})[:.](\d{2})/.exec(String(hhmm||''));return m?+m[1]*60+ +m[2]:null}
 /** Minutes of a time from midnight of the shift's day: a trip at 23:50 arrives at 00:35 = 1475. */
 function clock(shift,hhmm){
  const m=minutes(hhmm),first=minutes(shift?.legs?.[0]?.dep);
  return m===null?null:m+(first!==null&&m<first-180?1440:0);
 }
 /** End of the shift (last arrival or post-shift time), in the same minutes. */
 function endClock(shift){
  return Math.max(0,...(shift?.legs||[]).map(l=>clock(shift,l.arr)??0),...(shift?.events||[]).map(e=>/^post/i.test(e.what)?clock(shift,e.time)??0:0));
 }
 function duration(min){
  if(!Number.isFinite(min))return '';
  const h=Math.floor(min/60),m=Math.round(min%60);
  return h?h+' h'+(m?' '+m+' min':''):m+' min';
 }
 function nextDriven(shift,from){
  for(let i=from+1;i<shift.legs.length;i++)if(driven(shift.legs[i]))return i;
  return -1;
 }
 function firstDriven(shift){return nextDriven(shift,-1)}
 /** Short summary of a shift: start, end, trips, vehicles, longest pause. */
 function summary(shift){
  const legs=shift.legs,trips=legs.filter(driven);
  const vehicles=[...new Set(legs.map(l=>l.vehicle).filter(Boolean))];
  let pause=0;
  for(let i=1;i<legs.length;i++){const gap=clock(shift,legs[i].dep)-clock(shift,legs[i-1].arr);if(gap>pause)pause=gap}
  return {start:legs[0]?.dep||'',end:legs.at(-1)?.arr||'',trips:trips.length,vehicles,pause};
 }
 /** Things to do between two driven trips: transfers, vehicle change, standby. */
 function between(shift,from,to){
  const out=[],legs=shift.legs;
  for(let i=from+1;i<to;i++)out.push(legs[i]);
  const before=legs[from]?.vehicle,after=legs[to]?.vehicle;
  return {legs:out,vehicleChange:before&&after&&before!==after?after:null};
 }
 /** Among candidate GPX, the one that passes by the stops of the GTFS trip
     leaving at this time (distance(stop, routeId) in metres is provided by the app). */
 function pickByStops(options,stops,distance){
  if(!options?.length||!stops?.length)return null;
  const scored=options.map(id=>({id,share:stops.filter(s=>distance(s,id)<=70).length/stops.length})).sort((a,b)=>b.share-a.share);
  const [best,second]=scored;
  return best.share>=.9&&(!second||best.share-second.share>=.1)?best.id:null;
 }
 /** Notices of turni-variazioni.json (company communications) for a shift on a day type and an
     ISO date, from the date they apply: [{kind:'suppressed'|'new'|'modified', number, date, from,
     title, where, trips:[text]}], newest communication first. */
 function variations(data,day,query,dateISO){
  const key=code(query),out=[];
  for(const c of data?.communications||[]){
   if(!c?.from||!dateISO||String(dateISO)<c.from)continue;
   const kind=['suppressed','new','modified'].find(k=>(c[k]?.[day]||[]).includes(key));
   const trips=(c.trips||[]).filter(t=>(t.days||[]).includes(day)&&(t.shifts||[]).includes(key)).map(t=>t.text);
   if(kind||trips.length)out.push({kind:kind||'modified',number:c.number,date:c.date||'',from:c.from,title:c.title||'',where:c.where||'',trips});
  }
  return out.sort((a,b)=>String(b.date).localeCompare(String(a.date))||b.number-a.number);
 }
 return {variations,similar,places,tripText,dayFor,code,dayKey,nonSchoolFrom,schoolClosed,find,suggest,driven,legKey,tripKey,routeFor,marketFor,marketKey,routeOn,legState,minutes,clock,endClock,inOrder,duration,nextDriven,firstDriven,summary,between,pickByStops};
});
