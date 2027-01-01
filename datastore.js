/* LineaPilot · one channel for every data file (Beta v2, fase 1).

   Every data file of the app (turni, variazioni, deviazioni, fermate spostate, catalogo
   GPX, verifiche GPX, comuni, polimetriche, istruzioni stradali per GPX) is read through
   DataStore:

   - at start the copy kept on the device is used, otherwise the one inside the app (or, on
     the web, the one of the site, kept from then on: later openings read no data from the
     network and work without it);
   - then, when online and never while driving, the list of files published on GitHub (main)
     is read once: only the files whose content changed (git blob SHA-1) are downloaded,
     checked against that SHA-1, kept on the device (IndexedDB) and announced with the
     "lineapilot-data" event;
   - nothing needs a new installation of the app: only a change of code does.

   The SHA-1 of each file inside the native apps is written by the build (data-bundle.json),
   so "newer" means "different from the app's own copy and published after the app was
   built". On the web the SHA-1 is computed once, on the bytes just read. */
(function(){
 'use strict';
 const REPO='aumentandolenoie/busnav',BRANCH='main';
 // (tests point these at a local stand-in)
 const RAW=globalThis.LINEAPILOT_DATA_RAW||globalThis.LineaConfig?.links.data||'https://raw.githubusercontent.com/'+REPO+'/'+BRANCH+'/';
 const API=globalThis.LINEAPILOT_DATA_API||globalThis.LineaConfig?.links.dataList||'https://api.github.com/repos/'+REPO+'/git/trees/';
 const DATASETS=['turni.json','turni-variazioni.json','deviazioni.json','stop-fixes.json','catalog-index.json',
  'catalog-geometry.json','comuni.json','vie.json','fares/polimetriche-padova.json'];
 // Small files read directly when the GitHub list is not reachable (60 calls/hour per network).
 const SMALL=['deviazioni.json','turni-variazioni.json','stop-fixes.json'];
 const INDEX_KEY='lineapilot-data-index',CHECK_KEY='lineapilot-data-check',DB='lineapilot-data',STORE='files';
 const MIN_CHECK_MS=(globalThis.LineaConfig?.every.data||20)*60000;                 // at most every 20 minutes (GitHub: 60 calls/hour)
 let bundle=null,index={},lastCheck=(()=>{try{return +localStorage.getItem(CHECK_KEY)||0}catch{return 0}})(),checking=null,guidanceTree=(()=>{try{return localStorage.getItem('lineapilot-data-guidance')}catch{return null}})();
 const listeners=new Set();
 try{index=JSON.parse(localStorage.getItem(INDEX_KEY)||'{}')||{}}catch{index={}}
 function saveIndex(){try{localStorage.setItem(INDEX_KEY,JSON.stringify(index))}catch{}}

 /** fetch that never hangs on a weak network. */
 async function fetchWithin(ms,url,options={}){
  const c=typeof AbortController==='function'?new AbortController():null,timer=c&&setTimeout(()=>c.abort(),ms);
  try{const r=await fetch(url,c?{...options,signal:c.signal}:options);if(!r.ok)throw Error('HTTP '+r.status);
   // the body too must arrive within the time
   return new Uint8Array(await r.arrayBuffer())}finally{clearTimeout(timer)}
 }
 const within=(ms,promise,fallback)=>Promise.race([promise,new Promise(r=>setTimeout(()=>r(fallback),ms))]);

 // ---- reading files inside the app (fetch, or XHR for native custom schemes) ----
 function localText(path){
  return fetch(path).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.text()}).catch(()=>new Promise((resolve,reject)=>{
   const x=new XMLHttpRequest();x.open('GET',path);
   x.onload=()=>{if(x.status&&x.status!==200){reject(Error('HTTP '+x.status));return}resolve(x.responseText)};
   x.onerror=()=>reject(Error('file non presente nell’app'));x.send();
  }));
 }
 // The app's own copy as bytes (its SHA-1 must be computed on the bytes, not on re-encoded text).
 function localBytes(path){
  return fetch(path).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.arrayBuffer()}).catch(()=>new Promise((resolve,reject)=>{
   const x=new XMLHttpRequest();x.open('GET',path);x.responseType='arraybuffer';
   x.onload=()=>{if(x.status&&x.status!==200){reject(Error('HTTP '+x.status));return}resolve(x.response)};
   x.onerror=()=>reject(Error('file non presente nell’app'));x.send();
  })).then(b=>new Uint8Array(b));
 }
 function loadBundle(){
  // The web app is published without a build step: no list of its files to look for.
  if(!bundle&&!globalThis.webkit?.messageHandlers?.lineaPilot&&!globalThis.LineaPilotAndroid&&!globalThis.LINEAPILOT_BUNDLE)bundle=Promise.resolve({files:{},guidance:{},builtAt:null});
  if(!bundle)bundle=localText('data-bundle.json').then(t=>JSON.parse(t)).catch(()=>({files:{},guidance:{},builtAt:null})).then(b=>{
   // A copy downloaded before this app was built is not newer than the app's own one.
   if(b.builtAt){let dropped=false;for(const [k,v] of Object.entries(index))if(!v.at||v.at<b.builtAt){delete index[k];dropped=true}if(dropped)saveIndex()}
   return b;
  });
  return bundle;
 }

 // ---- device storage (IndexedDB: localStorage is too small for the catalog) ----
 let dbPromise=null;
 function db(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   if(typeof indexedDB==='undefined'){reject(Error('IndexedDB non disponibile'));return}
   const req=indexedDB.open(DB,1);
   req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(STORE))req.result.createObjectStore(STORE)};
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||Error('archivio dati non accessibile'));
  }).catch(e=>{dbPromise=null;throw e});
  return dbPromise;
 }
 async function idb(mode,fn){
  const d=await db();
  return new Promise((resolve,reject)=>{
   const tx=d.transaction(STORE,mode),req=fn(tx.objectStore(STORE));
   tx.oncomplete=()=>resolve(req?.result);tx.onerror=()=>reject(tx.error||Error('archivio dati'));
  });
 }
 const readStored=path=>idb('readonly',s=>s.get(path));
 const writeStored=(path,text)=>idb('readwrite',s=>s.put(text,path));
 const dropStored=path=>idb('readwrite',s=>s.delete(path));

 // ---- integrity: the git blob SHA-1 of the content ----
 async function gitSha(content){
  if(!globalThis.crypto?.subtle)return null;        // not a secure context: size check only
  const body=typeof content==='string'?new TextEncoder().encode(content):content,head=new TextEncoder().encode('blob '+body.length+'\0');
  const all=new Uint8Array(head.length+body.length);all.set(head);all.set(body,head.length);
  const hash=await crypto.subtle.digest('SHA-1',all);
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
 }

 const text=bytes=>new TextDecoder().decode(bytes);
 async function keep(path,bytes,extra={}){
  const sha=await gitSha(bytes);if(!sha)return;
  await writeStored(path,text(bytes));
  index[path]={sha,size:bytes.length,at:new Date().toISOString(),...extra};saveIndex();
 }
 // The native apps know the SHA-1 of their own files; the web app keeps what it read.
 const isWeb=async()=>!(await loadBundle()).builtAt;
 const ownSha=async path=>(await loadBundle()).files?.[path]||null;
 /** The app's own copy; on the web it is kept on the device while it is being used. */
 async function own(path){
  if(!await isWeb())return localText(path);
  const bytes=await localBytes(path);
  keep(path,bytes,{own:true}).catch(e=>console.info('Dati non conservabili',path,e?.message));
  return text(bytes);
 }
 /** The device copy when it is the newest, else the app's own. Never throws for the app's copy. */
 async function getText(path){
  const kept=index[path];
  if(kept?.sha&&kept.sha!==await ownSha(path)){
   try{const t=await readStored(path);if(typeof t==='string')return t}catch{}
   delete index[path];saveIndex();
  }
  return own(path);
 }
 async function get(path){
  const t=await getText(path);
  try{return JSON.parse(t)}
  catch(e){delete index[path];saveIndex();return JSON.parse(await own(path))}   // damaged copy
 }
 /** The copy of this app or site, whatever is kept on the device. */
 async function getOwn(path){delete index[path];saveIndex();return JSON.parse(await own(path))}

 /** Which copy is in use and since when (for the Impostazioni/Dati page). */
 async function status(){
  const b=await loadBundle();
  return DATASETS.map(path=>({path,updated:!!(index[path]?.sha&&!index[path].own&&index[path].sha!==b.files?.[path]),
   at:index[path]?.at||null,size:index[path]?.size||null})).concat([{path:'road-guidance',
   updated:Object.keys(index).some(k=>k.startsWith('road-guidance/')&&!index[k].own),at:null,size:null}]);
 }

 async function tree(sha){
  return JSON.parse(text(await fetchWithin(20000,API+sha+'?t='+Date.now(),{cache:'no-store',headers:{Accept:'application/vnd.github+json'}})));
 }
 async function download(path,sha,size){
  const bytes=await fetchWithin(180000,RAW+path+'?sha='+sha+'&t='+Date.now(),{cache:'no-store'}),check=await gitSha(bytes);
  if(check?check!==sha:(size&&bytes.length!==size))throw Error('contenuto non verificato: '+path+(check?' ('+check.slice(0,7)+')':''));
  JSON.parse(text(bytes));                            // never keep a broken file
  await writeStored(path,text(bytes));
  index[path]={sha,size:size||null,at:new Date().toISOString()};saveIndex();
 }
 // Without the list: the small files that change most (detours, shift changes, moved stops)
 // are read directly and kept when different.
 async function refreshSmall(){
  const changed=[];
  for(const path of SMALL)try{
   const bytes=await fetchWithin(20000,RAW+path+'?t='+Date.now(),{cache:'no-store'}),sha=await gitSha(bytes);
   JSON.parse(text(bytes));
   if(!sha||sha===(index[path]?.sha||await ownSha(path)))continue;
   await keep(path,bytes);changed.push(path);
  }catch(e){console.info('Dati non aggiornati',path,e.message);break}
  return changed;
 }
 async function announce(changed){
  if(!changed.length)return changed;
  for(const fn of listeners)try{fn(changed)}catch(e){console.error(e)}
  if(typeof dispatchEvent==='function')dispatchEvent(new CustomEvent('lineapilot-data',{detail:{changed}}));
  return changed;
 }

 /** Look for newer data online; resolves with the paths that changed. Never while driving. */
 let busy=()=>false;
 function refresh(force=false){
  if(checking)return checking;
  if(busy())return Promise.resolve([]);
  const since=Date.now()-lastCheck;
  if(!force&&since>=0&&since<MIN_CHECK_MS)return Promise.resolve([]);
  if(typeof navigator!=='undefined'&&navigator.onLine===false)return Promise.resolve([]);
  lastCheck=Date.now();try{localStorage.setItem(CHECK_KEY,String(lastCheck))}catch{}
  checking=(async()=>{
   const changed=[],web=await isWeb();let root;
   try{root=await tree(BRANCH)}
   catch(e){console.info('Elenco dati online non raggiungibile',e.message);return announce(await refreshSmall())}
   const sha={};
   for(const e of root.tree||[])sha[e.path]=e;
   const fares=sha.fares?await tree(sha.fares.sha).catch(()=>null):null;
   if(fares)for(const e of fares.tree||[])sha['fares/'+e.path]=e;
   const g=sha['road-guidance']?.sha||null;
   if(g&&g!==guidanceTree){guidanceTree=g;guidanceList=null;try{localStorage.setItem('lineapilot-data-guidance',g)}catch{}}
   const debug=globalThis.LINEAPILOT_DEBUG_DATA?(...a)=>console.log('[data]',...a):()=>{};
   for(const path of DATASETS){
    if(busy())break;                                  // a trip started: the rest at the next check
    const remote=sha[path];if(!remote)continue;
    const ownS=await ownSha(path),current=index[path]?.sha||ownS;
    debug(path,'remote',remote.sha.slice(0,7),'own',String(ownS).slice(0,7),'kept',String(index[path]?.sha).slice(0,7));
    // Web, never opened yet: nothing old to replace, it is read when needed.
    if(remote.sha===current||web&&!current)continue;
    if(remote.sha===ownS){delete index[path];saveIndex();changed.push(path);continue}   // back to the app's copy
    try{await download(path,remote.sha,remote.size);changed.push(path)}catch(e){console.info('Dati non aggiornati',path,e.message)}
   }
   return announce(changed);
  })().catch(e=>{console.info('Controllo dati online non riuscito',e.message);return []}).finally(()=>{checking=null});
  return checking;
 }

 /** Road instructions of one official GPX: the newest published copy, else the app's own. */
 let guidanceList=null;
 async function roadGuidance(id){
  const path='road-guidance/'+id+'.json',b=await loadBundle(),ownS=b.guidance?.[id];
  try{
   if(guidanceTree&&!guidanceList){const wanted=guidanceTree;guidanceList=tree(wanted).then(t=>Object.fromEntries((t.tree||[]).map(e=>[e.path,e]))).catch(()=>{guidanceList=null;return null})}
   // On a weak network the copy on the device is used at once.
   const list=guidanceList&&await within(2500,guidanceList,null),remote=list?.[id+'.json'],kept=index[path]?.sha;
   if(remote&&remote.sha!==ownS&&remote.sha!==kept)await within(6000,download(path,remote.sha,remote.size));
   if(index[path]?.sha&&index[path].sha!==ownS){const t=await readStored(path);if(typeof t==='string')return JSON.parse(t)}
  }catch(e){console.info('Istruzioni online non disponibili',id,e.message)}
  return JSON.parse(await own(path));
 }

 // Files of earlier versions of the app (the 17 MB catalog): their room is given back.
 for(const k of Object.keys(index))if(!DATASETS.includes(k)&&!k.startsWith('road-guidance/')){delete index[k];saveIndex();dropStored(k).catch(()=>{})}

 function onChange(fn){listeners.add(fn);return()=>listeners.delete(fn)}
 globalThis.DataStore={DATASETS,get,getText,getOwn,refresh,roadGuidance,onChange,status,gitSha,isWeb,
  builtAt:async()=>(await loadBundle()).builtAt,
  setBusy(fn){busy=fn}};
})();
