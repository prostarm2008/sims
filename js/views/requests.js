/* SIMS spare flow – raise request, register, HO approvals, dispatch & transfer, receipt, issue */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, C = window.SIMS_CONFIG;
  S.dlg = S.dlg || {};

  function spareOptions(onlyActive) { return S.state().spares.filter(function (s) { return !onlyActive || s.active !== false; }).map(function (s) { return { value: s.code, label: s.desc + ' · ' + s.code }; }); }
  S.spareOptions = spareOptions;
  function locOptions(exclude) { return S.locations().filter(function (l) { return l !== exclude; }).map(function (l) { return { value: l, label: S.locCode(l) + ' · ' + S.locName(l) }; }); }
  S.locOptions = locOptions;
  // the three HO TRCE locations as select options (value = inventory code, saved as the destination)
  S.hoOptions = function (exclude) { return S.HO_SITES.filter(function (x) { return x.code !== exclude; }).map(function (x) { return { value: x.code, label: 'HO TRCE – ' + x.city + ' (' + x.id + ')' }; }); };
  function availText(loc, sc) { var a = S.available(loc, sc); return a.NEW + ' new · ' + a.REPAIRED + ' repaired'; }
  function age(ts) { return U.ago(ts); }

  /* ---------------- dialogs ---------------- */
  S.dlg.decide = function (r, decision) {
    // multi-user mode: fetch other users' latest changes first so the HO stock shown is current
    if (S.adapter.pull && !r._fresh) { S.adapter.pull().then(function () { var fresh = S.find('requests', r.id); if (fresh && fresh.status === 'PENDING_HO') S.dlg.decide(Object.assign({}, fresh, { _fresh: true }), decision); else U.toast(r.id + ' was already handled by another user.', 'err'); }); return; }
    var src = S.reqHoLoc(r), u = S.session.user, mine = u.role === 'HO_ADMIN' ? [src] : S.hoLocsOf(u).filter(function (l) { return S.worksAt(u, l); });
    // an approver who works for several HO locations (HO TRCE Head …) chooses where the spare is dispatched from
    var choose = decision !== 'REJECT' && mine.length > 1;
    if (choose && S.available(src, r.spare).total < (decision === 'PARTIAL' ? 1 : r.qty)) { var best = mine.filter(function (l) { return S.available(l, r.spare).total >= (decision === 'PARTIAL' ? 1 : r.qty); }).sort(function (a, b) { return S.available(b, r.spare).total - S.available(a, r.spare).total; })[0]; if (best) src = best; }
    var av = S.available(src, r.spare);
    var box = choose
      ? h('div', { class: 'avail-box', style: 'margin-bottom:12px' }, 'Available – ', mine.map(function (l, i) { var a = S.available(l, r.spare); return h('span', null, i ? ' · ' : '', h('strong', null, S.locCode(l)), ' ' + a.NEW + ' new / ' + a.REPAIRED + ' repaired' + (l === S.reqHoLoc(r) ? ' (requested)' : '')); }), '. Choose the HO TRCE that dispatches – its stock is reserved and its Spare Dispatcher ships.')
      : h('div', { class: 'avail-box ' + (av.total >= r.qty ? 'ok' : 'warn'), style: 'margin-bottom:12px' }, S.hoName(src) + ' available: ', h('strong', null, availText(src, r.spare)), av.total < r.qty ? ' — not enough for the full ' + r.qty + '.' : ' — ' + (C.issuePreference === 'NEW_FIRST' ? 'new' : 'repaired') + ' stock is reserved first.');
    U.formModal({
      title: (decision === 'REJECT' ? 'Reject ' : decision === 'PARTIAL' ? 'Partially approve ' : 'Approve ') + r.id,
      subtitle: r.qty + ' × ' + S.spareName(r.spare) + ' for ' + S.locName(r.branch) + (choose ? ' · requested from ' + S.hoName(S.reqHoLoc(r)) : ' · from ' + S.hoName(src)),
      intro: box, values: { src: src },
      fields: [
        { id: 'src', label: 'Dispatch from (HO TRCE)', type: 'select', placeholder: false, required: true, show: function () { return choose; }, options: mine.map(function (l) { var a = S.available(l, r.spare); return { value: l, label: S.hoName(l) + ' (' + S.locCode(l) + ') · ' + a.total + ' available' }; }) },
        { id: 'qty', label: 'Quantity to approve', type: 'number', min: 1, maxv: r.qty - 1, required: true, show: function () { return decision === 'PARTIAL'; }, value: Math.min(av.total, r.qty - 1) || 1 },
        { id: 'remarks', label: decision === 'REJECT' ? 'Reason for rejection' : 'Remarks', type: 'textarea', required: decision === 'REJECT', full: true }],
      submitLabel: decision === 'REJECT' ? 'Reject request' : 'Approve and reserve', danger: decision === 'REJECT',
      onSubmit: function (v) { var o = { id: r.id, decision: decision, qty: v.qty, remarks: v.remarks }; if (choose) { o.src = v.src; src = v.src; } return S.act.hoDecision(o); },
      success: function (res) { return r.id + ' ' + (res.status === 'REJECTED' ? 'rejected.' : (res.approvalType === 'PARTIAL' ? 'partially approved' : 'approved') + ' – sent to the Spare Dispatcher of ' + S.hoSite(src).city + ' (Pending Dispatch).'); }
    });
  };
  // pass a pending request to another HO TRCE location (e.g. no stock here, stock at Mumbai)
  S.dlg.reroute = function (r) {
    var from = S.reqHoLoc(r);
    U.formModal({ title: 'Send ' + r.id + ' to another HO location', subtitle: r.qty + ' × ' + S.spareName(r.spare) + ' · now with ' + S.hoName(from),
      fields: [{ id: 'hoLoc', label: 'Send to', type: 'select', options: S.hoOptions(from), required: true },
        { id: 'remarks', label: 'Reason', type: 'textarea', required: true, full: true, placeholder: 'e.g. no stock at ' + S.hoSite(from).city }],
      submitLabel: 'Send for approval', onSubmit: function (v) { return S.act.rerouteRequest({ id: r.id, hoLoc: v.hoLoc, remarks: v.remarks }); },
      success: function (res) { return r.id + ' sent to ' + S.hoName(res.hoLoc) + ' for approval.'; } });
  };
  // Chargeable → the price charged to the customer (₹ per unit); HO Admin compares it with the actual spare cost (Reports → Chargeable spares)
  S.priceField = function (r, qtyOf) {
    return { id: 'chargePrice', label: 'Chargeable spare price ₹ (per unit, to customer)', type: 'number', min: 1, step: 'any', required: true, value: r.chargePrice || '', show: function (v) { return v.replacementType === 'Chargeable'; },
      hint: function (v) { var q = Number(qtyOf ? qtyOf(v) : 0) || 0, c = Number(v.chargePrice) || 0; return c && q ? 'Charged to customer: ₹' + (c * q).toLocaleString('en-IN') + ' for ' + q + ' unit(s).' : 'Spare cost to the customer, per unit.'; } };
  };
  var BILLING_FIELD = function (r) { return { id: 'replacementType', label: 'FOC / Chargeable', type: 'select', options: S.REPLACEMENT_TYPE, required: true, value: r.replacementType || '', hint: 'Whether the customer is charged for this spare.' }; };
  var direct = function (v) { return v.deliverTo === 'ENGINEER' || v.deliverTo === 'END_USER'; };
  // S.dlg.dispatch: Spare Dispatcher – see js/views/dispatcher.js
  S.dlg.transfer = function (preset) {
    var u = S.session.user, from = S.actorLoc(u), froms = u.role === 'HO_TRCE' ? S.hoLocsOf(u) : [], pickFrom = froms.length > 1;
    U.formModal({
      title: pickFrom ? 'Stock transfer from ' + S.hoNames(froms) : 'Stock transfer from ' + S.locName(from),
      subtitle: u.role === 'BRANCH_TRCE' ? 'Return excess or repaired stock to an HO TRCE location or another branch' : 'To a branch (its Branch Team receives it) or to another HO TRCE location (HO-to-HO – its HO TRCE receives it)',
      fields: [
        { id: 'from', label: 'Send from', type: 'select', placeholder: false, required: true, show: function () { return pickFrom; }, options: S.hoOptions().filter(function (o) { return froms.indexOf(o.value) >= 0; }), value: from },
        { id: 'to', label: 'Send to', type: 'select', options: pickFrom ? locOptions() : locOptions(from), required: true },
        { id: 'spare', label: 'Spare', type: 'spare', required: true, full: true, stockBox: true, loc: function (v) { return pickFrom ? (v.from || from) : from; } },
        { id: 'ledger', label: 'Stock type', type: 'select', options: [{ value: 'NEW', label: 'New' }, { value: 'REPAIRED', label: 'Repaired' }], required: true, value: 'NEW' },
        { id: 'qty', label: 'Quantity', type: 'number', min: 1, required: true, value: 1 }].concat(U.courierFields()).concat([
        { id: 'docketNo', label: 'Docket / AWB / LR no.' },
        { id: 'remarks', label: 'Reason / remarks', type: 'textarea', full: true }]),
      values: Object.assign({ from: from }, preset || {}),
      submitLabel: 'Dispatch transfer',
      onSubmit: function (v) { return S.act.transferStock(v); },
      success: function (d) { return 'Transfer ' + d.id + ' dispatched · tracking ' + d.tracking; }
    });
  };
  var TRF_COLS = [
    { key: 'to', head: 'To branch / HO location', req: true, list: 'destinations', help: 'Branch code from the Branches sheet (e.g. WB-Kolkata) – its Branch Team receives it – or another HO TRCE location: HO-MUM, HO-PUN, HO-AMD (its HO TRCE receives it).', alias: ['branch', 'tobranch', 'branchcode', 'to'] },
    { key: 'spare', head: 'Spare code / Part no.', req: true, pick: 'spares', pickHead: 'Spare (pick from list)', help: 'SIMS spare code or the exact OEM part number.', alias: ['sparecode', 'partno', 'code'] },
    { key: 'ledger', head: 'Stock type', req: false, list: 'stockNR', help: 'NEW or REPAIRED. Blank = NEW.', alias: ['ledger', 'type'] },
    { key: 'qty', head: 'Quantity', req: true, help: 'Whole number, 1 or more. Must be available at HO.' },
    { key: 'courier', head: 'Courier / transporter', req: true, list: 'couriers', help: 'e.g. Delhivery, Blue Dart, DTDC, Royale Express & Logistics, By Local Transport (Bus/Cab), Hand carry – or any other transporter name.', alias: ['courier', 'transporter'] },
    { key: 'docketNo', head: 'Docket / AWB / LR no.', req: false, help: 'Rows with the same branch, courier and docket go as one dispatch with one tracking number.', alias: ['docket', 'docketno', 'awb', 'lrno'] },
    { key: 'remarks', head: 'Remarks', req: false, help: 'Optional.' }];
  S.dlg.transferBulk = function () {
    var st = S.state(), br = st.branches.filter(function (b) { return b.active !== false; }), from = S.actorLoc(S.session.user);
    var ex = st.spares.filter(function (s) { return S.available(from, s.code).NEW > 1; }).slice(0, 2);
    U.bulkUpload({ title: 'Stock transfer from ' + S.hoName(from) + ' – Excel bulk upload', subtitle: 'Replenish many branches (or another HO location) in one go',
      intro: 'One row per spare line. Rows for the same destination, courier and docket number become one dispatch. ' + S.hoName(from) + ' available stock is checked for every row; if any row fails nothing is dispatched.',
      templateName: 'SIMS HO stock transfer template', columns: TRF_COLS,
      examples: ex.map(function (s, i) { return { to: (br[i] || br[0] || {}).code, spare: s.code, ledger: 'NEW', qty: 1, courier: i ? 'By Local Transport (Bus/Cab)' : 'Delhivery', docketNo: i ? 'LR-5521' : '81234567', remarks: 'Example – delete this row' }; }),
      extraSheets: function () { return [
        { name: 'Branches', rows: [['Branch / HO code', 'Name', 'Region', 'State']].concat(S.HO_SITES.filter(function (x) { return x.code !== from; }).map(function (x) { return [x.id, 'HO TRCE – ' + x.city, 'HO', '']; })).concat(br.map(function (b) { return [b.code, b.name, b.region || '', b.state || '']; })) },
        { name: S.locCode(from) + ' stock', widths: [62, 16, 22, 46, 14, 18], rows: [['Spare (pick from list) ▼', 'Spare code', 'Part no.', 'Description', 'New available', 'Repaired available']].concat(st.spares.filter(function (s) { return S.available(from, s.code).total > 0; }).map(function (s) { var a = S.available(from, s.code); return [S.spPick(s), s.code, s.partNo, s.desc, a.NEW, a.REPAIRED]; })) }]; },
      summary: function (rows) { var g = {}, q = 0; rows.forEach(function (r) { g[[r.to, r.courier, r.docketNo].join('|')] = 1; q += +r.qty || 0; }); return rows.length + ' line(s) · ' + q + ' unit(s) · ' + Object.keys(g).length + ' dispatch(es). Nothing moves until you press Dispatch all.'; },
      submitLabel: 'Dispatch all', onSubmit: function (rows, fileName) { return S.act.transferBulk({ rows: rows, fileName: fileName }); },
      success: function (r) { return r.dispatches + ' dispatch(es) created · ' + r.units + ' unit(s) in transit.'; } });
  };
  S.dlg.receive = function (d) {
    var fields = d.lines.map(function (ln, i) { return { id: 'l' + i, label: S.spareName(ln.spare) + ' (' + S.LEDGER[ln.ledger] + ') – sent ' + ln.qty, type: 'number', min: 0, maxv: ln.qty, value: ln.qty, required: true, hint: 'Enter what actually arrived. A shortfall goes to HO Admin for write-off.' }; });
    fields.unshift({ id: 'receivedDate', label: 'Received date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true, hint: 'Date the parcel actually reached you (dispatched ' + U.dt(d.ts) + ').' });
    fields.push({ id: 'remarks', label: 'Remarks (condition, packaging)', type: 'textarea', full: true });
    U.formModal({
      title: 'Receive ' + d.id, subtitle: 'From ' + S.locName(d.from) + ' · ' + d.courier + (d.docketNo ? ' ' + d.docketNo : '') + ' · tracking ' + d.tracking,
      fields: fields, submitLabel: 'Confirm receipt',
      onSubmit: function (v) { var rec = {}; d.lines.forEach(function (_, i) { rec[i] = v['l' + i]; }); return S.act.receiveDispatch({ id: d.id, received: rec, receivedDate: v.receivedDate, remarks: v.remarks }); },
      success: function (res) { return res.short ? 'Received with ' + res.short + ' short – sent to HO Admin.' : 'Received into stock.'; }
    });
  };
  // field engineers of a branch; if the master has none marked as engineer, every active employee of the branch (so issue never gets stuck)
  S.engineersOf = function (b) { return engineersOf(b); };
  function engineersOf(branch) {
    var all = S.state().employees.filter(function (e) { return e.branch === branch && e.active !== false; });
    var eng = all.filter(function (e) { return /engineer/i.test(e.designation + ' ' + e.role) && !/trce/i.test(e.role); });
    return eng.length ? eng : all;
  }
  S.dlg.issue = function (r) {
    var engs = engineersOf(r.branch), qty = (r.alloc || []).reduce(function (a, x) { return a + x.qty; }, 0);
    var ledgers = (r.alloc || []).map(function (a) { return a.ledger; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
    var mixed = ledgers.length > 1, resvTxt = (r.alloc || []).map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + ');
    var reservedNote = function (v) {
      return v.spare === r.spare || !v.spare ? qty + ' reserved for this request (' + (r.alloc || []).map(function (a) { return S.LEDGER[a.ledger] + ' ' + a.qty; }).join(', ') + ')'
        : 'Substitute: the reservation of ' + S.spareName(r.spare) + ' is released and ' + qty + ' unit(s) are taken from the available stock above.';
    };
    // Installation required = No (e.g. dealer): hand over to the customer directly – the request closes; no engineer, no installation
    var noInst = S.noInstall(r), cust = function (v) { return v.issueTo === 'CUSTOMER'; };
    U.formModal({
      title: (noInst ? 'Hand over / issue spare · ' : 'Issue spare to engineer · ') + r.id, subtitle: qty + ' × ' + S.spareName(r.spare) + ' for call ' + r.callNo + ' · ' + r.customer,
      intro: noInst ? h('div', { class: 'avail-box warn', style: 'margin-bottom:10px' }, h('strong', null, 'Installation not required. '), 'Choose “Direct customer” to hand the spare over to ' + (r.customer || 'the customer') + ' – the request closes; no engineer, no installation, no faulty return.')
        : h('div', { class: 'small muted', style: 'margin-bottom:10px' }, 'The engineer then records the replacement at site' + (r.returnable === 'No' ? ' (non-returnable – the request closes after replacement).' : '; that creates the “Collect faulty spare” task.')),
      values: { issueTo: noInst ? 'CUSTOMER' : 'ENGINEER', handoverName: r.customer || '', spare: r.spare, engineer: r.engineer || '', ledger: mixed ? 'RESERVED' : (r.alloc && r.alloc[0] && r.alloc[0].ledger) || 'NEW', replacementType: r.replacementType || '' },
      fields: [
        { id: 'callNo', label: 'Ticket No / UID / Case ID', value: r.callNo, disabled: true, required: true },
        { id: 'qty', label: 'Quantity', type: 'number', value: qty, required: true, disabled: true },
        { id: 'issueTo', label: 'Issue to', type: 'select', required: true, placeholder: false, show: function () { return noInst; }, options: [{ value: 'CUSTOMER', label: 'Direct customer (handover · no installation)' }, { value: 'ENGINEER', label: 'Engineer' }] },
        { id: 'handoverName', label: 'Customer / dealer receiving it', required: true, show: cust },
        { id: 'spare', label: 'Spare name', type: 'spare', required: true, full: true, stockBox: true, loc: function () { return r.branch; }, stockNote: reservedNote,
          hint: 'Defaults to the requested spare. Pick an equivalent spare only if issuing a substitute.', dynamic: true },
        { id: 'ledger', label: 'Stock type (New / Repaired)', type: 'select', required: true, full: true, placeholder: false, dynamic: true, options: function (v) {
          var code = v.spare || r.spare, av = S.available(r.branch, code), same = code === r.spare;
          var resv = function (L) { return same ? (r.alloc || []).filter(function (a) { return a.ledger === L; }).reduce(function (x, a) { return x + a.qty; }, 0) : 0; };
          var opts = ['NEW', 'REPAIRED'].map(function (L) { var n = av[L] + resv(L); return { value: L, label: S.LEDGER[L] + ' – ' + n + ' available' + (resv(L) ? ' (incl. ' + resv(L) + ' reserved for this request)' : '') + (n < qty ? ' · not enough' : '') }; });
          if (same && mixed) opts.unshift({ value: 'RESERVED', label: 'As reserved – ' + resvTxt });
          return opts;
        }, hint: function (v) {
          var code = v.spare || r.spare, same = code === r.spare;
          if (v.ledger === 'RESERVED' || (same && ledgers.length === 1 && ledgers[0] === v.ledger)) return same ? 'Issued from the stock reserved for this request (' + resvTxt + ').' : 'Substitute: taken from available stock (New first, then Repaired).';
          return 'The reservation is released and ' + qty + ' unit(s) are taken from available ' + S.LEDGER[v.ledger || 'NEW'] + ' stock.'; } },
        BILLING_FIELD(r), S.priceField(r, function () { return qty; }),
        { id: 'engineer', label: 'Engineer name', type: 'select', options: engs.map(function (e) { return { value: e.empId, label: e.name + ' · ' + e.empId }; }), required: true, show: function (v) { return !cust(v); } },
        { id: 'contact', label: 'Contact (name / phone)', placeholder: 'optional', show: cust },
        { id: 'issueDate', label: 'Issue / handover date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true },
        { id: 'newSerial', label: 'Serial no. of spare issued', placeholder: 'optional' },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: noInst ? 'Hand over / issue' : 'Issue to engineer',
      onSubmit: function (v) { return S.act.issueSpare({ id: r.id, issueTo: cust(v) ? 'CUSTOMER' : 'ENGINEER', handoverName: v.handoverName, contact: v.contact, spare: v.spare, ledger: v.ledger, engineer: v.engineer, issueDate: v.issueDate, newSerial: v.newSerial, replacementType: v.replacementType, chargePrice: v.chargePrice, remarks: v.remarks }); },
      success: function (res, v) { return cust(v) ? 'Handed over to ' + v.handoverName + ' (' + v.replacementType + ') – request closed.' : 'Issued (' + (v.ledger === 'RESERVED' ? resvTxt : S.LEDGER[v.ledger] + ' stock') + ', ' + v.replacementType + '). The engineer records the replacement after installing.'; }
    });
  };
  S.dlg.replace = function (r) {
    var sc = r.issuedSpare || r.spare;
    U.formModal({
      title: 'Record replacement · ' + r.id, subtitle: (r.issuedQty || r.qty) + ' × ' + S.spareName(sc) + ' · call ' + r.callNo + ' · ' + r.customer,
      intro: h('div', { class: 'avail-box ' + (r.returnable === 'No' ? 'ok' : 'warn'), style: 'margin-bottom:10px' }, r.returnable === 'No' ? 'Non-returnable spare – the request closes after this.' : 'Returnable – a “Collect faulty spare” task is created for the old part.'),
      fields: [
        { id: 'receivedDate', label: 'Spare received date (by engineer)', type: 'date', value: r.issueDate || S.todayStr(), maxv: S.todayStr(), required: true, show: function () { return !r.engReceivedDate; }, hint: 'Issued by the branch on ' + U.dt(r.issueDate) + '.' },
        { id: 'installDate', label: 'Spare Replacement Date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true },
        { id: 'spareWorking', label: 'Spare working after replacement?', type: 'select', options: S.SPARE_WORKING, value: 'Working', required: true, placeholder: false, dynamic: true },
        { id: 'workingRemark', label: 'Problem observed', type: 'textarea', required: true, full: true, show: function (v) { return v.spareWorking === 'Not working'; }, placeholder: 'e.g. UPS still on bypass after replacement, same alarm' },
        { id: 'customerSignoff', label: 'Customer sign-off (name / designation)', placeholder: 'optional – e.g. R. Sharma, Branch Manager' },
        { id: 'newSerial', label: 'Serial no. of spare installed', value: r.newSerial || '' },
        { id: 'photo', label: 'Photo (installed spare / signed job sheet)', type: 'photo' },
        { id: 'closureRemark', label: 'Closure remark', type: 'textarea', required: true, full: true, placeholder: 'e.g. UPS tested on load for 2 h, alarm cleared' }],
      submitLabel: 'Spare replaced',
      onSubmit: function (v) {
        var go = function (photo) { return S.act.recordReplacement(Object.assign({}, v, { id: r.id, photo: photo })); };
        return v.photo ? S.uploadPhoto(v.photo, r.id + '-install.jpg').then(go) : go('');
      },
      success: function (res, v) { return (v.spareWorking === 'Not working' ? 'Recorded as NOT working – branch and HO TRCE alerted. ' : '') + (res.status === 'CLOSED' ? 'Replacement recorded – request closed.' : 'Replacement recorded. Return the faulty spare: ' + res.fltIds.join(', ')); }
    });
  };
  // Later update – e.g. the replaced spare stops working a few days after replacement
  S.dlg.spareWorking = function (r) {
    U.formModal({ title: 'Update spare status · ' + r.id, subtitle: S.spareName(r.issuedSpare || r.spare) + ' · replaced ' + U.dt(r.installDate) + ' · now: ' + (r.spareWorking || 'Working'),
      fields: [{ id: 'working', label: 'Spare working?', type: 'select', options: S.SPARE_WORKING, value: r.spareWorking === 'Not working' ? 'Working' : 'Not working', required: true, placeholder: false, dynamic: true },
        { id: 'date', label: 'Since (date)', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true, hint: 'Not before the replacement date ' + U.dt(r.installDate) + '.' },
        { id: 'remarks', label: 'Problem observed / remarks', type: 'textarea', full: true, required: false, hint: function (v) { return v.working === 'Not working' ? 'Required – branch, Branch TRCE and HO TRCE are alerted.' : ''; } }],
      submitLabel: 'Update status', onSubmit: function (v) { return S.act.updateSpareWorking({ id: r.id, working: v.working, date: v.date, remarks: v.remarks }); },
      success: function (res) { return res.working === 'Not working' ? 'Marked not working – alerts sent. Raise a new request on the same call if another spare is needed.' : 'Marked working.'; } });
  };
  S.dlg.returnUnused = function (r) {
    U.formModal({ title: 'Return unused spare · ' + r.id, subtitle: 'Goes back to ' + S.locName(r.branch) + ' available stock', fields: [{ id: 'remarks', label: 'Why was it not used?', type: 'textarea', required: true, full: true }],
      submitLabel: 'Return to branch stock', danger: true, onSubmit: function (v) { return S.act.returnUnused({ id: r.id, remarks: v.remarks }); }, success: 'Spare returned to branch stock; request cancelled.' });
  };
  S.dlg.cancel = function (r) {
    U.formModal({ title: 'Cancel ' + r.id, subtitle: 'Reserved stock goes back to available', fields: [{ id: 'remarks', label: 'Reason', type: 'textarea', required: true, full: true }], submitLabel: 'Cancel request', danger: true,
      onSubmit: function (v) { return S.act.cancelRequest({ id: r.id, remarks: v.remarks }); }, success: r.id + ' cancelled.' });
  };

  /* ---------------- detail drawers ---------------- */
  function hoursTxt(hh) { hh = Math.max(0, hh); return hh < 1 ? Math.round(hh * 60) + ' min' : hh < 48 ? Math.round(hh) + ' h' : Math.round(hh / 24) + ' d'; }
  S.open.request = function (id, tab) {
    var r = S.find('requests', id); if (!r) return U.toast('Request not found', 'err');
    var st = S.state(), u = S.session.user, acts = [], close = function () { dr.close(); };
    var hoMine = u.role === 'HO_ADMIN' || (S.LOC_ROLES.indexOf(u.role) >= 0 && S.worksAt(u, S.reqHoLoc(r)));
    var mine = u.role === 'HO_ADMIN' || (u.role === 'HO_TRCE' && hoMine) || u.branch === r.branch;
    var branchUser = u.role === 'BRANCH_TEAM' || u.role === 'BRANCH_TRCE', store = u.role === 'BRANCH_TEAM';
    if ((u.role === 'HO_TRCE' && hoMine || u.role === 'HO_ADMIN') && r.status === 'PENDING_HO') acts.unshift(h('button', { class: 'btn btn-ghost', onclick: function () { close(); S.dlg.reroute(r); } }, 'Send to another HO'));
    if (u.role === 'HO_TRCE' && hoMine && r.status === 'PENDING_HO') acts.push(h('button', { class: 'btn btn-danger', onclick: function () { close(); S.dlg.decide(r, 'REJECT'); } }, 'Reject'), h('button', { class: 'btn', onclick: function () { close(); S.dlg.decide(r, 'PARTIAL'); } }, 'Partial'), h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.decide(r, 'APPROVE'); } }, 'Approve'));
    if (u.role === 'SPARE_DISPATCHER' && hoMine && S.awaitingDispatch(r)) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.dispatch(r); } }, U.icon('truck'), 'Dispatch'));
    var isEng = u.role === 'ENGINEER' && r.engineer === u.empId;
    var myIssue = r.status === 'ISSUED' && (isEng || (store && mine));
    if (mine && store && (r.status === 'BR_APPROVED' || r.status === 'DELIVERED')) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.issue(r); } }, S.noInstall(r) ? 'Hand over to customer' : 'Issue to engineer'));
    if (myIssue) acts.push(h('button', { class: 'btn btn-ghost', onclick: function () { close(); S.dlg.returnUnused(r); } }, 'Return unused'));
    if (r.status === 'ISSUED' && isEng && !r.engReceivedDate) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.engReceipt(r); } }, 'Confirm receipt'));
    else if (r.status === 'ISSUED' && store && mine && !r.engReceivedDate) acts.push(h('button', { class: 'btn', onclick: function () { close(); S.dlg.engReceipt(r); } }, 'Confirm receipt for engineer'));
    if (myIssue) acts.push(h('button', { class: 'btn ' + (isEng && !r.engReceivedDate ? '' : 'btn-primary'), onclick: function () { close(); S.dlg.replace(r); } }, 'Record replacement'));
    if (mine && store && r.status === 'DISPATCHED' && r.dspId) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.receive(S.find('dispatches', r.dspId)); } }, 'Receive'));
    var canCancel = ['BR_APPROVED', 'PENDING_HO', 'DELIVERED'].concat(S.DISPATCH_WAIT).indexOf(r.status) >= 0 &&
      ((mine && (branchUser || (u.role === 'HO_TRCE' && r.status !== 'BR_APPROVED'))) || ((u.role === 'ENGINEER' || u.role === 'HELPDESK') && r.raisedBy === u.userId));
    if (canCancel) acts.unshift(h('button', { class: 'btn btn-ghost', onclick: function () { close(); S.dlg.cancel(r); } }, 'Cancel request'));
    var canWork = r.installDate && ((isEng || r.raisedBy === u.userId) || (mine && (store || u.role === 'BRANCH_TRCE')) || u.role === 'HELPDESK');
    if (canWork) acts.unshift(h('button', { class: 'btn btn-ghost', onclick: function () { close(); S.dlg.spareWorking(r); } }, 'Update spare status'));
    if (r.spareWorking === 'Not working' && ['ENGINEER', 'BRANCH_TEAM', 'BRANCH_TRCE', 'HELPDESK'].indexOf(u.role) >= 0 && (u.role === 'HELPDESK' || u.branch === r.branch)) acts.push(h('button', { class: 'btn', onclick: function () { close(); S.go('request-new', { callNo: r.callNo, branch: r.branch }); } }, 'Raise new request on call'));
    var pf = S.reqFaulty(r).filter(function (f) { return f.status === 'PENDING_RETURN' && (f.engineer === u.empId || (store && f.branch === u.branch)); });
    if (pf.length) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.returnFaulty(pf[0]); } }, 'Return faulty spare'));

    // related records
    var flts = S.reqFaulty(r);
    var dsps = st.dispatches.filter(function (d) { return d.reqId === r.id; });
    var refs = [r.id].concat(dsps.map(function (d) { return d.id; }), flts.map(function (f) { return f.id; }), flts.map(function (f) { return f.scrapId; }).filter(Boolean));
    var aud = st.txns.filter(function (t) { return refs.some(function (x) { return String(t.ref || '').indexOf(x) >= 0; }); });
    var files = [];
    if (r.attachment) files.push({ name: r.attachmentName || 'Request attachment', url: r.attachment, what: 'Attached when raised' });
    if (r.installPhoto) files.push({ name: r.id + '-replacement.jpg', url: r.installPhoto, what: 'Replacement photo', img: true });
    flts.forEach(function (f) { if (f.photo) files.push({ name: f.id + '.jpg', url: f.photo, what: 'Faulty spare photo · S/N ' + f.oldSerial, img: true }); });
    var legs = dsps.map(function (d) { return { id: d.id, leg: S.locName(d.from) + ' → ' + S.locName(d.to), dir: 'New / repaired spare', courier: d.courier, docket: d.docketNo, sent: d.ts, got: d.receivedDate, status: U.chip(S.DSP_STATUS, d.status), open: function () { close(); S.open.dispatch(d.id); } }; });
    flts.forEach(function (f) {
      if (f.returnDate && f.courier) legs.push({ id: f.id, leg: (f.engineerName || 'Engineer') + ' → ' + (S.isHO(f.returnTo) ? S.hoName(f.returnTo) : 'Branch TRCE ' + f.branch), dir: 'Faulty return', courier: f.courier, docket: f.docketNo, sent: f.dispatchDate || f.returnDate, got: S.isHO(f.returnTo) ? f.hoReceivedDate : f.branchReceivedDate || f.receivedDate, status: U.chip(S.FLT_STATUS, f.status), open: function () { close(); S.open.faulty(f.id); } });
      if (f.sentToHoAt && f.branchVerdict) legs.push({ id: f.id, leg: 'Branch TRCE ' + f.branch + ' → ' + S.hoName(S.fltHoLoc(f)), dir: 'Not repairable at branch', courier: f.courier, docket: f.docketNo, sent: f.sentToHoAt, got: f.hoReceivedDate, status: U.chip(S.FLT_STATUS, f.status), open: function () { close(); S.open.faulty(f.id); } });
    });
    var nx = S.reqNext(r, u), open = ['CLOSED', 'CANCELLED', 'REJECTED'].indexOf(r.status) < 0 || nx.label;
    var sla = S.sla(r);
    var tabs = [['overview', 'Overview'], ['timeline', 'Progress timeline', (r.history || []).length], ['ship', 'Shipments', legs.length], ['repair', 'Repair', flts.length], ['files', 'Attachments', files.length], ['audit', 'Audit trail', aud.length]];
    tab = tab || 'overview';
    var pane = h('div');
    var tabBar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map(function (t) {
      return h('button', { type: 'button', role: 'tab', class: t[0] === tab ? 'on' : '', 'aria-selected': t[0] === tab ? 'true' : 'false', onclick: function () { tab = t[0]; Array.prototype.forEach.call(tabBar.children, function (b, i) { b.className = tabs[i][0] === tab ? 'on' : ''; b.setAttribute('aria-selected', tabs[i][0] === tab); }); draw(); } },
        t[1], t[2] !== undefined ? h('span', { class: 'nav-badge', style: 'margin-left:6px;position:static' }, String(t[2])) : null);
    }));
    function draw() {
      U.clear(pane);
      if (tab === 'overview') pane.appendChild(h('div', { class: 'stack' },
        U.kv([['Spare Request ID', r.grp && S.grpItems(r.grp).length > 1 ? h('span', null, h('a', { href: 'javascript:void 0', class: 'mono', onclick: function () { close(); S.open.group(r.grp); } }, r.grp), ' · item ' + (r.line || 1) + ' of ' + S.grpItems(r.grp).length + (r.splitFrom ? ' (rest of ' + r.splitFrom + ', partial dispatch)' : '')) : S.reqGroupId(r)], ['Ticket No / UID / Case ID', h('a', { href: 'javascript:void 0', onclick: function () { close(); S.open.call(r.callNo); } }, r.callNo)], ['Customer', r.customer], ['Customer category', r.customerCategory], ['Address', r.address],
          ['Spare required for', r.requiredFor], ['FOC / Chargeable', r.replacementType ? r.replacementType + (r.replacementType === 'Chargeable' ? (r.chargePrice ? ' · ₹' + Number(r.chargePrice).toLocaleString('en-IN') + ' per unit' + ((r.issuedQty || r.approvedQty) ? ' · ₹' + (r.chargePrice * (r.issuedQty || r.approvedQty)).toLocaleString('en-IN') + ' total' : '') : ' · price not entered') : '') : ''], ['Installation required', r.installation === 'No' ? 'No – handover only (no engineer, no faulty return)' : 'Yes'],
          ['Handed over to', r.handoverName ? r.handoverName + (r.handoverContact ? ' · ' + r.handoverContact : '') + ' · ' + U.dt(r.handoverDate) + (r.handoverFrom ? ' · from ' + S.locName(r.handoverFrom) : '') : ''], ['Site ID', r.siteId], ['ATM ID', r.atmId], ['Product serial', r.productSerial],
          ['Spare', S.spareName(r.spare) + ' · ' + r.spare], ['Issued spare', r.issuedSpare && r.issuedSpare !== r.spare ? S.spareName(r.issuedSpare) + ' · ' + r.issuedSpare + ' (substitute)' : ''],
          ['Requested', r.qty], ['Approved', r.approvedQty || (r.status === 'PENDING_HO' ? 'awaiting HO' : 0)],
          ['HO approval', r.decidedAt && r.status !== 'REJECTED' ? (r.approvalType === 'PARTIAL' || r.status === 'PARTIAL' ? 'Partially approved' : 'Approved') + ' by ' + (r.decidedByName || r.decidedBy) + ' · ' + U.dtt(r.decidedAt) + (r.approvalRemarks ? ' · ' + r.approvalRemarks : '') : ''],
          ['Dispatched by', r.dispatchedByName ? r.dispatchedByName + ' (Spare Dispatcher) · ' + U.dt(r.dispatchDate || r.dispatchedAt) + (S.dispatchTat(r) !== null ? ' · ' + Math.round(S.dispatchTat(r) * 10) / 10 + ' h after approval' : '') : ''],
          ['Stock', (r.alloc || []).length ? h('span', null, r.alloc.map(function (a) { return h('span', null, U.ltag(a.ledger), ' ' + a.qty + ' @ ' + S.locCode(a.loc) + (a.transit ? ' (in transit)' : ' (reserved)') + '  '); })) : ''],
          ['Fulfilled from', r.source === 'BRANCH' ? 'Branch stock' : S.hoName(S.reqHoLoc(r))], ['HO TRCE location', r.source === 'BRANCH' ? '' : S.hoName(S.reqHoLoc(r)) + ((r.reroutes || []).length ? ' (passed on ' + r.reroutes.length + '×)' : '')], ['Returnable faulty spare', r.returnable],
          ['Branch', S.locName(r.branch)], ['Issue description', r.reason], ['Requirement reason (item)', r.itemReason], ['Item remarks', r.itemRemarks], ['Request remarks', r.requestRemarks], ['Faulty return', S.itemFaultyStatus(r)], ['Raised by', r.raisedByName + (r.raisedByRole ? ' (' + S.ROLES[r.raisedByRole] + ')' : '') + ' · ' + U.dtt(r.ts)],
          ['Tracking', r.tracking ? h('span', { class: 'mono' }, r.tracking) : ''], ['Engineer', r.engineerName], ['Issued on', r.issueDate ? U.dt(r.issueDate) : ''],
          ['Received by engineer', r.engReceivedDate ? U.dt(r.engReceivedDate) : ''], ['Spare replacement date', r.installDate ? U.dt(r.installDate) : ''],
          ['Spare working', r.spareWorking ? h('span', null, U.tone(r.spareWorking === 'Not working' ? 'crit' : 'ok', r.spareWorking), r.spareWorkingDate && r.spareWorkingDate !== r.installDate ? ' since ' + U.dt(r.spareWorkingDate) : '', r.spareWorkingRemark ? h('div', { class: 'small' }, r.spareWorkingRemark) : null) : ''],
          ['Working-status history', (r.workingLog || []).length > 1 ? h('div', { class: 'small' }, r.workingLog.map(function (x) { return h('div', null, U.dt(x.date) + ' · ' + x.working + ' · ' + x.name + (x.remarks ? ' – ' + x.remarks : '')); })) : ''], ['Customer sign-off', r.customerSignoff], ['Closure remark', r.closureRemark],
          ['SLA, spare at engineer', h('span', null, U.slaChip(r), h('span', { class: 'muted small' }, '  target ' + sla.tgt + ' h for ' + r.priority))],
          ['FOC / Chargeable', r.replacementType], ['Dispatched to', r.deliverTo ? S.DELIVER_TO[r.deliverTo] : ''], ['Delivery address', r.deliverTo === 'END_USER' ? r.deliveryAddress : '']])));
      else if (tab === 'timeline') {
        var H = r.history || [];
        var ul = h('ul', { class: 'timeline' });
        H.forEach(function (e, i) {
          var gap = i ? (new Date(e.ts) - new Date(H[i - 1].ts)) / 3600000 : null;
          ul.appendChild(h('li', { class: i === H.length - 1 && open ? 'now' : '' }, h('div', null, h('strong', null, e.action), gap !== null ? h('span', { class: 'tl-gap' }, hoursTxt(gap) + ' after previous') : null),
            e.remarks ? h('div', null, e.remarks) : null, h('div', { class: 'when' }, U.dtt(e.ts) + ' · ' + (e.name || e.user))));
        });
        pane.appendChild(h('div', null, h('div', { class: 'btn-row', style: 'justify-content:flex-end;margin-bottom:6px' }, h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { S.exportMovement(S.activities().filter(function (x) { return x.reqId === r.id; }), 'Spare movement ' + r.id); } }, U.icon('download'), 'Activity (Excel)')), ul, open && nx.label ? h('p', { class: 'muted small', style: 'margin-top:10px' }, 'Waiting with ' + nx.who + ' for ' + hoursTxt((S.clock.now() - new Date((H[H.length - 1] || {}).ts || r.ts)) / 3600000) + ' · next: ' + nx.label + '.') : null));
      } else if (tab === 'ship') {
        pane.appendChild(legs.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
          h('thead', null, h('tr', null, ['Ref', 'Leg', 'Courier', 'Docket', 'Sent', 'Received', 'Status'].map(function (x) { return h('th', null, x); }))),
          h('tbody', null, legs.map(function (l) { return h('tr', { class: 'click', onclick: l.open }, h('td', { class: 'mono' }, l.id), h('td', null, l.leg, h('div', { class: 'small muted' }, l.dir)), h('td', null, l.courier || ''), h('td', { class: 'mono' }, l.docket || ''), h('td', null, U.dt(l.sent)), h('td', null, l.got ? U.dt(l.got) : '—'), h('td', null, l.status)); }))))
          : h('div', { class: 'empty' }, r.source === 'BRANCH' ? 'Served from branch stock – no shipment needed.' : 'Not dispatched yet.'));
      } else if (tab === 'repair') {
        pane.appendChild(flts.length ? h('div', { class: 'stack' }, flts.map(function (f) {
          return h('div', { class: 'panel', style: 'padding:12px 14px' },
            h('div', { class: 'req-head' }, h('a', { href: 'javascript:void 0', class: 'mono', onclick: function () { close(); S.open.faulty(f.id); } }, f.id), U.chip(S.FLT_STATUS, f.status), f.location ? U.tone('mute', S.isHO(f.location) ? S.hoName(f.location) : 'Branch TRCE ' + f.location) : null),
            U.kv([['Faulty serial', f.oldSerial], ['Returned', f.returnDate ? U.dt(f.returnDate) + (S.isHO(f.returnTo) ? ' · straight to ' + S.hoName(f.returnTo) : '') : 'pending'], ['Received by Branch TRCE', f.branchReceivedDate ? U.dt(f.branchReceivedDate) : ''],
              ['Received at ' + S.hoName(S.fltHoLoc(f)), f.hoReceivedDate ? U.dt(f.hoReceivedDate) : ''], ['TRCE engineer', f.assignedToName], ['Repair by', f.technicianName], ['Components', f.componentsReplaced], ['Outcome', f.status === 'REPAIRED' ? 'Repaired ' + U.dt(f.closedAt) : f.status === 'SCRAPPED' ? 'Scrapped ' + U.dt(f.closedAt) : ''], ['Condition', f.condition]]));
        })) : h('div', { class: 'empty' }, r.returnable === 'No' ? 'Non-returnable spare – no faulty part to repair.' : 'The faulty-return task is created when the replacement is recorded.'));
      } else if (tab === 'files') {
        pane.appendChild(files.length ? h('div', { class: 'stack' }, files.map(function (x) { return h('div', null, x.img ? h('img', { class: 'photo-prev', src: x.url, alt: x.what }) : null, h('div', null, h('a', { href: x.url, download: x.name, target: '_blank' }, x.name), h('span', { class: 'muted small' }, ' · ' + x.what))); })) : h('div', { class: 'empty' }, 'No attachments or photos.'));
      } else if (tab === 'audit') {
        pane.appendChild(aud.length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
          h('thead', null, h('tr', null, ['When', 'Event', 'Spare', 'Qty', 'From', 'To', 'By'].map(function (x) { return h('th', null, x); }))),
          h('tbody', null, aud.slice().reverse().map(function (t) { return h('tr', null, h('td', null, U.dtt(t.ts)), h('td', { class: 'mono small' }, t.type), h('td', null, S.spareName(t.spare)), h('td', { class: 'n' }, t.qty), h('td', { class: 'small' }, (t.from.loc || '') + ' ' + (t.from.status || '')), h('td', { class: 'small' }, (t.to.loc || '') + ' ' + (t.to.status || '')), h('td', null, t.userName || t.user)); }))),
          h('div', { class: 'small muted', style: 'padding:6px 2px' }, 'Hash-chained entries; HO Admin can verify the full chain under Audit trail.')) : h('div', { class: 'empty' }, 'No stock movement yet.'));
      }
    }
    draw();
    var head = h('div', { class: 'stack', style: 'gap:10px' },
      h('div', { class: 'req-head' }, U.reqChip(r), r.spareWorking === 'Not working' ? U.tone('crit', 'Spare not working') : null, U.prio(r.priority), U.slaChip(r), h('span', { class: 'call' }, 'Ticket ' + r.callNo + ', ' + r.customer)),
      h('div', { class: 'route-wrap' }, U.route(r), open && nx.label ? h('div', { class: 'waiting' }, 'Next: ', h('b', null, nx.label), h('span', { class: 'muted' }, ' · waiting with ' + nx.who)) : null),
      tabBar, pane);
    var dr = U.drawer(r.id, S.spareName(r.issuedSpare || r.spare) + ' x' + r.qty + ' · ' + S.locName(r.branch), head, acts, true);
  };
  S.dlg.engReceipt = function (r) {
    U.formModal({ title: 'Confirm receipt · ' + r.id, subtitle: (r.issuedQty || r.qty) + ' × ' + S.spareName(r.issuedSpare || r.spare) + (S.isDirect(r) ? ' · sent by HO on ' + U.dt(r.issueDate) + (r.tracking ? ' · tracking ' + r.tracking : '') : ' · issued ' + U.dt(r.issueDate)) + (S.session.user.role === 'BRANCH_TEAM' ? ' · for ' + r.engineerName : ''),
      fields: [{ id: 'receivedDate', label: 'Received date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true, hint: 'The day the spare reached you.' }, { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: 'Confirm receipt', onSubmit: function (v) { return S.act.confirmEngReceipt({ id: r.id, receivedDate: v.receivedDate, remarks: v.remarks }); }, success: 'Receipt confirmed – record the replacement once it is fitted.' });
  };
  /* "Needs your action" cards with the mini tracker */
  S.actionCards = function (rows, emptyText) {
    if (!rows.length) return h('div', { class: 'empty' }, emptyText || 'Nothing waiting on you.');
    return h('div', { class: 'act-grid' }, rows.map(function (r) {
      var nx = S.reqNext(r);
      return h('button', { type: 'button', class: 'act-card', onclick: function () { S.open.request(r.id); } },
        h('div', { class: 't' }, h('span', null, r.id + ', ' + r.customer), U.reqChip(r)),
        h('div', { class: 'd' }, S.spareName(r.issuedSpare || r.spare) + ' x' + (r.issuedQty || r.qty) + '. Next: ', h('b', null, nx.label || '—')),
        U.route(r, true));
    }));
  };

  S.open.dispatch = function (id) {
    var d = S.find('dispatches', id); if (!d) return;
    var u = S.session.user, acts = [];
    var toEng = d.deliverTo === 'ENGINEER' || d.deliverTo === 'END_USER';
    var canRecv = d.status === 'IN_TRANSIT' && !toEng && ((S.isHO(d.to) && u.role === 'HO_TRCE' && S.worksAt(u, d.to)) || (d.to === u.branch && u.role === 'BRANCH_TEAM'));
    if (canRecv) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { dr.close(); S.dlg.receive(d); } }, 'Receive'));
    var dr = U.drawer(d.id, (d.type === 'REQUEST' ? 'Against ' + d.reqId : d.type === 'HO_TRANSFER' ? 'HO-to-HO transfer' : 'Stock transfer') + ' · ' + S.locName(d.from) + ' → ' + S.locName(d.to), h('div', { class: 'stack' },
      h('div', null, U.chip(S.DSP_STATUS, d.status)),
      U.kv([['Dispatched to', d.deliverTo ? S.DELIVER_TO[d.deliverTo] : ''], ['Engineer', toEng ? d.engineerName : ''], ['Delivery address', d.deliveryAddress], ['Contact', d.contact], ['FOC / Chargeable', d.replacementType],
        ['Tracking', h('span', { class: 'mono' }, d.tracking)], ['Courier', d.courier], ['Docket', d.docketNo], ['Dispatched', U.dtt(d.ts) + ' · ' + d.byName], ['Received', d.receivedAt ? U.dt(d.receivedDate || d.receivedAt) + ' · ' + (d.receivedByName || d.receivedBy) + (d.receivedDate ? ' (entered ' + U.dtt(d.receivedAt) + ')' : '') : ''], ['Short', d.shortQty ? d.shortQty + ' unit(s)' : ''], ['Remarks', d.remarks]]),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Spare'), h('th', null, 'Ledger'), h('th', { class: 'n' }, 'Qty'))), h('tbody', null, d.lines.map(function (l) { return h('tr', null, h('td', null, S.spareName(l.spare)), h('td', null, U.ltag(l.ledger)), h('td', { class: 'n' }, l.qty)); })))), acts);
  };
  S.open.call = function (no) {
    var c = S.call(no); if (!c) return U.toast('Ticket ' + no + ' not in the Service Call Master', 'err');
    var u = S.session.user, reqs = S.state().requests.filter(function (r) { return r.callNo === no; });
    var acts = [];
    if (u.role === 'HO_ADMIN' || u.branch === c.branch) acts.push(h('button', { class: 'btn', onclick: function () {
      dr.close();
      U.formModal({ title: 'Update call ' + no, fields: [{ id: 'status', label: 'Call status', type: 'select', options: S.CALL_STATUS, value: c.status, required: true }, { id: 'closeDate', label: 'Closing date', type: 'date', value: S.todayStr(), show: function (v) { return v.status === 'Closed'; } }],
        onSubmit: function (v) { return S.act.updateCall({ ticketNo: no, status: v.status, closeDate: v.closeDate }); }, success: 'Call updated.' });
    } }, 'Update status'));
    if (['BRANCH_TEAM', 'BRANCH_TRCE', 'ENGINEER'].indexOf(u.role) >= 0 && u.branch === c.branch && c.status !== 'Closed') acts.push(h('button', { class: 'btn btn-primary', onclick: function () { dr.close(); S.go('request-new', { callNo: no }); } }, 'Request spare'));
    var dr = U.drawer('Ticket ' + no, c.customer, h('div', { class: 'stack' },
      U.kv([['Status', c.status], ['Branch', S.locName(c.branch)], ['Customer category', c.customerCategory], ['Address', c.address], ['Site ID', c.siteId], ['ATM ID', c.atmId], ['Asset no.', c.assetNo], ['Product model', c.upsModel], ['Product serial', c.serialNo], ['Complaint', c.complaint], ['Opened', U.dt(c.openDate)], ['Closed', U.dt(c.closeDate)], ['Source', c.source]]),
      h('h3', null, 'Spare requests on this call'),
      reqs.length ? h('ul', { class: 'todo' }, reqs.map(function (r) { return h('li', null, h('div', { class: 'what' }, r.grp && r.grp !== r.id ? h('a', { href: 'javascript:void 0', class: 'mono', onclick: function () { dr.close(); S.open.group(r.grp); } }, r.grp) : null, r.grp && r.grp !== r.id ? ' / ' : '', h('a', { href: 'javascript:void 0', onclick: function () { dr.close(); S.open.request(r.id); } }, r.id), ' · ', r.qty + ' × ' + S.spareName(r.spare)), U.reqChip(r)); })) : h('div', { class: 'muted' }, 'None yet.'),
      reqs.length ? h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-sm', onclick: function () { dr.close(); S.go('requests', { call: no }); } }, 'All requests of this call'), h('button', { class: 'btn btn-sm', onclick: function () { S.exportRequests(reqs, 'SIMS call ' + no); } }, U.icon('download'), 'Excel')) : null,
      S.dfrAll().filter(function (d) { return d.callNo === no && S.dfrVisible(d); }).length ? h('div', { class: 'small' }, 'Direct repair: ', S.dfrAll().filter(function (d) { return d.callNo === no && S.dfrVisible(d); }).map(function (d, i) { return h('span', null, i ? ', ' : '', h('a', { href: 'javascript:void 0', onclick: function () { dr.close(); S.open.dfr(d.id); } }, d.id), ' (' + S.dfrStatus(d).label + ')'); })) : null), acts);
  };

  /* ---------------- Raise request ----------------
     1.3.0 (Enhancement 6): common call details once, then a "Spare details" table – several spares under one
     Spare Request ID; each spare is an item routed on its own (branch stock → approved at once, else HO TRCE). */
  S.views['request-new'] = function (el, p) {
    var u = S.session.user, st = S.state(), isHD = u.role === 'HELPDESK';
    var v = { priority: 'P2', callNo: p.callNo || '', requiredFor: 'UPS', installation: 'Yes', branch: isHD ? (p.branch || '') : u.branch };
    var formKey = 'F' + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36);   // one submission per form (duplicate guard)
    var rows = [], seq = 0;
    function addRow(spare, qty) { var k = seq++; rows.push(k); v['it_spare_' + k] = spare || ''; v['it_qty_' + k] = qty || 1; v['it_ret_' + k] = 'Yes'; v['it_reason_' + k] = ''; v['it_rem_' + k] = ''; return k; }
    addRow(p.spare, p.qty);
    var defHo = function () { var b = S.branch(isHD ? v.branch : u.branch); return (b && S.isHO(b.hoLoc)) ? b.hoLoc : S.HO; };
    v.hoLoc = p.hoLoc || defHo();
    var branchOf = function () { return isHD ? v.branch : u.branch; };
    el.appendChild(S.pageHead('Raise spare request', isHD ? 'For any branch. Add every spare the call needs – each spare in branch stock is reserved at once for the branch store to issue; the others go to HO TRCE.'
      : 'Against a service call at ' + S.locName(u.branch) + '. Add every spare the call needs under one request – spares in branch stock are approved and reserved instantly; the others go to HO TRCE.'));
    var err = h('div', { class: 'err-box', hidden: true });
    var avail = h('div', { class: 'avail-box' }, 'Choose the spares to check availability.');
    var grid = h('div', { class: 'form-grid' }), grid2 = h('div', { class: 'form-grid' }), itemsBox = h('div', { class: 'items-box' });
    function openCalls() { return st.calls.filter(function (c) { return c.branch === branchOf() && c.status !== 'Closed'; }).slice(-200).reverse(); }
    function fillFromCall() {
      var c = S.call(String(v.callNo || '').trim());
      if (c && (!isHD || !v.branch || c.branch === v.branch)) {
        if (isHD) v.branch = c.branch;
        v.customer = c.customer; v.siteId = c.siteId || ''; v.atmId = c.atmId || ''; v.productSerial = c.serialNo; v.complaint = c.complaint;
        if (c.customerCategory) v.customerCategory = c.customerCategory; if (c.address) v.address = c.address;
        return true;
      }
    }
    if (v.callNo) fillFromCall();
    var opt = function (a) { return a.map(function (x) { return { value: x, label: x }; }); };
    var fields = [
      { id: 'branch', label: 'Branch', type: 'select', required: true, show: function () { return isHD; }, options: st.branches.filter(function (b) { return b.active !== false; }).map(function (b) { return { value: b.code, label: b.code + ' · ' + b.name }; }) },
      { id: 'callNo', label: 'Ticket No / UID / Case ID', required: true, list: function () { return openCalls().map(function (c) { return { value: c.ticketNo, label: c.customer + ' · ' + c.status }; }); }, hint: 'Pick an open call or type a new one – new calls are added to the Service Call Master. One call can have several spares and several requests.' },
      { id: 'customer', label: 'Customer name', required: true },
      { id: 'customerCategory', label: 'Customer category', type: 'select', options: opt(S.CUSTOMER_CATEGORY), required: true },
      { id: 'address', label: 'Customer address', full: true, max: 300 },
      { id: 'siteId', label: 'Site ID' },
      { id: 'atmId', label: 'ATM ID', placeholder: 'for ATM sites' },
      { id: 'productSerial', label: 'Product serial number' },
      { id: 'requiredFor', label: 'Spare required for', type: 'select', options: opt(S.REQUIRED_FOR), required: true, placeholder: false },
      { id: 'priority', label: 'Priority', type: 'select', options: Object.keys(S.PRIORITY).map(function (k) { return { value: k, label: S.PRIORITY[k] }; }), required: true, placeholder: false }];
    var fields2 = [
      { id: 'hoLoc', label: 'HO TRCE (if the branch has no stock)', type: 'select', options: S.hoOptions(), required: true, placeholder: false, hint: 'The HO TRCE location that approves and dispatches the spares the branch cannot serve. HO TRCE may pass single items to another HO location.' },
      { id: 'installation', label: 'Installation required', type: 'select', options: [{ value: 'Yes', label: 'Yes – engineer installs it at site' }, { value: 'No', label: 'No – handover only (e.g. dealer)' }], required: true, placeholder: false,
        hint: function () { return v.installation === 'No' ? 'The spares are handed over to the customer (Direct customer) and the items close – no engineer, no installation, no faulty return.' : ''; } },
      { id: 'reason', label: 'Issue description / reason', type: 'textarea', required: true, full: true, placeholder: 'e.g. UPS on bypass, power PCB burnt after surge' },
      { id: 'requestRemarks', label: 'Request remarks (optional)', type: 'textarea', full: true, placeholder: 'Anything the approver or the branch store should know' },
      { id: 'attachment', label: 'Attachment (photo / PDF)', type: 'file', full: true, required: true, hint: 'Mandatory – photo of the faulty part / site, or the call PDF.' }];
    var rendering = false;
    function renderGrid(target, list) {
      U.clear(target);
      list.forEach(function (f) {
        if (f.show && !f.show(v)) return;
        target.appendChild(U.field(f, v, function (fid) {
          var redo = fid === 'branch' || fid === 'requiredFor' || fid === 'installation';
          if (fid === 'branch') v.hoLoc = defHo();
          if (fid === 'callNo') { var before = v.customer + '|' + v.branch; fillFromCall(); redo = before !== v.customer + '|' + v.branch; }
          if (redo) setTimeout(function () { render(); }, 0);
          updateAvail();
        }));
      });
    }
    function render() {
      if (rendering) return;
      rendering = true;
      try { U.keepPlace(form || grid, function () { renderGrid(grid, fields); renderGrid(grid2, fields2); renderItems(); }); } finally { rendering = false; }
    }
    // a line under each spare: code + category (auto) and where it will come from
    function itemInfo(k) {
      var sc = v['it_spare_' + k], b = branchOf(), sp = S.spare(sc);
      if (!sp) return h('div', { class: 'small muted' }, 'Spare code and category fill in when you pick the spare.');
      var a = b ? S.available(b, sc) : { total: 0, NEW: 0, REPAIRED: 0 }, q = Math.max(1, +v['it_qty_' + k] || 1);
      var dupe = rows.filter(function (x) { return x !== k && v['it_spare_' + x] === sc; }).length;
      return h('div', { class: 'small item-info' }, h('span', { class: 'mono' }, sp.code), sp.partNo && sp.partNo !== sp.code ? ' · P/N ' + sp.partNo : '', ' · ', sp.category || 'Uncategorised', ' · ',
        a.total >= q ? h('span', { class: 'ok-t' }, 'branch stock ' + a.total + ' – approved instantly') : h('span', { class: 'warn-t' }, 'branch stock ' + a.total + ' – goes to ' + S.hoName(v.hoLoc) + ' for approval'),
        dupe ? h('span', { class: 'warn-t' }, ' · added twice – rows are combined') : '');
    }
    function renderItems() {
      U.clear(itemsBox);
      var noInst = v.installation === 'No';
      itemsBox.appendChild(h('div', { class: 'items-head' }, h('h3', null, 'Spare details'), h('span', { class: 'small muted' }, rows.length + ' spare item' + (rows.length === 1 ? '' : 's') + ' · one Spare Request ID')));
      rows.forEach(function (k, i) {
        var info = h('div'), refresh = function () { U.clear(info).appendChild(itemInfo(k)); updateAvail(); };
        var pick = U.field({ id: 'it_spare_' + k, label: 'Spare name', type: 'spare', required: true, loc: branchOf, productLine: function () { return v.requiredFor; } }, v, function () { refresh(); });
        var qty = U.field({ id: 'it_qty_' + k, label: 'Required qty', type: 'number', min: 1, required: true }, v, refresh);
        var ret = noInst ? h('div', { class: 'field' }, h('label', null, 'Returnable'), h('div', { class: 'small muted', style: 'padding-top:9px' }, 'No – handover')) : U.field({ id: 'it_ret_' + k, label: 'Returnable', type: 'select', placeholder: false, required: true, options: [{ value: 'Yes', label: 'Yes – faulty comes back' }, { value: 'No', label: 'No' }] }, v);
        var rm = h('button', { type: 'button', class: 'btn btn-ghost btn-sm item-rm', title: 'Remove this spare', 'aria-label': 'Remove spare ' + (i + 1), disabled: rows.length === 1, onclick: function () { rows.splice(rows.indexOf(k), 1); U.keepPlace(itemsBox, renderItems); updateAvail(); } }, '✕');
        var reason = U.field({ id: 'it_reason_' + k, label: 'Requirement reason', placeholder: 'optional' }, v);
        var rem = U.field({ id: 'it_rem_' + k, label: 'Remarks', placeholder: 'optional' }, v);
        refresh();
        itemsBox.appendChild(h('div', { class: 'item-row', 'data-row': String(i + 1) }, h('div', { class: 'item-no' }, String(i + 1)), h('div', { class: 'item-main' }, pick, info), qty, ret, rm, h('div', { class: 'item-more' }, reason, rem)));
      });
      itemsBox.appendChild(h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn', id: 'add-spare', disabled: rows.length >= S.REQ_MAX_ITEMS, onclick: function () { var k = addRow(); renderItems(); updateAvail(); var e = document.getElementById('f_it_spare_' + k); if (e) e.focus(); } }, U.icon('plus'), 'Add another spare'),
        rows.length >= S.REQ_MAX_ITEMS ? h('span', { class: 'small muted' }, 'At most ' + S.REQ_MAX_ITEMS + ' spares per request.') : null));
    }
    function itemsOut() { return rows.map(function (k) { return { spare: v['it_spare_' + k], qty: v['it_qty_' + k], returnable: v.installation === 'No' ? 'No' : v['it_ret_' + k], reason: v['it_reason_' + k], remarks: v['it_rem_' + k] }; }).filter(function (x) { return x.spare || (x.qty && String(x.qty) !== '1'); }); }
    function updateAvail() {
      var b = branchOf(), list = itemsOut().filter(function (x) { return S.spare(x.spare); });
      if (!b) { avail.className = 'avail-box'; avail.textContent = 'Choose the branch first.'; return; }
      if (!list.length) { avail.className = 'avail-box'; avail.textContent = 'Choose the spares to check availability.'; return; }
      var local = list.filter(function (x) { return S.available(b, x.spare).total >= Math.max(1, +x.qty || 1); }), ho = list.length - local.length;
      U.clear(avail);
      avail.className = 'avail-box ' + (ho ? 'warn' : 'ok');
      // HO stock is never shown to branch users – the selected HO TRCE checks it when approving
      avail.appendChild(h('div', null, h('strong', null, list.length + ' spare item(s): '), local.length + ' from ' + S.locName(b) + ' stock (approved instantly)' + (ho ? ' · ' + ho + ' to ' + S.hoName(v.hoLoc) + ' for approval – email + Teams alert to that HO TRCE, the Branch TRCE and the branch store.' : '.')));
    }
    render(); updateAvail();
    var submit = h('button', { class: 'btn btn-primary', type: 'submit' }, U.icon('send'), 'Submit request');
    var busy = false;
    var form = h('form', { class: 'panel', novalidate: true, onsubmit: function (e) {
      e.preventDefault(); err.hidden = true;
      if (busy) return;
      try {
        busy = true; submit.disabled = true;
        var payload = Object.assign({}, v, { items: itemsOut(), clientKey: formKey });
        S.dry.raiseRequest(payload);   // check everything first, then upload the attachment, then save
        var fail = function (ex) { busy = false; submit.disabled = false; err.textContent = ex.message; err.hidden = false; window.scrollTo(0, 0); };
        var ext = /^data:application\/pdf/.test(v.attachment) ? '.pdf' : '.jpg';
        submit.textContent = 'Saving…';
        S.uploadPhoto(v.attachment, 'Request-' + String(v.callNo).replace(/[^A-Za-z0-9-]/g, '_') + '-' + Date.now() + ext).catch(function () { return v.attachment; }).then(function (url) {
          try { done(S.act.raiseRequest(Object.assign(payload, { attachment: url }))); } catch (ex) { submit.textContent = 'Submit request'; fail(ex); }
        });
      } catch (ex) { busy = false; submit.disabled = false; err.textContent = ex.message; err.hidden = false; window.scrollTo(0, 0); }
      function done(res) {
        var n = res.items.length;
        U.toast(res.grp + (n > 1 ? ' raised with ' + n + ' spares – ' + res.local + ' from branch stock, ' + res.escalated + ' to ' + S.hoName(v.hoLoc) + '.' : ' (item ' + res.id + ')' + (res.status === 'BR_APPROVED' ? ' approved from branch stock – branch store will issue it.' : ' sent to ' + S.hoName(v.hoLoc) + ' for approval.')), 'ok');
        S.go('requests'); setTimeout(function () { S.open.group(res.grp); }, 60);
      }
    } }, h('div', { class: 'panel-b stack' }, err, grid, itemsBox, grid2, avail, h('div', { class: 'btn-row' }, submit, h('a', { class: 'btn btn-ghost', href: '#requests' }, 'Cancel'))));
    el.appendChild(form);
  };

  /* ---------------- Requests register ----------------
     1.3.0: "By request" = one row per Spare Request ID (totals of its items); "By spare item" = one row per item. */
  var reqFilter = 'open', reqView = 'item';   // 1.3.2: "By spare item" first; "By request" one click away
  var CLOSED_ST = ['CLOSED', 'CANCELLED', 'REJECTED'];
  S.itemPending = function (r) { return CLOSED_ST.indexOf(r.status) >= 0 && r.status !== 'CLOSED' ? 0 : Math.max(0, (r.qty || 0) - S.itemReceived(r)); };
  S.itemDispatchStatus = function (r) {
    if (r.source === 'BRANCH') return r.status === 'BR_APPROVED' ? 'Reserved at branch' : CLOSED_ST.indexOf(r.status) >= 0 && r.status !== 'CLOSED' ? '' : 'From branch stock';
    var d = S.state().dispatches.filter(function (x) { return x.reqId === r.id; });
    if (!d.length) return S.awaitingDispatch(r) ? 'Pending dispatch' : r.status === 'PENDING_HO' ? 'Awaiting approval' : '';
    return d.map(function (x) { return x.id + ' ' + S.DSP_STATUS[x.status].label; }).join('; ');
  };
  S.itemReceiptStatus = function (r) {
    var got = S.itemReceived(r), q = r.qty || 0;
    if (r.status === 'CANCELLED' || r.status === 'REJECTED') return '';
    if (r.deliverTo === 'CUSTOMER' && r.status === 'CLOSED') return 'Handed over to customer';
    if (!got) return r.status === 'DISPATCHED' || (r.status === 'ISSUED' && S.isDirect(r)) ? 'In transit' : 'Not received';
    return got >= q ? 'Received' : 'Partially received (' + got + ' of ' + q + ')';
  };
  // Excel: sheet 1 Request summary (one row per Spare Request ID), sheet 2 Item details (one row per spare item)
  S.exportRequests = function (items, name) {
    var gids = [], seen = {};
    items.forEach(function (r) { var g = S.reqGroupId(r); if (!seen[g]) { seen[g] = 1; gids.push(g); } });
    var sum = gids.map(function (g) { var x = S.grpSummary(g); return [g, x.callNo, (x.ts || '').slice(0, 10), x.branch, x.customer, x.first.customerCategory, x.priority, x.first.raisedByName, x.engineerName || '', x.count, x.reqQty, x.aprQty, x.dspQty, x.rcvQty, x.status.label, x.openItems]; });
    var det = items.map(function (r) {
      var rej = r.status === 'REJECTED' ? ((r.history || []).filter(function (e) { return /Rejected/.test(e.action); }).slice(-1)[0] || {}).remarks || '' : '';
      return [S.reqGroupId(r), r.id, r.line || 1, r.callNo, (r.ts || '').slice(0, 10), r.branch, r.customer, r.customerCategory, r.priority, r.raisedByName, r.engineerName || '', r.spare, S.spareName(r.spare), (S.spare(r.spare) || {}).category || '',
        r.qty, S.itemApproved(r), S.itemDispatched(r), S.itemReceived(r), S.itemPending(r), S.REQ_STATUS[S.reqStatusKey(r)].label, r.source === 'BRANCH' ? 'Branch stock' : S.locCode(S.reqHoLoc(r)),
        S.itemDispatchStatus(r), S.itemReceiptStatus(r), S.itemFaultyStatus(r), r.returnable, r.installation || 'Yes', r.decidedByName || '', r.decidedAt ? r.decidedAt.slice(0, 10) : '', rej, r.itemReason || '', r.itemRemarks || '', r.splitFrom ? 'Split from ' + r.splitFrom + ' (partial dispatch)' : ''];
    });
    return U.exportWorkbook(name || 'SIMS Spare requests', [
      { name: 'Request summary', note: 'One row per Spare Request ID (SR-…). Quantities are totals of its spare items. Older single-spare requests are their own Spare Request ID.', head: ['Spare Request ID', 'Ticket No / UID / Case ID', 'Raised', 'Branch', 'Customer', 'Customer category', 'Priority', 'Raised by', 'Engineer', 'Spare items', 'Requested qty', 'Approved qty', 'Dispatched qty', 'Received qty', 'Overall status', 'Open items'], rows: sum },
      { name: 'Item details', note: 'One row per spare item (Request Item ID REQ-…). Approval, dispatch, receipt and faulty return are tracked per item.', head: ['Spare Request ID', 'Request Item ID', 'Line', 'Ticket No / UID / Case ID', 'Raised', 'Branch', 'Customer', 'Customer category', 'Priority', 'Raised by', 'Engineer', 'Spare code', 'Spare name', 'Spare category', 'Requested', 'Approved', 'Dispatched', 'Received', 'Pending', 'Item status', 'Source', 'Dispatch status', 'Receipt status', 'Faulty return status', 'Returnable', 'Installation', 'Approved by', 'Approved on', 'Rejection remarks', 'Requirement reason', 'Item remarks', 'Note'], rows: det }]);
  };
  S.views.requests = function (el, prm) {
    var u = S.session.user, st = S.state(), scope = S.scopeFilter(u);
    if (S.routeFresh) reqView = prm && prm.view === 'grp' ? 'grp' : 'item';   // every visit from the menu starts "By spare item"
    var all = st.requests.filter(scope).slice().reverse();
    var F = {
      open: ['Open', function (r) { return CLOSED_ST.indexOf(r.status) < 0; }],
      PENDING_HO: ['Pending HO', function (r) { return r.status === 'PENDING_HO'; }],
      transit: ['Approved / in transit', function (r) { return S.awaitingDispatch(r) || r.status === 'DISPATCHED'; }],
      ready: ['Ready to issue', function (r) { return r.status === 'BR_APPROVED' || r.status === 'DELIVERED'; }],
      ISSUED: ['With engineer', function (r) { return r.status === 'ISSUED'; }],
      INSTALLED: ['Awaiting faulty', function (r) { return r.status === 'INSTALLED'; }],
      closed: ['Closed', function (r) { return CLOSED_ST.indexOf(r.status) >= 0; }],
      all: ['All', function () { return true; }]
    };
    var br = '', callQ = (prm && prm.call) || '';
    var canRaise = ['BRANCH_TEAM', 'BRANCH_TRCE', 'ENGINEER', 'HELPDESK'].indexOf(u.role) >= 0;
    el.appendChild(S.pageHead(u.role === 'ENGINEER' ? 'My spare requests' : 'Spare requests', (u.role === 'ENGINEER' ? 'Requests you raised or spares issued to you.' : u.role.indexOf('BRANCH') === 0 ? 'Requests raised at ' + S.locName(u.branch) + '.' : 'All branch requests, newest first.') + ' One Spare Request ID can hold several spares – each spare item is approved, dispatched and received on its own.', canRaise ? [h('a', { class: 'btn btn-primary', href: '#request-new' }, U.icon('plus'), 'Raise request')] : null));
    var seg = h('div', { class: 'seg', role: 'tablist' });
    var viewSeg = h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Show' });
    var brSel = (u.role.indexOf('HO') === 0 || u.role === 'HELPDESK') ? h('select', { class: 'input', 'aria-label': 'Branch', onchange: function () { br = brSel.value; draw(); } }, h('option', { value: '' }, 'All branches'), st.branches.map(function (b) { return h('option', { value: b.code }, b.code + ' · ' + b.name); })) : null;
    var callIn = h('input', { class: 'input', id: 'req-call', placeholder: 'Ticket No / UID / Case ID', 'aria-label': 'Ticket No / UID / Case ID', value: callQ, style: 'max-width:190px', oninput: function () { callQ = callIn.value.trim(); clearTimeout(callIn._t); callIn._t = setTimeout(draw, 200); } });
    var holder = h('div', { class: 'panel' });
    el.appendChild(h('div', { class: 'filters', style: 'margin-bottom:12px' }, viewSeg, seg, brSel, callIn));
    el.appendChild(holder);
    var expBtn = function (rows) { return h('button', { class: 'btn btn-sm', type: 'button', title: 'Excel: Request summary + Item details', onclick: function () { S.exportRequests(rows, 'SIMS Spare requests ' + S.todayStr()); } }, U.icon('download'), 'Summary + items (Excel)'); };
    function base(r) { return (!br || r.branch === br) && (!callQ || String(r.callNo).toLowerCase().indexOf(callQ.toLowerCase()) >= 0); }
    function draw() {
      U.clear(viewSeg);
      [['item', 'By spare item'], ['grp', 'By request']].forEach(function (x) { viewSeg.appendChild(h('button', { class: reqView === x[0] ? 'on' : '', onclick: function () { reqView = x[0]; draw(); } }, x[1])); });
      var items = all.filter(base);
      var groups = [], gmap = {};
      items.forEach(function (r) { var g = S.reqGroupId(r); if (!gmap[g]) { gmap[g] = []; groups.push(g); } gmap[g].push(r); });
      var gPass = function (g, k) { var its = gmap[g]; if (k === 'open') return its.some(F.open[1]); if (k === 'closed') return its.every(F.closed[1]); return its.some(F[k][1]); };
      U.clear(seg);
      Object.keys(F).forEach(function (k) { var n = reqView === 'grp' ? groups.filter(function (g) { return gPass(g, k); }).length : items.filter(F[k][1]).length; seg.appendChild(h('button', { class: reqFilter === k ? 'on' : '', onclick: function () { reqFilter = k; draw(); } }, F[k][0], h('span', { class: 'cnt' }, n))); });
      if (reqView === 'grp') {
        var rows = groups.filter(function (g) { return gPass(g, reqFilter); }).map(function (g) { return S.grpSummary(g); });
        var itemRows = [].concat.apply([], rows.map(function (x) { return x.items; }));
        U.clear(holder).appendChild(U.grid({ rows: rows, onRow: function (x) { S.open.group(x.id); }, exportName: 'Spare requests – summary', tools: expBtn(itemRows), placeholder: 'Filter by request, call, customer, spare…', columns: [
          { label: 'P', key: 'priority', render: function (x) { return U.prio(x.priority); } },
          { label: 'Request ID', key: 'id', cls: 'mono nowrap' }, { label: 'Raised', key: 'ts', render: function (x) { return h('span', { class: 'nowrap' }, U.dt(x.ts)); }, exp: function (x) { return (x.ts || '').slice(0, 10); } },
          { label: 'Ticket No / UID / Case ID', key: 'callNo', cls: 'mono' }, { label: 'Branch', key: 'branch' }, { label: 'Customer', key: 'customer' },
          { label: 'HO TRCE', value: function (x) { return x.items.filter(function (r) { return r.source !== 'BRANCH'; }).map(function (r) { return S.locCode(S.reqHoLoc(r)); }).filter(function (l, i, a) { return a.indexOf(l) === i; }).join(', '); }, cls: 'nowrap' },
          { label: 'Engineer / raised by', value: function (x) { return x.engineerName || x.raisedByName || ''; } },
          { label: 'Spares', value: function (x) { return x.items.map(function (r) { return r.qty + ' × ' + S.spareName(r.spare); }).join('; '); }, render: function (x) { return h('div', { class: 'cell-wrap small' }, x.items.slice(0, 3).map(function (r) { return h('div', null, r.qty + ' × ' + S.spareName(r.spare)); }), x.items.length > 3 ? h('div', { class: 'muted' }, '+ ' + (x.items.length - 3) + ' more') : null); } },
          { label: 'Items', key: 'count', num: true }, { label: 'Req qty', key: 'reqQty', num: true }, { label: 'Apr qty', key: 'aprQty', num: true }, { label: 'Dsp qty', key: 'dspQty', num: true }, { label: 'Rcv qty', key: 'rcvQty', num: true, noShow: true },
          { label: 'Item IDs', value: function (x) { return x.items.map(function (r) { return r.id; }).join(' '); }, noShow: true },
          { label: 'Overall status', value: function (x) { return x.status.label; }, render: function (x) { return U.tone(x.status.tone, x.status.label); } },
          { label: 'Age', value: function (x) { return age(x.ts); }, sortv: function (x) { return x.ts; }, cls: 'nowrap' }] }));
        return;
      }
      var irows = items.filter(F[reqFilter][1]);
      U.clear(holder).appendChild(U.grid({ rows: irows, onRow: function (r) { S.open.request(r.id); }, exportName: 'Spare requests – items', tools: expBtn(irows), placeholder: 'Filter by call, customer, spare…', columns: [
        { label: 'P', key: 'priority', render: function (r) { return U.prio(r.priority); } },
        { label: 'Request ID', value: function (r) { return S.reqGroupId(r); }, cls: 'mono nowrap' },
        { label: 'Item', key: 'id', cls: 'mono nowrap' }, { label: 'Raised', key: 'ts', render: function (r) { return h('span', { class: 'nowrap' }, U.dt(r.ts)); }, exp: function (r) { return r.ts.slice(0, 10); } },
        { label: 'Branch', key: 'branch' }, { label: 'HO TRCE', value: function (r) { return r.source === 'BRANCH' ? '' : S.locCode(S.reqHoLoc(r)); }, cls: 'nowrap' }, { label: 'Ticket No / UID / Case ID', key: 'callNo', cls: 'mono' }, { label: 'Customer', key: 'customer' }, { label: 'Category', key: 'customerCategory', noShow: true },
        { label: 'For', key: 'requiredFor', noShow: true }, { label: 'Spare', value: function (r) { return S.spareName(r.spare); } }, { label: 'Qty', key: 'qty', num: true },
        { label: 'Approved', value: S.itemApproved, num: true, noShow: true }, { label: 'Dispatched', value: S.itemDispatched, num: true, noShow: true }, { label: 'Received', value: S.itemReceived, num: true, noShow: true }, { label: 'Pending', value: S.itemPending, num: true, noShow: true },
        { label: 'Site ID', key: 'siteId', noShow: true }, { label: 'ATM ID', key: 'atmId', noShow: true }, { label: 'Returnable', key: 'returnable', noShow: true }, { label: 'Installation', value: function (r) { return r.installation === 'No' ? 'No (handover)' : 'Yes'; }, noShow: true }, { label: 'Engineer', key: 'engineerName', noShow: true },
        { label: 'Status', value: function (r) { return S.REQ_STATUS[S.reqStatusKey(r)].label; }, render: function (r) { return U.reqChip(r); } },
        { label: 'Progress', nosort: true, noExport: true, render: function (r) { return U.route(r, true); } },
        { label: 'Next step', value: function (r) { var n = S.reqNext(r); return n.label ? n.label + ' – ' + n.who : ''; }, noShow: true },
        { label: 'Faulty return', value: S.itemFaultyStatus, noShow: true },
        { label: 'SLA', value: function (r) { return S.sla(r).label; }, render: function (r) { return U.slaChip(r); } },
        { label: 'Spare working', value: function (r) { return r.spareWorking || ''; }, render: function (r) { return r.spareWorking === 'Not working' ? U.tone('crit', 'Not working') : r.spareWorking ? h('span', { class: 'small muted' }, 'Working') : ''; } },
        { label: 'Age', value: function (r) { return age(r.ts); }, sortv: function (r) { return r.ts; }, cls: 'nowrap' }] }));
    }
    draw();
  };

  /* one Spare Request ID with all its items */
  S.open.group = function (g) {
    var items = S.grpItems(g); if (!items.length) { var r1 = S.find('requests', g); if (r1) return S.open.request(r1.id); return U.toast('Request not found', 'err'); }
    var x = S.grpSummary(g), r0 = x.first, u = S.session.user, acts = [], close = function () { dr.close(); };
    if (['BRANCH_TEAM', 'BRANCH_TRCE', 'ENGINEER'].indexOf(u.role) >= 0 && u.branch === r0.branch && (S.call(r0.callNo) || {}).status !== 'Closed') acts.push(h('button', { class: 'btn', onclick: function () { close(); S.go('request-new', { callNo: r0.callNo }); } }, U.icon('plus'), 'More spares on this call'));
    acts.push(h('button', { class: 'btn btn-ghost', onclick: function () { S.exportRequests(items, 'SIMS ' + g); } }, U.icon('download'), 'Excel'));
    var tbl = h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl grp-items' },
      h('thead', null, h('tr', null, ['#', 'Item', 'Spare', 'Req', 'Apr', 'Dsp', 'Rcv', 'Pend', 'Status · next step'].map(function (t, i) { return h('th', { class: i >= 3 && i <= 7 ? 'n' : '', title: ['', 'Request Item ID', '', 'Requested', 'Approved', 'Dispatched', 'Received', 'Pending', ''][i] }, t); }))),
      h('tbody', null, items.map(function (r) {
        var nx = S.reqNext(r);
        return h('tr', { class: 'click', onclick: function () { close(); S.open.request(r.id); } }, h('td', null, String(r.line || 1)), h('td', { class: 'mono nowrap' }, r.id),
          h('td', null, h('div', { class: 'cell-wrap' }, S.spareName(r.issuedSpare || r.spare)), h('div', { class: 'small muted' }, (r.source === 'BRANCH' ? 'Branch stock' : S.hoName(S.reqHoLoc(r))) + (r.splitFrom ? ' · rest of ' + r.splitFrom : ''))),
          h('td', { class: 'n' }, r.qty), h('td', { class: 'n' }, S.itemApproved(r)), h('td', { class: 'n' }, S.itemDispatched(r)), h('td', { class: 'n' }, S.itemReceived(r)), h('td', { class: 'n' }, S.itemPending(r)),
          h('td', null, U.reqChip(r), h('div', { class: 'small' }, nx.label ? 'Next: ' + nx.label + ' – ' + nx.who : ''), S.itemFaultyStatus(r) ? h('div', { class: 'small muted' }, 'Faulty return: ' + S.itemFaultyStatus(r)) : null));
      }))));
    var hist = [].concat.apply([], items.map(function (r) { return (r.history || []).map(function (e) { return Object.assign({ item: r.id }, e); }); })).sort(function (a, b) { return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0; });
    var body = h('div', { class: 'stack' },
      h('div', { class: 'req-head' }, U.tone(x.status.tone, x.status.label), U.prio(x.priority), h('span', { class: 'call' }, 'Ticket ' + x.callNo + ', ' + x.customer)),
      h('div', { class: 'kpi-strip small' }, x.count + ' spare item(s) · requested ' + x.reqQty + ' · approved ' + x.aprQty + ' · dispatched ' + x.dspQty + ' · received ' + x.rcvQty),
      U.kv([['Ticket No / UID / Case ID', h('a', { href: 'javascript:void 0', onclick: function () { close(); S.open.call(x.callNo); } }, x.callNo)], ['Customer', x.customer + (r0.customerCategory ? ' · ' + r0.customerCategory : '')], ['Branch', S.locName(x.branch)],
        ['Raised by', r0.raisedByName + (r0.raisedByRole ? ' (' + S.ROLES[r0.raisedByRole] + ')' : '') + ' · ' + U.dtt(r0.ts)], ['Installation required', r0.installation === 'No' ? 'No – handover only' : 'Yes'], ['Issue description', r0.reason], ['Request remarks', r0.requestRemarks]]),
      h('h3', null, 'Spare items'), tbl,
      h('h3', null, 'Item-wise history'), h('ul', { class: 'timeline' }, hist.map(function (e) { return h('li', null, h('div', null, h('strong', null, e.action), h('span', { class: 'tl-gap mono' }, e.item)), e.remarks ? h('div', null, e.remarks) : null, h('div', { class: 'when' }, U.dtt(e.ts) + ' · ' + (e.name || e.user))); })));
    var dr = U.drawer(g, x.count + ' spare item(s) · ' + S.locName(x.branch), body, acts, true);
  };

  /* ---------------- HO approvals ---------------- */
  S.views.approvals = function (el) {
    var st = S.state(), u = S.session.user, my = S.hoLocOf(u), mine = S.hoLocsOf(u), multi = u.role === 'HO_ADMIN' || mine.length > 1;
    var best = function (r) { return Math.max.apply(null, (u.role === 'HO_ADMIN' ? [S.reqHoLoc(r)] : mine).map(function (l) { return S.available(l, r.spare).total; })); };
    var rows = st.requests.filter(function (r) { return r.status === 'PENDING_HO' && S.worksAt(u, S.reqHoLoc(r)); }).sort(function (a, b) { return a.priority < b.priority ? -1 : a.priority > b.priority ? 1 : a.ts < b.ts ? -1 : 1; });
    el.appendChild(S.pageHead('HO approvals · ' + (multi ? S.hoNames(mine) : S.hoName(my)), multi && u.role !== 'HO_ADMIN'
      ? 'Requests of ' + S.hoNames(mine) + '. When you approve, choose which HO TRCE dispatches – its stock is reserved (' + (C.issuePreference === 'NEW_FIRST' ? 'new first' : 'repaired first') + ') and its Spare Dispatcher ships.'
      : 'Requests sent to ' + S.hoName(my) + ' because the branch had no stock. Approving reserves ' + S.hoSite(my).city + ' stock (' + (C.issuePreference === 'NEW_FIRST' ? 'new first' : 'repaired first') + '); partial approval reserves what is available.', [h('a', { class: 'btn', href: '#grn' }, U.icon('download'), 'Receive new stock')]));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ rows: rows, onRow: function (r) { S.open.request(r.id); }, exportName: 'Pending HO approvals', emptyTitle: 'No requests waiting', empty: 'Branch escalations will appear here with an email and Teams alert.', columns: [
      { label: 'P', key: 'priority', render: function (r) { return U.prio(r.priority); } }, { label: 'Request', key: 'id', render: function (r) { return h('div', null, h('div', { class: 'mono nowrap' }, r.id), r.grp && r.grp !== r.id ? h('div', { class: 'small muted mono' }, r.grp + ' · item ' + (r.line || 1) + '/' + (r.lineCount || 1)) : null); } },
      { label: 'Spare Request ID', value: function (r) { return S.reqGroupId(r); }, noShow: true },
      { label: 'Branch', key: 'branch' }, { label: 'Ticket ID · customer', value: function (r) { return r.callNo + ' · ' + r.customer; } },
      { label: 'Spare', value: function (r) { return S.spareName(r.spare); } }, { label: 'Qty', key: 'qty', num: true },
      { label: 'New avl', value: function (r) { return S.available(S.reqHoLoc(r), r.spare).NEW; }, num: true, grp: true }, { label: 'Rep. avl', value: function (r) { return S.available(S.reqHoLoc(r), r.spare).REPAIRED; }, num: true },
      { label: 'HO TRCE', value: function (r) { return S.locCode(S.reqHoLoc(r)); }, noShow: !multi },
      { label: 'Other HO', noShow: !multi, noExport: !multi, value: function (r) { if (!multi) return ''; return S.HO_LOCS.filter(function (l) { return l !== S.reqHoLoc(r) && S.available(l, r.spare).total > 0; }).map(function (l) { return S.hoSite(l).city + ' ' + S.available(l, r.spare).total; }).join(', '); }, title: 'HO Admin: available at the other HO locations – send the request there if it cannot be served here' },
      { label: 'Waiting', value: function (r) { return age(r.ts); }, sortv: function (r) { return r.ts; }, cls: 'nowrap' },
      { label: '', nosort: true, noExport: true, render: function (r) {
        var av = u.role === 'HO_TRCE' ? best(r) : S.available(S.reqHoLoc(r), r.spare).total;
        return h('div', { class: 'btn-row', style: 'flex-wrap:nowrap' },
          av < r.qty && !(multi && u.role === 'HO_TRCE' && mine.length === S.HO_LOCS.length) ? h('button', { class: 'btn btn-sm', title: 'Pass the request to another HO TRCE location', onclick: function () { S.dlg.reroute(r); } }, 'Send on') : null,
          h('button', { class: 'btn btn-sm btn-ok', disabled: av < r.qty, title: av < r.qty ? 'Not enough HO stock' : '', onclick: function () { S.dlg.decide(r, 'APPROVE'); } }, 'Approve'),
          r.qty > 1 ? h('button', { class: 'btn btn-sm', disabled: av < 1, onclick: function () { S.dlg.decide(r, 'PARTIAL'); } }, 'Partial') : null,
          h('button', { class: 'btn btn-sm btn-danger', onclick: function () { S.dlg.decide(r, 'REJECT'); } }, 'Reject'));
      } }] })));
  };

  /* ---------------- Dispatch & transfer ---------------- */
  // Stock transfers without a request (replenishment). Approved requests are dispatched by the Spare Dispatcher (Pending Dispatch).
  S.views.dispatch = function (el) {
    var u = S.session.user, st = S.state(), from = S.actorLoc(u);
    el.appendChild(S.pageHead('Stock transfer · ' + S.locName(from), u.role === 'HO_TRCE' ? 'Replenish branches or another HO TRCE location (HO-to-HO) without a request – one transfer, or many from an Excel sheet. Approved spare requests are shipped by the Spare Dispatcher (Spare flow → Pending dispatch).' : 'Send stock from ' + S.locName(from) + ' to HO or another branch.',
      [S.isHO(from) ? h('button', { class: 'btn', onclick: function () { S.dlg.transferBulk(); } }, U.icon('download'), 'Excel bulk transfer') : null, h('button', { class: 'btn btn-primary', onclick: function () { S.dlg.transfer(); } }, U.icon('swap'), 'New stock transfer')]));
    var mine = st.dispatches.filter(function (d) { return d.from === from && d.type !== 'REQUEST'; }).slice().reverse();
    var hoIn = S.isHO(from) ? st.dispatches.filter(function (d) { return d.type === 'HO_TRANSFER' && d.to === from; }).slice().reverse() : [];
    if (hoIn.length) { el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'HO-to-HO transfers to ' + S.locName(from), rows: hoIn, onRow: function (d) { S.open.dispatch(d.id); }, pageSize: 8, columns: dspCols(false) }))); el.appendChild(h('div', { style: 'height:16px' })); }
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Stock transfers from ' + S.locName(from), rows: mine, onRow: function (d) { S.open.dispatch(d.id); }, exportName: 'Stock transfers', columns: dspCols(true) })));
  };
  function dspCols(showTo) {
    return [{ label: 'Dispatch', key: 'id', cls: 'mono nowrap' }, { label: 'Date', key: 'ts', render: function (d) { return h('span', { class: 'nowrap' }, U.dt(d.ts)); }, exp: function (d) { return d.ts.slice(0, 10); } },
      { label: 'Type', value: function (d) { return d.type === 'REQUEST' ? 'Request ' + d.reqId : d.type === 'HO_TRANSFER' ? 'HO-to-HO transfer' : d.fltId ? 'Repaired return' : 'Transfer'; } },
      showTo ? { label: 'To', value: function (d) { return d.deliverTo === 'ENGINEER' || d.deliverTo === 'END_USER' ? S.locCode(d.to) + ' · ' + (d.deliverTo === 'END_USER' ? 'end user, ' : 'engineer ') + d.engineerName : S.locCode(d.to); } } : { label: 'From', value: function (d) { return S.locCode(d.from); } },
      { label: 'FOC / Chargeable', key: 'replacementType', noShow: true },
      { label: 'Items', value: function (d) { return d.lines.map(function (l) { return l.qty + ' × ' + S.spareName(l.spare) + ' (' + S.LEDGER[l.ledger] + ')'; }).join('; '); } },
      { label: 'Courier', value: function (d) { return d.courier + (d.docketNo ? ' ' + d.docketNo : ''); } }, { label: 'Tracking', key: 'tracking', cls: 'mono' },
      { label: 'Status', value: function (d) { return S.DSP_STATUS[d.status].label; }, render: function (d) { return U.chip(S.DSP_STATUS, d.status); } }];
  }

  /* ---------------- Receive stock ---------------- */
  S.views.receive = function (el) {
    var u = S.session.user, st = S.state(), loc = S.actorLoc(u), locs = u.role === 'HO_TRCE' ? S.hoLocsOf(u) : [loc];
    var inbound = st.dispatches.filter(function (d) { return locs.indexOf(d.to) >= 0 && d.status === 'IN_TRANSIT' && d.deliverTo !== 'ENGINEER' && d.deliverTo !== 'END_USER'; });
    var done = st.dispatches.filter(function (d) { return locs.indexOf(d.to) >= 0 && d.status !== 'IN_TRANSIT'; }).slice().reverse();
    el.appendChild(S.pageHead('Receive stock', 'Shipments on the way to ' + (locs.length > 1 ? S.hoNames(locs) : S.locName(loc)) + '. Receiving adds them to stock – reserved for the request, or available for transfers.'));
    var cols = dspCols(false).concat([{ label: '', nosort: true, noExport: true, render: function (d) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function () { S.dlg.receive(d); } }, 'Receive'); } }]);
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'In transit to you', rows: inbound, onRow: function (d) { S.open.dispatch(d.id); }, search: false, columns: cols, emptyTitle: 'Nothing in transit', empty: 'When HO or another location dispatches to you it shows here.' })));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Received', rows: done, onRow: function (d) { S.open.dispatch(d.id); }, pageSize: 15, exportName: 'Receipts ' + loc, columns: dspCols(false).concat([{ label: 'Received', value: function (d) { return U.dt(d.receivedDate || d.receivedAt); }, sortv: function (d) { return d.receivedDate || d.receivedAt; } }, { label: 'By', key: 'receivedByName' }]) })));
  };

  /* ---------------- Issue spare ---------------- */
  S.views.issue = function (el) {
    var u = S.session.user, st = S.state();
    var rows = st.requests.filter(function (r) { return r.branch === u.branch && (r.status === 'BR_APPROVED' || r.status === 'DELIVERED'); });
    var withEng = st.requests.filter(function (r) { return r.branch === u.branch && r.status === 'ISSUED'; });
    var recent = st.requests.filter(function (r) { return r.branch === u.branch && r.installDate; }).slice(-60).reverse();
    var stockCell = function (r) { var a = S.available(r.branch, r.spare); return h('span', { class: 'nowrap small' }, (r.alloc || []).reduce(function (x, y) { return x + y.qty; }, 0) + ' reserved · ' + a.total + ' free'); };
    el.appendChild(S.pageHead('Issue spare', 'Spares reserved for a service call at ' + S.locName(u.branch) + '. Only the Branch Team issues spares to engineers; the engineer (or you) then records the replacement at site.'));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Ready to issue', rows: rows, onRow: function (r) { S.open.request(r.id); }, search: false, emptyTitle: 'Nothing reserved', empty: 'Requests approved from branch stock or delivered from HO appear here.', columns: [
      { label: 'P', key: 'priority', render: function (r) { return U.prio(r.priority); } }, { label: 'Request', key: 'id', cls: 'mono' }, { label: 'Ticket ID', key: 'callNo', cls: 'mono' }, { label: 'Customer', key: 'customer' },
      { label: 'Spare', value: function (r) { return S.spareName(r.spare); } }, { label: 'Qty', value: function (r) { return (r.alloc || []).reduce(function (a, x) { return a + x.qty; }, 0); }, num: true },
      { label: 'Branch stock', render: stockCell, nosort: true, noExport: true },
      { label: 'Requested by', value: function (r) { return r.raisedByName + (r.raisedByRole === 'ENGINEER' ? ' (engineer)' : r.raisedByRole === 'HELPDESK' ? ' (Helpdesk)' : ''); } },
      { label: '', nosort: true, noExport: true, render: function (r) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function () { S.dlg.issue(r); } }, S.noInstall(r) ? 'Hand over' : 'Issue'); } }] })));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'With engineers – replacement to be recorded', rows: withEng, onRow: function (r) { S.open.request(r.id); }, search: false, emptyTitle: 'No spare is with an engineer', columns: [
      { label: 'Request', key: 'id', cls: 'mono' }, { label: 'Ticket ID', key: 'callNo', cls: 'mono' }, { label: 'Spare', value: function (r) { return S.spareName(r.issuedSpare || r.spare); } },
      { label: 'Engineer', key: 'engineerName' }, { label: 'Issued', key: 'issueDate', render: function (r) { return U.dt(r.issueDate); } }, { label: 'Days', value: function (r) { return S.daysBetween(r.issueDate, S.clock.now()); }, num: true },
      { label: '', nosort: true, noExport: true, render: function (r) { return h('button', { class: 'btn btn-sm', onclick: function () { S.dlg.replace(r); } }, 'Record replacement'); } }] })));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Recently replaced', rows: recent, pageSize: 10, onRow: function (r) { S.open.request(r.id); }, exportName: 'Replaced spares ' + u.branch, columns: [
      { label: 'Request', key: 'id', cls: 'mono' }, { label: 'Replaced', key: 'installDate', render: function (r) { return U.dt(r.installDate); } }, { label: 'Ticket ID', key: 'callNo', cls: 'mono' },
      { label: 'Spare', value: function (r) { return S.spareName(r.issuedSpare || r.spare); } }, { label: 'Qty', value: function (r) { return r.issuedQty || r.qty; }, num: true }, { label: 'Engineer', key: 'engineerName' },
      { label: 'Status', render: function (r) { return U.reqChip(r); }, value: function (r) { return S.REQ_STATUS[S.reqStatusKey(r)].label; } }] })));
  };

})();
