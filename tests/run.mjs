import * as geo from '../docs/geo.mjs';
import { readFile } from 'node:fs/promises';
import { runChecks } from './checks.mjs';
import { checkNearby } from './nearby.mjs';
import { createRequire } from 'node:module';
import { readSource, fixedLayers, layersFor } from '../docs/scene.mjs';
const json = async name=>JSON.parse(await readFile(new URL('../docs/data/'+name+'.json',import.meta.url),'utf8'));
const source=await json('events');
const report=runChecks(geo,source);
const { rings }=await json('land');
if (!rings.length || rings.some(r=>r.length<4 || r[0].join()!==r.at(-1).join())) throw new Error('Coastline');
// Use the same locked UMD distribution that the browser loads. Check every
// GeoArrow geometry and empty-layer transition without requiring a display.
const L7=createRequire(import.meta.url)('../docs/vendor/l7.min.js');
const rows=readSource(source,L7);
if(L7.version!=='3.0.0-alpha.2' || rows.length!==source.events.length)throw new Error('L7 version/data');
const center=rows.find(e=>e.id==='us2000h9e2');
let frames=0,features=0;
for(const values of [{radius:300},{radius:300,year:2018},{radius:50,minMag:7},{radius:800}]){
  const r=geo.analyze(rows,{...values,center});
  for(const truncated of [false,true]){
    const layers=[...fixedLayers({rings}),...layersFor(r,truncated)];
    if(new Set(layers.map(l=>l.id)).size!==layers.length)throw new Error('duplicate layer');
    for(const layer of layers) {
      const table=L7.tableFromGeoJSON(layer.data);
      if(table.length!==layer.data.features.length)throw new Error(layer.id);
      if(layer.type==='point' && layer.data.features.some(f=>!(layer.radius(f)>0)))throw new Error('radius');
      features+=table.length;
    }
    frames++;
  }
}
const nearby=checkNearby(L7,rows);
console.log(JSON.stringify({...report,landRings:rings.length,L7:L7.version,frames,features,nearby},null,2));
