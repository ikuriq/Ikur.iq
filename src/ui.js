// Small DOM helpers and an inline icon set (stroke icons, 24px grid).

const P = {
  back: '<path d="M9 18l6-6-6-6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  phone: '<path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.8.7 2.7a2 2 0 01-.5 2.1L8 9.8a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.7.7a2 2 0 011.7 2z"/>',
  video: '<path d="M23 7l-7 5 7 5z"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
  camera: '<path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v2a7 7 0 01-14 0v-2M12 19v3"/>',
  micOff: '<path d="M1 1l22 22M9 9v3a3 3 0 005.1 2.1M15 9.3V5a3 3 0 00-5.9-.6"/><path d="M17 16.9A7 7 0 015 12v-2m14 0v2c0 .8-.1 1.5-.4 2.2M12 19v3"/>',
  videoOff: '<path d="M16 16v1a2 2 0 01-2 2H3a2 2 0 01-2-2V7a2 2 0 012-2h2m5.7 0H14a2 2 0 012 2v3.3l1 1L23 7v10M1 1l22 22"/>',
  flip: '<path d="M1 4v6h6M23 20v-6h-6"/><path d="M20.5 9A9 9 0 005.6 5.6L1 10m22 4l-4.6 4.4A9 9 0 013.5 15"/>',
  hang: '<path d="M10.7 13.3a16 16 0 003 2.3l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.7.7a2 2 0 011.7 2v3a2 2 0 01-2.2 2A19.8 19.8 0 013.1 4.2 2 2 0 015.1 2h3" transform="rotate(135 12 12)"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  pause: '<rect x="6" y="4" width="4" height="16" fill="currentColor"/><rect x="14" y="4" width="4" height="16" fill="currentColor"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  close: '<path d="M18 6L6 18M6 6l12 12"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M17 6l3 3M15 8l2 2"/>',
  out: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 01-9 8.4 8.6 8.6 0 01-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 1121 11.5z"/>',
  user: '<path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
};

export function icon(name, extra = '') {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${P[name] || ''}</svg>`;
}

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function initials(name) {
  const p = String(name || '?').trim().split(/\s+/);
  return esc((p[0]?.[0] || '?') + (p[1]?.[0] || '')).toUpperCase();
}

export function avatar(name, size = 56, { ring = false, online = false } = {}) {
  const dot = online ? '<i class="online"></i>' : '';
  if (ring) return `<div class="avatar ring" style="--s:${size}px"><span>${initials(name)}</span>${dot}</div>`;
  return `<div class="avatar" style="--s:${size}px">${initials(name)}${dot}</div>`;
}

const rtf = new Intl.RelativeTimeFormat('ar', { numeric: 'auto', style: 'short' });
export function ago(date) {
  const s = (Date.now() - new Date(date).getTime()) / 1000;
  if (s < 60) return 'الآن';
  if (s < 3600) return rtf.format(-Math.floor(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.floor(s / 3600), 'hour');
  if (s < 604800) return rtf.format(-Math.floor(s / 86400), 'day');
  return new Date(date).toLocaleDateString('ar', { day: 'numeric', month: 'short' });
}
export const clock = (d) => new Date(d).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' });
export function dayLabel(d) {
  const x = new Date(d), now = new Date();
  const diff = Math.floor((new Date(now.toDateString()) - new Date(x.toDateString())) / 86400000);
  if (diff === 0) return 'اليوم';
  if (diff === 1) return 'أمس';
  return x.toLocaleDateString('ar', { weekday: 'long', day: 'numeric', month: 'long' });
}
export const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

let toastTimer;
export function toast(text) {
  document.querySelector('.toast')?.remove();
  const el = h(`<div class="toast">${esc(text)}</div>`);
  document.getElementById('app').append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2600);
}

export function sheet(title, options) {
  return new Promise((resolve) => {
    const el = h(`<div class="overlay"><div class="sheet"><div class="grabber"></div>${title ? `<h3>${esc(title)}</h3>` : ''}</div></div>`);
    const box = el.firstElementChild;
    for (const o of options) {
      const b = h(`<button class="opt ${o.red ? 'red' : ''}">${o.icon ? icon(o.icon) : ''}<span>${esc(o.label)}</span>${o.value ? `<span class="val">${esc(o.value)}</span>` : ''}</button>`);
      b.onclick = () => { el.remove(); resolve(o.id); };
      box.append(b);
    }
    el.onclick = (e) => { if (e.target === el) { el.remove(); resolve(null); } };
    document.querySelector('.shell').append(el);
  });
}
