const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function formatShortDateEs(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return String(ymd || '');
  const day = Number(m[3]);
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${day} ${MONTHS_ES[monthIdx]}`;
}

export function renderProgressChartSvg({ series, accentHex = '#22c55e', goal = 100 }) {
  const width = 720;
  const height = 260;
  const padLeft = 46;
  const padRight = 22;
  const padTop = 20;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const dates = Array.isArray(series?.dates) ? series.dates : [];
  const idealPoints = Array.isArray(series?.idealPoints) ? series.idealPoints : [];
  const actualPoints = Array.isArray(series?.actualPoints) ? series.actualPoints : [];
  const totalCount = Math.max(1, dates.length);
  const maxY = Math.max(1, Number(series?.maxY) || Number(goal) || 1);

  const xForIndex = (idx) => {
    if (totalCount <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (totalCount - 1)) * plotW;
  };
  const yForValue = (val) => {
    const ratio = Math.max(0, Math.min(1, Number(val || 0) / maxY));
    return padTop + plotH - ratio * plotH;
  };

  // Horizontal grid lines (4 intervals)
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const gridSvg = yTicks
    .map((frac) => {
      const val = Math.round(maxY * frac);
      const y = yForValue(val).toFixed(1);
      return `
        <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="rgba(148,163,184,0.14)" stroke-width="1" />
        <text x="${padLeft - 10}" y="${Number(y) + 4}" text-anchor="end" fill="#94a3b8" font-size="11" font-family="inherit">${val}</text>
      `;
    })
    .join('');

  // X axis date labels (up to 5 evenly spaced)
  const xTickIndices = new Set([0, totalCount - 1]);
  if (totalCount > 4) {
    xTickIndices.add(Math.floor((totalCount - 1) * 0.25));
    xTickIndices.add(Math.floor((totalCount - 1) * 0.5));
    xTickIndices.add(Math.floor((totalCount - 1) * 0.75));
  } else if (totalCount > 2) {
    xTickIndices.add(Math.floor((totalCount - 1) * 0.5));
  }

  const xLabelsSvg = [...xTickIndices]
    .sort((a, b) => a - b)
    .map((idx) => {
      const x = xForIndex(idx).toFixed(1);
      const label = formatShortDateEs(dates[idx]);
      return `<text x="${x}" y="${height - 12}" text-anchor="middle" fill="#94a3b8" font-size="11" font-family="inherit">${label}</text>`;
    })
    .join('');

  // Ideal dotted line path
  const idealCoords = idealPoints.map((p) => `${xForIndex(p.index).toFixed(1)},${yForValue(p.value).toFixed(1)}`);
  const idealPath = idealCoords.length > 1
    ? `<path d="M ${idealCoords.join(' L ')}" fill="none" stroke="rgba(148,163,184,0.55)" stroke-width="2" stroke-dasharray="6 5" />`
    : idealCoords.length === 1
      ? `<line x1="${padLeft}" y1="${yForValue(idealPoints[0].value).toFixed(1)}" x2="${width - padRight}" y2="${yForValue(idealPoints[0].value).toFixed(1)}" stroke="rgba(148,163,184,0.55)" stroke-width="2" stroke-dasharray="6 5" />`
      : '';

  // Actual path + area
  let actualPath = '';
  let actualArea = '';
  if (actualPoints.length > 1) {
    const coords = actualPoints.map((p) => `${xForIndex(p.index).toFixed(1)},${yForValue(p.value).toFixed(1)}`);
    const firstX = xForIndex(actualPoints[0].index).toFixed(1);
    const lastX = xForIndex(actualPoints[actualPoints.length - 1].index).toFixed(1);
    const baseY = (padTop + plotH).toFixed(1);
    actualArea = `<path d="M ${firstX},${baseY} L ${coords.join(' L ')} L ${lastX},${baseY} Z" fill="url(#actualAreaGrad)" />`;
    actualPath = `<path d="M ${coords.join(' L ')}" fill="none" stroke="${accentHex}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`;
  } else if (actualPoints.length === 1) {
    const p = actualPoints[0];
    const x = xForIndex(p.index).toFixed(1);
    const y = yForValue(p.value).toFixed(1);
    actualPath = `<circle cx="${x}" cy="${y}" r="5.5" fill="${accentHex}" stroke="#090d16" stroke-width="2" />`;
  }

  // Interactive markers (sample if dense, always keep first, last, and change days)
  const markersSvg = actualPoints
    .filter((p, idx, arr) => {
      if (arr.length <= 20) return true;
      if (idx === 0 || idx === arr.length - 1) return true;
      if (arr[idx - 1] && arr[idx - 1].value !== p.value) return true;
      return idx % Math.ceil(arr.length / 15) === 0;
    })
    .map((p) => {
      const x = xForIndex(p.index).toFixed(1);
      const y = yForValue(p.value).toFixed(1);
      const idealVal = idealPoints[p.index]?.value ?? 0;
      const isLast = p.index === actualPoints[actualPoints.length - 1]?.index;
      return `
        <g class="chart-point" data-date="${p.date}" data-value="${p.value}" data-ideal="${idealVal}">
          <circle cx="${x}" cy="${y}" r="11" fill="transparent" />
          <circle class="chart-dot" cx="${x}" cy="${y}" r="${isLast ? 5 : 3.5}" fill="${accentHex}" stroke="#090d16" stroke-width="2" />
        </g>
      `;
    })
    .join('');

  // Goal reference label at top right
  const goalY = yForValue(goal).toFixed(1);
  const goalMarker = goal > 0
    ? `<line x1="${padLeft}" y1="${goalY}" x2="${width - padRight}" y2="${goalY}" stroke="rgba(16,185,129,0.22)" stroke-width="1" stroke-dasharray="2 4" />`
    : '';

  return `<svg viewBox="0 0 ${width} ${height}" class="progress-svg" role="img" aria-label="Gráfico de avance real versus ritmo ideal">
    <defs>
      <linearGradient id="actualAreaGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${accentHex}" stop-opacity="0.28" />
        <stop offset="100%" stop-color="${accentHex}" stop-opacity="0.01" />
      </linearGradient>
    </defs>
    ${gridSvg}
    ${goalMarker}
    ${xLabelsSvg}
    ${idealPath}
    ${actualArea}
    ${actualPath}
    ${markersSvg}
  </svg>`;
}
