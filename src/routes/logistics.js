const express = require('express');
const db = require('../db');
const { ah } = require('../middleware/auth');
const chain = require('../services/chain');

const router = express.Router();
const TASK_STATUSES = ['Pending', 'Done', 'Cancelled'];

router.get('/', ah(async (req, res) => {
  const status = req.query.status === 'all' ? '' : (TASK_STATUSES.includes(req.query.status) ? req.query.status : 'Pending');
  let q = db('logistics_tasks as t')
    .join('bookings as b', 'b.id', 't.booking_id')
    .join('customers as c', 'c.id', 'b.customer_id')
    .select('t.*', 'b.event_location', 'b.status as booking_status', 'c.name as customer_name', 'c.phone')
    .orderBy([{ column: 't.scheduled_date', order: status === 'Pending' ? 'asc' : 'desc' }, { column: 't.id' }]);
  if (status) q = q.where('t.status', status);
  const staff = await activeStaff();
  res.render('logistics/index', { title: 'Logistics', tasks: await q, status, statuses: TASK_STATUSES, staff });
}));

// Tasks can only be assigned to active user accounts (dropdown in the view, re-checked here).
function activeStaff() {
  return db('users').where({ active: true }).select('id', 'full_name', 'role').orderBy('full_name');
}

router.post('/:id/assign', ah(async (req, res, next) => {
  const task = await db('logistics_tasks').where({ id: Number(req.params.id) }).first();
  if (!task) return next();
  const name = String(req.body.assigned_staff || '').trim();
  if (name && !(await activeStaff()).some((u) => u.full_name === name)) {
    req.flash('error', 'Choose a staff member from the list of active users.');
  } else {
    await db('logistics_tasks').where({ id: task.id }).update({ assigned_staff: name || null });
    req.flash('success', 'Task assignment saved.');
  }
  res.redirect(req.get('Referer') && req.get('Referer').includes('/logistics') ? req.get('Referer') : '/logistics');
}));

// Completing a Delivery task = the equipment is out -> runs the same "Mark out" chain.
router.post('/:id/done', ah(async (req, res, next) => {
  const task = await db('logistics_tasks').where({ id: Number(req.params.id) }).first();
  if (!task) return next();
  if (task.type === chain.TASK_PICKUP) {
    req.flash('error', 'Pickup tasks are completed by marking the booking Returned (so the damage check and deposit are handled).');
    return res.redirect(`/bookings/${task.booking_id}#return`);
  }
  try {
    await chain.markOut(db, task.booking_id);
    req.flash('success', 'Delivery done: booking is now Out and the customer notification was queued.');
  } catch (err) {
    if (err instanceof chain.ChainError) req.flash('error', err.l || err.message);
    else throw err;
  }
  return res.redirect('/logistics');
}));

module.exports = router;
