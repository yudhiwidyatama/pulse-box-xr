import type * as THREE from 'three';

export type HandSide = 'left' | 'right';

export type PunchType = 'straight' | 'hook' | 'uppercut';

export type ObstacleType = 'duck' | 'slip-left' | 'slip-right';

export type EnvironmentMode = 'vr' | 'passthrough';

export type GamePhase = 'lobby' | 'countdown' | 'playing' | 'coaching' | 'paused' | 'summary';

export type StanceMode = 'orthodox' | 'southpaw' | 'auto-switch';

export type ArenaTheme = 'midnight' | 'rooftop' | 'championship' | 'rift';

export type VoiceEngine = 'sampled' | 'browser';

export type MusicEngine = 'tone' | 'classic';

export interface WorkoutOptions {
  stanceMode: StanceMode;
  allowSquats: boolean;
  allowSlips: boolean;
  allowBodyShots: boolean;
  sitFitMode: boolean;
  voiceCoach: boolean;
  voiceEngine: VoiceEngine;
  musicEngine: MusicEngine;
  arenaTheme: ArenaTheme;
}

export type HitJudgment =
  | 'PERFECT'
  | 'GREAT'
  | 'GOOD'
  | 'WRONG_HAND'
  | 'BAD_ANGLE'
  | 'WEAK'
  | 'MISS';

/**
 * Horizontal lanes matching FitXR / Les Mills Bodycombat layout:
 *  0 = Outer Left  (-0.46m)
 *  1 = Inner Left  (-0.17m)
 *  2 = Inner Right (+0.17m)
 *  3 = Outer Right (+0.46m)
 */
export type LaneIndex = 0 | 1 | 2 | 3;

/**
 * Vertical target height relative to calibrated player head height:
 *  'head' = chin/jaw strike level (H - 0.17m)
 *  'body' = solar plexus / rib strike level (H - 0.44m)
 */
export type HeightTier = 'head' | 'body';

export interface TargetSpawnStep {
  kind: 'target';
  beat: number;
  hand: HandSide;
  punchType: PunchType;
  lane: LaneIndex;
  tier: HeightTier;
  power?: boolean;
  callout?: string;
}

export interface ObstacleSpawnStep {
  kind: 'obstacle';
  beat: number;
  obstacleType: ObstacleType;
  durationBeats: number;
  callout?: string;
}

export type RoutineStep = TargetSpawnStep | ObstacleSpawnStep;

export type WorkoutMode = 'runway' | 'mitt-drill' | 'rift-combat';

export type MittStyle = 'visual' | 'pro' | 'blind' | 'burnout';

export interface MittDrillConfig {
  style: MittStyle;
  reactionWindowSec: number;
  dodgeTelegraphSec: number;
  comboRestSec: number;
  blindCallout: boolean;
  enableCounterSwings: boolean;
  speedRamp: boolean;
}

export type RiftEncounterStyle = 'skirmish' | 'citadel' | 'boss' | 'endless';

export type RiftEnemyType = 'imp' | 'golem' | 'knight' | 'wyrm';

export interface RiftCombatConfig {
  style: RiftEncounterStyle;
  enemyPool: RiftEnemyType[];
  bossEveryWaves?: number;
  fixedBossEncounter?: boolean;
  attackCadenceSec: number;
  projectileSpeed: number;
  damageScale: number;
}

export interface WorkoutRoutine {
  id: string;
  name: string;
  subtitle: string;
  intensity: 'Warmup' | 'Moderate' | 'High HIIT' | 'Adaptive';
  bpm: number;
  approachSpeed: number; // m/s down runway
  durationSeconds: number; // 0 = endless
  estimatedKcalPerMin: number;
  steps: RoutineStep[];
  endless?: boolean;
  mode?: WorkoutMode;
  mittConfig?: MittDrillConfig;
  riftConfig?: RiftCombatConfig;
}

export interface GloveState {
  side: HandSide;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  velocity: THREE.Vector3;
  speed: number;
  connected: boolean;
}

export interface HeadPose {
  position: THREE.Vector3;
  calibratedHeight: number;
  calibratedCenterX: number;
  calibratedCenterZ: number;
  isDucking: boolean;
  slipState: 'center' | 'left' | 'right';
}

export interface PunchResult {
  judgment: HitJudgment;
  points: number;
  speed: number;
  powerPct: number;
  hand: HandSide;
  punchType: PunchType;
  powerTarget: boolean;
  worldPos: THREE.Vector3;
}

export interface SessionStats {
  score: number;
  combo: number;
  maxCombo: number;
  multiplier: number;
  targetsHit: number;
  targetsTotal: number;
  perfectHits: number;
  dodgesCleared: number;
  dodgesTotal: number;
  squatsCount: number;
  peakSpeedMps: number;
  speedSumMps: number;
  kcalBurned: number;
  elapsedSeconds: number;
  durationSeconds: number;
  currentCallout: string;
  lastJudgmentText: string;
  lastSpeedMps: number;
  lastPowerPct: number;
}
