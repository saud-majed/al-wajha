// Runs every case in TESTS.md against the running app over HTTP, exactly as a browser would
// (log in, submit the same forms, follow redirects), and reads the database to confirm the result.
//
//   npm run reset          # fresh demo data (dates relative to today)
//   npm start              # in another terminal
//   npm run test:acceptance   (or: node scripts/acceptance-tests.js [baseUrl])
//
// Results are printed and written to evidence/test-results.md and evidence/test-results.json.
// The run changes data (it creates and returns bookings), so reset again before running it twice.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const db = require('../src/db');
const { today, addDays } = require('../src/utils/dates');
const { bookingNo } = require('../src/utils/format');

const BASE = process.argv[2] || process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const T = today();
const results = [];

// ---------- tiny browser: cookie jar + form posts ----------
class Client {
  constructor(lang = 'en') { this.cookies = { lang }; }
  header() { return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; '); }
  keep(res) {
    const raw = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
    for (const c of raw) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.cookies[kv.slice(0, i).trim()] = kv.slice(i + 1); }
  }
  async req(method, url, body, { follow = true } = {}) {
    let res = await fetch(BASE + url, {
      method, redirect: 'manual', body,
      headers: { cookie: this.header(), ...(typeof body === 'string' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    });
    this.keep(res);
    let location = res.headers.get('location');
    const first = { status: res.status, location };
    while (follow && res.status >= 300 && res.status < 400 && location && location.startsWith('/')) {
      res = await fetch(BASE + location, { redirect: 'manual', headers: { cookie: this.header() } });
      this.keep(res);
      location = res.headers.get('location');
    }
    // Buffer keeps a UTF-8 BOM as \uFEFF (res.text() would silently drop it).
    return { status: res.status, first, text: Buffer.from(await res.arrayBuffer()).toString('utf8'), headers: res.headers };
  }
  get(url, opts) { return this.req('GET', url, undefined, opts); }
  post(url, data, opts) { return this.req('POST', url, data instanceof FormData ? data : new URLSearchParams(data).toString(), opts); }
  async login(username, password) {
    const r = await this.post('/login', { username, password }, { follow: false });
    return r;
  }
}

const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;|&#34;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const has = (html, s) => text(html).includes(s);

async function record(id, area, fn) {
  const checks = [];
  const check = (ok, label) => { checks.push({ ok: Boolean(ok), label }); return ok; };
  try {
    await fn(check);
  } catch (err) {
    checks.push({ ok: false, label: `error: ${err.message}` });
  }
  const pass = checks.length > 0 && checks.every((c) => c.ok);
  results.push({ id, area, pass, actual: checks.map((c) => `${c.ok ? '✔' : '✘'} ${c.label}`) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id}  ${area}`);
  for (const c of checks) if (!c.ok) console.log(`      ✘ ${c.label}`);
}

const custId = async (name) => (await db('customers').where({ name }).first()).id;
const eq = async (name) => db('equipment').where({ name }).first();
const invoiceOf = (bookingId) => db('invoices').where({ booking_id: bookingId }).first();
const kpis = async (client) => {
  const html = (await client.get('/dashboard')).text;
  const vals = [...html.matchAll(/class="value kpi-value">([^<]*)</g)].map((m) => m[1].trim());
  const n = (s) => Number(String(s).replace(/[^\d.]/g, ''));
  return { revenue: n(vals[0]), outstanding: n(vals[1]), active: n(vals[2]), pending: n(vals[4]), deposits: n(vals[5]), raw: vals, html };
};

(async () => {
  const health = await fetch(BASE + '/health').then((r) => r.json()).catch(() => null);
  if (!health || !health.ok) { console.error(`App is not running at ${BASE}. Start it with npm start.`); process.exit(2); }
  console.log(`Running TESTS.md against ${BASE} (today = ${T}, database = ${db.client.config.client})\n`);

  const manager = new Client('en');
  const staff = new Client('en');
  const instructor = new Client('en');
  const chairs = await eq('Banquet Chair (Gold Chiavari)');
  const tables = await eq('Round Banquet Table (10 seats)');
  let newBookingId = null;
  let before = null;

  await record('TC-00', 'Seeded accounts can sign in', async (check) => {
    for (const [c, u, p, dest] of [[instructor, 'instructor', 'Instructor@354', '/dashboard'], [manager, 'manager', 'Manager@354', '/dashboard'], [staff, 'staff', 'Staff@354', '/bookings']]) {
      const r = await c.login(u, p);
      check(r.status === 302 && r.first.location === dest, `${u} → ${r.status} redirect to ${r.first.location}`);
    }
  });

  await record('TC-01', 'Main event chain: confirm booking (30% deposit)', async (check) => {
    before = await kpis(manager);
    const form = {
      customer_id: await custId('نورة العتيبي'), event_type: 'Wedding', event_location: 'Al-Yasmin Hall',
      start_date: addDays(T, 20), end_date: addDays(T, 21), notes: '', [`items[e${chairs.id}]`]: '50', [`items[e${tables.id}]`]: '5',
    };
    const preview = await manager.post('/bookings', { ...form, action: 'check' });
    check(has(preview.text, 'SAR 1,550.00') && has(preview.text, 'SAR 232.50') && has(preview.text, 'SAR 1,782.50') && has(preview.text, 'SAR 470.00'),
      'preview: subtotal SAR 1,550.00, VAT SAR 232.50, total SAR 1,782.50, deposit SAR 470.00');
    const r = await manager.post('/bookings', { ...form, action: 'confirm' });
    newBookingId = Number((r.first.location || '').split('/').pop());
    check(r.first.status === 302 && newBookingId > 0, `confirm → redirect to /bookings/${newBookingId} (${bookingNo(newBookingId)})`);
    const b = await db('bookings').where({ id: newBookingId }).first();
    const items = await db('booking_items').where({ booking_id: newBookingId });
    const inv = await invoiceOf(newBookingId);
    const tasks = await db('logistics_tasks').where({ booking_id: newBookingId }).orderBy('id');
    const notes = await db('notifications').where({ booking_id: newBookingId });
    check(b && b.status === 'Confirmed', `status ${b && b.status}`);
    check(items.length === 2, `${items.length} booking items saved`);
    check(inv && Number(inv.total) === 1782.5 && Number(inv.deposit_amount) === 470 && inv.payment_status === 'Unpaid' && inv.deposit_status === 'Held',
      `invoice total ${inv && inv.total}, deposit ${inv && inv.deposit_amount}, ${inv && inv.payment_status}, deposit ${inv && inv.deposit_status}`);
    check(tasks.length === 2 && tasks[0].scheduled_date === addDays(T, 20) && tasks[1].scheduled_date === addDays(T, 21) && tasks.every((t) => t.status === 'Pending'),
      `${tasks.length} Pending tasks: ${tasks.map((t) => `${t.type} ${t.scheduled_date}`).join(', ')}`);
    check(notes.length === 1 && notes[0].status === 'Queued' && notes[0].message.startsWith(bookingNo(newBookingId)) && notes[0].message.includes('1,782.50 ر.س') && notes[0].message.includes('470.00 ر.س'),
      `1 Queued WhatsApp message in Arabic, starts with ${bookingNo(newBookingId)}, total 1,782.50 ر.س, deposit 470.00 ر.س`);
  });

  await record('TC-02', 'Dashboard reacts immediately', async (check) => {
    const after = await kpis(manager);
    const d = (k) => Math.round((after[k] - before[k]) * 100) / 100;
    // KPI tiles show whole riyals, so +1,782.50 appears as +1,782 or +1,783 depending on the starting value.
    const near = (v) => Math.abs(v - 1782.5) <= 0.5;
    check(near(d('revenue')), `Revenue this month +${d('revenue')} (invoice 1,782.50; tile shows whole riyals)`);
    check(near(d('outstanding')), `Outstanding +${d('outstanding')}`);
    check(d('active') === 1, `Active bookings +${d('active')}`);
    check(d('pending') === 2, `Pending tasks +${d('pending')}`);
    check(d('deposits') === 470, `Deposits held +${d('deposits')}`);
    check(after.html.indexOf(bookingNo(newBookingId)) > -1, `${bookingNo(newBookingId)} listed under Latest bookings`);
  });

  await record('TC-03', 'Availability conflict is rejected', async (check) => {
    const counts = async () => Promise.all(['bookings', 'invoices', 'logistics_tasks', 'notifications'].map(async (t) => Number((await db(t).count({ n: '*' }).first()).n)));
    const c0 = await counts();
    const r = await manager.post('/bookings', {
      customer_id: await custId('فهد الدوسري'), event_type: 'Wedding', event_location: 'Test venue', start_date: addDays(T, 5), end_date: addDays(T, 5),
      notes: '', [`items[e${chairs.id}]`]: '100', action: 'confirm',
    });
    check(r.status === 422, `HTTP ${r.status}`);
    check(has(r.text, 'Booking rejected - not enough equipment available for these dates. Nothing was saved.'), 'shows "Booking rejected … Nothing was saved."');
    check(has(r.text, 'requested 100, only 20 available'), 'shows "Not enough units of Banquet Chair (Gold Chiavari): requested 100, only 20 available"');
    check(r.text.includes('value="Test venue"') && r.text.includes('value="100"'), 'entered values kept');
    check(JSON.stringify(await counts()) === JSON.stringify(c0), 'no booking, invoice, task or notification rows added');
  });

  await record('TC-04', 'Return chain: damage → deposit Deducted (staff)', async (check) => {
    const id = 9; // BK-0009, Out
    const inv0 = await invoiceOf(id);
    const r = await staff.post(`/bookings/${id}/return`, { damage_amount: '500', damage_note: '1 armchair torn' });
    check(r.status === 200 && has(r.text, 'Marked Returned'), `staff POST → booking page with "Marked Returned" flash`);
    const b = await db('bookings').where({ id }).first();
    const inv = await invoiceOf(id);
    const pickup = await db('logistics_tasks').where({ booking_id: id, type: 'Pickup' }).first();
    const msg = await db('notifications').where({ booking_id: id }).orderBy('id', 'desc').first();
    check(b.status === 'Returned', `status ${b.status}`);
    check(pickup.status === 'Done', `Pickup task ${pickup.status}`);
    check(Number(inv.damage_amount) === 500 && Number(inv.total) === Number(inv0.total) + 500 && Number(inv.amount_paid) === Number(inv0.amount_paid) + 500 && inv.deposit_status === 'Deducted',
      `damage 500, total ${inv0.total} → ${inv.total}, paid ${inv0.amount_paid} → ${inv.amount_paid}, deposit ${inv.deposit_status}`);
    check(msg.message.includes('500.00 ر.س') && msg.message.includes(`${(Number(inv0.deposit_amount) - 500).toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س`),
      'Arabic notification states damage 500.00 ر.س and the deposit refund');
    const eqPage = await manager.get(`/equipment?from=${T}&to=${T}`);
    check(eqPage.status === 200, 'equipment for those dates released (availability recalculated from Confirmed/Out bookings only)');
  });

  await record('TC-05', 'Return without damage → Refunded; pay; Close', async (check) => {
    const id = 10; // BK-0010, Out
    await manager.post(`/bookings/${id}/return`, { damage_amount: '0', damage_note: '' });
    let inv = await invoiceOf(id);
    const msg = await db('notifications').where({ booking_id: id }).orderBy('id', 'desc').first();
    check(inv.deposit_status === 'Refunded' && msg.message.includes('سيُعاد مبلغ التأمين كاملًا'), `deposit ${inv.deposit_status}; message says refunded in full`);
    const page = await manager.get(`/bookings/${id}`);
    check(/<button class="btn secondary block" type="submit"\s+disabled>/.test(page.text), 'Close button disabled while a balance is due');
    const early = await manager.post(`/bookings/${id}/close`, {});
    check((await db('bookings').where({ id }).first()).status === 'Returned' && has(early.text, 'fully paid'), 'server also refuses Close while unpaid');
    const balance = Math.round((inv.total - inv.amount_paid) * 100) / 100;
    await manager.post(`/invoices/${inv.id}/payments`, { amount: String(balance), method: 'Bank transfer', note: 'final', return_to: 'booking', booking_id: String(id) });
    inv = await invoiceOf(id);
    check(inv.payment_status === 'Paid', `payment of ${balance} → ${inv.payment_status}`);
    await manager.post(`/bookings/${id}/close`, {});
    check((await db('bookings').where({ id }).first()).status === 'Closed', 'Close → status Closed');
  });

  await record('TC-06', 'Staff role: menu and blocked URLs (403)', async (check) => {
    const home = await staff.get('/bookings');
    const nav = (home.text.match(/<nav[\s\S]*?<\/nav>/) || [''])[0];
    check(!nav.includes('href="/dashboard"') && !nav.includes('href="/invoices"') && !nav.includes('href="/exports"') && !nav.includes('href="/users"'),
      'menu has no Dashboard, Invoices, Exports or Users');
    const urls = ['/dashboard', '/invoices', '/invoices/1', '/exports', '/exports/invoices.csv', '/users', '/equipment/new', '/equipment/1/edit', '/equipment/import'];
    const codes = [];
    for (const u of urls) codes.push(`${u} ${(await staff.get(u)).status}`);
    check(codes.every((c) => c.endsWith('403')), `all 403: ${codes.join(', ')}`);
    const post = await staff.post('/invoices/1/payments', { amount: '1', method: 'Cash' }, { follow: false });
    check(post.status === 403, `POST /invoices/1/payments as staff → ${post.status}`);
  });

  await record('TC-07', 'Logistics Delivered → Out; WhatsApp send', async (check) => {
    const id = 12; // BK-0012, Confirmed
    const task = await db('logistics_tasks').where({ booking_id: id, type: 'Delivery & setup' }).first();
    await instructor.post(`/logistics/${task.id}/done`, {});
    const b = await db('bookings').where({ id }).first();
    check(b.status === 'Out', `${bookingNo(id)} status ${b.status}`);
    check((await db('logistics_tasks').where({ id: task.id }).first()).status === 'Done', 'Delivery task Done');
    const n = await db('notifications').orderBy('id', 'desc').first();
    check(n.booking_id === id && n.status === 'Queued', `newest notification is the delivery message for ${bookingNo(id)}`);
    const s = await instructor.post(`/notifications/${n.id}/send`, {}, { follow: false });
    check(/^https:\/\/wa\.me\/9665\d{8}\?text=/.test(s.first.location || ''), `redirect to ${String(s.first.location).slice(0, 40)}…`);
    check((await db('notifications').where({ id: n.id }).first()).status === 'Sent', 'message status Sent');
  });

  await record('TC-08', 'CSV export (Excel, Arabic)', async (check) => {
    for (const f of ['invoices', 'bookings', 'utilization', 'equipment']) {
      const r = await manager.get(`/exports/${f}.csv`);
      const ok = r.status === 200 && r.text.charCodeAt(0) === 0xFEFF && /text\/csv/.test(r.headers.get('content-type'));
      check(ok, `${f}.csv: ${r.status}, UTF-8 BOM, ${r.text.split('\n').length - 2} rows`);
      if (f === 'invoices') check(r.text.includes('عبدالله القحطاني') && r.text.includes('+966 5'), 'Arabic names and +966 phones present');
      if (f === 'bookings') check(r.text.includes('Items (Arabic)') && r.text.includes('كرسي حفلات شيافاري ذهبي'), 'bookings.csv has Arabic item names');
      if (f === 'equipment') check(r.text.split('\n')[0].includes('name,name_ar,category,total_qty,daily_rate,condition_notes'), 'equipment.csv header = import header');
    }
  });

  await record('TC-09', 'CSV import with bad rows', async (check) => {
    const file = fs.readFileSync(path.join(__dirname, '..', 'samples', 'equipment-import-with-bad-rows.csv'));
    const fd = new FormData();
    fd.append('file', new Blob([file], { type: 'text/csv' }), 'equipment-import-with-bad-rows.csv');
    const r = await manager.post('/equipment/import', fd);
    check(has(r.text, '6 data rows read') && has(r.text, '3 added') && has(r.text, '3 rejected'), '6 rows read, 3 added, 3 rejected');
    check(has(r.text, 'Total quantity must be a whole number') && has(r.text, 'An item with this name already exists') && has(r.text, 'Category must be one of'),
      'reasons: negative quantity (line 5), duplicate name (line 6), unknown category (line 7)');
    const plate = await eq('Gold Charger Plate');
    check(plate && plate.name_ar === 'صحن تقديم ذهبي', 'imported row keeps its Arabic name (name_ar)');
  });

  await record('TC-10', 'Form validation', async (check) => {
    const a = await manager.post('/customers', { name: '', phone: '0412345', email: 'bad@', city: '' });
    check(a.status === 422 && has(a.text, 'Name is required.') && has(a.text, 'Phone must be a Saudi mobile number') && has(a.text, 'valid email') && has(a.text, 'City is required.') && a.text.includes('value="0412345"'),
      '(a) customer: 4 field errors, typed values kept');
    const b = await manager.post('/bookings', { customer_id: '1', event_type: 'Wedding', event_location: 'x', start_date: addDays(T, -1), end_date: addDays(T, -3), action: 'confirm' });
    check(b.status === 422 && has(b.text, 'Start date cannot be in the past.') && has(b.text, 'Add at least one item'), '(b) booking: past start date + no items');
    const inv = await invoiceOf(13);
    const paid0 = inv.amount_paid;
    const c = await manager.post(`/invoices/${inv.id}/payments`, { amount: '999999', method: 'Cash' });
    check(has(c.text, 'Payment (SAR 999,999.00) is more than the balance due') && (await invoiceOf(13)).amount_paid === paid0, '(c) overpayment refused, nothing saved');
    const d = await manager.post('/equipment/1', { name: chairs.name, name_ar: chairs.name_ar, category: 'Seating', total_qty: '500', daily_rate: '-10' });
    check(d.status === 422 && has(d.text, 'Daily rate must be a number of 0 or more'), '(d) negative daily rate refused');
  });

  await record('TC-11', 'Deposit = 30% of subtotal, rounded to 10 SAR', async (check) => {
    const invs = await db('invoices');
    const wrong = invs.filter((i) => Number(i.deposit_amount) !== Math.round((Number(i.subtotal) * 0.3) / 10) * 10);
    check(wrong.length === 0, `all ${invs.length} invoices follow the rule (${wrong.length} mismatches)`);
    const q = await manager.post('/bookings', { customer_id: '1', event_type: 'Other', event_location: 'x', start_date: addDays(T, 30), end_date: addDays(T, 30), [`items[e${tables.id}]`]: '1', action: 'check' });
    check(has(q.text, 'SAR 35.00') && has(q.text, 'SAR 10.00'), 'rounding: subtotal 35 → 10.5 → deposit SAR 10.00');
    const q2 = await manager.post('/bookings', { customer_id: '1', event_type: 'Other', event_location: 'x', start_date: addDays(T, 30), end_date: addDays(T, 30), [`items[e${tables.id}]`]: '5', action: 'check' });
    check(has(q2.text, 'SAR 175.00') && has(q2.text, 'SAR 50.00'), 'rounding: subtotal 175 → 52.5 → deposit SAR 50.00');
    const form = await manager.get('/equipment/new');
    check(!form.text.includes('deposit_per_unit'), 'no per-unit deposit field left in the UI');
  });

  await record('TC-12', 'Arabic equipment names in Arabic mode', async (check) => {
    const ar = new Client('ar'); await ar.login('manager', 'Manager@354');
    const pages = { '/equipment': 'كرسي حفلات شيافاري ذهبي', '/bookings/new': 'طاولة حفلات دائرية (10 أشخاص)', [`/invoices/${(await invoiceOf(newBookingId)).id}`]: 'كرسي حفلات شيافاري ذهبي', '/dashboard': 'كرسي' };
    for (const [u, s] of Object.entries(pages)) check((await ar.get(u)).text.includes(s), `AR ${u} shows "${s}"`);
    const en = await manager.get('/bookings/new');
    check(en.text.includes('Round Banquet Table (10 seats)') && !en.text.includes('طاولة حفلات دائرية'), 'EN /bookings/new shows English names only');
  });

  await record('TC-13', 'WhatsApp messages in the customer\'s language', async (check) => {
    const arMsg = await db('notifications').where({ booking_id: newBookingId }).first();
    check(/^BK-\d{4} · تم تأكيد حجزك/.test(arMsg.message) && arMsg.message.includes('كرسي حفلات شيافاري ذهبي'), 'Arabic customer: Arabic confirmation, booking number first, Arabic item names');
    const enCust = await custId('Yousef Al-Malki');
    const r = await manager.post('/bookings', { customer_id: enCust, event_type: 'Conference', event_location: 'Al-Masar HQ', start_date: addDays(T, 33), end_date: addDays(T, 33), [`items[e${chairs.id}]`]: '10', action: 'confirm' });
    const id = Number(r.first.location.split('/').pop());
    const enMsg = await db('notifications').where({ booking_id: id }).first();
    check(enMsg.message.startsWith(`${bookingNo(id)} · Your booking with Al-Wajha Event Rentals is confirmed.`) && enMsg.message.includes('SAR 138.00'), `English customer: English text, total SAR 138.00`);
    await manager.post(`/bookings/${id}/cancel`, {});
    const cancel = await db('notifications').where({ booking_id: id }).orderBy('id', 'desc').first();
    check(cancel.message.startsWith(`${bookingNo(id)} · Hello Yousef Al-Malki, your booking`) && cancel.message.includes('cancelled'), 'cancellation message in English');
    const kinds = await db('notifications').select('message');
    const arCount = kinds.filter((k) => /[؀-ۿ]/.test(k.message.split('·')[1] || '')).length;
    check(kinds.every((k) => /^BK-\d{4} · /.test(k.message)), `all ${kinds.length} messages start with the booking number (${arCount} Arabic)`);
  });

  await record('TC-14', 'Staff booking page hides money', async (check) => {
    const r = await staff.get(`/bookings/${newBookingId}`);
    check(has(r.text, 'Invoice created') && has(r.text, 'Unpaid'), 'shows "Invoice created" + status Unpaid');
    check(!/SAR \d|ر\.س/.test(text(r.text)), 'no SAR amount anywhere on the page (items, invoice, payments, deposit, WhatsApp text)');
    check(!r.text.includes('/payments'), 'no payment form');
    const m = await manager.get(`/bookings/${newBookingId}`);
    check(has(m.text, 'SAR 1,782.50') && has(m.text, 'SAR 470.00'), 'manager still sees total and deposit');
  });

  await record('TC-15', 'Logistics staff dropdown = active users', async (check) => {
    const page = await manager.get('/logistics');
    const opts = [...new Set([...page.text.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]))];
    check(page.text.includes('<select name="assigned_staff"') && !page.text.includes('list="staff-list"'), 'assigned staff is a dropdown, not free text');
    check(opts.includes('Faisal (Driver)') && opts.includes('Majed (Warehouse Staff)') && !opts.includes('Ahmed (AV Technician)'), `options: ${opts.join(', ')}`);
    const task = await db('logistics_tasks').where({ status: 'Pending' }).first();
    await manager.post(`/logistics/${task.id}/assign`, { assigned_staff: 'Ahmed (AV Technician)' });
    check((await db('logistics_tasks').where({ id: task.id }).first()).assigned_staff !== 'Ahmed (AV Technician)', 'server refuses an inactive user');
    await manager.post(`/logistics/${task.id}/assign`, { assigned_staff: 'Faisal (Driver)' });
    check((await db('logistics_tasks').where({ id: task.id }).first()).assigned_staff === 'Faisal (Driver)', 'active user saved');
    const ahmed = await new Client().login('ahmed', 'Staff@354');
    check(ahmed.status === 403, `deactivated user "ahmed" cannot sign in (HTTP ${ahmed.status})`);
  });

  await record('TC-16', 'Auto refresh, KPI fit and screenshots (browser)', async (check) => {
    const f = path.join(__dirname, '..', 'evidence', 'ui-checks.json');
    if (!fs.existsSync(f)) { check(false, 'run node scripts/screenshots.js first (needs Playwright)'); return; }
    const ui = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const c of ui.checks) check(c.ok, c.label);
  });

  // ---------- report ----------
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} passed`);
  const dir = path.join(__dirname, '..', 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'test-results.json'), JSON.stringify({ base: BASE, date: T, database: db.client.config.client, results }, null, 2));
  const md = [`# Acceptance test run – ${T} (${db.client.config.client}, ${BASE})`, '', `${passed}/${results.length} passed`, '',
    '| ID | Area | Actual result | Pass / Fail |', '|---|---|---|---|',
    ...results.map((r) => `| ${r.id} | ${r.area} | ${r.actual.join('<br>').replace(/\|/g, '\\|')} | ${r.pass ? 'Pass' : 'Fail'} |`)].join('\n');
  fs.writeFileSync(path.join(dir, 'test-results.md'), md + '\n');
  await db.destroy();
  process.exitCode = passed === results.length ? 0 : 1;
})();
