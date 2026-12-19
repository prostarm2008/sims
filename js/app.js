/* =====================================================================
   SIMS shell – boot, sign-in, role navigation, router, global search,
   notifications, session timeout.
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS, C = window.SIMS_CONFIG, U = S.ui, h = U.h;
  var root = document.getElementById('root');
  S.views = S.views || {};
  S.open = S.open || {};
  var current = null, params = {}, unsubTimer = null;

  /* ---------------- navigation model ---------------- */
  var ALL = ['HO_ADMIN', 'HO_TRCE', 'SPARE_DISPATCHER', 'TRCE_ENGINEER', 'BRANCH_TRCE', 'BRANCH_TEAM', 'ENGINEER', 'HELPDESK'];
  var STAFF = ['HO_ADMIN', 'HO_TRCE', 'BRANCH_TRCE', 'BRANCH_TEAM'];
  var COMP = ['HO_TRCE', 'TRCE_ENGINEER', 'BRANCH_TRCE'];   // Components Inventory: these three roles only
  var DSPV = ['SPARE_DISPATCHER', 'HO_TRCE', 'HO_ADMIN'];    // dispatch screens (only the Spare Dispatcher dispatches)
  // Components Inventory is central at HO TRCE – Mumbai: HO TRCE Pune / Ahmedabad see no component stock and do not inward or transfer
  function central(u) { return S.compCentral ? S.compCentral(u) : true; }
  function compIn(u) { return S.compInwardStores ? S.compInwardStores(u).length > 0 : true; }
  function compUser(u) { return u.role !== 'HO_TRCE' || central(u); }
  S.NAV = [
    { group: 'Overview', items: [['dashboard', 'Dashboard', 'dash', ALL], ['alerts', 'Alerts & reminders', 'alert', STAFF.concat(['HELPDESK', 'TRCE_ENGINEER'])]] },
    { group: 'Spare flow', items: [['request-new', 'Raise spare request', 'plus', ['BRANCH_TEAM', 'BRANCH_TRCE', 'ENGINEER', 'HELPDESK', 'HO_ADMIN']], ['requests', 'Spare requests', 'list', ALL], ['approvals', 'HO approvals', 'approve', ['HO_TRCE', 'HO_ADMIN']],
      ['pending-dispatch', 'Pending dispatch', 'truck', DSPV], ['dispatch-register', 'Dispatch register', 'list', DSPV],
      ['dispatch', 'Stock transfer', 'swap', ['HO_TRCE', 'BRANCH_TRCE']], ['receive', 'Receive stock', 'inbox', ['HO_TRCE', 'BRANCH_TEAM']], ['issue', 'Issue spare', 'check', ['BRANCH_TEAM']]] },
    { group: 'Faulty & repair', items: [['faulty', 'Faulty returns', 'refresh', ALL.filter(function (r) { return r !== 'SPARE_DISPATCHER'; })],
      ['dfr-send', 'Send faulty for repair', 'send', ['ENGINEER', 'BRANCH_TEAM', 'HO_ADMIN']], ['dfr', 'Direct repair & return', 'swap', ['ENGINEER', 'BRANCH_TEAM', 'BRANCH_TRCE', 'HO_TRCE', 'TRCE_ENGINEER', 'HO_ADMIN', 'HELPDESK']], ['repair', 'Repair bench', 'wrench', ['BRANCH_TRCE', 'HO_TRCE', 'TRCE_ENGINEER']], ['scrap', 'Scrap', 'trash', ['HO_ADMIN', 'HO_TRCE']]] },
    { group: 'Inventory', items: [['stock', 'Stock ledger', 'box', STAFF.concat(['HELPDESK', 'TRCE_ENGINEER', 'SPARE_DISPATCHER'])], ['grn', 'Receive new (GRN)', 'download', ['HO_TRCE', 'HO_ADMIN']], ['count', 'Stock count', 'clipboard', ['HO_TRCE', 'BRANCH_TRCE', 'HO_ADMIN']], ['adjustments', 'Adjustments', 'swap', ['HO_TRCE', 'BRANCH_TRCE', 'HO_ADMIN']], ['forecast', 'Demand forecast', 'trend', ['HO_ADMIN', 'HO_TRCE']], ['opening-stock', 'Opening stock upload', 'upload', ['HO_ADMIN', 'HO_TRCE']],
      ['components', 'Components Inventory', 'cpu', COMP.concat(['HO_ADMIN']), compUser], ['comp-inward', 'Component inward', 'download', ['HO_TRCE', 'HO_ADMIN'], compIn], ['comp-transfer', 'Component transfer', 'truck', ['HO_TRCE'], central],
      ['comp-receive', 'Component receipt', 'inbox', ['TRCE_ENGINEER', 'BRANCH_TRCE']], ['comp-consume', 'Component consumption', 'wrench', COMP, compUser], ['comp-reports', 'Component reports', 'chart', COMP.concat(['HO_ADMIN']), compUser]] },
    { group: 'Insight', items: [['reports', 'Reports', 'chart', STAFF.concat(['HELPDESK', 'TRCE_ENGINEER', 'SPARE_DISPATCHER'])], ['audit', 'Audit trail', 'shield', ['HO_ADMIN', 'HO_TRCE', 'BRANCH_TRCE']]] },
    { group: 'Masters', items: [['masters', 'Spare Master', 'db', ['HO_TRCE', 'TRCE_ENGINEER', 'BRANCH_TRCE']], ['comp-master', 'Components Master', 'db', ['HO_TRCE', 'TRCE_ENGINEER', 'BRANCH_TRCE']]] },
    { group: 'Administration', items: [['masters', 'Masters', 'db', ['HO_ADMIN']], ['comp-master', 'Components Master', 'db', ['HO_ADMIN']], ['users', 'Users & roles', 'users', ['HO_ADMIN']], ['outbox', 'Notification outbox', 'send', ['HO_ADMIN']], ['system', 'System & data', 'cog', ['HO_ADMIN']]] },
    { group: 'Support', items: [['help', 'How to use SIMS', 'help', ALL]] }
  ];
  // a route may appear in two groups (e.g. Masters for HO TRCE, Administration for HO Admin): allowed if any entry lists the role
  function navItem(route, user) {
    var hit = null;
    for (var g = 0; g < S.NAV.length; g++) for (var i = 0; i < S.NAV[g].items.length; i++) { var it = S.NAV[g].items[i]; if (it[0] === route && (!user || (it[3].indexOf(user.role) >= 0 && (!it[4] || it[4](user))))) return it; if (it[0] === route && !hit) hit = it; }
    return user ? null : hit;
  }
  function allowed(route, user) { return !!navItem(route, user || S.session.user); }
  function navTitle(route) { var it = navItem(route, S.session.user) || navItem(route); return it ? it[1] : 'SIMS'; }
  S.views['comp-reports'] = function (el) { S.views.reports(el, { id: 'c-consumption', group: 'Components' }); };

  S.go = function (route, p) { params = p || {}; if (location.hash === '#' + route) render(); else location.hash = route; };
  S.refresh = function () { render(true); };

  /* ---------------- theme ---------------- */
  function applyTheme(t) { if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); }
  applyTheme(S.ls.get('sims.theme'));
  function isDark() { var t = document.documentElement.getAttribute('data-theme'); return t ? t === 'dark' : window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches; }

  /* ---------------- boot ---------------- */
  var booted = false;
  function boot() {
    if (booted) return; booted = true;
    root.appendChild(h('div', { class: 'empty', style: 'padding-top:20vh' }, h('strong', null, 'Loading SIMS…'), 'Preparing inventory ledgers'));
    S.loadUsers().then(function () {
      if (C.backend === 'local') return S.loadData();
      return null; // PA mode loads after sign-in (the flow may need the user)
    }).then(function () {
      var saved = null; try { saved = JSON.parse(sessionStorage.getItem('sims.session') || 'null'); } catch (e) { }
      var u = saved && S.users.filter(function (x) { return x.userId === saved.userId && x.active !== false; })[0];
      if (u && Date.now() - saved.at < C.sessionTimeoutMin * 60000) startSession(u, true);
      else loginScreen();
    }).catch(function (e) {
      U.clear(root).appendChild(h('div', { class: 'empty', style: 'padding-top:20vh' }, h('strong', null, 'SIMS could not start'), e.message));
      console.error(e);
    });
  }

  /* ---------------- login ---------------- */
  function loginScreen(msg) {
    U.clear(root);
    document.title = 'SIMS · Sign in';
    var err = h('div', { class: 'err-box', hidden: !msg }, msg || '');
    var uid = h('input', { class: 'input', id: 'login-user', autocomplete: 'username', placeholder: 'Employee code' });
    var pwd = h('input', { class: 'input', id: 'login-pass', type: 'password', autocomplete: 'current-password' });
    var busy = false;
    function doLogin(e) {
      e && e.preventDefault();
      if (busy) return; busy = true; btn.disabled = true; btn.textContent = 'Signing in…'; err.hidden = true;
      var typed = pwd.value;
      S.auth.login(uid.value, typed).then(function (res) {
        btn.textContent = 'Loading data from SharePoint…';
        if (res.mustChange) changePasswordScreen(res.user, typed, true);
        else startSession(res.user);
      }).catch(function (ex) {
        busy = false; btn.disabled = false; btn.textContent = 'Sign in';
        err.textContent = ex.message; err.hidden = false; pwd.value = ''; pwd.focus();
        if (S.state()) S.logActivity('LOGIN_FAILED', 'User ID "' + uid.value.slice(0, 40) + '"' + (ex.code === 'LOCKED' ? ' · locked' : ''), { userId: uid.value.slice(0, 40) || '?', name: '(unknown)', role: '-', branch: '-' });
      });
    }
    var btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Sign in');
    var form = h('form', { class: 'login-card', onsubmit: doLogin },
      h('img', { class: 'logo', src: 'assets/img/logo-color.png', alt: 'Prostarm – Power Redefined' }),
      h('div', null, h('h1', null, 'Sign in to SIMS'), h('p', { class: 'muted', style: 'margin:4px 0 0' }, 'Spare Inventory Management System')),
      err,
      C.auth === 'entra' ? [h('button', { class: 'btn btn-primary', type: 'button', onclick: function () {
        S.loginEntra().then(startSession).catch(function (ex) { err.textContent = ex.message; err.hidden = false; });
      } }, 'Sign in with Microsoft'), h('div', { class: 'divider' }, 'or with SIMS user ID')] : null,
      h('div', { class: 'field' }, h('label', { for: 'login-user' }, 'User ID (employee code)'), uid),
      h('div', { class: 'field' }, h('label', { for: 'login-pass' }, 'Password'), pwd),
      btn,
      C.auth === 'local' ? h('div', { class: 'small muted' }, 'First time? Sign in with the common password from HO Admin – you will then set your own password.') : null,
      C.sampleData && C.auth === 'local' ? h('div', { class: 'stack', style: 'gap:6px' },
        h('div', { class: 'small muted' }, 'Training accounts · common password ', h('span', { class: 'mono' }, C.demoPassword), ' (works until the user sets a personal password)'),
        h('div', { class: 'demo-users' }, demoUsers().map(function (u) {
          return h('button', { type: 'button', title: u.name + ' · ' + S.roleLabel(u) + ' · ' + u.branch, onclick: function () { uid.value = u.userId; pwd.value = C.demoPassword; pwd.focus(); } }, S.ROLES[u.role] + (u.branch !== S.HO ? ' · ' + u.branch.replace(/^[A-Z&]+-/, '') : ''));
        }))) : null,
      h('div', { class: 'small muted' }, 'Data: ' + S.adapter.label + ' · v' + C.version));
    root.appendChild(h('div', { class: 'login' },
      h('div', { class: 'login-art' },
        h('div', null,
          h('h1', null, 'Every spare, every movement, one ledger.'),
          h('p', null, 'Request, approve, dispatch, install, collect the faulty part, repair or scrap it — across Head Office, branch TRCE teams and field engineers.'),
          h('div', { class: 'flowline' }, ['Request', 'Approval', 'Dispatch', 'Receipt', 'Installation', 'Faulty return', 'Repair', 'Reallocation', 'Scrap'].map(function (x) { return h('span', null, x); }))),
        h('div', { class: 'small', style: 'color:#8fb3da;margin-top:24px' }, 'Prostarm Info Systems Ltd. · Service Operations')),
      h('div', { class: 'login-form' }, form)));
    if (!document.activeElement || document.activeElement === document.body) uid.focus();
  }
  /* Set a personal password. forced = first sign-in (or after an HO Admin reset): no way into SIMS until it is done. */
  function changePasswordScreen(u, currentPwd, forced) {
    U.clear(root);
    document.title = 'SIMS · Set your password';
    var err = h('div', { class: 'err-box', hidden: true });
    var cur = h('input', { class: 'input', id: 'cp-cur', type: 'password', autocomplete: 'current-password' });
    var np = h('input', { class: 'input', id: 'cp-new', type: 'password', autocomplete: 'new-password' });
    var np2 = h('input', { class: 'input', id: 'cp-new2', type: 'password', autocomplete: 'new-password' });
    var rules = h('ul', { class: 'pw-rules' });
    function check() {
      var v = np.value, tests = [v.length >= ((C.passwordPolicy || {}).minLength || 8), /[A-Za-z]/.test(v) && /\d/.test(v), v && !S.isCommonPassword(v), v && v.toLowerCase().indexOf(u.userId.toLowerCase()) < 0];
      U.clear(rules); S.passwordRules().forEach(function (t, i) { rules.appendChild(h('li', { class: tests[i] ? 'ok' : '' }, (tests[i] ? '✓ ' : '• ') + t)); });
      rules.appendChild(h('li', { class: np2.value && np2.value === v ? 'ok' : '' }, (np2.value && np2.value === v ? '✓ ' : '• ') + 'Both entries match'));
    }
    np.addEventListener('input', check); np2.addEventListener('input', check); check();
    var btn = h('button', { class: 'btn btn-primary', type: 'submit' }, forced ? 'Save password and continue' : 'Change password');
    function save(e) {
      e.preventDefault(); err.hidden = true;
      var old = forced ? currentPwd : cur.value;
      if (np.value !== np2.value) { err.textContent = 'The two new passwords do not match.'; err.hidden = false; return; }
      var prob = S.passwordProblem(u.userId, np.value, old); if (prob) { err.textContent = prob; err.hidden = false; return; }
      btn.disabled = true; btn.textContent = 'Saving…';
      S.auth.change(u.userId, old, np.value).then(function () {
        currentPwd = null;
        startSession(u, false, 'PASSWORD_CHANGED');
        setTimeout(function () { U.toast('Password changed. Use your new password from now on.', 'ok'); }, 300);
      }).catch(function (ex) { btn.disabled = false; btn.textContent = forced ? 'Save password and continue' : 'Change password'; err.textContent = ex.message; err.hidden = false; });
    }
    var form = h('form', { class: 'login-card', onsubmit: save },
      h('img', { class: 'logo', src: 'assets/img/logo-color.png', alt: 'Prostarm – Power Redefined' }),
      h('div', null, h('h1', null, forced ? 'Set your own password' : 'Change password'),
        h('p', { class: 'muted', style: 'margin:4px 0 0' }, u.name + ' · ' + u.userId + ' · ' + S.roleLabel(u))),
      forced ? h('div', { class: 'avail-box warn' }, 'You signed in with the common password. Choose a personal password now – it is needed to continue. ' + (C.backend === 'powerautomate' ? 'It is saved in SharePoint, in a list only the SIMS service can read; nobody else, including HO Admin, can see it.' : 'It is saved only for you – nobody else, including HO Admin, can see it.')) : null,
      err,
      forced ? null : h('div', { class: 'field' }, h('label', { for: 'cp-cur' }, 'Current password'), cur),
      h('div', { class: 'field' }, h('label', { for: 'cp-new' }, 'New password'), np),
      h('div', { class: 'field' }, h('label', { for: 'cp-new2' }, 'Confirm new password'), np2),
      rules, btn,
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: function () { currentPwd = null; if (forced) { S.session.user = null; loginScreen(); } else startSession(u, true); } }, forced ? 'Cancel and sign out' : 'Cancel'));
    root.appendChild(h('div', { class: 'login' }, h('div', { class: 'login-art' }, h('div', null, h('h1', null, 'Your password, only yours.'),
      h('p', null, 'SIMS never shows or stores your password in readable form. Only a salted fingerprint (hash) is kept' + (C.backend === 'powerautomate' ? ' in a locked SharePoint list.' : '.'))),
      h('div', { class: 'small', style: 'color:#8fb3da;margin-top:24px' }, 'Prostarm Info Systems Ltd. · Service Operations')), h('div', { class: 'login-form' }, form)));
    (forced ? np : cur).focus();   // immediately – a delayed focus could steal keystrokes already being typed
  }
  S.changePassword = function () { var u = S.session.user; if (u) changePasswordScreen(u, null, false); };

  function demoUsers() {
    // one account per role, from branches that have every role
    var pick = [], order = ['HO_ADMIN', 'HO_TRCE', 'TRCE_ENGINEER', 'HELPDESK', 'BRANCH_TRCE', 'BRANCH_TEAM', 'ENGINEER'], pref = ['WB-Kolkata', 'KN-Bangalore', 'BH-Patna'];
    order.forEach(function (r) {
      var l = S.users.filter(function (u) { return u.role === r && u.active !== false; });
      var u = l.filter(function (x) { return x.role === 'HO_ADMIN'; })[0] || l.filter(function (x) { return pref.indexOf(x.branch) >= 0; }).sort(function (a, b) { return pref.indexOf(a.branch) - pref.indexOf(b.branch); })[0] || l[0];
      if (u) pick.push(u);
    });
    return pick;
  }
  /* first setup on SharePoint from the published site: HO Admin selects the private masters file once */
  S.askMasters = function (reason) {
    return new Promise(function (resolve, reject) {
      var done = false, err = h('div', { class: 'err-box', hidden: true });
      var inp = h('input', { type: 'file', id: 'masters-file', class: 'input', accept: '.json,.js,application/json' });
      var md = U.modal({ title: 'First setup – master data', onClose: function () { if (!done) { done = true; reject(new Error('Setup cancelled – sign in again and select the master data file.')); } },
        body: h('div', null, err,
          reason ? h('div', { class: 'info-box', style: 'margin:0 0 10px' }, 'Could not load it from SharePoint: ' + reason + ' Upload SIMS_Masters.json to SharePoint SIMS Files → Data and sign in again, or select the file here.') : null,
          h('p', { style: 'margin:0 0 10px' }, 'SharePoint is empty. Select the master data file ', h('b', null, 'SIMS_Masters.json'), ' (branches, spares, employees, HO opening stock). It is kept out of the published site; after this setup the data lives only in SharePoint.'),
          inp) });
      inp.addEventListener('change', function () {
        var f = inp.files[0]; if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
          try {
            var t = String(fr.result).replace(/^\uFEFF/, ''), i = t.indexOf('{'), j = t.lastIndexOf('}');
            var m = JSON.parse(t.slice(i, j + 1));
            if (!m || !Array.isArray(m.spares) || !Array.isArray(m.branches) || !Array.isArray(m.employees)) throw new Error('no branches / spares / employees');
            window.SIMS_MASTERS = m; done = true; md.close(); resolve();
          } catch (e) { err.textContent = 'This is not a SIMS master data file (' + e.message + ').'; err.hidden = false; }
        };
        fr.readAsText(f);
      });
    });
  };
  function startSession(u, resumed, event) {
    S.session.user = u;
    try { sessionStorage.setItem('sims.session', JSON.stringify({ userId: u.userId, at: Date.now() })); } catch (e) { }
    var ready = C.backend === 'local' ? Promise.resolve() : S.loadData();
    ready.then(function () {
      if (event === 'PASSWORD_CHANGED') S.logActivity('PASSWORD_CHANGED', 'Personal password set' + (C.backend === 'powerautomate' ? ' (SharePoint)' : ''));
      if (!resumed) S.logActivity('LOGIN', (C.auth === 'entra' ? 'Microsoft Entra ID' : 'SIMS password') + ' · ' + S.ROLES[u.role] + ' · ' + u.branch);
      var isHO = u.role === 'HO_ADMIN' || u.role === 'HO_TRCE' || u.role === 'SPARE_DISPATCHER';
      // reminders: every sign-in in local mode; in Power Automate mode HO sign-ins run the sweep for everyone
      // Power Automate mode: not while changes are still waiting to be saved, and at most once an hour per browser
      var sweepOk = C.backend === 'local' || (!S.adapter.status().pending && (function () { try { var t = +localStorage.getItem('sims.lastSweep') || 0; if (Date.now() - t < 3600000) return false; localStorage.setItem('sims.lastSweep', String(Date.now())); } catch (x) { } return true; })());
      if (C.clientReminderSweep && (C.backend === 'local' || isHO) && sweepOk) S.runReminderSweep();
      if (C.backend === 'powerautomate' && isHO && S.adapter.needsCompaction()) S.adapter.sync().then(function () { return S.adapter.compact(); }).catch(function (e) { console.warn('Compaction skipped:', e.message); });
      shell();
      if (!location.hash || !allowed(location.hash.slice(1))) location.hash = 'dashboard'; else render();
      armTimeout();
    }).catch(function (e) { loginScreen('Could not load data: ' + e.message); });
  }
  S.logout = function (reason) {
    if (S.session.user) S.logActivity(reason ? 'SESSION_TIMEOUT' : 'LOGOUT', reason || '');
    S.session.user = null;
    document.querySelectorAll('.drawer, .drawer-back, .backdrop').forEach(function (x) { x.remove(); });   // close any open detail or dialog
    try { sessionStorage.removeItem('sims.session'); } catch (e) { }
    S.clearDirectory();
    if (C.auth === 'entra') S.logoutEntra();
    document.body.classList.remove('nav-open');
    loginScreen(reason);
  };

  /* ---------------- inactivity timeout ---------------- */
  var lastAct = Date.now();
  ['click', 'keydown', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, function () { lastAct = Date.now(); if (S.session.user) try { sessionStorage.setItem('sims.session', JSON.stringify({ userId: S.session.user.userId, at: lastAct })); } catch (e) { } }, true); });
  function armTimeout() {
    clearInterval(unsubTimer);
    unsubTimer = setInterval(function () { if (S.session.user && Date.now() - lastAct > C.sessionTimeoutMin * 60000) S.logout('Signed out after ' + C.sessionTimeoutMin + ' minutes without activity.'); }, 30000);
  }

  /* ---------------- shell ---------------- */
  var navEl, contentEl, bellDot, syncEl, titleEl;
  function shell() {
    var u = S.session.user;
    U.clear(root);
    navEl = h('nav', { class: 'nav', 'aria-label': 'Main' });
    S.NAV.forEach(function (g) {
      var items = g.items.filter(function (it) { return it[3].indexOf(u.role) >= 0 && (!it[4] || it[4](u)); });
      if (!items.length) return;
      var grp = h('div', { class: 'nav-group' }, h('span', null, g.group));
      items.forEach(function (it) { grp.appendChild(h('a', { href: '#' + it[0], 'data-route': it[0], onclick: function () { document.body.classList.remove('nav-open'); } }, U.icon(it[2]), h('span', null, it[1]), h('span', { class: 'badge', hidden: true }))); });
      navEl.appendChild(grp);
    });
    var side = h('aside', { class: 'side' },
      h('div', { class: 'side-brand' }, h('img', { src: 'assets/img/logo-white.png', alt: 'Prostarm' }), h('div', { class: 'app-tag' }, 'Spare Inventory · SIMS')),
      navEl,
      h('div', { class: 'side-foot' }, S.roleLabel(u) + ' · ' + S.locName(S.normLoc(u.branch)), h('br'), 'v' + C.version + ' · ' + S.adapter.label));

    var search = h('input', { type: 'search', placeholder: window.innerWidth < 600 ? 'Search' : 'Search request, call, serial, spare, docket…', 'aria-label': 'Search everything', id: 'global-search' });
    var results = h('div', { class: 'search-results', hidden: true });
    search.addEventListener('input', function () { showResults(search.value, results); });
    search.addEventListener('keydown', function (e) {
      var items = results.querySelectorAll('a'), sel = results.querySelector('a.sel'), i = Array.prototype.indexOf.call(items, sel);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (sel) sel.classList.remove('sel'); i = e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1); items[i] && items[i].classList.add('sel'); }
      if (e.key === 'Enter') { e.preventDefault(); (sel || items[0]) && (sel || items[0]).click(); }
      if (e.key === 'Escape') { results.hidden = true; }
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.search')) results.hidden = true; });
    bellDot = h('span', { class: 'dot', hidden: true });
    syncEl = h('button', { class: 'sync', type: 'button', title: 'Connection to SharePoint – click for details', onclick: syncPanel }, S.adapter.status().label);
    titleEl = h('span', { class: 'sr-only', style: 'position:absolute;left:-9999px' });
    var top = h('header', { class: 'top' },
      h('button', { class: 'icon-btn menu-btn', 'aria-label': 'Open menu', onclick: function () { document.body.classList.toggle('nav-open'); } }, U.icon('menu')),
      h('div', { class: 'search' }, U.icon('search'), search, results),
      h('div', { class: 'top-actions' },
        syncEl,
        h('button', { class: 'icon-btn', title: 'Notifications', 'aria-label': 'Notifications', onclick: notifPanel }, U.icon('bell'), bellDot),
        h('button', { class: 'icon-btn theme-btn', title: 'Switch light / dark', 'aria-label': 'Switch light or dark theme', onclick: function () { var t = isDark() ? 'light' : 'dark'; applyTheme(t); S.ls.set('sims.theme', t); render(true); } }, U.icon(isDark() ? 'sun' : 'moon')),
        h('button', { class: 'user-chip', title: 'My account · change password · sign out', onclick: function () {
          var md = U.modal({ title: u.name, subtitle: u.userId + ' · ' + S.roleLabel(u) + ' · ' + S.locName(S.normLoc(u.branch)),
            body: h('div', { class: 'small muted' }, C.auth === 'entra' ? 'Signed in with your Microsoft account.' : 'Your password is personal. Change it here any time.'),
            footer: [C.auth === 'local' ? h('button', { class: 'btn', type: 'button', onclick: function () { md.close(); S.changePassword(); } }, 'Change password') : null,
              h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { md.close(); S.logout(); } }, U.icon('logout'), 'Sign out')] });
        } },
          h('span', { class: 'avatar' }, U.initials(u.name)),
          h('span', { class: 'u-txt' }, h('div', { class: 'u-name' }, u.name), h('div', { class: 'u-role' }, (S.isTrceHead(u) ? 'HO TRCE Head' : S.isHoManager(u) ? 'HO TRCE Manager – ' + S.recLocsOf(u).map(function (l) { return S.hoSite(l).city; }).join(' / ') : S.ROLES[u.role]) + ' · ' + (S.LOC_ROLES.indexOf(u.role) >= 0 && S.hoLocsOf(u).length > 1 ? S.hoLocsOf(u).map(S.locCode).join(' + ') : S.isHO(S.normLoc(u.branch)) ? S.locCode(S.normLoc(u.branch)) : u.branch))),
          U.icon('logout'))));
    contentEl = h('main', { class: 'content', id: 'content' });
    var main = h('div', { class: 'main' }, top,
      S.state().meta.sample ? h('div', { class: 'sample-banner' }, 'Training data — your real users, branches and Spare Master with 6 months of SIMULATED transactions. HO Admin: System & data → Start live to load only the real masters and Mumbai HO stock.') : null,
      contentEl);
    root.appendChild(h('div', { class: 'app' }, side, main));
    updateBadges();
  }
  S.on('sync', function (st) { if (syncEl) { syncEl.textContent = st.label; syncEl.className = 'sync' + (st.online ? '' : ' off'); syncEl.title = st.error ? st.error : 'Connection to SharePoint – click for details'; } });
  /* connection details: why SIMS is offline, when it last synced, retry now */
  function syncPanel() {
    var st = S.adapter.status(), t = function (ms) { return ms ? new Date(ms).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–'; };
    var body = h('div', { class: 'stack', style: 'gap:10px' },
      st.error ? h('div', { class: 'err-box' }, st.error) : h('div', { class: 'avail-box' }, C.backend === 'local' ? 'Data is kept in this browser.' : 'Connected – changes are saved to SharePoint.'),
      h('dl', { class: 'kv', style: 'grid-template-columns:190px minmax(0,1fr)' },
        h('dt', null, 'Changes waiting to be sent'), h('dd', null, String(st.pending || 0) + (S.adapter.queueInfo && st.pending ? ' – ' + S.adapter.queueInfo().slice(0, 5).map(function (q) { return (q.act === 'sweep' ? 'reminders' : q.act) + ' (' + q.n + ')'; }).join(', ') : '')),
        st.error ? [h('dt', null, 'Problem'), h('dd', null, st.kind === 'network' ? 'No internet connection' : st.kind === 'busy' ? 'Power Automate busy, slowed down or timed out' : 'The SIMS server answered with an error')] : null,
        C.backend === 'local' ? null : [h('dt', null, 'Last successful contact'), h('dd', null, t(st.lastOk))],
        st.error ? [h('dt', null, 'Last problem'), h('dd', null, t(st.errorAt))] : null,
        C.backend === 'local' || st.fresh !== false ? null : [h('dt', null, 'Showing'), h('dd', null, 'The copy saved on this device – SIMS switches to SharePoint data as soon as it answers')]),
      C.backend === 'local' ? null : h('div', { class: 'small muted' }, 'Your work is never lost: changes wait on this device and are sent automatically. If this stays offline for long, the Power Automate flows may be slowed down (daily action limit) – HO Admin can check the run history of flows SIMS-01 / SIMS-02. Keep SIMS open in one tab per user.'));
    var md = U.modal({ title: C.backend === 'local' ? 'Data storage' : 'Connection to SharePoint', body: body, footer: [
      S.adapter.retryNow ? h('button', { class: 'btn btn-primary', type: 'button', onclick: function () { md.close(); U.toast('Trying again…', 'ok'); S.adapter.retryNow(); } }, U.icon('refresh'), 'Retry now') : null,
      h('button', { class: 'btn', type: 'button', onclick: function () { md.close(); } }, 'Close')] });
  }
  /* new SIMS version published on GitHub: offer a reload (reads js/config.js from the site – no Power Automate call) */
  var verBanner = null;
  function checkVersion() {
    if (!S.session.user || document.visibilityState === 'hidden' || location.protocol === 'file:' || verBanner) return;
    fetch('js/config.js?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {
      var m = /version:\s*'([^']+)'/.exec(t || '');
      if (!m || m[1] === C.version || verBanner) return;
      verBanner = h('div', { class: 'ver-banner' }, 'A new SIMS version (v' + m[1] + ') is available. ',
        h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: function () { location.reload(); } }, 'Reload now'),
        h('span', { class: 'small' }, ' Unsent changes are kept.'));
      document.body.appendChild(verBanner);
    }).catch(function () { });
  }
  setInterval(checkVersion, 15 * 60000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') setTimeout(checkVersion, 2000); });
  S.on('storage-error', function () { U.toast('This browser has run out of storage space. Export a backup under System & data.', 'err'); });
  S.on('conflict', function () { U.toast('Someone else changed the same record. Reloading the latest data…', 'err'); S.loadData().then(function () { render(true); }); });
  S.on('change', function () { updateBadges(); });
  // flow refused the session code (12 h limit, password changed or reset elsewhere): sign in again – queued changes are kept and sent after sign-in
  S.on('session-expired', function () { if (S.session.user) S.logout('Your session has expired – sign in again. Unsaved changes are kept and will be sent after you sign in.'); });
  // the SIMS server (flow SIMS-02) refused a change: say what and why; the screen has been reloaded from SharePoint
  // "U:<userId>|CMP-0001|AVL = -3" → "MOSFET IRFP460 (CMP-0001) with <engineer name> · Central TRCE: available would be -3"
  S.prettyGuard = function (t) {
    return String(t || '').replace(/(U:|B:)?([A-Za-z0-9-]+)\|([A-Za-z0-9-]+)\|(AVL|TRN|SHT) = (-?\d+)/g, function (m, p, o, c, b, n) { return (S.compName ? S.compName(c) : c) + ' (' + c + ') with ' + (S.compOwnerName ? S.compOwnerName((p || '') + o) : o) + ': ' + ({ AVL: 'available', TRN: 'in transit', SHT: 'short' })[b] + ' would be ' + n; });
  };
  S.on('commit-rejected', function (x) {
    if (!S.session.user) return;
    var msg = S.prettyGuard(x.message);
    if (x.waiting) return;   // the open form shows the message itself
    U.modal({ title: x.duplicate ? 'Already saved' : 'Not saved on the server', body: h('div', { class: 'stack' }, h('p', { style: 'margin:0' }, msg),
      h('p', { class: 'small muted', style: 'margin:0' }, 'SIMS checked this on the server and did not save it' + (x.act ? ' (' + x.act + ')' : '') + '. This screen now shows the latest data from SharePoint.')) });
  });
  S.on('stock-conflict', function (c) {
    var u = S.session.user; if (!u || u.role.indexOf('HO') !== 0) return;
    U.toast('Stock conflict: ' + S.spareName(c.spare) + ' at ' + S.locName(c.loc) + ' went to ' + c.qty + ' after simultaneous updates by ' + c.user + '. Check Audit trail → Chain integrity.', 'err');
  });

  // spares with repaired units still "With TRCE" at a location (not yet handed over) – one action per spare
  function heldTypes(loc) { var row = (S.state().stock || {})[loc] || {}; return Object.keys(row).filter(function (c) { return S.heldWithTrce(loc, c) > 0; }).length; }
  function updateBadges() {
    if (!navEl || !S.session.user) return;
    var u = S.session.user, st = S.state(), scope = S.scopeFilter(u), myLocs = S.hoLocsOf(u), at = function (l) { return myLocs.indexOf(l) >= 0; };
    var counts = {
      // 1.4.0: what waits for this user – HO TRCE Head: final approvals; HO TRCE Manager: recommendations; requester / branch: clarifications
      approvals: st.requests.filter(function (r) { if (r.status !== 'PENDING_HO') return false; var c = S.aprCan(r, u); return c.approve || c.recommend; }).length,
      'pending-dispatch': u.role === 'SPARE_DISPATCHER' ? st.requests.filter(function (r) { return S.awaitingDispatch(r) && at(S.reqHoLoc(r)); }).length : 0,
      'comp-receive': S.compOwnerOfUser && (u.role === 'TRCE_ENGINEER' || u.role === 'BRANCH_TRCE') ? (st.componentTransfers || []).filter(function (t) { return t.to === S.compOwnerOfUser(u) && (t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED'); }).length : 0,
      'comp-transfer': u.role === 'HO_TRCE' ? (st.componentAdjustments || []).filter(function (a) { return a.type === 'SHORTAGE' && a.status === 'OPEN'; }).length + (st.componentTransfers || []).filter(function (t) { return t.status === 'DRAFT'; }).length : 0,
      receive: st.dispatches.filter(function (d) { return d.status === 'IN_TRANSIT' && (u.role === 'HO_TRCE' ? at(d.to) : u.role === 'BRANCH_TEAM' && d.to === u.branch); }).length,
      issue: u.role === 'ENGINEER' ? 0 : st.requests.filter(function (r) { return (r.status === 'BR_APPROVED' || r.status === 'DELIVERED') && r.branch === u.branch; }).length,
      requests: (u.role === 'ENGINEER' ? st.requests.filter(function (r) { return r.status === 'ISSUED' && r.engineer === u.empId; }).length : 0) + st.requests.filter(function (r) { return r.status === 'PENDING_HO' && S.aprStage(r) === 'CLARIFY' && S.aprCan(r, u).clarify; }).length,
      faulty: u.role === 'BRANCH_TEAM' ? st.faulty.filter(function (f) { return f.status === 'PENDING_RETURN' && f.branch === u.branch; }).length : u.role === 'ENGINEER' ? st.faulty.filter(function (f) { return f.status === 'PENDING_RETURN' && f.engineer === u.empId; }).length : 0,
      // Repair bench – every open step stays counted until it is done:
      // HO TRCE: faulty units arriving, units to hand to a TRCE engineer, repaired units handed over by TRCE engineers to receive;
      // TRCE engineer: units to repair / being repaired, repaired units still to hand over; Branch TRCE: returns to receive, repairs, units to hand to the branch
      repair: st.faulty.filter(function (f) {
        if (u.role === 'HO_TRCE') return (f.status === 'IN_TRANSIT_HO' && at(S.fltHoLoc(f))) || (at(f.location) && f.status === 'AWAITING_REPAIR' && !f.assignedTo);
        if (u.role === 'TRCE_ENGINEER') return f.assignedTo === u.userId && (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS');
        if (u.role === 'BRANCH_TRCE') return f.branch === u.branch && (f.status === 'RETURN_SUBMITTED' || ((f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS') && f.location === u.branch));
        return false;
      }).length
        + (u.role === 'HO_TRCE' ? (st.handovers || []).filter(function (x) { return x.status === 'PENDING' && at(x.loc || S.HO); }).length : 0)
        + (u.role === 'TRCE_ENGINEER' || u.role === 'BRANCH_TRCE' ? heldTypes(u.role === 'TRCE_ENGINEER' ? S.hoLocOf(u) : u.branch) : 0),
      scrap: u.role === 'HO_ADMIN' ? st.scrap.filter(function (s) { return s.status === 'APPROVAL_PENDING'; }).length : st.scrap.filter(function (s) { return s.status === 'APPROVED' && at(s.loc || S.HO); }).length,
      adjustments: u.role === 'HO_ADMIN' ? st.adjustments.filter(function (a) { return a.status === 'PENDING'; }).length : 0,
      // 1.3.0 Direct repair & return: engineer – returns to confirm; TRCE – shipments to receive + requests with units ready to return
      dfr: S.dfrBadge ? S.dfrBadge(u) : 0
    };
    navEl.querySelectorAll('a[data-route]').forEach(function (a) {
      var b = a.querySelector('.badge'), n = counts[a.getAttribute('data-route')] || 0;
      b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
    });
    var unread = S.notifUnread(u).length;
    bellDot.hidden = !unread; bellDot.textContent = unread > 99 ? '99+' : unread;
  }

  /* ---------------- router ---------------- */
  function render(keepScroll) {
    if (!S.session.user || !contentEl) return;
    var route = (location.hash || '#dashboard').slice(1) || 'dashboard';
    if (!S.views[route] || !allowed(route)) route = 'dashboard';
    navEl.querySelectorAll('a').forEach(function (a) { a.classList.toggle('active', a.getAttribute('data-route') === route); if (a.getAttribute('data-route') === route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    var y = window.scrollY;
    U.clear(contentEl);
    document.title = navTitle(route) + ' · SIMS';
    current = route;
    S.routeFresh = !keepScroll;   // opened from the menu / a link (not a redraw after new data)
    try { S.views[route](contentEl, params); }
    catch (e) { console.error(e); contentEl.appendChild(h('div', { class: 'empty' }, h('strong', null, 'This page hit a problem'), e.message)); }
    params = {};
    if (keepScroll) window.scrollTo(0, y); else window.scrollTo(0, 0);
    updateBadges();
  }
  window.addEventListener('hashchange', function () { render(); if (S.session.user) { if (S.adapter.pullIfStale) S.adapter.pullIfStale(); else if (S.adapter.pull) S.adapter.pull(); } });   // at most one read a minute – every read costs Power Automate actions
  S.on('change', function (ev) { if (ev && ev.action === 'reminderSweep') return; if (!document.querySelector('.backdrop') && !document.querySelector('.drawer') && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && ev && ev.action === 'remote')) render(true); });
  S.rerender = function () { render(true); };

  /* page header helper used by every view */
  S.pageHead = function (title, sub, actions) {
    return h('div', { class: 'page-head' }, h('div', { class: 't' }, h('h1', null, title), sub ? h('p', null, sub) : null), actions ? h('div', { class: 'actions' }, actions) : null);
  };

  /* run an action, toast, refresh */
  S.run = function (name, payload, okMsg) {
    try { var r = S.act[name](payload); if (okMsg) U.toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'ok'); return r; }
    catch (e) { U.toast(e.message, 'err'); if (!e.sims) console.error(e); return null; }
  };

  /* ---------------- global search ---------------- */
  function showResults(q, box) {
    q = q.trim().toLowerCase();
    U.clear(box);
    if (q.length < 2) { box.hidden = true; return; }
    var st = S.state(), u = S.session.user, scope = S.scopeFilter(u), out = [];
    function push(kind, title, sub, fn) { if (out.length < 14) out.push({ kind: kind, title: title, sub: sub, fn: fn }); }
    function m() { for (var i = 0; i < arguments.length; i++) if (String(arguments[i] || '').toLowerCase().indexOf(q) >= 0) return true; return false; }
    st.requests.slice().reverse().forEach(function (r) { if (scope(r) && m(r.id, r.callNo, r.customer, r.siteId, r.atmId, r.asset, r.tracking)) push('Request', r.id + ' · ' + S.spareName(r.spare), r.callNo + ' · ' + r.customer + ' · ' + S.REQ_STATUS[S.reqStatusKey(r)].label, function () { S.open.request(r.id); }); });
    st.faulty.slice().reverse().forEach(function (f) { if (scope(f) && m(f.id, f.oldSerial, f.newSerial, f.callNo, f.docketNo)) push('Faulty', f.id + ' · ' + S.spareName(f.spare), 'S/N ' + (f.oldSerial || '—') + ' · ' + S.FLT_STATUS[f.status].label, function () { S.open.faulty(f.id); }); });
    st.dispatches.slice().reverse().forEach(function (d) { if (scope(d) && m(d.id, d.tracking, d.docketNo)) push('Dispatch', d.id + ' · ' + d.tracking, S.locName(d.from) + ' → ' + S.locName(d.to) + ' · ' + S.DSP_STATUS[d.status].label, function () { S.open.dispatch(d.id); }); });
    st.spares.forEach(function (s) { if (m(s.code, s.partNo, s.desc, s.model, (s.aliases || []).join(' '))) push('Spare', s.code + ' · ' + s.desc, s.partNo + ' · ' + U.inr(s.unitPrice), function () { S.open.spare(s.code); }); });
    st.calls.slice().reverse().forEach(function (c) { if ((u.role.indexOf('HO') === 0 || u.role === 'HELPDESK' || u.role === 'TRCE_ENGINEER' || c.branch === u.branch) && m(c.ticketNo, c.customer, c.siteId, c.atmId, c.assetNo, c.serialNo)) push('Ticket No / UID / Case ID', c.ticketNo + ' · ' + c.customer, c.status + ' · ' + S.locName(c.branch), function () { S.open.call(c.ticketNo); }); });
    S.dfrAll().forEach(function (d) { if (S.dfrVisible(d, u) && m.apply(null, [d.id, d.engineerName, d.callNo, d.docketNo].concat(d.units.map(function (x) { return x.serial; })))) push('Direct repair', d.id + ' · ' + S.spareName(d.spare), S.dfrStatus(d).label + ' · ' + d.engineerName, function () { S.open.dfr(d.id); }); });
    st.scrap.forEach(function (s) { if ((u.role.indexOf('HO') === 0 || u.role === 'TRCE_ENGINEER') && m(s.id, s.serial)) push('Scrap', s.id + ' · ' + S.spareName(s.spare), 'S/N ' + s.serial + ' · ' + S.SCR_STATUS[s.status].label, function () { S.open.scrap(s.id); }); });
    if (/^txn-/.test(q)) st.txns.forEach(function (t) { if (m(t.id)) push('Audit entry', t.id + ' · ' + t.type, U.dtt(t.ts), function () { S.go('audit', { q: t.id }); }); });
    if (!out.length) box.appendChild(h('div', { class: 'empty' }, 'Nothing found for "' + q + '"'));
    out.forEach(function (o) { box.appendChild(h('a', { href: 'javascript:void 0', onclick: function () { box.hidden = true; document.getElementById('global-search').value = ''; o.fn(); } }, h('div', { class: 'kind' }, o.kind), h('div', null, h('strong', null, o.title)), h('div', { class: 'small muted' }, o.sub))); });
    box.hidden = false;
  }
  S.search = function (text) { var inp = document.getElementById('global-search'); if (!inp) return; inp.value = text; inp.focus(); inp.dispatchEvent(new Event('input')); };

  /* ---------------- notifications ---------------- */
  // 1.3.2: Unread / All, mark one read or unread, mark all as read; the bell count is the real number of unread ones
  var ntfTab = 'unread', ntfMax = 100;
  function ntfOpen(n) {
    var ref = String(n.ref || ''), o = S.open;
    var go = /^SR-/.test(ref) ? function () { o.group(ref); } : /^REQ-/.test(ref) && S.find('requests', ref) ? function () { o.request(ref); } : /^DFR-/.test(ref) && S.find('repairReturns', ref) ? function () { o.dfr(ref); }
      : /^RR-/.test(ref) && S.dfrGrpItems(ref).length ? function () { o.dfr(S.dfrGrpItems(ref)[0].id); } : /^FLT-/.test(ref) && S.find('faulty', ref) ? function () { o.faulty(ref); }
      : /^DSP-/.test(ref) && S.find('dispatches', ref) && o.dispatch ? function () { o.dispatch(ref); } : /^SCR-/.test(ref) && S.find('scrap', ref) && o.scrap ? function () { o.scrap(ref); } : null;
    return go;
  }
  function notifPanel() {
    var u = S.session.user; ntfTab = S.notifUnread(u).length ? 'unread' : 'all'; ntfMax = 100;
    var head = h('div', { class: 'ntf-head' }), box = h('div', { class: 'ntf-list' });
    function mark(ids, read) { try { S.act.notifMark({ ids: ids, read: read }); } catch (e) { U.toast(e.message, 'err'); } draw(); updateBadges(); }
    function draw() {
      var all = S.notificationsFor(u).slice().reverse(), unread = all.filter(function (n) { return !S.isNotifRead(n, u) && !S.notifDone(n, u); });
      var list = (ntfTab === 'unread' ? unread : all).slice(0, ntfMax);
      U.clear(head).appendChild(h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Show' },
        h('button', { class: ntfTab === 'unread' ? 'on' : '', id: 'ntf-unread', onclick: function () { ntfTab = 'unread'; ntfMax = 100; draw(); } }, 'Unread', h('span', { class: 'cnt' }, unread.length)),
        h('button', { class: ntfTab === 'all' ? 'on' : '', id: 'ntf-all', onclick: function () { ntfTab = 'all'; ntfMax = 100; draw(); } }, 'All', h('span', { class: 'cnt' }, all.length))));
      head.appendChild(h('button', { class: 'btn btn-sm', id: 'ntf-allread', disabled: !unread.length, onclick: function () { try { S.act.notifMarkAll({}); } catch (e) { U.toast(e.message, 'err'); } draw(); updateBadges(); } }, U.icon('check'), 'Mark all as read'));
      U.clear(box);
      if (!list.length) box.appendChild(h('div', { class: 'empty' }, h('strong', null, ntfTab === 'unread' ? 'No unread notifications' : 'No notifications'), ntfTab === 'unread' ? 'Nothing waits for you.' : 'Steps that need your action and SLA reminders will show here.'));
      list.forEach(function (n) {
        var done = S.notifDone(n, u), isRead = done || S.isNotifRead(n, u), go = ntfOpen(n), long = (n.body || '').length > 240, open = false;
        var body = n.body ? h('div', { class: 'small ntf-body' + (long ? ' clamp' : '') }, n.body) : null;
        var more = long ? h('a', { href: 'javascript:void 0', class: 'small', onclick: function (e) { e.stopPropagation(); open = !open; body.classList.toggle('clamp', !open); more.textContent = open ? 'Show less' : 'Show more'; } }, 'Show more') : null;
        box.appendChild(h('div', { class: 'ntf' + (isRead ? '' : ' unread') + (go ? ' click' : ''), 'data-id': n.id, title: go ? 'Open ' + n.ref : '', onclick: go ? function () { if (!isRead) mark([n.id], true); go(); } : null },
          h('div', { class: 'ntf-top' }, h('div', null, isRead ? null : h('span', { class: 'ntf-dot', 'aria-label': 'Unread' }), done ? U.tone('ok', 'Done') : S.kindOf(n) === 'sla' ? U.tone('warn', 'SLA') : S.kindOf(n) === 'note' ? U.tone('mute', 'Info') : U.tone('info', 'Action'), ' ', n.severity === 'crit' && !done ? U.tone('crit', 'Urgent') : null, ' ', h('strong', null, n.subject.replace(/^\[SIMS\]\s*/, ''))),
            done ? null : h('button', { class: 'btn btn-ghost btn-sm ntf-tog', title: isRead ? 'Mark as unread' : 'Mark as read', onclick: function (e) { e.stopPropagation(); mark([n.id], !isRead); } }, isRead ? 'Mark unread' : 'Mark read')),
          body, more,
          h('div', { class: 'when' }, U.ago(n.ts) + ' · ' + n.channels.filter(function (c) { return c !== 'teams'; }).join(' + ') + ' · ' + (n.status === 'QUEUED' ? 'queued for delivery' : 'delivered') + (n.ref ? ' · ' + n.ref : ''))));
      });
      var total = (ntfTab === 'unread' ? unread : all).length;
      if (total > list.length) box.appendChild(h('div', { class: 'btn-row', style: 'padding:10px 14px' }, h('button', { class: 'btn btn-sm', onclick: function () { ntfMax += 100; draw(); } }, 'Show ' + Math.min(100, total - list.length) + ' more (' + (total - list.length) + ' left)')));
    }
    draw();
    U.drawer('Notifications', 'What needs your action, SLA reminders and rejected requests – action alerts turn "Done" once the step is completed. Other information alerts come by e-mail.', h('div', null, head, box));
    updateBadges();
  }

  document.addEventListener('DOMContentLoaded', boot);
  if (document.readyState !== 'loading') setTimeout(boot, 0);
})();
