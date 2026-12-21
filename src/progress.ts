import type { SessionStats, WorkoutOptions } from './types';

const PROGRESS_STORAGE_KEY = 'pulse-box-xr:progress:v1';
const OPTIONS_STORAGE_KEY = 'pulse-box-xr:options:v1';

export interface DailyTotals {
  date: string; // YYYY-MM-DD local date
  workouts: number;
  punches: number;
  dodges: number;
  squats: number;
  kcal: number;
}

export interface LifetimeTotals {
  workouts: number;
  punches: number;
  dodges: number;
  squats: number;
  kcal: number;
  totalSeconds: number;
}

export interface StoredProgress {
  stampedDates: string[];
  today: DailyTotals;
  lifetime: LifetimeTotals;
}

export interface DayStamp {
  date: string;
  label: string;
  stamped: boolean;
  isToday: boolean;
}

export interface DailyMission {
  id: 'punches' | 'dodges' | 'kcal';
  label: string;
  current: number;
  target: number;
  done: boolean;
}

export interface ProgressSnapshot {
  streakDays: number;
  last7Days: DayStamp[];
  missions: DailyMission[];
  today: DailyTotals;
  lifetime: LifetimeTotals;
}

export const DEFAULT_WORKOUT_OPTIONS: WorkoutOptions = {
  stanceMode: 'orthodox',
  allowSquats: true,
  allowSlips: true,
  allowBodyShots: true,
  sitFitMode: false,
  voiceCoach: true,
  arenaTheme: 'midnight',
};

function toLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function emptyDaily(dateKey: string): DailyTotals {
  return { date: dateKey, workouts: 0, punches: 0, dodges: 0, squats: 0, kcal: 0 };
}

function emptyProgress(): StoredProgress {
  return {
    stampedDates: [],
    today: emptyDaily(toLocalDateKey()),
    lifetime: { workouts: 0, punches: 0, dodges: 0, squats: 0, kcal: 0, totalSeconds: 0 },
  };
}

export function loadWorkoutOptions(): WorkoutOptions {
  try {
    const raw = window.localStorage.getItem(OPTIONS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WORKOUT_OPTIONS };
    const parsed = JSON.parse(raw) as Partial<WorkoutOptions>;
    return {
      stanceMode:
        parsed.stanceMode === 'southpaw' || parsed.stanceMode === 'auto-switch'
          ? parsed.stanceMode
          : 'orthodox',
      allowSquats: parsed.allowSquats !== false,
      allowSlips: parsed.allowSlips !== false,
      allowBodyShots: parsed.allowBodyShots !== false,
      sitFitMode: Boolean(parsed.sitFitMode),
      voiceCoach: parsed.voiceCoach !== false,
      arenaTheme:
        parsed.arenaTheme === 'rooftop' || parsed.arenaTheme === 'championship'
          ? parsed.arenaTheme
          : 'midnight',
    };
  } catch {
    return { ...DEFAULT_WORKOUT_OPTIONS };
  }
}

export function saveWorkoutOptions(options: WorkoutOptions): void {
  try {
    window.localStorage.setItem(OPTIONS_STORAGE_KEY, JSON.stringify(options));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function loadRawProgress(): StoredProgress {
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw) as Partial<StoredProgress>;
    const todayKey = toLocalDateKey();
    const today =
      parsed.today && parsed.today.date === todayKey ? parsed.today : emptyDaily(todayKey);

    return {
      stampedDates: Array.isArray(parsed.stampedDates) ? parsed.stampedDates : [],
      today: {
        date: todayKey,
        workouts: Number(today.workouts) || 0,
        punches: Number(today.punches) || 0,
        dodges: Number(today.dodges) || 0,
        squats: Number(today.squats) || 0,
        kcal: Number(today.kcal) || 0,
      },
      lifetime: {
        workouts: Number(parsed.lifetime?.workouts) || 0,
        punches: Number(parsed.lifetime?.punches) || 0,
        dodges: Number(parsed.lifetime?.dodges) || 0,
        squats: Number(parsed.lifetime?.squats) || 0,
        kcal: Number(parsed.lifetime?.kcal) || 0,
        totalSeconds: Number(parsed.lifetime?.totalSeconds) || 0,
      },
    };
  } catch {
    return emptyProgress();
  }
}

function saveRawProgress(progress: StoredProgress): void {
  try {
    window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage errors
  }
}

function computeStreak(stampedDates: string[]): number {
  const stampedSet = new Set(stampedDates);
  const cursor = new Date();
  let streak = 0;

  // Allow keeping the streak alive if user hasn't worked out yet today (checked from yesterday)
  if (!stampedSet.has(toLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (stampedSet.has(toLocalDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function buildSnapshot(progress: StoredProgress): ProgressSnapshot {
  const stampedSet = new Set(progress.stampedDates);
  const todayKey = toLocalDateKey();
  const last7Days: DayStamp[] = [];

  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const key = toLocalDateKey(d);
    last7Days.push({
      date: key,
      label: DAY_LABELS[d.getDay()],
      stamped: stampedSet.has(key),
      isToday: key === todayKey,
    });
  }

  const missions: DailyMission[] = [
    {
      id: 'punches',
      label: 'Land 120 punches',
      current: Math.min(progress.today.punches, 120),
      target: 120,
      done: progress.today.punches >= 120,
    },
    {
      id: 'dodges',
      label: 'Clear 8 dodges',
      current: Math.min(progress.today.dodges, 8),
      target: 8,
      done: progress.today.dodges >= 8,
    },
    {
      id: 'kcal',
      label: 'Burn 15 kcal',
      current: Math.min(Math.round(progress.today.kcal), 15),
      target: 15,
      done: progress.today.kcal >= 15,
    },
  ];

  return {
    streakDays: computeStreak(progress.stampedDates),
    last7Days,
    missions,
    today: progress.today,
    lifetime: progress.lifetime,
  };
}

export function getProgressSnapshot(): ProgressSnapshot {
  return buildSnapshot(loadRawProgress());
}

export function recordCompletedWorkout(stats: SessionStats): ProgressSnapshot {
  const progress = loadRawProgress();
  const todayKey = toLocalDateKey();

  if (progress.today.date !== todayKey) {
    progress.today = emptyDaily(todayKey);
  }

  if (stats.targetsHit > 0 || stats.dodgesCleared > 0 || stats.elapsedSeconds >= 10) {
    progress.today.workouts += 1;
    progress.today.punches += stats.targetsHit;
    progress.today.dodges += stats.dodgesCleared;
    progress.today.squats += stats.squatsCount;
    progress.today.kcal += stats.kcalBurned;

    progress.lifetime.workouts += 1;
    progress.lifetime.punches += stats.targetsHit;
    progress.lifetime.dodges += stats.dodgesCleared;
    progress.lifetime.squats += stats.squatsCount;
    progress.lifetime.kcal += stats.kcalBurned;
    progress.lifetime.totalSeconds += Math.round(stats.elapsedSeconds);

    if (!progress.stampedDates.includes(todayKey)) {
      progress.stampedDates.push(todayKey);
      // Keep recent 120 days to keep localStorage tiny
      if (progress.stampedDates.length > 120) {
        progress.stampedDates = progress.stampedDates.slice(-120);
      }
    }

    saveRawProgress(progress);
  }

  return buildSnapshot(progress);
}
