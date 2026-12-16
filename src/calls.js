// Voice and video calls: WebRTC peer-to-peer (DTLS-SRTP encrypted),
// signalling over the conversation's private Supabase Realtime channel.
import { h, icon, avatar, esc, mmss, toast } from './ui.js';

const ICE = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
];
if (import.meta.env.VITE_TURN_URL) {
  ICE.push({
    urls: import.meta.env.VITE_TURN_URL.split(','),
    username: import.meta.env.VITE_TURN_USER,
    credential: import.meta.env.VITE_TURN_PASS,
  });
}

let active = null; // the single ongoing call

export const inCall = () => !!active;

/**
 * ctx: { me, peer, channel(), log(kind, status, dur), shell }
 */
export async function startCall(ctx, kind) {
  if (active) return;
  const callId = crypto.randomUUID();
  const call = makeCall(ctx, kind, callId, true);
  try {
    await call.getMedia();
  } catch {
    call.teardown(); toast('لم يُسمح بالوصول إلى الميكروفون/الكاميرا');
    return;
  }
  call.ui('جارٍ الاتصال…');
  const offer = await call.pc.createOffer();
  await call.pc.setLocalDescription(offer);
  call.send({ type: 'offer', kind, sdp: offer.sdp });
  call.noAnswer = setTimeout(() => { if (!call.connectedAt) { call.send({ type: 'end' }); call.finish('missed'); } }, 45000);
}

export function handleSignal(ctx, msg) {
  if (msg.from === ctx.me.id) return;
  if (msg.type === 'offer') {
    if (active) { ctx.channel().send({ type: 'broadcast', event: 'call', payload: { type: 'busy', callId: msg.callId, from: ctx.me.id } }); return; }
    const call = makeCall(ctx, msg.kind, msg.callId, false);
    call.offerSdp = msg.sdp;
    call.incoming();
    return;
  }
  if (!active || active.callId !== msg.callId) return;
  const call = active;
  if (msg.type === 'answer') {
    clearTimeout(call.noAnswer);
    call.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp }).then(() => call.flushIce());
    call.ui('جارٍ الربط…');
  } else if (msg.type === 'ice') {
    if (call.pc.remoteDescription) call.pc.addIceCandidate(msg.candidate).catch(() => {});
    else call.pendingIce.push(msg.candidate);
  } else if (msg.type === 'end' || msg.type === 'decline' || msg.type === 'busy') {
    if (msg.type === 'busy') toast('الطرف الآخر في مكالمة أخرى');
    if (msg.type === 'decline') toast('تم رفض المكالمة');
    call.finish(call.connectedAt ? 'ended' : call.caller ? 'declined' : 'missed', true);
  }
}

function makeCall(ctx, kind, callId, caller) {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const call = {
    pc, callId, caller, kind, pendingIce: [], stream: null, connectedAt: 0, el: null, timer: 0, facing: 'user',
    send(payload) { ctx.channel().send({ type: 'broadcast', event: 'call', payload: { ...payload, callId, from: ctx.me.id } }); },
    async getMedia() {
      call.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: kind === 'video' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
      call.stream.getTracks().forEach((t) => pc.addTrack(t, call.stream));
    },
    flushIce() { call.pendingIce.splice(0).forEach((c) => pc.addIceCandidate(c).catch(() => {})); },
    incoming() {
      call.ui(kind === 'video' ? 'مكالمة فيديو واردة…' : 'مكالمة صوتية واردة…', true);
      call.ringTimer = setTimeout(() => call.finish('missed', true), 45000);
    },
    async accept() {
      clearTimeout(call.ringTimer);
      try { await call.getMedia(); } catch { toast('لم يُسمح بالوصول إلى الميكروفون/الكاميرا'); call.decline(); return; }
      await pc.setRemoteDescription({ type: 'offer', sdp: call.offerSdp });
      call.flushIce();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      call.send({ type: 'answer', sdp: answer.sdp });
      call.ui('جارٍ الربط…');
    },
    decline() { call.send({ type: 'decline' }); call.finish('declined', true); },
    hangup() { call.send({ type: 'end' }); call.finish(call.connectedAt ? 'ended' : 'missed'); },
    ui(status, ringing = false) {
      const peer = ctx.peer;
      if (!call.el) {
        call.el = h(`<div class="call ${ringing ? 'ringing' : ''}">
          <video class="remote hidden" autoplay playsinline></video>
          <video class="local hidden" autoplay playsinline muted></video>
          <div class="info">${avatar(peer.display_name || peer.username, 120, { ring: true })}<b>${esc(peer.display_name || peer.username)}</b><span class="st"></span></div>
          <div class="ctrls"></div>
        </div>`);
        ctx.shell.append(call.el);
      }
      call.el.querySelector('.st').textContent = status;
      const c = call.el.querySelector('.ctrls');
      c.innerHTML = '';
      const btn = (cls, ic, fn) => { const b = h(`<button class="${cls}">${icon(ic)}</button>`); b.onclick = fn; c.append(b); return b; };
      if (ringing) {
        btn('end', 'hang', () => call.decline());
        btn('accept', kind === 'video' ? 'video' : 'phone', () => { call.el.classList.remove('ringing'); call.accept(); });
        return;
      }
      call.el.classList.remove('ringing');
      const mic = btn('', 'mic', () => {
        const t = call.stream?.getAudioTracks()[0]; if (!t) return;
        t.enabled = !t.enabled; mic.classList.toggle('off', !t.enabled); mic.innerHTML = icon(t.enabled ? 'mic' : 'micOff');
      });
      if (kind === 'video') {
        const cam = btn('', 'video', () => {
          const t = call.stream?.getVideoTracks()[0]; if (!t) return;
          t.enabled = !t.enabled; cam.classList.toggle('off', !t.enabled); cam.innerHTML = icon(t.enabled ? 'video' : 'videoOff');
        });
        btn('', 'flip', () => call.flip());
      }
      btn('end', 'hang', () => call.hangup());
      if (call.stream && kind === 'video') {
        const lv = call.el.querySelector('video.local');
        lv.srcObject = call.stream; lv.classList.remove('hidden');
      }
    },
    async flip() {
      call.facing = call.facing === 'user' ? 'environment' : 'user';
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: call.facing } });
        const nt = s.getVideoTracks()[0];
        const sender = pc.getSenders().find((x) => x.track?.kind === 'video');
        await sender?.replaceTrack(nt);
        call.stream.getVideoTracks().forEach((t) => { t.stop(); call.stream.removeTrack(t); });
        call.stream.addTrack(nt);
        const lv = call.el.querySelector('video.local');
        lv.style.transform = call.facing === 'user' ? 'scaleX(-1)' : 'none';
      } catch { toast('تعذّر تبديل الكاميرا'); }
    },
    finish(status, remote = false) {
      if (call.done) return; call.done = true;
      const dur = call.connectedAt ? (Date.now() - call.connectedAt) / 1000 : 0;
      if (call.caller || !remote || status !== 'declined') {
        if (call.caller) ctx.log(kind, status, dur);
      }
      call.teardown();
    },
    teardown() {
      clearTimeout(call.noAnswer); clearTimeout(call.ringTimer); clearInterval(call.timer);
      call.stream?.getTracks().forEach((t) => t.stop());
      try { pc.close(); } catch {}
      call.el?.remove();
      if (active === call) active = null;
    },
  };
  pc.onicecandidate = (e) => { if (e.candidate) call.send({ type: 'ice', candidate: e.candidate.toJSON() }); };
  pc.ontrack = (e) => {
    const rv = call.el?.querySelector('video.remote');
    if (!rv) return;
    rv.srcObject = e.streams[0];
    if (kind === 'video') { rv.classList.remove('hidden'); call.el.classList.add('video-on'); }
    rv.play?.().catch(() => {});
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected' && !call.connectedAt) {
      call.connectedAt = Date.now();
      const st = call.el?.querySelector('.st');
      call.timer = setInterval(() => { if (st) st.textContent = mmss((Date.now() - call.connectedAt) / 1000); }, 1000);
    }
    if (pc.connectionState === 'failed') { toast('انقطع الاتصال'); call.hangup(); }
  };
  active = call;
  return call;
}
