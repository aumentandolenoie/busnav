/* LineaPilot · catalogo GPX in due tempi.

   catalog-index.json (names, lines, indicators) is enough for lists and searches and opens
   at once; catalog-geometry.json holds every official GPX as an encoded polyline, decoded
   only when a route is used. Both are written by scripts/build_catalog.py from
   official-routes.json, which checks that every point is identical to the original. */
(function(root){
 'use strict';
 const KEEP_DECODED=80;
 function decode(text){
  const out=[];let i=0,lat=0,lng=0;
  const next=()=>{let shift=0,value=0,b;do{b=text.charCodeAt(i++)-63;value|=(b&31)<<shift;shift+=5}while(b>=32);return value&1?~(value>>1):value>>1};
  while(i<text.length){lat+=next();lng+=next();out.push([lat/1e6,lng/1e6])}
  return out;
 }
 let lines=null;const recent=new Map();
 class Route{
  constructor(row){Object.assign(this,row)}
  /** Points of the official GPX; empty until the geometry file is loaded. */
  get points(){
   const kept=recent.get(this.id);
   if(kept){recent.delete(this.id);recent.set(this.id,kept);return kept}
   const text=lines?.[this.id];if(!text)return [];
   const pts=decode(text);recent.set(this.id,pts);
   if(recent.size>KEEP_DECODED)recent.delete(recent.keys().next().value);
   return pts;
  }
 }
 function checkIndex(d){
  const ids=new Set((d?.routes||[]).map(r=>r.id)),count={};
  for(const r of d?.routes||[])count[r.category]=(count[r.category]||0)+1;
  if(d?.version!==1||!d.total||d.routes.length!==d.total||ids.size!==d.total||
   Object.entries(d.categories).some(([k,n])=>count[k]!==n))throw Error('Catalogo non valido');
  return d;
 }
 function checkGeometry(d,index){
  if(d?.version!==1||d.precision!==6||d.source!==index.source||index.routes.some(r=>!d.lines[r.id]))throw Error('Percorsi GPX non validi');
  return d;
 }
 const Catalog={ready:false,decode,Route,
  /** onIndex(index, routes) as soon as the lists can be shown; resolves when the GPX are usable. */
  async load(store,onIndex){
   const show=index=>{const routes=index.routes.map(r=>new Route(r));onIndex(index,routes);return index};
   let index=show(checkIndex(await store.get('catalog-index.json'))),geometry;
   try{geometry=checkGeometry(await store.get('catalog-geometry.json'),index)}
   catch(e){
    // The two files come from different updates (one download failed): the app's own pair.
    console.warn('Catalogo',e.message);
    index=show(checkIndex(await store.getOwn('catalog-index.json')));
    geometry=checkGeometry(await store.getOwn('catalog-geometry.json'),index);
   }
   recent.clear();lines=geometry.lines;Catalog.ready=true;
  }};
 if(typeof module!=='undefined'&&module.exports)module.exports=Catalog;
 root.Catalog=Catalog;
})(typeof globalThis!=='undefined'?globalThis:this);
