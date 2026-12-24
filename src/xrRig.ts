import * as THREE from 'three';
import { LEFT_COLOR, RIGHT_COLOR, STRIKE_ZONE_Z } from './arena';
import type { EnvironmentMode, GloveState, HandSide, HeadPose, PunchType } from './types';

interface VelocitySample {
  pos: THREE.Vector3;
  time: number;
}

interface DesktopPunchAnim {
  active: boolean;
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  peakPos: THREE.Vector3;
  punchType: PunchType;
  strikeSpeedMps: number;
}

export interface XrSupportInfo {
  webxrAvailable: boolean;
  vrSupported: boolean;
  arPassthroughSupported: boolean;
}

const DEFAULT_STANDING_HEIGHT = 1.68;
const DUCK_THRESHOLD_METERS = 0.23;
const SLIP_THRESHOLD_METERS = 0.16;
const DEFAULT_POINTER_LENGTH = 4.5;

interface XrPointerVisual {
  group: THREE.Group;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  emitter: THREE.Mesh;
  reticle: THREE.Mesh;
  reticleMat: THREE.MeshBasicMaterial;
}

export interface XrControllerRay {
  index: number;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
}

interface XrSlotState {
  side: HandSide;
  isHand: boolean;
  inputSource: XRInputSource;
}

export class QuestBoxingRig {
  public readonly root = new THREE.Group();
  private readonly renderer: THREE.WebGLRenderer;
  private readonly desktopCamera: THREE.PerspectiveCamera;

  // Sculpted 3D Gloves
  private readonly leftGloveMesh: THREE.Group;
  private readonly rightGloveMesh: THREE.Group;
  private leftKnuckleGlow!: THREE.MeshStandardMaterial;
  private rightKnuckleGlow!: THREE.MeshStandardMaterial;

  // XR Controller Grips, Laser Pointers & Hands
  private readonly xrControllers: THREE.XRTargetRaySpace[] = [];
  private readonly xrGrips: THREE.XRGripSpace[] = [];
  private readonly xrHands: THREE.XRHandSpace[] = [];
  private readonly pointerVisuals: XrPointerVisual[] = [];
  private readonly xrSlots = new Map<number, XrSlotState>();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpOffset = new THREE.Vector3();
  private pointerModeEnabled = false;

  // Rolling 6-sample velocity buffers (high resilience to single-frame XR jitter)
  private readonly velocityHistory: Record<HandSide, VelocitySample[]> = {
    left: [],
    right: [],
  };

  public readonly gloves: Record<HandSide, GloveState> = {
    left: {
      side: 'left',
      position: new THREE.Vector3(-0.22, DEFAULT_STANDING_HEIGHT - 0.3, -0.32),
      prevPosition: new THREE.Vector3(-0.22, DEFAULT_STANDING_HEIGHT - 0.3, -0.32),
      velocity: new THREE.Vector3(),
      speed: 0,
      connected: true,
    },
    right: {
      side: 'right',
      position: new THREE.Vector3(0.22, DEFAULT_STANDING_HEIGHT - 0.3, -0.32),
      prevPosition: new THREE.Vector3(0.22, DEFAULT_STANDING_HEIGHT - 0.3, -0.32),
      velocity: new THREE.Vector3(),
      speed: 0,
      connected: true,
    },
  };

  public readonly head: HeadPose = {
    position: new THREE.Vector3(0, DEFAULT_STANDING_HEIGHT, 0),
    calibratedHeight: DEFAULT_STANDING_HEIGHT,
    calibratedCenterX: 0,
    calibratedCenterZ: 0,
    isDucking: false,
    slipState: 'center',
  };

  // Desktop & Switch Joy-Con interactive controls state
  private readonly desktopAnims: Record<HandSide, DesktopPunchAnim> = {
    left: {
      active: false,
      elapsed: 0,
      duration: 0.19,
      startPos: new THREE.Vector3(),
      peakPos: new THREE.Vector3(),
      punchType: 'straight',
      strikeSpeedMps: 5.4,
    },
    right: {
      active: false,
      elapsed: 0,
      duration: 0.19,
      startPos: new THREE.Vector3(),
      peakPos: new THREE.Vector3(),
      punchType: 'straight',
      strikeSpeedMps: 5.4,
    },
  };

  private desktopDuckHeld = false;
  private desktopSlipTarget = 0; // -1 left, 0 center, +1 right
  private autoDuckActive = false;
  private autoSlipTarget: -1 | 0 | 1 = 0;
  private joyconDuckActive = false;
  private joyconSlipTarget: -1 | 0 | 1 = 0;
  private readonly joyconTilt: Record<HandSide, { pitch: number; roll: number }> = {
    left: { pitch: 0, roll: 0 },
    right: { pitch: 0, roll: 0 },
  };
  private desktopHeadOffsetY = 0;
  private desktopHeadOffsetX = 0;
  private mouseNdc = new THREE.Vector2(0, 0);
  public autoCoachEnabled = false;

  // XR Session lifecycle
  private activeSession: XRSession | null = null;
  private xrCalibrateTimer = -1;
  private recalibrateBtnCooldown = 0;
  private pauseBtnCooldown = 0;
  private pinchPauseEnabled = false;
  private leftPinchHoldSec = 0;
  private leftPinchLatched = false;
  private readonly _tmpJointA = new THREE.Vector3();
  private readonly _tmpJointB = new THREE.Vector3();
  private readonly _tmpJointC = new THREE.Vector3();

  public static readonly PINCH_HOLD_DURATION_SEC = 1.5;

  public onCalibrated?: (heightMeters: number) => void;
  public onPauseRequested?: () => void;
  public onSessionStateChange?: (inXr: boolean, mode: EnvironmentMode) => void;
  public onSelectRay?: (rayOrigin: THREE.Vector3, rayDir: THREE.Vector3) => void;
  public onExternalHaptic?: (side: HandSide, intensity: number, durationMs: number) => void;

  constructor(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    desktopCamera: THREE.PerspectiveCamera
  ) {
    this.renderer = renderer;
    this.desktopCamera = desktopCamera;

    this.leftGloveMesh = this.buildProBoxingGlove('left');
    this.rightGloveMesh = this.buildProBoxingGlove('right');
    this.root.add(this.leftGloveMesh, this.rightGloveMesh);
    scene.add(this.root);

    this.setupWebXrControllers(scene);
    this.setupDesktopControls();
  }

  /**
   * Queries Meta Quest 3 Browser (or any WebXR runtime) for immersive-vr and
   * immersive-ar (Mixed Reality Color Passthrough) support.
   */
  public async detectXrSupport(): Promise<XrSupportInfo> {
    if (typeof navigator === 'undefined' || !('xr' in navigator) || !navigator.xr) {
      return { webxrAvailable: false, vrSupported: false, arPassthroughSupported: false };
    }
    let vrSupported = false;
    let arPassthroughSupported = false;
    try {
      vrSupported = await navigator.xr.isSessionSupported('immersive-vr');
    } catch {
      vrSupported = false;
    }
    try {
      arPassthroughSupported = await navigator.xr.isSessionSupported('immersive-ar');
    } catch {
      arPassthroughSupported = false;
    }
    return {
      webxrAvailable: vrSupported || arPassthroughSupported,
      vrSupported,
      arPassthroughSupported,
    };
  }

  /**
   * Starts a Meta Quest 3 WebXR session in either:
   * - 'passthrough' -> immersive-ar (Quest 3 Full-Color Passthrough Mixed Reality)
   * - 'vr'          -> immersive-vr (Full 3D Combat Gym Arena)
   */
  public async enterXrSession(preferredMode: EnvironmentMode): Promise<EnvironmentMode> {
    if (!navigator.xr) {
      throw new Error('WebXR is not available in this browser. Open on Meta Quest 3 Browser over HTTPS or localhost.');
    }

    if (this.activeSession) {
      await this.activeSession.end();
    }

    const sessionType: XRSessionMode =
      preferredMode === 'passthrough' ? 'immersive-ar' : 'immersive-vr';

    const sessionInit: XRSessionInit = {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    };

    const session = await navigator.xr.requestSession(sessionType, sessionInit);
    this.activeSession = session;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    await this.renderer.xr.setSession(session);

    // Start untracked & hidden until XR controllers or tracked hands report a valid pose
    this.resetGloveTracking('left');
    this.resetGloveTracking('right');
    this.leftGloveMesh.visible = false;
    this.rightGloveMesh.visible = false;

    // Schedule automatic player standing height calibration once head pose stabilizes
    this.xrCalibrateTimer = 0.75;

    session.addEventListener('end', () => {
      this.activeSession = null;
      this.xrSlots.clear();
      this.pointerModeEnabled = false;
      this.leftPinchHoldSec = 0;
      this.leftPinchLatched = false;
      for (const pv of this.pointerVisuals) {
        pv.group.visible = false;
      }
      // Restore gloves onto root and re-enable for desktop/Joy-Con view
      this.root.add(this.leftGloveMesh, this.rightGloveMesh);
      this.leftGloveMesh.visible = true;
      this.rightGloveMesh.visible = true;
      this.leftGloveMesh.rotation.set(0, 0, 0);
      this.rightGloveMesh.rotation.set(0, 0, 0);
      this.velocityHistory.left.length = 0;
      this.velocityHistory.right.length = 0;
      this.gloves.left.connected = true;
      this.gloves.right.connected = true;
      this.gloves.left.velocity.set(0, 0, 0);
      this.gloves.right.velocity.set(0, 0, 0);
      this.gloves.left.speed = 0;
      this.gloves.right.speed = 0;
      this.onSessionStateChange?.(false, preferredMode);
    });

    this.onSessionStateChange?.(true, preferredMode);
    return preferredMode;
  }

  public isHandTrackingActive(): boolean {
    if (!this.isInXr()) return false;
    for (const slot of this.xrSlots.values()) {
      if (slot.isHand) return true;
    }
    return false;
  }

  public setPinchPauseEnabled(enabled: boolean): void {
    this.pinchPauseEnabled = enabled;
    if (!enabled) {
      this.leftPinchHoldSec = 0;
      this.leftPinchLatched = false;
    }
  }

  public getLeftPinchHoldProgress(): number {
    return THREE.MathUtils.clamp(
      this.leftPinchHoldSec / QuestBoxingRig.PINCH_HOLD_DURATION_SEC,
      0,
      1
    );
  }

  private getInputSourceForSide(side: HandSide): XRInputSource | undefined {
    for (const slot of this.xrSlots.values()) {
      if (slot.side === side) return slot.inputSource;
    }
    return undefined;
  }

  private resetGloveTracking(side: HandSide): void {
    const state = this.gloves[side];
    state.connected = false;
    state.velocity.set(0, 0, 0);
    state.speed = 0;
    this.velocityHistory[side].length = 0;
  }

  public async exitXrSession(): Promise<void> {
    if (this.activeSession) {
      await this.activeSession.end();
    }
  }

  public isInXr(): boolean {
    return this.renderer.xr.isPresenting;
  }

  /**
   * Sculpted 3D Pro Boxing Glove with ergonomic knuckle dome, thumb guard,
   * leather cuff, and velocity-reactive emissive strike band.
   */
  private buildProBoxingGlove(side: HandSide): THREE.Group {
    const group = new THREE.Group();
    const accentHex = side === 'left' ? LEFT_COLOR : RIGHT_COLOR;
    const mirror = side === 'left' ? 1 : -1;

    // Inner glove pivot aligned so knuckles punch forward (-Z) naturally on Quest Touch Plus
    const model = new THREE.Group();

    const leatherMat = new THREE.MeshStandardMaterial({
      color: 0x283447,
      roughness: 0.34,
      metalness: 0.22,
    });

    const accentLeatherMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.16,
      roughness: 0.32,
      metalness: 0.22,
    });

    const glowMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    });

    if (side === 'left') {
      this.leftKnuckleGlow = glowMat;
    } else {
      this.rightKnuckleGlow = glowMat;
    }

    // Main padded fist shell
    const fistGeo = new THREE.SphereGeometry(0.082, 24, 20);
    fistGeo.scale(0.92, 0.84, 1.18);
    const fistMesh = new THREE.Mesh(fistGeo, leatherMat);
    fistMesh.position.set(0, 0.008, -0.025);
    model.add(fistMesh);

    // Colored front knuckle strike crown
    const crownGeo = new THREE.SphereGeometry(0.078, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.58);
    crownGeo.rotateX(-Math.PI / 2);
    crownGeo.scale(0.94, 0.82, 0.76);
    const crownMesh = new THREE.Mesh(crownGeo, accentLeatherMat);
    crownMesh.position.set(0, 0.01, -0.048);
    model.add(crownMesh);

    // Emissive velocity arc across knuckles
    const bandGeo = new THREE.TorusGeometry(0.064, 0.007, 10, 28, Math.PI * 0.9);
    const bandMesh = new THREE.Mesh(bandGeo, glowMat);
    bandMesh.position.set(0, 0.012, -0.065);
    bandMesh.rotation.x = -0.15;
    bandMesh.rotation.z = Math.PI * 0.05;
    model.add(bandMesh);

    // Tucked thumb bolster (inward side of fist)
    const thumbGeo = new THREE.CapsuleGeometry(0.028, 0.055, 8, 12);
    const thumbMesh = new THREE.Mesh(thumbGeo, leatherMat);
    thumbMesh.position.set(mirror * 0.066, -0.006, -0.012);
    thumbMesh.rotation.set(Math.PI * 0.36, 0, mirror * -0.24);
    model.add(thumbMesh);

    // Wrist cuff & velcro wrap
    const cuffGeo = new THREE.CylinderGeometry(0.054, 0.05, 0.078, 20);
    cuffGeo.rotateX(Math.PI / 2);
    const cuffMesh = new THREE.Mesh(cuffGeo, leatherMat);
    cuffMesh.position.set(0, -0.004, 0.078);
    model.add(cuffMesh);

    const strapGeo = new THREE.TorusGeometry(0.053, 0.008, 10, 24);
    const strapMesh = new THREE.Mesh(strapGeo, glowMat);
    strapMesh.position.set(0, -0.004, 0.065);
    model.add(strapMesh);

    group.add(model);
    return group;
  }

  private setupWebXrControllers(scene: THREE.Scene): void {
    for (let i = 0; i < 2; i++) {
      const controller = this.renderer.xr.getController(i);
      const grip = this.renderer.xr.getControllerGrip(i);
      const hand = this.renderer.xr.getHand(i);

      // Full-length laser pointer ray, emitter tip & hit reticle for 3D spatial menus between rounds
      const pointerGroup = new THREE.Group();
      pointerGroup.visible = false;

      // Cylinder +Y maps to +Z under rotateX(+PI/2); after translate(0,0,-0.5), base is z=0 and tip is z=-1
      const beamGeo = new THREE.CylinderGeometry(0.0052, 0.0018, 1, 10, 1, true);
      beamGeo.rotateX(Math.PI / 2);
      beamGeo.translate(0, 0, -0.5);
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.scale.set(1, 1, DEFAULT_POINTER_LENGTH);
      pointerGroup.add(beam);

      // Small glowing emitter sphere right at the controller pointer origin
      const emitter = new THREE.Mesh(
        new THREE.SphereGeometry(0.014, 14, 12),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      );
      pointerGroup.add(emitter);

      // Glowing reticle dot positioned at button hit point (or subtle ray tip)
      const reticleMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
      });
      const reticle = new THREE.Mesh(new THREE.SphereGeometry(0.022, 14, 12), reticleMat);
      reticle.position.set(0, 0, -DEFAULT_POINTER_LENGTH);
      reticle.visible = false;
      pointerGroup.add(reticle);

      controller.add(pointerGroup);
      this.pointerVisuals.push({ group: pointerGroup, beam, beamMat, emitter, reticle, reticleMat });

      controller.addEventListener('connected', (event) => {
        const inputSource = (event as unknown as { data: XRInputSource }).data;
        if (!inputSource) return;

        const isHand = Boolean(inputSource.hand);
        let handedness: HandSide;
        if (inputSource.handedness === 'left') {
          handedness = 'left';
        } else if (inputSource.handedness === 'right') {
          handedness = 'right';
        } else {
          let leftTaken = false;
          let rightTaken = false;
          for (const [idx, s] of this.xrSlots.entries()) {
            if (idx === i) continue;
            if (s.side === 'left') leftTaken = true;
            if (s.side === 'right') rightTaken = true;
          }
          if (leftTaken && !rightTaken) {
            handedness = 'right';
          } else if (rightTaken && !leftTaken) {
            handedness = 'left';
          } else {
            handedness = i === 0 ? 'left' : 'right';
          }
        }

        this.xrSlots.set(i, { side: handedness, isHand, inputSource });
        this.resetGloveTracking(handedness);

        const gloveMesh = handedness === 'left' ? this.leftGloveMesh : this.rightGloveMesh;
        if (!isHand) {
          // Real Touch Plus controller: mount glove to grip space
          grip.add(gloveMesh);
          gloveMesh.position.set(0, 0.015, -0.035);
          gloveMesh.rotation.set(-0.32, 0, 0);
          gloveMesh.visible = !this.pointerModeEnabled;
        } else {
          // Bare-hand tracking: keep glove on root so Three.js hiding grip never freezes/hides it
          this.root.add(gloveMesh);
          gloveMesh.visible = false;
        }
        pointerGroup.visible = this.pointerModeEnabled;
      });

      controller.addEventListener('disconnected', () => {
        const slot = this.xrSlots.get(i);
        this.xrSlots.delete(i);
        pointerGroup.visible = false;

        if (slot) {
          let stillOwned = false;
          for (const s of this.xrSlots.values()) {
            if (s.side === slot.side) {
              stillOwned = true;
              break;
            }
          }
          if (!stillOwned) {
            const gloveMesh = slot.side === 'left' ? this.leftGloveMesh : this.rightGloveMesh;
            this.root.add(gloveMesh);
            gloveMesh.visible = false;
            gloveMesh.rotation.set(0, 0, 0);
            this.resetGloveTracking(slot.side);
          }
        }
      });

      controller.addEventListener('selectstart', () => {
        if (!this.onSelectRay || !this.pointerModeEnabled || !controller.visible) return;
        const origin = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        controller.getWorldPosition(origin);
        controller.getWorldQuaternion(quat);
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
        this.onSelectRay(origin, dir);
      });

      this.xrControllers.push(controller);
      this.xrGrips.push(grip);
      this.xrHands.push(hand);
      scene.add(controller, grip, hand);
    }
  }

  /**
   * Switches XR controllers between boxing gloves (during active rounds) and
   * bright laser pointers with reticle dots (in lobby / summary / paused menus).
   */
  public setPointerMode(enabled: boolean): void {
    const active = enabled && this.isInXr();
    if (this.pointerModeEnabled === active) return;
    this.pointerModeEnabled = active;

    if (active) {
      this.leftGloveMesh.visible = false;
      this.rightGloveMesh.visible = false;
    } else {
      this.leftGloveMesh.visible = this.gloves.left.connected;
      this.rightGloveMesh.visible = this.gloves.right.connected;
    }

    for (let i = 0; i < this.pointerVisuals.length; i++) {
      const pv = this.pointerVisuals[i];
      const connected = this.xrSlots.has(i);
      pv.group.visible = active && connected;
      if (!active) {
        pv.reticle.visible = false;
      }
    }
  }

  public getControllerRays(): XrControllerRay[] {
    if (!this.pointerModeEnabled || !this.isInXr()) return [];
    const rays: XrControllerRay[] = [];
    for (let i = 0; i < this.xrControllers.length; i++) {
      if (!this.xrSlots.has(i)) continue;
      const controller = this.xrControllers[i];
      if (!controller.visible) continue;
      const origin = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      controller.getWorldPosition(origin);
      controller.getWorldQuaternion(quat);
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
      rays.push({ index: i, origin, dir });
    }
    return rays;
  }

  public updatePointerVisual(index: number, hitDistance: number | null): void {
    const pv = this.pointerVisuals[index];
    if (!pv || !pv.group.visible) return;

    const length =
      hitDistance !== null
        ? Math.max(0.2, Math.min(hitDistance, DEFAULT_POINTER_LENGTH))
        : DEFAULT_POINTER_LENGTH;

    pv.beam.scale.set(1, 1, length);

    if (hitDistance !== null) {
      pv.beamMat.color.setHex(0xfde047);
      pv.beamMat.opacity = 0.92;
      pv.reticle.visible = true;
      pv.reticle.position.set(0, 0, -length);
      pv.reticle.scale.setScalar(1.15);
    } else {
      pv.beamMat.color.setHex(0x38bdf8);
      pv.beamMat.opacity = 0.65;
      pv.reticle.visible = false;
    }
  }

  private setupDesktopControls(): void {
    window.addEventListener('mousemove', (e) => {
      this.mouseNdc.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      this.mouseNdc.y = -(e.clientY / Math.max(1, window.innerHeight)) * 2 + 1;
    });

    window.addEventListener('mousedown', (e) => {
      // Ignore clicks on UI controls overlay
      const target = e.target as HTMLElement | null;
      if (target && target.closest('[data-ui-interactive="true"]')) return;
      if (this.isInXr()) return;

      if (e.button === 0) {
        // Left-click: pick hand based on mouse X side, or alternate naturally
        const side: HandSide = this.mouseNdc.x <= 0.02 ? 'left' : 'right';
        const punchType: PunchType =
          Math.abs(this.mouseNdc.x) > 0.42
            ? 'hook'
            : this.mouseNdc.y < -0.22
              ? 'uppercut'
              : 'straight';
        this.triggerDesktopPunch(side, punchType, true);
      } else if (e.button === 2) {
        this.triggerDesktopPunch('right', 'hook', true);
      }
    });

    window.addEventListener('contextmenu', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && target.tagName === 'CANVAS') {
        e.preventDefault();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const key = e.key.toLowerCase();
      switch (key) {
        // Left Glove: F = Jab, D = Left Hook, V/C = Left Uppercut
        case 'f':
          this.triggerDesktopPunch('left', 'straight', false);
          break;
        case 'd':
          this.triggerDesktopPunch('left', 'hook', false);
          break;
        case 'c':
        case 'v':
          this.triggerDesktopPunch('left', 'uppercut', false);
          break;
        // Right Glove: J = Cross, K = Right Hook, M/N = Right Uppercut
        case 'j':
          this.triggerDesktopPunch('right', 'straight', false);
          break;
        case 'k':
          this.triggerDesktopPunch('right', 'hook', false);
          break;
        case 'm':
        case 'n':
          this.triggerDesktopPunch('right', 'uppercut', false);
          break;
        // Squat / Duck
        case ' ':
        case 's':
        case 'arrowdown':
          if (key === ' ') e.preventDefault();
          this.desktopDuckHeld = true;
          break;
        // Slip Left / Right
        case 'q':
        case 'a':
        case 'arrowleft':
          this.desktopSlipTarget = -1;
          break;
        case 'e':
        case 'arrowright':
          this.desktopSlipTarget = 1;
          break;
        // Calibrate stance height
        case 'r':
          this.calibrateStandingPose();
          break;
      }
    });

    window.addEventListener('keyup', (e) => {
      const key = e.key.toLowerCase();
      if (key === ' ' || key === 's' || key === 'arrowdown') {
        this.desktopDuckHeld = false;
      } else if (
        key === 'q' ||
        key === 'a' ||
        key === 'arrowleft' ||
        key === 'e' ||
        key === 'arrowright'
      ) {
        this.desktopSlipTarget = 0;
      }
    });
  }

  /**
   * Executes a desktop punch animation along realistic biomechanical trajectories
   * (straight jab/cross, wide lateral hook, or rising uppercut) so velocity vectors
   * trigger the exact same physics & directional checks as Meta Quest 3 controllers!
   */
  public triggerDesktopPunch(
    side: HandSide,
    punchType: PunchType,
    useMouseAim = false,
    explicitTargetPos?: THREE.Vector3,
    customSpeedMps = 5.4
  ): void {
    const anim = this.desktopAnims[side];
    const H = this.head.calibratedHeight + this.desktopHeadOffsetY;
    const sign = side === 'left' ? -1 : 1;

    const guardPos = new THREE.Vector3(
      sign * 0.22 + this.desktopHeadOffsetX,
      H - 0.30,
      -0.30
    );

    const peak = new THREE.Vector3();
    if (explicitTargetPos) {
      peak.copy(explicitTargetPos);
      peak.z = Math.min(peak.z, STRIKE_ZONE_Z - 0.04);
    } else if (useMouseAim) {
      peak.set(
        THREE.MathUtils.clamp(this.mouseNdc.x * 0.72, -0.62, 0.62),
        THREE.MathUtils.clamp(H - 0.26 + this.mouseNdc.y * 0.42, 0.85, H + 0.18),
        STRIKE_ZONE_Z - 0.06
      );
    } else if (punchType === 'straight') {
      peak.set(sign * 0.17 + this.desktopHeadOffsetX, H - 0.17, STRIKE_ZONE_Z - 0.08);
    } else if (punchType === 'hook') {
      peak.set(sign * 0.44 + this.desktopHeadOffsetX, H - 0.17, STRIKE_ZONE_Z - 0.04);
    } else {
      peak.set(sign * 0.17 + this.desktopHeadOffsetX, H - 0.41, STRIKE_ZONE_Z - 0.05);
    }

    // Shape windup trajectory so 3D velocity vector matches real boxing biomechanics
    if (punchType === 'hook') {
      guardPos.set(peak.x + sign * 0.36, peak.y - 0.02, peak.z + 0.15);
    } else if (punchType === 'uppercut') {
      guardPos.set(peak.x + sign * 0.03, peak.y - 0.36, peak.z + 0.16);
    } else {
      guardPos.set(peak.x + sign * 0.04, peak.y - 0.08, peak.z + 0.38);
    }

    anim.active = true;
    anim.elapsed = 0;
    anim.duration = 0.18;
    anim.startPos.copy(guardPos);
    anim.peakPos.copy(peak);
    anim.punchType = punchType;
    anim.strikeSpeedMps = THREE.MathUtils.clamp(customSpeedMps, 2.6, 8.2);
  }

  public setAutoDodge(duck: boolean, slip: -1 | 0 | 1): void {
    this.autoDuckActive = duck;
    this.autoSlipTarget = slip;
  }

  public setJoyConPose(
    duck: boolean,
    slip: -1 | 0 | 1,
    leftPitch: number,
    leftRoll: number,
    rightPitch: number,
    rightRoll: number
  ): void {
    this.joyconDuckActive = duck;
    this.joyconSlipTarget = slip;
    this.joyconTilt.left.pitch = leftPitch;
    this.joyconTilt.left.roll = leftRoll;
    this.joyconTilt.right.pitch = rightPitch;
    this.joyconTilt.right.roll = rightRoll;
  }

  public setManualDuck(held: boolean): void {
    this.desktopDuckHeld = held;
  }

  public setManualSlip(dir: -1 | 0 | 1): void {
    this.desktopSlipTarget = dir;
  }

  /**
   * Captures the player's current head height & lateral stance center in Quest 3 (or resets on desktop).
   */
  public calibrateStandingPose(): number {
    if (this.isInXr()) {
      const xrCam = this.renderer.xr.getCamera();
      const pos = new THREE.Vector3();
      xrCam.getWorldPosition(pos);
      this.head.calibratedHeight = THREE.MathUtils.clamp(pos.y, 1.2, 2.15);
      this.head.calibratedCenterX = pos.x;
      this.head.calibratedCenterZ = pos.z;
    } else {
      this.head.calibratedHeight = DEFAULT_STANDING_HEIGHT;
      this.head.calibratedCenterX = 0;
      this.head.calibratedCenterZ = 0;
    }
    this.onCalibrated?.(this.head.calibratedHeight);
    this.pulseHaptic('left', 0.45, 55);
    this.pulseHaptic('right', 0.45, 55);
    return this.head.calibratedHeight;
  }

  /**
   * Triggers tactile vibration on Meta Quest 3 Touch Plus controllers AND Switch Joy-Cons.
   */
  public pulseHaptic(side: HandSide, intensity: number, durationMs: number): void {
    const clamped = THREE.MathUtils.clamp(intensity, 0.05, 1.0);
    this.onExternalHaptic?.(side, clamped, durationMs);

    const source = this.getInputSourceForSide(side);
    const gamepad = source?.gamepad;
    if (!gamepad) return;

    // WebXR Gamepad hapticActuators (Quest Browser standard)
    const actuators = (
      gamepad as unknown as {
        hapticActuators?: Array<{ pulse?: (val: number, dur: number) => Promise<boolean> }>;
      }
    ).hapticActuators;
    if (actuators && actuators.length > 0 && typeof actuators[0].pulse === 'function') {
      void actuators[0].pulse(clamped, durationMs);
      return;
    }

    // Standard Gamepad vibrationActuator dual-rumble fallback
    const vib = (
      gamepad as unknown as {
        vibrationActuator?: {
          playEffect?: (
            type: string,
            params: { duration: number; strongMagnitude: number; weakMagnitude: number }
          ) => Promise<string>;
        };
      }
    ).vibrationActuator;
    if (vib && typeof vib.playEffect === 'function') {
      void vib.playEffect('dual-rumble', {
        duration: durationMs,
        strongMagnitude: clamped,
        weakMagnitude: clamped * 0.85,
      });
    }
  }

  /**
   * Updates head pose, Quest 3 controller / hand tracking positions, desktop animations,
   * and 6-frame rolling velocity vectors.
   */
  public update(dt: number, nowSec: number): void {
    if (this.recalibrateBtnCooldown > 0) {
      this.recalibrateBtnCooldown -= dt;
    }
    if (this.pauseBtnCooldown > 0) {
      this.pauseBtnCooldown -= dt;
    }

    if (this.isInXr()) {
      this.updateXrPose(dt, nowSec);
    } else {
      this.updateDesktopPose(dt, nowSec);
    }

    // Update velocity-reactive knuckle emissive intensity
    const leftBoost = THREE.MathUtils.clamp(this.gloves.left.speed / 5.5, 0, 1.6);
    const rightBoost = THREE.MathUtils.clamp(this.gloves.right.speed / 5.5, 0, 1.6);
    this.leftKnuckleGlow.emissiveIntensity = 0.65 + leftBoost * 1.5;
    this.rightKnuckleGlow.emissiveIntensity = 0.65 + rightBoost * 1.5;

    // Evaluate Squat & Side-Slip clearance relative to calibrated player stance
    const dy = this.head.position.y - this.head.calibratedHeight;
    const dx = this.head.position.x - this.head.calibratedCenterX;

    this.head.isDucking = dy <= -DUCK_THRESHOLD_METERS;
    if (dx <= -SLIP_THRESHOLD_METERS) {
      this.head.slipState = 'left';
    } else if (dx >= SLIP_THRESHOLD_METERS) {
      this.head.slipState = 'right';
    } else {
      this.head.slipState = 'center';
    }
  }

  private updateXrPose(dt: number, nowSec: number): void {
    // 1. Head tracking from WebXR stereo camera
    const xrCam = this.renderer.xr.getCamera();
    xrCam.getWorldPosition(this.head.position);

    if (this.xrCalibrateTimer > 0) {
      this.xrCalibrateTimer -= dt;
      if (this.xrCalibrateTimer <= 0) {
        this.calibrateStandingPose();
      }
    }

    // Check Quest controller buttons: X/A (index 4) toggles Pause, Y/B (index 5) recalibrates height
    for (const slot of this.xrSlots.values()) {
      const buttons = slot.inputSource.gamepad?.buttons;
      if (buttons && buttons.length > 4 && buttons[4]?.pressed && this.pauseBtnCooldown <= 0) {
        this.pauseBtnCooldown = 0.65;
        this.onPauseRequested?.();
      }
      if (buttons && buttons.length > 5 && buttons[5]?.pressed && this.recalibrateBtnCooldown <= 0) {
        this.recalibrateBtnCooldown = 0.8;
        this.calibrateStandingPose();
      }
    }

    // 2. Left & Right glove world poses from Quest Touch Plus grips or bare-hand WebXR joints
    const trackedThisFrame: Record<HandSide, boolean> = { left: false, right: false };
    let leftHandPinchSampled = false;

    for (const [slotIdx, slot] of this.xrSlots.entries()) {
      const gloveMesh = slot.side === 'left' ? this.leftGloveMesh : this.rightGloveMesh;

      if (!slot.isHand) {
        const grip = this.xrGrips[slotIdx];
        if (grip && grip.visible) {
          if (gloveMesh.parent !== grip) {
            grip.add(gloveMesh);
            gloveMesh.position.set(0, 0.015, -0.035);
            gloveMesh.rotation.set(-0.32, 0, 0);
          }
          gloveMesh.visible = !this.pointerModeEnabled;
          gloveMesh.getWorldPosition(this._tmpPos);
          this.recordGlovePosition(slot.side, this._tmpPos, nowSec);
          this.gloves[slot.side].connected = true;
          trackedThisFrame[slot.side] = true;
        }
      } else {
        const handSpace = this.xrHands[slotIdx] as unknown as {
          visible?: boolean;
          joints?: Record<string, THREE.Object3D>;
        };
        if (handSpace?.visible && handSpace.joints) {
          // Anchor glove along W3C WebXR hand axes (-Z toward fingertips, +Y dorsal)
          let anchorJoint: THREE.Object3D | undefined;
          let offsetZ = 0;

          const metacarpal = handSpace.joints['middle-finger-metacarpal'];
          const proximal = handSpace.joints['middle-finger-phalanx-proximal'];
          const wrist = handSpace.joints['wrist'];

          if (metacarpal?.visible) {
            anchorJoint = metacarpal;
            offsetZ = -0.028;
          } else if (proximal?.visible) {
            anchorJoint = proximal;
            offsetZ = 0.015;
          } else if (wrist?.visible) {
            anchorJoint = wrist;
            offsetZ = -0.085;
          }

          if (anchorJoint) {
            anchorJoint.getWorldPosition(this._tmpPos);
            anchorJoint.getWorldQuaternion(this._tmpQuat);
            if (this._tmpPos.lengthSq() > 0.001) {
              this._tmpOffset.set(0, 0, offsetZ).applyQuaternion(this._tmpQuat);
              this._tmpPos.add(this._tmpOffset);

              if (gloveMesh.parent !== this.root) {
                this.root.add(gloveMesh);
              }
              gloveMesh.position.copy(this._tmpPos);
              gloveMesh.quaternion.copy(this._tmpQuat);
              gloveMesh.visible = !this.pointerModeEnabled;

              this.recordGlovePosition(slot.side, this._tmpPos, nowSec);
              this.gloves[slot.side].connected = true;
              trackedThisFrame[slot.side] = true;
            }
          }

          // Bare-hand pause gesture: raised, upright, steady left-hand thumb-index pinch held for 1.5s
          // (above eye level so natural guard/boxing poses never trigger it; left hand avoids Quest OS Meta gesture)
          if (slot.side === 'left' && this.pinchPauseEnabled) {
            const thumbTip = handSpace.joints['thumb-tip'];
            const indexTip = handSpace.joints['index-finger-tip'];
            if (thumbTip?.visible && indexTip?.visible) {
              leftHandPinchSampled = true;
              thumbTip.getWorldPosition(this._tmpJointA);
              indexTip.getWorldPosition(this._tmpJointB);
              const pinchDist = this._tmpJointA.distanceTo(this._tmpJointB);
              const pinchMidY = (this._tmpJointA.y + this._tmpJointB.y) * 0.5;
              const headY = this.head.position.y;
              const isHolding = this.leftPinchHoldSec > 0.05;

              const pinchOk = pinchDist <= (isHolding ? 0.03 : 0.024);
              const raisedOk = pinchMidY >= headY + (isHolding ? 0.05 : 0.08);
              let uprightOk = true;
              const wrist = handSpace.joints['wrist'];
              if (wrist?.visible) {
                wrist.getWorldPosition(this._tmpJointC);
                uprightOk =
                  this._tmpJointC.y >= headY - (isHolding ? 0.11 : 0.08) &&
                  pinchMidY >= this._tmpJointC.y + 0.03;
              }
              const steadyOk = this.gloves.left.speed < (isHolding ? 0.65 : 0.5);

              if (pinchOk && raisedOk && uprightOk && steadyOk) {
                if (!this.leftPinchLatched && this.pauseBtnCooldown <= 0) {
                  this.leftPinchHoldSec += dt;
                  if (this.leftPinchHoldSec >= QuestBoxingRig.PINCH_HOLD_DURATION_SEC) {
                    this.leftPinchLatched = true;
                    this.leftPinchHoldSec = 0;
                    this.pauseBtnCooldown = 0.8;
                    this.onPauseRequested?.();
                  }
                }
              } else if (pinchDist > 0.042 || pinchMidY < headY + 0.02) {
                this.leftPinchLatched = false;
                this.leftPinchHoldSec = 0;
              } else {
                this.leftPinchHoldSec = Math.max(0, this.leftPinchHoldSec - dt * 3.5);
              }
            }
          }
        }
      }
    }

    if (!leftHandPinchSampled) {
      this.leftPinchHoldSec = 0;
      this.leftPinchLatched = false;
    }

    // Hide & reset untracked gloves so hands leaving FOV never trigger phantom hits or velocity spikes
    for (const side of ['left', 'right'] as const) {
      if (!trackedThisFrame[side]) {
        const gloveMesh = side === 'left' ? this.leftGloveMesh : this.rightGloveMesh;
        gloveMesh.visible = false;
        this.resetGloveTracking(side);
      }
    }
  }

  private updateDesktopPose(dt: number, nowSec: number): void {
    // Smooth squat & side-slip camera offset on desktop & Switch Joy-Con mode
    const duckActive =
      this.desktopDuckHeld || this.joyconDuckActive || this.autoDuckActive;
    const slipDir =
      this.desktopSlipTarget !== 0
        ? this.desktopSlipTarget
        : this.joyconSlipTarget !== 0
          ? this.joyconSlipTarget
          : this.autoSlipTarget;

    const targetDuckY = duckActive ? -0.36 : 0;
    const targetSlipX = slipDir * 0.30;

    this.desktopHeadOffsetY = THREE.MathUtils.lerp(
      this.desktopHeadOffsetY,
      targetDuckY,
      1 - Math.exp(-16 * dt)
    );
    this.desktopHeadOffsetX = THREE.MathUtils.lerp(
      this.desktopHeadOffsetX,
      targetSlipX,
      1 - Math.exp(-15 * dt)
    );

    const H = this.head.calibratedHeight + this.desktopHeadOffsetY;
    const headX = this.desktopHeadOffsetX;

    this.head.position.set(headX, H, 0);

    // Sync desktop camera with natural athletic head movement
    this.desktopCamera.position.set(headX, H + 0.04, 0.42);
    this.desktopCamera.lookAt(headX * 0.35, H - 0.22, -3.2);

    // Update Left & Right desktop / Joy-Con gloves
    (['left', 'right'] as const).forEach((side) => {
      const sign = side === 'left' ? -1 : 1;
      const anim = this.desktopAnims[side];
      const mesh = side === 'left' ? this.leftGloveMesh : this.rightGloveMesh;
      const tilt = this.joyconTilt[side];

      const bob = Math.sin(nowSec * 3.8 + (side === 'left' ? 0 : 1.4)) * 0.012;
      const aimOffsetX = this.mouseNdc.x * 0.08;
      const aimOffsetY = this.mouseNdc.y * 0.06;

      const guardPos = new THREE.Vector3(
        headX + sign * 0.22 + aimOffsetX,
        H - 0.29 + bob + aimOffsetY,
        -0.29
      );

      const newPos = new THREE.Vector3();
      let overrideStrikeVel: THREE.Vector3 | null = null;

      if (anim.active) {
        anim.elapsed += dt;
        const t = Math.min(1, anim.elapsed / anim.duration);
        if (t < 0.48) {
          // Explosive extension phase scaled by real Joy-Con G-force speed (or 5.4 m/s desktop default)
          const p = 1 - Math.pow(1 - t / 0.48, 2.1);
          newPos.lerpVectors(anim.startPos, anim.peakPos, p);
          overrideStrikeVel = new THREE.Vector3()
            .subVectors(anim.peakPos, anim.startPos)
            .normalize()
            .multiplyScalar(anim.strikeSpeedMps);
        } else {
          // Crisp boxing retraction back to guard
          const p = (t - 0.48) / 0.52;
          newPos.lerpVectors(anim.peakPos, guardPos, p * p);
        }

        // Rotate glove subtly to match punch biomechanics
        if (anim.punchType === 'hook') {
          mesh.rotation.set(0, sign * -0.85 * Math.sin(t * Math.PI), sign * -0.65 * Math.sin(t * Math.PI));
        } else if (anim.punchType === 'uppercut') {
          mesh.rotation.set(0.85 * Math.sin(t * Math.PI), 0, sign * 0.15);
        } else {
          mesh.rotation.set(-0.18, 0, sign * -0.35 * Math.sin(t * Math.PI));
        }

        if (t >= 1) {
          anim.active = false;
          mesh.rotation.set(-0.15 + tilt.pitch, sign * 0.08, tilt.roll);
        }
      } else {
        newPos.copy(guardPos);
        mesh.rotation.set(-0.15 + tilt.pitch, sign * 0.08, tilt.roll);
      }

      mesh.position.copy(newPos);
      this.recordGlovePosition(side, newPos, nowSec, overrideStrikeVel);
    });
  }

  private recordGlovePosition(
    side: HandSide,
    newPos: THREE.Vector3,
    nowSec: number,
    overrideVel: THREE.Vector3 | null = null
  ): void {
    const state = this.gloves[side];
    const history = this.velocityHistory[side];
    const isFirstSample = history.length === 0 && !overrideVel;

    if (isFirstSample) {
      state.prevPosition.copy(newPos);
      state.position.copy(newPos);
      history.push({ pos: newPos.clone(), time: nowSec });
      state.velocity.set(0, 0, 0);
      state.speed = 0;
      return;
    }

    state.prevPosition.copy(state.position);
    state.position.copy(newPos);

    history.push({ pos: newPos.clone(), time: nowSec });
    // Keep samples within a 45ms rolling window (always retaining at least 2 samples)
    while (history.length > 2 && nowSec - history[0].time > 0.045) {
      history.shift();
    }
    while (history.length > 6) {
      history.shift();
    }

    if (overrideVel) {
      state.velocity.copy(overrideVel);
      state.speed = overrideVel.length();
      return;
    }

    if (history.length >= 2) {
      const oldest = history[0];
      const newest = history[history.length - 1];
      const elapsed = newest.time - oldest.time;
      if (elapsed > 0.002) {
        state.velocity.subVectors(newest.pos, oldest.pos).divideScalar(elapsed);
        state.speed = state.velocity.length();
      }
    }
  }
}
