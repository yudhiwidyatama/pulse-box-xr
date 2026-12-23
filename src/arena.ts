import * as THREE from 'three';
import type { ArenaTheme, EnvironmentMode } from './types';

export const STRIKE_ZONE_Z = -0.58;
export const SPAWN_Z = -13.5;
export const LANE_X: readonly [number, number, number, number] = [-0.46, -0.17, 0.17, 0.46];

export const LEFT_COLOR = 0x0ea5e9; // Electric Sky Cyan
export const RIGHT_COLOR = 0xf97316; // Solar Vermilion
export const POWER_COLOR = 0xeab308; // Championship Gold

interface ArenaThemeConfig {
  bgHex: number;
  fogDensity: number;
  floorTile: string;
  floorSeam: string;
  floorGrid: string;
  floorRoughness: number;
  floorMetalness: number;
  runwayHex: number;
  runwayRoughness: number;
  runwayMetalness: number;
  pillarHex: number;
  pillarRoughness: number;
  pillarMetalness: number;
  ceilingLightHex: number;
  ceilingLightOpacity: number;
  backdropStops: [string, string, string, string];
  backdropGlowLeft: string;
  backdropGlowRight: string;
  backdropRibs: string;
  backdropHorizonLine: string;
  rooftopSkyline?: boolean;
  portalHex: number;
  portalHaloHex: number;
  envBgHex: number;
  envOverhead: [number, number, number];
  envFront: [number, number, number];
  envLeft: [number, number, number];
  envRight: [number, number, number];
  envBounceHex: number;
  envIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  keyHex: number;
  keyIntensity: number;
  rimHex: number;
  rimIntensity: number;
}

const ARENA_THEMES: Record<ArenaTheme, ArenaThemeConfig> = {
  midnight: {
    bgHex: 0x131d31,
    fogDensity: 0.024,
    floorTile: '#182438',
    floorSeam: '#263856',
    floorGrid: 'rgba(148, 163, 184, 0.14)',
    floorRoughness: 0.64,
    floorMetalness: 0.16,
    runwayHex: 0x1e2c44,
    runwayRoughness: 0.56,
    runwayMetalness: 0.22,
    pillarHex: 0x425470,
    pillarRoughness: 0.36,
    pillarMetalness: 0.52,
    ceilingLightHex: 0xdbeafe,
    ceilingLightOpacity: 0.72,
    backdropStops: ['#0f172a', '#1a2944', '#2a4168', '#1c2b45'],
    backdropGlowLeft: 'rgba(56, 189, 248, 0.16)',
    backdropGlowRight: 'rgba(249, 115, 22, 0.12)',
    backdropRibs: 'rgba(148, 197, 255, 0.08)',
    backdropHorizonLine: 'rgba(125, 211, 252, 0.22)',
    portalHex: 0x38bdf8,
    portalHaloHex: 0x7dd3fc,
    envBgHex: 0x22304a,
    envOverhead: [1.7, 1.9, 2.3],
    envFront: [1.4, 1.45, 1.45],
    envLeft: [0.35, 1.35, 2.1],
    envRight: [2.1, 0.95, 0.35],
    envBounceHex: 0x3b4d6b,
    envIntensity: 0.62,
    hemiSkyHex: 0xe0f2fe,
    hemiGroundHex: 0x3b4c68,
    hemiIntensity: 1.15,
    keyHex: 0xfffaf0,
    keyIntensity: 1.5,
    rimHex: 0x7dd3fc,
    rimIntensity: 1.15,
  },
  rooftop: {
    bgHex: 0x7bb4e3,
    fogDensity: 0.014,
    floorTile: '#475569',
    floorSeam: '#64748b',
    floorGrid: 'rgba(226, 232, 240, 0.16)',
    floorRoughness: 0.8,
    floorMetalness: 0.08,
    runwayHex: 0x243247,
    runwayRoughness: 0.68,
    runwayMetalness: 0.12,
    pillarHex: 0x94a3b8,
    pillarRoughness: 0.38,
    pillarMetalness: 0.42,
    ceilingLightHex: 0xfffbeb,
    ceilingLightOpacity: 0.65,
    backdropStops: ['#2b6cb0', '#60a5fa', '#bae6fd', '#8ab8e0'],
    backdropGlowLeft: 'rgba(255, 251, 235, 0.24)',
    backdropGlowRight: 'rgba(253, 224, 71, 0.18)',
    backdropRibs: 'rgba(255, 255, 255, 0.06)',
    backdropHorizonLine: 'rgba(240, 249, 255, 0.45)',
    rooftopSkyline: true,
    portalHex: 0x0284c7,
    portalHaloHex: 0xe0f2fe,
    envBgHex: 0x7aaee0,
    envOverhead: [1.9, 1.95, 1.85],
    envFront: [1.45, 1.45, 1.4],
    envLeft: [0.8, 1.35, 1.8],
    envRight: [1.7, 1.45, 1.1],
    envBounceHex: 0x64748b,
    envIntensity: 0.68,
    hemiSkyHex: 0xf0f9ff,
    hemiGroundHex: 0x64748b,
    hemiIntensity: 1.35,
    keyHex: 0xfff7ed,
    keyIntensity: 1.65,
    rimHex: 0xbae6fd,
    rimIntensity: 1.0,
  },
  championship: {
    bgHex: 0x1b150f,
    fogDensity: 0.024,
    floorTile: '#211c16',
    floorSeam: '#3f3322',
    floorGrid: 'rgba(251, 191, 36, 0.11)',
    floorRoughness: 0.62,
    floorMetalness: 0.18,
    runwayHex: 0x2a2219,
    runwayRoughness: 0.56,
    runwayMetalness: 0.24,
    pillarHex: 0x6c5739,
    pillarRoughness: 0.34,
    pillarMetalness: 0.56,
    ceilingLightHex: 0xfef3c7,
    ceilingLightOpacity: 0.78,
    backdropStops: ['#14100c', '#261d14', '#4d3719', '#241c14'],
    backdropGlowLeft: 'rgba(251, 191, 36, 0.18)',
    backdropGlowRight: 'rgba(249, 115, 22, 0.16)',
    backdropRibs: 'rgba(253, 230, 138, 0.08)',
    backdropHorizonLine: 'rgba(251, 191, 36, 0.28)',
    portalHex: 0xfbbf24,
    portalHaloHex: 0xfef08a,
    envBgHex: 0x2d2317,
    envOverhead: [2.0, 1.75, 1.3],
    envFront: [1.55, 1.4, 1.15],
    envLeft: [0.45, 1.35, 1.9],
    envRight: [2.2, 1.35, 0.45],
    envBounceHex: 0x4a3c2a,
    envIntensity: 0.64,
    hemiSkyHex: 0xfef3c7,
    hemiGroundHex: 0x443527,
    hemiIntensity: 1.15,
    keyHex: 0xfffbeb,
    keyIntensity: 1.55,
    rimHex: 0xfde68a,
    rimIntensity: 1.25,
  },
  rift: {
    bgHex: 0x110b22,
    fogDensity: 0.022,
    floorTile: '#171029',
    floorSeam: '#311f54',
    floorGrid: 'rgba(192, 132, 252, 0.14)',
    floorRoughness: 0.58,
    floorMetalness: 0.22,
    runwayHex: 0x1f1538,
    runwayRoughness: 0.52,
    runwayMetalness: 0.28,
    pillarHex: 0x4c3575,
    pillarRoughness: 0.34,
    pillarMetalness: 0.54,
    ceilingLightHex: 0xf3e8ff,
    ceilingLightOpacity: 0.72,
    backdropStops: ['#0b0618', '#1a0f33', '#3b1b63', '#19102d'],
    backdropGlowLeft: 'rgba(192, 132, 252, 0.22)',
    backdropGlowRight: 'rgba(244, 63, 94, 0.16)',
    backdropRibs: 'rgba(216, 180, 254, 0.08)',
    backdropHorizonLine: 'rgba(192, 132, 252, 0.34)',
    portalHex: 0xc084fc,
    portalHaloHex: 0xf472b6,
    envBgHex: 0x1e1136,
    envOverhead: [1.85, 1.45, 2.35],
    envFront: [1.5, 1.3, 1.75],
    envLeft: [1.45, 0.7, 2.2],
    envRight: [2.15, 0.65, 1.15],
    envBounceHex: 0x2e1f4d,
    envIntensity: 0.68,
    hemiSkyHex: 0xe9d5ff,
    hemiGroundHex: 0x3b265c,
    hemiIntensity: 1.25,
    keyHex: 0xfdf4ff,
    keyIntensity: 1.6,
    rimHex: 0xf472b6,
    rimIntensity: 1.3,
  },
};

export class CombatArena {
  public readonly root = new THREE.Group();
  private readonly vrOnlyGroup = new THREE.Group();
  private readonly sharedGuidesGroup = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;

  private readonly vrBackground = new THREE.Color(ARENA_THEMES.midnight.bgHex);
  private readonly vrFog = new THREE.FogExp2(
    ARENA_THEMES.midnight.bgHex,
    ARENA_THEMES.midnight.fogDensity
  );

  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private floorTex: THREE.CanvasTexture | null = null;
  private backdropTex: THREE.CanvasTexture | null = null;

  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private overheadSpotLeft!: THREE.PointLight;
  private overheadSpotRight!: THREE.PointLight;

  private leftRailMat!: THREE.MeshStandardMaterial;
  private rightRailMat!: THREE.MeshStandardMaterial;
  private strikeArcMat!: THREE.MeshBasicMaterial;
  private beatRings: THREE.Mesh[] = [];

  private floorMat!: THREE.MeshStandardMaterial;
  private stripMat!: THREE.MeshStandardMaterial;
  private pillarMat!: THREE.MeshStandardMaterial;
  private ceilingLightMat!: THREE.MeshBasicMaterial;
  private backWallMat!: THREE.MeshBasicMaterial;
  private portalMat!: THREE.MeshBasicMaterial;
  private portalHaloMat!: THREE.MeshBasicMaterial;

  private mode: EnvironmentMode = 'vr';
  private theme: ArenaTheme = 'midnight';

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;

    this.root.add(this.vrOnlyGroup);
    this.root.add(this.sharedGuidesGroup);
    this.scene.add(this.root);

    this.buildStudioEnvironment(ARENA_THEMES[this.theme]);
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
  private buildStudioEnvironment(cfg: ArenaThemeConfig): void {
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(cfg.envBgHex);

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

    // Overhead studio softbox
    addPanel(14, 14, [0, 6, 0], [Math.PI / 2, 0, 0], cfg.envOverhead);
    // Front-upper fill softbox for coach & incoming pads
    addPanel(10, 6, [0, 3.2, 6.5], [0, Math.PI, 0], cfg.envFront);
    // Left cool rim panel
    addPanel(12, 5, [-7, 2.5, -1], [0, Math.PI / 2, 0], cfg.envLeft);
    // Right warm rim panel
    addPanel(12, 5, [7, 2.5, -1], [0, -Math.PI / 2, 0], cfg.envRight);

    // Bounce floor
    const bounceGeo = new THREE.PlaneGeometry(18, 18);
    const bounceMat = new THREE.MeshBasicMaterial({ color: cfg.envBounceHex, side: THREE.DoubleSide });
    const bounceFloor = new THREE.Mesh(bounceGeo, bounceMat);
    bounceFloor.position.set(0, -1, 0);
    bounceFloor.rotation.x = -Math.PI / 2;
    envScene.add(bounceFloor);
    tempGeos.push(bounceGeo);
    tempMats.push(bounceMat);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const nextRT = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();

    const prevRT = this.envRenderTarget;
    this.envRenderTarget = nextRT;
    this.scene.environment = nextRT.texture;
    this.scene.environmentIntensity = cfg.envIntensity;
    if (prevRT) prevRT.dispose();

    for (const g of tempGeos) g.dispose();
    for (const m of tempMats) m.dispose();
  }

  private buildLighting(): void {
    const cfg = ARENA_THEMES[this.theme];

    this.hemiLight = new THREE.HemisphereLight(cfg.hemiSkyHex, cfg.hemiGroundHex, cfg.hemiIntensity);
    this.hemiLight.position.set(0, 6, 0);
    this.root.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(cfg.keyHex, cfg.keyIntensity);
    this.keyLight.position.set(1.6, 5.2, 3.2);
    this.root.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(cfg.rimHex, cfg.rimIntensity);
    this.rimLight.position.set(-1.2, 4.4, -6.5);
    this.root.add(this.rimLight);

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

  private createFloorGridTexture(cfg: ArenaThemeConfig): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = cfg.floorTile;
    ctx.fillRect(0, 0, size, size);

    // Subtle micro-grid lines
    ctx.strokeStyle = cfg.floorGrid;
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
    ctx.strokeStyle = cfg.floorSeam;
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

  private createArenaBackdropTexture(cfg: ArenaThemeConfig): THREE.CanvasTexture {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    // Equirectangular sphere mapping: 0.0 = zenith, 0.50 = horizon, 1.0 = nadir
    const vGrad = ctx.createLinearGradient(0, 0, 0, size);
    vGrad.addColorStop(0.0, cfg.backdropStops[0]);
    vGrad.addColorStop(0.32, cfg.backdropStops[1]);
    vGrad.addColorStop(0.5, cfg.backdropStops[2]);
    vGrad.addColorStop(0.65, cfg.backdropStops[3]);
    vGrad.addColorStop(1.0, cfg.backdropStops[3]);
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle radial left/right stage or sunlight glow near the horizon band
    const leftGlow = ctx.createRadialGradient(
      size * 0.25,
      size * 0.5,
      8,
      size * 0.25,
      size * 0.5,
      175
    );
    leftGlow.addColorStop(0, cfg.backdropGlowLeft);
    leftGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = leftGlow;
    ctx.fillRect(0, 0, size, size);

    const rightGlow = ctx.createRadialGradient(
      size * 0.75,
      size * 0.5,
      8,
      size * 0.75,
      size * 0.5,
      175
    );
    rightGlow.addColorStop(0, cfg.backdropGlowRight);
    rightGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rightGlow;
    ctx.fillRect(0, 0, size, size);

    if (cfg.rooftopSkyline) {
      // Soft atmospheric city-skyline silhouette along the sunlit horizon band
      ctx.fillStyle = 'rgba(51, 65, 85, 0.22)';
      const horizonY = size * 0.53;
      const heights = [20, 32, 16, 44, 26, 36, 18, 48, 28, 22, 38, 18, 34, 24, 42, 20];
      const w = size / heights.length;
      for (let i = 0; i < heights.length; i++) {
        const h = heights[i];
        ctx.fillRect(i * w + 1, horizonY - h, w - 2, h + 18);
      }
      ctx.fillStyle = 'rgba(254, 243, 199, 0.26)';
      ctx.beginPath();
      ctx.arc(size * 0.52, size * 0.42, 54, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Faint vertical architectural panel rib lines
      ctx.strokeStyle = cfg.backdropRibs;
      ctx.lineWidth = 2;
      for (let x = 0; x < size; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
      }
    }

    // Subtle horizontal horizon accent line
    ctx.strokeStyle = cfg.backdropHorizonLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, size * 0.52);
    ctx.lineTo(size, size * 0.52);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * Builds the enclosing Championship Combat Gym (hidden automatically in Quest 3 Mixed Reality).
   */
  private buildVrGymStudio(): void {
    const cfg = ARENA_THEMES[this.theme];

    // Procedural tiled athletic court floor
    const floorGeo = new THREE.CircleGeometry(18, 64);
    floorGeo.rotateX(-Math.PI / 2);
    this.floorTex = this.createFloorGridTexture(cfg);
    this.floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.floorTex,
      roughness: cfg.floorRoughness,
      metalness: cfg.floorMetalness,
    });
    const floor = new THREE.Mesh(floorGeo, this.floorMat);
    floor.position.y = 0;
    this.vrOnlyGroup.add(floor);

    // Lifted center combat runway strip
    const stripGeo = new THREE.PlaneGeometry(1.42, 15.5);
    stripGeo.rotateX(-Math.PI / 2);
    this.stripMat = new THREE.MeshStandardMaterial({
      color: cfg.runwayHex,
      roughness: cfg.runwayRoughness,
      metalness: cfg.runwayMetalness,
    });
    const strip = new THREE.Mesh(stripGeo, this.stripMat);
    strip.position.set(0, 0.001, -6.5);
    this.vrOnlyGroup.add(strip);

    // Brushed steel architectural arches & beat light portals down the runway
    this.pillarMat = new THREE.MeshStandardMaterial({
      color: cfg.pillarHex,
      roughness: cfg.pillarRoughness,
      metalness: cfg.pillarMetalness,
    });
    const ceilingLightGeo = new THREE.BoxGeometry(4.4, 0.05, 0.1);
    this.ceilingLightMat = new THREE.MeshBasicMaterial({
      color: cfg.ceilingLightHex,
      transparent: true,
      opacity: cfg.ceilingLightOpacity,
    });

    this.beatRings = [];
    const portalZs = [-3.0, -6.0, -9.0, -12.0, -15.0];
    for (let i = 0; i < portalZs.length; i++) {
      const z = portalZs[i];
      const archGroup = new THREE.Group();
      archGroup.position.set(0, 0, z);

      // Left & right angled structural columns
      const colGeo = new THREE.BoxGeometry(0.24, 4.2, 0.28);
      const leftCol = new THREE.Mesh(colGeo, this.pillarMat);
      leftCol.position.set(-2.65, 2.1, 0);
      leftCol.rotation.z = -0.08;

      const rightCol = new THREE.Mesh(colGeo, this.pillarMat);
      rightCol.position.set(2.65, 2.1, 0);
      rightCol.rotation.z = 0.08;

      // Overhead truss beam & soft luminous ceiling light bar
      const beamGeo = new THREE.BoxGeometry(5.6, 0.22, 0.28);
      const beam = new THREE.Mesh(beamGeo, this.pillarMat);
      beam.position.set(0, 4.15, 0);

      const ceilingFixture = new THREE.Mesh(ceilingLightGeo, this.ceilingLightMat);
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

    // Seamless 360° sky dome sphere backdrop (no open top seam in desktop or Quest 3 VR)
    const backWallGeo = new THREE.SphereGeometry(18.5, 48, 24);
    this.backdropTex = this.createArenaBackdropTexture(cfg);
    this.backWallMat = new THREE.MeshBasicMaterial({
      map: this.backdropTex,
      side: THREE.BackSide,
      fog: true,
    });
    const backWall = new THREE.Mesh(backWallGeo, this.backWallMat);
    backWall.position.set(0, 1.2, -2);
    this.vrOnlyGroup.add(backWall);

    // Horizon spawn portal ring + outer halo at Z = SPAWN_Z (-13.5m)
    const portalGeo = new THREE.TorusGeometry(1.35, 0.025, 12, 48);
    this.portalMat = new THREE.MeshBasicMaterial({
      color: cfg.portalHex,
      transparent: true,
      opacity: 0.55,
    });
    const portalMesh = new THREE.Mesh(portalGeo, this.portalMat);
    portalMesh.position.set(0, 1.38, SPAWN_Z);
    this.vrOnlyGroup.add(portalMesh);

    const portalHaloGeo = new THREE.TorusGeometry(1.48, 0.012, 8, 48);
    this.portalHaloMat = new THREE.MeshBasicMaterial({
      color: cfg.portalHaloHex,
      transparent: true,
      opacity: 0.28,
    });
    const portalHalo = new THREE.Mesh(portalHaloGeo, this.portalHaloMat);
    portalHalo.position.set(0, 1.38, SPAWN_Z);
    this.vrOnlyGroup.add(portalHalo);
  }

  public setTheme(theme: ArenaTheme): void {
    if (this.theme === theme) return;
    this.theme = theme;
    const cfg = ARENA_THEMES[theme];

    this.buildStudioEnvironment(cfg);

    this.hemiLight.color.setHex(cfg.hemiSkyHex);
    this.hemiLight.groundColor.setHex(cfg.hemiGroundHex);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.keyLight.color.setHex(cfg.keyHex);
    this.keyLight.intensity = cfg.keyIntensity;
    this.rimLight.color.setHex(cfg.rimHex);
    this.rimLight.intensity = cfg.rimIntensity;

    this.vrBackground.setHex(cfg.bgHex);
    this.vrFog.color.setHex(cfg.bgHex);
    this.vrFog.density = cfg.fogDensity;

    const prevFloorTex = this.floorTex;
    this.floorTex = this.createFloorGridTexture(cfg);
    this.floorMat.map = this.floorTex;
    this.floorMat.roughness = cfg.floorRoughness;
    this.floorMat.metalness = cfg.floorMetalness;
    this.floorMat.needsUpdate = true;
    if (prevFloorTex) prevFloorTex.dispose();

    this.stripMat.color.setHex(cfg.runwayHex);
    this.stripMat.roughness = cfg.runwayRoughness;
    this.stripMat.metalness = cfg.runwayMetalness;

    this.pillarMat.color.setHex(cfg.pillarHex);
    this.pillarMat.roughness = cfg.pillarRoughness;
    this.pillarMat.metalness = cfg.pillarMetalness;

    this.ceilingLightMat.color.setHex(cfg.ceilingLightHex);
    this.ceilingLightMat.opacity = cfg.ceilingLightOpacity;

    const prevBackdropTex = this.backdropTex;
    this.backdropTex = this.createArenaBackdropTexture(cfg);
    this.backWallMat.map = this.backdropTex;
    this.backWallMat.needsUpdate = true;
    if (prevBackdropTex) prevBackdropTex.dispose();

    this.portalMat.color.setHex(cfg.portalHex);
    this.portalHaloMat.color.setHex(cfg.portalHaloHex);

    if (this.mode === 'vr') {
      this.scene.background = this.vrBackground;
      this.scene.fog = this.vrFog;
      this.renderer.setClearColor(this.vrBackground, 1);
    }
  }

  public getTheme(): ArenaTheme {
    return this.theme;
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
      this.renderer.setClearColor(this.vrBackground, 1);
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
