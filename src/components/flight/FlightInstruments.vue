<script setup lang="ts">
import { computed } from 'vue';
import { clamp, COURSES, DEG, type FlightState } from '../../engine/flight';

const props = defineProps<{
  flight: FlightState; ground: number | null; running: boolean; orbit: boolean;
}>();
defineEmits<{ throttle: [percent: number] }>();

const course = computed(() => COURSES[props.flight.region]);
const bearing = computed(() => props.flight.heading / DEG);
const heading = computed(() => String(Math.round(bearing.value) % 360).padStart(3, '0'));
const compass = computed(() => {
  const ticks = [];
  const base = Math.floor(bearing.value / 5);
  for (let n = base - 8; n <= base + 9; n++) {
    const deg = ((n * 5) % 360 + 360) % 360;
    const label = ['N', 'E', 'S', 'W'][deg / 90] || (deg % 15 === 0 ? String(deg).padStart(3, '0') : '');
    ticks.push({ deg, label, x: (n * 5 - bearing.value) * 5 });
  }
  return ticks;
});
const marks = Array.from({ length: 17 }, (_, n) => 80 - n * 10);
const ladder = computed(() => `rotate(${-props.flight.roll / DEG}deg) translateY(${props.flight.pitch / DEG * 3.3}px)`);
const agl = computed(() => props.ground === null ? null : Math.max(0, props.flight.altitude - props.ground));
const throttle = computed(() => Math.round(props.flight.throttle * 100));
const progress = computed(() => clamp(100 * props.flight.distance / course.value.minDistance, 0, 100));
const elapsed = computed(() => {
  const t = props.flight.elapsed;
  return [Math.floor(t / 60), Math.floor(t % 60)].map(n => String(n).padStart(2, '0')).join(':');
});
// 飞行画面提示当前状态。已恢复的越限记录仍留在讲评中。
const warning = computed(() => {
  if (props.flight.crashed) return '已触地 · 课目中止';
  if (!props.running) return props.orbit ? '自由观察 · 拖动旋转，滚轮缩放' : '已暂停';
  if (props.flight.altitude < course.value.minAltitude) return `海拔低于 ${course.value.minAltitude} m`;
  if (agl.value !== null && agl.value < course.value.minAgl) return `离地低于 ${course.value.minAgl} m`;
  if (props.flight.speed < 85) return '空速过低';
  if (agl.value !== null && agl.value < 180) return '地形接近';
  return '';
});
</script>

<template>
  <section v-show="!orbit" class="hud" aria-label="实时飞行仪表">
    <div class="heading" aria-label="航向">
      <strong>{{ heading }}°</strong>
      <div class="scale" aria-hidden="true">
        <span v-for="tick in compass" :key="tick.deg" :class="{ major: tick.label }"
          :style="{ transform: 'translateX(' + tick.x + 'px)' }">{{ tick.label }}</span>
      </div>
    </div>
    <div class="readouts">
      <div class="tape">
        <span>空速 <small>km/h</small></span>
        <strong>{{ Math.round(flight.speed * 3.6) }}</strong>
        <small>M {{ (flight.speed / 340).toFixed(2) }}</small>
      </div>
      <div class="attitude" aria-label="姿态仪">
        <div class="ladder" :style="{ transform: ladder }">
          <div v-for="mark in marks" :key="mark" :style="{ top: -mark * 3.3 + 'px' }" :class="{ below: mark < 0, zero: mark === 0 }">
            {{ mark }}<i></i><i></i>{{ mark }}
          </div>
        </div>
        <svg viewBox="0 0 84 16" aria-hidden="true">
          <path d="M0 7h29l6 6M84 7H55l-6 6" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="42" cy="7" r="2.5" fill="currentColor"/>
        </svg>
      </div>
      <div class="tape alt">
        <span>海拔 <small>m</small></span>
        <strong>{{ Math.round(flight.altitude) }}</strong>
        <small>{{ flight.verticalSpeed > 0 ? '+' : '' }}{{ flight.verticalSpeed.toFixed(0) }} m/s</small>
      </div>
    </div>
  </section>
  <div v-if="warning" class="warning" role="status" :class="{ caution: running || flight.crashed }">{{ warning }}</div>
  <aside class="telemetry glass" aria-label="飞行遥测">
    <div class="progress-label"><span>航程</span><strong>{{ (flight.distance / 1000).toFixed(2) }} <small>/ {{ course.minDistance / 1000 }} km</small></strong></div>
    <div class="progress"><i :style="{ width: progress + '%' }"></i></div>
    <dl>
      <div><dt>离地高度</dt><dd>{{ agl === null ? '—' : Math.round(agl) }} <small>m</small></dd></div>
      <div><dt>飞行时间</dt><dd>{{ elapsed }}</dd></div>
    </dl>
    <label for="throttle">油门 <b>{{ throttle }}%</b></label>
    <input id="throttle" aria-label="油门百分比" type="range" min="0" max="100" :value="throttle"
      @input="$emit('throttle', ($event.target as HTMLInputElement).valueAsNumber)">
  </aside>
</template>

<style scoped>
.hud, .warning { position: absolute; pointer-events: none; font-variant-numeric: tabular-nums; text-shadow: 0 1px 4px #07101e, 0 0 12px #0e203d88 }
.hud { inset: 0; color: white }
.heading, .readouts, .warning { position: absolute; left: 50%; transform: translateX(-50%) }
.heading { width: min(380px, 82vw); text-align: center; top: max(80px, 9.5vh); font: 14px var(--digits) }
.heading strong { font-size: 24px; font-weight: 600; letter-spacing: .07em }
.heading::after { content: ''; position: absolute; top: 30px; left: 50%; margin-left: -5px; border: 5px solid transparent; border-top: 7px solid var(--amber); filter: drop-shadow(0 1px 1px #17233190) }
.scale { overflow: hidden; position: relative; height: 36px; margin-top: 9px; mask-image: linear-gradient(90deg,transparent,#000 15%,#000 85%,transparent) }
.scale span { position: absolute; left: calc(50% - 16px); width: 32px; padding-top: 16px; transition: transform .1s linear }
.scale span::before { content: ''; position: absolute; left: 50%; top: 0; height: 5px; border-left: 1px solid #fff; box-shadow: 0 1px 3px #0d1a2a }
.scale span.major::before { height: 11px }
.readouts { top: 42%; transform: translate(-50%,-50%); display: flex; align-items: center; gap: clamp(36px,5vw,92px) }
.tape { width: 98px; font-size: 13px }
.tape small { font-size: 12px; font-weight: 500 }
.tape strong { display: block; margin: 5px -2px; border-block: 1px solid #fff9; padding: 4px 2px; font: 600 40px/1.08 var(--digits); letter-spacing: .035em }
.alt { text-align: right }
.attitude { width: 205px; height: 164px; overflow: hidden; position: relative; mask-image: linear-gradient(transparent,#000 18%,#000 82%,transparent) }
.ladder { position: absolute; top: 50%; left: 50%; width: 0; height: 0; transition: transform .1s linear }
.ladder div { position: absolute; display: flex; align-items: center; gap: 8px; font: 12px var(--digits); transform: translate(-50%, -50%) }
.ladder i { width: 29px; height: 5px; border: 1px solid; border-width: 0 0 1px 1px; opacity: .8; filter: drop-shadow(0 1px 1px #061d2b) }
.ladder i + i { transform: scaleX(-1); margin-left: 19px }
.ladder .zero i { width: 43px; height: 1px }
.ladder .zero i + i { margin-left: 50px }
.ladder .below i { border-bottom-style: dashed }
.attitude svg { position: absolute; top: 50%; left: 50%; width: 78px; color: var(--amber); filter: drop-shadow(0 1px 2px #071423); transform: translate(-50%, -50%) }
.warning { top: 21%; background: #091626c9; color: white; border-radius: 5px; padding: 8px 16px; font-size: 14px; letter-spacing: .09em; white-space: nowrap }
.caution { color: #ffca60 }
.telemetry { width: 240px; padding: 18px 20px 12px; position: absolute; left: var(--edge); bottom: var(--panel-base); color: #c1d0dc; font-size: 13px }
.progress-label, label { display: flex; justify-content: space-between; align-items: baseline }
.telemetry strong, dd, b { color: white; font: 500 20px var(--digits) }
.telemetry small { color: #b6c5d3; font-size: 13px }
.progress { background: #ffffff25; height: 3px; margin-top: 8px }
.progress i { display: block; background: var(--amber); height: 100% }
dl { display: flex; justify-content: space-between; align-items: center; margin: 17px 0; padding-bottom: 13px; border-bottom: 1px solid var(--line) }
dd { margin: 6px 0 0; font-size: 22px }
label b { color: var(--amber); font-size: 16px }
input { margin: 0; width: 100%; accent-color: var(--amber); height: 24px; cursor: pointer }
@media (max-width: 900px), (max-height: 630px) {
  .heading { top: 67px; width: min(290px,67vw) }
  .heading strong { font-size: 20px }
  .heading::after { top: 25px }
  .scale { font-size: 12px; margin-top: 5px }
  .readouts { gap: 10px; top: 37% }
  .tape { width: 70px; font-size: 11px }
  .tape strong { font-size: 29px }
  .tape small { font-size: 10px }
  .attitude { width: min(164px,42vw); height: 128px }
  .ladder { scale: .78 }
  .attitude svg { width: 60px }
  .warning { font-size: 12px; top: 20% }
  .telemetry { width: 178px; padding: 10px 13px 5px; font-size: 11px }
  dl { margin: 9px 0 8px; padding-bottom: 8px }
  dd, .telemetry strong { font-size: 17px }
}
@media (max-width: 1024px) and (max-aspect-ratio: 1.12) {
  .telemetry { left: auto; bottom: var(--panel-base); right: var(--edge); width: 46%; max-width: 194px }
  .progress { margin-top: 4px }
  .warning { top: 19% }
}
@media (max-height: 625px) and (min-aspect-ratio: 1.12) {
  .heading { top: 54px }
  .scale { display: none }
  .readouts { top: 39% }
  .attitude { height: 96px }
  .warning { top: 22% }
  .telemetry { bottom: var(--panel-base); left: auto; right: var(--edge); width: 155px }
  dd { font-size: 15px; margin-top: 2px }
  dl { margin: 6px 0; padding-bottom: 5px }
}
@media (max-height: 740px) and (max-aspect-ratio: 1.12) {
  .scale { display: none }
  .readouts { top: 30% }
  .telemetry { padding: 8px 10px 2px; right: var(--edge); width: 46% }
  .telemetry dl { margin: 5px 0; padding: 0; border: none }
  .telemetry dd { font-size: 14px; margin: 0 }
  .telemetry dt { display: none }
  .telemetry strong, .telemetry small { font-size: 13px }
}
</style>
