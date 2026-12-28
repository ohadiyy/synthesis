/**
 * ChordPad synth engine.
 * 100% procedural Web Audio API: no samples, no network, no keys.
 *
 * Signal chain:
 *   voices -> low-pass "warmth" filter -> (dry + convolution reverb) -> compressor -> master volume -> limiter
 *
 * The limiter after the volume knob keeps the very loud end clean instead of clipping.
 */

export type PresetId = 'warmPad' | 'softKeys' | 'warmOrgan' | 'strings';

export interface PresetMeta {
  id: PresetId;
  label: string;
  hint: string;
}

export const PRESETS: PresetMeta[] = [
  { id: 'warmPad', label: 'פד חם', hint: 'רך, חם ונעים' },
  { id: 'softKeys', label: 'קלידים רכים', hint: 'בהיר ורך כמו פסנתר חשמלי' },
  { id: 'warmOrgan', label: 'אורגן חם', hint: 'מלא ועשיר' },
  { id: 'strings', label: 'מיתרים', hint: 'חלומי וגדול' },
];

interface Layer {
  type: OscillatorType;
  ratio: number;
  detune: number;
  gain: number;
}

interface SoundDef {
  layers: Layer[];
  attack: number;
  release: number;
  level: number;
}

const SOUNDS: Record<PresetId, SoundDef> = {
  warmPad: {
    layers: [
      { type: 'sine', ratio: 1, detune: 0, gain: 0.55 },
      { type: 'triangle', ratio: 1, detune: -7, gain: 0.3 },
      { type: 'triangle', ratio: 1, detune: 7, gain: 0.3 },
      { type: 'sine', ratio: 2, detune: -3, gain: 0.07 },
    ],
    attack: 0.22,
    release: 0.5,
    level: 0.19,
  },
  softKeys: {
    layers: [
      { type: 'sine', ratio: 1, detune: 0, gain: 0.62 },
      { type: 'sine', ratio: 2, detune: 2, gain: 0.13 },
      { type: 'sine', ratio: 3, detune: -2, gain: 0.05 },
      { type: 'triangle', ratio: 1, detune: 5, gain: 0.1 },
    ],
    attack: 0.014,
    release: 0.3,
    level: 0.19,
  },
  warmOrgan: {
    layers: [
      { type: 'sine', ratio: 1, detune: 0, gain: 0.5 },
      { type: 'sine', ratio: 2, detune: 0, gain: 0.25 },
      { type: 'sine', ratio: 3, detune: 0, gain: 0.11 },
      { type: 'sine', ratio: 4, detune: 0, gain: 0.05 },
      { type: 'triangle', ratio: 1, detune: 4, gain: 0.1 },
    ],
    attack: 0.04,
    release: 0.3,
    level: 0.17,
  },
  strings: {
    layers: [
      { type: 'triangle', ratio: 1, detune: -9, gain: 0.36 },
      { type: 'triangle', ratio: 1, detune: 9, gain: 0.36 },
      { type: 'sine', ratio: 1, detune: 0, gain: 0.3 },
      { type: 'sine', ratio: 2, detune: -5, gain: 0.08 },
      { type: 'sine', ratio: 2, detune: 6, gain: 0.08 },
    ],
    attack: 0.42,
    release: 0.8,
    level: 0.2,
  },
};

interface LiveVoice {
  /** fade = seconds of release. */
  stop(fade: number): void;
}

type HoldableParam = AudioParam & { cancelAndHoldAtTime?: (startTime: number) => AudioParam };

class SynthEngine {
  private ctx: AudioContext | null = null;
  private input: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private master: GainNode | null = null;

  private preset: PresetId = 'warmPad';
  private warmth = 0.6;
  /** 0 = silent, 1 = very loud */
  private volume = 0.6;

  private current: LiveVoice | null = null;
  private previews = new Set<LiveVoice>();

  private metronomeTimer: number | null = null;
  private nextBeat = 0;
  private beat = 0;
  private bpm = 92;

  /** Call from a user gesture (pointerdown/keydown). Safe to call many times. */
  ensure(): AudioContext | null {
    if (!this.ctx) this.build();
    const ctx = this.ctx;
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    return ctx;
  }

  private build(): void {
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    let ctx: AudioContext;
    try {
      ctx = new Ctor();
    } catch {
      return;
    }
    this.ctx = ctx;

    const input = ctx.createGain();
    input.gain.value = 1;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.6;
    filter.frequency.value = this.warmthFreq();

    const dry = ctx.createGain();
    dry.gain.value = 0.8;

    const wet = ctx.createGain();
    wet.gain.value = 0.34;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.buildImpulse(ctx);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 24;
    comp.ratio.value = 3;
    comp.attack.value = 0.008;
    comp.release.value = 0.25;

    const master = ctx.createGain();
    master.gain.value = this.volumeGain();

    // Brick-wall-ish limiter: lets the volume go far above the old level without harsh clipping.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;

    input.connect(filter);
    filter.connect(dry);
    dry.connect(comp);
    filter.connect(convolver);
    convolver.connect(wet);
    wet.connect(comp);
    comp.connect(master);
    master.connect(limiter);
    limiter.connect(ctx.destination);

    this.input = input;
    this.filter = filter;
    this.master = master;
    this.applyWarmth();
  }

  /** Volume knob, 0 (silent) .. 1 (very loud). */
  setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.volumeGain(), this.ctx.currentTime, 0.03);
    }
  }

  /** Quadratic curve: fine control at low volume, up to 3x gain at the top. */
  private volumeGain(): number {
    const v = Math.max(0, Math.min(1, this.volume));
    return v * v * 3;
  }

  private warmthFreq(): number {
    // 480 Hz (very warm) .. ~9.1 kHz (bright)
    return 480 * Math.pow(19, Math.max(0, Math.min(1, this.warmth)));
  }

  private buildImpulse(ctx: AudioContext): AudioBuffer {
    const seconds = 2.6;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let smooth = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const white = Math.random() * 2 - 1;
        // gentle smoothing keeps the reverb tail soft instead of hissy
        smooth = smooth * 0.72 + white * 0.28;
        data[i] = smooth * Math.pow(1 - t, 2.4) * (ch === 0 ? 1 : 0.92);
      }
    }
    return buf;
  }

  setPreset(id: PresetId): void {
    this.preset = id;
  }

  setWarmth(value: number): void {
    this.warmth = Math.max(0, Math.min(1, value));
    this.applyWarmth();
  }

  // (volume API lives next to build() above)

  private applyWarmth(): void {
    if (this.ctx && this.filter) {
      this.filter.frequency.setTargetAtTime(this.warmthFreq(), this.ctx.currentTime, 0.03);
    }
  }

  private createVoice(notes: number[], sound: SoundDef, attackOverride?: number): LiveVoice | null {
    const ctx = this.ctx;
    const input = this.input;
    if (!ctx || !input) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const attack = Math.max(0.008, attackOverride ?? sound.attack);
    const perNote = sound.level / Math.sqrt(Math.max(1, notes.length) / 3);

    const pairs: { osc: OscillatorNode; gain: GainNode }[] = [];
    let stopped = false;

    for (const midi of notes) {
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      for (const layer of sound.layers) {
        const osc = ctx.createOscillator();
        osc.type = layer.type;
        osc.frequency.value = freq * layer.ratio;
        osc.detune.value = layer.detune;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(perNote * layer.gain, now + attack);

        osc.connect(gain);
        gain.connect(input);
        osc.start(now);
        pairs.push({ osc, gain });
      }
    }

    return {
      stop: (fade: number) => {
        if (stopped) return;
        stopped = true;
        const t = ctx.currentTime;
        const f = Math.max(0.03, fade);
        for (const { osc, gain } of pairs) {
          const p = gain.gain as HoldableParam;
          if (typeof p.cancelAndHoldAtTime === 'function') {
            p.cancelAndHoldAtTime(t);
          } else {
            const cur = p.value;
            p.cancelScheduledValues(t);
            p.setValueAtTime(cur, t);
          }
          p.linearRampToValueAtTime(0.0001, t + f);
          try {
            osc.stop(t + f + 0.05);
          } catch {
            /* oscillator already stopped */
          }
        }
        window.setTimeout(() => {
          for (const { osc, gain } of pairs) {
            try {
              osc.disconnect();
              gain.disconnect();
            } catch {
              /* ignore */
            }
          }
        }, (f + 0.25) * 1000);
      },
    };
  }

  /**
   * Play a chord and sustain it until the next chord or stop().
   * The previous chord cross-fades out while the new one rises: no silence gap, no clicks.
   */
  playChord(notes: number[], fade = 0.45): void {
    if (!notes.length) return;
    this.ensure();
    const voice = this.createVoice(notes, SOUNDS[this.preset]);
    if (!voice) return;
    const old = this.current;
    this.current = voice;
    if (old) old.stop(fade);
  }

  stop(fade = 0.4): void {
    const old = this.current;
    this.current = null;
    if (old) old.stop(fade);
  }

  /** Warm ~1.5s sample so the user can hear a chord before adding it. */
  preview(notes: number[]): void {
    if (!notes.length) return;
    this.ensure();
    const sound = SOUNDS[this.preset];
    const fastAttack = Math.min(sound.attack, 0.07);
    const voice = this.createVoice(notes, sound, fastAttack);
    if (!voice) return;
    for (const p of this.previews) p.stop(0.12);
    this.previews.clear();
    this.previews.add(voice);
    const holdMs = Math.max(700, (1.35 - fastAttack) * 1000);
    window.setTimeout(() => {
      if (this.previews.has(voice)) {
        voice.stop(sound.release);
        this.previews.delete(voice);
      }
    }, holdMs);
  }

  stopPreviews(): void {
    for (const p of this.previews) p.stop(0.12);
    this.previews.clear();
  }

  startMetronome(bpm: number): void {
    this.bpm = bpm;
    const ctx = this.ensure();
    if (!ctx || this.metronomeTimer !== null) return;
    this.nextBeat = ctx.currentTime + 0.08;
    this.beat = 0;
    const tick = () => {
      const c = this.ctx;
      if (!c) return;
      const horizon = c.currentTime + 0.25;
      while (this.nextBeat < horizon) {
        this.scheduleClick(this.nextBeat, this.beat % 4 === 0);
        this.nextBeat += 60 / Math.max(30, this.bpm);
        this.beat = (this.beat + 1) % 4;
      }
    };
    tick();
    this.metronomeTimer = window.setInterval(tick, 80);
  }

  setMetronomeBpm(bpm: number): void {
    this.bpm = bpm;
  }

  stopMetronome(): void {
    if (this.metronomeTimer !== null) {
      window.clearInterval(this.metronomeTimer);
      this.metronomeTimer = null;
    }
  }

  private scheduleClick(time: number, accent: boolean): void {
    const ctx = this.ctx;
    const dest = this.master;
    if (!ctx || !dest) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = accent ? 1320 : 880;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.16, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.07);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + 0.09);
  }
}

export const synth = new SynthEngine();
