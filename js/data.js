/**
 * Catalog Configuration & Data (Bilingual TH / EN)
 * ระบบสั่งจองเสื้อและอุปกรณ์นักศึกษา คณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย
 */

const WEBSITE_URL = 'https://kung23456.github.io/RUTSEngUniformBooking/';

const BOOKING_SCHEDULE_CONFIG = {
  roundCode: '1/2570',
  nextRoundCode: '2/2570',
  closeAtIso: '2027-01-31T00:00:00+07:00',
  closeDateLabelTh: '30 มกราคม 2570 เวลา 24.00 น.',
  closeDateLabelEn: '30 January 2027 at 24:00 hrs (UTC+7)'
};

function isBookingSystemClosed(nowMs = Date.now()) {
  const cutoffMs = Date.parse(BOOKING_SCHEDULE_CONFIG.closeAtIso);
  return Number.isFinite(cutoffMs) && nowMs >= cutoffMs;
}

const GOOGLE_SHEET_CONFIG = {
  spreadsheetId: '1dK-5Ef5Fdjjr-YaGXc5AhWDwKwAKv5x2N_wIa2qjQTw',
  spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1dK-5Ef5Fdjjr-YaGXc5AhWDwKwAKv5x2N_wIa2qjQTw/edit',
  defaultAppsScriptUrl:
    'https://script.google.com/a/macros/rmutsv.ac.th/s/AKfycbzvwT1gsFCercj_26FUZUMMRwCfb-o7cI3u1_QBeZs4-SP3xWXE-4K6kaKhrWT5726S/exec'
};

const ADMIN_CONFIG = {
  roleTitleTh: 'หัวหน้าสำนักงานคณบดีคณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย',
  roleTitleEn: 'Head of the Office of the Dean, Faculty of Engineering, RUTS',
  officeLocationTh: 'สำนักงานคณบดีคณะวิศวกรรมศาสตร์ อาคารศรีวิศววิทยา ชั้น 3 คณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย อำเภอเมือง จังหวัดสงขลา',
  officeLocationEn: 'Office of the Dean, Sriwitsawawittaya Building, 3rd Floor, Faculty of Engineering, RUTS, Mueang District, Songkhla',
  passwordSha256: 'cc27149d8699e746db0fc513b715d9df73e717fb35306b43c0eb2baea85547ef'
};

const ENGINEERING_MAJORS = [
  {
    id: 'CE',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมโยธา (วิชาเอกวิศวกรรมโยธา)',
    en: 'B.Eng. Civil Engineering (Major in Civil Engineering)'
  },
  {
    id: 'CE-RAIL',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมโยธา (วิชาเอกวิศวกรรมโยธาระบบราง)',
    en: 'B.Eng. Civil Engineering (Major in Railway Civil Engineering)'
  },
  {
    id: 'SURV',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมสำรวจ',
    en: 'B.Eng. Survey Engineering'
  },
  {
    id: 'ME',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมเครื่องกล',
    en: 'B.Eng. Mechanical Engineering'
  },
  {
    id: 'MAR-ME',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมเครื่องกลเรือ',
    en: 'B.Eng. Marine Mechanical Engineering'
  },
  {
    id: 'ME-TECH',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาเทคโนโลยีเครื่องกล',
    en: 'B.Eng. Mechanical Technology'
  },
  {
    id: 'EE',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมไฟฟ้า',
    en: 'B.Eng. Electrical Engineering'
  },
  {
    id: 'ECE',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมอิเล็กทรอนิกส์',
    en: 'B.Eng. Electronic Engineering'
  },
  {
    id: 'TE',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมโทรคมนาคม',
    en: 'B.Eng. Telecommunication Engineering'
  },
  {
    id: 'IE',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมอุตสาหการ',
    en: 'B.Eng. Industrial Engineering'
  },
  {
    id: 'PE',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมการผลิต',
    en: 'B.Eng. Production Engineering'
  },
  {
    id: 'IE-TECH',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาเทคโนโลยีอุตสาหการ',
    en: 'B.Eng. Industrial Technology'
  },
  {
    id: 'CPE',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมคอมพิวเตอร์',
    en: 'B.Eng. Computer Engineering'
  },
  {
    id: 'AIDI',
    th: 'วิศวกรรมศาสตรบัณฑิต หลักสูตรสาขาวิชาวิศวกรรมปัญญาประดิษฐ์และนวัตกรรมดิจิทัล',
    en: 'B.Eng. Artificial Intelligence and Digital Innovation Engineering'
  }
];

const SHIPPING_FEE = 60;

const BANK_ACCOUNT_INFO = {
  bankNameTh: 'ธนาคารกรุงไทย (Krungthai Bank)',
  bankNameEn: 'Krungthai Bank (KTB)',
  accountNumber: '663-4-67509-0',
  accountNameTh: 'นายเสรี ทองชุม และ น.ส.สิริภรณ์ ภัทรางกูน และ น.ส.ปานรดา จ่ายวานิชย์',
  accountNameEn: 'Mr. Seri Thongchum, Ms. Siriporn Phattharanggoon & Ms. Panrada Jaiwanich (นายเสรี ทองชุม และ น.ส.สิริภรณ์ ภัทรางกูน และ น.ส.ปานรดา จ่ายวานิชย์)'
};

const SIZE_SPECS = {
  workshop: {
    S: { chest: '36"', length: '25"' },
    M: { chest: '38"', length: '26"' },
    L: { chest: '40"', length: '27"' },
    XL: { chest: '42"', length: '28"' },
    '2XL': { chest: '44"', length: '29"' },
    '3XL': { chest: '46"', length: '30"' },
    '4XL': { chest: '48"', length: '31"' },
    '5XL': { chest: '50"', length: '32"' },
    '6XL': { chest: '52"', length: '33"' }
  },
  activity: {
    SS: { chest: '34"', length: '26"' },
    S: { chest: '36"', length: '27"' },
    M: { chest: '38"', length: '28"' },
    L: { chest: '40"', length: '29"' },
    XL: { chest: '42"', length: '30"' },
    '2XL': { chest: '44"', length: '30.5"' },
    '3XL': { chest: '46"', length: '31"' },
    '4XL': { chest: '48"', length: '31.5"' },
    '5XL': { chest: '50"', length: '32"' },
    '6XL': { chest: '52"', length: '32.5"' }
  }
};

const PRODUCT_CATALOG = [
  {
    id: 'eng-shop-shirt',
    code: 'ENG-01',
    nameTh: 'เสื้อช็อปคณะวิศวกรรมศาสตร์',
    nameEn: 'Faculty of Engineering Workshop Shirt',
    category: 'apparel',
    categoryLabelTh: 'เสื้อผ้า',
    categoryLabelEn: 'Apparel',
    price: 380,
    priceNoteTh: 'ไซส์ S–XL 380 บาท • 2XL ขึ้นไป 400 บาท',
    priceNoteEn: 'Sizes S–XL 380 THB • 2XL+ 400 THB',
    badgeTh: 'สินค้าหลักคณะ',
    badgeEn: 'Faculty Essential',
    badgeType: 'primary',
    image: 'assets/workshop-shirt.jpg',
    sizeChartKey: 'workshop',
    descriptionTh: 'เสื้อช็อปสีกรมท่าแขนสั้น กระเป๋าอกปักตราสัญลักษณ์ (แบบด้านหน้า–ด้านหลัง) ไซส์ S–XL ราคา 380 บาท / 2XL–6XL ราคา 400 บาท',
    descriptionEn: 'Navy blue short-sleeve workshop shirt with chest pocket crest (front & back view). Sizes S–XL are 380 THB; 2XL–6XL are 400 THB.',
    variants: {
      majors: ENGINEERING_MAJORS,
      sizes: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL'],
      sizePricing: {
        S: 380,
        M: 380,
        L: 380,
        XL: 380,
        '2XL': 400,
        '3XL': 400,
        '4XL': 400,
        '5XL': 400,
        '6XL': 400
      }
    },
    metaChipsTh: ['S–XL: 380฿', '2XL–6XL: 400฿', 'อก 36"–52"'],
    metaChipsEn: ['S–XL: 380 THB', '2XL–6XL: 400 THB', 'Chest 36"–52"']
  },
  {
    id: 'eng-faculty-activity-shirt',
    code: 'ENG-02',
    nameTh: 'เสื้อกิจกรรมคณะวิศวกรรมศาสตร์',
    nameEn: 'Faculty of Engineering Activity Polo Shirt',
    category: 'apparel',
    categoryLabelTh: 'เสื้อผ้า',
    categoryLabelEn: 'Apparel',
    price: 250,
    badgeTh: 'กิจกรรมคณะ',
    badgeEn: 'Faculty Event',
    badgeType: 'accent',
    image: 'assets/faculty-shirt.jpg',
    sizeChartKey: 'activity',
    descriptionTh: 'เสื้อโปโลสีเลือดหมูขลิบเหลืองทองประจำคณะวิศวกรรมศาสตร์ (RUTS Faculty of Engineering) ไซส์ SS–6XL ราคาตัวละ 250 บาท',
    descriptionEn: 'Crimson maroon polo shirt with gold trim for Faculty of Engineering activities (RUTS). Sizes SS–6XL, 250 THB each.',
    variants: {
      sizes: ['SS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL']
    },
    metaChipsTh: ['ทุกไซส์ 250฿', 'SS - 6XL', 'อก 34"–52"'],
    metaChipsEn: ['All sizes 250 THB', 'SS - 6XL', 'Chest 34"–52"']
  },
  {
    id: 'uni-activity-shirt',
    code: 'UNI-01',
    nameTh: 'เสื้อกิจกรรมมหาวิทยาลัย',
    nameEn: 'University Activity Polo Shirt',
    category: 'apparel',
    categoryLabelTh: 'เสื้อผ้า',
    categoryLabelEn: 'Apparel',
    price: 250,
    badgeTh: 'กิจกรรมมหาวิทยาลัย',
    badgeEn: 'University Event',
    badgeType: 'dark',
    image: 'assets/university-shirt.jpg',
    sizeChartKey: 'activity',
    descriptionTh: 'เสื้อโปโลสีเหลือง–กรมท่าแขนปล่อย (RUTS) สำหรับกิจกรรมมหาวิทยาลัย ไซส์ SS–6XL ราคาตัวละ 250 บาท',
    descriptionEn: 'Yellow & navy activity polo shirt (RUTS) for university-wide events. Sizes SS–6XL, 250 THB each.',
    variants: {
      sizes: ['SS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL']
    },
    metaChipsTh: ['ทุกไซส์ 250฿', 'SS - 6XL', 'อก 34"–52"'],
    metaChipsEn: ['All sizes 250 THB', 'SS - 6XL', 'Chest 34"–52"']
  },
  {
    id: 'male-student-kit',
    code: 'KIT-M01',
    nameTh: 'ชุดอุปกรณ์นักศึกษาชาย',
    nameEn: 'Male Student Uniform Accessories Set',
    category: 'kit',
    categoryLabelTh: 'ชุดอุปกรณ์นักศึกษา',
    categoryLabelEn: 'Student Accessories',
    price: 260,
    badgeTh: 'ครบชุด 3 ชิ้น',
    badgeEn: '3-Piece Set',
    badgeType: 'primary',
    image: 'assets/male-kit.svg',
    descriptionTh: 'ชุดเครื่องหมายนักศึกษาชาย ครบชุดประกอบด้วย: หัวเข็มขัด, เนคไทน์ และเข็มหนีบไทน์',
    descriptionEn: 'Complete male student uniform accessory set including: belt buckle, necktie, and tie clip.',
    variants: {
      options: [
        {
          id: 'male-std',
          th: 'ครบชุด (หัวเข็มขัด + เนคไทน์ + เข็มหนีบไทน์)',
          en: 'Full Set (Belt Buckle + Necktie + Tie Clip)'
        }
      ]
    },
    metaChipsTh: ['หัวเข็มขัด', 'เนคไทน์', 'เข็มหนีบไทน์'],
    metaChipsEn: ['Belt Buckle', 'Necktie', 'Tie Clip']
  },
  {
    id: 'female-student-kit',
    code: 'KIT-F01',
    nameTh: 'ชุดอุปกรณ์นักศึกษาหญิง',
    nameEn: 'Female Student Uniform Accessories Set',
    category: 'kit',
    categoryLabelTh: 'ชุดอุปกรณ์นักศึกษา',
    categoryLabelEn: 'Student Accessories',
    price: 130,
    badgeTh: 'ครบชุด 4 ชิ้น',
    badgeEn: '4-Piece Set',
    badgeType: 'success',
    image: 'assets/female-kit.svg',
    descriptionTh: 'ชุดเครื่องหมายนักศึกษาหญิง ครบชุดประกอบด้วย: หัวเข็มขัด, เข็มติดหน้าอก, กระดุม และตุ้งติ้ง',
    descriptionEn: 'Complete female student uniform accessory set including: belt buckle, chest crest pin, uniform buttons, and collar pins.',
    variants: {
      options: [
        {
          id: 'female-std',
          th: 'ครบชุด (หัวเข็มขัด + เข็มติดหน้าอก + กระดุม + ตุ้งติ้ง)',
          en: 'Full Set (Belt Buckle + Chest Pin + Buttons + Collar Pins)'
        }
      ]
    },
    metaChipsTh: ['หัวเข็มขัด', 'เข็มติดหน้าอก', 'กระดุม', 'ตุ้งติ้ง'],
    metaChipsEn: ['Belt Buckle', 'Chest Pin', 'Buttons', 'Collar Pins']
  }
];

const FAQ_DATA = [
  {
    qTh: 'สามารถสั่งจองโดยยังไม่โอนเงิน หรือชำระเงินหน้างานได้หรือไม่?',
    qEn: 'Can I place a pre-order without transferring money or pay on pickup?',
    aTh: 'ไม่ได้ครับ ระบบสั่งจองจะเสร็จสิ้นเมื่อท่านชำระเงินเข้าบัญชีธนาคารกรุงไทยที่ระบุ และแนบสลิปการโอนที่ตรวจสอบเบื้องต้นถูกต้องแล้วเท่านั้น',
    aEn: 'No. Your pre-order is only completed after transferring the exact total to the designated Krungthai Bank account and attaching a verified payment slip.'
  },
  {
    qTh: 'ไม่มีจุดบริการลองไซส์เสื้อ จะเลือกไซส์อย่างไรให้พอดี?',
    qEn: 'Since there is no fitting booth, how should I choose the right size?',
    aTh: 'ไม่มีบริการลองไซส์หน้างานครับ เมื่อกดเลือกสินค้าแต่ละแบบ ระบบจะแสดงขนาดรอบอกและความยาวจริงของแต่ละไซส์ให้ดูทันที (เสื้อช็อป S–6XL รอบอก 36"–52" และเสื้อกิจกรรม SS–6XL รอบอก 34"–52")',
    aEn: 'Measure the chest width (in inches) of a shirt that fits you comfortably. When selecting a shirt in the catalog, the exact chest and length measurements for each size will be displayed (Workshop S–6XL: 36"–52"; Activity SS–6XL: 34"–52").'
  },
  {
    qTh: 'ทำไมเสื้อช็อปไซส์ 2XL ขึ้นไปจึงราคา 400 บาท?',
    qEn: 'Why are workshop shirts in sizes 2XL and above priced at 400 THB?',
    aTh: 'เสื้อช็อปไซส์ S–XL (รอบอก 36"–42") ราคาตัวละ 380 บาท ส่วนไซส์ขนาดพิเศษ 2XL–6XL (รอบอก 44"–52") ราคาตัวละ 400 บาท โดยระบบจะคำนวณราคาตามไซส์ที่เลือกให้อัตโนมัติ',
    aEn: 'Workshop shirt sizes S–XL (36"–42" chest) cost 380 THB, while extended sizes 2XL–6XL (44"–52" chest) cost 400 THB. The system calculates the price automatically upon selection.'
  },
  {
    qTh: 'ชุดอุปกรณ์นักศึกษาชาย และอุปกรณ์นักศึกษาหญิง ได้รับอะไรบ้าง?',
    qEn: 'What items are included in the Male and Female Student Accessories Sets?',
    aTh: 'ชุดอุปกรณ์นักศึกษาชาย (260 บาท) ประกอบด้วย หัวเข็มขัด, เนคไทน์, เข็มหนีบไทน์ ส่วนชุดอุปกรณ์นักศึกษาหญิง (130 บาท) ประกอบด้วย หัวเข็มขัด, เข็มติดหน้าอก, กระดุม และตุ้งติ้ง',
    aEn: 'The Male Set (260 THB) includes a belt buckle, necktie, and tie clip. The Female Set (130 THB) includes a belt buckle, chest crest pin, uniform buttons, and collar pins.'
  },
  {
    qTh: 'หลังยืนยันการโอนเงินและได้รับใบสั่งจองแล้ว จะรับสินค้าได้อย่างไร?',
    qEn: 'How do I receive my items after payment confirmation and order slip issuance?',
    aTh: 'แจ้งนำรหัสสั่งจอง (เช่น ENG-2570-XXXX) หรือแคปรูปใบสั่งจองจากระบบ มารับสินค้าที่ อาคารศรีวิศววิทยา ชั้น 3 คณะวิศวกรรมศาสตร์ มทร.ศรีวิชัย อำเภอเมือง จังหวัดสงขลา ตามกำหนดการ (คณะจะได้แจ้งให้ทราบเมื่อสินค้าพร้อมสำหรับส่งมอบ) หรือตรวจสอบสถานะการจัดเตรียมได้ในเมนู "ติดตามสถานะ"',
    aEn: 'Present your Booking ID (e.g., ENG-2570-XXXX) or a screenshot of your order slip from the system to pick up your items at Sriwitsawawittaya Building, 3rd Floor, Faculty of Engineering, RUTS, Mueang District, Songkhla (the Faculty will notify you when items are ready for handover), or check preparation status in the "Track Order" menu.'
  },
  {
    qTh: 'ฝากเพื่อนรับของได้หรือไม่?',
    qEn: 'Can a friend pick up my order on my behalf?',
    aTh: 'ได้คะ แต่ต้องแสดงหลักฐานการจองด้วยนะค่ะ',
    aEn: 'Yes, a friend can pick up your order for you, provided they show your booking confirmation / order slip evidence.'
  }
];

const INITIAL_SAMPLE_ORDERS = [
  {
    orderId: 'ENG-2570-0101',
    studentId: '6901045123',
    studentName: 'นายธนกฤต วิศวกรดี',
    year: 'ปี 1',
    major: 'CPE',
    phone: '089-123-4567',
    deliveryMethod: 'pickup',
    pickupSlot: 'notify',
    transferAmount: 1140,
    transferDatetime: '2026-12-08T10:12',
    transferRef: 'KTB4591',
    slipFileName: 'slip_6901045123.jpg',
    statusStep: 4,
    pickedUp: false,
    pickedUpAt: null,
    pickedUpBy: null,
    createdAt: '2026-12-08 10:15',
    total: 1140,
    items: [
      {
        productId: 'eng-shop-shirt',
        name: 'เสื้อช็อปคณะวิศวกรรมศาสตร์',
        nameEn: 'Faculty of Engineering Workshop Shirt',
        size: 'L',
        summary: 'วิศวกรรมคอมพิวเตอร์ | ไซส์ L (อก 40" ยาว 27")',
        qty: 1,
        unitPrice: 380
      },
      {
        productId: 'eng-faculty-activity-shirt',
        name: 'เสื้อกิจกรรมคณะวิศวกรรมศาสตร์',
        nameEn: 'Faculty of Engineering Activity Polo Shirt',
        size: 'L',
        summary: 'ไซส์ L (อก 40" ยาว 29")',
        qty: 1,
        unitPrice: 250
      },
      {
        productId: 'uni-activity-shirt',
        name: 'เสื้อกิจกรรมมหาวิทยาลัย',
        nameEn: 'University Activity Polo Shirt',
        size: 'L',
        summary: 'ไซส์ L (อก 40" ยาว 29")',
        qty: 1,
        unitPrice: 250
      },
      {
        productId: 'male-student-kit',
        name: 'ชุดอุปกรณ์นักศึกษาชาย',
        nameEn: 'Male Student Uniform Accessories Set',
        summary: 'ครบชุด (หัวเข็มขัด + เนคไทน์ + เข็มหนีบไทน์)',
        qty: 1,
        unitPrice: 260
      }
    ]
  },
  {
    orderId: 'ENG-2570-0102',
    studentId: '6901088999',
    studentName: 'นางสาวณัฐธิดา เกียร์ทอง',
    year: 'ปี 1',
    major: 'CE',
    phone: '081-987-6543',
    deliveryMethod: 'pickup',
    pickupSlot: 'notify',
    transferAmount: 780,
    transferDatetime: '2026-12-10T14:35',
    transferRef: 'KTB8820',
    slipFileName: 'slip_6901088999.png',
    statusStep: 3,
    pickedUp: false,
    pickedUpAt: null,
    pickedUpBy: null,
    createdAt: '2026-12-10 14:40',
    total: 780,
    items: [
      {
        productId: 'eng-shop-shirt',
        name: 'เสื้อช็อปคณะวิศวกรรมศาสตร์',
        nameEn: 'Faculty of Engineering Workshop Shirt',
        size: '2XL',
        summary: 'วิศวกรรมโยธา (วิชาเอกวิศวกรรมโยธา) | ไซส์ 2XL (อก 44" ยาว 29")',
        qty: 1,
        unitPrice: 400
      },
      {
        productId: 'eng-faculty-activity-shirt',
        name: 'เสื้อกิจกรรมคณะวิศวกรรมศาสตร์',
        nameEn: 'Faculty of Engineering Activity Polo Shirt',
        size: 'SS',
        summary: 'ไซส์ SS (อก 34" ยาว 26")',
        qty: 1,
        unitPrice: 250
      },
      {
        productId: 'female-student-kit',
        name: 'ชุดอุปกรณ์นักศึกษาหญิง',
        nameEn: 'Female Student Uniform Accessories Set',
        summary: 'ครบชุด (หัวเข็มขัด + เข็มติดหน้าอก + กระดุม + ตุ้งติ้ง)',
        qty: 1,
        unitPrice: 130
      }
    ]
  }
];
