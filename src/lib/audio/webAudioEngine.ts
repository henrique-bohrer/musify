"use client";

/**
 * Singleton Web Audio API Engine (AudioContext + High-Resolution AnalyserNode).
 * - Uses 2048-point FFT (1024 frequency bins) for DAW-grade spectrum & oscilloscope precision.
 * - Connects each HTMLMediaElement at most once via WeakMap to avoid InvalidStateError.
 * - Supports zero-crossing triggered waveform extraction (FL Studio Wave Candy / Oscilloscope style)
 *   and RMS/peak dB metering.
 * - Provides musical reactive fallback for DRM-protected streams (Spotify Web Playback SDK)
 *   or CORS-restricted sources where raw PCM access is unavailable.
 */

export interface AudioBands {
  bass: number; // 0..1
  mid: number; // 0..1
  treble: number; // 0..1
  energy: number; // 0..1
  peakDb: number; // -60..0 dB
  rmsL: number; // 0..1
  rmsR: number; // 0..1
  isFallback: boolean;
}

const FFT_SIZE = 2048;

class WebAudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sources = new WeakMap<HTMLMediaElement, MediaElementAudioSourceNode>();
  private connectedElements = new WeakSet<HTMLMediaElement>();
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(
    new ArrayBuffer(FFT_SIZE / 2)
  );
  private timeData: Uint8Array<ArrayBuffer> = new Uint8Array(
    new ArrayBuffer(FFT_SIZE)
  );
  private triggeredWave: Float32Array = new Float32Array(256);
  private silentFramesCount = 0;
  private forceFallback = false;
  private externalPlayback = false;
  private lastSignalLive = false;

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
        this.analyser.fftSize = FFT_SIZE;
        this.analyser.minDecibels = -85;
        this.analyser.maxDecibels = -10;
        this.analyser.smoothingTimeConstant = 0.76;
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
   * Marks whether playback is currently driven by an external DRM engine (e.g., Spotify SDK)
   * so reactive visualization starts immediately without waiting for silent HTMLAudio frames.
   */
  public setExternalPlayback(isExternal: boolean): void {
    this.externalPlayback = isExternal;
    if (!isExternal) {
      this.silentFramesCount = 0;
    }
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

  private fillSyntheticFrequency(elapsedSec: number): void {
    const len = this.freqData.length;
    // Simulate kick pulse (~124 BPM), warm mid synth chords, and shimmering hi-hats
    const beatPhase = (elapsedSec * 2.06) % 1;
    const kickEnv = Math.exp(-beatPhase * 6.5);
    const snarePhase = ((elapsedSec * 2.06 + 0.5) % 1);
    const snareEnv = Math.exp(-snarePhase * 8.0);
    const hatPulse = Math.pow(Math.sin(elapsedSec * 16.5) * 0.5 + 0.5, 3);

    for (let i = 0; i < len; i++) {
      const ratio = i / len;
      const subBass = Math.exp(-ratio * 18) * (120 + kickEnv * 125);
      const lowMid =
        Math.exp(-Math.pow((ratio - 0.14) / 0.12, 2)) *
        (70 + snareEnv * 85 + Math.sin(elapsedSec * 3.1 + i * 0.08) * 35);
      const highMid =
        Math.exp(-Math.pow((ratio - 0.42) / 0.22, 2)) *
        (45 + Math.sin(elapsedSec * 5.7 - i * 0.06) * 32 + snareEnv * 55);
      const air =
        Math.exp(-Math.pow((ratio - 0.78) / 0.24, 2)) * (25 + hatPulse * 68);
      const shimmer = (Math.sin(elapsedSec * 11.3 + i * 0.37) * 0.5 + 0.5) * 18;
      const val = Math.floor(subBass + lowMid + highMid + air + shimmer);
      this.freqData[i] = Math.max(4, Math.min(250, val));
    }
  }

  private fillSyntheticTimeDomain(elapsedSec: number): void {
    const len = this.timeData.length;
    const beatPhase = (elapsedSec * 2.06) % 1;
    const kickAmp = 32 + Math.exp(-beatPhase * 5.5) * 56;
    const harmonicAmp = 18 + (Math.sin(elapsedSec * 2.7) * 0.5 + 0.5) * 20;

    for (let i = 0; i < len; i++) {
      const t = i / len;
      const fundamental = Math.sin(t * Math.PI * 6 + elapsedSec * 14) * kickAmp;
      const third = Math.sin(t * Math.PI * 18 - elapsedSec * 9.5) * (harmonicAmp * 0.65);
      const fifth = Math.sin(t * Math.PI * 30 + elapsedSec * 21) * (harmonicAmp * 0.35);
      const overtone = Math.sin(t * Math.PI * 52 - elapsedSec * 31) * 7;
      const sample = 128 + fundamental + third + fifth + overtone;
      this.timeData[i] = Math.max(2, Math.min(253, Math.round(sample)));
    }
  }

  /**
   * Populates and returns high-resolution frequency spectrum (1024 bins, 0..255).
   */
  public sampleFrequency(
    isPlaying: boolean,
    elapsedSec: number
  ): {
    bins: Uint8Array;
    isFallback: boolean;
  } {
    if (!isPlaying) {
      this.freqData.fill(0);
      this.lastSignalLive = false;
      return { bins: this.freqData, isFallback: this.externalPlayback || this.forceFallback };
    }

    if (
      !this.externalPlayback &&
      this.analyser &&
      !this.forceFallback &&
      this.ctx?.state === "running"
    ) {
      this.analyser.getByteFrequencyData(this.freqData);

      let sum = 0;
      for (let i = 0; i < this.freqData.length; i += 8) {
        sum += this.freqData[i] ?? 0;
      }
      if (sum > 0) {
        this.silentFramesCount = 0;
        this.lastSignalLive = true;
        return { bins: this.freqData, isFallback: false };
      }
      this.silentFramesCount += 1;
      if (this.silentFramesCount < 14) {
        return { bins: this.freqData, isFallback: false };
      }
    }

    this.lastSignalLive = false;
    this.fillSyntheticFrequency(elapsedSec);
    return { bins: this.freqData, isFallback: true };
  }

  public sampleTimeDomain(
    isPlaying: boolean,
    elapsedSec: number
  ): {
    samples: Uint8Array;
    isFallback: boolean;
  } {
    if (!isPlaying) {
      this.timeData.fill(128);
      return { samples: this.timeData, isFallback: this.externalPlayback || this.forceFallback };
    }

    if (
      !this.externalPlayback &&
      this.analyser &&
      !this.forceFallback &&
      this.ctx?.state === "running" &&
      (this.lastSignalLive || this.silentFramesCount < 14)
    ) {
      this.analyser.getByteTimeDomainData(this.timeData);
      // Verify time domain isn't flat 128 when silentFramesCount is growing
      let dev = 0;
      for (let i = 0; i < this.timeData.length; i += 16) {
        dev += Math.abs((this.timeData[i] ?? 128) - 128);
      }
      if (dev > 2 || this.silentFramesCount < 10) {
        return { samples: this.timeData, isFallback: false };
      }
    }

    this.fillSyntheticTimeDomain(elapsedSec);
    return { samples: this.timeData, isFallback: true };
  }

  /**
   * Extracts a rising zero-crossing stabilized waveform in [-1, 1] (FL Studio Oscilloscope style).
   */
  public sampleTriggeredWaveform(
    isPlaying: boolean,
    elapsedSec: number,
    pointCount = 256
  ): {
    points: Float32Array;
    isFallback: boolean;
  } {
    if (this.triggeredWave.length !== pointCount) {
      this.triggeredWave = new Float32Array(pointCount);
    }

    if (!isPlaying) {
      this.triggeredWave.fill(0);
      return {
        points: this.triggeredWave,
        isFallback: this.externalPlayback || this.forceFallback,
      };
    }

    const { samples, isFallback } = this.sampleTimeDomain(isPlaying, elapsedSec);
    const maxStart = Math.max(1, samples.length - pointCount - 1);

    // Find rising zero-crossing trigger (crossing 128 upward with slope) to stabilize wave phase
    let triggerIdx = 0;
    for (let i = 1; i < Math.min(maxStart, 768); i++) {
      const prev = samples[i - 1] ?? 128;
      const curr = samples[i] ?? 128;
      if (prev < 128 && curr >= 128) {
        triggerIdx = i;
        break;
      }
    }

    const stride = Math.max(1, Math.floor((samples.length - triggerIdx) / pointCount));
    for (let i = 0; i < pointCount; i++) {
      const idx = Math.min(samples.length - 1, triggerIdx + i * stride);
      this.triggeredWave[i] = ((samples[idx] ?? 128) - 128) / 128;
    }

    return { points: this.triggeredWave, isFallback };
  }

  public getBands(isPlaying: boolean, elapsedSec: number): AudioBands {
    const { bins, isFallback } = this.sampleFrequency(isPlaying, elapsedSec);
    if (!isPlaying) {
      return {
        bass: 0,
        mid: 0,
        treble: 0,
        energy: 0,
        peakDb: -60,
        rmsL: 0,
        rmsR: 0,
        isFallback,
      };
    }

    const avg = (start: number, end: number) => {
      let total = 0;
      const count = Math.max(1, end - start);
      for (let i = start; i < end && i < bins.length; i++) {
        total += bins[i] ?? 0;
      }
      return total / (count * 255);
    };

    // With 2048 FFT @ ~44.1/48kHz, each bin is ~21.5-23.4Hz:
    // Bass: ~20-260Hz (bins 1..12), Mid: ~260-2400Hz (bins 12..108), Treble: ~2.4-14kHz (bins 108..620)
    const bass = avg(1, 12);
    const mid = avg(12, 108);
    const treble = avg(108, 620);
    const energy = Math.min(1, bass * 0.52 + mid * 0.34 + treble * 0.14);

    // Derive RMS & dB meter from time domain for authentic FL Studio Peak Meter behavior
    const { samples } = this.sampleTimeDomain(isPlaying, elapsedSec);
    let sqSum = 0;
    let peak = 0;
    for (let i = 0; i < samples.length; i += 4) {
      const v = Math.abs(((samples[i] ?? 128) - 128) / 128);
      sqSum += v * v;
      if (v > peak) peak = v;
    }
    const rms = Math.sqrt(sqSum / (samples.length / 4));
    const level = Math.max(peak, energy * 0.85);
    const peakDb = level > 0.001 ? Math.max(-60, Math.min(0, 20 * Math.log10(level))) : -60;

    // Slight stereo spread simulation for visual L/R meter vitality
    const stereoOffset = Math.sin(elapsedSec * 5.2) * 0.035;
    const rmsL = Math.max(0, Math.min(1, Math.max(rms * 1.45, energy) + stereoOffset));
    const rmsR = Math.max(0, Math.min(1, Math.max(rms * 1.45, energy) - stereoOffset));

    return { bass, mid, treble, energy, peakDb, rmsL, rmsR, isFallback };
  }
}

export const webAudioEngine = new WebAudioEngine();
