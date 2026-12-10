'use strict';
{
const US = ['Škofije 1', 'Škofije 2'];
const PRIMORSKA = /izola|koper|piran|portorož|ankaran|dobravlje|ajdovš|nova gorica|gorica|šempeter|sežana|postojna|lokavec|vipava|kamnje|tolmin|ilirska|škofije/i;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? esc(u) : '#';
const store = {
  get(k, d) { try { const v = localStorage.getItem('ntk:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ntk:' + k, JSON.stringify(v)); } catch {} }
};

/* jezik: slovenščina je privzeta, izbira se zapomni */
let lang = store.get('lang', 'sl');
if (!I18N[lang]) lang = 'sl';
let L = I18N[lang];
window.NTK = { lang };

let D = { liga: null, klub: null, ntzs: null, meta: null };
const st = { mf: store.get('mf', 'Škofije 1'), pf: store.get('pf', 'us'), tf: store.get('tf', 'prihajajoci') };

// "2026-12-16T19:15" -> lokalni datum
const parseDT = s => { if (!s) return null; const [d, t = '00:00'] = s.split('T'); const [y, m, dd] = d.split('-').map(Number); const [H, M] = t.split(':').map(Number); return new Date(y, m - 1, dd, H, M); };
const today0 = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const dayDiff = d => Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today0()) / 864e5);
const dShort = d => L.dateShort(d.getDate(), d.getMonth() + 1, d.getMonth());
const fmt = d => `${L.days[d.getDay()]} ${dShort(d)}`;
const inDays = n => n === 0 ? L.today : n === 1 ? L.tomorrow : L.inDays(n);
const longDate = d => lang === 'sl' ? `${d.getDate()}. ${L.months[d.getMonth()]} ${d.getFullYear()}` : `${d.getDate()} ${L.months[d.getMonth()]} ${d.getFullYear()}`;

async function getJson(name) {
  const r = await fetch(`data/${name}.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(name + ' ' + r.status);
  return r.json();
}
async function load(showSpin) {
  const btn = $('refresh');
  if (showSpin) btn.classList.add('spin');
  const names = ['liga', 'klub', 'ntzs', 'meta'];
  const res = await Promise.allSettled(names.map(getJson));
  res.forEach((r, i) => { if (r.status === 'fulfilled') D[names[i]] = r.value; });
  btn.classList.remove('spin');
  renderAll();
}

/* ---------- statična besedila ---------- */
function applyStatic() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach(el => {
    const v = el.dataset.t.split('.').reduce((o, k) => o && o[k], L);
    if (typeof v === 'string') el.textContent = v;
  });
  $('refresh').setAttribute('aria-label', L.refresh);
  $('lang').setAttribute('aria-label', L.language);
  $('lang').value = lang;
}

/* ---------- liga ---------- */
const matches = () => (D.liga?.matches || []).map(m => ({ ...m, dt: parseDT(m.date) })).sort((a, b) => a.dt - b.dt || a.round - b.round);
const rank = t => (D.liga?.standings || []).find(s => s.team === t)?.rank;
const resOf = (m, team) => { if (m.hs == null) return null; const my = m.home === team ? m.hs : m.as, op = m.home === team ? m.as : m.hs; return my > op ? 'W' : my < op ? 'L' : 'D'; };

function renderNext() {
  if (!D.liga) { $('nextTables').innerHTML = `<div class="card empty">${esc(L.loadingLeague)}</div>`; return; }
  const now = new Date(Date.now() - 3 * 36e5); // tekma ostane "naslednja" še 3 ure po začetku
  const M = matches();
  $('nextTables').innerHTML = US.map(team => {
    const fut = M.filter(m => (m.home === team || m.away === team) && m.hs == null && m.dt >= now);
    const n = fut.find(m => !m.bye);
    const bye = fut[0] && fut[0].bye ? fut[0] : null;
    if (!n) return `<article class="pt"><span class="lab">${esc(team)}</span><p class="note">${esc(L.noMatches)}</p></article>`;
    const rH = rank(n.home), rA = rank(n.away), dd = dayDiff(n.dt);
    let note = n.home === team ? L.homeGame : L.awayGame(n.home);
    if (rH && rA && Math.max(rH, rA) <= 2) note += ' ' + L.topDerby;
    if (bye) note += ' ' + L.byeBefore(fmt(bye.dt));
    return `<article class="pt"><span class="lab">${esc(L.nextMatch)} · ${esc(team)}</span>
      <div class="vs"><div class="team">${esc(n.home)}<span class="rk">${rH ? esc(L.place(rH)) : ''}</span></div><div class="ballx" aria-hidden="true"></div><div class="team">${esc(n.away)}<span class="rk">${rA ? esc(L.place(rA)) : ''}</span></div></div>
      <div class="when"><div class="num">${esc(fmt(n.dt))} ${esc(L.at)} ${esc(n.time)}</div><span>${esc(L.round(n.round))} · ${esc(inDays(dd))}</span></div>
      <p class="note">${esc(note)}</p></article>`;
  }).join('');
}

function renderLastRes() {
  const M = matches().filter(m => (US.includes(m.home) || US.includes(m.away)) && m.hs != null).slice(-4).reverse();
  let html = M.length ? M.map(m => {
    const t = US.find(u => u === m.home || u === m.away), r = resOf(m, t);
    return `<div class="row lrow"><div><strong>${esc(m.home)} – ${esc(m.away)}</strong><div class="small muted">${esc(fmt(m.dt))} · ${esc(L.round(m.round))}</div></div><div class="row" style="gap:8px"><span class="num" style="font-size:22px">${m.hs}:${m.as}</span><span class="f ${r}">${L.res[r]}</span></div></div>`;
  }).join('') : `<p class="empty">${esc(L.noPlayed)}</p>`;
  html += US.map(team => {
    const pl = matches().filter(m => (m.home === team || m.away === team) && m.hs != null);
    if (!pl.length) return '';
    return `<div style="margin-top:12px"><span class="small"><strong>${esc(team)}</strong> · ${esc(rank(team) ? L.place(rank(team)) : '–')}</span><div class="form">${pl.map(m => { const r = resOf(m, team); return `<span class="f ${r}" title="${esc(m.home)} ${m.hs}:${m.as} ${esc(m.away)}">${L.res[r]}</span>`; }).join('')}</div></div>`;
  }).join('');
  $('lastRes').innerHTML = html;
}

function renderTables() {
  const S = D.liga?.standings || [], h = L.th;
  $('fullTable').innerHTML = `<tr><th>${h.rank}</th><th>${esc(h.team)}</th><th class="r">${esc(h.played)}</th><th class="r">${esc(h.wdl)}</th><th class="r">${esc(h.diff)}</th><th class="r">${esc(h.pts)}</th></tr>` +
    S.map(s => `<tr class="${US.includes(s.team) ? 'us' : ''}"><td>${s.rank}.</td><td>${esc(s.team)}</td><td class="r">${s.played}</td><td class="r">${s.w}:${s.d}:${s.l}</td><td class="r">${s.diff > 0 ? '+' : ''}${s.diff}</td><td class="r"><strong>${s.pts}</strong></td></tr>`).join('');
  $('miniTable').innerHTML = `<tr><th>${h.rank}</th><th>${esc(h.team)}</th><th class="r">${esc(h.wdl)}</th><th class="r">${esc(h.pts)}</th></tr>` +
    S.filter(s => s.rank <= 3 || US.includes(s.team)).map(s => `<tr class="${US.includes(s.team) ? 'us' : ''}"><td>${s.rank}.</td><td>${esc(s.team)}</td><td class="r">${s.w}:${s.d}:${s.l}</td><td class="r"><strong>${s.pts}</strong></td></tr>`).join('');
}

function chips(el, labels, cur) { $(el).innerHTML = Object.entries(labels).map(([v, l]) => `<button class="chip" data-v="${esc(v)}" aria-pressed="${cur === v}">${esc(l)}</button>`).join(''); }

function renderMatches() {
  chips('mChips', L.mf, st.mf);
  const now = new Date(), h = L.th;
  const sel = matches().filter(m => st.mf === 'all' ? true : st.mf === 'us' ? (US.includes(m.home) || US.includes(m.away)) : (m.home === st.mf || m.away === st.mf));
  $('matches').innerHTML = `<tr><th>${esc(h.round)}</th><th>${esc(h.date)}</th><th>${esc(h.match)}</th><th class="r">${esc(h.score)}</th></tr>` + sel.map(m => {
    const t = US.find(u => u === m.home || u === m.away), r = t ? resOf(m, t) : null;
    let score;
    if (m.bye) score = `<span class="muted small">${esc(L.bye)}</span>`;
    else if (m.hs == null) score = m.dt < now ? `<span class="muted small">${esc(L.notEntered)}</span>` : `<span class="muted">${esc(m.time)}</span>`;
    else score = `<strong>${m.hs}:${m.as}</strong>${r && st.mf !== 'all' ? ` <span class="f ${r}" style="width:20px;height:20px;font-size:11px">${L.res[r]}</span>` : ''}`;
    return `<tr class="${t && st.mf === 'all' ? 'us' : ''}"><td>${m.round}.</td><td style="white-space:nowrap">${esc(fmt(m.dt))}</td><td>${esc(m.home)}<br><span class="muted">${esc(m.away)}</span></td><td class="r">${score}</td></tr>`;
  }).join('');
}

function renderPlayers() {
  chips('pChips', L.pf, st.pf);
  const h = L.th;
  const P = (D.liga?.players || []).filter(p => st.pf === 'all' || US.includes(p.team));
  $('players').innerHTML = `<tr><th>${h.rank}</th><th>${esc(h.player)}</th><th class="r">${esc(h.wl)}</th><th class="r">${esc(h.pts)}</th></tr>` + P.map(p => {
    const pct = p.w + p.l ? Math.round(100 * p.w / (p.w + p.l)) : 0;
    return `<tr class="${US.includes(p.team) && st.pf === 'all' ? 'us' : ''}"><td>${p.rank}.</td><td><strong>${esc(p.name)}</strong> <span class="small muted">${esc(p.team)}</span><div class="bar" title="${esc(L.winPct(pct))}"><i style="width:${pct}%"></i></div></td><td class="r">${p.w}:${p.l}<div class="small muted">${pct} %</div></td><td class="r"><strong>${p.pts}</strong></td></tr>`;
  }).join('');
}

/* ---------- turnirji NTZS ---------- */
const events = () => (D.ntzs?.seasons || []).flatMap(s => s.events.map(e => ({ ...e, season: s.season, d: e.date ? parseDT(e.date) : null, de: e.endDate ? parseDT(e.endDate) : null }))).filter(e => e.d);
const isJL = e => /jakostn/i.test(e.title);
function tourItem(e, compact) {
  const dd = dayDiff(e.d), soon = dd >= 0 && dd <= 14;
  const tags = [];
  if (isJL(e)) tags.push(`<span class="tag">${esc(L.tags.jl)}</span>`);
  if (/državno prvenstvo|ekipno dp/i.test(e.title)) tags.push(`<span class="tag">${esc(L.tags.dp)}</span>`);
  if (PRIMORSKA.test(e.place + ' ' + e.title)) tags.push(`<span class="tag hot">${esc(L.tags.prim)}</span>`);
  if (/\((?!Slovenija)[^)]+\)|\b(HR|AT|IT|LV|TR|BiH)\b/.test(e.place) || /Zagreb|Duga Resa|Medulin|Riga|Edirne|Muta/i.test(e.place + e.title)) tags.push(`<span class="tag">${esc(L.tags.abroad)}</span>`);
  const when = dd > 0 ? inDays(dd) : dd === 0 ? L.today : '';
  const range = e.de ? `${L.until} ${dShort(e.de)}` : '';
  const links = [];
  if (e.razpis) links.push(`<a class="btn pri" href="${safeUrl(e.razpis)}" target="_blank" rel="noopener">${esc(L.razpis)}</a>`);
  if (e.rezultati) links.push(`<a class="btn" href="${safeUrl(e.rezultati)}" target="_blank" rel="noopener">${esc(L.rezultati)}</a>`);
  (e.links || []).filter(l => l.url !== e.razpis && l.url !== e.rezultati).slice(0, 2).forEach(l => links.push(`<a class="btn" href="${safeUrl(l.url)}" target="_blank" rel="noopener">${esc(l.label.length > 26 ? l.label.slice(0, 24) + '…' : l.label)}</a>`));
  const meta = [e.place, range, when].filter(Boolean).join(' · ');
  return `<div class="item"><div class="dt${soon ? ' soon' : ''}"><b>${e.d.getDate()}</b><span>${esc(L.months[e.d.getMonth()])}</span><span>${esc(L.days[e.d.getDay()])}</span></div>
    <div><strong>${esc(L.tour(e.title))}</strong><div class="small muted">${esc(meta)}</div>
    ${compact ? '' : `<div style="margin-top:6px">${tags.join('')}</div>`}${!compact && links.length ? `<div class="btns">${links.join('')}</div>` : ''}</div></div>`;
}
function renderTours() {
  chips('tChips', L.tf, st.tf);
  const t0 = today0();
  let E = events();
  const up = e => (e.de || e.d) >= t0;
  if (st.tf === 'prihajajoci') E = E.filter(up).sort((a, b) => a.d - b.d);
  else if (st.tf === 'jl') E = E.filter(e => up(e) && isJL(e)).sort((a, b) => a.d - b.d);
  else if (st.tf === 'primorska') E = E.filter(e => PRIMORSKA.test(e.place + ' ' + e.title)).sort((a, b) => b.d - a.d);
  else E = E.filter(e => !up(e)).sort((a, b) => b.d - a.d);
  $('tours').innerHTML = E.length ? E.map(e => tourItem(e, false)).join('') : `<p class="empty">${esc(D.ntzs ? L.noTours : L.loadingTours)}</p>`;
  const nx = events().filter(up).sort((a, b) => a.d - b.d).slice(0, 3);
  $('homeTour').innerHTML = nx.length ? nx.map(e => tourItem(e, true)).join('') : `<p class="empty">${esc(L.noUpcoming)}</p>`;
}

/* ---------- objave ---------- */
function postCard(p) {
  const d = p.date ? parseDT(p.date) : null;
  return `<article class="card post">${p.image ? `<img src="${safeUrl(p.image)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
    <div class="in"><div class="small muted">${d ? esc(longDate(d)) : ''}${L.origLang && p.text ? ` · <span class="tag" style="margin:0">${esc(L.origLang)}</span>` : ''}</div><h3>${esc(p.title)}</h3>
    ${p.text ? `<p lang="sl">${esc(p.text)}</p>` : ''}<div class="btns"><a class="btn" href="${safeUrl(p.url)}" target="_blank" rel="noopener">${esc(L.readMore)}</a></div></div></article>`;
}
function renderPosts() {
  const P = (D.klub?.posts || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  $('posts').innerHTML = P.length ? P.map(postCard).join('') : `<div class="card empty">${esc(L.loadingPosts)}</div>`;
  $('homePost').innerHTML = P.length ? `<div class="row" style="margin:6px 2px 8px"><h3>${esc(L.lastPost)}</h3><a class="small" href="#objave">${esc(L.allPosts)}</a></div>` + postCard(P[0]) : '';
}

/* ---------- top12 ---------- */
function renderTop12() {
  const t = D.klub?.top12;
  if (!t || !t.image) { $('top12').innerHTML = `<div class="card empty">${esc(L.noTop12)}</div>`; return; }
  $('top12').innerHTML = `<a class="card zoom" style="display:block;padding:8px" href="${safeUrl(t.image)}" target="_blank" rel="noopener"><img src="${safeUrl(t.image)}" alt="Top12"></a>` +
    (t.podium ? `<h2>${esc(L.podium)}</h2><a class="card zoom" style="display:block;padding:8px" href="${safeUrl(t.podium)}" target="_blank" rel="noopener"><img src="${safeUrl(t.podium)}" alt="" loading="lazy"></a>` : '');
}

/* ---------- skupno ---------- */
function renderStamp() {
  const m = D.meta;
  if (!m || !m.updatedAt) { $('stamp').textContent = ''; return; }
  const d = new Date(m.updatedAt);
  const bad = Object.entries(m.sources || {}).filter(([, v]) => !v.ok).map(([k]) => ({ liga: 'liga.si', klub: 'ntk-skofije.si', ntzs: 'NTZS' }[k] || k));
  $('stamp').textContent = L.checked(dShort(d), `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`) + (bad.length ? ` · ${L.failed}: ${bad.join(', ')}` : '');
}
function renderAll() {
  applyStatic(); route();
  renderNext(); renderLastRes(); renderTables(); renderMatches(); renderPlayers(); renderTours(); renderPosts(); renderTop12(); renderStamp(); renderInstall();
}

const VIEWS = ['domov', 'klub', 'liga', 'turnirji', 'objave', 'top12'];
function route() {
  const h = location.hash.slice(1), v = VIEWS.includes(h) ? h : 'domov';
  VIEWS.forEach(x => $('v-' + x).classList.toggle('on', x === v));
  const navV = v === 'top12' ? 'objave' : v;
  document.querySelectorAll('.nav a').forEach(a => a.getAttribute('href') === '#' + navV ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  document.querySelectorAll('.newsTabs a').forEach(a => a.getAttribute('href') === '#' + v ? a.setAttribute('aria-pressed', 'true') : a.setAttribute('aria-pressed', 'false'));
  $('sub').textContent = L.sub[v];
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

function bindChips(id, key, render) {
  $(id).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st[key] = b.dataset.v; store.set(key, st[key]); render(); });
}
bindChips('mChips', 'mf', renderMatches);
bindChips('pChips', 'pf', renderPlayers);
bindChips('tChips', 'tf', renderTours);
$('refresh').addEventListener('click', () => load(true));
$('lang').addEventListener('change', e => { lang = I18N[e.target.value] ? e.target.value : 'sl'; L = I18N[lang]; window.NTK.lang = lang; store.set('lang', lang); renderAll(); dispatchEvent(new Event('ntk:lang')); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load(false); });

/* namestitev na telefon */
let deferred = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
const shareIcon = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M7 8l5-5 5 5M5 12v8h14v-8"/></svg>';
function renderInstall() {
  const box = $('install');
  if (standalone || store.get('hideInstall', false) || (!deferred && !ios)) { box.classList.remove('on'); return; }
  box.innerHTML = deferred
    ? `<strong>${esc(L.installH)}</strong><p class="small muted" style="margin:4px 0 0">${esc(L.installP)}</p><div class="btns"><button class="btn pri" id="instGo">${esc(L.installBtn)}</button><button class="btn" id="instNo">${esc(L.notNow)}</button></div>`
    : `<strong>${esc(L.iosH)}</strong><p class="small muted" style="margin:4px 0 0">${L.iosP(shareIcon)}</p><div class="btns"><button class="btn" id="instNo">${esc(L.notNow)}</button></div>`;
  box.classList.add('on');
  $('instNo').onclick = () => { store.set('hideInstall', true); box.classList.remove('on'); };
  if ($('instGo')) $('instGo').onclick = async () => { deferred.prompt(); await deferred.userChoice; deferred = null; box.classList.remove('on'); };
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; renderInstall(); });

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));

renderAll();
load(false);
}
