import type { RopeKind, SurfaceKind } from './types';

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: { type: string };
}

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports MacIntel with multi-touch support.
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private listenersBound = false;
  private preferPlaybackSession = false;
  muted = false;

  /**
   * Uses the standard W3C Audio Session API (iOS/Safari 16.4+) to switch between:
   * - `'ambient'`: default iOS behavior — respects the hardware Silent switch.
   * - `'playback'`: routes Web Audio through the media channel so audio plays
   *   even when the iPhone's side Silent switch is on.
   */
  private setAudioSessionMode(mode: 'ambient' | 'playback'): boolean {
    try {
      const nav = navigator as NavigatorWithAudioSession;
      if (!nav.audioSession) return false;
      nav.audioSession.type = mode;
      return nav.audioSession.type === mode;
    } catch {
      return false;
    }
  }

  /**
   * Called when the player explicitly toggles the speaker button on/off.
   * - On launch, iOS stays in `'ambient'` mode (respecting the side Silent switch).
   * - Toggling sound ON requests `'playback'` mode via `navigator.audioSession`
   *   so audio works even with Silent Mode on (iOS 16.4+).
   * - If running on an older iOS device where `navigator.audioSession` is unavailable,
   *   returns `needsSilentSwitchOff: true` so the UI can notify the player.
   */
  togglePlaybackOverride(enabled: boolean): {
    bypassedSilentSwitch: boolean;
    needsSilentSwitchOff: boolean;
  } {
    this.setMuted(!enabled);
    if (!enabled) {
      this.preferPlaybackSession = false;
      this.setAudioSessionMode('ambient');
      return { bypassedSilentSwitch: false, needsSilentSwitchOff: false };
    }

    this.preferPlaybackSession = true;
    const bypassed = this.setAudioSessionMode('playback');
    this.unlock();
    return {
      bypassedSilentSwitch: bypassed,
      needsSilentSwitchOff: !bypassed && isIOSDevice(),
    };
  }

  /**
   * Registers standard gesture & lifecycle listeners so standalone PWAs unlock
   * Web Audio on `touchend`/`pointerup`/`click` and recover automatically from
   * Apple WebKit's `'interrupted'` state after app switching or screen lock.
   */
  initAutoUnlock() {
    if (this.listenersBound || typeof window === 'undefined') return;
    this.listenersBound = true;

    const onGesture = () => {
      if (this.muted) return;
      if (!this.ctx || (this.ctx.state as string) !== 'running') {
        this.unlock();
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'touchstart',
      'touchend',
      'pointerdown',
      'pointerup',
      'click',
      'keydown',
    ];
    for (const ev of events) {
      window.addEventListener(ev, onGesture, { capture: true, passive: true });
    }

    const onReturn = () => {
      if (document.hidden || this.muted || !this.ctx) return;
      if (this.preferPlaybackSession) {
        this.setAudioSessionMode('playback');
      }
      if ((this.ctx.state as string) !== 'running') {
        void this.ctx.resume().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('focus', onReturn);
  }

  unlock() {
    if (this.muted) return;

    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }

    // Handle both standard 'suspended' and Apple WebKit's non-standard 'interrupted' state.
    if ((this.ctx.state as string) !== 'running') {
      void this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  private haptic(pattern: number | number[]) {
    if (this.muted) return;
    try {
      navigator.vibrate?.(pattern);
    } catch {
      // Ignore unsupported environments.
    }
  }

  private ready(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx) return null;
    if ((this.ctx.state as string) !== 'running') {
      void this.ctx.resume().catch(() => {});
      return null;
    }
    return this.ctx;
  }

  playCut(kind: RopeKind) {
    this.haptic(12);
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crisp snip noise burst
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(kind === 'vine' ? 1800 : 2800, now);
      filter.Q.value = 1.6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.07);
    }

    // Material release tone
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = kind === 'elastic' ? 'triangle' : 'sine';
    const startFreq = kind === 'elastic' ? 380 : kind === 'vine' ? 240 : 320;
    const endFreq = kind === 'elastic' ? 150 : kind === 'vine' ? 115 : 145;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.11);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playSteelClank() {
    this.haptic([10, 18, 10]);
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [1380, 2140, 3260];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.96, now + 0.22);
      g.gain.setValueAtTime(0.085 / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.22 - i * 0.04);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    }
  }

  playElasticSnap(intensity = 0.8) {
    this.haptic(16);
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const vol = 0.09 + 0.09 * Math.min(1, intensity);
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(360 + intensity * 140, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(195, now + 0.24);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  playVineHarden() {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [280, 415];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.045;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.82, t + 0.1);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.12);
    });
  }

  playSurfaceHit(speed: number, kind: SurfaceKind | 'steel' | 'vine') {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const norm = Math.max(0.15, Math.min(1, (speed - 80) / 520));

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    if (kind === 'bumper') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240 + norm * 140, now);
      osc.frequency.exponentialRampToValueAtTime(520 + norm * 160, now + 0.09);
      g.gain.setValueAtTime(0.14 * norm, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      this.haptic(10);
    } else if (kind === 'metal' || kind === 'steel' || kind === 'gate') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(760 + norm * 260, now);
      osc.frequency.exponentialRampToValueAtTime(540, now + 0.1);
      g.gain.setValueAtTime(0.1 * norm, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    } else {
      // Wood or hardened vine
      osc.type = 'sine';
      osc.frequency.setValueAtTime(300 + norm * 120, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.08);
      g.gain.setValueAtTime(0.11 * norm, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    }
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  playLand() {
    this.haptic(14);
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [660, 990].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(i === 0 ? 0.12 : 0.05, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    });
  }

  playWin(medals: number) {
    this.haptic([18, 40, 28]);
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = medals >= 3 ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
    chord.forEach((freq, i) => {
      const t = now + i * 0.075;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.45);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  }

  playLose() {
    this.haptic(25);
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [220, 165].forEach((freq, i) => {
      const t = now + i * 0.09;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.85, t + 0.16);
      g.gain.setValueAtTime(0.09, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  playUiClick() {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.03);
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playBuy() {
    this.haptic([12, 24, 18]);
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [587.33, 880, 1174.66].forEach((freq, i) => {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.1, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.24);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }
}

export const sound = new SoundEngine();
