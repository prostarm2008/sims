/* SIMS alerts, audit trail, masters, users, notification outbox, system & data, help */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, C = window.SIMS_CONFIG;

  /* ---------------- Alerts ---------------- */
  S.views.alerts = function (el) {
    var u = S.session.user, scope = u.role.indexOf('BRANCH') === 0 ? u.branch : u.role === 'TRCE_ENGINEER' ? S.hoLocOf(u) : null;
    var al = S.computeAlerts(scope), vis = S.visibleLocs(u);
    if (u.role === 'HO_TRCE') { al.lowStock = al.lowStock.filter(function (x) { return vis.indexOf(x.loc) >= 0; }); al.repair = al.repair.filter(function (x) { return vis.indexOf(x.f.location) >= 0; }); al.scrap = al.scrap.filter(function (s) { return S.worksAt(u, s.loc || S.HO); }); }
    el.appendChild(S.pageHead('Alerts & reminders', 'Low stock (current < minimum), faulty spares not returned (' + C.faultyReminderDays.join(' / ') + ' days) and repairs pending (' + C.repairReminderDays.join(' / ') + ' days). Each threshold sends one reminder (bell + e-mail) and escalates.',
      C.backend === 'local' ? [h('button', { class: 'btn', onclick: function () { var n = S.runReminderSweep(); U.toast(n ? 'Reminder check done – new reminders queued.' : 'Reminder check done – nothing new.', 'ok'); S.rerender(); } }, U.icon('refresh'), 'Run reminder check')] : null));
    function tier(list, days) { return days.map(function (d, i) { return list.filter(function (x) { return x.level === i + 1; }).length; }); }
    var ft = tier(al.faulty, C.faultyReminderDays), rt = tier(al.repair, C.repairReminderDays);
    el.appendChild(h('div', { class: 'kpis' },
      kpi('Low stock lines', al.lowStock.length, 'below minimum', al.lowStock.length ? 'crit' : 'ok'),
      kpi('Faulty not returned', al.faulty.length, C.faultyReminderDays.map(function (d, i) { return d + 'd+: ' + ft[i]; }).join(' · '), ft[2] ? 'crit' : al.faulty.length ? 'warn' : 'ok'),
      kpi('Repairs pending', al.repair.length, C.repairReminderDays.map(function (d, i) { return d + 'd+: ' + rt[i]; }).join(' · '), rt[2] ? 'crit' : al.repair.length ? 'warn' : 'ok'),
      u.role.indexOf('HO') === 0 ? kpi('Scrap awaiting approval', al.scrap.length, 'HO Admin', al.scrap.length ? 'warn' : 'ok') : null));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Low stock', rows: al.lowStock, search: false, exportName: 'Low stock alert', emptyTitle: 'All stock above minimum', onRow: function (r) { S.open.spare(r.spare, r.loc); }, columns: [
      { label: 'Location', value: function (r) { return S.locCode(r.loc); } }, { label: 'Spare', value: function (r) { return S.spareName(r.spare); } },
      { label: 'Available', key: 'available', num: true }, { label: 'Minimum', key: 'min', num: true }, { label: 'Shortfall', value: function (r) { return r.min - r.available; }, num: true }, { label: 'Suggested', key: 'reorder', num: true },
      { label: 'Notify', value: function (r) { return S.isHO(r.loc) ? 'HO TRCE ' + S.hoSite(r.loc).city + ', HO Admin' : 'Branch TRCE, HO TRCE'; } }] })));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'cols' },
      h('div', { class: 'panel' }, U.grid({ title: 'Faulty spares not returned', rows: al.faulty.filter(function (x) { return x.level > 0; }).sort(function (a, b) { return b.age - a.age; }), search: false, pageSize: 10, exportName: 'Faulty return reminders', emptyTitle: 'Nothing overdue', onRow: function (x) { S.open.faulty(x.f.id); }, columns: [
        { label: 'Ticket ID', value: function (x) { return x.f.callNo; }, cls: 'mono' }, { label: 'Branch', value: function (x) { return x.f.branch; } }, { label: 'Engineer', value: function (x) { return x.f.engineerName; } },
        { label: 'Days', key: 'age', num: true }, { label: 'Escalated to', value: function (x) { return S.ESCALATION[x.level - 1]; }, render: function (x) { return h('span', { class: 'nowrap' }, U.level(x.level), ' ', S.ESCALATION[x.level - 1]); } }] })),
      h('div', { class: 'panel' }, U.grid({ title: 'Repairs pending', rows: al.repair.filter(function (x) { return x.level > 0; }).sort(function (a, b) { return b.age - a.age; }), search: false, pageSize: 10, exportName: 'Repair reminders', emptyTitle: 'No repair is overdue', onRow: function (x) { S.open.faulty(x.f.id); }, columns: [
        { label: 'Faulty ID', value: function (x) { return x.f.id; }, cls: 'mono' }, { label: 'At', value: function (x) { return S.locCode(x.f.location); } }, { label: 'Spare', value: function (x) { return S.spareName(x.f.spare); } },
        { label: 'Days', key: 'age', num: true }, { label: 'Level', render: function (x) { return U.level(x.level); }, value: function (x) { return x.level; } }] }))));
  };
  function kpi(l, v, s, t) { return h('div', { class: 'kpi t-' + t }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, l), h('span', { class: 'k-val' }, typeof v === 'string' ? v : U.n(v)), h('span', { class: 'k-sub' }, s)); }

  /* ---------------- Audit trail ---------------- */
  var auTab = 'txn';
  S.views.audit = function (el, p) {
    var u = S.session.user, st = S.state(), isAdmin = u.role === 'HO_ADMIN';
    el.appendChild(S.pageHead('Audit trail', 'Every inventory movement is an append-only entry chained to the previous one by SHA-256. The application has no edit or delete for these entries; any change outside it breaks the chain and shows up in the integrity check.'));
    var tabs = h('div', { class: 'tabs' }), holder = h('div');
    el.appendChild(tabs); el.appendChild(holder);
    var T = { txn: 'Inventory transactions', integrity: 'Chain integrity' };
    if (isAdmin) T.activity = 'Session & activity log';
    function draw() {
      U.clear(tabs); Object.keys(T).forEach(function (k) { tabs.appendChild(h('button', { class: auTab === k ? 'on' : '', onclick: function () { auTab = k; draw(); } }, T[k])); });
      U.clear(holder);
      if (auTab === 'txn') {
        var otherHo = u.role === 'HO_TRCE' ? S.HO_LOCS.filter(function (l) { return !S.worksAt(u, l); }) : [];
        var rows = st.txns.filter(function (t) { if (otherHo.length && (otherHo.indexOf(t.from.loc) >= 0 || otherHo.indexOf(t.to.loc) >= 0) && t.user !== u.userId) return false; return u.role !== 'BRANCH_TRCE' || t.from.loc === u.branch || t.to.loc === u.branch || t.branch === u.branch; }).slice().reverse();
        var types = {}; rows.forEach(function (t) { types[t.type] = 1; });
        var typeSel = h('select', { class: 'input', 'aria-label': 'Type' }, h('option', { value: '' }, 'All types'), Object.keys(types).sort().map(function (t) { return h('option', { value: t }, t); }));
        var g = U.grid({ rows: rows, pageSize: 40, exportName: 'Audit trail', query: p.q || '', tools: typeSel, placeholder: 'Filter by ID, user, spare, ref…', columns: [
          { label: 'Txn no.', key: 'id', cls: 'mono nowrap' }, { label: 'Date & time', key: 'ts', render: function (t) { return h('span', { class: 'nowrap' }, U.dtt(t.ts)); }, exp: function (t) { return t.ts; } },
          { label: 'Type', key: 'type', cls: 'mono small' }, { label: 'User', value: function (t) { return t.userName + ' (' + t.user + ')'; } }, { label: 'Branch', key: 'branch' },
          { label: 'Spare', value: function (t) { return S.spareName(t.spare); } }, { label: 'Qty', key: 'qty', num: true },
          { label: 'Source inventory', render: function (t) { return U.place(t.from); }, value: function (t) { return t.from.loc + ' / ' + S.LEDGER[t.from.ledger] + ' / ' + t.from.status; } },
          { label: 'Destination inventory', render: function (t) { return U.place(t.to); }, value: function (t) { return t.to.loc + ' / ' + S.LEDGER[t.to.ledger] + ' / ' + t.to.status; } },
          { label: 'Reference', key: 'ref', cls: 'small' }, { label: 'Approval status', key: 'approval', cls: 'small' }, { label: 'Hash', value: function (t) { return t.hash.slice(0, 12); }, cls: 'mono small' }] });
        typeSel.addEventListener('change', function () { g.redraw(rows.filter(function (t) { return !typeSel.value || t.type === typeSel.value; })); });
        holder.appendChild(h('div', { class: 'panel' }, g));
      } else if (auTab === 'integrity') {
        var res = S.verifyChain();
        var neg = [];
        Object.keys(st.stock).forEach(function (l) { Object.keys(st.stock[l]).forEach(function (sc) { S.BUCKET_KEYS.forEach(function (b) { if (st.stock[l][sc][b] < 0) neg.push({ loc: l, spare: sc, bucket: b, qty: st.stock[l][sc][b] }); }); }); });
        holder.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-b stack' },
          neg.length ? h('div', { class: 'avail-box warn' }, h('strong', null, neg.length + ' stock line(s) below zero. '), 'Two users reserved or issued the same units at the same moment. Post a stock count for: ' + neg.map(function (n) { return S.spareName(n.spare) + ' at ' + n.loc + ' (' + S.LEDGER[S.BUCKETS[n.bucket].ledger] + ' ' + S.BUCKETS[n.bucket].label + ' ' + n.qty + ')'; }).join('; ') + '.') : null,
          res.ok && res.chains > 1 ? h('div', { class: 'small muted' }, 'Multi-user mode keeps one chain per user (' + res.chains + ' chains), so simultaneous work from different browsers never forks a chain.') : null,
          res.ok ? h('div', { class: 'avail-box ok' }, h('strong', null, 'Chain intact. '), U.n(res.count) + ' entries verified from the first entry to the latest.') : h('div', { class: 'avail-box warn' }, h('strong', null, 'Chain broken at ' + res.id + '. '), res.reason + '. Entries after this point cannot be trusted – restore from backup and investigate.'),
          U.kv([['Entries', U.n(st.txns.length)], ['First entry', st.txns[0] ? st.txns[0].id + ' · ' + U.dtt(st.txns[0].ts) : '–'], ['Latest entry', st.txns.length ? st.txns[st.txns.length - 1].id + ' · ' + U.dtt(st.txns[st.txns.length - 1].ts) : '–'], ['Head hash', res.chains > 1 ? h('div', null, Object.keys(res.heads).map(function (k) { return h('div', { class: 'mono small', style: 'overflow-wrap:anywhere' }, (k || 'global') + ': ' + res.heads[k].slice(0, 24) + '…'); })) : h('span', { class: 'mono small', style: 'overflow-wrap:anywhere' }, st.meta.lastHash)]]),
          h('p', { class: 'small muted', style: 'margin:0' }, 'Each entry stores the hash of the one before it. Record the head hash in your month-end MIS mail; if anyone edits or deletes an older entry the recomputed chain no longer reaches the same head.'),
          h('div', null, h('button', { class: 'btn', onclick: function () { draw(); U.toast('Chain re-verified.', 'ok'); } }, U.icon('shield'), 'Verify again')))));
      } else {
        holder.appendChild(h('div', { class: 'panel' }, U.grid({ rows: st.activity.slice().reverse(), pageSize: 40, exportName: 'Activity log', columns: [
          { label: 'When', key: 'ts', render: function (a) { return U.dtt(a.ts); }, exp: function (a) { return a.ts; } }, { label: 'Event', key: 'event', cls: 'mono small' }, { label: 'User', value: function (a) { return a.name + ' (' + a.user + ')'; } },
          { label: 'Role', value: function (a) { return S.ROLES[a.role] || a.role; } }, { label: 'Branch', key: 'branch' }, { label: 'Detail', key: 'detail' }, { label: 'Device', key: 'agent', cls: 'small muted' }] })));
      }
    }
    if (p.q) auTab = 'txn';
    draw();
  };

  /* ---------------- Masters ---------------- */
  var MF = {
    spares: [['code', 'Spare code', 1], ['partNo', 'Spare part number', 1], ['desc', 'Spare description', 1], ['category', 'Category', 0, 'category'], ['productLine', 'Product line', 1, 'productline'], ['manufacturer', 'Manufacturer'], ['model', 'Model / family'], ['aliases', 'Other names (separate with ;)', 0, 'list'], ['unitPrice', 'Unit price ₹', 1, 'number'], ['minStock', 'Minimum stock (HO-MUM)', 1, 'number'], ['branchMinStock', 'Minimum stock (each branch)', 0, 'number'], ['reorderQty', 'Reorder quantity', 1, 'number'], ['leadTimeDays', 'Supplier lead time (days)', 0, 'number'], ['warranty', 'Warranty status'], ['active', 'Active', 0, 'bool'], ['complexity', 'Repair complexity', 0, 'complexity'], ['stdRepairCost', 'Standard repair cost ₹', 0, 'number']],
    branches: [['code', 'Branch code', 1], ['name', 'Branch name', 1], ['region', 'Region', 1, 'region'], ['state', 'State', 1], ['trceAssigned', 'TRCE assigned (user ID)', 0, 'trce'], ['hoLoc', 'HO TRCE location (default)', 0, 'holoc'], ['active', 'Active', 0, 'bool']],
    employees: [['empId', 'Employee ID', 1], ['name', 'Name', 1], ['designation', 'Designation', 1], ['branch', 'Branch', 1, 'branch'], ['role', 'Role', 0, 'emprole'], ['phone', 'Mobile'], ['email', 'Email'], ['active', 'Active', 0, 'bool']],
    holidays: [['date', 'Holiday date', 1, 'date'], ['name', 'Holiday', 1], ['remarks', 'Remarks'], ['active', 'Active', 0, 'bool']],
    kpiInputs: [['month', 'Month (yyyy-mm)', 1], ['scope', 'Scope', 1, 'kpiscope'], ['kpi', 'KPI', 1, 'kpiinput'], ['numerator', 'Numerator', 0, 'number'], ['denominator', 'Denominator', 0, 'number'], ['remarks', 'Remarks']],
    calls: [['ticketNo', 'Ticket No / UID / Case ID', 1], ['customer', 'Customer name', 1], ['siteId', 'Site ID'], ['atmId', 'ATM ID'], ['upsModel', 'UPS model'], ['serialNo', 'Serial number'], ['complaint', 'Complaint'], ['openDate', 'Opening date', 0, 'date'], ['closeDate', 'Closing date', 0, 'date'], ['branch', 'Branch', 1, 'branch'], ['status', 'Status', 0, 'callstatus']]
  };
  S.MASTER_FIELDS = MF;
  var MHELP = { code: 'Unique code. Spares: leave blank only when adding from the screen – in a file give the code (e.g. 12-007800-00 or PSM-0600).', partNo: 'Manufacturer / EAST part number; must be unique for active spares.', category: 'See sheet Categories – keep the same spelling.',
    productLine: 'See sheet Product lines.', aliases: 'Other names or old codes, separated by ;', unitPrice: 'Number, 0 or more.', minStock: 'Low-stock level at HO TRCE – Mumbai (HO-MUM).', hoLoc: 'HO-MUM, HO-PUN or HO-AMD – the HO TRCE location pre-selected for this branch. Blank = HO-MUM.', branchMinStock: 'Low-stock level for each branch.', reorderQty: 'Suggested reorder quantity.', active: 'Yes or No.',
    region: 'North, South, East, West, Central or North-East.', complexity: 'Low, Medium or High – weights the TRCE KPI “units repaired per working day” (Low 1 · Medium 1.5 · High 2). Blank = 1.', name: 'Name of the holiday, e.g. Republic Day.', stdRepairCost: 'Standard cost ₹ to repair one unit of this spare (components + labour) – HO TRCE KPI “repair cost per unit vs standard”. Blank = not measured for this spare.', month: 'Month the figures are for, yyyy-mm (e.g. 2026-12).', scope: 'ALL (all branches – HO TRCE Head) or one HO TRCE location (HO-MUM, HO-PUN, HO-AMD).',
    kpi: 'Repair output vs monthly plan · Root-cause actions closed on top failures · Weekly faulty spare, scrap & buyback reco closed · Customer escalations due to repair quality · Repair-store stock variance (optional – else SIMS stock counts).',
    numerator: 'Plan: units repaired (blank = SIMS) · RCA: closed within 48 hrs and shared · Reco: branch-weeks completed · Escalations: number of escalations · Stock variance: value difference ₹.', denominator: 'Plan: units planned · RCA: actions raised · Reco: total branch-weeks · Escalations: blank · Stock variance: book stock value ₹.', trceAssigned: 'User ID of the Branch TRCE.', branch: 'Branch code of the Branch Master.', openDate: 'yyyy-mm-dd or dd-mm-yyyy.', closeDate: 'yyyy-mm-dd or dd-mm-yyyy.' };
  var mTab = 'spares';
  function fieldFor(f) {
    var o = { id: f[0], label: f[1], required: !!f[2] };
    if (f[3] === 'number') { o.type = 'number'; o.min = 0; }
    else if (f[3] === 'date') o.type = 'date';
    else if (f[3] === 'bool') { o.type = 'select'; o.placeholder = false; o.options = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]; }
    else if (f[3] === 'region') { o.type = 'select'; o.options = ['North', 'South', 'East', 'West', 'Central', 'North-East']; }
    else if (f[3] === 'branch') { o.type = 'select'; o.options = S.locOptions(); }
    else if (f[3] === 'trce') { o.type = 'select'; o.options = S.users.filter(function (u) { return u.role === 'BRANCH_TRCE'; }).map(function (u) { return { value: u.userId, label: u.name + ' · ' + u.branch }; }); }
    else if (f[3] === 'emprole') { o.type = 'select'; o.options = S.EMP_ROLES.slice(); }   // 1.4.1: + TRCE Engineer (Central), Spare Dispatcher, HO TRCE Manager, HO TRCE Head
    else if (f[3] === 'holoc') { o.type = 'select'; o.options = S.hoOptions(); o.hint = 'Pre-selected when the branch raises a request or returns a faulty spare to HO. Blank = HO TRCE – Mumbai.'; }
    else if (f[3] === 'callstatus') { o.type = 'select'; o.options = S.CALL_STATUS; }
    else if (f[3] === 'kpiinput') { o.type = 'select'; o.options = Object.keys(S.KPI_INPUTS).map(function (k) { return { value: k, label: S.KPI_INPUTS[k].label }; }); o.hint = 'Numerator / denominator per KPI – see the help of those fields.'; }
    else if (f[3] === 'kpiscope') { o.type = 'select'; o.placeholder = false; o.options = [{ value: 'ALL', label: 'ALL – all branches (HO TRCE Head)' }].concat(S.HO_LOCS.map(function (l) { return { value: S.locCode(l), label: S.locCode(l) + ' – ' + S.hoName(l) }; })); }
    else if (f[3] === 'complexity') { o.type = 'select'; o.options = ['Low', 'Medium', 'High']; o.hint = 'Weights the TRCE KPI “units repaired per working day”: Low 1 · Medium 1.5 · High 2. Blank = 1.'; }
    else if (f[3] === 'productline') { o.type = 'select'; o.options = S.REQUIRED_FOR; o.placeholder = false; }
    else if (f[3] === 'category') { o.list = function () { var c = {}; S.state().spares.forEach(function (x) { if (x.category) c[x.category] = 1; }); return Object.keys(c).sort().map(function (k) { return { value: k, label: '' }; }); }; }
    else if (f[3] === 'list') { o.full = true; }
    return o;
  }
  function editMaster(coll, rec) {
    var isNew = !rec, key = S.MASTERS[coll].key, vals = {};
    if (rec) MF[coll].forEach(function (f) { var x = rec[f[0]]; vals[f[0]] = x === undefined ? '' : Array.isArray(x) ? x.join('; ') : String(x); });
    else { vals.active = 'true'; if (coll === 'spares') { vals.productLine = 'UPS'; vals.unitPrice = '0'; vals.minStock = '0'; vals.reorderQty = '1'; vals.code = S.nextMasterCode('PSM', S.state().spares); } }
    U.formModal({ title: (isNew ? 'Add to ' : 'Edit ') + S.MASTERS[coll].label + (rec ? ' · ' + rec[key] : ''), values: vals, wide: coll === 'spares',
      intro: coll === 'spares' && rec && (rec.history || rec.priceHistory) ? h('div', { class: 'small muted', style: 'margin-bottom:8px' }, 'Last change: ' + ((rec.history || []).slice(-1)[0] ? (rec.history.slice(-1)[0].name + ' · ' + U.dtt(rec.history.slice(-1)[0].ts)) : '–') + ((rec.priceHistory || []).length > 1 ? ' · price history: ' + rec.priceHistory.slice(-4).map(function (p) { return U.inr(p.price) + ' (' + U.dt(p.date) + ')'; }).join(' → ') : '')) : null,
      fields: MF[coll].map(function (f) { var o = fieldFor(f); if (!isNew && f[0] === key) o.disabled = true; if (f[0] === 'complaint') o.full = true; if (isNew && coll === 'spares' && f[0] === 'code') { o.required = false; o.hint = 'Generated – change only if the spare has its own code.'; } return o; }),
      onSubmit: function (v) { var r = S.act.saveMaster({ coll: coll, rec: v, isNew: isNew }); return S.whenSaved().then(function (s) { r.queued = s.queued; return r; }); },
      success: function (r) { return S.MASTERS[coll].label + ' ' + r.result + (r.code ? ' · ' + r.code : '') + '.' + (r.queued ? ' Saved on this device – sent when online.' : ''); } });
  }
  // HO Admin: all masters. HO TRCE: Spare Master (add / edit / activate, Excel upload). Central TRCE engineer, Branch TRCE: Spare Master view only.
  function masterTabs(u) { return u.role === 'HO_ADMIN' ? Object.keys(S.MASTERS) : ['spares']; }
  function canEditMaster(u, coll) { return u.role === 'HO_ADMIN' || (u.role === 'HO_TRCE' && coll === 'spares'); }
  S.views.masters = function (el) {
    var st = S.state(), me = S.session.user, tabsAllowed = masterTabs(me);
    if (tabsAllowed.indexOf(mTab) < 0) mTab = tabsAllowed[0];
    el.appendChild(S.pageHead(me.role === 'HO_ADMIN' ? 'Masters' : 'Spare Master', me.role === 'HO_ADMIN' ? 'Branch, Spare, Employee, Service Call, Holiday and KPI input masters. Upload in bulk from Excel or CSV – existing codes are updated, new codes added. Components Master is under Administration → Components Master.'
      : canEditMaster(me, 'spares') ? 'Add and maintain spares – no HO Admin approval needed. A new spare gets a generated code, starts with zero stock and is available at once in requests, approvals, dispatch, GRN, stock and reports. Deactivate instead of deleting.' : 'All spares – view only.'));
    var tabs = h('div', { class: 'tabs' }), holder = h('div');
    el.appendChild(tabs); el.appendChild(holder);
    // Excel template / bulk upload: friendly column heads; files with the old key-name headers are still read
    function mColumns(coll) {
      var key = S.MASTERS[coll].key;
      var TL = { complexity: 'complexity', kpiinput: 'kpiInputs', kpiscope: 'kpiScope', category: 'spareCats', productline: 'productLines', region: 'regions', branch: 'empBranch', trce: 'branchTrce', emprole: 'empRoles', callstatus: 'callStatus', bool: 'yesno', holoc: 'hoLocs' };
      return MF[coll].map(function (f) { return { head: f[1], key: f[0], list: TL[f[3]], req: f[0] === key, help: (f[2] ? 'Required for a new record. ' : '') + (MHELP[f[0]] || ''), alias: f[0] === 'ticketNo' ? ['ticketNo', 'Ticket number', 'Service call number', 'Call no', 'Ticket ID', 'UID', 'Case ID'] : [f[0]], width: f[0] === 'desc' || f[0] === 'aliases' || f[0] === 'complaint' ? 34 : 0 }; });
    }
    function mSheets(coll) {
      var x = [];
      if (coll === 'spares') {
        var cats = {}; st.spares.forEach(function (sp) { if (sp.category) cats[sp.category] = (cats[sp.category] || 0) + 1; });
        x.push({ name: 'Categories', rows: [['Category', 'Spares now']].concat(Object.keys(cats).sort().map(function (c) { return [c, cats[c]]; })) });
        x.push({ name: 'Product lines', rows: [['Product line']].concat(S.REQUIRED_FOR.map(function (v) { return [v]; })) });
      }
      x.push({ name: 'Existing ' + coll, rows: [MF[coll].map(function (f) { return f[1]; })].concat(st[coll].slice(0, 3000).map(function (r) { return MF[coll].map(function (f) { var v = r[f[0]]; return Array.isArray(v) ? v.join('; ') : v === undefined || v === null ? '' : f[3] === 'bool' ? (v === false ? 'No' : 'Yes') : v; }); })) });
      return x;
    }
    function mRow(coll, r) { var o = {}; MF[coll].forEach(function (f) { var v = r[f[0]]; o[f[0]] = Array.isArray(v) ? v.join('; ') : v === undefined || v === null ? '' : f[3] === 'bool' ? (v === false ? 'No' : 'Yes') : f[3] === 'branch' || f[3] === 'holoc' ? S.locCode(v) : v; }); return o; }
    function mExamples(coll) {
      var r = st[coll][0]; if (r) return [mRow(coll, r)];
      // 1.3.2: an empty Service Call Master still gets one example row
      if (coll === 'kpiInputs') return [{ month: S.todayStr().slice(0, 7), scope: 'ALL', kpi: S.KPI_INPUTS.plan.label, numerator: '', denominator: 120, remarks: 'Example – delete this row' }, { month: S.todayStr().slice(0, 7), scope: 'ALL', kpi: S.KPI_INPUTS.escal.label, numerator: 1, denominator: '', remarks: 'Example – delete this row' }];
      if (coll === 'holidays') return [{ date: S.todayStr().slice(0, 4) + '-01-26', name: 'Republic Day (example – delete this row)', remarks: '', active: 'Yes' }];
      if (coll === 'calls') return [{ ticketNo: 'CRM-1234567', customer: 'Example Bank – delete this row', siteId: 'SITE-001', atmId: 'T1234567', upsModel: 'EA900G4 3KVA', serialNo: 'UPS123456', complaint: 'UPS on bypass', openDate: S.todayStr(), closeDate: '', branch: (st.branches[0] || {}).code || '', status: S.CALL_STATUS[0] }];
      return [];
    }
    // the whole master in the upload layout (drop-downs included) – edit and upload it back
    S.masterWorkbook = function (coll) { U.downloadTemplate('SIMS ' + S.MASTERS[coll].label + ' ' + S.todayStr(), mColumns(coll), st[coll].map(function (r) { return mRow(coll, r); }), coll === 'spares' ? mSheets(coll).slice(0, 2) : [], NOTE, { rows: 300 }); };
    var NOTE = ['To update existing records: keep the code column and fill only the columns to change – blank cells keep the current value.'];
    S.masterTemplate = function (coll) { U.downloadTemplate('SIMS template - ' + S.MASTERS[coll].label, mColumns(coll), mExamples(coll), mSheets(coll), NOTE); };
    function mTemplate() { U.downloadTemplate('SIMS template - ' + S.MASTERS[mTab].label, mColumns(mTab), mExamples(mTab), mSheets(mTab), NOTE); }
    function mUpload() {
      var coll = mTab, key = S.MASTERS[coll].key;
      U.bulkUpload({ title: S.MASTERS[coll].label + ' – Excel bulk upload', subtitle: 'Existing codes are updated, new codes added. All rows or none.',
        intro: 'Download the template (it lists the existing records on a separate sheet), fill one row per record, then choose the file.', templateName: 'SIMS template - ' + S.MASTERS[coll].label,
        columns: mColumns(coll), examples: mExamples(coll), extraSheets: function () { return mSheets(coll); }, notes: NOTE, fullData: { name: 'SIMS ' + S.MASTERS[coll].label + ' ' + S.todayStr(), rows: function () { return st[coll].map(function (r) { return mRow(coll, r); }); } }, dateKeys: coll === 'holidays' ? ['date'] : coll === 'calls' ? ['openDate', 'closeDate'] : [],
        summary: function (rows) { var upd = rows.filter(function (r) { var k = String(r[key] || '').trim(); return k && st[coll].some(function (x) { return String(x[key]) === k; }); }).length; return (rows.length - upd) + ' new · ' + upd + ' update(s). Nothing is saved until you press Save.'; },
        submitLabel: 'Save to ' + S.MASTERS[coll].label,
        onSubmit: function (rows, fileName) { var r = S.act.bulkMaster({ coll: coll, rows: rows, fileName: fileName }); S.logActivity('MASTER_UPLOAD', coll + ' · ' + fileName + ' · ' + rows.length + ' rows'); return S.whenSaved().then(function (x) { r.queued = x.queued; return r; }); },
        success: function (r) { return S.MASTERS[coll].label + ': ' + r.added + ' added, ' + r.updated + ' updated.' + (r.queued ? ' Saved on this device – sent when online.' : ''); } });
    }
    function draw() {
      U.clear(tabs);
      tabsAllowed.forEach(function (k) { tabs.appendChild(h('button', { class: mTab === k ? 'on' : '', onclick: function () { mTab = k; draw(); } }, S.MASTERS[k].label + ' (' + st[k].length + ')')); });
      tabs.hidden = tabsAllowed.length < 2;
      var canEdit = canEditMaster(me, mTab);
      var fields = MF[mTab];
      var cols = fields.filter(function (f) { return f[0] !== 'complaint' && f[0] !== 'aliases'; }).map(function (f) {
        return { label: f[1].replace(/ \(.*\)/, ''), key: f[0], num: f[3] === 'number', cls: f[2] && fields[0] === f ? 'mono' : '', render: f[3] === 'bool' ? function (r) { return r.active === false ? U.tone('mute', 'Inactive') : U.tone('ok', 'Active'); } : f[3] === 'date' ? function (r) { return U.dt(r[f[0]]); } : null };
      });
      var tools = !canEdit ? null : h('div', { class: 'btn-row' },
        h('button', { class: 'btn btn-sm btn-primary', onclick: function () { editMaster(mTab); } }, U.icon('plus'), mTab === 'spares' ? 'Add spare' : 'Add'),
        h('button', { class: 'btn btn-sm', onclick: mUpload }, U.icon('upload'), 'Excel bulk upload'),
        h('button', { class: 'btn btn-sm', onclick: mTemplate }, U.icon('download'), 'Template'));
      var rows = mTab === 'calls' ? st.calls.slice().reverse() : st[mTab];
      if (mTab === 'spares') { var hv = S.visibleLocs().filter(S.isHO); hv.forEach(function (l) { cols.push({ label: S.locCode(l) + ' stock', value: function (r) { return S.available(l, r.code).total; }, num: true, noShow: hv.length > 1 && l !== S.HO }); }); }
      U.clear(holder).appendChild(h('div', { class: 'panel' }, U.grid({ title: S.MASTERS[mTab].label, rows: rows, columns: cols, tools: tools, exportName: S.MASTERS[mTab].label, onRow: function (r) { if (canEdit) editMaster(mTab, r); else if (mTab === 'spares') S.open.spare(r.code); }, pageSize: 30 })));
      if (canEdit) holder.appendChild(h('p', { class: 'small muted' }, 'Excel bulk upload: download the template, fill it and upload – the preview shows what will be added and updated before anything is saved.'));
    }
    draw();
  };

  /* ---------------- Users ---------------- */
  S.views.users = function (el) {
    var spDir = S.usersFromSharePoint();
    el.appendChild(S.pageHead('Users & roles', spDir
        ? 'Sign-in accounts come from users.json in SharePoint (SIMS Files/Data – not on the public site). Edits here apply in this session; download users.json and upload it to SharePoint SIMS Files/Data (replace the file) to publish them.'
        : 'Sign-in accounts come from users.json in the GitHub repository (source now: ' + S.usersSource + '). Edits here apply in this browser for testing; download users.json and commit it to publish them.',
      [h('button', { class: 'btn btn-primary', onclick: function () { editUser(); } }, U.icon('plus'), 'Add user'),
        h('button', { class: 'btn', onclick: function () { U.download('users.json', new Blob([JSON.stringify(S.publicUsers(), null, 2) + '\n'], { type: 'application/json' })); } }, U.icon('download'), 'users.json'),
        C.auth === 'local' && S.session.user.role === 'HO_ADMIN' ? h('button', { class: 'btn btn-danger', id: 'reset-all-pw', onclick: function () { resetAllPasswords(); } }, U.icon('shield'), 'Reset all passwords') : null,
        spDir ? null : h('button', { class: 'btn', onclick: function () { U.download('users.js', new Blob(['/* Fallback copy of users.json for file:// use. */\nwindow.SIMS_USERS_FALLBACK = ' + JSON.stringify(S.publicUsers(), null, 1) + ';\n'], { type: 'text/javascript' })); } }, 'users.js')]));
    var counts = {}; S.users.forEach(function (u) { var k = S.roleKey(u); counts[k] = (counts[k] || 0) + 1; });
    var RK = ['HO_ADMIN', 'HO_TRCE_HEAD', 'HO_TRCE_MANAGER'].concat(Object.keys(S.ROLES).filter(function (r) { return r !== 'HO_ADMIN'; })), RL = function (r) { return S.ROLE_VIEW[r] || S.ROLES[r]; };
    el.appendChild(h('div', { class: 'kpis', style: 'margin-bottom:16px' }, RK.map(function (r) { return kpi(RL(r), counts[r] || 0, { HO_ADMIN: 'Super admin, all branches', HO_TRCE_HEAD: 'Final approval of HO spare requests – Mumbai, Pune, Ahmedabad', HO_TRCE_MANAGER: 'Reviews and recommends spare requests (Mumbai) to the HO TRCE Head – no final approval', HO_TRCE: 'Central stock, Spare & Components Master, components to TRCE, hands faulty to TRCE engineers', SPARE_DISPATCHER: 'HO: dispatches HO-approved requests, courier and tracking', TRCE_ENGINEER: 'Central TRCE repairs, scrap recommendation', HELPDESK: 'Raise and track requests, all branches', BRANCH_TRCE: 'Branch repair, hands repaired units to Branch Team', BRANCH_TEAM: 'Branch store: receive, issue to engineers', ENGINEER: 'Request, record replacement, return faulty' }[r], ''); })));
    // 1.4.1 – users.json written with a role the SIMS server does not read (HO_TRCE_MANAGER, "HO TRCE HEAD" …): shown right here, republish needed
    var fixed = S.users.filter(function (u) { return u.roleFixed; });
    if (fixed.length) el.appendChild(h('div', { class: 'err-box', id: 'users-republish', style: 'margin-bottom:16px' }, 'users.json has ' + fixed.length + ' role(s) the SIMS server does not read: ' + fixed.map(function (u) { return u.userId + ' "' + u.roleFixed + '" → ' + S.roleLabel(u); }).join(' · ') + '. SIMS reads them correctly here, but saving would be refused by the server – download users.json and upload it to SharePoint SIMS Files/Data now.'));
    el.appendChild(empSync());
    // 1.4.0 (Enhancement 7) – approval routing matrix, from the users' approval authority (by user ID)
    var heads = S.finalApprovers(), nm = function (l) { return l.map(function (u) { return u.name + ' (' + u.userId + ')'; }).join(', '); };
    el.appendChild(h('div', { class: 'panel', id: 'apr-matrix', style: 'margin-bottom:16px' }, h('div', { class: 'panel-h' }, h('h2', null, 'Spare approval routing'), h('span', { class: 'sub' }, 'Set by HO Admin: edit a user → "HO TRCE Head" (final approval, all HO locations) or "HO TRCE Manager – recommends for". Changes apply after users.json is published and the user signs in again.')),
      h('div', { class: 'panel-b' }, heads.length ? null : h('div', { class: 'err-box' }, 'No active HO TRCE Head – nobody can give the final approval of HO spare requests.'),
        h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['HO location', 'First-level recommendation', 'Final approval', 'Spare Dispatcher'].map(function (x) { return h('th', null, x); }))),
          h('tbody', null, S.HO_LOCS.map(function (l) {
            var rec = S.recommenders(l), dsp = S.users.filter(function (u) { return u.role === 'SPARE_DISPATCHER' && u.active !== false && S.hoLocsOf(u).indexOf(l) >= 0; });
            return h('tr', null, h('td', null, S.locCode(l) + ' · ' + S.hoName(l)), h('td', null, rec.length ? nm(rec) : U.tone('mute', 'Not required')), h('td', null, heads.length ? nm(heads) : U.tone('crit', 'None')), h('td', null, dsp.length ? nm(dsp) : U.tone('warn', 'None')));
          })))))));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ rows: S.users, exportName: 'SIMS users', onRow: editUser, columns: [
      { label: 'User ID', key: 'userId', cls: 'mono' }, { label: 'Emp ID', key: 'empId', cls: 'mono' }, { label: 'Name', key: 'name' }, { label: 'Designation', key: 'designation' },
      { label: 'Role', value: function (u) { return S.roleLabel(u); } }, { label: 'Branch / HO location', value: function (u) { return S.isHO(S.normLoc(u.branch)) ? S.locCode(S.normLoc(u.branch)) + ' · ' + S.hoName(S.normLoc(u.branch)) : u.branch; } },
      { label: 'Works for', value: function (u) { return S.LOC_ROLES.indexOf(u.role) >= 0 && S.hoLocsOf(u).length > 1 ? S.hoLocsOf(u).map(S.locCode).join(' + ') + (S.isTrceHead(u) ? ' · HO TRCE Head' : '') : ''; } },
      { label: 'Approval authority', value: function (u) { return S.isFinalApprover(u) ? 'HO TRCE Head – final approval (all HO)' : S.isHoManager(u) ? 'HO TRCE Manager – recommends ' + S.recLocsOf(u).map(S.locCode).join(' + ') : ''; } }, { label: 'Email', key: 'email' },
      { label: 'Status', value: function (u) { return u.active === false ? 'Inactive' : 'Active'; }, render: function (u) { return u.active === false ? U.tone('mute', 'Inactive') : U.tone('ok', 'Active'); } },
      { label: 'Password', value: function (u) { var x = S.auth.status(u.userId); return x ? x.label : 'In SharePoint'; }, render: function (u) { var x = S.auth.status(u.userId); return x ? U.tone(x.tone, x.label) : h('span', { class: 'small muted' }, 'SharePoint (private)'); } },
      { label: '', nosort: true, noExport: true, render: function (u) { return C.auth === 'local' ? h('button', { class: 'btn btn-sm', onclick: function (e) { e.stopPropagation(); resetPassword(u); } }, 'Reset password') : ''; } }] })));
  };
  function resetPassword(u) {
    U.formModal({ title: 'Reset password of ' + u.name + '?', danger: true, submitLabel: 'Reset password',
      intro: h('p', { class: 'muted', style: 'margin:0 0 10px' }, u.userId + ' will sign in with the common password and must set a new personal password straight away. Their current password stops working.'),
      fields: [{ id: 'adminPwd', label: 'Your own password (to confirm)', type: 'password', required: true, full: true }],
      onSubmit: function (v) {
        return S.auth.reset(u.userId, S.session.user.userId, v.adminPwd).then(function () {
          S.logActivity('PASSWORD_RESET', u.userId + ' · by ' + S.session.user.userId);
          S.rerender();
        });
      },
      success: 'Password reset – ' + u.userId + ' signs in with the common password next time.' });
  };
  // 1.4.4 – every user except the HO Admin doing it goes back to the common password (Power Automate 1.0.1.8, flow SIMS-04)
  function resetAllPasswords() {
    var me = S.session.user, n = S.users.filter(function (u) { return u.userId !== me.userId; }).length;
    U.formModal({ title: 'Reset all passwords?', danger: true, submitLabel: 'Reset all passwords',
      intro: h('div', { class: 'avail-box warn', style: 'margin-bottom:10px' }, 'All ' + n + ' other users sign in with the common password next time and must set a new personal password straight away. Their current passwords and sign-ins stop working. Your own password (' + me.userId + ') stays. Send everyone the common password first. This cannot be undone.'),
      fields: [{ id: 'confirm', label: 'Type RESET to confirm', required: true, full: true },
        { id: 'adminPwd', label: 'Your own password', type: 'password', required: true, full: true }],
      onSubmit: function (v) {
        if (String(v.confirm || '').trim().toUpperCase() !== 'RESET') throw S.Error('Type RESET to confirm.');
        return S.auth.resetAll(me.userId, v.adminPwd).then(function (r) {
          S.logActivity('PASSWORD_RESET_ALL', 'All users except ' + me.userId + (r && r.count !== undefined ? ' · ' + r.count + ' personal password(s) cleared' : ''));
          S.rerender(); return r;
        });
      },
      success: function (r) { return 'All passwords reset' + (r && r.count !== undefined ? ' – ' + r.count + ' personal password(s) cleared' : '') + '. Everyone except you signs in with the common password next time.'; } });
  }
  var ROLE_OPTS = function () { var o = []; Object.keys(S.ROLES).forEach(function (k) { o.push({ value: k, label: S.ROLES[k] }); if (k === 'HO_TRCE') o.push({ value: 'HO_TRCE_MANAGER', label: 'HO TRCE Manager' }, { value: 'HO_TRCE_HEAD', label: 'HO TRCE Head' }); }); return o; };
  /* 1.4.1 – Employee Master → users: role, HO location / branch, name, designation and active as maintained in Masters → Employee Master.
     Lists the differences and the HO-side staff without a sign-in; HO Admin applies them (never to the own account), then publishes users.json. */
  S.empUserDiff = function () {
    var st = S.state(), byId = {}, out = [];
    S.users.forEach(function (u) { byId[String(u.userId).toUpperCase()] = u; if (u.empId) byId[String(u.empId).toUpperCase()] = byId[String(u.empId).toUpperCase()] || u; });
    (st.employees || []).forEach(function (e) {
      var role = S.EMP_ROLE_CODE[S.empRole(e.role)]; if (!role) return;
      var u = byId[String(e.empId).toUpperCase()], br = S.normLoc(e.branch), act = e.active !== false, ch = [];
      if (!u) { if (['HO_ADMIN', 'HO_TRCE', 'HO_TRCE_MANAGER', 'HO_TRCE_HEAD', 'SPARE_DISPATCHER', 'TRCE_ENGINEER'].indexOf(role) >= 0 && act) out.push({ e: e, u: null, role: role, branch: br, changes: ['new sign-in ' + e.empId + ' · ' + (S.ROLE_VIEW[role] || S.ROLES[role]) + ' · ' + S.locCode(br)] }); return; }
      if (S.roleKey(u) !== role) ch.push('role ' + S.roleLabel(u) + ' → ' + (S.ROLE_VIEW[role] || S.ROLES[role]));
      if (S.normLoc(u.branch) !== br) ch.push((S.isHO(br) ? 'HO location ' : 'branch ') + S.locCode(S.normLoc(u.branch)) + ' → ' + S.locCode(br));
      if ((u.active !== false) !== act) ch.push(act ? 'active' : 'inactive');
      if (e.designation && e.designation !== (u.designation || '')) ch.push('designation');
      if (ch.length) out.push({ e: e, u: u, role: role, branch: br, changes: ch });
    });
    return out;
  };
  S.applyEmpToUsers = function (rows) {
    var me = S.session.user.userId, list = S.users.slice(), done = [];
    rows.forEach(function (d) {
      if (d.u && d.u.userId === me) return;   // never the own account (approval authority, own HO Admin access)
      var rec = d.u ? Object.assign({}, d.u) : { userId: d.e.empId, empId: d.e.empId, email: d.e.email || '' };
      rec.name = d.e.name || rec.name; rec.designation = d.e.designation || rec.designation || ''; rec.branch = d.branch; rec.active = d.e.active !== false;
      delete rec.roleFixed; delete rec.trceHead; delete rec.recommendLocs;
      if (d.role === 'HO_TRCE_HEAD') { rec.role = 'HO_TRCE'; rec.trceHead = true; rec.hoLocs = 'ALL'; }
      else if (d.role === 'HO_TRCE_MANAGER') { rec.role = 'HO_TRCE'; rec.recommendLocs = (d.u && S.recLocsOf(d.u).map(S.locCode).join(',')) || S.MANAGER_DEFAULT_LOCS; withRecLocs(rec); }
      else { rec.role = d.role; if (['HO_TRCE', 'SPARE_DISPATCHER', 'TRCE_ENGINEER'].indexOf(rec.role) < 0) delete rec.hoLocs; }
      need2(!(['HO_TRCE', 'SPARE_DISPATCHER', 'TRCE_ENGINEER', 'HO_ADMIN', 'HELPDESK'].indexOf(rec.role) >= 0 && !S.isHO(rec.branch)), d.e.empId + ': ' + S.roleLabel(rec) + ' needs an HO location (HO-MUM, HO-PUN or HO-AMD), not ' + rec.branch + '.');
      need2(!(['BRANCH_TRCE', 'BRANCH_TEAM', 'ENGINEER'].indexOf(rec.role) >= 0 && S.isHO(rec.branch)), d.e.empId + ': ' + S.roleLabel(rec) + ' needs a branch, not an HO location.');
      if (d.u) list[list.indexOf(d.u)] = rec; else list.push(rec);
      done.push(rec.userId);
    });
    if (done.length) { S.saveUsersOverride(list); S.logActivity('USERS_FROM_EMPLOYEE_MASTER', done.join(', ')); }
    return done;
  };
  function need2(c, m) { if (!c) throw S.Error(m); }
  function withRecLocs(rec) { var l = S.hoLocsOf(rec); S.recLocsOf(rec).forEach(function (x) { if (l.indexOf(x) < 0) l.push(x); }); if (l.length > 1 && rec.hoLocs !== 'ALL') rec.hoLocs = l.length === S.HO_LOCS.length ? 'ALL' : S.HO_LOCS.filter(function (x) { return l.indexOf(x) >= 0; }).map(S.locCode).join(','); }
  function empSync() {
    var diff = S.empUserDiff(), me = S.session.user.userId, todo = diff.filter(function (d) { return !d.u || d.u.userId !== me; });
    if (!diff.length) return h('div');
    var apply = function (rows) { try { var n = S.applyEmpToUsers(rows); U.toast(n.length + ' user(s) updated from the Employee Master: ' + n.join(', ') + '. Download users.json and upload it to SharePoint SIMS Files/Data; they sign in again.', 'ok'); S.rerender(); } catch (e) { U.toast(e.message, 'err'); } };
    return h('div', { class: 'panel', id: 'emp-sync', style: 'margin-bottom:16px' },
      h('div', { class: 'panel-h' }, h('h2', null, 'Employee Master → users (' + diff.length + ')'), h('span', { class: 'sub' }, 'Role, HO location / branch, designation and status in Masters → Employee Master differ from the sign-in accounts. Approval authority comes from the sign-in account.'),
        todo.length ? h('button', { class: 'btn btn-primary btn-sm', id: 'emp-sync-all', onclick: function () { apply(todo); } }, 'Apply all (' + todo.length + ')') : null),
      h('div', { class: 'panel-b' }, h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Employee', 'Employee Master', 'Change', ''].map(function (x) { return h('th', null, x); }))),
        h('tbody', null, diff.map(function (d) {
          var own = d.u && d.u.userId === me;
          return h('tr', null, h('td', null, h('strong', null, d.e.empId), ' ', d.e.name), h('td', null, S.empRole(d.e.role) + ' · ' + S.locCode(d.branch)), h('td', { class: 'small' }, d.changes.join(' · ')),
            h('td', null, own ? h('span', { class: 'small muted' }, 'own account – another HO Admin') : h('button', { class: 'btn btn-sm', onclick: function () { apply([d]); } }, 'Apply')));
        }))))));
  }
  var HO_MULTI = [{ value: '', label: 'Only the HO location above' }, { value: 'HO-MUM,HO-PUN', label: 'Mumbai + Pune' }, { value: 'HO-MUM,HO-AMD', label: 'Mumbai + Ahmedabad' }, { value: 'HO-PUN,HO-AMD', label: 'Pune + Ahmedabad' }, { value: 'ALL', label: 'All three (Mumbai, Pune, Ahmedabad)' }];
  function hoLocsValue(u) { var l = S.hoLocsOf(u); if (S.LOC_ROLES.indexOf(u.role) < 0 || l.length < 2) return ''; if (l.length === S.HO_LOCS.length) return 'ALL'; return l.map(S.locCode).join(','); }
  function editUser(u) {
    var isNew = !u;
    U.formModal({ title: isNew ? 'Add user' : 'Edit ' + u.userId, values: u ? { userId: u.userId, empId: u.empId, name: u.name, designation: u.designation, email: u.email, role: S.roleKey(u), branch: u.branch, hoLocs: hoLocsValue(u), trceHead: S.isTrceHead(u) ? 'true' : '', recommendLocs: S.recLocsOf(u).map(S.locCode).join(','), active: u.active === false ? 'false' : 'true' } : { active: 'true' },
      fields: [
        { id: 'userId', label: 'User ID', required: true, disabled: !isNew }, { id: 'empId', label: 'Employee ID', required: true }, { id: 'name', label: 'Name', required: true }, { id: 'designation', label: 'Designation' },
        { id: 'email', label: 'Email (used for Entra ID sign-in and alerts)' },
        { id: 'role', label: 'Role', type: 'select', options: ROLE_OPTS(), required: true, hint: 'HO TRCE Head: final approval of HO spare requests (all three HO locations). HO TRCE Manager: reviews and recommends to the Head – no final approval.' },
        { id: 'branch', label: 'Branch / HO TRCE location', type: 'select', options: S.locOptions(), required: true, hint: 'HO TRCE, Spare Dispatcher and TRCE engineers: the HO TRCE location they work for (HO-MUM Mumbai, HO-PUN Pune, HO-AMD Ahmedabad). HO Admin and Helpdesk: HO-MUM.' },
        { id: 'hoLocs', label: 'Also works for (HO locations)', type: 'select', placeholder: false, options: HO_MULTI, show: function (v) { return ['HO_TRCE', 'HO_TRCE_MANAGER', 'SPARE_DISPATCHER', 'TRCE_ENGINEER'].indexOf(v.role) >= 0; }, hint: 'e.g. a Spare Dispatcher for Mumbai and Pune. HO TRCE who work for several locations approve their requests and choose the location that dispatches.' },
        { id: 'recommendLocs', label: 'HO TRCE Manager – recommends spare requests of', type: 'select', placeholder: false, show: function (v) { return v.role === 'HO_TRCE_MANAGER'; }, hint: 'First-level review: requests of these HO locations go to this user first, then to the HO TRCE Head. Independent of the user\'s own HO location.',
          options: [{ value: 'HO-MUM', label: 'HO TRCE – Mumbai' }, { value: 'HO-PUN', label: 'HO TRCE – Pune' }, { value: 'HO-AMD', label: 'HO TRCE – Ahmedabad' }, { value: 'HO-MUM,HO-PUN', label: 'Mumbai + Pune' }, { value: 'HO-MUM,HO-AMD', label: 'Mumbai + Ahmedabad' }, { value: 'HO-PUN,HO-AMD', label: 'Pune + Ahmedabad' }] },
        { id: 'active', label: 'Active', type: 'select', placeholder: false, options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No – cannot sign in' }] }],
      intro: h('div', { class: 'avail-box', style: 'margin-bottom:10px' }, isNew ? 'The new user signs in with the common password and must set a personal password straight away. Personal passwords are never stored in users.json.' : 'Passwords are personal and not shown here. Use Reset password if the user forgot it – they then sign in with the common password and set a new one.'),
      onSubmit: function (v) {
        v.branch = S.normLoc(v.branch);
        // 1.4.1: the roles HO TRCE Head / HO TRCE Manager are stored as HO_TRCE + trceHead / recommendLocs (read by the SIMS server)
        var view = v.role; if (view === 'HO_TRCE_HEAD') { v.role = 'HO_TRCE'; v.trceHead = 'true'; } else if (view === 'HO_TRCE_MANAGER') { v.role = 'HO_TRCE'; v.trceHead = ''; v.recommendLocs = v.recommendLocs || S.MANAGER_DEFAULT_LOCS; } else if (v.role === 'HO_TRCE') { v.trceHead = ''; v.recommendLocs = ''; }
        if (['HO_TRCE', 'SPARE_DISPATCHER', 'TRCE_ENGINEER'].indexOf(v.role) >= 0 && !S.isHO(v.branch)) throw S.Error('HO TRCE, Spare Dispatcher and TRCE Engineer need their HO TRCE location: HO-MUM, HO-PUN or HO-AMD.');
        if (['HO_ADMIN', 'HELPDESK'].indexOf(v.role) >= 0 && v.branch !== S.HO) throw S.Error('HO Admin and Helpdesk use HO-MUM (Head Office).');
        if (['BRANCH_TRCE', 'BRANCH_TEAM', 'ENGINEER'].indexOf(v.role) >= 0 && S.isHO(v.branch)) throw S.Error('Branch TRCE, Branch Team and Engineer need a branch, not an HO location.');
        var list = S.users.slice();
        if (isNew && list.some(function (x) { return x.userId.toLowerCase() === v.userId.trim().toLowerCase(); })) throw S.Error('User ID ' + v.userId + ' already exists.');
        var rec = { userId: isNew ? v.userId.trim() : u.userId, empId: v.empId, name: v.name, designation: v.designation || '', email: v.email || '', role: v.role, branch: v.branch, active: v.active !== 'false' };
        // several HO locations: users.json hoLocs (also read by the SIMS server); HO TRCE Head = all three
        if (v.role === 'HO_TRCE' && v.trceHead === 'true') { rec.trceHead = true; rec.hoLocs = 'ALL'; }
        else if (['HO_TRCE', 'SPARE_DISPATCHER', 'TRCE_ENGINEER'].indexOf(v.role) >= 0 && v.hoLocs) { var hl = v.hoLocs === 'ALL' ? 'ALL' : S.hoLocsOf({ role: v.role, branch: v.branch, hoLocs: v.hoLocs }).map(S.locCode).join(','); if (hl === 'ALL' || hl.indexOf(',') > 0) rec.hoLocs = hl; }
        if (v.role === 'HO_TRCE' && v.trceHead !== 'true' && v.recommendLocs) rec.recommendLocs = v.recommendLocs;
        if (rec.recommendLocs) withRecLocs(rec);   // the Manager sees the stock and dispatches of the HO locations it recommends for
        // nobody gives themselves approval authority (HO Admin edits other accounts)
        if (S.session.user.userId === rec.userId && (rec.trceHead || rec.recommendLocs) && !(u && (S.isTrceHead(u) === !!rec.trceHead) && (u.recommendLocs || '') === (rec.recommendLocs || ''))) throw S.Error('You cannot give yourself spare approval authority – another HO Admin sets it.');
        if (isNew) list.push(rec); else list[list.indexOf(u)] = rec;
        if (S.session.user.userId === rec.userId && (rec.role !== 'HO_ADMIN' || !rec.active)) throw S.Error('You cannot remove your own HO Admin access.');
        S.saveUsersOverride(list);
        S.logActivity('USER_' + (isNew ? 'ADDED' : 'UPDATED'), rec.userId + ' · ' + S.roleLabel(rec) + ' · ' + rec.branch);
        S.rerender();
      }, success: S.usersFromSharePoint() ? 'User saved for this session. Download users.json and upload it to SharePoint SIMS Files/Data to publish.' : 'User saved in this browser. Download users.json to publish.' });
  }

  /* ---------------- Notification outbox ---------------- */
  S.views.outbox = function (el) {
    var st = S.state();
    el.appendChild(S.pageHead('Notification outbox', (C.backend === 'powerautomate' ? 'Delivered by the SIMS-02 Power Automate flow: Outlook e-mail. ' : 'Local mode: alerts are queued here; the Power Automate backend delivers them by Outlook e-mail. ') +
      'Bell: alerts that need the user\'s action, SLA reminders and rejected requests; other information alerts by e-mail only.'));
    // 1.4.2 contacts check: e-mail from Masters → Employee Master (else Users & Roles)
    var act = S.users.filter(function (u) { return u.active !== false; }), noMail = act.filter(function (u) { return !S.userEmail(u); });
    var byRole = function (l) { var c = {}; l.forEach(function (u) { var k = S.roleLabel(u); c[k] = (c[k] || 0) + 1; }); return Object.keys(c).map(function (k) { return k + ' ' + c[k]; }).join(' · '); };
    el.appendChild(h('div', { class: 'panel', id: 'ntf-contacts', style: 'margin-bottom:16px' }, h('div', { class: 'panel-h' }, h('h2', null, 'Contacts for alerts'), h('span', { class: 'sub' }, 'From Masters → Employee Master (Email – template 13); a user without an e-mail gets the bell only.')),
      h('div', { class: 'panel-b' }, h('div', { class: 'kpis' }, kpi('With e-mail', (act.length - noMail.length) + ' / ' + act.length, noMail.length ? 'Missing: ' + byRole(noMail) : 'All set')),
        noMail.length ? h('div', { class: 'small muted', style: 'margin-top:8px' }, 'No e-mail: ' + noMail.slice(0, 40).map(function (u) { return u.userId; }).join(', ') + (noMail.length > 40 ? ' …' : '')) : null)));
    var rows = st.notifications.slice().reverse();
    el.appendChild(h('div', { class: 'panel' }, U.grid({ rows: rows, pageSize: 30, exportName: 'Notification outbox', columns: [
      { label: 'When', key: 'ts', render: function (n) { return h('span', { class: 'nowrap' }, U.dtt(n.ts)); }, exp: function (n) { return n.ts; } }, { label: 'Event', key: 'event', cls: 'mono small' },
      { label: 'Subject', key: 'subject' }, { label: 'Type', value: function (n) { var k = S.kindOf(n); return k === 'action' ? 'Action' : k === 'sla' ? 'SLA' : k === 'note' ? 'Information (bell)' : 'Information'; } },
      { label: 'Bell', value: function (n) { return (n.bellTo || []).join(', '); }, cls: 'small' }, { label: 'To (e-mail)', value: function (n) { return n.toUsers.join(', '); }, cls: 'small' },
      { label: 'Channels', value: function (n) { return n.channels.filter(function (c) { return c !== 'teams'; }).join(' + '); } },
      { label: 'Status', value: function (n) { return n.status; }, render: function (n) { return n.status === 'QUEUED' ? U.tone('warn', 'Queued') : U.tone('ok', 'Delivered'); } }] })));
  };

  /* ---------------- System & data ---------------- */
  S.views.system = function (el) {
    var st = S.state(), chain = S.verifyChain();
    el.appendChild(S.pageHead('System & data', 'Backend, sign-in mode, backups and go-live preparation.'));
    var file = h('input', { type: 'file', accept: '.json', hidden: true, onchange: function () {
      var fl = file.files[0]; if (!fl) return; var fr = new FileReader();
      fr.onload = function () { try { S.importBackup(fr.result); S.logActivity('BACKUP_RESTORED', fl.name); U.toast('Backup restored.', 'ok'); location.reload(); } catch (e) { U.toast(e.message, 'err'); } };
      fr.readAsText(fl);
    } });
    el.appendChild(file);
    el.appendChild(h('div', { class: 'cols' },
      h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Configuration')), h('div', { class: 'panel-b' }, U.kv([
        ['Version', C.version], ['Data backend', S.adapter.label + (C.backend === 'powerautomate' && !C.powerAutomate.commitUrl ? ' – flow URLs not set' : '')], ['Sign-in', C.auth === 'entra' ? 'Microsoft Entra ID (MSAL)' : 'SIMS user ID + password (users.json)'],
        ['Users source', S.usersSource], ['Issue preference', C.issuePreference === 'NEW_FIRST' ? 'New stock first' : 'Repaired stock first'], ['Faulty reminders', C.faultyReminderDays.join(' / ') + ' days'], ['Repair reminders', C.repairReminderDays.join(' / ') + ' days'],
        ['Session timeout', C.sessionTimeoutMin + ' minutes'], ['Sample data', st.meta.sample ? 'Yes – training data loaded' : 'No']]),
        h('p', { class: 'small muted' }, 'Change these in js/config.js and commit to GitHub.'))),
      h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Data')), h('div', { class: 'panel-b stack' }, U.kv([
        ['Requests', U.n(st.requests.length)], ['Audit entries', U.n(st.txns.length) + (chain.ok ? ' · chain intact' : ' · CHAIN BROKEN at ' + chain.id)], ['Faulty records', U.n(st.faulty.length)], ['Dispatches', U.n(st.dispatches.length)], ['Masters', st.spares.length + ' spares · ' + st.branches.length + ' branches · ' + st.employees.length + ' employees · ' + st.calls.length + ' calls'], ['Size', Math.round(JSON.stringify(st).length / 1024) + ' KB']]),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', onclick: function () { U.download('SIMS-backup-' + S.todayStr() + '.json', new Blob([JSON.stringify(st)], { type: 'application/json' })); S.logActivity('BACKUP_EXPORTED', ''); } }, U.icon('download'), 'Download backup'),
          C.backend === 'local' ? h('button', { class: 'btn', onclick: function () { file.click(); } }, U.icon('upload'), 'Restore backup') : null,
          C.backend === 'powerautomate' ? h('button', { class: 'btn', onclick: function () { S.adapter.compact().then(function () { U.toast('Snapshot and MIS figures published to SharePoint.', 'ok'); }).catch(function (e) { U.toast(e.message, 'err'); }); } }, U.icon('refresh'), 'Publish snapshot now') : null)))));
    if (C.backend === 'powerautomate') { el.appendChild(h('div', { style: 'height:16px' })); el.appendChild(serverCheck()); }
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Go-live preparation')), h('div', { class: 'panel-b stack' },
      h('ol', { style: 'margin:0;padding-left:20px' },
        h('li', null, 'Upload real masters under Masters (Branch, Spare, Employee, Service Call).'),
        h('li', null, 'Start clean: clears all sample transactions but keeps the masters now loaded.'),
        h('li', null, 'Post the opening stock of HO and every branch (New, Repaired, Faulty) under Inventory → Opening stock upload (HO Admin or HO TRCE).'),
        h('li', null, 'Switch js/config.js to backend "powerautomate" and auth "entra" and commit.')),
      h('div', { class: 'btn-row' },
        C.backend === 'local' ? h('button', { class: 'btn btn-danger', onclick: function () {
          U.confirm('Start clean?', 'All requests, stock, faulty records and audit entries in this browser are deleted. Masters are kept. Download a backup first if you need the history.', 'Delete transactions', function () {
            var keep = { branches: st.branches, spares: st.spares, employees: st.employees, calls: st.calls.filter(function (c) { return c.source !== 'Manual (raised with request)' && !st.meta.sample; }) };
            var fresh = S.emptyState(); Object.assign(fresh, keep); fresh.meta.sample = false;
            S.setState(fresh); S.adapter.flush(); S.logActivity('DATA_RESET', 'Started clean, masters kept'); location.reload();
          }, true);
        } }, 'Start clean (keep masters)') : null,
        h('button', { class: 'btn', onclick: function () { S.go('opening-stock'); } }, U.icon('upload'), 'Opening stock upload'),
        C.backend === 'local' ? h('button', { class: 'btn btn-danger', onclick: function () { U.confirm('Start live?', 'Replaces everything in this browser with the Prostarm masters and the Mumbai HO opening stock only – no simulated history. Download a backup first if you need the current data.', 'Start live', function () { S.resetData(false); S.logActivity('DATA_RESET', 'Started live: masters + Mumbai HO opening stock'); location.reload(); }, true); } }, 'Start live (masters + HO stock)') : null,
        C.backend === 'local' ? h('button', { class: 'btn', onclick: function () { U.confirm('Load training data?', 'Replaces everything in this browser with the real masters plus 6 months of SIMULATED transactions, for training.', 'Load training data', function () { S.resetData(true); location.reload(); }, true); } }, 'Load training data') : null))));
  };

  /* ---------------- Server check (Power Automate): SIMS-02 one run at a time + component balances on the server ---------------- */
  function serverCheck() {
    var out = h('div', { class: 'stack' }, h('p', { class: 'small muted', style: 'margin:0' }, 'Flow SIMS-02 must run one at a time (trigger setting Concurrency control = On, degree 1). If someone switches it off in the Power Automate designer, two saves at the same moment can both pass the stock checks. Run this check after every flow import or edit.'));
    var res = h('div');
    function appBal() { var b = {}; Object.keys(S.state().componentStock || {}).forEach(function (o) { Object.keys(S.state().componentStock[o]).forEach(function (c) { ['AVL', 'TRN', 'SHT'].forEach(function (k) { var v = S.state().componentStock[o][c][k]; if (v) b[o + '|' + c + '|' + k] = v; }); }); }); return b; }
    var probe = h('button', { class: 'btn', onclick: function () {
      probe.disabled = true; U.clear(res).appendChild(h('div', { class: 'small muted' }, 'Sending two test calls to SIMS-02 together (about 10 seconds)…'));
      S.adapter.probe().then(function (r) {
        U.clear(res).appendChild(r.serial === true ? h('div', { class: 'avail-box ok' }, h('strong', null, 'OK – SIMS-02 runs one at a time.')) : r.serial === false ? h('div', { class: 'avail-box warn' }, h('strong', null, 'Problem – two SIMS-02 runs overlapped. '), 'Open flow SIMS-02 → trigger “When a HTTP request is received” → Settings → Concurrency control: On, Degree of parallelism 1 → Save.') : h('div', { class: 'avail-box warn' }, 'The flow did not answer the test – import solution 1.0.0.7 (or later) first.'));
        S.logActivity('SERVER_CHECK', 'SIMS-02 one-at-a-time: ' + r.serial);
      }).catch(function (e) { U.clear(res).appendChild(h('div', { class: 'err-box' }, e.message)); }).then(function () { probe.disabled = false; });
    } }, U.icon('shield'), 'Check SIMS-02 runs one at a time');
    var cmp = h('button', { class: 'btn', onclick: function () {
      S.adapter.guardGet().then(function (g) {
        var a = appBal(), b = g.bal || {}, diff = [];
        Object.keys(Object.assign({}, a, b)).forEach(function (k) { if ((a[k] || 0) !== (b[k] || 0)) diff.push({ k: k, app: a[k] || 0, srv: b[k] || 0 }); });
        U.clear(res).appendChild(h('div', { class: 'stack' }, h('div', { class: 'avail-box ' + (diff.length ? 'warn' : 'ok') }, diff.length ? diff.length + ' component balance(s) differ between SIMS and the server.' : 'Server component balances match SIMS (' + Object.keys(a).length + ' balances, server revision ' + g.rev + ', ' + g.once + ' once-keys).'),
          diff.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Balance'), h('th', { class: 'n' }, 'SIMS'), h('th', { class: 'n' }, 'Server'))), h('tbody', null, diff.slice(0, 50).map(function (d) { return h('tr', null, h('td', null, S.prettyGuard(d.k + ' = 0').replace(/ would be 0$/, '')), h('td', { class: 'n' }, d.app), h('td', { class: 'n' }, d.srv)); })))) : null,
          diff.length ? h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-danger', onclick: function () {
            U.confirm('Replace server balances?', 'Use this only after a restore from backup or if guard.json was deleted: the server takes the balances SIMS shows now. Duplicate checks are kept.', 'Replace server balances', function () {
              S.adapter.guardReset(a).then(function () { S.logActivity('GUARD_RESET', diff.length + ' balance(s) replaced on the server'); U.toast('Server balances replaced.', 'ok'); cmp.click(); }).catch(function (e) { U.toast(e.message, 'err'); });
            }, true); } }, 'Replace server balances with SIMS')) : null));
      }).catch(function (e) { U.clear(res).appendChild(h('div', { class: 'err-box' }, e.message)); });
    } }, U.icon('db'), 'Compare component balances');
    out.appendChild(h('div', { class: 'btn-row' }, probe, cmp)); out.appendChild(res);
    return h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Server check')), h('div', { class: 'panel-b' }, out));
  }

  /* ---------------- Help ---------------- */
  S.views.help = function (el) {
    var u = S.session.user;
    var flow = [['Request', 'Engineer, Helpdesk or branch raises against a service call'], ['Auto-check', 'Branch stock? reserve instantly'], ['HO approval', 'Else HO TRCE approves / partial / rejects'], ['HO approval → dispatcher', 'Approved requests go to the Spare Dispatcher (Pending Dispatch)'], ['Dispatch', 'Spare Dispatcher ships to the Branch Team, or straight to the engineer / end user; FOC or Chargeable; courier, docket, tracking no.'], ['Receipt', 'Branch Team confirms with the received date'], ['Issue', 'Only the Branch Team issues to the engineer'], ['Replacement', 'Engineer records received date and spare replacement date'], ['Faulty return', 'Serial, condition, photo'], ['Branch repair', 'Branch TRCE repairs and hands over to the Branch Team, or sends to HO'], ['Central TRCE', 'HO TRCE hands the unit to a TRCE engineer, who repairs or recommends scrap'], ['Scrap', 'HO Admin approves, then dispose']];
    el.appendChild(S.pageHead('How to use SIMS', 'Quick guide for your role. The full User and Admin manuals are in the docs folder of the GitHub repository.'));
    el.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' }, h('div', { class: 'panel-h' }, h('h2', null, 'Spare lifecycle')), h('div', { class: 'panel-b' }, h('div', { class: 'flowline', style: 'margin:0' }, flow.map(function (f, i) { return h('span', { style: 'border-color:var(--line-2);color:var(--fg)', title: f[1] }, h('strong', { class: 'mono', style: 'color:var(--brand)' }, (i + 1) + ' '), f[0]); })))));
    var G = {
      ENGINEER: [['Raise a spare request', ['Raise spare request → pick the Ticket No / UID / Case ID, customer category, what the spare is for and the priority, and attach a photo / PDF (mandatory). Under Spare details add every spare the call needs (+ Add another spare): spare, quantity, returnable – all go under one Spare Request ID.', 'Each spare is approved, dispatched and received on its own; the branch store issues the spares to you; you get a notification.']],
        ['Send a faulty spare for repair', ['Send faulty for repair: the Ticket No / UID / Case ID, then one row per faulty spare (+ Add another spare) with serial number(s) and fault; where they go (Branch TRCE or HO TRCE Mumbai / Pune / Ahmedabad), courier or by hand, dispatch date. One Repair Request ID for the shipment.', 'The TRCE repairs the same unit and sends it back to you. Direct repair & return → My repaired spare returns → Confirm receipt closes it. Nothing has to be returned in exchange.']],
        ['Spare sent to you by HO', ['When HO TRCE dispatches straight to you (or to the customer site), it shows on your dashboard as “Dispatched to engineer”. Open it → Confirm receipt with the date it reached you. The Branch Team can confirm for you if needed.']],
        ['Record the replacement', ['Dashboard → Spares issued to me → Record replacement: the date you received the spare, the Spare Replacement Date, closure remark, and optionally customer sign-off and a photo.', 'Returnable spares then create a “Collect faulty spare” task for you. Not used? Choose Return unused.']],
        ['Return the faulty part', ['Faulty returns → Return: old serial number, condition, photo, and courier / docket if you send it.', 'Reminders reach you at ' + C.faultyReminderDays.join(', ') + ' days.']]],
      HELPDESK: [['Raise for any branch', ['Raise spare request → choose the branch first, then the call. The green / amber box shows whether that branch holds the spare.', 'The branch store (stock available) or HO TRCE (no stock) is notified at once.']],
        ['Track', ['Spare requests lists every branch; filter by status or branch, open a row for its full history and tracking number.', 'Stock ledger and Reports are read-only for Helpdesk.']]],
      BRANCH_TEAM: [['Raise a request', ['Spare flow → Raise spare request.', 'Pick the open Ticket No / UID / Case ID (or type a new one), the priority and reason, attach a photo / PDF (mandatory), then every spare the ticket needs under Spare details (one Spare Request ID, one row per spare).', 'Green box = branch has it: approved and reserved at once. Amber = goes to HO TRCE for approval; you get an e-mail when it is approved and dispatched. If HO TRCE returns it for clarification, open the request → Send clarification.']],
        ['Receive a shipment', ['Receive stock lists everything in transit to your branch – from HO, another branch or the Branch TRCE.', 'Check the parcel, pick the received date on the calendar, enter the quantity that actually arrived and confirm. Shortfalls go to HO Admin automatically.']],
        ['Issue to the engineer', ['Issue spare → Ready to issue → Issue: the spare field shows branch stock (available, reserved); pick a substitute only if issuing an equivalent part. Stock type “As reserved” issues exactly what is reserved (e.g. 1 New + 1 Repaired). Choose FOC or Chargeable (pre-filled when HO already chose).', 'Choose the engineer and date. The engineer records the replacement; you can record it for them under “With engineers”.', 'Returnable spares create a “Collect faulty spare” task with reminders at ' + C.faultyReminderDays.join(', ') + ' days.']],
        ['Return the faulty part', ['Faulty returns → Pending return → Return.', 'Enter the old serial, return date and condition and take a photo of the serial label.', 'Hand it to your Branch TRCE, or send it straight to HO TRCE by courier when instructed.']]],
      BRANCH_TRCE: [['Components', ['Components Inventory shows your own component stock. Component receipt: confirm what HO TRCE sent you – only then is it added to your stock.', 'Repair bench → Parts records the components used on a faulty spare; for UPS and other units use Component consumption → new job.']],
        ['Receive faulty spares', ['Repair bench → Handed over by branch team → Receive, with the received date. It enters the Faulty ledger as Awaiting Repair.']],
        ['Direct repair & return', ['Engineers can send a faulty spare straight to you for repair: Direct repair & return → Faulty spares received from engineers → Receive (confirm, short receipt / serial mismatch, or reject with reason).', 'Repair it on the Repair bench (Hold = awaiting components). Result “Repaired” or “Return unrepaired”, then Return to engineer – the same unit goes back to the engineer who sent it, no exchange.']],
        ['Repair', ['Start the repair, then record the result.', 'Repair successful: the unit goes to “Repaired – with Branch TRCE”. Hand it over to the Branch Team – only the Branch Team issues spares to engineers.', 'Repair not possible: enter the courier and it moves to the Central TRCE (HO).']],
        ['Stock control', ['Stock count: enter physical counts; differences go to HO Admin.', 'Adjustments: request corrections or write-offs with a reason.', 'Dispatch & transfer: return excess stock to HO or another branch.']]],
      HO_TRCE: [['HO approvals', ['HO TRCE Manager (Mumbai): HO approvals lists the new Mumbai items with Mumbai stock beside each – one row per spare item. Recommend approval, partial approval or rejection with remarks, or return the item for clarification. A recommendation never reserves stock or releases a spare.', 'HO TRCE Head: final approval of every HO item – Mumbai after the Manager’s recommendation, Pune and Ahmedabad direct. Approve, approve partially (the balance stays open for procurement), reject or return for clarification; approval reserves HO stock (' + (C.issuePreference === 'NEW_FIRST' ? 'new first' : 'repaired first') + ') at the HO location chosen.']],
        ['Dispatch', ['The HO TRCE Head approves; the Spare Dispatcher of that HO location dispatches. Approved requests show under Spare flow → Pending dispatch (view only for you) until shipped; the Dispatch register shows courier, docket and tracking.', 'Stock transfer replenishes a branch without a request; Excel bulk transfer sends many lines to many branches from one sheet.']],
        ['Spare Master and Components Master', ['Masters → Spare Master: add a spare (code generated), edit details and price, activate / deactivate. No HO Admin approval needed; every change is on the audit trail.', 'Masters → Components Master: add components (code CMP-…), Excel bulk upload, price history.']],
        ['Components Inventory', ['Component inward: supplier, invoice / DC and as many components as needed – HO component stock goes up.', 'Component transfer: pick a Central TRCE engineer or Branch TRCE account and the components; HO stock goes down and shows in transit until the recipient confirms receipt. Drafts can be dispatched later.', 'Shortages reported on receipt stay on HO\'s books until you resolve them (found, returned to HO, written off).', 'Component consumption shows every part used in repairs; you can correct a wrong entry with remarks (the parts go back to the engineer).']],
        ['Receive new stock', ['Receive new (GRN) posts factory or supplier stock into HO New – one line, or an Excel bulk upload. Low-stock spares are listed on top.']],
        ['Direct repair & return', ['Faulty spares an engineer sends directly to your HO location: Direct repair & return → Receive, and hand them to a TRCE engineer. Repaired units wait under “Ready to return” – dispatch them back to the same engineer (no exchange, no new request).']],
        ['Central TRCE repair centre', ['Receive units sent by branches with the received date, and hand each one to a TRCE engineer (at receipt or later).', 'You do not repair. TRCE engineers repair or recommend scrap and hand repaired units back to you.', 'Repair bench → Handed over by TRCE engineers – to receive: confirm receipt with the date; the units then join HO repaired stock for dispatch.']]],
      SPARE_DISPATCHER: [['Your queue', ['Pending dispatch lists every item the HO TRCE Head has approved for your HO location(s) – priority first, oldest first. The stock is already reserved at HO.', 'You cannot approve, reject or change the approved quantity.']],
        ['Dispatch', ['Dispatch: choose Branch, Engineer or End user, FOC or Chargeable, the courier, docket / AWB number and dispatch date. A dispatch and tracking number are generated.', 'Stock moves from HO reserved to in transit; the Branch Team (or the engineer) is notified and confirms receipt.', 'Dispatch less than approved only if a unit cannot be shipped – give the reason; the rest goes back to HO stock.']],
        ['Track and report', ['Dispatch register: every dispatch with courier, docket, tracking and receipt status.', 'Dashboard: dispatched today / this month, P1 waiting, in-transit and delivered shipments, approval-to-dispatch time.', 'Reports → Dispatch: pending, daily, monthly, branch-wise and approval-to-dispatch TAT.']]],
      TRCE_ENGINEER: [['Not repairable from my end', ['If you cannot repair a unit (even after using components), Record result → “Not repairable from my end – send back to HO TRCE”. Give the findings; the components used stay booked against the unit.', 'The unit goes back to HO TRCE as faulty, tagged “Not Repairable from my End”, and waits for HO TRCE to hand it to another TRCE engineer (or to you again).']], ['Direct repair & return', ['Units an engineer sent directly for repair are marked “Direct repair” on your bench. Record the result: Repaired, Return unrepaired, Not repairable from my end (back to HO TRCE), or Beyond economical repair (scrap). Hold = awaiting components.', 'Repaired units are not handed over to HO stock – Return to engineer sends the same unit back to the engineer who sent it.']], ['Components', ['Components Inventory shows your own component stock. Component receipt: confirm what HO TRCE sent you – only then is it added to your stock (or close it short).', 'On the repair bench, Parts (or Components used in the repair result) takes components from your own stock and links them to the faulty unit. Consumption cannot exceed your stock.', 'UPS / other units: Component consumption → Record components used → new job.']],
        ['Your bench', ['Repair bench → Handed over to me lists the units HO TRCE gave you. Start the repair, then record the result.', 'Repaired: the unit waits under “Repaired – with me”; hand it over to HO TRCE. It shows under “Handed over – waiting for HO TRCE” until HO TRCE receives it into HO repaired stock.', 'Not repairable: recommend scrap with the reason – HO Admin approves.']],
        ['Reminders', ['Units waiting ' + C.repairReminderDays.join(', ') + ' days remind you and HO TRCE.']]],
      HO_ADMIN: [['Raise requests for any branch', ['Raise spare request: choose the branch first, then the call – the same form as Helpdesk; branch stock is reserved at once, the rest goes to HO TRCE for approval. If HO TRCE returns it for clarification, open the request → Send clarification.', 'Send faulty for repair: choose the branch and the engineer who gets the repaired units back.']],
        ['Passwords', ['Users & roles → Reset password (one user) or Reset all passwords (everyone except you): they sign in with the common password and set a new one. Send the common password first.']],
        ['Approvals', ['Scrap: approve or reject TRCE engineer recommendations, then dispose approved units in a batch through the e-waste vendor.', 'Adjustments: stock adjustments, write-offs, count variances and transit shortages.']],
        ['Masters and users', ['Masters: add or bulk-upload branches, spares, employees and service calls. HO TRCE can also maintain the Spare Master and the Components Master.', 'Users & roles: add users (incl. Spare Dispatcher – branch HO), set roles and branches, download users.json and upload it to SharePoint SIMS Files/Data.']],
        ['Server check', ['System & data → Server check: confirms flow SIMS-02 runs one at a time and compares the server component balances with SIMS.']],
        ['Monitoring', ['Dashboard KPIs and charts, Reports (Excel / CSV / PDF), Audit trail with chain integrity check, Notification outbox.']]]
    };
    (G[u.role] || []).forEach(function (sec) { el.appendChild(h('div', { class: 'panel help', style: 'margin-bottom:12px' }, h('div', { class: 'panel-b' }, h('h3', { style: 'margin-top:0' }, sec[0]), h('ol', null, sec[1].map(function (x) { return h('li', null, x); }))))); });
    el.appendChild(h('div', { class: 'panel help' }, h('div', { class: 'panel-b' }, h('h3', { style: 'margin-top:0' }, 'Status colours'),
      h('div', { class: 'btn-row' }, Object.keys(S.REQ_STATUS).filter(function (k) { return !S.REQ_STATUS[k].display; }).map(function (k) { return U.chip(S.REQ_STATUS, k); })),
      h('div', { class: 'btn-row', style: 'margin-top:8px' }, Object.keys(S.FLT_STATUS).map(function (k) { return U.chip(S.FLT_STATUS, k); })),
      h('h3', null, 'Tips'), h('ul', null, h('li', null, 'Search box (top) finds requests, calls, serial numbers, spares and docket numbers.'), h('li', null, 'Every date field has a calendar – click it to pick the date.'), h('li', null, 'Every table downloads to Excel, CSV or PDF.')))));
  };
})();
