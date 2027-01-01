/* LineaPilot · turno del giorno dalla Bacheca aziendale (solo app iPhone e Android).
 * The driver signs in on the real page of the Bacheca, in a window opened by the native app:
 * LineaPilot never reads nor stores name and password. What stays on the phone is the page's
 * own access (cookie), as in a browser; "Scollega" deletes it, and so does removing the app.
 * Nothing is sent anywhere: only shift code, buses and trip times are read from the page,
 * never the name of the employee. The page is the mobile one, which the company keeps up to
 * date during the day: at the left of «TIPO CORSA» the bus to drive (it can change), at the
 * right the «turno vettura» of the shift documents. */
(function(root){
'use strict';
const CONFIG=root.LineaConfig||(typeof require==='function'?require('./config.js'):null);
const URL_OGGI=CONFIG.links.bacheca;
const KEY='lineapilot-bacheca';

/** Runs inside the page of the Bacheca. Returns a JSON string: {login} | {ready,date,shifts,trips}. */
function extract(){
 const clean=s=>String(s||'').replace(/[\uE000-\uF8FF]/g,' ').replace(/\s+/g,' ').trim();
 const shown=e=>!!(e&&(e.offsetWidth||e.offsetHeight||e.getClientRects().length));
 // Every piece of text on the screen, in order, with its place.
 const words=[],walk=document.createTreeWalker(document.body||document.documentElement,NodeFilter.SHOW_TEXT);
 while(walk.nextNode()){
  const node=walk.currentNode,el=node.parentElement;
  if(!el||/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION)$/.test(el.tagName))continue;
  const text=clean(node.nodeValue);if(!text||!shown(el))continue;
  const range=document.createRange();range.selectNodeContents(node);const b=range.getBoundingClientRect();
  for(const part of text.split(/(TIPO CORSA\s*\d+)/i).map(clean))if(part)words.push({text:part,el:el,left:b.left,right:b.right,top:b.top,bottom:b.bottom,n:words.length});
 }
 const type=w=>/^TIPO CORSA\s*(\d+)$/i.exec(w.text),label=w=>/^turno\s*:\s*(.*)$/i.exec(w.text);
 // "Turno: P032", the code in the same piece of text or in the next one.
 const codes=[];
 for(const w of words){
  const m=label(w);if(!m)continue;
  let v=m[1];if(!v){const next=words[w.n+1];v=next&&!/:/.test(next.text)&&!type(next)?next.text:''}
  v=clean(v.split(/vettur[ae]\s*:/i)[0]);codes.push({n:w.n,list:v.split(/[;,]/).map(clean).filter(Boolean)});
 }
 if(!codes.length){
  const login=Array.from(document.querySelectorAll('input[type=password]')).some(shown);
  // "stay": pages of the account (forgotten password): the driver is left there.
  return JSON.stringify({login:login,ready:false,stay:/\/account\//i.test(location.pathname)});
 }
 // Another day chosen on the page while signing in: not the shift of today.
 const active=e=>{for(let k=0;e&&k<3;k++,e=e.parentElement)if(/(^|[\s-])(active|selected)(\s|$)/i.test(e.className||'')||e.getAttribute('aria-selected')==='true')return true;return false};
 if(words.some(w=>/^(dopo\s*)?domani$/i.test(w.text)&&active(w.el)))return JSON.stringify({login:false,ready:false,stay:true});
 const types=words.filter(type),trips=[];
 for(const t of types){
  // The box of the trip: the largest one with only this «TIPO CORSA» and no "Turno:" of the list.
  let box=t.el;
  while(!/^(LI|TR|BODY)$/.test(box.tagName)&&box.parentElement){
   const up=box.parentElement;
   if(types.some(o=>o!==t&&up.contains(o.el))||words.some(w=>label(w)&&up.contains(w.el)))break;
   box=up;
  }
  const mine=words.filter(w=>box.contains(w.el)),times=mine.filter(w=>/^\d{1,2}:\d{2}$/.test(w.text));
  if(times.length<2)continue;
  // The bus is the number next to «TIPO CORSA» on its left, the "turno vettura" on its right.
  const mid=(t.top+t.bottom)/2,number=w=>/^[A-Z]{0,2}\d{2,6}$/i.test(w.text),row=w=>w.top<=mid&&w.bottom>=mid;
  const placed=t.right>t.left,near=mine.filter(w=>number(w)&&(!placed||row(w)));
  const before=near.filter(w=>placed&&w.right>w.left&&w.left!==t.left?w.left<t.left:w.n<t.n).sort((a,b)=>placed&&a.left!==b.left?b.left-a.left:b.n-a.n)[0];
  const after=near.filter(w=>placed&&w.right>w.left&&w.left!==t.left?w.left>t.left:w.n>t.n).sort((a,b)=>placed&&a.left!==b.left?a.left-b.left:a.n-b.n)[0];
  const rest=mine.filter(w=>w!==t&&w!==before&&w!==after&&!times.includes(w));
  const line=rest.find(w=>/^[A-Z]{0,4}\d{0,3}[A-Z]{0,3}$/.test(w.text)&&w.text.length<=7);
  const desc=rest.find(w=>w!==line&&w.n<times[0].n);
  const owner=codes.filter(c=>c.n<t.n&&c.list.length).pop();
  trips.push({shift:owner&&owner.list.length===1?owner.list[0].slice(0,24):'',dep:times[0].text.padStart(5,'0'),arr:times[1].text.padStart(5,'0'),
   desc:desc&&desc.text!=='-'?desc.text.slice(0,120):'',line:line?line.text:'',bus:before?before.text:'',type:type(t)[1]});
 }
 // Day off: whatever the code, the page gives only 12:00 - 12:00 (often without «TIPO CORSA»).
 const hours=words.filter(w=>/^\d{1,2}:\d{2}$/.test(w.text)),off=hours.length>1&&hours.every(w=>w.text==='12:00');
 if(off)trips.length=0;
 // The list can arrive after the page: read when it has stopped growing.
 const seen=window.__lineaPilotSeen||{n:-1,same:0};
 seen.same=seen.n===hours.length?seen.same+1:0;seen.n=hours.length;window.__lineaPilotSeen=seen;
 if(seen.same<(trips.length||off?1:8))return JSON.stringify({login:false,ready:false,stay:true});
 const now=new Date(),two=n=>String(n).padStart(2,'0');
 return JSON.stringify({login:false,ready:true,rest:off,date:now.getFullYear()+'-'+two(now.getMonth()+1)+'-'+two(now.getDate()),
  shifts:Array.from(new Set(codes.flatMap(c=>c.list))).slice(0,6).map(c=>({code:c.slice(0,24)})),trips:trips});
}

/** What the page says, checked: null when it is not the page of a day. */
function read(raw){
 let d=raw;if(typeof d==='string'){try{d=JSON.parse(d)}catch{return null}}
 if(!d||typeof d!=='object')return null;
 if(d.login)return {login:true};
 if(d.none)return {none:true};
 if(!d.ready||!/^\d{4}-\d\d-\d\d$/.test(d.date||''))return null;
 const text=(v,n)=>typeof v==='string'?v.slice(0,n):'';
 return {date:d.date,rest:d.rest===true,
  shifts:(Array.isArray(d.shifts)?d.shifts:[]).slice(0,6).map(s=>({code:text(s?.code,24)})).filter(s=>s.code),
  trips:(Array.isArray(d.trips)?d.trips:[]).slice(0,80).map(t=>({shift:text(t?.shift,24),dep:text(t?.dep,5),arr:text(t?.arr,5),desc:text(t?.desc,120),line:text(t?.line,12),bus:text(t?.bus,12),type:text(t?.type,6)}))};
}
/** Trips on one side only: the Bacheca has the last word when a shift was changed. */
function compare(shift,trips){
 // Line trips only: the transfers from and to the depot may be written in another way (type 13).
 const key=l=>l.dep+'-'+l.arr,mine=(shift?.legs||[]).filter(l=>l.kind==='service');
 const theirs=trips.filter(t=>t.line&&t.desc&&t.type!=='13'&&!/deposito/i.test(t.desc));
 if(!theirs.length)return {missing:[],extra:[]};
 const a=new Set(mine.map(key)),b=new Set(theirs.map(key));
 return {missing:theirs.filter(t=>!a.has(key(t))),extra:mine.filter(l=>!b.has(key(l)))};
}
/** Trips whose bus is not the one read before (same day and shift): [{dep,arr,from,to}]. */
function busChanges(before,now){
 const old=new Map((before||[]).map(t=>[t.dep+'-'+t.arr,t.bus]));
 return (now||[]).filter(t=>t.bus&&old.get(t.dep+'-'+t.arr)&&old.get(t.dep+'-'+t.arr)!==t.bus).map(t=>({dep:t.dep,arr:t.arr,from:old.get(t.dep+'-'+t.arr),to:t.bus}));
}
/** Shift of the app for a code: on weekdays, of the calendar whose trips are those of the page. */
function match(Turni,turni,date,code,trips,nonSchool){
 const [y,mo,d]=date.split('-').map(Number),day=Turni.dayFor(new Date(y,mo-1,d)),keys=[];
 for(const ns of day==='weekday'?[nonSchool,!nonSchool]:[nonSchool]){
  const k=Turni.dayKey(turni,day,code,ns,date);if(!keys.some(x=>x.key===k))keys.push({key:k,nonSchool:ns});
 }
 let best=null;
 for(const k of keys){
  const shift=Turni.find(turni,k.key,code);if(!shift)continue;
  const diff=compare(shift,trips),n=diff.missing.length+diff.extra.length;
  if(!best||n<best.n)best={...k,shift,diff,n};
 }
 return best;
}
const api={extract,read,compare,match,busChanges,URL_OGGI};
if(typeof module!=='undefined'&&module.exports){module.exports=api;return}
root.Bacheca=api;
if(typeof nativeMode==='undefined'||!nativeMode)return; // a web page cannot read another site

const store={get(){try{return JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch{return {}}},set(v){try{localStorage.setItem(KEY,JSON.stringify(v))}catch{}}};
// state: '' | 'checking' | 'login' | 'error' | 'ok' ; info: what the page said today
let state='',info=null,note='',asked=0,readAt=0,timer=null,offer=null,waiting=false,chosen='',quiet=false,missed=false;
const EVERY=CONFIG.every.bacheca*60e3; // the buses can change during the day
const linked=()=>!!store.get().linked;
const script='('+extract.toString()+')()';
const post=act=>nativePost({type:'bacheca',act,url:URL_OGGI,script});
// The regular readings touch only this card: a field being written on Oggi keeps its keyboard.
const redraw=all=>{renderRow();const here=card?.isConnected;if(here)fill();if(all||!here)globalThis.LineaUI?.refresh()};
// A shift that goes on after midnight stays until it ends ("Termina turno" or its last trip),
// whatever the Bacheca says for the new day: on the screen, started, or only remembered (app
// just opened or updated, its list not drawn yet).
const nightShift=()=>{
 const t=todayISO();
 if(shiftShown&&shiftShown.date<t&&shiftIsNow(shiftShown)&&!ended(shiftShown))return shiftShown.code;
 const run=savedShiftRun();if(run&&run.date<t)return run.code;
 const s=remembered();return s?.code&&s.date<t&&!s.ended&&shiftDayOpen(s.date,s.end||0)?s.code:null;
};
const remembered=()=>{try{return JSON.parse(localStorage.getItem('lineapilot-ui-shift')||'null')}catch{return null}};
const ended=s=>{const m=remembered();return !!m&&m.ended&&m.code===s.code&&m.date===s.date};
const driving=()=>!!(navigationFullscreen||nativeActive); // never while the guide is running
const started=()=>!!(shiftRun||savedShiftRun());

/** force: the driver asked; wait: how old the last reading must be. */
function check(force,wait=EVERY){
 if(!linked()||driving()||state==='checking')return;
 // The night shift is over: the one already read for today, without asking the page again.
 if(waiting&&!force&&info?.date===todayISO()&&!nightShift()&&!started()){waiting=false;choose().catch(e=>console.warn('bacheca',e));return}
 if(!force&&asked&&Date.now()-asked<wait&&todayISO(new Date(asked))===todayISO())return; // a new day: at once
 if(!force&&state==='login')return; // the driver has to sign in: said on Oggi
 quiet=!force&&state==='ok'&&info?.date===todayISO();
 asked=Date.now();state='checking';if(!quiet)redraw();post('check');
 clearTimeout(timer);timer=setTimeout(()=>{if(state==='checking')failed()},45000);
}
// A regular reading that fails leaves what was read before, with its time.
function failed(){missed=true;state=quiet||readAt&&info?.date===todayISO()?'ok':'error';redraw(true);sheetAgain()}
function connect(){quiet=false;state='checking';redraw(!!warning());post('login')}
function disconnect(){
 clearTimeout(timer);post('logout');store.set({});state='';info=null;note='';offer=null;waiting=false;asked=0;readAt=0;chosen='';missed=false;redraw(true);toast('Bacheca scollegata: accesso cancellato da questo telefono');
}
/** Shifts of the page that are in the app; the first one is chosen when nothing else is. */
async function use(code){
 const data=await loadTurni();if(!data||!info)return;
 await variazioniReady;
 const m=match(Turni,data,info.date,code,info.trips.filter(t=>!t.shift||Turni.code(t.shift)===Turni.code(code)),shiftNonSchool());
 setShiftDate(info.date);syncShiftSchool();
 if(m&&(m.key==='weekday'||m.key==='weekdayns')&&$('shiftSchool'))$('shiftSchool').value=m.nonSchool?'nonschool':'school';
 $('shiftSearch').value=code;offer=null;waiting=false;
 await searchShift();
 chosen=info.date+' '+Turni.code(code);
 note=!m||!shiftShown?'Il turno '+code+' non è tra quelli dell’app: segui la Bacheca':differences(m.diff);
 redraw(true);
}
const differences=n=>!n||!info.trips.length||!n.missing.length&&!n.extra.length?'':'Attenzione: nella Bacheca le corse sono diverse. '+[n.missing.length?'Solo nella Bacheca: '+n.missing.map(t=>t.dep+' '+t.desc).join(', '):'',n.extra.length?'Solo nell’app: '+n.extra.map(l=>l.dep+' '+l.desc).join(', '):''].filter(Boolean).join('. ')+'.';

/* Buses: kept for today and yesterday, so a shift that goes on after midnight keeps its own. */
const daysKept=()=>store.get().buses||{};
function keepBuses(r){
 const v=store.get(),days=v.buses||{},code=[...new Set(r.shifts.map(s=>Turni.code(s.code)))].join(';'),old=days[r.date];
 const changes=old&&old.code===code?busChanges(old.trips,r.trips):[];
 const trips=r.trips.filter(t=>t.bus).map(t=>({shift:t.shift,dep:t.dep,arr:t.arr,bus:t.bus}));
 if(trips.length||!old||old.code!==code)days[r.date]={code,trips};
 for(const d of Object.keys(days).sort().slice(0,-2))delete days[d];
 v.buses=days;
 // Only trips still to finish; a second change before "Ho visto" keeps the first bus.
 const now=dayClock(r.date),open=t=>{const [h,m]=t.arr.split(':').map(Number),[x]=t.dep.split(':').map(Number);return h*60+m+(h<x?1440:0)>now};
 const alert=v.alert?.date===r.date&&v.alert.code===code?v.alert.list:[];
 const list=[...alert.filter(a=>!changes.some(c=>c.dep===a.dep)),...changes.map(c=>({...c,from:alert.find(a=>a.dep===c.dep)?.from||c.from}))].filter(c=>c.from!==c.to&&open(c));
 v.alert=list.length?{date:r.date,code,list:list.sort((a,b)=>a.dep<b.dep?-1:1)}:null;
 store.set(v);
 return changes.filter(open);
}
/** Bus to drive on a trip of the shift, as last read; '' when not known. */
api.bus=(shift,leg)=>{
 if(!linked()||!shift||!leg)return '';
 const day=daysKept()[shift.date],code=Turni.code(shift.code);
 if(!day||!day.code.split(';').includes(code))return '';
 return day.trips.find(t=>t.dep===leg.dep&&t.arr===leg.arr&&(!t.shift||Turni.code(t.shift)===code))?.bus||'';
};
/** "Vettura cambiata: 46020 al posto di 46015 dalla corsa delle 16:25", until "Ho visto". */
function changeText(list){
 const out=[];
 for(const c of list){const last=out.at(-1);if(last&&last.from===c.from&&last.to===c.to)continue;out.push(c)}
 return 'Vettura cambiata: '+out.map(c=>c.to+' al posto di '+c.from+' dalle '+c.dep).join(', ');
}
api.alert=()=>{
 const a=linked()?store.get().alert:null;if(!a||a.date!==todayISO()&&!(a.date===yesterdayISO()&&nightShift()))return null;
 const box=el('div','shift-vehicle bacheca-alert');box.setAttribute('role','status');
 const b=el('button','','Ho visto');b.type='button';b.addEventListener('click',()=>{const v=store.get();v.alert=null;store.set(v);box.remove();redraw(true)});
 box.append(el('strong','',changeText(a.list)),b);return box;
};
async function received(data){
 clearTimeout(timer);
 if(!linked()&&!data?.page&&state!=='checking')return; // late answer after "Scollega"
 if(data?.closed){if(linked())signedOut();else{state='';redraw()}return}
 const r=data?.error?null:read(data?.page);
 if(!r){failed();return}
 if(r.login){if(linked())signedOut();else{state='login';redraw()}return}
 const warned=!!warning();
 store.set({...store.get(),linked:true,out:false,read:Date.now()});state='ok';asked=Date.now();missed=false;
 if(warned){redraw(true);sheetAgain()} // the notice goes away at once
 if(r.none){if(quiet){redraw();return}info=null;readAt=0;note='Nella Bacheca non c’è un turno leggibile per oggi';offer=null;waiting=false;redraw();return}
 // Around midnight the page can still show the day before under "Oggi": read again later.
 const same=daysKept()[yesterdayISO()],late=shiftClockNow()<30&&r.date===todayISO()&&same&&r.trips.length&&!daysKept()[r.date];
 if(late&&same.code===[...new Set(r.shifts.map(s=>Turni.code(s.code)))].join(';')&&same.trips.length===r.trips.filter(t=>t.bus).length&&same.trips.every(t=>r.trips.some(x=>x.dep===t.dep&&x.arr===t.arr))){note='La Bacheca mostra ancora il servizio di ieri: la ricontrollo tra poco';redraw();return}
 if(r.rest&&shiftClockNow()<30&&store.get().rest?.date===yesterdayISO()){note='La Bacheca mostra ancora il servizio di ieri: la ricontrollo tra poco';redraw();return}
 info=r;readAt=asked;note='';offer=null;waiting=false;
 store.set({...store.get(),rest:r.rest?{date:r.date,code:r.shifts.map(s=>s.code).join(', '),at:readAt}:null});
 const before=busKey(),changes=keepBuses(r),fresh=before!==busKey();
 if(changes.length){toast(changeText(changes));try{navigator.vibrate?.([300,150,300])}catch{}}
 await choose();
 // The new bus where the driver is looking: list of the trips, terminus, pause.
 if(fresh&&shiftShown)renderShift();
 if(fresh&&(shiftSheetState==='arrived'||shiftSheetState==='pause')&&shiftRun&&!shiftRun.sim)openShiftSheet(shiftSheetState);
 redraw(fresh||!quiet);
}
async function choose(){
 const r=info,turni=await loadTurni();if(!turni||!r||r!==info)return;
 const codes=[...new Set(r.shifts.map(s=>s.code))].filter(c=>/\d/.test(c));
 if(r.date!==todayISO()){redraw();return} // midnight passed while reading: asked again
 if(r.rest){waiting=!!(nightShift()||started());note=waiting?'Oggi la Bacheca indica riposo':'';redraw(true);return}
 if(!codes.length){note=r.shifts.length?'Oggi la Bacheca indica: '+r.shifts.map(s=>s.code).join(', '):'Nessun turno per oggi nella Bacheca';redraw();return}
 const same=c=>shiftShown&&shiftShown.date===r.date&&Turni.code(shiftShown.code)===Turni.code(c);
 const night=r.date===todayISO()?nightShift():null;
 if(night){waiting=true;note='Il turno '+night+' è ancora in corso: '+codes.join(', ')+' di oggi verrà scelto quando finisce';redraw();return}
 // Never over a shift already started or one chosen by hand.
 if(started()){
  const run=shiftRun||savedShiftRun();waiting=true;
  if(!run.sim&&run.date===r.date&&!codes.some(c=>Turni.code(c)===Turni.code(run.code)))note='Attenzione: la Bacheca ora indica il turno '+codes.join(', ')+', quello avviato è '+run.code;
  redraw();return;
 }
 // Regular reading: the shift was already chosen, the driver may be looking at another day.
 const known=codes.find(c=>chosen===r.date+' '+Turni.code(c));
 if(quiet&&known){
  if(same(known))note=differences(compare(shiftShown,r.trips.filter(t=>!t.shift||Turni.code(t.shift)===Turni.code(known))));
  redraw();return;
 }
 if(codes.length>1&&!codes.some(same)||shiftShown&&!codes.some(same)&&shiftShown.date===r.date&&!ended(shiftShown)){offer=codes;redraw();return}
 await use(codes.find(same)||codes[0]);
}
const time=()=>{const d=new Date(readAt);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
function text(){
 if(state==='checking'&&!quiet)return 'Controllo il turno di oggi…';
 if(state==='login'||store.get().out)return 'Accesso scaduto: tocca per accedere di nuovo';
 if(state==='error')return 'Bacheca non raggiungibile: tocca per riprovare';
 if(!linked())return 'Collega la Bacheca per avere il turno del giorno già scelto';
 if(state!=='ok'&&!(state==='checking'&&quiet)||!info)return 'Collegata: tocca per leggere il turno di oggi';
 const bus=[...new Set(info.trips.map(t=>t.bus).filter(Boolean))].join(', ');
 return 'Letta alle '+time()+(info.rest?' · riposo':'')+(info?.shifts.length?' · '+info.shifts.map(s=>s.code).join(', '):'')+(bus?' · '+(bus.includes(',')?'vetture ':'vettura ')+bus:'');
}
const act=()=>state==='login'||store.get().out||!linked()?connect():check(true);
// The site signs the driver out after a while. Remembered, so that it is said as soon as the
// app is opened, before asking the page again, and until a reading succeeds.
function signedOut(){
 const v=store.get(),first=!v.out;v.out=true;store.set(v);state='login';redraw(true);
 if(first){toast('Bacheca scollegata: accedi di nuovo per avere la vettura aggiornata');sheetAgain()}
}
const sheetAgain=()=>{if((shiftSheetState==='arrived'||shiftSheetState==='pause')&&shiftRun&&!shiftRun.sim&&!$('shiftSheet').hidden)openShiftSheet(shiftSheetState)};
/** What the driver must know before trusting the bus: {title,text,button} or null. */
function warning(){
 if(!linked())return null;
 const v=store.get(),out=!!v.out,old=Date.now()-(v.read||0);
 if(!out&&!(missed&&old>30*60e3))return null; // one reading missed is not worth a notice
 const d=new Date(v.read||0),at=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
 return {out,title:out?'Bacheca scollegata':'Bacheca non raggiungibile',button:out?'Accedi':'Riprova',
  text:v.read&&todayISO(d)===todayISO()?'La vettura è quella letta alle '+at+': potrebbe essere cambiata':'Turno e vettura di oggi non sono ancora stati controllati'};
}
api.warning=()=>{
 const w=warning();if(!w)return null;
 const box=el('div','bacheca-warning'+(w.out?' out':''));box.setAttribute('role','status');
 const t=el('span');t.append(el('strong','',w.title),el('small','',w.text));
 const b=el('button','',state==='checking'?'Attendi…':w.button);b.type='button';b.disabled=state==='checking';
 b.addEventListener('click',()=>w.out?connect():check(true));box.append(t,b);return box;
};
/** Above the shift on Oggi: seen without scrolling. */
api.top=home=>{
 const w=api.warning();if(w)home.append(w);
 // Day off, kept for the whole day; not while the shift of the night before is still going on.
 const off=linked()?store.get().rest:null;if(!off||off.date!==todayISO()||nightShift()||started())return;
 const d=new Date(off.at),at=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
 const box=el('div','ui-card bacheca-rest');box.setAttribute('role','status');
 box.append(el('strong','','Oggi sei di riposo'),el('small','',(off.code?'Turno '+off.code+' · ':'')+'letto dalla Bacheca alle '+at));
 if(shiftShown?.date===off.date)box.append(el('small','','Qui sotto c’è ancora il turno '+shiftShown.code+', scelto prima'));
 home.append(box);
};
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x)e.textContent=x;return e};
function row(){
 const b=el('button','ui-row');b.type='button';const t=el('span','ui-row-text');
 t.append(el('strong','','Turno dalla Bacheca'),el('small','',text()));b.append(t,el('span','ui-chevron','›'));b.addEventListener('click',act);return b;
}
/** Oggi: one row under the shift; the offer to change shift and the differences, when there are. */
let card=null;
const busKey=()=>JSON.stringify(daysKept());
function fill(){
 card.replaceChildren(row());
 const a=api.alert();if(a)card.append(a);
 if(offer)for(const c of offer){const b=el('button','ui-primary small','Usa il turno '+c);b.type='button';b.addEventListener('click',()=>use(c));card.append(b)}
 if(note)card.append(el('p','ui-hint',note));
}
api.home=home=>{
 if(!linked()&&typeof shiftShown!=='undefined'&&shiftShown){card=null;return}
 card=el('div','ui-card ui-list ui-bacheca');fill();
 home.append(card);
};
let place=null;
function renderRow(){
 if(!place)return;place.replaceChildren(row());
 if(linked()){const b=el('button','ui-row');b.type='button';const t=el('span','ui-row-text');t.append(el('strong','','Scollega la Bacheca'),el('small','','Cancella l’accesso da questo telefono'));b.append(t);b.addEventListener('click',disconnect);place.append(b)}
 place.append(el('p','ui-hint','Accedi tu sulla pagina della Bacheca. LineaPilot non legge e non salva nome utente e password: resta solo l’accesso della pagina, su questo telefono.'));
}
api.altro=card=>{place=card;renderRow()};
api.native=data=>received(data).catch(e=>{console.warn('bacheca',e);failed()});api.check=check;api.connect=connect;api.disconnect=disconnect;
Object.defineProperty(api,'state',{get:()=>({state,note,offer,linked:linked(),info,readAt})});
// Every time the app is opened again, every 10 minutes while it is open and, between two
// trips, as soon as the guide is closed: never while driving.
document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(()=>check(false,60e3),1200)});
let wasDriving=false;
setInterval(()=>{
 const now=driving(),stopped=wasDriving&&!now;wasDriving=now;
 if(now&&state==='checking'){clearTimeout(timer);state=info?'ok':'';}
 if(!document.hidden)check(false,stopped?60e3:EVERY);
},5000);
// After the shift remembered for today has been put back.
Promise.resolve(academyReady).then(()=>setTimeout(()=>check(),800));
})(typeof globalThis!=='undefined'?globalThis:this);
