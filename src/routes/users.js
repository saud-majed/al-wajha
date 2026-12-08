const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../db');
const { ah, managerOnly } = require('../middleware/auth');
const { insertId } = require('../services/chain');
const { nowStamp } = require('../utils/dates');
const { L } = require('../i18n');

const router = express.Router();
router.use(managerOnly);

async function render(res, status, values = {}, errors = {}) {
  const users = (await db('users').select('id', 'username', 'full_name', 'role', 'active', 'created_at').orderBy('id'))
    .map((u) => ({ ...u, active: Boolean(u.active) }));
  res.status(status).render('users/index', { title: 'Users', users, values, errors });
}

router.get('/', ah(async (req, res) => render(res, 200)));

router.post('/', ah(async (req, res) => {
  const v = {
    username: String(req.body.username || '').trim().toLowerCase(),
    full_name: String(req.body.full_name || '').trim(),
    role: String(req.body.role || ''),
  };
  const password = String(req.body.password || '');
  const errors = {};
  if (!/^[a-z0-9._-]{3,30}$/.test(v.username)) errors.username = 'Username: 3-30 characters, letters, numbers, dot, dash or underscore.';
  else if (await db('users').whereRaw('lower(username) = ?', [v.username]).first()) errors.username = 'This username is already taken.';
  if (!v.full_name) errors.full_name = 'Full name is required.';
  if (!['manager', 'staff'].includes(v.role)) errors.role = 'Choose a role.';
  if (password.length < 8) errors.password = 'Password must be at least 8 characters.';
  if (Object.keys(errors).length) return render(res, 422, v, errors);
  await insertId(db, 'users', { ...v, password_hash: await bcrypt.hash(password, 10), created_at: nowStamp() });
  req.flash('success', L('User "{user}" ({role}) created.', { user: v.username, role: L(v.role) }));
  return res.redirect('/users');
}));

// Activate / deactivate an account. Inactive users cannot sign in and are not offered for logistics tasks.
router.post('/:id/toggle', ah(async (req, res, next) => {
  const u = await db('users').where({ id: Number(req.params.id) }).first();
  if (!u) return next();
  if (u.id === req.session.user.id) {
    req.flash('error', 'You cannot deactivate your own account.');
  } else {
    await db('users').where({ id: u.id }).update({ active: !u.active });
    req.flash('success', u.active ? L('User "{user}" deactivated.', { user: u.username }) : L('User "{user}" activated.', { user: u.username }));
  }
  return res.redirect('/users');
}));

module.exports = router;
