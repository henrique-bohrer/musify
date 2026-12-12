"use client";

/**
 * Singleton Web Audio API Engine (AudioContext + AnalyserNode).
 * - Connects each HTMLMediaElement at most once via WeakMap to avoid InvalidStateError.
 * - Handles browser autoplay policies safely via lazy resume().
 * - Provides graceful harmonic fallback if an external stream blocks CORS frequency analysis.
 */

export interface AudioBands {
  bass: number; // 0..1
  mid: number; // 0..1
  treble: number; // 0..1
  energy: number; // 0..1
  isFallback: boolean;
}

class WebAudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private connectedElements = new WeakSet<HTMLMediaElement>();
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));
  private timeData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(256));
  private silentFramesCount = 0;
  private forceFallback = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) {
        this.forceFallback = true;
        return null;
      }
      try {
        this.ctx = new AudioCtx();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.82;
        this.analyser.connect(this.ctx.destination);
        this.freqData = new Uint8Array(
          new ArrayBuffer(this.analyser.frequencyBinCount)
        );
        this.timeData = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
      } catch {
        this.forceFallback = true;
        return null;
      }
    }
    return this.ctx;
  }

  /**
   * Connects an HTMLAudioElement or HTMLVideoElement once to the shared AnalyserNode.
   */
  public connectElement(element: HTMLMediaElement | null): boolean {
    if (!element) return false;
    const ctx = this.ensureContext();
    if (!ctx || !this.analyser) return false;

    if (this.connectedElements.has(element)) {
      return true;
    }

    try {
      const source = ctx.createMediaElementSource(element);
      source.connect(this.analyser);
      this.sources.set(element, source);
      this.connectedElements.add(element);
      this.silentFramesCount = 0;
      this.forceFallback = false;
      return true;
    } catch {
      // Cross-origin restriction or already connected elsewhere -> use graceful fallback
      this.forceFallback = true;
      return false;
    }
  }

  public async resume(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        // Browser requires direct user gesture; will retry on next play click
      }
    }
  }

  /**
   * Populates and returns frequency spectrum (0..255), falling back gracefully
   * if CORS taints the media stream and yields only zeros while audio is playing.
   */
  public sampleFrequency(isPlaying: boolean, elapsedSec: number): {
    bins: Uint8Array;
    isFallback: boolean;
  } {
    if (!isPlaying) {
      this.freqData.fill(0);
      return { bins: this.freqData, isFallback: this.forceFallback };
    }

    if (this.analyser && !this.forceFallback && this.ctx?.state === "running") {
      this.analyser.getByteFrequencyData(this.freqData);

      // Check if stream has real signal or is CORS-tainted (all zeros for >25 frames)
      let sum = 0;
      for (let i = 0; i < this.freqData.length; i += 4) {
        sum += this.freqData[i] ?? 0;
      }
      if (sum > 0) {
        this.silentFramesCount = 0;
        return { bins: this.freqData, isFallback: false };
      }
      this.silentFramesCount += 1;
      if (this.silentFramesCount < 25) {
        return { bins: this.freqData, isFallback: false };
      }
    }

    // Graceful synthetic harmonic fallback (when CORS blocks external audio analysis)
    const len = this.freqData.length;
    for (let i = 0; i < len; i++) {
      const ratio = i / len;
      const bassEnvelope = Math.exp(-ratio * 3.2);
      const wave1 = Math.sin(elapsedSec * 4.2 + i * 0.22) * 0.5 + 0.5;
      const wave2 = Math.sin(elapsedSec * 7.8 - i * 0.45) * 0.5 + 0.5;
      const val = Math.floor((bassEnvelope * 165 + 45) * (0.45 + 0.55 * wave1 * wave2));
      this.freqData[i] = Math.max(8, Math.min(245, val));
    }
    return { bins: this.freqData, isFallback: true };
  }

  public sampleTimeDomain(isPlaying: boolean, elapsedSec: number): {
    samples: Uint8Array;
    isFallback: boolean;
  } {
    if (!isPlaying) {
      this.timeData.fill(128);
      return { samples: this.timeData, isFallback: this.forceFallback };
    }

    if (
      this.analyser &&
      !this.forceFallback &&
      this.ctx?.state === "running" &&
      this.silentFramesCount < 25
    ) {
      this.analyser.getByteTimeDomainData(this.timeData);
      return { samples: this.timeData, isFallback: false };
    }

    // Smooth fallback waveform
    const len = this.timeData.length;
    for (let i = 0; i < len; i++) {
      const p = (i / len) * Math.PI * 4;
      const amp =
        Math.sin(p + elapsedSec * 5) * 28 +
        Math.sin(p * 2.1 - elapsedSec * 3.4) * 14;
      this.timeData[i] = Math.max(0, Math.min(255, Math.round(128 + amp)));
    }
    return { samples: this.timeData, isFallback: true };
  }

  public getBands(isPlaying: boolean, elapsedSec: number): AudioBands {
    const { bins, isFallback } = this.sampleFrequency(isPlaying, elapsedSec);
    if (!isPlaying) {
      return { bass: 0, mid: 0, treble: 0, energy: 0, isFallback };
    }

    const avg = (start: number, end: number) => {
      let total = 0;
      const count = Math.max(1, end - start);
      for (let i = start; i < end && i < bins.length; i++) {
        total += bins[i] ?? 0;
      }
      return total / (count * 255);
    };

    const bass = avg(0, 10);
    const mid = avg(10, 44);
    const treble = avg(44, 110);
    const energy = bass * 0.5 + mid * 0.35 + treble * 0.15;

    return { bass, mid, treble, energy, isFallback };
  }
}

export const webAudioEngine = new WebAudioEngine();
