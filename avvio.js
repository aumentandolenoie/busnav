/* LineaPilot · ultimo file della pagina: la schermata di guida come descritta in config.js e gli
   aggiornamenti della parte comune senza nuova installazione (CodeUpdate.swift / CodeUpdate.java).

   The installed app downloads and checks a new version by itself; here the page says that it has
   started (without this, after 25 s the app goes back to the version before) and chooses a moment
   when the change disturbs nobody: never with a trip or a shift under way, never while typing. */
(function(root){
 'use strict';
 const config=root.LineaConfig,screen=config.screen,$id=id=>document.getElementById(id);

 // ---- Drive screen: same description for the native screens and for the web one
 function css(){
  const c=screen.colors,valid=/^#[0-9a-f]{6}$/i,rules=[];
  const rule=(key,day,night,property='background')=>{const [d,n]=c[key]||[];if(valid.test(d)&&valid.test(n))rules.push(day+'{'+property+':'+d+'}',night.split(',').map(s=>'.drive-night '+s).join(',')+'{'+property+':'+n+'}')};
  rule('top','.drive-top','.drive-top');rule('event','.drive-next','.drive-next');rule('main','.drive-action-main','.drive-action-main');
  for(const [key,state] of [['late','late'],['early','early'],['onTime','ok']])rule(key,`.drive-stop-time[data-state="${state}"]`,`.drive-stop-time[data-state="${state}"]`,'color');
  const size=(key,selector)=>{const n=screen.sizes[key];if(n>=9&&n<=60)rules.push('@media(min-height:521px){'+selector+'{font-size:'+n+'px}}')};
  size('distance','.drive-distance');size('instruction','.drive-instruction');size('event','.drive-next');size('stopName','.drive-stop-name');size('stopDistance','.drive-stop-distance');size('stopTime','.drive-stop-time');size('status','.drive-status');
  const parts={status:'.drive-status',speed:'.drive-speed-now',limit:'.speed-limit-sign',event:'.drive-next',routeInfo:'.drive-route-info',stopTime:'.drive-stop-time'};
  for(const h of screen.hidden||[])if(parts[h])rules.push(parts[h]+'{display:none!important}');
  const style=document.createElement('style');style.id='driveSpec';style.textContent=rules.join('\n');document.getElementById('driveSpec')?.remove();document.head.append(style);
 }
 const put=(selector,key)=>{const e=document.querySelector(selector),t=config.text(key);if(e&&t)e.textContent=t};
 function words(){
  put('#driveBottom .drive-label','drive.nextStop');put('#driveEndTitle','end.title');put('#driveEndConfirm p','end.text');put('#driveEndNo','end.no');put('#driveEndYes','drive.end');
  put('#ticketTitle','tickets.title');put('#ticketNote','tickets.note');
  const end=$id('exitNavigation'),text=config.text('drive.end');if(end&&text){for(const n of [...end.childNodes])if(n.nodeType===3)n.remove();end.append(text)}
 }
 const KNOWN={stops:'driveStops',repeat:'driveRepeat',tickets:'ticketButton',where:'driveWhere'};
 function buttons(){
  const row=document.querySelector('.drive-actions'),list=screen.buttons||[];
  if(!row||list.length<2||list.length>5||new Set(list.map(b=>b.id)).size!==list.length)return;
  for(const old of row.querySelectorAll('[data-action]'))old.remove();
  for(const id of Object.values(KNOWN)){const b=$id(id);if(b&&!list.some(x=>KNOWN[x.id]===id))b.hidden=true}
  for(const b of list){
   let e=KNOWN[b.id]&&$id(KNOWN[b.id]);
   if(!e){
    e=document.createElement('button');e.type='button';e.className='drive-action';e.dataset.action=b.id;
    e.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path/></svg><span></span>';
    e.querySelector('path').setAttribute('d',b.icon?.web||'M12 8v8M8 12h8');
    e.addEventListener('click',()=>Drive.action({id:b.id,along:lastAlong,stop:nextStopIdx,delay:0}));
   }
   e.querySelector('span').textContent=b.text;e.setAttribute('aria-label',b.label||b.text);e.classList.toggle('drive-action-main',!!b.main);e.hidden=false;row.append(e);
  }
  row.style.gridTemplateColumns='repeat('+list.length+',minmax(0,1fr))';
 }
 /** New big buttons (config.screen.buttons with an id of their own): what happens at the tap. */
 const actions={};
 const Drive={
  on(id,fn){actions[id]=fn},
  action(data){const fn=actions[data?.id];if(fn)try{fn(data)}catch(e){console.error(e)}},
  /** A notice or a question over the drive screen of the phones; post = event for the page on "change". */
  banner({title='',question='',stay='',change='',post=null}={}){return nativePost({type:'driveBanner',title,question,...(stay?{stay}:{}),change,...(post?{post}:{})})}
 };
 root.LineaDrive=Drive;
 css();words();buttons();
 nativePost({type:'screen',screen});

 // ---- New version of the page
 const SHIFT_BACK_MS=5*60e3,HOME_BACK_MS=30e3;
 let state=null,touched=false,hiddenAt=0,asked=false;
 const today=s=>s?new Date(s*1000).toLocaleString('it-IT',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
 function free(){
  if(appBusy()||root.LineaStatus?.blocked)return false;
  if($id('shiftSheet')&&!$id('shiftSheet').hidden)return false;
  return !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'');
 }
 const use=()=>{if(state?.next&&free())return nativePost({type:'code',act:'apply'});return false};
 function row(){
  const near=$id('uiAltroData');if(!near||!state?.enabled)return;
  let e=$id('uiAltroCodice');
  if(!e){
   e=near.cloneNode(true);e.id='uiAltroCodice';e.querySelector('strong').textContent='Aggiornamento automatico dell’app';near.after(e);
   e.addEventListener('click',()=>{
    if(state.next){if(!use())toast('Finisci prima la corsa o il turno: la nuova versione si attiva dopo');return}
    asked=true;e.querySelector('small').textContent='Controllo…';nativePost({type:'code',act:'check'});
   });
  }
  e.querySelector('small').textContent=state.next?'Nuova versione pronta: tocca per usarla adesso':
   (asked&&state.checked?'Già aggiornata · ':'')+(state.version?'Aggiornata da sola il '+today(state.version):'Quella installata, del '+today(state.installed));
  let back=$id('uiAltroCodiceTorna');
  if(!state.version)back?.remove();
  else if(!back){
   back=near.cloneNode(true);back.id='uiAltroCodiceTorna';back.querySelector('strong').textContent='Torna alla versione installata';
   back.querySelector('small').textContent='Se qualcosa non va: resta quella fino al prossimo aggiornamento';
   back.addEventListener('click',()=>{if(free())nativePost({type:'code',act:'reset'});else toast('Finisci prima la corsa o il turno')});
   e.after(back);
  }
 }
 function code(data){
  state=data;row();
  if(data.updated)toast('LineaPilot si è aggiornato');
  // Just opened and nothing touched yet: at once.
  if(data.next&&!touched&&!document.hidden)use();
 }
 root.LineaCode={received:code,get state(){return state}};
 addEventListener('pointerdown',()=>{touched=true},{capture:true,passive:true});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){hiddenAt=Date.now();return}
  const away=Date.now()-hiddenAt;
  if(state?.next&&(away>SHIFT_BACK_MS||away>HOME_BACK_MS&&root.LineaUI?.view==='oggi'))use();
 });
 // Everything is there: this version works.
 const whole=()=>root.LINEAPILOT_PRONTA===true&&['DataStore','Catalog','LineaStatus','GPXTracker','Tickets','Turni','Deviazioni','LineaUI','Passeggeri','Bacheca'].every(n=>root[n])&&!!$id('uiTabBar')?.offsetHeight&&!!$id('uiHome')?.childElementCount;
 (function say(left){if(whole())nativePost({type:'code',act:'started'});else if(left)setTimeout(say,300,left-1)})(70);
})(window);
