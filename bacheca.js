/* LineaPilot · turno del giorno dalla Bacheca aziendale (solo app iPhone e Android).
 * The driver signs in on the real page of the Bacheca, in a window opened by the native app:
 * LineaPilot never reads nor stores name and password. What stays on the phone is the page's
 * own access (cookie), as in a browser; "Scollega" deletes it, and so does removing the app.
 * Nothing is sent anywhere: only date, shift code, bus and trip times are read from the page,
 * never the name of the employee. */
(function(root){
'use strict';
const URL_OGGI='https://bachecabiv.fsbusitalia.com/Servizio/GetDatiOggi';
const KEY='lineapilot-bacheca';

/** Runs inside the page of the Bacheca. Returns a JSON string: {login} | {ready,date,shifts,trips}. */
function extract(){
 const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
 const shown=e=>!!(e.offsetWidth||e.offsetHeight||e.getClientRects().length);
 const body=clean(document.body&&document.body.innerText||document.body&&document.body.textContent);
 const title=/Servizio Previsto per.{0,160}?il (\d{2})\/(\d{2})\/(\d{4})/i.exec(body);
 if(!title){
  const login=Array.from(document.querySelectorAll('input[type=password]')).some(shown);
  // "stay": pages of the account (forgotten password): the driver is left there.
  return JSON.stringify({login:login,ready:false,stay:/\/account\//i.test(location.pathname)});
 }
 const out={login:false,ready:true,date:title[3]+'-'+title[2]+'-'+title[1],shifts:[],trips:[]};
 for(const t of Array.from(document.querySelectorAll('table'))){
  if(t.querySelector('table'))continue; // a table used only for the layout
  const rows=Array.from(t.rows).map(r=>Array.from(r.cells).map(c=>clean(c.innerText||c.textContent)));
  const at=rows.findIndex(r=>r.some(c=>/^turno$/i.test(c)));if(at<0)continue;
  const head=rows[at].map(c=>c.toLowerCase().replace(/[^a-z]/g,'')),col=n=>head.indexOf(n);
  const dep=col('orapart'),arr=col('oraarr');
  for(const r of rows.slice(at+1)){
   if(r.length!==head.length)continue;
   const get=n=>col(n)<0?'':r[col(n)].slice(0,120);
   if(dep>=0&&arr>=0){
    if(/^\d{1,2}:\d{2}$/.test(r[dep]))out.trips.push({shift:get('turno'),dep:r[dep].padStart(5,'0'),arr:r[arr].padStart(5,'0'),desc:get('desccorsaturno'),line:get('codicelinea'),bus:get('vettura'),type:get('tipocorsa')});
   }else if(col('vetture')>=0&&get('turno'))out.shifts.push({code:get('turno').slice(0,24),bus:get('vetture').slice(0,40)});
  }
 }
 return JSON.stringify(out);
}

/** What the page says, checked: null when it is not the page of a day. */
function read(raw){
 let d=raw;if(typeof d==='string'){try{d=JSON.parse(d)}catch{return null}}
 if(!d||typeof d!=='object')return null;
 if(d.login)return {login:true};
 if(d.none)return {none:true};
 if(!d.ready||!/^\d{4}-\d\d-\d\d$/.test(d.date||''))return null;
 const text=(v,n)=>typeof v==='string'?v.slice(0,n):'';
 return {date:d.date,
  shifts:(Array.isArray(d.shifts)?d.shifts:[]).slice(0,6).map(s=>({code:text(s?.code,24),bus:text(s?.bus,40)})).filter(s=>s.code),
  trips:(Array.isArray(d.trips)?d.trips:[]).slice(0,80).map(t=>({shift:text(t?.shift,24),dep:text(t?.dep,5),arr:text(t?.arr,5),desc:text(t?.desc,120),line:text(t?.line,12),bus:text(t?.bus,12),type:text(t?.type,6)}))};
}
/** Trips on one side only: the Bacheca has the last word when a shift was changed. */
function compare(shift,trips){
 // Line trips only: the transfers from and to the depot may be written in another way.
 const key=l=>l.dep+'-'+l.arr,mine=(shift?.legs||[]).filter(l=>l.kind==='service');
 const theirs=trips.filter(t=>t.line&&!/deposito/i.test(t.desc));
 if(!theirs.length)return {missing:[],extra:[]};
 const a=new Set(mine.map(key)),b=new Set(theirs.map(key));
 return {missing:theirs.filter(t=>!a.has(key(t))),extra:mine.filter(l=>!b.has(key(l)))};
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
const api={extract,read,compare,match,URL_OGGI};
if(typeof module!=='undefined'&&module.exports){module.exports=api;return}
root.Bacheca=api;
if(typeof nativeMode==='undefined'||!nativeMode)return; // a web page cannot read another site

const store={get(){try{return JSON.parse(localStorage.getItem(KEY)||'{}')||{}}catch{return {}}},set(v){try{localStorage.setItem(KEY,JSON.stringify(v))}catch{}}};
// state: '' | 'checking' | 'login' | 'error' | 'ok' ; info: what the page said today
let state='',info=null,note='',asked=0,timer=null,offer=null,waiting=false;
const linked=()=>!!store.get().linked;
const script='('+extract.toString()+')()';
const post=act=>nativePost({type:'bacheca',act,url:URL_OGGI,script});
const redraw=()=>{renderRow();globalThis.LineaUI?.refresh()};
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
const driving=()=>!!(navigationFullscreen||nativeActive||shiftRun);

function check(force){
 if(!linked()||driving()||state==='checking')return;
 // The night shift is over: the one already read for today, without asking the page again.
 if(waiting&&!force&&info?.date===todayISO()&&!nightShift()&&!savedShiftRun()){waiting=false;choose().catch(e=>console.warn('bacheca',e));return}
 if(!force&&info?.date===todayISO()&&Date.now()-asked<3*3600e3)return;
 if(!force&&state!=='ok'&&Date.now()-asked<10*60e3&&asked)return;
 asked=Date.now();state='checking';redraw();post('check');
 clearTimeout(timer);timer=setTimeout(()=>{if(state==='checking'){state='error';redraw()}},45000);
}
function connect(){state='checking';redraw();post('login')}
function disconnect(){
 clearTimeout(timer);post('logout');store.set({});state='';info=null;note='';offer=null;waiting=false;asked=0;redraw();toast('Bacheca scollegata: accesso cancellato da questo telefono');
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
 const n=m?m.diff:null;
 note=!m||!shiftShown?'Il turno '+code+' non è tra quelli dell’app: segui la Bacheca'
  :n.missing.length||n.extra.length?'Attenzione: nella Bacheca le corse sono diverse. '+[n.missing.length?'Solo nella Bacheca: '+n.missing.map(t=>t.dep+' '+t.desc).join(', '):'',n.extra.length?'Solo nell’app: '+n.extra.map(l=>l.dep+' '+l.desc).join(', '):''].filter(Boolean).join('. ')+'.':'';
 redraw();
}
async function received(data){
 clearTimeout(timer);
 if(!linked()&&!data?.page&&state!=='checking')return; // late answer after "Scollega"
 if(data?.closed){state=linked()?'login':'';redraw();return}
 const r=data?.error?null:read(data?.page);
 if(!r){state='error';redraw();return}
 if(r.login){state='login';redraw();return}
 store.set({linked:true});state='ok';info=r;note='';offer=null;waiting=false;asked=Date.now();
 if(r.none){info=null;note='Nella Bacheca non c’è un turno leggibile per oggi';redraw();return}
 await choose();
}
async function choose(){
 const r=info,turni=await loadTurni();if(!turni||!r||r!==info)return;
 const codes=[...new Set(r.shifts.map(s=>s.code))].filter(c=>/\d/.test(c));
 if(r.date!==todayISO()){
  // Just after midnight the page can still show the evening's shift: good while it goes on.
  const m=codes[0]&&match(Turni,turni,r.date,codes[0],r.trips,shiftNonSchool());
  if(!m||!shiftDayOpen(r.date,Turni.endClock(m.shift))){note='La Bacheca mostra il servizio del '+r.date.split('-').reverse().join('/');redraw();return}
 }
 if(!codes.length){note=r.shifts.length?'Oggi la Bacheca indica: '+r.shifts.map(s=>s.code).join(', '):'Nessun turno per oggi nella Bacheca';redraw();return}
 const same=c=>shiftShown&&shiftShown.date===r.date&&Turni.code(shiftShown.code)===Turni.code(c);
 const night=r.date===todayISO()?nightShift():null;
 if(night){waiting=true;note='Il turno '+night+' è ancora in corso: '+codes.join(', ')+' di oggi verrà scelto quando finisce';redraw();return}
 // Never over a shift being driven or one chosen by hand.
 if(driving()||savedShiftRun()){waiting=true;redraw();return}
 if(codes.length>1&&!codes.some(same)||shiftShown&&!codes.some(same)&&shiftShown.date===r.date&&!ended(shiftShown)){offer=codes;redraw();return}
 await use(codes.find(same)||codes[0]);
}
const time=()=>{const d=new Date(asked);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')};
function text(){
 if(state==='checking')return 'Controllo il turno di oggi…';
 if(state==='login')return 'Accesso scaduto: tocca per accedere di nuovo';
 if(state==='error')return 'Bacheca non raggiungibile: tocca per riprovare';
 if(!linked())return 'Collega la Bacheca per avere il turno del giorno già scelto';
 if(state!=='ok')return 'Collegata';
 const bus=[...new Set((info?.shifts||[]).map(s=>s.bus).filter(Boolean))].join(', ');
 return 'Letta alle '+time()+(info?.shifts.length?' · '+info.shifts.map(s=>s.code).join(', '):'')+(bus?' · vettura prevista '+bus:'');
}
const act=()=>state==='login'||!linked()?connect():check(true);
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x)e.textContent=x;return e};
function row(){
 const b=el('button','ui-row');b.type='button';const t=el('span','ui-row-text');
 t.append(el('strong','','Turno dalla Bacheca'),el('small','',text()));b.append(t,el('span','ui-chevron','›'));b.addEventListener('click',act);return b;
}
/** Oggi: one row under the shift; the offer to change shift and the differences, when there are. */
api.home=home=>{
 if(!linked()&&typeof shiftShown!=='undefined'&&shiftShown)return;
 const card=el('div','ui-card ui-list ui-bacheca');card.append(row());
 if(offer)for(const c of offer){const b=el('button','ui-primary small','Usa il turno '+c);b.type='button';b.addEventListener('click',()=>use(c));card.append(b)}
 if(note)card.append(el('p','ui-hint',note));
 home.append(card);
};
let place=null;
function renderRow(){
 if(!place)return;place.replaceChildren(row());
 if(linked()){const b=el('button','ui-row');b.type='button';const t=el('span','ui-row-text');t.append(el('strong','','Scollega la Bacheca'),el('small','','Cancella l’accesso da questo telefono'));b.append(t);b.addEventListener('click',disconnect);place.append(b)}
 place.append(el('p','ui-hint','Accedi tu sulla pagina della Bacheca. LineaPilot non legge e non salva nome utente e password: resta solo l’accesso della pagina, su questo telefono.'));
}
api.altro=card=>{place=card;renderRow()};
api.native=data=>received(data).catch(e=>{console.warn('bacheca',e);state='error';redraw()});api.check=check;api.connect=connect;api.disconnect=disconnect;
Object.defineProperty(api,'state',{get:()=>({state,note,offer,linked:linked(),info})});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(check,1200)});
setInterval(()=>{if(waiting&&!document.hidden)check()},60000);
// After the shift remembered for today has been put back.
Promise.resolve(academyReady).then(()=>setTimeout(check,800));
})(typeof globalThis!=='undefined'?globalThis:this);
