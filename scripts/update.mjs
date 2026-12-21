// Prebere liga.si, ntk-skofije.si in ntzs.si z nevidnim brskalnikom (Playwright)
// in zapiše data/*.json. Če kateri vir ne uspe, ostane prejšnja datoteka.
import { chromium } from 'playwright';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { extractLiga, extractGame, extractKlubObjave, extractNtzs, extractRazpored } = require('./extractors.cjs');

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
  await scrapeGames(page, raw.matches);
  return { source: 'https://www.liga.si/pntl.html', season: `${startYear}/${startYear + 1}`, ...raw };
}

// Odpre vsak odigran dvoboj, ki ga še nimamo (ali se mu je izid spremenil), in prebere igre.
async function scrapeGames(page, matches) {
  const old = await readJson('dvoboji.json', { games: {} });
  const keep = {};
  const ids = new Set(matches.filter(m => m.id).map(m => String(m.id)));
  for (const [k, v] of Object.entries(old.games || {})) if (ids.has(k)) keep[k] = v;
  const todo = matches.filter(m => m.id && m.hs != null && !m.bye &&
    !(keep[m.id] && keep[m.id].hs === m.hs && keep[m.id].as === m.as && keep[m.id].games.length));
  log(`  dvoboji: shranjenih ${Object.keys(keep).length}, novih za branje ${todo.length}`);
  let done = 0;
  for (const m of todo) {
    try {
      const ok = await page.evaluate(async id => {
        const sleep = ms => new Promise(r => setTimeout(r, ms));
        const close = document.querySelector('[onclick*="Game_01.btnClose_onClick"]');
        if (close && close.offsetParent !== null) { close.click(); await sleep(400); }
        const li = [...document.querySelectorAll('li[onclick*="btnGame_onClick"]')].find(l => new RegExp(`btnGame_onClick\\(${id}\\b`).test(l.getAttribute('onclick')));
        if (!li) return false;
        const s = document.getElementById('game_g1res_H'); if (s) s.value = '__';
        li.click();
        for (let i = 0; i < 60; i++) {
          await sleep(150);
          const e = document.getElementById('game_g1res_H');
          if (e && e.value !== '__' && e.offsetParent !== null) { await sleep(250); return true; }
        }
        return false;
      }, m.id);
      if (!ok) { log(`  dvoboj ${m.id}: ni se odprl`); continue; }
      const games = await page.evaluate(`(${extractGame})()`);
      // preveri, da se igre ujemajo s končnim izidom
      const hw = games.filter(g => g.hs != null && g.vs != null && g.hs > g.vs).length;
      const vw = games.filter(g => g.hs != null && g.vs != null && g.vs > g.hs).length;
      if (!games.length || hw !== m.hs || vw !== m.as) { log(`  dvoboj ${m.id}: igre (${hw}:${vw}) se ne ujemajo z izidom ${m.hs}:${m.as}, preskočim`); continue; }
      keep[m.id] = { id: m.id, round: m.round, date: m.date, home: m.home, away: m.away, hs: m.hs, as: m.as, games };
      done++;
    } catch (e) { log(`  dvoboj ${m.id}: ${e.message}`); }
  }
  await page.evaluate(() => { const c = document.querySelector('[onclick*="Game_01.btnClose_onClick"]'); if (c && c.offsetParent !== null) c.click(); });
  const out = { source: 'https://www.liga.si/pntl.html', games: keep };
  if (JSON.stringify(out) !== JSON.stringify(old)) await writeJson('dvoboji.json', out);
  log(`  dvoboji: prebranih ${done}, skupaj ${Object.keys(keep).length}`);
}

// Ročno naložena lestvica Top12 (mapa top12/ v repozitoriju): velja, dokler klubska stran ne objavi nove slike.
const PAGES_URL = process.env.PAGES_URL || (process.env.GITHUB_REPOSITORY ? `https://${process.env.GITHUB_REPOSITORY.split('/')[0]}.github.io/${process.env.GITHUB_REPOSITORY.split('/')[1]}/` : 'https://jrado87.github.io/ntk-skofije/');
async function withManualTop12(site) {
  const siteImg = site?.image || null;
  const DIR = process.env.TOP12_DIR ? new URL(`file://${process.env.TOP12_DIR.replace(/\/?$/, '/')}`) : new URL('../top12/', import.meta.url);
  const files = (await readdir(DIR).catch(() => [])).filter(f => /\.(png|jpe?g|webp)$/i.test(f));
  if (!files.length) return site ? { ...site, key: siteImg, src: 'stran' } : site;
  const when = f => { try { return +execFileSync('git', ['log', '-1', '--format=%ct', '--', `top12/${f}`], { cwd: new URL('..', import.meta.url) }).toString().trim() || 0; } catch { return 0; } };
  const f = files.map(f => [f, when(f)]).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0][0];
  const hash = createHash('sha1').update(await readFile(new URL(encodeURIComponent(f), DIR))).digest('hex');
  const st = await readJson('top12-rocno.json', {});
  if (st.hash !== hash) { Object.assign(st, { hash, file: f, base: siteImg, after: null, at: new Date().toISOString() }); await writeJson('top12-rocno.json', st); log(`  Top12: nova ročna slika ${f}`); }
  const mkey = 'm:' + hash.slice(0, 12);
  if (!siteImg || siteImg === st.base) {
    log('  Top12: prikazujem ročno naloženo sliko');
    return { image: `${PAGES_URL}top12/${encodeURIComponent(f)}?v=${hash.slice(0, 8)}`, podium: site?.podium || null, key: mkey, src: 'rocno' };
  }
  if (!st.after) { st.after = siteImg; await writeJson('top12-rocno.json', st); log('  Top12: klubska stran je objavila sliko, ta zdaj nadomesti ročno'); }
  return { ...site, key: siteImg === st.after ? mkey : siteImg, src: 'stran' };
}

async function scrapeKlub(page) {
  await page.goto(KLUB_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const posts = await page.evaluate(`(${extractKlubObjave})()`);
  if (!posts.length) throw new Error('ni objav');
  let top12 = null;
  try {
    await page.goto(TOP12_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForLoadState('load', { timeout: 20000 }).catch(() => {});
    top12 = await page.evaluate(() => {
      const all = [...document.querySelectorAll('img')].map(i => ({ src: i.currentSrc || i.src, area: (i.naturalWidth || i.width || 0) * (i.naturalHeight || i.height || 0) }));
      const podij = all.find(x => /podij/i.test(x.src));
      // lestvica: najprej slika z »lestvica« v imenu, sicer največja slika na strani (predsednik jo včasih prilepi kot base64img_….png)
      const cand = all.filter(x => x.src && !/podij|crta|logo|favicon|icon/i.test(x.src) && !/\/(small|thumb)\//.test(x.src));
      const lest = cand.find(x => /lestvica/i.test(x.src)) || cand.sort((a, b) => b.area - a.area).find(x => x.area >= 200 * 200) || cand.find(x => /base64img/i.test(x.src));
      // poskusi dobiti polno velikost (brez /medium/)
      const full = x => x && x.src.replace('/medium/', '/');
      return { image: full(lest) || null, podium: full(podij) || null };
    });
  } catch (e) { log('  Top12 ni uspel:', e.message); }
  top12 = await withManualTop12(top12);
  let razpored = null;
  try {
    razpored = await page.evaluate(`(${extractRazpored})()`);
    if (razpored) razpored.source = TOP12_URL;
    log(`  razpored: ${razpored ? razpored.groups.map(g => g.g + ':' + g.dates.length).join(' ') : 'ni najden'}`);
  } catch (e) { log('  razpored ni uspel:', e.message); }
  // če branje ne uspe, obdrži zadnji znani razpored
  if (!razpored) razpored = (await readJson('klub.json', {}))?.razpored || null;
  return { source: KLUB_URL, posts, top12, razpored };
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
    let data;
    // stran se kdaj ne odzove pravočasno: poskusi še enkrat čez 20 s
    try { data = await fn(page); }
    catch (e1) { log(`  ${name}: prvi poskus ni uspel (${String(e1.message || e1).split('\n')[0]}), poskušam znova …`); await new Promise(r => setTimeout(r, 20000)); data = await fn(page); }
    const old = await readJson(`${name}.json`, null);
    const changed = JSON.stringify(old) !== JSON.stringify(data);
    if (changed) await writeJson(`${name}.json`, data);
    meta.sources[name] = { ok: true, checkedAt: new Date().toISOString(), okAt: new Date().toISOString(), ...(changed ? { changedAt: new Date().toISOString() } : { changedAt: meta.sources[name]?.changedAt }) };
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
