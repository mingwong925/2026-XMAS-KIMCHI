import "./games/pet-kimchi/styles.css";
import "./games/racing/styles.css";
import "./sandbox.css";
import { Engine } from "./engine/Engine";
import { resolveQuality } from "./engine/quality";
import { createMiniGameRegistry } from "./games/registry";
import type { MiniGameId, MiniGameInstance } from "./games/types";

const games = createMiniGameRegistry();
const app = document.querySelector<HTMLElement>("#app")!;
const overlay = document.querySelector<HTMLElement>("#minigame-overlay")!;
const menu = document.querySelector<HTMLElement>(".sb-launcher")!;
const errorBox = document.querySelector<HTMLElement>(".sb-error")!;
const title = document.title;
let instance: MiniGameInstance | undefined;
let engine: Engine | undefined;

function renderRoute() {
  instance?.dispose();
  instance = undefined;
  engine?.dispose();
  engine = undefined;
  app.replaceChildren();
  overlay.replaceChildren();
  delete document.body.dataset.minigame;
  delete document.body.dataset.quality;
  menu.hidden = false;
  errorBox.hidden = true;
  document.title = title;

  const params = new URLSearchParams(location.search);
  const id = params.get("game");
  if (id !== "can-dash" && id !== "pet-kimchi") return;
  const game = games.get(id)!;
  if (params.get("touch") === "1") document.body.dataset.touch = "1";
  else delete document.body.dataset.touch;
  const stage = document.createElement("div");
  stage.className = "minigame-stage";
  stage.dataset.minigameId = id;
  overlay.append(stage);
  document.body.dataset.minigame = id;
  menu.hidden = true;
  document.title = `${game.title} · ${title}`;
  try {
    if (game.presentation === "3d-world") {
      const canvas = document.createElement("canvas");
      canvas.id = "viewport";
      canvas.tabIndex = 0;
      canvas.setAttribute("aria-label", game.title);
      app.append(canvas);
      const quality = resolveQuality({
        search: "",
        devicePixelRatio: window.devicePixelRatio,
        coarsePointer: matchMedia("(pointer: coarse)").matches,
        deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      });
      document.body.dataset.quality = quality.tier;
      engine = new Engine({ canvas, quality });
      engine.controls.enabled = false;
    }
    instance = game.mount({
      // The 2D game owns its animation loop and never needs a WebGL context.
      engine: engine ?? ({ add: () => () => undefined } as unknown as Engine),
      overlayRoot: stage,
      exitLabel: "返回遊戲選單",
      requestExit: () => navigate(null),
      submitScore: async ({ score }) => ({ text: `本次得分：${score} 分` }),
      markShadowsDirty: () => {
        if (engine) engine.renderer.shadowMap.needsUpdate = true;
      },
    });
    if (engine) {
      engine.renderer.shadowMap.needsUpdate = true;
      engine.start();
    }
    instance.start();
  } catch (error) {
    console.error(`Cannot start ${id}`, error);
    history.replaceState(null, "", "/");
    renderRoute();
    errorBox.textContent = `未能開啟 ${game.title}，請重新載入或改用其他瀏覽器。`;
    errorBox.hidden = false;
  }
}

function navigate(id: MiniGameId | null) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("game", id);
  else url.searchParams.delete("game");
  history.pushState(null, "", url);
  renderRoute();
}

for (const { id } of games.list()) {
  document.getElementById(id)!.addEventListener("click", () => navigate(id));
}
window.addEventListener("popstate", renderRoute);
renderRoute();
