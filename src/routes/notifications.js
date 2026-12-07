const express = require('express');
const db = require('../db');
const { ah } = require('../middleware/auth');
const { waLink } = require('../utils/phone');
const { nowStamp } = require('../utils/dates');

const router = express.Router();

router.get('/', ah(async (req, res) => {
  const status = ['Queued', 'Sent'].includes(req.query.status) ? req.query.status : '';
  let q = db('notifications as n')
    .join('customers as c', 'c.id', 'n.customer_id')
    .select('n.*', 'c.name as customer_name', 'c.phone')
    .orderBy('n.id', 'desc')
    .limit(200);
  if (status) q = q.where('n.status', status);
  res.render('notifications/index', { title: 'Notifications', notifications: await q, status });
}));

// "Send via WhatsApp": mark as Sent, then open wa.me with the message pre-filled (new tab).
router.post('/:id/send', ah(async (req, res, next) => {
  const n = await db('notifications as n').join('customers as c', 'c.id', 'n.customer_id')
    .where('n.id', Number(req.params.id)).select('n.*', 'c.phone').first();
  if (!n) return next();
  if (n.status !== 'Sent') await db('notifications').where({ id: n.id }).update({ status: 'Sent', sent_at: nowStamp() });
  return res.redirect(waLink(n.phone, n.message));
}));

module.exports = router;
