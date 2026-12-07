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

  // Revenue (invoiced totals) for the last 6 months, oldest first.
  const months = [];
  let ms = monthStart(t);
  for (let i = 0; i < 6; i += 1) {
    months.unshift({ start: ms, end: monthEnd(ms) });
    ms = monthStart(addDays(ms, -1));
  }
  const invRows = await db('invoices as i').join('bookings as b', 'b.id', 'i.booking_id')
    .whereNot('b.status', 'Cancelled')
    .whereBetween('i.issue_date', [months[0].start, months[5].end])
    .select('i.issue_date', 'i.total');
  const revenueByMonth = months.map((m) => ({
    month: m.start.slice(0, 7),
    total: round2(invRows.filter((r) => r.issue_date >= m.start && r.issue_date <= m.end).reduce((s, r) => s + Number(r.total), 0)),
  }));

  // Utilization per day for the next 14 days (forward load).
  const horizonEnd = addDays(t, 13);
  const reservedAhead = await reservedByDay(db, t, horizonEnd);
  const utilizationAhead = [];
  for (let d = t; d <= horizonEnd; d = addDays(d, 1)) {
    let units = 0;
    for (const days of reservedAhead.values()) units += days[d] || 0;
    utilizationAhead.push({ date: d, units, pct: totalUnits ? (units / totalUnits) * 100 : 0 });
  }

  // Booking count per status.
  const statusRows = await db('bookings').select('status').count({ n: '*' }).groupBy('status');
  const statusCounts = ['Confirmed', 'Out', 'Returned', 'Closed', 'Cancelled']
    .map((s) => ({ status: s, n: Number((statusRows.find((r) => r.status === s) || { n: 0 }).n) }));

  // Today's agenda: pending deliveries and pickups due today or overdue, plus tomorrow.
  const agenda = await db('logistics_tasks as tk')
    .join('bookings as b', 'b.id', 'tk.booking_id')
    .join('customers as c', 'c.id', 'b.customer_id')
    .where('tk.status', 'Pending')
    .where('tk.scheduled_date', '<=', addDays(t, 1))
    .select('tk.id', 'tk.type', 'tk.scheduled_date', 'tk.assigned_staff', 'tk.booking_id', 'b.event_location', 'c.name as customer_name')
    .orderBy([{ column: 'tk.scheduled_date' }, { column: 'tk.id' }]);

  return {
    revenueByMonth,
    utilizationAhead,
    statusCounts,
    agenda,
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
