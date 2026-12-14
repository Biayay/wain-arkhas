// Collects every grocery product, price, offer and picture from Lulu, Panda, Danube and Tamimi
// (Danube for both Dammam and Khobar branches) and writes one file the app downloads:
//   out/catalog.json  (and catalog.json.gz)
// Run:  npm run collect            all departments
//       LIMIT=2 npm run collect    quick test: 2 departments per store
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const LIMIT = Number(process.env.LIMIT || 0);              // departments per store (0 = all)
const MAX_PER_DEPT = Number(process.env.MAX_PER_DEPT || 3000);
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const EXTRACT = await readFile(new URL('./extract.js', import.meta.url), 'utf8');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const SKIP = /appliance|digital-card|gift|nicotine|tobacco|pets?\b|floral|electronic|mobile|kitchenware|toys|stationery|clothing|samsung|air-condition|washing-machine|tv\b/i;

const stores = {
  lulu: {
    host: 'https://gcc.luluhypermarket.com', pattern: '/p/\\d+', paged: true,
    departments: async () => [
      '/en-sa/fresh-food-dairy-eggs-cheese/', '/en-sa/fresh-food-fruits-vegetables/',
      '/en-sa/Poultry,-Meat-and-Seafood/c/CPKWT214', '/en-sa/grocery-food-cupboard/',
      '/en-sa/grocery-household-cleaning-essentials/', '/en-sa/grocery-household-laundry-essentials/',
      '/en-sa/grocery-health-beauty-hair-care/', '/en-sa/grocery-health-beauty-dental-health-care/',
      '/en-sa/grocery-baby-products-baby-care/',
    ],
  },
  panda: {
    host: 'https://www.panda.sa', pattern: '^/(en|ar)/p/', paged: true,
    departments: page => links(page, '/ar', h => /^\/ar\/c\/[a-z0-9-]+-\d+$/.test(h)),
  },
  tamimi: {
    host: 'https://www.tamimimarkets.com', pattern: '^/products/',
    // department → sub-department → the full "See all" lists (/pc/N)
    departments: async page => {
      const subs = await links(page, '/', h => /^\/departments\/[^/]+\/d\/\d+(\/[^/]+\/sd\/\d+)?$/.test(h));
      const full = new Set();
      for (const sd of subs) {
        try { for (const h of await links(page, sd, h => /\/pc\/\d+$/.test(h))) full.add(h); } catch {}
      }
      return [...full];
    },
  },
  danube: {
    host: 'https://www.danube.sa', pattern: '^(/(en|ar))?/products/', branches: { dammam: 'غرناطة - الدمام', khobar: 'الخبر الشمالية' },
    // grocery departments only (Danube also sells electronics, toys, furniture…)
    departments: async () => ['fresh-fruits-vegetables', 'meat-poultry-seafood', 'dairy-eggs', 'cheese', 'deli', 'bakery-2',
      'pantry', 'baking-essentials', 'canned-food', 'sauces-dressings', 'tea-coffee', 'beverages-water', 'cereals-corn-flakes',
      'sweets-snacks', 'dates-roastery', 'frozen-food-2', 'ready-to-eat', 'organic-diet-food', 'special-dietary-needs',
      'protein-products', 'personal-care-2', 'baby-care', 'home-care-2', 'paper-disposables'].map(d => '/ar/departments/' + d),
  },
};

async function links(page, path, keep) {
  await page.goto(stores[page.__store].host + path, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(4000);
  const all = await page.$$eval('a[href]', as => as.map(a => a.getAttribute('href')));
  return [...new Set(all.map(h => h.replace(/^https?:\/\/[^/]+/, '')).filter(keep))].filter(h => !SKIP.test(h));
}

async function extract(page, pattern) {
  const js = EXTRACT.replace('__PATTERN__', pattern.replace(/\\/g, '\\\\'));
  try { return JSON.parse(await page.evaluate(js)); } catch { return { items: [], maxPage: 1 }; }
}

/** Reads one department: scrolls and presses "load more" until no new products appear. */
async function readDepartment(page, store, path) {
  const s = stores[store];
  const found = new Map();
  const add = items => { for (const p of items) if (!found.has(p.url)) found.set(p.url, p); };
  const pages = s.paged ? 40 : 1;
  for (let n = 1; n <= pages; n++) {
    const before = found.size;
    const url = s.host + path + (s.paged ? (path.includes('?') ? '&' : '?') + 'page=' + n : '');
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch { break; }
    let last = -1, still = 0, maxPage = 1;
    for (let round = 0; round < 400 && found.size < MAX_PER_DEPT; round++) {
      await sleep(round === 0 ? 2500 : 900);
      const r = await extract(page, s.pattern);
      add(r.items); maxPage = r.maxPage;
      if (found.size === last) { if (++still >= 4) break; } else { still = 0; last = found.size; }
      if (s.paged) { if (round >= 2 && still >= 1) break; continue; }
      for (let k = 0; k < 3; k++) { await page.evaluate(() => window.scrollBy(0, window.innerHeight * 3)); await sleep(500); }
      await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
        const b = [...document.querySelectorAll('button, a')].find(e => e.offsetParent &&
          /^(حمل المزيد|عرض المزيد|تحميل المزيد|المزيد|load more|show more|view more)$/i.test(e.innerText.trim()));
        if (b) b.click();
      });
    }
    if (!s.paged) break;
    // keep turning pages while new products appear (some sites show no page count)
    if (found.size === before) break;
  }
  return [...found.values()];
}

async function chooseDanubeBranch(page, name) {
  for (let t = 0; t < 3; t++) {
    try { await page.goto('https://www.danube.sa/ar/', { waitUntil: 'domcontentloaded', timeout: 60000 }); break; }
    catch (e) { if (t === 2) return false; await sleep(5000); }
  }
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    const r = await page.evaluate(name => {
      const s = [...document.querySelectorAll('select')].find(s => s.options.length > 100);
      if (!s) { const a = [...document.querySelectorAll('nav a')].find(a => /,|،/.test(a.innerText)); if (a) a.click(); return 'opening'; }
      const i = [...s.options].findIndex(o => o.text.trim() === name);
      if (i < 0) return 'no-branch';
      s.selectedIndex = i; s.dispatchEvent(new Event('change', { bubbles: true }));
      setTimeout(() => { const b = [...(s.closest('.modal') || document).querySelectorAll('button')]
        .find(b => /^(اختار|Select)$/.test(b.innerText.trim())); if (b) b.click(); }, 1200);
      return 'picked';
    }, name);
    if (r === 'picked') { await sleep(4000); return true; }
  }
  return false;
}

async function collect(browser, store, branch) {
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 390, height: 844 }, locale: 'ar-SA', isMobile: true });
  // pictures' addresses stay in the page; only their bytes, fonts and video are skipped
  // a 1×1 stand-in instead of a blocked picture, so sites keep the real picture address
  // (Panda swaps in its logo when a picture fails to load)
  await ctx.route('**/*', r => {
    const t = r.request().resourceType();
    if (t === 'image') return r.fulfill({ status: 200, contentType: 'image/gif', body: PIXEL });
    if (t === 'font' || t === 'media') return r.abort();
    return r.continue();
  });
  const page = await ctx.newPage();
  page.__store = store;
  const label = store + (branch ? '/' + branch : '');
  if (branch && !(await chooseDanubeBranch(page, stores.danube.branches[branch]))) log(label, 'could not choose branch');
  let depts = [];
  try { depts = await stores[store].departments(page); } catch (e) { log(label, 'departments failed', e.message); }
  if (LIMIT) depts = depts.slice(0, LIMIT);
  log(label, depts.length, 'departments');
  const all = new Map();
  for (const [i, d] of depts.entries()) {
    const t = Date.now();
    let items = [];
    try { items = await readDepartment(page, store, d); } catch (e) { log(label, d, 'failed', e.message.slice(0, 120)); }
    for (const p of items) all.set(p.url, { ...p, dept: d });
    log(label, `${i + 1}/${depts.length}`, d, items.length, 'items', ((Date.now() - t) / 1000).toFixed(0) + 's', 'total', all.size);
  }
  await ctx.close();
  return [...all.values()];
}

const started = Date.now();
const browser = await chromium.launch();
// Lulu is not collected here: its site blocks automated browsers, and that block is respected.
// The phone app keeps its own Lulu list, read while the father uses the app.
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;   // e.g. ONLY=panda,tamimi for a test
const OUT = process.env.OUT || 'catalog';   // OUT=tamimi writes out/tamimi.json (the Mac's Tamimi run)
const jobs = [
  ['panda'], ['tamimi'], ['danube', 'dammam'], ['danube', 'khobar'],
].filter(([s, b]) => !ONLY || ONLY.includes(s) || ONLY.includes(s + '/' + b)).map(([s, b]) => collect(browser, s, b).then(items => [s, b, items])
  .catch(e => { log(s, b || '', 'FAILED', e.message.slice(0, 160)); return [s, b, []]; }));
const results = await Promise.all(jobs);
await browser.close();

// compact form: short keys keep the download small
const pack = items => items.map(p => {
  const o = { n: p.name, p: p.price, u: p.url };
  if (p.oldPrice) o.o = p.oldPrice;
  if (p.offer) o.f = p.offer;
  if (p.image) o.i = p.image;
  if (p.outOfStock) o.x = 1;
  return o;
});
// a store that failed (or came back nearly empty) keeps its list from the previous run
let previous = { stores: {} };
try { previous = JSON.parse(await readFile(new URL(`./out/${OUT}.json`, import.meta.url), 'utf8')); } catch {}
const before = (s, b) => (b ? previous.stores?.[s]?.[b] : previous.stores?.[s]) || [];
const catalog = { v: 1, updated: new Date().toISOString(), stores: {} };
for (const [s, b, items] of results) {
  const old = before(s, b);
  let list = pack(items);
  if (list.length < old.length * 0.5) { log(s, b || '', `only ${list.length} vs ${old.length} last time: keeping last time's list`); list = old; }
  if (b) { catalog.stores[s] = catalog.stores[s] || {}; catalog.stores[s][b] = list; }
  else catalog.stores[s] = list;
}
await mkdir(new URL('./out/', import.meta.url), { recursive: true });
const json = JSON.stringify(catalog);
await writeFile(new URL(`./out/${OUT}.json`, import.meta.url), json);
await writeFile(new URL(`./out/${OUT}.json.gz`, import.meta.url), gzipSync(json));
const count = results.map(([s, b, i]) => `${s}${b ? '/' + b : ''}=${i.length}`).join(' ');
log('done in', ((Date.now() - started) / 60000).toFixed(1), 'min:', count, `| ${(json.length / 1e6).toFixed(1)} MB, gz ${(gzipSync(json).length / 1e6).toFixed(1)} MB`);
