import type { VoiceEngine } from './types';
import voiceCatalogRaw from './voiceCatalog.json';

export type VoiceClipGroup = 'core' | 'mitt' | 'rift' | 'coach';

interface VoiceCatalogEntry {
  id: string;
  group: VoiceClipGroup;
  text: string;
  ttsText?: string;
}

export interface CoachVoiceOptions {
  enabled?: boolean;
  engine?: VoiceEngine;
  forceSampled?: boolean;
  getAudioContext?: () => AudioContext | null;
  onSpeakingChange?: (speaking: boolean) => void;
}

const voiceCatalog = voiceCatalogRaw as VoiceCatalogEntry[];

const TEXT_TO_CLIP_ID = new Map<string, string>();
const GROUP_TO_CLIP_IDS: Record<VoiceClipGroup, string[]> = {
  core: [],
  mitt: [],
  rift: [],
  coach: [],
};

export function normalizeVoiceKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

for (const entry of voiceCatalog) {
  TEXT_TO_CLIP_ID.set(normalizeVoiceKey(entry.text), entry.id);
  GROUP_TO_CLIP_IDS[entry.group].push(entry.id);
}

/**
 * Detects Meta Quest / Oculus Browser, where Web Speech API output is muted
 * and pre-rendered neural MP3 clips via WebAudio should always be used.
 */
export function isQuestBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /OculusBrowser|Quest/i.test(navigator.userAgent);
}

function getClipUrl(clipId: string): string {
  const rawBase = import.meta.env.BASE_URL || './';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  return `${base}audio/voice/${clipId}.mp3`;
}

/**
 * Spoken boxing coach callouts supporting two engines:
 * - `'sampled'`: Pre-rendered edge-tts neural MP3 clips played via WebAudio (works on Quest 3 & PC).
 * - `'browser'`: Browser Web Speech API (`window.speechSynthesis`) for PC users who prefer it.
 */
export class CoachVoice {
  private enabled: boolean;
  private muted = false;
  private engine: VoiceEngine;
  private forceSampled: boolean;
  private readonly getAudioContextFn?: () => AudioContext | null;
  private readonly onSpeakingChange?: (speaking: boolean) => void;
  private speakingNotified = false;

  private lastSpokenText = '';
  private lastSpokenAtMs = 0;

  // Browser Web Speech API state
  private cachedVoice: SpeechSynthesisVoice | null = null;
  private speakTimer: number | null = null;

  // Sampled WebAudio MP3 state
  private fallbackCtx: AudioContext | null = null;
  private voiceGain: GainNode | null = null;
  private voiceGainCtx: AudioContext | null = null;
  private readonly bufferCache = new Map<string, AudioBuffer>();
  private readonly inFlightLoads = new Map<string, Promise<AudioBuffer | null>>();
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private speakSeq = 0;
  private pendingPlayback = false;

  constructor(options: CoachVoiceOptions = {}) {
    this.enabled = options.enabled ?? true;
    this.engine = options.engine ?? 'sampled';
    this.forceSampled = options.forceSampled ?? false;
    this.getAudioContextFn = options.getAudioContext;
    this.onSpeakingChange = options.onSpeakingChange;

    if (this.isBrowserSpeechSupported()) {
      this.pickVoice();
      try {
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          this.pickVoice();
        });
      } catch {
        // Older browsers without EventTarget on speechSynthesis
      }
    }
  }

  public isBrowserSpeechSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public isWebAudioSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      'AudioContext' in window ||
      'webkitAudioContext' in (window as unknown as Record<string, unknown>)
    );
  }

  public isSupported(): boolean {
    return this.isWebAudioSupported() || this.isBrowserSpeechSupported();
  }

  public getEngine(): VoiceEngine {
    return this.engine;
  }

  public getEffectiveEngine(): VoiceEngine {
    if (this.forceSampled || !this.isBrowserSpeechSupported()) {
      return 'sampled';
    }
    return this.engine;
  }

  public setEngine(engine: VoiceEngine): void {
    if (this.engine === engine) return;
    this.cancel();
    this.engine = engine;
    if (this.enabled && !this.muted) {
      this.unlock();
    }
  }

  public setForceSampled(force: boolean): void {
    const prevEffective = this.getEffectiveEngine();
    this.forceSampled = force;
    if (this.getEffectiveEngine() !== prevEffective) {
      this.cancel();
    }
  }

  private ensureAudioContext(): AudioContext | null {
    let ctx: AudioContext | null = null;
    if (this.getAudioContextFn) {
      ctx = this.getAudioContextFn();
    } else if (this.isWebAudioSupported()) {
      if (!this.fallbackCtx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.fallbackCtx = new AudioCtx();
      }
      ctx = this.fallbackCtx;
    }

    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    if (!this.voiceGain || this.voiceGainCtx !== ctx) {
      this.voiceGain = ctx.createGain();
      this.voiceGain.gain.value = this.muted ? 0 : 1.0;
      this.voiceGain.connect(ctx.destination);
      this.voiceGainCtx = ctx;
    }

    return ctx;
  }

  private pickVoice(): void {
    if (!this.isBrowserSpeechSupported()) return;
    try {
      const voices = window.speechSynthesis.getVoices();
      if (!voices || voices.length === 0) return;
      this.cachedVoice =
        voices.find(
          (v) => v.lang.startsWith('en') && /samantha|google us|daniel|aria|jenny|zira|david/i.test(v.name)
        ) ??
        voices.find((v) => v.lang.startsWith('en-US')) ??
        voices.find((v) => v.lang.startsWith('en')) ??
        voices[0] ??
        null;
    } catch {
      this.cachedVoice = null;
    }
  }

  /**
   * Call inside a user click gesture (e.g. "PC Mouse / Keys", "Quest 3 VR", or "Start")
   * so WebAudio or browser speech synthesis unlocks reliably.
   */
  public unlock(): void {
    if (this.getEffectiveEngine() === 'sampled') {
      this.ensureAudioContext();
      this.preloadGroup('core');
      return;
    }

    if (!this.isBrowserSpeechSupported()) return;
    try {
      this.pickVoice();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      // Silent zero-volume warm-up unlocks speech queue on stricter browsers
      if (this.enabled && !this.muted && !window.speechSynthesis.speaking) {
        const warmup = new SpeechSynthesisUtterance('');
        warmup.volume = 0;
        window.speechSynthesis.speak(warmup);
      }
    } catch {
      // Ignore synthesis quirks
    }
  }

  public preloadGroup(group: VoiceClipGroup): void {
    if (!this.isWebAudioSupported()) return;
    if (this.getEffectiveEngine() !== 'sampled') return;
    const ids = GROUP_TO_CLIP_IDS[group];
    const pending = ids.filter(
      (id) => !this.bufferCache.has(id) && !this.inFlightLoads.has(id)
    );
    if (pending.length === 0) return;

    let cursor = 0;
    const concurrency = 4;
    const worker = async (): Promise<void> => {
      while (cursor < pending.length) {
        const clipId = pending[cursor++];
        await this.loadClipBuffer(clipId);
      }
    };
    const count = Math.min(concurrency, pending.length);
    for (let i = 0; i < count; i++) {
      void worker();
    }
  }

  private async loadClipBuffer(clipId: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(clipId);
    if (cached) return cached;

    const existing = this.inFlightLoads.get(clipId);
    if (existing) return existing;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(getClipUrl(clipId));
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading voice clip ${clipId}`);
        }
        const arrayBuf = await res.arrayBuffer();
        const ctx = this.ensureAudioContext();
        if (!ctx) return null;
        const decoded = await ctx.decodeAudioData(arrayBuf);
        this.bufferCache.set(clipId, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.inFlightLoads.delete(clipId);
      }
    })();

    this.inFlightLoads.set(clipId, promise);
    return promise;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.cancel();
    } else {
      this.unlock();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.voiceGain && this.voiceGainCtx) {
      this.voiceGain.gain.setValueAtTime(muted ? 0 : 1.0, this.voiceGainCtx.currentTime);
    }
    if (muted) {
      this.cancel();
    }
  }

  private setSpeakingState(speaking: boolean): void {
    if (this.speakingNotified === speaking) return;
    this.speakingNotified = speaking;
    this.onSpeakingChange?.(speaking);
  }

  private cancelSampled(): void {
    this.speakSeq += 1;
    this.pendingPlayback = false;
    for (const source of this.activeSources) {
      try {
        source.stop();
      } catch {
        // Ignore if source already ended
      }
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    this.activeSources.clear();
    this.setSpeakingState(false);
  }

  private cancelBrowser(): void {
    if (this.speakTimer !== null) {
      window.clearTimeout(this.speakTimer);
      this.speakTimer = null;
    }
    this.setSpeakingState(false);
    if (!this.isBrowserSpeechSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser quirks when synthesis isn't active
    }
  }

  public cancel(): void {
    this.cancelSampled();
    this.cancelBrowser();
  }

  /**
   * Formats visual HUD callout text (e.g. "SQUAT LOW ↓", "1-2 · JAB – CROSS")
   * into crisp, natural-sounding spoken coach cues.
   */
  public formatForSpeech(raw: string): string {
    return raw
      .replace(/[↑↓←→·!–-]/g, ' ')
      .replace(/\bL HOOK\b/gi, 'left hook')
      .replace(/\bR HOOK\b/gi, 'right hook')
      .replace(/\bL UPPER\b/gi, 'left uppercut')
      .replace(/\bR UPPER\b/gi, 'right uppercut')
      .replace(/\b1\s*2\b/g, 'one two')
      .replace(/\s+/g, ' ')
      .trim();
  }

  public speakCallout(raw: string, priority = false): void {
    const clean = this.formatForSpeech(raw);
    if (!clean) return;
    this.speak(clean, priority);
  }

  private resolveClipIds(text: string): string[] | null {
    const direct = TEXT_TO_CLIP_ID.get(normalizeVoiceKey(text));
    if (direct) return [direct];

    if (text.includes(',')) {
      const parts = text
        .split(',')
        .map((part) => TEXT_TO_CLIP_ID.get(normalizeVoiceKey(part)))
        .filter((id): id is string => Boolean(id));
      const rawParts = text
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      if (rawParts.length > 0 && parts.length === rawParts.length) {
        return parts;
      }
    }

    return null;
  }

  public speak(text: string, priority = false): void {
    if (!this.enabled || this.muted || !this.isSupported()) return;

    const now = performance.now();
    if (!priority && text === this.lastSpokenText && now - this.lastSpokenAtMs < 3500) {
      return;
    }
    if (!priority && now - this.lastSpokenAtMs < 1300) {
      return;
    }

    if (this.getEffectiveEngine() === 'sampled') {
      const clipIds = this.resolveClipIds(text);
      if (clipIds) {
        if (!priority && (this.activeSources.size > 0 || this.pendingPlayback)) {
          return;
        }
        if (priority) {
          this.cancelSampled();
          this.cancelBrowser();
        }
        this.lastSpokenText = text;
        this.lastSpokenAtMs = now;
        const seq = ++this.speakSeq;
        this.pendingPlayback = true;
        void this.playSampledSequence(clipIds, seq);
        return;
      }

      if (!this.forceSampled && this.isBrowserSpeechSupported()) {
        this.speakBrowser(text, priority);
      }
      return;
    }

    this.speakBrowser(text, priority);
  }

  private async playSampledSequence(clipIds: string[], seq: number): Promise<void> {
    try {
      const buffers = await Promise.all(clipIds.map((id) => this.loadClipBuffer(id)));
      if (
        seq !== this.speakSeq ||
        !this.enabled ||
        this.muted ||
        this.getEffectiveEngine() !== 'sampled'
      ) {
        if (seq === this.speakSeq) this.pendingPlayback = false;
        return;
      }

      const validBuffers = buffers.filter((b): b is AudioBuffer => b !== null);
      if (validBuffers.length === 0) {
        if (seq === this.speakSeq) this.pendingPlayback = false;
        return;
      }

      const ctx = this.ensureAudioContext();
      const gain = this.voiceGain;
      if (!ctx || !gain) {
        if (seq === this.speakSeq) this.pendingPlayback = false;
        return;
      }
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      this.pendingPlayback = false;
      this.setSpeakingState(true);
      let startTime = ctx.currentTime + 0.01;
      for (let i = 0; i < validBuffers.length; i++) {
        const buffer = validBuffers[i];
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(gain);
        this.activeSources.add(source);
        source.onended = () => {
          this.activeSources.delete(source);
          try {
            source.disconnect();
          } catch {
            // Ignore disconnect errors
          }
          if (this.activeSources.size === 0 && !this.pendingPlayback) {
            this.setSpeakingState(false);
          }
        };
        source.start(startTime);
        startTime += Math.max(0.05, buffer.duration - (i < validBuffers.length - 1 ? 0.04 : 0));
      }
    } catch {
      if (seq === this.speakSeq) {
        this.pendingPlayback = false;
        if (this.activeSources.size === 0) {
          this.setSpeakingState(false);
        }
      }
    }
  }

  private speakBrowser(text: string, priority: boolean): void {
    if (!this.isBrowserSpeechSupported()) return;
    const synth = window.speechSynthesis;
    const dispatch = () => {
      this.speakTimer = null;
      if (!this.enabled || this.muted || this.getEffectiveEngine() !== 'browser') return;
      try {
        if (!this.cachedVoice) {
          this.pickVoice();
        }
        if (synth.paused) {
          synth.resume();
        }
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'en-US';
        utter.rate = 1.12;
        utter.pitch = 1.02;
        utter.volume = 0.95;
        if (this.cachedVoice) {
          utter.voice = this.cachedVoice;
        }
        utter.onstart = () => this.setSpeakingState(true);
        utter.onend = () => this.setSpeakingState(false);
        utter.onerror = () => this.setSpeakingState(false);
        this.lastSpokenText = text;
        this.lastSpokenAtMs = performance.now();
        synth.speak(utter);
      } catch {
        this.setSpeakingState(false);
        // Ignore synthesis errors in restricted environments
      }
    };

    if (priority) {
      if (this.speakTimer !== null) {
        window.clearTimeout(this.speakTimer);
        this.speakTimer = null;
      }
      this.cancelSampled();
      if (synth.speaking || synth.pending) {
        try {
          synth.cancel();
        } catch {
          // ignore
        }
        // Delay briefly so Chromium does not silently drop the new utterance right after cancel()
        this.speakTimer = window.setTimeout(dispatch, 35);
        return;
      }
      dispatch();
      return;
    }

    if (synth.speaking || synth.pending) return;
    dispatch();
  }
}
