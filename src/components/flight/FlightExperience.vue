<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { COURSES, DEG, REGIONS, clamp, evaluateCourse, trackGeoJSON, type FlightView, type RegionId } from '../../engine/flight';
import { useFlightSimulator } from '../../composables/useFlightSimulator';

const VIEWS: { id: FlightView; no: string; label: string }[] = [
  { id: 'chase', no: '01', label: '追尾' },
  { id: 'cockpit', no: '02', label: '第一人称' },
  { id: 'orbit', no: '03', label: '自由观察' },
];
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

const globe = useTemplateRef<HTMLElement>('globe');
const {
  flight, track, session, helpOpen, reviewOpen,
  start, togglePause, reset, setView, setThrottle, setAssist, setTouch,
  showHelp, showReview, connect, notify,
} = useFlightSimulator(globe);

const showTrack = ref(true);
const mapTiles = ref<{ tx: number; ty: number; src: string; left: string; top: string }[]>([]);
const tileLayerStyle = ref({ transform: 'translate(0px, 0px)' });
const mapScaleWidth = ref('55px');
const knobTransform = ref('none');
const fullscreenLabel = ref('进入全屏');
const helpDialog = useTemplateRef<HTMLDialogElement>('helpDialog');
const reviewDialog = useTemplateRef<HTMLDialogElement>('reviewDialog');
const miniMap = useTemplateRef<HTMLElement>('miniMap');
const trackCanvas = useTemplateRef<HTMLCanvasElement>('trackCanvas');
const reviewMap = useTemplateRef<HTMLCanvasElement>('reviewMap');
const joystick = useTemplateRef<HTMLElement>('joystick');
let tileCacheKey = '';
let pointerId: number | null = null;
let miniMapTimer = 0;
let lastMiniMap = 0;

const headingDeg = computed(() => ((Math.round(flight.value.heading / DEG) % 360) + 360) % 360);
const headingLeft = computed(() => String((headingDeg.value + 330) % 360).padStart(3, '0'));
const headingRight = computed(() => String((headingDeg.value + 30) % 360).padStart(3, '0'));
const headingCardinal = computed(() => CARDINALS[Math.round(headingDeg.value / 45) % 8]);
const speedKmh = computed(() => Math.round(flight.value.speed * 3.6));
const mach = computed(() => (flight.value.speed / 340).toFixed(2));
const agl = computed(() => {
  const ground = session.ground;
  return ground !== null && Number.isFinite(ground) ? Math.max(0, flight.value.altitude - ground) : null;
});
const region = computed(() => REGIONS[flight.value.region]);
const course = computed(() => COURSES[flight.value.region]);
const verdict = computed(() => evaluateCourse(course.value, {
  crashed: flight.value.crashed, distance: flight.value.distance,
  minAltitudeSeen: session.minAltitudeSeen, minAglSeen: session.minAglSeen,
  altitudeViolated: session.altitudeViolated, aglViolated: session.aglViolated,
}));
const statusText = computed(() => flight.value.crashed ? '课目中止' : session.running ? '课目进行中' : session.started ? '已暂停' : '准备课目');
const dataState = computed(() => session.running ? '运行' : session.started ? '暂停' : '待机');
const statusKind = computed(() => flight.value.crashed ? 'ended' : session.running ? 'live' : session.started ? 'paused' : 'standby');
const hudWarning = computed(() => {
  if (flight.value.crashed) return '已触地 · 空格重新开始课目';
  if (session.altitudeViolated) return `课目：海拔低于 ${course.value.minAltitude} m`;
  if (session.aglViolated) return `课目：离地低于 ${course.value.minAgl} m`;
  if (flight.value.speed < 85) return '空速过低 · 增加油门';
  if (agl.value !== null && agl.value < 180) return '地形接近 · 拉升';
  if (session.started && !session.running) return '课目暂停';
  return '';
});
const loadStatus = computed(() => session.ready ? '地形与飞行模型已就绪，可开始课目' : '正在连接地形服务…');
const startLabel = computed(() => session.ready ? '开始课目' : '正在准备地图与飞机');
const pitchLadderStyle = computed(() => ({
  transform: `translateY(${flight.value.pitch / DEG * 2}px) rotate(${-flight.value.roll / DEG}deg)`,
}));
const planeStyle = computed(() => ({ transform: `translate(-50%, -50%) rotate(${flight.value.heading / DEG}deg)` }));
const coordinates = computed(() => `${flight.value.lat.toFixed(4)}° N / ${flight.value.lon.toFixed(4)}° E`);

function fmtTime(t: number) {
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
}
function mercator(lon: number, lat: number, z = 11) {
  const size = 256 * 2 ** z;
  const sin = Math.sin(lat * DEG);
  return { x: (lon + 180) / 360 * size, y: (.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size };
}
function closeHelp() { helpOpen.value = false; }
function closeReview() { reviewOpen.value = false; }

// 小地图用图层平移代替每帧改 9 张瓦片 left/top；画布尺寸不变时不清 GPU 缓冲。
function updateMiniMap() {
  const container = miniMap.value;
  if (!container) return;
  const width = container.clientWidth || 240, height = container.clientHeight || 153, z = 11;
  const center = mercator(flight.value.lon, flight.value.lat, z);
  const tx = Math.floor(center.x / 256), ty = Math.floor(center.y / 256), cache = `${tx}:${ty}`;
  tileLayerStyle.value = {
    transform: `translate(${width / 2 - (center.x - tx * 256)}px, ${height / 2 - (center.y - ty * 256)}px)`,
  };
  if (cache !== tileCacheKey) {
    tileCacheKey = cache;
    const tiles = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      tiles.push({
        tx: tx + dx, ty: ty + dy,
        src: `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty + dy}/${tx + dx}`,
        left: `${dx * 256}px`, top: `${dy * 256}px`,
      });
    }
    mapTiles.value = tiles;
  }
  const canvas = trackCanvas.value, ctx = canvas?.getContext('2d');
  if (canvas && ctx) {
    const bw = Math.max(1, Math.round(width * 2)), bh = Math.max(1, Math.round(height * 2));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const points = track.value;
    if (showTrack.value && points.length > 1) {
      const stride = Math.max(1, Math.ceil(points.length / 500));
      ctx.strokeStyle = '#f0c785'; ctx.lineWidth = 2; ctx.beginPath();
      for (let i = 0; i < points.length; i += stride) {
        const m = mercator(points[i].lon, points[i].lat, z);
        const x = m.x - center.x + width / 2, y = m.y - center.y + height / 2;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      if ((points.length - 1) % stride !== 0) {
        const last = points[points.length - 1];
        const m = mercator(last.lon, last.lat, z);
        ctx.lineTo(m.x - center.x + width / 2, m.y - center.y + height / 2);
      }
      ctx.stroke();
    }
  }
  mapScaleWidth.value = `${5000 / (40075016.686 * Math.cos(flight.value.lat * DEG) / (256 * 2 ** z))}px`;
}

function scheduleMiniMap() {
  const now = performance.now();
  const wait = 250 - (now - lastMiniMap);
  if (wait <= 0) {
    if (miniMapTimer) { clearTimeout(miniMapTimer); miniMapTimer = 0; }
    lastMiniMap = now;
    updateMiniMap();
    return;
  }
  if (!miniMapTimer) {
    miniMapTimer = window.setTimeout(() => {
      miniMapTimer = 0;
      lastMiniMap = performance.now();
      updateMiniMap();
    }, wait);
  }
}

function updateMiniMapNow() {
  if (miniMapTimer) { clearTimeout(miniMapTimer); miniMapTimer = 0; }
  lastMiniMap = performance.now();
  updateMiniMap();
}

function loadMapTile(src: string) {
  return new Promise<HTMLImageElement | null>(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

let reviewGen = 0;
// 航迹记录用与导航窗同一套 Web 墨卡托卫星瓦片，按本次航迹范围适配层级后叠加轨迹。
async function drawReview() {
  const canvas = reviewMap.value, ctx = canvas?.getContext('2d');
  if (!canvas || !ctx || track.value.length < 2) return;
  const gen = ++reviewGen;
  const w = canvas.width, h = canvas.height, pad = 56;
  ctx.fillStyle = '#0d1a28'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#a8b8c8'; ctx.font = '14px "Noto Sans SC","Microsoft YaHei",sans-serif'; ctx.fillText('正在加载卫星底图…', 24, 32);

  const lons = track.value.map(p => p.lon), lats = track.value.map(p => p.lat);
  const minLon = Math.min(...lons), maxLon = Math.max(...lons), minLat = Math.min(...lats), maxLat = Math.max(...lats);
  let z = 14;
  while (z > 7) {
    const nw = mercator(minLon, maxLat, z), se = mercator(maxLon, minLat, z);
    if (Math.abs(se.x - nw.x) + pad * 2 <= w && Math.abs(se.y - nw.y) + pad * 2 <= h) break;
    z--;
  }
  const mid = mercator((minLon + maxLon) / 2, (minLat + maxLat) / 2, z);
  const project = (lon: number, lat: number) => {
    const m = mercator(lon, lat, z);
    return { x: m.x - mid.x + w / 2, y: m.y - mid.y + h / 2 };
  };
  const tx0 = Math.floor((mid.x - w / 2) / 256), tx1 = Math.floor((mid.x + w / 2) / 256);
  const ty0 = Math.floor((mid.y - h / 2) / 256), ty1 = Math.floor((mid.y + h / 2) / 256);
  const tiles: { img: HTMLImageElement | null; tx: number; ty: number }[] = [];
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    jobs.push(loadMapTile(`https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`).then(img => { tiles.push({ img, tx, ty }); }));
  }
  await Promise.all(jobs);
  if (gen !== reviewGen || !reviewOpen.value || !reviewMap.value) return;

  ctx.fillStyle = '#0d1a28'; ctx.fillRect(0, 0, w, h);
  for (const tile of tiles) {
    if (!tile.img) continue;
    ctx.drawImage(tile.img, tile.tx * 256 - mid.x + w / 2, tile.ty * 256 - mid.y + h / 2, 256, 256);
  }
  const line = track.value.map(p => project(p.lon, p.lat));
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(232,238,244,.75)'; ctx.lineWidth = 6; ctx.beginPath();
  line.forEach((q, i) => { i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.stroke();
  ctx.strokeStyle = '#c41e3a'; ctx.lineWidth = 3; ctx.beginPath();
  line.forEach((q, i) => { i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.stroke();
  const marks = [[0, '起点', '#2ba471'], [line.length - 1, '终点', '#c41e3a']] as const;
  ctx.font = '13px "Noto Sans SC", "Microsoft YaHei", sans-serif';
  for (const [i, label, color] of marks) {
    const q = line[i]; ctx.beginPath(); ctx.arc(q.x, q.y, 6, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = '#e8eef4'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#e8eef4'; ctx.strokeStyle = 'rgba(12,22,34,.85)'; ctx.lineWidth = 3;
    ctx.strokeText(label, q.x + 10, clamp(q.y - 8, 18, h - 12));
    ctx.fillText(label, q.x + 10, clamp(q.y - 8, 18, h - 12));
  }
  const scalePx = 5000 / (40075016.686 * Math.cos(((minLat + maxLat) / 2) * DEG) / (256 * 2 ** z));
  ctx.fillStyle = 'rgba(12,22,34,.82)'; ctx.fillRect(16, h - 40, 176, 26);
  ctx.fillStyle = '#e8eef4'; ctx.fillText('N ↑', w - 48, 24);
  ctx.fillText('卫星影像', 22, h - 22);
  ctx.fillRect(88, h - 26, Math.min(scalePx, 56), 2);
  ctx.fillText('5 km', 88 + Math.min(scalePx, 56) + 6, h - 22);
}

function onRegionChange(event: Event) {
  reset((event.target as HTMLSelectElement).value as RegionId);
}
function onAssistChange(event: Event) {
  setAssist((event.target as HTMLInputElement).checked);
}
function onThrottleInput(event: Event) {
  setThrottle(Number((event.target as HTMLInputElement).value));
}
function toggleTrack() {
  showTrack.value = !showTrack.value;
  updateMiniMapNow();
}
function exportTrack() {
  try {
    const data = trackGeoJSON(track.value, flight.value.region);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/geo+json' }));
    const link = document.createElement('a');
    link.href = url; link.download = `coast-flight-${flight.value.region}.geojson`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (error) {
    notify(error instanceof Error ? error.message : '航迹导出失败');
  }
}
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    notify('当前窗口不支持全屏，可使用浏览器全屏。');
  }
}
function onJoystickMove(event: PointerEvent) {
  if (event.pointerId !== pointerId || !joystick.value) return;
  const box = joystick.value.getBoundingClientRect();
  const x = clamp((event.clientX - box.left - box.width / 2) / 34, -1, 1);
  const y = clamp((event.clientY - box.top - box.height / 2) / 34, -1, 1);
  setTouch({ pitch: -y, roll: x });
  knobTransform.value = `translate(${x * 27}px, ${y * 27}px)`;
}
function onJoystickDown(event: PointerEvent) {
  pointerId = event.pointerId;
  joystick.value?.setPointerCapture(pointerId);
  onJoystickMove(event);
}
function onJoystickEnd() {
  pointerId = null;
  setTouch({ pitch: 0, roll: 0 });
  knobTransform.value = 'none';
}
function onYaw(sign: number, event: PointerEvent) {
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  setTouch({ yaw: sign });
}
function onYawEnd() { setTouch({ yaw: 0 }); }
function hideTile(event: Event) { (event.target as HTMLImageElement).style.opacity = '0'; }
function onGlobePointerDown() {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}

watch(() => session.started, started => document.body.classList.toggle('flying', started), { immediate: true });
watch(helpOpen, open => {
  const dialog = helpDialog.value;
  if (!dialog) return;
  if (open && !dialog.open) dialog.showModal();
  if (!open && dialog.open) dialog.close();
});
watch(reviewOpen, open => {
  const dialog = reviewDialog.value;
  if (!dialog) return;
  if (open) { void drawReview(); if (!dialog.open) dialog.showModal(); }
  else if (dialog.open) dialog.close();
});
watch([() => flight.value.lon, () => flight.value.lat, () => track.value.length, showTrack], scheduleMiniMap);

function onResize() { tileCacheKey = ''; updateMiniMapNow(); }
function onFullscreen() { fullscreenLabel.value = document.fullscreenElement ? '退出全屏' : '进入全屏'; }

onMounted(() => {
  updateMiniMapNow();
  window.addEventListener('resize', onResize);
  document.addEventListener('fullscreenchange', onFullscreen);
});
onBeforeUnmount(() => {
  if (miniMapTimer) clearTimeout(miniMapTimer);
  window.removeEventListener('resize', onResize);
  document.removeEventListener('fullscreenchange', onFullscreen);
  document.body.classList.remove('flying');
});
</script>

<template>
  <main id="flight-app" data-screen-label="成都市区低空">
    <div id="globe" ref="globe" aria-label="三维飞行地图" @pointerdown="onGlobePointerDown"></div>
    <div class="vignette" aria-hidden="true"></div>
    <header class="topbar">
      <a class="brand" href="./" aria-label="低空空域数字孪生培训首页"><span class="brand-mark">成</span><span>成都市区<small>低空空域数字孪生培训</small></span></a>
      <div class="location-heading"><span class="eyebrow">当前空域 · {{ region.area }}</span><strong>{{ region.name }}</strong></div>
      <div class="top-actions">
        <span class="status-label" role="status" :data-state="statusKind">{{ statusText }}</span>
        <button class="icon-button" type="button" aria-label="打开操作说明" title="操作说明 H" @click="showHelp">?</button>
        <button class="icon-button" type="button" :aria-label="fullscreenLabel" title="全屏" @click="toggleFullscreen">⛶</button>
      </div>
    </header>

    <aside class="mission-panel glass ops-panel gov-card" aria-label="课目设置">
      <header class="gov-card-hd"><h2>课目设置</h2><span>市区低空</span></header>
      <div class="gov-card-bd">
        <h1>{{ course.title }}</h1>
        <p class="muted intro">{{ course.objective }}</p>
        <label class="field-label" for="region-select">出发空域 <span>空中接入</span></label>
        <select id="region-select" :value="flight.region" @change="onRegionChange">
          <option value="tianfu">天府广场 · 中心城区</option>
          <option value="jingrong">金融城 · 南部新区</option>
          <option value="jinjiang">锦江走廊 · 沿江</option>
        </select>
        <div class="aircraft-info">
          <svg class="aircraft-symbol" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 3l11 23-11-6-11 6z"/></svg>
          <div><strong>双发喷气式战斗机</strong><span>监管对象 · 外部视角模型</span></div>
          <span class="tag">在册</span>
        </div>
        <div class="flight-specs">
          <div><span>最低海拔</span><strong>{{ course.minAltitude.toLocaleString() }} <small>m</small></strong></div>
          <div><span>最低离地</span><strong>{{ course.minAgl }} <small>m</small></strong></div>
        </div>
        <label class="toggle-row" for="assist"><span>辅助稳定<small>松开操纵后逐渐回正</small></span><input id="assist" type="checkbox" :checked="flight.assist" @change="onAssistChange"></label>
        <button class="primary-button" type="button" :disabled="!session.ready" @click="start"><span>{{ startLabel }}</span></button>
        <div class="loading-status" role="status">{{ loadStatus }}</div>
      </div>
    </aside>

    <section class="hud" aria-label="实时飞行仪表">
      <div class="heading">
        <span class="eyebrow">航向</span>
        <strong>{{ String(headingDeg).padStart(3, '0') }}</strong>
        <div class="heading-ruler" aria-hidden="true"><span>{{ headingLeft }}</span><i></i><span>{{ headingCardinal }}</span><i></i><span>{{ headingRight }}</span></div>
      </div>
      <div class="flight-tapes">
        <div class="tape speed"><span>空速 <small>km/h</small></span><strong>{{ speedKmh }}</strong><div class="tape-lines" aria-hidden="true"></div><small>M {{ mach }}</small></div>
        <div class="attitude" aria-label="姿态仪">
          <div class="pitch-ladder" :style="pitchLadderStyle"><div>20 <i></i> 20</div><div>10 <i></i> 10</div><div class="horizon-line">0 <i></i> 0</div><div>10 <i></i> 10</div></div>
          <div class="flight-reticle" aria-hidden="true"><i></i><b></b><i></i></div>
        </div>
        <div class="tape altitude"><span>海拔 <small>m</small></span><strong>{{ Math.round(flight.altitude) }}</strong><div class="tape-lines" aria-hidden="true"></div><small>{{ flight.verticalSpeed >= 0 ? '↑' : '↓' }} {{ Math.abs(flight.verticalSpeed).toFixed(0) }} m/s</small></div>
      </div>
      <div class="hud-warning" role="status">{{ hudWarning }}</div>
    </section>

    <aside class="telemetry glass ops-panel gov-card" aria-label="飞行遥测">
      <header class="gov-card-hd"><h2>飞行遥测</h2><span class="live-mark" :data-state="dataState">{{ dataState }}</span></header>
      <div class="gov-card-bd">
        <dl>
          <div><dt>离地高度</dt><dd>{{ agl === null ? '—' : Math.round(agl) }} <small>m</small></dd></div>
          <div><dt>飞行距离</dt><dd>{{ (flight.distance / 1000).toFixed(2) }} <small>km</small></dd></div>
          <div><dt>飞行时间</dt><dd>{{ fmtTime(flight.elapsed) }}</dd></div>
        </dl>
        <div class="throttle-heading"><label for="throttle">油门</label><strong>{{ Math.round(flight.throttle * 100) }}%</strong></div>
        <input id="throttle" aria-label="油门百分比" type="range" min="0" max="100" :value="Math.round(flight.throttle * 100)" @input="onThrottleInput">
        <div class="throttle-caption"><span>慢车</span><span>军用</span></div>
      </div>
    </aside>

    <aside class="navigation glass ops-panel gov-card" aria-label="态势导航">
      <header class="gov-card-hd"><h2>态势导航</h2><button class="text-button" type="button" :aria-pressed="showTrack" @click="toggleTrack">航迹 {{ showTrack ? '开' : '关' }}</button></header>
      <div class="gov-card-bd">
      <div class="mini-map" ref="miniMap">
        <div id="map-tiles" :style="tileLayerStyle">
          <img v-for="tile in mapTiles" :key="`${tile.tx}:${tile.ty}`" alt="" draggable="false" decoding="async" :src="tile.src" :style="{ left: tile.left, top: tile.top }" @error="hideTile">
        </div>
        <canvas id="track-canvas" ref="trackCanvas" width="480" height="300" aria-label="已飞行航迹"></canvas>
        <span class="north-label">N ↑</span>
        <div class="mini-plane" aria-hidden="true" :style="planeStyle">▲</div>
        <span class="map-scale" :style="{ width: mapScaleWidth }">5 km</span>
      </div>
      <div class="coordinates"><span>{{ coordinates }}</span><span>WGS84</span></div>
      </div>
    </aside>

    <div class="bottom-bar">
      <div class="view-controls glass" role="group" aria-label="飞行视角">
        <button v-for="item in VIEWS" :key="item.id" type="button" :class="{ active: session.view === item.id }" :aria-pressed="session.view === item.id" @click="setView(item.id)"><span>{{ item.no }}</span> {{ item.label }}</button>
      </div>
      <div class="key-hints"><span><kbd>W</kbd><kbd>S</kbd> 俯仰</span><span><kbd>A</kbd><kbd>D</kbd> 滚转</span><span><kbd>Q</kbd><kbd>E</kbd> 转向</span><span><kbd>空格</kbd> 暂停</span></div>
      <div class="session-controls">
        <button class="secondary-button" type="button" :disabled="!session.started || flight.crashed || !session.ready" @click="togglePause">{{ session.running ? '暂停' : '继续' }}</button>
        <button class="secondary-button" type="button" @click="reset()">重新开始</button>
        <button class="secondary-button" type="button" :disabled="track.length < 2" @click="showReview">课目讲评</button>
      </div>
    </div>
    <div class="attribution"><span>CesiumJS</span><a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9" target="_blank" rel="noreferrer">影像 © Esri / Maxar / Earthstar Geographics</a><span>地形 © Esri</span></div>
    <div class="touch-controls" aria-label="触屏操控">
      <div class="joystick" ref="joystick" role="group" aria-label="拖动控制俯仰与滚转" @pointerdown="onJoystickDown" @pointermove="onJoystickMove" @pointerup="onJoystickEnd" @pointercancel="onJoystickEnd" @lostpointercapture="onJoystickEnd"><span id="joystick-knob" :style="{ transform: knobTransform }"></span></div>
      <div class="pedals">
        <button type="button" aria-label="向左转向" @pointerdown="onYaw(-1, $event)" @pointerup="onYawEnd" @pointercancel="onYawEnd" @lostpointercapture="onYawEnd">Q</button>
        <button type="button" aria-label="向右转向" @pointerdown="onYaw(1, $event)" @pointerup="onYawEnd" @pointercancel="onYawEnd" @lostpointercapture="onYawEnd">E</button>
      </div>
    </div>
    <div class="toast" role="status" :hidden="!session.message">{{ session.message }}</div>
    <div class="fatal glass ops-panel gov-card" role="alert" :hidden="!session.error">
      <header class="gov-card-hd"><h2>系统提示</h2></header>
      <div class="gov-card-bd">
        <h1>暂时无法进入空域</h1>
        <p class="muted">{{ session.error }}</p>
        <button class="primary-button" type="button" @click="connect">重新连接</button>
      </div>
    </div>

    <dialog ref="helpDialog" @close="closeHelp">
      <div class="dialog-heading"><span class="eyebrow">操作手册</span><button class="icon-button" type="button" aria-label="关闭操作说明" @click="closeHelp">×</button></div>
      <h2>把天空交给你。</h2>
      <p>从空中开始，轻推操纵，在成都市区低空飞行。首版采用易上手的轻量飞行模型。</p>
      <div class="help-grid">
        <span><kbd>W</kbd> / <kbd>S</kbd></span><span>抬头 / 低头</span>
        <span><kbd>A</kbd> / <kbd>D</kbd></span><span>向左 / 向右滚转</span>
        <span><kbd>Q</kbd> / <kbd>E</kbd></span><span>方向舵左 / 右</span>
        <span><kbd>+</kbd> / <kbd>−</kbd></span><span>增加 / 减少油门</span>
        <span><kbd>空格</kbd></span><span>暂停 / 继续</span>
        <span><kbd>V</kbd></span><span>切换视角</span>
        <span><kbd>R</kbd></span><span>返回起始位置</span>
        <span><kbd>H</kbd></span><span>显示操作说明</span>
      </div>
      <p class="muted">自由观察会暂停飞行：拖动绕飞机旋转，滚轮靠近或远离飞机。触屏使用左下摇杆与方向按钮。低速会下沉，碰撞地形后可重新开始。地图需要网络连接。</p>
      <button class="primary-button" type="button" @click="closeHelp">明白了</button>
    </dialog>
    <dialog ref="reviewDialog" class="review-dialog" @close="closeReview">
      <header class="review-hd">
        <div>
          <span class="eyebrow">课目讲评</span>
          <h2>{{ course.title }}</h2>
        </div>
        <button class="icon-button" type="button" aria-label="关闭航迹记录" @click="closeReview">×</button>
      </header>
      <div class="review-verdict" :data-passed="verdict.passed">
        <strong>{{ verdict.passed ? '课目合格' : '课目不合格' }}</strong>
        <ul>
          <li v-for="reason in verdict.reasons" :key="reason">{{ reason }}</li>
        </ul>
      </div>
      <div class="review-kpis">
        <div><span>飞行时间</span><strong>{{ fmtTime(flight.elapsed) }}</strong></div>
        <div><span>飞行距离</span><strong>{{ (flight.distance / 1000).toFixed(2) }} km</strong></div>
        <div><span>最低海拔</span><strong>{{ Math.round(verdict.minAltitudeSeen) }} m</strong></div>
      </div>
      <div class="review-map-wrap">
        <canvas id="review-map" ref="reviewMap" width="900" height="440" aria-label="航迹卫星地图"></canvas>
        <ul class="review-legend">
          <li><i class="leg-start"></i>起点</li>
          <li><i class="leg-end"></i>终点</li>
          <li><i class="leg-path"></i>航迹</li>
        </ul>
      </div>
      <p class="review-note">底图为 ArcGIS 卫星影像。合格条件：未触地、海拔与离地不低于课目要求、航程达到最低距离。</p>
      <div class="review-actions">
        <button class="primary-button" type="button" @click="exportTrack">导出航迹 GeoJSON</button>
      </div>
    </dialog>
  </main>
</template>
