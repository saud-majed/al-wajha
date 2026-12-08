const express = require('express');
const db = require('../db');
const { ah, managerOnly } = require('../middleware/auth');
const { sendCsv } = require('../utils/csv');
const { num2, bookingNo, invoiceNo, round2 } = require('../utils/format');
const { displayIntl } = require('../utils/phone');
const { today, monthStart, monthEnd, daysInclusive } = require('../utils/dates');
const { reservedByDay } = require('../services/availability');

const router = express.Router();
router.use(managerOnly);

router.get('/', (req, res) => res.render('exports/index', { title: 'Exports' }));

router.get('/invoices.csv', ah(async (req, res) => {
  const rows = await db('invoices as i')
    .join('bookings as b', 'b.id', 'i.booking_id')
    .join('customers as c', 'c.id', 'b.customer_id')
    .select('i.*', 'b.status as booking_status', 'b.start_date', 'b.end_date', 'c.name', 'c.company', 'c.phone')
    .orderBy('i.id');
  sendCsv(res, `invoices-${today()}.csv`,
    ['Invoice No', 'Booking No', 'Customer', 'Company', 'Phone', 'Issue Date', 'Event Start', 'Event End', 'Booking Status',
      'Subtotal (SAR)', 'VAT 15% (SAR)', 'Damage (SAR)', 'Total (SAR)', 'Paid (SAR)', 'Balance (SAR)', 'Payment Status', 'Deposit (SAR)', 'Deposit Status'],
    rows.map((r) => [invoiceNo(r.id), bookingNo(r.booking_id), r.name, r.company || '', displayIntl(r.phone), r.issue_date, r.start_date, r.end_date, r.booking_status,
      num2(r.subtotal), num2(r.vat_amount), num2(r.damage_amount), num2(r.total), num2(r.amount_paid), num2(round2(r.total - r.amount_paid)),
      r.payment_status, num2(r.deposit_amount), r.deposit_status]));
}));

router.get('/bookings.csv', ah(async (req, res) => {
  const bookings = await db('bookings as b')
    .join('customers as c', 'c.id', 'b.customer_id')
    .leftJoin('invoices as i', 'i.booking_id', 'b.id')
    .select('b.*', 'c.name', 'c.phone', 'i.total')
    .orderBy('b.id');
  const items = await db('booking_items as bi').join('equipment as e', 'e.id', 'bi.equipment_id').select('bi.booking_id', 'bi.qty', 'e.name', 'e.name_ar').orderBy('bi.id');
  const byBooking = {};
  const byBookingAr = {};
  for (const it of items) {
    (byBooking[it.booking_id] = byBooking[it.booking_id] || []).push(`${it.qty} x ${it.name}`);
    (byBookingAr[it.booking_id] = byBookingAr[it.booking_id] || []).push(`${it.qty} × ${it.name_ar || it.name}`);
  }
  sendCsv(res, `bookings-${today()}.csv`,
    ['Booking No', 'Customer', 'Phone', 'Event Type', 'Location', 'Start Date', 'End Date', 'Days', 'Status', 'Items', 'Items (Arabic)', 'Invoice Total (SAR)', 'Created At'],
    bookings.map((b) => [bookingNo(b.id), b.name, displayIntl(b.phone), b.event_type, b.event_location, b.start_date, b.end_date,
      daysInclusive(b.start_date, b.end_date), b.status, (byBooking[b.id] || []).join('; '), (byBookingAr[b.id] || []).join('؛ '), num2(b.total), String(b.created_at).slice(0, 16)]));
}));

router.get('/utilization.csv', ah(async (req, res) => {
  const t = today();
  const ms = monthStart(t);
  const me = monthEnd(t);
  const monthDays = daysInclusive(ms, me);
  const equipment = await db('equipment').orderBy([{ column: 'category' }, { column: 'name' }]);
  const todayRes = await reservedByDay(db, t, t);
  const monthRes = await reservedByDay(db, ms, me);
  sendCsv(res, `equipment-utilization-${t}.csv`,
    ['Equipment', 'Equipment (Arabic)', 'Category', 'Total Qty', 'Daily Rate (SAR)', `Reserved Today (${t})`, 'Available Today', 'Utilization Today %',
      `Unit-days Booked (${ms.slice(0, 7)})`, 'Unit-days Capacity', 'Utilization This Month %'],
    equipment.map((e) => {
      const rt = (todayRes.get(e.id) || {})[t] || 0;
      const booked = Object.values(monthRes.get(e.id) || {}).reduce((s, v) => s + v, 0);
      const cap = e.total_qty * monthDays;
      return [e.name, e.name_ar || '', e.category, e.total_qty, num2(e.daily_rate), rt, Math.max(0, e.total_qty - rt),
        (e.total_qty ? (rt / e.total_qty) * 100 : 0).toFixed(1), booked, cap, (cap ? (booked / cap) * 100 : 0).toFixed(1)];
    }));
}));

// Equipment catalogue in the same format the CSV import accepts (round-trip: export, edit, import).
router.get('/equipment.csv', ah(async (req, res) => {
  const equipment = await db('equipment').orderBy([{ column: 'category' }, { column: 'name' }]);
  sendCsv(res, `equipment-${today()}.csv`, ['name', 'name_ar', 'category', 'total_qty', 'daily_rate', 'condition_notes'],
    equipment.map((e) => [e.name, e.name_ar || '', e.category, e.total_qty, num2(e.daily_rate), e.condition_notes || '']));
}));

module.exports = router;
