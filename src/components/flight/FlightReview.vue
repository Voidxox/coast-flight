<script setup lang="ts">
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue';
import type { Course, CourseVerdict, TrackPoint } from '../../engine/flight';
import { reviewMap } from '../../engine/trackMap';

const props = defineProps<{ course: Course; verdict: CourseVerdict; track: readonly TrackPoint[] }>();
defineEmits<{ close: []; export: [] }>();

const dialog = useTemplateRef<HTMLDialogElement>('dialog');
const missingTile = shallowRef(false);
const loaded = shallowRef(0);
const streetsUrl = `${import.meta.env.BASE_URL}assets/chengdu-streets.webp`;
const map = computed(() => reviewMap(props.track));
const path = computed(() => map.value.line.map(pt => `${pt.x.toFixed(2)},${pt.y.toFixed(2)}`).join(' '));
const last = computed(() => props.track.length - 1);
const duration = computed(() => props.track[last.value].elapsed ?? 0);
const time = shallowRef(duration.value);
const selected = computed(() => {
  // 长航迹会被稀疏采样，时间轴按实际记录时刻定位，不把点号当成秒数。
  const next = props.track.findIndex(p => (p.elapsed ?? 0) >= time.value);
  if (next < 0) return last.value;
  if (!next) return 0;
  return time.value * 2 < (props.track[next].elapsed ?? 0) + (props.track[next - 1].elapsed ?? 0) ? next - 1 : next;
});
const point = computed(() => props.track[selected.value]);
const profile = computed(() => {
  const altitudes = props.track.map(p => p.altitude);
  const floor = Math.min(props.course.minAltitude, ...altitudes);
  const ceiling = Math.max(floor + 1, ...altitudes, props.course.minAltitude);
  const y = (altitude: number) => 70 - (altitude - floor) / (ceiling - floor) * 58;
  const span = duration.value || 1;
  const samples = props.track.map(p => ({ x: (p.elapsed ?? 0) / span * 900, y: y(p.altitude) }));
  return { samples, limit: y(props.course.minAltitude), path: samples.map(p => `${p.x},${p.y}`).join(' ') };
});
function onTileError(event: Event) {
  missingTile.value = true;
  (event.target as SVGImageElement).style.display = 'none';
}
function fmtTime(t: number) {
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
}
onMounted(() => dialog.value?.showModal());
</script>

<template>
  <dialog ref="dialog" class="review-dialog" aria-labelledby="review-title" @close="$emit('close')">
    <header class="review-hd">
      <div>
        <span class="eyebrow">课目讲评</span>
        <h2 id="review-title">{{ course.title }}</h2>
      </div>
      <button class="icon-button" type="button" aria-label="关闭航迹记录" @click="dialog?.close()">×</button>
    </header>
    <div class="review-verdict" :data-passed="verdict.passed">
      <strong>{{ verdict.passed ? '课目合格' : '课目不合格' }}</strong>
      <span>{{ verdict.reasons.join(' · ') }}</span>
    </div>
    <div class="review-kpis">
      <div><span>飞行时间</span><strong>{{ fmtTime(duration) }}</strong></div>
      <div><span>飞行距离</span><strong>{{ (verdict.distance / 1000).toFixed(2) }} km</strong></div>
      <div><span>最低海拔</span><strong>{{ Math.round(verdict.minAltitudeSeen) }} m</strong></div>
      <div><span>最低离地</span><strong>{{ verdict.minAglSeen === null ? '—' : Math.round(verdict.minAglSeen) + ' m' }}</strong></div>
    </div>
    <div class="review-map-wrap">
      <svg id="review-map" :viewBox="`0 0 ${map.width} ${map.height}`" role="img" aria-label="航迹卫星地图">
        <image v-if="loaded < map.tiles.length" :href="streetsUrl" v-bind="map.streets" preserveAspectRatio="none"/>
        <image v-for="tile in map.tiles" :key="tile.src" :href="tile.src" :x="tile.x" :y="tile.y"
          :width="map.size + 0.5" :height="map.size + 0.5" @error="onTileError" @load="loaded++"/>
        <rect width="100%" height="100%" fill="#081524" opacity=".22"/>
        <polyline :points="path" stroke="#071424" stroke-width="8" stroke-linejoin="round" fill="none"/>
        <polyline :points="path" stroke="#ffc45e" stroke-width="4" stroke-linejoin="round" fill="none"/>
        <circle :cx="map.line[0].x" :cy="map.line[0].y" r="9" fill="#45d8a3" stroke="white" stroke-width="3"/>
        <circle :cx="map.line[last].x" :cy="map.line[last].y" r="9" fill="#ff786b" stroke="white" stroke-width="3"/>
        <circle :cx="map.line[selected].x" :cy="map.line[selected].y" r="16" fill="#ffbd4833" stroke="#ffe199" stroke-width="4"/>
      </svg>
      <ul class="review-legend">
        <li><i class="leg-start"></i>起点</li>
        <li><i class="leg-end"></i>终点</li>
      </ul>
      <span class="scale" :style="{ width: map.scale / map.width * 100 + '%' }">{{ map.label }}</span>
      <span class="north">N ↑</span>
    </div>
    <div class="profile">
      <label for="review-time">海拔回看 <strong>{{ fmtTime(point.elapsed ?? 0) }} · {{ Math.round(point.altitude) }} m</strong></label>
      <span>最低要求 {{ course.minAltitude }} m</span>
      <div class="plot">
        <svg viewBox="0 0 900 82" preserveAspectRatio="none" aria-hidden="true">
          <path :d="`M0 ${profile.limit}h900`" stroke="#ff8277" stroke-width="1.5" stroke-dasharray="8 6"/>
          <polyline :points="profile.path" fill="none" stroke="#ffbd48" stroke-width="3"/>
          <path :d="`M${profile.samples[selected].x} 0v82`" stroke="white" stroke-width="3"/>
        </svg>
        <i class="profile-point" :style="{ left: profile.samples[selected].x / 9 + '%', top: profile.samples[selected].y / 82 * 100 + '%' }"></i>
        <input id="review-time" v-model.number="time" type="range" min="0" :max="duration" step="any"
          :aria-valuetext="`${fmtTime(point.elapsed ?? 0)}，海拔 ${Math.round(point.altitude)} 米`">
      </div>
    </div>
    <p class="review-note">拖动曲线查看对应位置与海拔。离地高度未知的时段不参与离地判定。</p>
    <p class="review-source">{{ missingTile ? '部分影像未加载' : loaded < map.tiles.length ? '影像加载中' : '卫星影像' }} © Esri
      <span v-if="loaded < map.tiles.length"> · OpenFreeMap © OpenMapTiles © OpenStreetMap</span>
    </p>
    <div class="review-actions">
      <button class="primary-button" type="button" @click="$emit('export')">导出航迹 GeoJSON</button>
    </div>
  </dialog>
</template>
