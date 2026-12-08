// Availability = total_qty minus units held by overlapping bookings that are Confirmed or Out.
// Computed per day so two bookings that do not overlap each other never double count.
const { eachDay } = require('../utils/dates');

const RESERVING_STATUSES = ['Confirmed', 'Out'];

// Returns Map<equipment_id, { 'YYYY-MM-DD': reservedQty }>
async function reservedByDay(db, start, end, equipmentIds = null) {
  let q = db('booking_items as bi')
    .join('bookings as b', 'b.id', 'bi.booking_id')
    .whereIn('b.status', RESERVING_STATUSES)
    .where('b.start_date', '<=', end)
    .where('b.end_date', '>=', start)
    .select('bi.equipment_id', 'bi.qty', 'b.start_date', 'b.end_date');
  if (equipmentIds) q = q.whereIn('bi.equipment_id', equipmentIds);
  const rows = await q;

  const map = new Map();
  for (const r of rows) {
    const from = r.start_date > start ? r.start_date : start;
    const to = r.end_date < end ? r.end_date : end;
    if (!map.has(r.equipment_id)) map.set(r.equipment_id, {});
    const days = map.get(r.equipment_id);
    for (const d of eachDay(from, to)) days[d] = (days[d] || 0) + Number(r.qty);
  }
  return map;
}

// Equipment rows with `reserved` (peak units reserved on any day in range) and `available`.
async function availabilityFor(db, start, end, equipmentIds = null) {
  let q = db('equipment').orderBy([{ column: 'category' }, { column: 'name' }]);
  if (equipmentIds) q = q.whereIn('id', equipmentIds);
  const equipment = await q;
  const reserved = await reservedByDay(db, start, end, equipmentIds);
  return equipment.map((e) => {
    const days = reserved.get(e.id) || {};
    const peak = Math.max(0, ...Object.values(days));
    return { ...e, reserved: peak, available: Math.max(0, Number(e.total_qty) - peak) };
  });
}

// Items with under `threshold` free units on at least one day in [start, end].
async function lowAvailability(db, start, end, threshold = 0.2) {
  const equipment = await db('equipment').orderBy('name');
  const reserved = await reservedByDay(db, start, end);
  const out = [];
  for (const e of equipment) {
    const days = reserved.get(e.id) || {};
    let worst = null;
    for (const d of eachDay(start, end)) {
      const free = Number(e.total_qty) - (days[d] || 0);
      if (worst === null || free < worst.free) worst = { date: d, free };
    }
    if (e.total_qty > 0 && worst && worst.free / e.total_qty < threshold) {
      out.push({ id: e.id, name: e.name, name_ar: e.name_ar, category: e.category, total_qty: e.total_qty, minFree: Math.max(0, worst.free), date: worst.date, freePct: (Math.max(0, worst.free) / e.total_qty) * 100 });
    }
  }
  return out.sort((a, b) => a.freePct - b.freePct);
}

module.exports = { RESERVING_STATUSES, reservedByDay, availabilityFor, lowAvailability };
