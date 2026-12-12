/* SIMS inventory – stock ledger, spare history, GRN (single + Excel bulk), stock count, adjustments, forecast */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, M = S.metrics;

  /* ---------------- spare drawer (history) ---------------- */
  S.open.spare = function (code, loc) {
    var s = S.spare(code); if (!s) return;
    var u = S.session.user, locs = S.visibleLocs(u), isHO = locs.length > 1;
    var tbl = h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Location', 'New avl', 'Rep avl', 'Reserved', 'Transit', 'Faulty'].map(function (x, i) { return h('th', { class: i ? 'n' : '' }, x); }))),
      h('tbody', null, locs.map(function (l) { var r = S.stockRow(l, code), p = M.position(l, code); if (!p.NEW && !p.REPAIRED && !p.FAULTY && l !== loc) return null; return h('tr', null, h('td', null, S.locCode(l)), h('td', { class: 'n' }, r.NEW_AVL), h('td', { class: 'n' }, r.REP_AVL), h('td', { class: 'n' }, r.NEW_RSV + r.REP_RSV), h('td', { class: 'n' }, r.NEW_TRN + r.REP_TRN), h('td', { class: 'n' }, p.FAULTY)); })));
    var txns = S.state().txns.filter(function (t) { return t.spare === code && (loc ? t.from.loc === loc || t.to.loc === loc : (locs.indexOf(t.from.loc) >= 0 || locs.indexOf(t.to.loc) >= 0 || (u.role === 'HO_ADMIN'))); }).slice(-40).reverse();
    var hist = h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'When'), h('th', null, 'Movement'), h('th', { class: 'n' }, 'Qty'), h('th', null, 'Ref'))),
      h('tbody', null, txns.map(function (t) { return h('tr', null, h('td', { class: 'nowrap small' }, U.dtt(t.ts)), h('td', null, h('div', { class: 'small' }, h('strong', null, t.type), ' · ', t.userName), U.place(t.from), ' → ', U.place(t.to)), h('td', { class: 'n' }, t.qty), h('td', { class: 'small mono' }, t.ref)); }))));
    U.drawer(s.desc, s.code + ' · ' + s.partNo, h('div', { class: 'stack' },
      U.kv([['Manufacturer', s.manufacturer], ['Model / family', s.model], ['Unit price', U.inr(s.unitPrice)], ['Min stock (HO)', S.HO_LOCS.filter(function (l) { return locs.indexOf(l) >= 0; }).map(function (l) { return S.hoSite(l).city + ' ' + S.minFor(s, l); }).join(' · ')], ['Min stock (branch)', s.branchMinStock || 0], ['Reorder qty', s.reorderQty], ['Lead time', (s.leadTimeDays || '–') + ' days'], ['Warranty', s.warranty]]),
      h('h3', null, 'Where it is'), h('div', { class: 'tbl-wrap' }, tbl),
      h('h3', null, 'Spare history' + (loc ? ' · ' + S.locCode(loc) : '')), txns.length ? hist : h('div', { class: 'muted' }, 'No movements yet.')));
  };

  /* ---------------- Stock ledger ---------------- */
  var ALL = 'ALL';   // HO Admin / HO TRCE: "All India" = HO + every branch added up, same columns as one location
  var ledgerLoc = null, ledgerView = 'loc', showAllSpares = false;
  var RK = ['NEW_AVL', 'NEW_RSV', 'NEW_TRN', 'REP_AVL', 'REP_RSV', 'REP_TRN', 'REP_TRCE'];
  // one row per spare for a location (or ALL): stock buckets, faulty, scrap, minimum
  function ledgerRows(loc, fx, scope) {
    var st = S.state(), locs = loc === ALL ? (scope || S.visibleLocs()) : [loc], flow = M.stockFlows(locs);
    return st.spares.map(function (sp) {
      var fl = flow[sp.code] || { tin: 0, tout: 0 };
      var r = { spare: sp, faulty: 0, scrap: 0, held: 0, tin: fl.tin, tout: fl.tout, bal: fl.tin - fl.tout };
      RK.forEach(function (k) { r[k] = 0; });
      locs.forEach(function (l) {
        var x = S.stockRow(l, sp.code), f = (fx.faulty[l] || {})[sp.code] || 0, any = f;
        RK.forEach(function (k) { r[k] += x[k] || 0; any += x[k] || 0; });
        if (x.REP_ENG) { r.REP_TRCE += x.REP_ENG; any += x.REP_ENG; }   // 1.3.0: engineers' own repaired units waiting to go back are also "with TRCE"
        r.faulty += f; if (any) r.held++;
      });
      locs.forEach(function (l) { if (S.isHO(l)) r.scrap += ((fx.scrapAt || {})[l] || {})[sp.code] || 0; });
      r.min = locs.reduce(function (a, l) { return a + S.minFor(sp, l); }, 0);
      r.units = RK.reduce(function (a, k) { return a + r[k]; }, 0);
      r.value = r.units * (sp.unitPrice || 0);
      return r;
    }).sort(byUnits);
  }
  // spares in stock first: highest total units on top, then faulty, then by name
  function byUnits(a, b) { return b.units - a.units || b.faulty - a.faulty || b.scrap - a.scrap || String(a.spare.desc).localeCompare(String(b.spare.desc)); }
  function sumPos(rows) {
    var p = { NEW: 0, REPAIRED: 0, FAULTY: 0, SCRAP: 0, newAvl: 0, repAvl: 0, transit: 0, value: 0 };
    rows.forEach(function (r) { p.NEW += r.NEW_AVL + r.NEW_RSV + r.NEW_TRN; p.REPAIRED += r.REP_AVL + r.REP_RSV + r.REP_TRN + r.REP_TRCE; p.newAvl += r.NEW_AVL; p.repAvl += r.REP_AVL; p.transit += r.NEW_TRN + r.REP_TRN; p.FAULTY += r.faulty; p.SCRAP += r.scrap; p.value += r.value; });
    return p;
  }
  S.views.stock = function (el) {
    var u = S.session.user, st = S.state(), vis = S.visibleLocs(u), isHO = vis.length > 1;
    if (!isHO) ledgerLoc = vis[0]; else if (!ledgerLoc) ledgerLoc = vis[0];
    if (ledgerLoc !== ALL && vis.indexOf(ledgerLoc) < 0) ledgerLoc = vis[0];
    var hoVis = vis.filter(S.isHO), allLabel = 'All India · ' + (hoVis.length > 1 ? hoVis.length + ' HO locations' : S.locCode(hoVis[0] || S.HO)) + ' + all branches';
    el.appendChild(S.pageHead('Stock ledger', 'Separate ledgers for New, Repaired, Faulty and Scrap. Every number here is the sum of audited transactions.',
      isHO ? [h('div', { class: 'seg' }, h('button', { class: ledgerView === 'loc' ? 'on' : '', onclick: function () { ledgerView = 'loc'; S.rerender(); } }, 'By location'), h('button', { class: ledgerView === 'pivot' ? 'on' : '', onclick: function () { ledgerView = 'pivot'; S.rerender(); } }, 'All-India view'))] : null));
    if (ledgerView === 'pivot' && isHO) return pivot(el, st);
    var opts = (isHO ? [{ value: ALL, label: allLabel }] : []).concat(S.locOptions().filter(function (o) { return vis.indexOf(o.value) >= 0; }));
    var sel = isHO ? h('select', { class: 'input', 'aria-label': 'Location', onchange: function () { ledgerLoc = sel.value; S.rerender(); } }, opts.map(function (o) { return h('option', { value: o.value, selected: o.value === ledgerLoc }, o.label); })) : null;
    var loc = ledgerLoc, all = loc === ALL, fx = M.faultyIndex();
    var allRows = ledgerRows(loc, fx), p = sumPos(allRows);
    el.appendChild(h('div', { class: 'filters', style: 'margin-bottom:12px' }, sel, h('div', { class: 'legend' }, U.ltag('NEW'), U.ltag('REPAIRED'), U.ltag('FAULTY'), U.ltag('SCRAP'))));
    el.appendChild(h('div', { class: 'kpis', style: 'margin-bottom:16px' },
      kpiS('New', p.NEW, p.newAvl + ' available', 'new'), kpiS('Repaired', p.REPAIRED, p.repAvl + ' available', 'rep'), kpiS('Faulty', p.FAULTY, all ? 'at all locations' : 'at this location', 'flt'),
      S.isHO(loc) || all ? kpiS('Scrap', p.SCRAP, 'awaiting disposal (HO)', 'scr') : kpiS('In transit', p.transit, 'arriving here', ''),
      all ? kpiS('In transit', p.transit, 'between locations', '') : null, kpiS('Book value', U.inrShort(p.value), 'new + repaired', '')));
    var held = function (r) { return r.min || r.faulty || r.scrap || r.units || r.tin; };
    var rows = showAllSpares ? allRows : allRows.filter(held);
    var toggle = h('label', { class: 'small nowrap' }, h('input', { type: 'checkbox', checked: showAllSpares, onchange: function (e) { showAllSpares = e.target.checked; S.rerender(); } }), ' Show all ' + allRows.length + ' spares');
    var cols = [
      { label: 'Spare', value: function (r) { return r.spare.desc; }, cls: 'fit-name', hcls: 'fit-name' }, { label: 'Code', value: function (r) { return r.spare.code; }, cls: 'mono fit-code' }, { label: 'Category', value: function (r) { return r.spare.category || ''; }, wrap: true, cls: 'fit-cat', hcls: 'fit-cat' },
      { label: 'IN', key: 'tin', num: true, total: true, grp: true, title: 'Units received into ' + (all ? 'these locations' : 'this location') + ': GRN, opening stock, receipts and transfers in, repaired units, returns, + adjustments' },
      { label: 'OUT', key: 'tout', num: true, total: true, title: 'Units gone out: dispatches and transfers out, issued to engineers, write-offs, transit shortages, – adjustments' },
      { label: 'Balance', key: 'bal', num: true, total: true, title: 'IN – OUT = New + Repaired held (available, reserved, in transit, with TRCE)', render: function (r) { return r.bal === r.units ? h('strong', null, U.n(r.bal)) : h('strong', { style: 'color:var(--crit)', title: 'Does not match the stock columns (' + r.units + ') – check the audit trail' }, U.n(r.bal) + ' ≠ ' + U.n(r.units)); } },
      { label: 'Model', value: function (r) { return r.spare.model || ''; }, noShow: true },
      { label: 'New avl', key: 'NEW_AVL', num: true, total: true, grp: true, title: 'New – available' }, { label: 'New rsvd', key: 'NEW_RSV', num: true, total: true, noShow: true, title: 'New – reserved for a request' }, { label: 'New trn', key: 'NEW_TRN', num: true, total: true, title: 'New – in transit to this location' },
      { label: 'Rep avl', key: 'REP_AVL', num: true, total: true, grp: true, title: 'Repaired – available' }, { label: 'Rep rsvd', key: 'REP_RSV', num: true, total: true, noShow: true, title: 'Repaired – reserved for a request' }, { label: 'Rep trn', key: 'REP_TRN', num: true, total: true, title: 'Repaired – in transit to this location' }, { label: 'With TRCE', key: 'REP_TRCE', num: true, total: true, title: 'Repaired, still with the TRCE: not handed over to stock, or an engineer\'s own unit (direct repair) waiting to be returned' },
      { label: 'Faulty', key: 'faulty', num: true, total: true, grp: true }, { label: 'Scrap', key: 'scrap', num: true, total: true },
      { label: all ? 'Min (all)' : 'Min', key: 'min', num: true, grp: true, cls: 'fit-tail', hcls: 'fit-tail' }];
    if (all) cols.push({ label: 'Locs', key: 'held', num: true, cls: 'fit-tail', hcls: 'fit-tail', title: 'Number of locations holding this spare' });
    cols.push({ label: 'Value ₹', key: 'value', num: true, total: true, cls: 'fit-tail', hcls: 'fit-tail', title: 'Book value of New + Repaired held (full amount in Excel / CSV)', render: function (r) { return U.inrShort(r.value).replace('₹', ''); }, fmt: function (v) { return U.inrShort(v).replace('₹', ''); } });
    el.appendChild(h('div', { class: 'panel' }, U.grid({ tableClass: 'tbl-fit tbl-ledger' + (all ? ' tbl-ledger-all' : ''), title: all ? allLabel : S.locCode(loc) + ' · ' + S.locName(loc), sub: rows.length + ' spare(s)' + (showAllSpares ? '' : ' with stock') + ' · highest total first' + (isHO ? ' · Excel = workbook with a summary and one sheet per location' : ''), tools: toggle, rows: rows, pageSize: 50, totals: true,
      exportName: 'Stock ledger ' + (all ? 'All India' : S.locCode(loc)), onExcel: isHO ? function () { S.stockWorkbook(); } : null,
      onRow: function (r) { S.open.spare(r.spare.code, all ? null : loc); },
      rowClass: function (r) { return r.min && r.NEW_AVL + r.REP_AVL < r.min ? 'low' : ''; }, columns: cols })));
  };
  /* Excel workbook (HO Admin / HO TRCE): Summary of every location (zero stock too), All India per spare,
     then one sheet per location with every spare of the Spare Master. */
  S.stockWorkbook = function () {
    var fx = M.faultyIndex(), locs = S.visibleLocs(), st = S.state();
    var H = ['Spare', 'Code', 'Category', 'IN', 'OUT', 'Balance', 'Part no.', 'Model / family', 'New avl', 'New reserved', 'New transit', 'Rep avl', 'Rep reserved', 'Rep transit', 'With TRCE', 'Faulty', 'Scrap', 'Minimum', 'Below minimum', 'Total units', 'Unit price ₹', 'Value ₹'];
    function line(r, extra) { var a = [r.spare.desc, r.spare.code, r.spare.category || '', r.tin, r.tout, r.bal, r.spare.partNo || '', r.spare.model || '', r.NEW_AVL, r.NEW_RSV, r.NEW_TRN, r.REP_AVL, r.REP_RSV, r.REP_TRN, r.REP_TRCE, r.faulty, r.scrap, r.min, r.min && r.NEW_AVL + r.REP_AVL < r.min ? 'Yes' : '', r.units, r.spare.unitPrice || 0, r.value]; return extra ? a.concat(extra) : a; }
    function total(rows, lead, extraLen) {
      var t = [lead, '', '', rows.reduce(function (a, r) { return a + r.tin; }, 0), rows.reduce(function (a, r) { return a + r.tout; }, 0), rows.reduce(function (a, r) { return a + r.bal; }, 0), '', ''];
      ['NEW_AVL', 'NEW_RSV', 'NEW_TRN', 'REP_AVL', 'REP_RSV', 'REP_TRN', 'REP_TRCE', 'faulty', 'scrap'].forEach(function (k) { t.push(rows.reduce(function (a, r) { return a + r[k]; }, 0)); });
      t.push('', rows.filter(function (r) { return r.min && r.NEW_AVL + r.REP_AVL < r.min; }).length + ' spare(s)', rows.reduce(function (a, r) { return a + r.units; }, 0), '', Math.round(rows.reduce(function (a, r) { return a + r.value; }, 0)));
      for (var i = 0; i < (extraLen || 0); i++) t.push('');
      return t;
    }
    var per = {}; locs.forEach(function (l) { per[l] = ledgerRows(l, fx); });
    var sumHead = ['Location', 'Name', 'Region', 'State', 'Branch TRCE', 'IN', 'OUT', 'Balance', 'New avl', 'New reserved', 'New transit', 'Rep avl', 'Rep reserved', 'Rep transit', 'With TRCE', 'Faulty', 'Scrap', 'Total units', 'Spares held', 'Below minimum', 'Book value ₹'];
    var sumRows = locs.map(function (l) {
      var rows = per[l], b = S.isHO(l) ? {} : (S.branch(l) || {}), z = function (k) { return rows.reduce(function (a, r) { return a + r[k]; }, 0); };
      return [S.locCode(l), S.locName(l), S.isHO(l) ? 'HO' : b.region || '', S.isHO(l) ? S.hoSite(l).city : b.state || '', S.isHO(l) ? 'HO TRCE ' + S.hoSite(l).city : (b.trceAssigned || 'None – faulty goes to HO TRCE'), z('tin'), z('tout'), z('bal'), z('NEW_AVL'), z('NEW_RSV'), z('NEW_TRN'), z('REP_AVL'), z('REP_RSV'), z('REP_TRN'), z('REP_TRCE'), z('faulty'), z('scrap'), z('units'),
        rows.filter(function (r) { return r.units || r.faulty || r.scrap; }).length, rows.filter(function (r) { return r.min && r.NEW_AVL + r.REP_AVL < r.min; }).length, Math.round(z('value'))];
    });
    var tot = ['All India', '', '', '', '']; for (var c = 5; c < sumHead.length; c++) tot.push(sumRows.reduce(function (a, r) { return a + (+r[c] || 0); }, 0));
    var allRows = ledgerRows(ALL, fx, locs);
    var sheets = [{ name: 'Summary', note: 'Stock ledger – every location (zero stock included). IN – OUT = Balance = units held (a transfer between two locations is Out at one and IN at the other). Units = New + Repaired (available, reserved, in transit, with TRCE). Faulty and Scrap are counted separately.', head: sumHead, rows: sumRows.concat([tot]) },
      { name: 'All India', note: 'All India – ' + locs.filter(S.isHO).map(S.locCode).join(', ') + ' + all branches added up, every spare of the Spare Master. Minimum = sum of the minimums of these locations.', head: H.concat(['Locations holding']), rows: allRows.map(function (r) { return line(r, [r.held]); }).concat([total(allRows, 'Total', 1)]) }];
    locs.forEach(function (l) { var rows = per[l]; sheets.push({ name: S.locCode(l), note: S.locName(l) + (rows.some(function (r) { return r.units || r.faulty || r.scrap; }) ? '' : ' – no stock at this location'), head: H, rows: rows.map(function (r) { return line(r); }).concat([total(rows, 'Total')]) }); });
    U.toast('Preparing the workbook: summary + ' + locs.length + ' location sheet(s)…');
    return U.exportWorkbook('SIMS Stock ledger ' + S.todayStr(), sheets);
  };
  function kpiS(l, v, s, t) { return h('div', { class: 'kpi t-' + t }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, l), h('span', { class: 'k-val' }, typeof v === 'number' ? U.n(v) : v), h('span', { class: 'k-sub' }, s)); }
  function pivot(el, st) {
    var locs = S.visibleLocs();
    var rows = st.spares.map(function (s) { var o = { spare: s, total: 0 }; locs.forEach(function (l) { var a = S.available(l, s.code).total; o[l] = a; o.total += a; }); return o; }).filter(function (o) { return o.total || locs.some(function (l) { return S.minFor(o.spare, l); }); })
      .sort(function (a, b) { return b.total - a.total || String(a.spare.desc).localeCompare(String(b.spare.desc)); });
    var cols = [{ label: 'Spare', value: function (r) { return r.spare.desc; } }].concat(locs.map(function (l) { return { label: S.isHO(l) ? S.locCode(l) : l.split('-')[1], key: l, num: true, total: true, render: function (r) { var min = S.minFor(r.spare, l); return h('span', { style: min && r[l] < min ? 'color:var(--crit);font-weight:700' : '' }, U.n(r[l])); } }; })).concat([{ label: 'All India', key: 'total', num: true, total: true, grp: true }]);
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Available stock (new + repaired) by location', sub: 'Red = below that location’s minimum', rows: rows, columns: cols, totals: true, pageSize: 50, exportName: 'All-India available stock', onRow: function (r) { S.open.spare(r.spare.code); } })));
  }

  /* ---------------- GRN ---------------- */
  // Spares | Components – both receive new stock at HO from a supplier invoice / DC
  var grnTab = 'spares';
  function grnSeg() {
    return h('div', { class: 'seg', role: 'tablist', 'aria-label': 'What is received' },
      h('button', { class: grnTab === 'spares' ? 'on' : '', onclick: function () { grnTab = 'spares'; S.rerender(); } }, 'Spares'),
      h('button', { class: grnTab === 'components' ? 'on' : '', onclick: function () { grnTab = 'components'; S.rerender(); } }, 'Components'));
  }
  S.views.grn = function (el) {
    var st = S.state(), u = S.session.user, gl = S.actorLoc(u), isAdm = S.inwardLocs(u).length > 1, inl = S.inwardLocs(u);   // HO Admin / HO TRCE Head choose the location
    if (grnTab === 'components' && S.compGrnView) return S.compGrnView(el, grnSeg());
    el.appendChild(S.pageHead('Receive new stock (GRN)' + (isAdm ? '' : ' · ' + S.hoName(gl)), 'New spares from the factory or suppliers enter the New ledger of ' + (isAdm ? 'the HO TRCE location you choose' : S.hoName(gl)) + ' here – one at a time, or many lines at once from an Excel sheet. Components: switch to Components.',
      [grnSeg(), h('button', { class: 'btn', onclick: grnBulk }, U.icon('download'), 'Excel bulk upload'), h('button', { class: 'btn btn-primary', onclick: function () { grnDialog(); } }, U.icon('plus'), 'New GRN')]));
    var low = S.computeAlerts(isAdm ? 'HO_ALL' : gl).lowStock.filter(function (r) { return inl.indexOf(r.loc) >= 0; });
    if (low.length) el.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' }, U.grid({ title: 'Below minimum at ' + (isAdm ? 'the HO TRCE locations' : S.hoName(gl)), sub: 'Click a row to receive that spare', rows: low, search: false, onRow: function (r) { grnDialog({ spare: r.spare, qty: S.spare(r.spare).reorderQty, loc: r.loc }); }, columns: [
      { label: 'HO TRCE', value: function (r) { return S.locCode(r.loc); }, noShow: !isAdm }, { label: 'Spare', value: function (r) { return S.spareName(r.spare); } }, { label: 'Available', key: 'available', num: true }, { label: 'Minimum', key: 'min', num: true }, { label: 'Reorder qty', value: function (r) { return S.spare(r.spare).reorderQty; }, num: true }] })));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'GRN register', rows: st.grns.filter(function (g) { return inl.indexOf(g.loc || S.HO) >= 0; }).slice().reverse(), totals: true, exportName: 'GRN register', columns: [
      { label: 'GRN', key: 'id', cls: 'mono' }, { label: 'HO TRCE', value: function (g) { return S.locCode(g.loc || S.HO); } }, { label: 'Date', key: 'ts', render: function (g) { return U.dt(g.ts); } }, { label: 'Spare', value: function (g) { return S.spareName(g.spare); } },
      { label: 'Qty', key: 'qty', num: true, total: true }, { label: 'Rate ₹', key: 'unitPrice', num: true }, { label: 'Value ₹', key: 'value', num: true, total: true },
      { label: 'Supplier', key: 'vendor' }, { label: 'Invoice', value: function (g) { return g.invoiceNo + ' · ' + U.dt(g.invoiceDate); } }, { label: 'By', value: function (g) { return g.byName + (g.bulk ? ' (Excel)' : ''); } }] })));
  };
  var GRN_COLS = [
    { key: 'spare', head: 'Spare code / Part no.', req: true, pick: 'spares', pickHead: 'Spare (pick from list)', help: 'SIMS spare code (e.g. PSM-0102) or the exact OEM part number from the Spare Master.', alias: ['sparecode', 'partno', 'code'] },
    { key: 'qty', head: 'Quantity', req: true, help: 'Whole number, 1 or more.' },
    { key: 'vendor', head: 'Supplier', req: true, help: 'Supplier / factory name.' },
    { key: 'invoiceNo', head: 'Invoice / DC no.', req: true, help: 'Supplier invoice or delivery challan number.', alias: ['invoiceno', 'invoice', 'dcno'] },
    { key: 'invoiceDate', head: 'Invoice date', req: false, help: 'YYYY-MM-DD or DD-MM-YYYY. Blank = today. Not in the future.' },
    { key: 'unitPrice', head: 'Unit price', req: false, help: 'Rupees per unit. Blank = Spare Master price.', alias: ['rate', 'price'] },
    { key: 'remarks', head: 'Remarks', req: false, help: 'Optional.' },
    { key: 'loc', head: 'HO location', req: false, list: 'hoLocs', help: 'HO Admin and HO TRCE Head: HO-MUM, HO-PUN or HO-AMD (blank = HO-MUM / your own location). Other HO TRCE: leave blank – your own location.', alias: ['holocation', 'location', 'ho'] }];
  S.dlg = S.dlg || {}; S.dlg.grnBulk = function () { grnBulk(); };
  function grnBulk() {
    var ex = S.state().spares.filter(function (s) { return s.active !== false; }).slice(0, 2);
    var u = S.session.user, gl = S.actorLoc(u), many = S.inwardLocs(u).length > 1;
    U.bulkUpload({ title: 'Receive new stock – Excel bulk upload', subtitle: 'Each row becomes one GRN into the New ledger of ' + (many ? 'the HO location in the row' : S.hoName(gl)),
      intro: 'Download the template, fill one row per spare line of the supplier invoice, then choose the file. Rows are checked first; if any row is wrong nothing is posted and the row number is shown.',
      templateName: 'SIMS GRN upload template', columns: GRN_COLS, dateKeys: ['invoiceDate'],
      examples: ex.map(function (s, i) { return { loc: many ? S.locCode(S.HO_LOCS[i % S.HO_LOCS.length]) : '', spare: s.code, qty: 10 * (i + 1), vendor: 'Prostarm Manufacturing – Navi Mumbai', invoiceNo: 'INV/1234', invoiceDate: S.todayStr(), unitPrice: '', remarks: 'Example – delete this row' }; }),
      extraSheets: function () { return [{ name: 'Spare Master', widths: [62, 16, 22, 46, 34], rows: [['Spare (pick from list) ▼', 'Spare code', 'Part no.', 'Description', 'Category']].concat(S.state().spares.filter(function (s) { return s.active !== false; }).map(function (s) { return [S.spPick(s), s.code, s.partNo, s.desc, s.category || '']; })) }]; },
      summary: function (rows) { var q = rows.reduce(function (a, r) { return a + (+r.qty || 0); }, 0), inv = {}; rows.forEach(function (r) { inv[r.invoiceNo] = 1; }); return rows.length + ' line(s) · ' + q + ' unit(s) · ' + Object.keys(inv).length + ' invoice(s). Nothing is posted until you press Post GRNs.'; },
      submitLabel: 'Post GRNs', onSubmit: function (rows, fileName) { return S.act.receiveNewBulk({ rows: rows, fileName: fileName }); },
      success: function (r) { return r.count + ' GRN line(s) posted · ' + r.qty + ' unit(s) added to New stock (' + r.first + (r.count > 1 ? ' – ' + r.last : '') + ').'; } });
  }
  function grnDialog(preset) {
    var u = S.session.user, inl = S.inwardLocs(u), isAdm = inl.length > 1, gl = S.actorLoc(u);
    U.formModal({ title: 'Receive new stock at ' + (isAdm ? 'an HO TRCE location' : S.hoName(gl)), values: Object.assign({ loc: isAdm ? (inl.indexOf(gl) >= 0 ? gl : inl[0]) : gl }, preset && preset.spare ? preset : {}),
      fields: [
        { id: 'loc', label: 'HO TRCE location', type: 'select', options: S.hoOptions().filter(function (o) { return inl.indexOf(o.value) >= 0; }), required: true, placeholder: false, show: function () { return isAdm; } },
        { id: 'spare', label: 'Spare', type: 'spare', required: true, full: true, stockBox: true, loc: function (v) { return isAdm ? (v.loc || S.HO) : gl; } },
        { id: 'qty', label: 'Quantity received', type: 'number', min: 1, required: true },
        { id: 'unitPrice', label: 'Unit price ₹', type: 'number', min: 0, hint: function (v) { return v.spare ? 'Master price ' + U.inr(S.spare(v.spare).unitPrice) + ' – leave blank to use it' : ''; } },
        { id: 'vendor', label: 'Supplier', required: true, list: [{ value: 'Prostarm Manufacturing – Navi Mumbai', label: '' }, { value: 'Approved EMS vendor – Pune', label: '' }] },
        { id: 'invoiceNo', label: 'Invoice / DC no.', required: true },
        { id: 'invoiceDate', label: 'Invoice date', type: 'date', value: S.todayStr(), required: true },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: 'Add to New stock', onSubmit: function (v) { return S.act.receiveNew(isAdm ? v : Object.assign({}, v, { loc: '' })); }, success: function (r, v) { return r.id + ' posted to ' + S.hoName(isAdm ? v.loc : gl) + ' New stock.'; } });
  }

  /* ---------------- Stock count (reconciliation) ---------------- */
  var countLoc = null, extraCount = [];
  S.views.count = function (el) {
    var u = S.session.user, st = S.state(), isAdmin = u.role === 'HO_ADMIN';
    var loc = isAdmin ? (countLoc || S.HO) : S.actorLoc(u);
    var buckets = ['NEW_AVL', 'REP_AVL', 'REP_TRCE'];
    el.appendChild(S.pageHead('Stock count', 'Enter the physical count for ' + S.locName(loc) + '. Differences become reconciliation adjustments' + (isAdmin ? ' (applied immediately for HO Admin).' : ' for HO Admin to approve.') + ' Reserved and in-transit stock is not counted here.'));
    if (isAdmin) el.appendChild(h('div', { class: 'filters', style: 'margin-bottom:12px' }, h('select', { class: 'input', 'aria-label': 'Location', onchange: function (e) { countLoc = e.target.value; S.rerender(); } }, S.locOptions().map(function (o) { return h('option', { value: o.value, selected: o.value === loc }, o.label); }))));
    var inputs = [];
    var body = h('tbody');
    st.spares.forEach(function (s) {
      var r = S.stockRow(loc, s.code);
      if (!buckets.some(function (b) { return r[b]; }) && !S.minFor(s, loc) && extraCount.indexOf(s.code) < 0) return;
      buckets.forEach(function (b, i) {
        var inp = h('input', { class: 'input', type: 'number', min: 0, style: 'width:90px', 'aria-label': 'Physical count ' + s.desc + ' ' + S.BUCKETS[b].ledger });
        var varCell = h('td', { class: 'n' });
        inp.addEventListener('input', function () { var d = inp.value === '' ? '' : (+inp.value - r[b]); varCell.textContent = d === '' ? '' : (d > 0 ? '+' : '') + d; varCell.style.color = d ? 'var(--crit)' : 'var(--ok)'; });
        inputs.push({ spare: s.code, bucket: b, inp: inp });
        body.appendChild(h('tr', null, h('td', null, i === 0 ? s.desc : ''), h('td', null, U.ltag(S.BUCKETS[b].ledger), ' ', h('span', { class: 'small' }, S.BUCKETS[b].label)), h('td', { class: 'n' }, r[b]), h('td', null, inp), varCell));
      });
    });
    var remarks = h('textarea', { class: 'input', id: 'count-remarks', placeholder: 'Counted by, date, remarks' });
    var addV = {};
    var adder = U.field({ id: 'countAdd', label: 'Found a spare that is not listed? Add it to the count', type: 'spare', loc: function () { return loc; }, onPick: function (code) { if (extraCount.indexOf(code) < 0) extraCount.push(code); S.rerender(); } }, addV);
    el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Spare'), h('th', null, 'Ledger'), h('th', { class: 'n' }, 'System'), h('th', null, 'Physical'), h('th', { class: 'n' }, 'Variance'))), body)),
      h('div', { class: 'panel-b stack' }, adder, h('div', { class: 'field' }, h('label', { for: 'count-remarks' }, 'Remarks'), remarks),
        h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-primary', onclick: function () {
          var lines = inputs.filter(function (x) { return x.inp.value !== ''; }).map(function (x) { return { spare: x.spare, bucket: x.bucket, physical: x.inp.value }; });
          var r = S.run('submitReconciliation', { loc: loc, lines: lines, remarks: remarks.value }, function (res) { return res.id + ': ' + (res.variances ? res.variances + ' variance(s) ' + (isAdmin ? 'adjusted.' : 'sent to HO Admin.') : 'all counts match.'); });
          if (r) S.go('adjustments');
        } }, 'Submit count'), h('span', { class: 'small muted' }, 'Leave a line blank to skip it.')))));
    var past = st.recons.filter(function (r) { return isAdmin || r.loc === loc; }).slice().reverse();
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Previous counts', rows: past, search: false, pageSize: 10, columns: [{ label: 'Count', key: 'id', cls: 'mono' }, { label: 'Date', key: 'ts', render: function (r) { return U.dtt(r.ts); } }, { label: 'Location', value: function (r) { return S.locCode(r.loc); } }, { label: 'Lines counted', value: function (r) { return r.lines.length; }, num: true }, { label: 'Variances', key: 'variances', num: true }, { label: 'By', key: 'byName' }] })));
  };

  /* ---------------- Adjustments ---------------- */
  var aTab = 'PENDING';
  S.views.adjustments = function (el) {
    var u = S.session.user, st = S.state(), isAdmin = u.role === 'HO_ADMIN';
    el.appendChild(S.pageHead('Stock adjustments & write-offs', 'Corrections outside the normal flow. Approval matrix: stock adjustment, write-off and count variances are approved by HO Admin.', [h('button', { class: 'btn btn-primary', onclick: adjDialog }, U.icon('plus'), 'Request adjustment')]));
    var tabs = h('div', { class: 'tabs' }), holder = h('div', { class: 'panel' });
    el.appendChild(tabs); el.appendChild(holder);
    var vis = S.visibleLocs(u), mine = st.adjustments.filter(function (a) { return isAdmin || (u.role === 'HO_TRCE' ? vis.indexOf(a.loc) >= 0 : a.loc === u.branch); });
    function draw() {
      U.clear(tabs);
      Object.keys(S.ADJ_STATUS).forEach(function (k) { tabs.appendChild(h('button', { class: aTab === k ? 'on' : '', onclick: function () { aTab = k; draw(); } }, S.ADJ_STATUS[k].label + ' (' + mine.filter(function (a) { return a.status === k; }).length + ')')); });
      var cols = [{ label: 'ID', key: 'id', cls: 'mono' }, { label: 'Date', key: 'ts', render: function (a) { return U.dt(a.ts); } },
        { label: 'Type', value: function (a) { return { ADJUSTMENT: 'Adjustment', WRITE_OFF: 'Write-off', RECONCILIATION: 'Count variance', TRANSIT_SHORTAGE: 'Transit shortage' }[a.type]; } },
        { label: 'Location', value: function (a) { return S.locCode(a.loc); } }, { label: 'Spare', value: function (a) { return S.spareName(a.spare); } },
        { label: 'Ledger', render: function (a) { return h('span', null, U.ltag(S.BUCKETS[a.bucket].ledger), ' ', h('span', { class: 'small' }, S.BUCKETS[a.bucket].label)); }, value: function (a) { return S.BUCKETS[a.bucket].ledger + ' ' + S.BUCKETS[a.bucket].label; } },
        { label: 'Qty', value: function (a) { return (a.delta > 0 ? '+' : '') + a.delta; }, num: true, sortv: function (a) { return a.delta; } },
        { label: 'Value ₹', value: function (a) { return a.delta * ((S.spare(a.spare) || {}).unitPrice || 0); }, num: true },
        { label: 'Reason', key: 'reason' }, { label: 'Raised by', key: 'byName' }];
      if (aTab !== 'PENDING') cols.push({ label: 'Decided by', value: function (a) { return (a.decidedByName || '') + (a.decisionRemarks ? ' – ' + a.decisionRemarks : ''); } });
      if (aTab === 'PENDING' && isAdmin) cols.push({ label: '', nosort: true, noExport: true, render: function (a) { return h('div', { class: 'btn-row', style: 'flex-wrap:nowrap' }, h('button', { class: 'btn btn-sm btn-ok', onclick: function () { decide(a, 'APPROVE'); } }, 'Approve'), h('button', { class: 'btn btn-sm btn-danger', onclick: function () { decide(a, 'REJECT'); } }, 'Reject')); } });
      U.clear(holder).appendChild(U.grid({ rows: mine.filter(function (a) { return a.status === aTab; }).slice().reverse(), columns: cols, exportName: 'Adjustments ' + aTab, emptyTitle: 'Nothing here' }));
    }
    draw();
  };
  function decide(a, d) {
    U.formModal({ title: (d === 'APPROVE' ? 'Approve ' : 'Reject ') + a.id, subtitle: (a.delta > 0 ? '+' : '') + a.delta + ' × ' + S.spareName(a.spare) + ' at ' + S.locName(a.loc), intro: h('div', { class: 'avail-box', style: 'margin-bottom:10px' }, a.reason),
      fields: [{ id: 'remarks', label: 'Remarks', type: 'textarea', required: d !== 'APPROVE', full: true }], submitLabel: d === 'APPROVE' ? 'Approve and post' : 'Reject', danger: d !== 'APPROVE',
      onSubmit: function (v) { return S.act.decideAdjustment({ id: a.id, decision: d, remarks: v.remarks }); }, success: a.id + (d === 'APPROVE' ? ' posted to the ledger.' : ' rejected.') });
  }
  function adjDialog() {
    var u = S.session.user;
    U.formModal({ title: 'Request stock adjustment',
      fields: [
        { id: 'loc', label: 'Location', type: 'select', options: S.locOptions(), required: true, show: function () { return u.role === 'HO_ADMIN'; } },
        { id: 'type', label: 'Type', type: 'select', options: [{ value: 'ADJUSTMENT', label: 'Stock adjustment (+ or –)' }, { value: 'WRITE_OFF', label: 'Inventory write-off (–)' }], required: true },
        { id: 'spare', label: 'Spare', type: 'spare', required: true, full: true, stockBox: true, loc: function (v) { return u.role === 'HO_ADMIN' ? (v.loc || S.HO) : S.actorLoc(u); } },
        { id: 'bucket', label: 'Ledger', type: 'select', options: S.ADJUSTABLE.map(function (b) { return { value: b, label: S.LEDGER[S.BUCKETS[b].ledger] + ' – ' + S.BUCKETS[b].label }; }), required: true },
        { id: 'delta', label: 'Quantity (+ add / – reduce)', type: 'number', required: true },
        { id: 'reason', label: 'Reason', type: 'textarea', required: true, full: true }],
      submitLabel: u.role === 'HO_ADMIN' ? 'Post adjustment' : 'Send to HO Admin', onSubmit: function (v) { return S.act.requestAdjustment(v); }, success: function (r) { return r.id + (u.role === 'HO_ADMIN' ? ' posted.' : ' sent for approval.'); } });
  }

  /* ---------------- Demand forecast ---------------- */
  S.views.forecast = function (el) {
    var st = S.state(), months = M.lastMonths(7).slice(0, 6); // six complete months
    var per = {}; st.spares.forEach(function (s) { per[s.code] = months.map(function () { return 0; }); });
    st.txns.forEach(function (t) { if (t.type !== 'ISSUE') return; var k = M.monthKey(t.ts); var i = months.map(function (m) { return m.key; }).indexOf(k); if (i >= 0 && per[t.spare]) per[t.spare][i] += t.qty; });
    var rows = st.spares.map(function (s) {
      var v = per[s.code], n = v.length;
      var w = v.map(function (_, i) { return i + 1; }), ws = w.reduce(function (a, b) { return a + b; }, 0);
      var wma = v.reduce(function (a, x, i) { return a + x * w[i]; }, 0) / ws;
      var mean = v.reduce(function (a, b) { return a + b; }, 0) / n;
      var slope = (function () { var mx = (n - 1) / 2, num = 0, den = 0; v.forEach(function (y, i) { num += (i - mx) * (y - mean); den += (i - mx) * (i - mx); }); return den ? num / den : 0; })();
      var fc = Math.max(0, wma + slope * 0.5);
      var sd = Math.sqrt(v.reduce(function (a, x) { return a + (x - mean) * (x - mean); }, 0) / Math.max(1, n - 1));
      var lead = (s.leadTimeDays || 21) / 30;
      var safety = 1.65 * sd * Math.sqrt(lead);
      var have = S.visibleLocs().reduce(function (a, l) { var r = S.stockRow(l, s.code); return a + r.NEW_AVL + r.REP_AVL + r.NEW_TRN + r.REP_TRN + r.REP_TRCE; }, 0);
      var pipeline = st.faulty.filter(function (f) { return f.spare === s.code && ['RETURN_SUBMITTED', 'AWAITING_REPAIR', 'REPAIR_IN_PROGRESS', 'IN_TRANSIT_HO'].indexOf(f.status) >= 0; }).length * 0.7;
      var need = fc * (lead + 1) + safety - have - pipeline;
      var order = need > 0 ? Math.ceil(need / (s.reorderQty || 1)) * (s.reorderQty || 1) : 0;
      return { spare: s, hist: v, fc: Math.round(fc * 10) / 10, safety: Math.ceil(safety), have: have, pipeline: Math.round(pipeline), cover: fc ? Math.round(have / fc * 10) / 10 : null, order: order, trend: slope };
    });
    el.appendChild(S.pageHead('Demand forecast', 'Statistical forecast from the last six months of issues: weighted moving average plus trend, safety stock at 95% service level over the supplier lead time, and repairs in the pipeline counted at 70% yield.'));
    var cols = [{ label: 'Spare', value: function (r) { return r.spare.desc; } }].concat(months.map(function (m, i) { return { label: m.label, value: function (r) { return r.hist[i]; }, num: true, grp: i === 0 }; })).concat([
      { label: 'Trend', value: function (r) { return r.trend > 0.3 ? '▲ rising' : r.trend < -0.3 ? '▼ falling' : '– flat'; }, render: function (r) { return h('span', { style: 'color:' + (r.trend > 0.3 ? 'var(--crit)' : r.trend < -0.3 ? 'var(--ok)' : 'var(--muted)') }, r.trend > 0.3 ? '▲ rising' : r.trend < -0.3 ? '▼ falling' : '– flat'); } },
      { label: 'Next month', key: 'fc', num: true, grp: true }, { label: 'Safety', key: 'safety', num: true }, { label: 'On hand + transit', key: 'have', num: true }, { label: 'From repair', key: 'pipeline', num: true },
      { label: 'Months cover', value: function (r) { return r.cover === null ? '∞' : r.cover; }, num: true, sortv: function (r) { return r.cover === null ? 999 : r.cover; } },
      { label: 'Suggested order', key: 'order', num: true, grp: true, render: function (r) { return r.order ? h('strong', { style: 'color:var(--brand)' }, U.n(r.order)) : '–'; } }]);
    rows = rows.filter(function (r) { return r.hist.some(function (x) { return x; }) || r.have; });
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Next-month demand and replenishment', sub: rows.length + ' spares with stock or usage', rows: rows.sort(function (a, b) { return b.order - a.order || b.fc - a.fc; }), columns: cols, pageSize: 50, exportName: 'Demand forecast', onRow: function (r) { S.open.spare(r.spare.code); } })));
  };
})();
