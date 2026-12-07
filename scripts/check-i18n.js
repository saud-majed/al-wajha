// Lists UI strings that have no Arabic translation yet.  Usage: node scripts/check-i18n.js
// Scans views for t('...') and source files for L('...') plus common message patterns.
const fs = require('fs');
const path = require('path');
const ar = require('../src/i18n/ar');

const root = path.join(__dirname, '..');
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { if (!['node_modules', '.git', 'data', 'i18n'].includes(f.name)) walk(p); } else if (/\.(ejs|js)$/.test(f.name)) files.push(p);
  }
}(path.join(root, 'views')));
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) { if (f.name !== 'i18n') walk(p); } else if (f.name.endsWith('.js')) files.push(p);
  }
}(path.join(root, 'src')));

const patterns = [
  /\bt\(\s*'((?:[^'\\]|\\.)+)'/g,
  /\bt\(\s*"((?:[^"\\]|\\.)+)"/g,
  /\bL\(\s*'((?:[^'\\]|\\.)+)'/g,
  /errors\.\w+\s*=\s*'((?:[^'\\]|\\.)+)'/g,
  /req\.flash\('\w+',\s*'((?:[^'\\]|\\.)+)'\)/g,
  /\btitle:\s*'((?:[^'\\]|\\.)+)'/g,
  /\berror:\s*'((?:[^'\\]|\\.)+)'/g,
  /rangeError\s*=\s*'((?:[^'\\]|\\.)+)'/g,
  /reasons\.push\('((?:[^'\\]|\\.)+)'\)/g,
  /\['\/[a-z]+',\s*'([^']+)'/g, // sidebar links
  /label:\s*'([^']+)'/g,
  /field\('\w+',\s*'([^']+)'/g,
  /\['\w+',\s*'([^']+)',\s*'(?:text|password)'\]/g,
  /\be\.\w+\s*=\s*'((?:[^'\\]|\\.)+)'/g,
  /\]\s*=\s*'([A-Z](?:[^'\\]|\\.)+)'/g,
  /ChainError\('((?:[^'\\]|\\.)+)'\)/g,
  /Error\(\{\s*\w+:\s*'((?:[^'\\]|\\.)+)'/g,
  /\{\s*items:\s*'((?:[^'\\]|\\.)+)'/g,
  /\),\s*\n?\s*'([A-Z](?:[^'\\]|\\.)+)'\)\);/g,
];
const keys = new Set();
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const re of patterns) for (const m of src.matchAll(re)) keys.add(m[1].replace(/\\'/g, "'"));
}
// Enumerations stored in the database / constants.
const chain = require('../src/services/chain');
['Confirmed', 'Out', 'Returned', 'Closed', 'Cancelled', 'Unpaid', 'Partially paid', 'Paid', 'Held', 'Refunded', 'Deducted', 'Pending', 'Done', 'Queued', 'Sent',
  'manager', 'staff', 'guest', 'WhatsApp', 'Deposit deduction', 'Riyadh', 'Al-Kharj', 'Diriyah',
  'Seating', 'Tables', 'Tents & Shade', 'Screens & AV', 'Sound', 'Lighting', 'Staging', 'Climate', 'Other',
  ...chain.EVENT_TYPES, ...chain.PAYMENT_METHODS, chain.TASK_DELIVERY, chain.TASK_PICKUP].forEach((k) => keys.add(k));

const missing = [...keys].filter((k) => !Object.prototype.hasOwnProperty.call(ar, k));
const unused = Object.keys(ar).filter((k) => !keys.has(k));
console.log(`${keys.size} keys found, ${missing.length} missing Arabic, ${unused.length} unused in dictionary.`);
if (process.argv.includes('--dump')) console.log(JSON.stringify([...keys].sort(), null, 1));
else for (const k of missing.sort()) console.log('  MISSING:', JSON.stringify(k));
if (process.argv.includes('--unused')) for (const k of unused) console.log('  UNUSED:', JSON.stringify(k));
process.exitCode = missing.length ? 1 : 0;
