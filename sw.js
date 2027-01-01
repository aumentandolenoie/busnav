/* LineaPilot · app files (code, style, libraries) for the web app.
   Each version is installed whole in its own cache and served from there: the app opens at
   once, also without network, and never mixes files of two versions. BUILD is the digest of
   the files (scripts/build_sw.cjs): when it changes the browser installs the new version in
   the background, used from the next opening. Data files are kept by datastore.js. */
const BUILD='84548e220243';
const CACHE='lineapilot-shell-'+BUILD;
const CORE=['./','./index.html','./style.css','./ui.css','./build.js','./config.js','./vendor/leaflet.css','./vendor/leaflet.js','./vendor/leaflet-rotate.js','./vendor/jszip.js','./datastore.js','./catalog.js','./status.js','./gpx-tracker.js','./app.js','./route-stops.js','./route-arrows.js','./tickets.js','./corsie.js','./turni.js','./deviazioni.js','./comuni.js','./dovesiva.js','./ui.js','./passeggeri.js','./bacheca.js','./avvio.js','./icon.svg','./apple-touch-icon.png','./icons/icon-192.png','./icons/icon-512.png','./manifest.webmanifest'];
const FILES=new Set(CORE.map(f=>new URL(f,self.location).pathname));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE)
 .then(cache=>cache.addAll(CORE.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith('lineapilot-shell-')&&k!==CACHE).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 if(url.origin!==location.origin||!FILES.has(url.pathname))return;
 event.respondWith(caches.open(CACHE).then(c=>c.match(url.pathname)).then(hit=>hit||fetch(event.request)));
});
