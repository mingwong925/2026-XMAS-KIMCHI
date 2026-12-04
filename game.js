import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const canvas = document.querySelector('#view');
const game = document.querySelector('#game');
const fullscreenButton = document.querySelector('#fullscreenButton');
const screenHint = document.querySelector('#screenHint');
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const homeScreenHint = 'iPhone：用 Safari 分享 → 加入主畫面，再從主畫面開啟。';
if (document.fullscreenEnabled && game.requestFullscreen && !standalone) {
  fullscreenButton.hidden = false;
  document.addEventListener('fullscreenchange', () => {
    fullscreenButton.hidden = Boolean(document.fullscreenElement);
    screenHint.textContent = '';
  });
  fullscreenButton.addEventListener('click', async () => {
    try {
      await game.requestFullscreen({ navigationUI: 'hide' });
    } catch (error) {
      console.warn('Fullscreen request rejected', error);
      screenHint.textContent = `瀏覽器未允許全螢幕。${homeScreenHint}`;
    }
  });
} else if (!standalone) {
  screenHint.textContent = `此瀏覽器不支援網頁全螢幕。${homeScreenHint}`;
}
const loading = document.querySelector('#loading');
const loadingText = document.querySelector('#loadingText');
const overlay = document.querySelector('#overlay');
const startButton = document.querySelector('#startButton');
const pauseButton = document.querySelector('#pauseButton');
const musicButton = document.querySelector('#musicButton');
const bgm = document.querySelector('#bgm');
const driftSfx = document.querySelector('#driftSfx');
const pickupSfx = document.querySelector('#pickupSfx');
bgm.volume = 0.4;
driftSfx.volume = 0.5;
pickupSfx.volume = 0.7;

function playPickupSfx() {
  if (musicButton.getAttribute('aria-pressed') !== 'true') return;
  pickupSfx.currentTime = 0;
  pickupSfx.play().catch(() => {});
}

function setDriftSfx(active) {
  const shouldPlay = active && musicButton.getAttribute('aria-pressed') === 'true' && racing && !paused && !finished;
  if (!shouldPlay) {
    if (!driftSfx.paused) {
      driftSfx.pause();
      driftSfx.currentTime = 0;
    }
    return;
  }
  if (driftSfx.paused) {
    driftSfx.play().catch(() => {});
  }
}

function updateMusic() {
  if (musicButton.getAttribute('aria-pressed') !== 'true' || paused || finished || (!racing && !countdownValue)) {
    bgm.pause();
    setDriftSfx(false);
    return;
  }
  bgm.play().catch((error) => {
    if (error.name === 'AbortError' && bgm.paused) return;
    console.warn('背景音樂播放失敗', error);
    musicButton.setAttribute('aria-pressed', 'false');
    showToast('音樂未能播放');
  });
}
const dialogTitle = document.querySelector('#dialogTitle');
const dialogCopy = document.querySelector('#dialogCopy');
const statusLine = document.querySelector('#statusLine');
const timeValue = document.querySelector('#timeValue');
const coinValue = document.querySelector('#coinValue');
const coinTotal = document.querySelector('#coinTotal');
const bestTime = document.querySelector('#bestTime');
const toast = document.querySelector('#toast');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(game.clientWidth, game.clientHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.095;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#8bd6ff');
scene.fog = new THREE.Fog('#bde7ff', 25, 83);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 220);
camera.position.set(-7, 5, 15);

scene.add(new THREE.HemisphereLight(0xfff8e5, 0x80b4f2, 1.9));
const keyLight = new THREE.DirectionalLight(0xfff2d7, 2.3);
keyLight.position.set(-14, 24, 10);
scene.add(keyLight);

const world = new THREE.Group();
scene.add(world);

const ROAD_Y = 0.05;
const ROAD_WIDTH = 0.9;
const CURB_RED = '#ff423d';
const COIN_GOAL = 10;
const MINI_SCALE = 0.65;
const CAR_SCALE = MINI_SCALE * 1.5;
const CAR_TARGET_LENGTH = 0.28 * CAR_SCALE;
const CAR_COLLISION_HEIGHT = 0.22 * CAR_SCALE;
const CAR_HALF_WIDTH = 0.088 * CAR_SCALE;
const CAR_HALF_LENGTH = 0.148 * CAR_SCALE;
const CHASE_CAMERA_HEIGHT = 0.8;
const FLAT_CHAIR_COLLISION_SCALE = 0.75;
const WALL_COLLISION_NAMES = ['wall', 'partition', 'glass', 'door', 'window'];
const TRACK_POINTS = [
  [0, 9.75], [7.76, 9.75], [7.76, 5.55], [0.18, 5.55], [0.18, 1.32],
  [7.47, 1.32], [7.47, -3.14], [2.28, -3.14], [2.28, -8.05],
  [-1.92, -8.05], [-1.92, -3.2], [-7.9, -3.2], [-7.9, 9.04], [-7.04, 9.75]
];

const trackCurve = new THREE.CurvePath();
const corners = TRACK_POINTS.map(([x, z]) => new THREE.Vector3(x, ROAD_Y, z));
let last = corners[0];
for (let i = 1; i < corners.length; i++) {
  const corner = corners[i];
  const next = corners[(i + 1) % corners.length];
  const trim = Math.min(1, corner.distanceTo(corners[i - 1]) * 0.45, corner.distanceTo(next) * 0.45);
  const entry = corner.clone().addScaledVector(corners[i - 1].clone().sub(corner).normalize(), trim);
  const exit = corner.clone().addScaledVector(next.clone().sub(corner).normalize(), trim);
  trackCurve.add(new THREE.LineCurve3(last, entry));
  trackCurve.add(new THREE.QuadraticBezierCurve3(entry, corner, exit));
  last = exit;
}
trackCurve.add(new THREE.LineCurve3(last, corners[0]));
const trackSamples = 520;
const trackSamplePoints = Array.from({ length: trackSamples }, (_, i) => trackCurve.getPointAt(i / trackSamples));

let trackReady = false;
let carReady = false;
let racing = false;
let countdownValue = 0;
let countdownTimer = 0;
let paused = false;
let finished = false;
let elapsed = 0;
const BEST_TIME_KEY = 'office-racer-best-10-coins';
let bestRaceTime = Number(localStorage.getItem(BEST_TIME_KEY) || 0);
let speed = 0;
let yaw = 0;
let toastTimer = 0;
let offTrack = false;
let driftCharge = 0;
let driftBoostTimer = 0;
let driftParticleTimer = 0;
let lateralSpeed = 0;
let enginePhase = 0;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const touchDrive = window.matchMedia('(pointer: coarse)');
let collectedCoins = 0;

let kimchiMixer = null;
let kimchiActions = {};
let activeKimchiAction = null;

function setKimchiAnimation(name) {
  const next = kimchiActions[name];
  if (!next || next === activeKimchiAction) return;
  next.reset().play();
  if (activeKimchiAction) activeKimchiAction.crossFadeTo(next, 0.35, false);
  activeKimchiAction = next;
}

const keyState = new Set();
const clock = new THREE.Clock();
const colliders = [];
const cameraBlockers = [];
const colliderGrid = new Map();
const occluderGrid = new Map();
const fadedOccluders = new Map();
const CELL_SIZE = 2.5;
const cameraRay = new THREE.Ray();
const cameraRayPoint = new THREE.Vector3();
const cameraBlockerBounds = new THREE.Box3();
const OCCLUDER_SKIP_NAMES = ['floor', 'carpet', 'ceiling'];

function addCameraOccluder(mesh, box3) {
  const expanded = box3.clone().expandByScalar(0.06);
  const entry = { mesh, box: expanded };
  const minCellX = Math.floor(expanded.min.x / CELL_SIZE);
  const maxCellX = Math.floor(expanded.max.x / CELL_SIZE);
  const minCellZ = Math.floor(expanded.min.z / CELL_SIZE);
  const maxCellZ = Math.floor(expanded.max.z / CELL_SIZE);
  for (let x = minCellX; x <= maxCellX; x++) {
    for (let z = minCellZ; z <= maxCellZ; z++) {
      const key = `${x},${z}`;
      if (!occluderGrid.has(key)) occluderGrid.set(key, []);
      occluderGrid.get(key).push(entry);
    }
  }
}

function makeFadeMaterial(material) {
  const clone = material.clone();
  clone.transparent = true;
  clone.depthWrite = false;
  clone.opacity = 1;
  return clone;
}

function updateCameraOcclusion(delta) {
  if (!trackReady || !carReady) return;
  const hitMeshes = new Set();
  const camPos = camera.position;
  const carY = car.position.y + 0.12;
  const side = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(CAR_HALF_WIDTH * 1.15);
  const targets = [
    new THREE.Vector3(car.position.x, carY, car.position.z),
    new THREE.Vector3(car.position.x, car.position.y + 0.24, car.position.z),
    new THREE.Vector3(car.position.x + side.x, carY, car.position.z + side.z),
    new THREE.Vector3(car.position.x - side.x, carY, car.position.z - side.z),
  ];

  const minCellX = Math.floor(Math.min(camPos.x, car.position.x) / CELL_SIZE) - 1;
  const maxCellX = Math.floor(Math.max(camPos.x, car.position.x) / CELL_SIZE) + 1;
  const minCellZ = Math.floor(Math.min(camPos.z, car.position.z) / CELL_SIZE) - 1;
  const maxCellZ = Math.floor(Math.max(camPos.z, car.position.z) / CELL_SIZE) + 1;

  const candidates = new Set();
  for (let x = minCellX; x <= maxCellX; x++) {
    for (let z = minCellZ; z <= maxCellZ; z++) {
      const cell = occluderGrid.get(`${x},${z}`);
      if (cell) for (const item of cell) candidates.add(item);
    }
  }

  for (const target of targets) {
    const dir = target.clone().sub(camPos);
    const dist = dir.length();
    if (dist < 0.15) continue;
    cameraRay.set(camPos, dir.divideScalar(dist));
    for (const item of candidates) {
      if (hitMeshes.has(item.mesh) || !item.mesh.visible) continue;
      const hit = cameraRay.intersectBox(item.box, cameraRayPoint);
      if (hit && camPos.distanceTo(hit) < dist - 0.1) {
        hitMeshes.add(item.mesh);
      }
    }
  }

  for (const mesh of hitMeshes) {
    if (!fadedOccluders.has(mesh)) {
      const original = mesh.material;
      const fade = Array.isArray(original) ? original.map(makeFadeMaterial) : makeFadeMaterial(original);
      mesh.material = fade;
      fadedOccluders.set(mesh, { original, fade, opacity: 1 });
    }
  }

  for (const [mesh, entry] of fadedOccluders) {
    const targetOpacity = hitMeshes.has(mesh) ? 0.22 : 1;
    entry.opacity = THREE.MathUtils.damp(entry.opacity, targetOpacity, 14, delta);
    const mats = Array.isArray(entry.fade) ? entry.fade : [entry.fade];
    if (!hitMeshes.has(mesh) && entry.opacity >= 0.985) {
      mesh.material = entry.original;
      for (const m of mats) m.dispose();
      fadedOccluders.delete(mesh);
    } else {
      for (const m of mats) m.opacity = entry.opacity;
    }
  }
}

const car = new THREE.Group();
const wheelMeshes = [];
const coins = [];
const driftParticles = [];
const smokeGeometry = new THREE.SphereGeometry(0.06, 8, 6);
const sparkGeometry = new THREE.OctahedronGeometry(0.025, 0);
const smokeMaterial = new THREE.MeshBasicMaterial({ color: '#d8e0de', transparent: true, opacity: 0.62, depthWrite: false });
const sparkMaterial = new THREE.MeshBasicMaterial({ color: '#ffb84d', transparent: true, opacity: 0.95, depthWrite: false });

world.add(car);

function makeContactShadow(width, depth, opacity = 0.42) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.48);
  g.addColorStop(0, `rgba(12, 18, 28, ${opacity})`);
  g.addColorStop(0.55, `rgba(12, 18, 28, ${opacity * 0.55})`);
  g.addColorStop(1, 'rgba(12, 18, 28, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const map = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  return mesh;
}

function prepareCarModel(model) {
  model.rotation.y = Math.PI;
  model.updateMatrixWorld(true);

  const sourceBounds = new THREE.Box3().setFromObject(model);
  if (sourceBounds.isEmpty()) throw new Error('The FBX contains no renderable car geometry.');
  const sourceSize = sourceBounds.getSize(new THREE.Vector3());
  if (sourceSize.z <= 0) throw new Error('The FBX car has no length along its forward axis.');
  model.scale.setScalar(CAR_TARGET_LENGTH / sourceSize.z);
  model.updateMatrixWorld(true);

  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.x -= center.x;
  model.position.y -= bounds.min.y;
  model.position.z -= center.z;

  const materials = new Set();
  model.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
    }
    if (/(wheel|tire|tyre)/i.test(object.name)) wheelMeshes.push(object);
  });
  for (const material of materials) {
    material.emissive?.setHex(0);
    material.color?.multiplyScalar(1.25);
    if (material.map) {
      material.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
          #include <map_fragment>
          float paintLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb = clamp(mix(vec3(paintLuma), diffuseColor.rgb, 1.58), 0.0, 1.0);
        `);
      };
    }
  }

  car.add(model);
  const carShadow = makeContactShadow(CAR_HALF_WIDTH * 2.55, CAR_HALF_LENGTH * 2.4, 0.48);
  carShadow.position.y = 0.004;
  car.add(carShadow);
}

function makeRibbon() {
  const positions = [];
  const uvs = [];
  const indices = [];
  const half = ROAD_WIDTH / 2;

  for (let i = 0; i <= trackSamples; i++) {
    const t = (i % trackSamples) / trackSamples;
    const point = trackCurve.getPointAt(t);
    const tangent = trackCurve.getTangentAt(t).normalize();
    const side = new THREE.Vector3(-tangent.z, 0, tangent.x);
    const left = point.clone().addScaledVector(side, half);
    const right = point.clone().addScaledVector(side, -half);
    left.y = ROAD_Y;
    right.y = ROAD_Y;
    positions.push(left.x, left.y, left.z, right.x, right.y, right.z);
    uvs.push(0, i / trackSamples, 1, i / trackSamples);
    if (i < trackSamples) {
      const n = i * 2;
      indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const paint = document.createElement('canvas');
  paint.width = 256;
  paint.height = 256;
  const ctx = paint.getContext('2d');
  ctx.fillStyle = '#3d5580';
  ctx.fillRect(0, 0, 256, 256);
  for (const edge of [0, 232]) {
    ctx.fillStyle = CURB_RED;
    ctx.fillRect(edge, 0, 24, 256);
    ctx.fillStyle = '#fffcf4';
    ctx.fillRect(edge, 0, 24, 128);
  }
  ctx.fillStyle = '#ffd83e';
  ctx.fillRect(25, 0, 3, 256);
  ctx.fillRect(228, 0, 3, 256);
  const map = new THREE.CanvasTexture(paint);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.y = Math.round(trackCurve.getLength() / 0.65);
  map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const road = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: 0.92, side: THREE.DoubleSide }));
  road.renderOrder = 1;
  world.add(road);

  const dashMaterial = new THREE.MeshBasicMaterial({ color: '#edf4d8' });
  for (let i = 8; i < trackSamples; i += 24) {
    const point = trackCurve.getPointAt(i / trackSamples);
    const tangent = trackCurve.getTangentAt(i / trackSamples).normalize();
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.012, 0.2), dashMaterial);
    dash.position.set(point.x, ROAD_Y + 0.012, point.z);
    dash.rotation.y = Math.atan2(-tangent.x, -tangent.z);
    world.add(dash);
  }

}

function makeBendBarriers() {
  const width = 0.16;
  const height = 0.14;
  const offset = ROAD_WIDTH / 2 + width * Math.SQRT1_2 + 0.025;
  const centers = [];
  const positions = [], uvs = [], indices = [];
  for (const curve of trackCurve.curves) {
    if (!curve.isQuadraticBezierCurve3) continue;
    const entry = curve.getTangent(0);
    const exit = curve.getTangent(1);
    const turn = Math.sign(entry.x * exit.z - entry.z * exit.x);
    if (!turn) continue;
    const angle = entry.angleTo(exit);
    const segments = Math.ceil((curve.getLength() + angle * offset) / (width * 0.55));
    let distance = 0;
    let previous;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const point = curve.getPoint(t);
      const tangent = curve.getTangent(t);
      const outward = new THREE.Vector3(turn * tangent.z, 0, -turn * tangent.x);
      const center = point.clone().addScaledVector(outward, offset);
      center.y += height / 2;
      centers.push({ center, tangent });

      const face = point.addScaledVector(outward, ROAD_WIDTH / 2 + 0.02);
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
  const blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(width, height, width),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }), centers.length);
  const size = new THREE.Vector3(width, height, width);
  const matrix = new THREE.Matrix4();
  centers.forEach(({ center: point, tangent }, i) => {
    blocks.setMatrixAt(i, matrix.makeTranslation(point.x, point.y, point.z));
    addCollider(new THREE.Box3().setFromCenterAndSize(point, size), tangent);
  });
  world.add(blocks);

  const sign = document.createElement('canvas');
  sign.width = sign.height = 64;
  const ctx = sign.getContext('2d');
  ctx.fillStyle = '#ffffff';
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
  const map = new THREE.CanvasTexture(sign);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  const faceGeometry = new THREE.BufferGeometry();
  faceGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  faceGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  faceGeometry.setIndex(indices);
  world.add(new THREE.Mesh(faceGeometry, new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide })));
}

function makeCoins(model) {
  for (let i = 0; i < COIN_GOAL; i++) {
    const progress = 0.07 + (i / (COIN_GOAL - 1)) * 0.86;
    const point = trackCurve.getPointAt(progress);
    const tangent = trackCurve.getTangentAt(progress).normalize();
    const mesh = model.clone();
    mesh.position.set(point.x, ROAD_Y + 0.16 * MINI_SCALE, point.z);
    mesh.rotation.y = Math.atan2(-tangent.x, -tangent.z);
    world.add(mesh);
    coins.push({ mesh, baseY: mesh.position.y, phase: i * 0.55, collected: false });
  }

  coinTotal.textContent = String(coins.length);
}

function makeChristmasTree() {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.14, 8),
    new THREE.MeshStandardMaterial({ color: '#8b5336' }));
  trunk.position.y = 0.07;
  tree.add(trunk);
  const foliage = new THREE.ConeGeometry(1, 1, 9);
  const evergreen = new THREE.MeshStandardMaterial({ color: '#107453', flatShading: true });
  for (let tier = 0; tier < 3; tier++) {
    const branch = new THREE.Mesh(foliage, evergreen);
    const radius = 0.19 - tier * 0.04;
    branch.scale.set(radius, 0.32 - tier * 0.035, radius);
    branch.position.y = 0.25 + tier * 0.135;
    tree.add(branch);
  }
  const bauble = new THREE.SphereGeometry(0.027, 8, 6);
  const red = new THREE.MeshStandardMaterial({ color: '#e73c4e' });
  const gold = new THREE.MeshStandardMaterial({ color: '#ffc842' });
  for (let i = 0; i < 10; i++) {
    const ball = new THREE.Mesh(bauble, i % 2 ? red : gold);
    const radius = i < 5 ? 0.15 : 0.106;
    const angle = i * Math.PI * 0.4 + (i < 5 ? 0 : 0.5);
    ball.position.set(radius * Math.cos(angle), i < 5 ? 0.15 : 0.31, radius * Math.sin(angle));
    tree.add(ball);
  }
  const topper = new THREE.Mesh(new THREE.OctahedronGeometry(0.055), gold);
  topper.position.y = 0.675;
  tree.add(topper);
  return tree;
}

function placeChristmasDisplays() {
  const tree = makeChristmasTree();
  const block = new THREE.BoxGeometry(1, 1, 1);
  const plinthMaterial = new THREE.MeshStandardMaterial({ color: '#b6293f' });
  const wrapping = new THREE.MeshStandardMaterial({ color: '#197857' });
  const ribbon = new THREE.MeshStandardMaterial({ color: '#ffd157' });
  for (const [z, width, depth] of [[-3.4, 2.8, 3.05], [7.52, 2.8, 1.65]]) {
    const display = new THREE.Group();
    display.position.set(0.13, ROAD_Y, z);
    world.add(display);
    // The visible parcel spans the gap between the furniture on either side.
    const plinth = new THREE.Mesh(block, plinthMaterial);
    plinth.scale.set(width, 0.32, depth);
    plinth.position.y = 0.16;
    display.add(plinth);
    for (const [w, d] of [[width, 0.14], [0.14, depth]]) {
      const band = new THREE.Mesh(block, ribbon);
      band.scale.set(w + 0.01, 0.33, d + 0.01);
      band.position.y = 0.16;
      display.add(band);
    }
    const pine = tree.clone();
    pine.scale.setScalar(2.6);
    pine.position.y = 0.33;
    display.add(pine);
    for (const sign of [-1, 1]) {
      const gift = new THREE.Mesh(block, wrapping);
      gift.scale.set(0.44, 0.4, 0.44);
      gift.position.set(sign * 0.9, 0.52, 0);
      display.add(gift);
    }
    display.updateMatrixWorld(true);
    addCollider(new THREE.Box3().setFromObject(plinth));
    display.traverse((o) => {
      if (o.isMesh) addCameraOccluder(o, new THREE.Box3().setFromObject(o));
    });
  }
}

const startPoint = trackCurve.getPointAt(0);
const startTangent = trackCurve.getTangentAt(0).normalize();
const startSide = new THREE.Vector3(-startTangent.z, 0, startTangent.x);

function makeStartLine() {
  const point = startPoint, tangent = startTangent, side = startSide;
  const group = new THREE.Group();
  group.position.copy(point);
  group.position.y = ROAD_Y;

  const material = new THREE.MeshStandardMaterial({ color: '#53d9c4', roughness: 0.35, emissive: '#123d36', metalness: 0.15 });
  const postGeometry = new THREE.BoxGeometry(0.07, 0.78, 0.07);
  const postLeft = new THREE.Mesh(postGeometry, material);
  const postRight = new THREE.Mesh(postGeometry, material);
  postLeft.position.set(side.x * ROAD_WIDTH * 0.53, 0.39, side.z * ROAD_WIDTH * 0.53);
  postRight.position.set(-side.x * ROAD_WIDTH * 0.53, 0.39, -side.z * ROAD_WIDTH * 0.53);
  group.add(postLeft, postRight);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(ROAD_WIDTH * 1.25, 0.13, 0.13), material);
  bar.position.y = 0.78;
  bar.rotation.y = Math.atan2(-side.z, side.x);
  group.add(bar);

  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 256;
  labelCanvas.height = 64;
  const ctx = labelCanvas.getContext('2d');
  ctx.fillStyle = '#163878';
  ctx.fillRect(0, 0, labelCanvas.width, labelCanvas.height);
  ctx.fillStyle = '#ffe064';
  ctx.font = 'bold 25px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('START', 128, 32);
  const labelTexture = new THREE.CanvasTexture(labelCanvas);
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(1.05, 0.26),
    new THREE.MeshBasicMaterial({ map: labelTexture, side: THREE.DoubleSide, transparent: true })
  );
  label.position.y = 0.94;
  label.rotation.y = Math.atan2(-tangent.x, -tangent.z);
  group.add(label);

  const flagColors = ['#ff4e58', '#ffcc3c', '#43c9ea', '#986bdf'];
  for (let j = 0; j < 8; j++) {
    const flag = new THREE.Mesh(
      new THREE.CircleGeometry(0.06, 3, -Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: flagColors[j % 4], side: THREE.DoubleSide })
    );
    flag.position.copy(side).multiplyScalar((j - 3.5) * 0.12);
    flag.position.y = 0.69;
    flag.rotation.y = label.rotation.y;
    group.add(flag);
  }

  world.add(group);
  const stripe = new THREE.Group();
  stripe.position.copy(point);
  stripe.position.y = ROAD_Y + 0.015;
  stripe.rotation.y = Math.atan2(-side.z, side.x);
  const count = 8;
  const tileSize = ROAD_WIDTH / count;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 2; j++) {
      const mat = new THREE.MeshBasicMaterial({ color: (i + j) % 2 ? '#f5f5ee' : '#27312e' });
      const tile = new THREE.Mesh(new THREE.BoxGeometry(tileSize, 0.015, 0.18), mat);
      tile.position.set((i - (count - 1) / 2) * tileSize, 0, (j - 0.5) * 0.18);
      stripe.add(tile);
    }
  }
  world.add(stripe);
}

function getCell(x, z) {
  return `${Math.floor(x / CELL_SIZE)},${Math.floor(z / CELL_SIZE)}`;
}

function addCollider(box3, tangent = null) {
  const collider = {
    tangent,
    minX: box3.min.x, maxX: box3.max.x,
    minZ: box3.min.z, maxZ: box3.max.z,
    minY: box3.min.y, maxY: box3.max.y
  };
  colliders.push(collider);
  const minCellX = Math.floor(collider.minX / CELL_SIZE);
  const maxCellX = Math.floor(collider.maxX / CELL_SIZE);
  const minCellZ = Math.floor(collider.minZ / CELL_SIZE);
  const maxCellZ = Math.floor(collider.maxZ / CELL_SIZE);
  for (let x = minCellX; x <= maxCellX; x++) {
    for (let z = minCellZ; z <= maxCellZ; z++) {
      const key = `${x},${z}`;
      if (!colliderGrid.has(key)) colliderGrid.set(key, []);
      colliderGrid.get(key).push(collider);
    }
  }
}

function hasAncestorName(object, names) {
  for (let current = object; current; current = current.parent) {
    const name = current.name.toLowerCase();
    if (names.some((part) => name.includes(part))) return true;
  }
  return false;
}

function buildColliders(root) {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry) return;
    bounds.setFromObject(object);
    const isChair = hasAncestorName(object, ['chair']);
    // The export batches the three oak door leaves by material, not under their named door frames.
    const isWall = object.parent?.name === 'Perimeter__rooms__columns__Office__oak__3' ||
      hasAncestorName(object, WALL_COLLISION_NAMES);
    let height = bounds.max.y - bounds.min.y;

    if (isChair && height < 0.08) {
      // Chair footprints in this GLB are flat, so give them a solid collision height.
      const centerX = (bounds.min.x + bounds.max.x) / 2;
      const centerZ = (bounds.min.z + bounds.max.z) / 2;
      const halfWidth = (bounds.max.x - bounds.min.x) * FLAT_CHAIR_COLLISION_SCALE / 2;
      const halfDepth = (bounds.max.z - bounds.min.z) * FLAT_CHAIR_COLLISION_SCALE / 2;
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
      cameraBlockers.push({
        minX: bounds.min.x, maxX: bounds.max.x,
        minY: bounds.min.y, maxY: bounds.max.y,
        minZ: bounds.min.z, maxZ: bounds.max.z
      });
    } else if (!isWall && !hasAncestorName(object, OCCLUDER_SKIP_NAMES) &&
        bounds.max.y > 0.14 && bounds.min.y < 1.85 &&
        height > 0.002 && width < 8 && depth < 8) {
      addCameraOccluder(object, bounds);
    }
    if (bounds.max.y < carBase || bounds.min.y > carTop) return;
    if (height < 0.08) return;
    if ((!wallCollider && (width < 0.22 || depth < 0.22)) ||
        (!wallCollider && (width > 18 || depth > 18))) return;
    addCollider(bounds);
  });
}

function blockingCollider(position, heading) {
  const keys = new Set();
  const broadphaseRadius = Math.hypot(CAR_HALF_WIDTH, CAR_HALF_LENGTH);
  const minX = Math.floor((position.x - broadphaseRadius) / CELL_SIZE);
  const maxX = Math.floor((position.x + broadphaseRadius) / CELL_SIZE);
  const minZ = Math.floor((position.z - broadphaseRadius) / CELL_SIZE);
  const maxZ = Math.floor((position.z + broadphaseRadius) / CELL_SIZE);
  for (let x = minX; x <= maxX; x++) {
    for (let z = minZ; z <= maxZ; z++) keys.add(`${x},${z}`);
  }

  const carBottom = position.y;
  const carTop = position.y + CAR_COLLISION_HEIGHT;
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  for (const key of keys) {
    for (const item of colliderGrid.get(key) || []) {
      if (item.maxY < carBottom || item.minY > carTop) continue;

      const centerX = (item.minX + item.maxX) / 2;
      const centerZ = (item.minZ + item.maxZ) / 2;
      const halfX = (item.maxX - item.minX) / 2;
      const halfZ = (item.maxZ - item.minZ) / 2;
      const deltaX = centerX - position.x;
      const deltaZ = centerZ - position.z;
      const overlapsWorldX = Math.abs(deltaX) <= halfX + CAR_HALF_WIDTH * Math.abs(cos) + CAR_HALF_LENGTH * Math.abs(sin);
      const overlapsWorldZ = Math.abs(deltaZ) <= halfZ + CAR_HALF_WIDTH * Math.abs(sin) + CAR_HALF_LENGTH * Math.abs(cos);
      const overlapsCarX = Math.abs(deltaX * cos - deltaZ * sin) <= CAR_HALF_WIDTH + halfX * Math.abs(cos) + halfZ * Math.abs(sin);
      const overlapsCarZ = Math.abs(deltaX * sin + deltaZ * cos) <= CAR_HALF_LENGTH + halfX * Math.abs(sin) + halfZ * Math.abs(cos);
      if (overlapsWorldX && overlapsWorldZ && overlapsCarX && overlapsCarZ) return item;
    }
  }
  return null;
}

function cameraViewBlocked(origin, target) {
  const direction = target.clone().sub(origin);
  const viewLength = direction.length();
  cameraRay.set(origin, direction.normalize());

  for (const blocker of cameraBlockers) {
    cameraBlockerBounds.min.set(blocker.minX, blocker.minY, blocker.minZ);
    cameraBlockerBounds.max.set(blocker.maxX, blocker.maxY, blocker.maxZ);
    const hit = cameraRay.intersectBox(cameraBlockerBounds, cameraRayPoint);
    if (hit && origin.distanceTo(hit) < viewLength - 0.12) return true;
  }
  return false;
}

function nearestTrackDistance(position) {
  let best = Infinity;
  for (const point of trackSamplePoints) {
    const dx = point.x - position.x;
    const dz = point.z - position.z;
    const distance = dx * dx + dz * dz;
    if (distance < best) best = distance;
  }
  return Math.sqrt(best);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  toastTimer = 1.1;
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const wholeSeconds = Math.floor(seconds % 60);
  const milliseconds = Math.floor((seconds % 1) * 1000);
  return `${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`;
}

function resetRace() {
  const start = trackCurve.getPointAt(0);
  const direction = trackCurve.getTangentAt(0).normalize();
  car.position.set(start.x, ROAD_Y + 0.02, start.z);
  yaw = Math.atan2(-direction.x, -direction.z);
  car.rotation.y = yaw;
  speed = 0;
  driftCharge = 0;
  driftBoostTimer = 0;
  driftParticleTimer = 0;
  lateralSpeed = 0;
  enginePhase = 0;
  car.scale.x = 1;
  collectedCoins = 0;
  coins.forEach((coin) => {
    coin.collected = false;
    coin.mesh.visible = true;
  });
  coinValue.textContent = '0';
  elapsed = 0;
  countdownValue = 0;
  countdownTimer = 0;
  offTrack = false;
  finished = false;
  timeValue.textContent = formatTime(0);
  statusLine.textContent = '準備好起跑';
  setKimchiAnimation('WaveFlag');
}

function startRace() {
  if (!trackReady || !carReady || coins.length !== COIN_GOAL) return;
  if (finished) resetRace();
  racing = false;
  paused = false;
  countdownValue = 3;
  updateMusic();
  countdownTimer = 1;
  overlay.classList.add('hidden');
  statusLine.textContent = '準備起跑';
  showToast('3');
}

function updateCountdown(delta) {
  if (countdownValue <= 0 || paused) return;
  countdownTimer -= delta;
  if (countdownTimer > 0) return;

  countdownValue--;
  countdownTimer = 1;
  if (countdownValue > 0) {
    showToast(String(countdownValue));
  } else {
    racing = true;
    statusLine.textContent = '出發！幫 KIMCHI 搵零食';
    showToast('GO!');
  }
}

function setPaused(value) {
  if ((!racing && !countdownValue) || finished) return;
  paused = value;
  updateMusic();
  if (paused) {
    dialogTitle.textContent = '休息一下';
    dialogCopy.textContent = '任務已暫停。準備好就繼續幫 KIMCHI 搵零食。';
    startButton.textContent = '繼續搵零食';
    overlay.classList.remove('hidden');
  } else {
    overlay.classList.add('hidden');
    statusLine.textContent = '繼續搵零食';
  }
}

function finishRace() {
  finished = true;
  racing = false;
  updateMusic();
  const total = elapsed;
  if (!bestRaceTime || total < bestRaceTime) {
    bestRaceTime = total;
    localStorage.setItem(BEST_TIME_KEY, String(bestRaceTime));
  }
  bestTime.textContent = `本次總時間 ${formatTime(total)} · 最佳總時間 ${formatTime(bestRaceTime)}`;
  dialogTitle.textContent = 'KIMCHI，食零食喇！';
  dialogCopy.textContent = `${COIN_GOAL} 份零食收齊！時間評分：${Math.round(60000 / total)} 分`;
  startButton.textContent = '再玩一次';
  overlay.classList.remove('hidden');
  statusLine.textContent = '零食任務完成';
  showToast('零食收齊！');
  setKimchiAnimation('Dance');
}

function updateCamera() {
  const chaseYaw = yaw - 0.75 * Math.atan2(lateralSpeed, Math.max(1, Math.abs(speed)));
  const forward = new THREE.Vector3(-Math.sin(chaseYaw), 0, -Math.cos(chaseYaw));
  const cameraOffset = new THREE.Vector3(0, CHASE_CAMERA_HEIGHT, 1.65).applyAxisAngle(new THREE.Vector3(0, 1, 0), chaseYaw);
  const anchor = car.position.clone();
  anchor.y += CHASE_CAMERA_HEIGHT;
  const desiredPosition = car.position.clone().add(cameraOffset);
  const direction = desiredPosition.sub(anchor);
  const boomLength = direction.length();
  cameraRay.set(anchor, direction.normalize());
  let safeDistance = boomLength;

  for (const blocker of cameraBlockers) {
    cameraBlockerBounds.min.set(blocker.minX, blocker.minY, blocker.minZ);
    cameraBlockerBounds.max.set(blocker.maxX, blocker.maxY, blocker.maxZ);
    const hit = cameraRay.intersectBox(cameraBlockerBounds, cameraRayPoint);
    if (!hit) continue;
    const hitDistance = anchor.distanceTo(hit);
    safeDistance = Math.min(safeDistance, Math.max(0.1, hitDistance - 0.12));
  }

  camera.position.copy(anchor).addScaledVector(cameraRay.direction, safeDistance);
  const target = car.position.clone().addScaledVector(forward, 0.5);
  target.y += 0.12;
  if (cameraViewBlocked(camera.position, target)) {
    target.copy(car.position);
    target.y += CHASE_CAMERA_HEIGHT * 0.45;
  }
  camera.lookAt(target);
}

function spawnDriftParticle(side, isSpark) {
  const tireSmoke = !isSpark && side !== 0;
  const material = (isSpark ? sparkMaterial : smokeMaterial).clone();
  const mesh = new THREE.Mesh(isSpark ? sparkGeometry : smokeGeometry, material);
  const offset = new THREE.Vector3(side * CAR_HALF_WIDTH * 0.7, 0.025, CAR_HALF_LENGTH * 0.72);
  offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  mesh.position.copy(car.position).add(offset);
  world.add(mesh);

  const backward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const sideways = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const velocity = backward.multiplyScalar(isSpark ? 0.34 : 0.12)
    .addScaledVector(sideways, side * (tireSmoke ? 0.32 : 0.26));
  velocity.y = isSpark ? 0.2 : 0.16;
  const startScale = isSpark ? 0.8 : 0.55;

  driftParticles.push({
    mesh,
    material,
    velocity,
    age: 0,
    duration: isSpark ? 0.32 : tireSmoke ? 0.85 : 0.62,
    startScale,
    endScale: isSpark ? 0.2 : tireSmoke ? 2.9 : 2.2,
    opacity: material.opacity
  });
}

function emitDriftEffect() {
  for (const side of [-1, 1]) {
    spawnDriftParticle(side, false);
    spawnDriftParticle(side, true);
  }
}

function updateDriftEffects(delta) {
  for (let i = driftParticles.length - 1; i >= 0; i--) {
    const particle = driftParticles[i];
    particle.age += delta;
    const progress = Math.min(particle.age / particle.duration, 1);
    particle.mesh.position.addScaledVector(particle.velocity, delta);
    const scale = THREE.MathUtils.lerp(particle.startScale, particle.endScale, progress);
    particle.mesh.scale.setScalar(scale);
    particle.material.opacity = particle.opacity * (1 - progress);
    if (progress === 1) {
      world.remove(particle.mesh);
      particle.material.dispose();
      driftParticles.splice(i, 1);
    }
  }
}

function steerCar(turn) {
  if (!turn) return;
  let allowed = turn;
  if (blockingCollider(car.position, yaw + turn)) {
    let blocked = turn;
    allowed = 0;
    for (let i = 0; i < 6; i++) {
      const mid = (allowed + blocked) / 2;
      if (blockingCollider(car.position, yaw + mid)) blocked = mid;
      else allowed = mid;
    }
  }
  yaw += allowed;
  car.rotation.y = yaw;
}

function moveCar(next) {
  const displacement = next.clone().sub(car.position);
  const steps = Math.max(1, Math.ceil(displacement.length() / CAR_HALF_WIDTH));
  displacement.divideScalar(steps);
  let collided = false;
  for (let i = 0; i < steps; i++) {
    const step = car.position.clone().add(displacement);
    const obstacle = blockingCollider(step, yaw);
    if (!obstacle) {
      car.position.copy(step);
      continue;
    }
    collided = true;
    const slides = [new THREE.Vector3(displacement.x, 0, 0), new THREE.Vector3(0, 0, displacement.z)];
    slides.sort((a, b) => b.lengthSq() - a.lengthSq());
    if (obstacle.tangent) slides.unshift(displacement.clone().projectOnVector(obstacle.tangent));
    const slide = slides.find((offset) => offset.lengthSq() > 1e-12 &&
      !blockingCollider(step.copy(car.position).add(offset), yaw));
    if (!slide) {
      speed = 0;
      break;
    }
    car.position.add(slide);
  }
  return collided;
}

function updateDrive(delta) {
  if (!racing || paused || !trackReady || !carReady || finished) return;
  const brake = keyState.has('KeyS') || keyState.has('ArrowDown');
  const driftPedal = keyState.has('DriftPedal');
  const accelerate = (keyState.has('KeyW') || keyState.has('ArrowUp') || driftPedal) && !((touchDrive.matches || driftPedal) && brake);
  const left = keyState.has('KeyA') || keyState.has('ArrowLeft');
  const right = keyState.has('KeyD') || keyState.has('ArrowRight');
  const handbrake = keyState.has('Space');
  const steering = Number(right) - Number(left);
  const isDrifting = steering !== 0 && ((driftPedal && speed > 0 && !brake) ||
    (handbrake && Math.abs(speed) > 2));
  setDriftSfx(isDrifting);
  if (isDrifting || speed > 1) {
    driftParticleTimer += delta;
    const interval = isDrifting ? 0.075 : 0.22;
    if (driftParticleTimer >= interval) {
      driftParticleTimer %= interval;
      if (isDrifting) emitDriftEffect();
      else spawnDriftParticle(0, false);
    }
  } else {
    driftParticleTimer = 0;
  }

  if (accelerate) speed += 1.8 * delta;
  else if (brake) speed -= (speed > 0 ? 11 : 4.5) * delta;
  else speed *= Math.exp(-(handbrake ? 4.2 : 1.2) * delta);

  if (isDrifting) {
    driftCharge = Math.min(1.2, driftCharge + delta);
  } else if (driftCharge > 0) {
    if (driftCharge >= 0.35 && (!touchDrive.matches || accelerate)) {
      speed += Math.min(0.5, driftCharge * 1.4);
      driftBoostTimer = 0.8;
      showToast('DRIFT BOOST!');
    }
    driftCharge = 0;
  }
  driftBoostTimer = Math.max(0, driftBoostTimer - delta);

  offTrack = nearestTrackDistance(car.position) > ROAD_WIDTH * 0.65;
  const cruiseLimit = 3;
  const maxSpeed = (offTrack ? 1.8 : cruiseLimit) + (driftBoostTimer > 0 ? 0.38 : 0);
  speed = THREE.MathUtils.clamp(speed, -2.7, maxSpeed);
  if (handbrake && Math.abs(speed) > 2.5) speed *= Math.exp(-1.7 * delta);

  const speedRatio = Math.min(Math.abs(speed) / cruiseLimit, 1);
  steerCar(-steering * Math.sign(speed || 1) * (0.35 + speedRatio * 1.45) * (isDrifting ? 1.4 : 1) * delta);

  const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const next = car.position.clone().addScaledVector(forward, speed * delta);
  const targetSlip = isDrifting ? -steering * Math.min(1.85, 0.55 * Math.abs(speed)) : 0;
  lateralSpeed = THREE.MathUtils.damp(lateralSpeed, targetSlip, isDrifting ? 9 : 12, delta);
  if (Math.abs(lateralSpeed) > 0.001) {
    const sideSlip = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    next.addScaledVector(sideSlip, lateralSpeed * delta);
  }
  next.y = ROAD_Y + 0.02;

  const collided = moveCar(next);
  if (collided) {
    lateralSpeed = 0;
  }

  for (const wheel of wheelMeshes) wheel.rotation.x += speed * delta * 2.3;
  if (collided) {
    statusLine.textContent = '撞到障礙物 — 調整方向繼續！';
  } else if (offTrack) {
    statusLine.textContent = '偏離賽道 — 回到紅白路肩內加速！';
  } else if (Math.abs(speed) < 0.2) {
    statusLine.textContent = touchDrive.matches ? (brake ? '煞車 / 倒車中' : '按住 ▲ 加速') : 'W / ↑ 加速';
  } else {
    statusLine.textContent = `幫 KIMCHI 收齊 ${COIN_GOAL} 份零食`;
  }

  timeValue.textContent = formatTime(elapsed);
}

function updateCoins(delta) {
  for (const coin of coins) {
    if (coin.collected) continue;
    coin.phase += delta * 2.4;
    coin.mesh.rotation.y += delta * 2.2;
    coin.mesh.position.y = coin.baseY + Math.sin(coin.phase) * 0.015 * MINI_SCALE;
    if (!racing || paused) continue;

    const dx = coin.mesh.position.x - car.position.x;
    const dz = coin.mesh.position.z - car.position.z;
    const dy = coin.mesh.position.y - (car.position.y + 0.1 * MINI_SCALE);
    if (dx * dx + dz * dz < (0.19 * MINI_SCALE) ** 2 && Math.abs(dy) < 0.28 * MINI_SCALE) {
      coin.collected = true;
      coin.mesh.visible = false;
      collectedCoins++;
      coinValue.textContent = String(collectedCoins);
      playPickupSfx();
      if (collectedCoins === COIN_GOAL) {
        finishRace();
        return;
      }
      showToast('零食 +1');
    }
  }
}

function animate() {
  const frameTime = clock.getDelta();
  const delta = Math.min(frameTime, 0.045);
  if (racing && !paused) elapsed += frameTime;
  updateCountdown(delta);
  updateDrive(delta);
  if (reducedMotion.matches || finished) {
    car.scale.x = 1;
  } else if (carReady && !paused && (racing || countdownValue > 0)) {
    enginePhase = (enginePhase + delta * (10 + Math.abs(speed))) % (Math.PI * 2);
    car.scale.x = 1 + 0.016 * (1 - Math.cos(enginePhase));
  }
  updateCoins(delta);
  updateDriftEffects(delta);
  if (kimchiMixer && !paused) kimchiMixer.update(delta);
  updateCamera();
  updateCameraOcclusion(delta);
  if (toastTimer > 0) {
    toastTimer -= delta;
    if (toastTimer <= 0) toast.classList.remove('visible');
  }
  renderer.render(scene, camera);
}

function handleKey(event, pressed) {
  const key = event.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(key)) event.preventDefault();
  if (pressed) keyState.add(key);
  else keyState.delete(key);
  if (pressed && key === 'Escape') setPaused(!paused);
}

window.addEventListener('keydown', (event) => handleKey(event, true));
window.addEventListener('keyup', (event) => handleKey(event, false));
window.addEventListener('blur', () => {
  keyState.clear();
  setDriftSfx(false);
});
startButton.addEventListener('click', () => paused ? setPaused(false) : startRace());
musicButton.addEventListener('click', () => {
  musicButton.setAttribute('aria-pressed', String(musicButton.getAttribute('aria-pressed') !== 'true'));
  updateMusic();
});
pauseButton.addEventListener('click', () => setPaused(!paused));

document.querySelectorAll('[data-key]').forEach((button) => {
  const key = button.dataset.key;
  const press = (event) => { event.preventDefault(); keyState.add(key); };
  const release = (event) => { event.preventDefault(); keyState.delete(key); };
  button.addEventListener('pointerdown', press);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointerleave', release);
  button.addEventListener('pointercancel', release);
});

new ResizeObserver(() => {
  camera.aspect = game.clientWidth / game.clientHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(game.clientWidth, game.clientHeight, false);
}).observe(game);

if (bestRaceTime > 0) bestTime.textContent = `個人最佳總時間 ${formatTime(bestRaceTime)}`;

function updateLoadingState() {
  if (!trackReady || !carReady || coins.length !== COIN_GOAL) return;
  loading.classList.add('hidden');
  startButton.disabled = false;
  startButton.textContent = '出發搵零食';
  statusLine.textContent = 'KIMCHI 等緊食零食！';
  updateCamera(1);
}

function showAssetLoadError(title, message, error) {
  console.error(message, error);
  loading.classList.add('hidden');
  dialogTitle.textContent = title;
  dialogCopy.textContent = message;
  startButton.textContent = '重新載入';
  startButton.disabled = false;
  startButton.addEventListener('click', () => window.location.reload(), { once: true });
  overlay.classList.remove('hidden');
}

makeRibbon();
makeBendBarriers();
makeStartLine();
placeChristmasDisplays();
resetRace();

const trackLoader = new GLTFLoader();
trackLoader.load('./assets/taiyaki.glb', ({ scene }) => {
  makeCoins(scene);
  updateLoadingState();
}, undefined, (error) => showAssetLoadError('零食載入失敗', '請重新載入零食模型。', error));

trackLoader.load('./assets/kimchi.glb', (gltf) => {
  const kimchi = gltf.scene;
  kimchi.scale.setScalar(1.0 / 1.107);
  kimchi.position.set(-1.05, 0.04, 5.55);
  kimchi.lookAt(4.0, 0.04, 5.55);
  const materials = new Set();
  kimchi.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    o.castShadow = true;
    o.receiveShadow = true;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      materials.add(m);
    }
  });
  for (const m of materials) {
    if (m.map || m.name === 'KIMCHI_Eyelid_Mat') {
      m.color?.multiplyScalar(1.38);
      if (m.emissive) {
        m.emissive.set('#47392c');
        m.emissiveIntensity = 0.20;
      }
      if ('roughness' in m) m.roughness = Math.max(0.68, m.roughness);
      if (m.map) {
        m.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
            #include <map_fragment>
            float catLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            diffuseColor.rgb = mix(vec3(catLuma), diffuseColor.rgb, 0.93);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.05);
          `);
        };
      }
    }
  }
  world.add(kimchi);
  const kimchiShadow = makeContactShadow(0.70, 0.64, 0.44);
  kimchiShadow.position.set(-1.05, 0.046, 5.55);
  world.add(kimchiShadow);
  addCollider(new THREE.Box3(
    new THREE.Vector3(-1.38, 0, 5.25),
    new THREE.Vector3(-0.72, 1.1, 5.85)
  ));
  kimchiMixer = new THREE.AnimationMixer(kimchi);
  for (const clip of gltf.animations) {
    kimchiActions[clip.name] = kimchiMixer.clipAction(clip);
  }
  setKimchiAnimation('WaveFlag');
}, undefined, (error) => console.warn('KIMCHI 模型載入失敗', error));

trackLoader.load(
  './assets/office-track-edited.glb',
  (gltf) => {
    const box = gltf.scene.getObjectByName('Cube');
    if (!box?.isMesh) {
      showAssetLoadError('場景配置失敗', '找不到原有的白色盒子。', new Error('Missing office Cube mesh'));
      return;
    }
    box.position.x = 7.9;
    box.position.z = 3.23;
    gltf.scene.traverse((object) => {
      if (object.name === 'Mesh_229') object.visible = false;
    });
    world.add(gltf.scene);
    buildColliders(gltf.scene);
    trackReady = true;
    updateLoadingState();
  },
  (event) => {
    if (event.total) loadingText.textContent = `載入賽道 ${Math.round(event.loaded / event.total * 100)}%`;
  },
  (error) => {
    showAssetLoadError('賽道載入失敗', '請確認以本資料夾的本機伺服器開啟遊戲，並可連線載入 Three.js。', error);
  }
);

trackLoader.load(
  './assets/car.glb',
  (gltf) => {
    try {
      prepareCarModel(gltf.scene);
      carReady = true;
      updateLoadingState();
    } catch (error) {
      showAssetLoadError('賽車模型載入失敗', '請確認 assets/car.glb 是有效且包含車輛網格的 GLB 檔案。', error);
    }
  },
  undefined,
  (error) => showAssetLoadError('賽車模型載入失敗', '請確認 assets/car.glb 存在，並以本機伺服器開啟遊戲。', error)
);

renderer.setAnimationLoop(animate);
