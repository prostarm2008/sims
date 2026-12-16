/* SIMS 1.4.0 (Enhancement 7) – location-wise spare approval
   HO TRCE Head – Final Approval Dashboard (all three HO locations) · HO TRCE Manager – Mumbai (recommendations)
   item-wise recommendation / approval dialogs, return for clarification, the requester's clarification and the approval audit trail */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, C = window.SIMS_CONFIG;
  S.dlg = S.dlg || {};
  var DEC = { APPROVE: 'Recommend approval', PARTIAL: 'Recommend partial approval', REJECT: 'Recommend rejection' };
  var REC_TXT = function (r) { var x = r.rec; if (!x) return ''; return x.decision === 'REJECT' ? 'Rejection' : x.decision === 'PARTIAL' ? 'Partial ' + x.qty : 'Approve ' + x.qty; };
  var loc = function (r) { return S.reqHoLoc(r); };
  var avl = function (r, l) { return S.available(l || loc(r), r.spare); };
  var today = function () { return S.todayStr(); };
  var dayOf = function (ts) { return ts ? S.fmtDay ? String(ts).slice(0, 10) : '' : ''; };
  function logToday(r, types, by) { return S.aprLogOf(r).some(function (e) { return types.indexOf(e.actionType) >= 0 && e.date === today() && (!by || e.employeeId === by); }); }
  // what the user may do with an item now
  S.aprCan = function (r, u) {
    u = u || S.session.user; var stg = S.aprStage(r), l = loc(r);
    return { recommend: stg === 'MANAGER' && S.isRecommender(u, l), approve: stg === 'HEAD' && S.isFinalApprover(u), clarify: stg === 'CLARIFY' && (r.raisedBy === u.userId || ((u.role === 'BRANCH_TEAM' || u.role === 'BRANCH_TRCE') && u.branch === r.branch)),
      reroute: r.status === 'PENDING_HO' && (u.role === 'HO_ADMIN' || S.isFinalApprover(u) || (stg === 'MANAGER' && S.isRecommender(u, l))) };
  };
  // final approval status shown in lists
  S.aprStatusText = function (r) {
    if (r.status === 'PENDING_HO') return S.APR_STAGE[S.aprStage(r)].label;
    if (r.finalApprovalStatus) return { APPROVED: 'Approved', PARTIALLY_APPROVED: 'Partially approved', REJECTED: 'Rejected' }[r.finalApprovalStatus] + ' by ' + (r.finalApprovedByName || r.finalApprovedBy);
    if (r.status === 'REJECTED') return 'Rejected'; if (r.status === 'CANCELLED') return 'Cancelled';
    return r.decidedAt ? 'Approved (before 1.4.0)' : '';
  };
  var aprTone = function (r) { var s = S.aprStage(r); return r.status === 'PENDING_HO' ? (s === 'CLARIFY' ? 'crit' : 'warn') : r.status === 'REJECTED' ? 'crit' : r.status === 'CANCELLED' ? 'mute' : 'ok'; };
  var recStatus = function (r) {
    if (!S.needsRecommendation(loc(r)) && !r.rec) return 'Not required';
    if (r.rec) return 'Recommended: ' + REC_TXT(r);
    return S.aprStage(r) === 'CLARIFY' ? 'Returned for clarification' : r.status === 'PENDING_HO' ? 'Awaiting recommendation' : '';
  };

  /* ---------------- dialogs ---------------- */
  function stockBox(r, l) { var a = avl(r, l), sh = Math.max(0, r.qty - a.total); return h('div', { class: 'avail-box ' + (sh ? 'warn' : 'ok'), style: 'margin-bottom:10px' }, S.hoName(l || loc(r)) + ' available: ', h('strong', null, a.NEW + ' new · ' + a.REPAIRED + ' repaired'), sh ? ' — short ' + sh + ' of the requested ' + r.qty + ' (procurement alert sent to HO Admin and the HO TRCE Head).' : ' — enough for the requested ' + r.qty + '.'); }
  function recBox(r) {
    if (!r.rec) return null; var x = r.rec;
    return h('div', { class: 'avail-box', style: 'margin-bottom:10px' }, h('strong', null, 'HO TRCE Manager recommendation: '), (x.decision === 'REJECT' ? 'reject' : x.decision === 'PARTIAL' ? 'partial ' + x.qty + ' of ' + r.qty : 'approve ' + x.qty) + ' · ' + x.byName + ' · ' + U.dtt(x.at), x.remarks ? h('div', { class: 'small' }, '“' + x.remarks + '”') : null);
  }
  function askBox(r) { var a = r.clarifyAsk; return a && a.remarks ? h('div', { class: 'avail-box warn', style: 'margin-bottom:10px' }, h('strong', null, 'Clarification asked: '), a.remarks + ' · ' + a.byName + ' · ' + U.dtt(a.at), (r.clarifications || []).length ? h('div', { class: 'small' }, 'Answer: ' + r.clarifications[r.clarifications.length - 1].remarks) : null) : null; }
  // HO TRCE Manager – one item
  S.dlg.recommend = function (r, decision) {
    U.formModal({ title: DEC[decision] + ' · ' + r.id, subtitle: r.qty + ' × ' + S.spareName(r.spare) + ' for ' + S.locName(r.branch) + ' · call ' + r.callNo,
      intro: h('div', null, stockBox(r), askBox(r), h('div', { class: 'small muted', style: 'margin-bottom:8px' }, 'Your recommendation goes to the HO TRCE Head for the final approval. It does not reserve stock and does not release the spare for dispatch.')),
      fields: [{ id: 'qty', label: 'Recommended quantity', type: 'number', min: 1, maxv: r.qty - 1, required: true, show: function () { return decision === 'PARTIAL'; }, value: Math.max(1, Math.min(avl(r).total, r.qty - 1)) },
        { id: 'remarks', label: 'Recommendation remarks', type: 'textarea', required: true, full: true }],
      submitLabel: 'Send to HO TRCE Head', danger: decision === 'REJECT',
      onSubmit: function (v) { return S.act.hoRecommend({ id: r.id, decision: decision, qty: v.qty, remarks: v.remarks }); },
      success: r.id + ' recommended – now with the HO TRCE Head for the final approval.' });
  };
  // return for clarification – Manager: to the requester; Head: to the requester or the Manager
  S.dlg.aprReturn = function (items) {
    items = [].concat(items); var r = items[0], u = S.session.user, head = S.aprStage(r) === 'HEAD', mgrOk = head && S.needsRecommendation(loc(r));
    U.formModal({ title: 'Return for clarification · ' + (items.length > 1 ? items.length + ' items of ' + S.reqGroupId(r) : r.id), subtitle: items.map(function (x) { return x.qty + ' × ' + S.spareName(x.spare); }).join('; '),
      values: { to: 'REQUESTER' },
      fields: [{ id: 'to', label: 'Return to', type: 'select', placeholder: false, show: function () { return mgrOk; }, options: [{ value: 'REQUESTER', label: 'Requester / branch (' + (r.raisedByName || 'requester') + ')' }, { value: 'MANAGER', label: 'HO TRCE Manager – ' + S.hoSite(loc(r)).city }] },
        { id: 'remarks', label: 'What needs clarification', type: 'textarea', required: true, full: true }],
      submitLabel: 'Return', onSubmit: function (v) { return S.act.hoReturn({ items: items.map(function (x) { return { id: x.id }; }), to: mgrOk ? v.to : 'REQUESTER', remarks: v.remarks }); },
      success: function (res) { return 'Returned to the ' + (res.to === 'MANAGER' ? 'HO TRCE Manager' : 'requester') + ' for clarification.'; } });
  };
  // requester / branch answers
  S.dlg.clarify = function (r) {
    U.formModal({ title: 'Send clarification · ' + r.id, subtitle: r.qty + ' × ' + S.spareName(r.spare) + ' · call ' + r.callNo, intro: askBox(r), values: { qty: r.qty },
      fields: [{ id: 'remarks', label: 'Clarification', type: 'textarea', required: true, full: true }, { id: 'qty', label: 'Quantity (may be lowered)', type: 'number', min: 1, maxv: r.qty, required: true }],
      submitLabel: 'Send clarification', onSubmit: function (v) { return S.act.clarifyRequest({ id: r.id, qty: v.qty, remarks: v.remarks }); }, success: 'Clarification sent – the request is back with HO TRCE.' });
  };
  // item-wise recommendation (Manager) or final approval (Head) for all open items of one Spare Request ID
  S.dlg.aprGroup = function (g, mode) {
    var u = S.session.user, items = S.grpItems(g).filter(function (r) { var c = S.aprCan(r, u); return mode === 'REC' ? c.recommend : c.approve; });
    if (!items.length) return U.toast('Nothing waiting for you in ' + g + '.', 'err');
    var rows = {}, err = h('div', { class: 'err-box', hidden: true }), rem = h('textarea', { class: 'input', rows: 2, id: 'apr-remarks', placeholder: mode === 'REC' ? 'Recommendation remarks (required)' : 'Remarks' });
    var bal = h('select', { class: 'input', id: 'apr-balance' }, h('option', { value: 'KEEP' }, 'Keep the balance of a partial approval pending (procurement)'), h('option', { value: 'DROP' }, 'Close the balance of a partial approval'));
    var tbl = h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Item', 'Spare', 'Requested', 'Available at ' + S.locCode(loc(items[0])), mode === 'FINAL' ? 'Recommended' : null, 'Decision', mode === 'REC' ? 'Recommended qty' : 'Approved qty'].filter(Boolean).map(function (x) { return h('th', null, x); }))),
      h('tbody', null, items.map(function (r) {
        var a = avl(r).total, def = mode === 'FINAL' && r.rec ? (r.rec.decision === 'REJECT' ? 0 : Math.min(r.rec.qty, a)) : Math.min(r.qty, a);
        var q = h('input', { class: 'input', type: 'number', min: 0, max: r.qty, value: String(def), style: 'width:80px', 'aria-label': 'Quantity ' + r.id });
        var d = h('select', { class: 'input', 'aria-label': 'Decision ' + r.id }, [['AUTO', mode === 'REC' ? 'By quantity' : 'By quantity'], ['REJECT', mode === 'REC' ? 'Recommend rejection' : 'Reject'], ['SKIP', 'Not now']].map(function (o) { return h('option', { value: o[0] }, o[1]); }));
        rows[r.id] = { r: r, q: q, d: d };
        return h('tr', null, h('td', { class: 'mono nowrap' }, r.id), h('td', null, S.spareName(r.spare)), h('td', { class: 'n' }, r.qty), h('td', { class: 'n' }, U.tone(a >= r.qty ? 'ok' : 'warn', String(a))),
          mode === 'FINAL' ? h('td', null, r.rec ? REC_TXT(r) + ' · ' + r.rec.byName : S.needsRecommendation(loc(r)) ? '–' : 'Not required') : null, h('td', null, d), h('td', null, q));
      })));
    var md = U.modal({ title: (mode === 'REC' ? 'Item-wise recommendation · ' : 'Item-wise final approval · ') + g, subtitle: S.locName(items[0].branch) + ' · call ' + items[0].callNo + ' · ' + S.hoName(loc(items[0])), wide: true,
      body: h('div', { class: 'stack' }, err, h('div', { class: 'small muted' }, mode === 'REC' ? 'Quantity = requested → recommend approval; less → partial; 0 → rejection. The HO TRCE Head gives the final approval.' : 'Quantity = requested → approve; less → partial approval (never more than requested or available); 0 → reject. Approved quantities are reserved and go to the Spare Dispatcher of ' + S.hoSite(loc(items[0])).city + '.'),
        h('div', { class: 'tbl-wrap' }, tbl), mode === 'FINAL' ? bal : null, rem),
      footer: [h('button', { class: 'btn', onclick: function () { md.close(); } }, 'Cancel'), h('button', { class: 'btn btn-primary', id: 'apr-go', onclick: go }, mode === 'REC' ? 'Send to HO TRCE Head' : 'Approve')] });
    function go() {
      err.hidden = true; var list = [], bad = [];
      Object.keys(rows).forEach(function (id) {
        var x = rows[id], q = Number(x.q.value), dv = x.d.value; if (dv === 'SKIP') return;
        if (dv === 'REJECT' || q === 0) return list.push({ id: id, decision: 'REJECT', qty: 0 });
        if (!(q >= 1 && q <= x.r.qty && Math.floor(q) === q)) return bad.push(id + ': quantity 0–' + x.r.qty);
        list.push({ id: id, decision: q === x.r.qty ? 'APPROVE' : 'PARTIAL', qty: q });
      });
      if (bad.length) { err.textContent = bad.join('; '); err.hidden = false; return; }
      if (!list.length) { err.textContent = 'Nothing to send – every item is “Not now”.'; err.hidden = false; return; }
      var remarks = rem.value.trim();
      if (mode === 'REC') {
        if (!remarks) { err.textContent = 'Enter the recommendation remarks.'; err.hidden = false; return; }
        try { S.act.hoRecommend({ items: list, remarks: remarks }); md.close(); U.toast(list.length + ' item(s) recommended – now with the HO TRCE Head.', 'ok'); S.rerender(); } catch (e) { err.textContent = e.message; err.hidden = false; }
        return;
      }
      if (list.some(function (x) { return x.decision === 'REJECT'; }) && !remarks) { err.textContent = 'Give a reason in the remarks for the rejected item(s).'; err.hidden = false; return; }
      var ok = 0, fails = [];
      list.forEach(function (x) { try { S.act.hoDecision({ id: x.id, decision: x.decision, qty: x.qty, remarks: remarks, balance: bal.value }); ok++; } catch (e) { fails.push(x.id + ': ' + e.message); } });
      if (fails.length) { err.textContent = (ok ? ok + ' item(s) done. ' : '') + fails.join(' · '); err.hidden = false; S.rerender(); return; }
      md.close(); U.toast(ok + ' item(s) decided – approved items are with the Spare Dispatcher.', 'ok'); S.rerender();
    }
  };
  // approval audit trail of an item (and of its Spare Request ID)
  S.aprTrail = function (items) {
    var rows = [].concat.apply([], [].concat(items).map(function (r) { return S.aprLogOf(r); })).sort(function (a, b) { return a.ts < b.ts ? -1 : 1; });
    if (!rows.length) return h('div', { class: 'empty' }, 'No approval steps recorded (items approved before 1.4.0 show their history in the Progress timeline).');
    return h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, ['Date', 'Time', 'Item', 'HO', 'Action', 'By', 'Role', 'From → to', 'Req.', 'Rec.', 'Appr.', 'Remarks'].map(function (x) { return h('th', null, x); }))),
      h('tbody', null, rows.map(function (e) { return h('tr', null, h('td', { class: 'nowrap' }, U.dt(e.date)), h('td', null, e.time), h('td', { class: 'mono small' }, e.requestItemId), h('td', null, e.hoLocation), h('td', { class: 'small' }, e.actionType.replace(/_/g, ' ').toLowerCase()),
        h('td', null, e.actionBy + ' (' + e.employeeId + ')'), h('td', { class: 'small' }, e.role), h('td', { class: 'small' }, (e.previousStatus || '–').replace(/_/g, ' ').toLowerCase() + ' → ' + e.newStatus.replace(/_/g, ' ').toLowerCase()),
        h('td', { class: 'n' }, e.requestedQty), h('td', { class: 'n' }, e.recommendedQty === '' ? '' : e.recommendedQty), h('td', { class: 'n' }, e.approvedQty === '' ? '' : e.approvedQty), h('td', { class: 'small' }, e.remarks)); }))));
  };
  S.dlg.aprHistory = function (r) { U.modal({ title: 'Approval history · ' + r.id, subtitle: S.spareName(r.spare) + ' · ' + S.aprStatusText(r), wide: true, body: S.aprTrail(r) }); };
  // the Approval tab of a request item
  S.aprPanel = function (r) {
    var u = S.session.user;
    return h('div', { class: 'stack' },
      U.kv([['Approval status', U.tone(aprTone(r), S.aprStatusText(r))], ['Approval route', S.hoName(loc(r)) + ': ' + (S.needsRecommendation(loc(r)) ? 'HO TRCE Manager recommends → HO TRCE Head approves' : 'HO TRCE Head approves (no Manager step)') + ' → Spare Dispatcher ' + S.hoSite(loc(r)).city],
        ['Recommendation', r.rec ? REC_TXT(r) + ' · ' + r.rec.byName + ' · ' + U.dtt(r.rec.at) + (r.rec.remarks ? ' · ' + r.rec.remarks : '') : recStatus(r)],
        ['Final approval', r.finalApprovalStatus ? S.aprStatusText(r) + ' · ' + U.dtt(r.finalApprovedAt) + (r.approvedQty ? ' · ' + r.approvedQty + ' approved' : '') : ''],
        ['Clarification asked', r.clarifyAsk ? r.clarifyAsk.remarks + ' · ' + r.clarifyAsk.byName + ' · ' + U.dtt(r.clarifyAsk.at) : ''], ['Clarification given', (r.clarifications || []).map(function (c) { return c.remarks + ' (' + c.byName + ', ' + U.dt(c.at) + ')'; }).join(' · ')],
        ['Balance', r.balanceItem ? 'Outstanding ' + ((S.find('requests', r.balanceItem) || {}).qty || '') + ' kept as ' + r.balanceItem : r.balanceOf ? 'Balance of ' + r.balanceOf + ' (partial approval)' : ''],
        ['Stock at ' + S.locCode(loc(r)), r.status === 'PENDING_HO' && (u.role !== 'BRANCH_TEAM' && u.role !== 'ENGINEER' && u.role !== 'BRANCH_TRCE' && u.role !== 'HELPDESK') ? (function () { var a = avl(r); return a.total + ' available' + (a.total < r.qty ? ' · short ' + (r.qty - a.total) : ''); })() : '']]),
      h('h3', null, 'Approval audit trail'), S.aprTrail(r));
  };

  /* ---------------- dashboards ---------------- */
  function kpi(label, val, sub, tone, onClick) { return h(onClick ? 'button' : 'div', { class: 'kpi t-' + (tone || ''), type: onClick ? 'button' : null, onclick: onClick || null, style: onClick ? 'text-align:left;cursor:pointer' : null }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, label), h('span', { class: 'k-val' }, String(val)), sub ? h('span', { class: 'k-sub' }, sub) : null); }
  var F = S.aprFilters = S.aprFilters || {};
  function sel(id, label, opts, key) {
    return h('select', { class: 'input', id: id, 'aria-label': label, onchange: function (e) { F[key] = e.target.value; S.rerender(); } }, [h('option', { value: '' }, label)].concat(opts.map(function (o) { o = [].concat(o); return h('option', { value: o[0], selected: F[key] === o[0] ? 'selected' : null }, o[1] || o[0]); })));
  }
  function inp(id, label, key, type) { return h('input', { class: 'input', id: id, type: type || 'date', title: label, 'aria-label': label, value: F[key] || '', onchange: function (e) { F[key] = e.target.value; S.rerender(); } }); }
  var uniq = function (a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }).sort(); };
  var engOf = function (r) { return r.engineerName || (r.raisedByRole === 'ENGINEER' ? r.raisedByName : '') || r.raisedByName || ''; };
  function applyF(rows, mode) {
    return rows.filter(function (r) {
      if (F.ho && loc(r) !== F.ho) return false; if (F.prio && r.priority !== F.prio) return false; if (F.eng && engOf(r) !== F.eng) return false; if (F.br && r.branch !== F.br) return false; if (F.spare && r.spare !== F.spare) return false;
      if (F.from && String(r.ts).slice(0, 10) < F.from) return false; if (F.to && String(r.ts).slice(0, 10) > F.to) return false;
      if (F.rec) { var rs = r.rec ? r.rec.decision : !S.needsRecommendation(loc(r)) ? 'NA' : 'NONE'; if (rs !== F.rec) return false; }
      return true;
    });
  }
  function byStatus(all, key) {
    return all.filter(function (r) {
      var stg = S.aprStage(r);
      if (key === 'HEAD' || key === 'MANAGER' || key === 'CLARIFY') return r.status === 'PENDING_HO' && stg === key;
      if (key === 'APPROVED' || key === 'PARTIALLY_APPROVED' || key === 'REJECTED') return r.finalApprovalStatus === key;
      if (key === 'DISPATCH') return S.awaitingDispatch(r) && r.aprVer >= 2;
      return r.status === 'PENDING_HO' || !!r.finalApprovalStatus;
    });
  }
  var STATUS_OPTS = [['HEAD', 'Pending HO TRCE Head approval'], ['MANAGER', 'Pending HO TRCE Manager recommendation'], ['CLARIFY', 'Returned for clarification'], ['APPROVED', 'Approved'], ['PARTIALLY_APPROVED', 'Partially approved'], ['REJECTED', 'Rejected'], ['DISPATCH', 'Approved · pending dispatch'], ['ALL', 'All']];
  function filterBar(all, mode) {
    var st = S.state();
    return h('div', { class: 'filters', id: 'apr-filters', style: 'margin-bottom:12px;flex-wrap:wrap' },
      sel('apr-f-status', 'Approval status', STATUS_OPTS, 'status'),
      mode === 'HEAD' ? sel('apr-f-ho', 'HO location', S.HO_LOCS.map(function (l) { return [l, S.locCode(l)]; }), 'ho') : null,
      inp('apr-f-from', 'Request date from', 'from'), inp('apr-f-to', 'Request date to', 'to'),
      sel('apr-f-prio', 'Priority', ['P1', 'P2', 'P3'], 'prio'), sel('apr-f-eng', 'Engineer', uniq(all.map(engOf)), 'eng'),
      sel('apr-f-br', 'Branch', uniq(all.map(function (r) { return r.branch; })), 'br'), sel('apr-f-spare', 'Spare', uniq(all.map(function (r) { return r.spare; })).map(function (c) { return [c, S.spareName(c)]; }), 'spare'),
      sel('apr-f-rec', 'Recommendation status', [['NONE', 'Awaiting recommendation'], ['APPROVE', 'Recommended approval'], ['PARTIAL', 'Recommended partial'], ['REJECT', 'Recommended rejection'], ['NA', 'Not required (Pune / Ahmedabad)']], 'rec'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: function () { Object.keys(F).forEach(function (k) { delete F[k]; }); S.rerender(); } }, 'Clear'));
  }
  function btn(label, cls, fn, title) { return h('button', { class: 'btn btn-sm ' + (cls || ''), type: 'button', title: title || null, onclick: function (e) { e.stopPropagation(); fn(); } }, label); }
  function actionsCell(r, u) {
    var c = S.aprCan(r, u), a = avl(r).total, g = S.reqGroupId(r), many = S.grpItems(g).filter(function (x) { var k = S.aprCan(x, u); return k.recommend || k.approve; }).length > 1;
    var b = [];
    if (c.approve) b.push(btn('Approve', 'btn-ok', function () { S.dlg.decide(r, 'APPROVE'); }, a < r.qty ? 'Not enough stock – use Partial' : ''), r.qty > 1 ? btn('Partial', '', function () { S.dlg.decide(r, 'PARTIAL'); }) : null, btn('Reject', 'btn-danger', function () { S.dlg.decide(r, 'REJECT'); }), btn('Return', '', function () { S.dlg.aprReturn(r); }), many ? btn('All items', '', function () { S.dlg.aprGroup(g, 'FINAL'); }) : null);
    if (c.recommend) b.push(btn('Recommend', 'btn-ok', function () { S.dlg.recommend(r, 'APPROVE'); }), r.qty > 1 ? btn('Partial', '', function () { S.dlg.recommend(r, 'PARTIAL'); }) : null, btn('Rejection', 'btn-danger', function () { S.dlg.recommend(r, 'REJECT'); }), btn('Return', '', function () { S.dlg.aprReturn(r); }), many ? btn('All items', '', function () { S.dlg.aprGroup(g, 'REC'); }) : null);
    if (c.reroute && a < r.qty && !c.recommend) b.push(btn('Send on', '', function () { S.dlg.reroute(r); }, 'Pass to another HO TRCE location'));
    b.push(btn('History', 'btn-ghost', function () { S.dlg.aprHistory(r); }));
    return h('div', { class: 'btn-row', style: 'flex-wrap:nowrap' }, b);
  }
  function cols(mode, u) {
    var c = [{ label: 'P', key: 'priority', render: function (r) { return U.prio(r.priority); } },
      { label: 'Request ID', key: 'id', render: function (r) { return h('div', null, h('div', { class: 'mono nowrap' }, r.id), h('div', { class: 'small muted mono' }, S.reqGroupId(r) + (r.lineCount > 1 ? ' · item ' + (r.line || 1) + '/' + r.lineCount : '') + (r.balanceOf ? ' · balance' : ''))); } },
      { label: 'Spare Request ID', value: function (r) { return S.reqGroupId(r); }, noShow: true },
      { label: 'Service call', key: 'callNo', cls: 'mono' }, { label: 'Request date', key: 'ts', render: function (r) { return h('span', { class: 'nowrap' }, U.dt(r.ts)); }, exp: function (r) { return String(r.ts).slice(0, 10); } },
      { label: 'Engineer', value: engOf, render: function (r) { return h('div', { class: 'cell-wrap' }, engOf(r), h('div', { class: 'small muted' }, r.branch)); } }, { label: 'Branch', key: 'branch', noShow: true }, { label: 'Customer', key: 'customer', noShow: true },
      { label: 'HO', value: function (r) { return S.locCode(loc(r)); } },
      { label: 'Spare', value: function (r) { return S.spareName(r.spare); }, render: function (r) { return h('div', { class: 'cell-wrap' }, S.spareName(r.spare)); } }, { label: 'Req. qty', key: 'qty', num: true },
      { label: mode === 'MANAGER' ? 'Available Mumbai stock' : 'Available', value: function (r) { return avl(r).total; }, num: true, render: function (r) { var a = avl(r).total; return U.tone(a >= r.qty ? 'ok' : a ? 'warn' : 'crit', String(a)); } },
      { label: 'Recommended qty', value: function (r) { return r.rec ? (r.rec.decision === 'REJECT' ? 0 : r.rec.qty) : ''; }, num: true,
        render: function (r) { return r.rec ? h('div', null, h('strong', null, r.rec.decision === 'REJECT' ? 'Reject' : String(r.rec.qty)), mode === 'MANAGER' ? null : h('div', { class: 'small muted nowrap' }, r.rec.byName.split(' ')[0] + ' · ' + U.dt(r.rec.at))) : h('span', { class: 'small muted' }, S.needsRecommendation(loc(r)) ? '–' : 'Not required'); } },
      { label: 'Recommended by', value: function (r) { return r.rec ? r.rec.byName : S.needsRecommendation(loc(r)) ? '' : 'Not required'; }, noShow: true },
      { label: 'Recommendation date', value: function (r) { return r.rec ? U.dt(r.rec.at) : ''; }, noShow: true },
      { label: 'Recommendation status', value: recStatus, noShow: mode !== 'MANAGER' },
      { label: 'Final approval status', value: S.aprStatusText, render: function (r) { return U.tone(aprTone(r), S.aprStatusText(r)); } },
      { label: 'Approved qty', value: function (r) { return r.finalApprovalStatus && r.finalApprovalStatus !== 'REJECTED' ? r.approvedQty : ''; }, num: true },
      { label: '', nosort: true, noExport: true, render: function (r) { return actionsCell(r, u); } }];
    return c;
  }
  S.views.approvals = function (el) {
    var u = S.session.user, st = S.state(), head = S.isFinalApprover(u), mgr = S.isHoManager(u) && !head;
    var mode = head ? 'HEAD' : mgr ? 'MANAGER' : 'VIEW';
    var locs = head || u.role === 'HO_ADMIN' ? S.HO_LOCS : mgr ? S.recLocsOf(u) : S.hoLocsOf(u);
    var all = st.requests.filter(function (r) { return r.source !== 'BRANCH' && locs.indexOf(loc(r)) >= 0 && (r.status === 'PENDING_HO' || r.aprVer >= 2); });
    if (F._mode !== mode) { Object.keys(F).forEach(function (k) { delete F[k]; }); F._mode = mode; }
    var defStatus = mode === 'HEAD' ? 'HEAD' : mode === 'MANAGER' ? 'MANAGER' : 'ALL', key = F.status || defStatus;
    var rows = applyF(byStatus(all, key), mode).sort(function (a, b) { return a.priority < b.priority ? -1 : a.priority > b.priority ? 1 : a.ts < b.ts ? -1 : 1; });
    var setS = function (k) { return function () { F.status = k; S.rerender(); }; };
    var pend = function (stg, l) { return all.filter(function (r) { return r.status === 'PENDING_HO' && S.aprStage(r) === stg && (!l || loc(r) === l); }).length; };
    var cityL = mgr ? S.recLocsOf(u).map(function (l) { return S.hoSite(l).city; }).join(' / ') : '';
    if (mode === 'HEAD') {
      el.appendChild(S.pageHead('HO TRCE Head – Final Approval Dashboard', 'Final approval of HO spare requests for Mumbai, Pune and Ahmedabad. Mumbai items come after the HO TRCE Manager’s recommendation; Pune and Ahmedabad come straight to you. Approving reserves the stock and hands the item to that location’s Spare Dispatcher.', [h('a', { class: 'btn', href: '#grn' }, U.icon('download'), 'Receive new stock')]));
      el.appendChild(h('div', { class: 'kpis', id: 'apr-kpis', style: 'margin-bottom:14px' },
        kpi('Total pending final approvals', pend('HEAD'), 'all HO locations', 'warn', setS('HEAD')),
        kpi('Mumbai awaiting approval', pend('HEAD', 'HO'), 'after recommendation', '', function () { F.status = 'HEAD'; F.ho = 'HO'; S.rerender(); }),
        kpi('Pune awaiting approval', pend('HEAD', 'HO-PUN'), 'direct', '', function () { F.status = 'HEAD'; F.ho = 'HO-PUN'; S.rerender(); }),
        kpi('Ahmedabad awaiting approval', pend('HEAD', 'HO-AMD'), 'direct', '', function () { F.status = 'HEAD'; F.ho = 'HO-AMD'; S.rerender(); }),
        kpi('Recommended by Mumbai Manager', all.filter(function (r) { return r.status === 'PENDING_HO' && S.aprStage(r) === 'HEAD' && r.rec && loc(r) === 'HO'; }).length, 'waiting for you', 'info', function () { F.status = 'HEAD'; F.ho = 'HO'; F.rec = ''; S.rerender(); }),
        kpi('Approved today', all.filter(function (r) { return logToday(r, ['FINAL_APPROVE', 'FINAL_PARTIAL_APPROVE']); }).length, 'items', 'ok'),
        kpi('Rejected today', all.filter(function (r) { return logToday(r, ['FINAL_REJECT']); }).length, 'items', 'crit'),
        kpi('Pending dispatch after approval', byStatus(all, 'DISPATCH').length, 'with the Spare Dispatchers', 'info', setS('DISPATCH'))));
    } else if (mode === 'MANAGER') {
      el.appendChild(S.pageHead('HO TRCE Manager – ' + cityL, 'Review the spare requests of ' + S.hoNames(S.recLocsOf(u)) + ' and recommend approval, partial approval or rejection to the HO TRCE Head. The Head gives the final approval; a recommendation never releases a spare for dispatch.'));
      var mine = all.filter(function (r) { return S.recLocsOf(u).indexOf(loc(r)) >= 0; });
      el.appendChild(h('div', { class: 'kpis', id: 'apr-kpis', style: 'margin-bottom:14px' },
        kpi('Pending recommendation', pend('MANAGER'), 'waiting for you', 'warn', setS('MANAGER')),
        kpi('Recommended today', mine.filter(function (r) { return logToday(r, ['RECOMMEND_APPROVAL', 'RECOMMEND_PARTIAL', 'RECOMMEND_REJECTION'], u.userId); }).length, 'items'),
        kpi('Pending Head approval', pend('HEAD'), 'with the HO TRCE Head', 'info', setS('HEAD')),
        kpi('Approved by Head', mine.filter(function (r) { return r.finalApprovalStatus === 'APPROVED' || r.finalApprovalStatus === 'PARTIALLY_APPROVED'; }).length, 'incl. partial', 'ok', setS('APPROVED')),
        kpi('Rejected by Head', mine.filter(function (r) { return r.finalApprovalStatus === 'REJECTED'; }).length, '', 'crit', setS('REJECTED')),
        kpi('Returned for clarification', pend('CLARIFY'), 'with the requester', 'warn', setS('CLARIFY')),
        kpi('Pending ' + cityL + ' dispatch', byStatus(mine, 'DISPATCH').length, 'approved, not shipped', 'info', setS('DISPATCH'))));
    } else {
      el.appendChild(S.pageHead('HO approvals · status', (u.role === 'HO_ADMIN' ? 'All HO locations' : S.hoNames(locs)) + '. From 1.4.0 the HO TRCE Head gives the final approval (Mumbai after the HO TRCE Manager’s recommendation). This list shows where each request stands.'));
    }
    el.appendChild(filterBar(all, mode));
    var title = (STATUS_OPTS.filter(function (o) { return o[0] === key; })[0] || [0, 'All'])[1];
    el.appendChild(h('div', { class: 'panel' }, U.grid({ title: title + ' (' + rows.length + ')', rows: rows, onRow: function (r) { S.open.request(r.id, 'approval'); }, exportName: mode === 'HEAD' ? 'HO TRCE Head approvals' : mode === 'MANAGER' ? 'HO TRCE Manager recommendations' : 'HO approvals', tableClass: 'tbl-fit',
      emptyTitle: 'Nothing here', empty: mode === 'HEAD' ? 'Mumbai requests reach you after the HO TRCE Manager’s recommendation; Pune and Ahmedabad requests come straight here.' : mode === 'MANAGER' ? 'New Mumbai HO spare requests appear here with an e-mail and Teams alert.' : 'No HO spare request in this status.',
      columns: cols(mode, u) })));
  };
})();
