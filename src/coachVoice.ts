/**
 * Spoken boxing coach callouts using the browser Web Speech API.
 * Includes Chromium/PC fixes: voiceschanged caching, user-gesture unlock(),
 * resume() before speak, and a short delay after cancel() so utterances
 * are not silently dropped.
 */
export class CoachVoice {
  private enabled = true;
  private muted = false;
  private lastSpokenText = '';
  private lastSpokenAtMs = 0;
  private cachedVoice: SpeechSynthesisVoice | null = null;
  private speakTimer: number | null = null;

  constructor(initialEnabled = true) {
    this.enabled = initialEnabled;
    if (this.isSupported()) {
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

  public isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  private pickVoice(): void {
    if (!this.isSupported()) return;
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
   * Call inside a user click gesture (e.g. "PC Mouse / Keys" or "Start")
   * so Chrome/Edge/Safari unlock and resume speech synthesis reliably.
   */
  public unlock(): void {
    if (!this.isSupported()) return;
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
    if (muted) {
      this.cancel();
    }
  }

  public cancel(): void {
    if (this.speakTimer !== null) {
      window.clearTimeout(this.speakTimer);
      this.speakTimer = null;
    }
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser quirks when synthesis isn't active
    }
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

  public speak(text: string, priority = false): void {
    if (!this.enabled || this.muted || !this.isSupported()) return;

    const now = performance.now();
    if (!priority && text === this.lastSpokenText && now - this.lastSpokenAtMs < 3500) {
      return;
    }
    if (!priority && now - this.lastSpokenAtMs < 1300) {
      return;
    }

    const synth = window.speechSynthesis;
    const dispatch = () => {
      this.speakTimer = null;
      if (!this.enabled || this.muted) return;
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
        this.lastSpokenText = text;
        this.lastSpokenAtMs = performance.now();
        synth.speak(utter);
      } catch {
        // Ignore synthesis errors in restricted environments
      }
    };

    if (priority) {
      if (this.speakTimer !== null) {
        window.clearTimeout(this.speakTimer);
        this.speakTimer = null;
      }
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
