#!/usr/bin/env node
/* tests/fixtures/tracker-cases.json: GPS samples and the metres along the GPX that the
   tracker must give, identical on web (gpx-tracker.js), iOS (GPXTracker.swift) and Android
   (GPXTracker.java). Deterministic: same file every run. Real GPX are taken from the catalog. */
const fs=require('fs'),path=require('path');
const GPXTracker=require('../gpx-tracker.js');
const ROOT=path.join(__dirname,'..');
const catalog=JSON.parse(fs.readFileSync(path.join(ROOT,'official-routes.json'),'utf8'));
const routes=Array.isArray(catalog)?catalog:catalog.routes;
let seed=704;const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648};
const round=x=>Math.round(x*1e7)/1e7;
function offset(p,north,east){return [p[0]+north/111320,p[1]+east/(111320*Math.cos(p[0]*Math.PI/180))]}
function drive(points,{from=0,to=Infinity,step=25,noise=6,speed=11,accuracy=8,extra=()=>null}){
 const t=new GPXTracker(points),samples=[];let time=0;
 for(let a=from;a<=Math.min(to,t.total());a+=step){
  time+=step/speed;
  const e=extra(a,time);
  if(e){samples.push(e);continue}
  const p=offset(t.coordinate(a),(rnd()-.5)*2*noise,(rnd()-.5)*2*noise);
  samples.push({p:[round(p[0]),round(p[1])],speed,time:Math.round(time*100)/100,accuracy});
 }
 return samples;
}
function expected(points,samples){
 const t=new GPXTracker(points);
 return samples.map(s=>{const h=t.update(s.p,s.speed,s.time,s.accuracy);return h?Math.round(h.along*100)/100:null});
}
const cases=[];
function add(name,points,samples){points=points.map(p=>[round(p[0]),round(p[1])]);cases.push({name,points,samples,along:expected(points,samples)})}

// 1. Real GPX: Padova - Vicenza through the centre, small noise.
const r645=routes.find(r=>r.id===645);
add('645 Padova - Vicenza, primi 6 km',r645.points.slice(0,400),drive(r645.points.slice(0,400),{to:6000}));
// 2. Same, with a GPS jump 300 m off the route and back (samples refused, then accepted).
add('645 con salto GPS fuori percorso',r645.points.slice(0,400),drive(r645.points.slice(0,400),{to:3000,extra:(a)=>a>=1500&&a<1600?
 {p:(q=>[round(q[0]),round(q[1])])(offset(new GPXTracker(r645.points.slice(0,400)).coordinate(a),300,0)),speed:11,time:a/11+.01,accuracy:8}:null}));
// 3. Poor accuracy: samples with ±80 m are ignored.
add('645 GPS impreciso',r645.points.slice(0,200),drive(r645.points.slice(0,200),{to:2000,accuracy:80}).concat(drive(r645.points.slice(0,200),{from:2025,to:2500}).map(s=>({...s,time:s.time+1000}))));
// 4. A GPX that crosses itself (laps): never jumps to the later lap on one sample.
const lap=[[45,11],[45,11.01],[45.01,11.01],[45.01,11],[45,11],[45,10.99]];
add('incrocio con giro successivo',lap,drive(lap,{to:5200,noise:3,step:40}));
// 5. Urban loop (circolare) from the catalog, if present: start and end at the same place.
const loop=routes.find(r=>r.category==='Urbano'&&r.points.length>50&&GPXTracker.metres(r.points[0],r.points.at(-1))<60);
if(loop)add('circolare '+loop.name,loop.points,drive(loop.points,{step:30,noise:5}));
// 6. Stop and go: same place for several samples, then faster than expected.
add('fermo e ripartenza',r645.points.slice(0,120),drive(r645.points.slice(0,120),{to:900,step:5,speed:1}).concat(drive(r645.points.slice(0,120),{from:905,to:2000,step:60,speed:16}).map(s=>({...s,time:s.time+900}))));
fs.writeFileSync(path.join(ROOT,'tests/fixtures/tracker-cases.json'),JSON.stringify({note:'Generato da scripts/make_tracker_cases.cjs con gpx-tracker.js: lo stesso risultato è richiesto a GPXTracker.swift e GPXTracker.java.',cases})+'\n');
console.log(cases.map(c=>c.name+': '+c.samples.length+' campioni, '+c.along.filter(x=>x===null).length+' scartati').join('\n'));
