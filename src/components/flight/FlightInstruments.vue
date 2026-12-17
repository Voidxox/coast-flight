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
const bankTicks = [-60, -45, -30, -15, 0, 15, 30, 45, 60];
const rollDeg = computed(() => clamp(props.flight.roll / DEG, -65, 65));
const ladder = computed(() => `rotate(${-props.flight.roll / DEG}deg) translateY(${props.flight.pitch / DEG * 3.3}px)`);
// 航迹矢量标（FPV）：反映低速下沉或大坡度转弯时真实飞行路径相对机头基准的垂向偏移。
const fpvY = computed(() => {
  const horiz = Math.max(1, props.flight.speed * Math.cos(props.flight.pitch));
  const pathAngle = Math.atan2(props.flight.verticalSpeed, horiz);
  return clamp((props.flight.pitch - pathAngle) / DEG * 3.3, -44, 44);
});
const agl = computed(() => props.ground === null ? null : Math.max(0, props.flight.altitude - props.ground));
const throttle = computed(() => Math.round(props.flight.throttle * 100));
const progress = computed(() => clamp(100 * props.flight.distance / course.value.minDistance, 0, 100));
const distanceMet = computed(() => props.flight.distance >= course.value.minDistance);
const altLow = computed(() => props.flight.altitude < course.value.minAltitude);
const aglLow = computed(() => agl.value !== null && agl.value < course.value.minAgl);
const aglNear = computed(() => agl.value !== null && agl.value < 180 && !aglLow.value);
const speedLow = computed(() => props.flight.speed < 85);
const elapsed = computed(() => {
  const t = props.flight.elapsed;
  return [Math.floor(t / 60), Math.floor(t % 60)].map(n => String(n).padStart(2, '0')).join(':');
});
// 飞行画面提示当前状态。已恢复的越限记录仍留在讲评中。
const warning = computed(() => {
  if (props.flight.crashed) return '已触地 · 课目中止';
  if (!props.running) return props.orbit ? '自由观察 · 拖动旋转，滚轮缩放' : '已暂停';
  if (altLow.value) return `海拔低于 ${course.value.minAltitude} m`;
  if (aglLow.value) return `离地低于 ${course.value.minAgl} m`;
  if (speedLow.value) return '空速过低';
  if (aglNear.value) return '地形接近';
  return '';
});
</script>

<template>
  <section v-show="!orbit" class="hud" aria-label="实时飞行仪表">
    <div class="heading" aria-label="航向">
      <strong class="hdg-box">{{ heading }}°</strong>
      <div class="scale" aria-hidden="true">
        <span v-for="tick in compass" :key="tick.deg" :class="{ major: tick.label }"
          :style="{ transform: 'translateX(' + tick.x + 'px)' }">{{ tick.label }}</span>
      </div>
    </div>
    <div class="readouts">
      <div class="tape spd" :class="{ alert: speedLow }">
        <span>空速 <small>km/h</small></span>
        <strong>{{ Math.round(flight.speed * 3.6) }}</strong>
        <small class="sub">M {{ (flight.speed / 340).toFixed(2) }}</small>
      </div>
      <div class="attitude-wrap">
        <svg class="bank-arc" viewBox="-74 -76 148 36" aria-hidden="true">
          <path d="M-57 -33 A66 66 0 0 1 57 -33" fill="none" stroke="rgba(236, 242, 248, 0.36)" stroke-width="1"/>
          <line v-for="deg in bankTicks" :key="deg"
            :x1="Math.sin(deg * Math.PI / 180) * 66" :y1="-Math.cos(deg * Math.PI / 180) * 66"
            :x2="Math.sin(deg * Math.PI / 180) * (deg % 30 === 0 ? 73 : 70)"
            :y2="-Math.cos(deg * Math.PI / 180) * (deg % 30 === 0 ? 73 : 70)"
            :stroke="deg === 0 ? '#e6ae53' : 'rgba(236, 242, 248, 0.68)'" :stroke-width="deg === 0 ? 1.6 : 1"/>
          <g :transform="`rotate(${-rollDeg})`">
            <polygon points="0,-64 -3.6,-58 3.6,-58" fill="#f2c574"/>
          </g>
        </svg>
        <div class="attitude" aria-label="姿态仪">
          <div class="ladder" :style="{ transform: ladder }">
            <div v-for="mark in marks" :key="mark" :style="{ top: -mark * 3.3 + 'px' }" :class="{ below: mark < 0, zero: mark === 0 }">
              {{ mark }}<i></i><i></i>{{ mark }}
            </div>
          </div>
          <svg class="fpv" viewBox="0 0 36 22" :style="{ transform: `translate(-50%, calc(-50% + ${fpvY.toFixed(1)}px))` }" aria-hidden="true">
            <circle cx="18" cy="13" r="4.5" fill="none" stroke="currentColor" stroke-width="1.5"/>
            <path d="M5 13h8.5M22.5 13H31M18 8.5V4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          <svg class="datum" viewBox="0 0 84 16" aria-hidden="true">
            <path d="M2 7h27l6 6M82 7H55l-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/>
            <circle cx="42" cy="7" r="2.2" fill="currentColor"/>
          </svg>
        </div>
      </div>
      <div class="tape alt" :class="{ alert: altLow }">
        <span>海拔 <small>m</small></span>
        <strong>{{ Math.round(flight.altitude) }}</strong>
        <small class="sub">{{ flight.verticalSpeed > 0 ? '+' : '' }}{{ flight.verticalSpeed.toFixed(0) }} m/s</small>
      </div>
    </div>
  </section>
  <div v-if="warning" class="warning" role="status" :class="{ caution: running && !flight.crashed, critical: flight.crashed }">
    <i class="warn-dot" aria-hidden="true"></i>
    {{ warning }}
  </div>
  <aside class="telemetry glass" aria-label="飞行遥测">
    <div class="progress-label">
      <span>航程<em v-if="distanceMet" class="met-tag">已达标</em></span>
      <strong>{{ (flight.distance / 1000).toFixed(2) }} <small>/ {{ course.minDistance / 1000 }} km</small></strong>
    </div>
    <div class="progress" :class="{ reached: distanceMet }"><i :style="{ width: progress + '%' }"></i></div>
    <dl>
      <div :class="{ 'val-warn': aglNear, 'val-crit': aglLow }">
        <dt>离地高度</dt>
        <dd>{{ agl === null ? '—' : Math.round(agl) }} <small>m</small></dd>
      </div>
      <div>
        <dt>飞行时间</dt>
        <dd>{{ elapsed }}</dd>
      </div>
    </dl>
    <div class="throttle-head">
      <label for="throttle">油门</label>
      <b>{{ throttle }}%</b>
    </div>
    <div class="throttle-wrap" :style="{ '--pct': throttle + '%' }">
      <div class="throttle-ticks" aria-hidden="true"><i></i><i></i><i></i></div>
      <input id="throttle" aria-label="油门百分比" type="range" min="0" max="100" :value="throttle"
        @input="$emit('throttle', ($event.target as HTMLInputElement).valueAsNumber)">
    </div>
  </aside>
</template>

<style scoped>
.hud, .warning {
  position: absolute;
  pointer-events: none;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 4px rgba(8, 14, 24, 0.82), 0 0 10px rgba(10, 18, 30, 0.46);
}
.hud { inset: 0; color: rgba(242, 246, 251, 0.95) }
.heading, .readouts, .warning { position: absolute; left: 50%; transform: translateX(-50%) }

/* 顶部航向刻度带 */
.heading {
  width: min(380px, 82vw);
  text-align: center;
  top: max(72px, 8.6vh);
  font: 12px var(--font);
}
.hdg-box {
  display: inline-block;
  padding: 3px 11px 3px;
  border-radius: var(--radius-sm);
  background: rgba(14, 22, 34, 0.42);
  border: 1px solid rgba(226, 236, 248, 0.20);
  backdrop-filter: blur(8px);
  font: 500 20px/1.1 var(--digits);
  letter-spacing: .08em;
}
.heading::after {
  content: '';
  position: absolute;
  top: 30px;
  left: 50%;
  margin-left: -4.5px;
  border: 4.5px solid transparent;
  border-top: 6px solid var(--amber);
  filter: drop-shadow(0 1px 2px rgba(5, 11, 20, 0.9));
}
.scale {
  overflow: hidden;
  position: relative;
  height: 34px;
  margin-top: 10px;
  mask-image: linear-gradient(90deg, transparent, #000 16%, #000 84%, transparent);
}
.scale span {
  position: absolute;
  left: calc(50% - 16px);
  width: 32px;
  padding-top: 14px;
  font-size: 11px;
  color: rgba(235, 244, 252, 0.88);
  transition: transform .1s linear;
}
.scale span::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 0;
  height: 5px;
  border-left: 1px solid rgba(242, 248, 255, 0.72);
  box-shadow: 0 1px 3px rgba(5, 11, 20, 0.9);
}
.scale span.major { color: #fff; font-weight: 600 }
.scale span.major::before { height: 10px; border-left-color: #fff }

/* 中央准直平显：空速 / 姿态 / 海拔 */
.readouts {
  top: 42%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  gap: clamp(32px, 4.8vw, 86px);
}
.tape {
  width: 108px;
  font-size: 12px;
  letter-spacing: .04em;
  color: rgba(232, 240, 248, 0.92);
}
.tape small { font-size: 11.5px; font-weight: 400; font-family: var(--font); opacity: .82 }
.tape strong {
  position: relative;
  display: block;
  margin: 5px 0;
  padding: 5px 10px;
  font: 500 38px/1.05 var(--digits);
  letter-spacing: .03em;
  color: var(--ink);
  background: linear-gradient(270deg, rgba(14, 22, 34, 0.32), rgba(14, 22, 34, 0));
  backdrop-filter: blur(4px);
  border-top: 1px solid rgba(236, 242, 248, 0.36);
  border-bottom: 1px solid rgba(236, 242, 248, 0.36);
}
.tape.spd strong {
  border-right: 1.5px solid rgba(242, 246, 251, 0.78);
  padding-left: 4px;
}
.tape.alt { text-align: right }
.tape.alt strong {
  background: linear-gradient(90deg, rgba(14, 22, 34, 0.32), rgba(14, 22, 34, 0));
  border-left: 1.5px solid rgba(242, 246, 251, 0.78);
  padding-right: 4px;
}
.tape.alert strong {
  color: var(--amber-hi);
  border-color: var(--amber);
  background: linear-gradient(270deg, rgba(230, 174, 83, 0.24), rgba(14, 22, 34, 0));
}
.tape.alt.alert strong {
  background: linear-gradient(90deg, rgba(230, 174, 83, 0.24), rgba(14, 22, 34, 0));
}
.tape .sub {
  display: block;
  font: 400 12px/1.2 var(--font);
  font-variant-numeric: tabular-nums;
  color: rgba(230, 238, 246, 0.9);
}

.attitude-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.bank-arc {
  width: 146px;
  height: 36px;
  margin-bottom: 2px;
  filter: drop-shadow(0 1px 2px rgba(6, 12, 20, 0.85));
}
.attitude {
  width: 204px;
  height: 162px;
  overflow: hidden;
  position: relative;
  mask-image: linear-gradient(transparent, #000 18%, #000 82%, transparent);
}
.ladder {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 0;
  height: 0;
  transition: transform .1s linear;
}
.ladder div {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 7px;
  font: 500 11px var(--mono);
  color: rgba(242, 248, 255, 0.9);
  transform: translate(-50%, -50%);
}
.ladder i {
  width: 28px;
  height: 5px;
  border: 1px solid rgba(242, 248, 255, 0.82);
  border-width: 0 0 1px 1px;
  filter: drop-shadow(0 1px 2px rgba(4, 10, 18, 0.85));
}
.ladder i + i { transform: scaleX(-1); margin-left: 19px }
.ladder .zero i { width: 42px; height: 1px; border-color: rgba(255, 255, 255, 0.94) }
.ladder .zero i + i { margin-left: 50px }
.ladder .below i { border-bottom-style: dashed; opacity: .76 }
.fpv {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 34px;
  color: rgba(88, 201, 165, 0.92);
  filter: drop-shadow(0 1px 3px rgba(4, 10, 18, 0.92));
  transition: transform .1s linear;
}
.datum {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 76px;
  color: var(--amber-hi);
  filter: drop-shadow(0 1px 3px rgba(4, 10, 18, 0.95));
  transform: translate(-50%, -50%);
}

/* 顶部告警 / 状态条 */
.warning {
  top: 20.5%;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: rgba(15, 22, 33, 0.82);
  border: 1px solid var(--line-strong);
  backdrop-filter: blur(12px);
  color: var(--ink);
  border-radius: var(--radius);
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: .06em;
  white-space: nowrap;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.36);
}
.warn-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-2);
}
.warning.caution {
  color: var(--amber-hi);
  border-color: rgba(230, 174, 83, 0.55);
  background: rgba(28, 23, 14, 0.86);
}
.warning.caution .warn-dot { background: var(--amber); box-shadow: 0 0 8px var(--amber) }
.warning.critical {
  color: #f4aca6;
  border-color: rgba(228, 124, 116, 0.62);
  background: rgba(34, 16, 18, 0.88);
}
.warning.critical .warn-dot { background: var(--ended); box-shadow: 0 0 8px var(--ended) }

/* 左下飞行遥测与油门面板 */
.telemetry {
  width: 244px;
  padding: 14px 16px 13px;
  position: absolute;
  left: var(--edge);
  bottom: var(--panel-base);
  color: var(--muted);
  font-size: 11.5px;
}
.progress-label, .throttle-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.progress-label > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  letter-spacing: .06em;
}
.met-tag {
  font-style: normal;
  font-size: 10px;
  font-weight: 500;
  color: var(--live);
  background: var(--live-soft);
  padding: 1px 6px;
  border-radius: 3px;
  letter-spacing: .03em;
}
.telemetry strong, dd { color: var(--ink); font: 500 19px/1 var(--digits); font-variant-numeric: tabular-nums }
.telemetry small { color: var(--muted); font: 400 12px var(--font) }
.progress {
  background: rgba(206, 224, 242, 0.14);
  height: 3px;
  border-radius: 2px;
  overflow: hidden;
  margin-top: 8px;
}
.progress i {
  display: block;
  background: var(--amber);
  height: 100%;
  transition: width .15s linear, background .2s ease;
}
.progress.reached i { background: var(--live) }

dl {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin: 13px 0 11px;
  padding: 11px 0;
  border-block: 1px solid var(--line);
}
dt { font-size: 11px; letter-spacing: .06em; color: var(--muted) }
dd { margin: 6px 0 0; font-size: 21px }
.val-warn dd { color: var(--amber-hi) }
.val-crit dd { color: var(--ended) }

.throttle-head { margin-bottom: 6px }
.throttle-head label { font-size: 11.5px; letter-spacing: .05em; color: var(--muted) }
.throttle-head b { color: var(--amber-hi); font: 500 14px/1 var(--digits); font-variant-numeric: tabular-nums }

/* 精密油门滑块（保留原生 input[type=range] 交互与无障碍） */
.throttle-wrap {
  position: relative;
  height: 24px;
  display: flex;
  align-items: center;
}
.throttle-ticks {
  position: absolute;
  inset: 0 5px;
  display: flex;
  justify-content: space-evenly;
  align-items: center;
  pointer-events: none;
  z-index: 1;
}
.throttle-ticks i {
  width: 1px;
  height: 6px;
  background: rgba(206, 224, 242, 0.24);
}
#throttle {
  position: relative;
  z-index: 2;
  appearance: none;
  -webkit-appearance: none;
  margin: 0;
  width: 100%;
  height: 24px;
  background: transparent;
  cursor: pointer;
}
#throttle::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 3px;
  border: 1px solid rgba(216, 226, 238, 0.14);
  background: linear-gradient(90deg, var(--amber) 0%, var(--amber) var(--pct), rgba(18, 28, 40, 0.8) var(--pct), rgba(18, 28, 40, 0.8) 100%);
}
#throttle::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 10px;
  height: 18px;
  margin-top: -7px;
  border-radius: 3px;
  background: linear-gradient(180deg, #fae8c8 0%, #e6ae53 100%);
  border: 1px solid rgba(16, 22, 32, 0.72);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
}
#throttle::-moz-range-track {
  height: 6px;
  border-radius: 3px;
  border: 1px solid rgba(216, 226, 238, 0.14);
  background: rgba(18, 28, 40, 0.8);
}
#throttle::-moz-range-progress {
  height: 6px;
  border-radius: 3px;
  background: var(--amber);
}
#throttle::-moz-range-thumb {
  width: 10px;
  height: 18px;
  border-radius: 3px;
  background: linear-gradient(180deg, #fae8c8 0%, #e6ae53 100%);
  border: 1px solid rgba(16, 22, 32, 0.72);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.5);
}

@media (max-width: 900px), (max-height: 630px) {
  .heading { top: 60px; width: min(290px, 67vw) }
  .hdg-box { font-size: 17px; padding: 2px 8px }
  .heading::after { top: 26px }
  .scale { margin-top: 6px }
  .readouts { gap: 10px; top: 37% }
  .tape { width: 76px; font-size: 10.5px }
  .tape strong { font-size: 27px; padding: 3px 6px }
  .tape small, .tape .sub { font-size: 10px }
  .bank-arc { width: 112px; height: 28px; margin-bottom: 0 }
  .attitude { width: min(162px, 42vw); height: 126px }
  .ladder { scale: .78 }
  .datum { width: 58px }
  .fpv { width: 26px }
  .warning { font-size: 12px; top: 19.5%; padding: 5px 11px }
  .telemetry { width: 182px; padding: 10px 12px 8px; font-size: 10.5px }
  dl { margin: 8px 0 7px; padding: 7px 0 }
  dd, .telemetry strong { font-size: 16px }
}
@media (max-width: 1024px) and (max-aspect-ratio: 1.12) {
  .telemetry { left: auto; bottom: var(--panel-base); right: var(--edge); width: 47%; max-width: 198px }
  .progress { margin-top: 5px }
  .warning { top: 18.5% }
}
@media (max-height: 625px) and (min-aspect-ratio: 1.12) {
  .heading { top: 50px }
  .scale, .bank-arc { display: none }
  .readouts { top: 39% }
  .attitude { height: 96px }
  .warning { top: 21% }
  .telemetry { bottom: var(--panel-base); left: auto; right: var(--edge); width: 162px }
  dd { font-size: 15px; margin-top: 2px }
  dl { margin: 6px 0; padding: 5px 0 }
}
@media (max-height: 740px) and (max-aspect-ratio: 1.12) {
  .scale, .bank-arc { display: none }
  .readouts { top: 30% }
  .telemetry { padding: 8px 10px 5px; right: var(--edge); width: 47% }
  .telemetry dl { margin: 5px 0; padding: 4px 0; border-bottom: none }
  .telemetry dd { font-size: 14px; margin: 0 }
  .telemetry dt { display: none }
  .telemetry strong, .telemetry small { font-size: 13px }
}
</style>
