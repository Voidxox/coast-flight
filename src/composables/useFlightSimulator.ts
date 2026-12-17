import { computed, onBeforeUnmount, onMounted, reactive, readonly, shallowRef, type Ref } from 'vue';
import {
  clamp, COURSES, createFlight, evaluateCourse, stepFlight,
  type FlightInput, type FlightView, type RegionId, type TrackPoint, type WeatherId,
} from '../engine/flight';
import { FlightAudio } from '../engine/audio';
import { appendSortie, loadFlightLog, saveFlightLog, summarizeProgress, type SortieRecord } from '../engine/flightLog';
import type { CesiumFlightScene } from '../engine/CesiumFlightScene';

export function useFlightSimulator(container: Ref<HTMLElement | null>) {
  let state = createFlight();
  const flight = shallowRef({ ...state });
  const track = shallowRef<TrackPoint[]>([]);
  const log = shallowRef<SortieRecord[]>(loadFlightLog());
  const progress = computed(() => summarizeProgress(log.value));
  const session = reactive({
    ready: false, imageryReady: false, started: false, running: false, view: 'chase' as FlightView,
    weather: 'sunset' as WeatherId, guides: true, muted: false,
    error: '', message: '', ground: null as number | null,
    minAltitudeSeen: createFlight().altitude, minAglSeen: null as number | null,
    altitudeViolated: false, aglViolated: false, distanceReached: false,
  });
  const pressed = reactive<Record<string, boolean>>({});
  const helpOpen = shallowRef(false), reviewOpen = shallowRef(false);
  const audio = new FlightAudio();
  let scene: CesiumFlightScene | null = null, destroyed = false, generation = 0, raf = 0, previous = 0, accumulator = 0, lastHud = 0, lastTrack = -1;
  let toastTimer: ReturnType<typeof setTimeout> | undefined, lastNotice = 0, sortieLogged = false;
  const lifecycle = new AbortController(), keys = new Set<string>();
  const touch: FlightInput = { pitch: 0, roll: 0, yaw: 0 };

  function publish() {
    flight.value = { ...state };
    session.ground = scene?.groundHeight ?? null;
    session.imageryReady = scene?.imageryReady ?? false;
  }
  function clearInput() {
    keys.clear();
    for (const k of Object.keys(pressed)) pressed[k] = false;
    touch.pitch = 0; touch.roll = 0; touch.yaw = 0; accumulator = 0;
  }
  function notify(message: string) {
    if (destroyed || performance.now() - lastNotice < 1800) return;
    lastNotice = performance.now(); session.message = message;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { session.message = ''; }, 4500);
  }
  function pause() { session.running = false; clearInput(); audio.update(state, session.view, false); publish(); }
  function setView(view: FlightView) {
    if (!['chase', 'cockpit', 'orbit'].includes(view)) throw new Error('未知视角');
    if (view !== session.view) { audio.unlock(); audio.playClick(); }
    if (view === 'orbit') pause();
    session.view = view; scene?.setView(view, state, !session.started);
  }
  function setWeather(weather: WeatherId) {
    audio.unlock(); audio.playClick();
    session.weather = weather;
    scene?.setWeather(weather);
  }
  function toggleGuides() {
    audio.unlock(); audio.playClick();
    session.guides = !session.guides;
    scene?.setGuides(session.guides);
  }
  function toggleMute() {
    session.muted = !session.muted;
    audio.setMuted(session.muted);
    if (!session.muted) { audio.unlock(); audio.playClick(); }
  }
  function recordTrack(force = false) {
    if (state.elapsed === lastTrack || (!force && state.elapsed - lastTrack < 1)) return;
    const ground = scene?.groundHeight ?? null;
    const agl = ground !== null && Number.isFinite(ground) ? Math.max(0, state.altitude - ground) : null;
    let points = [...track.value, {
      lon: state.lon, lat: state.lat, altitude: state.altitude,
      elapsed: state.elapsed, speed: state.speed, agl,
    }];
    if (points.length > 7200) points = points.filter((_, index) => index % 2 === 0);
    track.value = points; lastTrack = state.elapsed;
  }
  function resetCourseStats() {
    session.minAltitudeSeen = state.altitude;
    session.minAglSeen = null;
    session.altitudeViolated = false;
    session.aglViolated = false;
    session.distanceReached = false;
    sortieLogged = false;
  }
  function commitSortieLog() {
    if (sortieLogged || !session.started || track.value.length < 2) return;
    sortieLogged = true;
    const verdict = evaluateCourse(COURSES[state.region], {
      crashed: state.crashed, distance: state.distance,
      minAltitudeSeen: session.minAltitudeSeen, minAglSeen: session.minAglSeen,
      altitudeViolated: session.altitudeViolated, aglViolated: session.aglViolated,
    });
    const next = appendSortie(log.value, state.region, verdict, state.elapsed);
    log.value = next;
    saveFlightLog(next);
  }
  function reset(region: RegionId = state.region) {
    if (region !== state.region) { audio.unlock(); audio.playClick(); }
    const assist = state.assist;
    state = createFlight(region); state.assist = assist;
    session.started = false; session.running = false; session.message = ''; track.value = []; lastTrack = -1;
    resetCourseStats();
    clearInput(); audio.update(state, session.view, false); scene?.resetGround(); setView('chase'); publish();
  }
  function start() {
    if (!session.ready || (session.started && !state.crashed)) return false;
    audio.unlock(); audio.playClick();
    if (state.crashed) reset();
    resetCourseStats();
    session.started = true; session.running = true;
    if (session.view === 'orbit') setView('chase');
    clearInput(); recordTrack(true); publish(); return true;
  }
  function togglePause() {
    if (!session.started || !session.ready || state.crashed) return;
    audio.unlock(); audio.playClick();
    if (session.view === 'orbit') setView('chase');
    session.running = !session.running; clearInput(); publish();
  }
  function setThrottle(percent: number) { if (Number.isFinite(percent)) state.throttle = clamp(percent / 100, 0, 1); publish(); }
  function setAssist(enabled: boolean) { audio.unlock(); audio.playClick(); state.assist = enabled; publish(); }
  function setTouch(input: FlightInput) { audio.unlock(); Object.assign(touch, input); }
  function showHelp() { pause(); helpOpen.value = true; }
  function showReview() {
    if (track.value.length < 2) return;
    pause(); recordTrack(true); commitSortieLog(); reviewOpen.value = true;
  }

  function frame(now: number) {
    if (destroyed || session.error) return;
    const dt = Math.min((now - previous) / 1000 || 0, .1); previous = now;
    const input: FlightInput = session.running ? {
      pitch: clamp((keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) + (touch.pitch || 0), -1, 1),
      roll: clamp((keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + (touch.roll || 0), -1, 1),
      yaw: clamp((keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0) + (touch.yaw || 0), -1, 1),
      throttle: (keys.has('Equal') || keys.has('NumpadAdd') ? 1 : 0) - (keys.has('Minus') || keys.has('NumpadSubtract') ? 1 : 0),
    } : {};
    if (session.running) {
      accumulator += dt;
      // 积分使用固定步长，避免高刷新率屏幕改变飞机速度和转向行为。
      while (accumulator >= 1 / 60) {
        stepFlight(state, input, 1 / 60, scene?.groundHeight ?? null); accumulator -= 1 / 60;
        if (state.crashed) {
          audio.playCrash();
          pause(); recordTrack(true); commitSortieLog();
          notify('课目中止：已触地。可查看航迹讲评，或空格重新开始。');
          break;
        }
      }
      const course = COURSES[state.region];
      if (state.altitude < session.minAltitudeSeen) session.minAltitudeSeen = state.altitude;
      if (state.altitude < course.minAltitude) {
        if (!session.altitudeViolated) notify(`课目告警：海拔低于 ${course.minAltitude} m`);
        session.altitudeViolated = true;
        audio.playCaution();
      }
      const ground = scene?.groundHeight ?? null;
      if (ground !== null && Number.isFinite(ground)) {
        const aglNow = state.altitude - ground;
        if (session.minAglSeen === null || aglNow < session.minAglSeen) session.minAglSeen = aglNow;
        if (aglNow < course.minAgl) {
          if (!session.aglViolated) notify(`课目告警：离地低于 ${course.minAgl} m`);
          session.aglViolated = true;
          audio.playCaution();
        }
      }
      if (!session.distanceReached && state.distance >= course.minDistance && !state.crashed) {
        session.distanceReached = true;
        audio.playReady();
        notify('航程已达标，可继续巡航或点击「课目讲评」查看成绩。');
      }
      recordTrack();
    }
    audio.update(state, session.view, session.running && !state.crashed);
    scene?.update(state, input, dt, !session.started);
    // 飞行与镜头逐帧更新，Vue 仪表每秒同步十次，避免深度追踪三维对象。
    if (now - lastHud > 100) { publish(); lastHud = now; }
    raf = requestAnimationFrame(frame);
  }

  async function connect() {
    const current = ++generation;
    pause(); cancelAnimationFrame(raf); scene?.destroy(); scene = null;
    session.ready = false; session.error = '';
    try {
      const { CesiumFlightScene } = await import('../engine/CesiumFlightScene');
      if (destroyed || current !== generation || !container.value) return;
      scene = new CesiumFlightScene(container.value, {
        ready: () => { if (!destroyed && current === generation) { session.ready = true; publish(); } },
        error: message => { if (!destroyed && current === generation) { pause(); session.ready = false; session.error = message; } },
        notice: notify,
      }, state);
      scene.setWeather(session.weather);
      scene.setGuides(session.guides);
      previous = performance.now(); raf = requestAnimationFrame(frame);
      await scene.load();
    } catch (error) {
      if (destroyed || current !== generation) return;
      console.error(error); session.error = '三维引擎无法启动，请检查 WebGL 2、硬件加速和网络连接。'; session.ready = false;
    }
  }

  function registerTools() {
    type Tool = { name: string; description: string; inputSchema: object; annotations: { readOnlyHint: boolean }; execute: (input: unknown) => object };
    const context = (document as Document & { modelContext?: { registerTool: (tool: Tool, options: { signal: AbortSignal }) => unknown } }).modelContext;
    if (!context?.registerTool) return;
    const snapshot = () => ({ region: state.region, running: session.running, view: session.view, weather: session.weather, lon: state.lon, lat: state.lat, altitude: Math.round(state.altitude), speedKmh: Math.round(state.speed * 3.6) });
    const tools: Tool[] = [
      { name: 'read_flight_state', description: '读取当前飞行位置和仪表数据。', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true }, execute: input => { if (input && Object.keys(input).length) throw new Error('无需参数'); return snapshot(); } },
      { name: 'set_flight_paused', description: '暂停或继续当前飞行，更新页面中相同的会话状态。', inputSchema: { type: 'object', properties: { paused: { type: 'boolean' } }, required: ['paused'], additionalProperties: false }, annotations: { readOnlyHint: false }, execute: input => {
        if (!input || typeof input !== 'object' || !('paused' in input) || typeof input.paused !== 'boolean' || Object.keys(input).length !== 1) throw new Error('paused 必须是布尔值');
        if (!session.started || state.crashed || !session.ready) throw new Error('当前没有可继续的飞行');
        if (session.running === input.paused) togglePause(); return snapshot();
      } },
    ];
    for (const tool of tools) { try { Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(console.warn); } catch (error) { console.warn(error); } }
  }

  onMounted(() => {
    const signal = lifecycle.signal;
    window.addEventListener('keydown', event => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName) || helpOpen.value || reviewOpen.value) return;
      if (target.tagName === 'BUTTON' && event.code === 'Space') return;
      const accepted = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'Space', 'KeyV', 'KeyR', 'KeyH', 'KeyG', 'KeyM'];
      if (!accepted.includes(event.code)) return; event.preventDefault();
      if (['Space', 'KeyV', 'KeyR', 'KeyH', 'KeyG', 'KeyM'].includes(event.code)) {
        if (event.repeat) return;
        if (event.code === 'Space') state.crashed || !session.started ? start() : togglePause();
        if (event.code === 'KeyV' && session.ready) { const views: FlightView[] = ['chase', 'cockpit', 'orbit']; setView(views[(views.indexOf(session.view) + 1) % 3]); }
        if (event.code === 'KeyR') reset();
        if (event.code === 'KeyH') showHelp();
        if (event.code === 'KeyG') toggleGuides();
        if (event.code === 'KeyM') toggleMute();
        return;
      }
      audio.unlock();
      keys.add(event.code);
      pressed[event.code] = true;
    }, { signal });
    window.addEventListener('keyup', event => {
      keys.delete(event.code);
      if (pressed[event.code]) pressed[event.code] = false;
    }, { signal });
    window.addEventListener('blur', pause, { signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }, { signal });
    registerTools(); void connect();
  });
  onBeforeUnmount(() => {
    destroyed = true; generation++; lifecycle.abort(); clearTimeout(toastTimer); cancelAnimationFrame(raf);
    audio.destroy();
    scene?.destroy(); scene = null; clearInput();
  });

  return {
    flight: readonly(flight), track: readonly(track), session: readonly(session),
    pressed: readonly(pressed), progress, helpOpen, reviewOpen,
    start, pause, togglePause, reset, setView, setWeather, toggleGuides, toggleMute,
    setThrottle, setAssist, setTouch, showHelp, showReview, connect, notify,
  };
}
