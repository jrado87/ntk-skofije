# NTK Škofije – klubska aplikacija

Spletna aplikacija (PWA) za člane NTK Škofije. Na telefonu jo dodaš na začetni zaslon in odpira se kot prava aplikacija.

**Zavihki:**
- **Domov:** naslednji tekmi Škofij 1 in 2, zadnji izidi, prihajajoči dogodki kluba, turnirji NTZS, lestvica in zadnja objava.
- **Klub:** zid članov. Objave (uspeh, najava, sestanek, turnir, sprememba), slike, komentarji, odzivi 👍 🏓 🎉 💪 ❤️ in obvestila na telefon.
- **Liga:** Primorska liga ([liga.si](https://www.liga.si/pntl.html)), torej lestvica, tekme in igralci. Tap na izid odpre vse igre dvoboja, tap na igralca njegovo kartico (posamično, dvojice, forma, medsebojni izidi).
- **Turnirji:** rekreativni in veteranski turnirji NTZS z razpisi in rezultati ([ntzs.si](https://ntzs.si/rekreativni-veteranski-namizni-tenis/)).
- **Novice:** objave s [klubske strani](https://www.ntk-skofije.si/objave/) in lestvica Top12.

**Jeziki:** slovenščina (privzeto), italijanščina in angleščina. Jezik izbereš v glavi aplikacije. Vsebina z virov in objave članov ostanejo v jeziku, v katerem so napisane.

Podatke lige, kluba in NTZS **vsake 3 ure samodejno osveži GitHub** (`.github/workflows/update.yml`).

---

## 1. del: aplikacija na GitHubu (~10 minut)

1. Na [github.com](https://github.com) klikni **New repository**. Ime naj bo `ntk-skofije`, izberi **Public** in klikni **Create repository**.
2. Klikni **uploading an existing file**. Razpakiraj ZIP in v okno povleci **vso vsebino** mape, tudi mapo `.github`. Spodaj klikni **Commit changes**.
   - Če mape `.github` ne vidiš, v Raziskovalcu vklopi *Pogled → Skriti elementi*.
3. Odpri **Settings → Actions → General → Workflow permissions**, izberi **Read and write permissions** in klikni **Save**.
4. Odpri **Settings → Pages**. Pod *Source* izberi **Deploy from a branch**, nato *Branch* **main** in **/ (root)** ter klikni **Save**.
5. Odpri **Actions → Osveži podatke → Run workflow**. Po ~2 minutah so podatki sveži.
6. Aplikacija je na naslovu **https://TVOJE-IME.github.io/ntk-skofije/**.

Do tu vse deluje razen zavihka **Klub**, ki potrebuje 2. del.

## 2. del: klubski zid (Firebase, brezplačno, ~20 minut)

Zid uporablja Googlov Firebase v brezplačnem paketu **Spark**. Bančna kartica ni potrebna.

**A. Projekt**
1. Na [console.firebase.google.com](https://console.firebase.google.com) klikni **Create a project**, ga poimenuj `ntk-skofije` in izklopi Google Analytics.

**B. Prijava s povezavo po e-pošti**
2. Odpri **Security → Authentication → Get started → Sign-in method → Email/Password**. Vklopi **Email/Password** in klikni **Save**. (Prijava s povezavo po e-pošti ni potrebna, ker je v brezplačnem paketu omejena na 5 e-poštnih sporočil na dan.)
3. Odpri **Authentication → Settings → Authorized domains → Add domain** in vpiši `TVOJE-IME.github.io`.

**C. Baza in varnostna pravila**
4. Odpri **Build → Firestore Database → Create database**. Za lokacijo izberi evropsko (npr. `eur3` ali `europe-west`) in **Production mode**.
5. V zavihku **Rules** zbriši vse, prilepi vsebino datoteke `firestore.rules` in klikni **Publish**.

**D. Povezava aplikacije s Firebaseom**
6. Klikni zobnik **Project settings → General → Your apps** in ikono **`</>`** (Web). Vpiši ime `NTK app` in klikni **Register app**.
7. Vrednosti iz prikazanega `firebaseConfig` (apiKey, authDomain, projectId …) prepiši v datoteko **`config.js`** na GitHubu: odpri datoteko, klikni svinčnik, popravi in klikni *Commit changes*. Te vrednosti niso skrivnost.
8. Odpri **Project settings → Cloud Messaging → Web Push certificates → Generate key pair**. Ključ prepiši v `config.js` kot `NTK_VAPID_KEY`.

**E. Obvestila na telefon (pošilja jih GitHub)**
9. Odpri **Project settings → Service accounts → Generate new private key**. Prenese se datoteka JSON. ⚠️ **To je skrivnost:** ne nalagaj je v repozitorij.
10. Na GitHubu odpri **Settings → Secrets and variables → Actions → New repository secret**. Za *Name* vpiši `FIREBASE_SERVICE_ACCOUNT`, v *Secret* prilepi **celotno vsebino** datoteke JSON in klikni **Add secret**. Datoteko nato izbriši z računalnika ali jo shrani v upravitelja gesel.
11. Naloga **Obvestila za klubski zid** odslej vsakih ~10 minut pošlje obvestila o novih objavah. GitHub lahko pri tem zamudi nekaj minut.

**F. Prvi upravitelj (ti)**
12. Odpri aplikacijo, pojdi na zavihek **Klub** → **Nova registracija**, vpiši e-naslov in geslo, nato ime.
13. V Firebase konzoli odpri **Firestore Database → members →** tvoj zapis. Polje `role` spremeni iz `pending` v **`admin`**.
14. Od zdaj nove člane potrjuješ kar v aplikaciji (Klub → *Upravljanje članov → Potrdi*). Upravitelj lahko briše in pripenja objave.

## Kako zid deluje za člane
- **Prijava:** član se prvič registrira z e-naslovom in geslom (zavihek *Nova registracija*), nato se samo prijavi. Pri pozabljenem geslu tapne *Pozabljeno geslo?* in dobi povezavo po e-pošti.
- Ob prvi prijavi član vpiše ime in počaka, da ga upravitelj potrdi.
- **Obvestila:** v zavihku Klub član tapne *Vklopi obvestila*. Na iPhonu to deluje šele, ko je aplikacija dodana na začetni zaslon (iOS 16.4 ali novejši).
- Slike se pred pošiljanjem pomanjšajo v telefonu, zato je klubski paket še vedno brezplačen.
- **Zasebnost:** imena in objave vidijo samo potrjeni člani, e-naslove pa samo upravitelji. Člani naj vedo, da so njihove objave vidne vsem članom. Upravitelj lahko vsako objavo izbriše.

## Vzdrževanje
- **Ročna osvežitev podatkov:** *Actions → Osveži podatke → Run workflow*.
- **Če kaj ne dela:** v zavihku *Actions* odpri zadnji zagon in poglej dnevnik. Na dnu aplikacije piše, kdaj so bili podatki nazadnje preverjeni.
- **Nova sezona na liga.si:** v `scripts/update.mjs` popravi `LIGA_URL`.
- **Po spremembi `index.html`, `app.js` ali `wall.js`:** v `sw.js` povečaj `VERSION` (npr. `ntk-v4`), da telefoni dobijo novo različico.
- GitHub v javnem repozitoriju ustavi samodejne naloge po 60 dneh brez sprememb. Med sezono se to ne zgodi, sicer jih znova vklopiš v zavihku *Actions*.

## Datoteke
| Datoteka | Namen |
|---|---|
| `index.html`, `app.js` | aplikacija |
| `i18n.js` | prevodi (SLO, ITA, ENG) |
| `wall.js`, `config.js`, `firestore.rules` | klubski zid (Firebase) |
| `manifest.webmanifest`, `sw.js`, `icons/` | namestitev na telefon, delovanje brez povezave, obvestila |
| `data/*.json` | podatki lige, kluba in NTZS ter igre vseh dvobojev (`dvoboji.json`); piše jih samodejna osvežitev |
| `scripts/update.mjs`, `scripts/extractors.cjs` | branje strani z nevidnim brskalnikom |
| `scripts/notify.mjs` | pošiljanje obvestil o novih objavah |
| `.github/workflows/` | urnika (podatki vsake 3 ure, obvestila vsakih 10 minut) |
