// WhatsApp message texts for customers, in the customer's preferred language (Arabic by default).
// Brand voice: booking number first, short sentences, exact amounts (5,865.00 ر.س / SAR 5,865.00),
// polite closing, no exclamation marks.
const { translate, formatMoney, localName } = require('../i18n');
const { fmtDate, bookingNo, invoiceNo } = require('../utils/format');

const BRAND = { ar: 'الواجهة لتأجير مستلزمات المناسبات', en: 'Al-Wajha Event Rentals' };

function langOf(customer) {
  return customer && customer.preferred_language === 'en' ? 'en' : 'ar';
}

function arDays(n) {
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${n} يومًا`;
}

function helpers(lang) {
  return {
    m: (n) => formatMoney(n, lang),
    d: (x) => fmtDate(x, lang),
    tr: (s) => translate(lang, s),
    days: (n) => (lang === 'ar' ? arDays(n) : `${n} day${n === 1 ? '' : 's'}`),
  };
}

const lineList = (lines, lang) => lines.map((l) => `${l.qty} × ${localName(l, lang)}`).join(lang === 'ar' ? '، ' : ', ');

/** Booking confirmed (chain 1). */
function confirmation(lang, v) {
  const { m, d, tr, days } = helpers(lang);
  const bk = bookingNo(v.bookingId);
  if (lang === 'ar') {
    return [
      `${bk} · تم تأكيد حجزك لدى ${BRAND.ar}.`,
      `مرحبًا ${v.customerName}،`,
      `المناسبة: ${tr(v.eventType)} في ${v.location}`,
      `التاريخ: من ${d(v.start)} إلى ${d(v.end)} (${days(v.days)})`,
      `المعدات: ${lineList(v.lines, lang)}`,
      `الفاتورة ${invoiceNo(v.invoiceId)}: الإجمالي ${m(v.total)} شامل ضريبة القيمة المضافة 15%`,
      `مبلغ التأمين المسترد: ${m(v.deposit)}`,
      `التوصيل والتركيب يوم ${d(v.start)}، والاستلام يوم ${d(v.end)}. شكرًا لثقتكم.`,
    ].join('\n');
  }
  return [
    `${bk} · Your booking with ${BRAND.en} is confirmed.`,
    `Hello ${v.customerName},`,
    `Event: ${v.eventType} at ${v.location}`,
    `Dates: ${d(v.start)} to ${d(v.end)} (${days(v.days)})`,
    `Items: ${lineList(v.lines, lang)}`,
    `Invoice ${invoiceNo(v.invoiceId)}: total ${m(v.total)} incl. 15% VAT`,
    `Refundable deposit: ${m(v.deposit)}`,
    `Delivery and setup on ${d(v.start)}, pickup on ${d(v.end)}. Thank you.`,
  ].join('\n');
}

/** Equipment delivered (mark out). */
function delivered(lang, v) {
  const { d } = helpers(lang);
  const bk = bookingNo(v.bookingId);
  if (lang === 'ar') return `${bk} · مرحبًا ${v.customerName}، تم توصيل المعدات وتركيبها في ${v.location}. موعد الاستلام يوم ${d(v.end)}. نتمنى لكم مناسبة سعيدة.`;
  return `${bk} · Hello ${v.customerName}, your equipment has been delivered and set up at ${v.location}. Pickup is scheduled for ${d(v.end)}. We wish you a successful event.`;
}

/** Payment received. */
function payment(lang, v) {
  const { m, tr } = helpers(lang);
  const bk = bookingNo(v.bookingId);
  if (lang === 'ar') return `${bk} · مرحبًا ${v.customerName}، استلمنا دفعتك بمبلغ ${m(v.amount)} (${tr(v.method)}) للفاتورة ${invoiceNo(v.invoiceId)}. المبلغ المتبقي: ${m(v.balance)}. شكرًا لكم.`;
  return `${bk} · Hello ${v.customerName}, we received your payment of ${m(v.amount)} (${v.method}) for invoice ${invoiceNo(v.invoiceId)}. Remaining balance: ${m(v.balance)}. Thank you.`;
}

/** Equipment returned (chain 2): deposit refunded or deducted. */
function returned(lang, v) {
  const { m } = helpers(lang);
  const bk = bookingNo(v.bookingId);
  if (!v.damage) {
    if (lang === 'ar') return `${bk} · مرحبًا ${v.customerName}، تم استلام جميع المعدات بحالة جيدة. سيُعاد مبلغ التأمين كاملًا (${m(v.deposit)}). شكرًا لاختياركم ${BRAND.ar}.`;
    return `${bk} · Hello ${v.customerName}, all equipment was returned in good condition. Your deposit of ${m(v.deposit)} will be refunded in full. Thank you for choosing ${BRAND.en}.`;
  }
  if (lang === 'ar') {
    return `${bk} · مرحبًا ${v.customerName}، تم استلام المعدات. أُضيفت رسوم تلف بقيمة ${m(v.damage)}${v.note ? ` (${v.note})` : ''} إلى الفاتورة ${invoiceNo(v.invoiceId)}، وخُصم ${m(v.fromDeposit)} من مبلغ التأمين. المبلغ المسترد من التأمين: ${m(v.refund)}. المبلغ المتبقي: ${m(v.balance)}.`;
  }
  return `${bk} · Hello ${v.customerName}, your equipment has been returned. A damage charge of ${m(v.damage)}${v.note ? ` (${v.note})` : ''} was added to invoice ${invoiceNo(v.invoiceId)} and ${m(v.fromDeposit)} was deducted from your deposit. Deposit refund: ${m(v.refund)}. Remaining balance: ${m(v.balance)}.`;
}

/** Booking cancelled. */
function cancelled(lang, v) {
  const { m, d } = helpers(lang);
  const bk = bookingNo(v.bookingId);
  if (lang === 'ar') {
    return `${bk} · مرحبًا ${v.customerName}، تم إلغاء حجزك (من ${d(v.start)} إلى ${d(v.end)}) وإتاحة المعدات المحجوزة.${v.paid > 0 ? ` سيتواصل معكم فريق الحسابات بخصوص المبلغ المدفوع ${m(v.paid)}.` : ''} نسعد بخدمتكم مستقبلًا.`;
  }
  return `${bk} · Hello ${v.customerName}, your booking (${d(v.start)} to ${d(v.end)}) has been cancelled and the reserved equipment released.${v.paid > 0 ? ` Our accounts team will contact you about the ${m(v.paid)} already paid.` : ''} We hope to serve you again.`;
}

module.exports = { langOf, confirmation, delivered, payment, returned, cancelled };
