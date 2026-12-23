/* Temporary detours from company communications (deviazioni.json).
   A detour GPX replaces an official GPX only while one of the communication's
   windows overlaps the time the bus is on the detoured stretch. Communications
   cancelled or replaced by a later one are never used. Shared by the web app
   and, through it, iOS and Android. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.Deviazioni=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const MARGIN_MIN=5;       // tolerance around the window for the moment the bus reaches the detour
 const BUS_KMH=35;         // estimate of a manual trip's duration from the GPX length
 const INACTIVE=new Set(['sostituita','annullata']);

 /** '2026-11-25T20:30' (local time in Italy) → Date. */
 function parse(text){
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(text||''));
  return m?new Date(+m[1],+m[2]-1,+m[3],+m[4],+m[5]):null;
 }
 // A window without an end ("to": null) lasts until a later update hides it ("fino a nuovo avviso").
 const OPEN_END=new Date(2100,0,1);
 function windows(comm){
  return (comm?.windows||[]).map(w=>{const open=w.to==null;return {from:parse(w.from),to:open?OPEN_END:parse(w.to),open}})
   .filter(w=>w.from&&w.to&&w.to>w.from);
 }
 /** 'Com. n.683', or the label of a notice without a number ("Avviso del 5/12"). */
 function label(comm){return comm?.label||('Com. n.'+comm?.number)}
 function usable(comm){return !!comm&&!INACTIVE.has(comm.status)}
 function communication(data,number){return (data?.communications||[]).find(c=>+c.number===+number)||null}
 /** When the bus reaches the point where the detour leaves the official GPX, for a
     trip run from start to end (Dates), in proportion to the distance. */
 function reachAt(route,start,end){
  const total=route.baseLengthM||0;
  const a=total>0?Math.max(0,Math.min(1,(route.leaveAtM||0)/total)):0;
  return new Date(+start+(end-start)*a);
 }
 /** Detour of an official GPX for a trip from start to end: {route, communication, window} or null. */
 function forTrip(data,baseId,start,end){
  if(!(start instanceof Date)||!(end instanceof Date)||!(end>=start))return null;
  for(const route of data?.routes||[]){
   if(+route.base!==+baseId||route.combined)continue;
   const comm=communication(data,route.communication);
   if(!usable(comm))continue;
   // The detour applies when the bus gets there while the road is closed (±5 minutes).
   const t=+reachAt(route,start,end),m=MARGIN_MIN*60000;
   const window=windows(comm).find(w=>+w.from-m<=t&&t<=+w.to+m);
   if(window)return {route,communication:comm,window};
  }
  return null;
 }
 /** Manual navigation starting now. Trip duration: from the timetable when known
     (minutes), else estimated from the GPX length. */
 function forNow(data,baseId,now=new Date(),tripMinutes=0){
  for(const route of data?.routes||[]){
   if(+route.base!==+baseId||route.combined)continue;
   const minutes=tripMinutes>0?tripMinutes:Math.max(20,(route.baseLengthM||0)/1000/BUS_KMH*60);
   const found=forTrip({...data,routes:[route]},baseId,now,new Date(+now+minutes*60000));
   if(found)return found;
  }
  return null;
 }
 /** Every detour of an official GPX for a trip (one per communication, in order along the
     route): two communications can be in force on the same trip (Padova - Vicenza:
     piazza Garibaldi and viale Margherita). Each is checked at its own point. */
 function allForTrip(data,baseId,start,end){
  const out=[],seen=new Set();
  for(const route of data?.routes||[]){
   if(+route.base!==+baseId||route.combined||seen.has(+route.communication))continue;
   const found=forTrip({...data,routes:[route]},baseId,start,end);
   if(found){seen.add(+route.communication);out.push(found)}
  }
  return out.sort((a,b)=>(a.route.leaveAtM||0)-(b.route.leaveAtM||0));
 }
 function allForNow(data,baseId,now=new Date(),tripMinutes=0){
  const out=[],seen=new Set();
  for(const route of data?.routes||[]){
   if(+route.base!==+baseId||route.combined||seen.has(+route.communication))continue;
   const found=forNow({...data,routes:[route]},baseId,now,tripMinutes);
   if(found){seen.add(+route.communication);out.push(found)}
  }
  return out.sort((a,b)=>(a.route.leaveAtM||0)-(b.route.leaveAtM||0));
 }
 /** GPX to drive for the detours kept (found objects): none → null (official GPX), one →
     its GPX, more → the GPX with all of them (built together), else the first one. */
 function routeWith(data,baseId,kept){
  if(!kept?.length)return null;
  if(kept.length===1)return kept[0].route;
  const ids=kept.map(f=>f.route.id).sort((a,b)=>a-b).join(',');
  return (data?.routes||[]).find(r=>r.combined&&+r.base===+baseId&&(r.parts||[]).map(p=>p.route).sort((a,b)=>a-b).join(',')===ids)||kept[0].route;
 }
 /** Date and time of a shift row: rows after midnight belong to the next day. */
 function legTimes(day,dep,arr,shiftStart){
  const min=t=>{const m=/^(\d{1,2})[:.](\d{2})/.exec(String(t||''));return m?+m[1]*60+ +m[2]:null};
  const d=min(dep),a=min(arr),s=min(shiftStart);
  if(d===null)return null;
  const base=new Date(day.getFullYear(),day.getMonth(),day.getDate());
  const startMin=d+(s!==null&&d<s-60?1440:0);
  let endMin=a===null?startMin:a+(s!==null&&a<s-60?1440:0);
  if(endMin<startMin)endMin+=1440;
  return {start:new Date(+base+startMin*60000),end:new Date(+base+endMin*60000)};
 }
 /** 'in-corso' | 'programmata' | 'conclusa' | 'sostituita' | 'annullata'. */
 function state(comm,now=new Date()){
  if(!usable(comm))return comm?.status||'annullata';
  const w=windows(comm);
  if(w.some(x=>x.from<=now&&now<x.to))return 'in-corso';
  if(w.some(x=>x.from>now))return 'programmata';
  return 'conclusa';
 }
 /** Communications to show: in progress and planned first, then those replaced by one
     still in force or planned (so the driver sees what no longer applies). Expired ones are not shown. */
 function list(data,now=new Date()){
  const order={'in-corso':0,programmata:1,sostituita:2,annullata:2,conclusa:3};
  // "Aggiorna LineaPilot": written for the versions without status.js, which show it here.
  return (data?.communications||[]).filter(c=>!c.oldAppsOnly).map(c=>{
   const w=windows(c),st=state(c,now),last=w.length?Math.max(...w.map(x=>+x.to)):null;
   const next=w.find(x=>x.to>now)||null;
   return {communication:c,state:st,next,last:last?new Date(last):null};
  }).filter(x=>{
   // Expired: no longer listed, so it cannot look as if it were still in force.
   if(x.state==='conclusa')return false;
   if(x.state==='sostituita'||x.state==='annullata'){
    const by=communication(data,x.communication.replacedBy);
    const end=windows(by).map(w=>+w.to);
    return !end.length||now<Math.max(...end);
   }
   return true;
  }).sort((a,b)=>order[a.state]-order[b.state]||(+b.communication.number)-(+a.communication.number));
 }
 /** The newer of two deviazioni.json (bundled copy vs. the one published online). */
 function newer(a,b){
  const ok=d=>d&&d.version===1&&Array.isArray(d.communications)&&Array.isArray(d.routes);
  if(!ok(a))return ok(b)?b:null;
  if(!ok(b))return a;
  return String(b.updatedAt||'')>String(a.updatedAt||'')?b:a;
 }
 function fmt(date){
  const p=n=>String(n).padStart(2,'0');
  return p(date.getDate())+'/'+p(date.getMonth()+1)+' '+p(date.getHours())+':'+p(date.getMinutes());
 }
 function windowText(w){return w?fmt(w.from)+' → '+(w.open?'fino a nuovo avviso':fmt(w.to)):''}
 return {label,parse,windows,usable,communication,reachAt,forTrip,forNow,allForTrip,allForNow,routeWith,legTimes,state,list,newer,windowText,MARGIN_MIN};
});
