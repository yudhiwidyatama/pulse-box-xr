import * as THREE from 'three';
import { LEFT_COLOR, RIGHT_COLOR } from './arena';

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

    // Subtle athletic boots
    const bootGeo = new THREE.CapsuleGeometry(0.055, 0.09, 6, 12);
    bootGeo.rotateX(Math.PI / 2);
    const bootL = new THREE.Mesh(bootGeo, trimMat);
    bootL.position.copy(this._footL);
    const bootR = new THREE.Mesh(bootGeo, trimMat);
    bootR.position.copy(this._footR);
    this.root.add(bootL, bootR);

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

    // Mirror-coded boxing gloves (viewer-left = Cyan, viewer-right = Orange)
    this.leftGlove = this.buildGlove(LEFT_COLOR, this.leftGloveGlow);
    this.rightGlove = this.buildGlove(RIGHT_COLOR, this.rightGloveGlow);
    this.torsoPivot.add(this.leftGlove, this.rightGlove);

    this.root.position.copy(this.targetPos);
    this.root.rotation.y = this.targetRotY;
    scene.add(this.root);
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
  }

  public playDemo(move: CoachDemoMove, slowMode = false): void {
    if (move === 'idle') {
      this.activeDemo = null;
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

  public setHighlightColor(hex: number): void {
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

    // Subtle rhythmic boxer bounce on the beat
    const bounce = Math.sin(beatPhase * Math.PI * 2) * 0.022;
    let hipY = 0.9 + bounce;
    let hipX = 0;
    let torsoYaw = Math.sin(nowSec * 1.6) * 0.05;
    let torsoLeanZ = 0;
    let torsoLeanX = 0.06;

    // Default mirror-guard glove positions (near chin, facing +Z toward player)
    const bobL = Math.sin(nowSec * 3.4) * 0.015;
    const bobR = Math.sin(nowSec * 3.4 + 1.3) * 0.015;
    this._glovePosL.set(-0.22, 0.44 + bobL, 0.28);
    this._glovePosR.set(0.22, 0.44 + bobR, 0.28);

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

    // Apply torso & hip transforms
    this.hips.position.set(hipX, hipY, 0);
    this.torsoPivot.rotation.set(torsoLeanX, torsoYaw, torsoLeanZ);
    this.headPivot.rotation.set(-torsoLeanX * 0.5, -torsoYaw * 0.45, -torsoLeanZ * 0.4);

    // Position gloves
    this.leftGlove.position.copy(this._glovePosL);
    this.rightGlove.position.copy(this._glovePosR);
    this.leftGlove.rotation.set(0, 0, 0);
    this.rightGlove.rotation.set(0, 0, 0);

    this.leftGloveGlow.emissiveIntensity = glowL;
    this.rightGloveGlow.emissiveIntensity = glowR;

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
