<script setup lang="ts">
import { computed } from 'vue';
import { COURSES, REGIONS, type RegionId } from '../../engine/flight';

const props = defineProps<{ region: RegionId; ready: boolean; assist: boolean }>();
defineEmits<{ select: [region: RegionId]; assist: [enabled: boolean]; start: []; orbit: [] }>();

const areas = Object.keys(REGIONS) as RegionId[];
const course = computed(() => COURSES[props.region]);
const location = computed(() => REGIONS[props.region]);
const index = computed(() => areas.indexOf(props.region) + 1);
const route = {
  tianfu: '从广场上空向北飞行，观察中心城区的街道与楼群。',
  jingrong: '沿天府大道向北飞行，穿过南部新区的城市走廊。',
  jinjiang: '从锦江上空向东北飞行，辨认河道的转折和两岸街区。',
};
</script>

<template>
  <section class="briefing" aria-label="课目设置">
    <div class="brief-body">
      <div class="chapter"><i></i>课目 0{{ index }}<span>/</span>{{ course.title }}</div>
      <h1>{{ location.name }}</h1>
      <p>{{ route[region] }}</p>
      <dl class="limits">
        <div><dt>最低海拔</dt><dd>{{ course.minAltitude }} <small>m</small></dd></div>
        <div><dt>最低离地</dt><dd>{{ course.minAgl }} <small>m</small></dd></div>
        <div><dt>最低航程</dt><dd>{{ course.minDistance / 1000 }} <small>km</small></dd></div>
      </dl>
      <label class="assist"><input id="assist" type="checkbox" :checked="assist"
        @change="$emit('assist', ($event.target as HTMLInputElement).checked)">
        辅助稳定<span>松开操纵后自动回正</span>
      </label>
      <button type="button" class="primary-button launch" :disabled="!ready" @click="$emit('start')">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m3 10 18-7-6.5 18-3.2-7.8L3 10Zm8.6 1.5 5.2-5.1-9 3.5 3.8 1.6Z"/></svg>
        {{ ready ? '开始课目' : '准备飞行场景…' }}
        <kbd v-if="ready">空格</kbd><i v-else class="spinner"></i>
      </button>
    </div>
    <div class="area-switch" role="group" aria-label="选择出发空域">
      <div class="switch-caption">选择空域<span></span><b>0{{ index }} <em>/</em> 0{{ areas.length }}</b></div>
      <div class="areas">
        <button v-for="(id, i) in areas" :key="id" type="button" :aria-pressed="region === id"
          :aria-label="REGIONS[id].name + ' · ' + REGIONS[id].area" @click="$emit('select', id)">
          <span class="area-no">0{{ i + 1 }}</span>
          <strong>{{ REGIONS[id].name }}</strong>
          <svg class="landmark" viewBox="0 0 124 76" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
            <g opacity=".32"><circle cx="78" cy="36" r="32" stroke-dasharray="2 3"/>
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
    <button type="button" class="inspect" :disabled="!ready" aria-label="自由观察飞机" @click="$emit('orbit')">
      <svg viewBox="0 0 36 30" aria-hidden="true">
        <path d="M16 24C7 24 2 20 2 16c0-3 4-6 10-7m12 0c6 1 10 4 10 7 0 4-5 7-11 8m3-4-4 4 5 3" fill="none" stroke="currentColor" stroke-width="1.6"/>
        <path d="m18 3 7 15-7-4-7 4z" fill="currentColor"/>
      </svg>
      <span>CF–01<small>双发喷气机</small></span>
      <span class="inspect-label">自由观察</span>
    </button>
  </section>
</template>

<style scoped>
.briefing { position: absolute; inset: 0; pointer-events: none; --inset: clamp(30px, 5.3vw, 108px); --baseline: max(60px, 7.5dvh) }
.brief-body, .area-switch, .inspect { position: absolute; pointer-events: auto }
.brief-body { left: var(--inset); top: 43%; transform: translateY(-50%); width: clamp(325px, 25vw, 408px) }
.chapter, .switch-caption { display: flex; gap: 12px; align-items: center; font-size: 13px; font-weight: 600; letter-spacing: .13em }
.chapter { color: var(--amber) }
.chapter span { opacity: .54; font: 16px var(--digits) }
.chapter i { width: 27px; height: 2px; background: var(--amber) }
h1 { margin: 18px 0 14px; font-size: clamp(55px, 4.6vw, 80px); letter-spacing: .04em; line-height: 1.2; font-weight: 800 }
p { font-size: 14px; line-height: 1.9; margin: 0; color: #d4dfe8; text-wrap: pretty }
.limits { display: grid; grid-template-columns: 1fr 1.17fr 1fr; margin: clamp(20px, 3.5vh, 38px) 0; font-size: 13px; color: #c3d0da }
.limits div + div { padding-left: 22%; border-left: 1px solid var(--line) }
.limits dd { color: white; font: 600 32px/1 var(--digits); margin: 10px 0 0 }
.limits small { font-size: 15px; font-weight: 400; color: #cfdae5 }
.assist { display: flex; align-items: center; gap: 10px; font-size: 14px; cursor: pointer; padding: 6px 0; width: fit-content }
.assist span { color: #abbccc; font-size: 12px }
.assist input { appearance: none; margin: 0; border-radius: 20px; background: #536674; width: 34px; height: 20px; padding: 3px; cursor: pointer }
.assist input::before { content: ''; display: block; background: #fff; width: 14px; height: 14px; border-radius: 50%; transition: transform .18s }
.assist input:checked { background: var(--amber) }
.assist input:checked::before { transform: translateX(14px); background: #18212c }
.launch { margin-top: 16px; padding: 0 21px; height: 56px; font-size: 17px; letter-spacing: .1em; justify-content: flex-start }
.launch svg { width: 23px }
.launch kbd { margin-left: auto; background: transparent; color: inherit; border-color: #16222f60; height: 24px; font-size: 12px; padding: 0 8px; font-weight: 500 }
.spinner { border: 2px solid #1114; border-top-color: currentColor; width: 18px; height: 18px; border-radius: 50%; animation: spin 1s infinite linear; margin-left: auto }
@keyframes spin { to { transform: rotate(360deg) } }
.area-switch { bottom: var(--baseline); left: var(--inset); width: min(60vw, 850px) }
.switch-caption { font-size: 13px; margin: 0 0 14px; color: #e7ebef }
.switch-caption span { flex: 1; height: 1px; background: var(--line) }
.switch-caption b { color: #c9d4de; font: 13px var(--digits); letter-spacing: .08em }
.switch-caption em { color: #8496a6; margin: 0 3px }
.areas { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px }
.areas button { position: relative; display: grid; justify-items: start; align-content: center; gap: 9px; padding: 0 9%; height: clamp(76px, 10.5vh, 109px); background: #101e2de0; border: 1px solid #d3e3ff38; border-radius: 7px; overflow: hidden; isolation: isolate; transition: border-color .2s, transform .2s }
.areas button:hover { transform: translateY(-3px); border-color: #fff9 }
.area-no { font: 500 14px/1 var(--digits); color: #a5b2c2; letter-spacing: .06em }
.areas strong { font-size: clamp(15px, 1.25vw, 20px); letter-spacing: .06em }
.landmark { position: absolute; right: 0; bottom: 0; width: 56%; height: auto; max-height: 96%; color: #8fa6bf; opacity: .6; z-index: -1; mask-image: linear-gradient(90deg,transparent,black 34%) }
.areas [aria-pressed=true] { border-color: var(--amber); background: linear-gradient(110deg,#352e20f5,#252726eb); box-shadow: inset 0 0 0 .5px var(--amber) }
.areas [aria-pressed=true] :is(.area-no, .landmark) { color: var(--amber); opacity: 1 }
.areas [aria-pressed=true]::before { content: ''; position: absolute; top: 0; left: 9%; height: 3px; width: 30px; background: var(--amber) }
.inspect { bottom: var(--baseline); right: var(--inset); display: flex; align-items: center; text-align: left; gap: 15px; padding: 10px 0; background: none; border: none; font: 600 22px var(--digits); letter-spacing: .05em }
.inspect svg { color: var(--amber); width: 37px }
.inspect small { display: block; font: 12px var(--font); color: #c8d4df }
.inspect-label { border-left: 1px solid var(--line); padding: 3px 0 3px 16px; color: #fff; font: 13px var(--font) }
.inspect:hover .inspect-label { color: var(--amber) }
@media (max-height: 770px) {
  .briefing { --baseline: 48px }
  .brief-body { top: 42% }
  h1 { font-size: 54px; margin: 12px 0 9px }
  .limits { margin: 19px 0 17px }
  .limits dd { font-size: 28px; margin-top: 6px }
  .launch { height: 50px; margin-top: 11px }
  .areas button { height: 72px }
}
@media (max-width: 980px) {
  .brief-body { width: 308px }
  .area-switch { width: 64vw }
  .areas { gap: 9px }
  .inspect-label { display: none }
  .landmark { opacity: .35 }
  .areas [aria-pressed=true] .landmark { opacity: .6 }
}
@media (max-width: 1024px) and (max-aspect-ratio: 1.12) {
  .briefing { --inset: max(20px, 5vw); --baseline: max(64px, env(safe-area-inset-bottom)) }
  .brief-body { top: auto; bottom: calc(var(--baseline) + 87px); transform: none; width: auto; right: var(--inset) }
  .chapter { font-size: 11px; gap: 9px }
  h1 { font-size: 42px; margin: 8px 0 }
  p { font-size: 12px; line-height: 1.6 }
  .limits { margin: 2.4vh 0 1.25vh; font-size: 12px }
  .limits dd { font-size: 26px; margin-top: 6px }
  .limits div + div { padding-left: 19% }
  .assist { font-size: 13px }
  .launch { margin-top: 10px; height: 50px; justify-content: center }
  .launch kbd, .switch-caption { display: none }
  .spinner { margin: 0 }
  .area-switch { width: auto; right: var(--inset) }
  .areas button { height: 65px; gap: 5px }
  .area-no { font-size: 12px }
  .areas strong { font-size: 14px }
  .landmark { width: 70%; right: -16%; opacity: .27; mask-image: linear-gradient(90deg, transparent 15%,black 76%) }
  .inspect { top: 12%; bottom: auto; font-size: 14px; gap: 7px; text-shadow: 0 1px 5px #000 }
  .inspect small { display: none }
  .inspect svg { width: 27px }
}
@media (max-height: 740px) and (max-aspect-ratio: 1.12) {
  .brief-body { bottom: calc(var(--baseline) + 74px) }
  h1 { font-size: 36px }
  .brief-body p, .assist span { display: none }
  .areas button { height: 60px }
  .limits { margin: 12px 0 7px }
  .launch { height: 44px; min-height: 44px }
}
@media (max-height: 600px) and (max-aspect-ratio: 1.12) {
  .chapter { display: none }
  .assist { position: absolute; top: 4px; right: 0 }
}
@media (max-height: 620px) and (min-aspect-ratio: 1.12) {
  .briefing { --baseline: 32px }
  .brief-body { width: 300px; top: 45% }
  .chapter { font-size: 11px }
  h1 { font-size: clamp(30px, 7dvh, 42px); margin: 5px 0 }
  p, .switch-caption, .launch kbd, .inspect-label { display: none }
  .limits { margin: 10px 0 4px; font-size: 11px }
  .limits dd { font-size: 23px; margin-top: 3px }
  .assist { font-size: 12px }
  .launch { height: 40px; min-height: 40px; margin-top: 6px; font-size: 14px }
  .areas button { height: 46px; gap: 6px; display: flex; align-items: center }
  .areas strong { font-size: 13px }
  .area-no { font-size: 11px }
  .inspect { font-size: 15px; padding: 0 }
  .inspect small { font-size: 10px }
}
</style>
