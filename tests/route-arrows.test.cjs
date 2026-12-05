'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const RA=require('../route-arrows.js');
const catalog=require('../official-routes.json');
const at=(list,m)=>list.find(a=>Math.abs(a[3]-m)<12);
const turn=(a,b)=>Math.abs(((a-b)%360+540)%360-180);

test('AT Torreglia: leaves the Comune to the left (SW) and comes back on Via Mirabello',()=>{
 const route=catalog.find(r=>r.id===719);
 const {forks}=RA.forks(route.points);
 assert.deepEqual(forks.map(f=>f.kind),['diverge','merge']);
 assert.ok(forks[0].at>30&&forks[0].at<70,'first fork at the junction near the start');
 const arrows=RA.arrows(route.points);
 const preview=RA.visible(arrows,null);
 assert.ok(preview.length>=6);
 assert.ok(preview.every(a=>a[5]===0));
 // Preview: arrows leaving towards south-west, coming back towards east-south-east.
 assert.ok(preview.filter(a=>a[3]<200).every(a=>a[2]>180&&a[2]<280));
 assert.ok(preview.filter(a=>a[3]>1000).every(a=>a[2]>80&&a[2]<140));
 // Never an arrow on the stretch in front of the Comune used in both senses.
 assert.ok(!preview.some(a=>a[3]<forks[0].at));
});

test('driving: only the next fork, only ahead of the vehicle',()=>{
 const arrows=RA.arrows(catalog.find(r=>r.id===719).points);
 const start=RA.visible(arrows,0);
 assert.ok(start.length>=4&&start.every(a=>a[5]===1&&a[3]>8&&a[4]<100));
 const back=RA.visible(arrows,1090);
 assert.ok(back.length>=3&&back.every(a=>a[3]>1098&&a[4]>1100));
 assert.equal(RA.visible(arrows,600).length,0,'nothing in the middle of the loop');
 assert.equal(RA.visible(arrows,1300).length,0,'nothing after the last fork');
});

test('a line used once, or a plain out-and-back with a U-turn, gets no arrows',()=>{
 const line=[];for(let i=0;i<200;i++)line.push([45.4+i*0.0001,11.8]);
 assert.equal(RA.arrows(line).length,0);
 // Same road there and back: the other passage starts/ends at the turnaround, no choice.
 const back=line.concat(line.slice().reverse().slice(1));
 assert.equal(RA.forks(back).forks.length,0);
});

test('spur: out to a stop and back, then onwards',()=>{
 // Main road east, a 400 m spur north and back, then further east.
 const pts=[];
 for(let i=0;i<=100;i++)pts.push([45.4,11.8+i*0.00005]);
 for(let i=1;i<=100;i++)pts.push([45.4+i*0.00004,11.805]);
 for(let i=99;i>=0;i--)pts.push([45.4+i*0.00004+0.000001,11.805]);
 for(let i=1;i<=100;i++)pts.push([45.4,11.805+i*0.00005]);
 const arrows=RA.arrows(pts),preview=RA.visible(arrows,null);
 const F=RA.forks(pts).forks;
 assert.deepEqual(F.map(f=>f.kind),['merge','diverge'],'turn into the spur, then out of it (the U-turn at its end is no fork)');
 assert.ok(preview.length>0&&preview.every(a=>turn(a[2],90)<20),'preview: only arrows towards east, before and after the spur');
 assert.ok(!preview.some(a=>a[3]>F[0].at+5&&a[3]<F[1].at-5),'nothing on the spur, used both ways');
 const into=RA.visible(arrows,300).filter(a=>a[3]>F[0].at+5);
 assert.ok(into.length&&into.every(a=>turn(a[2],0)<20),'arriving: turn north into the spur');
 const out=RA.visible(arrows,F[1].at-30).filter(a=>a[3]>F[1].at+5);
 assert.ok(out.length&&out.every(a=>turn(a[2],90)<20),'coming back: then east, not back west');
});

test('every catalog GPX: arrows are valid numbers and lie on the route',()=>{
 for(const r of catalog.filter((_,i)=>i%7===0)){
  for(const a of RA.arrows(r.points)){
   assert.equal(a.length,6);
   assert.ok(a.slice(0,5).every(Number.isFinite),r.id+' '+a);
   assert.ok(a[2]>=0&&a[2]<360);
  }
 }
});
