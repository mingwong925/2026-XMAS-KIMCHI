import { BASE_CRUISE_SPEED, type RocketStartGrade } from "./physics";

export interface EngineAudioState {
  readonly active: boolean;
  readonly speed: number;
  readonly maxSpeed: number;
  readonly offTrack: boolean;
  readonly boosting: boolean;
  readonly revving?: boolean;
}

/**
 * Maps kart speed to a gentle toy-car engine oscillator frequency (Hz).
 * Scales linearly through cruise speed and stretches higher during boosts.
 */
export function computeEnginePitchHz(speed: number, maxSpeed: number = BASE_CRUISE_SPEED): number {
  const safeMax = Number.isFinite(maxSpeed) && maxSpeed > 0.1 ? maxSpeed : BASE_CRUISE_SPEED;
  const ratio = Math.min(1.65, Math.max(0, Math.abs(speed) / safeMax));
  return 78 + ratio * 112;
}

/**
 * Low-pass filter cutoff for the engine hum: muffled off-track, open on-track,
 * and brightest while boosting.
 */
export function computeEngineCutoffHz(offTrack: boolean, boostActive = false): number {
  if (offTrack && !boostActive) return 280;
  return boostActive ? 1150 : 760;
}

type AudioContextCtor = typeof AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  if (typeof globalThis === "undefined") return null;
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

/**
 * Procedural Web Audio racing feedback cues for Can Dash.
 * Lazily creates one `AudioContext` on user gesture and safely no-ops in
 * headless/Node/muted environments without emitting console errors.
 */
export class CanDashSfx {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private enabled = true;
  private paused = false;
  private disposed = false;

  unlock(): void {
    if (this.disposed) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(enabled ? 1 : 0, now, 0.02);
    }
    if (!enabled) {
      this.silenceEngine();
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.silenceEngine();
    }
  }

  playCountdownBeep(step: number): void {
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const isTimingCue = step === 2;
    this.playTone(ctx, this.masterGain, {
      type: "triangle",
      freqStart: 440,
      freqEnd: 440,
      gain: isTimingCue ? 0.17 : 0.14,
      duration: 0.14,
      startAt: now,
    });
    if (isTimingCue) {
      this.playTone(ctx, this.masterGain, {
        type: "sine",
        freqStart: 660,
        freqEnd: 660,
        gain: 0.07,
        duration: 0.12,
        startAt: now,
      });
    }
  }

  playGo(grade: RocketStartGrade): void {
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const freqs =
      grade === "perfect"
        ? [880, 1108.73, 1318.51]
        : grade === "good"
          ? [880, 1108.73]
          : [880];
    freqs.forEach((freq, idx) => {
      this.playTone(ctx, this.masterGain!, {
        type: "triangle",
        freqStart: freq,
        freqEnd: freq * 1.01,
        gain: idx === 0 ? 0.18 : 0.11,
        duration: 0.28,
        startAt: now + idx * 0.025,
      });
    });
  }

  playHop(): void {
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    this.playTone(ctx, this.masterGain, {
      type: "sine",
      freqStart: 195,
      freqEnd: 375,
      gain: 0.12,
      duration: 0.07,
      startAt: now,
    });
  }

  playDriftTier(tier: 1 | 2 | 3): void {
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    if (tier === 1) {
      // Blue Mini-Turbo: crisp C5 ping.
      this.playTone(ctx, this.masterGain, {
        type: "triangle",
        freqStart: 523.25,
        freqEnd: 587.33,
        gain: 0.14,
        duration: 0.11,
        startAt: now,
      });
    } else if (tier === 2) {
      // Orange Super Mini-Turbo: brighter E5 + fifth shimmer.
      this.playTone(ctx, this.masterGain, {
        type: "sawtooth",
        freqStart: 659.25,
        freqEnd: 740,
        gain: 0.09,
        duration: 0.14,
        startAt: now,
        filterHz: 1800,
      });
      this.playTone(ctx, this.masterGain, {
        type: "triangle",
        freqStart: 659.25,
        freqEnd: 659.25,
        gain: 0.12,
        duration: 0.14,
        startAt: now,
      });
    } else {
      // Purple Ultra Mini-Turbo: sparkling G5 + B5 dual-tone chime.
      this.playTone(ctx, this.masterGain, {
        type: "triangle",
        freqStart: 783.99,
        freqEnd: 880,
        gain: 0.13,
        duration: 0.18,
        startAt: now,
      });
      this.playTone(ctx, this.masterGain, {
        type: "sine",
        freqStart: 987.77,
        freqEnd: 1174.66,
        gain: 0.12,
        duration: 0.2,
        startAt: now + 0.03,
      });
    }
  }

  playBoost(strength = 1): void {
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const scale = Math.min(1.5, Math.max(0.6, strength));
    this.playTone(ctx, this.masterGain, {
      type: "sawtooth",
      freqStart: 220 * scale,
      freqEnd: 560 * scale,
      gain: 0.09,
      duration: 0.24,
      startAt: now,
      filterHz: 1400,
    });
    this.playTone(ctx, this.masterGain, {
      type: "sine",
      freqStart: 330,
      freqEnd: 660 * scale,
      gain: 0.08,
      duration: 0.2,
      startAt: now + 0.02,
    });
  }

  playDashPanel(): void {
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const notes = [523.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone(ctx, this.masterGain!, {
        type: "triangle",
        freqStart: freq,
        freqEnd: freq * 1.12,
        gain: 0.13,
        duration: 0.1,
        startAt: now + idx * 0.045,
      });
    });
  }

  playWallHit(): void {
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    this.playTone(ctx, this.masterGain, {
      type: "triangle",
      freqStart: 120,
      freqEnd: 46,
      gain: 0.2,
      duration: 0.12,
      startAt: now,
    });
  }

  playFinalStretch(): void {
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.playTone(ctx, this.masterGain!, {
        type: "square",
        freqStart: freq,
        freqEnd: freq,
        gain: 0.075,
        duration: idx === notes.length - 1 ? 0.22 : 0.09,
        startAt: now + idx * 0.085,
        filterHz: 2200,
      });
    });
  }

  updateEngine(state: EngineAudioState): void {
    if (this.disposed) return;
    if (!this.enabled || this.paused || !state.active) {
      this.silenceEngine();
      return;
    }
    const ctx = this.readyContext();
    if (!ctx || !this.masterGain) return;
    this.ensureEngineNodes(ctx, this.masterGain);
    if (!this.engineOsc || !this.engineFilter || !this.engineGain) return;

    const now = ctx.currentTime;
    const effectiveSpeed = state.revving ? Math.max(state.speed, state.maxSpeed * 0.65) : state.speed;
    const pitchHz = computeEnginePitchHz(effectiveSpeed, state.maxSpeed);
    const cutoffHz = computeEngineCutoffHz(state.offTrack, state.boosting);
    const speedActivity = Math.min(1, Math.abs(effectiveSpeed) / Math.max(0.5, state.maxSpeed));
    const targetGain = state.revving
      ? 0.032
      : 0.012 + speedActivity * 0.022 + (state.boosting ? 0.01 : 0);

    this.engineOsc.frequency.setTargetAtTime(pitchHz, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(cutoffHz, now, 0.06);
    this.engineGain.gain.setTargetAtTime(targetGain, now, 0.06);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.engineOsc?.stop();
    } catch {
      // Ignore already-stopped oscillator.
    }
    this.engineOsc?.disconnect();
    this.engineFilter?.disconnect();
    this.engineGain?.disconnect();
    this.masterGain?.disconnect();
    const ctx = this.ctx;
    this.engineOsc = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.masterGain = null;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") {
      void ctx.close().catch(() => {});
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = this.enabled ? 1 : 0;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = master;
      return ctx;
    } catch {
      return null;
    }
  }

  private readyContext(): AudioContext | null {
    if (this.disposed || !this.enabled || this.paused) return null;
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
      return null;
    }
    return ctx;
  }

  private ensureEngineNodes(ctx: AudioContext, master: GainNode): void {
    if (this.engineOsc) return;
    try {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.value = computeEnginePitchHz(0, BASE_CRUISE_SPEED);
      filter.type = "lowpass";
      filter.frequency.value = computeEngineCutoffHz(false, false);
      filter.Q.value = 1.2;
      gain.gain.value = 0;

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      osc.start();

      this.engineOsc = osc;
      this.engineFilter = filter;
      this.engineGain = gain;
    } catch {
      // Ignore audio graph creation failures in constrained browsers.
    }
  }

  private silenceEngine(): void {
    if (!this.engineGain || !this.ctx) return;
    try {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    } catch {
      // Ignore closed context.
    }
  }

  private playTone(
    ctx: AudioContext,
    destination: AudioNode,
    spec: {
      readonly type: OscillatorType;
      readonly freqStart: number;
      readonly freqEnd: number;
      readonly gain: number;
      readonly duration: number;
      readonly startAt: number;
      readonly filterHz?: number;
    },
  ): void {
    try {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = spec.type;
      osc.frequency.setValueAtTime(spec.freqStart, spec.startAt);
      if (spec.freqEnd !== spec.freqStart) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(20, spec.freqEnd),
          spec.startAt + spec.duration,
        );
      }

      env.gain.setValueAtTime(0.0001, spec.startAt);
      env.gain.linearRampToValueAtTime(spec.gain, spec.startAt + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, spec.startAt + spec.duration);

      if (spec.filterHz) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(spec.filterHz, spec.startAt);
        osc.connect(filter);
        filter.connect(env);
      } else {
        osc.connect(env);
      }
      env.connect(destination);

      osc.start(spec.startAt);
      osc.stop(spec.startAt + spec.duration + 0.02);
    } catch {
      // Ignore transient Web Audio scheduling errors.
    }
  }
}
