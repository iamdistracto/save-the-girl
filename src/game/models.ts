import * as THREE from 'three';
import { ThreatArchetype } from './rules';

export interface VipActorRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  headGroup: THREE.Group;
  escortRing: THREE.Mesh;
}

export interface ThreatActorRig {
  id: string;
  archetype: ThreatArchetype;
  label: string;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  hitboxMesh: THREE.Mesh;
  muzzleOffset: THREE.Vector3;
  laserLine: THREE.Line;
  laserMat: THREE.LineBasicMaterial;
  spawnPos: THREE.Vector3;
  patrolOffset: THREE.Vector3;
  active: boolean;
  koTimer: number; // > 0 when defeated and toppling
  lockTimer: number; // counts 0 -> 1.6s
  cooldownTimer: number;
  patrolPhase: number;
  hitFlashTimer: number;
  isBodyBlocked: boolean;
}

export interface CivilianActorRig {
  id: string;
  group: THREE.Group;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  hitboxMesh: THREE.Mesh;
  fleeing: boolean;
  fleeDirX: number;
  active: boolean;
  walkPhase: number;
}

export interface ArmoredSuvRig {
  group: THREE.Group;
  rearDoorPivot: THREE.Group;
}

export interface FirstPersonPistolRig {
  group: THREE.Group;
  slideMesh: THREE.Mesh;
  magMesh: THREE.Mesh;
  muzzleFlash: THREE.Mesh;
  laserBeam: THREE.Mesh;
}

const sharedContactShadowGeo = new THREE.CircleGeometry(0.55, 16);
sharedContactShadowGeo.rotateX(-Math.PI / 2);
const sharedContactShadowMat = new THREE.MeshBasicMaterial({
  color: 0x000000,
  transparent: true,
  opacity: 0.45,
  depthWrite: false,
});

/**
 * Creates a procedural asphalt micro-relief bump/roughness texture.
 */
export function createWetAsphaltTextures(maxAnisotropy: number): {
  albedoMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  aCtx.fillStyle = '#0a0e16';
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#8a8a8a';
  rCtx.fillRect(0, 0, size, size);

  // Dark wet puddles (moderate-low roughness for subtle noir sheen without harsh white glare)
  for (let i = 0; i < 28; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rx = 18 + Math.random() * 42;
    const ry = 14 + Math.random() * 34;

    const grad = rCtx.createRadialGradient(px, py, 2, px, py, rx);
    grad.addColorStop(0, '#3a3a3a');
    grad.addColorStop(0.7, '#5c5c5c');
    grad.addColorStop(1, 'rgba(138,138,138,0)');
    rCtx.fillStyle = grad;
    rCtx.beginPath();
    rCtx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
    rCtx.fill();
  }

  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 12 + Math.floor(Math.random() * 18);
    aCtx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    aCtx.fillRect(x, y, 2, 2);
  }

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.RepeatWrapping;
  albedoMap.repeat.set(3, 75);
  albedoMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 75);
  roughnessMap.anisotropy = maxAnisotropy;

  return { albedoMap, roughnessMap };
}

/**
 * Builds the VIP ("The Girl") in a luminous white/ivory trench coat (9-part composite Group).
 */
export function createVipActor(): VipActorRig {
  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  const ivoryCoatMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.38,
    metalness: 0.1,
    emissive: 0x334155,
    emissiveIntensity: 0.32,
  });

  const lapelMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.68,
    metalness: 0.05,
  });

  const darkBootMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.25,
    metalness: 0.35,
  });

  const beltMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.65,
  });

  const buckleMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.2,
    metalness: 0.9,
  });

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.55,
    metalness: 0.05,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x090d16,
    roughness: 0.75,
    metalness: 0.1,
  });

  // 1 & 2. Articulated legs/boots
  const legGeo = new THREE.BoxGeometry(0.15, 0.68, 0.16);
  legGeo.translate(0, -0.34, 0);
  const leftLeg = new THREE.Mesh(legGeo, darkBootMat);
  leftLeg.position.set(-0.12, 0.68, 0);
  bodyPivot.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, darkBootMat);
  rightLeg.position.set(0.12, 0.68, 0);
  bodyPivot.add(rightLeg);

  // 3. Flared Ivory Trench Coat Skirt + Torso
  const coatLowerGeo = new THREE.CylinderGeometry(0.22, 0.34, 0.58, 8);
  const coatLower = new THREE.Mesh(coatLowerGeo, ivoryCoatMat);
  coatLower.position.set(0, 0.74, 0);
  bodyPivot.add(coatLower);

  const coatUpperGeo = new THREE.BoxGeometry(0.44, 0.54, 0.26);
  const coatUpper = new THREE.Mesh(coatUpperGeo, ivoryCoatMat);
  coatUpper.position.set(0, 1.18, 0);
  bodyPivot.add(coatUpper);

  // 4. Coat Collar & Lapels
  const collarGeo = new THREE.BoxGeometry(0.48, 0.16, 0.3);
  const collar = new THREE.Mesh(collarGeo, lapelMat);
  collar.position.set(0, 1.43, 0.01);
  bodyPivot.add(collar);

  // 5. Waist Belt + Gold Buckle Accent
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.28), beltMat);
  belt.position.set(0, 0.96, 0);
  bodyPivot.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.3), buckleMat);
  buckle.position.set(0, 0.96, 0);
  bodyPivot.add(buckle);

  // 6 & 7. Left & Right Ivory Coat Sleeves
  const armGeo = new THREE.BoxGeometry(0.13, 0.54, 0.14);
  armGeo.translate(0, -0.24, 0);
  const leftArm = new THREE.Mesh(armGeo, ivoryCoatMat);
  leftArm.position.set(-0.29, 1.38, 0);
  bodyPivot.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, ivoryCoatMat);
  rightArm.position.set(0.29, 1.38, 0);
  bodyPivot.add(rightArm);

  // 8 & 9. Head & Stylized Noir Bob Hair
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.54, 0);
  bodyPivot.add(headGroup);

  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.24), skinMat);
  headMesh.position.set(0, 0.11, 0);
  headGroup.add(headMesh);

  const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.28), hairMat);
  hairTop.position.set(0, 0.21, -0.01);
  headGroup.add(hairTop);

  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.12), hairMat);
  hairBack.position.set(0, 0.12, 0.09);
  headGroup.add(hairBack);

  // Ground contact shadow + subtle escort perimeter ring
  const shadow = new THREE.Mesh(sharedContactShadowGeo, sharedContactShadowMat);
  shadow.position.y = 0.015;
  group.add(shadow);

  const ringGeo = new THREE.RingGeometry(0.52, 0.62, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x06b6d4,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const escortRing = new THREE.Mesh(ringGeo, ringMat);
  escortRing.position.y = 0.022;
  group.add(escortRing);

  return {
    group,
    bodyPivot,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    headGroup,
    escortRing,
  };
}

/**
 * Builds a stylized dark-coated Threat actor with distinct silhouette by archetype,
 * red laser sight line, and raycast hitbox proxy.
 */
export function createThreatActor(
  id: string,
  archetype: ThreatArchetype,
  label: string,
  spawnPos: THREE.Vector3,
  patrolOffset: THREE.Vector3,
  scene: THREE.Scene
): ThreatActorRig {
  const group = new THREE.Group();
  group.position.copy(spawnPos);

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const coatColor =
    archetype === 'rooftop_sniper'
      ? 0x111827
      : archetype === 'doorway_ambusher'
      ? 0x1e293b
      : 0x18181b;

  const trimColor =
    archetype === 'rooftop_sniper'
      ? 0xef4444
      : archetype === 'doorway_ambusher'
      ? 0xf59e0b
      : 0xec4899;

  const coatMat = new THREE.MeshStandardMaterial({
    color: coatColor,
    roughness: 0.72,
    metalness: 0.15,
  });

  const vestMat = new THREE.MeshStandardMaterial({
    color: 0x090d16,
    roughness: 0.35,
    metalness: 0.55,
  });

  const visorMat = new THREE.MeshStandardMaterial({
    color: trimColor,
    emissive: trimColor,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });

  const gunMat = new THREE.MeshStandardMaterial({
    color: 0x1f2937,
    roughness: 0.25,
    metalness: 0.85,
  });

  // Legs
  const legGeo = new THREE.BoxGeometry(0.18, 0.75, 0.18);
  const leftLeg = new THREE.Mesh(legGeo, vestMat);
  leftLeg.position.set(-0.14, 0.375, 0);
  bodyGroup.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, vestMat);
  rightLeg.position.set(0.14, 0.375, 0);
  bodyGroup.add(rightLeg);

  // Torso & Trench Coat
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.68, 0.32), coatMat);
  torso.position.set(0, 1.08, 0);
  bodyGroup.add(torso);

  const shoulderPad = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.36), vestMat);
  shoulderPad.position.set(0, 1.36, 0);
  bodyGroup.add(shoulderPad);

  // Head & glowing tactical visor so player can spot silhouette in the rain
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.28), coatMat);
  head.position.set(0, 1.58, 0);
  bodyGroup.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.3), visorMat);
  visor.position.set(0, 1.6, 0.02);
  bodyGroup.add(visor);

  // Weapon & Laser Module
  const barrelLen = archetype === 'rooftop_sniper' ? 0.95 : 0.55;
  const weapon = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, barrelLen), gunMat);
  weapon.position.set(0.22, 1.28, barrelLen * 0.45);
  bodyGroup.add(weapon);

  // Contact shadow
  const shadow = new THREE.Mesh(sharedContactShadowGeo, sharedContactShadowMat);
  shadow.position.y = 0.015;
  group.add(shadow);

  // Generous invisible hitbox proxy for responsive raycasting
  const hitboxGeo = new THREE.BoxGeometry(1.15, 2.1, 1.15);
  const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitboxMesh = new THREE.Mesh(hitboxGeo, hitboxMat);
  hitboxMesh.position.set(0, 1.05, 0);
  hitboxMesh.userData.threatId = id;
  group.add(hitboxMesh);

  // Thin Red Laser Sight Line in world space
  const laserPositions = new Float32Array([0, 0, 0, 0, 0, 0]);
  const laserGeo = new THREE.BufferGeometry();
  laserGeo.setAttribute('position', new THREE.BufferAttribute(laserPositions, 3));
  const laserMat = new THREE.LineBasicMaterial({
    color: 0xff1e27,
    transparent: true,
    opacity: 0.9,
  });
  const laserLine = new THREE.Line(laserGeo, laserMat);
  laserLine.frustumCulled = false;
  laserLine.visible = false;
  scene.add(laserLine);

  scene.add(group);

  return {
    id,
    archetype,
    label,
    group,
    bodyGroup,
    hitboxMesh,
    muzzleOffset: new THREE.Vector3(0.22, 1.32, 0.4),
    laserLine,
    laserMat,
    spawnPos: spawnPos.clone(),
    patrolOffset: patrolOffset.clone(),
    active: true,
    koTimer: 0,
    lockTimer: 0,
    cooldownTimer: 0.4,
    patrolPhase: Math.random() * Math.PI * 2,
    hitFlashTimer: 0,
    isBodyBlocked: false,
  };
}

/**
 * Builds a non-hostile Civilian pedestrian in muted colors who raises hands and flees when shots fire.
 */
export function createCivilianActor(
  id: string,
  pos: THREE.Vector3,
  coatHex: number,
  scene: THREE.Scene
): CivilianActorRig {
  const group = new THREE.Group();
  group.position.copy(pos);

  const jacketMat = new THREE.MeshStandardMaterial({
    color: coatHex,
    roughness: 0.85,
    metalness: 0.05,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.75,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.6,
  });

  const legGeo = new THREE.BoxGeometry(0.16, 0.7, 0.16);
  legGeo.translate(0, -0.35, 0);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.12, 0.7, 0);
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.12, 0.7, 0);
  group.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.26), jacketMat);
  torso.position.set(0, 1.01, 0);
  group.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.24), skinMat);
  head.position.set(0, 1.48, 0);
  group.add(head);

  const armGeo = new THREE.BoxGeometry(0.13, 0.54, 0.13);
  armGeo.translate(0, -0.22, 0);
  const leftArm = new THREE.Mesh(armGeo, jacketMat);
  leftArm.position.set(-0.3, 1.26, 0);
  group.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, jacketMat);
  rightArm.position.set(0.3, 1.26, 0);
  group.add(rightArm);

  const hitboxMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 1.8, 0.85),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitboxMesh.position.set(0, 0.9, 0);
  hitboxMesh.userData.civilianId = id;
  group.add(hitboxMesh);

  const shadow = new THREE.Mesh(sharedContactShadowGeo, sharedContactShadowMat);
  shadow.position.y = 0.015;
  group.add(shadow);

  scene.add(group);

  return {
    id,
    group,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    hitboxMesh,
    fleeing: false,
    fleeDirX: pos.x >= 0 ? 1 : -1,
    active: true,
    walkPhase: Math.random() * Math.PI * 2,
  };
}

/**
 * Builds the waiting Black Armored Extraction SUV at z = -261m with headlights on and hinged open rear door.
 */
export function createArmoredExtractionSuv(scene: THREE.Scene): ArmoredSuvRig {
  const group = new THREE.Group();
  group.position.set(0, 0, -262.5);
  group.rotation.y = 0.18; // Angled slightly across the extraction barricade

  const armorBlackMat = new THREE.MeshStandardMaterial({
    color: 0x070a0f,
    roughness: 0.28,
    metalness: 0.78,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.6,
    metalness: 0.4,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.08,
    metalness: 0.92,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfef08a,
    emissiveIntensity: 3.5,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 2.5,
  });

  // 1. Main Armored Lower Body Hull
  const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.05, 5.4), armorBlackMat);
  lowerHull.position.set(0, 0.85, 0);
  group.add(lowerHull);

  // 2. Armored Cabin Upper Greenhouse
  const upperCabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.82, 3.6), armorBlackMat);
  upperCabin.position.set(0, 1.72, -0.35);
  group.add(upperCabin);

  // 3. Ballistic Tinted Windshield & Windows
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.68, 3.66), glassMat);
  windshield.position.set(0, 1.72, -0.35);
  group.add(windshield);

  // 4. Front Heavy Bull-Bar
  const bullBar = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.65, 0.25), trimMat);
  bullBar.position.set(0, 0.72, 2.78);
  group.add(bullBar);

  // 5-8. Four Heavy Armored Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.34, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelPositions = [
    [-1.18, 0.46, 1.7],
    [1.18, 0.46, 1.7],
    [-1.18, 0.46, -1.7],
    [1.18, 0.46, -1.7],
  ];
  wheelPositions.forEach(([wx, wy, wz]) => {
    const wheel = new THREE.Mesh(wheelGeo, trimMat);
    wheel.position.set(wx, wy, wz);
    group.add(wheel);
  });

  // 9. Headlights + Volumetric Beam Cones
  const leftHeadlight = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.1), headlightMat);
  leftHeadlight.position.set(-0.82, 0.98, 2.71);
  group.add(leftHeadlight);

  const rightHeadlight = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.1), headlightMat);
  rightHeadlight.position.set(0.82, 0.98, 2.71);
  group.add(rightHeadlight);

  const beamGeo = new THREE.ConeGeometry(1.8, 9.5, 16, 1, true);
  beamGeo.rotateX(-Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.position.set(0, 0.75, 7.4);
  group.add(beamMesh);

  // 10. Taillights & Extraction Beacon
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.1), taillightMat);
  tailBar.position.set(0, 1.05, -2.71);
  group.add(tailBar);

  // 11. Hinged Open Rear Passenger Door (VIP Boarding Side)
  const rearDoorPivot = new THREE.Group();
  rearDoorPivot.position.set(1.18, 1.15, 0.45);
  rearDoorPivot.rotation.y = 1.18; // Open invitingly toward the approaching VIP!
  group.add(rearDoorPivot);

  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.38, 1.15), armorBlackMat);
  doorPanel.position.set(0, 0, -0.57);
  rearDoorPivot.add(doorPanel);

  const doorWindow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 0.95), glassMat);
  doorWindow.position.set(0, 0.34, -0.57);
  rearDoorPivot.add(doorWindow);

  // Interior warm cabin glow visible through open door
  const interiorGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 1.1, 1.1),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.32 })
  );
  interiorGlow.position.set(0.95, 1.18, -0.1);
  group.add(interiorGlow);

  scene.add(group);
  return { group, rearDoorPivot };
}

/**
 * Builds the first-person laser-sighted tactical pistol attached to the player's camera.
 */
export function createFirstPersonPistol(): FirstPersonPistolRig {
  const group = new THREE.Group();
  group.position.set(0.24, -0.22, -0.44);

  const receiverMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.35,
    metalness: 0.75,
  });
  const slideMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.22,
    metalness: 0.88,
  });
  const tritiumMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });

  // Grip & Lower Frame
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.13, 0.065), receiverMat);
  grip.position.set(0, -0.06, 0.06);
  grip.rotation.x = 0.24;
  group.add(grip);

  const magMesh = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.12, 0.052), slideMat);
  magMesh.position.set(0, -0.07, 0.065);
  magMesh.rotation.x = 0.24;
  group.add(magMesh);

  const lowerFrame = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, 0.24), receiverMat);
  lowerFrame.position.set(0, 0.0, -0.02);
  group.add(lowerFrame);

  // Slide
  const slideMesh = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.044, 0.25), slideMat);
  slideMesh.position.set(0, 0.036, -0.02);
  group.add(slideMesh);

  // Tritium Front & Rear Sights
  const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.012), tritiumMat);
  rearSight.position.set(0, 0.028, 0.09);
  slideMesh.add(rearSight);

  const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.014), tritiumMat);
  frontSight.position.set(0, 0.028, -0.11);
  slideMesh.add(frontSight);

  // Under-barrel tactical laser sight module + cyan/red laser pointer beam
  const laserModule = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.028, 0.08), slideMat);
  laserModule.position.set(0, -0.028, -0.09);
  group.add(laserModule);

  const laserBeamGeo = new THREE.CylinderGeometry(0.0025, 0.0025, 32, 6);
  laserBeamGeo.rotateX(Math.PI / 2);
  laserBeamGeo.translate(0, 0, -16);
  const laserBeamMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const laserBeam = new THREE.Mesh(laserBeamGeo, laserBeamMat);
  laserBeam.position.set(0, -0.028, -0.13);
  group.add(laserBeam);

  // Dynamic Muzzle Flash Mesh
  const flashGeo = new THREE.DodecahedronGeometry(0.075, 0);
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.95,
  });
  const muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
  muzzleFlash.position.set(0, 0.036, -0.19);
  muzzleFlash.visible = false;
  group.add(muzzleFlash);

  return {
    group,
    slideMesh,
    magMesh,
    muzzleFlash,
    laserBeam,
  };
}
