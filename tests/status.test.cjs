'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const S=require('../status.js');
const DAY=864e5,now=new Date(2027,0,10,12).getTime(),file=c=>({version:1,updatedAt:'2027-01-01T00:00:00Z',channels:{web:{state:'active'},'ios-preview':c}});
const see=(c,o={})=>S.evaluate(file(c),{channel:'ios-preview',builtAt:'2026-12-20T10:00:00Z',now,lastOk:now,...o});
test('app status: open, closing, closed, minimum version, 30 days offline',()=>{
 assert.equal(see({state:'active'}).kind,'ok');
 assert.deepEqual([see({state:'closed',message:'Ciao'}).kind,see({state:'closed',message:'Ciao'}).text],['block','Ciao']);
 assert.equal(S.evaluate(file({state:'closed'}),{channel:'web',now,lastOk:now}).kind,'ok','other channels are not touched');
 const closing=d=>see({state:'closing',closesOn:d});
 assert.equal(closing('2027-01-11').kind,'notice');assert.match(closing('2027-01-11').title,/11\/01\/2027/);assert.equal(closing('2027-01-10').kind,'block');
 const min=(from,builtAt)=>see({state:'active',minimum:{builtAfter:'2026-12-23T10:00:00Z',from}},{builtAt});
 assert.equal(min('2027-01-20','2026-12-20T10:00:00Z').kind,'notice');
 assert.deepEqual([min('2027-01-10','2026-12-20T10:00:00Z').kind,min('2027-01-10','2026-12-20T10:00:00Z').why],['block','update']);
 assert.equal(min('2027-01-10','2026-12-23T10:20:00Z').kind,'ok');
 assert.equal(min('2027-01-10',null).kind,'ok','unknown build: never blocked');
 assert.equal(see({state:'active'},{lastOk:now-26*DAY}).kind,'notice');
 assert.equal(see({state:'active'},{lastOk:now-31*DAY}).why,'offline');
 assert.equal(S.evaluate(null,{channel:'web',now,lastOk:now-5*DAY}).kind,'ok','no answer yet: nothing is blocked');
});
test('app status: published file valid and app open; damaged files refused',()=>{
 const s=JSON.parse(fs.readFileSync('app-status.json','utf8'));
 assert.ok(S.valid(s));assert.deepEqual(Object.keys(s.channels),['web','ios-preview','android-preview','ios-beta','android-beta']);
 for(const bad of [null,{},{...s,version:2},{...s,updatedAt:'x'},file({state:'boh'}),file({state:'closing'}),file({state:'active',minimum:{from:'2027-01-01'}})])assert.ok(!S.valid(bad));
});
test('app status: command of the manager',()=>{
 const py=`
import sys,json,datetime;sys.path.insert(0,'scripts');import app_status as a
v={c:{'tag':c+'-0123456789ab'} for c in a.CHANNELS};t=datetime.date(2027,1,1);k=dict(versions=v,today=t,time_of=lambda x:'2026-12-23T10:00:00Z')
new=lambda:json.load(open('app-status.json'))
out=[a.change(new(),'versione-minima','colleghi','2027-01-20','',**k),a.change(new(),'in-chiusura','tutte','2027-06-30','Ciao',**k),a.change(new(),'chiusa','iphone',None,'','CHIUDI',**k)]
out.append(a.change(json.loads(json.dumps(out[1])),'attiva','tutte',**k))
err=0
for args in (('chiusa','tutte'),('in-chiusura','tutte','2026-12-31'),('versione-minima','tutte','domani')):
  try:a.change(new(),*args,**k)
  except SystemExit:err+=1
print(json.dumps([out,err]))`;
 const [out,err]=JSON.parse(execFileSync('python3',['-c',py],{encoding:'utf8'}));
 assert.equal(err,3);out.forEach(s=>assert.ok(S.valid(s)));
 assert.equal(out[0].channels.web.minimum,undefined);assert.equal(out[0].channels['android-preview'].minimum.from,'2027-01-20');assert.equal(out[0].channels['ios-beta'].minimum,undefined);
 assert.equal(out[1].channels.web.closesOn,'2027-06-30');assert.equal(out[2].channels['ios-preview'].state,'closed');assert.equal(out[2].channels.web.state,'active');
 assert.deepEqual(out[3].channels.web,{state:'active',message:''});
});
