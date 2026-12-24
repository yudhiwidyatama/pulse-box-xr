import * as THREE from 'three';
import type { BoxingCoachAvatar } from './coachAvatar';
import type { ObstacleOutcome } from './targets';
import type {
  GloveState,
  HandSide,
  HeadPose,
  HeightTier,
  HitJudgment,
  MittDrillConfig,
  MittStyle,
  ObstacleType,
  PunchResult,
  PunchType,
  WorkoutOptions,
} from './types';

export interface ActiveMittInfo {
  id: number;
  hand: HandSide;
  punchType: PunchType;
  tier: HeightTier;
  power: boolean;
  position: THREE.Vector3;
  remainingFrac: number;
  isCounterFinisher: boolean;
}

export interface MittComboHudState {
  visible: boolean;
  comboTitle: string;
  steps: Array<{
    label: string;
    status: 'done' | 'active' | 'pending';
    kind: 'punch' | 'dodge';
    hand?: HandSide;
    power?: boolean;
  }>;
  phaseText: string;
  reactionFrac: number;
}

type ComboTemplateStep =
  | {
      kind: 'punch';
      role: 'lead' | 'rear';
      punchType: PunchType;
      tier: HeightTier;
      power?: boolean;
    }
  | {
      kind: 'dodge';
      dodgeRole: 'duck' | 'slip-lead' | 'slip-rear';
    };

interface MittComboTemplate {
  id: string;
  name: string;
  tiers: MittStyle[];
  steps: ComboTemplateStep[];
}

interface ResolvedMittStep {
  id: number;
  kind: 'punch' | 'dodge';
  hand?: HandSide;
  punchType?: PunchType;
  tier?: HeightTier;
  power: boolean;
  isCounterFinisher: boolean;
  obstacleType?: ObstacleType;
  label: string;
  spokenToken: string;
  status: 'done' | 'active' | 'pending';
}

type MittSubState = 'announce' | 'mitt-transition' | 'mitt-active' | 'dodge-swing' | 'dodge-miss-hold';

const MITT_COMBOS: MittComboTemplate[] = [
  {
    id: 'one-two',
    name: '1-2',
    tiers: ['visual', 'pro', 'blind', 'burnout'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head', power: true },
    ],
  },
  {
    id: 'one-one-two',
    name: '1-1-2',
    tiers: ['visual', 'pro', 'blind', 'burnout'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head', power: true },
    ],
  },
  {
    id: 'one-two-three',
    name: '1-2-3',
    tiers: ['visual', 'pro', 'blind'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'lead', punchType: 'hook', tier: 'head', power: true },
    ],
  },
  {
    id: 'one-two-three-two',
    name: '1-2-3-2',
    tiers: ['pro', 'blind', 'burnout'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'lead', punchType: 'hook', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head', power: true },
    ],
  },
  {
    id: 'one-six-three',
    name: '1-6-3',
    tiers: ['pro', 'blind'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'uppercut', tier: 'body' },
      { kind: 'punch', role: 'lead', punchType: 'hook', tier: 'head', power: true },
    ],
  },
  {
    id: 'one-two-body-three',
    name: '1-2B-3',
    tiers: ['visual', 'pro', 'blind'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'body' },
      { kind: 'punch', role: 'lead', punchType: 'hook', tier: 'head', power: true },
    ],
  },
  {
    id: 'pocket-hooks-uppers',
    name: '3-4-5-6',
    tiers: ['pro', 'burnout'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'hook', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'hook', tier: 'head' },
      { kind: 'punch', role: 'lead', punchType: 'uppercut', tier: 'body' },
      { kind: 'punch', role: 'rear', punchType: 'uppercut', tier: 'body', power: true },
    ],
  },
  {
    id: 'one-two-duck-six',
    name: '1-2-DUCK-6',
    tiers: ['visual', 'pro', 'blind', 'burnout'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head' },
      { kind: 'dodge', dodgeRole: 'duck' },
      { kind: 'punch', role: 'rear', punchType: 'uppercut', tier: 'body', power: true },
    ],
  },
  {
    id: 'slip-lead-counter',
    name: 'SLIP-3-2',
    tiers: ['pro', 'blind'],
    steps: [
      { kind: 'dodge', dodgeRole: 'slip-lead' },
      { kind: 'punch', role: 'lead', punchType: 'hook', tier: 'head', power: true },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head' },
    ],
  },
  {
    id: 'slip-rear-counter',
    name: 'SLIP-4-5',
    tiers: ['pro', 'blind'],
    steps: [
      { kind: 'dodge', dodgeRole: 'slip-rear' },
      { kind: 'punch', role: 'rear', punchType: 'hook', tier: 'head', power: true },
      { kind: 'punch', role: 'lead', punchType: 'uppercut', tier: 'body' },
    ],
  },
  {
    id: 'double-weave-hooks',
    name: 'DUCK-3-DUCK-4',
    tiers: ['pro', 'burnout'],
    steps: [
      { kind: 'dodge', dodgeRole: 'duck' },
      { kind: 'punch', role: 'lead', punchType: 'hook', tier: 'head', power: true },
      { kind: 'dodge', dodgeRole: 'duck' },
      { kind: 'punch', role: 'rear', punchType: 'hook', tier: 'head', power: true },
    ],
  },
  {
    id: 'burnout-flurry',
    name: 'FLURRY-6',
    tiers: ['burnout'],
    steps: [
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'lead', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'straight', tier: 'head' },
      { kind: 'punch', role: 'lead', punchType: 'hook', tier: 'head' },
      { kind: 'punch', role: 'rear', punchType: 'uppercut', tier: 'body', power: true },
    ],
  },
];

function distSqPointToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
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

const MITT_HIT_RADIUS = 0.215;
const MITT_POWER_HIT_RADIUS = 0.235;
const WRONG_HAND_RADIUS_SCALE = 0.78;
const PASSIVE_CONTACT_MIN_SPEED = 0.85;
const MIN_ACTIVE_PUNCH_SPEED = 1.55;
const WRONG_HAND_MIN_SPEED = 2.0;
const MIN_CLOSING_SPEED = 0.65;
const WRONG_HAND_MIN_CLOSING_SPEED = 1.35;
const WRONG_HAND_GRACE_SEC = 0.16;

export class MittDrillManager {
  private readonly coachAvatar: BoxingCoachAvatar;

  private active = false;
  private config: MittDrillConfig | null = null;
  private options: WorkoutOptions | null = null;
  private southpaw = false;
  private comboCount = 0;
  private lastTemplateId = '';

  private comboTitle = '';
  private steps: ResolvedMittStep[] = [];
  private stepIndex = 0;
  private nextStepUid = 1;

  private subState: MittSubState = 'announce';
  private stateTimer = 0;
  private currentReactionWindowSec = 1.6;
  private currentDodgeDurSec = 1.0;
  private transitionDurationSec = 0.1;
  private dodgeElapsedSec = 0;
  private clearedDuringApex = false;
  private lastHand: HandSide | null = null;

  private readonly rearmLocked: Record<HandSide, boolean> = { left: false, right: false };
  private readonly rearmTimer: Record<HandSide, number> = { left: 0, right: 0 };
  private mittActiveElapsedSec = 0;
  private needsActivationCheck = false;

  private readonly _mittPos = new THREE.Vector3();
  private readonly _tmpPos = new THREE.Vector3();
  private readonly _relA = new THREE.Vector3();
  private readonly _relB = new THREE.Vector3();
  private readonly _toMitt = new THREE.Vector3();

  public onTargetHit?: (result: PunchResult) => void;
  public onTargetMiss?: (hand: HandSide, punchType: PunchType, pos: THREE.Vector3) => void;
  public onObstacleResolved?: (outcome: ObstacleOutcome) => void;
  public onCalloutChange?: (bannerText: string, spokenText: string | null, priority: boolean) => void;
  public onMittPop?: (power: boolean) => void;
  public onSwingWhoosh?: () => void;
  public onCounterReady?: (pos: THREE.Vector3) => void;

  constructor(coachAvatar: BoxingCoachAvatar) {
    this.coachAvatar = coachAvatar;
  }

  public start(config: MittDrillConfig, options: WorkoutOptions, isSouthpaw: boolean): void {
    this.active = true;
    this.config = config;
    this.options = options;
    this.southpaw = isSouthpaw;
    this.comboCount = 0;
    this.lastTemplateId = '';
    this.lastHand = null;
    this.rearmLocked.left = false;
    this.rearmLocked.right = false;
    this.rearmTimer.left = 0;
    this.rearmTimer.right = 0;
    this.mittActiveElapsedSec = 0;
    this.needsActivationCheck = false;
    this.coachAvatar.setMittHold(null);
    this.coachAvatar.clearCounterSwing();
    this.queueNextCombo(0);
  }

  public reset(): void {
    this.active = false;
    this.config = null;
    this.options = null;
    this.steps = [];
    this.stepIndex = 0;
    this.comboTitle = '';
    this.subState = 'announce';
    this.stateTimer = 0;
    this.lastHand = null;
    this.rearmLocked.left = false;
    this.rearmLocked.right = false;
    this.rearmTimer.left = 0;
    this.rearmTimer.right = 0;
    this.mittActiveElapsedSec = 0;
    this.needsActivationCheck = false;
    this.coachAvatar.setMittHold(null);
    this.coachAvatar.clearCounterSwing();
  }

  public setSouthpaw(isSouthpaw: boolean): void {
    this.southpaw = isSouthpaw;
  }

  public updateOptions(options: WorkoutOptions): void {
    this.options = options;
  }

  private queueNextCombo(comboStreak: number): void {
    if (!this.config || !this.options) return;

    const pool = MITT_COMBOS.filter((c) => c.tiers.includes(this.config!.style));
    const candidates = pool.length > 0 ? pool : MITT_COMBOS;

    // Gentle opener: start round with 1-2 or 1-2-3 before throwing counter-swings
    let chosen: MittComboTemplate;
    if (this.comboCount === 0) {
      chosen = candidates[0];
    } else {
      const nonRepeat = candidates.filter((c) => c.id !== this.lastTemplateId);
      const list = nonRepeat.length > 0 ? nonRepeat : candidates;
      chosen = list[Math.floor(Math.random() * list.length)];
    }

    this.comboCount += 1;
    this.lastTemplateId = chosen.id;

    const squatsAllowed = this.options.allowSquats && !this.options.sitFitMode;
    const slipsAllowed = this.options.allowSlips && !this.options.sitFitMode;
    const allowSwings = this.config.enableCounterSwings;

    const resolved: ResolvedMittStep[] = [];
    for (const step of chosen.steps) {
      if (step.kind === 'dodge') {
        if (!allowSwings) continue;
        if (step.dodgeRole === 'duck' && !squatsAllowed) continue;
        if ((step.dodgeRole === 'slip-lead' || step.dodgeRole === 'slip-rear') && !slipsAllowed) {
          continue;
        }
        const obstacleType: ObstacleType =
          step.dodgeRole === 'duck'
            ? 'duck'
            : step.dodgeRole === 'slip-lead'
              ? this.southpaw
                ? 'slip-right'
                : 'slip-left'
              : this.southpaw
                ? 'slip-left'
                : 'slip-right';
        const label =
          obstacleType === 'duck'
            ? 'DUCK'
            : obstacleType === 'slip-left'
              ? 'SLIP L'
              : 'SLIP R';
        const spokenToken =
          obstacleType === 'duck'
            ? 'duck'
            : obstacleType === 'slip-left'
              ? 'slip left'
              : 'slip right';
        resolved.push({
          id: this.nextStepUid++,
          kind: 'dodge',
          power: false,
          isCounterFinisher: false,
          obstacleType,
          label,
          spokenToken,
          status: 'pending',
        });
      } else {
        const hand: HandSide =
          step.role === 'lead'
            ? this.southpaw
              ? 'right'
              : 'left'
            : this.southpaw
              ? 'left'
              : 'right';
        const tier: HeightTier =
          !this.options.allowBodyShots && step.tier === 'body' ? 'head' : step.tier;

        const boxingNum =
          step.punchType === 'straight'
            ? step.role === 'lead'
              ? '1'
              : '2'
            : step.punchType === 'hook'
              ? step.role === 'lead'
                ? '3'
                : '4'
              : step.role === 'lead'
                ? '5'
                : '6';

        const shortMove =
          step.punchType === 'straight'
            ? step.role === 'lead'
              ? 'JAB'
              : 'CROSS'
            : step.punchType === 'hook'
              ? 'HOOK'
              : 'UPPER';

        const bodyTag = tier === 'body' && step.punchType === 'straight' ? 'B' : '';
        const label = this.config.blindCallout
          ? `${boxingNum}${bodyTag}`
          : `${boxingNum}${bodyTag} ${shortMove}`;

        const spokenToken = this.config.blindCallout
          ? tier === 'body' && step.punchType === 'straight'
            ? `${boxingNum} body`
            : boxingNum
          : boxingNum;

        resolved.push({
          id: this.nextStepUid++,
          kind: 'punch',
          hand,
          punchType: step.punchType,
          tier,
          power: Boolean(step.power),
          isCounterFinisher: false,
          label,
          spokenToken,
          status: 'pending',
        });
      }
    }

    // Fallback safety if filtering removed every step
    if (resolved.length === 0) {
      const lead: HandSide = this.southpaw ? 'right' : 'left';
      const rear: HandSide = this.southpaw ? 'left' : 'right';
      resolved.push(
        {
          id: this.nextStepUid++,
          kind: 'punch',
          hand: lead,
          punchType: 'straight',
          tier: 'head',
          power: false,
          isCounterFinisher: false,
          label: this.config.blindCallout ? '1' : '1 JAB',
          spokenToken: '1',
          status: 'pending',
        },
        {
          id: this.nextStepUid++,
          kind: 'punch',
          hand: rear,
          punchType: 'straight',
          tier: 'head',
          power: true,
          isCounterFinisher: false,
          label: this.config.blindCallout ? '2' : '2 CROSS',
          spokenToken: '2',
          status: 'pending',
        }
      );
    }

    this.steps = resolved;
    this.stepIndex = 0;
    this.comboTitle = this.config.blindCallout
      ? resolved.map((s) => s.label).join(' - ')
      : chosen.name;

    const restScale = this.config.speedRamp
      ? 1 - Math.min(0.24, Math.floor(comboStreak / 8) * 0.05)
      : 1;
    const minRest = this.config.blindCallout ? 0.85 : 0.35;
    this.subState = 'announce';
    this.stateTimer = Math.max(minRest, this.config.comboRestSec * restScale);
    this.coachAvatar.setMittHold(null);
    this.coachAvatar.clearCounterSwing();

    const bannerText = this.config.blindCallout
      ? `LISTEN: ${resolved.map((s) => s.label).join(' – ')}`
      : `COMBO: ${resolved.map((s) => s.label).join(' · ')}`;
    const spokenText = resolved.map((s) => s.spokenToken).join(', ');
    this.onCalloutChange?.(bannerText, spokenText, true);
  }

  private beginCurrentStep(comboStreak: number): void {
    if (!this.config) return;
    if (this.stepIndex >= this.steps.length) {
      this.queueNextCombo(comboStreak);
      return;
    }

    const step = this.steps[this.stepIndex];
    step.status = 'active';

    const rampMult = this.config.speedRamp
      ? 1 - Math.min(0.28, Math.floor(comboStreak / 6) * 0.05)
      : 1;
    this.currentReactionWindowSec = Math.max(0.85, this.config.reactionWindowSec * rampMult);

    if (step.kind === 'dodge' && step.obstacleType) {
      const dodgeRamp = this.config.speedRamp
        ? 1 - Math.min(0.22, Math.floor(comboStreak / 8) * 0.04)
        : 1;
      this.currentDodgeDurSec = Math.max(0.68, this.config.dodgeTelegraphSec * dodgeRamp);
      this.subState = 'dodge-swing';
      this.dodgeElapsedSec = 0;
      this.clearedDuringApex = false;
      this.coachAvatar.setMittHold(null);
      this.onSwingWhoosh?.();
      const cue =
        step.obstacleType === 'duck'
          ? 'Duck!'
          : step.obstacleType === 'slip-left'
            ? 'Slip left!'
            : 'Slip right!';
      this.onCalloutChange?.(
        step.obstacleType === 'duck'
          ? 'DUCK THE SWING ↓'
          : step.obstacleType === 'slip-left'
            ? '← SLIP LEFT'
            : 'SLIP RIGHT →',
        cue,
        true
      );
      return;
    }

    const sameHand = this.lastHand !== null && step.hand === this.lastHand;
    this.transitionDurationSec = sameHand ? 0.15 : 0.09;
    this.subState = 'mitt-transition';
    this.stateTimer = this.transitionDurationSec;
    this.coachAvatar.clearCounterSwing();
  }

  /**
   * Phase 1 of frame update: run BEFORE coachAvatar.update() so the avatar animates
   * the current mitt hold or counter-swing with zero frame lag.
   */
  public advancePose(dt: number, comboStreak: number, head: HeadPose): void {
    if (!this.active || !this.config) return;

    if (this.subState === 'announce') {
      this.stateTimer -= dt;
      this.coachAvatar.setMittHold(null);
      if (this.stateTimer <= 0) {
        this.beginCurrentStep(comboStreak);
      }
      return;
    }

    const step = this.steps[this.stepIndex];
    if (!step) {
      this.queueNextCombo(comboStreak);
      return;
    }

    if (this.subState === 'mitt-transition' && step.kind === 'punch' && step.hand && step.punchType && step.tier) {
      this.stateTimer -= dt;
      const frac = 1 - Math.max(0, this.stateTimer) / Math.max(0.01, this.transitionDurationSec);
      this.coachAvatar.setMittHold({
        hand: step.hand,
        punchType: step.punchType,
        tier: step.tier,
        power: step.power,
        blindNeutral: this.config.blindCallout,
        timerFrac: 1,
        transitionFrac: frac,
      });

      if (this.stateTimer <= 0) {
        this.subState = 'mitt-active';
        this.stateTimer = this.currentReactionWindowSec;
        this.mittActiveElapsedSec = 0;
        this.needsActivationCheck = true;
        this.lastHand = step.hand;
        this.onMittPop?.(step.power);
        if (step.isCounterFinisher) {
          this.onCalloutChange?.(`COUNTER! ${step.label}`, null, false);
        }
      }
      return;
    }

    if (this.subState === 'mitt-active' && step.kind === 'punch' && step.hand && step.punchType && step.tier) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        // Missed reaction window
        step.status = 'done';
        this.coachAvatar.getMittWorldPosition(step.hand, this._tmpPos);
        this.onTargetMiss?.(step.hand, step.punchType, this._tmpPos.clone());
        this.coachAvatar.setMittHold(null);
        this.stepIndex += 1;
        this.beginCurrentStep(comboStreak);
        return;
      }

      this.coachAvatar.setMittHold({
        hand: step.hand,
        punchType: step.punchType,
        tier: step.tier,
        power: step.power,
        blindNeutral: this.config.blindCallout,
        timerFrac: Math.max(0, this.stateTimer / Math.max(0.1, this.currentReactionWindowSec)),
        transitionFrac: 1,
      });
      return;
    }

    if (this.subState === 'dodge-swing' && step.kind === 'dodge' && step.obstacleType) {
      const swingDur = this.currentDodgeDurSec;
      this.dodgeElapsedSec += dt;
      const progress = THREE.MathUtils.clamp(this.dodgeElapsedSec / swingDur, 0, 1);

      const playerCleared =
        (step.obstacleType === 'duck' && head.isDucking) ||
        (step.obstacleType === 'slip-left' && head.slipState === 'left') ||
        (step.obstacleType === 'slip-right' && head.slipState === 'right');

      if (playerCleared && progress >= 0.58 && progress <= 0.82) {
        this.clearedDuringApex = true;
      }

      if (progress >= 0.8) {
        const cleared = this.clearedDuringApex || playerCleared;
        const popupPos = new THREE.Vector3(
          head.calibratedCenterX,
          head.calibratedHeight - 0.14,
          -0.62
        );
        this.onObstacleResolved?.({
          cleared,
          obstacleType: step.obstacleType,
          worldPos: popupPos.clone(),
        });

        step.status = 'done';
        if (cleared) {
          // Upgrade next punch in this combo to a Gold Counter Finisher!
          for (let i = this.stepIndex + 1; i < this.steps.length; i++) {
            if (this.steps[i].kind === 'punch') {
              this.steps[i].power = true;
              this.steps[i].isCounterFinisher = true;
              break;
            }
          }
          this.onCounterReady?.(popupPos);
          this.coachAvatar.clearCounterSwing();
          this.stepIndex += 1;
          this.beginCurrentStep(comboStreak);
        } else {
          this.subState = 'dodge-miss-hold';
          this.stateTimer = 0.18;
          this.coachAvatar.setCounterSwing({
            obstacleType: step.obstacleType,
            progress: 0.85,
            playerCleared: false,
            clipped: true,
          });
        }
        return;
      }

      this.coachAvatar.setCounterSwing({
        obstacleType: step.obstacleType,
        progress,
        playerCleared,
        clipped: false,
      });
      return;
    }

    if (this.subState === 'dodge-miss-hold') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.coachAvatar.clearCounterSwing();
        this.stepIndex += 1;
        this.beginCurrentStep(comboStreak);
      }
    }
  }

  /**
   * Phase 2 of frame update: run AFTER coachAvatar.update() so collision spheres
   * match the freshly computed world position of the 3D focus mitt.
   */
  public evaluateInteractions(
    dt: number,
    gloves: Record<HandSide, GloveState>,
    comboStreak: number
  ): void {
    if (!this.active) return;

    const step = this.steps[this.stepIndex];
    const hasActivePunchMitt =
      this.subState === 'mitt-active' &&
      step &&
      step.kind === 'punch' &&
      step.hand &&
      step.punchType;

    const hitRadius = step && step.power ? MITT_POWER_HIT_RADIUS : MITT_HIT_RADIUS;
    if (hasActivePunchMitt && step.hand) {
      this.coachAvatar.getMittWorldPosition(step.hand, this._mittPos);
      this.mittActiveElapsedSec += dt;

      // Prevent a hand already overlapping a newly popped mitt from firing accidental contact
      if (this.needsActivationCheck) {
        this.needsActivationCheck = false;
        for (const side of ['left', 'right'] as const) {
          const g = gloves[side];
          if (!g.connected) continue;
          if (g.position.distanceTo(this._mittPos) <= hitRadius + 0.05) {
            if (side !== step.hand) {
              this.rearmLocked[side] = true;
              this.rearmTimer[side] = Math.max(this.rearmTimer[side], 0.22);
            } else if (g.speed < MIN_ACTIVE_PUNCH_SPEED) {
              this.rearmLocked[side] = true;
              this.rearmTimer[side] = Math.max(this.rearmTimer[side], 0.12);
            }
          }
        }
      }
    }

    // Update anti-double-hit rearm locks
    for (const side of ['left', 'right'] as const) {
      if (!this.rearmLocked[side]) continue;
      this.rearmTimer[side] -= dt;
      const g = gloves[side];
      const farFromMitt =
        !hasActivePunchMitt || g.position.distanceTo(this._mittPos) > hitRadius + 0.12;
      if (this.rearmTimer[side] <= 0 && (g.speed < 1.1 || g.velocity.z > 0.35 || farFromMitt)) {
        this.rearmLocked[side] = false;
      }
    }

    if (!hasActivePunchMitt || !step.hand || !step.punchType) return;

    const origin = this._tmpPos.set(0, 0, 0);
    const radiusSq = hitRadius * hitRadius;
    const wrongRadiusSq = (hitRadius * WRONG_HAND_RADIUS_SCALE) ** 2;

    // Test matching hand first so simultaneous guard proximity always favors the correct hand
    const order: HandSide[] = step.hand === 'left' ? ['left', 'right'] : ['right', 'left'];

    for (const side of order) {
      const glove = gloves[side];
      if (!glove.connected || this.rearmLocked[side]) continue;

      this._relA.subVectors(glove.prevPosition, this._mittPos);
      this._relB.subVectors(glove.position, this._mittPos);
      const dSq = distSqPointToSegment(origin, this._relA, this._relB);
      if (dSq > radiusSq) continue;

      const speed = glove.speed;
      const vel = glove.velocity;

      // Ignore passive resting or drifting guard hands completely
      if (speed < PASSIVE_CONTACT_MIN_SPEED) continue;

      // Require forward / approaching motion toward the mitt (ignore retracting or lateral drift)
      this._toMitt.subVectors(this._mittPos, glove.prevPosition);
      if (this._toMitt.lengthSq() >= 0.0016) {
        this._toMitt.normalize();
      } else {
        this._toMitt.set(0, 0, -1);
      }
      const closingSpeed = vel.dot(this._toMitt);
      if (vel.z > 0.35 || closingSpeed < MIN_CLOSING_SPEED) continue;

      // Check wrong hand before WEAK so slow wrong-hand grazing never pops the mitt
      if (side !== step.hand) {
        const intentionalWrongPunch =
          this.mittActiveElapsedSec >= WRONG_HAND_GRACE_SEC &&
          dSq <= wrongRadiusSq &&
          speed >= WRONG_HAND_MIN_SPEED &&
          closingSpeed >= WRONG_HAND_MIN_CLOSING_SPEED &&
          vel.z < 0.15;
        if (!intentionalWrongPunch) continue;

        const res: PunchResult = {
          judgment: 'WRONG_HAND',
          points: 0,
          speed,
          powerPct: Math.round(THREE.MathUtils.clamp((speed / 6.0) * 100, 10, 100)),
          hand: side,
          punchType: step.punchType,
          powerTarget: step.power,
          worldPos: this._mittPos.clone(),
        };
        this.rearmLocked[side] = true;
        this.rearmTimer[side] = 0.28;
        this.onTargetHit?.(res);
        return;
      }

      if (speed < MIN_ACTIVE_PUNCH_SPEED) {
        const res: PunchResult = {
          judgment: 'WEAK',
          points: 25,
          speed,
          powerPct: Math.round(THREE.MathUtils.clamp((speed / 6.0) * 100, 5, 25)),
          hand: side,
          punchType: step.punchType,
          powerTarget: step.power,
          worldPos: this._mittPos.clone(),
        };
        this.rearmLocked[side] = true;
        this.rearmTimer[side] = 0.14;
        this.coachAvatar.triggerMittImpact(side, speed, step.punchType);
        step.status = 'done';
        this.onTargetHit?.(res);
        this.stepIndex += 1;
        this.beginCurrentStep(comboStreak);
        return;
      }

      let validDirection = false;
      if (step.punchType === 'straight') {
        validDirection = vel.z < -0.9 || -vel.z / Math.max(0.01, speed) > 0.38;
      } else if (step.punchType === 'hook') {
        const inwardVel = side === 'left' ? vel.x : -vel.x;
        validDirection = inwardVel > 0.72 || inwardVel - vel.z * 0.32 > 0.95;
      } else {
        validDirection = vel.y > 0.72 || vel.y - vel.z * 0.28 > 0.95;
      }

      const powerPct = Math.round(THREE.MathUtils.clamp(((speed - 1.0) / 5.2) * 100, 18, 100));
      const remainingFrac = Math.max(
        0,
        this.stateTimer / Math.max(0.1, this.currentReactionWindowSec)
      );

      let result: PunchResult;
      if (!validDirection) {
        result = {
          judgment: 'BAD_ANGLE',
          points: 60,
          speed,
          powerPct,
          hand: side,
          punchType: step.punchType,
          powerTarget: step.power,
          worldPos: this._mittPos.clone(),
        };
      } else {
        let judgment: HitJudgment = 'GOOD';
        let basePoints = 110;
        if (remainingFrac >= 0.55 && speed >= 2.7) {
          judgment = 'PERFECT';
          basePoints = 200;
        } else if (remainingFrac >= 0.22 && speed >= 1.8) {
          judgment = 'GREAT';
          basePoints = 150;
        }
        const powerBonus = Math.round((powerPct / 100) * 80);
        const powerMult = step.power ? 2 : 1;
        result = {
          judgment,
          points: (basePoints + powerBonus) * powerMult,
          speed,
          powerPct,
          hand: side,
          punchType: step.punchType,
          powerTarget: step.power,
          worldPos: this._mittPos.clone(),
        };
      }

      this.rearmLocked[side] = true;
      this.rearmTimer[side] = 0.14;
      this.coachAvatar.triggerMittImpact(side, speed, step.punchType);
      step.status = 'done';
      this.onTargetHit?.(result);
      this.stepIndex += 1;
      this.beginCurrentStep(comboStreak);
      return;
    }
  }

  public getActiveMittTarget(): ActiveMittInfo | null {
    if (!this.active || this.subState !== 'mitt-active') return null;
    const step = this.steps[this.stepIndex];
    if (!step || step.kind !== 'punch' || !step.hand || !step.punchType || !step.tier) return null;
    this.coachAvatar.getMittWorldPosition(step.hand, this._mittPos);
    return {
      id: step.id,
      hand: step.hand,
      punchType: step.punchType,
      tier: step.tier,
      power: step.power,
      position: this._mittPos.clone(),
      remainingFrac: Math.max(0, this.stateTimer / Math.max(0.1, this.currentReactionWindowSec)),
      isCounterFinisher: step.isCounterFinisher,
    };
  }

  public getActiveDodgeType(): ObstacleType | null {
    if (!this.active || this.subState !== 'dodge-swing') return null;
    const step = this.steps[this.stepIndex];
    if (!step || step.kind !== 'dodge' || !step.obstacleType) return null;
    return step.obstacleType;
  }

  public getComboHudState(): MittComboHudState {
    if (!this.active) {
      return {
        visible: false,
        comboTitle: '',
        steps: [],
        phaseText: '',
        reactionFrac: 0,
      };
    }

    const step = this.steps[this.stepIndex];
    let phaseText = 'LISTEN';
    let reactionFrac = 0;

    if (this.subState === 'announce') {
      phaseText = 'LISTEN';
      reactionFrac = 1;
    } else if (this.subState === 'mitt-transition' || this.subState === 'mitt-active') {
      phaseText = step?.isCounterFinisher ? 'COUNTER!' : 'STRIKE!';
      reactionFrac =
        this.subState === 'mitt-active'
          ? Math.max(0, this.stateTimer / Math.max(0.1, this.currentReactionWindowSec))
          : 1;
    } else if (this.subState === 'dodge-swing') {
      phaseText = 'DODGE!';
      reactionFrac = Math.max(0, 1 - this.dodgeElapsedSec / Math.max(0.1, this.currentDodgeDurSec));
    } else if (this.subState === 'dodge-miss-hold') {
      phaseText = 'CLIPPED';
      reactionFrac = 0;
    }

    return {
      visible: true,
      comboTitle: this.comboTitle,
      steps: this.steps.map((s) => ({
        label: s.label,
        status: s.status,
        kind: s.kind,
        hand: s.hand,
        power: s.power,
      })),
      phaseText,
      reactionFrac,
    };
  }
}
