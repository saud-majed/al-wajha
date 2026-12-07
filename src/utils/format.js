// Formatting and small shared helpers (used by services, routes and EJS views).

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function money(n) {
  const v = Number(n || 0);
  return 'SAR ' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Plain number for CSV files (Excel can sum it).
function num2(n) {
  return round2(n || 0).toFixed(2);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtDate(d) {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, day] = s.split('-');
  if (!y || !m || !day) return s;
  return `${day} ${MONTHS[Number(m) - 1]} ${y}`;
}

function fmtDateTime(ts) {
  if (!ts) return '';
  const s = String(ts).replace('T', ' ');
  return `${fmtDate(s.slice(0, 10))} ${s.slice(11, 16)}`;
}

function bookingNo(id) {
  return 'BK-' + String(id).padStart(4, '0');
}

function invoiceNo(id) {
  return 'INV-' + String(id).padStart(4, '0');
}

function pct(n) {
  return `${(Number(n) || 0).toFixed(1)}%`;
}

function statusClass(status) {
  return 's-' + String(status || '').toLowerCase().replace(/[^a-z]+/g, '-');
}

function badge(status) {
  const safe = String(status || '').replace(/[<>&"]/g, '');
  return `<span class="badge ${statusClass(status)}">${safe}</span>`;
}

module.exports = { round2, money, num2, fmtDate, fmtDateTime, bookingNo, invoiceNo, pct, badge, statusClass };
