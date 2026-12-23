import * as THREE from 'three';
import { LEFT_COLOR, POWER_COLOR, RIGHT_COLOR } from './arena';
import type { HandSide, ObstacleType, PunchType, RiftEnemyType } from './types';

export interface RiftEnemyVisual {
  type: RiftEnemyType;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  hitFlashMats: THREE.MeshStandardMaterial[];
  baseEmissive: Array<{ hex: number; intensity: number }>;
  leftPlate?: THREE.Object3D;
  rightPlate?: THREE.Object3D;
  shieldMesh?: THREE.Group;
  coreMesh?: THREE.Mesh;
  coreMat?: THREE.MeshStandardMaterial;
  leftWing?: THREE.Group;
  rightWing?: THREE.Group;
  jawMesh?: THREE.Object3D;
  riftRing: THREE.Mesh;
  shadow: THREE.Mesh;
}

export interface WeakPointVisual {
  group: THREE.Group;
  padPivot: THREE.Group;
  rimMat: THREE.MeshStandardMaterial;
  faceMat: THREE.MeshBasicMaterial;
  crown: THREE.Mesh;
  timingRing: THREE.Mesh;
  timingMat: THREE.MeshBasicMaterial;
  hookArrow: THREE.Mesh;
  upperArrow: THREE.Mesh;
  arrowMat: THREE.MeshBasicMaterial;
  lastKey: string;
}

export interface RiftProjectileVisual {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  haloMat: THREE.MeshBasicMaterial;
  tailMesh: THREE.Mesh;
  tailMat: THREE.MeshBasicMaterial;
  timingRing: THREE.Mesh;
  timingMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
}

export interface EnemyAttackTelegraphVisual {
  group: THREE.Group;
  duckGroup: THREE.Group;
  duckBarMat: THREE.MeshStandardMaterial;
  duckHaloMat: THREE.MeshBasicMaterial;
  slipGroup: THREE.Group;
  slipBeamMat: THREE.MeshStandardMaterial;
  slipEdgesMat: THREE.LineBasicMaterial;
  badgeSprite: THREE.Sprite;
  badgeMat: THREE.SpriteMaterial;
  lastBadgeType: ObstacleType | null;
}

let sharedBlobShadowTex: THREE.CanvasTexture | null = null;
const weakPointTexCache = new Map<string, THREE.CanvasTexture>();
const attackBadgeTexCache = new Map<ObstacleType, THREE.CanvasTexture>();

function getBlobShadowTexture(): THREE.CanvasTexture {
  if (sharedBlobShadowTex) return sharedBlobShadowTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size * 0.5;
  const grad = ctx.createRadialGradient(c, c, 4, c, c, c);
  grad.addColorStop(0, 'rgba(6, 4, 18, 0.72)');
  grad.addColorStop(0.55, 'rgba(6, 4, 18, 0.28)');
  grad.addColorStop(1, 'rgba(6, 4, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  sharedBlobShadowTex = tex;
  return tex;
}

function getWeakPointTexture(
  hand: HandSide | 'either',
  punchType: PunchType | 'any',
  power: boolean
): THREE.CanvasTexture {
  const key = `${hand}-${punchType}-${power ? 'p' : 's'}`;
  const cached = weakPointTexCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const isEither = hand === 'either' || punchType === 'any';
  const accent = isEither ? '#eab308' : hand === 'left' ? '#0ea5e9' : '#f97316';
  const light = isEither ? '#fef08a' : hand === 'left' ? '#7dd3fc' : '#fdba74';

  ctx.fillStyle = 'rgba(15, 10, 32, 0.88)';
  ctx.beginPath();
  ctx.arc(128, 128, 122, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = power || isEither ? '#eab308' : accent;
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = light;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(128, 128, 68, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (isEither) {
    // 4-point arcane star glyph for Stagger Flurry Core
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const r = i % 2 === 0 ? 52 : 20;
      const ang = (i * Math.PI) / 4 - Math.PI / 2;
      const px = 128 + Math.cos(ang) * r;
      const py = 128 + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  } else if (punchType === 'straight') {
    ctx.beginPath();
    ctx.arc(128, 128, 22, 0, Math.PI * 2);
    ctx.fill();
  } else if (punchType === 'hook') {
    const dir = hand === 'left' ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(128 - dir * 32, 86);
    ctx.lineTo(128 + dir * 26, 128);
    ctx.lineTo(128 - dir * 32, 170);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(86, 152);
    ctx.lineTo(128, 96);
    ctx.lineTo(170, 152);
    ctx.stroke();
  }

  ctx.font = '800 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = power || isEither ? '#fde047' : light;
  ctx.fillText(isEither ? 'ANY' : hand === 'left' ? 'L' : 'R', 128, 52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  weakPointTexCache.set(key, tex);
  return tex;
}

function getAttackBadgeTexture(obstacleType: ObstacleType): THREE.CanvasTexture {
  const cached = attackBadgeTexCache.get(obstacleType);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(20, 10, 38, 0.92)';
  ctx.beginPath();
  ctx.roundRect(8, 12, 496, 104, 18);
  ctx.fill();

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.fillStyle = '#fef3c7';
  ctx.font = '800 44px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const label =
    obstacleType === 'duck'
      ? 'SQUAT LOW  ↓'
      : obstacleType === 'slip-left'
        ? '←  SLIP LEFT'
        : 'SLIP RIGHT  →';
  ctx.fillText(label, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  attackBadgeTexCache.set(obstacleType, tex);
  return tex;
}

function trackFlashMat(
  mats: THREE.MeshStandardMaterial[],
  bases: Array<{ hex: number; intensity: number }>,
  mat: THREE.MeshStandardMaterial
): THREE.MeshStandardMaterial {
  mats.push(mat);
  bases.push({ hex: mat.emissive.getHex(), intensity: mat.emissiveIntensity });
  return mat;
}

export function createRiftEnemyVisual(type: RiftEnemyType): RiftEnemyVisual {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const hitFlashMats: THREE.MeshStandardMaterial[] = [];
  const baseEmissive: Array<{ hex: number; intensity: number }> = [];

  // Shared grounding shadow + arcane ground summoning ring
  const shadowSize = type === 'wyrm' ? 1.15 : type === 'golem' ? 0.9 : 0.68;
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(shadowSize, 32),
    new THREE.MeshBasicMaterial({
      map: getBlobShadowTexture(),
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.009;
  root.add(shadow);

  const ringColor =
    type === 'wyrm' ? 0xf43f5e : type === 'golem' ? 0xf59e0b : type === 'knight' ? 0x38bdf8 : 0xc084fc;
  const ringInner = type === 'wyrm' ? 0.85 : type === 'golem' ? 0.58 : 0.45;
  const riftRing = new THREE.Mesh(
    new THREE.RingGeometry(ringInner, ringInner + 0.08, 40),
    new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
    })
  );
  riftRing.rotation.x = -Math.PI / 2;
  riftRing.position.y = 0.015;
  root.add(riftRing);

  const vis: RiftEnemyVisual = {
    type,
    root,
    bodyGroup,
    hitFlashMats,
    baseEmissive,
    riftRing,
    shadow,
  };

  if (type === 'imp') {
    const bodyMat = trackFlashMat(
      hitFlashMats,
      baseEmissive,
      new THREE.MeshStandardMaterial({
        color: 0x3b1f63,
        emissive: 0x2e1065,
        emissiveIntensity: 0.4,
        roughness: 0.45,
        metalness: 0.3,
      })
    );
    const accentMat = trackFlashMat(
      hitFlashMats,
      baseEmissive,
      new THREE.MeshStandardMaterial({
        color: 0xf472b6,
        emissive: 0xe11d48,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      })
    );

    const torso = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), bodyMat);
    torso.scale.set(0.95, 1.25, 0.72);
    torso.position.y = 1.02;
    bodyGroup.add(torso);

    const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.2, 0), bodyMat);
    head.position.set(0, 1.4, 0.04);
    bodyGroup.add(head);

    // Jagged swept horns
    const hornGeo = new THREE.ConeGeometry(0.055, 0.26, 6);
    const hornL = new THREE.Mesh(hornGeo, accentMat);
    hornL.position.set(-0.14, 1.56, -0.02);
    hornL.rotation.set(-0.35, 0, 0.48);
    const hornR = new THREE.Mesh(hornGeo, accentMat);
    hornR.position.set(0.14, 1.56, -0.02);
    hornR.rotation.set(-0.35, 0, -0.48);
    bodyGroup.add(hornL, hornR);

    // Glowing eyes
    const eyeGeo = new THREE.SphereGeometry(0.036, 10, 8);
    const eyeL = new THREE.Mesh(eyeGeo, accentMat);
    eyeL.position.set(-0.075, 1.42, 0.2);
    const eyeR = new THREE.Mesh(eyeGeo, accentMat);
    eyeR.position.set(0.075, 1.42, 0.2);
    bodyGroup.add(eyeL, eyeR);

    // Chest gem
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xc084fc,
      emissive: 0xa855f7,
      emissiveIntensity: 1.35,
      roughness: 0.15,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), coreMat);
    core.position.set(0, 1.06, 0.21);
    bodyGroup.add(core);
    vis.coreMesh = core;
    vis.coreMat = coreMat;

    // Wiry clawed arms
    const armGeo = new THREE.CylinderGeometry(0.055, 0.04, 0.56, 8);
    const armL = new THREE.Mesh(armGeo, bodyMat);
    armL.position.set(-0.34, 1.06, 0.14);
    armL.rotation.set(0.7, 0, 0.35);
    const armR = new THREE.Mesh(armGeo, bodyMat);
    armR.position.set(0.34, 1.06, 0.14);
    armR.rotation.set(0.7, 0, -0.35);
    bodyGroup.add(armL, armR);
  } else if (type === 'golem') {
    const stoneMat = trackFlashMat(
      hitFlashMats,
      baseEmissive,
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: 0x1e1b4b,
        emissiveIntensity: 0.25,
        roughness: 0.72,
        metalness: 0.35,
      })
    );
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.65,
      roughness: 0.2,
    });

    // Hulking faceted stone chest + legs
    const legGeo = new THREE.BoxGeometry(0.22, 0.62, 0.24);
    const legL = new THREE.Mesh(legGeo, stoneMat);
    legL.position.set(-0.2, 0.34, 0);
    const legR = new THREE.Mesh(legGeo, stoneMat);
    legR.position.set(0.2, 0.34, 0);
    bodyGroup.add(legL, legR);

    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 0), stoneMat);
    torso.scale.set(1.18, 1.05, 0.78);
    torso.position.y = 1.08;
    bodyGroup.add(torso);

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), coreMat);
    core.position.set(0, 1.12, 0.3);
    bodyGroup.add(core);
    vis.coreMesh = core;
    vis.coreMat = coreMat;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.28), stoneMat);
    head.position.set(0, 1.62, 0.06);
    bodyGroup.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.04), coreMat);
    visor.position.set(0, 1.62, 0.2);
    bodyGroup.add(visor);

    // Massive boulder arms
    const armGeo = new THREE.BoxGeometry(0.24, 0.72, 0.24);
    const armL = new THREE.Mesh(armGeo, stoneMat);
    armL.position.set(-0.62, 1.06, 0.08);
    armL.rotation.z = 0.14;
    const armR = new THREE.Mesh(armGeo, stoneMat);
    armR.position.set(0.62, 1.06, 0.08);
    armR.rotation.z = -0.14;
    bodyGroup.add(armL, armR);

    // Breakable crystal flank armor plates (left = cyan rune, right = orange rune)
    const plateGeo = new THREE.OctahedronGeometry(0.22, 0);
    const plateMatL = new THREE.MeshStandardMaterial({
      color: LEFT_COLOR,
      emissive: LEFT_COLOR,
      emissiveIntensity: 0.9,
      roughness: 0.18,
      metalness: 0.5,
    });
    const leftPlate = new THREE.Mesh(plateGeo, plateMatL);
    leftPlate.scale.set(0.45, 1.35, 1.1);
    leftPlate.position.set(-0.56, 1.24, 0.24);
    bodyGroup.add(leftPlate);
    vis.leftPlate = leftPlate;

    const plateMatR = new THREE.MeshStandardMaterial({
      color: RIGHT_COLOR,
      emissive: RIGHT_COLOR,
      emissiveIntensity: 0.9,
      roughness: 0.18,
      metalness: 0.5,
    });
    const rightPlate = new THREE.Mesh(plateGeo, plateMatR);
    rightPlate.scale.set(0.45, 1.35, 1.1);
    rightPlate.position.set(0.56, 1.24, 0.24);
    bodyGroup.add(rightPlate);
    vis.rightPlate = rightPlate;
  } else if (type === 'knight') {
    const armorMat = trackFlashMat(
      hitFlashMats,
      baseEmissive,
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        emissive: 0x0f172a,
        emissiveIntensity: 0.25,
        roughness: 0.32,
        metalness: 0.72,
      })
    );
    const trimMat = trackFlashMat(
      hitFlashMats,
      baseEmissive,
      new THREE.MeshStandardMaterial({
        color: 0xe11d48,
        emissive: 0xbe123c,
        emissiveIntensity: 1.0,
        roughness: 0.28,
      })
    );

    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.78, 8), armorMat);
    legs.position.y = 0.39;
    bodyGroup.add(legs);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.2, 0.62, 8), armorMat);
    chest.scale.set(1.15, 1, 0.75);
    chest.position.y = 1.08;
    bodyGroup.add(chest);

    const pauldronGeo = new THREE.SphereGeometry(0.16, 12, 10);
    const pL = new THREE.Mesh(pauldronGeo, armorMat);
    pL.position.set(-0.34, 1.34, 0);
    const pR = new THREE.Mesh(pauldronGeo, armorMat);
    pR.position.set(0.34, 1.34, 0);
    bodyGroup.add(pL, pR);

    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.28, 8), armorMat);
    helm.position.y = 1.56;
    bodyGroup.add(helm);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.08), trimMat);
    visor.position.set(0, 1.56, 0.13);
    bodyGroup.add(visor);

    const crest = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.32), trimMat);
    crest.position.set(0, 1.72, -0.02);
    bodyGroup.add(crest);

    // Runic Blade on right arm
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.85, 0.11),
      new THREE.MeshStandardMaterial({
        color: 0xf472b6,
        emissive: 0xe11d48,
        emissiveIntensity: 1.25,
        roughness: 0.18,
      })
    );
    blade.position.set(0.46, 1.38, 0.26);
    blade.rotation.set(0.45, 0, -0.2);
    bodyGroup.add(blade);

    // Glowing Hexagonal Runic Energy Shield (movable left / right)
    const shieldGroup = new THREE.Group();
    const shieldHex = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.055, 6),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 1.15,
        transparent: true,
        opacity: 0.66,
        roughness: 0.18,
      })
    );
    shieldHex.rotation.x = Math.PI / 2;
    shieldGroup.add(shieldHex);
    const shieldRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.38, 0.024, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
    );
    shieldGroup.add(shieldRim);
    shieldGroup.position.set(-0.32, 1.18, 0.38);
    bodyGroup.add(shieldGroup);
    vis.shieldMesh = shieldGroup;

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xeab308,
      emissiveIntensity: 1.3,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), coreMat);
    core.position.set(0, 1.1, 0.21);
    bodyGroup.add(core);
    vis.coreMesh = core;
    vis.coreMat = coreMat;
  } else {
    // 'wyrm' — Arcane Wyrm Raid Boss
    const scaleMat = trackFlashMat(
      hitFlashMats,
      baseEmissive,
      new THREE.MeshStandardMaterial({
        color: 0x2e1065,
        emissive: 0x4c1d95,
        emissiveIntensity: 0.42,
        roughness: 0.32,
        metalness: 0.48,
      })
    );
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0xfb7185,
      emissive: 0xf43f5e,
      emissiveIntensity: 1.65,
      roughness: 0.2,
    });
    const wingCrystalMat = trackFlashMat(
      hitFlashMats,
      baseEmissive,
      new THREE.MeshStandardMaterial({
        color: 0x9333ea,
        emissive: 0xc026d3,
        emissiveIntensity: 0.72,
        transparent: true,
        opacity: 0.86,
        side: THREE.DoubleSide,
        roughness: 0.22,
      })
    );

    const torso = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.25, 7), scaleMat);
    torso.position.y = 1.28;
    torso.rotation.x = Math.PI;
    bodyGroup.add(torso);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.45, 7), scaleMat);
    neck.position.set(0, 1.68, 0.14);
    neck.rotation.x = 0.28;
    bodyGroup.add(neck);

    const skull = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.62, 6), scaleMat);
    skull.position.set(0, 1.88, 0.34);
    skull.rotation.x = Math.PI / 2 + 0.15;
    bodyGroup.add(skull);

    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.42), glowMat);
    jaw.position.set(0, 1.72, 0.36);
    bodyGroup.add(jaw);
    vis.jawMesh = jaw;

    const hornGeo = new THREE.ConeGeometry(0.065, 0.56, 6);
    const hornL = new THREE.Mesh(hornGeo, glowMat);
    hornL.position.set(-0.22, 2.1, 0.12);
    hornL.rotation.set(-0.7, 0, 0.38);
    const hornR = new THREE.Mesh(hornGeo, glowMat);
    hornR.position.set(0.22, 2.1, 0.12);
    hornR.rotation.set(-0.7, 0, -0.38);
    bodyGroup.add(hornL, hornR);

    const eyeGeo = new THREE.SphereGeometry(0.055, 10, 8);
    const eyeL = new THREE.Mesh(eyeGeo, glowMat);
    eyeL.position.set(-0.14, 1.93, 0.42);
    const eyeR = new THREE.Mesh(eyeGeo, glowMat);
    eyeR.position.set(0.14, 1.93, 0.42);
    bodyGroup.add(eyeL, eyeR);

    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xeab308,
      emissiveIntensity: 1.85,
      roughness: 0.15,
    });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.21, 0), coreMat);
    core.position.set(0, 1.32, 0.4);
    bodyGroup.add(core);
    vis.coreMesh = core;
    vis.coreMat = coreMat;

    // Articulated crystal wings
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          0, 0, 0,
          1.15, 0.55, -0.25,
          1.05, -0.25, -0.1,
          0, 0, 0,
          1.05, -0.25, -0.1,
          0.35, -0.58, 0.05,
        ],
        3
      )
    );
    wingGeo.computeVertexNormals();

    const leftWing = new THREE.Group();
    leftWing.position.set(-0.28, 1.5, -0.06);
    const lwMesh = new THREE.Mesh(wingGeo, wingCrystalMat);
    lwMesh.scale.x = -1;
    leftWing.add(lwMesh);

    const rightWing = new THREE.Group();
    rightWing.position.set(0.28, 1.5, -0.06);
    rightWing.add(new THREE.Mesh(wingGeo, wingCrystalMat));

    bodyGroup.add(leftWing, rightWing);
    vis.leftWing = leftWing;
    vis.rightWing = rightWing;
  }

  return vis;
}

export function createWeakPointVisual(): WeakPointVisual {
  const group = new THREE.Group();
  const padPivot = new THREE.Group();
  const radius = 0.165;

  const bodyGeo = new THREE.CylinderGeometry(radius, radius * 1.04, 0.052, 28);
  bodyGeo.rotateX(Math.PI / 2);

  const rimMat = new THREE.MeshStandardMaterial({
    color: LEFT_COLOR,
    emissive: LEFT_COLOR,
    emissiveIntensity: 0.72,
    transparent: true,
    opacity: 0.92,
    roughness: 0.2,
  });
  padPivot.add(new THREE.Mesh(bodyGeo, rimMat));

  const faceMat = new THREE.MeshBasicMaterial({
    map: getWeakPointTexture('left', 'straight', false),
    transparent: true,
    toneMapped: false,
  });
  const faceMesh = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.92, 28), faceMat);
  faceMesh.position.z = 0.03;
  padPivot.add(faceMesh);

  const crown = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 1.15, 0.014, 10, 32),
    new THREE.MeshBasicMaterial({ color: POWER_COLOR })
  );
  crown.visible = false;
  padPivot.add(crown);

  const timingMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });
  const timingRing = new THREE.Mesh(
    new THREE.RingGeometry(radius * 1.05, radius * 1.15, 32),
    timingMat
  );
  timingRing.position.z = 0.034;
  padPivot.add(timingRing);

  const arrowMat = new THREE.MeshBasicMaterial({ color: LEFT_COLOR });
  const hookArrow = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.12, 12), arrowMat);
  hookArrow.visible = false;
  const upperArrow = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.12, 12), arrowMat);
  upperArrow.position.set(0, -0.2, 0.07);
  upperArrow.visible = false;

  group.add(padPivot, hookArrow, upperArrow);
  group.visible = false;

  return {
    group,
    padPivot,
    rimMat,
    faceMat,
    crown,
    timingRing,
    timingMat,
    hookArrow,
    upperArrow,
    arrowMat,
    lastKey: 'left-straight-s',
  };
}

export function configureWeakPointVisual(
  vis: WeakPointVisual,
  opts: {
    hand: HandSide | 'either';
    punchType: PunchType | 'any';
    power: boolean;
    timerFrac: number;
    pulsePhase: number;
  }
): void {
  const isEither = opts.hand === 'either' || opts.punchType === 'any';
  const key = `${opts.hand}-${opts.punchType}-${opts.power ? 'p' : 's'}`;
  if (vis.lastKey !== key) {
    vis.faceMat.map = getWeakPointTexture(opts.hand, opts.punchType, opts.power);
    vis.faceMat.needsUpdate = true;
    vis.lastKey = key;
  }

  const baseColor = isEither
    ? POWER_COLOR
    : opts.hand === 'left'
      ? LEFT_COLOR
      : RIGHT_COLOR;
  vis.rimMat.color.setHex(opts.power || isEither ? POWER_COLOR : baseColor);
  vis.rimMat.emissive.setHex(opts.power || isEither ? POWER_COLOR : baseColor);
  vis.rimMat.emissiveIntensity = isEither ? 1.15 : opts.power ? 0.92 : 0.65;
  vis.crown.visible = opts.power || isEither;

  if (!isEither && opts.punchType === 'hook') {
    const sign = opts.hand === 'left' ? -1 : 1;
    vis.padPivot.rotation.set(0, sign * 1.04, 0);
    vis.hookArrow.position.set(sign * 0.19, 0, 0.08);
    vis.hookArrow.rotation.z = sign * (Math.PI / 2);
    vis.hookArrow.visible = true;
    vis.upperArrow.visible = false;
  } else if (!isEither && opts.punchType === 'uppercut') {
    vis.padPivot.rotation.set(0.95, 0, 0);
    vis.hookArrow.visible = false;
    vis.upperArrow.visible = true;
  } else {
    vis.padPivot.rotation.set(0, 0, 0);
    vis.hookArrow.visible = false;
    vis.upperArrow.visible = false;
  }
  vis.arrowMat.color.setHex(opts.power || isEither ? POWER_COLOR : baseColor);

  const scale = isEither
    ? 1.18 + Math.sin(opts.pulsePhase * Math.PI * 2) * 0.06
    : opts.power
      ? 1.12
      : 1.0;
  vis.group.scale.setScalar(scale);

  const tFrac = THREE.MathUtils.clamp(opts.timerFrac, 0, 1);
  vis.timingRing.scale.setScalar(1.0 + tFrac * 0.72);
  vis.timingMat.color.setHex(opts.power || isEither ? POWER_COLOR : tFrac < 0.25 ? 0xf87171 : 0xf8fafc);
}

export function createProjectileVisual(hand: HandSide | 'either'): RiftProjectileVisual {
  const group = new THREE.Group();
  const hex = hand === 'either' ? POWER_COLOR : hand === 'left' ? LEFT_COLOR : RIGHT_COLOR;

  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: hex,
    emissiveIntensity: 1.9,
    roughness: 0.12,
  });
  const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.145, 1), coreMat);
  group.add(coreMesh);

  const haloMat = new THREE.MeshBasicMaterial({
    color: hex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  group.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), haloMat));

  const tailGeo = new THREE.ConeGeometry(0.13, 0.72, 12);
  tailGeo.rotateX(-Math.PI / 2);
  const tailMat = new THREE.MeshBasicMaterial({
    color: hex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const tailMesh = new THREE.Mesh(tailGeo, tailMat);
  tailMesh.position.z = -0.34;
  group.add(tailMesh);

  const timingMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
  });
  const timingRing = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.195, 28), timingMat);
  timingRing.position.z = 0.08;
  group.add(timingRing);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.24, 16),
    new THREE.MeshBasicMaterial({
      map: getBlobShadowTexture(),
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  group.add(shadow);

  return {
    group,
    coreMesh,
    coreMat,
    haloMat,
    tailMesh,
    tailMat,
    timingRing,
    timingMat,
    shadow,
  };
}

export function createEnemyTelegraphVisual(): EnemyAttackTelegraphVisual {
  const group = new THREE.Group();

  const duckGroup = new THREE.Group();
  const duckBarMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.86,
  });
  const barGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.32, 18);
  barGeo.rotateZ(Math.PI / 2);
  duckGroup.add(new THREE.Mesh(barGeo, duckBarMat));

  const duckHaloMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const haloGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.38, 18);
  haloGeo.rotateZ(Math.PI / 2);
  duckGroup.add(new THREE.Mesh(haloGeo, duckHaloMat));
  duckGroup.visible = false;

  const slipGroup = new THREE.Group();
  const slipGeo = new THREE.BoxGeometry(0.68, 0.68, 1.15);
  const slipBeamMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.68,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
  });
  slipGroup.add(new THREE.Mesh(slipGeo, slipBeamMat));
  const slipEdgesMat = new THREE.LineBasicMaterial({ color: 0xfbbf24 });
  slipGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(slipGeo), slipEdgesMat));
  slipGroup.visible = false;

  const badgeMat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
  const badgeSprite = new THREE.Sprite(badgeMat);
  badgeSprite.scale.set(0.76, 0.19, 1);

  group.add(duckGroup, slipGroup, badgeSprite);
  group.visible = false;

  return {
    group,
    duckGroup,
    duckBarMat,
    duckHaloMat,
    slipGroup,
    slipBeamMat,
    slipEdgesMat,
    badgeSprite,
    badgeMat,
    lastBadgeType: null,
  };
}

export function updateEnemyTelegraphVisual(
  vis: EnemyAttackTelegraphVisual,
  opts: {
    obstacleType: ObstacleType;
    progress: number;
    playerCleared: boolean;
    clipped: boolean;
    calibratedHeight: number;
    centerX: number;
    centerZ: number;
  }
): void {
  vis.group.visible = true;
  const mainHex = opts.clipped ? 0xef4444 : opts.playerCleared ? 0x10b981 : 0xf59e0b;
  const emHex = opts.clipped ? 0xb91c1c : opts.playerCleared ? 0x059669 : 0xd97706;
  const accentHex = opts.clipped ? 0xf87171 : opts.playerCleared ? 0x34d399 : 0xfbbf24;

  if (vis.lastBadgeType !== opts.obstacleType) {
    vis.badgeMat.map = getAttackBadgeTexture(opts.obstacleType);
    vis.badgeMat.needsUpdate = true;
    vis.lastBadgeType = opts.obstacleType;
  }
  vis.badgeMat.color.setHex(opts.clipped ? 0xfca5a5 : opts.playerCleared ? 0xa7f3d0 : 0xffffff);

  const p = THREE.MathUtils.clamp(opts.progress, 0, 1);
  if (opts.obstacleType === 'duck') {
    vis.duckGroup.visible = true;
    vis.slipGroup.visible = false;
    vis.duckBarMat.color.setHex(mainHex);
    vis.duckBarMat.emissive.setHex(emHex);
    vis.duckHaloMat.color.setHex(accentHex);

    const z = opts.centerZ - (1.85 - Math.min(1, p / 0.8) * 1.48);
    vis.duckGroup.position.set(opts.centerX, opts.calibratedHeight - 0.08, z);
    vis.badgeSprite.position.set(opts.centerX, opts.calibratedHeight + 0.18, z + 0.04);
  } else {
    vis.duckGroup.visible = false;
    vis.slipGroup.visible = true;
    vis.slipBeamMat.color.setHex(mainHex);
    vis.slipBeamMat.emissive.setHex(emHex);
    vis.slipEdgesMat.color.setHex(accentHex);

    const blockSign = opts.obstacleType === 'slip-left' ? 1 : -1;
    const z = opts.centerZ - (1.55 - Math.min(1, p / 0.8) * 1.15);
    vis.slipGroup.position.set(opts.centerX + blockSign * 0.25, opts.calibratedHeight - 0.14, z);
    vis.badgeSprite.position.set(opts.centerX + blockSign * 0.25, opts.calibratedHeight + 0.24, z + 0.12);
  }
}

export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      // Do not dispose shared cached canvas textures
      mat.dispose();
    }
  });
}
