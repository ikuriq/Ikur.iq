import './style.css';
import { createClient } from '@supabase/supabase-js';
import { renderCalculator } from './calculator.js';
import { h, icon, esc, avatar, ago, clock, dayLabel, mmss, toast, sheet } from './ui.js';
import * as E2E from './crypto.js';
import { startCall, handleSignal, inCall } from './calls.js';

const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'calc-state' },
  realtime: { params: { eventsPerSecond: 20 } },
});
const EMAIL_DOMAIN = 'ikur.iq';
const APP_URL = 'https://ikuriq.github.io/Ikur.iq/';
const NATIVE = !!window.Capacitor?.isNativePlatform?.();
const LOCK_AFTER_MS = 90_000;

const root = document.getElementById('app');
const S = {
  unlocked: false, me: null, identity: null, convs: new Map(), // id -> { id, peer, last, unread, lastAt }
  current: null, channels: new Map(), dbChannel: null, online: new Set(), media: new Map(),
};

// ===================================================================== lock / unlock
const store = {
  get code() { try { return JSON.parse(localStorage.getItem('calc-mem')); } catch { return null; } },
  set code(v) { localStorage.setItem('calc-mem', JSON.stringify(v)); },
};

function showCalculator() {
  S.unlocked = false;
  root.innerHTML = '';
  renderCalculator(root, { onSecret: tryUnlock });
}

async function tryUnlock(code) {
  const saved = store.code;
  if (!saved) return false;
  const { hash } = await E2E.hashCode(code, saved.salt);
  if (hash !== saved.hash) return false;
  await enterApp();
  return true;
}

function lock() {
  if (!S.unlocked || inCall()) return;
  S.current = null;
  for (const url of S.media.values()) URL.revokeObjectURL(url);
  S.media.clear();
  E2E.forgetKeys();
  showCalculator();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) lock(); });
window.addEventListener('pagehide', lock);
let idleTimer;
const bumpIdle = () => { clearTimeout(idleTimer); if (S.unlocked) idleTimer = setTimeout(lock, LOCK_AFTER_MS); };
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, bumpIdle, { passive: true }));

// ===================================================================== first run: choose code
function setupScreen() {
  root.innerHTML = '';
  const shell = h(`<div class="shell"><div class="screen fade-in">
    <div class="hero">
      <h2>رسائلك<br><span class="pill-title">مخفيّة وآمنة</span></h2>
      <div class="gold-rule"></div>
      <p>اختر رمزاً سرياً من 4 إلى 8 أرقام. بعد ذلك سيظهر التطبيق كآلة حاسبة عادية، ولفتحه اكتب الرمز ثم اضغط <b>=</b></p>
      <div class="pin-dots"></div>
      <div class="err"></div>
      <div class="pin-pad"></div>
      <button class="btn" style="width:220px" disabled>متابعة</button>
    </div></div></div>`);
  root.append(shell);
  const dots = shell.querySelector('.pin-dots'), pad = shell.querySelector('.pin-pad'), go = shell.querySelector('.btn'), err = shell.querySelector('.err'), p = shell.querySelector('p');
  let pin = '', first = null;
  const draw = () => {
    dots.innerHTML = Array.from({ length: Math.max(4, pin.length) }, (_, i) => `<span class="${i < pin.length ? 'on' : ''}"></span>`).join('');
    go.disabled = pin.length < 4;
  };
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].forEach((k) => {
    const b = h(`<button ${k ? '' : 'style="visibility:hidden"'}>${k}</button>`);
    b.onclick = () => { err.textContent = ''; pin = k === '⌫' ? pin.slice(0, -1) : pin.length < 8 ? pin + k : pin; draw(); };
    pad.append(b);
  });
  go.onclick = async () => {
    if (first === null) { first = pin; pin = ''; p.textContent = 'أعد كتابة الرمز للتأكيد'; go.textContent = 'تأكيد'; draw(); return; }
    if (pin !== first) { err.textContent = 'الرمزان غير متطابقين، حاول مجدداً'; first = null; pin = ''; go.textContent = 'متابعة'; p.textContent = 'اختر رمزاً سرياً من 4 إلى 8 أرقام'; draw(); return; }
    store.code = await E2E.hashCode(pin);
    toast('تم حفظ الرمز. تذكّره جيداً');
    await enterApp();
  };
  draw();
}

// ===================================================================== auth
function authScreen() {
  root.innerHTML = '';
  let mode = 'signup';
  const shell = h(`<div class="shell"><div class="screen fade-in"><div class="scroll"><div class="hero">
      <h2>ندير رسائلك<br><span class="pill-title">وانت مرتاح</span></h2>
      <div class="gold-rule"></div>
      <p>تشفير كامل بين الطرفين · صور · صوت · مكالمات</p>
      <form class="card" autocomplete="off">
        <input class="field ltr" name="u" placeholder="اسم المستخدم (إنجليزي)" autocapitalize="none" autocorrect="off" spellcheck="false" required>
        <input class="field" name="n" placeholder="الاسم الظاهر">
        <input class="field ltr" name="p" type="password" placeholder="كلمة المرور (8 أحرف على الأقل)" required minlength="8">
        <div class="err"></div>
        <button class="btn" type="submit">إنشاء حساب</button>
        <button class="link" type="button">لديك حساب؟ سجّل الدخول</button>
      </form>
    </div></div></div></div>`);
  root.append(shell);
  const f = shell.querySelector('form'), err = f.querySelector('.err'), submit = f.querySelector('[type=submit]'), sw = f.querySelector('.link');
  const setMode = (m) => {
    mode = m;
    f.n.classList.toggle('hidden', m === 'login');
    submit.textContent = m === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب';
    sw.textContent = m === 'login' ? 'ليس لديك حساب؟ أنشئ واحداً' : 'لديك حساب؟ سجّل الدخول';
    err.textContent = '';
  };
  sw.onclick = () => setMode(mode === 'login' ? 'signup' : 'login');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const username = f.u.value.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(username)) { err.textContent = 'اسم المستخدم: 3-20 حرفاً إنجليزياً أو أرقاماً أو _'; return; }
    submit.disabled = true; err.textContent = '';
    const email = `${username}@${EMAIL_DOMAIN}`;
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password: f.p.value });
        if (error) throw error;
        if (!data.session) throw new Error('يجب تعطيل "Confirm email" في إعدادات Supabase أولاً');
        await ensureProfile(data.user, username, f.n.value.trim() || username);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password: f.p.value });
        if (error) throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة');
        await ensureProfile(data.user);
      }
      await startApp();
    } catch (ex) {
      err.textContent = ex.message?.includes('already registered') ? 'اسم المستخدم محجوز' : ex.message || 'حدث خطأ';
    } finally { submit.disabled = false; }
  };
}

async function ensureProfile(user, username, displayName) {
  S.identity = await E2E.getIdentity(user.id);
  const { data: existing } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (!existing) {
    const { data, error } = await supabase.from('profiles')
      .insert({ id: user.id, username, display_name: displayName, public_key: S.identity.publicJwk }).select().single();
    if (error) throw error;
    S.me = data;
  } else {
    S.me = existing;
    if (existing.public_key?.x !== S.identity.publicJwk.x) {
      // New device / reinstalled: publish this device's key. Older messages stay unreadable here by design.
      const { data } = await supabase.from('profiles').update({ public_key: S.identity.publicJwk }).eq('id', user.id).select().single();
      S.me = data;
      setTimeout(() => toast('جهاز جديد: الرسائل القديمة لا تُقرأ هنا'), 800);
    }
  }
}

// ===================================================================== app start
async function enterApp() {
  S.unlocked = true; bumpIdle();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return authScreen();
  try {
    if (!S.me) await ensureProfile(session.user);
    await startApp();
  } catch (e) {
    console.error(e);
    authScreen();
  }
}

async function startApp() {
  root.innerHTML = '';
  root.append(h('<div class="shell"></div>'));
  supabase.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', S.me.id).then(() => {});
  supabase.rpc('purge_expired').then(() => {});
  await supabase.realtime.setAuth();
  if (!S.dbChannel) subscribeDb();
  await loadConversations();
  inbox();
}

const shell = () => root.querySelector('.shell');

// ===================================================================== data
async function convKey(conv) {
  return E2E.conversationKey(S.identity.privateKey, conv.peer.public_key, conv.id);
}

async function decrypt(conv, m) {
  try {
    return await E2E.open(await convKey(conv), m.ciphertext, m.iv);
  } catch {
    return { t: 'locked' };
  }
}

async function loadConversations() {
  const { data: mine } = await supabase.from('conversation_members').select('conversation_id').eq('user_id', S.me.id);
  const ids = (mine || []).map((r) => r.conversation_id);
  if (!ids.length) return;
  const [{ data: members }, { data: convs }] = await Promise.all([
    supabase.from('conversation_members').select('conversation_id, profiles(*)').in('conversation_id', ids).neq('user_id', S.me.id),
    supabase.from('conversations').select('*').in('id', ids),
  ]);
  for (const m of members || []) {
    const c = convs.find((x) => x.id === m.conversation_id);
    const prev = S.convs.get(m.conversation_id);
    S.convs.set(m.conversation_id, { id: m.conversation_id, peer: m.profiles, lastAt: c?.last_message_at, last: prev?.last, unread: prev?.unread || 0 });
  }
  await Promise.all([...S.convs.values()].map(async (conv) => {
    const { data } = await supabase.from('messages').select('*').eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(20);
    if (data?.[0]) conv.last = { ...(await decrypt(conv, data[0])), mine: data[0].sender_id === S.me.id, at: data[0].created_at, read: !!data[0].read_at };
    conv.unread = (data || []).filter((m) => m.sender_id !== S.me.id && !m.read_at).length;
    joinConvChannel(conv);
  }));
}

function subscribeDb() {
  S.dbChannel = supabase.channel('db-messages')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async ({ new: m }) => {
      let conv = S.convs.get(m.conversation_id);
      if (!conv) { await loadConversations(); conv = S.convs.get(m.conversation_id); if (!conv) return; }
      let body = await decrypt(conv, m);
      if (body.t === 'locked' && m.sender_id !== S.me.id) {
        // The sender may have a new key: refresh their profile and retry once.
        const { data } = await supabase.from('profiles').select('*').eq('id', m.sender_id).single();
        if (data) { conv.peer = data; body = await decrypt(conv, m); }
      }
      conv.last = { ...body, mine: m.sender_id === S.me.id, at: m.created_at, read: false };
      conv.lastAt = m.created_at;
      if (S.current?.id === conv.id) {
        S.current.add(m, body);
        if (m.sender_id !== S.me.id && !document.hidden) supabase.rpc('mark_read', { conv: conv.id }).then(() => {});
      } else if (m.sender_id !== S.me.id) {
        conv.unread++;
        if (S.unlocked && navigator.vibrate) navigator.vibrate(30);
      }
      if (!S.current) inbox(true);
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, ({ new: m }) => {
      if (m.read_at && m.sender_id === S.me.id) {
        const conv = S.convs.get(m.conversation_id);
        if (conv?.last) conv.last.read = true;
        if (S.current?.id === m.conversation_id) S.current.seen(m.id);
      }
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' }, ({ old }) => {
      if (S.current) S.current.remove(old.id);
    })
    .subscribe();
}

function joinConvChannel(conv) {
  if (S.channels.has(conv.id)) return;
  const ch = supabase.channel(`conv:${conv.id}`, { config: { private: true, presence: { key: S.me.id }, broadcast: { self: false } } });
  ch.on('broadcast', { event: 'typing' }, ({ payload }) => {
    if (payload.from !== S.me.id && S.current?.id === conv.id) S.current.typing();
  });
  ch.on('broadcast', { event: 'call' }, ({ payload }) => {
    if (!S.unlocked) return;
    handleSignal(callCtx(conv), payload);
  });
  ch.on('presence', { event: 'sync' }, () => {
    const here = Object.keys(ch.presenceState());
    if (here.includes(conv.peer.id)) S.online.add(conv.peer.id); else S.online.delete(conv.peer.id);
    if (S.current?.id === conv.id) S.current.status();
    else if (!S.current) inbox(true);
  });
  ch.subscribe((status) => { if (status === 'SUBSCRIBED') ch.track({ at: Date.now() }); });
  S.channels.set(conv.id, ch);
}

function callCtx(conv) {
  return {
    me: S.me, peer: conv.peer, shell: shell(),
    channel: () => S.channels.get(conv.id),
    log: (kind, status, dur) => sendMessage(conv, { t: 'call', kind, status, dur: Math.round(dur) }),
  };
}

async function sendMessage(conv, body) {
  const ttl = Number(localStorage.getItem('ttl:' + conv.id) || 0);
  const sealed = await E2E.seal(await convKey(conv), body);
  const row = { conversation_id: conv.id, sender_id: S.me.id, ...sealed };
  if (ttl) row.expires_at = new Date(Date.now() + ttl * 1000).toISOString();
  const { error } = await supabase.from('messages').insert(row);
  if (error) { toast('تعذّر الإرسال'); throw error; }
}

async function uploadEncrypted(conv, blob) {
  const sealed = await E2E.sealFile(blob);
  const path = `${conv.id}/${crypto.randomUUID()}`;
  const { error } = await supabase.storage.from('media').upload(path, sealed.data, { contentType: 'application/octet-stream' });
  if (error) throw error;
  return { path, key: sealed.key, iv: sealed.iv };
}

async function mediaUrl(body) {
  if (S.media.has(body.path)) return S.media.get(body.path);
  const { data, error } = await supabase.storage.from('media').download(body.path);
  if (error) throw error;
  const blob = await E2E.openFile(await data.arrayBuffer(), body.key, body.iv, body.mime);
  const url = URL.createObjectURL(blob);
  S.media.set(body.path, url);
  return url;
}

// Re-encode photos: shrinks them and strips EXIF data such as GPS location.
async function compressImage(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
  return { blob, w: c.width, h: c.height };
}

function preview(last) {
  if (!last) return 'ابدأ المحادثة';
  const who = last.mine ? 'أنت: ' : '';
  const text = {
    text: last.body, image: '📷 صورة', voice: '🎤 رسالة صوتية', sys: last.body, locked: '🔒 رسالة مشفّرة',
    call: last.kind === 'video' ? '📹 مكالمة فيديو' : '📞 مكالمة صوتية',
  }[last.t] || '';
  return who + text;
}

// ===================================================================== inbox
function inbox(refreshOnly = false) {
  if (refreshOnly && !root.querySelector('.inbox')) return;
  S.current = null;
  const list = [...S.convs.values()].sort((a, b) => new Date(b.lastAt || 0) - new Date(a.lastAt || 0));
  const old = root.querySelector('.inbox');
  const scr = h(`<div class="screen inbox ${old ? '' : 'slide-in'}">
    <div class="topbar">
      <div class="brand"><b>${esc(S.me.username)}</b><i></i></div>
      <button class="icon-btn" data-a="settings" aria-label="الإعدادات">${icon('lock')}</button>
      <button class="icon-btn" data-a="new" aria-label="رسالة جديدة">${icon('edit')}</button>
    </div>
    <div class="scroll">
      <label class="search">${icon('search')}<input placeholder="بحث" data-a="filter"></label>
      <div class="section-label"><span>الرسائل</span></div>
      <div class="list"></div>
    </div>
  </div>`);
  const box = scr.querySelector('.list');
  const draw = (q = '') => {
    box.innerHTML = '';
    const items = list.filter((c) => !q || (c.peer.username + c.peer.display_name).toLowerCase().includes(q.toLowerCase()));
    if (!items.length) {
      box.append(h(`<div class="empty">${icon('chat')}<b>لا توجد محادثات بعد</b><span>اضغط ${icon('edit', 'style="display:inline;width:16px;height:16px;vertical-align:-3px"')} وابحث عن اسم مستخدم صديقك لبدء محادثة مشفّرة</span></div>`));
      return;
    }
    for (const c of items) {
      const name = c.peer.display_name || c.peer.username;
      const r = h(`<button class="row ${c.unread ? 'unread' : ''}">
        ${avatar(name, 56, { ring: !!c.unread, online: S.online.has(c.peer.id) })}
        <div class="meta"><div class="name">${esc(name)}</div><div class="sub">${esc(preview(c.last))}${c.lastAt ? ' · ' + ago(c.lastAt) : ''}</div></div>
        ${c.unread ? '<i class="dot"></i>' : ''}
      </button>`);
      r.onclick = () => openChat(c);
      box.append(r);
    }
  };
  draw();
  scr.querySelector('[data-a=filter]').oninput = (e) => draw(e.target.value);
  scr.querySelector('[data-a=new]').onclick = newChat;
  scr.querySelector('[data-a=settings]').onclick = settings;
  if (old) old.replaceWith(scr); else { shell().innerHTML = ''; shell().append(scr); }
}

async function newChat() {
  const el = h(`<div class="overlay"><div class="sheet"><div class="grabber"></div><h3>رسالة جديدة</h3>
    <form style="display:flex;flex-direction:column;gap:10px">
      <input class="field ltr" name="u" placeholder="username" autocapitalize="none" autocorrect="off" spellcheck="false">
      <div class="err"></div>
      <button class="btn">بدء المحادثة</button>
      <p class="hint">اسم المستخدم الخاص بك: <b dir="ltr">${esc(S.me.username)}</b> — أرسله لصديقك ليجدك.</p>
    </form></div></div>`);
  el.onclick = (e) => { if (e.target === el) el.remove(); };
  shell().append(el);
  const f = el.querySelector('form');
  f.u.focus();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const u = f.u.value.trim().toLowerCase();
    const err = f.querySelector('.err');
    if (u === S.me.username) { err.textContent = 'هذا اسمك أنت'; return; }
    const { data: peer } = await supabase.from('profiles').select('*').eq('username', u).maybeSingle();
    if (!peer) { err.textContent = 'لا يوجد مستخدم بهذا الاسم'; return; }
    if (!peer.public_key) { err.textContent = 'هذا المستخدم لم يُكمل الإعداد بعد'; return; }
    const { data: id, error } = await supabase.rpc('open_conversation', { other: peer.id });
    if (error) { err.textContent = 'تعذّر إنشاء المحادثة'; return; }
    let conv = S.convs.get(id);
    if (!conv) { conv = { id, peer, unread: 0, lastAt: new Date().toISOString() }; S.convs.set(id, conv); joinConvChannel(conv); }
    el.remove();
    openChat(conv);
  };
}

async function settings() {
  const fp = await E2E.fingerprint(S.identity.publicJwk);
  const choice = await sheet('الخصوصية والأمان', [
    { id: 'share', icon: 'share', label: 'دعوة صديق', value: 'رابط التطبيق' },
    { id: 'code', icon: 'key', label: 'تغيير الرمز السري' },
    { id: 'fp', icon: 'shield', label: 'بصمة جهازك', value: fp.slice(0, 9) + '…' },
    { id: 'lock', icon: 'lock', label: 'قفل الآن (العودة للحاسبة)' },
    { id: 'logout', icon: 'out', label: 'تسجيل الخروج ومسح هذا الجهاز', red: true },
  ]);
  if (choice === 'lock') lock();
  if (choice === 'share') {
    const text = `حمّل التطبيق من هذا الرابط:\n${APP_URL}calculator.apk\nواسمي فيه: ${S.me.username}`;
    if (navigator.share) navigator.share({ text }).catch(() => {});
    else { await navigator.clipboard?.writeText(text); toast('تم نسخ الدعوة'); }
  }
  if (choice === 'fp') {
    await sheet('بصمة التشفير لجهازك', [{ id: 'x', label: fp }]);
  }
  if (choice === 'code') {
    localStorage.removeItem('calc-mem');
    setupScreen();
  }
  if (choice === 'logout') {
    const sure = await sheet('سيُحذف مفتاح التشفير من هذا الجهاز ولن تُقرأ الرسائل القديمة هنا مجدداً', [
      { id: 'yes', label: 'نعم، سجّل الخروج', red: true }, { id: 'no', label: 'إلغاء' }]);
    if (sure !== 'yes') return;
    await supabase.auth.signOut();
    await E2E.idbClear();
    localStorage.clear();
    location.reload();
  }
}

// ===================================================================== conversation
async function openChat(conv) {
  // Refresh the peer's profile (their key may have changed)
  supabase.from('profiles').select('*').eq('id', conv.peer.id).single().then(({ data }) => { if (data) conv.peer = data; });
  const name = conv.peer.display_name || conv.peer.username;
  const scr = h(`<div class="screen slide-in">
    <div class="topbar chat-head">
      <button class="icon-btn" data-a="back" aria-label="رجوع">${icon('back')}</button>
      <button class="who" data-a="info">${avatar(name, 38)}<div><b>${esc(name)}</b><small class="st"></small></div></button>
      <button class="icon-btn" data-a="audio" aria-label="اتصال">${icon('phone')}</button>
      <button class="icon-btn" data-a="video" aria-label="فيديو">${icon('video')}</button>
    </div>
    <div class="scroll"><div class="lock-note">🔒 الرسائل والمكالمات مشفّرة بين الطرفين. لا أحد غيركما يستطيع قراءتها، ولا حتى الخادم.</div><div class="msgs"></div></div>
    <form class="composer">
      <div class="composer-pill">
        <button type="button" class="cam" data-a="camera" aria-label="كاميرا">${icon('camera')}</button>
        <textarea rows="1" placeholder="مراسلة…" enterkeyhint="send"></textarea>
        <button type="button" class="icon-btn" data-a="mic" aria-label="تسجيل صوتي">${icon('mic')}</button>
        <button type="button" class="icon-btn" data-a="gallery" aria-label="صورة">${icon('image')}</button>
        <button type="submit" class="send hidden">إرسال</button>
      </div>
      <input type="file" accept="image/*" capture="environment" class="hidden" data-f="camera">
      <input type="file" accept="image/*" multiple class="hidden" data-f="gallery">
    </form>
  </div>`);
  shell().innerHTML = '';
  shell().append(scr);
  const scroller = scr.querySelector('.scroll'), msgsEl = scr.querySelector('.msgs'), st = scr.querySelector('.st');
  const ta = scr.querySelector('textarea'), sendBtn = scr.querySelector('.send'), form = scr.querySelector('form');
  const pill = scr.querySelector('.composer-pill');
  const nodes = new Map();
  let lastSender = null, lastDay = null, typingEl = null, typingTimer;

  const atBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  const toBottom = () => requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight; });

  const status = () => {
    st.textContent = S.online.has(conv.peer.id) ? 'متصل الآن' : conv.peer.last_seen ? `آخر ظهور ${ago(conv.peer.last_seen)}` : '';
  };

  function render(m, body) {
    const mine = m.sender_id === S.me.id;
    const day = dayLabel(m.created_at);
    if (day !== lastDay) { msgsEl.append(h(`<div class="day">${day}</div>`)); lastDay = day; lastSender = null; }
    const timer = m.expires_at ? `<span class="timer-badge">⏱</span>` : '';
    let inner;
    if (body.t === 'text') {
      const onlyEmoji = /^\p{Extended_Pictographic}{1,3}$/u.test(body.body.replace(/\s/g, ''));
      inner = `<div class="bubble ${onlyEmoji ? 'emoji' : ''}">${esc(body.body)}${timer}</div>`;
    } else if (body.t === 'image') {
      inner = `<div class="bubble media"><img alt="" style="aspect-ratio:${body.w}/${body.h}"></div>`;
    } else if (body.t === 'voice') {
      const bars = Array.from({ length: 28 }, (_, i) => `<i style="height:${25 + Math.abs(Math.sin(i * 1.7 + body.dur)) * 75}%"></i>`).join('');
      inner = `<div class="bubble"><div class="voice"><button type="button" class="play">${icon('play')}</button><div class="bars">${bars}</div><small>${mmss(body.dur || 0)}</small></div></div>`;
    } else if (body.t === 'call') {
      const label = (body.kind === 'video' ? 'مكالمة فيديو' : 'مكالمة صوتية') + (body.status === 'ended' ? ` · ${mmss(body.dur)}` : body.status === 'missed' ? ' · لم يتم الرد' : ' · مرفوضة');
      inner = `<div class="bubble">${body.kind === 'video' ? '📹' : '📞'} ${label}</div>`;
    } else if (body.t === 'sys') {
      inner = `<div class="bubble sys">${esc(body.body)}</div>`;
    } else {
      inner = `<div class="bubble sys">🔒 رسالة لا يمكن فكّها على هذا الجهاز</div>`;
    }
    const sys = body.t === 'sys' || body.t === 'locked';
    const el = h(`<div class="msg ${sys ? 'sys' : mine ? 'me' : 'them'} ${lastSender !== m.sender_id ? 'gap' : ''}">${inner}<span class="stamp">${clock(m.created_at)}</span></div>`);
    lastSender = m.sender_id;
    el.onclick = () => el.classList.toggle('show-time');
    if (body.t === 'image') {
      const img = el.querySelector('img');
      mediaUrl(body).then((u) => { img.src = u; }).catch(() => { img.alt = 'تعذّر التحميل'; });
      img.onclick = (e) => { e.stopPropagation(); if (img.src) viewer(img.src); };
    }
    if (body.t === 'voice') wireVoice(el, body);
    nodes.set(m.id, { el, m });
    (typingEl && typingEl.isConnected ? typingEl.before(el) : msgsEl.append(el));
    return el;
  }

  function updateReceipt() {
    scr.querySelectorAll('.receipt').forEach((r) => r.remove());
    const mineMsgs = [...nodes.values()].filter((n) => n.m.sender_id === S.me.id);
    const last = mineMsgs[mineMsgs.length - 1];
    if (!last) return;
    last.el.append(h(`<span class="receipt">${last.m.read_at ? 'شوهد' : 'تم الإرسال'}</span>`));
  }

  function wireVoice(el, body) {
    const btn = el.querySelector('.play'), bars = [...el.querySelectorAll('.bars i')], label = el.querySelector('small');
    let audio;
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (!audio) {
        try { audio = new Audio(await mediaUrl(body)); } catch { toast('تعذّر تحميل الرسالة'); return; }
        audio.ontimeupdate = () => {
          const p = audio.currentTime / (audio.duration || body.dur || 1);
          bars.forEach((b, i) => b.classList.toggle('done', i / bars.length < p));
          label.textContent = mmss(audio.currentTime);
        };
        audio.onended = () => { btn.innerHTML = icon('play'); bars.forEach((b) => b.classList.remove('done')); label.textContent = mmss(body.dur); };
      }
      if (audio.paused) { audio.play(); btn.innerHTML = icon('pause'); } else { audio.pause(); btn.innerHTML = icon('play'); }
    };
  }

  S.current = {
    id: conv.id,
    add(m, body) {
      if (nodes.has(m.id)) return;
      const stick = atBottom() || m.sender_id === S.me.id;
      typingEl?.remove(); typingEl = null;
      render(m, body); updateReceipt();
      if (stick) toBottom();
    },
    seen(id) { const n = nodes.get(id); if (n) { n.m.read_at = new Date().toISOString(); updateReceipt(); } },
    remove(id) { nodes.get(id)?.el.remove(); nodes.delete(id); },
    typing() {
      if (!typingEl) { typingEl = h('<div class="typing"><i></i><i></i><i></i></div>'); msgsEl.append(typingEl); if (atBottom()) toBottom(); }
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => { typingEl?.remove(); typingEl = null; }, 3500);
    },
    status,
  };
  status();

  // Load history (without blocking the composer)
  (async () => {
    const { data: rows } = await supabase.from('messages').select('*').eq('conversation_id', conv.id).order('created_at', { ascending: true }).limit(300);
    const bodies = await Promise.all((rows || []).map((m) => decrypt(conv, m)));
    const live = [...nodes.values()];
    live.forEach((n) => n.el.remove()); nodes.clear(); lastSender = null; lastDay = null;
    (rows || []).forEach((m, i) => render(m, bodies[i]));
    for (const n of live) if (!nodes.has(n.m.id)) { msgsEl.append(n.el); nodes.set(n.m.id, n); }
    updateReceipt();
    toBottom();
    conv.unread = 0;
    supabase.rpc('mark_read', { conv: conv.id }).then(() => {});
  })();

  // Composer
  const syncButtons = () => {
    const has = ta.value.trim().length > 0;
    sendBtn.classList.toggle('hidden', !has);
    scr.querySelector('[data-a=mic]').classList.toggle('hidden', has);
    scr.querySelector('[data-a=gallery]').classList.toggle('hidden', has);
  };
  let lastTyping = 0;
  ta.oninput = () => {
    ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px';
    syncButtons();
    if (Date.now() - lastTyping > 2000) { lastTyping = Date.now(); S.channels.get(conv.id)?.send({ type: 'broadcast', event: 'typing', payload: { from: S.me.id } }); }
  };
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); form.requestSubmit(); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = ta.value.trim();
    if (!text) return;
    ta.value = ''; ta.oninput();
    try { await sendMessage(conv, { t: 'text', body: text }); } catch { ta.value = text; ta.oninput(); }
  };

  const sendImages = async (files) => {
    for (const file of files) {
      try {
        toast('جارٍ تشفير الصورة وإرسالها…');
        const { blob, w, h: hh } = await compressImage(file);
        const up = await uploadEncrypted(conv, blob);
        await sendMessage(conv, { t: 'image', ...up, mime: 'image/jpeg', w, h: hh });
      } catch (err) { console.error(err); toast('تعذّر إرسال الصورة'); }
    }
  };
  scr.querySelectorAll('input[type=file]').forEach((inp) => { inp.onchange = () => { sendImages([...inp.files]); inp.value = ''; }; });
  scr.querySelector('[data-a=camera]').onclick = () => scr.querySelector('[data-f=camera]').click();
  scr.querySelector('[data-a=gallery]').onclick = () => scr.querySelector('[data-f=gallery]').click();

  // Voice notes
  scr.querySelector('[data-a=mic]').onclick = async () => {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { toast('اسمح بالوصول إلى الميكروفون'); return; }
    const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48000 } : undefined);
    const chunks = []; const started = Date.now(); let cancelled = false;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const saved = [...pill.childNodes];
    const bar = h(`<div class="rec"><i class="pulse"></i><span>0:00</span></div>`);
    const cancel = h(`<button type="button" class="icon-btn" aria-label="إلغاء">${icon('trash')}</button>`);
    const done = h(`<button type="button" class="cam" aria-label="إرسال">${icon('send')}</button>`);
    pill.replaceChildren(cancel, bar, done);
    const tick = setInterval(() => { bar.querySelector('span').textContent = mmss((Date.now() - started) / 1000); if (Date.now() - started > 300000) done.click(); }, 250);
    const finish = () => { clearInterval(tick); stream.getTracks().forEach((t) => t.stop()); pill.replaceChildren(...saved); syncButtons(); };
    rec.onstop = async () => {
      finish();
      if (cancelled) return;
      const dur = (Date.now() - started) / 1000;
      if (dur < 0.8) { toast('التسجيل قصير جداً'); return; }
      try {
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        const up = await uploadEncrypted(conv, blob);
        await sendMessage(conv, { t: 'voice', ...up, mime: blob.type, dur: Math.round(dur) });
      } catch (err) { console.error(err); toast('تعذّر إرسال الرسالة الصوتية'); }
    };
    cancel.onclick = () => { cancelled = true; rec.stop(); };
    done.onclick = () => rec.stop();
    rec.start(250);
  };

  // Header actions
  scr.querySelector('[data-a=back]').onclick = () => { S.current = null; inbox(); };
  scr.querySelector('[data-a=audio]').onclick = () => startCall(callCtx(conv), 'audio');
  scr.querySelector('[data-a=video]').onclick = () => startCall(callCtx(conv), 'video');
  scr.querySelector('[data-a=info]').onclick = async () => {
    const ttl = Number(localStorage.getItem('ttl:' + conv.id) || 0);
    const label = { 0: 'إيقاف', 3600: 'ساعة', 86400: 'يوم', 604800: 'أسبوع' }[ttl];
    const c = await sheet(name, [
      { id: 'ttl', icon: 'timer', label: 'الرسائل المؤقتة', value: label },
      { id: 'verify', icon: 'shield', label: 'التحقق من التشفير' },
      { id: 'clear', icon: 'trash', label: 'حذف رسائلي من المحادثة', red: true },
    ]);
    if (c === 'ttl') {
      const v = await sheet('تختفي رسائلك الجديدة بعد', [
        { id: '0', label: 'إيقاف' }, { id: '3600', label: 'ساعة' }, { id: '86400', label: 'يوم' }, { id: '604800', label: 'أسبوع' }]);
      if (v === null) return;
      localStorage.setItem('ttl:' + conv.id, v);
      const txt = { 0: 'أوقف الرسائل المؤقتة', 3600: 'فعّل الرسائل المؤقتة: ساعة', 86400: 'فعّل الرسائل المؤقتة: يوم', 604800: 'فعّل الرسائل المؤقتة: أسبوع' }[v];
      sendMessage(conv, { t: 'sys', body: `${S.me.display_name || S.me.username} ${txt}` });
    }
    if (c === 'verify') {
      const a = await E2E.fingerprint(S.identity.publicJwk), b = await E2E.fingerprint(conv.peer.public_key);
      const el = h(`<div class="overlay"><div class="sheet"><div class="grabber"></div><h3>التحقق من التشفير</h3>
        <p class="hint" style="text-align:center;margin-bottom:12px">قارن هذين الرمزين مع ${esc(name)} وجهاً لوجه أو بمكالمة. إذا تطابقا عند الطرفين فالمحادثة آمنة ولا يوجد وسيط.</p>
        <p class="hint">بصمتك</p><div class="code-box">${a}</div>
        <p class="hint" style="margin-top:10px">بصمة ${esc(name)}</p><div class="code-box">${b}</div></div></div>`);
      el.onclick = (e) => { if (e.target === el) el.remove(); };
      shell().append(el);
    }
    if (c === 'clear') {
      const sure = await sheet('حذف كل رسائلك في هذه المحادثة من الطرفين؟', [{ id: 'y', label: 'حذف', red: true }, { id: 'n', label: 'إلغاء' }]);
      if (sure !== 'y') return;
      await supabase.from('messages').delete().eq('conversation_id', conv.id).eq('sender_id', S.me.id);
      for (const [id, n] of nodes) if (n.m.sender_id === S.me.id) { n.el.remove(); nodes.delete(id); }
      updateReceipt();
    }
  };
}

function viewer(src) {
  const el = h(`<div class="viewer"><img src="${src}" alt=""><button class="icon-btn" aria-label="إغلاق">${icon('close')}</button></div>`);
  el.onclick = () => el.remove();
  shell().append(el);
}

// ===================================================================== boot
if ('serviceWorker' in navigator && import.meta.env.PROD && !NATIVE) navigator.serviceWorker.register('sw.js').catch(() => {});
if (!store.code) setupScreen(); else showCalculator();
