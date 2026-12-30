/* KUWEZESHANA – public website and customer portal */
'use strict';
(() => {
  const { $, $$, esc, tzs, fmtD, fmtT, fmtPh, waUrl, T, toast, api, pname } = K;
  let INFO = { company: {}, products: [] };
  const FREQ = { daily: ['kila siku', 'daily'], weekly: ['kila wiki', 'weekly'], monthly: ['kila mwezi', 'monthly'] };
  const fq = (f) => T(...(FREQ[f] || [f, f]));

  function top(active) {
    const c = INFO.company, u = K.session.user;
    return `<header class="top"><div class="in"><a class="brand" href="#/" aria-label="${esc(c.project || 'KUWEZESHANA')} – home"><img class="brand-logo" src="/assets/icon.svg" alt="" width="44" height="44"><div><div class="co">${esc((c.name || '').toUpperCase())}</div><b class="pj">${esc(c.project || 'KUWEZESHANA')}</b><div class="tag">Loan Management System</div></div></a>
      <nav aria-label="Main">
        <a href="#/" class="${active === 'home' ? 'on' : ''}">${active === 'acct' ? '← ' + T('Rudi tovutini', 'Back to website') : T('Mwanzo', 'Home')}</a>
        <a href="#/akaunti" class="${active === 'acct' ? 'on' : ''}">${u?.kind === 'customer' ? T('Akaunti yangu', 'My account') : T('Fungua akaunti / Ingia', 'Open account / Sign in')}</a>
        <a href="/staff">${T('Wafanyakazi', 'Staff portal')}</a>
        <a href="/staff#/admin">${T('Msimamizi', 'Admin')}</a>
        <button id="lang" type="button">${K.lang === 'en' ? 'Kiswahili' : 'English'}</button>
        <button type="button" class="theme-btn" data-theme-toggle></button>
        <button type="button" data-install-app hidden></button>
      </nav></div></header>`;
  }
  const foot = () => { const c = INFO.company; return `<footer class="foot"><div class="in"><span>© ${new Date().getFullYear()} ${esc(c.name)} · ${esc(c.project)}</span><span>${c.help_phone ? `${T('Msaada', 'Help')}: <a href="tel:${esc(c.help_phone)}">${esc(fmtPh(c.help_phone))}</a>` : ''}${c.whatsapp ? ` · WhatsApp <a href="${esc(waUrl(c.whatsapp))}" target="_blank" rel="noopener">${esc(fmtPh(c.whatsapp))}</a>` : ''}${c.help_hours ? ' · ' + esc(c.help_hours) : ''}</span></div></footer>`; };
  const bindTop = () => { $('#lang').onclick = () => { K.setLang(K.lang === 'en' ? 'sw' : 'en'); document.documentElement.lang = K.lang; route(); }; };

  // ------------------------------------------------------------------ home page (landing)
  const DESC = [[/biashara|business/i, 'Kwa wafanyabiashara wadogo: mtaji wa duka, genge, mama lishe.', 'For small traders: shop stock, market stalls, food vendors.'],
    [/binafsi|individual|personal/i, 'Kwa mtu mmoja mwenye kipato au biashara: mahitaji ya biashara, ada za shule, au mahitaji binafsi.', 'For one person with an income or business: business needs, school fees or personal needs.'],
    [/kikundi|group/i, 'Kwa vikundi vya wanachama 5–30 wanaodhaminiana.', 'For groups of 5–30 members who guarantee each other.'],
    [/mshahara|salary/i, 'Kwa waajiriwa wenye mshahara wa kila mwezi.', 'For employees with a monthly salary.']];
  const descOf = (name) => { const d = DESC.find(([re]) => re.test(name)); return d ? T(d[1], d[2]) : ''; };
  const UNIT = { daily: ['siku', 'days'], weekly: ['wiki', 'weeks'], monthly: ['miezi', 'months'] };
  const PER = { daily: ['kila siku', 'per day'], weekly: ['kila wiki', 'per week'], monthly: ['kila mwezi', 'per month'] };
  const kind = (t) => (t === 'reducing' ? T('Riba inayopungua', 'Reducing balance') : T('Riba ya kawaida (flat)', 'Flat rate'));

  function home() {
    const c = INFO.company, ps = INFO.products, u = K.session.user;
    const wa = (text) => (c.whatsapp ? waUrl(c.whatsapp, text) : '');
    const helpBtns = () => `${c.help_phone ? `<a class="l-btn l-call" href="tel:${esc(c.help_phone)}">${T('Piga simu', 'Call us')} ${esc(fmtPh(c.help_phone))}</a>` : ''}${c.whatsapp ? `<a class="l-btn l-wa" href="${esc(wa(T('Habari KUWEZESHANA, naomba msaada.', 'Hello KUWEZESHANA, I need help.')))}" target="_blank" rel="noopener">WhatsApp ${esc(fmtPh(c.whatsapp))}</a>` : ''}`;
    const accLabel = u?.kind === 'customer' ? T('Akaunti yangu', 'My account') : T('Akaunti', 'Account');
    const STEPS = [[T('Fungua akaunti', 'Open an account'), T('Kwa namba ya siri ya SMS, barua pepe au Gmail – hapa mtandaoni, au tupigie au tuandikie WhatsApp.', 'With an SMS code, an e-mail code or Gmail – right here, or call or WhatsApp us.')],
      [T('Leta nyaraka', 'Bring documents'), T('Kitambulisho cha NIDA, picha ndogo, mdhamini, na leseni ya biashara au TIN kama unayo.', 'NIDA ID, passport photo, a guarantor, and a business licence or TIN if you have one.')],
      [T('Tathmini', 'Assessment'), T('Afisa mikopo atatembelea biashara yako na kuhakiki taarifa.', 'A loan officer visits your business and checks your details.')],
      [T('Pokea mkopo', 'Receive the loan'), T('Ukikubaliwa, unapokea fedha kwa simu, benki au taslimu pamoja na ratiba ya marejesho.', 'If approved, you receive the money by phone, bank or cash with a repayment schedule.')]];
    const PAY = [[T('Pesa kwa simu', 'Mobile money'), T('Lipa kwa M-Pesa, Mixx by Yas, Airtel Money au HaloPesa. Tumia namba ya akaunti yako (KUW-…) kama kumbukumbu.', 'Pay by M-Pesa, Mixx by Yas, Airtel Money or HaloPesa. Use your account number (KUW-…) as the reference.')],
      [T('Benki', 'Bank'), T('Weka fedha kwenye akaunti yetu ya benki na utuletee au kututumia picha ya stakabadhi.', 'Deposit into our bank account and send us a photo of the slip.')],
      [T('Taslimu', 'Cash'), T('Lipa kwa afisa wetu na upokee stakabadhi yenye namba.', 'Pay our officer and get a numbered receipt.')],
      [T('Thibitisha', 'Confirmation'), T('Salio lako jipya linaonekana kwenye akaunti yako. Kama halijabadilika, tuandikie WhatsApp.', 'Your new balance shows in your account. If it has not changed, message us on WhatsApp.')]];
    const FAQ = [[T('Masharti ya kupata mkopo ni yapi?', 'What do I need to get a loan?'), T('Uwe na miaka 18 au zaidi, kitambulisho cha NIDA, biashara au kazi inayoendelea, na mdhamini. Kwa mikopo ya biashara tunaomba leseni ya biashara au TIN kama unayo.', 'Be 18 or older, have a NIDA ID, a running business or job, and a guarantor. For business loans we ask for a business licence or TIN if you have one.')],
      [T('Riba ni kiasi gani?', 'What is the interest?'), T('Inategemea aina ya mkopo. Tumia kikokotoo hapo juu kuona marejesho na jumla ya kulipa. Ada ya usindikaji hukatwa siku ya kupokea mkopo.', 'It depends on the loan product. Use the calculator above to see instalments and the total to repay. A processing fee is deducted when you receive the loan.')],
      [T('Nawezaje kujua salio langu?', 'How do I check my balance?'), T('Ingia kwenye akaunti yako hapa mtandaoni uone salio, ratiba na marejesho. Pia unaweza kutuandikia WhatsApp ukitaja namba ya akaunti yako (KUW-…).', 'Sign in to your account here to see your balance, schedule and payments. You can also WhatsApp us with your account number (KUW-…).')],
      [T('Nikichelewa kulipa itakuwaje?', 'What if I pay late?'), T('Malipo yakichelewa kuna adhabu kulingana na masharti ya mkopo. Ukipata changamoto, wasiliana nasi mapema tupange utaratibu.', 'Late payments attract a penalty under the loan terms. If you have a problem, contact us early so we can agree a plan.')],
      [T('Naweza kuongeza mkopo (top-up)?', 'Can I top up my loan?'), T('Ndiyo. Ukilipa vizuri, unaweza kuomba mkopo mkubwa zaidi unaofuta salio la sasa na kukupa fedha za ziada.', 'Yes. With a good repayment record you can apply for a bigger loan that clears your current balance and gives you extra cash.')],
      [T('Inachukua muda gani?', 'How long does it take?'), T('Kwa kawaida siku chache baada ya nyaraka kukamilika na tathmini kufanyika.', 'Usually a few days after your documents are complete and the assessment is done.')]];
    const opts = ps.map((p) => `<option value="${p.id}">${esc(pname(p.name))}</option>`).join('');

    $('#root').innerHTML = `<div class="lp">
    <header class="l-lt"><a class="l-brand" href="#/" aria-label="${esc(c.project || 'KUWEZESHANA')}"><img src="/assets/icon.svg" alt="" width="52" height="52"><div><div class="l-co">${esc((c.name || '').toUpperCase())}</div><b>${esc(c.project || 'KUWEZESHANA')}</b><div class="l-tag">Loan Management System</div></div></a>
      <nav aria-label="Main"><a class="l-pill" href="#/akaunti">${accLabel}</a><a class="l-pill" href="/staff">${T('Wafanyakazi', 'Staff portal')}</a><a class="l-pill" href="/staff#/admin">${T('Msimamizi', 'Admin')}</a><button class="l-pill" id="lang" type="button">${K.lang === 'en' ? 'Kiswahili' : 'English'}</button><button class="l-pill theme-btn" type="button" data-theme-toggle></button><button class="l-pill" type="button" data-install-app hidden></button></nav></header>
    <section class="l-hero l-band"><div class="l-wrap">
      <div><h1>${T('Mikopo ya kukuza biashara yako', 'Loans that grow your business')}</h1>
        <p>${T('Mikopo midogo yenye masharti wazi, marejesho kwa M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, benki au taslimu. Tupigie au tuandikie WhatsApp.', 'Small loans with clear terms, repaid by M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, bank or cash. Call us or message us on WhatsApp.')}</p>
        <div class="l-btns">${helpBtns()}</div>${c.help_hours ? `<p class="l-note" style="color:#ffffffbb;margin-top:12px">${T('Saa za kazi', 'Opening hours')}: ${esc(c.help_hours)}</p>` : ''}</div>
      <div class="l-calc" id="calc"><h2>${T('Kikokotoo cha mkopo', 'Loan calculator')}</h2>
        <div class="l-g2"><div class="l-full"><label for="c-p">${T('Aina ya mkopo', 'Loan type')}</label><select id="c-p">${opts}</select></div>
          <div><label for="c-a">${T('Kiasi (TZS)', 'Amount (TZS)')}</label><input id="c-a" inputmode="numeric" value="500,000"></div>
          <div><label for="c-n">${T('Idadi ya marejesho', 'Number of instalments')}</label><input id="c-n" type="number" min="1" max="120" inputmode="numeric"></div></div>
        <div style="margin-top:10px"><label>${T('Aina ya riba', 'Interest type')}</label><div class="l-seg" id="c-i"><button type="button" data-v="flat">${kind('flat')}</button><button type="button" data-v="reducing">${kind('reducing')}</button></div></div>
        <div class="l-res" id="c-res" aria-live="polite"></div></div>
    </div></section>
    <section class="l-band l-doors"><div class="l-wrap"><h2 class="l-sec">${T('Ingia hapa', 'Sign in here')}</h2><div class="l-doorgrid">
      <div class="l-door"><div class="l-who">${T('Wateja', 'Customers')}</div><h3>${T('Akaunti yangu ya mkopo', 'My loan account')}</h3><p>${T('Fungua akaunti, omba mkopo, na uone salio, ratiba na marejesho yako. Unaona taarifa zako mwenyewe tu.', 'Open an account, apply for a loan, and see your balance, schedule and payments. You see only your own information.')}</p><a class="l-btn l-pri" href="#/akaunti">${T('Ingia / Fungua akaunti →', 'Sign in / Open account →')}</a></div>
      <div class="l-door l-st"><div class="l-who">${T('Wafanyakazi', 'Staff')}</div><h3>${T('Ofisi ya nyuma', 'Back office')}</h3><p>${T('Wakopaji, mikopo, marejesho, ufuatiliaji na ziara, kulingana na kazi yako. Kwa wafanyakazi walioidhinishwa pekee.', 'Borrowers, loans, repayments, follow-ups and visits, according to your role. Approved staff only.')}</p><a class="l-btn" href="/staff">${T('Ingia kama mfanyakazi →', 'Staff sign in →')}</a></div>
      <div class="l-door l-ad"><div class="l-who">${T('Msimamizi', 'Administrator')}</div><h3>${T('Lango la msimamizi', 'Admin portal')}</h3><p>${T('Mkurugenzi Mtendaji na wasimamizi: wafanyakazi na idhini, usalama, mipangilio, faida na hasara, mishahara na kumbukumbu.', 'CEO and administrators: staff and approvals, security, settings, profit & loss, payroll and the audit log.')}</p><a class="l-btn l-acc" href="/staff#/admin">${T('Ingia kama msimamizi →', 'Admin sign in →')}</a></div>
    </div></div></section>
    <section class="l-band"><div class="l-wrap"><h2 class="l-sec">${T('Aina za mikopo', 'Our loans')}</h2><div class="l-prods">${ps.map((p) => `<div class="l-prod"><h3>${esc(pname(p.name))}</h3>${descOf(p.name) ? `<p>${esc(descOf(p.name))}</p>` : ''}
      <p class="l-terms">${tzs(p.min_amount)} – ${tzs(p.max_amount)} · ${p.installments} ${T(...(UNIT[p.frequency] || ['', '']))} · ${p.rate_pct}% ${T('kwa mwezi', 'per month')}, ${kind(p.interest_type)}</p></div>`).join('')}</div>
      <p class="l-note">${T('Masharti ya mwisho yanathibitishwa na afisa mikopo baada ya tathmini.', 'Final terms are confirmed by a loan officer after assessment.')}</p></div></section>
    <section class="l-band l-soft"><div class="l-wrap"><h2 class="l-sec">${T('Jinsi ya kupata mkopo', 'How to get a loan')}</h2><ol class="l-steps">${STEPS.map(([a, b]) => `<li class="l-step"><b>${esc(a)}</b>${esc(b)}</li>`).join('')}</ol></div></section>
    <section class="l-band"><div class="l-wrap"><h2 class="l-sec">${T('Jinsi ya kulipa', 'How to repay')}</h2><ol class="l-steps">${PAY.map(([a, b]) => `<li class="l-step"><b>${esc(a)}</b>${esc(b)}</li>`).join('')}</ol>
      ${(c.lipa || []).length ? `<div class="l-lipabox"><h3>${T('Lipa kwa Lipa Namba', 'Pay with Lipa Namba')}</h3><div class="l-lipa">${c.lipa.map((x) => `<div class="l-lipacard"><span class="l-lipanet">${esc(x.provider)}</span><b class="l-lipano">${esc(x.number)}</b><span class="l-note">${esc(x.name)}</span><button type="button" class="l-btn" data-copy="${esc(x.number)}">${T('Nakili namba', 'Copy number')}</button></div>`).join('')}</div>
        <p class="l-note">${T('Chagua <b>Lipa kwa simu / Lipa Namba</b> kwenye menyu ya pesa ya simu, weka namba hapo juu na kiasi. Kisha ingia kwenye akaunti yako uweke namba ya muamala kutoka kwenye SMS – afisa wetu atathibitisha.', 'Choose <b>Pay by phone / Lipa Namba</b> in your mobile money menu, enter the number above and the amount. Then sign in to your account and enter the transaction ID from the SMS – our officer confirms it.')}</p></div>` : ''}
      <p class="l-note">${esc([c.mobile_money, c.bank].filter(Boolean).join(' · ') || ((c.lipa || []).length ? '' : T('Namba za malipo utapewa na afisa mikopo wako.', 'Your loan officer will give you the payment numbers.')))}</p></div></section>
    <section class="l-band l-soft" id="apply"><div class="l-wrap"><h2 class="l-sec">${T('Omba mkopo', 'Apply for a loan')}</h2>
      <p>${T('Fungua akaunti kwa namba ya simu, barua pepe au Gmail, jaza usajili na uombe mkopo mtandaoni – unafuatilia kila kitu kwenye akaunti yako.', 'Open an account with your phone, e-mail or Gmail, register and apply online – then follow everything in your account.')}</p>
      <p><a class="l-btn l-pri" href="#/akaunti">${u?.kind === 'customer' ? T('Akaunti yangu →', 'My account →') : T('Ingia / Fungua akaunti →', 'Sign in / Open account →')}</a></p>
      <p>${T('Au tuma ombi hapa kwa barua pepe yako – litafika ofisini kwetu moja kwa moja na afisa mikopo atakupigia.', 'Or send your application here with your e-mail address – it reaches our office directly and a loan officer will call you.')}</p>
      <form class="l-form" id="af" novalidate><div><label for="a-n">${T('Jina kamili', 'Full name')}</label><input id="a-n" autocomplete="name" required></div><div><label for="a-ph">${T('Namba ya simu', 'Phone number')}</label><input id="a-ph" inputmode="tel" autocomplete="tel" placeholder="07XX XXX XXX" required></div>
        <div class="l-full"><label for="a-e">${T('Barua pepe (e-mail)', 'E-mail address')}</label><input id="a-e" type="email" inputmode="email" autocomplete="email" placeholder="jina@gmail.com" required></div>
        <div><label for="a-l">${T('Mahali (kata, wilaya)', 'Location (ward, district)')}</label><input id="a-l"></div><div><label for="a-b">${T('Aina ya biashara / kazi', 'Business or job')}</label><input id="a-b"></div>
        <div><label for="a-p">${T('Aina ya mkopo', 'Loan type')}</label><select id="a-p">${opts}</select></div><div><label for="a-a">${T('Kiasi (TZS)', 'Amount (TZS)')}</label><input id="a-a" inputmode="numeric"></div>
        <div class="l-hp" aria-hidden="true"><label for="a-w">Website</label><input id="a-w" tabindex="-1" autocomplete="off"></div>
        <div class="l-full l-btns"><button class="l-btn l-acc" type="submit" id="a-go">${T('Tuma ombi', 'Send application')}</button>${c.whatsapp ? `<button class="l-btn l-wa" type="button" id="a-wa">${T('Au tuma kwa WhatsApp', 'Or send on WhatsApp')}</button>` : ''}</div>
        <div class="l-full l-ok" id="a-ok" role="status" hidden></div>
        <p class="l-note l-full">${T('Ombi lako linahifadhiwa kwa usalama kwenye mfumo wetu na kuonekana na wafanyakazi wa mikopo pekee. Tutakutumia uthibitisho kwa barua pepe.', 'Your application is stored securely in our system and seen only by our loan staff. We send you a confirmation by e-mail.')}</p></form></div></section>
    <section class="l-band l-soft"><div class="l-wrap ap-hero"><img class="ap-icon" src="/assets/icon.svg" alt="" width="96" height="96" style="width:96px">
      <div><h2 class="l-sec" style="margin-bottom:8px">${T('Pakua app ya Kuwezeshana', 'Get the Kuwezeshana app')}</h2><p style="margin:0 0 14px">${T('Kwenye Android, iPhone, iPad na kompyuta. Mtumie rafiki kiungo hiki apate app pia:', 'On Android, iPhone, iPad and computers. Send this link to a friend so they can get it too:')} <b>${esc(location.host)}/app</b></p>
      <div class="l-btns"><a class="l-btn l-acc" href="/app">📲 ${T('Pakua app', 'Get the app')}</a><a class="l-btn l-wa" href="https://wa.me/?text=${encodeURIComponent(T('Pakua app ya KUWEZESHANA – mikopo ya Busanda General: ', 'Get the KUWEZESHANA loans app from Busanda General: ') + location.origin + '/app')}" target="_blank" rel="noopener" data-share="whatsapp">${T('Shiriki kwa WhatsApp', 'Share on WhatsApp')}</a><a class="l-btn" href="/app#share">${T('Njia nyingine za kushiriki', 'More ways to share')}</a></div></div></div></section>
    <section class="l-band"><div class="l-wrap"><h2 class="l-sec">${T('Maswali yanayoulizwa mara kwa mara', 'Frequently asked questions')}</h2>${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>
    <footer class="l-lf"><div class="l-wrap"><b>${esc(c.name)} · ${esc(c.project)}</b><br>${esc(c.address || '')}${c.help_phone ? ' · ' + esc(fmtPh(c.help_phone)) : ''}${c.help_email ? ' · ' + esc(c.help_email) : ''}${c.help_hours ? `<br>${T('Saa za kazi', 'Opening hours')}: ${esc(c.help_hours)}` : ''}<br>© ${new Date().getFullYear()}</div></footer>
    <button class="l-fab" id="fab" type="button" aria-label="${T('Msaada', 'Help')}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg><span class="l-tx">${T('Msaada', 'Help')}</span></button>
    <div class="l-chat" id="chat" role="dialog" aria-label="${T('Msaidizi wa wateja', 'Customer help')}"><header><div><b>${T('Msaidizi wa wateja', 'Customer help')}</b><span>${T('Majibu ya haraka · huduma kwa wateja kwa WhatsApp', 'Quick answers · our team on WhatsApp')}</span></div><button class="l-x" id="cx" type="button" aria-label="${T('Funga', 'Close')}">×</button></header>
      <div class="l-msgs" id="msgs"></div><div class="l-chips" id="chips"></div><form id="cf"><input id="ci" autocomplete="off" aria-label="${T('Ujumbe', 'Message')}" placeholder="${T('Andika swali lako…', 'Type your question…')}"><button class="l-btn l-p" style="min-height:46px">${T('Tuma', 'Send')}</button></form></div>
    </div>`;
    bindTop();

    // ---- calculator (figures come from the server, the same rules as real loans)
    let IT = null, timer;
    const num = (v) => Number(String(v || '').replace(/\D/g, '')) || 0;
    const prod = () => ps.find((p) => String(p.id) === $('#c-p').value);
    const setN = () => { const p = prod(); if (p) $('#c-n').value = p.installments; };
    const calc = async () => {
      const p = prod(), out = $('#c-res'); if (!p || !out) return;
      const it = IT || p.interest_type; $$('#c-i button').forEach((b) => b.classList.toggle('l-on', b.dataset.v === it));
      const P = num($('#c-a').value); if (!P) { out.innerHTML = `<div class="l-note">${T('Weka kiasi', 'Enter an amount')}</div>`; return; }
      try {
        const q = await api('GET', `/api/public/quote?product_id=${p.id}&amount=${P}&installments=${num($('#c-n').value) || p.installments}&interest_type=${it}`);
        out.innerHTML = `<div class="l-note">${T('Rejesho', 'Instalment')} ${T(...(PER[q.frequency] || ['', '']))}</div><div class="l-big">${tzs(q.per_installment)}</div>
          <div class="l-row"><span>${T('Jumla ya kulipa', 'Total to repay')}</span><b>${tzs(q.total_repay)}</b></div>
          <div class="l-row"><span>${T('Riba', 'Interest')} (${q.rate_pct}% ${T('kwa mwezi', 'per month')})</span><b>${tzs(q.total_interest)}</b></div>
          <div class="l-row"><span>${T('Ada ya usindikaji', 'Processing fee')} (${q.fee_pct}%)</span><b>${tzs(q.fee)}</b></div>
          ${q.outside_limits ? `<div class="l-note" style="color:var(--acc);margin-top:6px">${T('Kiwango cha mkopo huu', 'Limits for this loan')}: ${tzs(q.min_amount)} – ${tzs(q.max_amount)} · ${T('hesabu imetumia', 'calculated for')} ${tzs(q.amount)}</div>` : ''}
          <div class="l-btns" style="margin-top:10px"><a class="l-btn l-acc" href="#apply" id="c-go">${T('Omba kiasi hiki', 'Apply for this amount')}</a></div>`;
        $('#c-go').onclick = (e) => { e.preventDefault(); if ($('#a-p')) { $('#a-p').value = String(p.id); $('#a-a').value = q.amount.toLocaleString('en-US'); } $('#apply').scrollIntoView({ behavior: 'smooth' }); };
      } catch (e) { out.innerHTML = `<div class="l-note">${esc(e.message)}</div>`; }
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(calc, 250); };
    setN();
    $('#c-p').onchange = () => { IT = null; setN(); calc(); };
    $('#c-a').oninput = later; $('#c-n').oninput = later;
    $('#c-a').onblur = (e) => { const v = num(e.target.value); if (v) e.target.value = v.toLocaleString('en-US'); };
    $$('#c-i button').forEach((b) => (b.onclick = () => { IT = b.dataset.v; calc(); }));
    calc();

    // ---- WhatsApp application
    $$('[data-copy]').forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast(T('Imenakiliwa', 'Copied')); } catch { toast(b.dataset.copy); } }));
    const appData = () => ({ full_name: $('#a-n').value.trim(), phone: $('#a-ph').value.trim(), email: $('#a-e').value.trim(), location: $('#a-l').value.trim(), business: $('#a-b').value.trim(), product_id: $('#a-p').value, amount: $('#a-a').value.replace(/\D/g, ''), website: $('#a-w').value });
    if ($('#af')) $('#af').onsubmit = async (e) => {
      e.preventDefault();
      const ok = $('#a-ok'); ok.hidden = true; $('#a-go').disabled = true;
      try {
        const r = await api('POST', '/api/public/apply', appData());
        ok.className = 'l-full l-ok'; ok.innerHTML = `<b>${T('Asante! Ombi lako limepokelewa.', 'Thank you! Your application has been received.')}</b> ${T('Namba ya ombi', 'Reference')}: <b>${esc(r.reference || '')}</b>. ${r.email_sent ? T('Tumekutumia uthibitisho kwa barua pepe.', 'We have sent you a confirmation e-mail.') : ''} ${T('Afisa mikopo atakupigia hivi karibuni.', 'A loan officer will call you soon.')}`;
        ok.hidden = false; $('#af').querySelectorAll('input').forEach((i) => { if (i.id !== 'a-a') i.value = ''; });
      } catch (err) { ok.className = 'l-full l-ok l-err'; ok.textContent = err.message; ok.hidden = false; }
      $('#a-go').disabled = false;
    };
    if ($('#a-wa')) $('#a-wa').onclick = () => {
      const d = appData(), p = ps.find((x) => String(x.id) === d.product_id);
      const msg = `${T('OMBI LA MKOPO – KUWEZESHANA', 'LOAN APPLICATION – KUWEZESHANA')}\n${T('Jina', 'Name')}: ${d.full_name}\n${T('Simu', 'Phone')}: ${d.phone}\n${T('Barua pepe', 'E-mail')}: ${d.email}\n${T('Mahali', 'Location')}: ${d.location}\n${T('Biashara / kazi', 'Business / job')}: ${d.business}\n${T('Aina ya mkopo', 'Loan type')}: ${p ? pname(p.name) : ''}\n${T('Kiasi', 'Amount')}: ${$('#a-a').value.trim()}`;
      window.open(wa(msg), '_blank', 'noopener');
    };

    // ---- help chat (simple answers; anything else goes to our team on WhatsApp)
    const contact = (text) => `<div class="l-btns">${c.whatsapp ? `<a class="l-btn l-wa" href="${esc(wa(text || T('Habari KUWEZESHANA, naomba msaada.', 'Hello KUWEZESHANA, I need help.')))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}${c.help_phone ? `<a class="l-btn" href="tel:${esc(c.help_phone)}">${esc(fmtPh(c.help_phone))}</a>` : ''}</div>`;
    const go = (href, sw, en) => `<div class="l-btns"><a class="l-btn l-p" href="${href}">${T(sw, en)}</a></div>`;
    const BOT = [
      { k: /ongea na mtu|na mtu|agent|human|person|talk to|huduma kwa wateja|piga simu|call|customer service/, a: () => [T('Nitakuunganisha na huduma kwa wateja.', 'Let me connect you with our customer service team.'), contact()] },
      { k: /salio|balance|deni|baki|owe|statement/, a: () => [T('Ingia kwenye akaunti yako uone salio, ratiba na marejesho yako.', 'Sign in to your account to see your balance, schedule and payments.'), go('#/akaunti', 'Akaunti yangu', 'My account')] },
      { k: /lipa|pay|mpesa|m-pesa|tigo|mixx|airtel|halopesa|benki|bank|rejesh|repay/, a: () => [T('Unaweza kulipa kwa M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, benki au taslimu kwa afisa wetu. Tumia namba ya akaunti yako kama kumbukumbu.', 'You can pay by M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, bank, or cash to our officer. Use your account number as the reference.') + ((c.lipa || []).length ? '\n' + T('Lipa Namba', 'Lipa Namba') + ':\n' + c.lipa.map((x) => `${x.provider}: ${x.number}`).join('\n') : '') + ([c.mobile_money, c.bank].filter(Boolean).length ? '\n' + [c.mobile_money, c.bank].filter(Boolean).join('\n') : ''), (c.lipa || []).length ? go('#/akaunti', 'Weka namba ya muamala', 'Enter your transaction ID') : ''] },
      { k: /masharti|mahitaji|nyaraka|require|document|nida|need|sifa/, a: () => [T('Mahitaji: kitambulisho cha NIDA, picha ndogo, mdhamini, biashara au kazi inayoendelea, na leseni ya biashara au TIN kama unayo.', 'You need: a NIDA ID, a passport photo, a guarantor, a running business or job, and a business licence or TIN if you have one.'), ''] },
      { k: /riba|interest|rate|gharama|cost|ada|fee/, a: () => [T('Riba inategemea aina ya mkopo. Tumia kikokotoo kwenye ukurasa huu kuona rejesho na jumla ya kulipa.', 'Interest depends on the loan product. Use the calculator on this page to see the instalment and total.'), go('#calc', 'Fungua kikokotoo', 'Open the calculator')] },
      { k: /omba|apply|kopa|borrow|loan|mkopo|nataka|akaunti|account|register|jisajili/, a: () => [T('Karibu! Fungua akaunti hapa mtandaoni uombe mkopo, au tuandikie WhatsApp.', 'Welcome! Open an account here and apply online, or message us on WhatsApp.'), go('#/akaunti', 'Fungua akaunti', 'Open an account')] },
      { k: /chelew|late|penalt|adhabu|shida|problem|fail/, a: () => [T('Ukichelewa, kuna adhabu kulingana na masharti. Ukipata changamoto, wasiliana nasi mapema ili tupange utaratibu.', 'Late payments attract a penalty under the terms. If you have a problem, contact us early so we can agree a plan.'), contact(T('Habari, nina changamoto ya marejesho ya mkopo wangu KUW-', 'Hello, I have a problem repaying my loan KUW-'))] },
      { k: /top ?up|ongeza|zaidi|increase|bigger/, a: () => [T('Ukilipa vizuri unaweza kuomba top-up: mkopo mpya unaofuta salio la sasa na kukupa fedha za ziada.', 'With good repayment you can ask for a top-up: a new loan that clears your current balance and gives you extra cash.'), ''] },
      { k: /saa|hours|open|wazi|ofisi|office|wapi|where|location|address/, a: () => [`${c.help_hours ? T('Saa za kazi', 'Opening hours') + ': ' + c.help_hours + '. ' : ''}${c.address ? T('Ofisi', 'Office') + ': ' + c.address + '.' : ''}` || T('Wasiliana nasi kwa maelezo zaidi.', 'Contact us for details.'), contact()] }];
    let msgs = [{ text: T('Habari! Mimi ni msaidizi wa KUWEZESHANA. Uliza kuhusu mikopo, marejesho, salio au masharti.', 'Hello! I am the KUWEZESHANA assistant. Ask about loans, repayments, your balance or requirements.') }];
    const draw = () => { $('#msgs').innerHTML = msgs.map((m) => `<div class="l-m ${m.u ? 'l-u' : 'l-a'}">${esc(m.text)}${m.html || ''}</div>`).join(''); $('#msgs').scrollTop = 1e6; $$('#msgs a[href^="#"]').forEach((a) => (a.onclick = () => $('#chat').classList.remove('l-open'))); };
    const ask = (q) => {
      q = q.trim(); if (!q) return; msgs.push({ text: q, u: 1 });
      const hit = BOT.find((b) => b.k.test(q.toLowerCase()));
      if (hit) { const [text, html] = hit.a(); msgs.push({ text, html }); }
      else msgs.push({ text: T('Samahani, sijaelewa vizuri. Huduma kwa wateja wanaweza kukusaidia:', 'Sorry, I did not quite understand. Our customer service team can help:'), html: contact(q) });
      draw();
    };
    $('#chips').innerHTML = [T('Masharti ya mkopo', 'Loan requirements'), T('Salio langu', 'My balance'), T('Jinsi ya kulipa', 'How to pay'), T('Riba ni kiasi gani?', 'What is the interest?'), T('Ongea na mtu', 'Talk to a person')].map((x) => `<button type="button">${esc(x)}</button>`).join('');
    $$('#chips button').forEach((b) => (b.onclick = () => ask(b.textContent)));
    draw();
    $('#fab').onclick = () => { $('#chat').classList.toggle('l-open'); if ($('#chat').classList.contains('l-open')) setTimeout(() => $('#ci').focus(), 50); };
    $('#cx').onclick = () => $('#chat').classList.remove('l-open');
    $('#cf').onsubmit = (e) => { e.preventDefault(); ask($('#ci').value); $('#ci').value = ''; };
  }

  // ------------------------------------------------------------------ customer portal
  async function portal() {
    const u = K.session.user;
    if (!u || u.kind !== 'customer') {
      $('#root').innerHTML = `${top('acct')}<div class="wrap"><div class="narrow"><div class="portal-card"><div class="ph"><img class="ph-logo" src="/assets/icon.svg" alt="" width="44" height="44"><div class="co">${esc((INFO.company.name || '').toUpperCase())}</div><div class="pj">${esc(INFO.company.project)}</div><div>${T('Akaunti ya mteja', 'Customer account')}</div></div>
        <div class="pb"><h1 style="font-size:24px">${T('Ingia au fungua akaunti', 'Sign in or open an account')}</h1>
        ${u?.kind === 'staff' ? `<p class="note warn">${T('Umeingia kama mfanyakazi. Toka kwanza ili kutumia akaunti ya mteja.', 'You are signed in as staff. Sign out first to use a customer account.')}</p><button class="btn" id="so">${T('Toka', 'Sign out')}</button>` : `<p class="sub">${T('Hakuna neno la siri: tunakutumia namba ya siri kila unapoingia. Akaunti mpya inafunguliwa ukithibitisha namba ya kwanza.', 'No password needed: we send you a code each time you sign in. A new account is created when you confirm your first code.')}</p><div id="cb"></div>`}
        ${K.session.expired ? `<p class="note">${T('Ulitolewa kwa sababu ya kutokuwa na shughuli. Ingia tena.', 'You were signed out after a period of no activity. Please sign in again.')}</p>` : ''}
        </div></div></div></div>${foot()}`;
      bindTop();
      if ($('#so')) $('#so').onclick = async () => { await K.signOut(); location.reload(); };
      else K.codeBox($('#cb'), { purpose: 'customer', google: !!K.session.google_client_id, googlePurpose: 'customer', onDone: () => route() });
      return;
    }
    let s;
    try { s = await api('GET', '/api/customer/me'); } catch (e) { if (e.status === 401) { await K.loadSession(); return portal(); } throw e; }
    if (!s.account) return registration(s);
    return account(s);
  }

  const FIELDS = [['full_name', 'Jina kamili (majina 2 au 3)', 'Full name (2 or 3 names)', 'full'], ['nida', 'Namba ya NIDA (tarakimu 20)', 'NIDA number (20 digits)', 'numeric'], ['phone', 'Simu yako', 'Your phone', 'tel'], ['dob', 'Tarehe ya kuzaliwa', 'Date of birth', 'date'],
    ['gender', 'Jinsia', 'Gender', 'sel'], ['occupation', 'Kazi au biashara', 'Occupation or business'], ['biz_name', 'Jina la biashara (kama ipo)', 'Business name (if any)'], ['tin', 'TIN (kama unayo)', 'TIN (if any)', 'numeric'],
    ['region', 'Mkoa', 'Region'], ['district', 'Wilaya', 'District'], ['ward', 'Kata', 'Ward'], ['street', 'Mtaa / kijiji', 'Street / village'],
    ['kin_name', 'Ndugu wa karibu: jina', 'Next of kin: name'], ['kin_phone', 'Simu ya ndugu', 'Next of kin phone', 'tel'], ['kin_rel', 'Uhusiano', 'Relationship'],
    ['guar_name', 'Mdhamini: jina', 'Guarantor: name'], ['guar_phone', 'Simu ya mdhamini', 'Guarantor phone', 'tel'], ['guar_nida', 'NIDA ya mdhamini (si lazima)', 'Guarantor NIDA (optional)', 'numeric']];

  function registration(s) {
    const f = s.form || {}, miss = s.missing || [];
    const needPhone = miss.some((m) => /Verify your phone/.test(m[1]));
    $('#root').innerHTML = `${top('acct')}<div class="wrap" style="max-width:920px">
      <h1>${T('Usajili wa mteja', 'Customer registration')}</h1><p class="sub">${T('Jaza taarifa zako na upakie nyaraka. Ukikamilisha vigezo vyote, akaunti yako ya mkopo (KUW-…) inafunguliwa <b>yenyewe</b>.', 'Fill in your details and upload your documents. When every requirement is met your loan account (KUW-…) opens <b>automatically</b>.')}</p>
      <div class="panel" style="border-color:${miss.length ? 'var(--warn)' : 'var(--ok)'}"><h2>${miss.length ? T(`Bado vigezo ${miss.length}`, `${miss.length} requirement${miss.length > 1 ? 's' : ''} left`) : T('Vigezo vyote vimekamilika ✓', 'All requirements met ✓')}</h2>
        ${miss.length ? `<ul class="tips">${miss.map((m) => `<li>${esc(T(m[0], m[1]))}</li>`).join('')}</ul>` : `<button class="btn p" id="done">${T('Fungua akaunti yangu', 'Open my account')}</button>`}</div>
      ${needPhone ? `<div class="panel"><h2>${T('Thibitisha simu yako', 'Verify your phone')}</h2><p class="hint">${T('Tunahitaji simu iliyothibitishwa kwa SMS kwa ajili ya marejesho na taarifa za mkopo.', 'We need a phone confirmed by SMS for repayments and loan messages.')}</p>
        <div class="form"><div><label for="pv-p">${T('Simu', 'Phone')}</label><input id="pv-p" type="tel" inputmode="tel" value="${esc(f.phone || '')}"></div><div style="align-self:end"><button class="btn" id="pv-send">${T('Nitumie namba ya siri', 'Send me a code')}</button></div>
        <div><label for="pv-c">${T('Namba ya siri', 'Code')}</label><input id="pv-c" class="code-in" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div><div style="align-self:end"><button class="btn p" id="pv-ok">${T('Thibitisha', 'Verify')}</button></div></div><p class="hint" id="pv-msg"></p></div>` : ''}
      <div class="panel"><h2>${T('Taarifa binafsi', 'Your details')}</h2><div class="form">${FIELDS.map(([k, a, b, ty]) => `<div class="${ty === 'full' ? 'full' : ''}"><label for="f-${k}">${esc(T(a, b))}</label>${ty === 'sel'
        ? `<select id="f-${k}"><option value=""></option>${['Female', 'Male'].map((g) => `<option value="${g}" ${f[k] === g ? 'selected' : ''}>${g === 'Female' ? T('Mwanamke', 'Female') : T('Mwanaume', 'Male')}</option>`).join('')}</select>`
        : `<input id="f-${k}" type="${ty === 'date' ? 'date' : 'text'}" ${ty === 'numeric' ? 'inputmode="numeric"' : ty === 'tel' ? 'inputmode="tel" autocomplete="tel"' : ''} value="${esc(f[k] || '')}" maxlength="${k === 'nida' ? 24 : 120}">`}</div>`).join('')}</div></div>
      <div class="panel"><h2>${T('Nyaraka', 'Documents')}</h2><div class="form">${(s.required_docs || []).map((d) => { const has = s.documents.some((x) => x.doc_type === d.key); return `<div><label for="d-${d.key}">${esc(T(d.name[0], d.name[1]))}</label><input id="d-${d.key}" data-doc="${d.key}" type="file" accept="image/*,application/pdf" capture="${d.key === 'photo' ? 'user' : 'environment'}"><div class="hint">${has ? '✓ ' + T('Imepakiwa', 'Uploaded') : T('Bado haijapakiwa', 'Not uploaded yet')}</div></div>`; }).join('')}</div>
        <p class="hint">${T('Nyaraka zinaonekana kwako na maafisa wetu tu. Picha (JPG/PNG) au PDF, hadi MB 8.', 'Only you and our officers can see your documents. Photo (JPG/PNG) or PDF, up to 8 MB.')}</p></div>
      <div class="panel"><label class="chk"><input type="checkbox" id="f-consent" ${s.consent_at ? 'checked' : ''}> <span>${T(`Nakubali ${esc(INFO.company.name)} kuhifadhi taarifa zangu, kuzihakiki kwa NIDA, TRA na mamlaka nyingine, na kufanya tathmini ya mkopo, kwa mujibu wa Sheria ya Ulinzi wa Taarifa Binafsi 2022. Taarifa nilizotoa ni za kweli.`, `I agree that ${esc(INFO.company.name)} may keep my information, check it with NIDA, TRA and other authorities, and assess me for a loan, under the Personal Data Protection Act 2022. The information I gave is true.`)}</span></label></div>
      <p class="note warn" id="msg" hidden></p>
      <div class="acts" style="position:sticky;bottom:0;background:#fff;padding:10px 0"><button class="btn" id="save">${T('Hifadhi', 'Save')}</button><button class="btn p" id="save-done">${T('Hifadhi na fungua akaunti', 'Save and open my account')}</button><span style="margin-left:auto"></span><button class="lnk" id="so">${T('Toka', 'Sign out')}</button></div>
    </div>${foot()}`;
    bindTop();
    const msg = (t) => { const m = $('#msg'); m.textContent = t; m.hidden = !t; if (t) m.scrollIntoView({ block: 'nearest' }); };
    const form = () => { const o = {}; for (const [k] of FIELDS) o[k] = $('#f-' + k).value; return o; };
    const save = async () => api('PUT', '/api/customer/form', { form: form(), consent: $('#f-consent').checked });
    $('#save').onclick = async () => { try { await save(); toast(T('Imehifadhiwa', 'Saved')); portal(); } catch (e) { msg(e.message); } };
    const finish = async () => { try { await save(); const r = await api('POST', '/api/customer/complete', {}); toast(T('Hongera! Akaunti yako ni ', 'Congratulations! Your account is ') + r.acct_no); portal(); } catch (e) { msg(e.message); } };
    $('#save-done').onclick = finish; if ($('#done')) $('#done').onclick = finish;
    $$('[data-doc]').forEach((inp) => (inp.onchange = async () => {
      const file = inp.files[0]; if (!file) return;
      const hint = inp.nextElementSibling; hint.textContent = T('Inapakia…', 'Uploading…');
      try { await save(); const fd = new FormData(); fd.set('doc_type', inp.dataset.doc); fd.set('file', file); await api('POST', '/api/customer/documents', fd); toast(T('Imepakiwa', 'Uploaded')); portal(); } catch (e) { hint.textContent = ''; msg(e.message); }
    }));
    if ($('#pv-send')) {
      $('#pv-send').onclick = async () => { try { const r = await api('POST', '/api/customer/phone/code', { phone: $('#pv-p').value }); $('#pv-msg').textContent = r.dev_code ? 'Test code: ' + r.dev_code : T('Tumekutumia SMS.', 'Code sent by SMS.'); } catch (e) { $('#pv-msg').textContent = e.message; } };
      $('#pv-ok').onclick = async () => { try { await save(); await api('POST', '/api/customer/phone/verify', { phone: $('#pv-p').value, code: $('#pv-c').value }); toast(T('Simu imethibitishwa', 'Phone verified')); portal(); } catch (e) { $('#pv-msg').textContent = e.message; } };
    }
    $('#so').onclick = async () => { await K.signOut(); location.hash = '#/'; location.reload(); };
  }

  const LSTAT = { pending: ['Linasubiri uamuzi', 'Waiting for decision', 'wait'], approved: ['Limeidhinishwa', 'Approved', 'ok'], rejected: ['Limekataliwa', 'Declined', 'bad'], active: ['Unaendelea', 'Active', 'ok'], paid: ['Umelipwa wote', 'Fully paid', 'ok'], defaulted: ['Umechelewa sana', 'In default', 'bad'], written_off: ['Umefutwa', 'Written off', 'mute'] };
  const lpill = (s) => { const x = LSTAT[s] || [s, s, 'mute']; return `<span class="pill ${x[2]}">${esc(T(x[0], x[1]))}</span>`; };

  // Lipa Namba: numbers to pay to, and "I have paid" (transaction ID) for a cashier to confirm
  const CLAIM = { pending: ['Inasubiri kuthibitishwa', 'Waiting for confirmation', 'wait'], confirmed: ['Imethibitishwa', 'Confirmed', 'ok'], rejected: ['Haikupatikana', 'Not found', 'bad'] };
  function lipaCards(lipa) {
    return `<div class="lipa">${lipa.map((x) => `<div class="lipa-card"><div class="lipa-net">${esc(x.provider)}</div><div class="lipa-no">${esc(x.number)}</div><div class="hint">${esc(x.name)}</div><button type="button" class="btn sm" data-copy="${esc(x.number)}">${T('Nakili', 'Copy')}</button></div>`).join('')}</div>`;
  }
  function payPanel(s, a, c, live) {
    const lipa = s.lipa || [], claims = s.claims || [];
    return `<div class="panel" id="pay"><h2>${T('Lipa kwa Lipa Namba', 'Pay with Lipa Namba')}</h2>
      ${lipa.length ? `${lipaCards(lipa)}
        <ol class="tips"><li>${T('Fungua menyu ya pesa ya simu yako na uchague <b>Lipa kwa simu / Lipa Namba</b>.', 'Open your mobile money menu and choose <b>Pay by phone / Lipa Namba</b>.')}</li><li>${T('Weka Lipa Namba hapo juu, kiasi, na PIN yako. Hakikisha jina linaloonekana ni sahihi.', 'Enter the Lipa Namba above, the amount and your PIN. Check that the name shown is correct.')}</li><li>${T('Utapata SMS yenye <b>namba ya muamala</b> (mf. QHX12ABC34). Iweke hapa chini ili tuthibitishe malipo yako.', 'You get an SMS with a <b>transaction ID</b> (e.g. QHX12ABC34). Enter it below so we can confirm your payment.')}</li></ol>
        ${live.length ? `<h3>${T('Nimelipa – thibitisha malipo yangu', 'I have paid – confirm my payment')}</h3><div class="form">
          <div><label for="pc-l">${T('Mkopo', 'Loan')}</label><select id="pc-l">${live.map((l) => `<option value="${l.id}">${esc(l.loan_no)} · ${T('salio', 'balance')} ${tzs(l.balance)}</option>`).join('')}</select></div>
          <div><label for="pc-n">${T('Mtandao uliotumia', 'Network you paid with')}</label><select id="pc-n">${lipa.map((x) => `<option value="${x.key}">${esc(x.provider)} – ${esc(x.number)}</option>`).join('')}</select></div>
          <div><label for="pc-a">${T('Kiasi ulicholipa (TZS)', 'Amount you paid (TZS)')}</label><input id="pc-a" inputmode="numeric" value="${live[0].next_amount ? live[0].next_amount : ''}"></div>
          <div><label for="pc-r">${T('Namba ya muamala (kutoka kwenye SMS)', 'Transaction ID (from the SMS)')}</label><input id="pc-r" autocapitalize="characters" maxlength="30" placeholder="QHX12ABC34"></div>
          <div><label for="pc-d">${T('Tarehe ya kulipa', 'Date paid')}</label><input id="pc-d" type="date" max="${new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)}" value="${new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)}"></div>
          <div style="align-self:end"><button class="btn p" id="pc-go">${T('Tuma kwa uthibitisho', 'Send for confirmation')}</button></div></div>
          <p class="hint">${T('Afisa wetu atalinganisha na taarifa ya malipo na salio lako litabadilika. Usitume namba ile ile mara mbili.', 'Our officer checks it against the payment statement and your balance is updated. Do not send the same ID twice.')}</p>` : ''}`
      : `<p>${T('Lipa kwa M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, benki au taslimu kwa afisa wetu. Tumia', 'Pay by M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, bank or cash to our officer. Use')} <b>${esc(a.acct_no)}</b> ${T('kama kumbukumbu.', 'as the reference.')}</p>`}
      ${c.mobile_money ? `<p class="hint">${esc(c.mobile_money)}</p>` : ''}${c.bank ? `<p class="hint">${T('Benki', 'Bank')}: ${esc(c.bank)}</p>` : ''}
      ${claims.length ? `<h3>${T('Malipo uliyoripoti', 'Payments you reported')}</h3><div class="scroll"><table class="stack"><thead><tr><th>${T('Tarehe', 'Date')}</th><th>${T('Namba ya muamala', 'Transaction ID')}</th><th class="n">${T('Kiasi', 'Amount')}</th><th>${T('Hali', 'Status')}</th></tr></thead><tbody>${claims.map((x) => { const st = CLAIM[x.status] || [x.status, x.status, 'mute']; return `<tr><td data-l="${T('Tarehe', 'Date')}">${fmtD(x.paid_on)}<div class="hint">${esc(x.provider)} · ${esc(x.loan_no)}</div></td><td data-l="${T('Namba ya muamala', 'Transaction ID')}"><code>${esc(x.ref)}</code></td><td class="n" data-l="${T('Kiasi', 'Amount')}">${tzs(x.amount)}</td><td data-l="${T('Hali', 'Status')}"><span class="pill ${st[2]}">${T(st[0], st[1])}</span>${x.receipt_no ? `<div class="hint">${esc(x.receipt_no)}</div>` : ''}${x.note ? `<div class="hint">${esc(x.note)}</div>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : ''}</div>`;
  }
  function bindPay() {
    $$('[data-copy]').forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast(T('Imenakiliwa', 'Copied')); } catch { toast(b.dataset.copy); } }));
    if ($('#pc-go')) $('#pc-go').onclick = async () => {
      $('#pc-go').disabled = true;
      try { await api('POST', '/api/customer/payment-claims', { loan_id: $('#pc-l').value, provider: $('#pc-n').value, amount: $('#pc-a').value.replace(/\D/g, ''), ref: $('#pc-r').value, paid_on: $('#pc-d').value });
        toast(T('Asante! Tumepokea, tutathibitisha hivi karibuni.', 'Thank you! Received – we will confirm it soon.')); await portal(); document.getElementById('pay')?.scrollIntoView();
      } catch (e) { toast(e.message); $('#pc-go').disabled = false; }
    };
  }
  function account(s) {
    const a = s.account, loans = s.loans || [], live = loans.filter((l) => ['active', 'defaulted'].includes(l.status));
    const open = loans.some((l) => ['pending', 'approved', 'active', 'defaulted'].includes(l.status));
    const nx = live.filter((l) => l.next_due).sort((x, y) => (x.next_due < y.next_due ? -1 : 1))[0];
    const c = INFO.company;
    $('#root').innerHTML = `${top('acct')}<div class="wrap" style="max-width:980px">
      <h1>${T('Habari', 'Hello')}, ${esc(a.full_name.split(' ')[0])}</h1><p class="sub">${T('Akaunti', 'Account')} <b>${esc(a.acct_no)}</b> · ${esc(fmtPh(a.phone))}${a.kyc_verified ? ` · <span class="pill ok">${T('Nyaraka zimehakikiwa', 'Documents verified')}</span>` : ` · <span class="pill wait">${T('Nyaraka zinahakikiwa', 'Documents being checked')}</span>`}</p>
      <div class="kpis"><div class="kpi"><div class="l">${T('Salio la deni', 'Balance')}</div><div class="v">${tzs(live.reduce((x, l) => x + l.balance, 0))}</div></div>
        <div class="kpi ${live.some((l) => l.days_late > 0) ? 'hot' : ''}"><div class="l">${T('Malimbikizo', 'Arrears')}</div><div class="v">${tzs(live.reduce((x, l) => x + l.arrears, 0))}</div></div>
        <div class="kpi"><div class="l">${T('Rejesho lijalo', 'Next payment')}</div><div class="v">${nx ? tzs(nx.next_amount) + `<div class="hint">${fmtD(nx.next_due)}</div>` : '—'}</div></div></div>
      ${payPanel(s, a, c, live)}
      ${!open ? `<div class="panel"><h2>${T('Omba mkopo', 'Apply for a loan')}</h2><div class="form">
        <div><label for="a-p">${T('Aina ya mkopo', 'Loan type')}</label><select id="a-p">${INFO.products.map((p) => `<option value="${p.id}">${esc(pname(p.name))}</option>`).join('')}</select></div>
        <div><label for="a-a">${T('Kiasi (TZS)', 'Amount (TZS)')}</label><input id="a-a" inputmode="numeric"></div>
        <div class="full"><label for="a-u">${T('Matumizi ya mkopo', 'What the loan is for')}</label><input id="a-u" maxlength="300" placeholder="${T('Mf. kuongeza mtaji wa duka', 'E.g. more stock for my shop')}"></div><div class="full hint" id="a-q"></div></div>
        <div class="acts"><button class="btn p" id="apply">${T('Tuma ombi', 'Send application')}</button></div><p class="hint">${T('Afisa wetu atahakiki nyaraka zako na kukupigia kabla ya kuidhinisha.', 'Our officer checks your documents and calls you before approval.')}</p></div>`
        : `<p class="note">${T('Una ombi au mkopo unaoendelea. Unaweza kuomba mwingine ukimaliza.', 'You have an application or loan in progress. You can apply again once it is finished.')}</p>`}
      <div class="panel"><h2>${T('Mikopo yangu', 'My loans')}</h2>${loans.length ? `<div class="scroll"><table class="stack"><thead><tr><th>${T('Mkopo', 'Loan')}</th><th>${T('Hali', 'Status')}</th><th class="n">${T('Kiasi', 'Amount')}</th><th class="n">${T('Salio', 'Balance')}</th><th>${T('Rejesho lijalo', 'Next due')}</th></tr></thead><tbody>
        ${loans.map((l) => `<tr class="click" data-loan="${l.id}"><td data-l="${T('Mkopo', 'Loan')}">${esc(l.loan_no)}<div class="hint">${esc(pname(l.product_name || ''))}</div></td><td data-l="${T('Hali', 'Status')}">${lpill(l.status)}${l.status === 'rejected' && l.decision_note ? `<div class="hint">${esc(l.decision_note)}</div>` : ''}</td><td data-l="${T('Kiasi', 'Amount')}" class="n">${tzs(l.principal)}</td><td data-l="${T('Salio', 'Balance')}" class="n">${['active', 'defaulted', 'paid'].includes(l.status) ? tzs(l.balance) : '—'}</td><td data-l="${T('Rejesho', 'Next')}">${l.next_due ? fmtD(l.next_due) + ' · ' + tzs(l.next_amount) : '—'}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${T('Bado huna mkopo.', 'No loans yet.')}</div>`}</div>
      <div class="panel"><h2>${T('Malipo yangu', 'My payments')}</h2>${s.payments.length ? `<div class="scroll"><table class="stack"><thead><tr><th>${T('Risiti', 'Receipt')}</th><th>${T('Tarehe', 'Date')}</th><th>${T('Njia', 'Channel')}</th><th class="n">${T('Kiasi', 'Amount')}</th></tr></thead><tbody>${s.payments.map((p) => `<tr><td data-l="${T('Risiti', 'Receipt')}">${esc(p.receipt_no)}${p.status === 'reversed' ? ' <span class="pill mute">' + T('Imerudishwa', 'Reversed') + '</span>' : ''}</td><td data-l="${T('Tarehe', 'Date')}">${fmtD(p.paid_on)}</td><td data-l="${T('Njia', 'Channel')}">${esc({ cash: T('Taslimu', 'Cash'), mobile: T('Simu', 'Mobile money'), bank: T('Benki', 'Bank') }[p.channel])}</td><td data-l="${T('Kiasi', 'Amount')}" class="n">${tzs(p.amount)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${T('Bado hakuna malipo.', 'No payments yet.')}</div>`}</div>
      <div class="acts"><button class="btn" id="so">${T('Toka', 'Sign out')}</button><button class="btn d" id="soall">${T('Toka kwenye vifaa vyote', 'Sign out on all devices')}</button></div>
    </div>${foot()}`;
    bindTop();
    $('#so').onclick = async () => { await K.signOut(); location.hash = '#/'; location.reload(); };
    $('#soall').onclick = async () => { if (!confirm(T('Toka kwenye simu na kompyuta zote?', 'Sign out on every phone and computer?'))) return; await K.signOut(true); location.hash = '#/'; location.reload(); };
    $$('[data-loan]').forEach((tr) => (tr.onclick = () => loanDetail(tr.dataset.loan)));
    bindPay();
    if ($('#apply')) {
      const q = async () => { const amt = $('#a-a').value.replace(/\D/g, ''); if (!amt) { $('#a-q').textContent = ''; return; } try { const r = await api('GET', `/api/public/quote?product_id=${$('#a-p').value}&amount=${amt}`); $('#a-q').textContent = `${T('Kila rejesho', 'Each repayment')}: ${tzs(r.per_installment)} × ${r.installments} · ${T('Jumla', 'Total')}: ${tzs(r.total_repay)}${r.amount !== Number(amt) ? ' · ' + T('kiasi kinaruhusiwa', 'allowed amount') + ' ' + tzs(r.amount) : ''}`; } catch { /* ignore */ } };
      let t; $('#a-a').oninput = () => { clearTimeout(t); t = setTimeout(q, 300); }; $('#a-p').onchange = q;
      $('#apply').onclick = async () => { try { await api('POST', '/api/customer/loans', { product_id: $('#a-p').value, amount: $('#a-a').value.replace(/\D/g, ''), purpose: $('#a-u').value }); toast(T('Ombi limetumwa', 'Application sent')); portal(); } catch (e) { toast(e.message); } };
    }
  }

  async function loanDetail(id) {
    const d = await api('GET', '/api/customer/loans/' + id);
    K.modal(`<div class="hd"><div><h2 style="margin:0">${esc(d.loan.loan_no)}</h2><div class="hint">${esc(pname(d.loan.product_name || ''))} · ${tzs(d.loan.principal)}</div></div><button class="btn sm" data-close>${T('Funga', 'Close')}</button></div>
      ${d.schedule.length ? `<h3>${T('Ratiba ya marejesho', 'Repayment schedule')}</h3><div class="scroll"><table><thead><tr><th>#</th><th>${T('Tarehe', 'Due')}</th><th class="n">${T('Kiasi', 'Amount')}</th><th class="n">${T('Imelipwa', 'Paid')}</th></tr></thead><tbody>${d.schedule.map((i) => `<tr><td>${i.n}</td><td>${fmtD(i.due_date)}</td><td class="n">${tzs(i.total)}</td><td class="n">${i.paid >= i.total ? '✓' : tzs(i.paid)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="hint">${T('Ratiba itaonekana mkopo ukitolewa.', 'The schedule appears once the loan is paid out.')}</p>`}`);
  }

  // ------------------------------------------------------------------ router
  let lastTracked = null;
  async function route(fromLink) {
    const h = location.hash.replace(/^#/, '') || '/';
    if (fromLink !== true || h.startsWith('/')) { const key = (h.split('/')[1] || '/'); if (key !== lastTracked) { lastTracked = key; K.track('visit'); } }
    // links to a section of the landing page (#calc, #apply) just scroll there
    if (fromLink === true && !h.startsWith('/') && document.querySelector('.lp') && document.getElementById(h)) { document.getElementById(h).scrollIntoView({ behavior: 'smooth' }); return; }
    try { if (h.startsWith('/akaunti')) await portal(); else home(); } catch (e) { $('#root').innerHTML = `${top()}<div class="wrap"><p class="note warn">${esc(e.message)}</p></div>`; bindTop(); }
    window.scrollTo(0, 0);
  }
  addEventListener('hashchange', () => route(true));
  (async () => {
    try { [INFO] = await Promise.all([api('GET', '/api/public/info'), K.loadSession()]); } catch (e) { $('#root').innerHTML = `<div class="wrap"><p class="note warn">${esc(e.message)}</p></div>`; return; }
    document.documentElement.lang = K.lang;
    if (K.session.user?.kind === 'customer') K.idleWatch(K.session.idle_minutes || 30, async () => { await K.signOut(); location.hash = '#/akaunti'; location.reload(); });
    route();
  })();
})();
