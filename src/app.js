require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const db = require('./db');
const KnexSessionStore = require('./sessionStore');
const format = require('./utils/format');
const { waLink } = require('./utils/phone');
const { requireLogin } = require('./middleware/auth');
const { icon } = require('./utils/icons');
const { LANGS, translate, formatMoney, localName } = require('./i18n');

function createApp() {
  const app = express();
  const onReplit = Boolean(process.env.REPL_ID);

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, '..', 'views'));
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // SESSION_SECRET comes from the environment (Replit Secrets). The built-in fallback is for local development only:
  // a deployed app (NODE_ENV=production or a Replit deployment) refuses to start without a real secret.
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.REPLIT_DEPLOYMENT);
  if (!process.env.SESSION_SECRET) {
    if (isProduction) throw new Error('SESSION_SECRET is not set. Add it in Replit Secrets (Tools > Secrets) and redeploy.');
    console.warn('[warn] SESSION_SECRET is not set - using an insecure development secret (local only).');
  }
  app.use(session({
    name: 'alwajha.sid',
    secret: process.env.SESSION_SECRET || 'dev-only-insecure-secret',
    resave: false,
    saveUninitialized: false,
    store: new KnexSessionStore(db),
    cookie: {
      httpOnly: true,
      // Replit's preview shows the app inside an iframe, which needs SameSite=None + Secure.
      sameSite: process.env.COOKIE_SAMESITE || (onReplit ? 'none' : 'lax'),
      secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : onReplit,
      maxAge: 8 * 60 * 60 * 1000,
    },
  }));

  Object.assign(app.locals, format, { waLink, icon });

  const cookieOpts = {
    maxAge: 365 * 24 * 60 * 60 * 1000,
    sameSite: process.env.COOKIE_SAMESITE || (onReplit ? 'none' : 'lax'),
    secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : onReplit,
  };

  // Language (English / Arabic) from the "lang" cookie; Arabic switches the layout to right-to-left.
  app.use((req, res, next) => {
    const m = (req.headers.cookie || '').match(/(?:^|;\s*)lang=(en|ar)(?:;|$)/);
    const lang = m ? m[1] : 'en';
    req.lang = lang;
    res.locals.lang = lang;
    res.locals.dir = lang === 'ar' ? 'rtl' : 'ltr';
    res.locals.t = (x, p) => translate(lang, x, p);
    res.locals.money = (n) => formatMoney(n, lang);
    res.locals.moneyKpi = (n) => formatMoney(Math.round(Number(n) || 0), lang, 0); // KPI tiles: no halalas
    res.locals.eqName = (row) => localName(row, lang); // equipment name in the reader's language
    res.locals.fmtDate = (d) => format.fmtDate(d, lang);
    res.locals.fmtDateTime = (d) => format.fmtDateTime(d, lang);
    res.locals.monthName = (mm) => format.monthName(mm, lang);
    res.locals.badge = (s) => format.badge(s, lang);
    next();
  });

  app.get('/lang/:code', (req, res) => {
    const code = LANGS.includes(req.params.code) ? req.params.code : 'en';
    res.cookie('lang', code, cookieOpts);
    let back = '/';
    try {
      const ref = new URL(req.get('Referer') || '', `${req.protocol}://${req.get('host')}`);
      if (ref.host === req.get('host') && !ref.pathname.startsWith('/lang/')) back = ref.pathname + ref.search;
    } catch (e) { /* keep "/" */ }
    res.redirect(back);
  });

  app.use((req, res, next) => {
    res.locals.currentUser = req.session.user || null;
    res.locals.isManager = Boolean(req.session.user && req.session.user.role === 'manager');
    res.locals.flash = req.session.flash || null;
    delete req.session.flash;
    res.locals.path = req.path;
    res.locals.title = 'Al-Wajha Event Rentals';
    req.flash = (type, msg) => { req.session.flash = { type, msg }; };
    next();
  });

  app.get('/health', (req, res) => res.json({ ok: true }));
  app.use(require('./routes/auth'));

  app.use(requireLogin);
  app.get('/', (req, res) => res.redirect(req.session.user.role === 'manager' ? '/dashboard' : '/bookings'));
  app.use('/dashboard', require('./routes/dashboard'));
  app.use('/customers', require('./routes/customers'));
  app.use('/equipment', require('./routes/equipment'));
  app.use('/bookings', require('./routes/bookings'));
  app.use('/invoices', require('./routes/invoices'));
  app.use('/logistics', require('./routes/logistics'));
  app.use('/notifications', require('./routes/notifications'));
  app.use('/exports', require('./routes/exports'));
  app.use('/users', require('./routes/users'));

  app.use((req, res) => res.status(404).render('404', { title: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).render('error', { title: 'Error', message: err.l || err.message || 'Unexpected error' });
  });

  return app;
}

module.exports = { createApp };
