import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { ThreatArchetype } from './rules';

export type VipAnimState = 'walk' | 'run_to_cover' | 'crouch_hold' | 'idle';
export type ThreatAnimState = 'aim' | 'shoot' | 'death';

export interface VipActorRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  fallbackGroup: THREE.Group;
  gltfRoot: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<VipAnimState, THREE.AnimationAction>>;
  activeState: VipAnimState;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  headGroup: THREE.Group;
  escortRing: THREE.Mesh;
  usingGltf: boolean;
  updateAnimation: (dt: number, targetState: VipAnimState, walkDistance: number, crouchAmount: number) => void;
}

export interface ThreatActorRig {
  id: string;
  archetype: ThreatArchetype;
  label: string;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  fallbackGroup: THREE.Group;
  gltfRoot: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<ThreatAnimState, THREE.AnimationAction>>;
  activeAnimState: ThreatAnimState;
  usingGltf: boolean;
  hitboxMesh: THREE.Mesh;
  muzzleOffset: THREE.Vector3;
  laserLine: THREE.Line;
  laserMat: THREE.LineBasicMaterial;
  spawnPos: THREE.Vector3;
  patrolOffset: THREE.Vector3;
  active: boolean;
  koTimer: number; // > 0 when defeated
  lockTimer: number; // counts 0 -> 1.6s
  cooldownTimer: number;
  patrolPhase: number;
  hitFlashTimer: number;
  isBodyBlocked: boolean;
  setAnimState: (nextState: ThreatAnimState) => void;
  updateAnimation: (dt: number) => void;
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
  fallbackGroup: THREE.Group;
  gltfGroup: THREE.Group;
  slideMesh: THREE.Mesh;
  magMesh: THREE.Mesh;
  muzzleFlash: THREE.Mesh;
  laserBeam: THREE.Mesh;
  usingGltf: boolean;
}

const sharedContactShadowGeo = new THREE.CircleGeometry(0.55, 16);
sharedContactShadowGeo.rotateX(-Math.PI / 2);
const sharedContactShadowMat = new THREE.MeshBasicMaterial({
  color: 0x000000,
  transparent: true,
  opacity: 0.45,
  depthWrite: false,
});

// ============================================================================
// GLTF / GLB Asset Cache & Zero-404 Procedural Texture Interceptor
// ============================================================================

interface LoadedModelCache {
  femaleScene: THREE.Group | null;
  femaleHairScene: THREE.Group | null;
  maleScene: THREE.Group | null;
  maleHairScene: THREE.Group | null;
  animationClips: THREE.AnimationClip[];
  pistolScene: THREE.Group | null;
  loaded: boolean;
}

const modelCache: LoadedModelCache = {
  femaleScene: null,
  femaleHairScene: null,
  maleScene: null,
  maleHairScene: null,
  animationClips: [],
  pistolScene: null,
  loaded: false,
};

let assetLoadPromise: Promise<LoadedModelCache> | null = null;
const pendingVipRigs = new Set<VipActorRig>();
const pendingThreatRigs = new Set<ThreatActorRig>();
const pendingPistolRigs = new Set<FirstPersonPistolRig>();

function createZero404GltfLoader(): GLTFLoader {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    // Use T_Superhero_Female_Light_BaseColor.png for the VIP so her face and eyes look crisp and warm
    if (url.endsWith('T_Superhero_Female_Dark_BaseColor.png')) {
      return url.replace(
        'T_Superhero_Female_Dark_BaseColor.png',
        'T_Superhero_Female_Light_BaseColor.png'
      );
    }
    // Fix the two filename mismatches in the GLTF JSONs so the real PNG textures in /models/ load directly
    if (url.endsWith('T_Eye_Normal_png.png')) {
      return url.replace('T_Eye_Normal_png.png', 'T_Eye_Normal.png');
    }
    if (url.endsWith('T_Hair_1_Normal_png.png')) {
      return url.replace('T_Hair_1_Normal_png.png', 'T_Hair_1_Normal.png');
    }
    return url;
  });
  return new GLTFLoader(manager);
}

function configureGltfTexture(
  tex: THREE.Texture | null | undefined,
  isColorMap: boolean
): THREE.Texture | null {
  if (!tex) return null;
  tex.flipY = false;
  tex.colorSpace = isColorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function loadGltfPromise(loader: GLTFLoader, url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

/**
 * Loads all character, hair, animation, and weapon GLTF/GLB assets from /models/ once and upgrades any active rigs.
 */
export function preloadGameModels(): Promise<LoadedModelCache> {
  if (assetLoadPromise) return assetLoadPromise;

  const loader = createZero404GltfLoader();
  const baseUrl = import.meta.env.BASE_URL || './';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

  assetLoadPromise = (async () => {
    const [femaleRes, femaleHairRes, maleRes, maleHairRes, ualRes, pistolRes] =
      await Promise.allSettled([
        loadGltfPromise(loader, `${normalizedBase}models/Superhero_Female_FullBody.gltf`),
        loadGltfPromise(loader, `${normalizedBase}models/Hair_Long.gltf`),
        loadGltfPromise(loader, `${normalizedBase}models/Superhero_Male_FullBody.gltf`),
        loadGltfPromise(loader, `${normalizedBase}models/Hair_SimpleParted.gltf`),
        loadGltfPromise(loader, `${normalizedBase}models/UAL1_Standard.glb`),
        loadGltfPromise(
          loader,
          `${normalizedBase}models/Pistol%20by%20Quaternius%20-%20J3i9KDQ3kt.glb`
        ),
      ]);

    if (femaleRes.status === 'fulfilled' && femaleRes.value?.scene) {
      modelCache.femaleScene = femaleRes.value.scene;
    }
    if (femaleHairRes.status === 'fulfilled' && femaleHairRes.value?.scene) {
      modelCache.femaleHairScene = femaleHairRes.value.scene;
    }
    if (maleRes.status === 'fulfilled' && maleRes.value?.scene) {
      modelCache.maleScene = maleRes.value.scene;
    }
    if (maleHairRes.status === 'fulfilled' && maleHairRes.value?.scene) {
      modelCache.maleHairScene = maleHairRes.value.scene;
    }
    if (ualRes.status === 'fulfilled' && Array.isArray(ualRes.value?.animations)) {
      modelCache.animationClips = ualRes.value.animations;
    }
    if (pistolRes.status === 'fulfilled' && pistolRes.value?.scene) {
      modelCache.pistolScene = pistolRes.value.scene;
    }

    modelCache.loaded = true;

    // Upgrade any already-mounted rigs in place
    pendingVipRigs.forEach((rig) => attachGltfToVipRig(rig));
    pendingThreatRigs.forEach((rig) => attachGltfToThreatRig(rig));
    pendingPistolRigs.forEach((rig) => attachGltfToPistolRig(rig));
    pendingVipRigs.clear();
    pendingThreatRigs.clear();
    pendingPistolRigs.clear();

    return modelCache;
  })();

  return assetLoadPromise;
}

function findClip(
  clips: THREE.AnimationClip[],
  preferredNames: string[]
): THREE.AnimationClip | null {
  for (const name of preferredNames) {
    const found = THREE.AnimationClip.findByName(clips, name);
    if (found) return found;
  }
  return clips[0] || null;
}

function attachGltfToVipRig(rig: VipActorRig): void {
  if (rig.usingGltf || !modelCache.femaleScene) return;

  try {
    const clonedFemale = SkeletonUtils.clone(modelCache.femaleScene);

    // 1. Apply T_Superhero_Female_Light_BaseColor.png (with SRGBColorSpace and flipY = false) and warm ivory/cream coat styling to base character meshes FIRST
    clonedFemale.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;

        const oldMat = (
          Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
        ) as THREE.MeshStandardMaterial;
        const matName = oldMat?.name || '';
        const baseMap = configureGltfTexture(oldMat?.map, true);
        const normMap = configureGltfTexture(oldMat?.normalMap, false);
        const roughMap = configureGltfTexture(oldMat?.roughnessMap, false);

        if (matName.includes('Hair') || mesh.name.includes('Eyebrow')) {
          // Tint eyebrows in rich dark brown/black to match her 3D Hair_Long mesh
          mesh.material = new THREE.MeshStandardMaterial({
            color: 0x24150e,
            map: baseMap,
            normalMap: normMap,
            roughness: 0.65,
            metalness: 0.08,
            vertexColors: false,
          });
        } else if (matName.includes('Eye') || mesh.name.includes('Eye')) {
          mesh.material = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: baseMap,
            normalMap: normMap,
            roughness: 0.18,
            metalness: 0.04,
            vertexColors: false,
          });
        } else {
          // Preserve T_Superhero_Female_Light_BaseColor.png for her face, lips, neck, and hands
          // without washing out detail, while styling her outfit into a warm ivory/cream coat
          const vipMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: baseMap,
            normalMap: normMap,
            roughnessMap: roughMap,
            roughness: 0.42,
            metalness: 0.06,
            emissive: 0x1a150e,
            emissiveIntensity: 0.14,
            vertexColors: false,
          });

          vipMat.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader
              .replace('#include <common>', `#include <common>\nvarying vec3 vBindPos;`)
              .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBindPos = position;`);

            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', `#include <common>\nvarying vec3 vBindPos;`)
              .replace(
                '#include <map_fragment>',
                `#include <map_fragment>
                float armSpan = abs(vBindPos.x);
                // Keep head/face/neck (y > 1.41), front V-neck collar opening, and hands past the wrist (armSpan > 0.72) in crisp natural skin texture
                bool isFaceOrNeck = (vBindPos.y > 1.41) || (vBindPos.y > 1.29 && armSpan < 0.07 && vBindPos.z > 0.025);
                bool isHands = armSpan > 0.72;
                bool isCoat = !isFaceOrNeck && !isHands && (vBindPos.y >= 0.50 && vBindPos.y <= 1.41);
                bool isBoots = !isHands && (vBindPos.y < 0.50);

                if (isFaceOrNeck || isHands) {
                  // Crisp, unwashed T_Superhero_Female_Light_BaseColor.png facial & skin detail
                  diffuseColor.rgb = clamp(diffuseColor.rgb * 1.02, 0.0, 1.0);
                } else if (isCoat) {
                  // Clean, uninterrupted warm ivory/cream coat from collar to knees with tailored vertical seam shading
                  vec3 ivoryCream = vec3(0.95, 0.90, 0.79);
                  float pleatShade = 0.93 + 0.07 * cos(vBindPos.x * 26.0);
                  float centerSeam = smoothstep(0.007, 0.022, abs(vBindPos.x));
                  float lapelLine = smoothstep(0.006, 0.018, abs(abs(vBindPos.x) - 0.085));
                  diffuseColor.rgb = ivoryCream * pleatShade * mix(0.82, 1.0, centerSeam) * mix(0.88, 1.0, lapelLine);
                } else if (isBoots) {
                  // Dark tailored espresso/charcoal boots below coat hem
                  float bootShade = 0.88 + 0.12 * cos(vBindPos.x * 20.0);
                  diffuseColor.rgb = vec3(0.11, 0.13, 0.18) * bootShade;
                }`
              )
              .replace(
                '#include <dithering_fragment>',
                `// Subtle warm rim lighting so VIP coat & face stay readable in the rain
                vec3 viewDir = normalize(vViewPosition);
                float rim = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 2.8);
                gl_FragColor.rgb += rim * vec3(0.24, 0.21, 0.16);
                #include <dithering_fragment>`
              );
          };
          vipMat.customProgramCacheKey = () => 'vip-light-skin-ivory-coat-v6';
          mesh.material = vipMat;
        }
      }
    });

    // 2. Attach 3D Hair (Hair_Long.gltf) directly to the Head bone while clonedFemale is still in rest pose
    // Because Hair_Long.gltf vertices are authored in character rest-pose root space (y = 1.50m..1.78m),
    // attaching via headBone.attach() in rest pose locks the hair naturally onto her scalp and forehead!
    const headBone = clonedFemale.getObjectByName('Head') || clonedFemale.getObjectByName('head');
    if (headBone && modelCache.femaleHairScene) {
      const hairClone = modelCache.femaleHairScene.clone(true);
      hairClone.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;

          const oldMat = (
            Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
          ) as THREE.MeshStandardMaterial;
          const baseMap = configureGltfTexture(oldMat?.map, true);
          const normMap = configureGltfTexture(oldMat?.normalMap, false);

          // Tint T_Hair_2_BaseColor.png in a rich dark espresso brown/black tone
          mesh.material = new THREE.MeshStandardMaterial({
            color: 0x24150e,
            map: baseMap,
            normalMap: normMap,
            roughness: 0.64,
            metalness: 0.08,
            side: THREE.DoubleSide,
            vertexColors: false,
          });
        }
      });

      clonedFemale.add(hairClone);
      clonedFemale.updateMatrixWorld(true);
      headBone.attach(hairClone);
    }

    // 3. Attach tailored 3D warm ivory/cream coat collar, lapels, & flared lower coat skirt to her skeleton bones
    const coatAccessoryMat = new THREE.MeshStandardMaterial({
      color: 0xf4ecdc,
      roughness: 0.42,
      metalness: 0.06,
      emissive: 0x1a150e,
      emissiveIntensity: 0.14,
      side: THREE.DoubleSide,
    });

    const upperSpineBone =
      clonedFemale.getObjectByName('spine_03') || clonedFemale.getObjectByName('spine_02');
    if (upperSpineBone) {
      const collarGroup = new THREE.Group();
      const backCollar = new THREE.Mesh(
        new THREE.CylinderGeometry(
          0.115,
          0.135,
          0.085,
          14,
          1,
          true,
          Math.PI * 0.22,
          Math.PI * 1.56
        ),
        coatAccessoryMat
      );
      backCollar.position.set(0, 0.135, -0.01);
      collarGroup.add(backCollar);

      const lapelGeo = new THREE.BoxGeometry(0.065, 0.22, 0.025);
      const leftLapel = new THREE.Mesh(lapelGeo, coatAccessoryMat);
      leftLapel.position.set(0.068, 0.03, 0.105);
      leftLapel.rotation.set(-0.12, 0.25, -0.18);
      collarGroup.add(leftLapel);

      const rightLapel = new THREE.Mesh(lapelGeo, coatAccessoryMat);
      rightLapel.position.set(-0.068, 0.03, 0.105);
      rightLapel.rotation.set(-0.12, -0.25, 0.18);
      collarGroup.add(rightLapel);

      upperSpineBone.add(collarGroup);
    }

    // Attach a tailored 3D open trench-coat skirt flare & espresso waist belt to spine_01 in rest pose
    const lowerSpineBone =
      clonedFemale.getObjectByName('spine_01') || clonedFemale.getObjectByName('pelvis');
    if (lowerSpineBone) {
      const coatSkirtGroup = new THREE.Group();
      // Open-front flared trench-coat tail from waist (y = 0.98m) down to knees (y = 0.52m) in rest-pose world space
      const skirtMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(
          0.172,
          0.242,
          0.46,
          18,
          1,
          true,
          Math.PI * 0.14,
          Math.PI * 1.72
        ),
        coatAccessoryMat
      );
      skirtMesh.position.set(0, 0.76, -0.015);
      coatSkirtGroup.add(skirtMesh);

      const beltMat = new THREE.MeshStandardMaterial({
        color: 0x24160e,
        roughness: 0.45,
        metalness: 0.25,
      });
      const beltRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.176, 0.18, 0.048, 18),
        beltMat
      );
      beltRing.position.set(0, 0.98, -0.015);
      coatSkirtGroup.add(beltRing);

      clonedFemale.add(coatSkirtGroup);
      clonedFemale.updateMatrixWorld(true);
      lowerSpineBone.attach(coatSkirtGroup);
    }

    // 4. Measure bounding box to ground cleanly on the alley floor (y = 0) and scale to ~1.74m
    const box = new THREE.Box3().setFromObject(clonedFemale);
    const size = box.getSize(new THREE.Vector3());
    const targetHeight = 1.74;
    const scale = size.y > 0.01 ? targetHeight / size.y : 1.0;
    clonedFemale.scale.setScalar(scale);

    const scaledBox = new THREE.Box3().setFromObject(clonedFemale);
    clonedFemale.position.y = -scaledBox.min.y;
    // Rotate 180 deg around Y so she faces -Z down the alley toward the extraction SUV
    clonedFemale.rotation.y = Math.PI;

    rig.bodyPivot.add(clonedFemale);
    rig.fallbackGroup.visible = false;
    rig.gltfRoot = clonedFemale;
    rig.usingGltf = true;

    // Bind animations from UAL1_Standard.glb via THREE.AnimationMixer with snappy timeScale
    if (modelCache.animationClips.length > 0) {
      const mixer = new THREE.AnimationMixer(clonedFemale);
      mixer.timeScale = 1.42;
      rig.mixer = mixer;

      const walkClip = findClip(modelCache.animationClips, ['Walk_Loop', 'Walk_Formal_Loop']);
      const runClip = findClip(modelCache.animationClips, ['Jog_Fwd_Loop', 'Sprint_Loop']);
      const crouchClip = findClip(modelCache.animationClips, [
        'Crouch_Idle_Loop',
        'Crouch_Fwd_Loop',
      ]);
      const idleClip = findClip(modelCache.animationClips, ['Idle_Loop', 'Idle_Talking_Loop']);

      if (walkClip) rig.actions.walk = mixer.clipAction(walkClip);
      if (runClip) rig.actions.run_to_cover = mixer.clipAction(runClip);
      if (crouchClip) rig.actions.crouch_hold = mixer.clipAction(crouchClip);
      if (idleClip) rig.actions.idle = mixer.clipAction(idleClip);

      const initialAction = rig.actions[rig.activeState] || rig.actions.walk || rig.actions.idle;
      if (initialAction) {
        initialAction.reset().play();
      }
    }
  } catch {
    // Keep fallback box geometry if cloning or setup fails
  }
}

function attachGltfToThreatRig(rig: ThreatActorRig): void {
  if (rig.usingGltf || !modelCache.maleScene) return;

  try {
    const clonedMale = SkeletonUtils.clone(modelCache.maleScene);

    // Attach 3D Hair (Hair_SimpleParted.gltf) to the enemy Head bone in rest pose
    const headBone = clonedMale.getObjectByName('Head') || clonedMale.getObjectByName('head');
    if (headBone && modelCache.maleHairScene) {
      const hairClone = modelCache.maleHairScene.clone(true);
      hairClone.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;

          const oldMat = (
            Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
          ) as THREE.MeshStandardMaterial;
          const baseMap = configureGltfTexture(oldMat?.map, true);
          const normMap = configureGltfTexture(oldMat?.normalMap, false);

          mesh.material = new THREE.MeshStandardMaterial({
            color: 0x1a1614,
            map: baseMap,
            normalMap: normMap,
            roughness: 0.7,
            metalness: 0.08,
            side: THREE.DoubleSide,
            vertexColors: false,
          });
        }
      });

      clonedMale.add(hairClone);
      clonedMale.updateMatrixWorld(true);
      headBone.attach(hairClone);
    }

    // Measure and ground cleanly at y = 0, scale to ~1.82m tall
    const box = new THREE.Box3().setFromObject(clonedMale);
    const size = box.getSize(new THREE.Vector3());
    const targetHeight = 1.82;
    const scale = size.y > 0.01 ? targetHeight / size.y : 1.0;
    clonedMale.scale.setScalar(scale);

    const scaledBox = new THREE.Box3().setFromObject(clonedMale);
    clonedMale.position.y = -scaledBox.min.y;

    const rimTintVec =
      rig.archetype === 'rooftop_sniper'
        ? 'vec3(0.55, 0.22, 0.26)'
        : rig.archetype === 'doorway_ambusher'
        ? 'vec3(0.52, 0.38, 0.22)'
        : 'vec3(0.36, 0.46, 0.62)';

    clonedMale.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (
          mesh.name.includes('Hair_SimpleParted') ||
          mesh.name.includes('Plane') ||
          mesh.parent?.name === 'Hair_SimpleParted'
        ) {
          return;
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;

        const oldMat = (
          Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
        ) as THREE.MeshStandardMaterial;
        const matName = oldMat?.name || '';
        const baseMap = configureGltfTexture(oldMat?.map, true);
        const normMap = configureGltfTexture(oldMat?.normalMap, false);
        const roughMap = configureGltfTexture(oldMat?.roughnessMap, false);

        if (matName.includes('Hair') || mesh.name.includes('Eyebrow')) {
          mesh.material = new THREE.MeshStandardMaterial({
            color: 0x1a1614,
            map: baseMap,
            normalMap: normMap,
            roughness: 0.72,
            metalness: 0.1,
            vertexColors: false,
          });
        } else if (matName.includes('Eye') || mesh.name.includes('Eye')) {
          mesh.material = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: baseMap,
            normalMap: normMap,
            roughness: 0.22,
            metalness: 0.05,
            vertexColors: false,
          });
        } else {
          // Preserve T_Superhero_Male_Dark.png facial & skin details while styling torso/legs in
          // dark charcoal/black tactical attire with subtle rim lighting for wet-alley contrast
          const threatMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: baseMap,
            normalMap: normMap,
            roughnessMap: roughMap,
            roughness: 0.48,
            metalness: 0.24,
            emissive: 0x0b0f17,
            emissiveIntensity: 0.25,
            vertexColors: false,
          });

          threatMat.onBeforeCompile = (shader) => {
            shader.vertexShader = shader.vertexShader
              .replace('#include <common>', `#include <common>\nvarying vec3 vBindPos;`)
              .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBindPos = position;`);

            shader.fragmentShader = shader.fragmentShader
              .replace('#include <common>', `#include <common>\nvarying vec3 vBindPos;`)
              .replace(
                '#include <map_fragment>',
                `#include <map_fragment>
                float armSpan = abs(vBindPos.x);
                bool isFaceOrNeck = (vBindPos.y > 1.48);
                bool isHands = (armSpan > 0.62);
                if (isFaceOrNeck || isHands) {
                  // Preserve loaded T_Superhero_Male_Dark.png face and hand texture details
                  diffuseColor.rgb = clamp(diffuseColor.rgb * 1.12, 0.0, 1.0);
                } else {
                  // Dark charcoal/black tactical jacket, Kevlar chest rig, and tactical pants
                  float suitShade = 0.90 + 0.10 * cos(vBindPos.x * 24.0);
                  vec3 charcoalSuit = vec3(0.11, 0.13, 0.17) * suitShade;
                  if (vBindPos.y >= 1.02 && vBindPos.y <= 1.38 && armSpan < 0.23) {
                    // Darker obsidian plate-carrier vest over charcoal tactical jacket
                    charcoalSuit = vec3(0.06, 0.08, 0.11) * suitShade;
                  }
                  diffuseColor.rgb = charcoalSuit;
                }`
              )
              .replace(
                '#include <dithering_fragment>',
                `// Subtle Fresnel rim lighting so dark charcoal attackers contrast clearly against the wet alley
                vec3 viewDir = normalize(vViewPosition);
                float rim = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 2.3);
                gl_FragColor.rgb += rim * ${rimTintVec};
                #include <dithering_fragment>`
              );
          };
          threatMat.customProgramCacheKey = () => `threat-charcoal-rim-${rig.archetype}-v3`;
          mesh.material = threatMat;
        }
      }
    });

    // Attach compact dark tactical weapon prop to right hand bone (hand_r) if present
    const rightHandBone = clonedMale.getObjectByName('hand_r');
    if (rightHandBone) {
      const gunProp = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.12, 0.34),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.85 })
      );
      gunProp.position.set(0, 0.05, 0.14);
      rightHandBone.add(gunProp);
    }

    rig.bodyGroup.add(clonedMale);
    rig.fallbackGroup.visible = false;
    rig.gltfRoot = clonedMale;
    rig.usingGltf = true;
    // Anchor red laser sight origin directly to chest/weapon height
    rig.muzzleOffset.set(0.14, 1.38, 0.42);

    if (modelCache.animationClips.length > 0) {
      const mixer = new THREE.AnimationMixer(clonedMale);
      mixer.timeScale = 1.35;
      rig.mixer = mixer;

      const aimClip = findClip(modelCache.animationClips, [
        'Pistol_Aim_Neutral',
        'Pistol_Idle_Loop',
        'Idle_Loop',
      ]);
      const shootClip = findClip(modelCache.animationClips, ['Pistol_Shoot', 'Pistol_Aim_Neutral']);
      const deathClip = findClip(modelCache.animationClips, ['Death01', 'Hit_Chest']);

      if (aimClip) {
        const action = mixer.clipAction(aimClip);
        rig.actions.aim = action;
      }
      if (shootClip) {
        const action = mixer.clipAction(shootClip);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = false;
        rig.actions.shoot = action;
      }
      if (deathClip) {
        const action = mixer.clipAction(deathClip);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        rig.actions.death = action;
      }

      const startAction = rig.actions[rig.activeAnimState] || rig.actions.aim;
      if (startAction) {
        startAction.reset().play();
      }
    }
  } catch {
    // Keep fallback box geometry if error occurs
  }
}

function attachGltfToPistolRig(rig: FirstPersonPistolRig): void {
  if (rig.usingGltf || !modelCache.pistolScene) return;

  try {
    const pistolClone = modelCache.pistolScene.clone(true);

    // Orient Pistol by Quaternius so barrel (+X in asset world space) points along -Z (forward down camera sightline)
    pistolClone.rotation.set(0, Math.PI / 2, 0);
    pistolClone.scale.setScalar(0.155);
    pistolClone.position.set(0, -0.02, 0.02);

    pistolClone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;

        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const stdMat = (mat as THREE.MeshStandardMaterial).clone();
          stdMat.envMapIntensity = 1.3;
          stdMat.roughness = Math.min(0.42, stdMat.roughness);
          stdMat.metalness = Math.max(0.65, stdMat.metalness);
          mesh.material = stdMat;
        }
      }
    });

    rig.gltfGroup.add(pistolClone);
    rig.fallbackGroup.visible = false;
    rig.usingGltf = true;
  } catch {
    // Keep fallback box geometry if error occurs
  }
}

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
 * Builds the VIP ("The Girl") using /models/Superhero_Female_FullBody.gltf
 * animated with /models/UAL1_Standard.glb via THREE.AnimationMixer,
 * with a fallback procedural mesh only if the GLTF fails to load.
 */
export function createVipActor(): VipActorRig {
  preloadGameModels();

  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  const fallbackGroup = new THREE.Group();
  bodyPivot.add(fallbackGroup);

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

  const legGeo = new THREE.BoxGeometry(0.15, 0.68, 0.16);
  legGeo.translate(0, -0.34, 0);
  const leftLeg = new THREE.Mesh(legGeo, darkBootMat);
  leftLeg.position.set(-0.12, 0.68, 0);
  fallbackGroup.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, darkBootMat);
  rightLeg.position.set(0.12, 0.68, 0);
  fallbackGroup.add(rightLeg);

  const coatLower = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 0.58, 8), ivoryCoatMat);
  coatLower.position.set(0, 0.74, 0);
  fallbackGroup.add(coatLower);

  const coatUpper = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.54, 0.26), ivoryCoatMat);
  coatUpper.position.set(0, 1.18, 0);
  fallbackGroup.add(coatUpper);

  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.3), lapelMat);
  collar.position.set(0, 1.43, 0.01);
  fallbackGroup.add(collar);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.07, 0.28), beltMat);
  belt.position.set(0, 0.96, 0);
  fallbackGroup.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.3), buckleMat);
  buckle.position.set(0, 0.96, 0);
  fallbackGroup.add(buckle);

  const armGeo = new THREE.BoxGeometry(0.13, 0.54, 0.14);
  armGeo.translate(0, -0.24, 0);
  const leftArm = new THREE.Mesh(armGeo, ivoryCoatMat);
  leftArm.position.set(-0.29, 1.38, 0);
  fallbackGroup.add(leftArm);

  const rightArm = new THREE.Mesh(armGeo, ivoryCoatMat);
  rightArm.position.set(0.29, 1.38, 0);
  fallbackGroup.add(rightArm);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.54, 0);
  fallbackGroup.add(headGroup);

  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.24), skinMat);
  headMesh.position.set(0, 0.11, 0);
  headGroup.add(headMesh);

  const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.28), hairMat);
  hairTop.position.set(0, 0.21, -0.01);
  headGroup.add(hairTop);

  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 0.12), hairMat);
  hairBack.position.set(0, 0.12, 0.09);
  headGroup.add(hairBack);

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

  const rig: VipActorRig = {
    group,
    bodyPivot,
    fallbackGroup,
    gltfRoot: null,
    mixer: null,
    actions: {},
    activeState: 'walk',
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    headGroup,
    escortRing,
    usingGltf: false,
    updateAnimation(dt: number, targetState: VipAnimState, walkDistance: number, crouchAmount: number) {
      if (this.usingGltf && this.mixer) {
        if (this.activeState !== targetState) {
          const prevAction = this.actions[this.activeState];
          const nextAction = this.actions[targetState] || this.actions.walk;
          if (nextAction && prevAction !== nextAction) {
            nextAction.reset().fadeIn(0.2).play();
            if (prevAction) prevAction.fadeOut(0.2);
          }
          this.activeState = targetState;
        }
        // Sync AnimationMixer timeScale (~1.3 to 1.45) to movement state so stride matches ground speed with zero sliding
        this.mixer.timeScale =
          targetState === 'run_to_cover' ? 1.45 : targetState === 'walk' ? 1.42 : 1.28;
        this.bodyPivot.position.y = 0;
        this.bodyPivot.rotation.x = 0;
        this.mixer.update(dt);
      } else {
        // Fallback procedural animation if GLTF failed to load
        this.bodyPivot.position.y = -crouchAmount * 0.42;
        this.bodyPivot.rotation.x = crouchAmount * 0.28;
        const stride = Math.sin(walkDistance * 4.2) * (1 - crouchAmount * 0.85);
        this.leftLeg.rotation.x = stride * 0.48;
        this.rightLeg.rotation.x = -stride * 0.48;
        this.leftArm.rotation.x = -stride * 0.35;
        this.rightArm.rotation.x = stride * 0.35;
      }
    },
  };

  pendingVipRigs.add(rig);
  if (modelCache.loaded) {
    attachGltfToVipRig(rig);
  }

  return rig;
}

/**
 * Builds an Enemy Threat actor using /models/Superhero_Male_FullBody.gltf
 * cloned via SkeletonUtils.clone and animated with /models/UAL1_Standard.glb,
 * with red laser sight anchored to chest/weapon height.
 */
export function createThreatActor(
  id: string,
  archetype: ThreatArchetype,
  label: string,
  spawnPos: THREE.Vector3,
  patrolOffset: THREE.Vector3,
  scene: THREE.Scene
): ThreatActorRig {
  preloadGameModels();

  const group = new THREE.Group();
  group.position.copy(spawnPos);

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const fallbackGroup = new THREE.Group();
  bodyGroup.add(fallbackGroup);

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

  const legGeo = new THREE.BoxGeometry(0.18, 0.75, 0.18);
  const leftLeg = new THREE.Mesh(legGeo, vestMat);
  leftLeg.position.set(-0.14, 0.375, 0);
  fallbackGroup.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, vestMat);
  rightLeg.position.set(0.14, 0.375, 0);
  fallbackGroup.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.68, 0.32), coatMat);
  torso.position.set(0, 1.08, 0);
  fallbackGroup.add(torso);

  const shoulderPad = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.36), vestMat);
  shoulderPad.position.set(0, 1.36, 0);
  fallbackGroup.add(shoulderPad);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.28), coatMat);
  head.position.set(0, 1.58, 0);
  fallbackGroup.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.08, 0.3), visorMat);
  visor.position.set(0, 1.6, 0.02);
  fallbackGroup.add(visor);

  const barrelLen = archetype === 'rooftop_sniper' ? 0.95 : 0.55;
  const weapon = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, barrelLen), gunMat);
  weapon.position.set(0.22, 1.28, barrelLen * 0.45);
  fallbackGroup.add(weapon);

  const shadow = new THREE.Mesh(sharedContactShadowGeo, sharedContactShadowMat);
  shadow.position.y = 0.015;
  group.add(shadow);

  const hitboxGeo = new THREE.BoxGeometry(1.15, 2.1, 1.15);
  const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitboxMesh = new THREE.Mesh(hitboxGeo, hitboxMat);
  hitboxMesh.position.set(0, 1.05, 0);
  hitboxMesh.userData.threatId = id;
  group.add(hitboxMesh);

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

  const rig: ThreatActorRig = {
    id,
    archetype,
    label,
    group,
    bodyGroup,
    fallbackGroup,
    gltfRoot: null,
    mixer: null,
    actions: {},
    activeAnimState: 'aim',
    usingGltf: false,
    hitboxMesh,
    muzzleOffset: new THREE.Vector3(0.14, 1.38, 0.42),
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
    setAnimState(nextState: ThreatAnimState) {
      if (this.activeAnimState === nextState) return;
      if (this.usingGltf && this.mixer) {
        const prev = this.actions[this.activeAnimState];
        const next = this.actions[nextState];
        if (next) {
          next.reset().fadeIn(0.12).play();
          if (prev && prev !== next) prev.fadeOut(0.12);
        }
      }
      this.activeAnimState = nextState;
    },
    updateAnimation(dt: number) {
      if (this.usingGltf && this.mixer) {
        this.mixer.update(dt);
      } else if (!this.active && this.koTimer > 0) {
        // Fallback topple if GLTF not loaded
        this.bodyGroup.rotation.x = THREE.MathUtils.lerp(
          this.bodyGroup.rotation.x,
          -Math.PI / 2,
          dt * 10
        );
        this.bodyGroup.position.y = Math.max(-0.4, this.bodyGroup.position.y - dt * 1.2);
      }
    },
  };

  pendingThreatRigs.add(rig);
  if (modelCache.loaded) {
    attachGltfToThreatRig(rig);
  }

  return rig;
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
  group.rotation.y = 0.18;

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

  const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(2.35, 1.05, 5.4), armorBlackMat);
  lowerHull.position.set(0, 0.85, 0);
  group.add(lowerHull);

  const upperCabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.82, 3.6), armorBlackMat);
  upperCabin.position.set(0, 1.72, -0.35);
  group.add(upperCabin);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.68, 3.66), glassMat);
  windshield.position.set(0, 1.72, -0.35);
  group.add(windshield);

  const bullBar = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.65, 0.25), trimMat);
  bullBar.position.set(0, 0.72, 2.78);
  group.add(bullBar);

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

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 0.1), taillightMat);
  tailBar.position.set(0, 1.05, -2.71);
  group.add(tailBar);

  const rearDoorPivot = new THREE.Group();
  rearDoorPivot.position.set(1.18, 1.15, 0.45);
  rearDoorPivot.rotation.y = 1.18;
  group.add(rearDoorPivot);

  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.38, 1.15), armorBlackMat);
  doorPanel.position.set(0, 0, -0.57);
  rearDoorPivot.add(doorPanel);

  const doorWindow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 0.95), glassMat);
  doorWindow.position.set(0, 0.34, -0.57);
  rearDoorPivot.add(doorWindow);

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
 * Builds the first-person laser-sighted tactical pistol viewmodel using
 * /models/Pistol by Quaternius - J3i9KDQ3kt.glb with fallback box geometry.
 */
export function createFirstPersonPistol(): FirstPersonPistolRig {
  preloadGameModels();

  const group = new THREE.Group();
  group.position.set(0.24, -0.22, -0.44);

  const fallbackGroup = new THREE.Group();
  group.add(fallbackGroup);

  const gltfGroup = new THREE.Group();
  group.add(gltfGroup);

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

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.13, 0.065), receiverMat);
  grip.position.set(0, -0.06, 0.06);
  grip.rotation.x = 0.24;
  fallbackGroup.add(grip);

  const magMesh = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.12, 0.052), slideMat);
  magMesh.position.set(0, -0.07, 0.065);
  magMesh.rotation.x = 0.24;
  fallbackGroup.add(magMesh);

  const lowerFrame = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, 0.24), receiverMat);
  lowerFrame.position.set(0, 0.0, -0.02);
  fallbackGroup.add(lowerFrame);

  const slideMesh = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.044, 0.25), slideMat);
  slideMesh.position.set(0, 0.036, -0.02);
  fallbackGroup.add(slideMesh);

  const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.012), tritiumMat);
  rearSight.position.set(0, 0.028, 0.09);
  slideMesh.add(rearSight);

  const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.014), tritiumMat);
  frontSight.position.set(0, 0.028, -0.11);
  slideMesh.add(frontSight);

  const laserModule = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.028, 0.08), slideMat);
  laserModule.position.set(0, -0.028, -0.09);
  fallbackGroup.add(laserModule);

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
  laserBeam.position.set(0, 0.02, -0.18);
  group.add(laserBeam);

  const flashGeo = new THREE.DodecahedronGeometry(0.075, 0);
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.95,
  });
  const muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
  muzzleFlash.position.set(0, 0.055, -0.22);
  muzzleFlash.visible = false;
  group.add(muzzleFlash);

  const rig: FirstPersonPistolRig = {
    group,
    fallbackGroup,
    gltfGroup,
    slideMesh,
    magMesh,
    muzzleFlash,
    laserBeam,
    usingGltf: false,
  };

  pendingPistolRigs.add(rig);
  if (modelCache.loaded) {
    attachGltfToPistolRig(rig);
  }

  return rig;
}
