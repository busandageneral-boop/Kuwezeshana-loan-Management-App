/* KUWEZESHANA – app download page (/app, /pakua): a link anyone can share to install the app. */
'use strict';
(() => {
  const { $, $$, esc, T, toast } = K;
  const link = `${location.origin}/app`;
  const ua = navigator.userAgent;
  const dev = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /Android/i.test(ua) ? 'android' : 'computer';
  const installed = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const msg = () => T(`Pakua app ya KUWEZESHANA – mikopo ya Busanda General Company Limited. Fungua kiungo hiki kwenye simu au kompyuta yako: ${link}`, `Get the KUWEZESHANA app – loans from Busanda General Company Limited. Open this link on your phone or computer: ${link}`);
  const steps = () => ({
    android: [T('Android (simu au tablet)', 'Android (phone or tablet)'), '🤖', [T('Fungua kiungo hiki kwa <b>Chrome</b> au <b>Samsung Internet</b>.', 'Open this link in <b>Chrome</b> or <b>Samsung Internet</b>.'), T('Gusa <b>📲 Pakua app</b> hapo juu, kisha <b>Install</b>.', 'Tap <b>📲 Install app</b> above, then <b>Install</b>.'), T('Au fungua menyu <b>⋮</b> → <b>Install app / Add to Home screen</b>.', 'Or open the <b>⋮</b> menu → <b>Install app / Add to Home screen</b>.')]],
    ios: [T('iPhone na iPad', 'iPhone and iPad'), '', [T('Fungua kiungo hiki kwa <b>Safari</b>.', 'Open this link in <b>Safari</b>.'), T('Gusa kitufe cha <b>Shiriki</b> (mraba wenye mshale ⬆️).', 'Tap the <b>Share</b> button (square with an arrow ⬆️).'), T('Chagua <b>Add to Home Screen</b>, kisha <b>Add</b>.', 'Choose <b>Add to Home Screen</b>, then <b>Add</b>.')]],
    computer: [T('Kompyuta (Windows, Mac, Chromebook)', 'Computer (Windows, Mac, Chromebook)'), '💻', [T('Fungua kiungo hiki kwa <b>Chrome</b> au <b>Edge</b>.', 'Open this link in <b>Chrome</b> or <b>Edge</b>.'), T('Bofya <b>📲 Pakua app</b> hapo juu, au alama ya kusakinisha kwenye upau wa anwani.', 'Click <b>📲 Install app</b> above, or the install icon in the address bar.'), T('App inafunguka kwenye dirisha lake na kuwa kwenye menyu ya Start / Dock.', 'The app opens in its own window and appears in the Start menu / Dock.')]],
  });
  function render() {
    document.documentElement.lang = K.lang;
    const order = [dev, ...['android', 'ios', 'computer'].filter((d) => d !== dev)];
    $('#root').innerHTML = `<div class="lp">
      <header class="l-lt"><a class="l-brand" href="/"><img src="/assets/icon.svg" alt="" width="52" height="52"><div><div class="l-co">BUSANDA GENERAL COMPANY LIMITED</div><b>KUWEZESHANA</b><div class="l-tag">${T('Mfumo wa Usimamizi wa Mikopo', 'Loan Management System')}</div></div></a>
        <nav><a class="l-pill" href="/">${T('Tovuti', 'Website')}</a><button class="l-pill" id="lang" type="button">${K.lang === 'en' ? 'Kiswahili' : 'English'}</button><button class="l-pill theme-btn" type="button" data-theme-toggle></button></nav></header>
      <section class="l-hero l-band"><div class="l-wrap ap-hero">
        <img class="ap-icon" src="/assets/icon.svg" alt="Kuwezeshana" width="132" height="132">
        <div><h1>${T('Pakua app ya Kuwezeshana', 'Get the Kuwezeshana app')}</h1>
          <p>${T('Omba mkopo, lipa kwa Lipa Namba na fuatilia salio lako kutoka kwenye simu yako. Inafanya kazi kwenye Android, iPhone, iPad na kompyuta – bure, na haichukui nafasi kubwa.', 'Apply for a loan, pay with Lipa Namba and follow your balance from your phone. Works on Android, iPhone, iPad and computers – free, and it takes very little space.')}</p>
          ${installed() ? `<p class="ap-done">✓ ${T('App tayari imewekwa kwenye kifaa hiki.', 'The app is already installed on this device.')}</p><a class="l-btn l-acc" href="/">${T('Fungua app', 'Open the app')} →</a>`
            : `<div class="l-btns"><button class="l-btn l-acc ap-big" type="button" data-install-app></button><a class="l-btn l-call" href="#share">${T('Shiriki kiungo', 'Share the link')}</a></div>`}
        </div></div></section>
      <section class="l-band"><div class="l-wrap"><h2 class="l-sec">${T('Jinsi ya kuweka app', 'How to install')}</h2>
        <div class="ap-grid">${order.map((d) => { const [title, icon, list] = steps()[d]; return `<div class="ap-card ${d === dev ? 'ap-me' : ''}"><div class="ap-h">${icon ? icon + ' ' : ''}${esc(title)}${d === dev ? `<span class="ap-tag">${T('Kifaa chako', 'Your device')}</span>` : ''}</div><ol>${list.map((x) => `<li>${x}</li>`).join('')}</ol></div>`; }).join('')}</div></div></section>
      <section class="l-band l-soft" id="share"><div class="l-wrap ap-share">
        <div class="ap-qr"><img src="/api/public/app-qr.svg" alt="${T('QR code ya kupakua app', 'QR code to get the app')}" width="220" height="220"><p class="l-note">${T('Changanua kwa kamera ya simu', 'Scan with a phone camera')}</p></div>
        <div><h2 class="l-sec">${T('Mtumie mtu mwingine kiungo', 'Send the link to someone')}</h2>
          <p>${T('Mtu yeyote anaweza kufungua kiungo hiki na kuweka app kwenye simu au kompyuta yake.', 'Anyone can open this link and install the app on their phone or computer.')}</p>
          <div class="ap-link"><input id="ap-url" readonly value="${esc(link)}" aria-label="${T('Kiungo cha app', 'App link')}"><button class="l-btn" id="ap-copy" type="button">${T('Nakili', 'Copy')}</button></div>
          <div class="l-btns ap-btns">
            ${navigator.share ? `<button class="l-btn l-acc" id="ap-share" type="button">📤 ${T('Shiriki', 'Share')}</button>` : ''}
            <a class="l-btn l-wa" data-share="whatsapp" href="https://wa.me/?text=${encodeURIComponent(msg())}" target="_blank" rel="noopener">WhatsApp</a>
            <a class="l-btn" data-share="sms" href="sms:?&body=${encodeURIComponent(msg())}">SMS</a>
            <a class="l-btn" data-share="email" href="mailto:?subject=${encodeURIComponent(T('App ya Kuwezeshana', 'Kuwezeshana app'))}&body=${encodeURIComponent(msg())}">${T('Barua pepe', 'E-mail')}</a>
          </div></div></div></section>
      <footer class="l-lf"><div class="l-wrap"><b>Busanda General Company Limited · KUWEZESHANA</b><br><a href="/">${T('Rudi tovutini', 'Back to the website')}</a></div></footer></div>`;
    $('#lang').onclick = () => { K.setLang(K.lang === 'en' ? 'sw' : 'en'); render(); };
    $('#ap-copy').onclick = async () => { K.track('share', { channel: 'copy' }); try { await navigator.clipboard.writeText(link); toast(T('Kiungo kimenakiliwa', 'Link copied')); } catch { $('#ap-url').select(); toast(T('Chagua kiungo uinakili', 'Select the link and copy it')); } };
    if ($('#ap-share')) $('#ap-share').onclick = async () => { K.track('share', { channel: 'native' }); try { await navigator.share({ title: T('App ya Kuwezeshana', 'Kuwezeshana app'), text: msg(), url: link }); } catch { /* closed */ } };
  }
  render();
  K.track('visit');
})();
