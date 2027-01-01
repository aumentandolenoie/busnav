/* LineaPilot v0.1 — prototype; not a certified road navigator. */
'use strict';
const $=id=>document.getElementById(id);
const FEED=LineaConfig.links.gtfs,words=LineaConfig.text;
// iOS native bridge is present ONLY in the Swift wrapper. The web PWA remains unchanged.
const nativeMode=!!window.webkit?.messageHandlers?.lineaPilot||!!window.LineaPilotAndroid?.postMessage;
let nativeActive=false;
function nativePost(data){
 if(!nativeMode)return false;
 try{if(window.LineaPilotAndroid?.postMessage)window.LineaPilotAndroid.postMessage(JSON.stringify(data));else window.webkit.messageHandlers.lineaPilot.postMessage(data);return true}
 catch(e){console.warn('Native bridge:',e);return false}
}
window.lineaPilotNativeReceive=(type,data)=>{
 if(type==='previewReady'){document.body.classList.add('native-preview');const notice=$('toast');if(notice&&notice.parentElement!==document.body)document.body.appendChild(notice);return}
 if(type==='ended'){nativeActive=false;stopNavigation();return}
 if(type==='error'){nativeActive=false;stopNavigation();toast(data?.message||'Navigazione nativa non disponibile');return}
 if(type==='resume'){resumeFromNative(data?.run);return}
 if(type==='voices'){applyVoiceOptions(data?.voices||[],window.LineaPilotAndroid?'android':'ios');return}
 if(type==='releases'){processAppReleases(data?.releases||[],updateCheckManual);return}
 if(type==='updateError'){$('updateStatus').textContent='Verifica aggiornamenti non riuscita: '+(data?.message||'Errore rete');return}
 if(type==='bacheca'){globalThis.Bacheca?.native?.(data);return}
 if(type==='code'){globalThis.LineaCode?.received(data);return}
 if(type==='placeSearch'){globalThis.Passeggeri?.found(data);return}
 if(!nativeActive)return;
 if(type==='arrived'){if(shiftRun)shiftArrived(4000);return}
 if(type==='split'){if(shiftRun)shiftSplitReached();return}
 if(type==='switchRoute'){globalThis.Passeggeri?.fromNative(data?.pins);switchRouteAlternative(data);return}
 if(type==='driveAction'){globalThis.LineaDrive?.action(data);return}
 if(type==='doveVa'){globalThis.Passeggeri?.native(data);return}
 if(type==='location'&&data&&Number.isFinite(data.lat)&&Number.isFinite(data.lng)){
  // Native drive screen, stop progression and speech share one GPXTracker.
  realGpsFix={lat:data.lat,lng:data.lng};realGpsFixAt=Date.now();
 }else if(type==='status'&&data?.message){
  $('gpsStatus').textContent=data.message;
  setVoiceStatus(data.message);
 }
};

// Italian voice preferences are local per device, never tied to the GPX.
const voicePreferences=(()=>{
 try{
  const data=JSON.parse(localStorage.getItem('lineapilot-voice')||'{}');
  return {id:typeof data.id==='string'?data.id:'',rate:Number.isFinite(+data.rate)?Math.min(1.25,Math.max(.75,+data.rate)):1};
 }catch{return {id:'',rate:1}}
})();
let availableItalianVoices=[],voiceSource='';
function persistVoicePreferences(){
 try{localStorage.setItem('lineapilot-voice',JSON.stringify(voicePreferences))}catch{}
}
function voiceQualityLabel(voice){
 if(voice?.premium||Number(voice?.quality)>=5)return 'Premium';
 if(voice?.enhanced)return 'qualità avanzata';
 return 'qualità base';
}
function describeSelectedVoice(voices,id,source){
 if(source==='android'){const selected=voices.find(v=>v.id===id)||voices.find(v=>!v.network)||voices[0];return selected?(id?'Voce selezionata: ':'Voce automatica: ')+selected.name+(selected.enhanced?' · qualità alta':'')+(selected.network?' · richiede Internet.':' · disponibile senza connessione.'):'Installa una voce italiana nelle impostazioni Sintesi vocale di Android, poi premi Rileva voci.'}
 if(source!=='ios')return 'Scegli una voce italiana e ascolta l’anteprima.';
 const selected=voices.find(v=>v.id===id)||voices[0];
 if(!selected)return 'Nessuna voce italiana disponibile. Scarica una voce italiana nelle impostazioni Accessibilità di iPhone, poi torna qui.';
 const summary=(id&&selected.id===id?'Voce selezionata: ':'Voce automatica: ')+selected.name+' · '+voiceQualityLabel(selected)+'.';
 if(!selected.enhanced&&!selected.premium)return summary+' Per una voce più naturale, scarica una voce italiana Premium o di qualità avanzata in Impostazioni → Accessibilità → Contenuto letto ad alta voce (o Leggi e parla) → Voci → Italiano. Poi torna nell’app e premi Rileva voci.';
 return summary+' Sintesi sul dispositivo, disponibile anche senza connessione. La voce di Siri/Mappe non è selezionabile direttamente dall’app.';
}
function updateVoiceQualityInfo(){
 $('voiceQualityInfo').textContent=describeSelectedVoice(availableItalianVoices,$('voiceSelect').value,voiceSource);
}
function applyVoiceOptions(list,source){
 voiceSource=source;
 const dropdown=$('voiceSelect'),saved=voicePreferences.id;
 availableItalianVoices=list.filter(v=>String(v.lang||'').toLowerCase().startsWith('it'));
 dropdown.replaceChildren();
 const automatic=document.createElement('option');automatic.value='';automatic.textContent='Automatica · migliore voce italiana';dropdown.add(automatic);
 availableItalianVoices.sort((a,b)=>(b.quality||0)-(a.quality||0)||Number(String(b.lang).toLowerCase()==='it-it')-Number(String(a.lang).toLowerCase()==='it-it')||String(a.name).localeCompare(String(b.name),'it'));
 for(const voice of availableItalianVoices){
  const o=document.createElement('option');o.value=voice.id;o.textContent=voice.name+(source==='ios'?' · '+voiceQualityLabel(voice):voice.enhanced?' · qualità alta':'');
  dropdown.add(o);
 }
 if(saved&&availableItalianVoices.some(v=>v.id===saved))dropdown.value=saved;
 else dropdown.value='';
 dropdown.disabled=!availableItalianVoices.length;
 updateVoiceQualityInfo();
}
// Safari on iPhone exposes the iOS voices: prefer Premium, then Enhanced
// ("Avanzata"), then the compact ones; skip Eloquence and novelty voices,
// which are hard to understand while driving.
function safariVoiceQuality(v){
 const uri=String(v.voiceURI||'').toLowerCase(),name=String(v.name||'').toLowerCase();
 if(uri.includes('eloquence')||uri.includes('speech.synthesis.voice')||/\b(rocko|shelley|grandma|grandpa|eddy|flo|reed|sandy)\b/.test(name))return 0;
 if(uri.includes('premium')||name.includes('premium'))return 4;
 if(uri.includes('enhanced')||name.includes('avanzat')||name.includes('enhanced')||name.includes('migliorat'))return 3;
 return v.localService?2:1;
}
function loadItalianVoices(){
 if(window.LineaPilotAndroid){
  try{const voices=JSON.parse(window.LineaPilotAndroid.listVoices());applyVoiceOptions(voices,'android')}catch(e){console.warn('Voci Android:',e)}
  return;
 }
 if(nativeMode){nativePost({type:'listVoices'});return}
 if(!('speechSynthesis'in window))return;
 applyVoiceOptions(speechSynthesis.getVoices().filter(v=>String(v.lang).toLowerCase().startsWith('it'))
  .map(v=>({id:v.voiceURI,name:v.name,lang:v.lang,quality:safariVoiceQuality(v),enhanced:safariVoiceQuality(v)>=3}))
  .filter(v=>v.quality>0),'web');
}
function syncVoiceSettings(){
 voicePreferences.id=$('voiceSelect').value;
 voicePreferences.rate=Math.min(1.25,Math.max(.75,Number($('voiceRate').value)||1));
 $('voiceRateValue').textContent=voicePreferences.rate.toFixed(2).replace('.',',')+'×';
 persistVoicePreferences();
 updateVoiceQualityInfo();
 if(nativeMode)nativePost({type:'settings',voiceId:voicePreferences.id,rate:voicePreferences.rate});
}
$('voiceRate').value=String(voicePreferences.rate);
$('voiceRateValue').textContent=voicePreferences.rate.toFixed(2).replace('.',',')+'×';
$('voiceSelect').addEventListener('change',syncVoiceSettings);
$('voiceRate').addEventListener('input',syncVoiceSettings);
$('refreshVoices').addEventListener('click',loadItalianVoices);
if('speechSynthesis'in window) {
 speechSynthesis.addEventListener?.('voiceschanged',loadItalianVoices);
 loadItalianVoices();
}
if(nativeMode)loadItalianVoices();
if(window.LineaPilotAndroid)loadItalianVoices();

// App installation updates are explicit opt-in downloads, never silent installs.
// GitHub 'latest' ignores prereleases: use the releases list for test IPA/APK.
const RELEASES_URL=LineaConfig.links.releases;
let availableUpdate=null,updateCheckManual=false,lastUpdateCheck=0;
// Re-check on app resume without flooding GitHub API during GPS navigation.
// Build tag "ios-preview-<sha>" (the app colleagues install), "ios-beta-<sha>"
// (LineaPilot Beta, a separate app for testing), "android-preview-<sha>" or
// "android-beta-<sha>" (LineaPilot Beta for Android): each build
// is offered only newer builds of its own platform and channel.
function buildChannel(tag=String(window.LINEAPILOT_BUILD_TAG||'')){
 const m=/^(ios|android)-(preview|beta)-/.exec(tag);
 return m?{platform:m[1],channel:m[2],prefix:m[0],asset:m[1]==='android'?(m[2]==='beta'?'LineaPilot-Beta.apk':'LineaPilot-debug.apk'):m[2]==='beta'?'LineaPilot-Beta.ipa':'LineaPilot-unsigned.ipa'}:null;
}
function processAppReleases(releases,manual=false){
 const tag=String(window.LINEAPILOT_BUILD_TAG||'');
 const build=buildChannel(tag);
 if(!build)return;
 const assetName=build.asset;
 const matching=releases.filter(r=>!r.draft&&r.tag_name?.startsWith(build.prefix)&&
  r.assets?.some(a=>a.name===assetName&&a.browser_download_url?.startsWith('https://github.com/aumentandolenoie/busnav/releases/download/')));
 matching.sort((a,b)=>Date.parse(b.published_at||b.created_at)-Date.parse(a.published_at||a.created_at));
 const newest=matching[0],installed=matching.find(r=>r.tag_name===tag);
 if(!newest||!installed||newest.tag_name===tag||
   Date.parse(newest.published_at||newest.created_at)<=Date.parse(installed.published_at||installed.created_at)){
  if(manual)$('updateStatus').textContent=installed?'LineaPilot è aggiornato.':'Impossibile verificare la versione installata: consulta le release GitHub.';
  return;
 }
 const asset=newest.assets.find(a=>a.name===assetName);
 if(!asset)return;
 offerAppUpdate(newest.tag_name,asset.browser_download_url,manual);
}
// "Più tardi" hides the notice for this opening only (or 6 hours, for an app left open):
// it was hidden for good and the update forgotten.
const NOTICE_PAUSE_MS=LineaConfig.every.noticePause*60e3;let updateLater={tag:'',until:0};
function offerAppUpdate(tag,url,manual){
 availableUpdate={tag,url};
 if(!manual&&updateLater.tag===tag&&Date.now()<updateLater.until)return;
 $('appUpdateTitle').textContent='Aggiornamento LineaPilot disponibile';
 $('appUpdateDetail').textContent='Nuova build '+tag.split('-').at(-1)+' · installazione manuale richiesta';
 $('appUpdateBanner').hidden=false;
 $('updateStatus').textContent='Nuova versione disponibile.';
}
// app-versions.json (main, written when a build is published): the newest build of every
// channel. The list of GitHub releases mixes tests and betas and only its first 40 entries
// were read, so an app a few versions old was never told about the new one.
const VERSIONS_URL=LineaConfig.links.versions;
async function newestFromVersions(manual){
 const tag=String(window.LINEAPILOT_BUILD_TAG||''),build=buildChannel(tag);
 const c=typeof AbortController==='function'?new AbortController():null,timer=setTimeout(()=>c?.abort(),15000);
 let entry;
 try{const r=await fetch(VERSIONS_URL+'?t='+Date.now(),{cache:'no-store',...(c?{signal:c.signal}:{})});if(!r.ok)throw Error('HTTP '+r.status);entry=(await r.json())?.[build.platform+'-'+build.channel]}
 finally{clearTimeout(timer)}
 if(!entry?.tag?.startsWith(build.prefix)||!String(entry.url).startsWith('https://github.com/aumentandolenoie/busnav/releases/download/'))throw Error('elenco versioni non valido');
 const mine=globalThis.DataStore?await DataStore.builtAt():null;
 // The installed build can be newer than the list for a few minutes.
 if(entry.tag===tag||mine&&Date.parse(entry.published)<=Date.parse(mine)){if(manual)$('updateStatus').textContent='LineaPilot è aggiornato.';return}
 offerAppUpdate(entry.tag,entry.url,manual);
}
async function checkForAppUpdates(manual=false){
 lastUpdateCheck=Date.now();
 if(!buildChannel()){
  if(manual)$('updateStatus').textContent='La versione web si aggiorna da sola: la nuova versione si usa alla riapertura della pagina.';
  return;
 }
 try{
  updateCheckManual=manual;
  if(manual)$('updateStatus').textContent='Controllo nuove versioni…';
  try{await newestFromVersions(manual);return}catch(e){console.info('Elenco versioni:',e.message)}
  if(nativeMode){nativePost({type:'checkUpdates'});return}
  const response=await fetch(RELEASES_URL,{cache:'no-store',headers:{Accept:'application/vnd.github+json'}});
  if(!response.ok)throw Error('HTTP '+response.status);
  processAppReleases(await response.json(),manual);
 }catch(e){
  if(manual)$('updateStatus').textContent='Verifica aggiornamenti non riuscita: '+e.message;
  console.warn('Aggiornamenti:',e);
 }
}
$('checkUpdates').addEventListener('click',()=>checkForAppUpdates(true));
$('appUpdateOpen').addEventListener('click',openAppUpdate);
function openAppUpdate(){
 if(!availableUpdate)return;
 if(nativeMode)nativePost({type:'openUpdate',url:availableUpdate.url});
 else if(window.LineaPilotAndroid)window.LineaPilotAndroid.openExternal(availableUpdate.url);
 else window.open(availableUpdate.url,'_blank','noopener');
}
$('appUpdateDismiss').addEventListener('click',()=>{
 $('appUpdateBanner').hidden=true;
 if(availableUpdate)updateLater={tag:availableUpdate.tag,until:Date.now()+NOTICE_PAUSE_MS};
});
window.lineaPilotCheckUpdatesOnResume=()=>{
 if(window.LINEAPILOT_BUILD_TAG&&Date.now()-lastUpdateCheck>10*60*1000)
  checkForAppUpdates();
};
if(window.LINEAPILOT_BUILD_TAG)setTimeout(()=>checkForAppUpdates(),4500);

const map=L.map('map',{zoomControl:false,rotate:true,touchRotate:false,dragRotate:false,shiftKeyRotate:false}).setView([45.4064,11.8768],12);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
L.control.zoom({position:'topright'}).addTo(map);
let academy=[], selectedOfficial=null, feed=null, current=null, watcher=null, simulation=null, simIndex=0, locationMarker=null, accuracyCircle=null, lineLayer=null, stopLayer=null;
let nextStopIdx=0,lastFix=null,lastSpokenStop=-1,lastSpokenTurn=-1,lastProgress=0,lastAlong=0, turns=[];
// Shift mode state (see "Il mio turno" at the end of this file).
const TURNI_URL='turni.json';
// Company communications that change the shifts (modified, new, suppressed from a date).
// Bundled and also read online, so a new communication needs no app update.
const VARIAZIONI_URL='turni-variazioni.json',VARIAZIONI_REMOTE=LineaConfig.links.data+'turni-variazioni.json';
let variazioniData=null;
let turniData=null,turniPromise=null,shiftShown=null,shiftRun=null,shiftSheetState=null,shiftTimer=null,shiftAlong=0,shiftArrivedFor=null;
const shiftChoices=(()=>{try{return JSON.parse(localStorage.getItem('lineapilot-shift-choices')||'{}')||{}}catch{return {}}})();
let roadGuidanceLoadId=0,roadGuidanceReady=Promise.resolve();
// Temporary detours from company communications (deviazioni.json, see deviazioni.js and
// "Deviazioni temporanee" at the end of this file). The copy published online on GitHub
// is used when newer than the bundled one, so a new communication needs no app update.
const DEVIAZIONI_URL='deviazioni.json',DEVIAZIONI_REMOTE=LineaConfig.links.data+'deviazioni.json';
let deviazioniData=null,detourContext=null,detourPreview=null,detourPreviewPicking=false;const detourManualOff=new Set(),detourRoutes=new Map();
function academyFingerprint(points){
 let h=2166136261;
 for(const point of points){
  const lat=Array.isArray(point)?point[0]:point.lat;
  const lng=Array.isArray(point)?point[1]:point.lng;
  for(const value of [lat,lng]){
   h=Math.imul(h^(Math.round(value*100000)|0),16777619)>>>0;
  }
 }
 return points.length+'-'+h.toString(16).padStart(8,'0');
}
function validRoadGuidance(data,chosen,dists){
 if(!data||data.version!==1||data.source!=='valhalla-osm'||data.language!=='it-IT'||
  String(data.academyId)!==String(chosen.id)||data.fingerprint!==academyFingerprint(chosen.points)||
  data.validation?.passed!==true||!Array.isArray(data.turns)||(!data.turns.length&&!(data.noManeuvers===true&&data.coverage?.ranges?.length)))return false;
 const total=dists.at(-1)||0,sourceTotal=data.coverage?.totalM||data.officialLengthM;
 if(!Number.isFinite(sourceTotal)||sourceTotal<=0)return false;
 if(!Number.isFinite(data.officialLengthM)||!Number.isFinite(data.validation.maxDeviationM)||
  !Number.isFinite(data.validation.p95DeviationM)||
  Math.abs(data.officialLengthM-total)>Math.max(80,total*.025))return false;
 if(data.validation.maxDeviationM>85||data.validation.p95DeviationM>45)return false;
 if(data.coverage){
  const c=data.coverage;
  if(typeof c.complete!=='boolean'||!Number.isFinite(c.percent)||c.percent<0||c.percent>100||!Array.isArray(c.ranges)||!c.ranges.length)return false;
  let end=-1,covered=0;
  for(const r of c.ranges){
   if(!Array.isArray(r)||r.length!==2||!r.every(Number.isFinite)||r[0]<0||r[1]<=r[0]||r[0]<end||r[1]>sourceTotal+1)return false;
   covered+=r[1]-r[0];end=r[1];
  }
  if(Math.abs(c.percent-covered/sourceTotal*100)>1)return false;
  if(c.complete&&(c.ranges.length!==1||c.ranges[0][0]>1||Math.abs(c.ranges[0][1]-sourceTotal)>1))return false;
 }

 let previous=-1;
 for(const t of data.turns){
  if(!Number.isFinite(t.at)||t.at<0||t.at>sourceTotal+1||t.at<=previous||
   !['turn','roundabout'].includes(t.kind)||!['sinistra','destra','rotatoria'].includes(t.side)||
   typeof t.text!=='string'||!t.text.trim()||t.text.length>160)return false;
  if(data.coverage&&!data.coverage.ranges.some(r=>t.at>=r[0]&&t.at<=r[1]))return false;
  previous=t.at;
 }
 return true;
}
function normalizeRoadGuidance(data,total){
 // Exporters can use a local planar metric. GPS and stop offsets use the
 // canonical haversine metric, so normalize ALL maneuver/range offsets once.
 const sourceTotal=data.coverage?.totalM||data.officialLengthM,scale=total/sourceTotal;
 const at=m=>Math.min(total,Math.max(0,m*scale));
 const source=data.coverage||{complete:true,percent:100,ranges:[[0,sourceTotal]],gaps:[]};
 const coverage={...source,totalM:total,coveredM:(source.coveredM??sourceTotal)*scale,
  ranges:source.complete?[[0,total]]:source.ranges.map(r=>r.map(at)),gaps:(source.gaps||[]).map(r=>r.map(at))};
 // Policy 2: signposted limits only. Policy 3: bus limits (art. 142 c.3 CdS) with
 // a 4th value for the OSM evidence: 1 road sign, 2 mapped value, 3 legal default.
 const speedLimits=([2,3].includes(data.speedLimitPolicy)&&Array.isArray(data.speedLimits)?data.speedLimits:[]).filter(r=>
  Array.isArray(r)&&(r.length===3||r.length===4&&[1,2,3].includes(r[3]))&&r.every(Number.isFinite)&&r[0]>=0&&r[0]<r[1]&&r[1]<=sourceTotal+1&&
  Number.isInteger(r[2])&&r[2]>=5&&r[2]<=130).map(([a,b,k])=>[at(a),at(b),k]);
 bridgeSpeedLimits(speedLimits);
 const roadCameras=(Array.isArray(data.roadCameras)?data.roadCameras:[]).filter(c=>
  c&&Number.isFinite(c.at)&&c.at>=0&&c.at<=sourceTotal+1&&['speed','redLight'].includes(c.kind))
  // certain:false = camera mapped without a driving direction on a two-way road.
  .map(c=>({at:at(c.at),kind:c.kind,...(c.certain===false?{certain:false}:{})}));
 return {turns:data.turns.map(t=>({...t,at:at(t.at),verifiedRoad:true})),coverage,speedLimits,roadCameras};
}
async function loadRoadGuidance(chosen,dists){
 const serial=++roadGuidanceLoadId;
 const id=String(chosen.id);
 if(!/^[a-zA-Z0-9_-]+$/.test(id))return;
 try{
  let data;
  // A detour GPX carries its own instructions (built with the same validation).
  if(chosen._detour){data=chosen._detour.guidance;if(!data)return}
  else{
   data=await DataStore.roadGuidance(id);
   // Copy of an earlier GPX with the same number: the one of the app or site.
   if(!validRoadGuidance(data,chosen,dists))data=await DataStore.getOwn('road-guidance/'+id+'.json').catch(()=>data);
  }
  // Re-check the official Academy object: a delayed network reply must never
  // apply road instructions to another route or a subsequent selection.
  if(serial!==roadGuidanceLoadId||!current?.academy||
     String(current.academy.id)!==id||!validRoadGuidance(data,chosen,dists))return;
  const normalized=normalizeRoadGuidance(data,dists.at(-1));
  turns=normalized.turns;
  current.guidanceDate=data.generatedAt||'';
  current.guidanceCoverage=normalized.coverage;
  current.speedLimits=normalized.speedLimits;
  current.roadCameras=normalized.roadCameras;
  refreshReadySummary();
  $('turnHint').textContent='Manovre stradali in italiano, verificate sul GPX Academy';
  if(nativeActive){
   // Do not hot-swap a running native trip: the native route is immutable
   // during navigation. New manoeuvres apply at the next GPS start.
   $('turnHint').textContent='Manovre stradali pronte per il prossimo avvio';
  }
 }catch(err){console.info('Nessun arricchimento stradale valido per Academy '+id,err.message)}
}

let navigationFullscreen=false,lastNavHeading=null,lastCameraAt=0,lastCameraPoint=null,lastMatchedAt=0,hasMatchedFix=false,realGpsFix=null,realGpsFixAt=0,recoveryCandidate=null;

// ---- Driving view (same layout and wording as the iOS app's DriveViewController) ----
const DRIVE_ICONS={
 up:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5V4.5M5.5 11 12 4.5 18.5 11"/></svg>',
 left:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-7.5a4.5 4.5 0 0 0-4.5-4.5H4.5M9 4.5 4.5 9 9 13.5"/></svg>',
 right:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 21v-7.5A4.5 4.5 0 0 1 11.5 9h8M15 4.5 19.5 9 15 13.5"/></svg>',
 roundabout:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19.4 9.6A7.6 7.6 0 0 0 5.7 6.8M4.6 2.9v4.6h4.6M4.6 14.4a7.6 7.6 0 0 0 13.7 2.8M19.4 21.1v-4.6h-4.6"/></svg>',
 warning:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 4.2 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.6M12 17.4v.2"/></svg>',
 speaker:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.2h3.7L12 5v14l-4.8-4.2H3.5z" fill="currentColor"/><path d="M15.6 9a4.2 4.2 0 0 1 0 6M18.4 6.3a8 8 0 0 1 0 11.4"/></svg>',
 speakerOff:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.2h3.7L12 5v14l-4.8-4.2H3.5z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
 location:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M20.6 3.4 3.7 10.6c-.8.4-.7 1.5.1 1.7l6.6 1.4 1.4 6.6c.2.8 1.3.9 1.7.1z"/></svg>'
};
let driveNextEvent='',driveVoiceProblem=false,driveVoiceText='Voce in attesa',driveNorthUp=false,driveLayoutFrame=0,driveMapBox='',wakeLock=null;
function setDriveTurn(distance,text,icon){
 if(!$('driveView'))return;
 $('driveDistance').textContent=distance;$('driveInstruction').textContent=text;
 const el=$('driveSymbol');if(el.dataset.icon!==icon){el.dataset.icon=icon;el.innerHTML=DRIVE_ICONS[icon]||DRIVE_ICONS.up}
}
function setDriveStop(name,distance,time){
 $('driveStopName').textContent=name;$('driveStopDistance').textContent=distance;
 const t=$('driveStopTime');if(!t)return;
 t.hidden=!time;t.textContent=time?.text||'';t.dataset.state=time?.state||'';
}
function renderDriveStatus(){
 const el=$('driveStatus');if(!el)return;
 const gps=$('gpsStatus')?.textContent||'';
 el.textContent=driveVoiceProblem?driveVoiceText+' · tocca Ripeti per riattivare':[gps,driveVoiceText].filter(Boolean).join(' · ');
 el.dataset.problem=driveVoiceProblem?'yes':'no';
 // "Prossima cosa da fare": its own orange line under the instruction.
 const next=$('driveNext');if(next){next.hidden=!driveNextEvent;next.textContent=driveNextEvent;if(next.hidden!==!!next.dataset.was){next.dataset.was=next.hidden?'1':'';globalThis.scheduleDriveLayout?.()}}
}
// ---- Orario della fermata (GTFS) e scostamento ----
// The time of the next stop comes from the GTFS trip associated to the GPX. The deviation is
// measured when the bus passes a stop (real GPS only): passing time minus scheduled time.
let stopDelaySec=null,departureMeasured=false;
function gtfsSeconds(t){const m=/^(\d+):(\d\d)(?::(\d\d))?/.exec(String(t||''));return m?+m[1]*3600+ +m[2]*60+(+m[3]||0):null}
function clockText(sec){const d=((sec%86400)+86400)%86400;return String(Math.floor(d/3600)).padStart(2,'0')+':'+String(Math.floor(d%3600/60)).padStart(2,'0')}
function nowSeconds(){const d=new Date();return d.getHours()*3600+d.getMinutes()*60+d.getSeconds()}
// Difference between two times of day, in (-12 h, 12 h]: GTFS times can pass 24:00.
function daySecondsDiff(a,b){let d=(a-b)%86400;if(d>43200)d-=86400;if(d<=-43200)d+=86400;return d}
function stopPassed(stop,isDemo){
 if(isDemo){stopDelaySec=null;return}
 const sched=gtfsSeconds(stop?.arrival||stop?.departure);if(sched===null)return;
 stopDelaySec=daySecondsDiff(nowSeconds(),sched);
}
function stopTimeInfo(stop){
 const sched=gtfsSeconds(stop?.arrival||stop?.departure);if(sched===null)return null;
 const time=clockText(sched);
 if(stopDelaySec===null||Math.abs(stopDelaySec)>3600)return {text:'prevista '+time,state:''};
 const min=Math.round(stopDelaySec/60);
 if(min===0)return {text:'in orario · '+time,state:'ok'};
 return min>0?{text:min+' min in ritardo · '+time,state:'late'}:{text:(-min)+' min in anticipo · '+time,state:'early'};
}
// ---- Tema notte: dal tramonto all'alba, nel punto in cui si guida ----
// Solar elevation (NOAA approximation): night when the sun is below -0.833°.
function sunBelowHorizon(lat,lng,date=new Date()){
 const rad=Math.PI/180,day=(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate())-Date.UTC(date.getUTCFullYear(),0,0))/864e5;
 const hour=date.getUTCHours()+date.getUTCMinutes()/60+date.getUTCSeconds()/3600,g=2*Math.PI/365*(day-1+(hour-12)/24);
 const eq=229.18*(0.000075+0.001868*Math.cos(g)-0.032077*Math.sin(g)-0.014615*Math.cos(2*g)-0.040849*Math.sin(2*g));
 const decl=0.006918-0.399912*Math.cos(g)+0.070257*Math.sin(g)-0.006758*Math.cos(2*g)+0.000907*Math.sin(2*g)-0.002697*Math.cos(3*g)+0.00148*Math.sin(3*g);
 const solarMin=hour*60+eq+4*lng,ha=(solarMin/4-180)*rad,la=lat*rad;
 const elev=Math.asin(Math.sin(la)*Math.sin(decl)+Math.cos(la)*Math.cos(decl)*Math.cos(ha))/rad;
 return elev<-0.833;
}
// ---- GPS del browser: posizioni vecchie, segnale perso ----
// The browser says nothing when positions stop: after 8 s without one a new position is
// asked for (standing still can also mean no updates); with no answer the panel says so,
// instead of leaving the last distance on the screen, and the reception is started again.
const GPS_ASK_MS=8000,GPS_LOST_MS=14000,GPS_OLD_MS=8000;
let gpsLastAt=0,gpsAsked=0,gpsLost=false,gpsTimer=null,offRouteSaidAt=0;
function onWebFix(pos){
 if(!navigationFullscreen||simulation||nativeActive)return;
 // Positions kept while the page was asleep: directions for a place already passed.
 const age=Date.now()-pos.timestamp;
 if(age>GPS_OLD_MS&&age<864e5)return;
 gpsLastAt=Date.now();gpsAsked=0;gpsLost=false;
 const c=pos.coords;updatePosition({lat:c.latitude,lng:c.longitude},c.accuracy,c.speed,false,c.heading);
}
function onWebFixError(err){
 if(err.code!==1)return;                         // no signal: gpsTick says it
 stopNavigation();$('navStatus').textContent='GPS non autorizzato';toast('GPS non autorizzato: '+(err.message||''));
}
function watchWebGps(){
 if(watcher!==null)navigator.geolocation.clearWatch(watcher);
 watcher=navigator.geolocation.watchPosition(onWebFix,onWebFixError,{enableHighAccuracy:true,maximumAge:1000,timeout:15000});
}
function showGpsLost(){
 gpsLost=true;voicePositionOk=false;hideRoadSafety();lastPositionSample=null;
 setDriveTurn('Segnale GPS assente','Annunci sospesi: segui il percorso ufficiale','warning');
 const next=current?.stops?.[nextStopIdx];setDriveStop(next?next.stop.stop_name:current?.stops?.length?words('drive.terminus'):words('drive.onlyGpx'),'');
 $('driveSpeed').hidden=true;$('gpsStatus').textContent='GPS assente';driveNextEvent='';renderDriveStatus();
}
function gpsTick(){
 if(watcher===null||simulation||nativeActive||!navigationFullscreen){clearInterval(gpsTimer);gpsTimer=null;return}
 if(document.hidden)return;
 const quiet=Date.now()-gpsLastAt;
 if(quiet>GPS_ASK_MS&&!gpsAsked){gpsAsked=Date.now();navigator.geolocation.getCurrentPosition(onWebFix,()=>{},{enableHighAccuracy:true,maximumAge:0,timeout:GPS_LOST_MS-GPS_ASK_MS})}
 if(quiet>GPS_LOST_MS){if(!gpsLost)showGpsLost();if(Date.now()-gpsAsked>20000){gpsAsked=0;watchWebGps()}}
}
function startWebGps(){gpsLastAt=Date.now();gpsAsked=0;gpsLost=false;offRouteSaidAt=0;watchWebGps();clearInterval(gpsTimer);gpsTimer=setInterval(gpsTick,1000)}
// Off the official route: said like the iPhone and Android apps, at most every 45 s.
function sayOffRoute(distance){
 if(nativeActive||!(distance>85)||Date.now()-offRouteSaidAt<45000)return;
 offRouteSaidAt=Date.now();voiceQueue=[]; // queued directions refer to a position no longer valid
 enqueueVoice('Sei fuori dal percorso ufficiale. Controlla la posizione sul GPX.','normal',{key:'offroute'});
}
let driveNight=null;
function updateDriveNight(){
 const p=lastFix||{lat:45.4064,lng:11.8768},night=sunBelowHorizon(p.lat,p.lng);
 if(night===driveNight)return;
 driveNight=night;
 $('driveView')?.classList.toggle('drive-night',night);document.body.classList.toggle('drive-night-map',night&&navigationFullscreen);
}
setInterval(()=>{if(navigationFullscreen)updateDriveNight()},60000);
// On-board ticket calculator (polimetriche Busitalia, see tickets.js). It is an
// overlay inside the drive view: navigation, GPS and voice keep running.
let ticketData=null,ticketDataPromise=null,ticketState={route:null,line:-1,from:-1,to:-1};
const TICKET_DATA_URL='fares/polimetriche-padova.json';
// XMLHttpRequest fallback: some WKWebView custom-scheme loads fail with fetch().
function ticketDataXHR(){
 return new Promise((resolve,reject)=>{
  const x=new XMLHttpRequest();x.open('GET',TICKET_DATA_URL);
  x.onload=()=>{try{if(x.status&&x.status!==200)throw Error('HTTP '+x.status);resolve(JSON.parse(x.responseText))}catch(e){reject(e)}};
  x.onerror=()=>reject(Error('rete'));x.send();
 });
}
function loadTicketData(){
 if(ticketData)return Promise.resolve(ticketData);
 if(!ticketDataPromise)ticketDataPromise=(globalThis.DataStore?DataStore.get(TICKET_DATA_URL):fetch(TICKET_DATA_URL)
  .then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()}))
  .catch(()=>ticketDataXHR())
  .then(d=>{if(!Array.isArray(d?.lines)||!d.labels)throw Error('formato non valido');ticketData=d;if(typeof refreshReadySummary==='function')refreshReadySummary();return d})
  .catch(e=>{ticketDataPromise=null;console.info('Polimetriche non disponibili',e.message);return null});
 return ticketDataPromise;
}
function ticketOption(value,text){const o=document.createElement('option');o.value=String(value);o.textContent=text;return o}
function renderTicketLines(){
 const select=$('ticketLine'),data=ticketData;select.replaceChildren();
 if(!data){select.append(ticketOption(-1,'Polimetriche non disponibili'));select.disabled=true;return}
 select.disabled=false;
 const suggested=Tickets.suggestedLines(data,current?.academy);
 if(ticketState.line<0)select.append(ticketOption(-1,'Scegli la linea'));
 const add=(parent,i)=>parent.append(ticketOption(i,Tickets.lineLabel(data.lines[i])));
 if(suggested.length){
  const group=document.createElement('optgroup');group.label='Linea in corso';suggested.forEach(i=>add(group,i));select.append(group);
  const rest=document.createElement('optgroup');rest.label='Altre linee';data.lines.forEach((_,i)=>{if(!suggested.includes(i))add(rest,i)});select.append(rest);
 }else data.lines.forEach((_,i)=>add(select,i));
 select.value=String(ticketState.line);
}
function renderTicketStops(){
 const line=ticketData?.lines[ticketState.line];
 for(const [id,key,empty] of [['ticketFrom','from','Scegli la salita'],['ticketTo','to','Scegli la discesa']]){
  const select=$(id);select.replaceChildren();select.disabled=!line;
  if(!line){select.append(ticketOption(-1,'—'));continue}
  if(ticketState[key]<0)select.append(ticketOption(-1,empty));
  line.stops.forEach((s,i)=>select.append(ticketOption(i,(i+1)+' · '+s[0])));
  select.value=String(ticketState[key]);
 }
 renderTicketResult();
}
function renderTicketResult(){
 const out=$('ticketResult'),line=ticketData?.lines[ticketState.line];
 let text='',empty=true,note='';
 if(!ticketData)text='Polimetriche non disponibili: controlla la connessione e riprova';
 else if(!line)text='Scegli la linea della polimetrica';
 else if(ticketState.from<0)text='Scegli la salita';
 else if(ticketState.to<0)text='Scegli la discesa';
 else{const f=Tickets.fare(ticketData,line,ticketState.from,ticketState.to);text=f?.text||ticketData.labels[''];empty=!f||f.code==='';note=f?.note||''}
 out.textContent=text;out.dataset.empty=empty?'yes':'no';
 $('ticketFareNote').textContent=note;$('ticketFareNote').hidden=!note;
}
async function openTicketSheet(){
 const sheet=$('ticketSheet');
 closeDriveStops();globalThis.Passeggeri?.close();sheet.hidden=false;$('ticketButton').setAttribute('aria-expanded','true');scheduleDriveLayout();
 $('ticketResult').textContent='Caricamento polimetriche…';$('ticketResult').dataset.empty='yes';
 const data=await loadTicketData();
 if(sheet.hidden)return;
 const route=current?.academy||null;
 if(data&&ticketState.route!==route){
  const suggested=Tickets.suggestedLines(data,route);
  ticketState={route,line:suggested.length?suggested[0]:-1,from:-1,to:-1};
 }
 // Boarding stop: the fare node nearest to the bus, every time the sheet opens.
 const line=data?.lines[ticketState.line];
 if(line&&lastFix){const near=Tickets.nearestStop(line,lastFix.lat,lastFix.lng);if(near>=0){ticketState.from=near;if(ticketState.to===near)ticketState.to=-1}}
 renderTicketLines();renderTicketStops();
}
function closeTicketSheet(){$('ticketSheet').hidden=true;$('ticketButton').setAttribute('aria-expanded','false')}
// "Fermate" (ui.js, list by town) and the ticket sheet: one of the two at a time.
function closeDriveStops(){globalThis.LineaUI?.closeStopsSheet?.()}
$('ticketButton').addEventListener('click',()=>{$('ticketSheet').hidden?openTicketSheet():closeTicketSheet()});
$('ticketClose').addEventListener('click',closeTicketSheet);
$('ticketLine').addEventListener('change',e=>{
 ticketState.line=Number(e.target.value);ticketState.from=-1;ticketState.to=-1;
 const line=ticketData?.lines[ticketState.line];
 if(line&&lastFix)ticketState.from=Tickets.nearestStop(line,lastFix.lat,lastFix.lng);
 renderTicketLines();renderTicketStops();
});
$('ticketFrom').addEventListener('change',e=>{ticketState.from=Number(e.target.value);renderTicketStops()});
$('ticketTo').addEventListener('change',e=>{ticketState.to=Number(e.target.value);renderTicketStops()});
/** Same data for the native drive screens (iOS and Android). */
function nativeTicketPayload(){
 // Without data the native app reads its bundled copy and suggests the line itself.
 if(!ticketData)return null;
 return {labels:ticketData.labels,notes:ticketData.notes||{},lines:ticketData.lines.map(l=>({code:l.code,title:l.title,stops:l.stops,fares:l.fares})),suggested:Tickets.suggestedLines(ticketData,current?.academy)};
}
function renderDriveVoiceButton(){
 const on=$('voiceToggle').checked,b=$('driveVoiceToggle');
 b.innerHTML=on?DRIVE_ICONS.speaker:DRIVE_ICONS.speakerOff;b.setAttribute('aria-pressed',String(on));
}
// Reads the safe-area insets, which CSS exposes only through env().
function driveSafeArea(){
 const c=getComputedStyle($('driveSafeProbe'));
 return {top:parseFloat(c.paddingTop)||0,right:parseFloat(c.paddingRight)||0,bottom:parseFloat(c.paddingBottom)||0,left:parseFloat(c.paddingLeft)||0};
}
// Like the iOS app: the vehicle sits at 75 % of the free map area between the
// panels (right of the panel column in landscape), so more road ahead is visible.
// The Leaflet map is enlarged so that its centre - followed fix and rotation pivot -
// lands exactly there.
const DRIVE_POSITION_ANCHOR=.75;
function layoutDriveView(){
 driveLayoutFrame=0;
 if(!navigationFullscreen)return;
 const wrap=document.querySelector('.map-wrap'),W=wrap.clientWidth,H=wrap.clientHeight;
 if(!W||!H)return;
 const safe=driveSafeArea(),landscape=W>H,top=$('driveTop'),bottom=$('driveBottom'),tools=$('driveTools');
 const topBottom=top.offsetTop+top.offsetHeight;
 bottom.style.maxHeight=Math.max(120,landscape?H-safe.bottom-8-(topBottom+8):Math.min(.48*(H-safe.top-safe.bottom),H-safe.bottom-8-(topBottom+60)))+'px';
 const bottomTop=bottom.offsetTop;
 tools.style.bottom=landscape?'':(H-bottomTop+9)+'px';tools.dataset.placed='yes';
 const ticketTools=$('driveTicketTools'),sheet=$('ticketSheet'),toolsBottom=landscape?'':(H-bottomTop+9)+'px';
 const column=landscape?(top.offsetLeft+top.offsetWidth+12)+'px':'';
 ticketTools.style.bottom=toolsBottom;ticketTools.style.left=column;ticketTools.dataset.placed='yes';
 // Above the speed/compass row when it fits, otherwise over the stop panel
 // (the instruction panel stays visible: guidance goes on underneath).
 const above=bottomTop-9-(topBottom+8),fits=landscape||above>=260;
 for(const el of [sheet]){
  el.style.left=column;
  el.style.bottom=landscape?'':fits?toolsBottom:(safe.bottom+8)+'px';
  el.style.maxHeight=landscape?'':Math.max(160,fits?above:H-safe.bottom-8-(topBottom+8))+'px';}
 const view=landscape?{left:top.offsetLeft+top.offsetWidth+8,top:safe.top+8,right:W-safe.right-8,bottom:H-safe.bottom-8}
  :{left:safe.left+8,top:topBottom+8,right:W-safe.right-8,bottom:bottomTop-8};
 const ax=(view.left+view.right)/2,ay=view.top+Math.max(0,view.bottom-view.top)*DRIVE_POSITION_ANCHOR;
 wrap.style.setProperty('--nav-anchor-x',ax+'px');wrap.style.setProperty('--nav-anchor-y',ay+'px');
 wrap.style.setProperty('--drive-top-bottom',topBottom+'px');
 const w=Math.ceil(2*Math.max(ax,W-ax)),h=Math.ceil(2*Math.max(ay,H-ay));
 const box=[Math.round(ax-w/2),Math.round(ay-h/2),w,h].join();
 if(box===driveMapBox)return;
 driveMapBox=box;
 Object.assign($('map').style,{position:'absolute',inset:'auto',left:Math.round(ax-w/2)+'px',top:Math.round(ay-h/2)+'px',width:w+'px',height:h+'px'});
 map.invalidateSize({pan:false});
 if(lastCameraPoint)map.setView([lastCameraPoint.lat,lastCameraPoint.lng],map.getZoom(),{animate:false});
}
function scheduleDriveLayout(){if(!driveLayoutFrame)driveLayoutFrame=requestAnimationFrame(layoutDriveView)}
function resetDriveMapBox(){driveMapBox='';delete $('driveTools').dataset.placed;delete $('driveTicketTools').dataset.placed;const el=$('map');['position','inset','left','top','width','height'].forEach(k=>el.style[k]='')}
if(window.ResizeObserver){const ro=new ResizeObserver(scheduleDriveLayout);['driveTop','driveBottom'].forEach(id=>$(id)&&ro.observe($(id)))}
addEventListener('resize',scheduleDriveLayout);
window.visualViewport?.addEventListener('resize',scheduleDriveLayout);
if(window.MutationObserver&&$('gpsStatus'))new MutationObserver(renderDriveStatus).observe($('gpsStatus'),{childList:true,characterData:true,subtree:true});
// Safari: keep the screen on while driving (locked screen pauses GPS and speech).
async function keepScreenOn(){
 if(!navigationFullscreen||!('wakeLock'in navigator)||wakeLock)return;
 try{wakeLock=await navigator.wakeLock.request('screen');wakeLock.addEventListener('release',()=>{wakeLock=null})}catch(e){console.info('Wake lock non disponibile',e.message)}
}
function releaseScreen(){try{wakeLock?.release()}catch(e){}wakeLock=null}
// Top-panel speaker, like the iOS repeat button. Being a tap, it also
// re-enables speech on Safari after the app was in the background.
function repeatNavigationInstruction(){
 if(nativeActive){nativePost({type:'testVoice'});return}
 if(!$('voiceToggle').checked){setVoiceStatus('Annunci disattivati: tocca l’altoparlante in basso');return}
 resetVoiceGuidance();primeSpeech();
 if(!setupVoice()||!current)return;
 const along=voiceAlong??lastAlong,stops=current.stops||[];
 const stopAt=nextStopIdx<stops.length?current.offsets[nextStopIdx]:Infinity;
 const covered=current.guidanceCoverage?.ranges?.find(r=>along>=r[0]&&along<=r[1]);
 const turn=turns.find(t=>t.verifiedRoad&&t.at>along+5&&(!current.guidanceCoverage||covered&&t.at<=covered[1]));
 let message='Segui il percorso ufficiale.';
 if(turn&&turn.at<stopAt){const d=turn.at-along;message=d>20?'Tra circa '+speechDistance(d)+', '+turnSpeechLabel(turn)+'.':turn.text.replace(/[.!?\s]+$/,'')+'.'}
 else if(nextStopIdx<stops.length)message='Prossima fermata: '+stops[nextStopIdx].stop.stop_name+'.';
 enqueueVoice(message,'normal',{key:'manual'});
}
function turnSpeechLabel(turn){const t=turn.text.replace(/[.!?\s]+$/,'');return t.charAt(0).toLowerCase()+t.slice(1)}
// Safari speaks only if the first utterance starts inside a tap: call this
// synchronously in the tap handler, before any await.
function primeSpeech(){
 if(nativeMode||window.LineaPilotAndroid||!('speechSynthesis'in window))return;
 playThroughSilentSwitch();
 try{const u=new SpeechSynthesisUtterance(' ');u.volume=0;u.lang='it-IT';speechSynthesis.speak(u)}catch(e){console.warn(e)}
}
// iPhone: with the ring/silent switch on, Safari mutes speech of web pages
// ("ambient" audio). A "playback" audio session (Safari 16.4+) and, for older
// iOS, a short silent clip played inside the tap switch the page to media audio,
// which the switch does not mute - like the native app's AVAudioSession(.playback).
const isAppleTouchDevice=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
let silentClipUrl=null;
function silentClip(){
 if(silentClipUrl)return silentClipUrl;
 const samples=800,bytes=new Uint8Array(44+samples),view=new DataView(bytes.buffer);
 const text=(at,value)=>[...value].forEach((c,i)=>bytes[at+i]=c.charCodeAt(0));
 text(0,'RIFF');view.setUint32(4,36+samples,true);text(8,'WAVEfmt ');view.setUint32(16,16,true);
 view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,8000,true);view.setUint32(28,8000,true);
 view.setUint16(32,1,true);view.setUint16(34,8,true);text(36,'data');view.setUint32(40,samples,true);
 bytes.fill(128,44); // 0.1 s of 8-bit silence
 let binary='';bytes.forEach(b=>binary+=String.fromCharCode(b));
 return silentClipUrl='data:audio/wav;base64,'+btoa(binary);
}
function setAudioSessionType(type){try{if(navigator.audioSession&&navigator.audioSession.type!==type)navigator.audioSession.type=type}catch(e){console.warn('Audio session',e)}}
function playThroughSilentSwitch(){
 setAudioSessionType('playback');
 if(!isAppleTouchDevice)return;
 try{const clip=new Audio(silentClip());clip.setAttribute('playsinline','');clip.volume=0;const played=clip.play();played?.catch?.(()=>{})}catch(e){console.warn(e)}
}
function enterNavigationView(){
 navigationFullscreen=true;
 document.body.classList.add('navigating');
 $('driveView').hidden=false;
 stopDelaySec=null;departureMeasured=false;driveNight=null;updateDriveNight();closeDriveStops();$('driveEndConfirm').hidden=true;
 driveNorthUp=false;$('driveCompass').setAttribute('aria-pressed','false');
 renderDriveVoiceButton();
 refreshRouteSwitch();
 const info=routeInfoText(current?.academy);$('driveRouteInfo').textContent=info;$('driveRouteInfo').hidden=!info;
 const verified=turns.some(t=>t.verifiedRoad);
 setDriveTurn(words('drive.wait'),verified?words('drive.follow'):words('drive.noTurns'),'up');
 setDriveStop(current?.stops?.[0]?.stop?.stop_name||words('drive.onlyGpx'),'');
 $('followToggle').checked=true;
 // Keep the map locked to the route while driving. No free dragging that
 // leaves the position icon away from the map's tracked center.
 map.dragging.disable();
 $('navigationPosition').hidden=true;
 refreshStopVoiceAvailability();
 keepScreenOn();
 setVoiceStatus('Voce in attesa');
 if(locationMarker)locationMarker.setStyle({opacity:0,fillOpacity:0});
 if(accuracyCircle&&map.hasLayer(accuracyCircle))map.removeLayer(accuracyCircle);
 globalThis.Passeggeri?.enter();resetDriveMapBox();scheduleDriveLayout();/* Await first reliable GPS fix before centring; avoid jumping to the GPX origin. */
}
function leaveNavigationView(){
 if(!navigationFullscreen)return;
 resetRouteSplit();
 navigationFullscreen=false;globalThis.Passeggeri?.leave();document.body.classList.remove('navigating','drive-night-map');closeDriveStops();$('driveEndConfirm').hidden=true;
 closeTicketSheet();$('driveView').hidden=true;resetDriveMapBox();releaseScreen();setAudioSessionType('auto');lastNavHeading=null;lastCameraAt=0;lastCameraPoint=null;driveNextEvent='';routeTracker=null;lastMatchedAt=0;hasMatchedFix=false;recoveryCandidate=null;
 $('navigationPosition').hidden=true;
 map.dragging.enable();
 if(locationMarker)locationMarker.setStyle({opacity:1,fillOpacity:1});
 if(accuracyCircle&&!map.hasLayer(accuracyCircle))accuracyCircle.addTo(map);
 if(typeof map.setHeading==='function')map.setHeading(null);
 if(typeof map.stopHeadingUp==='function')map.stopHeadingUp();
 if(typeof map.setBearing==='function')map.setBearing(0);
 requestAnimationFrame(()=>{map.invalidateSize({pan:false});if(lineLayer&&lineLayer.getBounds().isValid())fitWebBounds(lineLayer.getBounds(),{padding:[40,40]});});
}
// While driving the part already driven is drawn faint and below the part still to drive,
// so a line that passes twice on the same road shows where to go next.
let doneLayer=null,splitAt=-1;
function splitWebRoute(along){
 if(!lineLayer||!current?.points?.length||!Number.isFinite(along)||Math.abs(along-splitAt)<15)return;
 const pts=current.points,ds=current.dists,total=ds.at(-1)||0,at=Math.max(0,Math.min(total,along));
 let i=1;while(i<ds.length-1&&ds[i]<at)i++;
 const cut=pointAt(pts,ds,at),ll=p=>[p.lat,p.lng];
 const done=[...pts.slice(0,i).map(ll),ll(cut)],todo=[ll(cut),...pts.slice(i).map(ll)];
 if(!doneLayer)doneLayer=L.polyline([],{color:lineLayer.options.color,weight:6,opacity:.22,interactive:false}).addTo(map);
 doneLayer.setLatLngs(at>0?done:[]);lineLayer.setLatLngs(todo);lineLayer.bringToFront();splitAt=at;
 drawWebArrows(at);
}
function resetRouteSplit(){
 if(doneLayer){map.removeLayer(doneLayer);doneLayer=null}
 if(lineLayer&&splitAt>=0&&current?.points)lineLayer.setLatLngs(current.points.map(p=>[p.lat,p.lng]));
 if(splitAt>=0)drawWebArrows(null);
 splitAt=-1;
}
// White arrows where the GPX runs twice over the same road and then splits (route-arrows.js):
// in the preview on the branches used once, while driving only around the next fork,
// in the direction to follow and never on the part already driven.
let arrowLayer=null,arrowList=[],arrowPoints=null;
function routeArrows(){
 if(!current?.points?.length||!globalThis.RouteArrows)return [];
 if(arrowPoints!==current.points){
  arrowPoints=current.points;
  try{arrowList=RouteArrows.arrows(current.points.map(p=>[p.lat,p.lng]),current.dists)}catch(e){arrowList=[]}
 }
 return arrowList;
}
function clearWebArrows(){if(arrowLayer){map.removeLayer(arrowLayer);arrowLayer=null}}
function drawWebArrows(along){
 clearWebArrows();
 if(!lineLayer||!globalThis.RouteArrows)return;
 const list=RouteArrows.visible(routeArrows(),along);if(!list.length)return;
 const chevron='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10.5 8 6.5l4 4"/></svg>';
 arrowLayer=L.layerGroup(list.map(a=>L.marker([a[0],a[1]],{interactive:false,keyboard:false,
  icon:L.divIcon({className:'route-arrow',html:'<span style="--b:'+a[2]+'deg">'+chevron+'</span>',iconSize:[18,18],iconAnchor:[9,9]})}))).addTo(map);
 syncArrowBearing();
}
// Arrows are drawn upright on the screen: turn them by the map rotation too.
function syncArrowBearing(){
 const b=typeof map.getBearing==='function'?+map.getBearing()||0:0;
 map.getContainer().style.setProperty('--map-bearing',b+'deg');
}
map.on('rotate',syncArrowBearing);
function headingFromGPX(points,dists,along){
 // Sample over a longer section of the official route, instead of its
 // small GPS bends or noisy device compass values.
 const total=dists.at(-1)||0;
 const begin=Math.max(0,along-35),end=Math.min(total,along+105);
 if(end-begin<15)return null;
 const a=pointAt(points,dists,begin),b=pointAt(points,dists,end);
 if(metres(a,b)<18)return null; // avoid bearing from near-repeated/loop geometry
 return (bearing(a,b)+360)%360;
}
function updateNavigationHeading(points,dists,along){
 if(!navigationFullscreen)return;
 // Academy geometry is the authority. GPS heading is intentionally ignored:
 // phone magnetometers and GPS bearings fluctuate too much while driving slowly.
 const target=headingFromGPX(points,dists,along);
 if(target===null)return;
 if(lastNavHeading===null)lastNavHeading=target;
 else{
  const diff=((target-lastNavHeading+540)%360)-180;
  if(Math.abs(diff)<12)return; // dead zone: don't rotate for minor route bends
  const step=Math.max(-12,Math.min(12,diff*.22));
  lastNavHeading=(lastNavHeading+step+360)%360;
 }
 applyDriveHeading();
}
// Heading-up like the iOS app; the compass button switches to north-up and back.
function applyDriveHeading(){
 const heading=driveNorthUp||lastNavHeading===null?0:lastNavHeading;
 if(typeof map.setHeading==='function')map.setHeading(heading,{ease:0.12,deadzone:2});
 else if(typeof map.setBearing==='function')map.setBearing(-heading);
 $('driveNeedle')?.setAttribute('transform','rotate('+(-heading)+' 18 18)');
 syncArrowBearing();
 // The arrow keeps pointing along the road when the map is north-up.
 const arrow=$('navigationPosition').querySelector('svg');
 if(arrow)arrow.style.transform=driveNorthUp&&lastNavHeading!==null?'rotate('+lastNavHeading+'deg)':'';
}
// Real GPS: the same tracker as the iOS and Android apps (gpx-tracker.js, verified on the
// shared cases of tests/fixtures/tracker-cases.json). The simulation keeps the window below.
let routeTracker=null,routeTrackerTime=0;
function trackerMatch(p,points,speed,accuracy){
 if(!routeTracker||routeTracker.source!==points){
  try{routeTracker=new GPXTracker(points.map(q=>[q.lat,q.lng]));routeTracker.source=points}catch(e){routeTracker=null;return null}
 }
 const now=Math.max(performance.now()/1000,routeTrackerTime+.001);routeTrackerTime=now;
 const hit=routeTracker.update([p.lat,p.lng],Math.max(0,speed||0),now,Math.max(0,Math.min(65,accuracy||0)));
 if(hit)return {along:hit.along,d:hit.distance,fromTracker:true};
 const g=routeTracker.project([p.lat,p.lng]);
 // over 85 m from the GPX: off the route (same limit as the phones); else realigning
 return g.distance>85?{along:g.along,d:g.distance,offRoute:true}:{along:g.along,d:g.distance,recovering:true};
}
function stableRouteMatch(p,points,dists,speed,isDemo,accuracy=0){
 if(!isDemo&&globalThis.GPXTracker&&!globalThis.LINEAPILOT_OLD_MATCH){const m=trackerMatch(p,points,speed,accuracy);if(m){hasMatchedFix=true;return m}}
 const now=Date.now(),global=nearestOnShape(p,points,dists);
 // True off-route must be evaluated globally before accepting any local projection.
 if(global.d>180){recoveryCandidate=null;return {...global,offRoute:true}}
 if(!hasMatchedFix){
  if(global.d>140)return {...global,offRoute:global.d>180,waiting:true};
  hasMatchedFix=true;lastMatchedAt=now;recoveryCandidate=null;
  return global;
 }
 const elapsed=Math.max(.5,Math.min(15,(now-lastMatchedAt)/1000));
 lastMatchedAt=now;
 // GPS fixes can be seconds apart, especially on iOS. A fixed 220-metre
 // search window otherwise traps the vehicle behind forever.
 const maxProgress=isDemo?110:Math.max(90,Math.min(320,Math.max(speed,5)*elapsed*2.4+65));
 const minAlong=Math.max(0,lastAlong-55),maxAlong=Math.min(dists.at(-1)||0,lastAlong+maxProgress);
 const i0=dists.findIndex(d=>d>=minAlong),i1=dists.findIndex(d=>d>=maxAlong);
 const start=Math.max(0,(i0<0?points.length-2:i0)-2);
 const end=Math.min(points.length-1,Math.max(start+1,(i1<0?points.length-1:i1)+2));
 const local=nearestOnShape(p,points,dists,start,end);
 if(local.d<=Math.max(95,Math.min(145,global.d+30))&&local.along>=lastAlong-75){
  recoveryCandidate=null;
  return local;
 }
 // Only the distance to the WHOLE GPX proves a real route deviation.
 // Being outside a narrow progress window is not "GPS lontano dal tracciato".
 if(global.d<=125&&global.along>=lastAlong-70){
  const old=recoveryCandidate;
  const consecutive=old&&now-old.at<20000&&Math.abs(global.along-old.along)<Math.max(180,speed*elapsed*3+75);
  recoveryCandidate={along:global.along,at:now,count:consecutive?old.count+1:1};
  if(recoveryCandidate.count>=2){
   recoveryCandidate=null;
   return {...global,reacquired:true};
  }
  // Hold turns and stop progression until two consistent fixes agree.
  return {d:global.d,along:lastAlong,idx:global.idx,recovering:true};
 }
 recoveryCandidate=null;
 if(global.d<=180){
  return {d:global.d,along:lastAlong,idx:global.idx,recovering:true};
 }
 return {d:global.d,along:lastAlong,idx:global.idx,offRoute:true};
}
function followStableCamera(position,isDemo=false,force=false){
 if(!navigationFullscreen||!position)return;
 // The camera follows the actual GPS fix. Compare against the position
 // LAST RENDERED on the map, not the last raw fix: small movements accumulate.
 const fix={lat:position.lat,lng:position.lng};
 if(!Number.isFinite(fix.lat)||!Number.isFinite(fix.lng))return;
 if(!lastCameraPoint){
  map.setView([fix.lat,fix.lng],Math.max(16,map.getZoom()),{animate:false});
  lastCameraPoint=fix;
 }else if(force||metres(lastCameraPoint,fix)>=3){
  map.panTo([fix.lat,fix.lng],{animate:false});
  lastCameraPoint=fix;
 }
 $('navigationPosition').hidden=false;
}
function recenterOnRealGPS(){
 // The location button must NEVER recenter on the GPX projection.
 // Live geolocation is authoritative for the user's actual position.
 if(nativeMode&&nativeActive){if(realGpsFix){const p=realGpsFix;lastCameraPoint=null;followStableCamera(p,false,true)}else toast('In attesa del primo GPS nativo');return}
 if(realGpsFix&&Date.now()-realGpsFixAt<10000){
  const fix=realGpsFix;
  if(navigationFullscreen){
   lastCameraPoint=null;
   followStableCamera(fix,false,true);
  }else map.setView([fix.lat,fix.lng],16,{animate:false});
  toast('Mappa centrata sulla tua posizione GPS');
  return;
 }
 if(!('geolocation' in navigator)){
  toast('GPS non disponibile su questo dispositivo');return;
 }
 toast('Ricerca della posizione GPS…');
 navigator.geolocation.getCurrentPosition(pos=>{
  const c=pos.coords;
  if(!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude)||c.accuracy>120){
   toast('Posizione GPS troppo imprecisa, riprova');return;
  }
  realGpsFix={lat:c.latitude,lng:c.longitude};realGpsFixAt=Date.now();
  if(navigationFullscreen){lastCameraPoint=null;followStableCamera(realGpsFix,false,true)}
  else map.setView([c.latitude,c.longitude],16,{animate:false});
  toast('Mappa centrata sulla tua posizione GPS');
 },err=>toast('Impossibile trovare la posizione GPS: '+err.message),
 {enableHighAccuracy:true,maximumAge:2000,timeout:12000});
}
// "Termina corsa" asks first (same words as iOS and Android): a tap by mistake must not end the navigation.
function endNavigationNow(){$('driveEndConfirm').hidden=true;stopNavigation();$('navStatus').textContent='Navigazione terminata'}
$('exitNavigation').addEventListener('click',()=>{$('driveEndConfirm').hidden=false;$('driveEndYes').focus()});
$('driveEndNo').addEventListener('click',()=>{$('driveEndConfirm').hidden=true;$('exitNavigation').focus()});
$('driveEndYes').addEventListener('click',endNavigationNow);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&navigationFullscreen){stopNavigation();$('navStatus').textContent='Navigazione terminata'}});


// Category counts come from academy-evidence.json (scripts/import_mappe.py).
const ACADEMY_CATEGORY_ORDER=['Extraurbano','Colli','Urbano','Navette Concerti','Padova Marathon'];
const ACADEMY_DOCUMENTS={
  'Turni Invernali':{'Feriale':['1 FERIALE dal 02_11_2026 - _27-5.pdf'],'Sabato':['2 SABATO  anno scolastico 2026 - _27-2.pdf'],'Festivo':['3 FESTIVO EXTRAURBANO anno scolastico 2026 - _27-1.pdf']},
  'Indicatori di percorso':{'Colli':['Linee Colli.pdf'],'Extraurbano':['Linee Extraurbanee.pdf'],'Urbano':['Linee Urbane.pdf']}
};
const sortIt=(a,b)=>String(a).localeCompare(String(b),'it',{numeric:true,sensitivity:'base'});
function academyGroupName(r){return String(r.line||'Altri percorsi').trim();}
// Market-day detours: the folder ("…/DEVIAZIONI MERCATALI/VENERDÌ/…") gives the day.
function academyMarketDay(route){
 // (also from the folder name, scripts/build_catalog.py)
 return route?._evidence?.marketDay||'';
}
// Town and hours of the market from the folder name: "PIAZZOLA (fino alle ore 15)" → "Piazzola, fino alle ore 15".
function academyMarketPlace(route){
 const place=String(route?._evidence?.marketPlace||'').trim();
 if(!place)return '';
 const m=/^(.*?)\s*\(([^)]*)\)\s*$/.exec(place),town=(m?m[1]:place).toLocaleLowerCase('it').replace(/(^|[\s.'’-])(\p{L})/gu,(x,a,b)=>a+b.toLocaleUpperCase('it'));
 const hours=m?m[2].trim():'';
 return town+(hours?', '+(/^\d/.test(hours)?'ore '+hours.replace('-','–'):hours):'');
}
function academyLineLabel(route){const day=academyMarketDay(route);return academyGroupName(route)+(day?' ('+day+')':'')}
// Files with the same ordered coordinates (evidence.sameGeometryAs): keep the
// source IDs and group only the picker options.
let ACADEMY_ROUTE_ALIASES=new Map();
function academyRouteChoices(routes,query){
 const normalize=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('it');
 const groups=new Map(),titles=new Map();
 for(const route of routes){
  const id=ACADEMY_ROUTE_ALIASES.get(route.id)??route.id;
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(route);
  if(id!==route.id)continue;
  const title=normalize(route.name);
  if(!titles.has(title))titles.set(title,[]);
  titles.get(title).push(route);
 }
 const choices=[];
 for(const [id,group] of groups){
  const route=group.find(r=>r.id===id)??group[0];
  if(query&&!group.some(r=>normalize([r.name,r.variant,r.filename].join(' ')).includes(query)))continue;
  const homonyms=titles.get(normalize(route.name))??[];
  const code=String(route.variant??'').trim();
  const distinctCode=code&&homonyms.filter(r=>normalize(r.variant)===normalize(code)).length===1;
  const label=homonyms.length<=1?route.name:route.name+(distinctCode?' · cod. '+code:' · GPX '+route.id);
  const day=academyMarketDay(route),place=academyMarketPlace(route);
  choices.push([String(route.id),day?label+' · '+day+(place?' · '+place:''):label]);
 }
 return choices.sort((a,b)=>sortIt(a[1],b[1]));
}
async function loadAcademy(){try{
 let index=null;
 await Catalog.load(DataStore,(found,routes)=>{
  index=found;academy=routes;
  ACADEMY_ROUTE_ALIASES=new Map(routes.filter(r=>Number.isInteger(r._evidence?.sameGeometryAs)).map(r=>[r.id,r._evidence.sameGeometryAs]));
  const categories=Object.keys(index.categories).sort((a,b)=>(ACADEMY_CATEGORY_ORDER.indexOf(a)+1||99)-(ACADEMY_CATEGORY_ORDER.indexOf(b)+1||99)),select=$('academyCategory');
  for(const category of categories)if(![...select.options].some(o=>o.value===category))select.add(new Option(category,category));
  $('officialInfo').textContent='Seleziona categoria, linea e variante.';
  // Lists and searches work already; the lines on the map a moment later.
  if(!$('academyRoute').value)filterAcademy();
  if($('academySearch')?.value&&typeof renderAcademySearch==='function')renderAcademySearch();
  globalThis.LineaUI?.refresh?.();
 });
 if($('academyRoute').value&&!current)onAcademySelected();
 if(typeof renderDetourList==='function')renderDetourList();
}catch(e){console.error(e);$('academyCount').textContent='Catalogo GPX non disponibile';$('officialInfo').textContent='Errore caricamento GPX: '+e.message;
 // No data yet and no network (first opening): try again when the connection is back.
 addEventListener('online',()=>loadAcademy(),{once:true})}}
function filterAcademy(){
 const category=$('academyCategory').value;
 const previousLine=$('academyLine').value;
 selectedOfficial=null;
 if(!category){
  setOptions($('academyLine'),[],'Scegli prima la categoria…');
  setOptions($('academyRoute'),[],'Scegli prima la linea…');
  $('academyCount').textContent=academy.filter(r=>!ACADEMY_ROUTE_ALIASES.has(r.id)).length+' percorsi GPX disponibili · seleziona una categoria';
  onAcademySelected();return;
 }
 if(ACADEMY_DOCUMENTS[category]){
  const groups=Object.keys(ACADEMY_DOCUMENTS[category]).sort(sortIt);
  setOptions($('academyLine'),groups.map(g=>[g,g]),'Scegli gruppo…');
  if(groups.includes(previousLine))$('academyLine').value=previousLine;
  filterAcademyRoutes();return;
 }
 const paths=academy.filter(r=>r.category===category&&!ACADEMY_ROUTE_ALIASES.has(r.id));
 const groups=[...new Set(paths.map(academyGroupName))].sort(sortIt);
 setOptions($('academyLine'),groups.map(g=>[g,g+' ('+paths.filter(r=>academyGroupName(r)===g).length+')']),'Scegli linea…');
 if(groups.includes(previousLine))$('academyLine').value=previousLine;
 filterAcademyRoutes();
}
function filterAcademyRoutes(){
 const cat=$('academyCategory').value,line=$('academyLine').value;
 const previous=$('academyRoute').value;
 const paths=academy.filter(r=>r.category===cat);
 if(!line){setOptions($('academyRoute'),[],'Scegli prima la linea…');$('academyCount').textContent=paths.filter(r=>!ACADEMY_ROUTE_ALIASES.has(r.id)).length+' percorsi nella categoria';onAcademySelected();return;}
 if(ACADEMY_DOCUMENTS[cat]){
  const docs=ACADEMY_DOCUMENTS[cat][line]||[];
  setOptions($('academyRoute'),docs.map(d=>[d,d]),'Scegli documento…');
  if(docs.includes(previous))$('academyRoute').value=previous;
  $('academyCount').textContent=docs.length+' documento/i PDF · non sono GPX';
  onAcademySelected();return;
 }
 const choices=academyRouteChoices(paths.filter(r=>academyGroupName(r)===line),'');
 setOptions($('academyRoute'),choices,'Scegli percorso…');
 const selected=String(ACADEMY_ROUTE_ALIASES.get(Number(previous))??previous);
 if(choices.some(([id])=>id===selected))$('academyRoute').value=selected;
 $('academyCount').textContent=choices.length+' percorsi trovati in '+cat+' / '+line+' (nessun limite ai risultati)';
 onAcademySelected();
}
let academyGtfsMatches=new Map();
function resetAcademyGtfs(){
 $('confirmStopProposal').checked=false;$('confirmStopProposalLabel').hidden=true;
 academyGtfsMatches=new Map();$('academyDiff').hidden=true;$('academyDiffList').replaceChildren();
 $('academyVariantPreview').hidden=true;$('academyVariantPreview').replaceChildren();
 setOptions($('academyGtfsTrip'),[],'Nessuna corsa verificata');
 $('findGtfsAcademy').disabled=!selectedOfficial||!feed;
 $('mergeOfficial').disabled=true;
 $('academyGtfsStatus').textContent=feed?'Seleziona un GPX e cerca le corse GTFS compatibili.':'Le fermate Busitalia vengono caricate automaticamente.';
}
function normAcademyCode(s){
 const x=String(s||'').trim().toUpperCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9]/g,'');
 return x.replace(/^U(?=\d)/,'').replace(/^E(?=\d)/,'').replace(/^0+(?=\d)/,'');
}
function academyRouteCodes(r){
 // Line or directory must not override the original Academy name: these are match candidates only.
 const values=[r.line,r.variant,...(r._evidence?.lineAliases||[])];
 if(/^\d+[A-Z]*\b/i.test(r.name||''))values.push(String(r.name).trim().split(/[\s|_-]/)[0]);
 const keys=new Set(values.map(normAcademyCode).filter(Boolean));
 // Variant 10D matches GTFS route 10; "Deviazioni mercatali" may have variant 523.
 for(const v of [...keys])if(/^\d+[A-Z]+$/.test(v))keys.add(v.replace(/[A-Z]+$/,''));
 return keys;
}
function gtfsFitsAcademyCode(r,route){
 const raw=String(route?.route_short_name||'').trim().toUpperCase();
 // GTFS E0092 / E0102 are services 9 / 10 with a numeric suffix, not
 // services 92 / 102. Keep the original zero padding until after parsing.
 if(r.category==='Urbano'&&!raw.startsWith('U'))return false;
 if(r.category==='Extraurbano'&&raw.startsWith('U'))return false;
 if(r.category==='Colli'&&/^[UE]\d/.test(raw))return false;
 const codes=academyRouteCodes(r),family=code=>String(code||'').replace(/^(\d+)[A-Z]+$/,'$1');
 const keys=new Set([...codes].flatMap(c=>[c,family(c)]));
 const parts=raw.split(/[\/;,]+/).flatMap(v=>[v,v.split(/[_-]/)[0]]);
 return parts.some(part=>{
  const numericSuffix=/^E(\d{3})\d$/.exec(part);
  const code=normAcademyCode(numericSuffix?numericSuffix[1]:part);
  return code&&(keys.has(code)||keys.has(family(code)));
 });
}
function timeOfTrip(t){
 const x=feed.timesByTrip.get(t.trip_id)||[];
 return (x[0]?.departure||'—')+' → '+(x.at(-1)?.arrival||'—');
}
// Compare GTFS segments to the Academy polyline, without altering its geometry.
function evaluateGtfsSegment(stops,points,dists){
 const result=RouteStops.match(stops,points,dists);
 if(!result.ok)return null;
 return {...result,first:stops[0].stop,last:stops.at(-1).stop,stops};
}
function candidateGtfsSegments(chosen,pts,dists,broad=false){
 const groups=new Map();
 for(const route of feed.routes){
  if(route._stopAuthority==='supplemental'||String(route.route_type)!=='3')continue;
  const raw=String(route.route_short_name||'').toUpperCase();
  const domain=chosen.category==='Urbano'?raw.startsWith('U'):chosen.category==='Colli'?!/^[UE]\d/.test(raw):!raw.startsWith('U');
  if(!domain||(!broad&&!gtfsFitsAcademyCode(chosen,route)))continue;
  for(const t of feed.tripsByRoute.get(route.route_id)||[]){
   const a=feed.timesByTrip.get(t.trip_id)||[];if(a.length<2)continue;
   const key=t.route_id+'|'+a.map(x=>x.stop?.stop_id||'?').join('|');
   if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);
  }
 }
 const segments=[];
 for(const trips of groups.values()){
  const t=trips[0],ss=(feed.timesByTrip.get(t.trip_id)||[]).filter(x=>x.stop&&Number.isFinite(x.stop.lat)&&Number.isFinite(x.stop.lng));
  const hits=ss.map(x=>RouteStops.projections(x.stop,pts,dists));
  if(broad){
   const near=hits.filter((h,i)=>h.nearest.d<160||(i===0&&RouteStops.distance(ss[i].stop,pts[0])<=250)||(i===ss.length-1&&RouteStops.distance(ss[i].stop,pts.at(-1))<=250));
   if(near.length<2)continue;
   const span=Math.max(...near.map(h=>h.nearest.along))-Math.min(...near.map(h=>h.nearest.along));
   if(span<Math.min(300,(dists.at(-1)||1)*.1))continue;
  }
  const m=evaluateGtfsSegment(ss,pts,dists);
  if(m){segments.push({...m,trip:t,alternatives:trips,association:broad?'geometry-confirmed':'full-sequence',reviewRequired:broad});continue}
  // Subroutes and official detours may omit prefix/suffix or off-GPX stops.
  // Keep ORIGINAL GTFS order/coordinates and record every omitted stop.
  // Such a proposal is explicitly partial; it is never labelled a full trip.
  const retained=ss.filter((x,i)=>hits[i].nearest.d<=100||
   (i===0&&RouteStops.distance(x.stop,pts[0])<=250)||
   (i===ss.length-1&&RouteStops.distance(x.stop,pts.at(-1))<=250));
  if(retained.length<2||retained.length===ss.length)continue;
  const subset=evaluateGtfsSegment(retained,pts,dists);
  if(!subset)continue;
  const positions=retained.map(x=>ss.indexOf(x));
  const continuous=positions.every((n,i)=>i===0||n===positions[i-1]+1);
  segments.push({...subset,trip:t,alternatives:trips,association:continuous?'subsequence':'detour-subset',reviewRequired:true,
   omittedStops:ss.filter(x=>!retained.includes(x)).map(x=>x.stop.stop_name),originalStopCount:ss.length,routeInferred:broad});
 }
 return {segments,groupCount:groups.size};
}
function samePhysicalStop(a,b){
 if(!a||!b||!Number.isFinite(a.lat)||!Number.isFinite(b.lat))return false;
 const distance=metres(a,b);
 if(distance>35)return false;
 const names=[a.stop_name,b.stop_name].map(v=>String(v||'').normalize('NFKD').toUpperCase().replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9]/g,''));
 return (a.stop_id&&a.stop_id===b.stop_id)||(names[0]&&names[0]===names[1]);
}
function stopSequenceKey(stops){return stops.map(x=>[x.stop?.stop_id||'',Math.round(x.stop?.lat*100000||0),Math.round(x.stop?.lng*100000||0)].join(':')).join('|')}
function makeInfoLine(parent,value,strong=false){
 const item=document.createElement('p');item.className='help';item.textContent=value;if(strong)item.style.fontWeight='700';parent.append(item);
}
function describeMatch(x){
 return x.legs.map((l,i)=>{
  const route=feed.routesById.get(l.trip.route_id);
  const first=l.stops[0]?.stop?.stop_name||'?';
  const last=l.stops.at(-1)?.stop?.stop_name||'?';
  return (i+1)+'. '+(route?.route_short_name||'?')+' '+first+' → '+last+' ('+l.stops.length+' fermate)';
 }).join(' | ');
}
function hasStopInSequence(stop,seq){return seq.some(item=>samePhysicalStop(stop,item.stop))}
function variantStopNames(match){
 return (match?.stops||[]).map(x=>x.stop?.stop_name||x.stop?.stop_id||'Fermata senza nome');
}
function variantSignature(match){
 // Different trip IDs and timetables can represent precisely the same stop
 // sequence. Display these once; do not fabricate extra "variants".
 return stopSequenceKey(match.stops);
}
function uniqueAcademyVariants(matches){
 const bySequence=new Map();
 for(const match of matches){
  const key=variantSignature(match),old=bySequence.get(key);
  const rank=x=>x.reviewRequired?1:0;
  if(!old||rank(match)<rank(old)||(rank(match)===rank(old)&&
   ((match.legs.length===1&&old.legs.length>1)||
    (match.legs.length===old.legs.length&&(match.coverage>old.coverage||
     (match.coverage===old.coverage&&match.averageError<old.averageError))))))bySequence.set(key,match);
 }
 return [...bySequence.values()];
}
function variantDistinguishingStops(match,all){
 const other=all.filter(x=>x!==match);
 if(!other.length)return [];
 return match.stops.filter(st=>other.some(alt=>!hasStopInSequence(st.stop,alt.stops)))
  .map(st=>st.stop?.stop_name||st.stop?.stop_id||'Fermata senza nome')
  .filter((name,i,list)=>list.indexOf(name)===i);
}
function variantFriendlyLabel(match,all){
 const names=variantStopNames(match);
 const first=names[0]||'Partenza sconosciuta',last=names.at(-1)||'Destinazione sconosciuta';
 const special=variantDistinguishingStops(match,all).filter(n=>n!==first&&n!==last);
 const marker=special.length?' · via '+special.slice(0,2).join(', '):'';
 const legs=match.reviewRequired?' · '+(match.incompleteRoute?'solo '+Math.round(match.coverage*100)+'% del GPX · ':'')+'verifica variante':match.legs.length>1?' · '+match.legs.length+' corse GTFS concatenate':'';
 return first+' → '+last+marker+' · '+names.length+' fermate'+legs;
}
function updateStopConfirmation(){
 const selected=academyGtfsMatches.get($('academyGtfsTrip').value);
 $('confirmStopProposalLabel').hidden=!selected?.reviewRequired;
 $('mergeOfficial').disabled=!selected||(selected.reviewRequired&&!$('confirmStopProposal').checked);
}
$('confirmStopProposal').addEventListener('change',updateStopConfirmation);
function refreshVariantPreview(){
 $('confirmStopProposal').checked=false;
 updateStopConfirmation();
 const output=$('academyVariantPreview');
 const selected=academyGtfsMatches.get($('academyGtfsTrip').value);
 if(!selected){
  output.hidden=true;
  output.replaceChildren();
  return;
 }
 output.replaceChildren();
 output.hidden=false;
 const all=[...academyGtfsMatches.values()];
 const names=variantStopNames(selected);
 const headline=document.createElement('strong');
 headline.textContent=names[0]+' → '+names.at(-1);
 output.append(headline);
 makeInfoLine(output,names.length+' fermate · '+(selected.legs.length>1?'Attenzione: '+selected.legs.length+' corse GTFS concatenate, non una corsa unica':'Corsa GTFS unica'));
 if(selected.reviewRequired){
  makeInfoLine(output,'Da verificare: '+(selected.association==='detour-subset'?'alcune fermate della corsa GTFS sono fuori da questa variante GPX e sono state escluse.':'sequenza associata per sottotratta, concatenazione o confronto geometrico; non è confermata come corsa completa.'));
  if(selected.omittedStops?.length)makeInfoLine(output,'Fermate GTFS escluse perché fuori GPX: '+selected.omittedStops.join(' · '));
 }
 const unique=variantDistinguishingStops(selected,all);
 if(unique.length)makeInfoLine(output,'Fermate che distinguono questa variante: '+unique.slice(0,8).join(' · ')+(unique.length>8?' · …':''));
 else if(all.length>1)makeInfoLine(output,'Nessuna fermata esclusiva: confronta capolinea e ordine delle fermate.');
 const details=document.createElement('details'),summary=document.createElement('summary');
 summary.textContent='Visualizza tutte le '+names.length+' fermate nell’ordine';
 details.append(summary);
 const ol=document.createElement('ol');ol.className='variant-stops-list';
 names.forEach(name=>{const li=document.createElement('li');li.textContent=name;ol.append(li)});
 details.append(ol);output.append(details);
}
function renderAcademyStopComparison(){
 const panel=$('academyDiff'),root=$('academyDiffList');
 root.replaceChildren();
 const results=[...academyGtfsMatches.entries()];
 panel.hidden=results.length<2;
 if(results.length<2)return;
 const selected=academyGtfsMatches.get($('academyGtfsTrip').value)||results[0][1];
 const all=results.map(([id,x])=>x.stops);
 const common=selected.stops.filter(st=>all.every(seq=>hasStopInSequence(st.stop,seq)));
 makeInfoLine(root,results.length+' varianti geograficamente compatibili. '+common.length+' fermate della variante selezionata risultano comuni a tutte. Questo confronto non certifica le fermate in servizio.',true);
 // Compare each variant against the currently selected sequence, not just total counts.
 for(const [id,x] of results){
  const wrapper=document.createElement('section');wrapper.className='academy-diff-item';
  const title=document.createElement('strong');
  const idx=results.findIndex(([key])=>key===id)+1;
  title.textContent='Variante '+idx+(x===selected?' (selezionata)':'')+' · '+x.stops.length+' fermate';
  wrapper.append(title);
  makeInfoLine(wrapper,describeMatch(x));
  const notInSelected=x.stops.filter(st=>!hasStopInSequence(st.stop,selected.stops));
  const missingFromX=selected.stops.filter(st=>!hasStopInSequence(st.stop,x.stops));
  const shared=x.stops.filter(st=>hasStopInSequence(st.stop,selected.stops)).length;
  if(x===selected){makeInfoLine(wrapper,'Riferimento del confronto: '+shared+' fermate.');}
  else {
   makeInfoLine(wrapper,'In comune con la selezionata: '+shared+' · Solo in questa: '+notInSelected.length+' · Mancanti rispetto alla selezionata: '+missingFromX.length);
   for(const [label,rows] of [['Solo in questa variante',notInSelected],['Presenti nella selezionata ma non in questa',missingFromX]]){
    if(!rows.length)continue;
    const p=document.createElement('p');p.className='help';
    p.textContent=label+': '+rows.map(st=>st.stop?.stop_name||st.stop?.stop_id||'Fermata senza nome').join('; ');
    wrapper.append(p);
   }
  }
  root.append(wrapper);
 }
}
function buildAcademyMatches(chosen,broad=false){
 if(chosen._evidence?.serviceStatus==='out-of-service')return {results:[],segments:0,groupCount:0,outOfService:true};
 const pts=chosen.points.map(([lat,lng])=>({lat,lng})),dists=shapeMetrics(pts),total=dists.at(-1)||1;
 const {segments,groupCount}=candidateGtfsSegments(chosen,pts,dists,broad);
 const results=[],full=x=>x.start<Math.max(700,total*.12)&&x.end>total*.85&&x.span>total*.68;
 for(const x of segments)if(full(x)){
  const match=matchStopsStrict(x.stops,pts,dists);
  if(match.ok)results.push({trip:x.trip,legs:[x],stops:x.stops,averageError:x.meanError,coverage:x.span/total,match,association:x.association,reviewRequired:!!x.reviewRequired,omittedStops:x.omittedStops||[]});
 }
 // Explore up to four segments when a whole Academy route is split into multiple GTFS trips.
 // Never interpolate invented stops and never join geographically disconnected legs.
 const ordered=segments.sort((a,b)=>a.start-b.start||b.end-a.end);
 const seen=new Set();
 let frontier=ordered.filter(x=>x.start<Math.max(700,total*.12)).map(x=>({legs:[x],stops:x.stops,start:x.start,end:x.end,error:x.meanError}));
 for(let depth=2;depth<=4&&frontier.length;depth++){
  const next=[];
  for(const chain of frontier){
   const last=chain.legs.at(-1);
   for(const leg of ordered){
    if(chain.legs.includes(leg)||leg.end<=last.end+400||leg.start<last.end-260||leg.start>last.end+2200)continue;
    const gap=metres(last.last,leg.first);
    if(gap>320)continue;
    const sameStop=samePhysicalStop(last.last,leg.first);
    const stops=chain.stops.concat(leg.stops.slice(sameStop?1:0));
    const candidate={legs:[...chain.legs,leg],stops,start:chain.start,end:leg.end,error:(chain.error*(depth-1)+leg.meanError)/depth};
    if(full({start:candidate.start,end:candidate.end,span:candidate.end-candidate.start})){
     const match=matchStopsStrict(stops,pts,dists);
     if(!match.ok)continue;
     const key=stopSequenceKey(stops);
     if(seen.has(key))continue;seen.add(key);
     results.push({trip:chain.legs[0].trip,legs:candidate.legs,stops,averageError:candidate.error,coverage:(candidate.end-candidate.start)/total,match,association:"chain",reviewRequired:true,omittedStops:candidate.legs.flatMap(x=>x.omittedStops||[])});
    }else if(depth<4&&candidate.end<total*.96)next.push(candidate);
   }
  }
  // Limit combinatorial growth on networks with many overlapping service variants.
  next.sort((a,b)=>b.end-a.end||a.error-b.error);
  frontier=next.slice(0,120);
 }
 results.sort((a,b)=>b.coverage-a.coverage||a.averageError-b.averageError);
 if(!results.length&&!broad)return buildAcademyMatches(chosen,true);
 if(!results.length&&broad){
  const partial=segments.filter(x=>x.stops.length>=2&&x.span>=Math.min(1000,total*.15)).sort((a,b)=>b.span-a.span||a.meanError-b.meanError);
  for(const x of partial.slice(0,12)){
   const match=matchStopsStrict(x.stops,pts,dists);if(!match.ok)continue;
   results.push({trip:x.trip,legs:[x],stops:x.stops,averageError:x.meanError,coverage:x.span/total,match,association:'partial-sequence',reviewRequired:true,incompleteRoute:true,omittedStops:x.omittedStops||[]});
  }
 }
 if(chosen._evidence?.serviceStatus==='conflicting-indicator')for(const result of results)result.reviewRequired=true;
 results.sort((a,b)=>Number(a.reviewRequired)-Number(b.reviewRequired)||b.coverage-a.coverage||a.averageError-b.averageError);
 return {results,segments:segments.length,groupCount,broad};
}
function findGtfsForAcademy(){
 if(!selectedOfficial||!feed)return;
 if(selectedOfficial._evidence?.serviceStatus==='out-of-service'){academyGtfsMatches=new Map();setOptions($('academyGtfsTrip'),[],'Fuori servizio');$('academyGtfsStatus').textContent='Indicatore ufficiale FUORI SERVIZIO: trasferimento senza sequenza di fermate passeggeri. La guida stradale sul GPX resta disponibile.';$('mergeOfficial').disabled=true;return}
 const button=$('findGtfsAcademy');button.disabled=true;
 $('academyGtfsStatus').textContent='Confronto delle fermate GTFS con il GPX Academy…';
 academyGtfsMatches=new Map();$('academyDiff').hidden=true;$('academyDiffList').replaceChildren();
 try{
  const {results,segments,groupCount}=buildAcademyMatches(selectedOfficial);
  // Many matching GTFS trips have identical stops. Show one choice per actual
  // sequence, not one choice per journey ID or equivalent chain.
  const distinct=uniqueAcademyVariants(results);
  academyGtfsMatches=new Map();const options=[];
  distinct.forEach((x,i)=>{
   const id='academy-match-'+i;academyGtfsMatches.set(id,x);
   options.push([id,variantFriendlyLabel(x,distinct)]);
  });
  setOptions($('academyGtfsTrip'),options,'Seleziona in base alle fermate…');
  if(distinct.length===1)$('academyGtfsTrip').value='academy-match-0';
  renderAcademyStopComparison();
  refreshVariantPreview();
  $('academyGtfsStatus').textContent=distinct.length?
   distinct.length+' sequenze/proposte di fermate distinte ('+Math.max(0,results.length-distinct.length)+' duplicati nascosti). Controlla partenza, arrivo e fermate particolari prima di confermare.':
   'Nessuna corrispondenza completa ('+segments+' segmenti compatibili da '+groupCount+' sequenze GTFS). Il GPX non viene modificato.';
  $('mergeOfficial').disabled=distinct.length!==1;
  updateStopConfirmation();
 }catch(e){console.error(e);$('academyGtfsStatus').textContent='Errore di associazione: '+e.message;}
 finally{button.disabled=false}
}
$('findGtfsAcademy').addEventListener('click',findGtfsForAcademy);
$('academyGtfsTrip').addEventListener('change',()=>{
 $('mergeOfficial').disabled=!selectedOfficial||!academyGtfsMatches.has($('academyGtfsTrip').value);
 renderAcademyStopComparison();
 refreshVariantPreview();
});
function onAcademySelected(){
 stopNavigation();roadGuidanceLoadId++;
 current=null;turns=[];
 renderDetourBox(null,null);
 resetRouteSplit();
 if(lineLayer){map.removeLayer(lineLayer);lineLayer=null}
 clearWebArrows();
 if(stopLayer){map.removeLayer(stopLayer);stopLayer=null}
 $('startNav').disabled=true;$('demoBtn').disabled=true;
 const cat=$('academyCategory').value,line=$('academyLine').value;
 if(ACADEMY_DOCUMENTS[cat]){
  selectedOfficial=null;$('showOfficial').disabled=true;$('mergeOfficial').disabled=true;resetAcademyGtfs();
  $('officialInfo').textContent=$('academyRoute').value?'Documento: '+$('academyRoute').value+'. Il PDF originale non è incluso nel catalogo GPS; questa sezione è un indice, non una mappa navigabile.':'Sezione documentale: scegli prima il gruppo e il PDF.';
  return;
 }
 selectedOfficial=academy.find(r=>String(r.id)===$('academyRoute').value&&r.category===cat&&academyGroupName(r)===line)||null;
 $('showOfficial').disabled=!selectedOfficial;
 resetAcademyGtfs();
 // Temporary detour in force for this GPX (communication from the company).
 const detour=detourFor(selectedOfficial);
 renderDetourBox(selectedOfficial,detour);
 if(detour&&!detour.off)selectedOfficial=detour.route;
 // The lists open before the GPX lines: the choice is completed as soon as they are read.
 if(selectedOfficial&&!selectedOfficial.points.length){$('officialInfo').textContent='Caricamento del percorso…';return}
 if(selectedOfficial){$('officialInfo').textContent=selectedOfficial.category+', linea '+selectedOfficial.line+', variante '+(selectedOfficial.variant||'—')+': '+selectedOfficial.name+'. Puoi avviare il GPS direttamente su questo GPX.';showAcademyRoute(false);}
 else $('officialInfo').textContent='Scegli categoria, linea e percorso effettivo.';
}
// Free search over the whole catalogue: "201 padova ca bianca" finds
// "201 | Padova - Ca’ Bianca" regardless of accents, apostrophes and separators.
function academySearchText(value){
 return String(value??'').normalize('NFKD').replace(/[̀-ͯ]/g,'').toLocaleLowerCase('it')
  .replace(/['’‘`´]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
}
function searchAcademyRoutes(routes,query){
 const tokens=academySearchText(query).split(' ').filter(Boolean);
 if(!tokens.length)return [];
 const results=[];
 for(const route of routes){
  if(ACADEMY_ROUTE_ALIASES.has(route.id)||ACADEMY_DOCUMENTS[route.category])continue;
  const name=academySearchText(route.name),code=academySearchText(route.variant);
  const words=academySearchText([route.variant,route.name,route.line,route.category,route.filename,academyMarketDay(route)].join(' ')).split(' ');
  // Every typed word must start a word of the route (numbers too: "20" finds 201).
  // GTFS-style codes are accepted as well: "U15" / "E201" also find 15 / 201.
  const matches=t=>words.some(w=>w.startsWith(t))||/^[ue]\d/.test(t)&&words.some(w=>w.startsWith(t.slice(1)));
  if(!tokens.every(matches))continue;
  const lead=tokens[0].replace(/^[ue](?=\d)/,''),first=name.split(' ')[0];
  const score=(code&&code===lead?4:0)+(first===lead?2:first.replace(/[a-z]+$/,'')===lead?1.5:0)+(name.startsWith(tokens.join(' '))?1:0);
  results.push({route,score});
 }
 return results.sort((a,b)=>b.score-a.score||sortIt(a.route.name,b.route.name)).map(r=>r.route);
}
function academySearchLabel(route){
 const code=String(route.variant??'').trim();
 return [route.category,'linea '+academyLineLabel(route),code&&'cod. '+code,'GPX '+route.id].filter(Boolean).join(' · ');
}
function renderAcademySearch(){
 const box=$('academySearchResults'),query=$('academySearch').value;
 const found=query.trim()?searchAcademyRoutes(academy,query):[];
 box.replaceChildren();
 box.hidden=!query.trim();
 if(!query.trim())return;
 if(!found.length){const empty=document.createElement('p');empty.className='help';empty.textContent='Nessun percorso trovato. Prova con il numero della linea o una località.';box.append(empty);return}
 const count=document.createElement('p');count.className='help';count.textContent=found.length===1?'1 percorso trovato':found.length+' percorsi trovati';box.append(count);
 for(const route of found){
  const button=document.createElement('button');button.type='button';button.setAttribute('role','listitem');button.dataset.routeId=route.id;
  const title=document.createElement('strong');title.textContent=route.name;
  const detail=document.createElement('small');detail.textContent=academySearchLabel(route);
  button.append(title,detail);
  button.addEventListener('click',()=>pickAcademyRoute(route));
  box.append(button);
 }
}
function pickAcademyRoute(route,focus=true){
 if(!detourPreviewPicking)detourPreview=null;
 $('academyCategory').value=route.category;filterAcademy();
 $('academyLine').value=academyGroupName(route);filterAcademyRoutes();
 $('academyRoute').value=String(route.id);onAcademySelected();
 $('academySearch').value='';renderAcademySearch();
 $('academyCount').textContent='Selezionato: '+route.name+' ('+academySearchLabel(route)+')';
 // In the WKWebView of iOS a focused <select> opens its menu during a tap, which
 // keeps the native drive screen from appearing: shift mode starts without focus.
 if(focus)$('academyRoute').focus({preventScroll:true});
 if(focus)globalThis.LineaUI?.picked(route);
}
// A route chosen by hand ends the detour preview.
for(const id of ['academyCategory','academyLine','academyRoute'])$(id).addEventListener('change',()=>{detourPreview=null},{capture:true});
$('academyCategory').addEventListener('change',filterAcademy);
$('academyLine').addEventListener('change',filterAcademyRoutes);
$('academySearch').addEventListener('input',renderAcademySearch);
$('academySearch').addEventListener('keydown',e=>{
 if(e.key!=='Enter')return;
 e.preventDefault();
 const first=searchAcademyRoutes(academy,$('academySearch').value)[0];
 if(first)pickAcademyRoute(first);
});
$('academyRoute').addEventListener('change',onAcademySelected);
function selectedGTFS(){return tripsInDirection().find(t=>t.trip_id===$('tripSelect').value)}
function fitWebBounds(bounds,options){
 if(nativeMode&&document.body.classList.contains('native-preview'))return;
 map.fitBounds(bounds,options);
}
function syncNativeRoutePreview(){
 if(!nativeMode)return;
 const route=current?.academy?{focus:detourFocus(current.academy),arrows:routeArrows(),points:current.points.map(p=>[p.lat,p.lng]),stopCoordinates:current.stops.map(s=>[s.stop.lat,s.stop.lng]),stops:current.stops.map(s=>s.stop.stop_name)}:null;
 nativePost({type:'previewRoute',route});
}
function showAcademyRoute(merge=false,shiftTrip=null,shiftStops=null){const chosen=selectedOfficial;if(!chosen){toast('Seleziona un GPX Academy');return}const points=chosen.points.map(([lat,lng])=>({lat,lng}));const dists=shapeMetrics(points);let stops=[],offsets=[],diagnostic='GPX pronto. Per annunciare le fermate scegli una sequenza GTFS Busitalia verificata.';let trip={trip_headsign:chosen.name};let reliable=false;
if(chosen._evidence?.serviceStatus==='out-of-service'){if(merge&&shiftTrip)return;if(merge){toast('Indicatore FUORI SERVIZIO: nessuna fermata passeggeri');return}diagnostic='Trasferimento FUORI SERVIZIO, confermato dagli indicatori Academy. Navigazione stradale sul GPX.'}
if(merge){if(!feed){toast('Prima importa il GTFS');return}const academyMatch=shiftTrip?null:academyGtfsMatches.get($('academyGtfsTrip').value);if(academyMatch?.reviewRequired&&!$('confirmStopProposal').checked){toast('Verifica e conferma la proposta di fermate prima di usarla');return}const gt=shiftTrip||academyMatch?.trip||selectedGTFS();if(!gt){toast('Seleziona una corsa GTFS corrispondente');return}const gtfsRoute=feed.routesById.get(gt.route_id);const num=normAcademyCode(gtfsRoute?.route_short_name||'');const officialNum=[...academyRouteCodes(chosen)].join(', ');if(gtfsRoute?._stopAuthority==='supplemental'){$('officialInfo').textContent='Le fermate MOM non sono utilizzate. Importa Busitalia come feed principale; le fermate comuni sono già nel suo GTFS.';toast('Fermate MOM escluse');return}if(!shiftTrip&&!academyMatch&&!gtfsFitsAcademyCode(chosen,gtfsRoute||{})){$('officialInfo').textContent=`Abbinamento bloccato: linea GTFS ${num} diversa dal GPX ${officialNum}. Seleziona la corsa corretta.`;toast('Linea GPX e GTFS non corrispondono');return}
let candidates=withoutSuspendedStops(chosen,shiftStops||academyMatch?.stops||(feed.timesByTrip.get(gt.trip_id)||[]).filter(x=>x.stop&&Number.isFinite(x.stop.lat)&&Number.isFinite(x.stop.lng)));
// Temporary detour: only the trip's stops right on the detour GPX (the skipped ones are not served).
if(chosen._detour){const near=candidates.filter(x=>nearestOnShape(x.stop,points,dists).d<=60);if(near.length>=2&&near.length>=candidates.length*.8)candidates=near}if(candidates.length<2){toast('Nessuna sequenza di fermate disponibile');return}const match=matchStopsStrict(candidates,points,dists);diagnostic=match.message;if(!match.ok){$('officialInfo').textContent=diagnostic;if(!shiftTrip)toast('Abbinamento non affidabile: navigazione fermate non abilitata');return}({stops,offsets}=withTemporaryStops(chosen,candidates,match.offsets,points,dists));trip={...gt,trip_headsign:academyMatch?.legs?.length>1?chosen.name:gt.trip_headsign};reliable=true}
stopNavigation();current={trip,stops,points,dists,offsets,fallback:false,academy:chosen,reliable,stopProposal:merge&&!shiftTrip?academyGtfsMatches.get($('academyGtfsTrip').value):null};nextStopIdx=0;lastSpokenStop=-1;lastSpokenTurn=-1;lastAlong=0;turns=[];roadGuidanceReady=loadRoadGuidance(chosen,dists);if(lineLayer)map.removeLayer(lineLayer);if(stopLayer)map.removeLayer(stopLayer);lineLayer=L.polyline(points,{color:'#0da2a5',weight:6,opacity:.9}).addTo(map);drawWebArrows(null);stopLayer=L.layerGroup();stops.forEach((s,i)=>L.circleMarker([s.stop.lat,s.stop.lng],{radius:6,color:'#fff',weight:2,fillColor:'#2362e7',fillOpacity:1}).bindPopup(`${i+1}. ${escapeHTML(s.stop.stop_name)}`).addTo(stopLayer));stopLayer.addTo(map);fitWebBounds(detourFocusBounds(chosen)||lineLayer.getBounds(),{padding:[55,55]});$('stopCount').textContent=stops.length?stops.length+' fermate':chosen._evidence?.serviceStatus==='out-of-service'?'Fuori servizio':'Fermate non associate';$('navStatus').textContent='GPX Academy caricato';$('nextName').textContent=stops[0]?.stop.stop_name||'GPX senza fermate';$('nextDetail').textContent=chosen._evidence?.serviceStatus==='out-of-service'?'Trasferimento: seguire il GPX ufficiale':merge?'GPS e simulazione disponibili':'Associa prima una corsa GTFS per gli annunci';$('nextDistance').textContent='—';$('demoBtn').disabled=false;$('startNav').disabled=false;renderStops();$('progressLabel').textContent='0 / '+stops.length+' fermate';$('turnHint').textContent='Verifica istruzioni stradali…';const evidence=chosen._evidence;const indicator=evidence?.indicatorRecords?.[0];const shift=evidence?.shiftMatches?.[0];if(indicator)diagnostic+=' Indicatore '+indicator.display+': '+indicator.fixed+(indicator.page?' (pag. '+indicator.page+')':'')+'.';if(shift)diagnostic+=' Riscontro nei turni: '+shift.shift+', '+shift.departure+'–'+shift.arrival+', linea '+shift.line+(shift.page?' (pag. '+shift.page+')':'')+'.';if(evidence?.serviceStatus==='conflicting-indicator')diagnostic+=' Codici indicatore discordanti: verifica la corsa prima di confermare le fermate.';$('officialInfo').textContent=diagnostic;if(!shiftTrip)toast(merge?'GPX Academy e fermate GTFS associati':'Tracciato GPX Academy visualizzato');syncNativeRoutePreview();}
function matchStopsStrict(stops,points,dists){return RouteStops.match(stops,points,dists)}
$('showOfficial').addEventListener('click',()=>showAcademyRoute(false));$('mergeOfficial').addEventListener('click',()=>showAcademyRoute(true));

let toastTimeout=null;
function toast(msg){$('toast').textContent=msg;$('toast').classList.add('show');clearTimeout(toastTimeout);toastTimeout=setTimeout(()=>$('toast').classList.remove('show'),5500)}
function status(text){$('feedMsg').textContent=text;}
function parseCSV(text){text=text.replace(/^\uFEFF/,'');let rows=[],row=[],field='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++}else if(c==='"')quoted=false;else field+=c}else if(c==='"')quoted=true;else if(c===','){row.push(field);field=''}else if(c==='\n'){row.push(field.replace(/\r$/,''));rows.push(row);row=[];field=''}else field+=c}if(field||row.length){row.push(field.replace(/\r$/,''));rows.push(row)}const headers=rows.shift()||[];return rows.filter(r=>r.length>1||r[0]).map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]??''])))}
async function getGTFS(zipBlob){if(!window.JSZip)throw Error('Libreria ZIP non disponibile: serve connessione Internet.');const zip=await JSZip.loadAsync(zipBlob);const files={};for(const name of ['routes','trips','stops','stop_times','shapes','calendar','calendar_dates']){const file=Object.values(zip.files).find(f=>f.name.split('/').pop().toLowerCase()===name+'.txt');if(file){status('Lettura '+name+'.txt…');files[name]=parseCSV(await file.async('string'))}else if(!['calendar','calendar_dates','shapes'].includes(name))throw Error('Nel GTFS manca '+name+'.txt')}
const routes=files.routes, trips=files.trips, stops=files.stops, stopTimes=files.stop_times, shapes=files.shapes||[];
const stopsById=new Map(stops.map(s=>[s.stop_id,{...s,lat:+s.stop_lat,lng:+s.stop_lon}]));
const shapesById=new Map();for(const s of shapes){if(!shapesById.has(s.shape_id))shapesById.set(s.shape_id,[]);shapesById.get(s.shape_id).push({lat:+s.shape_pt_lat,lng:+s.shape_pt_lon,seq:+s.shape_pt_sequence,dist:s.shape_dist_traveled?+s.shape_dist_traveled:null})}for(const pts of shapesById.values())pts.sort((a,b)=>a.seq-b.seq);
const timesByTrip=new Map();for(const s of stopTimes){if(!timesByTrip.has(s.trip_id))timesByTrip.set(s.trip_id,[]);timesByTrip.get(s.trip_id).push({stop:stopsById.get(s.stop_id),seq:+s.stop_sequence,arrival:s.arrival_time,departure:s.departure_time,dist:s.shape_dist_traveled?+s.shape_dist_traveled:null})}for(const ss of timesByTrip.values())ss.sort((a,b)=>a.seq-b.seq);
const routesById=new Map(routes.map(r=>[r.route_id,r]));const tripsByRoute=new Map();for(const t of trips){if(!tripsByRoute.has(t.route_id))tripsByRoute.set(t.route_id,[]);tripsByRoute.get(t.route_id).push(t)}
return {routes,routesById,tripsByRoute,timesByTrip,shapesById,stopsById,calendar:files.calendar||[],calendarDates:files.calendar_dates||[],updated:new Date().toISOString()};}
function asOption(value,label){const opt=document.createElement('option');opt.value=value;opt.textContent=label;return opt}
function setOptions(element,options,placeholder){element.replaceChildren();if(placeholder)element.add(asOption('',placeholder));for(const [val,lab] of options)element.add(asOption(val,lab));element.disabled=!options.length;}
// Namespace GTFS identifiers on import: agency files can reuse the same IDs.
let gtfsImportSequence=0;
function appendOfficialFeed(base,additional){
 const prefix='source'+(++gtfsImportSequence)+':';
 const stops=new Map();
 for(const [id,s] of additional.stopsById)stops.set(prefix+id,{...s,stop_id:prefix+id});
 const routes=additional.routes.map(r=>({...r,route_id:prefix+r.route_id,_stopAuthority:'supplemental'}));
 const routesById=new Map([...base.routesById,...routes.map(r=>[r.route_id,r])]);
 const tripsByRoute=new Map(base.tripsByRoute);
 for(const [routeId,trips] of additional.tripsByRoute)tripsByRoute.set(prefix+routeId,trips.map(t=>({...t,trip_id:prefix+t.trip_id,route_id:prefix+t.route_id,shape_id:prefix+(t.shape_id||''),service_id:prefix+(t.service_id||'')})));
 const timesByTrip=new Map(base.timesByTrip);
 for(const [id,entries] of additional.timesByTrip)timesByTrip.set(prefix+id,entries.map(e=>({...e,stop:e.stop?stops.get(prefix+e.stop.stop_id):null})));
 const shapesById=new Map(base.shapesById);
 for(const [id,pts] of additional.shapesById)shapesById.set(prefix+id,pts);
 return {...base,routes:[...base.routes,...routes],routesById,tripsByRoute,timesByTrip,shapesById,stopsById:new Map([...base.stopsById,...stops]),sources:(base.sources||1)+1,updated:new Date().toISOString()};
}
// Stops that the Busitalia GTFS places 20-200 m off along the road, moved to the same-name
// bus stop of OpenStreetMap (scripts/audit_stop_positions.py: reliable cases only). A stop
// whose GTFS position changed since the check keeps the GTFS position.
let stopFixes=null;
loadJSONLocal('stop-fixes.json').then(d=>{stopFixes=d;if(typeof renderDetourList==='function')renderDetourList();if(feed){applyStopFixes(feed);shiftStopCache.clear()}}).catch(()=>{}).then(refreshStopFixes);
// Stops moved by a communication (stop-fixes-src) reach the app without an update, like
// the detours: the published stop-fixes.json is used when it differs from the bundled one.
async function refreshStopFixes(){
 if(globalThis.DataStore)return;
 try{
  const r=await fetch(LineaConfig.links.data+'stop-fixes.json?t='+Date.now(),{cache:'no-store'});
  if(!r.ok)return;
  const remote=await r.json();
  if(!remote?.stops||JSON.stringify(remote.stops)===JSON.stringify(stopFixes?.stops))return;
  if(feed?.stopsById)for(const st of feed.stopsById.values())if(st._fixed&&st._gtfs){st.lat=st._gtfs.lat;st.lng=st._gtfs.lng;st._fixed=false}
  stopFixes=remote;
  if(feed){applyStopFixes(feed);shiftStopCache.clear();resetAcademyGtfs()}
 }catch(e){console.info('Correzioni fermate online non raggiungibili',e.message)}
}
function applyStopFixes(f){
 if(!stopFixes?.stops||!f?.stopsById)return 0;
 let n=0;
 for(const [id,fix] of Object.entries(stopFixes.stops)){
  const s=f.stopsById.get(id);if(!s||s._fixed||!Number.isFinite(fix.lat)||!Number.isFinite(fix.lng))continue;
  if(fix.from&&RouteStops.distance(s,{lat:fix.from[0],lng:fix.from[1]})>5)continue;
  s._gtfs={lat:s.lat,lng:s.lng};s.lat=fix.lat;s.lng=fix.lng;s._fixed=true;n++;
 }
 return n;
}
function handleFeed(f,append=false){if(!append||!feed)f={...f,routes:f.routes.map(r=>({...r,_stopAuthority:'busitalia'})),sources:1};feed=append&&feed?appendOfficialFeed(feed,f):f;applyStopFixes(feed);shiftStopCache.clear();resetAcademyGtfs();const routes=feed.routes.filter(r=>r._stopAuthority!=='supplemental'&&feed.tripsByRoute.has(r.route_id)).sort((a,b)=>(a.route_short_name||a.route_long_name).localeCompare(b.route_short_name||b.route_long_name,'it',{numeric:true}));setOptions($('routeSelect'),routes.map(r=>[r.route_id,(r.route_short_name||'—')+' · '+(r.route_long_name||'Percorso')]),'Scegli una linea…');$('dataStatus').textContent=routes.length+' linee';status(`Pronto: ${routes.length} linee, ${feed.stopsById.size} fermate, ${feed.sources||1} feed. I GPX Academy restano invariati.`);$('routeSelect').dispatchEvent(new Event('change'));}
function groupTrips(){if(!feed)return[];const trips=feed.tripsByRoute.get($('routeSelect').value)||[];const groups=new Map();for(const t of trips){const label=(t.trip_headsign||'Direzione '+(t.direction_id||'0')).trim();const key=(t.direction_id||'')+'|'+label;if(!groups.has(key))groups.set(key,{label,trips:[]});groups.get(key).trips.push(t)}return [...groups.entries()].map(([key,g])=>[key,g.label+' ('+g.trips.length+' corse)']);}
function tripsInDirection(){const trips=feed?.tripsByRoute.get($('routeSelect').value)||[];return trips.filter(t=>((t.direction_id||'')+'|'+(t.trip_headsign||'Direzione '+(t.direction_id||'0')).trim())===$('directionSelect').value)}
function tripLabel(t){const times=feed.timesByTrip.get(t.trip_id)||[];const a=times[0]?.departure||'—';const b=times.at(-1)?.arrival||'—';const n=times.length;return `${a} → ${b} · ${n} fermate · ${t.service_id||'servizio'}`}
$('routeSelect').addEventListener('change',()=>{if(!current?.academy)stopNavigation();$('mergeOfficial').disabled=!academyGtfsMatches.has($('academyGtfsTrip').value);setOptions($('directionSelect'),groupTrips(),'Scegli direzione…');setOptions($('tripSelect'),[],'—');$('showRoute').disabled=true;$('startNav').disabled=!current?.academy;if(!current?.academy)clearRoute()});
$('directionSelect').addEventListener('change',()=>{$('mergeOfficial').disabled=!academyGtfsMatches.has($('academyGtfsTrip').value);const trips=tripsInDirection().filter(t=>(feed.timesByTrip.get(t.trip_id)||[]).length>1);trips.sort((a,b)=>(feed.timesByTrip.get(a.trip_id)?.[0]?.departure||'').localeCompare(feed.timesByTrip.get(b.trip_id)?.[0]?.departure||''));setOptions($('tripSelect'),trips.map(t=>[t.trip_id,tripLabel(t)]),'Scegli corsa…');$('showRoute').disabled=true;$('startNav').disabled=!current?.academy;if(!current?.academy)clearRoute()});
$('tripSelect').addEventListener('change',()=>{const ok=!!$('tripSelect').value;$('mergeOfficial').disabled=!academyGtfsMatches.has($('academyGtfsTrip').value)&&(!ok||!selectedOfficial);$('showRoute').disabled=!ok;if(current?.academy){$('startNav').disabled=false;return} $('startNav').disabled=!ok;if(ok)selectTrip();else if(!current?.academy)clearRoute()});
function clearRoute(){resetRouteSplit();current=null;syncNativeRoutePreview();if(lineLayer)map.removeLayer(lineLayer);if(stopLayer)map.removeLayer(stopLayer);lineLayer=stopLayer=null;clearWebArrows();$('stopList').innerHTML='<p class="empty">Seleziona una corsa per vedere le fermate.</p>';$('stopCount').textContent='—';$('nextName').textContent='—';$('nextDetail').textContent='Carica una linea per iniziare';$('nextDistance').textContent='—';$('navStatus').textContent='Seleziona una corsa';$('progressBar').style.width='0%';$('progressLabel').textContent='0 / 0 fermate';$('turnHint').textContent='Percorso non attivo'}
const rad=Math.PI/180;function metres(a,b){let dlat=(b.lat-a.lat)*rad,dlng=(b.lng-a.lng)*rad,s=Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlng/2)**2;return 12742000*Math.atan2(Math.sqrt(s),Math.sqrt(1-s))}
function project(p,a,b){const x=(b.lng-a.lng)*111320*Math.cos((p.lat+a.lat)/2*rad),y=(b.lat-a.lat)*111320;const px=(p.lng-a.lng)*111320*Math.cos((p.lat+a.lat)/2*rad),py=(p.lat-a.lat)*111320;let t=(x*x+y*y)?Math.max(0,Math.min(1,(px*x+py*y)/(x*x+y*y))):0;return {t,d:Math.hypot(px-x*t,py-y*t)}}
function shapeMetrics(points){const cumulative=[0];for(let i=1;i<points.length;i++)cumulative.push(cumulative[i-1]+metres(points[i-1],points[i]));return cumulative}
function nearestOnShape(p,pts,dist,start=0,end=pts.length-1){let best={d:Infinity,along:0,idx:0};for(let i=start;i<Math.min(end,pts.length-1);i++){let v=project(p,pts[i],pts[i+1]);if(v.d<best.d){best={d:v.d,along:dist[i]+v.t*(dist[i+1]-dist[i]),idx:i}}}return best}
function stopOffsets(stops,pts,dist){let last=0;return stops.map(s=>{if(!s.stop)return last;const hit=nearestOnShape(s.stop,pts,dist); // permits routes that revisit same point: ordered forward candidate preferred
let best=hit;if(hit.along<last-80){const forward=nearestOnShape(s.stop,pts,dist,Math.max(0,dist.findIndex(d=>d>=last)-1));if(forward.d<150)best=forward}last=Math.max(last,best.along);return last})}
function bearing(a,b){const lat1=a.lat*rad,lat2=b.lat*rad,lon=(b.lng-a.lng)*rad;let y=Math.sin(lon)*Math.cos(lat2),x=Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(lon);return Math.atan2(y,x)*180/Math.PI}
function deltaHeading(a,b){return ((b-a+540)%360)-180}
function pointAt(pts,dists,at){
 if(!pts.length)return null;
 if(pts.length===1||!Number.isFinite(at)||at<=0)return pts[0];
 const total=dists.at(-1)||0;
 if(at>=total)return pts.at(-1);
 const idx=dists.findIndex(x=>x>=at);
 if(idx<=0)return pts[0];const t=(at-dists[idx-1])/(dists[idx]-dists[idx-1]||1);return {lat:pts[idx-1].lat+(pts[idx].lat-pts[idx-1].lat)*t,lng:pts[idx-1].lng+(pts[idx].lng-pts[idx-1].lng)*t}}
function computeTurns(pts,dists){const list=[];const total=dists.at(-1)||0;for(let d=100;d<total-100;d+=30){const a=pointAt(pts,dists,d-75),b=pointAt(pts,dists,d),c=pointAt(pts,dists,d+75);const deg=deltaHeading(bearing(a,b),bearing(b,c));if(Math.abs(deg)>47&&(!list.length||d-list.at(-1).at>170))list.push({at:d,side:deg>0?'destra':'sinistra',deg})}return list}
function selectTrip(){stopNavigation();const trip=tripsInDirection().find(t=>t.trip_id===$('tripSelect').value);if(!trip)return;const stops=(feed.timesByTrip.get(trip.trip_id)||[]).filter(x=>x.stop&&Number.isFinite(x.stop.lat)&&Number.isFinite(x.stop.lng));let points=feed.shapesById.get(trip.shape_id)||[];let fallback=false;if(points.length<2){points=stops.map(s=>({lat:s.stop.lat,lng:s.stop.lng}));fallback=true}if(points.length<2){toast('La corsa non ha una geometria valida');return}const dists=shapeMetrics(points),offsets=stopOffsets(stops,points,dists);current={trip,stops,points,dists,offsets,fallback};nextStopIdx=0;lastSpokenStop=-1;lastSpokenTurn=-1;lastProgress=0;lastAlong=0;turns=fallback?[]:computeTurns(points,dists);if(lineLayer)map.removeLayer(lineLayer);if(stopLayer)map.removeLayer(stopLayer);lineLayer=L.polyline(points,{color:'#2869ed',weight:6,opacity:.9}).addTo(map);drawWebArrows(null);stopLayer=L.layerGroup();stops.forEach((s,i)=>L.circleMarker([s.stop.lat,s.stop.lng],{radius:6,color:'#fff',weight:2,fillColor:'#2362e7',fillOpacity:1}).bindPopup(`${i+1}. ${escapeHTML(s.stop.stop_name)}`).addTo(stopLayer));stopLayer.addTo(map);fitWebBounds(lineLayer.getBounds(),{padding:[55,55]});$('stopCount').textContent=stops.length+' fermate';$('navStatus').textContent='Percorso caricato';$('nextName').textContent=stops[0]?.stop.stop_name||'—';$('nextDetail').textContent='Avvia il GPS o la simulazione';$('nextDistance').textContent='—';$('demoBtn').disabled=false;renderStops();$('progressLabel').textContent='0 / '+stops.length+' fermate';$('turnHint').textContent=fallback?'Shape assente · svolte disabilitate':'Svolte indicative dalla shape';if(fallback)toast('ATTENZIONE: tracciato mancante; collegamento semplificato tra fermate, non valido per la guida');}
function escapeHTML(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function renderStops(){globalThis.LineaUI?.stopsChanged?.();if(!current)return;if(!current.stops.length){$('stopList').innerHTML='<p class="empty">GPX Academy: importa e associa una corsa GTFS per vedere le fermate.</p>';return}const frag=document.createDocumentFragment();
 // Grouped by place (frazione or comune, from the stop position): "do you go through Abano?"
 // is answered by the list of places on top and by the group headings.
 const groups=globalThis.LineaUI?.stopGroups?.(current)||[{town:'',comune:'',stops:current.stops.map((s,index)=>({index}))}];
 const route=globalThis.Comuni&&groups.length>1?Comuni.summary(groups):'';
 if(route){const p=document.createElement('p');p.className='stop-places';p.innerHTML='<span>Passa per</span> '+escapeHTML(route);frag.append(p)}
 for(const g of groups){
  const box=document.createElement('div');box.className='stop-group';
  if(g.town){const h=document.createElement('div');h.className='stop-town';h.innerHTML=`<strong>${escapeHTML(g.town)}</strong><small>${g.comune&&g.comune!==g.town?'Comune di '+escapeHTML(g.comune)+' · ':''}${g.stops.length} ${g.stops.length===1?'fermata':'fermate'}</small>`;box.append(h)}
  for(const {index:i} of g.stops){const s=current.stops[i];const el=document.createElement('div');el.className='stop-row '+(i<nextStopIdx?'done':i===nextStopIdx?'current':'');el.innerHTML=`<div class="stop-num">${i+1}</div><div><strong>${escapeHTML(s.stop.stop_name)}</strong><small>${escapeHTML(s.arrival||'')} · ${escapeHTML(s.stop.stop_id)}</small></div>`;box.append(el)}
  frag.append(box);
 }
 $('stopList').replaceChildren(frag);
 // Keep the current stop easy to find without changing the map camera.
 if(nextStopIdx<current.stops.length&&$('stopList').scrollHeight>$('stopList').clientHeight){
  const active=$('stopList').querySelector('.stop-row.current');
  if(active&&active.offsetTop>$('stopList').scrollTop+$('stopList').clientHeight-85)
   $('stopList').scrollTop=Math.max(0,active.offsetTop-90);
 }
}
// GPS-like spoken guidance. All distances are measured along the Academy GPX.
// Cues are queued instead of being dropped or cutting each other off: the stop or
// manoeuvre that comes first along the GPX is read first and the next one follows
// ("Poi, ..."). A stuck synthesizer is detected by a watchdog and the queue carries on.
let voiceQueue=[],voiceBusy=false,voiceGeneration=0,voiceUnlocked=false,activeVoicePriority=null,firstVoiceFix=true;
let spokenStopStages=new Map(),spokenTurnStages=new Map(),lastVoiceTime=0,lastPositionSample=null,filteredSpeed=0;
let voiceStarted=false,voiceSerial=0,activeVoiceKey=null,activeUtterance=null,voiceWatchdog=null,voiceDrainTimer=null;
let voiceFailures=0,voiceAlong=null,voicePositionOk=false,voiceLastEnd=0,voiceLastCancel=0,spokenRoadCameras=new Set();
const VOICE_MAX_PENDING=4,VOICE_MAX_AGE=25000,VOICE_CHAIN_WINDOW=2500;
function resetVoiceGuidance(){
 voiceGeneration++;voiceQueue=[];voiceBusy=false;spokenStopStages.clear();spokenTurnStages.clear();voiceStarted=false;
 lastVoiceTime=0;lastPositionSample=null;filteredSpeed=0;activeVoicePriority=null;firstVoiceFix=true;
 activeVoiceKey=null;activeUtterance=null;voiceFailures=0;voiceAlong=null;voicePositionOk=false;spokenRoadCameras=new Set();
 clearTimeout(voiceWatchdog);voiceWatchdog=null;clearTimeout(voiceDrainTimer);voiceDrainTimer=null;
 if(window.LineaPilotAndroid)try{window.LineaPilotAndroid.stopSpeech()}catch(e){console.warn(e)}
 if('speechSynthesis'in window)try{
  // Only wait before the next utterance if something was really playing: a cue
  // started from a tap must stay inside the user gesture for iOS Safari.
  if(speechSynthesis.speaking||speechSynthesis.pending)voiceLastCancel=Date.now();
  speechSynthesis.cancel();
 }catch(e){console.warn(e)}
}
function setVoiceStatus(message,problem=false){
 driveVoiceText=message;driveVoiceProblem=problem;renderDriveStatus();
}
function refreshStopVoiceAvailability(){
 const available=(current?.stops?.length||0)>0;
 $('voiceAvailability').textContent=available
  ? 'Fermate Busitalia associate: '+current.stops.length+'. Gli avvisi saranno anticipati lungo il GPX Academy.'
  : 'Nessuna fermata associata: il GPS funziona, ma non può annunciare le fermate. Associa prima una corsa GTFS Busitalia al GPX Academy.';
}
function setupVoice(){
 if(!('speechSynthesis'in window)&&!window.LineaPilotAndroid){setVoiceStatus('Voce non supportata',true);return false}
 voiceUnlocked=true;
 try{if(speechSynthesis.paused)speechSynthesis.resume()}catch(e){console.warn(e)}
 return true;
}
function voiceSpeaksFirst(a,b){
 const at=a.target??-Infinity,bt=b.target??-Infinity;
 return at!==bt?(at<bt?-1:1):a.seq-b.seq;
}
function chainVoiceText(text){
 const second=text.charAt(1);
 const lower=second&&second===second.toLowerCase()&&second!==second.toUpperCase();
 return 'Poi, '+(lower?text.charAt(0).toLowerCase():text.charAt(0))+text.slice(1);
}
// Removes and returns the next cue still worth saying. Cues tied to a position wait
// while GPS is unreliable and are discarded once passed or after waiting too long.
function takeNextVoice(now=Date.now()){
 voiceQueue=voiceQueue.filter(x=>now-x.at<=VOICE_MAX_AGE&&
  (x.target===null||!voicePositionOk||voiceAlong===null||voiceAlong<=x.target+5));
 for(let i=0;i<voiceQueue.length;i++){
  const item=voiceQueue[i];
  if(item.target!==null&&!voicePositionOk)continue;
  voiceQueue.splice(i--,1);
  const left=item.target===null||voiceAlong===null?null:item.target-voiceAlong;
  let text='';
  try{text=String(item.build(left)??'').trim()}catch(e){console.warn('Annuncio:',e)}
  if(!text)continue;
  if(item.behind&&now-voiceLastEnd<VOICE_CHAIN_WINDOW)text=chainVoiceText(text);
  return {...item,text};
 }
 return null;
}
function enqueueVoice(message,priority='normal',options={}){
 if(nativeActive)return false; // Swift owns stop/turn audio during native GPS sessions
 if(!$('voiceToggle').checked||!setupVoice())return false;
 const key=options.key||null,target=Number.isFinite(options.target)?options.target:null;
 // Already being read: do not repeat the same stop or manoeuvre.
 if(key&&voiceBusy&&activeVoiceKey===key)return true;
 const build=typeof options.build==='function'?options.build:()=>message;
 let item=key?voiceQueue.find(x=>x.key===key):null;
 if(item){item.message=message;item.build=build;item.priority=priority;item.at=Date.now();item.behind=item.behind||voiceBusy}
 else{
  item={message,build,priority,key,target,at:Date.now(),seq:++voiceSerial,behind:voiceBusy};
  // Cues already passed or expired never take the place of a new one.
  const now=Date.now();
  voiceQueue=voiceQueue.filter(x=>now-x.at<=VOICE_MAX_AGE&&(x.target===null||!voicePositionOk||voiceAlong===null||voiceAlong<=x.target+5));
  voiceQueue.push(item);
  voiceQueue.sort(voiceSpeaksFirst);
  if(voiceQueue.length>VOICE_MAX_PENDING)voiceQueue.length=VOICE_MAX_PENDING;
  if(!voiceQueue.includes(item))return false;
 }
 drainVoice();return true;
}
function drainVoice(){
 if(voiceBusy||!voiceQueue.length||(!('speechSynthesis'in window)&&!window.LineaPilotAndroid))return;
 // Speaking right after cancel() is often swallowed by Safari: leave a short gap.
 const wait=voiceLastCancel+250-Date.now();
 if(wait>0){clearTimeout(voiceDrainTimer);voiceDrainTimer=setTimeout(drainVoice,wait);return}
 if(!window.LineaPilotAndroid&&Date.now()-voiceLastCancel>1000){
  // We are idle: anything still marked as speaking is a stuck utterance.
  try{if(speechSynthesis.speaking||speechSynthesis.pending){speechSynthesis.cancel();voiceLastCancel=Date.now();clearTimeout(voiceDrainTimer);voiceDrainTimer=setTimeout(drainVoice,250);return}}catch(e){console.warn(e)}
 }
 const item=takeNextVoice();
 if(!item)return;
 const generation=voiceGeneration;
 let finished=false,started=false;
 voiceBusy=true;activeVoicePriority=item.priority;activeVoiceKey=item.key;
 setVoiceStatus('Annuncio in preparazione…');
 const finish=(ok,reason)=>{
  if(finished||generation!==voiceGeneration)return;
  finished=true;clearTimeout(voiceWatchdog);voiceWatchdog=null;
  voiceBusy=false;activeVoicePriority=null;activeVoiceKey=null;activeUtterance=null;
  if(ok)voiceLastEnd=Date.now(); // "Poi, ..." only after a cue that was really heard
  if(ok){voiceFailures=0;setVoiceStatus('Voce attiva')}
  else{
   voiceFailures++;console.warn('Voce:',reason);
   // A failed cue no longer empties the queue: the next one is tried anyway.
   setVoiceStatus(voiceFailures>=3?'Audio non riprodotto':'Annuncio non riprodotto · passo al successivo',true);
  }
  drainVoice();
 };
 const expected=item.text.length*110/Math.max(.5,voicePreferences.rate||1)+5000;
 const watch=(ms,onTimeout)=>{clearTimeout(voiceWatchdog);voiceWatchdog=setTimeout(()=>{if(!finished&&generation===voiceGeneration)onTimeout()},ms)};
 if(window.LineaPilotAndroid){
  const token=String(++voiceSerial); // the Android bridge only accepts digits
  window.lineaPilotAndroidSpeechDone=(callbackToken,ok)=>{if(callbackToken===token)finish(!!ok,'Android TTS')};
  try{
   window.LineaPilotAndroid.speak(item.text,voicePreferences.id,voicePreferences.rate,token);
   voiceStarted=true;
   // A lost completion callback must not keep the queue blocked.
   watch(expected,()=>{try{window.LineaPilotAndroid.stopSpeech()}catch(e){}finish(true,'fine annuncio non segnalata')});
  }catch(e){console.warn('TTS Android',e);finish(false,'Voce Android non disponibile')}
  return;
 }
 try{
  const speech=new SpeechSynthesisUtterance(item.text);
  activeUtterance=speech; // keep a reference: garbage-collected utterances never fire onend
  speech.lang='it-IT';speech.rate=voicePreferences.rate;speech.pitch=1;
  const voices=speechSynthesis.getVoices();
  // Chosen voice, otherwise the best Italian voice installed (Premium > Avanzata > base).
  const italian=voices.find(v=>v.voiceURI===voicePreferences.id&&v.lang.toLowerCase().startsWith('it'))||
   voices.filter(v=>v.lang.toLowerCase().startsWith('it')&&safariVoiceQuality(v)>0)
    .sort((a,b)=>safariVoiceQuality(b)-safariVoiceQuality(a)||Number(b.lang.toLowerCase()==='it-it')-Number(a.lang.toLowerCase()==='it-it'))[0];
  if(italian)speech.voice=italian;
  const abandon=(ok,reason)=>{
   // Our own cancel() fires onerror synchronously in some browsers: ignore it.
   const was=finished;finished=true;
   try{speechSynthesis.cancel()}catch(e){}
   voiceLastCancel=Date.now();finished=was;finish(ok,reason);
  };
  speech.onstart=()=>{
   if(finished||generation!==voiceGeneration)return;
   started=true;voiceStarted=true;
   setVoiceStatus(item.priority==='stop'?'Annuncio fermata…':item.priority==='turn'?'Avviso svolta…':'Voce attiva');
   // Some browsers never fire onend: release the queue after a generous delay.
   watch(expected,()=>abandon(true,'fine annuncio non segnalata'));
  };
  setAudioSessionType('playback');
  speech.onend=()=>finish(true);
  speech.onerror=e=>finish(false,e?.error||'errore audio');
  speechSynthesis.speak(speech);
  // On some iOS Safari sessions the utterance never starts: skip it, keep the queue alive.
  watch(5000,()=>{if(!started)abandon(false,'avvio non riuscito')});
 }catch(e){console.warn('Sintesi vocale:',e);finish(false,'Audio non disponibile')}
}
function speak(message,priority='normal',options={}){return enqueueVoice(message,priority,options)}
function activateNavigationVoice(){
 if(nativeActive){nativePost({type:'testVoice'});return}
 if(!$('voiceToggle').checked){setVoiceStatus('Attiva annunci vocali nelle impostazioni',true);return}
 resetVoiceGuidance();
 if(!setupVoice())return;
 const count=current?.stops?.length||0;
 const msg=count?'Guida vocale attiva. Prossime fermate abilitate.':'Guida vocale attiva. Per gli annunci delle fermate associa il G T F S Busitalia.';
 enqueueVoice(msg,'normal');
}
// One rounding rule for screen and voice, identical to DistanceText on iOS/Android:
// from 100 m in steps of 50 m, from 50 to 100 m in steps of 10 m, below 50 m in
// steps of 5 m; from 1 km in tenths of a km.
function roundedDistance(m){m=Number.isFinite(m)?Math.max(0,m):0;const step=m>=100?50:m>=50?10:5;return Math.round(m/step)*step}
function kilometreText(m){const tenths=Math.round(Math.max(0,m)/100);return tenths%10===0?String(tenths/10):Math.floor(tenths/10)+','+tenths%10}
function niceDistance(m){const value=roundedDistance(m);return value<1000?value+' m':kilometreText(m)+' km'}
function speechDistance(m){const value=roundedDistance(m);if(value<1000)return value+' metri';const km=kilometreText(m);return km+(km==='1'?' chilometro':' chilometri')}
function speedEstimate(p,reportedSpeed,isDemo){
 if(isDemo)return 13.9; // simulated 50 km/h for meaningful advance-alert tests
 const now=Date.now();
 let value=Number.isFinite(reportedSpeed)&&reportedSpeed>=0?reportedSpeed:null;
 if(value===null&&lastPositionSample){
  const elapsed=(now-lastPositionSample.at)/1000;
  if(elapsed>=1&&elapsed<=20){const move=metres(p,lastPositionSample.p)/elapsed;if(move<38)value=move}
 }
 lastPositionSample={p,at:now};
 if(value!==null)filteredSpeed=filteredSpeed?filteredSpeed*.65+value*.35:value;
 return Math.max(0,filteredSpeed);
}
function stopAlertDistance(mps){
 // 18-25 seconds of notice, bounded for urban and extra-urban speeds.
 return Math.max(140,Math.min(400,Math.round((Math.max(mps,6)*22)/10)*10));
}
function planStopVoice(stopIndex,remaining,mps,offRoute,isDemo){
 if(offRoute||!$('voiceToggle').checked||stopIndex<0||remaining<0)return;
 const stop=current?.stops[stopIndex]?.stop;
 if(!stop)return;
 const threshold=stopAlertDistance(mps);
 let stage=spokenStopStages.get(stopIndex)||0;
 // Only trigger the first announcement once within the early warning window.
 if(stage===0&&remaining<=threshold){
  const name=stop.stop_name;
  if(enqueueVoice('Tra '+speechDistance(remaining)+', prossima fermata: '+name+'.','stop',{key:'stop:'+stopIndex,target:current?.offsets?.[stopIndex],
     build:left=>left!==null&&left<40?'Fermata in arrivo: '+name+'.':'Tra '+speechDistance(left??remaining)+', prossima fermata: '+name+'.'})){
   spokenStopStages.set(stopIndex,1);lastSpokenStop=stopIndex;
  }
  stage=spokenStopStages.get(stopIndex)||0;
 }
 // Optional final cue at short range; never at the same update as the first cue.
 if(stage===1&&remaining<=65&&remaining>=8&&lastSpokenStop===stopIndex&&
    (mps>2||isDemo)){
  // Queued behind any cue being read; replaces the early notice if that is still waiting.
  if(enqueueVoice('Fermata in arrivo: '+stop.stop_name+'.','stop',{key:'stop:'+stopIndex,target:current?.offsets?.[stopIndex]}))spokenStopStages.set(stopIndex,2);
 }
}
function turnAlertDistance(speed){
 // Speed-aware GPX geometry notices: give approximately 18 seconds of lead time.
 return Math.max(150,Math.min(350,Math.round((Math.max(6,speed)*18)/10)*10));
}
function planTurnVoice(turn,turnIndex,remaining,speed,distanceFromGPX,stopRemaining=Infinity){
 if(!turn?.verifiedRoad)return;
 if(!$('turnToggle').checked||!$('voiceToggle').checked||
    distanceFromGPX>85||remaining<15||!turn)return;
 // These are indicative geometry changes, not confirmed road manoeuvres.
 if(Number.isFinite(stopRemaining)&&stopRemaining>=0&&stopRemaining<170)return;
 const lead=turnAlertDistance(speed),stage=spokenTurnStages.get(turnIndex)||0;
 // Lower-case after "Tra circa 250 metri, …" like the iOS/Android voice ("alla rotonda").
 const text=String(turn.text||'').replace(/[.!?\s]+$/,''),label=text.charAt(0).toLocaleLowerCase('it')+text.slice(1);
 if(stage===0&&remaining<=lead){
  if(speak('Tra circa '+speechDistance(remaining)+', '+label+'.','turn',{key:'turn:'+turnIndex,target:turn.at,
     build:left=>left!==null&&left<=85?'Tra poco, '+label+'.':'Tra circa '+speechDistance(left??remaining)+', '+label+'.'})){
   spokenTurnStages.set(turnIndex,1);lastSpokenTurn=turnIndex;
  }
 }else if(stage===1&&remaining<=85){
  if(speak('Tra poco, '+label+'.','turn',{key:'turn:'+turnIndex,target:turn.at}))spokenTurnStages.set(turnIndex,2);
 }
}
// Speed limits and fixed enforcement: same rules as NativeRoute (iOS/Android).
// A limit is shown only with a precise fix (±15 m, ≤8 m from the GPX) and when
// one single value covers the whole uncertainty window inside validated guidance.
function guidanceCovers(from,to){
 const coverage=current?.guidanceCoverage;
 if(!coverage)return true;
 return (coverage.ranges||[]).some(r=>r[0]<=from&&from<=r[1]&&r[0]<=to&&to<=r[1]);
}
// OSM splits a road at every junction and roundabout and often leaves those short
// ways without maxspeed: the sign used to vanish for a few metres and come back.
// A gap of at most SPEED_BRIDGE_M between two stretches with the SAME limit is
// joined (never across a different value). Rows are [from, to, km/h], in place.
const SPEED_BRIDGE_M=100;
function bridgeSpeedLimits(rows){
 rows.sort((a,b)=>a[0]-b[0]);
 for(let i=rows.length-1;i>0;i--){
  const p=rows[i-1],r=rows[i];
  if(p[2]===r[2]&&r[0]-p[1]<=SPEED_BRIDGE_M&&r[0]>=p[1]-1){p[1]=Math.max(p[1],r[1]);rows.splice(i,1)}
 }
 return rows;
}
// To SHOW a limit: precise GPS (±15 m), on the GPX (≤8 m) and one value all around.
// To KEEP the limit already shown (keeping): GPS up to ±30 m and up to 20 m from the
// GPX, as long as the bus is still inside a stretch with that same value.
function webSpeedLimit(along,accuracy,deviation,keeping=null){
 if(!Number.isFinite(along))return null;
 const keep=()=>{
  if(keeping===null||!(accuracy>=0&&accuracy<=30)||!(deviation>=0&&deviation<=20)||!guidanceCovers(along,along))return null;
  const row=(current?.speedLimits||[]).find(r=>r[0]<=along&&r[1]>along);
  return row&&row[2]===keeping?keeping:null;
 };
 if(!(accuracy>=0&&accuracy<=15)||!(deviation>=0&&deviation<=8))return keep();
 const radius=Math.max(8,accuracy+deviation),lower=along-radius,upper=along+radius;
 if(!guidanceCovers(lower,upper))return keep();
 const rows=(current?.speedLimits||[]).filter(r=>r[0]<=upper&&r[1]>lower).sort((a,b)=>a[0]-b[0]);
 if(!rows.length)return keep();
 const limit=rows[0][2];let through=lower;
 for(const r of rows){if(r[2]!==limit||r[0]>through)return keep();through=Math.max(through,r[1])}
 return through>upper?limit:keep();
}
function nextWebCamera(along,within,used=new Set()){
 let best=-1;
 (current?.roadCameras||[]).forEach((c,i)=>{
  if(used.has(i)||c.at<=along||c.at>along+within||!guidanceCovers(along,c.at))return;
  if(best<0||c.at<current.roadCameras[best].at)best=i;
 });
 return best;
}
// "Possibile …" when OSM does not say which driving direction the camera checks.
const cameraTitle=c=>(c.certain===false?'Possibile ':'')+(c.kind==='redLight'?(c.certain===false?'controllo semaforico':'Controllo semaforico'):(c.certain===false?'autovelox fisso':'Autovelox fisso'));
function hideRoadSafety(){
 shownSpeedLimit=null;
 const sign=$('speedLimitSign'),alert=$('roadAlert');
 if(sign){sign.hidden=true;sign.textContent='';sign.removeAttribute('aria-label')}
 if(alert)alert.hidden=true;
}
let shownSpeedLimit=null;
function updateRoadSafety(along,accuracy,deviation,speed){
 const limit=webSpeedLimit(along,accuracy,deviation,shownSpeedLimit),sign=$('speedLimitSign');
 shownSpeedLimit=limit;
 sign.hidden=limit===null;sign.textContent=limit??'';
 if(limit===null)sign.removeAttribute('aria-label');else sign.setAttribute('aria-label','Limite di velocità '+limit+' chilometri orari');
 const shown=deviation<45?nextWebCamera(along,350):-1,alert=$('roadAlert');
 alert.hidden=shown<0;
 if(shown>=0){const c=current.roadCameras[shown];alert.textContent=cameraTitle(c)+' · '+niceDistance(c.at-along)}
 if(deviation>=45)return;
 const index=nextWebCamera(along,Math.max(120,Math.min(250,speed*12)),spokenRoadCameras);
 if(index<0)return;
 const camera=current.roadCameras[index],title=cameraTitle(camera).toLowerCase();
 if(camera.at-along<15)return;
 if(enqueueVoice('Tra circa '+speechDistance(camera.at-along)+', '+title+'.','normal',
   {key:'camera:'+index,target:camera.at,build:left=>left===null||left<15?null:'Tra circa '+speechDistance(left)+', '+title+'.'}))
  spokenRoadCameras.add(index);
}
function updatePosition(p,accuracy=0,reportedSpeed=null,isDemo=false,reportedHeading=null){lastNavPoint=p;
 if(!current)return;
 const {points,dists,offsets,stops}=current;
 if(!isDemo&&accuracy>110){voicePositionOk=false;hideRoadSafety();setDriveTurn(words('drive.suspended'),words('drive.checkGps'),'warning');$('gpsStatus').textContent='GPS poco preciso ±'+Math.round(accuracy)+' m';return}
 lastFix=p;
 if(!isDemo){realGpsFix={lat:p.lat,lng:p.lng};realGpsFixAt=Date.now();}
 const speed=speedEstimate(p,reportedSpeed,isDemo);
 {const box=$('driveSpeed');if(box){const kmh=Math.round(speed*3.6);box.hidden=!Number.isFinite(kmh);$('driveSpeedValue').textContent=Number.isFinite(kmh)?kmh:''}}
 updateDriveNight();
 // Keep the center on the GPS position even when the vehicle is off the Academy line.
 // Poor fixes are rejected above; the heading still comes from the GPX.
 followStableCamera(p,isDemo);
 let near=stableRouteMatch(p,points,dists,speed,isDemo,accuracy);
 if(near.offRoute||near.d>180){
  voicePositionOk=false;hideRoadSafety();setDriveTurn(words('drive.suspended'),words('drive.offRoute'),'warning');
  $('gpsStatus').textContent='GPS fuori dal GPX · '+Math.round(near.d)+' m';
  $('navStatus').textContent='Posizione distante dal percorso Academy';
  $('turnHint').textContent='Avvisi sospesi finché la posizione non torna affidabile';
  if(!isDemo)sayOffRoute(near.d);
  return;
 }
 if(near.recovering||near.waiting){
  voicePositionOk=false;hideRoadSafety();setDriveTurn(words('drive.suspended'),near.d>85?words('drive.offRoute'):words('drive.checkGps'),'warning');
  $('gpsStatus').textContent='GPS · riallineamento al GPX';
  $('navStatus').textContent='Verifica avanzamento sul percorso';
  $('turnHint').textContent='Ricalcolo posizione: avvisi in attesa';
  if(!isDemo)sayOffRoute(near.d);
  return;
 }
 // Prevent map and stop list from moving backwards due to GPS jitter.
 // (the shared tracker may correct a wrong position backwards: it never jitters back)
 if(near.along<lastAlong-30&&!near.fromTracker)near={...near,along:lastAlong};
 const along=near.along;
 // A capolinea is often also GTFS stop #1: on departure, the next alert is stop #2.
 if(firstVoiceFix){
  firstVoiceFix=false;
  if(stops.length>1&&offsets[0]<=50&&Math.abs(along-offsets[0])<30)nextStopIdx=1;
 }
 if(near.fromTracker&&along<lastAlong-60){let k=0;while(k<offsets.length&&offsets[k]+35<along)k++;nextStopIdx=Math.min(nextStopIdx,k)}
 lastAlong=near.fromTracker?along:Math.max(lastAlong,along-30);
 {const next=nextEventText(along);if(next!==driveNextEvent){driveNextEvent=next;renderDriveStatus()}}
 splitWebRoute(along);
 shiftTrack(along,near.d);
 switchPromptCheck(along,near.d);
 // Queued cues use this position to recompute their distance when they are read.
 voiceAlong=along;voicePositionOk=near.d<100;
 updateNavigationHeading(points,dists,along);
 $('gpsStatus').textContent=isDemo?'Simulazione':accuracy?'GPS ±'+Math.round(accuracy)+' m':'GPS attivo';
 $('navStatus').textContent=current.trip.trip_headsign||'Corsa in corso';
 // This value must move forward only once the stop is actually passed.
 const previousStopIdx=nextStopIdx;
 while(nextStopIdx<stops.length&&along>offsets[nextStopIdx]+35){stopPassed(stops[nextStopIdx],isDemo);nextStopIdx++}
 // Avoid rebuilding every stop DOM node on every GPS update.
 if(nextStopIdx!==previousStopIdx)renderStops();
 globalThis.Passeggeri?.tick(along,nextStopIdx);
 const done=stops.length>0&&nextStopIdx>=stops.length;
 const remaining=done?0:Math.max(0,offsets[nextStopIdx]-along);
 $('nextName').textContent=!stops.length?'Nessuna fermata associata':done?'Capolinea raggiunto':stops[nextStopIdx].stop.stop_name;
 $('nextDetail').textContent=!stops.length?'Solo geometria GPX':done?'Fine della corsa':'Fermata '+(nextStopIdx+1)+' di '+stops.length;
 $('nextDistance').textContent=!stops.length?'—':done?'✓':niceDistance(remaining);
 $('progressBar').style.width=Math.min(100,Math.max(0,along/(dists.at(-1)||1)*100))+'%';
 $('progressLabel').textContent=nextStopIdx+' / '+stops.length+' fermate';
 const toEnd=Math.max(0,(dists.at(-1)||0)-along);
 // Departure from the first stop (capolinea): the first measure of the deviation.
 if(!departureMeasured&&stops.length&&offsets[0]<=50&&along>offsets[0]+35){departureMeasured=true;if(stopDelaySec===null)stopPassed(stops[0],isDemo)}
 if(stops.length&&!done)setDriveStop(stops[nextStopIdx].stop.stop_name,niceDistance(remaining),stopTimeInfo(stops[nextStopIdx]));
 else setDriveStop(stops.length?words('drive.terminus'):words('drive.onlyGpx'),niceDistance(toEnd)+' '+words('drive.toEnd'));
 if(stops.length&&!done&&near.d<100){
  planStopVoice(nextStopIdx,remaining,speed,false,isDemo);
 }
 const covered=current.guidanceCoverage?.ranges?.find(r=>along>=r[0]&&along<=r[1]);
 const turnIndex=turns.findIndex(t=>t.at>along+15&&t.at<along+650&&(!current.guidanceCoverage||covered&&t.at<=covered[1]));
 if(turnIndex>=0){
  const turn=turns[turnIndex],d=turn.at-along;
  $('turnHint').textContent=turn.verifiedRoad?
   turn.text+' tra '+niceDistance(d)+' · GPX Academy':
   'Possibile svolta a '+turn.side+' tra '+niceDistance(d)+' (GPX indicativo)';
  planTurnVoice(turn,turnIndex,d,speed,near.d,stops.length&&!done?remaining:Infinity);
 }else $('turnHint').textContent=done?'Corsa completata':current.guidanceCoverage&&!covered?'Manovre non disponibili in questo tratto · segui il GPX':'Segui il tracciato GPX';
 // Driving panel: next verified manoeuvre inside validated guidance, as in the iOS app.
 const driveTurn=turns.find(t=>t.verifiedRoad&&t.at>along&&(!current.guidanceCoverage||covered&&t.at<=covered[1]));
 if(driveTurn)setDriveTurn(niceDistance(driveTurn.at-along),driveTurn.text,driveTurn.kind==='roundabout'?'roundabout':driveTurn.side==='sinistra'?'left':'right');
 else if(!current.guidanceCoverage||covered)setDriveTurn(niceDistance(toEnd),words('drive.followGpx'),'up');
 else setDriveTurn(words('drive.uncovered'),words('drive.noGuidance'),'up');
 updateRoadSafety(along,isDemo?0:accuracy,near.d,speed);
 // Cues held during a GPS dropout resume as soon as the position is reliable again.
 drainVoice();
 // Map already follows the actual GPS fix, not the snapped GPX coordinate.
 if(!locationMarker)locationMarker=L.circleMarker([p.lat,p.lng],{radius:9,color:'#fff',weight:3,fillColor:'#0c55eb',fillOpacity:1}).addTo(map);
 else locationMarker.setLatLng([p.lat,p.lng]);
 if(navigationFullscreen)locationMarker.setStyle({opacity:0,fillOpacity:0});
 if(accuracy&&!isDemo&&!navigationFullscreen){
  if(!accuracyCircle)accuracyCircle=L.circle([p.lat,p.lng],{radius:accuracy,weight:1,color:'#4288ff',fillOpacity:.08}).addTo(map);
  else accuracyCircle.setLatLng([p.lat,p.lng]).setRadius(accuracy)
 }
}
function stopNavigation(){
 if(nativeActive){nativePost({type:'stop'});nativeActive=false}
 hideRoadSafety();
 // Immediately stop browser position updates and speech on manual exit.
 if(watcher!==null){navigator.geolocation.clearWatch(watcher);watcher=null}
 if(simulation){clearInterval(simulation);simulation=null}
 clearInterval(gpsTimer);gpsTimer=null;saveNavRun(null);
 resetVoiceGuidance();leaveNavigationView();
 $('stopNav').disabled=true;$('startNav').disabled=!current;$('demoBtn').disabled=!current;
 $('gpsStatus').textContent='GPS inattivo';
}
// ---- Corsa interrotta (pagina ricaricata, app chiusa dal telefono) ----
// The trip being driven is written on the device and erased when it ends: found at the next
// opening, it is offered with one button. A shift has its own ("Riprendi").
const NAV_RUN_KEY='lineapilot-nav-run',interruptedRun=(()=>{try{const r=JSON.parse(localStorage.getItem(NAV_RUN_KEY)||'null');return r&&Number.isFinite(+r.id)&&Date.now()-r.at<3*3600e3?r:null}catch{return null}})();
function saveNavRun(run){try{if(run)localStorage.setItem(NAV_RUN_KEY,JSON.stringify(run));else localStorage.removeItem(NAV_RUN_KEY)}catch{}}
function navRunNow(demo){
 const r=current?.academy;if(!r)return null;
 return {id:r._detour?.base??r.id,name:r.name,at:Date.now(),trip:current.trip?.trip_id||null,detours:(r._detour?.parts||[]).map(p=>+p.communication),demo:!!demo,shift:!!(shiftRun&&!shiftRun.sim)};
}
let resumeOffered=interruptedRun&&!interruptedRun.demo&&!interruptedRun.shift?interruptedRun:null;
// Same GPX (with the same detours) and same stops as before.
async function reopenRun(run){
 await academyReady;await deviazioniReady;
 const base=academy.find(r=>r.id===+run.id);if(!base)return false;
 const parts=(run.detours||[]).map(n=>{const route=(deviazioniData?.routes||[]).find(r=>+r.base===base.id&&!r.combined&&+r.communication===n),communication=route&&Deviazioni.communication(deviazioniData,n);
  return route&&Deviazioni.usable(communication)?{route,communication,window:Deviazioni.windows(communication).at(-1)||null}:null}).filter(Boolean);
 detourContext={parts,offs:new Set()};
 try{pickAcademyRoute(base,false)}finally{detourContext=null}
 if(!current)return false;
 if(run.trip){
  if(!feed)await Promise.race([feedReady,new Promise(r=>setTimeout(r,6000))]);
  const trip=feed&&[...feed.tripsByRoute.values()].flat().find(t=>t.trip_id===run.trip),kept=trip?stopsAfterSwitch(current.academy,trip,[]):null;
  if(kept)showAcademyRoute(true,kept.trip,kept.stops);
 }
 return true;
}
async function resumeInterrupted(){
 const run=resumeOffered;resumeOffered=null;if(!run)return;
 primeSpeech(); // inside the tap
 globalThis.LineaUI?.show('linee');
 if(!await reopenRun(run)){toast('Percorso non più disponibile');return}
 showWizardStep(2);startGPS();
}
// iPhone/Android: the phone closed the web page to free memory while the native guide went
// on. The page finds its trip (and its shift) again and tells the app that it can go on.
async function resumeFromNative(run){
 if(!run)return;
 try{
  if(run.shift){
   const saved=savedShiftRun();
   if(saved){shiftRun=saved;setShiftDate(saved.date);shiftRunSchool(saved);$('shiftSearch').value=saved.code;$('shiftResume').hidden=true;await searchShift()}
  }
  await reopenRun(run);
  if(shiftRun&&shiftRun.routeId==null)shiftRun.routeId=current?.academy?.id;
  if(shiftRun)showWizardStep(2);
  navDemo=!!run.demo;enterNavigationView();nativeActive=true;saveNavRun(run);
  $('stopNav').disabled=false;$('startNav').disabled=true;$('demoBtn').disabled=true;
 }catch(e){console.error('Ripresa',e)}
 nativePost({type:'webResumed'});
}
async function startGPS(simulated=false){
 if(globalThis.LineaStatus&&!LineaStatus.allows())return;
 const demo=simulated===true;navDemo=demo;
 if(!current?.academy){toast('Seleziona un GPX ufficiale');return}
 primeSpeech(); // still inside the tap: Safari needs it before the await below
 const selection=current;
 $('startNav').disabled=true;
 await Promise.all([roadGuidanceReady,Promise.race([loadTicketData(),new Promise(r=>setTimeout(r,1500))])]);
 if(current!==selection)return;
 if(!turns.some(t=>t.verifiedRoad))toast('Istruzioni stradali non disponibili: segui il GPX sulla mappa');
 stopNavigation();
 if(nativeMode){
  // Native GPS and voice keep running independently of the WKWebView lifecycle.
  const route={
   name:current.academy.name,
   coverage:current.guidanceCoverage||{complete:false,percent:0,ranges:[]},
   speedLimits:current.speedLimits||[],
   roadCameras:current.roadCameras||[],
   stopCoordinates:current.stops.map(s=>[s.stop.lat,s.stop.lng]),
   points:current.points.map(p=>[p.lat,p.lng]),
   offsets:current.offsets,
   stops:current.stops.map(s=>s.stop?.stop_name||''),
   stopTowns:globalThis.LineaUI?.stopTowns(current)||null,
   stopsSummary:globalThis.LineaUI?.stopsSummary?.(current)||'',
   stopTimes:current.stops.map(s=>gtfsSeconds(s.arrival||s.departure)),
   arrows:routeArrows(),
   turns:turns.filter(t=>t.verifiedRoad).map(t=>({at:t.at,side:t.side,kind:t.kind||'turn',text:t.verifiedRoad?t.text:null,verifiedRoad:!!t.verifiedRoad})),
   tickets:nativeTicketPayload(),
   ticketRoute:{category:current.academy.category||'',line:String(current.academy.line||'').trim(),name:current.academy.name||'',aliases:Tickets.evidenceLines(current.academy)}
  };
  if(route.points.length<2){toast('Percorso non valido');return}
  setupVoice();lastAlong=0;lastSpokenStop=-1;lastSpokenTurn=-1;nextStopIdx=0;renderStops();
  enterNavigationView();
  nativeActive=true;
  const run=navRunNow(demo);saveNavRun(run);
  const ok=nativePost({type:'start',resume:run,route,demo,demoSpeed:demo?demoSpeed():1,demoStartM:takeDemoStart(demo),alternative:nativeAlternative(),routeInfo:routeInfoText(current?.academy),shiftSplitM:shiftRun&&current?.academy?.id===shiftRun.routeId?shiftRun.split??null:null,shiftSplitPause:!!shiftRun?.splitPause,shiftTerminus:!!(shiftRun&&current?.academy?.id===shiftRun.routeId),pins:globalThis.Passeggeri?.list()||[],voice:$('voiceToggle').checked,turnVoice:$('turnToggle').checked,voiceId:voicePreferences.id,rate:voicePreferences.rate});
  if(!ok){nativeActive=false;leaveNavigationView();toast('Impossibile avviare il GPS nativo');return}
  $('gpsStatus').textContent='GPS nativo in avvio…';
  setVoiceStatus(demo?'SIMULAZIONE · posizione virtuale':'Voce italiana nativa · mantieni l’app in primo piano');
  $('stopNav').disabled=false;$('startNav').disabled=true;$('demoBtn').disabled=true;
  return;
 }
 setupVoice();
 if(!('geolocation'in navigator)){toast('GPS non disponibile nel browser');return}
 if(!window.isSecureContext){toast('Per il GPS occorre HTTPS oppure localhost');return}
 lastAlong=0;lastSpokenStop=-1;lastSpokenTurn=-1;nextStopIdx=0;renderStops();
 enterNavigationView();activateNavigationVoice();$('gpsStatus').textContent='Ricerca GPS…';
 saveNavRun(navRunNow(false));startWebGps();
 $('stopNav').disabled=false;$('startNav').disabled=true;$('demoBtn').disabled=true;
}
async function startDemo(){if(!current)return;primeSpeech();if(nativeMode){await startGPS(true);return}stopNavigation();setupVoice();enterNavigationView();activateNavigationVoice();simIndex=takeDemoStart(true);lastAlong=simIndex;navDemo=true;lastSpokenStop=-1;lastSpokenTurn=-1;nextStopIdx=0;renderStops();const dist=current.dists.at(-1);const advance=Math.max(12,Math.min(40,dist/180));function tick(){const point=pointAt(current.points,current.dists,simIndex);updatePosition(point,0,null,true);simIndex+=advance;if(simIndex>dist+90){stopNavigation();$('navStatus').textContent='Simulazione completata';toast('Simulazione completata')}}tick();simulation=setInterval(tick,700/demoSpeed());$('stopNav').disabled=false;$('startNav').disabled=true;$('demoBtn').disabled=true;toast('Simulazione attiva: non è la tua posizione reale');}
// Native GTFS transfer: URLSession downloads the ZIP, then sends base64 chunks
// over WKScriptMessageHandler. No fetch/XHR to a WebKit custom URL scheme.
let nativeGtfsPending=null;
window.lineaPilotGTFSReceive=(id,type,payload)=>{
 const pending=nativeGtfsPending;
 if(!pending||pending.id!==id)return;
 if(type==='chunk'){
  try{
   const raw=atob(payload);
   const bytes=new Uint8Array(raw.length);
   for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
   pending.parts.push(bytes);
   pending.total+=bytes.length;
   if(pending.total>100*1024*1024)throw Error('GTFS supera 100 MB');
  }catch(err){nativeGtfsPending=null;clearTimeout(pending.timeout);pending.reject(err)}
 }else if(type==='done'){
  nativeGtfsPending=null;clearTimeout(pending.timeout);
  if(pending.total<1000){pending.reject(Error('GTFS scaricato ma vuoto'));return}
  const first=pending.parts[0];
  if(!first||first[0]!==0x50||first[1]!==0x4b){
   pending.reject(Error('Il server non ha restituito un archivio ZIP valido'));return
  }
  pending.resolve(new Blob(pending.parts,{type:'application/zip'}));
 }else if(type==='error'){
  nativeGtfsPending=null;clearTimeout(pending.timeout);
  pending.reject(Error(String(payload||'Errore download nativo')));
 }
};
async function downloadGTFSBlob(forceDownload=false){
 if(!window.webkit?.messageHandlers?.lineaPilot){
  const res=await fetch(FEED,forceDownload?{cache:'no-store'}:{});
  if(!res.ok)throw Error('HTTP '+res.status);
  return await res.blob();
 }
 if(nativeGtfsPending)throw Error('Download GTFS già in corso');
 return await new Promise((resolve,reject)=>{
  const id='gtfs-'+Date.now()+'-'+Math.random().toString(36).slice(2);
  const timeout=setTimeout(()=>{
   if(nativeGtfsPending?.id===id){
    nativeGtfsPending=null;
    reject(Error('Download GTFS scaduto: controlla la rete e riprova'));
   }
  },180000);
  nativeGtfsPending={id,resolve,reject,parts:[],total:0,timeout};
  if(!nativePost({type:'downloadGTFS',id,url:FEED,refresh:forceDownload})){
   clearTimeout(timeout);nativeGtfsPending=null;
   reject(Error('Comunicazione con il motore iOS non disponibile'));
  }
 });
}
// GTFS is loaded automatically during startup; manual upload controls are removed.
document.addEventListener('visibilitychange',()=>{
 if(!navigationFullscreen)return;
 if(document.hidden)setVoiceStatus('Schermo non attivo: GPS e voce potrebbero sospendersi',true);
 else{
  setVoiceStatus('App riaperta · verifica gli annunci');
  keepScreenOn();
  if(watcher!==null){gpsLastAt=Date.now();gpsAsked=0;watchWebGps()}
  try{
   if('speechSynthesis'in window&&!window.LineaPilotAndroid){
    if(speechSynthesis.paused)speechSynthesis.resume();
    // After a lock/background Safari can keep a dead utterance "speaking".
    if(!voiceBusy&&(speechSynthesis.speaking||speechSynthesis.pending)){speechSynthesis.cancel();voiceLastCancel=Date.now()}
   }
  }catch(e){console.warn(e)}
 }
});
$('driveRepeat').addEventListener('click',repeatNavigationInstruction);
$('driveSwitch').addEventListener('click',()=>switchRouteAlternative(null));
$('driveSwitchChange').addEventListener('click',()=>{if(switchPromptPost){window.lineaPilotNativeReceive?.(switchPromptPost.type,switchPromptPost);return}switchRouteAlternative(switchPromptPart==null?null:{part:switchPromptPart})});
$('driveSwitchStay').addEventListener('click',hideSwitchPrompt);
$('driveRecenter').addEventListener('click',recenterOnRealGPS);
$('driveCompass').addEventListener('click',()=>{driveNorthUp=!driveNorthUp;$('driveCompass').setAttribute('aria-pressed',String(driveNorthUp));$('driveCompass').setAttribute('aria-label',driveNorthUp?'Orienta nella direzione di marcia':'Orienta a nord');applyDriveHeading()});
$('driveVoiceToggle').addEventListener('click',()=>{
 const toggle=$('voiceToggle');toggle.checked=!toggle.checked;toggle.dispatchEvent(new Event('change'));renderDriveVoiceButton();
 if(toggle.checked){primeSpeech();if(!nativeActive){resetVoiceGuidance();if(setupVoice())enqueueVoice('Annunci attivi.','normal')}}
});
$('testVoice').addEventListener('click',()=>{resetVoiceGuidance();if(!$('voiceToggle').checked){toast('Attiva prima gli annunci vocali');return}if(nativeMode){syncVoiceSettings();nativePost({type:'testVoice'});return}if(!speak('Prova audio LineaPilot. Tra duecento metri, prossima fermata.','stop'))toast('Sintesi vocale non disponibile: controlla il volume e le impostazioni di Safari');});
$('voiceToggle').addEventListener('change',()=>{if(nativeActive)nativePost({type:'settings',voice:$('voiceToggle').checked,turnVoice:$('turnToggle').checked});if(!$('voiceToggle').checked){resetVoiceGuidance();setVoiceStatus('Voce disattivata')}else setVoiceStatus('Voce attiva')});
$('turnToggle').addEventListener('change',()=>{if(nativeActive)nativePost({type:'settings',voice:$('voiceToggle').checked,turnVoice:$('turnToggle').checked})});
$('showRoute').addEventListener('click',selectTrip);$('startNav').addEventListener('click',startGPS);$('stopNav').addEventListener('click',()=>{stopNavigation();$('navStatus').textContent='Navigazione terminata'});$('demoBtn').addEventListener('click',startDemo);$('recenterBtn').addEventListener('click',recenterOnRealGPS);
function openDB(){return new Promise((resolve,reject)=>{
 const req=indexedDB.open('lineapilot-db',1);
 req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('feeds'))req.result.createObjectStore('feeds')};
 req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||Error('Database GTFS non accessibile'));
})}
async function saveZip(blob,key='biv'){
 // Bytes, not a Blob: Safari can refuse to keep a Blob, and the file was downloaded every time.
 const bytes=blob instanceof ArrayBuffer?blob:await blob.arrayBuffer();
 const db=await openDB();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('feeds','readwrite');
  tx.objectStore('feeds').put(bytes,key);
  tx.oncomplete=()=>{db.close();resolve()};
  tx.onerror=()=>{db.close();reject(tx.error||Error('Salvataggio GTFS fallito'))};
 });
}
async function readCachedZip(key='biv'){
 const db=await openDB();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('feeds','readonly'),req=tx.objectStore('feeds').get(key);
  req.onsuccess=()=>{db.close();const r=req.result;resolve(!r?null:r instanceof Blob?r:new Blob([r],{type:'application/zip'}))};
  req.onerror=()=>{db.close();reject(req.error||Error('Lettura GTFS salvato fallita'))};
 });
}
let feedInitialization=null;
function setFeedState(state,title,detail){
 const el=$('feedTitle'),dot=$('feedDot');
 el.textContent=title;
 dot.dataset.state=state;
 $('retryFeed').hidden=state!=='error';
 if(detail)status(detail);
 $('dataStatus').textContent=state==='ready'?'GTFS pronto':state==='error'?'GTFS non disponibile':'GTFS…';
}
async function initializeGTFS(forceDownload=false){
 if(feedInitialization)return feedInitialization;
 feedInitialization=(async()=>{
  $('retryFeed').hidden=true;
  setFeedState('loading','Preparazione fermate…','Controllo dei dati Busitalia salvati sul dispositivo.');
  try{
   let needsRefresh=forceDownload;
   if(!forceDownload){
    let cached=null;
    try{cached=await readCachedZip()}catch(e){console.warn('Cache GTFS non accessibile:',e)}
    if(cached&&cached.size>=1000){
     try{
      const parsed=await getGTFS(cached);
      handleFeed(parsed);
      setFeedState('ready','Fermate disponibili','GTFS Busitalia già presente sul dispositivo: nessun download necessario.');
      return true;
     }catch(err){needsRefresh=true;console.warn('GTFS in cache non valido, recupero nuovi dati:',err);
      // The timetable used before the last update.
      try{const prev=await readCachedZip('biv-prev');if(prev){handleFeed(await getGTFS(prev));await saveZip(prev);saveGtfsMeta({checked:0});setFeedState('ready','Fermate disponibili','Orari Busitalia della versione precedente.');return true}}catch(e){console.warn(e)}
     }
    }
   }
   setFeedState('loading','Caricamento fermate…','Download GTFS Busitalia automatico in corso.');
   const zip=await downloadGTFSBlob(needsRefresh);
   if(!zip||zip.size<1000)throw Error('Archivio GTFS vuoto o non valido');
   const parsed=await getGTFS(zip);
   handleFeed(parsed);
   let cached=true;
   try{await saveZip(zip);saveGtfsMeta({at:Date.now(),checked:Date.now()})}catch(err){cached=false;console.warn('GTFS non salvabile:',err)}
   setFeedState('ready','Fermate disponibili',cached
    ?'GTFS Busitalia pronto e conservato per i prossimi avvii.'
    :'GTFS Busitalia pronto; la memoria locale non è disponibile e potrebbe essere necessario riscaricarlo.');
   return true;
  }catch(err){
   console.error('Caricamento GTFS:',err);
   setFeedState('error','Fermate non disponibili','Errore GTFS Busitalia: '+(err?.message||String(err))+
    '. Il catalogo Academy resta utilizzabile, ma gli annunci delle fermate richiedono il GTFS.');
   return false;
  }finally{feedInitialization=null}
 })();
 return feedInitialization;
}
// ---- Orari Busitalia: un controllo al giorno ----
// The timetable was downloaded once and never again. Now, once a day and never while driving,
// it is downloaded in the background; it replaces the one kept only when it is complete and
// still valid. The previous one stays on the device as a reserve.
const GTFS_META='lineapilot-gtfs-meta',GTFS_DAY_MS=24*3600e3,GTFS_RETRY_MS=3*3600e3;
function gtfsMeta(){try{return JSON.parse(localStorage.getItem(GTFS_META)||'{}')||{}}catch{return {}}}
function saveGtfsMeta(change){try{localStorage.setItem(GTFS_META,JSON.stringify({...gtfsMeta(),...change}))}catch{}}
function gtfsLastDay(calendar,dates){
 const days=[...(calendar||[]).map(c=>c.end_date),...(dates||[]).filter(d=>d.exception_type==='1').map(d=>d.date)].filter(d=>/^\d{8}$/.test(d||''));
 return days.reduce((a,b)=>a>b?a:b,'');
}
// Quick check of a downloaded file, without building the whole timetable in memory.
async function gtfsOutline(blob){
 const zip=await JSZip.loadAsync(blob),files=Object.values(zip.files),of=n=>files.find(f=>f.name.split('/').pop().toLowerCase()===n+'.txt');
 const read=async n=>{const f=of(n);return f?parseCSV(await f.async('string')):[]};
 if(!of('stop_times'))throw Error('orari mancanti');
 const [routes,trips,stops,calendar,dates]=await Promise.all(['routes','trips','stops','calendar','calendar_dates'].map(read));
 return {routes:routes.length,trips:trips.length,stops:stops.length,last:gtfsLastDay(calendar,dates)};
}
const gtfsIdle=()=>!navigationFullscreen&&!nativeActive;
let gtfsChecking=null;
function refreshGTFSDaily(){
 const m=gtfsMeta(),now=Date.now();
 if(gtfsChecking||!feed||!gtfsIdle()||navigator.onLine===false||now-(m.checked||0)<GTFS_DAY_MS||now-(m.tried||0)<GTFS_RETRY_MS)return gtfsChecking||Promise.resolve(false);
 saveGtfsMeta({tried:now});
 return gtfsChecking=(async()=>{
  const zip=await downloadGTFSBlob(true);if(!zip||zip.size<1000)throw Error('file vuoto');
  if(!gtfsIdle())return false;                     // a trip started: tried again later
  const old=await readCachedZip().catch(()=>null),bytes=b=>b.arrayBuffer().then(x=>new Uint8Array(x));
  if(old&&old.size===zip.size&&(await DataStore.gitSha(await bytes(old)))===(await DataStore.gitSha(await bytes(zip)))){saveGtfsMeta({checked:Date.now(),at:m.at||Date.now()});return false}
  const fresh=await gtfsOutline(zip),count=map=>[...map.values()].reduce((n,x)=>n+x.length,0),today=todayISO().replace(/-/g,'');
  const usedLast=gtfsLastDay(feed.calendar,feed.calendarDates);
  if(fresh.routes<feed.routes.length*.5||fresh.trips<count(feed.tripsByRoute)*.5||fresh.stops<feed.stopsById.size*.5)throw Error('file incompleto');
  if(fresh.last&&fresh.last<today&&!(usedLast&&usedLast<today))throw Error('orari già scaduti');
  if(old)await saveZip(old,'biv-prev').catch(()=>{});
  await saveZip(zip);saveGtfsMeta({checked:Date.now(),at:Date.now()});
  // Used at once only when nothing is being prepared or driven, else from the next opening.
  if(gtfsIdle()&&!shiftRun&&!current){handleFeed(await getGTFS(zip));if(shiftShown)renderShift()}
  return true;
 })().catch(e=>{console.info('Orari Busitalia non aggiornati:',e.message);return false}).finally(()=>{gtfsChecking=null;globalThis.LineaUI?.refresh?.()});
}
/** "Scaricati il 22/12/2026 · validi fino al 31/01/2027" (page Altro). */
function gtfsDateText(){
 if(!feed)return 'Non disponibili';
 const m=gtfsMeta(),last=gtfsLastDay(feed.calendar,feed.calendarDates),day=t=>new Date(t).toLocaleDateString('it-IT');
 return [m.at?'Scaricati il '+day(m.at):'Data di scaricamento non nota',last?'validi fino al '+last.slice(6)+'/'+last.slice(4,6)+'/'+last.slice(0,4):'',m.checked?'controllati il '+day(m.checked):''].filter(Boolean).join(' · ');
}
$('retryFeed').addEventListener('click',()=>initializeGTFS(true));
if(!nativeMode&&'serviceWorker'in navigator){
 // The new version is prepared in the background; it is opened when the page is not being
 // looked at and nothing is running, else at the next opening.
 const had=!!navigator.serviceWorker.controller;let fresh=false;
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had)fresh=true});
 navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>{
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){r.update().catch(()=>{});return}if(fresh&&!navigationFullscreen&&!shiftRun&&!current)location.reload()});
 }).catch(console.warn);
 navigator.storage?.persist?.().catch(()=>{});
}
const academyReady=loadAcademy();
syncNativeRoutePreview();
loadTicketData();
const feedReady=initializeGTFS();
feedReady.then(ok=>{if(ok&&!navigator.webdriver)setTimeout(refreshGTFSDaily,15000)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!navigator.webdriver)setTimeout(refreshGTFSDaily,5000)});


// Three explicit steps; stop variants are confirmed by the driver.
let wizardStep=0;
function refreshReadySummary(){
 $('readyRoute').textContent=current?.academy?.name||'Scegli un percorso';
 // Departure bay of the line (corsie.js); hidden for urban lines and lines not in the table.
 const corsia=current?.academy&&globalThis.Corsie?Corsie.label(current.academy,ticketData):'';
 $('readyCorsia').textContent=corsia;$('readyCorsia').hidden=!corsia;
 const shiftText=typeof shiftReadyText==='function'?shiftReadyText():'';$('readyShift').textContent=shiftText;$('readyShift').hidden=!shiftText;
 $('readyStops').textContent=current?.academy?._evidence?.serviceStatus==='out-of-service'?'Trasferimento fuori servizio: nessuna fermata passeggeri prevista.':current?.stops?.length?current.stops.length+' fermate associate'+(current.stopProposal?.reviewRequired?' · proposta confermata ('+Math.round(current.stopProposal.coverage*100)+'% del GPX)':'')+' · '+niceDistance(current.dists.at(-1)):'Nessuna fermata associata: annunci fermata non disponibili.';
 const count=turns.filter(t=>t.verifiedRoad).length,coverage=current?.guidanceCoverage;
 $('readyGuidance').textContent=coverage?(coverage.complete?
  (count?count+' manovre stradali disponibili':'GPX verificato senza manovre stradali da annunciare'):
  'Copertura stradale parziale: '+coverage.percent+'% del GPX · '+count+' manovre. Nei tratti non coperti segui il GPX; gli annunci delle fermate associate restano disponibili.'):
  'Manovre stradali non disponibili per questo GPX. La mappa e le fermate associate restano disponibili.';
 if(current?.guidanceDate)$('readyGuidance').textContent+=' · dati del '+new Date(current.guidanceDate).toLocaleDateString('it-IT');
 $('readyGuidance').dataset.ready=coverage?.complete?'yes':coverage?'partial':'no';
}
function showWizardStep(step){
 wizardStep=Math.max(0,Math.min(2,step));
 ['wizardRoute','wizardStops','wizardReady'].forEach((id,i)=>$(id).hidden=i!==wizardStep);
 document.querySelectorAll('.wizard-progress span').forEach((el,i)=>{
  if(i===wizardStep)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
 });
 $('wizardBack').hidden=wizardStep===0;
 $('wizardNext').hidden=wizardStep===2;
 $('wizardNext').textContent=wizardStep===1&&current?.academy?._evidence?.serviceStatus!=='out-of-service'?'Continua senza fermate':'Continua';
 refreshReadySummary();
 document.querySelector('.sidebar-scroll').scrollTop=0;
 window.scrollTo({top:0,behavior:'smooth'});
 if(wizardStep===1&&selectedOfficial&&feed&&!academyGtfsMatches.size)findGtfsForAcademy();
 globalThis.LineaUI?.onWizard(wizardStep);
}
$('wizardBack').addEventListener('click',()=>showWizardStep(wizardStep-1));
$('wizardNext').addEventListener('click',()=>{
 if(!current?.academy){toast('Scegli prima il percorso ufficiale');return}
 if(wizardStep===1&&$('academyGtfsTrip').value&&!current.stops.length){
  toast('Conferma le fermate con «Usa queste fermate», oppure deseleziona la variante');return;
 }
 showWizardStep(wizardStep+1);
});
$('mergeOfficial').addEventListener('click',()=>{if(current?.reliable)showWizardStep(2)});
showWizardStep(0);

// ---- Il mio turno: turni.json (scripts/build_turni.py) + turni.js ----------
// Search a shift, start its first trip, and at every terminus choose between the
// next trip and a pause. The GPX of each trip comes from turni.json, the driver's
// own choices (saved on this device) or the GTFS timetable of that departure.
function saveShiftChoices(){try{localStorage.setItem('lineapilot-shift-choices',JSON.stringify(shiftChoices))}catch{}}
function todayISO(d=new Date()){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
// Shift simulation: virtual positions along each GPX and a virtual clock, 1x to 10x.
const SHIFT_SIM_SPEEDS=[1,2,5,10];
let shiftSimSpeed=(()=>{try{const v=+localStorage.getItem('lineapilot-sim-speed');return SHIFT_SIM_SPEEDS.includes(v)?v:1}catch{return 1}})();
let shiftClock=null;
function demoSpeed(){return shiftRun?.sim||detourPreview?.sim?shiftSimSpeed:1}
// "Simula deviazione" starts 1.5 km before the detour instead of at the terminus.
function demoStartM(){if(shiftSimStartM!=null)return shiftSimStartM;if(resumeSimPoint&&current?.points?.length)return Math.max(0,nearestOnShape(resumeSimPoint,current.points,current.dists).along-40);const d=current?.academy?._detour;return !shiftRun?.sim&&detourPreview?.sim&&d?Math.max(0,(d.leaveAtM||0)-1500):0}
function setShiftClock(minutes){shiftClock={base:minutes,at:Date.now()}}
function setShiftSimSpeed(v){
 if(shiftClock)setShiftClock(shiftNow()); // keep the virtual time, change only the pace
 shiftSimSpeed=v;try{localStorage.setItem('lineapilot-sim-speed',String(v))}catch{}
 document.querySelectorAll('.shift-speed button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.speed===v)));
}
function shiftSpeedPicker(){
 const box=shiftEl('div','shift-speed');box.setAttribute('role','group');box.setAttribute('aria-label','Velocità della simulazione');
 box.append(shiftEl('span','','Velocità simulazione'));
 for(const v of SHIFT_SIM_SPEEDS){const b=shiftButton(v+'x','',()=>setShiftSimSpeed(v));b.dataset.speed=v;b.setAttribute('aria-pressed',String(v===shiftSimSpeed));box.append(b)}
 return box;
}
function saveShiftRun(){if(shiftRun?.sim)return;try{if(shiftRun)localStorage.setItem('lineapilot-shift-run',JSON.stringify(shiftRun));else localStorage.removeItem('lineapilot-shift-run')}catch{}}
// Every data file goes through DataStore (datastore.js): the newest copy kept on the device,
// else the app's own. loadJSONLocalFile reads only the app's own copy.
function loadJSONLocal(url){
 if(globalThis.DataStore&&DataStore.DATASETS.includes(String(url).replace(/^\.\//,'')))return DataStore.get(String(url).replace(/^\.\//,''));
 return loadJSONLocalFile(url);
}
function loadJSONLocalFile(url){
 return fetch(url).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()}).catch(()=>new Promise((resolve,reject)=>{
  const x=new XMLHttpRequest();x.open('GET',url);
  x.onload=()=>{try{if(x.status&&x.status!==200)throw Error('HTTP '+x.status);resolve(JSON.parse(x.responseText))}catch(e){reject(e)}};
  x.onerror=()=>reject(Error('rete'));x.send();
 }));
}
function newerVariazioni(a,b){return !a?b:!b?a:String(b.updatedAt||'')>String(a.updatedAt||'')?b:a}
async function loadVariazioni(){
 if(globalThis.DataStore){try{variazioniData=await loadJSONLocal(VARIAZIONI_URL)}catch(e){variazioniData=null}if(shiftShown)renderShift();if(typeof renderDetourList==='function')renderDetourList();return}
 let cached=null;try{cached=JSON.parse(localStorage.getItem('lineapilot-turni-variazioni')||'null')}catch{}
 try{variazioniData=newerVariazioni(await loadJSONLocal(VARIAZIONI_URL),cached)}catch(e){variazioniData=cached}
 try{
  const response=await fetch(VARIAZIONI_REMOTE+'?t='+Date.now(),{cache:'no-store'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const remote=await response.json();
  if(Array.isArray(remote?.communications)&&newerVariazioni(variazioniData,remote)===remote&&remote.updatedAt!==variazioniData?.updatedAt){
   variazioniData=remote;try{localStorage.setItem('lineapilot-turni-variazioni',JSON.stringify(remote))}catch{}
  }
 }catch(e){console.info('Variazioni turni online non raggiungibili',e.message)}
 if(shiftShown)renderShift();
}
const variazioniReady=loadVariazioni();
function shiftNotices(day,query,dateISO){return Turni.variations?.(variazioniData,day,query,dateISO)||[]}
function italianDate(iso){const d=isoDate(iso);return d.getDate()+' '+['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'][d.getMonth()]}
function loadTurni(){
 if(turniData)return Promise.resolve(turniData);
 if(!turniPromise)turniPromise=loadJSONLocal(TURNI_URL).then(d=>{if(!d?.days)throw Error('formato non valido');turniData=d;return d})
  .catch(e=>{turniPromise=null;$('shiftHint').textContent='Turni non disponibili: '+e.message;return null});
 return turniPromise;
}
// Date of the shown shift (a market-day detour depends on the weekday).
function isoDate(iso){const [y,m,d]=String(iso||'').split('-').map(Number);return y?new Date(y,m-1,d):new Date()}
function shiftDateOf(shift){return isoDate(shift?.date||$('shiftDay').value)}
function shiftPlan(leg,shift=shiftShown){return Turni.routeOn(leg,shiftChoices,shiftDateOf(shift))}
function shiftRoute(leg,shift=shiftShown){const id=shiftPlan(leg,shift).route;return id===null?null:academy.find(r=>r.id===id)||null}
function shiftMarketText(m){return 'Deviazione mercatale del '+m.day.toLowerCase()+(m.place?' · '+(academyMarketPlace({_evidence:{marketPlace:m.place}})||m.place):'')}
function toggleShiftMarket(leg,normal){if(normal)shiftChoices[Turni.marketKey(leg)]='normal';else delete shiftChoices[Turni.marketKey(leg)];saveShiftChoices()}
// Next 7 days in the day menu: the weekday decides feriale/sabato/festivo and the market detours.
function fillShiftDays(){
 const select=$('shiftDay'),names=['Dom','Lun','Mar','Mer','Gio','Ven','Sab'],labels={weekday:'Feriale',saturday:'Sabato',holiday:'Festivo'};
 select.replaceChildren();
 for(let i=0;i<7;i++){const d=new Date();d.setDate(d.getDate()+i);
  select.add(asOption(todayISO(d),(i===0?'Oggi · ':i===1?'Domani · ':'')+names[d.getDay()]+' '+String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')+' · '+labels[Turni.dayFor(d)]))}
}
function shiftTitle(text){return Turni.tripText(text).toLocaleLowerCase('it').replace(/(^|[\s.'’(-])(\p{L})/gu,(x,a,b)=>a+b.toLocaleUpperCase('it')).replace(/\s*-\s*/g,' - ')}
// The bays of the table are those of Padova bus station: shown only for trips leaving from Padova.
function shiftCorsia(leg,route){return route&&globalThis.Corsie&&/^\s*(PD|PADOVA)\b/i.test(leg.desc)?Corsie.label(route,ticketData):''}
function shiftEl(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
// The bus to drive comes from the Bacheca (bacheca.js); the shift documents only have the
// "turno vettura", which is not the number of the bus and never changes: both are shown.
function legBus(shift,leg){return globalThis.Bacheca?.bus?.(shift,leg)||''}
function vehicleText(shift,leg){const b=legBus(shift,leg);return [b?'vettura '+b:'',leg.vehicle?'turno vettura '+leg.vehicle:''].filter(Boolean).join(' · ')}
function vehicleChange(shift,a,b){
 if(!a||!b)return '';const x=legBus(shift,a),y=legBus(shift,b);
 return (x&&y?x!==y:a.vehicle&&b.vehicle&&a.vehicle!==b.vehicle)?vehicleText(shift,b):'';
}
function shiftInfoText(leg,shift=shiftShown){
 if(leg.kind==='standby')return (leg.type==='Disp.'?'Disponibilità':'Attesa')+(leg.note?' · '+leg.note:'');
 return (leg.note?shiftTitle(leg.note).replace(/^./,c=>c.toUpperCase()):'Trasferimento')+(vehicleText(shift,leg)?' · '+vehicleText(shift,leg):'');
}
// The GTFS trip of a shift row: same line (E013V, E013…) leaving at the same minute;
// with several (different calendars) the one arriving at the shift's arrival time.
function shiftGtfsTrip(leg,route=shiftRoute(leg)){
 if(!feed||!leg?.line)return null;
 const hhmm=v=>String(v||'').slice(0,5).replace(/^(\d):/,'0$1:');
 const lines=new Set([leg.line,leg.line.replace(/[VZ]$/,'')].map(x=>x.toUpperCase()));
 const all=[];
 for(const r of feed.routes){
  if(!lines.has(String(r.route_short_name||'').toUpperCase())||r._stopAuthority==='supplemental')continue;
  for(const t of feed.tripsByRoute.get(r.route_id)||[])all.push({trip:t,times:feed.timesByTrip.get(t.trip_id)||[]});
 }
 const found=all.filter(f=>hhmm(f.times[0]?.departure)===leg.dep);
 if(found.length)return (found.find(f=>hhmm(f.times.at(-1)?.arrival)===leg.arr)||found[0]).trip;
 // No trip at exactly that time (the GTFS can list it a few minutes off, or not list that
 // run): the trip of the same line that starts and ends where this GPX does, closest in
 // time. Its stops are then checked against the GPX like any associated trip.
 const pts=route?.points;if(!pts?.length)return null;
 const start={lat:pts[0][0],lng:pts[0][1]},end={lat:pts.at(-1)[0],lng:pts.at(-1)[1]};
 const minutes=t=>{const m=/^(\d+):(\d\d)/.exec(String(t||''));return m?+m[1]*60+ +m[2]:null};
 const want=minutes(leg.dep);
 const fits=all.filter(f=>{const a=f.times[0]?.stop,b=f.times.at(-1)?.stop;return f.times.length>1&&a&&b&&metres(a,start)<500&&metres(b,end)<500})
  .map(f=>({...f,gap:Math.abs((minutes(f.times[0].departure)??9999)-want)}))
  .sort((x,y)=>x.gap-y.gap||y.times.length-x.times.length);
 return fits[0]?.trip||null;
}
// Stops of a trip started from the shift: among the stop sequences that line up with the
// whole GPX, the one with the most stops (the GTFS trip of that very departure first when
// it has as many). Accepted: complete GTFS trips; a trip with a few stops off this GPX left
// out (>= 95% of the GPX); the part of a longer trip that covers >= 97% of the GPX; two GTFS
// trips one after the other covering >= 95%. Every one is checked stop by stop, in order,
// against the GPX (RouteStops.match), like a trip associated by hand.
const shiftStopCache=new Map();
function shiftStopVariants(route){
 const key=route.id+'|'+route.points.length;
 if(!shiftStopCache.has(key)){
  let list=[];
  try{list=uniqueAcademyVariants(buildAcademyMatches(route).results)}catch(e){console.warn(e)}
  shiftStopCache.set(key,list);
 }
 return shiftStopCache.get(key);
}
function shiftStopRank(v){
 if(!v.reviewRequired)return 1;
 if(v.association==='detour-subset'&&v.coverage>=.95)return 2;
 if(v.association==='subsequence'&&v.coverage>=.97)return 3;
 if(v.association==='chain'&&v.legs.length<=2&&v.coverage>=.95)return 4;
 return null;
}
// Stops of a detour communication: suspended stops are left out of the trip (they are not
// on the detour, and must not be announced), temporary ones are added where they lie.
// Suspended stops are named by GTFS id or by name (a trailing " R" counts as the same stop).
function detourStopKey(name){return String(name||'').toUpperCase().replace(/\s+R$/,'').replace(/\s+/g,' ').trim()}
function withoutSuspendedStops(route,stops){
 const list=route?._detour?.suspendedStops;if(!list?.length||!Array.isArray(stops))return stops;
 const ids=new Set(list.map(String)),names=new Set(list.map(detourStopKey));
 return stops.filter(x=>!ids.has(String(x.stop?.stop_id))&&!names.has(detourStopKey(x.stop?.stop_name)));
}
function withTemporaryStops(route,stops,offsets,points,dists){
 const extra=route?._detour?.temporaryStops;if(!extra?.length)return {stops,offsets};
 const rows=stops.map((s,i)=>({s,at:offsets[i]}));
 extra.forEach((t,k)=>{
  const p={lat:+t.near?.[0],lng:+t.near?.[1]};if(!Number.isFinite(p.lat)||!Number.isFinite(p.lng))return;
  const hit=nearestOnShape(p,points,dists);if(hit.d>60)return; // not on this GPX (other direction)
  rows.push({s:{stop:{stop_id:'provvisoria-'+route._detour.communication+'-'+k,stop_name:t.name,lat:p.lat,lng:p.lng,temporary:true},arrival:'',departure:'',temporary:true},at:hit.along});
 });
 rows.sort((a,b)=>a.at-b.at);
 return {stops:rows.map(r=>r.s),offsets:rows.map(r=>r.at)};
}
function shiftStopsFor(route,exactTrip){
 if(!feed||!route||route._evidence?.serviceStatus==='out-of-service')return null;
 const pts=route.points.map(([lat,lng])=>({lat,lng})),dists=shapeMetrics(pts);
 const found=[];
 if(exactTrip){
  const stops=withoutSuspendedStops(route,(feed.timesByTrip.get(exactTrip.trip_id)||[]).filter(x=>x.stop&&Number.isFinite(x.stop.lat)&&Number.isFinite(x.stop.lng)));
  if(stops.length>=2&&feed.routesById.get(exactTrip.route_id)?._stopAuthority!=='supplemental'){
   const m=matchStopsStrict(stops,pts,dists);
   if(m.ok)found.push({trip:exactTrip,stops,rank:0,error:m.meanError,exact:true});
  }
 }
 for(const v of shiftStopVariants(route)){
  const rank=shiftStopRank(v);
  if(rank!==null)found.push({trip:v.trip,stops:withoutSuspendedStops(route,v.stops),rank,error:v.averageError||0,association:v.association});
 }
 found.sort((a,b)=>b.stops.length-a.stops.length||a.rank-b.rank||a.error-b.error);
 return found[0]||null;
}
// Several GPX fit a trip: the GTFS trip leaving at that time tells which one passes by its stops.
function shiftResolveWithGtfs(shift){
 if(!feed)return 0;
 let resolved=0;
 for(const leg of shift.legs){
  if(Turni.legState(leg,shiftChoices)!=='needs-choice')continue; // independent of the date
  const lines=new Set([leg.line,leg.line.replace(/[VZ]$/,'')]);
  const routes=feed.routes.filter(r=>lines.has(String(r.route_short_name||'').toUpperCase()));
  let stops=null;
  for(const r of routes){for(const t of feed.tripsByRoute.get(r.route_id)||[]){
   const times=feed.timesByTrip.get(t.trip_id)||[];
   if(String(times[0]?.departure||'').slice(0,5).padStart(5,'0')===leg.dep.padStart(5,'0')){stops=times.map(x=>x.stop).filter(s=>s&&Number.isFinite(s.lat));break}
  }if(stops)break}
  if(!stops?.length)continue;
  const shapes=new Map(leg.options.map(id=>{const r=academy.find(x=>x.id===id);const pts=r?r.points.map(([lat,lng])=>({lat,lng})):[];return [id,{pts,dist:pts.length?shapeMetrics(pts):[]}]}));
  const id=Turni.pickByStops(leg.options,stops,(s,routeId)=>{const sh=shapes.get(routeId);return sh?.pts.length?nearestOnShape(s,sh.pts,sh.dist).d:Infinity});
  if(id!==null){leg.route=id;leg.routeFrom='gtfs';resolved++}
 }
 return resolved;
}
function renderShift(){
 const box=$('shiftResult');box.replaceChildren();
 const shift=shiftShown;box.hidden=!shift;
 if(!shift)return;
 shiftResolveWithGtfs(shift);
 const info=Turni.summary(shift),day=turniData.days[shift.day],buses=[...new Set(shift.legs.map(l=>legBus(shift,l)).filter(Boolean))];
 const card=shiftEl('div','shift-summary');
 const head=shiftEl('div','shift-summary-head');head.append(shiftEl('strong','',shift.code),shiftEl('span','',info.start+' → '+info.end));
 card.append(head,shiftEl('span','',info.trips+(info.trips===1?' corsa':' corse')+(buses.length?' · '+(buses.length===1?'vettura ':'vetture ')+buses.join(', '):'')+(info.vehicles.length?' · '+(info.vehicles.length===1?'turno vettura ':'turni vettura ')+info.vehicles.join(', '):'')+(info.pause>=20?' · pausa '+Turni.duration(info.pause):'')));
 const ev=w=>shift.events?.find(e=>e.what.startsWith(w))?.time;
 if(ev('Pre turno'))card.append(shiftEl('span','','Presa servizio '+ev('Pre turno')+(ev('Post turno')?' · fine '+ev('Post turno'):'')+(shift.depot?' · deposito '+shiftTitle(shift.depot):'')));
 // Urban (G…) and extraurban shifts come from different documents, each with its date.
 const docs=day.documents||[],doc=docs.find(d=>/^G/.test(shift.code)===(/URBANO/i.test(d.name)&&!/EXTRAURBANO/i.test(d.name))),valid=doc?.validFrom||day.validFrom;
 card.append(shiftEl('small','',day.label+(valid?' · turni validi dal '+valid:'')));
 // Changed by a company communication from this date: the app still has the previous version.
 for(const n of shiftNotices(shift.day,shift.code,shift.date)){
  const box=shiftEl('div','shift-notice');
  box.append(shiftEl('strong','',(n.kind==='suppressed'?'Turno soppresso':n.kind==='new'?'Turno nuovo':'Turno modificato')+' dal '+italianDate(n.from)+' · comunicazione n. '+n.number));
  box.append(shiftEl('span','',n.kind==='suppressed'?'Non è più in servizio da questa data.':'Nell’app c’è ancora la versione precedente: controlla orari e corse su '+(n.where||'Portale Movimento')+'.'));
  if(n.trips.length){const ul=shiftEl('ul','');n.trips.forEach(t=>ul.append(shiftEl('li','',t)));box.append(ul)}
  card.append(box);
 }
 const date=shiftDateOf(shift),states=shift.legs.map(l=>Turni.legState(l,shiftChoices,date));
 const chips=shiftEl('div','shift-chips');
 const count=k=>states.filter(s=>s===k).length;
 if(count('ok'))chips.append(shiftEl('span','chip ok',count('ok')+' GPX pronti'));
 if(count('needs-choice'))chips.append(shiftEl('span','chip warn',count('needs-choice')+' da scegliere'));
 if(count('missing'))chips.append(shiftEl('span','chip bad',count('missing')+' senza GPX'));
 card.append(chips);box.append(card);
 const list=shiftEl('ol','shift-legs'),marked=shiftMarkedLeg(shift);
 shift.legs.forEach((leg,i)=>{
  const prev=shift.legs[i-1],gap=prev?Turni.minutes(leg.dep)-Turni.minutes(prev.arr):0;
  if(gap>=20){const p=shiftEl('li','shift-pause','Pausa '+prev.arr+' – '+leg.dep+' · '+Turni.duration(gap));list.append(p)}
  const item=shiftEl('li','shift-leg '+(Turni.driven(leg)?'driven':'info'));
  if(i===marked){item.classList.add('current');item.setAttribute('aria-current','step')}
  item.append(shiftEl('span','shift-time',leg.dep));
  const body=shiftEl('div','shift-body');
  if(!Turni.driven(leg)){body.append(shiftEl('strong','',shiftInfoText(leg)),shiftEl('small','','fino alle '+leg.arr+' · senza navigazione'))}
  else{
   body.append(shiftEl('strong','',(leg.kind==='empty'?'Diretta · ':'')+shiftTitle(leg.desc).replace(/\s+-\s+/g,' → ')));
   const meta=shiftEl('div','shift-meta'),route=shiftRoute(leg);
   const indicator=route?routeIndicator(route):'';
   if(indicator)meta.append(shiftEl('span','chip led',indicator));
   meta.append(shiftEl('span','chip line',leg.line||'—'));
   const corsia=shiftCorsia(leg,route);
   if(corsia)meta.append(shiftEl('span','chip line',corsia));
   meta.append(shiftEl('span','shift-arr','arrivo '+leg.arr));
   body.append(meta);
   const plan=shiftPlan(leg,shift);
   if(plan.market){
    // Market day: the detour GPX is chosen automatically; the normal route stays one tap away.
    const box=shiftEl('div','shift-market'+(plan.marketOff?' off':''));
    const mr=academy.find(r=>r.id===plan.market.route);
    box.append(shiftEl('strong','',plan.marketOff?'Percorso normale al posto della deviazione mercatale':shiftMarketText(plan.market)));
    if(!plan.marketOff&&mr)box.append(shiftEl('small','','GPX deviazione: '+mr.name+' · GPX '+mr.id));
    box.append(shiftButton(plan.marketOff?'Usa la deviazione mercatale':'Usa il percorso normale','shift-market-toggle',()=>{toggleShiftMarket(leg,!plan.marketOff);renderShift()}));
    body.append(box);
   }else if(leg.market?.length){
    const days=[...new Set(leg.market.map(m=>m.day.toLowerCase()))].join(' e ');
    body.append(shiftEl('small','shift-source','Il '+days+': deviazione mercatale scelta in automatico'));
   }
   const journey=shiftJourney(i,shift);
   if(journey)body.append(shiftEl('small','shift-source',journey.part===0
    ?(journey.pause?'Prosegue dopo '+journey.pause+' min':'Prosegue senza fermarsi')+' con la corsa successiva sul GPX '+journey.route.id+' '+journey.route.name
    :'Stesso viaggio della corsa precedente: GPX '+journey.route.id));
   else if(leg.journey?.part===0&&shift.legs[i+1]&&shiftPlan(shift.legs[i+1],shift).route===null)
    body.append(shiftEl('small','shift-source','Scegli il GPX della corsa delle '+shift.legs[i+1].dep+': le due corse proseguiranno sullo stesso percorso'));
   const detourBox=shiftDetourBox(leg,shift,()=>renderShift());
   if(detourBox)body.append(detourBox);
   const pickable=shiftPickable(i,shift);
   if(states[i]==='missing')body.append(shiftEl('small','shift-missing',pickable?'Nessun GPX trovato in automatico: puoi sceglierne uno qui sotto, altrimenti la guidi senza navigazione':'Nessun GPX trovato per questa corsa: la guidi senza navigazione'));
   if(!(states[i]==='missing'&&!pickable)&&!(plan.market&&!plan.marketOff)){
    const label=shiftEl('label','shift-choice');
    const select=document.createElement('select');select.setAttribute('aria-label','GPX della corsa delle '+leg.dep);
    const ids=[...new Set([leg.route,...(leg.options||[]),...(leg.alternatives||[]),Turni.routeFor(leg,shiftChoices)].filter(Number.isInteger))];
    if(states[i]==='needs-choice')select.add(asOption('','Scegli il GPX ('+ids.length+' simili)…'));
    if(states[i]==='missing')select.add(asOption('','Scegli un GPX…'));
    for(const id of ids){const r=academy.find(x=>x.id===id);if(r)select.add(asOption(String(id),r.name+' · GPX '+id))}
    // Any other GPX with the places of the trip in its name, to choose by hand.
    const more=Turni.similar(leg,academy).filter(id=>!ids.includes(id));
    if(more.length){
     const group=document.createElement('optgroup');
     group.label='Altri GPX con '+Turni.places(leg.desc).map(p=>shiftTitle(p.join(' '))).join(', ')+' ('+more.length+')';
     for(const id of more){const r=academy.find(x=>x.id===id);if(r)group.append(asOption(String(id),r.name+' · GPX '+id))}
     select.append(group);
    }
    // GPX of the next trip that also start where this one starts: chosen here, the two
    // trips are driven as one (Padova → Maserà, then Maserà → … → Agna on one GPX).
    const listed=new Set([...ids,...more]);
    const onward=shiftOnward(i,shift).filter(id=>!listed.has(id));onward.forEach(id=>listed.add(id));
    if(onward.length){
     const group=document.createElement('optgroup');
     group.label='Proseguono con la corsa delle '+shift.legs[i+1].dep+' ('+onward.length+')';
     for(const id of onward){const r=academy.find(x=>x.id===id);if(r)group.append(asOption(String(id),r.name+' · GPX '+id))}
     select.append(group);
    }
    // Every GPX of the line, for anything the lists above miss.
    const sameLine=shiftLineRoutes(leg).filter(id=>!listed.has(id));
    if(sameLine.length){
     const group=document.createElement('optgroup');
     group.label='Tutti i GPX della linea '+shiftLineNumber(leg)+' ('+sameLine.length+')';
     for(const id of sameLine){const r=academy.find(x=>x.id===id);if(r)group.append(asOption(String(id),r.name+' · GPX '+id))}
     select.append(group);
    }
    select.value=plan.normal!==null?String(plan.normal):'';
    select.addEventListener('change',()=>{if(!select.value)return;const id=+select.value;shiftChoices[Turni.legKey(leg)]=id;shiftChoices[Turni.tripKey(leg)]=id;saveShiftChoices();renderShift()});
    label.append(select);body.append(label);
    if(leg.routeFrom==='gtfs'&&states[i]==='ok')body.append(shiftEl('small','shift-source','GPX scelto con l’orario GTFS delle '+leg.dep));
   }
  }
  if(leg.note&&Turni.driven(leg))body.append(shiftEl('small','shift-note','Nota: '+leg.note));
  item.append(body);list.append(item);
 });
 box.append(list);
 const actions=shiftEl('div','shift-actions');
 const act=shiftActions(shift),{running,simulating}=act;
 const start=shiftEl('button','shift-start',act.start.label);
 start.type='button';start.disabled=act.start.disabled;start.addEventListener('click',act.start.run);
 actions.append(start);
 if(act.now){
  const go=shiftEl('button','shift-start',act.now.label);go.type='button';go.addEventListener('click',act.now.run);
  start.className='shift-secondary';start.textContent=act.start.labelLater;
  actions.prepend(go);
 }
 // Simulation: smaller, purple, under the real start, so the two cannot be confused.
 const sim=shiftEl('button','shift-sim',act.sim.label);
 sim.type='button';sim.disabled=act.sim.disabled;sim.addEventListener('click',act.sim.run);
 actions.append(sim,shiftSpeedPicker());
 if(running||simulating){const end=shiftEl('button','shift-end',simulating?'Termina simulazione':'Termina turno');end.type='button';end.addEventListener('click',endShift);actions.append(end)}
 box.append(actions);renderShift.key=shiftViewKey(shift);
 globalThis.LineaUI?.refresh();
}
// The list was drawn once: after a trip, a pause or simply time passing, its frame and its
// buttons still spoke of the trip before. Drawn again when it is looked at, only if changed.
function shiftViewKey(shift){const act=shiftActions(shift);return [shift.code,shift.date,shift.day,shiftMarkedLeg(shift),act.start.label,act.now?.label,act.sim.label].join('|')}
function refreshShiftView(){if(shiftShown&&!navigationFullscreen&&!$('shiftResult').hidden&&renderShift.key!==shiftViewKey(shiftShown))renderShift()}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshShiftView()});
async function searchShift(){
 const query=$('shiftSearch').value;
 if(!query.trim()){shiftShown=null;renderShift();$('shiftHint').textContent='Scrivi il numero del turno, es. P085 o GL016M.';return}
 const data=await loadTurni();if(!data)return;
 await variazioniReady;await academyReady;
 const date=$('shiftDay').value,day=Turni.dayFor(isoDate(date));
 syncShiftSchool();
 const key=Turni.dayKey(data,day,query,shiftNonSchool(),date);
 // The communications change the school-day shifts: the non-school document is newer and complete.
 const notice=shiftNotices(key,query,date)[0];
 // A shift suppressed by a communication is not offered from its date on.
 const shift=notice?.kind==='suppressed'?null:Turni.find(data,key,query);
 shiftShown=shift?{...shift,date,legs:shift.legs.map(l=>({...l}))}:null;
 const com=n=>' dal '+italianDate(n.from)+' (comunicazione n. '+n.number+')';
 if(notice?.kind==='suppressed')$('shiftHint').textContent='Il turno '+Turni.code(query)+' è soppresso'+com(notice)+'.';
 else if(!shift&&notice?.kind==='new')$('shiftHint').textContent='Il turno '+Turni.code(query)+' è nuovo'+com(notice)+' e non è ancora nell’app: consultalo su '+(notice.where||'Portale Movimento')+'.'+(notice.trips.length?' Variazioni indicate: '+notice.trips.join('; ')+'.':'');
 else if(!shift){const near=Turni.suggest(data,key,query);$('shiftHint').textContent='Turno '+Turni.code(query)+' non trovato nei turni '+data.days[key]?.label.toLowerCase()+(near.length?'. Forse: '+near.join(', '):'')+'.'+otherCalendarHint(data,day,key,query,date)}
 else $('shiftHint').textContent='';
 renderShift();
}
// The same code in the other weekday calendar: says to change "Scolastico / Non scolastico".
function otherCalendarHint(data,day,key,query,date){
 if(day!=='weekday')return '';
 const other=key==='weekdayns'?'weekday':Turni.dayKey(data,day,query,true,date);
 if(other===key||!Turni.find(data,other,query))return '';
 return ' C’è nel calendario '+(other==='weekdayns'?'non scolastico':'scolastico')+': cambia la scelta qui sopra.';
}
function currentShift(){
 if(!shiftRun||!turniData)return null;
 if(shiftShown?.code===shiftRun.code&&shiftShown.date===shiftRun.date)return shiftShown;
 const s=Turni.find(turniData,shiftRun.day,shiftRun.code);
 if(s){shiftShown={...s,date:shiftRun.date,legs:s.legs.map(l=>({...l}))};shiftResolveWithGtfs(shiftShown)}
 return shiftShown;
}
// A trip of the shift starts only with its stops: while the timetable is still being read the
// window waits for it. Without network the driver is told, and can still leave with the GPX alone.
let stopsWait=0;
function waitShiftStops(index){
 const run=shiftRun,ticket=++stopsWait,valid=()=>ticket===stopsWait&&shiftRun===run&&shiftSheetState==='stops';
 shiftRun.index=index;openShiftSheet('stops');
 if(!nativeMode)primeSpeech(); // sound on the web needs the tap, not what comes seconds later
 const box=$('shiftSheetBody').querySelector('#shiftStopsWait'),without=()=>shiftButton('Avvia senza fermate','shift-secondary',()=>{if(valid())startShiftLeg(index,true)});
 const slow=setTimeout(()=>{if(valid()&&!box.querySelector('button'))box.append(shiftEl('p','shift-place','Ci sta mettendo più del solito: la rete potrebbe essere lenta.'),without())},12000);
 initializeGTFS().catch(()=>false).then(()=>{
  clearTimeout(slow);if(!valid())return;
  if(feed){const shift=currentShift();if(shift)shiftResolveWithGtfs(shift);startShiftLeg(index);return}
  box.replaceChildren(shiftEl('p','shift-place','Fermate non disponibili: controlla la connessione a internet e riprova.'),
   shiftButton('Riprova','shift-start',()=>{if(valid())waitShiftStops(index)}),without());
 });
}
function startShiftLeg(index,withoutStops=false){
 const shift=currentShift();if(!shift)return;
 const leg=shift.legs[index];if(!leg)return;
 if(!feed&&!withoutStops&&leg.kind==='service'){waitShiftStops(index);return}
 shiftRun.index=index;saveShiftRun();shiftAlong=0;shiftArrivedFor=null;
 // Back to back with the next or previous trip on one GPX (Padova → Noale → Treviso).
 const journey=shiftJourney(index,shift);
 const own=shiftRoute(leg),route=journey?journey.route:own;
 shiftRun.split=journey?.part===0?journey.split:null;shiftRun.splitPause=!!(journey&&journey.pause>0);
 if(!route){openShiftSheet(Turni.legState(leg,shiftChoices,shiftDateOf(shift))==='needs-choice'?'choose':'missing');return}
 const plan=shiftPlan(leg,shift);
 const notes=[];
 if(plan.market&&!plan.marketOff)notes.push(shiftMarketText(plan.market)+': GPX '+route.id+' (percorso normale dall’elenco del turno)');
 const detour=shiftDetour(leg,shift,journey);
 for(const f of detour?.parts||[])if(!detour.offs.has(+f.communication.number))notes.push(detourTitle(f)+' (percorso normale dall’elenco del turno)');
 closeShiftSheet();
 try{document.activeElement?.blur?.()}catch{}
 // The shift decides the detour from the trip's own times, not from the clock.
 detourContext={parts:detour?.parts||[],offs:detour?.offs||new Set()};
 try{pickAcademyRoute(route,false)}finally{detourContext=null}
 shiftRun.routeId=current?.academy?.id??route.id;
 if(shiftRun.split!=null&&current?.academy?._detour)shiftRun.split=journeySplitOn(journey,current.points,current.dists);
 saveShiftRun();
 // Stops of this very trip (GTFS, same line and departure): announced like an associated trip.
 const gtfsTrip=leg.kind!=='service'?null:journey?journeyTrip(shift,journey):shiftGtfsTrip(leg,route);
 // On a temporary detour, the trip's stops that lie on the detour GPX (same rule as the switch).
 const onDetour=current?.academy?._detour&&gtfsTrip?stopsAfterSwitch(current.academy,gtfsTrip,[]):null;
 const stopPick=leg.kind!=='service'?null:onDetour||shiftStopsFor(current?.academy||route,gtfsTrip);
 if(stopPick)showAcademyRoute(true,stopPick.trip,stopPick.stops);
 else if(gtfsTrip)showAcademyRoute(true,gtfsTrip);
 const stopCount=current?.stops?.length||0;
 shiftRun.stops=stopCount;
  if(leg.kind==='service'&&!stopCount)notes.push(!feed?'Fermate non ancora disponibili (orari GTFS in caricamento): navigazione sul GPX':gtfsTrip?'Fermate della corsa non allineate al GPX: navigazione senza annunci fermate':'Corsa delle '+leg.dep+' non trovata negli orari GTFS: navigazione senza annunci fermate');
 if(notes.length)toast(notes.join(' · '));
 showWizardStep(2);
 if(shiftRun.sim){setShiftClock(Turni.minutes(leg.dep));if(journey?.part===1)shiftSimStartM=Math.max(0,journeySplitOn(journey,current?.points,current?.dists)-40);startDemo()}
 else startGPS();
}
// Terminus: the end of the GPX, reached after driving most of it (start and end
// of a circular line are the same place).
function shiftTrack(along,distance){
 if(!shiftRun||!current?.academy||current.academy.id!==shiftRun.routeId||shiftArrivedFor===shiftRun.index)return;
 const total=current.dists.at(-1)||0;
 if(!(total>0)||!Number.isFinite(along))return;
 shiftAlong=Math.max(shiftAlong,along);
 // Where the next trip of the same journey begins (Noale on Padova → Noale → Treviso).
 if(shiftRun.split!=null&&along>=shiftRun.split-30&&distance<60&&shiftAlong>=shiftRun.split-30){shiftSplitReached();return}
 if(along>=total-50&&distance<60&&shiftAlong>=Math.min(total*.5,total-200))shiftArrived();
}
// Terminus of the current trip. On iOS and Android the native navigation detects it
// (even with the screen locked), says "Capolinea raggiunto" and sends 'arrived': the
// drive screen stays a few seconds so the sentence is not cut, then the shift sheet opens.
function shiftArrived(delay=0){
 if(!shiftRun||shiftArrivedFor===shiftRun.index)return;
 // End of a journey GPX reached while still on its first trip (the point where the next
 // trip starts was not detected): both trips are done. With a stop in between, an
 // arrival there is the stop, not the end.
 const shift=currentShift(),journey=shiftRun.split!=null?shiftJourney(shiftRun.index,shift):null;
 if(journey&&journey.part===0&&(current?.academy?._detour?.base??current?.academy?.id)===journey.route.id){
  const end=journey.route.points.at(-1),fix=realGpsFix&&Date.now()-realGpsFixAt<120000?realGpsFix:null;
  const atEnd=journey.pause===0||(fix?metres(fix,{lat:end[0],lng:end[1]})<400:Number.isFinite(lastAlong)&&lastAlong>=(current.dists?.at(-1)||Infinity)-300);
  shiftRun.split=null;
  if(atEnd){shiftRun.index=journey.b;if(shiftArrivedFor===journey.b)return}
 }
 shiftArrivedFor=shiftRun.index;shiftRun.done=shiftRun.index;saveShiftRun();
 if(shiftRun.sim)setShiftClock(Turni.minutes(currentShift()?.legs[shiftRun.index]?.arr));
 const finish=()=>{stopNavigation();try{navigator.vibrate?.([200,100,200])}catch{};openShiftSheet('arrived')};
 if(delay)setTimeout(finish,delay);else finish();
}
// The screen stays on while the shift asks what to do next (terminus, trip to choose).
let shiftWakeLock=null;
function setShiftAwake(on){
 if(nativeMode){nativePost({type:'keepAwake',on:!!on});return}
 if(on&&!shiftWakeLock&&'wakeLock'in navigator)navigator.wakeLock.request('screen').then(l=>{shiftWakeLock=l;l.addEventListener('release',()=>{if(shiftWakeLock===l)shiftWakeLock=null})}).catch(()=>{});
 if(!on&&shiftWakeLock){try{shiftWakeLock.release()}catch{};shiftWakeLock=null}
}
// Real clock in minutes (not the simulation's), and the first driven trip not yet arrived.
function shiftClockNow(){const d=new Date();return d.getHours()*60+d.getMinutes()}
// A shift belongs to the day it starts: after midnight the clock goes on (00:10 = 24:10)
// until its last trip, plus two hours.
function yesterdayISO(){const d=new Date();d.setDate(d.getDate()-1);return todayISO(d)}
function dayClock(dateISO){return shiftClockNow()+(dateISO===yesterdayISO()?1440:0)}
function shiftDayOpen(dateISO,end){return dateISO===todayISO()||dateISO===yesterdayISO()&&end>1440&&dayClock(dateISO)<end+120}
function shiftIsNow(shift){return !!shift&&shiftDayOpen(shift.date,Turni.endClock(shift))}
function shiftIndexNow(shift){
 const now=dayClock(shift.date);
 return shift.legs.findIndex(l=>Turni.driven(l)&&Turni.clock(shift,l.arr)>now);
}
function shiftNow(){
 if(shiftRun?.sim&&shiftClock)return shiftClock.base+(Date.now()-shiftClock.at)/60000*shiftSimSpeed;
 return shiftRun?dayClock(shiftRun.date):shiftClockNow();
}
function closeShiftSheet(){if(!$('shiftSheet').hidden)setShiftAwake(false);$('shiftSheet').hidden=true;shiftSheetState=null;clearInterval(shiftTimer);shiftTimer=null}
function shiftButton(text,cls,onClick){const b=shiftEl('button',cls,text);b.type='button';b.addEventListener('click',onClick);return b}
function shiftNextCard(shift,next){
 const leg=shift.legs[next],route=shiftRoute(leg),card=shiftEl('div','shift-next');
 const wait=Turni.clock(shift,leg.dep)-shiftNow();
 card.append(shiftEl('small','','PROSSIMA CORSA'+(wait>0?' · tra '+Turni.duration(wait):'')));
 card.append(shiftEl('strong','',leg.dep+' '+shiftTitle(leg.desc)));
 const indicator=route?routeIndicator(route):'';
 if(indicator||shiftCorsia(leg,route)){const badge=shiftEl('div','shift-indicator');if(indicator)badge.append(shiftEl('b','',indicator));const c=shiftCorsia(leg,route);if(c)badge.append(shiftEl('span','',c));card.append(badge)}
 card.append(shiftEl('span','',[route?'GPX '+route.id:'GPX da scegliere','arrivo '+leg.arr,vehicleText(shift,leg)].filter(Boolean).join(' · ')));
 const plan=shiftPlan(leg,shift);
 if(plan.market){
  const m=shiftEl('div','shift-market'+(plan.marketOff?' off':''));
  m.append(shiftEl('strong','',plan.marketOff?'Percorso normale al posto della deviazione mercatale':shiftMarketText(plan.market)));
  m.append(shiftButton(plan.marketOff?'Usa la deviazione mercatale':'Usa il percorso normale','shift-market-toggle',()=>{toggleShiftMarket(leg,!plan.marketOff);openShiftSheet(shiftSheetState)}));
  card.append(m);
 }
 const detourBox=shiftDetourBox(leg,shift,()=>openShiftSheet(shiftSheetState));
 if(detourBox)card.append(detourBox);
 if(leg.note)card.append(shiftEl('span','shift-note','Nota: '+leg.note));
 return card;
}
function shiftBetween(shift,from,to,box){
 const info=Turni.between(shift,from,to);
 for(const notice of [globalThis.Bacheca?.warning?.(),globalThis.Bacheca?.alert?.()])if(notice)box.append(notice);
 const other=vehicleChange(shift,shift.legs[from],shift.legs[to]);
 if(other){const v=shiftEl('div','shift-vehicle');v.append(shiftEl('strong','','Cambio vettura'),shiftEl('span','','Passa a: '+other));box.append(v)}
 for(const leg of info.legs)box.append(shiftEl('p','shift-between',leg.dep+' · '+shiftInfoText(leg,shift)));
}
function openShiftSheet(state){
 const shift=currentShift();if(!shift)return;
 shiftSheetState=state;clearInterval(shiftTimer);shiftTimer=null;
 setShiftAwake(state!=='pause'); // a pause may let the screen sleep
 const sheet=$('shiftSheet'),box=$('shiftSheetBody');box.replaceChildren();sheet.hidden=false;
 const index=shiftRun.index,leg=shift.legs[index],next=Turni.nextDriven(shift,index);
 const trips=shift.legs.map((l,i)=>[l,i]).filter(([l])=>Turni.driven(l)),pos=trips.findIndex(([,i])=>i===index)+1;
 const progress=shiftEl('div','shift-progress');for(let k=1;k<=trips.length;k++)progress.append(shiftEl('span',k<=pos?'done':''));
 const kicker=shiftEl('small','shift-kicker',(shiftRun.sim?'Simulazione · ':'')+'Turno '+shift.code+' · corsa '+pos+' di '+trips.length);
 if(state==='stops'){
  box.append(kicker,progress,shiftEl('h2','',leg.dep+' '+shiftTitle(leg.desc)));
  const wait=shiftEl('div','shift-stops-wait');wait.id='shiftStopsWait';wait.setAttribute('role','status');
  wait.append(shiftEl('p','shift-place shift-loading','Carico le fermate e gli orari, poi la corsa parte da sola…'));box.append(wait);
 }else if(state==='arrived'||state==='pause'){
  const place=shiftTitle(String(leg.desc).split(/\s*-\s*/).at(-1));
  if(state==='arrived'){
   box.append(kicker,progress,shiftEl('h2','','Capolinea raggiunto'),shiftEl('p','shift-place',place+' · arrivo previsto '+leg.arr));
  }else{
   const target=next>=0?Turni.clock(shift,shift.legs[next].dep):null;
   const clock=shiftEl('div','shift-clock');
   const tick=()=>{
    const left=target===null?null:target-shiftNow();
    clock.replaceChildren(shiftEl('small','','In pausa'),shiftEl('strong','',left===null?'—':left>0?Turni.duration(left):'Si riparte'),shiftEl('span','',next>=0?'fino alle '+shift.legs[next].dep:''));
    if(left!==null&&left<=10&&left>0&&shiftRun.warned!==next){shiftRun.warned=next;saveShiftRun();toast('Tra '+Turni.duration(left)+' riparte il turno: corsa delle '+shift.legs[next].dep);try{navigator.vibrate?.([300,150,300])}catch{}}
   };
   tick();shiftTimer=setInterval(tick,shiftRun.sim?1000:15000);
   box.append(kicker,progress,clock);
  }
  if(next<0){
   box.append(shiftEl('p','shift-place','Ultima corsa del turno completata.'));
   shiftBetween(shift,index,shift.legs.length,box);
   box.append(shiftButton('Fine turno','shift-start',endShift));
   return;
  }
  shiftBetween(shift,index,next,box);
  box.append(shiftNextCard(shift,next));
  box.append(shiftButton(state==='pause'?'Riprendi: corsa delle '+shift.legs[next].dep:'Avvia la prossima corsa','shift-start',()=>startShiftLeg(next)));
  const wait=Turni.clock(shift,shift.legs[next].dep)-shiftNow();
  if(state==='arrived'&&wait>0)box.append(shiftButton('Pausa fino alle '+shift.legs[next].dep,'shift-secondary',()=>openShiftSheet('pause')));
 }else{
  box.append(kicker,progress,shiftEl('h2','',leg.dep+' '+shiftTitle(leg.desc)));
  box.append(shiftEl('p','shift-place',state==='choose'?'Ci sono più GPX simili per questa corsa: sceglilo nell’elenco del turno, me lo ricordo per le prossime volte.':'Nessun GPX per questa corsa: guidala senza navigazione e poi passa alla successiva.'));
  if(state==='choose')box.append(shiftButton('Scegli il GPX','shift-start',showShiftList));
  if(next>=0)box.append(shiftButton('Corsa fatta · vai alla successiva','shift-secondary',()=>{shiftRun.done=index;saveShiftRun();openShiftSheet('arrived')}));
 }
 if(shiftRun.sim)box.append(shiftSpeedPicker());
 const links=shiftEl('div','shift-links');
 links.append(shiftButton('Vedi tutto il turno','shift-link',showShiftList),shiftButton(shiftRun.sim?'Termina simulazione':'Termina turno','shift-link danger',endShift));
 box.append(links);
}
function showShiftList(){closeShiftSheet();showWizardStep(0);globalThis.LineaUI?.show('turno');if(shiftRun){setShiftDate(shiftRun.date);shiftRunSchool(shiftRun);$('shiftSearch').value=shiftRun.code}searchShift().then(()=>$('shiftCard').scrollIntoView({block:'start'}))}
function endShift(){
 const sim=shiftRun?.sim;if(sim)stopNavigation();shiftRun=null;shiftClock=null;
 if(!sim){saveShiftRun();globalThis.LineaUI?.forgetShift?.()}closeShiftSheet();
 // After a simulation, a real shift started today comes back as it was.
 if(!(sim&&restoreShiftRun()))renderShift();
 toast(sim?'Simulazione terminata':'Turno terminato');
}
function shiftReadyText(){
 const shift=shiftRun&&currentShift();
 if(!shift||current?.academy?.id!==shiftRun.routeId)return '';
 const leg=shift.legs[shiftRun.index],trips=shift.legs.filter(Turni.driven),pos=trips.indexOf(leg)+1;
 const plan=shiftPlan(leg,shift);
 return (shiftRun.sim?'Simulazione '+shiftSimSpeed+'x · ':'')+'Turno '+shift.code+' · corsa '+pos+' di '+trips.length+' · partenza '+leg.dep+(plan.market&&!plan.marketOff?' · '+shiftMarketText(plan.market):'')+(current?.academy?._detour?' · '+(current.academy._detour.parts||[{communication:current.academy._detour.communication}]).map(x=>detourTitle({communication:Deviazioni.communication(deviazioniData,x.communication)})).join(' · '):'');
}
fillShiftDays();
// Urban weekday shifts differ on school and non-school days: the driver picks the calendar
// (remembered); it is offered only on weekdays (extraurban shifts: from 24/12/2026).
function shiftNonSchool(){return $('shiftSchool')?.value==='nonschool'}
// School closures (Turni.schoolClosed) start on "Non scolastico", the other days on the last
// choice. A change made on closed days is remembered apart, so it does not follow the driver
// into the school days (and the other way round).
let shiftSchoolClosed=null;
const shiftClosedDay=()=>Turni.schoolClosed(turniData,$('shiftDay').value);
const shiftSchoolKey=closed=>closed?'lineapilot-shift-school-closed':'lineapilot-shift-school';
function setShiftSchool(nonSchool){
 const s=$('shiftSchool');if(!s)return;
 shiftSchoolClosed=shiftClosedDay();s.value=nonSchool?'nonschool':'school';
 try{localStorage.setItem(shiftSchoolKey(shiftSchoolClosed),s.value)}catch{}
}
function syncShiftSchool(){
 const f=$('shiftSchoolField');if(f)f.hidden=Turni.dayFor(isoDate($('shiftDay').value))!=='weekday';
 const s=$('shiftSchool'),closed=shiftClosedDay();
 if(!s||closed===shiftSchoolClosed)return;
 shiftSchoolClosed=closed;let saved=null;try{saved=localStorage.getItem(shiftSchoolKey(closed))}catch{}
 s.value=['school','nonschool'].includes(saved)?saved:closed?'nonschool':'school';
}
// A run of a weekday shift brings back the calendar it was found in.
function shiftRunSchool(run){if(run&&(run.day==='weekday'||run.day==='weekdayns'))setShiftSchool(run.day==='weekdayns')}
syncShiftSchool();
$('shiftSchool')?.addEventListener('change',()=>{setShiftSchool(shiftNonSchool());searchShift()});
function setShiftDate(iso){if(![...$('shiftDay').options].some(o=>o.value===iso))$('shiftDay').add(asOption(iso,iso.split('-').reverse().join('/')));$('shiftDay').value=iso}
$('shiftSearch').addEventListener('input',()=>{clearTimeout(searchShift.t);searchShift.t=setTimeout(searchShift,250)});
$('shiftSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();searchShift();e.target.blur()}});
$('shiftDay').addEventListener('change',()=>{syncShiftSchool();searchShift()});
$('shiftSheetClose').addEventListener('click',closeShiftSheet);
// A shift started today is restored only on request ("Riprendi"): the search starts empty.
function restoreShiftRun(){
 try{
  const saved=JSON.parse(localStorage.getItem('lineapilot-shift-run')||'null');
  if(!saved?.code||!shiftDayOpen(saved.date,saved.end||0))return false;
  shiftRun=saved;setShiftDate(saved.date);shiftRunSchool(saved);$('shiftSearch').value=saved.code;
  Promise.resolve(academyReady).then(()=>searchShift());
  return true;
 }catch{return false}
}
function savedShiftRun(){
 try{const saved=JSON.parse(localStorage.getItem('lineapilot-shift-run')||'null');return saved?.code&&shiftDayOpen(saved.date,saved.end||0)?saved:null}catch{return null}
}
// On start: empty search; a shift left running today is offered with one button.
function offerShiftResume(){
 const box=$('shiftResume');box.replaceChildren();
 const saved=savedShiftRun();box.hidden=!saved;
 if(!saved)return;
 box.append(shiftEl('span','','Turno '+saved.code+' ancora in corso'));
 box.append(shiftButton('Riprendi','shift-resume-go',()=>{box.hidden=true;restoreShiftRun()}));
 box.append(shiftButton('Chiudi turno','shift-resume-drop',()=>{try{localStorage.removeItem('lineapilot-shift-run')}catch{};box.hidden=true}));
}
$('shiftSearch').value='';
offerShiftResume();

// ---- Deviazioni temporanee ----
// A detour GPX (deviazioni.json) is used instead of an official GPX only while a window
// of its communication overlaps the time the bus is on the detoured stretch: for a shift
// trip from the times in the shift, for a manual trip from now. A communication cancelled
// or replaced by a later one is never used. The normal route stays one tap away.
function detourCached(){try{return JSON.parse(localStorage.getItem('lineapilot-deviazioni')||'null')}catch{return null}}
function detourTitle(found){const c=found?.communication;return c?'Deviazione temporanea · '+Deviazioni.label(c)+(c.title?' · '+c.title:''):'Deviazione temporanea'}
// With two detours on a trip: "Deviazione 1 di 2 · Com. n.704 · Concerto…".
function detourShortTitle(found){const c=found?.communication;return c?Deviazioni.label(c)+(c.title?' · '+c.title:''):''}
function detourDate(iso){return String(iso||'').split('-').reverse().join('/')}
// deviazioni.json route → object shaped like an official GPX (same line, own id).
function detourRoute(route,base){
 const key=route.id+'|'+route.communication;
 if(!detourRoutes.has(key))detourRoutes.set(key,{id:route.id,category:route.category,line:route.line,variant:route.variant,name:route.name,filename:route.filename,
  points:route.points,_evidence:base?._evidence,_detour:{communication:route.communication,base:route.base,guidance:route.guidance||null,direction:route.direction,text:route.text,leaveAtM:route.leaveAtM,rejoinAtM:route.rejoinAtM,baseLengthM:route.baseLengthM,
   suspendedStops:route.suspendedStops||null,temporaryStops:route.temporaryStops||null,
   // Detours on this GPX (one per communication): a GPX built with two has both, each with
   // where it leaves and rejoins the official route, in metres along this GPX.
   parts:route.combined?route.parts.map(x=>({...x})):[{communication:route.communication,direction:route.direction,text:route.text,leaveAtM:route.leaveAtM,rejoinAtM:route.rejoinAtM+(route.offsetM||0)}]}});
 return detourRoutes.get(key);
}
function detourFor(base){
 if(!base||!deviazioniData||!globalThis.Deviazioni||base._detour)return null;
 const ctx=detourContext;
 if(ctx)detourPreview=null;
 if(detourPreview?.base===base.id){
  // "Vedi deviazione": the detour GPX at any hour, only to look at it or simulate it.
  const route=(deviazioniData.routes||[]).find(r=>r.id===detourPreview.route);
  const comm=route&&Deviazioni.communication(deviazioniData,route.communication);
  if(route&&Deviazioni.usable(comm)){const w=Deviazioni.windows(comm),now=new Date();return detourChoice(base,[{route,communication:comm,window:w.find(x=>x.to>now)||w.at(-1)||null}],new Set(),{preview:true,shift:false})}
  detourPreview=null;
 }
 // Every communication with a detour on this GPX in force for the trip (often one; two on
 // Padova - Vicenza with piazza Garibaldi and viale Margherita). Each can be left out.
 const parts=ctx?(ctx.parts||[]):Deviazioni.allForNow(deviazioniData,base.id,new Date(),timetableMinutes(base.id));
 if(!parts.length)return null;
 const offs=ctx?new Set(ctx.offs||[]):new Set(parts.filter(f=>detourManualOff.has(f.communication.number+'|'+base.id)).map(f=>+f.communication.number));
 return detourChoice(base,parts,offs,{preview:false,shift:!!ctx});
}
// The GPX for the detours kept: none → official, one → its GPX, two → the GPX with both.
function detourChoice(base,parts,offs,extra){
 const kept=parts.filter(f=>!offs.has(+f.communication.number)),raw=Deviazioni.routeWith(deviazioniData,base.id,kept),f0=parts[0];
 return {...f0,...extra,parts,offs,key:f0.communication.number+'|'+base.id,off:!raw,route:raw?detourRoute(raw,base):null};
}
// Points of the detoured stretch (plus a little before and after), to zoom the maps on it.
// Usual trip duration of an official GPX in the shifts (median), for manual trips.
const timetableCache=new Map();
function timetableMinutes(routeId){
 if(!turniData?.days)return 0;
 if(!timetableCache.has(routeId)){
  const d=[];for(const day of Object.values(turniData.days))for(const sh of Object.values(day.shifts||{}))for(const l of sh.legs||[])
   if(l.route===routeId&&l.dep&&l.arr){const m=(Turni.minutes(l.arr)-Turni.minutes(l.dep)+1440)%1440;if(m>0&&m<300)d.push(m)}
  d.sort((a,b)=>a-b);timetableCache.set(routeId,d.length?d[d.length>>1]:0);
 }
 return timetableCache.get(routeId);
}
function detourFocus(route){
 const d=route?._detour;if(!d||!Number.isFinite(d.leaveAtM))return null;
 const pts=route.points,dist=shapeMetrics(pts.map(([lat,lng])=>({lat,lng}))),total=dist.at(-1);
 // With two detours on the GPX, the first one (they can be far apart).
 const first=d.parts?.length>1?d.parts[0]:null;
 const from=(first?first.leaveAtM:d.leaveAtM)-400,to=first?first.rejoinAtM+400:total-((d.baseLengthM||total)-(d.rejoinAtM??total))+400;
 const out=pts.filter((p,i)=>dist[i]>=from&&dist[i]<=to);
 return out.length>1?out:null;
}
function detourFocusBounds(route){const f=detourFocus(route);return f&&globalThis.L?L.latLngBounds(f):null}
function renderDetourBox(base,detour){
 const box=$('detourBox');if(!box)return;
 box.replaceChildren();box.hidden=!detour;box.classList.toggle('off',!!detour?.off);
 if(!detour)return;
 const n=detour.parts.length;
 detour.parts.forEach((f,i)=>{
  const c=f.communication,on=!detour.offs.has(+c.number),key=c.number+'|'+base.id;
  const head=n>1?'Deviazione '+(i+1)+' di '+n+' · ':'';
  box.append(shiftEl('strong','',on?(detour.preview?'Anteprima · ':'')+(n>1?head+detourShortTitle(f):detourTitle(f)):head+'Percorso normale al posto della deviazione temporanea'+(n>1?' · '+Deviazioni.label(c):'')));
  box.append(shiftEl('small','',[Deviazioni.label(c)+(c.label?'':' del '+detourDate(c.date)),f.route.direction,'valida '+Deviazioni.windowText(f.window)].filter(Boolean).join(' · ')));
  if(on&&f.route.text)box.append(shiftEl('p','',f.route.text));
  if(!detour.preview&&!detour.shift)box.append(shiftButton(on?'Usa il percorso normale':'Usa la deviazione','shift-market-toggle',()=>{
   if(on)detourManualOff.add(key);else detourManualOff.delete(key);
   onAcademySelected();
  }));
 });
 if(!detour.off&&!detour.route._detour.guidance)box.append(shiftEl('small','detour-warn','Istruzioni vocali non disponibili sulla deviazione: segui la linea blu'));
 if(detour.preview){
  box.classList.add('preview');
  if(!Deviazioni.forNow(deviazioniData,base.id,new Date(),timetableMinutes(base.id)))box.append(shiftEl('small','detour-warn','Anteprima: adesso la deviazione non è in vigore.'));
  box.append(shiftButton('Torna al percorso normale','shift-market-toggle',()=>{detourPreview=null;onAcademySelected()}));
  return;
 }
 if(detour.shift)box.append(shiftEl('small','','Per cambiare percorso usa l’elenco del turno'));
}
// Shift trip: the detour from the trip's own departure and arrival on the shift's date.
// Two trips driven as one: the detour of the journey GPX, over the time of both.
function shiftDetour(leg,shift=shiftShown,journey=null){
 if(!deviazioniData||!globalThis.Deviazioni||!Turni.driven(leg))return null;
 const base=journey?journey.route.id:shiftPlan(leg,shift).route;if(base===null)return null;
 const from=journey?shift.legs[journey.a]:leg,to=journey?shift.legs[journey.b]:leg;
 const t=Deviazioni.legTimes(shiftDateOf(shift),from.dep,to.arr,shift?.legs?.[0]?.dep);if(!t)return null;
 const parts=Deviazioni.allForTrip(deviazioniData,base,t.start,t.end);if(!parts.length)return null;
 // Normal route chosen for one communication ("…|detour|704"), or for all (older "…|detour").
 const k=Turni.legKey(leg)+'|detour',all=shiftChoices[k]==='normal';
 const offs=new Set(parts.filter(f=>all||shiftChoices[k+'|'+f.communication.number]==='normal').map(f=>+f.communication.number));
 return {...parts[0],parts,offs,off:offs.size===parts.length};
}
function setShiftDetourOff(leg,comm,off,parts){
 const k=Turni.legKey(leg)+'|detour';
 // the older choice for all detours becomes one per communication
 if(shiftChoices[k]==='normal'){delete shiftChoices[k];for(const f of parts||[])shiftChoices[k+'|'+f.communication.number]='normal'}
 if(off)shiftChoices[k+'|'+comm]='normal';else delete shiftChoices[k+'|'+comm];
 saveShiftChoices();
}
function shiftDetourBox(leg,shift,rerender){
 const found=shiftDetour(leg,shift);if(!found)return null;
 const n=found.parts.length;
 const box=shiftEl('div','shift-market detour'+(found.off?' off':''));
 found.parts.forEach((f,i)=>{
  const comm=+f.communication.number,on=!found.offs.has(comm),head=n>1?'Deviazione '+(i+1)+' di '+n+' · ':'';
  box.append(shiftEl('strong','',on?(n>1?head+detourShortTitle(f):detourTitle(f)):head+'Percorso normale al posto della deviazione temporanea'+(n>1?' · '+Deviazioni.label(f.communication):'')));
  box.append(shiftEl('small','',(f.route.direction?f.route.direction+' · ':'')+'valida '+Deviazioni.windowText(f.window)));
  box.append(shiftButton(on?'Usa il percorso normale':'Usa la deviazione','shift-market-toggle',()=>{setShiftDetourOff(leg,comm,on,found.parts);rerender()}));
 });
 return box;
}
// What the shift can do now (start, continue from now, simulate): the same actions for the
// shift list and the card of the Oggi page, which calls them directly.
// The trip framed in blue is the one of the main button: the one being driven, and after its
// terminus the next to drive (it stayed on the last one driven through the whole pause).
function shiftMarkedLeg(shift){
 const act=shiftActions(shift);if(!act)return -1;
 if(act.simulating)return act.first;
 if(act.now)return act.nowIndex;
 if(act.running)return act.first;
 return shiftIsNow(shift)?shiftIndexNow(shift):-1;
}
function shiftActions(shift=shiftShown){
 if(!shift)return null;
 const running=!!(shiftRun&&!shiftRun.sim&&shiftRun.code===shift.code&&shiftRun.date===shift.date&&shiftIsNow(shift));
 const simulating=!!(shiftRun?.sim&&shiftRun.code===shift.code&&shiftRun.date===shift.date);
 const resume=running||simulating;
 const first=resume?(shiftRun.done===shiftRun.index?Turni.nextDriven(shift,shiftRun.index):shiftRun.index):Turni.firstDriven(shift);
 const out={running,simulating,first,
  start:{label:first<0?'Nessuna corsa da guidare':running?'Riprendi turno · corsa delle '+shift.legs[first].dep:'Avvia turno · prima corsa '+shift.legs[first].dep,
   labelLater:first<0?'':running?'Riprendi dalla corsa delle '+shift.legs[first].dep:'Avvia dall’inizio · corsa delle '+shift.legs[first].dep,
   disabled:first<0,run:()=>{if(first<0)return;if(!running)shiftRun={code:shift.code,day:shift.day,date:shift.date,index:first,end:Turni.endClock(shift)};saveShiftRun();startShiftLeg(first)}},
  now:null};
 // Later in the day (a shift stopped, the app reopened in a pause): continue from the
 // first trip not yet arrived according to the clock, or start again from the beginning.
 const nowIndex=shiftIsNow(shift)?shiftIndexNow(shift):-1;
 if(nowIndex>=0&&first>=0&&nowIndex>first){
  const leg=shift.legs[nowIndex],nowMin=dayClock(shift.date);
  out.nowIndex=nowIndex;
  out.now={label:(Turni.clock(shift,leg.dep)<=nowMin?'Continua da adesso · corsa in corso delle ':'Continua da adesso · prossima corsa delle ')+leg.dep,
   run:()=>{shiftRun={code:shift.code,day:shift.day,date:shift.date,index:nowIndex,end:Turni.endClock(shift)};saveShiftRun();startShiftLeg(nowIndex)}};
 }
 const simFirst=simulating?first:Turni.firstDriven(shift);
 out.sim={label:simulating?'Riprendi simulazione · corsa delle '+(shift.legs[simFirst]?.dep||''):'Simula turno',disabled:simFirst<0,
  run:()=>{if(simFirst<0)return;if(!simulating)shiftRun={code:shift.code,day:shift.day,date:shift.date,index:simFirst,sim:true};startShiftLeg(simFirst)}};
 return out;
}
// List of communications in force, planned or just replaced (step 1).
// ---- Comunicazioni (v2): filtri, un'icona e un colore per tipo, anteprima delle deviazioni ----
let commFilter=null;
const COMM_ICONS={
 detour:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 18V9a3 3 0 0 1 3-3h7"/><path d="M11 3l3 3-3 3"/><path d="M20 6v12"/></svg>',
 stop:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/></svg>',
 shifts:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>'};
function commHead(sum,kind,kicker,title,badge,badgeState){
 const icon=shiftEl('span','comm-icon '+kind);icon.innerHTML=COMM_ICONS[kind];
 const text=shiftEl('span','comm-text');text.append(shiftEl('span','comm-kicker',kicker),shiftEl('strong','',title));
 sum.append(icon,text);if(badge)sum.append(shiftEl('span','chip comm-badge '+(badgeState||''),badge));
 return text;
}
// Small map of a detour: the official GPX (grey, dashed) and the detour (orange) around the
// stretch where they differ. Drawn from the GPX alone: no tiles, works offline.
function detourThumb(r,base){
 if(!r?.points?.length||!base?.points?.length)return null;
 const step=(a,n)=>a.length<=n?a:a.filter((_,i)=>i%Math.ceil(a.length/n)===0);
 const d=step(r.points,400),b=step(base.points,400);
 const far=d.filter(p=>{let m=Infinity;for(const q of b){const dx=(p[1]-q[1])*78000,dy=(p[0]-q[0])*111000,v=dx*dx+dy*dy;if(v<m)m=v}return m>40*40});
 if(!far.length)return null;
 let [s,w,n,e]=[90,180,-90,-180];for(const p of far){s=Math.min(s,p[0]);n=Math.max(n,p[0]);w=Math.min(w,p[1]);e=Math.max(e,p[1])}
 // the stretch that changes, with room around it (at least ~600 m) so the turns are readable
 const k=Math.cos(((s+n)/2)*Math.PI/180),cx=(w+e)/2,cy=(s+n)/2;
 let W=Math.max((e-w)*k,0.0055)*1.5,H=Math.max(n-s,0.0025)*1.5;
 if(W/H<340/96)W=H*340/96;else H=W*96/340;
 const scale=340/W,x=lng=>170+(lng-cx)*k*scale,y=lat=>48-(lat-cy)*scale;
 const near=p=>Math.abs((p[1]-cx)*k)<W&&Math.abs(p[0]-cy)<H;
 const path=pts=>{let out='',pen=false;for(const p of pts){if(!near(p)){pen=false;continue}out+=(pen?'L':'M')+x(p[1]).toFixed(1)+' '+y(p[0]).toFixed(1);pen=true}return out};
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 340 96');svg.setAttribute('class','comm-thumb');svg.setAttribute('aria-hidden','true');
 const add=(dd,cls)=>{const el=document.createElementNS(ns,'path');el.setAttribute('d',dd);el.setAttribute('class',cls);svg.append(el)};
 add(path(base.points),'thumb-base');add(path(r.points),'thumb-detour');
 return svg;
}
// Communications on the shift shown: detours of its trips, shift changes naming its code.
function myCommunications(){
 const out={detours:new Map(),shifts:new Set()};const shift=shiftShown;if(!shift)return out;
 for(const leg of shift.legs||[]){let d=null;try{d=shiftDetour(leg,shift)}catch(e){}
  for(const p of d?.parts||[]){const n=+p.communication.number;if(!out.detours.has(n))out.detours.set(n,leg.dep)}}
 for(const c of variazioniData?.communications||[])for(const k of ['modified','new','suppressed'])if((c[k]?.[shift.day]||[]).includes(shift.code))out.shifts.add(String(c.number));
 return out;
}
// The list is prepared apart and replaces the one shown only when something changed; what the
// driver has open and the GPX picked in the menus stay as they are.
function commKey(d){return [...d.querySelectorAll('summary .comm-kicker,summary strong')].map(x=>x.textContent).join('|')}
function renderDetourList(){
 const shown=$('detourList');if(!shown||!globalThis.Deviazioni)return;
 const box=shiftEl('div','');buildDetourList(box);
 const old=new Map([...shown.querySelectorAll('details')].map(d=>[commKey(d),d]));
 for(const d of box.querySelectorAll('details')){
  const was=old.get(commKey(d));if(!was)continue;
  d.open=was.open;
  const menus=was.querySelectorAll('select');
  d.querySelectorAll('select').forEach((m,i)=>{const v=menus[i]?.selectedOptions[0]?.textContent,o=[...m.options].find(x=>x.textContent===v);if(o)m.value=o.value});
 }
 const data=[deviazioniData,variazioniData,stopFixes,academy,shiftShown,Catalog.ready];
 const same=data.every((x,i)=>x===renderDetourList.data?.[i])&&shown.hidden===box.hidden&&shown.innerHTML===box.innerHTML;
 if(!same){renderDetourList.data=data;shown.hidden=box.hidden;shown.replaceChildren(...box.childNodes);globalThis.LineaUI?.refresh()}
}
function buildDetourList(box){
 const items=Deviazioni.list(deviazioniData,new Date()),mine=myCommunications(),entries=[];
 const label={'in-corso':'In corso',programmata:'Programmata',conclusa:'Conclusa',sostituita:'Sostituita',annullata:'Annullata'};
 for(const item of items){
  const c=item.communication,row=shiftEl('details','detour-item comm-card '+item.state);
  const sum=document.createElement('summary');
  const text=commHead(sum,'detour','Deviazione · '+Deviazioni.label(c),c.title||'',label[item.state]||item.state,item.state==='in-corso'?'live':item.state==='programmata'?'planned':'old');
  text.append(shiftEl('small','',(c.lines||[]).join(', ')+(item.next?' · '+Deviazioni.windowText(item.next):'')));
  const myDep=mine.detours.get(+c.number);
  if(myDep)text.append(shiftEl('small','comm-mine','Riguarda la tua corsa delle '+myDep));
  row.append(sum);
  const first=(c.detours||[]).map(d=>(deviazioniData.routes||[]).find(x=>x.id===d.route)).find(Boolean);
  let thumb=null;try{thumb=Deviazioni.usable(c)&&first?detourThumb(first,academy.find(x=>x.id===first.base)):null}catch(e){console.warn('anteprima deviazione',e)}
  if(thumb)sum.append(thumb);
  if(c.replacedBy)row.append(shiftEl('p','','Annullata e sostituita dalla Com. n.'+c.replacedBy+': non viene più usata.'));
  if(c.relation)row.append(shiftEl('p','',c.relation+'.'));
  if(c.summary)row.append(shiftEl('p','',c.summary));
  if(c.windowsText)row.append(shiftEl('p','','Validità: '+c.windowsText+(c.windowsNote?' ('+c.windowsNote+')':'')));
  // One block per direction (a communication can cover dozens of GPX: 79 for the n.704),
  // with the GPX to look at picked from a list.
  const groups=new Map();
  for(const d of c.detours||[]){
   const r=(deviazioniData.routes||[]).find(x=>x.id===d.route);
   const key=d.direction+'|'+(r?.text||'');
   if(!groups.has(key))groups.set(key,{direction:d.direction,text:r?.text||'',routes:[]});
   if(r)groups.get(key).routes.push(r);
  }
  for(const g of groups.values()){
   row.append(shiftEl('p','detour-dir',g.direction+': '+g.text));
   const usable=g.routes.map(r=>({r,base:academy.find(x=>x.id===r.base)})).filter(x=>x.base);
   if(!usable.length||!Deviazioni.usable(c))continue;
   const actions=shiftEl('div','detour-actions');
   let pick=()=>usable[0];
   if(usable.length>1){
    const sel=document.createElement('select');sel.className='detour-pick';sel.setAttribute('aria-label','GPX da vedere');
    usable.sort((a,b)=>a.base.name.localeCompare(b.base.name,'it',{numeric:true}));
    usable.forEach((x,i)=>sel.add(new Option(x.base.name,String(i))));
    pick=()=>usable[+sel.value]||usable[0];
    row.append(shiftEl('small','detour-count',usable.length+' GPX coinvolti'));
    actions.append(sel);
   }
   actions.append(shiftButton('Vedi deviazione','detour-see',()=>{const x=pick();showDetourPreview(x.r,x.base,false)}),
    shiftButton('Simula deviazione','detour-sim',()=>{const x=pick();showDetourPreview(x.r,x.base,true)}));
   row.append(actions);
  }
  if(Deviazioni.usable(c)&&(c.detours||[]).length)row.append(shiftSpeedPicker());
  entries.push({kind:'detour',mine:!!myDep,node:row});
 }
 renderOtherCommunications(entries,mine);
 box.hidden=!entries.length;
 if(!entries.length)return;
 // Filters: on a shift, "Il mio turno" first when something concerns it.
 const anyMine=entries.some(e=>e.mine),filters=[['mine','Il mio turno'],['all','Tutte'],['detour','Deviazioni'],['other','Fermate e turni']].filter(([k])=>k!=='mine'||shiftShown);
 if(!commFilter||(commFilter==='mine'&&!shiftShown))commFilter=anyMine?'mine':'all';
 const bar=shiftEl('div','comm-filters');bar.setAttribute('role','group');bar.setAttribute('aria-label','Filtra le comunicazioni');
 for(const [k,t] of filters){const b=shiftButton(t,'comm-filter',()=>{commFilter=k;renderDetourList()});b.setAttribute('aria-pressed',String(commFilter===k));bar.append(b)}
 box.append(bar);
 const shown=entries.filter(e=>commFilter==='all'||(commFilter==='mine'?e.mine:commFilter==='detour'?e.kind==='detour':e.kind!=='detour'));
 for(const e of shown)box.append(e.node);
 if(!shown.length)box.append(shiftEl('p','comm-empty',commFilter==='mine'?'Nessuna comunicazione riguarda il turno '+shiftShown.code+'.':'Nessuna comunicazione di questo tipo.'));
}
// The other communications in the app: shift changes and moved stops.
function renderOtherCommunications(entries,mine){
 const shifts=(variazioniData?.communications||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 const stops=Object.entries(stopFixes?.stops||{}).filter(([,f])=>f.communication).map(([id,f])=>({id,...f}));
 for(const c of shifts){
  const row=shiftEl('details','detour-item comm-card comm-shift'),sum=document.createElement('summary');
  const n=k=>Object.values(c[k]||{}).reduce((t,x)=>t+(Array.isArray(x)?x.length:Object.keys(x||{}).length),0);
  const isMine=mine?.shifts?.has(String(c.number));
  const text=commHead(sum,'shifts','Variazioni turni · Com. n.'+c.number,c.title||'','dal '+detourDate(c.from||c.date),'info');
  if(isMine)text.append(shiftEl('small','comm-mine','Riguarda il turno '+shiftShown.code));
  row.append(sum);
  row.append(shiftEl('p','',[n('modified')&&n('modified')+' turni modificati',n('new')&&n('new')+' nuovi',n('suppressed')&&n('suppressed')+' soppressi'].filter(Boolean).join(' · ')||'Variazioni ai turni'));
  if(c.where)row.append(shiftEl('p','','Dettagli: '+c.where));
  entries.push({kind:'shifts',mine:!!isMine,node:row});
 }
 for(const f of stops){
  const row=shiftEl('details','detour-item comm-card comm-stop'),sum=document.createElement('summary');
  const text=commHead(sum,'stop','Fermata spostata · Com. n.'+f.communication,shiftTitle?shiftTitle(f.name):f.name,'','');
  text.append(shiftEl('small','','spostata di circa '+Math.abs(f.shiftM)+' m'+(f.shiftM<0?', prima nel senso di marcia':f.shiftM>0?', dopo nel senso di marcia':'')));
  row.append(sum);
  row.append(shiftEl('p','','L’app annuncia la fermata nella nuova posizione.'));
  entries.push({kind:'stop',mine:false,node:row});
 }
}
// "Vedi deviazione" / "Simula deviazione": the detour GPX outside its hours too.
function showDetourPreview(route,base,simulate){
 if(shiftRun?.sim)endShift();
 if(shiftRun){if(!confirm('Chiudere il turno in corso per vedere la deviazione?'))return;endShift()}
 detourPreview={route:route.id,base:base.id,sim:simulate};
 globalThis.LineaUI?.show('linee');
 detourPreviewPicking=true;try{pickAcademyRoute(base,false)}finally{detourPreviewPicking=false}
 if(current?.academy?.id!==route.id){toast('Deviazione non disponibile');return}
 if(simulate){showWizardStep(2);startDemo();return}
 ($('detourBox')||$('map')).scrollIntoView({block:'center',behavior:'smooth'});
}
async function loadDeviazioni(){
 if(globalThis.DataStore){try{deviazioniData=await loadJSONLocal(DEVIAZIONI_URL)}catch(e){console.info('Deviazioni non disponibili',e.message)}renderDetourList();return}
 let bundled=null;
 try{bundled=await loadJSONLocal(DEVIAZIONI_URL)}catch(e){console.info('Deviazioni locali non disponibili',e.message)}
 deviazioniData=Deviazioni.newer(bundled,detourCached());
 renderDetourList();
 try{
  const response=await fetch(DEVIAZIONI_REMOTE+'?t='+Date.now(),{cache:'no-store'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const remote=await response.json();
  if(Deviazioni.newer(deviazioniData,remote)===remote&&remote.updatedAt!==deviazioniData?.updatedAt){
   deviazioniData=remote;detourRoutes.clear();
   try{localStorage.setItem('lineapilot-deviazioni',JSON.stringify(remote))}catch{}
   renderDetourList();
   if(!nativeActive&&!watcher&&!simulation&&selectedOfficial&&$('academyRoute').value)onAcademySelected();
   if(shiftShown)renderShift();
  }
 }catch(e){console.info('Deviazioni online non raggiungibili',e.message)}
}
const deviazioniReady=globalThis.Deviazioni?loadDeviazioni():Promise.resolve();
// Data published after the app was built (DataStore): applied on the spot where it is safe,
// the GPX catalog at the next opening (it is the base of every screen).
function applyDataUpdate(changed){
 const has=p=>changed.includes(p),notes=[];
 if(has('deviazioni.json'))DataStore.get('deviazioni.json').then(d=>{deviazioniData=d;detourRoutes.clear();renderDetourList();
  // never while driving: the new detours apply from the next trip
  if(!nativeActive&&!watcher&&!simulation&&!navigationFullscreen&&selectedOfficial&&$('academyRoute').value)onAcademySelected();if(shiftShown)renderShift()}).catch(()=>{});
 if(has('turni-variazioni.json'))DataStore.get('turni-variazioni.json').then(d=>{variazioniData=d;if(shiftShown)renderShift()}).catch(()=>{});
 if(has('turni.json'))DataStore.get('turni.json').then(d=>{if(!d?.days)return;turniData=d;turniPromise=Promise.resolve(d);if(shiftShown&&!shiftRun)searchShift()}).catch(()=>{});
 if(has('stop-fixes.json'))DataStore.get('stop-fixes.json').then(d=>{
  if(feed?.stopsById)for(const st of feed.stopsById.values())if(st._fixed&&st._gtfs){st.lat=st._gtfs.lat;st.lng=st._gtfs.lng;st._fixed=false}
  stopFixes=d;if(feed){applyStopFixes(feed);shiftStopCache.clear();resetAcademyGtfs()}}).catch(()=>{});
 if(has('comuni.json'))DataStore.get('comuni.json').then(d=>{if(globalThis.LineaUI?.setComuni)LineaUI.setComuni(d)}).catch(()=>{});
 if(has('fares/polimetriche-padova.json')){ticketData=null;ticketDataPromise=null}
 if(changed.some(p=>/^catalog-/.test(p)))notes.push('catalogo GPX');
 if(has('turni.json'))notes.push('turni');
 if(has('deviazioni.json')||has('turni-variazioni.json'))notes.push('comunicazioni');
 if(notes.length)toast('Dati aggiornati: '+notes.join(', ')+(notes.includes('catalogo GPX')?' (il catalogo alla prossima apertura)':''));
}
if(globalThis.DataStore){
 // copies of the old per-file refresh (several MB in localStorage) are no longer used
 try{localStorage.removeItem('lineapilot-deviazioni');localStorage.removeItem('lineapilot-turni-variazioni')}catch{}
 DataStore.onChange(applyDataUpdate);
 DataStore.setBusy(()=>navigationFullscreen||nativeActive);
 // first check a few seconds after start, then on every return to the app (at most every 20 min);
 // not in automated browser tests, which call DataStore.refresh themselves
 if(!navigator.webdriver)setTimeout(()=>DataStore.refresh(),4000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!nativeActive)DataStore.refresh()});
}
// Timetable durations for manual trips: only needed while a detour is in force or planned.
deviazioniReady.then(()=>{if(Deviazioni.list(deviazioniData).some(x=>x.state==='in-corso'||x.state==='programmata'))return loadTurni()}).catch(()=>{});
setInterval(renderDetourList,5*60000);
// ---- Stato dell'app (status.js): chiusura, versione minima ----
// Never over a trip or a shift under way, a page reloaded during a trip included.
function appBusy(){
 if(navigationFullscreen||nativeActive||shiftRun&&!shiftRun.sim||savedShiftRun())return true;
 try{const r=JSON.parse(localStorage.getItem(NAV_RUN_KEY)||'null');return !!r&&!r.demo&&Date.now()-r.at<3*3600e3}catch{return false}
}
if(globalThis.LineaStatus){
 const build=buildChannel();
 LineaStatus.start({channel:build?build.platform+'-'+build.channel:'web',builtAt:build&&globalThis.DataStore?DataStore.builtAt():null,busy:appBusy,
  async update(){
   if(!availableUpdate)try{await newestFromVersions(true)}catch(e){console.info(e.message)}
   if(availableUpdate)openAppUpdate();else toast('Link non disponibile: controlla la connessione e riprova');
  },
  changed(){globalThis.LineaUI?.show?.(LineaUI.view,{keepScroll:true})}});
}
// Last: every function of the page exists (iPhone/Android ask it to pick up a trip under way).
if(nativeMode)setTimeout(()=>nativePost({type:'webReady'}),0);

// ---- Cambio percorso durante la navigazione (deviazione ↔ percorso normale) ----
// On lines with a temporary detour (communications) or a market-day detour, a button in
// the drive screen switches between the two GPX on the spot. About 700 m before the point
// where the two GPX part, a sheet asks which one to follow (only with a reliable GPS fix on
// the GPX). Navigation restarts on the other GPX from the current position.
let navDemo=false,resumeSimPoint=null,switchPrompted=false,switchPromptTimer=null,currentAlt=null,lastNavPoint=null;const divergenceCache=new Map();
function takeDemoStart(demo){const v=demo?demoStartM():0;resumeSimPoint=null;shiftSimStartM=null;return v}
// Market detours from the shifts: normal GPX ↔ market GPX (same trip, same weekday when known).
function marketPartner(routeId){
 if(!turniData?.days)return null;
 const today=new Date().getDay(),shift=shiftRun&&currentShift(),leg=shift?.legs?.[shiftRun.index];
 const entries=[];
 const scan=legs=>{for(const l of legs||[])for(const m of l.market||[])if(m.normal===routeId||m.route===routeId)entries.push(m)};
 if(leg)scan([leg]);
 if(!entries.length)for(const day of Object.values(turniData.days))for(const sh of Object.values(day.shifts||{}))scan(sh.legs);
 if(!entries.length)return null;
 const pick=entries.find(m=>m.weekday===today)||entries[0];
 const onMarket=pick.route===routeId,other=onMarket?pick.normal:pick.route;
 const route=academy.find(r=>r.id===other);
 // Market day for this trip: in a shift the shift's date (as when the shift picks the GPX),
 // otherwise today. On another day the market detour is not asked about (the button stays).
 const date=leg?shiftDateOf(shift):new Date();
 const marketDay=leg?!!Turni.marketFor(leg,shiftChoices,date):entries.some(m=>m.weekday===today);
 return route?{route,onMarket,market:pick,marketDay}:null;
}
// Where two GPX part (metres along the first), or null when they never do.
function divergenceAlong(a,b){
 if(!a?.length||!b?.length)return null;
 const pa=a.map(([lat,lng])=>({lat,lng})),pb=b.map(([lat,lng])=>({lat,lng}));
 const da=shapeMetrics(pa),db=shapeMetrics(pb);
 let j=0;
 for(let i=0;i<pa.length;i++){
  const near=nearestOnShape(pa[i],pb,db,Math.max(0,j-3),Math.min(pb.length-1,j+400));
  if(near.d>40)return i>0?da[i-1]:0;
  j=near.idx;
 }
 return null;
}
// Detours of the official GPX in use (one per communication in force or planned), in order
// along the route, each with whether the GPX in use has it and where it starts on this GPX.
function detourParts(){
 const route=current?.academy;if(!route||!deviazioniData||!globalThis.Deviazioni)return null;
 const baseId=route._detour?route._detour.base:route.id,seen=new Set(),parts=[];
 for(const det of deviazioniData.routes||[]){
  if(+det.base!==+baseId||det.combined||seen.has(+det.communication))continue;
  const comm=Deviazioni.communication(deviazioniData,det.communication);
  if(!['in-corso','programmata'].includes(Deviazioni.state(comm)))continue;
  seen.add(+det.communication);parts.push({det,comm});
 }
 if(!parts.length)return null;
 parts.sort((a,b)=>a.det.leaveAtM-b.det.leaveAtM);
 const kept=new Set((route._detour?.parts||[]).map(x=>+x.communication));
 // On this GPX a later detour starts after the metres added by the earlier ones kept.
 let shift=0;
 for(const p of parts){p.on=kept.has(+p.det.communication);p.promptAt=p.det.leaveAtM+shift;if(p.on)shift+=p.det.offsetM||0}
 return {baseId,parts};
}
// Metres along the GPX in use where the bus is (0 before the start).
function busAlongNow(){
 const pt=simulation&&current?.points?pointAt(current.points,current.dists,simIndex):lastNavPoint;
 return pt&&current?.points?nearestOnShape(pt,current.points,current.dists).along:0;
}
function detourPrompt(p,i,n){
 const label=Deviazioni.label(p.comm),head=n>1?'Deviazione '+(i+1)+' di '+n+' · ':'Deviazione ';
 return {part:+p.det.communication,promptAt:p.promptAt,label:(p.on?'Deviazione ':'Punto della deviazione ')+label,
  title:head+label,
  question:(p.on?'Tra poco inizia la deviazione':'Tra poco c’è il punto della deviazione')+(n>1?' ('+label+(p.comm.title?', '+p.comm.title:'')+')':'')+(p.on?'. Continui sulla deviazione o passi al percorso normale?':'. Resti sul percorso normale o passi alla deviazione?'),
  stay:p.on?'Continua sulla deviazione':'Resta sul normale',change:p.on?'Passa al percorso normale':'Passa alla deviazione',
  voice:(n>1?'Deviazione '+(i+1)+' di '+n+'. ':'')+(p.on?'Tra poco inizia la deviazione. Scegli sullo schermo se continuare.':'Tra poco c’è il punto della deviazione. Scegli sullo schermo il percorso.')};
}
function routeAlternative(){
 const route=current?.academy;if(!route)return null;
 const dp=detourParts();
 if(dp){
  const n=dp.parts.length,prompts=dp.parts.map((p,i)=>detourPrompt(p,i,n));
  // The button switches the next detour ahead of the bus (the last one once all are behind).
  const along=busAlongNow(),ahead=dp.parts.find(p=>p.promptAt>along+60),next=ahead||dp.parts[n-1];
  const k=dp.parts.indexOf(next),pr=prompts[k];
  return {kind:'detour',onDetour:next.on,promptAt:next.promptAt,det:next.det,comm:next.comm,part:pr.part,parts:dp.parts,prompts,
   button:(next.on?'Percorso normale':'Deviazione')+(n>1?' '+(k+1):''),
   title:pr.title,question:pr.question,stay:pr.stay,change:pr.change};
 }
 if(!turniData){loadTurni()?.then?.(()=>refreshRouteSwitch()).catch?.(()=>{});return null}
 const market=marketPartner(route.id);
 if(market){
  const key=route.id+'>'+market.route.id;
  if(!divergenceCache.has(key))divergenceCache.set(key,divergenceAlong(route.points,market.route.points));
  const promptAt=divergenceCache.get(key);
  // On the normal route on a day without market: no question, only the button.
  return {kind:'market',onDetour:market.onMarket,promptAt,target:market.route,noAsk:!market.onMarket&&!market.marketDay,
   button:market.onMarket?'Percorso normale':'Deviazione mercatale',
   title:'Deviazione mercatale',
   question:market.onMarket?'Tra poco inizia la deviazione mercatale. Continui sulla deviazione o passi al percorso normale?':'Tra poco c’è il punto della deviazione mercatale. Resti sul percorso normale o passi alla deviazione?',
   stay:market.onMarket?'Continua sulla deviazione':'Resta sul normale',change:market.onMarket?'Passa al percorso normale':'Passa alla deviazione'};
 }
 const gpx=gpxDetourPartner(route);
 if(gpx){
  const key=route.id+'>'+gpx.target.id;
  if(!divergenceCache.has(key))divergenceCache.set(key,divergenceAlong(route.points,gpx.target.points));
  // A GPX "(nuovo percorso)": permanent route change of a communication, the official GPX is the old route.
  if(isNewRouteGpx(gpx.onDetour?route:gpx.target))return {kind:'gpx',newRoute:true,onDetour:gpx.onDetour,promptAt:divergenceCache.get(key),target:gpx.target,
   button:gpx.onDetour?'Percorso precedente':'Nuovo percorso',title:'Nuovo percorso',
   question:gpx.onDetour?'Tra poco inizia il nuovo percorso. Continui sul nuovo percorso o passi a quello precedente?':'Tra poco c’è il punto del nuovo percorso. Resti sul percorso precedente o passi al nuovo?',
   stay:gpx.onDetour?'Continua sul nuovo percorso':'Resta sul precedente',change:gpx.onDetour?'Passa al percorso precedente':'Passa al nuovo percorso'};
  return {kind:'gpx',onDetour:gpx.onDetour,promptAt:divergenceCache.get(key),target:gpx.target,
   button:gpx.onDetour?'Percorso normale':'Deviazione',title:'Deviazione',
   question:gpx.onDetour?'Tra poco inizia la deviazione. Continui sulla deviazione o passi al percorso normale?':'Tra poco c’è il punto della deviazione. Resti sul percorso normale o passi alla deviazione?',
   stay:gpx.onDetour?'Continua sulla deviazione':'Resta sul normale',change:gpx.onDetour?'Passa al percorso normale':'Passa alla deviazione'};
 }
 return null;
}
function isNewRouteGpx(route){return /\(nuovo percorso\)$/.test(route?.name||'')}
// A GPX "(deviazione)" sent by the driver (scripts/add_detour_gpx.py) and the official route
// it stands for: on one, the switch goes to the other. Back from the detour to the route the
// shift trip uses, when it is one of them.
function gpxDetourPartner(route){
 if(!route||!academy?.length)return null;
 const of=route._evidence?.detourOf;
 if(of?.length){
  const shift=shiftRun&&currentShift(),leg=shift?.legs?.[shiftRun.index];
  const back=[leg?.route,...(leg?.options||[])].find(id=>of.includes(id))??of[0];
  const target=academy.find(r=>r.id===back);
  return target?{onDetour:true,target}:null;
 }
 const target=academy.find(r=>r._evidence?.detourOf?.[0]===route.id)||academy.find(r=>r._evidence?.detourOf?.includes(route.id));
 return target?{onDetour:false,target}:null;
}
// Sent with 'start' to iOS/Android: button label and, when reliable, where to ask.
// ---- Piano di guida: the events of a trip, the same list for web, iOS and Android ----
// Each event fires once between promptAt-before and promptAt-after metres along the GPX
// (defaults 700 and 60), with a fix on it: it speaks "voice", then asks its question
// (title/question/stay/change; the answer sends "post", else the detour switch of "part")
// or, with ask:false, is only spoken. A new kind of event needs no change in the native apps.
function singlePrompt(alt){
 if(!alt||alt.noAsk||!Number.isFinite(alt.promptAt)||alt.promptAt<=300)return null;
 return {part:null,promptAt:alt.promptAt,label:alt.title,title:alt.title,question:alt.question,stay:alt.stay,change:alt.change,
  voice:alt.prompts?alt.prompts.find(p=>p.part===alt.part)?.voice:alt.newRoute?(alt.onDetour?'Tra poco inizia il nuovo percorso. Scegli sullo schermo se continuare.':'Tra poco c’è il punto del nuovo percorso. Scegli sullo schermo il percorso.'):alt.onDetour?'Tra poco inizia la deviazione. Scegli sullo schermo se continuare.':'Tra poco c’è il punto della deviazione. Scegli sullo schermo il percorso.'};
}
function planEvents(){
 const d=current?.academy?._detour,out=[];
 // End of each detour kept on this GPX: said when the bus is back on the official route.
 for(const p of d?.parts||[])if(Number.isFinite(p.rejoinAtM))out.push({part:null,promptAt:p.rejoinAtM,before:60,after:-80,ask:false,label:'Fine deviazione',
  voice:'Fine della deviazione'+((d.parts.length>1&&globalThis.Deviazioni)?' '+Deviazioni.label(Deviazioni.communication(deviazioniData,p.communication)||{number:p.communication}):'')+': si torna sul percorso normale.'});
 return out;
}
// "Prossima cosa da fare": the next event of the trip within 3 km, on the driving screen of
// every platform (the native apps compute the same line from the same list and "label").
function nextEventText(along){
 if(!Number.isFinite(along))return '';
 const e=navPrompts(currentAlt).find(x=>x.label&&x.promptAt>along+30&&x.promptAt-along<=3000);
 return e?'Tra '+niceDistance(e.promptAt-along)+': '+e.label:'';
}
function navPrompts(alt){
 const asks=alt?.prompts?alt.prompts.filter(p=>Number.isFinite(p.promptAt)&&p.promptAt>300):[singlePrompt(alt)].filter(Boolean);
 return [...asks,...planEvents()].sort((a,b)=>a.promptAt-b.promptAt);
}
function nativeAlternative(){
 const alt=routeAlternative(),prompts=navPrompts(alt);
 if(!alt)return prompts.length?{prompts}:null;
 const one=singlePrompt(alt);
 return {button:alt.button,title:alt.title,question:alt.question,stay:alt.stay,change:alt.change,promptAt:one?one.promptAt:null,prompts,
  voice:alt.prompts?alt.prompts.find(p=>p.part===alt.part)?.voice:one?.voice};
}
function refreshRouteSwitch(){
 const button=$('driveSwitch');if(!button)return;
 const alt=currentAlt=routeAlternative();
 button.hidden=!alt;if(alt){button.textContent=alt.button;button.setAttribute('aria-label','Passa a: '+alt.button)}
 switchPrompted=new Set();switchPromptPart=null;hideSwitchPrompt();
}
function hideSwitchPrompt(){clearTimeout(switchPromptTimer);const p=$('driveSwitchPrompt');if(p)p.hidden=true}
// Web navigation: the question about 700 m before the two GPX part, once per trip.
// With two detours on the trip, one question for each (switchPrompted holds those asked).
let switchPromptPart=null,switchPromptPost=null;const SWITCH_QUESTION_MS=20000;
function switchPromptCheck(along,distance){
 if(nativeActive||!Number.isFinite(along)||!(distance<60))return;
 const prompts=navPrompts(currentAlt);if(!prompts.length)return;
 if(!(switchPrompted instanceof Set))switchPrompted=new Set();
 const key=x=>x.part+'|'+Math.round(x.promptAt)+'|'+(x.ask===false?'say':'ask');
 const q=prompts.find(x=>!switchPrompted.has(key(x))&&Number.isFinite(x.promptAt)&&along>=x.promptAt-(x.before??700)&&along<x.promptAt-(x.after??60));
 if(!q)return;
 switchPrompted.add(key(q));
 if(q.ask===false){
  if($('voiceToggle').checked&&q.voice)enqueueVoice(q.voice,'normal');
  if(q.post)window.lineaPilotNativeReceive?.(q.post.type,q.post);
  return;
 }
 switchPromptPart=q.part;switchPromptPost=q.post||null;
 const p=$('driveSwitchPrompt');if(!p)return;
 $('driveSwitchTitle').textContent=q.title;$('driveSwitchQuestion').textContent=q.question;
 $('driveSwitchStay').textContent=q.stay;$('driveSwitchChange').textContent=q.change;
 p.hidden=false;
 try{navigator.vibrate?.([120,80,120])}catch{}
 if($('voiceToggle').checked&&'speechSynthesis'in window){try{const u=new SpeechSynthesisUtterance(q.voice);u.lang='it-IT';speechSynthesis.speak(u)}catch{}}
 // No answer: the question goes away after 20 s and the current GPX stays (as on iOS/Android).
 clearTimeout(switchPromptTimer);switchPromptTimer=setTimeout(hideSwitchPrompt,SWITCH_QUESTION_MS);
}
// The GTFS trip to keep after a switch: the one in use, or the shift trip found again
// (the trip may have started without stops, e.g. on a detour they did not fit).
function switchTrip(trip,shift,leg){
 if(trip)return trip;
 if(!shift||!leg||leg.kind!=='service')return null;
 const journey=shiftJourney(shiftRun.index,shift);
 try{return journey?journeyTrip(shift,journey):shiftGtfsTrip(leg,current?.academy)}catch(e){return null}
}
// Stops of the same trip on the GPX just chosen. Going onto a detour, the stops on the
// skipped stretch are not on the new GPX: they are left out (with the suspended ones of the
// communication) instead of losing every stop; back on the normal route the trip's whole
// GTFS list fits again. Temporary stops are added again by showAcademyRoute.
function stopsAfterSwitch(route,trip,prev){
 if(!feed||!route?.points?.length)return null;
 const pts=route.points.map(([lat,lng])=>({lat,lng})),dists=shapeMetrics(pts);
 const ok=s=>s?.stop&&Number.isFinite(s.stop.lat)&&Number.isFinite(s.stop.lng);
 const full=trip?.trip_id?(feed.timesByTrip.get(trip.trip_id)||[]).filter(ok):[];
 // On a detour GPX a skipped stop can still lie within the matching tolerance of the new
 // road: there only the stops right on the GPX are kept, so none is announced off route.
 const detour=!!(route._detour||route._evidence?.detourOf?.length);
 for(const source of [full,(prev||[]).filter(s=>ok(s)&&!s.temporary)]){
  const list=withoutSuspendedStops(route,source);
  if(list.length<2)continue;
  if(!detour&&matchStopsStrict(list,pts,dists).ok)return {trip,stops:list};
  const near=list.filter(s=>nearestOnShape(s.stop,pts,dists).d<=60);
  if(near.length>=2&&near.length>=list.length*.8&&matchStopsStrict(near,pts,dists).ok)return {trip,stops:near};
 }
 const pick=trip?shiftStopsFor(route,trip):null;
 return pick?{trip:pick.trip,stops:pick.stops}:null;
}
// Switch to the other GPX and go on from where the bus is (or the simulated bus).
function switchRouteAlternative(data){
 const alt=routeAlternative();if(!alt||!current)return;
 hideSwitchPrompt();
 const demo=navDemo;
 let point=data&&Number.isFinite(data.lat)&&Number.isFinite(data.lng)?{lat:data.lat,lng:data.lng}:null;
 if(!point&&simulation)point=pointAt(current.points,current.dists,simIndex);
 if(!point&&lastNavPoint)point=lastNavPoint;
 const shift=shiftRun&&currentShift(),leg=shift?.legs?.[shiftRun.index];
 // The trip and its stops before the switch: the new GPX keeps the same trip.
 const trip=current.trip?.trip_id?current.trip:null,prevStops=current.stops||[];
 // The running navigation is replaced, not ended: no 'stop' to the native screen.
 if(simulation){clearInterval(simulation);simulation=null}
 if(watcher!==null){navigator.geolocation.clearWatch(watcher);watcher=null}
 nativeActive=false;
 if(alt.kind==='detour'){
  const base=academy.find(r=>r.id===(current.academy._detour?.base??current.academy.id));if(!base)return;
  // The detour asked about (native/web question) or the next one ahead (button) changes;
  // the others stay as they are.
  const part=data&&data.part!=null?+data.part:alt.part,now=new Date();
  const toggled=alt.parts.find(p=>+p.det.communication===part)||alt.parts.find(p=>+p.det.communication===alt.part);
  const found=alt.parts.map(p=>{const w=Deviazioni.windows(p.comm);return {route:p.det,communication:p.comm,window:w.find(x=>x.to>now)||w.at(-1)||null}});
  const offs=new Set(alt.parts.filter(p=>p===toggled?p.on:!p.on).map(p=>+p.det.communication));
  detourContext={parts:found,offs};
  try{pickAcademyRoute(base,false)}finally{detourContext=null}
  if(leg)for(const p of alt.parts)setShiftDetourOff(leg,+p.det.communication,offs.has(+p.det.communication),found);
  alt.onDetour=toggled.on;
 }else{
  detourContext={parts:[],offs:new Set()};
  try{pickAcademyRoute(alt.target,false)}finally{detourContext=null}
  if(leg&&alt.kind==='market')toggleShiftMarket(leg,alt.onDetour);
  if(leg&&alt.kind==='gpx'){shiftChoices[Turni.legKey(leg)]=alt.target.id;saveShiftChoices()}
 }
 if(shiftRun){shiftRun.routeId=current?.academy?.id;saveShiftRun();shiftAlong=0}
 const kept=current?.academy?stopsAfterSwitch(current.academy,switchTrip(trip,shift,leg),prevStops):null;
 if(kept)showAcademyRoute(true,kept.trip,kept.stops);
 if(shiftRun){shiftRun.stops=current?.stops?.length||0;saveShiftRun()}
 toast(alt.onDetour?'Percorso normale':'Deviazione attiva');
 showWizardStep(2);
 if(demo){resumeSimPoint=point;startDemo()}else startGPS();
}

// ---- Indicatore di percorso e corsia ----
// Shown small during navigation (next to "Prossima fermata") and in the terminus sheet
// for the next trip: "408 MIRANO · Corsia 5".
function routeIndicator(route){
 const i=route?._evidence?.indicatorRecords?.[0];
 if(!i||i.outOfService)return route?._evidence?.serviceStatus==='out-of-service'?'FUORI SERVIZIO':'';
 return [i.display||i.code,i.fixed].filter(Boolean).join(' ').trim();
}
function routeInfoText(route){
 if(!route)return '';
 const corsia=globalThis.Corsie?Corsie.label(route,ticketData):'';
 return [routeIndicator(route),corsia].filter(Boolean).join(' · ');
}

// ---- Corse unite (stesso mezzo, un solo GPX: Padova → Noale → Treviso) ----
// turni.json "journey" (scripts/build_journeys.py): two back-to-back trips of a shift
// navigated on the GPX that covers both. Used only when the GPX the shift resolved for
// both trips are the ones the journey was built for.
let shiftSimStartM=null;
// Also when the GPX chosen for the first trip is itself the whole journey (Padova - Noale -
// Treviso picked for Padova → Noale): the next trip is driven on the same GPX, so it is
// done at the end of it, not offered again at Treviso.
function shiftJourney(index,shift=currentShift()){
 const legs=shift?.legs||[],j=legs[index]?.journey;
 if(j?.pick?.length)return journeyAt(j.part===0?index:index-1,shift,j.part);
 return journeyAt(index,shift,0)||journeyAt(index-1,shift,1);
}
// "E062" → "62": the line of the GPX catalog.
function shiftLineNumber(leg){const m=/(\d+)/.exec(String(leg?.line||''));return m?String(+m[1]):''}
function shiftLineRoutes(leg){
 const n=shiftLineNumber(leg);if(!n||!academy?.length)return [];
 return academy.filter(r=>String(r.line)===n).sort((a,b)=>a.name.localeCompare(b.name,'it')).map(r=>r.id);
}
// Where a place of the shift ("MASERA'") lies along a GPX: the start or end of the catalog
// GPX that begin or end there ("Due Carrare S.S. - Maserà"), when one is on that GPX (<= 60 m).
const placeAlongCache=new Map();
function placeAlong(token,route){
 if(!token||!route)return null;
 const key=token+'|'+route.id;
 if(placeAlongCache.has(key))return placeAlongCache.get(key);
 const pts=route.points.map(([lat,lng])=>({lat,lng})),dists=shapeMetrics(pts);
 let best=null;
 for(const r of academy){
  const pl=Turni.places(String(r.name).replace(/^[^|]*\|\s*/,''));
  if(pl.length<2)continue;
  const ends=[];
  if(pl[0][0].startsWith(token))ends.push(r.points[0]);
  if(pl.at(-1)[0].startsWith(token))ends.push(r.points.at(-1));
  for(const [lat,lng] of ends){
   const hit=nearestOnShape({lat,lng},pts,dists);
   if(hit.d<=60&&(!best||hit.d<best.d))best=hit;
  }
 }
 const out=best?best.along:null;
 placeAlongCache.set(key,out);
 return out;
}
// GPX listed for the next trip (its own, detours, similar) that start where this trip
// starts and pass where the next trip starts, back to back in the shift: chosen for this
// trip, the two are driven as one.
function shiftOnward(i,shift){
 const legs=shift?.legs||[],a=legs[i],b=legs[i+1];
 if(a?.kind!=='service'||b?.kind!=='service')return [];
 const gap=Turni.minutes(b.dep)-Turni.minutes(a.arr);
 if(!(gap>=0&&gap<=30))return [];
 const from=Turni.places(a.desc)[0]?.[0],at=Turni.places(b.desc)[0]?.[0];
 const cand=[...new Set([b.route,...(b.options||[]),...(b.alternatives||[]),...Turni.similar(b,academy)].filter(Number.isInteger))];
 return cand.filter(id=>{
  const r=academy.find(x=>x.id===id);if(!r)return false;
  const s=placeAlong(from,r),m=placeAlong(at,r);
  return s!==null&&s<=400&&m!==null&&m>s+1000;
 });
}
function shiftPickable(i,shift){
 const leg=shift.legs[i];
 return Turni.similar(leg,academy).length+shiftOnward(i,shift).length+shiftLineRoutes(leg).length>0;
}
function journeyAt(ai,shift,part){
 const legs=shift?.legs||[],a=legs[ai],b=legs[ai+1];
 if(a?.kind!=='service'||b?.kind!=='service')return null;
 const ra=shiftPlan(a,shift).route,rb=shiftPlan(b,shift).route;
 const pick=a.journey?.part===0&&b.journey?.part===1?a.journey.pick||[]:[];
 const hit=pick.find(p=>p[0]===ra&&p[1]===rb)||(ra!==a.route?pick.find(p=>p[2]===ra):null);
 if(hit){
  const route=academy.find(r=>r.id===hit[2]);
  return route?{route,split:hit[3],part,pause:a.journey.pause||0,a:ai,b:ai+1}:null;
 }
 // The GPX of the first trip is itself the whole journey: whatever GPX the second one has
 // (none, the same, another whole one), both are done at the end of it.
 const whole=ra===null?null:pick.find(p=>p[2]===ra),route=ra===null?null:academy.find(r=>r.id===ra);
 if(!route)return null;
 const gap=Turni.minutes(b.dep)-Turni.minutes(a.arr);
 if(!(gap>=0&&gap<=30))return null;
 const split=whole?whole[3]:journeySplit(a,b,route,rb);
 return split===null?null:{route,split,part,pause:gap,a:ai,b:ai+1};
}
// Metres along a GPX where trip b begins, when that GPX passes by the start of trip a, then by
// the start of trip b, and ends where trip b ends; null when it does not (or b goes back to a).
function journeySplit(a,b,route,rb){
 const pa=Turni.places(a.desc),pb=Turni.places(b.desc),a0=pa[0]?.[0],b1=pb.at(-1)?.[0];
 const b0=pb.length>1?pb[0][0]:null; // "VO' - PADOVA": a name too short to be looked for
 // Trip b passes again by the start of trip a (out and back): never one journey.
 if(!a0||!b1||b1===b0||pb.flat().some(w=>w.startsWith(a0)))return null;
 const placesOf=r=>Turni.places(String(r.name).replace(/^[^|]*\|\s*/,'')),names=placesOf(route);
 if(names.length<2)return null;
 const ll=([lat,lng])=>({lat,lng}),pts=route.points.map(ll),dists=shapeMetrics(pts),total=dists.at(-1);
 if(metres(pts[0],pts.at(-1))<1000)return null; // a circular line
 // The GPX of trip b alone: one that starts further on, not another whole journey.
 const gpx=ids=>ids.filter(Number.isInteger).map(id=>academy.find(r=>r.id===id));
 const own=gpx([rb,b.route,...(b.options||[])])
  .find(r=>r&&r.id!==route.id&&r.points.length&&metres(ll(r.points[0]),pts[0])>1000&&(!b0||placesOf(r)[0]?.some(w=>w.startsWith(b0))));
 const named=names.at(-1).some(w=>w.startsWith(b1));
 if(!named&&!(own&&metres(ll(own.points.at(-1)),pts.at(-1))<=300))return null;
 const start=own?nearestOnShape(ll(own.points[0]),pts,dists):null;
 if(start?.d>3000)return null;
 const at=start?.d<=60?start.along:placeAlong(b0,route);
 // The end of trip b comes before its start on this GPX: trip b goes back.
 const back=named?null:placeAlong(b1,route);if(back!==null&&at!==null&&back<at)return null;
 if(at===null||!(at>=Math.max(1000,total*.03)&&at<=total-500))return null;
 // Trip a: from the start of the GPX, or from further on ("Padova - Monselice - Este -
 // Montagnana" for Monselice → Este → Montagnana), always before trip b.
 if(names[0].some(w=>w.startsWith(a0)))return at;
 const from=[placeAlong(a0,route),...gpx([a.route,...(a.options||[])]).filter(r=>r&&r.id!==route.id&&r.points.length)
  .map(r=>nearestOnShape(ll(r.points[0]),pts,dists)).filter(h=>h.d<=60).map(h=>h.along)].filter(x=>x!==null);
 return from.some(x=>x<at-1000)?at:null;
}
// The same place on the GPX being driven: a temporary detour changes the metres.
function journeySplitOn(journey,points,dists){
 const pts=journey.route.points.map(([lat,lng])=>({lat,lng}));
 if(!points?.length||points.length===pts.length)return journey.split;
 const hit=nearestOnShape(pointAt(pts,shapeMetrics(pts),journey.split),points,dists);
 // The change of trip lies on the stretch cut off: about there, and never lost.
 return hit.d<=60?hit.along:Math.min(journey.split,dists.at(-1)-600);
}
// Stops of both trips (GTFS) as one trip on the journey GPX.
function journeyTrip(shift,journey){
 const a=shift.legs[journey.a],b=shift.legs[journey.b];
 const ta=shiftGtfsTrip(a,shiftRoute(a,shift)),tb=shiftGtfsTrip(b,shiftRoute(b,shift));
 if(!ta||!tb||!feed)return ta||tb||null;
 // One of the two is already the whole run in the timetable.
 const ends=t=>{const l=feed.timesByTrip.get(t.trip_id)||[];return [l[0]?.stop,l.at(-1)?.stop]},near=(x,y)=>x&&y&&metres(x,y)<300;
 const [a0,a1]=ends(ta),[b0,b1]=ends(tb);
 if(ta.trip_id===tb.trip_id||near(a1,b1))return ta;
 if(near(a0,b0))return tb;
 const id='journey:'+ta.trip_id+'+'+tb.trip_id;
 if(!feed.timesByTrip.has(id)){
  const A=feed.timesByTrip.get(ta.trip_id)||[],B=feed.timesByTrip.get(tb.trip_id)||[];
  const same=x=>A.length&&x?.stop&&A.at(-1).stop&&(x.stop.stop_id===A.at(-1).stop.stop_id||metres(x.stop,A.at(-1).stop)<60);
  feed.timesByTrip.set(id,A.concat(B.filter((x,i)=>!(i===0&&same(x)))));
 }
 return {...ta,trip_id:id,trip_headsign:tb.trip_headsign||ta.trip_headsign};
}
// The bus reached the start of the next trip of the journey. No stop in the shift: the
// trip changes on its own and navigation goes on. A stop: the usual terminus sheet.
function shiftSplitReached(){
 if(!shiftRun||shiftRun.split==null)return;
 const shift=currentShift(),journey=shiftJourney(shiftRun.index,shift);
 shiftRun.split=null;
 if(!journey||journey.part!==0){saveShiftRun();return}
 if(journey.pause>0){saveShiftRun();shiftArrived(nativeActive?4000:0);return}
 shiftRun.done=journey.a;shiftRun.index=journey.b;shiftArrivedFor=null;saveShiftRun();
 if(shiftRun.sim)setShiftClock(Turni.minutes(shift.legs[journey.b].dep));
 refreshReadySummary();
}
// Last line: this file has been read to the end (avvio.js).
window.LINEAPILOT_PRONTA=true;
