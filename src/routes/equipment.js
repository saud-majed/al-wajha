const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const db = require('../db');
const { ah, managerOnly } = require('../middleware/auth');
const { availabilityFor } = require('../services/availability');
const { today, isValidDate, daysInclusive, nowStamp } = require('../utils/dates');
const { insertId } = require('../services/chain');
const { toCsv } = require('../utils/csv');
const { L } = require('../i18n');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 } });

const CATEGORIES = ['Seating', 'Tables', 'Tents & Shade', 'Screens & AV', 'Sound', 'Lighting', 'Staging', 'Climate', 'Other'];
const IMPORT_HEADERS = ['name', 'category', 'total_qty', 'daily_rate', 'deposit_per_unit', 'condition_notes'];

function readEquipment(body) {
  return {
    name: String(body.name ?? '').trim(),
    category: String(body.category ?? '').trim(),
    total_qty: String(body.total_qty ?? '').trim(),
    daily_rate: String(body.daily_rate ?? '').trim(),
    deposit_per_unit: String(body.deposit_per_unit ?? '').trim(),
    condition_notes: String(body.condition_notes ?? '').trim(),
  };
}

// Returns { errors, row } where row has parsed numbers.
function validateEquipment(e) {
  const errors = {};
  if (!e.name) errors.name = 'Name is required.';
  else if (e.name.length > 150) errors.name = 'Name is too long.';
  const cat = CATEGORIES.find((c) => c.toLowerCase() === e.category.toLowerCase());
  if (!cat) errors.category = L('Category must be one of: {list}.', { list: CATEGORIES.join(', ') });
  const qty = Number(e.total_qty);
  if (e.total_qty === '' || !Number.isInteger(qty) || qty < 1) errors.total_qty = 'Total quantity must be a whole number of at least 1.';
  const rate = Number(e.daily_rate);
  if (e.daily_rate === '' || !Number.isFinite(rate) || rate < 0) errors.daily_rate = 'Daily rate must be a number of 0 or more (no negative money).';
  const dep = Number(e.deposit_per_unit);
  if (e.deposit_per_unit === '' || !Number.isFinite(dep) || dep < 0) errors.deposit_per_unit = 'Deposit must be a number of 0 or more (no negative money).';
  return {
    errors,
    row: { name: e.name, category: cat, total_qty: qty, daily_rate: rate, deposit_per_unit: dep, condition_notes: e.condition_notes || null },
  };
}

async function nameTaken(name, exceptId = null) {
  let q = db('equipment').whereRaw('lower(name) = ?', [name.toLowerCase()]);
  if (exceptId) q = q.whereNot('id', exceptId);
  return Boolean(await q.first());
}

// List + availability checker for any date range (both roles; prices read-only for staff).
router.get('/', ah(async (req, res) => {
  const t = today();
  let from = isValidDate(req.query.from) ? req.query.from : t;
  let to = isValidDate(req.query.to) ? req.query.to : from;
  let rangeError = null;
  if (to < from) { rangeError = 'End date must be on or after the start date - showing the start date only.'; to = from; }
  if (daysInclusive(from, to) > 366) { rangeError = 'Range limited to one year.'; to = from; }
  const items = await availabilityFor(db, from, to);
  res.render('equipment/index', { title: 'Equipment', items, from, to, rangeError });
}));

router.get('/new', managerOnly, (req, res) => {
  res.render('equipment/form', { title: 'New equipment', e: {}, errors: {}, action: '/equipment', categories: CATEGORIES });
});

router.post('/', managerOnly, ah(async (req, res) => {
  const e = readEquipment(req.body);
  const { errors, row } = validateEquipment(e);
  if (!errors.name && (await nameTaken(row.name))) errors.name = 'An item with this name already exists.';
  if (Object.keys(errors).length) return res.status(422).render('equipment/form', { title: 'New equipment', e, errors, action: '/equipment', categories: CATEGORIES });
  await insertId(db, 'equipment', { ...row, created_at: nowStamp() });
  req.flash('success', L('Equipment "{name}" added.', { name: row.name }));
  return res.redirect('/equipment');
}));

router.get('/import', managerOnly, (req, res) => {
  res.render('equipment/import', { title: 'Import equipment', result: null, error: null, headers: IMPORT_HEADERS, categories: CATEGORIES });
});

router.get('/import/template.csv', managerOnly, (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="equipment-import-template.csv"');
  res.send(toCsv(IMPORT_HEADERS, [['Gold Charger Plate', 'Tables', '300', '3', '10', 'Set of 1'], ['Fog Machine 1500W', 'Lighting', '4', '250', '600', '']]));
});

router.post('/import', managerOnly, upload.single('file'), ah(async (req, res) => {
  const render = (status, data) => res.status(status).render('equipment/import', { title: 'Import equipment', headers: IMPORT_HEADERS, categories: CATEGORIES, result: null, error: null, ...data });
  if (!req.file) return render(422, { error: 'Please choose a CSV file to upload.' });

  let records;
  try {
    records = parse(req.file.buffer, { bom: true, columns: (h) => h.map((x) => String(x).trim().toLowerCase()), skip_empty_lines: true, trim: true, relax_column_count: true });
  } catch (err) {
    return render(422, { error: L('Could not read the file as CSV: {msg}', { msg: err.message }) });
  }
  const missing = records.length ? IMPORT_HEADERS.slice(0, 5).filter((h) => !(h in records[0])) : [];
  if (!records.length) return render(422, { error: 'The file has no data rows.' });
  if (missing.length) return render(422, { error: L('Missing required column(s): {cols}. Expected header: {header}', { cols: missing.join(', '), header: IMPORT_HEADERS.join(',') }) });

  const added = [];
  const rejected = [];
  const seen = new Set();
  for (const [i, rec] of records.entries()) {
    const line = i + 2; // +1 for header, +1 for 1-based
    const { errors, row } = validateEquipment(readEquipment(rec));
    const reasons = Object.values(errors);
    if (!errors.name) {
      if (seen.has(row.name.toLowerCase())) reasons.push('Duplicate name inside the file.');
      else if (await nameTaken(row.name)) reasons.push('An item with this name already exists.');
    }
    if (reasons.length) { rejected.push({ line, name: rec.name || '(blank)', reasons }); continue; }
    seen.add(row.name.toLowerCase());
    await insertId(db, 'equipment', { ...row, created_at: nowStamp() });
    added.push({ line, name: row.name, total_qty: row.total_qty });
  }
  return render(200, { result: { added, rejected, total: records.length, filename: req.file.originalname } });
}));

router.get('/:id/edit', managerOnly, ah(async (req, res, next) => {
  const e = await db('equipment').where({ id: Number(req.params.id) }).first();
  if (!e) return next();
  return res.render('equipment/form', { title: 'Edit equipment', e, errors: {}, action: `/equipment/${e.id}`, categories: CATEGORIES });
}));

router.post('/:id', managerOnly, ah(async (req, res, next) => {
  const existing = await db('equipment').where({ id: Number(req.params.id) }).first();
  if (!existing) return next();
  const e = readEquipment(req.body);
  const { errors, row } = validateEquipment(e);
  if (!errors.name && (await nameTaken(row.name, existing.id))) errors.name = 'An item with this name already exists.';
  if (Object.keys(errors).length) return res.status(422).render('equipment/form', { title: 'Edit equipment', e: { ...e, id: existing.id }, errors, action: `/equipment/${existing.id}`, categories: CATEGORIES });
  await db('equipment').where({ id: existing.id }).update(row);
  req.flash('success', L('"{name}" updated. New prices apply to new bookings only.', { name: row.name }));
  return res.redirect('/equipment');
}));

module.exports = router;
