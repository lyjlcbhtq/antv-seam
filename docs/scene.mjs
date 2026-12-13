import { screenPoint, worldPoint, feature, collection, unpack, view, matches, direct } from "./geo.mjs";
import {summarizeNearby} from './nearby.mjs';

export const theme = {
  sea:'#091f31', land:'#224651', grid:'#2a4659', dim:'#6b96a8',
  cross:'#ffae5d', near:'#5fe0cb', white:'#fffbee', seam:'#c8dedf',
};
const areaStyle = {fill:'#76e9da0e'};
const at = f=>f.geometry.coordinates;

// The same L7 columnar geometry feeds the spherical query on either renderer.
export function readSource(catalogue,L7=window.L7) {
  const rows=unpack(catalogue);
  const indexed = L7.tableFromGeoJSON(collection(rows.map(e=>
    feature('Point',e.xy,{year:e.year,depth:e.depth,mag:e.mag},e.id))));
  const geom=indexed.arrow.getChild(indexed.geometryColumn);
  if (indexed.length!==rows.length || !geom) throw new Error('GeoArrow shape mismatch');
  return rows.map((e,i)=>{
    const xy=Array.from(geom.get(i));
    if (e.id!==indexed.featureIds[i] || xy[0]!==e.xy[0] || xy[1]!==e.xy[1])
      throw new Error('GeoArrow changed geography');
    return {...e,xy};
  });
}

// Reuse the generic DataTable operator for the interactive comparison list.
export function compareCenters(events,filters,L7=window.L7){
  const table=items=>L7.tableFromGeoJSON(collection(items.map(e=>feature('Point',e.xy,{},e.id))));
  const source=events.filter(e=>matches(e,filters));
  const around=table(events);
  const answer=summarizeNearby(L7,{source:source.length===events.length?around:table(source),
    around,distance:filters.radius*1000,excludeSameId:true});
  const props=answer.table.arrow.getChild('properties');
  const counts=new Map(events.map((e,i)=>{
    const row=props.get(i);
    if(answer.table.featureIds[i]!==e.id||!Number.isSafeInteger(row.count)||!Number.isSafeInteger(row.across)){
      throw new Error('Unexpected nearby table');
    }
    return [e.id,{count:row.count,across:row.across}];
  }));
  return {...answer,counts};
}

const pointSize=mag=>1.95+Math.pow(mag-4.95,1.55)*1.03;
function points(items,kind) {
  return collection(items.slice().sort((a,b)=>a.mag-b.mag).map(e=>
    feature('Point',screenPoint(e.xy),{r:pointSize(e.mag)*(kind==='dim'?0.82:1)},e.id)));
}

export function fixedLayers(land) {
  const lines=[];
  for(let x=-40;x<=40;x+=2) if(x!==0) lines.push(feature('LineString',[[x,-50],[x,8]]));
  for(let y=-44;y<8;y+=2) lines.push(feature('LineString',[[-40,y],[40,y]]));
  const coast=land.rings.map((ring,i)=>feature('Polygon',[ring.map(screenPoint)],{n:i},i));
  return [
    {id:'graticule',type:'line',data:collection(lines),stroke:'#35556887',strokeWidth:0.75,zIndex:1},
    {id:'islands',type:'polygon',data:collection(coast),fill:theme.land,zIndex:2}
  ];
}

export function layersFor(report,cut) {
  const path=report.ring.map(screenPoint);
  const a=report.hits.filter(e=>!e.over).map(h=>h.event);
  const b=report.hits.filter(e=>e.over).map(h=>h.event);
  const radius=({properties})=>properties.r;
  return [
    {id:'disk',type:'polygon',data:collection([feature('Polygon',[path])]),...areaStyle,zIndex:3},
    {id:'context',type:'point',radius,fill:'#86adc77d',data:points(report.outside,'dim'),zIndex:4},
    {id:'extent',type:'line',stroke:'#bedfdaaa',strokeWidth:1.25,
      data:collection([feature('LineString',path)]),zIndex:5},
    {id:'same',type:'point',radius,fill:'#60dfd6e8',stroke:'#093f47',strokeWidth:0.6,
      data:points(a,'same'),zIndex:6},
    {id:'other',type:'point',radius,shape:'diamond',fill:cut?'#91a8b342':'#ffaf61fa',
      stroke:cut?'#3b5563':'#653315',strokeWidth:0.55,data:points(b,'other'),zIndex:7},
  ];
}

function prepare(canvas,w,h) {
  const dpr=Math.min(devicePixelRatio || 1,2.5);
  const width=Math.round(w*dpr),height=Math.round(h*dpr);
  if(canvas.width!==width || canvas.height!==height){canvas.width=width;canvas.height=height}
  const ctx=canvas.getContext('2d');
  ctx.setTransform(width/w,0,0,height/h,0,0);
  ctx.clearRect(0,0,w,h);
  return ctx;
}
function drawCPU(ctx,w,h,project,layers) {
  ctx.fillStyle=theme.sea;ctx.fillRect(0,0,w,h);
  for(const layer of layers) {
    if(layer.fill)ctx.fillStyle=layer.fill;
    if(layer.stroke){ctx.strokeStyle=layer.stroke;ctx.lineWidth=layer.strokeWidth}
    for(const f of layer.data.features) {
      ctx.beginPath();
      if(layer.type==='point'){
        const [x,y]=project(at(f)),r=f.properties.r;
        if(x<-12||x>w+12||y<-12||y>h+12)continue;
        if(layer.shape==='diamond'){
          ctx.moveTo(x,y-r);ctx.lineTo(x+r,y);ctx.lineTo(x,y+r);ctx.lineTo(x-r,y);ctx.closePath();
        } else ctx.arc(x,y,r,0,Math.PI*2);
      } else {
        const path=layer.type==='polygon'?at(f)[0]:at(f);
        for(let i=0;i<path.length;i++){
          const p=project(path[i]);
          if(i)ctx.lineTo(...p);else ctx.moveTo(...p);
        }
        if(layer.type==='polygon')ctx.closePath();
      }
      if(layer.fill)ctx.fill();
      if(layer.stroke)ctx.stroke();
    }
  }
}

export function lonText(v,n=2){
  const u=Number(Math.abs(v).toFixed(n));
  return u.toFixed(n)+'°'+(u===180||u===0?'':v<0?'W':'E');
}
export const latText=(v,n=2)=>Math.abs(v).toFixed(n)+'°'+(v<0?'S':'N');
export const locText=xy=>lonText(xy[0])+'  '+latText(xy[1]);

function drawLabels(ctx,w,h,project,filters,report,cut) {
  const px=p=>project(screenPoint(p));
  const [sx,sy]=px(filters.center.xy);
  const compact=w<540,mono='Consolas, "SFMono-Regular", monospace';
  const sans='"Microsoft YaHei",system-ui,sans-serif';
  function text(txt,x,y,color,size=12,align='center',font=mono,weight=500){
    ctx.save();ctx.font=weight+' '+size+'px '+font;ctx.textAlign=align;ctx.textBaseline='middle';
    ctx.lineJoin='round';ctx.lineWidth=3.5;ctx.strokeStyle='#091f31e0';ctx.strokeText(txt,x,y);
    ctx.fillStyle=color;ctx.fillText(txt,x,y);ctx.restore();
  }
  function line(points,color,width=1,dash=[]){
    ctx.save();ctx.strokeStyle=color;ctx.lineWidth=width;ctx.setLineDash(dash);
    ctx.beginPath();for(const p of points)ctx.lineTo(...p);ctx.stroke();ctx.restore();
  }
  const seam=project([0,-20])[0];
  const stride=project([2,-20])[0]-seam;
  const spacing=stride<64?4:2;
  for(let x=-32;x<=32;x+=spacing){
    const sx=project([x,-20])[0];
    if(sx>34 && sx<w-34 && x && Math.abs(sx-seam)>50)text(lonText(worldPoint([x,-20])[0],0),sx,16,'#7194a7',11);
  }
  for(let y=-40;y<0;y+=spacing){
    const sy=project([0,y])[1];
    if(sy>58&&sy<h-68)text(latText(y,0),12,sy,'#7194a7',11,'left');
  }
  if(seam>-2&&seam<w+2){
    line([[seam,28],[seam,h-35]],'#cbdddd93',1.2,[4,5]);
    text('180°',seam,16,theme.white,13,'center',mono,700);
    if(!compact)text('反经线',seam,h-30,'#c5d7db',12,'center',sans);
  }
  if(cut){
    // A portion of the discarded half may fill the viewport even when the
    // meridian itself is off-screen. Clip the hatch to both circle and half.
    const left=screenPoint(filters.center.xy)[0]>=0;
    const edge=Math.max(0,Math.min(w,seam));
    const width=left?edge:w-edge;
    if(width>0){
      const circle=report.ring.map(px);
      ctx.save();ctx.beginPath();for(const p of circle)ctx.lineTo(...p);ctx.clip();
      ctx.beginPath();ctx.rect(left?0:edge,0,width,h);ctx.clip();
      for(let x=-h;x<w;x+=7)line([[x,0],[x+h,h]],'#ffae5d44',1);
      ctx.restore();
    }
  }
  // Reserve map controls in CSS pixels, then place event callouts before place names.
  const occupied=[
    [0,0,w,29],[0,h-26,w,h],[0,28,compact?161:213,compact?72:87],
    [w-(compact?54:68),29,w,compact?150:168],
    [0,h-(compact?73:86),compact?172:319,h],
    [w-(compact?100:151),h-72,w,h]
  ];
  if(!compact)occupied.push([seam-24,h-45,seam+24,h]);
  function free([l,t,r,b]){
    return l>=6&&r<=w-6&&t>=6&&b<=h-6&&
      !occupied.some(([a,u,c,v])=>l<c&&r>a&&t<v&&b>u);
  }
  const peer=report.hits.find(h=>h.event.mag>=7.9);
  const anchor=filters.center;
  const neighbor=peer&&(!cut||!peer.over)&&anchor.mag>=7.9?px(peer.event.xy):null;
  const visible=([x,y])=>x>0&&x<w&&y>0&&y<h;
  const marker=([x,y])=>[x-13,y-13,x+13,y+13];
  occupied.push(marker([sx,sy]));
  if(neighbor)occupied.push(marker(neighbor));
  function callout(x,y,direction,label,main){
    const size=main?14:13, color=main?theme.white:'#f8e8cbde';
    const dy=main?39:26,step=compact?21:34;
    for(const [f,g] of [[direction,-1],[direction,1],[-direction,-1],[-direction,1]]){
      const tx=x+f*step,ty=y+g*dy;
      const box=[tx+(f<0?-41:-3),ty-12,tx+(f>0?41:3),ty+12];
      if(!free(box))continue;
      occupied.push(box);
      line([[x,y],[tx-f*12,ty],[tx-f*4,ty]],color,main?1.25:1);
      text(label,tx,ty,theme.white,size,f>0?'left':'right',label==='圆心'?sans:mono,700);
      return;
    }
  }
  if(neighbor&&visible(neighbor)){
    line([[sx,sy],neighbor],'#f8e8cbba',1,[2,3]);
    callout(...neighbor,neighbor[0]>sx?1:-1,'M'+peer.event.mag.toFixed(1),false);
  }
  if(visible([sx,sy])){
    const direction=neighbor?(neighbor[0]>sx?-1:1):(sx<w/2+10?1:-1);
    callout(sx,sy,direction,anchor.id?'M'+anchor.mag.toFixed(1):'圆心',true);
  }
  const labels=[[[177.7,-17.82],'斐济'],[[-175.35,-21.23],'汤加'],[[168,-16.8],'瓦努阿图'],[[-172,-13.8],'萨摩亚']];
  for(const [p,name] of labels){
    const [x,y]=px(p), pad=name.length*6+5;
    const box=[x-pad,y-12,x+pad,y+12];
    if(x<48||x>w-52||y<62||y>h-64||Math.hypot(sx-x,sy-y)<57||Math.abs(seam-x)<22||!free(box))continue;
    occupied.push(box);
    text(name,x,y,'#b5d1d1',12,'center',sans,500);
  }
  ctx.strokeStyle=theme.white;ctx.fillStyle=theme.sea;ctx.lineWidth=1.6;
  ctx.beginPath();ctx.arc(sx,sy,8,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.fillStyle=theme.white;ctx.beginPath();ctx.arc(sx,sy,3.2,0,Math.PI*2);ctx.fill();
  const [bx,by]=px(direct(filters.center.xy,filters.radius,180));
  if(by<h-66&&by>35&&Math.abs(sy-by)>27&&free([bx-32,by+1,bx+32,by+25])){
    text(filters.radius+' km',bx,by+13,'#c7eddf',12);
  }
}

const gpuAvailable=()=>{
  if(!window.WebGL2RenderingContext)return false;
  const probe=document.createElement('canvas');
  const gl=probe.getContext('webgl2');
  if(!gl)return false;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return true;
};
export class Atlas {
  constructor(container,canvas,overlay,land,notify){
    this.container=container;this.canvas=canvas;this.overlay=overlay;
    this.back=fixedLayers(land);this.notify=notify;
    this.multiplier=1;this.offset=[0,0];this.camera=null;this.gpu=null;
    this.pending=null;this.painting=null;this.snapshot=null;this.cutStyle=null;
  }
  dimensions(){return [this.container.clientWidth,this.container.clientHeight]}
  reset(){this.multiplier=1;this.offset=[0,0];this.move()}
  zoom(scale){this.multiplier=Math.max(.62,Math.min(6,this.multiplier*scale));this.move()}
  pan(dx,dy){
    if(!this.camera)return;
    const [w,h]=this.dimensions();
    const [x,y]=view(w,h,this.camera).unproject([w/2-dx,h/2-dy]);
    // Discard overscroll now. The next drag in the opposite direction
    // should take effect even when the previous drag hit the map boundary.
    this.offset=[this.offset[0]+Math.max(-12,Math.min(12,x))-this.camera.center[0],
      this.offset[1]+Math.max(-28,Math.min(-12,y))-this.camera.center[1]];
    this.move();
  }
  frame(){
    const [w,h]=this.dimensions();
    const W=Math.max(1,w), H=Math.max(1,h);
    const c=screenPoint(this.snapshot.filters.center.xy);
    const radius=this.snapshot.filters.radius;
    const target=Math.max(11,2.55*radius/103);
    const pixels=Math.min(W/(target*1.2),H/target)*this.multiplier;
    const alpha=Math.max(Math.min(1,this.multiplier),.3);
    // Keep some seam context at overview scale. Let that offset shrink
    // when zooming so the chosen centre stays in view at the edge of the data.
    const blend=1-.17/Math.max(1,this.multiplier)**2;
    const center=[c[0]*blend*alpha,c[1]+.05*(1-alpha)];
    this.camera={center:[Math.max(-12,Math.min(12,center[0]+this.offset[0])),
      Math.max(-28,Math.min(-12,center[1]+this.offset[1]))],zoom:Math.log2(pixels*360/512)};
    this.transform=view(W,H,this.camera);
    return [W,H];
  }
  move(){
    if(!this.snapshot)return;
    const [w,h]=this.frame(), {filters,report,cut}=this.snapshot;
    const {center:[longitude,latitude],zoom}=this.camera;
    if(this.gpu)this.gpu.setCamera({longitude,latitude,zoom});
    else drawCPU(prepare(this.canvas,w,h),w,h,this.transform.project,[...this.back,...this.snapshot.layers]);
    drawLabels(prepare(this.overlay,w,h),w,h,this.transform.project,filters,report,cut);
  }
  async start(forceCPU=false){
    if(forceCPU||!gpuAvailable()){this.fallback();return}
    try{
      this.gpu=new window.L7.Map({container:this.container,map:{type:'none',center:[0,-19],zoom:5,
        interactive:false,wrapLongitude:false,pitch:0,bearing:0,backgroundColor:theme.sea}});
      await this.gpu.ready;
      this.container.querySelector('canvas')?.addEventListener('webglcontextlost',()=>this.fallback(),{once:true});
      for(const layer of this.back)await this.gpu.addLayer({...layer,pickable:false});
      this.canvas.hidden=true;this.notify('WebGL2');
    }catch(error){this.fallback(error)}
  }
  fallback(error){
    this.fallbackReason=error?.message;
    const gpu=this.gpu;this.gpu=null;
    if(gpu){try{gpu.destroy()}catch{this.container.replaceChildren()}}
    this.canvas.hidden=false;this.notify('Canvas');this.move();
  }
  draw(filters,report,cut){
    this.pending={filters,report,cut};
    if(!this.painting){
      this.painting=Promise.resolve().then(()=>this.drain()).finally(()=>{
        this.painting=null;
        if(this.pending)this.draw(this.pending.filters,this.pending.report,this.pending.cut);
      });
    }
    return this.painting;
  }
  async drain(){
    while(this.pending){
      const next=this.pending;this.pending=null;
      next.layers=layersFor(next.report,next.cut);
      if(this.gpu){
        try{
          for(const layer of next.layers){
            const old=this.gpu.getLayer(layer.id);
            const changeColor=layer.id==='other'&&this.cutStyle!==next.cut;
            if(old&&(changeColor||!layer.data.features.length))this.gpu.removeLayer(layer.id);
            if(!layer.data.features.length)continue;
            if(old&&!changeColor)await this.gpu.setData(layer.id,layer.data);
            else await this.gpu.addLayer({...layer,pickable:false});
          }
          this.cutStyle=next.cut;
        }catch(error){this.fallback(error)}
      }
      this.snapshot=next;this.move();
    }
  }
  hit([x,y],limit=10){
    if(!this.snapshot)return null;
    const {filters,report,cut}=this.snapshot;
    let nearest=null;
    const consider=e=>{
      const [u,v]=this.transform.project(screenPoint(e.xy));
      const d=Math.hypot(u-x,v-y);
      if(d<limit){limit=d;nearest=e}
    };
    for(const e of report.outside)consider(e);
    for(const h of report.hits)if(!cut||!h.over)consider(h.event);
    if(filters.center.id)consider(filters.center);
    return nearest;
  }
  async png(){
    while(this.painting)await this.painting;
    const {filters:f,report:r,cut}=this.snapshot;
    const [w,h]=this.dimensions();
    const out=document.createElement('canvas'),dpr=this.overlay.width/w;
    const footer=w<420?119:102;
    out.width=this.overlay.width;out.height=this.overlay.height+Math.ceil(footer*dpr);
    const ctx=out.getContext('2d');
    const base=this.gpu?await createImageBitmap(await this.gpu.exportImage()):this.canvas;
    ctx.drawImage(base,0,0,out.width,this.overlay.height);
    if(base!==this.canvas)base.close();
    ctx.drawImage(this.overlay,0,0);
    ctx.scale(dpr,dpr);ctx.fillStyle=theme.sea;ctx.fillRect(0,h,w,footer+1);
    ctx.fillStyle=theme.white;ctx.font='bold 14px "Microsoft YaHei", sans-serif';
    ctx.fillText('经线两侧 · '+locText(f.center.xy)+'   '+f.radius+' km',14,h+19,w-28);
    ctx.font='12px "Microsoft YaHei", sans-serif';
    const depth={all:'全部深度',shallow:'<70 km',middle:'70–<300 km',deep:'≥300 km'}[f.depth];
    ctx.fillText((f.year||'2016–2025')+' · M≥'+f.minMag+' · '+depth+'   '+(cut?'截断对照':'跨线修正'),14,h+40,w-28);
    ctx.fillStyle=theme.cross;
    ctx.fillText('圆内 '+r.hits.length+' · 同侧 '+r.same+' · 跨线 '+r.across+(r.clipped?' · 超出样本边界':''),14,h+60,w-28);
    ctx.fillStyle='#acf1dc';ctx.font='11px Arial,sans-serif';
    if(w<420){
      ctx.fillText('liveatlas.earth / USGS ComCat',14,h+82,w-28);
      ctx.fillText('CC BY 4.0 (subset) · Natural Earth',14,h+99,w-28);
    }else ctx.fillText('liveatlas.earth / USGS ComCat · CC BY 4.0 (subset) · Natural Earth',14,h+82,w-28);
    return new Promise((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(new Error('PNG')),'image/png'));
  }
}
