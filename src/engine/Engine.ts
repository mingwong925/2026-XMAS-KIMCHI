import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { QualitySettings } from "./quality";

/**
 * Called once per rendered frame, after the clock advances and before the
 * frame is drawn. `delta` is seconds since the previous frame, `elapsed` is
 * total seconds since the engine started.
 */
export type Updatable = (delta: number, elapsed: number) => void;

export interface EngineOptions {
  /** Canvas the renderer draws into. Its parent element is treated as the viewport. */
  canvas: HTMLCanvasElement;
  /** Enable MSAA. Disable only for measurable performance wins. */
  antialias?: boolean;
  /** Render quality settings resolved at boot (Phase 19 D7). */
  quality?: QualitySettings;
}

/**
 * Owns the renderer, scene, camera, controls and the animation loop.
 *
 * The engine is deliberately unaware of *what* is in the world: `World` (or any
 * other module) registers `Updatable` callbacks and adds objects to `scene`.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  private readonly container: HTMLElement;
  private readonly timer = new THREE.Timer();
  private readonly updatables = new Set<Updatable>();
  private readonly beforePresent = new Set<() => void>();
  private presenter?: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void;
  private readonly resizeObserver: ResizeObserver;
  private readonly onVisualViewportResize?: () => void;
  private readonly environment: THREE.WebGLRenderTarget;
  private frameHandle: number | null = null;
  private disposed = false;

  constructor({ canvas, antialias, quality }: EngineOptions) {
    this.container = canvas.parentElement ?? document.body;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: antialias ?? quality?.antialias ?? true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality?.maxPixelRatio ?? 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.03;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdce3df);
    const environmentGenerator = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.environment = environmentGenerator.fromScene(room, 0.04);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.3;
    room.dispose();
    environmentGenerator.dispose();

    this.camera = new THREE.PerspectiveCamera(72, 1, 0.04, 150);
    this.camera.position.set(-1.25, 1.85, 4.75);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.target.set(0.15, 1.32, -1.45);
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 60;
    this.controls.minPolarAngle = 0.12;
    // Stop the camera dropping below the ground plane.
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.update();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    if (window.visualViewport) {
      this.onVisualViewportResize = () => this.resize();
      window.visualViewport.addEventListener("resize", this.onVisualViewportResize);
    }
    this.resize();
    this.timer.connect(document);
  }

  /** Register a per-frame callback. Returns an unsubscribe function. */
  add(updatable: Updatable): () => void {
    this.updatables.add(updatable);
    return () => {
      this.updatables.delete(updatable);
    };
  }

  start(): void {
    if (this.frameHandle !== null || this.disposed) return;
    this.timer.reset();
    const tick = (): void => {
      this.frameHandle = requestAnimationFrame(tick);
      this.timer.update();
      const delta = this.timer.getDelta();
      for (const updatable of this.updatables) {
        updatable(delta, this.timer.getElapsed());
      }
      if (this.controls.enabled) this.controls.update();
      this.camera.updateMatrixWorld();
      for (const callback of this.beforePresent) callback();
      if (this.presenter) this.presenter(this.scene, this.camera);
      else this.renderer.render(this.scene, this.camera);
    };
    this.frameHandle = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.frameHandle === null) return;
    cancelAnimationFrame(this.frameHandle);
    this.frameHandle = null;
  }

  /** Final desired camera, after controls. A presenter never mutates this camera. */
  addBeforePresent(callback: () => void): () => void {
    this.beforePresent.add(callback);
    return () => { this.beforePresent.delete(callback); };
  }

  setPresenter(presenter?: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void): void {
    this.presenter = presenter;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.updatables.clear();
    this.beforePresent.clear();
    this.presenter = undefined;
    this.resizeObserver.disconnect();
    if (this.onVisualViewportResize && window.visualViewport) {
      window.visualViewport.removeEventListener("resize", this.onVisualViewportResize);
    }
    this.controls.dispose();
    this.timer.dispose();
    this.environment.dispose();
    this.renderer.dispose();
  }

  private resize(): void {
    const width = this.container.clientWidth || window.visualViewport?.width || window.innerWidth;
    const height = this.container.clientHeight || window.visualViewport?.height || window.innerHeight;
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    // `false` leaves canvas CSS sizing to the stylesheet.
    this.renderer.setSize(width, height, false);
  }
}
