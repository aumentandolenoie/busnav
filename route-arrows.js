/* Direction arrows only where a GPX runs twice over the same road and then splits:
 * there the line alone does not say which way to go. Does not modify the GPX.
 * Each arrow: [lat, lng, bearing (degrees from north), metres along, metres of its fork, kind]
 * kind 0 = preview (only on the branches used once, so every arrow points the right way)
 * kind 1 = driving (around the next fork only, in the direction of the current passage). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RouteArrows=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const rad=Math.PI/180;
 const NEAR=12,GAP=150,MIN_RUN=30,BEFORE=50,AFTER=80,SPACING=22,STEP=3;
 function metres(a,b){const dlat=(b[0]-a[0])*rad,dlng=(b[1]-a[1])*rad,s=Math.sin(dlat/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin(dlng/2)**2;return 12742000*Math.atan2(Math.sqrt(s),Math.sqrt(1-s))}
 function bearing(a,b){const la1=a[0]*rad,la2=b[0]*rad,dl=(b[1]-a[1])*rad;return (Math.atan2(Math.sin(dl)*Math.cos(la2),Math.cos(la1)*Math.sin(la2)-Math.sin(la1)*Math.cos(la2)*Math.cos(dl))/rad+360)%360}
 const pair=p=>Array.isArray(p)?[+p[0],+p[1]]:[+p.lat,+p.lng];
 // Regular samples along the GPX, with their distance from the start (same metric as the app).
 function samples(pts,dists){
  const out=[];
  for(let i=1;i<pts.length;i++){
   const a=pts[i-1],b=pts[i],d0=dists[i-1],L=dists[i]-d0,n=Math.max(1,Math.ceil(L/STEP));
   for(let k=i===1?0:1;k<=n;k++){const t=k/n;out.push({p:[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],at:d0+L*t})}
  }
  return out;
 }
 function pointAt(S,at){
  let lo=0,hi=S.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(S[m].at<at)lo=m;else hi=m}
  const a=S[lo],b=S[hi],t=b.at>a.at?Math.max(0,Math.min(1,(at-a.at)/(b.at-a.at))):0;
  return [a.p[0]+(b.p[0]-a.p[0])*t,a.p[1]+(b.p[1]-a.p[1])*t];
 }
 /** Forks of a GPX: {at, kind:'merge'|'diverge'} in metres along. */
 function forks(points,dists){
  const pts=(points||[]).map(pair).filter(p=>Number.isFinite(p[0])&&Number.isFinite(p[1]));
  if(pts.length<2)return {forks:[],samples:[],shared:[]};
  if(!Array.isArray(dists)||dists.length!==pts.length){dists=[0];for(let i=1;i<pts.length;i++)dists.push(dists[i-1]+metres(pts[i-1],pts[i]))}
  const S=samples(pts,dists),total=S[S.length-1].at;
  const k=Math.cos(pts[0][0]*rad),xy=S.map(s=>[(s.p[1]-pts[0][1])*111320*k,(s.p[0]-pts[0][0])*110540]);
  const grid=new Map(),key=(x,y)=>x+','+y;
  xy.forEach((p,i)=>{const g=key(Math.floor(p[0]/NEAR),Math.floor(p[1]/NEAR));let c=grid.get(g);if(!c)grid.set(g,c=[]);c.push(i)});
  // partner: the same road at another time of the trip (more than GAP metres apart along).
  // doubled: also near a U-turn, where the two passages are close along the route too.
  const partner=new Array(S.length).fill(-1),doubled=new Array(S.length).fill(false);
  for(let i=0;i<S.length;i++){
   const gx=Math.floor(xy[i][0]/NEAR),gy=Math.floor(xy[i][1]/NEAR);let best=NEAR,bj=-1;
   for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
    for(const j of grid.get(key(gx+dx,gy+dy))||[]){
     const gap=Math.abs(S[j].at-S[i].at);if(gap<=3*NEAR)continue;
     const d=Math.hypot(xy[j][0]-xy[i][0],xy[j][1]-xy[i][1]);
     if(d<NEAR*.8)doubled[i]=true;
     if(gap>GAP&&d<best){best=d;bj=j}
    }
   }
   partner[i]=bj;
  }
  const endpoint=j=>S[j].at<20||total-S[j].at<20,out=[];
  for(let i=0;i<S.length;){
   if(partner[i]<0){i++;continue}
   let j=i;while(j+1<S.length&&partner[j+1]>=0)j++;
   if(S[j].at-S[i].at>=MIN_RUN){
    // Joins a road it also uses at another time / leaves it: a fork, unless the other
    // passage simply starts or ends there (nothing to choose).
    if(i>0&&!endpoint(partner[i]))out.push({at:S[i].at,kind:'merge'});
    if(j<S.length-1&&!endpoint(partner[j]))out.push({at:S[j].at,kind:'diverge'});
   }
   i=j+1;
  }
  // A U-turn (dead end, piazza) leaves the road and comes straight back: no choice there.
  const forks=out.filter((f,n)=>{
   if(f.kind==='diverge'){const m=out[n+1];return !(m&&m.kind==='merge'&&m.at-f.at<GAP+60)}
   const d=out[n-1];return !(d&&d.kind==='diverge'&&f.at-d.at<GAP+60);
  });
  return {forks,samples:S,shared:doubled};
 }
 function arrows(points,dists){
  const {forks:F,samples:S,shared}=forks(points,dists);if(!F.length)return [];
  const total=S[S.length-1].at,out=[];
  const sharedAt=at=>{let lo=0,hi=S.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(S[m].at<at)lo=m;else hi=m}return shared[lo]&&shared[hi]};
  const put=(from,to,fork,kind)=>{
   for(let at=from+SPACING/2;at<=to;at+=SPACING){
    if(at<1||at>total-1)continue;
    if(kind===0&&sharedAt(at))continue; // preview: never on a road used in both senses
    const p=pointAt(S,at),q=pointAt(S,Math.min(total,at+6)),b=pointAt(S,Math.max(0,at-6));
    out.push([+p[0].toFixed(6),+p[1].toFixed(6),Math.round(bearing(b,q))%360,Math.round(at),Math.round(fork),kind]);
   }
  };
  for(const f of F){
   if(f.kind==='diverge'){put(f.at,f.at+AFTER,f.at,0);put(f.at-BEFORE,f.at+AFTER,f.at,1)}
   else{put(f.at-AFTER,f.at,f.at,0);put(f.at-AFTER,f.at+BEFORE,f.at,1)}
  }
  return out;
 }
 /** Arrows to draw now: preview ones (along null) or those of the forks just ahead while driving. */
 function visible(list,along){
  if(!Array.isArray(list))return [];
  if(along==null||!Number.isFinite(along))return list.filter(a=>a[5]===0);
  return list.filter(a=>a[5]===1&&a[3]>along+8&&along>a[4]-250&&along<a[4]+AFTER);
 }
 return {forks,arrows,visible,AFTER};
});
