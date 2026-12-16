/* =====================================================================
   SIMS metrics (shared with dashboards) and the Reports page
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h;
  var M = S.metrics = {};

  function monthKey(d) { d = new Date(d); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
  M.monthKey = monthKey;
  M.lastMonths = function (n) {
    var out = [], d = S.clock.now(); d = new Date(d.getFullYear(), d.getMonth(), 1);
    for (var i = n - 1; i >= 0; i--) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push({ key: monthKey(x), label: U.MON[x.getMonth()] + (i === n - 1 || x.getMonth() === 0 ? ' ' + String(x.getFullYear()).slice(2) : '') }); }
    return out;
  };

  /* inventory position of one location, split by ledger */
  M.position = function (loc, sc) {
    var st = S.state(), out = { NEW: 0, REPAIRED: 0, FAULTY: 0, SCRAP: 0, newAvl: 0, repAvl: 0, transit: 0, reserved: 0, value: 0 };
    var rows = st.stock[loc] || {};
    Object.keys(rows).forEach(function (code) {
      if (sc && code !== sc) return;
      var r = rows[code], p = (S.spare(code) || {}).unitPrice || 0;
      var n = r.NEW_AVL + r.NEW_RSV + r.NEW_TRN, rp = r.REP_AVL + r.REP_RSV + r.REP_TRN + r.REP_TRCE + (r.REP_ENG || 0);
      out.NEW += n; out.REPAIRED += rp; out.newAvl += r.NEW_AVL; out.repAvl += r.REP_AVL;
      out.transit += r.NEW_TRN + r.REP_TRN; out.reserved += r.NEW_RSV + r.REP_RSV; out.value += (n + rp) * p;
    });
    st.faulty.forEach(function (f) {
      if (sc && f.spare !== sc) return;
      var at = (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS') ? f.location : f.status === 'RETURN_SUBMITTED' ? f.branch : f.status === 'IN_TRANSIT_HO' ? S.fltHoLoc(f) : null;
      if (at === loc) out.FAULTY++;
    });
    if (S.isHO(loc)) st.scrap.forEach(function (s) { if ((s.loc || S.HO) === loc && (!sc || s.spare === sc) && (s.status === 'APPROVAL_PENDING' || s.status === 'APPROVED')) out.SCRAP++; });
    return out;
  };
  // faulty units per location and spare, and scrap per spare (one pass – used by the stock ledger and its Excel workbook)
  M.faultyIndex = function () {
    var st = S.state(), at = {}, scrap = {};
    st.faulty.forEach(function (f) {
      var l = (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS') ? f.location : f.status === 'RETURN_SUBMITTED' ? f.branch : f.status === 'IN_TRANSIT_HO' ? S.fltHoLoc(f) : null;
      if (!l) return; at[l] = at[l] || {}; at[l][f.spare] = (at[l][f.spare] || 0) + 1;
    });
    var scrapAt = {};
    st.scrap.forEach(function (x) { if (x.status === 'APPROVAL_PENDING' || x.status === 'APPROVED') { scrap[x.spare] = (scrap[x.spare] || 0) + 1; var l = x.loc || S.HO; scrapAt[l] = scrapAt[l] || {}; scrapAt[l][x.spare] = (scrapAt[l][x.spare] || 0) + 1; } });
    return { faulty: at, scrap: scrap, scrapAt: scrapAt };
  };
  /* Total IN / Total Out of New + Repaired stock per spare for a set of locations, from the audit trail:
     IN  = units entering the set (GRN, opening, receipt / transfer in, repaired from faulty, return unused, + adjustment)
     OUT = units leaving it (dispatch / transfer out, issue to engineer, write-off, transit shortage, – adjustment).
     Moves inside the set (reserve, release, receipt of own transit, handover, transfers between two locations of the set) are neither.
     Balance = IN – OUT = units held (available + reserved + in transit + with TRCE). */
  M.stockFlows = function (locs) {
    var set = {}, out = {}, SL = { NEW: 1, REPAIRED: 1 };
    (locs || S.locations()).forEach(function (l) { set[l] = 1; });
    S.state().txns.forEach(function (t) {
      var fi = SL[t.from.ledger] && set[t.from.loc], ti = SL[t.to.ledger] && set[t.to.loc];
      if (fi === ti) return;
      var x = out[t.spare] = out[t.spare] || { tin: 0, tout: 0 };
      if (ti) x.tin += t.qty; else x.tout += t.qty;
    });
    return out;
  };
  M.national = function () {
    var t = { NEW: 0, REPAIRED: 0, FAULTY: 0, SCRAP: 0, value: 0, newAvl: 0, repAvl: 0, transit: 0 };
    S.locations().forEach(function (l) { var p = M.position(l); Object.keys(t).forEach(function (k) { t[k] += p[k]; }); });
    t.scrapValue = S.state().scrap.filter(function (s) { return s.status === 'APPROVAL_PENDING' || s.status === 'APPROVED'; }).reduce(function (a, s) { return a + (s.value || 0); }, 0);
    t.faultyValue = S.state().faulty.filter(function (f) { return ['AWAITING_REPAIR', 'REPAIR_IN_PROGRESS', 'RETURN_SUBMITTED', 'IN_TRANSIT_HO'].indexOf(f.status) >= 0; }).reduce(function (a, f) { return a + ((S.spare(f.spare) || {}).unitPrice || 0); }, 0);
    return t;
  };

  M.issues = function (f) {
    f = f || {};
    return S.state().txns.filter(function (t) {
      if (t.type !== 'ISSUE') return false;
      if (f.branch && t.from.loc !== f.branch) return false;
      if (f.from && t.ts.slice(0, 10) < f.from) return false;
      if (f.to && t.ts.slice(0, 10) > f.to) return false;
      return true;
    });
  };
  M.monthlyConsumption = function (months, branch) {
    var map = {}; months.forEach(function (m) { map[m.key] = { NEW: 0, REPAIRED: 0 }; });
    M.issues({ branch: branch }).forEach(function (t) { var k = monthKey(t.ts); if (map[k]) map[k][t.from.ledger] += t.qty; });
    return months.map(function (m) { return map[m.key]; });
  };
  M.topSpares = function (days, branch) {
    var from = new Date(S.clock.now() - days * 86400000).toISOString().slice(0, 10), map = {};
    M.issues({ branch: branch, from: from }).forEach(function (t) { map[t.spare] = (map[t.spare] || 0) + t.qty; });
    return Object.keys(map).map(function (k) { return { spare: k, qty: map[k] }; }).sort(function (a, b) { return b.qty - a.qty; });
  };
  M.repairStats = function (months, loc) {
    var map = {}; months.forEach(function (m) { map[m.key] = { ok: 0, scrap: 0, toHo: 0 }; });
    S.state().txns.forEach(function (t) {
      var k = monthKey(t.ts); if (!map[k]) return;
      if (loc && t.from.loc !== loc) return;
      if (t.type === 'REPAIR_OK') map[k].ok++;
      else if (t.type === 'SCRAP_RECOMMEND') map[k].scrap++;
      else if (t.type === 'SEND_TO_HO') map[k].toHo++;
    });
    return months.map(function (m) { var x = map[m.key], tot = x.ok + x.scrap; x.rate = tot ? x.ok * 100 / tot : null; return x; });
  };
  M.scrapTrend = function (months) {
    var map = {}; months.forEach(function (m) { map[m.key] = { qty: 0, value: 0, disposed: 0, realised: 0 }; });
    S.state().scrap.forEach(function (s) {
      var k = monthKey(s.ts); if (map[k] && s.status !== 'REJECTED') { map[k].qty++; map[k].value += s.value || 0; }
      if (s.disposedAt) { var d = monthKey(s.disposedAt); if (map[d]) { map[d].disposed++; map[d].realised += s.realised || 0; } }
    });
    return months.map(function (m) { return map[m.key]; });
  };
  M.tat = function (f) {
    var a = f.firstReceivedAt, b = f.closedAt;
    return a && b ? Math.max(0, (new Date(b) - new Date(a)) / 86400000) : null;
  };

  /* compact KPI block written with each SharePoint snapshot – read by the Daily MIS / Weekly / Monthly flows */
  M.kpiSnapshot = function () {
    var st = S.state(), n = M.national(), al = S.computeAlerts(), today = S.todayStr(), month = today.slice(0, 7);
    var fd = window.SIMS_CONFIG.faultyReminderDays;
    var issuedToday = 0, issuedMonth = 0;
    st.txns.forEach(function (t) { if (t.type === 'ISSUE') { if (t.ts.slice(0, 10) === today) issuedToday += t.qty; if (t.ts.slice(0, 7) === month) issuedMonth += t.qty; } });
    var rs = M.repairStats(M.lastMonths(1))[0];
    return {
      asOf: new Date().toISOString(),
      inventory: { total: n.NEW + n.REPAIRED + n.FAULTY + n.SCRAP, new: n.NEW, repaired: n.REPAIRED, faulty: n.FAULTY, scrap: n.SCRAP, bookValue: Math.round(n.value + n.faultyValue + n.scrapValue) },
      requests: { pendingHO: st.requests.filter(function (r) { return r.status === 'PENDING_HO'; }).length, toDispatch: st.requests.filter(function (r) { return r.status === 'HO_APPROVED' || r.status === 'PARTIAL'; }).length, inTransit: st.dispatches.filter(function (d) { return d.status === 'IN_TRANSIT'; }).length },
      issued: { today: issuedToday, month: issuedMonth },
      faultyReturns: { pending: al.faulty.length, overdue: fd.map(function (d, i) { return { days: d, count: al.faulty.filter(function (x) { return x.level === i + 1; }).length }; }) },
      repairs: { queue: al.repair.length, overdue: al.repair.filter(function (x) { return x.level > 0; }).length, monthRepaired: rs.ok, monthScrapped: rs.scrap, monthSuccessPct: rs.rate === null ? null : Math.round(rs.rate * 10) / 10 },
      scrap: { approvalPending: al.scrap.length, approvedAwaitingDisposal: st.scrap.filter(function (x) { return x.status === 'APPROVED'; }).length },
      approvalsPending: al.approvals.length,
      auditChain: (function () { var v = S.verifyChain(); return { ok: v.ok, entries: st.txns.length, brokenAt: v.ok ? null : v.id, heads: v.heads || null }; })(),
      lowStock: al.lowStock.slice(0, 15).map(function (x) { return { location: x.loc, spare: x.spare, description: S.spareName(x.spare), available: x.available, min: x.min }; }),
      branches: st.branches.map(function (b) { var p = M.position(b.code); return { code: b.code, name: b.name, newAvailable: p.newAvl, repairedAvailable: p.repAvl, faulty: p.FAULTY, pendingReturns: al.faulty.filter(function (x) { return x.f.branch === b.code; }).length }; })
    };
  };

  /* ---------------- report catalogue ---------------- */
  function sp(code) { var s = S.spare(code); return s ? s.desc : code; }
  function inRange(ts, f) { var d = String(ts).slice(0, 10); return (!f.from || d >= f.from) && (!f.to || d <= f.to); }
  function branchOk(b, f) { return !f.branch || b === f.branch; }
  var REPORTS = [
    { id: 'current', group: 'Inventory', name: 'Current stock – all locations', filters: ['branch'], build: function (f) {
      var rows = [];
      S.visibleLocs().forEach(function (loc) {
        if (f.branch && loc !== f.branch) return;
        S.state().spares.forEach(function (s) {
          var r = S.stockRow(loc, s.code), p = M.position(loc, s.code);
          var tot = p.NEW + p.REPAIRED + p.FAULTY + p.SCRAP; if (!tot) return;
          rows.push({ loc: loc, spare: s.code, desc: s.desc, newAvl: r.NEW_AVL, newRsv: r.NEW_RSV, newTrn: r.NEW_TRN, repAvl: r.REP_AVL, repRsv: r.REP_RSV, repTrn: r.REP_TRN, repTrce: r.REP_TRCE, faulty: p.FAULTY, scrap: p.SCRAP, value: (p.NEW + p.REPAIRED) * s.unitPrice });
        });
      });
      return { rows: rows, totals: true, columns: [
        { label: 'Location', value: function (r) { return r.loc; } }, { label: 'Spare', key: 'spare', cls: 'mono' }, { label: 'Description', key: 'desc' },
        { label: 'New avl', key: 'newAvl', num: true, total: true, grp: true }, { label: 'New rsv', key: 'newRsv', num: true, total: true }, { label: 'New transit', key: 'newTrn', num: true, total: true },
        { label: 'Rep avl', key: 'repAvl', num: true, total: true, grp: true }, { label: 'Rep rsv', key: 'repRsv', num: true, total: true }, { label: 'Rep transit', key: 'repTrn', num: true, total: true }, { label: 'With TRCE', key: 'repTrce', num: true, total: true },
        { label: 'Faulty', key: 'faulty', num: true, total: true, grp: true }, { label: 'Scrap', key: 'scrap', num: true, total: true }, { label: 'Value ₹', key: 'value', num: true, total: true, fmt: U.n, grp: true }] };
    } },
    { id: 'branch', group: 'Inventory', name: 'Branch stock summary', filters: [], build: function () {
      var rows = S.state().branches.map(function (b) { var p = M.position(b.code); return { code: b.code, name: b.name, region: b.region, newAvl: p.newAvl, repAvl: p.repAvl, NEW: p.NEW, REPAIRED: p.REPAIRED, transit: p.transit, FAULTY: p.FAULTY, value: p.value, low: S.computeAlerts(b.code).lowStock.length }; });
      return { rows: rows, totals: true, columns: [{ label: 'Branch', key: 'code', cls: 'mono' }, { label: 'Name', key: 'name' }, { label: 'Region', key: 'region' },
        { label: 'New available', key: 'newAvl', num: true, total: true }, { label: 'Repaired available', key: 'repAvl', num: true, total: true }, { label: 'New total', key: 'NEW', num: true, total: true }, { label: 'Repaired total', key: 'REPAIRED', num: true, total: true },
        { label: 'In transit', key: 'transit', num: true, total: true }, { label: 'Faulty', key: 'FAULTY', num: true, total: true }, { label: 'Low-stock lines', key: 'low', num: true, total: true }, { label: 'Value ₹', key: 'value', num: true, total: true }] };
    } },
    { id: 'ho', group: 'Inventory', name: 'HO TRCE stock (per HO location)', filters: [], build: function () {
      var rows = [];
      S.visibleLocs().filter(S.isHO).forEach(function (l) { S.state().spares.forEach(function (s) { var r = S.stockRow(l, s.code), p = M.position(l, s.code), av = r.NEW_AVL + r.REP_AVL, min = S.minFor(s, l); if (!(p.NEW + p.REPAIRED + p.FAULTY + p.SCRAP) && !min) return; rows.push({ loc: S.locCode(l), spare: s.code, desc: s.desc, newAvl: r.NEW_AVL, newRsv: r.NEW_RSV, repAvl: r.REP_AVL, repRsv: r.REP_RSV, faulty: p.FAULTY, scrap: p.SCRAP, min: min, status: av === 0 && min ? 'Out of stock' : av < min ? 'Below minimum' : 'OK', value: (p.NEW + p.REPAIRED) * s.unitPrice }); }); });
      return { rows: rows, totals: true, rowClass: function (r) { return r.status !== 'OK' ? 'low' : ''; }, columns: [{ label: 'HO TRCE', key: 'loc', cls: 'mono' }, { label: 'Spare', key: 'spare', cls: 'mono' }, { label: 'Description', key: 'desc' },
        { label: 'New avl', key: 'newAvl', num: true, total: true }, { label: 'New rsv', key: 'newRsv', num: true, total: true }, { label: 'Rep avl', key: 'repAvl', num: true, total: true }, { label: 'Rep rsv', key: 'repRsv', num: true, total: true },
        { label: 'Repair queue', key: 'faulty', num: true, total: true }, { label: 'Scrap held', key: 'scrap', num: true, total: true }, { label: 'Min stock', key: 'min', num: true }, { label: 'Status', key: 'status', render: function (r) { return U.tone(r.status === 'OK' ? 'ok' : 'crit', r.status); } }, { label: 'Value ₹', key: 'value', num: true, total: true }] };
    } },
    { id: 'usage-date', group: 'Spare usage', name: 'Usage – date wise', filters: ['date', 'branch'], build: function (f) {
      var map = {};
      M.issues(f).forEach(function (t) { var k = t.ts.slice(0, 10); map[k] = map[k] || { date: k, NEW: 0, REPAIRED: 0, value: 0, calls: {} }; map[k][t.from.ledger] += t.qty; map[k].value += t.qty * ((S.spare(t.spare) || {}).unitPrice || 0); map[k].calls[t.ref.split(' / ')[0]] = 1; });
      var rows = Object.keys(map).sort().reverse().map(function (k) { var x = map[k]; return { date: k, calls: Object.keys(x.calls).length, NEW: x.NEW, REPAIRED: x.REPAIRED, total: x.NEW + x.REPAIRED, value: x.value }; });
      return { rows: rows, totals: true, columns: [{ label: 'Date', key: 'date', render: function (r) { return U.dt(r.date); } }, { label: 'Requests served', key: 'calls', num: true, total: true }, { label: 'New issued', key: 'NEW', num: true, total: true }, { label: 'Repaired issued', key: 'REPAIRED', num: true, total: true }, { label: 'Total issued', key: 'total', num: true, total: true }, { label: 'Value ₹', key: 'value', num: true, total: true }] };
    } },
    { id: 'usage-branch', group: 'Spare usage', name: 'Usage – branch wise', filters: ['date'], build: function (f) {
      var map = {};
      M.issues(f).forEach(function (t) { var b = t.from.loc; map[b] = map[b] || { NEW: 0, REPAIRED: 0, value: 0 }; map[b][t.from.ledger] += t.qty; map[b].value += t.qty * ((S.spare(t.spare) || {}).unitPrice || 0); });
      var rows = Object.keys(map).map(function (b) { var x = map[b]; return { branch: b, name: S.locName(b), NEW: x.NEW, REPAIRED: x.REPAIRED, total: x.NEW + x.REPAIRED, share: 0, value: x.value }; });
      var all = rows.reduce(function (a, r) { return a + r.total; }, 0); rows.forEach(function (r) { r.share = all ? Math.round(r.total * 1000 / all) / 10 : 0; });
      rows.sort(function (a, b) { return b.total - a.total; });
      return { rows: rows, totals: true, chart: function () { return U.hbars({ rows: rows.map(function (r) { return { label: r.name, values: [r.NEW, r.REPAIRED] }; }), series: [{ name: 'New', color: U.cssVar('--c-new') }, { name: 'Repaired', color: U.cssVar('--c-rep') }], label: 'Spares issued by branch' }); },
        columns: [{ label: 'Branch', key: 'branch', cls: 'mono' }, { label: 'Name', key: 'name' }, { label: 'New', key: 'NEW', num: true, total: true }, { label: 'Repaired', key: 'REPAIRED', num: true, total: true }, { label: 'Total', key: 'total', num: true, total: true }, { label: 'Share %', key: 'share', num: true }, { label: 'Value ₹', key: 'value', num: true, total: true }] };
    } },
    { id: 'usage-engineer', group: 'Spare usage', name: 'Usage – engineer wise', filters: ['date', 'branch'], build: function (f) {
      var map = {};
      S.state().requests.forEach(function (r) {
        if (!r.engineer || !r.issueDate || !branchOk(r.branch, f) || !inRange(r.issueDate, f)) return;
        var k = r.engineer; map[k] = map[k] || { eng: r.engineerName, branch: r.branch, calls: 0, qty: 0, value: 0, pending: 0 };
        map[k].calls++; map[k].qty += r.issuedQty || r.qty; map[k].value += (r.issuedQty || r.qty) * ((S.spare(r.spare) || {}).unitPrice || 0);
      });
      S.state().faulty.forEach(function (x) { if (x.status === 'PENDING_RETURN' && map[x.engineer]) map[x.engineer].pending++; });
      var rows = Object.keys(map).map(function (k) { return Object.assign({ empId: k }, map[k]); }).sort(function (a, b) { return b.qty - a.qty; });
      return { rows: rows, totals: true, columns: [{ label: 'Emp ID', key: 'empId', cls: 'mono' }, { label: 'Engineer', key: 'eng' }, { label: 'Branch', key: 'branch' }, { label: 'Calls', key: 'calls', num: true, total: true }, { label: 'Spares installed', key: 'qty', num: true, total: true }, { label: 'Faulty not returned', key: 'pending', num: true, total: true }, { label: 'Value ₹', key: 'value', num: true, total: true }] };
    } },
    { id: 'faulty-pending', group: 'Faulty returns', name: 'Pending faulty returns', filters: ['branch'], build: function (f) {
      var rows = S.state().faulty.filter(function (x) { return x.status === 'PENDING_RETURN' && branchOk(x.branch, f); }).map(function (x) { var age = S.daysBetween(x.installedAt, S.clock.now()); return { id: x.id, branch: x.branch, call: x.callNo, spare: x.spare, desc: sp(x.spare), engineer: x.engineerName, installed: x.installedAt, age: age, level: S.ESCALATION[S.ui && window.SIMS_CONFIG.faultyReminderDays.filter(function (d) { return age >= d; }).length - 1] || 'Within time' }; });
      rows.sort(function (a, b) { return b.age - a.age; });
      return { rows: rows, onRow: function (r) { S.open.faulty(r.id); }, columns: [{ label: 'Faulty ID', key: 'id', cls: 'mono' }, { label: 'Branch', key: 'branch' }, { label: 'Ticket ID', key: 'call', cls: 'mono' }, { label: 'Spare', key: 'desc' }, { label: 'Engineer', key: 'engineer' }, { label: 'Installed', key: 'installed', render: function (r) { return U.dt(r.installed); } }, { label: 'Age (days)', key: 'age', num: true }, { label: 'Escalated to', key: 'level' }] };
    } },
    { id: 'faulty-received', group: 'Faulty returns', name: 'Received faulty returns', filters: ['date', 'branch'], build: function (f) {
      var rows = S.state().faulty.filter(function (x) { return x.firstReceivedAt && inRange(x.firstReceivedAt, f) && branchOk(x.branch, f); }).map(function (x) { return { id: x.id, branch: x.branch, call: x.callNo, desc: sp(x.spare), serial: x.oldSerial, cond: x.condition, returned: x.returnDate, received: x.firstReceivedAt, days: S.daysBetween(x.installedAt, x.returnDate), status: x.status }; });
      rows.sort(function (a, b) { return a.received < b.received ? 1 : -1; });
      return { rows: rows, onRow: function (r) { S.open.faulty(r.id); }, columns: [{ label: 'Faulty ID', key: 'id', cls: 'mono' }, { label: 'Branch', key: 'branch' }, { label: 'Ticket ID', key: 'call', cls: 'mono' }, { label: 'Spare', key: 'desc' }, { label: 'Old S/N', key: 'serial', cls: 'mono' }, { label: 'Condition', key: 'cond' }, { label: 'Returned', key: 'returned', render: function (r) { return U.dt(r.returned); } }, { label: 'Days to return', key: 'days', num: true }, { label: 'Now', key: 'status', render: function (r) { return U.chip(S.FLT_STATUS, r.status); }, exp: function (r) { return S.FLT_STATUS[r.status].label; } }] };
    } },
    { id: 'repair-rate', group: 'Repair', name: 'Repair success rate', filters: ['date'], build: function (f) {
      var map = {};
      S.state().faulty.forEach(function (x) {
        if (!x.closedAt || !inRange(x.closedAt, f) || !x.outcome) return;
        var k = x.spare; map[k] = map[k] || { branchOk: 0, hoOk: 0, scrap: 0 };
        if (x.outcome === 'REPAIRED_BRANCH') map[k].branchOk++; else if (x.outcome === 'REPAIRED_HO') map[k].hoOk++; else if (x.outcome === 'SCRAP') map[k].scrap++;
      });
      S.state().scrap.forEach(function (s) { if (s.status !== 'REJECTED' && inRange(s.ts, f)) { map[s.spare] = map[s.spare] || { branchOk: 0, hoOk: 0, scrap: 0 }; } });
      var rows = Object.keys(map).map(function (k) { var x = map[k], tot = x.branchOk + x.hoOk + x.scrap; return { spare: k, desc: sp(k), branchOk: x.branchOk, hoOk: x.hoOk, scrap: x.scrap, total: tot, rate: tot ? Math.round((x.branchOk + x.hoOk) * 1000 / tot) / 10 : 0, branchRate: tot ? Math.round(x.branchOk * 1000 / tot) / 10 : 0 }; }).sort(function (a, b) { return b.total - a.total; });
      return { rows: rows, totals: true, columns: [{ label: 'Spare', key: 'spare', cls: 'mono' }, { label: 'Description', key: 'desc' }, { label: 'Repaired at branch', key: 'branchOk', num: true, total: true }, { label: 'Repaired at HO', key: 'hoOk', num: true, total: true }, { label: 'Scrapped', key: 'scrap', num: true, total: true }, { label: 'Closed', key: 'total', num: true, total: true }, { label: 'Success %', key: 'rate', num: true }, { label: 'First-level fix %', key: 'branchRate', num: true }] };
    } },
    { id: 'repair-tat', group: 'Repair', name: 'Repair turnaround time', filters: ['date', 'branch'], build: function (f) {
      var rows = S.state().faulty.filter(function (x) { return x.closedAt && x.outcome && inRange(x.closedAt, f) && branchOk(x.branch, f); }).map(function (x) { var t = M.tat(x); return { id: x.id, branch: x.branch, desc: sp(x.spare), serial: x.oldSerial, where: x.outcome === 'REPAIRED_BRANCH' ? 'Branch TRCE' : x.outcome === 'REPAIRED_HO' ? 'HO repair centre' : 'Scrap (HO)', received: x.firstReceivedAt, closed: x.closedAt, tat: t === null ? '' : Math.round(t * 10) / 10 }; });
      rows.sort(function (a, b) { return b.tat - a.tat; });
      var avg = rows.length ? rows.reduce(function (a, r) { return a + (+r.tat || 0); }, 0) / rows.length : 0;
      return { rows: rows, note: 'Average turnaround ' + avg.toFixed(1) + ' days from first receipt to closure across ' + rows.length + ' units.', onRow: function (r) { S.open.faulty(r.id); },
        columns: [{ label: 'Faulty ID', key: 'id', cls: 'mono' }, { label: 'Branch', key: 'branch' }, { label: 'Spare', key: 'desc' }, { label: 'S/N', key: 'serial', cls: 'mono' }, { label: 'Closed by', key: 'where' }, { label: 'Received', key: 'received', render: function (r) { return U.dt(r.received); } }, { label: 'Closed', key: 'closed', render: function (r) { return U.dt(r.closed); } }, { label: 'TAT (days)', key: 'tat', num: true }] };
    } },
    { id: 'scrap-monthly', group: 'Scrap', name: 'Monthly scrap', filters: [], build: function () {
      var months = M.lastMonths(12), tr = M.scrapTrend(months);
      var rows = months.map(function (m, i) { return { month: m.label, qty: tr[i].qty, value: tr[i].value, disposed: tr[i].disposed, realised: tr[i].realised }; });
      return { rows: rows, totals: true, chart: function () { return U.columns({ labels: months.map(function (m) { return m.label; }), series: [{ name: 'Scrapped units', color: U.cssVar('--c-scr'), values: tr.map(function (x) { return x.qty; }) }], label: 'Scrap units per month' }); },
        columns: [{ label: 'Month', key: 'month', nosort: true }, { label: 'Units recommended', key: 'qty', num: true, total: true }, { label: 'Book value ₹', key: 'value', num: true, total: true }, { label: 'Units disposed', key: 'disposed', num: true, total: true }] };
    } },
    { id: 'scrap-cost', group: 'Scrap', name: 'Scrap cost analysis', filters: ['date'], build: function (f) {
      var map = {};
      S.state().scrap.forEach(function (s) {
        if (s.status === 'REJECTED' || !inRange(s.ts, f)) return;
        var k = s.spare; map[k] = map[k] || { qty: 0, value: 0, realised: 0, repairSpend: 0 };
        map[k].qty++; map[k].value += s.value || 0; map[k].realised += s.realised || 0;
        var fl = S.find('faulty', s.fltId); if (fl) map[k].repairSpend += fl.repairCost || 0;
      });
      var rows = Object.keys(map).map(function (k) { var x = map[k]; return { spare: k, desc: sp(k), qty: x.qty, value: x.value, spend: x.repairSpend }; }).sort(function (a, b) { return b.value - a.value || b.qty - a.qty; });
      return { rows: rows, totals: true, columns: [{ label: 'Spare', key: 'spare', cls: 'mono' }, { label: 'Description', key: 'desc' }, { label: 'Units', key: 'qty', num: true, total: true }, { label: 'Book value ₹', key: 'value', num: true, total: true }, { label: 'Repair spend before scrap ₹', key: 'spend', num: true, total: true }] };
    } },
    // HO Admin only: price charged to the customer for Chargeable spares against the actual spare cost
    // actual cost per unit = Spare Master unit price; if that is blank, the latest GRN purchase price of the spare
    { id: 'chargeable', group: 'Commercial', name: 'Chargeable spares – price charged vs actual cost', roles: ['HO_ADMIN'], filters: ['date', 'branch'], build: function (f) {
      var lastGrn = {}; S.state().grns.forEach(function (g) { if (Number(g.unitPrice) > 0) lastGrn[g.spare] = Number(g.unitPrice); });
      var rows = S.state().requests.filter(function (r) { return r.replacementType === 'Chargeable' && r.status !== 'CANCELLED' && r.status !== 'REJECTED'; }).map(function (r) {
        var code = r.issuedSpare || r.spare, s = S.spare(code) || {}, q = r.issuedQty || r.approvedQty || r.qty || 0, chg = Number(r.chargePrice) || 0;
        var unit = Number(s.unitPrice) > 0 ? Number(s.unitPrice) : lastGrn[code] || 0, src = Number(s.unitPrice) > 0 ? 'Spare Master' : lastGrn[code] ? 'Last GRN price' : 'Not set';
        var day = r.handoverDate || r.issueDate || r.dispatchDate || String(r.ts).slice(0, 10);
        return { r: r, day: day, id: r.id, branch: r.branch, callNo: r.callNo, customer: r.customer, cat: r.customerCategory, code: code, desc: s.desc || code, qty: q,
          ledger: (r.issuedAlloc || r.alloc || []).map(function (a) { return S.LEDGER[a.ledger]; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(' + '),
          costU: unit, cost: unit * q, src: src, chgU: chg, chg: chg * q, diff: chg && unit ? chg * q - unit * q : null, pct: chg && unit ? Math.round((chg - unit) / unit * 1000) / 10 : null,
          by: r.chargeBy || '', status: S.REQ_STATUS[S.reqStatusKey(r)] ? S.REQ_STATUS[S.reqStatusKey(r)].label : r.status };
      }).filter(function (x) { return inRange(x.day, f) && branchOk(x.branch, f); }).sort(function (a, b) { return a.day < b.day ? 1 : -1; });
      var priced = rows.filter(function (x) { return x.chgU && x.costU; }), sum = function (k, a) { return (a || priced).reduce(function (t, x) { return t + (x[k] || 0); }, 0); };
      var noCost = rows.filter(function (x) { return !x.costU; }).length;
      var inr = function (v) { return '₹' + Math.round(v).toLocaleString('en-IN'); };
      var miss = rows.filter(function (x) { return !x.chgU; }).length;
      return { rows: rows, totals: true, tableClass: 'tbl-fit', onRow: function (x) { S.open.request(x.id); }, rowClass: function (x) { return x.diff !== null && x.diff < 0 ? 'low' : ''; },
        note: rows.length + ' chargeable request(s) · where both are known: charged ' + inr(sum('chg')) + ' vs actual cost ' + inr(sum('cost')) + ' · difference ' + inr(sum('chg') - sum('cost')) + (miss ? ' · ' + miss + ' without a price (entered before the price field)' : '') + (noCost ? ' · ' + noCost + ' without an actual cost – fill “Unit price” in the Spare Master' : '') + ' · actual cost = Spare Master unit price, else the last GRN price',
        columns: [{ label: 'Date', key: 'day', render: function (x) { return U.dt(x.day); } }, { label: 'Request', key: 'id', cls: 'mono' }, { label: 'Branch', key: 'branch' }, { label: 'Ticket ID', key: 'callNo', cls: 'mono' },
          { label: 'Customer', key: 'customer' }, { label: 'Customer category', key: 'cat', noShow: true }, { label: 'Spare', key: 'desc', wrap: true, cls: 'fit-name', hcls: 'fit-name' }, { label: 'Code', key: 'code', cls: 'mono', noShow: true }, { label: 'Stock', key: 'ledger', noShow: true },
          { label: 'Qty', key: 'qty', num: true, total: true },
          { label: 'Actual cost / unit ₹', key: 'costU', num: true, render: function (x) { return x.costU ? U.n(x.costU) : h('span', { class: 'muted small' }, 'not set'); } }, { label: 'Cost source', key: 'src', noShow: true }, { label: 'Actual cost ₹', key: 'cost', num: true, total: true },
          { label: 'Charged / unit ₹', key: 'chgU', num: true, render: function (x) { return x.chgU ? U.n(x.chgU) : h('span', { class: 'muted small' }, 'not entered'); } }, { label: 'Charged ₹', key: 'chg', num: true, total: true },
          { label: 'Difference ₹', key: 'diff', num: true, total: true, render: function (x) { return x.diff === null ? '' : h('strong', { style: x.diff < 0 ? 'color:var(--crit)' : 'color:var(--ok)' }, U.n(x.diff)); } },
          { label: 'Margin %', key: 'pct', num: true, render: function (x) { return x.pct === null ? '' : x.pct + '%'; } },
          { label: 'Price entered by', key: 'by', noShow: true }, { label: 'Status', key: 'status', noShow: true }] };
    } },
    { id: 'req-summary', group: 'Registers', name: 'Spare request summary – one row per Request ID', filters: ['date', 'branch'], build: function (f) {
      var seen = {}, rows = [];
      S.state().requests.filter(function (r) { return inRange(r.ts, f) && branchOk(r.branch, f); }).slice().reverse().forEach(function (r) { var g = S.reqGroupId(r); if (!seen[g]) { seen[g] = 1; rows.push(S.grpSummary(g)); } });
      var items = rows.reduce(function (a, x) { return a + x.count; }, 0), qty = rows.reduce(function (a, x) { return a + x.reqQty; }, 0);
      return { rows: rows, totals: true, onRow: function (x) { S.open.group(x.id); }, note: rows.length + ' request(s) (unique Spare Request IDs) · ' + items + ' spare item(s) · ' + qty + ' unit(s) requested. Excel “Summary + items” on Spare requests gives both sheets.', columns: [
        { label: 'Request ID', key: 'id', cls: 'mono' }, { label: 'Date', key: 'ts', render: function (x) { return U.dt(x.ts); }, exp: function (x) { return (x.ts || '').slice(0, 10); } }, { label: 'Ticket No / UID / Case ID', key: 'callNo', cls: 'mono' }, { label: 'Branch', key: 'branch' }, { label: 'Customer', key: 'customer' },
        { label: 'Engineer / raised by', value: function (x) { return x.engineerName || x.raisedByName || ''; } }, { label: 'Spare items', key: 'count', num: true, total: true }, { label: 'Requested', key: 'reqQty', num: true, total: true }, { label: 'Approved', key: 'aprQty', num: true, total: true },
        { label: 'Dispatched', key: 'dspQty', num: true, total: true }, { label: 'Received', key: 'rcvQty', num: true, total: true }, { label: 'Overall status', value: function (x) { return x.status.label; }, render: function (x) { return U.tone(x.status.tone, x.status.label); } }] };
    } },
    { id: 'requests', group: 'Registers', name: 'Spare request register – item wise', filters: ['date', 'branch'], build: function (f) {
      var rows = S.state().requests.filter(function (r) { return inRange(r.ts, f) && branchOk(r.branch, f); }).slice().reverse();
      return { rows: rows, onRow: function (r) { S.open.request(r.id); }, columns: [{ label: 'Request ID', value: function (r) { return S.reqGroupId(r); }, cls: 'mono' }, { label: 'Item', key: 'id', cls: 'mono' },
        { label: 'Approved qty', value: S.itemApproved, num: true, noShow: true }, { label: 'Dispatched qty', value: S.itemDispatched, num: true, noShow: true }, { label: 'Received qty', value: S.itemReceived, num: true, noShow: true }, { label: 'Pending qty', value: function (r) { return S.itemPending ? S.itemPending(r) : ''; }, num: true, noShow: true },
        { label: 'Dispatch status', value: function (r) { return S.itemDispatchStatus ? S.itemDispatchStatus(r) : ''; }, noShow: true }, { label: 'Receipt status', value: function (r) { return S.itemReceiptStatus ? S.itemReceiptStatus(r) : ''; }, noShow: true }, { label: 'Faulty return status', value: S.itemFaultyStatus, noShow: true }, { label: 'Date', key: 'ts', render: function (r) { return U.dt(r.ts); } }, { label: 'Branch', key: 'branch' }, { label: 'Ticket ID', key: 'callNo', cls: 'mono' }, { label: 'Customer', key: 'customer' }, { label: 'Category', key: 'customerCategory' }, { label: 'Required for', key: 'requiredFor' }, { label: 'Spare', value: function (r) { return sp(r.spare); } }, { label: 'Qty', key: 'qty', num: true }, { label: 'Priority', key: 'priority' },
        { label: 'Returnable', key: 'returnable' }, { label: 'Installation', value: function (r) { return r.installation === 'No' ? 'No (handover)' : 'Yes'; } }, { label: 'Handed over to', value: function (r) { return r.handoverName || ''; } }, { label: 'Source', value: function (r) { return r.source === 'BRANCH' ? 'Branch stock' : S.locCode(S.reqHoLoc(r)); } },
        { label: 'FOC / Chargeable', key: 'replacementType' }, { label: 'Dispatched to', value: function (r) { return r.deliverTo ? S.DELIVER_TO[r.deliverTo] : ''; } }, { label: 'Status', value: function (r) { return S.REQ_STATUS[S.reqStatusKey(r)].label; }, render: function (r) { return U.reqChip(r); } },
        { label: 'Raised by', value: function (r) { return r.raisedByName + (r.raisedByRole ? ' (' + S.ROLES[r.raisedByRole] + ')' : ''); } }, { label: 'Engineer', key: 'engineerName' }, { label: 'Spare replacement date', key: 'installDate' }, { label: 'Received by engineer', key: 'engReceivedDate', noShow: true }, { label: 'Customer sign-off', key: 'customerSignoff', noShow: true }, { label: 'Site ID', key: 'siteId', noShow: true }, { label: 'ATM ID', key: 'atmId', noShow: true }, { label: 'Address', key: 'address', noShow: true }, { label: 'Product serial', key: 'productSerial', noShow: true }] };
    } },
    { id: 'movement', group: 'Registers', name: 'Spare movement – activity wise (service call)', filters: ['date', 'branch'], build: function (f) {
      var rows = S.activities({ from: f.from, to: f.to, branch: f.branch });
      var calls = {}; rows.forEach(function (x) { if (x.callNo) calls[x.callNo] = 1; });
      return { rows: rows, onRow: function (x) { if (x.reqId) S.open.request(x.reqId); else if (x.faultyId) S.open.faulty(x.faultyId); }, placeholder: 'Filter by call, request, serial, docket, engineer…',
        note: rows.length + ' activities · ' + Object.keys(calls).length + ' service calls · newest request first, each in the order it happened. Excel has every column.', columns: MOVEMENT_COLS };
    } },
    { id: 'req-category', group: 'Spare usage', name: 'Requests by customer category & product line', filters: ['date', 'branch'], build: function (f) {
      var map = {};
      S.state().requests.forEach(function (r) {
        if (!inRange(r.ts, f) || !branchOk(r.branch, f)) return;
        var k = (r.customerCategory || 'Not recorded') + '|' + (r.requiredFor || 'Not recorded');
        var x = map[k] = map[k] || { cat: r.customerCategory || 'Not recorded', line: r.requiredFor || 'Not recorded', n: 0, qty: 0, foc: 0, chg: 0, ret: 0, value: 0 };
        x.n++; x.qty += r.qty; if (r.returnable !== 'No') x.ret++; if (r.replacementType === 'FOC') x.foc++; else if (r.replacementType === 'Chargeable') x.chg++;
        x.value += r.qty * ((S.spare(r.spare) || {}).unitPrice || 0);
      });
      var rows = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.n - a.n; });
      return { rows: rows, totals: true, columns: [{ label: 'Customer category', key: 'cat' }, { label: 'Spare required for', key: 'line' }, { label: 'Requests', key: 'n', num: true, total: true }, { label: 'Units', key: 'qty', num: true, total: true },
        { label: 'FOC', key: 'foc', num: true, total: true }, { label: 'Chargeable', key: 'chg', num: true, total: true },
        { label: 'Returnable', key: 'ret', num: true, total: true }, { label: 'Value ₹', key: 'value', num: true, total: true }] };
    } },
    { id: 'dfr-register', group: 'Repair', name: 'Direct Faulty Repair & Return Register', roles: ['HO_ADMIN', 'HO_TRCE', 'BRANCH_TRCE', 'BRANCH_TEAM', 'HELPDESK', 'TRCE_ENGINEER'], filters: ['date', 'branch'], build: function (f) {
      var list = S.dfrAll().filter(function (d) { return S.dfrVisible(d) && inRange(d.ts, f) && branchOk(d.branch, f); }).slice().reverse();
      var head = S.dfrRegisterHead, data = S.dfrRegisterRows(list).map(function (r) { var o = {}; head.forEach(function (k, i) { o['c' + i] = r[i]; }); o._id = r[1]; return o; });
      var show = { 0: 1, 1: 1, 2: 1, 4: 1, 7: 1, 9: 1, 11: 1, 15: 1, 19: 1, 23: 1, 27: 1, 29: 1 };
      return { rows: data, onRow: function (o) { S.open.dfr(o._id); }, note: list.length + ' repair request(s) · ' + data.length + ' unit(s) · one row per unit · same unit repaired and returned to the engineer – no faulty return, no exchange', columns: head.map(function (k, i) { return { label: k, key: 'c' + i, noShow: !show[i], cls: i < 3 ? 'mono nowrap' : '' }; }) };
    } },
    { id: 'grn', group: 'Registers', name: 'GRN register (new stock received)', filters: ['date'], build: function (f) {
      var vis = S.visibleLocs(), rows = S.state().grns.filter(function (g) { return inRange(g.ts, f) && vis.indexOf(g.loc || S.HO) >= 0; }).slice().reverse();
      return { rows: rows, totals: true, columns: [{ label: 'GRN', key: 'id', cls: 'mono' }, { label: 'HO TRCE', value: function (r) { return S.locCode(r.loc || S.HO); } }, { label: 'Date', key: 'ts', render: function (r) { return U.dt(r.ts); } }, { label: 'Spare', value: function (r) { return sp(r.spare); } }, { label: 'Qty', key: 'qty', num: true, total: true }, { label: 'Rate ₹', key: 'unitPrice', num: true }, { label: 'Value ₹', key: 'value', num: true, total: true }, { label: 'Supplier', key: 'vendor' }, { label: 'Invoice', key: 'invoiceNo' }, { label: 'By', key: 'byName' }] };
    } }
  ];
  M.REPORTS = REPORTS;

  /* Activity-wise spare movement: screen columns + full Excel columns (noShow) */
  var MOVEMENT_COLS = [
    { label: 'Step', key: 'step', num: true, noShow: true },
    { label: 'Activity date', key: 'date', render: function (x) { return h('span', { class: 'nowrap' }, U.dt(x.date)); } },
    { label: 'Entered at', value: function (x) { return U.dtt(x.ts); }, noShow: true },
    { label: 'Ticket No / UID / Case ID', key: 'callNo', noShow: true }, { label: 'Request', key: 'reqId', noShow: true }, { label: 'Faulty ID', key: 'faultyId', noShow: true },
    { label: 'Call / request', value: function (x) { return x.callNo + ' ' + x.reqId + ' ' + x.faultyId; }, noExport: true, render: function (x) { return h('div', null, h('div', { class: 'mono nowrap' }, x.callNo || '—'), h('div', { class: 'small muted mono nowrap' }, x.reqId || x.faultyId)); } },
    { label: 'Branch', key: 'branch' }, { label: 'Customer', key: 'customer', noShow: true }, { label: 'Customer category', key: 'customerCategory', noShow: true },
    { label: 'Spare required for', key: 'requiredFor', noShow: true }, { label: 'Site ID', key: 'siteId', noShow: true }, { label: 'ATM ID', key: 'atmId', noShow: true },
    { label: 'Spare code', key: 'spare', noShow: true }, { label: 'Spare', key: 'spareName', render: function (x) { return h('div', { class: 'cell-wrap' }, x.spareName); } }, { label: 'Qty', key: 'qty', num: true, noShow: true }, { label: 'Serial no.', key: 'serial', noShow: true },
    { label: 'Stage', key: 'stage', noShow: true },
    { label: 'Activity', key: 'activity', render: function (x) { return h('div', { class: 'cell-wrap' }, h('b', null, x.activity), x.stage ? h('div', { class: 'small muted' }, x.stage) : null); } },
    { label: 'From', key: 'from', noShow: true }, { label: 'To', key: 'to', noShow: true },
    { label: 'From → To', value: function (x) { return x.from || x.to ? (x.from || '–') + ' → ' + (x.to || '–') : ''; }, noExport: true, render: function (x) { return x.from || x.to ? h('div', { class: 'cell-wrap small' }, (x.from || '–') + ' → ' + (x.to || '–'), x.courier || x.docket ? h('div', { class: 'muted' }, [x.courier, x.docket].filter(Boolean).join(' · ')) : null) : ''; } },
    { label: 'Courier', key: 'courier', noShow: true }, { label: 'Docket / LR', key: 'docket', noShow: true }, { label: 'Tracking', key: 'tracking', noShow: true },
    { label: 'Engineer', key: 'engineer', noShow: true }, { label: 'Done by', key: 'by', render: function (x) { return h('div', { class: 'small', style: 'min-width:90px' }, x.by); } },
    { label: 'Details', key: 'detail', noShow: true }, { label: 'Remarks', key: 'remarks', noShow: true },
    { label: 'Spare working', key: 'working', noShow: true }, { label: 'Current status', key: 'status', noShow: true },
    { label: 'FOC / Chargeable', key: 'billing', noShow: true }, { label: 'Dispatched to', key: 'deliverTo', noShow: true }];
  // Same columns straight to Excel (used from a request's Progress timeline tab)
  S.exportMovement = function (rows, name) {
    var cols = MOVEMENT_COLS.filter(function (c) { return !c.noExport; });
    U.exportExcel(name, { head: cols.map(function (c) { return c.label; }), rows: rows.map(function (x) { return cols.map(function (c) { var v = c.value ? c.value(x) : x[c.key]; return v === undefined || v === null ? '' : v; }); }) });
  };

  /* ---------------- Reports page ---------------- */
  var lastId = '';
  // who sees which report: r.roles if set, else the original catalogue roles (spare reports)
  var BASE_ROLES = ['HO_ADMIN', 'HO_TRCE', 'BRANCH_TRCE', 'BRANCH_TEAM', 'HELPDESK'];
  function canSee(r, u) {
    var branchRole = u.role === 'BRANCH_TRCE' || u.role === 'BRANCH_TEAM';
    if ((r.roles || BASE_ROLES).indexOf(u.role) < 0) return false;
    return !(branchRole && !r.roles && ['branch', 'ho', 'usage-branch', 'grn', 'scrap-monthly', 'scrap-cost'].indexOf(r.id) >= 0);
  }
  S.views.reports = function (el, p) {
    var u = S.session.user, branchRole = u.role === 'BRANCH_TRCE' || u.role === 'BRANCH_TEAM', holder = u.role === 'TRCE_ENGINEER' || u.role === 'BRANCH_TRCE';
    var today = S.todayStr(), d30 = new Date(S.clock.now() - 30 * 86400000).toISOString().slice(0, 10);
    var f = { from: d30, to: today, branch: branchRole ? u.branch : '', engineer: '', component: '', spare: '', rstatus: '', hotrce: '' };
    var list = REPORTS.filter(function (r) { return canSee(r, u); });
    list = list.filter(function (r) { return !r.last; }).concat(list.filter(function (r) { return r.last; }));   // 1.3.6: TRCE PERFORMANCE MONITORING at the end
    var cur = list.filter(function (r) { return r.id === (p.id || lastId || M.DEFAULT_REPORT); })[0] || list.filter(function (r) { return p.group && r.group === p.group; })[0] || list[0];
    el.appendChild(S.pageHead(p.group === 'Components' ? 'Component reports' : 'Reports', p.group === 'Components' ? 'Stock, transfer, receipt and consumption reports for components.' + (holder ? ' You see your own records.' : '') : 'Inventory, usage, faulty-return, repair, scrap, dispatch and component reports' + (u.role === 'HO_ADMIN' || u.role === 'HO_TRCE' ? ', TRCE PERFORMANCE MONITORING and HO TRCE PERFORMANCE MONITORING' : '') + '. Every report downloads to Excel, CSV or PDF.'));
    var picker = h('select', { class: 'input', id: 'rep-pick', 'aria-label': 'Report' });
    var groups = {};
    list.forEach(function (r) {
      if (!groups[r.group]) { groups[r.group] = h('optgroup', { label: r.group }); picker.appendChild(groups[r.group]); }
      groups[r.group].appendChild(h('option', { value: r.id, selected: r.id === cur.id }, r.name));
    });
    var from = h('input', { class: 'input', type: 'date', id: 'rep-from', value: f.from, 'aria-label': 'From date' });
    var to = h('input', { class: 'input', type: 'date', id: 'rep-to', value: f.to, 'aria-label': 'To date' });
    var br = h('select', { class: 'input', id: 'rep-branch', 'aria-label': 'Branch', disabled: branchRole && !holder }, h('option', { value: '' }, 'All branches'), S.state().branches.map(function (b) { return h('option', { value: b.code, selected: f.branch === b.code }, b.code + ' · ' + b.name); }));
    if (holder) { f.branch = ''; br.value = ''; }
    var sel = function (id, label, opts) { return h('select', { class: 'input', id: id, 'aria-label': label }, h('option', { value: '' }, label), opts.map(function (o) { return h('option', { value: o[0] }, o[1]); })); };
    var engSel = sel('rep-eng', 'All engineers', S.users.filter(function (x) { return (x.role === 'TRCE_ENGINEER' || x.role === 'BRANCH_TRCE') && x.active !== false; }).map(function (x) { return [x.userId, x.name + ' · ' + (x.role === 'TRCE_ENGINEER' ? S.locCode(S.hoLocOf(x)) : x.branch)]; }));
    var compSel = sel('rep-comp', 'All components', (S.state().componentMaster || []).map(function (c) { return [c.code, c.name + ' · ' + c.code]; }));
    var spSeen = {}; (S.state().componentConsumption || []).forEach(function (c) { if (c.spare) spSeen[c.spare] = c.spareDesc; });
    var spSel = sel('rep-spare', 'All spares / UPS', Object.keys(spSeen).map(function (k) { return [k, spSeen[k]]; }));
    var stSel = sel('rep-rstatus', 'All repair statuses', Object.keys(S.FLT_STATUS).map(function (k) { return [S.FLT_STATUS[k].label, S.FLT_STATUS[k].label]; }).concat(S.JOB_STATUS ? Object.keys(S.JOB_STATUS).map(function (k) { return [S.JOB_STATUS[k].label, 'UPS job – ' + S.JOB_STATUS[k].label]; }) : []));
    // 1.3.6: month picker (TRCE KPIs) – the month so far for the current month
    var months = []; (function () { var d = S.clock.now(); for (var i = 0; i < 13; i++) { var x = new Date(d.getFullYear(), d.getMonth() - i, 1); months.push([x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2), U.MON[x.getMonth()] + ' ' + x.getFullYear() + (i === 0 ? ' (month to date)' : '')]); } })();
    f.month = months[0][0];
    var monSel = h('select', { class: 'input', id: 'rep-month', 'aria-label': 'Month' }, months.map(function (o) { return h('option', { value: o[0] }, o[1]); }));
    monSel.addEventListener('change', function () { f.month = monSel.value; draw(); });
    var monthRange = function (m) { var y = +m.slice(0, 4), mo = +m.slice(5, 7), last = new Date(y, mo, 0).getDate(), to = m + '-' + ('0' + last).slice(-2); return { from: m + '-01', to: to < today ? to : today }; };
    // 1.3.9: HO TRCE person (Head of TRCE scorecard) – HO Admin / Head of TRCE: all branches or one HO TRCE; other HO TRCE: own scope only
    var hoAll = !M.headAll || M.headAll(u), hoPpl = M.headPeople ? M.headPeople(u) : [];
    var hoSel = h('select', { class: 'input', id: 'rep-hotrce', 'aria-label': 'HO TRCE', disabled: !hoAll }, (hoAll ? [h('option', { value: '' }, 'All branches (Head of TRCE)')] : []).concat(hoPpl.map(function (x) { return h('option', { value: x.userId }, x.name + ' · ' + (M.headScopeTxt ? M.headScopeTxt(x) : x.userId)); })));
    f.hotrce = hoAll ? '' : u.userId;
    var extra = { engineer: engSel, component: compSel, spare: spSel, rstatus: stSel, hotrce: hoSel };
    Object.keys(extra).forEach(function (k) { extra[k].addEventListener('change', function () { f[k] = extra[k].value; draw(); }); });
    if (holder) engSel.disabled = true;
    var bar = h('div', { class: 'filters' }, picker, monSel, h('span', { class: 'rf-date muted small' }, 'From'), from, h('span', { class: 'rf-date muted small' }, 'to'), to, br, engSel, hoSel, compSel, spSel, stSel);
    var out = h('div', { class: 'stack' });
    el.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-b' }, bar)));
    el.appendChild(h('div', { style: 'height:16px' }));
    el.appendChild(out);
    function draw() {
      lastId = cur.id;
      var hasDate = cur.filters.indexOf('date') >= 0, hasBr = cur.filters.indexOf('branch') >= 0, hasMon = cur.filters.indexOf('month') >= 0;
      [from, to].concat(Array.prototype.slice.call(bar.querySelectorAll('.rf-date'))).forEach(function (x) { x.hidden = !hasDate; });
      br.hidden = !hasBr; monSel.hidden = !hasMon;
      var mr = hasMon ? monthRange(f.month) : null;
      var ff = { from: hasDate ? f.from : mr ? mr.from : '', to: hasDate ? f.to : mr ? mr.to : '', branch: hasBr ? f.branch : '' };
      Object.keys(extra).forEach(function (k) { var on = cur.filters.indexOf(k) >= 0; extra[k].hidden = !on; ff[k] = on ? f[k] : ''; });
      var res = cur.build(ff);
      U.clear(out);
      if (res.chart) out.appendChild(h('div', { class: 'panel' }, h('div', { class: 'panel-b' }, res.chart())));
      var title = cur.name + (hasDate ? ' · ' + U.dt(f.from) + ' – ' + U.dt(f.to) : '') + (mr ? ' · ' + f.month : '') + (hasBr && f.branch ? ' · ' + f.branch : '') + (ff.engineer ? ' · ' + ff.engineer : '') + (ff.hotrce ? ' · ' + ff.hotrce : '');
      out.appendChild(h('div', { class: 'panel' }, U.grid({ tableClass: res.tableClass, title: cur.name, sub: res.note || (hasDate ? U.dt(f.from) + ' – ' + U.dt(f.to) : mr ? U.dt(mr.from) + ' – ' + U.dt(mr.to) : ''), rows: res.rows, columns: res.columns, totals: res.totals, tools: res.tools ? res.tools() : null, onRow: res.onRow, placeholder: res.placeholder, rowClass: res.rowClass, exportName: title.replace(/[\/:*?"<>|]/g, '-'), pageSize: 50, emptyTitle: 'No data for these filters' })));
    }
    picker.addEventListener('change', function () { cur = list.filter(function (r) { return r.id === picker.value; })[0]; draw(); });
    from.addEventListener('change', function () { f.from = from.value; draw(); });
    to.addEventListener('change', function () { f.to = to.value; draw(); });
    br.addEventListener('change', function () { f.branch = br.value; draw(); });
    draw();
  };
})();
