// "Dove va?" (dovesiva.js): real stops and trips of the Busitalia feed, real GPX, vie.json.
const test=require('node:test'),assert=require('node:assert'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..'),D=require('../dovesiva.js'),Comuni=require('../comuni.js'),RouteStops=require('../route-stops.js');
const JSZip=require('../vendor/jszip.js');
const data=JSON.parse(fs.readFileSync(path.join(root,'vie.json'))),comuni=JSON.parse(fs.readFileSync(path.join(root,'comuni.json')));
const routes=JSON.parse(fs.readFileSync(path.join(root,'official-routes.json')));
const townOf=(la,lo)=>Comuni.townOf(comuni,la,lo);
function csv(text){
 const rows=[];let row=[],f='',q=false;text=text.replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c==='"'&&text[i+1]==='"'){f+='"';i++}else if(c==='"')q=false;else f+=c}else if(c==='"')q=true;else if(c===','){row.push(f);f=''}else if(c==='\n'){row.push(f.replace(/\r$/,''));rows.push(row);row=[];f=''}else f+=c}
 if(f||row.length){row.push(f);rows.push(row)}
 const head=rows.shift();return rows.filter(r=>r.length>1).map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]])));
}
const add=(t,min)=>{const s=t.split(':').map(Number),x=s[0]*60+s[1]+min;return String(Math.floor(x/60)).padStart(2,'0')+':'+String(x%60).padStart(2,'0')+':'+String(s[2]).padStart(2,'0')};
const ready=(async()=>{
 const zip=await JSZip.loadAsync(fs.readFileSync(path.join(root,'tests/fixtures/busitalia-patterns-2026-11-08.zip')));
 const read=async n=>csv(await zip.file(n).async('string'));
 const [r,trips,stops,times]=await Promise.all(['routes.txt','trips.txt','stops.txt','stop_times.txt'].map(read));
 const stopsById=new Map(stops.map(s=>[s.stop_id,{...s,lat:+s.stop_lat,lng:+s.stop_lon}])),timesByTrip=new Map(),tripsByRoute=new Map();
 for(const t of times)(timesByTrip.get(t.trip_id)||timesByTrip.set(t.trip_id,[]).get(t.trip_id)).push({stop:stopsById.get(t.stop_id),seq:+t.stop_sequence,arrival:t.arrival_time,departure:t.departure_time});
 for(const l of timesByTrip.values())l.sort((a,b)=>a.seq-b.seq);
 for(const t of trips)(tripsByRoute.get(t.route_id)||tripsByRoute.set(t.route_id,[]).get(t.route_id)).push(t);
 const feed={routesById:new Map(r.map(x=>[x.route_id,x])),tripsByRoute,timesByTrip,stopsById,calendar:[],calendarDates:[]};
 // The fixture keeps one trip per pattern: put the trips of the shifts of 28/12 back at their time.
 const find=(line,dep,from)=>{for(const [id,l] of tripsByRoute)if(feed.routesById.get(id).route_short_name===line)for(const t of l){const s=timesByTrip.get(t.trip_id);if(s[0].departure.startsWith(dep)&&s[0].stop.stop_name.includes(from))return [id,t,s]}};
 const copy=(line,dep,from,min)=>{const [id,t,s]=find(line,dep,from),n={...t,trip_id:t.trip_id+'+'+min};tripsByRoute.get(id).push(n);timesByTrip.set(n.trip_id,s.map(x=>({...x,arrival:add(x.arrival,min),departure:add(x.departure,min)})));return n};
 copy('M','19:35','PADOVA',-150);copy('M','19:35','PADOVA',-65);const mine=copy('A','19:00','Monteortone',-90);
 const gpx=routes.find(x=>x.id===710),points=gpx.points.map(p=>[p[0],p[1]]),dists=[0];for(let i=1;i<points.length;i++)dists.push(dists[i-1]+D.metres(points[i-1],points[i]));
 const list=timesByTrip.get(mine.trip_id),offsets=RouteStops.match(list,points.map(p=>({lat:p[0],lng:p[1]})),dists);
 const trip={points,dists,stops:list,offsets:offsets.offsets||offsets,along:1500,next:5,now:17*3600+34*60,delay:0,date:'2026-12-28',tripId:mine.trip_id,line:'A'};
 return {feed,trip,ix:D.index(data,feed,townOf)};
})();
const pick=(ix,trip,q,type)=>{const r=D.search(ix,q,trip);const e=type?r.find(x=>x.type===type):r[0];assert.ok(e,q);return D.destination(ix,e)};
const text=v=>JSON.stringify(v.blocks);

test('hotel in Montegrotto: get off at Sacro Cuore, take the M for Turri on the other side',async()=>{
 const {feed,trip,ix}=await ready,v=D.answer(trip,feed,pick(ix,trip,'hotel continental'));
 assert.equal(v.title,'Hotel Continental Terme');assert.match(v.sub,/Montegrotto Terme/);
 const steps=v.blocks.filter(b=>b.k==='step');
 assert.equal(steps[0].t,'Scende a Sacro Cuore');assert.equal(steps[0].time,'17:40');assert.match(steps[0].s,/fra 5 fermate/);
 assert.equal(steps[1].t,'Prende la M per Turri');assert.equal(steps[1].time,'17:49');assert.match(steps[1].s,/altra parte della strada/);
 assert.match(steps[2].t,/Neronian/);assert.equal(v.buttons[0].a,'pin:9');
 assert.match(text(v),/M successiva passa alle 19:14/);
});
test('street: via Armistizio is driven almost whole, with its two stops',async()=>{
 const {feed,trip,ix}=await ready;
 for(const q of ['via armistizio','Armistizio','armisti','via armistizio 120']){
  const d=pick(ix,trip,q,'via');assert.equal(d.sub,'Padova',q);
  const v=D.answer(trip,feed,d);assert.equal(v.blocks[0].t,'Sì, ci passi');assert.equal(v.blocks[0].s,'La percorri quasi tutta');
  assert.deepEqual(v.blocks.filter(b=>b.k==='stop').map(b=>b.t.trim().replace(/\s+/g,' ')),['Armistizio 263','Armistizio 29 F.T.']);
 }
 assert.equal(D.parse('via armistizio 120').civic,'120');assert.equal(D.parse('piazza 4 novembre').civic,'');
});
test('street already behind, crossed or elsewhere is never a yes',async()=>{
 const {feed,trip,ix}=await ready,v=D.answer({...trip,along:15500,next:trip.offsets.findIndex(o=>o>15500)},feed,pick(ix,trip,'via armistizio','via'));
 assert.equal(v.blocks[0].t,'Ci sei già passato');
 const w=D.answer(trip,feed,pick(ix,trip,'via neroniana','via'));assert.equal(w.blocks[0].t,'No, non ci passi');
 assert.ok(w.blocks.some(b=>b.k==='step'));
});
test('place beside the line: straight there, no change',async()=>{
 const {feed,trip,ix}=await ready,v=D.answer(trip,feed,pick(ix,trip,'ospedale','fermata'));
 assert.equal(v.blocks[0].t,'Sì, ci fermi');assert.equal(v.blocks.filter(b=>b.k==='step').length,1);
});
test('calendar: only the services of the day; exceptions win',()=>{
 const feed={calendar:[{service_id:'a',start_date:'20261201',end_date:'20261231',monday:'1',tuesday:'0'},{service_id:'b',start_date:'20261201',end_date:'20261231',monday:'0',tuesday:'1'}],calendarDates:[{service_id:'a',date:'20261228',exception_type:'2'},{service_id:'c',date:'20261228',exception_type:'1'}]};
 assert.deepEqual([...D.services(feed,'2026-12-28')],['c']);assert.deepEqual([...D.services(feed,'2026-12-29')],['b']);assert.equal(D.services({},'2026-12-29'),null);
});
test('without timetable or stops the card still answers, without inventing',async()=>{
 const {trip,ix}=await ready;
 const a=D.answer({...trip,stops:[],offsets:[],next:0},null,pick(ix,trip,'via armistizio','via'));
 assert.equal(a.blocks[0].t,'Sì, ci passi');assert.ok(!a.blocks.some(b=>b.k==='step'));
 const b=D.answer({...trip,stops:trip.stops.map(s=>({stop:s.stop}))},null,pick(ix,trip,'via armistizio','via'));
 assert.match(b.foot,/stimato/);assert.match(b.blocks.find(x=>x.k==='stop').time,/^~/);
});
test('a stop suspended for one line stays good for the others',async()=>{
 const {feed,trip,ix}=await ready,d=pick(ix,trip,'hotel continental'),stop=D.plan(trip,feed,d).change.from.stop_id;
 assert.equal(D.plan(trip,feed,d,{closed:new Map([[String(stop),new Set(['T'])]])}).change.from.stop_id,stop);
 assert.notEqual(D.plan(trip,feed,d,{closed:new Map([[String(stop),new Set(['M'])]])}).change?.from.stop_id,stop);
 assert.equal(D.lineKey('E029'),'29');assert.equal(D.lineKey('A'),'A');
});
// The trip whose ends are those of a GPX, driven from the start.
const drive=(feed,id,line)=>{
 const points=routes.find(x=>x.id===id).points.map(p=>[p[0],p[1]]),dists=[0];let best=null;
 for(let i=1;i<points.length;i++)dists.push(dists[i-1]+D.metres(points[i-1],points[i]));
 for(const [r,l] of feed.tripsByRoute)if(feed.routesById.get(r).route_short_name===line)for(const t of l){
  const s=feed.timesByTrip.get(t.trip_id);if(!s)continue;const at=x=>[x.stop.lat,x.stop.lng],d=D.metres(at(s[0]),points[0])+D.metres(at(s.at(-1)),points.at(-1));
  if(!best||d<best.d)best={d,t,s};
 }
 const o=RouteStops.match(best.s,points.map(p=>({lat:p[0],lng:p[1]})),dists);
 return {points,dists,stops:best.s,offsets:o.offsets||o,along:0,next:0,now:17*3600,delay:0,date:'2026-12-28',tripId:best.t.trip_id,line};
};
test('a stop the line serves only the other way is said, with the next time',async()=>{
 const {feed,ix}=await ready,turri=drive(feed,733,'M'),padova=drive(feed,734,'M');
 const first=(t,q,f=feed)=>D.answer(t,f,D.destination(ix,D.search(ix,q,t).find(e=>e.type==='fermata'))).blocks[0];
 assert.equal(D.sense(turri,turri.stops),1);assert.equal(D.sense(turri,padova.stops),-1);assert.equal(D.sense(padova,turri.stops),-1);
 const a=first(turri,'via configliachi');assert.equal(a.t,'La M ci ferma solo nell’altro senso');assert.match(a.s,/^Verso Padova: prossima oggi alle \d\d:\d\d$/);
 assert.equal(first(padova,'via configliachi').t,'Sì, ci fermi');
 assert.match(first({...turri,now:23.9*3600},'via configliachi').s,/oggi non ci sono più corse/);
 const n=padova.stops.findIndex(s=>/Configliachi/.test(s.stop.stop_name))+1;
 assert.equal(first({...padova,next:n,along:padova.offsets[n-1]+50},'via configliachi').t,'Ci sei già passato');
 // another branch of the M is not "the other way"; a stop of other lines is not promised
 assert.equal(first(turri,'villa dei vescovi').t,'La M ci ferma, ma con altre corse');
 assert.equal(first(turri,'armistizio 28').t,'La M non ferma qui');
 const ids=ix.entries.find(e=>e.type==='fermata'&&/Configliachi/.test(e.name)).ids;
 const closed=new Map(ids.map(id=>[String(id),new Set(['M'])]));
 assert.match(D.answer(turri,feed,D.destination(ix,D.search(ix,'via configliachi',turri)[0]),{closed}).blocks[0].t,/sospesa adesso per la M/);
});
test('stops first, then the street really driven, then its namesakes of other towns',async()=>{
 const {feed,ix}=await ready,trip=drive(feed,734,'M'),{dists}=trip;
 for(const q of ['via configliachi','Configliachi']){
  const r=D.search(ix,q,trip),rows=r.map((e,n)=>D.row(ix,e,'pick:'+n));
  assert.equal(r[0].type,'fermata',q);assert.match(rows[0].s,/^Ci fermi · Fermata · Abano Terme/);
  assert.equal(r[1].type,'via');assert.match(rows[1].s,/^Ci passi · Via · Abano Terme/);
  assert.ok(rows.slice(2).every(x=>!/^Ci /.test(x.s)));
  assert.equal(D.answer(trip,feed,D.destination(ix,r[0])).blocks[0].t,'Sì, ci fermi');
  const other=r.find(e=>e.type==='via'&&!e.on);assert.match(D.answer(trip,feed,D.destination(ix,other)).blocks[0].s,/^A (Montegrotto Terme|Padova): /);
 }
 // a whole word wins: via Roma, not Ponti Romani
 assert.ok(D.search(ix,'via roma',trip).slice(0,2).every(e=>/Roma\b/.test(e.name)));
 // already behind: no longer promised
 const last=D.search(ix,'via configliachi',{...trip,next:trip.stops.length-1,along:dists.at(-1)-50});assert.ok(last.every(e=>!e.on));
});
test('small spelling mistakes still find the stop; towns not loaded yet are asked again',async()=>{
 const {feed,ix}=await ready,trip=drive(feed,733,'M');
 for(const q of ['stazione montegroto','stazione montegrotto','neronianne','via neronianne stazione','stazoine montegrotto'])
  assert.match(D.search(ix,q,trip)[0]?.name||'',/Neroniane/,q);
 assert.match(D.search(ix,'neronnian',trip)[0].name,/Neronian/); // still being typed
 assert.match(D.search(ix,'prato dela valle',trip)[0].name,/Prato (della )?Valle/i);
 assert.match(D.search(ix,'via configliacchi',trip)[0].name,/Configliachi/);assert.equal(D.search(ix,'via configliacchi',trip).fixed,'via configliachi');
 assert.equal(D.search(ix,'via configliachi',trip).fixed,undefined);
 for(const q of ['xyzxyz','qwertyuiop','aeroporto malpensa'])assert.equal(D.search(ix,q,trip).filter(e=>e.type==='fermata').length,0,q);
 let loaded=false;const late=D.index(data,feed,(a,b)=>loaded?ix.townOf(a,b):null);
 assert.ok(!D.search(late,'stazione montegrotto',trip).some(e=>e.type==='fermata'));loaded=true;
 assert.match(D.search(late,'stazione montegrotto',trip)[0].name,/Neroniane/);
});
module.exports={ready,D};
