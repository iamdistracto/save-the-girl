export type VipCommand = 'MOVE' | 'HOLD';
export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';
export type GameOutcome = 'none' | 'victory' | 'vip_lost' | 'agent_down';
export type ThreatArchetype = 'rooftop_sniper' | 'doorway_ambusher' | 'car_flanker';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CoverNode {
  id: string;
  zProgress: number; // 0 to 260m
  x: number;
  z: number;
  label: string;
}

export interface WaveThreatSpec {
  id: string;
  archetype: ThreatArchetype;
  label: string;
  spawnPos: Vec3;
  patrolOffset: Vec3;
  delaySec: number;
}

export interface EncounterWave {
  id: string;
  triggerMeters: number; // Progress meters (0 -> 260) where wave triggers
  zone: 1 | 2 | 3;
  alertText: string;
  threats: WaveThreatSpec[];
}

export interface MissionStatsSnapshot {
  outcome: GameOutcome;
  failureReason: string;
  killerLabel: string;
  failureDistanceRemaining: number;
  completionTimeSec: number;
  shotsFired: number;
  shotsHit: number;
  accuracyPercent: number;
  threatsNeutralized: number;
  bodyBlocks: number;
  civilianPenalties: number;
  score: number;
  rank: 'S' | 'A' | 'B' | 'C';
  vipThankYouQuote?: string;
}

/**
 * Returns the VIP's spoken thank-you dialogue upon reaching the armored extraction SUV at 0m,
 * tailored to the player's earned rank and whether they cleared the alley untouched (0 body-blocks).
 */
export function getVipExtractionQuote(
  rank: 'S' | 'A' | 'B' | 'C',
  bodyBlocks: number
): string {
  if (rank === 'S' && bodyBlocks === 0) {
    return 'Not a single scratch... You cleared the whole alley like a ghost. I owe you my life—thank you.';
  }
  if (rank === 'S') {
    return 'You stepped right into that sniper fire for me... Unbelievable protection. I owe you my life. Thank you.';
  }
  if (rank === 'A') {
    return 'We made it... That crossfire was intense, but you never let them touch me. I owe you my life. Thank you.';
  }
  return 'We made it... I owe you my life. Thank you.';
}

export const TOTAL_ALLEY_LENGTH_M = 260;
export const MAGAZINE_SIZE = 12;
export const RELOAD_DURATION_SEC = 1.2;
export const LASER_LOCK_DURATION_SEC = 2.2;
export const FOCUS_MAX_DURATION_SEC = 2.5;
export const FOCUS_RECHARGE_RATE = 0.38; // per second
export const FOCUS_TIME_SCALE = 0.5;
export const MAX_VEST_ARMOR = 3;

// Brisk tactical escort pacing (~1.5x faster VIP walk & cover sprint speeds)
export const VIP_MOVE_SPEED_MPS = 1.65;
export const VIP_COVER_SPRINT_SPEED_MPS = 5.1;
export const PLAYER_MOVE_SPEED_MPS = 6.2;

export function getZoneForProgress(progressMeters: number): {
  zone: 1 | 2 | 3;
  name: string;
  subtitle: string;
} {
  const clamped = Math.max(0, Math.min(TOTAL_ALLEY_LENGTH_M, progressMeters));
  if (clamped < 80) {
    return {
      zone: 1,
      name: 'ZONE 1 · BACKSTAGE SERVICE EXIT',
      subtitle: 'Dumpsters, steam vents & flickering sodium lamps',
    };
  }
  if (clamped < 180) {
    return {
      zone: 2,
      name: 'ZONE 2 · NEON MID-ALLEY CORRIDOR',
      subtitle: 'Overhead walkways, recessed doorways & civilian traffic',
    };
  }
  return {
    zone: 3,
    name: 'ZONE 3 · EXTRACTION AMBUSH STRETCH',
    subtitle: 'Barricaded choke point to waiting armored SUV',
  };
}

export function getDistanceRemaining(progressMeters: number): number {
  return Math.max(0, Math.round(TOTAL_ALLEY_LENGTH_M - progressMeters));
}

export function formatMissionTimer(seconds: number): string {
  const totalSec = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Checks whether the player's body cylinder intercepts a 3D laser beam segment
 * between a threat's muzzle and the VIP target point.
 */
export function isLaserBodyBlocked(
  muzzle: Vec3,
  vipTarget: Vec3,
  playerFootPos: Vec3,
  playerRadius = 0.68,
  playerHeight = 1.85
): { blocked: boolean; hitFraction: number; interceptPoint: Vec3 } {
  const dx = vipTarget.x - muzzle.x;
  const dy = vipTarget.y - muzzle.y;
  const dz = vipTarget.z - muzzle.z;

  // Check XZ 2D projection distance from player center to laser segment
  const segLenSqXZ = dx * dx + dz * dz;
  if (segLenSqXZ < 0.0001) {
    return { blocked: false, hitFraction: 1, interceptPoint: vipTarget };
  }

  const px = playerFootPos.x - muzzle.x;
  const pz = playerFootPos.z - muzzle.z;
  const rawT = (px * dx + pz * dz) / segLenSqXZ;
  if (rawT < 0.08 || rawT > 0.98) {
    return { blocked: false, hitFraction: 1, interceptPoint: vipTarget };
  }
  const t = Math.max(0.08, Math.min(0.98, rawT));

  const closestX = muzzle.x + dx * t;
  const closestY = muzzle.y + dy * t;
  const closestZ = muzzle.z + dz * t;

  const distSqXZ =
    (playerFootPos.x - closestX) * (playerFootPos.x - closestX) +
    (playerFootPos.z - closestZ) * (playerFootPos.z - closestZ);

  const withinCylinderXZ = distSqXZ <= playerRadius * playerRadius;
  // Allow intercepting both street-level and rooftop sniper angles along the firing corridor
  const withinCorridorY =
    closestY >= playerFootPos.y - 0.2 && closestY <= playerFootPos.y + playerHeight + 2.2;

  if (withinCylinderXZ && withinCorridorY) {
    const vestY = Math.min(closestY, playerFootPos.y + 1.32);
    return {
      blocked: true,
      hitFraction: t,
      interceptPoint: { x: closestX, y: vestY, z: closestZ },
    };
  }

  return {
    blocked: false,
    hitFraction: 1,
    interceptPoint: vipTarget,
  };
}

export function calculateAccuracyPercent(shotsFired: number, shotsHit: number): number {
  if (shotsFired <= 0) return 100;
  return Math.min(100, Math.round((shotsHit / shotsFired) * 100));
}

/**
 * Wraps an angle in radians into [-PI, PI].
 */
export function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Smoothly interpolates an angle in radians using frame-rate-independent exponential damping.
 */
export function dampAngleRad(current: number, target: number, lambda: number, dt: number): number {
  const delta = normalizeAngleRad(target - current);
  const factor = 1 - Math.exp(-lambda * Math.max(0, dt));
  return current + delta * factor;
}

export interface AimAssistCandidate {
  id: string;
  chestPos: Vec3;
  headPos: Vec3;
}

export interface AimAssistResult {
  locked: boolean;
  targetId: string | null;
  frictionMultiplier: number; // 0.52 (strong friction over target) to 1.0 (no friction)
  desiredYaw: number;
  desiredPitch: number;
  deltaYaw: number;
  deltaPitch: number;
  angularDistance: number;
}

/**
 * Calculates magnetic aim-assist & crosshair friction when aiming near an enemy's chest or head.
 */
export function computeAimAssistAdjustment(
  cameraPos: Vec3,
  currentYaw: number,
  currentPitch: number,
  candidates: AimAssistCandidate[],
  coneRadiusRad = 0.22
): AimAssistResult {
  let bestTargetId: string | null = null;
  let bestAngularDist = coneRadiusRad;
  let bestDesiredYaw = currentYaw;
  let bestDesiredPitch = currentPitch;
  let bestDeltaYaw = 0;
  let bestDeltaPitch = 0;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const points = [c.chestPos, c.headPos];
    for (let p = 0; p < points.length; p++) {
      const pt = points[p];
      const dx = pt.x - cameraPos.x;
      const dy = pt.y - cameraPos.y;
      const dz = pt.z - cameraPos.z;
      const dist3d = Math.hypot(dx, dy, dz);
      if (dist3d < 0.5 || dist3d > 75) continue;

      const horizDist = Math.hypot(dx, dz);
      const targetYaw = Math.atan2(-dx, -dz);
      const targetPitch = Math.atan2(dy, Math.max(0.0001, horizDist));

      const dYaw = normalizeAngleRad(targetYaw - currentYaw);
      const dPitch = targetPitch - currentPitch;
      const angularDist = Math.hypot(dYaw, dPitch);

      if (angularDist < bestAngularDist) {
        bestAngularDist = angularDist;
        bestTargetId = c.id;
        bestDesiredYaw = currentYaw + dYaw;
        bestDesiredPitch = targetPitch;
        bestDeltaYaw = dYaw;
        bestDeltaPitch = dPitch;
      }
    }
  }

  if (!bestTargetId) {
    return {
      locked: false,
      targetId: null,
      frictionMultiplier: 1.0,
      desiredYaw: currentYaw,
      desiredPitch: currentPitch,
      deltaYaw: 0,
      deltaPitch: 0,
      angularDistance: Infinity,
    };
  }

  const proximity = Math.max(0, Math.min(1, 1 - bestAngularDist / coneRadiusRad));
  // Smooth bell curve friction: slows down look drag by up to 48% right over the chest/head
  const frictionMultiplier = 1 - proximity * 0.48;

  return {
    locked: true,
    targetId: bestTargetId,
    frictionMultiplier,
    desiredYaw: bestDesiredYaw,
    desiredPitch: bestDesiredPitch,
    deltaYaw: bestDeltaYaw,
    deltaPitch: bestDeltaPitch,
    angularDistance: bestAngularDist,
  };
}

export function calculateMissionRank(params: {
  outcome: GameOutcome;
  completionTimeSec: number;
  accuracyPercent: number;
  threatsNeutralized: number;
  bodyBlocks: number;
  civilianPenalties: number;
}): { score: number; rank: 'S' | 'A' | 'B' | 'C' } {
  if (params.outcome !== 'victory') {
    const partialScore = Math.max(
      0,
      params.threatsNeutralized * 150 + params.bodyBlocks * 200 - params.civilianPenalties * 500
    );
    return { score: partialScore, rank: 'C' };
  }

  const baseVictoryBonus = 2500;
  const threatScore = params.threatsNeutralized * 200;
  const accuracyScore = params.accuracyPercent * 18;
  const bodyBlockBonus = params.bodyBlocks * 350;
  // Target par time is 330s (5m30s); faster or clean tactical runs get time bonus
  const timeBonus = Math.max(0, Math.round((420 - params.completionTimeSec) * 6));
  const penalty = params.civilianPenalties * 600;

  const score = Math.max(
    0,
    baseVictoryBonus + threatScore + accuracyScore + bodyBlockBonus + timeBonus - penalty
  );

  let rank: 'S' | 'A' | 'B' | 'C' = 'C';
  if (params.civilianPenalties === 0 && score >= 6800 && params.accuracyPercent >= 65) {
    rank = 'S';
  } else if (score >= 5400) {
    rank = 'A';
  } else if (score >= 3800) {
    rank = 'B';
  }

  return { score, rank };
}

/**
 * Generates cover nodes along the 260m alley so when the player commands HOLD,
 * the VIP smoothly ducks behind the nearest cover prop.
 */
export const ALLEY_COVER_NODES: CoverNode[] = [
  { id: 'cov-1', zProgress: 14, x: -2.2, z: -14, label: 'Steel Dumpster' },
  { id: 'cov-2', zProgress: 32, x: 2.3, z: -32, label: 'HVAC Transformer Box' },
  { id: 'cov-3', zProgress: 52, x: -2.4, z: -52, label: 'Loading Dock Pillar' },
  { id: 'cov-4', zProgress: 72, x: 2.2, z: -72, label: 'Utility Container' },
  { id: 'cov-5', zProgress: 94, x: -2.5, z: -94, label: 'Parked Sedan' },
  { id: 'cov-6', zProgress: 116, x: 2.5, z: -116, label: 'Armored Courier Van' },
  { id: 'cov-7', zProgress: 138, x: -2.4, z: -138, label: 'Concrete Planter Wall' },
  { id: 'cov-8', zProgress: 160, x: 2.4, z: -160, label: 'Parked Police Cruiser' },
  { id: 'cov-9', zProgress: 182, x: -2.2, z: -182, label: 'Roadwork Jersey Barrier' },
  { id: 'cov-10', zProgress: 204, x: 2.3, z: -204, label: 'Armored Utility Truck' },
  { id: 'cov-11', zProgress: 226, x: -2.2, z: -226, label: 'Reinforced Concrete Block' },
  { id: 'cov-12', zProgress: 245, x: 2.1, z: -245, label: 'Security Barricade' },
];

export function findNearestCoverNode(progressMeters: number): CoverNode {
  let best = ALLEY_COVER_NODES[0];
  let bestScore = Infinity;
  for (let i = 0; i < ALLEY_COVER_NODES.length; i++) {
    const node = ALLEY_COVER_NODES[i];
    // Prefer a cover node slightly ahead of or right beside the VIP so she approaches its protected back (+Z) edge cleanly
    const delta = node.zProgress - progressMeters;
    const weightedDist = delta >= -1.5 ? Math.abs(delta) : Math.abs(delta) * 2.2;
    if (weightedDist < bestScore) {
      bestScore = weightedDist;
      best = node;
    }
  }
  return best;
}

/**
 * Returns the exact XZ half-extents of a cover box mesh at a given CoverNode.
 */
export function getCoverBoxHalfExtents(node: CoverNode): { halfX: number; halfZ: number } {
  if (node.zProgress < 80) {
    // Zone 1: Heavy Steel Dumpster / Transformer (1.82m wide x 2.38m long)
    return { halfX: 0.91, halfZ: 1.19 };
  }
  if (node.zProgress < 180) {
    // Zone 2: Parked Sedan / Courier Van (1.85m wide x 4.16m long)
    return { halfX: 0.925, halfZ: 2.08 };
  }
  // Zone 3: Reinforced Concrete Jersey Barrier (2.10m wide x 2.40m long)
  return { halfX: 1.05, halfZ: 1.2 };
}

/**
 * Computes the VIP's target HOLD position behind the cover box's back edge
 * (+Z direction, away from the enemy line of fire down -Z) so she stops cleanly behind cover without clipping.
 */
export function getVipCoverHoldTarget(
  node: CoverNode,
  backEdgeOffsetMeters = 1.2
): { x: number; z: number } {
  const { halfZ } = getCoverBoxHalfExtents(node);
  return {
    x: node.x,
    z: node.z + halfZ + backEdgeOffsetMeters,
  };
}

/**
 * Solid XZ bounding box for the waiting Armored Extraction SUV at the end of the alley
 * so neither the player nor the VIP can walk through the vehicle hull.
 */
export const EXTRACTION_SUV_BOUNDS = {
  x: 0.0,
  z: -262.5,
  halfX: 1.28,
  halfZ: 2.75,
};

/**
 * Final VIP extraction stop position cleanly outside beside the SUV's open passenger door
 * (offset laterally by +1.85m from the vehicle centerline so she stands fully visible in front of/beside the open door).
 */
export const VIP_EXTRACTION_DOOR_POS: Vec3 = {
  x: 1.85,
  y: 0.0,
  z: -261.15,
};

/**
 * Resolves 2D XZ bounding-box + actor-radius collision against all cover obstacles
 * AND the Armored Extraction SUV so neither the VIP nor the player can walk or clip inside a cover box or vehicle.
 */
export function resolveCoverObstacleCollision(
  x: number,
  z: number,
  actorRadius = 0.56,
  nodes: CoverNode[] = ALLEY_COVER_NODES
): { x: number; z: number; collided: boolean } {
  let outX = x;
  let outZ = z;
  let collided = false;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    // Quick broadphase Z check
    if (Math.abs(outZ - node.z) > 4.5) continue;

    const { halfX, halfZ } = getCoverBoxHalfExtents(node);
    const expandX = halfX + actorRadius;
    const expandZ = halfZ + actorRadius;

    const dx = outX - node.x;
    const dz = outZ - node.z;

    if (Math.abs(dx) < expandX && Math.abs(dz) < expandZ) {
      collided = true;
      const penX = expandX - Math.abs(dx);
      const penZ = expandZ - Math.abs(dz);

      if (penX < penZ) {
        // Push out toward the center of the alley if exactly centered on X
        const signX = dx === 0 ? (node.x >= 0 ? -1 : 1) : Math.sign(dx);
        outX = node.x + signX * expandX;
      } else {
        // Push out toward the back edge (+Z) if inside the back half, or front edge (-Z) if in front
        const signZ = dz >= 0 ? 1 : -1;
        outZ = node.z + signZ * expandZ;
      }
    }
  }

  // Also resolve collision against the Armored Extraction SUV hull at z = -262.5
  if (Math.abs(outZ - EXTRACTION_SUV_BOUNDS.z) <= EXTRACTION_SUV_BOUNDS.halfZ + actorRadius + 0.5) {
    const suvExpandX = EXTRACTION_SUV_BOUNDS.halfX + actorRadius;
    const suvExpandZ = EXTRACTION_SUV_BOUNDS.halfZ + actorRadius;
    const sdx = outX - EXTRACTION_SUV_BOUNDS.x;
    const sdz = outZ - EXTRACTION_SUV_BOUNDS.z;

    if (Math.abs(sdx) < suvExpandX && Math.abs(sdz) < suvExpandZ) {
      collided = true;
      const penX = suvExpandX - Math.abs(sdx);
      const penZ = suvExpandZ - Math.abs(sdz);
      if (penX < penZ) {
        const signX = sdx >= 0 ? 1 : -1;
        outX = EXTRACTION_SUV_BOUNDS.x + signX * suvExpandX;
      } else {
        const signZ = sdz >= 0 ? 1 : -1;
        outZ = EXTRACTION_SUV_BOUNDS.z + signZ * suvExpandZ;
      }
    }
  }

  return { x: outX, z: outZ, collided };
}

/**
 * Escalating encounter waves across the 260m alley with balanced, fair staggered spawn pacing.
 */
export const ENCOUNTER_WAVES: EncounterWave[] = [
  // ZONE 1: 0m - 80m (Backstage exit)
  {
    id: 'wave-1',
    triggerMeters: 12,
    zone: 1,
    alertText: 'LASER CONTACT — FIRE ESCAPE BALCONY AHEAD',
    threats: [
      {
        id: 't-1a',
        archetype: 'rooftop_sniper',
        label: 'Fire Escape Sniper',
        spawnPos: { x: -4.2, y: 4.8, z: -34 },
        patrolOffset: { x: 0.6, y: 0, z: 0 },
        delaySec: 0.25,
      },
    ],
  },
  {
    id: 'wave-2',
    triggerMeters: 34,
    zone: 1,
    alertText: 'SERVICE DOORWAY MOVEMENT — RIGHT FLANK',
    threats: [
      {
        id: 't-2a',
        archetype: 'doorway_ambusher',
        label: 'Backstage Doorway Gunman',
        spawnPos: { x: 4.3, y: 0, z: -56 },
        patrolOffset: { x: -1.1, y: 0, z: 0.5 },
        delaySec: 0.2,
      },
      {
        id: 't-2b',
        archetype: 'rooftop_sniper',
        label: 'Vent Shaft Marksman',
        spawnPos: { x: 4.1, y: 5.5, z: -64 },
        patrolOffset: { x: -0.5, y: 0, z: 0 },
        delaySec: 2.1,
      },
    ],
  },
  {
    id: 'wave-3',
    triggerMeters: 58,
    zone: 1,
    alertText: 'CROSSFIRE LOCK — ROOFTOP & DUMPSTER ALCOVE',
    threats: [
      {
        id: 't-3a',
        archetype: 'rooftop_sniper',
        label: 'Rooftop Sniper',
        spawnPos: { x: -4.3, y: 6.2, z: -84 },
        patrolOffset: { x: 0.7, y: 0, z: 0 },
        delaySec: 0.2,
      },
      {
        id: 't-3b',
        archetype: 'doorway_ambusher',
        label: 'Loading Bay Ambusher',
        spawnPos: { x: -4.2, y: 0, z: -78 },
        patrolOffset: { x: 1.3, y: 0, z: -0.4 },
        delaySec: 1.9,
      },
    ],
  },

  // ZONE 2: 80m - 180m (Neon Mid-Alley with Civilians, Overhead Walkways, Parked Cars)
  {
    id: 'wave-4',
    triggerMeters: 84,
    zone: 2,
    alertText: 'ZONE 2 ENTERED — OVERHEAD WALKWAY SNIPER & CIVILIANS',
    threats: [
      {
        id: 't-4a',
        archetype: 'rooftop_sniper',
        label: 'Overhead Walkway Sniper',
        spawnPos: { x: 0.2, y: 5.4, z: -110 },
        patrolOffset: { x: 1.8, y: 0, z: 0 },
        delaySec: 0.25,
      },
      {
        id: 't-4b',
        archetype: 'car_flanker',
        label: 'Parked Sedan Gunman',
        spawnPos: { x: -2.3, y: 0, z: -106 },
        patrolOffset: { x: 1.4, y: 0, z: 0 },
        delaySec: 2.0,
      },
    ],
  },
  {
    id: 'wave-5',
    triggerMeters: 112,
    zone: 2,
    alertText: 'AMBUSH FROM RECESSED CLUB DOORWAYS',
    threats: [
      {
        id: 't-5a',
        archetype: 'doorway_ambusher',
        label: 'Neon Arcade Doorway Gunman',
        spawnPos: { x: -4.4, y: 0, z: -134 },
        patrolOffset: { x: 1.4, y: 0, z: 0.4 },
        delaySec: 0.2,
      },
      {
        id: 't-5b',
        archetype: 'doorway_ambusher',
        label: 'Alley Exit Enforcer',
        spawnPos: { x: 4.4, y: 0, z: -138 },
        patrolOffset: { x: -1.3, y: 0, z: -0.3 },
        delaySec: 1.8,
      },
    ],
  },
  {
    id: 'wave-6',
    triggerMeters: 138,
    zone: 2,
    alertText: 'MULTI-ELEVATION LOCK — BALCONY & COURIER VAN',
    threats: [
      {
        id: 't-6a',
        archetype: 'rooftop_sniper',
        label: 'Neon Sign Balcony Sniper',
        spawnPos: { x: 4.2, y: 6.4, z: -164 },
        patrolOffset: { x: -0.6, y: 0, z: 0 },
        delaySec: 0.2,
      },
      {
        id: 't-6b',
        archetype: 'car_flanker',
        label: 'Cruiser Cover Hitman',
        spawnPos: { x: 2.1, y: 0, z: -158 },
        patrolOffset: { x: -1.5, y: 0, z: 0 },
        delaySec: 1.7,
      },
      {
        id: 't-6c',
        archetype: 'rooftop_sniper',
        label: 'West Roof Marksman',
        spawnPos: { x: -4.2, y: 5.8, z: -168 },
        patrolOffset: { x: 0.5, y: 0, z: 0 },
        delaySec: 3.3,
      },
    ],
  },
  {
    id: 'wave-7',
    triggerMeters: 164,
    zone: 2,
    alertText: 'CATWALK OVERWATCH — USE FOCUS MODE IF OVERWHELMED',
    threats: [
      {
        id: 't-7a',
        archetype: 'rooftop_sniper',
        label: 'Catwalk Overwatch Sniper',
        spawnPos: { x: -1.4, y: 5.6, z: -190 },
        patrolOffset: { x: 2.2, y: 0, z: 0 },
        delaySec: 0.2,
      },
      {
        id: 't-7b',
        archetype: 'doorway_ambusher',
        label: 'Substation Doorway Gunman',
        spawnPos: { x: 4.3, y: 0, z: -186 },
        patrolOffset: { x: -1.4, y: 0, z: 0 },
        delaySec: 1.9,
      },
    ],
  },

  // ZONE 3: 180m - 260m (Narrow Ambush Stretch to Extraction SUV)
  {
    id: 'wave-8',
    triggerMeters: 188,
    zone: 3,
    alertText: 'ZONE 3 CHOKE POINT — BARRICADE SQUAD DETECTED',
    threats: [
      {
        id: 't-8a',
        archetype: 'car_flanker',
        label: 'Barricade Enforcer',
        spawnPos: { x: -1.9, y: 0, z: -210 },
        patrolOffset: { x: 1.5, y: 0, z: 0 },
        delaySec: 0.2,
      },
      {
        id: 't-8b',
        archetype: 'rooftop_sniper',
        label: 'East Ledge Sniper',
        spawnPos: { x: 4.1, y: 6.0, z: -216 },
        patrolOffset: { x: -0.5, y: 0, z: 0 },
        delaySec: 1.7,
      },
      {
        id: 't-8c',
        archetype: 'doorway_ambusher',
        label: 'Breach Doorway Gunman',
        spawnPos: { x: -4.3, y: 0, z: -214 },
        patrolOffset: { x: 1.3, y: 0, z: 0 },
        delaySec: 3.3,
      },
    ],
  },
  {
    id: 'wave-9',
    triggerMeters: 214,
    zone: 3,
    alertText: 'EXTRACTION CORRIDOR — SNIPER & FLANKER PAIR',
    threats: [
      {
        id: 't-9a',
        archetype: 'rooftop_sniper',
        label: 'Hotel Overlook Sniper',
        spawnPos: { x: -4.2, y: 6.8, z: -238 },
        patrolOffset: { x: 0.6, y: 0, z: 0 },
        delaySec: 0.2,
      },
      {
        id: 't-9b',
        archetype: 'car_flanker',
        label: 'Armored Truck Flanker',
        spawnPos: { x: 2.0, y: 0, z: -234 },
        patrolOffset: { x: -1.6, y: 0, z: 0 },
        delaySec: 1.8,
      },
    ],
  },
  {
    id: 'wave-10-final',
    triggerMeters: 236,
    zone: 3,
    alertText: 'FINAL 3-THREAT EXTRACTION AMBUSH — PROTECT THE VIP!',
    threats: [
      {
        id: 't-10a',
        archetype: 'rooftop_sniper',
        label: 'Extraction Overlook Sniper',
        spawnPos: { x: 0.0, y: 6.2, z: -254 },
        patrolOffset: { x: 1.6, y: 0, z: 0 },
        delaySec: 0.2,
      },
      {
        id: 't-10b',
        archetype: 'doorway_ambusher',
        label: 'Left Barricade Hitman',
        spawnPos: { x: -4.1, y: 0, z: -250 },
        patrolOffset: { x: 1.5, y: 0, z: 0 },
        delaySec: 1.5,
      },
      {
        id: 't-10c',
        archetype: 'car_flanker',
        label: 'Right Barricade Gunman',
        spawnPos: { x: 3.4, y: 0, z: -251 },
        patrolOffset: { x: -1.4, y: 0, z: 0 },
        delaySec: 2.9,
      },
    ],
  },
];
