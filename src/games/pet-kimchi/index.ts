import type { MiniGameDefinition, MiniGameInstance, MiniGameRunResult } from "../types";
import type { MiniGameEvent } from "../events";
import { PetKimchiView } from "./view";

/**
 * Main-Machine Hub adapter for **Pet Kimchi** (`2d-overlay`, `mobileSupported: true`).
 *
 * `MiniGameHost` pauses the 3D Office `Engine` before calling `mount(context)`
 * and resumes it on `exit()`. This adapter mounts the shared `PetKimchiView`
 * inside `context.overlayRoot`, routes finished runs through the Hub's one
 * score pipeline (`context.submitScore`) and, from Phase 27, forwards structured
 * engine facts for Kimchi's live commentary.
 */
export const petKimchiMiniGame: MiniGameDefinition = {
  id: "pet-kimchi",
  title: "Pet Kimchi",
  subtitle: "Escalating Arrow Sequences · 3 Hearts · Kimchi Attacks",
  presentation: "2d-overlay",
  mobileSupported: true,
  mount(context): MiniGameInstance {
    // Track any engine ticks while mounted so tests can confirm 3D rendering stays paused.
    let engineTicks = 0;
    context.overlayRoot.dataset.engineTicks = "0";
    const removeEngineProbe = context.engine.add(() => {
      engineTicks += 1;
      context.overlayRoot.dataset.engineTicks = String(engineTicks);
    });

    let disposed = false;
    let runStartedAt = 0;
    let roundsCleared = 0;
    let hearts = 3;
    const elapsedMs = (): number =>
      runStartedAt > 0 ? Math.max(0, Math.round(performance.now() - runStartedAt)) : 0;
    const emit = (event: MiniGameEvent): void => {
      context.events?.emit(event);
    };

    const view = new PetKimchiView({
      container: context.overlayRoot,
      exitLabel: context.exitLabel,
      surface: "overlay",
      onEngineEvent: (event) => {
        if (disposed) return;
        switch (event.type) {
          case "started":
            runStartedAt = performance.now();
            roundsCleared = 0;
            emit({ type: "run-start", gameId: "pet-kimchi", atMs: 0 });
            break;
          case "step":
            emit({
              type: "progress",
              gameId: "pet-kimchi",
              atMs: elapsedMs(),
              label: "rounds",
              current: roundsCleared,
              elapsedMs: elapsedMs(),
              hearts,
            });
            break;
          case "round-cleared":
            roundsCleared = event.roundsCleared;
            emit({
              type: "round-cleared",
              gameId: "pet-kimchi",
              atMs: elapsedMs(),
              points: event.points,
              streak: event.streak,
              multiplier: event.multiplier,
              tier: event.tier,
              roundsCleared: event.roundsCleared,
            });
            break;
          case "attack":
            hearts = event.heartsRemaining;
            emit({
              type: "heart-lost",
              gameId: "pet-kimchi",
              atMs: elapsedMs(),
              hearts: event.heartsRemaining,
              reason: event.reason,
            });
            break;
          case "gameover":
            emit({
              type: "game-over",
              gameId: "pet-kimchi",
              atMs: elapsedMs(),
              score: event.score,
              meta: {
                roundsCleared: event.roundsCleared,
                bestStreak: event.bestStreak,
              },
            });
            break;
          case "round-dealt":
            emit({
              type: "progress",
              gameId: "pet-kimchi",
              atMs: elapsedMs(),
              label: "rounds",
              current: roundsCleared,
              elapsedMs: elapsedMs(),
              hearts,
            });
            break;
        }
      },
      onSnapshot: (snapshot) => {
        if (disposed) return;
        hearts = snapshot.hearts;
        emit({
          type: "progress",
          gameId: "pet-kimchi",
          atMs: elapsedMs(),
          label: "rounds",
          current: snapshot.roundsCleared,
          elapsedMs: elapsedMs(),
          hearts: snapshot.hearts,
          streak: snapshot.streak,
          multiplier: snapshot.multiplier,
        });
      },
      onPauseChange: (paused) => {
        if (disposed) return;
        emit({
          type: paused ? "paused" : "resumed",
          gameId: "pet-kimchi",
          atMs: elapsedMs(),
        });
      },
      onRunComplete: async (summary) => {
        const result: MiniGameRunResult = {
          gameId: "pet-kimchi",
          score: summary.score,
          meta: {
            roundsCleared: summary.roundsCleared,
            bestStreak: summary.bestStreak,
          },
          completed: true,
        };
        await context.submitScore(result);
        return {
          text: `已送出成績 · ${summary.score} 分`,
          tone: "ok",
        };
      },
      onExit: () => {
        context.requestExit();
      },
    });

    return {
      start() {
        if (!disposed) view.start();
      },
      pause() {
        if (!disposed) view.pause();
      },
      resume() {
        if (!disposed) view.resume();
      },
      setNarration(active: boolean) {
        if (!disposed) view.setNarration(active);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        removeEngineProbe();
        delete context.overlayRoot.dataset.engineTicks;
        view.dispose();
      },
    };
  },
};
