/**
 * Pure deterministic state machine for **Pet Kimchi** (ADR 0022).
 *
 * Zero DOM, Web Audio, or timer dependencies: time and randomness are injected
 * so gameplay runs identically in browsers and fast Node unit tests.
 */

export const DIRECTIONS = ["left", "up", "down", "right"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export type PetKimchiPhase = "ready" | "playing" | "attack" | "gameover";
export type AttackReason = "timeout";

export interface PetKimchiConfig {
  readonly startingHearts: number;
  readonly attackDurationMs: number;
  readonly baseRoundMs: number;
  readonly minRoundMs: number;
  readonly msStepPerTier: number;
  readonly roundsPerTier: number;
  readonly minLength: number;
  readonly maxLength: number;
}

export const DEFAULT_PET_KIMCHI_CONFIG: PetKimchiConfig = {
  startingHearts: 3,
  attackDurationMs: 1800,
  baseRoundMs: 4500,
  minRoundMs: 1800,
  msStepPerTier: 270,
  roundsPerTier: 2,
  minLength: 4,
  maxLength: 8,
};

export interface PetKimchiEngineOptions {
  readonly config?: Partial<PetKimchiConfig>;
  readonly rng?: () => number;
  readonly nowMs?: () => number;
}

export interface PetKimchiTierSpec {
  readonly tier: number;
  readonly sequenceLength: number;
  readonly roundDurationMs: number;
}

export interface PetKimchiSnapshot {
  readonly phase: PetKimchiPhase;
  readonly paused: boolean;
  readonly hearts: number;
  readonly maxHearts: number;
  readonly score: number;
  readonly lastRoundPoints: number;
  readonly lastSpeedBonus: number;
  readonly roundsCleared: number;
  readonly tier: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly multiplier: number;
  readonly sequence: readonly Direction[];
  readonly cursor: number;
  readonly roundDurationMs: number;
  readonly remainingMs: number;
  readonly attackRemainingMs: number;
  readonly attackReason: AttackReason | null;
}

export type PetKimchiEvent =
  | {
      readonly type: "started";
      readonly sequence: readonly Direction[];
      readonly roundDurationMs: number;
    }
  | { readonly type: "input-reset" }
  | {
      readonly type: "step";
      readonly direction: Direction;
      readonly cursor: number;
      readonly length: number;
    }
  | {
      readonly type: "round-cleared";
      readonly points: number;
      readonly speedBonus: number;
      readonly multiplier: number;
      readonly streak: number;
      readonly roundsCleared: number;
      readonly sequence: readonly Direction[];
      readonly roundDurationMs: number;
      readonly tier: number;
    }
  | {
      readonly type: "attack";
      readonly reason: AttackReason;
      readonly heartsRemaining: number;
    }
  | {
      readonly type: "round-dealt";
      readonly sequence: readonly Direction[];
      readonly roundDurationMs: number;
      readonly tier: number;
    }
  | {
      readonly type: "gameover";
      readonly score: number;
      readonly roundsCleared: number;
      readonly bestStreak: number;
    };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function tierSpecForRounds(
  roundsCleared: number,
  config: PetKimchiConfig = DEFAULT_PET_KIMCHI_CONFIG,
): PetKimchiTierSpec {
  const safeRounds = Math.max(0, Math.floor(roundsCleared));
  const tier = Math.floor(safeRounds / config.roundsPerTier);
  const sequenceLength = Math.min(config.maxLength, config.minLength + Math.floor(tier / 2));
  const roundDurationMs = Math.max(config.minRoundMs, config.baseRoundMs - tier * config.msStepPerTier);
  return { tier, sequenceLength, roundDurationMs };
}

export function streakMultiplier(streak: number): number {
  if (streak <= 0) return 1.0;
  return Math.min(3.0, 1.0 + Math.floor(streak / 2) * 0.25);
}

/**
 * Generates an arrow sequence while preventing 4 identical directions in a row
 * so rounds stay rhythmic and readable under any RNG stream.
 */
export function generateSequence(length: number, rng: () => number): Direction[] {
  const sequence: Direction[] = [];
  for (let i = 0; i < length; i += 1) {
    let candidates: readonly Direction[] = DIRECTIONS;
    if (
      i >= 3 &&
      sequence[i - 1] === sequence[i - 2] &&
      sequence[i - 2] === sequence[i - 3]
    ) {
      const forbidden = sequence[i - 1];
      candidates = DIRECTIONS.filter((dir) => dir !== forbidden);
    }
    const raw = rng();
    const normalized = Number.isFinite(raw) ? clamp(raw, 0, 1 - Number.EPSILON) : 0;
    const index = Math.min(candidates.length - 1, Math.floor(normalized * candidates.length));
    sequence.push(candidates[index]!);
  }
  return sequence;
}

export class PetKimchiEngine {
  readonly config: PetKimchiConfig;
  private readonly rng: () => number;
  private readonly clock: () => number;

  private phase: PetKimchiPhase = "ready";
  private paused = false;
  private pausedAtMs: number | null = null;
  private hearts: number;
  private score = 0;
  private lastRoundPoints = 0;
  private lastSpeedBonus = 0;
  private roundsCleared = 0;
  private streak = 0;
  private bestStreak = 0;
  private sequence: Direction[] = [];
  private cursor = 0;
  private tier = 0;
  private roundDurationMs: number;
  private roundEndsAtMs = 0;
  private attackEndsAtMs = 0;
  private attackReason: AttackReason | null = null;

  constructor(options: PetKimchiEngineOptions = {}) {
    this.config = { ...DEFAULT_PET_KIMCHI_CONFIG, ...options.config };
    this.rng = options.rng ?? Math.random;
    this.clock = options.nowMs ?? (() => Date.now());
    this.hearts = this.config.startingHearts;
    this.roundDurationMs = this.config.baseRoundMs;
  }

  reset(): void {
    this.phase = "ready";
    this.paused = false;
    this.pausedAtMs = null;
    this.hearts = this.config.startingHearts;
    this.score = 0;
    this.lastRoundPoints = 0;
    this.lastSpeedBonus = 0;
    this.roundsCleared = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.sequence = [];
    this.cursor = 0;
    this.tier = 0;
    this.roundDurationMs = this.config.baseRoundMs;
    this.roundEndsAtMs = 0;
    this.attackEndsAtMs = 0;
    this.attackReason = null;
  }

  start(nowMs: number = this.clock()): PetKimchiEvent[] {
    this.reset();
    this.phase = "playing";
    this.dealRound(nowMs);
    return [
      {
        type: "started",
        sequence: [...this.sequence],
        roundDurationMs: this.roundDurationMs,
      },
    ];
  }

  pause(nowMs: number = this.clock()): void {
    if (this.paused) return;
    this.paused = true;
    this.pausedAtMs = nowMs;
  }

  resume(nowMs: number = this.clock()): void {
    if (!this.paused) return;
    if (this.pausedAtMs !== null) {
      const pauseDuration = Math.max(0, nowMs - this.pausedAtMs);
      if (this.phase === "playing") this.roundEndsAtMs += pauseDuration;
      else if (this.phase === "attack") this.attackEndsAtMs += pauseDuration;
    }
    this.paused = false;
    this.pausedAtMs = null;
  }

  tick(nowMs: number = this.clock()): PetKimchiEvent[] {
    if (this.paused) return [];
    if (this.phase === "playing") {
      if (nowMs >= this.roundEndsAtMs) {
        return [this.triggerTimeout(nowMs)];
      }
      return [];
    }
    if (this.phase === "attack") {
      if (nowMs >= this.attackEndsAtMs) {
        if (this.hearts === 0) {
          this.phase = "gameover";
          this.attackEndsAtMs = 0;
          return [
            {
              type: "gameover",
              score: this.score,
              roundsCleared: this.roundsCleared,
              bestStreak: this.bestStreak,
            },
          ];
        }
        this.phase = "playing";
        this.attackReason = null;
        this.attackEndsAtMs = 0;
        this.dealRound(nowMs);
        return [
          {
            type: "round-dealt",
            sequence: [...this.sequence],
            roundDurationMs: this.roundDurationMs,
            tier: this.tier,
          },
        ];
      }
    }
    return [];
  }

  input(direction: Direction, nowMs: number = this.clock()): PetKimchiEvent[] {
    if (this.paused || this.phase !== "playing") return [];
    if (nowMs >= this.roundEndsAtMs) {
      return [this.triggerTimeout(nowMs)];
    }

    const expected = this.sequence[this.cursor];
    if (direction !== expected) {
      this.cursor = 0;
      return [{ type: "input-reset" }];
    }

    this.cursor += 1;
    const stepEvent: PetKimchiEvent = {
      type: "step",
      direction,
      cursor: this.cursor,
      length: this.sequence.length,
    };

    if (this.cursor < this.sequence.length) {
      return [stepEvent];
    }

    // Sequence completed cleanly!
    const remainingMs = Math.max(0, this.roundEndsAtMs - nowMs);
    const remainingRatio = clamp(
      this.roundDurationMs > 0 ? remainingMs / this.roundDurationMs : 0,
      0,
      1,
    );
    const completedLength = this.sequence.length;
    this.roundsCleared += 1;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    const multiplier = streakMultiplier(this.streak);
    const speedBonus = Math.round(remainingRatio * 100);
    const roundPoints = Math.round((100 * completedLength + speedBonus) * multiplier);
    this.lastSpeedBonus = speedBonus;
    this.lastRoundPoints = roundPoints;
    this.score += roundPoints;

    this.dealRound(nowMs);

    return [
      stepEvent,
      {
        type: "round-cleared",
        points: roundPoints,
        speedBonus,
        multiplier,
        streak: this.streak,
        roundsCleared: this.roundsCleared,
        sequence: [...this.sequence],
        roundDurationMs: this.roundDurationMs,
        tier: this.tier,
      },
    ];
  }

  snapshot(nowMs: number = this.clock()): PetKimchiSnapshot {
    const effectiveNow = this.paused && this.pausedAtMs !== null ? this.pausedAtMs : nowMs;
    const remainingMs =
      this.phase === "playing"
        ? clamp(this.roundEndsAtMs - effectiveNow, 0, this.roundDurationMs)
        : 0;
    const attackRemainingMs =
      this.phase === "attack"
        ? clamp(this.attackEndsAtMs - effectiveNow, 0, this.config.attackDurationMs)
        : 0;

    return {
      phase: this.phase,
      paused: this.paused,
      hearts: this.hearts,
      maxHearts: this.config.startingHearts,
      score: this.score,
      lastRoundPoints: this.lastRoundPoints,
      lastSpeedBonus: this.lastSpeedBonus,
      roundsCleared: this.roundsCleared,
      tier: this.tier,
      streak: this.streak,
      bestStreak: this.bestStreak,
      multiplier: streakMultiplier(this.streak),
      sequence: [...this.sequence],
      cursor: this.cursor,
      roundDurationMs: this.roundDurationMs,
      remainingMs,
      attackRemainingMs,
      attackReason: this.attackReason,
    };
  }

  private dealRound(nowMs: number): void {
    const spec = tierSpecForRounds(this.roundsCleared, this.config);
    this.tier = spec.tier;
    this.roundDurationMs = spec.roundDurationMs;
    this.sequence = generateSequence(spec.sequenceLength, this.rng);
    this.cursor = 0;
    this.roundEndsAtMs = nowMs + this.roundDurationMs;
  }

  private triggerTimeout(nowMs: number): PetKimchiEvent {
    this.hearts = Math.max(0, this.hearts - 1);
    this.streak = 0;
    this.phase = "attack";
    this.attackReason = "timeout";
    this.attackEndsAtMs = nowMs + this.config.attackDurationMs;
    return {
      type: "attack",
      reason: this.attackReason,
      heartsRemaining: this.hearts,
    };
  }
}
