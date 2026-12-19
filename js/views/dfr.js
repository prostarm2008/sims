/* =====================================================================
   SIMS 1.3.0 – Enhancement 5: Direct Faulty Repair & Return to Engineer
   Engineer: Send faulty spare for repair · My faulty spares sent for repair · My repaired spare returns
   Branch TRCE / HO TRCE: Faulty spares received from engineers · Ready to return · Direct engineer repair returns
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h;
  function st() { return S.state(); }
  function me() { return S.session.user; }
  function gap(el) { el.appendChild(h('div', { style: 'height:16px' })); }
  function kpi(label, val, sub, tone, onclick) { return h(onclick ? 'button' : 'div', { class: 'kpi t-' + (tone || ''), type: onclick ? 'button' : null, onclick: onclick || null, style: onclick ? 'text-align:left;cursor:pointer' : null }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, label), h('span', { class: 'k-val' }, U.n(val)), h('span', { class: 'k-sub' }, sub || '')); }
  function chip(d) { var x = S.dfrStatus(d); return U.tone(x.tone, x.label); }
  function unitChip(f) { var k = S.dfrUnitState(f), x = S.DFR_STATUS[k]; return U.tone(x.tone, x.label); }
  function isTrce(u) { return u.role === 'BRANCH_TRCE' || u.role === 'HO_TRCE' || u.role === 'TRCE_ENGINEER'; }
  // TRCE user may act at this location (receive / return)
  function trceAt(u, loc) { if (S.isHO(loc)) return (u.role === 'HO_TRCE' || u.role === 'TRCE_ENGINEER') && S.worksAt(u, loc); return u.role === 'BRANCH_TRCE' && u.branch === loc; }
  function readyUnits(d, u) { return S.dfrUnitsOf(d).filter(function (f) { return f.dfrState === 'READY' && (!u || trceAt(u, f.location)); }); }
  function openReturns(d) { return (d.returns || []).filter(function (r) { return r.status === 'IN_TRANSIT'; }); }
  S.repairType = function (f) {
    if (f.status === 'NOT_REPAIRED' || f.status === 'SCRAPPED' || f.status === 'SCRAP_RECOMMENDED') return 'Repair Unsuccessful';
    if (f.kind === 'DFR') return S.DFR_LABEL;
    return f.reqId ? 'Normal Spare Replacement' : 'Internal TRCE Stock Repair';
  };
  S.repairTypeNote = function (f) { return f.kind === 'DFR' ? 'Same unit repaired and returned to ' + f.engineerName + ' – no faulty return, no exchange' : f.reqId ? 'Faulty unit of an installed replacement – repaired into stock' : 'Faulty stock (opening / internal) – repaired into stock'; };

  /* ---------------- 1.3.1 tracking chain (like the spare request chain) ---------------- */
  var ORDER = ['REPAIR_PENDING', 'AWAITING_COMPONENTS', 'REPAIR_IN_PROGRESS', 'UNREPAIRED_READY', 'READY_RETURN', 'RETURN_TRANSIT', 'RETURN_DISCREPANCY', 'BER', 'CLOSED'];
  function leadUnit(d) {   // least advanced unit decides where the request is
    var us = S.dfrUnitsOf(d); if (!us.length) return null;
    return us.slice().sort(function (a, b) { return ORDER.indexOf(S.dfrUnitState(a)) - ORDER.indexOf(S.dfrUnitState(b)); })[0];
  }
  S.dfrNext = function (d) {
    var k = S.dfrStatus(d).key, f = leadUnit(d);
    if (k === 'IN_TRANSIT') return { label: 'Receive', who: S.dfrLocName(d) };
    if (!f) return { label: '', who: '' };
    var atHO = S.isHO(f.location), place = atHO ? S.hoName(f.location) : 'Branch TRCE, ' + S.locName(f.location).replace(/^[A-Z]{2}-/, '');
    if (k === 'REPAIR_PENDING') return atHO && !f.assignedTo ? { label: 'Hand over to a TRCE engineer', who: place + (f.notRepairableTag ? ' (' + f.notRepairableTag + ' – ' + f.notRepairableByName + ')' : '') } : { label: 'Repair', who: atHO ? f.assignedToName + ', ' + place : place };
    if (k === 'REPAIR_IN_PROGRESS') return { label: 'Repair', who: (f.technicianName || f.assignedToName || '') + (atHO ? ', ' + place : place) };
    if (k === 'AWAITING_COMPONENTS') return { label: 'Components awaited', who: (atHO ? f.assignedToName + ', ' : '') + place };
    if (k === 'READY_RETURN' || k === 'UNREPAIRED_READY') return { label: 'Return to engineer', who: place };
    if (k === 'RETURN_TRANSIT') return { label: 'Confirm receipt', who: 'engineer ' + d.engineerName };
    if (k === 'BER') return { label: 'Scrap decision', who: 'HO Admin' };
    return { label: '', who: '' };
  };
  S.dfrRoute = function (d) {
    var k = S.dfrStatus(d).key, f = leadUnit(d), dy = function (x) { return x ? S.fmtDay(x) : ''; };
    var lastRet = (d.returns || []).filter(function (r) { return r.status !== 'CANCELLED'; }).slice(-1)[0];
    var atHO = S.isHO(d.destLoc), trceLb = d.dest === 'BRANCH' ? 'Branch TRCE' : (S.hoSite(d.destLoc).city === 'Mumbai' ? 'Central TRCE' : 'HO ' + S.hoSite(d.destLoc).city);
    var unrep = f && f.status === 'NOT_REPAIRED', ber = k === 'BER';
    var repSb = !f ? '' : k === 'AWAITING_COMPONENTS' ? 'Awaiting components' : f.status === 'REPAIR_IN_PROGRESS' ? 'In progress' : f.notRepairableTag && f.status === 'AWAITING_REPAIR' ? 'Not repairable from my end' : f.status === 'AWAITING_REPAIR' ? (f.assignedToName ? f.assignedToName : 'Pending') : f.status === 'IN_TRANSIT_HO' ? 'Sent to HO' : f.repairStartedAt ? dy(f.repairStartedAt) : '';
    var N = [
      { lb: 'Sent', sb: dy(d.dispatchDate), c: 'var(--c-eng)', i: 'user' },
      { lb: 'In transit', sb: d.state === 'IN_TRANSIT' ? (d.mode === 'HAND' ? 'By hand' : d.courier) : d.receivedDate ? 'Delivered' : '', c: 'var(--c-transit)', i: 'truck' },
      { lb: trceLb, sb: d.state === 'REJECTED' ? 'Rejected' : d.receivedDate ? dy(d.receivedDate) : 'To receive', c: atHO ? 'var(--c-central)' : 'var(--c-repair)', i: atHO ? 'factory' : 'store' },
      { lb: 'Repair', sb: repSb, c: 'var(--c-repair)', i: 'wrench' },
      { lb: ber ? 'Beyond repair' : unrep ? 'Not repaired' : 'Repaired', sb: f && (f.repairCompletedAt || f.closedAt) && ['REPAIRED', 'NOT_REPAIRED', 'SCRAPPED', 'SCRAP_RECOMMENDED'].indexOf(f.status) >= 0 ? dy(f.repairCompletedAt || f.closedAt) : '', c: ber || unrep ? 'var(--c-stop)' : 'var(--c-done)', i: ber || unrep ? 'x' : 'check' },
      { lb: 'Return', sb: lastRet ? dy(lastRet.dispatchDate) : '', c: 'var(--c-transit)', i: 'truck', ret: true },
      { lb: 'Engineer', sb: lastRet && lastRet.receivedDate ? dy(lastRet.receivedDate) : lastRet && lastRet.status === 'IN_TRANSIT' ? 'To confirm' : '', c: 'var(--c-eng)', i: 'user', ret: true },
      { lb: 'Closed', sb: d.closedAt ? dy(d.closedAt) : '', c: 'var(--c-done)', i: 'check', ret: true }];
    var cur = { IN_TRANSIT: 1, REJECTED: 2, REPAIR_PENDING: 3, AWAITING_COMPONENTS: 3, REPAIR_IN_PROGRESS: 3, READY_RETURN: 5, UNREPAIRED_READY: 5, RETURN_TRANSIT: 6, RETURN_DISCREPANCY: 6, BER: 4, NOT_RECEIVED: 7, CLOSED: 99 }[k];
    N.forEach(function (n, i) { n.state = i < cur ? 'done' : i === cur ? 'cur' : ''; });
    if (cur === 99) N.forEach(function (n) { n.state = 'done'; });
    if (k === 'REJECTED' || k === 'BER' || k === 'RETURN_DISCREPANCY') { N[cur].state = 'stop'; if (k === 'RETURN_DISCREPANCY') N[cur].sb = 'Discrepancy'; N.forEach(function (n, i) { if (i > cur) { n.skip = true; n.state = ''; } }); }
    if (unrep && N[4].state === 'done') N[4].state = 'stop';
    return N;
  };
  U.dfrRoute = function (d, mini) {
    var N = S.dfrRoute(d), nx = S.dfrNext(d);
    var chain = h('div', { class: 'route' + (mini ? ' mini' : ''), role: 'list', 'aria-label': 'Repair progress' }, N.map(function (n) {
      var node = h('div', { class: 'node ' + n.state + (n.skip ? ' skip' : '') + (n.ret ? ' ret' : ''), role: 'listitem', title: n.lb + (n.sb ? ' · ' + n.sb : '') },
        h('div', { class: 'dot' }, U.icon(n.i)), mini ? null : h('div', { class: 'lb' }, n.lb), mini ? null : h('div', { class: 'sb' }, n.skip ? 'Not needed' : n.sb || ''));
      node.style.setProperty('--nc', n.c); return node;
    }));
    if (mini) return chain;
    return h('div', { class: 'dfr-track' }, chain, nx.label ? h('div', { class: 'next' }, 'Next: ', h('strong', null, nx.label), ' · waiting with ' + nx.who) : h('div', { class: 'next muted' }, S.dfrStatus(d).label));
  };

  /* ---------------- Register rows (one row per unit; used by the screen export and Reports) ---------------- */
  S.dfrRegisterHead = ['Repair Request ID', 'Repair item ID', 'Repair Job ID', 'Unit', 'Engineer name', 'Engineer ID', 'Engineer branch', 'Receiving TRCE location', 'Spare code', 'Spare name', 'Serial number (sent)', 'Serial number (received)', 'Fault description', 'Ticket No / UID / Case ID', 'Customer',
    'Faulty dispatch date', 'Faulty courier / docket', 'Faulty receipt date', 'Repair start date', 'Repair completion date', 'Repair engineer', 'Components consumed', 'Repair findings', 'Repair result', 'Return ID', 'Return dispatch date', 'Return courier / docket', 'Engineer receipt date', 'Receipt result', 'Final status', 'Transaction type', 'Faulty return required', 'Exchange required'];
  S.dfrRegisterRows = function (list) {
    var rows = [];
    list.forEach(function (d) {
      var units = S.dfrUnitsOf(d);
      (d.units || []).forEach(function (un) {
        var f = un.fltId ? S.find('faulty', un.fltId) : null;
        var ret = f && f.returnId ? (d.returns || []).filter(function (r) { return r.id === f.returnId; })[0] : (f ? (d.returns || []).filter(function (r) { return r.fltIds.indexOf(f.id) >= 0 && r.status !== 'CANCELLED'; }).slice(-1)[0] : null);
        var cons = f ? (st().componentConsumption || []).filter(function (c) { return c.repairId === f.id; }).map(function (c) { return (S.compConsumedNet ? S.compConsumedNet(c) : c.qty) + ' × ' + (c.name || c.comp); }).join(', ') : '';
        var state = d.state === 'IN_TRANSIT' ? 'IN_TRANSIT' : d.state === 'REJECTED' ? 'REJECTED' : !f ? 'NOT_RECEIVED' : S.dfrUnitState(f);
        rows.push([S.dfrGroupId(d), d.id, f ? f.id : '', un.n + ' of ' + d.qty, d.engineerName, d.engineer, d.branch, S.dfrLocName(d), d.spare, S.spareName(d.spare), un.serial || '', f ? (/^Not recorded/.test(f.oldSerial) ? '' : f.oldSerial) : '', d.faultDesc, d.callNo || '', d.customer || '',
          d.dispatchDate, d.mode === 'HAND' ? 'By hand' + (d.handoverTo ? ' – ' + d.handoverTo : '') : (d.courier + ' ' + d.docketNo).trim(), d.receivedDate || '', f && f.repairStartedAt ? S.localDay(f.repairStartedAt) : '', f && f.repairCompletedAt ? S.localDay(f.repairCompletedAt) : '',
          f ? (f.repairedByName || f.technicianName || f.assignedToName || '') : '', cons || (f && f.componentsReplaced) || '', f ? f.repairFindings || '' : '',
          f ? (f.status === 'REPAIRED' ? 'Repaired successfully' : f.status === 'NOT_REPAIRED' ? 'Repair unsuccessful' : f.status === 'SCRAP_RECOMMENDED' || f.status === 'SCRAPPED' ? 'Beyond economical repair' : f.awaitingComponents ? 'Awaiting components' : f.status === 'REPAIR_IN_PROGRESS' ? 'Repair in progress' : 'Repair pending') : '',
          ret ? ret.id : '', ret ? ret.dispatchDate : '', ret ? (ret.mode === 'HAND' ? 'By hand' : (ret.courier + ' ' + ret.docketNo).trim()) : '', f && f.engReceivedDate ? f.engReceivedDate : '', f && f.dfrReceipt ? S.DFR_RECEIPT[f.dfrReceipt] : '',
          S.DFR_STATUS[state].label, S.DFR_TYPE, 'No', 'No']);
      });
      void units;
    });
    return rows;
  };
  S.exportDfr = function (list, name) {
    U.exportWorkbook(name || 'SIMS Direct Faulty Repair & Return Register ' + S.todayStr(), [
      { name: 'Register (unit-wise)', note: 'Direct Faulty Repair & Return – one row per unit. The same unit is repaired and returned to the engineer who sent it: no faulty return, no exchange.', head: S.dfrRegisterHead, rows: S.dfrRegisterRows(list) },
      { name: 'Requests', head: ['Repair Request ID', 'Request date', 'Engineer', 'Branch', 'TRCE location', 'Spare', 'Qty sent', 'Qty received', 'Short', 'Returns', 'Status'], rows: list.map(function (d) { return [d.id, d.ts.slice(0, 10), d.engineerName, d.branch, S.dfrLocName(d), S.spareName(d.spare), d.qty, d.receivedQty || 0, d.shortQty || 0, (d.returns || []).map(function (r) { return r.id + ' ' + r.status; }).join('; '), S.dfrStatus(d).label]; }) }]);
  };

  /* ---------------- dialogs ---------------- */
  S.dlg.dfrReceive = function (d) {
    var u = me(), atHO = S.isHO(d.destLoc), engs = atHO ? S.trceEngineers(d.destLoc) : [];
    var fields = [
      { id: 'decision', label: 'Action', type: 'select', placeholder: false, required: true, dynamic: true, options: [{ value: 'CONFIRM', label: 'Confirm receipt – all ' + d.qty + ' unit(s) arrived' }, { value: 'SHORT', label: 'Report short receipt / serial mismatch' }, { value: 'REJECT', label: 'Reject receipt with reason' }] },
      { id: 'receivedDate', label: 'Receipt date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true, show: function (v) { return v.decision !== 'REJECT'; }, hint: 'Sent ' + U.dt(d.dispatchDate) + '.' }];
    d.units.forEach(function (un) {
      fields.push({ id: 'rcv_' + un.n, label: 'Unit ' + un.n + (un.serial ? ' · S/N ' + un.serial : '') + ' received?', type: 'select', placeholder: false, options: ['Yes', 'No'], value: 'Yes', show: function (v) { return v.decision === 'SHORT'; } });
      fields.push({ id: 'sn_' + un.n, label: 'Unit ' + un.n + ' serial as found', value: un.serial || '', show: function (v) { return v.decision !== 'REJECT' && v['rcv_' + un.n] !== 'No'; }, hint: un.serial ? 'Change it only if the label differs (serial mismatch).' : 'Not given by the engineer – enter it if the unit has one.' });
      fields.push({ id: 'cond_' + un.n, label: 'Unit ' + un.n + ' physical condition', type: 'select', options: S.FAULT_CONDITIONS, value: d.condition || '', show: function (v) { return v.decision !== 'REJECT' && v['rcv_' + un.n] !== 'No'; } });
    });
    if (atHO) fields.push({ id: 'assignTo', label: 'Hand over to TRCE engineer', type: 'select', options: engs.map(function (e) { return { value: e.userId, label: e.name }; }), placeholder: '— Hand over later —', show: function (v) { return v.decision !== 'REJECT'; } });
    fields.push({ id: 'remarks', label: 'Remarks', type: 'textarea', full: true, hint: function (v) { return v.decision === 'REJECT' ? 'Required – the engineer sees the reason.' : v.decision === 'SHORT' ? 'Required – what is missing / which serial differs.' : ''; } });
    U.formModal({ title: 'Receive faulty spare · ' + d.id, subtitle: d.qty + ' × ' + S.spareName(d.spare) + ' from engineer ' + d.engineerName + ' (' + S.locName(d.branch) + ')',
      intro: h('div', { class: 'avail-box', style: 'margin-bottom:10px' }, h('strong', null, S.DFR_LABEL + ': '), 'repair this same unit and return it to ' + d.engineerName + '. No faulty spare is returned for it and no exchange is created. Fault: ' + d.faultDesc + (d.mode === 'HAND' ? ' · came by hand' : ' · ' + d.courier + ' ' + d.docketNo)),
      wide: d.qty > 1, fields: fields, values: { decision: 'CONFIRM' },
      submitLabel: 'Save', onSubmit: function (v) {
        var units = d.units.map(function (un) { return { n: un.n, received: v.decision === 'SHORT' ? v['rcv_' + un.n] !== 'No' : true, serial: v['sn_' + un.n], condition: v['cond_' + un.n] }; });
        return S.act.receiveRepairSend({ id: d.id, decision: v.decision, receivedDate: v.receivedDate, units: units, assignTo: v.assignTo, remarks: v.remarks });
      },
      success: function (r, v) { return v.decision === 'REJECT' ? d.id + ' rejected – the engineer is informed.' : d.id + ' received · ' + r.fltIds.length + ' unit(s) on the repair bench' + (r.short ? ' · ' + r.short + ' short (HO Admin alerted)' : '') + '.'; } });
  };
  S.dlg.dfrReturn = function (d, units) {
    units = units || readyUnits(d, me());
    if (!units.length) return U.toast('Nothing of ' + d.id + ' is ready to return here.', 'err');
    var fields = [
      { id: 'to', label: 'Return to', type: 'custom', render: function () { return h('div', { style: 'padding-top:8px' }, h('strong', null, d.engineerName), ' · ' + d.engineer + ' · ' + S.locName(d.branch) + ' (original engineer)'); } },
      { id: 'refs', label: 'Linked to', type: 'custom', render: function () { return h('div', { class: 'small', style: 'padding-top:8px' }, 'Repair request ' + d.id + ' · Spare ' + S.spareName(d.spare)); } }];
    units.forEach(function (f) { fields.push({ id: 'sel_' + f.id, label: (f.status === 'REPAIRED' ? 'Repaired' : 'NOT repaired') + ' · ' + f.id + ' · S/N ' + f.oldSerial, type: 'select', placeholder: false, options: [{ value: 'Yes', label: 'Send now' }, { value: 'No', label: 'Not in this dispatch' }], value: 'Yes' }); });
    fields = fields.concat([{ id: 'mode', label: 'Courier / handover mode', type: 'select', placeholder: false, required: true, options: Object.keys(S.DFR_MODES).map(function (k) { return { value: k, label: S.DFR_MODES[k] }; }) }])
      .concat(U.courierFields(function (v) { return v.mode === 'COURIER'; }))
      .concat([{ id: 'docketNo', label: 'Docket / AWB / LR no.', required: true, show: function (v) { return v.mode === 'COURIER'; } },
        { id: 'handoverTo', label: 'Handed to (name)', show: function (v) { return v.mode === 'HAND'; }, placeholder: 'engineer or person carrying it' },
        { id: 'dispatchDate', label: 'Dispatch date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true },
        { id: 'by', label: 'Dispatched by', type: 'custom', render: function () { return h('div', { style: 'padding-top:8px' }, me().name); } },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }]);
    U.formModal({ title: 'Return repaired spare to engineer · ' + d.id, subtitle: units.length + ' unit(s) ready at ' + S.locName(units[0].location),
      intro: h('div', { class: 'avail-box ok', style: 'margin-bottom:10px' }, 'Goes back to the engineer who sent it. No faulty spare is asked for in exchange, no new spare request and no exchange-pending status is created.'),
      fields: fields, values: { mode: 'COURIER' }, submitLabel: 'Dispatch to engineer',
      onSubmit: function (v) { var ids = units.filter(function (f) { return v['sel_' + f.id] !== 'No'; }).map(function (f) { return f.id; }); if (!ids.length) throw S.Error('Choose at least one unit to send.'); return S.act.dfrReturn({ id: d.id, fltIds: ids, mode: v.mode, courier: v.courier, courierOther: v.courierOther, docketNo: v.docketNo, handoverTo: v.handoverTo, dispatchDate: v.dispatchDate, remarks: v.remarks }); },
      success: function (r) { return 'Return ' + r.id + ' dispatched (' + r.qty + ' unit(s)) – the engineer confirms receipt.'; } });
  };
  S.dlg.dfrCancel = function (d, ret) {
    U.formModal({ title: 'Cancel return ' + ret.id, subtitle: ret.qty + ' unit(s) to ' + d.engineerName + ' · dispatched ' + U.dt(ret.dispatchDate), danger: true,
      fields: [{ id: 'remarks', label: 'Reason', type: 'textarea', required: true, full: true, placeholder: 'e.g. courier did not pick up, wrong unit packed' }],
      submitLabel: 'Cancel return dispatch', onSubmit: function (v) { return S.act.dfrCancelReturn({ id: d.id, rid: ret.id, remarks: v.remarks }); }, success: 'Return cancelled – the units are ready to return again.' });
  };
  S.dlg.dfrConfirm = function (d, ret) {
    var fields = [{ id: 'result', label: 'Receipt', type: 'select', placeholder: false, required: true, dynamic: true, options: Object.keys(S.DFR_RECEIPT).map(function (k) { return { value: k, label: k === 'RECEIVED' ? 'Confirm receipt – everything arrived in order' : k === 'SHORT' ? 'Report short receipt' : k === 'DAMAGED' ? 'Report damaged receipt' : 'Raise discrepancy' }; }) },
      { id: 'receivedDate', label: 'Received date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true }];
    ret.fltIds.forEach(function (id) { var f = S.find('faulty', id); fields.push({ id: 'got_' + id, label: 'S/N ' + f.oldSerial + (f.status === 'REPAIRED' ? ' (repaired)' : ' (not repaired)') + ' arrived?', type: 'select', placeholder: false, options: ['Yes', 'No'], value: 'Yes', show: function (v) { return v.result === 'SHORT'; } }); });
    fields.push({ id: 'remarks', label: 'Remarks', type: 'textarea', full: true, hint: function (v) { return v.result === 'RECEIVED' ? '' : 'Required – TRCE and HO Admin are alerted.'; } });
    U.formModal({ title: 'Confirm receipt · ' + ret.id, subtitle: ret.qty + ' × ' + S.spareName(d.spare) + ' · from ' + S.locName(ret.from) + ' · ' + (ret.mode === 'HAND' ? 'by hand' : ret.courier + ' ' + ret.docketNo) + ' · ' + U.dt(ret.dispatchDate),
      intro: h('div', { class: 'small muted', style: 'margin-bottom:8px' }, 'Your own unit sent for repair (' + d.id + '). Confirming closes it – nothing has to be returned in exchange.'),
      fields: fields, values: { result: 'RECEIVED' }, submitLabel: 'Save',
      onSubmit: function (v) { return S.act.dfrConfirmReceipt({ id: d.id, rid: ret.id, result: v.result, receivedDate: v.receivedDate, units: ret.fltIds.filter(function (id) { return v['got_' + id] !== 'No'; }), remarks: v.remarks }); },
      success: function (r) { return r.result === 'RECEIVED' ? 'Receipt confirmed' + (r.status === 'CLOSED' ? ' – repair request closed.' : '.') : 'Reported – TRCE and HO Admin are informed.'; } });
  };

  /* ---------------- drawer ---------------- */
  S.open.dfr = function (id) {
    var d = S.find('repairReturns', id); if (!d) return U.toast('Repair request not found', 'err');
    var u = me(), acts = [], close = function () { dr.close(); };
    if (d.state === 'IN_TRANSIT' && trceAt(u, d.destLoc) && u.role !== 'TRCE_ENGINEER') acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.dfrReceive(d); } }, 'Receive'));
    var ready = readyUnits(d, u);
    if (ready.length && isTrce(u)) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.dfrReturn(d, ready); } }, U.icon('truck'), 'Return to engineer'));
    openReturns(d).forEach(function (ret) {
      if ((u.role === 'ENGINEER' && d.engineer === u.empId) || (u.role === 'BRANCH_TEAM' && u.branch === d.branch)) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.dfrConfirm(d, ret); } }, 'Confirm receipt ' + ret.id));
      if (isTrce(u) && trceAt(u, ret.from)) acts.unshift(h('button', { class: 'btn btn-ghost', onclick: function () { close(); S.dlg.dfrCancel(d, ret); } }, 'Cancel ' + ret.id));
    });
    var units = S.dfrUnitsOf(d);
    var body = h('div', { class: 'stack' },
      h('div', { class: 'req-head' }, chip(d), U.tone('mute', S.DFR_LABEL), d.receiptDiscrepancy ? U.tone('crit', 'Receipt discrepancy') : null, d.callNo ? h('span', { class: 'call' }, 'Ticket ' + d.callNo + (d.customer ? ', ' + d.customer : '')) : null),
      U.dfrRoute(d),
      d.grp && S.dfrGrpItems(d.grp).length > 1 ? h('div', { class: 'small' }, 'Repair Request ' + d.grp + ' · spare ' + (d.line || 1) + ' of ' + S.dfrGrpItems(d.grp).length + ': ', S.dfrGrpItems(d.grp).map(function (x, i) { return h('span', null, i ? ' · ' : '', x.id === d.id ? h('strong', null, S.spareName(x.spare)) : h('a', { href: 'javascript:void 0', onclick: function () { close(); S.open.dfr(x.id); } }, S.spareName(x.spare)), ' ', U.tone(S.dfrStatus(x).tone, S.dfrStatus(x).label)); })) : null,
      U.kv([['Repair Request ID', h('span', { class: 'mono' }, S.dfrGroupId(d) + (d.grp ? ' · item ' + d.id : ''))], ['Request date', U.dtt(d.ts)], ['Engineer', d.engineerName + ' · ' + d.engineer], ['Branch', S.locName(d.branch)], ['Customer', d.customer], ['Ticket No / UID / Case ID', d.callNo],
        ['Faulty spare', S.spareName(d.spare) + ' · ' + d.spare], ['Quantity', d.qty + (d.receivedQty !== undefined && d.state !== 'IN_TRANSIT' ? ' sent · ' + (d.receivedQty || 0) + ' received' + (d.shortQty ? ' · ' + d.shortQty + ' short' : '') : '')], ['Fault description', d.faultDesc], ['Condition (engineer)', d.condition],
        ['Sent to', S.dfrLocName(d)], ['Sent', U.dt(d.dispatchDate) + ' · ' + (d.mode === 'HAND' ? 'by hand' + (d.handoverTo ? ' (' + d.handoverTo + ')' : '') : d.courier + ' · docket ' + d.docketNo)], ['Raised by', d.raisedByName + ' (' + S.ROLES[d.raisedByRole] + ')'],
        ['Received at TRCE', d.receivedDate ? U.dt(d.receivedDate) + ' · ' + d.receivedByName + (d.receiptRemarks ? ' · ' + d.receiptRemarks : '') : ''], ['Rejected', d.rejectReason ? d.rejectedByName + ': ' + d.rejectReason : ''],
        ['Transaction type', S.DFR_TYPE], ['Faulty return required', 'No'], ['Exchange required', 'No'], ['Original faulty already received', d.originalFaultyAlreadyReceived ? 'Yes' : 'Not yet']]),
      h('h3', null, 'Units (repair jobs)'),
      (d.units || []).length ? h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Unit', 'S/N sent', 'S/N found', 'Repair Job ID', 'At', 'Repaired by', 'Status'].map(function (x) { return h('th', null, x); }))),
        h('tbody', null, d.units.map(function (un) { var f = un.fltId ? S.find('faulty', un.fltId) : null; return h('tr', { class: f ? 'click' : '', onclick: f ? function () { close(); S.open.faulty(f.id); } : null }, h('td', null, String(un.n)), h('td', { class: 'mono' }, un.serial || '—'), h('td', { class: 'mono' }, un.serialFound ? un.serialFound + (un.mismatch ? ' ≠' : '') : '—'), h('td', { class: 'mono' }, f ? f.id : ''), h('td', null, f ? S.locCode(f.location) : ''), h('td', null, f ? f.repairedByName || f.assignedToName || '' : ''), h('td', null, f ? unitChip(f) : d.state === 'IN_TRANSIT' ? chip(d) : d.state === 'REJECTED' ? chip(d) : U.tone('crit', 'Not received'))); })))) : null,
      (d.returns || []).length ? [h('h3', null, 'Returns to the engineer'), h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Return ID', 'Units', 'From', 'Mode', 'Dispatched', 'By', 'Status', 'Received'].map(function (x) { return h('th', null, x); }))),
        h('tbody', null, d.returns.map(function (r) { return h('tr', null, h('td', { class: 'mono' }, r.id), h('td', null, r.qty + (r.unrepaired ? ' (' + r.unrepaired + ' not repaired)' : '')), h('td', null, S.locCode(r.from)), h('td', null, r.mode === 'HAND' ? 'By hand' : r.courier + ' ' + r.docketNo), h('td', null, U.dt(r.dispatchDate)), h('td', null, r.byName), h('td', null, r.status === 'IN_TRANSIT' ? U.tone('info', 'In transit') : r.status === 'RECEIVED' ? U.tone('ok', 'Received') : r.status === 'CANCELLED' ? U.tone('mute', 'Cancelled') : U.tone('crit', S.DFR_RECEIPT[r.status] || r.status)), h('td', null, r.receivedDate ? U.dt(r.receivedDate) + (r.receiptRemarks ? ' · ' + r.receiptRemarks : '') : '')); }))))] : null,
      h('h3', null, 'History'), U.timeline(d.history));
    var dr = U.drawer(d.id, S.spareName(d.spare) + ' · ' + d.engineerName, body, acts, true);
  };

  /* ---------------- Send faulty spare for repair (Engineer / Branch Team) ----------------
     1.3.1: several faulty spares against one Ticket No / UID / Case ID in one shipment (like Raise spare request) */
  S.views['dfr-send'] = function (el, p) {
    var u = me(), st0 = st(), isAdm = u.role === 'HO_ADMIN', isTeam = u.role === 'BRANCH_TEAM' || isAdm;   // 1.4.4: HO Admin – any branch, picks the engineer
    var key = 'D' + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36);
    var v = { branch: isAdm ? ((p && p.branch) || '') : u.branch, mode: 'COURIER', dispatchDate: S.todayStr(), callNo: (p && p.callNo) || '' };
    var brOf = function () { return v.branch; };
    var dests = S.dfrDestOptions(u, brOf());
    v.sendTo = dests[0] ? dests[0].value : 'HO';
    var rows = [], seq = 0;
    function addRow() { var k = seq++; rows.push(k); v['sp_' + k] = ''; v['q_' + k] = 1; v['na_' + k] = 'No'; v['sn_' + k] = ''; v['fd_' + k] = ''; v['cd_' + k] = ''; return k; }
    addRow();
    var engs = isTeam ? S.engineersOf(brOf()) : [];
    el.appendChild(S.pageHead('Send faulty spare for repair', 'Send faulty spares straight to the Branch TRCE or an HO TRCE for repair – several spares of one ticket in one shipment. The same units are repaired and returned to ' + (isTeam ? 'the engineer' : 'you') + ' – no spare request, no faulty return, no exchange.' + (isAdm ? ' HO Admin: choose the branch and the engineer.' : '')));
    var err = h('div', { class: 'err-box', hidden: true }), grid = h('div', { class: 'form-grid' }), grid2 = h('div', { class: 'form-grid' }), itemsBox = h('div', { class: 'items-box' });
    var fields = [
      { id: 'rid', label: 'Repair Request ID', type: 'custom', render: function () { return h('div', { class: 'small muted', style: 'padding-top:8px' }, 'Generated when you submit (RR-…, one DFR-… per spare)'); } },
      { id: 'rdate', label: 'Request date', type: 'custom', render: function () { return h('div', { style: 'padding-top:8px' }, U.dt(S.todayStr())); } },
      isAdm ? { id: 'branch', label: 'Branch', type: 'select', required: true, options: st0.branches.filter(function (b) { return b.active !== false; }).map(function (b) { return { value: b.code, label: b.code + ' · ' + b.name }; }), hint: 'Branch of the engineer who sent the faulty spare.' }
        : { id: 'br', label: 'Branch', type: 'custom', render: function () { return h('div', { style: 'padding-top:8px' }, S.locName(u.branch)); } },
      isTeam ? { id: 'engineer', label: 'Engineer', type: 'select', required: true, options: function () { return engs.map(function (e) { return { value: e.empId, label: e.name + ' · ' + e.empId }; }); }, hint: 'The engineer who gets the repaired units back.' }
        : { id: 'eng', label: 'Engineer', type: 'custom', render: function () { return h('div', { style: 'padding-top:8px' }, u.name + ' · ' + u.empId); } },
      { id: 'callNo', label: 'Ticket No / UID / Case ID', placeholder: 'where applicable', list: function () { return st0.calls.filter(function (c) { return c.branch === brOf() && c.status !== 'Closed'; }).slice(-200).reverse().map(function (c) { return { value: c.ticketNo, label: c.customer }; }); } },
      { id: 'customer', label: 'Customer name', placeholder: 'optional' }];
    var fields2 = [
      { id: 'sendTo', label: 'Send to', type: 'select', required: true, placeholder: false, options: function () { return dests; }, hint: function () { return !brOf() ? 'Select the branch first.' : S.branchHasTrce(brOf()) ? 'All spares of this shipment go to the same TRCE.' : S.locName(brOf()) + ' has no Branch TRCE – send it to an HO TRCE.'; } },
      { id: 'mode', label: 'Courier / handover', type: 'select', required: true, placeholder: false, options: Object.keys(S.DFR_MODES).map(function (k) { return { value: k, label: S.DFR_MODES[k] }; }) }]
      .concat(U.courierFields(function () { return v.mode === 'COURIER'; }))
      .concat([{ id: 'docketNo', label: 'Docket / AWB / LR no.', required: true, show: function () { return v.mode === 'COURIER'; } },
        { id: 'handoverTo', label: 'Handed to (name)', placeholder: 'TRCE person who took it', show: function () { return v.mode === 'HAND'; } },
        { id: 'dispatchDate', label: 'Dispatch date', type: 'date', maxv: S.todayStr(), required: true },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true, placeholder: 'optional' }]);
    var form;
    function renderGrid(target, list) {
      U.clear(target);
      list.forEach(function (f) {
        if (f.show && !f.show(v)) return;
        var g = Object.assign({}, f); if (typeof f.options === 'function') g.options = f.options(); if (typeof f.hint === 'function') g.hint = f.hint();
        target.appendChild(U.field(g, v, function (fid) {
          if (fid === 'branch') {   // HO Admin changed the branch: its engineers, calls and TRCE options
            engs = S.engineersOf(brOf()); v.engineer = ''; dests = S.dfrDestOptions(u, brOf()); v.sendTo = dests[0] ? dests[0].value : 'HO'; setTimeout(render, 0);
          }
          if (fid === 'mode' || fid === 'courier') setTimeout(render, 0);
        }));
      });
    }
    function info(k) {
      var sp = S.spare(v['sp_' + k]);
      return h('div', { class: 'small item-info' }, sp ? [h('span', { class: 'mono' }, sp.code), sp.partNo && sp.partNo !== sp.code ? ' · P/N ' + sp.partNo : '', ' · ', sp.category || ''] : 'Spare code fills in when you pick the spare.');
    }
    function renderItems() {
      U.clear(itemsBox);
      itemsBox.appendChild(h('div', { class: 'items-head' }, h('h3', null, 'Faulty spares'), h('span', { class: 'small muted' }, rows.length + ' spare' + (rows.length === 1 ? '' : 's') + ' · one Repair Request ID')));
      rows.forEach(function (k, i) {
        var inf = h('div'); U.clear(inf).appendChild(info(k));
        var pick = U.field({ id: 'sp_' + k, label: 'Faulty spare name', type: 'spare', required: true, loc: function () { return brOf() || u.branch; } }, v, function () { U.clear(inf).appendChild(info(k)); });
        var qty = U.field({ id: 'q_' + k, label: 'Quantity', type: 'number', min: 1, max: 50, required: true }, v);
        var na = U.field({ id: 'na_' + k, label: 'Serial numbers', type: 'select', placeholder: false, options: [{ value: 'No', label: 'Enter one per unit' }, { value: 'Yes', label: 'Not available' }] }, v, function () { setTimeout(function () { U.keepPlace(itemsBox, renderItems); }, 0); });
        var rm = h('button', { type: 'button', class: 'btn btn-ghost btn-sm item-rm', title: 'Remove this spare', 'aria-label': 'Remove spare ' + (i + 1), disabled: rows.length === 1, onclick: function () { rows.splice(rows.indexOf(k), 1); U.keepPlace(itemsBox, renderItems); } }, '✕');
        var more = [v['na_' + k] === 'Yes' ? null : U.field({ id: 'sn_' + k, label: 'Serial number(s)', required: true, placeholder: 'comma separated – e.g. PCB12345, PCB12346' }, v),
          U.field({ id: 'fd_' + k, label: 'Fault description', required: true, placeholder: 'e.g. No output, relay chatter' }, v),
          U.field({ id: 'cd_' + k, label: 'Physical condition', type: 'select', options: S.FAULT_CONDITIONS }, v)];
        itemsBox.appendChild(h('div', { class: 'item-row', 'data-row': String(i + 1) }, h('div', { class: 'item-no' }, String(i + 1)), h('div', { class: 'item-main' }, pick, inf), qty, na, rm, h('div', { class: 'item-more three' }, more)));
      });
      itemsBox.appendChild(h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn', id: 'add-faulty', disabled: rows.length >= S.DFR_MAX_ITEMS, onclick: function () { var k = addRow(); U.keepPlace(itemsBox, renderItems); var e = document.getElementById('f_sp_' + k); if (e) e.focus(); } }, U.icon('plus'), 'Add another spare')));
    }
    function render() { U.keepPlace(form || grid, function () { renderGrid(grid, fields); renderItems(); renderGrid(grid2, fields2); }); }
    render();
    var submit = h('button', { class: 'btn btn-primary', type: 'submit' }, U.icon('send'), 'Send for repair'), busy = false;
    function itemsOut() { return rows.map(function (k) { return { spare: v['sp_' + k], qty: v['q_' + k], serialNA: v['na_' + k] === 'Yes', serials: v['na_' + k] === 'Yes' ? '' : v['sn_' + k], faultDesc: v['fd_' + k], condition: v['cd_' + k] }; }).filter(function (x) { return x.spare || x.serials || x.faultDesc; }); }
    form = h('form', { class: 'panel', novalidate: true, onsubmit: function (e) {
      e.preventDefault(); err.hidden = true; if (busy) return;
      try {
        busy = true; submit.disabled = true;
        var res = S.act.sendForRepair(Object.assign({}, v, { items: itemsOut(), clientKey: key }));
        U.toast(res.grp + ' sent' + (res.ids.length > 1 ? ' with ' + res.ids.length + ' spares' : '') + ' – the TRCE is notified. The same units come back after repair.', 'ok');
        S.go('dfr'); setTimeout(function () { S.open.dfr(res.id); }, 60);
      } catch (ex) { busy = false; submit.disabled = false; err.textContent = ex.message; err.hidden = false; window.scrollTo(0, 0); }
    } }, h('div', { class: 'panel-b stack' }, err, grid, itemsBox, grid2, h('div', { class: 'avail-box' }, h('strong', null, S.DFR_LABEL + ' – '), 'no other faulty spare has to be returned and no exchange is created. Track it under Direct repair & return.'), h('div', { class: 'btn-row' }, submit, h('a', { class: 'btn btn-ghost', href: '#dfr' }, 'Cancel'))));
    el.appendChild(form);
  };

  /* ---------------- Direct repair & return (all roles) ---------------- */
  var F = { eng: '', branch: '', loc: '', status: '', from: '', to: '' };
  S.views.dfr = function (el) {
    var u = me(), all = S.dfrAll().filter(function (d) { return S.dfrVisible(d, u); }).slice().reverse();
    var isEngSide = u.role === 'ENGINEER' || u.role === 'BRANCH_TEAM';
    var mineLocs = u.role === 'BRANCH_TRCE' ? [u.branch] : S.LOC_ROLES.indexOf(u.role) >= 0 ? S.hoLocsOf(u) : u.role === 'HO_ADMIN' ? S.locations() : [];
    el.appendChild(S.pageHead(u.role === 'ENGINEER' ? 'My faulty spares sent for repair' : isEngSide ? 'Direct repair & return · ' + S.locName(u.branch) : 'Direct engineer repair returns',
      isEngSide ? 'Faulty spares sent straight to a TRCE for repair. The same unit comes back – confirm receipt to close it. Nothing to return in exchange.'
        : 'Faulty spares engineers send straight for repair: receive them, repair the same unit on the Repair bench, and return it to the engineer who sent it – no faulty return, no exchange.',
      isEngSide || u.role === 'HO_ADMIN' ? [h('a', { class: 'btn btn-primary', href: '#dfr-send' }, U.icon('send'), 'Send faulty spare for repair')] : null));
    // unit-level counts
    var c = {}; Object.keys(S.DFR_STATUS).forEach(function (k) { c[k] = 0; });
    all.forEach(function (d) { var x = S.dfrCounts(d); Object.keys(x).forEach(function (k) { c[k] += x[k]; }); });
    var setF = function (k) { return function () { F.status = k; S.rerender(); }; };
    var unitsSent = all.reduce(function (a, d) { return a + d.qty; }, 0);
    el.appendChild(h('div', { class: 'kpis' }, isEngSide ? [
      kpi('Total faulty spares sent', unitsSent, all.length + ' repair request(s)', 'new', setF('')),
      kpi('Pending TRCE receipt', c.IN_TRANSIT, 'in transit to the TRCE', c.IN_TRANSIT ? 'info' : 'ok', setF('IN_TRANSIT')),
      kpi('Under repair', c.REPAIR_PENDING + c.REPAIR_IN_PROGRESS + c.AWAITING_COMPONENTS, c.AWAITING_COMPONENTS ? c.AWAITING_COMPONENTS + ' awaiting components' : 'pending or in progress', 'warn', setF('REPAIR')),
      kpi('Repair completed', c.READY_RETURN + c.UNREPAIRED_READY, 'ready to come back', 'ok', setF('READY')),
      kpi('Repaired spare in transit', c.RETURN_TRANSIT, 'confirm receipt when it arrives', c.RETURN_TRANSIT ? 'crit' : 'ok', setF('RETURN_TRANSIT')),
      kpi('Closed', c.CLOSED, (c.RETURN_DISCREPANCY + c.NOT_RECEIVED) ? (c.RETURN_DISCREPANCY + c.NOT_RECEIVED) + ' with discrepancy' : 'received back', 'rep', setF('CLOSED'))] : [
      kpi('Awaiting receipt', c.IN_TRANSIT, 'sent by engineers', c.IN_TRANSIT ? 'crit' : 'ok', setF('IN_TRANSIT')),
      kpi('Pending repair', c.REPAIR_PENDING, 'on the bench', 'warn', setF('REPAIR_PENDING')),
      kpi('Repair in progress', c.REPAIR_IN_PROGRESS, '', 'info', setF('REPAIR_IN_PROGRESS')),
      kpi('Awaiting components', c.AWAITING_COMPONENTS, '', c.AWAITING_COMPONENTS ? 'warn' : 'ok', setF('AWAITING_COMPONENTS')),
      kpi('Ready for return', c.READY_RETURN + c.UNREPAIRED_READY, c.UNREPAIRED_READY ? c.UNREPAIRED_READY + ' not repaired' : 'repair completed', c.READY_RETURN ? 'crit' : 'ok', setF('READY')),
      kpi('Pending engineer receipt', c.RETURN_TRANSIT, 'dispatched to engineers', 'info', setF('RETURN_TRANSIT')),
      kpi('Closed', c.CLOSED, (c.RETURN_DISCREPANCY + c.NOT_RECEIVED + c.BER) ? (c.RETURN_DISCREPANCY + c.NOT_RECEIVED) + ' discrepancy · ' + c.BER + ' BER' : '', 'rep', setF('CLOSED'))]));
    gap(el);
    // action panels
    var unitCols = [
      { label: 'Repair request', value: function (x) { return x.d.id; }, render: function (x) { return h('div', null, h('div', { class: 'mono nowrap' }, x.d.id), h('div', { class: 'small muted' }, x.d.engineerName + ' · ' + x.d.branch)); } },
      { label: 'Spare', value: function (x) { return S.spareName(x.d.spare); }, render: function (x) { return h('div', { class: 'cell-wrap' }, S.spareName(x.d.spare), h('div', { class: 'small muted' }, x.sub)); } }];
    if (isEngSide) {
      var rets = [];
      all.forEach(function (d) { openReturns(d).forEach(function (r) { rets.push({ d: d, r: r, sub: r.qty + ' unit(s) · ' + (r.mode === 'HAND' ? 'by hand' : r.courier + ' ' + r.docketNo) + ' · sent ' + U.dt(r.dispatchDate) }); }); });
      el.appendChild(h('div', { class: 'panel' }, U.grid({ title: u.role === 'ENGINEER' ? 'My repaired spare returns – confirm receipt' : 'Repaired spares on the way to engineers', rows: rets, search: false, onRow: function (x) { S.open.dfr(x.d.id); }, emptyTitle: 'Nothing on the way', empty: 'When the TRCE dispatches your repaired spare it shows here.', columns: unitCols.concat([
        { label: 'Return ID', value: function (x) { return x.r.id; }, cls: 'mono' }, { label: 'From', value: function (x) { return S.locCode(x.r.from); } },
        { label: '', nosort: true, noExport: true, cls: 'act-col', render: function (x) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function (e) { e.stopPropagation(); S.dlg.dfrConfirm(x.d, x.r); } }, 'Confirm receipt'); } }]) })));
      gap(el);
    } else if (isTrce(u)) {
      if (u.role !== 'TRCE_ENGINEER') {
        var inb = all.filter(function (d) { return d.state === 'IN_TRANSIT' && trceAt(u, d.destLoc); }).map(function (d) { return { d: d, sub: d.qty + ' unit(s)' + (d.units.some(function (x) { return x.serial; }) ? ' · S/N ' + d.units.map(function (x) { return x.serial; }).filter(Boolean).join(', ') : '') }; });
        el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Faulty spares received from engineers – to receive', rows: inb, search: false, onRow: function (x) { S.open.dfr(x.d.id); }, emptyTitle: 'Nothing on the way', empty: 'Faulty spares engineers send to you for repair arrive here.', columns: unitCols.concat([
          { label: 'Sent', value: function (x) { return x.d.dispatchDate; }, render: function (x) { return h('div', { class: 'nowrap' }, U.dt(x.d.dispatchDate), h('div', { class: 'small muted' }, x.d.mode === 'HAND' ? 'by hand' : x.d.courier + ' ' + x.d.docketNo)); } },
          { label: 'Fault', value: function (x) { return x.d.faultDesc; }, render: function (x) { return h('div', { class: 'cell-wrap small' }, x.d.faultDesc); } },
          { label: '', nosort: true, noExport: true, cls: 'act-col', render: function (x) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function (e) { e.stopPropagation(); S.dlg.dfrReceive(x.d); } }, 'Receive'); } }]) })));
        gap(el);
      }
      var rdy = [];
      all.forEach(function (d) { var r = readyUnits(d, u); if (r.length) rdy.push({ d: d, units: r, sub: r.length + ' unit(s) at ' + S.locCode(r[0].location) + ' · ' + r.map(function (f) { return (f.status === 'REPAIRED' ? '' : 'NOT repaired ') + 'S/N ' + f.oldSerial; }).join(', ') }); });
      el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Ready to return to engineers', rows: rdy, search: false, onRow: function (x) { S.open.dfr(x.d.id); }, emptyTitle: 'Nothing ready', empty: 'Units repaired on the Repair bench that came directly from an engineer wait here.', columns: unitCols.concat([
        { label: 'Engineer', value: function (x) { return x.d.engineerName; } },
        { label: '', nosort: true, noExport: true, cls: 'act-col', render: function (x) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function (e) { e.stopPropagation(); S.dlg.dfrReturn(x.d, x.units); } }, 'Return to engineer'); } }]) })));
      gap(el);
    }
    // register with filters
    var engSel = h('input', { class: 'input', placeholder: 'Engineer', 'aria-label': 'Engineer', value: F.eng, style: 'max-width:160px', oninput: function () { F.eng = engSel.value; clearTimeout(engSel._t); engSel._t = setTimeout(draw, 200); } });
    var brSel = h('select', { class: 'input', 'aria-label': 'Branch', onchange: function () { F.branch = brSel.value; draw(); } }, h('option', { value: '' }, 'All branches'), st().branches.map(function (b) { return h('option', { value: b.code, selected: F.branch === b.code }, b.code); }));
    var locSel = h('select', { class: 'input', 'aria-label': 'TRCE location', onchange: function () { F.loc = locSel.value; draw(); } }, h('option', { value: '' }, 'All TRCE locations'), S.HO_SITES.map(function (x) { return h('option', { value: x.code, selected: F.loc === x.code }, 'HO TRCE ' + x.city); }), h('option', { value: 'BRANCH', selected: F.loc === 'BRANCH' }, 'Branch TRCEs'));
    var stSel = h('select', { class: 'input', 'aria-label': 'Repair status', onchange: function () { F.status = stSel.value; draw(); } }, h('option', { value: '' }, 'All statuses'), [['REPAIR', 'Under repair (any)'], ['READY', 'Ready for return (any)']].concat(Object.keys(S.DFR_STATUS).map(function (k) { return [k, S.DFR_STATUS[k].label]; })).map(function (x) { return h('option', { value: x[0], selected: F.status === x[0] }, x[1]); }));
    var fromIn = h('input', { class: 'input', type: 'date', 'aria-label': 'From date', value: F.from, onchange: function () { F.from = fromIn.value; draw(); } });
    var toIn = h('input', { class: 'input', type: 'date', 'aria-label': 'To date', value: F.to, onchange: function () { F.to = toIn.value; draw(); } });
    var holder = h('div', { class: 'panel' });
    el.appendChild(h('div', { class: 'filters', style: 'margin-bottom:12px' }, u.role === 'ENGINEER' ? null : engSel, isEngSide || u.role === 'BRANCH_TRCE' ? null : brSel, locSel, stSel, fromIn, toIn));
    el.appendChild(holder);
    function passStatus(d) {
      if (!F.status) return true;
      var cnt = S.dfrCounts(d);
      if (F.status === 'REPAIR') return cnt.REPAIR_PENDING + cnt.REPAIR_IN_PROGRESS + cnt.AWAITING_COMPONENTS > 0;
      if (F.status === 'READY') return cnt.READY_RETURN + cnt.UNREPAIRED_READY > 0;
      if (F.status === 'CLOSED') return d.state === 'CLOSED';
      return cnt[F.status] > 0 || S.dfrStatus(d).key === F.status;
    }
    function draw() {
      var rows = all.filter(function (d) {
        if (F.eng && (d.engineerName + ' ' + d.engineer).toLowerCase().indexOf(F.eng.toLowerCase()) < 0) return false;
        if (F.branch && d.branch !== F.branch) return false;
        if (F.loc && (F.loc === 'BRANCH' ? d.dest !== 'BRANCH' : d.destLoc !== F.loc)) return false;
        if (F.from && d.ts.slice(0, 10) < F.from) return false;
        if (F.to && d.ts.slice(0, 10) > F.to) return false;
        return passStatus(d);
      });
      U.clear(holder).appendChild(U.grid({ title: 'Direct Faulty Repair & Return Register', sub: rows.length + ' repair request(s)', rows: rows, onRow: function (d) { S.open.dfr(d.id); }, exportName: 'Direct repair requests', placeholder: 'Filter by request, spare, serial…',
        tools: h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { S.exportDfr(rows); } }, U.icon('download'), 'Register (Excel)'),
        columns: [
          { label: 'Repair request', key: 'id', render: function (d) { return h('div', null, h('div', { class: 'mono nowrap' }, S.dfrGroupId(d)), d.grp ? h('div', { class: 'small muted mono' }, d.id) : null); } }, { label: 'Repair item', key: 'id', noShow: true },
          { label: 'Ticket No / UID / Case ID', key: 'callNo', noShow: true }, { label: 'Date', key: 'ts', render: function (d) { return h('span', { class: 'nowrap' }, U.dt(d.ts)); }, exp: function (d) { return d.ts.slice(0, 10); } },
          { label: 'Engineer', value: function (d) { return d.engineerName; }, render: function (d) { return h('div', null, d.engineerName, h('div', { class: 'small muted' }, d.branch)); } }, { label: 'Branch', key: 'branch', noShow: true },
          { label: 'TRCE', value: function (d) { return d.dest === 'BRANCH' ? 'Branch TRCE ' + d.destLoc : S.locCode(d.destLoc); } },
          { label: 'Spare', value: function (d) { return S.spareName(d.spare); }, render: function (d) { return h('div', { class: 'cell-wrap' }, S.spareName(d.spare), h('div', { class: 'small muted mono' }, d.units.map(function (x) { return x.serial; }).filter(Boolean).join(', ') || 'S/N not recorded')); } },
          { label: 'Serial numbers', value: function (d) { return d.units.map(function (x) { return x.serialFound || x.serial; }).filter(Boolean).join(', '); }, noShow: true },
          { label: 'Qty', key: 'qty', num: true },
          { label: 'Status', value: function (d) { return S.dfrStatus(d).label; }, render: function (d) { return h('div', null, chip(d), d.receiptDiscrepancy ? h('div', null, U.tone('crit', 'Receipt discrepancy')) : null); } },
          { label: 'Progress', nosort: true, noExport: true, render: function (d) { return U.dfrRoute(d, true); } },
          { label: 'Next step', value: function (d) { var n = S.dfrNext(d); return n.label ? n.label + ' – ' + n.who : ''; }, noShow: true },
          { label: 'Age', value: function (d) { return U.ago(d.ts); }, sortv: function (d) { return d.ts; }, cls: 'nowrap' }] }));
    }
    draw();
    void mineLocs;
  };

  /* repair bench helpers */
  S.dfrReadyAt = function (u) { return S.dfrAll().filter(function (d) { return readyUnits(d, u).length; }); };
  S.dfrBadge = function (u) {
    var all = S.dfrAll();
    if (u.role === 'ENGINEER') return all.reduce(function (a, d) { return a + (d.engineer === u.empId ? openReturns(d).length : 0); }, 0);
    if (u.role === 'BRANCH_TEAM') return 0;
    if (!isTrce(u)) return 0;
    return all.reduce(function (a, d) { return a + (d.state === 'IN_TRANSIT' && u.role !== 'TRCE_ENGINEER' && trceAt(u, d.destLoc) ? 1 : 0) + (readyUnits(d, u).length ? 1 : 0); }, 0);
  };
})();
