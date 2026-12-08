// Synthetic demo data. Bookings are created through the SAME chain functions the web app uses
// (confirmBooking, markOut, markReturned, recordPayment, closeBooking, cancelBooking), so every
// invoice, deposit, logistics task and WhatsApp message is consistent.
// All dates are RELATIVE TO TODAY (d(-40) = 40 days ago, d(3) = in 3 days), so the dashboard always
// shows past, current and upcoming work whenever the seed is run.
require('dotenv').config();
const bcrypt = require('bcrypt');
const chain = require('../src/services/chain');
const { today, addDays } = require('../src/utils/dates');
const { round2 } = require('../src/utils/format');

const TABLES = ['notifications', 'payments', 'logistics_tasks', 'invoices', 'booking_items', 'bookings', 'equipment', 'customers', 'users'];

// preferred_language decides the language of the customer's WhatsApp messages.
const customers = [
  { name: 'عبدالله القحطاني', company: null, phone: '0551234871', email: 'abdullah.q@example.com', city: 'Riyadh', preferred_language: 'ar' },
  { name: 'نورة العتيبي', company: null, phone: '0503318842', email: 'noura.otaibi@example.com', city: 'Riyadh', preferred_language: 'ar' },
  { name: 'فهد الدوسري', company: null, phone: '0567781204', email: 'fahad.d@example.com', city: 'Al-Kharj', preferred_language: 'ar' },
  { name: 'ريم الشهري', company: null, phone: '0539902165', email: 'reem.shehri@example.com', city: 'Riyadh', preferred_language: 'ar' },
  { name: 'سارة الغامدي', company: null, phone: '0548823390', email: 'sara.ghamdi@example.com', city: 'Diriyah', preferred_language: 'ar' },
  { name: 'قاعة الياسمين للاحتفالات', company: 'Al-Yasmin Wedding Hall', phone: '0504518822', email: 'events@alyasmin-hall.example.com', city: 'Riyadh', preferred_language: 'ar' },
  { name: 'خالد الحربي', company: 'Qasr Al-Nakheel Wedding Hall', phone: '0596610437', email: 'bookings@qasr-nakheel.example.com', city: 'Riyadh', preferred_language: 'ar' },
  { name: 'Mohammed Al-Otaibi', company: 'Najd Tech Solutions', phone: '0558014723', email: 'm.otaibi@najdtech.example.com', city: 'Riyadh', preferred_language: 'en' },
  { name: 'Lama Al-Zahrani', company: 'Riyadh Expo Organizers', phone: '0501147790', email: 'lama@riyadhexpo.example.com', city: 'Riyadh', preferred_language: 'en' },
  { name: 'د. هند المطيري', company: 'Saudi Medical Conferences Co.', phone: '0542276615', email: 'hind@smc-events.example.com', city: 'Riyadh', preferred_language: 'ar' },
  { name: 'تركي الشمري', company: 'Riyadh University MIS Students Club', phone: '0533490018', email: 'mis.club@university.example.edu', city: 'Riyadh', preferred_language: 'ar' },
  { name: 'Yousef Al-Malki', company: 'Al-Masar Real Estate', phone: '0569925501', email: 'y.malki@almasar.example.com', city: 'Riyadh', preferred_language: 'en' },
];

const equipment = [
  { name: 'Banquet Chair (Gold Chiavari)', name_ar: 'كرسي حفلات شيافاري ذهبي', category: 'Seating', total_qty: 500, daily_rate: 12, condition_notes: 'Cushions cleaned monthly' },
  { name: 'Plastic Folding Chair (White)', name_ar: 'كرسي بلاستيك قابل للطي (أبيض)', category: 'Seating', total_qty: 800, daily_rate: 4, condition_notes: '' },
  { name: 'VIP Leather Armchair', name_ar: 'كرسي جلد فاخر لكبار الضيوف', category: 'Seating', total_qty: 40, daily_rate: 45, condition_notes: '2 units with minor scratches' },
  { name: 'Round Banquet Table (10 seats)', name_ar: 'طاولة حفلات دائرية (10 أشخاص)', category: 'Tables', total_qty: 80, daily_rate: 35, condition_notes: 'Includes white cloth' },
  { name: 'Rectangular Table 180cm', name_ar: 'طاولة مستطيلة 180 سم', category: 'Tables', total_qty: 120, daily_rate: 25, condition_notes: '' },
  { name: 'Cocktail High Table', name_ar: 'طاولة كوكتيل عالية', category: 'Tables', total_qty: 40, daily_rate: 30, condition_notes: 'Stretch covers available' },
  { name: 'Wedding Tent 10x20m (Clear-span)', name_ar: 'خيمة أعراس 10×20 م بدون أعمدة', category: 'Tents & Shade', total_qty: 3, daily_rate: 3500, condition_notes: 'Requires 6-person crew' },
  { name: 'Arabian Majlis Tent 6x6m', name_ar: 'خيمة مجلس عربي 6×6 م', category: 'Tents & Shade', total_qty: 6, daily_rate: 1200, condition_notes: 'Sadu pattern lining' },
  { name: 'LED Screen Wall 3x2m (P3.9)', name_ar: 'شاشة LED جدارية 3×2 م (P3.9)', category: 'Screens & AV', total_qty: 4, daily_rate: 2800, condition_notes: 'Includes processor and operator' },
  { name: 'Projector 6000 lm + 120in Screen', name_ar: 'جهاز عرض 6000 لومن مع شاشة 120 بوصة', category: 'Screens & AV', total_qty: 10, daily_rate: 450, condition_notes: '' },
  { name: 'Line-Array Sound System', name_ar: 'نظام صوت لاين أراي', category: 'Sound', total_qty: 3, daily_rate: 3000, condition_notes: 'With mixer and technician' },
  { name: 'Wireless Microphone Set', name_ar: 'طقم ميكروفونات لاسلكية', category: 'Sound', total_qty: 20, daily_rate: 80, condition_notes: 'Batteries replaced each rental' },
  { name: 'LED Par Light (pack of 4)', name_ar: 'كشافات LED بار (عبوة 4)', category: 'Lighting', total_qty: 30, daily_rate: 150, condition_notes: 'DMX controllable' },
  { name: 'Modular Stage Platform 1x2m', name_ar: 'منصة مسرح معيارية 1×2 م', category: 'Staging', total_qty: 60, daily_rate: 90, condition_notes: 'Carpet-covered, adjustable legs' },
  { name: 'Portable AC Unit 5-ton', name_ar: 'مكيف متنقل 5 طن', category: 'Climate', total_qty: 12, daily_rate: 950, condition_notes: 'Needs 3-phase power' },
];

exports.seed = async function seed(knex) {
  // 1) Wipe tables (and reset ids so numbering starts at BK-0001 / INV-0001)
  if (chain.isPg(knex)) {
    await knex.raw(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
  } else {
    for (const t of TABLES) await knex(t).del();
    await knex.raw(`DELETE FROM sqlite_sequence WHERE name IN (${TABLES.map(() => '?').join(',')})`, TABLES).catch(() => {});
  }

  const T = today();
  const d = (n) => addDays(T, n);
  const stamp = (date, time = '10:00:00') => `${date} ${time}`;

  // 2) Users (hashed passwords; values can be overridden with env vars).
  //    instructor / manager / staff are the graded accounts. Faisal is an extra active driver;
  //    Ahmed is inactive (cannot sign in, not offered in the Logistics staff dropdown).
  const staffPw = process.env.SEED_STAFF_PASSWORD || 'Staff@354';
  const users = [
    { username: 'instructor', full_name: 'Course Instructor', role: 'manager', pw: process.env.SEED_INSTRUCTOR_PASSWORD || 'Instructor@354' },
    { username: 'manager', full_name: 'Saad Al-Wajha (Manager)', role: 'manager', pw: process.env.SEED_MANAGER_PASSWORD || 'Manager@354' },
    { username: 'staff', full_name: 'Majed (Warehouse Staff)', role: 'staff', pw: staffPw },
    { username: 'faisal', full_name: 'Faisal (Driver)', role: 'staff', pw: staffPw },
    { username: 'ahmed', full_name: 'Ahmed (AV Technician)', role: 'staff', pw: staffPw, active: false },
  ];
  for (const u of users) {
    await knex('users').insert({
      username: u.username, full_name: u.full_name, role: u.role, active: u.active !== false,
      password_hash: await bcrypt.hash(u.pw, 10), created_at: stamp(d(-200), '09:00:00'),
    });
  }
  const staffUser = await knex('users').where({ username: 'staff' }).first();
  const MAJED = 'Majed (Warehouse Staff)';
  const FAISAL = 'Faisal (Driver)';

  // 3) Master data
  for (const [i, c] of customers.entries()) await knex('customers').insert({ ...c, created_at: stamp(d(-190 + i * 3), '11:30:00') });
  for (const e of equipment) await knex('equipment').insert({ ...e, created_at: stamp(d(-220), '08:00:00') });

  const custId = {};
  for (const c of await knex('customers')) custId[c.company || c.name] = c.id;
  const eqId = {};
  for (const e of await knex('equipment')) eqId[e.name] = e.id;
  const items = (obj) => Object.entries(obj).map(([name, qty]) => ({ equipment_id: eqId[name], qty }));

  // Invoices are issued when the booking is confirmed: ~7 days before the event (never in the future).
  const confirmedOn = (start) => (addDays(start, -7) < T ? addDays(start, -7) : T);

  async function book(spec) {
    const id = await chain.confirmBooking(knex, {
      customer_id: custId[spec.customer], event_type: spec.type, event_location: spec.location,
      start_date: spec.start, end_date: spec.end, notes: spec.notes || null, items: items(spec.items),
    }, { allowPast: true, now: stamp(confirmedOn(spec.start), '12:15:00'), userId: staffUser.id, deliveryStaff: spec.crew || MAJED, pickupStaff: spec.crew || MAJED });
    const inv = () => knex('invoices').where({ booking_id: id }).first();
    const pay = async (fraction, method, when) => {
      const i = await inv();
      const amount = fraction === 'rest' ? round2(i.total - i.amount_paid) : round2(i.total * fraction);
      if (amount > 0) await chain.recordPayment(knex, i.id, { amount, method }, { now: when });
    };
    for (const step of spec.steps || []) {
      if (step === 'out') await chain.markOut(knex, id, { now: stamp(spec.start, '07:30:00') });
      if (step === 'return') await chain.markReturned(knex, id, { damage_amount: spec.damage || 0, damage_note: spec.damageNote || '' }, { now: stamp(addDays(spec.end, 1), '10:00:00') });
      if (step === 'cancel') await chain.cancelBooking(knex, id, { now: stamp(T < spec.start ? T : addDays(spec.start, -2), '09:10:00') });
      if (step === 'close') await chain.closeBooking(knex, id, { now: stamp(addDays(spec.end, 2), '13:00:00') });
      if (Array.isArray(step) && step[0] === 'pay') await pay(step[1], step[2], stamp(step[3] || confirmedOn(spec.start), '15:00:00'));
    }
    return id;
  }

  // 4) History (last ~5 months): closed bookings so the revenue chart has a trend.
  await book({ customer: 'Al-Yasmin Wedding Hall', type: 'Wedding', location: 'Al-Yasmin Hall, Al-Malqa, Riyadh', start: d(-150), end: d(-149),
    items: { 'Banquet Chair (Gold Chiavari)': 250, 'Round Banquet Table (10 seats)': 25, 'LED Par Light (pack of 4)': 8 },
    steps: [['pay', 0.5, 'Bank transfer'], 'out', 'return', ['pay', 'rest', 'Bank transfer', d(-147)], 'close'] });

  await book({ customer: 'Najd Tech Solutions', type: 'Corporate event', location: 'Najd Tech HQ, King Fahd Road, Riyadh', start: d(-118), end: d(-118),
    items: { 'Projector 6000 lm + 120in Screen': 2, 'Wireless Microphone Set': 4, 'Rectangular Table 180cm': 20, 'Plastic Folding Chair (White)': 150 },
    steps: [['pay', 1, 'Bank transfer'], 'out', 'return', 'close'] });

  await book({ customer: 'Saudi Medical Conferences Co.', type: 'Conference', location: 'Riyadh International Convention Center, Hall 3', start: d(-92), end: d(-90),
    items: { 'LED Screen Wall 3x2m (P3.9)': 2, 'Line-Array Sound System': 1, 'Banquet Chair (Gold Chiavari)': 300, 'Modular Stage Platform 1x2m': 16 },
    steps: [['pay', 0.5, 'Bank transfer'], 'out', 'return', ['pay', 'rest', 'Bank transfer', d(-88)], 'close'] });

  await book({ customer: 'سارة الغامدي', type: 'Private party', location: 'Family villa, Diriyah', start: d(-70), end: d(-70), crew: FAISAL,
    items: { 'Arabian Majlis Tent 6x6m': 1, 'VIP Leather Armchair': 12, 'Portable AC Unit 5-ton': 1 },
    damage: 180, damageNote: 'Armchair fabric stained',
    steps: [['pay', 1, 'Mada card'], 'out', 'return', ['pay', 'rest', 'Mada card', d(-68)], 'close'] });

  await book({ customer: 'Riyadh University MIS Students Club', type: 'Graduation', location: 'University Main Theatre Courtyard, Riyadh', start: d(-58), end: d(-58),
    items: { 'Plastic Folding Chair (White)': 350, 'Modular Stage Platform 1x2m': 20, 'Line-Array Sound System': 1 },
    steps: [['pay', 1, 'Bank transfer'], 'out', 'return', 'close'] });

  // 5) Recent past, today, this week and the next weeks, mixed statuses.
  await book({ customer: 'نورة العتيبي', type: 'Wedding', location: 'Private villa, Al-Malqa, Riyadh', start: d(-40), end: d(-39),
    items: { 'Banquet Chair (Gold Chiavari)': 150, 'Round Banquet Table (10 seats)': 15, 'LED Par Light (pack of 4)': 10, 'Line-Array Sound System': 1 },
    steps: [['pay', 0.5, 'Bank transfer'], 'out', 'return', ['pay', 'rest', 'Mada card', d(-38)], 'close'] });

  await book({ customer: 'Najd Tech Solutions', type: 'Conference', location: 'Najd Tech HQ, King Fahd Road, Riyadh', start: d(-25), end: d(-24),
    items: { 'Projector 6000 lm + 120in Screen': 3, 'Wireless Microphone Set': 6, 'Rectangular Table 180cm': 30, 'Plastic Folding Chair (White)': 250 },
    damage: 350, damageNote: '2 wireless microphones damaged',
    steps: [['pay', 1, 'Bank transfer'], 'out', 'return', ['pay', 'rest', 'Bank transfer', d(-22)], 'close'] });

  await book({ customer: 'Riyadh Expo Organizers', type: 'Exhibition', location: 'Riyadh Front Exhibition Center, Hall B', start: d(-12), end: d(-9),
    items: { 'Rectangular Table 180cm': 60, 'Plastic Folding Chair (White)': 200, 'Cocktail High Table': 20, 'Portable AC Unit 5-ton': 4, 'LED Screen Wall 3x2m (P3.9)': 1 },
    steps: [['pay', 0.5, 'Bank transfer'], 'out', 'return'] });

  await book({ customer: 'عبدالله القحطاني', type: 'Private party', location: 'Istiraha, Al-Thumamah Road, Riyadh', start: d(-1), end: d(1), crew: FAISAL,
    items: { 'Arabian Majlis Tent 6x6m': 2, 'VIP Leather Armchair': 20, 'Portable AC Unit 5-ton': 2, 'LED Par Light (pack of 4)': 6 },
    steps: [['pay', 0.5, 'STC Pay'], 'out'] });

  await book({ customer: 'Saudi Medical Conferences Co.', type: 'Conference', location: 'Hilton Riyadh, Ballroom', start: d(0), end: d(2),
    items: { 'LED Screen Wall 3x2m (P3.9)': 2, 'Line-Array Sound System': 1, 'Wireless Microphone Set': 8, 'Modular Stage Platform 1x2m': 20, 'Banquet Chair (Gold Chiavari)': 250 },
    steps: [['pay', 0.5, 'Bank transfer'], 'out'] });

  await book({ customer: 'Riyadh University MIS Students Club', type: 'Graduation', location: 'University Main Theatre Courtyard, Riyadh', start: d(3), end: d(3),
    items: { 'Plastic Folding Chair (White)': 400, 'Modular Stage Platform 1x2m': 24, 'Line-Array Sound System': 1, 'LED Screen Wall 3x2m (P3.9)': 1 },
    steps: [['pay', 1, 'Bank transfer']] });

  await book({ customer: 'Riyadh Expo Organizers', type: 'Exhibition', location: 'Riyadh Front Exhibition Center, Hall A', start: d(2), end: d(5),
    items: { 'Banquet Chair (Gold Chiavari)': 180, 'Rectangular Table 180cm': 80, 'Portable AC Unit 5-ton': 6, 'LED Screen Wall 3x2m (P3.9)': 1 },
    steps: [['pay', 0.3, 'Bank transfer']] });

  await book({ customer: 'Qasr Al-Nakheel Wedding Hall', type: 'Wedding', location: 'Qasr Al-Nakheel Hall garden, Al-Yasmin, Riyadh', start: d(5), end: d(6),
    items: { 'Banquet Chair (Gold Chiavari)': 300, 'Round Banquet Table (10 seats)': 30, 'Portable AC Unit 5-ton': 5, 'LED Par Light (pack of 4)': 12, 'Wedding Tent 10x20m (Clear-span)': 2 },
    steps: [] });

  await book({ customer: 'فهد الدوسري', type: 'Wedding', location: 'Family farm, Al-Kharj', start: d(9), end: d(10), crew: FAISAL,
    items: { 'Banquet Chair (Gold Chiavari)': 200, 'Round Banquet Table (10 seats)': 20, 'Arabian Majlis Tent 6x6m': 3, 'Portable AC Unit 5-ton': 4 },
    steps: [['pay', 0.3, 'Cash']] });

  await book({ customer: 'ريم الشهري', type: 'Private party', location: 'Rest house, Al-Narjis, Riyadh', start: d(12), end: d(12),
    items: { 'Arabian Majlis Tent 6x6m': 1, 'Portable AC Unit 5-ton': 2 },
    steps: ['cancel'] });

  await book({ customer: 'Al-Masar Real Estate', type: 'Corporate event', location: 'Al-Masar sales pavilion, Northern Ring Road', start: d(14), end: d(15),
    items: { 'VIP Leather Armchair': 30, 'Cocktail High Table': 25, 'LED Screen Wall 3x2m (P3.9)': 1, 'Line-Array Sound System': 1 },
    steps: [] });

  await book({ customer: 'Al-Yasmin Wedding Hall', type: 'Wedding', location: 'Al-Yasmin Hall, Al-Malqa, Riyadh', start: d(19), end: d(20),
    items: { 'Banquet Chair (Gold Chiavari)': 220, 'Round Banquet Table (10 seats)': 22, 'LED Par Light (pack of 4)': 10, 'Wedding Tent 10x20m (Clear-span)': 1 },
    steps: [['pay', 0.3, 'Bank transfer']] });

  // Messages created before today were already sent to the customer.
  await knex('notifications').where('created_at', '<', stamp(T, '00:00:00')).update({ status: 'Sent' });
  await knex('notifications').where({ status: 'Sent' }).whereNull('sent_at').update({ sent_at: knex.ref('created_at') });
};
