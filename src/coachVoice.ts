/**
 * Spoken boxing coach callouts using the browser Web Speech API.
 * Gracefully degrades to a no-op if speechSynthesis is unavailable.
 */
export class CoachVoice {
  private enabled = true;
  private muted = false;
  private lastSpokenText = '';
  private lastSpokenAtMs = 0;

  constructor(initialEnabled = true) {
    this.enabled = initialEnabled;
  }

  public isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.cancel();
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
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser quirks when synthesis isn't active
    }
  }

  /**
   * Formats visual HUD callout text (e.g. "SQUAT LOW ↓", "L-HOOK →")
   * into crisp, natural-sounding spoken coach cues.
   */
  public formatForSpeech(raw: string): string {
    return raw
      .replace(/[↑↓←→·!]/g, ' ')
      .replace(/\bL-HOOK\b/gi, 'left hook')
      .replace(/\bR-HOOK\b/gi, 'right hook')
      .replace(/\bL-UPPER\b/gi, 'left uppercut')
      .replace(/\bR-UPPER\b/gi, 'right uppercut')
      .replace(/\b1-2\b/g, 'one two')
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
    // Avoid repeating the same cue too frequently or overlapping low-priority cues
    if (!priority && text === this.lastSpokenText && now - this.lastSpokenAtMs < 3500) {
      return;
    }
    if (!priority && now - this.lastSpokenAtMs < 1300) {
      return;
    }

    try {
      if (priority) {
        window.speechSynthesis.cancel();
      } else if (window.speechSynthesis.speaking) {
        return;
      }

      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = 1.14;
      utter.pitch = 1.02;
      utter.volume = 0.92;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.startsWith('en') && /samantha|google us|daniel|aria|jenny/i.test(v.name)) ??
        voices.find((v) => v.lang.startsWith('en-US')) ??
        voices.find((v) => v.lang.startsWith('en'));
      if (preferred) {
        utter.voice = preferred;
      }

      this.lastSpokenText = text;
      this.lastSpokenAtMs = now;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore synthesis errors in restricted environments
    }
  }
}
