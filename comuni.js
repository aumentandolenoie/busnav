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
 function townOf(data,lat,lng){
  if(!data?.comuni||!Number.isFinite(lat)||!Number.isFinite(lng))return '';
  for(const c of data.comuni){
   const [s,w,n,e]=c.b;
   if(lat<s||lat>n||lng<w||lng>e)continue;
   if(inside(c.r,lat,lng))return c.n;
  }
  return '';
 }
 /** Consecutive stops of the same town in one group, in route order.
  *  stops: [{name,lat,lng,...}] → [{town,stops:[{...,index}]}]. A stop with no known
  *  town joins the group before it (or after it, at the start of the route). */
 function groups(data,stops){
  const towns=stops.map(s=>townOf(data,s.lat,s.lng));
  for(let i=1;i<towns.length;i++)if(!towns[i])towns[i]=towns[i-1];
  for(let i=towns.length-2;i>=0;i--)if(!towns[i])towns[i]=towns[i+1];
  const out=[];
  stops.forEach((s,index)=>{
   const town=towns[index]||'';
   const last=out[out.length-1];
   if(last&&last.town===town)last.stops.push({...s,index});
   else out.push({town,stops:[{...s,index}]});
  });
  return out;
 }
 /** Town of every stop (same fill rule as groups), for the native drive screen. */
 function towns(data,stops){return groups(data,stops).flatMap(g=>g.stops.map(()=>g.town))}
 /** "Padova → Este → Montagnana": first, a middle and last town of the route. */
 function routeText(list){
  const names=list.map(g=>g.town).filter(Boolean);
  const unique=names.filter((n,i)=>names.indexOf(n)===i);
  if(unique.length<=3)return unique.join(' → ');
  const mid=unique[Math.floor((unique.length-1)/2)];
  return [unique[0],mid,unique[unique.length-1]].join(' → ');
 }
 return {inside,townOf,groups,towns,routeText};
});
