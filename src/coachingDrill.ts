import type { CoachDemoMove } from './coachAvatar';
import type { HandSide, ObstacleType, PunchType, WorkoutOptions } from './types';

export type CoachGrade = 'S' | 'A' | 'B' | 'C';

export interface CoachDrillStep {
  id: string;
  label: string;
  demoMove: CoachDemoMove;
  kind: 'punch' | 'dodge';
  hand?: HandSide;
  punchType?: PunchType;
  obstacleType?: ObstacleType;
  cueSpeech: string;
  hintText: string;
}

export interface CoachDrillResult {
  step: CoachDrillStep;
  grade: CoachGrade;
  speedMps: number;
  tip: string;
}

export interface GradedAttempt {
  accepted: boolean;
  grade: CoachGrade;
  tip: string;
  speedMps: number;
}

export function stepToCoachMove(
  kind: 'target' | 'obstacle',
  opts: { hand?: HandSide; punchType?: PunchType; obstacleType?: ObstacleType }
): CoachDemoMove {
  if (kind === 'obstacle') {
    if (opts.obstacleType === 'duck') return 'duck';
    if (opts.obstacleType === 'slip-left') return 'slip-left';
    return 'slip-right';
  }
  const isLeft = opts.hand === 'left';
  if (opts.punchType === 'hook') return isLeft ? 'left-hook' : 'right-hook';
  if (opts.punchType === 'uppercut') return isLeft ? 'left-upper' : 'right-upper';
  return isLeft ? 'jab' : 'cross';
}

export function buildCoachDrillSequence(
  options: WorkoutOptions,
  isSouthpaw: boolean
): CoachDrillStep[] {
  const lead: HandSide = isSouthpaw ? 'right' : 'left';
  const rear: HandSide = isSouthpaw ? 'left' : 'right';
  const leadName = lead === 'left' ? 'Left' : 'Right';
  const rearName = rear === 'left' ? 'Left' : 'Right';
  const leadJabKey = lead === 'left' ? 'F' : 'J';
  const rearCrossKey = rear === 'left' ? 'F' : 'J';
  const leadHookKey = lead === 'left' ? 'D' : 'K';
  const rearHookKey = rear === 'left' ? 'D' : 'K';
  const leadUpperKey = lead === 'left' ? 'C' : 'M';
  const rearUpperKey = rear === 'left' ? 'C' : 'M';

  const steps: CoachDrillStep[] = [
    {
      id: 'lead-jab',
      label: `${leadName} Jab`,
      demoMove: stepToCoachMove('target', { hand: lead, punchType: 'straight' }),
      kind: 'punch',
      hand: lead,
      punchType: 'straight',
      cueSpeech: `Watch me. ${leadName} jab. Snap straight out and back.`,
      hintText: `${leadName} hand straight punch · Key ${leadJabKey}`,
    },
    {
      id: 'rear-cross',
      label: `${rearName} Cross`,
      demoMove: stepToCoachMove('target', { hand: rear, punchType: 'straight' }),
      kind: 'punch',
      hand: rear,
      punchType: 'straight',
      cueSpeech: `${rearName} cross. Rotate your shoulder and drive forward.`,
      hintText: `${rearName} hand straight punch · Key ${rearCrossKey}`,
    },
    {
      id: 'lead-hook',
      label: `${leadName} Hook`,
      demoMove: stepToCoachMove('target', { hand: lead, punchType: 'hook' }),
      kind: 'punch',
      hand: lead,
      punchType: 'hook',
      cueSpeech: `${leadName} hook. Swing across at chin height.`,
      hintText: `${leadName} hand lateral arc · Key ${leadHookKey}`,
    },
    {
      id: 'rear-hook',
      label: `${rearName} Hook`,
      demoMove: stepToCoachMove('target', { hand: rear, punchType: 'hook' }),
      kind: 'punch',
      hand: rear,
      punchType: 'hook',
      cueSpeech: `${rearName} hook. Keep your elbow up and sweep across.`,
      hintText: `${rearName} hand lateral arc · Key ${rearHookKey}`,
    },
    {
      id: 'lead-upper',
      label: `${leadName} Uppercut`,
      demoMove: stepToCoachMove('target', { hand: lead, punchType: 'uppercut' }),
      kind: 'punch',
      hand: lead,
      punchType: 'uppercut',
      cueSpeech: `${leadName} uppercut. Dip slightly and scoop upward.`,
      hintText: `${leadName} hand rising scoop · Key ${leadUpperKey}`,
    },
    {
      id: 'rear-upper',
      label: `${rearName} Uppercut`,
      demoMove: stepToCoachMove('target', { hand: rear, punchType: 'uppercut' }),
      kind: 'punch',
      hand: rear,
      punchType: 'uppercut',
      cueSpeech: `${rearName} uppercut. Drive upward through the center.`,
      hintText: `${rearName} hand rising scoop · Key ${rearUpperKey}`,
    },
  ];

  const squatsAllowed = options.allowSquats && !options.sitFitMode;
  const slipsAllowed = options.allowSlips && !options.sitFitMode;

  if (squatsAllowed) {
    steps.push({
      id: 'duck',
      label: 'Squat Duck',
      demoMove: 'duck',
      kind: 'dodge',
      obstacleType: 'duck',
      cueSpeech: 'Squat duck. Drop low and keep your guard up.',
      hintText: 'Dip head low · Hold Space or S',
    });
  }

  if (slipsAllowed) {
    const firstSlip: ObstacleType = isSouthpaw ? 'slip-right' : 'slip-left';
    const firstDir = firstSlip === 'slip-left' ? 'Left' : 'Right';
    steps.push({
      id: 'slip',
      label: `Slip ${firstDir}`,
      demoMove: firstSlip,
      kind: 'dodge',
      obstacleType: firstSlip,
      cueSpeech: `Slip ${firstDir.toLowerCase()}. Shift your head off the center line.`,
      hintText: `Lean ${firstDir.toLowerCase()} · Hold ${firstSlip === 'slip-left' ? 'Q' : 'E'}`,
    });
  }

  return steps;
}

/**
 * Classifies a 3D velocity vector into straight / hook / uppercut for Coaching Mode grading.
 */
export function classifyPunchDirection(vx: number, vy: number, vz: number): PunchType {
  const ax = Math.abs(vx);
  const ay = Math.abs(vy);
  const az = Math.abs(vz);

  if (vy > 0.65 && ay >= az * 0.62 && ay >= ax * 0.72) {
    return 'uppercut';
  }
  if (ax >= az * 0.68 && ax > ay * 0.85) {
    return 'hook';
  }
  return 'straight';
}

export function gradeCoachPunch(
  step: CoachDrillStep,
  actualHand: HandSide,
  actualType: PunchType,
  speedMps: number
): GradedAttempt {
  if (step.hand && actualHand !== step.hand) {
    const expected = step.hand === 'left' ? 'LEFT (Cyan)' : 'RIGHT (Orange)';
    return {
      accepted: false,
      grade: 'C',
      speedMps,
      tip: `Wrong hand! Use your ${expected} glove.`,
    };
  }

  const angleMatches = !step.punchType || actualType === step.punchType;

  if (angleMatches && speedMps >= 4.2) {
    return {
      accepted: true,
      grade: 'S',
      speedMps,
      tip: 'Perfect form and snap!',
    };
  }

  if (angleMatches && speedMps >= 2.4) {
    return {
      accepted: true,
      grade: 'A',
      speedMps,
      tip: 'Clean form! Add a little more snap for an S.',
    };
  }

  if (!angleMatches) {
    const formHint =
      step.punchType === 'hook'
        ? 'Nice punch — arc wider sideways for a sharper hook.'
        : step.punchType === 'uppercut'
          ? 'Good energy — scoop upward more vertically.'
          : 'Solid hit — drive straighter forward down the center.';
    return {
      accepted: true,
      grade: speedMps >= 3.8 ? 'A' : 'B',
      speedMps,
      tip: formHint,
    };
  }

  return {
    accepted: true,
    grade: 'B',
    speedMps,
    tip: 'Good technique — snap faster toward the mitt!',
  };
}
