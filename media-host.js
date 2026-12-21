/* ═══════════════════════════════════════════════════════════════════════
   ZUB / DRGL portal — media host  (put this file next to index.html on the
   GitHub page, and add  <script src="media-host.js"></script>  before </body>)

   Google does not let Apps Script pages use the camera or microphone, so the
   portal hands calls and meeting recordings to this outer page. Everything
   still happens inside the app: the call or recorder opens on top of the
   portal, and the portal stays loaded underneath.

   • In-app voice and video calls (WebRTC, person to person, up to ~6 people).
     The portal only passes the set-up messages; sound and video go directly
     between the phones (or through the relay server set in the portal).
   • Meeting recorder: in-person (microphone) or online call (this computer's
     tab sound + microphone), saved in 5-minute parts as it records.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;   /* this file belongs on the GitHub page, not in Apps Script: there it does nothing */
  if (window.__zubMediaHost) return; window.__zubMediaHost = 1;

  /* ── link with the portal ─────────────────────────────────────────── */
  var PORTAL = null, PORTAL_ORIGIN = '', RPC = {}, rpcN = 0;
  function okOrigin(o) { return /\.googleusercontent\.com$/.test(o) || o === 'https://script.google.com'; }
  function rpc(fn, args, ms) {
    return new Promise(function (res, rej) {
      if (!PORTAL) { rej(new Error('The portal is not ready yet.')); return; }
      var id = 'r' + (++rpcN) + '_' + Date.now(), t = setTimeout(function () { delete RPC[id]; rej(new Error('No answer from the portal.')); }, ms || 45000);
      RPC[id] = function (ok, r) { clearTimeout(t); delete RPC[id]; if (!ok) rej(new Error(String(r || 'Failed.'))); else if (r && r.success === false) rej(new Error(r.error || 'Failed.')); else res(r); };
      try { PORTAL.postMessage({ zub: 'rpc', id: id, fn: fn, args: args || [] }, PORTAL_ORIGIN); } catch (e) { clearTimeout(t); delete RPC[id]; rej(e); }
    });
  }
  function tell(m) { try { PORTAL && PORTAL.postMessage(m, PORTAL_ORIGIN); } catch (e) {} }
  window.addEventListener('message', function (e) {
    var d = e.data; if (!d || typeof d !== 'object' || !okOrigin(e.origin)) return;
    /* inside the DRGL Android app: real phone notifications for calls (always) and messages (when the app is in the background) */
    if (window.DRGLAndroid && (d.zub === 'notify' || d.zub === 'ringStop')) {
      try { if (d.zub === 'ringStop') window.DRGLAndroid.clearCall(); else if (d.call || document.hidden) window.DRGLAndroid.notify(String(d.title || '').slice(0, 120), String(d.body || '').slice(0, 200), !!d.call); } catch (x) {}
    }
    /* incoming-call ring, tab-title flash and browser notification, so calls are heard even when the portal is in a background tab
       (skipped if the page's own index.html already does it) */
    if (!window.__zubWrapRing && (d.zub === 'notify' || d.zub === 'ringStop' || d.zub === 'askNotify')) { RING.handle(d); }
    /* r232: hand the sign-in to the DRGL phone app, so it can ring for calls while it is closed */
    if (d.zub === 'session' && window.DRGLAndroid && window.DRGLAndroid.setSession) { try { window.DRGLAndroid.setSession(String(d.exec || ''), String(d.token || ''), String(d.name || '')); } catch (x) {} return; }
    if (d.zub === 'mediaHello') { PORTAL = e.source; PORTAL_ORIGIN = e.origin; tell({ zub: 'mediaReady', v: 1 }); return; }
    if (e.source !== PORTAL) return;
    if (d.zub === 'rpcRes' && RPC[d.id]) { RPC[d.id](d.ok, d.res); return; }
    if (d.zub === 'callOpen' && d.call) { CALL.open(d.call); return; }
    if (d.zub === 'recOpen' && d.rec) { REC.open(d.rec); return; }
  });


  /* ── ringing on the outer page ─────────────────────────────── */
  var RING = { ac: null, g: null, n: null, t: null, flash: null, base: document.title };
  RING.stop = function () {
    try { if (RING.g) RING.g.disconnect(); } catch (x) {} RING.g = null;
    try { if (RING.n) RING.n.close(); } catch (x) {} RING.n = null;
    clearTimeout(RING.t); clearInterval(RING.flash); RING.flash = null; document.title = RING.base;
    try { navigator.vibrate && navigator.vibrate(0); } catch (x) {}
  };
  RING.unlock = function () { try { if (!RING.ac) RING.ac = new (window.AudioContext || window.webkitAudioContext)(); if (RING.ac.state === 'suspended') RING.ac.resume(); } catch (x) {} };
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, RING.unlock, true); });
  window.addEventListener('focus', function () { if (!RING.g) { clearInterval(RING.flash); RING.flash = null; document.title = RING.base; } });
  RING.handle = function (d) {
    if (d.zub === 'ringStop') { RING.stop(); return; }
    if (d.zub === 'askNotify') { try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (x) {} return; }
    if (d.call) {
      RING.stop(); RING.unlock();
      try { var ac = RING.ac, t0 = ac.currentTime + 0.05, g0 = ac.createGain(); g0.connect(ac.destination); RING.g = g0;
        for (var i = 0; i < 30; i++) [0, 0.4].forEach(function (off) { var o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = off ? 480 : 440; g.gain.value = 0.16; o.connect(g); g.connect(g0); o.start(t0 + i * 3 + off); o.stop(t0 + i * 3 + off + 0.35); }); } catch (x) {}
      try { navigator.vibrate && navigator.vibrate([600, 300, 600, 300, 600, 300, 600]); } catch (x) {}
      var on = false; RING.flash = setInterval(function () { on = !on; document.title = on ? '\uD83D\uDCDE Incoming call' : RING.base; }, 800);
      RING.t = setTimeout(RING.stop, 90000);
    }
    if (!window.DRGLAndroid && 'Notification' in window && Notification.permission === 'granted' && (d.call || document.hidden)) {
      try { var n = new Notification(String(d.title || '').slice(0, 120), { body: String(d.body || '').slice(0, 200), tag: d.call ? 'zub-call' : String(d.tag || 'zub'), renotify: true, requireInteraction: !!d.call });
        n.onclick = function () { window.focus(); n.close(); }; if (d.call) RING.n = n; } catch (x) {}
    }
  };

  /* ── styles ───────────────────────────────────────────────────────── */
  var css = document.createElement('style');
  css.textContent = [
    '.zm-ov{position:fixed;inset:0;z-index:2147483000;background:#0b1220;color:#fff;font-family:Arial,Helvetica,sans-serif;display:flex;flex-direction:column;padding:env(safe-area-inset-top,0) 0 env(safe-area-inset-bottom,0)}',
    '.zm-ov.min{inset:auto 12px calc(80px + env(safe-area-inset-bottom,0px)) auto;width:auto;height:auto;border-radius:30px;padding:0;box-shadow:0 8px 30px #0008;cursor:pointer}',
    '.zm-ov.min .zm-body,.zm-ov.min .zm-bar,.zm-ov.min .zm-head{display:none}.zm-pill{display:none;align-items:center;gap:10px;padding:12px 18px;font-weight:800;font-size:15px}.zm-ov.min .zm-pill{display:flex}',
    '.zm-head{display:flex;align-items:center;gap:10px;padding:14px 16px}.zm-head b{flex:1;font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.zm-head small{display:block;font-size:13px;color:#94a3b8;font-weight:400;margin-top:2px}',
    '.zm-x{background:rgba(255,255,255,.12);border:0;color:#fff;border-radius:10px;padding:8px 12px;font-size:14px;cursor:pointer;font-weight:700}',
    '.zm-body{flex:1;min-height:0;position:relative;display:grid;gap:8px;padding:8px;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));grid-auto-rows:1fr}',
    '.zm-tile{position:relative;background:#1e293b;border-radius:16px;overflow:hidden;display:flex;align-items:center;justify-content:center;min-height:160px}',
    '.zm-tile video{width:100%;height:100%;object-fit:cover;background:#000}.zm-tile .zm-av{width:96px;height:96px;border-radius:50%;background:#3949ab;display:flex;align-items:center;justify-content:center;font-size:34px;font-weight:800}',
    '.zm-tile .zm-nm{position:absolute;left:10px;bottom:10px;background:rgba(0,0,0,.55);padding:5px 10px;border-radius:10px;font-size:13.5px;font-weight:700}',
    '.zm-tile .zm-ts{position:absolute;right:10px;top:10px;background:rgba(0,0,0,.55);padding:4px 9px;border-radius:9px;font-size:12px;color:#fde68a}',
    '.zm-self{position:absolute;right:16px;bottom:16px;width:min(30vw,170px);aspect-ratio:3/4;border-radius:14px;overflow:hidden;background:#000;box-shadow:0 6px 20px #0008;z-index:2}.zm-self video{width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}',
    '.zm-wait{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center;color:#cbd5e1;font-size:15px}',
    '.zm-wait .zm-av{width:120px;height:120px;border-radius:50%;background:#3949ab;display:flex;align-items:center;justify-content:center;font-size:44px;font-weight:800;color:#fff;animation:zmP 1.6s infinite}',
    '@keyframes zmP{0%,100%{box-shadow:0 0 0 0 rgba(99,102,241,.55)}50%{box-shadow:0 0 0 26px rgba(99,102,241,0)}}',
    '.zm-bar{display:flex;justify-content:center;gap:14px;padding:14px 12px 18px;flex-wrap:wrap}',
    '.zm-b{width:62px;height:62px;border-radius:50%;border:0;background:#334155;color:#fff;font-size:24px;cursor:pointer;display:flex;align-items:center;justify-content:center}',
    '.zm-b.off{background:#f1f5f9;color:#0f172a}.zm-b.end{background:#dc2626;width:72px}.zm-lbl{font-size:11px;color:#94a3b8;text-align:center;margin-top:4px}',
    '.zm-msg{position:absolute;left:50%;top:12px;transform:translateX(-50%);background:#fef3c7;color:#78350f;padding:8px 14px;border-radius:10px;font-size:13.5px;font-weight:700;z-index:3;max-width:90%;text-align:center}',
    '.zm-rec .zm-mid{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;gap:16px;text-align:center;overflow:auto}',
    '.zm-dot{width:120px;height:120px;border-radius:50%;background:#1e293b;display:flex;align-items:center;justify-content:center;font-size:44px;transition:box-shadow .1s;flex-shrink:0}.zm-recon .zm-dot{background:#b91c1c}',
    '.zm-time{font:700 34px monospace}.zm-st{font-size:14px;color:#cbd5e1;max-width:460px;line-height:1.5}',
    '.zm-btn{border:0;border-radius:12px;padding:14px 22px;font-size:16px;font-weight:800;cursor:pointer}.zm-go{background:#16a34a;color:#fff}.zm-stop{background:#fff;color:#b91c1c}.zm-alt{background:#334155;color:#fff}',
    '.zm-chk{display:flex;gap:9px;align-items:flex-start;text-align:left;font-size:14px;max-width:440px;line-height:1.45;background:#1e293b;padding:12px;border-radius:10px}',
    '.zm-parts{font-size:12.5px;color:#94a3b8}.zm-card{background:#fff;color:#0f172a;border-radius:12px;padding:16px;max-width:640px;text-align:left;font-size:14px;line-height:1.55;max-height:45vh;overflow:auto;white-space:pre-wrap}',
    '.zm-mode{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}.zm-mode button{border:0;border-radius:12px;background:#1e293b;color:#fff;font-size:14px;padding:10px 14px;font-weight:800;cursor:pointer}.zm-mode button.on{background:#3949ab}'
  ].join('\n');
  document.head.appendChild(css);
  function el(h) { var d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function ini(n) { return String(n || '?').split(/\s+/).filter(String).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase() || '?'; }
  function fmt(s) { s = Math.max(0, Math.floor(s)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' : '') + ('0' + m).slice(-2) + ':' + ('0' + x).slice(-2); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var wake = null; function keepAwake(on) { try { if (on && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { wake = l; }).catch(function () {}); else if (!on && wake) { wake.release(); wake = null; } } catch (e) {} }

  /* ═════════════════════════ CALLS ═════════════════════════ */
  var CALL = { c: null, ov: null, local: null, peers: {}, ice: [], me: null, t0: 0, timer: null, poll: null, ended: false, mic: true, cam: true, facing: 'user', everyone: false };
  CALL.open = function (c) {
    if (CALL.c) { if (CALL.c.id === c.id) { CALL.ov && CALL.ov.classList.remove('min'); return; } alert('You are already in a call. Hang up first.'); return; }
    CALL.c = c; CALL.peers = {}; CALL.ended = false; CALL.t0 = 0; CALL.mic = true; CALL.cam = c.kind === 'video'; CALL.everyone = false;
    CALL.ov = el('<div class="zm-ov"><div class="zm-pill">&#128222; <span class="zm-pt">' + esc(c.title || 'Call') + '</span> <span class="zm-ptm"></span></div>'
      + '<div class="zm-head"><b>' + esc(c.title || 'Call') + '<small class="zm-sub">' + (c.caller ? 'Calling&hellip;' : 'Connecting&hellip;') + '</small></b><button class="zm-x" title="Keep the call going and use the portal">&#8600; Minimise</button></div>'
      + '<div class="zm-body"><div class="zm-wait"><div class="zm-av">' + esc(ini(c.title)) + '</div><div class="zm-ws">' + (c.caller ? 'Ringing&hellip;' : 'Connecting&hellip;') + '</div></div></div>'
      + '<div class="zm-bar">'
      + '<div><button class="zm-b" data-a="mic" title="Mute">&#127908;</button><div class="zm-lbl">Mute</div></div>'
      + (c.kind === 'video' ? '<div><button class="zm-b" data-a="cam" title="Camera">&#127909;</button><div class="zm-lbl">Camera</div></div><div><button class="zm-b" data-a="flip" title="Switch camera">&#128260;</button><div class="zm-lbl">Flip</div></div>' : '')
      + '<div><button class="zm-b end" data-a="end" title="Hang up">&#128222;</button><div class="zm-lbl">End</div></div></div></div>');
    document.body.appendChild(CALL.ov);
    CALL.ov.querySelector('.zm-x').onclick = function () { CALL.ov.classList.add('min'); };
    CALL.ov.querySelector('.zm-pill').onclick = function () { CALL.ov.classList.remove('min'); };
    CALL.ov.querySelector('[data-a="end"]').onclick = function () { CALL.hangup('You ended the call.'); };
    CALL.ov.querySelector('[data-a="mic"]').onclick = function () { CALL.mic = !CALL.mic; CALL.local && CALL.local.getAudioTracks().forEach(function (t) { t.enabled = CALL.mic; }); this.classList.toggle('off', !CALL.mic); this.innerHTML = CALL.mic ? '&#127908;' : '&#128263;'; };
    var cb = CALL.ov.querySelector('[data-a="cam"]'); if (cb) cb.onclick = function () { CALL.cam = !CALL.cam; CALL.local && CALL.local.getVideoTracks().forEach(function (t) { t.enabled = CALL.cam; }); this.classList.toggle('off', !CALL.cam); CALL.drawSelf(); };
    var fb = CALL.ov.querySelector('[data-a="flip"]'); if (fb) fb.onclick = CALL.flip;
    keepAwake(true);
    CALL.start().catch(function (e) { CALL.fail(e && e.message || String(e)); });
  };
  CALL.start = function () {
    var c = CALL.c, video = c.kind === 'video';
    var md = navigator.mediaDevices; if (!md || !md.getUserMedia || !window.RTCPeerConnection) return Promise.reject(new Error('This browser cannot make calls. Please use Chrome, Edge or Safari, or the DRGL app.'));
    return md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: video ? { facingMode: CALL.facing, width: { ideal: 640 }, height: { ideal: 480 } } : false })
      .catch(function (e) { throw new Error((e && e.name === 'NotAllowedError') ? 'The ' + (video ? 'camera and microphone are' : 'microphone is') + ' blocked. Allow ' + (video ? 'them' : 'it') + ' for this page (or for the DRGL app in the phone settings), then try again.' : 'Could not use the ' + (video ? 'camera/microphone' : 'microphone') + ' (' + (e && e.name || e) + ').'); })
      .then(function (s) { CALL.local = s; CALL.drawSelf(); return rpc('callJoin', [c.id]); })
      .then(function (r) {
        CALL.me = r.me; CALL.ice = r.ice || []; CALL.members = r.members || [];
        if (c.caller && !r.peers.length) CALL.sub('Ringing ' + (CALL.members.filter(function (m) { return m.email !== CALL.me.email; }).map(function (m) { return m.name.split(' ')[0]; }).slice(0, 4).join(', ') || '') + '&hellip;');
        r.peers.forEach(function (p) { CALL.connect(p, true); });   /* I joined later: I call the people already here */
        CALL.loop();
        if (c.caller) setTimeout(function () { if (CALL.c === c && !CALL.everyone) CALL.hangup('No answer.'); }, 75000);
      });
  };
  CALL.sub = function (h) { var s = CALL.ov && CALL.ov.querySelector('.zm-sub'); if (s) s.innerHTML = h; var w = CALL.ov && CALL.ov.querySelector('.zm-ws'); if (w) w.innerHTML = h; };
  CALL.drawSelf = function () {
    if (!CALL.ov || !CALL.c || CALL.c.kind !== 'video') return;
    var s = CALL.ov.querySelector('.zm-self');
    if (!s) { s = el('<div class="zm-self"><video autoplay playsinline muted></video></div>'); CALL.ov.querySelector('.zm-body').appendChild(s); }
    var v = s.querySelector('video'); if (v.srcObject !== CALL.local) v.srcObject = CALL.local; s.style.display = CALL.cam ? '' : 'none';
  };
  CALL.flip = function () {
    if (!CALL.local) return; CALL.facing = CALL.facing === 'user' ? 'environment' : 'user';
    navigator.mediaDevices.getUserMedia({ video: { facingMode: CALL.facing } }).then(function (s) {
      var nt = s.getVideoTracks()[0], old = CALL.local.getVideoTracks()[0];
      Object.keys(CALL.peers).forEach(function (k) { var snd = CALL.peers[k].pc.getSenders().filter(function (x) { return x.track && x.track.kind === 'video'; })[0]; if (snd) snd.replaceTrack(nt); });
      if (old) { CALL.local.removeTrack(old); old.stop(); } CALL.local.addTrack(nt); CALL.drawSelf();
    }).catch(function () {});
  };
  CALL.tile = function (email, name) {
    var body = CALL.ov.querySelector('.zm-body'), id = 'zmt-' + email.replace(/[^a-z0-9]/gi, '_'), t = document.getElementById(id);
    if (!t) {
      var w = body.querySelector('.zm-wait'); if (w) w.remove();
      t = el('<div class="zm-tile" id="' + id + '"><div class="zm-av">' + esc(ini(name)) + '</div><video autoplay playsinline style="display:none"></video><audio autoplay></audio><div class="zm-nm">' + esc(name) + '</div><div class="zm-ts">Connecting&hellip;</div></div>');
      body.insertBefore(t, body.querySelector('.zm-self'));
    }
    return t;
  };
  CALL.status = function (email, txt) { var t = document.getElementById('zmt-' + email.replace(/[^a-z0-9]/gi, '_')); if (t) { var s = t.querySelector('.zm-ts'); s.textContent = txt; s.style.display = txt ? '' : 'none'; } };
  CALL.connect = function (p, offer, remoteSdp) {
    var old = CALL.peers[p.email]; if (old) { try { old.pc.close(); } catch (e) {} }
    var pc = new RTCPeerConnection({ iceServers: CALL.ice }), P = { pc: pc, name: p.name, at: Date.now(), up: false };
    setTimeout(function () { if (CALL.peers[p.email] === P && !P.up && pc.connectionState !== 'failed') CALL.status(p.email, 'Connecting through the relay\u2026'); }, 9000);
    CALL.peers[p.email] = P; CALL.tile(p.email, p.name);
    CALL.local.getTracks().forEach(function (t) { pc.addTrack(t, CALL.local); });
    pc.ontrack = function (ev) {
      var t = CALL.tile(p.email, p.name), s = ev.streams[0];
      if (ev.track.kind === 'video') { var v = t.querySelector('video'); v.srcObject = s; v.style.display = ''; t.querySelector('.zm-av').style.display = 'none'; }
      else { var a = t.querySelector('audio'); a.srcObject = s; var pr = a.play(); if (pr && pr.catch) pr.catch(function () { CALL.msg('Tap the screen to hear the call.'); document.addEventListener('click', function f() { a.play(); document.removeEventListener('click', f); }); }); }
    };
    pc.onconnectionstatechange = function () {
      var st = pc.connectionState;
      if (st === 'connected') { P.up = true; CALL.everyone = true; CALL.status(p.email, ''); if (!CALL.t0) { CALL.t0 = Date.now(); CALL.timer = setInterval(CALL.clock, 1000); } CALL.clock(); }
      else if (st === 'failed') { CALL.status(p.email, 'Could not connect'); CALL.msg('The connection to ' + p.name.split(' ')[0] + ' failed. Their network may be blocking calls.'); if (offer) setTimeout(function () { if (CALL.peers[p.email] === P && pc.connectionState === 'failed') CALL.connect(p, true); }, 4000); }
      else if (st === 'disconnected') CALL.status(p.email, 'Reconnecting…');
    };
    var gather = function () { return new Promise(function (res) { if (pc.iceGatheringState === 'complete') { res(); return; } var t = setTimeout(res, 3500); pc.addEventListener('icegatheringstatechange', function () { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } }); }); };
    var send = function (type) { return gather().then(function () { return rpc('callSignal', [CALL.c.id, p.email, { type: type, sdp: pc.localDescription.sdp }]); }); };
    if (offer) return pc.createOffer().then(function (o) { return pc.setLocalDescription(o); }).then(function () { return send('offer'); }).catch(function (e) { CALL.status(p.email, 'Error'); });
    return pc.setRemoteDescription({ type: 'offer', sdp: remoteSdp }).then(function () { return pc.createAnswer(); }).then(function (a) { return pc.setLocalDescription(a); }).then(function () { return send('answer'); }).catch(function () { CALL.status(p.email, 'Error'); });
  };
  CALL.loop = function () {
    var c = CALL.c, misses = {}, started = Date.now();
    var step = function () {
      if (CALL.c !== c || CALL.ended) return;
      rpc('callPoll', [c.id], 20000).then(function (r) {
        if (CALL.c !== c) return;
        (r.msgs || []).forEach(function (m) {
          var who = { email: m.from, name: m.name }, x = m.msg || {};
          if (x.type === 'offer') CALL.connect(who, false, x.sdp);
          else if (x.type === 'answer' && CALL.peers[m.from]) CALL.peers[m.from].pc.setRemoteDescription({ type: 'answer', sdp: x.sdp }).catch(function () {});
          else if (x.type === 'bye') CALL.drop(m.from, (m.name || '').split(' ')[0] + ' left the call.');
        });
        var here = {}; (r.peers || []).forEach(function (p) { here[p.email] = 1;
          /* someone here but no connection to them yet (a missed message): the one with the earlier address starts it */
          if (!CALL.peers[p.email] && CALL.me && CALL.me.email < p.email && Date.now() - started > 6000) CALL.connect(p, true);
        });
        Object.keys(CALL.peers).forEach(function (e) { if (here[e]) { misses[e] = 0; return; } misses[e] = (misses[e] || 0) + 1; if (misses[e] >= 4) CALL.drop(e, (CALL.peers[e].name || '').split(' ')[0] + ' left the call.'); });
      }).catch(function () {}).then(function () {
        if (CALL.c !== c || CALL.ended) return;
        if (CALL.everyone && !Object.keys(CALL.peers).length) { CALL.hangup('The call has ended.'); return; }
        setTimeout(step, Date.now() - started < 45000 || !CALL.everyone ? 1000 : 2500);
      });
    };
    step();
  };
  CALL.drop = function (email, why) {
    var P = CALL.peers[email]; if (!P) return; try { P.pc.close(); } catch (e) {} delete CALL.peers[email];
    var t = document.getElementById('zmt-' + email.replace(/[^a-z0-9]/gi, '_')); if (t) t.remove();
    if (why) CALL.msg(why);
    if (!Object.keys(CALL.peers).length && CALL.ov) { var b = CALL.ov.querySelector('.zm-body'); if (!b.querySelector('.zm-wait')) b.insertBefore(el('<div class="zm-wait"><div class="zm-av">' + esc(ini(CALL.c.title)) + '</div><div class="zm-ws">Waiting&hellip;</div></div>'), b.firstChild); }
  };
  CALL.clock = function () { if (!CALL.ov || !CALL.t0) return; var t = fmt((Date.now() - CALL.t0) / 1000), n = Object.keys(CALL.peers).length; CALL.sub(t + (n > 1 ? ' &middot; ' + (n + 1) + ' people' : '')); var pt = CALL.ov.querySelector('.zm-ptm'); if (pt) pt.textContent = t; };
  CALL.msg = function (t) { if (!CALL.ov) return; var b = CALL.ov.querySelector('.zm-body'), m = el('<div class="zm-msg">' + esc(t) + '</div>'); b.appendChild(m); setTimeout(function () { m.remove(); }, 4500); };
  CALL.fail = function (t) { if (!CALL.ov) return; CALL.ov.querySelector('.zm-body').innerHTML = '<div class="zm-wait"><div style="font-size:46px">&#9888;&#65039;</div><div style="max-width:420px">' + esc(t) + '</div></div>'; CALL.sub('Not connected'); CALL.cleanup(false); setTimeout(function () { CALL.close(); }, 6000); };
  CALL.hangup = function (why) {
    if (!CALL.c || CALL.ended) return; CALL.ended = true;
    var c = CALL.c, secs = CALL.t0 ? (Date.now() - CALL.t0) / 1000 : 0;
    Object.keys(CALL.peers).forEach(function (e) { rpc('callSignal', [c.id, e, { type: 'bye' }]).catch(function () {}); });
    rpc('callLeave', [c.id, secs]).catch(function () {});
    CALL.cleanup(true);
    if (CALL.ov) { CALL.ov.classList.remove('min'); CALL.ov.querySelector('.zm-body').innerHTML = '<div class="zm-wait"><div style="font-size:46px">&#128222;</div><div>' + esc(why || 'Call ended') + (secs ? '<br><span style="color:#94a3b8">' + fmt(secs) + '</span>' : '') + '</div></div>'; CALL.sub('Ended'); }
    setTimeout(CALL.close, 1800);
    tell({ zub: 'callEnded', id: c.id, seconds: secs });
  };
  CALL.cleanup = function () {
    clearInterval(CALL.timer); CALL.timer = null;
    Object.keys(CALL.peers).forEach(function (e) { try { CALL.peers[e].pc.close(); } catch (x) {} }); CALL.peers = {};
    if (CALL.local) CALL.local.getTracks().forEach(function (t) { t.stop(); }); CALL.local = null; keepAwake(false);
  };
  CALL.close = function () { if (CALL.ov) CALL.ov.remove(); CALL.ov = null; CALL.c = null; };
  window.addEventListener('beforeunload', function () { if (CALL.c && !CALL.ended) { CALL.hangup(); } });

  /* ═════════════════════ MEETING RECORDER ═════════════════════ */
  var REC = { ov: null };
  REC.open = function (r) {
    if (REC.ov) { REC.ov.classList.remove('min'); return; }
    var S = { sid: r.sid, info: { title: r.title, kind: r.kind, ai: r.ai !== false, name: r.name }, MODE: 'in-person', stream: null, extra: [], rec: null, mime: '', chunks: [], part: 0, partStart: 0, t0: 0, tick: null, cut: null, queue: [], sending: false, stopping: false, sent: 0, failed: 0, ac: null, an: null, fin: false };
    var PART_MS = 5 * 60 * 1000;
    REC.ov = el('<div class="zm-ov zm-rec"><div class="zm-pill">&#9210; <span class="zm-ptm">Recording</span></div><div class="zm-head"><b>&#127897; ' + esc(r.title) + '<small>' + esc(r.name || '') + '</small></b><button class="zm-x zm-mn" style="display:none">&#8600; Minimise</button><button class="zm-x zm-cl">&#10005;</button></div><div class="zm-mid zm-body" style="display:flex"></div></div>');
    document.body.appendChild(REC.ov);
    var $ = function (s) { return REC.ov.querySelector(s); }, mid = $('.zm-mid');
    $('.zm-cl').onclick = function () { if (S.t0 && !S.fin) { if (!confirm('The meeting is still recording. Stop and finish it?')) return; stopAll(true); return; } REC.close(); };
    $('.zm-mn').onclick = function () { REC.ov.classList.add('min'); };
    $('.zm-pill').onclick = function () { REC.ov.classList.remove('min'); };
    var canScreen = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    function setup() {
      mid.innerHTML = '<div class="zm-dot">&#127897;</div><div class="zm-mode"><button id="zm-m1" class="on">&#128101; In-person meeting</button>' + (canScreen ? '<button id="zm-m2">&#128187; Online call (this computer)</button>' : '') + '</div>'
        + '<div class="zm-st" id="zm-hint"></div><label class="zm-chk"><input type="checkbox" id="zm-ok"> I have told everyone in this meeting that it is being recorded' + (S.info.ai ? ' and will be transcribed by AI' : '') + '.</label><button class="zm-btn zm-go" id="zm-start">&#9210; Start recording</button>';
      $('#zm-m1').onclick = function () { pick('in-person'); }; if ($('#zm-m2')) $('#zm-m2').onclick = function () { pick('online'); };
      $('#zm-start').onclick = start; pick(S.info.kind === 'online' && canScreen ? 'online' : 'in-person');
    }
    function pick(k) { S.MODE = k; var a = $('#zm-m1'), b = $('#zm-m2'); if (a) a.className = k === 'in-person' ? 'on' : ''; if (b) b.className = k === 'online' ? 'on' : '';
      $('#zm-hint').innerHTML = k === 'online' ? 'Join your call in another tab first. When you press Start, choose <b>that tab</b> and tick <b>Share tab audio</b>. Your own microphone is added automatically.' : 'Put the phone or laptop in the middle of the table. Keep this screen on until the meeting ends &mdash; you can minimise the recorder and keep using the portal.'; }
    function fail(m, again) { mid.innerHTML = '<div class="zm-dot">&#9888;&#65039;</div><div class="zm-st">' + m + '</div>' + (again ? '<button class="zm-btn zm-alt" id="zm-again">Try again</button>' : ''); if (again) $('#zm-again').onclick = setup; }
    function mix(list) { S.ac = new (window.AudioContext || window.webkitAudioContext)(); var dst = S.ac.createMediaStreamDestination(); list.forEach(function (s) { if (s.getAudioTracks().length) S.ac.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(dst); }); return dst.stream; }
    function start() {
      if (!$('#zm-ok').checked) { alert('Please confirm that everyone knows the meeting is being recorded.'); return; }
      var md = navigator.mediaDevices; if (!md || !md.getUserMedia || typeof MediaRecorder === 'undefined') { fail('This browser cannot record. Please use Chrome, Edge or Safari, or the DRGL app.'); return; }
      var mic = md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (S.MODE === 'online') md.getDisplayMedia({ video: true, audio: true }).then(function (ds) {
        S.extra.push(ds); if (!ds.getAudioTracks().length) { ds.getTracks().forEach(function (t) { t.stop(); }); fail('No call sound was shared. Press Start again, choose the call\u2019s TAB and tick \u201cShare tab audio\u201d.', true); return; }
        mic.then(function (ms) { S.extra.push(ms); go(mix([ds, ms])); }, function () { go(mix([ds])); });
      }, function () { fail('Screen sharing was cancelled.', true); });
      else mic.then(function (ms) { S.extra.push(ms); go(ms); }, function (e) { fail('The microphone is blocked (' + esc(e && e.name || '') + '). Allow the microphone for this page (or for the DRGL app in the phone settings), then try again.', true); });
    }
    function go(st) {
      S.stream = st; S.mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].filter(function (t) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0] || '';
      keepAwake(true);
      try { S.ac = S.ac || new (window.AudioContext || window.webkitAudioContext)(); S.an = S.ac.createAnalyser(); S.an.fftSize = 256; S.ac.createMediaStreamSource(st).connect(S.an); } catch (e) {}
      S.t0 = Date.now(); REC.ov.classList.add('zm-recon'); $('.zm-mn').style.display = '';
      mid.innerHTML = '<div class="zm-dot" id="zm-dot">&#127897;</div><div class="zm-time" id="zm-tm">00:00</div><div class="zm-st">Recording&hellip; parts are saved every 5 minutes. You can minimise this and keep using the portal.</div><div class="zm-parts" id="zm-pt">&nbsp;</div><button class="zm-btn zm-stop" id="zm-stop">&#9632; Stop &amp; finish</button>';
      $('#zm-stop').onclick = function () { stopAll(false); };
      S.tick = setInterval(function () { var t = fmt((Date.now() - S.t0) / 1000), e = $('#zm-tm'); if (e) e.textContent = t; var p = $('.zm-ptm'); if (p) p.textContent = 'Recording ' + t;
        if (S.an && $('#zm-dot')) { var d = new Uint8Array(S.an.frequencyBinCount); S.an.getByteFrequencyData(d); var v = 0; for (var i = 0; i < d.length; i++) v += d[i]; v = Math.min(40, v / d.length / 2); $('#zm-dot').style.boxShadow = '0 0 0 ' + v + 'px rgba(239,68,68,.35)'; } }, 200);
      newPart();
    }
    function newPart() {
      S.part++; S.partStart = Date.now(); S.chunks = []; var p = S.part;
      S.rec = S.mime ? new MediaRecorder(S.stream, { mimeType: S.mime, audioBitsPerSecond: 32000 }) : new MediaRecorder(S.stream);
      S.rec.ondataavailable = function (e) { if (e.data && e.data.size) S.chunks.push(e.data); };
      S.rec.onstop = function () { var b = new Blob(S.chunks, { type: S.rec.mimeType || S.mime || 'audio/webm' }), secs = (Date.now() - S.partStart) / 1000; S.queue.push({ part: p, blob: b, secs: secs }); pump(); if (!S.stopping) newPart(); else finishWhenSent(); };
      S.rec.start(1000); clearTimeout(S.cut); S.cut = setTimeout(function () { if (S.rec && S.rec.state === 'recording') S.rec.stop(); }, PART_MS);
    }
    function pump() { if (S.sending || !S.queue.length) return; S.sending = true; var q = S.queue[0], rd = new FileReader(); rd.onload = function (e) { send(q, String(e.target.result).split(',')[1], 0); }; rd.readAsDataURL(q.blob); }
    function send(q, b64, tries) {
      rpc('recPart', [S.sid, { part: q.part, base64: b64, mime: q.blob.type, seconds: q.secs }], 300000)
        .then(function () { S.queue.shift(); S.sent++; S.sending = false; show(); pump(); finishWhenSent(); })
        .catch(function (e) { if (tries < 4) { setTimeout(function () { send(q, b64, tries + 1); }, 3000 * (tries + 1)); return; } S.queue.shift(); S.failed++; S.sending = false; show(e && e.message); pump(); finishWhenSent(); });
    }
    function show(err) { var e = $('#zm-pt'); if (e) e.innerHTML = S.sent + ' part' + (S.sent === 1 ? '' : 's') + ' saved' + (S.queue.length ? ' \u00b7 ' + S.queue.length + ' uploading\u2026' : '') + (S.failed ? ' \u00b7 <span style="color:#fca5a5">' + S.failed + ' failed' + (err ? ': ' + esc(err) : '') + '</span>' : ''); }
    function stopAll(force) {
      if (S.stopping) return; if (!force && !confirm('Stop recording and finish the meeting?')) return;
      S.stopping = true; clearInterval(S.tick); clearTimeout(S.cut); REC.ov.classList.remove('min');
      mid.innerHTML = '<div class="zm-dot">&#9203;</div><div class="zm-st" id="zm-fin">Saving the last part&hellip;</div><div class="zm-parts" id="zm-pt"></div>'; show();
      if (S.rec && S.rec.state !== 'inactive') S.rec.stop(); else finishWhenSent();
    }
    function finishWhenSent() {
      if (!S.stopping || S.sending || S.queue.length || (S.rec && S.rec.state !== 'inactive') || S.fin) return; S.fin = true;
      try { [S.stream].concat(S.extra).forEach(function (s) { s && s.getTracks().forEach(function (t) { t.stop(); }); }); } catch (e) {} keepAwake(false);
      REC.ov.classList.remove('zm-recon'); $('.zm-mn').style.display = 'none';
      var f = $('#zm-fin'); if (f) f.textContent = S.info.ai ? 'Writing the transcript and minutes\u2026 this can take a minute.' : 'Saving\u2026';
      rpc('recDone', [S.sid, { seconds: (Date.now() - S.t0) / 1000 }], 330000).then(function (r) {
        var info = fmt((Date.now() - S.t0) / 1000) + ', ' + S.sent + ' part' + (S.sent === 1 ? '' : 's') + (S.failed ? ', ' + S.failed + ' failed' : '');
        var h = '<div class="zm-dot">&#9989;</div><div class="zm-st"><b>Meeting saved</b> (' + info + ').</div>';
        if (r && r.summary) h += '<div class="zm-card"><b>Summary</b>\n' + esc(r.summary) + '</div>'; if (r && r.note) h += '<div class="zm-st">' + esc(r.note) + '</div>';
        h += '<div class="zm-st">The full transcript, minutes and recording are in <b>Meetings</b>.</div><button class="zm-btn zm-alt" id="zm-done">Done</button>';
        mid.innerHTML = h; $('#zm-done').onclick = REC.close; tell({ zub: 'recFinished', sid: S.sid });
      }).catch(function (e) { var f2 = $('#zm-fin'); if (f2) f2.textContent = 'The recording parts are saved, but finishing failed (' + (e && e.message) + '). Open Meetings in the portal and press \u201cTranscribe & write minutes\u201d.'; tell({ zub: 'recFinished', sid: S.sid }); });
    }
    rpc('recInfo', [r.sid]).then(function (x) { S.info = { title: x.title, kind: x.kind, ai: x.ai, name: x.name }; setup(); }).catch(function (e) { fail(esc(e.message)); });
    window.addEventListener('beforeunload', function (e) { if (S.t0 && !S.fin) { e.preventDefault(); e.returnValue = 'The meeting is still recording.'; } });
  };
  REC.close = function () { if (REC.ov) REC.ov.remove(); REC.ov = null; };
})();
