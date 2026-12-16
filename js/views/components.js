/* SIMS – Components Inventory screens
   Dashboard (role-wise), Component Inward, Transfer, Receipt, Consumption, Components Master,
   repair-bench consumption, and the component reports. Roles: HO TRCE, TRCE Engineer (Central), Branch TRCE. */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, C = window.SIMS_CONFIG, M = S.metrics;
  S.dlg = S.dlg || {}; S.open = S.open || {};
  function st() { return S.state(); }
  function me() { return S.session.user; }
  function token() { return 'T' + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36); }
  function gap(el) { el.appendChild(h('div', { style: 'height:16px' })); }
  function kpi(label, val, sub, tone, route) {
    var k = h(route ? 'a' : 'div', { class: 'kpi t-' + (tone || ''), href: route ? '#' + route : null }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, label), h('span', { class: 'k-val' }, typeof val === 'number' ? U.n(val) : val), h('span', { class: 'k-sub' }, sub || ''));
    return k;
  }
  function panel(title, sub, body, right) { return h('section', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, title), sub ? h('span', { class: 'sub' }, sub) : null, right ? h('div', { class: 'right' }, right) : null), h('div', { class: 'panel-b' }, body)); }
  function link(label, route) { return h('a', { class: 'btn btn-sm', href: '#' + route }, label); }
  // wait for the server (guarded action); offline → queued
  function saved(res) { return S.whenSaved().then(function (s) { res = res || {}; res.queued = !!s.queued; return res; }); }
  function q(res) { return res && res.queued ? ' Saved on this device – it is sent to SharePoint when the connection is back.' : ''; }
  S.compSaved = saved;

  /* ---------------- searchable component picker (shows the owner's available stock) ---------------- */
  U.compPicker = function (o) {
    // o: { value, owner, onPick(code), placeholder, onlyStock }
    var label = function (code) { var c = S.component(code); return c ? c.name + ' · ' + c.code : ''; };
    var inp = h('input', { class: 'input', type: 'text', autocomplete: 'off', placeholder: o.placeholder || 'Type name, part no., category…', value: label(o.value), role: 'combobox', 'aria-label': 'Component', 'aria-expanded': 'false' });
    var list = h('div', { class: 'sp-results', role: 'listbox', hidden: true });
    var items = [], sel = -1, watch = null;
    function draw() {
      var qy = String(inp.value === label(o.value) ? '' : inp.value).toLowerCase().split(/\s+/).filter(Boolean);
      items = (st().componentMaster || []).filter(function (c) {
        if (c.active === false) return false;
        var hay = (c.code + ' ' + c.name + ' ' + (c.partNo || '') + ' ' + (c.category || '') + ' ' + (c.manufacturer || '') + ' ' + (c.spec || '')).toLowerCase();
        for (var i = 0; i < qy.length; i++) if (hay.indexOf(qy[i]) < 0) return false;
        return !o.onlyStock || S.compRow(o.owner, c.code).AVL > 0;
      }).map(function (c) { return { c: c, av: o.owner ? S.compRow(o.owner, c.code).AVL : null }; })
        .sort(function (a, b) { return (b.av ? 1 : 0) - (a.av ? 1 : 0) || a.c.name.localeCompare(b.c.name); }).slice(0, 40);
      U.clear(list); sel = items.length ? 0 : -1;
      if (!items.length) list.appendChild(h('div', { class: 'sp-empty' }, o.onlyStock ? 'No component in your stock matches.' : 'No component matches – HO TRCE adds new ones in the Components Master.'));
      items.forEach(function (it, i) {
        list.appendChild(h('div', { class: 'sp-opt' + (i === 0 ? ' sel' : ''), role: 'option', onmousedown: function (e) { e.preventDefault(); pick(it.c.code); } },
          h('div', { class: 'sp-main' }, h('strong', null, it.c.name), h('div', { class: 'small muted' }, it.c.code + ' · ' + (it.c.category || '') + (it.c.partNo ? ' · ' + it.c.partNo : ''))),
          it.av !== null ? h('span', { class: 'sp-stock ' + (it.av ? 'ok' : 'none'), title: 'Available with ' + S.compOwnerName(o.owner) }, it.av ? it.av + ' avl' : '0') : null));
      });
      open();
    }
    /* The list floats above everything (moved to <body>, fixed position next to the input), so it is never cut off
       by the scrolling table or the dialog. It opens downwards, or upwards when there is more room above. */
    function place() {
      if (list.hidden) return;
      if (!inp.isConnected) return close();   // the line was redrawn or the dialog closed
      var r = inp.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, below = vh - r.bottom - 8, above = r.top - 8;
      var w = Math.min(Math.max(r.width, 340), vw - 16), up = below < 220 && above > below;
      list.style.width = w + 'px'; list.style.left = Math.max(8, Math.min(r.left, vw - w - 8)) + 'px';
      list.style.maxHeight = Math.max(140, Math.min(340, up ? above : below)) + 'px';
      if (up) { list.style.top = 'auto'; list.style.bottom = (vh - r.top + 4) + 'px'; } else { list.style.bottom = 'auto'; list.style.top = (r.bottom + 4) + 'px'; }
    }
    function open() {
      if (list.parentNode !== document.body) document.body.appendChild(list);
      list.hidden = false; inp.setAttribute('aria-expanded', 'true'); place();
      window.addEventListener('scroll', place, true); window.addEventListener('resize', place);
      clearInterval(watch); watch = setInterval(function () { if (!inp.isConnected) close(); }, 300);
    }
    function close() {
      list.hidden = true; inp.setAttribute('aria-expanded', 'false');
      window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); clearInterval(watch);
      if (list.parentNode) list.parentNode.removeChild(list);
    }
    function pick(code) { o.value = code; inp.value = label(code); close(); o.onPick && o.onPick(code); }
    inp.addEventListener('mousedown', function () { if (list.hidden) setTimeout(function () { inp.select(); draw(); }, 0); });
    inp.addEventListener('input', function () { draw(); });
    inp.addEventListener('keydown', function (e) {
      var opts = list.querySelectorAll('.sp-opt');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) return draw(); if (opts[sel]) opts[sel].classList.remove('sel'); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(items.length, 1); if (opts[sel]) { opts[sel].classList.add('sel'); opts[sel].scrollIntoView({ block: 'nearest' }); } }
      else if (e.key === 'Enter' && !list.hidden && items[sel]) { e.preventDefault(); pick(items[sel].c.code); }
      else if (e.key === 'Escape' && !list.hidden) { e.stopPropagation(); close(); }
    });
    inp.addEventListener('blur', function () { setTimeout(function () { close(); inp.value = label(o.value); }, 120); });
    list.classList.add('sp-float');
    return h('div', { class: 'sp-wrap' }, inp);
  };

  /* ---------------- multi-line component editor (inward, transfer, consumption) ----------------
     values[key] = [{ code, qty, unitPrice }]; opts: { owner (whose stock is shown), price, stockCol, onlyStock, max (avl check) } */
  U.compLines = function (values, key, opts) {
    opts = opts || {};
    var rows = values[key] = values[key] && values[key].length ? values[key] : [{ code: '', qty: '' }];
    var wrap = h('div', { class: 'lines-ed' });
    function avail(code) { return code && opts.owner ? S.compRow(opts.owner, code).AVL : null; }
    function used(code, upto) { return rows.reduce(function (a, r, i) { return a + (r.code === code && i !== upto ? (+r.qty || 0) : 0); }, 0); }
    var drawing = false;
    function draw() {
      if (drawing) return;
      drawing = true;
      try { doDraw(); } finally { drawing = false; }
    }
    function doDraw() {
      // a focused field inside fires blur / change while it is removed – take the focus away first, outside the redraw
      if (wrap.contains(document.activeElement)) document.activeElement.blur();   // nested draw() calls return early (drawing = true)
      U.clear(wrap);
      var head = ['Component'].concat(opts.owner ? ['Available'] : []).concat(['Qty']).concat(opts.price ? ['Unit price ₹', 'Value ₹'] : ['Cost ₹']).concat(['']);
      var tb = h('tbody');
      var total = 0, units = 0;
      rows.forEach(function (r, i) {
        var c = S.component(r.code), av = avail(r.code), price = opts.price ? (r.unitPrice === undefined || r.unitPrice === '' ? (c ? c.unitPrice : '') : r.unitPrice) : (c ? S.compUnitCost(c.code) : 0);
        if (opts.price && c && (r.unitPrice === undefined || r.unitPrice === '')) r.unitPrice = c.unitPrice || 0;
        var val = (+r.qty || 0) * (+price || 0); total += val; units += +r.qty || 0;
        var over = av !== null && (+r.qty || 0) + used(r.code, i) > av;
        var qty = h('input', { class: 'input', type: 'number', min: 1, step: 1, value: r.qty, 'aria-label': 'Quantity line ' + (i + 1), style: 'width:84px' + (over ? ';border-color:var(--crit)' : '') });
        qty.addEventListener('input', function () { r.qty = qty.value; refreshTotals(); });
        qty.addEventListener('change', function () { setTimeout(draw, 0); });
        var pr = opts.price ? h('input', { class: 'input', type: 'number', min: 0, step: '0.01', value: r.unitPrice, 'aria-label': 'Unit price line ' + (i + 1), style: 'width:100px' }) : null;
        if (pr) { pr.addEventListener('input', function () { r.unitPrice = pr.value; refreshTotals(); }); pr.addEventListener('change', function () { setTimeout(draw, 0); }); }
        tb.appendChild(h('tr', null,
          h('td', { style: 'min-width:220px;white-space:normal' }, U.compPicker({ value: r.code, owner: opts.owner, onlyStock: opts.onlyStock, onPick: function (code) { r.code = code; if (opts.price) r.unitPrice = ''; if (!r.qty) r.qty = 1; setTimeout(draw, 0); } }),
            c && c.spec ? h('div', { class: 'small muted' }, c.spec) : null, over ? h('div', { class: 'small', style: 'color:var(--crit)' }, 'More than available') : null),
          opts.owner ? h('td', { class: 'n' }, av === null ? '–' : String(av)) : null,
          h('td', null, qty, c ? h('span', { class: 'small muted' }, ' ' + (c.uom || '')) : null),
          pr ? h('td', null, pr) : null,
          h('td', { class: 'n', 'data-val': i }, val ? U.n(Math.round(val * 100) / 100) : '–'),
          h('td', null, h('button', { type: 'button', class: 'icon-btn', title: 'Remove line', 'aria-label': 'Remove line ' + (i + 1), onclick: function () { rows.splice(i, 1); if (!rows.length) rows.push({ code: '', qty: '' }); draw(); } }, U.icon('x')))));
      });
      var tf = h('tfoot', null, h('tr', null, h('td', null, rows.filter(function (r) { return r.code; }).length + ' line(s)'), opts.owner ? h('td') : null, h('td', { class: 'n', id: 'cl-units' }, U.n(units)), opts.price ? h('td') : null, h('td', { class: 'n', id: 'cl-total' }, '₹' + U.n(Math.round(total * 100) / 100)), h('td')));
      wrap.appendChild(h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, head.map(function (x, i) { return h('th', { class: x && i && x !== 'Qty' ? 'n' : '' }, x); }))), tb, tf)));
      wrap.appendChild(h('div', { class: 'btn-row', style: 'margin-top:6px' }, h('button', { type: 'button', class: 'btn btn-sm', onclick: function () { rows.push({ code: '', qty: '' }); draw(); } }, U.icon('plus'), 'Add component'),
        opts.note ? h('span', { class: 'small muted' }, opts.note) : null));
    }
    function refreshTotals() {
      var total = 0, units = 0;
      rows.forEach(function (r, i) { var c = S.component(r.code); var p = opts.price ? +r.unitPrice || 0 : (c ? S.compUnitCost(c.code) : 0); var v = (+r.qty || 0) * p; total += v; units += +r.qty || 0; var cell = wrap.querySelector('[data-val="' + i + '"]'); if (cell) cell.textContent = v ? U.n(Math.round(v * 100) / 100) : '–'; });
      var t = wrap.querySelector('#cl-total'), un = wrap.querySelector('#cl-units'); if (t) t.textContent = '₹' + U.n(Math.round(total * 100) / 100); if (un) un.textContent = U.n(units);
    }
    draw();
    return wrap;
  };
  function cleanLines(rows) { return (rows || []).filter(function (r) { return r.code && +r.qty; }).map(function (r) { return { code: r.code, qty: +r.qty, unitPrice: r.unitPrice }; }); }

  /* =====================================================================
     dialogs
     ===================================================================== */
  // HO TRCE Head / HO Admin choose the HO store (Mumbai, Pune, Ahmedabad); other HO TRCE inward at Mumbai
  function storeOptions(list) { return S.hoOptions().filter(function (o) { return list.indexOf(o.value) >= 0; }); }
  function defStore(list) { var own = S.hoLocOf(me()); return list.indexOf(own) >= 0 ? own : list[0]; }
  S.dlg.compInward = function () {
    var tk = token(), stores = S.compInwardStores(me()), many = stores.length > 1;
    U.formModal({ title: 'New component inward', subtitle: 'Into ' + (many ? 'the HO component store you choose' : 'HO component stock') + ' · received by ' + me().name, wide: true, values: { date: S.todayStr(), lines: [], store: defStore(stores) },
      intro: h('div', { class: 'small muted', style: 'margin-bottom:10px' }, 'One supplier invoice / DC, as many components as it lists. HO stock goes up as soon as it is saved; an inward number is generated.'),
      fields: [
        { id: 'store', label: 'HO TRCE location', type: 'select', placeholder: false, required: true, show: function () { return many; }, options: storeOptions(stores) },
        { id: 'date', label: 'Inward date', type: 'date', maxv: S.todayStr(), required: true },
        { id: 'supplier', label: 'Supplier name', required: true, list: function () { var m = {}; (st().componentInwards || []).forEach(function (x) { m[x.supplier] = 1; }); return Object.keys(m).sort().map(function (k) { return { value: k, label: '' }; }); } },
        { id: 'invoiceNo', label: 'Invoice / DC number', required: true },
        { id: 'attachment', label: 'Invoice attachment (optional)', type: 'file' },
        { id: 'lines', label: 'Components', type: 'custom', full: true, render: function (v) { return U.compLines(v, 'lines', { price: true }); } },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: 'Post inward',
      onSubmit: function (v) {
        var post = function (url) { return saved(S.act.compInward({ store: many ? v.store : '', date: v.date, supplier: v.supplier, invoiceNo: v.invoiceNo, lines: cleanLines(v.lines), remarks: v.remarks, attachment: url || '', attachmentName: v.attachmentName || '', token: tk })); };
        return v.attachment ? S.uploadPhoto(v.attachment, 'Inward-' + String(v.invoiceNo).replace(/[^A-Za-z0-9-]/g, '_') + '-' + Date.now() + '.' + (/^data:application\/pdf/.test(v.attachment) ? 'pdf' : 'jpg')).then(post) : post('');
      },
      success: function (r) { return r.id + ' posted · ' + r.lines + ' line(s), ' + r.qty + ' units, ' + U.inr(r.total) + ' added to HO stock.' + q(r); } });
  };
  function recipientOptions() { return S.compRecipients().map(function (x) { return { value: x.owner, label: x.name + ' · ' + (x.role === 'TRCE_ENGINEER' ? 'Central TRCE engineer' : 'Branch TRCE ' + S.locName(x.branch)) }; }); }
  S.dlg.compTransfer = function (preset) {
    var tk = token(), stores = S.compStores(me()), many = stores.length > 1;
    U.formModal({ title: 'Transfer components', subtitle: 'From HO TRCE to a Central TRCE engineer or a Branch TRCE account', wide: true, values: Object.assign({ date: S.todayStr(), dispatchDate: S.todayStr(), lines: [], from: defStore(stores) }, preset || {}),
      intro: h('div', { class: 'small muted', style: 'margin-bottom:10px' }, 'HO available stock goes down at dispatch and the quantity shows as in transit. The recipient\'s stock goes up only when they confirm receipt. Save as draft to dispatch later.'),
      fields: [
        { id: 'from', label: 'From HO store', type: 'select', placeholder: false, required: true, show: function () { return many; }, options: storeOptions(stores), dynamic: true },
        { id: 'to', label: 'Transfer to', type: 'select', required: true, options: recipientOptions(), dynamic: true },
        { id: 'who', label: 'Recipient · branch', type: 'custom', render: function (v) { var r = S.compRecipients().filter(function (x) { return x.owner === v.to; })[0]; return h('div', { class: 'small', style: 'padding-top:8px' }, r ? r.name + ' · ' + (r.branch === S.HO ? 'Head Office (Central TRCE)' : S.locName(r.branch)) + ' · their stock now: ' + S.compStockList({ owner: r.owner }).reduce(function (a, x) { return a + x.availableQty; }, 0) + ' units' : '—'); } },
        { id: 'date', label: 'Transfer date', type: 'date', maxv: S.todayStr(), required: true },
        { id: 'dispatchDate', label: 'Dispatch date', type: 'date', maxv: S.todayStr(), required: true },
        { id: 'lines', label: 'Components (HO available shown)', type: 'custom', full: true, render: function (v) { return U.compLines(v, 'lines', { owner: many ? v.from || S.HO : S.HO, onlyStock: true }); } }]
        .concat([{ id: 'courier', label: 'Courier / transporter (optional)', type: 'select', options: S.COURIERS, dynamic: true }, { id: 'courierOther', label: 'Courier / transporter name', show: function (v) { return v.courier === 'Others'; } }])
        .concat([{ id: 'docketNo', label: 'Docket number (optional)' }, { id: 'remarks', label: 'Remarks', type: 'textarea', full: true },
          { id: 'draft', label: 'Save as', type: 'select', placeholder: false, options: [{ value: '', label: 'Dispatch now' }, { value: '1', label: 'Draft – dispatch later' }] }]),
      submitLabel: 'Save transfer',
      onSubmit: function (v) { return saved(S.act.compTransfer({ from: many ? v.from : '', to: v.to, date: v.date, dispatchDate: v.dispatchDate, lines: cleanLines(v.lines), courier: v.courier, courierOther: v.courierOther, docketNo: v.docketNo, remarks: v.remarks, draft: v.draft === '1', token: tk })); },
      success: function (r) { return r.id + (r.status === 'DRAFT' ? ' saved as draft.' : ' dispatched – the recipient confirms receipt in SIMS.') + q(r); } });
  };
  /* 1.3.4 – Component transfer, Excel bulk upload: many TRCE engineers / Branch TRCE accounts in one file */
  var CT_COLS = [
    { head: 'TRCE user ID', key: 'to', req: true, pick: 'trceRecipients', pickHead: 'TRCE recipient (pick from list)', help: 'User ID of the Central TRCE engineer or Branch TRCE – see sheet TRCE recipients. A Branch TRCE with shared branch stock: the branch code.', alias: ['to', 'transferto', 'recipient', 'userid', 'trceuserid', 'trceuser', 'recipientid'], width: 18 },
    { head: 'Recipient name (reference only)', key: 'toName', lookup: { from: 'to', list: 'trceRecipients' }, help: 'Fills in by itself from the user ID.', alias: ['recipientname'], width: 28 },
    { head: 'Component code / part number / name', key: 'code', req: true, pick: 'components', pickHead: 'Component (pick from list)', help: 'Component code (CMP-…), the exact part number or the exact component name – see sheet Component stock.', alias: ['code', 'componentcode', 'component', 'partno', 'partnumber'], width: 30 },
    { head: 'Component name (reference only)', key: 'name', lookup: { from: 'code', list: 'components' }, help: 'Fills in by itself from the component code.', alias: ['name', 'componentname'], width: 30 },
    { head: 'Quantity', key: 'qty', req: true, help: 'Whole number, 1 or more. The HO store must have it available (sheet Component stock) – the whole file is checked together.', alias: ['qty', 'quantity'] },
    { head: 'From HO store', key: 'from', list: 'compStores', help: 'Only for users with more than one HO store (e.g. HO TRCE Head): HO-MUM, HO-PUN or HO-AMD. Blank = own HO store.', alias: ['from', 'fromstore', 'hostore', 'store', 'holocation'] },
    { head: 'Transfer date', key: 'date', help: 'YYYY-MM-DD or DD-MM-YYYY. Blank = today. Not in the future. Also the dispatch date.', alias: ['transferdate', 'date', 'dispatchdate'] },
    { head: 'Courier / transporter', key: 'courier', list: 'couriers', help: 'Optional. Pick, or type the transporter name (not "Others").', alias: ['courier', 'transporter'] },
    { head: 'Docket no.', key: 'docketNo', help: 'Optional. Rows with the same recipient, HO store, date, courier and docket become one transfer.', alias: ['docket', 'docketno', 'awb', 'lrno'] },
    { head: 'Save as draft', key: 'draft', list: 'yesno', help: 'Yes = draft (no stock moves; dispatch it later from Component transfer). Blank or No = dispatch now.', alias: ['draft', 'saveasdraft'] },
    { head: 'Remarks', key: 'remarks', help: 'Optional.', alias: ['remark', 'remarks'] }];
  function ctSheets() {
    var stores = S.compStores(me()), rc = S.compRecipients();
    return [{ name: 'TRCE recipients', widths: [58, 14, 30, 22, 26, 16], rows: [['TRCE recipient (pick from list) ▼', 'TRCE user ID', 'Name', 'Type', 'Location', 'Component stock now (units)']].concat(rc.map(function (x) { return [S.rcPick(x), S.compRecipientCode(x), x.name, x.role === 'TRCE_ENGINEER' ? 'Central TRCE engineer' : 'Branch TRCE', x.role === 'TRCE_ENGINEER' ? S.hoName(x.branch) : S.locName(x.branch) + ' (' + x.branch + ')', S.compStockList({ owner: x.owner }).reduce(function (a, r) { return a + r.availableQty; }, 0)]; })) },
      { name: 'Component stock', widths: [52, 12, 16, 40, 22, 10, 12], rows: [['Component (pick from list) ▼', 'HO store', 'Component code', 'Component name', 'Part number', 'UoM', 'Available']].concat([].concat.apply([], stores.map(function (o) { return (st().componentMaster || []).filter(function (c) { return c.active !== false && S.compRow(o, c.code).AVL > 0; }).map(function (c) { return [S.cmPick(c), S.locCode(o), c.code, c.name, c.partNo || '', c.uom, S.compRow(o, c.code).AVL]; }); }))) }];
  }
  S.dlg.compTransferBulk = function () {
    var tk = token(), stores = S.compStores(me()), store = defStore(stores), rc = S.compRecipients();
    var have = (st().componentMaster || []).filter(function (c) { return c.active !== false && S.compRow(store, c.code).AVL > 2; }).slice(0, 2);
    var ex = have.map(function (c, i) { var r = rc[i] || rc[0] || {}; return { to: r.owner ? S.compRecipientCode(r) : '', code: c.code, qty: i + 1, from: '', date: S.todayStr(), courier: i ? 'Hand carry' : 'Delhivery', docketNo: i ? '' : '81234567', draft: 'No', remarks: 'Example – delete this row' }; });
    U.bulkUpload({ title: 'Component transfer – Excel bulk upload', subtitle: 'From HO TRCE to many Central TRCE engineers and Branch TRCE accounts in one go',
      intro: 'Download the template, fill one row per recipient + component, then choose the file. Rows for the same recipient, HO store, date, courier and docket become one transfer. Every row and the HO available stock for the whole file are checked first; if one row is wrong nothing is transferred and the row number is shown. Each recipient confirms receipt in SIMS.',
      templateName: 'SIMS template - Component transfer to TRCE', columns: CT_COLS, examples: ex, extraSheets: ctSheets, dateKeys: ['date'],
      notes: ['COMPONENT TRANSFER – HO TRCE to TRCE users. One row per recipient + component.', 'Upload in SIMS: Component transfer → Excel bulk transfer → choose this file.', 'Who can upload: HO TRCE (own HO store; HO TRCE Head – every HO store, column From HO store).',
        'Recipients: every active Central TRCE engineer and Branch TRCE (sheet TRCE recipients). Pick in column “TRCE recipient (pick from list)” – the user ID fills in by itself.',
        'HO available stock goes down at dispatch and shows as in transit; the recipient\'s stock goes up when they confirm receipt. Save as draft = Yes moves no stock.',
        'All rows or none: if one row is wrong nothing is transferred and the row number is shown. At most 1000 rows per file. Delete the example rows before uploading.'],
      summary: function (rows) {
        var badR = [], badC = [], n = 0, g = {}, who = {};
        rows.forEach(function (r, i) { var x = S.compRecipientRef(r.to); if (!x) badR.push(i + 2); else who[x.owner] = 1; if (!S.compRef(r.code || r.name)) badC.push(i + 2); n += +r.qty || 0; g[[x ? x.owner : r.to, r.from, r.date, r.courier, r.docketNo, r.draft].join('|').toUpperCase()] = 1; });
        var rl = function (a) { return a.slice(0, 15).join(', ') + (a.length > 15 ? '…' : ''); };
        return badR.length || badC.length ? h('span', { style: 'color:var(--crit)' }, (badR.length ? 'TRCE recipient not found: row(s) ' + rl(badR) + '. ' : '') + (badC.length ? 'Not in the Components Master: row(s) ' + rl(badC) + '.' : ''))
          : rows.length + ' line(s) · ' + n + ' unit(s) · ' + Object.keys(g).length + ' transfer(s) to ' + Object.keys(who).length + ' TRCE recipient(s). Nothing moves until you press Transfer all.';
      },
      submitLabel: 'Transfer all',
      onSubmit: function (rows, fileName) { return saved(S.act.compTransfer({ rows: rows, fileName: fileName, token: tk })); },
      success: function (r) { return r.transfers + ' transfer(s) ' + r.first + (r.transfers > 1 ? ' – ' + r.last : '') + ' to ' + r.recipients + ' TRCE recipient(s) · ' + r.qty + ' unit(s)' + (r.dispatched ? ' · ' + r.dispatched + ' dispatched, ' + r.inTransit + ' unit(s) in transit' : '') + (r.drafts ? ' · ' + r.drafts + ' draft(s)' : '') + '.' + q(r); } });
  };
  S.dlg.compDispatchDraft = function (t) {
    U.formModal({ title: 'Dispatch draft ' + t.id, subtitle: t.lines.map(function (l) { return l.qty + ' × ' + l.name; }).join(', ') + ' → ' + t.toName, values: { dispatchDate: S.todayStr(), courier: t.courier, docketNo: t.docketNo },
      fields: [{ id: 'dispatchDate', label: 'Dispatch date', type: 'date', maxv: S.todayStr(), required: true }, { id: 'courier', label: 'Courier / transporter (optional)', type: 'select', options: S.COURIERS, dynamic: true }, { id: 'courierOther', label: 'Courier / transporter name', show: function (v) { return v.courier === 'Others'; } }, { id: 'docketNo', label: 'Docket number' }, { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: 'Dispatch', onSubmit: function (v) { return saved(S.act.compDispatchDraft({ id: t.id, dispatchDate: v.dispatchDate, courier: v.courier, courierOther: v.courierOther, docketNo: v.docketNo, remarks: v.remarks })); },
      success: function (r) { return t.id + ' dispatched.' + q(r); } });
  };
  S.dlg.compCancel = function (t) {
    U.formModal({ title: 'Cancel ' + t.id, subtitle: t.status === 'DRAFT' ? 'Draft – no stock has moved' : 'Nothing received yet – stock goes back to HO available', danger: true,
      fields: [{ id: 'remarks', label: 'Reason', type: 'textarea', required: true, full: true }], submitLabel: 'Cancel transfer',
      onSubmit: function (v) { return saved(S.act.compCancelTransfer({ id: t.id, remarks: v.remarks })); }, success: function (r) { return t.id + ' cancelled.' + q(r); } });
  };
  S.dlg.compReceive = function (t) {
    var tk = token(), vals = { receiptDate: S.todayStr(), closeShort: '' };
    t.lines.forEach(function (l, i) { vals['r' + i] = String(S.ctPending(t, l)); });
    U.formModal({ title: 'Receive components · ' + t.id, subtitle: 'From HO TRCE · dispatched ' + U.dt(t.dispatchDate) + (t.courier ? ' · ' + t.courier + ' ' + (t.docketNo || '') : ''), values: vals, wide: true,
      intro: h('div', { class: 'small muted', style: 'margin-bottom:10px' }, 'Count what actually arrived. Your stock goes up by the received quantity. If anything is missing, either leave it pending (still on the way) or close the transfer as short – HO TRCE is notified of the shortage.'),
      fields: t.lines.map(function (l, i) { var pend = S.ctPending(t, l); return { id: 'r' + i, label: l.name + ' – received (dispatched ' + l.qty + (l.received ? ', ' + l.received + ' already received' : '') + ', pending ' + pend + ')', type: 'number', min: 0, maxv: pend, required: true }; })
        .concat([{ id: 'receiptDate', label: 'Receipt date', type: 'date', maxv: S.todayStr(), required: true },
          { id: 'closeShort', label: 'Anything not received?', type: 'select', placeholder: false, options: [{ value: '', label: 'Rest still on the way – keep pending' }, { value: '1', label: 'Close as short – nothing more will come' }] },
          { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }]),
      submitLabel: 'Confirm receipt',
      onSubmit: function (v) { var rec = {}; t.lines.forEach(function (l, i) { rec[i] = v['r' + i]; }); return saved(S.act.compReceive({ id: t.id, receiptDate: v.receiptDate, received: rec, closeShort: v.closeShort === '1', remarks: v.remarks, token: tk })); },
      success: function (r) { return 'Receipt ' + r.id + ' confirmed · ' + r.received + ' added to your stock' + (r.short ? ' · ' + r.short + ' short reported to HO TRCE' : '') + '.' + q(r); } });
  };
  S.dlg.compResolveShort = function (a) {
    U.formModal({ title: 'Resolve shortage ' + a.id, subtitle: a.qty + ' × ' + a.name + ' short on ' + a.transferId + ' (' + a.ownerName + ')',
      fields: [{ id: 'resolution', label: 'Resolution', type: 'select', required: true, options: Object.keys(S.SHORT_RESOLUTION).map(function (k) { return { value: k, label: S.SHORT_RESOLUTION[k] }; }) }, { id: 'remarks', label: 'Remarks (courier claim, where found …)', type: 'textarea', required: true, full: true }],
      submitLabel: 'Resolve', onSubmit: function (v) { return saved(S.act.compResolveShort({ id: a.id, resolution: v.resolution, remarks: v.remarks })); }, success: function (r) { return a.id + ' resolved.' + q(r); } });
  };
  S.dlg.compReverse = function (c) {
    var left = c.qty - (c.reversedQty || 0);
    U.formModal({ title: 'Correct consumption ' + c.id, subtitle: c.qty + ' × ' + c.name + ' on ' + c.repairId + ' by ' + c.engineerName, danger: true, values: { qty: String(left) },
      intro: h('div', { class: 'info-box' }, 'Authorised correction: the quantity goes back into ' + c.engineerName + '\'s component stock. The original record stays; the reversal is added to the audit trail.'),
      fields: [{ id: 'qty', label: 'Quantity to reverse (max ' + left + ')', type: 'number', min: 1, maxv: left, required: true }, { id: 'remarks', label: 'Reason (mandatory)', type: 'textarea', required: true, full: true }],
      submitLabel: 'Reverse', onSubmit: function (v) { return saved(S.act.compReverse({ id: c.id, qty: v.qty, remarks: v.remarks })); }, success: function (r) { return 'Reversal ' + r.id + ' posted.' + q(r); } });
  };
  // Components used on a repair (faulty spare FLT-… or UPS / other job RJ-…); target = { faulty } | { job } | {} (new job)
  S.dlg.compConsume = function (target) {
    var u = me(), owner = S.compOwnerOfUser(u), tk = token(), f = target && target.faulty, j = target && target.job;
    var mine = st().faulty.filter(function (x) { return (x.status === 'AWAITING_REPAIR' || x.status === 'REPAIR_IN_PROGRESS') && (u.role === 'TRCE_ENGINEER' ? S.isHO(x.location) && x.assignedTo === u.userId : x.location === u.branch); });
    var jobs = (st().repairJobs || []).filter(function (x) { return x.owner === owner && x.status === 'IN_PROGRESS'; });
    var vals = { kind: f ? 'FAULTY' : j ? 'JOB' : (mine.length ? 'FAULTY' : 'NEW'), faultyId: f ? f.id : '', jobId: j ? j.id : '', lines: [], usedDate: S.todayStr() };
    var history = function (rid) { var l = (st().componentConsumption || []).filter(function (c) { return c.repairId === rid; }); return l.length ? h('div', { class: 'small' }, h('strong', null, 'Already used on ' + rid + ': '), l.map(function (c) { return S.compConsumedNet(c) + ' × ' + c.name; }).join(', ') + ' · ₹' + U.n(l.reduce(function (a, c) { return a + S.compConsumedNet(c) * c.unitCost; }, 0))) : h('div', { class: 'small muted' }, 'No components recorded on this repair yet.'); };
    U.formModal({ title: 'Components used in repair', subtitle: 'From your own stock · ' + S.compOwnerName(owner), wide: true, values: vals,
      intro: h('div', { class: 'small muted', style: 'margin-bottom:10px' }, 'Pick components from your stock and the quantity used. Saving deducts them from your stock at once and links them to the repair. The same component on two lines is added up.'),
      fields: [
        { id: 'kind', label: 'Repair of', type: 'select', placeholder: false, dynamic: true, show: function () { return !f && !j; }, options: [{ value: 'FAULTY', label: 'Faulty spare on my bench' }, { value: 'JOB', label: 'UPS / other unit – open job' }, { value: 'NEW', label: 'UPS / other unit – new job' }] },
        { id: 'faultyId', label: 'Faulty spare', type: 'select', required: true, dynamic: true, show: function (v) { return v.kind === 'FAULTY'; }, options: (f ? [f] : mine).map(function (x) { return { value: x.id, label: x.id + ' · ' + S.spareName(x.spare) + ' · S/N ' + (x.oldSerial || '–') + ' · ' + S.FLT_STATUS[x.status].label }; }) },
        { id: 'jobId', label: 'Repair job', type: 'select', required: true, dynamic: true, show: function (v) { return v.kind === 'JOB'; }, options: (j ? [j] : jobs).map(function (x) { return { value: x.id, label: x.id + ' · ' + x.unit + (x.serial ? ' · S/N ' + x.serial : '') }; }) },
        { id: 'unit', label: 'Unit being repaired', required: true, show: function (v) { return v.kind === 'NEW'; }, placeholder: 'e.g. UPS 10 kVA online – power board' },
        { id: 'serial', label: 'Serial number', show: function (v) { return v.kind === 'NEW'; } },
        { id: 'callNo', label: 'Ticket No / UID / Case ID / job ref.', show: function (v) { return v.kind === 'NEW'; } },
        { id: 'customer', label: 'Customer', show: function (v) { return v.kind === 'NEW'; } },
        { id: 'findings', label: 'Repair findings', type: 'textarea', full: true, show: function (v) { return v.kind === 'NEW'; } },
        { id: 'hist', type: 'custom', full: true, render: function (v) { var rid = v.kind === 'FAULTY' ? v.faultyId : v.kind === 'JOB' ? v.jobId : ''; return rid ? history(rid) : h('span'); } },
        { id: 'lines', label: 'Components used', type: 'custom', full: true, render: function (v) { var n = stockNote(owner); return h('div', { class: 'stack', style: 'gap:6px' }, n.warn ? h('div', { class: 'info-box', style: 'margin:0' }, n.text) : null, U.compLines(v, 'lines', { owner: owner, note: 'Available = your own stock.' })); } },
        { id: 'usedDate', label: 'Date used', type: 'date', required: true, hint: 'The day the components were used. Book them on the same day (TRCE performance KPI).' },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: 'Save components',
      onSubmit: function (v) {
        var p = { parts: cleanLines(v.lines), remarks: v.remarks, usedDate: v.usedDate, token: tk };
        if (v.kind === 'FAULTY') p.faultyId = v.faultyId; else if (v.kind === 'JOB') p.jobId = v.jobId; else p.job = { unit: v.unit, serial: v.serial, callNo: v.callNo, customer: v.customer, findings: v.findings };
        return saved(S.act.compConsume(p));
      },
      success: function (r) { return r.qty + ' component unit(s) (₹' + U.n(r.cost) + ') recorded on ' + r.repairId + ' and taken from your stock.' + q(r); } });
  };
  S.dlg.repairJob = function (jb) {
    U.formModal({ title: 'Update repair job ' + jb.id, subtitle: jb.unit + (jb.serial ? ' · S/N ' + jb.serial : ''), values: { status: jb.status, findings: jb.findings || '' },
      fields: [{ id: 'status', label: 'Repair status', type: 'select', placeholder: false, options: Object.keys(S.JOB_STATUS).map(function (k) { return { value: k, label: S.JOB_STATUS[k].label }; }) }, { id: 'findings', label: 'Repair findings', type: 'textarea', full: true }],
      submitLabel: 'Save', onSubmit: function (v) { return saved(S.act.updateRepairJob({ id: jb.id, status: v.status, findings: v.findings })); }, success: 'Repair job updated.' });
  };
  // repair outcome dialog: the "Components used" section (TRCE engineer / Branch TRCE)
  // shown to every Central TRCE engineer and Branch TRCE, also before any component exists (with a note what to do)
  function stockNote(owner) {
    var ms = (st().componentMaster || []).filter(function (c) { return c.active !== false; });
    if (!ms.length) return { warn: true, text: 'The Components Master is still empty – HO TRCE adds components under Masters → Components Master, inwards them and transfers them to you.' };
    var have = ms.filter(function (c) { return S.compRow(owner, c.code).AVL > 0; });
    var pend = (st().componentTransfers || []).filter(function (t) { return t.to === owner && (t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED'); }).length;
    if (!have.length) return { warn: true, text: 'You have no components in stock yet.' + (pend ? ' ' + pend + ' transfer(s) from HO TRCE are waiting – confirm them under Component receipt first.' : ' HO TRCE transfers them to you; you confirm receipt under Component receipt.') };
    return { warn: false, text: 'Pick the component and enter the quantity used. ' + have.length + ' component type(s) in your stock. Saved with the result in one step – nothing is deducted if the result is not saved.' };
  }
  S.compPartsField = function () {
    var u = me(), owner = S.compOwnerOfUser(u);
    if (!owner || owner === S.HO || ['TRCE_ENGINEER', 'BRANCH_TRCE'].indexOf(u.role) < 0) return null;
    return { id: 'parts', label: 'Components used (from your stock)', type: 'custom', full: true, render: function (v) {
      var n = stockNote(owner);
      return h('div', { class: 'stack', style: 'gap:6px' }, h('div', { class: n.warn ? 'info-box' : 'small muted', style: n.warn ? 'margin:0' : '' }, n.text),
        U.compLines(v, 'parts', { owner: owner, note: 'Add a line per component · quantity = units used.' }));
    } };
  };
  S.compCleanLines = cleanLines;

  /* ---------------- drawers ---------------- */
  S.open.component = function (code) {
    var c = S.component(code); if (!c) return;
    var u = me(), all = u.role === 'HO_TRCE' || u.role === 'HO_ADMIN', mineO = S.compOwnerOfUser(u);
    var rows = S.compStockList({ all: false }).filter(function (r) { return r.componentCode === code && (all || r.owner === mineO); });
    var acts = (u.role === 'HO_TRCE' || u.role === 'HO_ADMIN') ? [h('button', { class: 'btn', onclick: function () { dr.close(); S.dlg.compEdit(c); } }, 'Edit')] : [];
    var dr = U.drawer(c.name, c.code + (c.partNo ? ' · ' + c.partNo : ''), h('div', { class: 'stack' },
      U.kv([['Category', c.category], ['Manufacturer', c.manufacturer], ['Specification', c.spec], ['Description', c.desc], ['Unit', c.uom], ['Unit price', U.inr(c.unitPrice)], ['Last inward price', c.lastInwardPrice !== undefined ? U.inr(c.lastInwardPrice) + (c.lastInwardDate ? ' · ' + U.dt(c.lastInwardDate) : '') : ''],
        ['Minimum stock (HO)', c.minStock], ['Minimum per TRCE user', c.minStockUser || ''], ['Status', c.active === false ? U.tone('mute', 'Inactive') : U.tone('ok', 'Active')], ['Created', c.createdByName ? c.createdByName + ' · ' + U.dt(c.createdAt) : '']]),
      c.image ? h('img', { class: 'photo-prev', src: c.image, alt: c.name }) : null,
      h('h3', null, 'Where it is'), rows.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Holder', 'Available', 'In transit', 'Consumed'].map(function (x, i) { return h('th', { class: i ? 'n' : '' }, x); }))),
        h('tbody', null, rows.map(function (r) { return h('tr', null, h('td', null, r.ownerName), h('td', { class: 'n' }, r.availableQty), h('td', { class: 'n' }, r.inTransitQty), h('td', { class: 'n' }, r.consumedQty)); })))) : h('div', { class: 'muted' }, 'No stock yet.'),
      (c.priceHistory || []).length ? [h('h3', null, 'Price history'), h('ul', { class: 'timeline' }, c.priceHistory.slice().reverse().map(function (p) { return h('li', null, h('strong', null, U.inr(p.price)), p.prev !== null && p.prev !== undefined ? ' (was ' + U.inr(p.prev) + ')' : '', h('div', { class: 'when' }, U.dt(p.date) + ' · ' + (p.name || p.by) + (p.source ? ' · ' + p.source : ''))); }))] : null,
      h('h3', null, 'Change history'), U.timeline(c.history)), acts);
  };
  S.open.ctransfer = function (id) {
    var t = S.find('componentTransfers', id); if (!t) return;
    var u = me(), acts = [];
    if (u.role === 'HO_TRCE' && t.status === 'DRAFT') acts.push(h('button', { class: 'btn btn-primary', onclick: function () { dr.close(); S.dlg.compDispatchDraft(t); } }, 'Dispatch'));
    if (u.role === 'HO_TRCE' && (t.status === 'DRAFT' || (t.status === 'IN_TRANSIT' && !(t.receipts || []).length))) acts.unshift(h('button', { class: 'btn btn-ghost', onclick: function () { dr.close(); S.dlg.compCancel(t); } }, 'Cancel transfer'));
    if ((t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED') && S.compOwnerOfUser(u) === t.to) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { dr.close(); S.dlg.compReceive(t); } }, 'Confirm receipt'));
    var recs = (st().componentReceipts || []).filter(function (r) { return r.transferId === t.id; });
    var dr = U.drawer(t.id, 'HO TRCE → ' + t.toName, h('div', { class: 'stack' }, h('div', null, U.chip(S.CT_STATUS, t.status)),
      U.kv([['Transfer date', U.dt(t.date)], ['Dispatch date', t.dispatchDate ? U.dt(t.dispatchDate) : 'not dispatched'], ['Recipient', t.toName], ['Branch', S.locName(t.toBranch)], ['Courier', t.courier ? t.courier + ' ' + (t.docketNo || '') : ''], ['By', t.byName + ' · ' + U.dtt(t.ts)], ['Remarks', t.remarks], ['Cancelled', t.cancelledAt ? U.dtt(t.cancelledAt) + ' · ' + t.cancelReason : '']]),
      h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Component', 'Sent', 'Received', 'Short', 'Pending'].map(function (x, i) { return h('th', { class: i ? 'n' : '' }, x); }))),
        h('tbody', null, t.lines.map(function (l) { return h('tr', null, h('td', null, l.name, h('div', { class: 'small muted mono' }, l.code)), h('td', { class: 'n' }, l.qty), h('td', { class: 'n' }, l.received || 0), h('td', { class: 'n' }, l.short || 0), h('td', { class: 'n' }, S.ctPending(t, l))); })))),
      recs.length ? [h('h3', null, 'Receipts'), h('ul', { class: 'timeline' }, recs.map(function (r) { return h('li', null, h('strong', null, r.id + ' · ' + r.received + ' received' + (r.short ? ', ' + r.short + ' short' : '')), r.remarks ? h('div', null, r.remarks) : null, h('div', { class: 'when' }, U.dt(r.receiptDate) + ' · ' + r.byName)); }))] : null,
      h('h3', null, 'History'), U.timeline(t.history)), acts);
  };
  S.open.repairJob = function (id) {
    var j = S.find('repairJobs', id); if (!j) return;
    var u = me(), acts = [], own = S.compOwnerOfUser(u) === j.owner;
    if (own && j.status === 'IN_PROGRESS') acts.push(h('button', { class: 'btn', onclick: function () { dr.close(); S.dlg.repairJob(j); } }, 'Update status'), h('button', { class: 'btn btn-primary', onclick: function () { dr.close(); S.dlg.compConsume({ job: j }); } }, 'Add components'));
    var cons = (st().componentConsumption || []).filter(function (c) { return c.repairId === j.id; });
    var dr = U.drawer(j.id, j.unit, h('div', { class: 'stack' }, h('div', null, U.chip(S.JOB_STATUS, j.status)),
      U.kv([['Serial', j.serial], ['Call / ref.', j.callNo], ['Customer', j.customer], ['Engineer', j.byName], ['Started', U.dtt(j.startedAt)], ['Completed', j.completedAt ? U.dtt(j.completedAt) : ''], ['Findings', j.findings]]),
      h('h3', null, 'Components used'), consTable(cons), h('h3', null, 'History'), U.timeline(j.history)), acts);
  };
  function consTable(rows) {
    if (!rows.length) return h('div', { class: 'muted' }, 'None recorded.');
    var tot = rows.reduce(function (a, c) { return a + S.compConsumedNet(c) * c.unitCost; }, 0);
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Date', 'Component', 'Qty', 'Cost ₹', 'By'].map(function (x, i) { return h('th', { class: i === 2 || i === 3 ? 'n' : '' }, x); }))),
      h('tbody', null, rows.map(function (c) { return h('tr', null, h('td', null, U.dt(c.ts)), h('td', null, c.name, c.reversedQty ? h('div', { class: 'small', style: 'color:var(--crit)' }, c.reversedQty + ' reversed') : null), h('td', { class: 'n' }, S.compConsumedNet(c)), h('td', { class: 'n' }, U.n(S.compConsumedNet(c) * c.unitCost)), h('td', null, c.engineerName)); })),
      h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td'), h('td', { class: 'n' }, rows.reduce(function (a, c) { return a + S.compConsumedNet(c); }, 0)), h('td', { class: 'n' }, U.n(tot)), h('td')))));
  }
  S.compConsTable = consTable;

  /* =====================================================================
     Components Inventory dashboard (Inventory → Components Inventory)
     ===================================================================== */
  function monthsBack(n) { var out = [], d = S.clock.now(); for (var i = n - 1; i >= 0; i--) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push({ key: x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2), label: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][x.getMonth()] }); } return out; }
  function sumBy(list, keyFn, valFn) { var m = {}; list.forEach(function (x) { var k = keyFn(x); m[k] = (m[k] || 0) + valFn(x); }); return m; }
  function topBars(map, n, label, money) { var rows = Object.keys(map).map(function (k) { return { label: k.length > 26 ? k.slice(0, 25) + '…' : k, values: [Math.round(map[k])] }; }).sort(function (a, b) { return b.values[0] - a.values[0]; }).slice(0, n); return rows.length ? U.hbars({ width: 460, labelWidth: 170, rows: rows, series: [{ name: label, color: U.cssVar('--brand') }], label: label }) : h('div', { class: 'empty' }, 'No data yet.'); }
  function consMonthly(list) {
    var ms = monthsBack(6), qty = {}, cost = {};
    list.forEach(function (c) { var k = String(c.ts).slice(0, 7); qty[k] = (qty[k] || 0) + S.compConsumedNet(c); cost[k] = (cost[k] || 0) + S.compConsumedNet(c) * c.unitCost; });
    return h('div', null, U.columns({ width: 460, labels: ms.map(function (m) { return m.label; }), series: [{ name: 'Units consumed', color: U.cssVar('--c-rep'), values: ms.map(function (m) { return qty[m.key] || 0; }) }], label: 'Components consumed per month' }),
      h('div', { class: 'small muted' }, 'Cost: ' + ms.map(function (m) { return m.label + ' ₹' + U.n(Math.round(cost[m.key] || 0)); }).join(' · ')));
  }
  function transferGrid(rows, withRecv) {
    return U.grid({ rows: rows, search: rows.length > 8, pageSize: 10, onRow: function (t) { S.open.ctransfer(t.id); }, exportName: 'Component transfers', emptyTitle: 'Nothing here', columns: [
      { label: 'Transfer', key: 'id', cls: 'mono nowrap' }, { label: 'Date', key: 'date', render: function (t) { return U.dt(t.dispatchDate || t.date); } },
      { label: 'To', key: 'toName' }, { label: 'Items', value: function (t) { return t.lines.map(function (l) { return l.qty + ' × ' + l.name; }).join(', '); }, render: function (t) { return h('div', { class: 'cell-wrap' }, t.lines.map(function (l) { return l.qty + ' × ' + l.name; }).join(', ')); } },
      { label: 'Units', value: function (t) { return t.lines.reduce(function (a, l) { return a + l.qty; }, 0); }, num: true },
      { label: 'Status', value: function (t) { return S.CT_STATUS[t.status].label; }, render: function (t) { return U.chip(S.CT_STATUS, t.status); } },
      withRecv ? { label: '', nosort: true, noExport: true, render: function (t) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function (e) { e.stopPropagation(); S.dlg.compReceive(t); } }, 'Receive'); } } : null].filter(Boolean) });
  }
  function consGrid(rows, withReverse) {
    return U.grid({ rows: rows, pageSize: 12, exportName: 'Component consumption', onRow: function (c) { if (c.repairType === 'JOB') S.open.repairJob(c.repairId); else S.open.faulty(c.repairId); }, emptyTitle: 'No consumption recorded', columns: [
      { label: 'Date', key: 'ts', render: function (c) { return h('span', { class: 'nowrap' }, U.dt(c.ts)); } }, { label: 'Repair', key: 'repairId', cls: 'mono nowrap' },
      { label: 'Spare / unit', value: function (c) { return c.spareDesc; }, render: function (c) { return h('div', { class: 'cell-wrap' }, c.spareDesc, c.serial ? h('div', { class: 'small muted mono' }, 'S/N ' + c.serial) : null); } },
      { label: 'Component', key: 'name' }, { label: 'Qty', value: S.compConsumedNet, num: true }, { label: 'Cost ₹', value: function (c) { return Math.round(S.compConsumedNet(c) * c.unitCost * 100) / 100; }, num: true },
      { label: 'Engineer', key: 'engineerName' },
      withReverse ? { label: '', nosort: true, noExport: true, render: function (c) { return c.qty - (c.reversedQty || 0) > 0 ? h('button', { class: 'btn btn-sm', onclick: function (e) { e.stopPropagation(); S.dlg.compReverse(c); } }, 'Correct') : U.tone('mute', 'Reversed'); } } : null].filter(Boolean) });
  }
  S.views.components = function (el) {
    var u = me();
    if (!(st().componentMaster || []).length && u.role === 'HO_TRCE') el.appendChild(h('div', { class: 'avail-box warn', style: 'margin-bottom:12px' }, 'The Components Master is empty. Start under Masters → Components Master (one by one or Excel upload), then post the opening stock as a Component Inward.'));
    if (u.role === 'HO_TRCE' || u.role === 'HO_ADMIN') return hoCompDash(el, u);
    return holderDash(el, u);
  };
  function hoCompDash(el, u) {
    var s = st(), list = S.compStockList(), ho = list.filter(function (r) { return r.owner === S.HO; }), held = list.filter(function (r) { return r.owner !== S.HO; });
    var tr = s.componentTransfers || [], cons = s.componentConsumption || [], sum = function (l, f) { return l.reduce(function (a, x) { return a + f(x); }, 0); };
    var pend = tr.filter(function (t) { return t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED'; }), drafts = tr.filter(function (t) { return t.status === 'DRAFT'; });
    var shorts = (s.componentAdjustments || []).filter(function (a) { return a.type === 'SHORTAGE' && a.status === 'OPEN'; });
    var low = S.compHoLow();
    el.appendChild(S.pageHead('Components Inventory', 'HO component store, stock with each Central TRCE engineer and Branch TRCE, transfers and consumption in repairs.',
      u.role === 'HO_TRCE' ? [link('New inward', 'comp-inward'), h('button', { class: 'btn', onclick: function () { S.dlg.compTransferBulk(); } }, U.icon('upload'), 'Excel bulk transfer'), h('button', { class: 'btn btn-primary', onclick: function () { S.dlg.compTransfer(); } }, U.icon('truck'), 'Transfer components')] : null));
    el.appendChild(h('div', { class: 'kpis' },
      kpi('Component stock at HO', sum(ho, function (r) { return r.availableQty; }), U.inrShort(sum(ho, function (r) { return r.value; })) + ' · ' + ho.filter(function (r) { return r.availableQty; }).length + ' components', 'new', 'comp-inward'),
      kpi('Transferred', sum(tr.filter(function (t) { return t.status !== 'DRAFT' && t.status !== 'CANCELLED'; }), function (t) { return sum(t.lines, function (l) { return l.qty; }); }), tr.filter(function (t) { return t.status !== 'DRAFT' && t.status !== 'CANCELLED'; }).length + ' transfers', 'info', 'comp-transfer'),
      kpi('In transit', sum(list, function (r) { return r.inTransitQty; }), pend.length + ' pending receipt confirmation(s)', pend.length ? 'warn' : 'ok', 'comp-transfer'),
      kpi('Received by TRCE users', sum(held, function (r) { return r.receivedQty; }), shorts.length ? shorts.length + ' open shortage(s)' : 'no open shortage', shorts.length ? 'crit' : 'ok', 'comp-transfer'),
      kpi('Consumed in repairs', sum(cons, S.compConsumedNet), '₹' + U.n(Math.round(sum(cons, function (c) { return S.compConsumedNet(c) * c.unitCost; }))) + ' · ' + Object.keys(sumBy(cons, function (c) { return c.repairId; }, function () { return 1; })).length + ' repairs', 'rep', 'comp-consume'),
      kpi('Low stock components', low.length + S.compOwners().filter(function (o) { return o !== S.HO; }).reduce(function (a, o) { return a + S.compLow(o).length; }, 0), low.length + ' at HO', low.length ? 'crit' : 'ok', 'reports'),
      kpi('Inventory value', U.inrShort(sum(list, function (r) { return (r.availableQty + r.inTransitQty) * r.unitCost; })), 'HO + TRCE users, incl. in transit', '')));
    gap(el);
    compLedger(el, list);   // component stock ledger right under the KPIs (All India or one holder)
    gap(el);
    var byOwner = sumBy(held, function (r) { return r.ownerName; }, function (r) { return r.availableQty; });
    var byBranch = sumBy(held, function (r) { return S.isHO(r.branch) ? 'TRCE engineers ' + S.locCode(r.branch) : S.locName(r.branch); }, function (r) { return r.availableQty; });
    el.appendChild(h('div', { class: 'cols' }, panel('Branch-wise component stock', 'Available with TRCE users', topBars(byBranch, 12, 'Units available')), panel('Engineer-wise component stock', 'Available units per holder', topBars(byOwner, 12, 'Units available'))));
    gap(el);
    el.appendChild(h('div', { class: 'cols' }, panel('Monthly component consumption', 'Last 6 months', consMonthly(cons)), panel('Top consumed components', 'All time, net of reversals', topBars(sumBy(cons, function (c) { return c.name; }, S.compConsumedNet), 10, 'Units consumed'))));
    gap(el);
    el.appendChild(h('div', { class: 'cols' }, panel('Consumption cost by engineer', '₹, net of reversals', topBars(sumBy(cons, function (c) { return c.engineerName; }, function (c) { return S.compConsumedNet(c) * c.unitCost; }), 12, 'Cost ₹')),
      panel('Consumption cost by repair', 'Top 10 repairs by component cost', topBars(sumBy(cons, function (c) { return c.repairId + ' · ' + (c.spareDesc || '').slice(0, 14); }, function (c) { return S.compConsumedNet(c) * c.unitCost; }), 10, 'Cost ₹'))));
    gap(el);
    el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Pending transfers'), h('span', { class: 'sub' }, pend.length + ' awaiting receipt · ' + drafts.length + ' draft(s)')), transferGrid(drafts.concat(pend), false)));

  }
  /* Component stock ledger (HO Admin / HO TRCE): All India or one holder; Excel = workbook with a summary and one sheet per holder.
     Items with stock first, highest total on top. */
  var compHolder = 'ALL', compShowAll = false;
  function holderRows(owner, list) {
    var ms = st().componentMaster || [], idx = {};
    list.forEach(function (r) { if (owner === 'ALL' || r.owner === owner) { var x = idx[r.componentCode] = idx[r.componentCode] || { ho: 0, held: 0, av: 0, tr: 0, sh: 0, rc: 0, cs: 0, val: 0, holders: {} }; x.av += r.availableQty; x.tr += r.inTransitQty; x.sh += r.shortQty; x.rc += r.receivedQty; x.cs += r.consumedQty; x.val += r.value; if (r.owner === S.HO) x.ho += r.availableQty; else x.held += r.availableQty; if (r.availableQty || r.inTransitQty) x.holders[r.owner] = 1; } });
    var nUsers = S.compHolders().length - 1;
    return ms.map(function (c) {
      var x = idx[c.code] || { ho: 0, held: 0, av: 0, tr: 0, sh: 0, rc: 0, cs: 0, val: 0, holders: {} };
      var min = owner === 'ALL' ? (Number(c.minStock) || 0) + (Number(c.minStockUser) || 0) * nUsers : owner === S.HO ? Number(c.minStock) || 0 : Number(c.minStockUser) || 0;
      return { c: c, ho: x.ho, held: x.held, available: x.av, transit: x.tr, short: x.sh, received: x.rc, consumed: x.cs, total: x.av + x.tr, value: x.val, holders: Object.keys(x.holders).length, min: min,
        low: owner === 'ALL' ? !!(c.minStock && x.ho < c.minStock) : !!(min && x.av < min) };
    }).sort(byTotal);
  }
  function byTotal(a, b) { return b.total - a.total || b.available - a.available || b.consumed - a.consumed || String(a.c.name).localeCompare(String(b.c.name)); }
  S.compByTotal = byTotal;
  function compLedger(el, list) {
    var holders = S.compHolders();
    if (compHolder !== 'ALL' && holders.indexOf(compHolder) < 0) compHolder = 'ALL';
    var all = compHolder === 'ALL', rowsAll = holderRows(compHolder, list), rows = compShowAll ? rowsAll : rowsAll.filter(function (r) { return r.total || r.short || r.consumed || r.min; });
    var sel = h('select', { class: 'input', 'aria-label': 'Holder', style: 'max-width:360px', onchange: function () { compHolder = sel.value; S.rerender(); } },
      [h('option', { value: 'ALL', selected: all }, 'All India · HO + all TRCE holders')].concat(holders.map(function (o) { return h('option', { value: o, selected: o === compHolder }, S.compOwnerName(o)); })));
    var toggle = h('label', { class: 'small nowrap' }, h('input', { type: 'checkbox', checked: compShowAll, onchange: function (e) { compShowAll = e.target.checked; S.rerender(); } }), ' Show all ' + rowsAll.length + ' components');
    var cols = [{ label: 'Component', value: function (r) { return r.c.name; } }, { label: 'Code', value: function (r) { return r.c.code; }, cls: 'mono' }, { label: 'Category', value: function (r) { return r.c.category; } }];
    if (all) cols = cols.concat([{ label: 'HO available', key: 'ho', num: true, total: true, grp: true }, { label: 'With TRCE users', key: 'held', num: true, total: true }]);
    else cols.push({ label: 'Available', key: 'available', num: true, total: true, grp: true });
    cols = cols.concat([{ label: 'In transit', key: 'transit', num: true, total: true }, { label: 'Total', key: 'total', num: true, total: true }, { label: 'Short', key: 'short', num: true, total: true, noShow: !rowsAll.some(function (r) { return r.short; }) }]);
    if (!all) cols.push({ label: 'Received', key: 'received', num: true, total: true });
    cols = cols.concat([{ label: 'Consumed', key: 'consumed', num: true, total: true }]);
    if (all) cols.push({ label: 'Holders', key: 'holders', num: true });
    cols = cols.concat([{ label: all ? 'Min (HO)' : 'Min', value: function (r) { return all ? r.c.minStock || 0 : r.min; }, num: true, grp: true }, { label: 'Value ₹', key: 'value', num: true, total: true },
      { label: 'Status', value: function (r) { return r.c.active === false ? 'Inactive' : r.low ? 'Low' : 'OK'; }, render: function (r) { return r.c.active === false ? U.tone('mute', 'Inactive') : r.low ? U.tone('crit', 'Low') : U.tone('ok', 'OK'); } }]);
    el.appendChild(h('div', { class: 'filters', style: 'margin-bottom:12px' }, sel, h('span', { class: 'small muted' }, all ? 'HO + ' + (holders.length - 1) + ' holder(s) added up' : S.compOwnerType(compHolder).replace('_', ' ') + (S.compOwnerBranch(compHolder) && S.compOwnerBranch(compHolder) !== S.HO ? ' · ' + S.locName(S.compOwnerBranch(compHolder)) : ''))));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: all ? 'Component stock · All India' : 'Component stock · ' + S.compOwnerName(compHolder), sub: rows.length + ' component(s)' + (compShowAll ? '' : ' with stock or activity') + ' · highest total first · Excel = workbook with a summary and one sheet per holder',
      tools: toggle, rows: rows, pageSize: 25, totals: true, exportName: 'Component stock', onExcel: function () { S.compWorkbook(); }, onRow: function (r) { S.open.component(r.c.code); }, rowClass: function (r) { return r.low ? 'low' : ''; }, columns: cols })));
  }
  S.compWorkbook = function () {
    var list = S.compStockList({ all: true }), holders = S.compHolders();
    var H = ['Component', 'Code', 'Category', 'Part no.', 'UoM', 'Available', 'In transit', 'Total', 'Short (pending)', 'Received', 'Consumed', 'Minimum', 'Below minimum', 'Unit cost ₹', 'Value ₹'];
    function line(r) { return [r.c.name, r.c.code, r.c.category || '', r.c.partNo || '', r.c.uom || '', r.available, r.transit, r.total, r.short, r.received, r.consumed, r.min, r.low ? 'Yes' : '', S.compUnitCost(r.c.code), Math.round(r.value * 100) / 100]; }
    function tot(rows, extra) { var z = function (k) { return rows.reduce(function (a, r) { return a + r[k]; }, 0); }; var t = ['Total', '', '', '', '', z('available'), z('transit'), z('total'), z('short'), z('received'), z('consumed'), '', rows.filter(function (r) { return r.low; }).length + ' low', '', Math.round(z('value'))]; return extra ? t.concat(extra) : t; }
    var per = {}; holders.forEach(function (o) { per[o] = holderRows(o, list); });
    var sumHead = ['Holder', 'Type', 'Branch', 'Components held', 'Available', 'In transit', 'Total', 'Short (pending)', 'Received', 'Consumed', 'Below minimum', 'Value ₹'];
    var sumRows = holders.map(function (o) {
      var rows = per[o], z = function (k) { return rows.reduce(function (a, r) { return a + r[k]; }, 0); };
      return [S.compOwnerName(o), S.compOwnerType(o).replace('_', ' '), S.locName(S.compOwnerBranch(o) || S.HO), rows.filter(function (r) { return r.available; }).length, z('available'), z('transit'), z('total'), z('short'), z('received'), z('consumed'), rows.filter(function (r) { return r.low; }).length, Math.round(z('value'))];
    });
    var t = ['All India', '', '', '']; for (var c = 4; c < sumHead.length; c++) t.push(c === 10 ? '' : sumRows.reduce(function (a, r) { return a + (+r[c] || 0); }, 0));
    var allRows = holderRows('ALL', list);
    var sheets = [{ name: 'Summary', note: 'Component stock – HO and every Central TRCE engineer / Branch TRCE holder (zero stock included). Total = available + in transit.', head: sumHead, rows: sumRows.concat([t]) },
      { name: 'All India', note: 'All India – every component, HO + all holders added up, highest total first.', head: ['Component', 'Code', 'Category', 'Part no.', 'UoM', 'HO available', 'With TRCE users', 'In transit', 'Total', 'Short (pending)', 'Consumed', 'Holders', 'Min (HO)', 'Value ₹'],
        rows: allRows.map(function (r) { return [r.c.name, r.c.code, r.c.category || '', r.c.partNo || '', r.c.uom || '', r.ho, r.held, r.transit, r.total, r.short, r.consumed, r.holders, r.c.minStock || 0, Math.round(r.value * 100) / 100]; })
          .concat([['Total', '', '', '', ''].concat(['ho', 'held', 'transit', 'total', 'short', 'consumed'].map(function (k) { return allRows.reduce(function (a, r) { return a + r[k]; }, 0); })).concat(['', '', Math.round(allRows.reduce(function (a, r) { return a + r.value; }, 0))])]) }];
    holders.forEach(function (o) {
      var rows = per[o], nm = o === S.HO ? 'HO' : (S.compOwnerName(o).split(' · ')[0] + (o.indexOf('U:') === 0 ? ' ' + o.slice(2) : ''));
      sheets.push({ name: nm, note: S.compOwnerName(o) + (rows.some(function (r) { return r.total || r.consumed; }) ? '' : ' – no components yet'), head: H, rows: rows.map(line).concat([tot(rows)]) });
    });
    U.toast('Preparing the workbook: summary + ' + holders.length + ' holder sheet(s)…');
    return U.exportWorkbook('SIMS Component stock ' + S.todayStr(), sheets);
  };
  function holderDash(el, u) {
    var s = st(), o = S.compOwnerOfUser(u), mine = S.compStockList({ owner: o }).sort(function (a, b) { return (b.availableQty + b.inTransitQty) - (a.availableQty + a.inTransitQty) || b.consumedQty - a.consumedQty || String(a.name).localeCompare(String(b.name)); });
    var pend = (s.componentTransfers || []).filter(function (t) { return t.to === o && (t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED'); });
    var cons = (s.componentConsumption || []).filter(function (c) { return c.owner === o; }).slice().reverse();
    var low = S.compLow(o), sum = function (l, f) { return l.reduce(function (a, x) { return a + f(x); }, 0); };
    el.appendChild(S.pageHead('My components', S.compOwnerName(o) + '. Components HO TRCE sent you, what you used in repairs, and what is left.',
      [h('button', { class: 'btn btn-primary', onclick: function () { S.dlg.compConsume(); } }, U.icon('wrench'), 'Record components used')]));
    el.appendChild(h('div', { class: 'kpis' },
      kpi('My component stock', sum(mine, function (r) { return r.availableQty; }), U.inrShort(sum(mine, function (r) { return r.value; })) + ' · ' + mine.filter(function (r) { return r.availableQty; }).length + ' components', 'new'),
      kpi(u.role === 'TRCE_ENGINEER' ? 'Received from HO' : 'Components received', sum(mine, function (r) { return r.receivedQty; }), 'confirmed receipts', 'info', 'comp-receive'),
      kpi('Components consumed', sum(cons, S.compConsumedNet), '₹' + U.n(Math.round(sum(cons, function (c) { return S.compConsumedNet(c) * c.unitCost; }))) + ' · ' + Object.keys(sumBy(cons, function (c) { return c.repairId; }, function () { return 1; })).length + ' repairs', 'rep', 'comp-consume'),
      kpi('Pending receipts', pend.length, sum(pend, function (t) { return sum(t.lines, function (l) { return S.ctPending(t, l); }); }) + ' units on the way', pend.length ? 'warn' : 'ok', 'comp-receive'),
      kpi('Low stock components', low.length, low.length ? low.map(function (x) { return x.name; }).slice(0, 2).join(', ') : 'all above minimum', low.length ? 'crit' : 'ok')));
    gap(el);
    if (pend.length) { el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Pending receipts'), h('span', { class: 'sub' }, 'Confirm what arrived')), transferGrid(pend, true))); gap(el); }
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'My component stock', rows: mine, pageSize: 15, totals: true, exportName: 'My component stock', onRow: function (r) { S.open.component(r.componentCode); }, rowClass: function (r) { return r.min && r.availableQty < r.min ? 'low' : ''; }, emptyTitle: 'No components yet', empty: 'HO TRCE transfers components to you; confirm receipt to add them here.', columns: [
      { label: 'Component', key: 'name' }, { label: 'Code', key: 'componentCode', cls: 'mono' }, { label: 'Category', key: 'category' }, { label: 'Available', key: 'availableQty', num: true, total: true, grp: true },
      { label: 'In transit to me', key: 'inTransitQty', num: true, total: true }, { label: 'Received', key: 'receivedQty', num: true, total: true }, { label: 'Consumed', key: 'consumedQty', num: true, total: true }, { label: 'Value ₹', key: 'value', num: true, total: true }] })));
    gap(el);
    el.appendChild(h('div', { class: 'cols' },
      panel(u.role === 'TRCE_ENGINEER' ? 'Components used against repairs' : 'Recent consumption history', 'By repair, cost ₹', topBars(sumBy(cons, function (c) { return c.repairId; }, function (c) { return S.compConsumedNet(c) * c.unitCost; }), 10, 'Cost ₹')),
      panel('Monthly consumption', 'Last 6 months', consMonthly(cons))));
    gap(el);
    el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, u.role === 'TRCE_ENGINEER' ? 'Recent repair consumption' : 'Recent consumption history')), consGrid(cons.slice(0, 60), false)));
  }

  /* ---------------- Component Inward (HO TRCE) ---------------- */
  S.views['comp-inward'] = function (el) {
    var rows = (st().componentInwards || []).slice().reverse();
    el.appendChild(S.pageHead('Component inward', 'New components received at HO from suppliers. Every inward increases HO component stock and is kept with its invoice / DC. Also under Receive new (GRN) → Components.', [h('button', { class: 'btn', onclick: S.dlg.compGrnBulk }, U.icon('download'), 'Excel bulk upload'), h('button', { class: 'btn btn-primary', onclick: function () { S.dlg.compInward(); } }, U.icon('plus'), 'New inward')]));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Inward register', rows: rows, exportName: 'Component inward register', totals: true, onRow: function (x) { inwardDrawer(x); }, emptyTitle: 'No inward yet', empty: 'Post the opening stock and every supplier delivery here.', columns: [
      { label: 'Inward', key: 'id', cls: 'mono nowrap' }, { label: 'Date', key: 'date', render: function (x) { return U.dt(x.date); } }, { label: 'Supplier', key: 'supplier' }, { label: 'Invoice / DC', key: 'invoiceNo' },
      { label: 'Items', value: function (x) { return x.lines.map(function (l) { return l.qty + ' × ' + l.name; }).join(', '); }, render: function (x) { return h('div', { class: 'cell-wrap' }, x.lines.map(function (l) { return l.qty + ' × ' + l.name; }).join(', ')); } },
      { label: 'Units', value: function (x) { return x.lines.reduce(function (a, l) { return a + l.qty; }, 0); }, num: true, total: true }, { label: 'Value ₹', key: 'total', num: true, total: true }, { label: 'Received by', key: 'byName' }] })));
  };
  /* ---------------- Receive new (GRN) → Components: component GRN, single or Excel (HO TRCE, HO Admin) ---------------- */
  var CG_COLS = [
    { head: 'Component code / part number / name', key: 'code', req: true, pick: 'components', pickHead: 'Component (pick from list)', help: 'Component code (CMP-…), the exact part number or the exact component name – see sheet Components Master.', alias: ['code', 'componentcode', 'component', 'partno', 'partnumber'], width: 30 },
    { head: 'Component name (reference only)', key: 'name', lookup: { from: 'code', list: 'components' }, help: 'Fills in by itself from the component code.', alias: ['name', 'componentname'], width: 30 },
    { head: 'Quantity', key: 'qty', req: true, help: 'Whole number, 1 or more.', alias: ['qty', 'quantity'] },
    { head: 'Unit price ₹', key: 'unitPrice', help: 'Blank = Components Master price.', alias: ['price', 'rate', 'unitprice'] },
    { head: 'Supplier', key: 'supplier', req: true, help: 'Supplier / vendor name.', alias: ['vendor', 'supplier'] },
    { head: 'Invoice / DC no.', key: 'invoiceNo', req: true, help: 'Rows with the same supplier + invoice + date become one inward document.', alias: ['invoiceno', 'invoice', 'dcno'] },
    { head: 'Invoice date', key: 'date', help: 'YYYY-MM-DD or DD-MM-YYYY. Blank = today. Not in the future.', alias: ['invoicedate', 'date'] },
    { head: 'Remarks', key: 'remarks', help: 'Optional.', alias: ['remark', 'remarks'] },
    { head: 'HO location', key: 'store', list: 'hoLocs', help: 'HO TRCE Head / HO Admin: HO-MUM, HO-PUN or HO-AMD. Blank = HO-MUM (Mumbai, central). Other HO TRCE: leave blank.', alias: ['holocation', 'location', 'store'] }];
  function cgSheets() { return [{ name: 'Components Master', rows: [['Component (pick from list) ▼', 'Component code', 'Component name', 'Category', 'Part number', 'UoM', 'Unit price ₹']].concat((st().componentMaster || []).filter(function (c) { return c.active !== false; }).map(function (c) { return [S.cmPick(c), c.code, c.name, c.category, c.partNo || '', c.uom, c.unitPrice]; })), widths: [52, 16, 40, 22, 22, 10, 14] }]; }
  S.dlg.compGrnBulk = function () {
    var tk = token();
    var ex = (st().componentMaster || []).filter(function (c) { return c.active !== false; }).slice(0, 2).map(function (c, i) { return { code: c.code, name: c.name, qty: 50 * (i + 1), unitPrice: '', supplier: 'Om Electronics', invoiceNo: 'INV/1234', date: S.todayStr(), remarks: 'Example – delete this row' }; });
    U.bulkUpload({ title: 'Component GRN – Excel bulk upload', subtitle: 'New components received at HO. Rows of one supplier invoice / DC become one inward document.',
      intro: 'Download the template, fill one row per component line of the supplier invoice (several invoices in one file are fine), then choose the file. Every row is checked first; if one row is wrong nothing is posted and the row number is shown.',
      templateName: 'SIMS template - Component GRN', columns: CG_COLS, examples: ex, extraSheets: cgSheets, dateKeys: ['date'],
      summary: function (rows) {
        var bad = [], n = 0, inv = {};
        rows.forEach(function (r, i) { if (!S.compRef(r.code || r.name)) bad.push(i + 2); n += +r.qty || 0; inv[String(r.supplier || '').toUpperCase() + '|' + String(r.invoiceNo || '').toUpperCase() + '|' + (r.date || '')] = 1; });
        return bad.length ? h('span', { style: 'color:var(--crit)' }, 'Not in the Components Master: row(s) ' + bad.slice(0, 15).join(', ') + (bad.length > 15 ? '…' : '') + '. Add them under Masters → Components Master first.')
          : rows.length + ' line(s) · ' + n + ' unit(s) · ' + Object.keys(inv).length + ' invoice(s) into HO component stock. Nothing is posted until you press Post component GRN.';
      },
      submitLabel: 'Post component GRN',
      onSubmit: function (rows, fileName) { return saved(S.act.compInwardBulk({ rows: rows, fileName: fileName, token: tk })); },
      success: function (r) { return r.docs + ' inward document(s) ' + r.first + (r.docs > 1 ? ' – ' + r.last : '') + ' posted · ' + r.lines + ' line(s), ' + r.qty + ' unit(s), ' + U.inr(r.total) + ' added to HO component stock.' + q(r); } });
  };
  S.compGrnView = function (el, seg) {
    var docs = (st().componentInwards || []).slice().reverse(), rows = [];
    docs.forEach(function (x) { x.lines.forEach(function (l) { rows.push({ doc: x, code: l.code, name: l.name, qty: l.qty, unitPrice: l.unitPrice, value: l.value }); }); });
    el.appendChild(S.pageHead('Receive new stock (GRN)', 'New components from suppliers enter HO component stock here – one invoice at a time, or many lines at once from an Excel sheet. HO TRCE then transfers them to TRCE engineers.',
      [seg, h('button', { class: 'btn', onclick: S.dlg.compGrnBulk }, U.icon('download'), 'Excel bulk upload'), h('button', { class: 'btn btn-primary', onclick: function () { S.dlg.compInward(); } }, U.icon('plus'), 'New component GRN')]));
    if (!(st().componentMaster || []).length) el.appendChild(h('div', { class: 'avail-box warn', style: 'margin-bottom:12px' }, 'The Components Master is empty – add components under Masters → Components Master (Excel bulk upload) first.'));
    var low = S.compHoLow();
    if (low.length) el.appendChild(h('div', { class: 'panel', style: 'margin-bottom:16px' }, U.grid({ title: 'Components below minimum at HO', sub: low.length + ' component(s)', rows: low, search: false, pageSize: 10, exportName: 'Components below minimum at HO', onRow: function (r) { S.open.component(r.componentCode); }, columns: [
      { label: 'Component', key: 'name' }, { label: 'Code', key: 'componentCode', cls: 'mono' }, { label: 'Available', key: 'availableQty', num: true }, { label: 'Minimum', key: 'min', num: true }] })));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Component GRN register', sub: docs.length + ' inward document(s)', rows: rows, totals: true, pageSize: 30, exportName: 'Component GRN register', onRow: function (r) { inwardDrawer(r.doc); },
      emptyTitle: 'No component GRN yet', empty: 'Post every supplier delivery of components here.', columns: [
        { label: 'GRN', value: function (r) { return r.doc.id; }, cls: 'mono nowrap' }, { label: 'HO TRCE', value: function (r) { return S.locCode(r.doc.store || S.HO); }, noShow: !S.HO_LOCS.some(function (l) { return l !== S.HO && S.compOwners().indexOf(l) >= 0; }) }, { label: 'Date', value: function (r) { return r.doc.date; }, render: function (r) { return U.dt(r.doc.date); } },
        { label: 'Component', key: 'name' }, { label: 'Code', key: 'code', cls: 'mono small' }, { label: 'Qty', key: 'qty', num: true, total: true }, { label: 'Rate ₹', key: 'unitPrice', num: true }, { label: 'Value ₹', key: 'value', num: true, total: true },
        { label: 'Supplier', value: function (r) { return r.doc.supplier; } }, { label: 'Invoice', value: function (r) { return r.doc.invoiceNo; } },
        { label: 'By', value: function (r) { return r.doc.byName + (r.doc.bulk ? ' (Excel)' : r.doc.opening ? ' (opening)' : ''); } }] })));
  };
  function inwardDrawer(x) {
    U.drawer(x.id, x.supplier + ' · ' + x.invoiceNo, h('div', { class: 'stack' },
      U.kv([['Inward date', U.dt(x.date)], ['Supplier', x.supplier], ['Invoice / DC', x.invoiceNo], ['Received by', x.byName + ' · ' + U.dtt(x.ts)], ['Remarks', x.remarks], ['Invoice', x.attachment ? h('a', { href: x.attachment, target: '_blank', download: x.attachmentName || x.id }, x.attachmentName || 'Open attachment') : '']]),
      h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Component', 'Qty', 'Unit price ₹', 'Value ₹'].map(function (t, i) { return h('th', { class: i ? 'n' : '' }, t); }))),
        h('tbody', null, x.lines.map(function (l) { return h('tr', null, h('td', null, l.name, h('div', { class: 'small muted mono' }, l.code)), h('td', { class: 'n' }, l.qty), h('td', { class: 'n' }, U.n(l.unitPrice)), h('td', { class: 'n' }, U.n(l.value))); })),
        h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', { class: 'n' }, x.lines.reduce(function (a, l) { return a + l.qty; }, 0)), h('td'), h('td', { class: 'n' }, U.n(x.total))))))));
  }

  /* ---------------- Transfer components (HO TRCE) ---------------- */
  var ctTab = 'pending';
  S.views['comp-transfer'] = function (el) {
    var s = st(), all = (s.componentTransfers || []).slice().reverse(), adj = (s.componentAdjustments || []).filter(function (a) { return a.type === 'SHORTAGE'; }).slice().reverse();
    var T = { pending: ['Pending', function (t) { return ['DRAFT', 'IN_TRANSIT', 'PARTIALLY_RECEIVED'].indexOf(t.status) >= 0; }], done: ['Received / closed', function (t) { return ['RECEIVED', 'SHORT_RECEIVED', 'CANCELLED'].indexOf(t.status) >= 0; }], all: ['All transfers', function () { return true; }] };
    el.appendChild(S.pageHead('Transfer components', 'From HO to individual Central TRCE engineers and Branch TRCE accounts. Stock is credited to the recipient only when they confirm receipt.',
      [h('button', { class: 'btn', id: 'ct-bulk', onclick: function () { S.dlg.compTransferBulk(); } }, U.icon('upload'), 'Excel bulk transfer'), h('button', { class: 'btn btn-primary', onclick: function () { S.dlg.compTransfer(); } }, U.icon('truck'), 'New transfer')]));
    var open = adj.filter(function (a) { return a.status === 'OPEN'; });
    if (open.length) el.appendChild(h('div', { class: 'avail-box warn', style: 'margin-bottom:12px' }, h('strong', null, open.length + ' shortage(s) to resolve. '), 'Short quantities stay on HO\'s books until you resolve them (found, returned to HO, or written off).'));
    var tabs = h('div', { class: 'tabs' }), holder = h('div', { class: 'panel' });
    el.appendChild(tabs); el.appendChild(holder);
    function draw() {
      U.clear(tabs);
      Object.keys(T).forEach(function (k) { tabs.appendChild(h('button', { class: ctTab === k ? 'on' : '', onclick: function () { ctTab = k; draw(); } }, T[k][0] + ' (' + all.filter(T[k][1]).length + ')')); });
      tabs.appendChild(h('button', { class: ctTab === 'short' ? 'on' : '', onclick: function () { ctTab = 'short'; draw(); } }, 'Shortages (' + open.length + ' open)'));
      U.clear(holder);
      if (ctTab === 'short') holder.appendChild(U.grid({ rows: adj, exportName: 'Component shortages', emptyTitle: 'No shortages', columns: [
        { label: 'Shortage', key: 'id', cls: 'mono nowrap' }, { label: 'Date', key: 'ts', render: function (a) { return U.dt(a.ts); } }, { label: 'Transfer', key: 'transferId', cls: 'mono' }, { label: 'Recipient', key: 'ownerName' },
        { label: 'Component', key: 'name' }, { label: 'Qty', key: 'qty', num: true }, { label: 'Value ₹', key: 'value', num: true },
        { label: 'Status', value: function (a) { return a.status === 'OPEN' ? 'Open' : S.SHORT_RESOLUTION[a.resolution]; }, render: function (a) { return a.status === 'OPEN' ? U.tone('crit', 'Open') : U.tone('ok', S.SHORT_RESOLUTION[a.resolution]); } },
        { label: '', nosort: true, noExport: true, render: function (a) { return a.status === 'OPEN' ? h('button', { class: 'btn btn-sm btn-primary', onclick: function () { S.dlg.compResolveShort(a); } }, 'Resolve') : ''; } }] }));
      else holder.appendChild(transferGrid(all.filter(T[ctTab][1]), false));
    }
    draw();
  };

  /* ---------------- Receive components (TRCE users) ---------------- */
  S.views['comp-receive'] = function (el) {
    var u = me(), o = S.compOwnerOfUser(u), s = st();
    var pend = (s.componentTransfers || []).filter(function (t) { return t.to === o && (t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED'); });
    var recs = (s.componentReceipts || []).filter(function (r) { return r.owner === o; }).slice().reverse();
    el.appendChild(S.pageHead('Receive components', 'Transfers HO TRCE has dispatched to you. Confirm the quantity that actually arrived – only then is it added to your stock.'));
    el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Pending receipts'), h('span', { class: 'sub' }, pend.length + ' transfer(s)')), transferGrid(pend, true)));
    gap(el);
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'My receipts', rows: recs, pageSize: 15, exportName: 'My component receipts', onRow: function (r) { S.open.ctransfer(r.transferId); }, emptyTitle: 'No receipts yet', columns: [
      { label: 'Receipt', key: 'id', cls: 'mono nowrap' }, { label: 'Date', key: 'receiptDate', render: function (r) { return U.dt(r.receiptDate); } }, { label: 'Transfer', key: 'transferId', cls: 'mono' },
      { label: 'Items', value: function (r) { return r.lines.filter(function (l) { return l.received || l.short; }).map(function (l) { return l.received + ' × ' + l.name + (l.short ? ' (' + l.short + ' short)' : ''); }).join(', '); }, render: function (r) { return h('div', { class: 'cell-wrap' }, r.lines.filter(function (l) { return l.received || l.short; }).map(function (l) { return l.received + ' × ' + l.name + (l.short ? ' (' + l.short + ' short)' : ''); }).join(', ')); } },
      { label: 'Received', key: 'received', num: true }, { label: 'Short', key: 'short', num: true }] })));
  };

  /* ---------------- Component consumption ---------------- */
  S.views['comp-consume'] = function (el) {
    var u = me(), s = st(), hoView = u.role === 'HO_TRCE' || u.role === 'HO_ADMIN', o = S.compOwnerOfUser(u);
    var cons = (s.componentConsumption || []).filter(function (c) { return hoView || c.owner === o; }).slice().reverse();
    el.appendChild(S.pageHead(hoView ? 'Component consumption' : 'Components used in repairs', hoView ? 'Every component used by TRCE engineers and Branch TRCE, linked to the faulty spare or UPS repair. HO TRCE can correct a wrong entry with remarks.'
      : 'Record the components you use on each repair. They come from your own stock only and are linked to the faulty spare or UPS job.',
      hoView ? null : [h('button', { class: 'btn btn-primary', onclick: function () { S.dlg.compConsume(); } }, U.icon('plus'), 'Record components used')]));
    if (!hoView) {
      var jobs = (s.repairJobs || []).filter(function (j) { return j.owner === o; }).slice().reverse();
      el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'My UPS / other repair jobs', rows: jobs, pageSize: 8, search: false, onRow: function (j) { S.open.repairJob(j.id); }, exportName: 'Repair jobs', emptyTitle: 'No jobs', empty: 'Faulty spares from the repair bench do not need a job – use this for UPS and other units.', columns: [
        { label: 'Job', key: 'id', cls: 'mono nowrap' }, { label: 'Started', key: 'startedAt', render: function (j) { return U.dt(j.startedAt); } }, { label: 'Unit', key: 'unit' }, { label: 'S/N', key: 'serial', cls: 'mono' }, { label: 'Call / ref.', key: 'callNo' },
        { label: 'Status', value: function (j) { return S.JOB_STATUS[j.status].label; }, render: function (j) { return U.chip(S.JOB_STATUS, j.status); } }] })));
      gap(el);
    }
    el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-h' }, h('h2', null, 'Consumption register'), h('span', { class: 'sub' }, cons.length + ' line(s)')), consGrid(cons, u.role === 'HO_TRCE')));
  };

  /* ---------------- Components Master ---------------- */
  var CF = [['code', 'Component code (blank = generate)'], ['name', 'Component name', 1], ['category', 'Category', 1, 'category'], ['partNo', 'Part number'], ['manufacturer', 'Manufacturer'], ['desc', 'Description'], ['spec', 'Technical specification'],
    ['uom', 'Unit of measurement', 1, 'uom'], ['unitPrice', 'Unit price ₹', 1, 'number'], ['minStock', 'Minimum stock (HO)', 0, 'number'], ['minStockUser', 'Minimum per TRCE user', 0, 'number'], ['active', 'Active', 0, 'bool']];
  S.COMP_FIELDS = CF;
  S.dlg.compEdit = function (c) {
    var isNew = !c, vals = {};
    if (c) CF.forEach(function (f) { vals[f[0]] = c[f[0]] === undefined ? '' : f[0] === 'active' ? String(c.active !== false) : String(c[f[0]]); });
    else { vals = { active: 'true', uom: 'Nos', unitPrice: '0', minStock: '0', minStockUser: '0', code: S.nextMasterCode('CMP', st().componentMaster || []) }; }
    U.formModal({ title: isNew ? 'Add component' : 'Edit ' + c.code, subtitle: isNew ? 'Starts with zero stock – post a Component Inward to add stock.' : c.name, wide: true, values: vals,
      fields: CF.map(function (f) {
        var o = { id: f[0], label: f[1], required: !!f[2] };
        if (f[3] === 'number') { o.type = 'number'; o.min = 0; }
        else if (f[3] === 'bool') { o.type = 'select'; o.placeholder = false; o.options = [{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }]; }
        else if (f[3] === 'category') { o.list = function () { var m = {}; S.COMP_CATEGORIES.forEach(function (k) { m[k] = 1; }); (st().componentMaster || []).forEach(function (x) { if (x.category) m[x.category] = 1; }); return Object.keys(m).map(function (k) { return { value: k, label: '' }; }); }; }
        else if (f[3] === 'uom') { o.type = 'select'; o.options = S.COMP_UOM; }
        if (f[0] === 'code') { o.disabled = !isNew; o.hint = isNew ? 'Generated – change only if you have your own code.' : ''; }
        if (f[0] === 'spec' || f[0] === 'desc') o.full = true;
        return o;
      }).concat([{ id: 'image', label: 'Component image (optional)', type: 'photo', full: true }]),
      submitLabel: isNew ? 'Add component' : 'Save changes',
      onSubmit: function (v) {
        var go = function (img) { var rec = Object.assign({}, v); if (img !== undefined) rec.image = img; else delete rec.image; return saved(S.act.saveComponent({ isNew: isNew, rec: rec })); };
        return v.image && /^data:/.test(v.image) ? S.uploadPhoto(v.image, 'Component-' + (v.code || 'new') + '-' + Date.now() + '.jpg').then(go) : go(c ? c.image : undefined);
      },
      success: function (r) { return 'Component ' + r.code + ' ' + r.result + '.' + q(r); } });
  };
  /* Components Master Excel template / bulk upload – friendly column heads; the old key-name headers are still read */
  var CM_HELP = { code: 'Leave blank for a new component (a CMP- code is generated). Enter an existing code to update that component.', name: 'Short name with value / part and package, e.g. "10K Resistor 1206" or "IRFB4110 MOSFET". A row whose name already exists (and no code) updates that component – so the same file can be uploaded again safely.',
    category: 'One of the list on sheet Categories.', partNo: 'Marking / manufacturer part number (optional). Must be unique for active components of the same manufacturer.', manufacturer: 'Optional.', desc: 'Type detail, e.g. Zener Diode, Current Sense Resistor.', spec: 'Package, rating, value, e.g. "Package: TO-247 · 650 V 40 A".',
    uom: 'Nos, Pcs, Set, Pair, Meter, Roll or Pack (blank = Nos).', unitPrice: 'Number, 0 or more (blank = 0 for new, unchanged for existing).', minStock: 'HO low-stock level (blank = 0).', minStockUser: 'Low-stock level for each TRCE user (blank = 0).', active: 'Yes or No (blank = Yes).' };
  var CM_ALIAS = { code: ['componentcode', 'compcode'], name: ['component', 'componentname'], category: ['type'], partNo: ['partnumber', 'partno', 'marking'], desc: ['description'], spec: ['specification', 'technicalspecification', 'package', 'sizepackage'], uom: ['unit', 'unitofmeasurement'],
    unitPrice: ['price', 'rate', 'unitprice'], minStock: ['minstock', 'minimumstock', 'minimumstockho', 'minho'], minStockUser: ['minstockuser', 'minimumperuser', 'minimumpertrceuser'], active: ['status'] };
  S.compMasterColumns = function () {
    var CL = { category: 'compCats', uom: 'uom', active: 'yesno' };
    return CF.map(function (f) { return { head: f[1].replace(' (blank = generate)', ''), key: f[0], list: CL[f[0]], req: f[0] === 'name' || f[0] === 'category', help: CM_HELP[f[0]] || '', alias: CM_ALIAS[f[0]] || [], width: f[0] === 'name' || f[0] === 'spec' || f[0] === 'desc' ? 30 : 0 }; });
  };
  var CM_EX = [{ code: '', name: '10K Resistor 1206', category: 'Resistor', partNo: '', manufacturer: '', desc: 'SMD Resistor', spec: 'Package: 1206', uom: 'Nos', unitPrice: 0.5, minStock: 200, minStockUser: 20, active: 'Yes' },
    { code: '', name: 'IRFB4110 MOSFET', category: 'MOSFET', partNo: 'IRFB4110', manufacturer: 'Infineon', desc: 'N-channel power MOSFET', spec: 'Package: TO-220 · 100 V 180 A', uom: 'Nos', unitPrice: 95, minStock: 20, minStockUser: 2, active: 'Yes' }];
  function cmSheets() {
    var ms = st().componentMaster || [];
    return [{ name: 'Categories', rows: [['Category', 'Use for']].concat(S.COMP_CATEGORIES.map(function (c) { return [c, ({ Resistor: 'SMD / through-hole, jumper (0 Ω), current sense, power resistors', Capacitor: 'Ceramic, electrolytic, film, AC capacitors', Diode: 'Rectifier, fast / ultra-fast, Schottky, Zener, TVS, switching diodes', 'Bridge Rectifier': 'Bridge rectifier packages (KBP, SIP-4 …)', MOSFET: 'N / P-channel MOSFETs', IGBT: 'Discrete IGBTs (module IGBTs are spares)', Transistor: 'Bipolar NPN / PNP, small-signal', 'Controller IC': 'PWM, charger, controller and other ICs', 'Driver IC': 'Gate-driver ICs', 'Voltage Regulator': 'Linear / LDO regulators (7805 …)', 'Logic / Comparator IC': 'Logic (74-series), comparators, op-amps', Optocoupler: 'Optocouplers / isolators', Thermistor: 'NTC / PTC thermistors', Inductor: 'Inductors, chokes' })[c] || '']; })) },
      { name: 'Units', rows: [['Unit of measurement']].concat(S.COMP_UOM.map(function (u) { return [u]; })) },
      { name: 'Existing components', rows: [['Component code', 'Component name', 'Category', 'Part number', 'Unit price ₹', 'Active']].concat(ms.map(function (c) { return [c.code, c.name, c.category, c.partNo || '', c.unitPrice, c.active === false ? 'No' : 'Yes']; })) }];
  }
  // every component in the upload layout (edit and upload back)
  S.compMasterRows = function () { return (st().componentMaster || []).map(function (c) { var o = {}; CF.forEach(function (f) { var v = c[f[0]]; o[f[0]] = f[0] === 'active' ? (v === false ? 'No' : 'Yes') : v === undefined || v === null ? '' : v; }); return o; }); };
  S.compMasterWorkbook = function () { U.downloadTemplate('SIMS Components Master ' + S.todayStr(), S.compMasterColumns(), S.compMasterRows(), cmSheets(), ['To update existing components: keep the Component code (or the exact name) and fill only the columns to change.'], { rows: 300 }); };
  function cmTemplate() { U.downloadTemplate('SIMS template - Components Master', S.compMasterColumns(), CM_EX, cmSheets(), ['To update existing components: keep the Component code (or the exact name) and fill only the columns to change.']); }
  function cmUpload() {
    U.bulkUpload({ title: 'Components Master – Excel bulk upload', subtitle: 'New components are added; an existing code or name is updated. All rows or none.', wide: true,
      intro: 'Download the template, fill one row per component (sheet Categories lists the categories), then choose the file. Rows are checked first; if one row is wrong nothing is saved and the row number is shown.',
      templateName: 'SIMS template - Components Master', columns: S.compMasterColumns(), examples: CM_EX, extraSheets: cmSheets, notes: ['To update existing components: keep the Component code (or the exact name) and fill only the columns to change.'],
      fullData: { name: 'SIMS Components Master ' + S.todayStr(), rows: S.compMasterRows },
      summary: function (rows) {
        var add = 0, upd = 0, cats = {}, unknown = {};
        rows.forEach(function (r) { var ex = r.code ? S.component(String(r.code).toUpperCase()) : S.compByName(r.name); if (ex) upd++; else add++; if (r.category) { var c = S.compCategory(r.category); cats[c] = (cats[c] || 0) + 1; if (S.COMP_CATEGORIES.indexOf(c) < 0) unknown[c] = 1; } });
        return h('div', null, h('div', null, h('strong', null, add + ' new · ' + upd + ' update(s). '), Object.keys(cats).sort().map(function (c) { return c + ' ' + cats[c]; }).join(' · ')),
          Object.keys(unknown).length ? h('div', { class: 'small', style: 'margin-top:4px' }, 'Category not in the standard list (it is added as typed): ' + Object.keys(unknown).join(', ')) : null);
      },
      submitLabel: 'Save to Components Master',
      onSubmit: function (rows, fileName) { var res = S.act.bulkComponents({ rows: rows, fileName: fileName }); return saved(res); },
      success: function (r) { return 'Components Master: ' + r.added + ' added, ' + r.updated + ' updated.' + q(r); } });
  }
  S.dlg.compMasterUpload = cmUpload;
  S.views['comp-master'] = function (el) {
    var u = me(), edit = u.role === 'HO_TRCE' || u.role === 'HO_ADMIN', rows = (st().componentMaster || []).slice();
    var cat = '';
    el.appendChild(S.pageHead('Components Master', 'Electronic components used in repairs – independent of the Spare Master. ' + (edit ? 'Records with history are never deleted: set them Inactive.' : 'View only.'),
      edit ? [h('button', { class: 'btn btn-primary', onclick: function () { S.dlg.compEdit(); } }, U.icon('plus'), 'Add component'), h('button', { class: 'btn', onclick: cmUpload }, U.icon('upload'), 'Excel bulk upload'),
        h('button', { class: 'btn', onclick: cmTemplate }, U.icon('download'), 'Template')] : null));
    var catSel = h('select', { class: 'input', 'aria-label': 'Category', onchange: function () { cat = catSel.value; draw(); } }, h('option', { value: '' }, 'All categories'), Object.keys(rows.reduce(function (m, c) { m[c.category] = 1; return m; }, {})).sort().map(function (k) { return h('option', { value: k }, k); }));
    var holder = h('div', { class: 'panel' });
    el.appendChild(h('div', { class: 'filters', style: 'margin-bottom:12px' }, catSel)); el.appendChild(holder);
    function draw() {
      U.clear(holder).appendChild(U.grid({ title: 'Components', sub: rows.length + ' record(s)', rows: rows.filter(function (c) { return !cat || c.category === cat; }), pageSize: 30, exportName: 'Components Master', onRow: function (c) { S.open.component(c.code); }, placeholder: 'Search name, code, part no.…', columns: [
        { label: 'Code', key: 'code', cls: 'mono nowrap' }, { label: 'Name', key: 'name' }, { label: 'Category', key: 'category' }, { label: 'Part no.', key: 'partNo' }, { label: 'Manufacturer', key: 'manufacturer' },
        { label: 'Specification', key: 'spec', noShow: true }, { label: 'Description', key: 'desc', noShow: true }, { label: 'UoM', key: 'uom' }, { label: 'Unit price ₹', key: 'unitPrice', num: true }, { label: 'Min (HO)', key: 'minStock', num: true },
        { label: 'Min per user', key: 'minStockUser', num: true, noShow: true }, { label: 'HO-MUM stock', value: function (c) { return S.compCentral(me()) ? S.compRow(S.HO, c.code).AVL : ''; }, num: true, noShow: !S.compCentral(me()), noExport: !S.compCentral(me()) },
        { label: 'Status', value: function (c) { return c.active === false ? 'Inactive' : 'Active'; }, render: function (c) { return c.active === false ? U.tone('mute', 'Inactive') : U.tone('ok', 'Active'); } }] }));
    }
    draw();
  };

  /* =====================================================================
     Component reports (Reports page, group "Components") – HO TRCE all, TRCE users own
     ===================================================================== */
  var CR = ['HO_ADMIN', 'HO_TRCE', 'TRCE_ENGINEER', 'BRANCH_TRCE'];
  function scope() { return S.compScope(me()); }
  function inR(ts, f) { var d = String(ts || '').slice(0, 10); return (!f.from || d >= f.from) && (!f.to || d <= f.to); }
  function fOk(c, f) { return (!f.branch || c.branch === f.branch) && (!f.engineer || c.engineer === f.engineer || c.owner === 'U:' + f.engineer) && (!f.component || c.code === f.component) && (!f.spare || c.spare === f.spare) && (!f.rstatus || repStatus(c) === f.rstatus); }
  function repStatus(c) { if (c.repairType === 'JOB') { var j = S.find('repairJobs', c.repairId); return j ? S.JOB_STATUS[j.status].label : ''; } var x = S.find('faulty', c.repairId); return x ? S.FLT_STATUS[x.status].label : c.repairStatusAt || ''; }
  S.compRepairStatus = repStatus;
  function stockReport(filterOwner) {
    return function (f) {
      var sc = scope(), rows = S.compStockList().filter(function (r) { return filterOwner(r) && sc({ owner: r.owner }) && (!f.component || r.componentCode === f.component) && (!f.branch || r.branch === f.branch) && (!f.engineer || r.owner === 'U:' + f.engineer); });
      return { rows: rows, totals: true, rowClass: function (r) { return r.min && r.availableQty < r.min ? 'low' : ''; }, onRow: function (r) { S.open.component(r.componentCode); }, columns: [
        { label: 'Holder', key: 'ownerName' }, { label: 'Owner type', key: 'ownerType', noShow: true }, { label: 'User ID', key: 'ownerId', noShow: true }, { label: 'Branch', key: 'branch' },
        { label: 'Component', key: 'name' }, { label: 'Code', key: 'componentCode', cls: 'mono' }, { label: 'Category', key: 'category' },
        { label: 'Available', key: 'availableQty', num: true, total: true, grp: true }, { label: 'In transit', key: 'inTransitQty', num: true, total: true }, { label: 'Received', key: 'receivedQty', num: true, total: true },
        { label: 'Consumed', key: 'consumedQty', num: true, total: true }, { label: 'Min', key: 'min', num: true }, { label: 'Value ₹', key: 'value', num: true, total: true }, { label: 'Last movement', key: 'lastUpdated', render: function (r) { return U.dt(r.lastUpdated); } }] };
    };
  }
  var CONS_COLS = [
    { label: 'Consumption ID', key: 'id', cls: 'mono nowrap' }, { label: 'Consumption date', key: 'ts', render: function (c) { return h('span', { class: 'nowrap' }, U.dt(c.ts)); }, exp: function (c) { return String(c.ts).slice(0, 10); } },
    { label: 'Repair ID', key: 'repairId', cls: 'mono' }, { label: 'Faulty spare / UPS ID', value: function (c) { return c.repairType === 'JOB' ? c.repairId + ' (UPS / other)' : c.repairId; }, noShow: true },
    { label: 'Spare / UPS description', key: 'spareDesc' }, { label: 'Serial number', key: 'serial', cls: 'mono' }, { label: 'Component code', key: 'code', cls: 'mono' }, { label: 'Component name', key: 'name' },
    { label: 'Quantity consumed', value: S.compConsumedNet, num: true, total: true }, { label: 'Unit cost ₹', key: 'unitCost', num: true }, { label: 'Total cost ₹', value: function (c) { return Math.round(S.compConsumedNet(c) * c.unitCost * 100) / 100; }, num: true, total: true },
    { label: 'Engineer name', key: 'engineerName' }, { label: 'Engineer user ID', key: 'engineer', noShow: true }, { label: 'Branch / location', value: function (c) { return S.isHO(c.branch) ? 'TRCE ' + S.locCode(c.branch) : c.branch; } },
    { label: 'Repair status', value: repStatus }, { label: 'Remarks', value: function (c) { return c.remarks + (c.reversedQty ? ' · ' + c.reversedQty + ' reversed' : ''); }, noShow: true }];
  function consRows(f) { var sc = scope(); return (st().componentConsumption || []).filter(function (c) { return sc(c) && inR(c.ts, f) && fOk(c, f); }).slice().reverse(); }
  function agg(rows, key, label) {
    var m = {};
    rows.forEach(function (c) { var k = key(c); var x = m[k[0]] = m[k[0]] || { key: k[0], label: k[1], extra: k[2] || '', qty: 0, cost: 0, repairs: {}, lines: 0 }; x.qty += S.compConsumedNet(c); x.cost += S.compConsumedNet(c) * c.unitCost; x.repairs[c.repairId] = 1; x.lines++; });
    return Object.keys(m).map(function (k) { var x = m[k]; x.repairs = Object.keys(x.repairs).length; x.cost = Math.round(x.cost * 100) / 100; return x; }).sort(function (a, b) { return b.cost - a.cost; });
  }
  var REPS = [
    { id: 'c-ho-stock', name: 'HO Components Stock Report', filters: ['component'], roles: ['HO_ADMIN', 'HO_TRCE'], build: function (f) {
      var rows = (st().componentMaster || []).filter(function (c) { return !f.component || c.code === f.component; }).map(function (c) { var r = S.compRow(S.HO, c.code); return { code: c.code, name: c.name, category: c.category, uom: c.uom, avl: r.AVL, sht: r.SHT, min: c.minStock || 0, price: S.compUnitCost(c.code), value: r.AVL * S.compUnitCost(c.code), status: c.active === false ? 'Inactive' : c.minStock && r.AVL < c.minStock ? 'Below minimum' : 'OK' }; });
      return { rows: rows, totals: true, rowClass: function (r) { return r.status === 'Below minimum' ? 'low' : ''; }, onRow: function (r) { S.open.component(r.code); }, columns: [{ label: 'Code', key: 'code', cls: 'mono' }, { label: 'Component', key: 'name' }, { label: 'Category', key: 'category' }, { label: 'UoM', key: 'uom' },
        { label: 'HO available', key: 'avl', num: true, total: true }, { label: 'Short on receipt (open)', key: 'sht', num: true, total: true }, { label: 'Min stock', key: 'min', num: true }, { label: 'Unit cost ₹', key: 'price', num: true }, { label: 'Value ₹', key: 'value', num: true, total: true }, { label: 'Status', key: 'status', render: function (r) { return U.tone(r.status === 'OK' ? 'ok' : r.status === 'Inactive' ? 'mute' : 'crit', r.status); } }] };
    } },
    { id: 'c-branch-stock', name: 'Branch TRCE Components Stock Report', filters: ['branch', 'component'], build: stockReport(function (r) { return r.owner !== S.HO && S.compOwnerType(r.owner).indexOf('BRANCH_TRCE') === 0; }) },
    { id: 'c-eng-stock', name: 'Central TRCE Engineer Stock Report', filters: ['engineer', 'component'], build: stockReport(function (r) { return S.compOwnerType(r.owner) === 'TRCE_ENGINEER'; }) },
    { id: 'c-inward', name: 'Component Inward Register', filters: ['date', 'component'], roles: ['HO_ADMIN', 'HO_TRCE'], build: function (f) {
      var rows = []; (st().componentInwards || []).forEach(function (x) { if (!inR(x.date, f)) return; x.lines.forEach(function (l) { if (!f.component || l.code === f.component) rows.push({ id: x.id, date: x.date, supplier: x.supplier, inv: x.invoiceNo, code: l.code, name: l.name, qty: l.qty, price: l.unitPrice, value: l.value, by: x.byName }); }); });
      return { rows: rows.reverse(), totals: true, columns: [{ label: 'Inward ID', key: 'id', cls: 'mono' }, { label: 'Inward date', key: 'date', render: function (r) { return U.dt(r.date); } }, { label: 'Supplier', key: 'supplier' }, { label: 'Invoice / DC', key: 'inv' }, { label: 'Code', key: 'code', cls: 'mono' }, { label: 'Component', key: 'name' }, { label: 'Qty', key: 'qty', num: true, total: true }, { label: 'Unit price ₹', key: 'price', num: true }, { label: 'Value ₹', key: 'value', num: true, total: true }, { label: 'Received by', key: 'by' }] };
    } },
    { id: 'c-transfer', name: 'Component Transfer Register', filters: ['date', 'branch', 'engineer', 'component'], build: function (f) {
      var sc = scope(), rows = []; (st().componentTransfers || []).forEach(function (t) { if (!sc(t) || !inR(t.dispatchDate || t.date, f) || (f.branch && t.toBranch !== f.branch) || (f.engineer && t.toUser !== f.engineer)) return; t.lines.forEach(function (l) { if (!f.component || l.code === f.component) rows.push({ t: t, l: l }); }); });
      return { rows: rows.reverse(), totals: true, onRow: function (r) { S.open.ctransfer(r.t.id); }, columns: [{ label: 'Transfer ID', value: function (r) { return r.t.id; }, cls: 'mono' }, { label: 'Transfer date', value: function (r) { return r.t.date; } }, { label: 'Dispatch date', value: function (r) { return r.t.dispatchDate; } },
        { label: 'To', value: function (r) { return r.t.toName; } }, { label: 'Branch', value: function (r) { return r.t.toBranch; } }, { label: 'Component', value: function (r) { return r.l.name; } }, { label: 'Code', value: function (r) { return r.l.code; }, cls: 'mono', noShow: true },
        { label: 'Sent', value: function (r) { return r.l.qty; }, num: true, total: true }, { label: 'Received', value: function (r) { return r.l.received || 0; }, num: true, total: true }, { label: 'Short', value: function (r) { return r.l.short || 0; }, num: true, total: true }, { label: 'Pending', value: function (r) { return S.ctPending(r.t, r.l); }, num: true, total: true },
        { label: 'Courier', value: function (r) { return (r.t.courier || '') + ' ' + (r.t.docketNo || ''); }, noShow: true }, { label: 'Status', value: function (r) { return S.CT_STATUS[r.t.status].label; } }, { label: 'By', value: function (r) { return r.t.byName; }, noShow: true }] };
    } },
    { id: 'c-receipt', name: 'Component Receipt Register', filters: ['date', 'branch', 'engineer', 'component'], build: function (f) {
      var sc = scope(), rows = []; (st().componentReceipts || []).forEach(function (r) { var o = { owner: r.owner }; if (!sc(o) || !inR(r.receiptDate, f) || (f.branch && S.compOwnerBranch(r.owner) !== f.branch) || (f.engineer && r.owner !== 'U:' + f.engineer)) return; r.lines.forEach(function (l) { if ((l.received || l.short) && (!f.component || l.code === f.component)) rows.push({ r: r, l: l }); }); });
      return { rows: rows.reverse(), totals: true, onRow: function (x) { S.open.ctransfer(x.r.transferId); }, columns: [{ label: 'Receipt ID', value: function (x) { return x.r.id; }, cls: 'mono' }, { label: 'Receipt date', value: function (x) { return x.r.receiptDate; } }, { label: 'Transfer ID', value: function (x) { return x.r.transferId; }, cls: 'mono' },
        { label: 'Received by', value: function (x) { return x.r.byName; } }, { label: 'Holder', value: function (x) { return S.compOwnerName(x.r.owner); } }, { label: 'Component', value: function (x) { return x.l.name; } }, { label: 'Dispatched', value: function (x) { return x.l.dispatched; }, num: true },
        { label: 'Received', value: function (x) { return x.l.received; }, num: true, total: true }, { label: 'Short', value: function (x) { return x.l.short; }, num: true, total: true }, { label: 'Remarks', value: function (x) { return x.r.remarks; }, noShow: true }] };
    } },
    { id: 'c-consumption', name: 'Component Consumption Register', filters: ['date', 'branch', 'engineer', 'component', 'spare', 'rstatus'], build: function (f) { return { rows: consRows(f), totals: true, columns: CONS_COLS, onRow: function (c) { if (c.repairType === 'JOB') S.open.repairJob(c.repairId); else S.open.faulty(c.repairId); } }; } },
    { id: 'c-by-comp', name: 'Component-wise Consumption Summary', filters: ['date', 'branch', 'engineer', 'component'], build: function (f) {
      var rows = agg(consRows(f), function (c) { return [c.code, c.name, (S.component(c.code) || {}).category]; });
      return { rows: rows, totals: true, chart: function () { return U.hbars({ rows: rows.slice(0, 12).map(function (r) { return { label: r.label.slice(0, 24), values: [r.qty] }; }), series: [{ name: 'Units', color: U.cssVar('--brand') }], label: 'Units consumed' }); },
        columns: [{ label: 'Code', key: 'key', cls: 'mono' }, { label: 'Component', key: 'label' }, { label: 'Category', key: 'extra' }, { label: 'Units consumed', key: 'qty', num: true, total: true }, { label: 'Repairs', key: 'repairs', num: true, total: true }, { label: 'Cost ₹', key: 'cost', num: true, total: true }] };
    } },
    { id: 'c-by-eng', name: 'Engineer-wise Component Consumption', filters: ['date', 'branch', 'component'], build: function (f) {
      var rows = agg(consRows(f), function (c) { return [c.engineer, c.engineerName, S.isHO(c.branch) ? 'TRCE ' + S.locCode(c.branch) : c.branch]; });
      return { rows: rows, totals: true, columns: [{ label: 'User ID', key: 'key', cls: 'mono' }, { label: 'Engineer', key: 'label' }, { label: 'Branch / location', key: 'extra' }, { label: 'Units consumed', key: 'qty', num: true, total: true }, { label: 'Repairs', key: 'repairs', num: true, total: true }, { label: 'Lines', key: 'lines', num: true, total: true }, { label: 'Cost ₹', key: 'cost', num: true, total: true }] };
    } },
    { id: 'c-by-repair', name: 'Repair-wise Component Cost Report', filters: ['date', 'branch', 'engineer', 'spare', 'rstatus'], build: function (f) {
      var src = consRows(f), m = {};
      src.forEach(function (c) { var x = m[c.repairId] = m[c.repairId] || { id: c.repairId, type: c.repairType === 'JOB' ? 'UPS / other job' : 'Faulty spare', desc: c.spareDesc, serial: c.serial, eng: c.engineerName, branch: c.branch, status: repStatus(c), items: {}, qty: 0, cost: 0, first: c.ts }; x.qty += S.compConsumedNet(c); x.cost += S.compConsumedNet(c) * c.unitCost; x.items[c.name] = (x.items[c.name] || 0) + S.compConsumedNet(c); if (c.ts < x.first) x.first = c.ts; });
      var rows = Object.keys(m).map(function (k) { var x = m[k]; x.cost = Math.round(x.cost * 100) / 100; x.itemsTxt = Object.keys(x.items).map(function (n) { return x.items[n] + ' × ' + n; }).join(', '); var fl = S.find('faulty', x.id); x.repairCost = fl ? fl.repairCost || 0 : 0; return x; }).sort(function (a, b) { return b.cost - a.cost; });
      return { rows: rows, totals: true, onRow: function (x) { if (/^RJ-/.test(x.id)) S.open.repairJob(x.id); else S.open.faulty(x.id); }, columns: [{ label: 'Repair ID', key: 'id', cls: 'mono' }, { label: 'Type', key: 'type' }, { label: 'Spare / unit', key: 'desc' }, { label: 'Serial', key: 'serial', cls: 'mono' }, { label: 'Engineer', key: 'eng' }, { label: 'Branch', key: 'branch' },
        { label: 'Components', key: 'itemsTxt', render: function (x) { return h('div', { class: 'cell-wrap' }, x.itemsTxt); } }, { label: 'Units', key: 'qty', num: true, total: true }, { label: 'Component cost ₹', key: 'cost', num: true, total: true }, { label: 'Other repair cost ₹', key: 'repairCost', num: true, total: true }, { label: 'Repair status', key: 'status' }] };
    } },
    { id: 'c-low', name: 'Low Stock Components Report', filters: ['branch', 'engineer'], build: function (f) {
      var sc = scope(), rows = (S.compCentral(me()) ? S.compHoLow().map(function (x) { return { holder: 'HO TRCE – Mumbai (central)', branch: S.HO, owner: S.HO, code: x.componentCode, name: x.name, avl: x.availableQty, min: x.min }; }) : []);
      S.compOwners().forEach(function (o) { if (o === S.HO || !sc({ owner: o }) || (f.engineer && o !== 'U:' + f.engineer)) return; S.compLow(o).forEach(function (x) { if (!f.branch || x.branch === f.branch) rows.push({ holder: x.ownerName, branch: x.branch, owner: o, code: x.componentCode, name: x.name, avl: x.availableQty, min: x.min }); }); });
      rows.forEach(function (r) { r.short = r.min - r.avl; });
      return { rows: rows, totals: true, rowClass: function () { return 'low'; }, columns: [{ label: 'Holder', key: 'holder' }, { label: 'Branch', key: 'branch' }, { label: 'Code', key: 'code', cls: 'mono' }, { label: 'Component', key: 'name' }, { label: 'Available', key: 'avl', num: true, total: true }, { label: 'Minimum', key: 'min', num: true }, { label: 'Shortfall', key: 'short', num: true, total: true }] };
    } }
  ];
  REPS.forEach(function (r) { r.group = 'Components'; r.roles = r.roles || CR; });
  S.metrics.REPORTS.push.apply(S.metrics.REPORTS, REPS);
})();
