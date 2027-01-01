/* LineaPilot · interfaccia a schede (Oggi · Turno · Linee · Altro).
 * Loaded after app.js. It only rearranges the existing controls into views and adds the
 * home page, the stops list of the drive screen and the native map layout: every
 * button keeps the id and the listener app.js gave it, so behaviour does not change. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined&&text!==null)e.textContent=text;return e}
function button(text,cls,onClick){const b=el('button',cls,text);b.type='button';b.addEventListener('click',onClick);return b}
const store={
 get(key,fallback){try{const v=JSON.parse(localStorage.getItem(key)||'null');return v??fallback}catch{return fallback}},
 set(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
};
const VIEWS=['oggi','turno','linee','deviazioni','altro'];
const TABS=[['oggi','Oggi','M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z'],
 ['turno','Turno','M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 12h3M8 16h6'],
 ['linee','Linee','M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 16V9a3 3 0 0 1 3-3h7M18 8v7a3 3 0 0 1-3 3H8'],
 ['altro','Altro','M5 12h.01M12 12h.01M19 12h.01']];
const MONTHS=['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
const DAYS=['Domenica','Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'];
const UI={view:'oggi',back:'oggi',comuni:null,views:{}};

// ---- Comuni (towns) of the stops ---------------------------------------------
// Inside the iPhone/Android app fetch() cannot read bundled files: loadJSONLocal falls back to XHR.
(typeof loadJSONLocal==='function'?loadJSONLocal('comuni.json'):fetch('comuni.json').then(r=>r.ok?r.json():null)).then(d=>{UI.comuni=d;renderStopsSheet();if(typeof renderStops==='function')renderStops()}).catch(()=>{});
function stopPoints(route=current){
 return (route?.stops||[]).map((s,i)=>({name:s.stop?.stop_name||'',lat:s.stop?.lat,lng:s.stop?.lng,at:route.offsets?.[i]}));
}
/** Stops of a route grouped by place (frazione or comune), or null without the town data. */
UI.stopGroups=function(route=current){
 const pts=stopPoints(route);
 return UI.comuni&&globalThis.Comuni&&pts.length?Comuni.groups(UI.comuni,pts):null;
};
/** "Padova → Selvazzano Dentro (Brentelle di Sotto, Tencarola) → …" for the stops lists. */
UI.stopsSummary=function(route=current){const g=UI.stopGroups(route);return g&&globalThis.Comuni?Comuni.summary(g):''};
UI.stopTowns=function(route=current){
 const pts=stopPoints(route);
 return UI.comuni&&globalThis.Comuni&&pts.length?Comuni.towns(UI.comuni,pts):null;
};

// ---- Views ---------------------------------------------------------------------
function buildViews(){
 const scroll=document.querySelector('.sidebar-scroll');
 const host=el('div','ui-views');host.id='uiViews';
 for(const v of VIEWS){const s=el('section','ui-view');s.id='view-'+v;s.dataset.view=v;s.hidden=v!=='oggi';host.append(s);UI.views[v]=s}
 scroll.prepend(host);
 // Oggi: built by renderHome.
 const brand=el('div','ui-brand');
 const logo=el('div','ui-logo');logo.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19 19 5M9 5h10v10"/></svg>';
 const build=String(window.LINEAPILOT_BUILD_TAG||'');
 brand.append(logo,el('strong','',/-beta-/.test(build)?'LineaPilot Beta':'LineaPilot'));
 const pill=$('dataStatus');if(pill)brand.append(pill);
 const homeHead=el('div','ui-head');
 const date=el('small','ui-date');date.id='uiDate';
 homeHead.append(date,el('h1','','Oggi'));
 UI.views.oggi.append(brand);
 const home=el('div','ui-home');home.id='uiHome';
 UI.views.oggi.append(homeHead,home);
 // Turno: the shift card of app.js (search, resume, list, actions).
 UI.views.turno.append(viewHead('Il mio turno'),$('shiftCard'));
 // Linee: the three steps of a single trip, the stops of the trip.
 const linee=UI.views.linee;
 linee.append(viewHead('Corsa singola'));
 for(const node of [document.querySelector('.wizard-progress'),$('wizardRoute'),$('wizardStops'),$('wizardReady'),document.querySelector('.wizard-buttons'),document.querySelector('.stops-panel')])if(node)linee.append(node);
 // Deviazioni: list of the communications, reachable from Oggi and Altro.
 const dev=UI.views.deviazioni;
 const back=button('‹ Indietro','ui-back',()=>show(UI.back||'oggi'));
 dev.append(back,viewHead('Comunicazioni'),$('detourList'));
 const empty=el('p','ui-empty','Nessuna deviazione temporanea in vigore o programmata. Quando arriva una comunicazione, la trovi qui con i giorni e gli orari in cui vale.');empty.id='uiDetourEmpty';
 dev.append(empty);
 buildAltro();
 // Old header and title of the single-page layout.
 document.body.classList.add('ui-tabs');
 const bar=el('nav','ui-tabbar');bar.id='uiTabBar';bar.setAttribute('aria-label','Sezioni');
 for(const [v,label,path] of TABS){
  const b=button('','ui-tab',()=>show(v));b.dataset.view=v;
  b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
  b.append(el('span','',label));bar.append(b);
 }
 document.body.append(bar);
}
function viewHead(text){const h=el('div','ui-head');h.append(el('h1','',text));return h}
function section(title){const s=el('div','ui-section');if(title)s.append(el('div','ui-section-title',title));const card=el('div','ui-card ui-list');s.append(card);return [s,card]}
function row(label,detail,onClick,id){
 const r=onClick?button('','ui-row',onClick):el('div','ui-row');
 if(id)r.id=id;
 const t=el('span','ui-row-text');t.append(el('strong','',label));const d=el('small','',detail||'');t.append(d);
 r.append(t);if(onClick)r.append(el('span','ui-chevron','›'));
 return r;
}
function buildAltro(){
 const v=UI.views.altro;v.append(viewHead('Altro'));
 // Guida: voice and turn announcements (the settings panel of app.js, always open).
 const panel=document.querySelector('.advanced-panel');
 const [guida,guidaCard]=section('Guida');
 if(panel){
  const upd=[$('checkUpdates'),$('updateStatus')];
  for(const node of [...panel.childNodes])if(node.nodeName!=='SUMMARY'&&!upd.includes(node))guidaCard.append(node);
  UI.updateNodes=upd.filter(Boolean);for(const node of UI.updateNodes)node.remove();
  panel.remove();
 }
 guidaCard.classList.add('ui-settings');
 const [tools,toolsCard]=section('Strumenti');
 toolsCard.append(row('Comunicazioni','',()=>{UI.back='altro';show('deviazioni')},'uiAltroDetours'));
 const [shifts,shiftsCard]=section('Bacheca aziendale');
 if(globalThis.Bacheca?.altro)Bacheca.altro(shiftsCard);
 const [data,dataCard]=section('Dati');
 const net=document.querySelector('.network-status');if(net)dataCard.append(net);
 dataCard.append(row('Turni','Caricamento…',null,'uiAltroTurni'),row('Orari delle fermate','Caricamento…',null,'uiAltroOrari'),row('Stato dell’app','Verifica…',null,'uiAltroStato'));
 // Data channel: which files arrived after the app was installed (no reinstall needed).
 if(typeof DataStore!=='undefined')dataCard.append(row('Aggiornamenti dati','Tocca per controllare adesso',()=>{
  const d=$('uiAltroData')?.querySelector('small');if(d)d.textContent='Controllo…';
  DataStore.refresh(true).then(ch=>{renderDataStatus(ch.length?'Scaricati adesso: '+ch.length+' file':'Già tutto aggiornato')});
 },'uiAltroData'));
 const build=String(window.LINEAPILOT_BUILD_TAG||'');
 const m=/^(ios|android)-(preview|beta)-(\w+)/.exec(build);
 // What is new in this version (v2).
 {
  const news=el('details','ui-news');news.append(el('summary','','Novità di questa versione'));
  for(const t of ['Avvio più veloce e uso senza rete: percorsi, turni e mappa del GPX restano salvati sul dispositivo.',
                  'Web: se il GPS si ferma l’app lo dice subito e avvisa a voce quando sei fuori percorso.',
                  'Orari delle fermate controllati una volta al giorno, mai durante la guida.',
                  'Android: la guida continua anche a schermo spento, con la notifica “Navigazione in corso”; il tasto Indietro chiede conferma.',
                  'Turni oltre la mezzanotte riconosciuti fino all’ultima corsa; una corsa interrotta dal telefono si può riprendere da Oggi.',
                  'Turni feriali non scolastici extraurbani dal 24/12/2026: nelle vacanze scolastiche l’app parte da “Non scolastico”, si cambia nella ricerca del turno.',
                  'Dati sempre aggiornati senza reinstallare: turni, comunicazioni, fermate, GPX e istruzioni arrivano da soli (Altro › Aggiornamenti dati).',
                  'Domande e annunci di guida uguali su iPhone, Android e web; a fine deviazione l’app dice che si torna sul percorso normale.',
                  'Pagina Comunicazioni: deviazioni raggruppate per direzione con l’elenco dei GPX, variazioni turni e fermate spostate.',
                  'Deviazioni pubblicate in pochi minuti (mappa del Veneto preparata ogni settimana).',
                  'In guida, sotto le indicazioni: la prossima cosa da fare entro 3 km (es. “Tra 1,2 km: Fine deviazione”).',
                  'Posizione sul GPX più affidabile all’avvio, anche sulle linee circolari, con lo stesso calcolo su iPhone, Android e web.',
                  'iPhone: istruzioni e nomi delle fermate lunghi rimpiccioliscono invece di essere tagliati.',
                  'Domanda sulla deviazione in una striscia sotto le indicazioni, che non copre la mappa e sparisce da sola dopo 20 secondi senza cambiare nulla.',
                  'Deviazione mercatale: la domanda arriva solo nei giorni di mercato (il pulsante per passarci resta sempre).',
                  'Pulsante “Ripeti” con un’icona sua, diversa dall’altoparlante della voce.',
                  'Nuova grafica della guida: fascia scura con l’indicazione, prossima cosa da fare in arancione, pulsante deviazione sulla mappa, Fermate / Ripeti / Biglietti grandi e “Termina corsa” in rosso.',
                  'Orario della prossima fermata dall’orario GTFS, con “in orario”, ritardo o anticipo misurati al passaggio della fermata precedente.',
                  'Tema notte automatico dal tramonto all’alba (calcolato nel punto in cui guidi).',
                  'Oggi: prossima corsa con conto alla rovescia e tutto il turno come linea del tempo. Comunicazioni: filtri, icona per tipo e anteprima della deviazione.'])news.append(el('p','',t));
  dataCard.append(news);
 }
 dataCard.append(row('Versione app',m?(m[2]==='beta'?'LineaPilot Beta · ':'LineaPilot · ')+m[3].slice(0,7):'Versione web',null,'uiVersion'));
 const upd=el('div','ui-update');for(const node of UI.updateNodes||[])upd.append(node);
 dataCard.append(upd);
 v.append(guida,tools);if(globalThis.Bacheca?.altro)v.append(shifts);v.append(data); // phone apps only
 const foot=document.querySelector('.sidebar-footer');if(foot)v.append(foot);
}

// ---- Navigation between views ----------------------------------------------------
function show(view,opts={}){
 if(!VIEWS.includes(view))view='oggi';
 UI.view=view;
 for(const v of VIEWS)UI.views[v].hidden=v!==view;
 document.body.dataset.uiView=view;
 const tab=view==='deviazioni'?UI.back:view;
 document.querySelectorAll('.ui-tab').forEach(b=>{if(b.dataset.view===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
 if(view==='oggi')renderHome();
 if(view==='turno'&&typeof refreshShiftView==='function')refreshShiftView();
 if(view==='altro')renderAltro();
 if(view==='deviazioni'){if(typeof renderDetourList==='function')renderDetourList();renderDetours()}
 syncMap();
 if(!opts.keepScroll){const s=document.querySelector('.sidebar-scroll');if(s)s.scrollTop=0;window.scrollTo(0,0)}
}
UI.show=show;
// The map is part of "Linee" (the route being prepared). On the iPhone app it is the
// native map above the page; on the web, the Leaflet map above the controls.
function syncMap(){
 const visible=UI.view==='linee'&&!globalThis.LineaStatus?.blocked;
 document.body.classList.toggle('ui-map',visible);
 if(typeof nativeMode!=='undefined'&&nativeMode)nativePost({type:'previewLayout',visible});
 else if(visible&&typeof map!=='undefined'&&map)setTimeout(()=>{try{map.invalidateSize()}catch{}},60);
}
UI.onWizard=function(step){if(step>0&&UI.view!=='linee')show('linee')};

// ---- Oggi --------------------------------------------------------------------------
function placesOf(desc){return String(desc||'').split(/\s*-\s*/).map(x=>shiftTitle(x.trim())).filter(Boolean)}
function journeyPlaces(a,b){
 const x=placesOf(a),y=placesOf(b);
 if(x.length&&y.length&&x[x.length-1].toLowerCase()===y[0].toLowerCase())return [...x,...y.slice(1)];
 return [...x,...y];
}
function shortDate(iso){const [y,m,d]=String(iso||'').split('-').map(Number);if(!y)return '';const dt=new Date(y,m-1,d);return ['Dom','Lun','Mar','Mer','Gio','Ven','Sab'][dt.getDay()]+' '+String(d).padStart(2,'0')+'/'+String(m).padStart(2,'0')}
function longPause(shift){
 let best=null;
 for(let i=1;i<shift.legs.length;i++){
  const gap=Turni.minutes(shift.legs[i].dep)-Turni.minutes(shift.legs[i-1].arr);
  if(gap>=20&&(!best||gap>best.gap))best={gap,from:shift.legs[i-1].arr,to:shift.legs[i].dep};
 }
 return best;
}
function nextLegOf(shift){
 const first=Turni.firstDriven(shift);
 if(shiftRun&&shiftRun.code===shift.code&&shiftRun.date===shift.date){
  const done=shiftRun.done===shiftRun.index,act=shiftRun.sim?null:shiftActions(shift);
  if(act?.now)return {index:act.nowIndex,label:'PROSSIMA CORSA'};
  return {index:done?Turni.nextDriven(shift,shiftRun.index):shiftRun.index,label:shiftRun.sim?'SIMULAZIONE':done?'PROSSIMA CORSA':'CORSA IN CORSO'};
 }
 if(first<0)return {index:-1};
 if(shiftIsNow(shift)){const now=shiftIndexNow(shift);if(now>first)return {index:now,label:'PROSSIMA CORSA'}}
 return {index:first,label:'PRIMA CORSA'};
}
// Route indicator as on the bus display: number on the first line, place below.
function led(text){
 const box=el('div','ui-led');const m=/^(\S+)\s+(.+)$/.exec(String(text).trim());
 if(m&&/\d/.test(m[1])){box.append(el('span','',m[1]),el('span','',m[2]))}else box.append(el('span','',text));
 return box;
}
UI.led=led;
function renderShiftCard(home){
 const card=el('article','ui-card ui-shift');
 const shift=shiftShown;
 const kicker=el('div','ui-kicker','Il mio turno'+(shift?' · '+shortDate(shift.date)+(shift.day==='weekdayns'?' · non scolastico':shift.day==='weekday'&&typeof turniData!=='undefined'&&Turni.dayKey(turniData,'weekday',shift.code,true,shift.date)==='weekdayns'?' · scolastico':''):''));
 card.append(kicker);
 if(!shift){
  const form=el('form','ui-shift-form');
  const input=el('input');input.type='search';input.placeholder='Es. P085 o GL016M';input.autocomplete='off';input.setAttribute('autocapitalize','characters');input.spellcheck=false;input.enterKeyHint='search';input.setAttribute('aria-label','Numero turno');
  input.value=$('shiftSearch').value||'';
  const go=el('button','ui-primary small','Cerca');go.type='submit';
  form.append(input,go);
  input.addEventListener('input',()=>{$('shiftSearch').value=input.value});
  form.addEventListener('submit',e=>{e.preventDefault();input.blur();$('shiftSearch').value=input.value;searchShift().then(renderHome)});
  card.append(form);
  const day=$('shiftDay'),opt=day?.selectedOptions?.[0];
  if(opt){
   // The day opens the iPhone picker right here (a transparent select over the text).
   const pick=el('label','ui-day');
   const text=el('span','','Giorno: '+opt.textContent+' ›');
   const sel=el('select');sel.setAttribute('aria-label','Giorno del turno');
   for(const o of day.options)sel.add(new Option(o.textContent,o.value,false,o.value===day.value));
   sel.addEventListener('change',()=>{day.value=sel.value;day.dispatchEvent(new Event('change'));text.textContent='Giorno: '+(day.selectedOptions[0]?.textContent||'')+' ›';sel.blur()});
   pick.append(text,sel);card.append(pick);
  }
  // Weekdays: the shifts follow the school or the non-school calendar (picked by the driver).
  const school=$('shiftSchool');
  if(school&&opt&&typeof Turni!=='undefined'&&Turni.dayFor(isoDate(day.value))==='weekday'){
   const pick=el('label','ui-day');
   const text=el('span','','Calendario: '+(school.selectedOptions[0]?.textContent||'')+' ›');
   const sel=el('select');sel.setAttribute('aria-label','Calendario scolastico o non scolastico');
   for(const o of school.options)sel.add(new Option(o.textContent,o.value,false,o.value===school.value));
   sel.addEventListener('change',()=>{school.value=sel.value;school.dispatchEvent(new Event('change'));text.textContent='Calendario: '+(school.selectedOptions[0]?.textContent||'')+' ›';sel.blur()});
   pick.append(text,sel);card.append(pick);
  }
  const hint=$('shiftHint')?.textContent;if(hint)card.append(el('p','ui-hint',hint));
  const saved=typeof savedShiftRun==='function'?savedShiftRun():null;
  if(saved){
   const r=el('div','ui-resume');r.append(el('span','','Turno '+saved.code+' ancora in corso'));
   r.append(button('Riprendi','ui-primary small',()=>{$('shiftResume').hidden=true;restoreShiftRun();setTimeout(renderHome,400)}));
   card.append(r);
  }
  home.append(card);return;
 }
 const info=Turni.summary(shift);
 // Which weekday calendar the shift comes from (school / non-school), when there are two.
 const cal=/ · (?:non )?scolastico$/.exec(kicker.textContent)?.[0]||'';
 kicker.textContent='Il mio turno · '+shift.code+' · '+shortDate(shift.date)+cal;
 const nowMin=shiftIsNow(shift)?dayClock(shift.date):null;
 const {index,label}=nextLegOf(shift);
 // A communication on a trip still to drive: said at the top, it opens Comunicazioni.
 let warn='';try{warn=shiftDetourWarning(shift,Math.max(0,index))}catch(e){console.warn('avviso turno',e)}
 if(warn){
  const a=button('','ui-alert',()=>{UI.back='oggi';show('deviazioni')});
  a.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>';
  a.append(el('span','',warn),el('span','ui-chevron','›'));card.append(a);
 }
 // Next trip: big countdown, the bus display indicator, from → to with times, start.
 if(index>=0){
  const leg=shift.legs[index],route=shiftRoute(leg),journey=shiftJourney(index,shift);
  const hero=el('div','ui-hero');
  const head=el('div','ui-hero-head'),words=el('div','ui-hero-words');
  const dep=Turni.clock(shift,leg.dep),diff=nowMin===null?null:dep-nowMin;
  words.append(el('small','',label));
  words.append(el('strong','',label==='CORSA IN CORSO'||label==='SIMULAZIONE'?'partita alle '+leg.dep:diff!==null&&diff>0&&diff<=180?'parte tra '+(diff<60?diff+' min':Math.floor(diff/60)+' h '+String(diff%60).padStart(2,'0')):diff!==null&&diff<=0&&diff>-30?'in partenza':'alle '+leg.dep));
  head.append(words);
  const indicator=route?routeIndicator(route):'';if(indicator)head.append(led(indicator));
  hero.append(head);
  const end=journey&&journey.part===0&&shift.legs[index+1]?shift.legs[index+1]:leg;
  const places=journey&&journey.part===0&&shift.legs[index+1]?journeyPlaces(leg.desc,end.desc):placesOf(leg.desc);
  const way=el('div','ui-hero-way');
  way.append(el('span','',leg.dep+' '+(places[0]||shiftTitle(leg.desc))),el('span','ui-arrow','→'),el('span','',end.arr+' '+(places[places.length-1]||'')));
  hero.append(way);
  const corsia=shiftCorsia(leg,route);
  const notes=[corsia?corsia.toUpperCase():'',vehicleText(shift,leg).replace(/^./,c=>c.toUpperCase()),route?'':'GPX da scegliere',journey&&journey.part===0?'due corse unite':''].filter(Boolean).join(' · ');
  if(notes)hero.append(el('p','ui-hero-note',notes));
  const act=typeof shiftActions==='function'?shiftActions():null;
  const actions=el('div','ui-actions');
  if(act){
   const main=act.now||act.start;
   const b=button(main.label.replace(/ · prima corsa.*$/,'').replace(/^Avvia turno$/,'Avvia corsa'),'ui-primary',main.run);b.disabled=!!main.disabled;actions.append(b);
  }
  if(act&&!act.sim.disabled){
   const b=button('','ui-sim',act.sim.run);
   b.setAttribute('aria-label',act.sim.label);b.title=act.sim.label;
   b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l5.5-3.5z"/></svg>';
   actions.append(b);
  }
  hero.append(actions);card.append(hero);
 }
 // The whole shift as a time line: trips, transfers, pauses, vehicle changes, end.
 try{card.append(shiftTimeline(shift,index,nowMin))}catch(e){console.warn('linea del tempo',e)}
 card.append(button('Vedi tutte le corse del turno','ui-link center',()=>show('turno')));
 const running=shiftRun&&shiftRun.code===shift.code;
 if(!running)card.append(button('Cambia turno','ui-link quiet',()=>{$('shiftSearch').value='';shiftShown=null;store.set('lineapilot-ui-shift',null);searchShift().then(renderHome)}));
 home.append(card);
}
// First trip from "from" on with a detour (shiftDetour, app.js): "Deviazione Com. n.704 sulla corsa delle 07:30".
function shiftDetourWarning(shift,from){
 if(typeof shiftDetour!=='function')return '';
 for(let i=from;i<shift.legs.length;i++){
  const leg=shift.legs[i];let d=null;try{d=shiftDetour(leg,shift)}catch(e){}
  if(!d)continue;
  const names=[...new Set(d.parts.map(p=>Deviazioni.label(p.communication)))].join(' e ');
  return (d.parts.length>1?'Deviazioni ':'Deviazione ')+names+(i===from?' sulla prossima corsa':' sulla corsa delle '+leg.dep);
 }
 return '';
}
function shiftTimeline(shift,current,nowMin){
 const box=el('div','ui-timeline');
 const row=(time,text,sub,state,dot)=>{const r=el('div','ui-tl-row'+(state?' '+state:''));r.append(el('span','ui-tl-time',time),el('span','ui-tl-dot '+(dot||'')));
  const t=el('div','ui-tl-text');t.append(el('span','',text));if(sub)t.append(el('small','',sub));r.append(t);box.append(r)};
 const ev=(shift.events||[]).find(e=>/^pre turno/i.test(e.what)),endEv=[...(shift.events||[])].reverse().find(e=>/^post turno/i.test(e.what));
 if(ev)row(ev.time,'Inizio turno'+(shift.depot?' · '+shiftTitle(shift.depot):''),'',nowMin!==null&&Turni.clock(shift,ev.time)<=nowMin?'past':'','start');
 let prev=null;
 shift.legs.forEach((leg,i)=>{
  if(prev){
   const gap=Turni.clock(shift,leg.dep)-Turni.clock(shift,prev.arr);
   if(gap>=20)row(prev.arr,'Pausa · '+(gap<60?gap+' min':Math.floor(gap/60)+' h '+String(gap%60).padStart(2,'0')),'',nowMin!==null&&Turni.clock(shift,leg.dep)<=nowMin?'past':'','pause');
  }
  const change=vehicleChange(shift,prev,leg);
  const past=nowMin!==null&&Turni.clock(shift,leg.arr)<=nowMin&&i<current;
  let sub=[change?'cambio: '+change:!prev?vehicleText(shift,leg):leg.vehicle&&leg.vehicle!==prev.vehicle?'turno vettura '+leg.vehicle:''];
  if(leg.kind==='service'){
   let d=null;try{d=typeof shiftDetour==='function'?shiftDetour(leg,shift):null}catch(e){}
   if(d)sub.push('con deviazione '+[...new Set(d.parts.map(p=>Deviazioni.label(p.communication)))].join(' e '));
   row(leg.dep,(leg.line?leg.line+' ':'')+(placesOf(leg.desc).join(' → ')||shiftTitle(leg.desc)),sub.filter(Boolean).join(' · '),i===current?'now':past?'past':'',d?'detour':'trip');
  }else row(leg.dep,'Trasferimento'+(leg.note?' · '+leg.note.toLowerCase():''),sub.filter(Boolean).join(' · '),i===current?'now':past?'past':'','move');
  prev=leg;
 });
 if(endEv)row(endEv.time,'Fine turno','',nowMin!==null&&Turni.clock(shift,endEv.time)<=nowMin?'past':'','end');
 return box;
}
function recentRoutes(){
 const ids=store.get('lineapilot-ui-recent',[]);
 return ids.map(id=>academy.find(r=>r.id===id)).filter(Boolean);
}
UI.picked=function(route){
 if(!route||shiftRun||(typeof detourPreviewPicking!=='undefined'&&detourPreviewPicking))return;
 const ids=store.get('lineapilot-ui-recent',[]).filter(id=>id!==route.id);
 ids.unshift(route.id);store.set('lineapilot-ui-recent',ids.slice(0,6));
};
// A single trip interrupted by the phone (page reloaded, app closed): one tap to go on.
function renderInterrupted(home){
 if(typeof resumeOffered==='undefined'||!resumeOffered)return;
 const card=el('article','ui-card ui-interrupted'),r=el('div','ui-resume');
 card.append(el('div','ui-kicker','Corsa interrotta'));
 r.append(el('span','',resumeOffered.name),button('Riprendi','ui-primary small',resumeInterrupted));
 card.append(r,button('Chiudi','ui-link quiet',()=>{resumeOffered=null;saveNavRun(null);renderHome()}));
 home.append(card);
}
function renderSingleCard(home){
 const card=el('article','ui-card ui-single');
 card.append(el('div','ui-kicker','Corsa singola'));
 const fake=button('','ui-search',()=>{show('linee');showWizardStep(0);setTimeout(()=>$('academySearch').focus(),60)});
 fake.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>';
 fake.append(el('span','','Cerca linea o percorso'));
 card.append(fake);
 const recent=recentRoutes();
 if(recent.length){
  const chips=el('div','ui-chips');
  for(const r of recent.slice(0,4)){
   const ind=routeIndicator(r);
   const c=button('','ui-chip',()=>{show('linee');showWizardStep(0);pickAcademyRoute(r,false)});
   c.append(el('b','',ind||r.line||String(r.id)),el('span','',r.name));
   c.title=r.name+' · GPX '+r.id;chips.append(c);
  }
  card.append(chips);
 }
 home.append(card);
}
function detourCount(){
 if(!globalThis.Deviazioni||typeof deviazioniData==='undefined'||!deviazioniData)return {live:0,planned:0};
 const items=Deviazioni.list(deviazioniData,new Date());
 return {live:items.filter(i=>i.state==='in-corso').length,planned:items.filter(i=>i.state==='programmata').length};
}
function detourText(){
 const {live,planned}=detourCount();
 if(live)return [live===1?'1 deviazione in corso':live+' deviazioni in corso','live'];
 if(planned)return [planned===1?'1 deviazione programmata':planned+' deviazioni programmate','planned'];
 return ['Nessuna deviazione in vigore','none'];
}
function renderHome(){
 const home=$('uiHome');if(!home)return;
 const d=new Date();$('uiDate').textContent=DAYS[d.getDay()]+' '+d.getDate()+' '+MONTHS[d.getMonth()];
 home.replaceChildren();
 const shifts=globalThis.LineaStatus?.shiftsWarning?.();if(shifts)home.append(shifts);
 globalThis.Bacheca?.top?.(home);
 if(typeof Turni!=='undefined')renderShiftCard(home);
 globalThis.Bacheca?.home?.(home);
 renderInterrupted(home);
 renderSingleCard(home);
 const [text,state]=detourText();
 const r=button('','ui-card ui-detour-row '+state,()=>{UI.back='oggi';show('deviazioni')});
 r.append(el('span','ui-dot'),el('span','ui-detour-text',text),el('span','ui-chevron','›'));
 home.append(r);
}
const DATA_NAMES={'turni.json':'turni','turni-variazioni.json':'variazioni turni','deviazioni.json':'deviazioni','stop-fixes.json':'fermate spostate',
 'catalog-index.json':'elenco percorsi','catalog-geometry.json':'catalogo GPX','comuni.json':'località','vie.json':'vie e luoghi',
 'fares/polimetriche-padova.json':'biglietteria','road-guidance':'istruzioni stradali'};
function renderDataStatus(prefix){
 const d=$('uiAltroData')?.querySelector('small');if(!d||typeof DataStore==='undefined')return;
 DataStore.status().then(list=>{
  const fresh=list.filter(x=>x.updated).map(x=>DATA_NAMES[x.path]||x.path);
  d.textContent=(prefix?prefix+' · ':'')+(fresh.length?'Più recenti dell’app: '+fresh.join(', '):'Tutti i dati sono quelli dell’app');
 }).catch(()=>{});
}
function renderAltro(){
 renderDataStatus();
 const [text]=detourText();
 const d=$('uiAltroDetours');if(d)d.querySelector('small').textContent=text;
 const st=$('uiAltroStato');if(st&&globalThis.LineaStatus)st.querySelector('small').textContent=LineaStatus.text();
 const o=$('uiAltroOrari');if(o&&typeof gtfsDateText==='function')o.querySelector('small').textContent=gtfsDateText();
 const t=$('uiAltroTurni');
 if(t&&typeof turniData!=='undefined'&&turniData){
  const days=Object.values(turniData.days||{});
  t.querySelector('small').textContent='Extraurbani e urbani · '+days.map(x=>x.label).join(', ');
 }
}
function renderDetours(){
 const list=$('detourList');
 $('uiDetourEmpty').hidden=!!(list&&!list.hidden&&list.childElementCount);
}
// Shift remembered for the day it was searched: the home shows it without typing again.
// A shift ended with "Termina turno" is not shown again; a shift still running is
// offered by app.js with "Riprendi".
function rememberShift(){
 if(!shiftShown)return;
 const old=store.get('lineapilot-ui-shift',null);
 if(old&&old.code===shiftShown.code&&old.date===shiftShown.date)return;
 store.set('lineapilot-ui-shift',{code:shiftShown.code,date:shiftShown.date,end:Turni.endClock(shiftShown)});
}
UI.forgetShift=function(){if(shiftShown)store.set('lineapilot-ui-shift',{code:shiftShown.code,date:shiftShown.date,ended:true})};
function restoreRememberedShift(){
 if(shiftRun||$('shiftSearch').value||(typeof savedShiftRun==='function'&&savedShiftRun()))return;
 const saved=store.get('lineapilot-ui-shift',null);
 if(!saved?.code||!saved.date||saved.ended||saved.date<todayISO()&&!shiftDayOpen(saved.date,saved.end||0))return;
 if(typeof setShiftDate==='function')setShiftDate(saved.date);
 $('shiftSearch').value=saved.code;
 Promise.resolve(typeof academyReady!=='undefined'?academyReady:null).then(()=>searchShift());
}
UI.stopsChanged=()=>renderStopsSheet();
function pillState(){const p=$('dataStatus');if(p)p.classList.toggle('warn',/non |errore|offline|scadut|non disponibil/i.test(p.textContent))}
if(window.MutationObserver&&$('dataStatus'))new MutationObserver(pillState).observe($('dataStatus'),{childList:true,characterData:true,subtree:true});
// Data arriving in the first seconds redraws Oggi: not under the finger nor while the shift
// number is being typed (the tap or the text would be lost), but right after.
let touching=false,homeWaiting=false,touchTimer=null;
const typingHome=()=>{const a=document.activeElement;return !!a&&/^(INPUT|SELECT)$/.test(a.tagName)&&!!$('uiHome')?.contains(a)};
function redrawHome(){if(touching||typingHome()){homeWaiting=true;return}homeWaiting=false;renderHome()}
function homeFree(){clearTimeout(touchTimer);touching=false;if(homeWaiting&&UI.view==='oggi')redrawHome()}
document.addEventListener('pointerdown',()=>{touching=true;clearTimeout(touchTimer);touchTimer=setTimeout(homeFree,3000)},true);
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,()=>{clearTimeout(touchTimer);touchTimer=setTimeout(homeFree,350)},true);
document.addEventListener('click',()=>{clearTimeout(touchTimer);touchTimer=setTimeout(homeFree,0)});
document.addEventListener('focusout',()=>setTimeout(()=>{if(!touching)homeFree()},0));
UI.refresh=function(){
 rememberShift();
 if(UI.view==='oggi')redrawHome();
 if(UI.view==='deviazioni')renderDetours();
 if(UI.view==='altro')renderAltro();
 renderStopsSheet();
};

// ---- Guida: elenco fermate per località ---------------------------------------
// Web drive screen (the iPhone app has the same list in its native drive screen).
function buildStopsSheet(){
 // v2: "Fermate" is one of the three big buttons of the stop panel (index.html).
 const own=$('driveStops');
 if(own)own.addEventListener('click',()=>$('uiStopsSheet')?.hidden===false?closeStopsSheet():openStopsSheet());
 const footer=document.querySelector('#driveBottom .drive-footer');
 if(!footer&&!own)return;
 const b=own||button('','drive-stops-button',openStopsSheet);if(!own){b.id='driveStops';b.hidden=true;}
 b.setAttribute('aria-haspopup','dialog');
 if(!own)b.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.3" fill="currentColor"/><circle cx="4.5" cy="12" r="1.3" fill="currentColor"/><circle cx="4.5" cy="18" r="1.3" fill="currentColor"/></svg>';
 if(!own){b.append(el('span','','Fermate'));footer.insertBefore(b,footer.querySelector('.drive-spacer'));}
 const sheet=el('section','ui-stops-sheet');sheet.id='uiStopsSheet';sheet.hidden=true;
 sheet.setAttribute('role','dialog');sheet.setAttribute('aria-label','Elenco fermate');
 const head=el('div','ui-stops-head');
 const titles=el('div');titles.append(el('strong','','Fermate'),el('small','',''));titles.querySelector('small').id='uiStopsRoute';
 head.append(titles,button('Chiudi','ui-stops-close',closeStopsSheet));
 const body=el('div','ui-stops-body');body.id='uiStopsBody';
 sheet.append(head,body,el('p','ui-stops-foot','Tocca la campanella per farti avvisare a quella fermata'));
 (document.querySelector('.map-wrap')||document.body).append(sheet);
 $('driveRecenter')?.addEventListener('click',()=>{if(stopMarker){try{map.removeLayer(stopMarker)}catch{}stopMarker=null}});
}
let stopMarker=null;
function openStopsSheet(){globalThis.closeTicketSheet?.();globalThis.Passeggeri?.close();renderStopsSheet(true);$('uiStopsSheet').hidden=false;$('driveStops')?.setAttribute('aria-expanded','true')}
function closeStopsSheet(){const s=$('uiStopsSheet');if(s)s.hidden=true;$('driveStops')?.setAttribute('aria-expanded','false')}
// The stops sheet belongs to the drive screen: it closes when the navigation ends.
new MutationObserver(()=>{if(!document.body.classList.contains('navigating'))closeStopsSheet()}).observe(document.body,{attributes:true,attributeFilter:['class']});
function renderStopsSheet(force){
 const pts=stopPoints();
 const b=$('driveStops');if(b){if(b.classList.contains('drive-action'))b.disabled=pts.length<2;else b.hidden=pts.length<2;}
 const sheet=$('uiStopsSheet');if(!sheet||(sheet.hidden&&!force))return;
 const body=$('uiStopsBody');body.replaceChildren();
 const groups=UI.comuni&&globalThis.Comuni?Comuni.groups(UI.comuni,pts):[{town:'',stops:pts.map((s,index)=>({...s,index}))}];
 $('uiStopsRoute').textContent=(globalThis.Comuni?Comuni.summary(groups):'')||current?.academy?.name||'';
 const along=typeof lastAlong==='number'?lastAlong:0,next=typeof nextStopIdx==='number'?nextStopIdx:0;
 let scrollTo=null;
 for(const g of groups){
  const passed=g.stops.every(s=>s.index<next);
  const box=el('div','ui-stops-group'+(passed?' passed':''));
  const head=el('div','ui-stops-town');
  const count=passed?g.stops.length+(g.stops.length===1?' fermata passata':' fermate passate'):g.stops.length+(g.stops.length===1?' fermata':' fermate');
  head.append(el('strong','',g.town||'Fermate'),el('small','',(g.comune&&g.comune!==g.town?'Comune di '+g.comune+' · ':'')+count));
  box.append(head);
  if(passed){
   const more=button('Mostra','ui-stops-more',()=>{box.classList.remove('passed');more.remove()});
   head.append(more);
  }
  for(const s of g.stops){
   const isNext=s.index===next;
   const r=button('','ui-stop'+(s.index<next?' done':'')+(isNext?' next':''),()=>focusStop(s));
   const dist=Number.isFinite(s.at)?s.at-along:NaN;
   r.append(el('span','ui-stop-dot'),el('span','ui-stop-name',s.name),el('span','ui-stop-dist',s.index<next?'passata':Number.isFinite(dist)?niceDistance(Math.max(0,dist)):''));
   if(isNext){r.append(el('span','ui-stop-tag','prossima'));scrollTo=r}
   // Bell: the voice reminds the driver to tell the passengers who asked for this stop.
   const line=el('div','ui-stop-line'+(s.index<next?' done':'')+(isNext?' next':'')+(globalThis.Passeggeri?.isOn(s.index)?' pinned':''));line.append(r);
   if(s.index>=next&&globalThis.Passeggeri)line.append(Passeggeri.bell(s.index));
   box.append(line);
  }
  body.append(box);
 }
 if(scrollTo&&force)requestAnimationFrame(()=>{const a=body.getBoundingClientRect(),b=scrollTo.getBoundingClientRect();body.scrollTop+=b.top-a.top-(a.height-b.height)/2});
}
function focusStop(s){
 closeStopsSheet();
 if(typeof map==='undefined'||!map||!Number.isFinite(s.lat))return;
 $('followToggle').checked=false;
 try{map.setView([s.lat,s.lng],17,{animate:true})}catch{}
 if(stopMarker){try{map.removeLayer(stopMarker)}catch{}}
 stopMarker=L.circleMarker([s.lat,s.lng],{radius:11,color:'#fff',weight:3,fillColor:'#ff9500',fillOpacity:1}).bindTooltip(s.name,{permanent:true,direction:'top',offset:[0,-10]}).addTo(map);
 toast(s.name+' · tocca la freccia per tornare alla tua posizione');
}
$('driveRecenter')?.addEventListener('click',()=>{$('followToggle').checked=true},{capture:true});

// ---- Start ---------------------------------------------------------------------------
buildViews();
buildStopsSheet();
$('academyRoute')?.addEventListener('change',()=>{const id=+$('academyRoute').value;UI.picked(academy.find(r=>r.id===id))});
UI.setComuni=d=>{UI.comuni=d;renderStopsSheet();if(typeof renderStops==='function')renderStops()};
UI.closeStopsSheet=closeStopsSheet;UI.showStop=focusStop;
window.LineaUI=UI;
restoreRememberedShift();
show('oggi');
// Data that arrives later (turni, GTFS, deviazioni) refreshes the visible view.
setTimeout(UI.refresh,1500);setTimeout(UI.refresh,5000);
})();
