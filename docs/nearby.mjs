// Small pure adapter for the Point DataTable produced by L7 3.0.0-alpha.2.
// Distance is in metres. No map, worker, document or canvas is needed.
import { R, crosses180, km, wrap, collection, feature } from './geo.mjs';

const rad=Math.PI/180;
function readPoints(input) {
  if(!Number.isSafeInteger(input?.length)||input.length<0||input.arrow?.numRows!==input.length){
    throw new TypeError('Expected an L7 DataTable');
  }
  if(!input.length)return [];
  const geometry=input.arrow.getChild(input.geometryColumn);
  if(!geometry)throw new TypeError('Missing geometry column');
  return Array.from({length:input.length},(_,i)=>{
    const point=geometry.get(i);
    if(!point||point.length!==2)throw new TypeError('Expected Point geometry');
    const xy=Array.from(point);
    if(!xy.every(Number.isFinite)||Math.abs(xy[0])>180||Math.abs(xy[1])>90){
      throw new RangeError('Expected longitude and latitude in degrees');
    }
    const lon=wrap(xy[0])*rad,lat=xy[1]*rad,c=Math.cos(lat);
    return {id:input.featureIds?.[i],xy,x:c*Math.cos(lon),y:c*Math.sin(lon),z:Math.sin(lat)};
  });
}

// Count source points around each focus. Index in 3D unit-sphere coordinates
// so that neither the poles nor the antimeridian need special grid ranges.
export function summarizeNearby(L7,{source,around,distance,excludeSameId=false}){
  if(!Number.isFinite(distance)||distance<0||distance>Math.PI*R*1000){
    throw new RangeError('Distance must be in [0, pi R] metres');
  }
  const points=readPoints(source),centers=readPoints(around);
  const radius=distance/1000;
  const chord=2*Math.sin(radius/(2*R));
  const edge=Math.max(1e-7,chord+4e-12);
  const inner=Math.max(0,chord-4e-12)**2,outer=(chord+4e-12)**2;
  const grid=new Map();
  const key=(x,y,z)=>x+':'+y+':'+z;
  const cell=v=>Math.floor(v/edge);
  for(const p of points){
    const k=key(cell(p.x),cell(p.y),cell(p.z));
    if(!grid.has(k))grid.set(k,[]);
    grid.get(k).push(p);
  }
  const summary={source:points.length,centers:centers.length,pairs:0,crossingPairs:0,comparisons:0};
  const rows=centers.map(a=>{
    const cx=cell(a.x),cy=cell(a.y),cz=cell(a.z);
    let count=0,across=0;
    for(let i=cx-1;i<=cx+1;i++)for(let j=cy-1;j<=cy+1;j++)for(let k=cz-1;k<=cz+1;k++){
      const bucket=grid.get(key(i,j,k));
      if(!bucket)continue;
      for(const p of bucket){
        if(excludeSameId&&a.id!==undefined&&a.id===p.id)continue;
        summary.comparisons++;
        const d2=(p.x-a.x)**2+(p.y-a.y)**2+(p.z-a.z)**2;
        if(d2>outer)continue;
        // Re-evaluate the inclusive boundary using the same tolerance as analyze().
        if(d2>=inner&&km(a.xy,p.xy)>radius+1e-8)continue;
        count++;
        if(crosses180(a.xy,p.xy))across++;
      }
    }
    summary.pairs+=count;summary.crossingPairs+=across;
    return feature('Point',a.xy,{count,across},a.id);
  });
  return {table:L7.tableFromGeoJSON(collection(rows)),summary};
}
