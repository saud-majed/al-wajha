const express = require('express');
const db = require('../db');
const { ah, managerOnly } = require('../middleware/auth');
const chain = require('../services/chain');

const router = express.Router();
router.use(managerOnly); // the whole billing module is manager-only

const PAY_STATUSES = ['Unpaid', 'Partially paid', 'Paid'];

router.get('/', ah(async (req, res) => {
  const status = PAY_STATUSES.includes(req.query.status) ? req.query.status : '';
  let q = db('invoices as i')
    .join('bookings as b', 'b.id', 'i.booking_id')
    .join('customers as c', 'c.id', 'b.customer_id')
    .select('i.*', 'b.status as booking_status', 'b.start_date', 'c.name as customer_name', 'c.id as customer_id')
    .orderBy('i.id', 'desc');
  if (status) q = q.where('i.payment_status', status);
  const invoices = await q;
  const totals = invoices.filter((i) => i.booking_status !== 'Cancelled').reduce((t, i) => ({
    total: t.total + Number(i.total), paid: t.paid + Number(i.amount_paid),
  }), { total: 0, paid: 0 });
  res.render('invoices/index', { title: 'Invoices', invoices, status, statuses: PAY_STATUSES, totals });
}));

router.get('/:id', ah(async (req, res, next) => {
  const invoice = await db('invoices as i')
    .join('bookings as b', 'b.id', 'i.booking_id')
    .join('customers as c', 'c.id', 'b.customer_id')
    .where('i.id', Number(req.params.id))
    .select('i.*', 'b.status as booking_status', 'b.start_date', 'b.end_date', 'b.event_type', 'b.event_location',
      'c.id as customer_id', 'c.name as customer_name', 'c.company', 'c.phone', 'c.email', 'c.city')
    .first();
  if (!invoice) return next();
  const items = await db('booking_items as bi').join('equipment as e', 'e.id', 'bi.equipment_id')
    .where('bi.booking_id', invoice.booking_id).select('bi.*', 'e.name', 'e.name_ar').orderBy('bi.id');
  const payments = await db('payments').where({ invoice_id: invoice.id }).orderBy('id');
  return res.render('invoices/show', {
    title: 'Invoice', invoice, items, payments, methods: chain.PAYMENT_METHODS, errors: {}, values: {},
  });
}));

router.post('/:id/payments', ah(async (req, res) => {
  const id = Number(req.params.id);
  try {
    await chain.recordPayment(db, id, { amount: req.body.amount, method: req.body.method, note: req.body.note });
    req.flash('success', 'Payment recorded: invoice updated and a receipt message queued for the customer.');
  } catch (err) {
    if (err instanceof chain.ValidationError || err instanceof chain.ChainError) req.flash('error', err.l || err.message);
    else throw err;
  }
  res.redirect(req.body.return_to === 'booking' && req.body.booking_id ? `/bookings/${Number(req.body.booking_id)}` : `/invoices/${id}`);
}));

module.exports = router;
