<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue';
import type { Course, CourseVerdict, TrackPoint } from '../../engine/flight';
import { reviewMap } from '../../engine/trackMap';

type MetricId = 'altitude' | 'agl' | 'speed';

const props = defineProps<{ course: Course; verdict: CourseVerdict; track: readonly TrackPoint[] }>();
const emit = defineEmits<{ close: []; export: [] }>();

const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const missingTile = shallowRef(false);
const loaded = shallowRef(0);
const metric = shallowRef<MetricId>('altitude');
const playing = shallowRef(false);
const playRate = shallowRef<1 | 2>(1);
const streetsUrl = `${import.meta.env.BASE_URL}assets/chengdu-streets.webp`;
const map = computed(() => reviewMap(props.track));
const path = computed(() => map.value.line.map(pt => `${pt.x.toFixed(2)},${pt.y.toFixed(2)}`).join(' '));
const last = computed(() => props.track.length - 1);
const duration = computed(() => props.track[last.value].elapsed ?? 0);
const time = shallowRef(duration.value);
const hasAgl = computed(() => props.track.some(p => typeof p.agl === 'number' && Number.isFinite(p.agl)));
const hasSpeed = computed(() => props.track.some(p => typeof p.speed === 'number' && Number.isFinite(p.speed)));

let raf = 0;
let lastFrame = 0;

function stopPlayback() {
  playing.value = false;
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
}
function closeModal() {
  stopPlayback();
  dialog.value?.close();
  emit('close');
}
function togglePlayback() {
  if (playing.value) { stopPlayback(); return; }
  if (duration.value <= 0) return;
  if (time.value >= duration.value - 0.05) time.value = 0;
  playing.value = true;
  lastFrame = performance.now();
  const tick = (now: number) => {
    if (!playing.value) return;
    const dt = Math.min((now - lastFrame) / 1000, 0.1);
    lastFrame = now;
    const next = time.value + dt * playRate.value;
    if (next >= duration.value) {
      time.value = duration.value;
      stopPlayback();
      return;
    }
    time.value = next;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}
function toggleRate() {
  playRate.value = playRate.value === 1 ? 2 : 1;
}

const selected = computed(() => {
  // 长航迹会被稀疏采样，时间轴按实际记录时刻定位，不把点号当成秒数。
  const next = props.track.findIndex(p => (p.elapsed ?? 0) >= time.value);
  if (next < 0) return last.value;
  if (!next) return 0;
  return time.value * 2 < (props.track[next].elapsed ?? 0) + (props.track[next - 1].elapsed ?? 0) ? next - 1 : next;
});
const point = computed(() => props.track[selected.value]);

// 在航迹地图上标出低于最低海拔或最低离地的越限线段
const violationSegments = computed(() => {
  const segs: string[] = [];
  const line = map.value.line;
  for (let i = 1; i < props.track.length; i++) {
    const a = props.track[i - 1], b = props.track[i];
    const bad = (p: TrackPoint) => p.altitude < props.course.minAltitude || (typeof p.agl === 'number' && p.agl < props.course.minAgl);
    if (bad(a) || bad(b)) {
      segs.push(`${line[i - 1].x.toFixed(1)},${line[i - 1].y.toFixed(1)} ${line[i].x.toFixed(1)},${line[i].y.toFixed(1)}`);
    }
  }
  return segs;
});

const metricMeta = computed(() => {
  if (metric.value === 'agl') {
    return {
      title: '离地回看', unit: 'm', limitLabel: `最低要求 ${props.course.minAgl} m`,
      limitValue: props.course.minAgl,
      read: (p: TrackPoint) => (typeof p.agl === 'number' && Number.isFinite(p.agl) ? p.agl : props.course.minAgl),
    };
  }
  if (metric.value === 'speed') {
    return {
      title: '空速回看', unit: 'km/h', limitLabel: '低速警戒 306 km/h',
      limitValue: 306,
      read: (p: TrackPoint) => (typeof p.speed === 'number' && Number.isFinite(p.speed) ? p.speed * 3.6 : 576),
    };
  }
  return {
    title: '海拔回看', unit: 'm', limitLabel: `最低要求 ${props.course.minAltitude} m`,
    limitValue: props.course.minAltitude,
    read: (p: TrackPoint) => p.altitude,
  };
});

const currentVal = computed(() => Math.round(metricMeta.value.read(point.value)));
const delta = computed(() => Math.round(metricMeta.value.read(point.value) - metricMeta.value.limitValue));

const profile = computed(() => {
  const meta = metricMeta.value;
  const values = props.track.map(p => meta.read(p));
  const minVal = Math.min(meta.limitValue, ...values);
  const maxVal = Math.max(minVal + 1, ...values, meta.limitValue);
  const pad = Math.max(24, (maxVal - minVal) * 0.16);
  const floor = Math.floor(minVal - pad * 0.65);
  const ceiling = Math.ceil(maxVal + pad);
  const y = (val: number) => 82 - (val - floor) / (ceiling - floor) * 66;
  const span = duration.value || 1;
  const samples = props.track.map((p, i) => ({ x: 10 + (p.elapsed ?? 0) / span * 880, y: y(values[i]) }));
  const line = samples.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const firstX = samples[0]?.x ?? 10;
  const lastX = samples[samples.length - 1]?.x ?? 890;
  const area = `${firstX.toFixed(1)},92 ${line} ${lastX.toFixed(1)},92`;
  return {
    samples,
    limit: y(meta.limitValue),
    path: line,
    area,
    ceiling: Math.round(maxVal),
    floor: Math.round(minVal),
  };
});

function onTileError(event: Event) {
  missingTile.value = true;
  (event.target as SVGImageElement).style.display = 'none';
}
function fmtTime(t: number) {
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
}
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(stopPlayback);
</script>

<template>
  <dialog ref="dialog" class="review-dialog" aria-labelledby="review-title" @close="stopPlayback(); $emit('close')">
    <header class="review-hd">
      <div>
        <span class="eyebrow">课目讲评</span>
        <h2 id="review-title">{{ course.title }}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="关闭航迹记录" @click="closeModal">×</button>
    </header>

    <div class="review-body">
      <div class="review-verdict" :data-passed="verdict.passed">
        <span class="verdict-icon" aria-hidden="true">
          <svg v-if="verdict.passed" viewBox="0 0 20 20"><path d="M4.5 10.5 8.2 14.2 15.5 6.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <svg v-else viewBox="0 0 20 20"><path d="M6 6l8 8m0-8-8 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
        </span>
        <div class="verdict-copy">
          <strong>{{ verdict.passed ? '课目合格' : '课目不合格' }}</strong>
          <span>{{ verdict.reasons.join(' · ') }}</span>
        </div>
      </div>

      <div class="review-kpis">
        <div>
          <span>飞行时间</span>
          <strong>{{ fmtTime(duration) }}</strong>
        </div>
        <div :class="{ 'kpi-warn': verdict.distance < course.minDistance }">
          <span>飞行距离</span>
          <strong>{{ (verdict.distance / 1000).toFixed(2) }} km</strong>
          <small>要求 ≥ {{ course.minDistance / 1000 }} km</small>
        </div>
        <div :class="{ 'kpi-warn': verdict.minAltitudeSeen < course.minAltitude }">
          <span>最低海拔</span>
          <strong>{{ Math.round(verdict.minAltitudeSeen) }} m</strong>
          <small>要求 ≥ {{ course.minAltitude }} m</small>
        </div>
        <div :class="{ 'kpi-warn': verdict.minAglSeen !== null && verdict.minAglSeen < course.minAgl }">
          <span>最低离地</span>
          <strong>{{ verdict.minAglSeen === null ? '—' : Math.round(verdict.minAglSeen) + ' m' }}</strong>
          <small>要求 ≥ {{ course.minAgl }} m</small>
        </div>
      </div>

      <div class="review-map-wrap">
        <svg id="review-map" :viewBox="`0 0 ${map.width} ${map.height}`" role="img" aria-label="航迹卫星地图">
          <image v-if="loaded < map.tiles.length" :href="streetsUrl" v-bind="map.streets" preserveAspectRatio="none"/>
          <image v-for="tile in map.tiles" :key="tile.src" :href="tile.src" :x="tile.x" :y="tile.y"
            :width="map.size + 0.5" :height="map.size + 0.5" @error="onTileError" @load="loaded++"/>
          <rect width="100%" height="100%" fill="#071220" opacity=".24"/>
          <polyline :points="path" stroke="#0c131d" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity=".84"/>
          <polyline :points="path" stroke="#e6ae53" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
          <polyline v-for="(seg, idx) in violationSegments" :key="idx" :points="seg" stroke="#e47c74" stroke-width="5" stroke-linecap="round" fill="none"/>
          <circle :cx="map.line[0].x" :cy="map.line[0].y" r="8.5" fill="#58c9a5" stroke="#0d131d" stroke-width="3"/>
          <circle :cx="map.line[last].x" :cy="map.line[last].y" r="8.5" fill="#e47c74" stroke="#0d131d" stroke-width="3"/>
          <circle :cx="map.line[selected].x" :cy="map.line[selected].y" r="15" fill="rgba(230, 174, 83, 0.2)" stroke="#f2c574" stroke-width="3"/>
          <circle :cx="map.line[selected].x" :cy="map.line[selected].y" r="4.5" fill="#eef2f7"/>
        </svg>
        <ul class="review-legend">
          <li><i class="leg-start"></i>起点</li>
          <li><i class="leg-end"></i>终点</li>
          <li v-if="violationSegments.length"><i class="leg-warn"></i>越限段</li>
        </ul>
        <span class="scale" :style="{ width: map.scale / map.width * 100 + '%' }">{{ map.label }}</span>
        <span class="north">N ↑</span>
      </div>

      <div class="profile">
        <div class="profile-head">
          <label for="review-time">
            {{ metricMeta.title }}
            <strong>{{ fmtTime(point.elapsed ?? 0) }} · {{ currentVal }} {{ metricMeta.unit }}</strong>
            <em class="alt-delta" :class="{ below: delta < 0 }">{{ delta >= 0 ? '+' : '' }}{{ delta }} {{ metricMeta.unit }}</em>
          </label>
          <div class="profile-tools">
            <div class="metric-tabs" role="group" aria-label="曲线指标">
              <button type="button" :aria-pressed="metric === 'altitude'" @click="metric = 'altitude'">海拔</button>
              <button v-if="hasAgl" type="button" :aria-pressed="metric === 'agl'" @click="metric = 'agl'">离地</button>
              <button v-if="hasSpeed" type="button" :aria-pressed="metric === 'speed'" @click="metric = 'speed'">空速</button>
            </div>
            <button type="button" class="play-btn" :aria-pressed="playing" :disabled="duration <= 0" @click="togglePlayback">
              {{ playing ? '暂停' : '回放' }}
            </button>
            <button type="button" class="rate-btn" :disabled="duration <= 0" title="切换回放倍速" @click="toggleRate">{{ playRate }}×</button>
          </div>
        </div>
        <div class="plot">
          <span class="plot-axis top">{{ profile.ceiling }} {{ metricMeta.unit }}</span>
          <span class="plot-axis bottom">{{ profile.floor }} {{ metricMeta.unit }}</span>
          <span class="plot-limit-badge">{{ metricMeta.limitLabel }}</span>
          <svg viewBox="0 0 900 92" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="alt-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#e6ae53" stop-opacity=".24"/>
                <stop offset="100%" stop-color="#e6ae53" stop-opacity=".01"/>
              </linearGradient>
            </defs>
            <path d="M0 24h900M0 56h900" stroke="rgba(216, 226, 238, 0.08)" stroke-width="1" vector-effect="non-scaling-stroke"/>
            <polygon :points="profile.area" fill="url(#alt-fill)"/>
            <path :d="`M0 ${profile.limit}h900`" stroke="#e47c74" stroke-width="1.25" stroke-dasharray="6 5" vector-effect="non-scaling-stroke"/>
            <polyline :points="profile.path" fill="none" stroke="#e6ae53" stroke-width="2.2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
            <path :d="`M${profile.samples[selected].x} 0v92`" stroke="rgba(238, 242, 247, 0.8)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
          </svg>
          <i class="profile-point" :style="{ left: profile.samples[selected].x / 9 + '%', top: profile.samples[selected].y / 92 * 100 + '%' }"></i>
          <input id="review-time" v-model.number="time" type="range" min="0" :max="duration" step="any"
            :aria-valuetext="`${fmtTime(point.elapsed ?? 0)}，${metricMeta.title} ${currentVal} ${metricMeta.unit}`"
            @pointerdown="stopPlayback">
        </div>
        <div class="plot-times" aria-hidden="true">
          <span>00:00</span>
          <span>拖动曲线或点击回放定位航迹</span>
          <span>{{ fmtTime(duration) }}</span>
        </div>
      </div>

      <footer class="review-footer">
        <div class="review-meta">
          <p class="review-note">离地高度未知的时段不参与离地判定。</p>
          <p class="review-source">{{ missingTile ? '部分影像未加载' : loaded < map.tiles.length ? '影像加载中' : '卫星影像' }} © Esri
            <span v-if="loaded < map.tiles.length"> · OpenFreeMap © OpenMapTiles © OpenStreetMap</span>
          </p>
        </div>
        <div class="review-actions">
          <button class="secondary-button review-close-btn" type="button" @click="closeModal">返回飞行</button>
          <button class="primary-button review-export-btn" type="button" @click="$emit('export')">
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 15.5h12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            导出航迹 GeoJSON
          </button>
        </div>
      </footer>
    </div>
  </dialog>
</template>
