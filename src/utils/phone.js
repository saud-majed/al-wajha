// Saudi mobile numbers: stored as 05XXXXXXXX, converted to 9665XXXXXXXX for WhatsApp.
const PHONE_RE = /^05\d{8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function isValidPhone(p) {
  return PHONE_RE.test(String(p || '').trim());
}

function isValidEmail(e) {
  return EMAIL_RE.test(String(e || '').trim());
}

function toInternational(phone) {
  return '966' + String(phone).trim().slice(1); // 0501234567 -> 966501234567
}

function waLink(phone, message) {
  return `https://wa.me/${toInternational(phone)}?text=${encodeURIComponent(message)}`;
}

// Text form for CSV so Excel does not drop the leading digits.
function displayIntl(phone) {
  const p = String(phone || '');
  if (!isValidPhone(p)) return p;
  return `+966 ${p.slice(1, 3)} ${p.slice(3, 6)} ${p.slice(6)}`;
}

module.exports = { isValidPhone, isValidEmail, toInternational, waLink, displayIntl };
