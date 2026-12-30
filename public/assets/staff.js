/* KUWEZESHANA – staff login portal, admin portal and back office */
'use strict';
(() => {
  const { $, $$, esc, tzs, fmtD, fmtT, fmtPh, toast, modal, closeModal, api } = K;
  let INFO = { company: {}, products: [] }, META = null, VIEW = 'dashboard', PARAM = null;
  const U = () => K.session.user;
  const can = (p) => { const s = U()?.perms || []; return s.includes('*') || s.includes(p); };
  const canAny = (...ps) => ps.some(can);
  const ROLE_NAMES = { manager: 'Manager', loan_officer: 'Loan officer', cashier: 'Cashier', collector: 'Debt collector', marketing: 'Marketing officer', accountant: 'Accountant' };
  const roleName = (u) => (u.is_ceo ? 'Chief Executive Officer' : (u.roles?.length ? u.roles : [u.role]).filter(Boolean).map((k) => ROLE_NAMES[k] || k).join(' + '));
  const pill = (s) => { const m = { pending: 'wait', approved: 'ok', active: 'ok', paid: 'ok', rejected: 'bad', defaulted: 'bad', written_off: 'mute', posted: 'ok', reversal_requested: 'wait', reversed: 'mute', inactive: 'mute', blacklisted: 'bad', onboarding: 'wait', suspended: 'bad', exited: 'mute' }; return `<span class="pill ${m[s] || 'mute'}">${esc(String(s).replace('_', ' '))}</span>`; };
  const head = (sub) => { const c = INFO.company; return `<header class="top"><div class="in"><a class="brand" href="/" aria-label="${esc(c.project || 'KUWEZESHANA')} – home"><img class="brand-logo" src="/assets/icon.svg" alt="" width="44" height="44"><div><div class="co">${esc((c.name || '').toUpperCase())}</div><b class="pj">${esc(c.project || 'KUWEZESHANA')}</b><div class="tag">Loan Management System</div></div></a><nav><span style="opacity:.85">${esc(sub)}</span><a href="/" class="tosite">← ${K.lang === 'en' ? 'Back to website' : 'Rudi tovutini'}</a><button id="lang" type="button">${K.lang === 'en' ? 'Kiswahili' : 'English'}</button><button type="button" class="theme-btn" data-theme-toggle></button><button type="button" data-install-app hidden></button></nav></div></header>`; };
  const bindLang = () => { $('#lang') && ($('#lang').onclick = () => { K.setLang(K.lang === 'en' ? 'sw' : 'en'); location.reload(); }); };
  const T = K.T;

  // ================================================================== sign-in portal
  function card(title, sub, body, { admin } = {}) {
    const c = INFO.company;
    return `${head(admin ? 'Admin portal' : 'Staff portal')}<div class="wrap"><div class="narrow"><div class="portal-card"><div class="ph"><img class="ph-logo" src="/assets/icon.svg" alt="" width="44" height="44"><div class="co">${esc((c.name || '').toUpperCase())}</div><div class="pj">${esc(c.project)}</div><div>${admin ? T('Lango la msimamizi', 'Admin portal') : T('Lango la wafanyakazi', 'Staff portal')}</div></div>
      <div class="pb"><h1 style="font-size:24px">${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}${body}</div></div>
      <p class="hint" style="text-align:center">${T('Wateja', 'Customers')}: <a href="/#/akaunti">${T('ingia hapa', 'sign in here')}</a> · ${T('Usimpe mtu yeyote neno la siri au namba ya siri, hata Mkurugenzi au IT.', 'Never share your password or codes, not even with the CEO or IT.')}</p></div></div>`;
  }
  function signIn(admin) {
    let mode = 'code';
    const draw = () => {
      $('#root').innerHTML = card(admin ? T('Ingia kama msimamizi', 'Admin sign in') : T('Ingia', 'Staff sign in'),
        T('Weka simu au barua pepe yako, tutakutumia namba ya siri ya tarakimu 6. Basi.', 'Enter your phone or e-mail and we send you a 6-digit code. That is all.'),
        `<div class="seg"><button type="button" data-mode="code" class="${mode === 'code' ? 'on' : ''}">${T('Namba ya siri / Google', 'Code / Google')}</button><button type="button" data-mode="pw" class="${mode === 'pw' ? 'on' : ''}">${T('Neno la siri', 'Password')}</button></div><div id="sin" style="margin-top:12px"></div>
        <div class="acts" style="justify-content:space-between"><a href="#/reset">${T('Umesahau neno la siri?', 'Forgot password?')}</a><a href="#/${admin ? 'admin-register' : 'register'}">${admin ? T('Jisajili kama msimamizi', 'Register as admin') : T('Mfanyakazi mpya? Fungua akaunti', 'New staff member? Create an account')}</a></div>
        ${K.session.expired ? `<p class="note">${T('Ulitolewa kwa sababu ya kutokuwa na shughuli.', 'You were signed out after a period of no activity.')}</p>` : ''}`, { admin });
      bindLang();
      $$('[data-mode]').forEach((b) => (b.onclick = () => { mode = b.dataset.mode; draw(); }));
      const done = () => { if (admin) sessionStorage.setItem('kw_admin', '1'); route(); };
      if (mode === 'code') K.codeBox($('#sin'), { purpose: 'staff_login', google: !!K.session.google_client_id, googlePurpose: 'staff', sw: true, onDone: done });
      else {
        $('#sin').innerHTML = `<div class="one"><div><label for="pw-i">${T('Barua pepe au simu', 'E-mail or phone')}</label><input id="pw-i" autocomplete="username"></div><div><label for="pw-p">${T('Neno la siri', 'Password')}</label><input id="pw-p" type="password" autocomplete="current-password"></div><button class="btn p" id="pw-go">${T('Endelea', 'Continue')}</button><p class="note warn" id="pw-m" hidden></p></div>`;
        const go = async () => { $('#pw-go').disabled = true; try { await api('POST', '/api/auth/password', { identifier: $('#pw-i').value, password: $('#pw-p').value }); await K.loadSession(); done(); } catch (e) { $('#pw-go').disabled = false; $('#pw-m').textContent = e.message; $('#pw-m').hidden = false; } };
        $('#pw-go').onclick = go; $('#pw-p').onkeydown = (e) => { if (e.key === 'Enter') go(); }; $('#pw-i').focus();
      }
    };
    draw();
  }
  function register(admin) {
    const roles = Object.entries(ROLE_NAMES);
    $('#root').innerHTML = card(admin ? T('Jisajili kama msimamizi', 'Register as administrator') : T('Fungua akaunti ya mfanyakazi', 'Create a staff account'),
      T('Utapokea namba ya siri kwa SMS au barua pepe (au tumia Google). Akaunti inabaki imefungwa hadi HR wakamilishe usajili wako na Mkurugenzi akuidhinishe.', 'You receive a code by SMS or e-mail (or use Google). Your account stays locked until HR completes your onboarding and the CEO approves you.'),
      `${admin ? `<p class="note">${T('Mkurugenzi: jisajili kwa barua pepe ya Mkurugenzi iliyowekwa wakati wa kusimika; utakuwa Mkurugenzi moja kwa moja. Wasimamizi wengine: Mkurugenzi atakupa haki baada ya usajili wa HR.', 'CEO: register with the CEO e-mail set during installation; you become the CEO automatically. Other administrators: the CEO grants admin rights after your HR onboarding.')}</p>` : ''}
      <div class="one"><div><label for="r-n">${T('Jina kamili', 'Full name')}</label><input id="r-n" autocomplete="name"></div>
      <div><label for="r-ph">${T('Simu', 'Phone')}</label><input id="r-ph" type="tel" inputmode="tel" autocomplete="tel" placeholder="07XX XXX XXX"></div>
      <div><label for="r-r">${T('Nafasi', 'Position')}</label><select id="r-r">${roles.map(([k, v]) => `<option value="${k}" ${admin && k === 'manager' ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <label class="chk"><input type="checkbox" id="r-adm" ${admin ? 'checked' : ''}> <span>${T('Ninaomba haki za msimamizi (kusimamia wafanyakazi na akaunti)', 'I am asking for administrator rights (manage staff and accounts)')}</span></label>
      <div><label for="r-pw">${T('Neno la siri (si lazima; herufi 10+, herufi na namba)', 'Password (optional; 10+ characters, letters and numbers)')}</label><input id="r-pw" type="password" autocomplete="new-password"></div>
      <div id="r-cb"></div></div><div class="acts"><a href="#/${admin ? 'admin' : 'login'}">${T('Tayari nina akaunti', 'I already have an account')}</a></div>`, { admin });
    bindLang();
    const extra = () => ({ full_name: $('#r-n').value.trim(), phone: $('#r-ph').value, role_requested: $('#r-r').value, admin_request: $('#r-adm').checked, ...($('#r-pw').value ? { password: $('#r-pw').value } : {}) });
    const validate = () => ($('#r-n').value.trim().split(/\s+/).length < 2 ? T('Andika jina kamili (angalau majina mawili)', 'Enter your full name (at least two names)') : '');
    K.codeBox($('#r-cb'), { purpose: 'staff_signup', extra, validate, google: !!K.session.google_client_id, googlePurpose: 'staff_signup', onDone: () => { if (admin) sessionStorage.setItem('kw_admin', '1'); route(); } });
  }
  function reset() {
    $('#root').innerHTML = card(T('Badilisha neno la siri', 'Reset your password'), T('Tutakutumia namba ya siri kwa simu au barua pepe ya akaunti yako.', 'We send a code to your account\'s phone or e-mail.'),
      `<div class="one"><div class="seg"><button type="button" data-c="sms" class="on">${T('Simu', 'Phone')}</button><button type="button" data-c="email">${T('Barua pepe', 'E-mail')}</button></div>
      <div><label for="rs-t">${T('Simu au barua pepe', 'Phone or e-mail')}</label><input id="rs-t"></div><button class="btn" id="rs-send">${T('Nitumie namba ya siri', 'Send me a code')}</button>
      <div><label for="rs-c">${T('Namba ya siri', 'Code')}</label><input id="rs-c" class="code-in" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div>
      <div><label for="rs-p">${T('Neno jipya la siri', 'New password')}</label><input id="rs-p" type="password" autocomplete="new-password"></div><button class="btn p" id="rs-go">${T('Hifadhi neno la siri', 'Save password')}</button><p class="note" id="rs-m" hidden></p></div>
      <div class="acts"><a href="#/login">← ${T('Rudi', 'Back to sign in')}</a></div>`);
    bindLang();
    let ch = 'sms'; $$('[data-c]').forEach((b) => (b.onclick = () => { ch = b.dataset.c; $$('[data-c]').forEach((x) => x.classList.toggle('on', x === b)); }));
    const m = (t) => { $('#rs-m').textContent = t; $('#rs-m').hidden = !t; };
    $('#rs-send').onclick = async () => { try { const r = await api('POST', '/api/auth/code', { channel: ch, target: $('#rs-t').value, purpose: 'reset' }); m((r.dev_code ? 'Test code: ' + r.dev_code + '. ' : '') + T('Kama akaunti ipo, namba ya siri imetumwa.', 'If the account exists, a code was sent.')); } catch (e) { m(e.message); } };
    $('#rs-go').onclick = async () => { try { await api('POST', '/api/auth/password-reset', { channel: ch, target: $('#rs-t').value, code: $('#rs-c').value, new_password: $('#rs-p').value }); toast(T('Neno la siri limebadilishwa. Ingia sasa.', 'Password changed. Sign in now.')); location.hash = '#/login'; } catch (e) { m(e.message); } };
  }
  // Signed in with a password or Google: confirm with a one-time code sent to the person's own phone or e-mail
  async function mfaScreen(channel) {
    const u = U(), admin = sessionStorage.getItem('kw_admin') === '1', opts = u.code_to || [];
    const ch = channel || opts[0]?.channel;
    const where = opts.find((o) => o.channel === ch);
    $('#root').innerHTML = card(T('Weka namba ya siri', 'Enter your code'), where ? T(`Tumekutumia namba ya tarakimu 6 kwa ${where.masked}.`, `We sent a 6-digit code to ${where.masked}.`) : T('Akaunti yako haina simu au barua pepe iliyothibitishwa.', 'Your account has no confirmed phone or e-mail.'),
      `<div class="one">${where ? `<input id="mf-c" class="code-in" inputmode="numeric" maxlength="6" autocomplete="one-time-code" aria-label="6-digit code">
      <button class="btn p" id="mf-go">${T('Endelea', 'Continue')}</button>
      <label class="chk"><input type="checkbox" id="mf-rem" checked> <span>${T('Kumbuka kifaa hiki kwa siku 30', 'Remember this device for 30 days')}</span></label>
      <p class="note" id="mf-m" hidden></p>
      <div class="acts" style="justify-content:space-between"><button class="lnk" id="mf-again">${T('Tuma tena', 'Send again')}</button>${opts.length > 1 ? `<button class="lnk" id="mf-other">${opts.find((o) => o.channel !== ch).channel === 'sms' ? T('Tuma kwa simu badala yake', 'Send to my phone instead') : T('Tuma kwa barua pepe badala yake', 'Send to my e-mail instead')}</button>` : ''}</div>` : ''}
      <button class="lnk" id="so">${T('Toka', 'Sign out')}</button></div>`, { admin });
    bindLang();
    const m = (t, warn) => { if (!$('#mf-m')) return; $('#mf-m').textContent = t; $('#mf-m').hidden = !t; $('#mf-m').classList.toggle('warn', !!warn); };
    const send = async () => { try { const r = await api('POST', '/api/auth/step/send', { channel: ch }); if (r.done) { await K.loadSession(); return route(); } m(r.dev_code ? 'Test code: ' + r.dev_code : ''); } catch (e) { m(e.message, true); } };
    $('#so').onclick = async () => { await K.signOut(); location.hash = '#/login'; route(); };
    if (!where) return;
    const go = async () => { $('#mf-go').disabled = true; try { await api('POST', '/api/auth/step/verify', { channel: ch, code: $('#mf-c').value, remember: $('#mf-rem').checked }); await K.loadSession(); if (admin) location.hash = '#/adminportal'; route(); } catch (e) { $('#mf-go').disabled = false; m(e.message, true); } };
    $('#mf-go').onclick = go; $('#mf-c').onkeydown = (e) => { if (e.key === 'Enter') go(); }; $('#mf-c').oninput = () => { if ($('#mf-c').value.replace(/\D/g, '').length === 6) go(); };
    $('#mf-again').onclick = send;
    if ($('#mf-other')) $('#mf-other').onclick = () => mfaScreen(opts.find((o) => o.channel !== ch).channel);
    $('#mf-c').focus();
    send();
  }
  async function pendingScreen() {
    const u = U();
    let o = null; if (u.status === 'pending') try { o = await api('GET', '/api/auth/my-onboarding'); } catch { /* ignore */ }
    $('#root').innerHTML = card(u.status === 'pending' ? T('Inasubiri idhini', 'Waiting for approval') : T('Akaunti imezimwa', 'Account deactivated'),
      u.status === 'pending' ? T('Akaunti yako imefunguliwa na kuthibitishwa. Itafunguka HR wakikamilisha usajili wako na Mkurugenzi akuidhinishe.', 'Your account is created and verified. It opens when HR completes your onboarding and the CEO approves you.') : T('Akaunti yako ya mfanyakazi imezimwa. Wasiliana na Mkurugenzi.', 'Your staff account has been deactivated. Contact the CEO.'),
      `${o ? `<div class="note"><b>${T('Usajili wako', 'Your onboarding')}</b><ul class="tips" style="margin-top:6px">${o.linked ? `<li>✓ ${T('Kumbukumbu ya mfanyakazi', 'Employee record')} ${esc(o.emp_no)}</li>` : ''}${o.missing.map((m) => `<li>☐ ${esc(m)}</li>`).join('')}<li>${o.complete ? '✓ ' + T('Usajili umekamilika – unasubiri Mkurugenzi', 'Onboarding complete – waiting for the CEO') : '☐ ' + T('Idhini ya Mkurugenzi (baada ya usajili)', 'CEO approval (after onboarding)')}</li></ul></div>
        <p class="hint">${T('Leta kwa HR: NIDA au pasipoti, TIN, picha 2 za pasipoti, cheti cha polisi na mawasiliano ya wadhamini.', 'Bring to HR: NIDA or passport, TIN, two passport photos, police clearance and referees\' contacts.')}</p>` : ''}
      <div class="acts"><button class="btn" id="rf">${T('Angalia tena', 'Check again')}</button><button class="btn" id="so">${T('Toka', 'Sign out')}</button></div>`);
    bindLang();
    $('#rf').onclick = async () => { await K.loadSession(); route(); };
    $('#so').onclick = async () => { await K.signOut(); location.hash = '#/login'; route(); };
  }

  // ================================================================== back office
  const NAV = [
    ['adminportal', 'Admin portal', ['staff.manage']], ['dashboard', 'Dashboard', null], ['borrowers', 'Borrowers', ['borrowers.view_all', 'borrowers.create', 'borrowers.edit', 'kyc.verify', 'loans.create']],
    ['loans', 'Loans', ['loans.create', 'loans.approve', 'loans.disburse', 'borrowers.view_all']], ['repayments', 'Repayments', ['payments.record', 'payments.reverse']],
    ['followups', 'Follow-ups', ['crm.use', 'payments.record', 'borrowers.view_all']], ['visits', 'Field visits (GPS)', ['visits.record', 'visits.view_all']],
    ['online', 'Online customers', ['borrowers.view_all']], ['reports', 'Reports', ['reports.view']], ['visitors', 'Website & app', ['reports.view']], ['pnl', 'Profit & loss', ['finance.view']], ['expenses', 'Expenses', ['expenses.record', 'finance.view']],
    ['payroll', 'Payroll', ['payroll.manage']], ['leave', 'Staff leave', ['leave.approve', 'hr.manage']],
    ['staff', 'Staff & approvals', ['staff.manage']], ['onboarding', 'Staff onboarding', ['hr.manage']],
    ['security', 'Sign-in log', ['staff.manage']], ['settings', 'Settings', ['settings.manage']], ['integrations', 'Integrations (API)', ['settings.manage']], ['audit', 'Audit log', ['audit.view']], ['me', 'My account', null],
  ];
  const navOk = (n) => !n[2] || n[2].some(can);
  function shell() {
    const u = U();
    $('#root').innerHTML = `${head('Back office')}<div class="app"><aside class="side" id="side"><div class="who"><b>${esc(u.full_name)}</b>${esc(roleName(u))}</div>
      ${NAV.filter(navOk).map(([k, l]) => `<a href="#/${k}" class="${VIEW === k ? 'on' : ''}">${l}</a>`).join('')}
      <button class="btn sm sb" id="sb-out">Sign out</button></aside>
      <main class="mn" id="main"><button class="btn sm menu-btn" id="menu" aria-controls="side">☰ Menu</button><div id="view"></div></main></div>`;
    bindLang();
    $('#menu').onclick = () => $('#side').classList.toggle('open');
    $('#sb-out').onclick = async () => { await K.signOut(); location.hash = '#/login'; route(); };
  }
  async function showView() {
    const n = NAV.find((x) => x[0] === VIEW);
    if (!n || !navOk(n)) { VIEW = 'dashboard'; }
    $$('#side a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#/' + VIEW)); $('#side').classList.remove('open');
    const v = $('#view'); v.innerHTML = '<p class="hint">Loading…</p>';
    try { await VIEWS[VIEW](v, PARAM); } catch (e) { if (e.status === 401) { await K.loadSession(); return route(); } v.innerHTML = `<p class="note warn">${esc(e.message)}</p>`; }
  }
  const go = (view, param) => { location.hash = `#/${view}${param ? '/' + param : ''}`; };

  const VIEWS = {};
  // ---------------------------------------------------------------- dashboard
  VIEWS.dashboard = async (v) => {
    const d = await api('GET', '/api/office/dashboard');
    const max = Math.max(1, ...d.series.map((s) => s.collected));
    v.innerHTML = `<h1>Dashboard</h1><p class="sub">${d.scope === 'company' ? 'Whole company' : 'Your borrowers'} · ${fmtD(new Date().toISOString().slice(0, 10))}</p>
      <div class="kpis"><div class="kpi"><div class="l">Outstanding portfolio</div><div class="v">${tzs(d.outstanding)}</div><div class="hint">${d.active_loans} active loans</div></div>
      <div class="kpi"><div class="l">Collected this month</div><div class="v">${tzs(d.collected_month)}</div></div><div class="kpi"><div class="l">Paid out this month</div><div class="v">${tzs(d.disbursed_month)}</div></div>
      <div class="kpi ${d.arrears ? 'hot' : ''}"><div class="l">Arrears</div><div class="v">${tzs(d.arrears)}</div><div class="hint">${d.late_loans} late loans</div></div><div class="kpi ${d.par30 > 5 ? 'hot' : ''}"><div class="l">PAR 30</div><div class="v">${d.par30}%</div></div>
      <div class="kpi"><div class="l">Applications waiting</div><div class="v">${d.pending}</div></div><div class="kpi"><div class="l">Borrowers</div><div class="v">${d.borrowers}</div></div>${d.online_drafts != null ? `<div class="kpi"><div class="l">Online forms in progress</div><div class="v">${d.online_drafts}</div></div>` : ''}</div>
      <div class="panel"><h2>Collections, last 6 months</h2><svg viewBox="0 0 600 220" role="img" aria-label="Collections per month" style="width:100%;height:auto">${d.series.map((s, i) => { const h = Math.round((s.collected / max) * 150); return `<g><rect x="${20 + i * 96}" y="${180 - h}" width="64" height="${h}" rx="4" fill="#0b4f8a"><title>${s.month}: ${tzs(s.collected)}</title></rect><text x="${52 + i * 96}" y="200" text-anchor="middle" font-size="13" fill="#5a6273">${s.month.slice(5)}/${s.month.slice(2, 4)}</text><text x="${52 + i * 96}" y="${172 - h}" text-anchor="middle" font-size="12" fill="#121722">${s.collected ? Math.round(s.collected / 1000).toLocaleString() + 'k' : ''}</text></g>`; }).join('')}</svg></div>
      <div class="panel"><h2>Late loans to follow up</h2>${d.late.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Borrower</th><th>Loan</th><th class="n">Arrears</th><th class="n">Days late</th><th>Phone</th></tr></thead><tbody>${d.late.map((l) => `<tr class="click" data-go="loans/${l.id}"><td data-l="Borrower">${esc(l.full_name)}<div class="hint">${esc(l.acct_no)}</div></td><td data-l="Loan">${esc(l.loan_no)}</td><td data-l="Arrears" class="n">${tzs(l.arrears)}</td><td data-l="Days late" class="n">${l.days_late}</td><td data-l="Phone"><a href="tel:${esc(l.phone)}">${esc(fmtPh(l.phone))}</a></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No late loans. 🎉</div>'}</div>`;
    bindGo(v);
    const extra = []; // follow-ups and this month's profit, for those allowed to see them
    if (canAny('crm.use', 'payments.record')) extra.push(api('GET', '/api/office/crm/today').then((t) => `<a class="kpi ${t.promises.length + t.late.length ? 'hot' : ''}" href="#/followups" style="text-decoration:none;color:inherit"><div class="l">Follow-ups today</div><div class="v">${t.promises.length + t.late.length + t.leads.length}</div><div class="hint">${t.promises.length} promises · ${t.late.length} late</div></a>`).catch(() => ''));
    if (can('finance.view')) extra.push(api('GET', '/api/office/finance/pnl').then((p) => `<a class="kpi ${p.net < 0 ? 'hot' : ''}" href="#/pnl" style="text-decoration:none;color:inherit"><div class="l">${p.net < 0 ? 'Loss' : 'Profit'} this month</div><div class="v">${tzs(p.net)}</div><div class="hint">income ${tzs(p.income.total)}</div></a>`).catch(() => ''));
    if (extra.length) Promise.all(extra).then((h) => { const k = $('.kpis', v); if (k) k.insertAdjacentHTML('beforeend', h.join('')); });
  };
  const bindGo = (el) => $$('[data-go]', el).forEach((x) => (x.onclick = (e) => { if (e.target.closest('a')) return; const [a, b] = x.dataset.go.split('/'); go(a, b); }));

  // ---------------------------------------------------------------- borrowers
  const BF = [['full_name', 'Full name', 'full'], ['phone', 'Phone', 'tel'], ['nida', 'NIDA (20 digits)'], ['email', 'E-mail'], ['gender', 'Gender', 'sel'], ['dob', 'Date of birth', 'date'], ['occupation', 'Occupation'], ['biz_name', 'Business name'], ['tin', 'TIN'],
    ['region', 'Region'], ['district', 'District'], ['ward', 'Ward'], ['street', 'Street / village'], ['kin_name', 'Next of kin'], ['kin_phone', 'Next of kin phone', 'tel'], ['kin_rel', 'Relationship'], ['guar_name', 'Guarantor'], ['guar_phone', 'Guarantor phone', 'tel'], ['guar_nida', 'Guarantor NIDA'], ['notes', 'Notes', 'full']];
  VIEWS.borrowers = async (v, id) => {
    if (id) return borrowerDetail(v, id);
    v.innerHTML = `<h1>Borrowers</h1><div class="acts" style="margin:0 0 12px"><input id="b-q" placeholder="Search name, account, phone or NIDA" style="max-width:420px">${can('borrowers.create') ? '<button class="btn p" id="b-new">+ Register borrower</button>' : ''}</div><div id="b-list"></div>`;
    const load = async () => { const rows = await api('GET', '/api/office/borrowers?q=' + encodeURIComponent($('#b-q').value));
      $('#b-list').innerHTML = rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Account</th><th>Name</th><th>Phone</th><th>NIDA</th><th>Officer</th><th class="n">Balance</th><th>Status</th></tr></thead><tbody>${rows.map((b) => `<tr class="click" data-go="borrowers/${b.id}"><td data-l="Account">${esc(b.acct_no)}${b.source === 'online' ? ' <span class="pill info">online</span>' : ''}</td><td data-l="Name">${esc(b.full_name)}</td><td data-l="Phone">${esc(fmtPh(b.phone))}</td><td data-l="NIDA">${esc(b.nida || '—')}</td><td data-l="Officer">${esc(b.officer_name || '—')}</td><td data-l="Balance" class="n">${tzs(b.balance)}</td><td data-l="Status">${b.kyc_verified_at ? '' : '<span class="pill wait">to verify</span> '}${b.status !== 'active' ? pill(b.status) : ''}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${can('borrowers.view_all') ? 'No borrowers found.' : 'No borrowers assigned to you yet.'}</div>`;
      bindGo($('#b-list')); };
    let t; $('#b-q').oninput = () => { clearTimeout(t); t = setTimeout(load, 300); };
    if ($('#b-new')) $('#b-new').onclick = () => borrowerForm();
    load();
  };
  function borrowerForm(b, { prefill, onCreated } = {}) {
    const officers = META.officers; const src = b || prefill || {};
    modal(`<div class="hd"><h2 style="margin:0">${b ? 'Edit ' + esc(b.acct_no) : 'Register borrower'}</h2><button class="btn sm" data-close>Close</button></div>
      <div class="form">${BF.map(([k, l, ty]) => `<div class="${ty === 'full' ? 'full' : ''}"><label for="bf-${k}">${l}</label>${ty === 'sel' ? `<select id="bf-${k}"><option value=""></option>${['Female', 'Male'].map((g) => `<option ${b?.[k] === g ? 'selected' : ''}>${g}</option>`).join('')}</select>` : k === 'notes' ? `<textarea id="bf-${k}">${esc(b?.[k] || '')}</textarea>` : `<input id="bf-${k}" type="${ty === 'date' ? 'date' : 'text'}" ${ty === 'tel' ? 'inputmode="tel"' : ''} value="${esc(src[k] && !String(src[k]).startsWith('••••') ? src[k] : '')}">`}</div>`).join('')}
      ${can('borrowers.view_all') ? `<div><label for="bf-officer">Loan officer</label><select id="bf-officer"><option value="">— unassigned —</option>${officers.map((o) => `<option value="${o.id}" ${b?.officer_id === o.id ? 'selected' : ''}>${esc(o.full_name)}</option>`).join('')}</select></div>${b ? `<div><label for="bf-status">Status</label><select id="bf-status">${['active', 'inactive', 'blacklisted'].map((s) => `<option ${b.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>` : ''}` : ''}</div>
      <p class="note warn" id="bf-m" hidden></p><div class="acts"><button class="btn p" id="bf-go">${b ? 'Save changes' : 'Register'}</button></div>`);
    $('#bf-go').onclick = async () => {
      const body = {}; for (const [k] of BF) body[k] = $('#bf-' + k).value; if ($('#bf-officer')) body.officer_id = $('#bf-officer').value || null; if ($('#bf-status')) body.status = $('#bf-status').value;
      try { const r = b ? await api('PUT', '/api/office/borrowers/' + b.id, body) : await api('POST', '/api/office/borrowers', body); closeModal(); toast(b ? 'Saved' : 'Registered: ' + r.acct_no); if (!b && onCreated) return onCreated(r); go('borrowers', b ? b.id : r.id); if (b) showView(); } catch (e) { $('#bf-m').textContent = e.message; $('#bf-m').hidden = false; }
    };
  }
  async function borrowerDetail(v, id) {
    const d = await api('GET', '/api/office/borrowers/' + id), b = d.borrower;
    v.innerHTML = `<p><a href="#/borrowers">← Borrowers</a></p><h1>${esc(b.full_name)}</h1><p class="sub">${esc(b.acct_no)} · ${esc(fmtPh(b.phone))} · ${b.source === 'online' ? 'registered online' : 'registered at the office'} ${pill(b.status)}</p>
      <div class="acts" style="margin:0 0 14px">${can('borrowers.edit') ? '<button class="btn" id="bd-edit">Edit</button>' : ''}${can('kyc.verify') && !b.kyc_verified_at ? '<button class="btn p" id="bd-kyc">Verify documents (KYC)</button>' : ''}${can('loans.create') ? '<button class="btn p" id="bd-loan">+ New loan application</button>' : ''}${canAny('borrowers.create', 'borrowers.edit', 'kyc.verify') ? '<label class="btn" for="bd-up">Upload document</label><input id="bd-up" type="file" accept="image/*,application/pdf" hidden>' : ''}</div>
      <div class="panel"><h2>Details</h2><div class="dl">${BF.filter(([k]) => k !== 'full_name').map(([k, l]) => `<div><span>${l}</span>${esc(k.endsWith('phone') ? fmtPh(b[k]) : b[k] || '—')}</div>`).join('')}<div><span>Loan officer</span>${esc(b.officer_name || '—')}</div><div><span>Home / business GPS</span>${b.home_lat != null ? mapLink(b.home_lat, b.home_lng) : '—'}</div><div><span>Documents verified</span>${b.kyc_verified_at ? `✓ ${fmtT(b.kyc_verified_at)} by ${esc(d.kyc_by)}` : '<span class="pill wait">Not yet</span>'}</div></div></div>
      <div class="panel"><h2>Documents</h2>${d.documents.length ? `<div class="acts">${d.documents.map((x) => `<a class="btn sm" href="/api/office/files/${x.id}" target="_blank" rel="noopener">${esc(x.doc_type)} · ${fmtD(new Date(x.created_at).toISOString().slice(0, 10))}</a>`).join('')}</div>` : '<p class="hint">No documents uploaded.</p>'}</div>
      <div class="panel"><h2>Loans</h2>${loanTable(d.loans)}</div>
      <div class="panel"><h2>Payments</h2>${payTable(d.payments)}</div><div id="bd-crm"></div>`;
    bindGo(v);
    borrowerContacts($('#bd-crm'), b).catch(() => { $('#bd-crm').innerHTML = ''; });
    if ($('#bd-edit')) $('#bd-edit').onclick = () => borrowerForm(b);
    if ($('#bd-loan')) $('#bd-loan').onclick = () => loanForm(b);
    if ($('#bd-kyc')) $('#bd-kyc').onclick = () => {
      modal(`<div class="hd"><h2 style="margin:0">Verify documents</h2><button class="btn sm" data-close>Close</button></div><p>Check the NIDA number <b>${esc(b.nida || 'not recorded')}</b> against the card or NIDA's verification service, and compare the photo with the person.</p>
        <label class="chk"><input type="checkbox" id="ky-seen"> <span>I saw the original NIDA card</span></label><div style="margin-top:10px"><label for="ky-n">Note (optional)</label><input id="ky-n"></div><p class="note warn" id="ky-m" hidden></p><div class="acts"><button class="btn p" id="ky-go">Mark as verified</button></div>`, { small: true });
      $('#ky-go').onclick = async () => { try { await api('POST', `/api/office/borrowers/${b.id}/kyc`, { seen_original: $('#ky-seen').checked, note: $('#ky-n').value }); closeModal(); toast('Verified'); showView(); } catch (e) { $('#ky-m').textContent = e.message; $('#ky-m').hidden = false; } };
    };
    if ($('#bd-up')) $('#bd-up').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const type = prompt('Document type (e.g. id_front, photo, biz_licence, other)', 'id_front'); if (!type) return; const fd = new FormData(); fd.set('doc_type', type); fd.set('file', f); try { await api('POST', `/api/office/borrowers/${b.id}/documents`, fd); toast('Uploaded'); showView(); } catch (er) { toast(er.message); } };
  }
  const loanTable = (rows) => (rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Loan</th><th>Type</th><th class="n">Principal</th><th class="n">Balance</th><th>Next due</th><th>Status</th></tr></thead><tbody>${rows.map((l) => `<tr class="click" data-go="loans/${l.id}"><td data-l="Loan">${esc(l.loan_no)}${l.full_name ? `<div class="hint">${esc(l.full_name)} · ${esc(l.acct_no)}</div>` : ''}</td><td data-l="Type">${esc(l.product_name || '')}<div class="hint">${l.interest_type} · ${l.installments}× ${l.frequency}</div></td><td data-l="Principal" class="n">${tzs(l.principal)}</td><td data-l="Balance" class="n">${['active', 'defaulted', 'paid'].includes(l.status) ? tzs(l.balance) : '—'}</td><td data-l="Next due">${l.next_due ? fmtD(l.next_due) + (l.days_late ? ` <span class="pill bad">${l.days_late}d late</span>` : '') : '—'}</td><td data-l="Status">${pill(l.status)}${l.source === 'online' ? ' <span class="pill info">online</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No loans.</div>');
  const payTable = (rows, actions) => (rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Receipt</th><th>Date</th><th>Borrower / loan</th><th>Channel</th><th class="n">Amount</th><th>Status</th>${actions ? '<th></th>' : ''}</tr></thead><tbody>${rows.map((p) => `<tr><td data-l="Receipt">${esc(p.receipt_no)}${p.recorded_by_name ? `<div class="hint">by ${esc(p.recorded_by_name)}</div>` : ''}</td><td data-l="Date">${fmtD(p.paid_on)}</td><td data-l="Loan">${esc(p.full_name || '')} ${esc(p.loan_no || '')}</td><td data-l="Channel">${esc(p.channel)}${p.ref ? `<div class="hint">${esc(p.ref)}</div>` : ''}</td><td data-l="Amount" class="n">${tzs(p.amount)}</td><td data-l="Status">${pill(p.status)}${p.reversal_reason ? `<div class="hint">${esc(p.reversal_reason)}</div>` : ''}</td>${actions ? `<td>${actions(p)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<div class="empty">No payments.</div>');

  // ---------------------------------------------------------------- loans
  function loanForm(b) {
    const ps = META.products.filter((p) => p.active);
    modal(`<div class="hd"><div><h2 style="margin:0">New loan application</h2><div class="hint">${esc(b.full_name)} · ${esc(b.acct_no)}</div></div><button class="btn sm" data-close>Close</button></div>
      <div class="form"><div><label for="lf-p">Loan type</label><select id="lf-p">${ps.map((p) => `<option value="${p.id}">${esc(p.name)} (${p.rate_pct}%/month)</option>`).join('')}</select></div>
      <div><label for="lf-i">Interest type</label><select id="lf-i"><option value="flat">Flat</option><option value="reducing">Reducing balance</option></select></div>
      <div><label for="lf-a">Amount (TZS)</label><input id="lf-a" inputmode="numeric"></div><div><label for="lf-u">Purpose</label><input id="lf-u"></div><div class="full" id="lf-q"></div></div>
      <p class="note warn" id="lf-m" hidden></p><div class="acts"><button class="btn p" id="lf-go">Create application</button></div>`);
    const setI = () => { const p = ps.find((x) => String(x.id) === $('#lf-p').value); if (p) $('#lf-i').value = p.interest_type; };
    const q = async () => { const amt = $('#lf-a').value.replace(/\D/g, ''); if (!amt) return; try { const r = await api('GET', `/api/office/quote?product_id=${$('#lf-p').value}&amount=${amt}&interest_type=${$('#lf-i').value}`); const flat = await api('GET', `/api/office/quote?product_id=${$('#lf-p').value}&amount=${amt}&interest_type=flat`), red = await api('GET', `/api/office/quote?product_id=${$('#lf-p').value}&amount=${amt}&interest_type=reducing`);
      $('#lf-q').innerHTML = `<div class="note">Each repayment <b>${tzs(r.per_installment)}</b> · total ${tzs(r.total_repay)} · interest ${tzs(r.total_interest)} · fee ${tzs(r.fee)} (borrower receives ${tzs(r.received)})<br><span class="hint">Flat: interest ${tzs(flat.total_interest)} · Reducing: interest ${tzs(red.total_interest)}</span></div>`; } catch (e) { $('#lf-q').textContent = e.message; } };
    setI(); let t; $('#lf-a').oninput = () => { clearTimeout(t); t = setTimeout(q, 300); }; $('#lf-p').onchange = () => { setI(); q(); }; $('#lf-i').onchange = q;
    $('#lf-go').onclick = async () => { try { const r = await api('POST', '/api/office/loans', { borrower_id: b.id, product_id: $('#lf-p').value, interest_type: $('#lf-i').value, amount: $('#lf-a').value.replace(/\D/g, ''), purpose: $('#lf-u').value }); closeModal(); toast('Application ' + r.loan_no + ' created'); go('loans', r.id); } catch (e) { $('#lf-m').textContent = e.message; $('#lf-m').hidden = false; } };
  }
  VIEWS.loans = async (v, id) => {
    if (id) return loanDetail(v, id);
    const st = sessionStorage.getItem('kw_lstat') || (can('loans.approve') ? 'pending' : '');
    const rows = await api('GET', '/api/office/loans' + (st ? '?status=' + st : ''));
    v.innerHTML = `<h1>Loans</h1><div class="acts" style="margin:0 0 12px"><select id="l-st" style="max-width:260px">${[['', 'All'], ['pending', 'Waiting for decision'], ['approved', 'Approved – to pay out'], ['active', 'Active'], ['defaulted', 'In default'], ['paid', 'Paid'], ['rejected', 'Rejected']].map(([k, l]) => `<option value="${k}" ${st === k ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="hint">To create an application, open the borrower.</span></div>${loanTable(rows)}`;
    $('#l-st').onchange = () => { sessionStorage.setItem('kw_lstat', $('#l-st').value); showView(); };
    bindGo(v);
  };
  async function loanDetail(v, id) {
    const d = await api('GET', '/api/office/loans/' + id), l = d.loan, b = d.borrower;
    v.innerHTML = `<p><a href="#/loans">← Loans</a></p><h1>${esc(l.loan_no)} ${pill(l.status)}</h1><p class="sub"><a href="#/borrowers/${b.id}">${esc(b.full_name)}</a> · ${esc(b.acct_no)} · ${esc(l.product_name || '')} · ${l.source === 'online' ? 'applied online by the customer' : 'applied by ' + esc(l.applied_by_name)}</p>
      <div class="kpis"><div class="kpi"><div class="l">Principal</div><div class="v">${tzs(l.principal)}</div><div class="hint">${l.rate_pct}%/month ${l.interest_type} · ${l.installments}× ${l.frequency}</div></div>
      ${['active', 'defaulted', 'paid'].includes(l.status) ? `<div class="kpi"><div class="l">Balance</div><div class="v">${tzs(l.balance)}</div><div class="hint">paid ${tzs(l.paid)} of ${tzs(l.total_due)}</div></div><div class="kpi ${l.arrears ? 'hot' : ''}"><div class="l">Arrears</div><div class="v">${tzs(l.arrears)}</div><div class="hint">${l.days_late} days late</div></div><div class="kpi"><div class="l">Next payment</div><div class="v">${l.next_due ? tzs(l.next_amount) : '—'}</div><div class="hint">${fmtD(l.next_due)}</div></div>` : ''}
      ${d.quote ? `<div class="kpi"><div class="l">Each repayment</div><div class="v">${tzs(d.quote.per_installment)}</div><div class="hint">total ${tzs(d.quote.total_repay)} · fee ${tzs(d.quote.fee)}</div></div>` : ''}</div>
      ${l.topup_of ? `<p class="note">Top-up of <a href="#/loans/${l.topup_of}">${esc(l.topup_of_no)}</a>. ${l.status === 'pending' || l.status === 'approved' ? 'At pay-out the old loan is cleared first and the borrower receives the rest.' : ''}</p>` : ''}
      ${l.settlement ? `<p class="note ok">Closed by top-up <a href="#/loans/${l.settlement.by_loan_id}">${esc(l.settlement.by_loan_no)}</a> on ${fmtD(l.settlement.paid_on)}: ${tzs(l.settlement.amount)} cleared${l.settlement.waived ? `, ${tzs(l.settlement.waived)} future interest waived` : ''}.</p>` : ''}
      ${l.topup_pending ? `<p class="note">Top-up application <a href="#/loans/${l.topup_pending.id}">${esc(l.topup_pending.loan_no)}</a> is ${esc(l.topup_pending.status)}.</p>` : ''}
      ${l.purpose ? `<p>Purpose: ${esc(l.purpose)}</p>` : ''}${l.decision_note ? `<p class="note">Decision note: ${esc(l.decision_note)} (${esc(l.decided_by_name)})</p>` : ''}
      ${l.status === 'pending' && !b.kyc_verified_at ? `<p class="note warn">The borrower's documents are not verified yet. <a href="#/borrowers/${b.id}">Verify them first</a>.</p>` : ''}
      <div class="acts" style="margin:0 0 14px">${l.status === 'pending' && can('loans.approve') ? '<button class="btn p" id="ld-ok">Approve</button><button class="btn d" id="ld-no">Reject</button>' : ''}
        ${l.status === 'approved' && can('loans.disburse') ? '<button class="btn p" id="ld-pay">Pay out</button>' : ''}
        ${['active', 'defaulted'].includes(l.status) && can('payments.record') ? '<button class="btn p" id="ld-rec">Record payment</button>' : ''}
        ${['active', 'defaulted'].includes(l.status) && l.days_late && can('penalties.charge') ? '<button class="btn" id="ld-pen">Charge late penalty</button>' : ''}
        ${l.status === 'active' && l.days_late > 30 && can('loans.approve') ? '<button class="btn d" id="ld-def">Mark as default</button>' : ''}
        ${['active', 'defaulted'].includes(l.status) && can('loans.topup') && !l.topup_pending ? '<button class="btn" id="ld-top">Top-up</button>' : ''}
        ${['active', 'defaulted'].includes(l.status) && canAny('crm.use', 'payments.record') ? '<button class="btn" id="ld-ct">Log contact</button><button class="btn" id="ld-pp">Promise to pay</button>' : ''}
        ${l.status === 'defaulted' && U().is_ceo ? '<button class="btn d" id="ld-wo">Write off</button>' : ''}</div>
      ${d.schedule.length ? `<div class="panel"><h2>Repayment schedule</h2><div class="scroll"><table><thead><tr><th>#</th><th>Due</th><th class="n">Principal</th><th class="n">Interest</th><th class="n">Total</th><th class="n">Paid</th></tr></thead><tbody>${d.schedule.map((i) => `<tr><td>${i.n}</td><td>${fmtD(i.due_date)}</td><td class="n">${tzs(i.principal)}</td><td class="n">${tzs(i.interest)}</td><td class="n">${tzs(i.total)}</td><td class="n">${i.paid >= i.total ? '✓' : tzs(i.paid)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      ${d.penalties.length ? `<div class="panel"><h2>Penalties</h2>${d.penalties.map((p) => `<p>${fmtT(p.at)} · ${tzs(p.amount)} · ${esc(p.reason)}</p>`).join('')}</div>` : ''}
      <div class="panel"><h2>Payments</h2>${payTable(d.payments)}</div>`;
    const act = async (url, body, msg) => { try { await api('POST', url, body); toast(msg); showView(); } catch (e) { toast(e.message); } };
    if ($('#ld-ok')) $('#ld-ok').onclick = () => act(`/api/office/loans/${l.id}/decide`, { approve: true, note: '' }, 'Approved');
    if ($('#ld-no')) $('#ld-no').onclick = () => { const n = prompt('Reason for rejecting (shown to the customer)'); if (n) act(`/api/office/loans/${l.id}/decide`, { approve: false, note: n }, 'Rejected'); };
    if ($('#ld-pay')) $('#ld-pay').onclick = () => { modal(`<div class="hd"><h2 style="margin:0">Pay out ${esc(l.loan_no)}</h2><button class="btn sm" data-close>Close</button></div><p>Principal ${tzs(l.principal)}, fee ${tzs(d.quote?.fee || 0)}: ${l.topup_of ? `the old loan ${esc(l.topup_of_no)} is cleared first; the borrower receives the rest of <b>${tzs(d.quote?.received || l.principal)}</b>.` : `the borrower receives <b>${tzs(d.quote?.received || l.principal)}</b>.`}</p>
      <div class="form"><div><label for="po-c">Paid out by</label><select id="po-c"><option value="mobile">Mobile money</option><option value="bank">Bank</option><option value="cash">Cash</option></select></div><div><label for="po-s">Start date (first payment one period later)</label><input id="po-s" type="date" value="${new Date().toISOString().slice(0, 10)}"></div></div><div class="acts"><button class="btn p" id="po-go">Confirm pay-out</button></div>`, { small: true });
      $('#po-go').onclick = async () => { try { const r = await api('POST', `/api/office/loans/${l.id}/disburse`, { channel: $('#po-c').value, start: $('#po-s').value }); closeModal(); toast(r.settled ? `Paid out: old loan cleared ${tzs(r.settled)}, give the borrower ${tzs(r.cash_to_borrower)}` : `Paid out: give the borrower ${tzs(r.cash_to_borrower)}`); showView(); } catch (e) { toast(e.message); } }; };
    if ($('#ld-rec')) $('#ld-rec').onclick = () => payForm(l);
    if ($('#ld-pen')) $('#ld-pen').onclick = () => { const a = prompt(`Penalty amount (TZS). Suggested: ${Math.round(l.arrears * l.penalty_pct / 100)}`, String(Math.round(l.arrears * l.penalty_pct / 100))); if (a) act(`/api/office/loans/${l.id}/penalty`, { amount: a.replace(/\D/g, '') }, 'Penalty charged'); };
    if ($('#ld-def')) $('#ld-def').onclick = () => { if (confirm('Mark this loan as in default?')) act(`/api/office/loans/${l.id}/status`, { status: 'defaulted' }, 'Marked as default'); };
    if ($('#ld-top')) $('#ld-top').onclick = () => topupForm(l);
    const ct = { borrower_id: b.id, loan_id: l.id, name: `${b.full_name} · ${l.loan_no}` };
    if ($('#ld-ct')) $('#ld-ct').onclick = () => contactForm(ct);
    if ($('#ld-pp')) $('#ld-pp').onclick = () => contactForm(ct, { promise: true });
    if ($('#ld-wo')) $('#ld-wo').onclick = () => { const n = prompt('Write off this loan? The unpaid principal becomes a loss in Profit & loss. Reason:'); if (n) act(`/api/office/loans/${l.id}/status`, { status: 'written_off', note: n }, 'Written off'); };
  }

  // ---------------------------------------------------------------- repayments
  function payForm(loan) {
    modal(`<div class="hd"><div><h2 style="margin:0">Record payment</h2><div class="hint">${esc(loan.loan_no)} · balance ${tzs(loan.balance)}${loan.next_amount ? ' · next ' + tzs(loan.next_amount) : ''}</div></div><button class="btn sm" data-close>Close</button></div>
      <div class="form"><div><label for="pf-a">Amount received (TZS)</label><input id="pf-a" inputmode="numeric" value="${loan.next_amount || ''}"></div><div><label for="pf-c">Channel</label><select id="pf-c"><option value="cash">Cash</option><option value="mobile">Mobile money</option><option value="bank">Bank</option></select></div>
      <div><label for="pf-r">Transaction reference (mobile money / bank)</label><input id="pf-r"></div><div><label for="pf-d">Date paid</label><input id="pf-d" type="date" value="${new Date().toISOString().slice(0, 10)}"></div>
      <label class="chk full"><input type="checkbox" id="pf-g" ${U().role === 'collector' ? 'checked' : ''}> <span>Attach my GPS location (cash collected in the field)</span></label></div>
      <p class="note warn" id="pf-m" hidden></p><div class="acts"><button class="btn p" id="pf-go">Save payment</button></div>`, { small: true });
    $('#pf-go').onclick = async () => { try { $('#pf-go').disabled = true; const g = $('#pf-g').checked ? await gps() : {}; const r = await api('POST', '/api/office/payments', { loan_id: loan.id, amount: $('#pf-a').value.replace(/\D/g, ''), channel: $('#pf-c').value, ref: $('#pf-r').value, paid_on: $('#pf-d').value, ...g }); closeModal(); toast(`Receipt ${r.receipt_no} · new balance ${tzs(r.balance)}`); showView(); } catch (e) { $('#pf-go').disabled = false; $('#pf-m').textContent = e.message; $('#pf-m').hidden = false; } };
  }
  VIEWS.repayments = async (v) => {
    const [rows, claims] = await Promise.all([api('GET', '/api/office/payments'), can('payments.record') ? api('GET', '/api/office/payment-claims') : []]);
    const pendingRev = rows.filter((p) => p.status === 'reversal_requested');
    const claimPanel = claims.length ? `<div class="panel" style="border-color:var(--warn)"><h2>Lipa Namba payments to confirm (${claims.length})</h2><p class="hint" style="margin-top:-6px">Customers paid with Lipa Namba and sent the transaction ID. Find each one on the mobile money statement before confirming.</p>
      <div class="scroll"><table class="stack"><thead><tr><th>Customer</th><th>Loan</th><th>Network</th><th>Transaction ID</th><th>Paid on</th><th class="n">Amount</th><th></th></tr></thead><tbody>${claims.map((c) => `<tr><td data-l="Customer">${esc(c.full_name)}<div class="hint">${esc(c.acct_no)} · ${esc(fmtPh(c.payer_phone || c.phone))}</div></td><td data-l="Loan">${esc(c.loan_no)}<div class="hint">balance ${tzs(c.balance)}</div></td><td data-l="Network">${esc(c.provider)}</td><td data-l="Transaction ID"><code>${esc(c.ref)}</code></td><td data-l="Paid on">${fmtD(c.paid_on)}</td><td class="n" data-l="Amount">${tzs(c.amount)}</td>
        <td><div class="acts" style="margin:0"><button class="btn sm p" data-cc="${c.id}" data-amt="${c.amount}">Confirm</button><button class="btn sm d" data-cr="${c.id}">Not found</button></div></td></tr>`).join('')}</tbody></table></div></div>` : '';
    v.innerHTML = `<h1>Repayments</h1>${claimPanel}${can('payments.record') ? `<div class="panel"><h2>Record a payment</h2><div class="acts" style="margin:0"><input id="r-q" placeholder="Account number (KUW-…) or borrower phone" style="max-width:420px"><button class="btn" id="r-find">Find</button></div><div id="r-res"></div></div>` : ''}
      ${can('payments.reverse') && pendingRev.length ? `<div class="panel" style="border-color:var(--warn)"><h2>Reversals waiting for your decision (${pendingRev.length})</h2>${payTable(pendingRev, (p) => `<button class="btn sm p" data-rv="${p.id}" data-ok="1">Reverse</button> <button class="btn sm" data-rv="${p.id}" data-ok="0">Keep</button>`)}</div>` : ''}
      <div class="panel"><h2>Recent payments</h2>${payTable(rows, (p) => (p.status === 'posted' ? `<button class="btn sm" data-req="${p.id}">Request reversal</button>` : ''))}</div>`;
    if ($('#r-find')) { const find = async () => { const res = await api('GET', '/api/office/lookup?q=' + encodeURIComponent($('#r-q').value));
      $('#r-res').innerHTML = res.length ? res.map((b) => `<div class="note"><b>${esc(b.full_name)}</b> · ${esc(b.acct_no)} · ${esc(b.phone)}<div class="acts">${b.loans.length ? b.loans.map((l) => `<button class="btn p sm" data-pay='${esc(JSON.stringify(l))}'>${esc(l.loan_no)} · balance ${tzs(l.balance)}${l.arrears ? ' · arrears ' + tzs(l.arrears) : ''}</button>`).join('') : '<span class="hint">No active loan</span>'}</div></div>`).join('') : '<p class="hint">Nothing found. Use the full account number or the phone number.</p>';
      $$('[data-pay]').forEach((x) => (x.onclick = () => payForm(JSON.parse(x.dataset.pay)))); };
      $('#r-find').onclick = find; $('#r-q').onkeydown = (e) => { if (e.key === 'Enter') find(); }; }
    $$('[data-cc]', v).forEach((x) => (x.onclick = async () => {
      const amt = prompt('Amount on the mobile money statement (TZS):', x.dataset.amt); if (amt === null) return;
      try { const r = await api('POST', '/api/office/payment-claims/' + x.dataset.cc, { confirm: true, amount: amt.replace(/\D/g, '') }); toast(`Recorded ${r.receipt_no} · new balance ${tzs(r.balance)}`); showView(); } catch (e) { toast(e.message); }
    }));
    $$('[data-cr]', v).forEach((x) => (x.onclick = async () => {
      const why = prompt('Why can it not be confirmed? The customer will see this.', 'Not found on the mobile money statement'); if (!why) return;
      try { await api('POST', '/api/office/payment-claims/' + x.dataset.cr, { confirm: false, note: why }); toast('Marked as not found'); showView(); } catch (e) { toast(e.message); }
    }));
    $$('[data-req]', v).forEach((x) => (x.onclick = async () => { const why = prompt('Why should this payment be reversed? A second person must approve.'); if (!why) return; try { await api('POST', `/api/office/payments/${x.dataset.req}/reverse-request`, { reason: why }); toast('Reversal requested'); showView(); } catch (e) { toast(e.message); } }));
    $$('[data-rv]', v).forEach((x) => (x.onclick = async () => { try { await api('POST', `/api/office/payments/${x.dataset.rv}/reverse-decide`, { approve: x.dataset.ok === '1' }); toast('Done'); showView(); } catch (e) { toast(e.message); } }));
  };

  // ---------------------------------------------------------------- online customers
  VIEWS.online = async (v) => {
    const rows = await api('GET', '/api/office/online');
    v.innerHTML = `<h1>Online customers</h1><p class="sub">People registering themselves on the website. Accounts open automatically when every requirement is met; verify their NIDA before approving a loan.</p>
      ${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Name</th><th>Login</th><th>Status</th><th>Account</th><th>Updated</th></tr></thead><tbody>${rows.map((r) => `<tr ${r.borrower_id ? `class="click" data-go="borrowers/${r.borrower_id}"` : ''}><td data-l="Name">${esc(r.name || '—')}</td><td data-l="Login">${esc(fmtPh(r.phone) || r.email || '')}</td><td data-l="Status">${r.status === 'completed' ? '<span class="pill ok">Account open</span>' : `<span class="pill wait">Filling in</span><div class="hint">${r.missing.length} missing: ${esc(r.missing.slice(0, 3).join('; '))}</div>`}</td><td data-l="Account">${esc(r.acct_no || '—')}</td><td data-l="Updated">${fmtT(r.updated_at)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No online registrations yet.</div>'}`;
    bindGo(v);
  };

  // ---------------------------------------------------------------- reports
  VIEWS.reports = async (v) => {
    const r = await api('GET', '/api/office/reports/collections');
    v.innerHTML = `<h1>Reports</h1><div class="panel"><h2>Collections ${fmtD(r.from)} – ${fmtD(r.to)}</h2><div class="grid"><div><h3>By channel</h3><table>${r.by_channel.map((x) => `<tr><td>${esc(x.channel)}</td><td class="n">${x.n}</td><td class="n">${tzs(x.total)}</td></tr>`).join('') || '<tr><td>No payments</td></tr>'}</table></div><div><h3>By staff member</h3><table>${r.by_staff.map((x) => `<tr><td>${esc(x.full_name || '—')}</td><td class="n">${x.n}</td><td class="n">${tzs(x.total)}</td></tr>`).join('') || '<tr><td>No payments</td></tr>'}</table></div></div></div>
      ${can('data.export') ? '<div class="panel"><h2>Export</h2><p>Download all business data as a JSON file (passwords and secrets are never included).</p><a class="btn" href="/api/office/export">Download export</a></div>' : ''}`;
  };

  // ---------------------------------------------------------------- staff & approvals
  VIEWS.staff = async (v) => {
    const rows = await api('GET', '/api/office/staff');
    const waiting = rows.filter((u) => u.status === 'pending');
    v.innerHTML = `<h1>Staff & approvals</h1>
      <div class="panel"><h2>Waiting for approval (${waiting.length})</h2>${waiting.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Name</th><th>Login</th><th>Asks for</th><th>Onboarding</th><th></th></tr></thead><tbody>${waiting.map((u) => `<tr><td data-l="Name">${esc(u.full_name)}${u.admin_request ? ' <span class="pill info">asks for admin rights</span>' : ''}</td><td data-l="Login">${esc(u.email || fmtPh(u.phone))}</td><td data-l="Asks for">${esc(ROLE_NAMES[u.role_requested] || u.role_requested || '')}</td><td data-l="Onboarding">${u.onboarding.complete ? '<span class="pill ok">Complete</span>' : `<span class="pill wait">${u.onboarding.missing.length} missing</span><div class="hint">${esc(u.onboarding.missing.slice(0, 3).join(' · '))}</div>`}</td><td><button class="btn sm p" data-acc="${u.id}" ${u.onboarding.complete ? '' : 'disabled title="Finish onboarding first"'}>Approve</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nobody is waiting.</div>'}</div>
      <div class="panel"><h2>Everyone</h2><div class="scroll"><table class="stack"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Second step</th><th>Last sign-in</th><th></th></tr></thead><tbody>${rows.map((u) => `<tr><td data-l="Name">${esc(u.full_name)}<div class="hint">${esc(u.email || fmtPh(u.phone) || '')}</div></td><td data-l="Role">${esc(roleName(u))}${u.extra_perms.length ? `<div class="hint">+ ${esc(u.extra_perms.join(', '))}</div>` : ''}</td><td data-l="Status">${pill(u.status)}</td><td data-l="Second step">${u.totp_enabled ? 'app' : 'code'}${u.failed_7d ? ` <span class="pill bad">${u.failed_7d} failed</span>` : ''}</td><td data-l="Last sign-in">${u.last_event ? fmtT(u.last_event.at) + `<div class="hint">${esc(u.last_event.device || '')}</div>` : 'Never'}</td><td style="white-space:nowrap">${u.is_ceo || u.id === U().id ? '' : `<button class="btn sm" data-acc="${u.id}">Access</button> <button class="btn sm" data-mfa="${u.id}">Reset authenticator</button>`}</td></tr>`).join('')}</tbody></table></div></div>`;
    $$('[data-acc]', v).forEach((b) => (b.onclick = () => accessForm(rows.find((u) => u.id === Number(b.dataset.acc)))));
    $$('[data-mfa]', v).forEach((b) => (b.onclick = async () => { if (!confirm('Reset this person\'s two-step sign-in? Confirm their identity first.')) return; try { await api('POST', `/api/office/staff/${b.dataset.mfa}/reset-mfa`, {}); toast('Reset: they set it up again at next sign-in'); } catch (e) { toast(e.message); } }));
  };
  function accessForm(u) {
    const extras = new Set(u.extra_perms || []), roleKey = u.role || u.role_requested || 'loan_officer';
    modal(`<div class="hd"><div><h2 style="margin:0">${esc(u.full_name)}</h2><div class="hint">${esc(u.email || fmtPh(u.phone))}</div></div><button class="btn sm" data-close>Close</button></div>
      ${u.admin_request ? '<p class="note">This person asked for <b>administrator rights</b>. Tick "Manage staff" below only if you agree.</p>' : ''}
      ${u.status !== 'active' && !u.onboarding.complete ? `<div class="note warn"><b>Onboarding not complete</b>, so this person cannot be activated yet:<ul class="tips">${u.onboarding.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul><a href="#/onboarding">Open Staff onboarding →</a></div>` : ''}
      <div class="form"><div><label for="ac-r">Main role</label><select id="ac-r">${META.roles.map((r) => `<option value="${r.key}" ${r.key === roleKey ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
      <div><label for="ac-s">Status</label><select id="ac-s">${['active', 'pending', 'inactive'].map((s) => `<option ${(u.status === 'pending' && u.onboarding.complete ? 'active' : u.status) === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div>
      <h3>Also works as</h3><p class="hint" style="margin-top:-4px">Tick every other role this person does. They get everything each ticked role allows.</p>
      <div class="one" id="ac-more">${META.roles.map((r) => `<label class="chk" data-role-row="${r.key}"><input type="checkbox" data-ro="${r.key}" ${(u.roles || []).includes(r.key) && r.key !== roleKey ? 'checked' : ''}> <span>${esc(r.name)}</span></label>`).join('')}</div>
      <h3>Extra permissions</h3><div class="one">${META.perms.map(([p, d]) => { const ceoOnly = META.ceo_only.includes(p); return `<label class="chk"><input type="checkbox" data-xp="${p}" ${extras.has(p) ? 'checked' : ''} ${ceoOnly && !U().is_ceo ? 'disabled' : ''}> <span>${esc(d)}</span></label>`; }).join('')}</div>
      <p class="note warn" id="ac-m" hidden></p><div class="acts"><button class="btn p" id="ac-go">Save</button></div>`);
    const syncMain = () => $$('[data-role-row]').forEach((row) => { const main = row.dataset.roleRow === $('#ac-r').value; row.hidden = main; if (main) row.querySelector('input').checked = false; });
    $('#ac-r').onchange = syncMain; syncMain();
    $('#ac-go').onclick = async () => { try { await api('POST', `/api/office/staff/${u.id}/access`, { roles: [$('#ac-r').value, ...$$('[data-ro]').filter((x) => x.checked).map((x) => x.dataset.ro)], status: $('#ac-s').value, extra_perms: $$('[data-xp]').filter((x) => x.checked).map((x) => x.dataset.xp) }); closeModal(); toast('Saved'); showView(); } catch (e) { $('#ac-m').textContent = e.message; $('#ac-m').hidden = false; } };
  }

  // ---------------------------------------------------------------- staff onboarding (HR)
  VIEWS.onboarding = async (v) => {
    const [rows, logins] = await Promise.all([api('GET', '/api/office/employees'), api('GET', '/api/office/staff-logins')]);
    v.innerHTML = `<h1>Staff onboarding</h1><p class="sub">Every staff member's particulars, documents and checks. A login can only be activated when its record is complete.</p><div class="acts" style="margin:0 0 12px"><button class="btn p" id="e-new">+ New employee record</button></div>
      ${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>No.</th><th>Name</th><th>Position</th><th>Login</th><th>Checks</th><th>Status</th></tr></thead><tbody>${rows.map((e) => `<tr class="click" data-emp="${e.id}"><td data-l="No.">${esc(e.emp_no)}</td><td data-l="Name">${esc(e.full_name)}</td><td data-l="Position">${esc(e.position || '')}</td><td data-l="Login">${e.login ? esc(e.login.full_name) + ' ' + pill(e.login.status) : '<span class="hint">not linked</span>'}</td><td data-l="Checks">${Object.keys(e.checks).length}/${META.check_count} · ${e.documents.length} docs</td><td data-l="Status">${pill(e.status)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No employee records yet.</div>'}`;
    $('#e-new').onclick = () => empForm(null, logins);
    $$('[data-emp]', v).forEach((tr) => (tr.onclick = () => empForm(rows.find((e) => e.id === Number(tr.dataset.emp)), logins)));
  };
  function empForm(e, logins) {
    const checks = e?.checks || {};
    modal(`<div class="hd"><div><h2 style="margin:0">${e ? esc(e.emp_no) + ' · ' + esc(e.full_name) : 'New employee record'}</h2></div><button class="btn sm" data-close>Close</button></div>
      <div class="form"><div class="full"><label for="ef-n">Full name</label><input id="ef-n" value="${esc(e?.full_name || '')}"></div>
      <div><label for="ef-it">ID type</label><select id="ef-it"><option ${e?.id_type === 'NIDA' ? 'selected' : ''}>NIDA</option><option ${e?.id_type === 'Passport' ? 'selected' : ''}>Passport</option></select></div><div><label for="ef-id">NIDA (20 digits) or passport number</label><input id="ef-id" value="${esc(e?.id_number || '')}"></div>
      <div><label for="ef-tin">TIN (9 digits)</label><input id="ef-tin" inputmode="numeric" value="${esc(e?.tin || '')}"></div><div><label for="ef-p">Phone</label><input id="ef-p" inputmode="tel" value="${esc(e?.phone || '')}"></div>
      <div><label for="ef-e">E-mail</label><input id="ef-e" value="${esc(e?.email || '')}"></div><div><label for="ef-pos">Position</label><input id="ef-pos" value="${esc(e?.position || '')}"></div>
      <div><label for="ef-sd">Start date</label><input id="ef-sd" type="date" value="${esc(e?.start_date || '')}"></div>
      ${e ? `<div><label for="ef-st">Status</label><select id="ef-st">${['onboarding', 'active', 'suspended', 'exited'].map((s) => `<option ${e.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="full"><label for="ef-u">Linked staff login</label><select id="ef-u"><option value="">— not linked —</option>${logins.map((l) => `<option value="${l.id}" ${e.user_id === l.id ? 'selected' : ''}>${esc(l.full_name)} · ${esc(l.email || fmtPh(l.phone))} (${l.status})</option>`).join('')}</select></div>` : ''}</div>
      ${e ? `<h3>Consent</h3><label class="chk"><input type="checkbox" id="ef-c" ${e.consent ? 'checked' : ''}> <span>The employee signed consent for storing their personal data and fingerprints (Personal Data Protection Act 2022).</span></label>
      <h3>Checklist</h3><div class="one">${Object.entries(META.check_names).map(([k, l]) => `<label class="chk"><input type="checkbox" data-ck="${k}" ${checks[k] ? 'checked' : ''}> <span>${esc(l)}${checks[k]?.at ? ` <span class="hint">(${fmtD(new Date(checks[k].at).toISOString().slice(0, 10))})</span>` : ''}</span></label>`).join('')}</div>
      <h3>Documents</h3><div class="acts">${e.documents.map((d) => `<a class="btn sm" href="/api/office/files/${d.id}" target="_blank" rel="noopener">${esc(META.doc_types[d.doc_type] || d.doc_type)}</a>`).join('') || '<span class="hint">None yet</span>'}</div>
      <div class="form" style="margin-top:8px"><div><label for="ef-dt">Add document</label><select id="ef-dt">${Object.entries(META.doc_types).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div><div style="align-self:end"><input id="ef-df" type="file" accept="image/*,application/pdf"></div></div>
      <p class="hint">Fingerprint card: scan the signed 10-print card. A web page cannot read a fingerprint reader directly; use a scanner or phone camera.</p>` : '<p class="hint">Save first, then add the consent, checklist, documents and the login link.</p>'}
      <p class="note warn" id="ef-m" hidden></p><div class="acts"><button class="btn p" id="ef-go">Save</button></div>`);
    const body = () => ({ full_name: $('#ef-n').value, id_type: $('#ef-it').value, id_number: $('#ef-id').value, tin: $('#ef-tin').value, phone: $('#ef-p').value, email: $('#ef-e').value, position: $('#ef-pos').value, start_date: $('#ef-sd').value,
      ...(e ? { status: $('#ef-st').value, user_id: $('#ef-u').value || null, consent: $('#ef-c').checked, checks: Object.fromEntries($$('[data-ck]').filter((x) => x.checked).map((x) => [x.dataset.ck, true])) } : {}) });
    const err = (t) => { $('#ef-m').textContent = t; $('#ef-m').hidden = false; };
    $('#ef-go').onclick = async () => { try { if (e) await api('PUT', '/api/office/employees/' + e.id, body()); else { const r = await api('POST', '/api/office/employees', body()); toast('Created ' + r.emp_no); } closeModal(); showView(); } catch (x) { err(x.message); } };
    if (e) $('#ef-df').onchange = async (ev) => { const f = ev.target.files[0]; if (!f) return; try { await api('PUT', '/api/office/employees/' + e.id, body()); const fd = new FormData(); fd.set('doc_type', $('#ef-dt').value); fd.set('file', f); await api('POST', `/api/office/employees/${e.id}/documents`, fd); toast('Uploaded'); closeModal(); showView(); } catch (x) { err(x.message); } };
  }

  // ---------------------------------------------------------------- sign-in log
  VIEWS.security = async (v) => {
    const rows = await api('GET', '/api/office/access-log');
    const NAMES = { signin: 'Signed in', mfa_verified: 'Confirmed with a code', mfa_enrolled: 'Set up authenticator', mfa_failed: 'Wrong authenticator code', password_failed: 'Wrong password', signout: 'Signed out', signout_all: 'Signed out on all devices', idle_timeout: 'Signed out (no activity)', password_reset: 'Password reset', customer_signup: 'New customer account' };
    v.innerHTML = `<h1>Sign-in log</h1><p class="sub">Every sign-in, wrong code and sign-out. This log cannot be edited or deleted.</p><div class="scroll"><table class="stack"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Device</th><th>IP</th></tr></thead><tbody>${rows.map((e) => `<tr><td data-l="When">${fmtT(e.at)}</td><td data-l="Who">${esc(e.full_name || '—')}</td><td data-l="What">${/failed/.test(e.event) ? '<span class="pill bad">!</span> ' : ''}${esc(NAMES[e.event] || e.event)}${e.detail ? `<div class="hint">${esc(e.detail)}</div>` : ''}</td><td data-l="Device">${esc(e.device)}</td><td data-l="IP">${esc(e.ip)}</td></tr>`).join('')}</tbody></table></div>`;
  };

  // ---------------------------------------------------------------- settings
  // ---------------------------------------------------------------- website & app visitors
  VIEWS.visitors = async (v) => {
    const days = Number(sessionStorage.getItem('kw_vdays') || 30);
    const d = await api('GET', '/api/office/reports/visitors?days=' + days);
    const n = (x) => Number(x || 0).toLocaleString('en-US');
    const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
    const max = Math.max(1, ...d.series.map((x) => x.visitors));
    const bars = d.series.map((x) => `<div class="vb" title="${fmtD(x.day)}: ${x.visitors} visitors, ${x.visits} visits, ${x.installs} installs"><span class="vb-i" style="height:${x.installs ? Math.max(4, (x.installs / max) * 100) : 0}%"></span><span class="vb-v" style="height:${x.visitors ? Math.max(3, (x.visitors / max) * 100) : 0}%"></span></div>`).join('');
    const ticks = [d.series[0], d.series[Math.floor(d.series.length / 2)], d.series.at(-1)].map((x) => `<span>${fmtD(x.day)}</span>`).join('');
    const table = (rows, head, nameOf = (r) => esc(r.k)) => rows.length ? `<table class="stack"><thead><tr><th>${head}</th><th class="n">Visitors</th><th class="n">Visits</th></tr></thead><tbody>${rows.map((r) => `<tr><td data-l="${head}">${nameOf(r)}</td><td class="n" data-l="Visitors">${n(r.u)}</td><td class="n" data-l="Visits">${n(r.v)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No visits yet in this period.</div>';
    const SHARE = { whatsapp: 'WhatsApp', sms: 'SMS', email: 'E-mail', copy: 'Copied link', native: 'Phone share menu' };
    v.innerHTML = `<h1>Website & app</h1><p class="sub">How many people visit the website and how many install the Kuwezeshana app. Visitors are counted anonymously – no names, phone numbers or addresses are kept.</p>
      <div class="acts" style="margin-top:0"><div class="seg" id="vd">${[7, 30, 90, 365].map((x) => `<button type="button" data-d="${x}" class="${x === days ? 'on' : ''}">${x === 365 ? '12 months' : x + ' days'}</button>`).join('')}</div></div>
      <div class="kpis">
        <div class="kpi"><div class="l">Website visitors</div><div class="v">${n(d.visitors)}</div><small>${n(d.visits)} visits · ${n(d.new_visitors)} new</small></div>
        <div class="kpi"><div class="l">Today</div><div class="v">${n(d.today_visitors)}</div><small>${n(d.today_visits)} visits</small></div>
        <div class="kpi"><div class="l">App installs</div><div class="v">${n(d.installs)}</div><small>${n(d.installs_all_time)} since counting began</small></div>
        <div class="kpi"><div class="l">People using the app</div><div class="v">${n(d.app_users)}</div><small>${n(d.app_opens)} times opened</small></div>
        <div class="kpi"><div class="l">Tapped “Install app”</div><div class="v">${n(d.install_clickers)}</div><small>${n(d.clicked_then_installed)} of them installed (${pct(d.clicked_then_installed, d.install_clickers)})</small></div>
        <div class="kpi"><div class="l">Loan applications from the website</div><div class="v">${n(d.applications)}</div><small>in Follow-ups</small></div>
      </div>
      <div class="panel"><h2>Visitors per day</h2><div class="vlegend"><span><i class="lv"></i>Visitors</span><span><i class="li"></i>App installs</span></div>
        <div class="vchart" role="img" aria-label="Visitors and app installs per day">${bars}</div><div class="vticks">${ticks}</div>
        <p class="hint">Hover or tap a bar for the numbers of that day.</p></div>
      <div class="grid2">
        <div class="panel"><h2>Where visitors come from</h2>${table(d.sources, 'Source')}</div>
        <div class="panel"><h2>Phones and computers</h2>${table(d.devices, 'Device', (r) => esc({ phone: 'Phone', tablet: 'Tablet', computer: 'Computer' }[r.k] || r.k))}<h3>System</h3>${table(d.systems, 'System')}</div>
      </div>
      <div class="grid2">
        <div class="panel"><h2>Pages</h2>${table(d.pages, 'Page', (r) => esc(r.name))}<p class="hint">App download page (/app): ${n(d.app_page_visitors)} visitors. Staff portal: ${n(d.staff_visitors)} visitors (not counted as website visitors).</p></div>
        <div class="panel"><h2>App link shared</h2>${d.shares.length ? `<table class="stack"><thead><tr><th>How</th><th class="n">Times</th></tr></thead><tbody>${d.shares.map((r) => `<tr><td data-l="How">${esc(SHARE[r.k] || r.k)}</td><td class="n" data-l="Times">${n(r.v)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nobody has shared the app link yet.</div>'}
          <p class="hint">Share the link from <a href="#/adminportal">Admin portal → Share the app</a>.</p></div>
      </div>
      <p class="hint">How installs are counted: Android phones and computers report the install; iPhones and iPads are counted the first time the app is opened from the home screen. Someone who clears their browser or uses a second device is counted again. Counting began with this version (${esc(d.from)} – ${esc(d.to)} shown).</p>`;
    $$('#vd button', v).forEach((b) => (b.onclick = () => { sessionStorage.setItem('kw_vdays', b.dataset.d); VIEWS.visitors(v); }));
  };

  // ---------------------------------------------------------------- integrations: API keys, MCP, webhooks
  VIEWS.integrations = async (v) => {
    const d = await api('GET', '/api/office/integrations');
    const scopeName = Object.fromEntries(d.scopes), eventName = Object.fromEntries(d.events);
    const keyState = (k) => (k.revoked_at ? '<span class="pill bad">revoked</span>' : k.expires_at && k.expires_at < Date.now() ? '<span class="pill mute">expired</span>' : '<span class="pill ok">active</span>');
    const hookState = (w) => (w.last_status == null ? '<span class="pill mute">not used yet</span>' : w.last_status >= 200 && w.last_status < 300 ? `<span class="pill ok">${w.last_status} OK</span>` : `<span class="pill bad">${w.last_status || 'no answer'}</span>`);
    const mcpCfg = JSON.stringify({ mcpServers: { kuwezeshana: { type: 'http', url: d.mcp, headers: { Authorization: 'Bearer kw_live_YOUR_KEY' } } } }, null, 2);
    v.innerHTML = `<h1>Integrations (API)</h1><p class="sub">Connect KUWEZESHANA to other systems: mobile money and bank tools, accounting, spreadsheets, Zapier / Make / n8n, and AI assistants. Each connection uses its own key with only the permissions it needs.</p>
      <div class="panel"><h2>Addresses</h2><div class="one addr">
        <div><span>REST API</span><code>${esc(d.api)}</code></div>
        <div><span>API description (OpenAPI – for Postman, Zapier, Make, n8n, Power Automate)</span><a href="${esc(d.openapi)}" target="_blank" rel="noopener">${esc(d.openapi)}</a></div>
        <div><span>MCP server (for Claude, ChatGPT and other AI assistants)</span><code>${esc(d.mcp)}</code></div></div>
        <details><summary>Examples</summary>
          <h3>Record an M-Pesa repayment</h3><pre class="code">curl -X POST ${esc(d.api)}/payments \\
  -H "Authorization: Bearer kw_live_YOUR_KEY" -H "Content-Type: application/json" \\
  -d '{"loan_no":"LN-000045","amount":50000,"channel":"mpesa","reference":"QHX12ABC34"}'</pre>
          <h3>Connect an AI assistant (MCP client settings)</h3><pre class="code">${esc(mcpCfg)}</pre>
          <p class="hint">In Claude: Settings → Connectors → Add custom connector, address <code>${esc(d.mcp)}</code>, and send the key as the Authorization header where the client allows it.</p>
          <h3>Webhook signature</h3><p class="hint">Each webhook is a JSON POST. Check it with: <code>X-Kuwezeshana-Signature = "sha256=" + HMAC_SHA256(secret, X-Kuwezeshana-Timestamp + "." + body)</code>. Failed deliveries are retried up to 6 times.</p></details></div>
      <div class="panel"><h2>API keys</h2><div class="acts" style="margin-top:0"><button class="btn p" id="k-new">+ New API key</button></div>
        ${d.keys.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Name</th><th>Key</th><th>Permissions</th><th>Last used</th><th>Status</th><th></th></tr></thead><tbody>${d.keys.map((k) => `<tr><td data-l="Name">${esc(k.name)}<div class="hint">by ${esc(k.created_by_name || '')}, ${fmtD(k.created_at)}</div></td><td data-l="Key"><code>${esc(k.prefix)}…</code></td><td data-l="Permissions">${k.scopes.map((x) => `<span class="pill info" title="${esc(scopeName[x] || '')}">${esc(x)}</span>`).join(' ')}</td><td data-l="Last used">${k.last_used_at ? fmtT(k.last_used_at) : '—'}</td><td data-l="Status">${keyState(k)}</td><td>${k.revoked_at ? '' : `<button class="btn sm d" data-rk="${k.id}">Revoke</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No API keys yet.</div>'}</div>
      <div class="panel"><h2>Webhooks</h2><p class="hint" style="margin-top:-6px">KUWEZESHANA tells another system the moment something happens (for example: send an SMS receipt, update the accounting system, post to a team chat).</p><div class="acts" style="margin-top:0"><button class="btn p" id="w-new">+ New webhook</button></div>
        ${d.webhooks.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Address</th><th>Events</th><th>Last delivery</th><th></th></tr></thead><tbody>${d.webhooks.map((w) => `<tr><td data-l="Address" style="word-break:break-all">${esc(w.url)}</td><td data-l="Events">${w.events.map((e) => `<span class="pill info" title="${esc(eventName[e] || '')}">${esc(e)}</span>`).join(' ')}</td><td data-l="Last delivery">${hookState(w)}${w.last_at ? `<div class="hint">${fmtT(w.last_at)}</div>` : ''}</td><td><div class="acts" style="margin:0"><button class="btn sm" data-tw="${w.id}">Send test</button><button class="btn sm d" data-dw="${w.id}">Remove</button></div></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No webhooks yet.</div>'}</div>`;
    const showSecret = (title, secret, note) => modal(`<div class="hd"><h2 style="margin:0">${esc(title)}</h2><button class="btn sm" data-close>Done</button></div>
      <p class="note warn"><b>Copy it now.</b> For your safety it is shown only once. ${esc(note)}</p><pre class="code" id="sec-v" style="word-break:break-all;white-space:pre-wrap">${esc(secret)}</pre>
      <div class="acts"><button class="btn p" id="sec-c">Copy</button></div>`, { small: true });
    const bindCopy = (secret) => { $('#sec-c').onclick = async () => { try { await navigator.clipboard.writeText(secret); toast('Copied'); } catch { toast('Select the text and copy it'); } }; };
    $('#k-new').onclick = () => {
      modal(`<div class="hd"><h2 style="margin:0">New API key</h2><button class="btn sm" data-close>Close</button></div>
        <div class="one"><div><label for="k-n">Name (what will use it)</label><input id="k-n" maxlength="60" placeholder="e.g. M-Pesa connector, Accounting, Claude assistant"></div>
        <div><label>Permissions – tick only what this connection needs</label><div class="one">${d.scopes.map(([k, t]) => `<label class="chk"><input type="checkbox" data-sc="${k}"> <span><b>${esc(k)}</b> – ${esc(t)}</span></label>`).join('')}</div></div>
        <div><label for="k-d">Expires after</label><select id="k-d"><option value="0">Never (revoke it when no longer needed)</option><option value="30">30 days</option><option value="90">90 days</option><option value="365" selected>1 year</option></select></div>
        <p class="note warn" id="k-m" hidden></p><div class="acts"><button class="btn p" id="k-go">Create key</button></div></div>`);
      $('#k-go').onclick = async () => {
        try { const k = await api('POST', '/api/office/integrations/keys', { name: $('#k-n').value, scopes: $$('[data-sc]').filter((x) => x.checked).map((x) => x.dataset.sc), days: Number($('#k-d').value) });
          closeModal(); await VIEWS.integrations(v); showSecret('Your new API key', k.key, 'Store it in the other system\'s settings (as a secret). Anyone with this key can do what its permissions allow.'); bindCopy(k.key);
        } catch (e) { $('#k-m').textContent = e.message; $('#k-m').hidden = false; }
      };
    };
    $('#w-new').onclick = () => {
      modal(`<div class="hd"><h2 style="margin:0">New webhook</h2><button class="btn sm" data-close>Close</button></div>
        <div class="one"><div><label for="w-u">Address (https://…)</label><input id="w-u" type="url" inputmode="url" placeholder="https://hooks.zapier.com/…"></div>
        <div><label>Send these events</label><div class="one">${d.events.map(([k, t]) => `<label class="chk"><input type="checkbox" data-ev="${k}" checked> <span><b>${esc(k)}</b> – ${esc(t)}</span></label>`).join('')}</div></div>
        <p class="note warn" id="w-m" hidden></p><div class="acts"><button class="btn p" id="w-go">Add webhook</button></div></div>`);
      $('#w-go').onclick = async () => {
        try { const w = await api('POST', '/api/office/integrations/webhooks', { url: $('#w-u').value.trim(), events: $$('[data-ev]').filter((x) => x.checked).map((x) => x.dataset.ev) });
          closeModal(); await VIEWS.integrations(v); showSecret('Webhook signing secret', w.secret, 'The receiving system uses it to check that messages really come from KUWEZESHANA.'); bindCopy(w.secret);
        } catch (e) { $('#w-m').textContent = e.message; $('#w-m').hidden = false; }
      };
    };
    $$('[data-rk]', v).forEach((b) => (b.onclick = async () => { if (!confirm('Revoke this key? Anything using it stops working at once.')) return; try { await api('DELETE', '/api/office/integrations/keys/' + b.dataset.rk); toast('Key revoked'); VIEWS.integrations(v); } catch (e) { toast(e.message); } }));
    $$('[data-dw]', v).forEach((b) => (b.onclick = async () => { if (!confirm('Remove this webhook?')) return; try { await api('DELETE', '/api/office/integrations/webhooks/' + b.dataset.dw); VIEWS.integrations(v); } catch (e) { toast(e.message); } }));
    $$('[data-tw]', v).forEach((b) => (b.onclick = async () => { b.disabled = true; try { const r = await api('POST', `/api/office/integrations/webhooks/${b.dataset.tw}/test`, {}); toast(r.status >= 200 && r.status < 300 ? `Test delivered (${r.status})` : `The other system answered ${r.status || 'nothing'}`); VIEWS.integrations(v); } catch (e) { toast(e.message); b.disabled = false; } }));
  };

  VIEWS.settings = async (v) => {
    const s = await api('GET', '/api/office/settings'), c = s.company, sec = s.security, ln = s.lending, pr = s.payroll, fin = s.finance;
    v.innerHTML = `<h1>Settings</h1>
      <div class="panel"><h2>Company and customer help</h2><div class="form">${[['name', 'Company name'], ['project', 'Project name'], ['address', 'Address'], ['help_phone', 'Customer assistance number'], ['whatsapp', 'WhatsApp number'], ['help_email', 'Help e-mail'], ['help_hours', 'Opening hours'], ['mobile_money', 'Other payment notes (e.g. paybill)'], ['bank', 'Bank account for repayments']].map(([k, l]) => `<div><label for="s-${k}">${l}</label><input id="s-${k}" value="${esc(c[k] || '')}"></div>`).join('')}</div></div>
      <div class="panel"><h2>Lipa Namba (customers pay with mobile money)</h2><p class="hint" style="margin-top:-6px">Your till / merchant numbers. They are shown on the website and in each customer's account. Customers then report the transaction ID, and a cashier confirms it in <b>Repayments</b>.</p>
        <div class="form">${[['lipa_mpesa', 'M-Pesa Lipa Namba'], ['lipa_mixx', 'Mixx by Yas Lipa Namba'], ['lipa_airtel', 'Airtel Money Lipa Namba'], ['lipa_halopesa', 'HaloPesa Lipa Namba']].map(([k, l]) => `<div><label for="s-${k}">${l}</label><input id="s-${k}" inputmode="numeric" maxlength="12" value="${esc(c[k] || '')}" placeholder="e.g. 5123456"></div>`).join('')}
        <div class="full"><label for="s-lipa_name">Name customers see when they pay (as registered with the network)</label><input id="s-lipa_name" maxlength="80" value="${esc(c.lipa_name || '')}" placeholder="e.g. BUSANDA GENERAL CO LTD"></div></div></div>
      <div class="panel"><h2>Security</h2><div class="form">
        <label class="chk full"><input type="checkbox" id="s-mfa" ${sec.require_mfa ? 'checked' : ''} ${U().is_ceo ? '' : 'disabled'}> <span>Confirm every staff sign-in with a one-time code sent to their phone or e-mail (a password or Google sign-in is followed by a code). For all staff, including the CEO. Strongly recommended.</span></label>
        <label class="chk full"><input type="checkbox" id="s-onb" ${sec.require_onboarding ? 'checked' : ''} ${U().is_ceo ? '' : 'disabled'}> <span>New staff can be activated only after onboarding is complete.</span></label>
        <div><label for="s-si">Sign staff out after no activity (minutes)</label><input id="s-si" inputmode="numeric" value="${sec.staff_idle_minutes}"></div><div><label for="s-ci">Sign customers out after no activity (minutes)</label><input id="s-ci" inputmode="numeric" value="${sec.customer_idle_minutes}"></div>
        <div><label for="s-hs">Staff working hours start (blank = any time)</label><input id="s-hs" type="time" value="${esc(sec.staff_hours_start)}"></div><div><label for="s-he">Working hours end</label><input id="s-he" type="time" value="${esc(sec.staff_hours_end)}"></div></div></div>
      <div class="panel"><h2>Lending rules</h2><div class="form"><label class="chk"><input type="checkbox" id="s-ml" ${ln.multi_loan ? 'checked' : ''}> <span>Allow more than one loan per borrower at a time</span></label><div><label for="s-ma">Minimum customer age</label><input id="s-ma" inputmode="numeric" value="${ln.min_age}"></div>
        <div><label for="s-tp">Top-up allowed after repaying (% of the loan)</label><input id="s-tp" inputmode="numeric" value="${ln.topup_min_paid_pct ?? 30}"></div><label class="chk"><input type="checkbox" id="s-tw" ${ln.topup_waive_future_interest !== false ? 'checked' : ''}> <span>On top-up, waive interest on instalments not yet due</span></label></div></div>
      <div class="panel"><h2>Payroll rates (Tanzania Mainland)</h2><p class="hint" style="margin-top:-6px">${U().is_ceo ? 'Change these only when TRA, NSSF or WCF announce new rates.' : 'Only the CEO can change payroll rates.'}</p><div class="form">
        ${[['nssf_employee_pct', 'NSSF employee %'], ['nssf_employer_pct', 'NSSF employer %'], ['wcf_pct', 'WCF employer %'], ['sdl_pct', 'SDL employer %']].map(([k, l]) => `<div><label for="s-${k}">${l}</label><input id="s-${k}" inputmode="decimal" value="${pr[k]}" ${U().is_ceo ? '' : 'disabled'}></div>`).join('')}
        <label class="chk full"><input type="checkbox" id="s-sdl" ${pr.sdl_applies ? 'checked' : ''} ${U().is_ceo ? '' : 'disabled'}> <span>Charge SDL (employers with 10 or more employees)</span></label>
        <div class="full"><label>PAYE monthly bands: up to (TZS) → rate %</label>${pr.paye_bands.map(([u, r], i) => `<div class="acts" style="margin:4px 0"><input data-bu="${i}" inputmode="numeric" value="${u ?? ''}" ${u == null ? 'disabled placeholder="and above"' : ''} ${U().is_ceo ? '' : 'disabled'} style="max-width:200px" aria-label="Band ${i + 1} upper limit"><input data-br="${i}" inputmode="decimal" value="${r}" ${U().is_ceo ? '' : 'disabled'} style="max-width:100px" aria-label="Band ${i + 1} rate"> %</div>`).join('')}</div></div></div>
      <div class="panel"><h2>Expense categories and leave types</h2><div class="form"><div><label for="s-ec">Expense categories (one per line)</label><textarea id="s-ec" rows="8">${esc(fin.expense_categories.join('\n'))}</textarea></div><div><label for="s-lk">Leave types (one per line)</label><textarea id="s-lk" rows="8">${esc(fin.leave_kinds.join('\n'))}</textarea></div></div></div>
      <div class="acts"><button class="btn p" id="s-go">Save settings</button></div>
      <div class="panel" style="margin-top:18px"><h2>Loan products</h2><div class="scroll"><table class="stack"><thead><tr><th>Name</th><th>Interest</th><th>Repayment</th><th class="n">Min – max</th><th>Fee / penalty</th><th></th></tr></thead><tbody>${META.products.map((p) => `<tr><td data-l="Name">${esc(p.name)}${p.active ? '' : ' <span class="pill mute">hidden</span>'}</td><td data-l="Interest">${p.rate_pct}%/month ${p.interest_type}</td><td data-l="Repayment">${p.installments}× ${p.frequency}</td><td data-l="Amounts" class="n">${tzs(p.min_amount)} – ${tzs(p.max_amount)}</td><td data-l="Fee">${p.fee_pct}% / ${p.penalty_pct}%</td><td><button class="btn sm" data-pr="${p.id}">Edit</button></td></tr>`).join('')}</tbody></table></div><div class="acts"><button class="btn" id="p-new">+ Add loan product</button></div></div>`;
    $('#s-go').onclick = async () => { try { const company = {}; for (const k of ['name', 'project', 'address', 'help_phone', 'whatsapp', 'help_email', 'help_hours', 'mobile_money', 'bank', 'lipa_mpesa', 'lipa_mixx', 'lipa_airtel', 'lipa_halopesa', 'lipa_name']) company[k] = $('#s-' + k).value;
      await api('PUT', '/api/office/settings', { company, security: { ...(U().is_ceo ? { require_mfa: $('#s-mfa').checked, require_onboarding: $('#s-onb').checked } : {}), staff_idle_minutes: $('#s-si').value, customer_idle_minutes: $('#s-ci').value, staff_hours_start: $('#s-hs').value, staff_hours_end: $('#s-he').value }, lending: { multi_loan: $('#s-ml').checked, min_age: $('#s-ma').value, topup_min_paid_pct: $('#s-tp').value, topup_waive_future_interest: $('#s-tw').checked },
        finance: { expense_categories: $('#s-ec').value.split('\n'), leave_kinds: $('#s-lk').value.split('\n') },
        ...(U().is_ceo ? { payroll: { nssf_employee_pct: $('#s-nssf_employee_pct').value, nssf_employer_pct: $('#s-nssf_employer_pct').value, wcf_pct: $('#s-wcf_pct').value, sdl_pct: $('#s-sdl_pct').value, sdl_applies: $('#s-sdl').checked,
          paye_bands: $$('[data-br]').map((x) => [$(`[data-bu="${x.dataset.br}"]`).value.replace(/\D/g, '') || null, x.value]) } } : {}) });
      toast('Saved'); INFO = await api('GET', '/api/public/info'); META = await api('GET', '/api/office/meta'); } catch (e) { toast(e.message); } };
    const prodForm = (p) => { modal(`<div class="hd"><h2 style="margin:0">${p ? 'Edit loan product' : 'New loan product'}</h2><button class="btn sm" data-close>Close</button></div><div class="form">
      <div class="full"><label for="pf-n">Name</label><input id="pf-n" value="${esc(p?.name || '')}"></div><div><label for="pf-r">Interest per month (%)</label><input id="pf-r" inputmode="decimal" value="${p?.rate_pct ?? ''}"></div>
      <div><label for="pf-t">Interest type</label><select id="pf-t"><option value="flat" ${p?.interest_type === 'flat' ? 'selected' : ''}>Flat</option><option value="reducing" ${p?.interest_type === 'reducing' ? 'selected' : ''}>Reducing balance</option></select></div>
      <div><label for="pf-f">Repayment</label><select id="pf-f">${['daily', 'weekly', 'monthly'].map((f) => `<option ${p?.frequency === f ? 'selected' : ''}>${f}</option>`).join('')}</select></div><div><label for="pf-i">Number of instalments</label><input id="pf-i" inputmode="numeric" value="${p?.installments ?? ''}"></div>
      <div><label for="pf-fee">Processing fee (%)</label><input id="pf-fee" inputmode="decimal" value="${p?.fee_pct ?? 0}"></div><div><label for="pf-pen">Late penalty (% of arrears)</label><input id="pf-pen" inputmode="decimal" value="${p?.penalty_pct ?? 0}"></div>
      <div><label for="pf-min">Minimum (TZS)</label><input id="pf-min" inputmode="numeric" value="${p?.min_amount ?? ''}"></div><div><label for="pf-max">Maximum (TZS)</label><input id="pf-max" inputmode="numeric" value="${p?.max_amount ?? ''}"></div>
      <label class="chk full"><input type="checkbox" id="pf-a" ${p?.active === 0 ? '' : 'checked'}> <span>Offered to customers</span></label></div><p class="note warn" id="pf-m" hidden></p><div class="acts"><button class="btn p" id="pf-go">Save</button></div>`);
      $('#pf-go').onclick = async () => { const b = { name: $('#pf-n').value, rate_pct: $('#pf-r').value, interest_type: $('#pf-t').value, frequency: $('#pf-f').value, installments: $('#pf-i').value, fee_pct: $('#pf-fee').value, penalty_pct: $('#pf-pen').value, min_amount: $('#pf-min').value.replace(/\D/g, ''), max_amount: $('#pf-max').value.replace(/\D/g, ''), active: $('#pf-a').checked };
        try { if (p) await api('PUT', '/api/office/products/' + p.id, b); else await api('POST', '/api/office/products', b); closeModal(); META = await api('GET', '/api/office/meta'); toast('Saved'); showView(); } catch (e) { $('#pf-m').textContent = e.message; $('#pf-m').hidden = false; } }; };
    $$('[data-pr]', v).forEach((b) => (b.onclick = () => prodForm(META.products.find((p) => p.id === Number(b.dataset.pr)))));
    $('#p-new').onclick = () => prodForm(null);
  };

  // ---------------------------------------------------------------- audit
  VIEWS.audit = async (v) => {
    const a = await api('GET', '/api/office/audit');
    v.innerHTML = `<h1>Audit log</h1><p class="note ${a.check.ok ? 'ok' : 'warn'}">${a.check.ok ? `✓ Integrity check passed: all ${a.check.checked} entries are linked and unchanged.` : `⚠ Integrity check FAILED at entry ${a.check.brokenAt}. The log may have been tampered with outside the app.`}</p>
      <div class="scroll"><table class="stack"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead><tbody>${a.rows.map((r) => `<tr><td data-l="When">${fmtT(r.at)}</td><td data-l="Who">${esc(r.full_name || '—')}</td><td data-l="Action">${r.action === 'Security alert' ? '<span class="pill bad">Security alert</span>' : esc(r.action)}</td><td data-l="Details">${esc(r.detail)}</td></tr>`).join('')}</tbody></table></div>`;
  };

  // ---------------------------------------------------------------- admin portal
  VIEWS.adminportal = async (v) => {
    const u = U(), staff = await api('GET', '/api/office/staff');
    const waiting = staff.filter((x) => x.status === 'pending');
    v.innerHTML = `<h1>Admin portal</h1><p class="sub">Your sign-in, signing out, and creating accounts for new staff and customers.</p>
      <div class="panel"><h2>Share the app</h2><p class="hint" style="margin-top:-6px">Send this link to customers and staff. It opens a page that installs the Kuwezeshana app on Android, iPhone, iPad or a computer, with a QR code to scan.</p>
        <div class="acts" style="margin-top:0"><input id="ap-l" readonly value="${esc(location.origin)}/app" style="max-width:360px"><button class="btn" id="ap-c">Copy</button>
        <a class="btn wa" target="_blank" rel="noopener" data-share="whatsapp" href="https://wa.me/?text=${encodeURIComponent('Pakua app ya KUWEZESHANA – mikopo ya Busanda General Company Limited: ' + location.origin + '/app')}">WhatsApp</a><a class="btn" href="/app" target="_blank" rel="noopener">Open the page (QR code)</a></div></div>
      <div class="panel"><h2>Signed in</h2><div class="dl"><div><span>Name</span>${esc(u.full_name)}</div><div><span>Login</span>${esc(u.email || fmtPh(u.phone))}</div><div><span>Role</span>${esc(roleName(u))}</div><div><span>Sign-in</span>${u.mfa_ok ? '✓ confirmed with a one-time code' : 'not confirmed'}</div><div><span>Auto sign-out</span>after ${K.session.idle_minutes} min without activity</div></div>
        <div class="acts"><button class="btn" id="ad-out">Sign out</button><button class="btn d" id="ad-all">Sign out on all devices</button></div><p class="hint">Use <b>Sign out on all devices</b> after a lost or stolen phone: every other session and remembered device is closed at once.</p></div>
      <div class="panel"><h2>Create a staff account</h2><p class="hint" style="margin-top:-6px">The person signs in with a code sent to this e-mail or phone, then waits until HR completes their onboarding and you approve.</p>
        <div class="form"><div><label for="iv-n">Full name</label><input id="iv-n" autocomplete="off"></div><div><label for="iv-r">Position</label><select id="iv-r">${Object.entries(ROLE_NAMES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
        <div><label for="iv-e">E-mail (or Gmail)</label><input id="iv-e" type="email" autocomplete="off"></div><div><label for="iv-p">Phone</label><input id="iv-p" inputmode="tel" placeholder="07XX XXX XXX"></div>
        <label class="chk full"><input type="checkbox" id="iv-a"> <span>This person will be an administrator (you grant the rights when approving)</span></label></div>
        <p class="note" id="iv-m" hidden></p><div class="acts"><button class="btn p" id="iv-go">Create account</button></div></div>
      <div class="panel"><h2>Waiting for approval (${waiting.length})</h2>${waiting.length ? `<div class="scroll"><table class="stack"><tbody>${waiting.map((x) => `<tr><td data-l="Name">${esc(x.full_name)}${x.admin_request ? ' <span class="pill info">admin</span>' : ''}<div class="hint">${esc(x.email || fmtPh(x.phone))}</div></td><td data-l="Onboarding">${x.onboarding.complete ? '<span class="pill ok">Onboarding complete</span>' : `<span class="pill wait">${x.onboarding.missing.length} missing</span>`}</td><td><a class="btn sm" href="#/staff">Open</a></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nobody is waiting.</div>'}</div>
      <div class="panel"><h2>Create a customer account</h2><div class="grid"><div><p><b>At the office or in the field:</b> register the customer yourself; their KUW- number is created at once.</p>${can('borrowers.create') ? '<a class="btn p" href="#/borrowers">Register a customer</a>' : ''}</div><div><p><b>Customer registers online:</b> send them the website address. They sign in with an SMS code, e-mail code or Google, and their account opens automatically.</p><button class="btn" id="cu-copy">Copy invitation text</button></div></div></div>
      <div class="panel"><h2>Admin shortcuts</h2><div class="acts">${NAV.filter((n) => navOk(n) && !['adminportal', 'me'].includes(n[0])).map(([k, l]) => `<a class="btn" href="#/${k}">${l}</a>`).join('')}</div></div>`;
    if ($('#ap-c')) $('#ap-c').onclick = async () => { K.track('share', { channel: 'copy' }); try { await navigator.clipboard.writeText($('#ap-l').value); toast('Link copied'); } catch { $('#ap-l').select(); } };
    $('#ad-out').onclick = async () => { await K.signOut(); location.hash = '#/admin'; route(); };
    $('#ad-all').onclick = async () => { if (!confirm('Sign out on every phone and computer?')) return; await K.signOut(true); location.hash = '#/admin'; route(); };

    $('#iv-go').onclick = async () => { const m = $('#iv-m'); try { await api('POST', '/api/office/staff/invite', { full_name: $('#iv-n').value, role: $('#iv-r').value, email: $('#iv-e').value, phone: $('#iv-p').value, admin: $('#iv-a').checked });
      const txt = `Habari ${$('#iv-n').value},\nUmefunguliwa akaunti ya mfanyakazi wa ${INFO.company.project}. Ingia hapa: ${location.origin}/staff\nTumia ${$('#iv-e').value || $('#iv-p').value} kupokea namba ya siri. Kisha leta nyaraka zako kwa HR.`;
      m.className = 'note ok'; m.innerHTML = `Account created. Send them this message:<textarea readonly rows="4" style="margin-top:8px">${esc(txt)}</textarea>${$('#iv-p').value ? `<a class="btn wa sm" href="${esc(K.waUrl($('#iv-p').value.replace(/^0/, '255'), txt))}" target="_blank" rel="noopener">Send on WhatsApp</a>` : ''}`; m.hidden = false; } catch (e) { m.className = 'note warn'; m.textContent = e.message; m.hidden = false; } };
    $('#cu-copy').onclick = async () => { const t = `Karibu ${INFO.company.project}! Fungua akaunti ya mteja hapa: ${location.origin}/#/akaunti — ingia kwa namba ya siri ya SMS, barua pepe au Gmail, jaza fomu na upakie picha ya NIDA. Msaada: ${fmtPh(INFO.company.help_phone)}`; try { await navigator.clipboard.writeText(t); toast('Copied'); } catch { prompt('Copy this text:', t); } };
  };

  // ---------------------------------------------------------------- my account
  VIEWS.me = async (v) => {
    const u = U();
    v.innerHTML = `<h1>My account</h1><div class="panel"><div class="dl"><div><span>Name</span>${esc(u.full_name)}</div><div><span>Login</span>${esc(u.email || fmtPh(u.phone))}</div><div><span>Role</span>${esc(roleName(u))}</div><div><span>Password</span>${u.has_password ? 'set' : 'not set (you sign in with codes)'}</div></div>
      <div class="acts"><a class="btn" href="#/reset">${u.has_password ? 'Change password' : 'Set a password'}</a><button class="btn" id="me-out">Sign out</button><button class="btn d" id="me-all">Sign out on all devices</button></div></div>
      <div id="me-hr"></div><div class="panel"><h2>What you can do</h2><ul class="tips">${(u.perms.includes('*') ? ['Everything (CEO)'] : u.perms.map((p) => (META.perms.find((x) => x[0] === p) || [p, p])[1])).map((p) => `<li>${esc(p)}</li>`).join('') || '<li>Nothing yet</li>'}</ul></div>`;
    myHr($('#me-hr')).catch(() => { $('#me-hr').innerHTML = ''; });
    $('#me-out').onclick = async () => { await K.signOut(); location.hash = '#/login'; route(); };
    $('#me-all').onclick = async () => { if (!confirm('Sign out on every phone and computer?')) return; await K.signOut(true); location.hash = '#/login'; route(); };
  };

  // ================================================================== GPS, contacts, visits (shared)
  const gps = () => new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('This device cannot give a GPS location'));
    navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => no(new Error(e.code === 1 ? 'Location was refused. Allow location for this website in the phone settings, then try again.' : 'Could not get the GPS location. Move to open sky and try again.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
  const mapLink = (lat, lng, label = 'Open map') => (lat == null ? '' : `<a href="https://www.google.com/maps?q=${Number(lat)},${Number(lng)}" target="_blank" rel="noopener">${esc(label)}</a>`);
  const KIND_NAMES = { call: 'Phone call', sms: 'SMS', whatsapp: 'WhatsApp', visit: 'Visit', meeting: 'Meeting', promise: 'Promise to pay', note: 'Note' };
  const promisePill = (s) => (s === 'kept' ? '<span class="pill ok">kept</span>' : s === 'broken' ? '<span class="pill bad">broken</span>' : s === 'open' ? '<span class="pill wait">open</span>' : '');
  function contactForm(target, { promise, onDone } = {}) {
    modal(`<div class="hd"><div><h2 style="margin:0">${promise ? 'Promise to pay' : 'Log a contact'}</h2><div class="hint">${esc(target.name || '')}</div></div><button class="btn sm" data-close>Close</button></div>
      <div class="form">${promise ? `<div><label for="ct-pd">Date they promised to pay</label><input id="ct-pd" type="date" value="${new Date().toISOString().slice(0, 10)}"></div><div><label for="ct-pa">Amount promised (TZS)</label><input id="ct-pa" inputmode="numeric"></div>`
        : `<div><label for="ct-k">What happened</label><select id="ct-k">${['call', 'sms', 'whatsapp', 'visit', 'meeting', 'note'].map((k) => `<option value="${k}">${KIND_NAMES[k]}</option>`).join('')}</select></div>`}
      <div class="full"><label for="ct-n">Note: what was said or agreed</label><textarea id="ct-n"></textarea></div><div><label for="ct-nd">Next follow-up (optional)</label><input id="ct-nd" type="date"></div></div>
      <p class="note warn" id="ct-m" hidden></p><div class="acts"><button class="btn p" id="ct-go">Save</button></div>`, { small: true });
    $('#ct-go').onclick = async () => {
      const body = { ...target, name: undefined, kind: promise ? 'promise' : $('#ct-k').value, note: $('#ct-n').value, next_date: $('#ct-nd').value, ...(promise ? { promise_date: $('#ct-pd').value, promise_amount: $('#ct-pa').value.replace(/\D/g, '') } : {}) };
      try { await api('POST', '/api/office/crm/interactions', body); closeModal(); toast('Saved'); onDone ? onDone() : showView(); } catch (e) { $('#ct-m').textContent = e.message; $('#ct-m').hidden = false; }
    };
  }
  function visitForm(target, { home, onDone } = {}) {
    const P = ['Collection', 'Loan appraisal', 'Home verification', 'Business verification', 'Marketing', 'Follow-up', 'Other'];
    modal(`<div class="hd"><div><h2 style="margin:0">Record a field visit</h2><div class="hint">${esc(target.name || '')}</div></div><button class="btn sm" data-close>Close</button></div>
      <p class="hint">Your phone's GPS position and the time are saved with the visit. Records cannot be changed later.</p>
      <div class="form"><div><label for="vf-p">Purpose</label><select id="vf-p">${P.map((p) => `<option>${p}</option>`).join('')}</select></div><div class="full"><label for="vf-n">Note</label><textarea id="vf-n"></textarea></div>
      ${home ? '<label class="chk full"><input type="checkbox" id="vf-h"> <span>I am at the borrower\'s home or business: save this as their location</span></label>' : ''}</div>
      <p class="note" id="vf-m" hidden></p><div class="acts"><button class="btn p" id="vf-go">Get my location and save</button></div>`, { small: true });
    $('#vf-go').onclick = async () => {
      const m = $('#vf-m'); const say = (t, warn) => { m.textContent = t; m.className = 'note' + (warn ? ' warn' : ''); m.hidden = false; };
      $('#vf-go').disabled = true; say('Getting your location…');
      try { const g = await gps(); const r = await api('POST', '/api/office/visits', { ...target, name: undefined, ...g, purpose: $('#vf-p').value, note: $('#vf-n').value, set_home: !!$('#vf-h')?.checked });
        closeModal(); toast(r.warning || 'Visit saved'); onDone ? onDone() : showView(); } catch (e) { $('#vf-go').disabled = false; say(e.message, true); }
    };
  }
  const contactList = (rows) => (rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>When</th><th>What</th><th>Note</th><th>By</th></tr></thead><tbody>${rows.map((i) => `<tr><td data-l="When">${fmtT(i.at)}</td><td data-l="What">${esc(KIND_NAMES[i.kind] || i.kind)}${i.kind === 'promise' ? `<div>${tzs(i.promise_amount)} by ${fmtD(i.promise_date)} ${promisePill(i.promise_status)}</div>` : ''}${i.loan_no ? `<div class="hint">${esc(i.loan_no)}</div>` : ''}</td><td data-l="Note">${esc(i.note || '')}${i.next_date ? `<div class="hint">Next: ${fmtD(i.next_date)}</div>` : ''}</td><td data-l="By">${esc(i.by_name || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">No contacts recorded yet.</p>');
  const visitList = (rows, who) => (rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>When</th>${who ? '<th>Visited</th>' : ''}<th>Purpose</th><th>By</th><th>Location</th></tr></thead><tbody>${rows.map((v) => `<tr><td data-l="When">${fmtT(v.at)}</td>${who ? `<td data-l="Visited">${v.borrower_id ? `<a href="#/borrowers/${v.borrower_id}">${esc(v.borrower_name)}</a> <span class="hint">${esc(v.acct_no)}</span>` : `<a href="#/followups/${v.lead_id}">${esc(v.lead_name)}</a> <span class="pill info">prospect</span>`}</td>` : ''}<td data-l="Purpose">${esc(v.purpose)}${v.note ? `<div class="hint">${esc(v.note)}</div>` : ''}</td><td data-l="By">${esc(v.by_name)}</td><td data-l="Location">${mapLink(v.lat, v.lng)}${v.accuracy ? ` <span class="hint">±${Math.round(v.accuracy)} m</span>` : ''}${v.from_home_m != null ? (v.from_home_m > 500 ? ` <span class="pill bad">${(v.from_home_m / 1000).toFixed(1)} km from home</span>` : ' <span class="pill ok">at home location</span>') : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">No visits recorded yet.</p>');
  async function borrowerContacts(el, b) {
    const d = await api('GET', `/api/office/borrowers/${b.id}/contact`);
    const t = { borrower_id: b.id, name: `${b.full_name} · ${b.acct_no}` };
    el.innerHTML = `<div class="panel"><h2>Contacts and promises to pay</h2><div class="acts" style="margin:0 0 10px">${canAny('crm.use', 'payments.record') ? '<button class="btn sm" id="bc-log">Log a contact</button><button class="btn sm" id="bc-pr">Promise to pay</button>' : ''}${can('visits.record') ? '<button class="btn sm" id="bc-vis">Record visit (GPS)</button>' : ''}<a class="btn sm" href="tel:${esc(b.phone)}">Call</a>${b.phone ? `<a class="btn sm wa" href="${esc(K.waUrl(b.phone))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>${contactList(d.interactions)}</div>
      <div class="panel"><h2>Field visits</h2>${b.home_lat != null ? `<p>Saved home / business location: ${mapLink(b.home_lat, b.home_lng)}</p>` : '<p class="hint">No home location saved yet. Record a visit at the home and tick "save as their location".</p>'}${visitList(d.visits)}</div>`;
    const again = () => borrowerContacts(el, b);
    if ($('#bc-log')) $('#bc-log').onclick = () => contactForm(t, { onDone: again });
    if ($('#bc-pr')) $('#bc-pr').onclick = () => contactForm(t, { promise: true, onDone: again });
    if ($('#bc-vis')) $('#bc-vis').onclick = () => visitForm(t, { home: can('borrowers.edit'), onDone: async () => { await again(); } });
  }

  // ---------------------------------------------------------------- top-up
  async function topupForm(l) {
    const info = await api('GET', `/api/office/loans/${l.id}/topup-quote`).catch((e) => ({ error: e.message }));
    if (info.error) return toast(info.error);
    const ps = META.products.filter((p) => p.active), po = info.payoff;
    modal(`<div class="hd"><div><h2 style="margin:0">Top-up of ${esc(l.loan_no)}</h2><div class="hint">Repaid ${info.paid_pct}% so far</div></div><button class="btn sm" data-close>Close</button></div>
      <div class="note">To clear the old loan today: <b>${tzs(po.amount)}</b> (principal ${tzs(po.principal)}, interest due ${tzs(po.interest_due)}${po.penalties ? `, penalties ${tzs(po.penalties)}` : ''}).${po.waived ? ` Interest not yet due, ${tzs(po.waived)}, is waived.` : ''}<br>The new loan pays this off first; the borrower receives the rest.</div>
      <div class="form"><div><label for="tu-p">Loan type</label><select id="tu-p">${ps.map((p) => `<option value="${p.id}" ${p.id === l.product_id ? 'selected' : ''}>${esc(p.name)} (${p.rate_pct}%/month)</option>`).join('')}</select></div>
      <div><label for="tu-i">Interest type</label><select id="tu-i"><option value="flat">Flat</option><option value="reducing">Reducing balance</option></select></div>
      <div><label for="tu-a">New loan amount (TZS)</label><input id="tu-a" inputmode="numeric"></div><div><label for="tu-u">Purpose</label><input id="tu-u"></div><div class="full" id="tu-q"></div></div>
      <p class="note warn" id="tu-m" hidden></p><div class="acts"><button class="btn p" id="tu-go">Create top-up application</button></div>`);
    const setI = () => { const p = ps.find((x) => String(x.id) === $('#tu-p').value); if (p) $('#tu-i').value = p.interest_type; };
    const q = async () => { const amt = $('#tu-a').value.replace(/\D/g, ''); if (!amt) return; try { const r = await api('GET', `/api/office/loans/${l.id}/topup-quote?amount=${amt}&product_id=${$('#tu-p').value}&interest_type=${$('#tu-i').value}`);
      $('#tu-q').innerHTML = `<div class="note ok">Borrower receives about <b>${tzs(r.cash_to_borrower)}</b> (new loan ${tzs(Number(amt))} − old balance ${tzs(r.payoff.amount)} − fee ${tzs(r.quote.fee)}). Each repayment ${tzs(r.quote.per_installment)}, total ${tzs(r.quote.total_repay)}.</div>`; } catch (e) { $('#tu-q').innerHTML = `<p class="note warn">${esc(e.message)}</p>`; } };
    setI(); let t; $('#tu-a').oninput = () => { clearTimeout(t); t = setTimeout(q, 300); }; $('#tu-p').onchange = () => { setI(); q(); }; $('#tu-i').onchange = q;
    $('#tu-go').onclick = async () => { try { const r = await api('POST', `/api/office/loans/${l.id}/topup`, { product_id: $('#tu-p').value, interest_type: $('#tu-i').value, amount: $('#tu-a').value.replace(/\D/g, ''), purpose: $('#tu-u').value }); closeModal(); toast('Top-up application ' + r.loan_no + ' created'); go('loans', r.id); } catch (e) { $('#tu-m').textContent = e.message; $('#tu-m').hidden = false; } };
  }

  // ---------------------------------------------------------------- follow-ups and prospects (CRM)
  const STAGE_NAMES = { new: 'New', contacted: 'Contacted', interested: 'Interested', applied: 'Applied', won: 'Became borrower', lost: 'Lost' };
  const SOURCES = ['Walk-in', 'Referral', 'Field marketing', 'Social media', 'Radio / TV', 'Website', 'Group meeting', 'Other'];
  VIEWS.followups = async (v, id) => {
    if (id) return leadDetail(v, id);
    const crm = canAny('crm.use', 'borrowers.view_all');
    const st = sessionStorage.getItem('kw_stage') || '';
    const [t, L] = await Promise.all([api('GET', '/api/office/crm/today'), crm ? api('GET', '/api/office/crm/leads' + (st ? '?stage=' + st : '')) : null]);
    v.innerHTML = `<h1>Follow-ups</h1><p class="sub">Today's calls and visits: promises to pay that are due, late borrowers nobody has contacted for 3 days${crm ? ', and prospects to follow up' : ''}.</p>
      <div class="kpis"><div class="kpi ${t.promises.length ? 'hot' : ''}"><div class="l">Promises due</div><div class="v">${t.promises.length}</div></div><div class="kpi ${t.late.length ? 'hot' : ''}"><div class="l">Late, not contacted</div><div class="v">${t.late.length}</div></div>${crm ? `<div class="kpi"><div class="l">Prospects due today</div><div class="v">${t.leads.length}</div></div>` : ''}</div>
      <div class="panel"><h2>Promises to pay due</h2>${t.promises.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Borrower</th><th class="n">Promised</th><th>Date</th><th></th></tr></thead><tbody>${t.promises.map((p) => `<tr><td data-l="Borrower"><a href="#/borrowers/${p.borrower_id}">${esc(p.full_name)}</a><div class="hint">${esc(p.acct_no)} · <a href="tel:${esc(p.phone)}">${esc(fmtPh(p.phone))}</a></div></td><td data-l="Promised" class="n">${tzs(p.promise_amount)}</td><td data-l="Date">${fmtD(p.promise_date)}</td><td style="white-space:nowrap"><button class="btn sm p" data-pk="${p.id}" data-s="kept">Kept</button> <button class="btn sm d" data-pk="${p.id}" data-s="broken">Broken</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No promises due.</div>'}</div>
      <div class="panel"><h2>Late borrowers to contact</h2>${t.late.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Borrower</th><th>Loan</th><th class="n">Arrears</th><th class="n">Days late</th><th>Last contact</th><th></th></tr></thead><tbody>${t.late.map((x) => `<tr><td data-l="Borrower"><a href="#/borrowers/${x.borrower_id}">${esc(x.full_name)}</a><div class="hint">${esc(x.acct_no)} · <a href="tel:${esc(x.phone)}">${esc(fmtPh(x.phone))}</a></div></td><td data-l="Loan"><a href="#/loans/${x.loan_id}">${esc(x.loan_no)}</a></td><td data-l="Arrears" class="n">${tzs(x.arrears)}</td><td data-l="Days late" class="n">${x.days_late}</td><td data-l="Last contact">${x.last_contact ? fmtT(x.last_contact) : 'Never'}</td><td style="white-space:nowrap"><button class="btn sm" data-log='${esc(JSON.stringify({ borrower_id: x.borrower_id, loan_id: x.loan_id, name: x.full_name }))}'>Log contact</button> <button class="btn sm" data-prm='${esc(JSON.stringify({ borrower_id: x.borrower_id, loan_id: x.loan_id, name: x.full_name }))}'>Promise</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Everyone late has been contacted in the last 3 days.</div>'}</div>
      ${crm ? `<div class="panel"><h2>Prospects</h2><div class="acts" style="margin:0 0 10px"><select id="ld-st" style="max-width:240px"><option value="">Open (not won or lost)</option>${Object.entries(STAGE_NAMES).map(([k, n]) => `<option value="${k}" ${st === k ? 'selected' : ''}>${n} (${L.counts[k] || 0})</option>`).join('')}</select>${can('crm.use') ? '<button class="btn p" id="ld-new">+ Add prospect</button>' : ''}</div>
        ${L.rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Name</th><th>Business / interest</th><th>Stage</th><th>Next step</th><th>Officer</th></tr></thead><tbody>${L.rows.map((x) => `<tr class="click" data-go="followups/${x.id}"><td data-l="Name">${esc(x.full_name)}<div class="hint">${esc(fmtPh(x.phone) || x.email || '')}</div></td><td data-l="Business">${esc(x.business || '')}${x.amount_wanted ? `<div class="hint">wants ${tzs(x.amount_wanted)}</div>` : ''}</td><td data-l="Stage">${esc(STAGE_NAMES[x.stage])}</td><td data-l="Next">${esc(x.next_action || '')}${x.next_date ? `<div class="${x.next_date <= new Date().toISOString().slice(0, 10) ? 'pill wait' : 'hint'}">${fmtD(x.next_date)}</div>` : ''}</td><td data-l="Officer">${esc(x.officer_name || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No prospects here.</div>'}</div>` : ''}`;
    bindGo(v);
    $$('[data-pk]', v).forEach((b) => (b.onclick = async () => { try { await api('POST', `/api/office/crm/interactions/${b.dataset.pk}/promise`, { status: b.dataset.s }); toast('Saved'); showView(); } catch (e) { toast(e.message); } }));
    $$('[data-log]', v).forEach((b) => (b.onclick = () => contactForm(JSON.parse(b.dataset.log))));
    $$('[data-prm]', v).forEach((b) => (b.onclick = () => contactForm(JSON.parse(b.dataset.prm), { promise: true })));
    if ($('#ld-st')) $('#ld-st').onchange = () => { sessionStorage.setItem('kw_stage', $('#ld-st').value); showView(); };
    if ($('#ld-new')) $('#ld-new').onclick = () => leadForm(null);
  };
  function leadForm(l) {
    const F = [['full_name', 'Full name'], ['phone', 'Phone'], ['email', 'E-mail'], ['business', 'Business'], ['location', 'Location / area'], ['interest', 'Interested in (loan type)'], ['amount_wanted', 'Amount wanted (TZS)'], ['next_action', 'Next step'], ['next_date', 'Next step date', 'date']];
    modal(`<div class="hd"><h2 style="margin:0">${l ? 'Edit prospect' : 'Add prospect'}</h2><button class="btn sm" data-close>Close</button></div>
      <div class="form">${F.map(([k, n, ty]) => `<div><label for="lf2-${k}">${n}</label><input id="lf2-${k}" ${ty === 'date' ? 'type="date"' : ''} value="${esc(l?.[k] ?? '')}"></div>`).join('')}
      <div><label for="lf2-source">How they heard of us</label><select id="lf2-source"><option value=""></option>${SOURCES.map((s) => `<option ${l?.source === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      ${l ? `<div><label for="lf2-stage">Stage</label><select id="lf2-stage">${Object.entries(STAGE_NAMES).map(([k, n]) => `<option value="${k}" ${l.stage === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div><div class="full"><label for="lf2-lost">If lost: why</label><input id="lf2-lost" value="${esc(l.lost_reason || '')}"></div>` : ''}
      ${can('borrowers.view_all') ? `<div><label for="lf2-off">Officer</label><select id="lf2-off"><option value="">— me —</option>${META.officers.map((o) => `<option value="${o.id}" ${l?.officer_id === o.id ? 'selected' : ''}>${esc(o.full_name)}</option>`).join('')}</select></div>` : ''}</div>
      <p class="note warn" id="lf2-m" hidden></p><div class="acts"><button class="btn p" id="lf2-go">Save</button></div>`);
    $('#lf2-go').onclick = async () => {
      const body = Object.fromEntries(F.map(([k]) => [k, $('#lf2-' + k).value])); body.source = $('#lf2-source').value; body.amount_wanted = body.amount_wanted.replace(/\D/g, '');
      if (l) { body.stage = $('#lf2-stage').value; body.lost_reason = $('#lf2-lost').value; } if ($('#lf2-off')) body.officer_id = $('#lf2-off').value || null;
      try { const r = l ? await api('PUT', '/api/office/crm/leads/' + l.id, body) : await api('POST', '/api/office/crm/leads', body); closeModal(); toast('Saved'); if (!l) go('followups', r.id); else showView(); } catch (e) { $('#lf2-m').textContent = e.message; $('#lf2-m').hidden = false; }
    };
  }
  async function leadDetail(v, id) {
    const d = await api('GET', '/api/office/crm/leads/' + id), l = d.lead;
    const t = { lead_id: l.id, name: l.full_name };
    v.innerHTML = `<p><a href="#/followups">← Follow-ups</a></p><h1>${esc(l.full_name)}</h1><p class="sub">Prospect · ${esc(STAGE_NAMES[l.stage])}${l.borrower_id ? ` · <a href="#/borrowers/${l.borrower_id}">open borrower</a>` : ''}</p>
      <div class="acts" style="margin:0 0 14px">${can('crm.use') ? '<button class="btn" id="lv-ed">Edit</button><button class="btn" id="lv-log">Log a contact</button>' : ''}${can('visits.record') ? '<button class="btn" id="lv-vis">Record visit (GPS)</button>' : ''}${l.phone ? `<a class="btn" href="tel:${esc(l.phone)}">Call</a><a class="btn wa" href="${esc(K.waUrl(l.phone))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}${!l.borrower_id && can('borrowers.create') && can('crm.use') ? '<button class="btn p" id="lv-cv">Register as borrower</button>' : ''}</div>
      <div class="panel"><div class="dl">${[['Phone', fmtPh(l.phone)], ['E-mail', l.email], ['Business', l.business], ['Location', l.location], ['Heard of us', l.source], ['Interested in', l.interest], ['Amount wanted', l.amount_wanted ? tzs(l.amount_wanted) : ''], ['Next step', [l.next_action, l.next_date && fmtD(l.next_date)].filter(Boolean).join(' · ')], ['Officer', l.officer_name], ['Lost because', l.lost_reason]].filter(([, x]) => x).map(([a, b]) => `<div><span>${a}</span>${esc(b)}</div>`).join('')}</div></div>
      <div class="panel"><h2>Contacts</h2>${contactList(d.interactions)}</div><div class="panel"><h2>Visits</h2>${visitList(d.visits)}</div>`;
    if ($('#lv-ed')) $('#lv-ed').onclick = () => leadForm(l);
    if ($('#lv-log')) $('#lv-log').onclick = () => contactForm(t);
    if ($('#lv-vis')) $('#lv-vis').onclick = () => visitForm(t);
    if ($('#lv-cv')) $('#lv-cv').onclick = () => borrowerForm(null, { prefill: { full_name: l.full_name, phone: l.phone, email: l.email, biz_name: l.business, street: l.location },
      onCreated: async (r) => { try { await api('POST', `/api/office/crm/leads/${l.id}/convert`, { borrower_id: r.id }); } catch { /* ignore */ } go('borrowers', r.id); } });
  }

  // ---------------------------------------------------------------- field visits
  VIEWS.visits = async (v) => {
    const f = JSON.parse(sessionStorage.getItem('kw_vf') || '{}');
    const all = can('visits.view_all');
    const d = await api('GET', `/api/office/visits?from=${f.from || ''}&to=${f.to || ''}&user=${all ? f.user || '' : ''}`);
    const far = d.rows.filter((x) => x.from_home_m > 500).length;
    v.innerHTML = `<h1>Field visits (GPS)</h1><p class="sub">Every visit is saved with the phone's GPS position and the server's time. ${all ? 'You see all staff.' : 'You see your own visits.'}</p>
      <div class="acts" style="margin:0 0 12px"><label class="hint" for="vv-f">From</label><input id="vv-f" type="date" value="${d.from}" style="max-width:170px"><label class="hint" for="vv-t">to</label><input id="vv-t" type="date" value="${d.to}" style="max-width:170px">
        ${all ? `<select id="vv-u" style="max-width:220px"><option value="">All staff</option>${META.officers.map((o) => `<option value="${o.id}" ${String(f.user) === String(o.id) ? 'selected' : ''}>${esc(o.full_name)}</option>`).join('')}</select>` : ''}<button class="btn" id="vv-go">Show</button>${can('visits.record') ? '<button class="btn p" id="vv-new">+ Record a visit</button>' : ''}</div>
      <div class="kpis"><div class="kpi"><div class="l">Visits</div><div class="v">${d.rows.length}</div></div><div class="kpi ${far ? 'hot' : ''}"><div class="l">Over 500 m from saved home</div><div class="v">${far}</div></div></div>
      <div class="panel">${visitList(d.rows, true)}</div><p class="hint">GPS can be wrong indoors and can be faked with special apps. Check visits far from the saved home location.</p>`;
    $('#vv-go').onclick = () => { sessionStorage.setItem('kw_vf', JSON.stringify({ from: $('#vv-f').value, to: $('#vv-t').value, user: $('#vv-u')?.value || '' })); showView(); };
    if ($('#vv-new')) $('#vv-new').onclick = () => pickBorrower('Record a visit for…', (b) => visitForm({ borrower_id: b.id, name: `${b.full_name} · ${b.acct_no}` }, { home: can('borrowers.edit') }));
  };
  function pickBorrower(title, then) {
    modal(`<div class="hd"><h2 style="margin:0">${esc(title)}</h2><button class="btn sm" data-close>Close</button></div><div class="acts" style="margin:0"><input id="pk-q" placeholder="Account number, name or phone"><button class="btn" id="pk-go">Find</button></div><div id="pk-r"></div><p class="hint">For a prospect, open it under Follow-ups.</p>`, { small: true });
    const find = async () => { const q = $('#pk-q').value; const [a, b] = await Promise.all([canAny('borrowers.view_all', 'borrowers.create', 'borrowers.edit', 'loans.create') ? api('GET', '/api/office/borrowers?q=' + encodeURIComponent(q)) : [], can('payments.record') ? api('GET', '/api/office/lookup?q=' + encodeURIComponent(q)) : []]);
      const seen = new Map(); [...a, ...b].forEach((x) => seen.set(x.id, x)); const rows = [...seen.values()].slice(0, 15);
      $('#pk-r').innerHTML = rows.length ? rows.map((x) => `<button class="btn" style="display:block;width:100%;text-align:left;margin-top:6px" data-pk2="${x.id}">${esc(x.full_name)} · ${esc(x.acct_no)}</button>`).join('') : '<p class="hint">Nothing found.</p>';
      $$('[data-pk2]').forEach((el) => (el.onclick = () => then(rows.find((x) => x.id === Number(el.dataset.pk2))))); };
    $('#pk-go').onclick = find; $('#pk-q').onkeydown = (e) => { if (e.key === 'Enter') find(); };
  }

  // ---------------------------------------------------------------- expenses
  VIEWS.expenses = async (v) => {
    const f = JSON.parse(sessionStorage.getItem('kw_ef') || '{}');
    const d = await api('GET', `/api/office/expenses?from=${f.from || ''}&to=${f.to || ''}`);
    const posted = d.rows.filter((e) => e.status === 'posted'), total = posted.reduce((a, e) => a + e.amount, 0);
    const byCat = {}; posted.forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + e.amount; });
    v.innerHTML = `<h1>Expenses</h1><p class="sub">${can('finance.view') ? 'All company expenses.' : 'The expenses you recorded.'} Recorded expenses cannot be edited or deleted; a second person can void a mistake.</p>
      <div class="acts" style="margin:0 0 12px"><label class="hint" for="ex-f">From</label><input id="ex-f" type="date" value="${d.from}" style="max-width:170px"><label class="hint" for="ex-t">to</label><input id="ex-t" type="date" value="${d.to}" style="max-width:170px"><button class="btn" id="ex-go">Show</button>${can('expenses.record') ? '<button class="btn p" id="ex-new">+ Record expense</button>' : ''}</div>
      <div class="kpis"><div class="kpi"><div class="l">Total ${fmtD(d.from)} – ${fmtD(d.to)}</div><div class="v">${tzs(total)}</div></div>${Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, x]) => `<div class="kpi"><div class="l">${esc(c)}</div><div class="v">${tzs(x)}</div></div>`).join('')}</div>
      <div class="panel">${d.rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>No.</th><th>Date</th><th>Category</th><th>Paid for</th><th>Channel</th><th class="n">Amount</th><th>Status</th><th></th></tr></thead><tbody>${d.rows.map((e) => `<tr><td data-l="No.">${esc(e.exp_no)}<div class="hint">by ${esc(e.recorded_by_name || '')}</div></td><td data-l="Date">${fmtD(e.spent_on)}</td><td data-l="Category">${esc(e.category)}</td><td data-l="Paid for">${esc(e.description || '')}${e.payee ? `<div class="hint">to ${esc(e.payee)}</div>` : ''}</td><td data-l="Channel">${esc(e.channel)}${e.ref ? `<div class="hint">${esc(e.ref)}</div>` : ''}</td><td data-l="Amount" class="n">${tzs(e.amount)}</td><td data-l="Status">${e.status === 'void' ? `<span class="pill mute">void</span><div class="hint">${esc(e.void_reason)}</div>` : '<span class="pill ok">posted</span>'}</td><td>${e.status === 'posted' && e.source === 'manual' && can('finance.view') && (e.recorded_by !== U().id || U().is_ceo) ? `<button class="btn sm" data-void="${e.id}">Void</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No expenses in this period.</div>'}</div>`;
    $('#ex-go').onclick = () => { sessionStorage.setItem('kw_ef', JSON.stringify({ from: $('#ex-f').value, to: $('#ex-t').value })); showView(); };
    $$('[data-void]', v).forEach((b) => (b.onclick = async () => { const why = prompt('Why is this expense void?'); if (!why) return; try { await api('POST', `/api/office/expenses/${b.dataset.void}/void`, { reason: why }); toast('Voided'); showView(); } catch (e) { toast(e.message); } }));
    if ($('#ex-new')) $('#ex-new').onclick = () => {
      modal(`<div class="hd"><h2 style="margin:0">Record expense</h2><button class="btn sm" data-close>Close</button></div><div class="form">
        <div><label for="xf-c">Category</label><select id="xf-c">${d.categories.filter((c) => c !== 'Salaries & wages').map((c) => `<option>${esc(c)}</option>`).join('')}</select></div><div><label for="xf-a">Amount (TZS)</label><input id="xf-a" inputmode="numeric"></div>
        <div><label for="xf-ch">Paid by</label><select id="xf-ch"><option value="cash">Cash</option><option value="mobile">Mobile money</option><option value="bank">Bank</option></select></div><div><label for="xf-r">Transaction or receipt reference</label><input id="xf-r"></div>
        <div><label for="xf-d">Date paid</label><input id="xf-d" type="date" value="${new Date().toISOString().slice(0, 10)}"></div><div><label for="xf-p">Paid to</label><input id="xf-p"></div><div class="full"><label for="xf-ds">What was it for</label><input id="xf-ds"></div></div>
        <p class="hint">Keep the paper receipt; write this expense number on it.</p><p class="note warn" id="xf-m" hidden></p><div class="acts"><button class="btn p" id="xf-go">Save</button></div>`, { small: true });
      $('#xf-go').onclick = async () => { try { const r = await api('POST', '/api/office/expenses', { category: $('#xf-c').value, amount: $('#xf-a').value.replace(/\D/g, ''), channel: $('#xf-ch').value, ref: $('#xf-r').value, spent_on: $('#xf-d').value, payee: $('#xf-p').value, description: $('#xf-ds').value }); closeModal(); toast('Saved as ' + r.exp_no); showView(); } catch (e) { $('#xf-m').textContent = e.message; $('#xf-m').hidden = false; } };
    };
  };

  // ---------------------------------------------------------------- profit & loss
  VIEWS.pnl = async (v) => {
    const f = JSON.parse(sessionStorage.getItem('kw_pf') || '{}');
    const p = await api('GET', `/api/office/finance/pnl?from=${f.from || ''}&to=${f.to || ''}`);
    const row = (l, x, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="n">${tzs(x)}</td></tr>`;
    const max = Math.max(1, ...p.months.flatMap((m) => [m.income, m.expenses]));
    const t = new Date(); const ymd = (d) => d.toISOString().slice(0, 10);
    const presets = { 'This month': [ymd(new Date(Date.UTC(t.getFullYear(), t.getMonth(), 1))), ymd(t)], 'Last month': [ymd(new Date(Date.UTC(t.getFullYear(), t.getMonth() - 1, 1))), ymd(new Date(Date.UTC(t.getFullYear(), t.getMonth(), 0)))], 'This year': [`${t.getFullYear()}-01-01`, ymd(t)] };
    v.innerHTML = `<h1>Profit & loss</h1><p class="sub">${fmtD(p.from)} – ${fmtD(p.to)} · cash basis: income is counted when it is received</p>
      <div class="acts" style="margin:0 0 12px">${Object.keys(presets).map((k) => `<button class="btn sm" data-pre="${k}">${k}</button>`).join('')}<input id="pl-f" type="date" value="${p.from}" style="max-width:170px" aria-label="From"><input id="pl-t" type="date" value="${p.to}" style="max-width:170px" aria-label="To"><button class="btn" id="pl-go">Show</button><button class="btn" id="pl-pr">Print</button></div>
      <div class="kpis"><div class="kpi"><div class="l">Income</div><div class="v">${tzs(p.income.total)}</div></div><div class="kpi"><div class="l">Expenses${p.write_offs ? ' and write-offs' : ''}</div><div class="v">${tzs(p.expenses.total + p.write_offs)}</div></div><div class="kpi ${p.net < 0 ? 'hot' : ''}"><div class="l">${p.net < 0 ? 'Net loss' : 'Net profit'}</div><div class="v">${tzs(p.net)}</div></div><div class="kpi"><div class="l">Loans outstanding now</div><div class="v">${tzs(p.portfolio.bal)}</div><div class="hint">${p.portfolio.n} loans</div></div></div>
      <div class="grid"><div class="panel"><h2>Statement</h2><table><tbody>
        <tr><th colspan="2">Income</th></tr>${row('Interest received', p.income.interest)}${row('Late penalties received', p.income.penalties)}${row('Processing fees', p.income.fees)}${row('<b>Total income</b>', p.income.total)}
        <tr><th colspan="2">Expenses</th></tr>${p.expenses.by_category.map((e) => row(esc(e.category), e.total)).join('') || '<tr><td colspan="2" class="hint">No expenses</td></tr>'}${p.write_offs ? row('Loans written off (principal)', p.write_offs) : ''}${row('<b>Total expenses</b>', p.expenses.total + p.write_offs)}
        <tr><th>${p.net < 0 ? 'Net loss' : 'Net profit'}</th><th class="n">${tzs(p.net)}</th></tr></tbody></table></div>
      <div class="panel"><h2>Cash flow</h2><table><tbody>${row('Repayments received', p.cash.collected)}${row('Loans paid out (after fees and top-up clearing)', -p.cash.disbursed)}${row('Expenses paid', -p.cash.expenses)}<tr><th>Net cash</th><th class="n">${tzs(p.cash.net)}</th></tr></tbody></table>
        <p class="hint">Principal repaid is not profit: it is the company's own money coming back. Only interest, penalties and fees are income.</p></div></div>
      <div class="panel"><h2>Last 6 months</h2><div class="legend" style="display:flex;gap:16px;font-size:13px;margin-bottom:6px"><span><span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:#1f6fb5;vertical-align:-1px"></span> Income</span><span><span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:#c96a1b;vertical-align:-1px"></span> Expenses</span></div>
        <svg viewBox="0 0 600 230" role="img" aria-label="Income and expenses per month" style="width:100%;height:auto"><line x1="10" y1="180" x2="590" y2="180" stroke="#d9dde5"/>${p.months.map((m, i) => { const x = 22 + i * 96, hi = Math.round((m.income / max) * 150), he = Math.round((m.expenses / max) * 150);
          return `<g><rect x="${x}" y="${180 - hi}" width="30" height="${hi}" rx="4" fill="#1f6fb5"><title>${m.month} income: ${tzs(m.income)}</title></rect><rect x="${x + 32}" y="${180 - he}" width="30" height="${he}" rx="4" fill="#c96a1b"><title>${m.month} expenses: ${tzs(m.expenses)}</title></rect>
          <text x="${x + 31}" y="198" text-anchor="middle" font-size="13" fill="#5a6273">${m.month.slice(5)}/${m.month.slice(2, 4)}</text><text x="${x + 31}" y="216" text-anchor="middle" font-size="12" fill="${m.net < 0 ? '#b42318' : '#121722'}">${m.net < 0 ? '−' : ''}${Math.abs(Math.round(m.net / 1000)).toLocaleString()}k</text></g>`; }).join('')}</svg><p class="hint">The figure under each month is its profit or loss.</p></div>`;
    $$('[data-pre]', v).forEach((b) => (b.onclick = () => { const [a, z] = presets[b.dataset.pre]; sessionStorage.setItem('kw_pf', JSON.stringify({ from: a, to: z })); showView(); }));
    $('#pl-go').onclick = () => { sessionStorage.setItem('kw_pf', JSON.stringify({ from: $('#pl-f').value, to: $('#pl-t').value })); showView(); };
    $('#pl-pr').onclick = () => print();
  };

  // ---------------------------------------------------------------- payroll
  const MONTHS = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  VIEWS.payroll = async (v, id) => {
    if (id) return payrollRun(v, id);
    const [emps, runs] = await Promise.all([api('GET', '/api/office/payroll/employees'), api('GET', '/api/office/payroll/runs')]);
    const nextM = new Date().toISOString().slice(0, 7);
    v.innerHTML = `<h1>Payroll</h1><p class="sub">Salaries are visible only to payroll staff and the CEO. Each person sees their own payslip under My account.</p>
      <div class="panel"><h2>Payroll by month</h2><div class="acts" style="margin:0 0 10px"><input id="pr-m" type="month" value="${nextM}" style="max-width:200px" aria-label="Month"><button class="btn p" id="pr-new">Prepare payroll</button></div>
        ${runs.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Month</th><th class="n">Staff</th><th class="n">Net pay</th><th class="n">Cost to company</th><th>Status</th></tr></thead><tbody>${runs.map((r) => `<tr class="click" data-go="payroll/${r.id}"><td data-l="Month">${MONTHS(r.month)}</td><td data-l="Staff" class="n">${r.totals.employees}</td><td data-l="Net" class="n">${tzs(r.totals.net)}</td><td data-l="Cost" class="n">${tzs(r.totals.employer_cost)}</td><td data-l="Status">${r.status === 'draft' ? '<span class="pill wait">draft</span>' : r.status === 'approved' ? '<span class="pill info">approved</span>' : '<span class="pill ok">paid</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No payroll yet.</div>'}</div>
      <div class="panel"><h2>Salaries</h2><p class="hint" style="margin-top:-6px">Only <b>active</b> employees with a salary are included in payroll. Add employees under Staff onboarding.</p>${emps.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Employee</th><th class="n">Basic</th><th class="n">Allowances</th><th class="n">Net (estimate)</th><th>Paid to</th><th>Status</th></tr></thead><tbody>${emps.map((e) => `<tr class="click" data-sal="${e.id}"><td data-l="Employee">${esc(e.full_name)}<div class="hint">${esc(e.emp_no)} · ${esc(e.position || '')}</div></td><td data-l="Basic" class="n">${tzs(e.basic_salary)}</td><td data-l="Allowances" class="n">${tzs(e.allowances)}</td><td data-l="Net" class="n">${tzs(e.preview.net)}</td><td data-l="Paid to">${esc(e.pay_channel || '')} ${esc(e.bank_name || '')}<div class="hint">${esc(e.bank_account || '—')}</div></td><td data-l="Status">${pill(e.status)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No employees yet.</div>'}</div>`;
    bindGo(v);
    $('#pr-new').onclick = async () => { try { const r = await api('POST', '/api/office/payroll/runs', { month: $('#pr-m').value }); toast('Draft prepared'); go('payroll', r.id); } catch (e) { toast(e.message); } };
    $$('[data-sal]', v).forEach((tr) => (tr.onclick = () => salaryForm(emps.find((e) => e.id === Number(tr.dataset.sal)))));
  };
  function salaryForm(e) {
    modal(`<div class="hd"><div><h2 style="margin:0">${esc(e.full_name)}</h2><div class="hint">${esc(e.emp_no)}</div></div><button class="btn sm" data-close>Close</button></div><div class="form">
      <div><label for="sf-b">Basic salary per month (TZS)</label><input id="sf-b" inputmode="numeric" value="${e.basic_salary || ''}"></div><div><label for="sf-a">Fixed allowances per month (TZS)</label><input id="sf-a" inputmode="numeric" value="${e.allowances || 0}"></div>
      <div><label for="sf-c">Salary paid by</label><select id="sf-c">${[['bank', 'Bank'], ['mobile', 'Mobile money'], ['cash', 'Cash']].map(([k, n]) => `<option value="${k}" ${e.pay_channel === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div><div><label for="sf-bn">Bank or network</label><input id="sf-bn" value="${esc(e.bank_name || '')}"></div>
      <div><label for="sf-ac">Account or mobile number</label><input id="sf-ac" value="${esc(e.bank_account || '')}"></div><div><label for="sf-n">NSSF membership number</label><input id="sf-n" value="${esc(e.nssf_no || '')}"></div>
      <div><label for="sf-ct">Contract</label><select id="sf-ct">${[['permanent', 'Permanent'], ['fixed_term', 'Fixed term'], ['probation', 'Probation'], ['casual', 'Casual']].map(([k, n]) => `<option value="${k}" ${e.contract_type === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div><div><label for="sf-l">Annual leave days</label><input id="sf-l" inputmode="numeric" value="${e.leave_days ?? 28}"></div></div>
      <p class="note warn" id="sf-m" hidden></p><div class="acts"><button class="btn p" id="sf-go">Save</button></div>`, { small: true });
    $('#sf-go').onclick = async () => { try { await api('PUT', '/api/office/payroll/employees/' + e.id, { basic_salary: $('#sf-b').value.replace(/\D/g, ''), allowances: $('#sf-a').value.replace(/\D/g, ''), pay_channel: $('#sf-c').value, bank_name: $('#sf-bn').value, bank_account: $('#sf-ac').value, nssf_no: $('#sf-n').value, contract_type: $('#sf-ct').value, leave_days: $('#sf-l').value }); closeModal(); toast('Saved'); showView(); } catch (x) { $('#sf-m').textContent = x.message; $('#sf-m').hidden = false; } };
  }
  const slipHtml = (s, month, co) => `<div class="slip" style="border:1px solid var(--line);border-radius:10px;padding:14px;margin:10px 0;break-inside:avoid"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>${esc(co.name || '')}</b><span>Payslip · ${MONTHS(month)}</span></div>
    <p style="margin:6px 0">${esc(s.full_name || U().full_name)} ${s.emp_no ? '· ' + esc(s.emp_no) : ''} ${s.position ? '· ' + esc(s.position) : ''}</p><table><tbody>
    <tr><td>Basic salary</td><td class="n">${tzs(s.basic)}</td></tr><tr><td>Allowances</td><td class="n">${tzs(s.allowances)}</td></tr><tr><th>Gross pay</th><th class="n">${tzs(s.gross)}</th></tr>
    <tr><td>NSSF (employee)</td><td class="n">−${tzs(s.nssf_ee)}</td></tr><tr><td>PAYE (tax on ${tzs(s.taxable)})</td><td class="n">−${tzs(s.paye)}</td></tr>${s.advance ? `<tr><td>Salary advance</td><td class="n">−${tzs(s.advance)}</td></tr>` : ''}${s.other_ded ? `<tr><td>Other deductions${s.note ? ' (' + esc(s.note) + ')' : ''}</td><td class="n">−${tzs(s.other_ded)}</td></tr>` : ''}
    <tr><th>Net pay</th><th class="n">${tzs(s.net)}</th></tr></tbody></table><p class="hint">Employer also pays: NSSF ${tzs(s.nssf_er)} · WCF ${tzs(s.wcf)}${s.sdl ? ' · SDL ' + tzs(s.sdl) : ''}</p></div>`;
  async function payrollRun(v, id) {
    const d = await api('GET', '/api/office/payroll/runs/' + id), r = d.run, t = r.totals;
    v.innerHTML = `<p><a href="#/payroll">← Payroll</a></p><h1>Payroll ${MONTHS(r.month)} ${r.status === 'draft' ? '<span class="pill wait">draft</span>' : r.status === 'approved' ? '<span class="pill info">approved</span>' : '<span class="pill ok">paid</span>'}</h1>
      <p class="sub">Prepared by ${esc(r.prepared_by_name)}${r.approved_by ? ` · approved by ${esc(r.approved_by_name)} ${fmtT(r.approved_at)}` : ''}${r.paid_on ? ` · paid ${fmtD(r.paid_on)}` : ''}</p>
      <div class="kpis"><div class="kpi"><div class="l">Net pay to staff</div><div class="v">${tzs(t.net)}</div><div class="hint">${t.employees} people</div></div><div class="kpi"><div class="l">PAYE${t.sdl ? ' + SDL' : ''} to TRA by the 7th</div><div class="v">${tzs(t.paye + t.sdl)}</div></div><div class="kpi"><div class="l">NSSF (10% + 10%)</div><div class="v">${tzs(t.nssf_ee + t.nssf_er)}</div></div><div class="kpi"><div class="l">WCF</div><div class="v">${tzs(t.wcf)}</div></div><div class="kpi"><div class="l">Cost to company</div><div class="v">${tzs(t.employer_cost)}</div></div></div>
      <div class="acts" style="margin:0 0 12px">${r.status === 'draft' ? `<button class="btn" id="rn-rb">Rebuild from current salaries</button>${U().is_ceo ? '<button class="btn p" id="rn-ok">Approve payroll</button>' : '<span class="hint">The CEO approves payroll.</span>'}` : ''}${r.status === 'approved' ? '<button class="btn p" id="rn-pd">Mark as paid</button>' : ''}<button class="btn" id="rn-pr">Print payslips</button></div>
      <div class="panel"><div class="scroll"><table class="stack"><thead><tr><th>Employee</th><th class="n">Gross</th><th class="n">NSSF</th><th class="n">PAYE</th><th class="n">Other</th><th class="n">Net</th><th>Pay to</th>${r.status === 'draft' ? '<th></th>' : ''}</tr></thead><tbody>${d.slips.map((s) => `<tr><td data-l="Employee">${esc(s.full_name)}<div class="hint">${esc(s.emp_no)}</div></td><td data-l="Gross" class="n">${tzs(s.gross)}</td><td data-l="NSSF" class="n">${tzs(s.nssf_ee)}</td><td data-l="PAYE" class="n">${tzs(s.paye)}</td><td data-l="Other" class="n">${tzs(s.advance + s.other_ded)}</td><td data-l="Net" class="n"><b>${tzs(s.net)}</b></td><td data-l="Pay to">${esc(s.bank_name || s.pay_channel || '')}<div class="hint">${esc(s.bank_account || '')}</div></td>${r.status === 'draft' ? `<td><button class="btn sm" data-sl="${s.id}">Adjust</button></td>` : ''}</tr>`).join('') || '<tr><td colspan="8" class="hint">No payslips. Give active employees a salary, then rebuild.</td></tr>'}</tbody></table></div></div>
      <p class="hint">Rates used: NSSF ${d.rates.nssf_employee_pct}% + ${d.rates.nssf_employer_pct}%, WCF ${d.rates.wcf_pct}%, SDL ${d.rates.sdl_applies ? d.rates.sdl_pct + '%' : 'not applied'}; PAYE monthly bands from Settings. Confirm them with your accountant or TRA.</p>`;
    const act = async (url, body, msg) => { try { await api('POST', url, body); toast(msg); showView(); } catch (e) { toast(e.message); } };
    if ($('#rn-rb')) $('#rn-rb').onclick = () => { if (confirm('Rebuild? Adjustments to individual payslips will be lost.')) act(`/api/office/payroll/runs/${r.id}/refresh`, {}, 'Rebuilt'); };
    if ($('#rn-ok')) $('#rn-ok').onclick = () => { if (confirm(`Approve payroll for ${MONTHS(r.month)}: net ${tzs(t.net)} to ${t.employees} staff? It cannot be changed afterwards.`)) act(`/api/office/payroll/runs/${r.id}/approve`, {}, 'Approved'); };
    if ($('#rn-pd')) $('#rn-pd').onclick = () => { const dte = prompt('Date the salaries were paid (YYYY-MM-DD)', new Date().toISOString().slice(0, 10)); if (dte) act(`/api/office/payroll/runs/${r.id}/paid`, { paid_on: dte }, 'Marked as paid; the cost is now in Expenses'); };
    $('#rn-pr').onclick = () => { modal(`<div class="hd"><h2 style="margin:0">Payslips ${MONTHS(r.month)}</h2><button class="btn sm" data-close>Close</button></div><div class="acts"><button class="btn p" id="ps-pr">Print</button></div>${d.slips.map((s) => slipHtml(s, r.month, INFO.company)).join('')}`); $('#ps-pr').onclick = () => print(); };
    $$('[data-sl]', v).forEach((b) => (b.onclick = () => { const s = d.slips.find((x) => x.id === Number(b.dataset.sl));
      modal(`<div class="hd"><div><h2 style="margin:0">${esc(s.full_name)}</h2><div class="hint">Basic ${tzs(s.basic)} · this month only</div></div><button class="btn sm" data-close>Close</button></div><div class="form">
        <div><label for="sa-a">Allowances this month (TZS)</label><input id="sa-a" inputmode="numeric" value="${s.allowances}"></div><div><label for="sa-v">Salary advance to recover (TZS)</label><input id="sa-v" inputmode="numeric" value="${s.advance}"></div>
        <div><label for="sa-o">Other deductions (TZS)</label><input id="sa-o" inputmode="numeric" value="${s.other_ded}"></div><div><label for="sa-n">Reason for other deductions</label><input id="sa-n" value="${esc(s.note || '')}"></div></div>
        <p class="note warn" id="sa-m" hidden></p><div class="acts"><button class="btn p" id="sa-go">Save</button></div>`, { small: true });
      $('#sa-go').onclick = async () => { try { await api('PUT', `/api/office/payroll/runs/${r.id}/slips/${s.id}`, { allowances: $('#sa-a').value.replace(/\D/g, ''), advance: $('#sa-v').value.replace(/\D/g, ''), other_ded: $('#sa-o').value.replace(/\D/g, ''), note: $('#sa-n').value }); closeModal(); toast('Saved'); showView(); } catch (e) { $('#sa-m').textContent = e.message; $('#sa-m').hidden = false; } }; }));
  }

  // ---------------------------------------------------------------- leave
  const leavePill = (s) => ({ pending: '<span class="pill wait">waiting</span>', approved: '<span class="pill ok">approved</span>', rejected: '<span class="pill bad">refused</span>', cancelled: '<span class="pill mute">cancelled</span>' }[s] || '');
  VIEWS.leave = async (v) => {
    const rows = await api('GET', '/api/office/leave');
    v.innerHTML = `<h1>Staff leave</h1><p class="sub">Staff ask for leave under My account. You cannot decide your own.</p><div class="panel">${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th class="n">Days</th><th>Annual used this year</th><th>Status</th><th></th></tr></thead><tbody>${rows.map((l) => `<tr><td data-l="Employee">${esc(l.full_name)}<div class="hint">${esc(l.emp_no)}</div></td><td data-l="Type">${esc(l.kind)}${l.reason ? `<div class="hint">${esc(l.reason)}</div>` : ''}</td><td data-l="Dates">${fmtD(l.start_date)} – ${fmtD(l.end_date)}</td><td data-l="Days" class="n">${l.days}</td><td data-l="Used">${l.used} of ${l.leave_days ?? 28}</td><td data-l="Status">${leavePill(l.status)}${l.decision_note ? `<div class="hint">${esc(l.decision_note)}</div>` : ''}</td><td style="white-space:nowrap">${l.status === 'pending' && l.user_id !== U().id ? `<button class="btn sm p" data-lv="${l.id}" data-ok="1">Approve</button> <button class="btn sm d" data-lv="${l.id}" data-ok="0">Refuse</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No leave requests.</div>'}</div>`;
    $$('[data-lv]', v).forEach((b) => (b.onclick = async () => { const ok = b.dataset.ok === '1'; const note = ok ? '' : prompt('Reason for refusing'); if (!ok && !note) return; try { await api('POST', `/api/office/leave/${b.dataset.lv}/decide`, { approve: ok, note }); toast('Saved'); showView(); } catch (e) { toast(e.message); } }));
  };
  async function myHr(el) {
    const [slips, lv] = await Promise.all([api('GET', '/api/office/my/payslips'), api('GET', '/api/office/my/leave')]);
    el.innerHTML = `<div class="panel"><h2>My payslips</h2>${slips.length ? `<div class="acts">${slips.map((s) => `<button class="btn sm" data-ms="${s.id}">${MONTHS(s.month)} · ${tzs(s.net)}</button>`).join('')}</div>` : '<p class="hint">No payslips yet.</p>'}</div>
      <div class="panel"><h2>My leave</h2>${lv.linked ? `<p>Annual leave ${lv.year}: <b>${lv.used}</b> of ${lv.entitled} days used.</p><div class="form"><div><label for="ml-k">Type</label><select id="ml-k">${lv.kinds.map((k) => `<option>${esc(k)}</option>`).join('')}</select></div><div><label for="ml-a">First day</label><input id="ml-a" type="date"></div><div><label for="ml-b">Last day</label><input id="ml-b" type="date"></div><div><label for="ml-r">Reason (optional)</label><input id="ml-r"></div></div><p class="note warn" id="ml-m" hidden></p><div class="acts"><button class="btn p" id="ml-go">Ask for leave</button></div>
        ${lv.rows.length ? `<div class="scroll"><table class="stack"><tbody>${lv.rows.map((l) => `<tr><td data-l="Type">${esc(l.kind)}</td><td data-l="Dates">${fmtD(l.start_date)} – ${fmtD(l.end_date)} (${l.days} days)</td><td data-l="Status">${leavePill(l.status)}${l.decision_note ? `<div class="hint">${esc(l.decision_note)}</div>` : ''}</td><td>${l.status === 'pending' ? `<button class="btn sm" data-lc="${l.id}">Cancel</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}` : '<p class="hint">Your login is not linked to an employee record yet. Ask HR.</p>'}</div>`;
    $$('[data-ms]', el).forEach((b) => (b.onclick = () => { const s = slips.find((x) => x.id === Number(b.dataset.ms)); modal(`<div class="hd"><h2 style="margin:0">Payslip</h2><button class="btn sm" data-close>Close</button></div>${slipHtml(s, s.month, INFO.company)}<div class="acts"><button class="btn p" id="ms-pr">Print</button></div>`, { small: true }); $('#ms-pr').onclick = () => print(); }));
    if ($('#ml-go')) $('#ml-go').onclick = async () => { try { await api('POST', '/api/office/my/leave', { kind: $('#ml-k').value, start_date: $('#ml-a').value, end_date: $('#ml-b').value, reason: $('#ml-r').value }); toast('Sent for approval'); myHr(el); } catch (e) { $('#ml-m').textContent = e.message; $('#ml-m').hidden = false; } };
    $$('[data-lc]', el).forEach((b) => (b.onclick = async () => { try { await api('POST', `/api/office/my/leave/${b.dataset.lc}/cancel`, {}); myHr(el); } catch (e) { toast(e.message); } }));
  }

  // ================================================================== router
  let shellReady = false;
  async function route() {
    const [, view = '', param = null] = (location.hash.replace(/^#/, '') || '/').split('/');
    const u = U();
    closeModal();
    if (view === 'reset') { shellReady = false; return reset(); }
    if (!u || u.kind !== 'staff') {
      shellReady = false;
      if (u?.kind === 'customer') { $('#root').innerHTML = card('This is the staff portal', 'You are signed in as a customer.', '<div class="acts"><a class="btn p" href="/#/akaunti">Go to my account</a><button class="btn" id="so">Sign out</button></div>'); bindLang(); $('#so').onclick = async () => { await K.signOut(); route(); }; return; }
      if (view === 'register') return register(false);
      if (view === 'admin-register') return register(true);
      return signIn(view === 'admin' || view === 'adminportal');
    }
    if (u.status !== 'active') { shellReady = false; return pendingScreen(); }
    if (K.session.require_mfa && !u.mfa_ok) { shellReady = false; return mfaScreen(); }
    if (!u.within_hours) { shellReady = false; $('#root').innerHTML = card('Outside working hours', 'Staff access is closed now (Dar es Salaam time). Ask the CEO if you need access.', '<button class="btn" id="so">Sign out</button>'); $('#so').onclick = async () => { await K.signOut(); route(); }; return; }
    if (!META) META = await api('GET', '/api/office/meta').then((m) => ({ ...m, check_count: Object.keys(m.check_names).length }));
    const wantAdmin = sessionStorage.getItem('kw_admin') === '1'; sessionStorage.removeItem('kw_admin');
    VIEW = ['', 'login', 'admin', 'register', 'admin-register'].includes(view) ? (wantAdmin || view === 'admin' ? 'adminportal' : 'dashboard') : view;
    PARAM = param;
    if (!can('staff.manage') && VIEW === 'adminportal') VIEW = 'dashboard';
    if (`#/${VIEW}${PARAM ? '/' + PARAM : ''}` !== location.hash) history.replaceState(null, '', `#/${VIEW}${PARAM ? '/' + PARAM : ''}`);
    if (!shellReady) { shell(); shellReady = true; }
    showView();
  }
  addEventListener('hashchange', route);
  (async () => {
    try { [INFO] = await Promise.all([api('GET', '/api/public/info'), K.loadSession()]); } catch (e) { $('#root').innerHTML = `<div class="wrap"><p class="note warn">${esc(e.message)}</p></div>`; return; }
    if (K.session.user?.kind === 'staff') K.idleWatch(K.session.idle_minutes || 15, async () => { await K.signOut(); location.hash = '#/login'; location.reload(); });
    route();
    K.track('visit');
  })();
})();
