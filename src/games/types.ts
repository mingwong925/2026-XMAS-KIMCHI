import type { Engine } from "../engine/Engine";
import type { MiniGameEventSink } from "./events";

/**
 * Shared Mini-Game contract (isolated sandbox copy).
 *
 * Keep these interface signatures intact so updated mini-games under
 * `src/games/racing/` and `src/games/pet-kimchi/` drop cleanly back into the
 * main Office Hub repository without contract changes.
 *
 * A Mini-Game must only rely on `MiniGameContext` and its own directory +
 * `public/games/<game>/` assets.
 */

export type MiniGameId = "can-dash" | "pet-kimchi";

export type MiniGamePresentation = "3d-world" | "2d-overlay";

/** Optional game-specific display details shown beside a score. */
export interface ScoreMeta {
  readonly cans?: number;
  readonly timeMs?: number;
  readonly roundsCleared?: number;
  readonly bestStreak?: number;
}

export interface MiniGameRunResult {
  readonly gameId: MiniGameId;
  /** Higher-is-better numeric score for the Party Board. */
  readonly score: number;
  /** Optional game-specific display details shown beside the score. */
  readonly meta?: ScoreMeta;
  /** False when the player aborted early and no score should be posted. */
  readonly completed: boolean;
}

/**
 * Optional read-only Office data in the main Hub host (always omitted in this
 * isolated sandbox and in standalone/room modes).
 */
export interface MiniGameOffice {
  readonly collision: readonly unknown[];
  readonly layout: Readonly<Record<string, unknown>>;
}

/** Optional user-facing submission status returned by the host. */
export interface MiniGameSubmitFeedback {
  readonly text: string;
  readonly tone?: "ok" | "offline" | "error";
}

export interface MiniGameContext {
  /** Shared Engine (renderer, scene, camera, frame loop). Read-only reference. */
  readonly engine: Engine;
  /** Optional Office bounds/layout — omitted in isolated sandbox & room hosts. */
  readonly office?: MiniGameOffice;
  /** Dedicated DOM mount layer, above the canvas, for this game's HUD/overlay. */
  readonly overlayRoot: HTMLElement;
  /** Submit a completed run to the host (simulated locally in this sandbox). */
  submitScore(result: MiniGameRunResult): Promise<MiniGameSubmitFeedback | void>;
  /** Return control cleanly to the host menu. */
  requestExit(result?: MiniGameRunResult): void;
  /** Host-owned exit copy for game-owned exit controls. */
  readonly exitLabel?: string;
  /** Rebuild the static shadow map after adding/moving shadow-casting meshes. */
  markShadowsDirty(): void;
  /** Optional structured gameplay facts emitted to the host. */
  readonly events?: MiniGameEventSink;
}

export interface MiniGameInstance {
  /** Begin gameplay after mount. */
  start(): void;
  /** Optional host-triggered start (used by synchronized room heats in main). */
  begin?(): void;
  /** Suspend timers/input while a host overlay is open. */
  pause(): void;
  /** Resume gameplay after host pause. */
  resume(): void;
  /** Release all DOM, listeners, audio, timers, and Three.js GPU resources once. */
  dispose(): void;
  /** Optional audio ducking hook while Kimchi speaks in the main Hub. */
  setNarration?(active: boolean): void;
}

export interface MiniGameDefinition {
  readonly id: MiniGameId;
  readonly title: string;
  readonly subtitle: string;
  /**
   * "3d-world": renders via Three.js `Engine` (Can Dash).
   * "2d-overlay": suspends 3D rendering while showing a full-screen 2D UI (Pet Kimchi).
   */
  readonly presentation: MiniGamePresentation;
  /** True when the game supports touch play without pointer lock. */
  readonly mobileSupported: boolean;
  mount(context: MiniGameContext): MiniGameInstance;
}
