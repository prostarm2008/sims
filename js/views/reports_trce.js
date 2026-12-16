/* =====================================================================
   1.3.6 Reports
   - Inventory: 6 operational reports (not in stock, TRCE repair ageing, faulty with engineers,
     approval pending, dispatch pending, low stock) – shown first under Inventory
   - TRCE PERFORMANCE MONITORING (HO Admin, HO TRCE): 8 KPIs per TRCE person, built from the audit
     trail (receipt, handover to the engineer, repair start, result, handover for dispatch)
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS, U = S.ui, h = U.h, M = S.metrics;
  var C = function () { return window.SIMS_CONFIG || {}; };
  function K() { var k = C().trceKpi || {}; return { tatDays: k.tatDays || 3, handoverDays: k.handoverDays === undefined ? 1 : k.handoverDays, weeklyOff: k.weeklyOff || [0], complexityWeights: k.complexityWeights || { Low: 1, Medium: 1.5, High: 2 } }; }
  var day = function (ts) { return ts ? S.localDay(ts) : ''; };
  function sp(code) { var s = S.spare(code); return s ? s.desc : code; }
  function branchOk(b, f) { return !f.branch || b === f.branch; }
  function pct(n, d) { return d ? Math.round(n * 1000 / d) / 10 : null; }
  function pctTxt(n, d) { var p = pct(n, d); return p === null ? '–' : p + '%'; }
  var hrs = function (ts) { return ts ? Math.max(0, (S.clock.now() - new Date(ts)) / 3600000) : 0; };
  var fmtAge = function (hh) { return hh < 48 ? Math.round(hh) + ' h' : Math.floor(hh / 24) + ' d'; };

  /* ---------------- working days: Mon–Sat (config weeklyOff) minus Holiday Master ---------------- */
  function holidaySet() { var o = {}; (S.state().holidays || []).forEach(function (x) { if (x.active !== false && x.date) o[x.date] = x.name || 'Holiday'; }); return o; }
  function dObj(d) { return new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); }
  function dStr(o) { return o.getFullYear() + '-' + ('0' + (o.getMonth() + 1)).slice(-2) + '-' + ('0' + o.getDate()).slice(-2); }
  M.holidaySet = holidaySet;
  M.isWorkDay = function (d, hol) { return K().weeklyOff.indexOf(dObj(d).getDay()) < 0 && !(hol || holidaySet())[d]; };
  // working days after day a up to and including day b (same day = 0)
  M.workDaysBetween = function (a, b, hol) {
    if (!a || !b || b <= a) return 0; hol = hol || holidaySet();
    var n = 0, x = dObj(a);
    for (var i = 0; i < 3700; i++) { x.setDate(x.getDate() + 1); var s = dStr(x); if (s > b) break; if (M.isWorkDay(s, hol)) n++; }
    return n;
  };
  M.workDaysIn = function (from, to, hol) {
    if (!from || !to || to < from) return 0; hol = hol || holidaySet();
    var n = 0, x = dObj(from);
    for (var i = 0; i < 3700; i++) { var s = dStr(x); if (s > to) break; if (M.isWorkDay(s, hol)) n++; x.setDate(x.getDate() + 1); }
    return n;
  };

  /* ---------------- repair attempts (one per unit per TRCE person) from the audit trail ----------------
     start  = Branch TRCE: faulty receipt at the branch · Central TRCE: HO TRCE hands the unit to the engineer
     stages = inward (receipt: typed received date vs day entered) · diagnosis = repair started (Start repair,
              first component booking, or Hold; none → at the result) · closure (repair result: "Repair completed on" vs day entered)
     end    = Repaired / Not repairable (send to HO, not repairable from my end, DFR returned unrepaired) / Scrap,
              or Re-assigned by HO TRCE before a result (not counted) */
  var EV = { FAULTY_RECEIPT: 1, REPAIR_HANDOVER: 1, REPAIR_START: 1, REPAIR_OK: 1, SEND_TO_HO: 1, REPAIR_BACK_TO_HO: 1, SCRAP_RECOMMEND: 1, REPAIR_FAIL: 1, DFR_RETURN: 1 };
  var END = { REPAIR_OK: 'REPAIRED', SEND_TO_HO: 'NOT_REPAIRABLE', REPAIR_BACK_TO_HO: 'NOT_REPAIRABLE', REPAIR_FAIL: 'NOT_REPAIRABLE', SCRAP_RECOMMEND: 'SCRAP' };
  M.RESULT = { REPAIRED: 'Repaired', NOT_REPAIRABLE: 'Not repairable', SCRAP: 'Scrap recommended', REASSIGNED: 'Re-assigned (not counted)', OPEN: 'On the bench' };
  var near = function (a, b) { return a && b && Math.abs(new Date(a) - new Date(b)) < 120000; };
  M.trceAttempts = function () {
    var st = S.state(), fl = {}, byF = {}, out = [], users = {};
    S.users.forEach(function (u) { users[u.userId] = u; });
    st.faulty.forEach(function (f) { fl[f.id] = f; });
    st.txns.forEach(function (t) {
      if (!EV[t.type]) return;
      var id = String(t.ref || '').split(/[\s\/·]+/).filter(function (x) { return fl[x]; })[0];
      if (id) (byF[id] = byF[id] || []).push(t);
    });
    var engByName = {}; S.users.forEach(function (u) { if (u.role === 'TRCE_ENGINEER') (engByName[u.name] = engByName[u.name] || []).push(u.userId); });
    var cons = {}; (st.componentConsumption || []).forEach(function (c) { if (c.repairType === 'FAULTY') (cons[c.repairId] = cons[c.repairId] || []).push(c); });
    var weights = K().complexityWeights;
    st.faulty.forEach(function (f) {
      var ev = (byF[f.id] || []).slice().sort(function (a, b) { return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0; });
      var open = null, hoIn = null, mine = [];
      var s0 = S.spare(f.spare) || {}, w = weights[s0.complexity] || 1;
      function mk(kind, person, loc, ts, inward) {
        var u = users[person] || {};
        return { fid: f.id, f: f, kind: kind, person: person || '', personName: u.name || '', loc: loc, start: ts, startDay: day(ts), inward: inward, diag: null, end: '', endDay: '', result: 'OPEN', doneDate: '', closure: null, handoverAt: '', dfr: f.kind === 'DFR', spare: f.spare, complexity: s0.complexity || '', weight: w };
      }
      function diagFor(a, until) {
        var cands = [];
        if (a.diag) cands.push(a.diag);
        (cons[f.id] || []).forEach(function (c) { if ((!a.person || c.engineer === a.person) && c.ts >= a.start && (!until || c.ts <= until)) cands.push({ ts: c.ts, typed: c.usedDate || c.date, rec: c.date || day(c.ts), how: 'Components booked' }); });
        (f.history || []).forEach(function (x) { if (/^Repair on hold/.test(x.action) && (!a.person || x.user === a.person) && x.ts >= a.start && (!until || x.ts <= until)) cands.push({ ts: x.ts, typed: day(x.ts), rec: day(x.ts), how: 'On hold' }); });
        cands.sort(function (x, y) { return x.ts < y.ts ? -1 : 1; });
        return cands[0] || null;
      }
      function finish(a, t, result) {
        a.end = t.ts; a.endDay = day(t.ts); a.result = result;
        if (result !== 'REASSIGNED') {
          var att = (f.repairAttempts || []).filter(function (x) { return near(x.at, t.ts); })[0];
          a.doneDate = (att && att.doneDate) || (near(f.repairCompletedAt, t.ts) && f.repairDoneDate) || a.endDay;
          a.closure = { typed: a.doneDate, rec: a.endDay };
          a.diag = diagFor(a, t.ts) || { ts: t.ts, typed: a.doneDate, rec: a.endDay, how: 'At repair result' };
        } else a.diag = diagFor(a, t.ts);
        if (!a.person) a.person = t.user;
        if (!a.personName) a.personName = (users[a.person] || {}).name || t.userName || '';
        mine.push(a); out.push(a);
      }
      ev.forEach(function (t) {
        if (t.type === 'FAULTY_RECEIPT') {
          var typed = (/recd (\d{4}-\d{2}-\d{2})/.exec(t.ref) || [])[1] || day(t.ts);
          if (S.isHO(t.to.loc)) { hoIn = { typed: typed, rec: day(t.ts) }; return; }
          if (open) finish(open, t, 'REASSIGNED');
          open = mk('BRANCH', t.user, t.to.loc, t.ts, { typed: typed, rec: day(t.ts) });
          return;
        }
        if (t.type === 'REPAIR_HANDOVER') {
          var nm = String(t.to.status || '').replace(/^With TRCE engineer /, '');
          var uid = (f.assignedToName === nm && f.assignedTo) || (engByName[nm] || [])[0] || '';
          if (open) finish(open, t, 'REASSIGNED');
          open = mk('CENTRAL', uid, t.from.loc, t.ts, hoIn || { typed: day(t.ts), rec: day(t.ts) });
          if (!open.personName) open.personName = nm;
          hoIn = null; return;
        }
        if (t.type === 'REPAIR_START') { if (open && !open.diag) open.diag = { ts: t.ts, typed: day(t.ts), rec: day(t.ts), how: 'Start repair' }; return; }
        if (END[t.type]) {
          if (!open) open = mk(S.isHO(t.from.loc) ? 'CENTRAL' : 'BRANCH', t.user, t.from.loc, f.awaitingSince && f.awaitingSince < t.ts ? f.awaitingSince : t.ts, null);
          if (open.kind === 'BRANCH' && t.user && t.user !== open.person) { open.person = t.user; open.personName = (users[t.user] || {}).name || t.userName || ''; }
          finish(open, t, END[t.type]); open = null; return;
        }
        if (t.type === 'DFR_RETURN') { var last = mine.filter(function (a) { return a.result === 'REPAIRED'; }).pop(); if (last && !last.handoverAt) last.handoverAt = t.ts; }
      });
      var onBench = f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS';
      if (!open && onBench && (S.isHO(f.location) ? f.assignedTo : true)) {   // units on the bench from before the audit trail had their receipt
        var bt = S.branch(f.location);
        open = mk(S.isHO(f.location) ? 'CENTRAL' : 'BRANCH', S.isHO(f.location) ? f.assignedTo : (bt && bt.trceAssigned) || '', f.location, (S.isHO(f.location) ? f.assignedAt : '') || f.awaitingSince || f.ts, null);
      }
      if (open && onBench) { open.diag = diagFor(open, ''); out.push(open); }
    });
    // handover for dispatch of repaired units: Central → HO TRCE (handover records), Branch → Branch Team (HANDOVER txns), first in first out
    var rep = out.filter(function (a) { return a.result === 'REPAIRED' && !a.dfr; }).sort(function (a, b) { return a.end < b.end ? -1 : 1; });
    function fifo(list, hand) { hand.sort(function (a, b) { return a.ts < b.ts ? -1 : 1; }); hand.forEach(function (x) { var q = x.qty || 1; list.forEach(function (a) { if (q > 0 && !a.handoverAt && a.end <= x.ts) { a.handoverAt = x.ts; q--; } }); }); }
    var g = {};
    rep.forEach(function (a) { var k = a.kind + '|' + (a.kind === 'CENTRAL' ? a.person : '') + '|' + a.loc + '|' + a.spare; (g[k] = g[k] || []).push(a); });
    Object.keys(g).forEach(function (k) {
      var p = k.split('|'), list = g[k];
      var hand = p[0] === 'CENTRAL' ? (st.handovers || []).filter(function (x) { return x.by === p[1] && x.loc === p[2] && x.spare === p[3]; }).map(function (x) { return { ts: x.ts, qty: x.qty }; })
        : st.txns.filter(function (t) { return t.type === 'HANDOVER' && t.from.loc === p[2] && t.spare === p[3] && /^Branch TRCE → Branch Team/.test(t.ref); }).map(function (t) { return { ts: t.ts, qty: t.qty }; });
      fifo(list, hand);
    });
    return out;
  };

  /* ---------------- the 8 KPIs for a period (and a person) ---------------- */
  M.trceKpis = function (f, attempts) {
    var k = K(), today = S.todayStr(), from = f.from, to = f.to || today, asOf = to < today ? to : today, hol = holidaySet();
    var vis = S.visibleLocs(), st = S.state();
    var inScope = function (loc) { return !f.locs || M.inHoScope(loc, f.locs); };
    var A = (attempts || M.trceAttempts()).filter(function (a) { return (!f.person || a.person === f.person) && (vis.indexOf(a.loc) >= 0 || !a.loc) && inScope(a.loc); });
    var inP = function (d) { return d && d >= from && d <= to; };
    var counted = function (a) { return a.result !== 'REASSIGNED'; };
    // 1 TAT: units handed over in the period; units still open and not yet past the TAT are not due yet
    var c1 = A.filter(function (a) { return counted(a) && inP(a.startDay); });
    c1.forEach(function (a) {
      a.tatDays = M.workDaysBetween(a.startDay, a.end ? a.doneDate || a.endDay : today, hol);
      a.tatDue = !!a.end || a.tatDays > k.tatDays; a.tatMet = a.result === 'REPAIRED' && a.tatDays <= k.tatDays;
    });
    var k1n = c1.filter(function (a) { return a.tatMet; }).length, k1d = c1.filter(function (a) { return a.tatDue; }).length;
    // 2 units repaired per working day, complexity weighted
    var rep = A.filter(function (a) { return a.result === 'REPAIRED' && inP(a.doneDate || a.endDay); });
    var wsum = Math.round(rep.reduce(function (t, a) { return t + a.weight; }, 0) * 100) / 100, wd = M.workDaysIn(from, asOf, hol);
    // 3 units open beyond TAT at the end of the period
    var openAt = A.filter(function (a) { return a.startDay && a.startDay <= asOf && (!a.end || a.endDay > asOf); });
    openAt.forEach(function (a) { a.ageAtEnd = M.workDaysBetween(a.startDay, asOf, hol); });
    var beyond = openAt.filter(function (a) { return a.ageAtEnd > k.tatDays; });
    // 4 not repairable
    var k4n = c1.filter(function (a) { return a.result === 'NOT_REPAIRABLE'; }).length;
    // 5 components booked on the day of use (quantity, net of reversals)
    var cons = (st.componentConsumption || []).filter(function (c) { return (!f.person || c.engineer === f.person) && inP(c.date || day(c.ts)) && (!c.branch || vis.indexOf(c.branch) >= 0) && (!f.locs || inScope(c.branch)); });
    var net = function (c) { return Math.max(0, (c.qty || 0) - (c.reversedQty || 0)); };
    var k5d = cons.reduce(function (t, c) { return t + net(c); }, 0), k5n = cons.filter(function (c) { return (c.usedDate || c.date) === (c.date || day(c.ts)); }).reduce(function (t, c) { return t + net(c); }, 0);
    // 6 faulty spares tagged as scrap ÷ faulty spares received for repair in the period
    var scr = st.scrap.filter(function (x) { return (!f.person || x.recommendedBy === f.person) && x.status !== 'REJECTED' && inP(day(x.ts)) && vis.indexOf(x.loc || S.HO) >= 0 && inScope(x.loc || S.HO); });
    // 7 job-card stages entered on the same day
    var stages = [];
    c1.forEach(function (a) { [['Inward', a.inward], ['Diagnosis', a.diag], ['Closure', a.closure]].forEach(function (s) { if (s[1]) stages.push({ a: a, stage: s[0], typed: s[1].typed, rec: s[1].rec, how: s[1].how || '', same: s[1].typed === s[1].rec }); }); });
    // 8 repaired units handed over for dispatch within 1 working day of the repair
    rep.forEach(function (a) {
      var dd = a.doneDate || a.endDay;
      a.hoDays = a.handoverAt ? M.workDaysBetween(dd, day(a.handoverAt), hol) : M.workDaysBetween(dd, today, hol);
      a.hoDue = !!a.handoverAt || a.hoDays > k.handoverDays; a.hoMet = !!a.handoverAt && a.hoDays <= k.handoverDays;
    });
    var k8n = rep.filter(function (a) { return a.hoMet; }).length, k8d = rep.filter(function (a) { return a.hoDue; }).length;
    var T = k.tatDays, HD = k.handoverDays;
    var kp = [
      { id: 'tat', kra: 'Repair Turnaround', kpi: 'Repairs completed within TAT (' + T + ' days)', how: 'Units repaired within ' + T + ' days of handover ÷ total units handed over', n: k1n, d: k1d, pct: true, better: 'high' },
      { id: 'perday', kra: 'Repair Turnaround', kpi: 'Units repaired per working day (complexity-weighted)', how: 'Total units repaired, weighted by repair complexity ÷ working days present', n: wsum, d: wd, ratio: true, better: 'high', extra: rep.length + ' unit(s) repaired' },
      { id: 'beyond', kra: 'Repair Turnaround', kpi: 'Units pending beyond TAT at month end', how: 'Units open beyond ' + T + ' days at month end ÷ total units open at month end', n: beyond.length, d: openAt.length, pct: true, better: 'low', extra: 'as on ' + asOf },
      { id: 'notrep', kra: 'Repair Quality', kpi: 'Units not repairable', how: 'Units taken for repair but could not be repaired ÷ total units handed over', n: k4n, d: c1.length, pct: true, better: 'low' },
      { id: 'samecomp', kra: 'Parts & Cost', kpi: 'Components booked in system on the same day', how: 'Components booked against repaired units on the day of use ÷ total components used', n: k5n, d: k5d, pct: true, better: 'high' },
      { id: 'scrap', kra: 'Parts & Cost', kpi: 'Faulty spares scrapped', how: 'Faulty spares tagged and handed over as scrap ÷ total faulty spares received for repair', n: scr.length, d: c1.length, pct: true, better: 'low' },
      { id: 'jobcard', kra: 'Job-card Discipline', kpi: 'Job cards updated on the same day', how: 'Job-card stages (inward, diagnosis, closure) updated on the same day ÷ total stages', n: stages.filter(function (s) { return s.same; }).length, d: stages.length, pct: true, better: 'high' },
      { id: 'handover', kra: 'Job-card Discipline', kpi: 'Repaired units handed over for dispatch within ' + HD + ' working day' + (HD === 1 ? '' : 's'), how: 'Repaired units handed over for dispatch within ' + HD + ' working day' + (HD === 1 ? '' : 's') + ' of repair ÷ total units repaired', n: k8n, d: k8d, pct: true, better: 'high' }];
    kp.forEach(function (x) { x.units = rep.length; x.asOf = asOf; x.tat = T; x.hd = HD; });
    kp.forEach(function (x) { x.value = x.ratio ? (x.d ? Math.round(x.n * 100 / x.d) / 100 : null) : pct(x.n, x.d); x.txt = x.value === null ? '–' : x.ratio ? x.value.toFixed(2) : x.value + '%'; });
    return { kpis: kp, attempts: A, cohort: c1, repaired: rep, openAt: openAt, cons: cons, scrap: scr, stages: stages, workDays: wd, from: from, to: to, asOf: asOf, hol: hol };
  };

  /* ---------------- 1.3.7 scorecard – the calculation of TRCE_Technician.xlsx ---------------- */
  var SOURCE = { tat: 'SIMS – repair job cards (handover → result)', perday: 'SIMS – repair job cards + Holiday Master (Mon–Sat)', beyond: 'SIMS – repair job cards (open units)', notrep: 'SIMS – repair job cards / repair results',
    samecomp: 'SIMS – component consumption (date used vs booked)', scrap: 'SIMS – scrap register / repair job cards', jobcard: 'SIMS – repair job cards (inward, diagnosis, closure)', handover: 'SIMS – repaired handover / direct-repair return' };
  function SC(which) { var k = C().trceKpi || {}; return { kpis: (which === 'head' ? k.headScorecard : k.scorecard) || {}, bands: k.ratingBands || [[0.95, 'Outstanding'], [0.85, 'Exceeds expectations'], [0.70, 'Meets expectations'], [0.55, 'Needs improvement']], below: k.ratingBelow || 'Unsatisfactory', cap: k.incidentCap === undefined ? 0.69 : k.incidentCap }; }
  // =IF(E="Higher",IF(I>=H,1,IF(I>=G,0.75+0.25*(I-G)/(H-G),IF(I>=F,0.5+0.25*(I-F)/(G-F),0))),IF(I<=H,1,IF(I<=G,0.75+0.25*(G-I)/(G-H),IF(I<=F,0.5+0.25*(F-I)/(F-G),0))))
  M.kpiScore = function (a, better, F, G, H) {
    if (a === null || a === undefined || a === '') return null;
    if (better === 'Higher') return a >= H ? 1 : a >= G ? 0.75 + 0.25 * (a - G) / (H - G) : a >= F ? 0.5 + 0.25 * (a - F) / (G - F) : 0;
    return a <= H ? 1 : a <= G ? 0.75 + 0.25 * (G - a) / (G - H) : a <= F ? 0.5 + 0.25 * (F - a) / (F - G) : 0;
  };
  // "How it is measured" with the real numbers, e.g. "14 units repaired within 3 days of handover ÷ 17 total units handed over = 82.4%"
  M.kpiCalc = function (x, a, active) {
    var n = x.n, d = x.d, T = x.tat || K().tatDays, HD = x.hd === undefined ? K().handoverDays : x.hd, wd = HD + ' working day' + (HD === 1 ? '' : 's');
    var u = function (k, one, many) { return k + ' ' + (k === 1 ? one : many); };
    var res = a === null || a === undefined ? '' : ' = ' + (x.ratio ? a.toFixed(2) : x.count ? String(a) : (Math.round(a * 1000) / 10).toFixed(1) + '%' + (x.id === 'cost' ? ' of standard' : ''));
    if (x.calcFn) return x.calcFn(res, active, a);
    if (!active) return 'No repair activity in this period – not measured';
    switch (x.id) {
      case 'tat': return d ? u(n, 'unit', 'units') + ' repaired within ' + T + ' days of handover ÷ ' + u(d, 'total unit', 'total units') + ' handed over' + res : 'No units handed over (and due) in this period – not measured';
      case 'perday': return d ? U.n(n) + ' weighted unit(s) (' + u(x.units, 'unit', 'units') + ' repaired, weighted by repair complexity) ÷ ' + u(d, 'working day', 'working days') + ' present' + res : 'No working days in this period – not measured';
      case 'beyond': return d ? u(n, 'unit', 'units') + ' open beyond ' + T + ' days at month end ÷ ' + u(d, 'total unit', 'total units') + ' open at month end (as on ' + U.dt(x.asOf) + ')' + res : 'No units open at month end (as on ' + U.dt(x.asOf) + ') – nothing pending beyond TAT' + res;
      case 'notrep': return d ? u(n, 'unit', 'units') + ' taken for repair but could not be repaired ÷ ' + u(d, 'total unit', 'total units') + ' handed over' + res : 'No units handed over in this period – not measured';
      case 'samecomp': return d ? u(n, 'component', 'components') + ' booked against repaired units on the day of use ÷ ' + u(d, 'total component', 'total components') + ' used' + res : 'No components used in this period – not measured';
      case 'scrap': return d ? u(n, 'faulty spare', 'faulty spares') + ' tagged and handed over as scrap ÷ ' + u(d, 'total faulty spare', 'total faulty spares') + ' received for repair' + res : 'No faulty spares received for repair in this period – not measured';
      case 'jobcard': return d ? u(n, 'job-card stage', 'job-card stages') + ' (inward, diagnosis, closure) updated on the same day ÷ ' + u(d, 'total stage', 'total stages') + res : 'No job-card stages in this period – not measured';
      case 'handover': return d ? u(n, 'repaired unit', 'repaired units') + ' handed over for dispatch within ' + wd + ' of repair ÷ ' + u(d, 'total unit', 'total units') + ' repaired' + res : 'No repaired units (due for handover) in this period – not measured';
    }
    return x.how;
  };
  /* ---------------- 1.3.9 HO TRCE (Head of TRCE) KPIs – Head_of_TRCE.xlsx ---------------- */
  var normSerial = function (v) { v = String(v || '').toUpperCase().replace(/\s+/g, ''); return /^(|NA|N\/A|NIL|NONE|NOTRECORDED|NOTAVAILABLE|-|0+)$/.test(v) || v.length < 2 ? '' : v; };
  // KPI inputs for the month and scope: ALL rows for the whole company (else the sum of the HO locations), HO location rows for a part
  M.kpiInput = function (kpi, month, locs) {
    var rows = (S.state().kpiInputs || []).filter(function (x) { return x.kpi === kpi && x.month === month; }), all = locs.length >= S.HO_LOCS.length;
    var codes = locs.map(S.locCode), pick = all && rows.some(function (x) { return x.scope === 'ALL'; }) ? rows.filter(function (x) { return x.scope === 'ALL'; }) : rows.filter(function (x) { return codes.indexOf(x.scope) >= 0; });
    var num = function (k) { return pick.reduce(function (t, x) { return t + (x[k] === '' || x[k] === undefined || x[k] === null ? 0 : Number(x[k]) || 0); }, 0); };
    var hasN = pick.some(function (x) { return x.numerator !== '' && x.numerator !== undefined && x.numerator !== null; }), hasD = pick.some(function (x) { return x.denominator !== '' && x.denominator !== undefined && x.denominator !== null; });
    return { n: num('numerator'), d: num('denominator'), hasN: hasN, hasD: hasD, has: pick.length > 0, rows: pick };
  };
  function holdState(f, T) {   // on hold for parts at the end of day T – and since when
    var endT = T + 'T23:59:59', on = false, since = '';
    (f.history || []).filter(function (x) { return x.ts <= endT; }).forEach(function (x) { if (/^Repair on hold/.test(x.action)) { on = true; since = x.ts; } else if (/^Components available/.test(x.action)) { on = false; since = ''; } });
    if (!on && f.awaitingComponents && f.awaitingComponentsSince && f.awaitingComponentsSince <= endT && !(f.history || []).some(function (x) { return /^Repair on hold/.test(x.action); })) { on = true; since = f.awaitingComponentsSince; }
    return { on: on, since: since };
  }
  M.headKpis = function (f, attempts) {
    var k = K(), kc = C().trceKpi || {}, holdDays = kc.holdDays || 7, repeatDays = kc.repeatDays || 60, locs = f.locs || S.HO_LOCS.slice(), st = S.state();
    var r = M.trceKpis({ from: f.from, to: f.to, locs: locs }, attempts), month = String(f.from || '').slice(0, 7), T = k.tatDays, HD = k.handoverDays;
    var byId = {}; r.kpis.forEach(function (x) { byId[x.id] = x; });
    var allB = ', all branches', inp = function (id) { return M.kpiInput(id, month, locs); }, anyInput = false, srcIn = 'SIMS – Masters → KPI inputs (HO TRCE)';
    var noInput = function (what) { return function () { return 'Not entered for ' + month + ' – Masters → KPI inputs (' + what + ') – not measured'; }; };
    // plan: units repaired (SIMS, or the input numerator) ÷ units planned (input)
    var ip = inp('plan'); if (ip.has) anyInput = true;
    var repN = ip.hasN ? ip.n : r.repaired.length;
    // hold: units on hold for parts more than holdDays at the end of the period ÷ units open then
    var held = r.openAt.filter(function (a) { var hs = holdState(a.f, r.asOf); return hs.on && hs.since && S.daysBetween(hs.since, r.asOf + 'T23:59:59') > holdDays; });
    // repeat: units repaired in the period whose serial comes back as a faulty unit within repeatDays
    var bySerial = {}; st.faulty.forEach(function (g) { var sn = normSerial(g.oldSerial); if (sn) (bySerial[sn] = bySerial[sn] || []).push(g); });
    var back = [], repeat = r.repaired.filter(function (a) { var sn = normSerial(a.f.oldSerial); if (!sn) return false; var lim = new Date(new Date(a.end).getTime() + repeatDays * 86400000).toISOString();
      var g = (bySerial[sn] || []).filter(function (g) { var t0 = g.installedAt && g.installedAt.length > 10 ? g.installedAt : g.ts; return g.id !== a.fid && t0 > a.end && t0 <= lim; })[0];
      if (g) back.push({ a: a, g: g }); return !!g; });
    var openWin = r.repaired.filter(function (a) { return S.daysBetween(a.end, S.clock.now()) < repeatDays; }).length;
    // cost: actual repair cost (components used on the unit + other repair cost) ÷ standard repair cost (Spare Master) – units with a standard
    var costU = r.repaired.filter(function (a) { return Number((S.spare(a.spare) || {}).stdRepairCost) > 0; }), cact = 0, cstd = 0;
    var costRows = costU.map(function (a) {
      var comp = (st.componentConsumption || []).filter(function (c) { return c.repairId === a.fid; }).reduce(function (t, c) { var q = Math.max(0, c.qty - (c.reversedQty || 0)); return t + q * (c.unitCost || 0); }, 0);
      var oth = near(a.f.repairCompletedAt, a.end) ? Number(a.f.repairCost) || 0 : 0, sd = Number(S.spare(a.spare).stdRepairCost);
      cact += comp + oth; cstd += sd; return { a: a, comp: Math.round(comp * 100) / 100, other: oth, std: sd };
    });
    cact = Math.round(cact * 100) / 100; cstd = Math.round(cstd * 100) / 100;
    // stock variance: KPI input if entered, else the SIMS stock counts of the period in the scope (value of |physical – book| ÷ book value)
    var iv = inp('stockvar'), recs = st.recons.filter(function (x) { var d0 = day(x.ts); return d0 >= f.from && d0 <= r.to && M.inHoScope(x.loc, locs); }), vdif = 0, vbook = 0;
    recs.forEach(function (x) { (x.lines || []).forEach(function (l) { var pr = (S.spare(l.spare) || {}).unitPrice || 0; vdif += Math.abs(l.variance || 0) * pr; vbook += (l.system || 0) * pr; }); });
    var svIn = iv.hasN && iv.hasD; if (iv.has) anyInput = true;
    var irc = inp('rca'), ire = inp('reco'), ies = inp('escal'); if (irc.has || ire.has || ies.has) anyInput = true;
    var u = function (n0, one, many) { return n0 + ' ' + (n0 === 1 ? one : many); }, inr = function (v) { return '₹' + Math.round(v).toLocaleString('en-IN'); };
    var head = function (x, kra, kpi, how) { return Object.assign({}, x, { kra: kra, kpi: kpi, how: how }); };
    var kp = [
      head(byId.tat, 'Repair Turnaround & Capacity', 'Repairs completed within TAT (' + T + ' days) – all branches', 'Units repaired within ' + T + ' days of handover ÷ total units handed over' + allB),
      head(byId.beyond, 'Repair Turnaround & Capacity', 'Units pending beyond TAT at month end – all branches', 'Units open beyond ' + T + ' days at month end ÷ total units open at month end' + allB),
      { id: 'plan', kra: 'Repair Turnaround & Capacity', kpi: 'Repair output vs monthly plan', how: 'Units repaired ÷ units planned for the month', n: repN, d: ip.hasD ? ip.d : 0, input: true, source: 'SIMS repairs ÷ plan from Masters → KPI inputs',
        calcFn: ip.hasD ? function (res) { return u(repN, 'unit', 'units') + ' repaired' + (ip.hasN ? ' (KPI inputs)' : '') + ' ÷ ' + u(ip.d, 'unit', 'units') + ' planned for the month' + res; } : noInput('Repair output vs monthly plan: units planned') },
      { id: 'hold', kra: 'Repair Turnaround & Capacity', kpi: 'Units waiting for spare parts beyond ' + holdDays + ' days', how: 'Units on hold for parts for more than ' + holdDays + ' days ÷ total units open', n: held.length, d: r.openAt.length, source: 'SIMS – repair bench “Hold – awaiting components”', list: held,
        calcFn: function (res, active) { return !active ? 'No repair activity in this period – not measured' : r.openAt.length ? u(held.length, 'unit', 'units') + ' on hold for parts for more than ' + holdDays + ' days ÷ ' + u(r.openAt.length, 'total unit', 'total units') + ' open (as on ' + U.dt(r.asOf) + ')' + res : 'No units open (as on ' + U.dt(r.asOf) + ') – nothing waiting for parts' + res; } },
      head(byId.notrep, 'Repair Quality & Reliability', 'Units not repairable – all branches', 'Units taken for repair but could not be repaired ÷ total units handed over' + allB),
      { id: 'repeat', kra: 'Repair Quality & Reliability', kpi: 'Repeat failures within ' + repeatDays + ' days', how: 'Repaired units returned with the same fault within ' + repeatDays + ' days ÷ total units repaired', n: repeat.length, d: r.repaired.length, source: 'SIMS – same serial back as faulty after the repair', list: repeat, pairs: back,
        calcFn: function (res, active) { return !active || !r.repaired.length ? 'No units repaired in this period – not measured' : u(repeat.length, 'repaired unit', 'repaired units') + ' returned (same serial number) within ' + repeatDays + ' days ÷ ' + u(r.repaired.length, 'total unit', 'total units') + ' repaired' + res + (openWin ? ' · ' + openWin + ' still inside the ' + repeatDays + '-day window' : ''); } },
      { id: 'rca', kra: 'Repair Quality & Reliability', kpi: 'Root-cause actions closed on top failures', how: 'Root-cause actions closed within 48 hrs and shared with Quality / R&D ÷ total actions raised', n: irc.n, d: irc.hasD ? irc.d : 0, input: true, source: srcIn,
        calcFn: irc.hasD ? function (res) { return u(irc.n, 'root-cause action', 'root-cause actions') + ' closed within 48 hrs and shared with Quality / R&D ÷ ' + u(irc.d, 'total action', 'total actions') + ' raised (KPI inputs)' + res; } : noInput('Root-cause actions') },
      { id: 'cost', kra: 'Cost & Parts Control', kpi: 'Repair cost per unit vs standard', how: 'Average repair cost per unit (branch-wise summary) ÷ standard repair cost', n: cact, d: cstd, source: 'SIMS – components used on the unit + other repair cost; standard from the Spare Master', list: costU, costRows: costRows,
        calcFn: function (res, active) { return !costU.length ? 'No repaired units with a “Standard repair cost ₹” in the Spare Master – not measured' : 'Average repair cost ' + inr(cact / costU.length) + ' per unit (' + u(costU.length, 'unit', 'units') + ', ' + inr(cact) + ') ÷ standard ' + inr(cstd / costU.length) + ' per unit (' + inr(cstd) + ')' + res; } },
      head(byId.scrap, 'Cost & Parts Control', 'Faulty spares scrapped – all branches', 'Faulty spares tagged and handed over as scrap ÷ total faulty spares received for repair' + allB),
      head(byId.samecomp, 'Cost & Parts Control', 'Components booked in system on the same day – all branches', 'Components booked against repaired units on the day of use ÷ total components used' + allB),
      { id: 'stockvar', kra: 'Cost & Parts Control', kpi: 'Repair-store stock variance (physical vs Tally / SAP)', how: 'Value difference between physical stock and Tally / SAP ÷ book stock value at reco', n: svIn ? iv.n : Math.round(vdif), d: svIn ? iv.d : Math.round(vbook), input: svIn, source: svIn ? srcIn : 'SIMS – stock counts (physical vs book)',
        calcFn: function (res) { return svIn ? inr(iv.n) + ' value difference between physical stock and Tally / SAP ÷ ' + inr(iv.d) + ' book stock value at reco (KPI inputs)' + res : recs.length ? inr(vdif) + ' value difference between physical stock and the book ÷ ' + inr(vbook) + ' book stock value at reco (' + u(recs.length, 'SIMS stock count', 'SIMS stock counts') + ')' + res : 'No stock count in this period (Stock count, or Masters → KPI inputs) – not measured'; } },
      { id: 'reco', kra: 'Cost & Parts Control', kpi: 'Weekly faulty spare, scrap & buyback reco closed', how: 'Branch-weeks with reco completed ÷ total branch-weeks', n: ire.n, d: ire.hasD ? ire.d : 0, input: true, source: srcIn,
        calcFn: ire.hasD ? function (res) { return u(ire.n, 'branch-week', 'branch-weeks') + ' with reco completed ÷ ' + u(ire.d, 'total branch-week', 'total branch-weeks') + ' (KPI inputs)' + res; } : noInput('Weekly reco') },
      head(byId.jobcard, 'Job-card & Dispatch Discipline', 'Job cards updated on the same day – all branches', 'Job-card stages updated on the same day ÷ total stages' + allB),
      head(byId.handover, 'Job-card & Dispatch Discipline', 'Repaired units handed over for dispatch within ' + HD + ' working day' + (HD === 1 ? '' : 's') + ' – all branches', 'Repaired units handed over for dispatch within ' + HD + ' working day' + (HD === 1 ? '' : 's') + ' of repair ÷ total units repaired' + allB),
      { id: 'escal', kra: 'Field & Customer Support', kpi: 'Customer escalations due to repair quality', how: 'Number of customer escalations traced to a repair defect or delay', n: ies.n, d: '', count: true, has: ies.hasN, source: srcIn,
        calcFn: ies.hasN ? function () { return u(ies.n, 'customer escalation', 'customer escalations') + ' traced to a repair defect or delay (KPI inputs) = ' + ies.n; } : noInput('Customer escalations') }];
    kp.forEach(function (x) { x.value = x.count ? (x.has ? x.n : null) : x.ratio ? (x.d ? Math.round(x.n * 100 / x.d) / 100 : null) : pct(x.n, x.d); x.txt = x.value === null ? '–' : x.count ? String(x.value) : x.value + '%'; x.units = r.repaired.length; x.asOf = r.asOf; x.tat = T; x.hd = HD; });
    return Object.assign({}, r, { kpis: kp, inputs: anyInput, locs: locs, month: month, held: held, back: back, costRows: costRows, recs: recs, holdDays: holdDays, repeatDays: repeatDays });
  };
  M.headScopeOf = function (u) { return !u ? S.HO_LOCS.slice() : S.hoLocsOf(u); };
  M.headPeople = function (me) {   // HO TRCE persons the viewer may see: HO Admin all; HO TRCE Head all HO TRCE; HO TRCE self
    var all = S.users.filter(function (u) { return u.role === 'HO_TRCE' && u.active !== false; });
    if (!me || me.role === 'HO_ADMIN') return all;
    if (S.isTrceHead(me)) return all;
    return all.filter(function (u) { return u.userId === me.userId; });
  };
  M.rating = function (overall, incident) {
    var sc = SC(); if (overall === null || overall === undefined || overall === '') return 'Enter actuals';
    var v = Math.min(overall, incident ? sc.cap : 1);
    for (var i = 0; i < sc.bands.length; i++) if (v >= sc.bands[i][0]) return sc.bands[i][1];
    return sc.below;
  };
  // actual per KPI (fraction for %, number for units); a KPI without data has no actual and is left out of the overall score, as in the sheet
  M.trceScore = function (r, incident, which) {
    var sc = SC(which), had = r.cohort.length + r.repaired.length > 0, active = had || r.openAt.length > 0 || r.cons.length > 0 || r.scrap.length > 0 || !!r.inputs;   // no repair activity in the period = not measured
    var rows = r.kpis.map(function (x) {
      var c = sc.kpis[x.id] || {}, a = null;
      if (x.count) a = x.has ? x.n : null;                                  // a number (customer escalations) from KPI inputs
      else if (x.input) a = x.d ? Math.round(x.n * 10000 / x.d) / 10000 : null;   // KPI inputs – no SIMS activity needed
      else if (!active) a = null;
      else if (x.ratio) a = x.d ? Math.round(x.n * 100 / x.d) / 100 : null;
      else if (x.d) a = Math.round(x.n * 10000 / x.d) / 10000;
      else if ((x.id === 'beyond' || x.id === 'hold') && had) a = 0;   // nothing open at month end = 0 % pending / waiting
      var k = M.kpiScore(a, c.better, c.threshold, c.achievable, c.target), w = c.weight || 0;
      return Object.assign({}, x, { unit: c.unit || (x.ratio ? 'Units' : '%'), weight: w, better: c.better || '', threshold: c.threshold, achievable: c.achievable, target: c.target, actual: a, score: k, weighted: k === null ? null : k * w, frequency: c.frequency || 'Monthly', source: x.source || SOURCE[x.id] || 'SIMS', calc: M.kpiCalc(x, a, active) });
    });
    var used = rows.filter(function (x) { return x.actual !== null; }), wsum = used.reduce(function (t, x) { return t + x.weight; }, 0);
    var overall = used.length && wsum ? used.reduce(function (t, x) { return t + x.weighted; }, 0) / wsum : null;
    var kra = []; rows.forEach(function (x) { var g = kra.filter(function (k) { return k.kra === x.kra; })[0]; if (!g) kra.push(g = { kra: x.kra, weight: 0, weighted: 0, used: 0 }); g.weight += x.weight; if (x.actual !== null) { g.weighted += x.weighted; g.used += x.weight; } });
    kra.forEach(function (g) { g.score = g.used ? g.weighted / g.used : null; });
    return { rows: rows, overall: overall, rating: M.rating(overall, incident), totalWeight: Math.round(rows.reduce(function (t, x) { return t + x.weight; }, 0) * 10000) / 10000, kra: kra };
  };
  var P0 = function (v) { return v === null || v === undefined ? '' : Math.round(v * 100) + '%'; };
  var P1 = function (v) { return v === null || v === undefined ? '' : (Math.round(v * 1000) / 10).toFixed(1) + '%'; };
  var fine = function (x) { return [x.threshold, x.achievable, x.target].some(function (v) { return Math.abs(v * 100 - Math.round(v * 100)) > 1e-9; }); };   // 1.5% → 0.0%
  var lvl = function (x, v) { return v === undefined || v === null ? '' : /^%/.test(x.unit) ? (fine(x) ? P1(v) : P0(v)) : String(v); };
  var act = function (x) { return x.actual === null ? '' : /^%/.test(x.unit) ? P1(x.actual) : x.unit === 'Count' ? String(x.actual) : x.actual.toFixed(2); };
  var rateTone = function (t) { return /Outstanding|Exceeds/.test(t) ? 'ok' : /Meets/.test(t) ? 'info' : /Needs/.test(t) ? 'warn' : /Unsatisfactory/.test(t) ? 'crit' : 'mute'; };

  /* Excel in the layout of TRCE_Technician.xlsx – one sheet per TRCE person, the sheet's own formulas (KPI score, weighted, overall, rating) */
  // one scorecard sheet in the layout of the KPI workbooks (rows 1–4 header, row 5 heads, one row per KPI, KRA roll-up) – the sheet's own formulas
  function scoreSheet(wb, nm, o) {
    var sc = o.sc, N = sc.rows.length, L = 5 + N, R = function (c) { return c + '6:' + c + L; }, sw = SC(o.which);
    var rate = function (i) { return 'MIN(B3,IF(B4="Yes",' + sw.cap + ',1))>=' + sw.bands[i][0] + ',"' + sw.bands[i][1] + '"'; };
    var rows = [
      [{ v: 'Role', s: 'ab' }, { v: o.role, s: 'a' }, { v: 'Review period', s: 'ab' }, { v: o.period.label, s: 'ai' }],
      [{ v: 'Name & Emp code', s: 'ab' }, { v: o.who, s: 'ai' }, { v: 'Total weight', s: 'ab' }, { f: 'SUM(' + R('D') + ')', s: 'bpct0' }, { f: 'IF(ROUND(D2,4)=1,"OK","Weights must total 100%")', s: 'a' }],
      [{ v: 'Overall score', s: 'ab' }, { f: 'IF(COUNT(' + R('I') + ')=0,"",SUM(' + R('K') + ')/SUMPRODUCT((' + R('I') + '<>"")*' + R('D') + '))', s: 'bpct1' }, { v: 'Rating', s: 'ab' },
        { f: 'IF(B3="","Enter actuals",IF(' + rate(0) + ',IF(' + rate(1) + ',IF(' + rate(2) + ',IF(' + rate(3) + ',"' + sw.below + '")))))', s: 'ab' }],
      [{ v: 'Serious safety / ethics incident this period?', s: 'agw' }, { v: 'No', s: 'ai' }, { v: 'Rating note', s: 'ab' }, { f: 'IF(B4="Yes","Rating capped at Needs improvement","")', s: 'a' }],
      ['KRA', 'KPI', 'Unit', 'Weight', 'Better if', 'Threshold (50%)', 'Achievable (75%)', 'Target (100%)', 'Actual', 'KPI score', 'Weighted score', 'How it is measured', 'Actual – as measured (SIMS)', 'Frequency', 'Data source', 'Numerator (SIMS)', 'Denominator (SIMS)'].map(function (t) { return { v: t, s: 'agw' }; })];
    sc.rows.forEach(function (x, i) {
      var n = 6 + i, pc = /^%/.test(x.unit), lv = pc ? (fine(x) ? 'pct1' : 'pct0') : 'int', ia = pc ? 'ipct' : x.unit === 'Count' ? 'iint' : 'in2';
      rows.push([{ v: x.kra, s: 'aw' }, { v: x.kpi, s: 'aw' }, { v: x.unit, s: 'aw' }, { v: x.weight, s: 'pct0' }, { v: x.better, s: 'aw' }, { v: x.threshold, s: lv }, { v: x.achievable, s: lv }, { v: x.target, s: lv },
        { v: x.actual === null ? '' : x.actual, s: ia },
        { f: 'IF(I' + n + '="","",IF(E' + n + '="Higher",IF(I' + n + '>=H' + n + ',1,IF(I' + n + '>=G' + n + ',0.75+0.25*(I' + n + '-G' + n + ')/(H' + n + '-G' + n + '),IF(I' + n + '>=F' + n + ',0.5+0.25*(I' + n + '-F' + n + ')/(G' + n + '-F' + n + '),0))),IF(I' + n + '<=H' + n + ',1,IF(I' + n + '<=G' + n + ',0.75+0.25*(G' + n + '-I' + n + ')/(G' + n + '-H' + n + '),IF(I' + n + '<=F' + n + ',0.5+0.25*(F' + n + '-I' + n + ')/(F' + n + '-G' + n + '),0)))))', s: 'pct1' },
        { f: 'IF(J' + n + '="","",J' + n + '*D' + n + ')', s: 'pct1' }, { v: x.how, s: 'aw' }, { v: x.calc, s: 'aw' }, { v: x.frequency, s: 'aw' }, { v: x.source, s: 'aw' }, { v: x.n, s: 'aw' }, { v: x.d, s: 'aw' }]);
    });
    var h0 = L + 3, sp = function (n) { return 'SUMPRODUCT((' + R('A') + '=A' + n + ')*(' + R('I') + '<>"")*' + R('D') + ')'; };
    rows.push([], [{ v: 'KRA roll-up', s: 'ab' }]);
    if (o.which === 'head') {   // as in Head_of_TRCE.xlsx: KRA · Weight (D) · KRA score (J) · Weighted score (K)
      rows.push([{ v: 'KRA', s: 'ag' }, null, null, { v: 'Weight', s: 'ag' }, null, null, null, null, null, { v: 'KRA score', s: 'ag' }, { v: 'Weighted score', s: 'ag' }]);
      sc.kra.forEach(function (g, i) { var n = h0 + 1 + i; rows.push([{ v: g.kra, s: 'a' }, null, null, { f: 'SUMIF(' + R('A') + ',A' + n + ',' + R('D') + ')', s: 'pct0' }, null, null, null, null, null,
        { f: 'IF(' + sp(n) + '=0,"",K' + n + '/' + sp(n) + ')', s: 'pct1' }, { f: 'IF(' + sp(n) + '=0,"",SUMIF(' + R('A') + ',A' + n + ',' + R('K') + '))', s: 'pct1' }]); });
    } else {
      rows.push([{ v: 'KRA', s: 'ag' }, { v: '', s: 'ag' }, { v: '', s: 'ag' }, { v: 'Weight', s: 'ag' }, { v: 'Weighted score', s: 'ag' }, { v: 'KRA score', s: 'ag' }]);
      sc.kra.forEach(function (g, i) { var n = h0 + 1 + i; rows.push([{ v: g.kra, s: 'a' }, null, null, { f: 'SUMIF(' + R('A') + ',A' + n + ',' + R('D') + ')', s: 'pct0' }, { f: 'SUMIF(' + R('A') + ',A' + n + ',' + R('K') + ')', s: 'pct1' }, { f: 'IF(' + sp(n) + '=0,"",E' + n + '/' + sp(n) + ')', s: 'pct1' }]); });
    }
    rows.push([], [{ v: o.note, s: 'a' }]);
    var heights = {}; for (var hh = 4; hh <= L; hh++) heights[hh] = hh <= 5 ? 28 : 30;
    wb.sheet(nm, { rows: rows, colWidths: [24, 46, 12, 8.4, 10, 12, 12.4, 12, 11, 10.4, 11.4, 55, 60, 11, 34, 12, 12], merges: ['D1:E1'], heights: heights,
      validations: [{ sqref: 'B4', values: ['No', 'Yes'] }, { sqref: R('E'), values: ['Higher', 'Lower'] }, { sqref: R('N'), values: ['Monthly', 'Quarterly'] }],
      cf: [{ sqref: 'D4', rules: [{ f: '$B$4="Yes"' }] }, { sqref: 'E2', rules: [{ f: '$E$2<>"OK"' }, { f: '$E$2="OK"', dxf: 'green' }] }, { sqref: R('J'), rules: [{ f: 'AND(J6<>"",J6<0.5)' }, { f: 'AND(J6<>"",J6>=0.75)', dxf: 'green' }] }] });
  }
  function workbook(list, name, sumHead) {   // list: [{ nm, role, who, period, sc, which, note, sum: [..] }]
    var wb = S.xlsx.book(), sum = [sumHead];
    list.forEach(function (o) { scoreSheet(wb, o.nm, o); var q = "'" + o.nm.replace(/'/g, "''") + "'"; sum.push(o.sum.concat([{ f: q + '!B3', s: 'pct1' }, { f: q + '!D3', s: 'a' }, o.nm])); });
    if (list.length > 1) wb.sheet('Summary', { rows: sum.map(function (r, i) { return i ? r : r.map(function (t) { return { v: t, s: 'agw' }; }); }), colWidths: [30, 12, 22, 22, 18, 13, 22, 30] });
    return { blob: wb.blob(), sheets: list.map(function (o) { return { u: o.u, score: o.sc }; }), save: function () { wb.save(name); } };
  }
  function namer() { var used = {}; return function (base) { var b = base.replace(/[\\\/\?\*\[\]:']/g, ' ').slice(0, 31), n = b, i = 2; while (used[n]) n = b.slice(0, 28) + ' ' + i++; used[n] = 1; return n; }; }
  var NOTE = function (period) { return 'Actuals from SIMS for ' + period.label + ' (' + period.from + ' to ' + period.to + '). Working days Mon–Sat minus the Holiday Master. Change only the amber cells; a KPI without an actual is left out of the overall score.'; };
  /* TRCE Technician layout – one sheet per TRCE person (+ All TRCE + Summary) */
  M.trceWorkbook = function (people, period, name) {
    var att = M.trceAttempts(), nmr = namer();
    var list = (people.length > 1 ? [null] : []).concat(people).map(function (u) {
      var r = M.trceKpis({ from: period.from, to: period.to, person: u ? u.userId : '' }, att), sc = M.trceScore(r);
      return { u: u, nm: nmr(u ? u.name.slice(0, 22) + ' ' + u.userId : 'All TRCE'), sc: sc, which: 'trce', period: period, note: NOTE(period),
        role: !u ? 'TRCE - Repair Technician (all TRCE)' : u.role === 'TRCE_ENGINEER' ? 'TRCE - Repair Technician (Central)' : 'TRCE - Repair Technician (Branch)',
        who: u ? u.name + ' (' + u.userId + ')' : 'All TRCE – ' + people.length + ' person(s)', sum: [u ? u.name : 'All TRCE', u ? u.userId : '', u ? personType(u) : 'Team', u ? personLoc(u) : '', period.label] };
    });
    return workbook(list, name, ['TRCE person', 'Emp code', 'TRCE type', 'Location', 'Review period', 'Overall score', 'Rating', 'Sheet']);
  };
  /* Head of TRCE layout – one sheet per HO TRCE person (+ All branches + Summary) */
  M.headRole = function (u) { return !u || S.isTrceHead(u) ? 'Head of TRCE' : 'HO TRCE – ' + M.headScopeOf(u).map(function (l) { return S.hoName(l).replace(/^HO TRCE – /, ''); }).join(' + '); };
  M.headScopeTxt = function (u) { var l = M.headScopeOf(u); return l.length >= S.HO_LOCS.length ? 'All branches' : l.map(S.locCode).join(' + ') + ' and their branches'; };
  M.headWorkbook = function (people, period, name, withAll) {
    var att = M.trceAttempts(), nmr = namer();
    var list = (withAll ? [null] : []).concat(people).map(function (u) {
      var r = M.headKpis({ from: period.from, to: period.to, locs: M.headScopeOf(u) }, att), sc = M.trceScore(r, false, 'head');
      return { u: u, nm: nmr(u ? u.name.slice(0, 22) + ' ' + u.userId : 'All branches'), sc: sc, which: 'head', period: period, note: NOTE(period) + ' Scope: ' + M.headScopeTxt(u) + '. Plan, root-cause actions, reco and escalations from Masters → KPI inputs (HO TRCE).',
        role: M.headRole(u), who: u ? u.name + ' (' + u.userId + ')' : 'All branches (company)', sum: [u ? u.name : 'All branches', u ? u.userId : '', M.headRole(u), M.headScopeTxt(u), period.label] };
    });
    return workbook(list, name, ['HO TRCE', 'Emp code', 'Role', 'Scope', 'Review period', 'Overall score', 'Rating', 'Sheet']);
  };
  function scoreTools(people, f, label, head) {
    return h('button', { class: 'btn btn-sm', id: head ? 'head-xl' : 'trce-xl', title: 'Excel in the layout of the ' + (head ? 'Head of TRCE' : 'TRCE Technician') + ' scorecard – formulas included', onclick: function () {
      var m = /^(\d{4})-(\d{2})/.exec(f.from || '') || [], lab = m[0] ? U.MON[+m[2] - 1] + ' ' + m[1] : f.from + ' – ' + f.to, per = { from: f.from, to: f.to, label: lab };
      if (head) M.headWorkbook(people, per, 'SIMS HO TRCE KPI scorecard ' + (label ? label + ' ' : '') + (m[0] || f.from), head === 'all').save();
      else M.trceWorkbook(people, per, 'SIMS TRCE KPI scorecard ' + (label ? label + ' ' : '') + (m[0] || f.from)).save();
      S.logActivity && S.logActivity('EXPORT', (head ? 'HO TRCE' : 'TRCE') + ' KPI scorecard ' + (m[0] || '')); } }, U.icon ? U.icon('download') : null, head ? 'Scorecard (Head of TRCE format)' : 'Scorecard (TRCE format)');
  }

  /* ---------------- people: Central TRCE engineers + Branch TRCE ---------------- */
  // a location belongs to the HO TRCE scope: HO locations themselves, branches through their "HO TRCE location" (blank = Mumbai)
  M.inHoScope = function (loc, locs) {
    if (!loc) return false;
    if (S.isHO(loc)) return locs.indexOf(loc) >= 0;
    var b = S.branch(loc); if (!b) return false;
    var h0 = S.normLoc(b.hoLoc || '') || S.HO; return locs.indexOf(S.isHO(h0) ? h0 : S.HO) >= 0;
  };
  M.trcePeople = function () {
    var vis = S.visibleLocs();
    return S.users.filter(function (u) {
      if (u.active === false) return false;
      if (u.role === 'TRCE_ENGINEER') return (S.hoLocsOf ? S.hoLocsOf(u) : [S.hoLocOf(u)]).some(function (l) { return vis.indexOf(l) >= 0; });
      return u.role === 'BRANCH_TRCE' && vis.indexOf(u.branch) >= 0;
    });
  };
  function personType(u) { return u && u.role === 'TRCE_ENGINEER' ? 'Central TRCE engineer' : 'Branch TRCE'; }
  function personLoc(u) { return !u ? '' : u.role === 'TRCE_ENGINEER' ? (S.hoLocsOf ? S.hoLocsOf(u) : [S.hoLocOf(u)]).map(S.locCode).join(' + ') : u.branch; }
  function tone(x) {
    if (x.value === null) return 'mute';
    if (x.ratio) return 'info';
    return x.better === 'high' ? (x.value >= 90 ? 'ok' : x.value >= 75 ? 'warn' : 'crit') : (x.value <= 5 ? 'ok' : x.value <= 15 ? 'warn' : 'crit');
  }
  function kpiCell(x) { return h('span', { title: (x.ratio ? U.n(x.n) + ' weighted unit(s) ÷ ' + x.d + ' working day(s)' : x.n + ' of ' + x.d) }, U.tone(tone(x), x.txt), h('span', { class: 'small muted' }, ' ' + (x.ratio ? x.n + ' ÷ ' + x.d : x.n + '/' + x.d))); }
  var periodNote = function (r) {
    var hl = Object.keys(r.hol).filter(function (d) { return d >= r.from && d <= r.asOf; });
    return U.dt(r.from) + ' – ' + U.dt(r.asOf) + ' · ' + r.workDays + ' working day(s) (Mon–Sat' + (hl.length ? ' minus ' + hl.length + ' holiday(s)' : '') + ') · TAT ' + K().tatDays + ' working days · handover ' + K().handoverDays + ' working day';
  };
  var onUnit = function (a) { S.open.faulty(a.fid); };

  var TRCE_G = 'TRCE PERFORMANCE MONITORING', TRCE_R = ['HO_ADMIN', 'HO_TRCE'];
  var TRCE = [
    { id: 'trce-kpi', group: TRCE_G, name: 'TRCE KPI summary – KRA, KPI and how it is measured', roles: TRCE_R, filters: ['month', 'engineer'], build: function (f) {
      var r = M.trceKpis({ from: f.from, to: f.to, person: f.engineer }), u = f.engineer ? S.users.filter(function (x) { return x.userId === f.engineer; })[0] : null, sc = M.trceScore(r);
      var who = u ? u.name + ' (' + u.userId + ') · ' + personType(u) + ', ' + personLoc(u) : 'All TRCE (' + M.trcePeople().length + ' Central TRCE engineers and Branch TRCE)';
      return { rows: sc.rows, totals: true, tableClass: 'tbl-fit tbl-kpi', tools: function () { return scoreTools(u ? [u] : M.trcePeople(), f, u ? u.userId : 'all'); },
        note: who + ' · ' + periodNote(r) + '. Scored as in the TRCE Technician scorecard: KPI score 50 / 75 / 100% at threshold / achievable / target; a KPI without data is left out of the overall score.',
        chart: function () {
          return h('div', { class: 'stack', style: 'gap:10px' },
            h('div', { class: 'kpis' }, [['Role', u ? (u.role === 'TRCE_ENGINEER' ? 'TRCE - Repair Technician (Central)' : 'TRCE - Repair Technician (Branch)') : 'TRCE - Repair Technician (all TRCE)'], ['Name & Emp code', u ? u.name + ' (' + u.userId + ')' : 'All TRCE'], ['Review period', U.dt(r.from) + ' – ' + U.dt(r.asOf)],
              ['Total weight', P0(sc.totalWeight) + (Math.round(sc.totalWeight * 10000) === 10000 ? ' · OK' : ' · weights must total 100%')], ['Overall score', sc.overall === null ? '–' : P1(sc.overall)], ['Rating', sc.rating]].map(function (k, i) {
              return h('div', { class: 'kpi t-' + (i === 5 ? rateTone(sc.rating) : i === 4 ? 'info' : '') }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, k[0]), h('span', { class: 'k-val', style: i < 4 ? 'font-size:15px' : '' }, k[1])); })),
            h('div', { class: 'small muted' }, 'KRA roll-up: ' + sc.kra.map(function (g) { return g.kra + ' ' + P0(g.weight) + (g.score === null ? '' : ' → ' + P1(g.score)); }).join(' · ') + ' · Serious safety / ethics incident: not recorded in SIMS – set it in the Excel scorecard (caps the rating at Needs improvement).'));
        },
        columns: [{ label: 'KRA', key: 'kra' }, { label: 'KPI', key: 'kpi', render: function (x) { return h('div', { class: 'cell-wrap' }, h('strong', null, x.kpi), x.extra ? h('div', { class: 'small muted' }, x.extra) : null); }, exp: function (x) { return x.kpi; } },
          { label: 'Unit', key: 'unit' }, { label: 'Weight', key: 'weight', num: true, total: true, render: function (x) { return P0(x.weight); }, exp: function (x) { return x.weight; }, fmt: P0 }, { label: 'Better if', key: 'better' },
          { label: 'Threshold (50%)', key: 'threshold', num: true, render: function (x) { return lvl(x, x.threshold); }, exp: function (x) { return x.threshold; } },
          { label: 'Achievable (75%)', key: 'achievable', num: true, render: function (x) { return lvl(x, x.achievable); }, exp: function (x) { return x.achievable; } },
          { label: 'Target (100%)', key: 'target', num: true, render: function (x) { return lvl(x, x.target); }, exp: function (x) { return x.target; } },
          { label: 'Actual', key: 'actual', num: true, render: function (x) { return h('strong', { title: x.ratio ? x.n + ' weighted ÷ ' + x.d + ' working days' : x.n + ' of ' + x.d }, act(x) || '–'); }, exp: function (x) { return x.actual === null ? '' : x.actual; } },
          { label: 'KPI score', key: 'score', num: true, render: function (x) { return x.score === null ? '' : U.tone(x.score < 0.5 ? 'crit' : x.score >= 0.75 ? 'ok' : 'warn', P1(x.score)); }, exp: function (x) { return x.score === null ? '' : Math.round(x.score * 10000) / 10000; } },
          { label: 'Weighted score', key: 'weighted', num: true, total: true, render: function (x) { return x.weighted === null ? '' : P1(x.weighted); }, exp: function (x) { return x.weighted === null ? '' : Math.round(x.weighted * 10000) / 10000; }, fmt: P1 },
          { label: 'How it is measured', key: 'how', render: function (x) { return h('div', { class: 'cell-wrap small' }, x.how); } },
          { label: 'Actual – as measured', key: 'calc', render: function (x) { return h('div', { class: 'cell-wrap small' }, h('strong', null, x.calc)); } }, { label: 'Frequency', key: 'frequency', noShow: true }, { label: 'Data source', key: 'source', noShow: true },
          { label: 'Numerator', key: 'n', num: true, noShow: true }, { label: 'Denominator', key: 'd', num: true, noShow: true }] };
    } },
    { id: 'trce-scorecard', group: TRCE_G, name: 'TRCE KPI scorecard – one row per TRCE person', roles: TRCE_R, filters: ['month'], build: function (f) {
      var att = M.trceAttempts(), base = M.trceKpis({ from: f.from, to: f.to }, att);
      var rows = M.trcePeople().map(function (u) { var r = M.trceKpis({ from: f.from, to: f.to, person: u.userId }, att), sc = M.trceScore(r), o = { u: u, id: u.userId, name: u.name, type: personType(u), loc: personLoc(u), k: r.kpis, overall: sc.overall === null ? '' : Math.round(sc.overall * 1000) / 10, rating: sc.rating }; r.kpis.forEach(function (x) { o[x.id] = x.value === null ? '' : x.value; o[x.id + '_n'] = x.n; o[x.id + '_d'] = x.d; }); return o; });
      rows.sort(function (a, b) { return a.type !== b.type ? (a.type === 'Central TRCE engineer' ? -1 : 1) : a.name < b.name ? -1 : 1; });   // Central TRCE engineers first
      var cols = [{ label: 'TRCE person', key: 'name', render: function (o) { return h('div', null, h('strong', null, o.name), h('div', { class: 'small muted' }, o.id + ' · ' + o.type + ' · ' + o.loc)); }, exp: function (o) { return o.name; } },
        { label: 'User ID', key: 'id', noShow: true }, { label: 'TRCE type', key: 'type', noShow: true }, { label: 'Location', key: 'loc', noShow: true },
        { label: 'Overall score %', key: 'overall', num: true, render: function (o) { return o.overall === '' ? '–' : h('strong', null, o.overall.toFixed(1) + '%'); } }, { label: 'Rating', key: 'rating', render: function (o) { return U.tone(rateTone(o.rating), o.rating); } }];
      base.kpis.forEach(function (x, i) {
        cols.push({ label: x.kpi + (x.ratio ? '' : ' %'), key: x.id, num: true, hcls: 'wrap-head', render: function (o) { return kpiCell(o.k[i]); } });
        cols.push({ label: x.kpi + ' – numerator', key: x.id + '_n', num: true, noShow: true }, { label: x.kpi + ' – denominator', key: x.id + '_d', num: true, noShow: true });
      });
      var bs = M.trceScore(base);
      return { rows: rows, tableClass: 'tbl-fit', tools: function () { return scoreTools(M.trcePeople(), f, 'all'); }, note: 'Team overall score ' + (bs.overall === null ? '–' : P1(bs.overall)) + ' · ' + bs.rating + ' · ' + periodNote(base) + ' · team: ' + base.kpis.map(function (x) { return x.kpi.replace(/ \(.*\)$/, '') + ' ' + x.txt; }).join(' · ') + '. Excel has numerator and denominator of each KPI.', columns: cols };
    } },
    { id: 'trce-jobcards', group: TRCE_G, name: 'Repair job cards – unit wise (handover, diagnosis, closure, dispatch)', roles: TRCE_R, filters: ['month', 'engineer'], build: function (f) {
      var r = M.trceKpis({ from: f.from, to: f.to, person: f.engineer }), k = K();
      var inP = function (d) { return d && d >= r.from && d <= r.to; };
      var list = r.attempts.filter(function (a) { return inP(a.startDay) || inP(a.endDay) || r.openAt.indexOf(a) >= 0; });
      list.sort(function (a, b) { return a.start < b.start ? 1 : -1; });
      var st = function (s) { return !s ? '' : s.typed === s.rec ? 'Same day' : 'Late (' + U.dt(s.typed) + ' entered ' + U.dt(s.rec) + ')'; };
      var rows = list.map(function (a) {
        var same = [a.inward, a.diag, a.closure].filter(Boolean), ok = same.filter(function (s) { return s.typed === s.rec; }).length;
        return { a: a, fid: a.fid, person: a.personName, pid: a.person, type: a.kind === 'CENTRAL' ? 'Central TRCE' : 'Branch TRCE', loc: S.locCode(a.loc), spare: sp(a.spare), serial: a.f.oldSerial, cx: a.complexity || '–', w: a.weight, start: a.start,
          inward: st(a.inward), diag: a.diag ? (a.diag.how + ' · ' + U.dt(a.diag.typed)) : '', diagSt: st(a.diag), result: M.RESULT[a.result] || a.result, done: a.doneDate, closure: st(a.closure),
          wd: a.tatDays !== undefined ? a.tatDays : M.workDaysBetween(a.startDay, a.end ? a.doneDate || a.endDay : S.todayStr()), tat: a.tatDays === undefined ? '' : a.tatMet ? 'Yes' : a.tatDue ? 'No' : 'Not due yet',
          hand: a.handoverAt, handOk: a.result !== 'REPAIRED' ? '' : a.hoMet ? 'Yes' : a.hoDue ? 'No' : 'Not due yet', stages: same.length ? ok + ' / ' + same.length : '' };
      });
      return { rows: rows, onRow: function (x) { onUnit(x.a); }, note: rows.length + ' repair job card(s) · ' + periodNote(r) + ' · one row per unit per TRCE person (a unit sent back as “Not repairable from my end” and re-assigned has a row for each engineer).',
        columns: [{ label: 'Faulty ID', key: 'fid', cls: 'mono' }, { label: 'TRCE person', key: 'person', render: function (x) { return h('div', null, x.person, h('div', { class: 'small muted' }, x.type + ' · ' + x.loc)); } }, { label: 'User ID', key: 'pid', noShow: true }, { label: 'TRCE type', key: 'type', noShow: true }, { label: 'Location', key: 'loc', noShow: true },
          { label: 'Spare', key: 'spare', render: function (x) { return h('div', { class: 'cell-wrap' }, x.spare, h('div', { class: 'small muted mono' }, 'S/N ' + (x.serial || '–'))); } }, { label: 'S/N', key: 'serial', noShow: true }, { label: 'Complexity', key: 'cx' }, { label: 'Weight', key: 'w', num: true, noShow: true },
          { label: 'Handed over', key: 'start', render: function (x) { return U.dtt(x.start); }, exp: function (x) { return U.dtt(x.start); } },
          { label: 'Inward entry', key: 'inward', noShow: true }, { label: 'Diagnosis (repair started)', key: 'diag', noShow: true }, { label: 'Diagnosis entry', key: 'diagSt', noShow: true },
          { label: 'Result', key: 'result' }, { label: 'Repair completed on', key: 'done', render: function (x) { return x.done ? U.dt(x.done) : ''; } }, { label: 'Closure entry', key: 'closure', noShow: true },
          { label: 'Working days', key: 'wd', num: true }, { label: 'Within ' + k.tatDays + ' days', key: 'tat', render: function (x) { return x.tat ? U.tone(x.tat === 'Yes' ? 'ok' : x.tat === 'No' ? 'crit' : 'mute', x.tat) : ''; } },
          { label: 'Handed over for dispatch', key: 'hand', render: function (x) { return x.hand ? U.dtt(x.hand) : ''; }, exp: function (x) { return x.hand ? U.dtt(x.hand) : ''; } },
          { label: 'Within ' + k.handoverDays + ' working day', key: 'handOk', render: function (x) { return x.handOk ? U.tone(x.handOk === 'Yes' ? 'ok' : x.handOk === 'No' ? 'crit' : 'mute', x.handOk) : ''; } },
          { label: 'Stages same day', key: 'stages' }] };
    } },
    { id: 'trce-components', group: TRCE_G, name: 'Components booked – same-day check', roles: TRCE_R, filters: ['month', 'engineer'], build: function (f) {
      var r = M.trceKpis({ from: f.from, to: f.to, person: f.engineer });
      var rows = r.cons.slice().sort(function (a, b) { return a.ts < b.ts ? 1 : -1; }).map(function (c) { var used = c.usedDate || c.date, bk = c.date || day(c.ts); return { c: c, id: c.id, used: used, booked: bk, ts: c.ts, same: used === bk ? 'Yes' : 'No', lag: M.workDaysBetween(used, bk, r.hol), person: c.engineerName, repair: c.repairId, comp: c.name, code: c.code, qty: Math.max(0, c.qty - (c.reversedQty || 0)), cost: c.totalCost }; });
      return { rows: rows, totals: true, note: rows.length + ' component line(s) · ' + periodNote(r) + ' · same day = booked in SIMS on the “Date used”.', onRow: function (x) { if (/^FLT/.test(x.repair)) S.open.faulty(x.repair); },
        columns: [{ label: 'Date used', key: 'used', render: function (x) { return U.dt(x.used); } }, { label: 'Booked on', key: 'ts', render: function (x) { return U.dtt(x.ts); }, exp: function (x) { return U.dtt(x.ts); } }, { label: 'Same day', key: 'same', render: function (x) { return U.tone(x.same === 'Yes' ? 'ok' : 'crit', x.same); } }, { label: 'Working days late', key: 'lag', num: true },
          { label: 'TRCE person', key: 'person' }, { label: 'Repair', key: 'repair', cls: 'mono' }, { label: 'Component', key: 'comp' }, { label: 'Code', key: 'code', cls: 'mono', noShow: true }, { label: 'Qty', key: 'qty', num: true, total: true }, { label: 'Cost ₹', key: 'cost', num: true, total: true }] };
    } },
    { id: 'trce-scrap', group: TRCE_G, name: 'Faulty spares tagged as scrap', roles: TRCE_R, filters: ['month', 'engineer'], build: function (f) {
      var r = M.trceKpis({ from: f.from, to: f.to, person: f.engineer });
      var rows = r.scrap.slice().sort(function (a, b) { return a.ts < b.ts ? 1 : -1; }).map(function (x) { return { id: x.id, fid: x.fltId, ts: x.ts, person: x.recommendedByName, loc: S.locCode(x.loc || S.HO), spare: sp(x.spare), serial: x.serial, reason: x.reason, status: x.status, value: x.value || 0 }; });
      return { rows: rows, totals: true, note: rows.length + ' unit(s) tagged as scrap · ' + periodNote(r), onRow: function (x) { if (x.fid) S.open.faulty(x.fid); },
        columns: [{ label: 'Scrap ID', key: 'id', cls: 'mono' }, { label: 'Faulty ID', key: 'fid', cls: 'mono' }, { label: 'Tagged on', key: 'ts', render: function (x) { return U.dtt(x.ts); }, exp: function (x) { return U.dtt(x.ts); } }, { label: 'TRCE person', key: 'person' }, { label: 'HO TRCE', key: 'loc' },
          { label: 'Spare', key: 'spare' }, { label: 'S/N', key: 'serial', cls: 'mono' }, { label: 'Reason', key: 'reason', render: function (x) { return h('div', { class: 'cell-wrap small' }, x.reason); } }, { label: 'Status', key: 'status' }, { label: 'Book value ₹', key: 'value', num: true, total: true }] };
    } }];

  /* ---------------- Inventory (first in the group) ---------------- */
  function hoAvail(code) { return S.HO_LOCS.map(function (l) { return { loc: l, n: S.available(l, code).total }; }); }
  function reqBase(r) { return { r: r, id: S.reqGroupId(r), item: r.id, ts: r.ts, branch: r.branch, call: r.callNo, customer: r.customer, priority: r.priority, code: r.spare, desc: sp(r.spare), by: r.raisedByName || r.engineerName || '' }; }
  var reqCols = function (extra) {
    return [{ label: 'Request ID', key: 'id', cls: 'mono' }, { label: 'Item', key: 'item', cls: 'mono' }, { label: 'Raised', key: 'ts', render: function (x) { return U.dt(x.ts); }, exp: function (x) { return (x.ts || '').slice(0, 10); } },
      { label: 'Branch', key: 'branch' }, { label: 'Ticket No / UID / Case ID', key: 'call', cls: 'mono' }, { label: 'Customer', key: 'customer', noShow: true }, { label: 'Priority', key: 'priority' },
      { label: 'Spare code', key: 'code', cls: 'mono', noShow: true }, { label: 'Spare', key: 'desc', render: function (x) { return h('div', { class: 'cell-wrap' }, x.desc); } }].concat(extra).concat([{ label: 'Raised by', key: 'by', noShow: true }]);
  };
  var vis = function (loc) { return S.visibleLocs().indexOf(loc) >= 0; };
  var INV = [
    { id: 'inv-not-in-stock', group: 'Inventory', name: 'Spare requested but not in stock', filters: ['branch'], build: function (f) {
      var rows = S.state().requests.filter(function (r) { return r.status === 'PENDING_HO' && branchOk(r.branch, f) && (vis(S.reqHoLoc(r)) || vis(r.branch)); }).map(function (r) {
        var loc = S.reqHoLoc(r), need = r.qty || 0, at = S.available(loc, r.spare).total, others = hoAvail(r.spare).filter(function (x) { return x.loc !== loc && x.n > 0; });
        if (at >= need) return null;
        var o = reqBase(r); o.qty = need; o.hoLoc = S.locCode(loc); o.at = at; o.short = need - at; o.br = S.available(r.branch, r.spare).total; o.wait = hrs(r.ts);
        o.others = others.map(function (x) { return S.locCode(x.loc) + ': ' + x.n; }).join(', ');
        o.status = others.some(function (x) { return x.n >= need; }) ? 'In stock at another HO – pass on' : at > 0 ? 'Short – partial possible' : others.length ? 'Short – part at another HO' : 'Not in stock at any HO';
        return o;
      }).filter(Boolean).sort(function (a, b) { return a.ts < b.ts ? -1 : 1; });
      var none = rows.filter(function (x) { return x.status === 'Not in stock at any HO'; }).length, bySp = {}; rows.forEach(function (x) { bySp[x.code] = (bySp[x.code] || 0) + x.short; });
      return { rows: rows, totals: true, onRow: function (x) { S.open.request(x.item); }, rowClass: function (x) { return x.status === 'Not in stock at any HO' ? 'low' : ''; },
        note: rows.length + ' spare item(s) waiting for HO TRCE approval without enough stock at their HO TRCE · ' + none + ' not in stock at any HO · ' + Object.keys(bySp).length + ' different spare(s), ' + rows.reduce(function (t, x) { return t + x.short; }, 0) + ' unit(s) short – plan procurement or a GRN.',
        columns: reqCols([{ label: 'Waiting', key: 'wait', num: true, render: function (x) { return fmtAge(x.wait); }, exp: function (x) { return Math.round(x.wait); } }, { label: 'Required', key: 'qty', num: true, total: true }, { label: 'HO TRCE', key: 'hoLoc' }, { label: 'Available there', key: 'at', num: true, total: true }, { label: 'Short', key: 'short', num: true, total: true },
          { label: 'Other HO available', key: 'others' }, { label: 'Branch available', key: 'br', num: true, noShow: true }, { label: 'Status', key: 'status', render: function (x) { return U.tone(x.status === 'Not in stock at any HO' ? 'crit' : 'warn', x.status); } }]) };
    } },
    { id: 'inv-trce-ageing', group: 'Inventory', name: 'Faulty spares under Branch TRCE & Central TRCE for repair – with ageing', filters: ['branch'], build: function (f) {
      var B = [[0, 3, '0–3 days'], [4, 7, '4–7 days'], [8, 15, '8–15 days'], [16, 30, '16–30 days'], [31, 1e9, 'Over 30 days']];
      var bucket = function (d) { return B.filter(function (b) { return d >= b[0] && d <= b[1]; })[0][2]; };
      var rows = S.state().faulty.filter(function (x) { return (x.status === 'AWAITING_REPAIR' || x.status === 'REPAIR_IN_PROGRESS') && vis(x.location) && (!f.branch || x.location === f.branch || x.branch === f.branch); }).map(function (x) {
        var ho = S.isHO(x.location), since = x.awaitingSince || x.firstReceivedAt || x.ts, age = Math.max(0, S.daysBetween(since, S.clock.now()));
        return { id: x.id, type: ho ? 'Central TRCE' : 'Branch TRCE', loc: S.locCode(x.location), locName: S.locName(x.location), from: x.branch, call: x.callNo, code: x.spare, desc: sp(x.spare), serial: x.oldSerial, kind: S.repairType ? S.repairType(x) : '',
          withWho: ho ? (x.assignedToName || 'HO TRCE – not yet handed over') : 'Branch TRCE ' + S.locName(x.location), since: since, age: age, bucket: bucket(age), status: S.FLT_STATUS[x.status].label, hold: x.awaitingComponents ? 'Awaiting components' : '', tag: x.notRepairableTag || '', value: (S.spare(x.spare) || {}).unitPrice || 0 };
      }).sort(function (a, b) { return b.age - a.age; });
      var cnt = function (t, b) { return rows.filter(function (r) { return r.type === t && r.bucket === b; }).length; };
      return { rows: rows, totals: true, onRow: function (x) { S.open.faulty(x.id); }, rowClass: function (x) { return x.age > 15 ? 'low' : ''; },
        chart: function () { return U.columns({ labels: B.map(function (b) { return b[2]; }), series: [{ name: 'Branch TRCE', color: U.cssVar('--c-rep'), values: B.map(function (b) { return cnt('Branch TRCE', b[2]); }) }, { name: 'Central TRCE', color: U.cssVar('--c-new'), values: B.map(function (b) { return cnt('Central TRCE', b[2]); }) }], label: 'Faulty units under repair by age' }); },
        note: rows.length + ' unit(s) under repair · Branch TRCE ' + rows.filter(function (r) { return r.type === 'Branch TRCE'; }).length + ' · Central TRCE ' + rows.filter(function (r) { return r.type === 'Central TRCE'; }).length + ' · ' + B.map(function (b) { return b[2] + ': ' + rows.filter(function (r) { return r.bucket === b[2]; }).length; }).join(' · ') + ' · age = days since the unit reached this TRCE.',
        columns: [{ label: 'Faulty ID', key: 'id', cls: 'mono' }, { label: 'TRCE', key: 'type', render: function (x) { return h('div', null, x.type, h('div', { class: 'small muted' }, x.locName)); }, exp: function (x) { return x.type; } }, { label: 'Location', key: 'loc', noShow: true },
          { label: 'Spare', key: 'desc', render: function (x) { return h('div', { class: 'cell-wrap' }, x.desc, h('div', { class: 'small muted mono' }, 'S/N ' + (x.serial || '–'))); } }, { label: 'Spare code', key: 'code', noShow: true }, { label: 'S/N', key: 'serial', noShow: true },
          { label: 'From branch', key: 'from' }, { label: 'Ticket ID', key: 'call', cls: 'mono', noShow: true }, { label: 'Repair type', key: 'kind', noShow: true }, { label: 'With', key: 'withWho' },
          { label: 'At TRCE since', key: 'since', render: function (x) { return U.dt(x.since); }, exp: function (x) { return day(x.since); } }, { label: 'Age (days)', key: 'age', num: true }, { label: 'Ageing', key: 'bucket', render: function (x) { return U.tone(x.age > 15 ? 'crit' : x.age > 7 ? 'warn' : 'ok', x.bucket); } },
          { label: 'Status', key: 'status' }, { label: 'On hold', key: 'hold', noShow: true }, { label: 'Tag', key: 'tag', render: function (x) { return x.tag ? h('span', { class: 'tag-nr' }, x.tag) : ''; } }, { label: 'Book value ₹', key: 'value', num: true, total: true, noShow: true }] };
    } },
    { id: 'inv-faulty-engineer', group: 'Inventory', name: 'Faulty spares with engineers – not returned (branch wise, engineer wise summary)', filters: ['branch'], build: function (f) {
      var fd = C().faultyReminderDays || [3, 7, 15];
      var B = [[0, fd[0] - 1, 'Under ' + fd[0] + ' days'], [fd[0], fd[1] - 1, fd[0] + '–' + (fd[1] - 1) + ' days'], [fd[1], fd[2] - 1, fd[1] + '–' + (fd[2] - 1) + ' days'], [fd[2], 1e9, fd[2] + '+ days (escalated)']];
      var map = {};
      S.state().faulty.forEach(function (x) {
        if (x.status !== 'PENDING_RETURN' || !branchOk(x.branch, f) || !vis(x.branch)) return;
        var key = x.branch + '|' + (x.engineer || x.engineerName), age = Math.max(0, S.daysBetween(x.installedAt, S.clock.now()));
        var o = map[key] = map[key] || { branch: x.branch, bname: S.locName(x.branch), emp: x.engineer || '', eng: x.engineerName || '', n: 0, b0: 0, b1: 0, b2: 0, b3: 0, oldest: 0, value: 0 };
        o.n++; o['b' + B.indexOf(B.filter(function (b) { return age >= b[0] && age <= b[1]; })[0])]++; o.oldest = Math.max(o.oldest, age); o.value += (S.spare(x.spare) || {}).unitPrice || 0;
      });
      var rows = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return a.branch < b.branch ? -1 : a.branch > b.branch ? 1 : b.n - a.n; });
      var br = {}; rows.forEach(function (r) { br[r.branch] = (br[r.branch] || 0) + r.n; });
      var brRows = Object.keys(br).sort(function (a, b) { return br[b] - br[a]; });
      return { rows: rows, totals: true, rowClass: function (x) { return x.b3 ? 'low' : ''; },
        chart: function () { return U.hbars({ rows: brRows.slice(0, 25).map(function (b) { return { label: S.locName(b), values: [br[b]] }; }), series: [{ name: 'Not returned', color: U.cssVar('--c-flt') || U.cssVar('--c-rep') }], label: 'Faulty spares not returned – by branch' }); },
        note: rows.reduce(function (t, r) { return t + r.n; }, 0) + ' faulty spare(s) not returned · ' + rows.length + ' engineer(s) in ' + brRows.length + ' branch(es) · age = days since the replacement · reminders at ' + fd.join(' / ') + ' days.',
        columns: [{ label: 'Branch', key: 'branch', render: function (x) { return h('div', null, x.branch, h('div', { class: 'small muted' }, x.bname)); }, exp: function (x) { return x.branch; } }, { label: 'Branch name', key: 'bname', noShow: true }, { label: 'Emp ID', key: 'emp', cls: 'mono' }, { label: 'Engineer', key: 'eng' },
          { label: 'Not returned', key: 'n', num: true, total: true }].concat(B.map(function (b, i) { return { label: b[2], key: 'b' + i, num: true, total: true }; })).concat([{ label: 'Oldest (days)', key: 'oldest', num: true }, { label: 'Book value ₹', key: 'value', num: true, total: true }]) };
    } },
    { id: 'inv-approval-pending', group: 'Inventory', name: 'Spare requested – approval pending from HO TRCE', filters: ['branch'], build: function (f) {
      var rows = S.state().requests.filter(function (r) { return r.status === 'PENDING_HO' && branchOk(r.branch, f) && (vis(S.reqHoLoc(r)) || vis(r.branch)); }).map(function (r) {
        var o = reqBase(r), loc = S.reqHoLoc(r), at = S.available(loc, r.spare).total, sla = S.sla(r);
        o.qty = r.qty; o.hoLoc = S.locCode(loc); o.at = at; o.stock = at >= r.qty ? 'In stock' : at > 0 ? 'Short' : 'Not in stock'; o.wait = hrs(r.ts); o.sla = sla.label; o.slaState = sla.state;
        o.stage = S.APR_STAGE[S.aprStage(r)].label; o.rec = r.rec ? (r.rec.decision === 'REJECT' ? 'Rejection' : r.rec.qty) + ' · ' + r.rec.byName : ''; return o;
      }).sort(function (a, b) { return a.ts < b.ts ? -1 : 1; });
      var hoView = ['HO_ADMIN', 'HO_TRCE', 'SPARE_DISPATCHER'].indexOf((S.session.user || {}).role) >= 0;   // HO stock is not shown to branch users and engineers
      return { rows: rows, totals: true, onRow: function (x) { S.open.request(x.item); }, rowClass: function (x) { return x.slaState === 'br' ? 'low' : ''; },
        note: rows.length + ' spare item(s) waiting for HO approval (HO TRCE Manager recommendation for Mumbai, then HO TRCE Head) · ' + (hoView ? rows.filter(function (x) { return x.stock === 'In stock'; }).length + ' can be approved from stock now · ' : '') + 'oldest first.',
        columns: reqCols([{ label: 'Waiting', key: 'wait', num: true, render: function (x) { return fmtAge(x.wait); }, exp: function (x) { return Math.round(x.wait); } }, { label: 'Qty', key: 'qty', num: true, total: true }, { label: 'HO TRCE', key: 'hoLoc' },
          { label: 'Approval stage', key: 'stage' }, { label: 'Recommended', key: 'rec', noShow: !hoView }].concat(hoView ? [{ label: 'Available there', key: 'at', num: true },
          { label: 'Stock', key: 'stock', render: function (x) { return U.tone(x.stock === 'In stock' ? 'ok' : x.stock === 'Short' ? 'warn' : 'crit', x.stock); } }] : []).concat([{ label: 'Request SLA', key: 'sla', render: function (x) { return U.tone(x.slaState === 'br' ? 'crit' : x.slaState === 'risk' ? 'warn' : 'ok', x.sla); } }])) };
    } },
    { id: 'inv-dispatch-pending', group: 'Inventory', name: 'Spare requested – dispatch pending from HO TRCE', roles: ['HO_ADMIN', 'HO_TRCE', 'SPARE_DISPATCHER', 'BRANCH_TRCE', 'BRANCH_TEAM', 'HELPDESK'], filters: ['branch'], build: function (f) {
      var dsla = C().dispatchSlaHours || { P1: 4, P2: 12, P3: 24 };
      var rows = S.state().requests.filter(function (r) { return S.awaitingDispatch(r) && branchOk(r.branch, f) && (vis(S.reqHoLoc(r)) || vis(r.branch)); }).map(function (r) {
        var o = reqBase(r), apr = S.itemApproved(r), dsp = S.itemDispatched(r), w = hrs(r.decidedAt || r.ts), lim = dsla[r.priority] || 24;
        o.hoLoc = S.locCode(S.reqHoLoc(r)); o.apr = apr; o.dsp = dsp; o.pend = Math.max(0, apr - dsp); o.at = r.decidedAt; o.atBy = r.decidedByName || ''; o.wait = w; o.lim = lim; o.over = w > lim ? 'Overdue' : 'Within target';
        o.to = r.deliverTo && S.DELIVER_TO ? S.DELIVER_TO[r.deliverTo] || r.deliverTo : 'Branch'; return o;
      }).sort(function (a, b) { return (a.at || a.ts) < (b.at || b.ts) ? -1 : 1; });
      return { rows: rows, totals: true, onRow: function (x) { S.open.request(x.item); }, rowClass: function (x) { return x.over === 'Overdue' ? 'low' : ''; },
        note: rows.length + ' approved spare item(s) waiting for dispatch · ' + rows.filter(function (x) { return x.over === 'Overdue'; }).length + ' past the dispatch target (P1 ' + dsla.P1 + ' h · P2 ' + dsla.P2 + ' h · P3 ' + dsla.P3 + ' h after approval).',
        columns: reqCols([{ label: 'HO TRCE', key: 'hoLoc' }, { label: 'Approved on', key: 'at', render: function (x) { return x.at ? U.dtt(x.at) : ''; }, exp: function (x) { return x.at ? U.dtt(x.at) : ''; } }, { label: 'Approved by', key: 'atBy', noShow: true },
          { label: 'Approved', key: 'apr', num: true, total: true }, { label: 'Dispatched', key: 'dsp', num: true, total: true }, { label: 'To dispatch', key: 'pend', num: true, total: true },
          { label: 'Waiting', key: 'wait', num: true, render: function (x) { return fmtAge(x.wait); }, exp: function (x) { return Math.round(x.wait); } }, { label: 'Target (h)', key: 'lim', num: true, noShow: true },
          { label: 'Dispatch target', key: 'over', render: function (x) { return U.tone(x.over === 'Overdue' ? 'crit' : 'ok', x.over); } }, { label: 'Dispatch to', key: 'to', noShow: true }]) };
    } },
    { id: 'inv-low-stock', group: 'Inventory', name: 'Low stock report', filters: ['branch'], build: function (f) {
      var st = S.state(), open = {};
      st.requests.forEach(function (r) {
        if (r.status === 'PENDING_HO') { var k1 = S.reqHoLoc(r) + '|' + r.spare; open[k1] = (open[k1] || 0) + (r.qty || 0); }
        if (r.status === 'PENDING_HO' || S.awaitingDispatch(r) || r.status === 'DISPATCHED') { var k2 = r.branch + '|' + r.spare; open[k2] = (open[k2] || 0) + (r.qty || 0); }
      });
      var rows = S.computeAlerts().lowStock.filter(function (x) { return vis(x.loc) && (!f.branch || x.loc === f.branch); }).map(function (x) {
        var s = S.spare(x.spare) || {}, a = S.available(x.loc, x.spare);
        return { loc: S.locCode(x.loc), locName: S.locName(x.loc), type: S.isHO(x.loc) ? 'HO TRCE' : 'Branch', code: x.spare, desc: s.desc || x.spare, cat: s.category || '', nw: a.NEW, rp: a.REPAIRED, av: a.total, min: x.min, short: Math.max(0, x.min - a.total), reorder: x.reorder, open: open[x.loc + '|' + x.spare] || 0, status: a.total === 0 ? 'Out of stock' : 'Below minimum', value: Math.max(0, x.min - a.total) * (s.unitPrice || 0) };
      }).sort(function (a, b) { return a.type < b.type ? 1 : a.type > b.type ? -1 : a.status < b.status ? 1 : a.status > b.status ? -1 : b.short - a.short; });
      return { rows: rows, totals: true, rowClass: function (x) { return x.status === 'Out of stock' ? 'low' : ''; },
        note: rows.length + ' spare line(s) below minimum · ' + rows.filter(function (x) { return x.status === 'Out of stock'; }).length + ' out of stock · HO TRCE minimum from the Spare Master (per HO location), branch minimum from “Branch minimum stock”. Open requests: HO – pending approval; branch – requested, not yet received.',
        columns: [{ label: 'Location', key: 'loc', render: function (x) { return h('div', null, x.loc, h('div', { class: 'small muted' }, x.type)); }, exp: function (x) { return x.loc; } }, { label: 'Type', key: 'type', noShow: true }, { label: 'Location name', key: 'locName', noShow: true },
          { label: 'Spare code', key: 'code', cls: 'mono' }, { label: 'Spare', key: 'desc', render: function (x) { return h('div', { class: 'cell-wrap' }, x.desc); } }, { label: 'Category', key: 'cat', noShow: true },
          { label: 'New avl', key: 'nw', num: true, total: true }, { label: 'Rep avl', key: 'rp', num: true, total: true }, { label: 'Available', key: 'av', num: true, total: true }, { label: 'Minimum', key: 'min', num: true, total: true },
          { label: 'Short by', key: 'short', num: true, total: true }, { label: 'Reorder qty', key: 'reorder', num: true, total: true }, { label: 'Open requests', key: 'open', num: true, total: true },
          { label: 'Status', key: 'status', render: function (x) { return U.tone(x.status === 'Out of stock' ? 'crit' : 'warn', x.status); } }, { label: 'Value of shortfall ₹', key: 'value', num: true, total: true, noShow: true }] };
    } }];

  /* ---------------- 1.3.9 HO TRCE PERFORMANCE MONITORING – Head_of_TRCE.xlsx ---------------- */
  var HEAD_G = 'HO TRCE PERFORMANCE MONITORING', HEAD_R = ['HO_ADMIN', 'HO_TRCE'];
  M.headAll = function (me) { return !me || me.role === 'HO_ADMIN' || S.isTrceHead(me); };   // may see the whole company (all branches)
  function headWho(f) {   // the HO TRCE person in the filter ('' = all branches); a HO TRCE (not the Head) sees own scope only
    var me = S.session && S.session.user;
    if (me && !M.headAll(me)) return me;
    return f.hotrce ? S.users.filter(function (x) { return x.userId === f.hotrce; })[0] || null : null;
  }
  var scTone = function (x) { return x.score === null ? 'mute' : x.score < 0.5 ? 'crit' : x.score >= 0.75 ? 'ok' : 'warn'; };
  var kpiCols = function (calcLabel) {
    return [{ label: 'KRA', key: 'kra' }, { label: 'KPI', key: 'kpi', render: function (x) { return h('div', { class: 'cell-wrap' }, h('strong', null, x.kpi), x.extra ? h('div', { class: 'small muted' }, x.extra) : null); }, exp: function (x) { return x.kpi; } },
      { label: 'Unit', key: 'unit' }, { label: 'Weight', key: 'weight', num: true, total: true, render: function (x) { return P0(x.weight); }, exp: function (x) { return x.weight; }, fmt: P0 }, { label: 'Better if', key: 'better' },
      { label: 'Threshold (50%)', key: 'threshold', num: true, render: function (x) { return lvl(x, x.threshold); }, exp: function (x) { return x.threshold; } },
      { label: 'Achievable (75%)', key: 'achievable', num: true, render: function (x) { return lvl(x, x.achievable); }, exp: function (x) { return x.achievable; } },
      { label: 'Target (100%)', key: 'target', num: true, render: function (x) { return lvl(x, x.target); }, exp: function (x) { return x.target; } },
      { label: 'Actual', key: 'actual', num: true, render: function (x) { return h('strong', null, act(x) || '–'); }, exp: function (x) { return x.actual === null ? '' : x.actual; } },
      { label: 'KPI score', key: 'score', num: true, render: function (x) { return x.score === null ? '' : U.tone(scTone(x), P1(x.score)); }, exp: function (x) { return x.score === null ? '' : Math.round(x.score * 10000) / 10000; } },
      { label: 'Weighted score', key: 'weighted', num: true, total: true, render: function (x) { return x.weighted === null ? '' : P1(x.weighted); }, exp: function (x) { return x.weighted === null ? '' : Math.round(x.weighted * 10000) / 10000; }, fmt: P1 },
      { label: 'How it is measured', key: 'how', render: function (x) { return h('div', { class: 'cell-wrap small' }, x.how); } },
      { label: calcLabel || 'Actual – as measured', key: 'calc', render: function (x) { return h('div', { class: 'cell-wrap small' }, h('strong', null, x.calc)); } }, { label: 'Frequency', key: 'frequency', noShow: true }, { label: 'Data source', key: 'source', noShow: true },
      { label: 'Numerator', key: 'n', num: true, noShow: true }, { label: 'Denominator', key: 'd', num: true, noShow: true }];
  };
  var inputsLine = function (r) {
    return 'KPI inputs for ' + r.month + ' (Masters → KPI inputs): ' + Object.keys(S.KPI_INPUTS).map(function (k) { var i = M.kpiInput(k, r.month, r.locs); return S.KPI_INPUTS[k].label.replace(/ \(.*\)$/, '') + (i.has ? ' ✓' : ' – not entered'); }).join(' · ') + '.';
  };
  var HEAD = [
    { id: 'head-kpi', group: HEAD_G, name: 'Head of TRCE KPI summary – KRA, KPI and how it is measured', roles: HEAD_R, filters: ['month', 'hotrce'], build: function (f) {
      var u = headWho(f), r = M.headKpis({ from: f.from, to: f.to, locs: M.headScopeOf(u) }), sc = M.trceScore(r, false, 'head'), me = S.session && S.session.user;
      return { rows: sc.rows, totals: true, tableClass: 'tbl-fit tbl-kpi', tools: function () { return scoreTools(u ? [u] : [], f, u ? u.userId : 'all', u ? 'one' : 'all'); },
        note: M.headRole(u) + ' · ' + M.headScopeTxt(u) + ' · ' + periodNote(r) + '. Scored as in the Head of TRCE scorecard: KPI score 50 / 75 / 100% at threshold / achievable / target; a KPI without data is left out of the overall score.',
        chart: function () {
          return h('div', { class: 'stack', style: 'gap:10px' },
            h('div', { class: 'kpis k7' }, [['Role', M.headRole(u)], ['Name & Emp code', u ? u.name + ' (' + u.userId + ')' : 'All branches (company)'], ['Scope', M.headScopeTxt(u)], ['Review period', U.dt(r.from) + ' – ' + U.dt(r.asOf)],
              ['Total weight', P0(sc.totalWeight) + (Math.round(sc.totalWeight * 10000) === 10000 ? ' · OK' : ' · weights must total 100%')], ['Overall score', sc.overall === null ? '–' : P1(sc.overall)], ['Rating', sc.rating]].map(function (k, i) {
              return h('div', { class: 'kpi t-' + (i === 6 ? rateTone(sc.rating) : i === 5 ? 'info' : '') }, h('span', { class: 'k-bar' }), h('span', { class: 'k-label' }, k[0]), h('span', { class: 'k-val', style: i < 5 ? 'font-size:15px' : i === 6 ? 'font-size:16px' : '' }, k[1])); })),
            h('div', { class: 'small muted' }, 'KRA roll-up: ' + sc.kra.map(function (g) { return g.kra + ' ' + P0(g.weight) + (g.score === null ? '' : ' → ' + P1(g.score)); }).join(' · ') + ' · Serious safety / ethics incident: not recorded in SIMS – set it in the Excel scorecard (caps the rating at Needs improvement).'),
            h('div', { class: 'small muted', id: 'head-inputs-line' }, inputsLine(r) + (me && me.role === 'HO_ADMIN' ? '' : ' HO Admin enters them.')));
        },
        columns: kpiCols() };
    } },
    { id: 'head-scorecard', group: HEAD_G, name: 'Head of TRCE KPI scorecard – one row per HO TRCE', roles: HEAD_R, filters: ['month'], build: function (f) {
      var me = S.session && S.session.user, att = M.trceAttempts(), ppl = M.headPeople(me), base = null;
      var list = (M.headAll(me) ? [null] : []).concat(ppl);
      var rows = list.map(function (u) { var r = M.headKpis({ from: f.from, to: f.to, locs: M.headScopeOf(u) }, att), sc = M.trceScore(r, false, 'head'); if (!base) base = r;
        var o = { u: u, id: u ? u.userId : '', name: u ? u.name : 'All branches (company)', role: M.headRole(u), scope: M.headScopeTxt(u), rs: sc.rows, overall: sc.overall === null ? '' : Math.round(sc.overall * 1000) / 10, rating: sc.rating };
        sc.rows.forEach(function (x) { o[x.id] = x.actual === null ? '' : /^%/.test(x.unit) ? Math.round(x.actual * 1000) / 10 : x.actual; o[x.id + '_s'] = x.score === null ? '' : Math.round(x.score * 1000) / 10; }); return o; });
      var cols = [{ label: 'HO TRCE', key: 'name', render: function (o) { return h('div', null, h('strong', null, o.name), h('div', { class: 'small muted' }, (o.id ? o.id + ' · ' : '') + o.role + ' · ' + o.scope)); }, exp: function (o) { return o.name; } },
        { label: 'User ID', key: 'id', noShow: true }, { label: 'Role', key: 'role', noShow: true }, { label: 'Scope', key: 'scope', noShow: true },
        { label: 'Overall score %', key: 'overall', num: true, render: function (o) { return o.overall === '' ? '–' : h('strong', null, o.overall.toFixed(1) + '%'); } }, { label: 'Rating', key: 'rating', render: function (o) { return U.tone(rateTone(o.rating), o.rating); } }];
      (rows[0] ? rows[0].rs : []).forEach(function (x, i) {
        cols.push({ label: x.kpi.replace(/ – all branches$/, '') + (/^%/.test(x.unit) ? ' %' : ''), key: x.id, num: true, hcls: 'wrap-head', render: function (o) { var y = o.rs[i]; return y.actual === null ? h('span', { class: 'muted', title: y.calc }, '–') : h('span', { title: y.calc }, U.tone(scTone(y), act(y))); } });
        cols.push({ label: x.kpi + ' – KPI score %', key: x.id + '_s', num: true, noShow: true });
      });
      return { rows: rows, tableClass: 'tbl-fit', tools: function () { return scoreTools(ppl, f, 'all', M.headAll(me) ? 'all' : 'one'); },
        note: rows.length + ' scorecard(s) · ' + (base ? periodNote(base) : '') + ' · HO TRCE scope = its HO TRCE location(s) and the branches under them; the Head of TRCE (and HO Admin) see all branches. Hover a value for how it is measured. Excel has the KPI score of each KPI.', columns: cols };
    } },
    { id: 'head-units', group: HEAD_G, name: 'Units behind the HO TRCE KPIs – waiting for parts, repeat failures, cost vs standard', roles: HEAD_R, filters: ['month', 'hotrce'], build: function (f) {
      var u = headWho(f), r = M.headKpis({ from: f.from, to: f.to, locs: M.headScopeOf(u) }), rows = [];
      r.held.forEach(function (a) { var hs = holdState(a.f, r.asOf); rows.push({ a: a, kpi: 'Waiting for parts > ' + r.holdDays + ' days', fid: a.fid, spare: sp(a.spare), serial: a.f.oldSerial || '', loc: S.locCode(a.loc), person: a.personName || '', date: hs.since, days: S.daysBetween(hs.since, r.asOf + 'T23:59:59'), info: 'On hold since ' + U.dt(hs.since) + (a.f.awaitingComponentsNote ? ' · ' + a.f.awaitingComponentsNote : ''), actual: '', std: '' }); });
      r.back.forEach(function (p) { var t0 = p.g.installedAt && p.g.installedAt.length > 10 ? p.g.installedAt : p.g.ts; rows.push({ a: p.a, kpi: 'Repeat failure within ' + r.repeatDays + ' days', fid: p.a.fid, spare: sp(p.a.spare), serial: p.a.f.oldSerial || '', loc: S.locCode(p.a.loc), person: p.a.personName || '', date: p.a.end, days: S.daysBetween(p.a.end, t0), info: 'Back as ' + p.g.id + ' on ' + U.dt(t0) + (p.g.branch ? ' · ' + p.g.branch : ''), actual: '', std: '' }); });
      r.costRows.forEach(function (c) { rows.push({ a: c.a, kpi: 'Repair cost vs standard', fid: c.a.fid, spare: sp(c.a.spare), serial: c.a.f.oldSerial || '', loc: S.locCode(c.a.loc), person: c.a.personName || '', date: c.a.end, days: '', info: 'Components ₹' + c.comp + (c.other ? ' + other repair cost ₹' + c.other : ''), actual: Math.round((c.comp + c.other) * 100) / 100, std: c.std }); });
      return { rows: rows, totals: true, onRow: function (x) { onUnit(x.a); }, rowClass: function (x) { return x.actual !== '' && x.actual > x.std ? 'low' : ''; },
        note: M.headScopeTxt(u) + ' · ' + periodNote(r) + ' · ' + r.held.length + ' unit(s) waiting for parts beyond ' + r.holdDays + ' days · ' + r.back.length + ' repeat failure(s) (same serial back as faulty) · ' + r.costRows.length + ' repaired unit(s) with a Standard repair cost in the Spare Master.',
        columns: [{ label: 'KPI', key: 'kpi' }, { label: 'Faulty ID', key: 'fid', cls: 'mono' }, { label: 'Spare', key: 'spare', render: function (x) { return h('div', { class: 'cell-wrap' }, x.spare, h('div', { class: 'small muted mono' }, 'S/N ' + (x.serial || '–'))); } }, { label: 'S/N', key: 'serial', noShow: true },
          { label: 'Location', key: 'loc' }, { label: 'TRCE person', key: 'person' }, { label: 'Since / repaired on', key: 'date', render: function (x) { return x.date ? U.dt(x.date) : ''; }, exp: function (x) { return x.date ? U.dt(x.date) : ''; } }, { label: 'Days', key: 'days', num: true },
          { label: 'Detail', key: 'info', render: function (x) { return h('div', { class: 'cell-wrap small' }, x.info); } }, { label: 'Actual cost ₹', key: 'actual', num: true, total: true }, { label: 'Standard cost ₹', key: 'std', num: true, total: true }] };
    } },
    { id: 'head-inputs', group: HEAD_G, name: 'KPI inputs (HO TRCE) – entered for the month', roles: HEAD_R, filters: ['month'], build: function (f) {
      var me = S.session && S.session.user, month = String(f.from || '').slice(0, 7), scopes = (M.headAll(me) ? ['ALL'] : []).concat((M.headAll(me) ? S.HO_LOCS : S.hoLocsOf(me)).map(S.locCode)), rows = [];
      Object.keys(S.KPI_INPUTS).forEach(function (k) {
        var d = S.KPI_INPUTS[k], got = (S.state().kpiInputs || []).filter(function (x) { return x.kpi === k && x.month === month; });
        scopes.forEach(function (sc) { var x = got.filter(function (y) { return y.scope === sc; })[0];
          if (!x && sc !== 'ALL' && (got.some(function (y) { return y.scope === 'ALL'; }) || scopes[0] === 'ALL' && !got.length)) return;   // the company figure covers it / nothing entered: one company row
          if (!x && sc === 'ALL' && got.some(function (y) { return y.scope !== 'ALL'; })) return;   // entered per HO location
          rows.push({ x: x, kpi: d.label, code: k, scope: sc === 'ALL' ? 'ALL (company)' : sc, num: x ? x.numerator : '', den: x ? x.denominator : '', nm: d.num, dm: d.den, rem: x ? x.remarks || '' : '', st: x ? 'Entered' : d.optional ? 'Optional – SIMS stock counts used' : 'Not entered' }); });
      });
      return { rows: rows, note: 'KPI inputs for ' + month + ' · numbers SIMS cannot measure (plan, root-cause actions, Tally / SAP stock variance, weekly reco, customer escalations) · HO Admin enters them in Masters → KPI inputs (HO TRCE), one row per month, scope (ALL or an HO TRCE location) and KPI, or by Excel upload (template 16). An ALL row is used for the company figure; HO location rows for each HO TRCE.',
        columns: [{ label: 'KPI', key: 'kpi', render: function (x) { return h('div', { class: 'cell-wrap' }, h('strong', null, x.kpi)); }, exp: function (x) { return x.kpi; } }, { label: 'Code', key: 'code', cls: 'mono', noShow: true }, { label: 'Scope', key: 'scope' },
          { label: 'Numerator', key: 'num', num: true }, { label: 'Denominator', key: 'den', num: true }, { label: 'Numerator means', key: 'nm', render: function (x) { return h('div', { class: 'cell-wrap small' }, x.nm); } }, { label: 'Denominator means', key: 'dm', render: function (x) { return h('div', { class: 'cell-wrap small' }, x.dm || '–'); } },
          { label: 'Status', key: 'st', render: function (x) { return U.tone(x.st === 'Entered' ? 'ok' : /Optional/.test(x.st) ? 'mute' : 'warn', x.st); } }, { label: 'Remarks', key: 'rem', noShow: true }] };
    } }];

  // first under Inventory, then the existing reports; TRCE PERFORMANCE MONITORING last
  Array.prototype.splice.apply(M.REPORTS, [0, 0].concat(INV));
  TRCE.concat(HEAD).forEach(function (r) { r.last = true; M.REPORTS.push(r); });
  M.DEFAULT_REPORT = 'inv-not-in-stock';
})();
