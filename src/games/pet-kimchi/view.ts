import {
  PetKimchiEngine,
  type Direction,
  type PetKimchiConfig,
  type PetKimchiEvent,
  type PetKimchiSnapshot,
} from "./engine";
import {
  DEFAULT_KIMCHI_MEDIA_MANIFEST,
  KimchiMediaStage,
  getMoodText,
  type KimchiMediaManifest,
  type KimchiVideoState,
} from "./media";
import { PetKimchiSfx } from "./sfx";

/**
 * Shared responsive arcade UI for **Pet Kimchi** (mounted both inside the
 * Main-Machine `2d-overlay` Mini-Game host and inside the standalone `/play`
 * Mobile Client).
 *
 * Notice: this module intentionally never imports CSS, `three`, Rapier, V2V,
 * `src/games/racing/`, or Hub internals so `/play` stays lightweight and unit
 * tests can import cleanly.
 */

export interface PetKimchiRunSummary {
  readonly score: number;
  readonly roundsCleared: number;
  readonly bestStreak: number;
}

export interface PetKimchiSubmitFeedback {
  readonly text: string;
  readonly tone?: "ok" | "offline" | "error";
}

export interface PetKimchiViewOptions {
  readonly container: HTMLElement;
  readonly surface: "overlay" | "mobile";
  readonly manifest?: KimchiMediaManifest;
  readonly config?: Partial<PetKimchiConfig>;
  /** Phase 27: forward deterministic engine facts to the Hub commentary seam. */
  readonly onEngineEvent?: (event: PetKimchiEvent) => void;
  /** Phase 27: an at-most-1 Hz snapshot for progress perception. */
  readonly onSnapshot?: (snapshot: PetKimchiSnapshot) => void;
  /** Phase 28: notify host when user toggles the in-game Pause modal. */
  readonly onPauseChange?: (paused: boolean) => void;
  readonly onRunComplete?: (
    summary: PetKimchiRunSummary,
  ) => void | PetKimchiSubmitFeedback | Promise<PetKimchiSubmitFeedback | void>;
  readonly onExit?: () => void;
  /** Host-owned exit copy; the office default stays **返回辦公室**. */
  readonly exitLabel?: string;
}

const BEST_SCORE_STORAGE_KEY = "office-party.pet-kimchi.best-score";

const PAW_ICON_SVG = `<svg class="pk-paw-svg" viewBox="0 0 64 64" aria-hidden="true">
  <path class="pk-paw-body" d="M 28.2 8.2 L 9.2 28.4 C 6.6 31.2, 8.5 36, 12.4 36 L 21.5 36 L 21.5 53.5 C 21.5 56.8, 24.2 59.5, 27.5 59.5 L 36.5 59.5 C 39.8 59.5, 42.5 56.8, 42.5 53.5 L 42.5 36 L 51.6 36 C 55.5 36, 57.4 31.2, 54.8 28.4 L 35.8 8.2 C 33.7 6, 30.3 6, 28.2 8.2 Z" />
  <circle class="pk-paw-bean" cx="24.2" cy="26.5" r="2.9" />
  <circle class="pk-paw-bean" cx="32" cy="21.5" r="3.1" />
  <circle class="pk-paw-bean" cx="39.8" cy="26.5" r="2.9" />
  <path class="pk-paw-bean" d="M 32 27.8 C 36 27.8, 39.2 31.4, 39.2 35 C 39.2 37.6, 36.7 39.2, 34.3 38.3 C 32.8 37.8, 31.2 37.8, 29.7 38.3 C 27.3 39.2, 24.8 37.6, 24.8 35 C 24.8 31.4, 28 27.8, 32 27.8 Z" />
</svg>`;

const ARROW_LABELS: Record<Direction, string> = {
  left: "向左",
  up: "向上",
  down: "向下",
  right: "向右",
};

const PAD_ORDER: readonly Direction[] = ["left", "up", "down", "right"];

const KEY_TO_DIRECTION: Record<string, Direction> = {
  ArrowLeft: "left",
  KeyA: "left",
  ArrowUp: "up",
  KeyW: "up",
  ArrowDown: "down",
  KeyS: "down",
  ArrowRight: "right",
  KeyD: "right",
};

function mediaStateFor(snapshot: PetKimchiSnapshot): KimchiVideoState {
  if (snapshot.phase === "attack") return "attack";
  if (snapshot.phase === "gameover") return "gameover";
  if (snapshot.phase === "ready") return "idle";
  if (snapshot.streak >= 4) return "ecstatic";
  if (snapshot.streak >= 1) return "happy";
  return "idle";
}

function streakTierFor(streak: number): 0 | 1 | 2 | 3 {
  if (streak >= 6) return 3;
  if (streak >= 4) return 2;
  if (streak >= 2) return 1;
  return 0;
}

function formatMultiplier(multiplier: number): string {
  return Number.isInteger(multiplier)
    ? `×${multiplier.toFixed(1)}`
    : `×${multiplier.toFixed(2).replace(/0$/, "")}`;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select") !== null;
}

function readBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeBestScore(score: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(Math.max(0, Math.round(score))));
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}

export class PetKimchiView {
  readonly root: HTMLElement;
  private readonly engine: PetKimchiEngine;
  private readonly media: KimchiMediaStage;
  private readonly sfx: PetKimchiSfx;
  private readonly heartsEl: HTMLElement;
  private readonly heartIcons: HTMLElement[];
  private readonly scoreEl: HTMLElement;
  private readonly streakEl: HTMLElement;
  private readonly roundsEl: HTMLElement;
  private readonly statusEl: HTMLElement;
  private readonly muteButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly timerFill: HTMLElement;
  private readonly timerTrack: HTMLElement;
  private readonly sequenceEl: HTMLElement;
  private readonly padButtons = new Map<Direction, HTMLButtonElement>();
  private readonly readyCard: HTMLElement;
  private readonly readyBestEl: HTMLElement;
  private readonly startButton: HTMLButtonElement;
  private readonly pauseOverlay: HTMLElement;
  private readonly resumeButton: HTMLButtonElement;
  private readonly restartButton: HTMLButtonElement;
  private readonly gameoverCard: HTMLElement;
  private readonly finalScoreEl: HTMLElement;
  private readonly finalRoundsEl: HTMLElement;
  private readonly finalStreakEl: HTMLElement;
  private readonly submitStatusEl: HTMLElement;
  private readonly bestScoreEl: HTMLElement;
  private readonly retryButton: HTMLButtonElement;
  private readonly exitButton?: HTMLButtonElement;
  private readonly abort = new AbortController();
  private readonly heldCodes = new Set<string>();
  private readonly blockedCodes = new Set<string>();
  private readonly padFlashTimers = new Map<Direction, ReturnType<typeof setTimeout>>();

  private rafId: number | null = null;
  private tapCombo = 0;
  private submitting = false;
  private userPaused = false;
  private hostPaused = false;
  private bestScore = readBestScore();
  private runSerial = 0;
  private runCaptured = false;
  private sequenceVersion = 0;
  private renderedSequenceVersion = -1;
  private disposed = false;
  private lastSnapshotAt = 0;

  constructor(private readonly options: PetKimchiViewOptions) {
    const exitLabel = options.exitLabel ?? "返回辦公室";
    this.engine = new PetKimchiEngine({
      ...(options.config ? { config: options.config } : {}),
      nowMs: () => performance.now(),
    });
    this.sfx = new PetKimchiSfx();
    this.media = new KimchiMediaStage(options.manifest ?? DEFAULT_KIMCHI_MEDIA_MANIFEST);
    this.media.setMuted(this.sfx.muted);

    this.root = document.createElement("section");
    this.root.className = "pk-root";
    this.root.setAttribute("lang", "zh-Hant");
    this.root.dataset.pkSurface = options.surface;
    this.root.dataset.pkPhase = "ready";
    this.root.dataset.pkPaused = "false";
    this.root.setAttribute("aria-label", "摸摸 KIMCHI");

    // --- Portrait arcade cabinet (`Score → 1:1 Video → Sequence → 1×4 Pad`) ---
    const cabinet = document.createElement("div");
    cabinet.className = "pk-cabinet";
    cabinet.dataset.pkCabinet = "";

    // --- Full-width top SCORE bar ---------------------------------------------
    const topbar = document.createElement("header");
    topbar.className = "pk-topbar";
    topbar.dataset.pkTopbar = "";

    const scoreHud = document.createElement("div");
    scoreHud.className = "pk-score-card";
    scoreHud.dataset.pkScoreCard = "";
    scoreHud.setAttribute("aria-live", "polite");

    const scoreTop = document.createElement("div");
    scoreTop.className = "pk-score-top";

    const scoreWrap = document.createElement("div");
    scoreWrap.className = "pk-stat pk-score-wrap";
    const scoreLabel = document.createElement("span");
    scoreLabel.className = "pk-stat-label";
    scoreLabel.textContent = "分數";
    this.scoreEl = document.createElement("strong");
    this.scoreEl.className = "pk-score-value";
    this.scoreEl.dataset.pkScore = "";
    this.scoreEl.textContent = "0";
    scoreWrap.append(scoreLabel, this.scoreEl);

    const heartsWrap = document.createElement("div");
    heartsWrap.className = "pk-stat pk-hearts-wrap";
    const heartsLabel = document.createElement("span");
    heartsLabel.className = "pk-stat-label";
    heartsLabel.textContent = "心心";
    this.heartsEl = document.createElement("div");
    this.heartsEl.className = "pk-hearts";
    this.heartsEl.dataset.pkHearts = "";
    this.heartsEl.dataset.hearts = String(this.engine.config.startingHearts);
    this.heartIcons = [];
    for (let i = 0; i < this.engine.config.startingHearts; i += 1) {
      const heart = document.createElement("span");
      heart.className = "pk-heart";
      heart.dataset.alive = "true";
      heart.textContent = "♥";
      heart.setAttribute("aria-hidden", "true");
      this.heartIcons.push(heart);
      this.heartsEl.append(heart);
    }
    heartsWrap.append(heartsLabel, this.heartsEl);
    scoreTop.append(scoreWrap, heartsWrap);

    const pills = document.createElement("div");
    pills.className = "pk-pills";
    this.streakEl = document.createElement("span");
    this.streakEl.className = "pk-pill pk-streak-pill";
    this.streakEl.dataset.pkStreak = "";
    this.streakEl.dataset.streak = "0";
    this.streakEl.dataset.tier = "0";
    this.streakEl.dataset.hot = "false";
    this.streakEl.textContent = "×1.0 · 0 連擊";
    this.roundsEl = document.createElement("span");
    this.roundsEl.className = "pk-pill pk-rounds-pill";
    this.roundsEl.dataset.pkRounds = "";
    this.roundsEl.textContent = "第 1 關";
    pills.append(this.streakEl, this.roundsEl);

    this.statusEl = document.createElement("div");
    this.statusEl.className = "pk-status-line";
    this.statusEl.dataset.pkStatus = "";
    this.statusEl.textContent = getMoodText("idle");

    scoreHud.append(scoreTop, pills, this.statusEl);

    // --- Top-right glossy arcade Sound + Pause icon bar -----------------------
    const actions = document.createElement("div");
    actions.className = "pk-hud-actions";

    this.muteButton = document.createElement("button");
    this.muteButton.type = "button";
    this.muteButton.className = "pk-icon-btn pk-sound-btn";
    this.muteButton.dataset.pkMute = "";
    this.syncMuteButton();

    this.pauseButton = document.createElement("button");
    this.pauseButton.type = "button";
    this.pauseButton.className = "pk-icon-btn pk-pause-btn";
    this.pauseButton.dataset.pkPause = "";
    this.pauseButton.setAttribute("aria-label", "暫停遊戲");
    this.pauseButton.setAttribute("aria-pressed", "false");
    this.pauseButton.title = "暫停 / 繼續";
    this.pauseButton.disabled = true;

    actions.append(this.muteButton, this.pauseButton);
    topbar.append(scoreHud, actions);

    // --- 1:1 square VIDEO stage -----------------------------------------------
    const stageWrap = document.createElement("div");
    stageWrap.className = "pk-stage-wrap";
    stageWrap.dataset.pkStage = "";
    stageWrap.append(this.media.element);

    // --- Ready overlay modal --------------------------------------------------
    this.readyCard = document.createElement("div");
    this.readyCard.className = "pk-overlay";
    this.readyCard.dataset.pkReady = "";

    const readyDialog = document.createElement("div");
    readyDialog.className = "pk-dialog";

    const readyTitle = document.createElement("h2");
    readyTitle.append("幫 KIMCHI 摸摸頭！", document.createElement("br"));
    const readyAccent = document.createElement("em");
    readyAccent.textContent = "聖誕節奏派對";
    readyTitle.append(readyAccent);

    const readyLead = document.createElement("p");
    readyLead.className = "pk-dialog-copy";
    readyLead.textContent =
      "限時內跟住箭嘴按！按錯就由第一個箭嘴重新開始，倒數照行。超時先會被抓，扣一粒心！";

    const controls = document.createElement("div");
    controls.className = "pk-controls";

    const dirSpan = document.createElement("span");
    dirSpan.className = "pk-controls-wide";
    for (const glyph of ["←", "↑", "↓", "→"]) {
      const kbd = document.createElement("kbd");
      kbd.textContent = glyph;
      dirSpan.append(kbd);
    }
    dirSpan.append(" / ");
    const wasdKbd = document.createElement("kbd");
    wasdKbd.textContent = "WASD";
    dirSpan.append(wasdKbd, " 摸摸方向");

    const startSpan = document.createElement("span");
    const spaceKbd = document.createElement("kbd");
    spaceKbd.textContent = "SPACE";
    startSpan.append(spaceKbd, " 開始");

    const escSpan = document.createElement("span");
    const escKbd = document.createElement("kbd");
    escKbd.textContent = "ESC";
    escSpan.append(escKbd, " 暫停");

    controls.append(dirSpan, startSpan, escSpan);

    const touchTip = document.createElement("p");
    touchTip.className = "pk-touch-tip";
    touchTip.textContent = "跟住金色箭嘴，按下方亮起嘅方向掣！";

    this.startButton = document.createElement("button");
    this.startButton.type = "button";
    this.startButton.className = "pk-primary-btn";
    this.startButton.dataset.pkStart = "";
    this.startButton.textContent = "開始摸 KIMCHI";

    readyDialog.append(readyTitle, readyLead, controls, touchTip, this.startButton);

    if (options.onExit) {
      const readySecondary = document.createElement("div");
      readySecondary.className = "pk-secondary-actions";
      const readyBack = document.createElement("button");
      readyBack.type = "button";
      readyBack.className = "pk-quiet-btn";
      readyBack.textContent = exitLabel;
      readyBack.addEventListener("click", () => options.onExit?.(), { signal: this.abort.signal });
      readySecondary.append(readyBack);
      readyDialog.append(readySecondary);
    }

    this.readyBestEl = document.createElement("span");
    this.readyBestEl.className = "pk-small-note";
    this.readyBestEl.dataset.pkReadyBest = "";
    readyDialog.append(this.readyBestEl);
    this.readyCard.append(readyDialog);

    // --- Pause overlay modal --------------------------------------------------
    this.pauseOverlay = document.createElement("div");
    this.pauseOverlay.className = "pk-overlay";
    this.pauseOverlay.dataset.pkPauseOverlay = "";
    this.pauseOverlay.hidden = true;

    const pauseDialog = document.createElement("div");
    pauseDialog.className = "pk-dialog";

    const pauseTitle = document.createElement("h2");
    pauseTitle.textContent = "休息一下";

    const pauseLead = document.createElement("p");
    pauseLead.className = "pk-dialog-copy";
    pauseLead.textContent = "KIMCHI 乖乖等你返嚟。準備好就繼續摸摸頭！";

    this.resumeButton = document.createElement("button");
    this.resumeButton.type = "button";
    this.resumeButton.className = "pk-primary-btn";
    this.resumeButton.dataset.pkResume = "";
    this.resumeButton.textContent = "繼續摸摸";

    const pauseSecondary = document.createElement("div");
    pauseSecondary.className = "pk-secondary-actions";

    this.restartButton = document.createElement("button");
    this.restartButton.type = "button";
    this.restartButton.className = "pk-quiet-btn";
    this.restartButton.dataset.pkRestart = "";
    this.restartButton.textContent = "重新開始";
    pauseSecondary.append(this.restartButton);

    if (options.onExit) {
      const pauseExit = document.createElement("button");
      pauseExit.type = "button";
      pauseExit.className = "pk-quiet-btn";
      pauseExit.dataset.pkExitPause = "";
      pauseExit.textContent = exitLabel;
      pauseExit.addEventListener("click", () => options.onExit?.(), { signal: this.abort.signal });
      pauseSecondary.append(pauseExit);
    }

    pauseDialog.append(pauseTitle, pauseLead, this.resumeButton, pauseSecondary);
    this.pauseOverlay.append(pauseDialog);

    // --- Game Over overlay modal ----------------------------------------------
    this.gameoverCard = document.createElement("div");
    this.gameoverCard.className = "pk-overlay";
    this.gameoverCard.dataset.pkGameover = "";
    this.gameoverCard.hidden = true;

    const overDialog = document.createElement("div");
    overDialog.className = "pk-dialog";

    const overTitle = document.createElement("h2");
    overTitle.textContent = "KIMCHI 唔俾摸喇！";

    const summaryGrid = document.createElement("dl");
    summaryGrid.className = "pk-summary-grid";

    const scoreItem = document.createElement("div");
    const scoreDt = document.createElement("dt");
    scoreDt.textContent = "總分";
    this.finalScoreEl = document.createElement("dd");
    this.finalScoreEl.dataset.pkFinalScore = "";
    this.finalScoreEl.textContent = "0";
    scoreItem.append(scoreDt, this.finalScoreEl);

    const roundsItem = document.createElement("div");
    const roundsDt = document.createElement("dt");
    roundsDt.textContent = "過關";
    this.finalRoundsEl = document.createElement("dd");
    this.finalRoundsEl.dataset.pkFinalRounds = "";
    this.finalRoundsEl.textContent = "0";
    roundsItem.append(roundsDt, this.finalRoundsEl);

    const streakItem = document.createElement("div");
    const streakDt = document.createElement("dt");
    streakDt.textContent = "最高連擊";
    this.finalStreakEl = document.createElement("dd");
    this.finalStreakEl.dataset.pkFinalStreak = "";
    this.finalStreakEl.textContent = "0";
    streakItem.append(streakDt, this.finalStreakEl);

    summaryGrid.append(scoreItem, roundsItem, streakItem);

    this.submitStatusEl = document.createElement("p");
    this.submitStatusEl.className = "pk-submit-status";
    this.submitStatusEl.dataset.pkSubmitStatus = "";
    this.submitStatusEl.setAttribute("role", "status");
    this.submitStatusEl.setAttribute("aria-live", "polite");
    this.submitStatusEl.hidden = true;

    this.retryButton = document.createElement("button");
    this.retryButton.type = "button";
    this.retryButton.className = "pk-primary-btn";
    this.retryButton.dataset.pkRetry = "";
    this.retryButton.textContent = "再玩一次";

    overDialog.append(overTitle, summaryGrid, this.retryButton);

    if (options.onExit) {
      const overSecondary = document.createElement("div");
      overSecondary.className = "pk-secondary-actions";
      this.exitButton = document.createElement("button");
      this.exitButton.type = "button";
      this.exitButton.className = "pk-quiet-btn";
      this.exitButton.dataset.pkExit = "";
      this.exitButton.textContent = exitLabel;
      this.exitButton.addEventListener("click", () => options.onExit?.(), {
        signal: this.abort.signal,
      });
      overSecondary.append(this.exitButton);
      overDialog.append(overSecondary);
    }

    this.bestScoreEl = document.createElement("span");
    this.bestScoreEl.className = "pk-small-note";
    this.bestScoreEl.dataset.pkBestScore = "";

    overDialog.append(this.submitStatusEl, this.bestScoreEl);
    this.gameoverCard.append(overDialog);

    // --- Lower controls deck: Sequence panel + horizontal 1×4 Virtual Pad -----
    const controlsDeck = document.createElement("div");
    controlsDeck.className = "pk-controls-deck";
    controlsDeck.dataset.pkControlsDeck = "";

    const sequencePanel = document.createElement("div");
    sequencePanel.className = "pk-sequence-panel";
    sequencePanel.dataset.pkSequencePanel = "";

    this.timerTrack = document.createElement("div");
    this.timerTrack.className = "pk-timer-track";
    this.timerTrack.setAttribute("role", "progressbar");
    this.timerTrack.setAttribute("aria-label", "剩餘時間");
    this.timerTrack.setAttribute("aria-valuemin", "0");
    this.timerTrack.setAttribute("aria-valuemax", "100");
    this.timerTrack.setAttribute("aria-valuenow", "100");
    this.timerFill = document.createElement("div");
    this.timerFill.className = "pk-timer-fill";
    this.timerFill.dataset.pkTimerFill = "";
    this.timerTrack.append(this.timerFill);

    this.sequenceEl = document.createElement("div");
    this.sequenceEl.className = "pk-sequence";
    this.sequenceEl.dataset.pkSequence = "";
    this.sequenceEl.setAttribute("aria-label", "箭嘴次序");

    sequencePanel.append(this.timerTrack, this.sequenceEl);

    // --- Centered horizontal 1×4 glossy VIRTUAL PAD (`← ↑ ↓ →`) --------------
    const vpad = document.createElement("div");
    vpad.className = "pk-vpad";
    vpad.dataset.pkVpad = "";
    vpad.setAttribute("role", "group");
    vpad.setAttribute("aria-label", "方向掣");

    for (const dir of PAD_ORDER) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pk-pad";
      button.dataset.pkPad = dir;
      button.setAttribute("aria-label", ARROW_LABELS[dir]);
      this.bindPad(button, dir);
      this.padButtons.set(dir, button);
      vpad.append(button);
    }

    controlsDeck.append(sequencePanel, vpad);
    cabinet.append(topbar, stageWrap, controlsDeck);

    this.root.append(
      cabinet,
      this.readyCard,
      this.pauseOverlay,
      this.gameoverCard,
    );
    this.root.append(this.sfx.music);
    options.container.append(this.root);

    this.syncBestScoreLabels();
    this.bindEvents();
    this.renderSnapshot(this.engine.snapshot());
  }

  /** Focus the primary Ready action once mounted. */
  start(): void {
    if (this.disposed) return;
    this.startButton.focus();
  }

  setNarration(active: boolean): void {
    this.sfx.setDucked(active);
  }

  /** Begin a fresh run immediately. */
  beginRun(): void {
    if (this.disposed) return;
    this.sfx.unlock();
    this.media.unlock();
    const wasUserPaused = this.userPaused;
    this.userPaused = false;
    if (wasUserPaused) {
      this.options.onPauseChange?.(false);
    }
    this.tapCombo = 0;
    this.media.setCombo(0);
    this.runCaptured = false;
    this.submitting = false;
    this.submitStatusEl.textContent = "";
    this.submitStatusEl.dataset.tone = "";
    this.submitStatusEl.hidden = true;
    this.retryButton.disabled = false;
    if (this.exitButton) this.exitButton.disabled = false;
    this.runSerial += 1;
    this.blockHeldDirections();
    const now = performance.now();
    const events = this.engine.start(now);
    this.sfx.music.currentTime = 0;
    this.sfx.setMusicActive(!this.hostPaused);
    this.handleEvents(events);
    if (this.hostPaused) {
      this.engine.pause(now);
      this.stopLoop();
      this.media.setPaused(true);
    } else {
      this.media.setPaused(false);
      this.ensureLoop();
    }
    this.renderSnapshot(this.engine.snapshot(now));
  }

  /** Host-level pause (rotate prompt, onboarding, Board tab, MiniGameHost). */
  pause(): void {
    if (this.disposed) return;
    this.hostPaused = true;
    const now = performance.now();
    this.syncPauseState(now);
    this.renderSnapshot(this.engine.snapshot(now));
  }

  /** Host-level resume (keeps `userPaused` intact if the Pause modal is open). */
  resume(): void {
    if (this.disposed) return;
    this.hostPaused = false;
    const now = performance.now();
    this.syncPauseState(now);
    this.renderSnapshot(this.engine.snapshot(now));
  }

  /**
   * Phase 33: capture an active run's live score when a room heat timer hits
   * `0:00` naturally so survivors never lose their progress. Marks the run
   * finalized so `finishRun` can never fire a duplicate submission.
   */
  captureInProgressRun(): PetKimchiRunSummary | null {
    if (this.disposed || this.runCaptured) return null;
    const now = performance.now();
    const snap = this.engine.snapshot(now);
    if (snap.phase !== "playing" && snap.phase !== "attack") return null;
    if (snap.score <= 0) return null;
    this.runCaptured = true;
    this.sfx.setMusicActive(false);
    this.runSerial += 1;
    this.stopLoop();
    this.engine.pause(now);
    this.media.setPaused(true);
    if (snap.score > this.bestScore) {
      this.bestScore = snap.score;
      writeBestScore(this.bestScore);
    }
    return {
      score: snap.score,
      roundsCleared: snap.roundsCleared,
      bestStreak: snap.bestStreak,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.stopLoop();
    for (const timer of this.padFlashTimers.values()) clearTimeout(timer);
    this.padFlashTimers.clear();
    this.media.dispose();
    this.sfx.dispose();
    this.root.remove();
  }

  private setUserPaused(next: boolean): void {
    if (this.disposed) return;
    const now = performance.now();
    const snap = this.engine.snapshot(now);
    if (next && snap.phase !== "playing" && snap.phase !== "attack") return;
    if (this.userPaused === next) return;

    this.userPaused = next;
    if (!next) this.blockHeldDirections();
    this.syncPauseState(now);
    this.options.onPauseChange?.(next);
    this.renderSnapshot(this.engine.snapshot(now));
    if (next) {
      this.resumeButton.focus();
    }
  }

  private syncPauseState(now: number): void {
    const shouldPause = this.userPaused || this.hostPaused;
    this.media.setPaused(shouldPause);
    const { phase } = this.engine.snapshot(now);
    this.sfx.setMusicActive(!shouldPause && !this.runCaptured && (phase === "playing" || phase === "attack"));
    if (shouldPause) {
      this.engine.pause(now);
      this.stopLoop();
    } else {
      this.engine.resume(now);
      const snap = this.engine.snapshot(now);
      if (snap.phase === "playing" || snap.phase === "attack") {
        this.ensureLoop();
      }
    }
  }

  private syncBestScoreLabels(lastRunScore?: number): void {
    this.readyBestEl.textContent =
      this.bestScore > 0 ? `個人最高紀錄 ${this.bestScore} 分` : "個人最高紀錄 —";
    if (lastRunScore !== undefined) {
      this.bestScoreEl.textContent = `本次 ${lastRunScore} 分 · 個人最高 ${this.bestScore} 分`;
    } else {
      this.bestScoreEl.textContent =
        this.bestScore > 0 ? `個人最高紀錄 ${this.bestScore} 分` : "個人最高紀錄 —";
    }
  }

  private bindEvents(): void {
    const { signal } = this.abort;
    this.startButton.addEventListener("click", () => this.beginRun(), { signal });
    this.retryButton.addEventListener("click", () => this.beginRun(), { signal });
    this.pauseButton.addEventListener("click", () => this.setUserPaused(!this.userPaused), {
      signal,
    });
    this.resumeButton.addEventListener("click", () => this.setUserPaused(false), { signal });
    this.restartButton.addEventListener("click", () => this.beginRun(), { signal });
    this.muteButton.addEventListener(
      "click",
      () => {
        const muted = this.sfx.toggleMute();
        this.media.setMuted(muted);
        this.syncMuteButton();
      },
      { signal },
    );

    this.sequenceEl.addEventListener(
      "animationend",
      () => this.sequenceEl.classList.remove("is-refreshing"),
      { signal },
    );

    window.addEventListener("keydown", (event) => this.onKeyDown(event), { signal });
    window.addEventListener("keyup", (event) => this.onKeyUp(event), { signal });
    window.addEventListener(
      "blur",
      () => {
        this.heldCodes.clear();
        this.blockedCodes.clear();
      },
      { signal },
    );
  }

  private bindPad(button: HTMLButtonElement, direction: Direction): void {
    const { signal } = this.abort;
    button.addEventListener(
      "pointerdown",
      (event) => {
        if (event.button !== 0 && event.pointerType === "mouse") return;
        event.preventDefault();
        this.submitDirection(direction);
      },
      { signal },
    );
    // Support keyboard Space/Enter activation when a pad button is focused,
    // without double-firing on pointer clicks (where detail > 0).
    button.addEventListener(
      "click",
      (event) => {
        if (event.detail !== 0) return;
        this.submitDirection(direction);
      },
      { signal },
    );
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (this.disposed) return;
    const code = event.code;
    this.heldCodes.add(code);
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (document.querySelector("dialog[open]") !== null) return;
    if (isEditableTarget(event.target)) return;
    // If embedded in a hidden tab panel (e.g. Mobile Leaderboard tab), ignore keys.
    if (this.root.closest("[hidden]") !== null) return;

    const snap = this.engine.snapshot(performance.now());

    if (code === "Escape") {
      if (this.hostPaused) return;
      if (snap.phase === "playing" || snap.phase === "attack") {
        event.preventDefault();
        this.setUserPaused(!this.userPaused);
      }
      return;
    }

    if (snap.paused || this.userPaused || this.hostPaused) return;

    if (snap.phase === "ready" && (code === "Space" || code === "Enter")) {
      if (event.target instanceof HTMLButtonElement) return;
      event.preventDefault();
      this.beginRun();
      return;
    }

    const direction = KEY_TO_DIRECTION[code];
    if (!direction) return;
    if (this.blockedCodes.has(code)) return;

    if (snap.phase === "playing" || snap.phase === "attack") {
      event.preventDefault();
      this.submitDirection(direction);
    }
  }

  private onKeyUp(event: KeyboardEvent): void {
    this.heldCodes.delete(event.code);
    this.blockedCodes.delete(event.code);
  }

  private blockHeldDirections(): void {
    this.blockedCodes.clear();
    for (const code of this.heldCodes) {
      if (code in KEY_TO_DIRECTION) this.blockedCodes.add(code);
    }
  }

  private submitDirection(direction: Direction): void {
    if (this.disposed) return;
    const now = performance.now();
    const before = this.engine.snapshot(now);
    if (before.paused || this.userPaused || this.hostPaused || before.phase !== "playing") return;

    this.sfx.unlock();
    this.media.unlock();
    this.flashPad(direction);
    const events = this.engine.input(direction, now);
    this.handleEvents(events);
    this.renderSnapshot(this.engine.snapshot(now));
  }

  private flashPad(direction: Direction): void {
    const button = this.padButtons.get(direction);
    if (!button) return;
    button.classList.add("is-pressed");
    const previous = this.padFlashTimers.get(direction);
    if (previous !== undefined) clearTimeout(previous);
    this.padFlashTimers.set(
      direction,
      setTimeout(() => {
        button.classList.remove("is-pressed");
        this.padFlashTimers.delete(direction);
      }, 130),
    );
  }

  private ensureLoop(): void {
    if (this.rafId !== null || this.disposed) return;
    const frame = (): void => {
      this.rafId = null;
      if (this.disposed) return;
      const now = performance.now();
      const events = this.engine.tick(now);
      if (events.length > 0) this.handleEvents(events);
      const snap = this.engine.snapshot(now);
      if (this.options.onSnapshot && now - this.lastSnapshotAt >= 1_000) {
        this.lastSnapshotAt = now;
        this.options.onSnapshot(snap);
      }
      this.renderSnapshot(snap);
      if (!snap.paused && (snap.phase === "playing" || snap.phase === "attack")) {
        this.rafId = requestAnimationFrame(frame);
      }
    };
    this.rafId = requestAnimationFrame(frame);
  }

  private stopLoop(): void {
    if (this.rafId === null) return;
    cancelAnimationFrame(this.rafId);
    this.rafId = null;
  }

  private handleEvents(events: readonly PetKimchiEvent[]): void {
    for (const event of events) {
      this.options.onEngineEvent?.(event);
      switch (event.type) {
        case "started":
          this.sequenceVersion += 1;
          break;
        case "input-reset":
          this.tapCombo = 0;
          this.media.setCombo(0);
          break;
        case "step":
          this.sequenceEl.classList.remove("is-refreshing");
          this.tapCombo += 1;
          this.media.setCombo(this.tapCombo);
          if (event.cursor < event.length) {
            this.sfx.play("tap", event.cursor - 1);
          }
          break;
        case "round-cleared":
          this.sequenceVersion += 1;
          this.blockHeldDirections();
          if (event.streak >= 4 || event.streak % 2 === 0) {
            this.sfx.play("streak");
            this.media.flashCallout(
              `+${event.points} ${formatMultiplier(event.multiplier)}!`,
              "streak",
              event.speedBonus,
            );
          } else {
            this.sfx.play("clear");
            this.media.flashCallout(
              event.speedBonus >= 70 ? `+${event.points}!` : `+${event.points}`,
              "score",
              event.speedBonus,
            );
          }
          break;
        case "attack":
          this.tapCombo = 0;
          this.media.setCombo(0);
          this.sfx.play("attack");
          this.media.flashCallout("-1 ♥", "attack");
          break;
        case "round-dealt":
          this.sequenceVersion += 1;
          this.blockHeldDirections();
          break;
        case "gameover":
          this.tapCombo = 0;
          this.media.setCombo(0);
          this.userPaused = false;
          this.sfx.setMusicActive(false);
          this.sfx.play("gameover");
          this.stopLoop();
          void this.finishRun({
            score: event.score,
            roundsCleared: event.roundsCleared,
            bestStreak: event.bestStreak,
          });
          break;
      }
    }
  }

  private async finishRun(summary: PetKimchiRunSummary): Promise<void> {
    if (this.runCaptured) return;
    this.runCaptured = true;
    const serial = this.runSerial;
    this.finalScoreEl.textContent = String(summary.score);
    this.finalRoundsEl.textContent = String(summary.roundsCleared);
    this.finalStreakEl.textContent = String(summary.bestStreak);

    if (summary.score > this.bestScore) {
      this.bestScore = summary.score;
      writeBestScore(this.bestScore);
    }
    this.syncBestScoreLabels(summary.score);

    if (!this.options.onRunComplete) return;

    this.submitting = true;
    this.retryButton.disabled = true;
    if (this.exitButton) this.exitButton.disabled = true;
    this.submitStatusEl.hidden = false;
    this.submitStatusEl.dataset.tone = "pending";
    this.submitStatusEl.textContent = "正在傳送分數…";

    try {
      const feedback = await this.options.onRunComplete(summary);
      if (this.disposed || this.runSerial !== serial) return;
      if (feedback) {
        this.submitStatusEl.textContent = feedback.text;
        this.submitStatusEl.dataset.tone = feedback.tone ?? "ok";
      } else {
        this.submitStatusEl.textContent = `已送出成績 · ${summary.score} 分`;
        this.submitStatusEl.dataset.tone = "ok";
      }
    } catch {
      if (this.disposed || this.runSerial !== serial) return;
      this.submitStatusEl.textContent = "派對排行榜暫時未能接收成績。";
      this.submitStatusEl.dataset.tone = "error";
    } finally {
      if (!this.disposed && this.runSerial === serial) {
        this.submitting = false;
        this.retryButton.disabled = false;
        if (this.exitButton) {
          this.exitButton.disabled = false;
          this.exitButton.focus();
        } else {
          this.retryButton.focus();
        }
      }
    }
  }

  private renderSnapshot(snapshot: PetKimchiSnapshot): void {
    const mediaState = mediaStateFor(snapshot);
    this.root.dataset.pkPhase = snapshot.phase;
    this.root.dataset.pkPaused = this.userPaused ? "true" : "false";
    this.media.setState(mediaState);

    // Hearts
    this.heartsEl.dataset.hearts = String(snapshot.hearts);
    this.heartsEl.setAttribute("aria-label", `剩餘 ${snapshot.hearts} / ${snapshot.maxHearts} 粒心心`);
    for (let i = 0; i < this.heartIcons.length; i += 1) {
      this.heartIcons[i]!.dataset.alive = i < snapshot.hearts ? "true" : "false";
    }

    // Score, streak, rounds & status line
    this.scoreEl.textContent = String(snapshot.score);
    this.streakEl.textContent =
      snapshot.streak >= 2
        ? `${snapshot.streak} 連擊 ${formatMultiplier(snapshot.multiplier)}`
        : `${snapshot.streak} 連擊`;
    this.streakEl.dataset.streak = String(snapshot.streak);
    this.streakEl.dataset.tier = String(streakTierFor(snapshot.streak));
    this.streakEl.dataset.hot = snapshot.streak >= 4 ? "true" : "false";
    this.roundsEl.textContent = `第 ${snapshot.roundsCleared + 1} 關`;
    this.statusEl.textContent = getMoodText(mediaState);

    // Pause button state
    const canPause = snapshot.phase === "playing" || snapshot.phase === "attack";
    this.pauseButton.disabled = !canPause;
    this.pauseButton.setAttribute("aria-pressed", this.userPaused ? "true" : "false");

    // Timer bar
    const ratio =
      snapshot.phase === "playing" && snapshot.roundDurationMs > 0
        ? Math.max(0, Math.min(1, snapshot.remainingMs / snapshot.roundDurationMs))
        : snapshot.phase === "attack" && this.engine.config.attackDurationMs > 0
          ? Math.max(0, Math.min(1, snapshot.attackRemainingMs / this.engine.config.attackDurationMs))
          : 1;
    const pct = Math.round(ratio * 100);
    this.timerFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
    this.timerFill.dataset.urgency =
      snapshot.phase === "attack" ? "attack" : ratio < 0.3 ? "low" : "normal";
    this.timerTrack.setAttribute("aria-valuenow", String(pct));

    // Arrow sequence strip
    this.renderSequence(snapshot);

    // Pad disabled state
    const padsDisabled =
      snapshot.phase !== "playing" || snapshot.paused || this.userPaused || this.hostPaused || this.submitting;
    const nextDirection = padsDisabled ? undefined : snapshot.sequence[snapshot.cursor];
    for (const [direction, button] of this.padButtons) {
      button.disabled = padsDisabled;
      button.classList.toggle("is-next", direction === nextDirection);
    }

    // Overlays
    this.readyCard.hidden = snapshot.phase !== "ready";
    this.pauseOverlay.hidden = !this.userPaused;
    this.gameoverCard.hidden = snapshot.phase !== "gameover";
  }

  private renderSequence(snapshot: PetKimchiSnapshot): void {
    const seq = snapshot.sequence;
    if (seq.length === 0) {
      this.sequenceEl.classList.remove("is-refreshing");
      this.sequenceEl.replaceChildren();
      this.renderedSequenceVersion = this.sequenceVersion;
      return;
    }

    const existing = this.sequenceEl.children;
    const newDeal = this.renderedSequenceVersion !== this.sequenceVersion;
    const needsRebuild = newDeal || existing.length !== seq.length;

    if (needsRebuild) {
      const nodes: HTMLSpanElement[] = [];
      for (let i = 0; i < seq.length; i += 1) {
        const dir = seq[i]!;
        const chip = document.createElement("span");
        chip.className = "pk-arrow";
        chip.dataset.direction = dir;
        chip.setAttribute("aria-label", ARROW_LABELS[dir]);
        chip.innerHTML = PAW_ICON_SVG;
        nodes.push(chip);
      }
      this.sequenceEl.replaceChildren(...nodes);
      this.renderedSequenceVersion = this.sequenceVersion;
      if (newDeal) {
        // Slide in each new phrase without hiding the first cue.
        this.sequenceEl.classList.remove("is-refreshing");
        void this.sequenceEl.offsetWidth;
        this.sequenceEl.classList.add("is-refreshing");
      }
    }

    for (let i = 0; i < seq.length; i += 1) {
      const dir = seq[i]!;
      const chip = this.sequenceEl.children[i] as HTMLSpanElement;
      if (chip.dataset.direction !== dir) {
        chip.dataset.direction = dir;
        chip.setAttribute("aria-label", ARROW_LABELS[dir]);
      }
      if (i < snapshot.cursor) {
        chip.dataset.state = "done";
      } else if (i === snapshot.cursor && snapshot.phase === "playing") {
        chip.dataset.state = "current";
      } else {
        chip.dataset.state = "pending";
      }
    }
  }

  private syncMuteButton(): void {
    const muted = this.sfx.muted;
    this.muteButton.setAttribute("aria-pressed", muted ? "true" : "false");
    const label = muted ? "開啟音樂及音效" : "靜音";
    this.muteButton.setAttribute("aria-label", label);
    this.muteButton.title = label;
  }
}
