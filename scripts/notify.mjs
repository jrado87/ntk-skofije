// Pošlje obvestila na telefone za nove objave na klubskem zidu.
// Teče na GitHubu vsakih ~10 minut. Potrebuje skrivnost FIREBASE_SERVICE_ACCOUNT.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { readFileSync } from 'node:fs';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.log('Skrivnost FIREBASE_SERVICE_ACCOUNT ni nastavljena – preskočim.'); process.exit(0); }
initializeApp({ credential: cert(JSON.parse(raw)) });
const db = getFirestore();
const fcm = getMessaging();

const TYPES = {
  sl: { uspeh: 'Uspeh', najava: 'Najava', sestanek: 'Sestanek', sprememba: 'Sprememba', turnir: 'Turnir', drugo: 'Nova objava' },
  it: { uspeh: 'Successo', najava: 'Annuncio', sestanek: 'Riunione', sprememba: 'Modifica', turnir: 'Torneo', drugo: 'Nuovo post' },
  en: { uspeh: 'Result', najava: 'Announcement', sestanek: 'Meeting', sprememba: 'Change', turnir: 'Tournament', drugo: 'New post' }
};
const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);

let _tokens = null;
async function allTokens() { if (!_tokens) _tokens = (await db.collection('tokens').get()).docs.map(d => ({ id: d.id, ...d.data() })); return _tokens; }
async function dropDead(res, batch) {
  for (let k = 0; k < res.responses.length; k++) {
    const r = res.responses[k];
    if (!r.success && r.error && DEAD.has(r.error.code)) await db.collection('tokens').doc(batch[k]).delete().catch(() => {});
  }
}

/* ---------- opomnik dan pred klubskim turnirjem ----------
   Pošlje se med 17. in 22. uro po slovenskem času, enkrat na skupino in datum
   (zapis v zbirki "reminders" prepreči dvojno pošiljanje). Napaka tukaj ne ustavi obvestil o objavah. */
const REM = {
  sl: { title: 'Jutri je klubski turnir 🏓', body: (g, d, t) => `Skupina ${g} · ${d} ob ${t}. Srečno!`, day: ['ned', 'pon', 'tor', 'sre', 'čet', 'pet', 'sob'], date: (dd, mm) => `${dd}. ${mm}.` },
  it: { title: 'Domani c’è il torneo sociale 🏓', body: (g, d, t) => `Gruppo ${g} · ${d} alle ${t}. In bocca al lupo!`, day: ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'], date: (dd, mm) => `${dd}/${mm}` },
  en: { title: 'Club tournament tomorrow 🏓', body: (g, d, t) => `Group ${g} · ${d} at ${t}. Good luck!`, day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], date: (dd, mm) => `${dd}/${mm}` }
};
function slNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Ljubljana', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(process.env.NOW ? new Date(process.env.NOW) : new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour };
}
async function reminders() {
  const { date, hour } = slNow();
  if (hour < 17 || hour >= 22) { console.log(`Opomnik: ni čas (${hour}h).`); return; }
  let klub;
  try { klub = JSON.parse(readFileSync(new URL('../data/klub.json', import.meta.url), 'utf8')); } catch { console.log('Opomnik: ni data/klub.json.'); return; }
  const tmr = new Date(Date.parse(date + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  const due = (klub.razpored?.groups || []).flatMap(g => g.dates.filter(e => e.date === tmr).map(e => ({ g: g.g, time: g.time || '20:00', ...e })));
  if (!due.length) { console.log(`Opomnik: jutri (${tmr}) ni klubskega turnirja.`); return; }
  for (const t of due) {
    const ref = db.collection('reminders').doc(`${t.date}_${t.g}`);
    try { await ref.create({ at: FieldValue.serverTimestamp(), group: t.g, date: t.date }); }
    catch { console.log(`Opomnik ${t.date} ${t.g}: že poslan.`); continue; }
    const tokens = (await allTokens()).filter(x => x.grp === t.g);
    const [y, m, d] = t.date.split('-').map(Number);
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    let sent = 0;
    for (const lang of ['sl', 'it', 'en']) {
      const list = tokens.filter(x => (x.lang || 'sl') === lang).map(x => x.id);
      const R = REM[lang];
      for (let i = 0; i < list.length; i += 500) {
        const batch = list.slice(i, i + 500);
        const res = await fcm.sendEachForMulticast({
          tokens: batch,
          data: { title: R.title, body: R.body(t.g, `${R.day[wd]} ${R.date(d, m)}`, t.time), url: './#domov', tag: `turnir-${t.date}-${t.g}` },
          webpush: { headers: { Urgency: 'normal', TTL: '43200' } }
        });
        sent += res.successCount;
        await dropDead(res, batch);
      }
    }
    console.log(`Opomnik ${t.date} skupina ${t.g}: naprav ${tokens.length}, poslano ${sent}.`);
  }
}
try { await reminders(); } catch (e) { console.log('Opomnik ni uspel:', e.message); }

const posts = await db.collection('posts').where('notified', '==', false).limit(20).get();
if (posts.empty) { console.log('Ni novih objav.'); process.exit(0); }
const tokens = await allTokens();
console.log(`Novih objav: ${posts.size}, naprav: ${tokens.length}`);

for (const p of posts.docs) {
  const d = p.data();
  const created = d.createdAt && d.createdAt.toDate ? d.createdAt.toDate() : null;
  if (!created) continue; // čas še ni zapisan
  if (Date.now() - created > 24 * 36e5) { await p.ref.update({ notified: true }); continue; }
  const text = String(d.text || '').replace(/\s+/g, ' ');
  for (const lang of ['sl', 'it', 'en']) {
    const list = tokens.filter(t => (t.lang || 'sl') === lang && t.uid !== d.uid).map(t => t.id);
    for (let i = 0; i < list.length; i += 500) {
      const batch = list.slice(i, i + 500);
      const res = await fcm.sendEachForMulticast({
        tokens: batch,
        data: {
          title: `${TYPES[lang][d.type] || TYPES[lang].drugo} · NTK Škofije`,
          body: `${d.name}: ${text.length > 140 ? text.slice(0, 138) + '…' : text}`,
          url: './#klub',
          tag: 'post-' + p.id
        },
        webpush: { headers: { Urgency: 'high', TTL: '86400' } }
      });
      await dropDead(res, batch);
      console.log(`  ${p.id} [${lang}]: poslano ${res.successCount}, napak ${res.failureCount}`);
    }
  }
  await p.ref.update({ notified: true });
}
