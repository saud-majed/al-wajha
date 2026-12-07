const express = require('express');
const db = require('../db');
const { managerOnly, ah } = require('../middleware/auth');
const { getDashboard } = require('../services/dashboard');

const router = express.Router();

router.get('/', managerOnly, ah(async (req, res) => {
  const data = await getDashboard(db);
  res.render('dashboard', { title: 'Dashboard', d: data });
}));

module.exports = router;
