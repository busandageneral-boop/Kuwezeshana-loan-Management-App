/* KUWEZESHANA – public website and customer portal */
'use strict';
(() => {
  const { $, $$, esc, tzs, fmtD, fmtT, fmtPh, waUrl, T, toast, api } = K;
  let INFO = { company: {}, products: [] };
  const FREQ = { daily: ['kila siku', 'daily'], weekly: ['kila wiki', 'weekly'], monthly: ['kila mwezi', 'monthly'] };
  const fq = (f) => T(...(FREQ[f] || [f, f]));

  function top(active) {
    const c = INFO.company, u = K.session.user;
    return `<header class="top"><div class="in"><div><div class="co">${esc((c.name || '').toUpperCase())}</div><b class="pj">${esc(c.project || 'KUWEZESHANA')}</b></div>
      <nav aria-label="Main">
        <a href="#/" class="${active === 'home' ? 'on' : ''}">${active === 'acct' ? '← ' + T('Rudi tovutini', 'Back to website') : T('Mwanzo', 'Home')}</a>
        <a href="#/akaunti" class="${active === 'acct' ? 'on' : ''}">${u?.kind === 'customer' ? T('Akaunti yangu', 'My account') : T('Fungua akaunti / Ingia', 'Open account / Sign in')}</a>
        <a href="/staff">${T('Wafanyakazi', 'Staff portal')}</a>
        <a href="/staff#/admin">${T('Msimamizi', 'Admin')}</a>
        <button id="lang" type="button">${K.lang === 'en' ? 'Kiswahili' : 'English'}</button>
      </nav></div></header>`;
  }
  const foot = () => { const c = INFO.company; return `<footer class="foot"><div class="in"><span>© ${new Date().getFullYear()} ${esc(c.name)} · ${esc(c.project)}</span><span>${c.help_phone ? `${T('Msaada', 'Help')}: <a href="tel:${esc(c.help_phone)}">${esc(fmtPh(c.help_phone))}</a>` : ''}${c.whatsapp ? ` · WhatsApp <a href="${esc(waUrl(c.whatsapp))}" target="_blank" rel="noopener">${esc(fmtPh(c.whatsapp))}</a>` : ''}${c.help_hours ? ' · ' + esc(c.help_hours) : ''}</span></div></footer>`; };
  const bindTop = () => { $('#lang').onclick = () => { K.setLang(K.lang === 'en' ? 'sw' : 'en'); document.documentElement.lang = K.lang; route(); }; };

  // ------------------------------------------------------------------ home page
  function home() {
    const c = INFO.company, ps = INFO.products;
    $('#root').innerHTML = `${top('home')}
    <section class="hero"><div class="in"><div>
      <h1>${T('Mikopo ya kukuza biashara na maisha yako', 'Loans to grow your business and your life')}</h1>
      <p>${T('Mikopo midogo yenye masharti wazi. Lipa kwa M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, benki au taslimu.', 'Small loans with clear terms. Repay by M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, bank or cash.')}</p>
      <div class="acts"><a class="btn p" href="#/akaunti" style="background:#fff;color:var(--side);border-color:#fff">${T('Fungua akaunti sasa', 'Open an account now')} →</a>${c.whatsapp ? `<a class="btn wa" href="${esc(waUrl(c.whatsapp, 'Habari KUWEZESHANA, naomba maelezo ya mkopo.'))}" target="_blank" rel="noopener">WhatsApp ${esc(fmtPh(c.whatsapp))}</a>` : ''}</div>
    </div>
    <div class="calc" id="calc"><h2>${T('Kikokotoo cha mkopo', 'Loan calculator')}</h2>
      <div class="one"><div><label for="q-p">${T('Aina ya mkopo', 'Loan type')}</label><select id="q-p">${ps.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
      <div><label for="q-a">${T('Kiasi (TZS)', 'Amount (TZS)')}</label><input id="q-a" inputmode="numeric" value="500000"></div>
      <div id="q-out" aria-live="polite"></div></div></div>
    </div></section>
    <section class="sec"><div class="wrap"><h2>${T('Aina za mikopo', 'Our loans')}</h2><div class="grid">${ps.map((p) => `<div class="panel"><h3 style="margin-top:0">${esc(p.name)}</h3>
      <p>${tzs(p.min_amount)} – ${tzs(p.max_amount)}</p><p class="hint">${p.rate_pct}% ${T('kwa mwezi', 'per month')} (${p.interest_type === 'reducing' ? T('riba inayopungua', 'reducing balance') : T('riba ya kawaida', 'flat')}) · ${p.installments} ${T('marejesho', 'repayments')} ${fq(p.frequency)}${p.fee_pct ? ` · ${T('ada', 'fee')} ${p.fee_pct}%` : ''}</p></div>`).join('')}</div>
      <p class="hint">${T('Masharti kamili yanathibitishwa na afisa wetu kabla ya mkopo kutolewa.', 'Final terms are confirmed by our officer before the loan is paid out.')}</p></div></section>
    <section class="sec soft"><div class="wrap"><h2>${T('Jinsi ya kupata mkopo', 'How to get a loan')}</h2><ol class="steps">
      <li><b>${T('Fungua akaunti', 'Open an account')}</b><br>${T('Kwa namba ya siri ya SMS, barua pepe au Gmail.', 'With an SMS code, an e-mail code or Gmail.')}</li>
      <li><b>${T('Jisajili', 'Register')}</b><br>${T('Jaza taarifa zako, pakia picha ya NIDA na picha yako.', 'Fill in your details and upload your NIDA photo and a photo of yourself.')}</li>
      <li><b>${T('Pata namba ya akaunti', 'Get your account number')}</b><br>${T('Akaunti yako (KUW-…) inafunguliwa yenyewe ukikamilisha vigezo.', 'Your account (KUW-…) opens automatically when every requirement is met.')}</li>
      <li><b>${T('Omba mkopo', 'Apply')}</b><br>${T('Afisa wetu atahakiki na kukupigia; fuatilia salio lako hapa.', 'Our officer checks and calls you; follow your balance here.')}</li></ol></div></section>
    <section class="sec"><div class="wrap"><h2>${T('Milango ya kuingia', 'Sign-in portals')}</h2><div class="doors">
      <div class="door"><h3 style="margin:0">${T('Wateja', 'Customers')}</h3><p>${T('Fungua akaunti, jisajili, omba mkopo na uone salio lako.', 'Open an account, register, apply for a loan and see your balance.')}</p><div class="acts"><a class="btn p" href="#/akaunti">${T('Fungua akaunti / Ingia', 'Open account / Sign in')}</a></div></div>
      <div class="door"><h3 style="margin:0">${T('Wafanyakazi', 'Staff')}</h3><p>${T('Ingia kwenye ofisi ya nyuma, au fungua akaunti ya mfanyakazi (inafunguliwa baada ya usajili wa HR na idhini ya Mkurugenzi).', 'Sign in to the back office, or create a staff account (it opens after HR onboarding and CEO approval).')}</p><div class="acts"><a class="btn p" href="/staff">${T('Ingia', 'Staff sign in')}</a><a class="btn" href="/staff#/register">${T('Fungua akaunti', 'Create account')}</a></div></div>
      <div class="door"><h3 style="margin:0">${T('Msimamizi (Admin)', 'Administrator')}</h3><p>${T('Mkurugenzi Mtendaji na wasimamizi: simamia wafanyakazi, akaunti, idhini na mipangilio.', 'CEO and administrators: manage staff, accounts, approvals and settings.')}</p><div class="acts"><a class="btn p" href="/staff#/admin">${T('Ingia kama msimamizi', 'Admin sign in')}</a><a class="btn" href="/staff#/admin-register">${T('Jisajili kama msimamizi', 'Register as admin')}</a></div></div>
    </div></div></section>
    <section class="sec soft"><div class="wrap"><h2>${T('Wasiliana nasi', 'Contact us')}</h2><div class="acts">${c.help_phone ? `<a class="btn" href="tel:${esc(c.help_phone)}">${T('Piga simu', 'Call')} ${esc(fmtPh(c.help_phone))}</a>` : ''}${c.whatsapp ? `<a class="btn wa" href="${esc(waUrl(c.whatsapp, 'Habari KUWEZESHANA'))}" target="_blank" rel="noopener">WhatsApp ${esc(fmtPh(c.whatsapp))}</a>` : ''}${c.help_email ? `<a class="btn" href="mailto:${esc(c.help_email)}">${esc(c.help_email)}</a>` : ''}</div><p class="hint">${esc(c.address || '')}${c.help_hours ? ' · ' + esc(c.help_hours) : ''}</p></div></section>
    ${foot()}`;
    bindTop();
    const quote = async () => {
      const out = $('#q-out'); if (!out || !$('#q-p').value) return;
      try { const q = await api('GET', `/api/public/quote?product_id=${encodeURIComponent($('#q-p').value)}&amount=${encodeURIComponent($('#q-a').value.replace(/\D/g, ''))}`);
        out.innerHTML = `<p class="hint" style="margin:6px 0 0">${T('Kila rejesho', 'Each repayment')} (${q.installments}× ${fq(q.frequency)})</p><div class="res">${tzs(q.per_installment)}</div>
        <p class="hint">${T('Jumla ya kulipa', 'Total to repay')}: <b>${tzs(q.total_repay)}</b> · ${T('Riba', 'Interest')}: ${tzs(q.total_interest)}${q.fee ? ` · ${T('Ada', 'Fee')}: ${tzs(q.fee)} (${T('unapokea', 'you receive')} ${tzs(q.received)})` : ''}${q.amount !== Number($('#q-a').value.replace(/\D/g, '')) ? `<br>${T('Kiasi kimerekebishwa kuwa', 'Amount adjusted to')} ${tzs(q.amount)}` : ''}</p>`; } catch (e) { out.textContent = e.message; }
    };
    let t; $('#q-a').oninput = () => { clearTimeout(t); t = setTimeout(quote, 300); }; $('#q-p').onchange = quote; quote();
  }

  // ------------------------------------------------------------------ customer portal
  async function portal() {
    const u = K.session.user;
    if (!u || u.kind !== 'customer') {
      $('#root').innerHTML = `${top('acct')}<div class="wrap"><div class="narrow"><div class="portal-card"><div class="ph"><div class="co">${esc((INFO.company.name || '').toUpperCase())}</div><div class="pj">${esc(INFO.company.project)}</div><div>${T('Akaunti ya mteja', 'Customer account')}</div></div>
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
      <div class="panel"><h2>${T('Jinsi ya kulipa', 'How to pay')}</h2><p>${T('Lipa kwa M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, benki au taslimu kwa afisa wetu. Tumia', 'Pay by M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, bank or cash to our officer. Use')} <b>${esc(a.acct_no)}</b> ${T('kama kumbukumbu.', 'as the reference.')}</p>${c.mobile_money ? `<p>${esc(c.mobile_money)}</p>` : ''}${c.bank ? `<p>${esc(c.bank)}</p>` : ''}</div>
      ${!open ? `<div class="panel"><h2>${T('Omba mkopo', 'Apply for a loan')}</h2><div class="form">
        <div><label for="a-p">${T('Aina ya mkopo', 'Loan type')}</label><select id="a-p">${INFO.products.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
        <div><label for="a-a">${T('Kiasi (TZS)', 'Amount (TZS)')}</label><input id="a-a" inputmode="numeric"></div>
        <div class="full"><label for="a-u">${T('Matumizi ya mkopo', 'What the loan is for')}</label><input id="a-u" maxlength="300" placeholder="${T('Mf. kuongeza mtaji wa duka', 'E.g. more stock for my shop')}"></div><div class="full hint" id="a-q"></div></div>
        <div class="acts"><button class="btn p" id="apply">${T('Tuma ombi', 'Send application')}</button></div><p class="hint">${T('Afisa wetu atahakiki nyaraka zako na kukupigia kabla ya kuidhinisha.', 'Our officer checks your documents and calls you before approval.')}</p></div>`
        : `<p class="note">${T('Una ombi au mkopo unaoendelea. Unaweza kuomba mwingine ukimaliza.', 'You have an application or loan in progress. You can apply again once it is finished.')}</p>`}
      <div class="panel"><h2>${T('Mikopo yangu', 'My loans')}</h2>${loans.length ? `<div class="scroll"><table class="stack"><thead><tr><th>${T('Mkopo', 'Loan')}</th><th>${T('Hali', 'Status')}</th><th class="n">${T('Kiasi', 'Amount')}</th><th class="n">${T('Salio', 'Balance')}</th><th>${T('Rejesho lijalo', 'Next due')}</th></tr></thead><tbody>
        ${loans.map((l) => `<tr class="click" data-loan="${l.id}"><td data-l="${T('Mkopo', 'Loan')}">${esc(l.loan_no)}<div class="hint">${esc(l.product_name || '')}</div></td><td data-l="${T('Hali', 'Status')}">${lpill(l.status)}${l.status === 'rejected' && l.decision_note ? `<div class="hint">${esc(l.decision_note)}</div>` : ''}</td><td data-l="${T('Kiasi', 'Amount')}" class="n">${tzs(l.principal)}</td><td data-l="${T('Salio', 'Balance')}" class="n">${['active', 'defaulted', 'paid'].includes(l.status) ? tzs(l.balance) : '—'}</td><td data-l="${T('Rejesho', 'Next')}">${l.next_due ? fmtD(l.next_due) + ' · ' + tzs(l.next_amount) : '—'}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${T('Bado huna mkopo.', 'No loans yet.')}</div>`}</div>
      <div class="panel"><h2>${T('Malipo yangu', 'My payments')}</h2>${s.payments.length ? `<div class="scroll"><table class="stack"><thead><tr><th>${T('Risiti', 'Receipt')}</th><th>${T('Tarehe', 'Date')}</th><th>${T('Njia', 'Channel')}</th><th class="n">${T('Kiasi', 'Amount')}</th></tr></thead><tbody>${s.payments.map((p) => `<tr><td data-l="${T('Risiti', 'Receipt')}">${esc(p.receipt_no)}${p.status === 'reversed' ? ' <span class="pill mute">' + T('Imerudishwa', 'Reversed') + '</span>' : ''}</td><td data-l="${T('Tarehe', 'Date')}">${fmtD(p.paid_on)}</td><td data-l="${T('Njia', 'Channel')}">${esc({ cash: T('Taslimu', 'Cash'), mobile: T('Simu', 'Mobile money'), bank: T('Benki', 'Bank') }[p.channel])}</td><td data-l="${T('Kiasi', 'Amount')}" class="n">${tzs(p.amount)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${T('Bado hakuna malipo.', 'No payments yet.')}</div>`}</div>
      <div class="acts"><button class="btn" id="so">${T('Toka', 'Sign out')}</button><button class="btn d" id="soall">${T('Toka kwenye vifaa vyote', 'Sign out on all devices')}</button></div>
    </div>${foot()}`;
    bindTop();
    $('#so').onclick = async () => { await K.signOut(); location.hash = '#/'; location.reload(); };
    $('#soall').onclick = async () => { if (!confirm(T('Toka kwenye simu na kompyuta zote?', 'Sign out on every phone and computer?'))) return; await K.signOut(true); location.hash = '#/'; location.reload(); };
    $$('[data-loan]').forEach((tr) => (tr.onclick = () => loanDetail(tr.dataset.loan)));
    if ($('#apply')) {
      const q = async () => { const amt = $('#a-a').value.replace(/\D/g, ''); if (!amt) { $('#a-q').textContent = ''; return; } try { const r = await api('GET', `/api/public/quote?product_id=${$('#a-p').value}&amount=${amt}`); $('#a-q').textContent = `${T('Kila rejesho', 'Each repayment')}: ${tzs(r.per_installment)} × ${r.installments} · ${T('Jumla', 'Total')}: ${tzs(r.total_repay)}${r.amount !== Number(amt) ? ' · ' + T('kiasi kinaruhusiwa', 'allowed amount') + ' ' + tzs(r.amount) : ''}`; } catch { /* ignore */ } };
      let t; $('#a-a').oninput = () => { clearTimeout(t); t = setTimeout(q, 300); }; $('#a-p').onchange = q;
      $('#apply').onclick = async () => { try { await api('POST', '/api/customer/loans', { product_id: $('#a-p').value, amount: $('#a-a').value.replace(/\D/g, ''), purpose: $('#a-u').value }); toast(T('Ombi limetumwa', 'Application sent')); portal(); } catch (e) { toast(e.message); } };
    }
  }

  async function loanDetail(id) {
    const d = await api('GET', '/api/customer/loans/' + id);
    K.modal(`<div class="hd"><div><h2 style="margin:0">${esc(d.loan.loan_no)}</h2><div class="hint">${esc(d.loan.product_name || '')} · ${tzs(d.loan.principal)}</div></div><button class="btn sm" data-close>${T('Funga', 'Close')}</button></div>
      ${d.schedule.length ? `<h3>${T('Ratiba ya marejesho', 'Repayment schedule')}</h3><div class="scroll"><table><thead><tr><th>#</th><th>${T('Tarehe', 'Due')}</th><th class="n">${T('Kiasi', 'Amount')}</th><th class="n">${T('Imelipwa', 'Paid')}</th></tr></thead><tbody>${d.schedule.map((i) => `<tr><td>${i.n}</td><td>${fmtD(i.due_date)}</td><td class="n">${tzs(i.total)}</td><td class="n">${i.paid >= i.total ? '✓' : tzs(i.paid)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="hint">${T('Ratiba itaonekana mkopo ukitolewa.', 'The schedule appears once the loan is paid out.')}</p>`}`);
  }

  // ------------------------------------------------------------------ router
  async function route() {
    const h = location.hash.replace(/^#/, '') || '/';
    try { if (h.startsWith('/akaunti')) await portal(); else home(); } catch (e) { $('#root').innerHTML = `${top()}<div class="wrap"><p class="note warn">${esc(e.message)}</p></div>`; bindTop(); }
    window.scrollTo(0, 0);
  }
  addEventListener('hashchange', route);
  (async () => {
    try { [INFO] = await Promise.all([api('GET', '/api/public/info'), K.loadSession()]); } catch (e) { $('#root').innerHTML = `<div class="wrap"><p class="note warn">${esc(e.message)}</p></div>`; return; }
    document.documentElement.lang = K.lang;
    if (K.session.user?.kind === 'customer') K.idleWatch(K.session.idle_minutes || 30, async () => { await K.signOut(); location.hash = '#/akaunti'; location.reload(); });
    route();
  })();
})();
