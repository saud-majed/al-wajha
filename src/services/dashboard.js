// Manager dashboard: every number is computed live from the shared database.
const { today, addDays, monthStart, monthEnd } = require('../utils/dates');
const { round2 } = require('../utils/format');
const { reservedByDay, lowAvailability } = require('./availability');

async function sum(q, col) {
  const r = await q.sum({ s: col }).first();
  return round2(Number((r && r.s) || 0));
}

async function getDashboard(db) {
  const t = today();

  const revenueThisMonth = await sum(
    db('invoices as i').join('bookings as b', 'b.id', 'i.booking_id')
      .whereNot('b.status', 'Cancelled')
      .whereBetween('i.issue_date', [monthStart(t), monthEnd(t)]),
    'i.total',
  );

  const outstanding = await sum(
    db('invoices as i').join('bookings as b', 'b.id', 'i.booking_id')
      .whereNot('b.status', 'Cancelled')
      .whereNot('i.payment_status', 'Paid'),
    db.raw('i.total - i.amount_paid'),
  );

  const activeRow = await db('bookings').whereIn('status', ['Confirmed', 'Out']).count({ n: '*' }).first();
  const pendingRow = await db('logistics_tasks').where('status', 'Pending').count({ n: '*' }).first();

  const depositsHeld = await sum(
    db('invoices as i').join('bookings as b', 'b.id', 'i.booking_id')
      .whereNot('b.status', 'Cancelled')
      .where('i.deposit_status', 'Held'),
    'i.deposit_amount',
  );

  // Utilization today = units reserved today / all units owned.
  const equipment = await db('equipment').select('id', 'total_qty');
  const totalUnits = equipment.reduce((s, e) => s + Number(e.total_qty), 0);
  const reservedToday = await reservedByDay(db, t, t);
  let unitsOut = 0;
  for (const days of reservedToday.values()) unitsOut += days[t] || 0;
  const utilization = totalUnits ? (unitsOut / totalUnits) * 100 : 0;

  const lowStock = await lowAvailability(db, t, addDays(t, 6), 0.2);

  const latest = await db('bookings as b')
    .join('customers as c', 'c.id', 'b.customer_id')
    .leftJoin('invoices as i', 'i.booking_id', 'b.id')
    .select('b.id', 'b.event_type', 'b.start_date', 'b.end_date', 'b.status', 'b.created_at', 'c.name as customer_name', 'c.id as customer_id', 'i.total')
    .orderBy('b.id', 'desc')
    .limit(5);

  return {
    today: t,
    revenueThisMonth,
    outstanding,
    activeBookings: Number(activeRow.n),
    utilization,
    unitsOut,
    totalUnits,
    pendingTasks: Number(pendingRow.n),
    depositsHeld,
    lowStock,
    latest,
  };
}

module.exports = { getDashboard };
