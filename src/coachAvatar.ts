import * as THREE from 'three';
import { LEFT_COLOR, POWER_COLOR, RIGHT_COLOR } from './arena';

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
    this.leftGlove = this.buildGlove(LEFT_COLOR, this.leftGloveGlow);
    this.rightGlove = this.buildGlove(RIGHT_COLOR, this.rightGloveGlow);
    this.leftTrail = new GloveTrail(LEFT_COLOR);
    this.rightTrail = new GloveTrail(RIGHT_COLOR);
    this.torsoPivot.add(this.leftGlove, this.rightGlove, this.leftTrail.mesh, this.rightTrail.mesh);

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

  private buildGlove(colorHex: number, glowMat: THREE.MeshStandardMaterial): THREE.Group {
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
    return g;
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
   * Moves the coach smoothly between side-ring (clear of oncoming pads) and
   * center-ring (for Coaching Drill demonstrations & lobby stance).
   */
  public setPlacement(mode: 'side' | 'center', calibratedHeight: number): void {
    this.targetScale = THREE.MathUtils.clamp(calibratedHeight / 1.68, 0.82, 1.18);
    if (mode === 'center') {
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
    const bounce = Math.sin(beatPhase * Math.PI * 2) * 0.022;
    const stanceYaw = THREE.MathUtils.lerp(0.1, -0.1, this.stanceBlend);
    let hipY = 0.9 + bounce;
    let hipX = 0;
    let torsoYaw = stanceYaw + Math.sin(nowSec * 1.6) * 0.05;
    let torsoLeanZ = 0;
    let torsoLeanX = 0.06;

    // Default mirror-guard glove positions (lead hand slightly forward)
    const bobL = Math.sin(nowSec * 3.4) * 0.015;
    const bobR = Math.sin(nowSec * 3.4 + 1.3) * 0.015;
    const leadZOffsetL = THREE.MathUtils.lerp(0.04, -0.02, this.stanceBlend);
    const leadZOffsetR = THREE.MathUtils.lerp(-0.02, 0.04, this.stanceBlend);
    this._glovePosL.set(-0.22, 0.44 + bobL, 0.28 + leadZOffsetL);
    this._glovePosR.set(0.22, 0.44 + bobR, 0.28 + leadZOffsetR);

    let glowL = 0.65;
    let glowR = 0.65;

    if (this.activeDemo) {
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

      if (this.celebration.kind === 'victory' || !this.activeDemo) {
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
