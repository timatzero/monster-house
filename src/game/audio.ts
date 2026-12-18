export type SoundName =
  | 'punch'
  | 'whiff'
  | 'hit'
  | 'poof'
  | 'fire'
  | 'pew'
  | 'empty'
  | 'grab'
  | 'throw'
  | 'smack'
  | 'spawn'
  | 'hurt'
  | 'wave'
  | 'win'
  | 'lose'
  | 'chargeReady';

const MASTER_VOLUME = 0.3;

/** Tiny synthesized sound effects. No audio files needed. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  muted = false;

  unlock(): void {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_VOLUME;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : MASTER_VOLUME;
  }

  private getNoise(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    return buffer;
  }

  private tone(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      type: OscillatorType;
      from: number;
      to?: number;
      duration: number;
      gain?: number;
      delay?: number;
    },
  ): void {
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(Math.max(20, opts.from), t0);
    if (opts.to !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + opts.duration);
    }
    const g = opts.gain ?? 0.3;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(g, t0 + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration);
    osc.connect(env);
    env.connect(dest);
    osc.start(t0);
    osc.stop(t0 + opts.duration + 0.03);
  }

  private noise(
    ctx: AudioContext,
    dest: AudioNode,
    opts: {
      duration: number;
      gain?: number;
      type?: BiquadFilterType;
      from: number;
      to?: number;
      q?: number;
      delay?: number;
    },
  ): void {
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.getNoise(ctx);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'lowpass';
    filter.Q.value = opts.q ?? 0.9;
    filter.frequency.setValueAtTime(Math.max(30, opts.from), t0);
    if (opts.to !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.to), t0 + opts.duration);
    }
    const env = ctx.createGain();
    const g = opts.gain ?? 0.25;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(g, t0 + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration);
    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(t0);
    src.stop(t0 + opts.duration + 0.03);
  }

  play(name: SoundName): void {
    const ctx = this.ctx;
    const dest = this.master;
    if (!ctx || !dest || this.muted || ctx.state === 'closed') return;
    if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);

    switch (name) {
      case 'punch':
        this.noise(ctx, dest, { duration: 0.13, gain: 0.34, from: 1500, to: 240 });
        this.tone(ctx, dest, { type: 'sine', from: 170, to: 62, duration: 0.13, gain: 0.35 });
        break;
      case 'whiff':
        this.noise(ctx, dest, {
          duration: 0.14,
          gain: 0.2,
          type: 'bandpass',
          from: 650,
          to: 1900,
          q: 1.8,
        });
        break;
      case 'hit':
        this.tone(ctx, dest, { type: 'triangle', from: 250, to: 85, duration: 0.15, gain: 0.42 });
        this.noise(ctx, dest, { duration: 0.06, gain: 0.24, type: 'highpass', from: 900 });
        break;
      case 'poof':
        this.noise(ctx, dest, {
          duration: 0.28,
          gain: 0.26,
          type: 'bandpass',
          from: 500,
          to: 2600,
          q: 0.8,
        });
        this.tone(ctx, dest, { type: 'sine', from: 300, to: 760, duration: 0.16, gain: 0.22 });
        break;
      case 'fire':
        this.noise(ctx, dest, {
          duration: 0.5,
          gain: 0.36,
          type: 'bandpass',
          from: 380,
          to: 1900,
          q: 0.7,
        });
        this.tone(ctx, dest, { type: 'sawtooth', from: 130, to: 52, duration: 0.4, gain: 0.24 });
        this.tone(ctx, dest, { type: 'triangle', from: 210, to: 70, duration: 0.3, gain: 0.2 });
        break;
      case 'pew':
        this.noise(ctx, dest, {
          duration: 0.16,
          gain: 0.3,
          type: 'bandpass',
          from: 1500,
          to: 520,
          q: 1.2,
        });
        this.tone(ctx, dest, { type: 'square', from: 880, to: 240, duration: 0.12, gain: 0.12 });
        this.tone(ctx, dest, { type: 'triangle', from: 340, to: 120, duration: 0.14, gain: 0.2 });
        break;
      case 'empty':
        this.tone(ctx, dest, { type: 'square', from: 150, to: 95, duration: 0.05, gain: 0.12 });
        this.noise(ctx, dest, { duration: 0.035, gain: 0.1, type: 'highpass', from: 1800 });
        break;
      case 'grab':
        this.tone(ctx, dest, { type: 'sine', from: 320, to: 640, duration: 0.09, gain: 0.22 });
        break;
      case 'throw':
        this.noise(ctx, dest, {
          duration: 0.22,
          gain: 0.22,
          type: 'bandpass',
          from: 480,
          to: 1700,
          q: 1.4,
        });
        this.tone(ctx, dest, { type: 'sine', from: 220, to: 540, duration: 0.15, gain: 0.16 });
        break;
      case 'smack':
        this.noise(ctx, dest, { duration: 0.2, gain: 0.38, from: 900, to: 170 });
        this.tone(ctx, dest, { type: 'sine', from: 160, to: 58, duration: 0.19, gain: 0.36 });
        this.noise(ctx, dest, { duration: 0.05, gain: 0.22, type: 'highpass', from: 1200 });
        break;
      case 'spawn':
        this.tone(ctx, dest, { type: 'sine', from: 270, to: 620, duration: 0.11, gain: 0.24 });
        this.tone(ctx, dest, {
          type: 'triangle',
          from: 480,
          to: 900,
          duration: 0.1,
          gain: 0.16,
          delay: 0.07,
        });
        break;
      case 'hurt':
        this.tone(ctx, dest, { type: 'square', from: 240, to: 110, duration: 0.22, gain: 0.16 });
        this.noise(ctx, dest, { duration: 0.16, gain: 0.2, from: 420, to: 150 });
        break;
      case 'wave':
        [392, 523.25, 659.25].forEach((f, i) =>
          this.tone(ctx, dest, {
            type: 'triangle',
            from: f,
            duration: 0.16,
            gain: 0.22,
            delay: i * 0.09,
          }),
        );
        break;
      case 'chargeReady':
        this.tone(ctx, dest, { type: 'sine', from: 680, to: 1040, duration: 0.09, gain: 0.16 });
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
          this.tone(ctx, dest, {
            type: 'triangle',
            from: f,
            duration: 0.22,
            gain: 0.24,
            delay: i * 0.11,
          });
          this.tone(ctx, dest, {
            type: 'sine',
            from: f / 2,
            duration: 0.22,
            gain: 0.14,
            delay: i * 0.11,
          });
        });
        break;
      case 'lose':
        [392, 329.63, 261.63, 196].forEach((f, i) =>
          this.tone(ctx, dest, {
            type: 'triangle',
            from: f,
            to: f * 0.9,
            duration: 0.26,
            gain: 0.24,
            delay: i * 0.17,
          }),
        );
        break;
    }
  }
}
