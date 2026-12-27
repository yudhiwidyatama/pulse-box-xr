import * as THREE from 'three';
import type {
  EnvironmentMode,
  GamePhase,
  HeadPose,
  MusicEngine,
  SessionStats,
  WorkoutMode,
  WorkoutRoutine,
} from './types';

export type SpatialActionId =
  | 'resume'
  | 'restart'
  | 'end-round'
  | 'replay'
  | 'next-routine'
  | 'back-to-lobby'
  | 'toggle-env'
  | 'calibrate'
  | 'toggle-music'
  | 'mode-runway'
  | 'mode-mitt'
  | 'mode-rift'
  | 'start-coach'
  | 'routine-0'
  | 'routine-1'
  | 'routine-2'
  | 'routine-3'
  | 'start-workout'
  | 'exit-xr';

interface SpatialButton {
  id: SpatialActionId;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  accent: string;
  label: string;
  sublabel?: string;
  active: boolean;
  primaryFill: boolean;
}

interface SpatialButtonDef {
  id: SpatialActionId;
  label: string;
  sublabel?: string;
  x: number;
  y?: number;
  width?: number;
  height?: number;
  accent: string;
  primaryFill?: boolean;
}

export interface SpatialButtonHit {
  id: SpatialActionId;
  point: THREE.Vector3;
  distance: number;
}

export interface SpatialMenuSyncOptions {
  selectedMode: WorkoutMode;
  modeRoutines: WorkoutRoutine[];
  selectedRoutineId: string;
  envMode: EnvironmentMode;
  calibratedHeightM: number;
  musicEngine: MusicEngine;
  pausedFromCoaching: boolean;
  summaryKind: 'workout' | 'coaching';
}

export class SpatialHud {
  public readonly root = new THREE.Group();

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly boardMesh: THREE.Mesh;

  private readonly lobbyActionGroup = new THREE.Group();
  private readonly summaryActionGroup = new THREE.Group();
  private readonly pauseActionGroup = new THREE.Group();
  private readonly lobbyButtons: SpatialButton[] = [];
  private readonly summaryButtons: SpatialButton[] = [];
  private readonly pauseButtons: SpatialButton[] = [];
  private readonly raycaster = new THREE.Raycaster();

  private lastRedrawTime = 0;
  private lastMenuSyncKey = '';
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
    this.root.add(this.lobbyActionGroup, this.summaryActionGroup, this.pauseActionGroup);
    this.lobbyActionGroup.visible = false;
    this.summaryActionGroup.visible = false;
    this.pauseActionGroup.visible = false;
    this.root.position.set(0, 2.22, -3.35);

    scene.add(this.root);
  }

  private redrawButton(btn: SpatialButton): void {
    const cx = btn.ctx;
    const w = btn.canvas.width;
    const h = btn.canvas.height;
    cx.clearRect(0, 0, w, h);

    cx.beginPath();
    cx.roundRect(6, 6, w - 12, h - 12, 16);
    cx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    cx.fill();

    if (btn.active) {
      cx.fillStyle = `${btn.accent}44`;
      cx.fill();
    } else if (btn.primaryFill) {
      cx.fillStyle = `${btn.accent}2e`;
      cx.fill();
    }

    cx.strokeStyle = btn.accent;
    cx.lineWidth = btn.active ? 7 : 5;
    cx.stroke();

    cx.textAlign = 'center';
    cx.textBaseline = 'middle';

    if (btn.sublabel) {
      cx.fillStyle = '#f8fafc';
      cx.font = '800 22px system-ui, sans-serif';
      cx.fillText(btn.label, w / 2, 35, w - 34);

      cx.fillStyle = btn.active ? '#fde047' : '#cbd5e1';
      cx.font = '700 15px system-ui, sans-serif';
      cx.fillText(btn.sublabel, w / 2, 66, w - 34);
    } else {
      cx.fillStyle = '#f8fafc';
      cx.font = '800 24px system-ui, sans-serif';
      cx.fillText(btn.label, w / 2, 49, w - 34);
    }

    btn.texture.needsUpdate = true;
  }

  private createButtonRow(
    group: THREE.Group,
    targetList: SpatialButton[],
    defs: SpatialButtonDef[]
  ): void {
    for (const def of defs) {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 96;
      const cx = c.getContext('2d')!;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const geo = new THREE.PlaneGeometry(def.width ?? 0.4, def.height ?? 0.12);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(def.x, def.y ?? -0.47, 0.08);
      group.add(mesh);

      const btn: SpatialButton = {
        id: def.id,
        mesh,
        material: mat,
        canvas: c,
        ctx: cx,
        texture: tex,
        accent: def.accent,
        label: def.label,
        sublabel: def.sublabel,
        active: false,
        primaryFill: Boolean(def.primaryFill),
      };
      this.redrawButton(btn);
      targetList.push(btn);
    }
  }

  /**
   * Builds 3D clickable button rows suspended in front of the player in Lobby, Pause, and Summary
   * states so Meta Quest 3 players can switch modes/routines, resume, replay, or return to Lobby
   * without removing their headset.
   */
  private buildSpatialActionButtons(): void {
    // Pause: Row 1 (primary actions) + Row 2 (utility actions)
    this.createButtonRow(this.pauseActionGroup, this.pauseButtons, [
      { id: 'resume', label: 'RESUME', x: -0.66, y: -0.47, accent: '#34d399', primaryFill: true },
      { id: 'restart', label: 'RESTART', x: -0.22, y: -0.47, accent: '#0ea5e9' },
      { id: 'end-round', label: 'END ROUND', x: 0.22, y: -0.47, accent: '#f97316' },
      { id: 'back-to-lobby', label: 'BACK TO LOBBY', x: 0.66, y: -0.47, accent: '#f43f5e' },
      {
        id: 'toggle-env',
        label: 'MR / VR ARENA',
        sublabel: 'VR STUDIO',
        x: -0.54,
        y: -0.62,
        width: 0.46,
        height: 0.11,
        accent: '#eab308',
      },
      {
        id: 'calibrate',
        label: 'CALIBRATE HEIGHT',
        sublabel: '1.68m',
        x: 0,
        y: -0.62,
        width: 0.46,
        height: 0.11,
        accent: '#34d399',
      },
      {
        id: 'toggle-music',
        label: 'MUSIC ENGINE',
        sublabel: 'TONE SYNTH',
        x: 0.54,
        y: -0.62,
        width: 0.46,
        height: 0.11,
        accent: '#38bdf8',
      },
    ]);

    // Summary: Row 1 (primary actions) + Row 2 (utility actions)
    this.createButtonRow(this.summaryActionGroup, this.summaryButtons, [
      {
        id: 'replay',
        label: 'REPLAY',
        x: -0.56,
        y: -0.47,
        width: 0.5,
        height: 0.12,
        accent: '#0ea5e9',
        primaryFill: true,
      },
      {
        id: 'next-routine',
        label: 'NEXT WORKOUT',
        x: 0,
        y: -0.47,
        width: 0.5,
        height: 0.12,
        accent: '#f97316',
      },
      {
        id: 'back-to-lobby',
        label: 'BACK TO LOBBY',
        x: 0.56,
        y: -0.47,
        width: 0.5,
        height: 0.12,
        accent: '#f43f5e',
      },
      {
        id: 'toggle-env',
        label: 'MR / VR ARENA',
        sublabel: 'VR STUDIO',
        x: -0.27,
        y: -0.62,
        width: 0.48,
        height: 0.11,
        accent: '#eab308',
      },
      {
        id: 'calibrate',
        label: 'CALIBRATE HEIGHT',
        sublabel: '1.68m',
        x: 0.27,
        y: -0.62,
        width: 0.48,
        height: 0.11,
        accent: '#34d399',
      },
    ]);

    // Lobby: Row 1 (Game Modes) + Row 2 (Routines for selected mode) + Row 3 (Launch & Utility)
    this.createButtonRow(this.lobbyActionGroup, this.lobbyButtons, [
      { id: 'mode-runway', label: 'RUNWAY', x: -0.66, y: -0.47, width: 0.4, height: 0.115, accent: '#0ea5e9' },
      { id: 'mode-mitt', label: 'MITT DRILLS', x: -0.22, y: -0.47, width: 0.4, height: 0.115, accent: '#eab308' },
      { id: 'mode-rift', label: 'FANTASY RIFT', x: 0.22, y: -0.47, width: 0.4, height: 0.115, accent: '#a855f7' },
      { id: 'start-coach', label: 'COACH DRILL', x: 0.66, y: -0.47, width: 0.4, height: 0.115, accent: '#34d399' },

      { id: 'routine-0', label: 'ROUTINE 1', x: -0.66, y: -0.605, width: 0.4, height: 0.115, accent: '#38bdf8' },
      { id: 'routine-1', label: 'ROUTINE 2', x: -0.22, y: -0.605, width: 0.4, height: 0.115, accent: '#38bdf8' },
      { id: 'routine-2', label: 'ROUTINE 3', x: 0.22, y: -0.605, width: 0.4, height: 0.115, accent: '#38bdf8' },
      { id: 'routine-3', label: 'ROUTINE 4', x: 0.66, y: -0.605, width: 0.4, height: 0.115, accent: '#38bdf8' },

      {
        id: 'start-workout',
        label: 'START WORKOUT',
        x: -0.66,
        y: -0.74,
        width: 0.4,
        height: 0.115,
        accent: '#34d399',
        primaryFill: true,
      },
      {
        id: 'toggle-env',
        label: 'MR / VR ARENA',
        sublabel: 'VR STUDIO',
        x: -0.22,
        y: -0.74,
        width: 0.4,
        height: 0.115,
        accent: '#eab308',
      },
      {
        id: 'calibrate',
        label: 'CALIBRATE HEIGHT',
        sublabel: '1.68m',
        x: 0.22,
        y: -0.74,
        width: 0.4,
        height: 0.115,
        accent: '#38bdf8',
      },
      {
        id: 'exit-xr',
        label: 'EXIT XR',
        x: 0.66,
        y: -0.74,
        width: 0.4,
        height: 0.115,
        accent: '#f43f5e',
      },
    ]);
  }

  private formatRoutineMeta(routine: WorkoutRoutine): string {
    if (routine.durationSeconds <= 0) {
      return `${routine.bpm} BPM · ENDLESS`;
    }
    return `${routine.bpm} BPM · ${routine.durationSeconds}s`;
  }

  /**
   * Updates dynamic labels, sublabels, and active highlights across all XR menu button sets.
   * Cached by key so button canvases only redraw when state actually changes.
   */
  public syncMenuState(opts: SpatialMenuSyncOptions): void {
    const routineKey = opts.modeRoutines.map((r) => r.id).join(',');
    const heightStr = `${opts.calibratedHeightM.toFixed(2)}m`;
    const key = [
      opts.selectedMode,
      routineKey,
      opts.selectedRoutineId,
      opts.envMode,
      heightStr,
      opts.musicEngine,
      opts.pausedFromCoaching ? 'pc' : 'pw',
      opts.summaryKind,
    ].join('|');

    if (key === this.lastMenuSyncKey) return;
    this.lastMenuSyncKey = key;

    const envSub = opts.envMode === 'passthrough' ? 'MR PASSTHROUGH' : 'VR STUDIO';
    const musicSub = opts.musicEngine === 'classic' ? 'CLASSIC' : 'TONE SYNTH';
    const modeAccent =
      opts.selectedMode === 'mitt-drill'
        ? '#eab308'
        : opts.selectedMode === 'rift-combat'
          ? '#a855f7'
          : '#38bdf8';

    for (const btn of this.pauseButtons) {
      if (btn.id === 'end-round') {
        btn.label = opts.pausedFromCoaching ? 'END DRILL' : 'END ROUND';
        this.redrawButton(btn);
      } else if (btn.id === 'toggle-env') {
        btn.sublabel = envSub;
        this.redrawButton(btn);
      } else if (btn.id === 'calibrate') {
        btn.sublabel = heightStr;
        this.redrawButton(btn);
      } else if (btn.id === 'toggle-music') {
        btn.sublabel = musicSub;
        this.redrawButton(btn);
      }
    }

    for (const btn of this.summaryButtons) {
      if (btn.id === 'replay') {
        btn.label = opts.summaryKind === 'coaching' ? 'REPLAY DRILL' : 'REPLAY';
        this.redrawButton(btn);
      } else if (btn.id === 'toggle-env') {
        btn.sublabel = envSub;
        this.redrawButton(btn);
      } else if (btn.id === 'calibrate') {
        btn.sublabel = heightStr;
        this.redrawButton(btn);
      }
    }

    for (const btn of this.lobbyButtons) {
      if (btn.id === 'mode-runway') {
        btn.active = opts.selectedMode === 'runway';
        this.redrawButton(btn);
      } else if (btn.id === 'mode-mitt') {
        btn.active = opts.selectedMode === 'mitt-drill';
        this.redrawButton(btn);
      } else if (btn.id === 'mode-rift') {
        btn.active = opts.selectedMode === 'rift-combat';
        this.redrawButton(btn);
      } else if (btn.id.startsWith('routine-')) {
        const idx = Number(btn.id.slice('routine-'.length));
        const routine = opts.modeRoutines[idx];
        if (routine) {
          btn.mesh.visible = true;
          btn.label = routine.name.toUpperCase();
          btn.sublabel = this.formatRoutineMeta(routine);
          btn.accent = modeAccent;
          btn.active = routine.id === opts.selectedRoutineId;
          this.redrawButton(btn);
        } else {
          btn.mesh.visible = false;
        }
      } else if (btn.id === 'toggle-env') {
        btn.sublabel = envSub;
        this.redrawButton(btn);
      } else if (btn.id === 'calibrate') {
        btn.sublabel = heightStr;
        this.redrawButton(btn);
      }
    }
  }

  private getActiveButtonSet(): SpatialButton[] | null {
    if (this.pauseActionGroup.visible) return this.pauseButtons;
    if (this.summaryActionGroup.visible) return this.summaryButtons;
    if (this.lobbyActionGroup.visible) return this.lobbyButtons.filter((b) => b.mesh.visible);
    return null;
  }

  public raycastButtons(rayOrigin: THREE.Vector3, rayDir: THREE.Vector3): SpatialButtonHit | null {
    const activeButtons = this.getActiveButtonSet();
    if (!activeButtons || activeButtons.length === 0) return null;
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
    for (const btn of [...this.lobbyButtons, ...this.summaryButtons, ...this.pauseButtons]) {
      const hovered = Boolean(activeButtons?.includes(btn) && hoveredIds.has(btn.id));
      const targetScale = hovered ? 1.07 : 1.0;
      btn.mesh.scale.set(targetScale, targetScale, 1);
      btn.material.color.setHex(hovered ? 0xfffbeb : 0xffffff);
      btn.material.opacity = hovered ? 1.0 : 0.92;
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
    pinchHoldProgress = 0,
    summaryBannerOverride?: string
  ): void {
    // Anchor HUD height gently above player's calibrated standing line of sight
    this.root.position.set(
      head.calibratedCenterX,
      head.calibratedHeight + 0.56,
      -3.25
    );

    // Show interactive 3D XR buttons when in XR (pause, summary, or lobby rows)
    this.pauseActionGroup.visible = inXr && phase === 'paused';
    this.summaryActionGroup.visible = inXr && phase === 'summary';
    this.lobbyActionGroup.visible = inXr && phase === 'lobby';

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
      pinchHoldProgress,
      summaryBannerOverride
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
    pinchHoldProgress = 0,
    summaryBannerOverride?: string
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
    if (pinchHoldProgress > 0.05) {
      const pct = Math.min(100, Math.round(pinchHoldProgress * 100));
      const actionWord = phase === 'paused' ? 'RESUME' : 'PAUSE';
      bannerText = `HOLD RAISED L-PINCH TO ${actionWord}  ·  ${pct}%`;
    } else if (phase === 'summary') {
      if (summaryBannerOverride) {
        bannerText = summaryBannerOverride;
      } else {
        const acc =
          stats.targetsTotal > 0
            ? Math.round((stats.targetsHit / stats.targetsTotal) * 100)
            : 100;
        bannerText = `ROUND COMPLETE!  ACCURACY ${acc}%  ·  MAX STREAK ${stats.maxCombo}  ·  PEAK ${stats.peakSpeedMps.toFixed(1)} m/s`;
      }
    } else if (phase === 'paused') {
      bannerText = 'PAUSED  ·  POINT & SELECT TO RESUME, RESTART, OR RETURN TO LOBBY';
    } else if (phase === 'lobby') {
      bannerText = `LOBBY · ${routineName.toUpperCase()}  ·  PICK MODE & ROUTINE OR START`;
    }

    ctx.fillStyle = '#fde047';
    ctx.font = '800 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(bannerText, 512, 251, 888);

    // Subtle fill progress bar along bottom edge of banner while holding raised left pinch
    if (pinchHoldProgress > 0.05) {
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
          ? 'HANDS · RAISE L-HAND ABOVE EYES & PINCH 1.5s TO PAUSE'
          : 'PUNCH VELOCITY TELEMETRY ACTIVE';
    ctx.fillText(punchInfo, 48, 316, 540);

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
