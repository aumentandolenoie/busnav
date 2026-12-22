/* LineaPilot · one channel for every data file (Beta v2, fase 1).

   Every data file of the app (turni, variazioni, deviazioni, fermate spostate, catalogo
   GPX, verifiche GPX, comuni, polimetriche, istruzioni stradali per GPX) is read through
   DataStore:

   - at start the copy kept on the device is used when it is newer than the one inside the
     app, otherwise the one inside the app (so the app works without network);
   - then, when online, the list of files published on GitHub (main) is read once: each
     file whose content changed (git blob SHA-1) is downloaded, checked against that SHA-1,
     kept on the device (IndexedDB) and announced with the "lineapilot-data" event;
   - nothing needs a new installation of the app: only a change of code does.

   The SHA-1 of each file inside the app is written by the build (data-bundle.json), so
   "newer" means "different from the app's own copy and published after the app was built". */
(function(){
 'use strict';
 const REPO='aumentandolenoie/busnav',BRANCH='main';
 // (tests point these at a local stand-in)
 const RAW=globalThis.LINEAPILOT_DATA_RAW||'https://raw.githubusercontent.com/'+REPO+'/'+BRANCH+'/';
 const API=globalThis.LINEAPILOT_DATA_API||'https://api.github.com/repos/'+REPO+'/git/trees/';
 const DATASETS=['turni.json','turni-variazioni.json','deviazioni.json','stop-fixes.json','official-routes.json',
  'academy-supplemental-routes.json','academy-evidence.json','comuni.json','fares/polimetriche-padova.json'];
 const INDEX_KEY='lineapilot-data-index',DB='lineapilot-data',STORE='files';
 const MIN_CHECK_MS=20*60000;                 // at most every 20 minutes (GitHub: 60 calls/hour)
 let bundle=null,index={},lastCheck=0,checking=null,guidanceTree=null;
 const listeners=new Set();
 try{index=JSON.parse(localStorage.getItem(INDEX_KEY)||'{}')||{}}catch{index={}}
 function saveIndex(){try{localStorage.setItem(INDEX_KEY,JSON.stringify(index))}catch{}}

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

 // ---- integrity: the git blob SHA-1 of the content ----
 async function gitSha(content){
  if(!globalThis.crypto?.subtle)return null;        // not a secure context: size check only
  const body=typeof content==='string'?new TextEncoder().encode(content):content,head=new TextEncoder().encode('blob '+body.length+'\0');
  const all=new Uint8Array(head.length+body.length);all.set(head);all.set(body,head.length);
  const hash=await crypto.subtle.digest('SHA-1',all);
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
 }

 // SHA-1 of the app's own copy: from data-bundle.json (native builds), else computed once
 // from the file (web app, deployed without a build step).
 const ownShas=new Map();
 async function ownSha(path){
  const b=await loadBundle();
  if(b.files?.[path])return b.files[path];
  if(!ownShas.has(path))ownShas.set(path,localBytes(path).then(gitSha).catch(()=>null));
  return ownShas.get(path);
 }
 /** The device copy when it is the newest, else the app's own. Never throws for the app's copy. */
 async function getText(path){
  const kept=index[path];
  if(kept&&kept.sha&&kept.sha!==await ownSha(path)){
   try{const t=await readStored(path);if(typeof t==='string')return t}catch{}
  }
  return localText(path);
 }
 async function get(path){return JSON.parse(await getText(path))}

 /** Which copy is in use and since when (for the Impostazioni/Dati page). */
 async function status(){
  const b=await loadBundle();
  return DATASETS.map(path=>({path,updated:!!(index[path]?.sha&&index[path].sha!==b.files?.[path]),
   at:index[path]?.at||null,size:index[path]?.size||null})).concat([{path:'road-guidance',
   updated:Object.keys(index).some(k=>k.startsWith('road-guidance/')),at:null,size:null}]);
 }

 async function tree(sha){
  const r=await fetch(API+sha+'?t='+Date.now(),{cache:'no-store',headers:{Accept:'application/vnd.github+json'}});
  if(!r.ok)throw Error('GitHub '+r.status);
  return r.json();
 }
 async function download(path,sha,size){
  const r=await fetch(RAW+path+'?sha='+sha+'&t='+Date.now(),{cache:'no-store'});
  if(!r.ok)throw Error('HTTP '+r.status);
  const bytes=new Uint8Array(await r.arrayBuffer()),check=await gitSha(bytes),text=new TextDecoder().decode(bytes);
  if(check?check!==sha:(size&&bytes.length!==size))throw Error('contenuto non verificato: '+path+(check?' ('+check.slice(0,7)+')':''));
  JSON.parse(text);                                   // never keep a broken file
  await writeStored(path,text);
  index[path]={sha,size:size||null,at:new Date().toISOString()};saveIndex();
 }

 /** Look for newer data online; resolves with the paths that changed. */
 function refresh(force=false){
  if(checking)return checking;
  if(!force&&Date.now()-lastCheck<MIN_CHECK_MS)return Promise.resolve([]);
  if(typeof navigator!=='undefined'&&navigator.onLine===false)return Promise.resolve([]);
  lastCheck=Date.now();
  checking=(async()=>{
   const changed=[];
   const root=await tree(BRANCH);
   const sha={};
   for(const e of root.tree||[])sha[e.path]=e;
   const fares=sha.fares?await tree(sha.fares.sha):null;
   if(fares)for(const e of fares.tree||[])sha['fares/'+e.path]=e;
   guidanceTree=sha['road-guidance']?.sha||null;
   const debug=globalThis.LINEAPILOT_DEBUG_DATA?(...a)=>console.log('[data]',...a):()=>{};
   for(const path of DATASETS){
    const remote=sha[path];if(!remote)continue;
    const own=await ownSha(path),current=index[path]?.sha||own;
    debug(path,'remote',remote.sha.slice(0,7),'own',String(own).slice(0,7),'kept',String(index[path]?.sha).slice(0,7));
    if(remote.sha===current)continue;
    if(remote.sha===own){delete index[path];saveIndex();changed.push(path);continue}   // back to the app's copy
    try{await download(path,remote.sha,remote.size);changed.push(path)}catch(e){console.info('Dati non aggiornati',path,e.message)}
   }
   if(changed.length)for(const fn of listeners)try{fn(changed)}catch(e){console.error(e)}
   if(changed.length&&typeof dispatchEvent==='function')dispatchEvent(new CustomEvent('lineapilot-data',{detail:{changed}}));
   return changed;
  })().catch(e=>{console.info('Controllo dati online non riuscito',e.message);return []}).finally(()=>{checking=null});
  return checking;
 }

 /** Road instructions of one official GPX: the newest published copy, else the app's own. */
 let guidanceList=null;
 async function roadGuidance(id){
  const path='road-guidance/'+id+'.json',b=await loadBundle(),own=b.guidance?.[id];
  try{
   if(guidanceTree&&!guidanceList)guidanceList=tree(guidanceTree).then(t=>Object.fromEntries((t.tree||[]).map(e=>[e.path,e]))).catch(()=>null);
   const list=guidanceList&&await guidanceList,remote=list?.[id+'.json'];
   if(remote&&remote.sha!==own&&remote.sha!==index[path]?.sha)await download(path,remote.sha,remote.size);
   if(index[path]?.sha&&index[path].sha!==own){const t=await readStored(path);if(typeof t==='string')return JSON.parse(t)}
  }catch(e){console.info('Istruzioni online non disponibili',id,e.message)}
  return JSON.parse(await localText('./'+path));
 }

 function onChange(fn){listeners.add(fn);return()=>listeners.delete(fn)}
 globalThis.DataStore={DATASETS,get,getText,refresh,roadGuidance,onChange,status,gitSha};
})();
