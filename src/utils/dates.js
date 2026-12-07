// Date helpers. All business dates are plain 'YYYY-MM-DD' strings in the business time zone (Riyadh).
const TZ = process.env.APP_TIMEZONE || 'Asia/Riyadh';
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// 'YYYY-MM-DD HH:MM:SS' in business time zone ('sv-SE' locale formats exactly like that).
function nowStamp() {
  return new Date().toLocaleString('sv-SE', { timeZone: TZ, hour12: false });
}

function today() {
  return nowStamp().slice(0, 10);
}

function toUtcMs(d) {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  return new Date(toUtcMs(s)).toISOString().slice(0, 10) === s;
}

function addDays(d, n) {
  return new Date(toUtcMs(d) + n * DAY_MS).toISOString().slice(0, 10);
}

// Inclusive day count: a booking from the 10th to the 12th is 3 rental days.
function daysInclusive(start, end) {
  return Math.round((toUtcMs(end) - toUtcMs(start)) / DAY_MS) + 1;
}

function eachDay(start, end) {
  const out = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

function monthStart(d = today()) {
  return d.slice(0, 8) + '01';
}

function monthEnd(d = today()) {
  const [y, m] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

module.exports = { TZ, nowStamp, today, isValidDate, addDays, daysInclusive, eachDay, monthStart, monthEnd };
