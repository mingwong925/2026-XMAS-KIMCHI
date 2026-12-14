/**
 * Looping music and synthesized Web Audio SFX share the saved mute setting.
 */

export type PetKimchiSound = "tap" | "clear" | "streak" | "attack" | "gameover";

const MUTE_KEY = "office-party.pet-kimchi.muted";
const TAP_NOTES_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

type AudioContextCtor = typeof AudioContext;

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Restricted storage is non-fatal.
  }
}

function resolveAudioContextCtor(): AudioContextCtor | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

export class PetKimchiSfx {
  readonly music = document.createElement("audio");
  private musicActive = false;
  private ctx: AudioContext | null = null;
  private mutedValue: boolean;
  private disposed = false;

  constructor() {
    this.mutedValue = readMuted();
    this.music.preload = "metadata";
    this.music.loop = true;
    this.music.volume = 0.4;
    this.music.src = "/games/pet-kimchi/audio/Sleigh%20Sprint.mp3";
  }

  setDucked(active: boolean): void {
    this.music.volume = active ? 0.16 : 0.4;
  }

  setMusicActive(active: boolean): void {
    if (this.disposed) return;
    this.musicActive = active;
    if (!active || this.mutedValue) {
      this.music.pause();
    } else if (this.music.paused) {
      void this.music.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.warn("Pet Kimchi: background music could not play", error);
      });
    }
  }

  get muted(): boolean {
    return this.mutedValue;
  }

  setMuted(muted: boolean): void {
    this.mutedValue = muted;
    this.setMusicActive(this.musicActive);
    writeMuted(muted);
  }

  toggleMute(): boolean {
    this.setMuted(!this.mutedValue);
    return this.mutedValue;
  }

  unlock(): void {
    if (this.disposed || this.mutedValue) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
  }

  play(sound: PetKimchiSound, stepIndex = 0): void {
    if (this.disposed || this.mutedValue) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    switch (sound) {
      case "tap":
        this.tone(ctx, TAP_NOTES_HZ[stepIndex % TAP_NOTES_HZ.length]!, now, 0.085, "triangle", 0.14);
        break;
      case "clear":
        this.tone(ctx, 523.25, now, 0.09, "triangle", 0.13);
        this.tone(ctx, 659.25, now + 0.055, 0.1, "triangle", 0.14);
        this.tone(ctx, 783.99, now + 0.11, 0.16, "sine", 0.16);
        break;
      case "streak":
        this.tone(ctx, 659.25, now, 0.09, "triangle", 0.13);
        this.tone(ctx, 783.99, now + 0.05, 0.1, "triangle", 0.14);
        this.tone(ctx, 1046.5, now + 0.1, 0.14, "sine", 0.16);
        this.tone(ctx, 1318.51, now + 0.15, 0.22, "sine", 0.15);
        break;
      case "attack":
        this.attackSwipe(ctx, now);
        break;
      case "gameover":
        this.tone(ctx, 392.0, now, 0.18, "triangle", 0.15);
        this.tone(ctx, 349.23, now + 0.16, 0.2, "triangle", 0.14);
        this.tone(ctx, 293.66, now + 0.34, 0.34, "sawtooth", 0.09);
        break;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.music.pause();
    this.music.removeAttribute("src");
    this.music.load();
    this.music.remove();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== "closed") {
      void ctx.close().catch(() => undefined);
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(
    ctx: AudioContext,
    frequency: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    volume: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private attackSwipe(ctx: AudioContext, startTime: number): void {
    // Descending playful cat-hiss / swipe transient.
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(340, startTime);
    osc.frequency.exponentialRampToValueAtTime(115, startTime + 0.28);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.16, startTime + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.32);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + 0.34);

    // Filtered noise swipe burst.
    const sampleRate = ctx.sampleRate;
    const frames = Math.max(1, Math.floor(sampleRate * 0.22));
    const buffer = ctx.createBuffer(1, frames, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1800, startTime);
    filter.frequency.exponentialRampToValueAtTime(520, startTime + 0.2);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.18, startTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.22);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(startTime);
  }
}
