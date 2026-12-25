/**
 * Google Apps Script Web App Backend (Hardened Security, PDPA, Concurrency Lock & Sequential IDs)
 * ระบบสั่งจองเสื้อและอุปกรณ์นักศึกษา คณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย
 *
 * วิธีตั้งค่าความปลอดภัยก่อนใช้งานจริง:
 * 1. ตั้งค่า Google Sheet ไฟล์นี้เป็น Private (จำกัดสิทธิ์เฉพาะผู้ดูแล ห้ามเปิด Anyone with link)
 * 2. วางโค้ดไฟล์นี้ทั้งหมดลงใน Extensions > Apps Script > Code.gs แล้วบันทึก
 * 3. ใน Apps Script Editor เลือกฟังก์ชัน `setAdminPassword` หรือตั้ง Script Properties เอง:
 *    - `SPREADSHEET_ID`: รหัส Spreadsheet ของคณะ
 *    - `ADMIN_PASSWORD_SHA256`: ค่า SHA-256 Hash ของรหัสผ่านผู้ดูแลระบบ (หรือเรียก setupSecurity('รหัสผ่านของคณะ') ครั้งเดียวแล้วลบอาร์กิวเมนต์ออก)
 * 4. กด Deploy > Manage deployments > Edit > Version: New version > Deploy (Execute as: Me, Who has access: Anyone)
 */

const BOOKING_CLOSE_AT_ISO = '2027-03-01T00:00:00+07:00'; // สิ้นสุดวันที่ 28 กุมภาพันธ์ 2570 เวลา 24.00 น. (UTC+7)
const SHIPPING_FEE_SERVER = 60;
const ADMIN_SESSION_TTL_SEC = 7200;

// ราคาสินค้าฝั่งเซิร์ฟเวอร์ (ป้องกันการปลอมแปลงราคาจากฝั่ง Client)
const CATALOG_PRICE_TABLE = {
  'eng-shop-shirt': {
    S: 380,
    M: 380,
    L: 380,
    XL: 380,
    '2XL': 400,
    '3XL': 400,
    '4XL': 400,
    '5XL': 400,
    '6XL': 400
  },
  'eng-faculty-activity-shirt': { default: 250 },
  'uni-activity-shirt': { default: 250 },
  'male-student-kit': { default: 260 },
  'female-student-kit': { default: 130 }
};

// รายการสต็อกมาตรฐานทุกแบบทุกไซส์ (เสื้อทุกชนิดถึงไซส์ 6XL รวม 31 SKU)
const OFFICIAL_INVENTORY_CATALOG = [
  {
    productId: 'eng-shop-shirt',
    productName: 'เสื้อช็อปคณะวิศวกรรมศาสตร์',
    sizes: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL']
  },
  {
    productId: 'eng-faculty-activity-shirt',
    productName: 'เสื้อกิจกรรมคณะวิศวกรรมศาสตร์',
    sizes: ['SS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL']
  },
  {
    productId: 'uni-activity-shirt',
    productName: 'เสื้อกิจกรรมมหาวิทยาลัย',
    sizes: ['SS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL']
  },
  {
    productId: 'male-student-kit',
    productName: 'ชุดอุปกรณ์นักศึกษาชาย',
    sizes: ['-']
  },
  {
    productId: 'female-student-kit',
    productName: 'ชุดอุปกรณ์นักศึกษาหญิง',
    sizes: ['-']
  }
];

function getOfficialInventoryCatalog() {
  const list = [];
  OFFICIAL_INVENTORY_CATALOG.forEach(function (prod) {
    prod.sizes.forEach(function (size) {
      list.push({
        skuKey: prod.productId + '::' + size,
        productId: prod.productId,
        productName: prod.productName,
        size: size
      });
    });
  });
  return list;
}

const SHEET_SCHEMA = {
  Orders: [
    'orderId',
    'createdAt',
    'studentName',
    'year',
    'major',
    'phone',
    'deliveryMethod',
    'pickupSlot',
    'itemsSummary',
    'itemsJson',
    'total',
    'transferAmount',
    'transferDatetime',
    'transferRef',
    'slipFileName',
    'slipThumbnail',
    'slipHash',
    'qrTransRef',
    'slipScore',
    'statusStep',
    'pickedUp',
    'pickedUpAt',
    'pickedUpBy'
  ],
  OrderItems: [
    'orderId',
    'createdAt',
    'studentName',
    'productId',
    'productName',
    'size',
    'summary',
    'qty',
    'unitPrice',
    'lineTotal',
    'pickedUp'
  ],
  PurchaseSummary: [
    'productId',
    'productName',
    'size',
    'totalQty',
    'pickedUpQty',
    'remainingQty',
    'totalAmount',
    'updatedAt'
  ],
  ChatLogs: [
    'logId',
    'timestamp',
    'lang',
    'question',
    'answer',
    'matchedIntent',
    'inScope',
    'source'
  ],
  Inventory: [
    'skuKey',
    'productId',
    'productName',
    'size',
    'preparedStock',
    'reservedQty',
    'pickedUpQty',
    'remainingStock',
    'restockNeeded',
    'alertStatus',
    'updatedAt'
  ],
  ActivityLogs: [
    'logId',
    'timestamp',
    'sessionId',
    'event',
    'category',
    'detail',
    'lang',
    'theme'
  ]
};

/**
 * เรียกใช้ฟังก์ชันนี้ครั้งเดียวจากหน้า Apps Script Editor เพื่อบันทึกรหัส Spreadsheet และ Hash รหัสผ่านผู้ดูแลระบบลง ScriptProperties
 * โดยไม่เก็บรหัสผ่านจริงหรือ Hash ไว้ในโค้ดสาธารณะบน GitHub
 */
function setupSecurityConfig(spreadsheetId, plainAdminPassword) {
  const props = PropertiesService.getScriptProperties();
  if (spreadsheetId) {
    props.setProperty('SPREADSHEET_ID', String(spreadsheetId).trim());
  }
  if (plainAdminPassword) {
    props.setProperty('ADMIN_PASSWORD_SHA256', sha256HexServer(String(plainAdminPassword)));
  }
  Logger.log('Security configuration saved cleanly to ScriptProperties.');
}

function getSpreadsheetId() {
  const fromProps = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (fromProps && fromProps.trim()) return fromProps.trim();
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active.getId();
  throw new Error('SPREADSHEET_ID is not configured in ScriptProperties.');
}

function getAdminPasswordSha256() {
  return String(PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD_SHA256') || '').trim().toLowerCase();
}

function sha256HexServer(text) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text || ''), Utilities.Charset.UTF_8);
  return raw
    .map(function (b) {
      const v = b < 0 ? b + 256 : b;
      return (v < 16 ? '0' : '') + v.toString(16);
    })
    .join('');
}

function constantTimeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function issueAdminSessionToken() {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  CacheService.getScriptCache().put('ADMIN_TOKEN_' + token, '1', ADMIN_SESSION_TTL_SEC);
  return token;
}

function verifyAdminToken(token) {
  const clean = String(token || '').trim();
  if (!clean || clean.length < 24) return false;
  const cache = CacheService.getScriptCache();
  const ok = cache.get('ADMIN_TOKEN_' + clean) === '1';
  if (ok) {
    // Slide session expiration cleanly while active
    cache.put('ADMIN_TOKEN_' + clean, '1', ADMIN_SESSION_TTL_SEC);
  }
  return ok;
}

function revokeAdminToken(token) {
  const clean = String(token || '').trim();
  if (clean) {
    CacheService.getScriptCache().remove('ADMIN_TOKEN_' + clean);
  }
}

function isServerClosed() {
  const closeAtMs = Date.parse(BOOKING_CLOSE_AT_ISO);
  return !isNaN(closeAtMs) && new Date().getTime() >= closeAtMs;
}

function setupSheetsIfNeeded() {
  const ss = SpreadsheetApp.openById(getSpreadsheetId());
  const createdSheets = [];

  Object.keys(SHEET_SCHEMA).forEach(function (sheetName) {
    const headers = SHEET_SCHEMA[sheetName];
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      createdSheets.push(sheetName);
    }

    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      const headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange.setBackground('#881337');
      headerRange.setFontColor('#ffffff');
      headerRange.setFontWeight('bold');
    } else {
      const existingHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      headers.forEach(function (colName) {
        if (existingHeaders.indexOf(colName) === -1) {
          const newColIdx = sheet.getLastColumn() + 1;
          const cell = sheet.getRange(1, newColIdx);
          cell.setValue(colName);
          cell.setBackground('#881337');
          cell.setFontColor('#ffffff');
          cell.setFontWeight('bold');
          existingHeaders.push(colName);
        }
      });
    }
  });

  const defaultSheet = ss.getSheetByName('Sheet1') || ss.getSheetByName('แผ่น1');
  if (defaultSheet && ss.getSheets().length > 3 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  return { ss: ss, createdSheets: createdSheets };
}

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return digits.slice(0, 2) + 'X-XXX-' + digits.slice(-4);
}

function readAllOrders(ss) {
  const sheet = ss.getSheetByName('Orders');
  if (!sheet || sheet.getLastRow() <= 1) return [];

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idx = {};
  headers.forEach(function (h, i) {
    idx[h] = i;
  });

  const orders = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (!row[idx.orderId]) continue;

    let items = [];
    try {
      items = JSON.parse(row[idx.itemsJson] || '[]');
    } catch (err) {
      items = [];
    }

    orders.push({
      orderId: String(row[idx.orderId] || ''),
      createdAt: String(row[idx.createdAt] || ''),
      studentName: String(row[idx.studentName] || ''),
      year: String(row[idx.year] || ''),
      major: String(row[idx.major] || ''),
      phone: idx.phone !== undefined ? String(row[idx.phone] || '') : '',
      deliveryMethod: String(row[idx.deliveryMethod] || 'pickup'),
      pickupSlot: String(row[idx.pickupSlot] || ''),
      total: Number(row[idx.total] || 0),
      transferAmount: Number(row[idx.transferAmount] || 0),
      transferDatetime: String(row[idx.transferDatetime] || ''),
      transferRef: String(row[idx.transferRef] || ''),
      slipFileName: String(row[idx.slipFileName] || ''),
      slipDataUrl: idx.slipThumbnail !== undefined ? String(row[idx.slipThumbnail] || '') : '',
      slipHash: idx.slipHash !== undefined ? String(row[idx.slipHash] || '') : '',
      qrTransRef: idx.qrTransRef !== undefined ? String(row[idx.qrTransRef] || '') : '',
      slipScore: idx.slipScore !== undefined ? Number(row[idx.slipScore] || 0) : 0,
      statusStep: Number(row[idx.statusStep] || 2),
      pickedUp: row[idx.pickedUp] === true || String(row[idx.pickedUp]).toUpperCase() === 'TRUE',
      pickedUpAt: row[idx.pickedUpAt] ? String(row[idx.pickedUpAt]) : null,
      pickedUpBy: row[idx.pickedUpBy] ? String(row[idx.pickedUpBy]) : null,
      items: items
    });
  }

  return orders.reverse();
}

function generateUniqueOrderId(ordersSheet) {
  const props = PropertiesService.getScriptProperties();
  const data = ordersSheet.getDataRange().getValues();
  const existingIds = {};
  let maxSeqInSheet = 0;

  for (let r = 1; r < data.length; r++) {
    const id = String(data[r][0] || '').trim().toUpperCase();
    if (!id) continue;
    existingIds[id] = true;
    const match = id.match(/^ENG-25(?:69|70)-(\d+)/);
    if (match) {
      const seqNum = Number(match[1]);
      if (!isNaN(seqNum) && seqNum > maxSeqInSheet) {
        maxSeqInSheet = seqNum;
      }
    }
  }

  const propSeq = Number(props.getProperty('ORDER_SEQ_2570') || 0);
  let nextSeq = Math.max(maxSeqInSheet, isNaN(propSeq) ? 0 : propSeq) + 1;

  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let candidate = '';
  for (let attempt = 0; attempt < 20; attempt++) {
    let suffix = '';
    const uuid = Utilities.getUuid().replace(/-/g, '');
    for (let k = 0; k < 4; k++) {
      const byteVal = parseInt(uuid.slice(k * 2, k * 2 + 2), 16);
      suffix += chars.charAt(byteVal % chars.length);
    }
    candidate = 'ENG-2570-' + ('00000' + nextSeq).slice(-5) + '-' + suffix;
    if (!existingIds[candidate]) break;
    nextSeq++;
  }

  props.setProperty('ORDER_SEQ_2570', String(nextSeq));
  return candidate;
}

function computeAuthoritativeOrderTotal(items, deliveryMethod) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
    return { valid: false, error: 'Invalid or empty cart items' };
  }

  let subtotal = 0;
  const sanitizedItems = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const pid = String(item.productId || '').trim();
    const qty = Math.floor(Number(item.qty || 0));
    const size = item.size ? String(item.size).trim() : null;
    const priceSpec = CATALOG_PRICE_TABLE[pid];

    if (!priceSpec || qty < 1 || qty > 50) {
      return { valid: false, error: 'Invalid product or quantity: ' + pid };
    }

    let unitPrice = 0;
    if (priceSpec.default !== undefined) {
      unitPrice = priceSpec.default;
    } else if (size && priceSpec[size] !== undefined) {
      unitPrice = priceSpec[size];
    } else {
      return { valid: false, error: 'Invalid shirt size for ' + pid };
    }

    subtotal += unitPrice * qty;
    sanitizedItems.push({
      productId: pid,
      name: String(item.name || '').slice(0, 120),
      nameEn: String(item.nameEn || '').slice(0, 120),
      size: size,
      summary: String(item.summary || '').slice(0, 200),
      qty: qty,
      unitPrice: unitPrice
    });
  }

  const shipping = deliveryMethod === 'shipping' ? SHIPPING_FEE_SERVER : 0;
  return {
    valid: true,
    items: sanitizedItems,
    subtotal: subtotal,
    shipping: shipping,
    grandTotal: subtotal + shipping
  };
}

function rebuildPurchaseSummary(ss) {
  const orders = readAllOrders(ss);
  const summaryMap = {};

  orders.forEach(function (order) {
    (order.items || []).forEach(function (item) {
      const key = (item.productId || item.name) + '::' + (item.size || '-');
      if (!summaryMap[key]) {
        summaryMap[key] = {
          productId: item.productId || '',
          productName: item.name || '',
          size: item.size || '-',
          totalQty: 0,
          pickedUpQty: 0,
          totalAmount: 0
        };
      }
      const q = Number(item.qty || 0);
      const u = Number(item.unitPrice || 0);
      summaryMap[key].totalQty += q;
      if (order.pickedUp) summaryMap[key].pickedUpQty += q;
      summaryMap[key].totalAmount += q * u;
    });
  });

  const summarySheet = ss.getSheetByName('PurchaseSummary');
  if (summarySheet.getLastRow() > 1) {
    summarySheet.getRange(2, 1, summarySheet.getLastRow() - 1, SHEET_SCHEMA.PurchaseSummary.length).clearContent();
  }

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
  const rows = Object.keys(summaryMap).map(function (k) {
    const r = summaryMap[k];
    return [
      r.productId,
      r.productName,
      r.size,
      r.totalQty,
      r.pickedUpQty,
      r.totalQty - r.pickedUpQty,
      r.totalAmount,
      nowStr
    ];
  });

  if (rows.length > 0) {
    summarySheet.getRange(2, 1, rows.length, SHEET_SCHEMA.PurchaseSummary.length).setValues(rows);
  }
}

function readChatLogs(ss) {
  const sheet = ss.getSheetByName('ChatLogs');
  if (!sheet || sheet.getLastRow() <= 1) return [];

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idx = {};
  headers.forEach(function (h, i) {
    idx[h] = i;
  });

  const logs = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (!row[idx.logId]) continue;
    logs.push({
      logId: String(row[idx.logId] || ''),
      timestamp: String(row[idx.timestamp] || ''),
      lang: String(row[idx.lang] || 'th'),
      question: String(row[idx.question] || ''),
      answer: String(row[idx.answer] || ''),
      matchedIntent: String(row[idx.matchedIntent] || ''),
      inScope: row[idx.inScope] === true || String(row[idx.inScope]).toUpperCase() === 'TRUE',
      source: String(row[idx.source] || 'typed')
    });
  }
  return logs.reverse();
}

function readInventoryMap(ss) {
  const sheet = ss.getSheetByName('Inventory');
  const map = {};
  if (!sheet || sheet.getLastRow() <= 1) return map;

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const skuIdx = headers.indexOf('skuKey');
  const stockIdx = headers.indexOf('preparedStock');
  if (skuIdx < 0 || stockIdx < 0) return map;

  for (let r = 1; r < values.length; r++) {
    const key = String(values[r][skuIdx] || '').trim();
    if (key) {
      map[key] = Number(values[r][stockIdx] || 0);
    }
  }
  return map;
}

function rebuildInventorySheet(ss, overrideItems) {
  const invSheet = ss.getSheetByName('Inventory');
  if (!invSheet) return;

  const existingStockMap = readInventoryMap(ss);
  const orders = readAllOrders(ss);
  const orderStats = {};

  orders.forEach(function (order) {
    (order.items || []).forEach(function (item) {
      const size = item.size || '-';
      const key = (item.productId || item.name) + '::' + size;
      if (!orderStats[key]) {
        orderStats[key] = {
          productId: item.productId || '',
          productName: item.name || '',
          size: size,
          reservedQty: 0,
          pickedUpQty: 0
        };
      }
      const q = Number(item.qty || 0);
      orderStats[key].reservedQty += q;
      if (order.pickedUp) orderStats[key].pickedUpQty += q;
    });
  });

  const catalogKeys = {};
  // Seed official catalog first so sheet row order stays canonical through 6XL
  getOfficialInventoryCatalog().forEach(function (item) {
    catalogKeys[item.skuKey] = {
      skuKey: item.skuKey,
      productId: item.productId,
      productName: item.productName,
      size: item.size
    };
  });

  if (Array.isArray(overrideItems)) {
    overrideItems.forEach(function (it) {
      if (!it || !it.skuKey) return;
      catalogKeys[it.skuKey] = {
        skuKey: it.skuKey,
        productId: it.productId || (catalogKeys[it.skuKey] && catalogKeys[it.skuKey].productId) || '',
        productName: it.productName || (catalogKeys[it.skuKey] && catalogKeys[it.skuKey].productName) || '',
        size: it.size || (catalogKeys[it.skuKey] && catalogKeys[it.skuKey].size) || '-'
      };
      existingStockMap[it.skuKey] = Math.max(0, Math.floor(Number(it.preparedStock || 0)));
    });
  } else if (invSheet.getLastRow() > 1) {
    const values = invSheet.getDataRange().getValues();
    const h = values[0];
    const iKey = h.indexOf('skuKey');
    const iPid = h.indexOf('productId');
    const iName = h.indexOf('productName');
    const iSize = h.indexOf('size');
    for (let r = 1; r < values.length; r++) {
      const k = String(values[r][iKey] || '').trim();
      if (k && !catalogKeys[k]) {
        catalogKeys[k] = {
          skuKey: k,
          productId: String(values[r][iPid] || ''),
          productName: String(values[r][iName] || ''),
          size: String(values[r][iSize] || '-')
        };
      }
    }
  }

  Object.keys(orderStats).forEach(function (k) {
    if (!catalogKeys[k]) {
      catalogKeys[k] = {
        skuKey: k,
        productId: orderStats[k].productId,
        productName: orderStats[k].productName,
        size: orderStats[k].size
      };
    }
  });

  if (invSheet.getLastRow() > 1) {
    invSheet.getRange(2, 1, invSheet.getLastRow() - 1, SHEET_SCHEMA.Inventory.length).clearContent();
  }

  const nowStr = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');
  const rows = Object.keys(catalogKeys).map(function (k) {
    const meta = catalogKeys[k];
    const stats = orderStats[k] || { reservedQty: 0, pickedUpQty: 0 };
    const prepared = Number(existingStockMap[k] || 0);
    const remaining = prepared - stats.reservedQty;
    const restockNeeded = remaining < 0 ? Math.abs(remaining) : 0;
    const alertStatus =
      restockNeeded > 0
        ? 'ต้องสั่งของเพิ่ม (' + restockNeeded + ')'
        : remaining <= 5
          ? 'ใกล้หมด (เหลือ ' + remaining + ')'
          : 'เพียงพอ';
    return [
      k,
      meta.productId,
      meta.productName,
      meta.size,
      prepared,
      stats.reservedQty,
      stats.pickedUpQty,
      remaining,
      restockNeeded,
      alertStatus,
      nowStr
    ];
  });

  if (rows.length > 0) {
    invSheet.getRange(2, 1, rows.length, SHEET_SCHEMA.Inventory.length).setValues(rows);
  }
}

function ensureOfficialInventorySizes(ss) {
  const existingMap = readInventoryMap(ss);
  const officialList = getOfficialInventoryCatalog();
  const missingAny = officialList.some(function (item) {
    return existingMap[item.skuKey] === undefined;
  });
  if (missingAny) {
    rebuildInventorySheet(ss, null);
    return true;
  }
  return false;
}

/**
 * เรียกใช้ฟังก์ชันนี้ได้ทันทีจากหน้า Apps Script Editor (Run > syncInventorySizesTo6XL)
 * เพื่ออัปเดตชีต Inventory ให้ครบทุกไซส์ถึง 6XL (31 SKU) โดยไม่ลบยอดสต๊อกที่ตั้งค่าไว้เดิม
 */
function syncInventorySizesTo6XL() {
  const setup = setupSheetsIfNeeded();
  rebuildInventorySheet(setup.ss, null);
  SpreadsheetApp.flush();
  const totalSkus = getOfficialInventoryCatalog().length;
  Logger.log('Inventory sheet synchronized up to 6XL (' + totalSkus + ' official SKUs).');
  return { ok: true, totalSkus: totalSkus };
}

function readActivityLogs(ss) {
  const sheet = ss.getSheetByName('ActivityLogs');
  if (!sheet || sheet.getLastRow() <= 1) return [];

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idx = {};
  headers.forEach(function (h, i) {
    idx[h] = i;
  });

  const logs = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    if (!row[idx.logId]) continue;
    logs.push({
      logId: String(row[idx.logId] || ''),
      timestamp: String(row[idx.timestamp] || ''),
      sessionId: String(row[idx.sessionId] || ''),
      event: String(row[idx.event] || ''),
      category: String(row[idx.category] || ''),
      detail: String(row[idx.detail] || ''),
      lang: String(row[idx.lang] || 'th'),
      theme: String(row[idx.theme] || 'light')
    });
  }
  return logs.reverse();
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'serverTime';

    // 1. Public Authoritative Server Time Endpoint (prevents local PC clock tampering)
    if (action === 'serverTime') {
      return jsonResponse({
        ok: true,
        serverTimeMs: new Date().getTime(),
        closeAtIso: BOOKING_CLOSE_AT_ISO,
        isClosed: isServerClosed()
      });
    }

    const isPublicAction = action === 'ping' || action === 'checkSlip' || action === 'track';
    if (!isPublicAction) {
      const token = e && e.parameter && e.parameter.adminToken;
      if (!verifyAdminToken(token)) {
        return jsonResponse({
          ok: false,
          unauthorized: true,
          error: 'Unauthorized: Please sign in as Administrator.'
        });
      }
    }

    const setup = setupSheetsIfNeeded();
    const ss = setup.ss;

    if (action === 'ping') {
      return jsonResponse({
        ok: true,
        serverTimeMs: new Date().getTime(),
        closeAtIso: BOOKING_CLOSE_AT_ISO,
        isClosed: isServerClosed(),
        sheets: Object.keys(SHEET_SCHEMA)
      });
    }

    // 2. Public Duplicate Slip Check (returns boolean only; no order PII exposed)
    if (action === 'checkSlip' && (e.parameter.hash || e.parameter.ref)) {
      const targetHash = String(e.parameter.hash || '').trim();
      const targetRef = String(e.parameter.ref || '').trim().toUpperCase();
      const orders = readAllOrders(ss);
      const existingOrder = orders.find(function (o) {
        const hashDup = targetHash && o.slipHash && o.slipHash === targetHash;
        const refDup = targetRef && o.qrTransRef && String(o.qrTransRef).trim().toUpperCase() === targetRef;
        return hashDup || refDup;
      });
      return jsonResponse({
        ok: true,
        duplicate: Boolean(existingOrder)
      });
    }

    // 3. Public Order Tracking by exact Booking ID (PDPA-sanitized output)
    if (action === 'track' && e.parameter.query) {
      const q = String(e.parameter.query).trim().toUpperCase();
      if (!/^ENG-25(?:69|70)-[A-Z0-9-]+$/i.test(q)) {
        return jsonResponse({ ok: true, order: null });
      }
      const orders = readAllOrders(ss);
      const found = orders.find(function (o) {
        return o.orderId.toUpperCase() === q;
      });
      if (!found) {
        return jsonResponse({ ok: true, order: null });
      }
      return jsonResponse({
        ok: true,
        order: {
          orderId: found.orderId,
          createdAt: found.createdAt,
          studentName: found.studentName,
          year: found.year,
          major: found.major,
          phoneMasked: maskPhone(found.phone),
          deliveryMethod: found.deliveryMethod,
          pickupSlot: found.pickupSlot,
          total: found.total,
          transferRef: found.transferRef,
          statusStep: found.statusStep,
          pickedUp: found.pickedUp,
          pickedUpAt: found.pickedUpAt,
          items: found.items
        }
      });
    }

    // 4. Protected Admin-Only Endpoints (Require verified admin session token)
    const token = e && e.parameter && e.parameter.adminToken;
    if (!verifyAdminToken(token)) {
      return jsonResponse({
        ok: false,
        unauthorized: true,
        error: 'Unauthorized: Please sign in as Administrator.'
      });
    }

    if (action === 'setup') {
      ensureOfficialInventorySizes(ss);
      return jsonResponse({
        ok: true,
        createdSheets: setup.createdSheets,
        sheets: Object.keys(SHEET_SCHEMA)
      });
    }

    if (action === 'chatLogs') {
      return jsonResponse({ ok: true, chatLogs: readChatLogs(ss) });
    }

    if (action === 'inventory') {
      ensureOfficialInventorySizes(ss);
      return jsonResponse({ ok: true, stockMap: readInventoryMap(ss) });
    }

    if (action === 'activityLogs') {
      return jsonResponse({ ok: true, activityLogs: readActivityLogs(ss) });
    }

    if (action === 'list') {
      return jsonResponse({ ok: true, orders: readAllOrders(ss) });
    }

    return jsonResponse({ ok: false, error: 'Unknown GET action' });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}

function doPost(e) {
  const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  const action = body.action || '';

  // Admin Login / Logout do not require existing adminToken
  if (action === 'adminLogin') {
    const expectedHash = getAdminPasswordSha256();
    if (!expectedHash) {
      return jsonResponse({
        ok: false,
        notConfiguredSecurity: true,
        error: 'ADMIN_PASSWORD_SHA256 is not configured in Apps Script Properties.'
      });
    }
    const providedHash = String(body.passwordHash || '').trim().toLowerCase();
    if (!constantTimeEqual(providedHash, expectedHash)) {
      return jsonResponse({ ok: false, unauthorized: true, error: 'Invalid administrator credentials.' });
    }
    const token = issueAdminSessionToken();
    return jsonResponse({
      ok: true,
      token: token,
      expiresInSec: ADMIN_SESSION_TTL_SEC,
      serverTimeMs: new Date().getTime()
    });
  }

  if (action === 'adminLogout') {
    revokeAdminToken(body.adminToken);
    return jsonResponse({ ok: true });
  }

  // Acquire script-wide mutex lock BEFORE any sheet reads/writes to prevent concurrency race conditions
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const setup = setupSheetsIfNeeded();
    const ss = setup.ss;
    SpreadsheetApp.flush();

    if (action === 'createOrder') {
      if (isServerClosed()) {
        return jsonResponse({
          ok: false,
          outOfOrder: true,
          error: 'OUT OF ORDER: กรุณารอรอบการสั่งจอง ครั้งที่ 2/2570'
        });
      }

      const o = body.order;
      if (!o) {
        return jsonResponse({ ok: false, error: 'Missing order payload' });
      }

      const studentName = String(o.studentName || '').trim();
      const year = String(o.year || '').trim();
      const major = String(o.major || '').trim();
      const cleanPhone = String(o.phone || '').replace(/\D/g, '');
      const deliveryMethod = o.deliveryMethod === 'shipping' ? 'shipping' : 'pickup';

      if (!studentName || !year || !major || !/^\d{9,10}$/.test(cleanPhone)) {
        return jsonResponse({
          ok: false,
          error: 'Invalid student profile or phone number (must be 9–10 digits).'
        });
      }

      const priceCheck = computeAuthoritativeOrderTotal(o.items, deliveryMethod);
      if (!priceCheck.valid) {
        return jsonResponse({ ok: false, error: priceCheck.error });
      }

      if (Number(o.transferAmount || 0) !== priceCheck.grandTotal) {
        return jsonResponse({
          ok: false,
          error: 'Transfer amount does not match authoritative total.'
        });
      }

      const slipHash = String(o.slipHash || '').trim();
      const qrTransRef = String(o.qrTransRef || '').trim();
      const slipScore = Number(o.slipScore || 0);
      if (!slipHash || !qrTransRef || slipScore < 65) {
        return jsonResponse({
          ok: false,
          error: 'Official bank transfer slip with valid BOT Mini-QR is required.'
        });
      }

      const ordersSheet = ss.getSheetByName('Orders');
      const itemsSheet = ss.getSheetByName('OrderItems');

      // Re-read fresh orders INSIDE lock + flush to block concurrent duplicate slips
      const existingOrders = readAllOrders(ss);
      const dup = existingOrders.find(function (ex) {
        const hashMatch = ex.slipHash && ex.slipHash === slipHash;
        const qrRefMatch =
          ex.qrTransRef && String(ex.qrTransRef).trim().toUpperCase() === qrTransRef.toUpperCase();
        return hashMatch || qrRefMatch;
      });
      if (dup) {
        return jsonResponse({
          ok: false,
          duplicateSlip: true,
          error: 'Duplicate bank slip or transaction reference already submitted.'
        });
      }

      // Generate collision-proof sequential Booking ID inside mutex lock
      const finalOrderId = generateUniqueOrderId(ordersSheet);
      const serverCreatedAt = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd HH:mm:ss');

      const itemsSummary = priceCheck.items
        .map(function (i) {
          return i.name + ' (' + (i.size || '-') + ') x' + i.qty;
        })
        .join('; ');

      const safeThumb = String(o.slipDataUrl || '').slice(0, 45000);
      const sheetHeaders = ordersSheet.getRange(1, 1, 1, ordersSheet.getLastColumn()).getValues()[0];
      const rowDataMap = {
        orderId: finalOrderId,
        createdAt: serverCreatedAt,
        studentName: studentName,
        year: year,
        major: major,
        phone: "'" + cleanPhone,
        deliveryMethod: deliveryMethod,
        pickupSlot: o.pickupSlot || 'notify',
        itemsSummary: itemsSummary,
        itemsJson: JSON.stringify(priceCheck.items),
        total: priceCheck.grandTotal,
        transferAmount: priceCheck.grandTotal,
        transferDatetime: o.transferDatetime || '',
        transferRef: String(o.transferRef || '').trim(),
        slipFileName: String(o.slipFileName || '').trim(),
        slipThumbnail: safeThumb,
        slipHash: slipHash,
        qrTransRef: qrTransRef,
        slipScore: slipScore,
        statusStep: 2,
        pickedUp: false,
        pickedUpAt: '',
        pickedUpBy: ''
      };

      const alignedRow = sheetHeaders.map(function (colName) {
        return rowDataMap[colName] !== undefined ? rowDataMap[colName] : '';
      });
      ordersSheet.appendRow(alignedRow);

      const itemHeaders = itemsSheet.getRange(1, 1, 1, itemsSheet.getLastColumn()).getValues()[0];
      priceCheck.items.forEach(function (item) {
        const itemRowMap = {
          orderId: finalOrderId,
          createdAt: serverCreatedAt,
          studentName: studentName,
          productId: item.productId,
          productName: item.name,
          size: item.size || '-',
          summary: item.summary || '',
          qty: item.qty,
          unitPrice: item.unitPrice,
          lineTotal: item.qty * item.unitPrice,
          pickedUp: false
        };
        itemsSheet.appendRow(
          itemHeaders.map(function (colName) {
            return itemRowMap[colName] !== undefined ? itemRowMap[colName] : '';
          })
        );
      });

      // Flush writes and atomically rebuild summary & inventory stock BEFORE releasing lock
      SpreadsheetApp.flush();
      rebuildPurchaseSummary(ss);
      rebuildInventorySheet(ss, null);
      SpreadsheetApp.flush();

      return jsonResponse({
        ok: true,
        orderId: finalOrderId,
        createdAt: serverCreatedAt,
        total: priceCheck.grandTotal,
        serverTimeMs: new Date().getTime()
      });
    }

    if (action === 'logChat') {
      const c = body.entry;
      if (!c || !c.question) {
        return jsonResponse({ ok: false, error: 'Missing chat log entry' });
      }
      const chatSheet = ss.getSheetByName('ChatLogs');
      chatSheet.appendRow([
        c.logId || 'CHAT-' + new Date().getTime(),
        c.timestamp || '',
        c.lang || 'th',
        String(c.question || '').slice(0, 5000),
        String(c.answer || '').slice(0, 15000),
        c.matchedIntent || '',
        Boolean(c.inScope),
        c.source || 'typed'
      ]);
      return jsonResponse({ ok: true, logId: c.logId });
    }

    if (action === 'logActivities') {
      const entries = body.entries;
      if (!Array.isArray(entries) || entries.length === 0) {
        return jsonResponse({ ok: false, error: 'Missing activity log entries' });
      }
      const actSheet = ss.getSheetByName('ActivityLogs');
      const rows = entries.slice(0, 100).map(function (a) {
        return [
          a.logId || 'ACT-' + new Date().getTime(),
          a.timestamp || '',
          a.sessionId || '',
          a.event || '',
          a.category || '',
          String(a.detail || '').slice(0, 5000),
          a.lang || 'th',
          a.theme || 'light'
        ];
      });
      const startRow = actSheet.getLastRow() + 1;
      actSheet.getRange(startRow, 1, rows.length, SHEET_SCHEMA.ActivityLogs.length).setValues(rows);
      return jsonResponse({ ok: true, count: rows.length });
    }

    // All write operations below REQUIRE a valid authenticated Admin session token
    if (!verifyAdminToken(body.adminToken)) {
      return jsonResponse({
        ok: false,
        unauthorized: true,
        error: 'Unauthorized: Administrator session expired or missing.'
      });
    }

    if (action === 'setup') {
      rebuildPurchaseSummary(ss);
      rebuildInventorySheet(ss, null);
      return jsonResponse({ ok: true, createdSheets: setup.createdSheets });
    }

    if (action === 'saveInventory') {
      const items = body.items;
      if (!Array.isArray(items)) {
        return jsonResponse({ ok: false, error: 'Missing inventory items array' });
      }
      rebuildInventorySheet(ss, items);
      SpreadsheetApp.flush();
      return jsonResponse({ ok: true, count: items.length });
    }

    if (action === 'updateStatus' || action === 'deductPickup') {
      const targetId = String(body.orderId || '').trim().toUpperCase();
      if (!targetId) {
        return jsonResponse({ ok: false, error: 'Missing orderId' });
      }

      const ordersSheet = ss.getSheetByName('Orders');
      const data = ordersSheet.getDataRange().getValues();
      const headers = data[0];
      const col = {};
      headers.forEach(function (h, i) {
        col[h] = i;
      });

      let updated = false;
      for (let r = 1; r < data.length; r++) {
        if (String(data[r][col.orderId]).toUpperCase() === targetId) {
          if (action === 'updateStatus') {
            ordersSheet.getRange(r + 1, col.statusStep + 1).setValue(Number(body.statusStep || 4));
          } else if (action === 'deductPickup') {
            ordersSheet.getRange(r + 1, col.statusStep + 1).setValue(4);
            ordersSheet.getRange(r + 1, col.pickedUp + 1).setValue(true);
            ordersSheet.getRange(r + 1, col.pickedUpAt + 1).setValue(body.pickedUpAt || '');
            ordersSheet.getRange(r + 1, col.pickedUpBy + 1).setValue(body.pickedUpBy || '');
          }
          updated = true;
          break;
        }
      }

      if (updated && action === 'deductPickup') {
        const itemsSheet = ss.getSheetByName('OrderItems');
        const itemData = itemsSheet.getDataRange().getValues();
        const itemHeaders = itemData[0];
        const iOrderCol = itemHeaders.indexOf('orderId');
        const iPickedCol = itemHeaders.indexOf('pickedUp');
        if (iOrderCol >= 0 && iPickedCol >= 0) {
          for (let r = 1; r < itemData.length; r++) {
            if (String(itemData[r][iOrderCol]).toUpperCase() === targetId) {
              itemsSheet.getRange(r + 1, iPickedCol + 1).setValue(true);
            }
          }
        }
      }

      if (updated) {
        SpreadsheetApp.flush();
        rebuildPurchaseSummary(ss);
        rebuildInventorySheet(ss, null);
        SpreadsheetApp.flush();
      }

      return jsonResponse({ ok: updated, orderId: targetId });
    }

    return jsonResponse({ ok: false, error: 'Unknown POST action' });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}
