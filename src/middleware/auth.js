// Login + role checks. Menu items are hidden in the views AND every route is protected here (403).

function requireLogin(req, res, next) {
  if (!req.session.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  return next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).render('403', { title: 'Access denied' });
    }
    return next();
  };
}

const managerOnly = requireRole('manager');

// Wrap async route handlers so errors reach the error handler (Express 4).
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { requireLogin, requireRole, managerOnly, ah };
