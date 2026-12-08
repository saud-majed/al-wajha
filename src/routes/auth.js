const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../db');
const { ah } = require('../middleware/auth');

const router = express.Router();

function safeNext(n) {
  return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/';
}

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect('/');
  return res.render('login', { title: 'Sign in', error: null, username: '', next: safeNext(req.query.next) });
});

router.post('/login', ah(async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const next = safeNext(req.body.next);
  const user = username ? await db('users').whereRaw('lower(username) = ?', [username]).first() : null;
  const ok = user && (await bcrypt.compare(password, user.password_hash));
  if (!ok) {
    return res.status(401).render('login', { title: 'Sign in', error: 'Wrong username or password.', username, next });
  }
  if (!user.active) { // SQLite returns 0/1, PostgreSQL true/false
    return res.status(403).render('login', { title: 'Sign in', error: 'This account is deactivated. Please contact the manager.', username, next });
  }
  return req.session.regenerate((err) => {
    if (err) throw err;
    req.session.user = { id: user.id, username: user.username, full_name: user.full_name, role: user.role };
    res.redirect(next === '/' ? (user.role === 'manager' ? '/dashboard' : '/bookings') : next);
  });
}));

router.post('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

module.exports = router;
