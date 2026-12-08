/* Comune (town) of each stop, from comuni.json (OSM boundaries, scripts/build_comuni.py).
 * Used to group the stops of a trip by place: Padova · Albignasego · Monselice · Este …
 * Stop names do not always say the town ("Castello del Catajo"), the position does. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;else root.Comuni=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 // Even-odd rule over all rings (outer + holes) of a comune.
 function inside(rings,lat,lng){
  let hit=false;
  for(const ring of rings){
   for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [ay,ax]=ring[i],[by,bx]=ring[j];
    if((ay>lat)!==(by>lat)&&lng<(bx-ax)*(lat-ay)/(by-ay)+ax)hit=!hit;
   }
  }
  return hit;
 }
 function comuneAt(data,lat,lng){
  if(!data?.comuni||!Number.isFinite(lat)||!Number.isFinite(lng))return null;
  for(const c of data.comuni){
   const [s,w,n,e]=c.b;
   if(lat<s||lat>n||lng<w||lng>e)continue;
   if(inside(c.r,lat,lng))return c;
  }
  return null;
 }
 function townOf(data,lat,lng){return comuneAt(data,lat,lng)?.n||''}
 // Localities (OSM place nodes, comuni.json "l"): a stop belongs to a frazione when it is
 // close to that frazione's centre and closer to it than to the comune's own centre.
 // A city keeps its quarters together ("Padova"), so only villages and hamlets count there.
 const REACH={village:1200,hamlet:500,suburb:1000,quarter:800,neighbourhood:500};
 const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 function metres(lat1,lng1,lat2,lng2){const k=Math.cos(lat1*Math.PI/180);return Math.hypot((lat2-lat1)*110540,(lng2-lng1)*111320*k)}
 function placeOf(data,lat,lng,name){
  const c=comuneAt(data,lat,lng);if(!c)return null;
  const list=Array.isArray(c.l)?c.l:[],own=fold(c.n);
  // The stop's own name wins when it names a locality of this comune ("M. Grappa 8 Tencarola").
  const words=' '+fold(name)+' ',city=list.some(p=>p.k==='city');
  if(words.trim()){
   const named=list.filter(p=>p.k in REACH&&(!city||p.k==='village'||p.k==='hamlet')&&fold(p.n).length>3&&words.includes(' '+fold(p.n)+' ')&&metres(lat,lng,p.p[0],p.p[1])<=3000)
    .sort((a,b)=>fold(b.n).length-fold(a.n).length)[0];
   if(named)return {town:named.n,comune:c.n};
  }
  const main=list.filter(p=>fold(p.n)===own||own.startsWith(fold(p.n)+' ')&&(p.k==='town'||p.k==='city'));
  const toMain=main.length?Math.min(...main.map(p=>metres(lat,lng,p.p[0],p.p[1]))):Infinity;
  let best=null,bd=Infinity;
  for(const p of list){
   if(!(p.k in REACH)||main.includes(p))continue;
   if(city&&p.k!=='village'&&p.k!=='hamlet')continue;
   const d=metres(lat,lng,p.p[0],p.p[1]);
   if(d<=REACH[p.k]&&d<bd&&d<toMain){best=p;bd=d}
  }
  return {town:best?best.n:c.n,comune:c.n};
 }
 /** Consecutive stops of the same town in one group, in route order.
  *  stops: [{name,lat,lng,...}] → [{town,stops:[{...,index}]}]. A stop with no known
  *  town joins the group before it (or after it, at the start of the route). */
 function groups(data,stops){
  const places=stops.map(s=>placeOf(data,s.lat,s.lng,s.name));
  for(let i=1;i<places.length;i++)if(!places[i])places[i]=places[i-1];
  for(let i=places.length-2;i>=0;i--)if(!places[i])places[i]=places[i+1];
  const out=[];
  stops.forEach((s,index)=>{
   const town=places[index]?.town||'',comune=places[index]?.comune||'';
   const last=out[out.length-1];
   if(last&&last.town===town&&last.comune===comune)last.stops.push({...s,index});
   else out.push({town,comune,stops:[{...s,index}]});
  });
  // A single stop between two stops of the same place belongs to it (borders are fuzzy).
  for(let i=1;i<out.length-1;i++){
   const a=out[i-1],b=out[i],c=out[i+1];
   if(b.stops.length===1&&a.town===c.town&&a.comune===c.comune){a.stops.push(...b.stops,...c.stops);out.splice(i,2);i--}
  }
  return out;
 }
 /** "Tencarola · Selvazzano Dentro", or just "Padova" when the stop is in the comune's centre. */
 function label(g){return g.comune&&g.comune!==g.town?g.town+' · '+g.comune:g.town}
 /** Place of every stop (same fill rule as groups), for the native drive screen. */
 function towns(data,stops){return groups(data,stops).flatMap(g=>g.stops.map(()=>label(g)))}
 /** Every place the route stops in, once, in route order: "Padova, Tencarola, Abano Terme". */
 function places(list){const names=list.map(g=>g.town).filter(Boolean);return names.filter((n,i)=>names.indexOf(n)===i)}
 /** "Padova → Este → Montagnana": first, a middle and last town of the route. */
 function routeText(list){
  const names=list.map(g=>g.town).filter(Boolean);
  const unique=names.filter((n,i)=>names.indexOf(n)===i);
  if(unique.length<=3)return unique.join(' → ');
  const mid=unique[Math.floor((unique.length-1)/2)];
  return [unique[0],mid,unique[unique.length-1]].join(' → ');
 }
 /** Every comune of the route in order; a comune with frazioni lists its localities in brackets,
     in route order, its own name included when it has stops there too:
     "Padova → Selvazzano Dentro (Brentelle di Sotto, Tencarola) → Abano Terme →
      Montegrotto Terme (Montegrotto Terme, Turri)". */
 function summary(list){
  const parts=[];
  for(const g of list||[]){
   if(!g.town)continue;
   const comune=g.comune||g.town,last=parts[parts.length-1];
   if(last&&last.comune===comune){if(!last.towns.includes(g.town))last.towns.push(g.town)}
   else parts.push({comune,towns:[g.town]});
  }
  return parts.map(p=>p.towns.length===1&&p.towns[0]===p.comune?p.comune:p.comune+' ('+p.towns.join(', ')+')').join(' → ');
 }
 return {inside,townOf,placeOf,groups,towns,label,places,routeText,summary};
});
