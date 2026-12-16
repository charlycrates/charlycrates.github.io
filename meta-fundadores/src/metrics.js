export const DEFAULT_CONFIG = Object.freeze({
  globalGoal: 100,
  startDate: '2026-12-16',
  deadlineDate: '2027-02-28',
});

export const DEFAULT_FOUNDERS = Object.freeze([
  { id: 'camila', name: 'Camila', goal: 20, current: 0 },
  { id: 'sergio', name: 'Sergio', goal: 20, current: 0 },
  { id: 'diego', name: 'Diego', goal: 20, current: 0 },
  { id: 'david', name: 'David', goal: 20, current: 0 },
  { id: 'charly', name: 'Charly', goal: 20, current: 0 },
]);

const MS_PER_DAY = 86_400_000;

export function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseYmdUtcMs(ymd) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!match) {
    throw new Error(`Fecha inválida (esperado YYYY-MM-DD): ${ymd}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

function formatUtcMsToYmd(ms) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function diffCalendarDays(startYmd, endYmd) {
  const startMs = parseYmdUtcMs(startYmd);
  const endMs = parseYmdUtcMs(endYmd);
  return Math.round((endMs - startMs) / MS_PER_DAY);
}

export function computeTimeWindow(startDate, deadlineDate, todayDate = getLocalDateString()) {
  const rawSpan = diffCalendarDays(startDate, deadlineDate);
  const totalDays = Math.max(1, rawSpan + 1);
  const diffFromStart = diffCalendarDays(startDate, todayDate);
  const diffToDeadline = diffCalendarDays(todayDate, deadlineDate);

  const hasStarted = diffFromStart >= 0;
  const isExpired = diffToDeadline < 0;

  let elapsedDays = 0;
  if (hasStarted) {
    elapsedDays = Math.min(totalDays, Math.max(1, diffFromStart + 1));
  }

  let remainingDays = 0;
  if (!isExpired) {
    remainingDays = Math.min(totalDays, Math.max(1, diffToDeadline + 1));
  }

  return {
    startDate,
    deadlineDate,
    todayDate,
    totalDays,
    elapsedDays,
    remainingDays,
    hasStarted,
    isExpired,
  };
}

export function distributeGoalEvenly(globalGoal, founderIds, rng = Math.random) {
  const total = Math.max(0, Math.floor(Number(globalGoal) || 0));
  if (!Array.isArray(founderIds) || founderIds.length === 0) {
    return {};
  }
  const count = founderIds.length;
  const base = Math.floor(total / count);
  const remainder = total % count;

  const result = {};
  for (const id of founderIds) {
    result[id] = base;
  }

  if (remainder > 0) {
    const shuffled = [...founderIds];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const r = Math.min(0.999999, Math.max(0, Number(rng())));
      const j = Math.floor(r * (i + 1));
      const tmp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = tmp;
    }
    for (let k = 0; k < remainder; k += 1) {
      result[shuffled[k]] += 1;
    }
  }

  return result;
}

const COLOR_STOPS = [
  { ratio: 0.70, rgb: [16, 185, 129] },  // #10B981 emerald
  { ratio: 1.00, rgb: [34, 197, 94] },   // #22C55E green
  { ratio: 1.12, rgb: [132, 204, 22] },  // #84CC16 lime
  { ratio: 1.25, rgb: [234, 179, 8] },   // #EAB308 yellow
  { ratio: 1.42, rgb: [245, 158, 11] },  // #F59E0B amber
  { ratio: 1.60, rgb: [249, 115, 22] },  // #F97316 orange
  { ratio: 1.90, rgb: [239, 68, 68] },   // #EF4444 red
  { ratio: 2.20, rgb: [220, 38, 38] },   // #DC2626 deep red
];

function rgbToHex([r, g, b]) {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function interpolateRgb(ratio) {
  if (!Number.isFinite(ratio) || ratio >= COLOR_STOPS[COLOR_STOPS.length - 1].ratio) {
    return COLOR_STOPS[COLOR_STOPS.length - 1].rgb;
  }
  if (ratio <= COLOR_STOPS[0].ratio) {
    return COLOR_STOPS[0].rgb;
  }
  for (let i = 0; i < COLOR_STOPS.length - 1; i += 1) {
    const a = COLOR_STOPS[i];
    const b = COLOR_STOPS[i + 1];
    if (ratio >= a.ratio && ratio <= b.ratio) {
      const t = (ratio - a.ratio) / (b.ratio - a.ratio);
      return [
        a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t,
        a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t,
        a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t,
      ];
    }
  }
  return COLOR_STOPS[COLOR_STOPS.length - 1].rgb;
}

export function getPaceStatus(paceRatio, isComplete = false, isExpired = false) {
  if (isComplete) {
    const rgb = [16, 185, 129];
    return {
      hex: rgbToHex(rgb),
      glowRgba: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.22)`,
      label: 'Meta cumplida',
      urgencyPct: 0,
    };
  }

  if (isExpired || !Number.isFinite(paceRatio)) {
    const rgb = [220, 38, 38];
    return {
      hex: rgbToHex(rgb),
      glowRgba: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.28)`,
      label: 'Plazo vencido',
      urgencyPct: 100,
    };
  }

  const rgb = interpolateRgb(paceRatio);
  const clampedForPct = Math.max(0.7, Math.min(2.2, paceRatio));
  const urgencyPct = Math.round(((clampedForPct - 0.7) / (2.2 - 0.7)) * 100);

  let label = 'En ritmo';
  if (paceRatio < 0.92) {
    label = 'Adelantado';
  } else if (paceRatio <= 1.0) {
    label = 'En ritmo';
  } else if (paceRatio <= 1.25) {
    label = 'Ajustar paso';
  } else if (paceRatio <= 1.6) {
    label = 'Acelerar';
  } else if (paceRatio <= 2.2) {
    label = 'Urgencia alta';
  } else {
    label = 'Urgencia crítica';
  }

  return {
    hex: rgbToHex(rgb),
    glowRgba: `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, 0.24)`,
    label,
    urgencyPct,
  };
}

export function computeEntityMetrics({ goal, current, timeWindow }) {
  const safeGoal = Math.max(0, Math.floor(Number(goal) || 0));
  const safeCurrent = Math.max(0, Math.floor(Number(current) || 0));

  const remainingCount = Math.max(0, safeGoal - safeCurrent);
  const surplusCount = Math.max(0, safeCurrent - safeGoal);
  const isComplete = safeGoal === 0 || remainingCount === 0;

  const rawPct = safeGoal > 0 ? (safeCurrent / safeGoal) * 100 : 100;
  const completedPct = Math.min(100, rawPct);
  const remainingPct = safeGoal > 0 ? (remainingCount / safeGoal) * 100 : 0;

  const idealDailyRate = safeGoal / timeWindow.totalDays;
  const actualDailyRate = timeWindow.elapsedDays > 0 ? safeCurrent / timeWindow.elapsedDays : 0;

  let requiredDailyRate = 0;
  if (!isComplete) {
    requiredDailyRate =
      timeWindow.remainingDays > 0 ? remainingCount / timeWindow.remainingDays : Infinity;
  }

  let paceRatio = 0;
  if (!isComplete) {
    if (!Number.isFinite(requiredDailyRate)) {
      paceRatio = Infinity;
    } else if (idealDailyRate > 0) {
      paceRatio = requiredDailyRate / idealDailyRate;
    }
  }

  const paceStatus = getPaceStatus(paceRatio, isComplete, timeWindow.isExpired && !isComplete);

  return {
    goal: safeGoal,
    current: safeCurrent,
    remainingCount,
    surplusCount,
    isComplete,
    completedPct,
    rawPct,
    remainingPct,
    idealDailyRate,
    actualDailyRate,
    requiredDailyRate,
    paceRatio,
    paceStatus,
  };
}

export function computeDashboardMetrics(state, todayDate = getLocalDateString()) {
  const config = state?.config || DEFAULT_CONFIG;
  const founders = Array.isArray(state?.founders) ? state.founders : DEFAULT_FOUNDERS;
  const timeWindow = computeTimeWindow(config.startDate, config.deadlineDate, todayDate);

  const founderMetrics = founders.map((founder) => ({
    ...founder,
    ...computeEntityMetrics({
      goal: founder.goal,
      current: founder.current,
      timeWindow,
    }),
  }));

  const totalCurrent = founderMetrics.reduce((sum, f) => sum + f.current, 0);
  const sumFounderGoals = founderMetrics.reduce((sum, f) => sum + f.goal, 0);
  const effectiveGlobalGoal =
    Number.isFinite(Number(config.globalGoal)) && Number(config.globalGoal) > 0
      ? Math.floor(Number(config.globalGoal))
      : sumFounderGoals;

  const global = computeEntityMetrics({
    goal: effectiveGlobalGoal,
    current: totalCurrent,
    timeWindow,
  });

  return {
    timeWindow,
    global,
    founders: founderMetrics,
  };
}

export function buildDailySeries({
  startDate,
  deadlineDate,
  todayDate = getLocalDateString(),
  goal,
  history = [],
  founderId = null,
}) {
  const startMs = parseYmdUtcMs(startDate);
  const endMs = parseYmdUtcMs(deadlineDate);
  const totalDays = Math.max(1, Math.round((endMs - startMs) / MS_PER_DAY) + 1);
  const safeGoal = Math.max(0, Number(goal) || 0);

  const dates = [];
  const idealPoints = [];
  for (let i = 0; i < totalDays; i += 1) {
    const ymd = formatUtcMsToYmd(startMs + i * MS_PER_DAY);
    dates.push(ymd);
    const idealVal = ((i + 1) / totalDays) * safeGoal;
    idealPoints.push({ date: ymd, index: i, value: Number(idealVal.toFixed(2)) });
  }

  const filtered = (Array.isArray(history) ? history : []).filter((entry) =>
    founderId ? entry.founderId === founderId : true
  );

  // Sum deltas per calendar day; events before startDate accumulate into day 0.
  const deltaByDate = new Map();
  let preStartTotal = 0;
  for (const entry of filtered) {
    const delta = Number(entry.delta);
    if (!Number.isFinite(delta)) continue;
    const entryDate = String(entry.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) continue;
    if (entryDate < startDate) {
      preStartTotal += delta;
    } else {
      deltaByDate.set(entryDate, (deltaByDate.get(entryDate) || 0) + delta);
    }
  }

  const cutoffDate = todayDate > deadlineDate ? deadlineDate : todayDate;
  const actualPoints = [];
  let running = Math.max(0, preStartTotal);

  if (cutoffDate >= startDate) {
    for (let i = 0; i < dates.length; i += 1) {
      const ymd = dates[i];
      if (ymd > cutoffDate) break;
      running = Math.max(0, running + (deltaByDate.get(ymd) || 0));
      actualPoints.push({ date: ymd, index: i, value: running });
    }
  }

  const maxActual = actualPoints.reduce((m, p) => Math.max(m, p.value), 0);
  const maxY = Math.max(safeGoal, maxActual, 1);

  return {
    dates,
    idealPoints,
    actualPoints,
    maxY,
  };
}
