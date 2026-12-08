const express = require('express');
const db = require('../db');
const { ah } = require('../middleware/auth');
const chain = require('../services/chain');
const { availabilityFor } = require('../services/availability');
const { today, addDays, isValidDate, daysInclusive } = require('../utils/dates');
const { round2, bookingNo } = require('../utils/format');

const router = express.Router();
const STATUSES = ['Confirmed', 'Out', 'Returned', 'Closed', 'Cancelled'];

router.get('/', ah(async (req, res) => {
  const status = STATUSES.includes(req.query.status) ? req.query.status : '';
  const q = String(req.query.q || '').trim();
  let query = db('bookings as b')
    .join('customers as c', 'c.id', 'b.customer_id')
    .leftJoin('invoices as i', 'i.booking_id', 'b.id')
    .select('b.*', 'c.name as customer_name', 'c.company', 'i.total', 'i.payment_status')
    .orderBy('b.start_date', 'desc');
  if (status) query = query.where('b.status', status);
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    const idNum = Number(q.replace(/\D/g, ''));
    query = query.where((w) => {
      w.whereRaw('lower(c.name) like ?', [like]).orWhereRaw('lower(c.company) like ?', [like]).orWhereRaw('lower(b.event_location) like ?', [like]);
      if (idNum) w.orWhere('b.id', idNum);
    });
  }
  res.render('bookings/index', { title: 'Bookings', bookings: await query, status, q, statuses: STATUSES });
}));

// Builds everything the "new booking" form needs: customers, equipment with availability, quote preview.
async function formData(values) {
  const customers = await db('customers').select('id', 'name', 'company', 'phone').orderBy('name');
  const datesOk = isValidDate(values.start_date) && isValidDate(values.end_date) && values.end_date >= values.start_date
    && daysInclusive(values.start_date, values.end_date) <= chain.MAX_BOOKING_DAYS;
  const equipment = datesOk
    ? await availabilityFor(db, values.start_date, values.end_date)
    : (await db('equipment').orderBy([{ column: 'category' }, { column: 'name' }])).map((e) => ({ ...e, available: null }));

  let quote = null;
  if (datesOk) {
    const days = daysInclusive(values.start_date, values.end_date);
    let subtotal = 0;
    let lines = 0;
    for (const e of equipment) {
      const qty = Number(values.items[e.id]);
      if (Number.isInteger(qty) && qty > 0) {
        subtotal += round2(qty * Number(e.daily_rate) * days);
        lines += 1;
      }
    }
    if (lines) {
      subtotal = round2(subtotal);
      const vat = round2(subtotal * chain.VAT_RATE);
      // Same rule as the chain: deposit = 30% of subtotal, rounded to the nearest 10 SAR.
      quote = { days, lines, subtotal, vat, total: round2(subtotal + vat), deposit: chain.depositFor(subtotal) };
    }
  }
  return { customers, equipment, quote, datesOk, eventTypes: chain.EVENT_TYPES, minDate: today() };
}

// Quantity fields are named items[e<id>] (a numeric key like items[12] would be parsed
// by Express into a compacted array and lose the equipment id). Map back to { id: qty }.
function readItems(raw) {
  const items = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      const m = /^e(\d+)$/.exec(k);
      if (m) items[m[1]] = String(v);
    }
  }
  return items;
}

function readForm(body) {
  return {
    customer_id: String(body.customer_id || ''),
    event_type: String(body.event_type || ''),
    event_location: String(body.event_location || '').trim(),
    start_date: String(body.start_date || ''),
    end_date: String(body.end_date || ''),
    notes: String(body.notes || '').trim(),
    items: readItems(body.items),
  };
}

router.get('/new', ah(async (req, res) => {
  const t = today();
  const values = {
    customer_id: String(req.query.customer_id || ''), event_type: '', event_location: '',
    start_date: addDays(t, 1), end_date: addDays(t, 2), notes: '', items: {},
  };
  res.render('bookings/new', { title: 'New booking', values, errors: {}, ...(await formData(values)) });
}));

router.post('/', ah(async (req, res) => {
  const values = readForm(req.body);
  if (req.body.action === 'check') {
    // Just re-render with availability for the chosen dates + a price preview. Nothing is saved.
    const errors = {};
    if (!isValidDate(values.start_date)) errors.start_date = 'Start date is required.';
    if (!isValidDate(values.end_date)) errors.end_date = 'End date is required.';
    if (!errors.start_date && values.start_date < today()) errors.start_date = 'Start date cannot be in the past.';
    if (!errors.start_date && !errors.end_date && values.end_date < values.start_date) errors.end_date = 'End date must be on or after the start date.';
    return res.render('bookings/new', { title: 'New booking', values, errors, ...(await formData(values)) });
  }
  try {
    const id = await chain.confirmBooking(db, values, { userId: req.session.user.id });
    req.flash('success', 'Booking confirmed. Invoice, delivery & pickup tasks and the customer WhatsApp message were created automatically.');
    return res.redirect(`/bookings/${id}`);
  } catch (err) {
    if (!(err instanceof chain.ValidationError)) throw err;
    return res.status(422).render('bookings/new', { title: 'New booking', values, errors: err.errors, ...(await formData(values)) });
  }
}));

router.get('/:id', ah(async (req, res, next) => {
  const id = Number(req.params.id);
  const booking = await db('bookings as b')
    .join('customers as c', 'c.id', 'b.customer_id')
    .leftJoin('users as u', 'u.id', 'b.created_by')
    .where('b.id', id)
    .select('b.*', 'c.name as customer_name', 'c.company', 'c.phone', 'c.email', 'c.city', 'u.full_name as created_by_name')
    .first();
  if (!booking) return next();
  const isManager = req.session.user.role === 'manager';
  let items = await db('booking_items as bi').join('equipment as e', 'e.id', 'bi.equipment_id')
    .where('bi.booking_id', id).select('bi.*', 'e.name', 'e.name_ar', 'e.category').orderBy('bi.id');
  let invoice = await db('invoices').where({ booking_id: id }).first();
  let payments = invoice ? await db('payments').where({ invoice_id: invoice.id }).orderBy('id') : [];
  if (!isManager) {
    // Staff never receive money figures: the data is removed here on the server, not just hidden in the view.
    items = items.map(({ id: itemId, equipment_id: eqId, qty, days, name, name_ar: nameAr, category }) => ({ id: itemId, equipment_id: eqId, qty, days, name, name_ar: nameAr, category }));
    invoice = invoice ? { id: invoice.id, issue_date: invoice.issue_date, payment_status: invoice.payment_status, deposit_status: invoice.deposit_status } : null;
    payments = [];
  }
  const tasks = await db('logistics_tasks').where({ booking_id: id }).orderBy('id');
  let notifications = await db('notifications').where({ booking_id: id }).orderBy('id');
  if (!isManager) {
    // Message texts quote invoice, payment and deposit amounts: mask them for staff.
    notifications = notifications.map((n) => ({ ...n, message: String(n.message).replace(/SAR [\d,]+\.\d{2}|[\d,]+\.\d{2} ر\.س/g, '•••') }));
  }
  return res.render('bookings/show', { title: bookingNo(id), booking, items, invoice, payments, tasks, notifications, paymentMethods: chain.PAYMENT_METHODS });
}));

// Status actions. Each one runs a chain function (one transaction).
function action(fn, successMsg) {
  return ah(async (req, res) => {
    const id = Number(req.params.id);
    try {
      await fn(id, req);
      req.flash('success', successMsg);
    } catch (err) {
      if (err instanceof chain.ValidationError || err instanceof chain.ChainError) req.flash('error', err.l || err.message);
      else throw err;
    }
    res.redirect(`/bookings/${id}`);
  });
}

router.post('/:id/out', action((id) => chain.markOut(db, id), 'Marked Out: delivery task done and customer notification queued.'));
router.post('/:id/return', action((id, req) => chain.markReturned(db, id, { damage_amount: req.body.damage_amount, damage_note: req.body.damage_note }),
  'Marked Returned: equipment released, pickup task done, deposit settled and customer notification queued.'));
router.post('/:id/cancel', action((id) => chain.cancelBooking(db, id), 'Booking cancelled: equipment released, open tasks cancelled and customer notification queued.'));
router.post('/:id/close', action((id) => chain.closeBooking(db, id), 'Booking closed.'));

module.exports = router;
