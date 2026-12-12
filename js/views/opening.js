/* SIMS opening stock – first-time load of what HO and the branches already hold
   (New, Repaired and Faulty spares; HO component stock). HO Admin and HO TRCE only. */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h;
  function st() { return S.state(); }
  function me() { return S.session.user; }
  function gap(el) { el.appendChild(h('div', { style: 'height:16px' })); }
  function kpi(l, v, sub, t) { return h('div', { class: 'kpi t-' + (t || 'info') }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, l), h('span', { class: 'k-val' }, U.n(v)), h('span', { class: 'k-sub' }, sub || '')); }
  function saved(r) { return S.whenSaved().then(function (x) { r = r || {}; r.queued = !!x.queued; return r; }); }
  function q(r) { return r && r.queued ? ' Saved on this device – it is sent to SharePoint when the connection is back.' : ''; }
  // same file + same rows → same token, so a double click or a re-sent file cannot post twice
  function token(fileName, rows) { return S.sha256(fileName + '|' + JSON.stringify(rows)).slice(0, 40); }
  function faultyRoute(loc) { return S.isHO(loc) ? S.locCode(loc) + ' repair queue (hand over to its TRCE engineers)' : S.branchHasTrce(loc) ? 'Branch TRCE repair queue' : 'No Branch TRCE – Branch Team sends to HO TRCE'; }

  /* ---------------- Spare opening stock: Excel upload ---------------- */
  var OS_COLS = [
    { head: 'Location', key: 'loc', req: true, list: 'locations', help: 'HO-MUM (Mumbai, also "HO"), HO-PUN (Pune), HO-AMD (Ahmedabad), or the branch code / branch name exactly as on sheet Branches.', alias: ['location', 'branch', 'branchcode', 'branchname', 'site'] },
    { head: 'Spare code / part number', key: 'spare', req: true, pick: 'spares', pickHead: 'Spare (pick from list)', help: 'SIMS spare code (e.g. PSM-0001) or the exact part number (e.g. 12-007800-00) – see sheet Spare Master.', alias: ['spare', 'sparecode', 'partno', 'partnumber', 'code', 'itemcode'], width: 26 },
    { head: 'Spare description (reference only)', key: 'desc', lookup: { from: 'spare', list: 'spares' }, help: 'Not read – fills in by itself from the spare code.', alias: ['description', 'sparedescription', 'spare description'], width: 34 },
    { head: 'Stock type', key: 'ledger', req: true, list: 'stockNRF', help: 'New, Repaired or Faulty.', alias: ['ledger', 'type', 'stocktype', 'stock'] },
    { head: 'Quantity', key: 'qty', req: true, help: 'Whole number. 0 rows are skipped.', alias: ['qty', 'quantity', 'stockqty'] },
    { head: 'Faulty serial numbers', key: 'serial', help: 'Faulty only: one serial number per unit, separated by commas. Fewer serials than the quantity → the rest are saved as "Not recorded". New / Repaired: leave blank.', alias: ['serial', 'serials', 'serialno', 'serialnumber', 'serialnumbers', 'oldserial'], width: 30 },
    { head: 'Faulty condition', key: 'condition', list: 'conditions', help: 'Faulty only, optional: ' + S.FAULT_CONDITIONS.join(' / ') + ' (blank = Not tested).', alias: ['condition'], width: 26 },
    { head: 'Remarks', key: 'remarks', help: 'Optional, e.g. rack / bin or source sheet.', alias: ['remark', 'remarks', 'note'] }];
  function osExamples() {
    var sp = st().spares.filter(function (s) { return s.active !== false; }), b = st().branches.filter(function (x) { return x.active !== false; })[0];
    if (!sp.length) return [];
    var a = sp[0], c = sp[1] || sp[0];
    var my = S.locCode(S.actorLoc(S.session.user));
    return [{ loc: my, spare: a.code, desc: a.desc, ledger: 'New', qty: 10, remarks: 'Example – delete this row' },
      { loc: my, spare: c.code, desc: c.desc, ledger: 'Repaired', qty: 2, remarks: 'Example – delete this row' },
      { loc: b ? b.code : my, spare: a.code, desc: a.desc, ledger: 'Faulty', qty: 2, serial: 'SN12345, SN12346', condition: 'Not tested', remarks: 'Example – delete this row' }];
  }
  function osSheets() {
    var done = S.openingLocs();
    return [
      { name: 'Branches', rows: [['Location (use in column Location)', 'Name', 'Region', 'Branch TRCE?', 'Faulty units go to', 'Opening stock already posted?']]
        .concat(S.HO_LOCS.filter(function (l) { return S.inwardLocs(S.session.user).indexOf(l) >= 0; }).map(function (l) { return [S.locCode(l), S.hoName(l), 'HO', 'HO TRCE ' + S.hoSite(l).city, faultyRoute(l), done[l] ? 'Yes' : 'No']; }))
        .concat(st().branches.filter(function (b) { return b.active !== false; }).map(function (b) { return [b.code, b.name, b.region || '', S.branchHasTrce(b.code) ? 'Yes' : 'No', faultyRoute(b.code), done[b.code] ? 'Yes' : 'No']; })) },
      // 1.3.4: first column = the exact pick-list text, so a row can be copied into "Spare (pick from list)" on the Upload sheet
      { name: 'Spare Master', rows: [['Spare (pick from list) ▼', 'Spare code', 'Part number', 'Description', 'Category', 'Model / family']].concat(st().spares.filter(function (s) { return s.active !== false; }).map(function (s) { return [S.spPick(s), s.code, s.partNo, s.desc, s.category || '', s.model || '']; })), widths: [62, 16, 22, 46, 34, 24] },
      { name: 'Stock types', rows: [['Stock type', 'What it means'], ['New', 'Unused spare from the supplier – goes to New stock, available'], ['Repaired', 'Repaired / refurbished, tested OK – goes to Repaired stock, available'], ['Faulty', 'Not working, waiting for repair – one repair record per unit (serial numbers)'], [], ['Faulty condition'], ].concat(S.FAULT_CONDITIONS.map(function (c) { return [c]; })) }];
  }
  var OS_NOTES = ['One row per location + spare + stock type. The same spare can be on several rows (e.g. New and Faulty).',
    'Faulty at HO → HO repair queue. Faulty at a branch with a Branch TRCE → that Branch TRCE repair queue. Faulty at a branch without a Branch TRCE → Pending return: the Branch Team sends it to HO TRCE from Faulty returns.',
    'A location can get its opening stock once. To add a forgotten line later, tick "add to the opening stock already posted"; for corrections after go-live use Stock count / Adjustments.'];
  function osSummary(rows) {
    var done = S.openingLocs(), L;
    try { L = S.checkOpening(rows, true); }
    catch (e) { return h('div', { class: 'avail-box warn' }, h('strong', null, 'Fix the file first: '), e.message); }
    var locs = {}, t = { NEW: 0, REPAIRED: 0, FAULTY: 0 }, again = {}, route = { HO: 0, TRCE: 0, SEND: 0 };
    L.forEach(function (r) { if (!r.qty) return; locs[r.loc] = 1; t[r.ledger] += r.qty; if (done[r.loc]) again[r.loc] = 1; if (r.ledger === 'FAULTY') route[S.isHO(r.loc) ? 'HO' : S.branchHasTrce(r.loc) ? 'TRCE' : 'SEND'] += r.qty; });
    return h('div', { class: 'stack' },
      h('div', null, h('strong', null, Object.keys(locs).length + ' location(s) · New ' + t.NEW + ' · Repaired ' + t.REPAIRED + ' · Faulty ' + t.FAULTY + ' unit(s). '), 'Nothing is posted until you press Post opening stock.'),
      t.FAULTY ? h('div', { class: 'small' }, 'Faulty units: ' + [route.HO ? route.HO + ' to the HO repair queue' : '', route.TRCE ? route.TRCE + ' to Branch TRCE repair queues' : '', route.SEND ? route.SEND + ' at branches without Branch TRCE – to be sent to HO' : ''].filter(Boolean).join(' · ') + '.') : null,
      Object.keys(again).length ? h('div', { class: 'small', style: 'color:var(--crit)' }, 'Already has opening stock: ' + Object.keys(again).map(S.locName).join(', ') + ' – tick the box above to add to it.') : null);
  }
  S.dlg.openingUpload = function () {
    var more = h('input', { type: 'checkbox', id: 'os-more' });
    U.bulkUpload({ title: 'Opening stock – Excel bulk upload', subtitle: 'First-time stock of HO and branches: New, Repaired and Faulty spares. All rows or none.',
      intro: 'Download the template, fill one row per location + spare + stock type (sheet Branches and Spare Master list the codes), then choose the file. Every row is checked first; if one row is wrong nothing is posted and the row number is shown.',
      templateName: 'SIMS template - Opening stock', columns: OS_COLS, examples: osExamples(), extraSheets: osSheets, notes: OS_NOTES, summary: osSummary,
      extra: h('label', { class: 'small', for: 'os-more', style: 'display:flex;gap:8px;align-items:center' }, more, 'Add to the opening stock already posted for these locations (second file for the same location)'),
      submitLabel: 'Post opening stock',
      onSubmit: function (rows, fileName) { var r = S.act.openingStock({ rows: rows, fileName: fileName, addMore: more.checked, token: token(fileName, rows) }); return saved(r); },
      success: function (r) { return 'Opening stock ' + r.id + ' posted: ' + r.lines + ' line(s) at ' + r.locs + ' location(s) · New ' + r.NEW + ' · Repaired ' + r.REPAIRED + ' · Faulty ' + r.FAULTY + (r.faulty ? ' (' + r.faulty + ' repair record(s))' : '') + '.' + q(r); } });
  };

  /* ---------------- HO component opening stock: Excel upload ---------------- */
  var CO_COLS = [
    { head: 'Component code / part number / name', key: 'code', req: true, pick: 'components', pickHead: 'Component (pick from list)', help: 'Component code (CMP-…), the exact part number or the exact component name – see sheet Components Master.', alias: ['code', 'componentcode', 'component', 'partno', 'partnumber'], width: 30 },
    { head: 'Component name (reference only)', key: 'name', lookup: { from: 'code', list: 'components' }, help: 'Fills in by itself from the component code.', alias: ['name', 'componentname'], width: 30 },
    { head: 'Quantity at HO', key: 'qty', req: true, help: 'Whole number. 0 rows are skipped.', alias: ['qty', 'quantity'] },
    { head: 'Unit price ₹', key: 'unitPrice', help: 'Optional – blank uses the Components Master price.', alias: ['price', 'rate', 'unitprice'] }];
  function coSheets() { return [{ name: 'Components Master', rows: [['Component (pick from list) ▼', 'Component code', 'Component name', 'Category', 'Part number', 'UoM', 'Unit price ₹']].concat((st().componentMaster || []).filter(function (c) { return c.active !== false; }).map(function (c) { return [S.cmPick(c), c.code, c.name, c.category, c.partNo || '', c.uom, c.unitPrice]; })), widths: [52, 16, 40, 22, 22, 10, 14] }]; }
  S.dlg.compOpeningUpload = function () {
    var more = h('input', { type: 'checkbox', id: 'co-more' });
    var ex = (st().componentMaster || []).filter(function (c) { return c.active !== false; }).slice(0, 2).map(function (c, i) { return { code: c.code, name: c.name, qty: 50 * (i + 1), unitPrice: '' }; });
    U.bulkUpload({ title: 'HO component opening stock – Excel bulk upload', subtitle: 'Components already on the HO shelf at go-live. Goes to HO available component stock.',
      intro: 'Components must be in the Components Master first (Masters → Components Master → Excel bulk upload). Download the template, fill one row per component, then choose the file.',
      templateName: 'SIMS template - Component opening stock', columns: CO_COLS, examples: ex, extraSheets: coSheets,
      summary: function (rows) { var n = 0, bad = []; rows.forEach(function (r, i) { if (!S.compRef(r.code || r.name)) bad.push(i + 2); n += +r.qty || 0; }); return bad.length ? h('span', { style: 'color:var(--crit)' }, 'Not in the Components Master: row(s) ' + bad.slice(0, 15).join(', ') + (bad.length > 15 ? '…' : '') + '.') : rows.length + ' line(s) · ' + n + ' unit(s) into HO component stock.'; },
      extra: h('label', { class: 'small', for: 'co-more', style: 'display:flex;gap:8px;align-items:center' }, more, 'Add to the HO component opening stock already posted'),
      submitLabel: 'Post component opening stock',
      onSubmit: function (rows, fileName) { var r = S.act.compOpening({ rows: rows, fileName: fileName, addMore: more.checked, token: token(fileName, rows) }); return saved(r); },
      success: function (r) { return 'Component opening stock ' + r.id + ' posted: ' + r.lines + ' line(s) · ' + r.qty + ' unit(s) · ' + U.inr(r.total) + '.' + q(r); } });
  };

  /* ---------------- Page ---------------- */
  S.views['opening-stock'] = function (el) {
    var done = S.openingLocs(), tx = st().txns.filter(function (t) { return t.type === 'OPENING'; });
    var locs = S.visibleLocs(), sum = {};
    tx = tx.filter(function (t) { return locs.indexOf(t.to.loc) >= 0; });
    tx.forEach(function (t) { var l = t.to.loc, x = sum[l] = sum[l] || { NEW: 0, REPAIRED: 0, FAULTY: 0, last: '' }; x[t.to.ledger] = (x[t.to.ledger] || 0) + t.qty; if (t.ts > x.last) x.last = t.ts; });
    var tot = { NEW: 0, REPAIRED: 0, FAULTY: 0 }; Object.keys(sum).forEach(function (l) { ['NEW', 'REPAIRED', 'FAULTY'].forEach(function (k) { tot[k] += sum[l][k] || 0; }); });
    var compOpen = (st().componentInwards || []).filter(function (x) { return x.opening; });
    el.appendChild(S.pageHead('Opening stock upload', 'First-time load of the stock HO and every branch already hold at go-live – New, Repaired and Faulty spares, and HO components. One Excel file, checked row by row before anything is posted.',
      [h('button', { class: 'btn btn-primary', onclick: S.dlg.openingUpload }, U.icon('upload'), 'Upload spare opening stock'),
        S.compCentral && S.compCentral(S.session.user) ? h('button', { class: 'btn', onclick: S.dlg.compOpeningUpload }, U.icon('cpu'), 'Upload HO component opening stock (Mumbai)') : null]));
    var posted = locs.filter(function (l) { return done[l]; }).length;
    el.appendChild(h('div', { class: 'kpis' },
      kpi('Locations loaded', posted, 'of ' + locs.length + ' (HO TRCE + active branches)', posted === locs.length ? 'ok' : 'warn'),
      kpi('New units', tot.NEW, 'opening balance'), kpi('Repaired units', tot.REPAIRED, 'opening balance'),
      kpi('Faulty units', tot.FAULTY, 'repair records created', tot.FAULTY ? 'warn' : 'ok'),
      kpi('HO component lines', compOpen.reduce(function (a, x) { return a + x.lines.length; }, 0), compOpen.length ? 'posted' : 'not posted yet', compOpen.length ? 'ok' : 'warn')));
    gap(el);
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Locations', sub: 'Which locations have their opening stock in SIMS', rows: locs.map(function (l) { return { loc: l, s: sum[l] || null }; }), search: false, pageSize: 40, exportName: 'Opening stock by location', columns: [
      { label: 'Location', value: function (r) { return S.locCode(r.loc); }, cls: 'mono' }, { label: 'Name', value: function (r) { return S.locName(r.loc); } },
      { label: 'Status', value: function (r) { return r.s ? 'Posted' : 'Not posted'; }, render: function (r) { return r.s ? U.tone('ok', 'Posted') : U.tone('warn', 'Not posted'); } },
      { label: 'New', value: function (r) { return r.s ? r.s.NEW : 0; }, num: true }, { label: 'Repaired', value: function (r) { return r.s ? r.s.REPAIRED : 0; }, num: true }, { label: 'Faulty', value: function (r) { return r.s ? r.s.FAULTY : 0; }, num: true },
      { label: 'Faulty units go to', value: function (r) { return faultyRoute(r.loc); }, cls: 'small' }, { label: 'Last upload', value: function (r) { return r.s ? r.s.last : ''; }, render: function (r) { return r.s ? h('span', { class: 'nowrap' }, U.dtt(r.s.last)) : '–'; } }] })));
    gap(el);
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Opening stock entries', sub: tx.length + ' audit entr' + (tx.length === 1 ? 'y' : 'ies'), rows: tx.slice().reverse(), pageSize: 30, exportName: 'Opening stock entries', placeholder: 'Filter by location, spare, upload…', emptyTitle: 'No opening stock posted yet', onRow: function (t) { S.open.spare(t.spare, t.to.loc); }, columns: [
      { label: 'When', key: 'ts', render: function (t) { return h('span', { class: 'nowrap' }, U.dtt(t.ts)); }, exp: function (t) { return t.ts; } },
      { label: 'Location', value: function (t) { return S.locCode(t.to.loc); } }, { label: 'Spare code', key: 'spare', cls: 'mono small' }, { label: 'Spare', value: function (t) { return S.spareName(t.spare); } },
      { label: 'Stock type', value: function (t) { return S.LEDGER[t.to.ledger]; } }, { label: 'Qty', key: 'qty', num: true }, { label: 'Status', value: function (t) { return t.to.status; }, cls: 'small' },
      { label: 'Upload / reference', key: 'ref', cls: 'small' }, { label: 'Posted by', value: function (t) { return t.userName; } }, { label: 'Remarks', key: 'remarks', cls: 'small', noShow: true }] })));
    if (compOpen.length) {
      gap(el);
      var cl = []; compOpen.forEach(function (x) { x.lines.forEach(function (l) { cl.push({ id: x.id, ts: x.ts, by: x.byName, code: l.code, name: l.name, qty: l.qty, unitPrice: l.unitPrice, value: l.value }); }); });
      el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'HO component opening stock', sub: cl.length + ' line(s)', rows: cl, pageSize: 30, exportName: 'Component opening stock', onRow: function (r) { S.open.component(r.code); }, columns: [
        { label: 'Document', key: 'id', cls: 'mono nowrap' }, { label: 'When', key: 'ts', render: function (r) { return h('span', { class: 'nowrap' }, U.dtt(r.ts)); }, exp: function (r) { return r.ts; } },
        { label: 'Code', key: 'code', cls: 'mono' }, { label: 'Component', key: 'name' }, { label: 'Qty', key: 'qty', num: true }, { label: 'Unit price ₹', key: 'unitPrice', num: true }, { label: 'Value ₹', key: 'value', num: true }, { label: 'Posted by', key: 'by' }] })));
    }
    gap(el);
    el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'How it works')), h('div', { class: 'panel-b' }, h('ol', { class: 'small', style: 'margin:0;padding-left:20px' },
      h('li', null, 'Masters first: Spare Master (and Components Master for components) must hold every code in the file.'),
      h('li', null, 'Download the template from the upload window. Sheet Branches lists every location and where its faulty units go.'),
      h('li', null, 'New and Repaired go into available stock at the location. Each Faulty unit becomes a repair record with its serial number.'),
      h('li', null, 'Each location is loaded once. A second file for the same location needs the "add to the opening stock already posted" tick. After go-live correct stock with Stock count / Adjustments.'),
      h('li', null, 'Every line is an OPENING entry in the audit trail, with the file name and the person who posted it.')))));
  };
})();
