// Evidence screenshots for the report + browser-only checks (auto refresh, KPI tiles at 1280/1440 px).
//
//   npm run reset && npm start          (fresh demo data, app running)
//   npm run screenshots                 (or: node scripts/screenshots.js [baseUrl])
//
// Uses Playwright with the Microsoft Edge or Chrome already installed on the machine
// (set PW_CHANNEL=chromium after `npx playwright install chromium` to use Playwright's own browser).
// Saves PNGs and ui-checks.json into evidence/. The script only reads data and previews prices;
// the one booking it confirms is the "booking detail after the chain" shot.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const BASE = process.argv[2] || process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const OUT = path.join(__dirname, '..', 'evidence');
const CHANNEL = process.env.PW_CHANNEL || 'msedge';
fs.mkdirSync(OUT, { recursive: true });
const checks = [];
const check = (ok, label) => { checks.push({ ok: Boolean(ok), label }); console.log(`${ok ? '✔' : '✘'} ${label}`); };

async function launch() {
  for (const channel of [CHANNEL, 'chrome', undefined]) {
    try { return await chromium.launch({ channel: channel === 'chromium' ? undefined : channel }); } catch (e) { /* try the next browser */ }
  }
  throw new Error('No browser found: install Edge/Chrome or run `npx playwright install chromium`.');
}

async function login(browser, username, password, { lang = 'en', width = 1440 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addCookies([{ name: 'lang', value: lang, url: BASE }]);
  const page = await ctx.newPage();
  await page.goto(BASE + '/login');
  await page.fill('#username', username);
  await page.fill('#password', password);
  await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
  return page;
}

const shot = async (page, name, full = true) => {
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, name), fullPage: full });
  console.log('saved evidence/' + name);
};

(async () => {
  const browser = await launch();
  try {
    // 01 login
    const anon = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await anon.goto(BASE + '/login');
    await shot(anon, '01-login.png', false);

    const m = await login(browser, 'instructor', 'Instructor@354');

    // 02 dashboard + KPI fit at 1280 and 1440
    for (const width of [1440, 1280]) {
      for (const lang of ['en', 'ar']) {
        await m.context().addCookies([{ name: 'lang', value: lang, url: BASE }]);
        await m.setViewportSize({ width, height: 900 });
        await m.goto(BASE + '/dashboard');
        await m.evaluate(() => document.fonts.ready);
        await m.waitForTimeout(150);
        const tiles = await m.$$eval('.kpi .value', (els) => els.map((el) => {
          const lh = parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2;
          return { text: el.textContent.trim(), lines: Math.round(el.getBoundingClientRect().height / lh), overflow: el.scrollWidth > el.clientWidth + 1, font: getComputedStyle(el).fontSize };
        }));
        const money = tiles.filter((t) => /SAR|ر\.س/.test(t.text));
        check(tiles.every((t) => t.lines === 1 && !t.overflow) && money.every((t) => !/\.\d\d/.test(t.text)),
          `KPI tiles ${width}px ${lang.toUpperCase()}: one line, no overflow, no halalas (${money.map((t) => `${t.text} @${t.font}`).join(' · ')})`);
        if (width === 1440 && lang === 'en') await shot(m, '02-manager-dashboard.png');
        if (width === 1440 && lang === 'ar') await shot(m, '02b-manager-dashboard-ar.png');
        if (width === 1280 && lang === 'en') await shot(m, '02c-dashboard-1280.png', false);
      }
    }
    await m.context().addCookies([{ name: 'lang', value: 'en', url: BASE }]);
    await m.setViewportSize({ width: 1440, height: 900 });

    // 03 new booking form: auto refresh on date change
    await m.goto(BASE + '/bookings/new');
    await m.selectOption('#customer_id', { index: 2 });
    await m.selectOption('#event_type', 'Wedding');
    await m.fill('#event_location', 'Al-Yasmin Hall, Al-Malqa, Riyadh');
    await m.fill('input[name="items[e1]"]', '50');
    await m.fill('input[name="items[e4]"]', '5');
    const d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA', { timeZone: process.env.APP_TIMEZONE || 'Asia/Riyadh' }); };
    // Set a date the way a date picker does: new value + one "change" event. No button is pressed.
    const setDate = (sel, v) => m.$eval(sel, (el, val) => { el.value = val; el.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    await Promise.all([m.waitForNavigation(), setDate('#end_date', d(21))]);
    await Promise.all([m.waitForNavigation(), setDate('#start_date', d(20))]);
    const quote = await m.textContent('.quote').catch(() => '');
    check(/SAR 1,550\.00/.test(quote) && /SAR 470\.00/.test(quote) && (await m.inputValue('#start_date')) === d(20),
      'New booking: changing the dates refreshed availability and price automatically (subtotal SAR 1,550.00, deposit SAR 470.00) with no button click');
    check((await m.inputValue('input[name="items[e1]"]')) === '50', 'New booking: quantities kept after the automatic refresh');
    await shot(m, '03-new-booking-form.png');

    // 04 booking detail after the chain
    await Promise.all([m.waitForNavigation(), m.click('button[value=confirm]')]);
    const bookingUrl = m.url();
    await shot(m, '04-booking-detail-after-chain.png');

    // 05 invoice with a payment (BK-0012 has a part payment in the seed)
    await m.goto(BASE + '/invoices/12');
    await shot(m, '05-invoice-with-payment.png');

    // 06-09 logistics, notifications, equipment, exports
    await m.goto(BASE + '/logistics');
    await shot(m, '06-logistics.png');
    await m.goto(BASE + '/notifications');
    await shot(m, '07-notifications.png');
    await m.goto(BASE + '/equipment');
    await shot(m, '08-equipment.png');
    await m.context().addCookies([{ name: 'lang', value: 'ar', url: BASE }]);
    await m.goto(BASE + '/equipment');
    await shot(m, '08b-equipment-ar.png');
    await m.context().addCookies([{ name: 'lang', value: 'en', url: BASE }]);
    await m.goto(BASE + '/exports');
    await shot(m, '09-csv-export-page.png');

    // 10 staff view of the same booking, 11 staff 403
    const s = await login(browser, 'staff', 'Staff@354');
    await s.goto(bookingUrl);
    const staffText = await s.textContent('main');
    check(/Invoice created/.test(staffText) && !/SAR \d|ر\.س/.test(staffText), 'Staff booking page: "Invoice created" + status, no amounts');
    await shot(s, '10-staff-booking-view.png');
    const r = await s.goto(BASE + '/invoices');
    check(r.status() === 403, `Staff opening /invoices → HTTP ${r.status()}`);
    await shot(s, '11-staff-403.png', false);
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(OUT, 'ui-checks.json'), JSON.stringify({ base: BASE, checks }, null, 2));
  console.log(`\n${checks.filter((c) => c.ok).length}/${checks.length} browser checks passed`);
  process.exitCode = checks.every((c) => c.ok) ? 0 : 1;
})().catch((e) => { console.error(e); process.exit(1); });
