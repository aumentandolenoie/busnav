/* Passengers, in the drive screen: "Dove va?" (dovesiva.js) and the bell on a stop, that
 * reminds the driver to tell the passengers who asked. The web app draws the cards here; the
 * iOS and Android drive screens send the same requests ("doveVa") and draw the same view. */
(function(){
'use strict';
const P={},el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
const ICONS={
 pin:'<path d="M12 21.5s7-6.4 7-12a7 7 0 1 0-14 0c0 5.6 7 12 7 12z"/><circle cx="12" cy="9.5" r="2.5"/>',
 road:'<path d="M8 3 4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3"/>',
 stop:'<rect x="5" y="4" width="14" height="13" rx="3"/><path d="M5 11h14M8 17v3M16 17v3M8.5 14h.01M15.5 14h.01"/>',
 map:'<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/>',
 net:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 walk:'<circle cx="13" cy="4" r="1.8"/><path d="m9 21 3-7-2-3 1-4 3 3 3 1M12 14l3 3 1 4M8 11l3-4"/>',
 bell:'<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
 mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'
};
const svg=(name,full)=>'<svg viewBox="0 0 24 24" fill="'+(full?'currentColor':'none')+'" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(ICONS[name]||ICONS.pin)+'</svg>';

// ---- Campanelle: stops where somebody asked to be told -----------------------------
// Kept by stop, not by position in the list: switching between detour and normal GPX during
// the trip keeps them. A stop that has been passed loses its bell.
const FIRST_M=1000,HERE_M=55;
let pins=[],pinsOf=null,leftAt=0;
const stopsNow=()=>current?.stops||[];
function pinIndex(p){
 let best=-1;const offs=current?.offsets||[];
 stopsNow().forEach((s,i)=>{if(String(s.stop?.stop_id)===p.id&&s.stop?.stop_name===p.name&&(best<0||Math.abs(offs[i]-p.at)<Math.abs(offs[best]-p.at)))best=i});
 return best;
}
P.list=()=>pins.map(pinIndex).filter(i=>i>=0).sort((a,b)=>a-b);
P.isOn=i=>pins.some(p=>pinIndex(p)===i);
P.set=(i,on)=>{
 const s=stopsNow()[i];if(!s||P.isOn(i)===on)return;
 if(on)pins.push({id:String(s.stop.stop_id),name:s.stop.stop_name,at:current.offsets[i],stage:0});
 else pins=pins.filter(p=>pinIndex(p)!==i);
 changed();
};
P.toggle=i=>P.set(i,!P.isOn(i));
/** The bells as the native drive screen has them (it keeps them with the page closed too). */
P.fromNative=list=>{if(!Array.isArray(list))return;const keep=new Set(list.map(Number));pins=pins.filter(p=>keep.has(pinIndex(p)));for(const i of keep)P.set(i,true)};
function changed(){renderChip();globalThis.LineaUI?.stopsChanged?.();refreshCard()}
function nextPin(){const n=typeof nextStopIdx==='number'?nextStopIdx:0;return P.list().find(i=>i>=n)??-1}
let shownAlert=-1;
function renderChip(){
 const box=document.querySelector('#driveBottom .drive-scroll');if(!box)return;
 let chip=$('pinChip');const i=nextPin(),show=i>=0&&i!==shownAlert&&navigationFullscreen;
 if(!chip){chip=el('div','pin-chip');chip.id='pinChip';chip.innerHTML=svg('bell',true)+'<span></span>';box.append(chip)}
 const was=chip.hidden;chip.hidden=!show;
 if(show)chip.querySelector('span').textContent='Avviso a '+stopsNow()[i].stop.stop_name+' · fra '+niceDistance(Math.max(0,current.offsets[i]-(lastAlong||0)));
 if(was!==chip.hidden&&typeof scheduleDriveLayout==='function')scheduleDriveLayout();
}
function renderAlert(i){
 let box=$('pinAlert');
 if(i<0){shownAlert=-1;if(box)box.hidden=true;return}
 if(!box){
  box=el('section','pin-alert');box.id='pinAlert';box.setAttribute('role','alert');box.innerHTML=svg('bell',true)+'<div><strong>Avvisa i passeggeri</strong><small></small></div>';
  const done=el('button','','Fatto');done.type='button';done.addEventListener('click',()=>{const n=shownAlert;renderAlert(-1);if(n>=0)P.set(n,false)});
  box.append(done);$('driveView').append(box);
 }
 shownAlert=i;box.hidden=false;
}
/** Every reliable position: first notice when the stop is the next one (within 1 km), second at the stop. */
P.tick=(along,next)=>{
 if(!pins.length){if(shownAlert>=0)renderAlert(-1);return}
 const before=pins.length;pins=pins.filter(p=>{const i=pinIndex(p);return i<0||i>=next});
 if(pins.length!==before)changed();
 if(shownAlert>=0&&shownAlert<next)renderAlert(-1);
 const pin=pins.find(p=>pinIndex(p)===next);
 if(pin){
  const left=current.offsets[next]-along,name=pin.name;
  if(left<=HERE_M&&pin.stage<2){
   pin.stage=2;enqueueVoice('Sei a '+name+'. Avvisa i passeggeri.','stop',{key:'pin:'+next});
  }else if(left<=FIRST_M&&pin.stage<1){pin.stage=1;enqueueVoice('La prossima è '+name+'. Avvisa i passeggeri.','stop',{key:'pin:'+next})}
  if(pin.stage>0){if(shownAlert!==next)renderAlert(next);$('pinAlert').querySelector('small').textContent=left<=HERE_M?'Sei a '+name:'Prossima: '+name+' · '+niceDistance(Math.max(0,left)).replace(' ','\u00a0');placeAlert()}
 }
 renderChip();
};
function placeAlert(){const t=$('driveTop'),b=$('pinAlert');if(!t||!b)return;const land=innerWidth>innerHeight;b.style.top=(t.offsetTop+t.offsetHeight+8)+'px';b.style.left=t.offsetLeft+'px';b.style.width=t.offsetWidth+'px';b.dataset.land=land?'yes':'no'}
/** Drive screen opened: the bells stay only when the GPX was just switched during the trip. */
P.enter=()=>{if(Date.now()-leftAt>15000)pins=[];pins.forEach(p=>p.stage=0);renderAlert(-1);renderChip();load().catch(()=>{})};
P.leave=()=>{leftAt=Date.now();if(!nativeMode)pins=pins.filter(p=>p.at>(lastAlong||0)+60);renderAlert(-1);closeSheet()};

// ---- "Dove va?" ---------------------------------------------------------------------
let dataReady=null,ix=null,ixFeed=null,state={results:[],q:'',dest:null},seq=0;
const RECENT='lineapilot-dove-va';
const recent=()=>{try{const l=JSON.parse(localStorage.getItem(RECENT)||'[]');return Array.isArray(l)?l.filter(x=>typeof x==='string').slice(0,3):[]}catch{return []}};
function remember(q){if(!q||q.length<3)return;try{localStorage.setItem(RECENT,JSON.stringify([q,...recent().filter(x=>x!==q)].slice(0,3)))}catch{}}
function load(){
 if(!dataReady){dataReady=(globalThis.DataStore?DataStore.get('vie.json'):fetch('vie.json').then(r=>r.json()));dataReady.catch(()=>{dataReady=null})}
 return dataReady;
}
/** The stops are found by town too: the list of towns first, but never waiting long for it. */
let townsAsked=null;
async function towns(){
 if(!globalThis.LineaUI||LineaUI.comuni||!globalThis.DataStore)return;
 if(!townsAsked)townsAsked=DataStore.get('comuni.json').then(d=>{if(d&&!LineaUI.comuni)LineaUI.setComuni(d)}).catch(e=>console.warn('comuni.json',e)).finally(()=>{townsAsked=null});
 await Promise.race([townsAsked,new Promise(r=>setTimeout(r,2500))]);
}
async function index(){
 let data=null;try{data=await load()}catch(e){console.warn('vie.json',e)}
 await towns();
 const f=typeof feed!=='undefined'?feed:null;
 if(!ix||ixFeed!==f||!ix.data&&data){ix=DoveVa.index(data,f,(la,lo)=>globalThis.LineaUI?.comuni?Comuni.townOf(LineaUI.comuni,la,lo):null);ixFeed=f}
 return ix;
}
function trip(at){
 const r=current?.academy,g=current?.trip?.route_id&&ixFeed?.routesById.get(current.trip.route_id);
 return {points:(current?.points||[]).map(p=>[p.lat,p.lng]),dists:current?.dists||[],stops:stopsNow(),offsets:current?.offsets||[],
  along:at?.along??lastAlong??0,next:at?.stop??nextStopIdx??0,delay:at?at.delay??0:stopDelaySec??0,now:nowSeconds(),date:todayISO(),
  tripId:current?.trip?.trip_id||null,line:g?DoveVa.lineLabel(g):String(r?.line||'').split(' ')[0]};
}
/** Stops suspended right now by a detour, with the lines that skip them. */
function closedStops(){
 const out=new Map();if(typeof deviazioniData==='undefined'||!deviazioniData)return out;const now=new Date();
 for(const r of deviazioniData.routes||[]){
  if(!r.suspendedStops?.length)continue;const c=Deviazioni.communication(deviazioniData,r.communication);
  if(Deviazioni.usable(c)&&Deviazioni.windows(c).some(w=>w.from<=now&&now<=w.to))for(const s of r.suspendedStops)(out.get(String(s))||out.set(String(s),new Set()).get(String(s))).add(DoveVa.lineKey(r.line));
 }
 return out;
}
const MAP_ROW={k:'row',icon:'map',t:'Scegli sulla mappa',s:'Se il posto non si trova per nome',a:'map'};
const netRow=q=>({k:'row',icon:'net',t:'Cerca «'+q+'» in internet',s:(nativeMode?(PHONE==='apple'?'Apple Mappe e OpenStreetMap':'Mappe del telefono e OpenStreetMap'):'OpenStreetMap')+', anche con il numero civico',a:'net'});

// ---- Maps of the phone ------------------------------------------------------------------
// The list of the app comes from OpenStreetMap, where some hotels and shops are missing. The
// apps also ask the maps of the phone (Apple Maps on iPhone, the geocoder on Android): asked
// by itself while the driver types, its places go below those of the list. On the web it does
// not exist. Results are shown and forgotten, never kept.
const PHONE=window.LineaPilotAndroid?.postMessage?'android':'apple',PHONE_FROM=PHONE==='apple'?'Da Apple Mappe':'Dalle mappe del telefono';
let asking=0;const waiting=new Map();
P.found=d=>{const done=waiting.get(+d?.id);if(done){waiting.delete(+d.id);done(d.error||!Array.isArray(d.results)?null:d.results)}};
function routeBox(pad=.1){
 const p=current?.points||[];if(!p.length)return [44.9,11,46,12.8];
 return [Math.min(...p.map(x=>x.lat))-pad,Math.min(...p.map(x=>x.lng))-pad,Math.max(...p.map(x=>x.lat))+pad,Math.max(...p.map(x=>x.lng))+pad].map(x=>+x.toFixed(4));
}
/** The same words for the whole route and for the next towns on it: in the city of the map
 *  Apple gives only one "hotel milano", the one of Padova, and not the one of Abano ahead. */
function phoneAsks(q,at){
 const asks=[{q,box:routeBox()}],t=trip(at),comuni=globalThis.LineaUI?.comuni;if(!comuni||!t.points.length)return asks;
 const ahead=new Map(),every=Math.max(1,Math.floor(t.points.length/150)),said=' '+DoveVa.fold(q)+' ';
 t.points.forEach((p,i)=>{if(i%every&&i!==t.points.length-1||(t.dists[i]??0)<t.along)return;const c=Comuni.townOf(comuni,p[0],p[1]);if(c)(ahead.get(c)||ahead.set(c,[]).get(c)).push(p)});
 let list=[...ahead];
 if(list.some(([c])=>said.includes(' '+DoveVa.fold(c).split(' ')[0]+' ')))return asks; // the town is in the words already
 if(list.length>3)list=[...new Set([1,Math.round(list.length/2),list.length-1])].map(i=>list[i]); // long lines: the next, half way, the last
 for(const [c,p] of list)asks.push({q:q+' '+c,box:[Math.min(...p.map(x=>x[0]))-.03,Math.min(...p.map(x=>x[1]))-.03,Math.max(...p.map(x=>x[0]))+.03,Math.max(...p.map(x=>x[1]))+.03].map(x=>+x.toFixed(4))});
 return asks;
}
/** Raw places of the phone, or null when it cannot answer (no network, web). */
function askPhone(q,at){
 if(!nativeMode)return Promise.resolve(null);
 const id=++asking;
 return new Promise(done=>{
  waiting.set(id,done);setTimeout(()=>P.found({id,error:true}),7000);
  if(!nativePost({type:'placeSearch',id,asks:phoneAsks(q,at)}))P.found({id,error:true});
 });
}
const GENERIC=new Set('hotel albergo terme ristorante pizzeria bar via viale piazza corso vicolo largo strada il lo la i gli le l di del della dei delle d da a ad al in e'.split(' '));
/** Places worth showing: near the route, with the words asked when some have them, those within
 *  walking distance of the road still ahead first; without the ones already in the list. */
function phoneResults(list,q,t,known){
 const words=DoveVa.fold(q).split(' ').filter(w=>w&&!GENERIC.has(w)),pts=t.points.length?t.points:null;
 const every=pts?Math.max(1,Math.floor(pts.length/400)):1,road=pts?pts.map((p,i)=>({p,d:t.dists[i]??0})).filter((_,i)=>i%every===0||i===pts.length-1):[];
 const far=(at,ahead)=>{let m=Infinity;for(const r of road)if(!ahead||r.d>=t.along)m=Math.min(m,DoveVa.metres(at,r.p));return m};
 let out=(list||[]).map(x=>{
  const at=[+x.lat,+x.lon],street=String(x.street||'').slice(0,90),town=String(x.town||'').slice(0,50),kind=String(x.kind||'').slice(0,20);
  let name=String(x.name||street).slice(0,90);if(!street&&!kind&&name===town)name=''; // only the town: not an answer
  // Apple calls the hotel just "Milano".
  const plain=name&&kind&&!DoveVa.fold(name).includes(DoveVa.fold(kind));if(plain&&kind==='Hotel')name='Hotel '+name;
  const has=(' '+DoveVa.fold(name+' '+street+' '+town)+' ');
  return {type:'point',name,sub:[plain&&kind!=='Hotel'?kind:'',DoveVa.fold(street)===DoveVa.fold(name)?'':street,town].filter(Boolean).join(' · '),at,all:words.every(w=>has.includes(' '+w)),near:0};
 }).filter(e=>e.name&&e.at.every(Number.isFinite));
 if(road.length)out=out.filter(e=>(e.near=far(e.at))<=25000);
 if(out.some(e=>e.all))out=out.filter(e=>e.all);
 const sig=s=>DoveVa.fold(s).split(' ').filter(w=>!GENERIC.has(w)).join(' ');
 out=out.filter((e,i)=>!known.some(k=>k.at&&DoveVa.metres(k.at,e.at)<300&&sig(k.name)===sig(e.name))&&out.findIndex(o=>o.name===e.name&&DoveVa.metres(o.at,e.at)<80)===i);
 if(road.length)for(const e of out){const d=far(e.at,true);e.rank=(d<=900?0:1e6)+Math.min(d,999999)}
 return out.sort((a,b)=>(a.rank||0)-(b.rank||0)).slice(0,5).map(({type,name,sub,at})=>({type,name,sub,at}));
}
const pointRow=(e,n)=>({k:'row',icon:'pin',t:e.name,s:e.sub,a:'pick:'+n});
/** The view of a search with the places of the phone added, or null when there is nothing to add. */
async function moreView(view,at){
 const q=state.q,results=state.results;
 if(!nativeMode||!view?.search||state.dest||DoveVa.fold(q).replace(/ /g,'').length<4)return null;
 await new Promise(r=>setTimeout(r,450)); // the driver is still typing: one question, not one a letter
 if(state.results!==results)return null;
 const list=await askPhone(q,at);if(!list||state.results!==results)return null;
 const i=await index(),known=results.filter(e=>e.type==='luogo').map(e=>{const d=DoveVa.destination(i,e);return {name:e.name,at:d.at}});
 const found=phoneResults(list,q,trip(at),known);if(!found.length||state.results!==results)return null;
 const from=results.length;results.push(...found);
 const blocks=view.blocks.filter(b=>b.k!=='warn'),end=blocks.findIndex(b=>b.a==='map'),net=blocks.findIndex(b=>b.a==='net');
 blocks.splice(net>0?net:end,0,{k:'sec',t:PHONE_FROM},...found.map((e,n)=>pointRow(e,from+n)));
 return {...view,blocks,more:true};
}
async function searchView(q,at){
 const i=await index(),t=trip(at),blocks=[];q=String(q||'').trim();state.q=q;state.dest=null;
 if(DoveVa.fold(q).length<2){
  state.results=[];
  const old=recent();if(old.length){blocks.push({k:'sec',t:'Ultime ricerche'});for(const r of old)blocks.push({k:'row',icon:'clock',t:r,s:'',a:'q:'+r})}
  state.results=DoveVa.suggestions(i,t);
  if(state.results.length){blocks.push({k:'sec',t:'Vicino al tuo percorso'});state.results.forEach((e,n)=>blocks.push(DoveVa.row(i,e,'pick:'+n)))}
  blocks.push(MAP_ROW);
 }else{
  state.results=DoveVa.search(i,q,t);
  if(state.results.fixed)blocks.push({k:'sec',t:'Risultati per «'+state.results.fixed+'»'});
  state.results.forEach((e,n)=>blocks.push(DoveVa.row(i,e,'pick:'+n)));
  if(!state.results.length)blocks.push({k:'warn',t:'Nessun posto trovato con questo nome',s:i.data?'':'L’elenco di vie e luoghi non è disponibile'});
  const civic=DoveVa.parse(q).civic,net=netRow(q);
  if(civic)blocks.unshift(net);else blocks.push(net);
  blocks.push(MAP_ROW);
 }
 return {search:true,title:'Dove va il passeggero?',q,blocks,buttons:[],foot:''};
}
async function netView(q,at){
 const [south,west,north,east]=routeBox(),box=[west,north,east,south],phone=askPhone(q,at);state.dest=null;
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),9000);let list=null;
 try{
  const r=await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&countrycodes=it&accept-language=it&viewbox='+box.map(x=>x.toFixed(4)).join(',')+'&q='+encodeURIComponent(q),{signal:c.signal});
  if(r.ok)list=await r.json();
 }catch(e){console.warn('Ricerca in internet',e)}finally{clearTimeout(timer)}
 const base={search:true,title:'Dove va il passeggero?',q,buttons:[],foot:'Risultati © OpenStreetMap contributors'};
 const own=phoneResults(await phone,q,trip(at),[]);
 if(!Array.isArray(list)&&!own.length)return {...base,blocks:[{k:'warn',t:'Ricerca in internet non riuscita',s:'Controlla la rete, oppure cerca la via o la fermata senza numero civico'},MAP_ROW],foot:''};
 const civic=DoveVa.parse(q).civic;
 const osm=(list||[]).map(x=>{const a=x.address||{},town=a.city||a.town||a.village||a.municipality||'';
  const street=[a.road,a.house_number].filter(Boolean).join(' '),name=x.name&&x.name!==a.road?x.name:street||String(x.display_name||'').split(',')[0];
  return {type:'point',name,sub:[name===street?'':street,town,civic&&!a.house_number?'numero civico non trovato':''].filter(Boolean).join(' · '),at:[+x.lat,+x.lon]}}).filter(e=>e.at.every(Number.isFinite));
 const rest=osm.filter(e=>!own.some(o=>DoveVa.metres(o.at,e.at)<80&&DoveVa.fold(o.name)===DoveVa.fold(e.name)));
 state.results=[...own,...rest];
 const title=t=>own.length?[{k:'sec',t}]:[];
 return {...base,foot:rest.length?base.foot:'',blocks:[...title(PHONE_FROM),...own.map(pointRow),...(rest.length?title('Da OpenStreetMap'):[]),...rest.map((e,n)=>pointRow(e,own.length+n)),...(state.results.length?[]:[{k:'warn',t:'Nessun risultato',s:''}]),MAP_ROW]};
}
async function answerView(e,at){
 const i=await index();state.dest=DoveVa.destination(i,e);
 return DoveVa.answer(trip(at),ixFeed,state.dest,{closed:closedStops()});
}
/** One request → one view, for the web card and for the native screens. */
P.respond=async(act,q,at)=>{
 if(act==='net')return netView(state.q||q,at);
 if(act.startsWith('q:'))return searchView(act.slice(2),at);
 if(act.startsWith('pick:')){const e=state.results[+act.slice(5)];if(!e)return searchView(state.q,at);remember(e.name+(e.c?' '+e.c:''));return answerView(e,at)}
 if(act.startsWith('point:')){const p=act.slice(6).split(',').map(Number);return answerView({type:'point',name:'Punto scelto sulla mappa',sub:globalThis.Comuni?Comuni.townOf(globalThis.LineaUI?.comuni,p[0],p[1]):'',at:p},at)}
 return searchView(act==='back'?state.q:q,at);
};
P.native=async d=>{
 if(!d)return;P.fromNative(d.pins);const mine=++nativeTurn;let view;const at={along:+d.along||0,stop:+d.stop||0,delay:Number.isFinite(d.delay)?d.delay:0};
 try{view=await P.respond(String(d.act||'search'),d.q||'',at)}
 catch(e){console.error('Dove va?',e);view={title:'Dove va il passeggero?',search:true,q:d.q||'',blocks:[{k:'warn',t:'Ricerca non riuscita',s:'Riprova'}],buttons:[],foot:''}}
 nativePost({type:'doveVa',seq:d.seq,view});
 const more=await moreView(view,at).catch(e=>{console.warn('Mappe del telefono',e);return null});
 if(more&&mine===nativeTurn)nativePost({type:'doveVa',seq:d.seq,view:more});
};
let nativeTurn=0;

// ---- the card (web) -------------------------------------------------------------------
let shown=null,picking=false;
const sheet=()=>$('doveVaSheet');
function closeSheet(){const s=sheet();if(s)s.hidden=true;stopPicking();$('driveWhere')?.setAttribute('aria-expanded','false')}
P.close=closeSheet;
function openSheet(){
 closeTicketSheet();closeDriveStops();build();sheet().hidden=false;$('driveWhere').setAttribute('aria-expanded','true');
 run('search','');setTimeout(()=>$('doveVaInput').focus(),60);
}
function build(){
 if(sheet())return;
 const s=el('section','dove-va');s.id='doveVaSheet';s.hidden=true;s.setAttribute('role','dialog');s.setAttribute('aria-label','Dove va il passeggero?');
 s.innerHTML='<div class="dv-head"><div><strong></strong><small></small></div></div><form class="dv-form"><input id="doveVaInput" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Hotel, via, fermata…" aria-label="Destinazione del passeggero"></form><div class="dv-body" aria-live="polite"></div><div class="dv-buttons"></div><p class="dv-foot"></p>';
 const head=s.querySelector('.dv-head'),back=el('button','dv-back','Cerca');back.type='button';back.textContent='‹';back.setAttribute('aria-label','Torna alla ricerca');back.addEventListener('click',()=>{run('back');$('doveVaInput').focus()});
 const close=el('button','dv-close','Chiudi');close.type='button';close.addEventListener('click',closeSheet);head.prepend(back);head.append(close);
 const input=s.querySelector('input');let timer=null;
 input.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>run('search',input.value),160)});
 s.querySelector('form').addEventListener('submit',e=>{e.preventDefault();clearTimeout(timer);input.blur();if(input.value!==state.q)run('search',input.value)});
 const Speech=globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition;
 if(Speech){
  const mic=el('button','dv-mic');mic.type='button';mic.setAttribute('aria-label','Detta la destinazione');mic.innerHTML=svg('mic');
  mic.addEventListener('click',()=>{
   try{const r=new Speech();r.lang='it-IT';r.interimResults=false;mic.classList.add('on');
    r.onresult=e=>{input.value=e.results[0][0].transcript;run('search',input.value)};r.onerror=e=>{if(e.error!=='no-speech'&&e.error!=='aborted')toast('Dettatura non disponibile: usa il microfono della tastiera')};
    r.onend=()=>mic.classList.remove('on');r.start()}catch(e){mic.classList.remove('on')}
  });
  s.querySelector('form').append(mic);
 }
 $('driveView').append(s);
}
async function run(act,q=''){
 const mine=++seq;if(act.startsWith('q:'))$('doveVaInput').value=act.slice(2);
 let view;try{if(act!=='search')render({...(shown||{}),busy:true});view=await P.respond(act,q)}
 catch(e){console.error('Dove va?',e);view={search:true,title:'Dove va il passeggero?',q,blocks:[{k:'warn',t:'Ricerca non riuscita',s:'Riprova'}],buttons:[],foot:''}}
 if(mine===seq)render(view);
}
function act(a){
 if(a==='map'){startPicking();return}
 if(a.startsWith('pin:')){P.toggle(+a.slice(4));return}
 if(a.startsWith('show:')){const [lat,lng]=a.slice(5).split(',').map(Number),s=stopsNow().find(x=>x.stop.lat===lat&&x.stop.lng===lng);closeSheet();globalThis.LineaUI?.showStop?.({lat,lng,name:s?.stop.stop_name||'Fermata'});return}
 run(a);
}
function refreshCard(){if(shown&&sheet()&&!sheet().hidden)render(shown)}
function render(view){
 const s=sheet();if(!s)return;
 s.dataset.busy=view.busy?'yes':'no';if(view.busy)return;
 const same=shown===view;shown=view;
 s.querySelector('.dv-head strong').textContent=view.title;s.querySelector('.dv-head small').textContent=view.sub||'';
 s.dataset.mode=view.search?'search':'answer';
 const body=s.querySelector('.dv-body'),top=same?body.scrollTop:0;body.replaceChildren();
 for(const b of view.blocks||[])body.append(block(b));
 body.scrollTop=top;
 const buttons=s.querySelector('.dv-buttons');buttons.replaceChildren();buttons.hidden=!view.buttons?.length;
 for(const b of view.buttons||[]){
  const n=el('button',b.main?'main':'');n.type='button';const pin=b.a.startsWith('pin:')?+b.a.slice(4):-1,on=pin>=0&&P.isOn(pin);
  n.innerHTML=pin>=0?svg('bell',on):'';n.append(el('span','',on?'Avviso acceso':b.t));if(on)n.classList.add('on');
  n.addEventListener('click',()=>act(b.a));buttons.append(n);
 }
 const f=s.querySelector('.dv-foot');f.textContent=view.foot||'';f.hidden=!view.foot;
}
function bell(i){
 const on=P.isOn(i),b=el('button','stop-bell'+(on?' on':''));b.type='button';b.innerHTML=svg('bell',on);b.setAttribute('aria-pressed',String(on));
 b.setAttribute('aria-label',(on?'Togli l’avviso a ':'Avvisami a ')+(stopsNow()[i]?.stop.stop_name||''));b.addEventListener('click',e=>{e.stopPropagation();P.toggle(i)});return b;
}
P.bell=bell;
function block(b){
 if(b.k==='sec')return el('div','dv-sec',b.t);
 const texts=()=>{const d=el('div','dv-text');d.append(el('strong','',b.t));if(b.s)d.append(el('small','',b.s));return d};
 if(b.k==='row'){const r=el('button','dv-row');r.type='button';r.innerHTML=svg(b.icon);r.append(texts());r.addEventListener('click',()=>act(b.a));return r}
 if(b.k==='step'){const r=el('div','dv-step'),n=el('span','dv-badge',b.badge||'');if(!b.badge)n.innerHTML=svg(b.icon);if(String(b.badge||'').length>2)n.classList.add('long');r.append(n,texts(),el('time','',b.time||''));return r}
 if(b.k==='stop'){const r=el('div','dv-stop'+(P.isOn(b.i)?' on':''));r.append(texts(),el('time','',b.time||''),bell(b.i));return r}
 const r=el('div','dv-note '+b.k);r.append(texts());return r;
}
// Tap on the map: the sheet leaves the map free until a point is chosen.
function startPicking(){
 picking=true;sheet().hidden=true;let bar=$('pickBar');
 if(!bar){bar=el('div','pick-bar');bar.id='pickBar';bar.append(el('span','','Tocca il punto sulla mappa'));const no=el('button','','Annulla');no.type='button';no.addEventListener('click',()=>{stopPicking();sheet().hidden=false});bar.append(no);$('driveView').append(bar)}
 bar.hidden=false;$('driveView').dataset.picking='yes';$('followToggle').checked=false;map.dragging.enable();map.once('click',picked);
}
function picked(e){stopPicking();sheet().hidden=false;run('point:'+e.latlng.lat.toFixed(6)+','+e.latlng.lng.toFixed(6))}
function stopPicking(){
 if(!picking)return;picking=false;map.off('click',picked);$('pickBar').hidden=true;delete $('driveView').dataset.picking;
 if(navigationFullscreen){$('followToggle').checked=true;map.dragging.disable()}
}
$('driveWhere')?.addEventListener('click',()=>{sheet()&&!sheet().hidden?closeSheet():openSheet()});
addEventListener('resize',()=>{if(shownAlert>=0)placeAlert()});
// Phone keyboard open: the card stays in the part of the screen still visible.
window.visualViewport?.addEventListener('resize',()=>{const s=sheet(),v=window.visualViewport,cut=Math.max(0,innerHeight-v.height-v.offsetTop);if(s){s.style.bottom=cut>80?(cut+8)+'px':'';s.style.height=cut>80&&s.dataset.mode==='search'?Math.min(560,v.height-24)+'px':''}});
globalThis.Passeggeri=P;
})();
