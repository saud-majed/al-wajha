// Bilingual UI (English / Arabic).
// - Plain strings are looked up in the Arabic dictionary by their English text.
// - Messages with values use L('Template with {name}', { name }) so they can be
//   translated later, at display time, in the reader's language.
// - A param can itself be L(...) (translated), { money: n } (formatted per language)
//   or { en, ar } (a bilingual value such as an equipment name).
const ar = require('./ar');

const LANGS = ['en', 'ar'];

function L(t, p = {}) {
  return { t, p };
}

function formatMoney(n, lang, digits = 2) {
  const v = Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return lang === 'ar' ? `${v} ر.س` : `SAR ${v}`;
}

// Equipment (or any row with name / name_ar) in the reader's language.
function localName(row, lang) {
  if (!row) return '';
  return lang === 'ar' && row.name_ar ? row.name_ar : row.name;
}

function translate(lang, x, params) {
  if (x === null || x === undefined) return '';
  if (Array.isArray(x)) return x.map((v) => translate(lang, v)).join(' ');
  if (typeof x === 'object' && 't' in x) return translate(lang, x.t, x.p);
  const s = String(x);
  const tpl = lang === 'ar' && Object.prototype.hasOwnProperty.call(ar, s) ? ar[s] : s;
  if (!params) return tpl;
  return tpl.replace(/\{(\w+)\}/g, (m, k) => {
    const v = params[k];
    if (v === undefined || v === null) return m;
    if (typeof v === 'object' && 'money' in v) return formatMoney(v.money, lang);
    if (typeof v === 'object' && 'en' in v) return (lang === 'ar' && v.ar) ? v.ar : v.en; // bilingual value, e.g. equipment name
    if (typeof v === 'object') return translate(lang, v);
    return String(v);
  });
}

const en = (x) => translate('en', x);

module.exports = { LANGS, L, translate, en, formatMoney, localName };
