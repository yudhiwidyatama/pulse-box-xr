import type { DailyChartPoint, StatsChartMode, StatsMetricKey } from './progress';

export interface MetricMeta {
  label: string;
  unit: string;
  color: string;
  colorLight: string;
  colorRgb: string;
  defaultMax: number;
  format: (v: number) => string;
  formatAxis: (v: number) => string;
}

export const METRIC_META: Record<StatsMetricKey, MetricMeta> = {
  kcal: {
    label: 'Calories',
    unit: 'kcal',
    color: '#f97316',
    colorLight: '#fdba74',
    colorRgb: '249, 115, 22',
    defaultMax: 20,
    format: (v) => `${v.toFixed(1)}`,
    formatAxis: (v) => (v % 1 === 0 ? `${v}` : v.toFixed(1)),
  },
  punches: {
    label: 'Punches',
    unit: 'hits',
    color: '#0ea5e9',
    colorLight: '#7dd3fc',
    colorRgb: '14, 165, 233',
    defaultMax: 100,
    format: (v) => `${Math.round(v).toLocaleString()}`,
    formatAxis: (v) => `${Math.round(v)}`,
  },
  avgSpeedMps: {
    label: 'Avg Speed',
    unit: 'm/s',
    color: '#eab308',
    colorLight: '#fde047',
    colorRgb: '234, 179, 8',
    defaultMax: 6,
    format: (v) => `${v.toFixed(1)}`,
    formatAxis: (v) => (v % 1 === 0 ? `${v}` : v.toFixed(1)),
  },
  minutes: {
    label: 'Exercise',
    unit: 'min',
    color: '#10b981',
    colorLight: '#6ee7b7',
    colorRgb: '16, 185, 129',
    defaultMax: 10,
    format: (v) => `${v.toFixed(1)}`,
    formatAxis: (v) => (v % 1 === 0 ? `${v}` : v.toFixed(1)),
  },
};

function computeNiceMax(rawMax: number, defaultMax: number): number {
  if (rawMax <= 0) return defaultMax;
  const target = rawMax * 1.18;
  const roughStep = target / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let niceNorm = 10;
  if (norm <= 1) niceNorm = 1;
  else if (norm <= 2) niceNorm = 2;
  else if (norm <= 2.5) niceNorm = 2.5;
  else if (norm <= 5) niceNorm = 5;
  return +(niceNorm * mag * 4).toFixed(4);
}

/**
 * Computes a Fritsch-Carlson monotone cubic spline SVG path string so
 * curves flow smoothly through daily points without dipping below 0 or overshooting peaks.
 */
function buildMonotonePath(xs: number[], ys: number[]): string {
  const n = xs.length;
  if (n === 0) return '';
  if (n === 1) return `M ${xs[0].toFixed(2)} ${ys[0].toFixed(2)}`;

  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(xs[i + 1] - xs[i]);
    dy.push(ys[i + 1] - ys[i]);
    m.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) * 0.5;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const s = a * a + b * b;
      if (s > 9) {
        const tau = 3 / Math.sqrt(s);
        tangents[i] = tau * a * m[i];
        tangents[i + 1] = tau * b * m[i];
      }
    }
  }

  let d = `M ${xs[0].toFixed(2)} ${ys[0].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i];
    const cp1x = xs[i] + h / 3;
    const cp1y = ys[i] + (tangents[i] * h) / 3;
    const cp2x = xs[i + 1] - h / 3;
    const cp2y = ys[i + 1] - (tangents[i + 1] * h) / 3;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${xs[i + 1].toFixed(2)} ${ys[i + 1].toFixed(2)}`;
  }
  return d;
}

function formatXAxisLabel(point: DailyChartPoint, range: number): string {
  if (point.isToday) return range === 7 ? 'Today' : point.shortDate;
  if (range === 7) return `${point.weekday} ${point.shortDate.split(' ')[1]}`;
  return point.shortDate;
}

export function renderDailyStatsChart(
  container: HTMLElement,
  opts: {
    points: DailyChartPoint[];
    metric: StatsMetricKey;
    mode: StatsChartMode;
    selectedDate: string | null;
    onSelectDate: (date: string) => void;
  }
): void {
  const { points, metric, mode, selectedDate, onSelectDate } = opts;
  const meta = METRIC_META[metric];

  const width = 660;
  const height = 256;
  const pad = { top: 26, right: 76, bottom: 38, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const baselineY = pad.top + plotH;

  const values = points.map((p) => p[metric]);
  const rawMax = Math.max(0, ...values);
  const niceMax = computeNiceMax(rawMax, meta.defaultMax);
  const hasAnyData = rawMax > 0;
  const hasAnyWorkouts = points.some((p) => p.workouts > 0);

  // Weighted average for punch speed; active-day average for cumulative metrics
  let avgValue = 0;
  if (hasAnyData) {
    if (metric === 'avgSpeedMps') {
      const sumS = points.reduce((acc, p) => acc + p.speedSumMps, 0);
      const sumC = points.reduce((acc, p) => acc + p.speedPunchCount, 0);
      avgValue = sumC > 0 ? sumS / sumC : 0;
    } else {
      const active = values.filter((v) => v > 0);
      avgValue = active.length > 0 ? active.reduce((a, b) => a + b, 0) / active.length : 0;
    }
  }

  const slotW = points.length > 0 ? plotW / points.length : plotW;
  const xs = points.map((_, i) => pad.left + slotW * (i + 0.5));
  const ys = values.map((v) => baselineY - (Math.max(0, v) / niceMax) * plotH);

  // Horizontal dashed grid lines + Y-axis labels
  const gridLines: string[] = [];
  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const y = baselineY - frac * plotH;
    const tickVal = frac * niceMax;
    const isBase = i === 0;
    gridLines.push(
      `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}" stroke="${
        isBase ? 'rgba(148,163,184,0.32)' : 'rgba(148,163,184,0.12)'
      }" stroke-width="${isBase ? 1.2 : 1}" ${isBase ? '' : 'stroke-dasharray="3 5"'} />`
    );
    gridLines.push(
      `<text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-family="JetBrains Mono, ui-monospace, monospace" font-size="10.5" font-weight="500">${meta.formatAxis(tickVal)}</text>`
    );
  }

  // Average reference line with badge anchored in dedicated right gutter (zero bar/dot overlap)
  let avgMarkup = '';
  if (hasAnyData && avgValue > 0) {
    const avgY = baselineY - (Math.min(avgValue, niceMax) / niceMax) * plotH;
    const avgLabel = `AVG ${meta.format(avgValue)}`;
    const pillW = 66;
    const pillX = width - pad.right + 6;
    avgMarkup = `
      <g pointer-events="none">
        <line x1="${pad.left}" y1="${avgY.toFixed(1)}" x2="${(width - pad.right + 4).toFixed(1)}" y2="${avgY.toFixed(1)}"
              stroke="${meta.colorLight}" stroke-opacity="0.46" stroke-width="1.2" stroke-dasharray="4 5" />
        <rect x="${pillX.toFixed(1)}" y="${(avgY - 8.5).toFixed(1)}"
              width="${pillW}" height="17" rx="4"
              fill="rgba(15, 23, 42, 0.92)" stroke="rgba(${meta.colorRgb}, 0.52)" stroke-width="1" />
        <text x="${(pillX + pillW / 2).toFixed(1)}" y="${(avgY + 3).toFixed(1)}"
              text-anchor="middle" fill="${meta.colorLight}"
              font-family="JetBrains Mono, ui-monospace, monospace" font-size="8.6" font-weight="700">${avgLabel}</text>
      </g>
    `;
  }

  // X-axis tick labels evenly spaced backward from Today
  const labelStep = points.length <= 7 ? 1 : points.length <= 14 ? 2 : 5;
  const xLabels: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const show = p.isToday || (points.length - 1 - i) % labelStep === 0;
    if (!show) continue;
    // Skip label if it would crowd Today on 14D/30D
    if (!p.isToday && i === points.length - 2 && points.length > 7) continue;
    const isSelected = p.date === selectedDate;
    const labelColor = isSelected || p.isToday ? meta.colorLight : '#94a3b8';
    const weight = isSelected || p.isToday ? 700 : 500;
    xLabels.push(
      `<text x="${xs[i].toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="${labelColor}" font-family="JetBrains Mono, ui-monospace, monospace" font-size="10.2" font-weight="${weight}">${formatXAxisLabel(p, points.length)}</text>`
    );
  }

  // Chart series geometry (Bar vs Line)
  let seriesMarkup = '';
  if (mode === 'bar') {
    const barW = Math.max(7, Math.min(40, slotW * 0.6));
    const rx = Math.max(3, Math.min(6, barW * 0.24));
    const bars: string[] = [];

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const v = values[i];
      const isSelected = p.date === selectedDate;
      const barH = v > 0 ? Math.max(4, baselineY - ys[i]) : 0;
      const x = xs[i] - barW / 2;

      if (isSelected) {
        bars.push(
          `<rect x="${(pad.left + slotW * i + 2).toFixed(1)}" y="${pad.top}" width="${Math.max(4, slotW - 4).toFixed(1)}" height="${plotH}" rx="6" fill="rgba(${meta.colorRgb}, 0.09)" />`
        );
      }

      if (v > 0) {
        const y = baselineY - barH;
        const glowAttr = isSelected ? 'filter="url(#stats-metric-glow)"' : '';
        bars.push(
          `<path d="M ${x.toFixed(1)} ${baselineY} L ${x.toFixed(1)} ${(y + rx).toFixed(1)} Q ${x.toFixed(1)} ${y.toFixed(1)} ${(x + rx).toFixed(1)} ${y.toFixed(1)} L ${(x + barW - rx).toFixed(1)} ${y.toFixed(1)} Q ${(x + barW).toFixed(1)} ${y.toFixed(1)} ${(x + barW).toFixed(1)} ${(y + rx).toFixed(1)} L ${(x + barW).toFixed(1)} ${baselineY} Z" fill="url(#stats-bar-grad)" ${glowAttr} opacity="${isSelected ? 1 : 0.88}" />`
        );
        // Luminous top highlight cap
        bars.push(
          `<rect x="${(x + 1.5).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(3, barW - 3).toFixed(1)}" height="2.4" rx="1.2" fill="${meta.colorLight}" opacity="${isSelected ? 1 : 0.82}" />`
        );
        // Value label for 7D or currently selected day
        if (points.length <= 7 || isSelected) {
          bars.push(
            `<text x="${xs[i].toFixed(1)}" y="${Math.max(14, y - 7).toFixed(1)}" text-anchor="middle" fill="${isSelected ? '#f8fafc' : meta.colorLight}" font-family="JetBrains Mono, ui-monospace, monospace" font-size="${isSelected ? 10.6 : 9.6}" font-weight="700">${meta.format(v)}</text>`
          );
        }
      } else {
        // Subtle muted baseline tick for rest days
        bars.push(
          `<rect x="${(xs[i] - Math.min(8, barW * 0.4)).toFixed(1)}" y="${(baselineY - 2.5).toFixed(1)}" width="${Math.min(16, barW * 0.8).toFixed(1)}" height="2.5" rx="1.25" fill="rgba(148, 163, 184, 0.24)" />`
        );
      }
    }
    seriesMarkup = bars.join('');
  } else {
    // Line chart mode with smooth Fritsch-Carlson monotone spline + area gradient
    const linePath = buildMonotonePath(xs, ys);
    const areaPath =
      xs.length > 0
        ? `${linePath} L ${xs[xs.length - 1].toFixed(2)} ${baselineY.toFixed(2)} L ${xs[0].toFixed(2)} ${baselineY.toFixed(2)} Z`
        : '';

    const nodes: string[] = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const v = values[i];
      const isSelected = p.date === selectedDate;

      if (isSelected) {
        nodes.push(
          `<line x1="${xs[i].toFixed(1)}" y1="${pad.top}" x2="${xs[i].toFixed(1)}" y2="${baselineY}" stroke="rgba(${meta.colorRgb}, 0.45)" stroke-width="1.2" stroke-dasharray="3 4" />`
        );
        nodes.push(
          `<circle cx="${xs[i].toFixed(1)}" cy="${ys[i].toFixed(1)}" r="9" fill="rgba(${meta.colorRgb}, 0.24)" filter="url(#stats-metric-glow)" />`
        );
      }

      if (v > 0 || isSelected) {
        const r = isSelected ? 4.8 : points.length <= 14 ? 3.8 : 2.9;
        nodes.push(
          `<circle cx="${xs[i].toFixed(1)}" cy="${ys[i].toFixed(1)}" r="${r}" fill="${isSelected ? '#f8fafc' : '#0b1220'}" stroke="${isSelected ? meta.colorLight : meta.color}" stroke-width="${isSelected ? 2.4 : 2.1}" />`
        );
      } else {
        nodes.push(
          `<circle cx="${xs[i].toFixed(1)}" cy="${ys[i].toFixed(1)}" r="2" fill="rgba(148,163,184,0.3)" />`
        );
      }

      if ((points.length <= 7 && v > 0) || isSelected) {
        nodes.push(
          `<text x="${xs[i].toFixed(1)}" y="${Math.max(14, ys[i] - 11).toFixed(1)}" text-anchor="middle" fill="${isSelected ? '#f8fafc' : meta.colorLight}" font-family="JetBrains Mono, ui-monospace, monospace" font-size="${isSelected ? 10.6 : 9.5}" font-weight="700">${meta.format(v)}</text>`
        );
      }
    }

    seriesMarkup = `
      <path d="${areaPath}" fill="url(#stats-area-grad)" />
      <path d="${linePath}" fill="none" stroke="${meta.color}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" filter="url(#stats-metric-glow)" />
      ${nodes.join('')}
    `;
  }

  // Empty state pill overlay centered inside the plot area
  const plotCenterX = pad.left + plotW / 2;
  const emptyText = hasAnyWorkouts
    ? `Finish a new round to chart daily ${meta.label.toLowerCase()}`
    : 'No workouts in this period yet — finish a round to plot your progress';
  const emptyPillW = hasAnyWorkouts ? 330 : 412;
  const emptyOverlay = hasAnyData
    ? ''
    : `
      <g pointer-events="none">
        <rect x="${(plotCenterX - emptyPillW / 2).toFixed(1)}" y="${pad.top + plotH / 2 - 19}" width="${emptyPillW}" height="36" rx="18"
              fill="rgba(15, 23, 42, 0.88)" stroke="rgba(148, 163, 184, 0.28)" stroke-width="1" />
        <text x="${plotCenterX.toFixed(1)}" y="${pad.top + plotH / 2 + 3}" text-anchor="middle"
              fill="#cbd5e1" font-family="Inter, system-ui, sans-serif" font-size="11.5" font-weight="500">
          ${emptyText}
        </text>
      </g>
    `;

  // Full-height transparent hit columns for effortless hover & click selection
  const hitColumns = points
    .map(
      (p, i) =>
        `<rect class="chart-hit-col" data-date="${p.date}" x="${(pad.left + slotW * i).toFixed(1)}" y="${pad.top - 8}" width="${slotW.toFixed(1)}" height="${plotH + 38}" fill="transparent" style="cursor:pointer" />`
    )
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" class="stats-svg" role="img" aria-label="${meta.label} per day ${mode} chart">
      <defs>
        <linearGradient id="stats-bar-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${meta.colorLight}" stop-opacity="0.96" />
          <stop offset="18%" stop-color="${meta.color}" stop-opacity="0.92" />
          <stop offset="100%" stop-color="${meta.color}" stop-opacity="0.22" />
        </linearGradient>
        <linearGradient id="stats-area-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${meta.color}" stop-opacity="0.34" />
          <stop offset="100%" stop-color="${meta.color}" stop-opacity="0" />
        </linearGradient>
        <filter id="stats-metric-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      ${gridLines.join('')}
      ${avgMarkup}
      ${seriesMarkup}
      ${xLabels.join('')}
      ${emptyOverlay}
      ${hitColumns}
    </svg>
  `;

  const hitCols = container.querySelectorAll<SVGRectElement>('.chart-hit-col');
  hitCols.forEach((col) => {
    const date = col.dataset.date;
    if (!date) return;
    col.addEventListener('click', () => onSelectDate(date));
    col.addEventListener('mouseenter', () => {
      if (date !== selectedDate) onSelectDate(date);
    });
  });
}
