const express = require('express');
const db = require('../db');
const { ah } = require('../middleware/auth');
const { isValidPhone, isValidEmail } = require('../utils/phone');
const { nowStamp } = require('../utils/dates');
const { insertId } = require('../services/chain');
const { L } = require('../i18n');

const router = express.Router();

function readCustomer(body) {
  return {
    name: String(body.name || '').trim(),
    company: String(body.company || '').trim(),
    phone: String(body.phone || '').replace(/[\s-]/g, ''),
    email: String(body.email || '').trim().toLowerCase(),
    city: String(body.city || '').trim(),
    preferred_language: body.preferred_language === 'en' ? 'en' : 'ar', // WhatsApp language; Arabic by default
  };
}

function validateCustomer(c) {
  const e = {};
  if (!c.name) e.name = 'Name is required.';
  else if (c.name.length > 150) e.name = 'Name is too long.';
  if (c.company.length > 150) e.company = 'Company name is too long.';
  if (!c.phone) e.phone = 'Phone is required.';
  else if (!isValidPhone(c.phone)) e.phone = 'Phone must be a Saudi mobile number: 05 followed by 8 digits (e.g. 0551234567).';
  if (!c.email) e.email = 'Email is required.';
  else if (!isValidEmail(c.email)) e.email = 'Please enter a valid email address.';
  if (!c.city) e.city = 'City is required.';
  if (!['ar', 'en'].includes(c.preferred_language)) e.preferred_language = 'Choose Arabic or English.';
  return e;
}

router.get('/', ah(async (req, res) => {
  const q = String(req.query.q || '').trim();
  let query = db('customers as c')
    .leftJoin('bookings as b', 'b.customer_id', 'c.id')
    .groupBy('c.id', 'c.name', 'c.company', 'c.phone', 'c.email', 'c.city', 'c.created_at')
    .select('c.id', 'c.name', 'c.company', 'c.phone', 'c.email', 'c.city', 'c.created_at')
    .count({ bookings: 'b.id' })
    .orderBy('c.name');
  if (q) {
    const like = `%${q.toLowerCase()}%`;
    query = query.where((w) => w.whereRaw('lower(c.name) like ?', [like]).orWhereRaw('lower(c.company) like ?', [like]).orWhere('c.phone', 'like', `%${q}%`));
  }
  res.render('customers/index', { title: 'Customers', customers: await query, q });
}));

router.get('/new', (req, res) => {
  res.render('customers/form', { title: 'New customer', c: { city: 'Riyadh', preferred_language: 'ar' }, errors: {}, action: '/customers' });
});

router.post('/', ah(async (req, res) => {
  const c = readCustomer(req.body);
  const errors = validateCustomer(c);
  if (Object.keys(errors).length) return res.status(422).render('customers/form', { title: 'New customer', c, errors, action: '/customers' });
  const row = { ...c, company: c.company || null, created_at: nowStamp() };
  const id = await insertId(db, 'customers', row);
  req.flash('success', L('Customer "{name}" added.', { name: c.name }));
  return res.redirect(req.body.return_to === 'booking' ? `/bookings/new?customer_id=${id}` : `/customers/${id}`);
}));

router.get('/:id', ah(async (req, res, next) => {
  const c = await db('customers').where({ id: Number(req.params.id) }).first();
  if (!c) return next();
  const bookings = await db('bookings as b').leftJoin('invoices as i', 'i.booking_id', 'b.id')
    .where('b.customer_id', c.id).select('b.*', 'i.total', 'i.payment_status').orderBy('b.start_date', 'desc');
  const notifications = await db('notifications').where({ customer_id: c.id }).orderBy('id', 'desc').limit(10);
  return res.render('customers/show', { title: c.name, c, bookings, notifications });
}));

router.get('/:id/edit', ah(async (req, res, next) => {
  const c = await db('customers').where({ id: Number(req.params.id) }).first();
  if (!c) return next();
  return res.render('customers/form', { title: 'Edit customer', c, errors: {}, action: `/customers/${c.id}` });
}));

router.post('/:id', ah(async (req, res, next) => {
  const existing = await db('customers').where({ id: Number(req.params.id) }).first();
  if (!existing) return next();
  const c = readCustomer(req.body);
  const errors = validateCustomer(c);
  if (Object.keys(errors).length) return res.status(422).render('customers/form', { title: 'Edit customer', c: { ...c, id: existing.id }, errors, action: `/customers/${existing.id}` });
  await db('customers').where({ id: existing.id }).update({ ...c, company: c.company || null });
  req.flash('success', 'Customer updated.');
  return res.redirect(`/customers/${existing.id}`);
}));

module.exports = router;
