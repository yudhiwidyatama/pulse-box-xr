import './style.css';
import * as THREE from 'three';
import { CombatArena, SPAWN_Z, STRIKE_ZONE_Z } from './arena';
import { WorkoutAudioEngine } from './audio';
import { generateEndlessPhrase, WORKOUT_ROUTINES } from './routines';
import { SpatialHud } from './spatialHud';
import { TargetAndObstacleManager } from './targets';
import type {
  EnvironmentMode,
  GamePhase,
  HandSide,
  PunchResult,
  PunchType,
  RoutineStep,
  SessionStats,
  WorkoutRoutine,
} from './types';
import { QuestBoxingRig } from './xrRig';
import type { XrSupportInfo } from './xrRig';

class PulseBoxXrApp {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;

  private readonly arena: CombatArena;
  private readonly rig: QuestBoxingRig;
  private readonly targetManager: TargetAndObstacleManager;
  private readonly audio: WorkoutAudioEngine;
  private readonly spatialHud: SpatialHud;

  private xrSupport: XrSupportInfo = {
    webxrAvailable: false,
    vrSupported: false,
    arPassthroughSupported: false,
  };

  private selectedRoutine: WorkoutRoutine = WORKOUT_ROUTINES[0];
  private activeSteps: RoutineStep[] = [];
  private nextStepIndex = 0;
  private endlessCursorBeat = 4;

  private phase: GamePhase = 'lobby';
  private countdownSec = 0;
  private lastCountdownInt = -1;
  private lastFrameTimeMs = performance.now();

  private readonly autoPunchedTargetIds = new Set<number>();

  private stats: SessionStats = this.createEmptyStats(WORKOUT_ROUTINES[0]);

  // DOM Elements
  private readonly elLobby = document.getElementById('lobby-panel')!;
  private readonly elRoutineList = document.getElementById('routine-list')!;
  private readonly elSelectedBpmTag = document.getElementById('selected-bpm-tag')!;
  private readonly elStatusChip = document.getElementById('xr-status-chip')!;
  private readonly elStatusNotice = document.getElementById('status-notice')!;
  private readonly elLiveMetrics = document.getElementById('live-metrics')!;
  private readonly elDesktopBar = document.getElementById('desktop-controls-bar')!;
  private readonly elSummaryModal = document.getElementById('summary-modal')!;
  private readonly elCenterCallout = document.getElementById('center-callout')!;
  private readonly elMrBackdrop = document.getElementById('desktop-mr-backdrop')!;
  private readonly elWallFlash = document.getElementById('wall-hit-flash')!;

  private readonly elScore = document.getElementById('hud-score')!;
  private readonly elCombo = document.getElementById('hud-combo')!;
  private readonly elTimer = document.getElementById('hud-timer')!;
  private readonly elKcal = document.getElementById('hud-kcal')!;
  private readonly elSpeed = document.getElementById('hud-speed')!;

  private readonly btnToggleEnv = document.getElementById('btn-toggle-env') as HTMLButtonElement;
  private readonly btnAutoCoach = document.getElementById('btn-auto-coach') as HTMLButtonElement;
  private readonly btnCalibrate = document.getElementById('btn-calibrate') as HTMLButtonElement;
  private readonly btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
  private readonly btnStopRound = document.getElementById('btn-stop-round') as HTMLButtonElement;

  private calloutHideTimer = 0;

  constructor() {
    const container = document.getElementById('canvas-container')!;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      68,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.05,
      45
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.arena = new CombatArena(this.scene, this.renderer);
    this.rig = new QuestBoxingRig(this.scene, this.renderer, this.camera);
    this.targetManager = new TargetAndObstacleManager(this.scene);
    this.audio = new WorkoutAudioEngine();
    this.spatialHud = new SpatialHud(this.scene);

    this.bindGameCallbacks();
    this.renderRoutineSelector();
    this.bindDomEvents();
    void this.initXrDetection();

    window.addEventListener('resize', () => this.onResize());
    this.renderer.setAnimationLoop((timeMs) => this.onFrame(timeMs));
  }

  private createEmptyStats(routine: WorkoutRoutine): SessionStats {
    return {
      score: 0,
      combo: 0,
      maxCombo: 0,
      multiplier: 1,
      targetsHit: 0,
      targetsTotal: 0,
      perfectHits: 0,
      dodgesCleared: 0,
      dodgesTotal: 0,
      squatsCount: 0,
      peakSpeedMps: 0,
      speedSumMps: 0,
      kcalBurned: 0,
      elapsedSeconds: 0,
      durationSeconds: routine.durationSeconds,
      currentCallout: 'HANDS UP · HIT ON THE BEAT',
      lastJudgmentText: '',
      lastSpeedMps: 0,
      lastPowerPct: 0,
    };
  }

  private async initXrDetection(): Promise<void> {
    this.xrSupport = await this.rig.detectXrSupport();
    const mrSub = document.getElementById('mr-subtext')!;
    const vrSub = document.getElementById('vr-subtext')!;

    if (this.xrSupport.arPassthroughSupported || this.xrSupport.vrSupported) {
      this.elStatusChip.textContent = 'QUEST 3 XR READY';
      this.elStatusChip.classList.add('xr-ready');
      mrSub.textContent = this.xrSupport.arPassthroughSupported
        ? 'Color Passthrough Ready'
        : 'AR Not Supported on Device';
      vrSub.textContent = this.xrSupport.vrSupported
        ? 'Immersive VR Ready'
        : 'VR Not Supported on Device';
    } else {
      this.elStatusChip.textContent = 'QUEST 3 / 3D READY';
      mrSub.textContent = 'Quest 3 AR / Desktop Preview';
      vrSub.textContent = 'Quest 3 VR / Desktop Preview';
    }
  }

  private bindGameCallbacks(): void {
    this.rig.onCalibrated = (heightM) => {
      this.btnCalibrate.textContent = `Calibrate (${heightM.toFixed(2)}m)`;
      this.showTransientCallout(`STANCE CALIBRATED · ${heightM.toFixed(2)}m`, 1.4);
    };

    this.rig.onSessionStateChange = (inXr, mode) => {
      this.setEnvironmentMode(mode);
      if (inXr && this.phase === 'lobby') {
        this.startWorkout();
      }
    };

    this.rig.onSelectRay = (origin, dir) => {
      this.spatialHud.handleControllerRay(origin, dir);
    };

    this.spatialHud.onSpatialAction = (action) => {
      if (action === 'restart') {
        this.startWorkout();
      } else if (action === 'next-routine') {
        const idx = WORKOUT_ROUTINES.findIndex((r) => r.id === this.selectedRoutine.id);
        const next = WORKOUT_ROUTINES[(idx + 1) % WORKOUT_ROUTINES.length];
        this.selectRoutine(next);
        this.startWorkout();
      } else if (action === 'toggle-env') {
        const nextMode: EnvironmentMode =
          this.arena.getEnvironmentMode() === 'vr' ? 'passthrough' : 'vr';
        this.setEnvironmentMode(nextMode);
      } else if (action === 'calibrate') {
        this.rig.calibrateStandingPose();
      }
    };

    this.targetManager.onTargetHit = (res) => this.handleTargetHit(res);
    this.targetManager.onTargetMiss = () => this.handleTargetMiss();
    this.targetManager.onObstacleResolved = (outcome) => {
      this.stats.dodgesTotal += 1;
      this.audio.playDodgeOutcome(outcome.cleared);
      if (outcome.cleared) {
        this.stats.dodgesCleared += 1;
        if (outcome.obstacleType === 'duck') {
          this.stats.squatsCount += 1;
          this.stats.kcalBurned += 0.18;
        } else {
          this.stats.kcalBurned += 0.1;
        }
        this.incrementCombo();
        this.stats.score += 250 * this.stats.multiplier;
      } else {
        this.breakCombo();
        this.triggerWallHitFlash();
        this.rig.pulseHaptic('left', 0.85, 140);
        this.rig.pulseHaptic('right', 0.85, 140);
      }
      this.refreshHudDom();
    };
  }

  private renderRoutineSelector(): void {
    this.elRoutineList.innerHTML = '';
    for (const routine of WORKOUT_ROUTINES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `routine-${routine.id}`;
      btn.className = `routine-option${routine.id === this.selectedRoutine.id ? ' selected' : ''}`;
      const durText =
        routine.durationSeconds > 0
          ? `${Math.floor(routine.durationSeconds / 60)}m ${(routine.durationSeconds % 60)
              .toString()
              .padStart(2, '0')}s`
          : 'Endless';
      btn.innerHTML = `
        <div class="routine-top">
          <span class="routine-name">${routine.name}</span>
          <span class="routine-meta">${routine.bpm} BPM · ${durText} · ${routine.intensity}</span>
        </div>
        <p class="routine-desc">${routine.subtitle}</p>
      `;
      btn.addEventListener('click', () => this.selectRoutine(routine));
      this.elRoutineList.appendChild(btn);
    }
    this.updateRoutineMetaHeader();
  }

  private selectRoutine(routine: WorkoutRoutine): void {
    this.selectedRoutine = routine;
    for (const child of Array.from(this.elRoutineList.children)) {
      child.classList.toggle('selected', child.id === `routine-${routine.id}`);
    }
    this.updateRoutineMetaHeader();
  }

  private updateRoutineMetaHeader(): void {
    const r = this.selectedRoutine;
    const dur = r.durationSeconds > 0 ? `${r.durationSeconds}s` : '∞';
    this.elSelectedBpmTag.textContent = `${r.bpm} BPM · ${dur}`;
  }

  private bindDomEvents(): void {
    document.getElementById('btn-enter-mr')!.addEventListener('click', async () => {
      this.audio.ensureInitialized();
      this.setEnvironmentMode('passthrough');
      if (this.xrSupport.arPassthroughSupported) {
        try {
          await this.rig.enterXrSession('passthrough');
          this.startWorkout();
          return;
        } catch (err) {
          this.showNotice(
            `Could not start Quest Mixed Reality session (${(err as Error).message}). Starting AR preview.`
          );
        }
      } else {
        this.showNotice(
          'Previewing Mixed Reality Passthrough layout. Open this URL inside Meta Quest 3 Browser for live full-color room passthrough!'
        );
      }
      this.startWorkout();
    });

    document.getElementById('btn-enter-vr')!.addEventListener('click', async () => {
      this.audio.ensureInitialized();
      this.setEnvironmentMode('vr');
      if (this.xrSupport.vrSupported) {
        try {
          await this.rig.enterXrSession('vr');
          this.startWorkout();
          return;
        } catch (err) {
          this.showNotice(
            `Could not start WebXR VR session (${(err as Error).message}). Starting 3D Arena.`
          );
        }
      }
      this.startWorkout();
    });

    document.getElementById('btn-play-desktop')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.startWorkout();
    });

    this.btnToggleEnv.addEventListener('click', () => {
      const next: EnvironmentMode =
        this.arena.getEnvironmentMode() === 'vr' ? 'passthrough' : 'vr';
      this.setEnvironmentMode(next);
    });

    this.btnAutoCoach.addEventListener('click', () => {
      this.rig.autoCoachEnabled = !this.rig.autoCoachEnabled;
      if (!this.rig.autoCoachEnabled) {
        this.rig.setAutoDodge(false, 0);
      }
      this.btnAutoCoach.textContent = `Auto-Coach: ${this.rig.autoCoachEnabled ? 'On' : 'Off'}`;
      this.btnAutoCoach.classList.toggle('active-toggle', this.rig.autoCoachEnabled);
    });

    this.btnCalibrate.addEventListener('click', () => {
      this.rig.calibrateStandingPose();
    });

    this.btnMute.addEventListener('click', () => {
      const nextMuted = !this.audio.isMuted();
      this.audio.setMuted(nextMuted);
      this.btnMute.textContent = `Sound: ${nextMuted ? 'Muted' : 'On'}`;
    });

    this.btnStopRound.addEventListener('click', () => {
      this.finishWorkout();
    });

    document.getElementById('btn-replay')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.startWorkout();
    });

    document.getElementById('btn-back-lobby')!.addEventListener('click', () => {
      this.returnToLobby();
    });

    // Interactive Desktop / Touch Strike & Stance Pad Bar
    this.bindSmartPunchButton('act-left-jab', 'left', 'straight');
    this.bindSmartPunchButton('act-left-hook', 'left', 'hook');
    this.bindSmartPunchButton('act-left-upper', 'left', 'uppercut');
    this.bindSmartPunchButton('act-right-cross', 'right', 'straight');
    this.bindSmartPunchButton('act-right-hook', 'right', 'hook');
    this.bindSmartPunchButton('act-right-upper', 'right', 'uppercut');

    // Also enhance keyboard hotkeys with lane height target-assist when target matches hand & punchType
    window.addEventListener('keydown', (e) => {
      if (e.repeat || this.phase !== 'playing' || this.rig.isInXr()) return;
      const k = e.key.toLowerCase();
      if (k === 'f') this.throwAssistedDesktopPunch('left', 'straight');
      else if (k === 'd') this.throwAssistedDesktopPunch('left', 'hook');
      else if (k === 'c' || k === 'v') this.throwAssistedDesktopPunch('left', 'uppercut');
      else if (k === 'j') this.throwAssistedDesktopPunch('right', 'straight');
      else if (k === 'k') this.throwAssistedDesktopPunch('right', 'hook');
      else if (k === 'm' || k === 'n') this.throwAssistedDesktopPunch('right', 'uppercut');
    });

    const squatBtn = document.getElementById('act-squat')!;
    squatBtn.addEventListener('pointerdown', () => this.rig.setManualDuck(true));
    squatBtn.addEventListener('pointerup', () => this.rig.setManualDuck(false));
    squatBtn.addEventListener('pointerleave', () => this.rig.setManualDuck(false));

    const slipLBtn = document.getElementById('act-slip-left')!;
    slipLBtn.addEventListener('pointerdown', () => this.rig.setManualSlip(-1));
    slipLBtn.addEventListener('pointerup', () => this.rig.setManualSlip(0));
    slipLBtn.addEventListener('pointerleave', () => this.rig.setManualSlip(0));

    const slipRBtn = document.getElementById('act-slip-right')!;
    slipRBtn.addEventListener('pointerdown', () => this.rig.setManualSlip(1));
    slipRBtn.addEventListener('pointerup', () => this.rig.setManualSlip(0));
    slipRBtn.addEventListener('pointerleave', () => this.rig.setManualSlip(0));
  }

  private bindSmartPunchButton(btnId: string, side: HandSide, punchType: PunchType): void {
    const el = document.getElementById(btnId)!;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.audio.ensureInitialized();
      this.throwAssistedDesktopPunch(side, punchType);
    });
  }

  /**
   * Throws the requested hand + punchType, snapping vertical/lane aim to the closest
   * matching oncoming pad within strike range so body-tier vs head-tier straights align cleanly.
   */
  private throwAssistedDesktopPunch(side: HandSide, punchType: PunchType): void {
    let bestTargetPos: THREE.Vector3 | undefined;
    let bestDist = Infinity;

    for (const t of this.targetManager.getActiveTargets()) {
      if (t.resolved || t.hand !== side || t.punchType !== punchType) continue;
      if (t.position.z >= -2.1 && t.position.z <= 0.22) {
        const d = Math.abs(t.position.z - STRIKE_ZONE_Z);
        if (d < bestDist) {
          bestDist = d;
          bestTargetPos = t.position;
        }
      }
    }

    this.rig.triggerDesktopPunch(side, punchType, false, bestTargetPos);
  }

  private setEnvironmentMode(mode: EnvironmentMode): void {
    this.arena.setEnvironmentMode(mode);
    this.btnToggleEnv.textContent =
      mode === 'passthrough' ? 'Mode: MR Passthrough' : 'Mode: VR Gym';
    this.btnToggleEnv.classList.toggle('active-toggle', mode === 'passthrough');

    // On desktop browser (non-XR), display subtle living-room illumination backdrop behind transparent AR canvas
    const showDesktopMrBackdrop = mode === 'passthrough' && !this.rig.isInXr();
    this.elMrBackdrop.classList.toggle('hidden', !showDesktopMrBackdrop);
  }

  private showNotice(msg: string): void {
    this.elStatusNotice.textContent = msg;
    this.elStatusNotice.classList.remove('hidden');
  }

  public startWorkout(): void {
    this.audio.ensureInitialized();
    this.audio.resetBeatTracker();
    this.targetManager.clearAll();
    this.autoPunchedTargetIds.clear();
    this.rig.setAutoDodge(false, 0);

    this.stats = this.createEmptyStats(this.selectedRoutine);
    this.activeSteps = [...this.selectedRoutine.steps];
    this.nextStepIndex = 0;
    this.endlessCursorBeat = 4;

    if (this.selectedRoutine.endless) {
      for (let i = 0; i < 4; i++) {
        const gen = generateEndlessPhrase(this.endlessCursorBeat, 0);
        this.activeSteps.push(...gen.steps);
        this.endlessCursorBeat = gen.nextBeat;
      }
    }

    this.phase = 'countdown';
    this.countdownSec = 2.4;
    this.lastCountdownInt = -1;

    this.elLobby.classList.add('hidden');
    this.elSummaryModal.classList.add('hidden');
    this.elLiveMetrics.classList.remove('hidden');
    this.elDesktopBar.classList.toggle('hidden', this.rig.isInXr());
    this.btnStopRound.classList.remove('hidden');

    this.refreshHudDom();
  }

  private finishWorkout(): void {
    this.phase = 'summary';
    this.targetManager.clearAll();
    this.rig.setAutoDodge(false, 0);
    this.audio.playRingBell(3);

    this.elDesktopBar.classList.add('hidden');
    this.btnStopRound.classList.add('hidden');
    this.elCenterCallout.classList.add('hidden');

    // Populate Summary Modal
    const acc =
      this.stats.targetsTotal > 0
        ? Math.round((this.stats.targetsHit / this.stats.targetsTotal) * 100)
        : 100;

    document.getElementById('summary-routine-name')!.textContent =
      `${this.selectedRoutine.name} · ${this.selectedRoutine.bpm} BPM`;
    document.getElementById('sum-score')!.textContent = this.stats.score.toLocaleString();
    document.getElementById('sum-accuracy')!.textContent = `${acc}% (${this.stats.targetsHit}/${this.stats.targetsTotal})`;
    document.getElementById('sum-streak')!.textContent = `${this.stats.maxCombo}`;
    document.getElementById('sum-speed')!.textContent = `${this.stats.peakSpeedMps.toFixed(1)} m/s`;
    document.getElementById('sum-dodges')!.textContent = `${this.stats.dodgesCleared} / ${this.stats.dodgesTotal}`;
    document.getElementById('sum-kcal')!.textContent = `${this.stats.kcalBurned.toFixed(1)} kcal`;

    if (!this.rig.isInXr()) {
      this.elSummaryModal.classList.remove('hidden');
    }
  }

  private returnToLobby(): void {
    this.phase = 'lobby';
    this.targetManager.clearAll();
    this.elSummaryModal.classList.add('hidden');
    this.elLiveMetrics.classList.add('hidden');
    this.elDesktopBar.classList.add('hidden');
    this.btnStopRound.classList.add('hidden');
    this.elCenterCallout.classList.add('hidden');
    this.elLobby.classList.remove('hidden');
  }

  private handleTargetHit(res: PunchResult): void {
    this.stats.targetsTotal += 1;
    this.audio.playPunchImpact(res.judgment, res.speed, res.powerTarget);

    if (res.judgment === 'WRONG_HAND') {
      this.breakCombo();
      this.rig.pulseHaptic(res.hand, 0.35, 90);
      this.refreshHudDom();
      return;
    }

    this.stats.targetsHit += 1;
    if (res.judgment === 'PERFECT') {
      this.stats.perfectHits += 1;
    }

    if (res.judgment !== 'WEAK') {
      this.incrementCombo();
    }

    const earned = res.points * this.stats.multiplier;
    this.stats.score += earned;
    this.stats.lastSpeedMps = res.speed;
    this.stats.lastPowerPct = res.powerPct;
    this.stats.speedSumMps += res.speed;
    if (res.speed > this.stats.peakSpeedMps) {
      this.stats.peakSpeedMps = res.speed;
    }

    // Add kinetic punch calorie contribution
    this.stats.kcalBurned += 0.042 + Math.min(0.11, res.speed * 0.011);

    // Quest 3 Touch Plus haptic pulse proportional to punch power
    const hapticStrength = res.powerTarget
      ? 1.0
      : THREE.MathUtils.clamp(0.35 + (res.powerPct / 100) * 0.65, 0.3, 1.0);
    const hapticMs = res.powerTarget ? 95 : 55;
    this.rig.pulseHaptic(res.hand, hapticStrength, hapticMs);

    this.refreshHudDom();
  }

  private handleTargetMiss(): void {
    this.stats.targetsTotal += 1;
    this.breakCombo();
    this.refreshHudDom();
  }

  private incrementCombo(): void {
    this.stats.combo += 1;
    if (this.stats.combo > this.stats.maxCombo) {
      this.stats.maxCombo = this.stats.combo;
    }
    if (this.stats.combo >= 36) {
      this.stats.multiplier = 8;
    } else if (this.stats.combo >= 20) {
      this.stats.multiplier = 4;
    } else if (this.stats.combo >= 8) {
      this.stats.multiplier = 2;
    } else {
      this.stats.multiplier = 1;
    }
  }

  private breakCombo(): void {
    this.stats.combo = 0;
    this.stats.multiplier = 1;
  }

  private triggerWallHitFlash(): void {
    this.elWallFlash.classList.add('active');
    window.setTimeout(() => {
      this.elWallFlash.classList.remove('active');
    }, 240);
  }

  private showTransientCallout(text: string, durationSec: number): void {
    this.elCenterCallout.textContent = text;
    this.elCenterCallout.classList.remove('hidden');
    this.calloutHideTimer = durationSec;
  }

  private refreshHudDom(): void {
    this.elScore.textContent = this.stats.score.toLocaleString();
    this.elCombo.innerHTML = `${this.stats.combo} <small>${this.stats.multiplier}x</small>`;
    this.elKcal.textContent = `${this.stats.kcalBurned.toFixed(1)} kcal`;
    this.elSpeed.textContent = `${this.stats.lastSpeedMps.toFixed(1)} m/s`;

    const rem =
      this.stats.durationSeconds > 0
        ? Math.max(0, this.stats.durationSeconds - this.stats.elapsedSeconds)
        : this.stats.elapsedSeconds;
    const mins = Math.floor(rem / 60);
    const secs = Math.floor(rem % 60);
    this.elTimer.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  private onFrame(timeMs: number): void {
    const rawDt = (timeMs - this.lastFrameTimeMs) / 1000;
    this.lastFrameTimeMs = timeMs;
    const dt = Math.min(0.05, Math.max(0.0005, rawDt));
    const nowSec = timeMs / 1000;

    // 1. Update XR / Desktop Rig (Head & 3D Boxing Gloves + Velocity Vectors)
    this.rig.update(dt, nowSec);

    if (this.calloutHideTimer > 0) {
      this.calloutHideTimer -= dt;
      if (this.calloutHideTimer <= 0 && this.phase !== 'countdown') {
        this.elCenterCallout.classList.add('hidden');
      }
    }

    // 2. Phase Logic
    if (this.phase === 'countdown') {
      this.countdownSec -= dt;
      const ceilNum = Math.ceil(this.countdownSec);
      if (ceilNum !== this.lastCountdownInt && ceilNum > 0) {
        this.lastCountdownInt = ceilNum;
        this.showTransientCallout(`GET IN STANCE · ${ceilNum}`, 0.9);
      }
      if (this.countdownSec <= 0) {
        this.phase = 'playing';
        this.audio.playRingBell(1);
        this.showTransientCallout('BOX!', 0.85);
      }
      this.arena.updateBeatPulse((nowSec * 2) % 1, 1);
    } else if (this.phase === 'playing') {
      this.updatePlaying(dt);
    } else {
      // Idle gentle beat pulse in lobby / summary
      const idleBeat = ((nowSec * (this.selectedRoutine.bpm / 60)) % 1 + 1) % 1;
      this.arena.updateBeatPulse(idleBeat, 1);
    }

    // 3. Update 3D World-Space Spatial HUD (essential inside Quest 3 VR & Mixed Reality)
    this.spatialHud.update(
      nowSec,
      this.phase,
      this.selectedRoutine.name,
      this.arena.getEnvironmentMode(),
      this.stats,
      this.rig.head,
      this.rig.isInXr()
    );

    // 4. Render Scene
    this.renderer.render(this.scene, this.camera);
  }

  private updatePlaying(dt: number): void {
    const routine = this.selectedRoutine;
    this.stats.elapsedSeconds += dt;

    // Baseline active footwork/stance cardio burn
    this.stats.kcalBurned += (routine.estimatedKcalPerMin / 60) * dt * 0.42;

    const beatsPerSec = routine.bpm / 60;
    const songBeat = this.stats.elapsedSeconds * beatsPerSec;
    const beatPhase = songBeat % 1;

    // Sync WebAudio beat synthesizer & arena lights
    this.audio.updateBeatGroove(songBeat);
    this.arena.updateBeatPulse(beatPhase, this.stats.multiplier);

    // Top-up Endless Coach queue if needed
    if (routine.endless && songBeat + 16 >= this.endlessCursorBeat) {
      const gen = generateEndlessPhrase(this.endlessCursorBeat, this.stats.combo);
      this.activeSteps.push(...gen.steps);
      this.endlessCursorBeat = gen.nextBeat;
    }

    // Spawn upcoming targets & dodge barriers when they reach SPAWN_Z (-13.5m)
    const travelDistance = Math.abs(SPAWN_Z - STRIKE_ZONE_Z);
    const leadTimeSec = travelDistance / routine.approachSpeed;

    while (this.nextStepIndex < this.activeSteps.length) {
      const step = this.activeSteps[this.nextStepIndex];
      const hitTimeSec = step.beat / beatsPerSec;

      if (hitTimeSec - this.stats.elapsedSeconds > leadTimeSec) {
        break;
      }

      if (step.callout) {
        this.stats.currentCallout = step.callout;
      }

      if (step.kind === 'target') {
        this.targetManager.spawnTarget({
          hand: step.hand,
          punchType: step.punchType,
          lane: step.lane,
          tier: step.tier,
          power: Boolean(step.power),
          hitTimeSec,
          approachSpeed: routine.approachSpeed,
          calibratedHeight: this.rig.head.calibratedHeight,
          calibratedCenterX: this.rig.head.calibratedCenterX,
          songTimeSec: this.stats.elapsedSeconds,
        });
      } else {
        this.targetManager.spawnObstacle({
          obstacleType: step.obstacleType,
          hitTimeSec,
          durationSec: step.durationBeats / beatsPerSec,
          approachSpeed: routine.approachSpeed,
          calibratedHeight: this.rig.head.calibratedHeight,
          calibratedCenterX: this.rig.head.calibratedCenterX,
          songTimeSec: this.stats.elapsedSeconds,
        });
      }

      this.nextStepIndex += 1;
    }

    // Optional Desktop Auto-Coach AI (lets player watch combos execute on beat)
    if (this.rig.autoCoachEnabled && !this.rig.isInXr()) {
      this.runAutoCoach();
    }

    // Advance target & obstacle physics + collision detection
    this.targetManager.update(dt, this.stats.elapsedSeconds, this.rig.gloves, this.rig.head);

    this.refreshHudDom();

    // Check round completion for fixed-duration workouts
    if (
      routine.durationSeconds > 0 &&
      this.stats.elapsedSeconds >= routine.durationSeconds &&
      this.targetManager.getActiveTargets().length === 0 &&
      this.targetManager.getActiveObstacles().length === 0
    ) {
      this.finishWorkout();
    } else if (
      routine.durationSeconds > 0 &&
      this.stats.elapsedSeconds >= routine.durationSeconds + 3.0
    ) {
      this.finishWorkout();
    }
  }

  private runAutoCoach(): void {
    // 1. Auto-dodge imminent obstacle walls
    let shouldDuck = false;
    let slipDir: -1 | 0 | 1 = 0;

    for (const obs of this.targetManager.getActiveObstacles()) {
      if (obs.resolved) continue;
      const frontZ = -(obs.hitTimeSec - this.stats.elapsedSeconds) * obs.approachSpeed;
      const backZ = frontZ - obs.depthMeters;
      if (frontZ >= -1.35 && backZ <= 0.28) {
        if (obs.obstacleType === 'duck') {
          shouldDuck = true;
        } else if (obs.obstacleType === 'slip-left') {
          slipDir = -1;
        } else {
          slipDir = 1;
        }
      }
    }
    this.rig.setAutoDodge(shouldDuck, slipDir);

    // 2. Auto-punch targets entering Strike Zone so peak extension hits PERFECT timing
    for (const t of this.targetManager.getActiveTargets()) {
      if (t.resolved || this.autoPunchedTargetIds.has(t.id)) continue;
      if (t.position.z >= STRIKE_ZONE_Z - 0.36 && t.position.z <= STRIKE_ZONE_Z + 0.14) {
        this.autoPunchedTargetIds.add(t.id);
        this.rig.triggerDesktopPunch(t.hand, t.punchType, false, t.position);
      }
    }
  }

  private onResize(): void {
    if (this.rig.isInXr()) return;
    this.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}

new PulseBoxXrApp();
