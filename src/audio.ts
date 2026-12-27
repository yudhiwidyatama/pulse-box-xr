import { ToneMusicEngine } from './musicEngine';
import type { MusicDynamicState, MusicStartOptions, MusicStyle } from './musicEngine';
import type { HitJudgment, MusicEngine } from './types';

export class WorkoutAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;

  private lastQuarterBeatIndex = -1;
  private musicEngine: MusicEngine = 'tone';
  private toneAutoFallback = false;
  private readonly toneMusic = new ToneMusicEngine();
  private activeMusicOpts: MusicStartOptions | null = null;

  public onMusicFallback?: (reason: string) => void;

  public ensureInitialized(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public getAudioContext(): AudioContext | null {
    this.ensureInitialized();
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.toneMusic.setMuted(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public resetBeatTracker(beatOffset = 0): void {
    this.lastQuarterBeatIndex = beatOffset > 0 ? Math.floor(beatOffset * 4) - 1 : -1;
  }

  public setMusicEngine(engine: MusicEngine): void {
    this.musicEngine = engine;
    if (engine === 'tone') {
      this.toneAutoFallback = false;
    } else {
      this.toneMusic.stop();
    }
  }

  public getMusicEngine(): MusicEngine {
    return this.musicEngine;
  }

  public getEffectiveMusicEngine(): MusicEngine {
    return this.musicEngine === 'classic' || this.toneAutoFallback ? 'classic' : 'tone';
  }

  public didToneFallback(): boolean {
    return this.toneAutoFallback;
  }

  public setVoiceDucking(speaking: boolean): void {
    this.toneMusic.setVoiceDucking(speaking);
  }

  public startMusic(opts: MusicStartOptions): void {
    this.activeMusicOpts = { ...opts };
    const startOffset = Math.max(0, opts.startOffsetSec ?? 0);
    this.resetBeatTracker(startOffset * (opts.bpm / 60));

    if (this.getEffectiveMusicEngine() === 'tone') {
      this.ensureInitialized();
      if (!this.ctx || !this.toneMusic.start(this.ctx, opts)) {
        this.toneAutoFallback = true;
        this.onMusicFallback?.('Tone.js failed to start; switched to Classic music.');
      }
    }
  }

  public pauseMusic(): void {
    this.toneMusic.pause();
  }

  public resumeMusic(currentElapsedSec: number, opts?: MusicStartOptions): void {
    if (opts) {
      this.activeMusicOpts = { ...opts };
    }
    const active = this.activeMusicOpts;
    if (this.getEffectiveMusicEngine() === 'tone') {
      this.ensureInitialized();
      if (!this.ctx || !this.toneMusic.resume(this.ctx, currentElapsedSec, active ?? undefined)) {
        this.toneAutoFallback = true;
        if (active) {
          this.resetBeatTracker(currentElapsedSec * (active.bpm / 60));
        }
        this.onMusicFallback?.('Tone.js failed to resume; switched to Classic music.');
      }
      return;
    }
    if (active) {
      this.resetBeatTracker(currentElapsedSec * (active.bpm / 60));
    }
  }

  public stopMusic(): void {
    this.toneMusic.stop();
    this.activeMusicOpts = null;
  }

  public updateMusic(songBeat: number, style: MusicStyle, dynamics: MusicDynamicState): void {
    if (this.getEffectiveMusicEngine() === 'tone') {
      if (this.toneMusic.hasFailed()) {
        this.toneAutoFallback = true;
        this.onMusicFallback?.('Tone.js stopped unexpectedly; switched to Classic music.');
        this.resetBeatTracker(songBeat);
        this.updateBeatGroove(songBeat, style);
        return;
      }
      this.toneMusic.updateDynamics(dynamics);
      return;
    }
    this.updateBeatGroove(songBeat, style);
  }

  public getActiveMusicTimeSec(): number | null {
    if (this.getEffectiveMusicEngine() === 'tone') {
      return this.toneMusic.getTransportSeconds(this.ctx);
    }
    return null;
  }

  public playCountdownRiser(durationSec: number): void {
    if (this.muted || this.getEffectiveMusicEngine() !== 'tone') return;
    this.ensureInitialized();
    if (!this.ctx) return;
    this.toneMusic.playCountdownRiser(this.ctx, durationSec);
  }

  public playSummaryChord(style: MusicStyle): void {
    if (this.muted || this.getEffectiveMusicEngine() !== 'tone') return;
    this.ensureInitialized();
    if (!this.ctx) return;
    this.toneMusic.playSummaryChord(this.ctx, style);
  }

  public playMusicEnginePreview(engine: MusicEngine): void {
    if (this.muted) return;
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain) return;
    if (engine === 'tone') {
      if (!this.toneMusic.playPreview(this.ctx)) {
        this.toneAutoFallback = true;
        this.onMusicFallback?.('Tone.js preview failed; switched to Classic music.');
        const now = this.ctx.currentTime;
        this.triggerKick(now, 0.36);
        this.triggerBassNote(now, 55, 0.16);
      }
      return;
    }
    const now = this.ctx.currentTime;
    this.triggerKick(now, 0.36);
    this.triggerBassNote(now, 55, 0.16);
  }

  /**
   * Drives a punchy electronic workout groove synced to exact songBeat.
   */
  public updateBeatGroove(songBeat: number, style: MusicStyle = 'hiit'): void {
    if (!this.ctx || !this.masterGain || this.muted || songBeat < 0) return;

    const sixteenth = Math.floor(songBeat * 4);
    if (sixteenth <= this.lastQuarterBeatIndex) return;
    this.lastQuarterBeatIndex = sixteenth;

    const stepInBar = sixteenth % 16;
    const now = this.ctx.currentTime;

    if (style === 'rift') {
      // Deeper war-drum kick with driving double-kick pickup on step 14
      if (stepInBar % 4 === 0 || stepInBar === 14) {
        this.triggerWarDrumKick(now, stepInBar === 0 ? 0.48 : stepInBar === 14 ? 0.3 : 0.38);
      }
      if (stepInBar === 4 || stepInBar === 12) {
        this.triggerSnare(now, 0.25);
      }
      if (stepInBar % 2 === 0) {
        const accent = stepInBar % 4 === 2;
        this.triggerHiHat(now, accent ? 0.085 : 0.04, accent ? 0.075 : 0.032);
      }
      if (stepInBar === 2 || stepInBar === 6 || stepInBar === 10 || stepInBar === 14) {
        const notes = [36.71, 43.65, 49.0, 41.2]; // D1, F1, G1, E1 dark minor progression
        const freq = notes[Math.floor(sixteenth / 16) % notes.length];
        this.triggerBassNote(now, freq, 0.2);
      }
      return;
    }

    const level = style === 'gym' ? 0.55 : 1.0;

    // 4-on-the-floor electronic workout kick (steps 0, 4, 8, 12)
    if (stepInBar % 4 === 0) {
      this.triggerKick(now, (stepInBar === 0 ? 0.42 : 0.34) * level);
    }

    // Crisp combat snare on beats 2 & 4 (steps 4 & 12)
    if (stepInBar === 4 || stepInBar === 12) {
      this.triggerSnare(now, 0.22 * level);
    }

    // Driving off-beat hi-hat (steps 2, 6, 10, 14) + subtle ghost hat
    if (stepInBar % 2 === 0) {
      const open = stepInBar % 4 === 2;
      this.triggerHiHat(now, (open ? 0.1 : 0.045) * (style === 'gym' ? 0.7 : 1.0), open ? 0.08 : 0.035);
    }

    // Pumping bass synth pulse on off-beats
    if (stepInBar === 2 || stepInBar === 6 || stepInBar === 10 || stepInBar === 14) {
      const notes = [55, 55, 65.41, 49]; // A1, A1, C2, G1
      const freq = notes[Math.floor(sixteenth / 16) % notes.length];
      this.triggerBassNote(now, freq, 0.15 * level);
    }
  }

  private triggerWarDrumKick(time: number, gainLevel: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.14);

    gain.gain.setValueAtTime(gainLevel, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.22);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.23);
  }

  private triggerKick(time: number, gainLevel: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.11);

    gain.gain.setValueAtTime(gainLevel, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.19);
  }

  private triggerSnare(time: number, gainLevel: number): void {
    if (!this.ctx || !this.masterGain) return;
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.11);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1100;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.11);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(time);
  }

  private triggerHiHat(time: number, gainLevel: number, dur: number): void {
    if (!this.ctx || !this.masterGain) return;
    const bufferSize = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.3));
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + dur);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.masterGain);
    src.start(time);
  }

  private triggerBassNote(time: number, freq: number, gainLevel: number): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, time);
    lp.frequency.exponentialRampToValueAtTime(110, time + 0.14);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainLevel, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  /**
   * Visceral leather focus-mitt slap + low punch thump scaled by real punch velocity.
   */
  public playPunchImpact(judgment: HitJudgment, speedMps: number, powerPad: boolean): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;

    const now = this.ctx.currentTime;

    if (judgment === 'WRONG_HAND' || judgment === 'WEAK') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.12);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.14);
      return;
    }

    const intensity = Math.min(1.25, 0.55 + speedMps / 7.5);

    // 1. Heavy bag / focus pad sub-body thump
    const bodyOsc = this.ctx.createOscillator();
    const bodyGain = this.ctx.createGain();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(powerPad ? 195 : 165, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(powerPad ? 38 : 48, now + 0.14);

    bodyGain.gain.setValueAtTime(0.55 * intensity, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + (powerPad ? 0.24 : 0.16));
    bodyOsc.connect(bodyGain);
    bodyGain.connect(this.masterGain);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.25);

    // 2. Leather mitt crack transient (bandpass noise burst)
    const snapLen = Math.floor(this.ctx.sampleRate * 0.085);
    const buf = this.ctx.createBuffer(1, snapLen, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < snapLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (snapLen * 0.24));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = judgment === 'PERFECT' ? 2400 : 1750;
    bp.Q.value = 1.2;

    const snapGain = this.ctx.createGain();
    snapGain.gain.setValueAtTime(0.48 * intensity, now);
    snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    noise.connect(bp);
    bp.connect(snapGain);
    snapGain.connect(this.masterGain);
    noise.start(now);

    // 3. Harmonic confirmation ping on PERFECT or Power Target
    if (judgment === 'PERFECT' || powerPad) {
      const ping = this.ctx.createOscillator();
      const pingGain = this.ctx.createGain();
      ping.type = 'triangle';
      ping.frequency.setValueAtTime(powerPad ? 659.25 : 523.25, now);
      ping.frequency.exponentialRampToValueAtTime(powerPad ? 987.77 : 783.99, now + 0.09);
      pingGain.gain.setValueAtTime(0.16, now);
      pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      ping.connect(pingGain);
      pingGain.connect(this.masterGain);
      ping.start(now);
      ping.stop(now + 0.15);
    }
  }

  public playDodgeOutcome(cleared: boolean): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (cleared) {
      // Crisp uplifting two-note chime
      [523.25, 659.25].forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.055);
        g.gain.setValueAtTime(0.18, now + idx * 0.055);
        g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.18);
        osc.connect(g);
        g.connect(this.masterGain!);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.19);
      });
    } else {
      // Low warning buzz on wall hit
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.linearRampToValueAtTime(68, now + 0.22);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  }

  /**
   * Classic metallic boxing ring bell for round start & round finish!
   */
  public playRingBell(strikes = 1): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    for (let s = 0; s < strikes; s++) {
      const t0 = now + s * 0.22;
      [880, 1318.5, 2093, 2793].forEach((freq, idx) => {
        const osc = this.ctx!.createOscillator();
        const g = this.ctx!.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.18 / (idx + 1), t0);
        g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.65);
        osc.connect(g);
        g.connect(this.masterGain!);
        osc.start(t0);
        osc.stop(t0 + 0.68);
      });
    }
  }

  /**
   * Short crisp leather pop when the coach snaps the next focus mitt into place.
   */
  public playMittPop(power = false): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const len = Math.floor(this.ctx.sampleRate * 0.05);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = power ? 2600 : 1900;
    bp.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(power ? 0.24 : 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);

    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(power ? 240 : 185, now);
    thump.frequency.exponentialRampToValueAtTime(88, now + 0.05);
    thumpGain.gain.setValueAtTime(power ? 0.18 : 0.11, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.06);
  }

  /**
   * Short filtered-noise whoosh for telegraphed coach duck/slip counter-swings.
   */
  public playSwingWhoosh(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = 0.22;

    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      ch[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.8;
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 0.1);
    bp.frequency.exponentialRampToValueAtTime(320, now + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.26, now + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  /**
   * Shattering crystal burst + deep sub-drop when breaking Golem armor or Knight guard.
   */
  public playArmorBreak(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(220, now);
    sub.frequency.exponentialRampToValueAtTime(44, now + 0.24);
    subGain.gain.setValueAtTime(0.32, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    sub.connect(lp);
    lp.connect(subGain);
    subGain.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 0.27);

    const len = Math.floor(this.ctx.sampleRate * 0.22);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.32));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2400;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.36, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    noise.connect(hp);
    hp.connect(ng);
    ng.connect(this.masterGain);
    noise.start(now);
  }

  /**
   * Metallic detuned clang when punching a Runic Shield Knight's guarded side.
   */
  public playShieldClang(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    [
      { freq: 520, type: 'triangle' as OscillatorType, gain: 0.24 },
      { freq: 777, type: 'square' as OscillatorType, gain: 0.14 },
    ].forEach(({ freq, type, gain }) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.16);
      g.gain.setValueAtTime(gain, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 0.18);
    });
  }

  /**
   * Rising arcane reflection sweep + crystalline ping when parrying a Boss fireball.
   */
  public playFireballParry(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const sweep = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sweep.type = 'sawtooth';
    sweep.frequency.setValueAtTime(280, now);
    sweep.frequency.exponentialRampToValueAtTime(880, now + 0.18);
    sg.gain.setValueAtTime(0.22, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1200;
    bp.Q.value = 1.4;
    sweep.connect(bp);
    bp.connect(sg);
    sg.connect(this.masterGain);
    sweep.start(now);
    sweep.stop(now + 0.21);

    const ping = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(1046.5, now + 0.04);
    pg.gain.setValueAtTime(0.2, now + 0.04);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    ping.connect(pg);
    pg.connect(this.masterGain);
    ping.start(now + 0.04);
    ping.stop(now + 0.25);
  }

  /**
   * Heavy bass drop + triumphant fifth chime on enemy defeat.
   */
  public playEnemyKo(): void {
    this.ensureInitialized();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    const drop = this.ctx.createOscillator();
    const dg = this.ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(150, now);
    drop.frequency.exponentialRampToValueAtTime(34, now + 0.36);
    dg.gain.setValueAtTime(0.45, now);
    dg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    drop.connect(dg);
    dg.connect(this.masterGain);
    drop.start(now);
    drop.stop(now + 0.4);

    [440, 659.25, 880].forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      const t0 = now + idx * 0.06;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.18, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.38);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.4);
    });
  }
}
