// The web app on the shared GPS cases also used by iOS and Android (tests/fixtures/tracker-cases.json):
// a circular GPX or one that crosses its start must start at the start, not at the end.
const test=require('node:test'),assert=require('node:assert');
const fs=require('fs'),vm=require('vm'),path=require('path');const root=path.join(__dirname,'..');const js=fs.readFileSync(root+'/app.js','utf8');
function src(name){const m=new RegExp('\\nfunction '+name+'\\(').exec(js);let i=js.indexOf('{',m.index),depth=0;for(;i<js.length;i++){if(js[i]=='{')depth++;else if(js[i]=='}'){depth--;if(!depth)break}}return js.slice(m.index,i+1)}
const names=['project','nearestOnShape','stableRouteMatch'];
let code='var rad=Math.PI/180,lastAlong=0,lastMatchedAt=0,hasMatchedFix=false,recoveryCandidate=null,backwardCandidate=null;var __t=0;Date.now=()=>__t;\n';
for(const n of names)code+=src(n)+'\n';
const ctx={Math,console};vm.createContext(ctx);vm.runInContext(code,ctx);
const d=JSON.parse(fs.readFileSync(root+'/tests/fixtures/tracker-cases.json'));
for(const c of d.cases)test('web: '+c.name,()=>{
 vm.runInContext('lastAlong=0;hasMatchedFix=false;recoveryCandidate=null;backwardCandidate=null;',ctx);
 const pts=c.points.map(p=>({lat:p[0],lng:p[1]}));const dists=[0];for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i],x=(b.lng-a.lng)*Math.cos((a.lat+b.lat)/2*Math.PI/180)*111320,y=(b.lat-a.lat)*110540;dists.push(dists[i-1]+Math.hypot(x,y))}
 ctx.pts=pts;ctx.dists=dists;let bad=0,first=null,last=null;
 c.samples.forEach((s,i)=>{ctx.__t=s.time*1000;ctx.p={lat:s.p[0],lng:s.p[1]};const r=vm.runInContext('stableRouteMatch(p,pts,dists,'+s.speed+',false)',ctx);
  let along=r.along;if(!r.offRoute&&!r.recovering&&!r.waiting){if(along<ctx.lastAlong-30&&!r.backwards)along=ctx.lastAlong;ctx.lastAlong=r.backwards?along:Math.max(ctx.lastAlong,along-30);vm.runInContext('lastAlong='+ctx.lastAlong,ctx)}
  const want=c.along[i];if(want!=null&&!r.offRoute&&!r.recovering&&!r.waiting&&Math.abs(along-want)>150)bad++;if(i==0)first=Math.round(r.along);last=Math.round(ctx.lastAlong)});
 assert.equal(bad,0,'posizioni lontane più di 150 m');
 if(c.along[0]!=null)assert.ok(Math.abs(first-c.along[0])<50,'primo punto '+first);
});
