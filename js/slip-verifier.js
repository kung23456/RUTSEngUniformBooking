/**
 * Detailed Thai Bank Transfer Slip Verification Engine
 * 1. Multi-region BOT e-Slip Mini-QR decoder (via local jsQR + BarcodeDetector)
 * 2. EMVCo / BOT Slip Verify TLV parser (Sending Bank Code, TransRef, Country TH, CRC-16)
 * 3. Client-side OCR via Tesseract.js (tha+eng) verifying slip receipt cues, exact amount, and recipient
 */

(() => {
  'use strict';

  const TESSERACT_CDN_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

  const THAI_BANK_NAMES = {
    '002': 'ธนาคารกรุงเทพ (BBL)',
    '004': 'ธนาคารกสิกรไทย (KBANK)',
    '006': 'ธนาคารกรุงไทย (KTB)',
    '011': 'ธนาคารทหารไทยธนชาต (ttb)',
    '014': 'ธนาคารไทยพาณิชย์ (SCB)',
    '022': 'ธนาคารซีไอเอ็มบี ไทย (CIMBT)',
    '024': 'ธนาคารยูโอบี (UOB)',
    '025': 'ธนาคารกรุงศรีอยุธยา (BAY)',
    '030': 'ธนาคารออมสิน (GSB)',
    '033': 'ธนาคารอาคารสงเคราะห์ (GHB)',
    '034': 'ธ.ก.ส. (BAAC)',
    '065': 'ธนาคารธนชาต',
    '067': 'ธนาคารทิสโก้ (TISCO)',
    '069': 'ธนาคารเกียรตินาคินภัทร (KKP)',
    '071': 'ธนาคารไทยเครดิต',
    '073': 'ธนาคารแลนด์ แอนด์ เฮ้าส์ (LHBANK)'
  };

  let tesseractLoadPromise = null;

  function loadTesseractScript() {
    if (window.Tesseract && typeof window.Tesseract.createWorker === 'function') {
      return Promise.resolve(window.Tesseract);
    }
    if (tesseractLoadPromise) return tesseractLoadPromise;

    tesseractLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = TESSERACT_CDN_URL;
      script.async = true;
      const timer = setTimeout(() => {
        tesseractLoadPromise = null;
        reject(new Error('Tesseract CDN load timeout'));
      }, 12000);
      script.onload = () => {
        clearTimeout(timer);
        if (window.Tesseract && typeof window.Tesseract.createWorker === 'function') {
          resolve(window.Tesseract);
        } else {
          tesseractLoadPromise = null;
          reject(new Error('Tesseract unavailable after load'));
        }
      };
      script.onerror = () => {
        clearTimeout(timer);
        tesseractLoadPromise = null;
        reject(new Error('Failed to load Tesseract CDN'));
      };
      document.head.appendChild(script);
    });
    return tesseractLoadPromise;
  }

  function crc16CcittFalse(str) {
    let crc = 0xffff;
    for (let i = 0; i < str.length; i++) {
      crc ^= (str.charCodeAt(i) & 0xff) << 8;
      for (let bit = 0; bit < 8; bit++) {
        if (crc & 0x8000) crc = ((crc << 1) ^ 0x1021) & 0xffff;
        else crc = (crc << 1) & 0xffff;
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }

  function parseTlvSegments(raw) {
    const out = [];
    let pos = 0;
    while (pos + 4 <= raw.length) {
      const tag = raw.slice(pos, pos + 2);
      const lenStr = raw.slice(pos + 2, pos + 4);
      if (!/^\d{2}$/.test(lenStr)) break;
      const len = Number(lenStr);
      const valStart = pos + 4;
      const valEnd = valStart + len;
      if (valEnd > raw.length) break;
      out.push({ tag, len, value: raw.slice(valStart, valEnd), start: pos });
      pos = valEnd;
    }
    return out;
  }

  function parseBotSlipQr(payload) {
    const raw = String(payload || '').trim();
    if (!raw) return { isBotSlipQr: false, reason: 'empty' };
    if (/^https?:\/\//i.test(raw)) return { isBotSlipQr: false, isUrlQr: true, reason: 'url_qr' };

    const topTags = parseTlvSegments(raw);
    const root00 = topTags.find((t) => t.tag === '00');
    if (!root00) {
      return { isBotSlipQr: false, reason: 'no_root_00' };
    }

    // Parse nested TLV inside root tag 00 (standard BOT e-Slip format)
    let subTags = parseTlvSegments(root00.value);
    if (!subTags.length && root00.value === '01') {
      // Edge case where 000201 envelope prefixes the payload: try remainder
      const rest = raw.slice(6);
      const restTags = parseTlvSegments(rest);
      const inner00 = restTags.find((t) => t.tag === '00');
      if (inner00) subTags = parseTlvSegments(inner00.value);
    }

    const apiMarker = subTags.find((t) => t.tag === '00')?.value || '';
    const sendingBank = subTags.find((t) => t.tag === '01')?.value || '';
    const transRef = subTags.find((t) => t.tag === '02')?.value || '';
    const countryTag = topTags.find((t) => t.tag === '51')?.value || topTags.find((t) => t.tag === '58')?.value || '';
    const crcTag = topTags.find((t) => t.tag === '91') || topTags.find((t) => t.tag === '63');

    let crcValid = true;
    if (crcTag && crcTag.value.length === 4) {
      const bodyBeforeChecksum = raw.slice(0, crcTag.start + 4);
      crcValid = crc16CcittFalse(bodyBeforeChecksum) === crcTag.value.toUpperCase();
    }

    const looksLikeBotSlip =
      apiMarker.startsWith('000001') &&
      /^\d{3}$/.test(sendingBank) &&
      transRef.length >= 8 &&
      crcValid;

    if (!looksLikeBotSlip) {
      return {
        isBotSlipQr: false,
        reason: crcValid ? 'not_bot_slip_format' : 'invalid_crc',
        raw
      };
    }

    return {
      isBotSlipQr: true,
      sendingBank,
      sendingBankName: THAI_BANK_NAMES[sendingBank] || `Bank Code ${sendingBank}`,
      transRef,
      countryCode: countryTag || 'TH',
      crcValid,
      raw
    };
  }

  function decodeQrFromRegion(img, sx, sy, sw, sh, targetWidth, mode = 'normal') {
    if (typeof window.jsQR !== 'function') return null;
    const scale = targetWidth / Math.max(1, sw);
    const dw = Math.max(120, Math.round(sw * scale));
    const dh = Math.max(120, Math.round(sh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dw, dh);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

    const imageData = ctx.getImageData(0, 0, dw, dh);
    if (mode === 'contrast') {
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const v = lum > 142 ? 255 : 0;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
      }
    }

    const decoded = window.jsQR(imageData.data, dw, dh, { inversionAttempts: 'attemptBoth' });
    return decoded && decoded.data ? String(decoded.data).trim() : null;
  }

  async function scanSlipQr(img) {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const payloads = [];
    const seen = new Set();

    const addPayload = (p) => {
      if (p && !seen.has(p)) {
        seen.add(p);
        payloads.push(p);
      }
    };

    // 1. Native BarcodeDetector (if available)
    if ('BarcodeDetector' in window) {
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const hits = await detector.detect(img);
        hits.forEach((hit) => addPayload(String(hit.rawValue || '').trim()));
      } catch {
        // Ignore and continue with jsQR multi-region scans
      }
    }

    // 2. Multi-region jsQR scans (catches all Thai banks regardless of layout)
    const regions = [
      { sx: Math.round(w * 0.42), sy: Math.round(h * 0.48), sw: Math.round(w * 0.58), sh: Math.round(h * 0.52), tw: 620, mode: 'normal' },
      { sx: Math.round(w * 0.42), sy: Math.round(h * 0.48), sw: Math.round(w * 0.58), sh: Math.round(h * 0.52), tw: 620, mode: 'contrast' },
      { sx: 0, sy: Math.round(h * 0.45), sw: w, sh: Math.round(h * 0.55), tw: 880, mode: 'normal' },
      { sx: 0, sy: Math.round(h * 0.45), sw: w, sh: Math.round(h * 0.55), tw: 880, mode: 'contrast' },
      { sx: 0, sy: Math.round(h * 0.5), sw: Math.round(w * 0.55), sh: Math.round(h * 0.5), tw: 620, mode: 'normal' },
      { sx: 0, sy: 0, sw: w, sh: h, tw: Math.min(1000, Math.max(640, w)), mode: 'normal' }
    ];

    for (const r of regions) {
      try {
        const found = decodeQrFromRegion(img, r.sx, r.sy, r.sw, r.sh, r.tw, r.mode);
        if (found) {
          addPayload(found);
          const parsed = parseBotSlipQr(found);
          if (parsed.isBotSlipQr) break; // Found verified BOT slip QR
        }
      } catch {
        // Try next region
      }
    }

    const parsedList = payloads.map((p) => ({ raw: p, parsed: parseBotSlipQr(p) }));
    const botMatch = parsedList.find((x) => x.parsed.isBotSlipQr);
    const urlMatch = parsedList.find((x) => x.parsed.isUrlQr);

    if (botMatch) {
      return {
        status: 'bank_qr_detected',
        payloads,
        botQr: botMatch.parsed
      };
    }
    if (urlMatch) {
      return {
        status: 'invalid_url_qr',
        payloads,
        botQr: null
      };
    }
    if (payloads.length > 0) {
      return {
        status: 'non_bank_qr',
        payloads,
        botQr: null
      };
    }
    return {
      status: 'none_detected',
      payloads: [],
      botQr: null
    };
  }

  function buildOcrCanvas(img) {
    const targetW = Math.min(1100, Math.max(720, img.naturalWidth));
    const ratio = targetW / Math.max(1, img.naturalWidth);
    const targetH = Math.max(1, Math.round(img.naturalHeight * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return img;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Subtle grayscale contrast boost for sharper Thai bank fonts
    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      let lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      lum = Math.max(0, Math.min(255, (lum - 128) * 1.25 + 132));
      d[i] = lum;
      d[i + 1] = lum;
      d[i + 2] = lum;
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  function analyzeOcrText(rawText, expectedAmount, refInput) {
    const text = String(rawText || '');
    const normalized = text.replace(/\s+/g, ' ').trim();
    const compactLower = normalized.toLowerCase().replace(/\s+/g, '');
    const digitsOnly = normalized.replace(/[^0-9]/g, '');

    // 1. Check slip transfer cues (must look like an actual transfer receipt)
    const transferKeywords = [
      'โอนเงิน',
      'สำเร็จ',
      'จำนวน',
      'ค่าธรรมเนียม',
      'อ้างอิง',
      'เลขที่รายการ',
      'ไปยัง',
      'ผู้รับ',
      'บาท',
      'สแกน',
      'พร้อมเพย์',
      'transfer',
      'successful',
      'completed',
      'amount',
      'fee',
      'ref',
      'thb',
      'promptpay',
      'krungthai',
      'kbank',
      'scb',
      'bangkok',
      'krungsri'
    ];
    const matchedKeywords = transferKeywords.filter((kw) => compactLower.includes(kw.replace(/\s+/g, '')));
    const looksLikeSlipText = matchedKeywords.length >= 2;

    // 2. Extract monetary amounts (prefer X,XXX.XX or standalone number near amount cues)
    const decimalMatches = [...normalized.matchAll(/(?:^|\s|฿|บาท|THB)(\d{1,3}(?:,\d{3})*\.\d{2}|\d+\.\d{2})(?=\s|บาท|THB|$)/gi)];
    const integerCurrencyMatches = [...normalized.matchAll(/(\d{1,3}(?:,\d{3})+|\d{2,5})\s*(?:บาท|THB|฿)/gi)];
    const parsedAmounts = new Set();

    decimalMatches.forEach((m) => {
      const n = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0) parsedAmounts.add(Number(n.toFixed(2)));
    });
    integerCurrencyMatches.forEach((m) => {
      const n = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0) parsedAmounts.add(Number(n.toFixed(2)));
    });

    const amountList = Array.from(parsedAmounts);
    const amountMatchesSlip = amountList.some((a) => Math.abs(a - Number(expectedAmount)) < 0.01);

    // 3. Recipient match for Faculty Krungthai Bank account (663-4-67509-0 / เสรี, สิริภรณ์, ปานรดา)
    // Supports masked digits on KBANK/SCB/BBL/KTB slips (e.g., XXX-X-X7509-0 / 663-4-XXXXX-0 / X75090)
    const recipientTokens = [
      'เสรี',
      'ทองชุม',
      'สิริภรณ์',
      'ภัทรางกูน',
      'ปานรดา',
      'จ่ายวานิชย์',
      'seri',
      'thongchum',
      'siriporn',
      'panrada',
      '67509',
      '75090',
      '7509',
      '663467509',
      'คณะวิศว',
      'มทร'
    ];
    const matchedRecipientCues = recipientTokens.filter(
      (tok) => compactLower.includes(tok) || digitsOnly.includes(tok)
    );
    // Also check masked account pattern like 663-x-xxxxx-0 or xxx-x-x7509-0 or 509-0 / 5090
    const maskedAccRegex = /(?:663[-x*]{1,5}|[x*]{3}[-x*]{1,4})[0-9x*]{2,6}509[- ]?0/i;
    const recipientMatched = matchedRecipientCues.length > 0 || maskedAccRegex.test(normalized) || /509[- ]?0\b/.test(normalized);

    // 4. Optional ref check in OCR text
    const cleanRef = String(refInput || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanCompactAlpha = normalized.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const ocrMatchesRef = cleanRef.length >= 4 && cleanCompactAlpha.includes(cleanRef);

    return {
      text: normalized,
      looksLikeSlipText,
      matchedKeywords,
      parsedAmounts: amountList,
      amountMatchesSlip,
      recipientMatched,
      matchedRecipientCues,
      ocrMatchesRef
    };
  }

  async function runSlipOcr(img, expectedAmount, refInput, onProgress) {
    try {
      if (typeof onProgress === 'function') onProgress('loading');
      const Tesseract = await loadTesseractScript();
      if (typeof onProgress === 'function') onProgress('recognizing');

      const canvas = buildOcrCanvas(img);
      const worker = await Tesseract.createWorker('tha+eng', 1, {
        logger: () => {}
      });
      try {
        const res = await worker.recognize(canvas);
        const analysis = analyzeOcrText(res?.data?.text || '', expectedAmount, refInput);
        return { ok: true, ...analysis };
      } finally {
        await worker.terminate();
      }
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : 'OCR unavailable'
      };
    }
  }

  window.EngSlipVerifier = {
    scanSlipQr,
    parseBotSlipQr,
    runSlipOcr,
    analyzeOcrText,
    THAI_BANK_NAMES
  };
})();
