import * as THREE from 'three';
import { ALLEY_COVER_NODES, TOTAL_ALLEY_LENGTH_M, VIP_EXTRACTION_DOOR_POS } from './rules';
import { createWetAsphaltTextures } from './models';

export interface AlleyEnvironmentRig {
  rainSegments: THREE.LineSegments;
  rainPositions: Float32Array;
  steamMesh: THREE.InstancedMesh;
  steamData: Array<{ x: number; y: number; z: number; baseY: number; speed: number; scale: number }>;
  flickerLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }>;
}

/**
 * Generates procedural glowing neon sign textures with crisp typography.
 */
function createNeonSignTexture(
  text: string,
  subtext: string,
  strokeColor: string,
  bgColor: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  ctx.fillStyle = strokeColor;
  ctx.font = 'bold 62px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, 76);

  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.fillText(subtext, canvas.width / 2, 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function buildRainyNeonAlley(
  scene: THREE.Scene,
  maxAnisotropy: number
): AlleyEnvironmentRig {
  const { albedoMap, roughnessMap } = createWetAsphaltTextures(maxAnisotropy);

  // 1. Wet Asphalt Ground Plane (extends from z = +18 to z = -290, width 11.5m + sidewalks)
  const roadGeo = new THREE.PlaneGeometry(11.6, 310);
  roadGeo.rotateX(-Math.PI / 2);
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: albedoMap,
    roughnessMap,
    roughness: 0.62,
    metalness: 0.22,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.position.set(0, 0, -135);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // Raised Wet Curbs / Sidewalks on both sides (offset Y >= 0.02 to prevent coplanar Z-fighting)
  const curbGeo = new THREE.BoxGeometry(1.6, 0.18, 300);
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x161d2a,
    roughness: 0.55,
    metalness: 0.2,
  });
  const leftCurb = new THREE.Mesh(curbGeo, curbMat);
  leftCurb.position.set(-5.0, 0.09, -135);
  scene.add(leftCurb);

  const rightCurb = new THREE.Mesh(curbGeo, curbMat);
  rightCurb.position.set(5.0, 0.09, -135);
  scene.add(rightCurb);

  // 2. Reflective Puddle Strips along the alley center (polygonOffset to prevent Z-fighting)
  const puddleGeo = new THREE.CircleGeometry(1.6, 20);
  puddleGeo.rotateX(-Math.PI / 2);
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x070c16,
    roughness: 0.28,
    metalness: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  for (let z = -10; z >= -255; z -= 14) {
    const puddle = new THREE.Mesh(puddleGeo, puddleMat);
    const offsetX = Math.sin(z * 0.37) * 1.4;
    puddle.position.set(offsetX, 0.02, z);
    puddle.scale.set(1 + Math.cos(z) * 0.3, 1, 1.8);
    scene.add(puddle);
  }

  // 3. Alley Architecture: Modular Building Blocks, Recessed Doorways with Wall Jambs, Balconies
  const wallDarkMat = new THREE.MeshStandardMaterial({
    color: 0x111722,
    roughness: 0.78,
    metalness: 0.15,
  });
  const wallMidMat = new THREE.MeshStandardMaterial({
    color: 0x1a2232,
    roughness: 0.65,
    metalness: 0.25,
  });
  const trimSteelMat = new THREE.MeshStandardMaterial({
    color: 0x283548,
    roughness: 0.35,
    metalness: 0.75,
  });

  // Backstage Exit Facade behind spawn (z = +6)
  const backstageWall = new THREE.Mesh(new THREE.BoxGeometry(13, 14, 2), wallDarkMat);
  backstageWall.position.set(0, 7, 7);
  scene.add(backstageWall);

  // Construct Left & Right Alley Building Walls in 16m architectural bays with recessed doorways & balconies
  for (let z = 0; z >= -268; z -= 16) {
    const isZone2 = z <= -80 && z > -180;
    const isZone3 = z <= -180;

    [-1, 1].forEach((side) => {
      const wallX = side * 6.2;

      // Lower wall bay with recessed doorway jambs
      const jambFront = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4.2, 5.8), wallMidMat);
      jambFront.position.set(wallX, 2.1, z - 2.9);
      scene.add(jambFront);

      const jambBack = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4.2, 5.8), wallMidMat);
      jambBack.position.set(wallX, 2.1, z - 13.1);
      scene.add(jambBack);

      // Doorway lintel & recessed alcove back wall
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 4.4), trimSteelMat);
      lintel.position.set(wallX, 3.6, z - 8.0);
      scene.add(lintel);

      const alcoveWall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.2, 4.4), wallDarkMat);
      alcoveWall.position.set(wallX + side * 0.7, 1.6, z - 8.0);
      scene.add(alcoveWall);

      // Upper story building mass (y = 4.2m to 16m)
      const upperHeight = isZone3 ? 13 : 11;
      const upperWall = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, upperHeight, 15.8),
        wallDarkMat
      );
      upperWall.position.set(wallX + side * 0.15, 4.2 + upperHeight / 2, z - 8);
      scene.add(upperWall);

      // Rooftop sniper balcony / fire escape ledge at y = 4.6m - 6.2m
      const ledge = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.24, 6.5), trimSteelMat);
      ledge.position.set(side * 4.5, 4.6 + ((Math.abs(z) % 32) === 0 ? 0.8 : 0), z - 8);
      scene.add(ledge);

      const railing = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 6.5), trimSteelMat);
      railing.position.set(side * 3.7, 5.15 + ((Math.abs(z) % 32) === 0 ? 0.8 : 0), z - 8);
      scene.add(railing);
    });

    // Zone 2 & Zone 3 Overhead Walkways spanning the alley
    if ((isZone2 && Math.abs(z) % 32 === 16) || (isZone3 && z === -240)) {
      const bridgeGroup = new THREE.Group();
      bridgeGroup.position.set(0, 5.2, z - 8);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.35, 3.2), trimSteelMat);
      bridgeGroup.add(deck);

      const railFront = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.05, 0.14), wallMidMat);
      railFront.position.set(0, 0.6, 1.5);
      bridgeGroup.add(railFront);

      const railBack = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.05, 0.14), wallMidMat);
      railBack.position.set(0, 0.6, -1.5);
      bridgeGroup.add(railBack);

      scene.add(bridgeGroup);
    }
  }

  // 4. Neon Signs & Zone Markers along the 260m Alley
  const neonSpecs = [
    { z: -4, x: -4.9, y: 4.2, text: 'CLUB VELVET', sub: 'STAGE EXIT · 260M', color: '#f59e0b', hex: 0xf59e0b },
    { z: -38, x: 4.9, y: 5.5, text: 'SERVICE LANE', sub: 'ZONE 1 · 220M', color: '#f59e0b', hex: 0xf59e0b },
    { z: -80, x: -4.8, y: 6.2, text: 'CYBER ARCADE', sub: 'ZONE 2 · 180M', color: '#06b6d4', hex: 0x06b6d4 },
    { z: -115, x: 4.8, y: 5.8, text: 'KOWLOON NOIR', sub: 'MID-ALLEY · 145M', color: '#ec4899', hex: 0xec4899 },
    { z: -148, x: -4.8, y: 6.0, text: 'MIDNIGHT BAR', sub: 'WATCH FIRE · 112M', color: '#06b6d4', hex: 0x06b6d4 },
    { z: -180, x: 4.8, y: 6.2, text: 'CHOKE POINT', sub: 'ZONE 3 · 80M', color: '#ef4444', hex: 0xef4444 },
    { z: -222, x: -4.8, y: 5.6, text: 'BARRICADE AHEAD', sub: 'EXTRACTION · 38M', color: '#f59e0b', hex: 0xf59e0b },
    { z: -256, x: 0.0, y: 6.9, text: 'EXTRACTION ZONE', sub: 'ARMORED SUV · 0M', color: '#22d3ee', hex: 0x22d3ee },
  ];

  neonSpecs.forEach((spec) => {
    const tex = createNeonSignTexture(spec.text, spec.sub, spec.color, '#070b14', maxAnisotropy);
    const signMat = new THREE.MeshBasicMaterial({ map: tex });
    const signGeo = new THREE.BoxGeometry(spec.x === 0 ? 4.8 : 0.18, 1.35, spec.x === 0 ? 0.22 : 3.6);
    const signMesh = new THREE.Mesh(signGeo, signMat);
    signMesh.position.set(spec.x, spec.y, spec.z);
    scene.add(signMesh);

    // Subtle emissive neon trim bar underneath
    const glowBar = new THREE.Mesh(
      new THREE.BoxGeometry(spec.x === 0 ? 4.9 : 0.24, 0.1, spec.x === 0 ? 0.3 : 3.7),
      new THREE.MeshBasicMaterial({ color: spec.hex })
    );
    glowBar.position.set(spec.x, spec.y - 0.74, spec.z);
    scene.add(glowBar);
  });

  // 5. Cover Props at ALLEY_COVER_NODES (Composite 3-6 part props: dumpsters, parked cars, jersey barriers)
  const dumpsterMat = new THREE.MeshStandardMaterial({
    color: 0x14532d,
    roughness: 0.65,
    metalness: 0.35,
  });
  const lidMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.85,
    metalness: 0.15,
  });
  const carBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.25,
    metalness: 0.8,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.9,
    metalness: 0.05,
  });
  const amberBeaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  ALLEY_COVER_NODES.forEach((node, idx) => {
    const propGroup = new THREE.Group();
    propGroup.position.set(node.x, 0, node.z);

    if (node.zProgress < 80) {
      // Zone 1: Heavy Steel Dumpster / Transformer with lid, ribs & wheels
      const bin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.25, 2.3), dumpsterMat);
      bin.position.set(0, 0.65, 0);
      propGroup.add(bin);

      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.16, 2.38), lidMat);
      lid.position.set(0, 1.32, 0);
      propGroup.add(lid);

      const rib = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.9, 0.15), trimSteelMat);
      rib.position.set(0, 0.65, 0);
      propGroup.add(rib);
    } else if (node.zProgress < 180) {
      // Zone 2: Parked Sedan / Courier Van with cabin, wheels, and hazard lights
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.78, 4.1), carBodyMat);
      chassis.position.set(0, 0.58, 0);
      propGroup.add(chassis);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 2.2), lidMat);
      cabin.position.set(0, 1.22, -0.2);
      propGroup.add(cabin);

      const hazardLight = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 4.16), amberBeaconMat);
      hazardLight.position.set(0, 0.64, 0);
      propGroup.add(hazardLight);
    } else {
      // Zone 3: Reinforced Concrete Jersey Barrier + Steel Chevrons + Warning Beacon
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.15, 2.4), concreteMat);
      base.position.set(0, 0.575, 0);
      propGroup.add(base);

      const topBlock = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.45, 2.2), trimSteelMat);
      topBlock.position.set(0, 1.28, 0);
      propGroup.add(topBlock);

      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.24, 8), amberBeaconMat);
      beacon.position.set(0, 1.58, 0);
      propGroup.add(beacon);
    }

    // Subtle tactical cover marker on the ground 1.2m behind the cover box's back edge
    const halfZ = node.zProgress < 80 ? 1.19 : node.zProgress < 180 ? 2.08 : 1.2;
    const coverPad = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({
        color: idx % 2 === 0 ? 0xf59e0b : 0x06b6d4,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      })
    );
    coverPad.rotateX(-Math.PI / 2);
    coverPad.position.set(0, 0.025, halfZ + 1.2);
    propGroup.add(coverPad);

    scene.add(propGroup);
  });

  // 6. Flickering Streetlights (capped at 5 active unshadowed PointLights for lossless performance)
  const flickerLights: Array<{ light: THREE.PointLight; baseIntensity: number; phase: number }> = [];
  const lightPositions = [
    { x: -3.8, y: 4.5, z: -18, color: 0xf59e0b, intensity: 4.5 },
    { x: 3.8, y: 4.8, z: -68, color: 0xf59e0b, intensity: 4.2 },
    { x: -3.8, y: 5.2, z: -125, color: 0x06b6d4, intensity: 5.0 },
    { x: 3.8, y: 5.2, z: -185, color: 0xec4899, intensity: 4.8 },
    { x: 0.0, y: 4.5, z: -256, color: 0xfef08a, intensity: 6.0 },
  ];

  lightPositions.forEach((lp, i) => {
    const pLight = new THREE.PointLight(lp.color, lp.intensity, 36, 1.6);
    pLight.position.set(lp.x, lp.y, lp.z);
    scene.add(pLight);
    flickerLights.push({
      light: pLight,
      baseIntensity: lp.intensity,
      phase: i * 1.7,
    });
  });

  // 7. Falling Rain Particle Streaks (Zero-GC pooled LineSegments following camera Z, capped for mobile FPS)
  const rainCount = 150;
  const rainPositions = new Float32Array(rainCount * 6);
  for (let i = 0; i < rainCount; i++) {
    const rx = (Math.random() - 0.5) * 12;
    const ry = Math.random() * 10;
    const rz = (Math.random() - 0.5) * 38;
    const idx = i * 6;
    rainPositions[idx] = rx;
    rainPositions[idx + 1] = ry;
    rainPositions[idx + 2] = rz;
    rainPositions[idx + 3] = rx - 0.04;
    rainPositions[idx + 4] = ry - 0.65;
    rainPositions[idx + 5] = rz;
  }

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0x94a3b8,
    transparent: true,
    opacity: 0.38,
  });
  const rainSegments = new THREE.LineSegments(rainGeo, rainMat);
  rainSegments.frustumCulled = false;
  scene.add(rainSegments);

  // 8. Zone 1 & 2 Steam Vents (Zero-GC InstancedMesh puffs)
  const steamCount = 24;
  const steamGeo = new THREE.DodecahedronGeometry(0.45, 0);
  const steamMat = new THREE.MeshBasicMaterial({
    color: 0xcbd5e1,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, steamCount);
  steamMesh.frustumCulled = false;

  const steamData: Array<{ x: number; y: number; z: number; baseY: number; speed: number; scale: number }> = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < steamCount; i++) {
    const ventIdx = i % 6;
    const ventZ = -12 - ventIdx * 28;
    const ventX = ventIdx % 2 === 0 ? -4.1 : 4.1;
    const item = {
      x: ventX + (Math.random() - 0.5) * 0.5,
      y: Math.random() * 2.8,
      z: ventZ + (Math.random() - 0.5) * 0.5,
      baseY: 0.2,
      speed: 0.7 + Math.random() * 0.6,
      scale: 0.5 + Math.random() * 0.9,
    };
    steamData.push(item);
    dummy.position.set(item.x, item.y, item.z);
    dummy.scale.setScalar(item.scale);
    dummy.updateMatrix();
    steamMesh.setMatrixAt(i, dummy.matrix);
  }
  steamMesh.instanceMatrix.needsUpdate = true;
  scene.add(steamMesh);

  // Street End Barricade behind the armored SUV at z = -268m
  const endBarricade = new THREE.Mesh(
    new THREE.BoxGeometry(12, 3.2, 1.5),
    concreteMat
  );
  endBarricade.position.set(0, 1.6, -TOTAL_ALLEY_LENGTH_M - 8);
  scene.add(endBarricade);

  // Subtle cyan tactical extraction boarding pad beside the SUV's open passenger door
  const extractionPad = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.62, 24),
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  extractionPad.rotateX(-Math.PI / 2);
  extractionPad.position.set(VIP_EXTRACTION_DOOR_POS.x, 0.025, VIP_EXTRACTION_DOOR_POS.z);
  scene.add(extractionPad);

  return {
    rainSegments,
    rainPositions,
    steamMesh,
    steamData,
    flickerLights,
  };
}
