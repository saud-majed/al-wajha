const express = require('express');
const db = require('../db');
const { managerOnly, ah } = require('../middleware/auth');
const { getDashboard } = require('../services/dashboard');

const router = express.Router();

router.get('/', managerOnly, ah(async (req, res) => {
  const range = req.query.range === '12' ? 12 : 6;
  const data = await getDashboard(db, { range });
  res.render('dashboard', { title: 'Dashboard', d: data });
}));

module.exports = router;
