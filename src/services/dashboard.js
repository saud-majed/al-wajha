// Manager dashboard: every number is computed live from the shared database.
const { today, addDays, monthStart, monthEnd } = require('../utils/dates');
const { round2 } = require('../utils/format');
const { reservedByDay, lowAvailability } = require('./availability');

async function sum(q, col) {
  const r = await q.sum({ s: col }).first();
  return round2(Number((r && r.s) || 0));
}

async function getDashboard(db, { range = 6 } = {}) {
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

  // Revenue (invoiced totals) per month, oldest first, split into collected and still outstanding.
  // Always at least 6 months so the KPI sparklines have history; the chart shows `range` months.
  const span = Math.max(6, range);
  const months = [];
  let ms = monthStart(t);
  for (let i = 0; i < span; i += 1) {
    months.unshift({ start: ms, end: monthEnd(ms) });
    ms = monthStart(addDays(ms, -1));
  }
  const invRows = await db('invoices as i').join('bookings as b', 'b.id', 'i.booking_id')
    .whereNot('b.status', 'Cancelled')
    .whereBetween('i.issue_date', [months[0].start, months[span - 1].end])
    .select('i.issue_date', 'i.total', 'i.amount_paid');
  const bookingRows = await db('bookings').where('created_at', '>=', months[0].start).select('created_at');
  const monthly = months.map((m) => {
    const rows = invRows.filter((r) => r.issue_date >= m.start && r.issue_date <= m.end);
    const total = round2(rows.reduce((s, r) => s + Number(r.total), 0));
    const collected = round2(rows.reduce((s, r) => s + Math.min(Number(r.amount_paid), Number(r.total)), 0));
    const key = m.start.slice(0, 7);
    return {
      month: key, total, collected, outstanding: round2(total - collected), invoices: rows.length,
      bookings: bookingRows.filter((r) => String(r.created_at).slice(0, 7) === key).length,
    };
  });
  const revenueByMonth = monthly.slice(-range);
  const last6 = monthly.slice(-6);
  const prev = monthly[monthly.length - 2];
  const cur = monthly[monthly.length - 1];
  const delta = (a, b) => (b > 0 ? ((a - b) / b) * 100 : null);

  // Utilization per day for the next 14 days (forward load), overall and per category (heatmap).
  const horizonEnd = addDays(t, 13);
  const reservedAhead = await reservedByDay(db, t, horizonEnd);
  const eqCat = await db('equipment').select('id', 'category', 'total_qty');
  const categories = [...new Set(eqCat.map((e) => e.category))].sort();
  const utilizationAhead = [];
  const heat = categories.map((c) => ({ category: c, units: eqCat.filter((e) => e.category === c).reduce((s, e) => s + Number(e.total_qty), 0), days: [] }));
  for (let d = t; d <= horizonEnd; d = addDays(d, 1)) {
    let units = 0;
    const byCat = {};
    for (const e of eqCat) {
      const r = (reservedAhead.get(e.id) || {})[d] || 0;
      units += r;
      byCat[e.category] = (byCat[e.category] || 0) + r;
    }
    utilizationAhead.push({ date: d, units, pct: totalUnits ? (units / totalUnits) * 100 : 0 });
    for (const h of heat) h.days.push({ date: d, units: byCat[h.category] || 0, pct: h.units ? ((byCat[h.category] || 0) / h.units) * 100 : 0 });
  }

  // Top equipment by rental revenue (invoice lines issued in the chart period, excl. cancelled).
  const topEquipment = (await db('booking_items as bi')
    .join('bookings as b', 'b.id', 'bi.booking_id')
    .join('invoices as i', 'i.booking_id', 'b.id')
    .join('equipment as e', 'e.id', 'bi.equipment_id')
    .whereNot('b.status', 'Cancelled')
    .whereBetween('i.issue_date', [revenueByMonth[0].month + '-01', months[span - 1].end])
    .groupBy('e.id', 'e.name', 'e.name_ar', 'e.category')
    .select('e.id', 'e.name', 'e.name_ar', 'e.category')
    .sum({ revenue: 'bi.line_total' })
    .sum({ units: 'bi.qty' })
    .orderBy('revenue', 'desc')
    .limit(6)).map((r) => ({ ...r, revenue: round2(Number(r.revenue)), units: Number(r.units) }));

  // Collection rate across all non-cancelled invoices, and small counts for the KPI tiles.
  const coll = await db('invoices as i').join('bookings as b', 'b.id', 'i.booking_id').whereNot('b.status', 'Cancelled')
    .sum({ total: 'i.total' }).sum({ paid: 'i.amount_paid' }).first();
  const collectionRate = Number(coll.total) > 0 ? (Number(coll.paid) / Number(coll.total)) * 100 : 0;
  const unpaidRow = await db('invoices as i').join('bookings as b', 'b.id', 'i.booking_id')
    .whereNot('b.status', 'Cancelled').whereNot('i.payment_status', 'Paid').count({ n: '*' }).first();
  const depositRow = await db('invoices as i').join('bookings as b', 'b.id', 'i.booking_id')
    .whereNot('b.status', 'Cancelled').where('i.deposit_status', 'Held').count({ n: '*' }).first();
  const dueRow = await db('logistics_tasks').where('status', 'Pending').where('scheduled_date', '<=', t).count({ n: '*' }).first();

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
    range,
    revenueByMonth,
    last6,
    revenueDelta: delta(cur.total, prev.total),
    revenueLastMonth: prev.total,
    bookingsThisMonth: cur.bookings,
    bookingsDelta: delta(cur.bookings, prev.bookings),
    heat,
    topEquipment,
    collectionRate,
    unpaidCount: Number(unpaidRow.n),
    depositCount: Number(depositRow.n),
    dueNow: Number(dueRow.n),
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
