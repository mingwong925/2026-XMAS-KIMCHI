import { COIN_GOAL, DRIFT_TIER_THRESHOLDS, FISH_POINTS, formatRaceTime, type DriftTier } from "./physics";

const RACE_RULES = `沿賽道跑一圈，穿過起點門就完賽！越快分越高，每條魚另加 ${FISH_POINTS} 分，唔使收齊。`;

export type CanDashPhase =
  | "loading"
  | "ready"
  | "countdown"
  | "racing"
  | "paused"
  | "finished"
  | "error";

export interface CanDashViewCallbacks {
  readonly onPrimaryAction: () => void;
  readonly onRestart: () => void;
  readonly onExit: () => void;
  readonly onPauseToggle: () => void;
  readonly onMusicToggle: () => void;
  readonly onEscape: () => void;
  readonly onInputBlur: () => void;
  readonly onRescueRequest: () => void;
  /** Host-owned exit copy; the office default stays **返回辦公室**. */
  readonly exitLabel?: string;
}

export interface FinishSummary {
  readonly fish: number;
  readonly totalSeconds: number;
  readonly bestSeconds: number;
  readonly score: number;
}

type TouchCluster = "pedals" | "steer";

const PREVENT_DEFAULT_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/**
 * Builds and manages Can Dash's scoped `.cd-root` arcade HUD, dialogs, toast
 * callouts, thin 3-tier drift meter, tappable wrong-way rescue banner,
 * thumb-slide touch pedals/steering, and guarded keyboard input.
 */
export class CanDashView {
  readonly root: HTMLDivElement;
  readonly keys = new Set<string>();

  private readonly musicButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  private readonly timeValue: HTMLElement;
  private readonly coinValue: HTMLElement;
  private readonly coinTotal: HTMLElement;
  private readonly statusLine: HTMLElement;
  private readonly loadingEl: HTMLDivElement;
  private readonly loadingText: HTMLElement;
  private readonly overlayEl: HTMLElement;
  private readonly dialogTitle: HTMLHeadingElement;
  private readonly dialogCopy: HTMLParagraphElement;
  private readonly startButton: HTMLButtonElement;
  private readonly restartButton: HTMLButtonElement;
  private readonly exitButton: HTMLButtonElement;
  private readonly submitStatus: HTMLSpanElement;
  private readonly bestTime: HTMLSpanElement;
  private readonly toastEl: HTMLDivElement;
  private readonly driftMeterEl: HTMLDivElement;
  private readonly driftMeterFill: HTMLDivElement;
  private readonly wrongWayButton: HTMLButtonElement;

  private readonly touchButtons = new Map<string, HTMLButtonElement>();
  private readonly activePointers = new Map<number, { cluster: TouchCluster; key: string }>();
  private readonly touchKeys = new Set<string>();
  private readonly abort = new AbortController();
  private toastTimer = 0;
  private disposed = false;

  constructor(container: HTMLElement, private readonly callbacks: CanDashViewCallbacks) {
    this.root = document.createElement("div");
    this.root.className = "cd-root";
    this.root.setAttribute("data-cd-root", "");
    this.root.setAttribute("data-cd-phase", "loading");
    this.root.setAttribute("lang", "zh-Hant");

    // Top-right icon bar (music + pause).
    const topbar = document.createElement("header");
    topbar.className = "cd-topbar";

    this.musicButton = document.createElement("button");
    this.musicButton.type = "button";
    this.musicButton.className = "cd-icon-button cd-music-btn";
    this.musicButton.setAttribute("data-cd-music", "");
    this.musicButton.setAttribute("aria-label", "背景音樂");
    this.musicButton.setAttribute("aria-pressed", "true");
    this.musicButton.title = "背景音樂";

    this.pauseButton = document.createElement("button");
    this.pauseButton.type = "button";
    this.pauseButton.className = "cd-icon-button cd-pause-btn";
    this.pauseButton.setAttribute("data-cd-pause", "");
    this.pauseButton.setAttribute("aria-label", "暫停遊戲");
    this.pauseButton.title = "暫停 / 繼續";

    topbar.append(this.musicButton, this.pauseButton);

    // Top-left HUD (時間, 零食, statusLine).
    const hud = document.createElement("section");
    hud.className = "cd-hud";
    hud.setAttribute("aria-live", "polite");

    const timerStat = document.createElement("div");
    timerStat.className = "cd-stat cd-timer-stat";
    const timerLabel = document.createElement("span");
    timerLabel.className = "cd-label";
    timerLabel.textContent = "時間";
    this.timeValue = document.createElement("strong");
    this.timeValue.setAttribute("data-cd-time", "");
    this.timeValue.textContent = formatRaceTime(0);
    timerStat.append(timerLabel, this.timeValue);

    const coinStat = document.createElement("div");
    coinStat.className = "cd-stat cd-coin-stat";
    const coinLabel = document.createElement("span");
    coinLabel.className = "cd-label";
    coinLabel.textContent = "魚仔";
    const coinStrong = document.createElement("strong");
    this.coinValue = document.createElement("span");
    this.coinValue.setAttribute("data-cd-coins", "");
    this.coinValue.textContent = "0";
    const coinSmall = document.createElement("small");
    coinSmall.append(" / ");
    this.coinTotal = document.createElement("span");
    this.coinTotal.setAttribute("data-cd-coin-total", "");
    this.coinTotal.textContent = String(COIN_GOAL);
    coinSmall.append(this.coinTotal);
    coinStrong.append(this.coinValue, coinSmall);
    coinStat.append(coinLabel, coinStrong);

    this.statusLine = document.createElement("div");
    this.statusLine.className = "cd-status-line";
    this.statusLine.setAttribute("data-cd-status", "");
    this.statusLine.textContent = "載入辦公室賽道中…";

    hud.append(timerStat, coinStat, this.statusLine);

    // Loading spinner behind/beside start overlay.
    this.loadingEl = document.createElement("div");
    this.loadingEl.className = "cd-loading";
    this.loadingEl.setAttribute("data-cd-loading", "");
    const spinner = document.createElement("div");
    spinner.className = "cd-loader";
    spinner.setAttribute("aria-hidden", "true");
    this.loadingText = document.createElement("strong");
    this.loadingText.setAttribute("data-cd-loading-text", "");
    this.loadingText.textContent = "載入賽道 0%";
    const loadingSub = document.createElement("span");
    loadingSub.textContent = "首次載入需下載場景模型";
    this.loadingEl.append(spinner, this.loadingText, loadingSub);

    // Center modal overlay (Start / Pause / Result / Error).
    this.overlayEl = document.createElement("section");
    this.overlayEl.className = "cd-overlay";
    this.overlayEl.setAttribute("data-cd-overlay", "");

    const dialog = document.createElement("div");
    dialog.className = "cd-dialog";

    this.dialogTitle = document.createElement("h1");
    this.dialogTitle.setAttribute("data-cd-title", "");

    this.dialogCopy = document.createElement("p");
    this.dialogCopy.className = "cd-dialog-copy";
    this.dialogCopy.setAttribute("data-cd-copy", "");

    const controls = document.createElement("div");
    controls.className = "cd-controls";
    const legendItems: Array<{ keys: readonly string[]; label: string }> = [
      { keys: ["W", "↑"], label: "加速" },
      { keys: ["S", "↓"], label: "煞車 / 倒車" },
      { keys: ["A", "D"], label: "轉向" },
      { keys: ["SPACE"], label: "飄移" },
    ];
    for (const item of legendItems) {
      const span = document.createElement("span");
      for (const labelKey of item.keys) {
        const kbd = document.createElement("kbd");
        kbd.textContent = labelKey;
        span.append(kbd);
      }
      span.append(` ${item.label}`);
      controls.append(span);
    }

    const touchTip = document.createElement("p");
    touchTip.className = "cd-touch-tip";
    touchTip.textContent = "左手 ◀ ▶ 轉向；右手按 ▲ 加速、▼ 煞車或倒車，向上滑去「DRIFT」即可一邊加速一邊漂移！";

    this.startButton = document.createElement("button");
    this.startButton.type = "button";
    this.startButton.className = "cd-primary-button";
    this.startButton.setAttribute("data-cd-start", "");
    this.startButton.disabled = true;
    this.startButton.textContent = "載入中…";

    const secondaryActions = document.createElement("div");
    secondaryActions.className = "cd-secondary-actions";

    this.restartButton = document.createElement("button");
    this.restartButton.type = "button";
    this.restartButton.className = "cd-secondary-button";
    this.restartButton.setAttribute("data-cd-restart", "");
    this.restartButton.textContent = "重新開始";
    this.restartButton.hidden = true;

    this.exitButton = document.createElement("button");
    this.exitButton.type = "button";
    this.exitButton.className = "cd-secondary-button";
    this.exitButton.setAttribute("data-cd-exit", "");
    this.exitButton.textContent = this.callbacks.exitLabel ?? "返回辦公室";

    secondaryActions.append(this.restartButton, this.exitButton);

    this.submitStatus = document.createElement("span");
    this.submitStatus.className = "cd-submit-status";
    this.submitStatus.setAttribute("data-cd-submit-status", "");
    this.submitStatus.setAttribute("role", "status");
    this.submitStatus.setAttribute("aria-live", "polite");
    this.submitStatus.hidden = true;

    this.bestTime = document.createElement("span");
    this.bestTime.className = "cd-small-note";
    this.bestTime.setAttribute("data-cd-best-time", "");
    this.bestTime.textContent = "最佳總時間 —";

    dialog.append(
      this.dialogTitle,
      this.dialogCopy,
      controls,
      touchTip,
      this.startButton,
      secondaryActions,
      this.submitStatus,
      this.bestTime,
    );
    this.overlayEl.append(dialog);

    // Floating center toast.
    this.toastEl = document.createElement("div");
    this.toastEl.className = "cd-toast";
    this.toastEl.setAttribute("data-cd-toast", "");
    this.toastEl.setAttribute("aria-live", "polite");

    // Minimal thin 6px drift-tier charge bar (visible only while drifting).
    this.driftMeterEl = document.createElement("div");
    this.driftMeterEl.className = "cd-drift-meter";
    this.driftMeterEl.setAttribute("data-cd-drift-meter", "");
    this.driftMeterEl.setAttribute("data-cd-drift-tier", "0");
    this.driftMeterEl.setAttribute("aria-hidden", "true");
    this.driftMeterEl.hidden = true;
    this.driftMeterFill = document.createElement("div");
    this.driftMeterFill.className = "cd-drift-meter-fill";
    this.driftMeterEl.append(this.driftMeterFill);

    // Tappable non-modal wrong-way / rescue banner (visible only when needed).
    this.wrongWayButton = document.createElement("button");
    this.wrongWayButton.type = "button";
    this.wrongWayButton.className = "cd-wrong-way";
    this.wrongWayButton.setAttribute("data-cd-wrong-way", "");
    this.wrongWayButton.textContent = "方向錯誤！點擊返回賽道";
    this.wrongWayButton.hidden = true;

    // Exact 5 touch controls (standard mobile racing: bottom-left steering + bottom-right pedals).
    const touchControls = document.createElement("div");
    touchControls.className = "cd-touch-controls";
    touchControls.setAttribute("role", "group");
    touchControls.setAttribute("aria-label", "駕駛控制");

    const steer = document.createElement("div");
    steer.className = "cd-touch-steer";
    const pedals = document.createElement("div");
    pedals.className = "cd-touch-pedals";

    const makeTouchButton = (key: string, label: string): HTMLButtonElement => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-cd-key", key);
      btn.setAttribute("aria-label", label);
      this.touchButtons.set(key, btn);
      return btn;
    };

    steer.append(
      makeTouchButton("ArrowLeft", "左轉"),
      makeTouchButton("ArrowRight", "右轉"),
    );
    pedals.append(
      makeTouchButton("DriftPedal", "漂移加速"),
      makeTouchButton("ArrowDown", "煞車 / 倒車"),
      makeTouchButton("ArrowUp", "加速"),
    );
    touchControls.append(steer, pedals);

    this.root.append(
      topbar,
      hud,
      this.loadingEl,
      this.overlayEl,
      this.toastEl,
      this.wrongWayButton,
      this.driftMeterEl,
      touchControls,
    );
    container.append(this.root);

    this.bindEvents();
  }

  private bindEvents(): void {
    const { signal } = this.abort;

    this.startButton.addEventListener("click", () => this.callbacks.onPrimaryAction(), { signal });
    this.restartButton.addEventListener("click", () => this.callbacks.onRestart(), { signal });
    this.exitButton.addEventListener("click", () => this.callbacks.onExit(), { signal });
    this.pauseButton.addEventListener("click", () => this.callbacks.onPauseToggle(), { signal });
    this.musicButton.addEventListener("click", () => this.callbacks.onMusicToggle(), { signal });
    this.wrongWayButton.addEventListener("click", () => this.callbacks.onRescueRequest(), { signal });

    window.addEventListener(
      "keydown",
      (event) => {
        if (this.disposed) return;
        // Ignore all keyboard gestures while a Hub modal (e.g., #stage-nickname-dialog)
        // or editable input owns focus.
        if (document.querySelector("dialog[open]") !== null || isEditableTarget(event.target)) {
          return;
        }
        const code = event.code;
        if (PREVENT_DEFAULT_KEYS.has(code)) event.preventDefault();
        this.keys.add(code);
        if (code === "Escape" && !event.repeat) {
          event.preventDefault();
          this.callbacks.onEscape();
        } else if (code === "KeyR" && !event.repeat) {
          this.callbacks.onRescueRequest();
        }
      },
      { signal },
    );

    window.addEventListener(
      "keyup",
      (event) => {
        if (this.disposed) return;
        this.keys.delete(event.code);
      },
      { signal },
    );

    window.addEventListener(
      "blur",
      () => {
        if (this.disposed) return;
        this.clearKeys();
        this.callbacks.onInputBlur();
      },
      { signal },
    );

    const resolveCluster = (button: HTMLButtonElement): TouchCluster =>
      button.closest(".cd-touch-steer") ? "steer" : "pedals";

    const handlePointerMove = (event: PointerEvent): void => {
      if (this.disposed) return;
      const tracked = this.activePointers.get(event.pointerId);
      if (!tracked) return;
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const targetBtn = hit instanceof Element ? hit.closest<HTMLButtonElement>("[data-cd-key]") : null;
      if (!targetBtn) return;
      const nextKey = targetBtn.getAttribute("data-cd-key");
      if (!nextKey || resolveCluster(targetBtn) !== tracked.cluster || nextKey === tracked.key) {
        return;
      }
      tracked.key = nextKey;
      this.syncTouchKeys();
    };

    const handlePointerEnd = (event: PointerEvent): void => {
      if (this.disposed) return;
      if (this.activePointers.delete(event.pointerId)) {
        this.syncTouchKeys();
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { signal });
    window.addEventListener("pointerup", handlePointerEnd, { signal });
    window.addEventListener("pointercancel", handlePointerEnd, { signal });

    this.root.querySelectorAll<HTMLButtonElement>("[data-cd-key]").forEach((button) => {
      const key = button.getAttribute("data-cd-key");
      if (!key) return;
      const cluster = resolveCluster(button);
      button.addEventListener(
        "pointerdown",
        (event) => {
          event.preventDefault();
          this.activePointers.set(event.pointerId, { cluster, key });
          this.syncTouchKeys();
        },
        { signal },
      );
      button.addEventListener(
        "pointerup",
        (event) => {
          event.preventDefault();
          if (this.activePointers.delete(event.pointerId)) {
            this.syncTouchKeys();
          }
        },
        { signal },
      );
      button.addEventListener(
        "pointercancel",
        (event) => {
          event.preventDefault();
          if (this.activePointers.delete(event.pointerId)) {
            this.syncTouchKeys();
          }
        },
        { signal },
      );
    });
  }

  private syncTouchKeys(): void {
    const next = new Set<string>();
    for (const tracked of this.activePointers.values()) {
      next.add(tracked.key);
    }
    for (const prevKey of this.touchKeys) {
      if (!next.has(prevKey)) {
        this.keys.delete(prevKey);
        this.touchButtons.get(prevKey)?.classList.remove("is-pressed");
      }
    }
    for (const activeKey of next) {
      this.keys.add(activeKey);
      this.touchButtons.get(activeKey)?.classList.add("is-pressed");
    }
    this.touchKeys.clear();
    for (const activeKey of next) {
      this.touchKeys.add(activeKey);
    }
  }

  clearKeys(): void {
    this.activePointers.clear();
    this.touchKeys.clear();
    this.keys.clear();
    this.root.querySelectorAll<HTMLButtonElement>("[data-cd-key].is-pressed").forEach((btn) => {
      btn.classList.remove("is-pressed");
    });
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicButton.setAttribute("aria-pressed", String(enabled));
  }

  /**
   * Start the race from the Ready screen for a room-synchronized GO. A no-op in
   * any other phase (loading, already racing, paused, finished, error).
   */
  beginRun(): void {
    if (this.disposed) return;
    if (this.root.getAttribute("data-cd-phase") !== "ready") return;
    this.callbacks.onPrimaryAction();
  }

  setLoadingProgress(percent: number): void {
    this.loadingText.textContent = `載入賽道 ${percent}%`;
  }

  setTime(seconds: number): void {
    this.timeValue.textContent = formatRaceTime(seconds);
  }

  setCoins(collected: number, total: number = COIN_GOAL): void {
    this.coinValue.textContent = String(collected);
    this.coinTotal.textContent = String(total);
  }

  setStatus(text: string): void {
    this.statusLine.textContent = text;
  }

  setDriftMeter(visible: boolean, tier: DriftTier, charge: number): void {
    this.driftMeterEl.hidden = !visible;
    this.driftMeterEl.setAttribute("data-cd-drift-tier", String(tier));
    if (visible) {
      const percent = Math.min(100, Math.max(8, Math.round((charge / DRIFT_TIER_THRESHOLDS[2]) * 100)));
      this.driftMeterFill.style.width = `${percent}%`;
    } else {
      this.driftMeterFill.style.width = "0%";
    }
  }

  setWrongWay(visible: boolean): void {
    this.wrongWayButton.hidden = !visible;
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add("visible");
    this.toastTimer = 1.1;
  }

  tickToast(delta: number): void {
    if (this.toastTimer <= 0) return;
    this.toastTimer -= delta;
    if (this.toastTimer <= 0) {
      this.toastTimer = 0;
      this.toastEl.classList.remove("visible");
    }
  }

  showLoading(bestRaceTime: number): void {
    this.setPhase("loading");
    this.setDriftMeter(false, 0, 0);
    this.setWrongWay(false);
    this.setStartHeadline();
    this.dialogCopy.textContent = RACE_RULES;
    this.loadingEl.classList.remove("hidden");
    this.loadingText.textContent = "載入賽道 0%";
    this.overlayEl.classList.remove("hidden");
    this.startButton.disabled = true;
    this.startButton.textContent = "載入中…";
    this.restartButton.hidden = true;
    this.exitButton.hidden = false;
    this.exitButton.disabled = false;
    this.submitStatus.hidden = true;
    this.submitStatus.textContent = "";
    this.bestTime.textContent = bestRaceTime > 0 ? `個人最佳總時間 ${formatRaceTime(bestRaceTime)}` : "最佳總時間 —";
    this.statusLine.textContent = "載入辦公室賽道中…";
  }

  showReady(bestRaceTime: number): void {
    this.setPhase("ready");
    this.setDriftMeter(false, 0, 0);
    this.setWrongWay(false);
    this.setStartHeadline();
    this.dialogCopy.textContent = RACE_RULES;
    this.loadingEl.classList.add("hidden");
    this.overlayEl.classList.remove("hidden");
    this.startButton.disabled = false;
    this.startButton.textContent = "出發跑一圈";
    this.restartButton.hidden = true;
    this.exitButton.hidden = false;
    this.exitButton.disabled = false;
    this.submitStatus.hidden = true;
    this.submitStatus.textContent = "";
    this.bestTime.textContent = bestRaceTime > 0 ? `個人最佳總時間 ${formatRaceTime(bestRaceTime)}` : "最佳總時間 —";
    this.statusLine.textContent = "單圈賽 · 準備起跑！";
  }

  showCountdown(): void {
    this.setPhase("countdown");
    this.setDriftMeter(false, 0, 0);
    this.setWrongWay(false);
    this.loadingEl.classList.add("hidden");
    this.overlayEl.classList.add("hidden");
    this.statusLine.textContent = "準備起跑";
  }

  showRacing(): void {
    this.setPhase("racing");
    this.loadingEl.classList.add("hidden");
    this.overlayEl.classList.add("hidden");
  }

  showPaused(): void {
    this.setPhase("paused");
    this.setDriftMeter(false, 0, 0);
    this.setWrongWay(false);
    this.dialogTitle.textContent = "休息一下";
    this.dialogCopy.textContent = "比賽已暫停。準備好就繼續跑埋呢一圈！";
    this.startButton.disabled = false;
    this.startButton.textContent = "繼續比賽";
    this.restartButton.hidden = false;
    this.restartButton.disabled = false;
    this.exitButton.hidden = false;
    this.exitButton.disabled = false;
    this.submitStatus.hidden = true;
    this.overlayEl.classList.remove("hidden");
  }

  showFinished(summary: FinishSummary, coasting: boolean): void {
    this.setPhase("finished");
    this.setDriftMeter(false, 0, 0);
    this.setWrongWay(false);
    this.dialogTitle.textContent = `完賽！${summary.score} 分`;
    const bonus = summary.fish * FISH_POINTS;
    this.dialogCopy.textContent = `時間 ${summary.score - bonus} 分 ＋ ${summary.fish} 條魚 ${bonus} 分`;
    this.bestTime.textContent = `本次總時間 ${formatRaceTime(summary.totalSeconds)} · 最佳總時間 ${formatRaceTime(summary.bestSeconds)}`;
    this.startButton.textContent = "再玩一次";
    this.startButton.disabled = true;
    this.restartButton.hidden = true;
    this.exitButton.hidden = false;
    this.exitButton.disabled = true;
    this.submitStatus.hidden = false;
    this.submitStatus.textContent = "正在傳送分數…";
    this.submitStatus.dataset.tone = "pending";
    this.overlayEl.classList.toggle("hidden", coasting);
    this.toastTimer = 0;
    this.toastEl.textContent = `${summary.score} 分`;
    this.toastEl.classList.toggle("visible", coasting);
    this.statusLine.textContent = "完成一圈！";
  }

  revealResults(): void {
    this.toastEl.classList.remove("visible");
    this.overlayEl.classList.remove("hidden");
  }

  setSubmissionResult(text: string, tone: "ok" | "error"): void {
    this.submitStatus.hidden = false;
    this.submitStatus.textContent = text;
    this.submitStatus.dataset.tone = tone;
    this.startButton.disabled = false;
    this.exitButton.disabled = false;
  }

  showLoadError(title: string, message: string): void {
    this.setPhase("error");
    this.setDriftMeter(false, 0, 0);
    this.setWrongWay(false);
    this.loadingEl.classList.add("hidden");
    this.dialogTitle.textContent = title;
    this.dialogCopy.textContent = message;
    this.startButton.textContent = "重試載入";
    this.startButton.disabled = false;
    this.restartButton.hidden = true;
    this.exitButton.hidden = false;
    this.exitButton.disabled = false;
    this.submitStatus.hidden = true;
    this.overlayEl.classList.remove("hidden");
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.abort.abort();
    this.activePointers.clear();
    this.touchKeys.clear();
    this.keys.clear();
    this.root.remove();
  }

  private setPhase(phase: CanDashPhase): void {
    this.root.setAttribute("data-cd-phase", phase);
  }

  private setStartHeadline(): void {
    this.dialogTitle.replaceChildren();
    this.dialogTitle.append("KIMCHI 肚餓喇！", document.createElement("br"));
    const em = document.createElement("em");
    em.textContent = "一圈定勝負！";
    this.dialogTitle.append(em);
  }
}
