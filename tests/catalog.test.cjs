'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const Catalog=require('../catalog.js'),Turni=require('../turni.js');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
test('compact catalog: every point of every official GPX is unchanged',()=>{
 const raw=fs.readFileSync('official-routes.json'),extra=fs.readFileSync('academy-supplemental-routes.json');
 const index=read('catalog-index.json'),geometry=read('catalog-geometry.json');
 const source=crypto.createHash('sha256').update(raw).update('\0').update(extra).digest('hex');
 assert.equal(index.source,source);assert.equal(geometry.source,source);
 const routes=[...JSON.parse(raw),...JSON.parse(extra)],evidence=read('academy-evidence.json').routes;
 assert.equal(index.routes.length,routes.length);
 routes.forEach((r,i)=>{
  const row=index.routes[i];
  for(const k of ['id','category','line','variant','name','filename'])assert.equal(row[k],r[k]);
  assert.deepEqual(Catalog.decode(geometry.lines[r.id]),r.points,String(r.id));
  for(const k of ['serviceStatus','detourOf','marketPlace'])if(evidence[r.id][k])assert.deepEqual(row._evidence[k],evidence[r.id][k]);
 });
});
test('catalog: a pair of files from two updates is replaced by the pair of the app',async()=>{
 const index=read('catalog-index.json'),geometry=read('catalog-geometry.json'),asked=[];
 const store={get:async p=>p==='catalog-index.json'?index:{...geometry,source:'altro'},getOwn:async p=>{asked.push(p);return p==='catalog-index.json'?index:geometry}};
 let routes;await Catalog.load(store,(i,r)=>{routes=r});
 assert.equal(asked.length,2);assert.equal(routes[0].points.length,routes[0].n);
});
test('shift clock goes on after midnight',()=>{
 assert.deepEqual(Turni.inOrder({events:[{what:'Pre turno',time:'18:20'}],legs:[{dep:'00:15'},{dep:'18:20'},{dep:'23:30'}]}).map(l=>l.dep),['18:20','23:30','00:15']);
 const shift={legs:[{dep:'17:50',arr:'18:40'},{dep:'23:50',arr:'00:35'}],events:[{what:'Post turno',time:'00:45'}]};
 assert.equal(Turni.clock(shift,'23:50'),1430);assert.equal(Turni.clock(shift,'00:35'),1475);
 assert.equal(Turni.endClock(shift),1485);
 assert.equal(Turni.clock({legs:[{dep:'05:10'}]},'04:55'),295);
 // every shift in the app: its times never go backwards
 for(const [day,d] of Object.entries(read('turni.json').days))for(const code of Object.keys(d.shifts)){
  const s=Turni.find({days:{[day]:d}},day,code);
  let last=0;for(const l of s.legs){const a=Turni.clock(s,l.dep),b=Turni.clock(s,l.arr);assert.ok(a>=last-1&&b>=a,day+' '+code+' '+l.dep);last=b}
 }
});
