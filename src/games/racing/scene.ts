import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  buildTrackCurve,
  CAR_COLLISION_HEIGHT,
  CAR_HALF_LENGTH,
  CAR_HALF_WIDTH,
  CAR_TARGET_LENGTH,
  CHASE_CAMERA_BOOM,
  CHASE_CAMERA_HEIGHT,
  COIN_GOAL,
  ColliderGrid,
  computeChaseCamera,
  CURB_RED,
  DASH_PANEL_LENGTH,
  DASH_PANEL_WIDTH,
  FLAT_CHAIR_COLLISION_SCALE,
  getRoadWidthAtProgress,
  HOP_HEIGHT,
  MINI_SCALE,
  ROAD_WIDTH,
  ROAD_Y,
  TRACK_SAMPLES,
  WALL_COLLISION_NAMES,
  type CameraBlocker,
  type CameraEffects,
  type DriftTier,
  type DriveState,
  type RocketStartGrade,
  type TrackCircuit,
} from "./physics";
import { batchStaticTrack } from "./trackBatching";
import type { StaticTrackStats } from "./trackBatching";

export const CAN_DASH_ASSETS = {
  models: {
    track: "/games/can-dash/models/office-track-edited.glb",
    car: "/games/can-dash/models/car.glb",
    taiyaki: "/games/can-dash/models/taiyaki.glb",
    spectator: "/games/can-dash/models/kimchi-flag.glb",
  },
  audio: {
    bgm: "/games/can-dash/audio/rice_bgm.mp3",
    skid: "/games/can-dash/audio/car-skid.m4a",
    pickup: "/games/can-dash/audio/bling.m4a",
  },
  buttons: {
    up: "/games/can-dash/buttons/up.svg",
    down: "/games/can-dash/buttons/down.svg",
    left: "/games/can-dash/buttons/left.svg",
    right: "/games/can-dash/buttons/right.svg",
    drift: "/games/can-dash/buttons/drift.svg",
    pause: "/games/can-dash/buttons/pause.svg",
    musicOn: "/games/can-dash/buttons/music-on.svg",
    musicOff: "/games/can-dash/buttons/music-off.svg",
  },
} as const;

const HIDDEN_TRACK_NODE_NAMES = new Set([
  "Mesh_229",
  "Corridor leakage · toilet doors",
  "Corridor_leakage_·_toilet_doors",
  "Deep dungeon · burst water pipeline",
  "Deep_dungeon_·_burst_water_pipeline",
  "Treasure chest · kit and dungeon key",
  "Treasure_chest_·_kit_and_dungeon_key",
  "Loose stool.002",
  "Loose_stool002",
  "Workstations / lived-in objects / Office / steel / 68_62",
  "Workstations__lived-in_objects__Office__steel__68_62",
  "Workstations / lived-in objects / Office / steel / 68_63",
  "Workstations__lived-in_objects__Office__steel__68_63",
  "Workstations / lived-in objects / Office / steel / 68_64",
  "Workstations__lived-in_objects__Office__steel__68_64",
  "Workstations / lived-in objects / Office / steel / 68_65",
  "Workstations__lived-in_objects__Office__steel__68_65",
]);

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const BASE_CAMERA_FOV = 46;
const BOOST_CAMERA_FOV_DELTA = 6;
const REDUCED_MOTION_FOV_DELTA = 3;
const BASE_BOOM_DISTANCE = CHASE_CAMERA_BOOM;
const RC_VFX_SCALE = 0.58;
const SPARKS_PER_TIER = 6;
const SMOKE_POOL_SIZE = 16;
const EMBERS_PER_PALETTE = 4;
const IGNITION_SURGE_DURATION = 0.14;

const SPARK_TIER_COLORS = ["#eef4ff", "#38c8ff", "#ff9421", "#d85cff"] as const;
const EMBER_PALETTE_COLORS = ["#5ef4ff", "#ffbe3b", "#ff68f0"] as const;

const EXHAUST_VERTEX_SHADER = `
uniform float uTime;
uniform float uIntensity;
uniform float uReducedMotion;
varying vec2 vUv;
varying vec3 vNormalView;

void main() {
  vUv = uv;
  vNormalView = normalize(normalMatrix * normal);
  vec3 displaced = position;
  float motionMask = 1.0 - step(0.5, uReducedMotion);
  float ripple = sin(uv.y * 14.0 - uTime * 28.0 + uv.x * 6.2831853) * uv.y * uIntensity * 0.006 * motionMask;
  displaced += normal * ripple;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
}
`;

const EXHAUST_FRAGMENT_SHADER = `
uniform float uTime;
uniform float uIntensity;
uniform float uScrollSpeed;
uniform float uReducedMotion;
uniform float uBoostGain;
uniform vec3 uCoreColor;
uniform vec3 uMidColor;
uniform vec3 uTipColor;
varying vec2 vUv;
varying vec3 vNormalView;

void main() {
  float animTime = uTime * (1.0 - step(0.5, uReducedMotion));
  float flow = vUv.y * 5.0 - animTime * uScrollSpeed;
  float flickerA = 0.5 + 0.5 * sin(flow * 3.1 + sin(vUv.x * 12.56637 + animTime * 9.0) * 0.8);
  float flickerB = 0.5 + 0.5 * cos(flow * 6.3 - vUv.x * 18.84956 + animTime * 14.0);
  float flicker = mix(0.78, 1.2, flickerA * 0.65 + flickerB * 0.35);

  float fresnel = pow(clamp(abs(dot(normalize(vNormalView), vec3(0.0, 0.0, 1.0))), 0.0, 1.0), 0.65);
  float rootFade = smoothstep(0.0, 0.12, vUv.y);
  float tipFade = smoothstep(1.0, 0.18, vUv.y);
  float edgeAlpha = fresnel * rootFade * tipFade;

  float heat = clamp(vUv.y + (0.5 - flickerA) * 0.16, 0.0, 1.0);
  vec3 col = mix(uCoreColor, uMidColor, smoothstep(0.06, 0.45, heat));
  col = mix(col, uTipColor, smoothstep(0.45, 0.92, heat));

  float alpha = clamp(edgeAlpha * flicker * uIntensity, 0.0, 1.0);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col * uBoostGain * (1.0 + 0.45 * (1.0 - vUv.y)), alpha);
  #include <colorspace_fragment>
}
`;

function createExhaustPlumeGeometry(): THREE.LatheGeometry {
  const profile = [
    new THREE.Vector2(0.004, 0.0),
    new THREE.Vector2(0.02, 0.06),
    new THREE.Vector2(0.03, 0.22),
    new THREE.Vector2(0.028, 0.42),
    new THREE.Vector2(0.022, 0.62),
    new THREE.Vector2(0.014, 0.78),
    new THREE.Vector2(0.007, 0.91),
    new THREE.Vector2(0.002, 1.0),
  ];
  const geometry = new THREE.LatheGeometry(profile, 12);
  geometry.rotateX(Math.PI / 2);
  return geometry;
}

function createExhaustShaderMaterial(scrollSpeed: number, boostGain: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uScrollSpeed: { value: scrollSpeed },
      uReducedMotion: { value: 0 },
      uBoostGain: { value: boostGain },
      uCoreColor: { value: new THREE.Color("#fffde6") },
      uMidColor: { value: new THREE.Color("#ffe14d") },
      uTipColor: { value: new THREE.Color("#ff7a1f") },
    },
    vertexShader: EXHAUST_VERTEX_SHADER,
    fragmentShader: EXHAUST_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

function createExhaustGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    grad.addColorStop(0.45, "rgba(255, 255, 255, 0.45)");
    grad.addColorStop(1, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface CoinItem {
  readonly mesh: THREE.Object3D;
  readonly baseY: number;
  phase: number;
  collected: boolean;
}

interface PooledParticle {
  readonly mesh: THREE.Mesh;
  readonly velocity: THREE.Vector3;
  active: boolean;
  age: number;
  duration: number;
  peakScale: number;
}

export interface CanDashSceneOptions {
  readonly maxAnisotropy?: number;
  readonly aspect?: number;
  readonly urls?: Partial<typeof CAN_DASH_ASSETS.models>;
  readonly onTrackProgress?: (percent: number) => void;
  readonly onAssetReady?: (asset: "track" | "car" | "coins") => void;
  readonly onLoadError?: (title: string, message: string, error: unknown) => void;
}

export interface VisualUpdateOptions {
  readonly finalStretch: boolean;
  readonly active: boolean;
  readonly countdownActive: boolean;
  readonly paused: boolean;
  readonly finished: boolean;
  readonly isDrifting: boolean;
  readonly reducedMotion: boolean;
  readonly countdownRevGrade?: RocketStartGrade;
  readonly wallHitTriggered?: boolean;
}

interface CollectedResources {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
  instancedMeshes: Set<THREE.InstancedMesh>;
}

function collectObjectResources(root: THREE.Object3D, into: CollectedResources): void {
  root.traverse((node) => {
    if (node instanceof THREE.InstancedMesh) {
      into.instancedMeshes.add(node);
    }
    const maybeMesh = node as {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (maybeMesh.geometry) {
      into.geometries.add(maybeMesh.geometry);
    }
    if (maybeMesh.material) {
      const list = Array.isArray(maybeMesh.material) ? maybeMesh.material : [maybeMesh.material];
      for (const material of list) {
        if (!material) continue;
        into.materials.add(material);
        for (const value of Object.values(material)) {
          if (value && typeof value === "object" && "isTexture" in value && (value as THREE.Texture).isTexture) {
            into.textures.add(value as THREE.Texture);
          }
        }
      }
    }
  });
}

function disposeObjectTree(root: THREE.Object3D): void {
  const resources: CollectedResources = {
    geometries: new Set(),
    materials: new Set(),
    textures: new Set(),
    instancedMeshes: new Set(),
  };
  collectObjectResources(root, resources);
  for (const instanced of resources.instancedMeshes) instanced.dispose();
  for (const texture of resources.textures) texture.dispose();
  for (const material of resources.materials) material.dispose();
  for (const geometry of resources.geometries) geometry.dispose();
}

function hasAncestorName(object: THREE.Object3D, names: readonly string[]): boolean {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    const name = current.name.toLowerCase();
    if (names.some((part) => name.includes(part))) return true;
  }
  return false;
}

export class CanDashScene {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly world = new THREE.Group();
  readonly circuit: TrackCircuit;
  readonly colliderGrid = new ColliderGrid();
  readonly cameraBlockers: CameraBlocker[] = [];
  readonly car = new THREE.Group();

  private readonly maxAnisotropy: number;
  private readonly urls: typeof CAN_DASH_ASSETS.models;
  private flagMixer: THREE.AnimationMixer | null = null;
  private readonly gateSign = new THREE.CanvasTexture(document.createElement("canvas"));
  private readonly fairyLights = [0, 1].map(() => new THREE.MeshBasicMaterial({
    color: "#ffdf94", toneMapped: false,
  }));
  private lightTime = 0;
  private readonly warmWhite = new THREE.Color("#fff9dc");
  private readonly options: CanDashSceneOptions;
  private readonly wheelMeshes: THREE.Mesh[] = [];
  private readonly coins: CoinItem[] = [];
  private readonly dashPanelMeshes: THREE.Mesh[] = [];
  private readonly fxGroup = new THREE.Group();
  private readonly sparkPools: readonly [
    PooledParticle[],
    PooledParticle[],
    PooledParticle[],
    PooledParticle[],
  ] = [[], [], [], []];
  private readonly sparkCursors: [number, number, number, number] = [0, 0, 0, 0];
  private readonly smokePool: PooledParticle[] = [];
  private readonly emberPools: readonly [PooledParticle[], PooledParticle[], PooledParticle[]] = [[], [], []];
  private readonly emberCursors: [number, number, number] = [0, 0, 0];

  private readonly smokeGeometry = new THREE.SphereGeometry(0.034, 8, 6);
  private readonly sparkGeometry = new THREE.OctahedronGeometry(0.017, 0);
  private readonly emberGeometry: THREE.OctahedronGeometry;
  private readonly exhaustGeometry: THREE.LatheGeometry;
  private readonly exhaustGlowGeometry: THREE.PlaneGeometry;
  private readonly smokeMaterial = new THREE.MeshBasicMaterial({
    color: "#dce5e3",
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  private readonly sparkMaterials: readonly [
    THREE.MeshBasicMaterial,
    THREE.MeshBasicMaterial,
    THREE.MeshBasicMaterial,
    THREE.MeshBasicMaterial,
  ];
  private readonly emberMaterials: readonly [
    THREE.MeshBasicMaterial,
    THREE.MeshBasicMaterial,
    THREE.MeshBasicMaterial,
  ];
  private readonly exhaustOuterMaterial: THREE.ShaderMaterial;
  private readonly exhaustCoreMaterial: THREE.ShaderMaterial;
  private readonly exhaustGlowTexture: THREE.CanvasTexture;
  private readonly exhaustGlowMaterial: THREE.MeshBasicMaterial;
  private readonly exhaustGroup = new THREE.Group();
  private readonly exhaustOuterMeshes: readonly [THREE.Mesh, THREE.Mesh];
  private readonly exhaustCoreMeshes: readonly [THREE.Mesh, THREE.Mesh];
  private readonly exhaustGlowMesh: THREE.Mesh;
  private readonly exhaustCoreColor = new THREE.Color("#fffde6");
  private readonly exhaustMidColor = new THREE.Color("#ffe14d");
  private readonly exhaustTipColor = new THREE.Color("#ff7a1f");
  private readonly exhaustWhiteColor = new THREE.Color("#ffffff");
  private dashPanelTexture: THREE.CanvasTexture | null = null;
  private readonly cameraTarget = new THREE.Vector3();

  private _trackReady = false;
  private _carReady = false;
  private _coinsReady = false;
  private _trackBatchStats: StaticTrackStats | null = null;
  private _boostVisualAlpha = 0;
  private smokeCursor = 0;
  private driftParticleTimer = 0;
  private emberTimer = 0;
  private emberSide = 1;
  private lastBoostEmberPalette: 0 | 1 | 2 = 1;
  private lastPlumeLength = 0.18;
  private boostIgnitionTimer = 0;
  private wasBoostActive = false;
  private enginePhase = 0;
  private fxTime = 0;
  private boostAlpha = 0;
  private driftCamDir = 0;
  private smoothBoomDistance = BASE_BOOM_DISTANCE;
  private disposed = false;

  constructor(options: CanDashSceneOptions = {}) {
    this.options = options;
    this.maxAnisotropy = Math.max(1, options.maxAnisotropy ?? 4);
    this.urls = {
      track: options.urls?.track ?? CAN_DASH_ASSETS.models.track,
      car: options.urls?.car ?? CAN_DASH_ASSETS.models.car,
      taiyaki: options.urls?.taiyaki ?? CAN_DASH_ASSETS.models.taiyaki,
      spectator: options.urls?.spectator ?? CAN_DASH_ASSETS.models.spectator,
    };

    this.sparkMaterials = [
      new THREE.MeshBasicMaterial({ color: SPARK_TIER_COLORS[0], transparent: true, opacity: 0.9, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: SPARK_TIER_COLORS[1], transparent: true, opacity: 0.94, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: SPARK_TIER_COLORS[2], transparent: true, opacity: 0.96, depthWrite: false }),
      new THREE.MeshBasicMaterial({ color: SPARK_TIER_COLORS[3], transparent: true, opacity: 0.98, depthWrite: false }),
    ];

    this.emberGeometry = new THREE.OctahedronGeometry(0.011, 0);
    this.emberGeometry.scale(0.6, 0.6, 2.4);
    this.emberMaterials = [
      new THREE.MeshBasicMaterial({
        color: EMBER_PALETTE_COLORS[0],
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      new THREE.MeshBasicMaterial({
        color: EMBER_PALETTE_COLORS[1],
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      new THREE.MeshBasicMaterial({
        color: EMBER_PALETTE_COLORS[2],
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ];

    this.exhaustGeometry = createExhaustPlumeGeometry();
    this.exhaustOuterMaterial = createExhaustShaderMaterial(9.0, 1.15);
    this.exhaustCoreMaterial = createExhaustShaderMaterial(15.0, 1.45);
    this.exhaustGlowGeometry = new THREE.PlaneGeometry(0.24, 0.34);
    this.exhaustGlowGeometry.rotateX(-Math.PI / 2);
    this.exhaustGlowTexture = createExhaustGlowTexture();
    this.exhaustGlowMaterial = new THREE.MeshBasicMaterial({
      map: this.exhaustGlowTexture,
      color: "#ffe14d",
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const leftOuter = new THREE.Mesh(this.exhaustGeometry, this.exhaustOuterMaterial);
    const rightOuter = new THREE.Mesh(this.exhaustGeometry, this.exhaustOuterMaterial);
    const leftCore = new THREE.Mesh(this.exhaustGeometry, this.exhaustCoreMaterial);
    const rightCore = new THREE.Mesh(this.exhaustGeometry, this.exhaustCoreMaterial);
    leftOuter.position.set(-0.036, 0.048, 0.138);
    rightOuter.position.set(0.036, 0.048, 0.138);
    leftOuter.rotation.y = -0.07;
    rightOuter.rotation.y = 0.07;
    leftOuter.renderOrder = 4;
    rightOuter.renderOrder = 4;

    leftCore.position.set(-0.036, 0.048, 0.138);
    rightCore.position.set(0.036, 0.048, 0.138);
    leftCore.rotation.y = -0.07;
    rightCore.rotation.y = 0.07;
    leftCore.renderOrder = 5;
    rightCore.renderOrder = 5;

    this.exhaustOuterMeshes = [leftOuter, rightOuter];
    this.exhaustCoreMeshes = [leftCore, rightCore];

    this.exhaustGlowMesh = new THREE.Mesh(this.exhaustGlowGeometry, this.exhaustGlowMaterial);
    this.exhaustGlowMesh.position.set(0, 0.008, 0.22);
    this.exhaustGlowMesh.renderOrder = 3;

    this.exhaustGroup.add(leftOuter, rightOuter, leftCore, rightCore, this.exhaustGlowMesh);
    this.exhaustGroup.scale.setScalar(RC_VFX_SCALE);
    this.exhaustGroup.visible = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#8bd6ff");
    this.scene.fog = new THREE.Fog("#bde7ff", 25, 83);

    const aspect = options.aspect && options.aspect > 0 ? options.aspect : 16 / 9;
    this.camera = new THREE.PerspectiveCamera(BASE_CAMERA_FOV, aspect, 0.03, 220);
    this.camera.position.set(-7, 5, 15);

    this.scene.add(new THREE.HemisphereLight(0xfff8e5, 0x80b4f2, 1.9));
    const keyLight = new THREE.DirectionalLight(0xfff2d7, 2.3);
    keyLight.position.set(-14, 24, 10);
    keyLight.castShadow = false;
    this.scene.add(keyLight);

    this.scene.add(this.world);
    this.world.add(this.car);
    this.world.add(this.fxGroup);
    this.car.add(this.exhaustGroup);

    this.initFxPool();

    this.circuit = buildTrackCurve();
    this.makeRibbon();
    this.makeDashPanels();
    this.makeBendBarriers();
    this.makeStartLine();
    this.placeChristmasDisplays();

    this.car.position.set(this.circuit.startPoint.x, ROAD_Y + 0.02, this.circuit.startPoint.z);
    this.car.rotation.y = this.circuit.startYaw;
    this.updateCamera(this.car.position, this.circuit.startYaw, 0, 0);
  }

  get trackReady(): boolean {
    return this._trackReady;
  }

  get carReady(): boolean {
    return this._carReady;
  }

  get coinsReady(): boolean {
    return this._coinsReady;
  }

  get allAssetsReady(): boolean {
    return this._trackReady && this._carReady && this._coinsReady && this.coins.length === COIN_GOAL;
  }

  get coinCount(): number {
    return this.coins.length;
  }

  get dashPanelCount(): number {
    return this.dashPanelMeshes.length;
  }

  /** Flattening summary for the loaded static track (`null` until it loads). */
  get trackBatchStats(): StaticTrackStats | null {
    return this._trackBatchStats;
  }

  /** Smoothed twin-jet boost flame envelope (`0..1`). */
  get boostVisualAlpha(): number {
    return this._boostVisualAlpha;
  }

  syncAspect(aspect: number): void {
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    if (Math.abs(this.camera.aspect - aspect) <= 1e-4) return;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  async loadAssets(): Promise<boolean> {
    if (this.disposed) return false;
    const loader = new GLTFLoader();
    let failed = false;

    const loadOne = (
      url: string,
      onProgress?: (event: ProgressEvent<EventTarget>) => void,
    ): Promise<GLTF | null> =>
      new Promise((resolve, reject) => {
        loader.load(
          url,
          (gltf) => {
            if (this.disposed) {
              disposeObjectTree(gltf.scene);
              resolve(null);
              return;
            }
            resolve(gltf);
          },
          onProgress,
          (error) => reject(error),
        );
      });

    const reportError = (title: string, message: string, error: unknown): void => {
      if (this.disposed || failed) return;
      failed = true;
      this.options.onLoadError?.(title, message, error);
    };

    const tasks: Promise<void>[] = [];

    if (!this.world.getObjectByName("KimchiSpectator")) {
      tasks.push(
        loadOne(this.urls.spectator).then((gltf) => {
          if (!gltf || this.disposed) return;
          const cat = gltf.scene;
          cat.name = "KimchiSpectator";
          // Outside the right bend after snack two, facing the approaching kart.
          cat.scale.setScalar(0.8052);
          cat.position.set(-0.65, 0, 5.48);
          cat.rotation.y = Math.PI / 2 + 0.1;
          cat.traverse((mesh) => {
            if (!(mesh instanceof THREE.Mesh)) return;
            const fur = mesh.material;
            if (fur instanceof THREE.MeshStandardMaterial && fur.map) {
              fur.emissiveMap = fur.map;
              fur.emissive.copy(fur.color);
              fur.emissiveIntensity = 0.32;
            }
          });
          this.world.add(cat);
          // Soft contact shadow on the carpet without changing the shared lights.
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 64;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const shade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
            shade.addColorStop(0, "rgba(27, 19, 13, 0.42)");
            shade.addColorStop(1, "rgba(27, 19, 13, 0)");
            ctx.fillStyle = shade;
            ctx.fillRect(0, 0, 64, 64);
            const shadow = new THREE.Mesh(
              new THREE.PlaneGeometry(1.1, 0.8),
              new THREE.MeshBasicMaterial({
                map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
              }),
            );
            shadow.rotation.x = -Math.PI / 2;
            shadow.position.y = 0.006;
            cat.add(shadow);
          }
          const wave = THREE.AnimationClip.findByName(gltf.animations, "WaveFlag");
          if (!wave) {
            console.warn("Can Dash: KIMCHI 缺少 WaveFlag 動畫");
            return;
          }
          this.flagMixer = new THREE.AnimationMixer(cat);
          this.flagMixer.clipAction(wave).setLoop(THREE.LoopRepeat, Infinity).play();
          this.flagMixer.update(0);
        }, (error: unknown) => {
          if (!this.disposed) console.warn("Can Dash: KIMCHI 場邊模型載入失敗", error);
        }),
      );
    }

    if (!this._coinsReady) {
      tasks.push(
        loadOne(this.urls.taiyaki)
          .then((gltf) => {
            if (!gltf || this.disposed) return;
            this.makeCoins(gltf.scene);
            this._coinsReady = true;
            this.options.onAssetReady?.("coins");
          })
          .catch((error) => {
            reportError("零食載入失敗", "請重新載入零食模型。", error);
          }),
      );
    }

    if (!this._trackReady) {
      tasks.push(
        loadOne(this.urls.track, (event) => {
          if (this.disposed) return;
          if (event.total > 0) {
            const percent = Math.max(0, Math.min(100, Math.round((event.loaded / event.total) * 100)));
            this.options.onTrackProgress?.(percent);
          }
        })
          .then((gltf) => {
            if (!gltf || this.disposed) return;
            const box = gltf.scene.getObjectByName("Cube");
            if (box && (box as THREE.Mesh).isMesh) {
              box.position.x = 7.9;
              box.position.z = 3.23;
            }
            gltf.scene.traverse((object) => {
              if (HIDDEN_TRACK_NODE_NAMES.has(object.name)) {
                object.visible = false;
              }
            });
            // Colliders are derived from the authored hierarchy, before the
            // tree is flattened into instanced batches.
            this.buildColliders(gltf.scene);
            const batch = batchStaticTrack(gltf.scene);
            this.world.add(batch.object);
            this._trackBatchStats = batch.stats;
            this._trackReady = true;
            this.options.onTrackProgress?.(100);
            this.options.onAssetReady?.("track");
          })
          .catch((error) => {
            reportError("賽道載入失敗", "無法載入辦公室賽道模型，請重試載入。", error);
          }),
      );
    }

    if (!this._carReady) {
      tasks.push(
        loadOne(this.urls.car)
          .then((gltf) => {
            if (!gltf || this.disposed) return;
            try {
              this.prepareCarModel(gltf.scene);
              this._carReady = true;
              this.options.onAssetReady?.("car");
            } catch (error) {
              disposeObjectTree(gltf.scene);
              reportError("賽車模型載入失敗", "賽車模型無效或缺少車輛網格。", error);
            }
          })
          .catch((error) => {
            reportError("賽車模型載入失敗", "無法載入賽車模型，請重試載入。", error);
          }),
      );
    }

    await Promise.all(tasks);
    return !this.disposed && !failed && this.allAssetsReady;
  }

  resetVisuals(state: DriveState): void {
    this.car.position.set(state.position.x, state.position.y + state.hopHeight, state.position.z);
    this.car.rotation.set(0, state.yaw, 0);
    this.car.scale.set(1, 1, 1);
    this.exhaustGroup.visible = false;
    this.exhaustGlowMaterial.opacity = 0;
    this._boostVisualAlpha = 0;
    this.boostIgnitionTimer = 0;
    this.wasBoostActive = false;
    this.driftParticleTimer = 0;
    this.emberTimer = 0;
    this.emberSide = 1;
    this.enginePhase = 0;
    this.fxTime = 0;
    this.gateSign.offset.x = 0;
    this.lightTime = 0;
    this.boostAlpha = 0;
    this.driftCamDir = 0;
    this.smoothBoomDistance = BASE_BOOM_DISTANCE;
    this.clearFxPool();

    if (this.camera.fov !== BASE_CAMERA_FOV) {
      this.camera.fov = BASE_CAMERA_FOV;
      this.camera.updateProjectionMatrix();
    }

    for (let i = 0; i < this.coins.length; i++) {
      const coin = this.coins[i]!;
      coin.collected = false;
      coin.phase = i * 0.55;
      coin.mesh.visible = true;
      coin.mesh.position.y = coin.baseY;
    }

    this.updateCamera(state.position, state.yaw, state.speed, state.lateralSpeed);
  }

  updateVisuals(delta: number, state: DriveState, options: VisualUpdateOptions): void {
    this.gateSign.offset.x = options.finalStretch || options.finished ? 0.5 : 0;
    if (!options.paused && !options.reducedMotion) this.lightTime += delta;
    const pulse = options.reducedMotion ? 0 : Math.sin(this.lightTime * 2.1) * 0.5;
    this.fairyLights.forEach((light, i) => {
      light.color.set("#ffc365").lerp(this.warmWhite, 0.5 + (i ? pulse : -pulse));
    });
    if (!options.paused && !options.reducedMotion) this.flagMixer?.update(delta);
    this.fxTime += delta;
    this.car.position.set(state.position.x, state.position.y + state.hopHeight, state.position.z);
    this.car.rotation.y = state.yaw;

    // Scroll flush Dash Panel chevrons smoothly forward along the circuit.
    if (this.dashPanelTexture && !options.paused && !options.reducedMotion) {
      this.dashPanelTexture.offset.y = (this.dashPanelTexture.offset.y - delta * 2.2) % 1;
    }

    // Tactile kart pitch/roll + single-bump chassis recoil on hard impacts (disabled under reducedMotion or finished).
    if (options.reducedMotion || options.finished) {
      this.car.rotation.x = 0;
      this.car.rotation.z = 0;
      this.car.scale.set(1, 1, 1);
    } else {
      const recoil = !options.paused ? THREE.MathUtils.clamp(state.wallHitRecoil, 0, 1) : 0;
      const basePitch = state.rescuing
        ? 0.08
        : state.hopHeight > 0.002
          ? 0.11 * Math.min(1.4, state.hopHeight / HOP_HEIGHT)
          : state.boostTimer > 0
            ? 0.045
            : 0;
      const targetPitch = basePitch - 0.09 * recoil;
      const targetRoll = options.isDrifting
        ? -state.driftDirection * 0.075
        : -state.steerValue * 0.032;
      this.car.rotation.x = THREE.MathUtils.damp(this.car.rotation.x, targetPitch, recoil > 0 ? 22 : 14, delta);
      this.car.rotation.z = THREE.MathUtils.damp(this.car.rotation.z, targetRoll, 12, delta);

      let targetScaleX = 1;
      if (this._carReady && !options.paused && (options.active || options.countdownActive)) {
        const revBoost = options.countdownActive && options.countdownRevGrade && options.countdownRevGrade !== "none" ? 6 : 0;
        this.enginePhase = (this.enginePhase + delta * (10 + Math.abs(state.speed) + revBoost)) % (Math.PI * 2);
        targetScaleX = 1 + 0.016 * (1 - Math.cos(this.enginePhase));
      }
      targetScaleX += 0.05 * recoil;
      const targetScaleZ = 1 - 0.07 * recoil;
      this.car.scale.x = THREE.MathUtils.damp(this.car.scale.x, targetScaleX, 22, delta);
      this.car.scale.z = THREE.MathUtils.damp(this.car.scale.z, targetScaleZ, 22, delta);
    }

    // One-shot pooled contact sparks on cooldown-gated hard wall impacts.
    if (options.wallHitTriggered && !options.paused && !options.finished) {
      this.emitWallImpactSparks(state.yaw);
    }

    // Stylized multi-layer twin-jet exhaust flames + additive road glow + pooled boost embers.
    this.updateExhaustVisual(delta, state, options);

    if (!options.paused && (options.active || (options.finished && state.speed > 0))) {
      for (const wheel of this.wheelMeshes) {
        wheel.rotation.x += state.speed * delta * 2.3;
      }
    }

    if (options.active && !options.paused && !options.finished) {
      if (options.isDrifting || state.boostTimer > 0 || state.speed > 1.2) {
        this.driftParticleTimer += delta;
        const interval = options.isDrifting ? 0.055 : state.boostTimer > 0 ? 0.075 : 0.24;
        if (this.driftParticleTimer >= interval) {
          this.driftParticleTimer %= interval;
          if (options.isDrifting) {
            this.emitDriftEffect(state.yaw, state.driftTier);
          } else if (state.boostTimer > 0) {
            const boostTier: DriftTier = state.boostOffRoadBypass
              ? 1
              : state.boostBonus >= 1.22
                ? 3
                : state.boostBonus >= 0.8
                  ? 2
                  : 1;
            this.spawnSpark(0, state.yaw, boostTier);
          } else {
            this.spawnSmoke(0, state.yaw, false);
          }
        }
      } else {
        this.driftParticleTimer = 0;
      }
    }

    this.updateFxPool(delta);

    // Smooth boost FOV kick (40° -> 49°, gentler 40° -> 44.5° under reducedMotion) & 100% steady chase camera.
    const boostTarget = state.boostTimer > 0 ? 1 : 0;
    const boostLambda = boostTarget > this.boostAlpha ? 14 : 6;
    this.boostAlpha = THREE.MathUtils.damp(this.boostAlpha, boostTarget, boostLambda, delta);
    if (this.boostAlpha < 0.002) this.boostAlpha = 0;

    const targetDriftCam = options.isDrifting ? state.driftDirection : 0;
    this.driftCamDir = THREE.MathUtils.damp(this.driftCamDir, targetDriftCam, 6, delta);

    const fovDelta = options.reducedMotion ? REDUCED_MOTION_FOV_DELTA : BOOST_CAMERA_FOV_DELTA;
    const targetFov = BASE_CAMERA_FOV + fovDelta * this.boostAlpha;
    if (Math.abs(this.camera.fov - targetFov) > 0.01) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    const cameraEffects: CameraEffects = {
      boostAlpha: this.boostAlpha,
      driftDirection: this.driftCamDir,
      shakeX: 0,
      shakeY: 0,
    };
    this.updateCamera(state.position, state.yaw, state.speed, state.lateralSpeed, cameraEffects, delta);
  }

  updateCoins(delta: number, carPosition: THREE.Vector3, canCollect: boolean): number {
    let collectedNow = 0;
    const radiusSq = (0.19 * MINI_SCALE) ** 2;
    const verticalThreshold = 0.28 * MINI_SCALE;

    for (const coin of this.coins) {
      if (coin.collected) continue;
      coin.phase += delta * 2.4;
      coin.mesh.rotation.y += delta * 2.2;
      coin.mesh.position.y = coin.baseY + Math.sin(coin.phase) * 0.015 * MINI_SCALE;
      if (!canCollect) continue;

      const dx = coin.mesh.position.x - carPosition.x;
      const dz = coin.mesh.position.z - carPosition.z;
      const dy = coin.mesh.position.y - (carPosition.y + 0.1 * MINI_SCALE);
      if (dx * dx + dz * dz < radiusSq && Math.abs(dy) < verticalThreshold) {
        coin.collected = true;
        coin.mesh.visible = false;
        collectedNow += 1;
      }
    }
    return collectedNow;
  }

  nextUncollectedCoinPosition(): THREE.Vector3 | null {
    const next = this.coins.find((coin) => !coin.collected);
    if (!next) return null;
    return new THREE.Vector3(next.mesh.position.x, ROAD_Y + 0.02, next.mesh.position.z);
  }

  gpuResourceCount(): { geometries: number; materials: number; textures: number } {
    const resources: CollectedResources = {
      geometries: new Set(),
      materials: new Set(),
      textures: new Set(),
      instancedMeshes: new Set(),
    };
    collectObjectResources(this.scene, resources);
    if (!this.disposed) {
      resources.geometries.add(this.smokeGeometry);
      resources.geometries.add(this.sparkGeometry);
      resources.geometries.add(this.emberGeometry);
      resources.geometries.add(this.exhaustGeometry);
      resources.geometries.add(this.exhaustGlowGeometry);
      resources.materials.add(this.smokeMaterial);
      resources.materials.add(this.exhaustOuterMaterial);
      resources.materials.add(this.exhaustCoreMaterial);
      resources.materials.add(this.exhaustGlowMaterial);
      for (const mat of this.sparkMaterials) resources.materials.add(mat);
      for (const mat of this.emberMaterials) resources.materials.add(mat);
      resources.textures.add(this.exhaustGlowTexture);
      if (this.dashPanelTexture) resources.textures.add(this.dashPanelTexture);
    }
    return {
      geometries: resources.geometries.size,
      materials: resources.materials.size,
      textures: resources.textures.size,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.clearFxPool();

    const resources: CollectedResources = {
      geometries: new Set<THREE.BufferGeometry>([
        this.smokeGeometry,
        this.sparkGeometry,
        this.emberGeometry,
        this.exhaustGeometry,
        this.exhaustGlowGeometry,
      ]),
      materials: new Set<THREE.Material>([
        this.smokeMaterial,
        this.exhaustOuterMaterial,
        this.exhaustCoreMaterial,
        this.exhaustGlowMaterial,
        ...this.sparkMaterials,
        ...this.emberMaterials,
      ]),
      textures: new Set<THREE.Texture>([this.exhaustGlowTexture]),
      instancedMeshes: new Set<THREE.InstancedMesh>(),
    };
    if (this.dashPanelTexture) {
      resources.textures.add(this.dashPanelTexture);
    }
    collectObjectResources(this.scene, resources);

    for (const instanced of resources.instancedMeshes) instanced.dispose();
    for (const texture of resources.textures) texture.dispose();
    for (const material of resources.materials) material.dispose();
    for (const geometry of resources.geometries) geometry.dispose();

    if (this.flagMixer) {
      this.flagMixer.stopAllAction();
      this.flagMixer.uncacheRoot(this.flagMixer.getRoot());
      this.flagMixer = null;
    }
    const skeletons = new Set<THREE.Skeleton>();
    this.world.getObjectByName("KimchiSpectator")?.traverse((node) => {
      if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
    });
    for (const skeleton of skeletons) skeleton.dispose();
    this.scene.clear();
    this.world.clear();
    this.car.clear();
    this.exhaustGroup.clear();
    this.fxGroup.clear();
    for (const pool of this.sparkPools) pool.length = 0;
    for (const pool of this.emberPools) pool.length = 0;
    this.smokePool.length = 0;
    this.dashPanelMeshes.length = 0;
    this.dashPanelTexture = null;
    this.wheelMeshes.length = 0;
    this.coins.length = 0;
    this.cameraBlockers.length = 0;
    this.colliderGrid.clear();
    this._boostVisualAlpha = 0;
  }

  private initFxPool(): void {
    for (let tier = 0; tier < 4; tier++) {
      const pool = this.sparkPools[tier]!;
      const material = this.sparkMaterials[tier]!;
      for (let i = 0; i < SPARKS_PER_TIER; i++) {
        const mesh = new THREE.Mesh(this.sparkGeometry, material);
        mesh.visible = false;
        this.fxGroup.add(mesh);
        pool.push({
          mesh,
          velocity: new THREE.Vector3(),
          active: false,
          age: 0,
          duration: 0.3,
          peakScale: 1,
        });
      }
    }
    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.smokeGeometry, this.smokeMaterial);
      mesh.visible = false;
      this.fxGroup.add(mesh);
      this.smokePool.push({
        mesh,
        velocity: new THREE.Vector3(),
        active: false,
        age: 0,
        duration: 0.65,
        peakScale: 1.8,
      });
    }
    for (let palette = 0; palette < 3; palette++) {
      const pool = this.emberPools[palette]!;
      const material = this.emberMaterials[palette]!;
      for (let i = 0; i < EMBERS_PER_PALETTE; i++) {
        const mesh = new THREE.Mesh(this.emberGeometry, material);
        mesh.visible = false;
        mesh.renderOrder = 4;
        this.fxGroup.add(mesh);
        pool.push({
          mesh,
          velocity: new THREE.Vector3(),
          active: false,
          age: 0,
          duration: 0.24,
          peakScale: 1.15,
        });
      }
    }
  }

  private updateExhaustVisual(delta: number, state: DriveState, options: VisualUpdateOptions): void {
    if (options.paused || options.finished) {
      this._boostVisualAlpha = 0;
      this.wasBoostActive = false;
      this.boostIgnitionTimer = 0;
      this.emberTimer = 0;
      this.exhaustGroup.visible = false;
      this.exhaustGlowMaterial.opacity = 0;
      return;
    }

    const boostActive = state.boostTimer > 0 && options.active;
    const revActive =
      options.countdownActive &&
      options.countdownRevGrade !== undefined &&
      options.countdownRevGrade !== "none";

    if (boostActive && !this.wasBoostActive) {
      this.boostIgnitionTimer = IGNITION_SURGE_DURATION;
    }
    this.wasBoostActive = boostActive;
    if (this.boostIgnitionTimer > 0) {
      this.boostIgnitionTimer = Math.max(0, this.boostIgnitionTimer - delta);
    }

    let targetAlpha = 0;
    if (boostActive) {
      targetAlpha = 1;
      if (state.boostOffRoadBypass) {
        this.exhaustCoreColor.set("#ffffff");
        this.exhaustMidColor.set("#4ff4ff");
        this.exhaustTipColor.set("#1b6cff");
        this.lastPlumeLength = 0.22;
        this.lastBoostEmberPalette = 0;
      } else if (state.boostBonus >= 1.22) {
        this.exhaustCoreColor.set("#fff4ff");
        this.exhaustMidColor.set("#ff52e8");
        this.exhaustTipColor.set("#8b2bff");
        this.lastPlumeLength = 0.24;
        this.lastBoostEmberPalette = 2;
      } else if (state.boostBonus >= 0.8) {
        this.exhaustCoreColor.set("#fffce0");
        this.exhaustMidColor.set("#ffbe2e");
        this.exhaustTipColor.set("#ff4a14");
        this.lastPlumeLength = 0.21;
        this.lastBoostEmberPalette = 1;
      } else {
        this.exhaustCoreColor.set("#fffde6");
        this.exhaustMidColor.set("#ffe14d");
        this.exhaustTipColor.set("#ff7a1f");
        this.lastPlumeLength = state.boostBonus >= 0.5 ? 0.18 : 0.16;
        this.lastBoostEmberPalette = 1;
      }
    } else if (revActive) {
      if (options.countdownRevGrade === "perfect") {
        targetAlpha = 0.78;
        this.exhaustCoreColor.set("#fff8db");
        this.exhaustMidColor.set("#ffd93b");
        this.exhaustTipColor.set("#ff7714");
        this.lastPlumeLength = 0.13;
      } else if (options.countdownRevGrade === "good") {
        targetAlpha = 0.62;
        this.exhaustCoreColor.set("#fff8db");
        this.exhaustMidColor.set("#46d6ff");
        this.exhaustTipColor.set("#1c6bff");
        this.lastPlumeLength = 0.1;
      } else {
        targetAlpha = 0.44;
        this.exhaustCoreColor.set("#fff8db");
        this.exhaustMidColor.set("#ff9c4a");
        this.exhaustTipColor.set("#ff551a");
        this.lastPlumeLength = 0.07;
      }
    }

    const alphaLambda = targetAlpha > this._boostVisualAlpha ? 22 : 9;
    this._boostVisualAlpha = THREE.MathUtils.damp(this._boostVisualAlpha, targetAlpha, alphaLambda, delta);
    if (this._boostVisualAlpha < 0.01 && targetAlpha === 0) {
      this._boostVisualAlpha = 0;
    }

    if (this._boostVisualAlpha <= 0.01) {
      this.exhaustGroup.visible = false;
      this.exhaustGlowMaterial.opacity = 0;
      this.emberTimer = 0;
      return;
    }

    this.exhaustGroup.visible = true;
    const sputter =
      revActive && !options.reducedMotion
        ? 0.8 + 0.24 * Math.sin(this.fxTime * 44) * Math.sin(this.fxTime * 19)
        : 1;
    const pulse = options.reducedMotion ? 1 : 0.94 + 0.1 * Math.sin(this.fxTime * 36);
    const surge =
      this.boostIgnitionTimer > 0 && !options.reducedMotion
        ? 1 + 0.28 * (this.boostIgnitionTimer / IGNITION_SURGE_DURATION)
        : 1;
    const intensity = Math.min(1.3, this._boostVisualAlpha * sputter * surge);

    const outerU = this.exhaustOuterMaterial.uniforms;
    outerU.uTime!.value = this.fxTime;
    outerU.uIntensity!.value = intensity;
    outerU.uReducedMotion!.value = options.reducedMotion ? 1 : 0;
    (outerU.uCoreColor!.value as THREE.Color).copy(this.exhaustCoreColor);
    (outerU.uMidColor!.value as THREE.Color).copy(this.exhaustMidColor);
    (outerU.uTipColor!.value as THREE.Color).copy(this.exhaustTipColor);

    const coreU = this.exhaustCoreMaterial.uniforms;
    coreU.uTime!.value = this.fxTime;
    coreU.uIntensity!.value = intensity;
    coreU.uReducedMotion!.value = options.reducedMotion ? 1 : 0;
    (coreU.uCoreColor!.value as THREE.Color).copy(this.exhaustWhiteColor);
    (coreU.uMidColor!.value as THREE.Color).copy(this.exhaustCoreColor);
    (coreU.uTipColor!.value as THREE.Color).copy(this.exhaustMidColor);

    const widthScale = (0.72 + 0.34 * this._boostVisualAlpha) * pulse * Math.sqrt(surge);
    const lengthScale = this.lastPlumeLength * (0.45 + 0.55 * this._boostVisualAlpha) * pulse * surge * sputter;
    for (const mesh of this.exhaustOuterMeshes) {
      mesh.scale.set(widthScale, widthScale, lengthScale);
    }
    for (const mesh of this.exhaustCoreMeshes) {
      mesh.scale.set(widthScale * 0.56, widthScale * 0.56, lengthScale * 0.68);
    }

    this.exhaustGlowMaterial.color.copy(this.exhaustMidColor);
    this.exhaustGlowMaterial.opacity = Math.min(0.75, 0.66 * this._boostVisualAlpha * sputter * surge);
    const glowScale = (0.75 + 0.35 * this._boostVisualAlpha) * pulse;
    this.exhaustGlowMesh.scale.set(glowScale, 1, glowScale * (0.85 + this.lastPlumeLength));

    if (boostActive) {
      this.emberTimer += delta;
      while (this.emberTimer >= 0.032) {
        this.emberTimer -= 0.032;
        this.emberSide = -this.emberSide;
        this.spawnBoostEmber(this.emberSide, state.yaw, this.lastBoostEmberPalette);
      }
    } else {
      this.emberTimer = 0;
    }
  }

  private updateCamera(
    position: THREE.Vector3,
    yaw: number,
    speed: number,
    lateralSpeed: number,
    effects?: CameraEffects,
    delta?: number,
  ): void {
    computeChaseCamera(
      position,
      yaw,
      speed,
      lateralSpeed,
      this.cameraBlockers,
      this.camera.position,
      this.cameraTarget,
      effects,
    );
    const dx = this.camera.position.x - position.x;
    const dz = this.camera.position.z - position.z;
    const safeDistance = Math.hypot(dx, dz);
    if (delta !== undefined && delta > 0 && safeDistance > 1e-5) {
      const boomLambda = safeDistance < this.smoothBoomDistance ? 28 : 7;
      this.smoothBoomDistance = THREE.MathUtils.damp(this.smoothBoomDistance, safeDistance, boomLambda, delta);
      if (Math.abs(this.smoothBoomDistance - safeDistance) < 1e-5) {
        this.smoothBoomDistance = safeDistance;
      }
      const ratio = this.smoothBoomDistance / safeDistance;
      this.camera.position.x = position.x + dx * ratio;
      this.camera.position.z = position.z + dz * ratio;
    } else {
      this.smoothBoomDistance = safeDistance;
    }
    this.camera.lookAt(this.cameraTarget);
  }

  private prepareCarModel(model: THREE.Object3D): void {
    model.rotation.y = Math.PI;
    model.updateMatrixWorld(true);

    const sourceBounds = new THREE.Box3().setFromObject(model);
    if (sourceBounds.isEmpty()) throw new Error("The car model contains no renderable geometry.");
    const sourceSize = sourceBounds.getSize(new THREE.Vector3());
    if (sourceSize.z <= 0) throw new Error("The car model has no length along its forward axis.");
    model.scale.setScalar(CAR_TARGET_LENGTH / sourceSize.z);
    model.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.y -= bounds.min.y;
    model.position.z -= center.z;

    const materials = new Set<THREE.Material>();
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = false;
      object.receiveShadow = false;
      const list = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of list) {
        if (material) materials.add(material);
      }
      if (/(wheel|tire|tyre)/i.test(object.name)) this.wheelMeshes.push(object);
    });

    for (const material of materials) {
      const std = material as THREE.MeshStandardMaterial;
      std.emissive?.setHex(0);
      std.color?.multiplyScalar(1.25);
      if (std.map) {
        std.map.anisotropy = Math.min(8, this.maxAnisotropy);
        std.customProgramCacheKey = () => "can-dash-car-paint-sat-158";
        std.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <map_fragment>",
            `
              #include <map_fragment>
              float paintLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
              diffuseColor.rgb = clamp(mix(vec3(paintLuma), diffuseColor.rgb, 1.58), 0.0, 1.0);
            `,
          );
        };
        std.needsUpdate = true;
      }
    }

    this.car.add(model);
  }

  private makeRibbon(): void {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= TRACK_SAMPLES; i++) {
      const t = (i % TRACK_SAMPLES) / TRACK_SAMPLES;
      const half = getRoadWidthAtProgress(t) / 2;
      const point = this.circuit.curve.getPointAt(t);
      const tangent = this.circuit.curve.getTangentAt(t).normalize();
      const side = new THREE.Vector3(-tangent.z, 0, tangent.x);
      const left = point.clone().addScaledVector(side, half);
      const right = point.clone().addScaledVector(side, -half);
      left.y = ROAD_Y;
      right.y = ROAD_Y;
      positions.push(left.x, left.y, left.z, right.x, right.y, right.z);
      uvs.push(0, i / TRACK_SAMPLES, 1, i / TRACK_SAMPLES);
      if (i < TRACK_SAMPLES) {
        const n = i * 2;
        indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const paint = document.createElement("canvas");
    paint.width = 256;
    paint.height = 256;
    const ctx = paint.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#3d5580";
      ctx.fillRect(0, 0, 256, 256);
      for (const edge of [0, 232]) {
        ctx.fillStyle = CURB_RED;
        ctx.fillRect(edge, 0, 24, 256);
        ctx.fillStyle = "#fffcf4";
        ctx.fillRect(edge, 0, 24, 128);
      }
      ctx.fillStyle = "#ffd83e";
      ctx.fillRect(25, 0, 3, 256);
      ctx.fillRect(228, 0, 3, 256);
    }

    const map = new THREE.CanvasTexture(paint);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.y = Math.round(this.circuit.curve.getLength() / 0.65);
    map.anisotropy = Math.min(8, this.maxAnisotropy);

    const road = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ map, roughness: 0.92, side: THREE.DoubleSide }),
    );
    road.renderOrder = 1;
    this.world.add(road);

    const dashGeometry = new THREE.BoxGeometry(0.035, 0.012, 0.2);
    const dashMaterial = new THREE.MeshBasicMaterial({ color: "#edf4d8" });
    for (let i = 8; i < TRACK_SAMPLES; i += 24) {
      const point = this.circuit.curve.getPointAt(i / TRACK_SAMPLES);
      const tangent = this.circuit.curve.getTangentAt(i / TRACK_SAMPLES).normalize();
      const dash = new THREE.Mesh(dashGeometry, dashMaterial);
      dash.position.set(point.x, ROAD_Y + 0.012, point.z);
      dash.rotation.y = Math.atan2(-tangent.x, -tangent.z);
      this.world.add(dash);
    }
  }

  private makeDashPanels(): void {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // White rails and forward chevrons (top = -Z) on orange.
      const bg = ctx.createLinearGradient(0, 0, 128, 0);
      bg.addColorStop(0, "#ed5000");
      bg.addColorStop(0.5, "#ff8700");
      bg.addColorStop(1, "#ed5000");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 128, 256);

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 9, 256);
      ctx.fillRect(119, 0, 9, 256);

      for (let i = 0; i < 3; i++) {
        const yBase = 10 + i * (256 / 3);
        ctx.beginPath();
        ctx.moveTo(64, yBase);
        ctx.lineTo(110, yBase + 40);
        ctx.lineTo(110, yBase + 66);
        ctx.lineTo(64, yBase + 26);
        ctx.lineTo(18, yBase + 66);
        ctx.lineTo(18, yBase + 40);
        ctx.closePath();
        ctx.fill();
      }
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = Math.min(8, this.maxAnisotropy);
    this.dashPanelTexture = texture;

    const geometry = new THREE.PlaneGeometry(DASH_PANEL_WIDTH, DASH_PANEL_LENGTH);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    for (const panel of this.circuit.dashPanels) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(panel.position.x, ROAD_Y + 0.008, panel.position.z);
      mesh.rotation.y = panel.yaw;
      mesh.renderOrder = 2;
      this.world.add(mesh);
      this.dashPanelMeshes.push(mesh);
    }
  }

  private makeBendBarriers(): void {
    const width = 0.14;
    const height = 0.12;
    const totalLength = Math.max(1e-6, this.circuit.curve.getLength());
    const centers: Array<{ center: THREE.Vector3; tangent: THREE.Vector3 }> = [];
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let cumulativeLength = 0;

    for (const curve of this.circuit.curve.curves) {
      const curveLen = curve.getLength();
      const curveStartLen = cumulativeLength;
      cumulativeLength += curveLen;
      if (!(curve instanceof THREE.CubicBezierCurve3 || curve instanceof THREE.QuadraticBezierCurve3)) continue;
      const entry = curve.getTangent(0).normalize();
      const exit = curve.getTangent(1).normalize();
      const turn = Math.sign(entry.x * exit.z - entry.z * exit.x);
      if (!turn) continue;
      const angle = entry.angleTo(exit);
      const midHalf = getRoadWidthAtProgress((curveStartLen + curveLen * 0.5) / totalLength) / 2;
      const avgOffset = midHalf + width * Math.SQRT1_2 + 0.06;
      const segments = Math.ceil((curveLen + angle * avgOffset) / (width * 0.55));
      let distance = 0;
      let previous: THREE.Vector3 | undefined;

      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const progress = (curveStartLen + t * curveLen) / totalLength;
        const halfWidth = getRoadWidthAtProgress(progress) / 2;
        const offset = halfWidth + width * Math.SQRT1_2 + 0.06;
        const point = curve.getPoint(t);
        const tangent = curve.getTangent(t).normalize();
        const outward = new THREE.Vector3(turn * tangent.z, 0, -turn * tangent.x);
        const center = point.clone().addScaledVector(outward, offset);
        center.y += height / 2;
        centers.push({ center, tangent });

        const face = point.addScaledVector(outward, halfWidth + 0.055);
        const n = positions.length / 3;
        if (previous) {
          distance += face.distanceTo(previous);
          indices.push(n - 2, n, n - 1, n - 1, n, n + 1);
        }
        positions.push(face.x, face.y, face.z, face.x, face.y + height, face.z);
        uvs.push(distance / 0.22, 0, distance / 0.22, 1);
        previous = face;
      }
    }

    const blocks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(width, height, width),
      new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.85 }),
      centers.length,
    );
    const size = new THREE.Vector3(width, height, width);
    const matrix = new THREE.Matrix4();
    centers.forEach(({ center: point, tangent }, i) => {
      blocks.setMatrixAt(i, matrix.makeTranslation(point.x, point.y, point.z));
      this.colliderGrid.addBox(new THREE.Box3().setFromCenterAndSize(point, size), tangent);
    });
    blocks.instanceMatrix.needsUpdate = true;
    this.world.add(blocks);

    const sign = document.createElement("canvas");
    sign.width = 64;
    sign.height = 64;
    const ctx = sign.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillStyle = CURB_RED;
      ctx.beginPath();
      ctx.moveTo(6, 5);
      ctx.lineTo(30, 5);
      ctx.lineTo(57, 32);
      ctx.lineTo(30, 59);
      ctx.lineTo(6, 59);
      ctx.lineTo(33, 32);
      ctx.closePath();
      ctx.fill();
    }
    const map = new THREE.CanvasTexture(sign);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;

    const faceGeometry = new THREE.BufferGeometry();
    faceGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    faceGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    faceGeometry.setIndex(indices);
    this.world.add(new THREE.Mesh(faceGeometry, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide })));
  }

  private makeCoins(model: THREE.Object3D): void {
    this.circuit.pickups.forEach((pickup, i) => {
      const mesh = model.clone();
      mesh.scale.setScalar(1.44);
      mesh.position.copy(pickup.position);
      mesh.rotation.y = pickup.yaw;
      this.world.add(mesh);
      this.coins.push({
        mesh,
        baseY: pickup.position.y,
        phase: i * 0.55,
        collected: false,
      });
    });
  }

  private makeChristmasTree(): THREE.Group {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.038, 0.045, 0.14, 8),
      new THREE.MeshStandardMaterial({ color: "#8b5336" }),
    );
    trunk.position.y = 0.07;
    tree.add(trunk);

    const foliage = new THREE.ConeGeometry(1, 1, 16);
    const evergreen = new THREE.MeshStandardMaterial({ color: "#075340", flatShading: true });
    const snow = new THREE.MeshStandardMaterial({ color: "#edfaff", roughness: 0.95 });
    const bulbs = new THREE.SphereGeometry(0.011, 8, 6);
    const rings = this.fairyLights.map((mat) => new THREE.InstancedMesh(bulbs, mat, 24));
    const matrix = new THREE.Matrix4();
    for (let tier = 0; tier < 3; tier++) {
      const branch = new THREE.Mesh(foliage, evergreen);
      const radius = 0.215 - tier * 0.045;
      const base = 0.095 + tier * 0.145;
      const height = 0.31 - tier * 0.025;
      branch.scale.set(radius, height, radius);
      branch.position.y = base + height / 2;
      const cap = new THREE.Mesh(foliage, snow);
      cap.scale.set(radius * 0.84, height * 0.82, radius * 0.84);
      cap.position.y = base + height * 0.64;
      tree.add(branch, cap);
      for (let i = 0; i < 16; i++) {
        const angle = Math.PI * i / 8 + tier * 0.2;
        const rise = 0.1 + 0.045 * Math.cos(4 * angle);
        const r = radius * (1 - rise) + 0.003;
        matrix.makeTranslation(r * Math.cos(angle), base + height * rise, r * Math.sin(angle));
        rings[i % 2]!.setMatrixAt(tier * 8 + Math.floor(i / 2), matrix);
      }
    }
    tree.add(...rings);

    const bauble = new THREE.SphereGeometry(0.017, 10, 8);
    const red = new THREE.MeshStandardMaterial({ color: "#e73c4e" });
    const gold = new THREE.MeshStandardMaterial({ color: "#ffc842" });
    for (let i = 0; i < 10; i++) {
      const ball = new THREE.Mesh(bauble, i % 2 ? red : gold);
      const radius = i < 5 ? 0.2 : 0.155;
      const angle = i * Math.PI * 0.4 + (i < 5 ? 0 : 0.5);
      ball.position.set(radius * Math.cos(angle), i < 5 ? 0.102 : 0.247, radius * Math.sin(angle));
      tree.add(ball);
    }

    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5;
      const r = i % 2 ? 0.031 : 0.068;
      const x = r * Math.sin(a), y = r * Math.cos(a);
      if (i === 0) star.moveTo(x, y);
      else star.lineTo(x, y);
    }
    star.closePath();
    gold.emissive.set("#995000");
    const topper = new THREE.Mesh(new THREE.ExtrudeGeometry(star, {
      depth: 0.018, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 1,
    }), gold);
    topper.position.y = 0.705;
    topper.rotation.y = Math.PI / 6;
    tree.add(topper);
    return tree;
  }

  private placeChristmasDisplays(): void {
    const tree = this.makeChristmasTree();
    const block = new THREE.BoxGeometry(1, 1, 1);
    const plinthMaterial = new THREE.MeshStandardMaterial({ color: "#103f39" });
    const wrapping = new THREE.MeshStandardMaterial({ color: "#b81734" });
    const snow = new THREE.MeshStandardMaterial({ color: "#ecf8ff" });
    const ribbon = new THREE.MeshStandardMaterial({ color: "#ffd157" });

    for (const [z, width, depth] of [
      [-3.4, 2.8, 3.05],
      [7.52, 2.8, 1.65],
    ] as const) {
      const display = new THREE.Group();
      display.position.set(0.13, ROAD_Y, z);
      this.world.add(display);

      const plinth = new THREE.Mesh(block, plinthMaterial);
      plinth.scale.set(width, 0.32, depth);
      plinth.position.y = 0.16;
      display.add(plinth);

      const trim = new THREE.Mesh(block, ribbon);
      trim.scale.set(width + 0.008, 0.028, depth + 0.008);
      trim.position.y = 0.246;
      const drift = new THREE.Mesh(block, snow);
      drift.scale.set(width + 0.012, 0.055, depth + 0.012);
      drift.position.y = 0.31;
      display.add(trim, drift);

      const pine = z < 0 ? tree : tree.clone();
      pine.scale.setScalar(2.6);
      pine.position.y = 0.33;
      display.add(pine);

      for (const sign of [-1, 1] as const) {
        const gift = new THREE.Group();
        const box = new THREE.Mesh(block, wrapping);
        box.scale.set(0.44, 0.4, 0.44);
        gift.add(box);
        for (const angle of [0, Math.PI / 2]) {
          const band = new THREE.Mesh(block, ribbon);
          band.scale.set(0.075, 0.408, 0.448);
          band.rotation.y = angle;
          gift.add(band);
        }
        const size = sign < 0 ? 0.88 : 1.15;
        gift.scale.setScalar(size);
        gift.rotation.y = sign * 0.24;
        gift.position.set(sign * 0.93, 0.337 + size * 0.2, sign * 0.12);
        display.add(gift);
      }

      display.updateMatrixWorld(true);
      this.colliderGrid.addBox(new THREE.Box3().setFromObject(plinth));
    }
  }

  private makeStartLine(): void {
    const { startPoint: point, startTangent: tangent, startSide: side } = this.circuit;
    const group = new THREE.Group();
    group.position.copy(point);
    group.position.y = ROAD_Y;

    const material = new THREE.MeshStandardMaterial({
      color: "#105144",
      roughness: 0.35,
      emissive: "#123d36",
      metalness: 0.15,
    });
    const postGeometry = new THREE.BoxGeometry(0.055, 0.54, 0.055);
    const postLeft = new THREE.Mesh(postGeometry, material);
    const postRight = new THREE.Mesh(postGeometry, material);
    postLeft.position.set(side.x * ROAD_WIDTH * 0.53, 0.27, side.z * ROAD_WIDTH * 0.53);
    postRight.position.set(-side.x * ROAD_WIDTH * 0.53, 0.27, -side.z * ROAD_WIDTH * 0.53);
    group.add(postLeft, postRight);

    const bar = new THREE.Mesh(new THREE.BoxGeometry(ROAD_WIDTH * 1.18, 0.095, 0.095), material);
    bar.position.y = 0.54;
    bar.rotation.y = Math.atan2(-side.z, side.x);
    group.add(bar);

    // Both faces share one atlas so switching at the final stretch needs no upload.
    const labelCanvas: HTMLCanvasElement = this.gateSign.image;
    labelCanvas.width = 1024;
    labelCanvas.height = 128;
    const ctx = labelCanvas.getContext("2d");
    if (!ctx) throw new Error("Can Dash: cannot draw race gate");
    for (const text of ["START", "GOAL"]) {
      ctx.fillStyle = "#ffcf72";
      ctx.fillRect(0, 0, 512, 128);
      ctx.fillStyle = text === "START" ? "#074339" : "#9d1730";
      ctx.fillRect(6, 6, 500, 116);
      ctx.fillStyle = "#fff5d7";
      ctx.font = "900 86px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, 256, 62);
      for (const x of [24, 440]) {
        for (let i = 0; i < 12; i += 2) {
          ctx.fillRect(x + (i % 3) * 16, 32 + Math.floor(i / 3) * 16, 16, 16);
        }
      }
      ctx.translate(512, 0);
    }
    this.gateSign.colorSpace = THREE.SRGBColorSpace;
    this.gateSign.repeat.x = 0.5;
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(0.86, 0.22),
      new THREE.MeshBasicMaterial({ map: this.gateSign, side: THREE.DoubleSide, toneMapped: false }),
    );
    label.position.y = 0.66;
    label.rotation.y = Math.atan2(-tangent.x, -tangent.z);
    group.add(label);

    const bulb = new THREE.SphereGeometry(0.017, 10, 8);
    for (const [i, light] of this.fairyLights.entries()) {
      const strand = new THREE.InstancedMesh(bulb, light, 8);
      for (let j = 0; j < 8; j++) {
        const x = (j * 2 + i - 7.5) * 0.069;
        strand.setMatrixAt(j, new THREE.Matrix4().makeTranslation(side.x * x, 0.49, side.z * x));
      }
      group.add(strand);
    }

    this.world.add(group);

    const stripe = new THREE.Group();
    stripe.position.copy(point);
    stripe.position.y = ROAD_Y + 0.004;
    stripe.rotation.y = Math.atan2(-side.z, side.x);
    const count = 8;
    const tileSize = ROAD_WIDTH / count;
    const tileGeometry = new THREE.BoxGeometry(tileSize, 0.008, 0.16);
    const lightMat = new THREE.MeshBasicMaterial({ color: "#f5f5ee" });
    const darkMat = new THREE.MeshBasicMaterial({ color: "#27312e" });
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < 2; j++) {
        const tile = new THREE.Mesh(tileGeometry, (i + j) % 2 ? lightMat : darkMat);
        tile.position.set((i - (count - 1) / 2) * tileSize, 0, (j - 0.5) * 0.16);
        stripe.add(tile);
      }
    }
    this.world.add(stripe);
  }

  private buildColliders(root: THREE.Object3D): void {
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    root.traverseVisible((object) => {
      if (!(object instanceof THREE.Mesh) || !object.geometry) return;
      bounds.setFromObject(object);
      const isChair = hasAncestorName(object, ["chair"]);
      const isWall =
        object.parent?.name === "Perimeter__rooms__columns__Office__oak__3" ||
        hasAncestorName(object, WALL_COLLISION_NAMES);
      let height = bounds.max.y - bounds.min.y;

      if (isChair && height < 0.08) {
        const centerX = (bounds.min.x + bounds.max.x) / 2;
        const centerZ = (bounds.min.z + bounds.max.z) / 2;
        const halfWidth = ((bounds.max.x - bounds.min.x) * FLAT_CHAIR_COLLISION_SCALE) / 2;
        const halfDepth = ((bounds.max.z - bounds.min.z) * FLAT_CHAIR_COLLISION_SCALE) / 2;
        bounds.min.x = centerX - halfWidth;
        bounds.max.x = centerX + halfWidth;
        bounds.min.z = centerZ - halfDepth;
        bounds.max.z = centerZ + halfDepth;
        bounds.min.y = Math.min(bounds.min.y, ROAD_Y + 0.02);
        bounds.max.y = Math.max(bounds.max.y, 1.15);
        height = bounds.max.y - bounds.min.y;
      }

      const width = bounds.max.x - bounds.min.x;
      const depth = bounds.max.z - bounds.min.z;
      const wallSpan = Math.max(width, depth);
      const wallCollider = isWall && height > 0.35 && wallSpan > 0.75 && wallSpan < 32;
      const carBase = ROAD_Y + 0.02;
      const carTop = carBase + CAR_COLLISION_HEIGHT;
      const cameraHeight = carBase + CHASE_CAMERA_HEIGHT;
      if (wallCollider && bounds.min.y <= cameraHeight && bounds.max.y >= cameraHeight) {
        this.cameraBlockers.push({
          minX: bounds.min.x,
          maxX: bounds.max.x,
          minY: bounds.min.y,
          maxY: bounds.max.y,
          minZ: bounds.min.z,
          maxZ: bounds.max.z,
        });
      }
      if (bounds.max.y < carBase || bounds.min.y > carTop) return;
      if (height < 0.08) return;
      if ((!wallCollider && (width < 0.22 || depth < 0.22)) || (!wallCollider && (width > 18 || depth > 18))) {
        return;
      }
      this.colliderGrid.addBox(bounds);
    });
  }

  private spawnSpark(side: number, yaw: number, tier: DriftTier): void {
    const pool = this.sparkPools[tier];
    if (pool.length === 0) return;
    const cursor = this.sparkCursors[tier];
    const slot = pool[cursor]!;
    this.sparkCursors[tier] = (cursor + 1) % pool.length;

    const offset = new THREE.Vector3(side * CAR_HALF_WIDTH * 0.72, 0.025, CAR_HALF_LENGTH * 0.74);
    offset.applyAxisAngle(UP_AXIS, yaw);
    slot.mesh.position.copy(this.car.position).add(offset);
    slot.mesh.visible = true;

    const backwardX = Math.sin(yaw);
    const backwardZ = Math.cos(yaw);
    const sideX = Math.cos(yaw);
    const sideZ = -Math.sin(yaw);
    slot.velocity.set(
      backwardX * 0.36 + sideX * side * 0.32,
      0.24 + tier * 0.04,
      backwardZ * 0.36 + sideZ * side * 0.32,
    );
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.28 + tier * 0.03;
    slot.peakScale = 0.85 + tier * 0.24;
    slot.mesh.scale.setScalar(slot.peakScale);
  }

  private spawnSmoke(side: number, yaw: number, tireSmoke: boolean): void {
    if (this.smokePool.length === 0) return;
    const slot = this.smokePool[this.smokeCursor]!;
    this.smokeCursor = (this.smokeCursor + 1) % this.smokePool.length;

    const offset = new THREE.Vector3(side * CAR_HALF_WIDTH * 0.7, 0.025, CAR_HALF_LENGTH * 0.72);
    offset.applyAxisAngle(UP_AXIS, yaw);
    slot.mesh.position.copy(this.car.position).add(offset);
    slot.mesh.visible = true;

    const backwardX = Math.sin(yaw);
    const backwardZ = Math.cos(yaw);
    const sideX = Math.cos(yaw);
    const sideZ = -Math.sin(yaw);
    slot.velocity.set(
      backwardX * 0.14 + sideX * side * (tireSmoke ? 0.3 : 0.22),
      0.16,
      backwardZ * 0.14 + sideZ * side * (tireSmoke ? 0.3 : 0.22),
    );
    slot.active = true;
    slot.age = 0;
    slot.duration = tireSmoke ? 0.65 : 0.52;
    slot.peakScale = tireSmoke ? 1.8 : 1.45;
    slot.mesh.scale.setScalar(0.5);
  }

  private emitDriftEffect(yaw: number, tier: DriftTier): void {
    for (const side of [-1, 1] as const) {
      this.spawnSmoke(side, yaw, true);
      this.spawnSpark(side, yaw, tier);
    }
  }

  private emitWallImpactSparks(yaw: number): void {
    const backwardX = Math.sin(yaw);
    const backwardZ = Math.cos(yaw);
    const sideX = Math.cos(yaw);
    const sideZ = -Math.sin(yaw);
    const specs: ReadonlyArray<{ readonly lateral: number; readonly tier: 0 | 2; readonly vy: number }> = [
      { lateral: -0.65, tier: 2, vy: 0.42 },
      { lateral: -0.22, tier: 0, vy: 0.48 },
      { lateral: 0.22, tier: 2, vy: 0.46 },
      { lateral: 0.65, tier: 0, vy: 0.38 },
    ];
    for (const spec of specs) {
      const pool = this.sparkPools[spec.tier];
      if (pool.length === 0) continue;
      const cursor = this.sparkCursors[spec.tier];
      const slot = pool[cursor]!;
      this.sparkCursors[spec.tier] = (cursor + 1) % pool.length;

      const offset = new THREE.Vector3(spec.lateral * CAR_HALF_WIDTH, 0.042, -CAR_HALF_LENGTH * 0.85);
      offset.applyAxisAngle(UP_AXIS, yaw);
      slot.mesh.position.copy(this.car.position).add(offset);
      slot.mesh.visible = true;
      slot.velocity.set(
        backwardX * 0.36 + sideX * spec.lateral * 0.6,
        spec.vy * 0.85,
        backwardZ * 0.36 + sideZ * spec.lateral * 0.6,
      );
      slot.active = true;
      slot.age = 0;
      slot.duration = 0.26;
      slot.peakScale = 1.05;
      slot.mesh.scale.setScalar(slot.peakScale);
    }
  }

  private spawnBoostEmber(side: number, yaw: number, palette: 0 | 1 | 2): void {
    const pool = this.emberPools[palette];
    if (pool.length === 0) return;
    const cursor = this.emberCursors[palette];
    const slot = pool[cursor]!;
    this.emberCursors[palette] = (cursor + 1) % pool.length;

    const offset = new THREE.Vector3(
      side * 0.036 * RC_VFX_SCALE,
      0.048 * RC_VFX_SCALE,
      0.155 * RC_VFX_SCALE,
    );
    offset.applyAxisAngle(UP_AXIS, yaw);
    slot.mesh.position.copy(this.car.position).add(offset);
    slot.mesh.rotation.set(0, yaw, 0);
    slot.mesh.visible = true;

    const backwardX = Math.sin(yaw);
    const backwardZ = Math.cos(yaw);
    const sideX = Math.cos(yaw);
    const sideZ = -Math.sin(yaw);
    slot.velocity.set(
      backwardX * 1.18 + sideX * side * 0.12,
      0.045,
      backwardZ * 1.18 + sideZ * side * 0.12,
    );
    slot.active = true;
    slot.age = 0;
    slot.duration = 0.24;
    slot.peakScale = 1.1;
    slot.mesh.scale.setScalar(slot.peakScale);
  }

  private updateFxPool(delta: number): void {
    for (const pool of this.sparkPools) {
      for (const slot of pool) {
        if (!slot.active) continue;
        slot.age += delta;
        const progress = slot.age / slot.duration;
        if (progress >= 1) {
          slot.active = false;
          slot.mesh.visible = false;
          continue;
        }
        slot.mesh.position.addScaledVector(slot.velocity, delta);
        slot.velocity.y -= 0.75 * delta;
        const scale = slot.peakScale * (1 - progress * 0.85);
        slot.mesh.scale.setScalar(Math.max(0.05, scale));
      }
    }

    for (const slot of this.smokePool) {
      if (!slot.active) continue;
      slot.age += delta;
      const progress = slot.age / slot.duration;
      if (progress >= 1) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      slot.mesh.position.addScaledVector(slot.velocity, delta);
      // Swell smoothly then shrink cleanly down to 0 so shared smokeMaterial needs no per-mesh cloning.
      const envelope = Math.sin(progress * Math.PI);
      slot.mesh.scale.setScalar(Math.max(0.05, slot.peakScale * envelope));
    }

    for (const pool of this.emberPools) {
      for (const slot of pool) {
        if (!slot.active) continue;
        slot.age += delta;
        const progress = slot.age / slot.duration;
        if (progress >= 1) {
          slot.active = false;
          slot.mesh.visible = false;
          continue;
        }
        slot.mesh.position.addScaledVector(slot.velocity, delta);
        const scale = slot.peakScale * (1 - progress * 0.9);
        slot.mesh.scale.setScalar(Math.max(0.05, scale));
      }
    }
  }

  private clearFxPool(): void {
    for (const pool of this.sparkPools) {
      for (const slot of pool) {
        slot.active = false;
        slot.age = 0;
        slot.mesh.visible = false;
      }
    }
    for (const slot of this.smokePool) {
      slot.active = false;
      slot.age = 0;
      slot.mesh.visible = false;
    }
    for (const pool of this.emberPools) {
      for (const slot of pool) {
        slot.active = false;
        slot.age = 0;
        slot.mesh.visible = false;
      }
    }
  }
}
