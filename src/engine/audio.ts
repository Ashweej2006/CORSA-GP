import type { BikeSpec, EngineConfig } from '../data/bikes';
import type { BikePhysicsState } from './physics';

/**
 * Procedural Web Audio API motorcycle engine + wind + tire scrub + curb + rain synthesizer.
 * Maps dynamically to RPM, throttle load, gear shifts, and cylinder configuration.
 */
export class MotoAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscSubGain: GainNode | null = null;
  private oscHarmonicGain: GainNode | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private tireFilter: BiquadFilterNode | null = null;
  private curbGain: GainNode | null = null;
  private rainGain: GainNode | null = null;

  private muted = false;
  private active = false;
  private currentConfig: EngineConfig = 'v4';
  private lastGear = 1;

  public unlockAndStart(bike: BikeSpec): void {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.buildGraph();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.setBikeConfig(bike);
    this.active = true;
    this.applyMasterGain();
  }

  private buildGraph(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0001;
    this.masterGain.connect(ctx.destination);

    // Engine voice chain: 3 oscillators -> distortion shaper -> resonant lowpass -> engineGain
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 2.6;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.makeSoftClipCurve(24);
    shaper.oversample = '2x';

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.24;

    this.oscPrimary = ctx.createOscillator();
    this.oscHarmonic = ctx.createOscillator();
    this.oscSub = ctx.createOscillator();

    this.oscHarmonicGain = ctx.createGain();
    this.oscHarmonicGain.gain.value = 0.45;

    this.oscSubGain = ctx.createGain();
    this.oscSubGain.gain.value = 0.52;

    this.oscPrimary.connect(shaper);
    this.oscHarmonic.connect(this.oscHarmonicGain);
    this.oscHarmonicGain.connect(shaper);
    this.oscSub.connect(this.oscSubGain);
    this.oscSubGain.connect(shaper);

    shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.oscPrimary.start();
    this.oscHarmonic.start();
    this.oscSub.start();

    // Shared white-noise buffer for wind, tire scrub, curb rumble, rain hiss
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Wind rush
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 350;
    this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.0001;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();

    // Tire slide scrub
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = noiseBuf;
    tireSrc.loop = true;
    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 1150;
    this.tireFilter.Q.value = 4.2;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0.0001;
    tireSrc.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.masterGain);
    tireSrc.start();

    // Curb rumble
    const curbSrc = ctx.createBufferSource();
    curbSrc.buffer = noiseBuf;
    curbSrc.loop = true;
    const curbFilter = ctx.createBiquadFilter();
    curbFilter.type = 'lowpass';
    curbFilter.frequency.value = 135;
    this.curbGain = ctx.createGain();
    this.curbGain.gain.value = 0.0001;
    curbSrc.connect(curbFilter);
    curbFilter.connect(this.curbGain);
    this.curbGain.connect(this.masterGain);
    curbSrc.start();

    // Rain ambience
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1800;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.0001;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    rainSrc.start();
  }

  private makeSoftClipCurve(amount: number): Float32Array<ArrayBuffer> {
    const n = 256;
    const curve = new Float32Array(new ArrayBuffer(n * 4));
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  public setBikeConfig(bike: BikeSpec): void {
    this.currentConfig = bike.engineConfig;
    if (!this.oscPrimary || !this.oscHarmonic || !this.oscSub) return;

    switch (bike.engineConfig) {
      case 'single':
        this.oscPrimary.type = 'sawtooth';
        this.oscHarmonic.type = 'square';
        this.oscSub.type = 'triangle';
        break;
      case 'parallel-twin':
        this.oscPrimary.type = 'sawtooth';
        this.oscHarmonic.type = 'sawtooth';
        this.oscSub.type = 'triangle';
        break;
      case 'inline-3':
        this.oscPrimary.type = 'sawtooth';
        this.oscHarmonic.type = 'triangle';
        this.oscSub.type = 'sine';
        break;
      case 'v4':
        this.oscPrimary.type = 'sawtooth';
        this.oscHarmonic.type = 'sawtooth';
        this.oscSub.type = 'square';
        break;
      case 'inline-4':
        this.oscPrimary.type = 'sawtooth';
        this.oscHarmonic.type = 'triangle';
        this.oscSub.type = 'sine';
        break;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  public setPaused(paused: boolean): void {
    this.active = !paused;
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.active && !this.muted ? 0.34 : 0.0001;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
  }

  private triggerShiftPop(direction: -1 | 1): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.active) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(direction > 0 ? 155 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.075);
    g.gain.setValueAtTime(direction > 0 ? 0.38 : 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public update(state: BikePhysicsState, bike: BikeSpec, wetMode: boolean): void {
    if (!this.ctx || !this.active || this.muted) return;
    if (
      !this.oscPrimary ||
      !this.oscHarmonic ||
      !this.oscSub ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.windGain ||
      !this.windFilter ||
      !this.tireGain ||
      !this.tireFilter ||
      !this.curbGain ||
      !this.rainGain ||
      !this.oscHarmonicGain ||
      !this.oscSubGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;

    // Trigger exhaust pop on gear change
    if (state.gear !== this.lastGear) {
      this.triggerShiftPop(state.gear > this.lastGear ? 1 : -1);
      this.lastGear = state.gear;
    }

    // Firing frequency depends on engine configuration (4-stroke firing events/sec)
    const rps = state.rpm / 60;
    let baseFreq = rps;
    let harmonicMult = 2.0;
    let subMult = 0.5;

    switch (this.currentConfig) {
      case 'single':
        // 1 firing event per 2 revs -> punchy thumper + buzzy 2x overtone
        baseFreq = rps * 0.55;
        harmonicMult = 2.0;
        subMult = 0.5;
        this.oscHarmonicGain.gain.setTargetAtTime(0.32, now, 0.03);
        this.oscSubGain.gain.setTargetAtTime(0.65, now, 0.03);
        break;
      case 'parallel-twin':
        // 270 deg twin uneven cadence
        baseFreq = rps * 0.95;
        harmonicMult = 1.5;
        subMult = 0.5;
        this.oscHarmonicGain.gain.setTargetAtTime(0.45, now, 0.03);
        this.oscSubGain.gain.setTargetAtTime(0.55, now, 0.03);
        break;
      case 'inline-3':
        // Moto2 triple distinctive 1.5x firing scream
        baseFreq = rps * 1.5;
        harmonicMult = 1.333;
        subMult = 0.666;
        this.oscHarmonicGain.gain.setTargetAtTime(0.52, now, 0.03);
        this.oscSubGain.gain.setTargetAtTime(0.42, now, 0.03);
        break;
      case 'v4':
        // MotoGP V4 growl + high-RPM scream
        baseFreq = rps * 1.85;
        harmonicMult = 1.25; // Uneven V4 firing harmonic interval
        subMult = 0.5;
        this.oscHarmonicGain.gain.setTargetAtTime(0.60, now, 0.03);
        this.oscSubGain.gain.setTargetAtTime(0.48, now, 0.03);
        break;
      case 'inline-4':
        // Smooth turbine inline-4 roar
        baseFreq = rps * 2.0;
        harmonicMult = 1.5;
        subMult = 0.5;
        this.oscHarmonicGain.gain.setTargetAtTime(0.42, now, 0.03);
        this.oscSubGain.gain.setTargetAtTime(0.50, now, 0.03);
        break;
    }

    const clampedBase = Math.max(22, Math.min(1100, baseFreq));
    this.oscPrimary.frequency.setTargetAtTime(clampedBase, now, 0.02);
    this.oscHarmonic.frequency.setTargetAtTime(clampedBase * harmonicMult, now, 0.02);
    this.oscSub.frequency.setTargetAtTime(Math.max(18, clampedBase * subMult), now, 0.02);

    const rpmNorm = Math.max(0, Math.min(1, (state.rpm - bike.idleRpm) / (bike.redlineRpm - bike.idleRpm)));
    const load = state.engineLoad;
    const shiftDip = state.shiftTimer > 0 && state.shiftDirection === 1 ? 0.32 : 1.0;

    // Intake & exhaust filter opens dramatically under load & high RPM
    const cutoff = 260 + rpmNorm * 1950 + load * 1100;
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.03);

    const engVol = (0.14 + load * 0.16 + rpmNorm * 0.14) * shiftDip;
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.025);

    // Wind noise grows with speed squared
    const speedNorm = Math.min(1, state.speedKmh / 310);
    this.windGain.gain.setTargetAtTime(speedNorm * speedNorm * 0.28, now, 0.06);
    this.windFilter.frequency.setTargetAtTime(220 + speedNorm * 950, now, 0.06);

    // Tire scrub / rear slide noise
    const slideLevel = state.rearSlide * Math.min(1, state.speedKmh / 60) * 0.24;
    this.tireGain.gain.setTargetAtTime(slideLevel, now, 0.04);
    this.tireFilter.frequency.setTargetAtTime(wetMode ? 850 : 1280 + state.rearSlide * 380, now, 0.04);

    // Curb & offtrack rumble
    const rumbleLevel =
      state.surface === 'curb'
        ? Math.min(1, state.speedKmh / 90) * 0.35
        : state.surface === 'offtrack'
          ? Math.min(1, state.speedKmh / 70) * 0.28
          : 0.0001;
    this.curbGain.gain.setTargetAtTime(rumbleLevel, now, 0.03);

    // Rain hiss in wet mode
    this.rainGain.gain.setTargetAtTime(wetMode ? 0.045 + speedNorm * 0.035 : 0.0001, now, 0.12);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
