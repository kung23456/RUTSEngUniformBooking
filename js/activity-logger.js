/**
 * Website Activity Logfile Engine
 * บันทึกกิจกรรมทุกการเลือกและการใช้งานบนเว็บไซต์เป็น Logfile (.log / CSV / Google Sheet)
 */

(() => {
  'use strict';

  const ACTIVITY_STORAGE_KEY = 'eng_gear_activity_logs_v1';
  const SESSION_STORAGE_KEY = 'eng_gear_session_id_v1';
  const MAX_LOCAL_LOGS = 1000;
  const FLUSH_DELAY_MS = 3500;

  let pendingQueue = [];
  let flushTimer = null;

  function getSessionId() {
    try {
      let sid = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!sid) {
        sid = `SES-${Math.floor(100000 + Math.random() * 900000)}`;
        sessionStorage.setItem(SESSION_STORAGE_KEY, sid);
      }
      return sid;
    } catch {
      return 'SES-LOCAL';
    }
  }

  function loadLogs() {
    try {
      const raw = localStorage.getItem(ACTIVITY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLogs(logs) {
    try {
      localStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify((logs || []).slice(0, MAX_LOCAL_LOGS)));
    } catch {
      // Ignore storage quota errors
    }
  }

  function formatTimestamp(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function flush(useKeepalive = false) {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (pendingQueue.length === 0) return;

    const batch = pendingQueue.splice(0, 100);
    if (typeof window !== 'undefined' && window.EngSheetsSync && window.EngSheetsSync.isConfigured()) {
      window.EngSheetsSync.logActivities(batch, useKeepalive).catch(() => {});
    }
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => flush(false), FLUSH_DELAY_MS);
  }

  function log(event, category, detail, immediate = false) {
    const now = new Date();
    const lang = document.documentElement?.lang === 'en' ? 'en' : 'th';
    const theme = document.documentElement?.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';

    const entry = {
      logId: `ACT-${now.getTime().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
      timestamp: formatTimestamp(now),
      sessionId: getSessionId(),
      event: String(event || 'action'),
      category: String(category || 'general'),
      detail: String(detail || ''),
      lang,
      theme
    };

    const logs = loadLogs();
    logs.unshift(entry);
    saveLogs(logs);

    pendingQueue.push(entry);
    if (immediate || pendingQueue.length >= 10) {
      flush(false);
    } else {
      scheduleFlush();
    }

    return entry;
  }

  function formatLogfileText(logsInput) {
    const list = Array.isArray(logsInput) ? logsInput : loadLogs();
    const nowStr = formatTimestamp(new Date());
    const header = [
      '# ============================================================================',
      '# RUTS ENG Uniform PRE-ORDER - Website Activity Logfile',
      '# Faculty of Engineering, RUTS, Mueang District, Songkhla',
      `# Exported: ${nowStr} | Total Entries: ${list.length}`,
      '# Format: [Timestamp] [SessionID] [Lang|Theme] [Category/Event] Detail',
      '# ============================================================================'
    ];

    const lines = list
      .slice()
      .reverse()
      .map(
        (l) =>
          `[${l.timestamp}] [${l.sessionId}] [${String(l.lang || 'th').toUpperCase()}|${l.theme || 'light'}] [${l.category}/${l.event}] ${l.detail}`
      );

    return [...header, ...lines].join('\n') + '\n';
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush(true);
    });
    window.addEventListener('pagehide', () => flush(true));
  }

  window.EngActivityLog = {
    log,
    getLogs: loadLogs,
    setLogs: saveLogs,
    clearLogs: () => saveLogs([]),
    formatLogfileText,
    flush,
    getSessionId
  };
})();
