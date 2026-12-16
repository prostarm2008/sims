/* SIMS faulty spare collection, receipt, repair (branch + HO) and scrap */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, C = window.SIMS_CONFIG;

  function ageDays(f) { return S.daysBetween(f.installedAt, S.clock.now()); }
  function lvl(f) { var a = ageDays(f); return C.faultyReminderDays.filter(function (d) { return a >= d; }).length; }
  function benchAge(f) { return f.awaitingSince ? S.daysBetween(f.awaitingSince, S.clock.now()) : 0; }
  function benchLvl(f) { var a = benchAge(f); return C.repairReminderDays.filter(function (d) { return a >= d; }).length; }

  /* ---------------- dialogs ---------------- */
  S.dlg.returnFaulty = function (f) {
    var hasTrce = S.branchHasTrce(f.branch), isEng = S.session.user.role === 'ENGINEER', br = S.branch(f.branch), defHo = br && S.isHO(br.hoLoc) ? br.hoLoc : S.HO;
    var viaHo = function (v) { return v.returnTo && v.returnTo !== 'BRANCH'; };
    U.formModal({
      title: 'Return faulty spare · ' + f.id, subtitle: S.spareName(f.spare) + ' removed at call ' + f.callNo + ' (' + f.engineerName + ')',
      fields: [
        { id: 'oldSerial', label: 'Old spare serial number', required: true, placeholder: 'printed on the board label' },
        { id: 'returnDate', label: 'Return date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true },
        { id: 'condition', label: 'Condition', type: 'select', options: S.FAULT_CONDITIONS, required: true },
        { id: 'returnTo', label: 'Send to', type: 'select', placeholder: false, options: (hasTrce ? [{ value: 'BRANCH', label: 'Branch TRCE (' + S.locName(f.branch) + ')' }] : []).concat(S.hoOptions().map(function (o) { return { value: o.value, label: o.label + (hasTrce ? ' – directly by courier' : '') }; })), value: hasTrce ? 'BRANCH' : defHo, dynamic: true, hint: hasTrce ? '' : S.locName(f.branch) + ' has no Branch TRCE – send it to an HO TRCE location.' },
      ].concat(U.courierFields(function (v) { return viaHo(v) || isEng; }, isEng ? 'Courier / transporter (Hand carry if you bring it yourself)' : null)).concat([
        { id: 'docketNo', label: 'Docket / tracking / LR no.', show: function (v) { return viaHo(v) || isEng; } },
        { id: 'dispatchDate', label: 'Dispatch date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), show: function (v) { return viaHo(v) || isEng; } },
        { id: 'photo', label: 'Photo of the faulty spare', type: 'photo', full: true, hint: 'Show the serial label and any burn marks. Resized on your phone before upload.' },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }]),
      submitLabel: 'Submit return',
      onSubmit: function (v) {
        var go = function (photo) { return S.act.submitFaultyReturn(Object.assign({}, v, { id: f.id, photo: photo })); };
        return v.photo ? S.uploadPhoto(v.photo, f.id + '.jpg').then(go) : go('');
      },
      success: function (r) { return r.status === 'IN_TRANSIT_HO' ? 'Faulty spare sent to HO.' : 'Faulty spare returned to the Branch TRCE.'; }
    });
  };
  function trceEngOptions(loc) { return S.trceEngineers(loc).map(function (e) { var n = S.state().faulty.filter(function (x) { return x.assignedTo === e.userId && (x.status === 'AWAITING_REPAIR' || x.status === 'REPAIR_IN_PROGRESS'); }).length; return { value: e.userId, label: e.name + ' · ' + e.userId + ' (' + n + ' on bench)' }; }); }
  S.dlg.receiveFaulty = function (f) {
    var atHO = f.status === 'IN_TRANSIT_HO';
    U.formModal({ title: 'Receive faulty spare · ' + f.id, subtitle: S.spareName(f.spare) + ' · S/N ' + f.oldSerial + ' · ' + f.condition,
      intro: f.photo ? h('img', { class: 'photo-prev', src: f.photo, alt: 'Photo submitted with the return', style: 'margin-bottom:10px' }) : null,
      fields: [
        { id: 'receivedDate', label: 'Received date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true, hint: atHO ? 'Date it reached the Central TRCE.' : 'Date the engineer / branch team handed it to you (returned ' + U.dt(f.returnDate) + ').' },
        { id: 'assignTo', label: 'Hand over to TRCE engineer', type: 'select', options: trceEngOptions(S.fltHoLoc(f)), show: function () { return atHO; }, placeholder: '— Hand over later —', hint: 'Central TRCE does not repair. Pick the TRCE engineer who will repair it, or hand over later from the repair centre.' },
        { id: 'remarks', label: 'Remarks on receipt', type: 'textarea', full: true, placeholder: 'Serial matches, physical condition…' }],
      submitLabel: 'Receive into faulty stock',
      onSubmit: function (v) { return S.act.receiveFaulty({ id: f.id, receivedDate: v.receivedDate, assignTo: atHO ? v.assignTo : '', remarks: v.remarks }); },
      success: function (r, v) { return f.id + ' received' + (atHO ? (v.assignTo ? ' and handed over for repair.' : ' – hand it over to a TRCE engineer.') : ' – awaiting repair.'); } });
  };
  S.dlg.assignRepair = function (list) {
    list = [].concat(list);
    U.formModal({ title: list.length > 1 ? 'Hand over ' + list.length + ' faulty units' : 'Hand over ' + list[0].id + ' for repair', subtitle: list.length > 1 ? 'To one TRCE engineer of the Central TRCE' : S.spareName(list[0].spare) + ' · S/N ' + list[0].oldSerial + (list[0].assignedToName ? ' · now with ' + list[0].assignedToName : ''),
      intro: list.some(function (f) { return f.notRepairableTag; }) ? h('div', { class: 'avail-box warn', style: 'margin-bottom:10px' }, list.filter(function (f) { return f.notRepairableTag; }).map(function (f) { return h('div', null, h('strong', null, f.id + ': ' + f.notRepairableTag), ' – ' + (f.repairAttempts || []).map(function (a) { return a.name + (a.findings ? ' (' + a.findings + ')' : ''); }).join('; ')); })) : null,
      fields: [{ id: 'engineer', label: 'TRCE engineer of ' + S.hoName(list[0].location), type: 'select', options: trceEngOptions(list[0].location), required: true }, { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: 'Hand over', onSubmit: function (v) { return S.act.assignRepair({ ids: list.map(function (f) { return f.id; }), engineer: v.engineer, remarks: v.remarks }); },
      success: function (r) { return r.count + ' unit(s) handed over for repair.'; } });
  };
  S.dlg.repairOutcome = function (f) {
    var atHO = S.isHO(f.location), fb = S.branch(f.branch), dfr = f.kind === 'DFR';
    var back = { value: 'BACK_TO_HO', label: 'Not repairable from my end – send back to HO TRCE (as faulty)' };
    var opts = dfr ? [{ value: 'REPAIRED', label: 'Repaired successfully – return to engineer ' + f.engineerName }, { value: 'RETURN_UNREPAIRED', label: 'Repair unsuccessful – return unrepaired to the engineer' }]
        .concat(atHO ? [back, { value: 'SCRAP', label: 'Beyond economical repair – recommend scrap (HO Admin)' }] : [{ value: 'NOT_REPAIRABLE', label: 'Repair not possible here – send to HO repair centre' }])
      : atHO ? [{ value: 'REPAIRED', label: 'Repaired – hold for handover to HO TRCE' }, back, { value: 'SCRAP', label: 'Not repairable – recommend scrap' }]
      : [{ value: 'REPAIRED', label: 'Repair successful' }, { value: 'NOT_REPAIRABLE', label: 'Repair not possible – send to HO repair centre' }];
    var parts = S.compPartsField ? S.compPartsField() : null, tk = 'T' + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36);
    var used = (S.state().componentConsumption || []).filter(function (c) { return c.repairId === f.id; });
    U.formModal({
      title: 'Repair result · ' + f.id, subtitle: S.spareName(f.spare) + ' · S/N ' + f.oldSerial + ' · at ' + S.locName(f.location), wide: !!parts,
      intro: h('div', { class: 'small muted', style: 'margin-bottom:10px' }, h('div', null, h('strong', null, 'Repair type: ' + S.repairType(f)), ' – ' + S.repairTypeNote(f) + '.'), (f.repairStartedAt ? 'Repair started ' + U.dtt(f.repairStartedAt) : 'Repair not started yet – saving the result records start and completion') + ' · completion date and time are recorded when you save.' + (used.length ? ' Components already recorded on this repair: ' + used.map(function (c) { return S.compConsumedNet(c) + ' × ' + c.name; }).join(', ') + '.' : '')),
      fields: [
        { id: 'outcome', label: 'Outcome', type: 'select', options: opts, required: true, dynamic: true },
        { id: 'doneDate', label: 'Repair completed on', type: 'date', value: S.todayStr(), required: true, hint: 'The day the repair work was finished – also the date of the components used below. Enter results on the same day (TRCE performance KPI).' },
        { id: 'findings', label: 'Repair findings', type: 'textarea', full: true, placeholder: 'What was wrong – e.g. gate driver failed, Q3/Q4 MOSFETs shorted', hint: function (v) { return v.outcome === 'BACK_TO_HO' ? 'Required – what you tried and why it could not be repaired. Components used below are still taken from your stock against this unit.' : ''; } },
        { id: 'components', label: 'Components replaced (text)', show: function (v) { return (v.outcome === 'REPAIRED' || v.outcome === 'RETURN_UNREPAIRED') && (!parts || !(S.state().componentMaster || []).length); }, placeholder: 'e.g. MOSFET pair, fuse, driver IC' },
        parts,
        { id: 'cost', label: 'Other repair cost ₹ (labour, outside work)', type: 'number', min: 0, show: function (v) { return v.outcome === 'REPAIRED'; } }]
        .filter(Boolean)
        .concat(U.courierFields(function (v) { return v.outcome === 'NOT_REPAIRABLE'; })).concat([
        { id: 'docketNo', label: 'Docket / AWB / LR no.', show: function (v) { return v.outcome === 'NOT_REPAIRABLE'; } },
        { id: 'hoLoc', label: 'Send to HO TRCE', type: 'select', options: S.hoOptions(), value: fb && S.isHO(fb.hoLoc) ? fb.hoLoc : S.HO, placeholder: false, required: true, show: function (v) { return v.outcome === 'NOT_REPAIRABLE'; } },
        { id: 'remarks', label: 'Test result / remarks', type: 'textarea', full: true, required: false, hint: function (v) { return v.outcome === 'SCRAP' ? 'Required – HO Admin sees this when approving scrap.' : ''; } }]),
      submitLabel: 'Save result',
      onSubmit: function (v) {
        var p = Object.assign({}, v, { id: f.id, token: tk });
        if (parts) { p.parts = S.compCleanLines(v.parts); p.components = [p.parts.map(function (x) { return x.qty + ' × ' + S.compName(x.code); }).join(', '), v.components || ''].filter(Boolean).join(' · '); }
        var r = S.act.repairOutcome(p);
        return p.parts && p.parts.length ? S.compSaved(r) : r;
      },
      success: function (r, v) { if (v.outcome === 'BACK_TO_HO') return (r.consumption ? r.consumption.qty + ' component unit(s) taken from your stock. ' : '') + 'Sent back to ' + S.hoName(f.location) + ' as faulty – tagged “Not Repairable from my End”. HO TRCE hands it to a TRCE engineer.'; if (dfr && (v.outcome === 'REPAIRED' || v.outcome === 'RETURN_UNREPAIRED')) return (r.consumption ? r.consumption.qty + ' component unit(s) taken from your stock. ' : '') + (v.outcome === 'REPAIRED' ? 'Repaired' : 'Recorded as not repaired') + ' – return it to ' + f.engineerName + ' (Direct repair & return → Ready to return).'; return (r.consumption ? r.consumption.qty + ' component unit(s) taken from your stock. ' : '') + (r.scrapId ? 'Scrap ' + r.scrapId + ' sent to HO Admin for approval.' : v.outcome === 'NOT_REPAIRABLE' ? 'Sent to ' + S.hoName(v.hoLoc) + '.' : S.isHO(f.location) ? 'Repaired – hand it over to HO TRCE (Repaired – with me).' : 'Repaired – held with Branch TRCE for handover.'); }
    });
  };
  S.dlg.repairHold = function (f) {
    var on = !f.awaitingComponents;
    U.formModal({ title: (on ? 'Awaiting components · ' : 'Resume repair · ') + f.id, subtitle: S.spareName(f.spare) + ' · S/N ' + f.oldSerial,
      fields: [{ id: 'remarks', label: on ? 'Components awaited' : 'Remarks', type: 'textarea', required: on, full: true, placeholder: on ? 'e.g. IGBT FF300R12 ×2 – requested from Mumbai component store' : '' }],
      submitLabel: on ? 'Put on hold' : 'Resume', onSubmit: function (v) { return S.act.repairHold({ id: f.id, hold: on, remarks: v.remarks }); }, success: on ? 'Marked awaiting components.' : 'Repair resumed.' });
  };
  S.dlg.handover = function (sc, max) {
    var atHO = S.session.user.role === 'TRCE_ENGINEER';
    U.formModal({ title: 'Hand over repaired spares', subtitle: S.spareName(sc) + ' · ' + max + (atHO ? ' repaired at the Central TRCE' : ' with Branch TRCE'),
      fields: [{ id: 'qty', label: 'Quantity to hand over', type: 'number', min: 1, maxv: max, value: max, required: true }, { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: atHO ? 'Hand over to HO TRCE' : 'Hand over to Branch Team', onSubmit: function (v) { return S.act.handoverRepaired({ spare: sc, qty: v.qty, remarks: v.remarks }); },
      success: atHO ? 'Handed over – HO TRCE now sees it under Repair bench → Handed over by TRCE engineers and confirms receipt.' : 'Moved to branch repaired stock – the Branch Team can issue it.' });
  };
  // HO TRCE confirms a TRCE engineer's handover (with the date the units actually reached HO TRCE)
  S.dlg.receiveHandover = function (x) {
    U.formModal({ title: 'Receive repaired spares', subtitle: x.qty + ' × ' + S.spareName(x.spare) + ' · handed over by ' + x.byName + ' on ' + U.dt(x.ts),
      fields: [{ id: 'receivedDate', label: 'Received date', type: 'date', value: S.todayStr(), maxv: S.todayStr(), required: true, hint: 'Date the repaired units reached you.' },
        { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
      submitLabel: 'Receive into HO repaired stock', onSubmit: function (v) { return S.act.receiveHandover({ id: x.id, receivedDate: v.receivedDate, remarks: v.remarks }); },
      success: x.qty + ' repaired ' + S.spareName(x.spare) + ' received – now in HO repaired stock, available to dispatch.' });
  };

  /* ---------------- drawers ---------------- */
  S.open.faulty = function (id) {
    var f = S.find('faulty', id); if (!f) return U.toast('Faulty record not found', 'err');
    var u = S.session.user, acts = [], close = function () { dr.close(); };
    if (f.status === 'PENDING_RETURN' && ((['BRANCH_TEAM', 'BRANCH_TRCE'].indexOf(u.role) >= 0 && u.branch === f.branch) || (u.role === 'ENGINEER' && f.engineer === u.empId))) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.returnFaulty(f); } }, 'Submit return'));
    if ((f.status === 'RETURN_SUBMITTED' && u.role === 'BRANCH_TRCE' && u.branch === f.branch) || (f.status === 'IN_TRANSIT_HO' && u.role === 'HO_TRCE' && S.worksAt(u, S.fltHoLoc(f)))) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.receiveFaulty(f); } }, 'Receive'));
    var benchSt = f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS';
    var onBench = benchSt && ((S.isHO(f.location) && u.role === 'TRCE_ENGINEER' && f.assignedTo === u.userId) || (f.location === u.branch && u.role === 'BRANCH_TRCE'));
    if (benchSt && S.isHO(f.location) && u.role === 'HO_TRCE' && S.worksAt(u, f.location)) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.assignRepair(f); } }, f.assignedTo ? 'Re-assign TRCE engineer' : 'Hand over to TRCE engineer'));
    if (onBench && f.status === 'AWAITING_REPAIR') acts.push(h('button', { class: 'btn', onclick: function () { close(); S.run('startRepair', { id: f.id }, 'Repair started.'); } }, 'Start repair'));
    if (onBench && S.compOwnerOfUser && (u.role === 'TRCE_ENGINEER' || u.role === 'BRANCH_TRCE')) acts.push(h('button', { class: 'btn', onclick: function () { close(); S.dlg.compConsume({ faulty: f }); } }, U.icon('cpu'), 'Components used'));
    if (onBench) acts.push(h('button', { class: 'btn', onclick: function () { close(); S.dlg.repairHold(f); } }, f.awaitingComponents ? 'Components arrived' : 'Awaiting components'));
    if (onBench) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.repairOutcome(f); } }, 'Record result'));
    var dfrRec = f.kind === 'DFR' ? S.find('repairReturns', f.dfrId) : null;
    if (dfrRec && f.dfrState === 'READY' && ((S.isHO(f.location) && (u.role === 'HO_TRCE' || u.role === 'TRCE_ENGINEER') && S.worksAt(u, f.location)) || (u.role === 'BRANCH_TRCE' && u.branch === f.location))) acts.push(h('button', { class: 'btn btn-primary', onclick: function () { close(); S.dlg.dfrReturn(dfrRec, [f]); } }, U.icon('truck'), 'Return to engineer'));
    var cons = (S.state().componentConsumption || []).filter(function (c) { return c.repairId === f.id; });
    var body = h('div', { class: 'stack' },
      h('div', { class: 'btn-row' }, U.chip(S.FLT_STATUS, f.status), f.status === 'PENDING_RETURN' ? h('span', { class: 'small' }, U.level(lvl(f)), ' ' + ageDays(f) + (f.opening ? ' days since the opening stock upload' : ' days since installation')) : null),
      f.photo ? h('img', { class: 'photo-prev', src: f.photo, alt: 'Photo of returned spare' }) : null,
      f.kind === 'DFR' ? h('div', { class: 'avail-box ok' }, h('strong', null, S.DFR_LABEL + ' · '), h('a', { href: 'javascript:void 0', onclick: function () { close(); S.open.dfr(f.dfrId); } }, f.dfrId), ' – sent directly by engineer ' + f.engineerName + '. Repair this unit and return it to the engineer; no faulty return or exchange.', f.dfrState ? h('div', { class: 'small' }, 'Return: ', U.tone(S.DFR_STATUS[S.dfrUnitState(f)].tone, S.DFR_STATUS[S.dfrUnitState(f)].label)) : null) : null,
      (f.repairAttempts || []).length ? h('div', { class: 'avail-box warn' }, h('strong', null, (f.status === 'AWAITING_REPAIR' && !f.assignedTo ? f.notRepairableTag + ' – waiting for HO TRCE to hand it to a TRCE engineer' : 'Earlier repair attempts')), (f.repairAttempts || []).map(function (a) { return h('div', { class: 'small' }, U.dtt(a.at) + ' · ' + a.name + ': ' + [a.findings, a.remarks].filter(Boolean).join(' · ') + (a.consumed ? ' · ' + a.consumed + ' component unit(s) used' : '')); })) : null,
      f.awaitingComponents ? h('div', { class: 'avail-box warn' }, h('strong', null, 'Awaiting components'), ' since ' + U.dtt(f.awaitingComponentsSince) + (f.awaitingComponentsNote ? ' – ' + f.awaitingComponentsNote : '')) : null,
      U.kv([['Repair type', S.repairType(f)], ['Spare', S.spareName(f.spare) + ' · ' + f.spare], ['Fault description', f.faultDesc], ['Serial sent by engineer', f.serialMismatch ? f.sentSerial + ' (mismatch)' : ''], ['Old serial', f.oldSerial ? h('span', { class: 'mono' }, f.oldSerial) : 'not yet returned'], ['Condition', f.condition],
        ['Request', f.reqId ? h('a', { href: 'javascript:void 0', onclick: function () { close(); S.open.request(f.reqId); } }, f.reqId) : (f.opening ? 'Opening stock (faulty on shelf at go-live)' : '')], ['Ticket No / UID / Case ID', f.callNo ? f.callNo + ' · ' + f.customer : ''],
        ['Returned by', f.returnedByName], ['Dispatch date', f.dispatchDate ? U.dt(f.dispatchDate) : ''],
        ['Branch', S.locName(f.branch)], ['Now at', f.location === 'SITE' ? 'Customer site' : f.location === 'IN_TRANSIT' ? 'In transit to HO' : S.locName(f.location)],
        ['Engineer', f.engineerName], ['Installed', U.dt(f.installedAt)], ['New serial fitted', f.newSerial], ['Returned', U.dt(f.returnDate)],
        ['Courier', f.courier ? f.courier + ' ' + (f.docketNo || '') : ''], ['Received', f.receivedDate ? U.dt(f.receivedDate) : ''],
        ['TRCE engineer', f.assignedToName ? f.assignedToName + (f.assignedAt ? ' · since ' + U.dt(f.assignedAt) : '') : (S.isHO(f.location) && benchSt ? 'Not handed over yet' : '')], ['Repaired by', f.repairedByName ? f.repairedByName + ' at ' + S.locName(f.repairLoc) : ''],
        ['Repair started', f.repairStartedAt ? U.dtt(f.repairStartedAt) : ''], ['Repair completed', f.repairCompletedAt ? U.dtt(f.repairCompletedAt) : ''], ['Findings', f.repairFindings],
        ['Components', f.componentsReplaced], ['Repair cost', f.repairCost ? U.inr(f.repairCost) : ''], ['Turnaround', S.metrics.tat(f) !== null ? S.metrics.tat(f).toFixed(1) + ' days' : ''],
        ['Scrap', f.scrapId ? h('a', { href: 'javascript:void 0', onclick: function () { close(); S.open.scrap(f.scrapId); } }, f.scrapId) : '']]),
      cons.length ? [h('h3', null, 'Components used in this repair'), S.compConsTable(cons)] : null,
      h('h3', null, 'History'), U.timeline(f.history));
    var dr = U.drawer(f.id, S.spareName(f.spare), body, acts, cons.length > 0);
  };
  S.open.scrap = function (id) {
    var s = S.find('scrap', id); if (!s) return;
    var u = S.session.user, acts = [];
    if (u.role === 'HO_ADMIN' && s.status === 'APPROVAL_PENDING') acts.push(h('button', { class: 'btn btn-danger', onclick: function () { dr.close(); scrapDecide(s, 'REJECT'); } }, 'Reject'), h('button', { class: 'btn btn-primary', onclick: function () { dr.close(); scrapDecide(s, 'APPROVE'); } }, 'Approve scrap'));
    var dr = U.drawer(s.id, S.spareName(s.spare) + ' · S/N ' + s.serial, h('div', { class: 'stack' }, h('div', null, U.chip(S.SCR_STATUS, s.status)),
      U.kv([['Faulty record', h('a', { href: 'javascript:void 0', onclick: function () { dr.close(); S.open.faulty(s.fltId); } }, s.fltId)], ['From branch', S.locName(s.branch)], ['Book value', U.inr(s.value)], ['Reason', s.reason], ['Recommended by', s.recommendedByName + ' · ' + U.dtt(s.ts)], ['Approved by', s.approvedByName ? s.approvedByName + ' · ' + U.dtt(s.approvedAt) : ''], ['Disposed', s.disposedAt ? U.dt(s.disposedAt) + ' · ' + s.vendor + (s.disposalRef ? ' · ' + s.disposalRef : '') : '']]),
      h('h3', null, 'History'), U.timeline(s.history)), acts);
  };
  function scrapDecide(s, d) {
    U.formModal({ title: (d === 'APPROVE' ? 'Approve scrap ' : 'Reject scrap ') + s.id, subtitle: S.spareName(s.spare) + ' · book value ' + U.inr(s.value), intro: h('div', { class: 'avail-box', style: 'margin-bottom:10px' }, 'HO TRCE finding: ' + s.reason),
      fields: [{ id: 'remarks', label: d === 'APPROVE' ? 'Remarks' : 'Why should it be repaired?', type: 'textarea', required: d !== 'APPROVE', full: true }],
      submitLabel: d === 'APPROVE' ? 'Approve scrap' : 'Reject – back to repair', danger: d !== 'APPROVE',
      onSubmit: function (v) { return S.act.scrapDecision({ id: s.id, decision: d, remarks: v.remarks }); }, success: d === 'APPROVE' ? 'Scrap approved – ready for disposal.' : 'Sent back to the HO repair queue.' });
  }

  /* ---------------- Faulty returns page ---------------- */
  var fTab = 'pending';
  S.views.faulty = function (el) {
    var u = S.session.user, st = S.state(), scope = S.scopeFilter(u), isBranch = u.role === 'BRANCH_TEAM' || u.role === 'BRANCH_TRCE', isEng = u.role === 'ENGINEER';
    var all = st.faulty.filter(function (f) { return scope(f) || (isBranch && f.branch === u.branch); });
    var T = {
      pending: ['Pending return', function (f) { return f.status === 'PENDING_RETURN'; }],
      moving: ['Returned / sent to HO', function (f) { return f.status === 'RETURN_SUBMITTED' || f.status === 'IN_TRANSIT_HO'; }],
      ledger: ['Faulty ledger', function (f) { return f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS' || f.status === 'SCRAP_RECOMMENDED'; }],
      all: ['All records', function () { return true; }]
    };
    el.appendChild(S.pageHead('Faulty returns', 'Every installed spare creates a “collect faulty spare” task. Reminders go out at ' + C.faultyReminderDays.join(', ') + ' days and escalate Engineer → Branch TRCE → HO TRCE.'));
    var tabs = h('div', { class: 'tabs', role: 'tablist' }), holder = h('div', { class: 'panel' });
    el.appendChild(tabs); el.appendChild(holder);
    function draw() {
      U.clear(tabs);
      Object.keys(T).forEach(function (k) { tabs.appendChild(h('button', { class: fTab === k ? 'on' : '', role: 'tab', 'aria-selected': fTab === k ? 'true' : 'false', onclick: function () { fTab = k; draw(); } }, T[k][0] + ' (' + all.filter(T[k][1]).length + ')')); });
      var rows = all.filter(T[fTab][1]).slice().reverse();
      if (fTab === 'pending') rows.sort(function (a, b) { return a.installedAt < b.installedAt ? -1 : 1; });
      var cols = [{ label: 'Faulty ID', key: 'id', cls: 'mono nowrap' }, { label: 'Branch', key: 'branch' }, { label: 'Ticket ID', key: 'callNo', cls: 'mono' },
        { label: 'Spare', value: function (f) { return S.spareName(f.spare); } }];
      if (fTab === 'pending') cols = cols.concat([{ label: 'Engineer', key: 'engineerName' }, { label: 'Installed', key: 'installedAt', render: function (f) { return U.dt(f.installedAt); } },
        { label: 'Days', value: ageDays, num: true }, { label: 'Escalation', nosort: true, render: function (f) { var l = lvl(f); return h('span', { class: 'nowrap' }, U.level(l), ' ', h('span', { class: 'small' }, l ? S.ESCALATION[l - 1] : 'on time')); }, exp: function (f) { var l = lvl(f); return l ? S.ESCALATION[l - 1] : 'On time'; } },
        { label: '', nosort: true, noExport: true, render: function (f) { return (isBranch && f.branch === u.branch) || (isEng && f.engineer === u.empId) ? h('button', { class: 'btn btn-sm btn-primary', onclick: function () { S.dlg.returnFaulty(f); } }, 'Return') : ''; } }]);
      else cols = cols.concat([{ label: 'Old S/N', key: 'oldSerial', cls: 'mono' }, { label: 'Condition', key: 'condition' }, { label: 'At', value: function (f) { return f.location === 'IN_TRANSIT' ? 'In transit' : f.location === 'SITE' ? 'Site' : f.location; } },
        { label: 'Status', value: function (f) { return S.FLT_STATUS[f.status].label; }, render: function (f) { return U.chip(S.FLT_STATUS, f.status); } }]);
      U.clear(holder).appendChild(U.grid({ rows: rows, columns: cols, onRow: function (f) { S.open.faulty(f.id); }, exportName: 'Faulty ' + T[fTab][0], emptyTitle: fTab === 'pending' ? 'No faulty spares to collect' : 'Nothing here' }));
    }
    draw();
  };

  /* ---------------- Repair bench ----------------
     Branch TRCE: receive from branch team, repair, hand over to Branch Team.
     HO TRCE (Central TRCE, Mumbai): receive at HO and hand each unit to a TRCE engineer – no repairs.
     TRCE engineer (Central): repair the units handed to them, hand repaired units back to HO stock. */
  // Compact columns so the bench tables fit the page width (details stacked; full columns still go to Excel)
  function snText(f) { return /^Not recorded/.test(f.oldSerial || '') ? 'S/N not recorded' : 'S/N ' + (f.oldSerial || '–'); }
  function benchCols(loc, withAssignee, actions) {
    return [
      { label: 'Faulty unit', key: 'id', render: function (f) { return h('div', null, h('div', { class: 'mono nowrap' }, f.id), h('div', { class: 'small muted' }, (f.kind === 'DFR' ? 'Direct · ' + f.engineerName : f.reqId ? f.branch : f.branch + ' · opening') + (f.receivedDate ? ' · recd ' + U.dt(f.receivedDate) : ''))); } },
      { label: 'Repair type', value: function (f) { return S.repairType(f); }, noShow: true }, { label: 'Direct repair request', key: 'dfrId', noShow: true },
      { label: 'Spare', value: function (f) { return S.spareName(f.spare); }, render: function (f) { return h('div', { class: 'cell-wrap' }, S.spareName(f.spare), h('div', { class: 'small muted mono' }, snText(f))); } },
      { label: 'S/N', key: 'oldSerial', noShow: true }, { label: 'From', key: 'branch', noShow: true },
      { label: withAssignee ? 'Status · engineer' : 'Status', value: function (f) { return S.FLT_STATUS[f.status].label + (f.awaitingComponents ? ' · awaiting components' : '') + (f.assignedToName ? ' · ' + f.assignedToName : ''); }, render: function (f) { return h('div', null, U.chip(S.FLT_STATUS, f.status), f.awaitingComponents ? h('div', null, U.tone('warn', 'Awaiting components')) : null, f.kind === 'DFR' ? h('div', null, U.tone('mute', 'Direct repair')) : null, f.notRepairableTag && f.status === 'AWAITING_REPAIR' ? h('div', { class: 'tag-nr', title: (f.repairAttempts || []).map(function (a) { return a.name + ': ' + (a.findings || a.remarks); }).join(' | ') }, U.tone('crit', f.notRepairableTag + ' · ' + f.notRepairableByName)) : null, withAssignee && f.assignedToName ? h('div', { class: 'small' }, f.assignedToName) : null); } },
      withAssignee ? { label: 'TRCE engineer', value: function (f) { return f.assignedToName || ''; }, noShow: true } : null,
      { label: 'Days', value: benchAge, num: true, render: function (f) { return h('div', { class: 'nowrap' }, String(benchAge(f)), ' ', U.level(benchLvl(f))); } },
      { label: 'Reminder', noShow: true, value: function (f) { return benchLvl(f); } },
      actions ? { label: '', nosort: true, noExport: true, cls: 'act-col', render: actions } : null].filter(Boolean);
  }
  function heldPanel(loc, title, sub) {
    var held = S.state().spares.filter(function (s) { return S.heldWithTrce(loc, s.code) > 0; });
    return h('div', { class: 'panel' }, U.grid({ title: title, sub: sub, rows: held, search: false, emptyTitle: 'Nothing held', empty: 'Units you repair land here first.', columns: [
      { label: 'Spare', value: function (s) { return s.desc; } }, { label: 'Code', key: 'code', cls: 'mono' }, { label: 'Units', value: function (s) { return S.heldWithTrce(loc, s.code); }, num: true },
      { label: '', nosort: true, noExport: true, render: function (s) { return h('button', { class: 'btn btn-sm btn-ok', onclick: function () { S.dlg.handover(s.code, S.heldWithTrce(loc, s.code)); } }, 'Hand over'); } }] }));
  }
  // TRCE engineer → HO TRCE handovers (Central TRCE); toReceive = HO TRCE view with the Receive button
  function handoverPanel(title, sub, rows, toReceive, empty) {
    return h('div', { class: 'panel' }, U.grid({ title: title, sub: sub, rows: rows, search: false, exportName: 'TRCE handovers', emptyTitle: 'Nothing waiting', empty: empty, columns: [
      { label: 'Handover', key: 'id', render: function (x) { return h('div', null, h('div', { class: 'mono nowrap' }, x.id), h('div', { class: 'small muted' }, U.dt(x.ts) + ' · ' + U.ago(x.ts))); }, sortv: function (x) { return x.ts; } },
      { label: 'Spare', value: function (x) { return S.spareName(x.spare); }, render: function (x) { return h('div', { class: 'cell-wrap' }, S.spareName(x.spare), h('div', { class: 'small muted mono' }, x.spare)); } },
      { label: 'Units', key: 'qty', num: true },
      { label: 'Handed over by', key: 'byName' }, { label: 'Remarks', key: 'remarks', noShow: true },
      toReceive ? { label: '', nosort: true, noExport: true, cls: 'act-col', render: function (x) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function () { S.dlg.receiveHandover(x); } }, 'Receive'); } } : null].filter(Boolean) }));
  }
  function gap(el) { el.appendChild(h('div', { style: 'height:16px' })); }
  var repLoc = null;   // HO TRCE working for several HO locations: the repair centre shown
  S.views.repair = function (el) {
    var u = S.session.user, st = S.state(), loc = S.actorLoc(u), rl = u.role === 'HO_TRCE' ? S.hoLocsOf(u) : [];
    if (rl.length > 1) {
      if (rl.indexOf(repLoc) < 0) repLoc = loc; loc = repLoc;
      el.appendChild(h('div', { class: 'seg', role: 'tablist', 'aria-label': 'HO repair centre', style: 'margin-bottom:12px' }, rl.map(function (l) { return h('button', { class: l === loc ? 'on' : '', onclick: function () { repLoc = l; S.rerender(); } }, S.hoName(l)); })));
    }
    var atHO = S.isHO(loc);
    var onBench = function (f) { return f.location === loc && (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS'); };
    var byAge = function (a, b) { return a.awaitingSince < b.awaitingSince ? -1 : 1; };
    var closed = st.faulty.filter(function (f) { return f.repairLoc === loc && f.closedAt || (f.repairLoc === loc && f.status === 'IN_TRANSIT_HO'); });
    var hasComp = S.compOwnerOfUser && (u.role === 'TRCE_ENGINEER' || u.role === 'BRANCH_TRCE');
    var resultBtns = function (f) { return h('div', { class: 'btn-row', style: 'flex-wrap:nowrap' }, f.status === 'AWAITING_REPAIR' ? h('button', { class: 'btn btn-sm', onclick: function () { S.run('startRepair', { id: f.id }, f.id + ' – repair started.'); } }, 'Start') : null,
      h('button', { class: 'btn btn-sm', title: f.awaitingComponents ? 'Components arrived – resume' : 'Put on hold – awaiting components', onclick: function (e) { e.stopPropagation(); S.dlg.repairHold(f); } }, f.awaitingComponents ? 'Resume' : 'Hold'),
      hasComp ? h('button', { class: 'btn btn-sm', title: 'Components used in this repair', onclick: function (e) { e.stopPropagation(); S.dlg.compConsume({ faulty: f }); } }, U.icon('cpu'), 'Parts') : null,
      h('button', { class: 'btn btn-sm btn-primary', onclick: function () { S.dlg.repairOutcome(f); } }, 'Result')); };

    if (u.role === 'TRCE_ENGINEER') {
      var mine = st.faulty.filter(function (f) { return onBench(f) && f.assignedTo === u.userId; }).sort(byAge);
      el.appendChild(S.pageHead('My repair bench · ' + S.hoName(loc), 'Faulty units HO TRCE has handed over to you. Repair, then hand repaired units over to HO TRCE; or recommend scrap for HO Admin approval. Reminders at ' + C.repairReminderDays.join(', ') + ' days.'));
      el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Handed over to me', sub: mine.length + ' unit(s)', rows: mine, onRow: function (f) { S.open.faulty(f.id); }, exportName: 'My repair queue', emptyTitle: 'Nothing on your bench', empty: 'HO TRCE hands faulty units to you after receiving them at the Central TRCE.', columns: benchCols(loc, false, resultBtns) })));
      gap(el); el.appendChild(heldPanel(loc, 'Repaired – with me', 'Hand these over so HO TRCE can dispatch them to branches'));
      var sentHov = (st.handovers || []).filter(function (x) { return x.status === 'PENDING' && x.loc === loc; });
      if (sentHov.length) { gap(el); el.appendChild(handoverPanel('Handed over – waiting for HO TRCE', sentHov.length + ' handover(s) not yet received', sentHov, false, '')); }
      var queue = st.faulty.filter(function (f) { return onBench(f) && f.assignedTo !== u.userId; }).sort(byAge);
      gap(el); el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Rest of the Central TRCE queue', sub: 'For information', rows: queue, pageSize: 10, onRow: function (f) { S.open.faulty(f.id); }, columns: benchCols(loc, true) })));
      closed = closed.filter(function (f) { return f.repairedBy === u.userId; });
    } else {
      var inbound = st.faulty.filter(function (f) { return atHO ? f.status === 'IN_TRANSIT_HO' && S.fltHoLoc(f) === loc : (f.status === 'RETURN_SUBMITTED' && f.branch === loc); });
      el.appendChild(S.pageHead(atHO ? 'HO repair centre · ' + S.hoName(loc) : 'Repair bench · ' + S.locName(loc),
        atHO ? 'Receive faulty units sent to ' + S.hoName(loc) + ' and hand each one to one of its TRCE engineers, who repairs it or recommends scrap. Repaired units come back to HO repaired stock for dispatch.'
          : 'Receive faulty spares from the branch team, repair them, or send non-repairable units to HO. Repaired units are handed over to the Branch Team, who issue them. Reminders at ' + C.repairReminderDays.join(', ') + ' days.'));
      el.appendChild(h('div', { class: 'panel' }, U.grid({ title: atHO ? 'Arriving from branches' : 'Handed over by branch team', rows: inbound, search: false, onRow: function (f) { S.open.faulty(f.id); }, emptyTitle: 'Nothing to receive', columns: [
        { label: 'Faulty unit', key: 'id', render: function (f) { return h('div', null, h('div', { class: 'mono nowrap' }, f.id), h('div', { class: 'small muted' }, 'from ' + f.branch + (f.returnDate ? ' · ' + U.dt(f.returnDate) : ''))); } },
        { label: 'Spare', value: function (f) { return S.spareName(f.spare); }, render: function (f) { return h('div', { class: 'cell-wrap' }, S.spareName(f.spare), h('div', { class: 'small muted mono' }, snText(f))); } },
        { label: 'S/N', key: 'oldSerial', noShow: true }, { label: 'From', key: 'branch', noShow: true },
        { label: 'Condition · courier', value: function (f) { return f.condition + ' · ' + (f.courier ? f.courier + ' ' + (f.docketNo || '') : 'Hand over'); }, render: function (f) { return h('div', { class: 'cell-wrap' }, f.condition || '', h('div', { class: 'small muted' }, f.courier ? f.courier + ' ' + (f.docketNo || '') : 'Hand over')); } },
        { label: '', nosort: true, noExport: true, cls: 'act-col', render: function (f) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function () { S.dlg.receiveFaulty(f); } }, 'Receive'); } }] })));
      gap(el);
      if (atHO) {
        var hov = (st.handovers || []).filter(function (x) { return x.status === 'PENDING' && x.loc === loc; }).sort(function (a, b) { return a.ts < b.ts ? -1 : 1; });
        el.appendChild(handoverPanel('Handed over by TRCE engineers – to receive', hov.length + ' handover(s) · receive to move them into HO repaired stock', hov, true, 'Repaired units a TRCE engineer hands over appear here until you receive them.'));
        gap(el);
        var unassigned = st.faulty.filter(function (f) { return onBench(f) && !f.assignedTo; }).sort(byAge);
        var withEng = st.faulty.filter(function (f) { return onBench(f) && f.assignedTo; }).sort(byAge);
        var sel = {};
        var tick = { label: '', nosort: true, noExport: true, cls: 'tick-col', render: function (f) { var c = h('input', { type: 'checkbox', 'aria-label': 'Select ' + f.id, onchange: function () { sel[f.id] = c.checked; } }); c.addEventListener('click', function (e) { e.stopPropagation(); }); return c; } };
        var handBtn = h('button', { class: 'btn btn-sm btn-primary', onclick: function () { var l = unassigned.filter(function (f) { return sel[f.id]; }); if (!l.length) return U.toast('Tick the units to hand over first.', 'err'); S.dlg.assignRepair(l); } }, 'Hand over selected');
        el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Received – to hand over to a TRCE engineer', sub: unassigned.length + ' unit(s)', tools: unassigned.length ? handBtn : null, rows: unassigned, onRow: function (f) { S.open.faulty(f.id); }, exportName: 'HO faulty to hand over', emptyTitle: 'Nothing waiting', empty: 'Units you receive without picking an engineer wait here.',
          columns: [tick].concat(benchCols(loc, false, function (f) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function () { S.dlg.assignRepair(f); } }, 'Hand over'); })) })));
        gap(el);
        el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'With TRCE engineers', sub: withEng.length + ' unit(s) under repair', rows: withEng, onRow: function (f) { S.open.faulty(f.id); }, exportName: 'Central TRCE repair queue', emptyTitle: 'No unit is with a TRCE engineer',
          columns: benchCols(loc, true, function (f) { return h('button', { class: 'btn btn-sm', onclick: function () { S.dlg.assignRepair(f); } }, 'Re-assign'); }) })));
        var held = st.spares.filter(function (s) { return S.heldWithTrce(loc, s.code) > 0; });
        if (held.length) { gap(el); el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Repaired – not yet handed over by TRCE engineers', rows: held, search: false, columns: [{ label: 'Spare', value: function (s) { return s.desc; } }, { label: 'Code', key: 'code', cls: 'mono' }, { label: 'Units', value: function (s) { return S.heldWithTrce(loc, s.code); }, num: true }] }))); }
      } else {
        var bench = st.faulty.filter(onBench).sort(byAge);
        el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'On the bench', sub: bench.length + ' unit(s)', rows: bench, onRow: function (f) { S.open.faulty(f.id); }, exportName: 'Repair queue ' + loc, emptyTitle: 'Bench is clear', columns: benchCols(loc, false, resultBtns) })));
        gap(el); el.appendChild(heldPanel(loc, 'Repaired – with Branch TRCE', 'Hand these over to the Branch Team so they can issue them'));
      }
    }
    // 1.3.0: units sent directly by engineers and repaired here go back to that engineer (no handover to stock)
    var ready = st.faulty.filter(function (f) { return f.kind === 'DFR' && f.dfrState === 'READY' && f.location === loc && (u.role !== 'TRCE_ENGINEER' || S.worksAt(u, loc)); });
    if (ready.length || st.faulty.some(function (f) { return f.kind === 'DFR' && f.location === loc; })) {
      gap(el);
      el.appendChild(h('div', { class: 'panel' }, U.grid({ title: 'Direct repair – ready to return to engineers', sub: ready.length + ' unit(s) · the same unit goes back to the engineer who sent it', rows: ready, search: false, onRow: function (f) { S.open.faulty(f.id); }, emptyTitle: 'Nothing to return', empty: 'Units sent directly by engineers appear here once repaired (or found not repairable).', columns: [
        { label: 'Unit', key: 'id', render: function (f) { return h('div', null, h('div', { class: 'mono nowrap' }, f.id), h('div', { class: 'small muted mono' }, f.dfrId)); } },
        { label: 'Spare', value: function (f) { return S.spareName(f.spare); }, render: function (f) { return h('div', { class: 'cell-wrap' }, S.spareName(f.spare), h('div', { class: 'small muted mono' }, snText(f))); } },
        { label: 'Engineer', key: 'engineerName' }, { label: 'Result', value: function (f) { return f.status === 'REPAIRED' ? 'Repaired' : 'Not repaired'; }, render: function (f) { return f.status === 'REPAIRED' ? U.tone('ok', 'Repaired') : U.tone('crit', 'Not repaired'); } },
        { label: '', nosort: true, noExport: true, cls: 'act-col', render: function (f) { return h('button', { class: 'btn btn-sm btn-primary', onclick: function (e) { e.stopPropagation(); var d = S.find('repairReturns', f.dfrId); S.dlg.dfrReturn(d, ready.filter(function (x) { return x.dfrId === f.dfrId; })); } }, 'Return'); } }] })));
    }
    closed = closed.slice(-80).reverse();
    gap(el);
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: u.role === 'TRCE_ENGINEER' ? 'Repaired by me' : 'Recently completed here', rows: closed, pageSize: 10, onRow: function (f) { S.open.faulty(f.id); }, exportName: 'Repairs completed ' + loc, columns: [
      { label: 'Faulty unit', key: 'id', render: function (f) { return h('div', null, h('div', { class: 'mono nowrap' }, f.id), h('div', { class: 'small muted' }, f.branch)); } },
      { label: 'Spare', value: function (f) { return S.spareName(f.spare); }, render: function (f) { return h('div', { class: 'cell-wrap' }, S.spareName(f.spare), h('div', { class: 'small muted mono' }, snText(f))); } },
      { label: 'S/N', key: 'oldSerial', noShow: true },
      { label: 'Result', value: function (f) { return f.status === 'IN_TRANSIT_HO' ? 'Sent to HO' : f.outcome === 'SCRAP' ? 'Scrap' : f.status === 'NOT_REPAIRED' ? 'Not repaired (returned)' : 'Repaired'; }, render: function (f) { return f.status === 'IN_TRANSIT_HO' || f.branchVerdict && f.repairLoc === loc && f.repairLoc !== S.HO ? U.tone('info', 'Sent to HO') : f.outcome === 'SCRAP' ? U.tone('crit', 'Scrap') : f.status === 'NOT_REPAIRED' ? U.tone('crit', 'Not repaired') : U.tone('ok', 'Repaired'); } },
      { label: 'Repair type', value: function (f) { return S.repairType(f); }, noShow: true },
      atHO ? { label: 'Repaired by', key: 'repairedByName', noShow: true } : null,
      { label: 'Components', key: 'componentsReplaced', noShow: true }, { label: 'Closed', value: function (f) { return U.dt(f.closedAt || f.sentToHoAt); }, sortv: function (f) { return f.closedAt || f.sentToHoAt; } },
      { label: 'TAT days', value: function (f) { var t = S.metrics.tat(f); return t === null ? '' : Math.round(t * 10) / 10; }, num: true }].filter(Boolean) })));
  };

  /* ---------------- Scrap ---------------- */
  var sTab = 'APPROVAL_PENDING';
  S.views.scrap = function (el) {
    var u = S.session.user, st = S.state(), myLoc = u.role === 'HO_TRCE' ? S.hoLocOf(u) : null, scrapList = st.scrap.filter(function (s) { return !myLoc || S.worksAt(u, s.loc || S.HO); });
    el.appendChild(S.pageHead('Scrap', (myLoc ? S.hoName(myLoc) + ' · ' : '') + 'TRCE engineers of each HO TRCE location recommend; HO Admin approves; approved units are disposed through an authorised e-waste vendor in batches.'));
    var tabs = h('div', { class: 'tabs' }), holder = h('div');
    el.appendChild(tabs); el.appendChild(holder);
    function draw() {
      U.clear(tabs);
      ['APPROVAL_PENDING', 'APPROVED', 'DISPOSED', 'REJECTED'].forEach(function (k) { tabs.appendChild(h('button', { class: sTab === k ? 'on' : '', onclick: function () { sTab = k; draw(); } }, S.SCR_STATUS[k].label + ' (' + st.scrap.filter(function (s) { return s.status === k; }).length + ')')); });
      var rows = scrapList.filter(function (s) { return s.status === sTab; }).slice().reverse();
      var sel = {};
      var cols = [];
      if (sTab === 'APPROVED') cols.push({ label: '', nosort: true, noExport: true, render: function (s) { var c = h('input', { type: 'checkbox', 'aria-label': 'Select ' + s.id, onchange: function () { sel[s.id] = c.checked; } }); return c; } });
      cols = cols.concat([{ label: 'Scrap ID', key: 'id', cls: 'mono' }, { label: 'HO TRCE', value: function (s) { return S.locCode(s.loc || S.HO); } }, { label: 'Date', key: 'ts', render: function (s) { return U.dt(s.ts); } }, { label: 'Spare', value: function (s) { return S.spareName(s.spare); } }, { label: 'S/N', key: 'serial', cls: 'mono' }, { label: 'From', key: 'branch' }, { label: 'Book value ₹', key: 'value', num: true, total: true }, { label: 'Reason', key: 'reason' }]);
      if (sTab === 'APPROVAL_PENDING' && u.role === 'HO_ADMIN') cols.push({ label: '', nosort: true, noExport: true, render: function (s) { return h('div', { class: 'btn-row', style: 'flex-wrap:nowrap' }, h('button', { class: 'btn btn-sm btn-ok', onclick: function () { scrapDecide(s, 'APPROVE'); } }, 'Approve'), h('button', { class: 'btn btn-sm btn-danger', onclick: function () { scrapDecide(s, 'REJECT'); } }, 'Reject')); } });
      if (sTab === 'DISPOSED') cols.push({ label: 'Disposed', key: 'disposedAt', render: function (s) { return U.dt(s.disposedAt); } }, { label: 'E-waste vendor / buyer', key: 'vendor' });
      var tools = sTab === 'APPROVED' ? h('button', { class: 'btn btn-sm btn-primary', onclick: function () {
        var ids = Object.keys(sel).filter(function (k) { return sel[k]; });
        if (!ids.length) return U.toast('Tick the units to dispose first.', 'err');
        U.formModal({ title: 'Dispose ' + ids.length + ' scrap unit(s)', fields: [{ id: 'vendor', label: 'E-waste vendor / buyer', required: true }, { id: 'remarks', label: 'Remarks', type: 'textarea', full: true }],
          submitLabel: 'Mark disposed', onSubmit: function (v) { return S.act.disposeScrap(Object.assign({ ids: ids }, v)); }, success: ids.length + ' unit(s) disposed.' });
      } }, U.icon('trash'), 'Dispose selected') : null;
      U.clear(holder).appendChild(h('div', { class: 'panel' }, U.grid({ rows: rows, columns: cols, tools: tools, totals: sTab !== 'APPROVED', onRow: function (s) { S.open.scrap(s.id); }, exportName: 'Scrap ' + S.SCR_STATUS[sTab].label, emptyTitle: 'Nothing in this list' })));
    }
    draw();
  };
})();
