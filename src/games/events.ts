import type { MiniGameId, ScoreMeta } from "./types";

/**
 * Structured Mini-Game facts (Phase 27 D4). Games emit facts; the client-side
 * `CommentarySpotter` turns them into perception prose and decides when Kimchi
 * may speak. A Mini-Game never imports anything from `src/v2v/`.
 */
export type MiniGameEvent =
  | { readonly type: "run-start"; readonly gameId: MiniGameId; readonly atMs: number }
  | {
      readonly type: "progress";
      readonly gameId: MiniGameId;
      readonly atMs: number;
      readonly label: "snacks" | "rounds";
      readonly current: number;
      readonly goal?: number;
      readonly elapsedMs: number;
      readonly hearts?: number;
      readonly streak?: number;
      readonly multiplier?: number;
    }
  | {
      readonly type: "final-stretch";
      readonly gameId: MiniGameId;
      readonly atMs: number;
      readonly current: number;
      readonly goal: number;
    }
  | { readonly type: "boost"; readonly gameId: MiniGameId; readonly atMs: number; readonly tier?: number }
  | {
      readonly type: "setback";
      readonly gameId: MiniGameId;
      readonly atMs: number;
      readonly kind: "wall" | "off-road" | "wrong-way";
    }
  | {
      readonly type: "heart-lost";
      readonly gameId: MiniGameId;
      readonly atMs: number;
      readonly hearts: number;
      readonly reason: "wrong" | "timeout";
    }
  | {
      readonly type: "round-cleared";
      readonly gameId: MiniGameId;
      readonly atMs: number;
      readonly points: number;
      readonly streak: number;
      readonly multiplier: number;
      readonly tier: number;
      /** True cleared-round count when the game reports one (Phase 31). */
      readonly roundsCleared?: number;
    }
  | {
      readonly type: "game-over";
      readonly gameId: MiniGameId;
      readonly atMs: number;
      readonly score: number;
      readonly meta?: ScoreMeta;
    }
  | { readonly type: "paused"; readonly gameId: MiniGameId; readonly atMs: number }
  | { readonly type: "resumed"; readonly gameId: MiniGameId; readonly atMs: number };

/** The optional `MiniGameContext.events` sink the host injects. */
export interface MiniGameEventSink {
  emit(event: MiniGameEvent): void;
}
