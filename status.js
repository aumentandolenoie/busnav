/* LineaPilot · stato dell'app deciso dal gestore: attiva, in chiusura, chiusa, versione minima.

   app-status.json (branch main) is read at every opening; it is written by
   scripts/app_status.py (workflow "Stato dell'app"). The last answer is kept on the device:
   - an app closed stays closed without network, and opens again when the file says so;
   - without any answer nothing is blocked; after 30 days without one the app asks to connect.
   Nothing ever appears over a trip or a shift under way: it waits for its end. */
(function(root){
 'use strict';
 const DAY=864e5,OFFLINE_DAYS=30,OFFLINE_NOTICE_DAYS=25,STATES=['active','closing','closed'];
 const SOURCES=['https://raw.githubusercontent.com/aumentandolenoie/busnav/main/app-status.json','https://busnav-jet.vercel.app/app-status.json'];
 const isDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'');
 const dayOf=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
 const italian=d=>d.split('-').reverse().join('/');
 /** A file that cannot be read with certainty changes nothing. */
 function valid(s){
  return s?.version===1&&Number.isFinite(Date.parse(s.updatedAt))&&!!s.channels&&typeof s.channels==='object'&&
   Object.values(s.channels).every(c=>STATES.includes(c?.state)&&(c.state!=='closing'||isDate(c.closesOn))&&
    (!c.minimum||isDate(c.minimum.from)&&Number.isFinite(Date.parse(c.minimum.builtAfter))));
 }
 /** What to show now: {kind:'ok'} | {kind:'notice'|'block', why, title, text, date?}. */
 function evaluate(status,{channel,builtAt=null,now=Date.now(),lastOk=now}){
  const c=status?.channels?.[channel],today=dayOf(now),note=c?.message||'';
  if(c&&(c.state==='closed'||c.state==='closing'&&today>=c.closesOn))
   return {kind:'block',why:'closed',title:'LineaPilot non è più disponibile',text:note||'Il servizio è stato chiuso. Grazie per averlo usato.'};
  const min=c?.minimum,old=min&&builtAt&&Date.parse(builtAt)<Date.parse(min.builtAfter);
  if(old&&today>=min.from)
   return {kind:'block',why:'update',title:'Aggiorna LineaPilot',text:min.message||'Questa versione non è più utilizzabile. Installa l’ultima versione per continuare.'};
  const quiet=now-lastOk;
  if(quiet>OFFLINE_DAYS*DAY)
   return {kind:'block',why:'offline',title:'Collegati a internet',text:'L’app non riesce a verificare il suo stato da più di '+OFFLINE_DAYS+' giorni. Collegati a internet e tocca Riprova.'};
  if(c?.state==='closing')
   return {kind:'notice',why:'closed',date:c.closesOn,title:'LineaPilot chiuderà il '+italian(c.closesOn),text:note||'Da quel giorno l’app non sarà più utilizzabile.'};
  if(old)
   return {kind:'notice',why:'update',date:min.from,title:'Aggiorna entro il '+italian(min.from),text:min.message||'Da quel giorno questa versione non funzionerà più.'};
  if(quiet>OFFLINE_NOTICE_DAYS*DAY)
   return {kind:'notice',why:'offline',date:today,title:'Collegati a internet',text:'Entro '+Math.max(1,Math.ceil(OFFLINE_DAYS-quiet/DAY))+' giorni l’app deve verificare il suo stato.'};
  return {kind:'ok'};
 }

 // ---- device and page
 const KEY='lineapilot-app-status',PAUSE_MS=6*3600e3;
 // "Più tardi": hidden for this opening, or 6 hours for an app left open; back at the next start.
 let later={key:'',until:0};
 let saved=null,options=null,shown='',checking=null,lastTry=0;
 const keep=()=>{try{localStorage.setItem(KEY,JSON.stringify(saved))}catch{}};
 function load(){
  try{saved=JSON.parse(localStorage.getItem(KEY)||'null')}catch{}
  const now=Date.now();
  if(!Number.isFinite(saved?.at))saved={at:now,status:null};   // first opening: the 30 days start here
  if(saved.at>now)saved.at=now;                                // the phone's clock was moved back
  if(saved.status&&!valid(saved.status))saved.status=null;
  keep();
 }
 async function read(url){
  const c=typeof AbortController==='function'?new AbortController():null,timer=setTimeout(()=>c?.abort(),12000);
  try{
   const r=await fetch(url+'?t='+Date.now(),{cache:'no-store',...(c?{signal:c.signal}:{})});if(!r.ok)throw Error('HTTP '+r.status);
   const s=await r.json();if(!valid(s))throw Error('stato non valido');return s;
  }finally{clearTimeout(timer)}
 }
 /** Reads the state online; resolves true when an answer arrived. */
 function check(){
  if(checking)return checking;
  lastTry=Date.now();const before=warns();
  return checking=(async()=>{
   for(const url of SOURCES)try{
    const s=await read(url);
    // The second source can be a few minutes behind: never back to an earlier state.
    if(!saved.status||Date.parse(s.updatedAt)>=Date.parse(saved.status.updatedAt))saved.status=s;
    saved.at=Date.now();keep();return true;
   }catch(e){console.info('Stato dell’app',e.message)}
   return false;
  })().finally(()=>{checking=null;apply();if(before!==warns())root.LineaUI?.refresh?.()});
 }
 // The Beta reads the shift from the Bacheca: there the notice is off unless the file asks for it.
 const warns=()=>saved?.status?.channels?.[options?.channel]?.shiftsWarning??!/-beta$/.test(options?.channel||'');
 const current=()=>evaluate(saved?.status,{channel:options.channel,builtAt:options.builtAt,lastOk:saved?.at});
 const Status={evaluate,valid,check,blocked:false,
  text(){const v=current(),d=new Date(saved.at);return (v.kind==='ok'?'Attiva':v.title)+(saved.status?' · controllata il '+d.toLocaleDateString('it-IT'):'')},
  /** The shifts of the app are not those assigned: fixed notice on top of Oggi, which the driver
   *  cannot close. Shown also without network, until app-status.json says "shiftsWarning": false
   *  (workflow "Stato dell'app", togli-avviso-turni): no new build needed to take it away. */
  shiftsWarning(){
   if(!warns())return null;
   const n=el('div','shifts-warning');n.setAttribute('role','note');
   n.append(el('strong','','I turni nell’app non corrispondono a quelli assegnati'),el('p','','Avvia solo corse singole e attieniti a quello che viene comunicato nella Bacheca.'));
   return n;
  },
  /** Called before a trip starts: a blocked app says why instead. */
  allows(){apply();return !Status.blocked},
  async start(o){
   options={builtAt:null,...o};load();apply();
   options.builtAt=await Promise.resolve(o.builtAt).catch(()=>null);apply();
   check();
   setInterval(()=>{apply();if(!document.hidden&&Date.now()-lastTry>3600e3)check()},15000);
   document.addEventListener('visibilitychange',()=>{if(document.hidden)return;apply();if(Date.now()-lastTry>10*60e3)check()});
   addEventListener('online',()=>check());
  }};
 function button(label,cls,fn){const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.addEventListener('click',fn);return b}
 function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e}
 function gate(v){
  const box=el('div','app-gate');box.id='appGate';box.setAttribute('role','alertdialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-labelledby','appGateTitle');
  const card=el('div','app-gate-card'),title=el('h1','',v.title),info=el('p','app-gate-info');title.id='appGateTitle';info.setAttribute('role','status');
  card.append(title,el('p','',v.text));
  if(v.why==='update')card.append(button('Scarica aggiornamento','app-gate-main',()=>options.update()));
  card.append(button('Riprova',v.why==='update'?'app-gate-second':'app-gate-main',async()=>{info.textContent='Controllo…';const ok=await check();info.textContent=ok?'':'Nessuna connessione: riprova più tardi.'}),info);
  box.append(card);return box;
 }
 function apply(){
  if(!options||!saved)return;
  const v=options.busy()?{kind:'ok',waiting:true}:current();
  // Under way: what is on the screen stays, a new block waits.
  if(v.waiting&&!Status.blocked){document.getElementById('appNotice')?.remove();shown='';return}
  if(v.waiting)return;
  const hidden=v.kind==='notice'&&later.key===v.why+v.date&&Date.now()<later.until,key=JSON.stringify([v,hidden]);
  if(key===shown)return;shown=key;
  document.getElementById('appGate')?.remove();document.getElementById('appNotice')?.remove();
  const was=Status.blocked;Status.blocked=v.kind==='block';
  for(const e of document.body.children)if(e.tagName!=='SCRIPT')e.inert=Status.blocked;
  if(Status.blocked){document.body.append(gate(v));document.querySelector('#appGate button').focus()}
  else if(v.kind==='notice'&&!hidden){
   const n=el('div','app-update-banner app-notice');n.id='appNotice';n.dataset.why=v.why;n.setAttribute('role','status');
   const t=el('div'),row=el('div','button-row');t.append(el('strong','',v.title),el('p','',v.text));
   if(v.why==='update')row.append(button('Scarica aggiornamento','app-notice-main',()=>options.update()));
   row.append(button(v.why==='update'?'Più tardi':'Ho capito','',()=>{later={key:v.why+v.date,until:Date.now()+PAUSE_MS};shown='';n.remove();apply()}));
   n.append(t,row);document.getElementById('appUpdateBanner')?.after(n);
  }
  if(was!==Status.blocked)options.changed?.(Status.blocked);
 }
 if(typeof module!=='undefined'&&module.exports)module.exports=Status;
 root.LineaStatus=Status;
})(typeof globalThis!=='undefined'?globalThis:this);
