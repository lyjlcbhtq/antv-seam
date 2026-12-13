// Uses the official UMD build even in Node. No browser globals or map instance.
import assert from 'node:assert/strict';
import * as g from '../docs/geo.mjs';
import {compareCenters} from '../docs/scene.mjs';
import {summarizeNearby} from '../docs/nearby.mjs';

export function checkNearby(L7,events){
  const points=list=>L7.tableFromGeoJSON(g.collection(list.map(([xy,id])=>g.feature('Point',xy,{},id))));
  const inspect=(answer,i=0)=>{
    const {count,across}=answer.table.arrow.getChild('properties').get(i);
    return [count,across];
  };
  const query=(src,around,distance,excludeSameId=false)=>summarizeNearby(L7,{
    source:points(src),around:points(around),distance,excludeSameId});
  const first=[179.99,-18],second=[-179.99,-18];
  const edge=g.direct(first,50,267);
  const src=[[first,'same'],[first,'other'],[second,'over'],[edge,'boundary'],
             [g.direct(first,50.002,267),'outside']];
  const one=[[first,'same']];
  assert.deepEqual(inspect(query(src,one,50000,true)),[3,1]);
  assert.deepEqual(inspect(query(src,one,50000)),[4,1]);
  assert.deepEqual(inspect(query(src,one,0)),[2,0]);
  assert.deepEqual(inspect(query([],one,50000)),[0,0]);
  assert.equal(query(src,[],1).table.length,0);
  assert.deepEqual(inspect(query([[[180,0]]],[[[-180,0]]],0,true)),[1,0]);
  assert.equal(inspect(query([[[120,90]]],[[[-130,90]]],0))[0],1);
  assert.equal(inspect(query([[[180,0]]],[[[0,0]]],Math.PI*g.R*1000))[0],1);
  // A pair within 12 mm of the antipode used to round to exactly pi R.
  const far=[179.9999999,0], expected=g.R*Math.PI*(far[0]/180);
  assert.ok(Math.abs(g.km([0,0],far)-expected)<1e-8);
  assert.equal(inspect(query([[far]],[[[0,0]]],20015114.437036))[0],1);
  assert.equal(inspect(query([[far]],[[[0,0]]],20015114.426036))[0],0);
  for(const [a,b] of [[28,-37],[-61,78],[178,0],[15,89.99]]){
    const across=[g.wrap(a+180),-b+1e-7];
    assert.ok(Math.abs(g.km([a,b],across)-expected)<1e-8);
  }
  assert.deepEqual(inspect(query([[first,0],[first,1]],[[first,0]],1,true)),[1,0]);
  for(const radius of [-1,NaN,Infinity,1e10]){
    assert.throws(()=>query(src,one,radius),RangeError);
  }
  const segment=L7.tableFromGeoJSON(g.collection([g.feature('LineString',[first,second])]));
  assert.throws(()=>summarizeNearby(L7,{source:segment,around:points(one),distance:2}));
  assert.throws(()=>query([[[181,0]]],one,123),RangeError);

  // Test spherical cell boundaries with points on both hemispheres and the polar caps.
  const global=Array.from({length:211},(_,i)=>[[g.wrap(i*137.508),89.998*Math.sin(i*23.8)],i]);
  let globalPairs=0;
  for(const radius of [0,.0005,50,7000,19999]){
    const answer=query(global,global,radius*1000,true);
    for(let i=0;i<global.length;i++){
      const near=global.filter(([p,id])=>id!==i&&g.km(p,global[i][0])<=radius+1e-8);
      assert.deepEqual(inspect(answer,i),[near.length,near.filter(([p])=>g.crosses180(p,global[i][0])).length]);
      globalPairs+=global.length-1;
    }
  }
  // Full reference pass over all ordered pairs from the actual catalogue.
  const compare=(filters,stride)=>{
    const answer=compareCenters(events,filters,L7);
    const eligible=events.filter(e=>g.matches(e,filters));
    let checked=0,best=null,centers=0;
    for(let i=0;i<events.length;i+=stride){
      const event=events[i];
      let count=0,across=0;
      for(const other of eligible){
        if(event.id===other.id)continue;
        checked++;
        if(g.km(event.xy,other.xy)<=filters.radius+1e-8){
          count++;
          across+=Number(g.crosses180(event.xy,other.xy));
        }
      }
      assert.deepEqual(answer.counts.get(event.id),{count,across});
      if(!g.clippedByExtent(event.xy,filters.radius)){
        centers++;
        if(!best||across>best.across||across===best.across&&count>best.count){
          best={id:event.id,count,across};
        }
      }
    }
    return {checked,fullyCovered:centers,best,...answer.summary};
  };
  const all=compare({radius:300},1);
  assert.ok(all.comparisons<all.checked);
  compare({radius:800,year:2018,minMag:5.5,depth:'deep'},7);
  compare({radius:50,year:2020,minMag:6,depth:'middle'},19);
  compare({radius:300,minMag:9},3);
  return {globalPairs,...all};
}
