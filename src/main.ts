import './style.css';
import * as THREE from 'three';
import { CombatArena, SPAWN_Z, STRIKE_ZONE_Z } from './arena';
import { WorkoutAudioEngine } from './audio';
import type { MusicDynamicState, MusicStyle } from './musicEngine';
import { BoxingCoachAvatar } from './coachAvatar';
import {
  buildCoachDrillSequence,
  classifyPunchDirection,
  gradeCoachPunch,
  stepToCoachMove,
} from './coachingDrill';
import type { CoachDrillResult, CoachDrillStep, CoachGrade } from './coachingDrill';
import { CoachVoice, isQuestBrowser } from './coachVoice';
import { JoyConManager } from './joycon';
import type { JoyConPunchEvent, JoyConSensitivity } from './joycon';
import {
  buildDailySeries,
  getProgressSnapshot,
  loadWorkoutOptions,
  recordCompletedWorkout,
  saveWorkoutOptions,
} from './progress';
import type {
  ProgressSnapshot,
  StatsChartMode,
  StatsMetricKey,
  StatsRangeDays,
} from './progress';
import { MittDrillManager } from './mittDrill';
import { RiftCombatManager } from './riftCombat';
import {
  generateEndlessPhrase,
  getRoutineMode,
  transformStepForWorkout,
  WORKOUT_ROUTINES,
} from './routines';
import { SpatialHud } from './spatialHud';
import type { SpatialActionId } from './spatialHud';
import { METRIC_META, renderDailyStatsChart } from './statsChart';
import { TargetAndObstacleManager } from './targets';
import type { ObstacleOutcome } from './targets';
import type {
  ArenaTheme,
  EnvironmentMode,
  GamePhase,
  HandSide,
  MusicEngine,
  PunchResult,
  PunchType,
  RoutineStep,
  SessionStats,
  StanceMode,
  VoiceEngine,
  WorkoutMode,
  WorkoutOptions,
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
  private readonly joycon: JoyConManager;
  private readonly targetManager: TargetAndObstacleManager;
  private readonly audio: WorkoutAudioEngine;
  private readonly coachAvatar: BoxingCoachAvatar;
  private readonly coachVoice: CoachVoice;
  private readonly questBrowser = isQuestBrowser();
  private readonly spatialHud: SpatialHud;
  private readonly mittDrill: MittDrillManager;
  private readonly riftCombat: RiftCombatManager;

  // Coaching Drill Mode state
  private coachSteps: CoachDrillStep[] = [];
  private coachStepIdx = 0;
  private coachSubState: 'demo' | 'waiting' | 'feedback' = 'demo';
  private coachStateTimer = 0;
  private coachResults: CoachDrillResult[] = [];
  private coachSwingSide: HandSide | null = null;
  private coachSwingTimer = 0;
  private coachSwingPeakSpeed = 0;
  private coachSwingPeakVel = new THREE.Vector3();
  private coachRetryCooldown = 0;

  private workoutOptions: WorkoutOptions = loadWorkoutOptions();
  private progressSnapshot: ProgressSnapshot = getProgressSnapshot();
  private activeSouthpaw = false;
  private nextStanceSwitchSec = Infinity;
  private announcedTenSec = false;
  private consecutiveMisses = 0;
  private lastFeedbackVoiceMs = 0;
  private savedArenaThemeBeforeRift: ArenaTheme | null = null;
  private riftKOs = 0;

  private xrSupport: XrSupportInfo = {
    webxrAvailable: false,
    vrSupported: false,
    arPassthroughSupported: false,
  };

  private selectedMode: WorkoutMode = 'runway';
  private selectedRoutine: WorkoutRoutine = WORKOUT_ROUTINES[0];
  private activeSteps: RoutineStep[] = [];
  private nextStepIndex = 0;
  private endlessCursorBeat = 4;

  private phase: GamePhase = 'lobby';
  private pausedFromPhase: 'countdown' | 'playing' | 'coaching' = 'playing';
  private lastSummaryKind: 'workout' | 'coaching' = 'workout';
  private coachSummaryBanner = '';
  private countdownSec = 0;
  private lastCountdownInt = -1;
  private lastFrameTimeMs = performance.now();

  private readonly autoPunchedTargetIds = new Set<number>();
  private readonly autoPunchedMittIds = new Set<number>();
  private lastAutoMittId = -1;
  private autoMittReactTimer = 0;
  private lastMittStepsKey = '';
  private readonly autoPunchedRiftIds = new Set<number>();
  private lastAutoRiftId = -1;
  private autoRiftReactTimer = 0;
  private autoRiftAltHand: HandSide = 'left';

  private stats: SessionStats = this.createEmptyStats(WORKOUT_ROUTINES[0]);

  // DOM Elements
  private readonly elLobby = document.getElementById('lobby-panel')!;
  private readonly elRoutineList = document.getElementById('routine-list')!;
  private readonly elSelectedBpmTag = document.getElementById('selected-bpm-tag')!;
  private readonly tabModeRunway = document.getElementById('tab-mode-runway') as HTMLButtonElement;
  private readonly tabModeMitt = document.getElementById('tab-mode-mitt') as HTMLButtonElement;
  private readonly tabModeRift = document.getElementById('tab-mode-rift') as HTMLButtonElement;
  private readonly elMittComboStrip = document.getElementById('mitt-combo-strip')!;
  private readonly elMittPhasePill = document.getElementById('mitt-phase-pill')!;
  private readonly elMittStepsRow = document.getElementById('mitt-steps-row')!;
  private readonly elMittTimerFill = document.getElementById('mitt-timer-fill')!;
  private readonly elRiftHud = document.getElementById('rift-hud')!;
  private readonly elRiftEnemyName = document.getElementById('rift-enemy-name')!;
  private readonly elRiftEnemyBadge = document.getElementById('rift-enemy-badge')!;
  private readonly elRiftKoCount = document.getElementById('rift-ko-count')!;
  private readonly elRiftShieldPill = document.getElementById('rift-shield-pill')!;
  private readonly elRiftHpFill = document.getElementById('rift-hp-fill')!;
  private readonly elRiftHpText = document.getElementById('rift-hp-text')!;
  private readonly elRiftArmorPips = document.getElementById('rift-armor-pips')!;
  private readonly elRiftActionHint = document.getElementById('rift-action-hint')!;
  private readonly elStatusChip = document.getElementById('xr-status-chip')!;
  private readonly elStatusNotice = document.getElementById('status-notice')!;
  private readonly elLiveMetrics = document.getElementById('live-metrics')!;
  private readonly elDesktopBar = document.getElementById('desktop-controls-bar')!;
  private readonly elSummaryModal = document.getElementById('summary-modal')!;
  private readonly elJoyConModal = document.getElementById('joycon-modal')!;
  private readonly elCenterCallout = document.getElementById('center-callout')!;
  private readonly elMrBackdrop = document.getElementById('desktop-mr-backdrop')!;
  private readonly elWallFlash = document.getElementById('wall-hit-flash')!;
  private readonly elJcLiveBanner = document.getElementById('joycon-live-banner')!;

  // Coaching Drill Elements
  private readonly elCoachingHud = document.getElementById('coaching-hud')!;
  private readonly elCoachStepCounter = document.getElementById('coach-step-counter')!;
  private readonly elCoachStatePill = document.getElementById('coach-state-pill')!;
  private readonly elCoachMoveTitle = document.getElementById('coach-move-title')!;
  private readonly elCoachMoveHint = document.getElementById('coach-move-hint')!;
  private readonly elCoachGradeBox = document.getElementById('coach-grade-box')!;
  private readonly elCoachGradeBadge = document.getElementById('coach-grade-badge')!;
  private readonly elCoachGradeSpeed = document.getElementById('coach-grade-speed')!;
  private readonly elCoachGradeTip = document.getElementById('coach-grade-tip')!;
  private readonly elCoachSummaryModal = document.getElementById('coach-summary-modal')!;
  private readonly elCoachSumSub = document.getElementById('coach-sum-sub')!;
  private readonly elCoachResultsList = document.getElementById('coach-results-list')!;

  private readonly elScore = document.getElementById('hud-score')!;
  private readonly elCombo = document.getElementById('hud-combo')!;
  private readonly elTimer = document.getElementById('hud-timer')!;
  private readonly elKcal = document.getElementById('hud-kcal')!;
  private readonly elSpeed = document.getElementById('hud-speed')!;

  private readonly btnStatsModal = document.getElementById('btn-stats-modal') as HTMLButtonElement;
  private readonly btnJoyConModal = document.getElementById('btn-joycon-modal') as HTMLButtonElement;
  private readonly btnToggleEnv = document.getElementById('btn-toggle-env') as HTMLButtonElement;
  private readonly btnAutoCoach = document.getElementById('btn-auto-coach') as HTMLButtonElement;
  private readonly btnCalibrate = document.getElementById('btn-calibrate') as HTMLButtonElement;
  private readonly btnVoice = document.getElementById('btn-voice') as HTMLButtonElement;
  private readonly btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
  private readonly btnPauseRound = document.getElementById('btn-pause-round') as HTMLButtonElement;
  private readonly btnStopRound = document.getElementById('btn-stop-round') as HTMLButtonElement;
  private readonly btnTopbarLobby = document.getElementById('btn-topbar-lobby') as HTMLButtonElement;
  private readonly btnPauseEnd = document.getElementById('btn-pause-end') as HTMLButtonElement;
  private readonly btnPauseEnv = document.getElementById('btn-pause-env') as HTMLButtonElement;
  private readonly btnPauseCalibrate = document.getElementById('btn-pause-calibrate') as HTMLButtonElement;
  private readonly btnPauseVoiceEngine = document.getElementById('btn-pause-voice-engine') as HTMLButtonElement;
  private readonly btnPauseMusicEngine = document.getElementById('btn-pause-music-engine') as HTMLButtonElement;
  private readonly btnSumEnv = document.getElementById('btn-sum-env') as HTMLButtonElement;
  private readonly btnSumCalibrate = document.getElementById('btn-sum-calibrate') as HTMLButtonElement;
  private readonly btnCoachSumEnv = document.getElementById('btn-coach-sum-env') as HTMLButtonElement;
  private readonly btnCoachSumCalibrate = document.getElementById('btn-coach-sum-calibrate') as HTMLButtonElement;
  private readonly btnStatsLobby = document.getElementById('btn-stats-lobby') as HTMLButtonElement;
  private readonly elPauseModal = document.getElementById('pause-modal')!;
  private readonly elPauseRoutineSub = document.getElementById('pause-routine-sub')!;

  // Daily Stats Modal state & elements
  private statsMetric: StatsMetricKey = 'kcal';
  private statsRange: StatsRangeDays = 7;
  private statsChartMode: StatsChartMode = 'bar';
  private statsSelectedDate: string | null = null;

  private readonly elStatsModal = document.getElementById('stats-modal')!;
  private readonly elStatsChartHost = document.getElementById('stats-chart-host')!;
  private readonly elStatsChartHeading = document.getElementById('stats-chart-heading')!;
  private readonly elStatsChartSub = document.getElementById('stats-chart-sub')!;
  private readonly elStatsDayTitle = document.getElementById('stats-day-title')!;
  private readonly elStatsDayKcal = document.getElementById('stats-day-kcal')!;
  private readonly elStatsDayPunches = document.getElementById('stats-day-punches')!;
  private readonly elStatsDaySpeed = document.getElementById('stats-day-speed')!;
  private readonly elStatsDayMinutes = document.getElementById('stats-day-minutes')!;
  private readonly elStatsLifetimeBar = document.getElementById('stats-lifetime-bar')!;
  private readonly statsRangeButtons: Record<StatsRangeDays, HTMLButtonElement> = {
    7: document.getElementById('stats-range-7') as HTMLButtonElement,
    14: document.getElementById('stats-range-14') as HTMLButtonElement,
    30: document.getElementById('stats-range-30') as HTMLButtonElement,
  };
  private readonly statsModeButtons: Record<StatsChartMode, HTMLButtonElement> = {
    bar: document.getElementById('stats-mode-bar') as HTMLButtonElement,
    line: document.getElementById('stats-mode-line') as HTMLButtonElement,
  };
  private readonly statsKpiButtons: Record<StatsMetricKey, HTMLButtonElement> = {
    kcal: document.getElementById('stats-kpi-kcal') as HTMLButtonElement,
    punches: document.getElementById('stats-kpi-punches') as HTMLButtonElement,
    avgSpeedMps: document.getElementById('stats-kpi-speed') as HTMLButtonElement,
    minutes: document.getElementById('stats-kpi-minutes') as HTMLButtonElement,
  };

  // Fitness Boxing Options & Progress Elements
  private readonly optStanceOrthodox = document.getElementById('opt-stance-orthodox') as HTMLButtonElement;
  private readonly optStanceSouthpaw = document.getElementById('opt-stance-southpaw') as HTMLButtonElement;
  private readonly optStanceAuto = document.getElementById('opt-stance-auto') as HTMLButtonElement;
  private readonly optAssistSquats = document.getElementById('opt-assist-squats') as HTMLButtonElement;
  private readonly optAssistSlips = document.getElementById('opt-assist-slips') as HTMLButtonElement;
  private readonly optAssistBody = document.getElementById('opt-assist-body') as HTMLButtonElement;
  private readonly optSitFit = document.getElementById('opt-sit-fit') as HTMLButtonElement;
  private readonly optThemeMidnight = document.getElementById('opt-theme-midnight') as HTMLButtonElement;
  private readonly optThemeRooftop = document.getElementById('opt-theme-rooftop') as HTMLButtonElement;
  private readonly optThemeChampionship = document.getElementById('opt-theme-championship') as HTMLButtonElement;
  private readonly optThemeRift = document.getElementById('opt-theme-rift') as HTMLButtonElement;
  private readonly optVoiceGroup = document.getElementById('opt-voice-group')!;
  private readonly optVoiceSampled = document.getElementById('opt-voice-sampled') as HTMLButtonElement;
  private readonly optVoiceBrowser = document.getElementById('opt-voice-browser') as HTMLButtonElement;
  private readonly optMusicTone = document.getElementById('opt-music-tone') as HTMLButtonElement;
  private readonly optMusicClassic = document.getElementById('opt-music-classic') as HTMLButtonElement;

  private readonly elLobbyStreakBadge = document.getElementById('lobby-streak-badge')!;
  private readonly elLobbyCalendarRow = document.getElementById('lobby-calendar-row')!;
  private readonly elLobbyMissionsRow = document.getElementById('lobby-missions-row')!;
  private readonly elSumStreakBadge = document.getElementById('sum-streak-badge')!;
  private readonly elSumCalendarRow = document.getElementById('sum-calendar-row')!;
  private readonly elSumMissionsRow = document.getElementById('sum-missions-row')!;
  private readonly elSumLifetimeNote = document.getElementById('sum-lifetime-note')!;

  // Joy-Con Modal Elements
  private readonly elJcLeftStatus = document.getElementById('jc-left-status')!;
  private readonly elJcRightStatus = document.getElementById('jc-right-status')!;
  private readonly elJcLeftBar = document.getElementById('jc-left-bar')!;
  private readonly elJcRightBar = document.getElementById('jc-right-bar')!;
  private readonly elJcLeftLast = document.getElementById('jc-left-last')!;
  private readonly elJcRightLast = document.getElementById('jc-right-last')!;
  private readonly elJcErrorNotice = document.getElementById('jc-error-notice')!;
  private readonly elJcLobbySub = document.getElementById('joycon-lobby-sub')!;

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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.arena = new CombatArena(this.scene, this.renderer);
    this.arena.setTheme(this.workoutOptions.arenaTheme);
    this.rig = new QuestBoxingRig(this.scene, this.renderer, this.camera);
    this.joycon = new JoyConManager();
    this.targetManager = new TargetAndObstacleManager(this.scene);
    this.audio = new WorkoutAudioEngine();
    this.audio.setMusicEngine(this.workoutOptions.musicEngine);
    this.audio.onMusicFallback = (reason) => {
      console.warn('[PulseBoxXR]', reason);
      this.refreshWorkoutOptionsUi();
      this.syncSpatialHudMenuState();
      if (this.phase === 'lobby') {
        this.showNotice('Tone Synth unavailable — using Classic music.');
      }
    };
    this.coachAvatar = new BoxingCoachAvatar(this.scene);
    this.activeSouthpaw = this.workoutOptions.stanceMode === 'southpaw';
    this.coachAvatar.setStance(this.activeSouthpaw);
    this.coachVoice = new CoachVoice({
      enabled: this.workoutOptions.voiceCoach,
      engine: this.workoutOptions.voiceEngine,
      forceSampled: this.questBrowser,
      getAudioContext: () => this.audio.getAudioContext(),
      onSpeakingChange: (speaking) => this.audio.setVoiceDucking(speaking),
    });
    this.spatialHud = new SpatialHud(this.scene);
    this.mittDrill = new MittDrillManager(this.coachAvatar);
    this.riftCombat = new RiftCombatManager(this.scene);

    this.bindGameCallbacks();
    this.bindJoyConCallbacks();
    this.renderRoutineSelector();
    this.bindDomEvents();
    this.refreshWorkoutOptionsUi();
    this.renderProgressUi();
    void this.initXrDetection();
    this.refreshJoyConUiBadges();
    this.syncSpatialHudMenuState();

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
      this.elStatusChip.textContent = 'QUEST 3 / PC JOY-CON';
      mrSub.textContent = 'Quest 3 AR / Desktop Preview';
      vrSub.textContent = 'Quest 3 VR / Desktop Preview';
    }
  }

  private bindGameCallbacks(): void {
    this.rig.onCalibrated = (heightM) => {
      this.syncCalibrationButtons(heightM);
      if (
        (this.phase === 'countdown' || this.phase === 'playing' || this.phase === 'paused') &&
        getRoutineMode(this.selectedRoutine) === 'mitt-drill'
      ) {
        this.coachAvatar.setPlacement(
          'mitts',
          heightM,
          this.rig.head.calibratedCenterX,
          this.rig.head.calibratedCenterZ
        );
      }
      this.showTransientCallout(`STANCE CALIBRATED · ${heightM.toFixed(2)}m`, 1.4);
    };

    this.rig.onPauseRequested = () => {
      this.togglePause();
    };

    // Forward every haptic pulse (punch impact, calibration, wall clip) to Switch Joy-Con HD Rumble!
    this.rig.onExternalHaptic = (side, intensity, durationMs) => {
      this.joycon.pulseRumble(side, intensity, durationMs);
    };

    this.rig.onSessionStateChange = (inXr, mode) => {
      this.coachVoice.setForceSampled(this.questBrowser || inXr);
      if (inXr) {
        this.coachVoice.unlock();
      }
      this.refreshWorkoutOptionsUi();
      this.setEnvironmentMode(mode);
      if (inXr && this.phase === 'lobby') {
        this.startWorkout();
      } else if (!inXr) {
        if (this.phase === 'paused') {
          this.elPauseModal.classList.remove('hidden');
        } else if (this.phase === 'summary') {
          if (this.lastSummaryKind === 'coaching') {
            this.elCoachSummaryModal.classList.remove('hidden');
          } else {
            this.elSummaryModal.classList.remove('hidden');
          }
        } else if (this.phase === 'lobby') {
          this.elLobby.classList.remove('hidden');
        } else {
          this.elDesktopBar.classList.remove('hidden');
        }
      }
    };

    this.rig.onSelectRay = (origin, dir) => {
      this.spatialHud.handleControllerRay(origin, dir);
    };

    this.spatialHud.onSpatialAction = (action) => {
      if (action === 'resume') {
        this.resumeWorkout();
      } else if (action === 'restart') {
        if (this.phase === 'paused' && this.pausedFromPhase === 'coaching') {
          this.startCoachingDrill();
        } else {
          this.startWorkout();
        }
      } else if (action === 'end-round') {
        if (this.phase === 'paused' && this.pausedFromPhase === 'coaching') {
          this.finishCoachingDrill();
        } else {
          this.finishWorkout();
        }
      } else if (action === 'replay') {
        if (this.lastSummaryKind === 'coaching') {
          this.startCoachingDrill();
        } else {
          this.startWorkout();
        }
      } else if (action === 'next-routine') {
        this.startNextRoutine();
      } else if (action === 'back-to-lobby') {
        this.returnToLobby();
      } else if (action === 'toggle-env') {
        this.toggleEnvironmentMode();
      } else if (action === 'calibrate') {
        this.rig.calibrateStandingPose();
      } else if (action === 'toggle-music') {
        const next: MusicEngine =
          this.audio.getEffectiveMusicEngine() === 'tone' ? 'classic' : 'tone';
        this.setMusicEngine(next);
      } else if (action === 'mode-runway') {
        this.setMode('runway');
      } else if (action === 'mode-mitt') {
        this.setMode('mitt-drill');
      } else if (action === 'mode-rift') {
        this.setMode('rift-combat');
      } else if (action === 'start-coach') {
        this.startCoachingDrill();
      } else if (action.startsWith('routine-')) {
        const idx = Number(action.slice('routine-'.length));
        const modeRoutines = WORKOUT_ROUTINES.filter(
          (r) => getRoutineMode(r) === this.selectedMode
        );
        const chosen = modeRoutines[idx];
        if (chosen) {
          this.selectRoutine(chosen);
        }
      } else if (action === 'start-workout') {
        this.startWorkout();
      } else if (action === 'exit-xr') {
        void this.rig.exitXrSession();
      }
    };

    this.targetManager.onTargetHit = (res) => this.handleTargetHit(res);
    this.targetManager.onTargetMiss = () => this.handleTargetMiss();
    this.targetManager.onObstacleResolved = (outcome) => this.handleObstacleOutcome(outcome, false);

    this.mittDrill.onTargetHit = (res) => {
      this.targetManager.triggerHitEffects(res);
      this.handleTargetHit(res);
    };
    this.mittDrill.onTargetMiss = (_hand, _punchType, pos) => {
      this.targetManager.spawnFloatingLabel('MISSED', pos, '#ef4444');
      this.handleTargetMiss();
    };
    this.mittDrill.onObstacleResolved = (outcome) => this.handleObstacleOutcome(outcome, true);
    this.mittDrill.onMittPop = (power) => this.audio.playMittPop(power);
    this.mittDrill.onSwingWhoosh = () => this.audio.playSwingWhoosh();
    this.mittDrill.onCalloutChange = (bannerText, spokenText, priority) => {
      this.stats.currentCallout = bannerText;
      if (spokenText) {
        this.coachVoice.speak(spokenText, priority);
      }
    };
    this.mittDrill.onCounterReady = (pos) => {
      this.targetManager.spawnFloatingLabel('COUNTER READY!', pos, '#fde047');
      this.showTransientCallout('COUNTER READY!', 0.65);
    };

    this.riftCombat.onTargetHit = (res) => {
      this.targetManager.triggerHitEffects(res);
      this.handleTargetHit(res);
    };
    this.riftCombat.onTargetMiss = (_hand, _punchType, pos) => {
      this.targetManager.spawnFloatingLabel('MISSED', pos, '#ef4444');
      this.handleTargetMiss();
    };
    this.riftCombat.onObstacleResolved = (outcome) => this.handleObstacleOutcome(outcome, true);
    this.riftCombat.onArmorBreak = (pos, label) => {
      this.audio.playArmorBreak();
      this.targetManager.spawnFloatingLabel(label, pos, '#fde047');
      this.rig.pulseHaptic('left', 0.9, 100);
      this.rig.pulseHaptic('right', 0.9, 100);
    };
    this.riftCombat.onShieldClang = (pos) => {
      this.audio.playShieldClang();
      this.rig.pulseHaptic('left', 0.55, 80);
      this.rig.pulseHaptic('right', 0.55, 80);
      this.speakFeedback('Shielded! Hit the open flank!', 2200, false);
      this.targetManager.spawnFloatingLabel('CLANG!', pos, '#38bdf8');
    };
    this.riftCombat.onFireballParry = (pos) => {
      this.audio.playFireballParry();
      this.targetManager.spawnFloatingLabel('PARRIED!', pos, '#67e8f9');
    };
    this.riftCombat.onEnemyKo = (enemyName, pos, isBoss) => {
      this.riftKOs = this.riftCombat.getKos();
      this.audio.playEnemyKo();
      const bonus = isBoss ? 1500 : 500;
      this.stats.score += bonus * this.stats.multiplier;
      this.targetManager.spawnFloatingLabel(
        isBoss ? `BOSS SLAIN! +${bonus}` : `K.O.! +${bonus}`,
        pos,
        '#fde047'
      );
      this.showTransientCallout(isBoss ? `${enemyName.toUpperCase()} SLAIN!` : `${enemyName.toUpperCase()} K.O.!`, 1.4);
      this.coachVoice.speak(isBoss ? 'Boss defeated! Incredible!' : 'Knockout!', true);
      this.refreshHudDom();
    };
    this.riftCombat.onFloatingText = (text, pos, hexColor) => {
      this.targetManager.spawnFloatingLabel(text, pos, hexColor);
    };
    this.riftCombat.onCalloutChange = (bannerText, spokenText, priority) => {
      this.stats.currentCallout = bannerText;
      this.showTransientCallout(bannerText, 1.35);
      if (spokenText) {
        this.coachVoice.speak(spokenText, priority);
      }
    };
    this.riftCombat.onPlayerDamaged = () => {
      this.triggerWallHitFlash();
      this.rig.pulseHaptic('left', 0.75, 110);
      this.rig.pulseHaptic('right', 0.75, 110);
    };
  }

  private handleObstacleOutcome(outcome: ObstacleOutcome, spawnPopup: boolean): void {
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
      if (spawnPopup) {
        const text = outcome.obstacleType === 'duck' ? 'SQUAT CLEAR! +250' : 'SLIP CLEAR! +250';
        this.targetManager.spawnFloatingLabel(text, outcome.worldPos, '#34d399');
      }
    } else {
      this.breakCombo();
      this.triggerWallHitFlash();
      this.rig.pulseHaptic('left', 0.85, 140);
      this.rig.pulseHaptic('right', 0.85, 140);
      if (spawnPopup) {
        this.targetManager.spawnFloatingLabel('CLIPPED!', outcome.worldPos, '#ef4444');
      }
      const wallTip =
        outcome.obstacleType === 'duck'
          ? 'Watch the wall! Duck lower!'
          : outcome.obstacleType === 'slip-left'
            ? 'Watch the wall! Slip left!'
            : 'Watch the wall! Slip right!';
      this.speakFeedback(wallTip, 2200, true);
    }
    this.refreshHudDom();
  }

  private bindJoyConCallbacks(): void {
    this.joycon.onConnectionChange = () => {
      this.refreshJoyConUiBadges();
    };

    this.joycon.onCalibrateRequested = () => {
      this.rig.calibrateStandingPose();
    };

    this.joycon.onPauseOrStartRequested = () => {
      if (this.phase === 'lobby') {
        this.elJoyConModal.classList.add('hidden');
        this.startWorkout();
      } else if (this.phase === 'summary') {
        this.elJoyConModal.classList.add('hidden');
        if (this.lastSummaryKind === 'coaching') {
          this.startCoachingDrill();
        } else {
          this.startWorkout();
        }
      } else if (
        this.phase === 'countdown' ||
        this.phase === 'playing' ||
        this.phase === 'coaching' ||
        this.phase === 'paused'
      ) {
        this.togglePause();
      }
    };

    this.joycon.onPunch = (ev) => {
      this.handleJoyConPunch(ev);
    };
  }

  private handleJoyConPunch(ev: JoyConPunchEvent): void {
    // Update live tester readout inside Joy-Con Studio Modal
    const strokeLabel =
      ev.punchType === 'hook'
        ? 'HOOK'
        : ev.punchType === 'uppercut'
          ? 'UPPERCUT'
          : ev.side === 'left'
            ? 'JAB'
            : 'CROSS';
    const readout = `${strokeLabel} · ${ev.peakAccelG.toFixed(1)}G (${ev.mappedSpeedMps.toFixed(1)} m/s)`;
    if (ev.side === 'left') {
      this.elJcLeftLast.textContent = readout;
    } else {
      this.elJcRightLast.textContent = readout;
    }

    if (this.rig.isInXr()) return;

    // If testing in Lobby / Joy-Con Modal, animate 3D glove & play dry mitt whoosh/snap feedback
    if (this.phase !== 'playing') {
      this.audio.ensureInitialized();
      this.rig.triggerDesktopPunch(ev.side, ev.punchType, false, undefined, ev.mappedSpeedMps);
      this.audio.playPunchImpact('GREAT', ev.mappedSpeedMps, false);
      return;
    }

    if (getRoutineMode(this.selectedRoutine) === 'mitt-drill') {
      const activeMitt = this.mittDrill.getActiveMittTarget();
      let chosenType: PunchType = ev.strictAngleClassified;
      let targetPos: THREE.Vector3 | undefined;
      if (activeMitt) {
        targetPos = activeMitt.position;
        if (this.joycon.smartAngleAssist && activeMitt.hand === ev.side) {
          chosenType = activeMitt.punchType;
        }
      }
      this.rig.triggerDesktopPunch(ev.side, chosenType, false, targetPos, ev.mappedSpeedMps);
      return;
    }

    if (getRoutineMode(this.selectedRoutine) === 'rift-combat') {
      const target = this.riftCombat.getPrimaryStrikeTarget(ev.side, ev.strictAngleClassified);
      let chosenType: PunchType = ev.strictAngleClassified;
      let targetPos: THREE.Vector3 | undefined;
      if (target) {
        targetPos = target.position;
        if (
          this.joycon.smartAngleAssist &&
          (target.hand === 'either' || target.hand === ev.side) &&
          target.punchType !== 'any'
        ) {
          chosenType = target.punchType;
        }
      }
      this.rig.triggerDesktopPunch(ev.side, chosenType, false, targetPos, ev.mappedSpeedMps);
      return;
    }

    // Active gameplay: locate closest oncoming target for this hand
    let chosenType: PunchType = ev.strictAngleClassified;
    let bestTargetPos: THREE.Vector3 | undefined;
    let bestDist = Infinity;

    for (const t of this.targetManager.getActiveTargets()) {
      if (t.resolved || t.hand !== ev.side) continue;
      if (t.position.z < -2.15 || t.position.z > 0.25) continue;

      // In Smart Angle Assist (Fitness Boxing mode), any well-timed punch with the matching
      // Joy-Con adapts to the approaching target's angle while scoring real physical G-force speed!
      // In Strict IMU Form mode, only snap to targets matching the classified IMU stroke.
      if (!this.joycon.smartAngleAssist && t.punchType !== ev.strictAngleClassified) {
        continue;
      }

      const d = Math.abs(t.position.z - STRIKE_ZONE_Z);
      if (d < bestDist) {
        bestDist = d;
        bestTargetPos = t.position;
        if (this.joycon.smartAngleAssist) {
          chosenType = t.punchType;
        }
      }
    }

    // Even in Strict mode, if an off-angle target is right at the strike plane, aim toward its XY
    // while keeping the player's actual stroke velocity vector so BAD_ANGLE ('HOOK INWARD!') triggers accurately
    if (!bestTargetPos && !this.joycon.smartAngleAssist) {
      for (const t of this.targetManager.getActiveTargets()) {
        if (t.resolved || t.hand !== ev.side) continue;
        if (t.position.z >= -1.4 && t.position.z <= 0.22) {
          bestTargetPos = t.position;
          break;
        }
      }
    }

    this.rig.triggerDesktopPunch(
      ev.side,
      chosenType,
      false,
      bestTargetPos,
      ev.mappedSpeedMps
    );
  }

  private refreshJoyConUiBadges(): void {
    const l = this.joycon.telemetry.left;
    const r = this.joycon.telemetry.right;
    const anyConn = this.joycon.hasAnyConnected();

    this.elJcLeftStatus.textContent = l.connected
      ? l.mode === 'webhid-imu'
        ? '60Hz Motion IMU'
        : 'Gamepad Mode'
      : 'Disconnected';
    this.elJcLeftStatus.classList.toggle('connected', l.connected);

    this.elJcRightStatus.textContent = r.connected
      ? r.mode === 'webhid-imu'
        ? '60Hz Motion IMU'
        : 'Gamepad Mode'
      : 'Disconnected';
    this.elJcRightStatus.classList.toggle('connected', r.connected);

    if (anyConn) {
      const summary = this.joycon.getConnectedSummary();
      this.btnJoyConModal.textContent = summary;
      this.btnJoyConModal.classList.add('active-toggle');
      this.elJcLobbySub.textContent = `${summary} Ready`;
      if (!this.xrSupport.webxrAvailable) {
        this.elStatusChip.textContent = summary.toUpperCase();
        this.elStatusChip.classList.add('xr-ready');
      }
    } else {
      this.btnJoyConModal.textContent = 'Joy-Con: Pair';
      this.btnJoyConModal.classList.remove('active-toggle');
      this.elJcLobbySub.textContent = this.joycon.isWebHidSupported()
        ? '60Hz Motion IMU + HD Rumble'
        : 'Bluetooth Gamepad Mode';
    }

    this.elJcLiveBanner.classList.toggle('hidden', !anyConn);
  }

  private setMode(mode: WorkoutMode): void {
    if (this.selectedMode === mode) return;
    this.selectedMode = mode;
    this.syncModeTabsUi();

    if (getRoutineMode(this.selectedRoutine) !== mode) {
      const first = WORKOUT_ROUTINES.find((r) => getRoutineMode(r) === mode);
      if (first) {
        this.selectedRoutine = first;
      }
    }
    this.renderRoutineSelector();
  }

  private syncModeTabsUi(): void {
    const isRunway = this.selectedMode === 'runway';
    const isMitt = this.selectedMode === 'mitt-drill';
    const isRift = this.selectedMode === 'rift-combat';
    this.tabModeRunway.classList.toggle('active', isRunway);
    this.tabModeRunway.setAttribute('aria-selected', String(isRunway));
    this.tabModeMitt.classList.toggle('active-mitt', isMitt);
    this.tabModeMitt.setAttribute('aria-selected', String(isMitt));
    this.tabModeRift.classList.toggle('active-rift', isRift);
    this.tabModeRift.setAttribute('aria-selected', String(isRift));
  }

  private renderRoutineSelector(): void {
    this.syncModeTabsUi();
    this.elRoutineList.innerHTML = '';
    const filtered = WORKOUT_ROUTINES.filter((r) => getRoutineMode(r) === this.selectedMode);
    for (const routine of filtered) {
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
    const nextMode = getRoutineMode(routine);
    this.selectedRoutine = routine;
    if (nextMode !== this.selectedMode) {
      this.selectedMode = nextMode;
      this.renderRoutineSelector();
      return;
    }
    for (const child of Array.from(this.elRoutineList.children)) {
      child.classList.toggle('selected', child.id === `routine-${routine.id}`);
    }
    this.updateRoutineMetaHeader();
  }

  private updateRoutineMetaHeader(): void {
    const r = this.selectedRoutine;
    const dur = r.durationSeconds > 0 ? `${r.durationSeconds}s` : '∞';
    if (getRoutineMode(r) === 'mitt-drill' && r.mittConfig) {
      const styleLabel =
        r.mittConfig.style === 'blind'
          ? 'BLIND IQ'
          : r.mittConfig.style === 'burnout'
            ? 'BURNOUT'
            : r.mittConfig.style === 'pro'
              ? 'PRO'
              : 'VISUAL';
      this.elSelectedBpmTag.textContent = `MITTS · ${dur} · ${styleLabel}`;
      this.syncSpatialHudMenuState();
      return;
    }
    if (getRoutineMode(r) === 'rift-combat' && r.riftConfig) {
      const styleLabel =
        r.riftConfig.style === 'boss'
          ? 'BOSS RAID'
          : r.riftConfig.style === 'citadel'
            ? 'GAUNTLET'
            : r.riftConfig.style === 'endless'
              ? 'SURVIVAL'
              : 'SKIRMISH';
      this.elSelectedBpmTag.textContent = `RIFT · ${dur} · ${styleLabel}`;
      this.syncSpatialHudMenuState();
      return;
    }
    this.elSelectedBpmTag.textContent = `${r.bpm} BPM · ${dur}`;
    this.syncSpatialHudMenuState();
  }

  private openJoyConModal(): void {
    this.audio.ensureInitialized();
    this.elJcErrorNotice.classList.add('hidden');
    const hint = document.getElementById('jc-browser-hint')!;
    if (!this.joycon.isWebHidSupported()) {
      hint.innerHTML =
        '<strong>Browser Note:</strong> Direct 60Hz WebHID Motion IMU requires Chrome, Edge, Brave, or Opera. In this browser, pair your Joy-Cons via OS Bluetooth and press any button to play in <strong>Standard Gamepad Mode</strong>.';
    }
    this.refreshJoyConUiBadges();
    this.elJoyConModal.classList.remove('hidden');
  }

  private bindDomEvents(): void {
    document.getElementById('btn-enter-mr')!.addEventListener('click', async () => {
      this.audio.ensureInitialized();
      this.coachVoice.unlock();
      this.setEnvironmentMode('passthrough');
      if (this.xrSupport.arPassthroughSupported) {
        try {
          await this.rig.enterXrSession('passthrough');
          if (this.phase === 'lobby') this.startWorkout();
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
      this.coachVoice.unlock();
      this.setEnvironmentMode('vr');
      if (this.xrSupport.vrSupported) {
        try {
          await this.rig.enterXrSession('vr');
          if (this.phase === 'lobby') this.startWorkout();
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
      this.coachVoice.unlock();
      this.startWorkout();
    });

    // Switch Joy-Con PC Mode Modal & Pairing Controls
    document.getElementById('btn-open-joycon')!.addEventListener('click', () => {
      this.openJoyConModal();
    });
    this.btnJoyConModal.addEventListener('click', () => {
      this.openJoyConModal();
    });
    document.getElementById('btn-close-joycon')!.addEventListener('click', () => {
      this.elJoyConModal.classList.add('hidden');
    });
    document.getElementById('btn-done-joycon')!.addEventListener('click', () => {
      this.elJoyConModal.classList.add('hidden');
      if (this.phase !== 'lobby') {
        this.returnToLobby();
      }
    });

    // Daily Training Statistics Modal Controls
    this.btnStatsModal.addEventListener('click', () => this.openStatsModal());
    document.getElementById('btn-lobby-stats')!.addEventListener('click', () => this.openStatsModal());
    document.getElementById('btn-sum-stats')!.addEventListener('click', () => this.openStatsModal());
    this.btnStatsLobby.addEventListener('click', () => this.returnToLobby());
    document.getElementById('btn-close-stats')!.addEventListener('click', () => {
      this.elStatsModal.classList.add('hidden');
    });
    this.elStatsModal.addEventListener('click', (e) => {
      if (e.target === this.elStatsModal) {
        this.elStatsModal.classList.add('hidden');
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.key === 'Escape' && !this.elStatsModal.classList.contains('hidden')) {
        this.elStatsModal.classList.add('hidden');
        return;
      }
      if (e.key === 'Escape' && !this.elJoyConModal.classList.contains('hidden')) {
        this.elJoyConModal.classList.add('hidden');
        return;
      }
      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        if (
          this.phase === 'countdown' ||
          this.phase === 'playing' ||
          this.phase === 'coaching' ||
          this.phase === 'paused'
        ) {
          this.togglePause();
        }
      }
    });

    ([7, 14, 30] as const).forEach((days) => {
      this.statsRangeButtons[days].addEventListener('click', () => {
        this.statsRange = days;
        this.renderStatsModal();
      });
    });

    (['bar', 'line'] as const).forEach((mode) => {
      this.statsModeButtons[mode].addEventListener('click', () => {
        this.statsChartMode = mode;
        this.renderStatsModal();
      });
    });

    (['kcal', 'punches', 'avgSpeedMps', 'minutes'] as const).forEach((metric) => {
      this.statsKpiButtons[metric].addEventListener('click', () => {
        this.statsMetric = metric;
        this.renderStatsModal();
      });
    });
    document.getElementById('btn-start-joycon')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.coachVoice.unlock();
      this.elJoyConModal.classList.add('hidden');
      this.startWorkout();
    });

    // Coaching Drill Mode Controls
    document.getElementById('btn-start-coach')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.coachVoice.unlock();
      this.startCoachingDrill();
    });
    document.getElementById('btn-coach-demo')!.addEventListener('click', () => {
      if (this.phase !== 'coaching') return;
      const step = this.coachSteps[this.coachStepIdx];
      if (step) {
        this.enterCoachStep(this.coachStepIdx);
      }
    });
    document.getElementById('btn-coach-skip')!.addEventListener('click', () => {
      if (this.phase !== 'coaching') return;
      this.enterCoachStep(this.coachStepIdx + 1);
    });
    document.getElementById('btn-coach-exit')!.addEventListener('click', () => {
      this.returnToLobby();
    });
    document.getElementById('btn-coach-again')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.coachVoice.unlock();
      this.startCoachingDrill();
    });
    document.getElementById('btn-coach-to-lobby')!.addEventListener('click', () => {
      this.returnToLobby();
    });

    document.getElementById('btn-pair-jc-left')!.addEventListener('click', async () => {
      this.elJcErrorNotice.classList.add('hidden');
      try {
        await this.joycon.requestPairJoyCon('left');
        this.refreshJoyConUiBadges();
      } catch (err) {
        this.elJcErrorNotice.textContent = (err as Error).message;
        this.elJcErrorNotice.classList.remove('hidden');
      }
    });

    document.getElementById('btn-pair-jc-right')!.addEventListener('click', async () => {
      this.elJcErrorNotice.classList.add('hidden');
      try {
        await this.joycon.requestPairJoyCon('right');
        this.refreshJoyConUiBadges();
      } catch (err) {
        this.elJcErrorNotice.textContent = (err as Error).message;
        this.elJcErrorNotice.classList.remove('hidden');
      }
    });

    document.getElementById('btn-sim-jc-left')!.addEventListener('click', () => {
      this.joycon.pulseRumble('left', 0.7, 90);
      this.joycon.telemetry.left.dynAccelG = 2.9;
      this.handleJoyConPunch({
        side: 'left',
        punchType: 'straight',
        peakAccelG: 2.9,
        mappedSpeedMps: 5.2,
        strictAngleClassified: 'straight',
      });
    });

    document.getElementById('btn-sim-jc-right')!.addEventListener('click', () => {
      this.joycon.pulseRumble('right', 0.7, 90);
      this.joycon.telemetry.right.dynAccelG = 3.4;
      this.handleJoyConPunch({
        side: 'right',
        punchType: 'hook',
        peakAccelG: 3.4,
        mappedSpeedMps: 5.7,
        strictAngleClassified: 'hook',
      });
    });

    const setSensitivity = (sens: JoyConSensitivity) => {
      this.joycon.sensitivity = sens;
      document
        .getElementById('jc-sens-light')!
        .classList.toggle('active-toggle', sens === 'light');
      document
        .getElementById('jc-sens-standard')!
        .classList.toggle('active-toggle', sens === 'standard');
      document
        .getElementById('jc-sens-heavy')!
        .classList.toggle('active-toggle', sens === 'heavy');
    };
    document
      .getElementById('jc-sens-light')!
      .addEventListener('click', () => setSensitivity('light'));
    document
      .getElementById('jc-sens-standard')!
      .addEventListener('click', () => setSensitivity('standard'));
    document
      .getElementById('jc-sens-heavy')!
      .addEventListener('click', () => setSensitivity('heavy'));

    const btnAssist = document.getElementById('btn-jc-assist')!;
    btnAssist.addEventListener('click', () => {
      this.joycon.smartAngleAssist = !this.joycon.smartAngleAssist;
      btnAssist.textContent = this.joycon.smartAngleAssist
        ? 'Smart Angle Assist: On'
        : 'Strict IMU Form: On';
      btnAssist.classList.toggle('active-toggle', this.joycon.smartAngleAssist);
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
      this.btnAutoCoach.textContent = `Auto: ${this.rig.autoCoachEnabled ? 'On' : 'Off'}`;
      this.btnAutoCoach.classList.toggle('active-toggle', this.rig.autoCoachEnabled);
    });

    this.btnCalibrate.addEventListener('click', () => {
      this.rig.calibrateStandingPose();
    });

    this.btnVoice.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.workoutOptions.voiceCoach = !this.workoutOptions.voiceCoach;
      this.coachVoice.setEnabled(this.workoutOptions.voiceCoach);
      saveWorkoutOptions(this.workoutOptions);
      this.refreshWorkoutOptionsUi();
      if (this.workoutOptions.voiceCoach) {
        this.coachVoice.speak('Coach voice ready.', true);
      }
    });

    const setStanceMode = (mode: StanceMode) => {
      this.workoutOptions.stanceMode = mode;
      saveWorkoutOptions(this.workoutOptions);
      this.activeSouthpaw = mode === 'southpaw';
      this.coachAvatar.setStance(this.activeSouthpaw);
      this.mittDrill.setSouthpaw(this.activeSouthpaw);
      this.riftCombat.setSouthpaw(this.activeSouthpaw);
      this.refreshWorkoutOptionsUi();
    };
    this.optStanceOrthodox.addEventListener('click', () => setStanceMode('orthodox'));
    this.optStanceSouthpaw.addEventListener('click', () => setStanceMode('southpaw'));
    this.optStanceAuto.addEventListener('click', () => setStanceMode('auto-switch'));

    this.tabModeRunway.addEventListener('click', () => this.setMode('runway'));
    this.tabModeMitt.addEventListener('click', () => this.setMode('mitt-drill'));
    this.tabModeRift.addEventListener('click', () => this.setMode('rift-combat'));

    const setArenaTheme = (theme: ArenaTheme) => {
      this.workoutOptions.arenaTheme = theme;
      saveWorkoutOptions(this.workoutOptions);
      this.arena.setTheme(theme);
      this.refreshWorkoutOptionsUi();
    };
    this.optThemeMidnight.addEventListener('click', () => setArenaTheme('midnight'));
    this.optThemeRooftop.addEventListener('click', () => setArenaTheme('rooftop'));
    this.optThemeChampionship.addEventListener('click', () => setArenaTheme('championship'));
    this.optThemeRift.addEventListener('click', () => setArenaTheme('rift'));

    this.optVoiceSampled.addEventListener('click', () => this.setVoiceEngine('sampled'));
    this.optVoiceBrowser.addEventListener('click', () => this.setVoiceEngine('browser'));
    this.optMusicTone.addEventListener('click', () => this.setMusicEngine('tone'));
    this.optMusicClassic.addEventListener('click', () => this.setMusicEngine('classic'));

    this.optAssistSquats.addEventListener('click', () => {
      this.workoutOptions.allowSquats = !this.workoutOptions.allowSquats;
      saveWorkoutOptions(this.workoutOptions);
      this.mittDrill.updateOptions(this.workoutOptions);
      this.riftCombat.updateOptions(this.workoutOptions);
      this.refreshWorkoutOptionsUi();
    });
    this.optAssistSlips.addEventListener('click', () => {
      this.workoutOptions.allowSlips = !this.workoutOptions.allowSlips;
      saveWorkoutOptions(this.workoutOptions);
      this.mittDrill.updateOptions(this.workoutOptions);
      this.riftCombat.updateOptions(this.workoutOptions);
      this.refreshWorkoutOptionsUi();
    });
    this.optAssistBody.addEventListener('click', () => {
      this.workoutOptions.allowBodyShots = !this.workoutOptions.allowBodyShots;
      saveWorkoutOptions(this.workoutOptions);
      this.mittDrill.updateOptions(this.workoutOptions);
      this.riftCombat.updateOptions(this.workoutOptions);
      this.refreshWorkoutOptionsUi();
    });
    this.optSitFit.addEventListener('click', () => {
      this.workoutOptions.sitFitMode = !this.workoutOptions.sitFitMode;
      saveWorkoutOptions(this.workoutOptions);
      this.mittDrill.updateOptions(this.workoutOptions);
      this.riftCombat.updateOptions(this.workoutOptions);
      this.refreshWorkoutOptionsUi();
    });

    this.btnMute.addEventListener('click', () => {
      const nextMuted = !this.audio.isMuted();
      this.audio.setMuted(nextMuted);
      this.coachVoice.setMuted(nextMuted);
      this.btnMute.textContent = `Sound: ${nextMuted ? 'Muted' : 'On'}`;
    });

    this.btnPauseRound.addEventListener('click', () => {
      this.togglePause();
    });

    this.btnStopRound.addEventListener('click', () => {
      this.finishWorkout();
    });

    this.btnTopbarLobby.addEventListener('click', () => {
      this.returnToLobby();
    });

    document.getElementById('btn-resume-round')!.addEventListener('click', () => {
      this.resumeWorkout();
    });

    document.getElementById('btn-pause-restart')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      if (this.pausedFromPhase === 'coaching') {
        this.startCoachingDrill();
      } else {
        this.startWorkout();
      }
    });

    this.btnPauseEnd.addEventListener('click', () => {
      if (this.pausedFromPhase === 'coaching') {
        this.finishCoachingDrill();
      } else {
        this.finishWorkout();
      }
    });

    document.getElementById('btn-pause-lobby')!.addEventListener('click', () => {
      this.returnToLobby();
    });

    this.btnPauseEnv.addEventListener('click', () => this.toggleEnvironmentMode());
    this.btnPauseCalibrate.addEventListener('click', () => this.rig.calibrateStandingPose());
    this.btnPauseVoiceEngine.addEventListener('click', () => {
      const next: VoiceEngine =
        this.workoutOptions.voiceEngine === 'sampled' ? 'browser' : 'sampled';
      this.setVoiceEngine(next);
    });
    this.btnPauseMusicEngine.addEventListener('click', () => {
      const next: MusicEngine =
        this.audio.getEffectiveMusicEngine() === 'tone' ? 'classic' : 'tone';
      this.setMusicEngine(next);
    });

    document.getElementById('btn-replay')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.startWorkout();
    });

    document.getElementById('btn-next-routine')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.startNextRoutine();
    });

    document.getElementById('btn-back-lobby')!.addEventListener('click', () => {
      this.returnToLobby();
    });

    this.btnSumEnv.addEventListener('click', () => this.toggleEnvironmentMode());
    this.btnSumCalibrate.addEventListener('click', () => this.rig.calibrateStandingPose());

    document.getElementById('btn-coach-next-workout')!.addEventListener('click', () => {
      this.audio.ensureInitialized();
      this.startNextRoutine();
    });

    this.btnCoachSumEnv.addEventListener('click', () => this.toggleEnvironmentMode());
    this.btnCoachSumCalibrate.addEventListener('click', () => this.rig.calibrateStandingPose());

    // Interactive Desktop / Touch Strike & Stance Pad Bar
    this.bindSmartPunchButton('act-left-jab', 'left', 'straight');
    this.bindSmartPunchButton('act-left-hook', 'left', 'hook');
    this.bindSmartPunchButton('act-left-upper', 'left', 'uppercut');
    this.bindSmartPunchButton('act-right-cross', 'right', 'straight');
    this.bindSmartPunchButton('act-right-hook', 'right', 'hook');
    this.bindSmartPunchButton('act-right-upper', 'right', 'uppercut');

    // Enhance keyboard hotkeys with lane height target-assist when target matches hand & punchType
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

  private throwAssistedDesktopPunch(side: HandSide, punchType: PunchType): void {
    if (getRoutineMode(this.selectedRoutine) === 'mitt-drill') {
      const activeMitt = this.mittDrill.getActiveMittTarget();
      this.rig.triggerDesktopPunch(side, punchType, false, activeMitt?.position);
      return;
    }

    if (getRoutineMode(this.selectedRoutine) === 'rift-combat') {
      const target = this.riftCombat.getPrimaryStrikeTarget(side, punchType);
      this.rig.triggerDesktopPunch(side, punchType, false, target?.position);
      return;
    }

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

  private toggleEnvironmentMode(): void {
    const next: EnvironmentMode =
      this.arena.getEnvironmentMode() === 'vr' ? 'passthrough' : 'vr';
    this.setEnvironmentMode(next);
  }

  private syncCalibrationButtons(heightM: number): void {
    const heightLabel = `${heightM.toFixed(2)}m`;
    const calLabel = `Calibrate · ${heightLabel}`;
    this.btnCalibrate.textContent = heightLabel;
    this.btnPauseCalibrate.textContent = calLabel;
    this.btnSumCalibrate.textContent = calLabel;
    this.btnCoachSumCalibrate.textContent = calLabel;
    this.syncSpatialHudMenuState();
  }

  private startNextRoutine(): void {
    const idx = WORKOUT_ROUTINES.findIndex((r) => r.id === this.selectedRoutine.id);
    const next = WORKOUT_ROUTINES[(idx + 1) % WORKOUT_ROUTINES.length];
    this.selectRoutine(next);
    this.startWorkout();
  }

  private syncSpatialHudMenuState(): void {
    const modeRoutines = WORKOUT_ROUTINES.filter(
      (r) => getRoutineMode(r) === this.selectedMode
    );
    this.spatialHud.syncMenuState({
      selectedMode: this.selectedMode,
      modeRoutines,
      selectedRoutineId: this.selectedRoutine.id,
      envMode: this.arena.getEnvironmentMode(),
      calibratedHeightM: this.rig.head.calibratedHeight,
      musicEngine: this.audio.getEffectiveMusicEngine(),
      pausedFromCoaching: this.pausedFromPhase === 'coaching',
      summaryKind: this.lastSummaryKind,
    });
  }

  private getCurrentMusicStyle(): MusicStyle {
    const mode = getRoutineMode(this.selectedRoutine);
    return mode === 'rift-combat' ? 'rift' : mode === 'mitt-drill' ? 'gym' : 'hiit';
  }

  private setMusicEngine(engine: MusicEngine): void {
    this.audio.ensureInitialized();
    this.workoutOptions.musicEngine = engine;
    saveWorkoutOptions(this.workoutOptions);
    this.audio.setMusicEngine(engine);

    if (this.phase === 'playing') {
      if (engine === 'tone') {
        this.audio.startMusic({
          bpm: this.selectedRoutine.bpm,
          style: this.getCurrentMusicStyle(),
          routineId: this.selectedRoutine.id,
          startOffsetSec: this.stats.elapsedSeconds,
        });
      } else {
        this.audio.resetBeatTracker(this.stats.elapsedSeconds * (this.selectedRoutine.bpm / 60));
      }
    } else if (this.phase === 'lobby') {
      this.audio.playMusicEnginePreview(engine);
    }

    this.refreshWorkoutOptionsUi();
    this.syncSpatialHudMenuState();
  }

  private setEnvironmentMode(mode: EnvironmentMode): void {
    this.arena.setEnvironmentMode(mode);
    const isMr = mode === 'passthrough';
    const shortLabel = isMr ? 'MR Mode' : 'VR Gym';
    this.btnToggleEnv.textContent = shortLabel;
    this.btnToggleEnv.classList.toggle('active-toggle', isMr);

    const arenaLabel = `Arena: ${shortLabel}`;
    for (const btn of [this.btnPauseEnv, this.btnSumEnv, this.btnCoachSumEnv]) {
      btn.textContent = arenaLabel;
      btn.classList.toggle('active-toggle', isMr);
    }

    const showDesktopMrBackdrop = isMr && !this.rig.isInXr();
    this.elMrBackdrop.classList.toggle('hidden', !showDesktopMrBackdrop);
    this.syncSpatialHudMenuState();
  }

  private showNotice(msg: string): void {
    this.elStatusNotice.textContent = msg;
    this.elStatusNotice.classList.remove('hidden');
  }

  private setVoiceEngine(engine: VoiceEngine): void {
    this.audio.ensureInitialized();
    this.workoutOptions.voiceEngine = engine;
    this.coachVoice.setEngine(engine);
    saveWorkoutOptions(this.workoutOptions);
    this.refreshWorkoutOptionsUi();
    if (this.workoutOptions.voiceCoach && !this.audio.isMuted()) {
      this.coachVoice.speak('Coach voice ready.', true);
    }
  }

  private refreshWorkoutOptionsUi(): void {
    const o = this.workoutOptions;
    const browserSpeechSupported = this.coachVoice.isBrowserSpeechSupported();
    const effectiveEngine = this.coachVoice.getEffectiveEngine();
    const engineLabel = effectiveEngine === 'sampled' ? 'Digitized' : 'Browser API';

    this.btnVoice.textContent = `Voice: ${o.voiceCoach ? 'On' : 'Off'}`;
    this.btnVoice.title = `Toggle Spoken Coach Callouts (${engineLabel})`;
    this.btnVoice.classList.toggle('active-toggle', o.voiceCoach);

    this.optVoiceGroup.classList.toggle('hidden', this.questBrowser);
    this.btnPauseVoiceEngine.classList.toggle('hidden', this.questBrowser);
    this.optVoiceSampled.classList.toggle(
      'active',
      o.voiceEngine === 'sampled' || !browserSpeechSupported
    );
    this.optVoiceBrowser.classList.toggle(
      'active',
      o.voiceEngine === 'browser' && browserSpeechSupported
    );
    this.optVoiceBrowser.disabled = !browserSpeechSupported;
    this.btnPauseVoiceEngine.textContent = `Voice: ${engineLabel}`;

    const musicPref = o.musicEngine;
    const musicFallback = this.audio.didToneFallback() && musicPref === 'tone';
    this.optMusicTone.classList.toggle('active', musicPref === 'tone' && !musicFallback);
    this.optMusicClassic.classList.toggle('active', musicPref === 'classic' || musicFallback);
    this.btnPauseMusicEngine.textContent = musicFallback
      ? 'Music: Classic (Fallback)'
      : `Music: ${musicPref === 'classic' ? 'Classic' : 'Tone Synth'}`;

    this.optStanceOrthodox.classList.toggle('active', o.stanceMode === 'orthodox');
    this.optStanceSouthpaw.classList.toggle('active', o.stanceMode === 'southpaw');
    this.optStanceAuto.classList.toggle('active', o.stanceMode === 'auto-switch');

    this.optAssistSquats.classList.toggle('active', o.allowSquats && !o.sitFitMode);
    this.optAssistSlips.classList.toggle('active', o.allowSlips && !o.sitFitMode);
    this.optAssistBody.classList.toggle('active', o.allowBodyShots);
    this.optAssistSquats.disabled = o.sitFitMode;
    this.optAssistSlips.disabled = o.sitFitMode;
    this.optSitFit.classList.toggle('active-sit', o.sitFitMode);

    this.optThemeMidnight.classList.toggle('active', o.arenaTheme === 'midnight');
    this.optThemeRooftop.classList.toggle('active', o.arenaTheme === 'rooftop');
    this.optThemeChampionship.classList.toggle('active', o.arenaTheme === 'championship');
    this.optThemeRift.classList.toggle('active', o.arenaTheme === 'rift');
  }

  private renderProgressUi(): void {
    const snap = this.progressSnapshot;
    const streakText = `${snap.streakDays}D STREAK`;
    this.elLobbyStreakBadge.textContent = streakText;
    this.elSumStreakBadge.textContent = streakText;

    const stampsHtml = snap.last7Days
      .map(
        (d) =>
          `<span class="day-stamp${d.stamped ? ' stamped' : ''}${d.isToday ? ' today' : ''}" title="${d.date}">${d.stamped ? '✓' : d.label}</span>`
      )
      .join('');
    this.elLobbyCalendarRow.innerHTML = stampsHtml;
    this.elSumCalendarRow.innerHTML = stampsHtml;

    const missionsHtml = snap.missions
      .map(
        (m) =>
          `<div class="mission-chip${m.done ? ' done' : ''}"><span>${m.label}</span><strong>${m.done ? '✓' : `${m.current}/${m.target}`}</strong></div>`
      )
      .join('');
    this.elLobbyMissionsRow.innerHTML = missionsHtml;
    this.elSumMissionsRow.innerHTML = missionsHtml;

    const lt = snap.lifetime;
    const ltMin = (lt.totalSeconds / 60).toFixed(1);
    const ltAvgSpeed =
      lt.speedPunchCount > 0 ? (lt.speedSumMps / lt.speedPunchCount).toFixed(1) : '0.0';
    const ltRoundsLabel = `${lt.workouts} ${lt.workouts === 1 ? 'round' : 'rounds'}`;
    this.elSumLifetimeNote.textContent = `LIFETIME: ${ltRoundsLabel} · ${ltMin} min · ${lt.punches.toLocaleString()} punches · ${ltAvgSpeed} m/s avg · ${lt.kcal.toFixed(1)} kcal`;
  }

  private openStatsModal(): void {
    this.progressSnapshot = getProgressSnapshot();
    this.elJoyConModal.classList.add('hidden');
    this.btnStatsLobby.classList.toggle('hidden', this.phase === 'lobby');
    const series = buildDailySeries(this.progressSnapshot.dailyHistory, this.statsRange);
    let defaultDate = series[series.length - 1]?.date ?? null;
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i].workouts > 0 || series[i].punches > 0 || series[i].kcal > 0) {
        defaultDate = series[i].date;
        break;
      }
    }
    this.statsSelectedDate = defaultDate;
    this.renderStatsModal();
    this.elStatsModal.classList.remove('hidden');
  }

  private renderStatsModal(): void {
    const series = buildDailySeries(this.progressSnapshot.dailyHistory, this.statsRange);

    // Sync active segmented toggle buttons
    ([7, 14, 30] as const).forEach((d) => {
      this.statsRangeButtons[d].classList.toggle('active', this.statsRange === d);
    });
    (['bar', 'line'] as const).forEach((m) => {
      this.statsModeButtons[m].classList.toggle('active', this.statsChartMode === m);
    });
    (['kcal', 'punches', 'avgSpeedMps', 'minutes'] as const).forEach((metric) => {
      const btn = this.statsKpiButtons[metric];
      const active = this.statsMetric === metric;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    // Period aggregate KPIs
    const totalKcal = series.reduce((a, p) => a + p.kcal, 0);
    const totalPunches = series.reduce((a, p) => a + p.punches, 0);
    const totalMinutes = series.reduce((a, p) => a + p.minutes, 0);
    const totalWorkouts = series.reduce((a, p) => a + p.workouts, 0);
    const speedSum = series.reduce((a, p) => a + p.speedSumMps, 0);
    const speedCount = series.reduce((a, p) => a + p.speedPunchCount, 0);
    const avgSpeed = speedCount > 0 ? speedSum / speedCount : 0;
    const peakSpeed = series.reduce((a, p) => Math.max(a, p.peakSpeedMps), 0);
    const activeDays = series.filter((p) => p.workouts > 0 || p.punches > 0 || p.kcal > 0).length;
    const denom = Math.max(1, activeDays);

    document.getElementById('stats-kpi-kcal-val')!.textContent = `${totalKcal.toFixed(1)} kcal`;
    document.getElementById('stats-kpi-kcal-sub')!.textContent =
      activeDays > 0 ? `${(totalKcal / denom).toFixed(1)} / active day` : '0 active days';

    document.getElementById('stats-kpi-punches-val')!.textContent = totalPunches.toLocaleString();
    document.getElementById('stats-kpi-punches-sub')!.textContent =
      activeDays > 0 ? `${Math.round(totalPunches / denom)} / active day` : '0 active days';

    document.getElementById('stats-kpi-speed-val')!.textContent = `${avgSpeed.toFixed(1)} m/s`;
    document.getElementById('stats-kpi-speed-sub')!.textContent = `Peak ${peakSpeed.toFixed(1)} m/s`;

    document.getElementById('stats-kpi-minutes-val')!.textContent = `${totalMinutes.toFixed(1)} min`;
    document.getElementById('stats-kpi-minutes-sub')!.textContent =
      `${totalWorkouts} ${totalWorkouts === 1 ? 'round' : 'rounds'}`;

    // Keep selected date valid inside current range
    const validSelected = series.find((p) => p.date === this.statsSelectedDate);
    if (!validSelected) {
      let fallback = series[series.length - 1] ?? null;
      for (let i = series.length - 1; i >= 0; i--) {
        if (series[i].workouts > 0 || series[i].punches > 0 || series[i].kcal > 0) {
          fallback = series[i];
          break;
        }
      }
      this.statsSelectedDate = fallback?.date ?? null;
    }

    const meta = METRIC_META[this.statsMetric];
    this.elStatsChartHeading.textContent = `Daily ${meta.label}`;
    this.elStatsChartSub.textContent = `Last ${this.statsRange} days · ${
      this.statsChartMode === 'bar' ? 'Bar chart' : 'Smooth line chart'
    } · ${meta.unit}`;

    renderDailyStatsChart(this.elStatsChartHost, {
      points: series,
      metric: this.statsMetric,
      mode: this.statsChartMode,
      selectedDate: this.statsSelectedDate,
      onSelectDate: (date) => {
        this.statsSelectedDate = date;
        this.renderStatsModal();
      },
    });

    // Update Selected Day Detail Strip
    const selectedPoint =
      series.find((p) => p.date === this.statsSelectedDate) ?? series[series.length - 1];
    if (selectedPoint) {
      const roundTag =
        selectedPoint.workouts > 0
          ? ` (${selectedPoint.workouts} ${selectedPoint.workouts === 1 ? 'round' : 'rounds'})`
          : ' (rest day)';
      const todayTag = selectedPoint.isToday ? ' · TODAY' : '';
      this.elStatsDayTitle.textContent =
        `${selectedPoint.weekday.toUpperCase()}, ${selectedPoint.shortDate.toUpperCase()}${todayTag}${roundTag}`;
      this.elStatsDayKcal.textContent = `${selectedPoint.kcal.toFixed(1)} kcal`;
      this.elStatsDayPunches.textContent = `${selectedPoint.punches.toLocaleString()} hits`;
      this.elStatsDaySpeed.textContent =
        selectedPoint.speedPunchCount > 0
          ? `${selectedPoint.avgSpeedMps.toFixed(1)} m/s avg · ${selectedPoint.peakSpeedMps.toFixed(1)} peak`
          : '— m/s';
      this.elStatsDayMinutes.textContent = `${selectedPoint.minutes.toFixed(1)} min`;
    }

    // Update Lifetime Achievement Footer
    const lt = this.progressSnapshot.lifetime;
    const ltMin = (lt.totalSeconds / 60).toFixed(1);
    const ltAvgSpeed =
      lt.speedPunchCount > 0 ? (lt.speedSumMps / lt.speedPunchCount).toFixed(1) : '0.0';
    const ltRoundsLabel = `${lt.workouts} ${lt.workouts === 1 ? 'round' : 'rounds'}`;
    this.elStatsLifetimeBar.textContent =
      `LIFETIME: ${ltRoundsLabel} · ${ltMin} min · ${lt.punches.toLocaleString()} punches · ${ltAvgSpeed} m/s avg (${lt.peakSpeedMps.toFixed(1)} peak) · ${lt.kcal.toFixed(1)} kcal · ${this.progressSnapshot.streakDays}D streak`;
  }

  public startWorkout(): void {
    this.audio.stopMusic();
    this.audio.ensureInitialized();
    this.audio.resetBeatTracker();
    this.coachVoice.cancel();
    this.targetManager.clearAll();
    this.mittDrill.reset();
    this.riftCombat.reset();
    this.autoPunchedTargetIds.clear();
    this.autoPunchedMittIds.clear();
    this.autoPunchedRiftIds.clear();
    this.lastAutoMittId = -1;
    this.autoMittReactTimer = 0;
    this.lastMittStepsKey = '';
    this.lastAutoRiftId = -1;
    this.autoRiftReactTimer = 0;
    this.autoRiftAltHand = 'left';
    this.riftKOs = 0;
    this.rig.setAutoDodge(false, 0);

    const mode = getRoutineMode(this.selectedRoutine);
    const isMitt = mode === 'mitt-drill';
    const isRift = mode === 'rift-combat';
    this.coachVoice.unlock();
    if (isMitt) {
      this.coachVoice.preloadGroup('mitt');
    } else if (isRift) {
      this.coachVoice.preloadGroup('rift');
    }

    this.stats = this.createEmptyStats(this.selectedRoutine);
    this.activeSteps = [...this.selectedRoutine.steps];
    this.nextStepIndex = 0;
    this.endlessCursorBeat = 4;

    this.activeSouthpaw = this.workoutOptions.stanceMode === 'southpaw';
    this.announcedTenSec = false;
    this.consecutiveMisses = 0;
    if (this.workoutOptions.stanceMode === 'auto-switch') {
      this.nextStanceSwitchSec =
        this.selectedRoutine.durationSeconds > 0
          ? this.selectedRoutine.durationSeconds * 0.5
          : 45;
    } else {
      this.nextStanceSwitchSec = Infinity;
    }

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
    this.audio.playCountdownRiser(this.countdownSec);

    this.elLobby.classList.add('hidden');
    this.elSummaryModal.classList.add('hidden');
    this.elPauseModal.classList.add('hidden');
    this.elJoyConModal.classList.add('hidden');
    this.elStatsModal.classList.add('hidden');
    this.elCoachingHud.classList.add('hidden');
    this.elCoachSummaryModal.classList.add('hidden');
    this.elMittComboStrip.classList.add('hidden');
    this.elRiftHud.classList.add('hidden');
    this.elLiveMetrics.classList.remove('hidden');
    this.elDesktopBar.classList.toggle('hidden', this.rig.isInXr());
    this.btnStatsModal.classList.add('hidden');
    this.btnPauseRound.textContent = 'Pause';
    this.btnPauseRound.classList.remove('hidden');
    this.btnStopRound.classList.remove('hidden');
    this.btnTopbarLobby.classList.remove('hidden');
    this.coachSummaryBanner = '';

    if (isRift) {
      if (this.savedArenaThemeBeforeRift === null) {
        this.savedArenaThemeBeforeRift = this.workoutOptions.arenaTheme;
      }
      this.arena.setTheme('rift');
      this.coachAvatar.setMittMode(false);
      this.coachAvatar.setEnabled(false);
    } else {
      if (this.savedArenaThemeBeforeRift !== null) {
        this.arena.setTheme(this.savedArenaThemeBeforeRift);
        this.savedArenaThemeBeforeRift = null;
      }
      this.coachAvatar.setEnabled(true);
      if (isMitt) {
        this.coachAvatar.setPlacement(
          'mitts',
          this.rig.head.calibratedHeight,
          this.rig.head.calibratedCenterX,
          this.rig.head.calibratedCenterZ
        );
        this.coachAvatar.setMittMode(true);
        this.coachAvatar.setMittHold(null);
        this.coachAvatar.clearCounterSwing();
        this.coachAvatar.setHighlightColor(0xeab308);
      } else {
        this.coachAvatar.setMittMode(false);
        this.coachAvatar.setPlacement('side', this.rig.head.calibratedHeight);
        this.coachAvatar.setHighlightColor(0x38bdf8);
        this.coachAvatar.playDemo('idle');
      }
      this.coachAvatar.setStance(this.activeSouthpaw);
    }

    this.refreshJoyConUiBadges();
    this.refreshHudDom();
    this.syncSpatialHudMenuState();
  }

  private togglePause(): void {
    if (this.phase === 'countdown' || this.phase === 'playing' || this.phase === 'coaching') {
      this.pauseWorkout();
    } else if (this.phase === 'paused') {
      this.resumeWorkout();
    }
  }

  private pauseWorkout(): void {
    if (this.phase !== 'countdown' && this.phase !== 'playing' && this.phase !== 'coaching') {
      return;
    }
    this.pausedFromPhase = this.phase;
    this.phase = 'paused';
    this.audio.pauseMusic();
    this.coachVoice.cancel();
    this.rig.setAutoDodge(false, 0);
    this.btnPauseRound.textContent = 'Resume';
    this.elCenterCallout.classList.add('hidden');
    if (this.pausedFromPhase === 'coaching') {
      this.btnPauseEnd.textContent = 'End Drill';
      this.elPauseRoutineSub.textContent = 'Coaching Drill · Press P, Esc, or Resume to continue';
    } else {
      this.btnPauseEnd.textContent = 'End Round';
      const mode = getRoutineMode(this.selectedRoutine);
      this.elPauseRoutineSub.textContent =
        mode === 'rift-combat'
          ? `${this.selectedRoutine.name} · Rift Combat`
          : mode === 'mitt-drill'
            ? `${this.selectedRoutine.name} · Live Mitt Drill`
            : `${this.selectedRoutine.name} · ${this.selectedRoutine.bpm} BPM`;
    }
    this.syncSpatialHudMenuState();
    if (!this.rig.isInXr()) {
      this.elPauseModal.classList.remove('hidden');
    }
  }

  private resumeWorkout(): void {
    if (this.phase !== 'paused') return;
    this.phase = this.pausedFromPhase;
    if (this.pausedFromPhase === 'playing') {
      this.audio.resumeMusic(this.stats.elapsedSeconds, {
        bpm: this.selectedRoutine.bpm,
        style: this.getCurrentMusicStyle(),
        routineId: this.selectedRoutine.id,
      });
    }
    this.btnPauseRound.textContent = 'Pause';
    this.elPauseModal.classList.add('hidden');
    this.showTransientCallout('RESUMED!', 0.75);
    this.syncSpatialHudMenuState();
  }

  private finishWorkout(): void {
    const mode = getRoutineMode(this.selectedRoutine);
    const wasMitt = mode === 'mitt-drill';
    const wasRift = mode === 'rift-combat';
    this.lastSummaryKind = 'workout';
    this.coachSummaryBanner = '';
    this.phase = 'summary';
    this.audio.stopMusic();
    this.targetManager.clearAll();
    this.mittDrill.reset();
    if (wasRift) {
      this.riftKOs = Math.max(this.riftKOs, this.riftCombat.getKos());
    }
    this.riftCombat.reset();
    this.rig.setAutoDodge(false, 0);
    if (wasMitt) {
      this.coachAvatar.setMittMode(false);
      this.coachAvatar.setPlacement('center', this.rig.head.calibratedHeight);
    }
    if (!wasRift) {
      this.coachAvatar.setEnabled(true);
      this.coachAvatar.triggerCelebration('victory');
    }
    this.audio.playRingBell(3);
    this.audio.playSummaryChord(this.getCurrentMusicStyle());
    this.coachVoice.speak(wasRift ? 'Battle complete! Great fight!' : 'Round complete! Great work!', true);

    this.progressSnapshot = recordCompletedWorkout(this.stats);
    this.renderProgressUi();

    this.elDesktopBar.classList.add('hidden');
    this.elPauseModal.classList.add('hidden');
    this.elMittComboStrip.classList.add('hidden');
    this.elRiftHud.classList.add('hidden');
    this.btnPauseRound.textContent = 'Pause';
    this.btnPauseRound.classList.add('hidden');
    this.btnStopRound.classList.add('hidden');
    this.btnTopbarLobby.classList.remove('hidden');
    this.btnStatsModal.classList.remove('hidden');
    this.elCenterCallout.classList.add('hidden');

    const acc =
      this.stats.targetsTotal > 0
        ? Math.round((this.stats.targetsHit / this.stats.targetsTotal) * 100)
        : 100;

    document.getElementById('summary-routine-name')!.textContent = wasRift
      ? `${this.selectedRoutine.name} · Rift Combat · ${this.riftKOs} KOs`
      : wasMitt
        ? `${this.selectedRoutine.name} · Live Mitt Drill`
        : `${this.selectedRoutine.name} · ${this.selectedRoutine.bpm} BPM`;
    document.getElementById('sum-score')!.textContent = this.stats.score.toLocaleString();
    document.getElementById('sum-accuracy')!.textContent =
      `${acc}% (${this.stats.targetsHit}/${this.stats.targetsTotal})`;
    document.getElementById('sum-streak')!.textContent = `${this.stats.maxCombo}`;
    document.getElementById('sum-speed')!.textContent = `${this.stats.peakSpeedMps.toFixed(1)} m/s`;
    document.getElementById('sum-dodges')!.textContent =
      `${this.stats.dodgesCleared} / ${this.stats.dodgesTotal}`;
    document.getElementById('sum-kcal')!.textContent = `${this.stats.kcalBurned.toFixed(1)} kcal`;

    this.syncSpatialHudMenuState();
    if (!this.rig.isInXr()) {
      this.elSummaryModal.classList.remove('hidden');
    }
  }

  private returnToLobby(): void {
    this.phase = 'lobby';
    this.audio.stopMusic();
    this.coachSummaryBanner = '';
    this.targetManager.clearAll();
    this.mittDrill.reset();
    this.riftCombat.reset();
    if (this.savedArenaThemeBeforeRift !== null) {
      this.arena.setTheme(this.savedArenaThemeBeforeRift);
      this.savedArenaThemeBeforeRift = null;
    }
    this.coachAvatar.setEnabled(true);
    this.coachAvatar.setMittMode(false);
    this.coachVoice.cancel();
    this.elSummaryModal.classList.add('hidden');
    this.elPauseModal.classList.add('hidden');
    this.elJoyConModal.classList.add('hidden');
    this.elStatsModal.classList.add('hidden');
    this.elCoachingHud.classList.add('hidden');
    this.elCoachSummaryModal.classList.add('hidden');
    this.elMittComboStrip.classList.add('hidden');
    this.elRiftHud.classList.add('hidden');
    this.elLiveMetrics.classList.add('hidden');
    this.elDesktopBar.classList.add('hidden');
    this.btnPauseRound.textContent = 'Pause';
    this.btnPauseRound.classList.add('hidden');
    this.btnStopRound.classList.add('hidden');
    this.btnTopbarLobby.classList.add('hidden');
    this.btnStatsModal.classList.remove('hidden');
    this.elCenterCallout.classList.add('hidden');
    this.elLobby.classList.remove('hidden');
    this.coachAvatar.setPlacement('side', this.rig.head.calibratedHeight);
    this.activeSouthpaw = this.workoutOptions.stanceMode === 'southpaw';
    this.coachAvatar.setStance(this.activeSouthpaw);
    this.coachAvatar.setHighlightColor(0x38bdf8);
    this.coachAvatar.playDemo('idle');
    this.syncSpatialHudMenuState();
  }

  public startCoachingDrill(): void {
    this.audio.stopMusic();
    this.audio.ensureInitialized();
    this.coachVoice.cancel();
    this.coachVoice.unlock();
    this.coachVoice.preloadGroup('coach');
    this.targetManager.clearAll();
    this.mittDrill.reset();
    this.riftCombat.reset();
    if (this.savedArenaThemeBeforeRift !== null) {
      this.arena.setTheme(this.savedArenaThemeBeforeRift);
      this.savedArenaThemeBeforeRift = null;
    }
    this.coachAvatar.setEnabled(true);
    this.coachAvatar.setMittMode(false);
    this.rig.setAutoDodge(false, 0);

    this.activeSouthpaw = this.workoutOptions.stanceMode === 'southpaw';
    this.coachSteps = buildCoachDrillSequence(this.workoutOptions, this.activeSouthpaw);
    this.coachResults = [];
    this.coachStepIdx = 0;
    this.coachSwingSide = null;
    this.coachSwingTimer = 0;
    this.coachSwingPeakSpeed = 0;
    this.coachRetryCooldown = 0;
    this.coachSummaryBanner = '';

    this.phase = 'coaching';
    this.elLobby.classList.add('hidden');
    this.elSummaryModal.classList.add('hidden');
    this.elPauseModal.classList.add('hidden');
    this.elJoyConModal.classList.add('hidden');
    this.elStatsModal.classList.add('hidden');
    this.elCoachSummaryModal.classList.add('hidden');
    this.elMittComboStrip.classList.add('hidden');
    this.elLiveMetrics.classList.add('hidden');
    this.btnPauseRound.textContent = 'Pause';
    this.btnPauseRound.classList.remove('hidden');
    this.btnStopRound.classList.add('hidden');
    this.btnTopbarLobby.classList.remove('hidden');
    this.btnStatsModal.classList.remove('hidden');
    this.elCenterCallout.classList.add('hidden');
    this.elCoachingHud.classList.remove('hidden');
    this.elDesktopBar.classList.toggle('hidden', this.rig.isInXr());

    this.coachAvatar.setPlacement('center', this.rig.head.calibratedHeight);
    this.coachAvatar.setStance(this.activeSouthpaw);
    this.enterCoachStep(0);
    this.syncSpatialHudMenuState();
  }

  private enterCoachStep(index: number): void {
    if (index >= this.coachSteps.length) {
      this.finishCoachingDrill();
      return;
    }

    this.coachStepIdx = index;
    const step = this.coachSteps[index];
    this.coachSubState = 'demo';
    this.coachStateTimer = step.kind === 'dodge' ? 2.0 : 1.7;
    this.coachSwingSide = null;
    this.coachSwingTimer = 0;
    this.coachSwingPeakSpeed = 0;
    this.coachRetryCooldown = 0.25;

    this.elCoachStepCounter.textContent = `STEP ${index + 1} / ${this.coachSteps.length}`;
    this.elCoachStatePill.textContent = 'WATCH COACH';
    this.elCoachStatePill.className = 'coach-state-pill';
    this.elCoachMoveTitle.textContent = step.label;
    this.elCoachMoveHint.textContent = step.hintText;
    this.elCoachGradeBox.classList.add('hidden');
    this.stats.currentCallout = `COACH DRILL ${index + 1}/${this.coachSteps.length} · WATCH: ${step.label.toUpperCase()}`;

    this.coachAvatar.setHighlightColor(
      step.hand === 'right' ? 0xf97316 : step.kind === 'dodge' ? 0x34d399 : 0x38bdf8
    );
    this.coachAvatar.playDemo(step.demoMove, true);
    this.coachVoice.speak(step.cueSpeech, true);
  }

  private updateCoaching(dt: number): void {
    const step = this.coachSteps[this.coachStepIdx];
    if (!step) return;

    if (this.coachRetryCooldown > 0) {
      this.coachRetryCooldown -= dt;
    }

    if (this.coachSubState === 'demo') {
      this.coachStateTimer -= dt;
      if (this.coachStateTimer <= 0) {
        this.coachSubState = 'waiting';
        this.elCoachStatePill.textContent = 'YOUR TURN';
        this.elCoachStatePill.className = 'coach-state-pill your-turn';
        this.stats.currentCallout = `YOUR TURN · ${step.label.toUpperCase()}`;
        this.coachAvatar.setHighlightColor(0xeab308);
        this.coachVoice.speak('Your turn!', false);
      }
      return;
    }

    if (this.coachSubState === 'feedback') {
      this.coachStateTimer -= dt;
      if (this.coachStateTimer <= 0) {
        this.enterCoachStep(this.coachStepIdx + 1);
      }
      return;
    }

    // Sub-state: 'waiting' for the player to perform the move
    if (step.kind === 'dodge') {
      const cleared =
        (step.obstacleType === 'duck' && this.rig.head.isDucking) ||
        (step.obstacleType === 'slip-left' && this.rig.head.slipState === 'left') ||
        (step.obstacleType === 'slip-right' && this.rig.head.slipState === 'right');

      if (cleared) {
        this.audio.playDodgeOutcome(true);
        this.rig.pulseHaptic('left', 0.55, 70);
        this.rig.pulseHaptic('right', 0.55, 70);
        this.applyCoachGrade(step, 'S', 0, 'Awesome form! Clean defensive move!');
      }
      return;
    }

    // Punch grading: track peak velocity over a 120ms swing window once speed exceeds 2.0 m/s
    if (this.coachSwingSide === null) {
      if (this.coachRetryCooldown > 0) return;
      const lSpd = this.rig.gloves.left.speed;
      const rSpd = this.rig.gloves.right.speed;
      if (lSpd >= 2.0 || rSpd >= 2.0) {
        const side: HandSide = lSpd >= rSpd ? 'left' : 'right';
        this.coachSwingSide = side;
        this.coachSwingTimer = 0.12;
        this.coachSwingPeakSpeed = this.rig.gloves[side].speed;
        this.coachSwingPeakVel.copy(this.rig.gloves[side].velocity);
      }
      return;
    }

    const activeGlove = this.rig.gloves[this.coachSwingSide];
    if (activeGlove.speed > this.coachSwingPeakSpeed) {
      this.coachSwingPeakSpeed = activeGlove.speed;
      this.coachSwingPeakVel.copy(activeGlove.velocity);
    }

    this.coachSwingTimer -= dt;
    if (this.coachSwingTimer <= 0) {
      const side = this.coachSwingSide;
      const peakSpeed = this.coachSwingPeakSpeed;
      const actualType = classifyPunchDirection(
        this.coachSwingPeakVel.x,
        this.coachSwingPeakVel.y,
        this.coachSwingPeakVel.z
      );

      this.coachSwingSide = null;
      this.coachSwingPeakSpeed = 0;

      const attempt = gradeCoachPunch(step, side, actualType, peakSpeed);
      if (!attempt.accepted) {
        this.coachRetryCooldown = 0.45;
        this.audio.playPunchImpact('WRONG_HAND', peakSpeed, false);
        this.showCoachGradeBox('C', peakSpeed, attempt.tip);
        this.coachVoice.speak(attempt.tip, true);
        return;
      }

      this.audio.playPunchImpact(
        attempt.grade === 'S' ? 'PERFECT' : attempt.grade === 'A' ? 'GREAT' : 'GOOD',
        peakSpeed,
        attempt.grade === 'S'
      );
      this.rig.pulseHaptic(side, attempt.grade === 'S' ? 0.95 : 0.65, 80);
      this.applyCoachGrade(step, attempt.grade, peakSpeed, attempt.tip);
    }
  }

  private showCoachGradeBox(grade: CoachGrade, speedMps: number, tip: string): void {
    this.elCoachGradeBox.classList.remove('hidden');
    this.elCoachGradeBadge.textContent = grade;
    this.elCoachGradeBadge.className = `coach-grade-badge grade-${grade.toLowerCase()}`;
    this.elCoachGradeSpeed.textContent =
      speedMps > 0 ? `${speedMps.toFixed(1)} m/s` : 'CLEARED';
    this.elCoachGradeTip.textContent = tip;
  }

  private applyCoachGrade(
    step: CoachDrillStep,
    grade: CoachGrade,
    speedMps: number,
    tip: string
  ): void {
    this.coachResults.push({ step, grade, speedMps, tip });
    this.coachSubState = 'feedback';
    this.coachStateTimer = 1.65;

    this.elCoachStatePill.textContent = `GRADE: ${grade}`;
    this.elCoachStatePill.className = 'coach-state-pill graded';
    this.stats.currentCallout = `GRADE ${grade} · ${step.label.toUpperCase()}`;
    this.showCoachGradeBox(grade, speedMps, tip);
    this.coachAvatar.setHighlightColor(
      grade === 'S' ? 0xeab308 : grade === 'A' ? 0x34d399 : 0x38bdf8
    );
    if (grade === 'S') {
      this.coachAvatar.triggerCelebration('streak');
    }

    const speechPraise =
      grade === 'S'
        ? `S rank! ${tip}`
        : grade === 'A'
          ? `Great, A rank! ${tip}`
          : `Good try. ${tip}`;
    this.coachVoice.speak(speechPraise, true);
  }

  private finishCoachingDrill(): void {
    this.lastSummaryKind = 'coaching';
    this.phase = 'summary';
    this.elCoachingHud.classList.add('hidden');
    this.elDesktopBar.classList.add('hidden');
    this.elPauseModal.classList.add('hidden');
    this.btnPauseRound.textContent = 'Pause';
    this.btnPauseRound.classList.add('hidden');
    this.btnStopRound.classList.add('hidden');
    this.btnTopbarLobby.classList.remove('hidden');
    this.btnStatsModal.classList.remove('hidden');
    this.coachAvatar.setHighlightColor(0x34d399);
    this.coachAvatar.triggerCelebration('victory');
    this.audio.playRingBell(2);

    const scoreMap: Record<CoachGrade, number> = { S: 4, A: 3, B: 2, C: 1 };
    const avg =
      this.coachResults.length > 0
        ? this.coachResults.reduce((acc, r) => acc + scoreMap[r.grade], 0) /
          this.coachResults.length
        : 3;
    const avgLetter: CoachGrade = avg >= 3.5 ? 'S' : avg >= 2.6 ? 'A' : avg >= 1.8 ? 'B' : 'C';

    this.coachSummaryBanner = `COACHING DRILL COMPLETE!  AVG GRADE: ${avgLetter}  ·  ${this.coachResults.length} MOVES`;
    this.elCoachSumSub.textContent = `Average Grade: ${avgLetter} · ${this.coachResults.length} moves completed`;
    this.elCoachResultsList.innerHTML = this.coachResults
      .map(
        (r) =>
          `<div class="coach-result-item"><span>${r.step.label}</span><span class="coach-grade-badge grade-${r.grade.toLowerCase()}">${r.grade}</span></div>`
      )
      .join('');

    this.syncSpatialHudMenuState();
    if (!this.rig.isInXr()) {
      this.elCoachSummaryModal.classList.remove('hidden');
    }
    this.coachVoice.speak(`Drill complete! Average grade ${avgLetter}. Awesome work!`, true);
  }

  private speakFeedback(text: string, cooldownMs = 2800, priority = false): void {
    const now = performance.now();
    if (now - this.lastFeedbackVoiceMs < cooldownMs) return;
    this.lastFeedbackVoiceMs = now;
    this.coachVoice.speak(text, priority);
  }

  private handleTargetHit(res: PunchResult): void {
    this.stats.targetsTotal += 1;
    this.consecutiveMisses = 0;
    this.audio.playPunchImpact(res.judgment, res.speed, res.powerTarget);

    if (res.judgment === 'WRONG_HAND') {
      this.breakCombo();
      this.rig.pulseHaptic(res.hand, 0.35, 90);
      this.speakFeedback('Wrong hand!', 2400, true);
      this.refreshHudDom();
      return;
    }

    this.stats.targetsHit += 1;
    if (res.judgment === 'PERFECT') {
      this.stats.perfectHits += 1;
    }

    if (res.judgment === 'WEAK') {
      this.speakFeedback('Hit harder!', 3200);
    } else if (res.judgment === 'BAD_ANGLE') {
      const angleTip =
        res.punchType === 'hook'
          ? 'Hook wider!'
          : res.punchType === 'uppercut'
            ? 'Uppercut up!'
            : 'Punch straight!';
      this.speakFeedback(angleTip, 3200);
    }

    if (res.judgment !== 'WEAK') {
      this.incrementCombo();
      const c = this.stats.combo;
      if (c === 10 || c === 20 || c === 30 || c === 36 || (c >= 40 && c % 20 === 0)) {
        this.coachAvatar.triggerCelebration('streak');
      }
      if (c === 10 || c === 20 || c === 30) {
        this.speakFeedback('Nice streak!', 4500);
      }
    }

    const earned = res.points * this.stats.multiplier;
    this.stats.score += earned;
    this.stats.lastSpeedMps = res.speed;
    this.stats.lastPowerPct = res.powerPct;
    this.stats.speedSumMps += res.speed;
    if (res.speed > this.stats.peakSpeedMps) {
      this.stats.peakSpeedMps = res.speed;
    }

    this.stats.kcalBurned += 0.042 + Math.min(0.11, res.speed * 0.011);

    const hapticStrength = res.powerTarget
      ? 1.0
      : THREE.MathUtils.clamp(0.35 + (res.powerPct / 100) * 0.65, 0.3, 1.0);
    const hapticMs = res.powerTarget ? 95 : 55;
    this.rig.pulseHaptic(res.hand, hapticStrength, hapticMs);

    this.refreshHudDom();
  }

  private handleTargetMiss(): void {
    this.stats.targetsTotal += 1;
    this.consecutiveMisses += 1;
    this.breakCombo();
    if (this.consecutiveMisses >= 2) {
      this.speakFeedback('Hands up!', 3800);
    }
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

    // 1. Poll Switch Joy-Con Gamepad fallback & sync IMU dodge/tilt pose to 3D Gloves
    this.joycon.pollStandardGamepads(timeMs);
    const jcDodge = this.joycon.getAggregatedDodgeState(timeMs);
    this.rig.setJoyConPose(
      jcDodge.squatActive,
      jcDodge.slipDir,
      this.joycon.telemetry.left.pitchRad,
      this.joycon.telemetry.left.rollRad,
      this.joycon.telemetry.right.pitchRad,
      this.joycon.telemetry.right.rollRad
    );

    // Update live G-force swing meters if Joy-Con Studio Modal is open
    if (!this.elJoyConModal.classList.contains('hidden')) {
      const lPct = Math.min(100, Math.round((this.joycon.telemetry.left.dynAccelG / 4.2) * 100));
      const rPct = Math.min(100, Math.round((this.joycon.telemetry.right.dynAccelG / 4.2) * 100));
      this.elJcLeftBar.style.width = `${lPct}%`;
      this.elJcRightBar.style.width = `${rPct}%`;
    }

    // 2. Update XR / Desktop / Joy-Con Rig (Head & 3D Boxing Gloves + Velocity Vectors)
    this.rig.setPinchPauseEnabled(
      this.phase === 'countdown' ||
        this.phase === 'playing' ||
        this.phase === 'coaching' ||
        this.phase === 'paused'
    );
    this.rig.update(dt, nowSec);

    if (this.calloutHideTimer > 0) {
      this.calloutHideTimer -= dt;
      if (this.calloutHideTimer <= 0 && this.phase !== 'countdown') {
        this.elCenterCallout.classList.add('hidden');
      }
    }

    // 3. Phase Logic
    if (this.phase === 'countdown') {
      this.countdownSec -= dt;
      const ceilNum = Math.ceil(this.countdownSec);
      if (ceilNum !== this.lastCountdownInt && ceilNum > 0) {
        this.lastCountdownInt = ceilNum;
        this.showTransientCallout(`GET IN STANCE · ${ceilNum}`, 0.9);
        this.coachVoice.speak(String(ceilNum), true);
      }
      if (this.countdownSec <= 0) {
        this.phase = 'playing';
        this.audio.playRingBell(1);
        this.audio.startMusic({
          bpm: this.selectedRoutine.bpm,
          style: this.getCurrentMusicStyle(),
          routineId: this.selectedRoutine.id,
          startOffsetSec: 0,
        });
        this.showTransientCallout('BOX!', 0.85);
        this.coachVoice.speak('Box!', true);
        const startMode = getRoutineMode(this.selectedRoutine);
        if (startMode === 'mitt-drill' && this.selectedRoutine.mittConfig) {
          this.mittDrill.start(
            this.selectedRoutine.mittConfig,
            this.workoutOptions,
            this.activeSouthpaw
          );
          this.refreshMittComboStrip();
        } else if (startMode === 'rift-combat' && this.selectedRoutine.riftConfig) {
          this.riftCombat.start(
            this.selectedRoutine.riftConfig,
            this.workoutOptions,
            this.activeSouthpaw,
            this.rig.head
          );
          this.refreshRiftHud();
        }
      }
      this.arena.updateBeatPulse((nowSec * 2) % 1, 1);
      this.coachAvatar.update(dt, nowSec, (nowSec * 2) % 1);
    } else if (this.phase === 'playing') {
      const isMitt = getRoutineMode(this.selectedRoutine) === 'mitt-drill';
      this.updatePlaying(dt);
      const beatPhase = (this.stats.elapsedSeconds * (this.selectedRoutine.bpm / 60)) % 1;
      this.coachAvatar.update(dt, nowSec, beatPhase);
      if (this.phase === 'playing' && isMitt) {
        this.mittDrill.evaluateInteractions(dt, this.rig.gloves, this.stats.combo);
        this.targetManager.update(dt, this.stats.elapsedSeconds, this.rig.gloves, this.rig.head);
        this.refreshMittComboStrip();
      }
    } else if (this.phase === 'coaching') {
      const idleBeat = ((nowSec * 1.9) % 1 + 1) % 1;
      this.arena.updateBeatPulse(idleBeat, 1);
      this.updateCoaching(dt);
      this.coachAvatar.update(dt, nowSec, idleBeat);
    } else {
      const idleBeat = ((nowSec * (this.selectedRoutine.bpm / 60)) % 1 + 1) % 1;
      this.arena.updateBeatPulse(idleBeat, 1);
      this.coachAvatar.update(dt, nowSec, idleBeat);
    }

    // 4. Update 3D World-Space Spatial HUD
    this.spatialHud.update(
      nowSec,
      this.phase,
      this.selectedRoutine.name,
      this.arena.getEnvironmentMode(),
      this.stats,
      this.rig.head,
      this.rig.isInXr(),
      this.activeSouthpaw ? 'SOUTHPAW' : 'ORTHODOX',
      this.workoutOptions.sitFitMode,
      this.progressSnapshot.streakDays,
      this.rig.isHandTrackingActive(),
      this.rig.getLeftPinchHoldProgress(),
      this.phase === 'summary' && this.lastSummaryKind === 'coaching'
        ? this.coachSummaryBanner
        : undefined
    );

    // 4b. Toggle XR laser pointers (on in menus/between rounds, off while boxing) & hover feedback
    const pointerMenuActive =
      this.rig.isInXr() &&
      (this.phase === 'lobby' || this.phase === 'summary' || this.phase === 'paused');
    this.rig.setPointerMode(pointerMenuActive);

    const hoveredButtonIds = new Set<SpatialActionId>();
    if (pointerMenuActive) {
      for (const ray of this.rig.getControllerRays()) {
        const hit = this.spatialHud.raycastButtons(ray.origin, ray.dir);
        this.rig.updatePointerVisual(ray.index, hit ? hit.distance : null);
        if (hit) {
          hoveredButtonIds.add(hit.id);
        }
      }
    }
    this.spatialHud.setHoveredButtons(hoveredButtonIds);

    // 5. Render Scene
    this.renderer.render(this.scene, this.camera);
  }

  private updatePlaying(dt: number): void {
    const routine = this.selectedRoutine;
    const mode = getRoutineMode(routine);
    const isMitt = mode === 'mitt-drill';
    const isRift = mode === 'rift-combat';
    this.stats.elapsedSeconds += dt;
    const musicSec = this.audio.getActiveMusicTimeSec();
    if (
      musicSec !== null &&
      Number.isFinite(musicSec) &&
      Math.abs(musicSec - this.stats.elapsedSeconds) > 0.004 &&
      Math.abs(musicSec - this.stats.elapsedSeconds) < 0.6
    ) {
      this.stats.elapsedSeconds += (musicSec - this.stats.elapsedSeconds) * Math.min(1, dt * 8);
    }

    this.stats.kcalBurned += (routine.estimatedKcalPerMin / 60) * dt * 0.42;

    // Fitness Boxing mid-round Stance Flip (Orthodox <-> Southpaw)
    if (
      this.workoutOptions.stanceMode === 'auto-switch' &&
      this.stats.elapsedSeconds >= this.nextStanceSwitchSec
    ) {
      this.activeSouthpaw = !this.activeSouthpaw;
      this.coachAvatar.setStance(this.activeSouthpaw);
      this.mittDrill.setSouthpaw(this.activeSouthpaw);
      this.riftCombat.setSouthpaw(this.activeSouthpaw);
      const nextLabel = this.activeSouthpaw ? 'SOUTHPAW' : 'ORTHODOX';
      this.stats.currentCallout = `SWITCH STANCE · ${nextLabel}`;
      this.showTransientCallout(`SWITCH STANCE · ${nextLabel}`, 2.1);
      this.audio.playDodgeOutcome(true);
      this.coachVoice.speak(`Switch stance! ${nextLabel}!`, true);
      this.nextStanceSwitchSec = routine.durationSeconds > 0 ? Infinity : this.stats.elapsedSeconds + 45;
    }

    // 10-second final push warning for timed rounds
    if (
      !this.announcedTenSec &&
      routine.durationSeconds > 20 &&
      routine.durationSeconds - this.stats.elapsedSeconds <= 10
    ) {
      this.announcedTenSec = true;
      this.showTransientCallout('FINAL 10 SECONDS · PUSH!', 1.8);
      this.coachVoice.speak('Ten seconds left! Push!', true);
    }

    const beatsPerSec = routine.bpm / 60;
    const songBeat = this.stats.elapsedSeconds * beatsPerSec;
    const beatPhase = songBeat % 1;
    const musicStyle: MusicStyle = isRift ? 'rift' : isMitt ? 'gym' : 'hiit';
    const riftMusic = isRift ? this.riftCombat.getMusicState() : undefined;
    const dynamics: MusicDynamicState = {
      multiplier: this.stats.multiplier,
      combo: this.stats.combo,
      finalTenSec: this.announcedTenSec,
      bossPhase: riftMusic?.bossPhase,
      staggerFrenzy: riftMusic?.staggerFrenzy,
    };

    this.audio.updateMusic(songBeat, musicStyle, dynamics);
    this.arena.updateBeatPulse(beatPhase, this.stats.multiplier);

    if (isMitt) {
      this.mittDrill.advancePose(dt, this.stats.combo, this.rig.head);
      if (this.rig.autoCoachEnabled && !this.rig.isInXr()) {
        this.runMittAutoCoach(dt);
      }
      this.refreshHudDom();
      if (routine.durationSeconds > 0 && this.stats.elapsedSeconds >= routine.durationSeconds) {
        this.finishWorkout();
      }
      return;
    }

    if (isRift) {
      if (this.rig.autoCoachEnabled && !this.rig.isInXr()) {
        this.runRiftAutoCoach(dt);
      }
      this.riftCombat.update(dt, this.rig.gloves, this.rig.head, this.stats.combo);
      this.targetManager.update(dt, this.stats.elapsedSeconds, this.rig.gloves, this.rig.head);
      this.refreshRiftHud();
      this.refreshHudDom();
      if (
        this.riftCombat.isBossDefeatedVictory() ||
        (routine.durationSeconds > 0 && this.stats.elapsedSeconds >= routine.durationSeconds)
      ) {
        this.finishWorkout();
      }
      return;
    }

    if (routine.endless && songBeat + 16 >= this.endlessCursorBeat) {
      const gen = generateEndlessPhrase(this.endlessCursorBeat, this.stats.combo);
      this.activeSteps.push(...gen.steps);
      this.endlessCursorBeat = gen.nextBeat;
    }

    const travelDistance = Math.abs(SPAWN_Z - STRIKE_ZONE_Z);
    const leadTimeSec = travelDistance / routine.approachSpeed;

    while (this.nextStepIndex < this.activeSteps.length) {
      const rawStep = this.activeSteps[this.nextStepIndex];
      const hitTimeSec = rawStep.beat / beatsPerSec;

      if (hitTimeSec - this.stats.elapsedSeconds > leadTimeSec) {
        break;
      }

      const step = transformStepForWorkout(rawStep, this.workoutOptions, this.activeSouthpaw);
      if (step) {
        if (step.callout) {
          this.stats.currentCallout = step.callout;
        }

        if (step.kind === 'target') {
          this.coachAvatar.playDemo(
            stepToCoachMove('target', { hand: step.hand, punchType: step.punchType }),
            false
          );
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
          this.coachAvatar.playDemo(
            stepToCoachMove('obstacle', { obstacleType: step.obstacleType }),
            false
          );
          const wallCue =
            step.obstacleType === 'duck'
              ? 'Duck!'
              : step.obstacleType === 'slip-left'
                ? 'Slip left!'
                : 'Slip right!';
          this.coachVoice.speak(wallCue, false);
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
      }

      this.nextStepIndex += 1;
    }

    if (this.rig.autoCoachEnabled && !this.rig.isInXr()) {
      this.runAutoCoach();
    }

    this.targetManager.update(dt, this.stats.elapsedSeconds, this.rig.gloves, this.rig.head);

    this.refreshHudDom();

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

    for (const t of this.targetManager.getActiveTargets()) {
      if (t.resolved || this.autoPunchedTargetIds.has(t.id)) continue;
      if (t.position.z >= STRIKE_ZONE_Z - 0.36 && t.position.z <= STRIKE_ZONE_Z + 0.14) {
        this.autoPunchedTargetIds.add(t.id);
        this.rig.triggerDesktopPunch(t.hand, t.punchType, false, t.position);
      }
    }
  }

  private runMittAutoCoach(dt: number): void {
    const dodge = this.mittDrill.getActiveDodgeType();
    this.rig.setAutoDodge(
      dodge === 'duck',
      dodge === 'slip-left' ? -1 : dodge === 'slip-right' ? 1 : 0
    );

    const activeMitt = this.mittDrill.getActiveMittTarget();
    if (!activeMitt || this.autoPunchedMittIds.has(activeMitt.id)) {
      return;
    }

    if (activeMitt.id !== this.lastAutoMittId) {
      this.lastAutoMittId = activeMitt.id;
      this.autoMittReactTimer = 0.28;
    }

    this.autoMittReactTimer -= dt;
    if (this.autoMittReactTimer <= 0) {
      this.autoPunchedMittIds.add(activeMitt.id);
      this.rig.triggerDesktopPunch(activeMitt.hand, activeMitt.punchType, false, activeMitt.position);
    }
  }

  private runRiftAutoCoach(dt: number): void {
    const dodge = this.riftCombat.getActiveDodgeType();
    this.rig.setAutoDodge(
      dodge === 'duck',
      dodge === 'slip-left' ? -1 : dodge === 'slip-right' ? 1 : 0
    );

    const target = this.riftCombat.getPrimaryStrikeTarget();
    if (!target) return;

    if (target.kind === 'projectile') {
      if (target.position.z >= -1.15 && !this.autoPunchedRiftIds.has(target.id)) {
        this.autoPunchedRiftIds.add(target.id);
        const hand: HandSide = target.hand === 'right' ? 'right' : 'left';
        this.rig.triggerDesktopPunch(hand, 'straight', false, target.position);
      }
      return;
    }

    if (target.kind === 'stagger-core') {
      this.autoRiftReactTimer -= dt;
      if (this.autoRiftReactTimer <= 0) {
        this.autoRiftReactTimer = 0.18;
        const hand = this.autoRiftAltHand;
        this.autoRiftAltHand = hand === 'left' ? 'right' : 'left';
        this.rig.triggerDesktopPunch(hand, 'straight', false, target.position);
      }
      return;
    }

    if (this.autoPunchedRiftIds.has(target.id)) return;
    if (target.id !== this.lastAutoRiftId) {
      this.lastAutoRiftId = target.id;
      this.autoRiftReactTimer = 0.26;
    }

    this.autoRiftReactTimer -= dt;
    if (this.autoRiftReactTimer <= 0) {
      this.autoPunchedRiftIds.add(target.id);
      const hand: HandSide = target.hand === 'right' ? 'right' : 'left';
      const punchType = target.punchType === 'any' ? 'straight' : target.punchType;
      this.rig.triggerDesktopPunch(hand, punchType, false, target.position);
    }
  }

  private refreshRiftHud(): void {
    const hud = this.riftCombat.getHudState();
    this.elRiftHud.classList.toggle('hidden', !hud.visible);
    if (!hud.visible) return;

    this.elRiftEnemyName.textContent = hud.enemyName;
    this.elRiftEnemyBadge.textContent = hud.enemyBadge;
    this.elRiftEnemyBadge.className = `rift-badge${
      hud.enemyBadge === 'K.O.!'
        ? ' ko'
        : hud.staggerFrac > 0
          ? ' stagger'
          : ''
    }`;

    this.elRiftKoCount.textContent = `${hud.kos} KO`;
    this.elRiftShieldPill.textContent = hud.secondWindActive
      ? 'SECOND WIND'
      : `SHIELD ${hud.shieldPct}%`;
    this.elRiftShieldPill.className = `rift-shield-pill${
      hud.secondWindActive || hud.shieldPct <= 30 ? ' low' : ''
    }`;

    const hpPct = Math.round(Math.max(0, Math.min(1, hud.hp / Math.max(1, hud.maxHp))) * 100);
    this.elRiftHpFill.style.width = `${hpPct}%`;
    this.elRiftHpFill.className = `rift-hp-fill${hud.staggerFrac > 0 ? ' stagger' : ''}`;
    this.elRiftHpText.textContent = `${hud.hp}/${hud.maxHp}`;

    if (hud.staggerFrac > 0) {
      this.elRiftArmorPips.textContent = 'STAGGERED!';
    } else if (hud.maxArmorPips > 0) {
      const filled = Math.max(0, Math.min(hud.maxArmorPips, hud.armorPips));
      const empty = Math.max(0, hud.maxArmorPips - filled);
      this.elRiftArmorPips.textContent = `ARMOR ${'◆'.repeat(filled)}${'◇'.repeat(empty)}`;
    } else {
      this.elRiftArmorPips.textContent = `WAVE ${hud.waveNumber}`;
    }
    this.elRiftActionHint.textContent = hud.actionHint;
  }

  private refreshMittComboStrip(): void {
    const hud = this.mittDrill.getComboHudState();
    this.elMittComboStrip.classList.toggle('hidden', !hud.visible);
    if (!hud.visible) return;

    this.elMittPhasePill.textContent = hud.phaseText;
    this.elMittPhasePill.className = `mitt-phase-pill${
      hud.phaseText === 'DODGE!'
        ? ' phase-dodge'
        : hud.phaseText === 'COUNTER!'
          ? ' phase-counter'
          : hud.phaseText === 'CLIPPED'
            ? ' phase-clipped'
            : ''
    }`;

    const pct = Math.round(Math.max(0, Math.min(1, hud.reactionFrac)) * 100);
    this.elMittTimerFill.style.width = `${pct}%`;

    const blind = Boolean(this.selectedRoutine.mittConfig?.blindCallout);
    const key = `${hud.comboTitle}|${blind ? 1 : 0}|${hud.steps
      .map((s) => `${s.label}:${s.status}:${s.power ? 1 : 0}`)
      .join(',')}`;
    if (key !== this.lastMittStepsKey) {
      this.lastMittStepsKey = key;
      this.elMittStepsRow.innerHTML = hud.steps
        .map((s) => {
          const classes = ['mitt-step-pill', s.status];
          if (s.kind === 'dodge') {
            classes.push('dodge');
          } else if (s.power) {
            classes.push('power');
          } else if (!blind && s.hand) {
            classes.push(`hand-${s.hand}`);
          }
          return `<span class="${classes.join(' ')}">${s.label}</span>`;
        })
        .join('');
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
