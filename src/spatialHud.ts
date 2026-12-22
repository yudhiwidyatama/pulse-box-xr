import * as THREE from 'three';
import type { EnvironmentMode, GamePhase, HeadPose, SessionStats } from './types';

export type SpatialActionId =
  | 'restart'
  | 'next-routine'
  | 'toggle-env'
  | 'calibrate'
  | 'resume'
  | 'main-menu';

interface SpatialButton {
  id: SpatialActionId;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  label: string;
}

export interface SpatialButtonHit {
  id: SpatialActionId;
  point: THREE.Vector3;
  distance: number;
}

export class SpatialHud {
  public readonly root = new THREE.Group();

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly boardMesh: THREE.Mesh;

  private readonly menuActionGroup = new THREE.Group();
  private readonly pauseActionGroup = new THREE.Group();
  private readonly menuButtons: SpatialButton[] = [];
  private readonly pauseButtons: SpatialButton[] = [];
  private readonly raycaster = new THREE.Raycaster();

  private lastRedrawTime = 0;
  public onSpatialAction?: (action: SpatialActionId) => void;

  constructor(scene: THREE.Scene) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 360;
    this.ctx = this.canvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;

    const boardGeo = new THREE.PlaneGeometry(1.95, 0.685);
    const boardMat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      toneMapped: false,
    });
    this.boardMesh = new THREE.Mesh(boardGeo, boardMat);
    // Slight downward tilt toward standing boxer
    this.boardMesh.rotation.x = 0.14;
    this.root.add(this.boardMesh);

    this.buildSpatialActionButtons();
    this.root.add(this.menuActionGroup, this.pauseActionGroup);
    this.pauseActionGroup.visible = false;
    this.root.position.set(0, 2.22, -3.35);

    scene.add(this.root);
  }

  private createButtonRow(
    group: THREE.Group,
    targetList: SpatialButton[],
    defs: Array<{ id: SpatialActionId; label: string; x: number; accent: string }>
  ): void {
    for (const def of defs) {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 96;
      const cx = c.getContext('2d')!;
      cx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      cx.beginPath();
      cx.roundRect(6, 6, 308, 84, 16);
      cx.fill();
      cx.strokeStyle = def.accent;
      cx.lineWidth = 5;
      cx.stroke();

      cx.fillStyle = '#f8fafc';
      cx.font = '800 25px system-ui, sans-serif';
      cx.textAlign = 'center';
      cx.textBaseline = 'middle';
      cx.fillText(def.label, 160, 49);

      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const geo = new THREE.PlaneGeometry(0.4, 0.12);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(def.x, -0.47, 0.08);
      group.add(mesh);
      targetList.push({ id: def.id, mesh, material: mat, label: def.label });
    }
  }

  /**
   * Builds 3D clickable buttons suspended in front of the player between rounds or when paused in XR
   * so Meta Quest 3 players never have to remove their headset to resume, replay, or return to menu.
   */
  private buildSpatialActionButtons(): void {
    this.createButtonRow(this.menuActionGroup, this.menuButtons, [
      { id: 'restart', label: 'START / REPLAY', x: -0.66, accent: '#0ea5e9' },
      { id: 'next-routine', label: 'NEXT WORKOUT', x: -0.22, accent: '#f97316' },
      { id: 'toggle-env', label: 'MR / VR ARENA', x: 0.22, accent: '#eab308' },
      { id: 'calibrate', label: 'CALIBRATE HEIGHT', x: 0.66, accent: '#34d399' },
    ]);

    this.createButtonRow(this.pauseActionGroup, this.pauseButtons, [
      { id: 'resume', label: 'RESUME', x: -0.66, accent: '#34d399' },
      { id: 'restart', label: 'RESTART', x: -0.22, accent: '#0ea5e9' },
      { id: 'toggle-env', label: 'MR / VR ARENA', x: 0.22, accent: '#eab308' },
      { id: 'main-menu', label: 'MAIN MENU', x: 0.66, accent: '#f43f5e' },
    ]);
  }

  private getActiveButtonSet(): SpatialButton[] | null {
    if (this.pauseActionGroup.visible) return this.pauseButtons;
    if (this.menuActionGroup.visible) return this.menuButtons;
    return null;
  }

  public raycastButtons(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): SpatialButtonHit | null {
    const activeButtons = this.getActiveButtonSet();
    if (!activeButtons) return null;
    this.raycaster.set(rayOrigin, rayDir);
    const meshes = activeButtons.map((b) => b.mesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (hits.length === 0) return null;

    const found = activeButtons.find((b) => b.mesh === hits[0].object);
    if (!found) return null;
    return {
      id: found.id,
      point: hits[0].point.clone(),
      distance: hits[0].distance,
    };
  }

  public setHoveredButtons(hoveredIds: ReadonlySet<SpatialActionId>): void {
    const activeButtons = this.getActiveButtonSet();
    for (const btn of [...this.menuButtons, ...this.pauseButtons]) {
      const hovered = Boolean(activeButtons?.includes(btn) && hoveredIds.has(btn.id));
      const targetScale = hovered ? 1.08 : 1.0;
      btn.mesh.scale.set(targetScale, targetScale, 1);
      btn.material.color.setHex(hovered ? 0xfffbeb : 0xffffff);
      btn.material.opacity = hovered ? 1.0 : 0.9;
    }
  }

  public handleControllerRay(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): boolean {
    const hit = this.raycastButtons(rayOrigin, rayDir);
    if (hit) {
      this.onSpatialAction?.(hit.id);
      return true;
    }
    return false;
  }

  public update(
    nowSec: number,
    phase: GamePhase,
    routineName: string,
    envMode: EnvironmentMode,
    stats: SessionStats,
    head: HeadPose,
    inXr: boolean,
    stanceLabel = 'ORTHODOX',
    sitFit = false,
    streakDays = 0,
    handTracking = false,
    pinchHoldProgress = 0
  ): void {
    // Anchor HUD height gently above player's calibrated standing line of sight
    this.root.position.set(
      head.calibratedCenterX,
      head.calibratedHeight + 0.56,
      -3.25
    );

    // Show interactive 3D XR buttons when in XR (pause row when paused, menu row in lobby/summary)
    this.pauseActionGroup.visible = inXr && phase === 'paused';
    this.menuActionGroup.visible = inXr && (phase === 'lobby' || phase === 'summary');

    // Redraw canvas texture at ~20 FPS for crisp telemetry with minimal GPU upload overhead
    if (nowSec - this.lastRedrawTime < 0.05) return;
    this.lastRedrawTime = nowSec;

    this.drawScoreboard(
      phase,
      routineName,
      envMode,
      stats,
      head,
      stanceLabel,
      sitFit,
      streakDays,
      handTracking,
      pinchHoldProgress
    );
    this.texture.needsUpdate = true;
  }

  private drawScoreboard(
    phase: GamePhase,
    routineName: string,
    envMode: EnvironmentMode,
    stats: SessionStats,
    head: HeadPose,
    activeStanceLabel: string,
    sitFit: boolean,
    streakDays: number,
    handTracking = false,
    pinchHoldProgress = 0
  ): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 1024, 360);

    // Main translucent carbon slate panel
    ctx.fillStyle = 'rgba(12, 16, 23, 0.86)';
    ctx.beginPath();
    ctx.roundRect(16, 14, 992, 332, 24);
    ctx.fill();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Top Header Bar: Routine Name + Stance + Environment Badge + Streak
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.textAlign = 'left';
    const sitTag = sitFit ? '  ·  SIT FIT' : '';
    ctx.fillText(
      `PULSE BOX XR  ·  ${routineName.toUpperCase()}  ·  ${activeStanceLabel}${sitTag}`,
      48,
      54,
      525
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = envMode === 'passthrough' ? '#34d399' : '#38bdf8';
    const modeLabel =
      envMode === 'passthrough' ? 'MR PASSTHROUGH' : 'VR STUDIO';
    const handsTag = handTracking ? '  ·  HANDS' : '';
    const streakText = streakDays > 0 ? `  ·  ${streakDays}D STREAK` : '';
    ctx.fillText(
      `${modeLabel}${handsTag}${streakText}  ·  ${head.calibratedHeight.toFixed(2)}m`,
      976,
      54,
      395
    );

    // Divider line
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(44, 74);
    ctx.lineTo(980, 74);
    ctx.stroke();

    // Four core metrics row: SCORE | STREAK & MULT | TIME | KCAL
    const remaining =
      stats.durationSeconds > 0
        ? Math.max(0, stats.durationSeconds - stats.elapsedSeconds)
        : stats.elapsedSeconds;
    const mins = Math.floor(remaining / 60);
    const secs = Math.floor(remaining % 60);
    const timeStr = `${mins}:${secs.toString().padStart(2, '0')}`;

    this.drawMetricBlock(ctx, 52, 98, 'SCORE', stats.score.toLocaleString(), '#f8fafc', 230);
    this.drawMetricBlock(
      ctx,
      305,
      98,
      'STREAK / MULT',
      `${stats.combo}  (${stats.multiplier}x)`,
      stats.multiplier >= 4 ? '#fde047' : '#38bdf8',
      245
    );
    this.drawMetricBlock(
      ctx,
      575,
      98,
      stats.durationSeconds > 0 ? 'ROUND TIME' : 'ELAPSED',
      timeStr,
      '#f8fafc',
      175
    );
    this.drawMetricBlock(
      ctx,
      770,
      98,
      'CALORIES',
      `${stats.kcalBurned.toFixed(1)} kcal`,
      '#fb923c',
      200
    );

    // Coach Callout Banner
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.beginPath();
    ctx.roundRect(44, 212, 936, 62, 14);
    ctx.fill();

    let bannerText = stats.currentCallout || 'HANDS UP · CHIN TUCKED · HIT ON THE BEAT';
    if (pinchHoldProgress > 0.1) {
      const pct = Math.min(100, Math.round(pinchHoldProgress * 100));
      const actionWord = phase === 'paused' ? 'RESUME' : 'PAUSE';
      bannerText = `HOLD LEFT PINCH TO ${actionWord}  ·  ${pct}%`;
    } else if (phase === 'summary') {
      const acc =
        stats.targetsTotal > 0
          ? Math.round((stats.targetsHit / stats.targetsTotal) * 100)
          : 100;
      bannerText = `ROUND COMPLETE!  ACCURACY ${acc}%  ·  MAX STREAK ${stats.maxCombo}  ·  PEAK ${stats.peakSpeedMps.toFixed(1)} m/s`;
    } else if (phase === 'paused') {
      bannerText = 'PAUSED  ·  POINT & SELECT TO RESUME OR EXIT';
    } else if (phase === 'lobby') {
      bannerText = 'READY IN STANCE · START WORKOUT OR LAUNCH QUEST 3 XR';
    }

    ctx.fillStyle = '#fde047';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bannerText, 512, 251, 888);

    // Subtle fill progress bar along bottom edge of banner while holding left pinch
    if (pinchHoldProgress > 0.1) {
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.roundRect(44, 266, Math.round(936 * Math.min(1, pinchHoldProgress)), 8, 4);
      ctx.fill();
    }

    // Bottom Telemetry Strip: Punch Velocity + Live Head Stance Indicator
    ctx.textAlign = 'left';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    const punchInfo =
      stats.lastSpeedMps > 0
        ? `LAST STRIKE: ${stats.lastSpeedMps.toFixed(1)} m/s (${stats.lastPowerPct}% POWER)`
        : handTracking
          ? 'HANDS · HOLD LEFT PINCH 1s TO PAUSE'
          : 'PUNCH VELOCITY TELEMETRY ACTIVE';
    ctx.fillText(punchInfo, 48, 316, 520);

    ctx.textAlign = 'right';
    let stanceLabel = 'HEAD: CENTER GUARD';
    let stanceColor = '#94a3b8';
    if (head.isDucking) {
      stanceLabel = 'HEAD: SQUAT CLEAR ↓';
      stanceColor = '#34d399';
    } else if (head.slipState === 'left') {
      stanceLabel = 'HEAD: SLIP LEFT ←';
      stanceColor = '#38bdf8';
    } else if (head.slipState === 'right') {
      stanceLabel = 'HEAD: SLIP RIGHT →';
      stanceColor = '#fb923c';
    }
    ctx.fillStyle = stanceColor;
    ctx.fillText(stanceLabel, 976, 316, 380);
  }

  private drawMetricBlock(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    label: string,
    value: string,
    valueColor: string,
    maxWidth: number
  ): void {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(label, x, y + 16, maxWidth);

    ctx.fillStyle = valueColor;
    ctx.font = '800 42px system-ui, sans-serif';
    ctx.fillText(value, x, y + 66, maxWidth);
  }
}
