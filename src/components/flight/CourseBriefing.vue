<script setup lang="ts">
import { computed } from 'vue';
import { COURSES, REGIONS, WEATHERS, type RegionId, type WeatherId } from '../../engine/flight';
import type { RegionProgress } from '../../engine/flightLog';

const props = defineProps<{
  region: RegionId; ready: boolean; assist: boolean; weather: WeatherId;
  progress: Record<RegionId, RegionProgress>;
}>();
defineEmits<{ select: [region: RegionId]; assist: [enabled: boolean]; weather: [id: WeatherId]; start: []; orbit: [] }>();

const areas = Object.keys(REGIONS) as RegionId[];
const weatherIds = Object.keys(WEATHERS) as WeatherId[];
const course = computed(() => COURSES[props.region]);
const location = computed(() => REGIONS[props.region]);
const index = computed(() => areas.indexOf(props.region) + 1);
const initialHeading = computed(() => String(location.value.heading).padStart(3, '0'));
const route: Record<RegionId, string> = {
  tianfu: '从广场上空向北飞行，观察中心城区的街道与楼群。',
  jingrong: '沿天府大道向北飞行，穿过南部新区的城市走廊。',
  jinjiang: '从锦江上空向东北飞行，辨认河道的转折和两岸街区。',
};
const tag: Record<RegionId, string> = {
  tianfu: '中心城区',
  jingrong: '南部新区',
  jinjiang: '锦江沿岸',
};
</script>

<template>
  <section class="briefing" aria-label="课目设置">
    <div class="brief-body">
      <div class="brief-head" :key="region">
        <div class="chapter">
          <i></i>
          <span>课目 0{{ index }}</span>
          <em>/</em>
          <span>{{ course.title }}</span>
        </div>
        <h1>{{ location.name }}</h1>
        <p class="route-desc">{{ route[region] }}</p>
        <div class="geo-meta" aria-label="初始空域参数">
          <span>{{ location.lat.toFixed(3) }}° N</span>
          <i></i>
          <span>{{ location.lon.toFixed(3) }}° E</span>
          <i></i>
          <span>航向 {{ initialHeading }}°</span>
          <i></i>
          <span>初始 {{ location.altitude }} m</span>
        </div>
      </div>
      <dl class="limits">
        <div><dt>最低海拔</dt><dd>{{ course.minAltitude }}<small>m</small></dd></div>
        <div><dt>最低离地</dt><dd>{{ course.minAgl }}<small>m</small></dd></div>
        <div><dt>最低航程</dt><dd>{{ course.minDistance / 1000 }}<small>km</small></dd></div>
      </dl>
      <div class="preflight-row">
        <label class="assist">
          <input id="assist" type="checkbox" :checked="assist"
            @change="$emit('assist', ($event.target as HTMLInputElement).checked)">
          <span class="assist-copy">
            <strong>辅助稳定</strong>
            <small>松开自动回正</small>
          </span>
        </label>
        <div class="weather-switch" role="group" aria-label="选择天色与气象">
          <button v-for="w in weatherIds" :key="w" type="button" :aria-pressed="weather === w"
            :title="WEATHERS[w].desc" @click="$emit('weather', w)">{{ WEATHERS[w].label }}</button>
        </div>
      </div>
      <button type="button" class="primary-button launch" :disabled="!ready" @click="$emit('start')">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" d="M5 12h13m-5-6 6 6-6 6"/>
        </svg>
        <span>{{ ready ? '开始课目' : '准备飞行场景…' }}</span>
        <kbd v-if="ready">空格</kbd><i v-else class="spinner"></i>
      </button>
    </div>

    <div class="area-switch" role="group" aria-label="选择出发空域">
      <div class="switch-caption">
        <span>选择空域</span>
        <i class="caption-rule"></i>
        <b>0{{ index }} <em>/</em> 0{{ areas.length }}</b>
      </div>
      <div class="areas">
        <button v-for="(id, i) in areas" :key="id" type="button" :aria-pressed="region === id"
          :aria-label="REGIONS[id].name + ' · ' + REGIONS[id].area" @click="$emit('select', id)">
          <span class="area-no">0{{ i + 1 }} <em>{{ tag[id] }}</em></span>
          <span v-if="progress[id]?.passed" class="passed-pill">已合格</span>
          <strong>{{ REGIONS[id].name }}</strong>
          <svg class="landmark" viewBox="0 0 124 76" fill="none" stroke="currentColor" stroke-width="1.25" aria-hidden="true">
            <g opacity=".3"><circle cx="78" cy="36" r="32" stroke-dasharray="2 3"/>
              <path d="M0 68h11V47h8v9h6V32h9v10h8v8h9V36h10v19h20V33h8V22h13v16h9v12h6v-6h10M9 72h118"/></g>
            <g v-if="id === 'tianfu'">
              <path d="M10 68h118M18 65h93M25 62V45l39-14 39 14v17M22 44h84L64 28zM24 47h80M24 59h80M59 29v-9l15 3-15 3"/>
              <path v-for="n in 10" :key="n" :d="`M${22+n*7.6} 49v8`" stroke-width="2.6"/>
              <path d="m44 65 4-5h32l4 5M67 33h-6v5h6zM99 40V17l10-5v49M103 20v19M22 50V28l-10 5v27"/>
            </g>
            <g v-else-if="id === 'jingrong'">
              <path d="M5 69h116M33 65l3-49 22-7-3 56m-15 0 3-48 15-8m11 56L67 9l23 7 2 49m-8 0-2-48-15-8M55 62l15-5M16 65V44l12-8v29m68 0V37l10-5v33m4-20h8v20M8 65h110"/>
              <path v-for="n in 9" :key="n" :d="`M43 ${15+n*5}l11 -4m16 0 11 4`"/>
            </g>
            <g v-else>
              <path d="M11 50h108M13 54h104M19 50V36h92v14M14 32q11 5 23-6h53q12 11 26 6l-5 4H19zM48 31V20h32v11m-38-15q11 4 17-5h10q6 9 17 5l-6 5H48ZM55 12h18m-47 27v11m8-11v11m13-11v11m7-11v11m10-11v11m11-11v11m8-11v11m12-11v11m9-11v11M16 67v-9h96v9m-87 0c0-10 19-10 19 0m6 0c0-14 27-14 27 0m6 0c0-10 19-10 19 0m-95 1h111m-90 4h15m27 0h19"/>
            </g>
          </svg>
        </button>
      </div>
    </div>

    <button type="button" class="inspect glass" :disabled="!ready" aria-label="自由观察飞机" @click="$emit('orbit')">
      <svg class="inspect-icon" viewBox="0 0 36 30" aria-hidden="true">
        <path d="M16 24C7 24 2 20 2 16c0-3 4-6 10-7m12 0c6 1 10 4 10 7 0 4-5 7-11 8m3-4-4 4 5 3" fill="none" stroke="currentColor" stroke-width="1.6"/>
        <path d="m18 3 7 15-7-4-7 4z" fill="currentColor"/>
      </svg>
      <span class="inspect-craft">CF–01<small>双发喷气机</small></span>
      <span class="inspect-label">自由观察</span>
    </button>
  </section>
</template>

<style scoped>
.briefing {
  position: absolute;
  inset: 0;
  pointer-events: none;
  --inset: var(--edge);
  --baseline: max(50px, 6.2dvh);
}
.brief-body, .area-switch, .inspect { position: absolute; pointer-events: auto }
.brief-body {
  left: var(--inset);
  top: 44%;
  transform: translateY(-50%);
  width: clamp(336px, 26.5vw, 418px);
}
.brief-head { animation: brief-enter .26s cubic-bezier(.22, 1, .36, 1) }
@keyframes brief-enter {
  from { opacity: 0; transform: translateY(6px) }
  to { opacity: 1; transform: translateY(0) }
}
.chapter {
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: .14em;
  color: var(--amber);
}
.chapter i { width: 22px; height: 2px; background: var(--amber); flex: none }
.chapter em { font-style: normal; opacity: .45; font-family: var(--mono) }

h1 {
  margin: 14px 0 11px;
  font-size: clamp(46px, 4vw, 68px);
  letter-spacing: .02em;
  line-height: 1.14;
  font-weight: 600;
  color: var(--ink);
  text-shadow: 0 4px 26px rgba(6, 12, 20, 0.45);
}
.route-desc {
  font-size: 14.5px;
  line-height: 1.75;
  margin: 0;
  color: var(--ink-2);
  text-wrap: pretty;
}
.geo-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  font: 400 12px/1.3 var(--font);
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  letter-spacing: .01em;
}
.geo-meta i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: rgba(196, 214, 234, 0.35);
}

.limits {
  display: grid;
  grid-template-columns: 1fr 1.08fr 1fr;
  margin: clamp(18px, 2.8vh, 28px) 0 16px;
  padding: 14px 0;
  border-block: 1px solid var(--line);
  font-size: 12px;
  color: var(--muted);
}
.limits div + div { padding-left: 16px; border-left: 1px solid var(--line) }
.limits dt { font-size: 12px; letter-spacing: .05em; color: var(--muted) }
.limits dd {
  color: var(--ink);
  font: 500 28px/1 var(--digits);
  margin: 8px 0 0;
  font-variant-numeric: tabular-nums;
  letter-spacing: .02em;
}
.limits small { font: 400 13px var(--font); color: var(--muted); margin-left: 4px }

.preflight-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.assist {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  padding: 5px 0;
  width: fit-content;
  user-select: none;
}
.assist-copy { display: flex; align-items: baseline; gap: 7px }
.assist-copy strong { font-size: 13px; font-weight: 500; color: var(--ink) }
.assist-copy small { font-size: 11.5px; color: var(--muted) }
.assist input {
  appearance: none;
  margin: 0;
  border-radius: 12px;
  background: rgba(130, 152, 176, 0.28);
  border: 1px solid rgba(206, 224, 242, 0.22);
  width: 34px;
  height: 19px;
  padding: 2px;
  cursor: pointer;
  transition: background .18s, border-color .18s;
  flex: none;
}
.assist input::before {
  content: '';
  display: block;
  background: var(--ink);
  width: 13px;
  height: 13px;
  border-radius: 50%;
  transition: transform .18s cubic-bezier(.22, 1, .36, 1), background .18s;
}
.assist input:checked {
  background: var(--amber);
  border-color: var(--amber-hi);
}
.assist input:checked::before {
  transform: translateX(15px);
  background: #161b22;
}

.weather-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius);
  background: rgba(15, 22, 33, 0.62);
  border: 1px solid var(--line);
  backdrop-filter: blur(12px);
}
.weather-switch button {
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  background: transparent;
  font-size: 11.5px;
  color: var(--muted);
  transition: background .15s, color .15s;
}
.weather-switch button:hover { color: var(--ink) }
.weather-switch button[aria-pressed='true'] {
  background: var(--amber-soft);
  color: var(--amber-hi);
  box-shadow: inset 0 0 0 1px rgba(230, 174, 83, 0.3);
}

.launch {
  margin-top: 14px;
  padding: 0 18px;
  height: 52px;
  font-size: 15.5px;
  letter-spacing: .08em;
  justify-content: flex-start;
}
.launch svg { width: 19px; height: 19px; flex: none; transition: transform .18s ease }
.launch:hover:not(:disabled) svg { transform: translateX(3px) }
.launch kbd {
  margin-left: auto;
  background: rgba(16, 22, 32, 0.14);
  color: #161b22;
  border-color: rgba(16, 22, 32, 0.26);
  box-shadow: none;
  height: 22px;
  font-size: 11px;
  padding: 0 7px;
  font-weight: 600;
}
.spinner {
  border: 2px solid rgba(16, 22, 32, 0.22);
  border-top-color: currentColor;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  animation: spin .85s infinite linear;
  margin-left: auto;
}
@keyframes spin { to { transform: rotate(360deg) } }

.area-switch {
  bottom: var(--baseline);
  left: var(--inset);
  width: min(58vw, 790px);
}
.switch-caption {
  display: flex;
  gap: 12px;
  align-items: center;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: .14em;
  margin: 0 0 10px;
  color: var(--muted);
}
.caption-rule { flex: 1; height: 1px; background: var(--line) }
.switch-caption b { color: var(--ink-2); font: 500 12px var(--font); font-variant-numeric: tabular-nums; letter-spacing: .06em }
.switch-caption em { font-style: normal; color: var(--muted); margin: 0 2px }

.areas { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px }
.areas button {
  position: relative;
  display: grid;
  justify-items: start;
  align-content: center;
  gap: 6px;
  padding: 0 18px;
  height: clamp(72px, 9.6vh, 96px);
  background: linear-gradient(180deg, rgba(20, 29, 42, 0.76), rgba(14, 21, 32, 0.84));
  border: 1px solid var(--line);
  border-radius: var(--radius);
  backdrop-filter: blur(18px);
  box-shadow: 0 10px 26px rgba(5, 9, 16, 0.28), var(--specular);
  overflow: hidden;
  isolation: isolate;
  text-align: left;
  transition: border-color .18s ease, transform .18s ease, background .18s ease, box-shadow .18s ease;
}
.areas button:hover {
  transform: translateY(-2px);
  border-color: var(--line-strong);
  background: linear-gradient(180deg, rgba(26, 37, 52, 0.84), rgba(17, 25, 38, 0.9));
}
.area-no {
  display: flex;
  align-items: center;
  gap: 7px;
  font: 500 12px/1 var(--font);
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  letter-spacing: .03em;
}
.area-no em {
  font-style: normal;
  font-family: var(--font);
  font-weight: 400;
  font-size: 11.5px;
  opacity: .8;
}
.passed-pill {
  position: absolute;
  top: 9px;
  right: 10px;
  font-size: 10px;
  font-weight: 500;
  color: var(--live);
  background: var(--live-soft);
  border: 1px solid rgba(88, 201, 165, 0.28);
  padding: 1px 6px;
  border-radius: 3px;
}
.areas strong {
  font-size: clamp(15.5px, 1.2vw, 19px);
  font-weight: 500;
  letter-spacing: .03em;
  color: var(--ink);
}
.landmark {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 54%;
  height: auto;
  max-height: 94%;
  color: #8499b0;
  opacity: .44;
  z-index: -1;
  mask-image: linear-gradient(90deg, transparent, #000 36%);
  transition: opacity .2s ease, color .2s ease;
}
.areas [aria-pressed=true] {
  border-color: rgba(230, 174, 83, 0.62);
  background:
    radial-gradient(circle at 0% 0%, rgba(230, 174, 83, 0.14), transparent 64%),
    linear-gradient(180deg, rgba(22, 31, 45, 0.86), rgba(15, 22, 33, 0.92));
  box-shadow: 0 12px 28px rgba(5, 9, 16, 0.36), inset 0 1px 0 rgba(242, 197, 116, 0.22);
}
.areas [aria-pressed=true] .area-no { color: var(--amber-hi) }
.areas [aria-pressed=true] .area-no em { color: var(--ink-2); opacity: .88 }
.areas [aria-pressed=true] .landmark { color: var(--amber); opacity: .82 }
.areas [aria-pressed=true]::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  background: linear-gradient(90deg, var(--amber), rgba(230, 174, 83, 0.12));
}

.inspect {
  bottom: var(--baseline);
  right: var(--inset);
  display: flex;
  align-items: center;
  text-align: left;
  gap: 13px;
  padding: 10px 16px;
  font: 600 18px/1.1 var(--digits);
  letter-spacing: .06em;
  transition: border-color .16s ease, background .16s ease, transform .14s ease;
}
.inspect:hover:not(:disabled) {
  border-color: rgba(230, 174, 83, 0.5);
  transform: translateY(-1px);
}
.inspect-icon { color: var(--amber); width: 32px; flex: none }
.inspect-craft small {
  display: block;
  margin-top: 3px;
  font: 400 11px/1 var(--font);
  letter-spacing: .04em;
  color: var(--muted);
}
.inspect-label {
  border-left: 1px solid var(--line);
  padding: 3px 0 3px 14px;
  color: var(--ink-2);
  font: 500 12.5px var(--font);
  letter-spacing: .06em;
  transition: color .15s;
}
.inspect:hover:not(:disabled) .inspect-label { color: var(--amber-hi) }

@media (max-height: 770px) {
  .briefing { --baseline: 42px }
  .brief-body { top: 43% }
  h1 { font-size: 46px; margin: 10px 0 8px }
  .geo-meta { margin-top: 8px }
  .limits { margin: 14px 0 12px; padding: 10px 0 }
  .limits dd { font-size: 24px; margin-top: 6px }
  .launch { height: 46px; margin-top: 10px }
  .areas button { height: 68px }
}
@media (max-width: 1060px) {
  .brief-body { width: 324px }
  .area-switch { width: 62vw }
  .areas { gap: 9px }
  .areas button { padding: 0 12px }
  .area-no em { display: none }
  .inspect-label { display: none }
  .landmark { opacity: .32 }
  .areas [aria-pressed=true] .landmark { opacity: .62 }
}
@media (max-width: 1024px) and (max-aspect-ratio: 1.12) {
  .briefing { --inset: max(16px, 4.5vw); --baseline: max(54px, calc(env(safe-area-inset-bottom) + 38px)) }
  .brief-body { top: auto; bottom: calc(var(--baseline) + 80px); transform: none; width: auto; right: var(--inset) }
  .chapter { font-size: 11px; gap: 8px }
  h1 { font-size: 38px; margin: 7px 0 6px }
  .route-desc { font-size: 12.5px; line-height: 1.6 }
  .geo-meta { margin-top: 8px; font-size: 10.5px; gap: 6px }
  .limits { margin: 12px 0 10px; padding: 10px 0 }
  .limits dd { font-size: 24px; margin-top: 5px }
  .limits div + div { padding-left: 14px }
  .assist-copy strong { font-size: 12.5px }
  .assist-copy small { display: none }
  .weather-switch button { padding: 4px 8px; font-size: 11px }
  .launch { margin-top: 10px; height: 48px; justify-content: center }
  .launch kbd, .switch-caption { display: none }
  .spinner { margin: 0 }
  .area-switch { width: auto; right: var(--inset) }
  .areas button { height: 62px; gap: 4px; padding: 0 12px }
  .area-no { font-size: 11px }
  .area-no em { display: none }
  .areas strong { font-size: 14px }
  .landmark { width: 68%; right: -14%; opacity: .24; mask-image: linear-gradient(90deg, transparent 15%, #000 76%) }
  .inspect { top: 66px; bottom: auto; padding: 6px 10px; font-size: 13px; gap: 7px }
  .inspect-craft small { display: none }
  .inspect-icon { width: 22px }
}
@media (max-height: 740px) and (max-aspect-ratio: 1.12) {
  .brief-body { bottom: calc(var(--baseline) + 70px) }
  h1 { font-size: 34px }
  .route-desc, .geo-meta { display: none }
  .areas button { height: 56px }
  .limits { margin: 10px 0 6px; padding: 8px 0 }
  .launch { height: 44px; min-height: 44px }
}
@media (max-height: 600px) and (max-aspect-ratio: 1.12) {
  .chapter { display: none }
}
@media (max-height: 620px) and (min-aspect-ratio: 1.12) {
  .briefing { --baseline: 28px }
  .brief-body { width: 312px; top: 45% }
  .chapter { font-size: 11px }
  h1 { font-size: clamp(28px, 6.8dvh, 40px); margin: 4px 0 }
  .route-desc, .geo-meta, .switch-caption, .launch kbd, .inspect-label, .assist-copy small { display: none }
  .limits { margin: 8px 0 4px; padding: 7px 0; font-size: 11px }
  .limits dd { font-size: 21px; margin-top: 3px }
  .assist-copy strong { font-size: 12px }
  .launch { height: 38px; min-height: 38px; margin-top: 6px; font-size: 13.5px }
  .areas button { height: 44px; gap: 6px; display: flex; align-items: center; padding: 0 12px }
  .areas strong { font-size: 13px }
  .area-no { font-size: 11px }
  .inspect { font-size: 14px; padding: 6px 10px }
  .inspect-craft small { font-size: 10px }
}
</style>
