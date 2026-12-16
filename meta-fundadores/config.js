// Configuración pública del dashboard (NO colocar contraseñas ni secretos aquí)
export const APP_CONFIG = {
  mode: 'sheets', // 'local' para pruebas en PC | 'sheets' para Google Sheets en Fase 2
  webAppUrl: 'https://script.google.com/macros/s/AKfycbwkkggtdEBv2N3x97JFDFIAiQ5diccQ74Piwfu9SYqpm_M9XNi3VO9NR32nz3bK_k__/exec',
  pollIntervalMs: 6000,
  storageKey: 'somosfundadores_kpi_state_v1',
  sessionStorageKey: 'somosfundadores_kpi_access_key_v1',
};
