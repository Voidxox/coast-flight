<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { COURSES, DEG, REGIONS, clamp, evaluateCourse, trackGeoJSON, type FlightView } from '../../engine/flight';
import { STREETS, mercator } from '../../engine/trackMap';
import FlightReview from './FlightReview.vue';
import CourseBriefing from './CourseBriefing.vue';
import FlightInstruments from './FlightInstruments.vue';
import { useFlightSimulator } from '../../composables/useFlightSimulator';

const VIEWS: { id: FlightView; no: string; label: string }[] = [
  { id: 'chase', no: '01', label: '追尾' },
  { id: 'cockpit', no: '02', label: '第一人称' },
  { id: 'orbit', no: '03', label: '自由观察' },
];

const globe = useTemplateRef<HTMLElement>('globe');
const {
  flight, track, session, pressed, progress, helpOpen, reviewOpen,
  start, togglePause, reset, setView, setWeather, toggleGuides, toggleMute,
  setThrottle, setAssist, setTouch, showHelp, showReview, connect, notify,
} = useFlightSimulator(globe);

const showTrack = ref(true);
const headingUp = ref(false);
const streetsUrl = `${import.meta.env.BASE_URL}assets/chengdu-streets.webp`;
const mapTiles = ref<{ tx: number; ty: number; src: string; left: string; top: string }[]>([]);
const tileLayerStyle = ref({ transform: 'translate(0px, 0px)' });
const streetsStyle = ref({ left: '0px', top: '0px', width: '0px', height: '0px' });
const mapScaleWidth = ref('55px');
const knobTransform = ref('none');
const fullscreenLabel = ref('进入全屏');
const helpDialog = useTemplateRef<HTMLDialogElement>('helpDialog');
const miniMap = useTemplateRef<HTMLElement>('miniMap');
const trackCanvas = useTemplateRef<HTMLCanvasElement>('trackCanvas');
const joystick = useTemplateRef<HTMLElement>('joystick');
let tileCacheKey = '';
let pointerId: number | null = null;
let miniMapTimer = 0;
let lastMiniMap = 0;

const briefing = computed(() => !session.started && session.view === 'chase');
const region = computed(() => REGIONS[flight.value.region]);
const course = computed(() => COURSES[flight.value.region]);
const verdict = computed(() => evaluateCourse(course.value, {
  crashed: flight.value.crashed, distance: flight.value.distance,
  minAltitudeSeen: session.minAltitudeSeen, minAglSeen: session.minAglSeen,
  altitudeViolated: session.altitudeViolated, aglViolated: session.aglViolated,
}));
const statusText = computed(() => {
  if (session.error) return '连接中断';
  if (flight.value.crashed) return '课目中止';
  if (!session.ready) return '正在加载场景';
  if (session.started && !session.running) return '已暂停';
  if (session.ground === null) return '地形加载中';
  if (!session.imageryReady) return '卫星影像加载中';
  return session.running ? '课目进行中' : '场景就绪';
});
const mapStageStyle = computed(() => ({
  transform: headingUp.value ? `rotate(${-flight.value.heading / DEG}deg)` : 'none',
}));
const planeStyle = computed(() => ({
  transform: `translate(-50%, -50%) rotate(${headingUp.value ? 0 : flight.value.heading / DEG}deg)`,
}));
const coordinates = computed(() => `${flight.value.lat.toFixed(4)}° N / ${flight.value.lon.toFixed(4)}° E`);

function closeHelp() { helpOpen.value = false; }
function toggleHeadingUp() { headingUp.value = !headingUp.value; }

// 小地图用图层平移代替每帧改 9 张瓦片 left/top，并内嵌本地街区底图作为加载/离线托底。
function updateMiniMap() {
  const container = miniMap.value;
  if (!container || !session.started || !container.clientWidth) return;
  const width = container.clientWidth || 240, height = container.clientHeight || 153, z = 13;
  const center = mercator(flight.value.lon, flight.value.lat, z);
  const tx = Math.floor(center.x / 256), ty = Math.floor(center.y / 256), cache = `${tx}:${ty}`;
  tileLayerStyle.value = {
    transform: `translate(${width / 2 - (center.x - tx * 256)}px, ${height / 2 - (center.y - ty * 256)}px)`,
  };
  if (cache !== tileCacheKey) {
    tileCacheKey = cache;
    const nw = mercator(STREETS.west, STREETS.north, z);
    const se = mercator(STREETS.east, STREETS.south, z);
    streetsStyle.value = {
      left: `${nw.x - tx * 256}px`,
      top: `${nw.y - ty * 256}px`,
      width: `${se.x - nw.x}px`,
      height: `${se.y - nw.y}px`,
    };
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
      const coords: [number, number][] = [];
      for (let i = 0; i < points.length; i += stride) {
        const m = mercator(points[i].lon, points[i].lat, z);
        coords.push([m.x - center.x + width / 2, m.y - center.y + height / 2]);
      }
      if ((points.length - 1) % stride !== 0) {
        const last = points[points.length - 1];
        const m = mercator(last.lon, last.lat, z);
        coords.push([m.x - center.x + width / 2, m.y - center.y + height / 2]);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const trace = () => {
        ctx.beginPath();
        coords.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      };
      ctx.strokeStyle = 'rgba(10, 16, 25, 0.72)'; ctx.lineWidth = 4; trace(); ctx.stroke();
      ctx.strokeStyle = '#e6ae53'; ctx.lineWidth = 2; trace(); ctx.stroke();
      ctx.fillStyle = '#58c9a5';
      ctx.beginPath();
      ctx.arc(coords[0][0], coords[0][1], 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  mapScaleWidth.value = `${1000 / (40075016.686 * Math.cos(flight.value.lat * DEG) / (256 * 2 ** z))}px`;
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
function onControlClick(event: MouseEvent) {
  // 指针选课或调节油门后，空格继续控制会话。键盘 Tab 聚焦时保留控件的原生操作。
  const active = document.activeElement;
  if (event.detail && active instanceof HTMLElement && active.matches('button, input') && !active.closest('dialog')) active.blur();
}

watch(() => session.started, started => {
  if (started) updateMiniMapNow();
  else onJoystickEnd();
}, { flush: 'post' });
watch(helpOpen, open => {
  const dialog = helpDialog.value;
  if (!dialog) return;
  if (open && !dialog.open) dialog.showModal();
  if (!open && dialog.open) dialog.close();
});
watch([() => flight.value.lon, () => flight.value.lat, () => track.value.length, showTrack], scheduleMiniMap);

function onResize() { tileCacheKey = ''; updateMiniMapNow(); }
function onFullscreen() { fullscreenLabel.value = document.fullscreenElement ? '退出全屏' : '进入全屏'; }

onMounted(() => {
  window.addEventListener('resize', onResize);
  document.addEventListener('fullscreenchange', onFullscreen);
});
onBeforeUnmount(() => {
  if (miniMapTimer) clearTimeout(miniMapTimer);
  window.removeEventListener('resize', onResize);
  document.removeEventListener('fullscreenchange', onFullscreen);
});
</script>

<template>
  <main id="flight-app" data-screen-label="成都市区低空" :class="{ selecting: briefing }" @click.capture="onControlClick">
    <div id="globe" ref="globe" aria-label="三维飞行地图" @pointerdown="onGlobePointerDown"></div>
    <div class="vignette" aria-hidden="true"></div>
    <header class="topbar">
      <div class="brand">
        <img src="/flight.svg" width="43" height="34" alt="">
        <strong>COAST FLIGHT</strong>
        <span>{{ briefing ? '成都低空预演' : region.name }}</span>
      </div>
      <div class="top-actions">
        <span class="status-label" role="status" :class="{ active: session.ready && session.imageryReady && session.ground !== null && (!session.started || session.running) }">{{ statusText }}</span>
        <button v-if="session.started" class="icon-button" :class="{ active: session.guides }" type="button"
          :aria-pressed="session.guides" aria-label="空间引导" title="空间引导与地标 G" @click="toggleGuides">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3m0 12v3M3 12h3m12 0h3"/><circle cx="12" cy="12" r="5"/></svg>
        </button>
        <button class="icon-button" :class="{ active: !session.muted }" type="button"
          :aria-pressed="!session.muted" :aria-label="session.muted ? '开启音效' : '静音'" :title="session.muted ? '开启音效 M' : '静音 M'" @click="toggleMute">
          <svg v-if="!session.muted" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 6 6.5 9.5H3v5h3.5L11 18V6Zm4.5 2.8a4.5 4.5 0 0 1 0 6.4m2.8-9.2a8.5 8.5 0 0 1 0 12"/></svg>
          <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M11 6 6.5 9.5H3v5h3.5L11 18V6Zm5 4 5 5m0-5-5 5"/></svg>
        </button>
        <button class="help-button" type="button" aria-label="打开操作说明" title="操作说明 H" @click="showHelp">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M8 15h8"/></svg>
          <span>操作说明</span>
        </button>
        <button class="icon-button" type="button" :aria-label="fullscreenLabel" :title="fullscreenLabel" @click="toggleFullscreen">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path v-if="fullscreenLabel === '进入全屏'" d="M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5"/>
            <path v-else d="M9 4v5H4m11-5v5h5M4 15h5v5m6 0v-5h5"/>
          </svg>
        </button>
      </div>
    </header>

    <CourseBriefing v-if="briefing" :region="flight.region" :ready="session.ready" :assist="flight.assist"
      :weather="session.weather" :progress="progress"
      @select="reset" @assist="setAssist" @weather="setWeather" @start="start" @orbit="setView('orbit')"/>
    <FlightInstruments v-if="session.started" :flight="flight" :ground="session.ground" :running="session.running"
      :orbit="session.view === 'orbit'" @throttle="setThrottle"/>

    <aside v-show="session.started" class="navigation glass" aria-label="态势导航">
      <header><strong>航迹地图</strong><button class="text-button" type="button" :aria-pressed="showTrack" @click="toggleTrack">航迹 {{ showTrack ? '开' : '关' }}</button></header>
      <div class="mini-map" ref="miniMap">
        <div class="mini-map-stage" :style="mapStageStyle">
          <div id="map-tiles" :style="tileLayerStyle">
            <img class="map-streets" :src="streetsUrl" :style="streetsStyle" alt="" draggable="false">
            <img v-for="tile in mapTiles" :key="`${tile.tx}:${tile.ty}`" alt="" draggable="false" decoding="async" :src="tile.src" :style="{ left: tile.left, top: tile.top }" @error="hideTile">
          </div>
          <canvas id="track-canvas" ref="trackCanvas" width="480" height="300" aria-label="已飞行航迹"></canvas>
        </div>
        <span class="north-label" role="button" tabindex="0" :title="headingUp ? '切换为北向上' : '切换为机头向上'"
          @click="toggleHeadingUp" @keydown.enter.prevent="toggleHeadingUp">{{ headingUp ? 'HDG ↑' : 'N ↑' }}</span>
        <div class="mini-plane" aria-hidden="true" :style="planeStyle">
          <svg viewBox="0 0 24 24">
            <path d="M12 2.5 14.3 10l6.2 3.2v1.9l-6.2-1.4v4.4l2.4 1.8v1.4L12 20l-4.7 1.3v-1.4l2.4-1.8v-4.4l-6.2 1.4v-1.9L9.7 10 12 2.5Z" fill="currentColor" stroke="#0d131d" stroke-width="1" stroke-linejoin="round"/>
          </svg>
        </div>
        <span class="map-scale" :style="{ width: mapScaleWidth }">1 km</span>
      </div>
      <div class="coordinates"><span>{{ coordinates }}</span><span>WGS84</span></div>
    </aside>

    <div v-if="!briefing" class="bottom-bar">
      <div class="view-controls glass" role="group" aria-label="飞行视角">
        <button v-for="item in VIEWS" :key="item.id" type="button" :class="{ active: session.view === item.id }" :aria-pressed="session.view === item.id" @click="setView(item.id)"><span>{{ item.no }}</span> {{ item.label }}</button>
      </div>
      <div v-if="!session.started && session.view === 'orbit'" class="key-hints">拖动旋转 · 滚轮或双指缩放</div>
      <div v-if="session.started && session.view !== 'orbit'" class="key-hints">
        <span><kbd :class="{ active: pressed.KeyW || pressed.ArrowUp }">W</kbd><kbd :class="{ active: pressed.KeyS || pressed.ArrowDown }">S</kbd> 俯仰</span>
        <span><kbd :class="{ active: pressed.KeyA || pressed.ArrowLeft }">A</kbd><kbd :class="{ active: pressed.KeyD || pressed.ArrowRight }">D</kbd> 滚转</span>
        <span><kbd :class="{ active: pressed.KeyQ }">Q</kbd><kbd :class="{ active: pressed.KeyE }">E</kbd> 转向</span>
        <span><kbd>空格</kbd> 暂停</span>
      </div>
      <div class="session-controls">
        <button v-if="session.started && !flight.crashed" class="secondary-button" type="button" :disabled="!session.ready" @click="togglePause">{{ session.running ? '暂停' : '继续' }}</button>
        <button v-else class="secondary-button" type="button" :disabled="!session.ready" @click="start">{{ flight.crashed ? '重新开始' : '开始课目' }}</button>
        <button class="secondary-button" type="button" title="返回课目设置 R" @click="reset()">{{ session.started ? '重新选课' : '返回选课' }}</button>
        <button v-if="session.started" class="secondary-button" :class="{ 'review-ready': flight.distance >= course.minDistance && !flight.crashed }" type="button" :disabled="track.length < 2" @click="showReview">课目讲评</button>
      </div>
    </div>
    <a class="attribution" href="https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer" target="_blank" rel="noreferrer">地形 © Esri</a>
    <div v-show="session.running" class="touch-controls" aria-label="触屏操控">
      <div class="joystick" ref="joystick" role="group" aria-label="拖动控制俯仰与滚转" @pointerdown="onJoystickDown" @pointermove="onJoystickMove" @pointerup="onJoystickEnd" @pointercancel="onJoystickEnd" @lostpointercapture="onJoystickEnd"><span id="joystick-knob" :style="{ transform: knobTransform }"></span></div>
      <div class="pedals">
        <button type="button" aria-label="向左转向" @pointerdown="onYaw(-1, $event)" @pointerup="onYawEnd" @pointercancel="onYawEnd" @lostpointercapture="onYawEnd">Q</button>
        <button type="button" aria-label="向右转向" @pointerdown="onYaw(1, $event)" @pointerup="onYawEnd" @pointercancel="onYawEnd" @lostpointercapture="onYawEnd">E</button>
      </div>
    </div>
    <div class="toast" role="status" :hidden="!session.message">{{ session.message }}</div>
    <div class="fatal glass" role="alert" :hidden="!session.error">
      <div class="fatal-badge">SIGNAL LOST</div>
      <h2>暂时无法进入空域</h2>
      <p>{{ session.error }}</p>
      <button class="primary-button" type="button" @click="connect">重新连接</button>
    </div>

    <dialog ref="helpDialog" class="help-dialog" @close="closeHelp">
      <header class="help-hd">
        <div>
          <span class="eyebrow">操作手册</span>
          <h2>成都低空预演 · {{ region.name }}</h2>
        </div>
        <button class="icon-button" type="button" aria-label="关闭操作说明" @click="closeHelp">×</button>
      </header>
      <div class="help-body">
        <p class="help-objective">{{ course.objective }}</p>
        <div class="help-sections">
          <div class="help-group">
            <h3>飞行操纵</h3>
            <ul class="help-list">
              <li><span>抬头 / 低头</span><span class="help-keys"><kbd>W</kbd>/<kbd>S</kbd></span></li>
              <li><span>向左 / 向右滚转</span><span class="help-keys"><kbd>A</kbd>/<kbd>D</kbd></span></li>
              <li><span>方向舵左 / 右</span><span class="help-keys"><kbd>Q</kbd>/<kbd>E</kbd></span></li>
              <li><span>增加 / 减少油门</span><span class="help-keys"><kbd>+</kbd>/<kbd>−</kbd></span></li>
            </ul>
          </div>
          <div class="help-group">
            <h3>视角与辅助</h3>
            <ul class="help-list">
              <li><span>暂停 / 继续</span><span class="help-keys"><kbd>空格</kbd></span></li>
              <li><span>切换视角</span><span class="help-keys"><kbd>V</kbd></span></li>
              <li><span>空间引导 / 音效</span><span class="help-keys"><kbd>G</kbd>/<kbd>M</kbd></span></li>
              <li><span>返回选课 / 帮助</span><span class="help-keys"><kbd>R</kbd>/<kbd>H</kbd></span></li>
            </ul>
          </div>
        </div>
        <p class="help-notes">自由观察会暂停飞行：拖动绕飞机旋转，滚轮靠近或远离飞机。点击小地图右上角可在「北向上 / 机头向上」间切换。触屏使用左下摇杆、方向按钮和油门滑块。卫星影像与地形需联网，离地高度未知时显示「—」。建筑为局部估算模型，不参与碰撞或评分。</p>
        <button class="primary-button" type="button" @click="closeHelp">明白了</button>
      </div>
    </dialog>
    <FlightReview v-if="reviewOpen" :course="course" :verdict="verdict" :track="track"
      @close="reviewOpen = false" @export="exportTrack"/>
  </main>
</template>
