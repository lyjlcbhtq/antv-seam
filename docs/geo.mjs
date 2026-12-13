// All distances use the original longitude. The renderer has its own coordinate frame.
export const R = 6371.0088;
export const BOUNDS = Object.freeze({west:170, east:190, south:-27, north:-13});
const rad = Math.PI / 180;
const EPS = 1e-8;   // km. Equality at the requested boundary counts.

export function wrap(x) {
  if (x >= -180 && x < 180) return x;
  return ((x + 180) % 360 + 360) % 360 - 180;
}

// Put 180 degrees in the middle of the canvas. This is a rotation around
// Earth's polar axis, so the Mercator scale and spherical distances are unchanged.
export const screenPoint = ([x,y]) => [wrap(x - 180), y];
export const worldPoint = ([x,y]) => [wrap(x + 180), y];
// Treat +180 and −180 as the same meridian, consistently assigned to −180.
export const crosses180 = (a,b) => Math.abs(wrap(a[0])-wrap(b[0])) > 180;

function coordOK(p) {
  return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
}

export function withinArea(point) {
  if (!coordOK(point)) return false;
  const [x,y] = screenPoint(point);
  return x >= BOUNDS.west-180 && x <= BOUNDS.east-180 &&
    y >= BOUNDS.south && y <= BOUNDS.north;
}

export function km([a,b], [x,y]) {
  const h = Math.sin((y-b)*rad/2) ** 2 +
    Math.cos(b*rad)*Math.cos(y*rad)*Math.sin(wrap(x-a)*rad/2) ** 2;
  const u = Math.min(1, Math.max(0,h));
  if (u>0.99) {
    // Near the antipode h can round to 1 for distinct distances. Use the
    // sine of the angular distance from the tangent-plane components.
    const p=b*rad,q=y*rad,d=wrap(x-a)*rad;
    const east=Math.cos(q)*Math.sin(d);
    const north=Math.cos(p)*Math.sin(q)-Math.sin(p)*Math.cos(q)*Math.cos(d);
    return R*Math.atan2(Math.hypot(east,north),1-2*u);
  }
  return 2*R*Math.atan2(Math.sqrt(u),Math.sqrt(1-u));
}

export function direct([x,y], distance, bearing) {
  const a = distance/R, b = bearing*rad, p = y*rad;
  const q = Math.asin(Math.sin(p)*Math.cos(a)+Math.cos(p)*Math.sin(a)*Math.cos(b));
  const d = Math.atan2(Math.sin(b)*Math.sin(a)*Math.cos(p),
    Math.cos(a)-Math.sin(p)*Math.sin(q));
  return [wrap(x+d/rad),q/rad];
}

export function circle(origin, radius, steps=360) {
  if (!withinArea(origin) || !(radius > 0 && radius <= 1000) ||
      !Number.isInteger(steps) || steps < 12 || steps > 4096) throw new RangeError("Regional circle");
  // Counterclockwise viewed from above, per GeoJSON exterior winding.
  const ring = Array.from({length:steps}, (_,i)=>direct(origin, radius, -360*i/steps));
  ring.push(ring[0].slice());
  return ring;
}

function halfPlane(vertices, side) {
  // Clip at x=0 in the rotated frame. Interpolate the two seam endpoints
  // along the sampled edge, then put each half in its native longitude zone.
  const output = [];
  let prev = vertices.at(-1);
  const emit = p => {
    const q = output.at(-1);
    if (!q || p[0] !== q[0] || p[1] !== q[1]) output.push(p);
  };
  for (const p of vertices) {
    if (p[0]*prev[0] < 0) {
      const y = prev[1]+(p[1]-prev[1])*(-prev[0])/(p[0]-prev[0]);
      emit([-180*side,y]);
    }
    if (side*p[0] >= 0) emit([p[0]-180*side,p[1]]);
    prev = p;
  }
  if (output.length < 3) return null;
  const a = output[0], b = output.at(-1);
  if (a[0] !== b[0] || a[1] !== b[1]) output.push(a.slice());
  return output.length >= 4 ? [output] : null;
}

export function splitCircle(ring) {
  const local = ring.slice(0,-1).map(screenPoint);
  const parts = [-1,1].map(side=>halfPlane(local,side)).filter(Boolean);
  if (parts.length === 1) return {type:'Polygon',coordinates:parts[0]};
  if (parts.length !== 2) throw new Error('Empty circle');
  return {type:'MultiPolygon',coordinates:parts};
}

export function unpack(data) {
  const seen = new Set();
  return data.events.map(([id,utc,x,y,mag,depth,kind])=>{
    const xy = [x,y];
    const year = Number(utc.slice(0,4));
    if (!/^[a-z0-9]+$/i.test(id) || seen.has(id) || !withinArea(xy) ||
        !Number.isFinite(mag) || !Number.isFinite(depth) ||
        !Number.isInteger(year) || year < 2016 || year > 2025 || !Number.isFinite(Date.parse(utc))) {
      throw new Error('Unexpected record ' + id);
    }
    seen.add(id);
    return {id,utc,year,xy,mag,depth,kind};
  });
}

export function matches(event,{minMag=5,depth='all',year=0}){
  const group=event.depth<70?'shallow':event.depth<300?'middle':'deep';
  return event.mag>=minMag&&(depth==='all'||group===depth)&&(!year||year===event.year);
}

export function analyze(events, {center, radius, minMag=5, year=0, depth='all'}) {
  if (!center || !withinArea(center.xy) || !Number.isFinite(radius) || radius <= 0 ||
      radius > 1000 || !Number.isFinite(minMag) || !Number.isInteger(year) ||
      !['all','shallow','middle','deep'].includes(depth)) throw new RangeError('Filter outside supported range');
  const selection={minMag,depth};
  const hits = [], outside = [];
  const timeline = Array.from({length:10},()=>({n:0,across:0}));
  let across=0, matched=0;
  for (const event of events) {
    if (center.id === event.id || !matches(event,selection)) continue;
    const distance=km(center.xy,event.xy);
    const inRange=distance <= radius+EPS;
    const over=crosses180(center.xy,event.xy);
    if (inRange) {
      timeline[event.year-2016].n++;
      timeline[event.year-2016].across+=Number(over);
    }
    if (year && year !== event.year) continue;
    matched++;
    if (inRange) {
      hits.push({event,distance,over});
      across+=Number(over);
    } else outside.push(event);
  }
  hits.sort((a,b)=>a.distance-b.distance || (a.event.id < b.event.id ? -1 : 1));
  const ring = circle(center.xy,radius);
  const clipped=clippedByExtent(center.xy,radius);
  return {hits,across,same:hits.length-across,matched,timeline,ring,outside,clipped};
}

export function clippedByExtent(xy,radius) {
  // Latitude extrema are meridional. Longitude extrema obey sin(dLon)=sin(d/R)/cos(lat).
  const gap = Math.asin(Math.sin(radius/R)/Math.cos(xy[1]*rad))/rad;
  const [x,y] = screenPoint(xy);
  return Math.abs(x)+gap > 10 || y-radius/R/rad < BOUNDS.south || y+radius/R/rad > BOUNDS.north;
}

export const feature = (type,coordinates,properties={},id) =>
  ({type:'Feature',...(id === undefined ? {} : {id}),geometry:{type,coordinates},properties});
export const collection = features => ({type:'FeatureCollection',features});

export function toGeoJSON(filters, report, source) {
  const {center,radius,minMag,depth,year}=filters;
  const meta = {radius_km:radius,mag_min:minMag,depth,year:year || '2016–2025',
    distance:'spherical epicentral km',mean_earth_radius_km:R,extent:BOUNDS,
    event_count:report.hits.length,crosses_180_count:report.across,
    clipped_by_catalogue:report.clipped,center_event_excluded:!!center.id};
  const region = {type:'Feature',geometry:splitCircle(report.ring),properties:{role:'search_area',...meta}};
  const origin = feature('Point',center.xy,{role:'center',event_id:center.id || null});
  const rows = report.hits.map(({event:e,distance,over})=>feature('Point',e.xy,{
    role:'event',utc:e.utc,magnitude:e.mag,magnitude_type:e.kind,depth_km:e.depth,
    distance_km:Math.round(distance*1000000)/1000000,crosses_180:over,event_id:e.id
  },e.id));
  return {...collection([region,origin,...rows]),summary:meta,attribution:{
    source:source.source,credit:source.credit,license:source.license,
    snapshot:source.url,sha256:source.sha256,changes:source.changes+' Filtered locally, distances added.'
  }};
}

// Web Mercator with zero bearing and pitch. Used by the CPU renderer, and to
// align the independent overview with L7's CSS pixel space.
export function view(width,height,{center:[lon,lat],zoom}) {
  const scale=512*2**zoom/(2*Math.PI);
  const north=Math.asinh(Math.tan(lat*rad));
  return {
    project:([x,y])=>[width/2+(x-lon)*rad*scale,
      height/2+(north-Math.asinh(Math.tan(y*rad)))*scale],
    unproject:([x,y])=>[lon+(x-width/2)/scale/rad, Math.atan(Math.sinh(north-(y-height/2)/scale))/rad],
  };
}
