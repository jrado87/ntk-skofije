// Prebere liga.si, ntk-skofije.si in ntzs.si z nevidnim brskalnikom (Playwright)
// in zapiše data/*.json. Če kateri vir ne uspe, ostane prejšnja datoteka.
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { extractLiga, extractKlubObjave, extractNtzs } = require('./extractors.cjs');

const LIGA_URL = process.env.LIGA_URL || 'https://www.liga.si/Htmls/League.html?accessType=eyJBRE1JTiI6W10sIlNIT1dPTkxZQUNUSVZFIjowLCJVSUQiOlsxNjZdfQ';
const KLUB_URL = process.env.KLUB_URL || 'https://www.ntk-skofije.si/objave/';
const TOP12_URL = process.env.TOP12_URL || 'https://www.ntk-skofije.si/top12/';
const NTZS_URL = process.env.NTZS_URL || 'https://ntzs.si/rekreativni-veteranski-namizni-tenis/';
const DATA = process.env.DATA_DIR ? new URL(`file://${process.env.DATA_DIR.replace(/\/?$/, '/')}`) : new URL('../data/', import.meta.url);

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const pad = n => String(n).padStart(2, '0');

async function readJson(name, fallback) {
  try { return JSON.parse(await readFile(new URL(name, DATA), 'utf8')); } catch { return fallback; }
}
async function writeJson(name, obj) {
  await writeFile(new URL(name, DATA), JSON.stringify(obj, null, 1) + '\n');
}

// Klik na element, katerega lastno besedilo je točno `label` (npr. "Tekme").
async function clickExact(page, label) {
  return page.evaluate(label => {
    const els = [...document.querySelectorAll('body *')].filter(e =>
      e.childElementCount === 0 && e.textContent.trim() === label && e.offsetParent !== null);
    if (!els.length) return false;
    els[0].click();
    return true;
  }, label);
}

async function scrapeLiga(page) {
  await page.goto(LIGA_URL, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForFunction(() => /Lestvica \(ekipe\)[\s\S]*\d+ : \d+ : \d+/.test(document.body.innerText), null, { timeout: 30000 });
  for (const [label, test] of [
    ['Tekme', () => /\nob \d{1,2}:\d{2}/.test(document.body.innerText)],
    ['Lestvica (igralci)', () => /Lestvica \(igralci\)\s*\n\s*Igralec/.test(document.body.innerText)]
  ]) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (await page.evaluate(test)) break;
      await clickExact(page, label);
      try { await page.waitForFunction(test, null, { timeout: 10000 }); break; } catch { log(`  ${label}: ponavljam klik`); }
    }
  }
  const raw = await page.evaluate(`(${extractLiga})()`);

  // sezona: od avgusta naprej
  const now = new Date();
  const startYear = now.getMonth() + 1 >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  raw.matches.forEach(m => {
    const y = m.month >= 7 ? startYear : startYear + 1;
    m.date = `${y}-${pad(m.month)}-${pad(m.day)}T${m.time.length === 4 ? '0' + m.time : m.time}`;
    m.bye = /^Ni Ekipe$/i.test(m.home) || /^Ni Ekipe$/i.test(m.away);
    delete m.day; delete m.month; delete m.year;
  });
  if (raw.standings.length < 4 || raw.matches.length < 4) throw new Error(`premalo podatkov (ekipe ${raw.standings.length}, tekme ${raw.matches.length})`);
  return { source: 'https://www.liga.si/pntl.html', season: `${startYear}/${startYear + 1}`, ...raw };
}

async function scrapeKlub(page) {
  await page.goto(KLUB_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const posts = await page.evaluate(`(${extractKlubObjave})()`);
  if (!posts.length) throw new Error('ni objav');
  let top12 = null;
  try {
    await page.goto(TOP12_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    top12 = await page.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')].map(i => i.currentSrc || i.src);
      const lest = imgs.find(s => /lestvica/i.test(s));
      const podij = imgs.find(s => /podij/i.test(s));
      // poskusi dobiti polno velikost (brez /medium/)
      const full = s => s && s.replace('/medium/', '/');
      return { image: full(lest) || null, podium: full(podij) || null };
    });
  } catch (e) { log('  Top12 ni uspel:', e.message); }
  return { source: KLUB_URL, posts, top12 };
}

async function scrapeNtzs(page) {
  await page.goto(NTZS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const seasons = await page.evaluate(`(${extractNtzs})()`);
  if (!seasons.length || !seasons[0].events.length) throw new Error('ni koledarja');
  return { source: NTZS_URL, seasons: seasons.filter(s => s.events.length).slice(0, 2) };
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ locale: 'sl-SI', userAgent: 'Mozilla/5.0 (NTK Skofije app updater; +https://github.com)' });
await mkdir(DATA, { recursive: true });
const meta = await readJson('meta.json', {});
meta.sources = meta.sources || {};
let failed = 0;

for (const [name, fn] of [['liga', scrapeLiga], ['klub', scrapeKlub], ['ntzs', scrapeNtzs]]) {
  try {
    log(`Berem ${name} …`);
    const data = await fn(page);
    const old = await readJson(`${name}.json`, null);
    const changed = JSON.stringify(old) !== JSON.stringify(data);
    if (changed) await writeJson(`${name}.json`, data);
    meta.sources[name] = { ok: true, checkedAt: new Date().toISOString(), ...(changed ? { changedAt: new Date().toISOString() } : { changedAt: meta.sources[name]?.changedAt }) };
    log(`  ${name}: ${changed ? 'posodobljeno' : 'brez sprememb'}`);
  } catch (e) {
    failed++;
    meta.sources[name] = { ...(meta.sources[name] || {}), ok: false, error: String(e.message || e).slice(0, 200), checkedAt: new Date().toISOString() };
    log(`  ${name}: NAPAKA – ${e.message}`);
  }
}
await browser.close();
meta.updatedAt = new Date().toISOString();
await writeJson('meta.json', meta);
if (failed === 3) process.exit(1);
