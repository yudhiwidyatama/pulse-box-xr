import * as THREE from 'three';
import { LEFT_COLOR, POWER_COLOR, RIGHT_COLOR } from './arena';
import type { HandSide, HeightTier, ObstacleType, PunchType } from './types';

export type CoachDemoMove =
  | 'idle'
  | 'jab'
  | 'cross'
  | 'left-hook'
  | 'right-hook'
  | 'left-upper'
  | 'right-upper'
  | 'duck'
  | 'slip-left'
  | 'slip-right';

export interface CoachMittHoldState {
  hand: HandSide;
  punchType: PunchType;
  tier: HeightTier;
  power: boolean;
  blindNeutral: boolean;
  timerFrac: number;
  transitionFrac: number;
}

export interface CoachCounterSwingState {
  obstacleType: ObstacleType;
  progress: number;
  playerCleared: boolean;
  clipped: boolean;
}

interface FocusMittRig {
  group: THREE.Group;
  padPivot: THREE.Group;
  padBody: THREE.Mesh;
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

interface ActiveDemo {
  move: CoachDemoMove;
  elapsed: number;
  duration: number;
  slowMode: boolean;
}

interface ActiveCelebration {
  kind: 'streak' | 'victory';
  elapsed: number;
  duration: number;
}

/**
 * Lightweight pre-allocated additive ribbon trail attached to each coach glove.
 * Zero per-frame heap allocations; fades out automatically when the glove is idle.
 */
class GloveTrail {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly positions: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly history: THREE.Vector3[];
  private readonly prevPos = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly viewForward = new THREE.Vector3(0, 0, 1);
  private readonly segments = 10;
  private initialized = false;
  private opacity = 0;

  constructor(colorHex: number) {
    this.history = Array.from({ length: this.segments }, () => new THREE.Vector3());
    this.positions = new Float32Array(this.segments * 2 * 3);

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);

    const indices: number[] = [];
    for (let i = 0; i < this.segments - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    geo.setIndex(indices);

    this.mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  public reset(pos?: THREE.Vector3): void {
    this.opacity = 0;
    this.mat.opacity = 0;
    if (pos) {
      this.prevPos.copy(pos);
      for (let i = 0; i < this.segments; i++) {
        this.history[i].copy(pos);
      }
      this.initialized = true;
    } else {
      this.initialized = false;
    }
  }

  public update(headPos: THREE.Vector3, dt: number): void {
    if (!this.initialized) {
      this.reset(headPos);
      return;
    }

    const speed = headPos.distanceTo(this.prevPos) / Math.max(dt, 1e-3);
    this.prevPos.copy(headPos);

    // Shift trail history back from tail toward head
    for (let i = this.segments - 1; i > 0; i--) {
      this.history[i].copy(this.history[i - 1]);
    }
    this.history[0].copy(headPos);

    for (let i = 0; i < this.segments; i++) {
      const curr = this.history[i];
      const next = i < this.segments - 1 ? this.history[i + 1] : this.history[i - 1];
      this.tangent.subVectors(curr, next);
      if (this.tangent.lengthSq() < 1e-6) {
        this.tangent.set(0, 1, 0);
      } else {
        this.tangent.normalize();
      }
      this.side.crossVectors(this.tangent, this.viewForward);
      if (this.side.lengthSq() < 1e-4) {
        this.side.set(1, 0, 0);
      } else {
        this.side.normalize();
      }

      const frac = i / (this.segments - 1);
      const halfWidth = THREE.MathUtils.lerp(0.055, 0.004, frac);
      const vIdx = i * 6;
      this.positions[vIdx] = curr.x - this.side.x * halfWidth;
      this.positions[vIdx + 1] = curr.y - this.side.y * halfWidth;
      this.positions[vIdx + 2] = curr.z - this.side.z * halfWidth;
      this.positions[vIdx + 3] = curr.x + this.side.x * halfWidth;
      this.positions[vIdx + 4] = curr.y + this.side.y * halfWidth;
      this.positions[vIdx + 5] = curr.z + this.side.z * halfWidth;
    }
    this.posAttr.needsUpdate = true;

    const targetOpacity = THREE.MathUtils.clamp((speed - 0.75) * 0.26, 0, 0.58);
    const fadeRate = targetOpacity > this.opacity ? 16 : 9;
    this.opacity = THREE.MathUtils.lerp(this.opacity, targetOpacity, 1 - Math.exp(-fadeRate * dt));
    this.mat.opacity = this.opacity;
  }
}

/**
 * Stylised articulated 3D boxing coach built with procedural Three.js geometry.
 * Uses mirror-trainer color coding (viewer-left glove = Cyan, viewer-right = Orange)
 * so players can immediately copy moves without mental left/right flipping.
 */
export class BoxingCoachAvatar {
  public readonly root = new THREE.Group();

  private readonly hips = new THREE.Group();
  private readonly torsoPivot = new THREE.Group();
  private readonly headPivot = new THREE.Group();

  private readonly leftGlove: THREE.Group;
  private readonly rightGlove: THREE.Group;
  private readonly leftGloveShell: THREE.Mesh;
  private readonly rightGloveShell: THREE.Mesh;
  private readonly leftMitt: FocusMittRig;
  private readonly rightMitt: FocusMittRig;
  private readonly mittFaceCache = new Map<string, THREE.CanvasTexture>();
  private readonly swingBadgeCache = new Map<ObstacleType, THREE.CanvasTexture>();

  private readonly counterSwingGroup = new THREE.Group();
  private readonly duckBarGroup = new THREE.Group();
  private readonly duckBarMat: THREE.MeshStandardMaterial;
  private readonly duckHaloMat: THREE.MeshBasicMaterial;
  private readonly slipBeamGroup = new THREE.Group();
  private readonly slipBeamMat: THREE.MeshStandardMaterial;
  private readonly slipEdgesMat: THREE.LineBasicMaterial;
  private readonly swingBadgeSprite: THREE.Sprite;
  private readonly swingBadgeMat: THREE.SpriteMaterial;
  private lastSwingBadgeType: ObstacleType | null = null;

  private readonly leftGloveGlow: THREE.MeshStandardMaterial;
  private readonly rightGloveGlow: THREE.MeshStandardMaterial;
  private readonly leftTrail: GloveTrail;
  private readonly rightTrail: GloveTrail;

  private readonly bootL: THREE.Mesh;
  private readonly bootR: THREE.Mesh;
  private readonly bodyShadow: THREE.Mesh;
  private readonly bodyShadowMat: THREE.MeshBasicMaterial;
  private readonly bootShadowL: THREE.Mesh;
  private readonly bootShadowR: THREE.Mesh;

  private readonly leftUpperArm: THREE.Mesh;
  private readonly leftForeArm: THREE.Mesh;
  private readonly rightUpperArm: THREE.Mesh;
  private readonly rightForeArm: THREE.Mesh;
  private readonly leftElbowJoint: THREE.Mesh;
  private readonly rightElbowJoint: THREE.Mesh;
  private readonly leftThigh: THREE.Mesh;
  private readonly rightThigh: THREE.Mesh;
  private readonly leftShin: THREE.Mesh;
  private readonly rightShin: THREE.Mesh;
  private readonly leftKneeJoint: THREE.Mesh;
  private readonly rightKneeJoint: THREE.Mesh;

  private readonly coreMat: THREE.MeshStandardMaterial;
  private readonly visorMat: THREE.MeshStandardMaterial;
  private readonly stanceRingMat: THREE.MeshBasicMaterial;
  private readonly stagePoolMat: THREE.MeshBasicMaterial;
  private readonly coachLight: THREE.PointLight;

  private readonly targetPos = new THREE.Vector3(1.38, 0, -2.85);
  private targetRotY = -0.44;
  private targetScale = 1.0;

  private activeDemo: ActiveDemo | null = null;
  private celebration: ActiveCelebration | null = null;
  private mittMode = false;
  private activeMittHold: CoachMittHoldState | null = null;
  private activeCounterSwing: CoachCounterSwingState | null = null;
  private readonly mittRecoilL = new THREE.Vector3();
  private readonly mittRecoilR = new THREE.Vector3();
  private torsoRecoilYaw = 0;
  private readonly _targetGloveL = new THREE.Vector3();
  private readonly _targetGloveR = new THREE.Vector3();
  private baseHighlightHex = 0x38bdf8;
  private southpaw = false;
  private stanceBlend = 0; // 0 = Orthodox, 1 = Southpaw
  private enabled = true;

  // Reusable scratch vectors for limb IK placement
  private readonly _shoulderL = new THREE.Vector3(-0.22, 0.42, 0.02);
  private readonly _shoulderR = new THREE.Vector3(0.22, 0.42, 0.02);
  private readonly _glovePosL = new THREE.Vector3();
  private readonly _glovePosR = new THREE.Vector3();
  private readonly _elbowL = new THREE.Vector3();
  private readonly _elbowR = new THREE.Vector3();
  private readonly _hipL = new THREE.Vector3(-0.11, -0.02, 0);
  private readonly _hipR = new THREE.Vector3(0.11, -0.02, 0);
  private readonly _footL = new THREE.Vector3(-0.18, 0.05, 0.14);
  private readonly _footR = new THREE.Vector3(0.18, 0.05, -0.14);
  private readonly _kneeL = new THREE.Vector3();
  private readonly _kneeR = new THREE.Vector3();
  private readonly _tmpA = new THREE.Vector3();
  private readonly _tmpB = new THREE.Vector3();
  private readonly _dir = new THREE.Vector3();
  private readonly _up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    // High-contrast satin titanium-slate tech-suit palette (sculpted shading without blowout)
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x8ea3bd,
      emissive: 0x162235,
      emissiveIntensity: 0.14,
      roughness: 0.4,
      metalness: 0.22,
    });
    const limbMat = new THREE.MeshStandardMaterial({
      color: 0x6f84a0,
      emissive: 0x121d2e,
      emissiveIntensity: 0.12,
      roughness: 0.42,
      metalness: 0.24,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x3b4d68,
      emissive: 0x0e1726,
      emissiveIntensity: 0.12,
      roughness: 0.36,
      metalness: 0.38,
    });
    const facePlateMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.22,
      metalness: 0.45,
    });
    this.coreMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.55,
      roughness: 0.2,
    });
    this.visorMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.85,
      roughness: 0.15,
    });

    // Mirror-coded glove glow materials (created early so shoulder collars can reuse them)
    this.leftGloveGlow = new THREE.MeshStandardMaterial({
      color: LEFT_COLOR,
      emissive: LEFT_COLOR,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    });
    this.rightGloveGlow = new THREE.MeshStandardMaterial({
      color: RIGHT_COLOR,
      emissive: RIGHT_COLOR,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    });

    // Dedicated local stage fill light attached to the coach so front face/torso stay crisp in VR & MR
    this.coachLight = new THREE.PointLight(0xf0f9ff, 1.45, 4.2, 1.4);
    this.coachLight.position.set(0, 2.35, 1.35);
    this.root.add(this.coachLight);

    // Soft ground blob shadows beneath torso & boots for strong spatial grounding
    const shadowTex = this.createBlobShadowTexture();
    this.bodyShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.bodyShadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32), this.bodyShadowMat);
    this.bodyShadow.rotation.x = -Math.PI / 2;
    this.bodyShadow.position.y = 0.008;
    this.root.add(this.bodyShadow);

    const bootShadowGeo = new THREE.CircleGeometry(0.11, 20);
    const bootShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    this.bootShadowL = new THREE.Mesh(bootShadowGeo, bootShadowMat);
    this.bootShadowL.rotation.x = -Math.PI / 2;
    this.bootShadowL.scale.set(0.85, 1.35, 1);
    this.bootShadowL.position.set(this._footL.x, 0.009, this._footL.z);

    this.bootShadowR = new THREE.Mesh(bootShadowGeo, bootShadowMat);
    this.bootShadowR.rotation.x = -Math.PI / 2;
    this.bootShadowR.scale.set(0.85, 1.35, 1);
    this.bootShadowR.position.set(this._footR.x, 0.009, this._footR.z);
    this.root.add(this.bootShadowL, this.bootShadowR);

    // Soft radial floor spotlight pool under the coach
    this.stagePoolMat = new THREE.MeshBasicMaterial({
      map: this.createStagePoolTexture(),
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const stagePool = new THREE.Mesh(new THREE.CircleGeometry(0.58, 40), this.stagePoolMat);
    stagePool.rotation.x = -Math.PI / 2;
    stagePool.position.y = 0.01;
    this.root.add(stagePool);

    // Ground holographic ring under the coach
    this.stanceRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    });
    const stanceRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.50, 40),
      this.stanceRingMat
    );
    stanceRing.rotation.x = -Math.PI / 2;
    stanceRing.position.y = 0.012;
    this.root.add(stanceRing);

    // Subtle athletic boots (stance-aware footwork updated every frame)
    const bootGeo = new THREE.CapsuleGeometry(0.055, 0.09, 6, 12);
    bootGeo.rotateX(Math.PI / 2);
    this.bootL = new THREE.Mesh(bootGeo, trimMat);
    this.bootL.position.copy(this._footL);
    this.bootR = new THREE.Mesh(bootGeo, trimMat);
    this.bootR.position.copy(this._footR);
    this.root.add(this.bootL, this.bootR);

    // Legs (dynamically stretched between hips, knees, and boots) + knee joint caps
    const thighGeo = new THREE.CylinderGeometry(0.068, 0.054, 1, 12);
    const shinGeo = new THREE.CylinderGeometry(0.052, 0.042, 1, 12);
    this.leftThigh = new THREE.Mesh(thighGeo, limbMat);
    this.rightThigh = new THREE.Mesh(thighGeo, limbMat);
    this.leftShin = new THREE.Mesh(shinGeo, trimMat);
    this.rightShin = new THREE.Mesh(shinGeo, trimMat);
    const kneeGeo = new THREE.SphereGeometry(0.058, 12, 10);
    this.leftKneeJoint = new THREE.Mesh(kneeGeo, bodyMat);
    this.rightKneeJoint = new THREE.Mesh(kneeGeo, bodyMat);
    this.root.add(
      this.leftThigh,
      this.rightThigh,
      this.leftShin,
      this.rightShin,
      this.leftKneeJoint,
      this.rightKneeJoint
    );

    // Hips & Torso Pivot
    this.hips.position.set(0, 0.90, 0);
    this.root.add(this.hips);

    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.135, 0.14, 16), trimMat);
    pelvis.scale.set(1.1, 1, 0.78);
    this.hips.add(pelvis);

    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.014, 8, 24), this.coreMat);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.1, 0.8, 1);
    belt.position.y = 0.055;
    this.hips.add(belt);

    this.torsoPivot.position.set(0, 0.06, 0);
    this.hips.add(this.torsoPivot);

    // Athletic V-taper chest
    const chestGeo = new THREE.CylinderGeometry(0.205, 0.138, 0.44, 18);
    const chest = new THREE.Mesh(chestGeo, bodyMat);
    chest.scale.set(1.12, 1, 0.74);
    chest.position.y = 0.24;
    this.torsoPivot.add(chest);

    // Glowing sternum emblem & flanking athletic V-stripes
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.058, 0), this.coreMat);
    core.scale.set(0.95, 1.35, 0.45);
    core.position.set(0, 0.27, 0.145);
    this.torsoPivot.add(core);

    const stripeGeo = new THREE.BoxGeometry(0.022, 0.24, 0.02);
    const stripeL = new THREE.Mesh(stripeGeo, this.coreMat);
    stripeL.position.set(-0.095, 0.27, 0.125);
    stripeL.rotation.z = 0.24;
    stripeL.rotation.x = -0.14;
    const stripeR = new THREE.Mesh(stripeGeo, this.coreMat);
    stripeR.position.set(0.095, 0.27, 0.125);
    stripeR.rotation.z = -0.24;
    stripeR.rotation.x = -0.14;
    this.torsoPivot.add(stripeL, stripeR);

    // Shoulder pauldrons with mirror-coded glowing collars
    const pauldronGeo = new THREE.SphereGeometry(0.072, 14, 12);
    const pL = new THREE.Mesh(pauldronGeo, trimMat);
    pL.position.copy(this._shoulderL);
    const pR = new THREE.Mesh(pauldronGeo, trimMat);
    pR.position.copy(this._shoulderR);

    const shoulderRingGeo = new THREE.TorusGeometry(0.074, 0.008, 8, 20);
    const ringL = new THREE.Mesh(shoulderRingGeo, this.leftGloveGlow);
    ringL.position.copy(this._shoulderL);
    ringL.rotation.y = Math.PI / 2;
    ringL.rotation.x = 0.22;
    const ringR = new THREE.Mesh(shoulderRingGeo, this.rightGloveGlow);
    ringR.position.copy(this._shoulderR);
    ringR.rotation.y = Math.PI / 2;
    ringR.rotation.x = -0.22;
    this.torsoPivot.add(pL, pR, ringL, ringR);

    // Head helmet shell with recessed dark faceplate and glowing headband visor
    this.headPivot.position.set(0, 0.56, 0.01);
    this.torsoPivot.add(this.headPivot);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.09, 12), trimMat);
    neck.position.y = -0.06;
    this.headPivot.add(neck);

    const headGeo = new THREE.SphereGeometry(0.115, 20, 16);
    headGeo.scale(0.92, 1.08, 0.96);
    const headMesh = new THREE.Mesh(headGeo, bodyMat);
    this.headPivot.add(headMesh);

    const facePlateGeo = new THREE.SphereGeometry(0.102, 16, 12);
    facePlateGeo.scale(0.86, 0.62, 0.55);
    const facePlate = new THREE.Mesh(facePlateGeo, facePlateMat);
    facePlate.position.set(0, 0.015, 0.058);
    this.headPivot.add(facePlate);

    const visor = new THREE.Mesh(
      new THREE.TorusGeometry(0.098, 0.016, 10, 26, Math.PI * 0.85),
      this.visorMat
    );
    visor.position.set(0, 0.025, 0.032);
    visor.rotation.x = Math.PI * 0.5;
    visor.rotation.z = Math.PI * 0.075;
    this.headPivot.add(visor);

    // Arms (positioned dynamically in torsoPivot space) + elbow joint caps
    const upperArmGeo = new THREE.CylinderGeometry(0.05, 0.044, 1, 12);
    const foreArmGeo = new THREE.CylinderGeometry(0.044, 0.038, 1, 12);
    this.leftUpperArm = new THREE.Mesh(upperArmGeo, limbMat);
    this.leftForeArm = new THREE.Mesh(foreArmGeo, trimMat);
    this.rightUpperArm = new THREE.Mesh(upperArmGeo, limbMat);
    this.rightForeArm = new THREE.Mesh(foreArmGeo, trimMat);
    const elbowGeo = new THREE.SphereGeometry(0.048, 12, 10);
    this.leftElbowJoint = new THREE.Mesh(elbowGeo, bodyMat);
    this.rightElbowJoint = new THREE.Mesh(elbowGeo, bodyMat);
    this.torsoPivot.add(
      this.leftUpperArm,
      this.leftForeArm,
      this.rightUpperArm,
      this.rightForeArm,
      this.leftElbowJoint,
      this.rightElbowJoint
    );

    // Mirror-coded boxing gloves (viewer-left = Cyan, viewer-right = Orange) + motion trails
    const builtL = this.buildGlove(LEFT_COLOR, this.leftGloveGlow);
    const builtR = this.buildGlove(RIGHT_COLOR, this.rightGloveGlow);
    this.leftGlove = builtL.group;
    this.leftGloveShell = builtL.shell;
    this.rightGlove = builtR.group;
    this.rightGloveShell = builtR.shell;

    // Focus mitts attached to gloves for Interactive Coach Mitt Drills
    this.leftMitt = this.buildFocusMitt('left');
    this.rightMitt = this.buildFocusMitt('right');
    this.leftGlove.add(this.leftMitt.group);
    this.rightGlove.add(this.rightMitt.group);

    this.leftTrail = new GloveTrail(LEFT_COLOR);
    this.rightTrail = new GloveTrail(RIGHT_COLOR);
    this.torsoPivot.add(this.leftGlove, this.rightGlove, this.leftTrail.mesh, this.rightTrail.mesh);

    // Telegraphed Counter-Swing rig (horizontal duck noodle bar + slip lane beam + badge)
    this.duckBarMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.9,
      transparent: true,
      opacity: 0.85,
      roughness: 0.25,
    });
    const duckBarGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.96, 18);
    duckBarGeo.rotateZ(Math.PI / 2);
    const duckBar = new THREE.Mesh(duckBarGeo, this.duckBarMat);
    this.duckBarGroup.add(duckBar);

    this.duckHaloMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const duckHaloGeo = new THREE.CylinderGeometry(0.09, 0.09, 1.0, 18);
    duckHaloGeo.rotateZ(Math.PI / 2);
    this.duckBarGroup.add(new THREE.Mesh(duckHaloGeo, this.duckHaloMat));
    this.duckBarGroup.visible = false;
    this.counterSwingGroup.add(this.duckBarGroup);

    const slipBeamGeo = new THREE.BoxGeometry(0.56, 0.56, 0.92);
    this.slipBeamMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.34,
      roughness: 0.22,
      depthWrite: false,
    });
    const slipBeamMesh = new THREE.Mesh(slipBeamGeo, this.slipBeamMat);
    this.slipBeamGroup.add(slipBeamMesh);
    this.slipEdgesMat = new THREE.LineBasicMaterial({ color: 0xfbbf24 });
    this.slipBeamGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(slipBeamGeo), this.slipEdgesMat));
    this.slipBeamGroup.visible = false;
    this.counterSwingGroup.add(this.slipBeamGroup);

    this.swingBadgeMat = new THREE.SpriteMaterial({
      transparent: true,
      depthTest: false,
    });
    this.swingBadgeSprite = new THREE.Sprite(this.swingBadgeMat);
    this.swingBadgeSprite.scale.set(0.68, 0.17, 1);
    this.counterSwingGroup.add(this.swingBadgeSprite);

    this.counterSwingGroup.visible = false;
    this.torsoPivot.add(this.counterSwingGroup);

    this.root.position.copy(this.targetPos);
    this.root.rotation.y = this.targetRotY;
    scene.add(this.root);
  }

  private createBlobShadowTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cx, 4, cx, cx, cx);
    grad.addColorStop(0, 'rgba(4, 8, 18, 0.62)');
    grad.addColorStop(0.5, 'rgba(4, 8, 18, 0.24)');
    grad.addColorStop(1, 'rgba(4, 8, 18, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createStagePoolTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const cx = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cx, 8, cx, cx, cx);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.35)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildGlove(
    colorHex: number,
    glowMat: THREE.MeshStandardMaterial
  ): { group: THREE.Group; shell: THREE.Mesh } {
    const g = new THREE.Group();
    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.088, 18, 14),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.28,
        roughness: 0.28,
        metalness: 0.18,
      })
    );
    shell.scale.set(0.95, 0.88, 1.16);
    g.add(shell);

    const band = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.011, 8, 20), glowMat);
    band.position.z = -0.055;
    g.add(band);

    const cuff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.052, 0.08, 14),
      new THREE.MeshStandardMaterial({ color: 0x3b4d68, roughness: 0.4 })
    );
    cuff.rotation.x = Math.PI / 2;
    cuff.position.z = -0.082;
    g.add(cuff);
    return { group: g, shell };
  }

  private buildFocusMitt(side: HandSide): FocusMittRig {
    const group = new THREE.Group();
    const padPivot = new THREE.Group();
    const padRadius = 0.136;
    const baseColor = side === 'left' ? LEFT_COLOR : RIGHT_COLOR;

    const padGeo = new THREE.CylinderGeometry(padRadius, padRadius * 1.07, 0.062, 28);
    padGeo.rotateX(Math.PI / 2);

    const rimMat = new THREE.MeshStandardMaterial({
      color: baseColor,
      emissive: baseColor,
      emissiveIntensity: 0.25,
      roughness: 0.34,
      metalness: 0.2,
    });
    const padBody = new THREE.Mesh(padGeo, rimMat);
    padPivot.add(padBody);

    const initKey = `${side}-straight-std-vis`;
    const faceMat = new THREE.MeshBasicMaterial({
      map: this.getMittFaceTexture(side, 'straight', false, false),
      toneMapped: false,
    });
    const faceMesh = new THREE.Mesh(new THREE.CircleGeometry(padRadius * 0.92, 28), faceMat);
    faceMesh.position.z = 0.034;
    padPivot.add(faceMesh);

    const crown = new THREE.Mesh(
      new THREE.TorusGeometry(padRadius * 1.13, 0.011, 10, 32),
      new THREE.MeshBasicMaterial({ color: POWER_COLOR })
    );
    crown.visible = false;
    padPivot.add(crown);

    const timingMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    const timingRing = new THREE.Mesh(
      new THREE.RingGeometry(padRadius * 1.03, padRadius * 1.12, 32),
      timingMat
    );
    timingRing.position.z = 0.038;
    timingRing.visible = false;
    padPivot.add(timingRing);

    const arrowMat = new THREE.MeshBasicMaterial({ color: baseColor });
    const sign = side === 'left' ? -1 : 1;
    const hookArrow = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.1, 12), arrowMat);
    hookArrow.position.set(sign * 0.165, 0, 0.075);
    hookArrow.rotation.z = sign * (Math.PI / 2);
    hookArrow.visible = false;

    const upperArrow = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 12), arrowMat);
    upperArrow.position.set(0, -0.175, 0.068);
    upperArrow.visible = false;

    group.add(padPivot, hookArrow, upperArrow);
    group.position.set(0, 0, 0.02);
    group.visible = false;

    return {
      group,
      padPivot,
      padBody,
      rimMat,
      faceMat,
      crown,
      timingRing,
      timingMat,
      hookArrow,
      upperArrow,
      arrowMat,
      lastKey: initKey,
    };
  }

  private getMittFaceTexture(
    side: HandSide,
    punchType: PunchType,
    power: boolean,
    blindNeutral: boolean
  ): THREE.CanvasTexture {
    const key = `${side}-${punchType}-${power ? 'pwr' : 'std'}-${blindNeutral ? 'blind' : 'vis'}`;
    const cached = this.mittFaceCache.get(key);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    const accent = blindNeutral ? '#cbd5e1' : side === 'left' ? '#0ea5e9' : '#f97316';
    const lightAccent = blindNeutral ? '#e2e8f0' : side === 'left' ? '#7dd3fc' : '#fdba74';

    ctx.fillStyle = blindNeutral ? '#1e293b' : '#0f172a';
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = power ? '#eab308' : accent;
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(128, 128, 110, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = lightAccent;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(128, 128, 64, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (blindNeutral || punchType === 'straight') {
      ctx.beginPath();
      ctx.arc(128, 128, 22, 0, Math.PI * 2);
      ctx.fill();
    } else if (punchType === 'hook') {
      const dir = side === 'left' ? 1 : -1;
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

    if (!blindNeutral) {
      ctx.font = '800 28px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = power ? '#fde047' : lightAccent;
      ctx.fillText(side === 'left' ? 'L' : 'R', 128, 52);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.mittFaceCache.set(key, tex);
    return tex;
  }

  private getSwingBadgeTexture(obstacleType: ObstacleType): THREE.CanvasTexture {
    const cached = this.swingBadgeCache.get(obstacleType);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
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
    this.swingBadgeCache.set(obstacleType, tex);
    return tex;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.root.visible = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setStance(southpaw: boolean): void {
    this.southpaw = southpaw;
  }

  /**
   * Moves the coach smoothly between side-ring (clear of oncoming pads),
   * center-ring (for Coaching Drill demonstrations & lobby stance), and
   * close sparring 'mitts' range for Live Coach Mitt Drills.
   */
  public setPlacement(
    mode: 'side' | 'center' | 'mitts',
    calibratedHeight: number,
    centerX = 0,
    centerZ = 0
  ): void {
    this.targetScale = THREE.MathUtils.clamp(calibratedHeight / 1.68, 0.82, 1.18);
    if (mode === 'mitts') {
      this.targetPos.set(centerX, 0, centerZ - 1.34 * this.targetScale);
      this.targetRotY = 0;
      this.stanceRingMat.opacity = 0.56;
      this.stagePoolMat.opacity = 0.36;
    } else if (mode === 'center') {
      this.targetPos.set(0, 0, -2.18);
      this.targetRotY = 0;
      this.stanceRingMat.opacity = 0.62;
      this.stagePoolMat.opacity = 0.42;
    } else {
      this.targetPos.set(1.42, 0, -2.85);
      this.targetRotY = -0.42;
      this.stanceRingMat.opacity = 0.36;
      this.stagePoolMat.opacity = 0.24;
    }
    this.leftTrail.reset();
    this.rightTrail.reset();
  }

  public setMittMode(enabled: boolean): void {
    this.mittMode = enabled;
    this.leftMitt.group.visible = enabled;
    this.rightMitt.group.visible = enabled;
    this.leftGloveShell.visible = !enabled;
    this.rightGloveShell.visible = !enabled;
    if (!enabled) {
      this.activeMittHold = null;
      this.activeCounterSwing = null;
      this.counterSwingGroup.visible = false;
      this.mittRecoilL.set(0, 0, 0);
      this.mittRecoilR.set(0, 0, 0);
      this.torsoRecoilYaw = 0;
    } else {
      this.activeDemo = null;
      this._targetGloveL.copy(this._glovePosL);
      this._targetGloveR.copy(this._glovePosR);
    }
    this.leftTrail.reset();
    this.rightTrail.reset();
  }

  public setMittHold(state: CoachMittHoldState | null): void {
    this.activeMittHold = state;
    if (state) {
      this.activeCounterSwing = null;
    }
  }

  public setCounterSwing(state: CoachCounterSwingState | null): void {
    this.activeCounterSwing = state;
    if (state) {
      this.activeMittHold = null;
    }
  }

  public clearCounterSwing(): void {
    this.activeCounterSwing = null;
    this.counterSwingGroup.visible = false;
  }

  public triggerMittImpact(side: HandSide, speedMps: number, punchType: PunchType): void {
    const scale = THREE.MathUtils.clamp(speedMps / 5.5, 0.45, 1.35);
    const recoil = side === 'left' ? this.mittRecoilL : this.mittRecoilR;
    const sign = side === 'left' ? -1 : 1;
    if (punchType === 'hook') {
      recoil.set(-sign * 0.14 * scale, 0.02 * scale, -0.09 * scale);
      this.torsoRecoilYaw = -sign * 0.16 * scale;
    } else if (punchType === 'uppercut') {
      recoil.set(0, 0.16 * scale, -0.08 * scale);
      this.torsoRecoilYaw = -sign * 0.08 * scale;
    } else {
      recoil.set(sign * 0.02 * scale, 0.02 * scale, -0.17 * scale);
      this.torsoRecoilYaw = -sign * 0.14 * scale;
    }
  }

  public getMittWorldPosition(side: HandSide, out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    const mitt = side === 'left' ? this.leftMitt : this.rightMitt;
    return mitt.padBody.getWorldPosition(out);
  }

  private applyMittVisual(
    side: HandSide,
    mitt: FocusMittRig,
    hold: CoachMittHoldState | null
  ): void {
    const active = hold !== null && hold.hand === side;
    const sign = side === 'left' ? -1 : 1;
    const baseColor = side === 'left' ? LEFT_COLOR : RIGHT_COLOR;

    if (!active || !hold) {
      mitt.padPivot.rotation.set(0, 0, 0);
      mitt.group.scale.setScalar(0.86);
      mitt.crown.visible = false;
      mitt.timingRing.visible = false;
      mitt.hookArrow.visible = false;
      mitt.upperArrow.visible = false;
      mitt.rimMat.color.setHex(0x475569);
      mitt.rimMat.emissive.setHex(0x1e293b);
      mitt.rimMat.emissiveIntensity = 0.14;
      const idleKey = `${side}-straight-std-blind`;
      if (mitt.lastKey !== idleKey) {
        mitt.faceMat.map = this.getMittFaceTexture(side, 'straight', false, true);
        mitt.faceMat.needsUpdate = true;
        mitt.lastKey = idleKey;
      }
      return;
    }

    const key = `${side}-${hold.punchType}-${hold.power ? 'pwr' : 'std'}-${hold.blindNeutral ? 'blind' : 'vis'}`;
    if (mitt.lastKey !== key) {
      mitt.faceMat.map = this.getMittFaceTexture(side, hold.punchType, hold.power, hold.blindNeutral);
      mitt.faceMat.needsUpdate = true;
      mitt.lastKey = key;
    }

    if (hold.punchType === 'hook') {
      mitt.padPivot.rotation.set(0, sign * 1.05, 0);
    } else if (hold.punchType === 'uppercut') {
      mitt.padPivot.rotation.set(0.96, 0, 0);
    } else {
      mitt.padPivot.rotation.set(0, 0, 0);
    }

    const popScale = (hold.power ? 1.12 : 1.0) * (0.9 + 0.1 * THREE.MathUtils.clamp(hold.transitionFrac, 0, 1));
    mitt.group.scale.setScalar(popScale);

    const rimHex = hold.power ? POWER_COLOR : hold.blindNeutral ? 0x64748b : baseColor;
    mitt.rimMat.color.setHex(rimHex);
    mitt.rimMat.emissive.setHex(rimHex);
    mitt.rimMat.emissiveIntensity = hold.power ? 0.72 : hold.blindNeutral ? 0.2 : 0.48;

    mitt.crown.visible = hold.power;
    mitt.timingRing.visible = true;
    const tFrac = THREE.MathUtils.clamp(hold.timerFrac, 0, 1);
    mitt.timingRing.scale.setScalar(1.0 + tFrac * 0.75);
    mitt.timingMat.color.setHex(hold.power ? POWER_COLOR : tFrac < 0.25 ? 0xf87171 : 0xf8fafc);
    mitt.timingMat.opacity = 0.55 + (1 - tFrac) * 0.35;

    const showArrow = !hold.blindNeutral;
    mitt.arrowMat.color.setHex(hold.power ? POWER_COLOR : baseColor);
    mitt.hookArrow.visible = showArrow && hold.punchType === 'hook';
    mitt.upperArrow.visible = showArrow && hold.punchType === 'uppercut';
  }

  public playDemo(move: CoachDemoMove, slowMode = false): void {
    if (move === 'idle') {
      this.activeDemo = null;
      this.leftTrail.reset();
      this.rightTrail.reset();
      return;
    }
    const baseDur =
      move === 'duck' ? 1.15 : move === 'slip-left' || move === 'slip-right' ? 0.95 : 0.62;
    this.activeDemo = {
      move,
      elapsed: 0,
      duration: slowMode ? baseDur * 1.65 : baseDur,
      slowMode,
    };
  }

  public triggerCelebration(kind: 'streak' | 'victory'): void {
    this.celebration = {
      kind,
      elapsed: 0,
      duration: kind === 'victory' ? 2.5 : 0.95,
    };
    if (kind === 'victory') {
      this.activeDemo = null;
    }
  }

  public setHighlightColor(hex: number): void {
    this.baseHighlightHex = hex;
    this.applyHighlightHex(hex);
  }

  private applyHighlightHex(hex: number): void {
    this.coreMat.emissive.setHex(hex);
    this.coreMat.color.setHex(hex);
    this.visorMat.emissive.setHex(hex);
    this.stanceRingMat.color.setHex(hex);
    this.stagePoolMat.color.setHex(hex);
  }

  public update(dt: number, nowSec: number, beatPhase: number): void {
    if (!this.enabled) return;

    // Smooth placement & scale lerp
    const smooth = 1 - Math.exp(-6.5 * dt);
    this.root.position.lerp(this.targetPos, smooth);
    this.root.rotation.y = THREE.MathUtils.lerp(this.root.rotation.y, this.targetRotY, smooth);
    const s = THREE.MathUtils.lerp(this.root.scale.x, this.targetScale, smooth);
    this.root.scale.setScalar(s);

    // Smooth stance footwork blend (Orthodox <-> Southpaw)
    const stanceTarget = this.southpaw ? 1 : 0;
    this.stanceBlend = THREE.MathUtils.lerp(this.stanceBlend, stanceTarget, 1 - Math.exp(-8 * dt));
    this._footL.z = THREE.MathUtils.lerp(0.14, -0.14, this.stanceBlend);
    this._footR.z = THREE.MathUtils.lerp(-0.14, 0.14, this.stanceBlend);
    this.bootL.position.copy(this._footL);
    this.bootR.position.copy(this._footR);
    this.bootL.rotation.y = THREE.MathUtils.lerp(0.16, -0.08, this.stanceBlend);
    this.bootR.rotation.y = THREE.MathUtils.lerp(0.08, -0.16, this.stanceBlend);
    this.bootShadowL.position.set(this._footL.x, 0.009, this._footL.z);
    this.bootShadowR.position.set(this._footR.x, 0.009, this._footR.z);

    // Subtle rhythmic boxer bounce on the beat & natural stance guard yaw
    const bounce = Math.sin(beatPhase * Math.PI * 2) * (this.mittMode ? 0.012 : 0.022);
    const stanceYaw = THREE.MathUtils.lerp(0.1, -0.1, this.stanceBlend);
    let hipY = 0.9 + bounce;
    let hipX = 0;
    let torsoYaw = this.mittMode ? 0 : stanceYaw + Math.sin(nowSec * 1.6) * 0.05;
    let torsoLeanZ = 0;
    let torsoLeanX = 0.06;

    // Default mirror-guard glove positions (lead hand slightly forward)
    const bobL = Math.sin(nowSec * 3.4) * 0.015;
    const bobR = Math.sin(nowSec * 3.4 + 1.3) * 0.015;
    const leadZOffsetL = THREE.MathUtils.lerp(0.04, -0.02, this.stanceBlend);
    const leadZOffsetR = THREE.MathUtils.lerp(-0.02, 0.04, this.stanceBlend);
    let glowL = 0.65;
    let glowR = 0.65;

    if (this.mittMode) {
      const recDecay = Math.exp(-13 * dt);
      this.mittRecoilL.multiplyScalar(recDecay);
      this.mittRecoilR.multiplyScalar(recDecay);
      this.torsoRecoilYaw *= Math.exp(-10 * dt);

      this._targetGloveL.set(-0.24, 0.42 + bobL, 0.26);
      this._targetGloveR.set(0.24, 0.42 + bobR, 0.26);

      if (this.activeCounterSwing) {
        const cs = this.activeCounterSwing;
        const p = THREE.MathUtils.clamp(cs.progress, 0, 1);
        this.counterSwingGroup.visible = true;

        const mainHex = cs.clipped ? 0xef4444 : cs.playerCleared ? 0x10b981 : 0xf59e0b;
        const emissiveHex = cs.clipped ? 0xb91c1c : cs.playerCleared ? 0x059669 : 0xd97706;
        const accentHex = cs.clipped ? 0xf87171 : cs.playerCleared ? 0x34d399 : 0xfbbf24;

        if (this.lastSwingBadgeType !== cs.obstacleType) {
          this.swingBadgeMat.map = this.getSwingBadgeTexture(cs.obstacleType);
          this.swingBadgeMat.needsUpdate = true;
          this.lastSwingBadgeType = cs.obstacleType;
        }
        this.swingBadgeMat.color.setHex(cs.clipped ? 0xfca5a5 : cs.playerCleared ? 0xa7f3d0 : 0xffffff);

        if (cs.obstacleType === 'duck') {
          this.duckBarGroup.visible = true;
          this.slipBeamGroup.visible = false;
          this.duckBarMat.color.setHex(mainHex);
          this.duckBarMat.emissive.setHex(emissiveHex);
          this.duckHaloMat.color.setHex(accentHex);

          if (p < 0.48) {
            const wp = p / 0.48;
            const pulse = 0.22 + Math.sin(wp * Math.PI * 3) * 0.08;
            this.duckHaloMat.opacity = pulse;
            this._targetGloveR.set(0.58, 0.54, 0.35 + wp * 0.08);
            torsoYaw = 0.25 * wp;
            this.duckBarGroup.position.set(0.24 * (1 - wp), 0.58, 0.42 + wp * 0.22);
          } else {
            const sp = Math.min(1, (p - 0.48) / 0.37);
            this.duckHaloMat.opacity = 0.34;
            this._targetGloveR.set(0.58 - sp * 1.16, 0.54, 0.84);
            torsoYaw = 0.25 - sp * 0.65;
            this.duckBarGroup.position.set(0, 0.54, 0.84);
          }
          this.swingBadgeSprite.position.set(0, 0.78, 0.80);
          glowR = 1.65;
        } else {
          this.duckBarGroup.visible = false;
          this.slipBeamGroup.visible = true;
          this.slipBeamMat.color.setHex(mainHex);
          this.slipBeamMat.emissive.setHex(emissiveHex);
          this.slipEdgesMat.color.setHex(accentHex);

          const blockSign = cs.obstacleType === 'slip-left' ? 1 : -1;
          const activeHand = blockSign === 1 ? this._targetGloveR : this._targetGloveL;
          if (p < 0.48) {
            const wp = p / 0.48;
            activeHand.set(blockSign * 0.14, 0.52, 0.32 - wp * 0.08);
            torsoYaw = blockSign * 0.22 * wp;
            this.slipBeamMat.opacity = 0.2 + wp * 0.14;
            this.slipBeamGroup.position.set(blockSign * 0.23, 0.50, 0.46 + wp * 0.14);
          } else {
            const sp = Math.min(1, (p - 0.48) / 0.30);
            activeHand.set(blockSign * 0.14, 0.52, 0.24 + sp * 0.68);
            torsoYaw = blockSign * (0.22 - sp * 0.48);
            this.slipBeamMat.opacity = 0.42;
            this.slipBeamGroup.position.set(blockSign * 0.23, 0.50, 0.56 + sp * 0.28);
          }
          this.swingBadgeSprite.position.set(blockSign * 0.23, 0.88, 0.72);
          if (blockSign === 1) glowR = 1.65;
          else glowL = 1.65;
        }

        this.applyMittVisual('left', this.leftMitt, null);
        this.applyMittVisual('right', this.rightMitt, null);
      } else {
        this.counterSwingGroup.visible = false;
        const hold = this.activeMittHold;
        if (hold) {
          const isLeft = hold.hand === 'left';
          const sign = isLeft ? -1 : 1;
          const target = isLeft ? this._targetGloveL : this._targetGloveR;
          if (hold.punchType === 'hook') {
            target.set(
              sign * (hold.tier === 'head' ? 0.39 : 0.35),
              hold.tier === 'head' ? 0.53 : 0.29,
              hold.tier === 'head' ? 0.60 : 0.58
            );
          } else if (hold.punchType === 'uppercut') {
            target.set(sign * 0.20, hold.tier === 'head' ? 0.48 : 0.29, 0.60);
          } else {
            target.set(
              sign * (hold.tier === 'head' ? 0.20 : 0.19),
              hold.tier === 'head' ? 0.54 : 0.28,
              hold.tier === 'head' ? 0.62 : 0.60
            );
          }
          torsoYaw = -sign * 0.12 + this.torsoRecoilYaw;
          if (isLeft) glowL = hold.power ? 1.7 : 1.15;
          else glowR = hold.power ? 1.7 : 1.15;
        } else {
          torsoYaw = this.torsoRecoilYaw;
        }

        this.applyMittVisual('left', this.leftMitt, hold);
        this.applyMittVisual('right', this.rightMitt, hold);
      }

      const handLerp = 1 - Math.exp(-(this.activeCounterSwing ? 16 : 22) * dt);
      this._glovePosL.lerp(this._targetGloveL, handLerp).add(this.mittRecoilL);
      this._glovePosR.lerp(this._targetGloveR, handLerp).add(this.mittRecoilR);
    } else {
      this.counterSwingGroup.visible = false;
      this._glovePosL.set(-0.22, 0.44 + bobL, 0.28 + leadZOffsetL);
      this._glovePosR.set(0.22, 0.44 + bobR, 0.28 + leadZOffsetR);
    }

    if (!this.mittMode && this.activeDemo) {
      this.activeDemo.elapsed += dt;
      const t = Math.min(1, this.activeDemo.elapsed / this.activeDemo.duration);
      // Fast snap out, slight hold in slow demo mode, crisp return
      const curve = this.activeDemo.slowMode
        ? t < 0.36
          ? Math.sin((t / 0.36) * (Math.PI / 2))
          : t < 0.68
            ? 1
            : Math.cos(((t - 0.68) / 0.32) * (Math.PI / 2))
        : Math.sin(t * Math.PI);

      switch (this.activeDemo.move) {
        case 'jab':
          this._glovePosL.set(-0.14, 0.47, 0.28 + curve * 0.56);
          torsoYaw = curve * 0.32;
          glowL = 0.75 + curve * 2.1;
          break;
        case 'cross':
          this._glovePosR.set(0.14, 0.47, 0.28 + curve * 0.60);
          torsoYaw = -curve * 0.40;
          torsoLeanX = 0.06 + curve * 0.08;
          glowR = 0.75 + curve * 2.1;
          break;
        case 'left-hook': {
          // Sweep wide from viewer-left across the center
          const arc = curve;
          this._glovePosL.set(-0.56 + arc * 0.66, 0.45, 0.22 + Math.sin(arc * Math.PI) * 0.34);
          torsoYaw = -0.22 + arc * 0.62;
          glowL = 0.75 + curve * 2.2;
          break;
        }
        case 'right-hook': {
          const arc = curve;
          this._glovePosR.set(0.56 - arc * 0.66, 0.45, 0.22 + Math.sin(arc * Math.PI) * 0.34);
          torsoYaw = 0.22 - arc * 0.62;
          glowR = 0.75 + curve * 2.2;
          break;
        }
        case 'left-upper':
          this._glovePosL.set(-0.16, 0.14 + curve * 0.48, 0.30 + curve * 0.22);
          hipY -= Math.sin(t * Math.PI) * 0.06;
          torsoYaw = curve * 0.28;
          glowL = 0.75 + curve * 2.2;
          break;
        case 'right-upper':
          this._glovePosR.set(0.16, 0.14 + curve * 0.48, 0.30 + curve * 0.22);
          hipY -= Math.sin(t * Math.PI) * 0.06;
          torsoYaw = -curve * 0.28;
          glowR = 0.75 + curve * 2.2;
          break;
        case 'duck':
          hipY = 0.9 - curve * 0.34;
          torsoLeanX = 0.08 + curve * 0.22;
          this._glovePosL.y = 0.48;
          this._glovePosR.y = 0.48;
          glowL = 0.75 + curve * 1.1;
          glowR = 0.75 + curve * 1.1;
          break;
        case 'slip-left':
          hipX = -curve * 0.24;
          torsoLeanZ = curve * 0.28;
          glowL = 0.75 + curve * 1.0;
          break;
        case 'slip-right':
          hipX = curve * 0.24;
          torsoLeanZ = -curve * 0.28;
          glowR = 0.75 + curve * 1.0;
          break;
      }

      if (t >= 1) {
        this.activeDemo = null;
      }
    }

    // Milestone / round-end celebration overlay
    if (this.celebration) {
      this.celebration.elapsed += dt;
      const t = Math.min(1, this.celebration.elapsed / this.celebration.duration);
      const cycles = this.celebration.kind === 'victory' ? 4 : 2;
      const hop = Math.abs(Math.sin(t * Math.PI * cycles));
      hipY += hop * 0.055;
      this.applyHighlightHex(POWER_COLOR);

      if (!this.mittMode && (this.celebration.kind === 'victory' || !this.activeDemo)) {
        const pump = Math.sin(t * Math.PI * cycles * 2) * 0.08;
        this._glovePosL.set(-0.28, 0.72 + pump, 0.16);
        this._glovePosR.set(0.28, 0.72 + pump, 0.16);
        torsoLeanX = -0.06;
        glowL = 1.8;
        glowR = 1.8;
      }

      if (this.celebration.elapsed >= this.celebration.duration) {
        this.celebration = null;
        this.applyHighlightHex(this.baseHighlightHex);
      }
    }

    // Apply torso & hip transforms
    this.hips.position.set(hipX, hipY, 0);
    this.torsoPivot.rotation.set(torsoLeanX, torsoYaw, torsoLeanZ);
    this.headPivot.rotation.set(-torsoLeanX * 0.5, -torsoYaw * 0.45, -torsoLeanZ * 0.4);

    // Update body ground blob shadow (tracks lateral slip & squat depth)
    const squatFactor = Math.max(0, 0.9 - hipY);
    this.bodyShadow.position.x = hipX;
    this.bodyShadow.scale.setScalar(1 + squatFactor * 0.25);
    this.bodyShadowMat.opacity = THREE.MathUtils.clamp(0.72 + squatFactor * 0.35, 0.58, 0.88);

    // Position gloves & update punch-trail ribbons
    this.leftGlove.position.copy(this._glovePosL);
    this.rightGlove.position.copy(this._glovePosR);
    this.leftGlove.rotation.set(0, 0, 0);
    this.rightGlove.rotation.set(0, 0, 0);

    this.leftGloveGlow.emissiveIntensity = glowL;
    this.rightGloveGlow.emissiveIntensity = glowR;

    this.leftTrail.update(this._glovePosL, dt);
    this.rightTrail.update(this._glovePosR, dt);

    // Solve clean bent-elbow positions for both arms
    this._elbowL.set(
      (this._shoulderL.x + this._glovePosL.x) * 0.5 - 0.09,
      (this._shoulderL.y + this._glovePosL.y) * 0.5 - 0.14,
      (this._shoulderL.z + this._glovePosL.z) * 0.5 - 0.04
    );
    this._elbowR.set(
      (this._shoulderR.x + this._glovePosR.x) * 0.5 + 0.09,
      (this._shoulderR.y + this._glovePosR.y) * 0.5 - 0.14,
      (this._shoulderR.z + this._glovePosR.z) * 0.5 - 0.04
    );

    this.leftElbowJoint.position.copy(this._elbowL);
    this.rightElbowJoint.position.copy(this._elbowR);

    this.orientSegment(this.leftUpperArm, this._shoulderL, this._elbowL);
    this.orientSegment(this.leftForeArm, this._elbowL, this._glovePosL);
    this.orientSegment(this.rightUpperArm, this._shoulderR, this._elbowR);
    this.orientSegment(this.rightForeArm, this._elbowR, this._glovePosR);

    // Solve athletic bent-knee positions for legs in root space
    const hipWorldL = this._tmpA.copy(this._hipL).add(this.hips.position);
    const hipWorldR = this._tmpB.copy(this._hipR).add(this.hips.position);
    const squatBend = Math.max(0, 0.9 - hipY) * 0.72;

    this._kneeL.set(
      (hipWorldL.x + this._footL.x) * 0.5 - 0.03,
      (hipWorldL.y + this._footL.y) * 0.5 + 0.02,
      (hipWorldL.z + this._footL.z) * 0.5 + 0.09 + squatBend
    );
    this._kneeR.set(
      (hipWorldR.x + this._footR.x) * 0.5 + 0.03,
      (hipWorldR.y + this._footR.y) * 0.5 + 0.02,
      (hipWorldR.z + this._footR.z) * 0.5 + 0.08 + squatBend
    );

    this.leftKneeJoint.position.copy(this._kneeL);
    this.rightKneeJoint.position.copy(this._kneeR);

    this.orientSegment(this.leftThigh, hipWorldL, this._kneeL);
    this.orientSegment(this.leftShin, this._kneeL, this._footL);
    this.orientSegment(this.rightThigh, hipWorldR, this._kneeR);
    this.orientSegment(this.rightShin, this._kneeR, this._footR);
  }

  private orientSegment(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3): void {
    const dir = this._dir.subVectors(end, start);
    const len = Math.max(0.05, dir.length());
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.scale.set(1, len, 1);
    dir.normalize();
    mesh.quaternion.setFromUnitVectors(this._up, dir);
  }
}
