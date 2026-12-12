/* SIMS – Spare Dispatcher (HO): dashboard, Pending Dispatch, Dispatch Register, shipment tracking and dispatch reports.
   HO TRCE approves; the Spare Dispatcher dispatches. HO TRCE and HO Admin see everything here read-only. */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, C = window.SIMS_CONFIG;
  function st() { return S.state(); }
  function me() { return S.session.user; }
  function gap(el) { el.appendChild(h('div', { style: 'height:16px' })); }
  function kpi(label, val, sub, tone, route) { return h(route ? 'a' : 'div', { class: 'kpi t-' + (tone || ''), href: route ? '#' + route : null }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, label), h('span', { class: 'k-val' }, typeof val === 'number' ? U.n(val) : val), h('span', { class: 'k-sub' }, sub || '')); }
  function panel(title, sub, body) { return h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, title), sub ? h('span', { class: 'sub' }, sub) : null), h('div', { class: 'panel-b' }, body)); }
  function hrs(x) { if (x === null || x === undefined) return ''; return x < 48 ? Math.round(x * 10) / 10 + ' h' : Math.round(x / 24 * 10) / 10 + ' d'; }
  function ageH(r) { return r.decidedAt ? (S.clock.now() - new Date(r.decidedAt)) / 3600000 : 0; }
  function slaH(r) { return ((C.dispatchSlaHours || { P1: 4, P2: 12, P3: 24 })[r.priority]) || 24; }
  // each HO TRCE location has its own Spare Dispatcher and queue; HO Admin sees all three (null = all)
  // scope = the HO locations the user works for (a dispatcher may serve two, e.g. Mumbai + Pune); null = all (HO Admin)
  S.myHoScope = function (u) { u = u || me(); return u && S.LOC_ROLES.indexOf(u.role) >= 0 ? S.hoLocsOf(u) : null; };
  function inScope(sc, l) { return !sc || [].concat(sc).indexOf(l) >= 0; }
  function scName(sc) { return S.hoNames([].concat(sc)); }
  function oneLoc() { var sc = S.myHoScope(); return !!sc && sc.length === 1; }
  S.pendingDispatch = function (loc) { if (loc === undefined) loc = S.myHoScope(); return st().requests.filter(function (r) { return S.awaitingDispatch(r) && inScope(loc, S.reqHoLoc(r)); }).sort(function (a, b) { return a.priority < b.priority ? -1 : a.priority > b.priority ? 1 : (a.decidedAt || a.ts) < (b.decidedAt || b.ts) ? -1 : 1; }); };
  S.hoDispatches = function (loc) { if (loc === undefined) loc = S.myHoScope(); return st().dispatches.filter(function (d) { return d.type === 'REQUEST' && S.isHO(d.from) && inScope(loc, d.from); }); };

  /* ---------------- Dispatch dialog (Spare Dispatcher only) ---------------- */
  S.dlg.dispatch = function (r) {
    if (me().role !== 'SPARE_DISPATCHER') return U.toast('Only the Spare Dispatcher dispatches approved requests.', 'err');
    if (!S.worksAt(me(), S.reqHoLoc(r))) return U.toast(r.id + ' is dispatched by the Spare Dispatcher of ' + S.hoName(S.reqHoLoc(r)) + '.', 'err');
    if (S.adapter.pull && !r._fresh) { S.adapter.pull().then(function () { var f = S.find('requests', r.id); if (f && S.awaitingDispatch(f)) S.dlg.dispatch(Object.assign({}, f, { _fresh: true })); else U.toast(r.id + ' was already dispatched or cancelled.', 'err'); }); return; }
    var approved = (r.alloc || []).reduce(function (a, x) { return a + x.qty; }, 0);
    var engs = S.engineersOf(r.branch);
    var direct = function (v) { return v.deliverTo === 'ENGINEER' || v.deliverTo === 'END_USER'; };
    // Installation required = No: to the branch (it hands over) or straight to the customer / dealer – the request closes; no engineer
    var noInst = S.noInstall(r), cust = function (v) { return v.deliverTo === 'CUSTOMER'; };
    var dests = Object.keys(S.DELIVER_TO).filter(function (k) { return noInst ? k === 'BRANCH' || k === 'CUSTOMER' : k !== 'CUSTOMER'; });
    U.formModal({
      title: 'Dispatch ' + r.id, subtitle: S.spareName(r.spare) + ' · call ' + r.callNo + ' · ' + S.locName(r.branch), wide: true,
      intro: h('div', { class: 'stack', style: 'gap:8px;margin-bottom:10px' },
        h('div', { class: 'avail-box ok' }, h('strong', null, 'Approved by ' + (r.decidedByName || r.decidedBy || 'HO TRCE') + (r.decidedAt ? ' on ' + U.dtt(r.decidedAt) : '') + ': '), approved + ' × ' + S.spareName(r.spare) + ' (' + (r.alloc || []).map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + ') + ') reserved at ' + S.hoName(S.reqHoLoc(r)) + (r.approvalType === 'PARTIAL' || r.status === 'PARTIAL' ? ' – partial approval of ' + r.qty : '') + '.' + (r.approvalRemarks ? ' Remarks: ' + r.approvalRemarks : '')),
        noInst ? h('div', { class: 'avail-box warn' }, h('strong', null, 'Installation not required'), ' (e.g. spare for a dealer). Choose “Direct customer” to send it straight to ' + (r.customer || 'the customer') + ' – the request closes, no engineer, no faulty return. Or send it to the Branch, which hands it over.') : null,
        h('div', { class: 'small muted' }, 'A dispatch number and tracking number are generated. To Branch: the Branch Team receives it, then issues it. To Engineer / End user: it goes straight to the engineer, who confirms receipt. You cannot change the approved quantity – dispatch less for a partial dispatch (the rest stays pending) or a short dispatch (the rest goes back to ' + S.hoName(S.reqHoLoc(r)) + ' stock).')),
      values: { deliverTo: noInst ? 'CUSTOMER' : 'BRANCH', handoverName: r.customer || '', deliveryAddress: r.address || '', engineer: r.engineer || '', qty: String(approved), keepRest: 'Yes', dispatchDate: S.todayStr(), replacementType: r.replacementType || '' },
      fields: [
        { id: 'reqid', label: 'Request ID · item', type: 'custom', render: function () { return h('div', { class: 'mono', style: 'padding-top:8px' }, S.reqGroupId(r) + (r.grp && r.grp !== r.id ? ' · item ' + r.id : '') + ' · ' + r.priority + ' · ' + r.customer); } },
        { id: 'dest', label: 'Destination branch', type: 'custom', render: function () { return h('div', { style: 'padding-top:8px' }, S.locName(r.branch)); } },
        { id: 'approvedQty', label: 'Approved quantity', type: 'custom', render: function () { return h('div', { style: 'padding-top:8px' }, h('strong', null, String(approved)), ' (read-only)'); } },
        { id: 'qty', label: 'Dispatch quantity', type: 'number', min: 1, maxv: approved, required: true, hint: 'Up to the approved ' + approved + '.' },
        { id: 'keepRest', label: 'Remaining approved quantity', type: 'select', placeholder: false, required: true, show: function (v) { return +v.qty >= 1 && +v.qty < approved; }, options: [{ value: 'Yes', label: 'Keep pending – dispatch it later (partial dispatch)' }, { value: 'No', label: 'Release to ' + S.locCode(S.reqHoLoc(r)) + ' stock (short dispatch)' }],
          hint: function (v) { return 'The other ' + (approved - (+v.qty || 0)) + ' ' + (v.keepRest === 'No' ? 'go back to available stock.' : 'stay reserved as a new item of ' + S.reqGroupId(r) + ' in Pending dispatch.'); } },
        { id: 'deliverTo', label: 'Dispatch to', type: 'select', required: true, placeholder: false, dynamic: true, options: dests.map(function (k) { return { value: k, label: S.DELIVER_TO[k] }; }) },
        { id: 'replacementType', label: 'FOC / Chargeable', type: 'select', options: S.REPLACEMENT_TYPE, required: true, hint: 'Whether the customer is charged for this spare.' },
        S.priceField(r, function (v) { return v.qty; }),
        { id: 'engineer', label: 'Engineer who receives it', type: 'select', required: true, show: direct, options: engs.map(function (e) { return { value: e.empId, label: e.name + ' · ' + e.empId }; }), hint: engs.length ? 'Engineers of ' + S.locName(r.branch) + '.' : 'No engineer found for ' + S.locName(r.branch) + ' – dispatch to the Branch instead.' },
        { id: 'handoverName', label: 'Customer / dealer receiving it', required: true, show: cust, hint: 'Handover only – no installation. The request closes on dispatch.' },
        { id: 'deliveryAddress', label: noInst ? 'Delivery address (customer / dealer)' : 'Delivery address (end user)', type: 'textarea', required: true, full: true, show: function (v) { return v.deliverTo === 'END_USER' || cust(v); } },
        { id: 'contact', label: 'Contact at site (name / phone)', placeholder: 'optional', show: function (v) { return v.deliverTo === 'END_USER' || cust(v); } },
        { id: 'dispatchDate', label: 'Dispatch date', type: 'date', maxv: S.todayStr(), required: true }
      ].concat(U.courierFields()).concat([
        { id: 'docketNo', label: 'Docket / AWB number', required: true, placeholder: 'from the courier slip' },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true, hint: function (v) { return +v.qty < approved ? 'Required – why fewer than approved are dispatched.' : ''; } }]),
      submitLabel: 'Dispatch',
      onSubmit: function (v) {
        var d = S.act.dispatchRequest({ id: r.id, qty: v.qty, keepRest: +v.qty < approved && v.keepRest !== 'No', dispatchDate: v.dispatchDate, deliverTo: v.deliverTo, engineer: v.engineer, handoverName: v.handoverName, deliveryAddress: v.deliveryAddress, contact: v.contact, replacementType: v.replacementType, chargePrice: v.chargePrice, courier: v.courier, courierOther: v.courierOther, docketNo: v.docketNo, remarks: v.remarks });
        return S.whenSaved().then(function (s) { d.queued = s.queued; return d; });
      },
      success: function (d, v) { return d.id + ' dispatched · tracking ' + d.tracking + (cust(v) ? ' · handed over to ' + v.handoverName + ' – request closed' : direct(v) ? ' · the engineer confirms receipt' : ' · the Branch Team receives it') + (d.queued ? ' · saved on this device, sent when online.' : ''); }
    });
  };

  function pendingGrid(rows, canAct) {
    return U.grid({ rows: rows, onRow: function (r) { S.open.request(r.id); }, exportName: 'Pending dispatch', emptyTitle: 'Nothing to dispatch', empty: 'HO TRCE approvals arrive here with an email alert.', placeholder: 'Filter by request, branch, call, spare…', columns: [
      { label: 'P', key: 'priority', render: function (r) { return U.prio(r.priority); } },
      { label: 'Request', key: 'id', render: function (r) { return h('div', null, h('div', { class: 'mono nowrap' }, r.id), h('div', { class: 'small muted' }, r.branch + (r.grp && r.grp !== r.id ? ' · ' + r.grp : ''))); } },
      { label: 'Spare Request ID', value: function (r) { return S.reqGroupId(r); }, noShow: true },
      { label: 'From', value: function (r) { return S.locCode(S.reqHoLoc(r)); }, cls: 'nowrap', noShow: oneLoc() },
      { label: 'Approved', value: function (r) { return r.decidedAt || ''; }, render: function (r) { return h('div', { class: 'nowrap' }, U.dtt(r.decidedAt), h('div', { class: 'small muted' }, r.decidedByName || r.decidedBy || '')); }, exp: function (r) { return r.decidedAt; } },
      { label: 'Approved by', value: function (r) { return r.decidedByName || r.decidedBy || ''; }, noShow: true }, { label: 'Branch', key: 'branch', noShow: true },
      { label: 'Customer · call', value: function (r) { return r.customer + ' · ' + r.callNo; }, render: function (r) { return h('div', { class: 'cell-wrap' }, r.customer, h('div', { class: 'small muted mono' }, r.callNo)); } },
      { label: 'Customer', key: 'customer', noShow: true }, { label: 'Ticket No / UID / Case ID', key: 'callNo', noShow: true },
      { label: 'Spare', value: function (r) { return S.spareName(r.spare); }, render: function (r) { return h('div', { class: 'cell-wrap' }, S.spareName(r.spare)); } },
      { label: 'Approved qty', value: function (r) { return (r.alloc || []).reduce(function (a, x) { return a + x.qty; }, 0); }, num: true, render: function (r) { return h('div', { class: 'nowrap' }, h('strong', null, String((r.alloc || []).reduce(function (a, x) { return a + x.qty; }, 0))), ' ', (r.alloc || []).map(function (a) { return [U.ltag(a.ledger), ' ']; })); } },
      { label: 'Stock type', value: function (r) { return (r.alloc || []).map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + '); }, noShow: true },
      { label: 'Request remarks', key: 'reason', noShow: true }, { label: 'Approval remarks', key: 'approvalRemarks', noShow: true },
      { label: 'Waiting', value: ageH, render: function (r) { var a = ageH(r), lim = slaH(r); return h('span', { class: 'sla-chip ' + (a > lim ? 'br' : a > lim * 0.75 ? 'risk' : 'ok'), title: 'Dispatch target ' + lim + ' h for ' + r.priority }, hrs(a)); } },
      canAct ? { label: '', nosort: true, noExport: true, render: function (r) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function (e) { e.stopPropagation(); S.dlg.dispatch(r); } }, U.icon('truck'), 'Dispatch'); } } : null].filter(Boolean) });
  }
  function registerCols() {
    return [{ label: 'Dispatch', key: 'id', cls: 'mono nowrap' }, { label: 'From', value: function (d) { return S.locCode(d.from); }, noShow: oneLoc() }, { label: 'Dispatch date', value: function (d) { return d.dispatchDate || String(d.ts).slice(0, 10); }, render: function (d) { return h('span', { class: 'nowrap' }, U.dt(d.dispatchDate || d.ts)); } },
      { label: 'Request', key: 'reqId', cls: 'mono' }, { label: 'P', key: 'priority', render: function (d) { return d.priority ? U.prio(d.priority) : ''; } },
      { label: 'To', value: function (d) { return d.deliverTo === 'CUSTOMER' ? d.to + ' · customer ' + (d.handoverName || '') : d.deliverTo === 'ENGINEER' || d.deliverTo === 'END_USER' ? d.to + ' · ' + (d.deliverTo === 'END_USER' ? 'end user, ' : 'engineer ') + d.engineerName : d.to; } },
      { label: 'Items', value: function (d) { return d.lines.map(function (l) { return l.qty + ' × ' + S.spareName(l.spare) + ' (' + S.LEDGER[l.ledger] + ')'; }).join('; '); }, render: function (d) { return h('div', { class: 'cell-wrap' }, d.lines.map(function (l) { return l.qty + ' × ' + S.spareName(l.spare); }).join('; ')); } },
      { label: 'Courier', value: function (d) { return d.courier; } }, { label: 'Docket / AWB', key: 'docketNo', cls: 'mono' }, { label: 'Tracking', key: 'tracking', cls: 'mono' },
      { label: 'FOC / Chargeable', key: 'replacementType', noShow: true }, { label: 'Approved by', key: 'approvedBy', noShow: true }, { label: 'Dispatched by', key: 'byName' },
      { label: 'Approval → dispatch', value: function (d) { var r = S.find('requests', d.reqId); var t = r ? S.dispatchTat(r) : null; return t === null ? '' : Math.round(t * 10) / 10; }, num: true, noShow: true },
      { label: 'Status', value: function (d) { return S.DSP_STATUS[d.status].label; }, render: function (d) { return U.chip(S.DSP_STATUS, d.status); } },
      { label: 'Received', value: function (d) { return d.receivedDate || ''; }, noShow: true }];
  }

  /* ---------------- Pending Dispatch ---------------- */
  S.views['pending-dispatch'] = function (el) {
    var u = me(), rows = S.pendingDispatch(), canAct = u.role === 'SPARE_DISPATCHER';
    var sc = S.myHoScope(u);
    el.appendChild(S.pageHead('Pending dispatch' + (sc ? ' · ' + scName(sc) : ' · all HO locations'), canAct ? 'Requests ' + scName(sc) + ' has approved. Stock is already reserved there – enter courier, docket and dispatch date to ship. You cannot approve, reject or change the approved quantity.'
      : 'Approved by HO TRCE and waiting for the Spare Dispatcher of the same HO location. View only – dispatching is done by the Spare Dispatcher.'));
    var over = rows.filter(function (r) { return ageH(r) > slaH(r); }).length;
    if (over) el.appendChild(h('div', { class: 'avail-box warn', style: 'margin-bottom:12px' }, h('strong', null, over + ' request(s) past the dispatch target. '), 'Targets: ' + Object.keys(C.dispatchSlaHours || { P1: 4, P2: 12, P3: 24 }).map(function (k) { return k + ' ' + (C.dispatchSlaHours || { P1: 4, P2: 12, P3: 24 })[k] + ' h'; }).join(', ') + ' from approval.'));
    el.appendChild(h('div', { class: 'panel' }, pendingGrid(rows, canAct)));
  };

  /* ---------------- Dispatch Register + shipment tracking ---------------- */
  var regTab = 'all';
  S.views['dispatch-register'] = function (el) {
    var all = S.hoDispatches().slice().reverse();
    var T = { all: ['All dispatches', function () { return true; }], transit: ['In transit', function (d) { return d.status === 'IN_TRANSIT'; }], recd: ['Received', function (d) { return d.status === 'RECEIVED'; }], short: ['Received short', function (d) { return d.status === 'RECEIVED_SHORT'; }] };
    var sc = S.myHoScope();
    el.appendChild(S.pageHead('Dispatch register' + (sc ? ' · ' + scName(sc) : ''), 'Every spare dispatched from ' + (sc ? scName(sc) : 'the HO TRCE locations') + ' against an approved request, with courier, docket and tracking. Branch receipt updates the status.'));
    var tabs = h('div', { class: 'tabs' }), holder = h('div', { class: 'panel' });
    el.appendChild(tabs); el.appendChild(holder);
    function draw() {
      U.clear(tabs); Object.keys(T).forEach(function (k) { tabs.appendChild(h('button', { class: regTab === k ? 'on' : '', onclick: function () { regTab = k; draw(); } }, T[k][0] + ' (' + all.filter(T[k][1]).length + ')')); });
      U.clear(holder).appendChild(U.grid({ rows: all.filter(T[regTab][1]), onRow: function (d) { S.open.dispatch(d.id); }, exportName: 'Dispatch register', pageSize: 30, placeholder: 'Filter by docket, tracking, request, branch…', columns: registerCols() }));
    }
    draw();
  };

  /* ---------------- Spare Dispatcher dashboard ---------------- */
  function lastDays(n) { var out = []; for (var i = n - 1; i >= 0; i--) { var d = new Date(S.clock.now() - i * 86400000); out.push({ key: S.localDay(d.toISOString()), label: d.getDate() + '/' + (d.getMonth() + 1) }); } return out; }
  function lastMonths(n) { var out = [], d = S.clock.now(); for (var i = n - 1; i >= 0; i--) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push({ key: x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2), label: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][x.getMonth()] }); } return out; }
  function dday(d) { return d.dispatchDate || S.localDay(d.ts); }
  S.views.dispatcherDash = function (el, u) {
    var pend = S.pendingDispatch(), dsp = S.hoDispatches(), today = S.todayStr(), month = today.slice(0, 7);
    var reqs = st().requests.filter(function (r) { return r.dispatchedAt; });
    var tats = reqs.map(S.dispatchTat).filter(function (x) { return x !== null; });
    var avgTat = tats.length ? tats.reduce(function (a, b) { return a + b; }, 0) / tats.length : null;
    el.appendChild(S.pageHead('Hello, ' + u.name.split(' ')[0], 'Spare Dispatcher · ' + S.hoNames(S.hoLocsOf(u)) + '. Its HO TRCE approves; you ship. Every dispatch is tracked until the branch receives it.',
      [h('a', { class: 'btn btn-primary', href: '#pending-dispatch' }, U.icon('truck'), 'Pending dispatch'), h('a', { class: 'btn', href: '#dispatch-register' }, 'Dispatch register')]));
    var p1 = pend.filter(function (r) { return r.priority === 'P1'; }).length;
    el.appendChild(h('div', { class: 'kpis' },
      kpi('Pending dispatch', pend.length, pend.filter(function (r) { return ageH(r) > slaH(r); }).length + ' past target', pend.length ? 'warn' : 'ok', 'pending-dispatch'),
      kpi('Dispatched today', dsp.filter(function (d) { return dday(d) === today; }).length, '', 'new', 'dispatch-register'),
      kpi('Dispatched this month', dsp.filter(function (d) { return dday(d).slice(0, 7) === month; }).length, '', 'info', 'dispatch-register'),
      kpi('High-priority to dispatch', p1, 'P1 · site down', p1 ? 'crit' : 'ok', 'pending-dispatch'),
      kpi('In-transit shipments', dsp.filter(function (d) { return d.status === 'IN_TRANSIT'; }).length, 'not yet received', 'info', 'dispatch-register'),
      kpi('Delivered shipments', dsp.filter(function (d) { return d.status !== 'IN_TRANSIT'; }).length, dsp.filter(function (d) { return d.status === 'RECEIVED_SHORT'; }).length + ' received short', 'ok', 'dispatch-register'),
      kpi('Approval → dispatch', avgTat === null ? '–' : hrs(avgTat), 'average turnaround', '')));
    gap(el);
    el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Approved spare requests pending dispatch'), h('span', { class: 'sub' }, 'Priority first, oldest approval first')), pendingGrid(pend.slice(0, 15), u.role === 'SPARE_DISPATCHER')));
    gap(el);
    var days = lastDays(14), dm = {}; dsp.forEach(function (d) { dm[dday(d)] = (dm[dday(d)] || 0) + 1; });
    var months = lastMonths(6), mm = {}; dsp.forEach(function (d) { var k = dday(d).slice(0, 7); mm[k] = (mm[k] || 0) + 1; });
    el.appendChild(h('div', { class: 'cols' },
      panel('Daily dispatch count', 'Last 14 days', U.columns({ width: 460, labels: days.map(function (x) { return x.label; }), series: [{ name: 'Dispatches', color: U.cssVar('--brand'), values: days.map(function (x) { return dm[x.key] || 0; }) }], label: 'Dispatches per day' })),
      panel('Monthly dispatch count', 'Last 6 months', U.columns({ width: 460, labels: months.map(function (x) { return x.label; }), series: [{ name: 'Dispatches', color: U.cssVar('--c-transit') || U.cssVar('--brand'), values: months.map(function (x) { return mm[x.key] || 0; }) }], label: 'Dispatches per month' }))));
    gap(el);
    var bm = {}; dsp.forEach(function (d) { bm[d.to] = (bm[d.to] || 0) + 1; });
    var brows = Object.keys(bm).map(function (k) { return { label: S.locName(k), values: [bm[k]] }; }).sort(function (a, b) { return b.values[0] - a.values[0]; }).slice(0, 14);
    var buckets = [['< 4 h', 0, 4], ['4–12 h', 4, 12], ['12–24 h', 12, 24], ['1–2 days', 24, 48], ['> 2 days', 48, 1e9]];
    el.appendChild(h('div', { class: 'cols' },
      panel('Branch-wise dispatch count', 'All time', brows.length ? U.hbars({ width: 460, labelWidth: 170, rows: brows, series: [{ name: 'Dispatches', color: U.cssVar('--brand') }], label: 'Dispatches by branch' }) : h('div', { class: 'empty' }, 'No dispatches yet.')),
      panel('Pending dispatch ageing', 'Since HO approval', U.hbars({ width: 460, labelWidth: 120, rows: buckets.map(function (b) { return { label: b[0], values: [pend.filter(function (r) { var a = ageH(r); return a >= b[1] && a < b[2]; }).length] }; }), series: [{ name: 'Requests', color: U.cssVar('--warn') }], label: 'Pending dispatch ageing' }))));
    gap(el);
    var track = dsp.filter(function (d) { return d.status === 'IN_TRANSIT' || S.daysBetween(d.receivedAt || d.ts, S.clock.now()) <= 7; }).slice().reverse();
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Shipment tracking', sub: 'In transit, and received in the last 7 days', rows: track, pageSize: 12, onRow: function (d) { S.open.dispatch(d.id); }, exportName: 'Shipment tracking', columns: registerCols() })));
  };

  /* ---------------- Dispatch reports ---------------- */
  var DR = ['HO_ADMIN', 'HO_TRCE', 'SPARE_DISPATCHER'];
  function inR(day, f) { return (!f.from || day >= f.from) && (!f.to || day <= f.to); }
  function regRows(f) { return S.hoDispatches().filter(function (d) { return inR(dday(d), f) && (!f.branch || d.to === f.branch); }); }
  var REPS = [
    { id: 'd-pending', name: 'Pending Dispatch Report', filters: ['branch'], build: function (f) {
      var rows = S.pendingDispatch().filter(function (r) { return !f.branch || r.branch === f.branch; });
      return { rows: rows, onRow: function (r) { S.open.request(r.id); }, columns: [{ label: 'Request', key: 'id', cls: 'mono' }, { label: 'Priority', key: 'priority' }, { label: 'Approved at', value: function (r) { return U.dtt(r.decidedAt); } }, { label: 'Approved by', value: function (r) { return r.decidedByName || r.decidedBy || ''; } },
        { label: 'Branch', key: 'branch' }, { label: 'Customer', key: 'customer' }, { label: 'Ticket No / UID / Case ID', key: 'callNo' }, { label: 'Spare', value: function (r) { return S.spareName(r.spare); } },
        { label: 'Approved qty', value: function (r) { return (r.alloc || []).reduce(function (a, x) { return a + x.qty; }, 0); }, num: true }, { label: 'Stock type', value: function (r) { return (r.alloc || []).map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + '); } },
        { label: 'Waiting (h)', value: function (r) { return Math.round(ageH(r) * 10) / 10; }, num: true }, { label: 'Target (h)', value: slaH, num: true }, { label: 'Request remarks', key: 'reason', noShow: true }] };
    } },
    { id: 'd-daily', name: 'Daily Spare Dispatch Report', filters: ['date', 'branch'], build: function (f) {
      var m = {}; regRows(f).forEach(function (d) { var k = dday(d); var x = m[k] = m[k] || { date: k, n: 0, units: 0, p1: 0, direct: 0, foc: 0, chg: 0 }; x.n++; x.units += d.lines.reduce(function (a, l) { return a + l.qty; }, 0); if (d.priority === 'P1') x.p1++; if (d.deliverTo === 'ENGINEER' || d.deliverTo === 'END_USER') x.direct++; if (d.replacementType === 'FOC') x.foc++; else if (d.replacementType === 'Chargeable') x.chg++; });
      var rows = Object.keys(m).sort().reverse().map(function (k) { return m[k]; });
      return { rows: rows, totals: true, columns: [{ label: 'Date', key: 'date', render: function (r) { return U.dt(r.date); } }, { label: 'Dispatches', key: 'n', num: true, total: true }, { label: 'Units', key: 'units', num: true, total: true }, { label: 'P1', key: 'p1', num: true, total: true }, { label: 'Direct to engineer / end user', key: 'direct', num: true, total: true }, { label: 'FOC', key: 'foc', num: true, total: true }, { label: 'Chargeable', key: 'chg', num: true, total: true }] };
    } },
    { id: 'd-monthly', name: 'Monthly Spare Dispatch Report', filters: ['branch'], build: function (f) {
      var ms = lastMonths(12), m = {}; regRows(f).forEach(function (d) { var k = dday(d).slice(0, 7); var x = m[k] = m[k] || { n: 0, units: 0, tat: [] }; x.n++; x.units += d.lines.reduce(function (a, l) { return a + l.qty; }, 0); var r = S.find('requests', d.reqId), t = r ? S.dispatchTat(r) : null; if (t !== null) x.tat.push(t); });
      var rows = ms.map(function (mo) { var x = m[mo.key] || { n: 0, units: 0, tat: [] }; return { month: mo.label + ' ' + mo.key.slice(0, 4), n: x.n, units: x.units, tat: x.tat.length ? Math.round(x.tat.reduce(function (a, b) { return a + b; }, 0) / x.tat.length * 10) / 10 : '' }; });
      return { rows: rows, totals: true, chart: function () { return U.columns({ labels: ms.map(function (x) { return x.label; }), series: [{ name: 'Dispatches', color: U.cssVar('--brand'), values: rows.map(function (r) { return r.n; }) }], label: 'Dispatches per month' }); },
        columns: [{ label: 'Month', key: 'month', nosort: true }, { label: 'Dispatches', key: 'n', num: true, total: true }, { label: 'Units', key: 'units', num: true, total: true }, { label: 'Avg approval → dispatch (h)', key: 'tat', num: true }] };
    } },
    { id: 'd-branch', name: 'Branch-wise Dispatch Report', filters: ['date'], build: function (f) {
      var m = {}; regRows(f).forEach(function (d) { var x = m[d.to] = m[d.to] || { code: d.to, name: S.locName(d.to), n: 0, units: 0, transit: 0, short: 0 }; x.n++; x.units += d.lines.reduce(function (a, l) { return a + l.qty; }, 0); if (d.status === 'IN_TRANSIT') x.transit++; if (d.status === 'RECEIVED_SHORT') x.short++; });
      var rows = Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.n - a.n; });
      return { rows: rows, totals: true, columns: [{ label: 'Branch', key: 'code', cls: 'mono' }, { label: 'Name', key: 'name' }, { label: 'Dispatches', key: 'n', num: true, total: true }, { label: 'Units', key: 'units', num: true, total: true }, { label: 'In transit', key: 'transit', num: true, total: true }, { label: 'Received short', key: 'short', num: true, total: true }] };
    } },
    { id: 'd-tat', name: 'Approval-to-Dispatch TAT Report', filters: ['date', 'branch'], build: function (f) {
      var rows = st().requests.filter(function (r) { return r.dispatchedAt && r.decidedAt && inScope(S.myHoScope(), S.reqHoLoc(r)) && inR(r.dispatchDate || S.localDay(r.dispatchedAt), f) && (!f.branch || r.branch === f.branch); }).map(function (r) { var t = S.dispatchTat(r); return { id: r.id, p: r.priority, branch: r.branch, spare: S.spareName(r.spare), approved: r.decidedAt, by: r.decidedByName || r.decidedBy, dispatched: r.dispatchedAt, dsp: r.dispatchedByName || '', tat: Math.round(t * 10) / 10, target: slaH(r), met: t <= slaH(r) ? 'Met' : 'Missed' }; }).reverse();
      var avg = rows.length ? rows.reduce(function (a, r) { return a + r.tat; }, 0) / rows.length : 0, met = rows.filter(function (r) { return r.met === 'Met'; }).length;
      return { rows: rows, note: rows.length + ' dispatches · average ' + avg.toFixed(1) + ' h · ' + (rows.length ? Math.round(met * 100 / rows.length) : 0) + '% within target', onRow: function (r) { S.open.request(r.id); }, columns: [{ label: 'Request', key: 'id', cls: 'mono' }, { label: 'P', key: 'p' }, { label: 'Branch', key: 'branch' }, { label: 'Spare', key: 'spare' },
        { label: 'Approved', key: 'approved', render: function (r) { return U.dtt(r.approved); } }, { label: 'Approved by', key: 'by' }, { label: 'Dispatched', key: 'dispatched', render: function (r) { return U.dtt(r.dispatched); } }, { label: 'Dispatched by', key: 'dsp' },
        { label: 'TAT (h)', key: 'tat', num: true }, { label: 'Target (h)', key: 'target', num: true }, { label: 'Result', key: 'met', render: function (r) { return U.tone(r.met === 'Met' ? 'ok' : 'crit', r.met); } }] };
    } }
  ];
  REPS.forEach(function (r) { r.group = 'Dispatch'; r.roles = DR; });
  S.metrics.REPORTS.push.apply(S.metrics.REPORTS, REPS);
})();
