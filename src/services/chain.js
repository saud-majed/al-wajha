// THE EVENT CHAINS.
// Every function here runs inside ONE database transaction: if any step fails, nothing is saved.
// The web routes AND the seed script call these same functions, so demo data is always consistent.
const { today, nowStamp, isValidDate, daysInclusive } = require('../utils/dates');
const { round2, money, bookingNo, invoiceNo, fmtDate } = require('../utils/format');
const { availabilityFor } = require('./availability');
const { L, en } = require('../i18n');

const VAT_RATE = 0.15;
const MAX_BOOKING_DAYS = 60;
const EVENT_TYPES = ['Wedding', 'Conference', 'Exhibition', 'Corporate event', 'Graduation', 'Private party', 'Other'];
const PAYMENT_METHODS = ['Bank transfer', 'Mada card', 'Cash', 'STC Pay'];
const TASK_DELIVERY = 'Delivery & setup';
const TASK_PICKUP = 'Pickup';

// Error messages are plain English strings or L(template, params) objects,
// so the UI can show them in English or Arabic (see src/i18n).
class ValidationError extends Error {
  constructor(errors) {
    super(Object.values(errors).map(en).join(' '));
    this.name = 'ValidationError';
    this.errors = errors;
    this.l = Object.values(errors);
  }
}

// A business rule was broken (e.g. wrong status for the action).
class ChainError extends Error {
  constructor(message) {
    super(en(message));
    this.name = 'ChainError';
    this.l = message;
  }
}

function isPg(db) {
  return db.client.config.client === 'pg';
}

async function insertId(db, table, row) {
  if (isPg(db)) {
    const [r] = await db(table).insert(row).returning('id');
    return typeof r === 'object' ? r.id : r;
  }
  const [id] = await db(table).insert(row);
  return id;
}

function paymentStatus(total, paid) {
  if (paid <= 0.004) return 'Unpaid';
  if (paid >= total - 0.004) return 'Paid';
  return 'Partially paid';
}

// Accepts {equipmentId: qty} (from the HTML form) or [{equipment_id, qty}].
function normalizeItems(raw, errors) {
  const pairs = Array.isArray(raw)
    ? raw.map((i) => [i.equipment_id, i.qty])
    : Object.entries(raw || {});
  const items = [];
  for (const [id, q] of pairs) {
    const s = String(q ?? '').trim();
    if (s === '' || s === '0') continue;
    const qty = Number(s);
    if (!Number.isInteger(qty) || qty < 1) {
      errors[`item_${id}`] = 'Quantity must be a whole number of at least 1.';
      continue;
    }
    items.push({ equipment_id: Number(id), qty });
  }
  return items;
}

function validateBookingInput(input, { allowPast = false } = {}) {
  const errors = {};
  if (!input.customer_id || !Number.isInteger(Number(input.customer_id))) errors.customer_id = 'Please choose a customer.';
  if (!EVENT_TYPES.includes(input.event_type)) errors.event_type = 'Please choose an event type.';
  if (!String(input.event_location || '').trim()) errors.event_location = 'Event location is required.';
  else if (String(input.event_location).length > 200) errors.event_location = 'Event location is too long (max 200 characters).';

  const { start_date: start, end_date: end } = input;
  if (!isValidDate(start)) errors.start_date = 'Start date is required (YYYY-MM-DD).';
  if (!isValidDate(end)) errors.end_date = 'End date is required (YYYY-MM-DD).';
  if (!errors.start_date && !allowPast && start < today()) errors.start_date = 'Start date cannot be in the past.';
  if (!errors.start_date && !errors.end_date) {
    if (end < start) errors.end_date = 'End date must be on or after the start date.';
    else if (daysInclusive(start, end) > MAX_BOOKING_DAYS) errors.end_date = L('A booking can be at most {n} days.', { n: MAX_BOOKING_DAYS });
  }

  const items = normalizeItems(input.items, errors);
  if (items.length === 0 && !Object.keys(errors).some((k) => k.startsWith('item_'))) {
    errors.items = 'Add at least one item with a quantity of 1 or more.';
  }
  return { errors, items };
}

async function notify(trx, { customer_id, booking_id, message, now }) {
  await trx('notifications').insert({ customer_id, booking_id, message, channel: 'WhatsApp', status: 'Queued', created_at: now });
}

/**
 * CHAIN 1 - Confirm booking.
 * a) check availability  b) save booking + items  c) create invoice
 * d) create Delivery & Pickup tasks  e) queue WhatsApp confirmation
 * Returns the new booking id.
 */
async function confirmBooking(db, input, opts = {}) {
  const { errors, items } = validateBookingInput(input, opts);
  if (Object.keys(errors).length) throw new ValidationError(errors);

  const now = opts.now || nowStamp();
  const start = input.start_date;
  const end = input.end_date;
  const days = daysInclusive(start, end);

  return db.transaction(async (trx) => {
    const customer = await trx('customers').where({ id: Number(input.customer_id) }).first();
    if (!customer) throw new ValidationError({ customer_id: 'Customer not found.' });

    // (a) Availability check. On Postgres, lock the equipment rows so two staff
    // members confirming at the same moment cannot both take the last units.
    const ids = items.map((i) => i.equipment_id);
    if (isPg(trx)) await trx('equipment').whereIn('id', ids).forUpdate().select('id');
    const avail = await availabilityFor(trx, start, end, ids);
    const byId = new Map(avail.map((e) => [e.id, e]));
    const itemErrors = {};
    for (const it of items) {
      const e = byId.get(it.equipment_id);
      if (!e) itemErrors[`item_${it.equipment_id}`] = 'Unknown equipment item.';
      else if (it.qty > e.available) {
        itemErrors[`item_${e.id}`] = L('Not enough units of "{name}": requested {req}, only {avail} available from {start} to {end}.', {
          name: e.name, req: it.qty, avail: e.available, start, end,
        });
      }
    }
    if (Object.keys(itemErrors).length) {
      throw new ValidationError({ items: 'Booking rejected - not enough equipment available for these dates. Nothing was saved.', ...itemErrors });
    }

    // (b) Booking + items (equipment is now reserved because status = Confirmed)
    const bookingId = await insertId(trx, 'bookings', {
      customer_id: customer.id,
      event_type: input.event_type,
      event_location: String(input.event_location).trim(),
      start_date: start,
      end_date: end,
      status: 'Confirmed',
      notes: input.notes ? String(input.notes).trim() : null,
      created_by: opts.userId || null,
      created_at: now,
      updated_at: now,
    });

    let subtotal = 0;
    let deposit = 0;
    const lines = [];
    for (const it of items) {
      const e = byId.get(it.equipment_id);
      const rate = Number(e.daily_rate);
      const dep = Number(e.deposit_per_unit);
      const lineTotal = round2(it.qty * rate * days);
      subtotal += lineTotal;
      deposit += it.qty * dep;
      lines.push(`${it.qty} x ${e.name}`);
      await trx('booking_items').insert({
        booking_id: bookingId, equipment_id: e.id, qty: it.qty, days, daily_rate: rate, deposit_per_unit: dep, line_total: lineTotal,
      });
    }

    // (c) Invoice
    subtotal = round2(subtotal);
    deposit = round2(deposit);
    const vat = round2(subtotal * VAT_RATE);
    const total = round2(subtotal + vat);
    const invoiceId = await insertId(trx, 'invoices', {
      booking_id: bookingId,
      issue_date: now.slice(0, 10),
      subtotal,
      vat_amount: vat,
      damage_amount: 0,
      total,
      deposit_amount: deposit,
      amount_paid: 0,
      payment_status: 'Unpaid',
      deposit_status: 'Held',
      created_at: now,
    });

    // (d) Logistics tasks
    await trx('logistics_tasks').insert([
      { booking_id: bookingId, type: TASK_DELIVERY, scheduled_date: start, assigned_staff: opts.deliveryStaff || null, status: 'Pending', created_at: now },
      { booking_id: bookingId, type: TASK_PICKUP, scheduled_date: end, assigned_staff: opts.pickupStaff || null, status: 'Pending', created_at: now },
    ]);

    // (e) Customer notification
    const message = [
      `Hello ${customer.name}, your booking ${bookingNo(bookingId)} with Al-Wajha Event Rentals is CONFIRMED.`,
      `Event: ${input.event_type} at ${String(input.event_location).trim()}`,
      `Dates: ${fmtDate(start)} to ${fmtDate(end)} (${days} day${days > 1 ? 's' : ''})`,
      `Items: ${lines.join(', ')}`,
      `Invoice ${invoiceNo(invoiceId)}: total ${money(total)} (incl. 15% VAT)`,
      `Refundable deposit: ${money(deposit)}`,
      `Delivery & setup on ${fmtDate(start)}, pickup on ${fmtDate(end)}. Thank you!`,
    ].join('\n');
    await notify(trx, { customer_id: customer.id, booking_id: bookingId, message, now });

    return bookingId;
  });
}

async function loadBooking(trx, id) {
  const b = await trx('bookings as b')
    .join('customers as c', 'c.id', 'b.customer_id')
    .where('b.id', Number(id))
    .select('b.*', 'c.name as customer_name')
    .first();
  if (!b) throw new ChainError('Booking not found.');
  return b;
}

/** Mark out: status Out, Delivery task Done, customer informed. */
async function markOut(db, bookingId, opts = {}) {
  const now = opts.now || nowStamp();
  return db.transaction(async (trx) => {
    const b = await loadBooking(trx, bookingId);
    if (b.status !== 'Confirmed') throw new ChainError(L('Only Confirmed bookings can be marked Out (this one is {status}).', { status: L(b.status) }));
    await trx('bookings').where({ id: b.id }).update({ status: 'Out', updated_at: now });
    await trx('logistics_tasks').where({ booking_id: b.id, type: TASK_DELIVERY, status: 'Pending' }).update({ status: 'Done', completed_at: now });
    await notify(trx, {
      customer_id: b.customer_id,
      booking_id: b.id,
      now,
      message: `Hello ${b.customer_name}, the equipment for booking ${bookingNo(b.id)} has been delivered and set up at ${b.event_location}. Pickup is scheduled for ${fmtDate(b.end_date)}. Enjoy your event!`,
    });
  });
}

/**
 * CHAIN 2 - Mark returned.
 * status Returned (equipment released), Pickup task Done,
 * deposit Refunded (no damage) or Deducted (damage added to invoice and paid from deposit),
 * customer notified.
 */
async function markReturned(db, bookingId, { damage_amount = 0, damage_note = '' } = {}, opts = {}) {
  const raw = String(damage_amount ?? '').trim();
  const damage = raw === '' ? 0 : Number(raw);
  if (!Number.isFinite(damage) || damage < 0) throw new ValidationError({ damage_amount: 'Damage amount must be 0 or a positive number.' });
  if (damage > 1000000) throw new ValidationError({ damage_amount: 'Damage amount looks too large.' });
  const dmg = round2(damage);
  const note = String(damage_note || '').trim().slice(0, 200);
  const now = opts.now || nowStamp();

  return db.transaction(async (trx) => {
    const b = await loadBooking(trx, bookingId);
    if (b.status !== 'Out') throw new ChainError(L('Only bookings that are Out can be marked Returned (this one is {status}).', { status: L(b.status) }));
    const inv = await trx('invoices').where({ booking_id: b.id }).first();

    await trx('bookings').where({ id: b.id }).update({ status: 'Returned', updated_at: now });
    await trx('logistics_tasks').where({ booking_id: b.id, type: TASK_PICKUP, status: 'Pending' }).update({ status: 'Done', completed_at: now });

    const deposit = Number(inv.deposit_amount);
    let message;
    if (dmg === 0) {
      await trx('invoices').where({ id: inv.id }).update({ deposit_status: 'Refunded' });
      message = `Hello ${b.customer_name}, all equipment for booking ${bookingNo(b.id)} was returned in good condition. Your deposit of ${money(deposit)} will be refunded in full. Thank you for choosing Al-Wajha Event Rentals!`;
    } else {
      const fromDeposit = round2(Math.min(dmg, deposit));
      const newTotal = round2(Number(inv.total) + dmg);
      const newPaid = round2(Number(inv.amount_paid) + fromDeposit);
      await trx('invoices').where({ id: inv.id }).update({
        damage_amount: round2(Number(inv.damage_amount) + dmg),
        total: newTotal,
        amount_paid: newPaid,
        payment_status: paymentStatus(newTotal, newPaid),
        deposit_status: 'Deducted',
      });
      if (fromDeposit > 0) {
        await trx('payments').insert({ invoice_id: inv.id, amount: fromDeposit, method: 'Deposit deduction', note: note || 'Damage charge', paid_at: now });
      }
      const refund = round2(deposit - fromDeposit);
      const balance = round2(newTotal - newPaid);
      message = `Hello ${b.customer_name}, the equipment for booking ${bookingNo(b.id)} has been returned. A damage charge of ${money(dmg)}${note ? ` (${note})` : ''} was added to invoice ${invoiceNo(inv.id)} and ${money(fromDeposit)} was deducted from your deposit. Deposit refund: ${money(refund)}. Remaining balance: ${money(balance)}.`;
    }
    await notify(trx, { customer_id: b.customer_id, booking_id: b.id, message, now });
  });
}

/** Cancel: releases equipment, cancels open tasks, deposit refunded, customer notified. */
async function cancelBooking(db, bookingId, opts = {}) {
  const now = opts.now || nowStamp();
  return db.transaction(async (trx) => {
    const b = await loadBooking(trx, bookingId);
    if (b.status !== 'Confirmed') throw new ChainError(L('Only Confirmed bookings can be cancelled (this one is {status}).', { status: L(b.status) }));
    const inv = await trx('invoices').where({ booking_id: b.id }).first();
    await trx('bookings').where({ id: b.id }).update({ status: 'Cancelled', updated_at: now });
    await trx('logistics_tasks').where({ booking_id: b.id, status: 'Pending' }).update({ status: 'Cancelled' });
    if (inv && inv.deposit_status === 'Held') await trx('invoices').where({ id: inv.id }).update({ deposit_status: 'Refunded' });
    const paid = inv ? Number(inv.amount_paid) : 0;
    await notify(trx, {
      customer_id: b.customer_id,
      booking_id: b.id,
      now,
      message: `Hello ${b.customer_name}, your booking ${bookingNo(b.id)} (${fmtDate(b.start_date)} to ${fmtDate(b.end_date)}) has been cancelled and the reserved equipment released.${paid > 0 ? ` Our accounts team will contact you about the ${money(paid)} already paid.` : ''} We hope to serve you again.`,
    });
  });
}

/** Record a payment against an invoice. Returns the booking id. */
async function recordPayment(db, invoiceId, { amount, method, note } = {}, opts = {}) {
  const amt = round2(Number(String(amount ?? '').trim()));
  const errors = {};
  if (!Number.isFinite(amt) || amt <= 0) errors.amount = 'Payment amount must be greater than 0.';
  if (!PAYMENT_METHODS.includes(method)) errors.method = 'Please choose a payment method.';
  if (Object.keys(errors).length) throw new ValidationError(errors);
  const now = opts.now || nowStamp();

  return db.transaction(async (trx) => {
    const inv = await trx('invoices').where({ id: Number(invoiceId) }).first();
    if (!inv) throw new ChainError('Invoice not found.');
    const b = await loadBooking(trx, inv.booking_id);
    if (b.status === 'Cancelled') throw new ChainError('Cannot record a payment on a cancelled booking.');
    const balance = round2(Number(inv.total) - Number(inv.amount_paid));
    if (amt > balance + 0.004) throw new ValidationError({ amount: L('Payment ({amt}) is more than the balance due ({bal}).', { amt: { money: amt }, bal: { money: balance } }) });

    const newPaid = round2(Number(inv.amount_paid) + amt);
    await trx('invoices').where({ id: inv.id }).update({ amount_paid: newPaid, payment_status: paymentStatus(Number(inv.total), newPaid) });
    await trx('payments').insert({ invoice_id: inv.id, amount: amt, method, note: note ? String(note).slice(0, 200) : null, paid_at: now });
    await notify(trx, {
      customer_id: b.customer_id,
      booking_id: b.id,
      now,
      message: `Hello ${b.customer_name}, we received your payment of ${money(amt)} (${method}) for invoice ${invoiceNo(inv.id)}, booking ${bookingNo(b.id)}. Remaining balance: ${money(round2(Number(inv.total) - newPaid))}. Thank you!`,
    });
    return b.id;
  });
}

/** Close: only when Returned and the invoice is fully paid. */
async function closeBooking(db, bookingId, opts = {}) {
  const now = opts.now || nowStamp();
  return db.transaction(async (trx) => {
    const b = await loadBooking(trx, bookingId);
    if (b.status !== 'Returned') throw new ChainError(L('Only Returned bookings can be closed (this one is {status}).', { status: L(b.status) }));
    const inv = await trx('invoices').where({ booking_id: b.id }).first();
    const balance = round2(Number(inv.total) - Number(inv.amount_paid));
    if (balance > 0.004) throw new ChainError(L('Cannot close: invoice {inv} still has {bal} unpaid.', { inv: invoiceNo(inv.id), bal: { money: balance } }));
    await trx('bookings').where({ id: b.id }).update({ status: 'Closed', updated_at: now });
  });
}

module.exports = {
  VAT_RATE, EVENT_TYPES, PAYMENT_METHODS, TASK_DELIVERY, TASK_PICKUP, MAX_BOOKING_DAYS,
  ValidationError, ChainError, validateBookingInput,
  confirmBooking, markOut, markReturned, cancelBooking, recordPayment, closeBooking, insertId, isPg,
};
