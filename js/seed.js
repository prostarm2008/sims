/* =====================================================================
   SIMS start-up data
   - live():  Prostarm masters (js/masters.js) + Mumbai HO opening stock.
              No transactions other than the opening balances.
   - build(): the same masters plus 6 months of SIMULATED activity for
              training and testing (config sampleData: true). The history
              is produced by running the real workflow engine with a
              back-dated clock, so stock, ledgers and audit chain agree.
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS, C = window.SIMS_CONFIG, HO = S.HO;
  var M = window.SIMS_MASTERS || { branches: [], spares: [], employees: [], openingStock: [] };

  var CUSTOMERS = {
    'ATM': ['White-label ATM Operator', 'Public Sector Bank – ATM network', 'Private Bank – ATM network'],
    'NON-ATM': ['Public Sector Bank – Branch Network', 'Aadhaar Seva Kendra (Anweta Venture)', 'Regional Rural Bank', 'Hospital Diagnostic Centre', 'Post Office Payments Centre'],
    'Dealer / Channel Partner': ['Authorised dealer – UPS sales', 'Channel partner – system integrator'],
    'OEM': ['OEM partner – equipment manufacturer']
  };
  var REASONS = ['UPS on bypass – no output on inverter', 'Board burnt after mains surge', 'Fan noise / not rotating – overheating alarm', 'Display blank, UPS running', 'Charger not charging battery', 'Fault code – DC bus over-voltage', 'UPS tripping on load transfer', 'Battery backup below 5 minutes', 'IGBT failure on inverter stage'];
  var COURIERS = S.COURIERS.filter(function (c) { return c !== 'Others'; });

  /* deterministic PRNG so the training data looks the same every reset */
  var seedVal = 20261126;
  function rnd() { seedVal |= 0; seedVal = seedVal + 0x6D2B79F5 | 0; var t = Math.imul(seedVal ^ seedVal >>> 15, 1 | seedVal); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  function ri(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
  function pick(a) { return a[Math.floor(rnd() * a.length)]; }
  function wpick(obj) { var t = 0, k; for (k in obj) t += obj[k]; var r = rnd() * t; for (k in obj) { r -= obj[k]; if (r <= 0) return k; } return k; }
  function days(n) { return n * 86400000; }
  function dstr(d) { var x = new Date(d); return x.getFullYear() + '-' + ('0' + (x.getMonth() + 1)).slice(-2) + '-' + ('0' + x.getDate()).slice(-2); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  function masters() {
    if (window.SIMS_MASTERS) M = window.SIMS_MASTERS;   // may be selected from a file at first setup (published site has no masters)
    var st = S.state();
    st.branches = copy(M.branches).map(function (b) { b.id = b.code; return b; });
    st.spares = copy(M.spares).map(function (s) { s.id = s.code; return s; });
    st.employees = copy(M.employees).map(function (e) { e.id = e.empId; return e; });
    st.calls = [];
  }
  function as(userId) {
    var u = S.users.filter(function (x) { return x.userId === userId; })[0];
    // training data without a Spare Dispatcher account in users.json: a labelled training dispatcher ships the approved requests
    if (!u && userId === 'TRAINING-DSP') u = { userId: userId, empId: userId, name: 'Spare Dispatcher (training)', role: 'SPARE_DISPATCHER', branch: HO, active: true };
    S.session.user = u || { userId: userId, name: userId, role: 'HO_ADMIN', branch: HO };
    return S.session.user;
  }
  function adminId() { var u = S.users.filter(function (x) { return x.role === 'HO_ADMIN'; }); return u.length ? u[0].userId : 'SYSTEM'; }
  function opening(ts) {
    var rows = M.openingStock || [];
    if (!rows.length) return;
    if (ts) S.clock.set(new Date(ts));
    as(adminId());
    S.act.openingStock({ rows: rows, ref: 'Mumbai HO stock sheet (opening balance)' });
  }

  /* ---------------- live start: real masters + Mumbai HO opening stock ---------------- */
  function live() {
    var st = S.state();
    st.meta.sample = false;
    masters();
    // Components Master from the master data file (categorised component list), if it has one
    st.componentMaster = copy(M.components || []).map(function (c) { c.id = c.code; if (c.active === undefined) c.active = true; return c; });
    try { opening(); } catch (e) { console.error('Opening stock not loaded:', e.message); }
    st.activity = [];
    S.clock.set(null); S.session.user = null;
  }

  /* ---------------- training data: 6 months of simulated workflow on the real masters ---------------- */
  function build() {
    var st = S.state();
    st.meta.sample = true;
    masters();
    var end = Date.now();
    var start = new Date(new Date(end - days(182)).setHours(10, 0, 0, 0)).getTime();

    var heap = [], order = 0;
    function less(a, b) { return a.t < b.t || (a.t === b.t && a.o < b.o); }
    var Q = {
      push: function (e) { heap.push(e); var i = heap.length - 1; while (i > 0) { var p = (i - 1) >> 1; if (!less(heap[i], heap[p])) break; var x = heap[i]; heap[i] = heap[p]; heap[p] = x; i = p; } },
      pop: function () {
        if (!heap.length) return null; var top = heap[0], last = heap.pop();
        if (heap.length) { heap[0] = last; var i = 0; for (;;) { var l = 2 * i + 1, r = l + 1, m = i; if (l < heap.length && less(heap[l], heap[m])) m = l; if (r < heap.length && less(heap[r], heap[m])) m = r; if (m === i) break; var y = heap[i]; heap[i] = heap[m]; heap[m] = y; i = m; } }
        return top;
      }
    };
    function at(t, fn) { Q.push({ t: t, o: order++, fn: fn }); }
    var failures = {};
    function run(t, user, fn) { if (!user) return null; S.clock.set(new Date(t)); as(user); try { return fn(); } catch (e) { var k = String(e.message).slice(0, 70); failures[k] = (failures[k] || 0) + 1; return null; } }

    var byRole = function (role, b) { return S.users.filter(function (u) { return u.role === role && u.active !== false && (!b || u.branch === b); }); };
    var teamOf = function (b) { var l = byRole('BRANCH_TEAM', b); return l.length ? pick(l).userId : null; };
    var trceOf = function (b) { var l = byRole('BRANCH_TRCE', b); return l.length ? pick(l).userId : null; };
    var hoTrce = function () { return pick(byRole('HO_TRCE')).userId; };
    var dispatcher = function () { var l = byRole('SPARE_DISPATCHER'); return l.length ? pick(l).userId : 'TRAINING-DSP'; };
    var trceEng = function () { var l = byRole('TRCE_ENGINEER'); return l.length ? pick(l).userId : null; };
    var helpdesk = function () { var l = byRole('HELPDESK'); return l.length ? pick(l).userId : null; };
    var engUsers = function (b) { return byRole('ENGINEER', b); };
    // branches that can run the full flow: a branch team and at least one engineer
    var active = st.branches.filter(function (b) { return byRole('BRANCH_TEAM', b.code).length && engUsers(b.code).length; });

    // fast movers: spares Mumbai HO actually stocks, weighted by HO quantity
    var hoQty = {};
    (M.openingStock || []).forEach(function (o) { if (o.ledger === 'NEW') hoQty[o.spare] = (hoQty[o.spare] || 0) + o.qty; });
    var catOf = function (k) { var sp = st.spares.filter(function (x) { return x.code === k; })[0]; return sp ? sp.category : ''; };
    var movers = Object.keys(hoQty).filter(function (k) { return hoQty[k] >= 5 && ['Parallel kit / accessory', 'Other'].indexOf(catOf(k)) < 0; }).sort(function (a, b) { return hoQty[b] - hoQty[a]; }).slice(0, 40);
    var weights = {}; movers.forEach(function (k) { weights[k] = Math.sqrt(hoQty[k]); });
    var ticket = 520400;

    // opening: real Mumbai HO stock + simulated branch shelves (1–3 units of 8 fast movers per branch)
    run(start - days(1), adminId(), function () {
      opening();
      var rows = [];
      active.forEach(function (b) {
        movers.slice().sort(function () { return rnd() - 0.5; }).slice(0, 8).forEach(function (sc) {
          rows.push({ loc: b.code, spare: sc, ledger: rnd() < 0.7 ? 'NEW' : 'REPAIRED', qty: ri(1, 3) });
        });
      });
      return S.act.openingStock({ rows: rows, ref: 'Branch opening stock (TRAINING DATA)' });
    });

    function hoFlow(t, id, tries) {
      at(t, function (tt) {
        var r = S.find('requests', id); if (!r || r.status !== 'PENDING_HO') return;
        var av = S.available(HO, r.spare).total, ok;
        // 1.4.0: Mumbai – the HO TRCE Manager recommends, then the HO TRCE Head approves (Pune / Ahmedabad: the Head only)
        if (S.aprStage(r) === 'MANAGER') {
          var mgr = S.recommenders(S.reqHoLoc(r))[0];
          if (mgr) run(tt, mgr.userId, function () { return S.act.hoRecommend({ id: id, decision: av >= r.qty ? 'APPROVE' : av > 0 ? 'PARTIAL' : 'REJECT', qty: av, remarks: av >= r.qty ? 'Stock available' : av > 0 ? 'Partial stock' : 'Not in stock' }); });
          tt += days(0.1);
        }
        var head = (S.finalApprovers()[0] || {}).userId;
        if (av >= r.qty) ok = run(tt, head, function () { return S.act.hoDecision({ id: id, decision: 'APPROVE', remarks: 'Approved' }); });
        else if (av > 0) ok = run(tt, head, function () { return S.act.hoDecision({ id: id, decision: 'PARTIAL', qty: av, balance: 'DROP', remarks: 'Balance after stock arrives' }); });
        else if (tries > 5) ok = run(tt, head, function () { return S.act.hoDecision({ id: id, decision: 'REJECT', remarks: 'Not in stock – use alternate / local purchase' }); });
        if (!ok) { hoFlow(tt + days(1), id, (tries || 0) + 1); return; }
        if (ok.status === 'REJECTED') return;
        at(tt + days(0.3 + rnd() * 0.8), function (t2) {
          var r1 = S.find('requests', id), x = rnd(), engs = engUsers(r1.branch);
          var to = x < 0.12 && engs.length ? 'ENGINEER' : x < 0.18 && engs.length && r1.address ? 'END_USER' : 'BRANCH';
          var d = run(t2, dispatcher(), function () { return S.act.dispatchRequest({ id: id, deliverTo: to, engineer: to === 'BRANCH' ? '' : (r1.engineer || pick(engs).empId), deliveryAddress: r1.address, replacementType: billing(r1),
            courier: pick(COURIERS.slice(0, 4)), docketNo: String(ri(10000000, 99999999)) }); });
          if (!d) return;
          if (to !== 'BRANCH') { afterIssue(t2 + days(1.2 + rnd() * 2.5), id, true); return; }   // straight to the engineer / end user
          at(t2 + days(1.5 + rnd() * 3), function (t3) {
            var r2 = S.find('requests', id);
            if (run(t3, teamOf(r2.branch), function () { return S.act.receiveDispatch({ id: d.id, receivedDate: dstr(t3), remarks: 'Received in good condition' }); })) issueFlow(t3 + days(0.2 + rnd()), id);
          });
        });
      });
    }
    function billing(r) { return r.replacementType || (r.customerCategory === 'ATM' || rnd() < 0.7 ? 'FOC' : 'Chargeable'); }
    function issueFlow(t, id) {
      at(t, function (tt) {
        var r = S.find('requests', id); if (!r) return;
        var eng = r.engineer || pick(engUsers(r.branch)).empId;
        var mixed = (r.alloc || []).some(function (a) { return a.ledger !== r.alloc[0].ledger; });
        if (!run(tt, teamOf(r.branch), function () { return S.act.issueSpare({ id: id, engineer: eng, issueDate: dstr(tt), newSerial: 'PS' + ri(2400000, 2499999), replacementType: billing(r), ledger: mixed ? 'RESERVED' : '' }); })) return;
        afterIssue(tt, id, false);
      });
    }
    // engineer has the spare (issued by the branch, or on the way from HO): receipt, then replacement or return unused
    function afterIssue(tt, id, direct) {
      var eng = (S.find('requests', id) || {}).engineer, eu0 = S.userForEmp(eng);
      if (direct || (eu0 && rnd() < 0.8)) at(tt + days(direct ? 0 : 0.05 + rnd() * 0.3), function (tr) { var rr = S.find('requests', id); run(tr, eu0 && rnd() < 0.85 ? eu0.userId : teamOf(rr.branch), function () { return S.act.confirmEngReceipt({ id: id, receivedDate: dstr(tr) }); }); });
      at(tt + days((direct ? 0.2 : 0.4) + rnd() * 1.5), function (t2) {
        {
          var r2 = S.find('requests', id), eu = S.userForEmp(r2.engineer);
          if (rnd() < 0.04) { run(t2, eu ? eu.userId : teamOf(r2.branch), function () { return S.act.returnUnused({ id: id, remarks: 'Fault traced to battery – spare not needed' }); }); return; }
          var res = run(t2, eu && rnd() < 0.75 ? eu.userId : teamOf(r2.branch), function () {
            return S.act.recordReplacement({ id: id, receivedDate: r2.engReceivedDate || r2.issueDate, installDate: dstr(t2), closureRemark: pick(['UPS tested on load, OK', 'Replaced and observed 2 h – working', 'Output normal, alarm cleared']), customerSignoff: pick(['Branch Manager', 'Site in-charge', 'ATM custodian', 'Facility executive']) });
          });
          if (res && res.fltIds) res.fltIds.forEach(function (fid) { returnFlow(t2 + days(rnd() < 0.12 ? 6 + rnd() * 14 : 0.8 + rnd() * 5), fid); });
        }
      });
    }
    function returnFlow(t, fid) {
      at(t, function (tt) {
        var f = S.find('faulty', fid); if (!f) return;
        var hasTrce = S.branchHasTrce(f.branch), toHO = !hasTrce || rnd() < 0.05, eu = S.userForEmp(f.engineer);
        var ok = run(tt, eu && rnd() < 0.6 ? eu.userId : teamOf(f.branch), function () {
          return S.act.submitFaultyReturn({ id: fid, oldSerial: 'PS' + ri(1900000, 2399999), returnDate: dstr(tt), condition: pick(S.FAULT_CONDITIONS.slice(0, 5)), returnTo: toHO ? 'HO' : 'BRANCH', courier: toHO ? pick(COURIERS) : '', docketNo: toHO ? String(ri(10000000, 99999999)) : '' });
        });
        if (!ok) return;
        if (toHO) hoReceipt(tt + days(2 + rnd() * 3), fid);
        else at(tt + days(0.4 + rnd() * 1.5), function (t2) {
          if (run(t2, trceOf(f.branch), function () { return S.act.receiveFaulty({ id: fid, receivedDate: dstr(t2) }); })) branchRepair(t2 + days(0.5 + rnd() * 3.5), fid);
        });
      });
    }
    // 1–3 components from the repairer's own stock (training)
    function partsFor() {
      var o = S.compOwnerOfUser && S.compOwnerOfUser(S.session.user); if (!o || o === HO || rnd() < 0.25) return [];
      var have = (st.componentMaster || []).filter(function (c) { return S.compRow(o, c.code).AVL > 0; });
      var n = Math.min(have.length, 1 + Math.floor(rnd() * 3)), out = [];
      for (var i = 0; i < n; i++) { var c = have.splice(Math.floor(rnd() * have.length), 1)[0]; out.push({ code: c.code, qty: Math.min(S.compRow(o, c.code).AVL, 1 + Math.floor(rnd() * 3)) }); }
      return out;
    }
    function branchRepair(t, fid) {
      at(t, function (tt) {
        var f = S.find('faulty', fid), tr = trceOf(f.location);
        if (!run(tt, tr, function () { return S.act.startRepair({ id: fid }); })) return;
        at(tt + days(0.5 + rnd() * 4.5), function (t2) {
          var good = rnd() < 0.7;
          var ok = run(t2, tr, function () {
            return S.act.repairOutcome(good ? { id: fid, outcome: 'REPAIRED', parts: partsFor(), findings: pick(['Output stage shorted', 'Driver section failed', 'Bulk capacitor bulged', 'Dry solder on connector']), components: pick(['Replaced MOSFET pair', 'Replaced fuse + driver IC', 'Re-soldered connector', 'Replaced electrolytic caps', 'Firmware re-flashed']), cost: ri(80, 650), remarks: 'Tested on load 2 h' }
              : { id: fid, outcome: 'NOT_REPAIRABLE', courier: pick(COURIERS), docketNo: String(ri(10000000, 99999999)), remarks: pick(['Track damage on multilayer PCB', 'DSP not responding – needs JTAG', 'IGBT short, driver section burnt']) });
          });
          if (ok && !good) hoReceipt(t2 + days(2.5 + rnd() * 3), fid);
          if (ok && good) at(t2 + days(1 + rnd() * 5), function (t3) {
            var r = S.stockRow(f.location, f.spare);
            if (r.REP_TRCE > 0) run(t3, tr, function () { return S.act.handoverRepaired({ spare: f.spare, qty: r.REP_TRCE, remarks: 'Handover to branch store' }); });
          });
        });
      });
    }
    function hoReceipt(t, fid) {
      at(t, function (tt) {
        var eng = trceEng();
        if (!run(tt, hoTrce(), function () { return S.act.receiveFaulty({ id: fid, receivedDate: dstr(tt), assignTo: rnd() < 0.7 ? eng : '' }); })) return;
        var f = S.find('faulty', fid);
        if (!f.assignedTo) at(tt + days(0.5 + rnd() * 2), function (t2) { run(t2, hoTrce(), function () { return S.act.assignRepair({ id: fid, engineer: eng }); }); });
        hoRepair(tt + days(1 + rnd() * 4), fid, true);
      });
    }
    function hoRepair(t, fid, allowScrap, tries) {
      at(t, function (t2) {
        var who = function () { var f = S.find('faulty', fid); return f && f.assignedTo; };
        var f0 = S.find('faulty', fid);
        if (f0 && f0.status === 'AWAITING_REPAIR' && !f0.assignedTo && (tries || 0) > 2) run(t2, hoTrce(), function () { return S.act.assignRepair({ id: fid, engineer: trceEng() }); });
        if (!run(t2, who(), function () { return S.act.startRepair({ id: fid }); })) { if ((tries || 0) < 12) hoRepair(t2 + days(1), fid, allowScrap, (tries || 0) + 1); return; }
        at(t2 + days(2 + rnd() * 6), function (t3) {
          var x = rnd();
          var res = run(t3, who(), function () {
            if (x < 0.8 || !allowScrap) return S.act.repairOutcome({ id: fid, outcome: 'REPAIRED', parts: partsFor(), findings: pick(['IGBT pair failed', 'Gate driver IC dead', 'SMPS transformer open', 'Fan seized, heat damage']), components: 'Component-level repair', cost: ri(300, 1400), remarks: 'Burn-in 8 h passed' });
            return S.act.repairOutcome({ id: fid, outcome: 'SCRAP', remarks: pick(['Multilayer board delaminated – beyond economic repair', 'Obsolete DSP, no replacement IC', 'Fire damage']) });
          });
          if (!res) return;
          if (!res.scrapId) at(t3 + days(0.5 + rnd() * 2), function (t4) {
            var f = S.find('faulty', fid), q = S.heldWithTrce(HO, f.spare);
            var hv = q > 0 && run(t4, who(), function () { return S.act.handoverRepaired({ spare: f.spare, qty: q, remarks: 'Handed over to HO TRCE store' }); });
            if (hv && hv.id) at(t4 + days(0.3 + rnd()), function (t5) { run(t5, hoTrce(), function () { return S.act.receiveHandover({ id: hv.id, receivedDate: S.todayStr() }); }); });
          });
          if (res.scrapId) at(t3 + days(2 + rnd() * 6), function (t4) {
            var approve = rnd() < 0.9;
            run(t4, adminId(), function () { return approve ? S.act.scrapDecision({ id: res.scrapId, decision: 'APPROVE', remarks: 'Beyond economic repair' }) : S.act.scrapDecision({ id: res.scrapId, decision: 'REJECT', remarks: 'Try board-level replacement' }); });
            if (!approve) hoRepair(t4 + days(2 + rnd() * 4), fid, false);
          });
        });
      });
    }

    var dayCount = Math.floor((end - start) / days(1));
    for (var d = 0; d <= dayCount; d++) {
      (function (d) {
        var dayStart = start + days(d), dow = new Date(dayStart).getDay();
        if (dow === 0) return;
        active.forEach(function (b, bi) {
          var load = 0.18 + (bi % 3) * 0.06, n = rnd() < load ? (rnd() < 0.25 ? 2 : 1) : 0;
          for (var k = 0; k < n; k++) {
            at(dayStart + days(rnd() * 0.35), function (tt) {
              var sc = wpick(weights), cat = wpick({ 'ATM': 40, 'NON-ATM': 35, 'Dealer / Channel Partner': 15, 'OEM': 10 });
              var who = rnd(), raiser = who < 0.35 ? pick(engUsers(b.code)).userId : who < 0.5 ? helpdesk() : teamOf(b.code);
              var res = run(tt, raiser, function () {
                return S.act.raiseRequest({ attachment: 'data:image/png;base64,iVBORw0KGgo=', attachmentName: 'photo.png',  branch: b.code, callNo: 'CRM' + (ticket++), customer: pick(CUSTOMERS[cat]), customerCategory: cat, address: b.name + ' ' + pick(['Main Road', 'Station Road', 'Industrial Area', 'MG Road']),
                  siteId: 'SITE-' + b.code.replace(/[^A-Z]/g, '').slice(0, 3) + '-' + ri(1000, 9999), atmId: cat === 'ATM' ? 'T' + ri(1000000, 9999999) : '', productSerial: 'PU' + ri(1800000, 2399999), requiredFor: 'UPS',
                  spare: sc, qty: rnd() < 0.1 ? 2 : 1, reason: pick(REASONS), priority: rnd() < 0.15 ? 'P1' : rnd() < 0.5 ? 'P2' : 'P3',
                  returnable: rnd() < 0.88 ? 'Yes' : 'No' });
              });
              if (!res) return;
              if (res.status === 'BR_APPROVED') issueFlow(tt + days(0.2 + rnd() * 1.3), res.id);
              else hoFlow(tt + days(0.1 + rnd() * 0.9), res.id, 0);
            });
          }
        });
        // HO replenishment when a fast mover runs low
        at(dayStart + days(0.05), function (tt) {
          movers.forEach(function (sc) {
            var av = S.available(HO, sc).total, key = '_sim_grn_' + sc;
            if (av < 3 && tt - (st.meta[key] || 0) > days(15)) {
              st.meta[key] = tt;
              at(tt + days(5 + rnd() * 10), function (t2) {
                run(t2, hoTrce(), function () { return S.act.receiveNew({ spare: sc, qty: 20, vendor: pick(['EAST Group – OEM supply', 'Prostarm Manufacturing – Navi Mumbai']), invoiceNo: 'INV/' + ri(10000, 99999), invoiceDate: dstr(t2) }); });
              });
            }
          });
        });
        if (new Date(dayStart).getDate() === 28) {
          at(dayStart + days(0.3), function (tt) {
            var ids = st.scrap.filter(function (s) { return s.status === 'APPROVED'; }).map(function (s) { return s.id; });
            if (ids.length) run(tt, adminId(), function () { return S.act.disposeScrap({ ids: ids, vendor: 'Authorised e-waste recycler (CPCB reg.)' }); });
          });
        }
      })(d);
    }
    /* Components Inventory (training): HO TRCE sets up 12 components, inwards stock monthly, transfers to every
       Central TRCE engineer and the Branch TRCE of the active branches; recipients confirm (now and then short);
       repairs above use parts from the repairer's own stock. */
    var COMPS = [['MOSFET IRFP460', 'MOSFET', 'IRFP460', 'Vishay', '500 V 20 A TO-247', 85, 60, 6], ['IGBT FGH40N60', 'IGBT', 'FGH40N60SMD', 'onsemi', '600 V 40 A', 145, 40, 4], ['Capacitor 4700 µF 63 V', 'Capacitor', 'EKMH630', 'Nippon Chemi-Con', 'Electrolytic, 105 °C', 45, 80, 8],
      ['Capacitor 0.1 µF 1 kV film', 'Capacitor', 'MKP-104', 'EPCOS', 'Polypropylene film', 18, 100, 10], ['Resistor 10 Ω 2 W', 'Resistor', 'MO-2W-10R', 'Vishay', 'Metal oxide', 3, 200, 20], ['Fuse 10 A glass', 'Fuse', 'F10A-250V', 'Littelfuse', '5 × 20 mm, fast', 6, 150, 15],
      ['Relay 12 V 30 A', 'Relay', 'JQX-15F', 'Omron', 'SPDT, 12 V coil', 60, 40, 4], ['Diode UF5408', 'Diode', 'UF5408', 'Vishay', '3 A 1000 V fast', 5, 200, 20], ['Gate driver IC IR2110', 'Driver IC', 'IR2110PBF', 'Infineon', 'High / low side driver', 190, 30, 3],
      ['Cooling fan 80 mm 12 V', 'Cooling Fan', 'EC8025', 'Sunon', '80 × 80 × 25, ball bearing', 140, 40, 4], ['PCB connector 4-pin', 'PCB Connector', 'KF2510-4P', 'Molex', '2.54 mm pitch', 4, 300, 30], ['Ferrite transformer EE25', 'Transformer', 'EE25-SMPS', 'TDK', 'SMPS auxiliary', 210, 20, 2]];
    var SUPPLIERS = ['Om Electronics, Lamington Road', 'Bombay Electronic Traders', 'Element14 India'];
    var holders = function () { return S.compRecipients().filter(function (x) { return x.role === 'TRCE_ENGINEER' || active.some(function (b) { return b.code === x.branch; }); }); };
    if (S.compRecipients) at(start + days(1.2), function (tt) {
      run(tt, hoTrce(), function () { COMPS.forEach(function (c) { S.act.saveComponent({ isNew: true, rec: { name: c[0], category: c[1], partNo: c[2], manufacturer: c[3], spec: c[4], uom: 'Nos', unitPrice: c[5], minStock: c[6], minStockUser: c[7] } }); }); return true; });
    });
    for (var cm = 0; cm < (S.compRecipients ? 6 : 0); cm++) (function (k) {
      at(start + days(1.5 + k * 30), function (tt) {
        run(tt, hoTrce(), function () {
          return S.act.compInward({ date: dstr(tt), supplier: pick(SUPPLIERS), invoiceNo: 'INV/C/' + ri(1000, 9999), remarks: k ? 'Monthly top-up' : 'Opening component stock',
            lines: (st.componentMaster || []).map(function (c, i) { return { code: c.code, qty: Math.round(COMPS[i][6] * (k ? 0.9 + rnd() * 0.6 : 2.5)), unitPrice: Math.round(c.unitPrice * (0.95 + rnd() * 0.1) * 100) / 100 }; }) });
        });
      });
      at(start + days(3 + k * 30), function (tt) {
        holders().forEach(function (hd, j) {
          var lines = (st.componentMaster || []).filter(function () { return rnd() < 0.55; }).map(function (c, i) { return { code: c.code, qty: Math.max(1, Math.round(COMPS[st.componentMaster.indexOf(c)][7] * (0.8 + rnd() * 1.4))) }; })
            .filter(function (l) { return S.compRow(HO, l.code).AVL >= l.qty * 2; });
          if (!lines.length) return;
          var tr = run(tt + j * 600000, hoTrce(), function () { return S.act.compTransfer({ to: hd.owner, lines: lines, courier: hd.role === 'TRCE_ENGINEER' ? 'Hand carry' : pick(COURIERS.slice(0, 4)), docketNo: hd.role === 'TRCE_ENGINEER' ? '' : String(ri(10000000, 99999999)) }); });
          if (!tr) return;
          at(tt + days(hd.role === 'TRCE_ENGINEER' ? 0.2 : 1.5 + rnd() * 3), function (t2) {
            var u = hd.owner.indexOf('U:') === 0 ? hd.owner.slice(2) : (byRole('BRANCH_TRCE', hd.branch)[0] || {}).userId;
            var t = S.find('componentTransfers', tr.id), short = rnd() < 0.06;
            run(t2, u, function () { return S.act.compReceive({ id: tr.id, receiptDate: dstr(t2), received: short ? { 0: Math.max(0, t.lines[0].qty - 1) } : {}, closeShort: short, remarks: short ? '1 unit missing from the packet' : 'Received OK' }); });
          });
        });
      });
      at(start + days(20 + k * 30), function (tt) {   // HO TRCE resolves open shortages
        (st.componentAdjustments || []).filter(function (a) { return a.type === 'SHORTAGE' && a.status === 'OPEN'; }).forEach(function (a) {
          run(tt, hoTrce(), function () { return S.act.compResolveShort({ id: a.id, resolution: pick(['WRITE_OFF', 'RECOVERED']), remarks: 'Checked with courier / packing list' }); });
        });
      });
    })(cm);
    var guard = 0, ev;
    while ((ev = Q.pop()) && guard++ < 300000) { if (ev.t > end) continue; ev.fn(ev.t); }

    // a few open calls so branches have something to request against today
    var tNow = end - 3600000;
    active.slice(0, 6).forEach(function (b) {
      for (var k = 0; k < 2; k++) {
        var no = 'CRM' + (ticket++), cat = pick(S.CUSTOMER_CATEGORY);
        st.calls.push({ id: 'CALL-' + no, ticketNo: no, customer: pick(CUSTOMERS[cat]), customerCategory: cat, address: b.name, siteId: 'SITE-' + ri(1000, 9999), atmId: cat === 'ATM' ? 'T' + ri(1000000, 9999999) : '', upsModel: '', serialNo: 'PU' + ri(1800000, 2399999), complaint: pick(REASONS), openDate: dstr(tNow - days(k)), closeDate: '', branch: b.code, status: 'Open', source: 'CRM' });
      }
    });
    // a few requests waiting for HO today (spares the branch does not hold)
    active.slice(0, 4).forEach(function (b, i) {
      var sc = movers.filter(function (m) { return !S.available(b.code, m).total && S.available(HO, m).total > 2; })[i];
      if (!sc) return;
      run(tNow - 3600000 * (6 - i), teamOf(b.code), function () {
        var cat = pick(S.CUSTOMER_CATEGORY);
        return S.act.raiseRequest({ attachment: 'data:image/png;base64,iVBORw0KGgo=', attachmentName: 'photo.png',  callNo: 'CRM' + (ticket++), customer: pick(CUSTOMERS[cat]), customerCategory: cat, address: b.name, siteId: 'SITE-' + ri(1000, 9999), atmId: cat === 'ATM' ? 'T' + ri(1000000, 9999999) : '', productSerial: 'PU' + ri(1800000, 2399999), requiredFor: 'UPS',
          spare: sc, qty: 1, reason: pick(REASONS), priority: ['P1', 'P2', 'P2', 'P3'][i], returnable: 'Yes' });
      });
    });
    // and some work waiting at branch stores today: one reserved request to issue, one spare with an engineer
    active.filter(function (b) { return ['WB-Kolkata', 'KN-Bangalore', 'BH-Patna'].indexOf(b.code) >= 0; }).forEach(function (b) {
      movers.filter(function (m) { return S.available(b.code, m).total > 0; }).slice(0, 2).forEach(function (sc, k) {
        var cat = pick(S.CUSTOMER_CATEGORY);
        var res = run(tNow - 3600000 * (4 - k), teamOf(b.code), function () {
          return S.act.raiseRequest({ attachment: 'data:image/png;base64,iVBORw0KGgo=', attachmentName: 'photo.png',  callNo: 'CRM' + (ticket++), customer: pick(CUSTOMERS[cat]), customerCategory: cat, address: b.name, siteId: 'SITE-' + ri(1000, 9999), atmId: cat === 'ATM' ? 'T' + ri(1000000, 9999999) : '', productSerial: 'PU' + ri(1800000, 2399999), requiredFor: 'UPS',
            spare: sc, qty: 1, reason: pick(REASONS), priority: k ? 'P2' : 'P1', returnable: 'Yes' });
        });
        if (res && k === 1) run(tNow - 1800000, teamOf(b.code), function () { return S.act.issueSpare({ id: res.id, replacementType: 'FOC', engineer: engUsers(b.code)[0].empId, issueDate: dstr(tNow) }); });
      });
    });
    Object.keys(st.meta).forEach(function (k) { if (k.indexOf('_sim_') === 0) delete st.meta[k]; });
    var cutoff = new Date(end - days(2)).toISOString();
    st.notifications.forEach(function (n) { if (n.ts < cutoff) { n.status = 'SENT'; n.readBy = n.toUsers.slice(); } });
    if (st.notifications.length > 600) st.notifications = st.notifications.slice(-600);
    st.activity = [];
    if (Object.keys(failures).length && window.SIMS_DEBUG) console.log('Training simulation – actions refused:', failures);
    S.seed.failures = failures;
    S.clock.set(null);
    S.session.user = null;
  }

  function mastersOnly() { S.state().meta.sample = false; masters(); S.session.user = null; }

  S.seed = { build: build, live: live, mastersOnly: mastersOnly, COURIERS: COURIERS };
})();
