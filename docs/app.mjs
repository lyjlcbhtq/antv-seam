import {analyze, toGeoJSON, km, crosses180, worldPoint, withinArea, matches, clippedByExtent} from "./geo.mjs";
import {Atlas, readSource, locText, compareCenters} from "./scene.mjs";

const $ = id => document.getElementById(id);
const say = (id,s)=>{$(id).textContent=s};
const one = (id,f)=>$(id).addEventListener('click',f);
const ele = (tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e};
const once = task=>{let frame=0;return ()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;task()})}};
const format = n=>n.toLocaleString('en-US');
const cap=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const queryFile=async name=>{
  const res=await fetch('./data/'+name+'.json');
  if(!res.ok)throw new Error('Data unavailable: '+name);
  return res.json();
};
let toast;
const notify=message=>{
  clearTimeout(toast);say('notice',message);$('notice').hidden=false;
  toast=setTimeout(()=>$('notice').hidden=true,2600);
};
function save(blob,name){
  const a=ele('a');
  a.href=URL.createObjectURL(blob);a.download=name;a.hidden=true;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),20000);
}

async function main(){
  for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>button.closest('dialog').close();
  for(const modal of document.querySelectorAll('dialog'))modal.addEventListener('click',e=>{
    if(e.target!==modal)return;
    const b=modal.getBoundingClientRect();
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)modal.close();
  });
  one('about',()=>$('information').showModal());
  const [catalogue,land]=await Promise.all([queryFile('events'),queryFile('land')]);
  const events=readSource(catalogue);
  const byId=new Map(events.map(e=>[e.id,e]));
  const initial={center:byId.get('us2000h9e2'),minMag:5,radius:300,depth:'all',year:0};
  const safeSelect=(field,val)=>[...$(field).options].some(opt=>opt.value===val)?val:initial[field];
  const loadHash=()=>{
    const hash=new URLSearchParams(location.hash.slice(1));
    const number=key=>hash.has(key)?Number(hash.get(key)):NaN;
    const xy=[number('x'),number('y')],r=number('r'),y=number('year');
    return {
      center: byId.get(hash.get('id')) || (withinArea(xy)?{xy}:initial.center),
      minMag:Number(safeSelect('minMag',hash.get('m'))),
      depth:safeSelect('depth',hash.get('d')),
      radius:Number.isInteger(r)&&r>=50&&r<=800&&r%10===0?r:300,
      year:Number.isInteger(y)&&y>=2016&&y<=2025?y:0
    };
  };
  let current=loadHash();
  let truncated=new URLSearchParams(location.hash.slice(1)).get('cut')==='1';
  let result, fromAll=false, page=0;
  const link=()=>{
    const {center,radius,year,minMag,depth}=current;
    const u=new URL(location.href);
    u.search='';
    const hash=new URLSearchParams(center.id?{id:center.id}:{x:center.xy[0],y:center.xy[1]});
    hash.set('r',radius);if(year)hash.set('year',year);
    hash.set('m',minMag);hash.set('d',depth);
    if(truncated)hash.set('cut',1);
    u.hash=hash.toString();
    return u.href;
  };
  const map=new Atlas($('gl'),$('cpu'),$('labels'),land,name=>say('renderer','L7 3.0α · '+name));
  await map.start(new URL(location.href).searchParams.get('view')==='canvas');
  const plot=$('plot');
  const scale=()=>{
    const {unproject}=map.transform;
    const w=plot.clientWidth,h=plot.clientHeight;
    const right=w-25,base=h-45;
    const at=(offset)=>worldPoint(unproject([right-offset,base]));
    const limit=km(at(0),at(w<480?68:108));
    const unit=[1000,500,200,100,50,20,10,5,2,1].find(x=>x<=limit)||1;
    let lo=0,hi=140;
    for(let n=0;n<18;n++){const m=(lo+hi)/2;if(km(at(m),at(0))<unit)lo=m;else hi=m}
    $('scaleBar').style.width=hi+'px';say('scaleText',unit+' km');
  };
  const redrawSize=once(()=>{map.move();scale()});
  const closeTip=()=>{$('tip').hidden=true;plot.classList.remove('near')};
  const yearBtns=Array.from({length:10},(_,index)=>{
    const value=2016+index,bar=ele('button'),group=ele('i'),cross=ele('b');
    group.append(cross);bar.append(group,ele('span',String(value)));
    bar.onclick=()=>change({year:current.year===value?0:value});
    $('years').append(bar);return {value,bar,group,cross};
  });
  let sequence=0;
  async function refresh(){
    closeTip();
    const seq=++sequence;
    const {center,radius,year,minMag,depth}=current;
    const r=analyze(events,current);result=r;
    const total=r.hits.length;
    const percent=total?100*r.across/total:0;
    say('across',format(r.across));
    say('total',(truncated?'个会遗漏':'个跨线')+' / 圆内共 '+format(total)+' 个');
    say('same',format(r.same)+' 个');
    say('part',total?percent.toFixed(1)+'%':'无记录');
    $('meter').style.width=percent+'%';$('meter').parentElement.classList.toggle('empty',total===0);
    $('both').setAttribute('aria-pressed',!truncated);$('cut').setAttribute('aria-pressed',truncated);
    document.body.classList.toggle('is-cut',truncated);
    say('crossName',truncated?'已截断':'跨线');
    const peer=r.hits.find(h=>h.over&&h.event.mag>=7.9);
    let line;
    if(!total)line='圆内没有符合筛选条件的事件。试试扩大半径或调低震级。';
    else if(!r.across)line='这组条件下，半径内的震中全部位于圆心同侧。';
    else if(truncated)line='截断后只留下 '+format(r.same)+' 个。斜线区域的 '+format(r.across)+' 个震中仍在半径内。';
    else if(peer&&center.mag>=7.9)line='线对面的 M'+peer.event.mag.toFixed(1)+' 相距 '+peer.distance.toFixed(2)+' km。试试截断对照。';
    else line='最靠近圆心的跨线震中相距 '+r.hits.find(h=>h.over).distance.toFixed(2)+' km。';
    say('insight',line);
    say('rad',radius);$('radius').value=radius;$('radius').style.setProperty('--p',(radius-50)/7.5+'%');
    $('radius').setAttribute('aria-valuetext',radius+' 千米');
    $('minMag').value=minMag;$('depth').value=depth;
    say('yearName',year||'全部年份');$('yearsAll').disabled=!year;
    const peak=Math.max(1,...r.timeline.map(t=>t.n));
    yearBtns.forEach(({value,bar,group,cross},i)=>{
      const {n,across}=r.timeline[i];
      bar.title=value+' 年 · 圆内 '+n+' 个 · 跨线 '+across+' 个';
      bar.setAttribute('aria-label',bar.title);bar.setAttribute('aria-pressed',year===value);
      group.style.height=Math.max(2,n/peak*38)+'px';group.classList.toggle('empty',!n);
      cross.style.height=(n?100*across/n:0)+'%';
    });
    say('centerTitle','圆心 · '+(center.id?'M'+center.mag.toFixed(1)+'  /  '+center.utc.slice(0,10):'自选坐标'));
    say('centerLocation',locText(center.xy)+(center.id?'  ·  深 '+Number(center.depth.toFixed(1))+' km':''));
    say('listCount',format(total));
    $('extent').classList.toggle('warn',r.clipped);
    say('extent',r.clipped?'圆形超出数据边界，结果只覆盖样本区域。':'点选地图切换圆心。'+(center.id?'当前圆心事件已排除。':'统计包含全部符合条件的事件。'));
    say('sample',format(r.matched+Number(!!center.id&&matches(center,current)))+' 条记录');
    await map.draw(current,r,truncated);
    if(seq===sequence)scale();
  }
  function change(fields={},resetView=false){
    current={...current,...fields};
    if(resetView){map.offset=[0,0];map.multiplier=1}
    return refresh().catch(e=>{notify('地图更新失败，请重置视图');console.error(e)});
  }
  const reset=()=>{truncated=false;return change(initial,true)};
  const choose=event=>{truncated=false;return change({center:event},true)};
  const updateRadius=once(()=>change({radius:Number($('radius').value)}));
  $('radius').oninput=updateRadius;
  $('minMag').onchange=e=>change({minMag:Number(e.target.value)});
  $('depth').onchange=e=>change({depth:e.target.value});
  one('yearsAll',()=>change({year:0}));
  one('both',()=>{truncated=false;change()});
  one('cut',()=>{truncated=true;change()});
  one('reset',reset);
  one('example',()=>{$('information').close();reset()});
  one('plus',()=>{closeTip();map.zoom(1.3);scale()});
  one('minus',()=>{closeTip();map.zoom(1/1.3);scale()});
  one('recenter',()=>{closeTip();map.reset();scale()});
  await refresh();
  const observer=new ResizeObserver(redrawSize);
  observer.observe(plot);
  $('loading').hidden=true;

  // One set of hit tests in CSS pixels serves mouse, pen and touch.
  const local=e=>{
    const box=plot.getBoundingClientRect();return [e.clientX-box.left,e.clientY-box.top];
  };
  let drag=null, lastTap=null, tapTimeout=null;
  function hover(p) {
    const e=map.hit(p);if(!e){closeTip();return}
    const tip=$('tip'),distance=km(current.center.xy,e.xy);
    plot.classList.add('near');tip.hidden=false;
    const side=crosses180(current.center.xy,e.xy)?'跨线':'同侧';
    tip.textContent='M'+e.mag.toFixed(1)+'   '+e.utc.slice(0,10)+' UTC\n'+locText(e.xy)+'\n深度 '+Number(e.depth.toFixed(2))+' km · '+
      (e.id===current.center.id?'当前圆心':distance.toFixed(1)+' km '+side);
    tip.style.left=cap(p[0]+14,5,plot.clientWidth-tip.offsetWidth-7)+'px';
    tip.style.top=cap(p[1]-tip.offsetHeight-14,7,plot.clientHeight-tip.offsetHeight-7)+'px';
  }
  plot.addEventListener('pointerdown',e=>{
    if(drag||!e.isPrimary||e.button!==0)return;
    const p=local(e);drag={id:e.pointerId,origin:p,p,moved:false};
    plot.setPointerCapture(e.pointerId);closeTip();
  });
  plot.addEventListener('pointermove',e=>{
    const p=local(e);
    if(!drag){if(e.pointerType!=='touch')hover(p);return}
    if(e.pointerId!==drag.id)return;
    if(!drag.moved&&Math.hypot(p[0]-drag.origin[0],p[1]-drag.origin[1])<5)return;
    drag.moved=true;plot.classList.add('dragging');
    clearTimeout(tapTimeout);lastTap=null;
    map.pan(p[0]-drag.p[0],p[1]-drag.p[1]);drag.p=p;scale();
  });
  const release=()=>{drag=null;plot.classList.remove('dragging')};
  plot.onpointerleave=closeTip;plot.onpointercancel=release;plot.onlostpointercapture=release;
  plot.onpointerup=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const tap=!drag.moved;release();if(!tap)return;
    const p=local(e);
    if(lastTap&&performance.now()-lastTap.t<250&&Math.hypot(lastTap.x-p[0],lastTap.y-p[1])<12){
      clearTimeout(tapTimeout);map.zoom(1.35);scale();lastTap=null;return;
    }
    lastTap={t:performance.now(),x:p[0],y:p[1]};
    const hit=map.hit(p,e.pointerType==='touch'?15:10);
    const xy=worldPoint(map.transform.unproject(p));
    clearTimeout(tapTimeout);
    tapTimeout=setTimeout(()=>{
      if(hit)choose(hit);
      else if(withinArea(xy))choose({xy});
      else notify('此处超出样本范围，请选择图中记录附近的地点。');
    },245);
  };
  plot.onwheel=e=>{
    if(!e.ctrlKey && !e.metaKey && matchMedia('(max-width:900px)').matches)return;
    e.preventDefault();closeTip();map.zoom(Math.exp(-.002*cap(e.deltaY,-120,120)));scale();
  };
  plot.onkeydown=e=>{
    const d={ArrowUp:[0,42],ArrowDown:[0,-42],ArrowLeft:[42,0],ArrowRight:[-42,0]}[e.key];
    if(d)map.pan(...d);
    else if(['+','='].includes(e.key))map.zoom(1.25);
    else if(e.key==='-')map.zoom(.8);
    else if(e.key==='Home')map.reset();
    else return;
    closeTip();e.preventDefault();scale();
  };

  const pageSize=8;
  let comparison=null;
  function list(){
    const q=$('query').value.trim().toLowerCase();
    const sort=$('order').value,rank=sort==='across'||sort==='total';
    $('coverage').hidden=!rank;
    if(rank && !comparison)comparison=compareCenters(events,current).counts;
    const records=fromAll?events.map(event=>({event,distance:km(event.xy,current.center.xy),
      over:crosses180(event.xy,current.center.xy)})):result.hits;
    let rows=records.filter(({event:e})=>e.id.includes(q)||e.utc.slice(0,10).includes(q));
    if(rank){
      say('recordTitle','比较圆心 · '+current.radius+' km');
      say('recordHelp','逐个震中统计邻居，不含自身。橙色为跨线数，下方为圆内总数。');
      rows=rows.map(r=>({...r,...comparison.get(r.event.id),clipped:clippedByExtent(r.event.xy,current.radius)}));
      if($('complete').checked)rows=rows.filter(r=>!r.clipped);
      rows.sort((a,b)=>sort==='across'?b.across-a.across||b.count-a.count:b.count-a.count||b.across-a.across);
    }else{
      say('recordTitle',fromAll?'从全部记录选择圆心':'圆内事件 · 完整范围');
      say('recordHelp','按 UTC 显示，橙色距离代表跨线。点选一行设为新圆心，保留其他筛选。');
      rows.sort((a,b)=>sort==='size'?b.event.mag-a.event.mag:sort==='date'?
        b.event.utc.localeCompare(a.event.utc):a.distance-b.distance);
    }
    const pages=Math.max(1,Math.ceil(rows.length/pageSize));page=cap(page,0,pages-1);
    const host=$('recordList');host.replaceChildren();
    if(!rows.length)host.append(ele('p',rank&&$('complete').checked?
      '未找到完整圆心。试试缩小半径或取消完整范围限制。':'没有匹配的事件。'));
    for(const {event:e,distance,over,clipped,count,across} of rows.slice(page*pageSize,page*pageSize+pageSize)){
      const btn=ele('button');
      const detail=ele('span',e.utc.slice(0,10));
      detail.append(ele('small',e.id+(rank&&clipped?' · 超界':' · 深 '+e.depth.toFixed(1)+' km')));
      const side=ele('em',rank?'跨线 '+format(across):distance.toFixed(1)+' km');
      if(rank||over)side.className='cross';
      if(rank)side.append(ele('small','共 '+format(count)+' 个'));
      btn.append(ele('b','M'+e.mag.toFixed(1)),detail,side);
      btn.title=locText(e.xy)+' · 设为圆心';
      btn.onclick=()=>{$('records').close();choose(e)};
      host.append(btn);
    }
    say('pageStatus',rows.length?format(rows.length)+' 条 · '+(page+1)+' / '+pages:'0 条');
    $('prev').disabled=!page;$('next').disabled=page>=pages-1;
  }
  function openList(all,rank=false){
    fromAll=all;page=0;comparison=null;$('query').value='';
    for(const opt of $('order').querySelectorAll('[data-rank]')){opt.disabled=!all;opt.hidden=!all}
    $('order').value=rank?'across':all?'size':'distance';$('complete').checked=true;
    list();$('records').showModal();$('records').scrollTop=0;
  }
  one('choose',()=>openList(true));one('list',()=>openList(false));one('compare',()=>openList(true,true));
  $('query').oninput=$('order').onchange=$('complete').onchange=()=>{page=0;list()};
  const jump=by=>{
    page+=by;list();$('records').scrollTop=0;
    const first=$('recordList').querySelector('button');
    if(first)first.focus({preventScroll:true});
  };
  one('prev',()=>jump(-1));one('next',()=>jump(1));
  one('download',()=>{say('fileStatus','');$('files').showModal()});
  one('geo',()=>{
    const data=toGeoJSON(current,result,catalogue);
    save(new Blob([JSON.stringify(data,null,2)],{type:'application/geo+json'}),'seam-180.geojson');
    say('fileStatus','已生成 '+result.hits.length+' 条圆内事件和查询几何。');
  });
  one('png',async()=>{
    $('png').disabled=true;say('fileStatus','正在合成地图与标注…');
    try{save(await map.png(),'seam-180.png');say('fileStatus','已生成地图。')}
    catch{say('fileStatus','当前环境未能导出地图，可改用 GeoJSON。')}
    finally{$('png').disabled=false}
  });
  one('share',async()=>{
    const url=link();
    try{await navigator.clipboard.writeText(url);say('fileStatus','分析链接已复制。')}
    catch{say('fileStatus',url)}
  });
  document.querySelector('main').inert=false;
  $('download').disabled=false;
  window.addEventListener('hashchange',()=>{
    if($('records').open)$('records').close();
    current=loadHash();truncated=new URLSearchParams(location.hash.slice(1)).get('cut')==='1';
    change({},true);
  });
}

function boot(){
  main().catch(e=>{
    document.querySelector('main').inert=false;
    document.querySelector('aside').inert=true;
    document.querySelector('.zoom').inert=true;
    $('plot').inert=true;
    $('loading').hidden=false;
    say('loading','无法读取本地数据。请通过 HTTP 打开完整项目，或刷新页面。');
    console.error('Seam 180 initialization',e);
  });
}
if(document.readyState==='complete')boot();
else window.addEventListener('DOMContentLoaded',boot,{once:true});
