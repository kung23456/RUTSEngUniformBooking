/**
 * Offline Website-Scoped Q&A Chatbot
 * ระบบถาม-ตอบออฟไลน์ (เฉพาะข้อมูลภายในเว็บไซต์สั่งจองเสื้อและอุปกรณ์ฯ คณะวิศวกรรมศาสตร์เท่านั้น)
 */

(() => {
  'use strict';

  const CHAT_COPY = {
    th: {
      launcherLabel: 'ถาม–ตอบ',
      headerTitle: 'ผู้ช่วยตอบคำถาม RUTS ENG Uniform',
      headerSub: 'Offline • ข้อมูลภายในเว็บไซต์นี้เท่านั้น',
      welcome:
        'สวัสดีครับ! ผมเป็นผู้ช่วยถาม–ตอบแบบออฟไลน์สำหรับระบบสั่งจองเสื้อและอุปกรณ์สำหรับนักศึกษา คณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย อำเภอเมือง จังหวัดสงขลา ถามเรื่องราคา ไซส์เสื้อ ชุดอุปกรณ์ หลักสูตรสาขาวิชา บัญชีโอนเงิน การคัดกรองสลิป หรือพิมพ์รหัสใบจองเพื่อเช็กสถานะได้เลยครับ',
      placeholder: 'พิมพ์คำถามเกี่ยวกับการสั่งจองในเว็บนี้...',
      sendBtn: 'ส่ง',
      clearTitle: 'ล้างประวัติแชท',
      closeTitle: 'ปิดหน้าต่างแชท',
      quickLabel: 'คำถามยอดนิยม:',
      quickChips: [
        'ราคาสินค้าทั้งหมด',
        'ไซส์เสื้อช็อป & เสื้อกิจกรรม',
        'ชุดอุปกรณ์ชาย/หญิง มีอะไรบ้าง',
        'บัญชีโอนเงิน & แนบสลิป',
        'หลักสูตรสาขาวิชาที่เปิดรับ',
        'ไม่มีจุดลองไซส์ใช่ไหม',
        'วิธีรับสินค้า & ค่าส่ง'
      ],
      outOfScope:
        'ขออภัยครับ ผมสามารถตอบได้เฉพาะข้อมูลที่อยู่ภายในเว็บไซต์ระบบสั่งจองเสื้อและอุปกรณ์นักศึกษา คณะวิศวกรรมศาสตร์ เท่านั้น (เช่น ราคาสินค้า, ไซส์จริง, ชุดอุปกรณ์ชาย/หญิง, 14 หลักสูตรสาขาวิชา, บัญชีธนาคารกรุงไทย, การตรวจสอบสลิป และสถานะใบสั่งจอง) ลองเลือกหัวข้อด้านล่างได้เลยครับ:'
    },
    en: {
      launcherLabel: 'Q&A Bot',
      headerTitle: 'RUTS ENG Uniform Assistant',
      headerSub: 'Offline • Website Info Only',
      welcome:
        'Hello! I am the offline Q&A assistant for the Student Pre-order website of the Faculty of Engineering, RUTS, Mueang District, Songkhla. Ask me about item prices, real shirt sizes, Male/Female kits, the 14 engineering curricula, Krungthai Bank transfer details, slip screening, or enter a Booking ID to check status.',
      placeholder: 'Ask a question about this website...',
      sendBtn: 'Send',
      clearTitle: 'Clear chat history',
      closeTitle: 'Close chat',
      quickLabel: 'Quick topics:',
      quickChips: [
        'All item prices',
        'Workshop & activity shirt sizes',
        'Male & Female kit contents',
        'Bank account & slip rules',
        '14 Engineering curricula',
        'Is there a fitting booth?',
        'Pickup & EMS shipping'
      ],
      outOfScope:
        'Sorry, I can only answer questions strictly about the information on this Faculty of Engineering Pre-order website (item prices, shirt sizes, M/F uniform kits, 14 curricula, Krungthai Bank transfer details, slip checks, and order tracking). Please try one of the topics below:'
    }
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatLines(lines) {
    return lines.map((l) => escapeHtml(l)).join('<br/>');
  }

  function getContext() {
    if (typeof window.EngGearContext === 'function') {
      return window.EngGearContext();
    }
    return { lang: document.documentElement.lang === 'en' ? 'en' : 'th', orders: [] };
  }

  // ---------- Dynamic Website-Only Knowledge Builders ----------
  function buildAllPricesReply(isEn) {
    const lines = PRODUCT_CATALOG.map((p, idx) => {
      const name = isEn ? p.nameEn : p.nameTh;
      if (p.id === 'eng-shop-shirt') {
        return isEn
          ? `${idx + 1}. ${name}: Sizes S–XL = 380 THB | Sizes 2XL–6XL = 400 THB`
          : `${idx + 1}. ${name}: ไซส์ S–XL ตัวละ 380 บาท | ไซส์ 2XL–6XL ตัวละ 400 บาท`;
      }
      return isEn
        ? `${idx + 1}. ${name}: ${p.price} THB`
        : `${idx + 1}. ${name}: ${p.price} บาท`;
    });

    return [
      isEn ? 'Available items on this website (5 items total):' : 'รายการสินค้าที่เปิดให้สั่งจองในเว็บไซต์มีทั้งหมด 5 รายการ ดังนี้ครับ:',
      ...lines
    ];
  }

  function buildWorkshopReply(isEn) {
    const specs = Object.entries(SIZE_SPECS.workshop)
      .map(([sz, d]) => `${sz} (${isEn ? 'Chest' : 'อก'} ${d.chest}, ${isEn ? 'Len' : 'ยาว'} ${d.length})`)
      .join(' • ');
    return isEn
      ? [
          'Faculty of Engineering Workshop Shirt (Navy Blue):',
          '• Sizes S, M, L, XL: 380 THB',
          '• Sizes 2XL, 3XL, 4XL, 5XL, 6XL: 400 THB',
          `• Official Measurements: ${specs}`
        ]
      : [
          'เสื้อช็อปคณะวิศวกรรมศาสตร์ (สีกรมท่า):',
          '• ไซส์ S, M, L, XL ราคาตัวละ 380 บาท',
          '• ไซส์ 2XL, 3XL, 4XL, 5XL, 6XL ราคาตัวละ 400 บาท',
          `• ขนาดจริง: ${specs}`
        ];
  }

  function buildActivityShirtsReply(isEn) {
    const specs = Object.entries(SIZE_SPECS.activity)
      .map(([sz, d]) => `${sz} (${isEn ? 'Chest' : 'อก'} ${d.chest}, ${isEn ? 'Len' : 'ยาว'} ${d.length})`)
      .join(' • ');
    return isEn
      ? [
          'Activity Polo Shirts (250 THB across all sizes):',
          '• Faculty of Engineering Activity Shirt (Maroon/Gold): 250 THB',
          '• University Activity Shirt (Yellow/Navy): 250 THB',
          `• Official Sizes (SS–6XL): ${specs}`
        ]
      : [
          'เสื้อโปโลกิจกรรม (ราคาตัวละ 250 บาทเท่ากันทุกไซส์):',
          '• เสื้อกิจกรรมคณะวิศวกรรมศาสตร์ (สีเลือดหมูขลิบเหลืองทอง): 250 บาท',
          '• เสื้อกิจกรรมมหาวิทยาลัย (สีเหลือง–กรมท่า): 250 บาท',
          `• ขนาดจริง (SS–6XL): ${specs}`
        ];
  }

  function buildSizeReply(isEn) {
    const wSpecs = Object.entries(SIZE_SPECS.workshop)
      .map(([sz, d]) => `${sz}: ${d.chest}/${d.length}`)
      .join(', ');
    const aSpecs = Object.entries(SIZE_SPECS.activity)
      .map(([sz, d]) => `${sz}: ${d.chest}/${d.length}`)
      .join(', ');

    return isEn
      ? [
          'Official Shirt Measurements (Chest / Length in inches):',
          `• Workshop Shirt (S–6XL): ${wSpecs}`,
          `• Faculty & University Activity Shirts (SS–6XL): ${aSpecs}`,
          'Note: No on-site fitting booth is available. You can view exact measurements when picking a size in the product dialog.'
        ]
      : [
          'ขนาดไซส์เสื้อจริงบนเว็บไซต์ (รอบอก / ความยาว หน่วยนิ้ว):',
          `• เสื้อช็อป (S–6XL): ${wSpecs}`,
          `• เสื้อกิจกรรมคณะ & มหาวิทยาลัย (SS–6XL): ${aSpecs}`,
          'หมายเหตุ: ไม่มีจุดบริการลองไซส์เสื้อหน้างาน สามารถดูขนาดจริงของแต่ละไซส์ได้ตอนกดเลือกสินค้าครับ'
        ];
  }

  function buildKitsReply(isEn) {
    return isEn
      ? [
          'Student Uniform Accessory Sets:',
          '• Male Student Set (260 THB): Belt buckle, necktie, and tie clip (3 pieces).',
          '• Female Student Set (130 THB): Belt buckle, chest crest pin, uniform buttons, and collar pins (4 pieces).'
        ]
      : [
          'ชุดอุปกรณ์นักศึกษา ชาย / หญิง:',
          '• ชุดอุปกรณ์นักศึกษาชาย (ชุดละ 260 บาท): ประกอบด้วย หัวเข็มขัด, เนคไทน์ และเข็มหนีบไทน์',
          '• ชุดอุปกรณ์นักศึกษาหญิง (ชุดละ 130 บาท): ประกอบด้วย หัวเข็มขัด, เข็มติดหน้าอก, กระดุม และตุ้งติ้ง'
        ];
  }

  function buildPaymentReply(isEn) {
    return isEn
      ? [
          'Bank Account & Payment Policy:',
          `• Bank: ${BANK_ACCOUNT_INFO.bankNameEn}`,
          `• Account No.: ${BANK_ACCOUNT_INFO.accountNumber}`,
          `• Account Name: ${BANK_ACCOUNT_INFO.accountNameEn}`,
          '• Policy: Your pre-order is complete ONLY after transferring the exact total, attaching a valid slip image (JPG/PNG/WEBP, max 5 MB), passing the preliminary slip check, and confirming payment.'
        ]
      : [
          'ข้อมูลบัญชีรับโอนเงินและเงื่อนไขการสั่งจอง:',
          `• ธนาคาร: ${BANK_ACCOUNT_INFO.bankNameTh}`,
          `• เลขที่บัญชี: ${BANK_ACCOUNT_INFO.accountNumber}`,
          `• ชื่อบัญชี: ${BANK_ACCOUNT_INFO.accountNameTh}`,
          '• เงื่อนไขสำคัญ: ระบบสั่งจองจะเสร็จสิ้นเมื่อท่านชำระเงินและแนบสลิปถูกต้อง (JPG/PNG/WEBP ไม่เกิน 5 MB) พร้อมกดตรวจสอบสลิปเบื้องต้นผ่านแล้วเท่านั้น ไม่รับชำระหน้างานครับ'
        ];
  }

  function buildMajorsReply(isEn) {
    const list = ENGINEERING_MAJORS.map((m, idx) => `${idx + 1}. ${isEn ? m.en : m.th}`);
    return [
      isEn
        ? `Available Engineering Curricula (${ENGINEERING_MAJORS.length} programs):`
        : `หลักสูตรสาขาวิชาในระบบทั้งหมด ${ENGINEERING_MAJORS.length} หลักสูตร:`,
      ...list
    ];
  }

  function buildNoFittingReply(isEn) {
    return isEn
      ? [
          'There is NO on-site size fitting booth service.',
          'Please measure the chest width (inches) of a shirt you already wear comfortably and compare it with the exact chest/length specs shown when selecting each shirt size.'
        ]
      : [
          'เว็บไซต์นี้ไม่มีจุดบริการลองไซส์เสื้อหน้างานครับ',
          'แนะนำให้วัดขนาดรอบอกเสื้อตัวที่สวมใส่พอดีอยู่แล้ว (หน่วยนิ้ว) แล้วเทียบกับขนาดรอบอกและความยาวจริงที่แสดงขึ้นให้ตอนกดเลือกไซส์สินค้า (เสื้อช็อป 36"–52" / เสื้อกิจกรรม 34"–52")'
        ];
  }

  function buildDeliveryReply(isEn) {
    return isEn
      ? [
          'Pickup Location & Contact:',
          '• Round 1/2570 closes on 30 January 2027.',
          `• Contact Office: ${ADMIN_CONFIG.officeLocationEn}`,
          '• Self-Pickup: The Faculty will notify you once items are ready for handover. Present your Booking ID (e.g., ENG-2570-XXXX) or a screenshot of your order slip at Sriwitsawawittaya Building, 3rd Floor, Faculty of Engineering, or check status in "Track Order".',
          `• EMS Postal Delivery: Flat fee +${SHIPPING_FEE} THB (enter your shipping address in Step 1).`
        ]
      : [
          'ช่องทางรับสินค้าและติดต่อสำนักงาน:',
          '• รอบที่ 1/2570 ปิดรับสั่งจอง รอบที่ 1 วันที่ 30 มกราคม 2570',
          `• ติดต่อได้ที่: ${ADMIN_CONFIG.officeLocationTh}`,
          '• การรับสินค้า: คณะจะได้แจ้งให้ทราบเมื่อสินค้าพร้อมสำหรับส่งมอบ โดยแจ้งนำรหัสสั่งจอง (เช่น ENG-2570-XXXX) หรือแคปรูปใบสั่งจองจากระบบ มารับสินค้าที่ อาคารศรีวิศววิทยา ชั้น 3 คณะวิศวกรรมศาสตร์ หรือตรวจสอบสถานะได้ในเมนู "ติดตามสถานะ"',
          `• จัดส่งทางพัสดุ EMS: ค่าจัดส่งเหมาจ่าย +${SHIPPING_FEE} บาท (กรอกที่อยู่จัดส่งในขั้นตอนที่ 1)`
        ];
  }

  function buildWorkflowReply(isEn) {
    return isEn
      ? [
          'How to Pre-order in 4 Steps (Round 1/2570 closes 30 Jan 2027 at 24:00 hrs):',
          '1. Choose your shirt/kit sizes in the Catalog and add them to Cart.',
          '2. Fill in student details & delivery method, then click to review the net order summary.',
          '3. Transfer the exact net amount to Krungthai Bank (663-4-67509-0), upload your slip, fill in transfer time/ref, and click "Run Preliminary Slip Check".',
          '4. Click "Confirm Payment & Issue Booking Slip" to get your Booking ID (ENG-2570-XXXX). The Faculty will notify you when items are ready at Sriwitsawawittaya Building, 3rd Floor.'
        ]
      : [
          'ขั้นตอนการสั่งจอง 4 ขั้นตอน (รอบที่ 1/2570 ปิดรับ 30 ม.ค. 2570 เวลา 24.00 น.):',
          '1. เลือกเสื้อหรือชุดอุปกรณ์ที่ต้องการจากรายการสินค้า (กดเลือกไซส์/สาขา) แล้วเพิ่มลงตะกร้า',
          '2. กรอกข้อมูลนักศึกษาและเลือกรับที่คณะหรือส่ง EMS จากนั้นกด "สรุปยอดการสั่งจองก่อนยืนยัน"',
          '3. โอนเงินเข้าบัญชีธนาคารกรุงไทย (663-4-67509-0) แนบไฟล์สลิป กรอกยอด/เวลา/รหัสอ้างอิง แล้วกด "ตรวจสอบสลิปเบื้องต้น"',
          '4. กด "ยืนยันการโอนเงินและออกใบสั่งจอง" เพื่อรับรหัสใบจอง (ENG-2570-XXXX) คณะจะได้แจ้งให้ทราบเมื่อสินค้าพร้อมสำหรับส่งมอบ ณ อาคารศรีวิศววิทยา ชั้น 3'
        ];
  }

  function buildContactAdminReply(isEn) {
    return isEn
      ? [
          'Contact & Administration:',
          `• Contact Office: ${ADMIN_CONFIG.officeLocationEn}`,
          `• System Administrator: ${ADMIN_CONFIG.roleTitleEn}`,
          `• Website QR Code & Admin Portal are available at the bottom footer and top navigation bar.`
        ]
      : [
          'ช่องทางการติดต่อและผู้ดูแลระบบ:',
          `• ช่องทางการติดต่อ: ${ADMIN_CONFIG.officeLocationTh}`,
          `• ผู้ดูแลระบบ: ${ADMIN_CONFIG.roleTitleTh}`,
          '• สามารถสแกน/ดาวน์โหลด QR Code ของเว็บไซต์ได้ที่ส่วนท้ายหน้าเว็บ และเข้าสู่หน้าผู้ดูแลระบบผ่านปุ่ม "ผู้ดูแลระบบ"'
        ];
  }

  function buildOrderLookupReply(order, isEn) {
    const stepNamesTh = [
      '',
      'บันทึกข้อมูลสั่งจองแล้ว',
      'แนบสลิปและตรวจสอบเบื้องต้นแล้ว (รอเจ้าหน้าที่ตรวจสอบยอด)',
      'กำลังจัดเตรียมสินค้า (พร้อมเบิกที่อาคารศรีวิศววิทยา ชั้น 3)',
      'พร้อมรับสินค้าที่อาคารศรีวิศววิทยา ชั้น 3 / จัดส่ง',
      'รับสินค้าและตัดระบบเรียบร้อยแล้ว'
    ];
    const stepNamesEn = [
      '',
      'Order Submitted',
      'Slip Pre-Checked (Pending staff verification)',
      'Preparing Items',
      'Ready for Pickup (Sriwitsawawittaya 3F) / Shipped',
      'Picked Up & Deducted from System'
    ];
    const effectiveStep = order.pickedUp ? 5 : order.statusStep;
    const statusText = (isEn ? stepNamesEn : stepNamesTh)[effectiveStep] || '-';
    const itemsText = (order.items || [])
      .map((i) => `• ${isEn ? i.nameEn || i.name : i.name} × ${i.qty}`)
      .join('\n');

    return [
      isEn
        ? `Order Status for ${order.orderId} (${order.studentName}):`
        : `สถานะใบสั่งจอง ${order.orderId} (${order.studentName}):`,
      `${isEn ? 'Current Status' : 'สถานะปัจจุบัน'}: ${statusText}`,
      `${isEn ? 'Total Paid' : 'ยอดชำระ'}: ${Number(order.total || 0).toLocaleString('en-US')} ${isEn ? 'THB' : 'บาท'}`,
      ...itemsText.split('\n')
    ];
  }

  function buildProxyPickupReply(isEn) {
    return isEn
      ? [
          'Yes, a friend can pick up your order on your behalf, provided they present your booking confirmation / order slip evidence (Booking ID such as ENG-2570-XXXX or screenshot) at Sriwitsawawittaya Building, 3rd Floor.'
        ]
      : [
          'ได้คะ แต่ต้องแสดงหลักฐานการจองด้วยนะค่ะ',
          '• ให้เพื่อนนำรหัสสั่งจอง (เช่น ENG-2570-XXXX) หรือแคปรูปใบสั่งจองจากระบบมาแสดงที่ อาคารศรีวิศววิทยา ชั้น 3 คณะวิศวกรรมศาสตร์ เพื่อทำการเบิกสินค้าครับ'
        ];
  }

  // ---------- Intent Matching Engine ----------
  const INTENT_RULES = [
    {
      id: 'proxyPickup',
      keywords: ['ฝากเพื่อน', 'รับแทน', 'มารับแทน', 'เพื่อนรับ', 'รับของแทน', 'friend pickup', 'someone else', 'behalf'],
      handler: buildProxyPickupReply
    },
    {
      id: 'workshop',
      keywords: ['เสื้อช็อป', 'เสื้อชอป', 'ช็อป', 'ชอป', 'workshop'],
      handler: buildWorkshopReply
    },
    {
      id: 'activity',
      keywords: ['เสื้อกิจกรรม', 'กิจกรรมคณะ', 'กิจกรรมมหาวิทยาลัย', 'โปโล', 'สีเลือดหมู', 'สีเหลือง', 'activity', 'polo'],
      handler: buildActivityShirtsReply
    },
    {
      id: 'kits',
      keywords: [
        'อุปกรณ์', 'นักศึกษาชาย', 'นักศึกษาหญิง', 'เข็มขัด', 'หัวเข็มขัด',
        'เนคไท', 'ไทน์', 'เข็มหนีบ', 'เข็มติดหน้าอก', 'กระดุม', 'ตุ้งติ้ง',
        'male set', 'female set', 'necktie', 'buckle', 'tie clip', 'kit', 'accessories'
      ],
      handler: buildKitsReply
    },
    {
      id: 'noFitting',
      keywords: ['ลองไซส์', 'ลองไซต์', 'ลองเสื้อ', 'จุดลอง', 'fitting', 'try on'],
      handler: buildNoFittingReply
    },
    {
      id: 'sizes',
      keywords: ['ไซส์', 'ไซต์', 'ขนาด', 'รอบอก', 'ความยาว', '2xl', '3xl', '4xl', '5xl', '6xl', 'size', 'chest', 'measurement'],
      handler: buildSizeReply
    },
    {
      id: 'payment',
      keywords: [
        'บัญชี', 'เลขที่บัญชี', 'กรุงไทย', 'โอน', 'ชำระ', 'จ่ายเงิน', 'สลิป', 'หน้างาน',
        'เสรี', 'สิริภรณ์', 'ปานรดา', '663', 'bank', 'krungthai', 'account', 'transfer', 'slip', 'pay'
      ],
      handler: buildPaymentReply
    },
    {
      id: 'majors',
      keywords: [
        'สาขา', 'หลักสูตร', 'ภาควิชา', 'โยธา', 'ระบบราง', 'สำรวจ', 'เครื่องกล',
        'ไฟฟ้า', 'อิเล็กทรอนิกส์', 'โทรคมนาคม', 'อุตสาหการ', 'การผลิต', 'คอมพิวเตอร์',
        'ปัญญาประดิษฐ์', 'นวัตกรรมดิจิทัล', 'major', 'curriculum', 'curricula', 'program', 'department'
      ],
      handler: buildMajorsReply
    },
    {
      id: 'contact',
      keywords: [
        'ติดต่อ', 'สำนักงานคณบดี', 'ศรีวิศววิทยา', 'ชั้น 3', 'ผู้ดูแล', 'หัวหน้าสำนักงาน',
        'สงขลา', 'อำเภอเมือง', 'มทร', 'qr', 'คิวอาร์', 'contact', 'dean', 'admin', 'office', 'building', 'floor', 'songkhla', 'mueang'
      ],
      handler: buildContactAdminReply
    },
    {
      id: 'delivery',
      keywords: ['รับสินค้า', 'รับของ', 'รับที่ไหน', 'จัดส่ง', 'พัสดุ', 'ems', 'ค่าส่ง', 'วันรับ', 'pickup', 'shipping', 'delivery'],
      handler: buildDeliveryReply
    },
    {
      id: 'workflow',
      keywords: ['ขั้นตอน', 'วิธีจอง', 'สั่งยังไง', 'จองยังไง', 'วิธีสั่ง', 'ติดตาม', 'สถานะ', 'ใบจอง', 'how to', 'step', 'track', 'status'],
      handler: buildWorkflowReply
    },
    {
      id: 'prices',
      keywords: ['ราคา', 'เท่าไร', 'เท่าไหร่', 'กี่บาท', 'สินค้า', 'ทั้งหมด', 'มีอะไรบ้าง', 'รายการ', 'price', 'cost', 'product', 'item', 'catalog'],
      handler: buildAllPricesReply
    },
    {
      id: 'greeting',
      keywords: ['สวัสดี', 'หวัดดี', 'ดีครับ', 'ดีค่ะ', 'hello', 'hi ', 'hey', 'ช่วยอะไรได้', 'ทำอะไรได้'],
      exactWords: ['hi', 'hello', 'hey', 'สวัสดี', 'สวัสดีครับ', 'สวัสดีค่ะ'],
      handler: (isEn) => [CHAT_COPY[isEn ? 'en' : 'th'].welcome]
    }
  ];

  function resolveBotAnswer(rawInput) {
    const text = rawInput.trim();
    const lower = text.toLowerCase();
    const ctx = getContext();
    const isEn = ctx.lang === 'en';

    // 1. Check if the user typed a Booking ID (ENG-2570-XXXX / ENG-2569-XXXX) or Student ID (8-13 digits)
    const idMatch = text.match(/ENG-25(?:69|70)-\d{4}|\b\d{8,13}\b/i);
    if (idMatch && Array.isArray(ctx.orders)) {
      const targetId = idMatch[0].toUpperCase();
      const found = ctx.orders.find(
        (o) => o.orderId.toUpperCase() === targetId || o.studentId.toUpperCase() === targetId
      );
      if (found) {
        return { inScope: true, matchedIntent: 'order_lookup', lines: buildOrderLookupReply(found, isEn) };
      }
      return {
        inScope: true,
        matchedIntent: 'order_lookup_not_found',
        lines: [
          isEn
            ? `No booking record found for "${idMatch[0]}". Sample IDs you can test: ENG-2570-0101, ENG-2570-0102, or 6901045123.`
            : `ไม่พบข้อมูลใบสั่งจองสำหรับรหัส "${idMatch[0]}" ในระบบครับ (สามารถทดลองค้นหารหัสตัวอย่าง ENG-2570-0101, ENG-2570-0102 หรือ 6901045123 ได้)`
        ]
      };
    }

    // 2. Score all website-only intent rules
    let bestRule = null;
    let bestScore = 0;

    for (const rule of INTENT_RULES) {
      let score = 0;
      if (rule.exactWords && rule.exactWords.includes(lower)) {
        score += 5;
      }
      for (const kw of rule.keywords) {
        if (lower.includes(kw)) {
          score += kw.length >= 5 ? 3 : 2;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestRule = rule;
      }
    }

    if (bestRule && bestScore > 0) {
      return { inScope: true, matchedIntent: bestRule.id, lines: bestRule.handler(isEn) };
    }

    // 3. Strictly refuse out-of-scope questions
    return {
      inScope: false,
      matchedIntent: 'out_of_scope',
      lines: [CHAT_COPY[isEn ? 'en' : 'th'].outOfScope]
    };
  }

  // ---------- Q&A Storage & Google Sheet Sync ----------
  const CHAT_LOG_KEY = 'eng_gear_chat_logs_v1';

  function loadChatLogs() {
    try {
      const raw = localStorage.getItem(CHAT_LOG_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveChatLogs(logs) {
    try {
      localStorage.setItem(CHAT_LOG_KEY, JSON.stringify((logs || []).slice(0, 500)));
    } catch {
      // Ignore storage quota errors
    }
  }

  function recordChatInteraction(question, result, source) {
    const { lang } = getContext();
    const now = new Date();
    const timestamp = `${now.toLocaleDateString('th-TH')} ${now.toTimeString().slice(0, 8)}`;
    const entry = {
      logId: `CHAT-${now.getTime().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
      timestamp,
      lang: lang === 'en' ? 'en' : 'th',
      question,
      answer: (result.lines || []).join('\n'),
      matchedIntent: result.matchedIntent || 'unknown',
      inScope: Boolean(result.inScope),
      source: source || 'typed'
    };

    const logs = loadChatLogs();
    logs.unshift(entry);
    saveChatLogs(logs);

    if (typeof window !== 'undefined' && window.EngSheetsSync && window.EngSheetsSync.isConfigured()) {
      try {
        window.EngSheetsSync.logChat(entry).catch(() => {});
      } catch {
        // Offline / fallback already saved locally
      }
    }
    return entry;
  }

  // ---------- UI Controller ----------
  const chatState = {
    isOpen: false,
    messages: []
  };

  function getCopy() {
    const { lang } = getContext();
    return CHAT_COPY[lang === 'en' ? 'en' : 'th'];
  }

  function appendMessage(sender, lines, showChips = false) {
    chatState.messages.push({ sender, lines, showChips });
    renderMessages();
  }

  function renderMessages() {
    const body = document.getElementById('chatbotMessages');
    if (!body) return;
    const copy = getCopy();

    body.innerHTML = chatState.messages
      .map((msg) => {
        const cls = msg.sender === 'user' ? 'chatbot-msg user' : 'chatbot-msg bot';
        const chipsHtml =
          msg.showChips && msg.sender === 'bot'
            ? `<div class="chatbot-chips">${copy.quickChips
                .map((c) => `<button type="button" class="chatbot-chip" data-chat-chip="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
                .join('')}</div>`
            : '';
        return `
          <div class="${cls}">
            <div class="chatbot-bubble">${formatLines(msg.lines)}</div>
            ${chipsHtml}
          </div>
        `;
      })
      .join('');

    body.scrollTop = body.scrollHeight;
  }

  function syncChatbotLanguage() {
    const copy = getCopy();
    const launcherLbl = document.getElementById('chatbotLauncherLabel');
    const titleEl = document.getElementById('chatbotTitle');
    const subEl = document.getElementById('chatbotSubtitle');
    const inputEl = document.getElementById('chatbotInput');
    const sendBtn = document.getElementById('chatbotSendBtn');
    const clearBtn = document.getElementById('chatbotClearBtn');
    const closeBtn = document.getElementById('chatbotCloseBtn');
    const quickBar = document.getElementById('chatbotQuickBar');

    if (launcherLbl) launcherLbl.textContent = copy.launcherLabel;
    if (titleEl) titleEl.textContent = copy.headerTitle;
    if (subEl) subEl.textContent = copy.headerSub;
    if (inputEl) inputEl.setAttribute('placeholder', copy.placeholder);
    if (sendBtn) sendBtn.textContent = copy.sendBtn;
    if (clearBtn) clearBtn.setAttribute('title', copy.clearTitle);
    if (closeBtn) closeBtn.setAttribute('title', copy.closeTitle);

    if (quickBar) {
      quickBar.innerHTML = `
        <span class="chatbot-quick-title">${escapeHtml(copy.quickLabel)}</span>
        <div class="chatbot-chips">
          ${copy.quickChips
            .slice(0, 4)
            .map((c) => `<button type="button" class="chatbot-chip" data-chat-chip="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
            .join('')}
        </div>
      `;
    }

    if (chatState.messages.length === 1 && chatState.messages[0].sender === 'bot') {
      chatState.messages[0].lines = [copy.welcome];
    }
    renderMessages();
  }

  function sendUserQuery(text, source = 'typed') {
    const trimmed = text.trim();
    if (!trimmed) return;

    appendMessage('user', [trimmed], false);
    const result = resolveBotAnswer(trimmed);
    appendMessage('bot', result.lines, !result.inScope);
    recordChatInteraction(trimmed, result, source);
    window.EngActivityLog?.log?.(
      'chatbot_query',
      'chatbot',
      `ถาม Chatbot (${source}): "${trimmed.slice(0, 60)}" -> [${result.matchedIntent || (result.inScope ? 'matched' : 'out-of-scope')}]`
    );
  }

  function toggleChatWindow(forceState) {
    const win = document.getElementById('chatbotWindow');
    const launcher = document.getElementById('chatbotLauncher');
    if (!win || !launcher) return;

    chatState.isOpen = typeof forceState === 'boolean' ? forceState : !chatState.isOpen;
    win.classList.toggle('open', chatState.isOpen);
    launcher.setAttribute('aria-expanded', chatState.isOpen ? 'true' : 'false');

    if (chatState.isOpen) {
      document.getElementById('chatbotInput')?.focus();
    }
    window.EngActivityLog?.log?.(
      'chatbot_toggle',
      'chatbot',
      chatState.isOpen ? 'เปิดหน้าต่าง Chatbot' : 'ปิดหน้าต่าง Chatbot'
    );
  }

  function initChatbot() {
    const copy = getCopy();
    chatState.messages = [{ sender: 'bot', lines: [copy.welcome], showChips: false }];
    syncChatbotLanguage();

    document.getElementById('chatbotLauncher')?.addEventListener('click', () => toggleChatWindow());
    document.getElementById('chatbotCloseBtn')?.addEventListener('click', () => toggleChatWindow(false));

    document.getElementById('chatbotClearBtn')?.addEventListener('click', () => {
      const currentCopy = getCopy();
      chatState.messages = [{ sender: 'bot', lines: [currentCopy.welcome], showChips: false }];
      renderMessages();
      window.EngActivityLog?.log?.('chatbot_clear', 'chatbot', 'ล้างหน้าต่างสนทนา Chatbot');
    });

    document.getElementById('chatbotForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('chatbotInput');
      if (!input) return;
      const val = input.value;
      input.value = '';
      sendUserQuery(val, 'typed');
    });

    document.getElementById('chatbotWindow')?.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-chat-chip]');
      if (chip) {
        sendUserQuery(chip.getAttribute('data-chat-chip'), 'chip');
      }
    });
  }

  window.EngChatbot = {
    init: initChatbot,
    syncLanguage: syncChatbotLanguage,
    getLogs: loadChatLogs,
    setLogs: saveChatLogs,
    clearStoredLogs: () => saveChatLogs([])
  };
})();
