import { APP_CONFIG } from '../config.js';
import {
  getLocalDateString,
  computeDashboardMetrics,
  computeTimeWindow,
  distributeGoalEvenly,
  buildDailySeries,
} from './metrics.js';
import { createStorageClient } from './storage.js';
import { renderProgressChartSvg, formatShortDateEs } from './chart.js';

const MONTHS_FULL_ES = [
  'ene', 'feb', 'mar', 'abr', 'may', 'jun',
  'jul', 'ago', 'sep', 'oct', 'nov', 'dic',
];

function formatDateLongEs(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return String(ymd || '');
  return `${Number(m[3])} ${MONTHS_FULL_ES[Number(m[2]) - 1]} ${m[1]}`;
}

function formatNum(value, decimals = 2) {
  if (!Number.isFinite(value)) return '∞';
  return Number(value).toLocaleString('es-CL', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatTimestampEs(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_FULL_ES[d.getMonth()];
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mon} · ${hh}:${mm}`;
}

const localAuthKey =
  typeof window !== 'undefined' && typeof window.__LOCAL_AUTH_KEY__ === 'string'
    ? window.__LOCAL_AUTH_KEY__
    : '';

const storageClient = createStorageClient({
  mode: APP_CONFIG.mode,
  webAppUrl: APP_CONFIG.webAppUrl,
  localAuthKey,
  storageKey: APP_CONFIG.storageKey,
});

const uiState = {
  accessKey: '',
  data: null,
  sortMode: 'team', // 'team' | 'ranking'
  chartFilter: 'all', // 'all' | founderId
  lastSyncAt: null,
  isEditingInput: false,
  pollTimer: null,
  syncClockTimer: null,
  pendingSaves: new Set(),
};

const els = {
  gate: document.getElementById('access-gate'),
  gateForm: document.getElementById('gate-form'),
  gatePassword: document.getElementById('gate-password'),
  togglePassword: document.getElementById('toggle-password'),
  gateError: document.getElementById('gate-error'),
  gateSubmit: document.getElementById('gate-submit'),

  appShell: document.getElementById('app-shell'),
  modeBadge: document.getElementById('mode-badge'),
  syncStatus: document.getElementById('sync-status'),
  btnInstallPwa: document.getElementById('btn-install-pwa'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnSettings: document.getElementById('btn-settings'),
  btnLogout: document.getElementById('btn-logout'),

  errorBanner: document.getElementById('error-banner'),
  errorBannerText: document.getElementById('error-banner-text'),
  errorBannerClose: document.getElementById('error-banner-close'),

  heroCard: document.getElementById('global-hero'),
  heroGoal: document.getElementById('hero-goal'),
  heroPaceBadge: document.getElementById('hero-pace-badge'),
  heroDeadline: document.getElementById('hero-deadline'),
  heroDaysMeta: document.getElementById('hero-days-meta'),
  heroCurrent: document.getElementById('hero-current'),
  heroOfGoal: document.getElementById('hero-of-goal'),
  heroCompletedPct: document.getElementById('hero-completed-pct'),
  heroRemainingCount: document.getElementById('hero-remaining-count'),
  heroRemainingUnit: document.getElementById('hero-remaining-unit'),
  heroRemainingPct: document.getElementById('hero-remaining-pct'),
  heroActualRate: document.getElementById('hero-actual-rate'),
  heroIdealRate: document.getElementById('hero-ideal-rate'),
  heroRequiredRate: document.getElementById('hero-required-rate'),
  heroPressureHint: document.getElementById('hero-pressure-hint'),
  heroBarPct: document.getElementById('hero-bar-pct'),
  heroProgressFill: document.getElementById('hero-progress-fill'),
  heroThermometerLabel: document.getElementById('hero-thermometer-label'),
  heroThermometerMarker: document.getElementById('hero-thermometer-marker'),

  foundersGrid: document.getElementById('founders-grid'),
  sortButtons: document.querySelectorAll('[data-sort]'),

  chartSubtitle: document.getElementById('chart-subtitle'),
  legendActualDot: document.getElementById('legend-actual-dot'),
  chartFilters: document.getElementById('chart-filters'),
  chartContainer: document.getElementById('chart-container'),
  chartTooltip: document.getElementById('chart-tooltip'),

  historyCount: document.getElementById('history-count'),
  historyList: document.getElementById('history-list'),

  modal: document.getElementById('settings-modal'),
  modalClose: document.getElementById('modal-close'),
  modalCancel: document.getElementById('modal-cancel'),
  settingsForm: document.getElementById('settings-form'),
  cfgGlobalGoal: document.getElementById('cfg-global-goal'),
  btnSplitRandom: document.getElementById('btn-split-random'),
  splitPreviewHint: document.getElementById('split-preview-hint'),
  cfgGoalsSum: document.getElementById('cfg-goals-sum'),
  cfgFoundersList: document.getElementById('cfg-founders-list'),
  cfgStartDate: document.getElementById('cfg-start-date'),
  cfgDeadlineDate: document.getElementById('cfg-deadline-date'),
  cfgDaysPreview: document.getElementById('cfg-days-preview'),
  cfgError: document.getElementById('cfg-error'),
  localTools: document.getElementById('local-tools'),
  btnExportJson: document.getElementById('btn-export-json'),
  inputImportJson: document.getElementById('input-import-json'),
  btnResetLocal: document.getElementById('btn-reset-local'),
};

function showError(message) {
  els.errorBannerText.textContent = message;
  els.errorBanner.hidden = false;
}

function clearError() {
  els.errorBanner.hidden = true;
}

function updateSyncLabel() {
  if (!uiState.lastSyncAt) {
    els.syncStatus.textContent = 'Sin sincronizar';
    return;
  }
  const secs = Math.max(0, Math.floor((Date.now() - uiState.lastSyncAt.getTime()) / 1000));
  if (secs < 3) {
    els.syncStatus.textContent = 'Sincronizado ahora';
  } else if (secs < 60) {
    els.syncStatus.textContent = `Sincronizado hace ${secs} s`;
  } else {
    const mins = Math.floor(secs / 60);
    els.syncStatus.textContent = `Sincronizado hace ${mins} min`;
  }
}

function renderGlobalHero(metrics) {
  const { global: g, timeWindow: tw } = metrics;
  const accent = g.paceStatus.hex;
  const glow = g.paceStatus.glowRgba;

  els.heroCard.style.setProperty('--hero-accent', accent);
  els.heroCard.style.setProperty('--hero-glow', glow);

  els.heroGoal.textContent = String(g.goal);
  els.heroPaceBadge.textContent = g.paceStatus.label;
  els.heroPaceBadge.style.color = accent;
  els.heroPaceBadge.style.borderColor = accent;
  els.heroPaceBadge.style.backgroundColor = glow;

  els.heroDeadline.textContent = formatDateLongEs(tw.deadlineDate);
  els.heroDaysMeta.innerHTML = tw.isExpired
    ? `<span class="lbl-full">Plazo cerrado · ${tw.totalDays} días totales</span><span class="lbl-short">Cerrado</span>`
    : `<span class="lbl-full">${tw.remainingDays} ${tw.remainingDays === 1 ? 'día restante' : 'días restantes'} · Día ${Math.max(1, tw.elapsedDays)} de ${tw.totalDays}</span><span class="lbl-short">${tw.remainingDays}d · Día ${Math.max(1, tw.elapsedDays)}/${tw.totalDays}</span>`;

  els.heroCurrent.textContent = String(g.current);
  els.heroOfGoal.textContent = `/ ${g.goal}`;
  els.heroCompletedPct.innerHTML = `<span class="lbl-full">${formatNum(g.rawPct, 1)} % completado</span><span class="lbl-short">${formatNum(g.rawPct, 1)} %</span>`;

  if (g.surplusCount > 0) {
    els.heroRemainingCount.textContent = `+${g.surplusCount}`;
    els.heroRemainingUnit.textContent = 'sobre la meta';
    els.heroRemainingPct.innerHTML = `<span class="lbl-full">0,0 % restante · Objetivo superado</span><span class="lbl-short">Superada</span>`;
  } else {
    els.heroRemainingCount.textContent = String(g.remainingCount);
    els.heroRemainingUnit.textContent = g.remainingCount === 1 ? 'miembro' : 'miembros';
    els.heroRemainingPct.innerHTML = `<span class="lbl-full">${formatNum(g.remainingPct, 1)} % restante</span><span class="lbl-short">${formatNum(g.remainingPct, 1)} %</span>`;
  }

  els.heroActualRate.textContent = formatNum(g.actualDailyRate, 2);
  els.heroIdealRate.innerHTML = `<span class="lbl-full">Plan ideal: ${formatNum(g.idealDailyRate, 2)} pers./día</span><span class="lbl-short">Ideal ${formatNum(g.idealDailyRate, 2)}</span>`;

  els.heroRequiredRate.textContent = Number.isFinite(g.requiredDailyRate)
    ? formatNum(g.requiredDailyRate, 2)
    : 'Vencido';
  els.heroRequiredRate.style.color = accent;

  if (g.isComplete) {
    els.heroPressureHint.innerHTML = `<span class="lbl-full">Meta alcanzada</span><span class="lbl-short">Lograda</span>`;
  } else if (!Number.isFinite(g.paceRatio)) {
    els.heroPressureHint.innerHTML = `<span class="lbl-full">Fecha límite superada</span><span class="lbl-short">Vencido</span>`;
  } else {
    els.heroPressureHint.innerHTML = `<span class="lbl-full">Presión vs. plan ideal: ${formatNum(g.paceRatio, 2)}×</span><span class="lbl-short">${formatNum(g.paceRatio, 2)}× plan</span>`;
  }

  els.heroBarPct.textContent = `${formatNum(g.rawPct, 1)} %`;
  els.heroProgressFill.style.width = `${Math.min(100, g.completedPct).toFixed(1)}%`;
  els.heroProgressFill.style.backgroundColor = accent;

  els.heroThermometerLabel.textContent = g.paceStatus.label;
  els.heroThermometerLabel.style.color = accent;
  els.heroThermometerMarker.style.left = `${Math.max(2, Math.min(98, g.paceStatus.urgencyPct))}%`;
}

function renderFounderCards(metrics) {
  const list = [...metrics.founders];
  if (uiState.sortMode === 'ranking') {
    list.sort((a, b) => {
      if (b.rawPct !== a.rawPct) return b.rawPct - a.rawPct;
      return b.current - a.current;
    });
  }

  els.foundersGrid.innerHTML = list
    .map((f, idx) => {
      const accent = f.paceStatus.hex;
      const glow = f.paceStatus.glowRgba;
      const rankHtml =
        uiState.sortMode === 'ranking' ? `<span class="rank-pill">#${idx + 1}</span>` : '';
      const remainingText =
        f.surplusCount > 0
          ? `+${f.surplusCount} extra (0,0 % falta)`
          : `Faltan ${f.remainingCount} (${formatNum(f.remainingPct, 1)} %)`;
      const remainingShort =
        f.surplusCount > 0
          ? `+${f.surplusCount} sobre meta`
          : `Faltan ${f.remainingCount} (${Math.round(f.remainingPct)}%)`;
      const reqRateText = Number.isFinite(f.requiredDailyRate)
        ? `${formatNum(f.requiredDailyRate, 2)} /día`
        : 'Vencido';
      const reqRateShort = Number.isFinite(f.requiredDailyRate)
        ? `${formatNum(f.requiredDailyRate, 2)}/d`
        : 'Venc.';
      const thermoPos = Math.max(3, Math.min(97, f.paceStatus.urgencyPct));

      return `
        <article class="founder-card" data-founder-id="${f.id}" style="--card-accent:${accent};--card-glow:${glow}">
          <div class="founder-main">
            <div class="founder-head">
              <div>
                <div class="founder-name-wrap">
                  ${rankHtml}
                  <h3 class="founder-name">${f.name}</h3>
                  <span class="founder-mobile-ratio kpi-num">${f.current}/${f.goal}</span>
                </div>
                <span class="founder-goal-tag">Meta: ${f.goal} miembros</span>
              </div>
              <span class="founder-status-pill">${f.paceStatus.label}</span>
            </div>

            <div class="founder-mobile-meta">
              <span>${remainingShort}</span>
              <span class="mobile-rate-chip">${formatNum(f.actualDailyRate, 2)}→<strong style="color:${accent}">${reqRateShort}</strong></span>
            </div>

            <div class="founder-progress-wrap">
              <div class="mini-progress-row">
                <span>${remainingText}</span>
                <strong class="kpi-num">${f.current}/${f.goal}</strong>
              </div>
              <div class="mini-track">
                <div class="mini-fill" style="width:${Math.min(100, f.completedPct).toFixed(1)}%"></div>
              </div>
            </div>

            <div class="founder-metrics-row">
              <div class="mini-metric">
                <span>Ritmo real</span>
                <strong>${formatNum(f.actualDailyRate, 2)} /día</strong>
              </div>
              <div class="mini-metric mini-metric-accent">
                <span>Necesario hoy</span>
                <strong style="color:${accent}">${reqRateText}</strong>
              </div>
            </div>

            <div class="mini-thermo" title="Urgencia de ritmo: ${f.paceStatus.label}">
              <div class="mini-thermo-dot" style="left:${thermoPos}%"></div>
            </div>
          </div>

          <div class="counter-box">
            <div class="counter-caption">
              <span>Miembros traídos</span>
              <span>${formatNum(f.rawPct, 1)} %</span>
            </div>
            <div class="counter-controls">
              <button
                type="button"
                class="step-btn step-minus"
                data-action="dec"
                data-founder-id="${f.id}"
                aria-label="Restar 1 a ${f.name}"
                ${f.current <= 0 ? 'disabled' : ''}
              >−</button>
              <input
                type="number"
                min="0"
                step="1"
                inputmode="numeric"
                class="founder-count-input"
                data-founder-id="${f.id}"
                value="${f.current}"
                aria-label="Miembros traídos por ${f.name}"
              />
              <button
                type="button"
                class="step-btn step-plus"
                data-action="inc"
                data-founder-id="${f.id}"
                aria-label="Sumar 1 a ${f.name}"
              >+</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderChartSection(metrics) {
  const { config, history } = uiState.data;
  const today = getLocalDateString();

  const chips = [
    { id: 'all', label: `Equipo (${metrics.global.goal})` },
    ...metrics.founders.map((f) => ({ id: f.id, label: f.name })),
  ];

  els.chartFilters.innerHTML = chips
    .map(
      (c) => `
        <button
          type="button"
          class="chip ${uiState.chartFilter === c.id ? 'active' : ''}"
          data-chart-filter="${c.id}"
          role="tab"
          aria-selected="${uiState.chartFilter === c.id}"
        >${c.label}</button>
      `
    )
    .join('');

  let selectedGoal = metrics.global.goal;
  let accentHex = metrics.global.paceStatus.hex;
  let founderId = null;
  let subtitle = 'Evolución acumulada del equipo completo';

  if (uiState.chartFilter !== 'all') {
    const found = metrics.founders.find((f) => f.id === uiState.chartFilter);
    if (found) {
      selectedGoal = found.goal;
      accentHex = found.paceStatus.hex;
      founderId = found.id;
      subtitle = `Evolución acumulada de ${found.name} (meta: ${found.goal})`;
    }
  }

  els.chartSubtitle.textContent = subtitle;
  els.legendActualDot.style.backgroundColor = accentHex;

  const series = buildDailySeries({
    startDate: config.startDate,
    deadlineDate: config.deadlineDate,
    todayDate: today,
    goal: selectedGoal,
    history,
    founderId,
  });

  els.chartContainer.innerHTML = renderProgressChartSvg({
    series,
    accentHex,
    goal: selectedGoal,
  });
  els.chartTooltip.hidden = true;
}

function renderHistoryFeed() {
  const history = [...(uiState.data?.history || [])].reverse();
  els.historyCount.textContent = `${history.length} ${history.length === 1 ? 'movimiento registrado' : 'movimientos registrados'}`;

  if (history.length === 0) {
    els.historyList.innerHTML =
      '<li class="history-empty">Aún no hay movimientos. Usa <strong>+1</strong> o escribe un número en cualquier tarjeta para comenzar a medir el ritmo real.</li>';
    return;
  }

  els.historyList.innerHTML = history
    .slice(0, 40)
    .map((entry) => {
      const isPos = entry.delta >= 0;
      const sign = isPos ? `+${entry.delta}` : String(entry.delta);
      return `
        <li class="history-item">
          <div class="history-main">
            <strong>${entry.founderName}</strong>
            <span class="history-meta">${formatTimestampEs(entry.timestamp)}</span>
          </div>
          <div class="history-right">
            <span class="history-delta ${isPos ? 'pos' : 'neg'}">${sign}</span>
            <span class="history-transition">${entry.previousValue} → ${entry.newValue}</span>
          </div>
        </li>
      `;
    })
    .join('');
}

function renderAll() {
  if (!uiState.data) return;
  const today = getLocalDateString();
  const metrics = computeDashboardMetrics(uiState.data, today);
  renderGlobalHero(metrics);
  renderFounderCards(metrics);
  renderChartSection(metrics);
  renderHistoryFeed();
  updateSyncLabel();
}

async function applyFounderChange(founderId, newValue) {
  if (!uiState.data) return;
  const parsed = Number(newValue);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
    showError('Ingresa un número entero de 0 o mayor.');
    renderAll();
    return;
  }

  const target = uiState.data.founders.find((f) => f.id === founderId);
  if (!target || target.current === parsed) {
    renderAll();
    return;
  }

  const snapshot = structuredClone(uiState.data);
  const now = new Date();

  // Optimistic update for instant 0ms response
  const previousValue = target.current;
  target.current = parsed;
  target.updatedAt = now.toISOString();
  uiState.data.history.push({
    id: `opt-${Date.now()}`,
    timestamp: now.toISOString(),
    date: getLocalDateString(now),
    founderId: target.id,
    founderName: target.name,
    previousValue,
    newValue: parsed,
    delta: parsed - previousValue,
  });
  clearError();
  renderAll();

  uiState.pendingSaves.add(founderId);
  try {
    const fresh = await storageClient.updateFounderCount(uiState.accessKey, founderId, parsed, now);
    uiState.data = fresh;
    uiState.lastSyncAt = new Date();
    renderAll();
  } catch (err) {
    uiState.data = snapshot;
    renderAll();
    showError(err?.message || 'No se pudo guardar el cambio. Se restauró el valor anterior.');
    if (err?.unauthorized) {
      logout();
    }
  } finally {
    uiState.pendingSaves.delete(founderId);
  }
}

async function refreshFromStorage(silent = false) {
  if (!uiState.accessKey) return;
  if (uiState.isEditingInput || uiState.pendingSaves.size > 0) return;

  try {
    const fresh = await storageClient.loadState(uiState.accessKey);
    uiState.data = fresh;
    uiState.lastSyncAt = new Date();
    if (!silent) clearError();
    renderAll();
  } catch (err) {
    if (!silent) {
      showError(err?.message || 'Error al sincronizar los datos.');
    }
    if (err?.unauthorized) {
      logout();
    }
  }
}

function startPolling() {
  stopPolling();
  uiState.syncClockTimer = window.setInterval(updateSyncLabel, 1000);
  if (storageClient.mode === 'sheets') {
    uiState.pollTimer = window.setInterval(() => {
      if (!document.hidden) {
        refreshFromStorage(true);
      }
    }, APP_CONFIG.pollIntervalMs || 6000);
  }
}

function stopPolling() {
  if (uiState.pollTimer) {
    window.clearInterval(uiState.pollTimer);
    uiState.pollTimer = null;
  }
  if (uiState.syncClockTimer) {
    window.clearInterval(uiState.syncClockTimer);
    uiState.syncClockTimer = null;
  }
}

function enterDashboard(key, state) {
  uiState.accessKey = key;
  uiState.data = state;
  uiState.lastSyncAt = new Date();
  try {
    window.localStorage.setItem(APP_CONFIG.sessionStorageKey, key);
  } catch {
    // ignore storage errors
  }

  els.modeBadge.textContent =
    storageClient.mode === 'sheets' ? 'Google Sheets · Tiempo real' : 'Modo local (PC)';
  els.localTools.hidden = storageClient.mode !== 'local';

  els.gate.hidden = true;
  els.appShell.hidden = false;
  clearError();
  renderAll();
  startPolling();
}

function logout() {
  stopPolling();
  uiState.accessKey = '';
  uiState.data = null;
  try {
    window.localStorage.removeItem(APP_CONFIG.sessionStorageKey);
  } catch {
    // ignore
  }
  els.appShell.hidden = true;
  els.gate.hidden = false;
  els.gatePassword.value = '';
  els.gateError.hidden = true;
  els.gatePassword.focus();
}

/* ---------- Settings Modal ---------- */
function updateModalSumAndDays() {
  const inputs = els.cfgFoundersList.querySelectorAll('input[data-cfg-founder]');
  let sum = 0;
  inputs.forEach((inp) => {
    sum += Math.max(0, Math.floor(Number(inp.value) || 0));
  });
  els.cfgGoalsSum.textContent = `Suma: ${sum}`;
  els.cfgGlobalGoal.value = String(sum);

  const s = els.cfgStartDate.value;
  const d = els.cfgDeadlineDate.value;
  if (s && d) {
    try {
      const tw = computeTimeWindow(s, d, getLocalDateString());
      if (d < s) {
        els.cfgDaysPreview.textContent = 'La fecha límite debe ser posterior o igual a la de inicio.';
      } else {
        els.cfgDaysPreview.textContent = `Duración total: ${tw.totalDays} días inclusivos`;
      }
    } catch {
      els.cfgDaysPreview.textContent = '';
    }
  }
}

function openSettingsModal() {
  if (!uiState.data) return;
  els.cfgError.hidden = true;
  els.cfgGlobalGoal.value = String(uiState.data.config.globalGoal);
  els.cfgStartDate.value = uiState.data.config.startDate;
  els.cfgDeadlineDate.value = uiState.data.config.deadlineDate;
  els.splitPreviewHint.textContent =
    'Al repartir, cualquier sobrante (+1) se asigna al azar entre los 5 fundadores.';

  els.cfgFoundersList.innerHTML = uiState.data.founders
    .map(
      (f) => `
        <div class="cfg-founder-cell">
          <label for="cfg-f-${f.id}">${f.name}</label>
          <input
            id="cfg-f-${f.id}"
            type="number"
            min="0"
            step="1"
            data-cfg-founder="${f.id}"
            value="${f.goal}"
            required
          />
        </div>
      `
    )
    .join('');

  updateModalSumAndDays();
  els.modal.hidden = false;
}

function closeSettingsModal() {
  els.modal.hidden = true;
}

/* ---------- Event Listeners ---------- */
els.togglePassword.addEventListener('click', () => {
  const isPwd = els.gatePassword.type === 'password';
  els.gatePassword.type = isPwd ? 'text' : 'password';
  els.togglePassword.textContent = isPwd ? 'Ocultar' : 'Ver';
});

els.gateForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = els.gatePassword.value.trim();
  if (!key) return;

  els.gateError.hidden = true;
  els.gateSubmit.disabled = true;
  els.gateSubmit.textContent = 'Verificando...';

  const result = await storageClient.verifyAccessKey(key);
  els.gateSubmit.disabled = false;
  els.gateSubmit.textContent = 'Entrar al tablero';

  if (!result.ok) {
    els.gateError.textContent = result.error || 'Clave incorrecta.';
    els.gateError.hidden = false;
    els.gatePassword.select();
    return;
  }

  enterDashboard(key, result.state);
});

els.btnLogout.addEventListener('click', logout);
els.btnRefresh.addEventListener('click', () => refreshFromStorage(false));
els.errorBannerClose.addEventListener('click', clearError);

els.sortButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    uiState.sortMode = btn.dataset.sort;
    els.sortButtons.forEach((b) => b.classList.toggle('active', b === btn));
    renderAll();
  });
});

// Delegated founder card actions (+1, -1, direct input edit)
els.foundersGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn || !uiState.data) return;
  const founderId = btn.dataset.founderId;
  const founder = uiState.data.founders.find((f) => f.id === founderId);
  if (!founder) return;

  const delta = btn.dataset.action === 'inc' ? 1 : -1;
  const nextVal = Math.max(0, founder.current + delta);
  applyFounderChange(founderId, nextVal);
});

els.foundersGrid.addEventListener('focusin', (e) => {
  if (e.target.classList.contains('founder-count-input')) {
    uiState.isEditingInput = true;
    e.target.select();
  }
});

els.foundersGrid.addEventListener('focusout', (e) => {
  if (e.target.classList.contains('founder-count-input')) {
    uiState.isEditingInput = false;
    const founderId = e.target.dataset.founderId;
    const raw = e.target.value.trim();
    if (raw === '') {
      renderAll();
      return;
    }
    applyFounderChange(founderId, Number(raw));
  }
});

els.foundersGrid.addEventListener('keydown', (e) => {
  if (e.target.classList.contains('founder-count-input') && e.key === 'Enter') {
    e.target.blur();
  }
});

// Chart filters & interactive tooltip
els.chartFilters.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-chart-filter]');
  if (!btn) return;
  uiState.chartFilter = btn.dataset.chartFilter;
  renderAll();
});

els.chartContainer.addEventListener('mousemove', (e) => {
  const pt = e.target.closest('.chart-point');
  if (!pt) {
    els.chartTooltip.hidden = true;
    return;
  }
  const dateStr = formatShortDateEs(pt.dataset.date);
  const val = pt.dataset.value;
  const ideal = formatNum(Number(pt.dataset.ideal), 1);

  els.chartTooltip.innerHTML = `<strong>${dateStr}</strong><br/>Real: <strong>${val}</strong> · Ideal: ${ideal}`;
  els.chartTooltip.hidden = false;

  const stageRect = els.chartContainer.getBoundingClientRect();
  const x = e.clientX - stageRect.left + 12;
  const y = e.clientY - stageRect.top - 48;
  els.chartTooltip.style.left = `${Math.max(8, Math.min(stageRect.width - 170, x))}px`;
  els.chartTooltip.style.top = `${Math.max(4, y)}px`;
});

els.chartContainer.addEventListener('mouseleave', () => {
  els.chartTooltip.hidden = true;
});

// Settings modal events
els.btnSettings.addEventListener('click', openSettingsModal);
els.modalClose.addEventListener('click', closeSettingsModal);
els.modalCancel.addEventListener('click', closeSettingsModal);
els.modal.addEventListener('click', (e) => {
  if (e.target === els.modal) closeSettingsModal();
});

els.btnSplitRandom.addEventListener('click', () => {
  if (!uiState.data) return;
  const goal = Math.max(1, Math.floor(Number(els.cfgGlobalGoal.value) || 0));
  const ids = uiState.data.founders.map((f) => f.id);
  const distributed = distributeGoalEvenly(goal, ids);
  const base = Math.floor(goal / ids.length);
  const luckyNames = [];

  for (const f of uiState.data.founders) {
    const inp = els.cfgFoundersList.querySelector(`input[data-cfg-founder="${f.id}"]`);
    if (inp) {
      inp.value = String(distributed[f.id]);
    }
    if (distributed[f.id] > base) {
      luckyNames.push(f.name);
    }
  }

  updateModalSumAndDays();
  if (luckyNames.length > 0) {
    els.splitPreviewHint.textContent = `Reparto aplicado (${base} c/u +1 al azar para: ${luckyNames.join(', ')}).`;
  } else {
    els.splitPreviewHint.textContent = `Reparto exacto aplicado: ${base} miembros para cada fundador.`;
  }
});

els.cfgFoundersList.addEventListener('input', updateModalSumAndDays);
els.cfgStartDate.addEventListener('change', updateModalSumAndDays);
els.cfgDeadlineDate.addEventListener('change', updateModalSumAndDays);

els.settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.cfgError.hidden = true;

  const founderGoals = {};
  const inputs = els.cfgFoundersList.querySelectorAll('input[data-cfg-founder]');
  inputs.forEach((inp) => {
    founderGoals[inp.dataset.cfgFounder] = Math.max(0, Math.floor(Number(inp.value) || 0));
  });

  try {
    const updated = await storageClient.updateConfig(uiState.accessKey, {
      globalGoal: Number(els.cfgGlobalGoal.value),
      startDate: els.cfgStartDate.value,
      deadlineDate: els.cfgDeadlineDate.value,
      founderGoals,
    });
    uiState.data = updated;
    uiState.lastSyncAt = new Date();
    closeSettingsModal();
    renderAll();
  } catch (err) {
    els.cfgError.textContent = err?.message || 'No se pudo guardar la configuración.';
    els.cfgError.hidden = false;
  }
});

// Local backup tools
els.btnExportJson.addEventListener('click', () => {
  if (!uiState.data) return;
  const json = storageClient.exportStateJson(uiState.data);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `somosfundadores-kpi-${getLocalDateString()}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

els.inputImportJson.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const restored = await storageClient.importStateJson(uiState.accessKey, text);
    uiState.data = restored;
    uiState.lastSyncAt = new Date();
    closeSettingsModal();
    renderAll();
  } catch (err) {
    els.cfgError.textContent = err?.message || 'Error al importar JSON.';
    els.cfgError.hidden = false;
  } finally {
    els.inputImportJson.value = '';
  }
});

els.btnResetLocal.addEventListener('click', async () => {
  const ok = window.confirm('¿Seguro que deseas reiniciar todos los contadores y el historial local en 0?');
  if (!ok) return;
  try {
    const reset = await storageClient.resetLocalState(uiState.accessKey);
    uiState.data = reset;
    uiState.lastSyncAt = new Date();
    closeSettingsModal();
    renderAll();
  } catch (err) {
    els.cfgError.textContent = err?.message || 'No se pudo reiniciar.';
    els.cfgError.hidden = false;
  }
});

// PWA Service Worker & Install Prompt
let deferredInstallPrompt = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (els.btnInstallPwa) {
    els.btnInstallPwa.hidden = false;
  }
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (els.btnInstallPwa) {
    els.btnInstallPwa.hidden = true;
  }
});

if (els.btnInstallPwa) {
  els.btnInstallPwa.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try {
      await deferredInstallPrompt.userChoice;
    } catch {
      // ignore
    }
    deferredInstallPrompt = null;
    els.btnInstallPwa.hidden = true;
  });
}

// Auto-login if session key is already saved in this browser
(async function bootstrap() {
  let savedKey = '';
  try {
    savedKey = window.localStorage.getItem(APP_CONFIG.sessionStorageKey) || '';
  } catch {
    savedKey = '';
  }

  if (savedKey) {
    const check = await storageClient.verifyAccessKey(savedKey);
    if (check.ok) {
      enterDashboard(savedKey, check.state);
      return;
    }
  }
  els.gate.hidden = false;
  els.appShell.hidden = true;
})();
