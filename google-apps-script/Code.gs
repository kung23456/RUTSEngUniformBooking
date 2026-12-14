/**
 * Google Apps Script Web App Backend
 * ระบบเก็บข้อมูลอัตโนมัติผ่าน Google Sheet ID: 1dK-5Ef5Fdjjr-YaGXc5AhWDwKwAKv5x2N_wIa2qjQTw
 * ระบบสั่งจองเสื้อและอุปกรณ์นักศึกษา คณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย
 *
 * วิธีติดตั้ง (ใช้เวลา ~1 นาที):
 * 1. เปิด Google Sheet: https://docs.google.com/spreadsheets/d/1dK-5Ef5Fdjjr-YaGXc5AhWDwKwAKv5x2N_wIa2qjQTw/edit
 * 2. ไปที่เมนู Extensions (ส่วนขยาย) > Apps Script
 * 3. วางโค้ดไฟล์นี้ทั้งหมดลงใน Code.gs แล้วกดบันทึก (Ctrl+S)
 * 4. กด Deploy > New deployment > เลือก Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. คัดลอก Web App URL มาใส่ในหน้า "ผู้ดูแลระบบ > ตั้งค่าการเชื่อมต่อ Google Sheet" (หรือใน js/data.js)
 */

const SPREADSHEET_ID = '1dK-5Ef5Fdjjr-YaGXc5AhWDwKwAKv5x2N_wIa2qjQTw';
const BOOKING_CLOSE_AT_ISO = '2027-01-31T00:00:00+07:00';

const SHEET_SCHEMA = {
  Orders: [
    'orderId',
    'createdAt',
    'studentId',
    'studentName',
    'year',
    'major',
    'phone',
    'contact',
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
    'studentId',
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

function getSpreadsheet() {
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

/**
 * ออกแบบและสร้างชีตพร้อมหัวตารางและรูปแบบอัตโนมัติหากยังไม่มี
 */
function setupSheetsIfNeeded() {
  const ss = getSpreadsheet();
  const createdSheets = [];

  Object.keys(SHEET_SCHEMA).forEach(function (sheetName) {
    let sheet = ss.getSheetByName(sheetName);
    const headers = SHEET_SCHEMA[sheetName];

    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
      createdSheets.push(sheetName);
    }

    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      const headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange
        .setBackground('#881337')
        .setFontColor('#FFFFFF')
        .setFontWeight('bold')
        .setHorizontalAlignment('center');
      sheet.autoResizeColumns(1, headers.length);
    } else {
      const existingLastCol = sheet.getLastColumn();
      const existingHeaders = sheet.getRange(1, 1, 1, existingLastCol).getValues()[0];
      const missing = headers.filter(function (h) {
        return existingHeaders.indexOf(h) === -1;
      });
      if (missing.length > 0) {
        const startCol = existingLastCol + 1;
        sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
        sheet
          .getRange(1, startCol, 1, missing.length)
          .setBackground('#881337')
          .setFontColor('#FFFFFF')
          .setFontWeight('bold')
          .setHorizontalAlignment('center');
      }
    }
  });

  // ลบ Sheet1 เริ่มต้นที่ว่างเปล่าออกหากสร้างชีตระบบครบแล้ว
  const defaultSheet = ss.getSheetByName('Sheet1') || ss.getSheetByName('แผ่น1');
  if (defaultSheet && ss.getSheets().length > 3 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  return { ss: ss, createdSheets: createdSheets };
}

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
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
      studentId: String(row[idx.studentId] || ''),
      studentName: String(row[idx.studentName] || ''),
      year: String(row[idx.year] || ''),
      major: String(row[idx.major] || ''),
      phone: String(row[idx.phone] || ''),
      contact: String(row[idx.contact] || ''),
      deliveryMethod: String(row[idx.deliveryMethod] || 'pickup'),
      pickupSlot: String(row[idx.pickupSlot] || ''),
      total: Number(row[idx.total] || 0),
      transferAmount: Number(row[idx.transferAmount] || 0),
      transferDatetime: String(row[idx.transferDatetime] || ''),
      transferRef: String(row[idx.transferRef] || ''),
      slipFileName: String(row[idx.slipFileName] || ''),
      slipDataUrl: String(row[idx.slipThumbnail] || ''),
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

function rebuildPurchaseSummary(ss) {
  const orders = readAllOrders(ss);
  const summaryMap = {};

  orders.forEach(function (order) {
    (order.items || []).forEach(function (item) {
      const size = item.size || '-';
      const key = (item.productId || item.name) + '::' + size;
      if (!summaryMap[key]) {
        summaryMap[key] = {
          productId: item.productId || '',
          productName: item.name || '',
          size: size,
          totalQty: 0,
          pickedUpQty: 0,
          totalAmount: 0
        };
      }
      const entry = summaryMap[key];
      const qty = Number(item.qty || 0);
      entry.totalQty += qty;
      if (order.pickedUp) entry.pickedUpQty += qty;
      entry.totalAmount += Number(item.unitPrice || 0) * qty;
    });
  });

  const summarySheet = ss.getSheetByName('PurchaseSummary');
  if (!summarySheet) return;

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
  if (Array.isArray(overrideItems)) {
    overrideItems.forEach(function (it) {
      catalogKeys[it.skuKey] = it;
      existingStockMap[it.skuKey] = Number(it.preparedStock || 0);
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
      if (k) {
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
    const setup = setupSheetsIfNeeded();
    const ss = setup.ss;
    const action = (e && e.parameter && e.parameter.action) || 'list';

    if (action === 'ping' || action === 'setup') {
      return jsonResponse({
        ok: true,
        spreadsheetId: SPREADSHEET_ID,
        createdSheets: setup.createdSheets,
        sheets: Object.keys(SHEET_SCHEMA)
      });
    }

    if (action === 'chatLogs') {
      return jsonResponse({ ok: true, chatLogs: readChatLogs(ss) });
    }

    if (action === 'inventory') {
      return jsonResponse({ ok: true, stockMap: readInventoryMap(ss) });
    }

    if (action === 'activityLogs') {
      return jsonResponse({ ok: true, activityLogs: readActivityLogs(ss) });
    }

    const orders = readAllOrders(ss);

    if (action === 'checkSlip' && (e.parameter.hash || e.parameter.ref)) {
      const targetHash = String(e.parameter.hash || '').trim();
      const targetRef = String(e.parameter.ref || '').trim().toUpperCase();
      const existingOrder = orders.find(function (o) {
        const hashDup = targetHash && o.slipHash && o.slipHash === targetHash;
        const refDup = targetRef && o.qrTransRef && String(o.qrTransRef).trim().toUpperCase() === targetRef;
        return hashDup || refDup;
      });
      return jsonResponse({
        ok: true,
        duplicate: Boolean(existingOrder),
        existingOrderId: existingOrder ? existingOrder.orderId : null
      });
    }

    if (action === 'track' && e.parameter.query) {
      const q = String(e.parameter.query).trim().toUpperCase();
      const found = orders.find(function (o) {
        return o.orderId.toUpperCase() === q || o.studentId.toUpperCase() === q;
      });
      return jsonResponse({ ok: true, order: found || null });
    }

    return jsonResponse({ ok: true, orders: orders });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const setup = setupSheetsIfNeeded();
    const ss = setup.ss;
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action || '';

    if (action === 'setup') {
      rebuildPurchaseSummary(ss);
      return jsonResponse({ ok: true, createdSheets: setup.createdSheets });
    }

    if (action === 'createOrder') {
      const closeAtMs = Date.parse(BOOKING_CLOSE_AT_ISO);
      if (!isNaN(closeAtMs) && new Date().getTime() >= closeAtMs) {
        return jsonResponse({
          ok: false,
          outOfOrder: true,
          error: 'OUT OF ORDER: กรุณารอรอบการสั่งจอง ครั้งที่ 2/2570'
        });
      }

      const o = body.order;
      if (!o || !o.orderId) {
        return jsonResponse({ ok: false, error: 'Missing order data' });
      }

      const ordersSheet = ss.getSheetByName('Orders');
      const itemsSheet = ss.getSheetByName('OrderItems');

      if (o.slipHash || o.qrTransRef) {
        const existingOrders = readAllOrders(ss);
        const dup = existingOrders.find(function (ex) {
          const hashMatch = o.slipHash && ex.slipHash && ex.slipHash === o.slipHash;
          const qrRefMatch =
            o.qrTransRef &&
            ex.qrTransRef &&
            String(ex.qrTransRef).trim().toUpperCase() === String(o.qrTransRef).trim().toUpperCase();
          return hashMatch || qrRefMatch;
        });
        if (dup) {
          return jsonResponse({
            ok: false,
            duplicateSlip: true,
            error: 'Duplicate slip detected (used in ' + dup.orderId + ')'
          });
        }
      }

      const itemsSummary = (o.items || [])
        .map(function (i) {
          return i.name + ' (' + (i.size || '-') + ') x' + i.qty;
        })
        .join('; ');

      const safeThumb = String(o.slipDataUrl || '').slice(0, 45000);
      const sheetHeaders = ordersSheet.getRange(1, 1, 1, ordersSheet.getLastColumn()).getValues()[0];
      const rowDataMap = {
        orderId: o.orderId,
        createdAt: o.createdAt,
        studentId: "'" + String(o.studentId || ''),
        studentName: o.studentName,
        year: o.year,
        major: o.major,
        phone: "'" + String(o.phone || ''),
        contact: o.contact || '',
        deliveryMethod: o.deliveryMethod,
        pickupSlot: o.pickupSlot,
        itemsSummary: itemsSummary,
        itemsJson: JSON.stringify(o.items || []),
        total: Number(o.total || 0),
        transferAmount: Number(o.transferAmount || 0),
        transferDatetime: o.transferDatetime || '',
        transferRef: o.transferRef || '',
        slipFileName: o.slipFileName || '',
        slipThumbnail: safeThumb,
        slipHash: o.slipHash || '',
        qrTransRef: o.qrTransRef || '',
        slipScore: Number(o.slipScore || 0),
        statusStep: Number(o.statusStep || 2),
        pickedUp: Boolean(o.pickedUp),
        pickedUpAt: o.pickedUpAt || '',
        pickedUpBy: o.pickedUpBy || ''
      };
      const alignedRow = sheetHeaders.map(function (colName) {
        return rowDataMap[colName] !== undefined ? rowDataMap[colName] : '';
      });
      ordersSheet.appendRow(alignedRow);

      (o.items || []).forEach(function (item) {
        const qty = Number(item.qty || 0);
        const unit = Number(item.unitPrice || 0);
        itemsSheet.appendRow([
          o.orderId,
          o.createdAt,
          "'" + String(o.studentId || ''),
          o.studentName,
          item.productId || '',
          item.name || '',
          item.size || '-',
          item.summary || '',
          qty,
          unit,
          qty * unit,
          Boolean(o.pickedUp)
        ]);
      });

      rebuildPurchaseSummary(ss);
      rebuildInventorySheet(ss, null);
      return jsonResponse({ ok: true, orderId: o.orderId });
    }

    if (action === 'saveInventory') {
      const items = body.items;
      if (!Array.isArray(items)) {
        return jsonResponse({ ok: false, error: 'Missing inventory items array' });
      }
      rebuildInventorySheet(ss, items);
      return jsonResponse({ ok: true, count: items.length });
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
        rebuildPurchaseSummary(ss);
        rebuildInventorySheet(ss, null);
      }

      return jsonResponse({ ok: updated, orderId: targetId });
    }

    return jsonResponse({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}
