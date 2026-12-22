// Motore di guida unico: gpx-tracker.js gives the metres along the GPX that the native
// trackers (GPXTracker.swift, GPXTracker.java) must give too: tests/fixtures/tracker-cases.json
// is replayed by all three (here, tests/main.swift, GPXTrackerTest.java).
const test=require('node:test'),assert=require('node:assert/strict');
const GPXTracker=require('../gpx-tracker.js');
const {cases}=require('./fixtures/tracker-cases.json');

test('shared tracker cases replay exactly',()=>{
 assert.ok(cases.length>=6);
 let n=0;
 for(const c of cases){
  const t=new GPXTracker(c.points);
  c.samples.forEach((s,i)=>{
   const h=t.update(s.p,s.speed,s.time,s.accuracy),want=c.along[i];n++;
   if(want===null)assert.equal(h,null,c.name+' #'+i);
   else{assert.ok(h,c.name+' #'+i+' refused');assert.ok(Math.abs(h.along-want)<=0.02,c.name+' #'+i+': '+h.along+' vs '+want)}
  });
 }
 assert.ok(n>900);
});

test('a circular GPX starts at its start, not at its end',()=>{
 const loop=cases.find(c=>c.name.startsWith('circolare'));
 assert.ok(loop);
 assert.ok(loop.along[0]<50,'first fix '+loop.along[0]);
 assert.equal(loop.along.filter(x=>x===null).length,0);
});

test('a wrong position on a later lap is corrected after 20 s on the GPX',()=>{
 const lap=[[45,11],[45,11.01],[45.01,11.01],[45.01,11],[45,11],[45,10.99]];
 const t=new GPXTracker(lap);
 // first fix far from the start (bus already on the second lap's crossing)
 t.update([45,11.0001],8,0,5);
 t.along=t.total()-500;                       // held position wrongly on the later lap
 let h=null;
 for(let s=1;s<=6&&!h;s++)h=t.update([45,11+0.0008*s],8,s*5,5);
 assert.ok(h&&h.along<500,'corrected '+(h&&h.along));
});

test('poor GPS and far samples are refused like on the phones',()=>{
 const t=new GPXTracker([[45,11],[45,11.01]]);
 assert.equal(t.update([45,11.001],10,1,80),null);          // accuracy over 65 m
 assert.equal(t.update([45.002,11.001],10,2,5),null);       // 220 m off the GPX
 assert.ok(t.update([45,11.001],10,3,5));
});
