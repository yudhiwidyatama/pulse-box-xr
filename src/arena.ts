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

  private readonly vrBackground = new THREE.Color(0x131d31);
  private readonly vrFog = new THREE.FogExp2(0x131d31, 0.024);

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

    this.buildStudioEnvironment();
    this.buildLighting();
    this.buildSharedMixedRealityGuides();
    this.buildVrGymStudio();
    this.setEnvironmentMode('vr');
  }

  /**
   * Bakes a lightweight procedural studio softbox environment map via PMREMGenerator
   * so metallic/leather surfaces (coach, gloves, arches) catch realistic reflections
   * in both Full VR and Quest 3 Mixed Reality Passthrough.
   */
  private buildStudioEnvironment(): void {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x22304a);

    const tempGeos: THREE.BufferGeometry[] = [];
    const tempMats: THREE.Material[] = [];

    const addPanel = (
      width: number,
      height: number,
      pos: [number, number, number],
      rot: [number, number, number],
      rgb: [number, number, number]
    ) => {
      const geo = new THREE.PlaneGeometry(width, height);
      const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      mat.color.setRGB(rgb[0], rgb[1], rgb[2]);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.rotation.set(rot[0], rot[1], rot[2]);
      envScene.add(mesh);
      tempGeos.push(geo);
      tempMats.push(mat);
    };

    // Overhead cool-neutral softbox
    addPanel(14, 14, [0, 6, 0], [Math.PI / 2, 0, 0], [1.7, 1.9, 2.3]);
    // Front-upper fill softbox for coach & incoming pads
    addPanel(10, 6, [0, 3.2, 6.5], [0, Math.PI, 0], [1.4, 1.45, 1.45]);
    // Left cyan rim panel
    addPanel(12, 5, [-7, 2.5, -1], [0, Math.PI / 2, 0], [0.35, 1.35, 2.1]);
    // Right warm vermilion rim panel
    addPanel(12, 5, [7, 2.5, -1], [0, -Math.PI / 2, 0], [2.1, 0.95, 0.35]);

    // Lifted slate bounce floor
    const bounceGeo = new THREE.PlaneGeometry(18, 18);
    const bounceMat = new THREE.MeshBasicMaterial({ color: 0x3b4d6b, side: THREE.DoubleSide });
    const bounceFloor = new THREE.Mesh(bounceGeo, bounceMat);
    bounceFloor.position.set(0, -1, 0);
    bounceFloor.rotation.x = -Math.PI / 2;
    envScene.add(bounceFloor);
    tempGeos.push(bounceGeo);
    tempMats.push(bounceMat);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envRT = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = envRT.texture;
    this.scene.environmentIntensity = 0.62;
    pmrem.dispose();

    for (const g of tempGeos) g.dispose();
    for (const m of tempMats) m.dispose();
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x3b4c68, 1.15);
    hemi.position.set(0, 6, 0);
    this.root.add(hemi);

    const keyDir = new THREE.DirectionalLight(0xfffaf0, 1.5);
    keyDir.position.set(1.6, 5.2, 3.2);
    this.root.add(keyDir);

    const rimDir = new THREE.DirectionalLight(0x7dd3fc, 1.15);
    rimDir.position.set(-1.2, 4.4, -6.5);
    this.root.add(rimDir);

    this.overheadSpotLeft = new THREE.PointLight(LEFT_COLOR, 6.0, 18, 1.4);
    this.overheadSpotLeft.position.set(-2.4, 3.5, -3.2);
    this.root.add(this.overheadSpotLeft);

    this.overheadSpotRight = new THREE.PointLight(RIGHT_COLOR, 6.0, 18, 1.4);
    this.overheadSpotRight.position.set(2.4, 3.5, -3.2);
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
  private createFloorGridTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#182438';
    ctx.fillRect(0, 0, size, size);

    // Subtle micro-grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 2;
    const subStep = size / 8;
    for (let i = 1; i < 8; i++) {
      const p = i * subStep;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    // Crisp outer tile seam border
    ctx.strokeStyle = '#263856';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 16);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createArenaBackdropTexture(): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const vGrad = ctx.createLinearGradient(0, 0, 0, size);
    vGrad.addColorStop(0.0, '#0f172a');
    vGrad.addColorStop(0.42, '#1a2944');
    vGrad.addColorStop(0.68, '#2a4168');
    vGrad.addColorStop(1.0, '#1c2b45');
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle radial cyan & warm amber stage glow near the horizon band
    const cyanGlow = ctx.createRadialGradient(size * 0.25, size * 0.66, 8, size * 0.25, size * 0.66, 170);
    cyanGlow.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
    cyanGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = cyanGlow;
    ctx.fillRect(0, 0, size, size);

    const warmGlow = ctx.createRadialGradient(size * 0.75, size * 0.66, 8, size * 0.75, size * 0.66, 170);
    warmGlow.addColorStop(0, 'rgba(249, 115, 22, 0.12)');
    warmGlow.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = warmGlow;
    ctx.fillRect(0, 0, size, size);

    // Faint vertical architectural panel rib lines
    ctx.strokeStyle = 'rgba(148, 197, 255, 0.08)';
    ctx.lineWidth = 2;
    for (let x = 0; x < size; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }

    // Subtle horizontal horizon accent line
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, size * 0.68);
    ctx.lineTo(size, size * 0.68);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildVrGymStudio(): void {
    // Procedural tiled athletic court floor
    const floorGeo = new THREE.CircleGeometry(18, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.createFloorGridTexture(),
      roughness: 0.64,
      metalness: 0.16,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = 0;
    this.vrOnlyGroup.add(floor);

    // Lifted center combat runway strip
    const stripGeo = new THREE.PlaneGeometry(1.42, 15.5);
    stripGeo.rotateX(-Math.PI / 2);
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0x1e2c44,
      roughness: 0.56,
      metalness: 0.22,
    });
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.position.set(0, 0.001, -6.5);
    this.vrOnlyGroup.add(strip);

    // Brushed steel architectural arches & beat light portals down the runway
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x425470,
      roughness: 0.36,
      metalness: 0.52,
    });
    const ceilingLightGeo = new THREE.BoxGeometry(4.4, 0.05, 0.1);
    const ceilingLightMat = new THREE.MeshBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.72,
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

      // Overhead truss beam & soft luminous ceiling light bar
      const beamGeo = new THREE.BoxGeometry(5.6, 0.22, 0.28);
      const beam = new THREE.Mesh(beamGeo, pillarMat);
      beam.position.set(0, 4.15, 0);

      const ceilingFixture = new THREE.Mesh(ceilingLightGeo, ceilingLightMat);
      ceilingFixture.position.set(0, 4.01, 0);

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
      archGroup.add(leftCol, rightCol, beam, ceilingFixture, leftBar, rightBar);
      this.vrOnlyGroup.add(archGroup);
    }

    // Luminous gradient studio backdrop cylinder at Z = -15.6m
    const backWallGeo = new THREE.CylinderGeometry(16.5, 16.5, 10, 48, 1, true);
    const backWallMat = new THREE.MeshBasicMaterial({
      map: this.createArenaBackdropTexture(),
      side: THREE.BackSide,
      fog: true,
    });
    const backWall = new THREE.Mesh(backWallGeo, backWallMat);
    backWall.position.set(0, 4.6, -3);
    this.vrOnlyGroup.add(backWall);

    // Horizon spawn portal ring + outer halo at Z = SPAWN_Z (-13.5m)
    const portalGeo = new THREE.TorusGeometry(1.35, 0.025, 12, 48);
    const portalMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
    });
    const portalMesh = new THREE.Mesh(portalGeo, portalMat);
    portalMesh.position.set(0, 1.38, SPAWN_Z);
    this.vrOnlyGroup.add(portalMesh);

    const portalHaloGeo = new THREE.TorusGeometry(1.48, 0.012, 8, 48);
    const portalHaloMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.28,
    });
    const portalHalo = new THREE.Mesh(portalHaloGeo, portalHaloMat);
    portalHalo.position.set(0, 1.38, SPAWN_Z);
    this.vrOnlyGroup.add(portalHalo);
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
      this.renderer.setClearColor(0x131d31, 1);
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

    this.overheadSpotLeft.intensity = 5.2 + pulse * 3.4 + multBoost * 3.2;
    this.overheadSpotRight.intensity = 5.2 + pulse * 3.4 + multBoost * 3.2;

    for (let i = 0; i < this.beatRings.length; i++) {
      const mat = this.beatRings[i].material as THREE.MeshBasicMaterial;
      mat.opacity = 0.38 + pulse * 0.48 + multBoost * 0.25;
    }
  }
}
