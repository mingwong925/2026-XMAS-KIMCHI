import { BASE_CRUISE_SPEED } from "./physics";
import { CAN_DASH_ASSETS } from "./scene";
import { CanDashSfx } from "./sfx";

export interface CanDashAudioSyncState {
  readonly active: boolean;
  readonly paused: boolean;
  readonly finished: boolean;
  readonly drifting: boolean;
  readonly finalStretch?: boolean;
  readonly speed?: number;
  readonly maxSpeed?: number;
  readonly offTrack?: boolean;
  readonly boosting?: boolean;
  readonly revving?: boolean;
}

export interface CanDashAudioOptions {
  readonly onEnabledChange?: (enabled: boolean) => void;
  readonly onPlaybackFailed?: () => void;
}

/**
 * Owns Can Dash's three HTMLAudioElement tracks (`rice_bgm.mp3`, `car-skid.m4a`,
 * `bling.m4a`) in memory without appending stray tags to `document.body`, and
 * coordinates mute/pause/dispose with procedural Web Audio cues (`CanDashSfx`).
 */
export class CanDashAudio {
  readonly sfx = new CanDashSfx();

  private readonly bgm: HTMLAudioElement;
  private readonly driftSfx: HTMLAudioElement;
  private readonly pickupSfx: HTMLAudioElement;
  private enabled = true;
  private ducked = false;
  private disposed = false;
  private currentPlaybackRate = 1;

  constructor(private readonly options: CanDashAudioOptions = {}) {
    this.bgm = new Audio(CAN_DASH_ASSETS.audio.bgm);
    this.bgm.preload = "none";
    this.bgm.loop = true;
    this.bgm.volume = 0.4;

    this.driftSfx = new Audio(CAN_DASH_ASSETS.audio.skid);
    this.driftSfx.preload = "auto";
    this.driftSfx.loop = true;
    this.driftSfx.volume = 0.5;

    this.pickupSfx = new Audio(CAN_DASH_ASSETS.audio.pickup);
    this.pickupSfx.preload = "auto";
    this.pickupSfx.volume = 0.7;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Lower music/skid/pickup while Kimchi speaks, then restore (Phase 27). */
  setDucked(active: boolean): void {
    if (this.disposed || this.ducked === active) return;
    this.ducked = active;
    this.bgm.volume = active ? 0.16 : 0.4;
    this.driftSfx.volume = active ? 0.18 : 0.5;
    this.pickupSfx.volume = active ? 0.32 : 0.7;
  }

  unlock(): void {
    if (this.disposed) return;
    this.sfx.unlock();
  }

  setEnabled(enabled: boolean, state: CanDashAudioSyncState, userInitiated = false): void {
    if (this.disposed) return;
    this.enabled = enabled;
    this.sfx.setEnabled(this.enabled);
    if (userInitiated && enabled) {
      this.sfx.unlock();
    }
    this.options.onEnabledChange?.(this.enabled);
    this.sync(state, userInitiated);
  }

  sync(state: CanDashAudioSyncState, userInitiated = false): void {
    if (this.disposed) return;
    if (userInitiated && this.enabled) {
      this.sfx.unlock();
    }

    const targetRate = state.finalStretch ? 1.07 : 1.0;
    if (this.currentPlaybackRate !== targetRate) {
      this.currentPlaybackRate = targetRate;
      this.bgm.playbackRate = targetRate;
    }

    const activeUnpaused = state.active && !state.paused && !state.finished;
    this.sfx.setEnabled(this.enabled);
    this.sfx.setPaused(!activeUnpaused);
    this.sfx.updateEngine({
      active: this.enabled && activeUnpaused,
      speed: state.speed ?? 0,
      maxSpeed: state.maxSpeed ?? BASE_CRUISE_SPEED,
      offTrack: state.offTrack ?? false,
      boosting: state.boosting ?? false,
      revving: state.revving ?? false,
    });

    const shouldPlayBgm = this.enabled && activeUnpaused;
    if (!shouldPlayBgm) {
      if (!this.bgm.paused) this.bgm.pause();
      this.setDriftActive(false);
      return;
    }

    if (this.bgm.paused) {
      void this.bgm.play().catch((error: unknown) => {
        if (this.disposed) return;
        const name = error instanceof Error ? error.name : "";
        if (name === "AbortError" && this.bgm.paused) return;
        this.enabled = false;
        this.sfx.setEnabled(false);
        this.options.onEnabledChange?.(false);
        if (userInitiated) {
          this.options.onPlaybackFailed?.();
        }
      });
    }

    const shouldPlayDrift = this.enabled && state.drifting && activeUnpaused;
    this.setDriftActive(shouldPlayDrift);
  }

  stopDrift(): void {
    this.setDriftActive(false);
  }

  playPickup(): void {
    if (this.disposed || !this.enabled) return;
    try {
      this.pickupSfx.currentTime = 0;
    } catch {
      // Ignore seeking before metadata loads.
    }
    void this.pickupSfx.play().catch(() => {});
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.sfx.dispose();
    for (const element of [this.bgm, this.driftSfx, this.pickupSfx]) {
      element.pause();
      try {
        element.currentTime = 0;
      } catch {
        // Ignore unready media elements.
      }
      element.removeAttribute("src");
      element.load();
    }
  }

  private setDriftActive(active: boolean): void {
    if (!active) {
      if (!this.driftSfx.paused) {
        this.driftSfx.pause();
        try {
          this.driftSfx.currentTime = 0;
        } catch {
          // Ignore unready media elements.
        }
      }
      return;
    }
    if (this.driftSfx.paused) {
      void this.driftSfx.play().catch(() => {});
    }
  }
}
