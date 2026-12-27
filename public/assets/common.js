/* KUWEZESHANA – shared browser helpers (no inline scripts: the security policy forbids them) */
'use strict';
const K = (() => {
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tzs = (n) => 'TZS ' + Math.round(Number(n) || 0).toLocaleString('en-US');
  const fmtD = (d) => (d ? new Date(String(d).length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const fmtT = (t) => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const fmtPh = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 12 ? `+255 ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}` : p || ''; };
  const waUrl = (n, t) => (n ? `https://wa.me/${String(n).replace(/\D/g, '')}${t ? '?text=' + encodeURIComponent(t) : ''}` : '');
  let LANG = 'sw'; try { LANG = localStorage.getItem('kw_lang') || document.documentElement.dataset.lang || 'sw'; } catch { /* ignore */ }
  const T = (sw, en) => (LANG === 'en' ? en : sw);
  const setLang = (l) => { LANG = l; try { localStorage.setItem('kw_lang', l); } catch { /* ignore */ } };

  function toast(msg) { $$('.toast').forEach((t) => t.remove()); const e = document.createElement('div'); e.className = 'toast'; e.setAttribute('role', 'status'); e.textContent = msg; document.body.appendChild(e); setTimeout(() => e.remove(), 4000); }
  function modal(html, { small } = {}) {
    closeModal();
    const ov = document.createElement('div'); ov.className = 'ov'; ov.id = 'ov';
    ov.innerHTML = `<div class="box${small ? ' sm' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-close]')) closeModal(); });
    document.body.appendChild(ov); setTimeout(() => $('input,select,textarea,button', ov)?.focus(), 30);
    return ov;
  }
  const closeModal = () => $('#ov')?.remove();
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  // Large phone photos are shrunk before upload (max 2000 px, JPEG): faster on mobile data, and under Vercel's 4.5 MB limit.
  async function shrinkImage(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1024 * 1024) return file;
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
      return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
    } catch { return file; }
  }
  let session = { user: null, csrf: null };
  async function api(method, url, body) {
    const opts = { method, headers: {}, credentials: 'same-origin' };
    if (session.csrf && method !== 'GET') opts.headers['X-KW-CSRF'] = session.csrf;
    if (body instanceof FormData && body.get('file') instanceof File) body.set('file', await shrinkImage(body.get('file')));
    if (body instanceof FormData) opts.body = body; else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    let r;
    try { r = await fetch(url, opts); } catch { throw new Error(T('Hakuna mtandao. Jaribu tena.', 'No connection. Please try again.')); }
    const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : null;
    if (data?.csrf) session.csrf = data.csrf;
    if (r.status === 413) throw new Error(T('Faili ni kubwa mno. Tumia picha ndogo au PDF chini ya MB 4.', 'The file is too large. Use a smaller photo or a PDF under 4 MB.'));
    if (!r.ok) { const e = new Error(data?.error || `Error ${r.status}`); e.status = r.status; throw e; }
    return data;
  }
  async function loadSession() { session = await api('GET', '/api/auth/session'); return session; }

  // ---------- sign in with a code (SMS / e-mail) or Google
  function codeBox(el, { purpose, extra, validate, onDone, google, googlePurpose, sw = true, methods = ['sms', 'email', 'google'] }) {
    const L = (a, b) => (sw && LANG !== 'en' ? a : b);
    let method = methods[0], sent = null, wait = 0, timer;
    const render = () => {
      clearInterval(timer);
      el.innerHTML = `<div class="seg" role="tablist">${methods.filter((m) => m !== 'google' || google).map((m) => `<button type="button" role="tab" data-m="${m}" class="${m === method ? 'on' : ''}" aria-selected="${m === method}">${m === 'sms' ? L('Simu', 'Phone') : m === 'email' ? L('Barua pepe', 'E-mail') : 'Google'}</button>`).join('')}</div>
      <div class="one" style="margin-top:12px">${method === 'google' ? `<div id="gbtn" class="gbtn"></div><p class="hint">${L('Chagua akaunti yako ya Gmail; utarudishwa hapa.', 'Choose your Gmail account; you will come back here.')}</p>`
        : !sent ? `<div><label for="cb-id">${method === 'sms' ? L('Namba ya simu', 'Mobile number') : L('Barua pepe', 'E-mail address')}</label><input id="cb-id" ${method === 'sms' ? 'type="tel" inputmode="tel" autocomplete="tel" placeholder="07XX XXX XXX"' : 'type="email" autocomplete="email" placeholder="jina@mfano.com"'}></div>
          <button class="btn p" id="cb-send">${L('Nitumie namba ya siri', 'Send me a code')}</button>`
        : `<p class="hint" style="margin:0">${L('Imetumwa kwa', 'Sent to')} <b>${esc(sent)}</b> · <button class="lnk" id="cb-chg" type="button">${L('Badilisha', 'Change')}</button></p>
          <div><label for="cb-code">${L('Namba ya siri (tarakimu 6)', '6-digit code')}</label><input id="cb-code" class="code-in" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></div>
          <button class="btn p" id="cb-ver">${L('Thibitisha', 'Verify')}</button><button class="lnk" id="cb-re" type="button" disabled>…</button>`}
        <p class="note warn" id="cb-msg" hidden></p></div>`;
      const msg = (t, ok) => { const m = $('#cb-msg', el); m.textContent = t; m.hidden = !t; m.className = 'note ' + (ok ? 'ok' : 'warn'); };
      $$('[data-m]', el).forEach((b) => (b.onclick = () => { method = b.dataset.m; sent = null; render(); }));
      if (method === 'google') { googleButton($('#gbtn', el), googlePurpose || purpose, extra, validate, onDone, (t) => msg(t)); return; }
      if (!sent) {
        const go = async () => {
          const v = validate?.(); if (v) return msg(v);
          const b = $('#cb-send', el); b.disabled = true;
          try { const r = await api('POST', '/api/auth/code', { channel: method, target: $('#cb-id', el).value, purpose, ...(extra?.() || {}) }); sent = r.sent_to; wait = 60; render(); if (r.dev_code) msg(L('Majaribio: namba ya siri ni ', 'Test mode: the code is ') + r.dev_code, true); else msg(method === 'sms' ? L('Tumekutumia SMS yenye namba ya siri.', 'We sent you a code by SMS.') : L('Tumekutumia barua pepe yenye namba ya siri. Angalia pia "Spam".', 'We e-mailed you a code. Check Spam too.'), true); }
          catch (e) { b.disabled = false; msg(e.message); }
        };
        $('#cb-send', el).onclick = go; $('#cb-id', el).onkeydown = (e) => { if (e.key === 'Enter') go(); }; $('#cb-id', el).focus();
      } else {
        const re = $('#cb-re', el);
        const tick = () => { re.disabled = wait > 0; re.textContent = wait > 0 ? L(`Tuma tena baada ya ${wait}s`, `Resend in ${wait}s`) : L('Tuma namba nyingine', 'Send a new code'); wait = Math.max(0, wait - 1); };
        tick(); timer = setInterval(tick, 1000);
        re.onclick = async () => { try { const r = await api('POST', '/api/auth/code', { channel: method, target: sent, purpose, ...(extra?.() || {}) }); wait = 60; msg(r.dev_code ? 'Test code: ' + r.dev_code : L('Namba mpya imetumwa.', 'New code sent.'), true); } catch (e) { msg(e.message); } };
        $('#cb-chg', el).onclick = () => { sent = null; render(); };
        const ver = async () => { const b = $('#cb-ver', el); b.disabled = true; try { const r = await api('POST', '/api/auth/verify', { channel: method, target: sent, purpose, code: $('#cb-code', el).value }); clearInterval(timer); await loadSession(); onDone(r.user); } catch (e) { b.disabled = false; msg(e.message); } };
        $('#cb-ver', el).onclick = ver; $('#cb-code', el).onkeydown = (e) => { if (e.key === 'Enter') ver(); }; $('#cb-code', el).focus();
      }
    };
    render();
  }

  let gsiLoading = null;
  function googleButton(el, purpose, extra, validate, onDone, onErr) {
    if (!session.google_client_id) { el.innerHTML = `<p class="hint">Google sign-in is not set up yet.</p>`; return; }
    gsiLoading = gsiLoading || new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
    gsiLoading.then(() => {
      google.accounts.id.initialize({ client_id: session.google_client_id, callback: async (resp) => {
        const v = validate?.(); if (v) return onErr(v);
        try { const r = await api('POST', '/api/auth/google', { credential: resp.credential, purpose, ...(extra?.() || {}) }); await loadSession(); onDone(r.user); } catch (e) { onErr(e.message); }
      } });
      google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'continue_with', width: Math.min(360, el.clientWidth || 320) });
    }).catch(() => onErr('Google could not be reached'));
  }

  // ---------- automatic sign-out after inactivity (the server enforces it too)
  function idleWatch(minutes, onTimeout) {
    let last = Date.now(), warned = null;
    const bump = () => { last = Date.now(); if (warned) { warned.remove(); warned = null; } };
    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((e) => addEventListener(e, bump, { passive: true }));
    setInterval(() => {
      const left = minutes * 60 - (Date.now() - last) / 1000;
      if (left <= 0) onTimeout();
      else if (left < 90 && !warned) { warned = document.createElement('div'); warned.className = 'idle'; warned.setAttribute('role', 'status'); warned.textContent = T('Hakuna shughuli: utatolewa hivi karibuni. Gusa popote kuendelea.', 'No activity: you will be signed out soon. Tap anywhere to stay.'); document.body.appendChild(warned); }
    }, 5000);
  }
  async function signOut(all) { try { await api('POST', all ? '/api/auth/logout-all' : '/api/auth/logout', {}); } catch { /* ignore */ } session = { user: null, csrf: null }; }

  // ---- passkeys (fingerprint / face / screen lock), using the browser's built-in WebAuthn
  const b64u = { dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0)).buffer,
    enc: (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') };
  const passkeySupported = () => !!(window.PublicKeyCredential && navigator.credentials?.create);
  const pkErr = (e) => new Error(e?.name === 'NotAllowedError' ? T('Umeghairi au muda umeisha. Jaribu tena.', 'Cancelled or timed out. Try again.')
    : e?.name === 'InvalidStateError' ? T('Kifaa hiki tayari kina passkey yako.', 'This device already has your passkey.') : (e?.message || String(e)));
  async function passkeyAdd(remember) {
    const { options: o, ticket } = await api('POST', '/api/auth/passkey/register-options', {});
    let c;
    try {
      c = await navigator.credentials.create({ publicKey: { ...o, challenge: b64u.dec(o.challenge), user: { ...o.user, id: b64u.dec(o.user.id) },
        excludeCredentials: (o.excludeCredentials || []).map((x) => ({ ...x, id: b64u.dec(x.id) })) } });
    } catch (e) { throw pkErr(e); }
    const response = { id: c.id, rawId: b64u.enc(c.rawId), type: c.type, clientExtensionResults: c.getClientExtensionResults?.() || {}, authenticatorAttachment: c.authenticatorAttachment,
      response: { clientDataJSON: b64u.enc(c.response.clientDataJSON), attestationObject: b64u.enc(c.response.attestationObject), transports: c.response.getTransports?.() || [] } };
    return api('POST', '/api/auth/passkey/register', { ticket, response, remember: !!remember });
  }
  async function passkeySignIn(remember) {
    const { options: o, ticket } = await api('POST', '/api/auth/passkey/options', {});
    let c;
    try {
      c = await navigator.credentials.get({ publicKey: { ...o, challenge: b64u.dec(o.challenge), allowCredentials: (o.allowCredentials || []).map((x) => ({ ...x, id: b64u.dec(x.id) })) } });
    } catch (e) { throw pkErr(e); }
    const response = { id: c.id, rawId: b64u.enc(c.rawId), type: c.type, clientExtensionResults: c.getClientExtensionResults?.() || {}, authenticatorAttachment: c.authenticatorAttachment,
      response: { clientDataJSON: b64u.enc(c.response.clientDataJSON), authenticatorData: b64u.enc(c.response.authenticatorData), signature: b64u.enc(c.response.signature), userHandle: c.response.userHandle ? b64u.enc(c.response.userHandle) : undefined } };
    const r = await api('POST', '/api/auth/passkey/verify', { ticket, response, remember: !!remember });
    await loadSession(); return r;
  }

  return { passkeySupported, passkeyAdd, passkeySignIn, $, $$, esc, tzs, fmtD, fmtT, fmtPh, waUrl, T, setLang, get lang() { return LANG; }, toast, modal, closeModal, api, loadSession, get session() { return session; }, codeBox, idleWatch, signOut };
})();
