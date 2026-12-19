import * as THREE from 'three';
import type { EnvironmentMode } from './types';

export const STRIKE_ZONE_Z = -0.58;
export const SPAWN_Z = -13.5;
export const LANE_X: readonly [number, number, number, number] = [-0.46, -0.17, 0.17, 0.46];

export const LEFT_COLOR = 0x0ea5e9; // Electric Sky Cyan
export const RIGHT_COLOR = 0xf97316; // Solar Vermilion
export const POWER_COLOR = 0xeab308; // Championship Gold

export class CombatArena {
  public readonly root = new THREE.Group();
  private readonly vrOnlyGroup = new THREE.Group();
  private readonly sharedGuidesGroup = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;

  private readonly vrBackground = new THREE.Color(0x0a0d12);
  private readonly vrFog = new THREE.FogExp2(0x0a0d12, 0.044);

  private leftRailMat!: THREE.MeshStandardMaterial;
  private rightRailMat!: THREE.MeshStandardMaterial;
  private strikeArcMat!: THREE.MeshBasicMaterial;
  private beatRings: THREE.Mesh[] = [];
  private overheadSpotLeft!: THREE.PointLight;
  private overheadSpotRight!: THREE.PointLight;

  private mode: EnvironmentMode = 'vr';

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;

    this.root.add(this.vrOnlyGroup);
    this.root.add(this.sharedGuidesGroup);
    this.scene.add(this.root);

    this.buildLighting();
    this.buildSharedMixedRealityGuides();
    this.buildVrGymStudio();
    this.setEnvironmentMode('vr');
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e2430, 1.15);
    hemi.position.set(0, 6, 0);
    this.root.add(hemi);

    const keyDir = new THREE.DirectionalLight(0xfff7ed, 1.6);
    keyDir.position.set(1.5, 5.5, 2.5);
    this.root.add(keyDir);

    this.overheadSpotLeft = new THREE.PointLight(LEFT_COLOR, 3.2, 14, 1.5);
    this.overheadSpotLeft.position.set(-2.4, 3.4, -3.5);
    this.root.add(this.overheadSpotLeft);

    this.overheadSpotRight = new THREE.PointLight(RIGHT_COLOR, 3.2, 14, 1.5);
    this.overheadSpotRight.position.set(2.4, 3.4, -3.5);
    this.root.add(this.overheadSpotRight);
  }

  /**
   * Builds floor stance ring, strike zone plane arc, and subtle lane depth markers.
   * Visible in BOTH Full VR and Quest 3 Mixed Reality Passthrough so players keep
   * spatial depth & safe room centering without obscuring real-world walls/furniture.
   */
  private buildSharedMixedRealityGuides(): void {
    // 1. Player Stance Mat Ring at origin (Y = 0.004)
    const stanceRingGeo = new THREE.RingGeometry(0.62, 0.68, 64);
    stanceRingGeo.rotateX(-Math.PI / 2);
    const stanceRingMat = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    });
    const stanceRing = new THREE.Mesh(stanceRingGeo, stanceRingMat);
    stanceRing.position.set(0, 0.004, 0);
    this.sharedGuidesGroup.add(stanceRing);

    // Subtle inner stance mat disc
    const matDiscGeo = new THREE.CircleGeometry(0.62, 48);
    matDiscGeo.rotateX(-Math.PI / 2);
    const matDiscMat = new THREE.MeshBasicMaterial({
      color: 0x0f172a,
      transparent: true,
      opacity: 0.28,
    });
    const matDisc = new THREE.Mesh(matDiscGeo, matDiscMat);
    matDisc.position.set(0, 0.002, 0);
    this.sharedGuidesGroup.add(matDisc);

    // Lead (Left) & Rear (Right) foot stance markers
    const footGeo = new THREE.RingGeometry(0.07, 0.095, 24);
    footGeo.rotateX(-Math.PI / 2);
    const leftFoot = new THREE.Mesh(
      footGeo,
      new THREE.MeshBasicMaterial({ color: LEFT_COLOR, transparent: true, opacity: 0.65 })
    );
    leftFoot.position.set(-0.2, 0.006, -0.06);

    const rightFoot = new THREE.Mesh(
      footGeo,
      new THREE.MeshBasicMaterial({ color: RIGHT_COLOR, transparent: true, opacity: 0.65 })
    );
    rightFoot.position.set(0.2, 0.006, 0.08);
    this.sharedGuidesGroup.add(leftFoot, rightFoot);

    // 2. Strike Zone Timing Arc at Z = STRIKE_ZONE_Z (-0.58m)
    const strikeArcGeo = new THREE.RingGeometry(0.74, 0.80, 48, 1, Math.PI * 1.2, Math.PI * 0.6);
    strikeArcGeo.rotateX(-Math.PI / 2);
    this.strikeArcMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
    });
    const strikeArc = new THREE.Mesh(strikeArcGeo, this.strikeArcMat);
    strikeArc.position.set(0, 0.008, 0.16);
    this.sharedGuidesGroup.add(strikeArc);

    // Vertical framing brackets at Strike Zone Z = -0.58m so punch depth is unmistakable
    const bracketMatLeft = new THREE.MeshBasicMaterial({
      color: LEFT_COLOR,
      transparent: true,
      opacity: 0.55,
    });
    const bracketMatRight = new THREE.MeshBasicMaterial({
      color: RIGHT_COLOR,
      transparent: true,
      opacity: 0.55,
    });
    const postGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.55, 10);

    const leftBracket = new THREE.Mesh(postGeo, bracketMatLeft);
    leftBracket.position.set(-0.74, 1.32, STRIKE_ZONE_Z);
    const rightBracket = new THREE.Mesh(postGeo, bracketMatRight);
    rightBracket.position.set(0.74, 1.32, STRIKE_ZONE_Z);
    this.sharedGuidesGroup.add(leftBracket, rightBracket);

    // 3. Sleek Left/Right Runway Rails from Spawn (-13.5m) to Strike Zone (-0.58m)
    const railLength = Math.abs(SPAWN_Z - STRIKE_ZONE_Z);
    const railCenterZ = (SPAWN_Z + STRIKE_ZONE_Z) * 0.5;
    const railGeo = new THREE.BoxGeometry(0.035, 0.014, railLength);

    this.leftRailMat = new THREE.MeshStandardMaterial({
      color: LEFT_COLOR,
      emissive: LEFT_COLOR,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });
    this.rightRailMat = new THREE.MeshStandardMaterial({
      color: RIGHT_COLOR,
      emissive: RIGHT_COLOR,
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });

    const leftRail = new THREE.Mesh(railGeo, this.leftRailMat);
    leftRail.position.set(-0.72, 0.01, railCenterZ);
    const rightRail = new THREE.Mesh(railGeo, this.rightRailMat);
    rightRail.position.set(0.72, 0.01, railCenterZ);
    this.sharedGuidesGroup.add(leftRail, rightRail);

    // Subtle lane tick dashes every 1.5m down the floor
    const tickGeo = new THREE.PlaneGeometry(0.04, 0.22);
    tickGeo.rotateX(-Math.PI / 2);
    for (let z = -1.5; z >= -12.5; z -= 1.5) {
      for (let laneIdx = 0; laneIdx < 4; laneIdx++) {
        const isLeft = laneIdx < 2;
        const tickMat = new THREE.MeshBasicMaterial({
          color: isLeft ? LEFT_COLOR : RIGHT_COLOR,
          transparent: true,
          opacity: 0.2,
        });
        const tick = new THREE.Mesh(tickGeo, tickMat);
        tick.position.set(LANE_X[laneIdx], 0.005, z);
        this.sharedGuidesGroup.add(tick);
      }
    }
  }

  /**
   * Builds the enclosing Championship Combat Gym (hidden automatically in Quest 3 Mixed Reality).
   */
  private buildVrGymStudio(): void {
    // Architectural matte carbon floor
    const floorGeo = new THREE.CircleGeometry(18, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x11151d,
      roughness: 0.62,
      metalness: 0.22,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = 0;
    this.vrOnlyGroup.add(floor);

    // Recessed center combat runway strip
    const stripGeo = new THREE.PlaneGeometry(1.42, 15.5);
    stripGeo.rotateX(-Math.PI / 2);
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0x171d28,
      roughness: 0.42,
      metalness: 0.35,
    });
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.position.set(0, 0.001, -6.5);
    this.vrOnlyGroup.add(strip);

    // Architectural steel arches & beat light portals down the runway
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x1e2533,
      roughness: 0.48,
      metalness: 0.65,
    });

    this.beatRings = [];
    const portalZs = [-3.0, -6.0, -9.0, -12.0, -15.0];
    for (let i = 0; i < portalZs.length; i++) {
      const z = portalZs[i];
      const archGroup = new THREE.Group();
      archGroup.position.set(0, 0, z);

      // Left & right angled structural columns
      const colGeo = new THREE.BoxGeometry(0.24, 4.2, 0.28);
      const leftCol = new THREE.Mesh(colGeo, pillarMat);
      leftCol.position.set(-2.65, 2.1, 0);
      leftCol.rotation.z = -0.08;

      const rightCol = new THREE.Mesh(colGeo, pillarMat);
      rightCol.position.set(2.65, 2.1, 0);
      rightCol.rotation.z = 0.08;

      // Overhead truss beam
      const beamGeo = new THREE.BoxGeometry(5.6, 0.22, 0.28);
      const beam = new THREE.Mesh(beamGeo, pillarMat);
      beam.position.set(0, 4.15, 0);

      // Luminous light bars embedded inside columns
      const barGeo = new THREE.BoxGeometry(0.04, 3.3, 0.05);
      const leftBarMat = new THREE.MeshBasicMaterial({
        color: LEFT_COLOR,
        transparent: true,
        opacity: 0.7,
      });
      const rightBarMat = new THREE.MeshBasicMaterial({
        color: RIGHT_COLOR,
        transparent: true,
        opacity: 0.7,
      });
      const leftBar = new THREE.Mesh(barGeo, leftBarMat);
      leftBar.position.set(-2.48, 2.0, 0);
      leftBar.rotation.z = -0.08;

      const rightBar = new THREE.Mesh(barGeo, rightBarMat);
      rightBar.position.set(2.48, 2.0, 0);
      rightBar.rotation.z = 0.08;

      this.beatRings.push(leftBar, rightBar);
      archGroup.add(leftCol, rightCol, beam, leftBar, rightBar);
      this.vrOnlyGroup.add(archGroup);
    }

    // Distant target portal backdrop at Z = -15.6m
    const backWallGeo = new THREE.CylinderGeometry(16, 16, 9, 48, 1, true);
    const backWallMat = new THREE.MeshStandardMaterial({
      color: 0x0c1017,
      roughness: 0.85,
      metalness: 0.15,
      side: THREE.BackSide,
    });
    const backWall = new THREE.Mesh(backWallGeo, backWallMat);
    backWall.position.set(0, 4.2, -3);
    this.vrOnlyGroup.add(backWall);

    // Horizon spawn portal ring at Z = SPAWN_Z (-13.5m)
    const portalGeo = new THREE.TorusGeometry(1.35, 0.025, 12, 48);
    const portalMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.35,
    });
    const portalMesh = new THREE.Mesh(portalGeo, portalMat);
    portalMesh.position.set(0, 1.38, SPAWN_Z);
    this.vrOnlyGroup.add(portalMesh);
  }

  public setEnvironmentMode(mode: EnvironmentMode): void {
    this.mode = mode;
    if (mode === 'passthrough') {
      this.vrOnlyGroup.visible = false;
      this.scene.background = null;
      this.scene.fog = null;
      this.renderer.setClearColor(0x000000, 0);
    } else {
      this.vrOnlyGroup.visible = true;
      this.scene.background = this.vrBackground;
      this.scene.fog = this.vrFog;
      this.renderer.setClearColor(0x0a0d12, 1);
    }
  }

  public getEnvironmentMode(): EnvironmentMode {
    return this.mode;
  }

  /**
   * Pulses arena lighting and floor rails to the active workout BPM phase [0..1].
   */
  public updateBeatPulse(beatPhase: number, comboMultiplier: number): void {
    const pulse = Math.pow(Math.max(0, 1 - beatPhase), 2.4);
    const multBoost = Math.min(1, (comboMultiplier - 1) / 7) * 0.45;

    this.leftRailMat.emissiveIntensity = 0.65 + pulse * 0.8 + multBoost;
    this.rightRailMat.emissiveIntensity = 0.65 + pulse * 0.8 + multBoost;
    this.strikeArcMat.opacity = 0.55 + pulse * 0.38;

    this.overheadSpotLeft.intensity = 2.6 + pulse * 1.8 + multBoost * 2.0;
    this.overheadSpotRight.intensity = 2.6 + pulse * 1.8 + multBoost * 2.0;

    for (let i = 0; i < this.beatRings.length; i++) {
      const mat = this.beatRings[i].material as THREE.MeshBasicMaterial;
      mat.opacity = 0.38 + pulse * 0.48 + multBoost * 0.25;
    }
  }
}
