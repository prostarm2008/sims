/* SIMS dashboards – HO Admin, HO TRCE, TRCE engineer (Central), Helpdesk, Engineer, Branch (TRCE / Team) */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, M = S.metrics;

  function kpi(label, val, sub, tone, route) {
    return h(route ? 'a' : 'div', { class: 'kpi t-' + (tone || ''), href: route ? '#' + route : null }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, label), h('span', { class: 'k-val' }, typeof val === 'number' ? U.n(val) : val), sub ? h('span', { class: 'k-sub' }, sub) : null);
  }
  function panel(title, sub, body, right) { return h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, title), sub ? h('span', { class: 'sub' }, sub) : null, right ? h('div', { class: 'right' }, right) : null), h('div', { class: 'panel-b' }, body)); }
  function flushPanel(title, sub, body, right) { return h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, title), sub ? h('span', { class: 'sub' }, sub) : null, right ? h('div', { class: 'right' }, right) : null), h('div', { class: 'panel-b flush' }, body)); }
  function link(label, route) { return h('a', { class: 'btn btn-sm', href: '#' + route }, label); }
  var series = function () { return [{ name: 'New', color: U.cssVar('--c-new') }, { name: 'Repaired', color: U.cssVar('--c-rep') }]; };

  function consumptionChart(branch) {
    var months = M.lastMonths(6), mc = M.monthlyConsumption(months, branch);
    return h('div', null, U.columns({ labels: months.map(function (m) { return m.label; }), series: [{ name: 'New', color: U.cssVar('--c-new'), values: mc.map(function (x) { return x.NEW; }) }, { name: 'Repaired', color: U.cssVar('--c-rep'), values: mc.map(function (x) { return x.REPAIRED; }) }], label: 'Spares issued per month' }), U.legend(series()));
  }
  function topSparesChart(branch) {
    var top = M.topSpares(90, branch).slice(0, 8);
    if (!top.length) return h('div', { class: 'empty' }, 'No spares issued in the last 90 days.');
    return U.hbars({ width: 400, rows: top.map(function (t) { var d = S.spareName(t.spare).replace(' Online UPS', '').replace('Module ', ''); return { label: d.length > 24 ? d.slice(0, 23) + '…' : d, values: [t.qty] }; }), series: [{ name: 'Issued', color: U.cssVar('--brand') }], labelWidth: 160, label: 'Top used spares, 90 days' });
  }
  function repairChart(loc) {
    var months = M.lastMonths(6), rs = M.repairStats(months, loc);
    var ok = rs.reduce(function (a, x) { return a + x.ok; }, 0), sc = rs.reduce(function (a, x) { return a + x.scrap; }, 0);
    return h('div', null,
      h('div', { class: 'small muted', style: 'margin-bottom:6px' }, '6-month success rate ', h('strong', { style: 'color:var(--fg)' }, (ok + sc ? (ok * 100 / (ok + sc)).toFixed(1) : '0') + '%'), ' · ' + U.n(ok) + ' repaired, ' + U.n(sc) + ' scrapped'),
      U.columns({ width: 400, labels: months.map(function (m) { return m.label; }), series: [{ name: 'Repaired', color: U.cssVar('--c-rep'), values: rs.map(function (x) { return x.ok; }) }, { name: 'Scrapped', color: U.cssVar('--c-scr'), values: rs.map(function (x) { return x.scrap; }) }], line: { name: 'Success rate', color: U.cssVar('--fg'), values: rs.map(function (x) { return x.rate; }) }, label: 'Repairs per month with success rate' }),
      U.legend([{ name: 'Repaired', color: U.cssVar('--c-rep') }, { name: 'Scrapped', color: U.cssVar('--c-scr') }, { name: 'Success rate (right axis)', color: U.cssVar('--fg') }]));
  }
  function scrapChart() {
    var months = M.lastMonths(6), tr = M.scrapTrend(months);
    return h('div', null, U.columns({ width: 400, labels: months.map(function (m) { return m.label; }), series: [{ name: 'Book value', color: U.cssVar('--c-scr'), values: tr.map(function (x) { return x.value; }) }], fmt: function (v) { return v >= 1000 ? '₹' + (v / 1000).toFixed(1) + 'k' : '₹' + v; }, yfmt: function (v) { return v >= 1000 ? Math.round(v / 1000) + 'k' : Math.round(v); }, label: 'Scrap book value per month' }),
      h('div', { class: 'small muted' }, 'Units: ' + tr.map(function (x, i) { return months[i].label + ' ' + x.qty; }).join(' · ')));
  }
  function branchStockChart() {
    var rows = S.state().branches.map(function (b) { var p = M.position(b.code); return { label: b.name, values: [p.newAvl, p.repAvl] }; }).sort(function (a, b) { return (b.values[0] + b.values[1]) - (a.values[0] + a.values[1]); });
    return h('div', null, U.hbars({ rows: rows, series: series(), label: 'Available stock by branch' }), U.legend(series()));
  }
  function lowStockTable(scope) {
    var vis = S.visibleLocs();
    var low = S.computeAlerts(scope).lowStock.filter(function (x) { return vis.indexOf(x.loc) >= 0; }).sort(function (a, b) { return (a.available / a.min) - (b.available / b.min); });
    if (!low.length) return h('div', { class: 'empty' }, h('strong', null, 'All stock above minimum'), 'No spare is below its minimum level.');
    return U.grid({ search: false, pageSize: 6, rows: low, columns: [
      { label: 'Location', value: function (r) { return S.locCode(r.loc); } },
      { label: 'Spare', value: function (r) { return S.spareName(r.spare); } },
      { label: 'Available', key: 'available', num: true }, { label: 'Min', key: 'min', num: true },
      { label: 'Suggest', key: 'reorder', num: true }] });
  }

  S.views.dashboard = function (el) {
    var u = S.session.user, st = S.state();
    if (u.role === 'HO_ADMIN') adminDash(el, u, st);
    else if (u.role === 'HO_TRCE') hoDash(el, u, st);
    else if (u.role === 'ENGINEER') engineerDash(el, u, st);
    else if (u.role === 'HELPDESK') helpdeskDash(el, u, st);
    else if (u.role === 'TRCE_ENGINEER') trceEngDash(el, u, st);
    else if (u.role === 'SPARE_DISPATCHER') return S.views.dispatcherDash(el, u);
    else branchDash(el, u, st);
    extras(el, u, st);
  };
  /* 1.3.0: request count vs spare item count vs quantity (Enhancement 6) and Direct repair & return (Enhancement 5) */
  function extras(el, u, st) {
    var scope = S.scopeFilter(u), from = new Date(S.clock.now() - 30 * 86400000).toISOString();
    var items = st.requests.filter(function (r) { return scope(r) && r.ts >= from; });
    var g = {}; items.forEach(function (r) { g[S.reqGroupId(r)] = 1; });
    var open = st.requests.filter(function (r) { return scope(r) && ['CLOSED', 'CANCELLED', 'REJECTED'].indexOf(r.status) < 0; }), og = {}; open.forEach(function (r) { og[S.reqGroupId(r)] = 1; });
    var dfr = S.dfrAll().filter(function (d) { return S.dfrVisible(d, u); });
    var c = {}; Object.keys(S.DFR_STATUS).forEach(function (k) { c[k] = 0; }); dfr.forEach(function (d) { var x = S.dfrCounts(d); Object.keys(x).forEach(function (k) { c[k] += x[k]; }); });
    var showDfr = ['ENGINEER', 'BRANCH_TEAM', 'BRANCH_TRCE', 'HO_TRCE', 'TRCE_ENGINEER', 'HO_ADMIN', 'HELPDESK'].indexOf(u.role) >= 0;
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' },
      u.role === 'TRCE_ENGINEER' ? null : panel('Spare requests · last 30 days', 'Request count = unique Spare Request IDs · item count = spare lines', h('div', { class: 'kpis', id: 'dash-req-counts' },
        kpi('Request count', Object.keys(g).length, Object.keys(og).length + ' open', 'new', 'requests'), kpi('Spare item count', items.length, open.length + ' open items', 'info', 'requests'),
        kpi('Requested quantity', items.reduce(function (a, r) { return a + (r.qty || 0); }, 0), 'units, all items', 'rep', 'requests'))),
      showDfr ? panel(u.role === 'ENGINEER' ? 'My faulty spares sent for repair' : 'Direct repair & return', 'Same unit repaired and returned to the engineer – no exchange', h('div', { class: 'kpis', id: 'dash-dfr' },
        u.role === 'ENGINEER' || u.role === 'BRANCH_TEAM' ? [kpi('Pending TRCE receipt', c.IN_TRANSIT, 'sent, not yet received', 'info', 'dfr'), kpi('Under repair', c.REPAIR_PENDING + c.REPAIR_IN_PROGRESS + c.AWAITING_COMPONENTS, '', 'warn', 'dfr'), kpi('Repaired – in transit to me', c.RETURN_TRANSIT, 'confirm receipt', c.RETURN_TRANSIT ? 'crit' : 'ok', 'dfr')]
          : [kpi('Awaiting receipt', c.IN_TRANSIT, 'from engineers', c.IN_TRANSIT ? 'crit' : 'ok', 'dfr'), kpi('Under repair', c.REPAIR_PENDING + c.REPAIR_IN_PROGRESS + c.AWAITING_COMPONENTS, c.AWAITING_COMPONENTS + ' awaiting components', 'warn', 'dfr'), kpi('Ready for return', c.READY_RETURN + c.UNREPAIRED_READY, c.RETURN_TRANSIT + ' pending engineer receipt', c.READY_RETURN ? 'crit' : 'ok', 'dfr')])) : null));
  }

  function reqGrid(rows, extra) {
    return U.grid({ search: false, pageSize: 8, rows: rows, onRow: function (r) { S.open.request(r.id); }, emptyTitle: 'Nothing here', columns: [
      { label: 'P', key: 'priority', render: function (r) { return U.prio(r.priority); } }, { label: 'Request', key: 'id', cls: 'mono' }, { label: 'Ticket ID', key: 'callNo', cls: 'mono' },
      { label: 'Customer', key: 'customer' }, { label: 'Spare', value: function (r) { return S.spareName(r.issuedSpare || r.spare); } },
      { label: 'Status', render: function (r) { return U.reqChip(r); }, value: function (r) { return r.status; } },
      { label: 'Progress', nosort: true, noExport: true, render: function (r) { return U.route(r, true); } }].concat(extra || []) });
  }
  // Requests whose next step is for this user, as cards with the mini tracker
  function myActions(u, st) {
    return st.requests.filter(function (r) { var nx = S.reqNext(r, u); return nx.mine && nx.label; })
      .sort(function (a, b) { return a.priority < b.priority ? -1 : a.priority > b.priority ? 1 : a.ts < b.ts ? -1 : 1; });
  }
  function actionPanel(u, st, sub, emptyText, route) {
    var q = myActions(u, st);
    return h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Needs your action (' + q.length + ')'), h('span', { class: 'sub' }, sub), q.length > 8 && route ? h('div', { class: 'right' }, link('See all ' + q.length, route)) : null),
      S.actionCards(q.slice(0, 8), emptyText));
  }
  function engineerDash(el, u, st) {
    var mine = st.requests.filter(function (r) { return r.raisedBy === u.userId || r.engineer === u.empId; });
    var done = ['CLOSED', 'CANCELLED', 'REJECTED'];
    var open = mine.filter(function (r) { return done.indexOf(r.status) < 0; });
    var pend = mine.filter(function (r) { return ['PENDING_HO', 'DISPATCHED', 'DELIVERED', 'BR_APPROVED'].concat(S.DISPATCH_WAIT).indexOf(r.status) >= 0 || (r.status === 'ISSUED' && !r.engReceivedDate); });
    var closed = mine.filter(function (r) { return done.indexOf(r.status) >= 0; });
    var ret = st.faulty.filter(function (f) { return f.engineer === u.empId && f.status === 'PENDING_RETURN'; });
    var overdue = ret.filter(function (f) { return S.daysBetween(f.installedAt, S.clock.now()) >= window.SIMS_CONFIG.faultyReminderDays[0]; });
    el.appendChild(S.pageHead('Hello, ' + u.name.split(' ')[0], S.locName(u.branch) + '. Your spare requests and what each one is waiting for.', [h('a', { class: 'btn btn-primary', href: '#request-new' }, U.icon('plus'), 'New spare request')]));
    el.appendChild(h('div', { class: 'kpis' },
      kpi('Requested spares', open.length, 'Open requests you raised or own', 'new', 'requests'),
      kpi('Pending deliveries', pend.length, 'Not yet in your hands', pend.length ? 'info' : 'ok', 'requests'),
      kpi('Closed requests', closed.length, 'Closed, cancelled or rejected', 'ok', 'requests'),
      kpi('Returnable pending', ret.length, ret.length ? overdue.length + ' overdue · faulty spare to send back' : 'Faulty spare still to send back', overdue.length ? 'crit' : ret.length ? 'warn' : 'ok', 'faulty')));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(actionPanel(u, st, 'Confirm receipt, record the replacement, return the faulty part.', 'Nothing waiting on you. New requests appear here when the spare reaches you.', 'requests'));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(flushPanel('My requests', 'Newest first', mine.length ? reqGrid(mine.slice().reverse()) : h('div', { class: 'empty' }, 'No requests yet.'), link('All my requests', 'requests')));
  }
  function helpdeskDash(el, u, st) {
    var all = st.requests;
    var cnt = function (f) { return all.filter(f).length; };
    var today = S.todayStr();
    var mineToday = all.filter(function (r) { return r.raisedBy === u.userId && r.ts.slice(0, 10) === today; }).length;
    el.appendChild(S.pageHead('Helpdesk', 'Raise spare requests for any branch and track them to closure.', [link('Raise spare request', 'request-new'), link('All requests', 'requests')]));
    el.appendChild(h('div', { class: 'kpis' },
      kpi('Raised by me today', mineToday, '', 'new'),
      kpi('Pending HO approval', cnt(function (r) { return r.status === 'PENDING_HO'; }), 'escalated – no branch stock', 'warn', 'requests'),
      kpi('In transit', cnt(function (r) { return r.status === 'DISPATCHED'; }), 'dispatched by HO', 'info', 'requests'),
      kpi('Ready / with engineer', cnt(function (r) { return ['BR_APPROVED', 'DELIVERED', 'ISSUED'].indexOf(r.status) >= 0; }), 'at the branch', 'ok', 'requests'),
      kpi('P1 open', cnt(function (r) { return r.priority === 'P1' && ['CLOSED', 'CANCELLED', 'REJECTED', 'INSTALLED'].indexOf(r.status) < 0; }), 'site down', 'crit', 'requests')));
    el.appendChild(h('div', { style: 'height:16px' }));
    var openRows = all.filter(function (r) { return ['CLOSED', 'CANCELLED', 'REJECTED', 'INSTALLED'].indexOf(r.status) < 0; }).slice().reverse();
    el.appendChild(flushPanel('Open requests – all branches', 'Newest first', reqGrid(openRows, [{ label: 'Branch', key: 'branch' }, { label: 'Age', value: function (r) { return U.ago(r.ts); }, sortv: function (r) { return r.ts; } }]), link('All requests', 'requests')));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' }, panel('Requests by customer category', 'Last 90 days · returnable vs non-returnable', categoryChart()), panel('Requests by product line', 'Spare required for · last 90 days', productLineChart())));
  }
  function trceEngDash(el, u, st) {
    var myLoc = S.hoLocOf(u);
    var mine = st.faulty.filter(function (f) { return S.isHO(f.location) && f.assignedTo === u.userId && (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS'); }).sort(function (a, b) { return a.awaitingSince < b.awaitingSince ? -1 : 1; });
    var rd = window.SIMS_CONFIG.repairReminderDays, age = function (f) { return S.daysBetween(f.awaitingSince, S.clock.now()); };
    var overdue = mine.filter(function (f) { return age(f) >= rd[0]; });
    var held = st.spares.reduce(function (a, s) { return a + S.heldWithTrce(myLoc, s.code); }, 0), sentHov = S.pendingHandover(myLoc);
    var from = new Date(S.clock.now() - 30 * 86400000).toISOString();
    var done = st.faulty.filter(function (f) { return f.repairedBy === u.userId && f.closedAt && f.closedAt >= from; });
    var unassigned = st.faulty.filter(function (f) { return f.location === myLoc && f.status === 'AWAITING_REPAIR' && !f.assignedTo; }).length;
    el.appendChild(S.pageHead('Hello, ' + u.name.split(' ')[0], 'TRCE Engineer · Central TRCE, Mumbai', [link('My repair bench', 'repair')]));
    el.appendChild(h('div', { class: 'kpis' },
      kpi('On my bench', mine.length, mine.filter(function (f) { return f.status === 'REPAIR_IN_PROGRESS'; }).length + ' in progress', mine.length ? 'warn' : 'ok', 'repair'),
      kpi('Overdue', overdue.length, '≥ ' + rd[0] + ' days waiting', overdue.length ? 'crit' : 'ok', 'repair'),
      kpi('Repaired – to hand over', held, sentHov ? sentHov + ' handed over, waiting for HO TRCE' : 'Central TRCE, not yet in HO stock', held ? 'warn' : 'ok', 'repair'),
      kpi('Done in 30 days', done.length, done.filter(function (f) { return f.outcome === 'SCRAP'; }).length + ' recommended for scrap', 'rep'),
      kpi('Waiting for handover', unassigned, 'received by HO TRCE, no engineer yet', 'info'),
      compKpi(u)));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(flushPanel('Handed over to me', 'Oldest first', mine.length ? U.grid({ search: false, pageSize: 10, rows: mine, onRow: function (f) { S.open.faulty(f.id); }, columns: [
      { label: 'Faulty ID', key: 'id', cls: 'mono' }, { label: 'Spare', value: function (f) { return S.spareName(f.spare); } }, { label: 'S/N', key: 'oldSerial', cls: 'mono' }, { label: 'From', key: 'branch' },
      { label: 'Status', render: function (f) { return U.chip(S.FLT_STATUS, f.status); }, value: function (f) { return f.status; } },
      { label: 'Days', value: age, num: true }, { label: 'Reminder', nosort: true, render: function (f) { return U.level(rd.filter(function (d) { return age(f) >= d; }).length); } },
      { label: '', nosort: true, render: function (f) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function (e) { e.stopPropagation(); S.dlg.repairOutcome(f); } }, 'Result'); } }] }) : h('div', { class: 'empty' }, h('strong', null, 'Bench is clear'), 'HO TRCE hands faulty units to you after receiving them.'), link('Repair bench', 'repair')));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' }, panel(S.hoName(myLoc) + ' repair success', 'Last 6 months', repairChart(myLoc)), panel('Top used spares', 'Last 90 days, all branches', topSparesChart())));
  }
  // Components Inventory card for TRCE engineers and Branch TRCE
  function compKpi(u) {
    if (!S.compOwnerOfUser) return null;
    var o = S.compOwnerOfUser(u), rows = S.compStockList({ owner: o }), pend = (S.state().componentTransfers || []).filter(function (t) { return t.to === o && (t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED'); }).length;
    return kpi('My components', rows.reduce(function (a, r) { return a + r.availableQty; }, 0), pend ? pend + ' transfer(s) to receive' : rows.filter(function (r) { return r.availableQty; }).length + ' types in stock', pend ? 'warn' : 'rep', pend ? 'comp-receive' : 'components');
  }
  S.compKpi = compKpi;
  function categoryChart() {
    var from = new Date(S.clock.now() - 90 * 86400000).toISOString(), map = {};
    S.state().requests.forEach(function (r) { if (r.ts >= from && r.customerCategory) { map[r.customerCategory] = map[r.customerCategory] || [0, 0]; map[r.customerCategory][r.returnable === 'No' ? 1 : 0]++; } });
    var rows = S.CUSTOMER_CATEGORY.map(function (c) { return { label: c, values: map[c] || [0, 0] }; });
    return h('div', null, U.hbars({ width: 460, labelWidth: 160, rows: rows, series: [{ name: 'Returnable', color: U.cssVar('--c-new') }, { name: 'Non-returnable', color: U.cssVar('--c-flt') }], label: 'Requests by customer category' }),
      U.legend([{ name: 'Returnable', color: U.cssVar('--c-new') }, { name: 'Non-returnable', color: U.cssVar('--c-flt') }]));
  }

  function adminDash(el, u, st) {
    var n = M.national();
    var al = S.computeAlerts();
    el.appendChild(S.pageHead('Good ' + greet() + ', ' + u.name.split(' ')[0], 'Pan-India spare inventory across ' + S.HO_LOCS.length + ' HO TRCE locations and ' + st.branches.length + ' branches.', [link('Reports', 'reports'), link('Audit trail', 'audit')]));
    el.appendChild(h('div', { class: 'kpis' },
      kpi('Total inventory', n.NEW + n.REPAIRED + n.FAULTY + n.SCRAP, U.inrShort(n.value + n.faultyValue + n.scrapValue) + ' book value'),
      kpi('New inventory', n.NEW, U.n(n.newAvl) + ' available', 'new', 'stock'),
      kpi('Repaired inventory', n.REPAIRED, U.n(n.repAvl) + ' available', 'rep', 'stock'),
      kpi('Faulty inventory', n.FAULTY, 'returned, awaiting or in repair', 'flt', 'faulty'),
      kpi('Scrap inventory', n.SCRAP, U.inrShort(n.scrapValue) + ' awaiting disposal', 'scr', 'scrap'),
      kpi('Waiting for you', al.scrap.length + al.approvals.length, al.scrap.length + ' scrap · ' + al.approvals.length + ' adjustments', al.scrap.length + al.approvals.length ? 'warn' : 'ok', al.scrap.length ? 'scrap' : 'adjustments')));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(flushPanel('HO TRCE locations', 'Separate inventories · approvals and dispatch per location', hoLocTable(st), link('Stock ledger', 'stock')));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' },
      panel('Branch stock comparison', 'Available units', branchStockChart()),
      panel('Monthly consumption', 'Spares issued against service calls', consumptionChart())));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols-3' },
      panel('Top used spares', 'Last 90 days', topSparesChart()),
      panel('Repair success rate', 'Branch + HO repair centre', repairChart()),
      panel('Scrap trend', 'Book value recommended for scrap', scrapChart())));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' },
      flushPanel('Low stock', 'Below minimum level', lowStockTable(), link('Forecast', 'forecast')),
      flushPanel('Approvals pending with HO Admin', null, approvalsList(al), null)));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' }, panel('Requests by customer category', 'Last 90 days · returnable vs non-returnable', categoryChart()), panel('Requests by product line', 'Spare required for · last 90 days', productLineChart())));
  }
  // HO Admin: Mumbai, Pune and Ahmedabad side by side
  function hoLocTable(st) {
    var al = S.computeAlerts('HO_ALL');
    var rows = S.HO_LOCS.map(function (l) {
      var p = M.position(l), low = al.lowStock.filter(function (x) { return x.loc === l; });
      return { loc: l, code: S.locCode(l), name: S.hoName(l), newAvl: p.newAvl, repAvl: p.repAvl, transit: st.dispatches.filter(function (d) { return d.from === l && d.status === 'IN_TRANSIT'; }).reduce(function (a, d) { return a + d.lines.reduce(function (x, y) { return x + y.qty; }, 0); }, 0),
        faulty: p.FAULTY, low: low.filter(function (x) { return x.available > 0; }).length, out: low.filter(function (x) { return !x.available; }).length,
        pendHo: st.requests.filter(function (r) { return r.status === 'PENDING_HO' && S.reqHoLoc(r) === l; }).length, pendDsp: st.requests.filter(function (r) { return S.awaitingDispatch(r) && S.reqHoLoc(r) === l; }).length,
        value: p.value, comps: l === S.HO && S.compStockList ? S.compStockList({ owner: S.HO }).reduce(function (a, r) { return a + r.availableQty; }, 0) : '' };
    });
    return U.grid({ search: false, rows: rows, totals: true, exportName: 'HO TRCE locations', onRow: function (r) { S.go('stock'); }, columns: [
      { label: 'HO TRCE', key: 'code', cls: 'mono' }, { label: 'Location', key: 'name' }, { label: 'New avl', key: 'newAvl', num: true, total: true, grp: true }, { label: 'Rep avl', key: 'repAvl', num: true, total: true },
      { label: 'Dispatched, in transit', key: 'transit', num: true, total: true }, { label: 'Faulty', key: 'faulty', num: true, total: true }, { label: 'Low', key: 'low', num: true, total: true, grp: true }, { label: 'Out of stock', key: 'out', num: true, total: true },
      { label: 'Pending approval', key: 'pendHo', num: true, total: true, grp: true }, { label: 'Pending dispatch', key: 'pendDsp', num: true, total: true }, { label: 'Components (central)', key: 'comps', num: true }, { label: 'Value ₹', key: 'value', num: true, total: true, fmt: U.n }] });
  }
  function approvalsList(al) {
    var rows = al.scrap.map(function (s) { return { kind: 'Scrap', id: s.id, what: S.spareName(s.spare) + ' · S/N ' + s.serial, val: U.inr(s.value), route: 'scrap', ts: s.ts }; })
      .concat(al.approvals.map(function (a) { return { kind: a.type === 'WRITE_OFF' ? 'Write-off' : a.type === 'TRANSIT_SHORTAGE' ? 'Transit shortage' : a.type === 'RECONCILIATION' ? 'Count variance' : 'Adjustment', id: a.id, what: (a.delta > 0 ? '+' : '') + a.delta + ' × ' + S.spareName(a.spare) + ' at ' + (a.loc === S.HO ? 'HO' : a.loc), val: a.byName, route: 'adjustments', ts: a.ts }; }));
    if (!rows.length) return h('div', { class: 'empty' }, h('strong', null, 'Nothing to approve'), 'Scrap and stock adjustments that need you will show here.');
    return h('ul', { class: 'todo' }, rows.slice(0, 8).map(function (r) { return h('li', null, U.tone(r.kind === 'Scrap' ? 'crit' : 'warn', r.kind), h('div', { class: 'what' }, h('span', { class: 'mono small' }, r.id), ' ', r.what, h('small', null, r.val + ' · ' + U.ago(r.ts))), link('Review', r.route)); }));
  }

  function hoDash(el, u, st) {
    // a user who works for several HO locations (HO TRCE Head …) sees them together
    var locs = S.hoLocsOf(u), multi = locs.length > 1, my = S.hoLocOf(u), at = function (l) { return locs.indexOf(l) >= 0; }, al = S.computeAlerts(multi ? 'HO_ALL' : my);
    var ho = locs.reduce(function (a, l) { var p = M.position(l); a.newAvl += p.newAvl; a.repAvl += p.repAvl; return a; }, { newAvl: 0, repAvl: 0 });
    var code = multi ? (locs.length === S.HO_LOCS.length ? 'All 3 HO' : 'HO ' + locs.map(function (l) { return S.locCode(l).slice(3); }).join('+')) : S.locCode(my), names = multi ? S.hoNames(locs) : S.hoName(my), city = multi ? locs.map(function (l) { return S.hoSite(l).city; }).join(' / ') : S.hoSite(my).city;
    var n = { newAvl: 0, repAvl: 0, transit: 0 }; st.branches.forEach(function (b) { var p = M.position(b.code); n.newAvl += p.newAvl; n.repAvl += p.repAvl; n.transit += p.transit; });
    var pend = st.requests.filter(function (r) { return r.status === 'PENDING_HO' && at(S.reqHoLoc(r)); });
    var toDsp = st.requests.filter(function (r) { return S.awaitingDispatch(r) && at(S.reqHoLoc(r)); });
    var queue = st.faulty.filter(function (f) { return at(f.location) && (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS'); });
    var toHand = queue.filter(function (f) { return !f.assignedTo; });
    var inbound = st.faulty.filter(function (f) { return f.status === 'IN_TRANSIT_HO' && at(S.fltHoLoc(f)); });
    var scrapEval = st.scrap.filter(function (s) { return s.status === 'APPROVAL_PENDING' && at(s.loc || S.HO); }).length;
    var hovQty = locs.reduce(function (a, l) { return a + S.pendingHandover(l); }, 0);
    var low = al.lowStock.filter(function (x) { return at(x.loc); });
    el.appendChild(S.pageHead('HO TRCE dashboard · ' + (S.isTrceHead(u) ? 'HO TRCE Head' : names), (multi ? names : code) + ' stock, the requests sent to ' + city + ' and ' + (multi ? 'their repair centres.' : 'its repair centre.'), [link('Approve requests', 'approvals'), link('Receive new stock', 'grn')]));
    el.appendChild(h('div', { class: 'kpis' },
      kpi(code + ' available', ho.newAvl + ho.repAvl, U.n(ho.newAvl) + ' new · ' + U.n(ho.repAvl) + ' repaired', 'new', 'stock'),
      kpi('Low / out of stock', low.length, low.filter(function (x) { return !x.available; }).length + ' out of stock at ' + city, low.length ? 'crit' : 'ok', 'stock'),
      kpi('Branch stock', n.newAvl + n.repAvl, 'available at branches · ' + U.n(n.transit) + ' in transit', 'rep', 'stock'),
      kpi('Pending requests', pend.length, pend.filter(function (r) { return r.priority === 'P1'; }).length + ' critical (P1)', pend.length ? 'crit' : 'ok', 'approvals'),
      kpi('Pending dispatch', toDsp.length, 'approved · with the Spare Dispatcher of ' + city, toDsp.length ? 'warn' : 'ok', 'pending-dispatch'),
      kpi('Faulty at ' + code, queue.length, toHand.length + ' to hand over · ' + inbound.length + ' on the way' + (hovQty ? ' · ' + hovQty + ' repaired to receive' : ''), toHand.length || hovQty ? 'warn' : 'flt', 'repair'),
      kpi('Scrap evaluation', scrapEval, 'awaiting HO Admin approval', 'scr', 'scrap')));
    if (multi) { el.appendChild(h('div', { style: 'height:16px' })); el.appendChild(flushPanel('HO TRCE locations', 'Separate inventories · when you approve, choose the location that dispatches', hoLocTable(st), link('Stock ledger', 'stock'))); }
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(actionPanel(u, st, 'Approve, receive faulty units, hand over for repair. Dispatch is done by the Spare Dispatcher of your HO location.', 'Nothing waiting on you right now.', 'requests'));
    el.appendChild(h('div', { style: 'height:16px' }));
    var pendList = pend.slice().sort(function (a, b) { return a.priority < b.priority ? -1 : a.priority > b.priority ? 1 : a.ts < b.ts ? -1 : 1; });
    el.appendChild(h('div', { class: 'cols-wide' },
      flushPanel('Pending requests', 'Waiting for your approval', pendList.length ? U.grid({ search: false, pageSize: 8, rows: pendList, onRow: function (r) { S.open.request(r.id); }, columns: [
        { label: 'P', key: 'priority', render: function (r) { return U.prio(r.priority); } }, { label: 'Request', key: 'id', cls: 'mono' }, { label: 'Branch', key: 'branch' },
        { label: 'Spare', value: function (r) { return S.spareName(r.spare); } }, { label: 'Qty', key: 'qty', num: true },
        multi ? { label: 'Available', value: function (r) { return locs.map(function (l) { return S.locCode(l).slice(3) + ' ' + S.available(l, r.spare).total; }).join(' · '); }, cls: 'nowrap' } : { label: S.locCode(my) + ' avl', value: function (r) { return S.available(my, r.spare).total; }, num: true }, { label: 'Waiting', value: function (r) { return U.ago(r.ts); }, sortv: function (r) { return r.ts; } }] }) : h('div', { class: 'empty' }, h('strong', null, 'No requests waiting'), 'New escalations from branches appear here.'), link('Open approvals', 'approvals')),
      flushPanel('Low stock', code + ' and branches', lowStockTable(), link('Forecast', 'forecast'))));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' },
      panel('Branch-wise stock', 'Available units', branchStockChart()),
      flushPanel(names + ' repair queue', 'Oldest first · repaired by its TRCE engineers', queue.length ? U.grid({ search: false, pageSize: 7, rows: queue.slice().sort(function (a, b) { return a.awaitingSince < b.awaitingSince ? -1 : 1; }), onRow: function (r) { S.open.faulty(r.id); }, columns: [
        { label: 'Faulty ID', key: 'id', cls: 'mono' }, { label: 'Spare', value: function (r) { return S.spareName(r.spare); } }, { label: 'From', key: 'branch' },
        { label: 'TRCE engineer', value: function (r) { return r.assignedToName || '— hand over —'; } },
        { label: 'Days', value: function (r) { return S.daysBetween(r.awaitingSince, S.clock.now()); }, num: true }] }) : h('div', { class: 'empty' }, 'HO repair queue is empty.'), link('Repair centre', 'repair'))));
  }

  function branchDash(el, u, st) {
    var b = u.branch, p = M.position(b), r = function (code) { return S.stockRow(b, code); };
    var myReq = st.requests.filter(function (x) { return x.branch === b; });
    var pendingReq = myReq.filter(function (x) { return ['PENDING_HO', 'DISPATCHED'].concat(S.DISPATCH_WAIT).indexOf(x.status) >= 0; });
    var ready = myReq.filter(function (x) { return x.status === 'BR_APPROVED' || x.status === 'DELIVERED'; });
    var pendRet = st.faulty.filter(function (f) { return f.branch === b && f.status === 'PENDING_RETURN'; });
    var overdue = pendRet.filter(function (f) { return S.daysBetween(f.installedAt, S.clock.now()) >= window.SIMS_CONFIG.faultyReminderDays[0]; });
    var inbound = st.dispatches.filter(function (d) { return d.to === b && d.status === 'IN_TRANSIT' && d.deliverTo !== 'ENGINEER' && d.deliverTo !== 'END_USER'; });
    var toReceive = st.faulty.filter(function (f) { return f.branch === b && f.status === 'RETURN_SUBMITTED'; });
    var bench = st.faulty.filter(function (f) { return f.location === b && (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS'); });
    var withTrce = st.spares.reduce(function (a, s) { return a + r(s.code).REP_TRCE; }, 0);
    var isTrce = u.role === 'BRANCH_TRCE';
    el.appendChild(S.pageHead(S.locName(b) + ' branch', (isTrce ? 'Branch TRCE' : 'Branch team') + ' view · ' + (S.branch(b) ? S.branch(b).region + ' region, ' + S.branch(b).state : ''), [link('Raise spare request', 'request-new')]));
    el.appendChild(h('div', { class: 'kpis' },
      kpi('Available new', p.newAvl, U.n(p.NEW - p.newAvl) + ' reserved / in transit', 'new', 'stock'),
      kpi('Available repaired', p.repAvl, isTrce ? U.n(withTrce) + ' with TRCE to hand over' : 'refurbished, ready to use', 'rep', 'stock'),
      kpi('Faulty stock', p.FAULTY, bench.length + ' on the repair bench', 'flt', isTrce ? 'repair' : 'faulty'),
      kpi('Requests pending', pendingReq.length, pendingReq.filter(function (x) { return x.status === 'PENDING_HO'; }).length + ' with HO · ' + inbound.length + ' shipments due', 'warn', 'requests'),
      kpi('Installations pending return', pendRet.length, overdue.length + ' overdue (≥ ' + window.SIMS_CONFIG.faultyReminderDays[0] + ' days)', overdue.length ? 'crit' : 'ok', 'faulty'),
      isTrce ? compKpi(u) : null));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(actionPanel(u, st, 'Receive, issue, repair – click a card to act.', 'Nothing waiting on you right now.', 'requests'));
    el.appendChild(h('div', { style: 'height:16px' }));
    var todo = [];
    if (!isTrce && inbound.length) todo.push([inbound.length, 'Shipments to receive', 'Confirm receipt with the date the courier delivered', 'receive', 'Receive']);
    if (!isTrce && ready.length) todo.push([ready.length, 'Spares ready to issue', 'Reserved for a service call – issue to the engineer', 'issue', 'Issue']);
    var withEng = myReq.filter(function (x) { return x.status === 'ISSUED'; });
    if (!isTrce && withEng.length) todo.push([withEng.length, 'Spares with engineers', 'Replacement not yet recorded', 'issue', 'View']);
    if (pendRet.length) todo.push([pendRet.length, 'Faulty spares to collect', overdue.length + ' overdue – return the old part with serial and photo', 'faulty', 'Return']);
    if (isTrce && toReceive.length) todo.push([toReceive.length, 'Faulty spares handed to you', 'Receive them into the faulty ledger', 'repair', 'Receive']);
    if (isTrce && bench.length) todo.push([bench.length, 'On the repair bench', 'Record repaired / not repairable', 'repair', 'Repair']);
    if (isTrce && withTrce) todo.push([withTrce, 'Repaired units with you', 'Hand them over to the Branch Team – only they issue to engineers', 'repair', 'Hand over']);
    var todoEl = todo.length ? h('ul', { class: 'todo' }, todo.map(function (t) { return h('li', null, h('span', { class: 'cnt' }, t[0]), h('div', { class: 'what' }, h('strong', null, t[1]), h('small', null, t[2])), link(t[4], t[3])); }))
      : h('div', { class: 'empty' }, h('strong', null, 'All caught up'), 'Nothing is waiting on your branch right now.');
    var stockRows = st.spares.filter(function (s) { var x = r(s.code); return s.branchMinStock || S.BUCKET_KEYS.some(function (k) { return x[k]; }); });
    el.appendChild(h('div', { class: 'cols-wide' },
      flushPanel('Branch stock', 'Rows in red are below the branch minimum', U.grid({ search: false, pageSize: 10, rows: stockRows, rowClass: function (s) { return s.branchMinStock && S.available(b, s.code).total < s.branchMinStock ? 'low' : ''; }, onRow: function (s) { S.open.spare(s.code, b); }, columns: [
        { label: 'Spare', value: function (s) { return s.desc; } },
        { label: 'New', value: function (s) { return r(s.code).NEW_AVL; }, num: true, grp: true }, { label: 'Repaired', value: function (s) { return r(s.code).REP_AVL; }, num: true },
        { label: 'Reserved', value: function (s) { return r(s.code).NEW_RSV + r(s.code).REP_RSV; }, num: true }, { label: 'Transit', value: function (s) { return r(s.code).NEW_TRN + r(s.code).REP_TRN; }, num: true },
        { label: 'Faulty', value: function (s) { return M.position(b, s.code).FAULTY; }, num: true, grp: true }, { label: 'Min', value: function (s) { return s.branchMinStock || 0; }, num: true }] }), link('Stock ledger', 'stock')),
      flushPanel('Your to-do', null, todoEl)));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' },
      panel('Monthly consumption', 'Spares issued at ' + S.locName(b), consumptionChart(b)),
      flushPanel('Installations pending faulty return', 'Reminders at ' + window.SIMS_CONFIG.faultyReminderDays.join(' / ') + ' days', pendRet.length ? U.grid({ search: false, pageSize: 6, rows: pendRet.slice().sort(function (a, c) { return a.installedAt < c.installedAt ? -1 : 1; }), onRow: function (f) { S.open.faulty(f.id); }, columns: [
        { label: 'Ticket ID', key: 'callNo', cls: 'mono' }, { label: 'Spare', value: function (f) { return S.spareName(f.spare); } }, { label: 'Engineer', key: 'engineerName' },
        { label: 'Days', value: function (f) { return S.daysBetween(f.installedAt, S.clock.now()); }, num: true },
        { label: 'Escalation', render: function (f) { var a = S.daysBetween(f.installedAt, S.clock.now()); return U.level(window.SIMS_CONFIG.faultyReminderDays.filter(function (d) { return a >= d; }).length); }, nosort: true }] }) : h('div', { class: 'empty' }, 'Every faulty spare has been returned.'), link('Faulty returns', 'faulty'))));
  }
  function productLineChart() {
    var from = new Date(S.clock.now() - 90 * 86400000).toISOString(), map = {};
    S.state().requests.forEach(function (r) { if (r.ts >= from && r.requiredFor) map[r.requiredFor] = (map[r.requiredFor] || 0) + 1; });
    return U.hbars({ width: 460, labelWidth: 140, rows: S.REQUIRED_FOR.map(function (c) { return { label: c, values: [map[c] || 0] }; }), series: [{ name: 'Requests', color: U.cssVar('--brand') }], label: 'Requests by product line' });
  }
  function greet() { var hr = S.clock.now().getHours(); return hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'; }
})();
