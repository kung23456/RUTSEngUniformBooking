/**
 * Google Sheets Web App Client (via Google Apps Script)
 * เชื่อมต่อระบบหลังบ้านอย่างปลอดภัย (Server Time + Admin Session Token)
 */

(() => {
  'use strict';

  const SHEET_URL_STORAGE_KEY = 'eng_gear_gsheet_url_v1';
  const REQUEST_TIMEOUT_MS = 15000;

  function getAppsScriptUrl() {
    try {
      const saved = localStorage.getItem(SHEET_URL_STORAGE_KEY);
      if (saved && saved.trim()) return saved.trim();
    } catch {
      // Ignore storage errors
    }
    return (typeof GOOGLE_SHEET_CONFIG !== 'undefined' && GOOGLE_SHEET_CONFIG.defaultAppsScriptUrl) || '';
  }

  function setAppsScriptUrl(url) {
    try {
      const clean = String(url || '').trim();
      if (clean) {
        localStorage.setItem(SHEET_URL_STORAGE_KEY, clean);
      } else {
        localStorage.removeItem(SHEET_URL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function isConfigured() {
    const url = getAppsScriptUrl();
    return /^https:\/\/script\.google\.com\/(?:a\/macros\/[^/]+\/|macros\/)s\/.+\/exec(?:\?.*)?$/i.test(url);
  }

  async function requestWithTimeout(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchServerTime() {
    const url = getAppsScriptUrl();
    if (!isConfigured()) return { ok: false, skipped: true };
    const sep = url.includes('?') ? '&' : '?';
    return requestWithTimeout(`${url}${sep}action=serverTime`, { method: 'GET', cache: 'no-store' });
  }

  async function pingAndSetup(adminToken = '') {
    const url = getAppsScriptUrl();
    if (!url) return { ok: false, error: 'Missing Web App URL' };
    const sep = url.includes('?') ? '&' : '?';
    const tokenPart = adminToken ? `&adminToken=${encodeURIComponent(adminToken)}` : '';
    return requestWithTimeout(`${url}${sep}action=ping${tokenPart}`, { method: 'GET', cache: 'no-store' });
  }

  async function fetchOrders(adminToken) {
    const url = getAppsScriptUrl();
    if (!isConfigured() || !adminToken) return { ok: false, unauthorized: true };
    const sep = url.includes('?') ? '&' : '?';
    return requestWithTimeout(`${url}${sep}action=list&adminToken=${encodeURIComponent(adminToken)}`, { method: 'GET', cache: 'no-store' });
  }

  async function trackOrder(query) {
    const url = getAppsScriptUrl();
    if (!isConfigured()) return { ok: false, skipped: true };
    const sep = url.includes('?') ? '&' : '?';
    return requestWithTimeout(`${url}${sep}action=track&query=${encodeURIComponent(query)}`, { method: 'GET', cache: 'no-store' });
  }

  async function checkSlipHash(hash, transRef = '') {
    const url = getAppsScriptUrl();
    if (!isConfigured() || (!hash && !transRef)) return { ok: false, skipped: true };
    const sep = url.includes('?') ? '&' : '?';
    const refPart = transRef ? `&ref=${encodeURIComponent(transRef)}` : '';
    return requestWithTimeout(`${url}${sep}action=checkSlip&hash=${encodeURIComponent(hash || '')}${refPart}`, { method: 'GET', cache: 'no-store' });
  }

  async function fetchChatLogs(adminToken) {
    const url = getAppsScriptUrl();
    if (!isConfigured() || !adminToken) return { ok: false, unauthorized: true };
    const sep = url.includes('?') ? '&' : '?';
    return requestWithTimeout(`${url}${sep}action=chatLogs&adminToken=${encodeURIComponent(adminToken)}`, { method: 'GET', cache: 'no-store' });
  }

  async function fetchInventory(adminToken) {
    const url = getAppsScriptUrl();
    if (!isConfigured() || !adminToken) return { ok: false, unauthorized: true };
    const sep = url.includes('?') ? '&' : '?';
    return requestWithTimeout(`${url}${sep}action=inventory&adminToken=${encodeURIComponent(adminToken)}`, { method: 'GET', cache: 'no-store' });
  }

  async function fetchActivityLogs(adminToken) {
    const url = getAppsScriptUrl();
    if (!isConfigured() || !adminToken) return { ok: false, unauthorized: true };
    const sep = url.includes('?') ? '&' : '?';
    return requestWithTimeout(`${url}${sep}action=activityLogs&adminToken=${encodeURIComponent(adminToken)}`, { method: 'GET', cache: 'no-store' });
  }

  async function postAction(payload) {
    const url = getAppsScriptUrl();
    if (!isConfigured()) return { ok: false, skipped: true };
    return requestWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    });
  }

  window.EngSheetsSync = {
    getAppsScriptUrl,
    setAppsScriptUrl,
    isConfigured,
    fetchServerTime,
    pingAndSetup,
    adminLogin: (passwordHash) => postAction({ action: 'adminLogin', passwordHash }),
    adminLogout: (adminToken) => postAction({ action: 'adminLogout', adminToken }),
    fetchOrders,
    trackOrder,
    checkSlipHash,
    fetchChatLogs,
    fetchInventory,
    fetchActivityLogs,
    saveInventory: (items, adminToken) => postAction({ action: 'saveInventory', items, adminToken }),
    logChat: (entry) => postAction({ action: 'logChat', entry }),
    logActivities: (entries, keepalive = false) => {
      const url = getAppsScriptUrl();
      if (!isConfigured() || !Array.isArray(entries) || entries.length === 0) {
        return Promise.resolve({ ok: false, skipped: true });
      }
      if (keepalive) {
        return fetch(url, {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'logActivities', entries })
        }).catch(() => ({ ok: false }));
      }
      return postAction({ action: 'logActivities', entries });
    },
    createOrder: (order) => postAction({ action: 'createOrder', order }),
    updateStatus: (orderId, statusStep, adminToken) => postAction({ action: 'updateStatus', orderId, statusStep, adminToken }),
    deductPickup: (orderId, pickedUpAt, pickedUpBy, adminToken) =>
      postAction({ action: 'deductPickup', orderId, pickedUpAt, pickedUpBy, adminToken })
  };
})();
