import type { MiniGameDefinition, MiniGameInstance, MiniGameRunResult } from "../types";
import type { MiniGameEvent } from "../events";
import { CanDashAudio } from "./audio";
import {
  advanceLap,
  applyBoost,
  applyCoinPickupBoost,
  COIN_GOAL,
  computeCanDashScore,
  createDriveState,
  evaluateRocketStart,
  FISH_POINTS,
  getCoinCruiseSpeed,
  LAP_SECTORS,
  projectOntoTrack,
  stepDrivePhysics,
  triggerRescue,
  WRONG_WAY_WARNING_TIME,
  type DriftTier,
  type DriveInput,
  type DriveState,
  type RocketStartGrade,
} from "./physics";
import { CanDashScene } from "./scene";
import { CanDashView, type CanDashPhase } from "./view";

const BEST_TIME_KEY = "office-racer-best-single-lap";
const CAN_DASH_EXPOSURE = 1.095;
const COAST_SECONDS = 2;

export interface CanDashPerfSnapshot {
  readonly fps: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly calls: number;
  readonly triangles: number;
  readonly peakCalls: number;
  readonly peakTriangles: number;
  readonly programs: number;
  readonly dpr: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}

export interface CanDashDiagnostics {
  state(): {
    readonly phase: CanDashPhase;
    readonly trackReady: boolean;
    readonly carReady: boolean;
    readonly coinsReady: boolean;
    readonly collected: number;
    readonly totalCoins: number;
    readonly elapsed: number;
    readonly speed: number;
    readonly position: readonly [number, number, number];
    readonly yaw: number;
    readonly colliderCount: number;
    readonly cameraBlockerCount: number;
    readonly precompiled: boolean;
    readonly driftTier: DriftTier;
    readonly rocketStartGrade: RocketStartGrade;
    readonly wrongWay: boolean;
    readonly rescuing: boolean;
    readonly offTrack: boolean;
    readonly offTrackTimer: number;
    readonly dashPanelHits: number;
    readonly boostTimer: number;
    readonly boostVisualAlpha: number;
    readonly wallHitCooldown: number;
  };
  /** Diagnostics-only: move car onto the next uncollected pickup (for deterministic E2E tests). */
  collectNext(): boolean;
  /** Diagnostics-only: complete the active run at an optional elapsed time in seconds. */
  finishRunForTest(elapsedSeconds?: number): boolean;
  /** Diagnostics-only: put the kart into wrong-way warning state to test banner/rescue flow. */
  triggerWrongWayForTest(): boolean;
  /** Diagnostics-only: inspect unique GPU resource counts inside the isolated raceScene. */
  gpuResourceCount(): { geometries: number; materials: number; textures: number };
  /** Diagnostics-only: last frame draw calls/triangles, peaks and frame-time percentiles. */
  perf(): CanDashPerfSnapshot;
  /** Diagnostics-only: clear the frame-time ring and peak draw calls/triangles. */
  resetPerf(): void;
}

type DiagnosticsHost = { __canDashDebug?: CanDashDiagnostics };

function diagnosticsHost(): DiagnosticsHost {
  return window as unknown as DiagnosticsHost;
}

function readBestRaceTime(): number {
  try {
    const raw = window.localStorage.getItem(BEST_TIME_KEY);
    const parsed = Number(raw || 0);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeBestRaceTime(seconds: number): void {
  try {
    window.localStorage.setItem(BEST_TIME_KEY, String(seconds));
  } catch {
    // Ignore private-mode storage restrictions.
  }
}

function resetDriveStateInPlace(target: DriveState, fresh: DriveState): void {
  target.position.copy(fresh.position);
  target.yaw = fresh.yaw;
  target.speed = fresh.speed;
  target.lateralSpeed = fresh.lateralSpeed;
  target.steerValue = fresh.steerValue;
  target.driftDirection = fresh.driftDirection;
  target.driftCharge = fresh.driftCharge;
  target.driftTier = fresh.driftTier;
  target.hopTimer = fresh.hopTimer;
  target.hopHeight = fresh.hopHeight;
  target.driftHeldPrev = fresh.driftHeldPrev;
  target.boostTimer = fresh.boostTimer;
  target.boostBonus = fresh.boostBonus;
  target.boostOffRoadBypass = fresh.boostOffRoadBypass;
  target.driftBoostTimer = fresh.driftBoostTimer;
  target.coins = fresh.coins;
  target.offTrack = fresh.offTrack;
  target.offTrackTimer = fresh.offTrackTimer;
  target.wallHitTimer = fresh.wallHitTimer;
  target.wallHitCooldown = fresh.wallHitCooldown;
  target.wallHitRecoil = fresh.wallHitRecoil;
  target.wrongWayTimer = fresh.wrongWayTimer;
  target.wrongWayWarning = fresh.wrongWayWarning;
  target.stuckTimer = fresh.stuckTimer;
  target.stuckAnchor.copy(fresh.stuckAnchor);
  target.rescuing = fresh.rescuing;
  target.rescueTimer = fresh.rescueTimer;
  target.rescueStartPos.copy(fresh.rescueStartPos);
  target.rescueTargetPos.copy(fresh.rescueTargetPos);
  target.rescueStartYaw = fresh.rescueStartYaw;
  target.rescueTargetYaw = fresh.rescueTargetYaw;
  target.dashPanelCooldowns = fresh.dashPanelCooldowns;
  target.dashPanelHits = fresh.dashPanelHits;
}

/**
 * **Can Dash** (`id: "can-dash"`, `presentation: "3d-world"`, `mobileSupported: true`):
 * renders its isolated GLB office circuit (`office-track-edited.glb`, `car.glb`,
 * `taiyaki.glb`, `kimchi-flag.glb`) through `Engine.setPresenter(...)` on the Hub's single shared
 * `WebGLRenderer`, delivers mobile-first Mario Kart driving mechanics (forgiving
 * Rocket Start, smooth speed-sensitive steering, 2-thumb hop/committed drift/3-tier
 * Mini-Turbo, taiyaki coin speed stat, 4 Dash Panels, auto-rescue, procedural SFX),
 * and submits completed laps with optional fish bonuses through the Hub's score pipeline.
 */
export const canDashMiniGame: MiniGameDefinition = {
  id: "can-dash",
  title: "Can Dash",
  subtitle: "單圈衝刺 · 收集魚仔加分",
  presentation: "3d-world",
  mobileSupported: true,
  mount(context): MiniGameInstance {
    const { engine } = context;
    const previousExposure = engine.renderer.toneMappingExposure;
    engine.renderer.toneMappingExposure = CAN_DASH_EXPOSURE;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const touchDriveQuery = window.matchMedia("(pointer: coarse)");
    const isTouchDrive = (): boolean => touchDriveQuery.matches || document.body.dataset.touch === "1";

    let phase: CanDashPhase = "loading";
    let racing = false;
    let countdownValue = 0;
    let countdownElapsed = 0;
    let revHeldAt: number | null = null;
    let rocketStartGrade: RocketStartGrade = "none";
    let sectors = 0;
    let userPaused = false;
    let hostPaused = false;
    let finished = false;
    let coastRemaining = 0;
    let elapsed = 0;
    let collectedCoins = 0;
    let bestRaceTime = readBestRaceTime();
    let runSerial = 0;
    let disposed = false;
    let precompiled = false;
    let progressTimer = 0;
    let offTrackPrev = false;
    let wrongWayPrev = false;
    // Phase 30: a room `begin()` can arrive while the GLB assets are still loading.
    let pendingAutoStart = false;

    const emit = (event: MiniGameEvent): void => {
      context.events?.emit(event);
    };
    const runMs = (): number => Math.round(elapsed * 1000);

    const FRAME_SAMPLE_LIMIT = 240;
    const frameSamples: number[] = [];
    let frameCursor = 0;
    let lastCalls = 0;
    let lastTriangles = 0;
    let peakCalls = 0;
    let peakTriangles = 0;

    const recordFrame = (milliseconds: number): void => {
      if (!Number.isFinite(milliseconds) || milliseconds <= 0) return;
      if (frameSamples.length < FRAME_SAMPLE_LIMIT) {
        frameSamples.push(milliseconds);
      } else {
        frameSamples[frameCursor] = milliseconds;
        frameCursor = (frameCursor + 1) % FRAME_SAMPLE_LIMIT;
      }
    };

    const resetPerf = (): void => {
      frameSamples.length = 0;
      frameCursor = 0;
      lastCalls = 0;
      lastTriangles = 0;
      peakCalls = 0;
      peakTriangles = 0;
    };

    const perfSnapshot = (): CanDashPerfSnapshot => {
      const sorted = [...frameSamples].sort((a, b) => a - b);
      const percentile = (fraction: number): number => {
        if (sorted.length === 0) return 0;
        const index = Math.min(
          sorted.length - 1,
          Math.max(0, Math.round((sorted.length - 1) * fraction)),
        );
        return sorted[index]!;
      };
      const average = sorted.length
        ? sorted.reduce((sum, value) => sum + value, 0) / sorted.length
        : 0;
      const canvas = engine.renderer.domElement;
      return {
        fps: average > 0 ? 1000 / average : 0,
        p50Ms: percentile(0.5),
        p95Ms: percentile(0.95),
        maxMs: sorted.length ? sorted[sorted.length - 1]! : 0,
        calls: lastCalls,
        triangles: lastTriangles,
        peakCalls,
        peakTriangles,
        programs: engine.renderer.info.programs?.length ?? 0,
        dpr: engine.renderer.getPixelRatio(),
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
      };
    };

    const raceScene = new CanDashScene({
      maxAnisotropy: engine.renderer.capabilities.getMaxAnisotropy(),
      aspect: engine.camera.aspect,
      onTrackProgress: (percent) => {
        if (!disposed) view.setLoadingProgress(percent);
      },
      onLoadError: (title, message, error) => {
        if (disposed) return;
        console.error(message, error);
        phase = "error";
        view.showLoadError(title, message);
      },
    });

    const driveState: DriveState = createDriveState(raceScene.circuit);
    const beforeStep = driveState.position.clone();

    const effectivePaused = (): boolean => userPaused || hostPaused;
    const audioState = (drifting: boolean) => ({
      active: racing || countdownValue > 0,
      paused: effectivePaused(),
      finished,
      drifting,
      finalStretch: sectors >= LAP_SECTORS - 2,
      speed: driveState.speed,
      maxSpeed: getCoinCruiseSpeed(driveState.coins),
      offTrack: driveState.offTrack,
      boosting: driveState.boostTimer > 0,
      revving: countdownValue > 0 && revHeldAt !== null,
    });

    const audio = new CanDashAudio({
      onEnabledChange: (enabled) => {
        if (!disposed) view.setMusicEnabled(enabled);
      },
      onPlaybackFailed: () => {
        if (!disposed) view.showToast("音樂未能播放");
      },
    });

    const resetRaceState = (): void => {
      resetDriveStateInPlace(driveState, createDriveState(raceScene.circuit));

      racing = false;
      countdownValue = 0;
      countdownElapsed = 0;
      revHeldAt = null;
      rocketStartGrade = "none";
      sectors = 0;
      userPaused = false;
      finished = false;
      coastRemaining = 0;
      elapsed = 0;
      collectedCoins = 0;
      progressTimer = 0;
      offTrackPrev = false;
      wrongWayPrev = false;
      view.clearKeys();
      view.setCoins(0, COIN_GOAL);
      view.setTime(0);
      view.setDriftMeter(false, 0, 0);
      view.setWrongWay(false);
      view.setStatus("準備好起跑");
      raceScene.resetVisuals(driveState);
    };

    const startRace = (): void => {
      if (disposed || !raceScene.allAssetsReady) return;
      if (finished || racing || userPaused || countdownValue > 0) {
        resetRaceState();
      }
      resetPerf();
      audio.unlock();
      racing = false;
      userPaused = false;
      countdownValue = 3;
      countdownElapsed = 0;
      revHeldAt = null;
      rocketStartGrade = "none";
      progressTimer = 0;
      phase = "countdown";
      view.showCountdown();
      view.setStatus("等「2」按加速！");
      view.showToast("3");
      audio.sfx.playCountdownBeep(3);
      audio.sync(audioState(false), true);
    };

    const setUserPaused = (value: boolean): void => {
      if (disposed || (!racing && !countdownValue) || finished) return;
      userPaused = value;
      emit({ type: value ? "paused" : "resumed", gameId: "can-dash", atMs: runMs() });
      if (userPaused) {
        view.clearKeys();
        phase = "paused";
        view.showPaused();
      } else {
        phase = racing ? "racing" : "countdown";
        if (racing) view.showRacing();
        else view.showCountdown();
        view.setStatus("繼續跑圈！");
      }
      audio.sync(audioState(false));
    };

    const requestRescue = (): void => {
      if (disposed || !racing || effectivePaused() || finished || !raceScene.allAssetsReady) return;
      if (triggerRescue(driveState, raceScene.circuit)) {
        view.setWrongWay(false);
        view.setDriftMeter(false, 0, 0);
        view.showToast("已重回賽道！");
      }
    };

    const finishRace = (): void => {
      if (disposed || finished) return;
      finished = true;
      racing = false;
      countdownValue = 0;
      userPaused = false;
      phase = "finished";
      view.clearKeys();
      audio.sync(audioState(false));

      const total = Math.max(0.1, elapsed);
      const score = computeCanDashScore(total, collectedCoins);
      const timeMs = Math.round(total * 1000);
      if (!bestRaceTime || total < bestRaceTime) {
        bestRaceTime = total;
        writeBestRaceTime(bestRaceTime);
      }

      driveState.speed = reducedMotionQuery.matches ? 0 : Math.abs(driveState.speed);
      driveState.lateralSpeed = 0;
      driveState.boostTimer = 0;
      driveState.hopHeight = 0;
      coastRemaining = driveState.speed > 0 ? COAST_SECONDS : 0;
      view.showFinished({ totalSeconds: total, bestSeconds: bestRaceTime, score, fish: collectedCoins }, coastRemaining > 0);

      emit({
        type: "game-over",
        gameId: "can-dash",
        atMs: runMs(),
        score,
        meta: { cans: collectedCoins, timeMs },
      });

      const serial = ++runSerial;
      const result: MiniGameRunResult = {
        gameId: "can-dash",
        score,
        meta: { cans: collectedCoins, timeMs },
        completed: true,
      };
      void context.submitScore(result).then(
        (feedback) => {
          if (disposed || runSerial !== serial) return;
          if (feedback) {
            const tone = feedback.tone === "ok" || feedback.tone === undefined ? "ok" : "error";
            view.setSubmissionResult(feedback.text, tone);
          } else {
            view.setSubmissionResult(`已送出成績 · ${score} 分`, "ok");
          }
        },
        () => {
          if (disposed || runSerial !== serial) return;
          view.setSubmissionResult("派對排行榜暫時未能接收成績。", "error");
        },
      );
    };

    const beginAssetLoad = (): void => {
      if (disposed) return;
      phase = "loading";
      view.showLoading(bestRaceTime);
      void raceScene.loadAssets().then(async (ok) => {
        if (disposed || !ok) return;
        view.setLoadingProgress(100);
        view.setStatus("預備場景…");
        // Warm up material programs while the loading overlay is still up,
        // so the first racing frames do not stall on shader compilation.
        try {
          await engine.renderer.compileAsync(raceScene.scene, raceScene.camera);
        } catch (error) {
          console.warn("Can Dash warm-up compile skipped", error);
        }
        if (disposed) return;
        precompiled = true;
        resetRaceState();
        phase = "ready";
        view.showReady(bestRaceTime);
        if (pendingAutoStart) {
          pendingAutoStart = false;
          startRace();
        }
      });
    };

    const view = new CanDashView(context.overlayRoot, {
      onPrimaryAction: () => {
        if (disposed) return;
        if (phase === "error") {
          beginAssetLoad();
          return;
        }
        if (userPaused) {
          setUserPaused(false);
          return;
        }
        startRace();
      },
      onRestart: () => {
        if (disposed || !raceScene.allAssetsReady) return;
        runSerial += 1;
        startRace();
      },
      onExit: () => {
        if (disposed) return;
        context.requestExit();
      },
      onPauseToggle: () => {
        setUserPaused(!userPaused);
      },
      onMusicToggle: () => {
        audio.setEnabled(!audio.isEnabled(), audioState(false), true);
      },
      onEscape: () => {
        setUserPaused(!userPaused);
      },
      onInputBlur: () => {
        audio.stopDrift();
      },
      onRescueRequest: () => {
        requestRescue();
      },
      exitLabel: context.exitLabel,
    });

    view.showLoading(bestRaceTime);

    const perfOverlay =
      import.meta.env.DEV && new URLSearchParams(window.location.search).get("perf") === "1"
        ? (() => {
            const element = document.createElement("div");
            element.setAttribute("data-cd-perf", "");
            element.style.position = "absolute";
            element.style.left = "12px";
            element.style.bottom = "12px";
            element.style.zIndex = "6";
            element.style.padding = "3px 9px";
            element.style.borderRadius = "6px";
            element.style.background = "rgba(8, 18, 40, 0.62)";
            element.style.color = "#d9ffe9";
            element.style.font = "600 11px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace";
            element.style.pointerEvents = "none";
            element.style.whiteSpace = "nowrap";
            element.textContent = "draws — · tris — · — fps";
            context.overlayRoot.append(element);
            return element;
          })()
        : null;
    let perfOverlayTimer = 0;

    engine.setPresenter(() => {
      raceScene.syncAspect(engine.camera.aspect);
      engine.renderer.render(raceScene.scene, raceScene.camera);
      const info = engine.renderer.info.render;
      lastCalls = info.calls;
      lastTriangles = info.triangles;
      if (info.calls > peakCalls) peakCalls = info.calls;
      if (info.triangles > peakTriangles) peakTriangles = info.triangles;
    });

    const handleCoinsCollected = (picked: number): void => {
      if (picked <= 0) return;
      collectedCoins = Math.min(COIN_GOAL, collectedCoins + picked);
      driveState.coins = collectedCoins;
      applyCoinPickupBoost(driveState);
      view.setCoins(collectedCoins, COIN_GOAL);
      audio.playPickup();
      view.showToast(`魚仔 +${picked * FISH_POINTS} 分`);
    };

    const removeUpdate = engine.add((frameTime) => {
      if (disposed) return;
      const delta = Math.min(frameTime, 0.045);
      const isPaused = effectivePaused();

      recordFrame(frameTime * 1000);

      if (perfOverlay) {
        perfOverlayTimer += frameTime;
        if (perfOverlayTimer >= 0.25) {
          perfOverlayTimer = 0;
          const snapshot = perfSnapshot();
          perfOverlay.textContent = `draws ${snapshot.calls} · tris ${Math.round(
            snapshot.triangles / 1000,
          )}k · ${Math.round(snapshot.fps)} fps · p95 ${snapshot.p95Ms.toFixed(1)}ms`;
        }
      }

      if (racing && !isPaused && !finished) {
        elapsed += Math.min(frameTime, 0.1);
      }

      let countdownRevGrade: RocketStartGrade = "none";
      if (countdownValue > 0 && !isPaused) {
        const keys = view.keys;
        const throttleHeld = keys.has("KeyW") || keys.has("ArrowUp") || keys.has("DriftPedal");
        if (throttleHeld) {
          if (revHeldAt === null) {
            // If player reacted right after seeing "2", count it inside the Perfect window.
            revHeldAt = countdownValue <= 2 ? Math.max(1.05, countdownElapsed) : countdownElapsed;
          }
          countdownRevGrade =
            revHeldAt < 1.05 ? "early" : revHeldAt <= 1.85 ? "perfect" : revHeldAt <= 2.75 ? "good" : "none";
        } else {
          revHeldAt = null;
          countdownRevGrade = "none";
        }

        countdownElapsed += delta;
        if (countdownValue === 3 && countdownElapsed >= 1.0) {
          countdownValue = 2;
          view.showToast("2");
          view.setStatus("依家按住加速！");
          audio.sfx.playCountdownBeep(2);
        } else if (countdownValue === 2 && countdownElapsed >= 2.0) {
          countdownValue = 1;
          view.showToast("1");
          audio.sfx.playCountdownBeep(1);
        } else if (countdownElapsed >= 3.0) {
          countdownValue = 0;
          const rocket = evaluateRocketStart(revHeldAt, throttleHeld);
          rocketStartGrade = rocket.grade;
          racing = true;
          phase = "racing";
          emit({ type: "run-start", gameId: "can-dash", atMs: 0 });
          view.showRacing();
          audio.sfx.playGo(rocket.grade);
          if (rocket.grade === "perfect") {
            applyBoost(driveState, rocket.boostBonus, rocket.boostDuration, false);
            view.showToast("GO! 完美火箭起步！");
            view.setStatus("完美火箭起步！跑一圈！");
            audio.sfx.playBoost(1.25);
          } else if (rocket.grade === "good") {
            applyBoost(driveState, rocket.boostBonus, rocket.boostDuration, false);
            view.showToast("GO! 火箭起步！");
            view.setStatus("火箭起步！跑一圈！");
            audio.sfx.playBoost(0.95);
          } else if (rocket.grade === "early") {
            // Forgiving MKW style: normal smooth takeoff with zero stall.
            view.showToast("GO!");
            view.setStatus("下次等「2」先加速可火箭起步！");
          } else {
            view.showToast("GO!");
            view.setStatus("出發！跑一圈！");
          }
        }
      }

      let isDrifting = false;
      let wallHitTriggered = false;
      if (racing && !isPaused && raceScene.allAssetsReady && !finished) {
        const keys = view.keys;
        const brake = keys.has("KeyS") || keys.has("ArrowDown");
        const input: DriveInput = {
          accelerate: keys.has("KeyW") || keys.has("ArrowUp"),
          brake,
          left: keys.has("KeyA") || keys.has("ArrowLeft"),
          right: keys.has("KeyD") || keys.has("ArrowRight"),
          handbrake: keys.has("Space"),
          driftPedal: keys.has("DriftPedal"),
          touchDrive: isTouchDrive(),
        };

        beforeStep.copy(driveState.position);
        const outcome = stepDrivePhysics(
          driveState,
          input,
          delta,
          raceScene.colliderGrid,
          raceScene.circuit,
        );
        isDrifting = outcome.isDrifting;
        if (!driveState.rescuing && !outcome.rescueCompleted) {
          const previous = sectors;
          sectors = advanceLap(sectors, beforeStep, driveState.position, raceScene.circuit);
          if (sectors !== previous && sectors === LAP_SECTORS - 2) {
            audio.sfx.playFinalStretch();
            emit({ type: "final-stretch", gameId: "can-dash", atMs: runMs(), current: sectors, goal: LAP_SECTORS });
          }
        }
        wallHitTriggered = outcome.wallHitTriggered;

        if (outcome.hopTriggered) {
          audio.sfx.playHop();
        }
        if (outcome.driftTierAdvanced !== 0) {
          audio.sfx.playDriftTier(outcome.driftTierAdvanced);
        }
        if (outcome.boostTriggered) {
          const boostToast =
            outcome.releasedDriftTier === 3
              ? "ULTRA TURBO!!"
              : outcome.releasedDriftTier === 2
                ? "SUPER TURBO!"
                : "MINI-TURBO!";
          view.showToast(boostToast);
          audio.sfx.playBoost(0.8 + outcome.releasedDriftTier * 0.25);
          emit({
            type: "boost",
            gameId: "can-dash",
            atMs: runMs(),
            tier: outcome.releasedDriftTier,
          });
        }
        if (outcome.dashPanelTriggered) {
          view.showToast("加速帶！");
          audio.sfx.playDashPanel();
          emit({ type: "boost", gameId: "can-dash", atMs: runMs(), tier: 0 });
        }
        if (outcome.wallHitTriggered) {
          audio.sfx.playWallHit();
          emit({ type: "setback", gameId: "can-dash", atMs: runMs(), kind: "wall" });
        }
        if (outcome.rescueStarted === "off-road") {
          view.showToast("偏離賽道過久 — 已重回賽道！");
          view.setWrongWay(false);
        } else if (outcome.rescueStarted) {
          view.showToast("已重回賽道！");
        }

        view.setDriftMeter(isDrifting, driveState.driftTier, driveState.driftCharge);
        view.setWrongWay(driveState.wrongWayWarning && !driveState.rescuing);
        if (driveState.offTrack && !offTrackPrev) {
          emit({ type: "setback", gameId: "can-dash", atMs: runMs(), kind: "off-road" });
        }
        offTrackPrev = driveState.offTrack;
        const wrongWayNow = driveState.wrongWayWarning && !driveState.rescuing;
        if (wrongWayNow && !wrongWayPrev) {
          emit({ type: "setback", gameId: "can-dash", atMs: runMs(), kind: "wrong-way" });
        }
        wrongWayPrev = wrongWayNow;

        progressTimer += delta;
        if (progressTimer >= 1) {
          progressTimer = 0;
          emit({
            type: "progress",
            gameId: "can-dash",
            atMs: runMs(),
            label: "snacks",
            current: collectedCoins,
            goal: COIN_GOAL,
            elapsedMs: runMs(),
          });
        }

        if (driveState.rescuing) {
          view.setStatus("正在返回賽道…");
        } else if (outcome.rescueCompleted) {
          view.setStatus("已重回賽道，繼續跑圈！");
        } else if (outcome.collided) {
          view.setStatus("撞到障礙物 — 調整方向繼續！");
        } else if (driveState.offTrack && !(driveState.boostTimer > 0 && driveState.boostOffRoadBypass)) {
          view.setStatus("偏離賽道 — 回到紅白路肩內加速！");
        } else if (Math.abs(driveState.speed) < 0.2) {
          view.setStatus(
            input.touchDrive ? (brake ? "煞車 / 倒車中" : "按住 ▲ 加速") : "W / ↑ 加速",
          );
        } else {
          view.setStatus(sectors >= LAP_SECTORS - 2 ? "最後衝刺！穿過起點門！" : `單圈賽 · 每條魚 +${FISH_POINTS} 分`);
        }
        view.setTime(elapsed);
      }

      // The finish straight is clear. Coast without accepting input or advancing race time.
      if (coastRemaining > 0 && !isPaused) {
        const dt = Math.min(frameTime, coastRemaining);
        const nextSpeed = driveState.speed * (1 - dt / coastRemaining);
        const { startTangent, startYaw } = raceScene.circuit;
        driveState.position.addScaledVector(startTangent, (driveState.speed + nextSpeed) * 0.5 * dt);
        const turn = startYaw - driveState.yaw;
        driveState.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-6 * dt));
        driveState.speed = nextSpeed;
        coastRemaining -= dt;
        if (coastRemaining === 0) view.revealResults();
      }

      audio.sync(audioState(isDrifting));

      raceScene.updateVisuals(delta, driveState, {
        finalStretch: sectors >= LAP_SECTORS - 2,
        active: racing,
        countdownActive: countdownValue > 0,
        paused: isPaused,
        finished,
        isDrifting,
        reducedMotion: reducedMotionQuery.matches,
        countdownRevGrade,
        wallHitTriggered,
      });

      const picked = raceScene.updateCoins(delta, driveState.position, racing && !isPaused && !finished);
      handleCoinsCollected(picked);
      if (racing && sectors === LAP_SECTORS) finishRace();

      view.tickToast(delta);
    });

    if (import.meta.env.DEV) diagnosticsHost().__canDashDebug = {
      state: () => ({
        phase,
        trackReady: raceScene.trackReady,
        carReady: raceScene.carReady,
        coinsReady: raceScene.coinsReady,
        collected: collectedCoins,
        totalCoins: COIN_GOAL,
        elapsed,
        speed: driveState.speed,
        position: [driveState.position.x, driveState.position.y, driveState.position.z],
        yaw: driveState.yaw,
        colliderCount: raceScene.colliderGrid.count,
        cameraBlockerCount: raceScene.cameraBlockers.length,
        precompiled,
        driftTier: driveState.driftTier,
        rocketStartGrade,
        wrongWay: driveState.wrongWayWarning,
        rescuing: driveState.rescuing,
        offTrack: driveState.offTrack,
        offTrackTimer: driveState.offTrackTimer,
        dashPanelHits: driveState.dashPanelHits,
        boostTimer: driveState.boostTimer,
        boostVisualAlpha: raceScene.boostVisualAlpha,
        wallHitCooldown: driveState.wallHitCooldown,
      }),
      collectNext: () => {
        if (disposed || !raceScene.allAssetsReady || finished) return false;
        const target = raceScene.nextUncollectedCoinPosition();
        if (!target) return false;
        if (!racing) {
          countdownValue = 0;
          racing = true;
          userPaused = false;
          hostPaused = false;
          phase = "racing";
          view.showRacing();
        }
        driveState.position.copy(target);
        const picked = raceScene.updateCoins(0, driveState.position, true);
        if (picked <= 0) return false;
        handleCoinsCollected(picked);
        return true;
      },
      finishRunForTest: (elapsedSeconds = 60) => {
        if (disposed || !raceScene.allAssetsReady || finished) return false;
        countdownValue = 0;
        racing = true;
        userPaused = false;
        hostPaused = false;
        elapsed = Math.max(0.1, elapsedSeconds);
        view.setTime(elapsed);
        finishRace();
        return true;
      },
      triggerWrongWayForTest: () => {
        if (disposed || !raceScene.allAssetsReady || !racing || finished) return false;
        const proj = projectOntoTrack(driveState.position, raceScene.circuit);
        driveState.yaw = proj.yaw + Math.PI;
        driveState.speed = 1.6;
        driveState.wrongWayTimer = WRONG_WAY_WARNING_TIME + 0.25;
        driveState.wrongWayWarning = true;
        view.setWrongWay(true);
        return true;
      },
      gpuResourceCount: () => raceScene.gpuResourceCount(),
      perf: () => perfSnapshot(),
      resetPerf: () => resetPerf(),
    };

    return {
      start() {
        if (disposed) return;
        beginAssetLoad();
      },
      begin() {
        if (disposed) return;
        if (!raceScene.allAssetsReady) {
          // Preload is still in flight: start as soon as the Ready screen lands.
          pendingAutoStart = true;
          return;
        }
        if (phase === "ready" || phase === "finished" || phase === "paused") startRace();
      },
      pause() {
        if (disposed) return;
        hostPaused = true;
        emit({ type: "paused", gameId: "can-dash", atMs: runMs() });
        view.clearKeys();
        audio.sync(audioState(false));
      },
      resume() {
        if (disposed) return;
        hostPaused = false;
        emit({ type: "resumed", gameId: "can-dash", atMs: runMs() });
        audio.sync(audioState(false));
      },
      setNarration(active: boolean) {
        if (!disposed) audio.setDucked(active);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        try {
          removeUpdate();
        } finally {
          engine.setPresenter(undefined);
          engine.renderer.toneMappingExposure = previousExposure;
          if (import.meta.env.DEV) diagnosticsHost().__canDashDebug = undefined;
          perfOverlay?.remove();
          audio.dispose();
          view.dispose();
          raceScene.dispose();
        }
      },
    };
  },
};
