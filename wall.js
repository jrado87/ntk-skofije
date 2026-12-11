// Klubski zid: objave, komentarji in odzivi članov v živo (Firebase).
const FB = window.NTK_FB_BASE || 'https://www.gstatic.com/firebasejs/13.4.0/';
const cfg = window.NTK_FIREBASE || {};
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lang = () => (window.NTK && window.NTK.lang) || 'sl';
const T = () => window.I18N[lang()].w;
const LL = () => window.I18N[lang()];
const EMOJI = ['👍', '🏓', '🎉', '💪', '❤️'];
const TYPES = ['uspeh', 'najava', 'sestanek', 'turnir', 'sprememba', 'drugo'];
const EVENT_TYPES = ['najava', 'sestanek', 'turnir'];
const box = $('wall');

const S = { user: null, me: null, posts: [], filter: 'all', open: new Set(), comments: {}, unsubs: {}, images: {}, sentTo: null, composing: false, draftImg: null, pending: [], busy: false, typed: {} };

if (!cfg.apiKey || !cfg.projectId) {
  const show = () => { box.innerHTML = `<div class="card empty">${esc(T().notConfigured)}</div>`; $('homeEvents').innerHTML = ''; };
  show(); addEventListener('ntk:lang', show);
} else {
  start().catch(e => { console.error(e); box.innerHTML = `<div class="card empty">${esc(T().error)}</div>`; });
}

async function start() {
  box.innerHTML = `<div class="card empty">${esc(T().loading)}</div>`;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')
  ]);
  const app = initializeApp(cfg);
  const auth = A.getAuth(app);
  A.useDeviceLanguage(auth);
  const db = F.getFirestore(app);
  const { doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, collection, query, orderBy, limit, where, onSnapshot, serverTimestamp, increment, deleteField, FieldPath, Timestamp } = F;

  /* ---------- prijava z e-pošto ---------- */
  const linkUrl = location.origin + location.pathname + '#klub';
  async function finishLink(url) {
    if (!A.isSignInWithEmailLink(auth, url)) return false;
    let email = null;
    try { email = localStorage.getItem('ntk:email'); } catch {}
    if (!email) email = await askEmail();
    if (!email) return false;
    await A.signInWithEmailLink(auth, email, url);
    try { localStorage.removeItem('ntk:email'); } catch {}
    if (location.search) history.replaceState(null, '', location.pathname + '#klub');
    return true;
  }
  function askEmail() {
    return new Promise(res => {
      box.innerHTML = `<div class="card"><p>${esc(T().confirmEmail)}</p><form id="fConf" class="stackf"><input id="confEmail" type="email" autocomplete="email" required><button class="btn pri">${esc(T().save)}</button></form></div>`;
      $('fConf').onsubmit = e => { e.preventDefault(); res($('confEmail').value.trim()); };
    });
  }
  try { await finishLink(location.href); } catch (e) { console.warn(e); }

  /* ---------- stanje prijave ---------- */
  let unMe = null, unPosts = null, unPending = null;
  A.onAuthStateChanged(auth, user => {
    S.user = user;
    if (unMe) unMe(); if (unPosts) unPosts(); if (unPending) unPending();
    unMe = unPosts = unPending = null;
    Object.values(S.unsubs).forEach(u => u()); S.unsubs = {}; S.open.clear();
    S.meLoaded = false;
    if (!user) { S.me = null; render(); return; }
    unMe = onSnapshot(doc(db, 'members', user.uid), snap => {
      const was = S.me && S.me.role;
      S.me = snap.exists() ? snap.data() : null;
      const role = S.me && S.me.role;
      if ((role === 'member' || role === 'admin') && !unPosts) {
        unPosts = onSnapshot(query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(60)), qs => {
          S.posts = qs.docs.map(d => ({ id: d.id, ...d.data() }));
          renderFeed(); renderHomeEvents();
        }, err => { console.warn(err); });
      }
      if (role === 'admin' && !unPending) {
        unPending = onSnapshot(query(collection(db, 'members'), where('role', '==', 'pending')), qs => { S.pending = qs.docs.map(d => ({ id: d.id, ...d.data() })); renderAdmin(); });
      }
      if (!S.meLoaded || was !== role) { S.meLoaded = true; render(); }
    }, () => { S.meLoaded = true; render(); });
  });

  /* ---------- izris ---------- */
  function render() {
    const t = T();
    if (!S.user) {
      const reg = S.authMode === 'register';
      box.innerHTML = `<div class="card"><h3>${esc(t.loginH)}</h3><p class="muted">${esc(t.loginP)}</p>
        <div class="chips" id="aTabs"><button class="chip" data-v="login" aria-pressed="${!reg}">${esc(t.tabLogin)}</button><button class="chip" data-v="register" aria-pressed="${reg}">${esc(t.tabRegister)}</button></div>
        <form id="fAuth" class="stackcol">
          <input id="mail" type="email" autocomplete="email" placeholder="${esc(t.email)}" required value="${esc(S.lastEmail || '')}">
          <input id="pass" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="${esc(reg ? t.passwordNew : t.password)}" minlength="6" required>
          <button class="btn pri" id="authBtn">${esc(reg ? t.registerBtn : t.loginBtn)}</button>
        </form>
        ${reg ? '' : `<button class="linkbtn" id="forgot">${esc(t.forgot)}</button>`}
        <p class="small" id="mailMsg" role="status">${esc(S.authMsg || '')}</p></div>`;
      $('aTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.lastEmail = $('mail').value.trim(); S.authMode = b.dataset.v; S.authMsg = ''; render(); };
      const errText = err => {
        const c = (err && err.code) || '';
        if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return t.errWrong;
        if (/email-already-in-use/.test(c)) return t.errExists;
        if (/weak-password/.test(c)) return t.errWeak;
        if (/invalid-email/.test(c)) return t.errEmail;
        if (/too-many-requests/.test(c)) return t.errMany;
        return t.error;
      };
      $('fAuth').onsubmit = async e => {
        e.preventDefault();
        const email = $('mail').value.trim(), pass = $('pass').value;
        S.lastEmail = email; $('authBtn').disabled = true;
        try {
          if (reg) await A.createUserWithEmailAndPassword(auth, email, pass);
          else await A.signInWithEmailAndPassword(auth, email, pass);
          S.authMsg = ''; S.authMode = 'login';
        } catch (err) { console.warn(err); $('mailMsg').textContent = errText(err); $('authBtn').disabled = false; }
      };
      if ($('forgot')) $('forgot').onclick = async () => {
        const email = $('mail').value.trim();
        if (!email) { $('mail').focus(); $('mailMsg').textContent = t.errEmail; return; }
        try { await A.sendPasswordResetEmail(auth, email); $('mailMsg').textContent = t.resetSent(email); }
        catch (err) { console.warn(err); $('mailMsg').textContent = errText(err); }
      };
      $('homeEvents').innerHTML = '';
      return;
    }
    const head = `<div class="row whoami"><span class="small muted">${esc(t.hello(S.me ? S.me.name : S.user.email))}</span><button class="btn sm" id="out">${esc(t.logout)}</button></div>`;
    const bindOut = () => { $('out').onclick = () => A.signOut(auth); };
    if (!S.meLoaded) { box.innerHTML = head + `<div class="card empty">${esc(t.loading)}</div>`; bindOut(); return; }
    if (!S.me) {
      box.innerHTML = head + `<div class="card"><h3>${esc(t.nameH)}</h3><p class="muted">${esc(t.nameP)}</p><form id="fName" class="stackf"><input id="nm" maxlength="40" minlength="2" autocomplete="name" placeholder="${esc(t.name)}" required><button class="btn pri">${esc(t.save)}</button></form></div>`;
      bindOut();
      $('fName').onsubmit = async e => {
        e.preventDefault();
        try { await setDoc(doc(db, 'members', S.user.uid), { name: $('nm').value.trim(), email: S.user.email, role: 'pending', createdAt: serverTimestamp() }); }
        catch (err) { console.warn(err); alertMsg(t.error); }
      };
      return;
    }
    if (S.me.role === 'pending') { box.innerHTML = head + `<div class="card"><h3>${esc(t.pendingH)}</h3><p class="muted">${esc(t.pendingP)}</p></div>`; bindOut(); return; }
    if (S.me.role === 'blocked') { box.innerHTML = head + `<div class="card empty">${esc(t.blocked)}</div>`; bindOut(); return; }

    box.innerHTML = head + `<div id="notif"></div><div id="adminBox"></div>
      <div id="composer"></div>
      <div class="chips" id="wChips" role="group"></div>
      <div id="feed"><div class="card empty">${esc(t.loading)}</div></div>`;
    bindOut();
    renderNotif(); renderAdmin(); renderComposer(); renderFeed();
    $('wChips').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.filter = b.dataset.v; renderFeed(); };
  }

  function alertMsg(m) { const el = document.createElement('div'); el.className = 'toast'; el.textContent = m; document.body.appendChild(el); setTimeout(() => el.remove(), 3500); }
  const isMember = () => S.me && (S.me.role === 'member' || S.me.role === 'admin');

  /* ---------- nova objava ---------- */
  function renderComposer() {
    const el = $('composer'); if (!el) return;
    const t = T();
    if (!S.composing) { el.innerHTML = `<button class="btn pri wide" id="newBtn">+ ${esc(t.newPost)}</button>`; $('newBtn').onclick = () => { S.composing = true; S.ctype = S.ctype || 'uspeh'; renderComposer(); }; return; }
    const ev = EVENT_TYPES.includes(S.ctype);
    el.innerHTML = `<form class="card" id="fPost">
      <div class="chips" id="cTypes">${TYPES.map(ty => `<button type="button" class="chip" data-v="${ty}" aria-pressed="${S.ctype === ty}">${esc(t.types[ty])}</button>`).join('')}</div>
      <textarea id="pText" rows="4" maxlength="2000" placeholder="${esc(t.textPh)}" required>${esc(S.draftText || '')}</textarea>
      ${ev ? `<div class="two"><label class="small">${esc(t.when)}<input id="pWhen" type="datetime-local" value="${esc(S.draftWhen || '')}"></label><label class="small">${esc(t.where)}<input id="pWhere" maxlength="100" value="${esc(S.draftWhere || '')}"></label></div>` : ''}
      <div id="pImgPrev">${S.draftImg ? `<img src="${S.draftImg}" alt="" class="prev"><button type="button" class="btn sm" id="pImgDel">${esc(t.removePhoto)}</button>` : ''}</div>
      <div class="btns"><label class="btn"><input type="file" id="pImg" accept="image/*" hidden>${esc(t.addPhoto)}</label><span style="flex:1"></span>
      <button type="button" class="btn" id="pCancel">${esc(t.cancel)}</button><button class="btn pri" id="pGo">${esc(t.publish)}</button></div></form>`;
    const keep = () => { S.draftText = $('pText').value; if ($('pWhen')) { S.draftWhen = $('pWhen').value; S.draftWhere = $('pWhere').value; } };
    $('cTypes').onclick = e => { const b = e.target.closest('button'); if (!b) return; keep(); S.ctype = b.dataset.v; renderComposer(); };
    $('pCancel').onclick = () => { S.composing = false; S.draftText = S.draftWhen = S.draftWhere = ''; S.draftImg = null; renderComposer(); };
    if ($('pImgDel')) $('pImgDel').onclick = () => { keep(); S.draftImg = null; renderComposer(); };
    $('pImg').onchange = async e => { const f = e.target.files[0]; if (!f) return; keep(); try { S.draftImg = await shrink(f); renderComposer(); } catch { alertMsg(t.tooBig); } };
    $('fPost').onsubmit = async e => {
      e.preventDefault(); keep();
      const text = S.draftText.trim(); if (!text || S.busy) return;
      S.busy = true; $('pGo').disabled = true;
      try {
        const data = { uid: S.user.uid, name: S.me.name, type: S.ctype, text, createdAt: serverTimestamp(), pinned: false, reactions: {}, commentCount: 0, notified: false };
        if (EVENT_TYPES.includes(S.ctype)) {
          if (S.draftWhen) data.eventAt = Timestamp.fromDate(new Date(S.draftWhen));
          if (S.draftWhere && S.draftWhere.trim()) data.place = S.draftWhere.trim().slice(0, 100);
        }
        if (S.draftImg) { const im = await addDoc(collection(db, 'images'), { uid: S.user.uid, data: S.draftImg, createdAt: serverTimestamp() }); data.imageId = im.id; S.images[im.id] = S.draftImg; }
        await addDoc(collection(db, 'posts'), data);
        S.composing = false; S.ctype = null; S.draftText = S.draftWhen = S.draftWhere = ''; S.draftImg = null; renderComposer();
      } catch (err) { console.warn(err); alertMsg(t.error); $('pGo').disabled = false; }
      S.busy = false;
    };
  }

  // pomanjšaj sliko v telefonu (JPEG, največ 1280 px, pod ~900 kB)
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
      for (const [max, q] of [[1280, 0.78], [1024, 0.68], [800, 0.6]]) {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const d = c.toDataURL('image/jpeg', q);
        if (d.length < 900000) return d;
      }
      throw new Error('too big');
    } finally { URL.revokeObjectURL(url); }
  }

  /* ---------- zid ---------- */
  const tsDate = v => v && v.toDate ? v.toDate() : null;
  function ago(d) {
    if (!d) return '';
    const rtf = new Intl.RelativeTimeFormat(LL().locale, { numeric: 'auto' });
    const s = (d - Date.now()) / 1000, a = Math.abs(s);
    if (a < 60) return rtf.format(0, 'second');
    if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
    if (a < 7 * 86400) return rtf.format(Math.round(s / 86400), 'day');
    return d.toLocaleDateString(LL().locale, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  }
  const fmtEvent = d => d.toLocaleString(LL().locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const linkify = s => esc(s).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);

  function renderFeed() {
    const feed = $('feed'); if (!feed) return;
    const t = T();
    feed.querySelectorAll('.cform input').forEach(i => { S.typed[i.id] = i.value; });
    $('wChips').innerHTML = Object.entries(t.filters).map(([v, l]) => `<button class="chip" data-v="${v}" aria-pressed="${S.filter === v}">${esc(l)}</button>`).join('');
    let P = S.posts.slice();
    if (S.filter === 'uspeh') P = P.filter(p => p.type === 'uspeh');
    else if (S.filter === 'dogodki') P = P.filter(p => EVENT_TYPES.includes(p.type));
    else if (S.filter === 'sprememba') P = P.filter(p => p.type === 'sprememba');
    P.sort((a, b) => (b.pinned === true) - (a.pinned === true));
    feed.innerHTML = P.length ? P.map(postHtml).join('') : `<div class="card empty">${esc(t.empty)}</div>`;
    P.forEach(p => { if (p.imageId) loadImage(p.imageId); if (S.open.has(p.id)) renderComments(p.id); });
  }

  function postHtml(p) {
    const t = T(), mine = p.uid === S.user.uid, admin = S.me.role === 'admin';
    const ev = tsDate(p.eventAt);
    const counts = {}; Object.values(p.reactions || {}).forEach(e => { counts[e] = (counts[e] || 0) + 1; });
    const myR = (p.reactions || {})[S.user.uid];
    const n = p.commentCount || 0;
    return `<article class="card wpost${p.pinned ? ' pin' : ''}" data-id="${esc(p.id)}">
      <div class="row"><div><strong>${esc(p.name)}</strong> <span class="tag t-${esc(p.type)}">${esc(t.types[p.type] || p.type)}</span>${p.pinned ? ` <span class="tag hot">${esc(t.pinned)}</span>` : ''}<div class="small muted">${esc(ago(tsDate(p.createdAt)))}</div></div>
      ${mine || admin ? `<details class="menu"><summary aria-label="…">⋯</summary><div>${admin ? `<button class="btn sm" data-a="pin">${esc(p.pinned ? t.unpin : t.pin)}</button>` : ''}<button class="btn sm" data-a="del">${esc(t.del)}</button></div></details>` : ''}</div>
      ${ev || p.place ? `<div class="evbox">${ev ? `<strong>${esc(fmtEvent(ev))}</strong>` : ''}${p.place ? `<span>${esc(p.place)}</span>` : ''}</div>` : ''}
      <p class="wtext">${linkify(p.text)}</p>
      ${p.imageId ? `<div class="wimg" id="img-${esc(p.imageId)}">${S.images[p.imageId] ? `<img src="${S.images[p.imageId]}" alt="">` : ''}</div>` : ''}
      <div class="react">${EMOJI.map(e => `<button class="rbtn" data-a="r" data-e="${e}" aria-pressed="${myR === e}">${e}${counts[e] ? ` <b>${counts[e]}</b>` : ''}</button>`).join('')}
      <button class="rbtn ctog" data-a="c" aria-expanded="${S.open.has(p.id)}">${esc(n ? t.comments(n) : t.comment)}</button></div>
      <div class="cbox" id="c-${esc(p.id)}" ${S.open.has(p.id) ? '' : 'hidden'}></div></article>`;
  }

  async function loadImage(id) {
    if (S.images[id] === undefined) {
      S.images[id] = null;
      try { const s = await getDoc(doc(db, 'images', id)); const d = s.exists() ? s.data().data : ''; S.images[id] = /^data:image\//.test(d) ? d : ''; } catch { S.images[id] = ''; }
    }
    const el = $('img-' + id);
    if (el && S.images[id] && !el.firstChild) el.innerHTML = `<img src="${S.images[id]}" alt="">`;
  }

  box.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b || !isMember()) return;
    const art = b.closest('.wpost'); if (!art) return;
    const id = art.dataset.id, p = S.posts.find(x => x.id === id); if (!p) return;
    const ref = doc(db, 'posts', id), t = T();
    try {
      if (b.dataset.a === 'r') {
        const cur = (p.reactions || {})[S.user.uid];
        await updateDoc(ref, new FieldPath('reactions', S.user.uid), cur === b.dataset.e ? deleteField() : b.dataset.e);
      } else if (b.dataset.a === 'c') {
        if (S.open.has(id)) { S.open.delete(id); if (S.unsubs[id]) { S.unsubs[id](); delete S.unsubs[id]; } }
        else S.open.add(id);
        renderFeed();
      } else if (b.dataset.a === 'pin') {
        await updateDoc(ref, { pinned: !p.pinned });
      } else if (b.dataset.a === 'del') {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = t.yes; return; }
        if (p.imageId) { try { await deleteDoc(doc(db, 'images', p.imageId)); } catch {} }
        await deleteDoc(ref);
      } else if (b.dataset.a === 'cdel') {
        await deleteDoc(doc(db, 'posts', id, 'comments', b.dataset.c));
        await updateDoc(ref, { commentCount: increment(-1) });
      }
    } catch (err) { console.warn(err); alertMsg(t.error); }
  });

  function renderComments(id) {
    const el = $('c-' + id); if (!el) return;
    const t = T(), admin = S.me.role === 'admin';
    const draw = () => {
      const C = S.comments[id] || [];
      const el2 = $('c-' + id); if (!el2) return;
      const cur = $('ci-' + id);
      const typed = cur ? cur.value : (S.typed['ci-' + id] || '');
      el2.innerHTML = C.map(c => `<div class="cm"><strong>${esc(c.name)}</strong> <span class="small muted">${esc(ago(tsDate(c.createdAt)))}</span>
        ${c.uid === S.user.uid || admin ? `<button class="linkbtn" data-a="cdel" data-c="${esc(c.id)}">${esc(t.del)}</button>` : ''}<div>${linkify(c.text)}</div></div>`).join('') +
        `<form class="cform" data-p="${esc(id)}"><input id="ci-${esc(id)}" maxlength="1000" placeholder="${esc(t.commentPh)}" value="${esc(typed)}"><button class="btn pri sm">${esc(t.send2)}</button></form>`;
    };
    if (!S.unsubs[id]) {
      S.unsubs[id] = onSnapshot(query(collection(db, 'posts', id, 'comments'), orderBy('createdAt', 'asc'), limit(200)), qs => {
        S.comments[id] = qs.docs.map(d => ({ id: d.id, ...d.data() })); draw();
      });
    }
    draw();
  }
  box.addEventListener('submit', async e => {
    const f = e.target.closest('.cform'); if (!f) return;
    e.preventDefault();
    const id = f.dataset.p, inp = $('ci-' + id), text = inp.value.trim(); if (!text) return;
    inp.value = ''; S.typed['ci-' + id] = '';
    try {
      await addDoc(collection(db, 'posts', id, 'comments'), { uid: S.user.uid, name: S.me.name, text, createdAt: serverTimestamp() });
      await updateDoc(doc(db, 'posts', id), { commentCount: increment(1) });
    } catch (err) { console.warn(err); inp.value = text; alertMsg(T().error); }
  });

  /* ---------- upravljanje članov ---------- */
  function renderAdmin() {
    const el = $('adminBox'); if (!el) return;
    if (!S.me || S.me.role !== 'admin') { el.innerHTML = ''; return; }
    const t = T();
    el.innerHTML = `<details class="card" ${S.pending.length ? 'open' : ''}><summary><strong>${esc(t.admin)}</strong> · <span class="small">${esc(t.pendingN(S.pending.length))}</span></summary>
      ${S.pending.length ? S.pending.map(m => `<div class="row lrow"><div><strong>${esc(m.name)}</strong><div class="small muted">${esc(m.email)}</div></div><div class="btns" style="margin:0"><button class="btn pri sm" data-m="${esc(m.id)}" data-r="member">${esc(t.approve)}</button><button class="btn sm" data-m="${esc(m.id)}" data-r="blocked">${esc(t.block)}</button></div></div>`).join('') : `<p class="muted small">${esc(t.noPending)}</p>`}</details>`;
    el.onclick = async e => { const b = e.target.closest('[data-m]'); if (!b) return; b.disabled = true; try { await updateDoc(doc(db, 'members', b.dataset.m), { role: b.dataset.r }); } catch (err) { console.warn(err); alertMsg(t.error); b.disabled = false; } };
  }

  /* ---------- obvestila ---------- */
  async function renderNotif() {
    const el = $('notif'); if (!el) return;
    const t = T();
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone) { el.innerHTML = `<p class="small muted">${esc(t.notifIos)}</p>`; return; }
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !window.NTK_VAPID_KEY) { el.innerHTML = ''; return; }
    if (Notification.permission === 'denied') { el.innerHTML = `<p class="small muted">${esc(t.notifDenied)}</p>`; return; }
    if (Notification.permission === 'granted') { el.innerHTML = `<p class="small muted">✓ ${esc(t.notifOk)}</p>`; registerToken().catch(() => {}); return; }
    el.innerHTML = `<button class="btn wide" id="notifBtn">🔔 ${esc(t.notifOn)}</button>`;
    $('notifBtn').onclick = async () => { const r = await Notification.requestPermission(); if (r === 'granted') await registerToken().catch(err => { console.warn(err); alertMsg(t.error); }); renderNotif(); };
  }
  async function registerToken() {
    const M = await import(FB + 'firebase-messaging.js');
    if (!(await M.isSupported())) return;
    const reg = await navigator.serviceWorker.ready;
    const token = await M.getToken(M.getMessaging(app), { vapidKey: window.NTK_VAPID_KEY, serviceWorkerRegistration: reg });
    if (!token) return;
    const base = { uid: S.user.uid, lang: lang(), updatedAt: serverTimestamp() };
    const g = window.NTK && window.NTK.grp;
    // skupina za opomnik pred klubskim turnirjem; če stara pravila tega še ne dovolijo, zapiše brez nje
    try { await setDoc(doc(db, 'tokens', token), g ? { ...base, grp: g } : base); }
    catch (e) { if (g) await setDoc(doc(db, 'tokens', token), base); else throw e; }
  }

  /* ---------- dogodki na prvi strani ---------- */
  function renderHomeEvents() {
    const el = $('homeEvents'); if (!el) return;
    const now = Date.now() - 2 * 36e5;
    const E = S.posts.filter(p => tsDate(p.eventAt) && tsDate(p.eventAt) >= now).sort((a, b) => tsDate(a.eventAt) - tsDate(b.eventAt)).slice(0, 3);
    el.innerHTML = E.length ? `<div class="card"><div class="row"><h3>${esc(T().events)}</h3><a class="small" href="#klub">${esc(LL().all)}</a></div>${E.map(p => { const d = tsDate(p.eventAt); return `<div class="item"><div class="dt soon"><b>${d.getDate()}</b><span>${esc(LL().months[d.getMonth()])}</span><span>${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</span></div><div><span class="tag t-${esc(p.type)}">${esc(T().types[p.type])}</span><div>${esc(p.text.length > 120 ? p.text.slice(0, 118) + '…' : p.text)}</div><div class="small muted">${esc(p.place || '')}</div></div></div>`; }).join('')}</div>` : '';
  }

  addEventListener('ntk:grp', () => { if (S.user && typeof Notification !== 'undefined' && Notification.permission === 'granted') registerToken().catch(() => {}); });
  addEventListener('ntk:lang', () => { render(); renderHomeEvents(); if (S.user && typeof Notification !== 'undefined' && Notification.permission === 'granted') registerToken().catch(() => {}); });
  render();
}
