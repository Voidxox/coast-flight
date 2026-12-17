import type { FlightState, FlightView } from './flight';

// 纯 Web Audio 合成的引擎与航电提示音，零外部音频依赖，且在无声卡/无手势环境下安全静默。
export class FlightAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private cabinFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private rumbleGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private muted = false;
  private lastCaution = 0;

  get isMuted(): boolean { return this.muted; }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(muted ? 0 : 0.24, now, 0.06);
  }

  unlock(): void {
    if (this.muted || typeof window === 'undefined') return;
    const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      if (!this.ctx) {
        const ctx = new Ctor();
        const master = ctx.createGain();
        master.gain.value = 0.24;
        master.connect(ctx.destination);

        const cabinFilter = ctx.createBiquadFilter();
        cabinFilter.type = 'lowpass';
        cabinFilter.frequency.value = 2400;
        cabinFilter.Q.value = 0.7;
        cabinFilter.connect(master);

        const engineGain = ctx.createGain();
        engineGain.gain.value = 0;
        engineGain.connect(cabinFilter);

        // 双发涡扇低频基音
        const turbineFilter = ctx.createBiquadFilter();
        turbineFilter.type = 'lowpass';
        turbineFilter.frequency.value = 280;
        turbineFilter.connect(engineGain);

        const oscA = ctx.createOscillator();
        oscA.type = 'sawtooth';
        oscA.frequency.value = 74;
        const oscAGain = ctx.createGain();
        oscAGain.gain.value = 0.16;
        oscA.connect(oscAGain).connect(turbineFilter);
        oscA.start();

        const oscB = ctx.createOscillator();
        oscB.type = 'triangle';
        oscB.frequency.value = 111.5;
        const oscBGain = ctx.createGain();
        oscBGain.gain.value = 0.12;
        oscB.connect(oscBGain).connect(turbineFilter);
        oscB.start();

        // 2 秒无缝粉红噪声缓冲用于喷流低吼 + 气动风噪
        const frames = Math.floor(ctx.sampleRate * 2);
        const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < frames; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.950 * b2 + white * 0.048;
          data[i] = (b0 + b1 + b2 + white * 0.018) * 1.4;
        }

        const rumbleSrc = ctx.createBufferSource();
        rumbleSrc.buffer = buffer;
        rumbleSrc.loop = true;
        const rumbleFilter = ctx.createBiquadFilter();
        rumbleFilter.type = 'lowpass';
        rumbleFilter.frequency.value = 180;
        const rumbleGain = ctx.createGain();
        rumbleGain.gain.value = 0.32;
        rumbleSrc.connect(rumbleFilter).connect(rumbleGain).connect(engineGain);
        rumbleSrc.start();

        const windSrc = ctx.createBufferSource();
        windSrc.buffer = buffer;
        windSrc.loop = true;
        const windFilter = ctx.createBiquadFilter();
        windFilter.type = 'bandpass';
        windFilter.frequency.value = 720;
        windFilter.Q.value = 0.9;
        const windGain = ctx.createGain();
        windGain.gain.value = 0.08;
        windSrc.connect(windFilter).connect(windGain).connect(engineGain);
        windSrc.start();

        this.ctx = ctx;
        this.master = master;
        this.cabinFilter = cabinFilter;
        this.engineGain = engineGain;
        this.oscA = oscA;
        this.oscB = oscB;
        this.rumbleFilter = rumbleFilter;
        this.rumbleGain = rumbleGain;
        this.windFilter = windFilter;
        this.windGain = windGain;
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // 无音频硬件或受限环境下静默降级
    }
  }

  update(state: FlightState, view: FlightView, active: boolean): void {
    if (!this.ctx || !this.engineGain || !this.oscA || !this.oscB || !this.rumbleFilter || !this.rumbleGain || !this.windFilter || !this.windGain || !this.cabinFilter) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const targetVol = active && !this.muted && !state.crashed ? 1 : 0;
    this.engineGain.gain.setTargetAtTime(targetVol, now, 0.14);
    if (!targetVol) return;

    const thr = state.throttle;
    const spdNorm = Math.min(1, Math.max(0, (state.speed - 40) / 260));
    this.oscA.frequency.setTargetAtTime(58 + thr * 64 + spdNorm * 14, now, 0.08);
    this.oscB.frequency.setTargetAtTime(88 + thr * 96 + spdNorm * 22, now, 0.08);
    this.rumbleFilter.frequency.setTargetAtTime(140 + thr * 280, now, 0.1);
    this.rumbleGain.gain.setTargetAtTime(0.18 + thr * 0.34, now, 0.1);
    this.windFilter.frequency.setTargetAtTime(460 + spdNorm * 920, now, 0.1);
    this.windGain.gain.setTargetAtTime(0.03 + spdNorm * spdNorm * 0.22, now, 0.1);
    // 座舱视角模拟隔音衰减，追尾视角更开阔
    this.cabinFilter.frequency.setTargetAtTime(view === 'cockpit' ? 920 : 2500, now, 0.12);
  }

  private beep(freq: number, duration: number, gainPeak: number, delay = 0, type: OscillatorType = 'sine'): void {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    try {
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain).connect(this.master);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch { /* ignore */ }
  }

  playClick(): void {
    this.beep(640, 0.028, 0.12, 0, 'triangle');
  }

  playReady(): void {
    this.beep(587.33, 0.12, 0.22, 0, 'sine');
    this.beep(880, 0.22, 0.24, 0.1, 'sine');
  }

  playCaution(): void {
    const now = performance.now();
    if (now - this.lastCaution < 3400) return;
    this.lastCaution = now;
    this.beep(660, 0.09, 0.2, 0, 'triangle');
    this.beep(520, 0.13, 0.2, 0.11, 'triangle');
  }

  playCrash(): void {
    this.beep(190, 0.28, 0.34, 0, 'sawtooth');
    this.beep(110, 0.36, 0.3, 0.08, 'triangle');
  }

  destroy(): void {
    if (!this.ctx) return;
    void this.ctx.close().catch(() => {});
    this.ctx = null;
  }
}
