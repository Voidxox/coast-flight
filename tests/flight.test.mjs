import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFlight, stepFlight, flightBasis, trackGeoJSON, DEG, COURSES, REGIONS, WEATHERS, LANDMARKS, courseGates, evaluateCourse } from '../src/engine/flight.ts';
import { appendSortie, parseFlightLog, summarizeProgress } from '../src/engine/flightLog.ts';
import { reviewMap } from '../src/engine/trackMap.ts';
import { groundAt, GRID_RADIUS, GRID_STEP } from '../src/engine/flight.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../public');
const run=(s,input,seconds=20,dt=1/60)=>{for(let i=0;i<Math.round(seconds/dt);i++)stepFlight(s,input,dt);return s;};
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);

test('平飞向当前航向推进，保持高度并累计真实时间与距离',()=>{
 const s=createFlight();s.heading=0;const start=s.lat;run(s,{},60);
 assert.ok(s.lat>start);assert.ok(Math.abs(s.lon-104.066)<1e-8);assert.equal(s.altitude,800);
 assert.ok(Math.abs(s.elapsed-60)<1e-7);assert.ok(s.distance>9500 && s.distance<12000);
});
test('右滚转向右转弯，左右操纵具有镜像结果',()=>{
 const a=createFlight(),b=createFlight();a.heading=b.heading=Math.PI;
 run(a,{roll:1},12);run(b,{roll:-1},12);
 assert.ok(a.heading>Math.PI && b.heading<Math.PI);
 assert.ok(Math.abs((a.heading-Math.PI)+(b.heading-Math.PI))<1e-8);
 assert.ok(a.lon<b.lon);
});
test('拉升增高且消耗空速；俯冲降低高度',()=>{
 const up=createFlight(),down=createFlight(),level=createFlight();run(up,{pitch:1});run(down,{pitch:-1});run(level,{});
 assert.ok(up.altitude>level.altitude && down.altitude<level.altitude);assert.ok(up.speed<level.speed);
});
test('油门响应、低速下沉和辅助回正',()=>{
 const slow=createFlight(),fast=createFlight();slow.throttle=0;fast.throttle=1;run(slow,{},60);run(fast,{},60);
 assert.ok(slow.speed<85 && slow.altitude<800);assert.ok(fast.speed>290);
 fast.roll=50*DEG;fast.pitch=20*DEG;run(fast,{},8);assert.ok(Math.abs(fast.roll)<.001 && Math.abs(fast.pitch)<.001);
});
test('地形未知不会伪判触地；已知地面触地后停止积分',()=>{
 const s=createFlight();s.altitude=50;stepFlight(s,{},1/60,null);assert.equal(s.crashed,false);
 stepFlight(s,{},1/60,60);assert.equal(s.crashed,true);assert.equal(s.altitude,63);
 const clone={...s};stepFlight(s,{pitch:1},1/60,60);assert.deepEqual(s,clone);
});
test('高程在邻点之间平滑插值，切到另一空域或采样无效时不能沿用旧高度',()=>{
 const {lon,lat}=createFlight('jingrong'),size=GRID_RADIUS*2+1;
 const points=Array.from({length:size*size},(_,i)=>({height:480+(i%size-GRID_RADIUS)*2+(Math.floor(i/size)-GRID_RADIUS)*4}));
 const grid={lon,lat,points};
 assert.equal(groundAt(grid,lon,lat),480);
 assert.ok(Math.abs(groundAt(grid,lon+GRID_STEP/2,lat+GRID_STEP/2)-483)<1e-6);
 const other=createFlight('tianfu');
 assert.equal(groundAt(grid,other.lon,other.lat),null);
 points[Math.floor(points.length/2)].height=NaN;
 assert.equal(groundAt(grid,lon,lat),null);
});
test('120Hz 与 60Hz 积分接近且长时间不会出现非有限状态',()=>{
 const a=run(createFlight(),{roll:.3,pitch:.1},120,1/60),b=run(createFlight(),{roll:.3,pitch:.1},120,1/120);
 assert.ok(Math.abs(a.altitude-b.altitude)<2);assert.ok(Math.abs(a.lon-b.lon)<.0001);
 const long=run(createFlight(),{yaw:.2},3600);for(const v of Object.values(long))if(typeof v==='number')assert.ok(Number.isFinite(v));
 assert.throws(()=>stepFlight(a,{},1));assert.throws(()=>stepFlight(a,{},NaN));
});
test('GLB 三个轴映射正交且机头严格沿飞行方向',()=>{
 for(const heading of [0,90,180,270])for(const pitch of [-30,0,40])for(const roll of [-60,0,60]){
 const b=flightBasis({...createFlight(),heading:heading*DEG,pitch:pitch*DEG,roll:roll*DEG});
 for(const v of Object.values(b))assert.ok(Math.abs(dot(v,v)-1)<1e-10);
 assert.ok(Math.abs(dot(b.right,b.forward))<1e-10);assert.ok(Math.abs(dot(b.up,b.forward))<1e-10);assert.ok(Math.abs(dot(b.up,b.right))<1e-10);
 }
 const north=flightBasis({...createFlight(),heading:0});assert.deepEqual(north.forward,[0,1,0]);
});
test('航迹导出保留 WGS84 三维坐标，拒绝空记录',()=>{
 assert.throws(()=>trackGeoJSON([],'tianfu'));const points=[{lon:104.06,lat:30.65,altitude:800},{lon:104.08,lat:30.67,altitude:820}];
 const j=trackGeoJSON(points,'tianfu');assert.deepEqual(j.features[0].geometry.coordinates,[[104.06,30.65,800],[104.08,30.67,820]]);
});
test('课目判定：触地、掉高和航程不足判不合格，达标则通过',()=>{
 const course=COURSES.tianfu;
 const fail=evaluateCourse(course,{crashed:true,distance:4000,minAltitudeSeen:800,minAglSeen:250,altitudeViolated:false,aglViolated:false});
 assert.equal(fail.passed,false);assert.ok(fail.reasons.some(r=>r.includes('触地')));
 const low=evaluateCourse(course,{crashed:false,distance:4000,minAltitudeSeen:500,minAglSeen:40,altitudeViolated:true,aglViolated:true});
 assert.equal(low.passed,false);
 const short=evaluateCourse(course,{crashed:false,distance:500,minAltitudeSeen:800,minAglSeen:250,altitudeViolated:false,aglViolated:false});
 assert.equal(short.passed,false);
 const ok=evaluateCourse(course,{crashed:false,distance:4000,minAltitudeSeen:700,minAglSeen:180,altitudeViolated:false,aglViolated:false});
 assert.equal(ok.passed,true);
});
test('交付模型保留五个控制面与实际三角面数',()=>{
 const bytes=readFileSync(resolve(root,'assets/modern_jet_fighter.glb'));assert.equal(bytes.toString('ascii',0,4),'glTF');
 const gltf=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));const nodes=new Map(gltf.nodes.map(n=>[n.name,n]));
 for(const n of ['Aileron_L','Aileron_R','Elevator','Rudder','Rudder_R'])assert.ok(nodes.get(n).mesh!==undefined);
 assert.ok(gltf.materials.some(m=>m.name==='CF | marigold'));
 const triangles=gltf.meshes.flatMap(m=>m.primitives).reduce((sum,p)=>sum+gltf.accessors[p.indices].count/3,0);assert.equal(triangles,12692);
 // 蒙皮依靠场景光照，避免自发光涂装抹平曲面；标识中不再混入贴面细线。
 for(const name of ['CF | pearl ceramic','CF | night blue','CF | marigold']){
  const material=gltf.materials.find(m=>m.name===name);assert.ok(material);
  assert.ok((material.emissiveFactor??[0,0,0]).every(v=>v===0));
 }
 const markings=gltf.meshes[nodes.get('CF | Three Feathers').mesh];
 assert.ok(markings.primitives.every(p=>['CF | pearl ceramic','CF | marigold'].includes(gltf.materials[p.material].name)));
});

test('城区模型包含压缩网格、内置立面和屋顶材质，轮廓数据可溯源',()=>{
 const bytes=readFileSync(resolve(root,'assets/chengdu.glb'));
 const gltf=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
 assert.equal(bytes.readUInt32LE(8),bytes.length);
 assert.ok(gltf.extensionsUsed.includes('KHR_draco_mesh_compression'));
 assert.ok(gltf.images.length>1 && gltf.images.every(i=>i.bufferView!==undefined));
 for(const layer of ['streets','central','south'])assert.ok(existsSync(resolve(root,`assets/chengdu-${layer}.webp`)));
 const source=JSON.parse(readFileSync(resolve(root,'assets/chengdu.json'),'utf8'));
 assert.match(source.credit,/OpenStreetMap/);
 assert.match(source.heightCredit,/CNBH-10m/);
 const blocks=gltf.nodes.find(n=>n.name==='Chengdu | neighbourhoods').extras;
 assert.equal(source.buildings.length,23321);
 assert.equal(blocks.footprints,source.buildings.length);
 assert.equal(blocks.estimated,source.buildings.filter(b=>b[3]==='cnbh').length);
 assert.ok(gltf.materials.some(m=>m.emissiveTexture));
 for(const [base,top,rings,origin] of source.buildings){
  assert.ok(base<top && rings[0].length>=3);
  assert.ok(['osm','cnbh','default'].includes(origin));
  if(origin==='default')assert.equal(top,5);
 }
 // 三个空域的近景均需保留低层街区，防止导出时再次只留下高楼。
 for(const {lon,lat} of Object.values(REGIONS)){
  const nearby=source.buildings.filter(([,top,[[[x,y]]]])=>top<35 && Math.hypot((x/1e6-lon)*96000,(y/1e6-lat)*111000)<1000);
  assert.ok(nearby.length>40);
 }
 for(const [name,mesh] of [['交子双子塔','Jiaozi | twin towers'],['339 熊猫塔','Chengdu | 339'],['安顺廊桥','Jinjiang | Anshun Bridge']]){
  const {lon,lat}=LANDMARKS.find(l=>l.name===name);
  assert.deepEqual(gltf.nodes.find(n=>n.name===mesh).extras,{lon,lat});
 }
});

test('讲评地图按航程缩放，往北移动在画面中向上，比例尺反映相同的实际距离',()=>{
 for(const meters of [180,2000,55000]){
  const start={lon:104.066,lat:30.657,altitude:800};
  const end={...start,lat:start.lat+meters/6378137/DEG};
  const map=reviewMap([start,end]);
  const pixels=map.line[0].y-map.line[1].y;
  // 180 米的短轨迹已放至 16 级和 2 倍显示上限，不再继续放大卫星像素。
  const expected=Math.min(252,meters*256*2**17/(40075016.686*Math.cos(start.lat*DEG)));
  assert.ok(Math.abs(pixels-expected)<.01);
  assert.equal(map.line[0].x,map.width/2);
  const length=parseFloat(map.label)*(map.label.endsWith('km')?1000:1);
  assert.ok(Math.abs(map.scale/pixels*meters-length)<length*.001);
  assert.ok(map.scale<=130 && map.tiles.length>0 && map.tiles.length<=15);
 }
});

test('极短或重合的航迹采用最大可用图层，坐标与比例尺均为有效数值',()=>{
 const p=createFlight();
 const map=reviewMap([p,p]);
 assert.deepEqual(map.line[0],{x:map.width/2,y:map.height/2});
 assert.ok(Number.isFinite(map.scale) && map.scale>0);
 assert.ok(map.tiles.every(tile=>tile.src.includes('/tile/16/')));
});

test('航道门框沿初始航向依次分布，地标与气象预设完整且导出保持三维坐标',()=>{
 for(const id of Object.keys(REGIONS)){
  const gates=courseGates(id);
  assert.equal(gates.length,3);
  assert.ok(gates[0].distance<gates[1].distance && gates[1].distance<gates[2].distance);
  assert.ok(gates[0].lat>REGIONS[id].lat);
 }
 assert.ok(LANDMARKS.length>=5 && LANDMARKS.every(l=>l.lon>104 && l.lat>30 && l.altitude>400));
 assert.deepEqual(Object.keys(WEATHERS),['sunset','day','mist']);
 const rich=[{lon:104.06,lat:30.65,altitude:800,elapsed:0,speed:160,agl:300},{lon:104.07,lat:30.67,altitude:810,elapsed:5,speed:170,agl:310}];
 const geo=trackGeoJSON(rich,'tianfu');
 assert.deepEqual(geo.features[0].geometry.coordinates,[[104.06,30.65,800],[104.07,30.67,810]]);
});

test('飞行日志解析容错、按空域汇总通过状态与最佳航程',()=>{
 assert.deepEqual(parseFlightLog('not-json'),[]);
 const fail=evaluateCourse(COURSES.tianfu,{crashed:false,distance:800,minAltitudeSeen:800,minAglSeen:300,altitudeViolated:false,aglViolated:false});
 const pass=evaluateCourse(COURSES.jingrong,{crashed:false,distance:2450,minAltitudeSeen:760,minAglSeen:260,altitudeViolated:false,aglViolated:false});
 let records=appendSortie([],'tianfu',fail,8,1000);
 records=appendSortie(records,'jingrong',pass,15,2000);
 const roundTrip=parseFlightLog(JSON.stringify(records));
 assert.equal(roundTrip.length,2);
 const summary=summarizeProgress(roundTrip);
 assert.equal(summary.tianfu.passed,false);assert.equal(summary.tianfu.attempts,1);
 assert.equal(summary.jingrong.passed,true);assert.equal(summary.jingrong.bestDistance,2450);
 assert.equal(summary.jinjiang.attempts,0);
});
