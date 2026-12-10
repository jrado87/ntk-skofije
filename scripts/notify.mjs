// Pošlje obvestila na telefone za nove objave na klubskem zidu.
// Teče na GitHubu vsakih ~10 minut. Potrebuje skrivnost FIREBASE_SERVICE_ACCOUNT.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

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

const posts = await db.collection('posts').where('notified', '==', false).limit(20).get();
if (posts.empty) { console.log('Ni novih objav.'); process.exit(0); }
const tokens = (await db.collection('tokens').get()).docs.map(d => ({ id: d.id, ...d.data() }));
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
      for (let k = 0; k < res.responses.length; k++) {
        const r = res.responses[k];
        if (!r.success && r.error && DEAD.has(r.error.code)) await db.collection('tokens').doc(batch[k]).delete().catch(() => {});
      }
      console.log(`  ${p.id} [${lang}]: poslano ${res.successCount}, napak ${res.failureCount}`);
    }
  }
  await p.ref.update({ notified: true });
}
