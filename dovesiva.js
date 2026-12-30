/* "Dove va?" · the answer for a passenger, computed on the device.
 *
 * Input: the trip being driven, the Busitalia timetable (GTFS) and vie.json (streets and
 * places near the lines, OpenStreetMap). Output: a view made of simple blocks, drawn the
 * same way by the web app, by the iOS drive screen and by the Android one:
 *   {title, sub, blocks:[…], buttons:[{t,a,main}], foot}
 *   blocks: {k:'sec',t} · {k:'row',icon,t,s,a} · {k:'step',badge,icon,t,s,time} ·
 *           {k:'stop',t,s,time,i} (stop of this trip, with its bell) · {k:'yes'|'no'|'ok'|'warn',t,s}
 *   "a" is the action sent back when the row or button is tapped.
 */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;else root.DoveVa=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const KY=111195,KX=111320*Math.cos(45.4*Math.PI/180);
 const WALK=1.2,DETOUR=1.25;            // m/s on foot; streets are longer than the straight line
 const NEAR_DEST=900,NEAR_CHANGE=250;   // straight metres: stop → destination, stop → stop
 const TOP_STOPS=4;                       // stops listed before everything else
 const MIN_CHANGE=60,WINDOW=3*3600;     // seconds
 const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const xy=(lat,lng)=>[lng*KX,lat*KY];
 const metres=(a,b)=>Math.hypot((a[0]-b[0])*KY,(a[1]-b[1])*KX);
 function toSegment(p,a,b){ // [lat,lng]
  const [px,py]=xy(...p),[ax,ay]=xy(...a),[bx,by]=xy(...b),dx=bx-ax,dy=by-ay,l=dx*dx+dy*dy;
  const t=l?Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/l)):0;
  return Math.hypot(px-ax-t*dx,py-ay-t*dy);
 }
 function toLines(p,lines){
  let best=Infinity;
  for(const l of lines){if(l.length===1)best=Math.min(best,metres(p,l[0]));for(let i=1;i<l.length;i++){const d=toSegment(p,l[i-1],l[i]);if(d<best)best=d}}
  return best;
 }
 /** Google polyline, 5 decimals. */
 function decode(s){
  const out=[];let i=0,y=0,x=0;
  const next=()=>{let r=0,k=0,c;do{c=s.charCodeAt(i++)-63;r|=(c&31)<<k;k+=5}while(c>=32);return r&1?~(r>>1):r>>1};
  while(i<s.length){y+=next();x+=next();out.push([y/1e5,x/1e5])}
  return out;
 }
 const lines=v=>v[2].split(' ').map(decode);

 // ---- times ----
 function seconds(t){const m=/^(\d+):(\d\d)(?::(\d\d))?/.exec(String(t||''));return m?+m[1]*3600+ +m[2]*60+(+m[3]||0):null}
 function clock(s){const m=Math.floor((((s%86400)+86400)%86400+.5)/60)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}
 const minutes=n=>n===1?'1 minuto':n+' minuti';
 function distanceText(m){return m<1000?Math.max(10,Math.round(m/10)*10)+' m':(Math.round(m/100)/10).toLocaleString('it-IT')+' km'}
 function dayAdd(date,n){const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
 /** GTFS services running on a day; null = the feed has no calendar (all of them). */
 function services(feed,date){
  const cal=feed.calendar||[],dates=feed.calendarDates||[];if(!cal.length&&!dates.length)return null;
  const day=date.replace(/-/g,''),week=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'][new Date(date+'T12:00:00').getDay()],on=new Set();
  for(const c of cal)if(c.start_date<=day&&c.end_date>=day&&c[week]==='1')on.add(c.service_id);
  for(const d of dates)if(d.date===day){if(d.exception_type==='1')on.add(d.service_id);else on.delete(d.service_id)}
  return on;
 }
 /** "U22" → "22", "E029" stays: as passengers see it on the bus. */
 const lineLabel=r=>String(r?.route_short_name||r?.route_long_name||'').replace(/^U0*(?=\d)/,'');
 /** "E029" of the timetable and "29" of the GPX list are the same line. */
 const lineKey=l=>String(l||'').trim().toUpperCase().replace(/^E?0*(?=\d)/,'');
 const headsign=(trip,stops)=>{const h=String(trip.trip_headsign||'').trim();return (h.split(/\s+-\s+|-(?=[A-Z]{3})/).pop()||stops.at(-1)?.stop?.stop_name||'').trim()};

 // ---- the trip being driven ----
 /** Expected time at the stops still ahead. The timetable is held when early; a delay is kept. */
 function etas(trip){
  const {stops,offsets,along,next,now,delay}=trip,out=[];
  const first=seconds(stops[next]?.arrival||stops[next]?.departure);
  let shift=0,known=first!==null;
  if(known){ // times after midnight, and a timetable that is not the one being driven
   while(first+shift-now>43200)shift-=86400;while(first+shift-now<-43200)shift+=86400;
   if(Math.abs(first+shift-now)>45*60)known=false;
  }
  for(let i=next;i<stops.length;i++){
   const left=Math.max(0,offsets[i]-along),s=known?seconds(stops[i].arrival||stops[i].departure):null;
   out[i]=s===null?now+left/7.5:Math.max(s+shift+Math.max(0,delay||0),now+left/14);
  }
  return {at:out,estimated:!known};
 }

 // ---- search ----
 const EMPTY=new Set('via viale v le piazza piazzale p vicolo corso strada largo di del della dei delle degli da a al alla in il lo la i gli le e hotel albergo l d'.split(' '));
 function index(data,feed,townOf){
  const out=[];
  (data?.vie||[]).forEach((v,n)=>out.push({type:'via',n,name:v[0],f:fold(v[0]),c:v[1]>=0?data.comuni[v[1]]:'',cf:v[1]>=0?fold(data.comuni[v[1]]):''}));
  (data?.luoghi||[]).forEach((p,n)=>out.push({type:'luogo',n,name:p[0],f:fold(p[0]+' '+data.tipi[p[1]]),kind:p[1],c:p[2]>=0?data.comuni[p[2]]:'',cf:p[2]>=0?fold(data.comuni[p[2]]):'',at:[p[3],p[4]],addr:p[5]||''}));
  const groups=new Map();
  for(const s of feed?.stopsById?.values()||[]){
   if(!Number.isFinite(s.lat)||!Number.isFinite(s.lng))continue;
   const f=fold(s.stop_name),list=groups.get(f)||groups.set(f,[]).get(f);
   const g=list.find(g=>metres(g.at,[s.lat,s.lng])<400);
   if(g){g.stops.push([s.lat,s.lng]);g.ids.push(s.stop_id)}
   else{const e={type:'fermata',name:s.stop_name,f,at:[s.lat,s.lng],stops:[[s.lat,s.lng]],ids:[s.stop_id],c:null};list.push(e);out.push(e)}
  }
  for(const e of out){e.w=e.f.split(' ');e.size=fold(e.name).split(' ').filter(x=>!EMPTY.has(x)).length}
  return {entries:out,data,townOf};
 }
 // Town borders not loaded yet (townOf gives null): asked again next time, never kept as "none".
 const town=(ix,e)=>{
  if(e.c===null){const t=ix.townOf?ix.townOf(e.at[0],e.at[1]):'';e.cf=fold(t||'');if(t===null)return '';e.c=t||''}
  return e.c;
 };
 /** Letters to change, add, drop or swap to go from a to b; more than max is just max+1. */
 function typos(a,b,max){
  if(Math.abs(a.length-b.length)>max)return max+1;
  let older=null,old=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){
   const row=[i];let low=i;
   for(let j=1;j<=b.length;j++){
    let v=Math.min(old[j]+1,row[j-1]+1,old[j-1]+(a[i-1]===b[j-1]?0:1));
    if(older&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])v=Math.min(v,older[j-2]+1);
    row.push(v);if(v<low)low=v;
   }
   if(low>max)return max+1;older=old;old=row;
  }
  return old[b.length];
 }
 const single=w=>w.replace(/(.)\1+/g,'$1'); // double letters: the commonest mistake
 /** Up to a few phrases with the unknown words replaced by the nearest known ones. */
 function corrections(ix,phrase,strict){ // strict: a word that only begins a known one is doubtful too
  if(!ix.words){ix.words=new Set((ix.data?.comuni||[]).flatMap(c=>fold(c).split(' ')));for(const e of ix.entries)for(const w of e.w)if(w.length>3)ix.words.add(w)}
  let out=[''],changed=false;
  for(const x of phrase.split(' ').filter(Boolean)){
   let near=[x];
   if(x.length>3&&!/\d/.test(x)&&!EMPTY.has(x)){
    const max=x.length>8?2:1;let best=max+1,list=[],known=false;
    for(const w of ix.words){
     if(strict?w===x:w.startsWith(x)){known=true;break}
     if(w[0]!==x[0])continue;
     // the whole word, or its beginning while it is still being typed
     const d=single(x)===single(w)?.4:Math.min(typos(x,w,max),w.length>x.length+1?typos(x,w.slice(0,x.length),max)+.5:9);
     if(d<best){best=d;list=[w]}else if(d===best&&d<=max)list.push(w);
    }
    if(!known){if(!list.length)return [];near=list.sort((a,b)=>a.length-b.length).slice(0,3);changed=true}
   }
   out=out.flatMap(o=>near.map(w=>(o+' '+w).trim())).slice(0,6);
  }
  return changed?out:[];
 }
 function where(ix,e){
  if(e.at)return e.at;
  return e.at=decode(ix.data.vie[e.n][2].split(' ').sort((a,b)=>b.length-a.length)[0])[0];
 }
 /** "via armistizio 120" → words and house number. */
 function parse(q){
  const m=/^(.*\D)[\s,]+(\d{1,4}(?:\s?\/?\s?[a-z])?)\s*$/i.exec(String(q||'').trim());
  return {text:m?m[1].trim():String(q||'').trim(),civic:m?m[2].replace(/\s+/g,''):''};
 }
 /** Places for what was typed; when nothing has that name, for the nearest spelling ("fixed"). */
 function search(ix,q,trip,limit=8){
  const found=find(ix,q,trip,limit);if(found.length)return found;
  const text=fold(parse(q).text);if(text.length<5)return found;
  for(const c of [...corrections(ix,text,false),...corrections(ix,text,true)]){const r=find(ix,c,trip,limit);if(r.length){r.fixed=c;return r}}
  return found;
 }
 function find(ix,q,trip,limit){
  const {text}=parse(q),full=fold(q),short=fold(text);if(short.length<2)return [];
  const words=t=>{const all=t.split(' ').filter(Boolean),w=all.filter(x=>!EMPTY.has(x)||all.length===1);return w.length?w:all};
  const track=trip?.points?.length?trip.points.filter((_,i,a)=>i%Math.max(1,Math.floor(a.length/60))===0):[];
  const found=[],asStreet=/^(via|viale|v le|piazza|piazzale|p zza|p za|corso|vicolo|strada|largo|riviera|galleria|lungargine)\b/.test(short);
  const run=(phrase,penalty)=>{
   const w=words(phrase);
   for(const e of ix.entries){
    let inName=0,ok=true,score=penalty;
    for(const x of w){
     if(e.w.includes(x)){inName++;continue}
     if(e.w.some(y=>y.startsWith(x))){inName++;score+=3;continue}
     if(e.type==='fermata')town(ix,e);
     if(e.cf&&(' '+e.cf).includes(' '+x)){score+=1;continue}
     ok=false;break;
    }
    if(!ok||!inName)continue;
    score+=Math.min(3,Math.max(0,e.size-inName))*2+(e.f.startsWith(phrase)?0:2)+(e.type==='fermata'?2:0)
     +(e.type==='via'?(asStreet?-3:2):asStreet?3:0)-(e.kind>=1&&e.kind<=3?2:0);
    found.push([score,e]);
   }
  };
  run(short,0);if(full!==short)run(full,-1);
  const best=new Map();
  for(const [s,e] of found)if(!best.has(e)||best.get(e)>s)best.set(e,s);
  const list=[...best].map(([e,s])=>({e,s})).sort((a,b)=>a.s-b.s).slice(0,400);
  for(const r of list){const p=where(ix,r.e);r.d=track.length?Math.min(...track.map(t=>metres(p,t))):0;r.s+=Math.min(14,r.d/1500)}
  // Stops first: the ones this trip still serves, then those beside the route. A few at most,
  // so that streets and places with the same name stay in the list. After them, among the
  // streets with the same name, the one really driven comes before those of other towns.
  const ahead=new Set((trip?.stops||[]).slice(trip?.next||0).map(x=>String(x.stop.stop_id)));
  list.sort((a,b)=>a.s-b.s);
  for(const r of list){
   r.on='';r.tier=3;
   if(r.e.type==='fermata'){if(r.e.ids.some(id=>ahead.has(String(id)))){r.on='Ci fermi';r.tier=0}else if(track.length&&r.d<3000)r.tier=1}
  }
  if(trip?.dists?.length)for(const r of list.filter(r=>r.e.type==='via').slice(0,12))
   if(onStreet(trip,lines(ix.data.vie[r.e.n])).ranges.some(x=>x[1]>(trip.along||0)+20)){r.on='Ci passi';r.tier=2}
  // "roma" is via Roma before Ponti Romani: whole words win over beginnings
  const typed=words(short),whole=e=>typed.every(x=>e.w.includes(x)||e.cf&&(' '+e.cf+' ').includes(' '+x+' '));
  if(list.some(r=>r.tier<2&&whole(r.e)))for(const r of list)if(r.tier<2&&!whole(r.e))r.tier=3;
  let top=0;
  list.sort((a,b)=>a.tier-b.tier||a.s-b.s);
  for(const r of list)if(r.tier<2&&++top>TOP_STOPS)r.tier=3;
  // a street driven by the trip passes only its namesakes, not places that match better
  const bestStreet=Math.min(...list.filter(r=>r.e.type==='via').map(r=>r.s));
  for(const r of list)if(r.tier===2){r.tier=3;r.s=Math.min(r.s,bestStreet-.01)}
  list.sort((a,b)=>a.tier-b.tier||a.s-b.s);
  if(top){const v=list.find(r=>r.e.type==='via');if(v){v.tier=2;list.sort((a,b)=>a.tier-b.tier||a.s-b.s)}} // many stops never push the street out
  // the same place twice (a stop, or a place mapped both as a point and as a building)
  const out=[];
  for(const {e,d,on} of list){
   if(out.length>=limit)break;
   if(out.some(o=>o.type===e.type&&o.f===e.f&&(e.type==='via'?o.c===e.c&&metres(where(ix,o),where(ix,e))<3000:metres(where(ix,o),where(ix,e))<600)))continue;
   e.away=d;e.on=on;out.push(e);
  }
  return out;
 }
 /** Before typing: stations and hospitals near the road still ahead. */
 function suggestions(ix,trip,limit=4){
  const ahead=(trip?.stops||[]).slice(trip?.next||0).map(s=>[s.stop.lat,s.stop.lng]);if(!ahead.length)return [];
  return ix.entries.filter(e=>e.type==='luogo'&&(e.kind===2||e.kind===3||e.kind===1&&e.f.startsWith('ospedal'))).map(e=>({e,d:Math.min(...ahead.map(p=>metres(p,e.at)))}))
   .filter(x=>x.d<4000).sort((a,b)=>a.d-b.d).map(x=>x.e).filter((e,i,a)=>a.findIndex(o=>o.f===e.f||o.kind===e.kind&&metres(o.at,e.at)<700)===i).slice(0,limit);
 }
 const ICON={via:'road',luogo:'pin',fermata:'stop'};
 function row(ix,e,a){
  const t=town(ix,e),kind=e.type==='via'?'Via':e.type==='fermata'?'Fermata':ix.data.tipi[e.kind];
  return {k:'row',icon:ICON[e.type],t:e.name,s:[e.on,kind,e.addr,t].filter(Boolean).join(' · '),a};
 }
 /** What the driver chose, as geometry: distance of a stop from it. */
 function destination(ix,e){
  if(e.type==='point')return {type:'point',name:e.name,sub:e.sub||'',lines:[[e.at]],at:e.at};
  const t=town(ix,e);
  if(e.type==='via'){const l=lines(ix.data.vie[e.n]);return {type:'via',name:e.name,sub:t,lines:l,at:where(ix,e)}}
  if(e.type==='fermata')return {type:'fermata',name:e.name,sub:['Fermata',t].filter(Boolean).join(' · '),lines:e.stops.map(s=>[s]),at:e.at,ids:e.ids};
  return {type:'luogo',name:e.name,sub:[ix.data.tipi[e.kind],e.addr,t].filter(Boolean).join(' · '),lines:[[e.at]],at:e.at};
 }

 // ---- does this trip drive along that street? ----
 /** ranges: metres along the GPX driven on the street; share: how much of the street that is. */
 function onStreet(trip,street){
  const {points,dists}=trip;let s=90,w=180,n=-90,e=-180;
  for(const l of street)for(const [la,lo] of l){s=Math.min(s,la);n=Math.max(n,la);w=Math.min(w,lo);e=Math.max(e,lo)}
  const m=.0006;s-=m;n+=m;w-=m;e+=m;
  const seg=[];for(const l of street)for(let i=1;i<l.length;i++)seg.push([l[i-1],l[i]]);
  const parallel=(a,b,c,d)=>{const [ax,ay]=xy(b[0]-a[0],b[1]-a[1]),[bx,by]=xy(d[0]-c[0],d[1]-c[1]),l=Math.hypot(ax,ay)*Math.hypot(bx,by);return l&&Math.abs(ax*bx+ay*by)/l>.8};
  const ranges=[];let touch=false;const track=[];
  for(let i=1;i<points.length;i++){
   const a=points[i-1],b=points[i];
   if(Math.max(a[0],b[0])<s||Math.min(a[0],b[0])>n||Math.max(a[1],b[1])<w||Math.min(a[1],b[1])>e)continue;
   const len=dists[i]-dists[i-1],k=Math.max(1,Math.ceil(len/10));track.push([a,b]);
   for(let j=0;j<k;j++){
    const f=(j+.5)/k,p=[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f];let on=false;
    for(const [c,d] of seg){if(toSegment(p,c,d)>16)continue;touch=true;if(parallel(a,b,c,d)){on=true;break}}
    if(!on)continue;
    const from=dists[i-1]+len*j/k,to=dists[i-1]+len*(j+1)/k,last=ranges.at(-1);
    if(last&&from-last[1]<80)last[1]=to;else ranges.push([from,to]);
   }
  }
  const good=ranges.filter(r=>r[1]-r[0]>=45);
  let total=0,covered=0;
  if(good.length)for(const [c,d] of seg){
   const len=metres(c,d),k=Math.max(1,Math.ceil(len/25));
   for(let j=0;j<k;j++){const f=(j+.5)/k,p=[c[0]+(d[0]-c[0])*f,c[1]+(d[1]-c[1])*f];total+=len/k;if(track.some(([a,b])=>toSegment(p,a,b)<45))covered+=len/k}
  }
  return {ranges:good,share:total?covered/total:0,crossed:!good.length&&touch};
 }

 // ---- where to get off, and what to take ----
 function plan(trip,feed,dest,opts={}){
  const {at,estimated}=etas(trip),{stops,next}=trip,closed=opts.closed||new Map();
  const gap=(la,lo)=>toLines([la,lo],dest.lines);
  let direct=null;
  for(let i=next;i<stops.length;i++){
   const s=stops[i].stop,d=gap(s.lat,s.lng);if(d>NEAR_DEST+300)continue;
   const walk=d*DETOUR,cost=at[i]+walk/WALK+walk*1.2;
   if(!direct||cost<direct.cost)direct={i,walk,cost,time:at[i]};
  }
  if(direct&&direct.walk<=250||!feed)return {direct,change:null,estimated};
  // stops where another bus can be taken, and stops near the destination
  const board=new Map(),alight=new Map();
  for(const s of feed.stopsById.values()){
   if(!Number.isFinite(s.lat))continue;
   const d=gap(s.lat,s.lng);if(d<=NEAR_DEST)alight.set(s.stop_id,d*DETOUR);
   for(let i=next;i<stops.length;i++){
    const m=stops[i].stop,w=metres([m.lat,m.lng],[s.lat,s.lng]);
    if(w<=NEAR_CHANGE){(board.get(s.stop_id)||board.set(s.stop_id,[]).get(s.stop_id)).push({i,walk:w*DETOUR})}
   }
  }
  if(!alight.size)return {direct,change:null,estimated};
  const days=[[services(feed,trip.date),0]];
  if(trip.now<4*3600)days.push([services(feed,dayAdd(trip.date,-1)),-86400]);
  if(trip.now>20*3600)days.push([services(feed,dayAdd(trip.date,1)),86400]);
  let best=null;const rides=[];
  for(const [route,list] of feed.tripsByRoute){const line=lineKey(lineLabel(feed.routesById.get(route)));for(const t of list){
   if(t.trip_id===trip.tripId)continue;
   const st=feed.timesByTrip.get(t.trip_id);if(!st||st.length<2)continue;
   for(const [on,shift] of days){
    if(on&&!on.has(t.service_id))continue;
    let got=null;
    for(const x of st){
     if(!x.stop)continue;
     const id=x.stop.stop_id;
     // suspended for this line today: other lines may still stop there
     if(closed.get(String(id))?.has(line))continue;
     if(got&&alight.has(id)&&x.drop!=='1'){
      const arrive=seconds(x.arrival||x.departure);if(arrive===null)continue;
      const walk=alight.get(id),time=arrive+shift,cost=time+walk/WALK+walk*1.2+got.cost+240;
      if(time-got.dep>=0){const r={trip:t,route,from:got.stop,to:x.stop,i:got.i,change:got.walk,dep:got.dep,arr:time,walk,slack:got.slack,cost};rides.push(r);if(!best||cost<best.cost)best=r}
     }
     const b=board.get(id);if(!b)continue;
     const dep=seconds(x.departure||x.arrival);if(dep===null)continue;
     for(const {i,walk} of b){
      const when=dep+shift,slack=when-at[i]-walk/WALK;
      if(slack<MIN_CHANGE||when-trip.now>WINDOW+3*3600)continue;
      // a short walk and a few minutes to spare are worth more than the first stop possible
      const c=walk*1.5+(slack<300?(300-slack)*2:0);
      if(!got||c<got.cost)got={i,walk,dep:when,slack,cost:c,stop:x.stop};
     }
    }
   }
  }}
  if(best&&best.dep-trip.now>WINDOW)best=null;
  if(best){
   const later=rides.filter(r=>r.route===best.route&&r.from===best.from&&r.dep>best.dep+59&&metres([r.to.lat,r.to.lng],[best.to.lat,best.to.lng])<300).sort((a,b)=>a.dep-b.dep);
   best.later=later[0]?.dep??null;
  }
  return {direct,change:best,estimated};
 }
 function bearing(a,b){const [x,y]=xy(b[0]-a[0],b[1]-a[1]);return Math.atan2(x,y)*180/Math.PI}
 const turned=(a,b)=>Math.abs((a-b+540)%360-180);
 /** Where the other bus stops, compared with where the passenger gets off. */
 function changeText(trip,feed,r){
  const mine=trip.stops[r.i].stop,m=[mine.lat,mine.lng],o=[r.from.lat,r.from.lng],d=metres(m,o);
  if(String(mine.stop_id)===String(r.from.stop_id))return 'Dalla stessa fermata';
  const st=feed.timesByTrip.get(r.trip.trip_id),k=st.findIndex(x=>x.stop===r.from),after=st[k+1]?.stop,before=st[k-1]?.stop;
  const na=trip.stops[r.i+1]?.stop||mine,pa=trip.stops[r.i-1]?.stop||mine;
  const mineDir=bearing([pa.lat,pa.lng],[na.lat,na.lng]),other=bearing(before?[before.lat,before.lng]:o,after?[after.lat,after.lng]:o);
  const same=fold(mine.stop_name)===fold(r.from.stop_name);
  if(d<=70&&turned(mineDir,other)>110)return 'Dalla fermata di fronte, dall’altra parte della strada';
  if(d<15)return 'Dalla stessa fermata';
  return 'Dalla fermata '+(same?'vicina':r.from.stop_name)+', a circa '+distanceText(d*DETOUR);
 }
 const stopsAway=n=>n<=0?'alla prossima fermata':n===1?'fra 2 fermate':'fra '+(n+1)+' fermate';
 const showAt=s=>'show:'+s.lat+','+s.lng;

 /** 1 = the other trip goes the same way as this one, -1 = the opposite way, 0 = not clear.
  * The timetable does not say it (direction_id is always 0): it is read from the order in
  * which the stops of the other trip lie along the GPX. */
 function sense(trip,st){
  const {points,dists}=trip,pos=[];if(!points?.length)return 0;
  for(const x of st){
   if(!x.stop||!Number.isFinite(x.stop.lat))continue;
   let d=150,at=null;const p=[x.stop.lat,x.stop.lng];
   for(let i=0;i<points.length;i++){if(Math.abs(points[i][0]-p[0])>.002)continue;const m=metres(p,points[i]);if(m<d){d=m;at=dists[i]}}
   if(at!==null)pos.push(at);
  }
  let up=0,all=0;
  for(let i=0;i<pos.length;i++)for(let j=i+1;j<pos.length;j++)if(Math.abs(pos[j]-pos[i])>200){all++;up+=pos[j]>pos[i]?1:-1}
  // a branch that shares only a few stops with this trip is not its return
  return all<3||pos.length<st.length*.5||Math.abs(up)/all<.3?0:Math.sign(up);
 }
 /** A stop this trip does not serve (any more): what the same line does there. */
 function otherTrips(trip,feed,dest,opts={}){
  const line=lineKey(trip.line),ids=new Set(dest.ids.map(String)),name='La '+trip.line;
  if((trip.stops||[]).slice(0,trip.next).some(x=>ids.has(String(x.stop.stop_id))))return {k:'no',t:'Ci sei già passato',s:'Questa corsa non ci torna'};
  if(!line||!feed)return null;
  const on=services(feed,trip.date),open=[...ids].filter(id=>!opts.closed?.get(id)?.has(line)),ways=new Map();let known=false;
  for(const [route,list] of feed.tripsByRoute){
   if(lineKey(lineLabel(feed.routesById.get(route)))!==line)continue;
   for(const t of list){
    const st=feed.timesByTrip.get(t.trip_id);if(!st||st.length<2)continue;known=true;
    // at the last stop nobody gets on, but passengers do get off: it counts
    const x=st.find(x=>x.stop&&ids.has(String(x.stop.stop_id)));if(!x)continue;
    const key=st.map(x=>x.stop?.stop_id).join();
    let way=ways.get(key);if(!way)ways.set(key,way={sense:sense(trip,st),to:headsign(t,st),next:null});
    if(on&&!on.has(t.service_id))continue;
    const time=seconds(x.arrival||x.departure);if(time!==null&&time>trip.now&&(way.next===null||time<way.next))way.next=time;
   }
  }
  if(!known)return null;
  if(!ways.size)return {k:'no',t:name+' non ferma qui',s:'Né all’andata né al ritorno, secondo gli orari'};
  if(!open.length)return {k:'warn',t:'Fermata sospesa adesso per la '+trip.line,s:'C’è una deviazione in corso'};
  const all=[...ways.values()],same=all.filter(w=>w.sense>0),back=all.filter(w=>w.sense<0),use=same.length?same:back.length?back:all;
  const soon=use.filter(w=>w.next!==null).sort((a,b)=>a.next-b.next)[0],w=soon||use[0];
  const tidy=x=>(x=x.replace(/\s+via\s.*$/i,'').split(/-(?=\S{4})/).pop().trim()||x)===x.toUpperCase()?x.toLowerCase().replace(/(^|[^a-zà-ú])([a-zà-ú])/g,(m,a,b)=>a+b.toUpperCase()):x;
  return {k:'warn',t:name+(same.length||!back.length?' ci ferma, ma con altre corse':back.length===all.length?' ci ferma solo nell’altro senso':' ci ferma nell’altro senso'),
   s:'Verso '+tidy(w.to)+': '+(soon?'prossima oggi alle '+clock(soon.next):'oggi non ci sono più corse')};
 }

 /** The card for a destination. */
 function card(trip,feed,dest,opts={}){
  const view={title:dest.name,sub:dest.sub||'',blocks:[],buttons:[],foot:''},B=view.blocks,{stops,offsets,next}=trip;
  const ahead=stops.length>next;
  if(dest.type==='via'){
   const on=onStreet(trip,dest.lines),left=on.ranges.filter(r=>r[1]>trip.along+20);
   if(left.length){
    const drive=left.reduce((n,r)=>n+r[1]-Math.max(r[0],trip.along),0);
    B.push({k:'yes',t:'Sì, ci passi',s:on.share>=.85&&left.length===on.ranges.length&&left[0][0]>trip.along-20?'La percorri quasi tutta':'La percorri per circa '+distanceText(drive)});
    const {at,estimated}=etas(trip),here=[];
    for(let i=next;i<stops.length;i++)if(left.some(r=>offsets[i]>=r[0]-40&&offsets[i]<=r[1]+40)&&toLines([stops[i].stop.lat,stops[i].stop.lng],dest.lines)<=45)here.push(i);
    if(here.length){
     B.push({k:'sec',t:here.length===1?'Fermata sulla via':'Fermate sulla via'});
     for(const i of here)B.push({k:'stop',t:stops[i].stop.stop_name,s:stopsAway(i-next),time:(estimated?'~':'')+clock(at[i]),i});
     view.foot=foot(estimated,false);
     view.buttons=here.length===1?[{t:'Avvisami alla fermata',a:'pin:'+here[0],main:true},{t:'Mappa',a:showAt(stops[here[0]].stop)}]:[{t:'Mappa',a:showAt(stops[here[0]].stop)}];
     return view;
    }
    B.push({k:'warn',t:'Su questa via la corsa non ha fermate',s:''});
   }else if(on.ranges.length)B.push({k:'no',t:'Ci sei già passato',s:'Il resto della corsa non ci torna'});
   else B.push({k:'no',t:'No, non ci passi',s:(dest.sub?'A '+dest.sub+': ':'')+(on.crossed?'la incroci soltanto':'la corsa fa un’altra strada')});
  }
  if(!ahead){B.push({k:'warn',t:'Le fermate della corsa non sono disponibili',s:feed?'La corsa è finita o non ha fermate associate':'Orari Busitalia non ancora caricati'});return view}
  if(dest.type==='fermata'){
   const i=stops.findIndex((s,n)=>n>=next&&dest.ids.includes(s.stop.stop_id));
   if(i>=0)B.push({k:'yes',t:'Sì, ci fermi',s:''});
   else{const o=otherTrips(trip,feed,dest,opts);if(o)B.push(o)}
  }
  const {direct,change,estimated}=plan(trip,feed,dest,opts),useChange=change&&(!direct||change.cost<direct.cost);
  const badge=trip.line||'';
  if(useChange){
   const s=stops[change.i].stop,line=lineLabel(feed.routesById.get(change.route)),min=Math.floor(change.slack/60);
   const wait=Math.round((change.dep-etas(trip).at[change.i])/60);
   B.push({k:'step',badge,t:'Scende a '+s.stop_name,s:'Con te, '+stopsAway(change.i-next),time:(estimated?'~':'')+clock(etas(trip).at[change.i])});
   B.push({k:'step',badge:line,t:'Prende la '+line+' per '+headsign(change.trip,feed.timesByTrip.get(change.trip.trip_id)),s:changeText(trip,feed,change),time:clock(change.dep)});
   B.push({k:'step',icon:'pin',t:'Scende a '+change.to.stop_name,s:change.walk<25?'È arrivato':'Poi circa '+distanceText(change.walk)+' a piedi',time:clock(change.arr)});
   const next2=change.later!==null?'Se la perde, la '+line+' successiva passa alle '+clock(change.later)+'.':'È l’ultima corsa utile di oggi.';
   B.push(min<4?{k:'warn',t:'Cambio stretto: '+minutes(Math.max(1,wait)),s:next2}:{k:'ok',t:minutes(wait)+' per il cambio',s:next2});
   view.buttons=[{t:'Avvisami alla fermata',a:'pin:'+change.i,main:true},{t:'Mappa',a:showAt(s)}];
   view.foot=foot(estimated,line);
  }else if(direct){
   const s=stops[direct.i].stop;
   B.push({k:'step',badge,t:'Scende a '+s.stop_name,s:'Con te, '+stopsAway(direct.i-next),time:(estimated?'~':'')+clock(direct.time)});
   if(direct.walk>=25)B.push({k:'step',icon:'walk',t:'Circa '+distanceText(direct.walk)+' a piedi',s:minutes(Math.max(1,Math.round(direct.walk/WALK/60)))+' di strada',time:''});
   view.buttons=[{t:'Avvisami alla fermata',a:'pin:'+direct.i,main:true},{t:'Mappa',a:showAt(s)}];
   view.foot=foot(estimated,false);
  }else{
   let i=next,d=Infinity;
   for(let n=next;n<stops.length;n++){const q=toLines([stops[n].stop.lat,stops[n].stop.lng],dest.lines);if(q<d){d=q;i=n}}
   B.push({k:'warn',t:feed?'Nessun collegamento con un solo cambio nelle prossime 3 ore':'Orari Busitalia non ancora caricati',s:'La tua fermata più vicina è '+stops[i].stop.stop_name+', a circa '+distanceText(d*DETOUR)+'.'});
   view.buttons=[{t:'Mappa',a:showAt(stops[i].stop)}];
  }
  return view;
 }
 /** Stop names as in the feed, without the double spaces. */
 function answer(...args){const v=card(...args);for(const b of v.blocks)b.t=b.t.replace(/\s+/g,' ').trim();return v}
 function foot(estimated,line){return (estimated?'Il tuo orario è stimato dalla distanza.':'Orari programmati.')+(line?' Il ritardo della '+line+' non è noto.':'')}
 return {fold,decode,services,index,parse,search,suggestions,row,destination,onStreet,sense,plan,answer,etas,clock,distanceText,lineLabel,lineKey,metres};
});
