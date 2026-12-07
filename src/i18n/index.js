// Bilingual UI (English / Arabic).
// - Plain strings are looked up in the Arabic dictionary by their English text.
// - Messages with values use L('Template with {name}', { name }) so they can be
//   translated later, at display time, in the reader's language.
// - A param can itself be L(...) (translated) or { money: n } (formatted per language).
const ar = require('./ar');

const LANGS = ['en', 'ar'];

function L(t, p = {}) {
  return { t, p };
}

function formatMoney(n, lang) {
  const v = Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return lang === 'ar' ? `${v} ر.س` : `SAR ${v}`;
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
    if (typeof v === 'object') return translate(lang, v);
    return String(v);
  });
}

const en = (x) => translate('en', x);

module.exports = { LANGS, L, translate, en, formatMoney };
