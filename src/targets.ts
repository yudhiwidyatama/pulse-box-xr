import * as THREE from 'three';
import { LANE_X, LEFT_COLOR, POWER_COLOR, RIGHT_COLOR, STRIKE_ZONE_Z } from './arena';
import type {
  GloveState,
  HandSide,
  HeadPose,
  HeightTier,
  HitJudgment,
  LaneIndex,
  ObstacleType,
  PunchResult,
  PunchType,
} from './types';

export interface ActiveTarget {
  id: number;
  mesh: THREE.Group;
  timingRing: THREE.Mesh;
  shadow: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  hand: HandSide;
  punchType: PunchType;
  lane: LaneIndex;
  tier: HeightTier;
  power: boolean;
  hitTimeSec: number;
  approachSpeed: number;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  hitRadius: number;
  resolved: boolean;
}

export interface ActiveObstacle {
  id: number;
  mesh: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  frameMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  obstacleType: ObstacleType;
  hitTimeSec: number;
  approachSpeed: number;
  depthMeters: number;
  minX: number;
  maxX: number;
  minYOffset: number; // relative to calibratedHeight
  maxYOffset: number;
  clippedHead: boolean;
  resolved: boolean;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface FloatingPopup {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  velY: number;
  life: number;
  maxLife: number;
}

export interface ObstacleOutcome {
  cleared: boolean;
  obstacleType: ObstacleType;
  worldPos: THREE.Vector3;
}

/**
 * Squared distance between point P and line segment AB in 3D space.
 * Prevents high-velocity Quest 3 punches (8–12 m/s) from tunneling between frames.
 */
function distSqPointToSegment(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3
): number {
  const abX = b.x - a.x;
  const abY = b.y - a.y;
  const abZ = b.z - a.z;
  const apX = p.x - a.x;
  const apY = p.y - a.y;
  const apZ = p.z - a.z;

  const abLenSq = abX * abX + abY * abY + abZ * abZ;
  if (abLenSq < 1e-7) {
    return apX * apX + apY * apY + apZ * apZ;
  }
  const t = THREE.MathUtils.clamp((apX * abX + apY * abY + apZ * abZ) / abLenSq, 0, 1);
  const dx = p.x - (a.x + abX * t);
  const dy = p.y - (a.y + abY * t);
  const dz = p.z - (a.z + abZ * t);
  return dx * dx + dy * dy + dz * dz;
}

export class TargetAndObstacleManager {
  public readonly root = new THREE.Group();

  private activeTargets: ActiveTarget[] = [];
  private activeObstacles: ActiveObstacle[] = [];
  private particles: BurstParticle[] = [];
  private shockwaves: ShockwaveRing[] = [];
  private popups: FloatingPopup[] = [];

  private nextId = 1;
  private readonly faceTextureCache = new Map<string, THREE.CanvasTexture>();
  private readonly bannerTextureCache = new Map<ObstacleType, THREE.CanvasTexture>();
  private readonly shardGeo = new THREE.OctahedronGeometry(0.032, 0);
  private readonly shadowGeo: THREE.PlaneGeometry;
  private readonly blobShadowTex: THREE.CanvasTexture;

  public onTargetHit?: (result: PunchResult) => void;
  public onTargetMiss?: (hand: HandSide, punchType: PunchType, pos: THREE.Vector3) => void;
  public onObstacleResolved?: (outcome: ObstacleOutcome) => void;

  constructor(scene: THREE.Scene) {
    this.shadowGeo = new THREE.PlaneGeometry(1, 1);
    this.shadowGeo.rotateX(-Math.PI / 2);
    this.blobShadowTex = this.createBlobShadowTexture();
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
    grad.addColorStop(0, 'rgba(4, 8, 18, 0.56)');
    grad.addColorStop(0.55, 'rgba(4, 8, 18, 0.22)');
    grad.addColorStop(1, 'rgba(4, 8, 18, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public clearAll(): void {
    for (const t of this.activeTargets) this.root.remove(t.mesh);
    for (const o of this.activeObstacles) this.root.remove(o.mesh);
    for (const p of this.particles) this.root.remove(p.mesh);
    for (const s of this.shockwaves) this.root.remove(s.mesh);
    for (const f of this.popups) this.root.remove(f.sprite);

    this.activeTargets = [];
    this.activeObstacles = [];
    this.particles = [];
    this.shockwaves = [];
    this.popups = [];
  }

  public getActiveTargets(): readonly ActiveTarget[] {
    return this.activeTargets;
  }

  public getActiveObstacles(): readonly ActiveObstacle[] {
    return this.activeObstacles;
  }

  public spawnTarget(params: {
    hand: HandSide;
    punchType: PunchType;
    lane: LaneIndex;
    tier: HeightTier;
    power: boolean;
    hitTimeSec: number;
    approachSpeed: number;
    calibratedHeight: number;
    calibratedCenterX: number;
    songTimeSec: number;
  }): void {
    const {
      hand,
      punchType,
      lane,
      tier,
      power,
      hitTimeSec,
      approachSpeed,
      calibratedHeight,
      calibratedCenterX,
      songTimeSec,
    } = params;

    const x = calibratedCenterX + LANE_X[lane];
    const y = tier === 'head' ? calibratedHeight - 0.17 : calibratedHeight - 0.43;
    const timeUntilHit = hitTimeSec - songTimeSec;
    const z = STRIKE_ZONE_Z - timeUntilHit * approachSpeed;

    const { group, timingRing, shadow, shadowMat } = this.buildTargetPadMesh(hand, punchType, power);
    group.position.set(x, y, z);
    shadow.position.set(0, -y + 0.014, 0);
    this.root.add(group);

    this.activeTargets.push({
      id: this.nextId++,
      mesh: group,
      timingRing,
      shadow,
      shadowMat,
      hand,
      punchType,
      lane,
      tier,
      power,
      hitTimeSec,
      approachSpeed,
      position: new THREE.Vector3(x, y, z),
      prevPosition: new THREE.Vector3(x, y, z),
      hitRadius: power ? 0.275 : 0.24,
      resolved: false,
    });
  }

  public spawnObstacle(params: {
    obstacleType: ObstacleType;
    hitTimeSec: number;
    durationSec: number;
    approachSpeed: number;
    calibratedHeight: number;
    calibratedCenterX: number;
    songTimeSec: number;
  }): void {
    const {
      obstacleType,
      hitTimeSec,
      durationSec,
      approachSpeed,
      calibratedHeight,
      calibratedCenterX,
      songTimeSec,
    } = params;

    const depthMeters = Math.max(0.55, durationSec * approachSpeed);

    let minX = -0.82;
    let maxX = 0.82;
    let minYOffset = -0.21;
    let maxYOffset = 0.44;

    if (obstacleType === 'duck') {
      // Overhead squat barrier: player must lower head below (calibratedHeight - 0.23m)
      minX = -0.82;
      maxX = 0.82;
      minYOffset = -0.21;
      maxYOffset = 0.44;
    } else if (obstacleType === 'slip-left') {
      // Blocks Center & Right -> Player slips head to the LEFT (X < -0.16m)
      minX = -0.11;
      maxX = 0.82;
      minYOffset = -0.78;
      maxYOffset = 0.36;
    } else {
      // 'slip-right': Blocks Left & Center -> Player slips head to the RIGHT (X > +0.16m)
      minX = -0.82;
      maxX = 0.11;
      minYOffset = -0.78;
      maxYOffset = 0.36;
    }

    const width = maxX - minX;
    const height = maxYOffset - minYOffset;
    const centerX = calibratedCenterX + (minX + maxX) * 0.5;
    const centerY = calibratedHeight + (minYOffset + maxYOffset) * 0.5;
    const timeUntilArrive = hitTimeSec - songTimeSec;
    // Front face arrives at player head plane (Z = 0) at hitTimeSec
    const frontZ = -timeUntilArrive * approachSpeed;
    const centerZ = frontZ - depthMeters * 0.5;

    const { group, bodyMat, frameMat, shadow, shadowMat } = this.buildObstacleMesh(
      obstacleType,
      width,
      height,
      depthMeters
    );
    group.position.set(centerX, centerY, centerZ);
    shadow.position.set(0, -centerY + 0.013, 0);
    this.root.add(group);

    this.activeObstacles.push({
      id: this.nextId++,
      mesh: group,
      bodyMat,
      frameMat,
      shadow,
      shadowMat,
      obstacleType,
      hitTimeSec,
      approachSpeed,
      depthMeters,
      minX,
      maxX,
      minYOffset,
      maxYOffset,
      clippedHead: false,
      resolved: false,
    });
  }

  /**
   * Builds a 3D angled focus mitt / heavy strike target with directional chevron cues.
   */
  private buildTargetPadMesh(
    hand: HandSide,
    punchType: PunchType,
    power: boolean
  ): {
    group: THREE.Group;
    timingRing: THREE.Mesh;
    shadow: THREE.Mesh;
    shadowMat: THREE.MeshBasicMaterial;
  } {
    const outerGroup = new THREE.Group();
    const padPivot = new THREE.Group();

    const baseColor = hand === 'left' ? LEFT_COLOR : RIGHT_COLOR;
    const scale = power ? 1.16 : 1.0;

    // Pad cushion body
    const padRadius = 0.165 * scale;
    const padGeo = new THREE.CylinderGeometry(padRadius, padRadius * 1.06, 0.068, 28);
    padGeo.rotateX(Math.PI / 2);

    const rimMat = new THREE.MeshStandardMaterial({
      color: power ? POWER_COLOR : baseColor,
      emissive: baseColor,
      emissiveIntensity: power ? 0.65 : 0.42,
      roughness: 0.28,
      metalness: 0.25,
    });
    const padBody = new THREE.Mesh(padGeo, rimMat);
    padPivot.add(padBody);

    // High-contrast strike face decal (bullseye + directional glyph)
    const faceTex = this.getTargetFaceTexture(hand, punchType, power);
    const faceGeo = new THREE.CircleGeometry(padRadius * 0.94, 28);
    const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, toneMapped: false });
    const faceMesh = new THREE.Mesh(faceGeo, faceMat);
    faceMesh.position.z = 0.036;
    padPivot.add(faceMesh);

    // Power gold outer crown ring
    if (power) {
      const crownGeo = new THREE.TorusGeometry(padRadius * 1.14, 0.011, 10, 32);
      const crownMat = new THREE.MeshBasicMaterial({ color: POWER_COLOR });
      const crown = new THREE.Mesh(crownGeo, crownMat);
      padPivot.add(crown);
    }

    // Converging outer timing ring (shrinks onto rim as target reaches STRIKE_ZONE_Z)
    const timingGeo = new THREE.RingGeometry(padRadius * 1.02, padRadius * 1.1, 32);
    const timingMat = new THREE.MeshBasicMaterial({
      color: power ? POWER_COLOR : 0xf8fafc,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    const timingRing = new THREE.Mesh(timingGeo, timingMat);
    timingRing.position.z = 0.04;
    padPivot.add(timingRing);

    // Orient pad face & add 3D directional entry arrow for Hooks & Uppercuts
    if (punchType === 'hook') {
      const sign = hand === 'left' ? -1 : 1;
      // Rotate pad outward so glove must hook inward across body into strike face
      padPivot.rotation.y = sign * 1.08;

      // 3D curved entry fin on outer edge pointing inward
      const arrowGeo = new THREE.ConeGeometry(0.042, 0.11, 12);
      const arrowMat = new THREE.MeshBasicMaterial({ color: power ? POWER_COLOR : baseColor });
      const arrow = new THREE.Mesh(arrowGeo, arrowMat);
      arrow.position.set(sign * 0.18, 0, 0.08);
      arrow.rotation.z = sign * (Math.PI / 2);
      outerGroup.add(arrow);
    } else if (punchType === 'uppercut') {
      // Tilt strike face downward so glove must drive upward from below
      padPivot.rotation.x = 0.96;

      const arrowGeo = new THREE.ConeGeometry(0.044, 0.11, 12);
      const arrowMat = new THREE.MeshBasicMaterial({ color: power ? POWER_COLOR : baseColor });
      const arrow = new THREE.Mesh(arrowGeo, arrowMat);
      arrow.position.set(0, -0.19, 0.07);
      outerGroup.add(arrow);
    }

    // Subtle runway motion streamer behind target
    const trailGeo = new THREE.CylinderGeometry(0.012, 0.045, 0.65, 10);
    trailGeo.rotateX(Math.PI / 2);
    const trailMat = new THREE.MeshBasicMaterial({
      color: baseColor,
      transparent: true,
      opacity: 0.24,
    });
    const trail = new THREE.Mesh(trailGeo, trailMat);
    trail.position.z = -0.36;
    outerGroup.add(trail);

    // Flat ground blob shadow (attached to outerGroup so tilted hooks/uppercuts keep shadow horizontal)
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.blobShadowTex,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(this.shadowGeo, shadowMat);
    shadow.scale.set(0.48 * scale, 1, 0.48 * scale);
    outerGroup.add(shadow);

    outerGroup.add(padPivot);
    return { group: outerGroup, timingRing, shadow, shadowMat };
  }

  private getTargetFaceTexture(
    hand: HandSide,
    punchType: PunchType,
    power: boolean
  ): THREE.CanvasTexture {
    const key = `${hand}-${punchType}-${power ? 'pwr' : 'std'}`;
    const cached = this.faceTextureCache.get(key);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    const accent = hand === 'left' ? '#0ea5e9' : '#f97316';
    const lightAccent = hand === 'left' ? '#7dd3fc' : '#fdba74';

    // Dark matte target core
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();

    // Outer vivid ring
    ctx.strokeStyle = power ? '#eab308' : accent;
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(128, 128, 110, 0, Math.PI * 2);
    ctx.stroke();

    // Inner bullseye ring
    ctx.strokeStyle = lightAccent;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(128, 128, 66, 0, Math.PI * 2);
    ctx.stroke();

    // Center directional glyph
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (punchType === 'straight') {
      // Bullseye dot + L/R badge
      ctx.beginPath();
      ctx.arc(128, 128, 22, 0, Math.PI * 2);
      ctx.fill();
    } else if (punchType === 'hook') {
      // Bold inward hook chevron
      const dir = hand === 'left' ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(128 - dir * 32, 86);
      ctx.lineTo(128 + dir * 26, 128);
      ctx.lineTo(128 - dir * 32, 170);
      ctx.stroke();
    } else {
      // Bold upward uppercut chevron
      ctx.beginPath();
      ctx.moveTo(86, 152);
      ctx.lineTo(128, 96);
      ctx.lineTo(170, 152);
      ctx.stroke();
    }

    // Top small hand tag
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = power ? '#fde047' : lightAccent;
    ctx.fillText(hand === 'left' ? 'L' : 'R', 128, 52);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.faceTextureCache.set(key, tex);
    return tex;
  }

  private buildObstacleMesh(
    obstacleType: ObstacleType,
    width: number,
    height: number,
    depth: number
  ): {
    group: THREE.Group;
    bodyMat: THREE.MeshStandardMaterial;
    frameMat: THREE.MeshBasicMaterial;
    shadow: THREE.Mesh;
    shadowMat: THREE.MeshBasicMaterial;
  } {
    const group = new THREE.Group();

    const bodyGeo = new THREE.BoxGeometry(width, height, depth);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.34,
      roughness: 0.2,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    group.add(bodyMesh);

    // Crisp wireframe edge border so barrier bounds are razor-clear in VR and Passthrough
    const edgesGeo = new THREE.EdgesGeometry(bodyGeo);
    const frameMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    const lineMat = new THREE.LineBasicMaterial({ color: 0xfbbf24 });
    const edges = new THREE.LineSegments(edgesGeo, lineMat);
    group.add(edges);

    // Front warning banner label
    const bannerTex = this.getObstacleBannerTexture(obstacleType);
    const bannerW = Math.min(width * 0.86, 0.92);
    const bannerH = Math.min(height * 0.46, 0.24);
    const bannerGeo = new THREE.PlaneGeometry(bannerW, bannerH);
    const bannerMat = new THREE.MeshBasicMaterial({
      map: bannerTex,
      transparent: true,
    });
    const banner = new THREE.Mesh(bannerGeo, bannerMat);
    banner.position.z = depth * 0.5 + 0.006;
    group.add(banner);

    // Bottom hazard bar for squat walls
    if (obstacleType === 'duck') {
      const barGeo = new THREE.BoxGeometry(width + 0.02, 0.032, 0.04);
      const barMesh = new THREE.Mesh(barGeo, frameMat);
      barMesh.position.set(0, -height * 0.5, depth * 0.5);
      group.add(barMesh);
    }

    // Soft ground footprint shadow for barrier depth readability in VR and MR
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.blobShadowTex,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(this.shadowGeo, shadowMat);
    shadow.scale.set(width * 1.15, 1, depth * 1.15);
    group.add(shadow);

    return { group, bodyMat, frameMat, shadow, shadowMat };
  }

  private getObstacleBannerTexture(obstacleType: ObstacleType): THREE.CanvasTexture {
    const cached = this.bannerTextureCache.get(obstacleType);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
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
    this.bannerTextureCache.set(obstacleType, tex);
    return tex;
  }

  /**
   * Advances targets, obstacle walls, collision checks, particles, and 3D popups.
   */
  public update(
    dt: number,
    songTimeSec: number,
    gloves: Record<HandSide, GloveState>,
    head: HeadPose
  ): void {
    this.updateTargets(songTimeSec, gloves, head);
    this.updateObstacles(songTimeSec, head);
    this.updateEffects(dt);
  }

  private updateTargets(
    songTimeSec: number,
    gloves: Record<HandSide, GloveState>,
    head: HeadPose
  ): void {
    const relA = new THREE.Vector3();
    const relB = new THREE.Vector3();
    const origin = new THREE.Vector3(0, 0, 0);

    for (let i = this.activeTargets.length - 1; i >= 0; i--) {
      const target = this.activeTargets[i];
      if (target.resolved) continue;

      target.prevPosition.copy(target.position);

      // Keep vertical height dynamically aligned if player recalibrated standing pose mid-round
      const desiredY =
        target.tier === 'head'
          ? head.calibratedHeight - 0.17
          : head.calibratedHeight - 0.43;
      const desiredX = head.calibratedCenterX + LANE_X[target.lane];

      const timeUntilHit = target.hitTimeSec - songTimeSec;
      const z = STRIKE_ZONE_Z - timeUntilHit * target.approachSpeed;

      target.position.set(desiredX, desiredY, z);
      target.mesh.position.copy(target.position);

      // Keep blob shadow flush on floor and modulate opacity by distance and tier
      target.shadow.position.set(0, -desiredY + 0.014, 0);
      const fadeIn = THREE.MathUtils.clamp((z - -13.5) / 5.5, 0, 1);
      const tierBase = target.tier === 'body' ? 0.48 : 0.34;
      target.shadowMat.opacity = tierBase * fadeIn;

      // Animate shrinking timing ring as target approaches strike zone
      const approachFrac = THREE.MathUtils.clamp(
        1 - Math.abs(timeUntilHit) / 1.1,
        0,
        1
      );
      const ringScale = 1.65 - approachFrac * 0.65;
      target.timingRing.scale.setScalar(ringScale);

      // Only test collision once target is within reachable range [-1.35m .. +0.25m]
      if (z >= -1.35 && z <= 0.25) {
        const hitResult = this.evaluateGloveCollision(target, gloves, origin, relA, relB);
        if (hitResult) {
          target.resolved = true;
          this.root.remove(target.mesh);
          this.activeTargets.splice(i, 1);

          this.spawnHitBurst(
            hitResult.worldPos,
            hitResult.hand,
            hitResult.powerTarget,
            hitResult.judgment
          );
          this.spawnPopupText(hitResult);
          this.onTargetHit?.(hitResult);
          continue;
        }
      }

      // Missed target once it passes behind player's chest plane (Z > +0.32m)
      if (z > 0.32) {
        target.resolved = true;
        this.root.remove(target.mesh);
        this.activeTargets.splice(i, 1);
        this.spawnFloatingLabel('MISSED', target.position, '#ef4444');
        this.onTargetMiss?.(target.hand, target.punchType, target.position.clone());
      }
    }
  }

  private evaluateGloveCollision(
    target: ActiveTarget,
    gloves: Record<HandSide, GloveState>,
    origin: THREE.Vector3,
    relA: THREE.Vector3,
    relB: THREE.Vector3
  ): PunchResult | null {
    // Test matching hand first so simultaneous double-guard proximity always favors correct hand
    const order: HandSide[] =
      target.hand === 'left' ? ['left', 'right'] : ['right', 'left'];

    const radiusSq = target.hitRadius * target.hitRadius;

    for (const side of order) {
      const glove = gloves[side];
      if (!glove.connected) continue;
      // Relative swept segment from previous frame to current frame
      relA.subVectors(glove.prevPosition, target.prevPosition);
      relB.subVectors(glove.position, target.position);

      const dSq = distSqPointToSegment(origin, relA, relB);
      if (dSq > radiusSq) continue;

      const speed = glove.speed;
      const vel = glove.velocity;

      // Minimum active punch speed (prevents passive guard resting from popping targets)
      if (speed < 1.25) {
        return {
          judgment: 'WEAK',
          points: 25,
          speed,
          powerPct: Math.round(THREE.MathUtils.clamp((speed / 6.0) * 100, 5, 25)),
          hand: side,
          punchType: target.punchType,
          powerTarget: target.power,
          worldPos: target.position.clone(),
        };
      }

      // Check wrong hand
      if (side !== target.hand) {
        return {
          judgment: 'WRONG_HAND',
          points: 0,
          speed,
          powerPct: Math.round(THREE.MathUtils.clamp((speed / 6.0) * 100, 10, 100)),
          hand: side,
          punchType: target.punchType,
          powerTarget: target.power,
          worldPos: target.position.clone(),
        };
      }

      // Directional velocity alignment check (Jab/Cross vs Hook vs Uppercut)
      let validDirection = false;
      if (target.punchType === 'straight') {
        validDirection = vel.z < -0.9 || -vel.z / Math.max(0.01, speed) > 0.38;
      } else if (target.punchType === 'hook') {
        // Left hook swings left-to-right (+X); Right hook swings right-to-left (-X)
        const inwardVel = side === 'left' ? vel.x : -vel.x;
        validDirection = inwardVel > 0.72 || inwardVel - vel.z * 0.32 > 0.95;
      } else {
        // Uppercut drives upward (+Y)
        validDirection = vel.y > 0.72 || vel.y - vel.z * 0.28 > 0.95;
      }

      const powerPct = Math.round(THREE.MathUtils.clamp(((speed - 1.0) / 5.2) * 100, 18, 100));
      const timingDist = Math.abs(target.position.z - STRIKE_ZONE_Z);

      if (!validDirection) {
        return {
          judgment: 'BAD_ANGLE',
          points: 60,
          speed,
          powerPct,
          hand: side,
          punchType: target.punchType,
          powerTarget: target.power,
          worldPos: target.position.clone(),
        };
      }

      let judgment: HitJudgment = 'GOOD';
      let basePoints = 110;
      if (timingDist <= 0.24 && speed >= 2.6) {
        judgment = 'PERFECT';
        basePoints = 200;
      } else if (timingDist <= 0.42 && speed >= 1.8) {
        judgment = 'GREAT';
        basePoints = 150;
      }

      const powerBonus = Math.round((powerPct / 100) * 80);
      const powerPadMult = target.power ? 2 : 1;

      return {
        judgment,
        points: (basePoints + powerBonus) * powerPadMult,
        speed,
        powerPct,
        hand: side,
        punchType: target.punchType,
        powerTarget: target.power,
        worldPos: target.position.clone(),
      };
    }

    return null;
  }

  private updateObstacles(songTimeSec: number, head: HeadPose): void {
    for (let i = this.activeObstacles.length - 1; i >= 0; i--) {
      const obs = this.activeObstacles[i];
      if (obs.resolved) continue;

      const worldMinX = head.calibratedCenterX + obs.minX;
      const worldMaxX = head.calibratedCenterX + obs.maxX;
      const worldMinY = head.calibratedHeight + obs.minYOffset;
      const worldMaxY = head.calibratedHeight + obs.maxYOffset;

      const timeUntilArrive = obs.hitTimeSec - songTimeSec;
      const frontZ = -timeUntilArrive * obs.approachSpeed;
      const backZ = frontZ - obs.depthMeters;
      const centerZ = (frontZ + backZ) * 0.5;

      const centerY = (worldMinY + worldMaxY) * 0.5;
      obs.mesh.position.set(
        (worldMinX + worldMaxX) * 0.5,
        centerY,
        centerZ
      );
      obs.shadow.position.set(0, -centerY + 0.013, 0);

      // Live clearance feedback: check if player's head XY is currently clear of barrier
      const headClearXY =
        head.position.x < worldMinX - 0.04 ||
        head.position.x > worldMaxX + 0.04 ||
        head.position.y < worldMinY - 0.02 ||
        head.position.y > worldMaxY + 0.04;

      if (obs.clippedHead) {
        obs.bodyMat.color.setHex(0xef4444);
        obs.bodyMat.emissive.setHex(0xb91c1c);
      } else if (headClearXY && frontZ > -3.5) {
        // Turn Emerald Teal to confirm player's squat or side-slip depth is safe!
        obs.bodyMat.color.setHex(0x10b981);
        obs.bodyMat.emissive.setHex(0x059669);
        obs.frameMat.color.setHex(0x34d399);
      } else {
        obs.bodyMat.color.setHex(0xf59e0b);
        obs.bodyMat.emissive.setHex(0xd97706);
        obs.frameMat.color.setHex(0xfbbf24);
      }

      // Check head intersection while barrier spans player's head Z plane
      const headZ = head.position.z;
      if (frontZ >= headZ - 0.14 && backZ <= headZ + 0.14) {
        if (!headClearXY) {
          obs.clippedHead = true;
        }
      }

      // Resolve once back edge passes behind player
      if (backZ > headZ + 0.22) {
        obs.resolved = true;
        this.root.remove(obs.mesh);
        this.activeObstacles.splice(i, 1);

        const cleared = !obs.clippedHead;
        const popupPos = new THREE.Vector3(
          head.calibratedCenterX,
          head.calibratedHeight - 0.12,
          STRIKE_ZONE_Z
        );

        if (cleared) {
          const text =
            obs.obstacleType === 'duck' ? 'SQUAT CLEAR! +250' : 'SLIP CLEAR! +250';
          this.spawnFloatingLabel(text, popupPos, '#34d399');
        } else {
          this.spawnFloatingLabel('WALL HIT!', popupPos, '#ef4444');
        }

        this.onObstacleResolved?.({
          cleared,
          obstacleType: obs.obstacleType,
          worldPos: popupPos,
        });
      }
    }
  }

  private spawnHitBurst(
    pos: THREE.Vector3,
    hand: HandSide,
    power: boolean,
    judgment: HitJudgment
  ): void {
    const colorHex =
      judgment === 'WRONG_HAND'
        ? 0xef4444
        : power
          ? POWER_COLOR
          : hand === 'left'
            ? LEFT_COLOR
            : RIGHT_COLOR;

    // Expanding shockwave ring
    const ringGeo = new THREE.RingGeometry(0.11, 0.16, 28);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.copy(pos);
    this.root.add(ringMesh);
    this.shockwaves.push({
      mesh: ringMesh,
      mat: ringMat,
      life: 0,
      maxLife: power ? 0.42 : 0.3,
    });

    // Shatter shards
    const count = judgment === 'WEAK' ? 5 : power ? 18 : 11;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex });
      const shard = new THREE.Mesh(this.shardGeo, mat);
      shard.position.copy(pos);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.3;
      const radialSpeed = 1.4 + Math.random() * (power ? 3.2 : 2.1);
      const vel = new THREE.Vector3(
        Math.cos(angle) * radialSpeed,
        Math.sin(angle) * radialSpeed + 0.6,
        -(1.2 + Math.random() * 2.4)
      );
      const rotVel = new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      );
      this.root.add(shard);
      this.particles.push({
        mesh: shard,
        vel,
        rotVel,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.18,
      });
    }
  }

  private spawnPopupText(res: PunchResult): void {
    let label = `${res.judgment} +${res.points}`;
    let color = '#38bdf8';

    if (res.judgment === 'PERFECT') {
      label = `PERFECT +${res.points} · ${res.speed.toFixed(1)}m/s`;
      color = res.powerTarget ? '#fde047' : '#38bdf8';
    } else if (res.judgment === 'GREAT') {
      label = `GREAT +${res.points}`;
      color = '#34d399';
    } else if (res.judgment === 'GOOD') {
      label = `GOOD +${res.points}`;
      color = '#e2e8f0';
    } else if (res.judgment === 'BAD_ANGLE') {
      label =
        res.punchType === 'hook'
          ? 'HOOK INWARD! +60'
          : res.punchType === 'uppercut'
            ? 'DRIVE UP! +60'
            : 'PUNCH STRAIGHT! +60';
      color = '#fbbf24';
    } else if (res.judgment === 'WRONG_HAND') {
      label = 'WRONG GLOVE';
      color = '#ef4444';
    } else if (res.judgment === 'WEAK') {
      label = 'PUNCH HARDER!';
      color = '#94a3b8';
    }

    this.spawnFloatingLabel(label, res.worldPos, color);
  }

  public triggerHitEffects(result: PunchResult): void {
    this.spawnHitBurst(result.worldPos, result.hand, result.powerTarget, result.judgment);
    this.spawnPopupText(result);
  }

  public spawnFloatingLabel(text: string, pos: THREE.Vector3, hexColor: string): void {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;

    ctx.font = '800 36px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.strokeStyle = 'rgba(10, 13, 18, 0.9)';
    ctx.lineWidth = 10;
    ctx.strokeText(text, 256, 48);

    ctx.fillStyle = hexColor;
    ctx.fillText(text, 256, 48);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(pos.x * 0.68, pos.y + 0.16, Math.min(pos.z, STRIKE_ZONE_Z - 0.08));
    sprite.scale.set(0.68, 0.13, 1);
    this.root.add(sprite);

    this.popups.push({
      sprite,
      mat,
      velY: 0.42,
      life: 0,
      maxLife: 0.68,
    });
  }

  private updateEffects(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life += dt;
      const t = s.life / s.maxLife;
      if (t >= 1) {
        this.root.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mat.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      s.mesh.scale.setScalar(1 + t * 2.6);
      s.mat.opacity = (1 - t) * 0.85;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      const t = p.life / p.maxLife;
      if (t >= 1) {
        this.root.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 5.8 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.scale.setScalar(1 - t * 0.8);
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const f = this.popups[i];
      f.life += dt;
      const t = f.life / f.maxLife;
      if (t >= 1) {
        this.root.remove(f.sprite);
        f.mat.map?.dispose();
        f.mat.dispose();
        this.popups.splice(i, 1);
        continue;
      }
      f.sprite.position.y += f.velY * dt;
      f.mat.opacity = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
    }
  }
}
