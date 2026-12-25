/**
 * Application Logic (Day/Night Mode + Bilingual TH/EN)
 * ระบบสั่งจองเสื้อและอุปกรณ์นักศึกษา คณะวิศวกรรมศาสตร์
 */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    CART: 'eng_gear_cart_v3',
    MY_ORDERS: 'eng_gear_my_orders_v1',
    STOCK: 'eng_gear_stock_v1',
    THEME: 'eng_gear_theme_v1',
    LANG: 'eng_gear_lang_v1'
  };
  const ADMIN_TOKEN_SESSION_KEY = 'eng_gear_admin_token_v1';

  const ALLOWED_SLIP_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const MIN_SLIP_BYTES = 10 * 1024;
  const MAX_SLIP_BYTES = 5 * 1024 * 1024;

  const PICKUP_NOTICE = {
    th: 'คณะจะได้แจ้งให้ทราบเมื่อสินค้าพร้อมสำหรับส่งมอบ (อาคารศรีวิศววิทยา ชั้น 3 คณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย อำเภอเมือง จังหวัดสงขลา)',
    en: 'The Faculty will notify you once items are ready for handover (Sriwitsawawittaya Bldg, 3F, Faculty of Engineering, RUTS, Mueang, Songkhla)'
  };

  function detectInitialTheme() {
    const saved = loadStorage(STORAGE_KEYS.THEME, null);
    if (saved === 'dark' || saved === 'light') return saved;
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    return prefersDark ? 'dark' : 'light';
  }

  function detectInitialLang() {
    const saved = loadStorage(STORAGE_KEYS.LANG, null);
    return saved === 'en' ? 'en' : 'th';
  }

  const state = {
    theme: detectInitialTheme(),
    lang: detectInitialLang(),
    activeCategory: 'all',
    searchQuery: '',
    cart: loadStorage(STORAGE_KEYS.CART, []),
    orders: loadStorage(STORAGE_KEYS.MY_ORDERS, []),
    stockMap: loadStorage(STORAGE_KEYS.STOCK, {}),
    selectedProduct: null,
    modalOptions: {},
    pendingDraft: null,
    slipFileMeta: null,
    slipVerified: false,
    lastReceiptOrder: null,
    lastTrackedOrder: null,
    adminAuthenticated: false,
    adminToken: (() => {
      try {
        return sessionStorage.getItem(ADMIN_TOKEN_SESSION_KEY) || '';
      } catch {
        return '';
      }
    })(),
    adminFilter: 'all',
    adminSelectedOrderId: null,
    activityFilter: 'all',
    systemClosed: false
  };

  let productSearchLogTimer = null;
  let autoCloseTimer = null;
  let autoClosePollInterval = null;

  async function syncAuthoritativeTime() {
    const sync = window.__ENG_TIME_SYNC;
    if (!sync) return;

    // 1. Primary: Google Apps Script server time (Google server clock)
    if (window.EngSheetsSync && window.EngSheetsSync.isConfigured()) {
      try {
        const res = await window.EngSheetsSync.fetchServerTime();
        if (res && res.ok && Number.isFinite(res.serverTimeMs)) {
          sync.synced = true;
          sync.failed = false;
          sync.serverMsAtSync = Number(res.serverTimeMs);
          sync.perfAtSync = performance.now();
          enforceScheduleLock(true);
          scheduleAutoCloseAtCutoff();
          return;
        }
      } catch {
        // Fallback to HTTP HEAD Date header
      }
    }

    // 2. Secondary: Network HTTP Date header from origin CDN
    try {
      const resp = await fetch(window.location.href, { method: 'HEAD', cache: 'no-store' });
      const dateHeader = resp.headers && resp.headers.get('date');
      const netMs = dateHeader ? Date.parse(dateHeader) : NaN;
      if (Number.isFinite(netMs)) {
        sync.synced = true;
        sync.failed = false;
        sync.serverMsAtSync = netMs;
        sync.perfAtSync = performance.now();
        enforceScheduleLock(true);
        scheduleAutoCloseAtCutoff();
        return;
      }
    } catch {
      // Network offline fallback
    }

    sync.failed = true;
    enforceScheduleLock(true);
    scheduleAutoCloseAtCutoff();
  }

  function enforceScheduleLock(triggeredLive = false) {
    const closed = typeof isBookingSystemClosed === 'function' ? isBookingSystemClosed() : false;
    const wasClosed = state.systemClosed;
    state.systemClosed = closed;

    const tag = document.getElementById('announcementTag');
    const openText = document.getElementById('announcementOpenText');
    const closedText = document.getElementById('announcementClosedText');
    const ruleSpan = document.getElementById('announcementRuleSpan');
    const outOfOrderSec = document.getElementById('outOfOrderSection');

    if (closed) {
      document.documentElement.setAttribute('data-system-closed', 'true');
      if (tag) tag.textContent = 'OUT OF ORDER';
      openText?.classList.add('hidden');
      closedText?.classList.remove('hidden');
      ruleSpan?.classList.add('hidden');
      outOfOrderSec?.classList.remove('hidden');

      document.getElementById('productModal')?.classList.remove('open');
      document.getElementById('cartDrawer')?.classList.remove('open');
      if (!document.getElementById('adminModal')?.classList.contains('open')) {
        document.getElementById('uiBackdrop')?.classList.remove('open');
      }

      ['checkoutForm', 'slipVerifyForm'].forEach((formId) => {
        const form = document.getElementById(formId);
        if (!form) return;
        form.querySelectorAll('input, select, textarea, button').forEach((el) => {
          el.disabled = true;
        });
      });

      if (triggeredLive && !wasClosed) {
        logActivity(
          'system_auto_closed',
          'system',
          'ปิดระบบอัตโนมัติ (OUT OF ORDER) เมื่อครบกำหนด 28 กุมภาพันธ์ 2570 เวลา 24.00 น.',
          true
        );
        showToast(
          state.lang === 'en'
            ? 'Pre-order Round 1/2570 has closed (OUT OF ORDER). Please wait for Round 2/2570.'
            : 'หมดเวลารับสั่งจองรอบที่ 1/2570 แล้ว (OUT OF ORDER) กรุณารอรอบการสั่งจอง ครั้งที่ 2/2570'
        );
      }
    } else {
      document.documentElement.removeAttribute('data-system-closed');
      if (tag) tag.textContent = 'OPEN NOW';
      openText?.classList.remove('hidden');
      closedText?.classList.add('hidden');
      ruleSpan?.classList.remove('hidden');
      outOfOrderSec?.classList.add('hidden');
    }

    return closed;
  }

  function scheduleAutoCloseAtCutoff() {
    if (autoCloseTimer) {
      clearTimeout(autoCloseTimer);
      autoCloseTimer = null;
    }
    if (typeof isBookingSystemClosed !== 'function' || typeof BOOKING_SCHEDULE_CONFIG === 'undefined') return;

    const cutoffMs = Date.parse(BOOKING_SCHEDULE_CONFIG.closeAtIso);
    if (!Number.isFinite(cutoffMs)) return;

    const currentMs = typeof getAuthoritativeNowMs === 'function' ? getAuthoritativeNowMs() : null;
    if (currentMs === null) {
      if (window.__ENG_TIME_SYNC && window.__ENG_TIME_SYNC.failed) {
        if (Date.now() >= cutoffMs) enforceScheduleLock(true);
      }
      return;
    }

    const remaining = cutoffMs - currentMs;
    if (remaining <= 0) {
      enforceScheduleLock(true);
      return;
    }

    const MAX_TIMEOUT_MS = 2147483600;
    autoCloseTimer = setTimeout(() => {
      if (isBookingSystemClosed()) {
        enforceScheduleLock(true);
      } else {
        scheduleAutoCloseAtCutoff();
      }
    }, Math.min(remaining, MAX_TIMEOUT_MS));

    if (remaining <= 3600000 && !autoClosePollInterval) {
      autoClosePollInterval = setInterval(() => {
        if (isBookingSystemClosed()) {
          clearInterval(autoClosePollInterval);
          autoClosePollInterval = null;
          enforceScheduleLock(true);
        }
      }, 5000);
    }
  }

  function logActivity(event, category, detail, immediate = false) {
    if (window.EngActivityLog && typeof window.EngActivityLog.log === 'function') {
      window.EngActivityLog.log(event, category, detail, immediate);
    }
  }

  // ---------- Storage & Utility Helpers ----------
  function loadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    } catch {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function t(key) {
    const dict = I18N[state.lang] || I18N.th;
    return dict[key] ?? I18N.th[key] ?? key;
  }

  function formatBaht(amount) {
    const num = Number(amount || 0).toLocaleString('en-US');
    return `${num} ${t('currency')}`;
  }

  function showToast(message) {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3200);
  }

  function getLocalizedField(obj, baseKey) {
    if (!obj) return '';
    const suffix = state.lang === 'en' ? 'En' : 'Th';
    return obj[`${baseKey}${suffix}`] ?? obj[`${baseKey}Th`] ?? obj[baseKey] ?? '';
  }

  function getProductDisplayName(item) {
    return state.lang === 'en' ? item.nameEn || item.name : item.nameTh || item.name;
  }

  function getUnitPrice(product, options) {
    const sizePricing = product.variants?.sizePricing;
    if (sizePricing && options?.size && sizePricing[options.size] !== undefined) {
      return sizePricing[options.size];
    }
    return product.price;
  }

  // ---------- Theme (Day / Night Mode) ----------
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const sunIcon = document.getElementById('themeIconSun');
    const moonIcon = document.getElementById('themeIconMoon');
    const btn = document.getElementById('themeToggleBtn');

    if (state.theme === 'dark') {
      sunIcon.classList.remove('hidden');
      moonIcon.classList.add('hidden');
      btn.setAttribute('title', state.lang === 'en' ? 'Switch to Day Mode' : 'สลับเป็นโหมดกลางวัน');
    } else {
      sunIcon.classList.add('hidden');
      moonIcon.classList.remove('hidden');
      btn.setAttribute('title', state.lang === 'en' ? 'Switch to Night Mode' : 'สลับเป็นโหมดกลางคืน');
    }
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    saveStorage(STORAGE_KEYS.THEME, state.theme);
    applyTheme();
    logActivity('theme_change', 'ui', `สลับธีมเป็น: ${state.theme}`);
    showToast(
      state.theme === 'dark'
        ? state.lang === 'en'
          ? 'Night mode enabled'
          : 'เปิดโหมดกลางคืนแล้ว'
        : state.lang === 'en'
          ? 'Day mode enabled'
          : 'เปิดโหมดกลางวันแล้ว'
    );
  }

  // ---------- Language (TH / EN) ----------
  function applyLanguage() {
    document.documentElement.lang = state.lang;
    document.title = t('pageTitle');
    document.getElementById('langLabelText').textContent = state.lang.toUpperCase();

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      el.textContent = t(key);
    });

    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      el.innerHTML = t(key);
    });

    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      el.setAttribute('placeholder', t(key));
    });

    document.getElementById('bankNameBadge').textContent =
      state.lang === 'en' ? BANK_ACCOUNT_INFO.bankNameEn : BANK_ACCOUNT_INFO.bankNameTh;
    document.getElementById('bankHolderText').textContent =
      state.lang === 'en' ? BANK_ACCOUNT_INFO.accountNameEn : BANK_ACCOUNT_INFO.accountNameTh;
    document.getElementById('footerBankLabel').textContent =
      state.lang === 'en' ? 'Krungthai Bank:' : 'ธนาคารกรุงไทย:';

    populateMajorSelect();
    populateTransferDateTimeOptions();
    renderCatalog();
    renderFaq();
    updateCartUI();
    applyTheme();

    if (state.selectedProduct && document.getElementById('productModal').classList.contains('open')) {
      document.getElementById('modalProductTitle').textContent = getProductDisplayName(state.selectedProduct);
      renderProductModalBody();
    }

    if (state.lastReceiptOrder && !document.getElementById('receiptSection').classList.contains('hidden')) {
      renderReceipt(state.lastReceiptOrder);
    }

    if (state.lastTrackedOrder) {
      renderTrackingResult(state.lastTrackedOrder);
    }

    if (window.EngChatbot && typeof window.EngChatbot.syncLanguage === 'function') {
      window.EngChatbot.syncLanguage();
    }

    if (state.adminAuthenticated && document.getElementById('adminModal').classList.contains('open')) {
      renderAdminDashboard();
    }

    enforceScheduleLock(false);
  }

  function toggleLanguage() {
    state.lang = state.lang === 'th' ? 'en' : 'th';
    saveStorage(STORAGE_KEYS.LANG, state.lang);
    applyLanguage();
    logActivity('language_change', 'ui', `เปลี่ยนภาษาเป็น: ${state.lang.toUpperCase()}`);
    showToast(state.lang === 'en' ? 'Switched to English' : 'เปลี่ยนเป็นภาษาไทยแล้ว');
  }

  // ---------- Catalog Rendering ----------
  function renderCatalog() {
    const grid = document.getElementById('productGrid');
    const query = state.searchQuery.trim().toLowerCase();

    const filtered = PRODUCT_CATALOG.filter((item) => {
      const matchCat = state.activeCategory === 'all' || item.category === state.activeCategory;
      const matchQuery =
        !query ||
        item.nameTh.toLowerCase().includes(query) ||
        item.nameEn.toLowerCase().includes(query) ||
        item.code.toLowerCase().includes(query) ||
        item.descriptionTh.toLowerCase().includes(query) ||
        item.descriptionEn.toLowerCase().includes(query);
      return matchCat && matchQuery;
    });

    if (!filtered.length) {
      grid.innerHTML = `
        <div class="empty-state">
          <p style="font-size:1rem;font-weight:600;margin-bottom:6px;">
            ${state.lang === 'en' ? `No products found matching "${escapeHtml(state.searchQuery)}"` : `ไม่พบสินค้าที่ตรงกับคำค้นหา "${escapeHtml(state.searchQuery)}"`}
          </p>
          <p style="font-size:0.86rem;">
            ${state.lang === 'en' ? 'Try clearing the search box or choosing "All (5)".' : 'ลองล้างคำค้นหาหรือเลือกดูหมวดหมู่ "ทั้งหมด (5)"'}
          </p>
        </div>
      `;
      return;
    }

    grid.innerHTML = filtered
      .map((item) => {
        const badgeClass = `badge-${item.badgeType || 'primary'}`;
        const name = getProductDisplayName(item);
        const catLabel = getLocalizedField(item, 'categoryLabel');
        const badgeText = getLocalizedField(item, 'badge');
        const desc = getLocalizedField(item, 'description');
        const priceNote = getLocalizedField(item, 'priceNote');
        const chips = state.lang === 'en' ? item.metaChipsEn : item.metaChipsTh;
        const chipsHtml = (chips || []).map((c) => `<span class="meta-chip">${escapeHtml(c)}</span>`).join('');
        const priceDisplay = item.variants?.sizePricing
          ? `${t('startingFrom')} ${formatBaht(item.price)}`
          : formatBaht(item.price);

        return `
          <article class="product-card">
            <div class="product-visual product-visual-photo">
              <span class="product-code">${escapeHtml(item.code)}</span>
              <div class="product-badge-wrap">
                <span class="badge ${badgeClass}">${escapeHtml(badgeText)}</span>
              </div>
              <img src="${escapeHtml(item.image)}" alt="${escapeHtml(name)}" class="product-img" loading="lazy" />
            </div>
            <div class="product-body">
              <span class="product-cat">${escapeHtml(catLabel)}</span>
              <h3 class="product-title">${escapeHtml(name)}</h3>
              <p class="product-desc">${escapeHtml(desc)}</p>
              <div class="product-meta">${chipsHtml}</div>
              <div class="product-footer">
                <div class="price-block">
                  <span class="price-current">${escapeHtml(priceDisplay)}</span>
                  ${priceNote ? `<span style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(priceNote)}</span>` : ''}
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-open-product="${escapeHtml(item.id)}">
                  ${escapeHtml(t('btnSelectOrder'))}
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // ---------- Product Options Modal ----------
  function openProductModal(productId) {
    if (enforceScheduleLock(true)) {
      showToast(state.lang === 'en' ? 'OUT OF ORDER — Please wait for Round 2/2570' : 'ระบบปิดรับสั่งจองแล้ว (OUT OF ORDER) กรุณารอรอบการสั่งจอง ครั้งที่ 2/2570');
      return;
    }
    const product = PRODUCT_CATALOG.find((p) => p.id === productId);
    if (!product) return;

    state.selectedProduct = product;
    const v = product.variants || {};
    state.modalOptions = {
      majorId: v.majors ? v.majors[0].id : null,
      size: v.sizes ? v.sizes[2] || v.sizes[0] : null,
      optionId: v.options ? v.options[0].id : null,
      qty: 1
    };

    document.getElementById('modalProductCode').textContent = product.code;
    document.getElementById('modalProductTitle').textContent = getProductDisplayName(product);

    renderProductModalBody();
    openOverlay('productModal');
    logActivity('product_view', 'catalog', `เปิดดูสินค้า ${product.code}: ${product.nameTh}`);
  }

  function renderSizePills(sizes, sizePricing) {
    if (!sizes || !sizes.length) return '';
    const currencyUnit = state.lang === 'en' ? 'THB' : '฿';
    const pills = sizes
      .map((val) => {
        const isSel = state.modalOptions.size === val ? 'selected' : '';
        const priceTag = sizePricing && sizePricing[val] ? ` (${sizePricing[val]} ${currencyUnit})` : '';
        return `<button type="button" class="option-pill ${isSel}" data-modal-size="${escapeHtml(val)}">${escapeHtml(val)}${escapeHtml(priceTag)}</button>`;
      })
      .join('');

    return `
      <div class="form-group" style="margin-bottom:16px;">
        <span class="form-label">${state.lang === 'en' ? 'Select Shirt Size' : 'เลือกไซส์เสื้อ'}</span>
        <div class="option-pills">${pills}</div>
      </div>
    `;
  }

  function renderOptionPills(options) {
    if (!options || !options.length) return '';
    const pills = options
      .map((opt) => {
        const label = state.lang === 'en' ? opt.en : opt.th;
        const isSel = state.modalOptions.optionId === opt.id ? 'selected' : '';
        return `<button type="button" class="option-pill ${isSel}" data-modal-option-id="${escapeHtml(opt.id)}">${escapeHtml(label)}</button>`;
      })
      .join('');

    return `
      <div class="form-group" style="margin-bottom:16px;">
        <span class="form-label">${state.lang === 'en' ? 'Set Contents' : 'รายละเอียดชุดอุปกรณ์'}</span>
        <div class="option-pills">${pills}</div>
      </div>
    `;
  }

  function renderProductModalBody() {
    const product = state.selectedProduct;
    if (!product) return;

    const v = product.variants || {};
    const opt = state.modalOptions;
    const unitPrice = getUnitPrice(product, opt);
    const desc = getLocalizedField(product, 'description');

    const majorSelectHtml = v.majors
      ? `
        <div class="form-group" style="margin-bottom:16px;">
          <label for="modalMajorSelect" class="form-label">${state.lang === 'en' ? 'Department / Major' : 'สาขาวิชา'}</label>
          <select id="modalMajorSelect" class="form-control">
            ${v.majors
              .map((m) => {
                const mLabel = state.lang === 'en' ? m.en : m.th;
                return `<option value="${escapeHtml(m.id)}" ${opt.majorId === m.id ? 'selected' : ''}>${escapeHtml(mLabel)}</option>`;
              })
              .join('')}
          </select>
        </div>`
      : '';

    const previewHtml = product.image
      ? `
        <div class="modal-product-preview">
          <img src="${escapeHtml(product.image)}" alt="${escapeHtml(getProductDisplayName(product))}" />
        </div>`
      : '';

    const sizeSpec =
      opt.size && product.sizeChartKey && SIZE_SPECS[product.sizeChartKey]?.[opt.size]
        ? SIZE_SPECS[product.sizeChartKey][opt.size]
        : null;
    const sizeSpecHtml = sizeSpec
      ? `<div class="selected-size-spec">${
          state.lang === 'en'
            ? `Official Size <strong class="mono">${escapeHtml(opt.size)}</strong>: Chest <strong>${escapeHtml(sizeSpec.chest)}</strong> • Length <strong>${escapeHtml(sizeSpec.length)}</strong>`
            : `ขนาดจริงไซส์ <strong class="mono">${escapeHtml(opt.size)}</strong>: รอบอก <strong>${escapeHtml(sizeSpec.chest)}</strong> • ความยาว <strong>${escapeHtml(sizeSpec.length)}</strong>`
        }</div>`
      : '';

    const body = document.getElementById('modalProductBody');
    body.innerHTML = `
      ${previewHtml}
      <p style="font-size:0.9rem;color:var(--text-muted);margin-bottom:18px;">${escapeHtml(desc)}</p>
      ${majorSelectHtml}
      ${renderSizePills(v.sizes, v.sizePricing)}
      ${sizeSpecHtml ? `<div style="margin-top:-8px;margin-bottom:16px;">${sizeSpecHtml}</div>` : ''}
      ${renderOptionPills(v.options)}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;border-top:1px solid var(--border);flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:12px;">
          <span class="form-label">${escapeHtml(t('qtyLabel'))}</span>
          <div class="qty-control">
            <button type="button" id="modalQtyMinus">-</button>
            <span id="modalQtyVal">${opt.qty}</span>
            <button type="button" id="modalQtyPlus">+</button>
          </div>
        </div>
        <div style="text-align:right;">
          <span style="display:block;font-size:0.78rem;color:var(--text-muted);">${escapeHtml(t('unitPriceLabel'))} ${formatBaht(unitPrice)}</span>
          <strong id="modalTotalPrice" style="font-size:1.25rem;color:var(--primary);">${formatBaht(unitPrice * opt.qty)}</strong>
        </div>
      </div>
      <div style="margin-top:18px;display:flex;gap:10px;">
        <button type="button" id="confirmAddToCartBtn" class="btn btn-primary btn-block">${escapeHtml(t('btnAddCart'))}</button>
      </div>
    `;

    bindModalEvents();
  }

  function bindModalEvents() {
    const body = document.getElementById('modalProductBody');

    body.querySelectorAll('[data-modal-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.modalOptions.size = btn.getAttribute('data-modal-size');
        logActivity('variant_select', 'catalog', `เลือกไซส์ ${state.selectedProduct?.code || ''}: ${state.modalOptions.size}`);
        renderProductModalBody();
      });
    });

    body.querySelectorAll('[data-modal-option-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.modalOptions.optionId = btn.getAttribute('data-modal-option-id');
        logActivity('variant_select', 'catalog', `เลือกตัวเลือก ${state.selectedProduct?.code || ''}: ${state.modalOptions.optionId}`);
        renderProductModalBody();
      });
    });

    const majorSelect = document.getElementById('modalMajorSelect');
    if (majorSelect) {
      majorSelect.addEventListener('change', (e) => {
        state.modalOptions.majorId = e.target.value;
        logActivity('major_select', 'catalog', `เลือกสาขาในสินค้า ${state.selectedProduct?.code || ''}: ${state.modalOptions.majorId}`);
      });
    }

    document.getElementById('modalQtyMinus').addEventListener('click', () => {
      if (state.modalOptions.qty > 1) {
        state.modalOptions.qty -= 1;
        logActivity('qty_change', 'catalog', `ปรับจำนวน ${state.selectedProduct?.code || ''} เป็น ${state.modalOptions.qty}`);
        renderProductModalBody();
      }
    });

    document.getElementById('modalQtyPlus').addEventListener('click', () => {
      if (state.modalOptions.qty < 20) {
        state.modalOptions.qty += 1;
        logActivity('qty_change', 'catalog', `ปรับจำนวน ${state.selectedProduct?.code || ''} เป็น ${state.modalOptions.qty}`);
        renderProductModalBody();
      }
    });

    document.getElementById('confirmAddToCartBtn').addEventListener('click', handleAddToCart);
  }

  function formatCartItemSummary(item) {
    const product = PRODUCT_CATALOG.find((p) => p.id === item.productId);
    if (!product && item.summary) return item.summary;
    const parts = [];
    if (item.majorId) {
      const m = ENGINEERING_MAJORS.find((mj) => mj.id === item.majorId);
      parts.push(m ? (state.lang === 'en' ? m.en : m.th) : item.majorId);
    }
    if (item.size) {
      const spec = product?.sizeChartKey && SIZE_SPECS[product.sizeChartKey]?.[item.size];
      if (state.lang === 'en') {
        parts.push(spec ? `Size ${item.size} (Chest ${spec.chest}, Length ${spec.length})` : `Size ${item.size}`);
      } else {
        parts.push(spec ? `ไซส์ ${item.size} (อก ${spec.chest} ยาว ${spec.length})` : `ไซส์ ${item.size}`);
      }
    }
    if (item.optionId && product?.variants?.options) {
      const optObj = product.variants.options.find((o) => o.id === item.optionId);
      if (optObj) parts.push(state.lang === 'en' ? optObj.en : optObj.th);
    }
    return parts.join(' | ') || item.summary || '';
  }

  function getCartItemName(item) {
    const product = PRODUCT_CATALOG.find((p) => p.id === item.productId);
    if (product) return getProductDisplayName(product);
    return state.lang === 'en' ? item.nameEn || item.name : item.name;
  }

  function handleAddToCart() {
    if (enforceScheduleLock(true)) return;
    const product = state.selectedProduct;
    const opt = state.modalOptions;
    if (!product) return;

    const unitPrice = getUnitPrice(product, opt);
    const variantKey = `${product.id}::${opt.majorId || ''}::${opt.size || ''}::${opt.optionId || ''}`;

    const existing = state.cart.find((item) => item.variantKey === variantKey);
    if (existing) {
      existing.qty += opt.qty;
    } else {
      state.cart.push({
        variantKey,
        productId: product.id,
        code: product.code,
        name: product.nameTh,
        nameEn: product.nameEn,
        majorId: opt.majorId,
        size: opt.size,
        optionId: opt.optionId,
        unitPrice,
        qty: opt.qty
      });
    }

    saveStorage(STORAGE_KEYS.CART, state.cart);
    logActivity(
      'cart_add',
      'cart',
      `เพิ่ม ${product.code} (${opt.size || opt.optionId || 'standard'}) x${opt.qty} [${unitPrice * opt.qty} บาท]`
    );
    resetSlipVerification();
    updateCartUI();
    closeAllOverlays();
    showToast(
      state.lang === 'en'
        ? `Added "${product.nameEn}" to cart`
        : `เพิ่ม "${product.nameTh}" ลงตะกร้าแล้ว`
    );
  }

  // ---------- Cart & Summary UI ----------
  function getCartTotals() {
    const itemCount = state.cart.reduce((sum, item) => sum + item.qty, 0);
    const subtotal = state.cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
    const deliveryRadio = document.querySelector('input[name="deliveryMethod"]:checked');
    const isShipping = deliveryRadio && deliveryRadio.value === 'shipping';
    const shipping = state.cart.length > 0 && isShipping ? SHIPPING_FEE : 0;
    return { itemCount, subtotal, shipping, grandTotal: subtotal + shipping, isShipping };
  }

  function updateCartUI() {
    const { itemCount, subtotal, shipping, grandTotal, isShipping } = getCartTotals();

    document.getElementById('cartCountBadge').textContent = itemCount;
    document.getElementById('drawerItemCountText').textContent = `${itemCount} ${t('itemsUnit')}`;
    document.getElementById('drawerSubtotal').textContent = formatBaht(subtotal);

    const drawerBody = document.getElementById('cartDrawerBody');
    if (!state.cart.length) {
      drawerBody.innerHTML = `
        <div style="text-align:center;padding:40px 16px;color:var(--text-muted);">
          <p style="font-weight:600;margin-bottom:6px;">${escapeHtml(t('emptyCartDrawerTitle'))}</p>
          <p style="font-size:0.84rem;">${escapeHtml(t('emptyCartDrawerDesc'))}</p>
        </div>
      `;
    } else {
      drawerBody.innerHTML = state.cart
        .map((item, idx) => {
          const itemName = getCartItemName(item);
          const itemSummary = formatCartItemSummary(item);
          return `
          <div class="cart-item">
            <div class="cart-item-top">
              <div>
                <div class="cart-item-title">${escapeHtml(itemName)}</div>
                <div class="cart-item-meta">${escapeHtml(itemSummary)} (${formatBaht(item.unitPrice)}/${escapeHtml(t('perPiece'))})</div>
              </div>
              <button type="button" class="btn-ghost btn-sm" data-remove-cart="${idx}" style="color:var(--danger);padding:2px 6px;">${escapeHtml(t('removeBtn'))}</button>
            </div>
            <div class="cart-item-bottom">
              <div class="qty-control">
                <button type="button" data-cart-qty="${idx}" data-delta="-1">-</button>
                <span>${item.qty}</span>
                <button type="button" data-cart-qty="${idx}" data-delta="1">+</button>
              </div>
              <strong style="color:var(--primary);">${formatBaht(item.unitPrice * item.qty)}</strong>
            </div>
          </div>
        `;
        })
        .join('');
    }

    const summaryContainer = document.getElementById('checkoutSummaryItems');
    if (!state.cart.length) {
      summaryContainer.innerHTML = `<p style="color:var(--text-muted);font-size:0.88rem;padding:12px 0;">${escapeHtml(t('emptySummaryText'))}</p>`;
    } else {
      summaryContainer.innerHTML = state.cart
        .map((item) => {
          const itemName = getCartItemName(item);
          const itemSummary = formatCartItemSummary(item);
          return `
          <div class="summary-item">
            <div>
              <strong style="display:block;color:var(--secondary);">${escapeHtml(itemName)} × ${item.qty}</strong>
              <span style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(itemSummary)}</span>
            </div>
            <strong style="white-space:nowrap;">${formatBaht(item.unitPrice * item.qty)}</strong>
          </div>
        `;
        })
        .join('');
    }

    document.getElementById('summarySubtotal').textContent = formatBaht(subtotal);
    document.getElementById('summaryShipping').textContent = isShipping ? formatBaht(shipping) : t('freePickup');
    document.getElementById('summaryGrandTotal').textContent = formatBaht(grandTotal);

    if (state.pendingDraft && !document.getElementById('paymentVerifyPanel').classList.contains('hidden')) {
      renderPreConfirmSummary();
    }
  }

  // ---------- Populate Form Selects ----------
  function populateMajorSelect() {
    const select = document.getElementById('studentMajor');
    const prevVal = select.value;
    select.innerHTML = `<option value="">${escapeHtml(t('optMajorDefault'))}</option>`;
    ENGINEERING_MAJORS.forEach((major) => {
      const opt = document.createElement('option');
      opt.value = major.id;
      opt.textContent = state.lang === 'en' ? major.en : major.th;
      select.appendChild(opt);
    });
    if (prevVal) select.value = prevVal;
  }

  function populateTransferDateTimeOptions() {
    const dayEl = document.getElementById('transferDayInput');
    const monthEl = document.getElementById('transferMonthInput');
    const yearEl = document.getElementById('transferYearBeInput');
    const hourEl = document.getElementById('transferHourInput');
    const minEl = document.getElementById('transferMinuteInput');
    if (!dayEl || !monthEl || !yearEl || !hourEl || !minEl) return;

    const prevDay = dayEl.value;
    const prevMonth = monthEl.value;
    const prevYear = yearEl.value;
    const prevHour = hourEl.value;
    const prevMin = minEl.value;
    const isEn = state.lang === 'en';

    dayEl.innerHTML =
      `<option value="">${isEn ? '-- Day --' : '-- วัน --'}</option>` +
      Array.from({ length: 31 }, (_, i) => {
        const v = String(i + 1).padStart(2, '0');
        return `<option value="${i + 1}">${v}</option>`;
      }).join('');

    const thMonths = [
      'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
      'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
    ];
    const enMonths = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    const mNames = isEn ? enMonths : thMonths;
    monthEl.innerHTML =
      `<option value="">${isEn ? '-- Month --' : '-- เดือน --'}</option>` +
      mNames.map((m, idx) => `<option value="${idx + 1}">${escapeHtml(m)}</option>`).join('');

    const currentBeYear = new Date().getFullYear() + 543;
    const yearsBe = Array.from(new Set([2569, 2570, currentBeYear])).sort((a, b) => a - b);
    yearEl.innerHTML =
      `<option value="">${isEn ? '-- Year (B.E.) --' : '-- ปี พ.ศ. --'}</option>` +
      yearsBe.map((y) => `<option value="${y}">${isEn ? `${y} (${y - 543})` : `พ.ศ. ${y}`}</option>`).join('');

    hourEl.innerHTML =
      `<option value="">${isEn ? '-- Hr --' : '-- ชม. --'}</option>` +
      Array.from({ length: 24 }, (_, i) => {
        const v = String(i).padStart(2, '0');
        return `<option value="${i}">${v} ${isEn ? 'hr' : 'น.'}</option>`;
      }).join('');

    minEl.innerHTML =
      `<option value="">${isEn ? '-- Min --' : '-- นาที --'}</option>` +
      Array.from({ length: 60 }, (_, i) => {
        const v = String(i).padStart(2, '0');
        return `<option value="${i}">${v} ${isEn ? 'm' : 'น.'}</option>`;
      }).join('');

    if (prevDay) dayEl.value = prevDay;
    if (prevMonth) monthEl.value = prevMonth;
    if (prevYear) yearEl.value = prevYear;
    if (prevHour !== '') hourEl.value = prevHour;
    if (prevMin !== '') minEl.value = prevMin;
  }

  function getTransferDateTimeSelection() {
    const dayStr = document.getElementById('transferDayInput')?.value || '';
    const monthStr = document.getElementById('transferMonthInput')?.value || '';
    const yearBeStr = document.getElementById('transferYearBeInput')?.value || '';
    const hourStr = document.getElementById('transferHourInput')?.value ?? '';
    const minStr = document.getElementById('transferMinuteInput')?.value ?? '';

    if (!dayStr || !monthStr || !yearBeStr || hourStr === '' || minStr === '') {
      return { complete: false, validCalendar: false, future: false, formatted: '', utcMs: NaN };
    }

    const day = Number(dayStr);
    const month = Number(monthStr);
    const yearBe = Number(yearBeStr);
    const yearCe = yearBe - 543;
    const hour = Number(hourStr);
    const minute = Number(minStr);

    const testDate = new Date(Date.UTC(yearCe, month - 1, day));
    const validCalendar =
      testDate.getUTCFullYear() === yearCe &&
      testDate.getUTCMonth() === month - 1 &&
      testDate.getUTCDate() === day;

    if (!validCalendar) {
      return { complete: true, validCalendar: false, future: false, formatted: '', utcMs: NaN };
    }

    const utcMs = Date.UTC(yearCe, month - 1, day, hour - 7, minute, 0, 0);
    const nowRefMs = (typeof getAuthoritativeNowMs === 'function' ? getAuthoritativeNowMs() : null) || Date.now();
    const future = utcMs > nowRefMs + 10 * 60 * 1000;

    const dd = String(day).padStart(2, '0');
    const mm = String(month).padStart(2, '0');
    const hh = String(hour).padStart(2, '0');
    const mi = String(minute).padStart(2, '0');
    const formatted = `${dd}/${mm}/${yearBe} เวลา ${hh}:${mi} น.`;

    return { complete: true, validCalendar: true, future, formatted, utcMs };
  }

  function getMajorLabel(majorIdOrText) {
    const m = ENGINEERING_MAJORS.find((mj) => mj.id === majorIdOrText || mj.th === majorIdOrText);
    if (!m) return majorIdOrText;
    return state.lang === 'en' ? m.en : m.th;
  }

  function getPickupSlotLabel(slotIdOrText) {
    if (!slotIdOrText || ['notify', 'slot1', 'slot2', 'slot3'].includes(slotIdOrText)) {
      return state.lang === 'en' ? PICKUP_NOTICE.en : PICKUP_NOTICE.th;
    }
    return slotIdOrText;
  }

  // ---------- Step 1 -> Step 2 Pre-Confirmation & Slip Verification ----------
  function handleStep1Submit(e) {
    e.preventDefault();
    if (enforceScheduleLock(true)) return;

    if (!state.cart.length) {
      showToast(
        state.lang === 'en'
          ? 'Please add at least 1 item before reviewing your order.'
          : 'กรุณาเลือกสินค้าอย่างน้อย 1 รายการก่อนสรุปยอดสั่งจอง'
      );
      document.getElementById('catalog').scrollIntoView({ behavior: 'smooth' });
      return;
    }

    const studentName = document.getElementById('studentName').value.trim();
    const studentYear = document.getElementById('studentYear').value;
    const studentMajor = document.getElementById('studentMajor').value;
    const phoneInputEl = document.getElementById('studentPhone');
    const studentPhone = phoneInputEl.value.replace(/\D/g, '').trim();
    phoneInputEl.value = studentPhone;
    const deliveryMethod = document.querySelector('input[name="deliveryMethod"]:checked').value;
    const shippingAddress = document.getElementById('shippingAddress').value.trim();

    if (!studentName || !studentYear || !studentMajor || !studentPhone) {
      showToast(
        state.lang === 'en'
          ? 'Please complete all required (*) student fields.'
          : 'กรุณากรอกข้อมูลนักศึกษาที่มีเครื่องหมาย * ให้ครบถ้วน'
      );
      return;
    }

    if (!/^\d{9,10}$/.test(studentPhone)) {
      showToast(
        state.lang === 'en'
          ? 'Phone number must contain 9–10 digits only (numbers only).'
          : 'เบอร์โทรติดต่อต้องเป็นตัวเลขเท่านั้น (9–10 หลัก เช่น 0812345678)'
      );
      phoneInputEl.focus();
      return;
    }

    if (deliveryMethod === 'shipping' && !shippingAddress) {
      showToast(
        state.lang === 'en'
          ? 'Please enter your shipping address.'
          : 'กรุณากรอกที่อยู่สำหรับจัดส่งพัสดุ'
      );
      document.getElementById('shippingAddress').focus();
      return;
    }

    state.pendingDraft = {
      studentName,
      studentYear,
      studentMajor,
      studentPhone,
      deliveryMethod,
      pickupSlot: deliveryMethod === 'pickup' ? 'notify' : shippingAddress
    };

    renderPreConfirmSummary();
    logActivity(
      'checkout_step1_submit',
      'order',
      `สรุปข้อมูลผู้จอง (${studentMajor} / ${deliveryMethod === 'pickup' ? 'รับที่คณะ' : 'ส่งพัสดุ'})`
    );
    document.getElementById('checkoutForm').classList.add('hidden');
    document.getElementById('paymentVerifyPanel').classList.remove('hidden');
    document.getElementById('paymentVerifyPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderPreConfirmSummary() {
    if (!state.pendingDraft) return;
    const { subtotal, shipping, grandTotal, isShipping } = getCartTotals();
    const d = state.pendingDraft;

    const itemsListHtml = state.cart
      .map(
        (item) => `
        <div style="display:flex;justify-content:space-between;gap:8px;font-size:0.86rem;padding:4px 0;">
          <span>${escapeHtml(getCartItemName(item))} (${escapeHtml(formatCartItemSummary(item))}) × ${item.qty}</span>
          <strong class="mono">${formatBaht(item.unitPrice * item.qty)}</strong>
        </div>`
      )
      .join('');

    const majorLabel = getMajorLabel(d.studentMajor);
    const deliveryText = isShipping
      ? `${state.lang === 'en' ? 'EMS Shipping' : 'จัดส่งพัสดุ'} (${escapeHtml(d.pickupSlot)})`
      : escapeHtml(getPickupSlotLabel(d.pickupSlot));

    document.getElementById('preConfirmSummaryBox').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong style="color:var(--secondary);">${state.lang === 'en' ? 'Pre-Confirmation Order Summary' : 'สรุปยอดการสั่งจองก่อนยืนยัน'}</strong>
        <span class="badge badge-primary">${state.lang === 'en' ? 'Awaiting Payment & Slip' : 'รอโอนเงิน & แนบสลิป'}</span>
      </div>
      <div style="font-size:0.84rem;color:var(--text-muted);margin-bottom:10px;">
        ${state.lang === 'en' ? 'Student' : 'ผู้สั่งจอง'}: <strong style="color:var(--text-main);">${escapeHtml(d.studentName)}</strong> • ${escapeHtml(d.studentYear)} ${escapeHtml(majorLabel)}<br/>
        ${state.lang === 'en' ? 'Phone' : 'เบอร์ติดต่อ'}: <span class="mono">${escapeHtml(d.studentPhone)}</span> • ${state.lang === 'en' ? 'Delivery' : 'รับสินค้า'}: ${deliveryText}
      </div>
      <div style="border-top:1px dashed var(--border-strong);border-bottom:1px dashed var(--border-strong);padding:8px 0;margin-bottom:8px;">
        ${itemsListHtml || `<span style="color:var(--danger);">${escapeHtml(t('emptySummaryText'))}</span>`}
        ${isShipping ? `<div style="display:flex;justify-content:space-between;font-size:0.86rem;padding-top:4px;"><span>${escapeHtml(t('sideShipping'))}</span><strong class="mono">${formatBaht(shipping)}</strong></div>` : ''}
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-weight:600;">${state.lang === 'en' ? `Net Transfer Amount (Subtotal ${formatBaht(subtotal)})` : `ยอดเงินสุทธิที่ต้องโอน (รวมค่าสินค้า ${formatBaht(subtotal)})`}</span>
        <strong style="font-size:1.2rem;color:var(--primary);">${formatBaht(grandTotal)}</strong>
      </div>
      <div style="margin-top:10px;padding:8px 10px;border-radius:6px;background:var(--warning-bg);color:#78350f;font-size:0.82rem;font-weight:600;">
        ⚠️ ${
          state.lang === 'en'
            ? 'Notice: Once your pre-order is confirmed, shirt sizes cannot be changed and payments are non-refundable.'
            : 'เมื่อสั่งจองแล้วไม่สามารถเปลี่ยนแปลงไซต์เสื้อหรือคืนเงินได้คะ'
        }
      </div>
    `;

    document.getElementById('transferExactAmount').textContent = formatBaht(grandTotal);
  }

  function resetSlipVerification() {
    state.slipVerified = false;
    const btn = document.getElementById('finalConfirmOrderBtn');
    if (btn) btn.disabled = true;
    const box = document.getElementById('slipChecklistBox');
    if (box) {
      box.innerHTML = `<div class="slip-check-item">${escapeHtml(t('slipPromptIdle'))}</div>`;
    }
  }

  function handleSlipFileChange(e) {
    const file = e.target.files[0];
    const previewBox = document.getElementById('slipPreviewBox');
    state.slipFileMeta = null;
    resetSlipVerification();

    if (!file) {
      previewBox.classList.add('hidden');
      return;
    }

    if (!ALLOWED_SLIP_TYPES.includes(file.type)) {
      previewBox.classList.add('hidden');
      showToast(
        state.lang === 'en'
          ? 'Only JPG, PNG, or WEBP image files are supported.'
          : 'รองรับเฉพาะไฟล์รูปภาพ JPG, PNG หรือ WEBP เท่านั้น'
      );
      e.target.value = '';
      return;
    }

    if (file.size < MIN_SLIP_BYTES || file.size > MAX_SLIP_BYTES) {
      previewBox.classList.add('hidden');
      showToast(
        state.lang === 'en'
          ? 'Slip image file size must be between 10 KB and 5 MB.'
          : 'ขนาดไฟล์สลิปต้องอยู่ระหว่าง 10 KB ถึง 5 MB'
      );
      e.target.value = '';
      return;
    }

    const computeFileHash = async (f) => {
      try {
        const buf = await f.arrayBuffer();
        if (window.crypto && window.crypto.subtle) {
          const digest = await window.crypto.subtle.digest('SHA-256', buf);
          return Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        }
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        return pureJsSha256(binary);
      } catch {
        return `${f.name}_${f.size}_${f.lastModified}`;
      }
    };

    const analyzeSlipVisuals = async (img) => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const aspectRatio = h / Math.max(1, w);

      let lightBgRatio = 0;
      let darkTextRatio = 0;
      let edgeDensity = 0;

      try {
        const sampleW = Math.min(160, w);
        const sampleH = Math.min(240, Math.max(1, Math.round((h / w) * sampleW)));
        const c = document.createElement('canvas');
        c.width = sampleW;
        c.height = sampleH;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, sampleW, sampleH);
        const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
        const totalPx = sampleW * sampleH;
        const lum = new Float32Array(totalPx);

        let lightCount = 0;
        let darkCount = 0;
        for (let i = 0; i < totalPx; i++) {
          const p = i * 4;
          const l = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
          lum[i] = l;
          if (l >= 200) lightCount++;
          if (l <= 125) darkCount++;
        }

        let edges = 0;
        for (let y = 1; y < sampleH; y++) {
          for (let x = 1; x < sampleW; x++) {
            const idx = y * sampleW + x;
            const dx = Math.abs(lum[idx] - lum[idx - 1]);
            const dy = Math.abs(lum[idx] - lum[idx - sampleW]);
            if (dx > 30 || dy > 30) edges++;
          }
        }

        lightBgRatio = lightCount / totalPx;
        darkTextRatio = darkCount / totalPx;
        edgeDensity = edges / totalPx;
      } catch {
        // Fallback if canvas tainted
      }

      let qrScan = { status: 'none_detected', payloads: [], botQr: null };
      if (window.EngSlipVerifier && typeof window.EngSlipVerifier.scanSlipQr === 'function') {
        qrScan = await window.EngSlipVerifier.scanSlipQr(img);
      } else if ('BarcodeDetector' in window) {
        try {
          const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
          const detected = await detector.detect(img);
          const qrPayloads = detected.map((d) => String(d.rawValue || '').trim()).filter(Boolean);
          if (qrPayloads.length > 0) {
            const hasUrlQr = qrPayloads.some((v) => /^https?:\/\//i.test(v));
            const hasBankMiniQr = qrPayloads.some((v) => !/^https?:\/\//i.test(v) && (v.startsWith('00') || v.length >= 22));
            qrScan.payloads = qrPayloads;
            qrScan.status = hasUrlQr && !hasBankMiniQr ? 'invalid_url_qr' : hasBankMiniQr ? 'bank_qr_detected' : 'non_bank_qr';
          }
        } catch {
          qrScan.status = 'none_detected';
        }
      }

      const dimsOk = w >= 280 && h >= 360;
      const ratioOk = aspectRatio >= 0.85 && aspectRatio <= 3.2;
      const layoutOk = lightBgRatio >= 0.25 && darkTextRatio >= 0.01 && darkTextRatio <= 0.68 && edgeDensity >= 0.02;

      let score = 0;
      if (dimsOk && file.size >= MIN_SLIP_BYTES) score += 15;
      if (aspectRatio >= 1.1 && aspectRatio <= 3.0) score += 15;
      else if (ratioOk) score += 8;
      if (lightBgRatio >= 0.28) score += 20;
      if (layoutOk) score += 20;
      if (qrScan.status === 'bank_qr_detected') score += 30;

      return {
        dimsOk,
        ratioOk,
        layoutOk,
        aspectRatio,
        lightBgRatio,
        darkTextRatio,
        edgeDensity,
        qrStatus: qrScan.status,
        qrPayloads: qrScan.payloads,
        botQr: qrScan.botQr,
        score,
        visualPass: dimsOk && ratioOk && layoutOk && qrScan.status === 'bank_qr_detected' && score >= 65
      };
    };

    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = ev.target.result;
      const img = new Image();
      img.onload = async () => {
        let compressedUrl = dataUrl;
        try {
          const maxDim = 480;
          const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio));
          const ctx2d = canvas.getContext('2d');
          if (ctx2d) {
            ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
            compressedUrl = canvas.toDataURL('image/jpeg', 0.68);
          }
        } catch {
          compressedUrl = dataUrl;
        }

        const [fileHash, forensics] = await Promise.all([computeFileHash(file), analyzeSlipVisuals(img)]);
        const isEn = state.lang === 'en';

        // Strict policy: accept ONLY official Thai Bank transfer slips containing a valid BOT Slip Verify Mini-QR
        if (forensics.qrStatus !== 'bank_qr_detected' || !forensics.botQr) {
          state.slipFileMeta = null;
          e.target.value = '';
          previewBox.innerHTML = '';
          previewBox.classList.add('hidden');
          resetSlipVerification();
          logActivity('slip_rejected_non_bank', 'payment', `ปฏิเสธไฟล์สลิปที่ไม่ใช่สลิปธนาคาร (${file.name}, ${forensics.qrStatus})`);
          showToast(
            forensics.qrStatus === 'invalid_url_qr'
              ? isEn
                ? 'Rejected: Uploaded image contains a website URL QR, NOT a bank transfer slip.'
                : 'ปฏิเสธไฟล์: QR บนภาพเป็นลิงก์เว็บไซต์ ไม่ใช่สลิปโอนเงินจากธนาคาร'
              : isEn
                ? 'Rejected: Please attach an official bank transfer e-slip with a valid BOT Mini-QR only.'
                : 'ปฏิเสธไฟล์: กรุณาแนบไฟล์สลิปการโอนเงินจริงจากธนาคารที่มี BOT Mini-QR เท่านั้น'
          );
          return;
        }

        state.slipFileMeta = {
          name: file.name,
          size: file.size,
          type: file.type,
          width: img.naturalWidth,
          height: img.naturalHeight,
          hash: fileHash,
          forensics,
          dataUrl: compressedUrl,
          imgEl: img
        };

        const scoreBadge = forensics.visualPass
          ? `<span class="badge badge-success">${isEn ? `Slip Score ${forensics.score}/100` : `คะแนนคัดกรองสลิป ${forensics.score}/100`}</span>`
          : `<span class="badge badge-accent" style="background:var(--danger-bg);color:var(--danger);">${isEn ? `Low Slip Confidence (${forensics.score}/100)` : `ไม่ผ่านเกณฑ์สลิปเบื้องต้น (${forensics.score}/100)`}</span>`;

        const qrBadge = `<span class="badge badge-success" style="margin-left:4px;">${escapeHtml(
          forensics.botQr.sendingBankName || (isEn ? 'BOT Bank QR' : 'BOT Mini-QR ธนาคาร')
        )}</span>`;

        previewBox.innerHTML = `
          <img src="${compressedUrl}" alt="Slip Preview" />
          <div>
            <div>${isEn ? 'Uploaded slip' : 'อัปโหลดสลิปแล้ว'}: <strong>${escapeHtml(file.name)}</strong> ${scoreBadge} ${qrBadge}</div>
            <div style="font-size:0.76rem;">${img.naturalWidth}×${img.naturalHeight} px • ${(file.size / 1024).toFixed(1)} KB</div>
          </div>
        `;
        previewBox.classList.remove('hidden');
        logActivity(
          'slip_upload',
          'payment',
          `แนบสลิป ${file.name} (${img.naturalWidth}x${img.naturalHeight}px, คะแนน ${forensics.score}/100)`
        );
      };
      img.onerror = () => {
        state.slipFileMeta = null;
        previewBox.classList.add('hidden');
        showToast(
          state.lang === 'en'
            ? 'Unable to read this image file. Please choose another slip image.'
            : 'ไม่สามารถอ่านไฟล์รูปภาพนี้ได้ กรุณาเลือกไฟล์สลิปใหม่'
        );
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  async function runBasicSlipVerification() {
    if (enforceScheduleLock(true)) return;
    if (!state.cart.length) {
      showToast(state.lang === 'en' ? 'No items in cart.' : 'ไม่พบสินค้าในตะกร้า');
      return;
    }

    const isEn = state.lang === 'en';
    const checkBtn = document.getElementById('runSlipCheckBtn');
    const prevCheckLabel = checkBtn.textContent;
    checkBtn.disabled = true;
    checkBtn.textContent = isEn ? 'Screening...' : 'กำลังคัดกรองสลิป...';

    const { grandTotal } = getCartTotals();
    const amountVal = Number(document.getElementById('transferAmountInput').value);
    const dtSel = getTransferDateTimeSelection();
    const datetimeVal = dtSel.formatted;
    const refVal = document.getElementById('transferRefInput').value.trim();

    const meta = state.slipFileMeta;
    const f = meta?.forensics;
    const qrTransRef = f?.botQr?.transRef || '';

    // Duplicate check (both file SHA-256 hash AND BOT QR transaction reference, local + Google Sheet)
    let isDuplicateSlip = false;
    let duplicateOrderId = null;
    if (meta?.hash || qrTransRef) {
      const localDup = state.orders.find((o) => {
        const hashDup = meta?.hash && o.slipHash && o.slipHash === meta.hash;
        const refDup = qrTransRef && o.qrTransRef && o.qrTransRef.toUpperCase() === qrTransRef.toUpperCase();
        return hashDup || refDup;
      });
      if (localDup) {
        isDuplicateSlip = true;
        duplicateOrderId = localDup.orderId;
      } else if (window.EngSheetsSync && window.EngSheetsSync.isConfigured()) {
        try {
          const dupRes = await window.EngSheetsSync.checkSlipHash(meta?.hash || '', qrTransRef);
          if (dupRes && dupRes.ok && dupRes.duplicate) {
            isDuplicateSlip = true;
            duplicateOrderId = dupRes.existingOrderId;
          }
        } catch {
          // Proceed with local duplicate check if offline
        }
      }
    }

    // Run detailed OCR inspection on attached slip image (reads transfer amount, recipient, and receipt cues)
    let ocrRes = { ok: false, error: 'Skipped' };
    if (meta?.imgEl && window.EngSlipVerifier && typeof window.EngSlipVerifier.runSlipOcr === 'function') {
      checkBtn.textContent = isEn ? 'Reading slip text (OCR)...' : 'กำลังอ่านข้อความบนสลิป (OCR)...';
      ocrRes = await window.EngSlipVerifier.runSlipOcr(meta.imgEl, grandTotal, refVal, (stage) => {
        if (stage === 'loading') {
          checkBtn.textContent = isEn ? 'Loading OCR engine...' : 'กำลังเตรียมตัวอ่านสลิป OCR...';
        } else if (stage === 'recognizing') {
          checkBtn.textContent = isEn ? 'Scanning slip text...' : 'กำลังอ่านยอดและชื่อผู้รับบนสลิป...';
        }
      });
    }
    state.slipLastOcrOk = Boolean(ocrRes.ok);

    checkBtn.disabled = false;
    checkBtn.textContent = prevCheckLabel;

    const timeValid = Boolean(dtSel.complete && dtSel.validCalendar && !dtSel.future);

    const cleanInputRef = refVal.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanQrRef = qrTransRef.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const refMatchedQr =
      Boolean(cleanQrRef && cleanInputRef.length >= 4) &&
      (cleanQrRef.includes(cleanInputRef) || cleanInputRef.includes(cleanQrRef));
    const refMatchedAny =
      cleanInputRef.length >= 4 &&
      (refMatchedQr || Boolean(ocrRes.ok && ocrRes.ocrMatchesRef) || (!qrTransRef && !ocrRes.ok));

    const qrValid = Boolean(f && f.qrStatus === 'bank_qr_detected' && f.botQr);
    let qrFailMsg = isEn
      ? 'No official Thai Bank Mini-QR detected on image! Please attach an original uncropped mobile banking e-slip.'
      : 'ไม่พบ Mini-QR มาตรฐานธนาคาร (BOT e-Slip) บนภาพ! กรุณาแนบสลิปโอนเงินฉบับเต็มจากแอปธนาคาร';
    if (f?.qrStatus === 'invalid_url_qr') {
      qrFailMsg = isEn
        ? 'Detected QR code is a website URL (http/https), NOT a bank transfer slip QR.'
        : 'ตรวจพบ QR Code ที่เป็นลิงก์เว็บไซต์ (http/https) ไม่ใช่สลิปโอนเงินธนาคาร';
    } else if (f?.qrStatus === 'non_bank_qr') {
      qrFailMsg = isEn
        ? 'Detected QR code is not a valid Bank of Thailand (BOT) e-Slip Mini-QR.'
        : 'QR Code บนภาพไม่ตรงตามมาตรฐานสลิปธนาคารแห่งประเทศไทย (BOT e-Slip)';
    }

    const checks = [
      {
        ok: Boolean(meta && f?.dimsOk && f?.ratioOk),
        passMsg: meta
          ? isEn
            ? `Slip dimensions & portrait ratio valid (${meta.width}×${meta.height} px)`
            : `ขนาดและความละเอียดสลิปถูกต้อง (${meta.width}×${meta.height} px, สัดส่วนแนวตั้ง)`
          : '',
        failMsg: !meta
          ? isEn
            ? 'Valid slip image file not attached (JPG/PNG/WEBP, 10 KB–5 MB)'
            : 'ยังไม่ได้แนบไฟล์รูปภาพสลิปการโอนเงินที่ถูกต้อง (JPG/PNG/WEBP, 10 KB–5 MB)'
          : !f.dimsOk
            ? isEn
              ? `Image resolution too low (${meta.width}×${meta.height} px, min 280×360 px)`
              : `ความละเอียดภาพต่ำเกินไป (${meta.width}×${meta.height} px ต้องไม่ต่ำกว่า 280×360 px)`
            : isEn
              ? 'Image is landscape/wide and does not match standard mobile bank slip proportions'
              : 'สัดส่วนภาพเป็นแนวนอน ไม่ตรงกับสัดส่วนมาตรฐานของสลิปธนาคาร'
      },
      {
        ok: Boolean(f && f.layoutOk && f.score >= 65),
        passMsg: f
          ? isEn
            ? `Slip visual forensics passed (Score ${f.score}/100)`
            : `ผ่านการคัดกรองโครงสร้างภาพสลิป (คะแนน ${f.score}/100)`
          : '',
        failMsg: isEn
          ? `Image failed slip visual screening (Score ${f ? f.score : 0}/100).`
          : `ภาพไม่ผ่านเกณฑ์โครงสร้างสลิป (คะแนน ${f ? f.score : 0}/100)`
      },
      {
        ok: Boolean(meta && qrValid),
        passMsg: f?.botQr
          ? isEn
            ? `Verified BOT Bank Mini-QR: ${escapeHtml(f.botQr.sendingBankName)} • Ref ${escapeHtml(f.botQr.transRef.slice(-8))}`
            : `ตรวจพบ BOT Mini-QR สลิปธนาคารจริง: ${escapeHtml(f.botQr.sendingBankName)} (รหัสอ้างอิงลงท้าย ${escapeHtml(f.botQr.transRef.slice(-8))})`
          : '',
        failMsg: qrFailMsg
      },
      {
        ok: Boolean(meta && !isDuplicateSlip),
        passMsg: isEn ? 'Slip file & QR transaction reference are unique' : 'ไม่พบการใช้ไฟล์สลิปหรือรหัสธุรกรรม QR ซ้ำในระบบ',
        failMsg: isDuplicateSlip
          ? isEn
            ? `Duplicate slip detected! Already used in order ${escapeHtml(duplicateOrderId || '')}.`
            : `ตรวจพบสลิปซ้ำ! สลิปหรือรายการโอนนี้ถูกใช้ไปแล้วในใบจอง ${escapeHtml(duplicateOrderId || '')}`
          : isEn
            ? 'Slip file required for duplicate check'
            : 'กรุณาแนบไฟล์สลิปเพื่อตรวจสอบความซ้ำซ้อน'
      },
      {
        ok: Boolean(meta && cleanInputRef.length >= 4 && refMatchedAny),
        passMsg: isEn
          ? `Slip reference verified (${escapeHtml(refVal)})`
          : `เลขที่อ้างอิงสลิปสอดคล้องกับหลักฐาน (${escapeHtml(refVal)})`,
        failMsg:
          cleanInputRef.length < 4
            ? isEn
              ? 'Please enter at least 4 characters for the slip reference'
              : 'กรุณาระบุเลขที่อ้างอิงสลิปอย่างน้อย 4 ตัวอักษร'
            : isEn
              ? `Entered reference "${escapeHtml(refVal)}" does not match the slip QR/text reference!`
              : `เลขที่อ้างอิงที่กรอก "${escapeHtml(refVal)}" ไม่ตรงกับรหัสอ้างอิงบน QR/ข้อความของสลิป!`
      },
      {
        ok: Number.isFinite(amountVal) && amountVal === grandTotal,
        passMsg: isEn
          ? `Entered amount matches net total (${formatBaht(grandTotal)})`
          : `ยอดเงินที่ระบุตรงกับยอดสุทธิ (${formatBaht(grandTotal)})`,
        failMsg: isEn
          ? `Entered amount (${Number.isFinite(amountVal) && amountVal > 0 ? formatBaht(amountVal) : '0 THB'}) does not match required total (${formatBaht(grandTotal)})`
          : `ยอดเงินที่ระบุ (${Number.isFinite(amountVal) && amountVal > 0 ? formatBaht(amountVal) : '0 บาท'}) ไม่ตรงกับยอดที่ต้องชำระ (${formatBaht(grandTotal)})`
      },
      {
        ok: timeValid,
        passMsg: isEn
          ? `Transfer date & time valid (${escapeHtml(datetimeVal)})`
          : `ระบุวัน/เดือน/ปี พ.ศ. และเวลาที่โอนถูกต้อง (${escapeHtml(datetimeVal)})`,
        failMsg:
          dtSel.complete && !dtSel.validCalendar
            ? isEn
              ? 'Selected calendar date is invalid for that month'
              : 'วันที่ที่เลือกไม่ถูกต้องตามปฏิทินของเดือนนั้น'
            : dtSel.future
              ? isEn
                ? 'Transfer date & time cannot be in the future'
                : 'วัน–เวลาที่โอนไม่สามารถเป็นเวลาในอนาคตได้'
              : isEn
                ? 'Please select day, month, year (B.E.), and transfer time from your slip'
                : 'กรุณาระบุวัน เดือน ปี พ.ศ. และเวลาที่โอนเงินตามสลิปให้ครบถ้วน'
      }
    ];

    if (ocrRes.ok) {
      checks.push(
        {
          ok: ocrRes.looksLikeSlipText,
          passMsg: isEn
            ? `OCR confirmed bank transfer slip text (${ocrRes.matchedKeywords.slice(0, 4).join(', ')})`
            : `OCR ตรวจพบข้อความหลักฐานการโอนเงินจริง (${ocrRes.matchedKeywords.slice(0, 4).join(', ')})`,
          failMsg: isEn
            ? 'OCR could not recognize standard bank transfer receipt text on this image!'
            : 'OCR ไม่พบข้อความใบเสร็จโอนเงินบนภาพนี้ โปรดตรวจสอบว่าแนบสลิปโอนเงินจริง'
        },
        {
          ok: ocrRes.amountMatchesSlip,
          passMsg: isEn
            ? `OCR verified exact amount ${formatBaht(grandTotal)} printed on slip`
            : `OCR ตรวจพบยอดเงิน ${formatBaht(grandTotal)} ตรงตามภาพสลิป`,
          failMsg: isEn
            ? `Amount printed on slip (${ocrRes.parsedAmounts.length ? ocrRes.parsedAmounts.join(', ') : 'not found'}) does NOT match ${formatBaht(grandTotal)}!`
            : `ยอดเงินที่อ่านได้จากภาพสลิป (${ocrRes.parsedAmounts.length ? ocrRes.parsedAmounts.join(', ') + ' บาท' : 'ไม่พบยอดเงินชัดเจน'}) ไม่ตรงกับยอดที่ต้องชำระ ${formatBaht(grandTotal)}!`
        },
        {
          ok: ocrRes.recipientMatched,
          passMsg: isEn
            ? 'OCR confirmed designated Krungthai recipient account on slip'
            : 'OCR ยืนยันบัญชีผู้รับปลายทาง (กรุงไทย ...509-0 / คณะฯ) บนสลิปถูกต้อง',
          failMsg: isEn
            ? 'Recipient account/name on slip does NOT match the Faculty Krungthai Bank account (663-4-67509-0)!'
            : 'บัญชีหรือชื่อผู้รับปลายทางบนสลิปไม่ตรงกับบัญชีรับโอนของคณะ (663-4-67509-0 / นายเสรี-น.ส.สิริภรณ์-น.ส.ปานรดา)!'
        }
      );
    }

    const allOk = checks.every((c) => c.ok);
    state.slipVerified = allOk;
    document.getElementById('finalConfirmOrderBtn').disabled = !allOk;

    document.getElementById('slipChecklistBox').innerHTML = checks
      .map(
        (c) => `
        <div class="slip-check-item ${c.ok ? 'ok' : 'err'}">
          <span>${c.ok ? '✓' : '✗'}</span>
          <span>${c.ok ? c.passMsg : c.failMsg}</span>
        </div>`
      )
      .join('');

    logActivity(
      'slip_verify_run',
      'payment',
      `ตรวจสลิปเบื้องต้น: ${allOk ? 'ผ่านเกณฑ์' : 'ไม่ผ่านเกณฑ์'} (Score ${state.slipFileMeta?.forensics?.score || 0}/100)`
    );

    if (allOk) {
      showToast(
        isEn
          ? 'Preliminary slip screening passed! You can now confirm your order.'
          : 'คัดกรองและตรวจสอบสลิปเบื้องต้นผ่านแล้ว สามารถกดยืนยันสั่งจองได้ทันที'
      );
    } else {
      showToast(
        isEn
          ? 'Slip screening failed or mismatched. Please check items marked with ✗.'
          : 'สลิปยังไม่ผ่านการคัดกรองเบื้องต้น กรุณาตรวจสอบรายการที่ขึ้นเครื่องหมาย ✗'
      );
    }
  }

  async function handleFinalOrderConfirm(e) {
    e.preventDefault();
    if (enforceScheduleLock(true)) return;

    if (!state.slipVerified || !state.pendingDraft || !state.cart.length || !state.slipFileMeta) {
      showToast(t('announceRule'));
      return;
    }

    const { grandTotal } = getCartTotals();
    const transferAmount = Number(document.getElementById('transferAmountInput').value);
    const dtSel = getTransferDateTimeSelection();
    const transferDatetime = dtSel.formatted;
    const transferRef = document.getElementById('transferRefInput').value.trim();

    if (transferAmount !== grandTotal) {
      resetSlipVerification();
      showToast(
        state.lang === 'en'
          ? 'Total amount changed. Please re-run preliminary slip check.'
          : 'ยอดเงินเปลี่ยนแปลง กรุณากดตรวจสอบสลิปเบื้องต้นอีกครั้ง'
      );
      return;
    }

    const confirmBtn = document.getElementById('finalConfirmOrderBtn');
    const prevBtnText = confirmBtn.textContent;
    confirmBtn.disabled = true;
    confirmBtn.textContent = state.lang === 'en' ? 'Verifying & saving on server...' : 'กำลังตรวจสอบและบันทึกบนเซิร์ฟเวอร์...';

    if (!window.EngSheetsSync || !window.EngSheetsSync.isConfigured()) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = prevBtnText;
      showToast(
        state.lang === 'en'
          ? 'Backend server URL is not configured. Cannot issue official Booking ID.'
          : 'ยังไม่เชื่อมต่อเซิร์ฟเวอร์รับข้อมูล ไม่สามารถออกรหัสใบสั่งจองได้'
      );
      return;
    }

    const d = state.pendingDraft;
    const orderPayload = {
      studentName: d.studentName,
      year: d.studentYear,
      major: d.studentMajor,
      phone: d.studentPhone,
      deliveryMethod: d.deliveryMethod,
      pickupSlot: d.pickupSlot,
      transferAmount,
      transferDatetime,
      transferRef,
      slipFileName: state.slipFileMeta.name,
      slipDataUrl: state.slipFileMeta.dataUrl,
      slipHash: state.slipFileMeta.hash || '',
      qrTransRef: state.slipFileMeta.forensics?.botQr?.transRef || '',
      sendingBank: state.slipFileMeta.forensics?.botQr?.sendingBankName || '',
      ocrVerified: Boolean(state.slipLastOcrOk),
      slipScore: state.slipFileMeta.forensics?.score || 0,
      items: state.cart.map((item) => ({
        productId: item.productId,
        name: item.name,
        nameEn: item.nameEn,
        size: item.size || null,
        summary: formatCartItemSummary(item),
        qty: item.qty,
        unitPrice: item.unitPrice
      }))
    };

    let serverRes = null;
    try {
      serverRes = await window.EngSheetsSync.createOrder(orderPayload);
    } catch {
      confirmBtn.disabled = false;
      confirmBtn.textContent = prevBtnText;
      showToast(
        state.lang === 'en'
          ? 'Could not reach booking server. Please check internet connection and try again.'
          : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์รับจองได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง'
      );
      return;
    }

    if (!serverRes || !serverRes.ok) {
      confirmBtn.textContent = prevBtnText;
      if (serverRes && serverRes.outOfOrder) {
        if (window.__ENG_TIME_SYNC && Number.isFinite(serverRes.serverTimeMs)) {
          window.__ENG_TIME_SYNC.synced = true;
          window.__ENG_TIME_SYNC.serverMsAtSync = serverRes.serverTimeMs;
          window.__ENG_TIME_SYNC.perfAtSync = performance.now();
        }
        enforceScheduleLock(true);
        return;
      }
      if (serverRes && serverRes.duplicateSlip) {
        resetSlipVerification();
        showToast(
          state.lang === 'en'
            ? 'This bank slip or QR transaction was already used!'
            : 'สลิปหรือรหัสธุรกรรม QR นี้ถูกใช้แล้วในระบบ ไม่สามารถใช้ซ้ำได้'
        );
        return;
      }
      confirmBtn.disabled = false;
      showToast((serverRes && serverRes.error) || (state.lang === 'en' ? 'Order validation failed on server.' : 'ข้อมูลการสั่งจองไม่ผ่านการตรวจสอบจากเซิร์ฟเวอร์'));
      return;
    }

    const orderId = serverRes.orderId;
    const timestamp = serverRes.createdAt || new Date().toLocaleString('th-TH');
    const newOrder = {
      ...orderPayload,
      orderId,
      createdAt: timestamp,
      total: Number(serverRes.total || grandTotal),
      statusStep: 2,
      pickedUp: false,
      pickedUpAt: null,
      pickedUpBy: null,
      syncedToSheet: true
    };

    confirmBtn.textContent = prevBtnText;

    state.orders.unshift(newOrder);
    saveStorage(STORAGE_KEYS.MY_ORDERS, state.orders.slice(0, 10));
    logActivity(
      'order_confirmed',
      'order',
      `ยืนยันสั่งจองสำเร็จ ${orderId} ยอด ${newOrder.total} บาท [Server-Verified]`,
      true
    );

    state.cart = [];
    state.pendingDraft = null;
    state.slipFileMeta = null;
    state.slipVerified = false;
    state.lastReceiptOrder = newOrder;
    state.lastTrackedOrder = newOrder;
    saveStorage(STORAGE_KEYS.CART, state.cart);
    updateCartUI();

    renderReceipt(newOrder);
    renderTrackingResult(newOrder);
    showToast(
      state.lang === 'en'
        ? `Payment verified! Booking ID ${orderId} issued.`
        : `ยืนยันการโอนเงินและออกใบสั่งจอง ${orderId} เรียบร้อยแล้ว`
    );
  }

  function renderReceipt(order) {
    const paymentPanel = document.getElementById('paymentVerifyPanel');
    const receipt = document.getElementById('receiptSection');
    const isEn = state.lang === 'en';

    const itemsRows = order.items
      .map(
        (item) => `
        <tr>
          <td>
            <strong>${escapeHtml(getCartItemName(item))}</strong>
            <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(item.summary)}</div>
          </td>
          <td class="mono" style="text-align:center;">${item.qty}</td>
          <td class="mono" style="text-align:right;">${formatBaht(item.unitPrice * item.qty)}</td>
        </tr>
      `
      )
      .join('');

    const deliveryLabel =
      order.deliveryMethod === 'pickup'
        ? `${isEn ? 'Self-Pickup' : 'รับด้วยตนเอง'}: ${getPickupSlotLabel(order.pickupSlot)}`
        : `${isEn ? 'EMS Shipping' : 'จัดส่งพัสดุ EMS'}: ${order.pickupSlot}`;

    const slipThumbHtml = order.slipDataUrl
      ? `<img src="${order.slipDataUrl}" alt="Transfer Slip" style="width:68px;height:68px;object-fit:cover;border-radius:6px;border:1px solid var(--border);" />`
      : '';

    const bankTitle = isEn ? BANK_ACCOUNT_INFO.bankNameEn : BANK_ACCOUNT_INFO.bankNameTh;

    const syncBadge = order.syncedToSheet
      ? `<span class="badge badge-primary" style="margin-left:6px;">${isEn ? 'Synced to Google Sheet' : 'บันทึกลง Google Sheet แล้ว'}</span>`
      : '';

    receipt.innerHTML = `
      <div class="receipt-header">
        <div>
          <span class="badge badge-success" style="margin-bottom:6px;">${isEn ? 'Payment & Preliminary Slip Verified' : 'ชำระเงินและตรวจสอบสลิปเบื้องต้นเรียบร้อย'}</span>${syncBadge}
          <h3 style="font-size:1.2rem;color:var(--secondary);">${isEn ? 'Official Student Apparel & Gear Order Slip • Faculty of Engineering, RUTS (Mueang, Songkhla)' : 'ใบสั่งจองเสื้อและอุปกรณ์นักศึกษา คณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย อำเภอเมือง จังหวัดสงขลา'}</h3>
          <span style="font-size:0.84rem;color:var(--text-muted);">${isEn ? 'Order Date' : 'วันที่ทำรายการ'}: ${escapeHtml(order.createdAt)}</span>
        </div>
        <div style="text-align:right;">
          <span style="display:block;font-size:0.75rem;color:var(--text-muted);">${isEn ? 'Booking ID' : 'รหัสใบสั่งจอง (Booking ID)'}</span>
          <span class="receipt-id">${escapeHtml(order.orderId)}</span>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;font-size:0.88rem;margin-bottom:16px;padding:12px;background:var(--bg-page);border-radius:8px;">
        <div><strong>${isEn ? 'Student' : 'ผู้สั่งจอง'}:</strong> ${escapeHtml(order.studentName)}</div>
        <div><strong>${isEn ? 'Phone' : 'เบอร์ติดต่อ'}:</strong> <span class="mono">${escapeHtml(order.phone || order.phoneMasked || '-')}</span></div>
        <div style="grid-column:1/-1;"><strong>${isEn ? 'Year / Major' : 'ชั้นปี / สาขา'}:</strong> ${escapeHtml(order.year)} • ${escapeHtml(getMajorLabel(order.major))}</div>
        <div style="grid-column:1/-1;"><strong>${isEn ? 'Delivery' : 'การรับสินค้า'}:</strong> ${escapeHtml(deliveryLabel)}</div>
      </div>

      <div style="display:flex;align-items:center;gap:14px;padding:12px;border:1px solid #bae6fd;background:rgba(2,132,199,0.08);border-radius:8px;margin-bottom:16px;font-size:0.84rem;">
        ${slipThumbHtml}
        <div>
          <strong style="color:#0284c7;">${isEn ? 'Transfer Evidence' : 'หลักฐานการโอนเงิน'} (${escapeHtml(bankTitle)})</strong>
          <div>${isEn ? 'Account No.' : 'เลขที่บัญชี'}: <span class="mono">${escapeHtml(BANK_ACCOUNT_INFO.accountNumber)}</span></div>
          <div>${isEn ? 'Paid' : 'ยอดโอน'}: <strong class="mono">${formatBaht(order.transferAmount)}</strong> • ${isEn ? 'Time' : 'เวลาโอน'}: <span class="mono">${escapeHtml((order.transferDatetime || '').replace('T', ' '))}</span> • ${isEn ? 'Ref' : 'อ้างอิง'}: <span class="mono">${escapeHtml(order.transferRef)}</span></div>
          <div style="color:var(--text-muted);">${isEn ? 'Slip file' : 'ไฟล์สลิป'}: ${escapeHtml(order.slipFileName)}</div>
        </div>
      </div>

      <div class="table-wrap" style="margin-bottom:16px;">
        <table class="data-table">
          <thead>
            <tr>
              <th>${isEn ? 'Item' : 'รายการสินค้า'}</th>
              <th style="text-align:center;">${isEn ? 'Qty' : 'จำนวน'}</th>
              <th style="text-align:right;">${isEn ? 'Amount' : 'รวมเงิน'}</th>
            </tr>
          </thead>
          <tbody>${itemsRows}</tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-top:2px solid var(--border);margin-bottom:16px;">
        <strong>${isEn ? 'Total Paid' : 'ยอดชำระสุทธิทั้งสิ้น'}</strong>
        <strong style="font-size:1.3rem;color:var(--primary);">${formatBaht(order.total)}</strong>
      </div>

      <div class="no-print" style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" id="printReceiptBtn" class="btn btn-primary">${isEn ? 'Print / Save PDF' : 'พิมพ์ / บันทึกใบสั่งจอง (PDF)'}</button>
        <button type="button" id="trackThisOrderBtn" class="btn btn-outline">${isEn ? 'Track This Order' : 'ติดตามสถานะใบสั่งจองนี้'}</button>
        <button type="button" id="newOrderBtn" class="btn btn-ghost">${isEn ? 'Create New Order' : 'สั่งจองรายการใหม่'}</button>
      </div>
    `;

    paymentPanel.classList.add('hidden');
    receipt.classList.remove('hidden');

    document.getElementById('printReceiptBtn').addEventListener('click', () => {
      logActivity('receipt_print', 'order', `พิมพ์/บันทึกใบสั่งจอง ${order.orderId}`);
      window.print();
    });
    document.getElementById('trackThisOrderBtn').addEventListener('click', () => {
      logActivity('order_track_from_receipt', 'tracking', `กดติดตามใบจองจากใบเสร็จ ${order.orderId}`);
      document.getElementById('trackQueryInput').value = order.orderId;
      renderTrackingResult(order);
      document.getElementById('track').scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('newOrderBtn').addEventListener('click', () => {
      logActivity('order_new_start', 'order', 'เริ่มทำรายการสั่งจองใหม่');
      state.lastReceiptOrder = null;
      receipt.classList.add('hidden');
      document.getElementById('checkoutForm').reset();
      document.getElementById('slipVerifyForm').reset();
      document.getElementById('slipPreviewBox').classList.add('hidden');
      resetSlipVerification();
      document.getElementById('checkoutForm').classList.remove('hidden');
      toggleDeliveryFields();
    });
  }

  // ---------- Order Tracking ----------
  async function handleTrackSearch(queryRaw) {
    const query = queryRaw.trim().toUpperCase();
    const container = document.getElementById('trackResultContainer');

    if (!query) {
      state.lastTrackedOrder = null;
      container.innerHTML = `<p style="color:var(--danger);font-size:0.9rem;">${
        state.lang === 'en'
          ? 'Please enter a Booking ID (e.g., ENG-2570-00001-XXXX).'
          : 'กรุณาระบุรหัสใบจอง (Booking ID เช่น ENG-2570-00001-XXXX) ที่ต้องการค้นหา'
      }</p>`;
      return;
    }

    let found = null;
    if (window.EngSheetsSync && window.EngSheetsSync.isConfigured()) {
      container.innerHTML = `<p style="color:var(--text-muted);font-size:0.9rem;">${
        state.lang === 'en' ? 'Checking server records...' : 'กำลังตรวจสอบข้อมูลจากเซิร์ฟเวอร์...'
      }</p>`;
      try {
        const res = await window.EngSheetsSync.trackOrder(query);
        if (res && res.ok && res.order) {
          found = res.order;
        }
      } catch {
        // Fallback to session recent orders
      }
    }

    if (!found) {
      found = state.orders.find((o) => String(o.orderId || '').toUpperCase() === query);
    }

    if (!found) {
      logActivity('order_track_search', 'tracking', `ค้นหาสถานะ "${query}" -> ไม่พบข้อมูล`);
      state.lastTrackedOrder = null;
      container.innerHTML = `
        <div style="padding:18px;border-radius:8px;background:var(--danger-bg);color:var(--danger);font-size:0.9rem;">
          ${
            state.lang === 'en'
              ? `No booking record found for <strong class="mono">${escapeHtml(queryRaw)}</strong>. Please verify your exact Booking ID.`
              : `ไม่พบข้อมูลใบสั่งจองสำหรับรหัส <strong class="mono">${escapeHtml(queryRaw)}</strong> กรุณาตรวจสอบรหัสใบจองให้ครบถ้วน`
          }
        </div>
      `;
      return;
    }

    logActivity(
      'order_track_search',
      'tracking',
      `ค้นหาสถานะ "${query}" -> พบ ${found.orderId} (${found.pickedUp ? 'เบิกแล้ว' : 'ยังไม่เบิก'})`
    );
    state.lastTrackedOrder = found;
    renderTrackingResult(found);
  }

  function renderTrackingResult(order) {
    const container = document.getElementById('trackResultContainer');
    const isEn = state.lang === 'en';
    const isPickedUp = Boolean(order.pickedUp);
    const effectiveStep = isPickedUp ? 5 : order.statusStep;

    const steps = [
      {
        num: 1,
        title: isEn ? 'Order Submitted' : 'บันทึกข้อมูลสั่งจอง',
        sub: isEn ? 'Student details recorded' : 'กรอกข้อมูลผู้จองครบถ้วน'
      },
      {
        num: 2,
        title: isEn ? 'Slip Pre-Checked' : 'แนบสลิป & ตรวจเบื้องต้น',
        sub: isEn ? 'Pending staff verification' : 'รอเจ้าหน้าที่ตรวจสอบยอด'
      },
      {
        num: 3,
        title: isEn ? 'Preparing Items' : 'กำลังจัดเตรียมสินค้า',
        sub: isEn ? 'Packing shirts & kits' : 'จัดชุดเสื้อและอุปกรณ์ตามใบจอง'
      },
      {
        num: 4,
        title: isPickedUp
          ? isEn
            ? 'Picked Up (Completed)'
            : 'เบิกของ & ตัดระบบแล้ว'
          : isEn
            ? 'Ready for Pickup / Shipped'
            : 'พร้อมรับสินค้า / จัดส่ง',
        sub: isPickedUp
          ? `${isEn ? 'Deducted at' : 'ตัดระบบเมื่อ'} ${order.pickedUpAt || '-'}`
          : order.deliveryMethod === 'pickup'
            ? isEn
              ? 'Sriwitsawawittaya Bldg, 3rd Floor'
              : 'อาคารศรีวิศววิทยา ชั้น 3 คณะวิศวกรรมศาสตร์'
            : isEn
              ? 'Dispatched via EMS'
              : 'จัดส่งพัสดุแล้ว'
      }
    ];

    const stepperHtml = steps
      .map((s) => {
        let cls = '';
        if (s.num < effectiveStep) cls = 'done';
        else if (s.num === effectiveStep) cls = 'current';
        return `
          <div class="stepper-step ${cls}">
            <div class="stepper-dot">${s.num < effectiveStep ? '✓' : s.num}</div>
            <div class="stepper-label">${escapeHtml(s.title)}</div>
            <div class="stepper-sub">${escapeHtml(s.sub)}</div>
          </div>
        `;
      })
      .join('');

    const itemsList = order.items
      .map(
        (i) =>
          `<li style="margin-bottom:4px;"><strong>${escapeHtml(getCartItemName(i))}</strong> × ${i.qty} <span style="color:var(--text-muted);">(${escapeHtml(i.summary)})</span></li>`
      )
      .join('');

    const pickupBadgeHtml = isPickedUp
      ? `<span class="badge badge-success" style="margin-top:6px;">${isEn ? `Deducted & Picked Up (${escapeHtml(order.pickedUpAt || '')})` : `เบิกของและตัดระบบแล้ว (${escapeHtml(order.pickedUpAt || '')})`}</span>`
      : '';

    container.innerHTML = `
      <div style="border:1px solid var(--border);border-radius:10px;padding:18px;background:var(--bg-card);">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;padding-bottom:12px;border-bottom:1px solid var(--border);">
          <div>
            <span style="font-size:0.78rem;color:var(--text-muted);">${isEn ? 'Booking ID' : 'รหัสใบสั่งจอง'}</span>
            <h4 class="mono" style="font-size:1.15rem;color:var(--primary);">${escapeHtml(order.orderId)}</h4>
            ${pickupBadgeHtml}
          </div>
          <div style="text-align:right;font-size:0.86rem;">
            <div><strong>${escapeHtml(order.studentName)}</strong> (${escapeHtml(order.year || '')})</div>
            <div style="color:var(--text-muted);">${escapeHtml(getMajorLabel(order.major))}</div>
          </div>
        </div>

        <div class="stepper">${stepperHtml}</div>

        <div style="font-size:0.88rem;background:var(--bg-page);padding:14px;border-radius:8px;">
          <strong style="display:block;margin-bottom:6px;">${isEn ? `Ordered Items (Paid ${formatBaht(order.total)})` : `รายการที่สั่งจอง (ชำระแล้ว ${formatBaht(order.total)})`}</strong>
          <ul style="padding-left:18px;margin-bottom:8px;">${itemsList}</ul>
          <div style="color:var(--text-muted);"><strong>${isEn ? 'Slip Ref' : 'อ้างอิงสลิป'}:</strong> <span class="mono">${escapeHtml(order.transferRef || '-')}</span> • <strong>${isEn ? 'Pickup / Delivery' : 'จุดรับ/จัดส่ง'}:</strong> ${escapeHtml(getPickupSlotLabel(order.pickupSlot))}</div>
        </div>
      </div>
    `;
  }

  // ---------- Admin Portal (Purchase Summary CSV Export + Pickup Deduction) ----------
  function pureJsSha256(ascii) {
    const rightRotate = (val, amt) => (val >>> amt) | (val << (32 - amt));
    const maxWord = Math.pow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    let hash = (pureJsSha256.h = pureJsSha256.h || []);
    const k = (pureJsSha256.k = pureJsSha256.k || []);
    let primeCounter = k.length;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash;
      hash = hash.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = hash[0];
        const e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    pureJsSha256.h = [];
    return result;
  }

  async function sha256Hex(text) {
    if (window.crypto && window.crypto.subtle) {
      try {
        const data = new TextEncoder().encode(text);
        const buf = await window.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(buf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      } catch {
        // Fallback below
      }
    }
    const utf8 = unescape(encodeURIComponent(text));
    return pureJsSha256(utf8);
  }

  async function syncOrdersFromGoogleSheet(showFeedback = false) {
    if (!window.EngSheetsSync || !window.EngSheetsSync.isConfigured() || !state.adminToken) return;
    try {
      const [ordersRes, invRes] = await Promise.all([
        window.EngSheetsSync.fetchOrders(state.adminToken),
        window.EngSheetsSync.fetchInventory(state.adminToken).catch(() => null)
      ]);
      if (ordersRes && ordersRes.unauthorized) {
        state.adminAuthenticated = false;
        state.adminToken = '';
        try { sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY); } catch {}
        document.getElementById('adminDashboardView')?.classList.add('hidden');
        document.getElementById('adminLoginView')?.classList.remove('hidden');
        showToast(state.lang === 'en' ? 'Admin session expired. Please sign in again.' : 'เซสชันผู้ดูแลหมดอายุ กรุณาเข้าสู่ระบบใหม่');
        return;
      }
      if (ordersRes && ordersRes.ok && Array.isArray(ordersRes.orders)) {
        state.orders = ordersRes.orders;
      }
      if (invRes && invRes.ok && invRes.stockMap && typeof invRes.stockMap === 'object') {
        if (Object.keys(invRes.stockMap).length > 0) {
          state.stockMap = { ...state.stockMap, ...invRes.stockMap };
          saveStorage(STORAGE_KEYS.STOCK, state.stockMap);
        }
      }
      if (state.adminAuthenticated) renderAdminDashboard();
      if (showFeedback && ordersRes && ordersRes.ok) {
        showToast(
          state.lang === 'en'
            ? `Synced ${ordersRes.orders.length} orders & inventory from server`
            : `ซิงก์ข้อมูล ${ordersRes.orders.length} รายการและสต๊อกสินค้าจากระบบหลังบ้านแล้ว`
        );
      }
    } catch {
      if (showFeedback) {
        showToast(
          state.lang === 'en'
            ? 'Failed to sync from backend server'
            : 'ไม่สามารถดึงข้อมูลจากระบบหลังบ้านได้'
        );
      }
    }
  }

  function openAdminModal() {
    if (state.adminToken && !state.adminAuthenticated) {
      state.adminAuthenticated = true;
    }
    document.getElementById('adminLoginView').classList.toggle('hidden', state.adminAuthenticated);
    document.getElementById('adminDashboardView').classList.toggle('hidden', !state.adminAuthenticated);
    if (state.adminAuthenticated) {
      renderAdminDashboard();
      syncOrdersFromGoogleSheet(false);
    } else {
      document.getElementById('adminPasswordInput').value = '';
    }
    openOverlay('adminModal');
    if (!state.adminAuthenticated) {
      setTimeout(() => document.getElementById('adminPasswordInput')?.focus(), 100);
    }
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    const pwd = document.getElementById('adminPasswordInput').value;
    if (!pwd) return;
    if (!window.EngSheetsSync || !window.EngSheetsSync.isConfigured()) {
      showToast(state.lang === 'en' ? 'Backend Web App URL is not configured.' : 'ยังไม่ได้ตั้งค่า Backend Web App URL');
      return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    const prevLbl = submitBtn ? submitBtn.textContent : '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = state.lang === 'en' ? 'Verifying...' : 'กำลังตรวจสอบสิทธิ์...';
    }

    try {
      const digest = await sha256Hex(pwd);
      const res = await window.EngSheetsSync.adminLogin(digest);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevLbl;
      }

      if (res && res.ok && res.token) {
        state.adminAuthenticated = true;
        state.adminToken = res.token;
        try { sessionStorage.setItem(ADMIN_TOKEN_SESSION_KEY, res.token); } catch {}
        document.getElementById('adminLoginView').classList.add('hidden');
        document.getElementById('adminDashboardView').classList.remove('hidden');
        renderAdminDashboard();
        await syncOrdersFromGoogleSheet(false);
        logActivity('admin_login', 'admin', 'ผู้ดูแลระบบยืนยันสิทธิ์ผ่านเซิร์ฟเวอร์สำเร็จ', true);
        showToast(
          state.lang === 'en'
            ? 'Signed in as Faculty Administrator'
            : 'เข้าสู่ระบบผู้ดูแลระบบเรียบร้อยแล้ว'
        );
      } else if (res && res.notConfiguredSecurity) {
        showToast(
          state.lang === 'en'
            ? 'Run setupSecurityConfig() in Google Apps Script first to initialize admin credentials.'
            : 'โปรดเรียกฟังก์ชัน setupSecurityConfig() ใน Apps Script เพื่อตั้งรหัสผ่านแอดมินฝั่งเซิร์ฟเวอร์ก่อนใช้งาน'
        );
      } else {
        logActivity('admin_login_failed', 'admin', 'กรอกรหัสผ่านผู้ดูแลระบบไม่ถูกต้อง');
        showToast(
          state.lang === 'en' ? 'Incorrect administrator password' : 'รหัสผ่านผู้ดูแลระบบไม่ถูกต้อง'
        );
        document.getElementById('adminPasswordInput').select();
      }
    } catch {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevLbl;
      }
      showToast(
        state.lang === 'en'
          ? 'Could not reach authentication server'
          : 'ไม่สามารถเชื่อมต่อระบบยืนยันสิทธิ์หลังบ้านได้'
      );
    }
  }

  function getAllInventorySkus() {
    const skus = [];
    PRODUCT_CATALOG.forEach((p) => {
      const sizes = p.variants && Array.isArray(p.variants.sizes) && p.variants.sizes.length ? p.variants.sizes : ['-'];
      sizes.forEach((sz) => {
        skus.push({
          skuKey: `${p.id}::${sz}`,
          productId: p.id,
          code: p.code,
          nameTh: p.nameTh,
          nameEn: p.nameEn,
          size: sz
        });
      });
    });
    return skus;
  }

  function computeInventoryReport() {
    const skus = getAllInventorySkus();
    const orderStats = {};

    state.orders.forEach((order) => {
      (order.items || []).forEach((item) => {
        const sizeLabel = item.size || '-';
        const key = `${item.productId || item.name}::${sizeLabel}`;
        if (!orderStats[key]) {
          orderStats[key] = { reservedQty: 0, pickedUpQty: 0, totalAmount: 0 };
        }
        const qty = Number(item.qty || 0);
        orderStats[key].reservedQty += qty;
        if (order.pickedUp) orderStats[key].pickedUpQty += qty;
        orderStats[key].totalAmount += Number(item.unitPrice || 0) * qty;
      });
    });

    return skus.map((sku) => {
      const stats = orderStats[sku.skuKey] || { reservedQty: 0, pickedUpQty: 0, totalAmount: 0 };
      const preparedStock = Math.max(0, Number(state.stockMap[sku.skuKey] ?? 0));
      const remainingStock = preparedStock - stats.reservedQty;
      const restockNeeded = remainingStock < 0 ? Math.abs(remainingStock) : 0;
      const status = restockNeeded > 0 ? 'shortage' : remainingStock <= 5 ? 'low' : 'ok';
      return {
        ...sku,
        preparedStock,
        reservedQty: stats.reservedQty,
        pickedUpQty: stats.pickedUpQty,
        totalAmount: stats.totalAmount,
        remainingStock,
        restockNeeded,
        status
      };
    });
  }

  function downloadCsv(filename, headers, rows) {
    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const csvContent =
      '\uFEFF' +
      [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8;') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function getAdminOrderStatusBadge(order, isEn) {
    if (order.pickedUp) {
      return `<span class="badge badge-success">${isEn ? 'Picked Up / Deducted' : 'เบิกของ/ตัดระบบแล้ว'}</span>`;
    }
    if (order.statusStep >= 4) {
      return `<span class="badge badge-primary">${isEn ? 'Ready for Pickup' : 'พร้อมรับสินค้า'}</span>`;
    }
    if (order.statusStep === 3) {
      return `<span class="badge badge-accent">${isEn ? 'Preparing' : 'กำลังจัดเตรียม'}</span>`;
    }
    return `<span class="badge badge-dark">${isEn ? 'Pending Check' : 'รอตรวจสอบสลิป'}</span>`;
  }

  function renderAdminDashboard() {
    const dash = document.getElementById('adminDashboardView');
    if (!dash) return;
    const isEn = state.lang === 'en';

    const totalOrders = state.orders.length;
    const totalRevenue = state.orders.reduce((s, o) => s + Number(o.total || 0), 0);
    const pickedUpCount = state.orders.filter((o) => o.pickedUp).length;
    const pendingPickupCount = totalOrders - pickedUpCount;

    const inventoryRows = computeInventoryReport();
    const shortageItems = inventoryRows.filter((r) => r.restockNeeded > 0);
    const totalPrepared = inventoryRows.reduce((s, r) => s + r.preparedStock, 0);
    const totalReservedUnits = inventoryRows.reduce((s, r) => s + r.reservedQty, 0);

    const stockAlertHtml =
      shortageItems.length > 0
        ? `
        <div id="adminStockAlertBanner" class="admin-stock-alert">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:8px;">
            <div>
              <strong>⚠ ${
                isEn
                  ? `Stock Shortage Alert! ${shortageItems.length} item(s) have reservations exceeding prepared stock — please order more to replenish:`
                  : `แจ้งเตือนสต๊อกสินค้าไม่พอ! พบ ${shortageItems.length} รายการที่มียอดสั่งจองเกินกว่าสต๊อกที่มีอยู่ กรุณาสั่งของเพิ่มเพื่อเติมสต๊อก:`
              }</strong>
            </div>
            <button type="button" id="adminExportRestockBtn" class="btn btn-primary btn-sm no-print" style="background:#dc2626;">
              ${isEn ? 'Download Restock List (CSV)' : 'โหลดรายการต้องสั่งเพิ่ม (CSV)'}
            </button>
          </div>
          <ul style="padding-left:18px;margin:0;">
            ${shortageItems
              .map(
                (r) =>
                  `<li><strong>${escapeHtml(isEn ? r.nameEn : r.nameTh)}</strong> (${isEn ? 'Size' : 'ไซส์'} <span class="mono">${escapeHtml(r.size)}</span>): ${
                    isEn
                      ? `Prepared ${r.preparedStock}, Reserved ${r.reservedQty} → <strong>Order +${r.restockNeeded} more</strong>`
                      : `เตรียมไว้ ${r.preparedStock} • จองเข้ามา ${r.reservedQty} → <strong>ต้องสั่งเพิ่ม ${r.restockNeeded} ชิ้น</strong>`
                  }</li>`
              )
              .join('')}
          </ul>
        </div>`
        : `
        <div id="adminStockAlertBanner" class="admin-stock-ok">
          <strong>✓ ${
            isEn
              ? 'All product stock levels are sufficient for current reservations.'
              : 'สต๊อกสินค้าทุกรายการเพียงพอต่อยอดสั่งจองในระบบขณะนี้'
          }</strong>
        </div>`;

    const inventoryTableRows = inventoryRows
      .map((r) => {
        const rowClass = r.restockNeeded > 0 ? 'stock-row-shortage' : '';
        const statusBadge =
          r.status === 'shortage'
            ? `<span class="badge" style="background:var(--danger-bg);color:var(--danger);">⚠ ${
                isEn ? `Order +${r.restockNeeded}` : `เกินสต๊อก! สั่งเพิ่ม ${r.restockNeeded}`
              }</span>`
            : r.status === 'low'
              ? `<span class="badge badge-accent">${isEn ? `Low (${r.remainingStock} left)` : `ใกล้หมด (เหลือ ${r.remainingStock})`}</span>`
              : `<span class="badge badge-success">✓ ${isEn ? `OK (${r.remainingStock} left)` : `เพียงพอ (เหลือ ${r.remainingStock})`}</span>`;

        return `
          <tr class="${rowClass}">
            <td class="mono" style="font-size:0.78rem;">${escapeHtml(r.code)}</td>
            <td><strong>${escapeHtml(isEn ? r.nameEn : r.nameTh)}</strong></td>
            <td class="mono">${escapeHtml(r.size)}</td>
            <td class="no-print">
              <input type="number" min="0" max="99999" class="stock-input-cell" data-stock-input="${escapeHtml(r.skuKey)}" value="${r.preparedStock}" aria-label="Stock ${escapeHtml(r.skuKey)}" />
            </td>
            <td class="mono"><strong>${r.reservedQty}</strong></td>
            <td class="mono">${r.pickedUpQty}</td>
            <td class="mono" style="font-weight:700;color:${r.remainingStock < 0 ? 'var(--danger)' : 'var(--success)'};">${r.remainingStock}</td>
            <td>${statusBadge}</td>
          </tr>
        `;
      })
      .join('');

    const filteredOrders = state.orders.filter((o) => {
      if (state.adminFilter === 'pickedup') return Boolean(o.pickedUp);
      if (state.adminFilter === 'pending') return !o.pickedUp && o.statusStep < 4;
      if (state.adminFilter === 'ready') return !o.pickedUp && o.statusStep >= 4;
      return true;
    });

    const ordersTableRows = filteredOrders
      .map((o) => {
        const itemsText = (o.items || []).map((i) => `${getCartItemName(i)} (${i.size || '-'}) ×${i.qty}`).join(', ');
        const scoreTag = o.slipScore ? `<div class="mono" style="font-size:0.72rem;color:var(--text-muted);">Slip Score: ${o.slipScore}/100</div>` : '';
        return `
          <tr>
            <td class="mono"><strong>${escapeHtml(o.orderId)}</strong>${scoreTag}</td>
            <td>
              <div>${escapeHtml(o.studentName)}</div>
              <div class="mono" style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(o.phone || o.phoneMasked || '-')}</div>
            </td>
            <td style="font-size:0.8rem;">${escapeHtml(itemsText)}</td>
            <td class="mono">${formatBaht(o.total)}</td>
            <td>${getAdminOrderStatusBadge(o, isEn)}</td>
            <td class="no-print">
              <div style="display:flex;gap:4px;flex-wrap:wrap;">
                ${
                  !o.pickedUp
                    ? `<button type="button" class="btn btn-primary btn-sm" data-admin-deduct="${escapeHtml(o.orderId)}">${isEn ? 'Deduct' : 'ตัดเบิกของ'}</button>`
                    : `<span class="mono" style="font-size:0.74rem;color:var(--success);">${escapeHtml(o.pickedUpAt || '')}</span>`
                }
                ${
                  !o.pickedUp && o.statusStep < 4
                    ? `<button type="button" class="btn btn-outline btn-sm" data-admin-ready="${escapeHtml(o.orderId)}">${isEn ? 'Mark Ready' : 'พร้อมรับ'}</button>`
                    : ''
                }
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    const selectedOrder = state.adminSelectedOrderId
      ? state.orders.find((o) => o.orderId === state.adminSelectedOrderId)
      : null;

    const sheetConnected = window.EngSheetsSync && window.EngSheetsSync.isConfigured();
    const savedSheetUrl = window.EngSheetsSync ? window.EngSheetsSync.getAppsScriptUrl() : '';

    dash.innerHTML = `
      <div class="admin-section-header no-print">
        <div>
          <strong style="color:var(--secondary);">${escapeHtml(isEn ? ADMIN_CONFIG.roleTitleEn : ADMIN_CONFIG.roleTitleTh)}</strong>
          <div style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml(isEn ? ADMIN_CONFIG.officeLocationEn : ADMIN_CONFIG.officeLocationTh)}</div>
        </div>
        <button type="button" id="adminLogoutBtn" class="btn btn-outline btn-sm">${escapeHtml(t('adminLogoutBtn'))}</button>
      </div>

      <!-- 0. Backend Security & Connection Status -->
      <div class="admin-section no-print">
        <div class="admin-section-header">
          <div>
            <h4 style="color:var(--secondary);">
              ${isEn ? 'Backend Connection & Session Security' : 'การเชื่อมต่อระบบหลังบ้าน (Authenticated Session)'}
              <span class="badge ${sheetConnected && state.adminToken ? 'badge-success' : 'badge-accent'}" style="margin-left:6px;">
                ${sheetConnected && state.adminToken ? (isEn ? 'Authenticated' : 'ยืนยันสิทธิ์แล้ว') : isEn ? 'Local Only' : 'โหมดในเครื่อง'}
              </span>
            </h4>
            <p style="font-size:0.8rem;color:var(--text-muted);">
              ${
                isEn
                  ? 'Database IDs and credentials are protected server-side via Apps Script ScriptProperties & token authentication.'
                  : 'รหัสฐานข้อมูลและรหัสผ่านถูกจัดเก็บฝั่งเซิร์ฟเวอร์ (Apps Script ScriptProperties) และป้องกันสิทธิ์ด้วย Session Token'
              }
            </p>
          </div>
          ${
            sheetConnected
              ? `<button type="button" id="adminSyncSheetBtn" class="btn btn-outline btn-sm">${isEn ? 'Sync Latest from Sheet' : 'ซิงก์ข้อมูลล่าสุดจาก Sheet'}</button>`
              : ''
          }
        </div>
        <form id="adminSheetConfigForm" class="track-search-bar" style="margin-bottom:8px;">
          <input type="url" id="adminAppsScriptUrlInput" class="form-control mono" placeholder="https://script.google.com/macros/s/.../exec" value="${escapeHtml(savedSheetUrl)}" />
          <button type="submit" class="btn btn-primary btn-sm">${isEn ? 'Save & Auto-Create Schema' : 'บันทึก & สร้างตารางอัตโนมัติ'}</button>
        </form>
        <p style="font-size:0.76rem;color:var(--text-muted);">
          ${
            isEn
              ? 'Deploy google-apps-script/Code.gs inside your Google Sheet as a Web App (Anyone), paste the /exec URL above, and click Save to auto-create Orders, OrderItems & PurchaseSummary tabs.'
              : 'นำไฟล์ google-apps-script/Code.gs ไปวางใน Extensions > Apps Script ของ Google Sheet แล้วกด Deploy Web App (Anyone) จากนั้นนำลิงก์ /exec มาวางเพื่อสร้างชีต Orders, OrderItems และ PurchaseSummary อัตโนมัติ'
          }
        </p>
      </div>

      <div class="admin-kpi-grid">
        <div class="admin-kpi-card">
          <div class="admin-kpi-val">${totalOrders}</div>
          <div class="admin-kpi-lbl">${isEn ? 'Total Orders' : 'ใบสั่งจองทั้งหมด'}</div>
        </div>
        <div class="admin-kpi-card">
          <div class="admin-kpi-val">${formatBaht(totalRevenue)}</div>
          <div class="admin-kpi-lbl">${isEn ? 'Total Amount' : 'ยอดรวมทั้งหมด'}</div>
        </div>
        <div class="admin-kpi-card">
          <div class="admin-kpi-val">${totalPrepared} / ${totalReservedUnits}</div>
          <div class="admin-kpi-lbl">${isEn ? 'Prepared / Reserved Units' : 'สต๊อกเตรียมไว้ / ตัดจ่ายยอดจอง'}</div>
        </div>
        <div class="admin-kpi-card">
          <div class="admin-kpi-val" style="color:${shortageItems.length > 0 ? 'var(--danger)' : 'var(--success)'};">${shortageItems.length}</div>
          <div class="admin-kpi-lbl">${isEn ? 'SKUs Needing Restock' : 'รายการที่ต้องสั่งเพิ่ม'}</div>
        </div>
      </div>

      ${stockAlertHtml}

      <!-- 1. Stock Preparation, Auto Deduction & Restock Alerts (All 31 SKUs) -->
      <div class="admin-section">
        <div class="admin-section-header">
          <div>
            <h4 style="color:var(--secondary);">${isEn ? '1. Inventory Preparation, Reservation Deduction & Restock Alerts (All Items)' : '1. เตรียมสต๊อกสินค้า ตัดจ่ายอัตโนมัติ & แจ้งเตือนสั่งของเพิ่ม (สินค้าทุกรายการ)'}</h4>
            <p style="font-size:0.8rem;color:var(--text-muted);">${
              isEn
                ? 'Enter prepared stock per item/size and click Save. Stock deducts automatically as reservations arrive and alerts when orders exceed stock.'
                : 'กรอกจำนวนสต๊อกที่เตรียมไว้แล้วกด "บันทึกสต๊อก" ระบบจะตัดจ่ายตามยอดสั่งจองที่เข้ามาและแจ้งเตือนทันทีเมื่อยอดจองเกินสต๊อก'
            }</p>
          </div>
          <div class="admin-toolbar no-print">
            <button type="button" id="adminSaveStockBtn" class="btn btn-accent btn-sm">${isEn ? 'Save Prepared Stock' : 'บันทึกสต๊อกที่เตรียมไว้'}</button>
            <button type="button" id="adminExportSummaryBtn" class="btn btn-primary btn-sm">${isEn ? 'Download Inventory (CSV)' : 'โหลดรายงานสต๊อก (CSV)'}</button>
            <button type="button" id="adminExportOrdersBtn" class="btn btn-outline btn-sm">${isEn ? 'Download All Orders (CSV)' : 'โหลดใบสั่งจองทั้งหมด (CSV)'}</button>
            <button type="button" id="adminPrintBtn" class="btn btn-ghost btn-sm">${isEn ? 'Print' : 'พิมพ์สรุปยอด'}</button>
          </div>
        </div>
        <div class="table-wrap" style="max-height:380px;overflow-y:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>${isEn ? 'Code' : 'รหัส'}</th>
                <th>${isEn ? 'Product' : 'รายการสินค้า'}</th>
                <th>${isEn ? 'Size' : 'ไซส์'}</th>
                <th class="no-print">${isEn ? 'Prepared Stock' : 'สต๊อกเตรียมไว้'}</th>
                <th>${isEn ? 'Reserved (Deducted)' : 'ตัดจ่ายยอดจอง'}</th>
                <th>${isEn ? 'Picked Up' : 'เบิกส่งมอบแล้ว'}</th>
                <th>${isEn ? 'Remaining' : 'คงเหลือสุทธิ'}</th>
                <th>${isEn ? 'Alert Status' : 'สถานะ / สั่งเพิ่ม'}</th>
              </tr>
            </thead>
            <tbody>${inventoryTableRows}</tbody>
          </table>
        </div>
      </div>

      <!-- 2. Pickup Verification & Deduction -->
      <div class="admin-section no-print">
        <div class="admin-section-header">
          <div>
            <h4 style="color:var(--secondary);">${isEn ? '2. Pickup Verification & System Deduction' : '2. ตรวจสอบรหัสสั่งจองเพื่อขอเบิกของและตัดระบบ'}</h4>
            <p style="font-size:0.8rem;color:var(--text-muted);">${isEn ? 'Enter Booking ID (e.g. ENG-2570-00001-XXXX) presented by the recipient to verify items and deduct.' : 'กรอกรหัสสั่งจอง (Booking ID เช่น ENG-2570-00001-XXXX) ที่ผู้มารับยื่นเพื่อตรวจสอบรายการและกดตัดระบบ'}</p>
          </div>
        </div>
        <form id="adminPickupForm" class="track-search-bar" style="margin-bottom:12px;">
          <input type="text" id="adminPickupQuery" class="form-control mono" placeholder="${isEn ? 'Enter Booking ID...' : 'ระบุรหัสใบสั่งจอง (Booking ID)...'}" value="${escapeHtml(selectedOrder ? selectedOrder.orderId : '')}" />
          <button type="submit" class="btn btn-accent">${isEn ? 'Lookup Order' : 'ตรวจสอบใบจอง'}</button>
        </form>
        <div id="adminPickupResult">
          ${renderAdminPickupDetail(selectedOrder, isEn)}
        </div>
      </div>

      <!-- 3. All Orders Management Table -->
      <div class="admin-section">
        <div class="admin-section-header">
          <h4 style="color:var(--secondary);">${isEn ? '3. All Reservations' : '3. รายการใบสั่งจองทั้งหมด'}</h4>
          <div class="filter-tabs no-print">
            <button type="button" class="filter-tab ${state.adminFilter === 'all' ? 'active' : ''}" data-admin-filter="all">${isEn ? 'All' : 'ทั้งหมด'}</button>
            <button type="button" class="filter-tab ${state.adminFilter === 'pending' ? 'active' : ''}" data-admin-filter="pending">${isEn ? 'Preparing' : 'รอตรวจ/เตรียมของ'}</button>
            <button type="button" class="filter-tab ${state.adminFilter === 'ready' ? 'active' : ''}" data-admin-filter="ready">${isEn ? 'Ready' : 'พร้อมรับ/ยังไม่เบิก'}</button>
            <button type="button" class="filter-tab ${state.adminFilter === 'pickedup' ? 'active' : ''}" data-admin-filter="pickedup">${isEn ? 'Deducted' : 'เบิกของแล้ว'}</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${isEn ? 'Booking ID' : 'รหัสใบจอง'}</th>
                <th>${isEn ? 'Student' : 'ผู้สั่งจอง'}</th>
                <th>${isEn ? 'Items' : 'รายการสินค้า'}</th>
                <th>${isEn ? 'Total' : 'ยอดโอน'}</th>
                <th>${isEn ? 'Status' : 'สถานะ'}</th>
                <th class="no-print">${isEn ? 'Action' : 'จัดการ / ตัดเบิก'}</th>
              </tr>
            </thead>
            <tbody>${ordersTableRows || `<tr><td colspan="6" style="text-align:center;">${isEn ? 'No matching orders' : 'ไม่พบรายการในตัวกรองนี้'}</td></tr>`}</tbody>
          </table>
        </div>
      </div>

      <!-- 4. Chatbot Q&A Logs -->
      <div class="admin-section no-print">
        <div class="admin-section-header">
          <div>
            <h4 style="color:var(--secondary);">${isEn ? '4. Chatbot Q&A Logs' : '4. ระบบเก็บข้อมูลการถาม–ตอบ Chatbot (ChatLogs)'}</h4>
            <p style="font-size:0.8rem;color:var(--text-muted);">${
              isEn
                ? 'Automatically logs every question and bot answer to localStorage and Google Sheet (ChatLogs tab).'
                : 'บันทึกทุกคำถามและคำตอบของ Chatbot อัตโนมัติลงในเครื่องและ Google Sheet (ชีต ChatLogs)'
            }</p>
          </div>
          <div class="admin-toolbar">
            ${
              sheetConnected
                ? `<button type="button" id="adminSyncChatLogsBtn" class="btn btn-outline btn-sm">${isEn ? 'Sync ChatLogs' : 'ซิงก์ประวัติแชทจาก Sheet'}</button>`
                : ''
            }
            <button type="button" id="adminExportChatBtn" class="btn btn-primary btn-sm">${isEn ? 'Download ChatLogs (CSV)' : 'โหลดประวัติแชท (CSV)'}</button>
          </div>
        </div>
        <div class="table-wrap" style="max-height:300px;overflow-y:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>${isEn ? 'Time' : 'วัน–เวลา'}</th>
                <th>${isEn ? 'Lang' : 'ภาษา'}</th>
                <th>${isEn ? 'Question' : 'คำถาม'}</th>
                <th>${isEn ? 'Answer' : 'คำตอบ'}</th>
                <th>${isEn ? 'Intent / Scope' : 'หมวดหมู่ / ขอบเขต'}</th>
              </tr>
            </thead>
            <tbody>${
              (window.EngChatbot?.getLogs ? window.EngChatbot.getLogs() : [])
                .slice(0, 30)
                .map(
                  (c) => `
                  <tr>
                    <td class="mono" style="font-size:0.75rem;white-space:nowrap;">${escapeHtml(c.timestamp)}</td>
                    <td class="mono">${escapeHtml(String(c.lang || 'th').toUpperCase())}</td>
                    <td style="font-size:0.82rem;"><strong>${escapeHtml(c.question)}</strong></td>
                    <td style="font-size:0.78rem;color:var(--text-muted);max-width:340px;">${escapeHtml(
                      String(c.answer || '').slice(0, 140) + (String(c.answer || '').length > 140 ? '...' : '')
                    )}</td>
                    <td>
                      <span class="badge ${c.inScope ? 'badge-success' : 'badge-accent'}">${escapeHtml(
                        c.inScope ? c.matchedIntent || 'in-scope' : 'out-of-scope'
                      )}</span>
                    </td>
                  </tr>`
                )
                .join('') ||
              `<tr><td colspan="5" style="text-align:center;">${isEn ? 'No chatbot Q&A logs yet.' : 'ยังไม่มีประวัติการถาม–ตอบใน Chatbot'}</td></tr>`
            }</tbody>
          </table>
        </div>
      </div>

      <!-- 5. Website Activity Logfile -->
      ${(() => {
        const allActivityLogs = window.EngActivityLog?.getLogs ? window.EngActivityLog.getLogs() : [];
        const categories = [
          { id: 'all', th: `ทั้งหมด (${allActivityLogs.length})`, en: `All (${allActivityLogs.length})` },
          { id: 'catalog', th: 'เลือกดูสินค้า', en: 'Catalog' },
          { id: 'cart', th: 'ตะกร้า', en: 'Cart' },
          { id: 'order', th: 'สั่งจอง', en: 'Order' },
          { id: 'payment', th: 'ชำระเงิน/สลิป', en: 'Payment' },
          { id: 'tracking', th: 'ติดตามสถานะ', en: 'Tracking' },
          { id: 'chatbot', th: 'Chatbot', en: 'Chatbot' },
          { id: 'ui', th: 'UI/นำทาง', en: 'UI/Nav' },
          { id: 'admin', th: 'Admin', en: 'Admin' }
        ];
        const filteredActivity = allActivityLogs.filter((l) =>
          state.activityFilter === 'all' ? true : l.category === state.activityFilter
        );
        return `
      <div class="admin-section no-print">
        <div class="admin-section-header">
          <div>
            <h4 style="color:var(--secondary);">${isEn ? '5. Website Activity Logfile (ActivityLogs)' : '5. บันทึก Logfile ทุกกิจกรรมบนเว็บไซต์ (ActivityLogs)'}</h4>
            <p style="font-size:0.8rem;color:var(--text-muted);">${
              isEn
                ? `Records every selection across catalog, cart, checkout, tracking, FAQ, UI, chatbot & admin (${allActivityLogs.length} entries stored locally, synced to Sheet ActivityLogs).`
                : `บันทึกทุกการเลือกและกิจกรรมบนหน้าเว็บ (สินค้า, ตะกร้า, สั่งจอง, สลิป, ติดตาม, แชท, UI, Admin) จำนวน ${allActivityLogs.length} รายการ พร้อมส่งออกเป็นไฟล์ .log`
            }</p>
          </div>
          <div class="admin-toolbar">
            ${
              sheetConnected
                ? `<button type="button" id="adminSyncActivityLogsBtn" class="btn btn-outline btn-sm">${isEn ? 'Sync Logs' : 'ซิงก์ Log จาก Sheet'}</button>`
                : ''
            }
            <button type="button" id="adminDownloadLogfileBtn" class="btn btn-primary btn-sm">${isEn ? 'Download Logfile (.log)' : 'ดาวน์โหลด Logfile (.log)'}</button>
            <button type="button" id="adminExportActivityCsvBtn" class="btn btn-outline btn-sm">${isEn ? 'Export CSV' : 'โหลด Activity (CSV)'}</button>
            <button type="button" id="adminClearActivityLogsBtn" class="btn btn-ghost btn-sm">${isEn ? 'Clear Local Logs' : 'ล้าง Log ในเครื่อง'}</button>
          </div>
        </div>
        <div class="filter-tabs" style="margin-bottom:10px;flex-wrap:wrap;">
          ${categories
            .map(
              (c) =>
                `<button type="button" class="filter-tab ${state.activityFilter === c.id ? 'active' : ''}" data-activity-filter="${escapeHtml(c.id)}">${escapeHtml(isEn ? c.en : c.th)}</button>`
            )
            .join('')}
        </div>
        <div class="table-wrap" style="max-height:320px;overflow-y:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>${isEn ? 'Timestamp' : 'วัน–เวลา'}</th>
                <th>${isEn ? 'Category' : 'หมวด'}</th>
                <th>${isEn ? 'Event' : 'กิจกรรม'}</th>
                <th>${isEn ? 'Selection / Detail' : 'รายละเอียดการเลือก'}</th>
                <th>${isEn ? 'Context' : 'สภาพแวดล้อม'}</th>
              </tr>
            </thead>
            <tbody>${
              filteredActivity
                .slice(0, 50)
                .map(
                  (l) => `
                  <tr>
                    <td class="mono" style="font-size:0.74rem;white-space:nowrap;">${escapeHtml(l.timestamp)}</td>
                    <td><span class="badge badge-dark">${escapeHtml(l.category || 'general')}</span></td>
                    <td class="mono" style="font-size:0.76rem;">${escapeHtml(l.event)}</td>
                    <td style="font-size:0.81rem;">${escapeHtml(l.detail)}</td>
                    <td class="mono" style="font-size:0.73rem;color:var(--text-muted);white-space:nowrap;">${escapeHtml(String(l.lang || 'th').toUpperCase())} / ${escapeHtml(l.theme || 'light')}</td>
                  </tr>`
                )
                .join('') ||
              `<tr><td colspan="5" style="text-align:center;">${isEn ? 'No activity logs in this filter yet.' : 'ยังไม่มีบันทึกกิจกรรมในหมวดหมู่นี้'}</td></tr>`
            }</tbody>
          </table>
        </div>
      </div>`;
      })()}
    `;

    bindAdminDashboardEvents();
  }

  function renderAdminPickupDetail(order, isEn) {
    if (!order) {
      return `<p style="font-size:0.84rem;color:var(--text-muted);">${
        isEn ? 'Enter a Booking ID above to inspect items and deduct from the system.' : 'กรุณากรอกรหัสใบจองด้านบนเพื่อตรวจสอบรายละเอียดสำหรับเบิกของ'
      }</p>`;
    }

    const itemsHtml = (order.items || [])
      .map((i) => `<li><strong>${escapeHtml(getCartItemName(i))}</strong> × ${i.qty} <span style="color:var(--text-muted);">(${escapeHtml(i.summary)})</span></li>`)
      .join('');

    if (order.pickedUp) {
      return `
        <div style="padding:14px;border-radius:8px;background:var(--success-bg);border:1px solid #10b981;font-size:0.88rem;">
          <strong style="color:#065f46;">✓ ${isEn ? 'Already Picked Up & Deducted' : 'ใบสั่งจองนี้เบิกของและตัดระบบแล้ว'}</strong>
          <div style="margin-top:4px;"><strong>${escapeHtml(order.orderId)}</strong> • ${escapeHtml(order.studentName)} (<span class="mono">${escapeHtml(order.phone || order.phoneMasked || '-')}</span>)</div>
          <div>${isEn ? 'Deducted at' : 'วันเวลาที่ตัดระบบ'}: <span class="mono">${escapeHtml(order.pickedUpAt || '-')}</span></div>
          <ul style="padding-left:18px;margin-top:6px;">${itemsHtml}</ul>
        </div>
      `;
    }

    return `
      <div style="padding:14px;border-radius:8px;background:var(--bg-page);border:1.5px solid var(--primary);font-size:0.88rem;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <div>
            <strong class="mono" style="font-size:1.05rem;color:var(--primary);">${escapeHtml(order.orderId)}</strong>
            <span> • ${escapeHtml(order.studentName)} (<span class="mono">${escapeHtml(order.phone || order.phoneMasked || '-')}</span>)</span>
          </div>
          <span class="badge badge-accent">${isEn ? `Paid ${formatBaht(order.total)}` : `ชำระแล้ว ${formatBaht(order.total)}`}</span>
        </div>
        <ul style="padding-left:18px;margin-bottom:12px;">${itemsHtml}</ul>
        <button type="button" class="btn btn-primary" data-admin-deduct="${escapeHtml(order.orderId)}">
          ${isEn ? 'Confirm Pickup & Deduct Order' : 'ยืนยันเบิกของ / ตัดระบบรับสินค้าแล้ว'}
        </button>
      </div>
    `;
  }

  async function deductOrderPickup(orderId) {
    const order = state.orders.find((o) => o.orderId === orderId);
    if (!order || order.pickedUp) return;

    const now = new Date();
    const ts = `${now.toLocaleDateString('th-TH')} ${now.toTimeString().slice(0, 5)}`;
    order.pickedUp = true;
    order.pickedUpAt = ts;
    order.pickedUpBy = ADMIN_CONFIG.roleTitleTh;
    order.statusStep = 4;

    logActivity('admin_pickup_deduct', 'admin', `ตัดระบบเบิกสินค้า ${order.orderId}`, true);
    state.adminSelectedOrderId = order.orderId;
    if (state.lastTrackedOrder && state.lastTrackedOrder.orderId === order.orderId) {
      renderTrackingResult(order);
    }
    renderAdminDashboard();

    if (window.EngSheetsSync && window.EngSheetsSync.isConfigured() && state.adminToken) {
      try {
        await window.EngSheetsSync.deductPickup(order.orderId, ts, order.pickedUpBy, state.adminToken);
      } catch {
        // Error syncing pickup deduction
      }
    }

    showToast(
      state.lang === 'en'
        ? `Order ${order.orderId} marked as picked up & deducted.`
        : `ตัดระบบการเบิกของสำหรับ ${order.orderId} เรียบร้อยแล้ว`
    );
  }

  function bindAdminDashboardEvents() {
    const dash = document.getElementById('adminDashboardView');
    if (!dash) return;

    document.getElementById('adminLogoutBtn')?.addEventListener('click', () => {
      logActivity('admin_logout', 'admin', 'ผู้ดูแลระบบออกจากระบบ', true);
      if (state.adminToken) {
        window.EngSheetsSync?.adminLogout?.(state.adminToken).catch(() => {});
      }
      state.adminAuthenticated = false;
      state.adminToken = '';
      state.adminSelectedOrderId = null;
      state.orders = loadStorage(STORAGE_KEYS.MY_ORDERS, []);
      try { sessionStorage.removeItem(ADMIN_TOKEN_SESSION_KEY); } catch {}
      document.getElementById('adminDashboardView').classList.add('hidden');
      document.getElementById('adminLoginView').classList.remove('hidden');
      document.getElementById('adminPasswordInput').value = '';
    });

    document.getElementById('adminSaveStockBtn')?.addEventListener('click', async () => {
      const inputs = dash.querySelectorAll('[data-stock-input]');
      inputs.forEach((inp) => {
        const key = inp.getAttribute('data-stock-input');
        const val = Math.max(0, Math.floor(Number(inp.value) || 0));
        state.stockMap[key] = val;
      });
      saveStorage(STORAGE_KEYS.STOCK, state.stockMap);
      const report = computeInventoryReport();
      const shortages = report.filter((r) => r.restockNeeded > 0);
      logActivity(
        'admin_stock_save',
        'admin',
        `บันทึกสต๊อก ${report.length} รายการ (ขาดสต๊อก ${shortages.length} รายการ)`,
        true
      );
      renderAdminDashboard();

      if (window.EngSheetsSync && window.EngSheetsSync.isConfigured() && state.adminToken) {
        try {
          await window.EngSheetsSync.saveInventory(
            report.map((r) => ({
              skuKey: r.skuKey,
              productId: r.productId,
              productName: r.nameTh,
              size: r.size,
              preparedStock: r.preparedStock
            })),
            state.adminToken
          );
        } catch {
          // Saved locally in localStorage
        }
      }

      if (shortages.length > 0) {
        showToast(
          state.lang === 'en'
            ? `Stock saved! Alert: ${shortages.length} item(s) still need restocking.`
            : `บันทึกสต๊อกแล้ว! แจ้งเตือน: ยังมี ${shortages.length} รายการที่ยอดจองเกินสต๊อก ต้องสั่งเพิ่ม`
        );
      } else {
        showToast(
          state.lang === 'en'
            ? 'Prepared stock saved! All items are sufficient.'
            : 'บันทึกสต๊อกที่เตรียมไว้เรียบร้อย สินค้าทุกรายการเพียงพอ'
        );
      }
    });

    document.getElementById('adminExportRestockBtn')?.addEventListener('click', () => {
      const shortages = computeInventoryReport().filter((r) => r.restockNeeded > 0);
      const rows = shortages.map((r) => [
        r.code,
        r.nameTh,
        r.size,
        r.preparedStock,
        r.reservedQty,
        r.remainingStock,
        r.restockNeeded
      ]);
      downloadCsv(
        'ruts-eng-restock-alert.csv',
        ['รหัส', 'รายการสินค้า', 'ไซส์', 'สต๊อกเตรียมไว้', 'ยอดจองตัดจ่าย', 'คงเหลือสุทธิ', 'จำนวนที่ต้องสั่งเพิ่ม'],
        rows
      );
      logActivity('admin_export_restock_csv', 'admin', `ดาวน์โหลด Restock CSV (${shortages.length} รายการ)`);
      showToast(state.lang === 'en' ? 'Downloaded restock alert CSV' : 'ดาวน์โหลดรายการที่ต้องสั่งเพิ่ม (CSV) แล้ว');
    });

    document.getElementById('adminExportSummaryBtn')?.addEventListener('click', () => {
      const rows = computeInventoryReport().map((r) => [
        r.code,
        r.nameTh,
        r.size,
        r.preparedStock,
        r.reservedQty,
        r.pickedUpQty,
        r.remainingStock,
        r.restockNeeded,
        r.restockNeeded > 0 ? `ต้องสั่งเพิ่ม ${r.restockNeeded}` : r.remainingStock <= 5 ? 'ใกล้หมด' : 'เพียงพอ',
        r.totalAmount
      ]);
      downloadCsv(
        'ruts-eng-inventory.csv',
        ['รหัส', 'รายการสินค้า', 'ไซส์', 'สต๊อกเตรียมไว้', 'ยอดจอง(ตัดจ่าย)', 'เบิกส่งมอบแล้ว', 'คงเหลือสุทธิ', 'ต้องสั่งเพิ่ม', 'สถานะสต๊อก', 'มูลค่ายอดจอง(บาท)'],
        rows
      );
      logActivity('admin_export_inventory_csv', 'admin', 'ดาวน์โหลดรายงานสต๊อก CSV');
      showToast(state.lang === 'en' ? 'Downloaded inventory report CSV' : 'ดาวน์โหลดรายงานสต๊อกสินค้าทั้งหมด (CSV) แล้ว');
    });

    document.getElementById('adminExportOrdersBtn')?.addEventListener('click', () => {
      const rows = state.orders.map((o) => [
        o.orderId,
        o.createdAt,
        o.studentName,
        o.year,
        getMajorLabel(o.major),
        o.phone,
        (o.items || []).map((i) => `${i.name} (${i.size || '-'}) x${i.qty}`).join('; '),
        o.total,
        o.transferRef || '',
        o.pickedUp ? 'เบิกของ/ตัดระบบแล้ว' : 'ยังไม่เบิก',
        o.pickedUpAt || ''
      ]);
      downloadCsv(
        'ruts-eng-all-orders.csv',
        ['รหัสใบจอง', 'วันที่จอง', 'ชื่อ-นามสกุล', 'ชั้นปี', 'หลักสูตร', 'เบอร์โทร', 'รายการสินค้า', 'ยอดรวม(บาท)', 'อ้างอิงสลิป', 'สถานะเบิกของ', 'เวลาที่ตัดระบบ'],
        rows
      );
      logActivity('admin_export_orders_csv', 'admin', `ดาวน์โหลดใบสั่งจองทั้งหมด CSV (${state.orders.length} รายการ)`);
      showToast(state.lang === 'en' ? 'Downloaded all orders CSV' : 'ดาวน์โหลดไฟล์ใบสั่งจองทั้งหมด (CSV) แล้ว');
    });

    document.getElementById('adminPrintBtn')?.addEventListener('click', () => {
      logActivity('admin_print_summary', 'admin', 'สั่งพิมพ์สรุปยอด Admin');
      window.print();
    });

    document.getElementById('adminExportChatBtn')?.addEventListener('click', () => {
      const logs = window.EngChatbot?.getLogs ? window.EngChatbot.getLogs() : [];
      const rows = logs.map((c) => [
        c.logId,
        c.timestamp,
        c.lang,
        c.question,
        c.answer,
        c.matchedIntent,
        c.inScope ? 'ในขอบเขตเว็บ' : 'นอกขอบเขตเว็บ',
        c.source || 'typed'
      ]);
      downloadCsv(
        'ruts-eng-chat-logs.csv',
        ['รหัสบันทึก', 'วันเวลา', 'ภาษา', 'คำถาม', 'คำตอบ', 'หมวดหมู่', 'ขอบเขต', 'ช่องทาง'],
        rows
      );
      logActivity('admin_export_chat_csv', 'admin', `ดาวน์โหลดประวัติแชท CSV (${logs.length} รายการ)`);
      showToast(state.lang === 'en' ? 'Downloaded Chatbot Q&A logs CSV' : 'ดาวน์โหลดประวัติการถาม–ตอบ Chatbot (CSV) แล้ว');
    });

    document.getElementById('adminSyncChatLogsBtn')?.addEventListener('click', async () => {
      if (!window.EngSheetsSync || !window.EngSheetsSync.isConfigured() || !state.adminToken) return;
      try {
        const res = await window.EngSheetsSync.fetchChatLogs(state.adminToken);
        if (res && res.ok && Array.isArray(res.chatLogs)) {
          window.EngChatbot?.setLogs?.(res.chatLogs);
          logActivity('admin_sync_chat_sheet', 'admin', `ซิงก์ ChatLogs จาก Google Sheet (${res.chatLogs.length} รายการ)`);
          renderAdminDashboard();
          showToast(
            state.lang === 'en'
              ? `Synced ${res.chatLogs.length} chat logs from Google Sheet`
              : `ซิงก์ประวัติแชท ${res.chatLogs.length} รายการจาก Google Sheet แล้ว`
          );
        } else {
          showToast((res && res.error) || 'Failed to sync ChatLogs');
        }
      } catch {
        showToast(
          state.lang === 'en'
            ? 'Could not sync ChatLogs (make sure Code.gs is redeployed)'
            : 'ไม่สามารถซิงก์ ChatLogs ได้ (โปรดอัปเดตและ Deploy Code.gs เวอร์ชันใหม่)'
        );
      }
    });

    document.getElementById('adminPickupForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = document.getElementById('adminPickupQuery').value.trim().toUpperCase();
      if (!q) return;
      const found = state.orders.find((o) => String(o.orderId || '').toUpperCase() === q);
      logActivity(
        'admin_pickup_lookup',
        'admin',
        `ตรวจสอบรหัสเบิกของ "${q}" -> ${found ? found.orderId : 'ไม่พบ'}`
      );
      if (!found) {
        state.adminSelectedOrderId = null;
        document.getElementById('adminPickupResult').innerHTML = `<p style="color:var(--danger);font-size:0.86rem;">${
          state.lang === 'en' ? `No order found for "${escapeHtml(q)}"` : `ไม่พบใบสั่งจองสำหรับรหัส "${escapeHtml(q)}"`
        }</p>`;
        return;
      }
      state.adminSelectedOrderId = found.orderId;
      document.getElementById('adminPickupResult').innerHTML = renderAdminPickupDetail(found, state.lang === 'en');
    });

    dash.querySelectorAll('[data-admin-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.adminFilter = btn.getAttribute('data-admin-filter');
        logActivity('admin_order_filter', 'admin', `กรองรายการใบสั่งจอง: ${state.adminFilter}`);
        renderAdminDashboard();
      });
    });

    dash.querySelectorAll('[data-activity-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activityFilter = btn.getAttribute('data-activity-filter') || 'all';
        renderAdminDashboard();
      });
    });

    document.getElementById('adminDownloadLogfileBtn')?.addEventListener('click', () => {
      const allLogs = window.EngActivityLog?.getLogs ? window.EngActivityLog.getLogs() : [];
      const filtered = allLogs.filter((l) =>
        state.activityFilter === 'all' ? true : l.category === state.activityFilter
      );
      const logText = window.EngActivityLog?.formatLogfileText
        ? window.EngActivityLog.formatLogfileText(filtered)
        : '';
      downloadTextFile('ruts-eng-activity.log', logText);
      logActivity('admin_download_logfile', 'admin', `ดาวน์โหลด Logfile (.log) ${filtered.length} รายการ`);
      showToast(
        state.lang === 'en'
          ? `Downloaded ruts-eng-activity.log (${filtered.length} entries)`
          : `ดาวน์โหลดไฟล์ Logfile (.log) จำนวน ${filtered.length} รายการแล้ว`
      );
    });

    document.getElementById('adminExportActivityCsvBtn')?.addEventListener('click', () => {
      const allLogs = window.EngActivityLog?.getLogs ? window.EngActivityLog.getLogs() : [];
      const filtered = allLogs.filter((l) =>
        state.activityFilter === 'all' ? true : l.category === state.activityFilter
      );
      const rows = filtered.map((l) => [
        l.logId,
        l.timestamp,
        l.sessionId || '',
        l.category,
        l.event,
        l.detail,
        l.lang,
        l.theme
      ]);
      downloadCsv(
        'ruts-eng-activity-logs.csv',
        ['รหัสบันทึก', 'วัน-เวลา', 'Session ID', 'หมวดหมู่', 'กิจกรรม', 'รายละเอียดการเลือก', 'ภาษา', 'ธีม'],
        rows
      );
      logActivity('admin_export_activity_csv', 'admin', `ดาวน์โหลด Activity Log CSV (${filtered.length} รายการ)`);
      showToast(
        state.lang === 'en'
          ? `Downloaded Activity Logs CSV (${filtered.length} entries)`
          : `ดาวน์โหลด Activity Logs (CSV) ${filtered.length} รายการแล้ว`
      );
    });

    document.getElementById('adminSyncActivityLogsBtn')?.addEventListener('click', async () => {
      if (!window.EngSheetsSync || !window.EngSheetsSync.isConfigured() || !state.adminToken) return;
      try {
        const res = await window.EngSheetsSync.fetchActivityLogs(state.adminToken);
        if (res && res.ok && Array.isArray(res.activityLogs)) {
          const existing = window.EngActivityLog?.getLogs ? window.EngActivityLog.getLogs() : [];
          const seen = new Set();
          const merged = [...existing, ...res.activityLogs]
            .filter((item) => {
              if (!item || !item.logId || seen.has(item.logId)) return false;
              seen.add(item.logId);
              return true;
            })
            .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
          window.EngActivityLog?.setLogs?.(merged);
          logActivity('admin_sync_activity_sheet', 'admin', `ซิงก์ ActivityLogs จาก Google Sheet (${res.activityLogs.length} รายการ)`);
          renderAdminDashboard();
          showToast(
            state.lang === 'en'
              ? `Synced ${res.activityLogs.length} activity logs from Google Sheet`
              : `ซิงก์ Logfile กิจกรรม ${res.activityLogs.length} รายการจาก Google Sheet แล้ว`
          );
        } else {
          showToast((res && res.error) || 'Failed to sync ActivityLogs');
        }
      } catch {
        showToast(
          state.lang === 'en'
            ? 'Could not sync ActivityLogs (make sure Code.gs is redeployed)'
            : 'ไม่สามารถซิงก์ ActivityLogs ได้ (โปรดอัปเดตและ Deploy Code.gs เวอร์ชันใหม่)'
        );
      }
    });

    document.getElementById('adminClearActivityLogsBtn')?.addEventListener('click', () => {
      window.EngActivityLog?.clearLogs?.();
      logActivity('admin_clear_local_logs', 'admin', 'ล้าง Activity Logfile ในเครื่องและเริ่มบันทึกใหม่');
      renderAdminDashboard();
      showToast(state.lang === 'en' ? 'Cleared local activity logs' : 'ล้างบันทึกกิจกรรมในเครื่องแล้ว');
    });

    document.getElementById('adminSyncSheetBtn')?.addEventListener('click', () => {
      logActivity('admin_sync_orders_sheet', 'admin', 'กดซิงก์ข้อมูลออเดอร์และสต๊อกจาก Google Sheet');
      syncOrdersFromGoogleSheet(true);
    });

    document.getElementById('adminSheetConfigForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = document.getElementById('adminAppsScriptUrlInput').value.trim();
      window.EngSheetsSync.setAppsScriptUrl(url);
      if (!url) {
        renderAdminDashboard();
        showToast(state.lang === 'en' ? 'Cleared Google Sheet URL' : 'ล้างลิงก์ Google Sheet แล้ว');
        return;
      }
      if (!window.EngSheetsSync.isConfigured()) {
        showToast(
          state.lang === 'en'
            ? 'Please enter a valid Google Apps Script Web App URL (.../exec)'
            : 'กรุณาระบุลิงก์ Web App URL ของ Google Apps Script ให้ถูกต้อง (.../exec)'
        );
        return;
      }
      try {
        const res = await window.EngSheetsSync.pingAndSetup(state.adminToken);
        if (res && res.ok) {
          showToast(
            state.lang === 'en'
              ? 'Connected & auto-created Google Sheet tabs!'
              : 'เชื่อมต่อและสร้างชีตอัตโนมัติบน Google Sheet สำเร็จ!'
          );
          await syncOrdersFromGoogleSheet(false);
          renderAdminDashboard();
        } else {
          showToast((res && res.error) || 'Connection failed');
        }
      } catch {
        showToast(
          state.lang === 'en'
            ? 'Could not connect to Apps Script Web App URL'
            : 'ไม่สามารถเชื่อมต่อกับ Web App URL ได้ โปรดตรวจสอบสิทธิ์ Anyone'
        );
      }
    });
  }

  // ---------- FAQ Rendering ----------
  function renderFaq() {
    const list = document.getElementById('faqList');
    list.innerHTML = FAQ_DATA.map((item, idx) => {
      const q = getLocalizedField(item, 'q');
      const a = getLocalizedField(item, 'a');
      return `
      <div class="faq-item ${idx === 0 ? 'open' : ''}">
        <button type="button" class="faq-question" aria-expanded="${idx === 0 ? 'true' : 'false'}">
          <span>${escapeHtml(q)}</span>
          <svg class="faq-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>
        <div class="faq-answer">${escapeHtml(a)}</div>
      </div>
    `;
    }).join('');
  }

  // ---------- Overlays & Form Toggles ----------
  function openOverlay(targetId) {
    document.getElementById('uiBackdrop').classList.add('open');
    document.getElementById(targetId).classList.add('open');
  }

  function closeAllOverlays() {
    document.getElementById('uiBackdrop').classList.remove('open');
    document.getElementById('productModal').classList.remove('open');
    document.getElementById('adminModal').classList.remove('open');
    document.getElementById('cartDrawer').classList.remove('open');
  }

  function toggleDeliveryFields() {
    const method = document.querySelector('input[name="deliveryMethod"]:checked').value;
    document.getElementById('pickupSlotGroup').classList.toggle('hidden', method !== 'pickup');
    document.getElementById('shippingAddressGroup').classList.toggle('hidden', method !== 'shipping');
    updateCartUI();
  }

  // ---------- Event Listeners ----------
  function bindGlobalEvents() {
    document.getElementById('themeToggleBtn').addEventListener('click', toggleTheme);
    document.getElementById('langToggleBtn').addEventListener('click', toggleLanguage);

    const mobileBtn = document.getElementById('mobileMenuBtn');
    const mobileNav = document.getElementById('mobileNav');
    mobileBtn.addEventListener('click', () => {
      const isOpen = mobileNav.classList.toggle('open');
      logActivity('mobile_menu_toggle', 'ui', isOpen ? 'เปิดเมนูมือถือ' : 'ปิดเมนูมือถือ');
    });
    mobileNav.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        mobileNav.classList.remove('open');
        logActivity('nav_select', 'ui', `เลือกเมนูนำทาง (Mobile): ${link.getAttribute('href') || link.textContent.trim()}`);
      });
    });
    document.querySelectorAll('.nav-links a').forEach((link) => {
      link.addEventListener('click', () => {
        logActivity('nav_select', 'ui', `เลือกเมนูนำทาง: ${link.getAttribute('href') || link.textContent.trim()}`);
      });
    });

    document.querySelectorAll('[data-category]').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('[data-category]').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        state.activeCategory = tab.getAttribute('data-category');
        logActivity('category_filter', 'catalog', `เลือกหมวดหมู่สินค้า: ${state.activeCategory}`);
        renderCatalog();
      });
    });

    document.getElementById('productSearchInput').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderCatalog();
      clearTimeout(productSearchLogTimer);
      const q = e.target.value.trim();
      if (q) {
        productSearchLogTimer = setTimeout(() => {
          logActivity('product_search', 'catalog', `ค้นหาสินค้า: "${q.slice(0, 60)}"`);
        }, 500);
      }
    });

    document.getElementById('productGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-open-product]');
      if (btn) {
        openProductModal(btn.getAttribute('data-open-product'));
      }
    });

    document.getElementById('openCartBtn').addEventListener('click', () => {
      logActivity('cart_open', 'cart', `เปิดดูตะกร้าสินค้า (${state.cart.length} รายการ)`);
      openOverlay('cartDrawer');
    });
    document.getElementById('editCartFromSummaryBtn').addEventListener('click', () => {
      logActivity('cart_edit_summary', 'cart', 'กดแก้ไขรายการจากสรุปตะกร้า');
      openOverlay('cartDrawer');
    });
    document.getElementById('closeCartBtn').addEventListener('click', closeAllOverlays);
    document.getElementById('closeModalBtn').addEventListener('click', closeAllOverlays);
    document.getElementById('closeAdminModalBtn').addEventListener('click', closeAllOverlays);
    document.getElementById('openAdminBtn').addEventListener('click', () => {
      logActivity('admin_modal_open', 'admin', 'เปิดหน้าต่างผู้ดูแลระบบ (Navbar)');
      openAdminModal();
    });
    document.getElementById('mobileOpenAdminBtn').addEventListener('click', () => {
      mobileNav.classList.remove('open');
      logActivity('admin_modal_open', 'admin', 'เปิดหน้าต่างผู้ดูแลระบบ (Mobile)');
      openAdminModal();
    });
    document.getElementById('footerAdminBtn').addEventListener('click', () => {
      logActivity('admin_modal_open', 'admin', 'เปิดหน้าต่างผู้ดูแลระบบ (Footer)');
      openAdminModal();
    });
    document.getElementById('adminLoginForm').addEventListener('submit', handleAdminLogin);
    document.getElementById('adminDashboardView').addEventListener('click', (e) => {
      const deductBtn = e.target.closest('[data-admin-deduct]');
      if (deductBtn) {
        deductOrderPickup(deductBtn.getAttribute('data-admin-deduct'));
        return;
      }
      const readyBtn = e.target.closest('[data-admin-ready]');
      if (readyBtn) {
        const oid = readyBtn.getAttribute('data-admin-ready');
        const order = state.orders.find((o) => o.orderId === oid);
        if (order && !order.pickedUp) {
          order.statusStep = 4;
          logActivity('admin_mark_ready', 'admin', `อัปเดตสถานะพร้อมรับสินค้า ${oid}`);
          renderAdminDashboard();
          if (window.EngSheetsSync && window.EngSheetsSync.isConfigured() && state.adminToken) {
            window.EngSheetsSync.updateStatus(oid, 4, state.adminToken).catch(() => {});
          }
          showToast(state.lang === 'en' ? `Order ${oid} marked Ready for Pickup` : `อัปเดต ${oid} เป็นพร้อมรับสินค้าแล้ว`);
        }
      }
    });
    document.getElementById('uiBackdrop').addEventListener('click', closeAllOverlays);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllOverlays();
    });

    document.getElementById('proceedCheckoutBtn').addEventListener('click', () => {
      logActivity('checkout_proceed', 'order', `ไปขั้นตอนกรอกข้อมูลผู้จอง (${state.cart.length} รายการ)`);
      closeAllOverlays();
      document.getElementById('checkout').scrollIntoView({ behavior: 'smooth' });
    });

    document.getElementById('cartDrawerBody').addEventListener('click', (e) => {
      const removeBtn = e.target.closest('[data-remove-cart]');
      if (removeBtn) {
        const idx = Number(removeBtn.getAttribute('data-remove-cart'));
        const removed = state.cart[idx];
        state.cart.splice(idx, 1);
        saveStorage(STORAGE_KEYS.CART, state.cart);
        logActivity('cart_remove', 'cart', `ลบ ${removed?.code || 'item'} (${removed?.size || '-'}) ออกจากตะกร้า`);
        resetSlipVerification();
        updateCartUI();
        return;
      }

      const qtyBtn = e.target.closest('[data-cart-qty]');
      if (qtyBtn) {
        const idx = Number(qtyBtn.getAttribute('data-cart-qty'));
        const delta = Number(qtyBtn.getAttribute('data-delta'));
        if (!state.cart[idx]) return;
        const targetItem = state.cart[idx];
        state.cart[idx].qty += delta;
        if (state.cart[idx].qty <= 0) {
          state.cart.splice(idx, 1);
        }
        saveStorage(STORAGE_KEYS.CART, state.cart);
        logActivity(
          'cart_qty_change',
          'cart',
          `ปรับจำนวนในตะกร้า ${targetItem.code} (${targetItem.size || '-'}) เป็น ${Math.max(0, targetItem.qty)}`
        );
        resetSlipVerification();
        updateCartUI();
      }
    });

    document.querySelectorAll('input[name="deliveryMethod"]').forEach((r) => {
      r.addEventListener('change', () => {
        logActivity('delivery_method_select', 'order', `เลือกวิธีรับสินค้า: ${r.value}`);
        resetSlipVerification();
        toggleDeliveryFields();
      });
    });

    const phoneInput = document.getElementById('studentPhone');
    if (phoneInput) {
      phoneInput.addEventListener('input', () => {
        const digitsOnly = phoneInput.value.replace(/\D/g, '').slice(0, 10);
        if (phoneInput.value !== digitsOnly) {
          phoneInput.value = digitsOnly;
        }
      });
    }

    document.getElementById('checkoutForm').addEventListener('submit', handleStep1Submit);
    document.getElementById('backToStep1Btn').addEventListener('click', () => {
      logActivity('checkout_back_step1', 'order', 'ย้อนกลับไปแก้ไขข้อมูลผู้จอง');
      document.getElementById('paymentVerifyPanel').classList.add('hidden');
      document.getElementById('checkoutForm').classList.remove('hidden');
    });

    document.getElementById('copyBankAccBtn').addEventListener('click', async () => {
      const acc = BANK_ACCOUNT_INFO.accountNumber;
      logActivity('copy_bank_account', 'payment', 'คัดลอกเลขที่บัญชีธนาคารกรุงไทย');
      try {
        await navigator.clipboard.writeText(acc);
        showToast(state.lang === 'en' ? `Copied account number ${acc}` : `คัดลอกเลขที่บัญชี ${acc} แล้ว`);
      } catch {
        showToast(`${state.lang === 'en' ? 'Krungthai Bank Account' : 'เลขที่บัญชีธนาคารกรุงไทย'}: ${acc}`);
      }
    });

    document.getElementById('slipFileInput').addEventListener('change', handleSlipFileChange);
    ['transferAmountInput', 'transferRefInput'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', resetSlipVerification);
    });
    ['transferDayInput', 'transferMonthInput', 'transferYearBeInput', 'transferHourInput', 'transferMinuteInput'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', resetSlipVerification);
    });

    document.getElementById('runSlipCheckBtn').addEventListener('click', runBasicSlipVerification);
    document.getElementById('slipVerifyForm').addEventListener('submit', handleFinalOrderConfirm);

    document.getElementById('trackForm').addEventListener('submit', (e) => {
      e.preventDefault();
      handleTrackSearch(document.getElementById('trackQueryInput').value);
    });

    document.querySelectorAll('[data-sample-track]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.getAttribute('data-sample-track');
        logActivity('track_sample_click', 'tracking', `เลือกรหัสติดตามตัวอย่าง ${code}`);
        document.getElementById('trackQueryInput').value = code;
        handleTrackSearch(code);
      });
    });

    document.getElementById('faqList').addEventListener('click', (e) => {
      const qBtn = e.target.closest('.faq-question');
      if (!qBtn) return;
      const item = qBtn.closest('.faq-item');
      const isOpen = item.classList.toggle('open');
      qBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      logActivity(
        'faq_toggle',
        'faq',
        `${isOpen ? 'เปิดอ่าน' : 'ปิด'} FAQ: ${(qBtn.textContent || '').trim().slice(0, 60)}`
      );
    });

    document.querySelector('footer a[download]')?.addEventListener('click', () => {
      logActivity('qr_download', 'ui', 'ดาวน์โหลดภาพ QR Code เว็บไซต์ (.png)');
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncAuthoritativeTime();
    });
    window.addEventListener('focus', () => syncAuthoritativeTime());
  }

  // ---------- Initialize App ----------
  function init() {
    window.EngGearContext = () => ({
      lang: state.lang,
      orders: state.orders
    });
    applyTheme();
    applyLanguage();
    toggleDeliveryFields();
    bindGlobalEvents();
    if (window.EngChatbot && typeof window.EngChatbot.init === 'function') {
      window.EngChatbot.init();
    }
    enforceScheduleLock(false);
    syncAuthoritativeTime();
    if (state.systemClosed) {
      logActivity('page_view_out_of_order', 'system', 'เปิดหน้าระบบหลังปิดรอบ 1/2570 (OUT OF ORDER)');
    } else {
      logActivity('page_view', 'system', `เข้าชมหน้าเว็บไซต์ (${state.lang.toUpperCase()}, ${state.theme})`);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
