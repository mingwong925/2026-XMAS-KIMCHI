import "./games/pet-kimchi/styles.css";
import "./games/racing/styles.css";
import "./sandbox.css";
import { Engine } from "./engine/Engine";
import { resolveQuality, type QualityTier } from "./engine/quality";
import type { MiniGameEvent } from "./games/events";
import { createMiniGameRegistry } from "./games/registry";
import type {
  MiniGameContext,
  MiniGameId,
  MiniGameInstance,
  MiniGameRunResult,
  MiniGameSubmitFeedback,
  ScoreMeta,
} from "./games/types";

type TouchPreviewMode = "auto" | "on" | "off";
type QualityPref = "auto" | QualityTier;

interface RecordedRun {
  readonly gameId: MiniGameId;
  readonly score: number;
  readonly meta?: ScoreMeta;
  readonly atIso: string;
}

interface SandboxDiagnostics {
  active(): MiniGameId | null;
  lastResult(): MiniGameRunResult | null;
  submissions(): number;
  games(): readonly MiniGameId[];
  launch(id: MiniGameId): boolean;
  exit(): void;
  pause(): void;
  resume(): void;
  events(): readonly MiniGameEvent[];
}

type DiagnosticsHost = { __sandboxMinigames?: SandboxDiagnostics };

const RUNS_STORAGE_KEY = "sandbox.minigames.runs";
const MAX_RECORDED_RUNS = 25;
const MAX_EVENT_LOG = 20;

function requireElement<T extends HTMLElement = HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing sandbox element: ${selector}`);
  return el;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select") !== null;
}

function parseGameId(raw: string | null | undefined): MiniGameId | null {
  if (raw === "can-dash" || raw === "pet-kimchi") return raw;
  return null;
}

function readRecordedRuns(): RecordedRun[] {
  try {
    const raw = window.localStorage.getItem(RUNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RecordedRun =>
        typeof item === "object" &&
        item !== null &&
        (item.gameId === "can-dash" || item.gameId === "pet-kimchi") &&
        typeof item.score === "number" &&
        Number.isFinite(item.score) &&
        typeof item.atIso === "string",
    );
  } catch {
    return [];
  }
}

function writeRecordedRuns(runs: readonly RecordedRun[]): void {
  try {
    window.localStorage.setItem(RUNS_STORAGE_KEY, JSON.stringify(runs));
  } catch {
    // Ignore private-mode storage restrictions.
  }
}

function formatMeta(meta: ScoreMeta | undefined): string {
  if (!meta) return "";
  const parts: string[] = [];
  if (meta.cans !== undefined) parts.push(`${meta.cans} 份零食`);
  if (meta.timeMs !== undefined) parts.push(`${(meta.timeMs / 1000).toFixed(2)}s`);
  if (meta.roundsCleared !== undefined) parts.push(`${meta.roundsCleared} 關`);
  if (meta.bestStreak !== undefined) parts.push(`最高 ${meta.bestStreak} 連擊`);
  return parts.join(" · ");
}

function gameLabel(id: MiniGameId): string {
  return id === "can-dash" ? "Can Dash (零食大衝刺)" : "Pet Kimchi (摸摸 KIMCHI)";
}

/**
 * Minimal stopped-engine shim used when mounting 2D-overlay mini-games
 * (`pet-kimchi`) so no WebGL context is allocated while playing a 2D game.
 */
function createStoppedEngineShim(): Engine {
  return {
    add: () => () => undefined,
  } as unknown as Engine;
}

function bootstrapSandbox(): () => void {
  const registry = createMiniGameRegistry();
  const appEl = requireElement("#app");
  const overlayRoot = requireElement("#minigame-overlay");
  const launcherEl = requireElement("#sandbox-launcher");
  const errorEl = requireElement("#sandbox-error");
  const barEl = requireElement("#sandbox-bar");
  const scoreListEl = requireElement<HTMLOListElement>("#sandbox-score-list");
  const eventListEl = requireElement<HTMLOListElement>("#sandbox-event-list");
  const eventCountEl = requireElement("#sandbox-event-count");
  const clearScoresBtn = requireElement<HTMLButtonElement>("#sandbox-clear-scores");

  const abort = new AbortController();
  const { signal } = abort;

  const params = new URLSearchParams(window.location.search);
  let touchMode: TouchPreviewMode =
    params.get("touch") === "1" ? "on" : params.get("touch") === "0" ? "off" : "auto";
  let qualityPref: QualityPref =
    params.get("quality") === "high" || params.get("quality") === "low"
      ? (params.get("quality") as QualityTier)
      : "auto";
  let perfHud = params.get("perf") === "1";
  let barHidden = false;

  let activeId: MiniGameId | null = null;
  let activeInstance: MiniGameInstance | null = null;
  let activeStage: HTMLDivElement | null = null;
  let activeEngine: Engine | null = null;
  let activeCanvas: HTMLCanvasElement | null = null;
  let lastResult: MiniGameRunResult | null = null;
  let submissionCount = 0;
  let disposed = false;

  const recordedRuns: RecordedRun[] = readRecordedRuns();
  const eventLog: MiniGameEvent[] = [];

  const showError = (message: string | null): void => {
    if (!message) {
      errorEl.hidden = true;
      errorEl.textContent = "";
      return;
    }
    errorEl.textContent = message;
    errorEl.hidden = false;
  };

  const applyTouchAttribute = (): void => {
    if (touchMode === "on") {
      document.body.dataset.touch = "1";
    } else if (touchMode === "off") {
      document.body.dataset.touch = "0";
    } else {
      delete document.body.dataset.touch;
    }
    const barTouchBtn = barEl.querySelector<HTMLButtonElement>('[data-sb-action="toggle-touch"]');
    if (barTouchBtn) {
      barTouchBtn.setAttribute("aria-pressed", touchMode === "on" ? "true" : "false");
    }
    launcherEl.querySelectorAll<HTMLButtonElement>("[data-sb-touch]").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.sbTouch === touchMode ? "true" : "false");
    });
  };

  const applyQualityButtons = (): void => {
    launcherEl.querySelectorAll<HTMLButtonElement>("[data-sb-quality]").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.sbQuality === qualityPref ? "true" : "false");
    });
  };

  const applyPerfButtons = (): void => {
    launcherEl.querySelectorAll<HTMLButtonElement>("[data-sb-perf]").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.sbPerf === (perfHud ? "1" : "0") ? "true" : "false");
    });
  };

  const syncUrl = (push: boolean): void => {
    const url = new URL(window.location.href);
    if (activeId) url.searchParams.set("game", activeId);
    else url.searchParams.delete("game");

    if (touchMode === "on") url.searchParams.set("touch", "1");
    else if (touchMode === "off") url.searchParams.set("touch", "0");
    else url.searchParams.delete("touch");

    if (qualityPref === "high" || qualityPref === "low") url.searchParams.set("quality", qualityPref);
    else url.searchParams.delete("quality");

    if (perfHud) url.searchParams.set("perf", "1");
    else url.searchParams.delete("perf");

    if (url.toString() === window.location.href) return;
    if (push) window.history.pushState({ game: activeId }, "", url);
    else window.history.replaceState({ game: activeId }, "", url);
  };

  const renderScores = (): void => {
    scoreListEl.replaceChildren();
    if (recordedRuns.length === 0) {
      const empty = document.createElement("li");
      empty.className = "sb-score-empty";
      empty.textContent = "No completed runs yet — finish a run in either game to see its submitted score here.";
      scoreListEl.append(empty);
      return;
    }
    for (const run of recordedRuns) {
      const li = document.createElement("li");
      li.className = "sb-score-row";

      const main = document.createElement("div");
      main.className = "sb-score-main";
      const name = document.createElement("span");
      name.className = "sb-score-game";
      name.textContent = gameLabel(run.gameId);
      main.append(name);

      const detailParts = [formatMeta(run.meta), new Date(run.atIso).toLocaleTimeString()].filter(Boolean);
      if (detailParts.length > 0) {
        const meta = document.createElement("span");
        meta.className = "sb-score-meta";
        meta.textContent = detailParts.join(" · ");
        main.append(meta);
      }

      const val = document.createElement("span");
      val.className = "sb-score-val";
      val.textContent = `${run.score} 分`;

      li.append(main, val);
      scoreListEl.append(li);
    }
  };

  const renderEvents = (): void => {
    eventCountEl.textContent = String(eventLog.length);
    eventListEl.replaceChildren();
    for (let i = eventLog.length - 1; i >= 0; i -= 1) {
      const ev = eventLog[i]!;
      const li = document.createElement("li");
      li.textContent = JSON.stringify(ev);
      eventListEl.append(li);
    }
  };

  const syncChrome = (): void => {
    launcherEl.hidden = activeId !== null;
    barEl.hidden = activeId === null || barHidden;
    barEl.querySelectorAll<HTMLButtonElement>("[data-sb-switch]").forEach((btn) => {
      if (btn.dataset.sbSwitch === activeId) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    document.title = activeId
      ? `${gameLabel(activeId)} · KIMCHI 聖誕遊戲派對`
      : "KIMCHI 聖誕遊戲派對";
  };

  const recordSubmission = async (result: MiniGameRunResult): Promise<MiniGameSubmitFeedback> => {
    lastResult = result;
    submissionCount += 1;
    if (result.completed) {
      recordedRuns.unshift({
        gameId: result.gameId,
        score: result.score,
        ...(result.meta ? { meta: result.meta } : {}),
        atIso: new Date().toISOString(),
      });
      if (recordedRuns.length > MAX_RECORDED_RUNS) {
        recordedRuns.length = MAX_RECORDED_RUNS;
      }
      writeRecordedRuns(recordedRuns);
      renderScores();
    }
    return {
      text: `本機已記錄 · ${result.score} 分`,
      tone: "ok",
    };
  };

  const exitGame = (updateHistory = true): void => {
    if (!activeId && !activeInstance && !activeEngine) return;

    const instance = activeInstance;
    const engine = activeEngine;
    const stage = activeStage;
    const canvas = activeCanvas;

    activeId = null;
    activeInstance = null;
    activeEngine = null;
    activeStage = null;
    activeCanvas = null;

    delete document.body.dataset.minigame;
    delete document.body.dataset.quality;

    try {
      instance?.dispose();
    } catch (error) {
      console.error("Failed to dispose Mini-Game cleanly", error);
    }
    stage?.remove();

    try {
      engine?.dispose();
    } catch (error) {
      console.error("Failed to dispose Engine cleanly", error);
    }
    canvas?.remove();

    barHidden = false;
    syncChrome();
    if (updateHistory) syncUrl(true);
  };

  const launchGame = (id: MiniGameId, pushHistory = true): boolean => {
    if (disposed) return false;
    const definition = registry.get(id);
    if (!definition) return false;

    showError(null);
    if (activeId) exitGame(false);

    // Sync URL before mount so Can Dash sees `?perf=1` if toggled on the launcher.
    activeId = definition.id;
    syncUrl(pushHistory);

    let engineForContext: Engine;
    if (definition.presentation === "3d-world") {
      const canvas = document.createElement("canvas");
      canvas.id = "viewport";
      canvas.tabIndex = 0;
      canvas.setAttribute("aria-label", `${definition.title} 3D viewport`);
      appEl.append(canvas);
      activeCanvas = canvas;

      const quality = resolveQuality({
        search: qualityPref === "auto" ? "" : `?quality=${qualityPref}`,
        devicePixelRatio: window.devicePixelRatio,
        coarsePointer: window.matchMedia("(pointer: coarse)").matches,
        deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      });
      document.body.dataset.quality = quality.tier;

      try {
        const hostEngine = new Engine({ canvas, quality });
        hostEngine.controls.enabled = false;
        activeEngine = hostEngine;
        engineForContext = hostEngine;
      } catch (error) {
        console.error("Unable to initialize WebGL Engine for Can Dash", error);
        activeId = null;
        activeCanvas?.remove();
        activeCanvas = null;
        delete document.body.dataset.quality;
        syncChrome();
        syncUrl(false);
        showError("Unable to initialize WebGL for Can Dash on this browser/device.");
        return false;
      }
    } else {
      engineForContext = createStoppedEngineShim();
    }

    const stage = document.createElement("div");
    stage.className = "minigame-stage";
    stage.dataset.minigameId = definition.id;
    overlayRoot.append(stage);
    activeStage = stage;
    document.body.dataset.minigame = definition.id;
    eventLog.length = 0;
    renderEvents();

    const context: MiniGameContext = {
      engine: engineForContext,
      overlayRoot: stage,
      exitLabel: "返回遊戲選單",
      submitScore: (result) => recordSubmission(result),
      requestExit: (result) => {
        if (result) void recordSubmission(result);
        exitGame(true);
      },
      markShadowsDirty: () => {
        if (activeEngine) activeEngine.renderer.shadowMap.needsUpdate = true;
      },
      events: {
        emit: (event) => {
          if (disposed) return;
          eventLog.push(event);
          if (eventLog.length > MAX_EVENT_LOG) eventLog.shift();
          renderEvents();
        },
      },
    };

    try {
      activeInstance = definition.mount(context);
    } catch (error) {
      console.error(`Unable to mount Mini-Game ${definition.id}`, error);
      exitGame(false);
      showError(`Failed to mount ${definition.title}. Check the browser console for details.`);
      return false;
    }

    if (activeEngine) {
      activeEngine.renderer.shadowMap.needsUpdate = true;
      activeEngine.start();
    }
    syncChrome();
    activeInstance.start();
    return true;
  };

  // --- Bind launcher & floating bar controls ---------------------------------
  launcherEl.querySelectorAll<HTMLButtonElement>("[data-sb-launch]").forEach((btn) => {
    btn.addEventListener(
      "click",
      () => {
        const id = parseGameId(btn.dataset.sbLaunch);
        if (id) launchGame(id, true);
      },
      { signal },
    );
  });

  launcherEl.querySelectorAll<HTMLButtonElement>("[data-sb-touch]").forEach((btn) => {
    btn.addEventListener(
      "click",
      () => {
        const value = btn.dataset.sbTouch;
        if (value === "auto" || value === "on" || value === "off") {
          touchMode = value;
          applyTouchAttribute();
          syncUrl(false);
        }
      },
      { signal },
    );
  });

  launcherEl.querySelectorAll<HTMLButtonElement>("[data-sb-quality]").forEach((btn) => {
    btn.addEventListener(
      "click",
      () => {
        const value = btn.dataset.sbQuality;
        if (value === "auto" || value === "high" || value === "low") {
          qualityPref = value;
          applyQualityButtons();
          syncUrl(false);
        }
      },
      { signal },
    );
  });

  launcherEl.querySelectorAll<HTMLButtonElement>("[data-sb-perf]").forEach((btn) => {
    btn.addEventListener(
      "click",
      () => {
        perfHud = btn.dataset.sbPerf === "1";
        applyPerfButtons();
        syncUrl(false);
      },
      { signal },
    );
  });

  clearScoresBtn.addEventListener(
    "click",
    () => {
      recordedRuns.length = 0;
      writeRecordedRuns(recordedRuns);
      renderScores();
    },
    { signal },
  );

  barEl.querySelector<HTMLButtonElement>('[data-sb-action="menu"]')?.addEventListener(
    "click",
    () => exitGame(true),
    { signal },
  );

  barEl.querySelectorAll<HTMLButtonElement>("[data-sb-switch]").forEach((btn) => {
    btn.addEventListener(
      "click",
      () => {
        const id = parseGameId(btn.dataset.sbSwitch);
        if (id && id !== activeId) launchGame(id, true);
      },
      { signal },
    );
  });

  barEl.querySelector<HTMLButtonElement>('[data-sb-action="toggle-touch"]')?.addEventListener(
    "click",
    () => {
      touchMode = touchMode === "on" ? "auto" : "on";
      applyTouchAttribute();
      syncUrl(false);
    },
    { signal },
  );

  barEl.querySelector<HTMLButtonElement>('[data-sb-action="hide-bar"]')?.addEventListener(
    "click",
    () => {
      barHidden = true;
      syncChrome();
    },
    { signal },
  );

  // Launcher keyboard quick-launch (1 / 2) — completely inert while a game runs.
  window.addEventListener(
    "keydown",
    (event) => {
      if (disposed || activeId !== null) return;
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      if (event.key === "1") {
        event.preventDefault();
        launchGame("can-dash", true);
      } else if (event.key === "2") {
        event.preventDefault();
        launchGame("pet-kimchi", true);
      }
    },
    { signal },
  );

  window.addEventListener(
    "popstate",
    () => {
      if (disposed) return;
      const requested = parseGameId(new URLSearchParams(window.location.search).get("game"));
      if (requested && requested !== activeId) {
        launchGame(requested, false);
      } else if (!requested && activeId !== null) {
        exitGame(false);
      }
    },
    { signal },
  );

  (window as unknown as DiagnosticsHost).__sandboxMinigames = {
    active: () => activeId,
    lastResult: () => lastResult,
    submissions: () => submissionCount,
    games: () => registry.list().map((def) => def.id),
    launch: (id) => launchGame(id, true),
    exit: () => exitGame(true),
    pause: () => activeInstance?.pause(),
    resume: () => activeInstance?.resume(),
    events: () => [...eventLog],
  };

  applyTouchAttribute();
  applyQualityButtons();
  applyPerfButtons();
  renderScores();
  renderEvents();
  syncChrome();

  // Support direct deep-links like `/?game=can-dash` or `/?game=pet-kimchi` or `#can-dash`.
  const initialGame =
    parseGameId(params.get("game")) ?? parseGameId(window.location.hash.replace(/^#/, ""));
  if (initialGame) {
    launchGame(initialGame, false);
  }

  return () => {
    if (disposed) return;
    disposed = true;
    abort.abort();
    exitGame(false);
    (window as unknown as DiagnosticsHost).__sandboxMinigames = undefined;
  };
}

const disposeSandbox = bootstrapSandbox();
import.meta.hot?.dispose(() => disposeSandbox());
