/* =====================================================================
   SIMS core – data model, workflow engine, audit trail
   Every action validates, mutates state, writes immutable hash-chained
   transactions and hands a change set to the active backend adapter.
   If anything throws, all mutations of that action are rolled back.
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS = window.SIMS || {};
  var C = window.SIMS_CONFIG;
  var HO = C.hoLocation || 'HO';
  /* Three independent HO TRCE spare inventories (release 1.2). Mumbai keeps the internal code HO – every record and
     balance made before 1.2 belongs to it unchanged – and is shown as HO-MUM. Pune and Ahmedabad start at zero. */
  S.HO_SITES = (C.hoLocations || [{ code: HO, id: 'HO-MUM', city: 'Mumbai' }, { code: 'HO-PUN', id: 'HO-PUN', city: 'Pune' }, { code: 'HO-AMD', id: 'HO-AMD', city: 'Ahmedabad' }]);
  S.HO_LOCS = S.HO_SITES.map(function (x) { return x.code; });
  S.hoSite = function (l) { for (var i = 0; i < S.HO_SITES.length; i++) if (S.HO_SITES[i].code === l || S.HO_SITES[i].id === l) return S.HO_SITES[i]; return null; };
  S.isHO = function (l) { return !!l && S.HO_LOCS.indexOf(l) >= 0; };
  S.normLoc = function (l) { var x = S.hoSite(l); return x ? x.code : l; };          // HO-MUM → HO
  S.locCode = function (l) { var x = S.hoSite(l); return x ? x.id : l; };            // HO → HO-MUM (screens, Excel)
  S.hoName = function (l) { var x = S.hoSite(l); return x ? 'HO TRCE – ' + x.city : l; };
  // the HO location of an HO-side user (HO TRCE, Spare Dispatcher, TRCE engineer): their branch in users.json; anything else → Mumbai
  S.hoLocOf = function (U) { var b = U && S.normLoc(U.branch); return S.isHO(b) ? b : HO; };
  S.isMumbai = function (U) { return S.hoLocOf(U) === HO; };
  // HO TRCE Head (users.json trceHead): works for all three HO locations – approves, inwards spares and components anywhere
  S.isTrceHead = function (U) { return !!U && U.role === 'HO_TRCE' && (U.trceHead === true || /^(yes|true|y|1)$/i.test(String(U.trceHead || ''))); };
  // every HO location an HO-side user works for: their own (branch) + users.json hoLocs ('HO-MUM,HO-PUN' or 'ALL'); HO Admin all
  S.hoLocsOf = function (U) {
    if (!U) return [];
    if (U.role === 'HO_ADMIN' || S.isTrceHead(U)) return S.HO_LOCS.slice();
    var own = S.hoLocOf(U), list = [own];
    if (['HO_TRCE', 'SPARE_DISPATCHER', 'TRCE_ENGINEER'].indexOf(U.role) < 0) return list;
    var parts = Array.isArray(U.hoLocs) ? U.hoLocs : String(U.hoLocs || '').split(/[,;\/\s]+/);
    if (parts.some(function (x) { return String(x).trim().toUpperCase() === 'ALL'; })) return S.HO_LOCS.slice();
    parts.forEach(function (x) { var l = S.normLoc(String(x).trim().toUpperCase()); if (S.isHO(l) && list.indexOf(l) < 0) list.push(l); });
    return S.HO_LOCS.filter(function (l) { return list.indexOf(l) >= 0; });
  };
  S.worksAt = function (U, loc) { return !!U && (U.role === 'HO_ADMIN' || S.hoLocsOf(U).indexOf(loc) >= 0); };
  S.multiHo = function (U) { return S.hoLocsOf(U).length > 1; };
  // where a user may inward (GRN, opening stock, components): HO Admin and the HO TRCE Head every HO location; other HO TRCE their own
  S.inwardLocs = function (U) { if (!U) return []; return U.role === 'HO_ADMIN' || S.isTrceHead(U) ? S.HO_LOCS.slice() : [S.hoLocOf(U)]; };
  S.hoNames = function (locs) { return locs.map(S.hoName).join(', ').replace(/, HO TRCE – /g, ' / '); };

  /* ---------------- vocabularies ---------------- */
  S.ROLES = { HO_ADMIN: 'HO Admin', HO_TRCE: 'HO TRCE', SPARE_DISPATCHER: 'Spare Dispatcher', TRCE_ENGINEER: 'TRCE Engineer (Central)', HELPDESK: 'Helpdesk', BRANCH_TRCE: 'Branch TRCE', BRANCH_TEAM: 'Branch Team', ENGINEER: 'Engineer' };
  // HO-level roles (location HO): see every branch, act from Head Office
  S.HO_ROLES = ['HO_ADMIN', 'HO_TRCE', 'SPARE_DISPATCHER'];
  S.SPARE_WORKING = ['Working', 'Not working'];
  S.COURIERS = ['Delhivery', 'Blue Dart', 'DTDC', 'Royale Express & Logistics', 'By Local Transport (Bus/Cab)', 'Hand carry', 'Others'];
  S.CUSTOMER_CATEGORY = ['ATM', 'NON-ATM', 'Dealer / Channel Partner', 'OEM'];
  S.REQUIRED_FOR = ['UPS', 'SERVO', 'IT', 'Inverter', 'Solar', 'Railways Project'];
  S.REPLACEMENT_TYPE = ['FOC', 'Chargeable'];
  // HO TRCE dispatch: to the Branch Team (branch receives, then issues) or straight to the engineer / end user (engineer confirms receipt)
  S.DELIVER_TO = { BRANCH: 'Branch', ENGINEER: 'Engineer (direct)', END_USER: 'End user (direct)', CUSTOMER: 'Direct customer (handover · no installation)' };
  // Installation required = No (e.g. a spare for a dealer): no engineer, no installation, no faulty return – handed over to the customer, request closed
  S.noInstall = function (r) { return !!r && r.installation === 'No'; };
  S.isDirect = function (r) { return !!r && (r.deliverTo === 'ENGINEER' || r.deliverTo === 'END_USER'); };
  S.HO = HO;
  // approved by HO TRCE, waiting for the Spare Dispatcher (PENDING_DISPATCH; HO_APPROVED / PARTIAL on records made before the dispatcher role)
  S.DISPATCH_WAIT = ['PENDING_DISPATCH', 'HO_APPROVED', 'PARTIAL'];
  S.awaitingDispatch = function (r) { return !!r && S.DISPATCH_WAIT.indexOf(r.status) >= 0; };

  // Quantity buckets held per location × spare
  S.BUCKETS = {
    NEW_AVL: { ledger: 'NEW', label: 'Available' },
    NEW_RSV: { ledger: 'NEW', label: 'Reserved' },
    NEW_TRN: { ledger: 'NEW', label: 'In Transit' },
    REP_AVL: { ledger: 'REPAIRED', label: 'Available' },
    REP_RSV: { ledger: 'REPAIRED', label: 'Reserved' },
    REP_TRN: { ledger: 'REPAIRED', label: 'In Transit' },
    REP_TRCE: { ledger: 'REPAIRED', label: 'With TRCE (not handed over)' }
  };
  S.BUCKET_KEYS = Object.keys(S.BUCKETS);
  S.LEDGER = { NEW: 'New', REPAIRED: 'Repaired', FAULTY: 'Faulty', SCRAP: 'Scrap', ENGINEER: 'With engineer', CUSTOMER: 'Customer site', VENDOR: 'Supplier', WRITE_OFF: 'Write-off', ADJUSTMENT: 'Adjustment', OPENING: 'Opening balance', COMPONENT: 'Component', CONSUMED: 'Consumed in repair' };

  S.PRIORITY = { P1: 'P1 · Critical (site down)', P2: 'P2 · High', P3: 'P3 · Normal' };

  S.REQ_STATUS = {
    BR_APPROVED: { label: 'Approved · Branch stock', tone: 'ok' },
    PENDING_HO: { label: 'Pending HO Approval', tone: 'warn' },
    PENDING_DISPATCH: { label: 'Approved by HO – Pending Dispatch', tone: 'info' },   // HO TRCE approved (fully or partly); the Spare Dispatcher ships it
    HO_APPROVED: { label: 'Approved by HO – Pending Dispatch', tone: 'info' },        // before Nov 2026: same meaning, kept for old records
    PARTIAL: { label: 'Partially approved – Pending Dispatch', tone: 'info' },        // display key for a partial approval, and old records
    REJECTED: { label: 'Rejected', tone: 'crit' },
    DISPATCHED: { label: 'Dispatched', tone: 'info' },
    DELIVERED: { label: 'Delivered · Ready to issue', tone: 'ok' },
    ISSUED: { label: 'Issued to engineer', tone: 'info' },
    ENG_TRANSIT: { label: 'Dispatched to engineer', tone: 'info', display: true },   // ISSUED, sent by HO straight to the engineer / end user, not yet received (display only)
    ENG_RECEIVED: { label: 'Received by engineer', tone: 'info', display: true },   // ISSUED + receipt confirmed (display only)
    INSTALLED: { label: 'Spare Replaced · faulty pending', tone: 'warn' },
    CLOSED: { label: 'Closed', tone: 'mute' },
    CANCELLED: { label: 'Cancelled', tone: 'mute' }
  };
  S.FLT_STATUS = {
    PENDING_RETURN: { label: 'Pending Faulty Return', tone: 'warn' },
    RETURN_SUBMITTED: { label: 'Returned · Awaiting TRCE receipt', tone: 'info' },
    IN_TRANSIT_HO: { label: 'Sent To HO', tone: 'info' },
    AWAITING_REPAIR: { label: 'Awaiting Repair', tone: 'warn' },
    REPAIR_IN_PROGRESS: { label: 'Repair In Progress', tone: 'info' },
    REPAIRED: { label: 'Repaired', tone: 'ok' },
    SCRAP_RECOMMENDED: { label: 'Scrap Recommended', tone: 'crit' },
    SCRAPPED: { label: 'Scrapped', tone: 'mute' }
  };
  S.SCR_STATUS = {
    APPROVAL_PENDING: { label: 'Approval Pending', tone: 'warn' },
    APPROVED: { label: 'Approved', tone: 'info' },
    DISPOSED: { label: 'Disposed', tone: 'mute' },
    REJECTED: { label: 'Rejected · back to repair', tone: 'crit' }
  };
  S.ADJ_STATUS = {
    PENDING: { label: 'Pending HO Admin', tone: 'warn' },
    APPROVED: { label: 'Approved', tone: 'ok' },
    REJECTED: { label: 'Rejected', tone: 'crit' }
  };
  S.DSP_STATUS = {
    IN_TRANSIT: { label: 'In Transit', tone: 'info' },
    RECEIVED: { label: 'Received', tone: 'ok' },
    RECEIVED_SHORT: { label: 'Received short', tone: 'crit' },
    DELIVERED_CUSTOMER: { label: 'Sent to customer (handover)', tone: 'ok' }   // Installation required = No, dispatched by HO straight to the customer / dealer
  };
  S.FAULT_CONDITIONS = ['Physically OK – electrically faulty', 'Burnt / charred', 'Physically damaged', 'Water / moisture damage', 'Components missing', 'Not tested'];
  S.CALL_STATUS = ['Open', 'Spare Requested', 'Spare Installed', 'Spare Handed Over', 'Closed'];

  /* ---------------- clock ---------------- */
  S.clock = {
    fixed: null,
    now: function () { return this.fixed ? new Date(this.fixed.getTime()) : new Date(); },
    set: function (d) { this.fixed = d ? new Date(d) : null; }
  };
  function now() { return S.clock.now(); }
  function iso(d) { return (d || now()).toISOString(); }
  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function yymm(d) { return pad(d.getFullYear() % 100, 2) + pad(d.getMonth() + 1, 2); }
  S.daysBetween = function (a, b) { return Math.floor((new Date(b) - new Date(a)) / 86400000); };
  S.todayStr = function () { var d = now(); return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); };

  /* ---------------- state ---------------- */
  var st = null;
  S.emptyState = function () {
    return {
      meta: { schema: 1, seq: {}, lastHash: 'GENESIS', createdAt: iso(), notified: {}, sample: false },
      branches: [], spares: [], employees: [], calls: [],
      stock: {},
      requests: [], dispatches: [], grns: [], faulty: [], scrap: [], adjustments: [], recons: [], handovers: [],
      // Components Inventory (independent of spare stock): per-owner balances + documents
      componentMaster: [], componentStock: {}, componentInwards: [], componentTransfers: [], componentReceipts: [], componentConsumption: [], componentAdjustments: [], repairJobs: [],
      txns: [], activity: [], notifications: []
    };
  };
  S.state = function () { return st; };
  S.setState = function (s) { st = s; };

  /* ---------------- events ---------------- */
  var listeners = {};
  S.on = function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); };
  S.emit = function (ev, data) { (listeners[ev] || []).forEach(function (f) { try { f(data); } catch (e) { console.error(e); } }); };

  /* ---------------- session ---------------- */
  S.session = { user: null };
  var SYSTEM = { userId: 'SYSTEM', name: 'System scheduler', role: 'SYSTEM', branch: HO };

  /* ---------------- errors ---------------- */
  function SimsError(msg) { var e = new Error(msg); e.sims = true; return e; }
  S.Error = SimsError;
  function need(cond, msg) { if (!cond) throw SimsError(msg); }
  function int(v) { var n = Number(v); return isFinite(n) ? Math.round(n) : NaN; }
  function str(v) { return v === undefined || v === null ? '' : String(v).trim(); }

  /* ---------------- transaction context (undo + change set) ---------------- */
  var tx = null;
  function begin() { tx = { changes: [], undo: [], guard: { once: [], moves: [], need: [], give: [], drop: [] } }; }
  function track(change, undo) { if (tx) { tx.changes.push(change); tx.undo.push(undo); } }
  /* Server-side guard (flow SIMS-02 checks it before saving the change set):
       once – keys that may be used only once (no double dispatch / receipt / consumption, even from two browsers)
       moves – component stock deltas; SharePoint keeps the authoritative balance and refuses a negative one
       need / give / drop – tokens: an approval gives one, the dispatch needs (and uses) it */
  function guard(kind, v) { if (tx) tx.guard[kind].push(v); }
  function guardMeta(name) {
    var g = tx.guard, out = { act: name };
    ['once', 'moves', 'need', 'give', 'drop'].forEach(function (k) { if (g[k].length) out[k] = g[k]; });
    return out;
  }

  function find(coll, id) {
    var arr = st[coll];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  S.find = find;

  function insert(coll, rec) {
    var arr = st[coll];
    arr.push(rec);
    track({ op: 'upsert', coll: coll, id: rec.id, rec: rec }, function () { var j = arr.indexOf(rec); if (j >= 0) arr.splice(j, 1); });
    return rec;
  }
  function update(coll, id, patch) {
    var arr = st[coll], i = -1;
    for (var k = 0; k < arr.length; k++) if (arr[k].id === id) { i = k; break; }
    need(i >= 0, coll + ' record ' + id + ' not found.');
    var prev = arr[i], next = Object.assign({}, prev, patch);
    arr[i] = next;
    track({ op: 'upsert', coll: coll, id: id, rec: next }, function () { var j = arr.indexOf(next); if (j >= 0) arr[j] = prev; });
    return next;
  }
  function history(coll, id, action, remarks, U) {
    var rec = find(coll, id);
    var h = (rec.history || []).concat([{ ts: iso(), user: (U || S.session.user || SYSTEM).userId, name: (U || S.session.user || SYSTEM).name, action: action, remarks: remarks || '' }]);
    return update(coll, id, { history: h });
  }
  function setMeta(key, val) {
    var prev = st.meta[key];
    st.meta[key] = val;
    track({ op: 'meta', key: key, value: val }, function () { st.meta[key] = prev; });
  }
  function setMetaMap(map, key, val) {
    var m = st.meta[map] = st.meta[map] || {}, prev = m[key];
    if (val === undefined) delete m[key]; else m[key] = val;
    track({ op: 'metaMap', map: map, key: key, value: val }, function () { if (prev === undefined) delete m[key]; else m[key] = prev; });
  }

  // Multi-user (Power Automate) mode: each user numbers documents in their own series
  // (REQ-2611-<userId>-0003) so two browsers working at once can never issue the same number.
  function idTag() {
    if (C.backend !== 'powerautomate') return '';
    var U = S.session.user || SYSTEM;
    if (U.role === 'SYSTEM') return 'S' + ((S.session.sweepBy && S.session.sweepBy.empId) || 'YS');
    return U.empId || U.userId;
  }
  S.idTag = idTag;
  function nextId(prefix) {
    var ym = yymm(now()), tag = idTag(), key = prefix + ym + (tag ? '-' + tag : '');
    var seq = st.meta.seq, prev = seq[key] || 0;
    seq[key] = prev + 1;
    track({ op: 'seq', key: key, value: prev + 1 }, function () { if (prev) seq[key] = prev; else delete seq[key]; });
    return prefix + '-' + ym + (tag ? '-' + tag : '') + '-' + pad(prev + 1, prefix === 'TXN' ? 5 : 4);
  }
  S.nextIdPreview = function (prefix) { var ym = yymm(now()); return prefix + '-' + ym + '-' + pad((st.meta.seq[prefix + ym] || 0) + 1, 4); };

  /* ---------------- masters lookup ---------------- */
  S.spare = function (code) { for (var i = 0; i < st.spares.length; i++) if (st.spares[i].code === code) return st.spares[i]; return null; };
  S.branch = function (code) { for (var i = 0; i < st.branches.length; i++) if (st.branches[i].code === code) return st.branches[i]; return null; };
  S.employee = function (id) { for (var i = 0; i < st.employees.length; i++) if (st.employees[i].empId === id) return st.employees[i]; return null; };
  S.call = function (no) { for (var i = 0; i < st.calls.length; i++) if (st.calls[i].ticketNo === no) return st.calls[i]; return null; };
  S.locName = function (loc) {
    if (S.isHO(loc)) return S.hoName(loc);
    if (loc === 'SITE') return 'Customer site';
    if (loc === 'ENGR') return 'With engineer';
    if (loc === 'VENDOR') return 'Supplier / vendor';
    var b = S.branch(loc); return b ? b.name : loc;
  };
  // locations whose spare stock a user may see: HO Admin all; HO TRCE its own HO location + the branches;
  // Spare Dispatcher / TRCE engineer their HO location; branch users their branch
  S.visibleLocs = function (U) {
    U = U || S.session.user; if (!U) return [];
    if (U.role === 'HO_ADMIN') return S.locations();
    if (U.role === 'HO_TRCE') return S.hoLocsOf(U).concat(S.locations().filter(function (l) { return !S.isHO(l); }));
    if (LOC_ROLES.indexOf(U.role) >= 0) return S.hoLocsOf(U);
    if (U.role === 'HELPDESK') return S.locations().filter(function (l) { return !S.isHO(l); }).concat([HO]);
    return [U.branch];
  };
  S.spareName = function (code) { var s = S.spare(code); return s ? s.desc : code; };
  S.locations = function () { return S.HO_LOCS.concat(st.branches.filter(function (b) { return b.active !== false; }).map(function (b) { return b.code; })); };

  /* ---------------- stock ---------------- */
  function zeroRow() { var r = {}; S.BUCKET_KEYS.forEach(function (k) { r[k] = 0; }); return r; }
  function row(loc, sc) {
    st.stock[loc] = st.stock[loc] || {};
    return st.stock[loc][sc] = st.stock[loc][sc] || zeroRow();
  }
  S.stockRow = function (loc, sc) { return (st.stock[loc] && st.stock[loc][sc]) || zeroRow(); };
  function move(loc, sc, bucket, d) {
    if (!d) return;
    need(S.BUCKETS[bucket], 'Unknown stock bucket ' + bucket);
    var r = row(loc, sc);
    if (r[bucket] + d < 0) {
      throw SimsError('Not enough stock: ' + S.spareName(sc) + ' at ' + S.locName(loc) + ' — ' +
        S.LEDGER[S.BUCKETS[bucket].ledger] + ' / ' + S.BUCKETS[bucket].label + ' has ' + r[bucket] + ', ' + (-d) + ' needed.');
    }
    r[bucket] += d;
    track({ op: 'stock', loc: loc, spare: sc, bucket: bucket, delta: d }, function () { r[bucket] -= d; });
  }
  function B(ledger, kind) { return (ledger === 'NEW' ? 'NEW_' : 'REP_') + kind; }
  S.B = B;
  S.available = function (loc, sc) { var r = S.stockRow(loc, sc); return { NEW: r.NEW_AVL, REPAIRED: r.REP_AVL, total: r.NEW_AVL + r.REP_AVL }; };
  S.faultyCount = function (loc, sc) {
    return st.faulty.filter(function (f) { return f.location === loc && (!sc || f.spare === sc) && ['AWAITING_REPAIR', 'REPAIR_IN_PROGRESS'].indexOf(f.status) >= 0; }).length;
  };
  S.scrapCount = function (sc) { return st.scrap.filter(function (s) { return (!sc || s.spare === sc) && s.status !== 'DISPOSED' && s.status !== 'REJECTED'; }).length; };

  function pickAllocation(loc, sc, qty) {
    var r = S.stockRow(loc, sc);
    var order = C.issuePreference === 'NEW_FIRST' ? ['NEW', 'REPAIRED'] : ['REPAIRED', 'NEW'];
    var res = [], left = qty;
    order.forEach(function (l) {
      var take = Math.min(left, r[B(l, 'AVL')]);
      if (take > 0) { res.push({ ledger: l, qty: take }); left -= take; }
    });
    return left === 0 ? res : null;
  }
  S.pickAllocation = pickAllocation;

  /* ---------------- audit transactions (append-only, hash-chained) ---------------- */
  function canonical(t) {
    return [t.id, t.ts, t.user, t.role, t.branch, t.type, t.spare, t.qty,
      t.from.loc, t.from.ledger, t.from.status, t.to.loc, t.to.ledger, t.to.status,
      t.ref, t.approval, t.remarks, t.prevHash].join('|');
  }
  S.txnCanonical = canonical;
  var NON_LOC = ['SITE', 'VENDOR', '-', 'ADJ', 'IN_TRANSIT', 'ENGR'];
  function txn(o, U) {
    U = U || S.session.user || SYSTEM;
    var rec = {
      id: nextId('TXN'), ts: iso(), user: U.userId, userName: U.name, role: U.role,
      branch: o.branch || (NON_LOC.indexOf(o.to.loc) < 0 ? o.to.loc : o.from.loc),
      type: o.type, spare: o.spare, qty: o.qty,
      from: { loc: o.from.loc, ledger: o.from.ledger, status: o.from.status || '' },
      to: { loc: o.to.loc, ledger: o.to.ledger, status: o.to.status || '' },
      ref: o.ref || '', approval: o.approval || 'Not required', remarks: o.remarks || ''
    };
    var chain = chainKey(U);
    if (chain) rec.chain = chain;
    rec.prevHash = chainHead(chain);
    rec.hash = S.sha256(canonical(rec));
    var arr = st.txns;
    arr.push(rec);
    var prevHead = rec.prevHash;
    setHead(chain, rec.hash);
    track({ op: 'append', coll: 'txns', rec: rec }, function () { var j = arr.indexOf(rec); if (j >= 0) arr.splice(j, 1); setHead(chain, prevHead); });
    return rec;
  }
  // One global chain in local mode (and in PostgreSQL). In Power Automate mode every user extends
  // their own chain, because two browsers appending at once would otherwise fork a single chain.
  function chainKey(U) { return C.backend === 'powerautomate' ? (U.role === 'SYSTEM' ? 'SYSTEM' : U.userId) : ''; }
  function chainHead(chain) { return chain ? ((st.meta.heads || {})[chain] || 'GENESIS') : st.meta.lastHash; }
  function setHead(chain, hash) {
    if (!chain) { st.meta.lastHash = hash; return; }
    st.meta.heads = st.meta.heads || {};
    if (hash === 'GENESIS') delete st.meta.heads[chain]; else st.meta.heads[chain] = hash;
  }
  S.verifyChain = function () {
    var heads = {};
    for (var i = 0; i < st.txns.length; i++) {
      var t = st.txns[i], ch = t.chain || '', prev = heads[ch] || 'GENESIS';
      if (t.prevHash !== prev) return { ok: false, index: i, id: t.id, reason: 'Link to previous entry is broken' + (ch ? ' (chain of ' + ch + ')' : '') };
      if (S.sha256(canonical(t)) !== t.hash) return { ok: false, index: i, id: t.id, reason: 'Entry content was changed after it was written' };
      heads[ch] = t.hash;
    }
    var keys = Object.keys(heads);
    return { ok: true, count: st.txns.length, head: keys.length === 1 && keys[0] === '' ? heads[''] : (heads[''] || st.meta.lastHash), chains: keys.length, heads: heads };
  };

  /* ---------------- replay a change set (Power Automate mode: snapshot + change sets) ---------------- */
  S.applyChanges = function (state, changes) {
    var prevSt = st; st = state;
    try {
      (changes || []).forEach(function (c) {
        if (c.op === 'upsert') {
          var arr = st[c.coll] = st[c.coll] || [], i = -1;
          for (var k = 0; k < arr.length; k++) if (arr[k].id === c.id) { i = k; break; }
          if (i >= 0) arr[i] = c.rec; else arr.push(c.rec);
        } else if (c.op === 'stock') {
          var r = row(c.loc, c.spare); r[c.bucket] = (r[c.bucket] || 0) + c.delta;
        } else if (c.op === 'cstock') {
          var cs = st.componentStock = st.componentStock || {}, o = cs[c.owner] = cs[c.owner] || {}, r2 = o[c.comp] = o[c.comp] || { AVL: 0, TRN: 0, SHT: 0 };
          r2[c.bucket] = (r2[c.bucket] || 0) + c.delta;
        } else if (c.op === 'append') {
          if (!st.txns.some(function (t) { return t.id === c.rec.id; })) { st.txns.push(c.rec); setHead(c.rec.chain || '', c.rec.hash); }
        } else if (c.op === 'seq') {
          st.meta.seq[c.key] = Math.max(st.meta.seq[c.key] || 0, c.value);
        } else if (c.op === 'meta') {
          st.meta[c.key] = c.value;
        } else if (c.op === 'metaMap') {
          var m = st.meta[c.map] = st.meta[c.map] || {};
          if (c.value === undefined || c.value === null) delete m[c.key]; else m[c.key] = c.value;
        }
      });
    } finally { st = prevSt; }
    return state;
  };
  function bucketPlace(loc, ledger, kind) { return { loc: loc, ledger: ledger, status: S.BUCKETS[B(ledger, kind)].label }; }

  /* ---------------- notifications (queued; delivered by Power Automate) ---------------- */
  S.users = [];   // loaded from users.json at boot
  var LOC_ROLES = ['HO_TRCE', 'SPARE_DISPATCHER', 'TRCE_ENGINEER'];   // work for one HO location
  S.LOC_ROLES = LOC_ROLES;
  function recipients(roles, branch, hoLoc) {
    return S.users.filter(function (u) {
      if (u.active === false || roles.indexOf(u.role) < 0) return false;
      if ((u.role === 'BRANCH_TRCE' || u.role === 'BRANCH_TEAM') && branch && u.branch !== branch) return false;
      if (hoLoc && LOC_ROLES.indexOf(u.role) >= 0 && S.hoLocsOf(u).indexOf(hoLoc) < 0) return false;
      return true;
    });
  }
  function notify(o) {
    var to = recipients(o.roles || [], o.branch, o.hoLoc);
    (o.userIds || []).forEach(function (id) { var u = S.users.filter(function (x) { return x.userId === id && x.active !== false; })[0]; if (u && to.indexOf(u) < 0) to.push(u); });
    var extra = (o.extraEmails || []).filter(Boolean);
    var rec = {
      id: nextId('NTF'), ts: iso(), event: o.event, subject: o.subject, body: o.body || '',
      ref: o.ref || '', branch: o.branch || '', hoLoc: o.hoLoc || '', roles: o.roles || [], severity: o.severity || 'info',
      toUsers: to.map(function (u) { return u.userId; }),
      toEmails: to.map(function (u) { return u.email; }).concat(extra).filter(Boolean),
      channels: o.channels || ['email', 'teams'], status: 'QUEUED', readBy: []
    };
    insert('notifications', rec);
    return rec;
  }
  S.userForEmp = function (empId) { return S.users.filter(function (u) { return u.empId === empId && u.active !== false; })[0] || null; };
  S.branchHasTrce = function (b) { return S.users.some(function (u) { return u.role === 'BRANCH_TRCE' && u.branch === b && u.active !== false; }); };
  S.notificationsFor = function (U) {
    return st.notifications.filter(function (n) { return n.toUsers.indexOf(U.userId) >= 0 || (U.role === 'HO_ADMIN' && n.severity === 'crit'); });
  };

  /* ---------------- activity / session log ---------------- */
  S.logActivity = function (event, detail, U) {
    U = U || S.session.user || SYSTEM;
    begin();
    insert('activity', { id: nextId('ACT'), ts: iso(), user: U.userId, name: U.name, role: U.role, branch: U.branch, event: event, detail: detail || '', agent: (typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 120) : '') });
    var t = tx; tx = null;
    S.persist(t.changes, { act: 'log' });
  };

  /* ---------------- action runner ---------------- */
  S.act = {};
  S.ACTION_ROLES = {};   // action → roles; flow SIMS-02 enforces the same list on the server (tools/acl.js)
  S.persist = function () { /* replaced by adapter in api.js */ };
  function action(name, roles, fn) {
    S.ACTION_ROLES[name] = roles ? roles.slice() : null;
    S.act[name] = function (p) {
      var U = S.session.user;
      need(U, 'Please sign in again.');
      if (roles && roles.indexOf(U.role) < 0) throw SimsError('Your role (' + (S.ROLES[U.role] || U.role) + ') cannot do this.');
      begin();
      try {
        var res = fn(p || {}, U);
        var meta = guardMeta(name);
        var t = tx; tx = null;
        S.persist(t.changes, meta);
        S.emit('change', { action: name, result: res });
        return res;
      } catch (e) {
        var u = tx ? tx.undo : [];
        for (var i = u.length - 1; i >= 0; i--) u[i]();
        tx = null;
        throw e;
      }
    };
  }
  function ownBranch(U, branch) {
    if (U.role === 'HO_ADMIN' || U.role === 'HO_TRCE') return;
    need(U.branch === branch, 'This record belongs to ' + S.locName(branch) + '. You can only act on ' + S.locName(U.branch) + '.');
  }
  function actorLoc(U) { return (S.HO_ROLES.indexOf(U.role) >= 0 || U.role === 'TRCE_ENGINEER') ? S.hoLocOf(U) : U.branch; }
  // HO TRCE, Spare Dispatcher and TRCE engineers act only for their own HO location; HO Admin for all three
  function ownHo(U, loc, what) {
    if (U.role === 'HO_ADMIN' || LOC_ROLES.indexOf(U.role) < 0) return;
    need(S.worksAt(U, loc), (what || 'This') + ' belongs to ' + S.hoName(loc) + '. You work for ' + S.hoNames(S.hoLocsOf(U)) + '.');
  }
  S.ownHo = ownHo;
  // the HO location a stock action works on: the one chosen (HO Admin, HO TRCE Head, multi-location users) or the user's own.
  // inward = GRN / opening / components inward: HO Admin and HO TRCE Head anywhere, other HO TRCE only their own location
  function hoLocFor(U, chosen, inward) {
    if (U.role === 'HO_ADMIN') { var c = S.normLoc(chosen || HO); need(S.isHO(c), 'Choose the HO TRCE location.'); return c; }
    var ok = inward ? S.inwardLocs(U) : S.hoLocsOf(U), own = S.hoLocOf(U), l = chosen ? S.normLoc(chosen) : ok.indexOf(own) >= 0 ? own : ok[0];
    need(ok.indexOf(l) >= 0, 'You work for ' + S.hoNames(ok) + ' – you cannot post stock at ' + S.hoName(l) + '.');
    return l;
  }
  S.hoLocFor = hoLocFor;
  // the HO TRCE location serving a request (selected by the requester; before 1.2 always Mumbai)
  S.reqHoLoc = function (r) { if (r.hoLoc && S.isHO(r.hoLoc)) return r.hoLoc; var a = (r.alloc || []).filter(function (x) { return S.isHO(x.loc); })[0]; return a ? a.loc : HO; };
  S.actorLoc = actorLoc;
  function checkQty(q, label) { q = int(q); need(q >= 1, (label || 'Quantity') + ' must be a whole number of 1 or more.'); return q; }
  function dateOk(d, label, notBefore, beforeLabel) {
    need(d && /^\d{4}-\d{2}-\d{2}$/.test(d), 'Enter the ' + label + '.');
    need(d <= S.todayStr(), label.charAt(0).toUpperCase() + label.slice(1) + ' cannot be in the future.');
    if (notBefore) need(d >= notBefore, label.charAt(0).toUpperCase() + label.slice(1) + ' cannot be before ' + beforeLabel + ' (' + notBefore + ').');
    return d;
  }
  function localDay(isoTs) { if (!isoTs) return ''; var d = new Date(isoTs); return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
  S.localDay = localDay;
  function billingOf(p) {
    need(S.REPLACEMENT_TYPE.indexOf(p.replacementType) >= 0, 'Select whether the spare is FOC or Chargeable.');
    if (p.replacementType === 'Chargeable') { var c = Number(p.chargePrice); need(p.chargePrice !== undefined && p.chargePrice !== null && p.chargePrice !== '' && isFinite(c) && c > 0, 'Enter the chargeable spare price – ₹ per unit charged to the customer.'); }
    return p.replacementType;
  }
  // Chargeable spare price (₹ per unit charged to the customer) – compared with the actual spare cost in the HO Admin report
  function chargeOf(p) { return p.replacementType === 'Chargeable' ? Math.round(Number(p.chargePrice) * 100) / 100 : 0; }
  // a direct (HO → engineer / end user) dispatch is closed when the engineer has the spare
  function closeDirectDispatch(r, date, U, how) {
    if (!S.isDirect(r) || !r.dspId) return;
    var d = find('dispatches', r.dspId);
    if (d && d.status === 'IN_TRANSIT') update('dispatches', d.id, { status: 'RECEIVED', receivedAt: iso(), receivedDate: date, receivedBy: U.userId, receivedByName: U.name + (how ? ' (' + how + ')' : '') });
  }
  // Courier / transporter: a list value, or "Others" with the name typed in
  function courierOf(p) {
    need(p.courier && String(p.courier).trim(), 'Select the courier / transporter.');
    if (p.courier === 'Others') { var n = String(p.courierOther || '').trim(); need(n, 'Enter the courier / transporter name.'); return 'Others – ' + n; }
    return String(p.courier).trim();
  }
  S.courierOf = courierOf;
  // Spare reference from an upload: SIMS code, or a part number / alternate code that matches exactly one spare
  function spareRef(ref) {
    ref = String(ref || '').trim(); if (!ref) return null;
    var s = S.spare(ref); if (s) return s;
    var up = ref.toUpperCase(), hits = st.spares.filter(function (x) { return String(x.partNo || '').toUpperCase() === up || String(x.code).toUpperCase() === up; });
    // alternate codes kept under "Other names" (e.g. the 16- PCBA code of a 12- board)
    if (!hits.length) hits = st.spares.filter(function (x) { return (x.aliases || []).some(function (a) { return String(a).toUpperCase() === up; }); });
    return hits.length === 1 ? hits[0] : null;
  }
  S.spareRef = spareRef;
  function activeSpare(sc) { var s = S.spare(sc); need(s, 'Select a spare from the Spare Master.'); need(s.active !== false, s.desc + ' is inactive in the Spare Master.'); return s; }

  /* =====================================================================
     ACTION 0 – Receive new spare inventory at HO (GRN)
     ===================================================================== */
  function postGrn(p, U) {
    var s = activeSpare(p.spare), q = checkQty(p.qty), loc = hoLocFor(U, p.loc, true);
    need(p.invoiceNo, 'Enter the supplier invoice / DC number.');
    need(p.vendor, 'Enter the supplier name.');
    var price = p.unitPrice !== undefined && p.unitPrice !== '' && p.unitPrice !== null ? Number(p.unitPrice) : s.unitPrice;
    need(isFinite(price) && price >= 0, 'Unit price must be a number of 0 or more.');
    if (p.invoiceDate) need(/^\d{4}-\d{2}-\d{2}$/.test(p.invoiceDate) && p.invoiceDate <= S.todayStr(), 'Invoice date must be a date (YYYY-MM-DD), not in the future.');
    var id = nextId('GRN');
    insert('grns', { id: id, ts: iso(), loc: loc, spare: s.code, qty: q, unitPrice: price, value: price * q, vendor: p.vendor, invoiceNo: p.invoiceNo, invoiceDate: p.invoiceDate || S.todayStr(), remarks: p.remarks || '', by: U.userId, byName: U.name, bulk: p.bulk || '' });
    move(loc, s.code, 'NEW_AVL', q);
    txn({ type: 'GRN', spare: s.code, qty: q, from: { loc: 'VENDOR', ledger: 'VENDOR', status: p.vendor }, to: bucketPlace(loc, 'NEW', 'AVL'), ref: id + ' / Inv ' + p.invoiceNo, remarks: p.remarks }, U);
    return id;
  }
  action('receiveNew', ['HO_TRCE', 'HO_ADMIN'], function (p, U) { return { id: postGrn(p, U) }; });

  // Excel / CSV bulk GRN: every row is validated; one bad row rejects the whole file.
  action('receiveNewBulk', ['HO_TRCE', 'HO_ADMIN'], function (p, U) {
    var rows = p.rows || [];
    need(rows.length, 'The file has no data rows.');
    need(rows.length <= 500, 'Upload at most 500 rows at a time.');
    var ids = [], qty = 0, tag = 'Bulk upload ' + (p.fileName || '');
    rows.forEach(function (r, i) {
      var s = spareRef(r.spare);
      if (!s) throw SimsError('Row ' + (i + 2) + ': spare "' + (r.spare || '') + '" is not in the Spare Master (use the SIMS code or the exact part number).');
      try { ids.push(postGrn({ loc: r.loc ? locRef(r.loc) || r.loc : p.loc, spare: s.code, qty: r.qty, unitPrice: r.unitPrice, vendor: r.vendor, invoiceNo: r.invoiceNo, invoiceDate: r.invoiceDate, remarks: r.remarks, bulk: tag }, U)); }
      catch (e) { throw SimsError('Row ' + (i + 2) + ': ' + e.message); }
      qty += int(r.qty);
    });
    return { count: ids.length, qty: qty, first: ids[0], last: ids[ids.length - 1] };
  });

  /* =====================================================================
     ACTION 1 – Spare request against a service call
     ===================================================================== */
  action('raiseRequest', ['BRANCH_TEAM', 'BRANCH_TRCE', 'ENGINEER', 'HELPDESK'], function (p, U) {
    var branch = U.role === 'HELPDESK' ? p.branch : U.branch;
    need(branch && S.branch(branch), 'Select the branch that will serve this call.');
    need(p.callNo && String(p.callNo).trim(), 'Service call number is required.');
    need(p.customer, 'Customer name is required.');
    need(S.CUSTOMER_CATEGORY.indexOf(p.customerCategory) >= 0, 'Select the customer category.');
    need(S.REQUIRED_FOR.indexOf(p.requiredFor) >= 0, 'Select what the spare is required for.');
    need(p.reason, 'Reason is required.');
    need(S.PRIORITY[p.priority], 'Select a priority.');
    var inst = p.installation === undefined || p.installation === '' || p.installation === null ? 'Yes' : p.installation;
    need(inst === 'Yes' || inst === 'No', 'Say whether installation is required (Yes / No).');
    if (inst === 'No') p.returnable = 'No';   // handover only – no replacement at site, so no faulty part comes back
    need(p.returnable === 'Yes' || p.returnable === 'No', 'Say whether the faulty spare is returnable.');
    var s = activeSpare(p.spare), q = checkQty(p.qty);
    var hoLoc = S.normLoc(p.hoLoc || (S.branch(branch) || {}).hoLoc || HO);
    need(S.isHO(hoLoc), 'Select the HO TRCE location (Mumbai, Pune or Ahmedabad) that supplies the spare if the branch has none.');
    var callNo = String(p.callNo).trim();
    var call = S.call(callNo);
    if (call) {
      need(call.status !== 'Closed', 'Service call ' + callNo + ' is closed. Re-open it before requesting a spare.');
      need(!call.branch || call.branch === branch, 'Service call ' + callNo + ' belongs to ' + S.locName(call.branch) + '.');
      update('calls', call.id, { status: 'Spare Requested' });
    } else {
      insert('calls', { id: 'CALL-' + callNo, ticketNo: callNo, customer: p.customer, customerCategory: p.customerCategory, address: p.address || '', siteId: str(p.siteId), atmId: str(p.atmId), upsModel: '', serialNo: p.productSerial || '', complaint: p.complaint || p.reason, openDate: S.todayStr(), closeDate: '', branch: branch, status: 'Spare Requested', source: 'Manual (raised with request)' });
    }
    var id = nextId('REQ');
    var alloc = pickAllocation(branch, s.code, q);
    var rec = {
      id: id, ts: iso(), branch: branch, callNo: callNo, customer: p.customer, customerCategory: p.customerCategory, address: p.address || '',
      siteId: str(p.siteId), atmId: str(p.atmId), productSerial: p.productSerial || '', requiredFor: p.requiredFor,
      spare: s.code, qty: q, approvedQty: alloc ? q : 0, reason: p.reason, priority: p.priority,
      returnable: p.returnable, installation: inst, attachment: p.attachment || '', attachmentName: p.attachmentName || '',
      status: alloc ? 'BR_APPROVED' : 'PENDING_HO', source: alloc ? 'BRANCH' : 'HO', hoLoc: hoLoc, alloc: [], fltIds: [],
      raisedBy: U.userId, raisedByName: U.name, raisedByRole: U.role, history: []
    };
    if (U.role === 'ENGINEER') { rec.engineer = U.empId; rec.engineerName = U.name; }
    insert('requests', rec);
    var via = U.role === 'ENGINEER' ? ' by engineer' : U.role === 'HELPDESK' ? ' by Helpdesk' : '';
    if (alloc) {
      alloc.forEach(function (a) {
        move(branch, s.code, B(a.ledger, 'AVL'), -a.qty);
        move(branch, s.code, B(a.ledger, 'RSV'), a.qty);
        txn({ type: 'RESERVE', spare: s.code, qty: a.qty, from: bucketPlace(branch, a.ledger, 'AVL'), to: bucketPlace(branch, a.ledger, 'RSV'), ref: id + ' / Call ' + callNo, approval: 'Auto-approved (branch stock)' }, U);
      });
      update('requests', id, { alloc: alloc.map(function (a) { return { ledger: a.ledger, qty: a.qty, loc: branch }; }) });
      history('requests', id, 'Raised' + via + ' · auto-approved from branch stock' + (inst === 'No' ? ' · installation not required (handover to customer)' : ''), p.reason, U);
      if (U.role === 'ENGINEER' || U.role === 'HELPDESK') notify({ event: 'REQUEST_RAISED', roles: ['BRANCH_TEAM'], branch: branch, ref: id, severity: p.priority === 'P1' ? 'crit' : 'info',
        subject: '[SIMS] ' + p.priority + ' spare request ' + id + ' – issue from branch stock', body: q + ' × ' + s.desc + ' for call ' + callNo + ' (' + p.customer + '). Raised by ' + U.name + '.' });
    } else {
      history('requests', id, 'Raised' + via + ' · branch stock not available, escalated to ' + S.hoName(hoLoc) + (inst === 'No' ? ' · installation not required (handover to customer)' : ''), p.reason, U);
      notify({ event: 'REQUEST_ESCALATED', roles: ['HO_TRCE', 'BRANCH_TRCE', 'BRANCH_TEAM'], branch: branch, hoLoc: hoLoc, ref: id, severity: p.priority === 'P1' ? 'crit' : 'warn',
        subject: '[SIMS] ' + p.priority + ' spare request ' + id + ' needs approval of ' + S.hoName(hoLoc) + ' – ' + S.locName(branch),
        body: q + ' × ' + s.desc + ' for call ' + callNo + ' (' + p.customer + ', ' + p.customerCategory + ', ' + p.requiredFor + '). Raised by ' + U.name + '. Reason: ' + p.reason });
    }
    return { id: id, status: alloc ? 'BR_APPROVED' : 'PENDING_HO' };
  });

  action('hoDecision', ['HO_TRCE'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    need(r.status === 'PENDING_HO', r.id + ' is not waiting for HO approval (status: ' + S.REQ_STATUS[r.status].label + ').');
    var req = S.reqHoLoc(r), src = p.src ? S.normLoc(p.src) : req;
    ownHo(U, req, r.id);
    // approver who works for several HO locations (HO TRCE Head …) chooses which one dispatches; its stock is reserved and its Spare Dispatcher ships
    if (p.decision !== 'REJECT') { need(S.isHO(src), 'Choose the HO TRCE location that dispatches the spare (HO-MUM, HO-PUN or HO-AMD).'); ownHo(U, src, r.id); }
    guard('once', 'HOD:' + r.id);   // one decision per request, even if two HO TRCE users click at the same moment
    if (p.decision === 'REJECT') {
      need(p.remarks, 'Give a reason for rejecting.');
      update('requests', r.id, { status: 'REJECTED', approvedQty: 0, decidedBy: U.userId, decidedAt: iso() });
      history('requests', r.id, 'Rejected by ' + S.hoName(req), p.remarks, U);
      var c = S.call(r.callNo); if (c && c.status === 'Spare Requested') update('calls', c.id, { status: 'Open' });
      notify({ event: 'REQUEST_REJECTED', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, ref: r.id, subject: '[SIMS] Spare request ' + r.id + ' rejected', body: p.remarks });
      return { status: 'REJECTED' };
    }
    var q = p.decision === 'PARTIAL' ? checkQty(p.qty, 'Approved quantity') : r.qty;
    if (p.decision === 'PARTIAL') need(q < r.qty, 'Partial approval must be less than the requested ' + r.qty + '. Use Approve for the full quantity.');
    var alloc = pickAllocation(src, r.spare, q);
    var av = S.available(src, r.spare);
    need(alloc, S.hoName(src) + ' has only ' + av.total + ' available (New ' + av.NEW + ', Repaired ' + av.REPAIRED + '). ' + (av.total > 0 ? 'Approve partially for up to ' + av.total + ', or receive stock first.' : 'Receive stock (GRN) first.'));
    alloc.forEach(function (a) {
      move(src, r.spare, B(a.ledger, 'AVL'), -a.qty);
      move(src, r.spare, B(a.ledger, 'RSV'), a.qty);
      txn({ type: 'RESERVE', spare: r.spare, qty: a.qty, from: bucketPlace(src, a.ledger, 'AVL'), to: bucketPlace(src, a.ledger, 'RSV'), ref: r.id + ' / ' + S.locName(r.branch), approval: (p.decision === 'PARTIAL' ? 'Partially approved' : 'Approved') + ' by ' + U.name }, U);
    });
    var partial = p.decision === 'PARTIAL';
    // approved → the Spare Dispatcher's queue; the approval gives the dispatch token the server checks at dispatch
    guard('give', 'APR:' + r.id);
    var moved = src !== req ? { reroutes: (r.reroutes || []).concat([{ from: req, to: src, by: U.userId, ts: iso(), atApproval: true }]) } : {};
    update('requests', r.id, Object.assign(moved, { status: 'PENDING_DISPATCH', approvalType: partial ? 'PARTIAL' : 'FULL', approvedQty: q, hoLoc: src, alloc: alloc.map(function (a) { return { ledger: a.ledger, qty: a.qty, loc: src }; }),
      decidedBy: U.userId, decidedByName: U.name, decidedAt: iso(), approvalRemarks: p.remarks || '', dispatchQueue: 'SPARE_DISPATCHER', dispatchLoc: src, aprToken: true }));
    history('requests', r.id, (partial ? 'Partially approved (' + q + ' of ' + r.qty + ')' : 'Approved') + ' by ' + U.name + ' · dispatch from ' + S.hoName(src) + (src !== req ? ' (requested ' + S.hoName(req) + ')' : '') + ' · sent to the Spare Dispatcher of ' + S.hoSite(src).city, p.remarks, U);
    notify({ event: 'REQUEST_APPROVED', roles: ['SPARE_DISPATCHER'], hoLoc: src, ref: r.id, severity: r.priority === 'P1' ? 'crit' : 'info',
      subject: '[SIMS] ' + r.priority + ' approved spare request ' + r.id + ' to dispatch from ' + S.hoName(src) + ' – ' + S.locName(r.branch),
      body: q + ' × ' + S.spareName(r.spare) + ' (' + alloc.map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + ') + ') reserved at ' + S.hoName(src) + ' for call ' + r.callNo + ' (' + r.customer + '). Approved by ' + U.name + '.' });
    notify({ event: 'REQUEST_APPROVED', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, ref: r.id, subject: '[SIMS] Spare request ' + r.id + ' ' + (partial ? 'partially approved' : 'approved'), body: q + ' × ' + S.spareName(r.spare) + ' approved by ' + S.hoName(src) + '. Its Spare Dispatcher ships it next.' });
    return { status: 'PENDING_DISPATCH', approvalType: partial ? 'PARTIAL' : 'FULL' };
  });

  // HO TRCE of the selected location (or HO Admin) passes a request it cannot serve to another HO TRCE location
  action('rerouteRequest', ['HO_TRCE', 'HO_ADMIN'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    need(r.status === 'PENDING_HO', r.id + ' can be sent to another HO location only while it waits for HO approval.');
    var from = S.reqHoLoc(r), to = S.normLoc(p.hoLoc);
    ownHo(U, from, r.id);
    need(S.isHO(to) && to !== from, 'Choose another HO TRCE location.');
    need(str(p.remarks), 'Give a reason (e.g. no stock at ' + S.hoSite(from).city + ').');
    update('requests', r.id, { hoLoc: to, reroutes: (r.reroutes || []).concat([{ from: from, to: to, by: U.userId, ts: iso() }]) });
    history('requests', r.id, 'Sent from ' + S.hoName(from) + ' to ' + S.hoName(to) + ' for approval', p.remarks, U);
    notify({ event: 'REQUEST_ESCALATED', roles: ['HO_TRCE'], hoLoc: to, ref: r.id, severity: r.priority === 'P1' ? 'crit' : 'warn', subject: '[SIMS] ' + r.priority + ' spare request ' + r.id + ' passed to ' + S.hoName(to) + ' – ' + S.locName(r.branch), body: r.qty + ' × ' + S.spareName(r.spare) + ' for call ' + r.callNo + '. From ' + S.hoName(from) + ': ' + p.remarks });
    notify({ event: 'REQUEST_REROUTED', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, ref: r.id, subject: '[SIMS] Spare request ' + r.id + ' passed to ' + S.hoName(to), body: p.remarks });
    return { hoLoc: to };
  });

  action('cancelRequest', ['BRANCH_TEAM', 'BRANCH_TRCE', 'HO_TRCE', 'ENGINEER', 'HELPDESK'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    if (U.role === 'ENGINEER' || U.role === 'HELPDESK') need(r.raisedBy === U.userId, 'You can cancel only requests you raised.');
    else ownBranch(U, r.branch);
    if (U.role === 'HO_TRCE') ownHo(U, S.reqHoLoc(r), r.id);
    need(['BR_APPROVED', 'PENDING_HO', 'DELIVERED'].concat(S.DISPATCH_WAIT).indexOf(r.status) >= 0, 'A request can be cancelled only before dispatch or before issue.');
    need(p.remarks, 'Give a reason for cancelling.');
    if (S.awaitingDispatch(r)) { guard('once', 'DSP:' + r.id); if (r.aprToken) guard('drop', 'APR:' + r.id); }   // no dispatch can race the cancellation
    (r.alloc || []).forEach(function (a) {
      move(a.loc, r.spare, B(a.ledger, 'RSV'), -a.qty);
      move(a.loc, r.spare, B(a.ledger, 'AVL'), a.qty);
      txn({ type: 'RELEASE', spare: r.spare, qty: a.qty, from: bucketPlace(a.loc, a.ledger, 'RSV'), to: bucketPlace(a.loc, a.ledger, 'AVL'), ref: r.id, remarks: p.remarks }, U);
    });
    update('requests', r.id, { status: 'CANCELLED' });
    history('requests', r.id, 'Cancelled', p.remarks, U);
    var c = S.call(r.callNo); if (c && c.status === 'Spare Requested') update('calls', c.id, { status: 'Open' });
    return { status: 'CANCELLED' };
  });

  /* dispatch from one location to another: against a request, or a free stock transfer */
  function makeDispatch(o, U) {
    var id = nextId('DSP');
    var trk = 'TRK' + yymm(now()) + pad(Math.floor(Math.random() * 1e6), 6);
    insert('dispatches', {
      id: id, ts: iso(), type: o.type, reqId: o.reqId || '', fltId: o.fltId || '', from: o.from, to: o.to, lines: o.lines,
      courier: o.courier || '', docketNo: o.docketNo || '', tracking: trk, status: 'IN_TRANSIT', remarks: o.remarks || '',
      by: U.userId, byName: U.name, receivedAt: '', receivedBy: ''
    });
    return { id: id, tracking: trk };
  }

  /* HO TRCE approves, the Spare Dispatcher (HO) dispatches. The dispatcher cannot approve, reject or change the approved quantity. */
  action('dispatchRequest', ['SPARE_DISPATCHER'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    need(S.awaitingDispatch(r), r.id + ' is not approved by HO TRCE for dispatch (status: ' + S.REQ_STATUS[r.status].label + ').');
    // approval location = reserved stock location = dispatcher location = dispatch location, or no dispatch
    var src = S.reqHoLoc(r);
    need((r.alloc || []).every(function (a) { return a.loc === src; }), r.id + ': the reserved stock is not at ' + S.hoName(src) + ' – dispatch refused. HO Admin must check the request.');
    ownHo(U, src, r.id);
    need(str(p.docketNo), 'Enter the docket / AWB number.');
    var courier = courierOf(p), billing = billingOf(p), to = p.deliverTo || 'BRANCH';
    need(S.DELIVER_TO[to], 'Select where the spare goes: Branch, Engineer, End user or Direct customer.');
    if (to === 'CUSTOMER') need(S.noInstall(r), r.id + ' needs installation – Direct customer handover is only for requests raised with “Installation required: No”.');
    if (S.noInstall(r)) need(to === 'BRANCH' || to === 'CUSTOMER', r.id + ' needs no installation – send it to the branch or hand it over to the customer directly.');
    var dspDate = dateOk(p.dispatchDate || S.todayStr(), 'dispatch date', r.decidedAt ? localDay(r.decidedAt) : '', 'the approval date');
    var approved = r.alloc.reduce(function (a, x) { return a + x.qty; }, 0);
    var q = p.qty === undefined || p.qty === '' || p.qty === null ? approved : checkQty(p.qty, 'Dispatch quantity');
    need(q <= approved, 'Dispatch quantity cannot be more than the approved and reserved ' + approved + '.');
    guard('once', 'DSP:' + r.id);
    if (r.aprToken) guard('need', 'APR:' + r.id);
    if (q < approved) {   // short dispatch: the rest of the reservation goes back to HO available stock
      need(str(p.remarks), 'Explain why fewer than the approved ' + approved + ' are dispatched.');
      var left = approved - q, keep = [];
      r.alloc.slice().reverse().forEach(function (a) {
        var back = Math.min(left, a.qty); left -= back;
        if (back) { move(src, r.spare, B(a.ledger, 'RSV'), -back); move(src, r.spare, B(a.ledger, 'AVL'), back);
          txn({ type: 'RELEASE', spare: r.spare, qty: back, from: bucketPlace(src, a.ledger, 'RSV'), to: bucketPlace(src, a.ledger, 'AVL'), ref: r.id + ' / short dispatch', remarks: p.remarks }, U); }
        if (a.qty - back) keep.unshift({ ledger: a.ledger, qty: a.qty - back, loc: a.loc });
      });
      r = update('requests', r.id, { alloc: keep, approvedQty: q });
      history('requests', r.id, 'Dispatch quantity ' + q + ' of ' + approved + ' approved · ' + (approved - q) + ' released to ' + S.hoName(src) + ' stock', p.remarks, U);
    }
    var lines = r.alloc.map(function (a) { return { spare: r.spare, ledger: a.ledger, qty: a.qty }; });
    if (to === 'CUSTOMER') return dispatchCustomer(r, p, U, courier, billing, dspDate, src);
    if (to !== 'BRANCH') return dispatchDirect(r, p, U, to, courier, billing, lines, dspDate, src);
    var d = makeDispatch({ type: 'REQUEST', reqId: r.id, from: src, to: r.branch, lines: lines, courier: courier, docketNo: p.docketNo, remarks: p.remarks }, U);
    update('dispatches', d.id, { deliverTo: 'BRANCH', replacementType: billing, chargePrice: chargeOf(p), chargeBy: billing === 'Chargeable' ? U.name : '', dispatchDate: dspDate, approvedAt: r.decidedAt || '', approvedBy: r.decidedByName || r.decidedBy || '', priority: r.priority });
    r.alloc.forEach(function (a) {
      move(src, r.spare, B(a.ledger, 'RSV'), -a.qty);
      move(r.branch, r.spare, B(a.ledger, 'TRN'), a.qty);
      txn({ type: 'DISPATCH', spare: r.spare, qty: a.qty, from: bucketPlace(src, a.ledger, 'RSV'), to: bucketPlace(r.branch, a.ledger, 'TRN'), ref: r.id + ' / ' + d.id + ' / ' + d.tracking, approval: 'Approved by ' + (r.decidedByName || 'HO TRCE') + ' · dispatched by ' + U.name }, U);
    });
    update('requests', r.id, { status: 'DISPATCHED', dspId: d.id, tracking: d.tracking, deliverTo: 'BRANCH', replacementType: billing, chargePrice: chargeOf(p), chargeBy: billing === 'Chargeable' ? U.name : '', dispatchedAt: iso(), dispatchDate: dspDate, dispatchedBy: U.userId, dispatchedByName: U.name, alloc: r.alloc.map(function (a) { return { ledger: a.ledger, qty: a.qty, loc: r.branch, transit: true }; }) });
    history('requests', r.id, 'Dispatched to branch from ' + S.hoName(src) + ' by Spare Dispatcher ' + U.name + ' on ' + dspDate + ' · ' + billing + (billing === 'Chargeable' ? ' ₹' + chargeOf(p) + '/unit' : '') + ' · ' + courier + ' docket ' + p.docketNo + ' · tracking ' + d.tracking, p.remarks, U);
    notify({ event: 'DISPATCHED', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, ref: r.id, subject: '[SIMS] ' + r.id + ' dispatched – tracking ' + d.tracking, body: q + ' × ' + S.spareName(r.spare) + ' · courier ' + courier + ', docket ' + p.docketNo + '. Branch Team: confirm receipt in SIMS when it arrives.' });
    notify({ event: 'DISPATCHED', roles: ['HO_TRCE'], hoLoc: src, ref: r.id, subject: '[SIMS] ' + r.id + ' dispatched to ' + S.locName(r.branch) + ' by ' + U.name, body: q + ' × ' + S.spareName(r.spare) + ' · ' + courier + ' ' + p.docketNo + ' · tracking ' + d.tracking });
    return d;
  });

  // HO → engineer / end user: stock leaves HO reserved straight to the engineer; the engineer confirms receipt (no branch receipt, no branch issue)
  function dispatchDirect(r, p, U, to, courier, billing, lines, dspDate, src) {
    var eng = S.employee(p.engineer); need(eng && eng.active !== false, 'Select the engineer who receives the spare.');
    var addr = str(p.deliveryAddress || (to === 'END_USER' ? r.address : ''));
    if (to === 'END_USER') need(addr, 'Enter the delivery address of the end user.');
    var dayStr = S.todayStr();
    var d = makeDispatch({ type: 'REQUEST', reqId: r.id, from: src, to: r.branch, lines: lines, courier: courier, docketNo: p.docketNo, remarks: p.remarks }, U);
    update('dispatches', d.id, { deliverTo: to, engineer: eng.empId, engineerName: eng.name, deliveryAddress: addr, contact: str(p.contact), replacementType: billing, chargePrice: chargeOf(p), chargeBy: billing === 'Chargeable' ? U.name : '', dispatchDate: dspDate, approvedAt: r.decidedAt || '', approvedBy: r.decidedByName || r.decidedBy || '', priority: r.priority });
    var place = { loc: 'ENGR', ledger: 'ENGINEER', status: 'Dispatched to ' + eng.name + (to === 'END_USER' ? ' at end user site' : '') + ' · call ' + r.callNo };
    var issuedAlloc = [];
    r.alloc.forEach(function (a) {
      move(src, r.spare, B(a.ledger, 'RSV'), -a.qty);
      txn({ type: 'DISPATCH', spare: r.spare, qty: a.qty, from: bucketPlace(src, a.ledger, 'RSV'), to: place, ref: r.id + ' / ' + d.id + ' / ' + d.tracking + ' / Engr ' + eng.name, approval: 'Approved by ' + (r.decidedByName || 'HO TRCE') + ' · dispatched by ' + U.name, remarks: p.remarks }, U);
      issuedAlloc.push({ ledger: a.ledger, qty: a.qty });
    });
    var qty = issuedAlloc.reduce(function (x, a) { return x + a.qty; }, 0);
    update('requests', r.id, { status: 'ISSUED', dspId: d.id, tracking: d.tracking, deliverTo: to, deliveryAddress: addr, replacementType: billing, chargePrice: chargeOf(p), chargeBy: billing === 'Chargeable' ? U.name : '', dispatchedAt: iso(), dispatchDate: dspDate, dispatchedBy: U.userId, dispatchedByName: U.name,
      engineer: eng.empId, engineerName: eng.name, issueDate: dayStr, issuedAt: iso(), issuedQty: qty, issuedSpare: r.spare, issuedAlloc: issuedAlloc, alloc: [],
      engReceivedDate: '', engReceivedAt: '', newSerial: str(p.newSerial) });
    history('requests', r.id, 'Dispatched to ' + (to === 'END_USER' ? 'end user' : 'engineer') + ' ' + eng.name + ' (direct from ' + S.hoName(src) + ', by Spare Dispatcher ' + U.name + ') · ' + billing + (billing === 'Chargeable' ? ' ₹' + chargeOf(p) + '/unit' : '') + ' · ' + courier + (p.docketNo ? ' docket ' + p.docketNo : '') + ' · tracking ' + d.tracking + (addr ? ' · deliver to ' + addr : ''), p.remarks, U);
    var eu = S.userForEmp(eng.empId);
    if (eu) notify({ event: 'DISPATCHED_TO_ENGINEER', userIds: [eu.userId], ref: r.id, subject: '[SIMS] Spare on the way to you for call ' + r.callNo + ' – tracking ' + d.tracking, body: qty + ' × ' + S.spareName(r.spare) + ' by ' + courier + (p.docketNo ? ' ' + p.docketNo : '') + (addr ? ', delivered to ' + addr : '') + '. Confirm receipt in SIMS when it reaches you.' });
    notify({ event: 'DISPATCHED', roles: ['BRANCH_TEAM'], branch: r.branch, ref: r.id, subject: '[SIMS] ' + r.id + ' sent by HO straight to ' + eng.name, body: 'No branch receipt needed. The engineer confirms receipt and records the replacement.' });
    notify({ event: 'DISPATCHED', roles: ['HO_TRCE'], hoLoc: src, ref: r.id, subject: '[SIMS] ' + r.id + ' dispatched straight to ' + eng.name + ' by ' + U.name, body: qty + ' × ' + S.spareName(r.spare) + ' · ' + courier + ' ' + p.docketNo + ' · tracking ' + d.tracking });
    return d;
  }

  // the spare leaves stock to the customer / dealer: no engineer, no installation, no faulty return – request closed
  function custPlace(r, name) { return { loc: 'SITE', ledger: 'CUSTOMER', status: 'Handed over to ' + name + ' (no installation) · call ' + r.callNo }; }
  function closeCall(r) { var c = S.call(r.callNo); if (c && c.status !== 'Closed') update('calls', c.id, { status: 'Spare Handed Over' }); }
  // HO → customer / dealer directly (Installation required: No)
  function dispatchCustomer(r, p, U, courier, billing, dspDate, src) {
    var name = str(p.handoverName) || r.customer, addr = str(p.deliveryAddress || r.address);
    need(addr, 'Enter the delivery address of the customer / dealer.');
    var d = makeDispatch({ type: 'REQUEST', reqId: r.id, from: src, to: r.branch, lines: r.alloc.map(function (a) { return { spare: r.spare, ledger: a.ledger, qty: a.qty }; }), courier: courier, docketNo: p.docketNo, remarks: p.remarks }, U);
    update('dispatches', d.id, { deliverTo: 'CUSTOMER', handoverName: name, deliveryAddress: addr, contact: str(p.contact), replacementType: billing, chargePrice: chargeOf(p), chargeBy: billing === 'Chargeable' ? U.name : '', dispatchDate: dspDate, approvedAt: r.decidedAt || '', approvedBy: r.decidedByName || r.decidedBy || '', priority: r.priority, status: 'DELIVERED_CUSTOMER' });
    var issuedAlloc = [];
    r.alloc.forEach(function (a) {
      move(src, r.spare, B(a.ledger, 'RSV'), -a.qty);
      txn({ type: 'HANDOVER', spare: r.spare, qty: a.qty, from: bucketPlace(src, a.ledger, 'RSV'), to: custPlace(r, name), ref: r.id + ' / ' + d.id + ' / ' + d.tracking, approval: 'Approved by ' + (r.decidedByName || 'HO TRCE') + ' · dispatched by ' + U.name, remarks: p.remarks }, U);
      issuedAlloc.push({ ledger: a.ledger, qty: a.qty });
    });
    var qty = issuedAlloc.reduce(function (x, a) { return x + a.qty; }, 0);
    update('requests', r.id, { status: 'CLOSED', dspId: d.id, tracking: d.tracking, deliverTo: 'CUSTOMER', deliveryAddress: addr, replacementType: billing, chargePrice: chargeOf(p), chargeBy: billing === 'Chargeable' ? U.name : '', dispatchedAt: iso(), dispatchDate: dspDate, dispatchedBy: U.userId, dispatchedByName: U.name,
      handoverName: name, handoverContact: str(p.contact), handoverDate: dspDate, handoverFrom: src, issueDate: dspDate, issuedAt: iso(), issuedQty: qty, issuedSpare: r.spare, issuedAlloc: issuedAlloc, alloc: [], closedAt: iso(), closureRemark: 'Handed over to customer – no installation' });
    history('requests', r.id, 'Handed over to customer ' + name + ' – dispatched direct from ' + S.hoName(src) + ' by Spare Dispatcher ' + U.name + ' on ' + dspDate + ' · ' + billing + (billing === 'Chargeable' ? ' ₹' + chargeOf(p) + '/unit' : '') + ' · ' + courier + (p.docketNo ? ' docket ' + p.docketNo : '') + ' · tracking ' + d.tracking + ' · deliver to ' + addr + ' · no installation, request closed', p.remarks, U);
    closeCall(r);
    notify({ event: 'HANDED_OVER', roles: ['BRANCH_TEAM'], branch: r.branch, ref: r.id, subject: '[SIMS] ' + r.id + ' sent by HO straight to the customer – request closed', body: qty + ' × ' + S.spareName(r.spare) + ' to ' + name + ' (' + addr + ') · ' + courier + ' ' + p.docketNo + ' · tracking ' + d.tracking + '. No installation – nothing to issue or return.' });
    notify({ event: 'DISPATCHED', roles: ['HO_TRCE'], hoLoc: src, ref: r.id, subject: '[SIMS] ' + r.id + ' handed over to customer ' + name + ' by ' + U.name, body: qty + ' × ' + S.spareName(r.spare) + ' · ' + courier + ' ' + p.docketNo + ' · tracking ' + d.tracking });
    return d;
  }

  function postTransfer(from, p, U) {
    p.to = S.normLoc(p.to);
    need(p.to && p.to !== from, 'Choose a destination different from ' + S.locName(from) + '.');
    need(S.isHO(p.to) || S.branch(p.to), 'Unknown destination "' + (p.to || '') + '".');
    var lines = (p.lines || [{ spare: p.spare, ledger: p.ledger, qty: p.qty }]).map(function (l) {
      var s = activeSpare(l.spare), q = checkQty(l.qty);
      need(l.ledger === 'NEW' || l.ledger === 'REPAIRED', 'Choose New or Repaired stock for ' + s.desc + '.');
      return { spare: s.code, ledger: l.ledger, qty: q };
    });
    var courier = courierOf(p);
    var d = makeDispatch({ type: S.isHO(from) && S.isHO(p.to) ? 'HO_TRANSFER' : 'TRANSFER', from: from, to: p.to, lines: lines, courier: courier, docketNo: p.docketNo, remarks: p.remarks }, U);
    lines.forEach(function (l) {
      move(from, l.spare, B(l.ledger, 'AVL'), -l.qty);
      move(p.to, l.spare, B(l.ledger, 'TRN'), l.qty);
      txn({ type: 'TRANSFER', spare: l.spare, qty: l.qty, from: bucketPlace(from, l.ledger, 'AVL'), to: bucketPlace(p.to, l.ledger, 'TRN'), ref: d.id + ' / ' + d.tracking, remarks: p.remarks }, U);
    });
    var toHo = S.isHO(p.to);
    notify({ event: 'TRANSFER', roles: toHo ? ['HO_TRCE'] : ['BRANCH_TEAM'], branch: toHo ? '' : p.to, hoLoc: toHo ? p.to : '', ref: d.id, subject: '[SIMS] Stock transfer ' + d.id + ' on the way to ' + S.locName(p.to),
      body: lines.map(function (l) { return l.qty + ' × ' + S.spareName(l.spare) + ' (' + S.LEDGER[l.ledger] + ')'; }).join('; ') + ' from ' + S.locName(from) + '. Tracking ' + d.tracking });
    return d;
  }
  // HO TRCE: from its own HO location – to a branch or to another HO location (HO-to-HO transfer, received by that HO TRCE);
  // HO Admin chooses the HO location it sends from
  action('transferStock', ['HO_TRCE', 'BRANCH_TRCE', 'HO_ADMIN'], function (p, U) {
    return postTransfer(U.role === 'BRANCH_TRCE' ? U.branch : hoLocFor(U, p.from), p, U);
  });

  // Excel / CSV bulk transfer from HO. Rows with the same destination, courier and docket travel as one dispatch.
  action('transferBulk', ['HO_TRCE', 'HO_ADMIN'], function (p, U) {
    var rows = p.rows || [];
    need(rows.length, 'The file has no data rows.');
    need(rows.length <= 500, 'Upload at most 500 rows at a time.');
    var groups = {}, order = [];
    rows.forEach(function (r, i) {
      var row = 'Row ' + (i + 2) + ': ';
      var to = str(r.to), dl = locRef(to), b = dl ? { code: dl } : null;
      if (!b) throw SimsError(row + '"' + to + '" is not an HO location (HO-MUM, HO-PUN, HO-AMD) or a branch of the Branch Master (use the branch code, e.g. WB-Kolkata).');
      var s = spareRef(r.spare);
      if (!s) throw SimsError(row + 'spare "' + (r.spare || '') + '" is not in the Spare Master (use the SIMS code or the exact part number).');
      var ledger = str(r.ledger || 'NEW').toUpperCase();
      if (ledger !== 'NEW' && ledger !== 'REPAIRED') throw SimsError(row + 'stock type must be NEW or REPAIRED.');
      var q = int(r.qty); if (!(q >= 1)) throw SimsError(row + 'quantity must be a whole number of 1 or more.');
      var courier = str(r.courier); if (!courier) throw SimsError(row + 'courier / transporter is required.');
      var key = [b.code, courier, str(r.docketNo)].join('|');
      if (!groups[key]) { groups[key] = { to: b.code, courier: courier, docketNo: str(r.docketNo), remarks: str(r.remarks), lines: [] }; order.push(key); }
      var g = groups[key], same = g.lines.filter(function (l) { return l.spare === s.code && l.ledger === ledger; })[0];
      if (same) same.qty += q; else g.lines.push({ spare: s.code, ledger: ledger, qty: q });
    });
    var out = [], from = hoLocFor(U, p.from);
    order.forEach(function (k) {
      var g = groups[k];
      try { out.push(postTransfer(from, { to: g.to, lines: g.lines, courier: g.courier, docketNo: g.docketNo, remarks: g.remarks || ('Bulk transfer ' + (p.fileName || '')) }, U)); }
      catch (e) { throw SimsError('To ' + S.locName(g.to) + ': ' + e.message); }
    });
    return { dispatches: out.length, ids: out.map(function (d) { return d.id; }), units: order.reduce(function (a, k) { return a + groups[k].lines.reduce(function (x, l) { return x + l.qty; }, 0); }, 0) };
  });

  // Stock for a branch is received by the Branch Team (the branch store) only.
  action('receiveDispatch', ['BRANCH_TEAM', 'HO_TRCE'], function (p, U) {
    var d = find('dispatches', p.id); need(d, 'Dispatch not found.');
    need(d.status === 'IN_TRANSIT', d.id + ' has already been received.');
    guard('once', 'RCV:' + d.id);
    need(!d.deliverTo || d.deliverTo === 'BRANCH', d.id + ' goes straight to engineer ' + (d.engineerName || '') + ' – the engineer confirms receipt on the request.');
    if (S.isHO(d.to)) { need(U.role === 'HO_TRCE', 'Only HO TRCE of ' + S.hoSite(d.to).city + ' can receive at ' + S.hoName(d.to) + '.'); ownHo(U, d.to, d.id); }
    else { need(U.role === 'BRANCH_TEAM', 'The Branch Team receives stock at the branch.'); ownBranch(U, d.to); }
    var rcvDate = dateOk(p.receivedDate, 'received date', localDay(d.ts), 'the dispatch date');
    var recv = p.received || {};
    var short = 0, newAlloc = [];
    d.lines.forEach(function (ln, i) {
      var got = recv[i] === undefined || recv[i] === '' ? ln.qty : int(recv[i]);
      need(got >= 0 && got <= ln.qty, 'Received quantity for line ' + (i + 1) + ' must be between 0 and ' + ln.qty + '.');
      move(d.to, ln.spare, B(ln.ledger, 'TRN'), -ln.qty);
      var kind = d.type === 'REQUEST' ? 'RSV' : 'AVL';
      if (got > 0) {
        move(d.to, ln.spare, B(ln.ledger, kind), got);
        txn({ type: 'RECEIPT', spare: ln.spare, qty: got, from: bucketPlace(d.to, ln.ledger, 'TRN'), to: bucketPlace(d.to, ln.ledger, kind), ref: (d.reqId ? d.reqId + ' / ' : '') + d.id + ' / ' + d.tracking + ' / recd ' + rcvDate, remarks: p.remarks }, U);
        newAlloc.push({ ledger: ln.ledger, qty: got, loc: d.to });
      }
      if (got < ln.qty) {
        short += ln.qty - got;
        txn({ type: 'TRANSIT_SHORTAGE', spare: ln.spare, qty: ln.qty - got, from: bucketPlace(d.to, ln.ledger, 'TRN'), to: { loc: '-', ledger: 'WRITE_OFF', status: 'Pending HO Admin approval' }, ref: d.id + ' / ' + d.tracking, approval: 'Pending', remarks: p.remarks }, U);
        insert('adjustments', { id: nextId('ADJ'), ts: iso(), type: 'TRANSIT_SHORTAGE', loc: d.to, spare: ln.spare, bucket: B(ln.ledger, 'TRN'), delta: -(ln.qty - got), reason: 'Short receipt against ' + d.id + ' (' + d.courier + ' ' + d.docketNo + '). ' + (p.remarks || ''), status: 'PENDING', by: U.userId, byName: U.name, ref: d.id, applied: true });
      }
    });
    update('dispatches', d.id, { status: short ? 'RECEIVED_SHORT' : 'RECEIVED', receivedAt: iso(), receivedDate: rcvDate, receivedBy: U.userId, receivedByName: U.name, shortQty: short });
    if (short) notify({ event: 'SHORT_RECEIPT', roles: ['HO_ADMIN', 'HO_TRCE'], ref: d.id, severity: 'crit', subject: '[SIMS] Short receipt on ' + d.id + ' at ' + S.locName(d.to), body: short + ' unit(s) missing. Write-off awaits HO Admin approval.' });
    if (d.type === 'REQUEST' && d.reqId) {
      var r = find('requests', d.reqId);
      if (newAlloc.length) {
        update('requests', r.id, { status: 'DELIVERED', alloc: newAlloc, approvedQty: newAlloc.reduce(function (a, x) { return a + x.qty; }, 0) });
        history('requests', r.id, 'Received at branch on ' + rcvDate + (short ? ' (short by ' + short + ')' : ''), p.remarks, U);
      } else {
        update('requests', r.id, { status: 'CANCELLED', alloc: [] });
        history('requests', r.id, 'Nothing received – request cancelled, shortage sent for write-off', p.remarks, U);
      }
    }
    if (d.type === 'FAULTY_TO_HO') { /* not used: faulty units travel as records */ }
    return { status: short ? 'RECEIVED_SHORT' : 'RECEIVED', short: short };
  });

  /* =====================================================================
     ACTION 2 – Issue spare against the service call
     ===================================================================== */
  // Branch issues the reserved spare to the engineer. A different (equivalent) spare can be issued:
  // the reservation is released and the substitute is taken from the branch's available stock.
  // Only the Branch Team (branch store) issues spares to engineers.
  action('issueSpare', ['BRANCH_TEAM'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    ownBranch(U, r.branch);
    need(r.status === 'BR_APPROVED' || r.status === 'DELIVERED', r.id + ' is not ready to issue (status: ' + S.REQ_STATUS[r.status].label + ').');
    var toCust = p.issueTo === 'CUSTOMER';
    if (toCust) need(S.noInstall(r), r.id + ' needs installation – issue it to an engineer. Direct customer handover is only for requests raised with “Installation required: No”.');
    var eng = toCust ? null : S.employee(p.engineer); if (!toCust) need(eng, 'Select the engineer the spare is issued to.');
    var custName = toCust ? str(p.handoverName) || r.customer : '';
    need(p.issueDate, 'Enter the ' + (toCust ? 'handover' : 'issue') + ' date.');
    need(p.issueDate <= S.todayStr(), 'Issue date cannot be in the future.');
    var billing = billingOf(p);
    var qty = r.alloc.reduce(function (a, x) { return a + x.qty; }, 0);
    need(qty > 0, r.id + ' has no reserved stock to issue.');
    var sc = p.spare || r.spare, issuedAlloc = [], sub = sc !== r.spare;
    // Stock type chosen at issue: RESERVED = exactly what is reserved (may be New + Repaired), or all New / all Repaired.
    // A different type releases the reservation and takes the chosen stock from available.
    var L = p.ledger === 'RESERVED' ? '' : (p.ledger || '');
    if (L) need(L === 'NEW' || L === 'REPAIRED', 'Choose the stock type: as reserved, New or Repaired.');
    var switchLedger = L && r.alloc.some(function (a) { return a.ledger !== L; });
    var engPlace = function (ledger) { return toCust ? custPlace(r, custName) : { loc: 'ENGR', ledger: 'ENGINEER', status: 'Issued to ' + eng.name + ' · call ' + r.callNo }; };
    var who = toCust ? custName + ' (customer)' : 'Engr ' + eng.name, ITYPE = toCust ? 'HANDOVER' : 'ISSUE';
    if (sub || switchLedger) {
      activeSpare(sc);
      r.alloc.forEach(function (a) {
        move(r.branch, r.spare, B(a.ledger, 'RSV'), -a.qty);
        move(r.branch, r.spare, B(a.ledger, 'AVL'), a.qty);
        txn({ type: 'RELEASE', spare: r.spare, qty: a.qty, from: bucketPlace(r.branch, a.ledger, 'RSV'), to: bucketPlace(r.branch, a.ledger, 'AVL'), ref: r.id + (sub ? ' / substituted by ' + sc : ' / issuing ' + S.LEDGER[L] + ' stock instead'), remarks: p.remarks }, U);
      });
      var av = S.available(r.branch, sc), alloc;
      if (L) {
        need(av[L] >= qty, S.spareName(sc) + ': only ' + av[L] + ' ' + S.LEDGER[L] + ' available at ' + S.locName(r.branch) + ' (' + qty + ' needed). ' + (!sub ? 'Choose “As reserved” to issue the reserved ' + r.alloc.map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + ') + '.' : av[L === 'NEW' ? 'REPAIRED' : 'NEW'] >= qty ? 'Choose ' + S.LEDGER[L === 'NEW' ? 'REPAIRED' : 'NEW'] + ' instead.' : ''));
        alloc = [{ ledger: L, qty: qty }];
      } else alloc = pickAllocation(r.branch, sc, qty);
      need(alloc, S.spareName(sc) + ': only ' + av.total + ' available at ' + S.locName(r.branch) + ' (New ' + av.NEW + ', Repaired ' + av.REPAIRED + '), ' + qty + ' needed.');
      alloc.forEach(function (a) {
        move(r.branch, sc, B(a.ledger, 'AVL'), -a.qty);
        txn({ type: ITYPE, spare: sc, qty: a.qty, from: bucketPlace(r.branch, a.ledger, 'AVL'), to: engPlace(a.ledger), ref: r.id + ' / ' + who + (sub ? ' (substitute for ' + r.spare + ')' : ''), remarks: p.remarks }, U);
        issuedAlloc.push({ ledger: a.ledger, qty: a.qty });
      });
    } else {
      r.alloc.forEach(function (a) {
        move(r.branch, r.spare, B(a.ledger, 'RSV'), -a.qty);
        txn({ type: ITYPE, spare: r.spare, qty: a.qty, from: bucketPlace(r.branch, a.ledger, 'RSV'), to: engPlace(a.ledger), ref: r.id + ' / ' + who, remarks: p.remarks }, U);
        issuedAlloc.push({ ledger: a.ledger, qty: a.qty });
      });
    }
    if (toCust) {
      update('requests', r.id, { status: 'CLOSED', deliverTo: 'CUSTOMER', issuedAt: iso(), issueDate: p.issueDate, issuedQty: qty, issuedSpare: sc, issuedAlloc: issuedAlloc, alloc: [], newSerial: p.newSerial || '', replacementType: billing, chargePrice: chargeOf(p), chargeBy: billing === 'Chargeable' ? U.name : '',
        handoverName: custName, handoverContact: str(p.contact), handoverDate: p.issueDate, handoverFrom: r.branch, closedAt: iso(), closureRemark: 'Handed over to customer – no installation' });
      history('requests', r.id, 'Handed over to customer ' + custName + ' at ' + S.locName(r.branch) + ' on ' + p.issueDate + ' · ' + billing + (billing === 'Chargeable' ? ' ₹' + chargeOf(p) + '/unit' : '') + ' · ' + issuedAlloc.map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + ') + (sub ? ' · substitute spare ' + S.spareName(sc) + ' (' + sc + ')' : '') + (p.newSerial ? ' · serial ' + p.newSerial : '') + ' · no installation, request closed', p.remarks, U);
      closeCall(r);
      return { status: 'CLOSED' };
    }
    update('requests', r.id, { status: 'ISSUED', issuedAt: iso(), engReceivedDate: '', engReceivedAt: '', engineer: eng.empId, engineerName: eng.name, issueDate: p.issueDate, issuedQty: qty, issuedSpare: sc, issuedAlloc: issuedAlloc, alloc: [], newSerial: p.newSerial || '', replacementType: billing, chargePrice: chargeOf(p), chargeBy: billing === 'Chargeable' ? U.name : '' });
    history('requests', r.id, 'Issued to ' + eng.name + ' · ' + billing + (billing === 'Chargeable' ? ' ₹' + chargeOf(p) + '/unit' : '') + ' · ' + issuedAlloc.map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + ') + (sub ? ' · substitute spare ' + S.spareName(sc) + ' (' + sc + ')' : '') + (p.newSerial ? ' · serial ' + p.newSerial : ''), p.remarks, U);
    var eu = S.userForEmp(eng.empId);
    if (eu) notify({ event: 'ISSUED_TO_ENGINEER', userIds: [eu.userId], ref: r.id, subject: '[SIMS] Spare issued to you for call ' + r.callNo, body: qty + ' × ' + S.spareName(sc) + '. Record the replacement in SIMS after installing.' });
    return { status: 'ISSUED' };
  });

  // Engineer (or branch on their behalf) records the replacement at site.
  // Engineer confirms the issued spare reached them (date from the calendar). Optional: replacement can be recorded without it.
  // The Branch Team may confirm on the engineer's behalf (e.g. engineer without a SIMS login), so the request never gets stuck.
  action('confirmEngReceipt', ['ENGINEER', 'BRANCH_TEAM'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    need(r.status === 'ISSUED', r.id + ' is not with an engineer (status: ' + S.REQ_STATUS[r.status].label + ').');
    if (U.role === 'ENGINEER') need(r.engineer === U.empId, r.id + ' was issued to ' + r.engineerName + '.');
    else ownBranch(U, r.branch);
    need(!r.engReceivedDate, 'Receipt already confirmed on ' + r.engReceivedDate + '.');
    var d = dateOk(p.receivedDate, 'received date', r.issueDate, S.isDirect(r) ? 'the dispatch date' : 'the issue date');
    update('requests', r.id, { engReceivedDate: d, engReceivedAt: iso() });
    closeDirectDispatch(r, d, U, U.role === 'ENGINEER' ? '' : 'for ' + r.engineerName);
    history('requests', r.id, 'Received by engineer on ' + d + (U.role === 'ENGINEER' ? '' : ' (confirmed by Branch Team for ' + r.engineerName + ')'), p.remarks, U);
    return { id: r.id };
  });
  action('recordReplacement', ['ENGINEER', 'BRANCH_TEAM'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    if (U.role === 'ENGINEER') need(r.engineer === U.empId, 'This spare was issued to ' + (r.engineerName || 'another engineer') + '.');
    else ownBranch(U, r.branch);
    need(r.status === 'ISSUED', r.id + ' is not with an engineer (status: ' + S.REQ_STATUS[r.status].label + ').');
    var engRcv = dateOk(r.engReceivedDate || p.receivedDate || r.issueDate, 'spare received date (by engineer)', r.issueDate, 'the issue date');
    dateOk(p.installDate, 'spare replacement date', engRcv, 'the date the engineer received the spare');
    closeDirectDispatch(r, engRcv, U, 'replacement recorded');
    need(p.closureRemark && String(p.closureRemark).trim(), 'Closure remark is required.');
    var signoff = str(p.customerSignoff);
    var working = p.spareWorking || 'Working';
    need(S.SPARE_WORKING.indexOf(working) >= 0, 'Select whether the spare is working after replacement.');
    if (working === 'Not working') need(str(p.workingRemark), 'Describe the problem – the spare is not working.');
    var sc = r.issuedSpare || r.spare, qty = r.issuedQty || r.qty;
    (r.issuedAlloc || [{ ledger: 'NEW', qty: qty }]).forEach(function (a) {
      txn({ type: 'INSTALL', spare: sc, qty: a.qty, from: { loc: 'ENGR', ledger: 'ENGINEER', status: 'Issued to ' + r.engineerName + ' · call ' + r.callNo }, to: { loc: 'SITE', ledger: 'CUSTOMER', status: 'Installed · call ' + r.callNo }, ref: r.id + (signoff ? ' / sign-off ' + signoff : ''), remarks: p.closureRemark }, U);
    });
    var fltIds = [], returnable = r.returnable !== 'No';
    if (returnable) {
      for (var i = 0; i < qty; i++) {
        var fid = nextId('FLT');
        fltIds.push(fid);
        insert('faulty', {
          id: fid, ts: iso(), reqId: r.id, callNo: r.callNo, customer: r.customer, branch: r.branch, spare: sc,
          installedLedger: (r.issuedAlloc && r.issuedAlloc[0] && r.issuedAlloc[0].ledger) || 'NEW', engineer: r.engineer, engineerName: r.engineerName, installedAt: p.installDate, newSerial: p.newSerial || r.newSerial || '',
          status: 'PENDING_RETURN', location: 'SITE', oldSerial: '', condition: '', photo: '', returnDate: '', returnTo: '',
          reminderLevel: 0, repairLevel: 0, history: [{ ts: iso(), user: U.userId, name: U.name, action: 'Task created: Collect faulty spare', remarks: 'Replaced at call ' + r.callNo }]
        });
      }
    }
    update('requests', r.id, { status: returnable ? 'INSTALLED' : 'CLOSED', installDate: p.installDate, engReceivedDate: engRcv, closureRemark: p.closureRemark, customerSignoff: signoff,
      installPhoto: p.photo || '', newSerial: p.newSerial || r.newSerial || '', fltIds: fltIds, replacedBy: U.userId, replacedByName: U.name, closedAt: returnable ? '' : iso(),
      spareWorking: working, spareWorkingDate: p.installDate, spareWorkingRemark: str(p.workingRemark), workingLog: [{ date: p.installDate, working: working, remarks: str(p.workingRemark), by: U.userId, name: U.name, ts: iso() }] });
    history('requests', r.id, 'Spare replaced at site on ' + p.installDate + ' (received by engineer ' + engRcv + ') · spare ' + working.toLowerCase() + (returnable ? ' · faulty spare to be returned' : ' · non-returnable, request closed'), p.closureRemark + (signoff ? ' · signed off by ' + signoff : '') + (working === 'Not working' ? ' · problem: ' + str(p.workingRemark) : ''), U);
    if (working === 'Not working') notWorkingAlert(r, p.installDate, str(p.workingRemark), U);
    var c = S.call(r.callNo); if (c) update('calls', c.id, { status: 'Spare Installed' });
    return { status: returnable ? 'INSTALLED' : 'CLOSED', fltIds: fltIds };
  });

  // Spare issued but not needed: engineer brings it back to branch stock.
  function notWorkingAlert(r, date, remarks, U) {
    notify({ event: 'SPARE_NOT_WORKING', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, ref: r.id, severity: 'crit', subject: '[SIMS] Replaced spare not working · ' + r.id + ' · call ' + r.callNo,
      body: S.spareName(r.issuedSpare || r.spare) + ' at ' + r.customer + ' not working since ' + date + '. ' + remarks + ' Reported by ' + U.name + '.' });
    notify({ event: 'SPARE_NOT_WORKING', roles: ['HO_TRCE'], ref: r.id, severity: 'crit', subject: '[SIMS] Replaced spare not working · ' + r.id + ' · ' + S.locName(r.branch), body: S.spareName(r.issuedSpare || r.spare) + ', call ' + r.callNo + '. ' + remarks });
  }
  // Spare working / not working can be updated any time after the replacement (e.g. it fails a few days later)
  action('updateSpareWorking', ['ENGINEER', 'BRANCH_TEAM', 'BRANCH_TRCE', 'HELPDESK'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    need(r.installDate, r.id + ' has no replacement recorded yet.');
    if (U.role === 'ENGINEER') need(r.engineer === U.empId || r.raisedBy === U.userId, 'Only the engineer of ' + r.id + ' can update it.');
    else if (U.role !== 'HELPDESK') ownBranch(U, r.branch);
    need(S.SPARE_WORKING.indexOf(p.working) >= 0, 'Select Working or Not working.');
    var d = dateOk(p.date, 'status date', r.installDate, 'the spare replacement date');
    if (p.working === 'Not working') need(str(p.remarks), 'Describe the problem – the spare is not working.');
    var log = (r.workingLog || []).concat([{ date: d, working: p.working, remarks: str(p.remarks), by: U.userId, name: U.name, ts: iso() }]);
    update('requests', r.id, { spareWorking: p.working, spareWorkingDate: d, spareWorkingRemark: str(p.remarks), workingLog: log });
    history('requests', r.id, 'Spare status updated: ' + p.working.toLowerCase() + ' on ' + d, p.remarks, U);
    if (p.working === 'Not working') notWorkingAlert(r, d, str(p.remarks), U);
    return { id: r.id, working: p.working };
  });
  action('returnUnused', ['ENGINEER', 'BRANCH_TEAM'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    if (U.role === 'ENGINEER') need(r.engineer === U.empId, 'This spare was issued to another engineer.');
    else ownBranch(U, r.branch);
    need(r.status === 'ISSUED', r.id + ' is not with an engineer.');
    need(p.remarks, 'Say why the spare was not used.');
    closeDirectDispatch(r, S.todayStr(), U, 'returned unused');
    var sc = r.issuedSpare || r.spare;
    (r.issuedAlloc || []).forEach(function (a) {
      move(r.branch, sc, B(a.ledger, 'AVL'), a.qty);
      txn({ type: 'RETURN_UNUSED', spare: sc, qty: a.qty, from: { loc: 'ENGR', ledger: 'ENGINEER', status: 'Issued to ' + r.engineerName + ' · call ' + r.callNo }, to: bucketPlace(r.branch, a.ledger, 'AVL'), ref: r.id, remarks: p.remarks }, U);
    });
    update('requests', r.id, { status: 'CANCELLED', issuedAlloc: [] });
    history('requests', r.id, 'Spare returned unused to branch stock', p.remarks, U);
    var c = S.call(r.callNo); if (c && c.status === 'Spare Requested') update('calls', c.id, { status: 'Open' });
    return { status: 'CANCELLED' };
  });

  action('updateCall', ['BRANCH_TEAM', 'BRANCH_TRCE', 'HO_ADMIN'], function (p, U) {
    var c = S.call(p.ticketNo); need(c, 'Service call not found.');
    ownBranch(U, c.branch);
    need(S.CALL_STATUS.indexOf(p.status) >= 0, 'Choose a valid call status.');
    var patch = { status: p.status };
    if (p.status === 'Closed') patch.closeDate = p.closeDate || S.todayStr();
    update('calls', c.id, patch);
    return {};
  });

  /* =====================================================================
     ACTION 3/4 – Faulty spare collection and receipt
     ===================================================================== */
  action('submitFaultyReturn', ['BRANCH_TEAM', 'BRANCH_TRCE', 'ENGINEER'], function (p, U) {
    var f = find('faulty', p.id); need(f, 'Faulty record not found.');
    if (U.role === 'ENGINEER') need(f.engineer === U.empId, 'This faulty spare is assigned to ' + (f.engineerName || 'another engineer') + '.');
    else ownBranch(U, f.branch);
    // returnTo: 'BRANCH' or an HO TRCE location (HO = Mumbai, HO-PUN, HO-AMD)
    var hoTo = !p.returnTo || p.returnTo === 'BRANCH' ? '' : S.normLoc(p.returnTo);
    if (hoTo) need(S.isHO(hoTo), 'Choose where the faulty spare goes: Branch TRCE or HO TRCE – Mumbai / Pune / Ahmedabad.');
    if (!hoTo) need(S.branchHasTrce(f.branch), S.locName(f.branch) + ' has no Branch TRCE – send the faulty spare to an HO TRCE location.');
    need(f.status === 'PENDING_RETURN', f.id + ' has already been returned.');
    need(p.oldSerial && String(p.oldSerial).trim(), 'Old spare serial number is required.');
    need(p.returnDate, 'Return date is required.');
    need(p.returnDate <= S.todayStr(), 'Return date cannot be in the future.');
    need(S.FAULT_CONDITIONS.indexOf(p.condition) >= 0, 'Select the condition of the returned spare.');
    var toHO = !!hoTo;
    var courier = toHO || p.courier ? courierOf(p) : '';
    var status = toHO ? 'IN_TRANSIT_HO' : 'RETURN_SUBMITTED';
    update('faulty', f.id, { status: status, oldSerial: String(p.oldSerial).trim(), returnDate: p.returnDate, condition: p.condition, photo: p.photo || '', returnTo: toHO ? hoTo : f.branch, courier: courier, docketNo: p.docketNo || '', dispatchDate: p.dispatchDate || '', location: toHO ? 'IN_TRANSIT' : f.branch, returnedBy: U.userId, returnedByName: U.name });
    history('faulty', f.id, toHO ? 'Returned directly to ' + S.hoName(hoTo) + (courier ? ' via ' + courier + ' ' + (p.docketNo || '') : '') : 'Handed over to Branch TRCE', p.condition + (p.remarks ? ' · ' + p.remarks : ''), U);
    txn({ type: 'FAULTY_RETURN', spare: f.spare, qty: 1, from: f.opening ? { loc: f.branch, ledger: 'FAULTY', status: 'Opening stock · pending return to HO' } : { loc: 'SITE', ledger: 'CUSTOMER', status: 'Removed at call ' + f.callNo }, to: { loc: toHO ? hoTo : f.branch, ledger: 'FAULTY', status: toHO ? 'Sent To HO' : 'Returned · awaiting receipt' }, ref: f.id + ' / S/N ' + p.oldSerial, remarks: p.condition }, U);
    if (toHO) notify({ event: 'FAULTY_TO_HO', roles: ['HO_TRCE'], hoLoc: hoTo, ref: f.id, subject: '[SIMS] Faulty ' + S.spareName(f.spare) + ' sent to ' + S.hoName(hoTo) + ' from ' + S.locName(f.branch), body: 'S/N ' + p.oldSerial + ', courier ' + courier + ' ' + (p.docketNo || '') });
    return { status: status };
  });

  action('receiveFaulty', ['BRANCH_TRCE', 'HO_TRCE'], function (p, U) {
    var f = find('faulty', p.id); need(f, 'Faulty record not found.');
    var loc;
    if (f.status === 'RETURN_SUBMITTED') { need(U.role === 'BRANCH_TRCE', 'This spare is with the branch – Branch TRCE receives it.'); ownBranch(U, f.branch); loc = f.branch; }
    else if (f.status === 'IN_TRANSIT_HO') { loc = S.fltHoLoc(f); need(U.role === 'HO_TRCE', 'This spare is on its way to ' + S.hoName(loc) + ' – its HO TRCE receives it.'); ownHo(U, loc, f.id); }
    else throw SimsError(f.id + ' is not waiting to be received (status: ' + S.FLT_STATUS[f.status].label + ').');
    var sent = f.status === 'IN_TRANSIT_HO' && f.sentToHoAt ? localDay(f.sentToHoAt) : (f.dispatchDate || f.returnDate || '');
    var rcvDate = dateOk(p.receivedDate, 'received date', sent, f.status === 'IN_TRANSIT_HO' ? 'the date it was sent' : 'the return date');
    update('faulty', f.id, { status: 'AWAITING_REPAIR', location: loc, awaitingSince: iso(), receivedDate: rcvDate, branchReceivedDate: S.isHO(loc) ? (f.branchReceivedDate || '') : rcvDate, hoReceivedDate: S.isHO(loc) ? rcvDate : '', hoLoc: S.isHO(loc) ? loc : (f.hoLoc || ''), firstReceivedAt: f.firstReceivedAt || iso(), reminderLevel: 0, repairLevel: 0, assignedTo: '', assignedToName: '' });
    history('faulty', f.id, 'Received at ' + S.locName(loc) + ' on ' + rcvDate + (S.isHO(loc) ? ' · to be handed over to a TRCE engineer' : ' · awaiting repair'), p.remarks, U);
    txn({ type: 'FAULTY_RECEIPT', spare: f.spare, qty: 1, from: { loc: loc, ledger: 'FAULTY', status: f.status === 'IN_TRANSIT_HO' ? 'Sent To HO' : 'Returned · awaiting receipt' }, to: { loc: loc, ledger: 'FAULTY', status: 'Awaiting Repair' }, ref: f.id + ' / S/N ' + f.oldSerial + ' / recd ' + rcvDate, remarks: p.remarks }, U);
    // close the request once every faulty unit of it has come back
    if (f.reqId) {
      var r = find('requests', f.reqId);
      if (r && r.status === 'INSTALLED') {
        var open = st.faulty.filter(function (x) { return x.reqId === r.id && x.id !== f.id && (x.status === 'PENDING_RETURN'); }).length;
        if (!open) { update('requests', r.id, { status: 'CLOSED', closedAt: iso() }); history('requests', r.id, 'Closed · faulty spare received', '', U); }
      }
    }
    if (S.isHO(loc) && p.assignTo) assignTo(find('faulty', f.id), p.assignTo, p.remarks, U);
    return { location: loc };
  });

  /* Central TRCE (Mumbai) does not repair: HO TRCE hands each faulty unit to a TRCE engineer of the Central TRCE. */
  // where a faulty unit on its way to HO goes (before 1.2: Mumbai)
  S.fltHoLoc = function (f) { return S.isHO(f.returnTo) ? f.returnTo : S.isHO(f.hoLoc) ? f.hoLoc : S.isHO(f.location) ? f.location : HO; };
  S.trceEngineers = function (loc) { return S.users.filter(function (u) { return u.role === 'TRCE_ENGINEER' && u.active !== false && (!loc || S.worksAt(u, loc)); }); };
  function assignTo(f, userId, remarks, U) {
    var e = S.users.filter(function (u) { return u.userId === userId && u.role === 'TRCE_ENGINEER' && u.active !== false; })[0];
    need(e, 'Select a TRCE engineer of the Central TRCE.');
    ownHo(U, f.location, f.id);
    need(S.worksAt(e, f.location), e.name + ' works at ' + S.hoNames(S.hoLocsOf(e)) + ' – choose a TRCE engineer of ' + S.hoName(f.location) + '.');
    need(S.isHO(f.location) && (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS'), f.id + ' is not in the HO repair queue.');
    var prev = f.assignedToName;
    update('faulty', f.id, { assignedTo: e.userId, assignedToName: e.name, assignedAt: iso() });
    history('faulty', f.id, (prev ? 'Re-assigned from ' + prev + ' to ' : 'Handed over to TRCE engineer ') + e.name, remarks, U);
    txn({ type: 'REPAIR_HANDOVER', spare: f.spare, qty: 1, from: { loc: f.location, ledger: 'FAULTY', status: prev ? 'With ' + prev : 'With HO TRCE' }, to: { loc: f.location, ledger: 'FAULTY', status: 'With TRCE engineer ' + e.name }, ref: f.id + ' / S/N ' + f.oldSerial, remarks: remarks }, U);
    notify({ event: 'REPAIR_ASSIGNED', userIds: [e.userId], ref: f.id, subject: '[SIMS] Faulty ' + S.spareName(f.spare) + ' handed over to you for repair', body: 'S/N ' + f.oldSerial + ' from ' + S.locName(f.branch) + '. Handed over by ' + U.name + '.' });
  }
  action('assignRepair', ['HO_TRCE'], function (p, U) {
    var ids = p.ids || (p.id ? [p.id] : []);
    need(ids.length, 'Select the faulty units to hand over.');
    ids.forEach(function (id) { var f = find('faulty', id); need(f, 'Faulty record ' + id + ' not found.'); assignTo(f, p.engineer, p.remarks, U); });
    return { count: ids.length };
  });

  /* =====================================================================
     ACTION 5/6 – Repair at branch TRCE and at HO repair centre
     ===================================================================== */
  function repairActor(f, U) {
    if (S.isHO(f.location)) {
      need(U.role === 'TRCE_ENGINEER', 'Repairs at the Central TRCE are done by TRCE engineers. HO TRCE hands the unit over to one.');
      need(f.assignedTo, f.id + ' has not been handed over to a TRCE engineer yet.');
      need(f.assignedTo === U.userId, f.id + ' is with ' + (f.assignedToName || 'another TRCE engineer') + '.');
    }
    else { need(U.role === 'BRANCH_TRCE', 'Branch TRCE handles repairs at ' + S.locName(f.location) + '.'); ownBranch(U, f.location); }
  }
  action('startRepair', ['BRANCH_TRCE', 'TRCE_ENGINEER'], function (p, U) {
    var f = find('faulty', p.id); need(f, 'Faulty record not found.');
    need(f.status === 'AWAITING_REPAIR', f.id + ' is not awaiting repair.');
    repairActor(f, U);
    update('faulty', f.id, { status: 'REPAIR_IN_PROGRESS', repairStartedAt: iso(), technician: U.userId, technicianName: U.name });
    history('faulty', f.id, 'Repair started at ' + S.locName(f.location), p.remarks, U);
    txn({ type: 'REPAIR_START', spare: f.spare, qty: 1, from: { loc: f.location, ledger: 'FAULTY', status: 'Awaiting Repair' }, to: { loc: f.location, ledger: 'FAULTY', status: 'Repair In Progress' }, ref: f.id + ' / S/N ' + f.oldSerial, remarks: p.remarks }, U);
    return {};
  });

  action('repairOutcome', ['BRANCH_TRCE', 'TRCE_ENGINEER'], function (p, U) {
    var f = find('faulty', p.id); need(f, 'Faulty record not found.');
    need(f.status === 'REPAIR_IN_PROGRESS' || f.status === 'AWAITING_REPAIR', f.id + ' is not on the repair bench.');
    repairActor(f, U);
    var atHO = S.isHO(f.location), loc = f.location;
    var fromPlace = { loc: loc, ledger: 'FAULTY', status: S.FLT_STATUS[f.status].label };
    var ref = f.id + ' / S/N ' + f.oldSerial;
    var common = { repairRemarks: p.remarks || '', repairFindings: str(p.findings), componentsReplaced: p.components || '', repairCost: Number(p.cost) || 0, repairedBy: U.userId, repairedByName: U.name, repairLoc: loc, repairCompletedAt: iso() };
    var res = {};
    // components used on this repair (Components Inventory) are taken from the engineer's own stock in the same transaction
    if (p.parts && p.parts.length && S.consumeForRepair) res.consumption = S.consumeForRepair(f, p.parts, U, { token: p.token, remarks: p.partsRemarks || p.remarks, outcome: p.outcome });
    if (p.outcome === 'REPAIRED') {
      var bucket = 'REP_TRCE';
      move(loc, f.spare, bucket, 1);
      update('faulty', f.id, Object.assign({ status: 'REPAIRED', closedAt: iso(), outcome: atHO ? 'REPAIRED_HO' : 'REPAIRED_BRANCH' }, common));
      history('faulty', f.id, 'Repaired at ' + S.locName(loc) + (atHO ? ' by ' + U.name + ' · held with TRCE engineer for handover to HO stock' : ' · held with Branch TRCE for handover to the Branch Team'), p.remarks, U);
      txn({ type: 'REPAIR_OK', spare: f.spare, qty: 1, from: fromPlace, to: { loc: loc, ledger: 'REPAIRED', status: S.BUCKETS[bucket].label }, ref: ref, remarks: p.components }, U);
    } else if (p.outcome === 'NOT_REPAIRABLE') {
      need(!atHO, 'At HO choose Repaired or Recommend scrap.');
      var courier = courierOf(p), hoTo = S.normLoc(p.hoLoc || HO);
      need(S.isHO(hoTo), 'Choose the HO TRCE location the unit is sent to.');
      update('faulty', f.id, Object.assign({ status: 'IN_TRANSIT_HO', returnTo: hoTo, hoLoc: hoTo, courier: courier, docketNo: p.docketNo || '', branchVerdict: 'Not repairable at branch', location: 'IN_TRANSIT', sentToHoAt: iso() }, common));
      history('faulty', f.id, 'Not repairable at branch · sent to ' + S.hoName(hoTo) + ' repair centre via ' + courier + ' ' + (p.docketNo || ''), p.remarks, U);
      txn({ type: 'SEND_TO_HO', spare: f.spare, qty: 1, from: fromPlace, to: { loc: hoTo, ledger: 'FAULTY', status: 'Sent To HO' }, ref: ref + ' / ' + courier + ' ' + (p.docketNo || ''), remarks: p.remarks }, U);
      notify({ event: 'FAULTY_TO_HO', roles: ['HO_TRCE'], hoLoc: hoTo, ref: f.id, subject: '[SIMS] Not repairable at ' + S.locName(loc) + ': ' + S.spareName(f.spare) + ' coming to HO', body: 'S/N ' + f.oldSerial + ' · ' + (p.remarks || '') });
    } else if (p.outcome === 'SCRAP') {
      need(atHO, 'Only the Central TRCE can recommend scrap. Send it to HO first.');
      need(p.remarks, 'Give the reason for recommending scrap.');
      var s = S.spare(f.spare);
      var sid = nextId('SCR');
      insert('scrap', { id: sid, ts: iso(), fltId: f.id, spare: f.spare, serial: f.oldSerial, branch: f.branch, loc: loc, value: s ? s.unitPrice : 0, reason: p.remarks, status: 'APPROVAL_PENDING', recommendedBy: U.userId, recommendedByName: U.name, history: [] });
      update('faulty', f.id, Object.assign({ status: 'SCRAP_RECOMMENDED', scrapId: sid, outcome: 'SCRAP' }, common));
      history('faulty', f.id, 'Scrap recommended by TRCE engineer ' + U.name + ' (' + sid + ')', p.remarks, U);
      history('scrap', sid, 'Scrap recommended', p.remarks, U);
      txn({ type: 'SCRAP_RECOMMEND', spare: f.spare, qty: 1, from: fromPlace, to: { loc: loc, ledger: 'SCRAP', status: 'Approval Pending' }, ref: sid + ' / ' + ref, approval: 'Pending HO Admin', remarks: p.remarks }, U);
      notify({ event: 'SCRAP_APPROVAL', roles: ['HO_ADMIN'], ref: sid, severity: 'warn', subject: '[SIMS] Scrap approval needed: ' + S.spareName(f.spare) + ' S/N ' + f.oldSerial, body: 'Book value ₹' + (s ? s.unitPrice : 0) + '. Reason: ' + p.remarks });
      res.scrapId = sid;
    } else throw SimsError('Choose a repair outcome.');
    return res;
  });

  // Central TRCE: units handed over by TRCE engineers wait (still "With TRCE") until HO TRCE confirms receipt
  S.pendingHandover = function (loc, sc) {
    return (S.state().handovers || []).reduce(function (a, x) { return a + (x.status === 'PENDING' && x.loc === loc && (!sc || x.spare === sc) ? x.qty : 0); }, 0);
  };
  S.heldWithTrce = function (loc, sc) { return Math.max(0, S.stockRow(loc, sc).REP_TRCE - S.pendingHandover(loc, sc)); };

  // Repaired units are handed over: Branch TRCE → Branch Team (straight into branch repaired stock), or
  // TRCE engineer → HO TRCE (a handover record HO TRCE must receive before the units join HO repaired stock).
  action('handoverRepaired', ['BRANCH_TRCE', 'TRCE_ENGINEER'], function (p, U) {
    var s = activeSpare(p.spare), q = checkQty(p.qty), loc = actorLoc(U);
    if (S.isHO(loc)) {
      var free = S.heldWithTrce(loc, s.code);
      need(q <= free, 'Only ' + free + ' repaired ' + s.desc + ' not yet handed over at the Central TRCE.');
      var hid = nextId('HOV');
      insert('handovers', { id: hid, ts: iso(), loc: loc, spare: s.code, qty: q, status: 'PENDING', by: U.userId, byName: U.name, remarks: p.remarks || '', history: [] });
      history('handovers', hid, 'Handed over to ' + S.hoName(loc) + ' by TRCE engineer ' + U.name, p.remarks, U);
      notify({ event: 'REPAIRED_HANDOVER', roles: ['HO_TRCE'], hoLoc: loc, ref: hid, subject: '[SIMS] ' + q + ' repaired ' + s.desc + ' handed over by ' + U.name + ' – receive it', body: 'Repair bench → Handed over by TRCE engineers: confirm receipt to move it into HO repaired stock.' });
      return { id: hid };
    }
    move(loc, s.code, 'REP_TRCE', -q);
    move(loc, s.code, 'REP_AVL', q);
    txn({ type: 'HANDOVER', spare: s.code, qty: q, from: bucketPlace(loc, 'REPAIRED', 'TRCE'), to: bucketPlace(loc, 'REPAIRED', 'AVL'), ref: loc === HO ? 'TRCE engineer ' + U.name + ' → HO TRCE' : 'Branch TRCE → Branch Team', remarks: p.remarks }, U);
    notify({ event: 'REPAIRED_HANDOVER', roles: loc === HO ? ['HO_TRCE'] : ['BRANCH_TEAM'], branch: loc === HO ? '' : loc, ref: s.code, subject: '[SIMS] ' + q + ' repaired ' + s.desc + ' handed over by ' + U.name, body: 'Now in ' + S.locName(loc) + ' repaired stock, available to ' + (loc === HO ? 'dispatch.' : 'issue.') });
    return {};
  });

  // HO TRCE confirms a TRCE engineer's handover → units move into HO repaired stock (available to dispatch)
  action('receiveHandover', ['HO_TRCE'], function (p, U) {
    var x = find('handovers', p.id); need(x, 'Handover ' + p.id + ' not found.');
    need(x.status === 'PENDING', x.id + ' has already been received.');
    var xl = x.loc || HO; ownHo(U, xl, x.id);
    var s = S.spare(x.spare), held = S.stockRow(xl, x.spare).REP_TRCE;
    need(held >= x.qty, 'Only ' + held + ' repaired ' + (s ? s.desc : x.spare) + ' are with the Central TRCE – check the stock ledger.');
    var d = dateOk(p.receivedDate, 'received date', localDay(x.ts), 'the handover date');
    move(xl, x.spare, 'REP_TRCE', -x.qty);
    move(xl, x.spare, 'REP_AVL', x.qty);
    update('handovers', x.id, { status: 'RECEIVED', receivedAt: iso(), receivedDate: d, receivedBy: U.userId, receivedByName: U.name });
    history('handovers', x.id, 'Received by HO TRCE ' + U.name + ' into HO repaired stock', p.remarks, U);
    txn({ type: 'HANDOVER', spare: x.spare, qty: x.qty, from: bucketPlace(xl, 'REPAIRED', 'TRCE'), to: bucketPlace(xl, 'REPAIRED', 'AVL'), ref: x.id + ' · TRCE engineer ' + x.byName + ' → HO TRCE ' + U.name, remarks: p.remarks || x.remarks }, U);
    notify({ event: 'HANDOVER_RECEIVED', userIds: [x.by], ref: x.id, subject: '[SIMS] HO TRCE received ' + x.qty + ' repaired ' + (s ? s.desc : x.spare), body: 'Received on ' + d + ' by ' + U.name + '. Now in HO repaired stock.' });
    return {};
  });

  /* =====================================================================
     Scrap approval and disposal (HO Admin)
     ===================================================================== */
  action('scrapDecision', ['HO_ADMIN'], function (p, U) {
    var s = find('scrap', p.id); need(s, 'Scrap record not found.');
    need(s.status === 'APPROVAL_PENDING', s.id + ' is not pending approval.');
    if (p.decision === 'APPROVE') {
      update('scrap', s.id, { status: 'APPROVED', approvedBy: U.userId, approvedByName: U.name, approvedAt: iso() });
      history('scrap', s.id, 'Scrap approved', p.remarks, U);
      update('faulty', s.fltId, { status: 'SCRAPPED', closedAt: iso() });
      history('faulty', s.fltId, 'Scrap approved by HO Admin', p.remarks, U);
      txn({ type: 'SCRAP_APPROVE', spare: s.spare, qty: 1, from: { loc: s.loc || HO, ledger: 'SCRAP', status: 'Approval Pending' }, to: { loc: s.loc || HO, ledger: 'SCRAP', status: 'Approved' }, ref: s.id + ' / S/N ' + s.serial, approval: 'Approved by ' + U.name, remarks: p.remarks }, U);
    } else {
      need(p.remarks, 'Give a reason for rejecting the scrap recommendation.');
      update('scrap', s.id, { status: 'REJECTED', approvedBy: U.userId, approvedByName: U.name, approvedAt: iso() });
      history('scrap', s.id, 'Scrap rejected', p.remarks, U);
      update('faulty', s.fltId, { status: 'AWAITING_REPAIR', location: s.loc || HO, awaitingSince: iso(), repairLevel: 0 });
      history('faulty', s.fltId, 'Scrap rejected by HO Admin · back to the TRCE engineer for repair', p.remarks, U);
      txn({ type: 'SCRAP_REJECT', spare: s.spare, qty: 1, from: { loc: s.loc || HO, ledger: 'SCRAP', status: 'Approval Pending' }, to: { loc: s.loc || HO, ledger: 'FAULTY', status: 'Awaiting Repair' }, ref: s.id + ' / S/N ' + s.serial, approval: 'Rejected by ' + U.name, remarks: p.remarks }, U);
      var fr = find('faulty', s.fltId);
      notify({ event: 'SCRAP_REJECTED', roles: ['HO_TRCE'], hoLoc: s.loc || HO, userIds: fr && fr.assignedTo ? [fr.assignedTo] : [], ref: s.id, subject: '[SIMS] Scrap ' + s.id + ' rejected – retry repair', body: p.remarks });
    }
    return {};
  });

  action('disposeScrap', ['HO_ADMIN', 'HO_TRCE'], function (p, U) {
    var ids = p.ids || [];
    need(ids.length, 'Select the approved scrap items to dispose.');
    need(p.vendor && String(p.vendor).trim(), 'Enter the e-waste vendor / buyer.');
    ids.forEach(function (id) {
      var s = find('scrap', id); need(s, 'Scrap record ' + id + ' not found.');
      need(s.status === 'APPROVED', id + ' is not approved for disposal.');
      ownHo(U, s.loc || HO, id);
      update('scrap', id, { status: 'DISPOSED', disposedAt: iso(), vendor: String(p.vendor).trim(), disposedBy: U.userId, disposedByName: U.name });
      history('scrap', id, 'Disposed through ' + p.vendor, p.remarks, U);
      txn({ type: 'SCRAP_DISPOSE', spare: s.spare, qty: 1, from: { loc: s.loc || HO, ledger: 'SCRAP', status: 'Approved' }, to: { loc: 'VENDOR', ledger: 'SCRAP', status: 'Disposed' }, ref: id + ' / ' + p.vendor, approval: 'Approved earlier by ' + (s.approvedByName || 'HO Admin'), remarks: p.vendor }, U);
    });
    return { count: ids.length };
  });

  /* =====================================================================
     Stock adjustment, write-off, reconciliation, opening stock
     ===================================================================== */
  var ADJUSTABLE = ['NEW_AVL', 'REP_AVL', 'REP_TRCE'];
  S.ADJUSTABLE = ADJUSTABLE;
  function applyAdjustment(a, U, approval) {
    var b = S.BUCKETS[a.bucket];
    move(a.loc, a.spare, a.bucket, a.delta);
    var place = { loc: a.loc, ledger: b.ledger, status: b.label };
    var other = { loc: a.delta < 0 && a.type === 'WRITE_OFF' ? '-' : 'ADJ', ledger: a.type === 'WRITE_OFF' ? 'WRITE_OFF' : 'ADJUSTMENT', status: a.type === 'RECONCILIATION' ? 'Physical count variance' : a.type === 'WRITE_OFF' ? 'Written off' : 'Stock adjustment' };
    txn({ type: a.type, spare: a.spare, qty: Math.abs(a.delta), from: a.delta > 0 ? other : place, to: a.delta > 0 ? place : other, ref: a.id + (a.ref ? ' / ' + a.ref : ''), approval: approval, remarks: a.reason }, U);
  }
  action('requestAdjustment', ['HO_TRCE', 'BRANCH_TRCE', 'HO_ADMIN'], function (p, U) {
    var loc = U.role === 'HO_ADMIN' ? S.normLoc(p.loc) : actorLoc(U);
    need(S.isHO(loc) || S.branch(loc), 'Choose a location.');
    var s = activeSpare(p.spare);
    need(ADJUSTABLE.indexOf(p.bucket) >= 0, 'Choose which stock to adjust.');
    var d = int(p.delta); need(d && isFinite(d), 'Enter a non-zero quantity (+ to add, – to reduce).');
    need(['ADJUSTMENT', 'WRITE_OFF'].indexOf(p.type) >= 0, 'Choose adjustment or write-off.');
    if (p.type === 'WRITE_OFF') need(d < 0, 'A write-off must reduce stock (negative quantity).');
    need(p.reason && p.reason.length >= 5, 'Explain the reason (at least 5 characters).');
    if (d < 0) need(S.stockRow(loc, s.code)[p.bucket] + d >= 0, 'Only ' + S.stockRow(loc, s.code)[p.bucket] + ' in that stock – cannot reduce by ' + (-d) + '.');
    var id = nextId('ADJ');
    var rec = insert('adjustments', { id: id, ts: iso(), type: p.type, loc: loc, spare: s.code, bucket: p.bucket, delta: d, reason: p.reason, status: 'PENDING', by: U.userId, byName: U.name });
    if (U.role === 'HO_ADMIN') {
      applyAdjustment(rec, U, 'Raised & approved by HO Admin ' + U.name);
      update('adjustments', id, { status: 'APPROVED', decidedBy: U.userId, decidedByName: U.name, decidedAt: iso() });
    } else {
      notify({ event: 'ADJUSTMENT_APPROVAL', roles: ['HO_ADMIN'], ref: id, severity: 'warn', subject: '[SIMS] ' + (p.type === 'WRITE_OFF' ? 'Write-off' : 'Stock adjustment') + ' ' + id + ' needs approval', body: (d > 0 ? '+' : '') + d + ' × ' + s.desc + ' at ' + S.locName(loc) + '. ' + p.reason });
    }
    return { id: id };
  });

  action('decideAdjustment', ['HO_ADMIN'], function (p, U) {
    var a = find('adjustments', p.id); need(a, 'Adjustment not found.');
    need(a.status === 'PENDING', a.id + ' is already decided.');
    if (p.decision === 'APPROVE') {
      if (a.type === 'TRANSIT_SHORTAGE') {
        txn({ type: 'WRITE_OFF', spare: a.spare, qty: Math.abs(a.delta), from: { loc: '-', ledger: 'WRITE_OFF', status: 'Pending HO Admin approval' }, to: { loc: '-', ledger: 'WRITE_OFF', status: 'Written off (transit loss)' }, ref: a.id + ' / ' + a.ref, approval: 'Approved by ' + U.name, remarks: p.remarks || a.reason }, U);
      } else {
        applyAdjustment(a, U, 'Approved by ' + U.name);
      }
      update('adjustments', a.id, { status: 'APPROVED', decidedBy: U.userId, decidedByName: U.name, decidedAt: iso(), decisionRemarks: p.remarks || '' });
    } else {
      need(p.remarks, 'Give a reason for rejecting.');
      update('adjustments', a.id, { status: 'REJECTED', decidedBy: U.userId, decidedByName: U.name, decidedAt: iso(), decisionRemarks: p.remarks });
    }
    return {};
  });

  action('submitReconciliation', ['HO_TRCE', 'BRANCH_TRCE', 'HO_ADMIN'], function (p, U) {
    var loc = U.role === 'HO_ADMIN' ? S.normLoc(p.loc) : actorLoc(U);
    need(S.isHO(loc) || S.branch(loc), 'Choose a location.');
    var lines = (p.lines || []).filter(function (l) { return l.physical !== '' && l.physical !== undefined && l.physical !== null; });
    need(lines.length, 'Enter at least one physical count.');
    var id = nextId('RCN'), adjIds = [], variances = 0;
    lines.forEach(function (l) {
      var phys = int(l.physical); need(phys >= 0, 'Physical count must be 0 or more (' + S.spareName(l.spare) + ').');
      var sys = S.stockRow(loc, l.spare)[l.bucket];
      l.system = sys; l.physical = phys; l.variance = phys - sys;
      if (l.variance !== 0) {
        variances++;
        var aid = nextId('ADJ');
        var rec = insert('adjustments', { id: aid, ts: iso(), type: 'RECONCILIATION', loc: loc, spare: l.spare, bucket: l.bucket, delta: l.variance, reason: 'Physical count ' + phys + ' vs system ' + sys + (p.remarks ? ' · ' + p.remarks : ''), status: 'PENDING', by: U.userId, byName: U.name, ref: id });
        adjIds.push(aid);
        if (U.role === 'HO_ADMIN') {
          applyAdjustment(rec, U, 'Reconciled & approved by HO Admin ' + U.name);
          update('adjustments', aid, { status: 'APPROVED', decidedBy: U.userId, decidedByName: U.name, decidedAt: iso() });
        }
      }
    });
    insert('recons', { id: id, ts: iso(), loc: loc, lines: lines, adjIds: adjIds, by: U.userId, byName: U.name, remarks: p.remarks || '', variances: variances });
    if (variances && U.role !== 'HO_ADMIN') notify({ event: 'RECON_VARIANCE', roles: ['HO_ADMIN'], ref: id, severity: 'warn', subject: '[SIMS] Stock count ' + id + ' at ' + S.locName(loc) + ': ' + variances + ' variance(s) to approve', body: 'Counted ' + lines.length + ' line(s).' });
    return { id: id, variances: variances, adjIds: adjIds };
  });

  /* =====================================================================
     Opening stock – first-time load of what HO and each branch already hold:
     New, Repaired and Faulty units. HO Admin and HO TRCE. All rows or none.
     Faulty units become one repair record each (serial numbers from the file):
       HO, or a branch with a Branch TRCE → Awaiting Repair at that location;
       a branch without a Branch TRCE   → Pending return, the Branch Team sends it to HO TRCE.
     A location that already has opening stock needs addMore (a second file for it) –
     corrections after go-live go through Stock count / Adjustments, not here.
     ===================================================================== */
  S.OPENING_TYPES = { NEW: 'New', REPAIRED: 'Repaired', FAULTY: 'Faulty' };
  S.OPENING_MAX_ROWS = 1000; S.OPENING_MAX_FAULTY = 500;
  function locRef(v) {
    v = String(v === undefined || v === null ? '' : v).trim(); if (!v) return null;
    var up = v.toUpperCase().replace(/\s+/g, ' ').replace(/[–—]/g, '-');
    if (up === String(HO).toUpperCase() || ['HO', 'HEAD OFFICE', 'MUMBAI HO', 'HO MUMBAI', 'CENTRAL TRCE', 'HEAD OFFICE (CENTRAL TRCE)'].indexOf(up) >= 0) return HO;
    for (var i = 0; i < S.HO_SITES.length; i++) {
      var x = S.HO_SITES[i], c = x.city.toUpperCase();
      if ([x.id, x.code, 'HO ' + c, c + ' HO', 'HO TRCE ' + c, 'HO TRCE - ' + c, 'HO-' + c].indexOf(up) >= 0) return x.code;
    }
    var hits = st.branches.filter(function (b) { return String(b.code).toUpperCase() === up; });
    if (!hits.length) hits = st.branches.filter(function (b) { return String(b.name || '').toUpperCase() === up; });
    return hits.length === 1 ? hits[0].code : null;
  }
  S.locRef = locRef;
  function openingType(v) {
    var x = String(v || 'NEW').trim().toUpperCase();
    if (x === 'NEW' || x === 'FRESH' || x === 'GOOD') return 'NEW';
    if (x === 'REPAIRED' || x === 'REPAIR' || x === 'RFU' || x === 'REFURBISHED') return 'REPAIRED';
    if (x === 'FAULTY' || x === 'DEFECTIVE' || x === 'FAULT') return 'FAULTY';
    return null;
  }
  S.openingType = openingType;
  S.serialList = function (v) { return String(v === undefined || v === null ? '' : v).split(/[,;\n\r|]+/).map(function (x) { return x.trim(); }).filter(Boolean); };
  S.openingLocs = function () { var m = {}; st.txns.forEach(function (t) { if (t.type === 'OPENING') m[t.to.loc] = (m[t.to.loc] || 0) + 1; }); return m; };
  // Check every row first (nothing is posted if one row is wrong); also used by the upload preview.
  // addMore === false (the upload screen, box not ticked) refuses a location that already has opening stock.
  S.checkOpening = function (rows, addMore, who) {
    rows = rows || []; who = who || S.session.user;
    need(rows.length, 'The file has no data rows.');
    need(rows.length <= S.OPENING_MAX_ROWS, 'Upload at most ' + S.OPENING_MAX_ROWS + ' rows at a time – split the file (for example one file per location).');
    var done = S.openingLocs(), out = [], faulty = 0, serials = {};
    st.faulty.forEach(function (f) { if (f.status !== 'SCRAPPED' && f.status !== 'REPAIRED' && f.oldSerial) serials[f.spare + '|' + String(f.oldSerial).toUpperCase()] = f.id; });
    rows.forEach(function (r, i) {
      var n = 'Row ' + (i + 2) + ': ';
      var loc = locRef(r.loc);
      need(loc, n + 'location "' + (r.loc || '') + '" is not an HO location (HO-MUM, HO-PUN, HO-AMD) or a branch code / name of the Branch Master.');
      if (who && who.role === 'HO_TRCE' && S.isHO(loc)) need(S.inwardLocs(who).indexOf(loc) >= 0, n + 'you work for ' + S.hoNames(S.inwardLocs(who)) + ' – opening stock of ' + S.hoName(loc) + ' is posted by its own HO TRCE, the HO TRCE Head or HO Admin.');
      if (!S.isHO(loc)) need(S.branch(loc).active !== false, n + S.locName(loc) + ' is inactive in the Branch Master.');
      var s = spareRef(r.spare);
      need(s, n + 'spare "' + (r.spare || '') + '" is not in the Spare Master (use the SIMS code or the exact part number).');
      need(s.active !== false, n + s.desc + ' is inactive in the Spare Master.');
      var ledger = openingType(r.ledger);
      need(ledger, n + 'stock type must be New, Repaired or Faulty (found "' + (r.ledger || '') + '").');
      var qv = String(r.qty === undefined || r.qty === null ? '' : r.qty).trim(), q = Number(qv);
      need(qv !== '' && isFinite(q) && q === Math.floor(q) && q >= 0, n + 'quantity must be a whole number of 0 or more (found "' + qv + '").');
      need(q <= 10000, n + 'quantity ' + q + ' looks wrong – at most 10,000 per row.');
      var sl = S.serialList(r.serial);
      if (ledger === 'FAULTY') {
        need(sl.length <= q, n + sl.length + ' serial number(s) for a quantity of ' + q + ' – enter one serial per faulty unit.');
        sl.forEach(function (x) {
          var key = s.code + '|' + x.toUpperCase();
          need(!serials[key], n + 'faulty ' + s.desc + ' S/N ' + x + (String(serials[key]).indexOf('Row') === 0 ? ' is repeated (' + serials[key] + ').' : ' is already in SIMS (' + serials[key] + ').'));
          serials[key] = 'Row ' + (i + 2);
        });
        if (r.condition) need(S.FAULT_CONDITIONS.indexOf(r.condition) >= 0, n + 'condition must be one of: ' + S.FAULT_CONDITIONS.join(' / ') + '.');
        faulty += q;
      }
      need(addMore !== false || !done[loc], n + S.locName(loc) + ' already has opening stock in SIMS. Tick "add to the opening stock already posted" if this file is meant to add more; use Stock count for corrections.');
      out.push({ row: i + 2, loc: loc, spare: s.code, ledger: ledger, qty: q, serials: sl, condition: r.condition || '', remarks: str(r.remarks) });
    });
    need(faulty <= S.OPENING_MAX_FAULTY, faulty + ' faulty units in one file – at most ' + S.OPENING_MAX_FAULTY + ' (each becomes a repair record). Split the file.');
    return out;
  };
  action('openingStock', ['HO_ADMIN', 'HO_TRCE'], function (p, U) {
    var L = S.checkOpening(p.rows, p.addMore, U);
    if (p.token) guard('once', 'OPN:' + String(p.token).slice(0, 60));
    var id = nextId('OPN'), ref = id + ' · ' + (p.fileName || p.ref || 'Opening stock upload'), by = S.ROLES[U.role] + ' ' + U.name;
    var tot = { lines: 0, NEW: 0, REPAIRED: 0, FAULTY: 0, faultyIds: [], locs: {} };
    L.forEach(function (r) {
      if (!r.qty) return;
      tot.lines++; tot[r.ledger] += r.qty; tot.locs[r.loc] = 1;
      if (r.ledger === 'FAULTY') {   // faulty units already on the shelf: one serial-level record each
        var queue = S.isHO(r.loc) || S.branchHasTrce(r.loc);
        for (var k = 0; k < r.qty; k++) {
          var fid = nextId('FLT'), sn = r.serials[k] || 'Not recorded (opening stock)';
          insert('faulty', { id: fid, ts: iso(), reqId: '', callNo: '', customer: '', branch: r.loc, spare: r.spare, installedLedger: '', engineer: '', engineerName: '', installedAt: queue ? '' : iso(), newSerial: '',
            status: queue ? 'AWAITING_REPAIR' : 'PENDING_RETURN', location: r.loc, oldSerial: sn, condition: r.condition || 'Not tested', photo: '', returnDate: '', returnTo: queue ? r.loc : ((S.branch(r.loc) || {}).hoLoc || HO),
            awaitingSince: queue ? iso() : '', firstReceivedAt: queue ? iso() : '', reminderLevel: 0, repairLevel: 0, opening: true, openingRef: id,
            history: [{ ts: iso(), user: U.userId, name: U.name, action: 'Opening stock · faulty unit ' + (queue ? 'awaiting repair at ' + S.locName(r.loc) : 'at ' + S.locName(r.loc) + ' – no Branch TRCE, to be sent to HO TRCE'), remarks: ref + (r.remarks ? ' · ' + r.remarks : '') }] });
          txn({ type: 'OPENING', spare: r.spare, qty: 1, from: { loc: 'ADJ', ledger: 'OPENING', status: 'Opening balance' }, to: { loc: r.loc, ledger: 'FAULTY', status: queue ? 'Awaiting Repair' : 'Pending return to HO' }, ref: fid + ' / ' + ref + ' / S/N ' + sn, approval: by, remarks: r.remarks }, U);
          tot.faultyIds.push(fid);
        }
        return;
      }
      move(r.loc, r.spare, B(r.ledger, 'AVL'), r.qty);
      txn({ type: 'OPENING', spare: r.spare, qty: r.qty, from: { loc: 'ADJ', ledger: 'OPENING', status: 'Opening balance' }, to: bucketPlace(r.loc, r.ledger, 'AVL'), ref: ref, approval: by, remarks: r.remarks }, U);
    });
    need(tot.lines, 'Every row has quantity 0 – nothing to post.');
    if (!p.seed) insert('activity', { id: nextId('ACT'), ts: iso(), user: U.userId, name: U.name, role: U.role, branch: U.branch, event: 'OPENING_STOCK', detail: ref + ': ' + tot.lines + ' line(s) · New ' + tot.NEW + ' · Repaired ' + tot.REPAIRED + ' · Faulty ' + tot.FAULTY + ' · ' + Object.keys(tot.locs).map(S.locName).join(', '), agent: '' });
    if (tot.FAULTY && !p.seed) {
      var nb = Object.keys(tot.locs).filter(function (l) { return !S.isHO(l) && !S.branchHasTrce(l); });
      nb.forEach(function (b) { notify({ event: 'OPENING_FAULTY', roles: ['BRANCH_TEAM'], branch: b, ref: id, subject: '[SIMS] Opening stock: faulty spares at ' + S.locName(b) + ' to be sent to HO TRCE', body: 'The branch has no Branch TRCE. Open Faulty returns and send each unit to HO TRCE with the courier details.' }); });
    }
    return { id: id, lines: tot.lines, NEW: tot.NEW, REPAIRED: tot.REPAIRED, FAULTY: tot.FAULTY, faulty: tot.faultyIds.length, locs: Object.keys(tot.locs).length };
  });

  /* =====================================================================
     Masters (HO Admin)
     ===================================================================== */
  S.MASTERS = {
    spares: { key: 'code', label: 'Spare Master', required: ['code', 'partNo', 'desc', 'unitPrice', 'minStock', 'reorderQty'] },
    branches: { key: 'code', label: 'Branch Master', required: ['code', 'name', 'region', 'state'] },
    employees: { key: 'empId', label: 'Employee Master', required: ['empId', 'name', 'designation', 'branch'] },
    calls: { key: 'ticketNo', label: 'Service Call Master', required: ['ticketNo', 'customer', 'branch'] }
  };
  var NUMERIC = ['unitPrice', 'minStock', 'branchMinStock', 'reorderQty', 'leadTimeDays'];
  function cleanMaster(coll, rec) {
    var m = S.MASTERS[coll], out = {};
    Object.keys(rec).forEach(function (k) { var v = rec[k]; out[k] = typeof v === 'string' ? v.trim() : v; });
    m.required.forEach(function (k) { need(out[k] !== undefined && out[k] !== '', m.label + ': "' + k + '" is required' + (out[m.key] ? ' for ' + out[m.key] : '') + '.'); });
    NUMERIC.forEach(function (k) { if (out[k] !== undefined && out[k] !== '') { out[k] = Number(out[k]); need(isFinite(out[k]) && out[k] >= 0, m.label + ': ' + k + ' must be a number ≥ 0.'); } });
    if (coll === 'employees' || coll === 'calls') { if (out.branch) out.branch = S.normLoc(out.branch); need(S.isHO(out.branch) || S.branch(out.branch), m.label + ': unknown branch "' + out.branch + '".'); }
    if (coll === 'branches' && out.hoLoc) { out.hoLoc = S.normLoc(locRef(out.hoLoc) || out.hoLoc); need(S.isHO(out.hoLoc), m.label + ': HO TRCE location of ' + out.code + ' must be HO-MUM, HO-PUN or HO-AMD.'); }
    ['models', 'aliases'].forEach(function (k) { if (typeof out[k] === 'string') out[k] = out[k].split(';').map(function (x) { return x.trim(); }).filter(Boolean); });
    var act = String(out.active === undefined || out.active === null ? '' : out.active).trim().toLowerCase();
    if (act === 'false' || act === 'no' || act === 'n' || act === 'inactive') out.active = false;
    else if (act === '' || act === 'true' || act === 'yes' || act === 'y' || act === 'active') out.active = true;
    out.id = coll === 'calls' ? 'CALL-' + out[m.key] : out[m.key];
    return out;
  }
  // Every master change is audited: field-level change list on the record (history) + an activity-log entry.
  // Unit price changes are kept in priceHistory. Records are never deleted – set Active = No instead.
  var AUDIT_SKIP = ['history', 'priceHistory', 'id'];
  function masterDiff(prev, next) {
    var out = [];
    Object.keys(next).forEach(function (k) { if (AUDIT_SKIP.indexOf(k) >= 0) return; var a = prev ? prev[k] : undefined, b = next[k]; if (JSON.stringify(a === undefined ? '' : a) !== JSON.stringify(b === undefined ? '' : b)) out.push(k + ': ' + (a === undefined || a === '' ? '–' : Array.isArray(a) ? a.join('; ') : a) + ' → ' + (Array.isArray(b) ? b.join('; ') : b)); });
    return out;
  }
  S.masterDiff = masterDiff;
  function auditMaster(coll, label, prev, rec, U, how) {
    var diff = masterDiff(prev, rec), key = rec.code || rec.empId || rec.ticketNo || rec.id;
    if (prev && !diff.length) return false;
    var hist = ((prev && prev.history) || []).concat([{ ts: iso(), user: U.userId, name: U.name, action: (prev ? 'Updated' : 'Created') + (how ? ' (' + how + ')' : ''), remarks: prev ? diff.join(' · ').slice(0, 900) : 'New record' }]);
    var patch = { history: hist.slice(-50) };
    if (rec.unitPrice !== undefined && (!prev || Number(prev.unitPrice) !== Number(rec.unitPrice))) patch.priceHistory = ((prev && prev.priceHistory) || []).concat([{ date: S.todayStr(), price: Number(rec.unitPrice) || 0, prev: prev ? Number(prev.unitPrice) || 0 : null, by: U.userId, name: U.name }]).slice(-50);
    update(coll, rec.id, patch);
    if (how === 'bulk upload') return true;   // one summary entry per file instead
    insert('activity', { id: nextId('ACT'), ts: iso(), user: U.userId, name: U.name, role: U.role, branch: U.branch, event: prev ? 'MASTER_UPDATED' : 'MASTER_ADDED', detail: label + ' ' + key + (prev ? ' · ' + diff.join(' · ').slice(0, 300) : '') + (how ? ' · ' + how : ''), agent: '' });
    return true;
  }
  S._auditMaster = function () { return auditMaster.apply(null, arguments); };
  function upsertMaster(coll, rec, U, how) {
    var key = S.MASTERS[coll].key;
    var existing = st[coll].filter(function (r) { return String(r[key]) === String(rec[key]); })[0];
    if (existing) {
      rec.id = existing.id; if (existing.history && !rec.history) rec.history = existing.history; if (existing.priceHistory && !rec.priceHistory) rec.priceHistory = existing.priceHistory;
      update(coll, existing.id, rec); if (U) auditMaster(coll, S.MASTERS[coll].label, existing, rec, U, how); return 'updated';
    }
    insert(coll, rec); if (U) auditMaster(coll, S.MASTERS[coll].label, null, rec, U, how); return 'added';
  }
  // next free system code: PSM-0103 after PSM-0102 (Spare Master); the server refuses a code used twice
  S.nextMasterCode = function (prefix, list, field) {
    var re = new RegExp('^' + prefix + '-(\\d+)$'), max = 0;
    (list || []).forEach(function (r) { var m = re.exec(String(r[field || 'code'] || '')); if (m) max = Math.max(max, +m[1]); });
    return prefix + '-' + pad(max + 1, 4);
  };
  // HO Admin: every master. HO TRCE: the Spare Master (add / edit / activate / deactivate) – no approval needed.
  function masterRights(U, coll) { if (U.role === 'HO_TRCE') need(coll === 'spares', 'HO TRCE can maintain the Spare Master (and the Components Master) only.'); }
  action('saveMaster', ['HO_ADMIN', 'HO_TRCE'], function (p, U) {
    need(S.MASTERS[p.coll], 'Unknown master.');
    masterRights(U, p.coll);
    var raw = Object.assign({}, p.rec);
    if (p.coll === 'spares' && p.isNew && !str(raw.code)) raw.code = S.nextMasterCode('PSM', st.spares);
    var rec = cleanMaster(p.coll, raw), k = rec[S.MASTERS[p.coll].key];
    if (p.isNew) {
      need(!st[p.coll].some(function (r) { return String(r[S.MASTERS[p.coll].key]).toUpperCase() === String(k).toUpperCase(); }), S.MASTERS[p.coll].label + ' already has ' + k + '.');
      guard('once', 'MST:' + p.coll + ':' + String(k).toUpperCase());   // two users adding the same code at once
    }
    if (p.coll === 'spares') need(st.spares.filter(function (r) { return r.code !== rec.code && String(r.partNo).toUpperCase() === String(rec.partNo).toUpperCase() && r.active !== false; }).length === 0 || !p.isNew, 'Part number ' + rec.partNo + ' is already used by another active spare.');
    return { result: upsertMaster(p.coll, rec, U, p.isNew ? 'added' : ''), code: k };
  });
  action('bulkMaster', ['HO_ADMIN', 'HO_TRCE'], function (p, U) {
    need(S.MASTERS[p.coll], 'Unknown master.');
    masterRights(U, p.coll);
    need((p.rows || []).length, 'The file has no data rows.');
    var added = 0, updated = 0;
    var key = S.MASTERS[p.coll].key;
    p.rows.forEach(function (raw, i) {
      var rec, k = String(raw[key] || '').trim();
      // an existing code only needs the columns being changed (e.g. code + unitPrice)
      var existing = k && st[p.coll].filter(function (r) { return String(r[key]) === k; })[0];
      if (existing) { var merged = Object.assign({}, existing); Object.keys(raw).forEach(function (c) { if (raw[c] !== '' && raw[c] !== undefined && raw[c] !== null) merged[c] = raw[c]; }); raw = merged; }
      try { rec = cleanMaster(p.coll, raw); } catch (e) { throw SimsError('Row ' + (i + 2) + ': ' + e.message); }
      if (!existing) guard('once', 'MST:' + p.coll + ':' + String(rec[key]).toUpperCase());
      if (upsertMaster(p.coll, rec, U, 'bulk upload') === 'added') added++; else updated++;
    });
    insert('activity', { id: nextId('ACT'), ts: iso(), user: U.userId, name: U.name, role: U.role, branch: U.branch, event: 'MASTER_BULK', detail: S.MASTERS[p.coll].label + ' bulk upload ' + (p.fileName || '') + ': ' + added + ' added, ' + updated + ' updated', agent: '' });
    return { added: added, updated: updated };
  });

  /* =====================================================================
     Reminders & alerts (3/7/15-day faulty return, 5/10/15-day repair, low stock)
     ===================================================================== */
  S.computeAlerts = function (scope) {
    var t = now(), out = { lowStock: [], faulty: [], repair: [], scrap: [], approvals: [] };
    var fd = C.faultyReminderDays, rd = C.repairReminderDays;
    var locs = scope === 'HO_ALL' ? S.HO_LOCS.slice() : scope ? [scope] : S.locations();
    locs.forEach(function (loc) {
      st.spares.forEach(function (s) {
        if (s.active === false) return;
        var min = S.minFor(s, loc);
        if (!min) return;
        var av = S.available(loc, s.code).total;
        if (av < min) out.lowStock.push({ loc: loc, spare: s.code, available: av, min: min, reorder: S.isHO(loc) ? (s.reorderQty || min - av) : min - av });
      });
    });
    var hoScope = S.isHO(scope) || scope === 'HO_ALL';
    st.faulty.forEach(function (f) {
      if (scope && !hoScope && f.branch !== scope && f.location !== scope) return;
      if (f.status === 'PENDING_RETURN') {
        var age = S.daysBetween(f.installedAt, t), lvl = fd.filter(function (x) { return age >= x; }).length;
        out.faulty.push({ f: f, age: age, level: lvl });
      } else if ((f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS') && f.awaitingSince) {
        if (hoScope && (scope === 'HO_ALL' ? !S.isHO(f.location) : f.location !== scope)) return;
        var a2 = S.daysBetween(f.awaitingSince, t), l2 = rd.filter(function (x) { return a2 >= x; }).length;
        out.repair.push({ f: f, age: a2, level: l2 });
      }
    });
    out.scrap = st.scrap.filter(function (s) { return s.status === 'APPROVAL_PENDING'; });
    out.approvals = st.adjustments.filter(function (a) { return a.status === 'PENDING'; });
    return out;
  };
  S.ESCALATION = ['Engineer', 'Branch TRCE', 'HO TRCE'];
  // minimum stock of a spare at a location: HO locations from Spare Master minStock (Mumbai) / minStockByLoc (Pune, Ahmedabad …), branches branchMinStock
  S.minFor = function (s, loc) {
    if (!s) return 0;
    var by = s.minStockByLoc || {}, k = S.locCode(loc);
    if (by[k] !== undefined && by[k] !== '') return Number(by[k]) || 0;
    if (by[loc] !== undefined && by[loc] !== '') return Number(by[loc]) || 0;
    if (loc === HO) return Number(s.minStock) || 0;
    return S.isHO(loc) ? 0 : Number(s.branchMinStock) || 0;
  };

  S.runReminderSweep = function () {
    var prevUser = S.session.user;
    S.session.sweepBy = prevUser;
    S.session.user = SYSTEM;
    begin();
    try {
      var al = S.computeAlerts(), fd = C.faultyReminderDays, rd = C.repairReminderDays;
      al.faulty.forEach(function (x) {
        if (x.level > (x.f.reminderLevel || 0)) {
          var roles = x.level === 1 ? ['BRANCH_TEAM'] : x.level === 2 ? ['BRANCH_TEAM', 'BRANCH_TRCE'] : ['BRANCH_TRCE', 'HO_TRCE'];
          var eng = S.employee(x.f.engineer);
          update('faulty', x.f.id, { reminderLevel: x.level });
          var eu = S.userForEmp(x.f.engineer);
          notify({ event: 'FAULTY_RETURN_REMINDER', roles: roles, branch: x.f.branch, ref: x.f.id, severity: x.level >= 3 ? 'crit' : 'warn', extraEmails: eng && x.level === 1 ? [eng.email] : [], userIds: eu ? [eu.userId] : [],
            subject: '[SIMS] ' + fd[x.level - 1] + '-day reminder: faulty ' + S.spareName(x.f.spare) + ' not returned (call ' + x.f.callNo + ')',
            body: 'Installed ' + x.f.installedAt + ' by ' + x.f.engineerName + '. Escalated to ' + S.ESCALATION[x.level - 1] + '.' });
        }
      });
      al.repair.forEach(function (x) {
        if (x.level > (x.f.repairLevel || 0)) {
          var atHO = S.isHO(x.f.location);
          update('faulty', x.f.id, { repairLevel: x.level });
          notify({ event: 'REPAIR_PENDING', roles: atHO ? ['HO_TRCE'].concat(x.level >= 3 ? ['HO_ADMIN'] : []) : (x.level >= 3 ? ['BRANCH_TRCE', 'HO_TRCE'] : ['BRANCH_TRCE']), userIds: atHO && x.f.assignedTo ? [x.f.assignedTo] : [], branch: atHO ? '' : x.f.location, hoLoc: atHO ? x.f.location : '', ref: x.f.id, severity: x.level >= 3 ? 'crit' : 'warn',
            subject: '[SIMS] Repair pending ' + rd[x.level - 1] + '+ days at ' + S.locName(x.f.location) + ': ' + S.spareName(x.f.spare),
            body: 'S/N ' + x.f.oldSerial + ', awaiting since ' + String(x.f.awaitingSince).slice(0, 10) + (atHO ? (x.f.assignedToName ? ' · with ' + x.f.assignedToName : ' · not yet handed over to a TRCE engineer') : '') + '.' });
        }
      });
      var today = S.todayStr(), seen = {};
      al.lowStock.forEach(function (x) {
        var key = x.loc + '|' + x.spare; seen[key] = 1;
        if (!(st.meta.notified || {})[key]) {
          setMetaMap('notified', key, today);
          notify({ event: 'LOW_STOCK', roles: S.isHO(x.loc) ? ['HO_TRCE', 'HO_ADMIN'] : ['BRANCH_TRCE', 'HO_TRCE'], branch: S.isHO(x.loc) ? '' : x.loc, hoLoc: S.isHO(x.loc) ? x.loc : '', ref: x.spare, severity: 'warn',
            subject: '[SIMS] Low stock: ' + S.spareName(x.spare) + ' at ' + S.locName(x.loc) + ' (' + x.available + ' < min ' + x.min + ')',
            body: 'Suggested replenishment ' + x.reorder + '.' });
        }
      });
      // approved but not dispatched within the dispatch SLA → Spare Dispatcher + HO TRCE (once per request)
      var dsla = C.dispatchSlaHours || { P1: 4, P2: 12, P3: 24 };
      st.requests.forEach(function (r) {
        if (!S.awaitingDispatch(r) || !r.decidedAt) return;
        var hrs = (now() - new Date(r.decidedAt)) / 3600000, lim = dsla[r.priority] || 24, key = 'DSPSLA|' + r.id;
        seen[key] = 1;
        if (hrs > lim && !(st.meta.notified || {})[key]) {
          setMetaMap('notified', key, today);
          notify({ event: 'DISPATCH_SLA', roles: ['SPARE_DISPATCHER', 'HO_TRCE'], hoLoc: S.reqHoLoc(r), ref: r.id, severity: r.priority === 'P1' ? 'crit' : 'warn',
            subject: '[SIMS] Dispatch overdue: ' + r.id + ' approved ' + Math.round(hrs) + ' h ago (' + r.priority + ' target ' + lim + ' h)', body: S.spareName(r.spare) + ' for ' + S.locName(r.branch) + ', call ' + r.callNo + '. Approved by ' + (r.decidedByName || r.decidedBy || 'HO TRCE') + '.' });
        }
      });
      (S.sweepHooks || []).forEach(function (fn) { fn(seen, today); });
      Object.keys(st.meta.notified || {}).forEach(function (k) { if (!seen[k]) setMetaMap('notified', k, undefined); });
      var t = tx; tx = null;
      if (t.changes.length) { S.persist(t.changes, { act: 'sweep' }); S.emit('change', { action: 'reminderSweep' }); }
      return t.changes.length;
    } catch (e) {
      var u = tx ? tx.undo : []; for (var i = u.length - 1; i >= 0; i--) u[i](); tx = null;
      console.error(e); return 0;
    } finally { S.session.user = prevUser; }
  };

  /* ---------------- convenience queries ---------------- */
  S.scopeFilter = function (U) {
    if (U && U.role === 'SPARE_DISPATCHER') { var dl = S.hoLocsOf(U); return function (rec) { return rec.callNo !== undefined && rec.spare !== undefined && rec.raisedBy !== undefined ? dl.indexOf(S.reqHoLoc(rec)) >= 0 && rec.source !== 'BRANCH' : rec.lines ? dl.indexOf(rec.from) >= 0 : true; }; }
    if (!U || S.HO_ROLES.indexOf(U.role) >= 0 || U.role === 'HELPDESK' || U.role === 'TRCE_ENGINEER') return function () { return true; };
    if (U.role === 'ENGINEER') return function (rec) { return rec.raisedBy === U.userId || (rec.engineer && rec.engineer === U.empId); };
    return function (rec) { return rec.branch === U.branch || rec.loc === U.branch || rec.to === U.branch || rec.from === U.branch || rec.location === U.branch; };
  };
  S.stockValue = function (loc) {
    var total = 0, r = st.stock[loc] || {};
    Object.keys(r).forEach(function (sc) { var s = S.spare(sc), p = s ? s.unitPrice : 0; S.BUCKET_KEYS.forEach(function (k) { total += r[sc][k] * p; }); });
    return total;
  };

  /* =====================================================================
     REQUEST TRACKER – where a spare request is, stage by stage
     Raised → Branch → Central (HO) → Back at branch → Engineer → Replaced
       → (returnable) Faulty return → Branch TRCE → Central TRCE → Outcome
       → (non-returnable) Closed
     state: 'done' | 'cur' (waiting here) | 'stop' (rejected / cancelled / scrapped) | '' (later)
     skip: the request did not need this stage ("Not needed")
     ===================================================================== */
  var OPEN_FLT = ['PENDING_RETURN', 'RETURN_SUBMITTED', 'IN_TRANSIT_HO', 'AWAITING_REPAIR', 'REPAIR_IN_PROGRESS', 'SCRAP_RECOMMENDED'];
  function fltStage(f) {   // 6 Faulty return, 7 Branch TRCE, 8 Central TRCE, 10 = all done, for one faulty unit
    var hoPath = S.isHO(f.returnTo) || !!f.sentToHoAt || S.isHO(f.location) || f.status === 'IN_TRANSIT_HO' || S.isHO(f.repairLoc);
    var atBranch = f.location && !S.isHO(f.location) && f.location !== 'IN_TRANSIT';
    if (f.status === 'PENDING_RETURN') return { pos: 6, hoPath: hoPath };
    if (f.status === 'RETURN_SUBMITTED') return { pos: 7, hoPath: false };
    if (f.status === 'IN_TRANSIT_HO') return { pos: 8, hoPath: true };
    if ((f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS') && atBranch) return { pos: 7, hoPath: false };
    if (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS' || f.status === 'SCRAP_RECOMMENDED') return { pos: 8, hoPath: true };
    return { pos: 10, hoPath: hoPath };   // REPAIRED / SCRAPPED – all done
  }
  S.reqFaulty = function (r) { return (r.fltIds || []).map(function (id) { return S.find('faulty', id); }).filter(Boolean); };
  S.route = function (r) {
    var d = function (x) { return x ? S.fmtDay(x) : ''; };
    var st = r.status, viaHO = r.source !== 'BRANCH', direct = S.isDirect(r);
    var dsp = r.dspId ? S.find('dispatches', r.dspId) : null;
    var fl = S.reqFaulty(r), returnable = r.returnable !== 'No';
    var stages = fl.map(fltStage), lead = stages.length ? stages.reduce(function (a, b) { return b.pos < a.pos ? b : a; }) : null;
    var lf = lead ? fl[stages.indexOf(lead)] : null;
    var anyHO = stages.some(function (x) { return x.hoPath; });
    var cur;
    if (st === 'PENDING_HO' || S.DISPATCH_WAIT.indexOf(st) >= 0 || st === 'REJECTED') cur = 2;
    else if (st === 'DISPATCHED' || st === 'DELIVERED') cur = 3;
    else if (st === 'BR_APPROVED') cur = 1;
    else if (st === 'ISSUED') cur = r.engReceivedDate ? 5 : 4;
    else if (st === 'INSTALLED' || (st === 'CLOSED' && returnable && lead)) cur = lead ? lead.pos : 6;
    else if (st === 'CLOSED') cur = 99;
    else if (st === 'CANCELLED') cur = r.issueDate ? 5 : r.dspId ? 3 : viaHO ? 2 : 1;
    else cur = 1;
    var N = [
      { key: 'raised', lb: 'Raised', sb: d(r.ts), c: 'var(--c-branch)', i: 'user' },
      { key: 'branch', lb: 'Branch', sb: S.locName(r.branch).replace(/^[A-Z]{2}-/, ''), c: 'var(--c-branch)', i: 'store' },
      { key: 'central', lb: S.hoSite(S.reqHoLoc(r)).city === 'Mumbai' ? 'Central' : 'HO ' + S.hoSite(S.reqHoLoc(r)).city, sb: st === 'PENDING_HO' ? 'HO approval' : st === 'REJECTED' ? 'Rejected' : S.DISPATCH_WAIT.indexOf(st) >= 0 ? 'Pending dispatch' : dsp ? d(dsp.dispatchDate || dsp.ts) : '', c: 'var(--c-central)', i: 'factory', skip: !viaHO },
      { key: 'back', lb: 'Back at branch', sb: st === 'DISPATCHED' ? 'In transit' : dsp && dsp.receivedDate ? d(dsp.receivedDate) : '', c: 'var(--c-transit)', i: 'truck', skip: !viaHO || direct || (r.deliverTo === 'CUSTOMER' && r.handoverFrom && S.isHO(r.handoverFrom)) },
      { key: 'eng', lb: direct && r.deliverTo === 'END_USER' ? 'Engineer (end user)' : 'Engineer', sb: r.engReceivedDate ? d(r.engReceivedDate) : direct && r.issueDate ? 'In transit from HO' : r.issueDate ? 'Issued ' + d(r.issueDate) : '', c: 'var(--c-eng)', i: 'user' },
      { key: 'replaced', lb: 'Replaced', sb: r.installDate ? d(r.installDate) + (r.spareWorking === 'Not working' ? ' · Not working' : '') : '', c: r.spareWorking === 'Not working' ? 'var(--c-stop)' : 'var(--c-eng)', i: r.spareWorking === 'Not working' ? 'x' : 'check', alert: r.spareWorking === 'Not working' }];
    // Installation required = No: Handed over (to the customer / dealer) → Closed, no engineer and no replacement
    if (S.noInstall(r)) N.splice(4, 2, { key: 'handover', lb: 'Handed over', sb: r.handoverDate ? d(r.handoverDate) + (r.handoverName ? ' · ' + r.handoverName : '') : 'to customer', c: 'var(--c-eng)', i: 'check' });
    if (returnable) {
      var lastClosed = fl.filter(function (f) { return f.closedAt; }).map(function (f) { return f.closedAt; }).sort().pop();
      var allDone = lead && lead.pos === 10, scrapped = allDone && fl.every(function (f) { return f.status === 'SCRAPPED'; }), someScrap = fl.some(function (f) { return f.status === 'SCRAPPED' || f.status === 'SCRAP_RECOMMENDED'; });
      N.push({ key: 'fret', lb: 'Faulty return', sb: lf && lf.status === 'PENDING_RETURN' ? 'Pending' : lf && lf.returnDate ? d(lf.returnDate) : '', c: 'var(--c-repair)', i: 'undo', ret: true });
      N.push({ key: 'btrce', lb: 'Branch TRCE', sb: lf && lf.status === 'RETURN_SUBMITTED' ? 'To receive' : lf && lf.branchReceivedDate ? d(lf.branchReceivedDate) : lf && !S.isHO(lf.location) && lf.receivedDate ? d(lf.receivedDate) : '', c: 'var(--c-repair)', i: 'wrench', ret: true,
        skip: lead && lead.pos > 6 && !fl.some(function (f) { return !S.isHO(f.returnTo) && f.returnTo; }) });
      N.push({ key: 'ctrce', lb: 'Central TRCE', sb: lf && lf.status === 'IN_TRANSIT_HO' ? 'In transit' : lf && lf.status === 'SCRAP_RECOMMENDED' ? 'Scrap approval' : lf && lf.hoReceivedDate ? d(lf.hoReceivedDate) : lf && S.isHO(lf.location) && lf.assignedToName ? lf.assignedToName.split(' ')[0] : '', c: 'var(--c-central)', i: 'factory', ret: true,
        skip: !anyHO && lead && lead.pos > 7 });
      N.push({ key: 'out', lb: scrapped ? 'Scrap' : allDone ? (someScrap ? 'Repaired / scrap' : 'Repaired') : 'Outcome', sb: allDone ? d(lastClosed) : '', c: scrapped ? 'var(--c-stop)' : 'var(--c-done)', i: scrapped ? 'x' : 'check', ret: true });
    } else N.push({ key: 'closed', lb: 'Closed', sb: st === 'CLOSED' ? d(r.closedAt || r.installDate) : '', c: 'var(--c-done)', i: 'check' });
    N.forEach(function (n, i) { n.state = i < cur ? 'done' : i === cur ? 'cur' : ''; if (n.skip && n.state === 'done') n.state = ''; });
    if (cur === 99 || (returnable && lead && lead.pos === 10)) { N.forEach(function (n) { if (!n.skip) n.state = 'done'; }); if (scrapped) N[N.length - 1].state = 'stop'; }
    if (st === 'REJECTED' || st === 'CANCELLED') {
      var at = Math.min(cur, N.length - 1); N[at].state = 'stop'; N[at].sb = st === 'REJECTED' ? 'Rejected' : 'Cancelled';
      N.forEach(function (n, i) { if (i > at) { n.skip = true; n.state = ''; } });
    }
    if (st === 'BR_APPROVED') N[1].sb = S.noInstall(r) ? 'Reserved · to hand over' : 'Reserved · to issue';
    if (st === 'DELIVERED') N[3].sb = (dsp && dsp.receivedDate ? d(dsp.receivedDate) : 'Received') + (S.noInstall(r) ? ' · to hand over' : ' · to issue');
    return N;
  };
  /* toolkit for modules in other files (js/components.js): same transaction, undo, audit and guard as the actions here */
  S._k = { action: action, find: find, insert: insert, update: update, history: history, nextId: nextId, need: need, int: int, str: str, iso: iso, now: now, pad: pad,
    notify: notify, recipients: recipients, setMetaMap: setMetaMap, txn: txn, guard: guard, dateOk: dateOk, localDay: localDay, checkQty: checkQty, courierOf: courierOf, ownBranch: ownBranch,
    repairActor: function (f, U) { return repairActor(f, U); },
    track: track, state: function () { return st; }, inTx: function () { return !!tx; } };
  S.fmtDay = function (x) { var t = new Date(String(x).length === 10 ? x + 'T00:00:00' : x); if (isNaN(t)) return ''; return t.getDate() + '-' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][t.getMonth()] + '-' + String(t.getFullYear()).slice(2); };

  /* SLA – the spare must be with the engineer within the priority target */
  S.sla = function (r) {
    var cfg = (window.SIMS_CONFIG || {}).slaHours || { P1: 24, P2: 48, P3: 72 }, tgt = cfg[r.priority] || 72;
    var fh = function (hh) { return hh < 48 ? Math.round(hh) + ' h' : Math.round(hh / 24) + ' d'; };
    if (r.status === 'REJECTED' || (r.status === 'CANCELLED' && !r.issueDate)) return { state: 'na', label: 'Not applicable', tgt: tgt };
    var end = r.engReceivedAt || (r.engReceivedDate ? r.engReceivedDate + 'T12:00:00' : '') || (r.status === 'CANCELLED' || r.status === 'CLOSED' && !r.installDate ? r.issuedAt || '' : '');
    var hh = (new Date(end || S.clock.now()) - new Date(r.ts)) / 3600000; if (hh < 0) hh = 0;
    if (end) return { state: hh <= tgt ? 'ok' : 'br', label: (hh <= tgt ? 'Met (' : 'Missed (') + fh(hh) + ')', h: hh, tgt: tgt, done: true };
    return { state: hh > tgt ? 'br' : hh > tgt * 0.75 ? 'risk' : 'ok', label: hh > tgt ? 'Breached by ' + fh(hh - tgt) : 'Due in ' + fh(tgt - hh), h: hh, tgt: tgt };
  };

  /* Next step and who it is waiting with – for "Needs your action" and the detail page */
  S.reqNext = function (r, U) {
    U = U || S.session.user || {};
    var st = r.status, b = S.locName(r.branch), lf = null;
    var fl = S.reqFaulty(r).filter(function (f) { return OPEN_FLT.indexOf(f.status) >= 0; });
    if (fl.length) lf = fl.map(function (f) { return [fltStage(f).pos, f]; }).sort(function (a, c) { return a[0] - c[0]; })[0][1];
    var x = function (label, who, mine) { return { label: label, who: who, mine: !!mine, faulty: lf }; };
    var isStore = U.role === 'BRANCH_TEAM' && U.branch === r.branch, isEng = U.role === 'ENGINEER' && r.engineer === U.empId;
    var hl = S.reqHoLoc(r), hc = S.hoSite(hl).city, atMine = S.LOC_ROLES.indexOf(U.role) >= 0 && S.worksAt(U, hl);
    if (st === 'PENDING_HO') return x('HO approval', 'HO TRCE – ' + hc, U.role === 'HO_TRCE' && atMine);
    if (S.DISPATCH_WAIT.indexOf(st) >= 0) return x(S.noInstall(r) ? 'Dispatch (branch / direct customer)' : 'Dispatch (branch / engineer / end user)', 'Spare Dispatcher, HO ' + hc, U.role === 'SPARE_DISPATCHER' && atMine);
    if (st === 'DISPATCHED') return x('Confirm receipt at branch', 'Branch Team, ' + b + ' (in transit)', isStore);
    if (st === 'BR_APPROVED' || st === 'DELIVERED') return x(S.noInstall(r) ? 'Hand over to customer' : 'Issue to engineer', 'Branch Team, ' + b, isStore);
    if (st === 'ISSUED') return r.engReceivedDate ? x('Confirm spare replacement', r.engineerName + ' (engineer)', isEng || isStore)
      : S.isDirect(r) ? x('Confirm receipt (sent by HO)', r.engineerName + ' (engineer, in transit)', isEng || isStore) : x('Confirm receipt', r.engineerName + ' (engineer)', isEng);
    if (lf) {
      if (lf.status === 'PENDING_RETURN') return x('Return faulty spare', (lf.engineerName || 'Engineer') + ' / Branch Team, ' + b, isEng || isStore);
      if (lf.status === 'RETURN_SUBMITTED') return x('Receive faulty spare', 'Branch TRCE, ' + b, U.role === 'BRANCH_TRCE' && U.branch === r.branch);
      var fl0 = S.fltHoLoc(lf), myHo = S.LOC_ROLES.indexOf(U.role) >= 0 && S.worksAt(U, S.isHO(lf.location) ? lf.location : fl0);
      if (lf.status === 'IN_TRANSIT_HO') return x('Receive at ' + S.hoName(fl0), S.hoName(fl0) + ' (in transit)', U.role === 'HO_TRCE' && myHo);
      if (lf.status === 'SCRAP_RECOMMENDED') return x('Scrap approval', 'HO Admin', U.role === 'HO_ADMIN');
      if (S.isHO(lf.location) && !lf.assignedTo) return x('Hand over to TRCE engineer', S.hoName(lf.location), U.role === 'HO_TRCE' && myHo);
      if (S.isHO(lf.location)) return x(lf.status === 'REPAIR_IN_PROGRESS' ? 'Finish repair' : 'Repair', lf.assignedToName + ' (TRCE engineer)', U.role === 'TRCE_ENGINEER' && lf.assignedTo === U.userId);
      return x(lf.status === 'REPAIR_IN_PROGRESS' ? 'Finish repair' : 'Repair', 'Branch TRCE, ' + b, U.role === 'BRANCH_TRCE' && U.branch === r.branch);
    }
    return x('', 'Nobody – request is ' + S.REQ_STATUS[st].label.toLowerCase(), false);
  };
  S.reqStatusKey = function (r) { return r.status === 'ISSUED' && r.engReceivedDate ? 'ENG_RECEIVED' : r.status === 'ISSUED' && S.isDirect(r) ? 'ENG_TRANSIT' : r.status === 'PENDING_DISPATCH' && r.approvalType === 'PARTIAL' ? 'PARTIAL' : r.status; };
  // approval → dispatch turnaround in hours (Spare Dispatcher KPI)
  S.dispatchTat = function (r) { if (!r.decidedAt || !r.dispatchedAt) return null; return Math.max(0, (new Date(r.dispatchedAt) - new Date(r.decidedAt)) / 3600000); };

  /* =====================================================================
     ACTIVITY-WISE SPARE MOVEMENT – one row per activity, per service call
     Built from request, faulty-unit and scrap histories, enriched with
     courier / docket / tracking and from → to.
     ===================================================================== */
  var ACT_RULES = [
    [/^Raised.*auto-approved/, 'Request', 'Spare requested · reserved from branch stock', function (c) { return ['', 'Branch ' + c.br]; }],
    [/^Raised/, 'Request', 'Spare requested · escalated to HO', function (c) { return ['', 'HO TRCE']; }],
    [/^Rejected/, 'HO', 'Rejected by HO', null],
    [/^Dispatch quantity/, 'HO', 'Dispatch quantity reduced', null],
    [/^Partially approved/, 'HO', 'Partially approved by HO', null],
    [/^Approved/, 'HO', 'Approved by HO', null],
    [/^Handed over to customer/, 'Site', 'Spare handed over to customer (no installation)', function (c) { return [c.r.handoverFrom && S.isHO(c.r.handoverFrom) ? S.locName(c.r.handoverFrom) : 'Branch ' + c.br, (c.r.handoverName || c.r.customer)]; }],
    [/^Dispatched to (engineer|end user)/, 'Shipment', function (c, a) { return /^Dispatched to end user/.test(a) ? 'Spare dispatched to end user (direct)' : 'Spare dispatched to engineer (direct)'; }, function (c) { return ['HO', c.r.engineerName + (c.r.deliverTo === 'END_USER' ? ' · ' + (c.r.customer || 'end user') : '')]; }, 'dsp'],
    [/^Dispatched/, 'Shipment', 'Spare dispatched', function (c) { return [c.dsp ? S.locName(c.dsp.from) : 'HO', 'Branch ' + c.br]; }, 'dsp'],
    [/^Received at branch/, 'Shipment', 'Spare received at branch', function (c) { return [c.dsp ? S.locName(c.dsp.from) : 'HO', 'Branch ' + c.br]; }, 'dsp'],
    [/^Nothing received/, 'Shipment', 'Shipment not received', null, 'dsp'],
    [/^Issued to/, 'Engineer', 'Spare issued to engineer', function (c) { return ['Branch ' + c.br, c.r.engineerName]; }],
    [/^Received by engineer/, 'Engineer', 'Spare received by engineer', function (c) { return [S.isDirect(c.r) ? 'HO (courier)' : 'Branch ' + c.br, c.r.engineerName]; }, 'dsp'],
    [/^Spare replaced at site/, 'Site', 'Spare replaced at site', function (c) { return [c.r.engineerName, c.r.customer]; }],
    [/^Spare status updated/, 'Site', 'Spare working status updated', null],
    [/returned unused/, 'Engineer', 'Spare returned unused', function (c) { return [c.r.engineerName, 'Branch ' + c.br]; }],
    [/^Cancelled/, 'Request', 'Request cancelled', null],
    [/^Closed/, 'Request', 'Request closed', null],
    [/^Task created/, 'Faulty', 'Faulty-return task created', function (c) { return [c.r && c.r.customer ? c.r.customer : 'Site', c.f.engineerName || '']; }],
    [/^Opening stock/, 'Opening', 'Opening stock (faulty)', null],
    [/^Returned directly to HO/, 'Faulty', 'Faulty spare sent to Central TRCE', function (c) { return [c.f.engineerName || 'Site', 'Central TRCE']; }, 'flt'],
    [/^Handed over to Branch TRCE/, 'Faulty', 'Faulty spare handed to Branch TRCE', function (c) { return [c.f.engineerName || 'Site', 'Branch TRCE ' + c.br]; }, 'flt'],
    [/^Received at/, 'Faulty', function (c, a) { return /Head Office|HO TRCE/.test(a) ? 'Faulty received at ' + (/HO TRCE – (\w+)/.exec(a) ? 'HO TRCE ' + /HO TRCE – (\w+)/.exec(a)[1] : 'Central TRCE') : 'Faulty received by Branch TRCE'; }, null],
    [/^(Handed over to TRCE engineer|Re-assigned)/, 'Repair', 'Handed to TRCE engineer', function (c) { return ['HO TRCE', c.f.assignedToName || '']; }],
    [/^Repair started/, 'Repair', 'Repair started', null],
    [/^Repaired at/, 'Repair', 'Repaired', null],
    [/^Not repairable at branch/, 'Repair', 'Not repairable at branch · sent to Central TRCE', function (c) { return ['Branch TRCE ' + c.br, 'Central TRCE']; }, 'flt'],
    [/^Scrap recommended/, 'Scrap', 'Scrap recommended', null],
    [/^Scrap approved/, 'Scrap', 'Scrap approved', null],
    [/^Scrap rejected/, 'Scrap', 'Scrap rejected · back to repair', null],
    [/^Disposed/, 'Scrap', 'Scrap disposed', null]
  ];
  S.activities = function (o) {
    o = o || {};
    var st = S.state(), out = [];
    var inR = function (day) { return (!o.from || day >= o.from) && (!o.to || day <= o.to); };
    function push(e, ctx, kind) {
      var a = String(e.action || ''), rule = ACT_RULES.filter(function (x) { return x[0].test(a); })[0];
      var on = /on (\d{4}-\d{2}-\d{2})/.exec(a), day = on ? on[1] : localDay(e.ts);
      if (!inR(day)) return;
      var r = ctx.r || {}, f = ctx.f || {}, ft = rule && rule[3] ? rule[3](ctx) : ['', ''];
      var act = rule ? (typeof rule[2] === 'function' ? rule[2](ctx, a) : rule[2]) : a.split(' · ')[0];
      var leg = rule && rule[4] === 'dsp' && ctx.dsp ? { courier: ctx.dsp.courier, docket: ctx.dsp.docketNo, tracking: ctx.dsp.tracking } : rule && rule[4] === 'flt' ? { courier: f.courier, docket: f.docketNo, tracking: '' } : {};
      out.push({ key: (r.ts || f.ts || '') + '|' + (r.id || f.id), ts: e.ts, date: day, stage: rule ? rule[1] : 'Other', activity: act, detail: a, remarks: e.remarks || '',
        callNo: r.callNo || f.callNo || '', reqId: r.id || f.reqId || '', faultyId: f.id || '', branch: r.branch || f.branch || '', customer: r.customer || f.customer || '', customerCategory: r.customerCategory || '',
        requiredFor: r.requiredFor || '', siteId: r.siteId || '', atmId: r.atmId || '', spare: f.spare || r.issuedSpare || r.spare || '', spareName: S.spareName(f.spare || r.issuedSpare || r.spare || ''),
        qty: f.id ? 1 : (r.issuedQty || r.approvedQty || r.qty || ''), serial: f.oldSerial || (r.newSerial || ''), from: ft[0] || '', to: ft[1] || '',
        courier: leg.courier || '', docket: leg.docket || '', tracking: leg.tracking || '', engineer: r.engineerName || f.engineerName || '', by: e.name || e.user || '', kind: kind,
        working: r.spareWorking || '', status: r.id ? S.REQ_STATUS[S.reqStatusKey(r)].label : f.status ? S.FLT_STATUS[f.status].label : '',
        billing: r.replacementType || '', deliverTo: r.deliverTo ? S.DELIVER_TO[r.deliverTo] : '' });
    }
    st.requests.forEach(function (r) {
      if (o.branch && r.branch !== o.branch) return;
      var ctx = { r: r, br: S.locName(r.branch), dsp: r.dspId ? S.find('dispatches', r.dspId) : null };
      (r.history || []).forEach(function (e) { push(e, ctx, 'request'); });
      S.reqFaulty(r).forEach(function (f) {
        var c2 = { r: r, f: f, br: ctx.br };
        (f.history || []).forEach(function (e) { push(e, c2, 'faulty'); });
        var sc = f.scrapId ? S.find('scrap', f.scrapId) : null;
        if (sc) (sc.history || []).filter(function (e) { return /^Disposed/.test(e.action); }).forEach(function (e) { push(e, c2, 'scrap'); });
      });
    });
    if (o.withOpening !== false) st.faulty.forEach(function (f) {
      if (f.reqId || (o.branch && f.branch !== o.branch)) return;
      var c3 = { f: f, br: S.locName(f.branch) };
      (f.history || []).forEach(function (e) { push(e, c3, 'faulty'); });
      var sc = f.scrapId ? S.find('scrap', f.scrapId) : null;
      if (sc) (sc.history || []).filter(function (e) { return /^Disposed/.test(e.action); }).forEach(function (e) { push(e, c3, 'scrap'); });
    });
    // newest request first, its activities in the order they happened
    out.sort(function (a, b) { return a.key === b.key ? (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0) : (a.key < b.key ? 1 : -1); });
    var seq = {}; out.forEach(function (x) { seq[x.key] = (seq[x.key] || 0) + 1; x.step = seq[x.key]; });
    return out;
  };
})();
