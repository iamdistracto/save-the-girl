import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLEY_COVER_NODES,
  LASER_LOCK_DURATION_SEC,
  TOTAL_ALLEY_LENGTH_M,
  getZoneForProgress,
  getDistanceRemaining,
  formatMissionTimer,
  isLaserBodyBlocked,
  calculateAccuracyPercent,
  calculateMissionRank,
  findNearestCoverNode,
  getCoverBoxHalfExtents,
  getVipCoverHoldTarget,
  getVipExtractionQuote,
  resolveCoverObstacleCollision,
  ENCOUNTER_WAVES,
  computeAimAssistAdjustment,
  dampAngleRad,
  EXTRACTION_SUV_BOUNDS,
  VIP_EXTRACTION_DOOR_POS,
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

test('getVipCoverHoldTarget positions VIP ~1.2m behind the cover box back edge and outside collision bounds', () => {
  for (const node of ALLEY_COVER_NODES) {
    const { halfZ } = getCoverBoxHalfExtents(node);
    const holdPos = getVipCoverHoldTarget(node, 1.2);
    const backEdgeZ = node.z + halfZ;
    assert.ok(Math.abs(holdPos.z - (backEdgeZ + 1.2)) < 1e-6);

    // Ensure the hold target itself never collides with the cover box
    const colCheck = resolveCoverObstacleCollision(holdPos.x, holdPos.z, 0.48);
    assert.equal(colCheck.collided, false);
  }

  // Attempting to stand inside the first green dumpster box pushes the actor cleanly outside
  const firstBox = ALLEY_COVER_NODES[0];
  const insideRes = resolveCoverObstacleCollision(firstBox.x + 0.2, firstBox.z + 0.1, 0.48);
  assert.equal(insideRes.collided, true);
  const { halfX, halfZ } = getCoverBoxHalfExtents(firstBox);
  const outsideX = Math.abs(insideRes.x - firstBox.x) >= halfX + 0.48 - 1e-5;
  const outsideZ = Math.abs(insideRes.z - firstBox.z) >= halfZ + 0.48 - 1e-5;
  assert.ok(outsideX || outsideZ);
});

test('encounter waves cover all 3 zones, use a 2.2s laser lock window, and conclude with a 3-threat final ambush before 260m', () => {
  assert.equal(LASER_LOCK_DURATION_SEC, 2.2);
  assert.ok(ENCOUNTER_WAVES.length >= 8);
  const finalWave = ENCOUNTER_WAVES[ENCOUNTER_WAVES.length - 1];
  assert.equal(finalWave.zone, 3);
  assert.equal(finalWave.threats.length, 3);
  assert.ok(finalWave.triggerMeters < TOTAL_ALLEY_LENGTH_M);
  assert.ok(finalWave.threats[1].delaySec - finalWave.threats[0].delaySec >= 1.2);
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

test('getVipExtractionQuote tailors thank-you dialogue to rank and zero-body-block perfection', () => {
  const flawlessQuote = getVipExtractionQuote('S', 0);
  const bodyBlockSQuote = getVipExtractionQuote('S', 2);
  const standardQuote = getVipExtractionQuote('B', 1);

  assert.ok(flawlessQuote.includes('thank you'));
  assert.notEqual(flawlessQuote, bodyBlockSQuote);
  assert.equal(standardQuote, 'We made it... I owe you my life. Thank you.');
});

test('armored extraction SUV has solid collision bounds and VIP extraction point sits cleanly beside open passenger door', () => {
  // Walking directly into the SUV hull pushes the actor outside its bounds
  const insideSuv = resolveCoverObstacleCollision(0.1, EXTRACTION_SUV_BOUNDS.z + 0.5, 0.52);
  assert.equal(insideSuv.collided, true);

  // VIP extraction door position is laterally offset 1.6-2.0m beside the SUV centerline and does not collide with the SUV
  assert.ok(VIP_EXTRACTION_DOOR_POS.x >= 1.6 && VIP_EXTRACTION_DOOR_POS.x <= 2.0);
  const doorCol = resolveCoverObstacleCollision(
    VIP_EXTRACTION_DOOR_POS.x,
    VIP_EXTRACTION_DOOR_POS.z,
    0.55
  );
  assert.equal(doorCol.collided, false);
});
