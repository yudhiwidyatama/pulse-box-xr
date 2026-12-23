import type { LaneIndex, RoutineStep, WorkoutMode, WorkoutOptions, WorkoutRoutine } from './types';

interface ComboPhrase {
  callout: string;
  lengthBeats: number;
  steps: RoutineStep[];
}

function jab(beat: number, power = false, callout?: string): RoutineStep {
  return {
    kind: 'target',
    beat,
    hand: 'left',
    punchType: 'straight',
    lane: 1,
    tier: 'head',
    power,
    callout,
  };
}

function cross(beat: number, power = false, callout?: string): RoutineStep {
  return {
    kind: 'target',
    beat,
    hand: 'right',
    punchType: 'straight',
    lane: 2,
    tier: 'head',
    power,
    callout,
  };
}

function bodyJab(beat: number, power = false): RoutineStep {
  return {
    kind: 'target',
    beat,
    hand: 'left',
    punchType: 'straight',
    lane: 1,
    tier: 'body',
    power,
  };
}

function bodyCross(beat: number, power = false): RoutineStep {
  return {
    kind: 'target',
    beat,
    hand: 'right',
    punchType: 'straight',
    lane: 2,
    tier: 'body',
    power,
  };
}

function leftHook(beat: number, power = false, callout?: string): RoutineStep {
  return {
    kind: 'target',
    beat,
    hand: 'left',
    punchType: 'hook',
    lane: 0,
    tier: 'head',
    power,
    callout,
  };
}

function rightHook(beat: number, power = false, callout?: string): RoutineStep {
  return {
    kind: 'target',
    beat,
    hand: 'right',
    punchType: 'hook',
    lane: 3,
    tier: 'head',
    power,
    callout,
  };
}

function leftUpper(beat: number, power = false, callout?: string): RoutineStep {
  return {
    kind: 'target',
    beat,
    hand: 'left',
    punchType: 'uppercut',
    lane: 1,
    tier: 'body',
    power,
    callout,
  };
}

function rightUpper(beat: number, power = false, callout?: string): RoutineStep {
  return {
    kind: 'target',
    beat,
    hand: 'right',
    punchType: 'uppercut',
    lane: 2,
    tier: 'body',
    power,
    callout,
  };
}

function duckWall(beat: number, durationBeats = 1.6, callout?: string): RoutineStep {
  return {
    kind: 'obstacle',
    beat,
    obstacleType: 'duck',
    durationBeats,
    callout,
  };
}

function slipLeftWall(beat: number, durationBeats = 1.4, callout?: string): RoutineStep {
  return {
    kind: 'obstacle',
    beat,
    obstacleType: 'slip-left',
    durationBeats,
    callout,
  };
}

function slipRightWall(beat: number, durationBeats = 1.4, callout?: string): RoutineStep {
  return {
    kind: 'obstacle',
    beat,
    obstacleType: 'slip-right',
    durationBeats,
    callout,
  };
}

/**
 * Reusable authentic boxing combo phrases modeled after FitXR & Les Mills Bodycombat drills.
 */
export const COMBO_LIBRARY: Record<string, ComboPhrase> = {
  oneTwo: {
    callout: '1-2 · JAB – CROSS',
    lengthBeats: 4,
    steps: [jab(0, false, '1-2 · JAB – CROSS'), cross(1)],
  },
  doubleJabCross: {
    callout: '1-1-2 · DOUBLE JAB – POWER CROSS',
    lengthBeats: 4,
    steps: [jab(0, false, '1-1-2 · DOUBLE JAB – POWER CROSS'), jab(1), cross(2, true)],
  },
  jabCrossHook: {
    callout: '1-2-3 · JAB – CROSS – LEAD HOOK',
    lengthBeats: 4,
    steps: [jab(0, false, '1-2-3 · JAB – CROSS – LEAD HOOK'), cross(1), leftHook(2, true)],
  },
  hooksAndUppers: {
    callout: 'HOOKS & UPPERCUTS',
    lengthBeats: 8,
    steps: [
      leftHook(0, false, 'LEFT HOOK – RIGHT HOOK'),
      rightHook(1.5),
      leftUpper(3.5, false, 'LEAD UPPER – POWER UPPER'),
      rightUpper(5, true),
    ],
  },
  squatCounter: {
    callout: '1-2 · SQUAT LOW · POWER UPPERCUT',
    lengthBeats: 8,
    steps: [
      jab(0, false, '1-2 · SQUAT LOW · POWER UPPERCUT'),
      cross(1),
      duckWall(2.6, 1.8, 'SQUAT LOW ↓'),
      rightUpper(5.5, true, 'COUNTER POWER UPPER!'),
    ],
  },
  slipLeftCounter: {
    callout: 'SLIP LEFT · LEFT HOOK – RIGHT CROSS',
    lengthBeats: 6,
    steps: [
      slipLeftWall(0, 1.3, '← SLIP LEFT'),
      leftHook(2.2, false, 'COUNTER HOOK – POWER CROSS'),
      cross(3.4, true),
    ],
  },
  slipRightCounter: {
    callout: 'SLIP RIGHT · RIGHT HOOK – LEAD UPPER',
    lengthBeats: 6,
    steps: [
      slipRightWall(0, 1.3, 'SLIP RIGHT →'),
      rightHook(2.2, false, 'COUNTER HOOK – POWER UPPER'),
      leftUpper(3.4, true),
    ],
  },
  highLowMix: {
    callout: 'HEAD – BODY – HEAD COMBO',
    lengthBeats: 6,
    steps: [
      jab(0, false, 'HEAD JAB – BODY CROSS – POWER HOOK'),
      bodyCross(1.2),
      bodyJab(2.4),
      rightHook(3.8, true),
    ],
  },
  speedFlurry: {
    callout: 'SPEED JAB-CROSS FLURRY!',
    lengthBeats: 8,
    steps: [
      jab(0, false, 'SPEED FLURRY · 6 PUNCHES!'),
      cross(0.75),
      jab(1.5),
      cross(2.25),
      leftHook(3.5),
      rightUpper(5.0, true, 'CHAMPIONSHIP FINISHER!'),
    ],
  },
  doubleWeaveBurn: {
    callout: 'SQUAT WEAVE + DOUBLE POWER HOOKS',
    lengthBeats: 8,
    steps: [
      duckWall(0, 1.6, 'SQUAT LOW ↓'),
      leftHook(2.6, true, 'POWER LEFT HOOK!'),
      duckWall(4.0, 1.6, 'SQUAT AGAIN ↓'),
      rightHook(6.6, true, 'POWER RIGHT HOOK!'),
    ],
  },
};

function assembleSequence(
  startBeat: number,
  keys: Array<keyof typeof COMBO_LIBRARY>,
  bpm = 0,
  durationSeconds = 0,
): RoutineStep[] {
  const result: RoutineStep[] = [];
  let cursor = startBeat;
  // Loop the phrase list until the round's duration is filled (leave ~6 beats tail).
  const limitBeat = bpm > 0 && durationSeconds > 0 ? (durationSeconds * bpm) / 60 - 6 : 0;
  const seq: Array<keyof typeof COMBO_LIBRARY> = [...keys];
  if (limitBeat > 0) {
    let beats = startBeat;
    for (const k of keys) beats += COMBO_LIBRARY[k].lengthBeats;
    let i = 0;
    while (beats + COMBO_LIBRARY[keys[i % keys.length]].lengthBeats <= limitBeat) {
      const k = keys[i % keys.length];
      seq.push(k);
      beats += COMBO_LIBRARY[k].lengthBeats;
      i++;
    }
  }

  for (const key of seq) {
    const phrase = COMBO_LIBRARY[key];
    phrase.steps.forEach((s, idx) => {
      result.push({
        ...s,
        beat: cursor + s.beat,
        callout: s.callout ?? (idx === 0 ? phrase.callout : undefined),
      });
    });
    cursor += phrase.lengthBeats;
  }
  return result;
}

export const WORKOUT_ROUTINES: WorkoutRoutine[] = [
  {
    id: 'bodycombat-hiit',
    name: 'Bodycombat HIIT',
    subtitle: 'Jab-cross-hook combos, head-tracked squats, and slip counters synced to 126 BPM.',
    intensity: 'Moderate',
    bpm: 126,
    approachSpeed: 6.4,
    durationSeconds: 95,
    estimatedKcalPerMin: 11.5,
    steps: assembleSequence(4, [
      'oneTwo',
      'oneTwo',
      'doubleJabCross',
      'jabCrossHook',
      'squatCounter',
      'jabCrossHook',
      'slipLeftCounter',
      'slipRightCounter',
      'hooksAndUppers',
      'squatCounter',
      'highLowMix',
      'speedFlurry',
      'doubleWeaveBurn',
      'speedFlurry',
    ], 126, 95),
  },
  {
    id: 'fundamentals',
    name: 'Fundamentals 101',
    subtitle: 'Clean 1-2 straights, lead hooks, and steady squat pacing to build form & calibration.',
    intensity: 'Warmup',
    bpm: 114,
    approachSpeed: 5.5,
    durationSeconds: 75,
    estimatedKcalPerMin: 8.4,
    steps: assembleSequence(4, [
      'oneTwo',
      'oneTwo',
      'doubleJabCross',
      'oneTwo',
      'jabCrossHook',
      'squatCounter',
      'doubleJabCross',
      'hooksAndUppers',
      'slipLeftCounter',
      'slipRightCounter',
      'squatCounter',
      'jabCrossHook',
    ], 114, 75),
  },
  {
    id: 'championship-burn',
    name: 'Championship Burn',
    subtitle: 'Explosive 136 BPM flurries, double squat weaves, slip-hook counters, and power uppercuts.',
    intensity: 'High HIIT',
    bpm: 136,
    approachSpeed: 7.4,
    durationSeconds: 110,
    estimatedKcalPerMin: 14.2,
    steps: assembleSequence(4, [
      'doubleJabCross',
      'jabCrossHook',
      'speedFlurry',
      'squatCounter',
      'slipLeftCounter',
      'slipRightCounter',
      'doubleWeaveBurn',
      'highLowMix',
      'hooksAndUppers',
      'speedFlurry',
      'slipLeftCounter',
      'slipRightCounter',
      'doubleWeaveBurn',
      'speedFlurry',
      'squatCounter',
      'speedFlurry',
    ], 136, 110),
  },
  {
    id: 'endless-pad-drill',
    name: 'Endless Pad Coach',
    subtitle: 'Continuous adaptive boxing combinations that ramp intensity as your streak climbs.',
    intensity: 'Adaptive',
    bpm: 128,
    approachSpeed: 6.6,
    durationSeconds: 0,
    estimatedKcalPerMin: 12.0,
    steps: [],
    endless: true,
  },
  {
    id: 'mitt-pad-101',
    name: 'Pad Work 101',
    subtitle: 'Coach holds color-coded focus mitts at range with crisp 1-2 combos and forgiving reaction windows.',
    intensity: 'Warmup',
    bpm: 112,
    approachSpeed: 0,
    durationSeconds: 90,
    estimatedKcalPerMin: 9.8,
    steps: [],
    mode: 'mitt-drill',
    mittConfig: {
      style: 'visual',
      reactionWindowSec: 2.25,
      dodgeTelegraphSec: 1.25,
      comboRestSec: 1.05,
      blindCallout: false,
      enableCounterSwings: true,
      speedRamp: false,
    },
  },
  {
    id: 'mitt-pro-combos',
    name: 'Pro Mitt Combos',
    subtitle: 'Snap-paced pad work: head-body combos, coach hook/jab counter-swings, and gold counter mitts.',
    intensity: 'Moderate',
    bpm: 124,
    approachSpeed: 0,
    durationSeconds: 105,
    estimatedKcalPerMin: 12.6,
    steps: [],
    mode: 'mitt-drill',
    mittConfig: {
      style: 'pro',
      reactionWindowSec: 1.6,
      dodgeTelegraphSec: 0.98,
      comboRestSec: 0.72,
      blindCallout: false,
      enableCounterSwings: true,
      speedRamp: true,
    },
  },
  {
    id: 'mitt-blind-iq',
    name: 'Blind Callout IQ',
    subtitle: 'Neutral leather mitts + spoken boxing numbers (1-2-3-Slip-2) to train real pad-work instincts.',
    intensity: 'Moderate',
    bpm: 118,
    approachSpeed: 0,
    durationSeconds: 95,
    estimatedKcalPerMin: 11.4,
    steps: [],
    mode: 'mitt-drill',
    mittConfig: {
      style: 'blind',
      reactionWindowSec: 1.95,
      dodgeTelegraphSec: 1.1,
      comboRestSec: 1.25,
      blindCallout: true,
      enableCounterSwings: true,
      speedRamp: true,
    },
  },
  {
    id: 'mitt-burnout',
    name: 'Coach Burnout',
    subtitle: 'Rapid-fire alternating mitts, quick duck weaves, and escalating speed bursts to gas out.',
    intensity: 'High HIIT',
    bpm: 134,
    approachSpeed: 0,
    durationSeconds: 75,
    estimatedKcalPerMin: 14.8,
    steps: [],
    mode: 'mitt-drill',
    mittConfig: {
      style: 'burnout',
      reactionWindowSec: 1.2,
      dodgeTelegraphSec: 0.88,
      comboRestSec: 0.45,
      blindCallout: false,
      enableCounterSwings: true,
      speedRamp: true,
    },
  },
  {
    id: 'rift-skirmish',
    name: 'Goblin Rift Raid',
    subtitle: 'Shadow Imps & Obsidian Golems surge from the Rift — shatter armor with hooks and dodge slashes.',
    intensity: 'Warmup',
    bpm: 118,
    approachSpeed: 0,
    durationSeconds: 95,
    estimatedKcalPerMin: 11.2,
    steps: [],
    mode: 'rift-combat',
    riftConfig: {
      style: 'skirmish',
      enemyPool: ['imp', 'golem'],
      attackCadenceSec: 2.3,
      projectileSpeed: 6.0,
      damageScale: 0.9,
    },
  },
  {
    id: 'rift-citadel',
    name: 'Citadel Gauntlet',
    subtitle: 'Face Runic Shield Knights, Golems, and Skirmishers — flank shields, break guards, and unleash stagger flurries.',
    intensity: 'Moderate',
    bpm: 126,
    approachSpeed: 0,
    durationSeconds: 115,
    estimatedKcalPerMin: 13.4,
    steps: [],
    mode: 'rift-combat',
    riftConfig: {
      style: 'citadel',
      enemyPool: ['imp', 'knight', 'golem'],
      attackCadenceSec: 1.9,
      projectileSpeed: 6.6,
      damageScale: 1.05,
    },
  },
  {
    id: 'rift-wyrm-boss',
    name: 'Arcane Wyrm Boss',
    subtitle: '3-phase Raid Boss: punch fireballs back to parry, dodge breath sweeps, and burn down the staggered Wyrm.',
    intensity: 'High HIIT',
    bpm: 132,
    approachSpeed: 0,
    durationSeconds: 120,
    estimatedKcalPerMin: 14.6,
    steps: [],
    mode: 'rift-combat',
    riftConfig: {
      style: 'boss',
      enemyPool: ['wyrm'],
      fixedBossEncounter: true,
      attackCadenceSec: 1.65,
      projectileSpeed: 7.0,
      damageScale: 1.15,
    },
  },
  {
    id: 'rift-endless',
    name: 'Endless Rift Survival',
    subtitle: 'Infinite escalating waves from the Arcane Rift with a Wyrm Mini-Boss every 4th wave.',
    intensity: 'Adaptive',
    bpm: 128,
    approachSpeed: 0,
    durationSeconds: 0,
    endless: true,
    estimatedKcalPerMin: 13.5,
    steps: [],
    mode: 'rift-combat',
    riftConfig: {
      style: 'endless',
      enemyPool: ['imp', 'golem', 'knight'],
      bossEveryWaves: 4,
      attackCadenceSec: 2.0,
      projectileSpeed: 6.6,
      damageScale: 1.0,
    },
  },
];

export function getRoutineMode(routine: WorkoutRoutine): WorkoutMode {
  return routine.mode ?? 'runway';
}

const ENDLESS_POOL_BASE: Array<keyof typeof COMBO_LIBRARY> = [
  'oneTwo',
  'doubleJabCross',
  'jabCrossHook',
  'squatCounter',
  'hooksAndUppers',
];

const ENDLESS_POOL_INTENSE: Array<keyof typeof COMBO_LIBRARY> = [
  'jabCrossHook',
  'squatCounter',
  'slipLeftCounter',
  'slipRightCounter',
  'highLowMix',
  'speedFlurry',
  'doubleWeaveBurn',
];

/**
 * Appends the next phrase of beat-mapped steps for Endless Pad Coach mode.
 */
export function generateEndlessPhrase(
  startBeat: number,
  comboStreak: number
): { steps: RoutineStep[]; nextBeat: number } {
  const pool = comboStreak >= 14 ? ENDLESS_POOL_INTENSE : ENDLESS_POOL_BASE;
  const key = pool[Math.floor(Math.random() * pool.length)];
  const phrase = COMBO_LIBRARY[key];
  const steps = phrase.steps.map((s, idx) => ({
    ...s,
    beat: startBeat + s.beat,
    callout: s.callout ?? (idx === 0 ? phrase.callout : undefined),
  }));
  return { steps, nextBeat: startBeat + phrase.lengthBeats };
}

function mirrorCalloutText(text: string): string {
  // Use placeholder tokens so LEFT and RIGHT swap cleanly without double-replacing
  return text
    .replace(/\bLEFT\b/gi, '__R_WORD__')
    .replace(/\bRIGHT\b/gi, 'LEFT')
    .replace(/__R_WORD__/g, 'RIGHT')
    .replace(/←/g, '__R_ARR__')
    .replace(/→/g, '←')
    .replace(/__R_ARR__/g, '→');
}

/**
 * Applies Fitness Boxing stance mirroring (Orthodox <-> Southpaw) and
 * Action Assist / Sit Fit filters right before a step spawns.
 * Returns null if the obstacle is disabled by the player's settings.
 */
export function transformStepForWorkout(
  step: RoutineStep,
  options: WorkoutOptions,
  isSouthpaw: boolean
): RoutineStep | null {
  const squatsAllowed = options.allowSquats && !options.sitFitMode;
  const slipsAllowed = options.allowSlips && !options.sitFitMode;

  if (step.kind === 'obstacle') {
    if (step.obstacleType === 'duck' && !squatsAllowed) return null;
    if (
      (step.obstacleType === 'slip-left' || step.obstacleType === 'slip-right') &&
      !slipsAllowed
    ) {
      return null;
    }

    const obstacleType =
      isSouthpaw && step.obstacleType === 'slip-left'
        ? 'slip-right'
        : isSouthpaw && step.obstacleType === 'slip-right'
          ? 'slip-left'
          : step.obstacleType;

    const callout =
      step.callout && isSouthpaw ? mirrorCalloutText(step.callout) : step.callout;

    return { ...step, obstacleType, callout };
  }

  const hand = isSouthpaw ? (step.hand === 'left' ? 'right' : 'left') : step.hand;
  const lane = (isSouthpaw ? 3 - step.lane : step.lane) as LaneIndex;
  const tier = !options.allowBodyShots && step.tier === 'body' ? 'head' : step.tier;
  const callout =
    step.callout && isSouthpaw ? mirrorCalloutText(step.callout) : step.callout;

  return { ...step, hand, lane, tier, callout };
}

