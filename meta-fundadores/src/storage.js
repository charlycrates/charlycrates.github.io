import {
  DEFAULT_CONFIG,
  DEFAULT_FOUNDERS,
  getLocalDateString,
  diffCalendarDays,
} from './metrics.js';

export function createInitialState(now = new Date()) {
  const iso = now.toISOString();
  return {
    config: {
      ...DEFAULT_CONFIG,
      updatedAt: iso,
    },
    founders: DEFAULT_FOUNDERS.map((f) => ({
      ...f,
      updatedAt: iso,
    })),
    history: [],
  };
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') {
    return createInitialState();
  }
  const fallback = createInitialState();
  const config = {
    globalGoal: Math.max(1, Math.floor(Number(raw.config?.globalGoal) || DEFAULT_CONFIG.globalGoal)),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.config?.startDate || ''))
      ? raw.config.startDate
      : DEFAULT_CONFIG.startDate,
    deadlineDate: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.config?.deadlineDate || ''))
      ? raw.config.deadlineDate
      : DEFAULT_CONFIG.deadlineDate,
    updatedAt: raw.config?.updatedAt || fallback.config.updatedAt,
  };

  const rawById = new Map(
    (Array.isArray(raw.founders) ? raw.founders : []).map((f) => [String(f.id), f])
  );
  const founders = DEFAULT_FOUNDERS.map((def) => {
    const found = rawById.get(def.id);
    return {
      id: def.id,
      name: found?.name ? String(found.name) : def.name,
      goal: Math.max(0, Math.floor(Number(found?.goal ?? def.goal) || 0)),
      current: Math.max(0, Math.floor(Number(found?.current ?? 0) || 0)),
      updatedAt: found?.updatedAt || config.updatedAt,
    };
  });

  const history = (Array.isArray(raw.history) ? raw.history : [])
    .filter((entry) => entry && typeof entry === 'object' && entry.founderId)
    .map((entry, idx) => ({
      id: entry.id || `evt-${idx}-${entry.timestamp || Date.now()}`,
      timestamp: entry.timestamp || config.updatedAt,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || ''))
        ? entry.date
        : getLocalDateString(new Date(entry.timestamp || Date.now())),
      founderId: String(entry.founderId),
      founderName: String(entry.founderName || entry.founderId),
      previousValue: Math.max(0, Math.floor(Number(entry.previousValue) || 0)),
      newValue: Math.max(0, Math.floor(Number(entry.newValue) || 0)),
      delta: Math.trunc(Number(entry.delta) || 0),
    }));

  return { config, founders, history };
}

function assertValidIntegerCount(val) {
  if (typeof val !== 'number' || !Number.isFinite(val) || !Number.isInteger(val) || val < 0) {
    throw new Error('Ingresa un número entero válido (0 o mayor, sin negativos).');
  }
}

export function createStorageClient({
  mode = 'local',
  webAppUrl = '',
  localAuthKey = '',
  storage = typeof globalThis !== 'undefined' && globalThis.localStorage
    ? globalThis.localStorage
    : null,
  fetchImpl = typeof globalThis !== 'undefined' && globalThis.fetch
    ? globalThis.fetch.bind(globalThis)
    : null,
  storageKey = 'somosfundadores_kpi_state_v1',
} = {}) {
  const isSheets = mode === 'sheets' && Boolean(webAppUrl);

  function assertLocalKey(key) {
    if (!localAuthKey) return;
    if (String(key || '').trim() !== String(localAuthKey).trim()) {
      const err = new Error('Clave de equipo incorrecta.');
      err.unauthorized = true;
      throw err;
    }
  }

  function readLocalRaw() {
    if (!storage) return createInitialState();
    const raw = storage.getItem(storageKey);
    if (!raw) {
      const initial = createInitialState();
      storage.setItem(storageKey, JSON.stringify(initial));
      return initial;
    }
    try {
      return normalizeState(JSON.parse(raw));
    } catch {
      const initial = createInitialState();
      storage.setItem(storageKey, JSON.stringify(initial));
      return initial;
    }
  }

  function writeLocal(state) {
    if (storage) {
      storage.setItem(storageKey, JSON.stringify(state));
    }
    return state;
  }

  async function sheetsGetState(key) {
    if (!fetchImpl) throw new Error('Fetch no disponible en este entorno.');
    const sep = webAppUrl.includes('?') ? '&' : '?';
    const url = `${webAppUrl}${sep}action=state&key=${encodeURIComponent(String(key || ''))}&t=${Date.now()}`;
    const res = await fetchImpl(url, { method: 'GET', cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Error de red al leer Google Sheets (HTTP ${res.status}).`);
    }
    const data = await res.json();
    if (!data?.ok) {
      const err = new Error(data?.error || 'No autorizado o error leyendo Google Sheets.');
      err.unauthorized = Boolean(data?.unauthorized);
      throw err;
    }
    return normalizeState(data.state);
  }

  async function sheetsPost(action, key, payload) {
    if (!fetchImpl) throw new Error('Fetch no disponible en este entorno.');
    const res = await fetchImpl(webAppUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({ action, key: String(key || ''), payload }),
    });
    if (!res.ok) {
      throw new Error(`Error de red al guardar en Google Sheets (HTTP ${res.status}).`);
    }
    const data = await res.json();
    if (!data?.ok) {
      const err = new Error(data?.error || 'No se pudo guardar en Google Sheets.');
      err.unauthorized = Boolean(data?.unauthorized);
      throw err;
    }
    return normalizeState(data.state);
  }

  async function loadState(key) {
    if (isSheets) {
      return sheetsGetState(key);
    }
    assertLocalKey(key);
    return readLocalRaw();
  }

  async function verifyAccessKey(key) {
    try {
      const state = await loadState(key);
      return { ok: true, state };
    } catch (err) {
      return {
        ok: false,
        unauthorized: Boolean(err?.unauthorized),
        error: err?.message || 'Clave incorrecta.',
      };
    }
  }

  async function updateFounderCount(key, founderId, newCount, now = new Date()) {
    assertValidIntegerCount(newCount);

    if (isSheets) {
      return sheetsPost('updateFounder', key, {
        founderId,
        newValue: newCount,
        clientDate: getLocalDateString(now),
        clientTimestamp: now.toISOString(),
      });
    }

    assertLocalKey(key);
    const state = readLocalRaw();
    const target = state.founders.find((f) => f.id === founderId);
    if (!target) {
      throw new Error(`Fundador no encontrado: ${founderId}`);
    }
    const previousValue = target.current;
    if (previousValue === newCount) {
      return state;
    }

    const iso = now.toISOString();
    const ymd = getLocalDateString(now);
    target.current = newCount;
    target.updatedAt = iso;
    state.config.updatedAt = iso;
    state.history.push({
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: iso,
      date: ymd,
      founderId: target.id,
      founderName: target.name,
      previousValue,
      newValue: newCount,
      delta: newCount - previousValue,
    });

    return writeLocal(state);
  }

  async function updateConfig(key, updates, now = new Date()) {
    const startDate = updates?.startDate || DEFAULT_CONFIG.startDate;
    const deadlineDate = updates?.deadlineDate || DEFAULT_CONFIG.deadlineDate;
    if (diffCalendarDays(startDate, deadlineDate) < 0) {
      throw new Error('La fecha límite debe ser igual o posterior a la fecha de inicio.');
    }

    const founderGoals = updates?.founderGoals || null;
    let computedGlobalGoal = Math.max(1, Math.floor(Number(updates?.globalGoal) || 0));
    if (founderGoals && typeof founderGoals === 'object') {
      const sum = Object.values(founderGoals).reduce(
        (acc, v) => acc + Math.max(0, Math.floor(Number(v) || 0)),
        0
      );
      if (sum <= 0) {
        throw new Error('La suma de las metas individuales debe ser mayor que 0.');
      }
      computedGlobalGoal = sum;
    }

    if (isSheets) {
      return sheetsPost('updateConfig', key, {
        globalGoal: computedGlobalGoal,
        startDate,
        deadlineDate,
        founderGoals,
        clientTimestamp: now.toISOString(),
      });
    }

    assertLocalKey(key);
    const state = readLocalRaw();
    const iso = now.toISOString();
    state.config.globalGoal = computedGlobalGoal;
    state.config.startDate = startDate;
    state.config.deadlineDate = deadlineDate;
    state.config.updatedAt = iso;

    if (founderGoals) {
      for (const founder of state.founders) {
        if (Object.prototype.hasOwnProperty.call(founderGoals, founder.id)) {
          founder.goal = Math.max(0, Math.floor(Number(founderGoals[founder.id]) || 0));
          founder.updatedAt = iso;
        }
      }
    }

    return writeLocal(state);
  }

  function exportStateJson(state) {
    return JSON.stringify(normalizeState(state), null, 2);
  }

  async function importStateJson(key, jsonString) {
    let parsed;
    try {
      parsed = JSON.parse(jsonString);
    } catch {
      throw new Error('El archivo JSON no tiene un formato válido.');
    }
    const normalized = normalizeState(parsed);
    if (isSheets) {
      throw new Error('La importación JSON solo está habilitada en modo local.');
    }
    assertLocalKey(key);
    return writeLocal(normalized);
  }

  async function resetLocalState(key, now = new Date()) {
    if (isSheets) {
      throw new Error('El reinicio local no está disponible en modo Google Sheets.');
    }
    assertLocalKey(key);
    return writeLocal(createInitialState(now));
  }

  return {
    mode: isSheets ? 'sheets' : 'local',
    verifyAccessKey,
    loadState,
    updateFounderCount,
    updateConfig,
    exportStateJson,
    importStateJson,
    resetLocalState,
  };
}
