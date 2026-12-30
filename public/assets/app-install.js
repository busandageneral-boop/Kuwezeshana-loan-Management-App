/* KUWEZESHANA – install as an app (Android, iPhone, iPad, Windows, Mac, Chromebook) and offline support. */
'use strict';
(() => {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* still works as a website */ }); });
  }
  let deferred = null;
  const sw = () => { try { return (typeof K !== 'undefined' ? K.lang : localStorage.getItem('kw_lang')) !== 'en'; } catch { return true; } };
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; paint(); });
  window.addEventListener('appinstalled', () => { deferred = null; paint(); try { K.track('installed'); } catch { /* ignore */ } });
  function paint() {
    document.querySelectorAll('[data-install-app]').forEach((b) => {
      b.hidden = standalone();
      const t = sw() ? '📲 Pakua app' : '📲 Install app';
      if (b.textContent !== t) b.textContent = t;
      b.title = sw() ? 'Weka Kuwezeshana kama app kwenye simu, tablet au kompyuta' : 'Install Kuwezeshana as an app on your phone, tablet or computer';
    });
  }
  function help() {
    const S = sw();
    const steps = ios()
      ? (S ? ['Fungua ukurasa huu kwa <b>Safari</b>.', 'Gusa kitufe cha <b>Shiriki</b> (mraba wenye mshale ⬆️) chini ya skrini.', 'Chagua <b>Add to Home Screen</b> (Ongeza kwenye Skrini ya Mwanzo), kisha <b>Add</b>.']
        : ['Open this page in <b>Safari</b>.', 'Tap the <b>Share</b> button (square with an arrow ⬆️) at the bottom.', 'Choose <b>Add to Home Screen</b>, then <b>Add</b>.'])
      : (S ? ['Fungua ukurasa huu kwa <b>Chrome</b>, <b>Edge</b> au <b>Samsung Internet</b>.', 'Gusa menyu <b>⋮</b> (juu kulia).', 'Chagua <b>Install app</b> au <b>Add to Home screen</b>.']
        : ['Open this page in <b>Chrome</b>, <b>Edge</b> or <b>Samsung Internet</b>.', 'Open the <b>⋮</b> menu (top right).', 'Choose <b>Install app</b> or <b>Add to Home screen</b>.']);
    const box = document.createElement('div');
    box.className = 'ov'; box.setAttribute('role', 'dialog');
    box.innerHTML = `<div class="box sm" style="color:var(--ink,#111);background:var(--bg,#fff)"><div class="hd"><h2 style="margin:0">${S ? 'Pakua app ya Kuwezeshana' : 'Install the Kuwezeshana app'}</h2><button class="btn sm" data-x>${S ? 'Funga' : 'Close'}</button></div>
      <p>${S ? 'Inafanya kazi kwenye simu, tablet na kompyuta – Android, iPhone, iPad, Windows na Mac. Haichukui nafasi kubwa.' : 'Works on phones, tablets and computers – Android, iPhone, iPad, Windows and Mac. It takes very little space.'}</p>
      <ol class="tips">${steps.map((x) => `<li>${x}</li>`).join('')}</ol>
      <p class="hint">${S ? 'Mtumie mtu mwingine kiungo hiki apate app:' : 'Send this link to someone so they can get the app:'} <a href="/app#share">${location.host}/app</a></p></div>`;
    box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('[data-x]')) box.remove(); });
    document.body.appendChild(box);
  }
  document.addEventListener('click', async (e) => {
    const sh = e.target.closest && e.target.closest('[data-share]'); if (sh) { try { K.track('share', { channel: sh.dataset.share }); } catch { /* ignore */ } return; }
    const b = e.target.closest && e.target.closest('[data-install-app]'); if (!b) return;
    try { K.track('install_click'); } catch { /* ignore */ }
    e.preventDefault();
    if (deferred) { deferred.prompt(); try { await deferred.userChoice; } catch { /* closed */ } deferred = null; paint(); } else help();
  });
  let q = false;
  new MutationObserver(() => { if (!q) { q = true; requestAnimationFrame(() => { q = false; paint(); }); } }).observe(document.documentElement, { childList: true, subtree: true });
})();
