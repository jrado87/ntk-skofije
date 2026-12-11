// Funkcije, ki tečejo V BRSKALNIKU (Playwright page.evaluate) na posamezni strani.
// Vsaka vrne navaden JSON objekt. Ne uporabljajo zunanjih knjižnic.

/* ---------- liga.si (PNTL) ---------- */
// Pred klicem morajo biti razširjeni razdelki "Tekme" in "Lestvica (igralci)".
function extractLiga() {
  const lines = document.body.innerText.split('\n').map(s => s.trim());
  const idx = re => lines.findIndex(l => re.test(l));
  const iTeams = idx(/^Lestvica \(ekipe\)$/);
  const iPlayers = idx(/^Lestvica \(igralci\)$/);
  const iPairs = idx(/^Lestvica \(dvojice\)$/);
  const iMatches = idx(/^Tekme$/);

  // Ekipe: "1.\tŠkofije 1\t8\t8 : 0 : 0\t\t58\t69 : 11\t16"
  const standings = [];
  const teamRe = /^(\d+\.)?\s*\t?(.+?)\t(\d+)\t(\d+) : (\d+) : (\d+)\t+(-?\d+)\t(\d+) : (\d+)\t(\d+)\s*$/;
  for (const raw of document.body.innerText.split('\n').slice(0)) {
    const l = raw.replace(/^\s+/, '');
    const m = l.match(teamRe);
    if (m && !/Ni Ekipe/i.test(m[2])) {
      standings.push({ rank: m[1] ? parseInt(m[1]) : null, team: m[2].trim(), played: +m[3], w: +m[4], d: +m[5], l: +m[6], diff: +m[7], gw: +m[8], gl: +m[9], pts: +m[10] });
    }
  }
  // ekipe brez mesta (npr. izločene) dobijo mesto na koncu
  let r = Math.max(0, ...standings.map(s => s.rank || 0));
  standings.forEach(s => { if (!s.rank) s.rank = ++r; });

  // Igralci: "1.\tTjaš Tence" + "Škofije 1\t24\t:\t0\t\t72\t:\t9\t48"
  const players = [];
  const end = iPairs > iPlayers ? iPairs : lines.length;
  const pl = document.body.innerText.split('\n');
  let startP = -1;
  for (let i = 0; i < pl.length; i++) if (/^\s*Lestvica \(igralci\)/.test(pl[i])) { startP = i; break; }
  if (startP >= 0) {
    for (let i = startP; i < pl.length - 1; i++) {
      if (/^\s*Lestvica \(dvojice\)/.test(pl[i])) break;
      const a = pl[i].match(/^\s*(\d+)\.\t(.+)$/);
      const b = pl[i + 1].match(/^(.+?)\t(\d+)\t:\t(\d+)\t+(\d+)\t:\t(\d+)\t(\d+)/);
      if (a && b) players.push({ rank: +a[1], name: a[2].trim(), team: b[1].trim(), w: +b[2], l: +b[3], sw: +b[4], sl: +b[5], pts: +b[6] });
    }
  }

  // Tekme: blok "1.\tVentus\t:" / "\tGorica Veterani\t5.10" / "ob 19:00\t1 : 9"
  const matches = [];
  const ml = document.body.innerText.split('\n');
  let startM = -1;
  for (let i = 0; i < ml.length; i++) if (/^\s*Tekme\s*$/.test(ml[i])) startM = i;
  if (startM >= 0) {
    for (let i = startM; i < ml.length - 2; i++) {
      const a = ml[i].match(/^\s*(\d+)\.\t(.+?)\t:\s*$/);
      if (!a) continue;
      const b = ml[i + 1].match(/^\s*(.+?)\t(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?(?:\s*\(([^)]+)\))?\s*$/);
      const c = ml[i + 2].match(/^\s*ob (\d{1,2}:\d{2})(?:\t\s*(\d+) : (\d+))?/);
      if (!b || !c) continue;
      matches.push({ round: +a[1], home: a[2].trim(), away: b[1].trim(), day: +b[2], month: +b[3], year: b[4] ? +b[4] : null, time: c[1], hs: c[2] != null ? +c[2] : null, as: c[3] != null ? +c[3] : null });
    }
  }
  // številka dvoboja na liga.si (za podrobnosti iger)
  const lis = [...document.querySelectorAll('li[onclick*="btnGame_onClick"]')];
  lis.forEach(li => {
    const id = (li.getAttribute('onclick').match(/btnGame_onClick\((\d+)/) || [])[1];
    const round = parseInt((li.querySelector('td') || {}).textContent, 10);
    const teams = [...li.querySelectorAll('.teamDiv')].map(d => d.textContent.trim());
    const m = matches.find(x => !x.id && x.round === round && x.home === teams[0] && x.away === teams[1]);
    if (m && id) m.id = +id;
  });
  return { standings, players, matches };
}

/* ---------- liga.si: podrobnosti odprtega dvoboja ---------- */
function extractGame() {
  const txt = id => {
    const e = document.getElementById(id);
    if (!e) return null;
    if (e.tagName === 'SELECT') { const o = e.options[e.selectedIndex]; return o && o.value && o.value !== '0' ? o.text.trim() : null; }
    return String(e.value == null ? '' : e.value).trim();
  };
  const games = [];
  for (let n = 1; n <= 30; n++) {
    if (!document.getElementById(`game_g${n}plyr_H1`)) break;
    const h = [txt(`game_g${n}plyr_H1`), txt(`game_g${n}plyr_H2`)].filter(Boolean);
    const v = [txt(`game_g${n}plyr_V1`), txt(`game_g${n}plyr_V2`)].filter(Boolean);
    const hs = txt(`game_g${n}res_H`), vs = txt(`game_g${n}res_V`);
    games.push({ n, h, v, hs: hs === '' || hs == null ? null : +hs, vs: vs === '' || vs == null ? null : +vs, dbl: !!document.getElementById(`game_g${n}plyr_H2`) });
  }
  return games;
}

/* ---------- ntk-skofije.si/objave ---------- */
function extractKlubObjave() {
  const out = [];
  document.querySelectorAll('.moze-post').forEach(p => {
    const a = p.querySelector('h1 a, h2 a');
    if (!a) return;
    const dateTxt = (p.querySelector('.moze-postdetails') || {}).textContent || '';
    const dm = dateTxt.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    const clone = p.cloneNode(true);
    clone.querySelectorAll('h1,h2,.moze-postdetails,script,style').forEach(x => x.remove());
    clone.querySelectorAll('p,div,br,li,h3,h4,td').forEach(x => x.after(' '));
    const text = clone.textContent.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').replace(/Preberi več\s*»?/g, '').trim();
    const img = p.querySelector('img');
    out.push({
      title: a.textContent.trim(),
      url: new URL(a.getAttribute('href'), location.href).href,
      date: dm ? `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}` : null,
      text: text.length > 420 ? text.slice(0, 400).replace(/\s\S*$/, '') + ' …' : text,
      image: img ? new URL(img.getAttribute('src'), location.href).href : null
    });
  });
  return out;
}

/* ---------- ntzs.si rekreativni in veteranski koledar ---------- */
function extractNtzs() {
  const seasons = [];
  document.querySelectorAll('details').forEach(d => {
    const sum = d.querySelector('summary');
    const sm = sum && sum.textContent.trim().match(/^KOLEDAR (\d{4})\/(\d{4})$/i);
    if (!sm) return;
    const events = [];
    d.querySelectorAll('.elementor-widget-container').forEach(c => {
      // razreži vsebino po <hr>
      let blocks = [[]];
      [...c.children].forEach(el => { if (el.tagName === 'HR') blocks.push([]); else blocks[blocks.length - 1].push(el); });
      blocks.filter(b => b.length).forEach(b => {
        const head = b.find(el => el.tagName === 'P' && el.querySelector('strong'));
        if (!head) return;
        const h = head.textContent.replace(/\u00a0/g, ' ').replace(/^[\s–-]+/, '').trim();
        // primeri: "sobota 17.04.2027, Maribor", "Evropsko ... – Riga (Latvija) 28.6.-3.7.2027"
        const dm = h.match(/(\d{1,2})\.\s?(\d{1,2})\.?\s?(?:[-–]\s?(\d{1,2})\.\s?(\d{1,2})\.)?\s?(\d{4})/);
        let place = '';
        const comma = h.match(/\d{4}\s*,\s*(.+)$/);
        if (comma) place = comma[1].trim();
        const titleP = b.filter(el => (el.tagName === 'P' || el.tagName === 'OL') && el !== head)
          .map(el => el.textContent.replace(/ /g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
        let title = titleP.join(' ');
        if (!title) title = h.replace(/\s*[-–]?\s*\d{1,2}\.\s?\d{1,2}\..*$/, '').trim();
        title = title.replace(/^(Povezava do|Razpis za)\s+/i, '').replace(/^./, ch => ch.toUpperCase());
        const wd = (h.match(/^(ponedeljek|torek|sreda|četrtek|petek|sobota|nedelja)/i) || [])[1] || null;
        if (!place) { const pm = h.match(/[–-]\s*([A-ZČŠŽ][^–\d]+?)\s*\(([^)]+)\)/); if (pm) place = `${pm[1].trim()} (${pm[2]})`; }
        if (place) title = title.replace(/\s*[–-]\s*[^–-]+\([^)]+\)\s*$/, '');
        const links = [];
        b.forEach(el => el.querySelectorAll && el.querySelectorAll('a[href]').forEach(a => links.push({ label: a.textContent.replace(/\s+/g, ' ').trim(), url: a.href })));
        let start = null, endD = null;
        if (dm) {
          const y = +dm[5];
          if (dm[3]) { start = { d: +dm[1], m: +dm[2] }; endD = { d: +dm[3], m: +dm[4] }; }
          else start = { d: +dm[1], m: +dm[2] };
          const sy = endD && start.m > endD.m ? y - 1 : y;
          start = `${sy}-${String(start.m).padStart(2, '0')}-${String(start.d).padStart(2, '0')}`;
          if (endD) endD = `${y}-${String(endD.m).padStart(2, '0')}-${String(endD.d).padStart(2, '0')}`;
        }
        const razpis = links.find(l => /razpis|vabilo|propozicij|prospectus/i.test(l.label)) || null;
        const rezultati = links.find(l => /rezultat|lestvica/i.test(l.label)) || null;
        events.push({ date: start, endDate: endD, weekday: wd, place, title, head: h, razpis: razpis && razpis.url, rezultati: rezultati && rezultati.url, links });
      });
    });
    seasons.push({ season: `${sm[1]}/${sm[2]}`, events });
  });
  return seasons;
}

// Razpored klubskih turnirjev (stran Top12): skupine A–E, dan, ura, 10 datumov.
// Če datum ne pade na dan skupine (tipkarska napaka), ga premakne na najbližji pravi dan (±3 dni).
function extractRazpored() {
  const clean = s => String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
  const T = [...document.querySelectorAll('table')].find(t => t.rows.length > 1 && /group|skupina|gruppo/i.test(clean(t.rows[0].innerText)));
  if (!T) return null;
  const head = [...T.rows[0].cells].map(c => clean(c.innerText));
  const WD = { ned: 0, pon: 1, tor: 2, sre: 3, čet: 4, cet: 4, pet: 5, sob: 6 };
  const iso = d => d.toISOString().slice(0, 10);
  const groups = [];
  for (const r of [...T.rows].slice(1)) {
    const c = [...r.cells].map(x => clean(x.innerText));
    const m = c[0].match(/^([A-Z])(?![A-Za-z])\s*(.*)$/);
    if (!m) continue;
    const wdKey = (c[1].toLowerCase().match(/^[a-zč]{3}/) || [])[0];
    const wd = wdKey in WD ? WD[wdKey] : null;
    const tm = c.slice(1, 3).join(' ').match(/(\d{1,2})[:.](\d{2})/);
    const g = { g: m[1], range: m[2].trim(), wd, time: tm ? `${tm[1].padStart(2, '0')}:${tm[2]}` : '20:00', maybe: /\*/.test(c.slice(1, 3).join(' ')), dates: [] };
    c.forEach((x, i) => {
      if (i < 1) return;
      const d = x.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
      if (!d) return;
      const y = d[3].length === 2 ? 2000 + +d[3] : +d[3];
      let dt = new Date(Date.UTC(y, +d[2] - 1, +d[1]));
      const e = { n: +(head[i] || '').replace(/\D/g, '') || g.dates.length + 1, date: iso(dt) };
      if (wd != null && dt.getUTCDay() !== wd) {
        let diff = (wd - dt.getUTCDay() + 7) % 7; if (diff > 3) diff -= 7;
        dt = new Date(dt.getTime() + diff * 864e5);
        e.orig = e.date; e.date = iso(dt);
      }
      g.dates.push(e);
    });
    if (g.dates.length) groups.push(g);
  }
  return groups.length ? { groups } : null;
}

if (typeof module !== 'undefined') module.exports = { extractLiga, extractGame, extractKlubObjave, extractNtzs, extractRazpored };
