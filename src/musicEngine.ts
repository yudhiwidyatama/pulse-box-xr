import * as Tone from 'tone';

export type MusicStyle = 'hiit' | 'gym' | 'rift';

export interface MusicStartOptions {
  bpm: number;
  style: MusicStyle;
  routineId: string;
  startOffsetSec?: number;
}

export interface MusicDynamicState {
  multiplier: number;
  combo: number;
  finalTenSec: boolean;
  bossPhase?: 0 | 1 | 2 | 3;
  staggerFrenzy?: boolean;
}

interface MusicPreset {
  chords: string[][];
  bassRoots: string[];
  arpScale: string[];
  kickPattern: number[];
  snarePattern: number[];
  bassPattern: number[];
  filterCeilingHz: number;
  swing: number;
}

const DEFAULT_HIIT_PRESET: MusicPreset = {
  // E minor: Em -> C -> G -> D
  chords: [
    ['E3', 'G3', 'B3'],
    ['C3', 'E3', 'G3'],
    ['G3', 'B3', 'D4'],
    ['D3', 'F#3', 'A3'],
  ],
  bassRoots: ['E2', 'C2', 'G1', 'D2'],
  arpScale: ['E4', 'G4', 'A4', 'B4', 'D5', 'E5', 'B4', 'G4'],
  kickPattern: [1, 0, 0, 0, 0.9, 0, 0, 0, 0.95, 0, 0, 0, 0.9, 0, 0, 0],
  snarePattern: [0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.95, 0, 0, 0],
  bassPattern: [0, 0, 0.9, 0, 0, 0.65, 0.95, 0, 0, 0, 0.9, 0, 0, 0.6, 0.95, 0],
  filterCeilingHz: 15000,
  swing: 0,
};

const DEFAULT_GYM_PRESET: MusicPreset = {
  // D minor: Dm -> Bb -> F -> C
  chords: [
    ['D3', 'F3', 'A3'],
    ['A#2', 'D3', 'F3'],
    ['F3', 'A3', 'C4'],
    ['C3', 'E3', 'G3'],
  ],
  bassRoots: ['D2', 'A#1', 'F1', 'C2'],
  arpScale: ['D4', 'F4', 'G4', 'A4', 'C5', 'D5', 'A4', 'F4'],
  kickPattern: [1, 0, 0, 0, 0.78, 0, 0, 0.45, 0.88, 0, 0.4, 0, 0.78, 0, 0, 0],
  snarePattern: [0, 0, 0, 0, 0.82, 0, 0, 0, 0, 0, 0, 0, 0.86, 0, 0, 0],
  bassPattern: [0.85, 0, 0.65, 0, 0, 0, 0.78, 0, 0.8, 0, 0.6, 0, 0, 0, 0.72, 0],
  filterCeilingHz: 5600,
  swing: 0.14,
};

const DEFAULT_RIFT_PRESET: MusicPreset = {
  // D Phrygian / dark minor ostinato: Dm -> Eb -> F -> Em
  chords: [
    ['D3', 'F3', 'A3'],
    ['D#3', 'G3', 'A#3'],
    ['F3', 'A3', 'C4'],
    ['E3', 'G3', 'A#3'],
  ],
  bassRoots: ['D1', 'D#1', 'F1', 'E1'],
  arpScale: ['D4', 'D#4', 'F4', 'G4', 'A4', 'A#4', 'D5', 'A4'],
  kickPattern: [1, 0, 0, 0, 0.88, 0, 0, 0, 0.92, 0, 0, 0, 0.88, 0, 0.78, 0],
  snarePattern: [0, 0, 0, 0, 0.92, 0, 0, 0, 0, 0, 0, 0, 0.96, 0, 0, 0],
  bassPattern: [0.9, 0, 0.8, 0, 0, 0, 0.85, 0, 0.9, 0, 0.82, 0, 0, 0, 0.92, 0],
  filterCeilingHz: 13500,
  swing: 0,
};

const ROUTINE_PRESETS: Record<string, MusicPreset> = {
  // Runway HIIT
  fundamentals: {
    ...DEFAULT_HIIT_PRESET,
    // A minor: Am -> F -> C -> G
    chords: [
      ['A3', 'C4', 'E4'],
      ['F3', 'A3', 'C4'],
      ['C3', 'E3', 'G3'],
      ['G3', 'B3', 'D4'],
    ],
    bassRoots: ['A1', 'F1', 'C2', 'G1'],
    arpScale: ['A4', 'C5', 'D5', 'E5', 'G5', 'E5', 'D5', 'C5'],
    bassPattern: [0, 0, 0.85, 0, 0, 0, 0.85, 0, 0, 0, 0.85, 0, 0, 0, 0.85, 0],
  },
  'bodycombat-hiit': DEFAULT_HIIT_PRESET,
  'championship-burn': {
    ...DEFAULT_HIIT_PRESET,
    // F# minor: F#m -> D -> E -> C#m
    chords: [
      ['F#3', 'A3', 'C#4'],
      ['D3', 'F#3', 'A3'],
      ['E3', 'G#3', 'B3'],
      ['C#3', 'E3', 'G#3'],
    ],
    bassRoots: ['F#1', 'D2', 'E2', 'C#2'],
    arpScale: ['F#4', 'A4', 'B4', 'C#5', 'E5', 'F#5', 'E5', 'C#5'],
    bassPattern: [0.6, 0, 0.95, 0.55, 0, 0.65, 0.95, 0, 0.6, 0, 0.95, 0.55, 0, 0.7, 0.95, 0.55],
    filterCeilingHz: 16000,
  },
  'endless-pad-drill': {
    ...DEFAULT_HIIT_PRESET,
    // C minor 8-bar progression: Cm -> Ab -> Eb -> Bb -> Fm -> Ab -> G -> G
    chords: [
      ['C3', 'D#3', 'G3'],
      ['G#2', 'C3', 'D#3'],
      ['D#3', 'G3', 'A#3'],
      ['A#2', 'D3', 'F3'],
      ['F3', 'G#3', 'C4'],
      ['G#2', 'C3', 'D#3'],
      ['G2', 'B2', 'D3'],
      ['G2', 'B2', 'D3'],
    ],
    bassRoots: ['C2', 'G#1', 'D#2', 'A#1', 'F1', 'G#1', 'G1', 'G1'],
    arpScale: ['C4', 'D#4', 'F4', 'G4', 'A#4', 'C5', 'G4', 'D#4'],
  },

  // Live Mitt Drills
  'mitt-pad-101': DEFAULT_GYM_PRESET,
  'mitt-pro-combos': {
    ...DEFAULT_GYM_PRESET,
    // G minor: Gm -> Eb -> F -> Dm
    chords: [
      ['G3', 'A#3', 'D4'],
      ['D#3', 'G3', 'A#3'],
      ['F3', 'A3', 'C4'],
      ['D3', 'F3', 'A3'],
    ],
    bassRoots: ['G1', 'D#2', 'F1', 'D2'],
    arpScale: ['G4', 'A#4', 'C5', 'D5', 'F5', 'D5', 'C5', 'A#4'],
    filterCeilingHz: 6200,
  },
  'mitt-blind-iq': {
    ...DEFAULT_GYM_PRESET,
    // C minor kept warm & subdued in vocal presence band
    chords: [
      ['C3', 'D#3', 'G3'],
      ['G#2', 'C3', 'D#3'],
      ['F3', 'G#3', 'C4'],
      ['G2', 'A#2', 'D3'],
    ],
    bassRoots: ['C2', 'G#1', 'F1', 'G1'],
    arpScale: ['C4', 'D#4', 'G4', 'A#4', 'C5', 'A#4', 'G4', 'D#4'],
    filterCeilingHz: 4200,
  },
  'mitt-burnout': {
    ...DEFAULT_GYM_PRESET,
    // E minor faster pocket
    chords: [
      ['E3', 'G3', 'B3'],
      ['C3', 'E3', 'G3'],
      ['D3', 'F#3', 'A3'],
      ['B2', 'D3', 'F#3'],
    ],
    bassRoots: ['E2', 'C2', 'D2', 'B1'],
    arpScale: ['E4', 'G4', 'A4', 'B4', 'D5', 'E5', 'D5', 'B4'],
    kickPattern: [1, 0, 0, 0, 0.85, 0, 0.45, 0, 0.92, 0, 0.4, 0, 0.85, 0, 0.5, 0],
    filterCeilingHz: 7600,
    swing: 0.1,
  },

  // Fantasy Rift Combat
  'rift-skirmish': {
    ...DEFAULT_RIFT_PRESET,
    chords: [
      ['D3', 'F3', 'A3'],
      ['A#2', 'D3', 'F3'],
      ['C3', 'E3', 'G3'],
      ['A2', 'C#3', 'E3'],
    ],
    bassRoots: ['D1', 'A#1', 'C2', 'A1'],
    arpScale: ['D4', 'F4', 'G4', 'A4', 'C5', 'D5', 'A4', 'F4'],
  },
  'rift-citadel': DEFAULT_RIFT_PRESET,
  'rift-wyrm-boss': {
    ...DEFAULT_RIFT_PRESET,
    // D Phrygian / harmonic minor tension
    chords: [
      ['D3', 'F3', 'A3'],
      ['D#3', 'G3', 'A#3'],
      ['A#2', 'D3', 'F3'],
      ['A2', 'C#3', 'E3'],
    ],
    bassRoots: ['D1', 'D#1', 'A#1', 'A1'],
    arpScale: ['D4', 'D#4', 'F4', 'G4', 'A4', 'A#4', 'C#5', 'D5'],
    kickPattern: [1, 0, 0, 0, 0.95, 0, 0, 0.45, 1, 0, 0, 0, 0.92, 0, 0.85, 0],
    filterCeilingHz: 15500,
  },
  'rift-endless': {
    ...DEFAULT_RIFT_PRESET,
    // C# minor
    chords: [
      ['C#3', 'E3', 'G#3'],
      ['A2', 'C#3', 'E3'],
      ['B2', 'D#3', 'F#3'],
      ['G#2', 'C3', 'D#3'],
    ],
    bassRoots: ['C#1', 'A1', 'B1', 'G#1'],
    arpScale: ['C#4', 'E4', 'F#4', 'G#4', 'B4', 'C#5', 'G#4', 'E4'],
  },
};

function getPreset(style: MusicStyle, routineId: string): MusicPreset {
  return (
    ROUTINE_PRESETS[routineId] ??
    (style === 'rift'
      ? DEFAULT_RIFT_PRESET
      : style === 'gym'
        ? DEFAULT_GYM_PRESET
        : DEFAULT_HIIT_PRESET)
  );
}

/**
 * Adaptive Tone.js procedural workout music engine with sample-accurate Transport
 * scheduling, mode/routine-specific 5-stem arrangements, dynamic combo layering,
 * and automatic voice ducking. Lazily initializes nodes only after binding the
 * shared Web Audio AudioContext.
 */
export class ToneMusicEngine {
  private initialized = false;
  private failed = false;
  private playing = false;
  private muted = false;
  private voiceDucking = false;

  private currentStyle: MusicStyle = 'hiit';
  private currentRoutineId = 'bodycombat-hiit';
  private currentBpm = 126;
  private currentPreset: MusicPreset = DEFAULT_HIIT_PRESET;

  private lastStepTime = -1;
  private appliedTier = -1;
  private appliedStyle: MusicStyle | null = null;
  private appliedRoutineId = '';
  private currentBossPhase: 0 | 1 | 2 | 3 = 0;
  private currentStaggerFrenzy = false;
  private prevFinalTenSec = false;
  private prevBossPhase: 0 | 1 | 2 | 3 = 0;

  // Tone.js audio graph nodes (instantiated lazily in ensureGraph)
  private loop: Tone.Loop | null = null;
  private kickSynth: Tone.MembraneSynth | null = null;
  private snareSynth: Tone.NoiseSynth | null = null;
  private snareFilter: Tone.Filter | null = null;
  private hatSynth: Tone.NoiseSynth | null = null;
  private hatFilter: Tone.Filter | null = null;
  private riftAccentSynth: Tone.MetalSynth | null = null;
  private bassSynth: Tone.MonoSynth | null = null;
  private chordSynth: Tone.PolySynth<Tone.Synth> | null = null;
  private leadSynth: Tone.PolySynth<Tone.Synth> | null = null;
  private riserSynth: Tone.NoiseSynth | null = null;
  private riserFilter: Tone.Filter | null = null;

  private drumBus: Tone.Gain | null = null;
  private sidechainGain: Tone.Gain | null = null;
  private chordGain: Tone.Gain | null = null;
  private leadDelay: Tone.FeedbackDelay | null = null;
  private leadGain: Tone.Gain | null = null;
  private musicFilter: Tone.Filter | null = null;
  private masterBus: Tone.Gain | null = null;
  private voiceDuckGain: Tone.Gain | null = null;
  private muteGain: Tone.Gain | null = null;
  private compressor: Tone.Compressor | null = null;
  private limiter: Tone.Limiter | null = null;

  public hasFailed(): boolean {
    return this.failed;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  private ensureGraph(rawCtx: AudioContext): boolean {
    if (this.failed) return false;
    if (this.initialized) {
      if (rawCtx.state === 'suspended') {
        void rawCtx.resume();
      }
      return true;
    }

    try {
      Tone.setContext(rawCtx);
      const toneCtx = Tone.getContext();
      toneCtx.lookAhead = 0.06;

      this.limiter = new Tone.Limiter(-1).toDestination();
      this.compressor = new Tone.Compressor({
        threshold: -18,
        ratio: 3,
        attack: 0.015,
        release: 0.14,
      }).connect(this.limiter);
      this.muteGain = new Tone.Gain(this.muted ? 0 : 1).connect(this.compressor);
      this.voiceDuckGain = new Tone.Gain(this.voiceDucking ? 0.45 : 1).connect(this.muteGain);
      this.masterBus = new Tone.Gain(0.52).connect(this.voiceDuckGain);

      this.drumBus = new Tone.Gain(0.95).connect(this.masterBus);
      this.musicFilter = new Tone.Filter({
        type: 'lowpass',
        frequency: 2600,
        Q: 1.1,
      }).connect(this.masterBus);
      this.sidechainGain = new Tone.Gain(1).connect(this.musicFilter);

      this.kickSynth = new Tone.MembraneSynth({
        pitchDecay: 0.055,
        octaves: 5.5,
        oscillator: { type: 'sine' },
        envelope: {
          attack: 0.002,
          decay: 0.2,
          sustain: 0.01,
          release: 0.12,
        },
        volume: -2,
      }).connect(this.masterBus);

      this.snareFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 1450,
        Q: 0.9,
      }).connect(this.drumBus);
      this.snareSynth = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: {
          attack: 0.002,
          decay: 0.13,
          sustain: 0,
          release: 0.05,
        },
        volume: -12,
      }).connect(this.snareFilter);

      this.hatFilter = new Tone.Filter({
        type: 'highpass',
        frequency: 7200,
        Q: 0.7,
      }).connect(this.drumBus);
      this.hatSynth = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: {
          attack: 0.001,
          decay: 0.05,
          sustain: 0,
          release: 0.02,
        },
        volume: -19,
      }).connect(this.hatFilter);

      this.riftAccentSynth = new Tone.MetalSynth({
        harmonicity: 5.1,
        modulationIndex: 26,
        resonance: 3400,
        octaves: 1.4,
        envelope: {
          attack: 0.001,
          decay: 0.07,
          release: 0.03,
        },
        volume: -24,
      }).connect(this.drumBus);

      this.bassSynth = new Tone.MonoSynth({
        oscillator: { type: 'sawtooth' },
        filter: {
          Q: 2.2,
          type: 'lowpass',
          rolloff: -24,
        },
        envelope: {
          attack: 0.005,
          decay: 0.16,
          sustain: 0.25,
          release: 0.08,
        },
        filterEnvelope: {
          attack: 0.005,
          decay: 0.14,
          sustain: 0.2,
          release: 0.08,
          baseFrequency: 95,
          octaves: 2.5,
        },
        volume: -9,
      }).connect(this.sidechainGain);

      this.chordGain = new Tone.Gain(0).connect(this.sidechainGain);
      this.chordSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: {
          attack: 0.02,
          decay: 0.28,
          sustain: 0.35,
          release: 0.38,
        },
        volume: -14,
      }).connect(this.chordGain);
      this.chordSynth.maxPolyphony = 4;

      this.leadGain = new Tone.Gain(0).connect(this.musicFilter);
      this.leadDelay = new Tone.FeedbackDelay({
        delayTime: '8n.',
        feedback: 0.22,
        wet: 0.2,
      }).connect(this.leadGain);
      this.leadSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: {
          attack: 0.004,
          decay: 0.14,
          sustain: 0.08,
          release: 0.18,
        },
        volume: -15,
      }).connect(this.leadDelay);
      this.leadSynth.maxPolyphony = 4;

      this.riserFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 300,
        Q: 1.5,
      }).connect(this.masterBus);
      this.riserSynth = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: {
          attack: 0.08,
          decay: 0.1,
          sustain: 0.85,
          release: 0.12,
        },
        volume: -15,
      }).connect(this.riserFilter);

      this.loop = new Tone.Loop((time) => {
        this.onSixteenthStep(time);
      }, '16n').start(0);

      this.initialized = true;
      return true;
    } catch (err) {
      this.handleFailure(err);
      return false;
    }
  }

  private handleFailure(err: unknown): void {
    console.warn('[ToneMusicEngine] Disabling Tone.js music after error:', err);
    this.failed = true;
    this.playing = false;
    this.disposeGraph();
  }

  private disposeGraph(): void {
    try {
      Tone.getTransport().stop();
    } catch {
      // Ignore transport teardown errors
    }
    const nodes: Array<{ dispose: () => void } | null> = [
      this.loop,
      this.kickSynth,
      this.snareSynth,
      this.snareFilter,
      this.hatSynth,
      this.hatFilter,
      this.riftAccentSynth,
      this.bassSynth,
      this.chordSynth,
      this.leadSynth,
      this.leadDelay,
      this.riserSynth,
      this.riserFilter,
      this.drumBus,
      this.sidechainGain,
      this.chordGain,
      this.leadGain,
      this.musicFilter,
      this.masterBus,
      this.voiceDuckGain,
      this.muteGain,
      this.compressor,
      this.limiter,
    ];
    for (const node of nodes) {
      if (!node) continue;
      try {
        node.dispose();
      } catch {
        // Ignore individual dispose errors
      }
    }
    this.loop = null;
    this.kickSynth = null;
    this.snareSynth = null;
    this.snareFilter = null;
    this.hatSynth = null;
    this.hatFilter = null;
    this.riftAccentSynth = null;
    this.bassSynth = null;
    this.chordSynth = null;
    this.leadSynth = null;
    this.leadDelay = null;
    this.riserSynth = null;
    this.riserFilter = null;
    this.drumBus = null;
    this.sidechainGain = null;
    this.chordGain = null;
    this.leadGain = null;
    this.musicFilter = null;
    this.masterBus = null;
    this.voiceDuckGain = null;
    this.muteGain = null;
    this.compressor = null;
    this.limiter = null;
    this.initialized = false;
  }

  private safeTrigger(fn: () => void): void {
    try {
      fn();
    } catch {
      // Swallow transient overlap errors inside the audio step callback
    }
  }

  private applyStyleTone(style: MusicStyle, preset: MusicPreset): void {
    if (!this.masterBus || !this.bassSynth || !this.chordSynth || !this.leadSynth) return;

    const baseGain = style === 'gym' ? 0.35 : style === 'rift' ? 0.54 : 0.52;
    this.masterBus.gain.rampTo(baseGain, 0.08);

    if (style === 'rift') {
      this.bassSynth.set({
        oscillator: { type: 'fmsawtooth' },
        filterEnvelope: { baseFrequency: 80, octaves: 2.9 },
      });
      this.chordSynth.set({
        oscillator: { type: 'sawtooth' },
        volume: -17,
      });
      this.leadSynth.set({
        oscillator: { type: 'sawtooth' },
        volume: -16,
      });
    } else if (style === 'gym') {
      this.bassSynth.set({
        oscillator: { type: 'triangle' },
        filterEnvelope: { baseFrequency: 110, octaves: 2.0 },
      });
      this.chordSynth.set({
        oscillator: { type: 'sine' },
        volume: -14,
      });
      this.leadSynth.set({
        oscillator: { type: 'triangle' },
        volume: -17,
      });
    } else {
      this.bassSynth.set({
        oscillator: { type: 'sawtooth' },
        filterEnvelope: { baseFrequency: 95, octaves: 2.6 },
      });
      this.chordSynth.set({
        oscillator: { type: 'triangle' },
        volume: -14,
      });
      this.leadSynth.set({
        oscillator: { type: 'triangle' },
        volume: -15,
      });
    }

    const transport = Tone.getTransport();
    transport.swing = preset.swing;
    transport.swingSubdivision = '16n';
  }

  private applyDynamicsTier(tier: number, style: MusicStyle, preset: MusicPreset): void {
    if (!this.musicFilter || !this.chordGain || !this.leadGain) return;

    const rawCutoffs = [2200, 5200, 10500, 15000];
    const targetCutoff = Math.min(preset.filterCeilingHz, rawCutoffs[tier] ?? 2200);
    const chordLevels = style === 'gym' ? [0.18, 0.42, 0.62, 0.72] : [0.08, 0.48, 0.75, 0.92];
    const leadLevels = style === 'gym' ? [0.0, 0.16, 0.34, 0.5] : [0.0, 0.3, 0.62, 0.9];

    this.musicFilter.frequency.rampTo(targetCutoff, 0.35);
    this.chordGain.gain.rampTo(chordLevels[tier] ?? 0, 0.4);
    this.leadGain.gain.rampTo(leadLevels[tier] ?? 0, 0.35);
  }

  private triggerTransitionSweep(time: number, durationSec: number): void {
    if (!this.riserSynth || !this.riserFilter || this.muted) return;
    this.safeTrigger(() => {
      this.riserFilter!.frequency.cancelScheduledValues(time);
      this.riserFilter!.frequency.setValueAtTime(360, time);
      this.riserFilter!.frequency.exponentialRampToValueAtTime(3600, time + durationSec);
      this.riserSynth!.triggerAttackRelease(durationSec, time, 0.28);
    });
  }

  private onSixteenthStep(time: number): void {
    if (!this.playing || this.muted || time <= this.lastStepTime + 0.0005) return;
    this.lastStepTime = time;

    const transport = Tone.getTransport();
    const ticksPer16th = Math.max(1, transport.PPQ / 4);
    const sixteenth = Math.max(0, Math.round(transport.ticks / ticksPer16th));
    const stepInBar = sixteenth % 16;
    const barIndex = Math.floor(sixteenth / 16);
    const barInPhrase = barIndex % 4;
    const isAltPhrase = Math.floor(barIndex / 4) % 2 === 1;
    const isFillBar = barInPhrase === 3;
    const preset = this.currentPreset;
    const style = this.currentStyle;
    const tier = Math.max(0, Math.min(3, this.appliedTier < 0 ? 0 : this.appliedTier));

    const chordIdx = barIndex % preset.chords.length;
    const chord = preset.chords[chordIdx];
    const bassRoot = preset.bassRoots[chordIdx];

    // 1. Kick + Sidechain Pump
    let kickVel = preset.kickPattern[stepInBar] ?? 0;
    if (style === 'rift' && this.currentBossPhase === 3 && stepInBar === 15) {
      kickVel = Math.max(kickVel, 0.72);
    }
    if (kickVel > 0 && this.kickSynth) {
      const kickNote = style === 'rift' ? (stepInBar === 0 ? 'A0' : 'D1') : 'C1';
      this.safeTrigger(() => {
        this.kickSynth!.triggerAttackRelease(kickNote, '8n', time, kickVel);
      });
      if (this.sidechainGain && style !== 'gym') {
        this.safeTrigger(() => {
          this.sidechainGain!.gain.cancelScheduledValues(time);
          this.sidechainGain!.gain.setValueAtTime(0.42, time);
          this.sidechainGain!.gain.linearRampToValueAtTime(1.0, time + 0.13);
        });
      }
    }

    // 2. Snare (plus crisp 4th-bar fill)
    let snareVel = preset.snarePattern[stepInBar] ?? 0;
    if (isFillBar && stepInBar >= 12) {
      if (stepInBar === 12) snareVel = Math.max(snareVel, 0.9);
      else if (stepInBar === 14) snareVel = 0.62;
      else if (stepInBar === 15) snareVel = 0.85;
    }
    if (tier === 0 && style === 'hiit' && stepInBar === 4) {
      snareVel *= 0.6;
    }
    if (snareVel > 0 && this.snareSynth) {
      this.safeTrigger(() => {
        this.snareSynth!.triggerAttackRelease('16n', time, snareVel);
      });
    }

    // 3. Hi-Hats (denser at higher tiers & final 10s)
    if (this.hatSynth) {
      let hatVel = 0;
      if (stepInBar % 4 === 2) {
        hatVel = style === 'gym' ? 0.52 : 0.75;
      } else if (stepInBar % 2 === 0) {
        hatVel = style === 'gym' ? 0.25 : 0.34;
      } else if (tier >= 2 || this.prevFinalTenSec || this.currentStaggerFrenzy) {
        hatVel = 0.24;
      }
      if (hatVel > 0) {
        this.safeTrigger(() => {
          this.hatSynth!.triggerAttackRelease(stepInBar % 4 === 2 ? '16n' : '32n', time, hatVel);
        });
      }
    }

    // 4. Rift Metallic Accent on phrase downbeats (every bar in Boss Phase 2-3)
    if (
      style === 'rift' &&
      this.riftAccentSynth &&
      stepInBar === 0 &&
      (barInPhrase === 0 || this.currentBossPhase >= 2)
    ) {
      this.safeTrigger(() => {
        this.riftAccentSynth!.triggerAttackRelease('C6', '32n', time, 0.55);
      });
    }

    // 5. Bass Synth (with subtle octave lift on alternate 4-bar phrases)
    const bassVel = preset.bassPattern[stepInBar] ?? 0;
    if (bassVel > 0 && this.bassSynth) {
      let note = bassRoot;
      if (isAltPhrase && (stepInBar === 10 || stepInBar === 14) && style !== 'rift') {
        const match = /^([A-G]#?)(\d)$/.exec(bassRoot);
        if (match) {
          note = `${match[1]}${Number(match[2]) + 1}`;
        }
      }
      this.safeTrigger(() => {
        this.bassSynth!.triggerAttackRelease(note, '16n', time, bassVel);
      });
    }

    // 6. Chord Stabs / Pads
    if (this.chordSynth && chord.length > 0) {
      const shouldPlayChord =
        style === 'rift'
          ? stepInBar === 0
          : style === 'gym'
            ? stepInBar === 0 || stepInBar === 10
            : stepInBar === 0 || (tier >= 1 && stepInBar === 6) || (tier >= 2 && stepInBar === 12);

      if (shouldPlayChord) {
        const dur = style === 'rift' ? '2n' : style === 'gym' ? '4n' : stepInBar === 0 ? '4n' : '8n';
        const vel = style === 'gym' ? 0.45 : stepInBar === 0 ? 0.65 : 0.48;
        this.safeTrigger(() => {
          this.chordSynth!.triggerAttackRelease(chord, dur, time, vel);
        });
      }
    }

    // 7. Melodic Arpeggio / Lead (fades in at tier 1+, denser at tier 2-3 & Stagger Frenzy)
    if (this.leadSynth && tier >= 1) {
      const arpSteps =
        this.currentStaggerFrenzy || tier >= 3
          ? stepInBar % 2 === 0 || (isAltPhrase && stepInBar === 15)
          : tier === 2
            ? stepInBar % 2 === 0
            : stepInBar % 4 === 0 || stepInBar === 10;

      if (arpSteps) {
        const scale = preset.arpScale;
        const idx =
          (Math.floor(stepInBar / 2) + (isAltPhrase ? 2 : 0) + barInPhrase) % scale.length;
        const note = scale[idx];
        const vel = this.currentStaggerFrenzy ? 0.72 : tier >= 2 ? 0.56 : 0.38;
        this.safeTrigger(() => {
          this.leadSynth!.triggerAttackRelease(note, '16n', time, vel);
        });
      }
    }
  }

  public start(rawCtx: AudioContext, opts: MusicStartOptions): boolean {
    if (!this.ensureGraph(rawCtx)) return false;

    try {
      const transport = Tone.getTransport();
      transport.stop();

      this.currentBpm = opts.bpm;
      this.currentStyle = opts.style;
      this.currentRoutineId = opts.routineId;
      this.currentPreset = getPreset(opts.style, opts.routineId);
      this.appliedStyle = opts.style;
      this.appliedRoutineId = opts.routineId;
      this.appliedTier = 0;
      this.currentBossPhase = 0;
      this.currentStaggerFrenzy = false;
      this.prevFinalTenSec = false;
      this.prevBossPhase = 0;

      transport.bpm.value = opts.bpm;
      this.applyStyleTone(opts.style, this.currentPreset);
      this.applyDynamicsTier(0, opts.style, this.currentPreset);

      const offsetSec = Math.max(0, opts.startOffsetSec ?? 0);
      transport.seconds = offsetSec;

      this.playing = true;
      transport.start('+0.02');
      return true;
    } catch (err) {
      this.handleFailure(err);
      return false;
    }
  }

  public pause(): void {
    this.playing = false;
    if (!this.initialized || this.failed) return;
    try {
      Tone.getTransport().pause();
      this.chordSynth?.releaseAll();
      this.leadSynth?.releaseAll();
    } catch {
      // Ignore pause errors
    }
  }

  public resume(rawCtx: AudioContext, offsetSec: number, opts?: MusicStartOptions): boolean {
    if (this.failed) return false;
    if (
      !this.initialized ||
      (opts &&
        (opts.bpm !== this.currentBpm ||
          opts.style !== this.currentStyle ||
          opts.routineId !== this.currentRoutineId))
    ) {
      if (!opts) return false;
      return this.start(rawCtx, { ...opts, startOffsetSec: offsetSec });
    }

    try {
      if (rawCtx.state === 'suspended') {
        void rawCtx.resume();
      }
      const transport = Tone.getTransport();
      const targetSec = Math.max(0, offsetSec);
      if (Math.abs(transport.seconds - targetSec) > 0.04) {
        transport.seconds = targetSec;
      }
      this.playing = true;
      transport.start('+0.02');
      return true;
    } catch (err) {
      this.handleFailure(err);
      return false;
    }
  }

  public stop(): void {
    this.playing = false;
    this.prevFinalTenSec = false;
    this.prevBossPhase = 0;
    this.currentBossPhase = 0;
    this.currentStaggerFrenzy = false;
    if (!this.initialized || this.failed) return;
    try {
      Tone.getTransport().stop();
      this.chordSynth?.releaseAll();
      this.leadSynth?.releaseAll();
    } catch {
      // Ignore stop errors
    }
  }

  public updateDynamics(state: MusicDynamicState): void {
    if (!this.initialized || this.failed || !this.playing) return;

    const mult = state.multiplier;
    let tier = mult >= 8 ? 3 : mult >= 4 ? 2 : mult >= 2 ? 1 : 0;

    const bossPhase = state.bossPhase ?? 0;
    if (bossPhase === 2) tier = Math.max(tier, 1);
    else if (bossPhase === 3) tier = Math.max(tier, 2);

    if (state.finalTenSec) tier = Math.max(tier, 2);
    if (state.staggerFrenzy) tier = 3;

    this.currentBossPhase = bossPhase;
    this.currentStaggerFrenzy = Boolean(state.staggerFrenzy);

    const needsSweep =
      (state.finalTenSec && !this.prevFinalTenSec) || (bossPhase > this.prevBossPhase && bossPhase >= 2);
    this.prevFinalTenSec = state.finalTenSec;
    this.prevBossPhase = bossPhase;

    if (needsSweep) {
      this.triggerTransitionSweep(Tone.now() + 0.02, 0.45);
    }

    if (
      tier !== this.appliedTier ||
      this.currentStyle !== this.appliedStyle ||
      this.currentRoutineId !== this.appliedRoutineId
    ) {
      this.appliedTier = tier;
      this.appliedStyle = this.currentStyle;
      this.appliedRoutineId = this.currentRoutineId;
      this.applyDynamicsTier(tier, this.currentStyle, this.currentPreset);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.muteGain) {
      this.safeTrigger(() => {
        this.muteGain!.gain.rampTo(muted ? 0 : 1, 0.02);
      });
    }
  }

  public setVoiceDucking(speaking: boolean): void {
    this.voiceDucking = speaking;
    if (this.voiceDuckGain) {
      this.safeTrigger(() => {
        this.voiceDuckGain!.gain.rampTo(speaking ? 0.45 : 1.0, speaking ? 0.05 : 0.25);
      });
    }
  }

  public playCountdownRiser(rawCtx: AudioContext, durationSec: number): void {
    if (this.muted || !this.ensureGraph(rawCtx)) return;
    if (!this.riserSynth || !this.riserFilter) return;
    const dur = Math.max(0.4, Math.min(3.5, durationSec));
    const now = Tone.now() + 0.02;
    this.safeTrigger(() => {
      this.riserFilter!.frequency.cancelScheduledValues(now);
      this.riserFilter!.frequency.setValueAtTime(280, now);
      this.riserFilter!.frequency.exponentialRampToValueAtTime(3200, now + dur);
      this.riserSynth!.triggerAttackRelease(dur, now, 0.32);
    });
  }

  public playSummaryChord(rawCtx: AudioContext, style: MusicStyle): void {
    if (this.muted || !this.ensureGraph(rawCtx)) return;
    if (!this.chordSynth || !this.chordGain || !this.musicFilter) return;
    const now = Tone.now() + 0.02;
    const notes =
      style === 'rift'
        ? ['D3', 'A3', 'D4']
        : style === 'gym'
          ? ['F3', 'A3', 'C4']
          : ['E3', 'G#3', 'B3'];
    this.safeTrigger(() => {
      this.musicFilter!.frequency.rampTo(6000, 0.1);
      this.chordGain!.gain.rampTo(0.85, 0.06);
      this.chordSynth!.triggerAttackRelease(notes, '1.4s', now, 0.72);
    });
  }

  public playPreview(rawCtx: AudioContext): boolean {
    if (this.muted) return true;
    if (!this.ensureGraph(rawCtx)) return false;
    if (!this.chordSynth || !this.chordGain || !this.musicFilter || !this.kickSynth) return false;
    const now = Tone.now() + 0.02;
    this.safeTrigger(() => {
      this.musicFilter!.frequency.rampTo(6800, 0.05);
      this.chordGain!.gain.rampTo(0.85, 0.04);
      this.kickSynth!.triggerAttackRelease('C1', '8n', now, 0.72);
      this.chordSynth!.triggerAttackRelease(['E3', 'G3', 'B3'], '0.4s', now, 0.65);
    });
    return true;
  }

  public getTransportSeconds(rawCtx: AudioContext | null): number | null {
    if (!this.playing || this.failed || !this.initialized) return null;
    if (!rawCtx || rawCtx.state !== 'running') return null;
    const transport = Tone.getTransport();
    if (transport.state !== 'started') return null;
    const sec = transport.seconds;
    return Number.isFinite(sec) ? sec : null;
  }
}
