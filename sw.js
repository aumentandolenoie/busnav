const CACHE='lineapilot-shell-v62';
const CORE=['./','./index.html','./style.css','./datastore.js','./gpx-tracker.js','./app.js','./route-stops.js','./route-arrows.js','./tickets.js','./corsie.js','./turni.js','./turni.json','./turni-variazioni.json','./deviazioni.js','./deviazioni.json','./comuni.js','./comuni.json','./stop-fixes.json','./ui.js','./ui.css','./fares/polimetriche-padova.json','./academy-supplemental-routes.json','./academy-evidence.json','./icon.svg','./apple-touch-icon.png','./icons/icon-192.png','./icons/icon-512.png','./manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith('lineapilot-shell-')&&k!==CACHE).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(url.origin!==location.origin)return;
 // Always check for a new application build; cached shell is only a fallback.
 event.respondWith(fetch(event.request).then(response=>{
  if(response.ok){const copy=response.clone();caches.open(CACHE).then(c=>c.put(event.request,copy)).catch(()=>{});}
  return response;
 }).catch(async()=>await caches.match(event.request)||Response.error()));
});

