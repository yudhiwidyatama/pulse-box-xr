import * as THREE from 'three';
import { LANE_X, LEFT_COLOR, POWER_COLOR, RIGHT_COLOR, SPAWN_Z, STRIKE_ZONE_Z } from './arena';
import {
  configureWeakPointVisual,
  createEnemyTelegraphVisual,
  createProjectileVisual,
  createRiftEnemyVisual,
  createWeakPointVisual,
  disposeObject3D,
  updateEnemyTelegraphVisual,
} from './riftEntities';
import type {
  EnemyAttackTelegraphVisual,
  RiftEnemyVisual,
  RiftProjectileVisual,
  WeakPointVisual,
} from './riftEntities';
import type { ObstacleOutcome } from './targets';
import type {
  GloveState,
  HandSide,
  HeadPose,
  HeightTier,
  HitJudgment,
  ObstacleType,
  PunchResult,
  PunchType,
  RiftCombatConfig,
  RiftEnemyType,
  WorkoutOptions,
} from './types';

export interface ActiveRiftTarget {
  id: number;
  kind: 'weakpoint' | 'projectile' | 'stagger-core';
  hand: HandSide | 'either';
  punchType: PunchType | 'any';
  power: boolean;
  position: THREE.Vector3;
}

export interface RiftHudState {
  visible: boolean;
  waveNumber: number;
  enemyName: string;
  enemyBadge: string;
  hp: number;
  maxHp: number;
  armorPips: number;
  maxArmorPips: number;
  staggerFrac: number;
  shieldPct: number;
  secondWindActive: boolean;
  kos: number;
  actionHint: string;
}

type EnemySubState =
  | 'enter'
  | 'weakpoint'
  | 'stagger'
  | 'attack-telegraph'
  | 'attack-miss-hold'
  | 'volley'
  | 'idle-gap'
  | 'dying';

interface ActiveProjectile {
  id: number;
  vis: RiftProjectileVisual;
  hand: HandSide | 'either';
  power: boolean;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  speed: number;
  parried: boolean;
  pendingDamage: number;
  pendingPos: THREE.Vector3;
}

function distSqPointToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abX = b.x - a.x;
  const abY = b.y - a.y;
  const abZ = b.z - a.z;
  const apX = p.x - a.x;
  const apY = p.y - a.y;
  const apZ = p.z - a.z;
  const abLenSq = abX * abX + abY * abY + abZ * abZ;
  if (abLenSq < 1e-7) return apX * apX + apY * apY + apZ * apZ;
  const t = THREE.MathUtils.clamp((apX * abX + apY * abY + apZ * abZ) / abLenSq, 0, 1);
  const dx = p.x - (a.x + abX * t);
  const dy = p.y - (a.y + abY * t);
  const dz = p.z - (a.z + abZ * t);
  return dx * dx + dy * dy + dz * dz;
}

const ENEMY_NAMES: Record<RiftEnemyType, string> = {
  imp: 'Shadow Imp',
  golem: 'Obsidian Golem',
  knight: 'Runic Shield Knight',
  wyrm: 'Arcane Wyrm',
};

export class RiftCombatManager {
  public readonly root = new THREE.Group();

  private active = false;
  private config: RiftCombatConfig | null = null;
  private options: WorkoutOptions | null = null;
  private southpaw = false;

  private waveNumber = 0;
  private kos = 0;
  private shieldPct = 100;
  private secondWindActive = false;
  private secondWindHitsRemaining = 0;
  private bossVictoryPending = false;
  private bossDefeatedDone = false;

  private enemyType: RiftEnemyType = 'imp';
  private enemyVis: RiftEnemyVisual | null = null;
  private enemyHp = 0;
  private enemyMaxHp = 100;
  private armorPips = 0;
  private maxArmorPips = 0;
  private leftPlateIntact = false;
  private rightPlateIntact = false;
  private shieldSide: HandSide = 'left';
  private shieldBroken = false;
  private hitsSinceAttack = 0;
  private nextAttackIsCounter = false;

  private wyrmPhase: 1 | 2 | 3 = 1;
  private wyrmVolleyRemaining = 0;
  private wyrmVolleyTimer = 0;
  private wyrmPhase3DidVolley = false;

  private subState: EnemySubState = 'enter';
  private stateTimer = 0;
  private stateDuration = 1.0;
  private enterStartZ = SPAWN_Z;
  private targetZ = -1.28;
  private currentEnemyZ = SPAWN_Z;
  private laneX = 0;
  private targetLaneX = 0;
  private laneSwapTimer = 0;
  private animTime = 0;
  private hitFlashTimer = 0;
  private recoilZ = 0;
  private recoilX = 0;

  private staggerTimer = 0;
  private staggerMaxSec = 3.6;

  private clearedDuringApex = false;
  private actionHint = 'PREPARE TO FIGHT!';
  private nextId = 1;

  // Active weak-point / stagger core
  private readonly weakPointVis: WeakPointVisual;
  private wpActive = false;
  private wpId = 0;
  private wpHand: HandSide | 'either' = 'left';
  private wpPunchType: PunchType | 'any' = 'straight';
  private wpTier: HeightTier = 'head';
  private wpPower = false;
  private wpIsPlate = false;
  private wpIsCounter = false;
  private readonly wpPos = new THREE.Vector3();

  // Active attack telegraph visual
  private readonly telegraphVis: EnemyAttackTelegraphVisual;
  private activeAttackType: ObstacleType | null = null;

  // Active arcane projectiles
  private projectiles: ActiveProjectile[] = [];

  // Per-hand anti-double-hit rearm locks
  private readonly rearmLocked: Record<HandSide, boolean> = { left: false, right: false };
  private readonly rearmTimer: Record<HandSide, number> = { left: 0, right: 0 };

  public onTargetHit?: (result: PunchResult) => void;
  public onTargetMiss?: (hand: HandSide, punchType: PunchType, pos: THREE.Vector3) => void;
  public onObstacleResolved?: (outcome: ObstacleOutcome) => void;
  public onArmorBreak?: (pos: THREE.Vector3, label: string) => void;
  public onShieldClang?: (pos: THREE.Vector3) => void;
  public onFireballParry?: (pos: THREE.Vector3) => void;
  public onEnemyKo?: (enemyName: string, pos: THREE.Vector3, isBoss: boolean) => void;
  public onFloatingText?: (text: string, pos: THREE.Vector3, hexColor: string) => void;
  public onCalloutChange?: (bannerText: string, spokenText: string | null, priority: boolean) => void;
  public onPlayerDamaged?: (newShieldPct: number, secondWindTriggered: boolean) => void;

  constructor(scene: THREE.Scene) {
    this.weakPointVis = createWeakPointVisual();
    this.telegraphVis = createEnemyTelegraphVisual();
    this.root.add(this.weakPointVis.group, this.telegraphVis.group);
    scene.add(this.root);
  }

  public start(
    config: RiftCombatConfig,
    options: WorkoutOptions,
    isSouthpaw: boolean,
    head: HeadPose
  ): void {
    this.reset();
    this.active = true;
    this.config = config;
    this.options = options;
    this.southpaw = isSouthpaw;
    this.shieldPct = 100;
    this.secondWindActive = false;
    this.secondWindHitsRemaining = 0;
    this.waveNumber = 0;
    this.kos = 0;
    this.bossVictoryPending = false;
    this.bossDefeatedDone = false;
    this.spawnNextWave(head);
  }

  public reset(): void {
    this.active = false;
    this.config = null;
    this.options = null;
    this.wpActive = false;
    this.weakPointVis.group.visible = false;
    this.telegraphVis.group.visible = false;
    this.activeAttackType = null;
    this.bossVictoryPending = false;
    this.bossDefeatedDone = false;
    this.rearmLocked.left = false;
    this.rearmLocked.right = false;
    this.rearmTimer.left = 0;
    this.rearmTimer.right = 0;

    if (this.enemyVis) {
      this.root.remove(this.enemyVis.root);
      disposeObject3D(this.enemyVis.root);
      this.enemyVis = null;
    }

    for (const p of this.projectiles) {
      this.root.remove(p.vis.group);
      disposeObject3D(p.vis.group);
    }
    this.projectiles = [];
  }

  public setSouthpaw(isSouthpaw: boolean): void {
    this.southpaw = isSouthpaw;
  }

  public updateOptions(options: WorkoutOptions): void {
    this.options = options;
  }

  public isBossDefeatedVictory(): boolean {
    return this.bossDefeatedDone;
  }

  public getKos(): number {
    return this.kos;
  }

  private clearProjectiles(): void {
    for (const p of this.projectiles) {
      this.root.remove(p.vis.group);
      disposeObject3D(p.vis.group);
    }
    this.projectiles = [];
  }

  private pickEnemyForWave(): RiftEnemyType {
    if (!this.config) return 'imp';
    if (this.config.fixedBossEncounter) return 'wyrm';
    if (
      this.config.bossEveryWaves &&
      this.waveNumber > 0 &&
      this.waveNumber % this.config.bossEveryWaves === 0
    ) {
      return 'wyrm';
    }
    const pool = this.config.enemyPool;
    if (this.waveNumber === 1) {
      return pool[0] ?? 'imp';
    }
    return pool[(this.waveNumber - 1) % pool.length] ?? 'imp';
  }

  private spawnNextWave(head: HeadPose): void {
    if (!this.config) return;
    if (this.enemyVis) {
      this.root.remove(this.enemyVis.root);
      disposeObject3D(this.enemyVis.root);
      this.enemyVis = null;
    }
    this.clearProjectiles();
    this.wpActive = false;
    this.weakPointVis.group.visible = false;
    this.telegraphVis.group.visible = false;
    this.activeAttackType = null;

    this.waveNumber += 1;
    this.enemyType = this.pickEnemyForWave();
    this.enemyVis = createRiftEnemyVisual(this.enemyType);

    const waveScale = this.config.damageScale * (1 + Math.min(0.8, (this.waveNumber - 1) * 0.08));
    if (this.enemyType === 'imp') {
      this.enemyMaxHp = Math.round(360 * waveScale);
      this.armorPips = 0;
      this.maxArmorPips = 0;
      this.targetZ = head.calibratedCenterZ - 1.28;
    } else if (this.enemyType === 'golem') {
      this.enemyMaxHp = Math.round(620 * waveScale);
      this.armorPips = 2;
      this.maxArmorPips = 2;
      this.leftPlateIntact = true;
      this.rightPlateIntact = true;
      this.targetZ = head.calibratedCenterZ - 1.3;
    } else if (this.enemyType === 'knight') {
      this.enemyMaxHp = Math.round(540 * waveScale);
      this.armorPips = 1;
      this.maxArmorPips = 1;
      this.shieldSide = this.southpaw ? 'right' : 'left';
      this.shieldBroken = false;
      this.targetZ = head.calibratedCenterZ - 1.28;
    } else {
      const baseWyrmHp = this.config.fixedBossEncounter ? 1150 : 860;
      this.enemyMaxHp = Math.round(baseWyrmHp * this.config.damageScale);
      this.armorPips = 0;
      this.maxArmorPips = 0;
      this.wyrmPhase = 1;
      this.wyrmPhase3DidVolley = false;
      this.targetZ = head.calibratedCenterZ - 2.35;
    }

    this.enemyHp = this.enemyMaxHp;
    this.hitsSinceAttack = 0;
    this.nextAttackIsCounter = false;
    this.enterStartZ = SPAWN_Z;
    this.currentEnemyZ = SPAWN_Z;
    this.laneX = 0;
    this.targetLaneX = 0;
    this.laneSwapTimer = 1.6;
    this.hitFlashTimer = 0;
    this.recoilZ = 0;
    this.recoilX = 0;

    this.enemyVis.root.position.set(head.calibratedCenterX, 0, this.currentEnemyZ);
    this.enemyVis.root.scale.setScalar(0.35);
    this.root.add(this.enemyVis.root);

    this.subState = 'enter';
    this.stateDuration = 0.95;
    this.stateTimer = 0.95;

    const label = ENEMY_NAMES[this.enemyType];
    this.actionHint =
      this.enemyType === 'wyrm'
        ? 'ARCANE WYRM INCOMING · PARRY FIREBALLS!'
        : this.enemyType === 'golem'
          ? 'HOOK FLANK ARMOR PLATES!'
          : this.enemyType === 'knight'
            ? 'ATTACK OPEN FLANK · DODGE TO BREAK GUARD!'
            : 'STRIKE WEAK-POINTS & DODGE SLASHES!';
    this.onCalloutChange?.(
      `WAVE ${this.waveNumber} · ${label.toUpperCase()}`,
      this.enemyType === 'wyrm' ? 'Boss incoming! Parry fireballs!' : null,
      this.enemyType === 'wyrm'
    );
  }

  private getAllowedDodgeType(preferred: ObstacleType): ObstacleType | null {
    if (!this.options) return preferred;
    const squats = this.options.allowSquats && !this.options.sitFitMode;
    const slips = this.options.allowSlips && !this.options.sitFitMode;
    if (preferred === 'duck') {
      if (squats) return 'duck';
      if (slips) return this.southpaw ? 'slip-right' : 'slip-left';
      return null;
    }
    if (slips) return preferred;
    if (squats) return 'duck';
    return null;
  }

  private pickNextEnemyAction(head: HeadPose): void {
    if (!this.config) return;
    this.telegraphVis.group.visible = false;
    this.activeAttackType = null;
    this.wpActive = false;
    this.weakPointVis.group.visible = false;

    const allowBody = this.options?.allowBodyShots ?? true;

    if (this.enemyType === 'wyrm') {
      if (this.wyrmPhase === 1) {
        this.targetZ = head.calibratedCenterZ - 2.35;
        if (this.hitsSinceAttack >= 3) {
          this.hitsSinceAttack = 0;
          const dodge = this.getAllowedDodgeType('duck');
          if (dodge) {
            this.enterAttackTelegraph(dodge, head);
            return;
          }
          // Sit Fit fallback: launch a gold power parry fireball
          this.spawnProjectile(head, 'either', true);
          this.subState = 'volley';
          this.stateTimer = 1.6;
          this.actionHint = 'PUNCH GOLD FIREBALL TO PARRY!';
          return;
        }
        this.enterWyrmVolley(1, head);
        return;
      }

      if (this.wyrmPhase === 2) {
        this.targetZ = head.calibratedCenterZ - 1.28;
        if (this.hitsSinceAttack >= 3) {
          this.hitsSinceAttack = 0;
          const pref: ObstacleType = Math.random() < 0.5 ? 'duck' : this.southpaw ? 'slip-right' : 'slip-left';
          const dodge = this.getAllowedDodgeType(pref);
          if (dodge) {
            this.enterAttackTelegraph(dodge, head);
            return;
          }
        }
        const hand: HandSide = Math.random() < 0.5 ? 'left' : 'right';
        const punchType: PunchType =
          Math.random() < 0.55 ? 'hook' : 'uppercut';
        const tier: HeightTier = punchType === 'uppercut' && allowBody ? 'body' : 'head';
        this.enterWeakPoint(hand, punchType, tier, this.nextAttackIsCounter, false, this.nextAttackIsCounter, head);
        this.nextAttackIsCounter = false;
        this.actionHint =
          punchType === 'hook' ? 'HOOK THE WYRM WING!' : 'UPPERCUT THE WYRM JAW!';
        return;
      }

      // Phase 3: brief 3-fireball volley, then drop stunned for Gold Heart Core Stagger Frenzy
      if (!this.wyrmPhase3DidVolley) {
        this.wyrmPhase3DidVolley = true;
        this.targetZ = head.calibratedCenterZ - 2.35;
        this.enterWyrmVolley(3, head);
        this.onCalloutChange?.('PHASE 3 · ENRAGED VOLLEY!', 'Fireball volley!', true);
        return;
      }
      this.wyrmPhase3DidVolley = false;
      this.targetZ = head.calibratedCenterZ - 1.28;
      this.enterStagger(4.0, head);
      return;
    }

    if (this.enemyType === 'golem') {
      if (this.leftPlateIntact || this.rightPlateIntact) {
        if (this.hitsSinceAttack >= 2) {
          this.hitsSinceAttack = 0;
          const dodge = this.getAllowedDodgeType('duck');
          if (dodge) {
            this.enterAttackTelegraph(dodge, head);
            return;
          }
          this.spawnProjectile(head, 'either', true);
          this.subState = 'volley';
          this.stateTimer = 1.65;
          this.actionHint = 'PARRY BOULDER BOLT!';
          return;
        }
        const hand: HandSide = this.leftPlateIntact
          ? this.rightPlateIntact
            ? Math.random() < 0.5
              ? 'left'
              : 'right'
            : 'left'
          : 'right';
        this.enterWeakPoint(hand, 'hook', 'head', false, true, false, head);
        this.actionHint = `HOOK ${hand === 'left' ? 'LEFT' : 'RIGHT'} ARMOR PLATE!`;
        return;
      }

      // Both plates shattered: attack then regenerate 1 plate on next cycle
      if (this.hitsSinceAttack >= 1) {
        this.hitsSinceAttack = 0;
        const dodge = this.getAllowedDodgeType('duck');
        if (dodge) {
          this.enterAttackTelegraph(dodge, head);
          return;
        }
      }
      this.leftPlateIntact = true;
      this.armorPips = 1;
      if (this.enemyVis?.leftPlate) this.enemyVis.leftPlate.visible = true;
      this.enterWeakPoint('left', 'hook', 'head', false, true, false, head);
      this.actionHint = 'HOOK REGENERATED ARMOR PLATE!';
      return;
    }

    if (this.enemyType === 'knight') {
      if (this.hitsSinceAttack >= 2 && !this.shieldBroken) {
        this.hitsSinceAttack = 0;
        const pref: ObstacleType =
          Math.random() < 0.5 ? 'duck' : this.shieldSide === 'left' ? 'slip-right' : 'slip-left';
        const dodge = this.getAllowedDodgeType(pref);
        if (dodge) {
          this.enterAttackTelegraph(dodge, head);
          return;
        }
        this.spawnProjectile(head, this.shieldSide === 'left' ? 'right' : 'left', false);
        this.subState = 'volley';
        this.stateTimer = 1.5;
        this.actionHint = 'PARRY RUNIC BOLT!';
        return;
      }

      if (this.shieldBroken) {
        const hand: HandSide = Math.random() < 0.5 ? 'left' : 'right';
        const punchType: PunchType = Math.random() < 0.5 ? 'uppercut' : 'straight';
        this.enterWeakPoint(hand, punchType, 'head', true, false, true, head);
        this.shieldBroken = false;
        this.armorPips = 1;
        this.actionHint = 'GUARD BROKEN · COUNTER STRIKE!';
        return;
      }

      const openHand: HandSide = this.shieldSide === 'left' ? 'right' : 'left';
      const punchType: PunchType =
        Math.random() < 0.5 ? 'straight' : Math.random() < 0.65 ? 'hook' : 'uppercut';
      const tier: HeightTier = punchType === 'uppercut' && allowBody ? 'body' : 'head';
      this.enterWeakPoint(openHand, punchType, tier, false, false, false, head);
      this.actionHint = `HIT OPEN ${openHand === 'left' ? 'LEFT' : 'RIGHT'} FLANK!`;
      return;
    }

    // Shadow Imp
    if (this.hitsSinceAttack >= 3) {
      this.hitsSinceAttack = 0;
      const roll = Math.random();
      const pref: ObstacleType = roll < 0.4 ? 'duck' : roll < 0.7 ? 'slip-left' : 'slip-right';
      const dodge = this.getAllowedDodgeType(pref);
      if (dodge) {
        this.enterAttackTelegraph(dodge, head);
        return;
      }
      this.spawnProjectile(head, Math.random() < 0.5 ? 'left' : 'right', false);
      this.subState = 'volley';
      this.stateTimer = 1.45;
      this.actionHint = 'PARRY ARCANE DART!';
      return;
    }

    const hand: HandSide = Math.random() < 0.5 ? 'left' : 'right';
    const punchType: PunchType = Math.random() < 0.6 ? 'straight' : 'hook';
    const isPower = this.nextAttackIsCounter;
    this.nextAttackIsCounter = false;
    this.enterWeakPoint(hand, punchType, 'head', isPower, false, isPower, head);
    this.actionHint =
      punchType === 'hook'
        ? `HOOK ${hand === 'left' ? 'LEFT' : 'RIGHT'}!`
        : `SNAP ${hand === 'left' ? 'JAB' : 'CROSS'}!`;
  }

  private enterWeakPoint(
    hand: HandSide,
    punchType: PunchType,
    tier: HeightTier,
    power: boolean,
    isPlate: boolean,
    isCounter: boolean,
    head: HeadPose
  ): void {
    this.subState = 'weakpoint';
    this.stateDuration = Math.max(1.25, this.config?.attackCadenceSec ?? 2.0);
    this.stateTimer = this.stateDuration;

    this.wpActive = true;
    this.wpId = this.nextId++;
    this.wpHand = hand;
    this.wpPunchType = punchType;
    this.wpTier = tier;
    this.wpPower = power;
    this.wpIsPlate = isPlate;
    this.wpIsCounter = isCounter;

    this.syncWeakPointPosition(head);
    this.weakPointVis.group.visible = true;
    configureWeakPointVisual(this.weakPointVis, {
      hand,
      punchType,
      power,
      timerFrac: 1,
      pulsePhase: 0,
    });
  }

  private enterStagger(durationSec: number, head: HeadPose): void {
    this.subState = 'stagger';
    this.staggerMaxSec = durationSec;
    this.staggerTimer = durationSec;
    this.wpActive = true;
    this.wpId = this.nextId++;
    this.wpHand = 'either';
    this.wpPunchType = 'any';
    this.wpTier = 'body';
    this.wpPower = true;
    this.wpIsPlate = false;
    this.wpIsCounter = false;
    this.syncWeakPointPosition(head);
    this.weakPointVis.group.visible = true;
    this.actionHint = 'STAGGERED · FLURRY GOLD CORE!';
    this.onCalloutChange?.('STAGGER FRENZY · FLURRY!', 'Staggered! Flurry!', true);
  }

  private enterAttackTelegraph(obstacleType: ObstacleType, head: HeadPose): void {
    this.subState = 'attack-telegraph';
    this.stateDuration = Math.max(0.95, Math.min(1.35, (this.config?.attackCadenceSec ?? 1.9) * 0.62));
    this.stateTimer = 0;
    this.activeAttackType = obstacleType;
    this.clearedDuringApex = false;
    this.actionHint =
      obstacleType === 'duck'
        ? 'SQUAT UNDER CLEAVE ↓'
        : obstacleType === 'slip-left'
          ? '← SLIP LEFT!'
          : 'SLIP RIGHT →!';
    this.onCalloutChange?.(
      this.actionHint,
      obstacleType === 'duck' ? 'Duck!' : obstacleType === 'slip-left' ? 'Slip left!' : 'Slip right!',
      true
    );
    updateEnemyTelegraphVisual(this.telegraphVis, {
      obstacleType,
      progress: 0,
      playerCleared: false,
      clipped: false,
      calibratedHeight: head.calibratedHeight,
      centerX: head.calibratedCenterX,
      centerZ: head.calibratedCenterZ,
    });
  }

  private enterWyrmVolley(count: number, head: HeadPose): void {
    this.subState = 'volley';
    this.wyrmVolleyRemaining = count;
    this.wyrmVolleyTimer = 0.25;
    this.stateTimer = count * 1.15 + 1.4;
    this.actionHint = count > 1 ? 'FIREBALL VOLLEY · PUNCH TO PARRY!' : 'PUNCH FIREBALL TO PARRY!';
    this.spawnProjectile(head, Math.random() < 0.5 ? 'left' : 'right', count === 1);
    this.wyrmVolleyRemaining -= 1;
  }

  private spawnProjectile(head: HeadPose, hand: HandSide | 'either', power: boolean): void {
    const speed = this.config?.projectileSpeed ?? 6.4;
    const vis = createProjectileVisual(hand);
    const startX = head.calibratedCenterX + (hand === 'left' ? -0.17 : hand === 'right' ? 0.17 : 0);
    const startY = head.calibratedHeight - 0.18;
    const startZ = this.currentEnemyZ + 0.55;
    const pos = new THREE.Vector3(startX, startY, startZ);
    vis.group.position.copy(pos);
    vis.shadow.position.set(0, -startY + 0.015, 0);
    this.root.add(vis.group);

    this.projectiles.push({
      id: this.nextId++,
      vis,
      hand,
      power,
      position: pos,
      prevPosition: pos.clone(),
      speed,
      parried: false,
      pendingDamage: 0,
      pendingPos: new THREE.Vector3(),
    });
  }

  private syncWeakPointPosition(head: HeadPose): void {
    if (this.wpHand === 'either' || this.wpPunchType === 'any') {
      this.wpPos.set(
        head.calibratedCenterX + this.laneX * 0.25,
        head.calibratedHeight - 0.25,
        head.calibratedCenterZ - 0.62
      );
    } else {
      const sign = this.wpHand === 'left' ? -1 : 1;
      const xOffset = this.wpPunchType === 'hook' ? sign * 0.38 : sign * 0.17;
      const yOffset = this.wpTier === 'head' ? -0.17 : -0.39;
      this.wpPos.set(
        head.calibratedCenterX + xOffset,
        head.calibratedHeight + yOffset,
        head.calibratedCenterZ - 0.62
      );
    }
    this.weakPointVis.group.position.copy(this.wpPos);
  }

  private applyEnemyDamage(damage: number, worldPos: THREE.Vector3, labelPrefix?: string): void {
    if (this.subState === 'dying') return;
    this.enemyHp = Math.max(0, this.enemyHp - damage);
    this.hitFlashTimer = 0.11;
    this.recoilZ = -0.22;
    this.recoilX = (Math.random() - 0.5) * 0.14;

    if (labelPrefix) {
      this.onFloatingText?.(`${labelPrefix} -${damage}`, worldPos, '#fde047');
    } else {
      this.onFloatingText?.(`-${damage}`, worldPos, '#e2e8f0');
    }

    // Check Arcane Wyrm phase transitions
    if (this.enemyType === 'wyrm' && this.enemyHp > 0) {
      const frac = this.enemyHp / this.enemyMaxHp;
      if (this.wyrmPhase === 1 && frac <= 0.66) {
        this.wyrmPhase = 2;
        this.hitsSinceAttack = 0;
        this.clearProjectiles();
        this.onCalloutChange?.('PHASE 2 · CLOSE QUARTERS!', 'Phase two! Close range!', true);
        this.onArmorBreak?.(worldPos, 'PHASE 2!');
        this.subState = 'idle-gap';
        this.stateTimer = 0.55;
        return;
      }
      if (this.wyrmPhase === 2 && frac <= 0.33) {
        this.wyrmPhase = 3;
        this.wyrmPhase3DidVolley = false;
        this.hitsSinceAttack = 0;
        this.wpActive = false;
        this.weakPointVis.group.visible = false;
        this.onCalloutChange?.('PHASE 3 · FINAL PUSH!', 'Final phase!', true);
        this.onArmorBreak?.(worldPos, 'ENRAGED!');
        this.subState = 'idle-gap';
        this.stateTimer = 0.55;
        return;
      }
    }

    if (this.enemyHp <= 0) {
      this.kos += 1;
      this.wpActive = false;
      this.weakPointVis.group.visible = false;
      this.telegraphVis.group.visible = false;
      this.clearProjectiles();
      this.subState = 'dying';
      this.stateDuration = 0.62;
      this.stateTimer = 0.62;
      const isBoss = this.enemyType === 'wyrm';
      this.onEnemyKo?.(ENEMY_NAMES[this.enemyType], worldPos, isBoss);
      this.actionHint = isBoss ? 'ARCANE WYRM SLAIN!' : `${ENEMY_NAMES[this.enemyType].toUpperCase()} K.O.!`;
      if (isBoss && this.config?.fixedBossEncounter) {
        this.bossVictoryPending = true;
      }
    }
  }

  private damagePlayerShield(amount: number, pos: THREE.Vector3): void {
    this.shieldPct = Math.max(0, this.shieldPct - amount);
    let triggered = false;
    if (this.shieldPct <= 0 && !this.secondWindActive) {
      this.secondWindActive = true;
      this.secondWindHitsRemaining = 3;
      triggered = true;
      this.onCalloutChange?.('SECOND WIND · LAND 3 HITS!', 'Second wind! Land three hits!', true);
      this.onFloatingText?.('SECOND WIND!', pos, '#38bdf8');
    }
    this.onPlayerDamaged?.(this.shieldPct, triggered);
  }

  private creditSecondWindHit(): void {
    if (!this.secondWindActive) return;
    this.secondWindHitsRemaining -= 1;
    if (this.secondWindHitsRemaining <= 0) {
      this.secondWindActive = false;
      this.shieldPct = 40;
      this.onCalloutChange?.('SHIELD RESTORED!', null, false);
    }
  }

  public update(
    dt: number,
    gloves: Record<HandSide, GloveState>,
    head: HeadPose,
    _comboStreak: number
  ): void {
    if (!this.active || !this.enemyVis) return;

    this.animTime += dt;
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    this.recoilZ *= Math.exp(-12 * dt);
    this.recoilX *= Math.exp(-12 * dt);

    // Update anti-double-hit rearm locks
    for (const side of ['left', 'right'] as const) {
      if (!this.rearmLocked[side]) continue;
      this.rearmTimer[side] -= dt;
      const g = gloves[side];
      const farFromWp = !this.wpActive || g.position.distanceTo(this.wpPos) > 0.42;
      if (this.rearmTimer[side] <= 0 && (g.speed < 1.1 || g.velocity.z > 0.35 || farFromWp)) {
        this.rearmLocked[side] = false;
      }
    }

    // 1. Update enemy locomotion & animations
    if (this.subState === 'enter') {
      this.stateTimer -= dt;
      const t = 1 - Math.max(0, this.stateTimer) / Math.max(0.01, this.stateDuration);
      const eased = 1 - Math.pow(1 - t, 3);
      this.currentEnemyZ = THREE.MathUtils.lerp(this.enterStartZ, this.targetZ, eased);
      this.enemyVis.root.scale.setScalar(0.35 + eased * 0.65);
      if (this.stateTimer <= 0) {
        this.pickNextEnemyAction(head);
      }
    } else if (this.subState === 'dying') {
      this.stateTimer -= dt;
      const t = 1 - Math.max(0, this.stateTimer) / Math.max(0.01, this.stateDuration);
      this.enemyVis.root.scale.setScalar(Math.max(0.01, 1 - t));
      this.enemyVis.bodyGroup.rotation.y += dt * 7;
      if (this.stateTimer <= 0) {
        if (this.bossVictoryPending) {
          this.bossDefeatedDone = true;
        } else {
          this.spawnNextWave(head);
        }
        return;
      }
    } else {
      this.currentEnemyZ = THREE.MathUtils.lerp(this.currentEnemyZ, this.targetZ, 1 - Math.exp(-5 * dt));

      if (this.enemyType === 'imp') {
        this.laneSwapTimer -= dt;
        if (this.laneSwapTimer <= 0) {
          this.laneSwapTimer = 1.9 + Math.random() * 1.1;
          const choices = [-0.3, 0, 0.3];
          this.targetLaneX = choices[Math.floor(Math.random() * choices.length)];
        }
        this.laneX = THREE.MathUtils.lerp(this.laneX, this.targetLaneX, 1 - Math.exp(-4.5 * dt));
      } else {
        this.laneX = THREE.MathUtils.lerp(this.laneX, 0, 1 - Math.exp(-4 * dt));
      }
    }

    const bob =
      this.enemyType === 'wyrm'
        ? Math.sin(this.animTime * 2.8) * 0.14
        : this.enemyType === 'imp'
          ? Math.abs(Math.sin(this.animTime * 5.2)) * 0.06
          : Math.sin(this.animTime * 2.2) * 0.025;

    this.enemyVis.root.position.set(
      head.calibratedCenterX + this.laneX + this.recoilX,
      0,
      this.currentEnemyZ + this.recoilZ
    );
    this.enemyVis.bodyGroup.position.y = bob;
    this.enemyVis.riftRing.rotation.z += dt * 0.85;

    if (this.enemyVis.leftWing && this.enemyVis.rightWing) {
      const flap = Math.sin(this.animTime * 4.2) * 0.32;
      this.enemyVis.leftWing.rotation.z = -flap;
      this.enemyVis.rightWing.rotation.z = flap;
    }
    if (this.enemyVis.jawMesh) {
      this.enemyVis.jawMesh.rotation.x = 0.08 + Math.sin(this.animTime * 3.5) * 0.1;
    }
    if (this.enemyVis.shieldMesh) {
      this.enemyVis.shieldMesh.visible = !this.shieldBroken;
      const sx = this.shieldSide === 'left' ? -0.34 : 0.34;
      this.enemyVis.shieldMesh.position.x = THREE.MathUtils.lerp(
        this.enemyVis.shieldMesh.position.x,
        sx,
        1 - Math.exp(-10 * dt)
      );
    }
    if (this.enemyVis.leftPlate) this.enemyVis.leftPlate.visible = this.leftPlateIntact;
    if (this.enemyVis.rightPlate) this.enemyVis.rightPlate.visible = this.rightPlateIntact;

    // White impact flash feedback
    for (let i = 0; i < this.enemyVis.hitFlashMats.length; i++) {
      const m = this.enemyVis.hitFlashMats[i];
      if (this.hitFlashTimer > 0) {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = 1.45;
      } else {
        m.emissive.setHex(this.enemyVis.baseEmissive[i].hex);
        m.emissiveIntensity = this.enemyVis.baseEmissive[i].intensity;
      }
    }

    // 2. Update active projectiles & parry collision
    this.updateProjectiles(dt, gloves, head);

    // 3. State timers
    if (this.subState === 'idle-gap') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.pickNextEnemyAction(head);
      }
    } else if (this.subState === 'volley') {
      if (this.wyrmVolleyRemaining > 0) {
        this.wyrmVolleyTimer -= dt;
        if (this.wyrmVolleyTimer <= 0) {
          this.wyrmVolleyTimer = 1.1;
          this.spawnProjectile(head, Math.random() < 0.5 ? 'left' : 'right', this.wyrmVolleyRemaining === 1);
          this.wyrmVolleyRemaining -= 1;
        }
      }
      if (this.wyrmVolleyRemaining <= 0 && this.projectiles.length === 0) {
        this.hitsSinceAttack += 1;
        this.pickNextEnemyAction(head);
      }
    } else if (this.subState === 'weakpoint') {
      this.stateTimer -= dt;
      this.syncWeakPointPosition(head);
      configureWeakPointVisual(this.weakPointVis, {
        hand: this.wpHand,
        punchType: this.wpPunchType,
        power: this.wpPower,
        timerFrac: Math.max(0, this.stateTimer / Math.max(0.1, this.stateDuration)),
        pulsePhase: this.animTime,
      });

      if (this.stateTimer <= 0) {
        const missHand: HandSide = this.wpHand === 'right' ? 'right' : 'left';
        const missType: PunchType = this.wpPunchType === 'any' ? 'straight' : this.wpPunchType;
        this.onTargetMiss?.(missHand, missType, this.wpPos.clone());
        this.damagePlayerShield(10, this.wpPos.clone());
        this.wpActive = false;
        this.weakPointVis.group.visible = false;
        this.subState = 'idle-gap';
        this.stateTimer = 0.25;
        return;
      }

      this.evaluateWeakPointHit(gloves, head);
    } else if (this.subState === 'stagger') {
      this.staggerTimer -= dt;
      this.syncWeakPointPosition(head);
      configureWeakPointVisual(this.weakPointVis, {
        hand: 'either',
        punchType: 'any',
        power: true,
        timerFrac: Math.max(0, this.staggerTimer / Math.max(0.1, this.staggerMaxSec)),
        pulsePhase: this.animTime * 2.5,
      });

      this.evaluateWeakPointHit(gloves, head);
      if (this.staggerTimer <= 0 && (this.subState as EnemySubState) === 'stagger') {
        this.wpActive = false;
        this.weakPointVis.group.visible = false;
        this.pickNextEnemyAction(head);
      }
    } else if (this.subState === 'attack-telegraph' && this.activeAttackType) {
      this.stateTimer += dt;
      const progress = THREE.MathUtils.clamp(this.stateTimer / Math.max(0.1, this.stateDuration), 0, 1);
      const playerCleared =
        (this.activeAttackType === 'duck' && head.isDucking) ||
        (this.activeAttackType === 'slip-left' && head.slipState === 'left') ||
        (this.activeAttackType === 'slip-right' && head.slipState === 'right');
      if (playerCleared && progress >= 0.56 && progress <= 0.84) {
        this.clearedDuringApex = true;
      }

      if (progress >= 0.82) {
        const cleared = this.clearedDuringApex || playerCleared;
        const popupPos = new THREE.Vector3(head.calibratedCenterX, head.calibratedHeight - 0.14, STRIKE_ZONE_Z);
        this.onObstacleResolved?.({
          cleared,
          obstacleType: this.activeAttackType,
          worldPos: popupPos.clone(),
        });

        if (cleared) {
          this.shieldPct = Math.min(100, this.shieldPct + 12);
          if (this.enemyType === 'knight') {
            this.shieldBroken = true;
            this.armorPips = 0;
            this.onArmorBreak?.(popupPos, 'GUARD BROKEN!');
          } else {
            this.nextAttackIsCounter = true;
          }
          this.telegraphVis.group.visible = false;
          this.activeAttackType = null;
          this.pickNextEnemyAction(head);
        } else {
          this.damagePlayerShield(20, popupPos);
          this.subState = 'attack-miss-hold';
          this.stateTimer = 0.22;
          updateEnemyTelegraphVisual(this.telegraphVis, {
            obstacleType: this.activeAttackType,
            progress: 0.85,
            playerCleared: false,
            clipped: true,
            calibratedHeight: head.calibratedHeight,
            centerX: head.calibratedCenterX,
            centerZ: head.calibratedCenterZ,
          });
        }
        return;
      }

      updateEnemyTelegraphVisual(this.telegraphVis, {
        obstacleType: this.activeAttackType,
        progress,
        playerCleared,
        clipped: false,
        calibratedHeight: head.calibratedHeight,
        centerX: head.calibratedCenterX,
        centerZ: head.calibratedCenterZ,
      });
    } else if (this.subState === 'attack-miss-hold') {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.telegraphVis.group.visible = false;
        this.activeAttackType = null;
        this.pickNextEnemyAction(head);
      }
    }
  }

  private evaluateWeakPointHit(gloves: Record<HandSide, GloveState>, head: HeadPose): void {
    if (!this.wpActive) return;
    const isStaggerCore = this.wpHand === 'either' || this.wpPunchType === 'any';
    const hitRadius = isStaggerCore ? 0.31 : 0.275;
    const radiusSq = hitRadius * hitRadius;
    const origin = new THREE.Vector3(0, 0, 0);
    const relA = new THREE.Vector3();
    const relB = new THREE.Vector3();

    const order: HandSide[] =
      this.wpHand === 'right' ? ['right', 'left'] : ['left', 'right'];

    for (const side of order) {
      const glove = gloves[side];
      if (!glove.connected || this.rearmLocked[side]) continue;

      relA.subVectors(glove.prevPosition, this.wpPos);
      relB.subVectors(glove.position, this.wpPos);
      if (distSqPointToSegment(origin, relA, relB) > radiusSq) continue;

      const speed = glove.speed;
      if (speed < 1.25) {
        this.rearmLocked[side] = true;
        this.rearmTimer[side] = 0.14;
        const res: PunchResult = {
          judgment: 'WEAK',
          points: 25,
          speed,
          powerPct: 20,
          hand: side,
          punchType: this.wpPunchType === 'any' ? 'straight' : this.wpPunchType,
          powerTarget: this.wpPower,
          worldPos: this.wpPos.clone(),
        };
        this.onTargetHit?.(res);
        this.applyEnemyDamage(18, this.wpPos.clone());
        return;
      }

      // Check Runic Shield Knight guarded side!
      if (
        this.enemyType === 'knight' &&
        !this.shieldBroken &&
        !isStaggerCore &&
        side === this.shieldSide
      ) {
        this.rearmLocked[side] = true;
        this.rearmTimer[side] = 0.24;
        this.onShieldClang?.(this.wpPos.clone());
        this.onFloatingText?.('SHIELDED!', this.wpPos.clone(), '#38bdf8');
        this.recoilZ = -0.06;
        return;
      }

      if (!isStaggerCore && side !== this.wpHand) {
        this.rearmLocked[side] = true;
        this.rearmTimer[side] = 0.24;
        const res: PunchResult = {
          judgment: 'WRONG_HAND',
          points: 0,
          speed,
          powerPct: Math.round(THREE.MathUtils.clamp((speed / 6.0) * 100, 10, 100)),
          hand: side,
          punchType: this.wpPunchType === 'any' ? 'straight' : this.wpPunchType,
          powerTarget: this.wpPower,
          worldPos: this.wpPos.clone(),
        };
        this.onTargetHit?.(res);
        return;
      }

      const vel = glove.velocity;
      let validDir = true;
      if (!isStaggerCore) {
        if (this.wpPunchType === 'straight') {
          validDir = vel.z < -0.9 || -vel.z / Math.max(0.01, speed) > 0.38;
        } else if (this.wpPunchType === 'hook') {
          const inward = side === 'left' ? vel.x : -vel.x;
          validDir = inward > 0.72 || inward - vel.z * 0.32 > 0.95;
        } else if (this.wpPunchType === 'uppercut') {
          validDir = vel.y > 0.72 || vel.y - vel.z * 0.28 > 0.95;
        }
      }

      const powerPct = Math.round(THREE.MathUtils.clamp(((speed - 1.0) / 5.2) * 100, 18, 100));
      const remainingFrac = isStaggerCore
        ? this.staggerTimer / Math.max(0.1, this.staggerMaxSec)
        : this.stateTimer / Math.max(0.1, this.stateDuration);

      let judgment: HitJudgment = 'GOOD';
      let basePoints = 120;
      let judgeMult = 1.0;
      if (!validDir) {
        judgment = 'BAD_ANGLE';
        basePoints = 60;
        judgeMult = 0.55;
      } else if (speed >= 2.6 && (isStaggerCore || remainingFrac >= 0.48)) {
        judgment = 'PERFECT';
        basePoints = 210;
        judgeMult = 1.25;
      } else if (speed >= 1.8) {
        judgment = 'GREAT';
        basePoints = 160;
        judgeMult = 1.05;
      }

      const phaseMult = isStaggerCore ? 1.5 : this.wpIsCounter ? 2.0 : this.wpPower ? 1.4 : 1.0;
      const dmg = Math.round((48 + powerPct * 0.78) * judgeMult * phaseMult);
      const powerBonus = Math.round((powerPct / 100) * 80);

      const res: PunchResult = {
        judgment,
        points: (basePoints + powerBonus) * (this.wpPower || isStaggerCore ? 2 : 1),
        speed,
        powerPct,
        hand: side,
        punchType: this.wpPunchType === 'any' ? 'straight' : this.wpPunchType,
        powerTarget: this.wpPower || isStaggerCore,
        worldPos: this.wpPos.clone(),
      };

      this.rearmLocked[side] = true;
      this.rearmTimer[side] = isStaggerCore ? 0.11 : 0.14;
      this.creditSecondWindHit();
      this.onTargetHit?.(res);

      const hitPos = this.wpPos.clone();
      if (this.wpIsPlate && this.enemyType === 'golem') {
        if (side === 'left') this.leftPlateIntact = false;
        else this.rightPlateIntact = false;
        this.armorPips = (this.leftPlateIntact ? 1 : 0) + (this.rightPlateIntact ? 1 : 0);
        this.onArmorBreak?.(hitPos, 'ARMOR CRACKED!');
        this.applyEnemyDamage(dmg, hitPos, 'BREAK');
        if (this.enemyHp > 0 && !this.leftPlateIntact && !this.rightPlateIntact) {
          this.wpActive = false;
          this.weakPointVis.group.visible = false;
          this.enterStagger(3.6, head);
          return;
        }
        this.hitsSinceAttack += 1;
        if (this.enemyHp > 0) this.pickNextEnemyAction(head);
        return;
      }

      if (isStaggerCore) {
        this.wpId = this.nextId++; // Allow rapid alternating auto-coach hits during stagger frenzy!
        this.applyEnemyDamage(dmg, hitPos, judgment === 'PERFECT' ? 'CRIT' : undefined);
        return;
      }

      this.hitsSinceAttack += 1;
      if (this.enemyType === 'knight' && !this.shieldBroken && this.hitsSinceAttack % 2 === 1) {
        this.shieldSide = this.shieldSide === 'left' ? 'right' : 'left';
      }
      this.applyEnemyDamage(dmg, hitPos, this.wpIsCounter ? 'COUNTER' : undefined);
      if (this.enemyHp > 0 && this.subState === 'weakpoint') {
        this.pickNextEnemyAction(head);
      }
      return;
    }
  }

  private updateProjectiles(
    dt: number,
    gloves: Record<HandSide, GloveState>,
    head: HeadPose
  ): void {
    const origin = new THREE.Vector3(0, 0, 0);
    const relA = new THREE.Vector3();
    const relB = new THREE.Vector3();

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.prevPosition.copy(p.position);

      if (p.parried) {
        // Rocket back into enemy!
        p.position.z -= p.speed * 1.65 * dt;
        p.position.y = THREE.MathUtils.lerp(p.position.y, head.calibratedHeight - 0.2, 4 * dt);
        p.vis.group.position.copy(p.position);
        p.vis.coreMesh.rotation.y += dt * 12;
        if (p.position.z <= this.currentEnemyZ + 0.45) {
          this.root.remove(p.vis.group);
          disposeObject3D(p.vis.group);
          this.projectiles.splice(i, 1);
          this.applyEnemyDamage(p.pendingDamage, p.position.clone(), 'PARRY');
        }
        continue;
      }

      p.position.z += p.speed * dt;
      p.vis.group.position.copy(p.position);
      p.vis.coreMesh.rotation.x += dt * 6;
      p.vis.coreMesh.rotation.y += dt * 8;
      p.vis.shadow.position.set(0, -p.position.y + 0.015, 0);

      const distToZone = Math.abs(p.position.z - (head.calibratedCenterZ - 0.6));
      const frac = THREE.MathUtils.clamp(distToZone / 2.2, 0, 1);
      p.vis.timingRing.scale.setScalar(1.0 + frac * 0.9);

      // Parry check in reachable zone
      if (p.position.z >= head.calibratedCenterZ - 1.35 && p.position.z <= head.calibratedCenterZ + 0.28) {
        const hitRadius = p.hand === 'either' ? 0.32 : 0.28;
        const radiusSq = hitRadius * hitRadius;
        const order: HandSide[] = p.hand === 'right' ? ['right', 'left'] : ['left', 'right'];

        let resolved = false;
        for (const side of order) {
          const glove = gloves[side];
          if (!glove.connected || this.rearmLocked[side]) continue;
          relA.subVectors(glove.prevPosition, p.position);
          relB.subVectors(glove.position, p.position);
          if (distSqPointToSegment(origin, relA, relB) > radiusSq) continue;

          if (p.hand !== 'either' && side !== p.hand) {
            continue;
          }
          if (glove.speed < 1.25) continue;

          p.parried = true;
          p.pendingDamage = Math.round(115 + Math.min(60, glove.speed * 10));
          p.pendingPos.copy(p.position);
          p.vis.coreMat.emissive.setHex(0x67e8f9);
          p.vis.haloMat.color.setHex(POWER_COLOR);
          p.vis.tailMat.color.setHex(POWER_COLOR);
          p.vis.tailMesh.rotation.x = Math.PI;
          p.vis.tailMesh.position.z = 0.34;
          p.vis.timingRing.visible = false;

          this.rearmLocked[side] = true;
          this.rearmTimer[side] = 0.14;
          this.shieldPct = Math.min(100, this.shieldPct + 12);
          this.creditSecondWindHit();
          this.onFireballParry?.(p.position.clone());
          this.onTargetHit?.({
            judgment: 'PERFECT',
            points: p.power ? 420 : 280,
            speed: glove.speed,
            powerPct: Math.round(THREE.MathUtils.clamp(((glove.speed - 1) / 5.2) * 100, 35, 100)),
            hand: side,
            punchType: 'straight',
            powerTarget: p.power,
            worldPos: p.position.clone(),
          });
          resolved = true;
          break;
        }
        if (resolved) continue;
      }

      // Missed fireball hit player
      if (p.position.z > head.calibratedCenterZ + 0.35) {
        const missHand: HandSide = p.hand === 'right' ? 'right' : 'left';
        this.root.remove(p.vis.group);
        disposeObject3D(p.vis.group);
        this.projectiles.splice(i, 1);
        this.onTargetMiss?.(missHand, 'straight', p.position.clone());
        this.damagePlayerShield(20, p.position.clone());
      }
    }
  }

  public getPrimaryStrikeTarget(
    preferredHand?: HandSide,
    _preferredType?: PunchType
  ): ActiveRiftTarget | null {
    if (!this.active || this.subState === 'dying' || this.subState === 'enter') return null;

    // 1. Prioritize closest incoming unparried fireball in reachable window
    let bestProj: ActiveProjectile | null = null;
    let bestZ = -Infinity;
    for (const p of this.projectiles) {
      if (p.parried || p.position.z < -2.2 || p.position.z > 0.25) continue;
      if (preferredHand && p.hand !== 'either' && p.hand !== preferredHand) continue;
      if (p.position.z > bestZ) {
        bestZ = p.position.z;
        bestProj = p;
      }
    }
    if (bestProj) {
      return {
        id: bestProj.id,
        kind: 'projectile',
        hand: bestProj.hand,
        punchType: 'straight',
        power: bestProj.power,
        position: bestProj.position.clone(),
      };
    }

    // 2. Otherwise return active weak-point / stagger core
    if (this.wpActive) {
      return {
        id: this.wpId,
        kind: this.subState === 'stagger' ? 'stagger-core' : 'weakpoint',
        hand: this.wpHand,
        punchType: this.wpPunchType,
        power: this.wpPower,
        position: this.wpPos.clone(),
      };
    }

    return null;
  }

  public getActiveDodgeType(): ObstacleType | null {
    if (!this.active || this.subState !== 'attack-telegraph') return null;
    return this.activeAttackType;
  }

  public getHudState(): RiftHudState {
    if (!this.active) {
      return {
        visible: false,
        waveNumber: 0,
        enemyName: '',
        enemyBadge: '',
        hp: 0,
        maxHp: 1,
        armorPips: 0,
        maxArmorPips: 0,
        staggerFrac: 0,
        shieldPct: 100,
        secondWindActive: false,
        kos: 0,
        actionHint: '',
      };
    }

    let badge = 'ACTIVE';
    if (this.subState === 'dying') {
      badge = 'K.O.!';
    } else if (this.subState === 'stagger') {
      badge = 'STAGGERED!';
    } else if (this.enemyType === 'wyrm') {
      badge = `BOSS · PHASE ${this.wyrmPhase}`;
    } else if (this.enemyType === 'golem' && this.armorPips > 0) {
      badge = `ARMORED (${this.armorPips})`;
    } else if (this.enemyType === 'knight') {
      badge = this.shieldBroken ? 'GUARD BROKEN' : `SHIELD ${this.shieldSide.toUpperCase()}`;
    } else {
      badge = 'SKIRMISHER';
    }

    return {
      visible: true,
      waveNumber: this.waveNumber,
      enemyName: ENEMY_NAMES[this.enemyType],
      enemyBadge: badge,
      hp: Math.ceil(this.enemyHp),
      maxHp: this.enemyMaxHp,
      armorPips: this.armorPips,
      maxArmorPips: this.maxArmorPips,
      staggerFrac:
        this.subState === 'stagger'
          ? Math.max(0, this.staggerTimer / Math.max(0.1, this.staggerMaxSec))
          : 0,
      shieldPct: Math.round(this.shieldPct),
      secondWindActive: this.secondWindActive,
      kos: this.kos,
      actionHint: this.actionHint,
    };
  }

  public getMusicState(): { bossPhase: 0 | 1 | 2 | 3; staggerFrenzy: boolean } {
    return {
      bossPhase: this.active && this.enemyType === 'wyrm' ? this.wyrmPhase : 0,
      staggerFrenzy: this.active && this.subState === 'stagger',
    };
  }
}

export { LANE_X, LEFT_COLOR, RIGHT_COLOR };
