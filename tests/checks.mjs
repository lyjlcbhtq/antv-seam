// Pure JS. Compare the implementation with an independent 3D unit-vector oracle.
export function runChecks(g, catalogue) {
  let checks=0, vectors=0, maximum=0, cases=0;
  const ok=(v,reason)=>{if(!v)throw new Error(reason);checks++};
  const close=(a,b,t=1e-7)=>ok(Math.abs(a-b)<t, a+' != '+b);
  const rad=Math.PI/180;
  const unit=([x,y])=>[Math.cos(y*rad)*Math.cos(x*rad),Math.cos(y*rad)*Math.sin(x*rad),Math.sin(y*rad)];
  const reference=(a,b)=>{
    const [x,y,z]=unit(a),[u,v,w]=unit(b);
    return 6371.0088*Math.atan2(Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u),x*u+y*v+z*w);
  };
  const events=g.unpack(catalogue);
  ok(events.length===1722,'catalogue revision');
  const initial=events.find(e=>e.id==='us2000h9e2');
  const focus=events.find(e=>e.id==='us1000gcii');
  close(g.km(initial.xy,focus.xy),266.65049026566);
  close(g.km([-180,0],[180,0]),0);
  ok(!g.crosses180([180,-20],[-180,-20]),'same meridian');
  for (const [lon,expect] of [[179,true],[-179,false]]) {
    ok(g.crosses180([180,-20],[lon,-20])===expect,'+180 assignment');
    ok(g.crosses180([-180,-20],[lon,-20])===expect,'−180 assignment');
  }
  const onLine=[-180,180].map(x=>g.analyze(events,{center:{xy:[x,-20]},radius:300}));
  ok(onLine[0].across===onLine[1].across&&onLine[0].same===onLine[1].same,'equivalent center');
  ok(onLine[0].hits.map(h=>h.event.id).join()===onLine[1].hits.map(h=>h.event.id).join(),'matching events');
  close(g.km([-90,0],[90,0]),Math.PI*g.R);
  const standard={center:initial,radius:300,year:0,minMag:5,depth:'all'};
  const report=g.analyze(events,standard);
  ok(!report.clipped && report.hits.length===128 && report.across===103 && report.same===25,'reference total');
  ok(report.matched===1721 && report.hits.every(h=>h.event.id!==initial.id),'anchor exclusion');
  ok(report.timeline.reduce((acc,t)=>acc+t.n,0)===128,'timeline total');
  ok(g.analyze(events,{...standard,year:2018}).across===46,'2018 across');
  ok(g.analyze(events,{...standard,minMag:9}).hits.length===0,'empty state');
  ok(g.analyze(events,{...standard,center:{xy:[170,-27]}}).clipped,'catalogue clipping');
  const years=Array.from({length:10},(_,i)=>i+2016);
  for(const year of years) {
    const r=g.analyze(events,{...standard,year});
    ok(r.timeline[year-2016].n===r.hits.length,'year slice');
  }
  const layer=g.toGeoJSON(standard,report,catalogue);
  ok(layer.features.length===130 && layer.features[0].geometry.type==='MultiPolygon','split export');
  ok(layer.features[2].id==='us2000hgln','stable ordering');
  ok(layer.attribution.license===catalogue.license,'data attribution');
  // Two synthetic boundary observations are test fixtures only.
  const center={xy:[-180,-20]};
  const pair=[50,50.001].map((d,i)=>({...focus,id:'test'+i,xy:g.direct(center.xy,d,270)}));
  const edge=g.analyze(pair,{center,radius:50});
  ok(edge.hits.length===1 && edge.hits[0].event.id==='test0','closed boundary');
  for(const bad of [-1,NaN,0,Infinity,2000]){
    let rejected=false;
    try{g.analyze(events,{...standard,radius:bad})}catch{rejected=true}
    ok(rejected,'invalid radius');
  }
  for(let step=0;step<55;step++) {
    const anchor=events[(step*43)%events.length];
    const radius=50+step*13;
    const minMag=5+(step%4)*0.5;
    const depth=['all','deep','middle','shallow'][step%4];
    const q={center:anchor,radius,minMag,year:step%3===1 ? 2016+step%10 : 0,depth};
    const near=g.analyze(events,q);
    const ref=[];
    for(const e of events) {
      const [x,y]=g.worldPoint(g.screenPoint(e.xy));
      close(x,e.xy[0]); close(y,e.xy[1]);
      const d=reference(anchor.xy,e.xy);
      const error=Math.abs(d-g.km(anchor.xy,e.xy));
      maximum=Math.max(maximum,error);vectors++;
      if(e.id===anchor.id || e.mag<q.minMag || (q.year && q.year!==e.year))continue;
      if(depth==='deep' && e.depth<300)continue;
      if(depth==='middle' && (e.depth>=300 || e.depth<70))continue;
      if(depth==='shallow' && e.depth>=70)continue;
      if(d <= radius)ref.push(e.id);
    }
    ok(near.hits.map(h=>h.event.id).sort().join()===ref.sort().join(),'membership '+step);
    ok(near.hits.filter(h=>h.event.xy[0]*anchor.xy[0]<0).length===near.across,'date line '+step);
    cases++;
  }
  ok(maximum<1e-7,'distance regression');
  for(const a of [[179,-20],[-179,-21],[180,-20],[-180,-18],[171,-24],[-170,-15]]) {
    for(const r of [50,300,800]) {
      const ring=g.circle(a,r);
      for(const p of ring)close(reference(a,p),r);
      const area=g.splitCircle(ring);
      const parts=area.type==='MultiPolygon'?area.coordinates:[area.coordinates];
      for(const [points] of parts) {
        ok(points[0].join()===points.at(-1).join(),'closed ring');
        let twiceArea=0;
        for(let i=1;i<points.length;i++){
          const [x,y]=points[i-1],[u,v]=points[i];
          ok(Math.abs(u)<=180 && Math.abs(u-x)<2 && Math.abs(v)<=90,'spanning edge');
          twiceArea+=x*v-y*u;
        }
        ok(twiceArea>0,'winding');
      }
    }
  }
  const cam=g.view(1117,753,{center:[0.2,-20],zoom:4.875});
  for(const e of events){
    const xy=g.screenPoint(e.xy);
    const back=cam.unproject(cam.project(xy));
    close(back[0],xy[0]);close(back[1],xy[1]);
  }
  return {status:'pass',checks,cases,vectors,maxDistanceErrorKm:maximum,reference:
    {center:initial.id,radius:300,total:report.hits.length,across:report.across,same:report.same}};
}
