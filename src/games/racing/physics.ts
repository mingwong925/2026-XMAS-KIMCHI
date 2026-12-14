import * as THREE from "three";

export const ROAD_Y = 0.05;
export const ROAD_WIDTH = 1.05;
export const NORTH_PINCH_ROAD_WIDTH = 0.76;
export const CURB_RED = "#ff423d";
export const COIN_GOAL = 10;
export const FISH_POINTS = 100;
export const LAP_SECTORS = 10;
export const MINI_SCALE = 0.65;
export const CAR_SCALE = MINI_SCALE * 0.86;
export const CAR_TARGET_LENGTH = 0.28 * CAR_SCALE;
export const CAR_COLLISION_HEIGHT = 0.22 * CAR_SCALE;
export const CAR_HALF_WIDTH = 0.088 * CAR_SCALE;
export const CAR_HALF_LENGTH = 0.148 * CAR_SCALE;
export const CHASE_CAMERA_HEIGHT = 0.34;
export const CHASE_CAMERA_BOOM = 0.72;
export const FLAT_CHAIR_COLLISION_SCALE = 0.75;
export const CELL_SIZE = 2.5;
export const TRACK_SAMPLES = 520;
export const CAN_DASH_MAX_SCORE = 10_000_000;
export const WALL_COLLISION_NAMES = ["wall", "partition", "glass", "door", "window"] as const;

// Mobile-first Mario Kart RC handling & boost constants (calibrated to 1:1 office + 10.7-kart-wide trail).
export const BASE_CRUISE_SPEED = 2.3;
export const ACCEL_RATE = 3.8;
export const BRAKE_RATE = 7.0;
export const REVERSE_RATE = 3.6;
export const MAX_REVERSE_SPEED = -1.0;
export const COAST_DECAY = 1.5;
export const OFF_TRACK_SPEED_RATIO = 0.58;
export const OFF_TRACK_DRAG = 4.0;
export const OFF_TRACK_GRIP = 0.8;
export const CURB_ON_TRACK_RATIO = 0.78;
export const COIN_SPEED_BONUS_PER_COIN = 0.007;
export const COIN_PICKUP_BOOST_BONUS = 0.3;
export const COIN_PICKUP_BOOST_DURATION = 0.35;

export const STEER_RAMP_IN_RATE = 11;
export const STEER_RAMP_OUT_RATE = 15;
export const LOW_SPEED_TURN_RATE = 2.65;
export const HIGH_SPEED_TURN_RATE = 2.05;

export const HOP_DURATION = 0.16;
export const HOP_HEIGHT = 0.042;
export const DRIFT_BASE_YAW = 1.9;
export const DRIFT_TIER_THRESHOLDS = [0.4, 1.0, 1.65] as const;

export const DASH_PANEL_PROGRESSES = [0.04, 0.19, 0.33, 0.79] as const;
export const DASH_PANEL_WIDTH = 0.42;
export const DASH_PANEL_LENGTH = 0.78;
export const DASH_PANEL_COOLDOWN = 0.7;
export const DASH_PANEL_BOOST_BONUS = 1.05;
export const DASH_PANEL_BOOST_DURATION = 0.85;

export const WALL_HIT_DURATION = 0.2;
export const WALL_HIT_COOLDOWN = 0.35;
export const WALL_GLANCE_SPEED_FACTOR = 0.78;
export const WRONG_WAY_WARNING_TIME = 1.5;
export const WRONG_WAY_RESCUE_TIME = 4.0;
export const STUCK_RESCUE_TIME = 2.5;
export const STUCK_DISPLACEMENT_THRESHOLD = 0.08;
export const OFF_TRACK_RESCUE_TIME = 10.0;
export const RESCUE_DURATION = 0.75;
export const RESCUE_LIFT_HEIGHT = 0.2;

const DRIFT_TIER_BOOSTS: Readonly<Record<1 | 2 | 3, { readonly bonus: number; readonly duration: number }>> = {
  1: { bonus: 0.55, duration: 0.5 },
  2: { bonus: 0.85, duration: 0.9 },
  3: { bonus: 1.25, duration: 1.4 },
};

export const TRACK_POINTS: readonly (readonly [number, number])[] = [
  [0, 9.6],
  [7.76, 9.6],
  [7.76, 5.42],
  [0.18, 5.42],
  [0.18, 1.24],
  [7.47, 1.24],
  [7.47, -3.14],
  [2.28, -3.14],
  [2.28, -8.01],
  [-1.92, -8.01],
  [-1.92, -3.2],
  [-8.08, -3.2],
  [-8.08, 9.6],
];

export const TRACK_CORNER_RADII: readonly number[] = [
  0,
  1.8,
  2.0,
  1.66,
  1.55,
  2.1,
  2.0,
  2.05,
  1.48,
  1.42,
  2.05,
  2.15,
  2.15,
];

/**
 * Returns the visual & drivable road width at normalized circuit progress `0..1`.
 * Keeps the wide `1.05 m` trail around ~88% of the office and tapers smoothly to
 * `0.78 m` only through the tight north-wall aisle (`prog 0.51..0.64`) so the
 * ribbon never clips the perimeter wall or chairs in the 1:1 office GLB.
 */
export function getRoadWidthAtProgress(progress: number): number {
  const p = ((progress % 1) + 1) % 1;
  const lo = 0.51;
  const flatLo = 0.545;
  const flatHi = 0.605;
  const hi = 0.64;
  if (p <= lo || p >= hi) return ROAD_WIDTH;
  let t = 1;
  if (p < flatLo) t = (p - lo) / (flatLo - lo);
  else if (p > flatHi) t = (hi - p) / (hi - flatHi);
  const eased = t * t * (3 - 2 * t);
  return ROAD_WIDTH - (ROAD_WIDTH - NORTH_PINCH_ROAD_WIDTH) * eased;
}

export type RocketStartGrade = "none" | "early" | "good" | "perfect";
export type DriftTier = 0 | 1 | 2 | 3;

export interface RocketStartResult {
  readonly grade: RocketStartGrade;
  readonly boostBonus: number;
  readonly boostDuration: number;
}

export interface PickupPose {
  readonly progress: number;
  readonly position: THREE.Vector3;
  readonly tangent: THREE.Vector3;
  readonly yaw: number;
}

export interface DashPanelPose {
  readonly index: number;
  readonly progress: number;
  readonly position: THREE.Vector3;
  readonly tangent: THREE.Vector3;
  readonly yaw: number;
  readonly width: number;
  readonly length: number;
}

export interface TrackCircuit {
  readonly curve: THREE.CurvePath<THREE.Vector3>;
  readonly samplePoints: readonly THREE.Vector3[];
  readonly sampleTangents: readonly THREE.Vector3[];
  readonly startPoint: THREE.Vector3;
  readonly startTangent: THREE.Vector3;
  readonly startSide: THREE.Vector3;
  readonly startYaw: number;
  readonly pickups: readonly PickupPose[];
  readonly dashPanels: readonly DashPanelPose[];
}

export interface TrackProjection {
  readonly sampleIndex: number;
  readonly progress: number;
  readonly point: THREE.Vector3;
  readonly tangent: THREE.Vector3;
  readonly yaw: number;
  readonly distance: number;
}

export interface ColliderBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly tangent: THREE.Vector3 | null;
}

export interface CameraBlocker {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface CameraEffects {
  readonly boostAlpha?: number;
  readonly driftDirection?: number;
  readonly shakeX?: number;
  readonly shakeY?: number;
}

export interface DriveInput {
  readonly accelerate: boolean;
  readonly brake: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly handbrake: boolean;
  readonly driftPedal: boolean;
  readonly touchDrive: boolean;
}

export interface DriveState {
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  lateralSpeed: number;
  steerValue: number;
  driftDirection: -1 | 0 | 1;
  driftCharge: number;
  driftTier: DriftTier;
  hopTimer: number;
  hopHeight: number;
  driftHeldPrev: boolean;
  boostTimer: number;
  boostBonus: number;
  boostOffRoadBypass: boolean;
  driftBoostTimer: number;
  coins: number;
  offTrack: boolean;
  offTrackTimer: number;
  wallHitTimer: number;
  wallHitCooldown: number;
  wallHitRecoil: number;
  wrongWayTimer: number;
  wrongWayWarning: boolean;
  stuckTimer: number;
  stuckAnchor: THREE.Vector3;
  rescuing: boolean;
  rescueTimer: number;
  rescueStartPos: THREE.Vector3;
  rescueTargetPos: THREE.Vector3;
  rescueStartYaw: number;
  rescueTargetYaw: number;
  dashPanelCooldowns: number[];
  dashPanelHits: number;
}

export interface DriveStepOutcome {
  readonly collided: boolean;
  readonly isDrifting: boolean;
  readonly boostTriggered: boolean;
  readonly hopTriggered: boolean;
  readonly driftTierAdvanced: DriftTier;
  readonly releasedDriftTier: DriftTier;
  readonly dashPanelTriggered: boolean;
  readonly wallHitTriggered: boolean;
  readonly rescueStarted: "wrong-way" | "stuck" | "off-road" | null;
  readonly rescueCompleted: boolean;
}

export interface MoveCarResult {
  readonly collided: boolean;
  readonly stopped: boolean;
  readonly hitTangent: THREE.Vector3 | null;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const scratchCameraRay = new THREE.Ray();
const scratchRayPoint = new THREE.Vector3();
const scratchBlockerBounds = new THREE.Box3();

export function buildTrackCurve(): TrackCircuit {
  const curve = new THREE.CurvePath<THREE.Vector3>();
  const corners = TRACK_POINTS.map(([x, z]) => new THREE.Vector3(x, ROAD_Y, z));
  let last = corners[0]!;
  for (let i = 1; i < corners.length; i++) {
    const corner = corners[i]!;
    const prev = corners[i - 1]!;
    const next = corners[(i + 1) % corners.length]!;
    const dPrev = corner.distanceTo(prev);
    const dNext = corner.distanceTo(next);
    const uIn = prev.clone().sub(corner).normalize();
    const uOut = next.clone().sub(corner).normalize();
    const cosTurn = THREE.MathUtils.clamp(-uIn.dot(uOut), -1, 1);
    const alpha = Math.acos(cosTurn);
    const desiredRadius = TRACK_CORNER_RADII[i] ?? 1.5;
    const trim = Math.min(desiredRadius, dPrev * 0.49, dNext * 0.49);

    if (alpha > 1e-4 && trim > 1e-4) {
      const entry = corner.clone().addScaledVector(uIn, trim);
      const exit = corner.clone().addScaledVector(uOut, trim);
      const arcRadius = trim / Math.tan(alpha / 2);
      const handle = arcRadius * (4 / 3) * Math.tan(alpha / 4);
      const cp1 = entry.clone().addScaledVector(uIn, -handle);
      const cp2 = exit.clone().addScaledVector(uOut, -handle);
      if (last.distanceToSquared(entry) > 1e-8) {
        curve.add(new THREE.LineCurve3(last, entry));
      }
      curve.add(new THREE.CubicBezierCurve3(entry, cp1, cp2, exit));
      last = exit;
    } else {
      if (last.distanceToSquared(corner) > 1e-8) {
        curve.add(new THREE.LineCurve3(last, corner));
      }
      last = corner;
    }
  }
  if (last.distanceToSquared(corners[0]!) > 1e-8) {
    curve.add(new THREE.LineCurve3(last, corners[0]!));
  }

  const samplePoints = Array.from({ length: TRACK_SAMPLES }, (_, i) => curve.getPointAt(i / TRACK_SAMPLES));
  const sampleTangents = Array.from({ length: TRACK_SAMPLES }, (_, i) =>
    curve.getTangentAt(i / TRACK_SAMPLES).normalize(),
  );
  const startPoint = curve.getPointAt(0);
  const startTangent = curve.getTangentAt(0).normalize();
  const startSide = new THREE.Vector3(-startTangent.z, 0, startTangent.x);
  const startYaw = Math.atan2(-startTangent.x, -startTangent.z);

  const pickups: PickupPose[] = [];
  for (let i = 0; i < COIN_GOAL; i++) {
    const progress = 0.07 + (i / (COIN_GOAL - 1)) * 0.86;
    const point = curve.getPointAt(progress);
    const tangent = curve.getTangentAt(progress).normalize();
    pickups.push({
      progress,
      position: new THREE.Vector3(point.x, ROAD_Y + 0.22 * MINI_SCALE, point.z),
      tangent,
      yaw: Math.atan2(-tangent.x, -tangent.z),
    });
  }

  const dashPanels: DashPanelPose[] = DASH_PANEL_PROGRESSES.map((progress, index) => {
    const point = curve.getPointAt(progress);
    const tangent = curve.getTangentAt(progress).normalize();
    return {
      index,
      progress,
      position: new THREE.Vector3(point.x, ROAD_Y, point.z),
      tangent,
      yaw: Math.atan2(-tangent.x, -tangent.z),
      width: DASH_PANEL_WIDTH,
      length: DASH_PANEL_LENGTH,
    };
  });

  return {
    curve,
    samplePoints,
    sampleTangents,
    startPoint,
    startTangent,
    startSide,
    startYaw,
    pickups,
    dashPanels,
  };
}

export function createDriveState(circuit: TrackCircuit): DriveState {
  const startPos = new THREE.Vector3(circuit.startPoint.x, ROAD_Y + 0.02, circuit.startPoint.z);
  return {
    position: startPos,
    yaw: circuit.startYaw,
    speed: 0,
    lateralSpeed: 0,
    steerValue: 0,
    driftDirection: 0,
    driftCharge: 0,
    driftTier: 0,
    hopTimer: 0,
    hopHeight: 0,
    driftHeldPrev: false,
    boostTimer: 0,
    boostBonus: 0,
    boostOffRoadBypass: false,
    driftBoostTimer: 0,
    coins: 0,
    offTrack: false,
    offTrackTimer: 0,
    wallHitTimer: 0,
    wallHitCooldown: 0,
    wallHitRecoil: 0,
    wrongWayTimer: 0,
    wrongWayWarning: false,
    stuckTimer: 0,
    stuckAnchor: startPos.clone(),
    rescuing: false,
    rescueTimer: 0,
    rescueStartPos: startPos.clone(),
    rescueTargetPos: startPos.clone(),
    rescueStartYaw: circuit.startYaw,
    rescueTargetYaw: circuit.startYaw,
    dashPanelCooldowns: circuit.dashPanels.map(() => 0),
    dashPanelHits: 0,
  };
}

export function getCoinCruiseSpeed(coins: number): number {
  const clamped = Math.min(COIN_GOAL, Math.max(0, coins));
  return BASE_CRUISE_SPEED * (1 + clamped * COIN_SPEED_BONUS_PER_COIN);
}

/**
 * Forgiving Mario Kart World–style Rocket Start evaluation:
 * pressing during "2" gives Perfect, during "1" gives Good, and pressing early
 * simply forfeits the launch boost with zero frustrating engine stall.
 */
export function evaluateRocketStart(
  revHeldAt: number | null,
  throttleHeldAtGo: boolean,
): RocketStartResult {
  if (!throttleHeldAtGo || revHeldAt === null || !Number.isFinite(revHeldAt)) {
    return { grade: "none", boostBonus: 0, boostDuration: 0 };
  }
  if (revHeldAt < 1.05) {
    return { grade: "early", boostBonus: 0, boostDuration: 0 };
  }
  if (revHeldAt <= 1.85) {
    return { grade: "perfect", boostBonus: 1.2, boostDuration: 1.05 };
  }
  if (revHeldAt <= 2.75) {
    return { grade: "good", boostBonus: 0.6, boostDuration: 0.6 };
  }
  return { grade: "none", boostBonus: 0, boostDuration: 0 };
}

export function applyBoost(
  state: DriveState,
  bonusSpeed: number,
  duration: number,
  offRoadBypass: boolean,
): void {
  if (bonusSpeed <= 0 || duration <= 0) return;
  const hadBoost = state.boostTimer > 0;
  state.boostBonus = hadBoost ? Math.max(state.boostBonus, bonusSpeed) : bonusSpeed;
  state.boostTimer = hadBoost ? Math.max(state.boostTimer, duration) : duration;
  state.boostOffRoadBypass = hadBoost ? state.boostOffRoadBypass || offRoadBypass : offRoadBypass;
  state.driftBoostTimer = state.boostTimer;
}

export function applyCoinPickupBoost(state: DriveState): void {
  applyBoost(state, COIN_PICKUP_BOOST_BONUS, COIN_PICKUP_BOOST_DURATION, false);
}

export function projectOntoTrack(position: THREE.Vector3, circuit: TrackCircuit): TrackProjection {
  let bestIndex = 0;
  let bestDistSq = Infinity;
  const samples = circuit.samplePoints;
  for (let i = 0; i < samples.length; i++) {
    const point = samples[i]!;
    const dx = point.x - position.x;
    const dz = point.z - position.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIndex = i;
    }
  }
  const point = samples[bestIndex]!.clone();
  const tangent = circuit.sampleTangents[bestIndex]!.clone();
  return {
    sampleIndex: bestIndex,
    progress: bestIndex / samples.length,
    point,
    tangent,
    yaw: Math.atan2(-tangent.x, -tangent.z),
    distance: Math.sqrt(bestDistSq),
  };
}

export function triggerRescue(state: DriveState, circuit: TrackCircuit): boolean {
  if (state.rescuing) return false;
  const proj = projectOntoTrack(state.position, circuit);
  state.rescuing = true;
  state.rescueTimer = 0;
  state.rescueStartPos.copy(state.position);
  state.rescueTargetPos.set(proj.point.x, ROAD_Y + 0.02, proj.point.z);
  state.rescueStartYaw = state.yaw;
  state.rescueTargetYaw = proj.yaw;
  state.speed = 0;
  state.lateralSpeed = 0;
  state.steerValue = 0;
  state.driftDirection = 0;
  state.driftCharge = 0;
  state.driftTier = 0;
  state.hopTimer = 0;
  state.hopHeight = 0;
  state.boostTimer = 0;
  state.boostBonus = 0;
  state.boostOffRoadBypass = false;
  state.driftBoostTimer = 0;
  state.wallHitTimer = 0;
  state.wallHitCooldown = 0;
  state.wallHitRecoil = 0;
  state.wrongWayTimer = 0;
  state.wrongWayWarning = false;
  state.stuckTimer = 0;
  state.stuckAnchor.copy(state.rescueTargetPos);
  state.offTrack = false;
  state.offTrackTimer = 0;
  return true;
}

export class ColliderGrid {
  private readonly boxes: ColliderBox[] = [];
  private readonly cells = new Map<string, ColliderBox[]>();

  get count(): number {
    return this.boxes.length;
  }

  addBox(box3: THREE.Box3, tangent: THREE.Vector3 | null = null): ColliderBox {
    const collider: ColliderBox = {
      minX: box3.min.x,
      maxX: box3.max.x,
      minY: box3.min.y,
      maxY: box3.max.y,
      minZ: box3.min.z,
      maxZ: box3.max.z,
      tangent: tangent ? tangent.clone() : null,
    };
    this.boxes.push(collider);

    const minCellX = Math.floor(collider.minX / CELL_SIZE);
    const maxCellX = Math.floor(collider.maxX / CELL_SIZE);
    const minCellZ = Math.floor(collider.minZ / CELL_SIZE);
    const maxCellZ = Math.floor(collider.maxZ / CELL_SIZE);
    for (let x = minCellX; x <= maxCellX; x++) {
      for (let z = minCellZ; z <= maxCellZ; z++) {
        const key = `${x},${z}`;
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push(collider);
      }
    }
    return collider;
  }

  clear(): void {
    this.boxes.length = 0;
    this.cells.clear();
  }

  blockingCollider(position: THREE.Vector3, heading: number): ColliderBox | null {
    const keys = new Set<string>();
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
    const absCos = Math.abs(cos);
    const absSin = Math.abs(sin);

    for (const key of keys) {
      const bucket = this.cells.get(key);
      if (!bucket) continue;
      for (const item of bucket) {
        if (item.maxY < carBottom || item.minY > carTop) continue;

        const centerX = (item.minX + item.maxX) / 2;
        const centerZ = (item.minZ + item.maxZ) / 2;
        const halfX = (item.maxX - item.minX) / 2;
        const halfZ = (item.maxZ - item.minZ) / 2;
        const deltaX = centerX - position.x;
        const deltaZ = centerZ - position.z;
        const overlapsWorldX = Math.abs(deltaX) <= halfX + CAR_HALF_WIDTH * absCos + CAR_HALF_LENGTH * absSin;
        const overlapsWorldZ = Math.abs(deltaZ) <= halfZ + CAR_HALF_WIDTH * absSin + CAR_HALF_LENGTH * absCos;
        const overlapsCarX = Math.abs(deltaX * cos - deltaZ * sin) <= CAR_HALF_WIDTH + halfX * absCos + halfZ * absSin;
        const overlapsCarZ = Math.abs(deltaX * sin + deltaZ * cos) <= CAR_HALF_LENGTH + halfX * absSin + halfZ * absCos;
        if (overlapsWorldX && overlapsWorldZ && overlapsCarX && overlapsCarZ) return item;
      }
    }
    return null;
  }
}

export function steerHeading(
  grid: ColliderGrid,
  position: THREE.Vector3,
  yaw: number,
  turn: number,
): number {
  if (!turn) return yaw;
  let allowed = turn;
  if (grid.blockingCollider(position, yaw + turn)) {
    let blocked = turn;
    allowed = 0;
    for (let i = 0; i < 6; i++) {
      const mid = (allowed + blocked) / 2;
      if (grid.blockingCollider(position, yaw + mid)) blocked = mid;
      else allowed = mid;
    }
  }
  return yaw + allowed;
}

export function moveCarWithSlide(
  grid: ColliderGrid,
  position: THREE.Vector3,
  yaw: number,
  next: THREE.Vector3,
): MoveCarResult {
  const displacement = next.clone().sub(position);
  const steps = Math.max(1, Math.ceil(displacement.length() / CAR_HALF_WIDTH));
  displacement.divideScalar(steps);
  let collided = false;
  let stopped = false;
  let hitTangent: THREE.Vector3 | null = null;
  const step = new THREE.Vector3();

  for (let i = 0; i < steps; i++) {
    step.copy(position).add(displacement);
    const obstacle = grid.blockingCollider(step, yaw);
    if (!obstacle) {
      position.copy(step);
      continue;
    }
    collided = true;
    if (!hitTangent && obstacle.tangent && obstacle.tangent.lengthSq() > 1e-8) {
      hitTangent = obstacle.tangent.clone().normalize();
    }
    const slides = [new THREE.Vector3(displacement.x, 0, 0), new THREE.Vector3(0, 0, displacement.z)];
    slides.sort((a, b) => b.lengthSq() - a.lengthSq());
    if (obstacle.tangent) slides.unshift(displacement.clone().projectOnVector(obstacle.tangent));
    const slide = slides.find(
      (offset) => offset.lengthSq() > 1e-12 && !grid.blockingCollider(step.copy(position).add(offset), yaw),
    );
    if (!slide) {
      stopped = true;
      break;
    }
    position.add(slide);
  }
  return { collided, stopped, hitTangent };
}

export function nearestTrackDistance(
  position: THREE.Vector3,
  samplePoints: readonly THREE.Vector3[],
): number {
  let best = Infinity;
  for (const point of samplePoints) {
    const dx = point.x - position.x;
    const dz = point.z - position.z;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq < best) best = distanceSq;
  }
  return Math.sqrt(best);
}

function isSamplePointArray(
  value: readonly THREE.Vector3[] | TrackCircuit,
): value is readonly THREE.Vector3[] {
  return Array.isArray(value);
}

function tierForCharge(charge: number): DriftTier {
  if (charge >= DRIFT_TIER_THRESHOLDS[2]) return 3;
  if (charge >= DRIFT_TIER_THRESHOLDS[1]) return 2;
  if (charge >= DRIFT_TIER_THRESHOLDS[0]) return 1;
  return 0;
}

export function stepDrivePhysics(
  state: DriveState,
  input: DriveInput,
  delta: number,
  grid: ColliderGrid,
  trackSamplesOrCircuit: readonly THREE.Vector3[] | TrackCircuit,
): DriveStepOutcome {
  const circuit = isSamplePointArray(trackSamplesOrCircuit) ? null : trackSamplesOrCircuit;
  const trackSamples = isSamplePointArray(trackSamplesOrCircuit)
    ? trackSamplesOrCircuit
    : trackSamplesOrCircuit.samplePoints;

  // Tick down hit recoil, impact cooldown & dash panel cooldowns.
  if (state.wallHitTimer > 0) {
    const prevTimer = state.wallHitTimer;
    state.wallHitTimer = Math.max(0, state.wallHitTimer - delta);
    state.wallHitRecoil =
      state.wallHitTimer > 0 ? state.wallHitRecoil * (state.wallHitTimer / prevTimer) : 0;
  } else if (state.wallHitRecoil > 0) {
    state.wallHitRecoil = Math.max(0, state.wallHitRecoil - delta / WALL_HIT_DURATION);
  }
  if (state.wallHitCooldown > 0) {
    state.wallHitCooldown = Math.max(0, state.wallHitCooldown - delta);
  }
  for (let i = 0; i < state.dashPanelCooldowns.length; i++) {
    const cd = state.dashPanelCooldowns[i] ?? 0;
    if (cd > 0) state.dashPanelCooldowns[i] = Math.max(0, cd - delta);
  }

  // Smooth 0.75 s Rescue lift onto nearest centerline facing forward.
  if (state.rescuing) {
    state.rescueTimer += delta;
    const t = Math.min(1, state.rescueTimer / RESCUE_DURATION);
    const eased = t * t * (3 - 2 * t);
    state.position.x = THREE.MathUtils.lerp(state.rescueStartPos.x, state.rescueTargetPos.x, eased);
    state.position.z = THREE.MathUtils.lerp(state.rescueStartPos.z, state.rescueTargetPos.z, eased);
    state.position.y = ROAD_Y + 0.02 + Math.sin(t * Math.PI) * RESCUE_LIFT_HEIGHT;

    let yawDelta = ((state.rescueTargetYaw - state.rescueStartYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    state.yaw = state.rescueStartYaw + yawDelta * eased;

    let rescueCompleted = false;
    if (t >= 1) {
      state.position.copy(state.rescueTargetPos);
      state.yaw = state.rescueTargetYaw;
      state.rescuing = false;
      state.rescueTimer = 0;
      state.offTrack = false;
      state.stuckAnchor.copy(state.position);
      rescueCompleted = true;
    }
    state.driftHeldPrev = input.driftPedal || input.handbrake;
    return {
      collided: false,
      isDrifting: false,
      boostTriggered: false,
      hopTriggered: false,
      driftTierAdvanced: 0,
      releasedDriftTier: 0,
      dashPanelTriggered: false,
      wallHitTriggered: false,
      rescueStarted: null,
      rescueCompleted,
    };
  }

  // Track surface check with forgiving curb tolerance matching local road width.
  const projection = circuit ? projectOntoTrack(state.position, circuit) : null;
  const trackDist = projection ? projection.distance : nearestTrackDistance(state.position, trackSamples);
  const localRoadWidth = projection ? getRoadWidthAtProgress(projection.progress) : ROAD_WIDTH;
  state.offTrack = trackDist > localRoadWidth * CURB_ON_TRACK_RATIO;
  // Continuous off-road timer: force the same rescue as manual "R" after 10 s away from the road.
  // Any on-road tick resets it, so brief curb excursions and Dash-Panel cuts never stack up.
  if (state.offTrack) {
    state.offTrackTimer += delta;
  } else {
    state.offTrackTimer = 0;
  }

  // Decay existing boost timer before evaluating fresh triggers this tick.
  if (state.boostTimer > 0) {
    state.boostTimer = Math.max(0, state.boostTimer - delta);
    if (state.boostTimer === 0) {
      state.boostBonus = 0;
      state.boostOffRoadBypass = false;
    }
  }

  const brake = input.brake;
  const driftPedal = input.driftPedal;
  const handbrake = input.handbrake;
  const driftButtonHeld = driftPedal || handbrake;
  const driftJustPressed = driftButtonHeld && !state.driftHeldPrev;
  state.driftHeldPrev = driftButtonHeld;

  // Smooth steering ramp-in (0.09 s to full lock, brisk return to centre).
  const rawSteering = Number(input.right) - Number(input.left);
  const steerRate = rawSteering !== 0 ? STEER_RAMP_IN_RATE : STEER_RAMP_OUT_RATE;
  const steerDiff = rawSteering - state.steerValue;
  const maxSteerStep = steerRate * delta;
  if (Math.abs(steerDiff) <= maxSteerStep) {
    state.steerValue = rawSteering;
  } else {
    state.steerValue += Math.sign(steerDiff) * maxSteerStep;
  }

  // Tactile 0.16 s hop on rising edge of DriftPedal / Space while moving.
  let hopTriggered = false;
  if (driftJustPressed && state.hopTimer <= 0 && state.speed > 0.7) {
    state.hopTimer = HOP_DURATION;
    hopTriggered = true;
  }
  if (state.hopTimer > 0) {
    state.hopTimer = Math.max(0, state.hopTimer - delta);
    const hopPhase = 1 - state.hopTimer / HOP_DURATION;
    state.hopHeight = Math.sin(hopPhase * Math.PI) * HOP_HEIGHT;
  } else {
    state.hopHeight = 0;
  }

  // Committed 2-thumb drift + optional desktop brake-drift + 3-tier Mini-Turbo.
  const canDriftHold = driftButtonHeld && (!brake || (handbrake && !driftPedal));
  let boostTriggered = false;
  let releasedDriftTier: DriftTier = 0;
  let driftTierAdvanced: DriftTier = 0;
  const prevDriftCharge = state.driftCharge;
  const prevDriftTier = state.driftTier;

  if (state.driftDirection === 0) {
    if (canDriftHold && rawSteering !== 0 && state.speed >= 1.0) {
      state.driftDirection = rawSteering > 0 ? 1 : -1;
    }
  }

  if (state.driftDirection !== 0) {
    if (!canDriftHold) {
      // Release drift -> fire earned Mini-Turbo tier cleanly.
      const earnedTier = state.driftTier;
      if (earnedTier !== 0) {
        const tierBoost = DRIFT_TIER_BOOSTS[earnedTier];
        applyBoost(state, tierBoost.bonus, tierBoost.duration, false);
        boostTriggered = true;
        releasedDriftTier = earnedTier;
      }
      state.driftDirection = 0;
      state.driftCharge = 0;
      state.driftTier = 0;
    } else if (state.speed < 0.85) {
      // Speed dropped too low to sustain drift.
      state.driftDirection = 0;
      state.driftCharge = 0;
      state.driftTier = 0;
    } else {
      // Charge Mini-Turbo (MK8DX 5 vs 2 style: turning in charges fastest, neutral preserves & builds, counter-steer widens).
      const steerAlignment = rawSteering * state.driftDirection;
      const chargeRate = steerAlignment > 0 ? 1.5 : steerAlignment === 0 ? 1.0 : 0.55;
      state.driftCharge = Math.min(2.2, state.driftCharge + chargeRate * delta);
      const nextTier = tierForCharge(state.driftCharge);
      if (nextTier > state.driftTier) {
        driftTierAdvanced = nextTier;
      }
      state.driftTier = nextTier;
    }
  }

  const isDrifting = state.driftDirection !== 0;
  const isBrakeDrifting = isDrifting && brake && handbrake && !driftPedal;
  const accelerate = (input.accelerate || driftPedal) && !brake;

  // Check physical Dash Panels on the circuit (bypasses off-road drag!).
  let dashPanelTriggered = false;
  if (circuit) {
    for (const panel of circuit.dashPanels) {
      const cd = state.dashPanelCooldowns[panel.index] ?? 0;
      if (cd > 0) continue;
      const dx = state.position.x - panel.position.x;
      const dz = state.position.z - panel.position.z;
      const along = dx * panel.tangent.x + dz * panel.tangent.z;
      const across = dx * -panel.tangent.z + dz * panel.tangent.x;
      if (
        Math.abs(along) <= panel.length * 0.5 + CAR_HALF_LENGTH &&
        Math.abs(across) <= panel.width * 0.5 + CAR_HALF_WIDTH
      ) {
        state.dashPanelCooldowns[panel.index] = DASH_PANEL_COOLDOWN;
        state.dashPanelHits += 1;
        applyBoost(state, DASH_PANEL_BOOST_BONUS, DASH_PANEL_BOOST_DURATION, true);
        dashPanelTriggered = true;
      }
    }
  }

  // Speed & boost economy with off-road asymmetry.
  const coinCruiseSpeed = getCoinCruiseSpeed(state.coins);
  const offTrackCap = coinCruiseSpeed * OFF_TRACK_SPEED_RATIO;
  const boostActive = state.boostTimer > 0;
  const bypassOffRoad = boostActive && state.boostOffRoadBypass;

  const targetMaxSpeed =
    state.offTrack && !bypassOffRoad
      ? offTrackCap
      : coinCruiseSpeed + (boostActive ? state.boostBonus : 0);

  if (isBrakeDrifting) {
    state.speed *= Math.exp(-2.0 * delta);
    if (state.speed < 0.9) state.speed = 0.9;
  } else if (boostActive && !brake && (!state.offTrack || bypassOffRoad)) {
    const boostAccel = ACCEL_RATE + 7.5;
    if (state.speed < targetMaxSpeed) {
      state.speed = Math.min(targetMaxSpeed, state.speed + boostAccel * delta);
    }
  } else if (accelerate) {
    if (state.speed < targetMaxSpeed) {
      state.speed = Math.min(targetMaxSpeed, state.speed + ACCEL_RATE * delta);
    }
  } else if (brake) {
    state.speed -= (state.speed > 0 ? BRAKE_RATE : REVERSE_RATE) * delta;
  } else {
    state.speed *= Math.exp(-COAST_DECAY * delta);
  }

  if (state.speed > targetMaxSpeed) {
    const dragRate = state.offTrack && !bypassOffRoad ? OFF_TRACK_DRAG : 5.0;
    state.speed = targetMaxSpeed + (state.speed - targetMaxSpeed) * Math.exp(-dragRate * delta);
    if (state.speed - targetMaxSpeed < 0.002) {
      state.speed = targetMaxSpeed;
    }
  }
  state.speed = Math.max(MAX_REVERSE_SPEED, state.speed);
  state.driftBoostTimer = state.boostTimer;

  // Steering yaw: nimble at low speed, steady at top speed, committed tight arc when drifting.
  const gripScale = state.offTrack && !bypassOffRoad ? OFF_TRACK_GRIP : 1.0;
  let turn = 0;
  if (isDrifting) {
    const smoothAlign = state.steerValue * state.driftDirection;
    const alignMult =
      smoothAlign >= 0
        ? THREE.MathUtils.lerp(0.85, 1.48, smoothAlign)
        : THREE.MathUtils.lerp(0.85, 0.3, -smoothAlign);
    const brakeDriftMult = isBrakeDrifting ? 1.2 : 1.0;
    turn = -state.driftDirection * DRIFT_BASE_YAW * alignMult * brakeDriftMult * gripScale * delta;
  } else {
    const absSpeed = Math.abs(state.speed);
    const speedTurnScale = Math.min(1, absSpeed / 0.25);
    const speedRatio = THREE.MathUtils.clamp(absSpeed / BASE_CRUISE_SPEED, 0, 1);
    const baseTurnRate = THREE.MathUtils.lerp(LOW_SPEED_TURN_RATE, HIGH_SPEED_TURN_RATE, speedRatio);
    const boostTurnMult = 1 + 0.25 * THREE.MathUtils.clamp((absSpeed - BASE_CRUISE_SPEED) / 1.25, 0, 1);
    const turnRate = baseTurnRate * boostTurnMult;
    const moveSign = state.speed < -0.05 ? -1 : 1;
    turn = -state.steerValue * moveSign * turnRate * gripScale * speedTurnScale * delta;
  }
  state.yaw = steerHeading(grid, state.position, state.yaw, turn);

  // Move forward + lateral drift slip with swept collision slide.
  const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
  const next = state.position.clone().addScaledVector(forward, state.speed * delta);
  const targetSlip = isDrifting
    ? -state.driftDirection * Math.min(0.42, 0.18 * Math.abs(state.speed))
    : 0;
  state.lateralSpeed = THREE.MathUtils.damp(state.lateralSpeed, targetSlip, isDrifting ? 9 : 12, delta);
  if (Math.abs(state.lateralSpeed) > 0.001) {
    const sideSlip = new THREE.Vector3(Math.cos(state.yaw), 0, -Math.sin(state.yaw));
    next.addScaledVector(sideSlip, state.lateralSpeed * delta);
  }
  next.y = ROAD_Y + 0.02;

  const preHitSpeed = state.speed;
  const { collided, stopped, hitTangent } = moveCarWithSlide(grid, state.position, state.yaw, next);
  let wallHitTriggered = false;
  if (collided) {
    const tangentAlignment = hitTangent
      ? Math.abs(forward.x * hitTangent.x + forward.z * hitTangent.z)
      : 0;
    const shallowBarrierGraze = !stopped && hitTangent !== null && tangentAlignment >= 0.72;
    if (shallowBarrierGraze) {
      // Forgiving curved-barrier graze: preserve drift (pause charge this tick), softly scrub speed,
      // damp outward slip, and guide heading gently toward the aligned barrier tangent.
      if (state.driftDirection !== 0) {
        state.driftCharge = prevDriftCharge;
        state.driftTier = prevDriftTier;
        driftTierAdvanced = 0;
      }
      state.speed *= Math.exp(-1.1 * delta);
      state.lateralSpeed *= 0.6;
      const dotForward = forward.x * hitTangent.x + forward.z * hitTangent.z;
      const alignedX = dotForward >= 0 ? hitTangent.x : -hitTangent.x;
      const alignedZ = dotForward >= 0 ? hitTangent.z : -hitTangent.z;
      const targetYaw = Math.atan2(-alignedX, -alignedZ);
      let yawDiff = ((targetYaw - state.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      const grazeNudge = THREE.MathUtils.clamp(yawDiff, -2.4 * delta, 2.4 * delta);
      state.yaw = steerHeading(grid, state.position, state.yaw, grazeNudge);
    } else {
      state.driftDirection = 0;
      state.driftCharge = 0;
      state.driftTier = 0;
      state.lateralSpeed = 0;
      const freshHardHit = state.wallHitCooldown <= 0 && Math.abs(preHitSpeed) > 0.45;
      if (stopped) {
        state.speed = 0;
      } else if (freshHardHit) {
        state.speed *= WALL_GLANCE_SPEED_FACTOR;
      } else {
        state.speed *= Math.exp(-2.2 * delta);
      }
      if (freshHardHit) {
        wallHitTriggered = true;
        state.wallHitTimer = WALL_HIT_DURATION;
        state.wallHitCooldown = WALL_HIT_COOLDOWN;
        state.wallHitRecoil = Math.min(1, Math.abs(preHitSpeed) / BASE_CRUISE_SPEED);
      }
    }
  }

  // Automatic zero-button Wrong-Way, Stuck & prolonged Off-Road rescue detection.
  let rescueStarted: "wrong-way" | "stuck" | "off-road" | null = null;
  if (circuit && projection) {
    if (state.offTrackTimer >= OFF_TRACK_RESCUE_TIME) {
      if (triggerRescue(state, circuit)) {
        rescueStarted = "off-road";
      }
    }

    if (!rescueStarted) {
      const forwardDot = forward.x * projection.tangent.x + forward.z * projection.tangent.z;
      if (state.speed > 0.35 && forwardDot < -0.35) {
        state.wrongWayTimer += delta;
      } else {
        state.wrongWayTimer = Math.max(0, state.wrongWayTimer - 3 * delta);
      }
      state.wrongWayWarning = state.wrongWayTimer >= WRONG_WAY_WARNING_TIME;
      if (state.wrongWayTimer >= WRONG_WAY_RESCUE_TIME) {
        if (triggerRescue(state, circuit)) {
          rescueStarted = "wrong-way";
        }
      }
    }

    if (!rescueStarted) {
      const tryingToMove = accelerate || brake;
      if (tryingToMove && (collided || stopped)) {
        if (state.stuckTimer === 0) {
          state.stuckAnchor.copy(state.position);
        }
        const moved = Math.hypot(
          state.position.x - state.stuckAnchor.x,
          state.position.z - state.stuckAnchor.z,
        );
        if (moved < STUCK_DISPLACEMENT_THRESHOLD) {
          state.stuckTimer += delta;
          if (state.stuckTimer >= STUCK_RESCUE_TIME) {
            if (triggerRescue(state, circuit)) {
              rescueStarted = "stuck";
            }
          }
        } else {
          state.stuckAnchor.copy(state.position);
          state.stuckTimer = 0;
        }
      } else if (!tryingToMove) {
        state.stuckTimer = 0;
        state.stuckAnchor.copy(state.position);
      } else {
        state.stuckTimer = Math.max(0, state.stuckTimer - 2 * delta);
        if (state.stuckTimer === 0) {
          state.stuckAnchor.copy(state.position);
        }
      }
    }
  }

  return {
    collided,
    isDrifting: state.driftDirection !== 0,
    boostTriggered,
    hopTriggered,
    driftTierAdvanced,
    releasedDriftTier,
    dashPanelTriggered,
    wallHitTriggered,
    rescueStarted,
    rescueCompleted: false,
  };
}

export function isCameraViewBlocked(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  cameraBlockers: readonly CameraBlocker[],
): boolean {
  const direction = target.clone().sub(origin);
  const viewLength = direction.length();
  if (viewLength <= 1e-6) return false;
  scratchCameraRay.set(origin, direction.normalize());

  for (const blocker of cameraBlockers) {
    scratchBlockerBounds.min.set(blocker.minX, blocker.minY, blocker.minZ);
    scratchBlockerBounds.max.set(blocker.maxX, blocker.maxY, blocker.maxZ);
    const hit = scratchCameraRay.intersectBox(scratchBlockerBounds, scratchRayPoint);
    if (hit && origin.distanceTo(hit) < viewLength - 0.12) return true;
  }
  return false;
}

export function computeChaseCamera(
  position: THREE.Vector3,
  yaw: number,
  speed: number,
  lateralSpeed: number,
  cameraBlockers: readonly CameraBlocker[],
  outPosition: THREE.Vector3,
  outTarget: THREE.Vector3,
  effects?: CameraEffects,
): void {
  const boostAlpha = THREE.MathUtils.clamp(effects?.boostAlpha ?? 0, 0, 1);
  const driftDir = THREE.MathUtils.clamp(effects?.driftDirection ?? 0, -1, 1);
  const driftYawOffset = -driftDir * THREE.MathUtils.degToRad(6);
  const chaseYaw = yaw - 0.75 * Math.atan2(lateralSpeed, Math.max(1, Math.abs(speed))) + driftYawOffset;
  const forward = new THREE.Vector3(-Math.sin(chaseYaw), 0, -Math.cos(chaseYaw));
  const boomLengthSetting = CHASE_CAMERA_BOOM + 0.06 * boostAlpha;
  const cameraOffset = new THREE.Vector3(0, CHASE_CAMERA_HEIGHT, boomLengthSetting).applyAxisAngle(
    UP_AXIS,
    chaseYaw,
  );
  const anchor = position.clone();
  anchor.y += CHASE_CAMERA_HEIGHT;
  const desiredPosition = position.clone().add(cameraOffset);
  const direction = desiredPosition.sub(anchor);
  const boomLength = direction.length();
  scratchCameraRay.set(anchor, direction.normalize());
  let safeDistance = boomLength;

  for (const blocker of cameraBlockers) {
    scratchBlockerBounds.min.set(blocker.minX, blocker.minY, blocker.minZ);
    scratchBlockerBounds.max.set(blocker.maxX, blocker.maxY, blocker.maxZ);
    const hit = scratchCameraRay.intersectBox(scratchBlockerBounds, scratchRayPoint);
    if (!hit) continue;
    const hitDistance = anchor.distanceTo(hit);
    safeDistance = Math.min(safeDistance, Math.max(0.1, hitDistance - 0.12));
  }

  outPosition.copy(anchor).addScaledVector(scratchCameraRay.direction, safeDistance);
  outTarget.copy(position).addScaledVector(forward, 0.32);
  outTarget.y += 0.08;
  if (isCameraViewBlocked(outPosition, outTarget, cameraBlockers)) {
    outTarget.copy(position);
    outTarget.y += CHASE_CAMERA_HEIGHT * 0.45;
  }

  const shakeX = effects?.shakeX ?? 0;
  const shakeY = effects?.shakeY ?? 0;
  if (shakeX !== 0 || shakeY !== 0) {
    const right = new THREE.Vector3(Math.cos(chaseYaw), 0, -Math.sin(chaseYaw));
    outPosition.addScaledVector(right, shakeX);
    outPosition.y += shakeY;
  }
}

export function formatRaceTime(seconds: number): string {
  const clamped = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(clamped / 60);
  const wholeSeconds = Math.floor(clamped % 60);
  const milliseconds = Math.floor((clamped % 1) * 1000);
  return `${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0")}`;
}

// Ordered sectors prevent a U-turn at the start from counting as a lap.
export function advanceLap(
  sectors: number,
  before: THREE.Vector3,
  after: THREE.Vector3,
  circuit: TrackCircuit,
): number {
  if (sectors < LAP_SECTORS - 1) {
    const { progress, distance } = projectOntoTrack(after, circuit);
    const next = (sectors + 1) / LAP_SECTORS;
    return progress >= next && progress < next + 1 / LAP_SECTORS && distance <= ROAD_WIDTH
      ? sectors + 1 : sectors;
  }
  const { startPoint, startTangent, startSide } = circuit;
  const line = startPoint.dot(startTangent);
  const from = before.dot(startTangent) - line;
  const to = after.dot(startTangent) - line;
  if (from >= 0 || to < 0) return sectors;
  const crossing = THREE.MathUtils.lerp(before.dot(startSide), after.dot(startSide), -from / (to - from));
  return Math.abs(crossing - startPoint.dot(startSide)) <= ROAD_WIDTH * 0.53 ? LAP_SECTORS : sectors;
}

export function computeCanDashScore(elapsedSeconds: number, fish = 0): number {
  const safeSeconds = Number.isFinite(elapsedSeconds) ? Math.max(0.1, elapsedSeconds) : 60;
  const timePoints = Math.max(1, Math.round(60_000 / safeSeconds));
  return Math.min(CAN_DASH_MAX_SCORE, timePoints + fish * FISH_POINTS);
}
