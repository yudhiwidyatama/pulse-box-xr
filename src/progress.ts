import type { SessionStats, WorkoutOptions } from './types';

const PROGRESS_STORAGE_KEY = 'pulse-box-xr:progress:v1';
const OPTIONS_STORAGE_KEY = 'pulse-box-xr:options:v1';
const MAX_HISTORY_DAYS = 120;

export type StatsMetricKey = 'kcal' | 'punches' | 'avgSpeedMps' | 'minutes';
export type StatsRangeDays = 7 | 14 | 30;
export type StatsChartMode = 'bar' | 'line';

export interface DailyTotals {
  date: string; // YYYY-MM-DD local date
  workouts: number;
  punches: number;
  dodges: number;
  squats: number;
  kcal: number;
  totalSeconds: number;
  speedSumMps: number;
  speedPunchCount: number;
  peakSpeedMps: number;
}

export interface LifetimeTotals {
  workouts: number;
  punches: number;
  dodges: number;
  squats: number;
  kcal: number;
  totalSeconds: number;
  speedSumMps: number;
  speedPunchCount: number;
  peakSpeedMps: number;
}

export interface DailyChartPoint {
  date: string; // YYYY-MM-DD
  shortDate: string; // e.g. "Dec 22"
  weekday: string; // e.g. "Tue"
  kcal: number;
  punches: number;
  avgSpeedMps: number;
  peakSpeedMps: number;
  minutes: number;
  workouts: number;
  speedSumMps: number;
  speedPunchCount: number;
  isToday: boolean;
}

export interface StoredProgress {
  stampedDates: string[];
  today: DailyTotals;
  lifetime: LifetimeTotals;
  dailyHistory: Record<string, DailyTotals>;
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
  dailyHistory: Record<string, DailyTotals>;
}

export const DEFAULT_WORKOUT_OPTIONS: WorkoutOptions = {
  stanceMode: 'orthodox',
  allowSquats: true,
  allowSlips: true,
  allowBodyShots: true,
  sitFitMode: false,
  voiceCoach: true,
  voiceEngine: 'sampled',
  musicEngine: 'tone',
  arenaTheme: 'midnight',
};

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function emptyDaily(dateKey: string): DailyTotals {
  return {
    date: dateKey,
    workouts: 0,
    punches: 0,
    dodges: 0,
    squats: 0,
    kcal: 0,
    totalSeconds: 0,
    speedSumMps: 0,
    speedPunchCount: 0,
    peakSpeedMps: 0,
  };
}

function sanitizeDaily(dateKey: string, raw?: Partial<DailyTotals> | null): DailyTotals {
  return {
    date: dateKey,
    workouts: Number(raw?.workouts) || 0,
    punches: Number(raw?.punches) || 0,
    dodges: Number(raw?.dodges) || 0,
    squats: Number(raw?.squats) || 0,
    kcal: Number(raw?.kcal) || 0,
    totalSeconds: Number(raw?.totalSeconds) || 0,
    speedSumMps: Number(raw?.speedSumMps) || 0,
    speedPunchCount: Number(raw?.speedPunchCount) || 0,
    peakSpeedMps: Number(raw?.peakSpeedMps) || 0,
  };
}

function emptyLifetime(): LifetimeTotals {
  return {
    workouts: 0,
    punches: 0,
    dodges: 0,
    squats: 0,
    kcal: 0,
    totalSeconds: 0,
    speedSumMps: 0,
    speedPunchCount: 0,
    peakSpeedMps: 0,
  };
}

function emptyProgress(): StoredProgress {
  const todayKey = toLocalDateKey();
  return {
    stampedDates: [],
    today: emptyDaily(todayKey),
    lifetime: emptyLifetime(),
    dailyHistory: {},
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
      voiceEngine: parsed.voiceEngine === 'browser' ? 'browser' : 'sampled',
      musicEngine: parsed.musicEngine === 'classic' ? 'classic' : 'tone',
      arenaTheme:
        parsed.arenaTheme === 'rooftop' ||
        parsed.arenaTheme === 'championship' ||
        parsed.arenaTheme === 'rift'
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

    const dailyHistory: Record<string, DailyTotals> = {};
    if (parsed.dailyHistory && typeof parsed.dailyHistory === 'object') {
      for (const [key, entry] of Object.entries(parsed.dailyHistory)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(key) && entry && typeof entry === 'object') {
          dailyHistory[key] = sanitizeDaily(key, entry);
        }
      }
    }

    // Backfill legacy `today` record if `dailyHistory` was absent or missing that date
    if (parsed.today && typeof parsed.today.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.today.date)) {
      const legacy = sanitizeDaily(parsed.today.date, parsed.today);
      const lifetimeWorkouts = Number(parsed.lifetime?.workouts) || 0;
      const lifetimeSeconds = Number(parsed.lifetime?.totalSeconds) || 0;
      if (legacy.totalSeconds === 0 && lifetimeSeconds > 0 && legacy.workouts > 0 && legacy.workouts === lifetimeWorkouts) {
        legacy.totalSeconds = lifetimeSeconds;
      }
      const hasActivity =
        legacy.workouts > 0 || legacy.punches > 0 || legacy.kcal > 0 || legacy.dodges > 0;
      if (hasActivity && !dailyHistory[parsed.today.date]) {
        dailyHistory[parsed.today.date] = legacy;
      }
    }

    const today = dailyHistory[todayKey]
      ? { ...dailyHistory[todayKey] }
      : parsed.today && parsed.today.date === todayKey
        ? sanitizeDaily(todayKey, parsed.today)
        : emptyDaily(todayKey);

    return {
      stampedDates: Array.isArray(parsed.stampedDates) ? parsed.stampedDates : [],
      today,
      lifetime: {
        workouts: Number(parsed.lifetime?.workouts) || 0,
        punches: Number(parsed.lifetime?.punches) || 0,
        dodges: Number(parsed.lifetime?.dodges) || 0,
        squats: Number(parsed.lifetime?.squats) || 0,
        kcal: Number(parsed.lifetime?.kcal) || 0,
        totalSeconds: Number(parsed.lifetime?.totalSeconds) || 0,
        speedSumMps: Number(parsed.lifetime?.speedSumMps) || 0,
        speedPunchCount: Number(parsed.lifetime?.speedPunchCount) || 0,
        peakSpeedMps: Number(parsed.lifetime?.peakSpeedMps) || 0,
      },
      dailyHistory,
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
    dailyHistory: progress.dailyHistory,
  };
}

export function buildDailySeries(
  dailyHistory: Record<string, DailyTotals>,
  days: StatsRangeDays
): DailyChartPoint[] {
  const todayKey = toLocalDateKey();
  const series: DailyChartPoint[] = [];

  for (let offset = days - 1; offset >= 0; offset--) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const key = toLocalDateKey(d);
    const entry = dailyHistory[key] ?? emptyDaily(key);
    const avgSpeedMps =
      entry.speedPunchCount > 0 ? entry.speedSumMps / entry.speedPunchCount : 0;

    series.push({
      date: key,
      shortDate: `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`,
      weekday: WEEKDAY_NAMES[d.getDay()],
      kcal: entry.kcal,
      punches: entry.punches,
      avgSpeedMps,
      peakSpeedMps: entry.peakSpeedMps,
      minutes: +(entry.totalSeconds / 60).toFixed(2),
      workouts: entry.workouts,
      speedSumMps: entry.speedSumMps,
      speedPunchCount: entry.speedPunchCount,
      isToday: key === todayKey,
    });
  }

  return series;
}

export function getProgressSnapshot(): ProgressSnapshot {
  return buildSnapshot(loadRawProgress());
}

export function recordCompletedWorkout(stats: SessionStats): ProgressSnapshot {
  const progress = loadRawProgress();
  const todayKey = toLocalDateKey();

  if (progress.today.date !== todayKey) {
    progress.today = progress.dailyHistory[todayKey]
      ? { ...progress.dailyHistory[todayKey] }
      : emptyDaily(todayKey);
  }

  if (stats.targetsHit > 0 || stats.dodgesCleared > 0 || stats.elapsedSeconds >= 10) {
    const elapsedSec = Math.max(1, Math.round(stats.elapsedSeconds));

    progress.today.workouts += 1;
    progress.today.punches += stats.targetsHit;
    progress.today.dodges += stats.dodgesCleared;
    progress.today.squats += stats.squatsCount;
    progress.today.kcal += stats.kcalBurned;
    progress.today.totalSeconds += elapsedSec;
    progress.today.speedSumMps += stats.speedSumMps;
    progress.today.speedPunchCount += stats.targetsHit;
    progress.today.peakSpeedMps = Math.max(progress.today.peakSpeedMps, stats.peakSpeedMps);

    progress.dailyHistory[todayKey] = { ...progress.today };
    const sortedKeys = Object.keys(progress.dailyHistory).sort();
    if (sortedKeys.length > MAX_HISTORY_DAYS) {
      const toDrop = sortedKeys.slice(0, sortedKeys.length - MAX_HISTORY_DAYS);
      for (const oldKey of toDrop) {
        delete progress.dailyHistory[oldKey];
      }
    }

    progress.lifetime.workouts += 1;
    progress.lifetime.punches += stats.targetsHit;
    progress.lifetime.dodges += stats.dodgesCleared;
    progress.lifetime.squats += stats.squatsCount;
    progress.lifetime.kcal += stats.kcalBurned;
    progress.lifetime.totalSeconds += elapsedSec;
    progress.lifetime.speedSumMps += stats.speedSumMps;
    progress.lifetime.speedPunchCount += stats.targetsHit;
    progress.lifetime.peakSpeedMps = Math.max(progress.lifetime.peakSpeedMps, stats.peakSpeedMps);

    if (!progress.stampedDates.includes(todayKey)) {
      progress.stampedDates.push(todayKey);
      if (progress.stampedDates.length > MAX_HISTORY_DAYS) {
        progress.stampedDates = progress.stampedDates.slice(-MAX_HISTORY_DAYS);
      }
    }

    saveRawProgress(progress);
  }

  return buildSnapshot(progress);
}
