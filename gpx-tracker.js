/* LineaPilot · GPX tracker (Beta v2, motore di guida unico).

   The same progression along the official GPX as the native apps: ios/Sources/GPXTracker.swift
   and android/.../GPXTracker.java. Same metre model (haversine for the GPX, local metres for
   the projection), same acceptance of a GPS sample (accuracy, distance from the GPX), same
   window ahead of the last position, same rule against jumping to a later lap of a crossing
   GPX (two samples in agreement are needed). tests/fixtures/tracker-cases.json is replayed by
   the web, iOS and Android tests: the three must give the same metres along the GPX. */
(function(root){
 'use strict';
 function metres(a,b){
  const r=Math.PI/180,h=Math.sin((b[0]-a[0])*r/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin((b[1]-a[1])*r/2)**2;
  return 6371000*2*Math.atan2(Math.sqrt(Math.min(1,h)),Math.sqrt(Math.max(0,1-h)));
 }
 class GPXTracker{
  constructor(points){
   if(!Array.isArray(points)||points.length<2||points.length>20000)throw Error('GPX non valido');
   this.points=points.map(p=>{
    if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>90||Math.abs(p[1])>180)throw Error('Coordinate GPX non valide');
    return [p[0],p[1]];
   });
   this.distances=[0];
   for(let i=1;i<this.points.length;i++)this.distances.push(this.distances[i-1]+metres(this.points[i-1],this.points[i]));
   if(this.total()<1)throw Error('GPX senza lunghezza');
   this.along=null;this.lastTime=null;this.recovery=null;this.stuck=null;
  }
  total(){return this.distances[this.distances.length-1]}
  /** Nearest point of the GPX (optionally only between start and end metres). */
  project(p,start=0,end=this.total()){
   let best=Infinity,at=0;
   const scale=111320,lon=scale*Math.cos(p[0]*Math.PI/180),P=this.points,D=this.distances;
   for(let i=0;i<P.length-1;i++){
    if(D[i+1]<start||D[i]>end)continue;
    const dx=(P[i+1][1]-P[i][1])*lon,dy=(P[i+1][0]-P[i][0])*scale,px=(p[1]-P[i][1])*lon,py=(p[0]-P[i][0])*scale,sq=dx*dx+dy*dy;
    const t=sq>0?Math.max(0,Math.min(1,(px*dx+py*dy)/sq)):0,a=D[i]+t*(D[i+1]-D[i]);
    if(a<start||a>end)continue;
    const d=Math.hypot(px-t*dx,py-t*dy);
    if(d<best){best=d;at=a}
   }
   return {along:at,distance:best};
  }
  /** One GPS sample: {along, distance} when accepted, null when not (yet) reliable. */
  update(p,speed,time,accuracy){
   if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||!(accuracy>=0)||accuracy>65||!Number.isFinite(time)||(this.lastTime!==null&&time<=this.lastTime))return null;
   const elapsed=Math.min(30,Math.max(.5,time-(this.lastTime===null?time-1:this.lastTime)));this.lastTime=time;
   const global=this.project(p);
   if(global.distance>Math.max(45,Math.min(85,accuracy*1.5))){this.recovery=null;this.stuck=null;return null}
   const limit=Math.max(45,Math.min(85,accuracy*1.5));
   if(this.along===null){
    // First fix: a GPX that starts where it ends (circolari) or crosses its start would
    // otherwise be matched to the end and stay stuck there. Near the start, the start wins.
    const start=this.project(p,0,Math.min(this.total(),1000));
    const first=start.distance<=Math.min(limit,global.distance+20)?start:global;
    this.along=first.along;this.stuck=null;return first;
   }
   const jump=Math.max(65,Math.min(450,Math.max(5,speed)*elapsed*1.8+40));
   const local=this.project(p,Math.max(0,this.along-30),Math.min(this.total(),this.along+jump));
   const tolerance=Math.max(20,Math.min(45,accuracy));
   if(local.distance<=Math.min(65,global.distance+tolerance)){
    this.recovery=null;this.stuck=null;this.along=Math.max(this.along,local.along);
    return {along:this.along,distance:local.distance};
   }
   // A route crossing must not jump to a much later lap on one GPS sample.
   if(global.along>=this.along-30){
    const c=this.recovery;
    if(c&&time-c.time<15&&Math.abs(global.along-c.along)<=Math.max(80,Math.max(5,speed)*elapsed*2+30)){
     this.along=Math.max(this.along,global.along);this.recovery=null;
     return {along:this.along,distance:global.distance};
    }
    this.recovery={along:global.along,time};
   }else{
    // On the GPX but behind the position held for 20 s and 3 samples: the held position was
    // wrong (a later lap); the bus never drives backwards, so go back to where it really is.
    if(!this.stuck)this.stuck={time,count:0};
    this.stuck.count++;
    if(this.stuck.count>=3&&time-this.stuck.time>=20){
     this.along=global.along;this.stuck=null;this.recovery=null;
     return {along:this.along,distance:global.distance};
    }
   }
   return null;
  }
  coordinate(value){
   const D=this.distances,P=this.points,at=Math.min(this.total(),Math.max(0,value));
   let i=1;while(i<D.length-1&&D[i]<at)i++;
   const t=(at-D[i-1])/Math.max(.001,D[i]-D[i-1]);
   return [P[i-1][0]+t*(P[i][0]-P[i-1][0]),P[i-1][1]+t*(P[i][1]-P[i-1][1])];
  }
 }
 GPXTracker.metres=metres;
 if(typeof module!=='undefined'&&module.exports)module.exports=GPXTracker;
 root.GPXTracker=GPXTracker;
})(typeof globalThis!=='undefined'?globalThis:this);
