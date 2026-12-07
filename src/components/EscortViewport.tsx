import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ALLEY_COVER_NODES,
  AimAssistCandidate,
  ENCOUNTER_WAVES,
  FOCUS_MAX_DURATION_SEC,
  FOCUS_RECHARGE_RATE,
  FOCUS_TIME_SCALE,
  GameOutcome,
  GamePhase,
  LASER_LOCK_DURATION_SEC,
  MAGAZINE_SIZE,
  MAX_VEST_ARMOR,
  MissionStatsSnapshot,
  PLAYER_MOVE_SPEED_MPS,
  RELOAD_DURATION_SEC,
  TOTAL_ALLEY_LENGTH_M,
  VIP_COVER_SPRINT_SPEED_MPS,
  VIP_EXTRACTION_DOOR_POS,
  VIP_MOVE_SPEED_MPS,
  VipCommand,
  calculateAccuracyPercent,
  calculateMissionRank,
  computeAimAssistAdjustment,
  dampAngleRad,
  findNearestCoverNode,
  getCoverBoxHalfExtents,
  getDistanceRemaining,
  getVipCoverHoldTarget,
  getVipExtractionQuote,
  isLaserBodyBlocked,
  resolveCoverObstacleCollision,
} from '../game/rules';
import {
  CivilianActorRig,
  ThreatActorRig,
  createArmoredExtractionSuv,
  createCivilianActor,
  createFirstPersonPistol,
  createThreatActor,
  createVipActor,
  preloadGameModels,
} from '../game/models';
import { buildRainyNeonAlley } from '../game/alleyBuilder';
import { soundEngine } from '../game/audio';

export interface LiveHudState {
  distanceRemaining: number;
  progressMeters: number;
  missionTimeSec: number;
  vipCommand: VipCommand;
  vipInCover: boolean;
  coverLabel: string;
  ammo: number;
  maxAmmo: number;
  isReloading: boolean;
  reloadProgress: number;
  vestArmor: number;
  maxVestArmor: number;
  focusMeter: number; // 0 to 1
  isFocusActive: boolean;
  activeLaserCount: number;
  maxLaserUrgency: number; // 0 to 1
  isBodyBlockingLaser: boolean;
  aimAssistLocked: boolean;
  alertBanner: string;
  civilianWarning: string;
  threatsNeutralized: number;
  bodyBlocks: number;
  pointerLocked: boolean;
  isExtractionCinematic: boolean;
  extractionDialogue: string;
}

export interface EscortViewportActions {
  firePistol: () => void;
  reloadPistol: () => void;
  toggleVipCommand: () => void;
  setFocusHeld: (active: boolean) => void;
  toggleFocusMode: () => void;
  setVirtualMove: (vx: number, vy: number) => void;
  addLookDelta: (dx: number, dy: number) => void;
  resetMission: () => void;
}

interface EscortViewportProps {
  phase: GamePhase;
  onHudUpdate: (hud: LiveHudState) => void;
  onPhaseChange: (nextPhase: GamePhase) => void;
  onMissionEnd: (snapshot: MissionStatsSnapshot) => void;
  actionsRef: React.MutableRefObject<EscortViewportActions | null>;
}

// Pre-allocated module-scope math helpers (Zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _dummyObj = new THREE.Object3D();
const _centerNdc = new THREE.Vector2(0, 0);

const isSoftwareGl = (() => {
  if (typeof document === 'undefined') return true;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
})();

export const EscortViewport: React.FC<EscortViewportProps> = ({
  phase,
  onHudUpdate,
  onPhaseChange,
  onMissionEnd,
  actionsRef,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<GamePhase>(phase);
  const onHudUpdateRef = useRef(onHudUpdate);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onMissionEndRef = useRef(onMissionEnd);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    onHudUpdateRef.current = onHudUpdate;
    onPhaseChangeRef.current = onPhaseChange;
    onMissionEndRef.current = onMissionEnd;
  }, [onHudUpdate, onPhaseChange, onMissionEnd]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Initialize Renderer, Scene, Camera, Environment Map & Lighting Once
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.25));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = false;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const skyHex = 0x06080d;
    scene.background = new THREE.Color(skyHex);
    scene.fog = new THREE.FogExp2(skyHex, 0.021);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      68,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.08,
      160
    );
    scene.add(camera);

    // Warm/Cool Lighting Contrast Rig (unshadowed for high-FPS mobile rendering)
    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x0f172a, 0.85);
    hemiLight.position.set(0, 25, 0);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfde68a, 1.35);
    dirLight.position.set(8, 18, 12);
    dirLight.castShadow = false;
    scene.add(dirLight);
    scene.add(dirLight.target);

    // Build 260m Alley Environment, VIP, Armored SUV, and First-Person Pistol
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const alleyRig = buildRainyNeonAlley(scene, maxAnisotropy);
    const vipRig = createVipActor();
    scene.add(vipRig.group);

    const suvRig = createArmoredExtractionSuv(scene);
    const pistolRig = createFirstPersonPistol();
    camera.add(pistolRig.group);

    const muzzlePointLight = new THREE.PointLight(0xfef08a, 0, 9, 2);
    muzzlePointLight.position.set(0.2, -0.1, -0.6);
    camera.add(muzzlePointLight);

    // Pooled Zero-GC Spark/Impact Particles (InstancedMesh of 32 sparks)
    const sparkCap = 32;
    const sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.16);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, sparkCap);
    sparkMesh.frustumCulled = false;
    scene.add(sparkMesh);

    const sparkPool = Array.from({ length: sparkCap }, () => ({
      active: false,
      x: 0,
      y: -100,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
    }));
    let sparkCursor = 0;

    function spawnSparks(pos: THREE.Vector3, count: number) {
      for (let i = 0; i < count; i++) {
        const p = sparkPool[sparkCursor];
        sparkCursor = (sparkCursor + 1) % sparkCap;
        p.active = true;
        p.x = pos.x;
        p.y = pos.y;
        p.z = pos.z;
        p.vx = (Math.random() - 0.5) * 6.5;
        p.vy = 1.2 + Math.random() * 4.5;
        p.vz = (Math.random() - 0.5) * 6.5;
        p.life = 0.18 + Math.random() * 0.16;
      }
    }

    // Active Actors & Mutable Simulation State
    const activeThreats: ThreatActorRig[] = [];
    const activeCivilians: CivilianActorRig[] = [];
    const raycaster = new THREE.Raycaster();
    const hitboxes: THREE.Object3D[] = [];

    const sim = {
      vipPos: new THREE.Vector3(0, 0, 0),
      vipWalkDistance: 0,
      vipCommand: 'MOVE' as VipCommand,
      vipInCover: false,
      currentCoverNode: ALLEY_COVER_NODES[0],
      vipCrouchAmount: 0,

      playerPos: new THREE.Vector3(0.65, 0, 2.8),
      yaw: 0,
      pitch: -0.02,
      targetYaw: 0,
      targetPitch: -0.02,
      aimAssistLocked: false,
      lastAimInputTime: -10,
      playerBobDist: 0,
      cameraTrauma: 0,
      hitstopTimer: 0,

      ammo: MAGAZINE_SIZE,
      isReloading: false,
      reloadTimer: 0,
      muzzleFlashTimer: 0,
      pistolRecoil: 0,

      vestArmor: MAX_VEST_ARMOR,
      focusMeter: 1.0,
      focusHeld: false,
      focusToggle: false,

      missionTimeSec: 0,
      triggeredWaveIds: new Set<string>(),
      pendingSpawns: [] as Array<{
        dueTime: number;
        spec: (typeof ENCOUNTER_WAVES)[0]['threats'][0];
      }>,
      shotsFired: 0,
      shotsHit: 0,
      threatsNeutralized: 0,
      bodyBlocks: 0,
      civilianPenalties: 0,

      alertBanner: 'ESCORT VIP DOWN THE ALLEY TO EXTRACTION SUV (260M)',
      alertTimer: 4.5,
      civilianWarning: '',
      civilianWarningTimer: 0,
      soundWarningCooldown: 0,

      extractionSequenceActive: false,
      extractionTimer: 0,
      extractionDialogue: '',
      pointerLocked: false,
      lastHudEmitTime: 0,
      titleOrbitTime: 0,
    };

    const aimAssistCandidates: AimAssistCandidate[] = [];

    function getActiveAimAssist(refYaw: number, refPitch: number) {
      aimAssistCandidates.length = 0;
      for (let i = 0; i < activeThreats.length; i++) {
        const t = activeThreats[i];
        if (!t.active) continue;
        const pos = t.group.position;
        aimAssistCandidates.push({
          id: t.id,
          chestPos: { x: pos.x, y: pos.y + 1.24, z: pos.z },
          headPos: { x: pos.x, y: pos.y + 1.58, z: pos.z },
        });
      }
      return computeAimAssistAdjustment(
        { x: sim.playerPos.x, y: 1.66, z: sim.playerPos.z },
        refYaw,
        refPitch,
        aimAssistCandidates,
        0.24
      );
    }

    function rebuildHitboxList() {
      hitboxes.length = 0;
      for (let i = 0; i < activeThreats.length; i++) {
        if (activeThreats[i].active) {
          hitboxes.push(activeThreats[i].hitboxMesh);
        }
      }
      for (let i = 0; i < activeCivilians.length; i++) {
        if (activeCivilians[i].active) {
          hitboxes.push(activeCivilians[i].hitboxMesh);
        }
      }
    }

    function clearActors() {
      activeThreats.forEach((t) => {
        t.laserLine.visible = false;
        scene.remove(t.group);
        scene.remove(t.laserLine);
      });
      activeThreats.length = 0;

      activeCivilians.forEach((c) => {
        scene.remove(c.group);
      });
      activeCivilians.length = 0;
      hitboxes.length = 0;
    }

    function spawnCiviliansForZone2() {
      const civSpecs = [
        { id: 'civ-1', x: -1.6, z: -88, color: 0x475569 },
        { id: 'civ-2', x: 1.8, z: -118, color: 0x57534e },
        { id: 'civ-3', x: -1.4, z: -145, color: 0x3f6212 },
        { id: 'civ-4', x: 1.5, z: -172, color: 0x475569 },
      ];
      civSpecs.forEach((cs) => {
        const civ = createCivilianActor(cs.id, new THREE.Vector3(cs.x, 0, cs.z), cs.color, scene);
        activeCivilians.push(civ);
      });
      rebuildHitboxList();
    }

    // Forward declaration so resetMissionState can always ensure the rAF loop is running
    let ensureLoopRunning: () => void = () => {};

    function resetMissionState() {
      clearActors();
      for (let i = 0; i < sparkCap; i++) {
        sparkPool[i].active = false;
        sparkPool[i].life = 0;
        _dummyObj.position.set(0, -100, 0);
        _dummyObj.scale.setScalar(0.001);
        _dummyObj.updateMatrix();
        sparkMesh.setMatrixAt(i, _dummyObj.matrix);
      }
      sparkMesh.instanceMatrix.needsUpdate = true;

      sim.vipPos.set(0, 0, 0);
      sim.vipWalkDistance = 0;
      sim.vipCommand = 'MOVE';
      sim.vipInCover = false;
      sim.currentCoverNode = ALLEY_COVER_NODES[0];
      sim.vipCrouchAmount = 0;

      sim.playerPos.set(0.65, 0, 2.8);
      sim.yaw = 0;
      sim.pitch = -0.02;
      sim.targetYaw = 0;
      sim.targetPitch = -0.02;
      sim.aimAssistLocked = false;
      sim.lastAimInputTime = -10;
      sim.playerBobDist = 0;
      sim.cameraTrauma = 0;
      sim.hitstopTimer = 0;

      sim.ammo = MAGAZINE_SIZE;
      sim.isReloading = false;
      sim.reloadTimer = 0;
      sim.muzzleFlashTimer = 0;
      sim.pistolRecoil = 0;
      pistolRig.muzzleFlash.visible = false;
      muzzlePointLight.intensity = 0;

      sim.vestArmor = MAX_VEST_ARMOR;
      sim.focusMeter = 1.0;
      sim.focusHeld = false;
      sim.focusToggle = false;

      sim.missionTimeSec = 0;
      sim.lastHudEmitTime = 0;
      sim.triggeredWaveIds.clear();
      sim.pendingSpawns.length = 0;
      sim.shotsFired = 0;
      sim.shotsHit = 0;
      sim.threatsNeutralized = 0;
      sim.bodyBlocks = 0;
      sim.civilianPenalties = 0;

      sim.alertBanner = 'ZONE 1 · ESCORT THE VIP TO THE EXTRACTION SUV (260M)';
      sim.alertTimer = 4.5;
      sim.civilianWarning = '';
      sim.civilianWarningTimer = 0;
      sim.soundWarningCooldown = 0;
      sim.extractionSequenceActive = false;
      sim.extractionTimer = 0;
      sim.extractionDialogue = '';

      vipRig.group.visible = true;
      vipRig.group.scale.setScalar(1);
      vipRig.group.rotation.set(0, 0, 0);
      vipRig.group.position.copy(sim.vipPos);
      vipRig.updateAnimation(0, 'walk', 0, 0);
      const ringMat = vipRig.escortRing.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(0x06b6d4);

      suvRig.group.position.set(0, 0, -262.5);
      suvRig.rearDoorPivot.rotation.y = 1.18;

      camera.position.set(sim.playerPos.x, 1.66, sim.playerPos.z);
      _euler.set(sim.pitch, sim.yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(_euler);

      spawnCiviliansForZone2();
      emitHudNow();
      ensureLoopRunning();
    }

    function emitHudNow() {
      const progressMeters = Math.max(0, Math.min(TOTAL_ALLEY_LENGTH_M, -sim.vipPos.z));
      let activeLaserCount = 0;
      let maxLaserUrgency = 0;
      let isBodyBlockingLaser = false;

      for (let i = 0; i < activeThreats.length; i++) {
        const t = activeThreats[i];
        if (t.active && t.lockTimer > 0) {
          activeLaserCount++;
          const u = Math.min(1, t.lockTimer / LASER_LOCK_DURATION_SEC);
          if (u > maxLaserUrgency) maxLaserUrgency = u;
          if (t.isBodyBlocked) isBodyBlockingLaser = true;
        }
      }

      onHudUpdateRef.current({
        distanceRemaining: getDistanceRemaining(progressMeters),
        progressMeters,
        missionTimeSec: sim.missionTimeSec,
        vipCommand: sim.vipCommand,
        vipInCover: sim.vipInCover,
        coverLabel: sim.currentCoverNode.label,
        ammo: sim.ammo,
        maxAmmo: MAGAZINE_SIZE,
        isReloading: sim.isReloading,
        reloadProgress: sim.isReloading ? 1 - sim.reloadTimer / RELOAD_DURATION_SEC : 0,
        vestArmor: sim.vestArmor,
        maxVestArmor: MAX_VEST_ARMOR,
        focusMeter: sim.focusMeter,
        isFocusActive: (sim.focusHeld || sim.focusToggle) && sim.focusMeter > 0.02,
        activeLaserCount,
        maxLaserUrgency,
        isBodyBlockingLaser,
        aimAssistLocked: sim.aimAssistLocked,
        alertBanner: sim.alertTimer > 0 ? sim.alertBanner : '',
        civilianWarning: sim.civilianWarningTimer > 0 ? sim.civilianWarning : '',
        threatsNeutralized: sim.threatsNeutralized,
        bodyBlocks: sim.bodyBlocks,
        pointerLocked: sim.pointerLocked,
        isExtractionCinematic: sim.extractionSequenceActive,
        extractionDialogue: sim.extractionSequenceActive ? sim.extractionDialogue : '',
      });
    }

    function triggerMissionEnd(outcome: GameOutcome, failureReason: string, killerLabel: string) {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      phaseRef.current = 'gameover';
      const progressMeters = Math.max(0, Math.min(TOTAL_ALLEY_LENGTH_M, -sim.vipPos.z));
      const distRem = getDistanceRemaining(progressMeters);
      const accuracyPercent = calculateAccuracyPercent(sim.shotsFired, sim.shotsHit);
      const { score, rank } = calculateMissionRank({
        outcome,
        completionTimeSec: sim.missionTimeSec,
        accuracyPercent,
        threatsNeutralized: sim.threatsNeutralized,
        bodyBlocks: sim.bodyBlocks,
        civilianPenalties: sim.civilianPenalties,
      });

      if (outcome !== 'victory') {
        soundEngine.playFlatlineDefeatSting();
      }

      const vipThankYouQuote =
        outcome === 'victory'
          ? sim.extractionDialogue || getVipExtractionQuote(rank, sim.bodyBlocks)
          : undefined;

      onMissionEndRef.current({
        outcome,
        failureReason,
        killerLabel,
        failureDistanceRemaining: distRem,
        completionTimeSec: sim.missionTimeSec,
        shotsFired: sim.shotsFired,
        shotsHit: sim.shotsHit,
        accuracyPercent,
        threatsNeutralized: sim.threatsNeutralized,
        bodyBlocks: sim.bodyBlocks,
        civilianPenalties: sim.civilianPenalties,
        score,
        rank,
        vipThankYouQuote,
      });
      onPhaseChangeRef.current('gameover');
    }

    function triggerStartReload() {
      if (sim.isReloading || sim.ammo >= MAGAZINE_SIZE || phaseRef.current !== 'playing') return;
      sim.isReloading = true;
      sim.reloadTimer = RELOAD_DURATION_SEC;
      soundEngine.playReloadClick();
      emitHudNow();
    }

    function triggerFirePistol() {
      if (phaseRef.current !== 'playing' || sim.extractionSequenceActive) return;
      if (sim.isReloading) return;
      if (sim.ammo <= 0) {
        triggerStartReload();
        return;
      }

      sim.ammo -= 1;
      sim.shotsFired += 1;
      sim.muzzleFlashTimer = 0.065;
      sim.pistolRecoil = 1.0;
      sim.cameraTrauma = Math.min(1, sim.cameraTrauma + 0.16);
      pistolRig.muzzleFlash.visible = true;
      pistolRig.muzzleFlash.rotation.z = Math.random() * Math.PI;
      muzzlePointLight.intensity = 5.5;
      soundEngine.playPistolShot(false);

      // Alert nearby civilians to duck and flee when shots fire
      for (let i = 0; i < activeCivilians.length; i++) {
        const civ = activeCivilians[i];
        if (civ.active && Math.abs(civ.group.position.z - sim.playerPos.z) < 42) {
          civ.fleeing = true;
        }
      }

      // 1. Center crosshair raycast against threats & civilians
      raycaster.setFromCamera(_centerNdc, camera);
      const hits = raycaster.intersectObjects(hitboxes, false);

      let neutralizedThreat: ThreatActorRig | null = null;
      let hitCivilian: CivilianActorRig | null = null;
      let hitPoint: THREE.Vector3 | null = null;

      if (hits.length > 0) {
        const firstHit = hits[0];
        hitPoint = firstHit.point;
        const tId = firstHit.object.userData.threatId;
        const cId = firstHit.object.userData.civilianId;

        if (tId) {
          neutralizedThreat = activeThreats.find((t) => t.id === tId && t.active) || null;
        } else if (cId) {
          hitCivilian = activeCivilians.find((c) => c.id === cId && c.active) || null;
        }
      }

      // 2. Smart laser-sight acquisition assist within a tight forward aim cone (helps touch/un-locked pointer)
      if (!neutralizedThreat && !hitCivilian) {
        camera.getWorldDirection(_v1);
        let bestDot = 0.965; // ~15 deg tactical laser assist cone
        for (let i = 0; i < activeThreats.length; i++) {
          const t = activeThreats[i];
          if (!t.active) continue;
          _v2.copy(t.group.position).addScaledVector(t.muzzleOffset, 1).sub(camera.position);
          const dist = _v2.length();
          if (dist > 68) continue;
          _v2.normalize();
          const dot = _v1.dot(_v2);
          if (dot > bestDot) {
            bestDot = dot;
            neutralizedThreat = t;
            hitPoint = t.group.position.clone().setY(t.group.position.y + 1.2);
          }
        }
      }

      if (neutralizedThreat) {
        sim.shotsHit += 1;
        sim.threatsNeutralized += 1;
        sim.hitstopTimer = 0.045;
        neutralizedThreat.active = false;
        neutralizedThreat.koTimer = 1.05;
        neutralizedThreat.hitFlashTimer = 0.08;
        neutralizedThreat.laserLine.visible = false;
        neutralizedThreat.setAnimState('death');
        soundEngine.playEnemyNeutralized();
        if (hitPoint) spawnSparks(hitPoint, 14);
        rebuildHitboxList();
      } else if (hitCivilian) {
        hitCivilian.active = false;
        hitCivilian.fleeing = true;
        sim.civilianPenalties += 1;
        sim.civilianWarning = 'WATCH YOUR FIRE — CIVILIAN HIT (-600 PTS)';
        sim.civilianWarningTimer = 3.2;
        soundEngine.playCivilianPenaltyWarning();
        rebuildHitboxList();
      } else {
        // Environment impact spark ahead
        camera.getWorldDirection(_v1);
        _v2.copy(camera.position).addScaledVector(_v1, 14);
        spawnSparks(_v2, 5);
      }

      if (sim.ammo === 0) {
        triggerStartReload();
      }
      emitHudNow();
    }

    function triggerToggleVipCommand() {
      if (phaseRef.current !== 'playing' || sim.extractionSequenceActive) return;
      sim.vipCommand = sim.vipCommand === 'MOVE' ? 'HOLD' : 'MOVE';
      if (sim.vipCommand === 'HOLD') {
        const progress = Math.max(0, -sim.vipPos.z);
        sim.currentCoverNode = findNearestCoverNode(progress);
      } else {
        sim.vipInCover = false;
      }
      soundEngine.playRadioChirp(sim.vipCommand);
      emitHudNow();
    }

    // Input Tracking (Keyboard, Mouse PointerLock, Touch Virtual Controls)
    const keysHeld = new Set<string>();
    const virtualMove = { x: 0, y: 0 };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (phaseRef.current === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          resetMissionState();
          phaseRef.current = 'playing';
          onPhaseChangeRef.current('playing');
        }
        return;
      }

      if (phaseRef.current === 'gameover') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          resetMissionState();
          phaseRef.current = 'playing';
          onPhaseChangeRef.current('playing');
        }
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (phaseRef.current === 'playing') {
          if (document.pointerLockElement) document.exitPointerLock?.();
          phaseRef.current = 'paused';
          onPhaseChangeRef.current('paused');
        } else if (phaseRef.current === 'paused') {
          phaseRef.current = 'playing';
          onPhaseChangeRef.current('playing');
        }
        return;
      }

      if (phaseRef.current !== 'playing') return;

      if (!keysHeld.has(e.code)) {
        // Edge-triggered one-shots
        if (e.code === 'KeyE') {
          triggerToggleVipCommand();
        } else if (e.code === 'KeyR') {
          triggerStartReload();
        } else if (e.code === 'Space' || e.code === 'KeyF') {
          triggerFirePistol();
        }
      }

      keysHeld.add(e.code);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        sim.focusHeld = true;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      keysHeld.delete(e.code);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        sim.focusHeld = false;
      }
    };

    const handleWindowBlur = () => {
      keysHeld.clear();
      sim.focusHeld = false;
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (phaseRef.current !== 'playing') return;
      if (document.pointerLockElement === renderer.domElement) {
        const assist = getActiveAimAssist(sim.targetYaw, sim.targetPitch);
        const sensitivity = 0.0021 * assist.frictionMultiplier;
        sim.targetYaw -= e.movementX * sensitivity;
        sim.targetPitch = THREE.MathUtils.clamp(
          sim.targetPitch - e.movementY * sensitivity,
          -1.1,
          1.15
        );
        sim.lastAimInputTime = sim.missionTimeSec;
      }
    };

    const handleCanvasMouseDown = (e: MouseEvent) => {
      if (phaseRef.current !== 'playing') return;
      soundEngine.startAmbientRainAndCityHum();

      if (e.button === 2) {
        e.preventDefault();
        triggerToggleVipCommand();
        return;
      }

      if (e.button === 0) {
        if (document.pointerLockElement !== renderer.domElement && !('ontouchstart' in window)) {
          try {
            renderer.domElement.requestPointerLock?.();
          } catch {}
        }
        triggerFirePistol();
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handlePointerLockChange = () => {
      sim.pointerLocked = document.pointerLockElement === renderer.domElement;
      emitHudNow();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('pointerlockchange', handlePointerLockChange);
    renderer.domElement.addEventListener('mousedown', handleCanvasMouseDown);
    renderer.domElement.addEventListener('contextmenu', handleContextMenu);

    // ResizeObserver for Responsive Layout
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // Expose actions to React HUD & Touch Controls
    actionsRef.current = {
      firePistol: triggerFirePistol,
      reloadPistol: triggerStartReload,
      toggleVipCommand: triggerToggleVipCommand,
      setFocusHeld: (active: boolean) => {
        sim.focusHeld = active;
      },
      toggleFocusMode: () => {
        sim.focusToggle = !sim.focusToggle;
        emitHudNow();
      },
      setVirtualMove: (vx: number, vy: number) => {
        virtualMove.x = vx;
        virtualMove.y = vy;
      },
      addLookDelta: (dx: number, dy: number) => {
        if (phaseRef.current !== 'playing') return;
        const assist = getActiveAimAssist(sim.targetYaw, sim.targetPitch);
        const sensitivity = 0.0052 * assist.frictionMultiplier;
        sim.targetYaw -= dx * sensitivity;
        sim.targetPitch = THREE.MathUtils.clamp(
          sim.targetPitch - dy * sensitivity,
          -1.1,
          1.15
        );
        // Apply directly to yaw/pitch so touch aiming responds snappily without sluggish damping lag
        sim.yaw = sim.targetYaw;
        sim.pitch = sim.targetPitch;
        sim.lastAimInputTime = sim.missionTimeSec;
      },
      resetMission: () => {
        virtualMove.x = 0;
        virtualMove.y = 0;
        keysHeld.clear();
        resetMissionState();
      },
    };

    // 2. Main Animation & Simulation Loop (with Software-WebGL afterDraw pacing & zero duplicate loops)
    let rafId = 0;
    let timeoutId = 0;
    let loopScheduled = false;
    let disposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          timeoutId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          timeoutId = window.setTimeout(cb, 80);
        }
      };
      timeoutId = window.setTimeout(poll, 5);
    }

    function scheduleNextFrame() {
      if (disposed || loopScheduled) return;
      loopScheduled = true;
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    }

    ensureLoopRunning = () => {
      if (disposed) return;
      clock.getDelta();
      if (!loopScheduled) {
        scheduleNextFrame();
      }
    };

    function prewarmShadersAndMixers() {
      if (disposed || isSoftwareGl) return;

      // Temporarily activate muzzle flash, dynamic point light, and a visible hit-spark instance
      const prevFlashVis = pistolRig.muzzleFlash.visible;
      const prevLightInt = muzzlePointLight.intensity;
      pistolRig.muzzleFlash.visible = true;
      muzzlePointLight.intensity = 5.5;

      _dummyObj.position.set(0, 1.5, -2.5);
      _dummyObj.scale.setScalar(1);
      _dummyObj.updateMatrix();
      sparkMesh.setMatrixAt(0, _dummyObj.matrix);
      sparkMesh.instanceMatrix.needsUpdate = true;

      // Spawn temporary threat actors of all 3 archetypes in camera frustum to pre-bind death mixers & compile shaders
      const archetypes: Array<'rooftop_sniper' | 'doorway_ambusher' | 'car_flanker'> = [
        'rooftop_sniper',
        'doorway_ambusher',
        'car_flanker',
      ];
      const tempThreats = archetypes.map((arch, idx) => {
        const t = createThreatActor(
          `prewarm-${arch}`,
          arch,
          'PREWARM',
          new THREE.Vector3((idx - 1) * 1.2, 0, -4.0),
          new THREE.Vector3(0, 0, 0),
          scene
        );
        t.laserLine.visible = true;
        t.setAnimState('shoot');
        t.updateAnimation(0.016);
        t.setAnimState('death');
        t.updateAnimation(0.016);
        t.hitFlashTimer = 0.04;
        t.updateAnimation(0.016);
        t.setAnimState('aim');
        t.updateAnimation(0.016);
        return t;
      });

      scene.updateMatrixWorld(true);
      renderer.compile(scene, camera);

      // Clean up temporary pre-warm actors and restore muzzle flash / spark pool state
      tempThreats.forEach((t) => {
        t.laserLine.visible = false;
        scene.remove(t.group);
        scene.remove(t.laserLine);
      });

      pistolRig.muzzleFlash.visible = prevFlashVis;
      muzzlePointLight.intensity = prevLightInt;
      _dummyObj.position.set(0, -100, 0);
      _dummyObj.scale.setScalar(0.001);
      _dummyObj.updateMatrix();
      sparkMesh.setMatrixAt(0, _dummyObj.matrix);
      sparkMesh.instanceMatrix.needsUpdate = true;
    }

    resetMissionState();
    prewarmShadersAndMixers();
    preloadGameModels().then(() => {
      if (!disposed) {
        prewarmShadersAndMixers();
      }
    });

    function updateEnvironmentVisuals(dt: number, cameraZ: number) {
      // Update falling rain streaks centered around cameraZ
      const rainPos = alleyRig.rainPositions;
      for (let i = 0; i < rainPos.length; i += 6) {
        rainPos[i + 1] -= dt * 19.5;
        rainPos[i + 4] = rainPos[i + 1] - 0.65;
        if (rainPos[i + 1] < 0) {
          rainPos[i + 1] = 9.5 + Math.random() * 2.5;
          rainPos[i + 4] = rainPos[i + 1] - 0.65;
          rainPos[i + 2] = cameraZ + (Math.random() - 0.65) * 36;
          rainPos[i + 5] = rainPos[i + 2];
        }
      }
      (alleyRig.rainSegments.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      // Update steam vents
      for (let i = 0; i < alleyRig.steamData.length; i++) {
        const s = alleyRig.steamData[i];
        s.y += dt * s.speed;
        if (s.y > 3.4) s.y = s.baseY;
        _dummyObj.position.set(s.x, s.y, s.z);
        const puffScale = s.scale * (0.7 + (s.y / 3.4) * 0.9);
        _dummyObj.scale.setScalar(puffScale);
        _dummyObj.updateMatrix();
        alleyRig.steamMesh.setMatrixAt(i, _dummyObj.matrix);
      }
      alleyRig.steamMesh.instanceMatrix.needsUpdate = true;

      // Subtle sodium streetlight flicker
      const tNow = sim.missionTimeSec + sim.titleOrbitTime;
      for (let i = 0; i < alleyRig.flickerLights.length; i++) {
        const fl = alleyRig.flickerLights[i];
        const flicker = Math.sin(tNow * 14 + fl.phase) * Math.cos(tNow * 23 + fl.phase);
        fl.light.intensity = fl.baseIntensity * (flicker > 0.72 ? 0.68 : 1.0);
      }

      // Pooled Spark Particles
      for (let i = 0; i < sparkCap; i++) {
        const sp = sparkPool[i];
        if (sp.active) {
          sp.life -= dt;
          if (sp.life <= 0) {
            sp.active = false;
            _dummyObj.position.set(0, -100, 0);
            _dummyObj.scale.setScalar(0.001);
          } else {
            sp.x += sp.vx * dt;
            sp.y += sp.vy * dt;
            sp.z += sp.vz * dt;
            sp.vy -= 14 * dt;
            _dummyObj.position.set(sp.x, sp.y, sp.z);
            _dummyObj.scale.setScalar(Math.max(0.1, sp.life * 4));
          }
        } else {
          _dummyObj.position.set(0, -100, 0);
          _dummyObj.scale.setScalar(0.001);
        }
        _dummyObj.updateMatrix();
        sparkMesh.setMatrixAt(i, _dummyObj.matrix);
      }
      sparkMesh.instanceMatrix.needsUpdate = true;
    }

    function tick() {
      loopScheduled = false;
      if (disposed) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);

      const currentPhase = phaseRef.current;

      if (currentPhase === 'title') {
        // Stage Approach #1 & #3: Live World Camera Tour framing the VIP in her ivory coat on the right half of the screen
        sim.titleOrbitTime += dt;
        const swayX = -0.75 + Math.sin(sim.titleOrbitTime * 0.5) * 0.35;
        const swayY = 1.48 + Math.cos(sim.titleOrbitTime * 0.4) * 0.08;
        camera.position.set(swayX, swayY, 2.35);
        camera.lookAt(-0.45, 1.25, -4.5);
        pistolRig.group.visible = false;

        vipRig.updateAnimation(dt, 'idle', 0, 0);
        updateEnvironmentVisuals(dt, camera.position.z);
        renderer.render(scene, camera);
      } else if (currentPhase === 'paused' || currentPhase === 'gameover') {
        // Keep scene rendered cleanly while frozen
        renderer.render(scene, camera);
      } else if (currentPhase === 'playing') {
        pistolRig.group.visible = true;

        // Focus Mode (50% time scale for up to 2.5s)
        const wantFocus = sim.focusHeld || sim.focusToggle;
        let isFocusActive = false;
        if (wantFocus && sim.focusMeter > 0.01) {
          isFocusActive = true;
          sim.focusMeter = Math.max(0, sim.focusMeter - dt / FOCUS_MAX_DURATION_SEC);
          if (sim.focusMeter <= 0.01) {
            sim.focusToggle = false;
          }
        } else if (!wantFocus) {
          sim.focusMeter = Math.min(1, sim.focusMeter + dt * FOCUS_RECHARGE_RATE);
        }

        const timeScale = isFocusActive ? FOCUS_TIME_SCALE : 1.0;

        // Visual-only timers tick in real dt even during hitstop
        if (sim.muzzleFlashTimer > 0) {
          sim.muzzleFlashTimer -= dt;
          if (sim.muzzleFlashTimer <= 0) {
            pistolRig.muzzleFlash.visible = false;
            muzzlePointLight.intensity = 0;
          }
        }
        sim.pistolRecoil = THREE.MathUtils.damp(sim.pistolRecoil, 0, 16, dt);
        sim.cameraTrauma = Math.max(0, sim.cameraTrauma - dt * 1.9);

        let missionEndedThisTick = false;

        if (sim.hitstopTimer > 0) {
          sim.hitstopTimer -= dt;
        } else {
          const simDt = dt * timeScale;
          sim.missionTimeSec += dt;

          if (sim.alertTimer > 0) sim.alertTimer -= dt;
          if (sim.civilianWarningTimer > 0) sim.civilianWarningTimer -= dt;
          if (sim.soundWarningCooldown > 0) sim.soundWarningCooldown -= dt;

          // Reload timer
          if (sim.isReloading) {
            sim.reloadTimer -= dt;
            if (sim.reloadTimer <= 0) {
              sim.isReloading = false;
              sim.ammo = MAGAZINE_SIZE;
            }
          }

          // 1. Player First-Person Movement (WASD / Arrow keys / Virtual Thumbstick)
          let moveForward = 0;
          let moveRight = 0;
          if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) moveForward += 1;
          if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) moveForward -= 1;
          if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) moveRight += 1;
          if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) moveRight -= 1;

          moveForward += virtualMove.y;
          moveRight += virtualMove.x;

          if (moveForward !== 0 || moveRight !== 0) {
            const len = Math.hypot(moveForward, moveRight);
            const normF = moveForward / Math.max(1, len);
            const normR = moveRight / Math.max(1, len);

            const sinY = Math.sin(sim.yaw);
            const cosY = Math.cos(sim.yaw);

            const stepX = (-sinY * normF + cosY * normR) * PLAYER_MOVE_SPEED_MPS * dt;
            const stepZ = (-cosY * normF - sinY * normR) * PLAYER_MOVE_SPEED_MPS * dt;

            sim.playerPos.x = THREE.MathUtils.clamp(sim.playerPos.x + stepX, -4.1, 4.1);
            // Keep bodyguard within tactical escort radius of VIP and inside the 260m alley
            const minZ = Math.max(-TOTAL_ALLEY_LENGTH_M - 1.0, sim.vipPos.z - 18);
            const maxZ = Math.min(4.0, sim.vipPos.z + 16);
            sim.playerPos.z = THREE.MathUtils.clamp(sim.playerPos.z + stepZ, minZ, maxZ);

            // Prevent player from walking inside any cover box (dumpsters, vehicles, barriers)
            const playerResolved = resolveCoverObstacleCollision(
              sim.playerPos.x,
              sim.playerPos.z,
              0.52
            );
            sim.playerPos.x = THREE.MathUtils.clamp(playerResolved.x, -4.1, 4.1);
            sim.playerPos.z = THREE.MathUtils.clamp(playerResolved.z, minZ, maxZ);
            sim.playerBobDist += Math.hypot(stepX, stepZ);
          }

          // 2. VIP Movement & Cover Behavior (MOVE vs HOLD)
          if (!sim.extractionSequenceActive) {
            if (sim.vipCommand === 'MOVE') {
              sim.vipInCover = false;
              // In the final 10m approaching the armored SUV, guide the VIP smoothly to the right (+X) lane beside the open passenger door
              const approachingSuv = sim.vipPos.z <= -(TOTAL_ALLEY_LENGTH_M - 10);
              const targetX = approachingSuv ? VIP_EXTRACTION_DOOR_POS.x : 0.0;
              const stepZ = -VIP_MOVE_SPEED_MPS * simDt;
              sim.vipPos.z = Math.max(VIP_EXTRACTION_DOOR_POS.z, sim.vipPos.z + stepZ);
              sim.vipPos.x = THREE.MathUtils.damp(
                sim.vipPos.x,
                targetX,
                approachingSuv ? 5.5 : 4.5,
                simDt
              );
              sim.vipWalkDistance += Math.abs(stepZ);
              sim.vipCrouchAmount = THREE.MathUtils.damp(sim.vipCrouchAmount, 0, 8, simDt);
            } else {
              // HOLD: Move cleanly to ~1.35m behind the nearest cover box's back edge (+Z side)
              const cov = sim.currentCoverNode;
              const { halfX, halfZ } = getCoverBoxHalfExtents(cov);
              const holdTarget = getVipCoverHoldTarget(cov, 1.35);

              // If VIP is currently alongside or past the back edge of the cover box, steer via the clear central lane first so she never clips the box corner
              const backClearZ = cov.z + halfZ + 0.62;
              let steerX = holdTarget.x;
              let steerZ = holdTarget.z;
              if (sim.vipPos.z < backClearZ && Math.abs(sim.vipPos.x - cov.x) < halfX + 0.62) {
                const clearLaneX = cov.x >= 0 ? cov.x - (halfX + 0.72) : cov.x + (halfX + 0.72);
                steerX = clearLaneX;
                steerZ = holdTarget.z;
              }

              const dx = steerX - sim.vipPos.x;
              const dz = steerZ - sim.vipPos.z;
              const distToSteer = Math.hypot(dx, dz);
              const finalDistToHold = Math.hypot(
                holdTarget.x - sim.vipPos.x,
                holdTarget.z - sim.vipPos.z
              );

              if (finalDistToHold > 0.08 && distToSteer > 0.01) {
                const moveStep = Math.min(distToSteer, VIP_COVER_SPRINT_SPEED_MPS * simDt);
                sim.vipPos.x += (dx / distToSteer) * moveStep;
                sim.vipPos.z += (dz / distToSteer) * moveStep;
                sim.vipWalkDistance += moveStep;
                sim.vipInCover = finalDistToHold < 0.55;
              } else {
                sim.vipPos.x = holdTarget.x;
                sim.vipPos.z = holdTarget.z;
                sim.vipInCover = true;
              }
              sim.vipCrouchAmount = THREE.MathUtils.damp(
                sim.vipCrouchAmount,
                sim.vipInCover ? 1 : 0.4,
                9,
                simDt
              );
            }

            // Enforce generous bounding-box + 0.55m radius collision against all cover boxes & the armored extraction SUV
            const vipResolved = resolveCoverObstacleCollision(sim.vipPos.x, sim.vipPos.z, 0.55);
            sim.vipPos.x = THREE.MathUtils.clamp(vipResolved.x, -4.1, 4.1);
            sim.vipPos.z = THREE.MathUtils.clamp(vipResolved.z, VIP_EXTRACTION_DOOR_POS.z, 2.0);

            // Update VIP AnimationMixer (walk on MOVE, run_to_cover / crouch_hold on HOLD) & escort ring tint
            vipRig.group.position.copy(sim.vipPos);
            const targetVipState =
              sim.vipCommand === 'MOVE'
                ? 'walk'
                : sim.vipInCover
                ? 'crouch_hold'
                : 'run_to_cover';
            vipRig.updateAnimation(simDt, targetVipState, sim.vipWalkDistance, sim.vipCrouchAmount);

            const ringMat = vipRig.escortRing.material as THREE.MeshBasicMaterial;
            ringMat.color.setHex(sim.vipCommand === 'MOVE' ? 0x06b6d4 : 0xf59e0b);

            // Check if VIP has reached 0m (260m progressed beside the open passenger door) and trigger the 2.5s cinematic extraction beat!
            const progressMeters = Math.max(0, -sim.vipPos.z);
            if (progressMeters >= TOTAL_ALLEY_LENGTH_M - 0.15) {
              sim.extractionSequenceActive = true;
              sim.extractionTimer = 0;

              // Disarm any remaining threats so no stray lasers interrupt the cinematic extraction moment
              sim.pendingSpawns.length = 0;
              for (let i = 0; i < activeThreats.length; i++) {
                activeThreats[i].active = false;
                activeThreats[i].laserLine.visible = false;
              }

              const prelimAcc = calculateAccuracyPercent(sim.shotsFired, sim.shotsHit);
              const { rank: prelimRank } = calculateMissionRank({
                outcome: 'victory',
                completionTimeSec: sim.missionTimeSec,
                accuracyPercent: prelimAcc,
                threatsNeutralized: sim.threatsNeutralized,
                bodyBlocks: sim.bodyBlocks,
                civilianPenalties: sim.civilianPenalties,
              });
              sim.extractionDialogue = getVipExtractionQuote(prelimRank, sim.bodyBlocks);
              sim.alertBanner = 'EXTRACTION POINT REACHED · VIP SECURED';
              sim.alertTimer = 4.0;
              soundEngine.playExtractionVictorySting();
              emitHudNow();
            }

            // 3. Trigger Escalating Encounter Waves based on VIP Progress
            for (let i = 0; i < ENCOUNTER_WAVES.length; i++) {
              const wave = ENCOUNTER_WAVES[i];
              if (progressMeters >= wave.triggerMeters && !sim.triggeredWaveIds.has(wave.id)) {
                sim.triggeredWaveIds.add(wave.id);
                sim.alertBanner = wave.alertText;
                sim.alertTimer = 4.2;
                wave.threats.forEach((tSpec) => {
                  sim.pendingSpawns.push({
                    dueTime: sim.missionTimeSec + tSpec.delaySec,
                    spec: tSpec,
                  });
                });
              }
            }
          } else {
            // ~2.5-Second Cinematic Extraction Beat:
            // Phase 1 (0.0s -> 1.85s): VIP stands cleanly outside beside the SUV's open passenger door (offset +1.85m laterally), faces the player in the rain, and delivers her thank-you quote
            // Phase 2 (1.85s -> 2.55s): VIP steps into the open passenger doorway, fades into the vehicle, rear door latches shut, and SUV pulls away
            sim.extractionTimer += dt;
            if (sim.extractionTimer < 1.85) {
              vipRig.group.position.lerp(
                _v1.set(VIP_EXTRACTION_DOOR_POS.x, 0, VIP_EXTRACTION_DOOR_POS.z),
                Math.min(1, dt * 7)
              );
              // Rotate VIP smoothly to face the player camera (+Z / slightly -X direction)
              const faceDx = sim.playerPos.x - vipRig.group.position.x;
              const faceDz = sim.playerPos.z - vipRig.group.position.z;
              const desiredVipRotY = Math.atan2(faceDx, faceDz) + Math.PI;
              vipRig.group.rotation.y = dampAngleRad(vipRig.group.rotation.y, desiredVipRotY, 8, dt);
              vipRig.updateAnimation(dt, 'idle', sim.vipWalkDistance, 0);
            } else {
              const boardElapsed = sim.extractionTimer - 1.85;
              if (boardElapsed < 0.35) {
                vipRig.group.position.lerp(_v1.set(1.08, 0.28, -261.85), dt * 8);
                vipRig.group.scale.setScalar(Math.max(0.08, 1 - boardElapsed * 2.5));
              } else {
                vipRig.group.visible = false;
                suvRig.rearDoorPivot.rotation.y = THREE.MathUtils.damp(
                  suvRig.rearDoorPivot.rotation.y,
                  0,
                  16,
                  dt
                );
                suvRig.group.position.z -= (boardElapsed - 0.35) * 14.5 * dt;
              }
            }

            if (sim.extractionTimer >= 2.55) {
              vipRig.group.scale.setScalar(1);
              triggerMissionEnd('victory', '', '');
              missionEndedThisTick = true;
            }
          }

          // Process pending wave threat spawns
          for (let i = sim.pendingSpawns.length - 1; i >= 0; i--) {
            if (sim.missionTimeSec >= sim.pendingSpawns[i].dueTime) {
              const spec = sim.pendingSpawns[i].spec;
              sim.pendingSpawns.splice(i, 1);
              const threat = createThreatActor(
                spec.id,
                spec.archetype,
                spec.label,
                new THREE.Vector3(spec.spawnPos.x, spec.spawnPos.y, spec.spawnPos.z),
                new THREE.Vector3(spec.patrolOffset.x, spec.patrolOffset.y, spec.patrolOffset.z),
                scene
              );
              activeThreats.push(threat);
              rebuildHitboxList();
            }
          }

          // 4. Update Threats: 3 Distinct Movement Policies, 1.6s Red Laser Lock-On, & Body-Blocking
          const vipTargetPoint = {
            x: sim.vipPos.x,
            y: sim.vipPos.y + 1.28 - sim.vipCrouchAmount * 0.38,
            z: sim.vipPos.z,
          };

          let highestUrgency = 0;

          for (let i = activeThreats.length - 1; i >= 0; i--) {
            const t = activeThreats[i];

            if (!t.active) {
              // Play Death01 clip via AnimationMixer (or fallback topple) before removing mesh
              if (t.koTimer > 0) {
                t.koTimer -= dt;
                t.updateAnimation(dt);
                if (t.koTimer <= 0) {
                  scene.remove(t.group);
                  scene.remove(t.laserLine);
                  activeThreats.splice(i, 1);
                }
              }
              continue;
            }

            t.updateAnimation(simDt);

            // Distinct Archetype Movement Policies:
            t.patrolPhase += simDt * (t.archetype === 'car_flanker' ? 2.4 : 1.4);
            if (t.archetype === 'rooftop_sniper') {
              // Policy 1: Elevated balcony overwatch sway
              t.group.position.x = t.spawnPos.x + Math.sin(t.patrolPhase * 0.7) * t.patrolOffset.x;
            } else if (t.archetype === 'doorway_ambusher') {
              // Policy 2: Peeks out from recessed doorway alcove and leans into firing lane
              const leanProgress = Math.min(1, (1 - Math.cos(t.patrolPhase)) * 0.65);
              t.group.position.x = t.spawnPos.x + t.patrolOffset.x * leanProgress;
              t.group.position.z = t.spawnPos.z + t.patrolOffset.z * leanProgress;
            } else {
              // Policy 3: Car Flanker strafes laterally behind cover vehicles
              t.group.position.x = t.spawnPos.x + Math.sin(t.patrolPhase) * t.patrolOffset.x;
            }

            // Rotate threat to face VIP
            const angleToVip = Math.atan2(
              vipTargetPoint.x - t.group.position.x,
              vipTargetPoint.z - t.group.position.z
            );
            t.group.rotation.y = angleToVip;

            if (t.cooldownTimer > 0) {
              t.cooldownTimer -= simDt;
              t.laserLine.visible = false;
              if (t.cooldownTimer <= 0.6) {
                t.setAnimState('aim');
              }
              continue;
            }

            t.setAnimState('aim');

            // Advance 1.6s Laser Lock-On onto the VIP
            const coverLockFactor = sim.vipInCover ? 0.68 : 1.0;
            t.lockTimer += simDt * coverLockFactor;

            // Compute Muzzle World Position anchored to chest/weapon height
            _v1.copy(t.muzzleOffset).applyAxisAngle(_v2.set(0, 1, 0), t.group.rotation.y);
            const muzzleWorld = {
              x: t.group.position.x + _v1.x,
              y: t.group.position.y + _v1.y,
              z: t.group.position.z + _v1.z,
            };

            // Check if Player is physically stepping into the laser line to body-block!
            const blockCheck = isLaserBodyBlocked(muzzleWorld, vipTargetPoint, {
              x: sim.playerPos.x,
              y: sim.playerPos.y,
              z: sim.playerPos.z,
            });
            t.isBodyBlocked = blockCheck.blocked;

            const laserEnd = blockCheck.blocked ? blockCheck.interceptPoint : vipTargetPoint;
            const posAttr = t.laserLine.geometry.attributes.position as THREE.BufferAttribute;
            posAttr.setXYZ(0, muzzleWorld.x, muzzleWorld.y, muzzleWorld.z);
            posAttr.setXYZ(1, laserEnd.x, laserEnd.y, laserEnd.z);
            posAttr.needsUpdate = true;

            t.laserLine.visible = !sim.extractionSequenceActive;
            const urgency = Math.min(1, t.lockTimer / LASER_LOCK_DURATION_SEC);
            if (urgency > highestUrgency) highestUrgency = urgency;

            // Pulse laser color & opacity as 1.6s lock nears completion
            if (t.isBodyBlocked) {
              t.laserMat.color.setHex(0xf59e0b); // Amber-gold when intercepted by player's Kevlar vest
              t.laserMat.opacity = 0.95;
            } else {
              const pulse = urgency > 0.72 ? (Math.sin(sim.missionTimeSec * 36) > 0 ? 1.0 : 0.35) : 0.88;
              t.laserMat.color.setHex(0xff1e27);
              t.laserMat.opacity = pulse;
            }

            // When 1.6s Laser Lock-On completes -> Threat Fires!
            if (t.lockTimer >= LASER_LOCK_DURATION_SEC && !sim.extractionSequenceActive) {
              t.setAnimState('shoot');
              soundEngine.playPistolShot(true);

              if (t.isBodyBlocked) {
                // Player heroically body-blocked the sniper round with their vest!
                sim.bodyBlocks += 1;
                sim.vestArmor -= 1;
                sim.cameraTrauma = 0.85;
                sim.hitstopTimer = 0.055;
                t.lockTimer = 0;
                t.cooldownTimer = 1.25;
                soundEngine.playVestImpact();

                if (sim.vestArmor <= 0) {
                  triggerMissionEnd(
                    'agent_down',
                    'MISSION FAILED: AGENT DOWN',
                    `${t.label} broke your Kevlar vest at ${getDistanceRemaining(Math.max(0, -sim.vipPos.z))}m`
                  );
                  missionEndedThisTick = true;
                  break;
                } else {
                  sim.alertBanner = `BODY-BLOCKED SHOT! VEST ARMOR ${sim.vestArmor}/${MAX_VEST_ARMOR} REMAINING`;
                  sim.alertTimer = 2.8;
                }
              } else {
                // Direct hit on the VIP -> Instant Mission Failed
                triggerMissionEnd(
                  'vip_lost',
                  'MISSION FAILED: VIP LOST',
                  `${t.label} at ${getDistanceRemaining(Math.max(0, -sim.vipPos.z))}m`
                );
                missionEndedThisTick = true;
                break;
              }
            }
          }

          if (!missionEndedThisTick && highestUrgency > 0.15 && sim.soundWarningCooldown <= 0) {
            soundEngine.playLaserLockWarning(highestUrgency);
            sim.soundWarningCooldown = Math.max(0.14, 0.45 - highestUrgency * 0.28);
          }

          // 5. Update Zone 2 Civilians (raise hands and flee when shots fire or threats active)
          if (!missionEndedThisTick) {
            for (let i = 0; i < activeCivilians.length; i++) {
              const civ = activeCivilians[i];
              if (!civ.active) continue;

              if (activeThreats.length > 0 && Math.abs(civ.group.position.z - sim.vipPos.z) < 28) {
                civ.fleeing = true;
              }

              civ.walkPhase += simDt * (civ.fleeing ? 9.5 : 2.8);
              const legSwing = Math.sin(civ.walkPhase) * (civ.fleeing ? 0.65 : 0.25);
              civ.leftLeg.rotation.x = legSwing;
              civ.rightLeg.rotation.x = -legSwing;

              if (civ.fleeing) {
                // Raise hands up and run toward alley side alcoves
                civ.leftArm.rotation.x = -2.6;
                civ.rightArm.rotation.x = -2.6;
                civ.group.position.x += civ.fleeDirX * 3.1 * simDt;
                civ.group.rotation.y = civ.fleeDirX > 0 ? Math.PI / 2 : -Math.PI / 2;
                if (Math.abs(civ.group.position.x) > 4.6) {
                  civ.active = false;
                  civ.group.visible = false;
                  rebuildHitboxList();
                }
              } else {
                civ.group.position.x = Math.sin(civ.walkPhase * 0.35) * 1.6;
              }
            }
          }
        }

        // 6. Smooth Camera Damping, Magnetic Aim-Assist, & Tactical Pistol View-Model
        const assist = getActiveAimAssist(sim.yaw, sim.pitch);
        sim.aimAssistLocked = assist.locked;

        if (assist.locked && !sim.extractionSequenceActive) {
          const recentlyAimed = sim.missionTimeSec - sim.lastAimInputTime < 0.45;
          const pullRate = recentlyAimed ? 5.2 : 2.4;
          const proximity = Math.max(0, 1 - assist.angularDistance / 0.24);
          const pullFactor = Math.min(1, dt * pullRate * (0.4 + proximity * 0.6));
          sim.targetYaw += assist.deltaYaw * pullFactor;
          sim.targetPitch = THREE.MathUtils.clamp(
            sim.targetPitch + assist.deltaPitch * pullFactor,
            -1.1,
            1.15
          );
        }

        if (sim.extractionSequenceActive) {
          // Smoothly position and focus camera toward the VIP standing cleanly outside beside the open armored SUV passenger door
          sim.playerPos.lerp(_v1.set(0.45, 0, -257.6), Math.min(1, dt * 4.5));
          const focusDx = VIP_EXTRACTION_DOOR_POS.x - sim.playerPos.x;
          const focusDz = VIP_EXTRACTION_DOOR_POS.z - sim.playerPos.z;
          const desiredYaw = Math.atan2(-focusDx, -focusDz);
          sim.targetYaw = dampAngleRad(sim.targetYaw, desiredYaw, 6.5, dt);
          sim.targetPitch = THREE.MathUtils.damp(sim.targetPitch, -0.06, 6.5, dt);
          sim.yaw = dampAngleRad(sim.yaw, sim.targetYaw, 10, dt);
          sim.pitch = THREE.MathUtils.damp(sim.pitch, sim.targetPitch, 10, dt);
        } else {
          // Snappy camera rotation response (touch aiming sets yaw/pitch directly; mouse & aim-assist use responsive lambda=42)
          sim.yaw = dampAngleRad(sim.yaw, sim.targetYaw, 42, dt);
          sim.pitch = THREE.MathUtils.damp(sim.pitch, sim.targetPitch, 42, dt);
        }

        const bobY = sim.extractionSequenceActive ? 0 : Math.sin(sim.playerBobDist * 3.8) * 0.032;
        const bobX = sim.extractionSequenceActive ? 0 : Math.cos(sim.playerBobDist * 1.9) * 0.018;
        const shakeSq = sim.cameraTrauma * sim.cameraTrauma;
        const shakeYaw = (Math.random() - 0.5) * shakeSq * 0.06;
        const shakePitch = (Math.random() - 0.5) * shakeSq * 0.06;

        camera.position.set(sim.playerPos.x + bobX, 1.66 + bobY, sim.playerPos.z);
        _euler.set(sim.pitch + shakePitch, sim.yaw + shakeYaw, 0, 'YXZ');
        camera.quaternion.setFromEuler(_euler);

        // Tactical Reload Animation (1.2s) & Recoil on Pistol View-Model (holsters smoothly during extraction cinematic)
        if (sim.extractionSequenceActive) {
          pistolRig.group.position.y = THREE.MathUtils.damp(pistolRig.group.position.y, -0.55, 8, dt);
          pistolRig.group.rotation.x = THREE.MathUtils.damp(pistolRig.group.rotation.x, -0.45, 8, dt);
        } else if (sim.isReloading) {
          const reloadPhase = 1 - sim.reloadTimer / RELOAD_DURATION_SEC;
          const tilt = Math.sin(reloadPhase * Math.PI);
          pistolRig.group.position.set(0.24 - tilt * 0.05, -0.22 - tilt * 0.08, -0.44);
          pistolRig.group.rotation.set(tilt * 0.45, 0, tilt * 0.62);
          const magDrop = reloadPhase < 0.5 ? reloadPhase * 2 : (1 - reloadPhase) * 2;
          pistolRig.magMesh.position.y = -0.07 - magDrop * 0.14;
        } else {
          pistolRig.group.position.set(
            0.24 + bobX * 0.4,
            -0.22 - bobY * 0.4 + sim.pistolRecoil * 0.018,
            -0.44 + sim.pistolRecoil * 0.055
          );
          pistolRig.group.rotation.set(sim.pistolRecoil * 0.24, 0, 0);
          pistolRig.slideMesh.position.z = -0.02 + sim.pistolRecoil * 0.04;
          pistolRig.magMesh.position.y = -0.07;
        }

        dirLight.position.set(sim.playerPos.x + 6, 18, sim.playerPos.z + 10);
        dirLight.target.position.set(sim.playerPos.x, 0, sim.playerPos.z - 12);

        updateEnvironmentVisuals(dt, camera.position.z);
        renderer.render(scene, camera);

        // Throttle React HUD state updates to ~10 Hz
        if (sim.missionTimeSec - sim.lastHudEmitTime >= 0.095) {
          sim.lastHudEmitTime = sim.missionTimeSec;
          emitHudNow();
        }
      }

      scheduleNextFrame();
    }

    scheduleNextFrame();

    return () => {
      disposed = true;
      loopScheduled = false;
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      renderer.domElement.removeEventListener('mousedown', handleCanvasMouseDown);
      renderer.domElement.removeEventListener('contextmenu', handleContextMenu);
      soundEngine.stopAmbient();
      renderer.dispose();
    };
  }, [actionsRef]);

  return (
    <div
      ref={mountRef}
      data-testid="escort-3d-viewport"
      className="fixed inset-0 w-full h-full overflow-hidden bg-[#06080d]"
    />
  );
};
