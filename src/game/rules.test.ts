import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOTAL_ALLEY_LENGTH_M,
  getZoneForProgress,
  getDistanceRemaining,
  formatMissionTimer,
  isLaserBodyBlocked,
  calculateAccuracyPercent,
  calculateMissionRank,
  findNearestCoverNode,
  ENCOUNTER_WAVES,
  computeAimAssistAdjustment,
  dampAngleRad,
} from './rules';

test('zone boundaries match 0-80m, 80-180m, and 180-260m specification', () => {
  assert.equal(getZoneForProgress(0).zone, 1);
  assert.equal(getZoneForProgress(79.9).zone, 1);
  assert.equal(getZoneForProgress(80).zone, 2);
  assert.equal(getZoneForProgress(179.9).zone, 2);
  assert.equal(getZoneForProgress(180).zone, 3);
  assert.equal(getZoneForProgress(260).zone, 3);
});

test('distance remaining counts down from 260m to 0m', () => {
  assert.equal(getDistanceRemaining(0), 260);
  assert.equal(getDistanceRemaining(118), 142);
  assert.equal(getDistanceRemaining(260), 0);
  assert.equal(getDistanceRemaining(275), 0);
});

test('mission timer formats minutes and seconds with leading zeros', () => {
  assert.equal(formatMissionTimer(0), '00:00');
  assert.equal(formatMissionTimer(65), '01:05');
  assert.equal(formatMissionTimer(330), '05:30');
});

test('isLaserBodyBlocked detects when player steps into laser line between sniper and VIP', () => {
  const sniperMuzzle = { x: -4.0, y: 5.0, z: -100 };
  const vipChest = { x: 0.0, y: 1.35, z: -80 };

  // Player standing directly on the midpoint of the laser line
  const midX = (sniperMuzzle.x + vipChest.x) * 0.5;
  const midZ = (sniperMuzzle.z + vipChest.z) * 0.5;
  const blockingPlayer = { x: midX, y: 0, z: midZ };

  const blockedRes = isLaserBodyBlocked(sniperMuzzle, vipChest, blockingPlayer);
  assert.equal(blockedRes.blocked, true);
  assert.ok(blockedRes.hitFraction > 0.3 && blockedRes.hitFraction < 0.7);

  // Player standing off to the right side out of the laser path
  const clearPlayer = { x: 3.2, y: 0, z: -90 };
  const clearRes = isLaserBodyBlocked(sniperMuzzle, vipChest, clearPlayer);
  assert.equal(clearRes.blocked, false);
});

test('accuracy and mission rank calculations reward precision, body-blocks, and zero civilian hits', () => {
  assert.equal(calculateAccuracyPercent(20, 15), 75);
  assert.equal(calculateAccuracyPercent(0, 0), 100);

  const sRank = calculateMissionRank({
    outcome: 'victory',
    completionTimeSec: 325,
    accuracyPercent: 85,
    threatsNeutralized: 20,
    bodyBlocks: 2,
    civilianPenalties: 0,
  });
  assert.equal(sRank.rank, 'S');
  assert.ok(sRank.score >= 6800);

  const penalizedRank = calculateMissionRank({
    outcome: 'victory',
    completionTimeSec: 360,
    accuracyPercent: 55,
    threatsNeutralized: 16,
    bodyBlocks: 0,
    civilianPenalties: 2,
  });
  assert.notEqual(penalizedRank.rank, 'S');
});

test('findNearestCoverNode returns cover node close to current VIP progress', () => {
  const coverNear90 = findNearestCoverNode(90);
  assert.equal(coverNear90.id, 'cov-5');
  assert.ok(Math.abs(coverNear90.zProgress - 90) <= 10);
});

test('encounter waves cover all 3 zones and conclude with a 3-threat final ambush before 260m', () => {
  assert.ok(ENCOUNTER_WAVES.length >= 8);
  const finalWave = ENCOUNTER_WAVES[ENCOUNTER_WAVES.length - 1];
  assert.equal(finalWave.zone, 3);
  assert.equal(finalWave.threats.length, 3);
  assert.ok(finalWave.triggerMeters < TOTAL_ALLEY_LENGTH_M);
});

test('computeAimAssistAdjustment applies crosshair friction and magnetic pull near enemy chest or head', () => {
  const cameraPos = { x: 0, y: 1.66, z: 0 };
  const candidates = [
    {
      id: 'enemy-1',
      chestPos: { x: 0.4, y: 1.35, z: -15 },
      headPos: { x: 0.4, y: 1.68, z: -15 },
    },
  ];

  // Aiming nearly straight at enemy-1 (yaw = 0, pitch = 0)
  const assist = computeAimAssistAdjustment(cameraPos, 0, 0, candidates, 0.22);
  assert.equal(assist.locked, true);
  assert.equal(assist.targetId, 'enemy-1');
  assert.ok(assist.frictionMultiplier < 0.85 && assist.frictionMultiplier >= 0.52);
  assert.ok(assist.deltaYaw < 0); // enemy is slightly right (+x), so yaw pulls negative

  // Aiming far away to the left (yaw = +0.9 rad)
  const noAssist = computeAimAssistAdjustment(cameraPos, 0.9, 0, candidates, 0.22);
  assert.equal(noAssist.locked, false);
  assert.equal(noAssist.frictionMultiplier, 1.0);

  // Smooth damping moves current angle toward target without overshooting
  const damped = dampAngleRad(0, -0.2, 24, 0.016);
  assert.ok(damped < 0 && damped > -0.2);
});
