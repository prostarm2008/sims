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
  /* 1.4.0 (Enhancement 7) – spare approval authority, from users.json (HO Admin: Users & Roles), by user ID – never by name:
       final approver   = HO TRCE Head (trceHead) – the only one who approves, partially approves or rejects HO spare requests, all three HO locations
       HO TRCE Manager  = HO TRCE with recommendLocs ('HO-MUM') – reviews and recommends the requests of those HO locations to the Head; cannot approve
     An HO location with an active HO TRCE Manager goes Manager → Head; the others go straight to the Head. */
  S.isFinalApprover = function (U) { return S.isTrceHead(U) && U.active !== false; };
  S.recLocsOf = function (U) {
    if (!U || U.role !== 'HO_TRCE' || S.isTrceHead(U) || U.active === false) return [];
    var parts = Array.isArray(U.recommendLocs) ? U.recommendLocs : String(U.recommendLocs || '').split(/[,;\/\s]+/), l = [];
    parts.forEach(function (x) { var c = S.normLoc(String(x).trim().toUpperCase()); if (S.isHO(c) && l.indexOf(c) < 0) l.push(c); });
    return S.HO_LOCS.filter(function (x) { return l.indexOf(x) >= 0; });
  };
  S.isRecommender = function (U, loc) { return S.recLocsOf(U).indexOf(loc) >= 0; };
  S.isHoManager = function (U) { return S.recLocsOf(U).length > 0; };
  S.finalApprovers = function () { return (S.users || []).filter(S.isFinalApprover); };
  S.recommenders = function (loc) { return (S.users || []).filter(function (u) { return S.isRecommender(u, loc); }); };
  S.needsRecommendation = function (loc) { return S.recommenders(loc).length > 0; };
  /* 1.4.1 – "HO TRCE Head" and "HO TRCE Manager" shown and chosen as roles (Users & Roles, Employee Master). Stored in users.json as
     role HO_TRCE + trceHead / recommendLocs – the form the SIMS server (Power Automate) reads; a users.json written with
     HO_TRCE_HEAD / HO_TRCE_MANAGER (or "HO TRCE HEAD" …) is read the same way and flagged for republishing. */
  S.MANAGER_DEFAULT_LOCS = 'HO-MUM';   // Enhancement 7: the HO TRCE Manager recommends Mumbai requests unless users.json says otherwise
  var ROLE_ALIAS = { HO_TRCE_HEAD: 'HEAD', HOTRCEHEAD: 'HEAD', HO_TRCE_MANAGER: 'MANAGER', HOTRCEMANAGER: 'MANAGER' };
  S.normUser = function (u) {
    if (!u || typeof u !== 'object') return u;
    var raw = String(u.role || ''), k = raw.toUpperCase().replace(/[^A-Z]/g, ''), a = ROLE_ALIAS[raw.toUpperCase().replace(/[\s–-]+/g, '_')] || ROLE_ALIAS[k];
    if (!a) { var hit = Object.keys(S.ROLES || {}).filter(function (c) { return c !== raw && (c.replace(/_/g, '') === k || String(S.ROLES[c]).toUpperCase().replace(/[^A-Z]/g, '') === k); })[0]; if (hit) { u.role = hit; u.roleFixed = raw; } return u; }
    u.roleFixed = raw; u.role = 'HO_TRCE';
    if (a === 'HEAD') { u.trceHead = true; u.hoLocs = 'ALL'; delete u.recommendLocs; }
    else { delete u.trceHead; if (!u.recommendLocs) u.recommendLocs = S.MANAGER_DEFAULT_LOCS; }
    return u;
  };
  S.normUsers = function (list) { (list || []).forEach(S.normUser); return list; };
  // role as people see it: HO TRCE Head / HO TRCE Manager / the role
  S.roleKey = function (u) { return !u ? '' : S.isTrceHead(u) ? 'HO_TRCE_HEAD' : S.isHoManager(u) ? 'HO_TRCE_MANAGER' : u.role; };
  S.ROLE_VIEW = { HO_TRCE_HEAD: 'HO TRCE Head', HO_TRCE_MANAGER: 'HO TRCE Manager' };
  S.roleLabel = function (u) { var k = S.roleKey(u); return S.ROLE_VIEW[k] || (S.ROLES || {})[k] || (u && u.role) || ''; };
  // Employee Master roles (Masters → Employee Master, template 13) – text matched without regard to case
  S.EMP_ROLES = ['Field Engineer', 'Branch Team', 'Branch TRCE', 'TRCE Engineer (Central)', 'Spare Dispatcher', 'HO TRCE', 'HO TRCE Manager', 'HO TRCE Head', 'HO Admin', 'Helpdesk'];
  S.EMP_ROLE_CODE = { 'Field Engineer': 'ENGINEER', 'Branch Team': 'BRANCH_TEAM', 'Branch TRCE': 'BRANCH_TRCE', 'TRCE Engineer (Central)': 'TRCE_ENGINEER', 'Spare Dispatcher': 'SPARE_DISPATCHER',
    'HO TRCE': 'HO_TRCE', 'HO TRCE Manager': 'HO_TRCE_MANAGER', 'HO TRCE Head': 'HO_TRCE_HEAD', 'HO Admin': 'HO_ADMIN', 'Helpdesk': 'HELPDESK' };
  S.empRole = function (t) { var k = String(t || '').toUpperCase().replace(/[^A-Z]/g, ''); if (!k) return ''; return S.EMP_ROLES.filter(function (x) { return x.toUpperCase().replace(/[^A-Z]/g, '') === k; })[0] ||
    S.EMP_ROLES.filter(function (x) { var c = S.EMP_ROLE_CODE[x]; return c.replace(/_/g, '') === k || (k === 'ENGINEER' && c === 'ENGINEER') || (k === 'TRCEENGINEER' && c === 'TRCE_ENGINEER') || (k === 'TRCEENGINEERCENTRAL' && c === 'TRCE_ENGINEER'); })[0] || ''; };
  // approval stage of an item waiting for HO (status PENDING_HO); requests raised before 1.4.0 follow the routing of today
  S.APR_STAGE = { MANAGER: { key: 'PENDING_MGR', code: 'PENDING_MANAGER_REVIEW', label: 'Pending HO TRCE Manager recommendation' }, HEAD: { key: 'PENDING_HEAD', code: 'PENDING_HEAD_APPROVAL', label: 'Pending HO TRCE Head approval' },
    CLARIFY: { key: 'PENDING_CLARIFY', code: 'RETURNED_FOR_CLARIFICATION', label: 'Returned for clarification' } };
  S.firstStage = function (loc) { return S.needsRecommendation(loc) ? 'MANAGER' : 'HEAD'; };
  /* 1.4.1: an item nobody has acted on yet (no recommendation, return, clarification, re-route; not a partial balance) follows the routing of today –
     so Mumbai requests raised before the HO TRCE Manager was set up go to the Manager first; a Manager stage with no active Manager goes to the Head */
  S.aprUntouched = function (r) { return !r.rec && !r.recCount && !r.retCount && !(r.clarifications || []).length && !(r.reroutes || []).length && !r.balanceOf && !r.clarifyAsk; };
  S.aprStage = function (r) {
    if (!r || r.status !== 'PENDING_HO') return '';
    var loc = S.reqHoLoc(r), s = S.APR_STAGE[r.aprStage] ? r.aprStage : '';
    if (!s || (s !== 'CLARIFY' && S.aprUntouched(r))) s = S.firstStage(loc);
    if (s === 'MANAGER' && !S.needsRecommendation(loc)) s = 'HEAD';
    return s;
  };
  // approval status code of an item (audit trail, reports)
  S.aprCode = function (r) {
    if (!r) return ''; if (r.status === 'PENDING_HO') return S.APR_STAGE[S.aprStage(r)].code;
    if (r.status === 'REJECTED') return 'REJECTED'; if (r.status === 'CANCELLED') return 'CANCELLED'; if (S.awaitingDispatch(r)) return 'PENDING_DISPATCH';
    return r.source === 'BRANCH' ? 'BRANCH_STOCK' : r.status;
  };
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
    REP_TRCE: { ledger: 'REPAIRED', label: 'With TRCE (not handed over)' },
    REP_ENG: { ledger: 'REPAIRED', label: 'Repaired · to return to engineer' }   // 1.3.0 Direct Faulty Repair & Return: the engineer's own unit, never issued from
  };
  S.BUCKET_KEYS = Object.keys(S.BUCKETS);
  S.LEDGER = { NEW: 'New', REPAIRED: 'Repaired', FAULTY: 'Faulty', SCRAP: 'Scrap', ENGINEER: 'With engineer', CUSTOMER: 'Customer site', VENDOR: 'Supplier', WRITE_OFF: 'Write-off', ADJUSTMENT: 'Adjustment', OPENING: 'Opening balance', COMPONENT: 'Component', CONSUMED: 'Consumed in repair' };

  S.PRIORITY = { P1: 'P1 · Critical (site down)', P2: 'P2 · High', P3: 'P3 · Normal' };

  S.REQ_STATUS = {
    BR_APPROVED: { label: 'Approved · Branch stock', tone: 'ok' },
    PENDING_HO: { label: 'Pending HO Approval', tone: 'warn' },
    PENDING_MGR: { label: 'Pending HO TRCE Manager recommendation', tone: 'warn', display: true },   // 1.4.0 PENDING_HO stages (display only)
    PENDING_HEAD: { label: 'Pending HO TRCE Head approval', tone: 'warn', display: true },
    PENDING_CLARIFY: { label: 'Returned for clarification', tone: 'crit', display: true },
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
    NOT_REPAIRED: { label: 'Not repaired · back to engineer', tone: 'crit' },   // 1.3.0 Direct Faulty Repair & Return – repair unsuccessful, the unit goes back as it is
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
      repairReturns: [],   // 1.3.0 Direct Faulty Repair & Return (DFR-…)
      holidays: [],        // 1.3.6 Holiday Master (TRCE KPIs)
      kpiInputs: [],       // 1.3.9 KPI inputs (HO TRCE scorecard)
      notifReads: [],      // 1.3.2 notification read / unread per user (NR-<user>)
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
  /* 1.3.4: one move per stock key (deltas added, zero dropped). Flow SIMS-02 then checks and updates every balance in one
     step instead of one loop round per move (a 1000-row component transfer had ~2000 moves and held the commit flow for minutes). */
  S.mergeMoves = function (moves) {
    var at = {}, out = [];
    (moves || []).forEach(function (m) { if (!m || !m.k) return; if (at[m.k] === undefined) { at[m.k] = out.length; out.push({ k: m.k, d: 0 }); } out[at[m.k]].d += Number(m.d) || 0; });
    return out.filter(function (m) { return m.d !== 0; });
  };
  function guardMeta(name) {
    var g = tx.guard, out = { act: name };
    ['once', 'moves', 'need', 'give', 'drop'].forEach(function (k) { var v = k === 'moves' ? S.mergeMoves(g[k]) : g[k]; if (v.length) out[k] = v; });
    return out;
  }

  function find(coll, id) {
    var arr = st[coll] || [];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  S.find = find;

  function insert(coll, rec) {
    var arr = st[coll] = st[coll] || [];
    arr.push(rec);
    track({ op: 'upsert', coll: coll, id: rec.id, rec: rec }, function () { var j = arr.indexOf(rec); if (j >= 0) arr.splice(j, 1); });
    return rec;
  }
  function update(coll, id, patch) {
    var arr = st[coll] = st[coll] || [], i = -1;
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
    r[bucket] = r[bucket] || 0;   // rows saved before a bucket existed (REP_ENG, 1.3.0)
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
  // reminder sweep: at most SWEEP_CAP notifications in one change set – the rest are summed up in one digest per event
  // (one sweep once raised ~565 low-stock mails in a single change set and blocked the SIMS-02 flow for everyone)
  var SWEEP_CAP = 30, sweepCap = null;
  function notify(o) {
    if (sweepCap && !o.digest) {
      if (sweepCap.n >= SWEEP_CAP) { var g = sweepCap.over[o.event] = sweepCap.over[o.event] || { n: 0, roles: o.roles || [], samples: [] }; g.n++; if (g.samples.length < 10) g.samples.push(String(o.subject || '').replace(/^\[SIMS\]\s*/, '')); return; }
      sweepCap.n++;
    }
    var to = recipients(o.roles || [], o.branch, o.hoLoc), byId = {};
    (o.userIds || []).forEach(function (id) { var u = S.users.filter(function (x) { return x.userId === id && x.active !== false; })[0]; if (u && to.indexOf(u) < 0) to.push(u); if (u) byId[u.userId] = 1; });
    /* 1.4.2 – who sees it in the bell: alerts that need the user's action ("action") and SLA reminders / breaches ("sla").
       1.4.3: "note" = information shown in the bell (rejected request) – cleared when read, never "Done".
       Information alerts ("info") go by e-mail only. bellRoles narrows the action bell to the roles that act (explicit userIds always). */
    var kind = o.bell !== undefined ? (o.bell || 'info') : (S.NOTIF_KIND[o.event] || 'info');
    var bell = kind === 'info' ? [] : to.filter(function (u) { return byId[u.userId] || !o.bellRoles || o.bellRoles.indexOf(u.role) >= 0; });
    // extra recipients set by HO Admin (config notifications.notifyAlso – the SLA sheet): e-mail; SLA reminders also in their bell
    var NC = C.notifications || {}, also = (NC.notifyAlso || {}), xr = (also[o.event] || []).concat(o.level ? also[o.event + '@' + o.level] || [] : []);
    if (xr.length) recipients(xr, xr.some(function (r) { return r === 'BRANCH_TEAM' || r === 'BRANCH_TRCE'; }) ? o.branch : '', o.hoLoc).forEach(function (u) { if (to.indexOf(u) < 0) { to.push(u); if (kind === 'sla') bell.push(u); } });
    var extra = (o.extraEmails || []).filter(Boolean);
    var rec = {
      id: nextId('NTF'), ts: iso(), event: o.event, subject: o.subject, body: o.body || '',
      ref: o.ref || '', branch: o.branch || '', hoLoc: o.hoLoc || '', roles: o.roles || [], severity: o.severity || 'info',
      toUsers: to.map(function (u) { return u.userId; }),
      toEmails: NC.email === false ? [] : uniq(to.map(S.userEmail).concat(extra).filter(Boolean)),
      kind: kind, bellTo: bell.map(function (u) { return u.userId; }), refState: kind === 'action' || kind === 'sla' ? S.refState(o.ref) : '',
      channels: ['email'], status: 'QUEUED', readBy: []   // 1.4.3: Outlook e-mail only (WhatsApp removed)
    };
    insert('notifications', rec);
    return rec;
  }
  function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
  // 1.4.2 alert kinds (bell). Same event, other audience → the notify() call passes bell / bellRoles.
  S.NOTIF_KIND = {};
  ['REQUEST_RAISED', 'REQUEST_FOR_RECOMMENDATION', 'REQUEST_FOR_APPROVAL', 'RECOMMENDATION_SUBMITTED', 'RETURNED_TO_MANAGER', 'RETURNED_FOR_CLARIFICATION', 'CLARIFICATION_RECEIVED',
    'DISPATCHED_TO_ENGINEER', 'TRANSFER', 'ISSUED_TO_ENGINEER', 'FAULTY_TO_HO', 'REPAIR_ASSIGNED', 'REPAIR_BACK_TO_HO', 'SCRAP_APPROVAL', 'REPAIRED_HANDOVER', 'DFR_SENT', 'DFR_RETURNED',
    'ADJUSTMENT_APPROVAL', 'RECON_VARIANCE', 'COMP_TRANSFER', 'COMP_SHORT'].forEach(function (e) { S.NOTIF_KIND[e] = 'action'; });
  ['FAULTY_RETURN_REMINDER', 'REPAIR_PENDING', 'DISPATCH_SLA', 'PROCUREMENT_REMINDER', 'COMP_AWAITING_RECEIPT', 'REQUEST_SLA_BREACH'].forEach(function (e) { S.NOTIF_KIND[e] = 'sla'; });
  S.NOTIF_KIND.REQUEST_REJECTED = 'note';   // 1.4.3 (SLA sheet): rejected request in the bell of the requester, branch and HO TRCE
  // e-mail address: Masters → Employee Master (Email) first, then the sign-in account (Users & Roles)
  S.userEmail = function (u) { var e = u && u.empId && S.employee(u.empId); return String((e && e.email) || (u && u.email) || '').trim(); };
  /* state of what an alert is about – an action / SLA alert is done once it changed (the item moved on, by this user or a colleague).
     Requests (REQ-… / SR-…) use "who acts next": done when none of its items waits for this user any more. */
  var REF_COLLS = ['faulty', 'dispatches', 'scrap', 'adjustments', 'recons', 'handovers', 'repairReturns', 'componentTransfers'];
  S.refState = function (ref) {
    ref = String(ref || ''); if (!ref) return '';
    var rq = S.refRequests(ref); if (rq.length) return rq.map(reqState).join('|');
    for (var i = 0; i < REF_COLLS.length; i++) { var x = (st[REF_COLLS[i]] || []).filter(function (r) { return r.id === ref; })[0]; if (x) return x.id + ':' + (x.status || '') + ':' + (x.assignedTo || '') + ':' + (x.receivedAt || x.decidedAt || ''); }
    var dfr = (st.repairReturns || []).filter(function (d) { return d.grp === ref; }); if (dfr.length) return dfr.map(function (d) { return d.status; }).join('|');
    return '';
  };
  function reqState(r) { return r.id + ':' + r.status + ':' + (S.aprStage(r) || '') + ':' + (r.engReceivedDate ? 1 : 0); }
  S.refRequests = function (ref) { return /^SR-/.test(ref) ? st.requests.filter(function (r) { return S.reqGroupId(r) === ref; }) : /^REQ-/.test(ref) ? st.requests.filter(function (r) { return r.id === ref; }) : []; };
  S.notifDone = function (n, U) {
    if (!n || (n.kind !== 'action' && n.kind !== 'sla') || !n.refState) return false;
    var rq = S.refRequests(n.ref);
    // a request alert is done when every item has moved past the step it was sent for, or no longer waits for this user
    if (rq.length && n.kind === 'action') { var was = String(n.refState).split('|'); return rq.every(function (r) { return was.indexOf(reqState(r)) < 0 || !S.reqNext(r, U).mine; }); }
    return S.refState(n.ref) !== n.refState;
  };
  S.userForEmp = function (empId) { return S.users.filter(function (u) { return u.empId === empId && u.active !== false; })[0] || null; };
  S.branchHasTrce = function (b) { return S.users.some(function (u) { return u.role === 'BRANCH_TRCE' && u.branch === b && u.active !== false; }); };
  // bell: the user's action and SLA alerts (1.4.2) and rejected requests (1.4.3); alerts saved before 1.4.2 are sorted by their event
  S.kindOf = function (n) { return n.kind || S.NOTIF_KIND[n.event] || 'info'; };
  S.inBell = function (n, U) { return n.bellTo ? n.bellTo.indexOf(U.userId) >= 0 : !!S.NOTIF_KIND[n.event] && n.toUsers.indexOf(U.userId) >= 0; };
  S.notificationsFor = function (U) { return st.notifications.filter(function (n) { return S.inBell(n, U); }); };
  /* 1.3.2 read / unread per user: one small record per user (NR-<user>) – "all read up to" a time, plus single
     notifications marked read after it or marked unread again. Saved to SharePoint, so it follows the user to any device. */
  S.notifReadRec = function (U) { return (st.notifReads || []).filter(function (r) { return r.id === 'NR-' + U.userId; })[0] || null; };
  S.isNotifRead = function (n, U) {
    var r = S.notifReadRec(U);
    if (r) {
      if ((r.unread || []).indexOf(n.id) >= 0) return false;
      if ((r.read || []).indexOf(n.id) >= 0) return true;
      if (r.upTo && n.ts <= r.upTo) return true;
    }
    return (n.readBy || []).indexOf(U.userId) >= 0;   // read before 1.3.2
  };
  S.notifUnread = function (U) { return S.notificationsFor(U).filter(function (n) { return !S.isNotifRead(n, U) && !S.notifDone(n, U); }); };
  function notifSave(U, patch) {
    var id = 'NR-' + U.userId, r = S.notifReadRec(U);
    if (r) return update('notifReads', id, patch);
    return insert('notifReads', Object.assign({ id: id, userId: U.userId, upTo: '', read: [], unread: [] }, patch));
  }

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
  S.dry = S.dry || {};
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
    // 1.3.1: validate only (nothing saved) – e.g. before uploading an attachment
    S.dry[name] = function (p) {
      var U = S.session.user;
      need(U, 'Please sign in again.');
      if (roles && roles.indexOf(U.role) < 0) throw SimsError('Your role (' + (S.ROLES[U.role] || U.role) + ') cannot do this.');
      begin();
      try { return fn(p || {}, U); }
      finally { var u = tx ? tx.undo : []; for (var i = u.length - 1; i >= 0; i--) u[i](); tx = null; }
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
  // Enhancement 6 (1.3.0): one request = one Spare Request ID (SR-…) with one or more spare items. Every item is a
  // request record of its own (REQ-… = Request Item ID) and moves through approval, HO routing, dispatch, receipt,
  // issue and faulty return independently; the parent status is derived from its items (S.grpStatus).
  // Requests raised before 1.3.0 have no "grp": each is its own parent with one item.
  S.REQ_MAX_ITEMS = 25;
  S.reqGroupId = function (r) { return (r && (r.grp || r.id)) || ''; };
  S.grpItems = function (g) { return st.requests.filter(function (r) { return (r.grp || r.id) === g; }).sort(function (a, b) { return (a.line || 0) - (b.line || 0) || (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0); }); };
  // 1.4.4: HO Admin raises like Helpdesk – for any branch
  S.raisesForAnyBranch = function (U) { return !!U && (U.role === 'HELPDESK' || U.role === 'HO_ADMIN'); };
  action('raiseRequest', ['BRANCH_TEAM', 'BRANCH_TRCE', 'ENGINEER', 'HELPDESK', 'HO_ADMIN'], function (p, U) {
    var branch = S.raisesForAnyBranch(U) ? p.branch : U.branch;
    need(branch && S.branch(branch), 'Select the branch that will serve this call.');
    need(p.callNo && String(p.callNo).trim(), 'Ticket No / UID / Case ID is required.');
    need(p.customer, 'Customer name is required.');
    need(S.CUSTOMER_CATEGORY.indexOf(p.customerCategory) >= 0, 'Select the customer category.');
    need(S.REQUIRED_FOR.indexOf(p.requiredFor) >= 0, 'Select what the spare is required for.');
    need(p.reason, 'Reason is required.');
    need(S.PRIORITY[p.priority], 'Select a priority.');
    // 1.3.1: a photo / PDF is mandatory on every spare request, from every account
    need(str(p.attachment), 'Attach a photo or PDF (attachment is mandatory).');
    var inst = p.installation === undefined || p.installation === '' || p.installation === null ? 'Yes' : p.installation;
    need(inst === 'Yes' || inst === 'No', 'Say whether installation is required (Yes / No).');
    // spare items: p.items (1.3.0 form) or the single p.spare / p.qty of older screens and uploads
    var raw = Array.isArray(p.items) ? p.items : [{ spare: p.spare, qty: p.qty, returnable: p.returnable, reason: '', remarks: '' }];
    raw = raw.filter(function (x) { return x && (str(x.spare) || str(x.qty)); });   // empty rows are not submitted
    need(raw.length, 'Add at least one spare item.');
    var items = [], byCode = {};
    raw.forEach(function (x, i) {
      var tag = raw.length > 1 ? 'Spare item ' + (i + 1) + ': ' : '';
      var s0 = S.spare(str(x.spare)); need(s0, tag + 'select a spare from the Spare Master.');
      need(s0.active !== false, tag + s0.desc + ' is inactive in the Spare Master.');
      var q0 = int(x.qty); need(q0 >= 1, tag + 'quantity must be a whole number of 1 or more.');
      var ret = inst === 'No' ? 'No' : (x.returnable === undefined || x.returnable === '' || x.returnable === null ? p.returnable : x.returnable);
      need(ret === 'Yes' || ret === 'No', tag + 'say whether the faulty spare is returnable.');
      var same = byCode[s0.code];
      if (same) {   // the same spare twice is combined into one item
        need(same.returnable === ret, s0.desc + ' is added twice with different "Returnable" answers – keep one row.');
        same.qty += q0; if (str(x.reason)) same.reason = [same.reason, str(x.reason)].filter(Boolean).join(' · '); if (str(x.remarks)) same.remarks = [same.remarks, str(x.remarks)].filter(Boolean).join(' · ');
        return;
      }
      byCode[s0.code] = { spare: s0, qty: q0, returnable: ret, reason: str(x.reason), remarks: str(x.remarks) };
      items.push(byCode[s0.code]);
    });
    need(items.length <= S.REQ_MAX_ITEMS, 'At most ' + S.REQ_MAX_ITEMS + ' different spares in one request – raise another request on the same call for the rest.');
    var hoLoc = S.normLoc(p.hoLoc || (S.branch(branch) || {}).hoLoc || HO);
    need(S.isHO(hoLoc), 'Select the HO TRCE location (Mumbai, Pune or Ahmedabad) that supplies the spare if the branch has none.');
    var callNo = String(p.callNo).trim();
    // duplicate submission (double click, two tabs, a retry after a lost reply): the same form key is saved only once
    var key = str(p.clientKey);
    if (key) {
      need(!st.requests.some(function (r) { return r.clientKey === key; }), 'This request was already submitted – see Spare requests (call ' + callNo + ').');
      guard('once', 'SUB:' + key);
    }
    var call = S.call(callNo);
    if (call) {
      need(call.status !== 'Closed', 'Ticket ' + callNo + ' is closed. Re-open it before requesting a spare.');
      need(!call.branch || call.branch === branch, 'Ticket ' + callNo + ' belongs to ' + S.locName(call.branch) + '.');
      update('calls', call.id, { status: 'Spare Requested' });
    } else {
      insert('calls', { id: 'CALL-' + callNo, ticketNo: callNo, customer: p.customer, customerCategory: p.customerCategory, address: p.address || '', siteId: str(p.siteId), atmId: str(p.atmId), upsModel: '', serialNo: p.productSerial || '', complaint: p.complaint || p.reason, openDate: S.todayStr(), closeDate: '', branch: branch, status: 'Spare Requested', source: 'Manual (raised with request)' });
    }
    var grp = nextId('SR'), via = U.role === 'ENGINEER' ? ' by engineer' : U.role === 'HELPDESK' ? ' by Helpdesk' : U.role === 'HO_ADMIN' ? ' by HO Admin' : '';
    var made = [], local = [], esc = [];
    items.forEach(function (it, i) {
      var s = it.spare, q = it.qty, id = nextId('REQ');
      var alloc = pickAllocation(branch, s.code, q);
      var rec = {
        id: id, grp: grp, line: i + 1, lineCount: items.length, clientKey: key, ts: iso(), branch: branch, callNo: callNo, customer: p.customer, customerCategory: p.customerCategory, address: p.address || '',
        siteId: str(p.siteId), atmId: str(p.atmId), productSerial: p.productSerial || '', requiredFor: p.requiredFor,
        spare: s.code, qty: q, approvedQty: alloc ? q : 0, reason: p.reason, itemReason: it.reason, itemRemarks: it.remarks, requestRemarks: str(p.requestRemarks), priority: p.priority,
        returnable: it.returnable, installation: inst, attachment: i === 0 ? p.attachment || '' : '', attachmentName: i === 0 ? p.attachmentName || '' : '',
        status: alloc ? 'BR_APPROVED' : 'PENDING_HO', source: alloc ? 'BRANCH' : 'HO', hoLoc: hoLoc, alloc: [], fltIds: [],
        aprStage: alloc ? '' : S.firstStage(hoLoc), aprVer: alloc ? 0 : 2, aprLog: [],
        transactionType: 'SPARE_REPLACEMENT', faultyReturnRequired: it.returnable !== 'No',
        raisedBy: U.userId, raisedByName: U.name, raisedByRole: U.role, history: []
      };
      if (U.role === 'ENGINEER') { rec.engineer = U.empId; rec.engineerName = U.name; }
      insert('requests', rec);
      var itemTxt = items.length > 1 ? ' · item ' + (i + 1) + ' of ' + items.length + ' of ' + grp : '';
      if (alloc) {
        alloc.forEach(function (a) {
          move(branch, s.code, B(a.ledger, 'AVL'), -a.qty);
          move(branch, s.code, B(a.ledger, 'RSV'), a.qty);
          txn({ type: 'RESERVE', spare: s.code, qty: a.qty, from: bucketPlace(branch, a.ledger, 'AVL'), to: bucketPlace(branch, a.ledger, 'RSV'), ref: id + ' / ' + grp + ' / Call ' + callNo, approval: 'Auto-approved (branch stock)' }, U);
        });
        update('requests', id, { alloc: alloc.map(function (a) { return { ledger: a.ledger, qty: a.qty, loc: branch }; }) });
        history('requests', id, 'Raised' + via + itemTxt + ' · auto-approved from branch stock' + (inst === 'No' ? ' · installation not required (handover to customer)' : ''), [p.reason, it.reason, it.remarks].filter(Boolean).join(' · '), U);
        local.push(rec);
      } else {
        history('requests', id, 'Raised' + via + itemTxt + ' · branch stock not available, escalated to ' + S.hoName(hoLoc) + ' · ' + S.APR_STAGE[rec.aprStage].label + (inst === 'No' ? ' · installation not required (handover to customer)' : ''), [p.reason, it.reason, it.remarks].filter(Boolean).join(' · '), U);
        aprLog(rec, 'RAISED', '', S.APR_STAGE[rec.aprStage].code, {}, U);
        esc.push(rec);
      }
      made.push({ id: id, spare: s.code, qty: q, status: alloc ? 'BR_APPROVED' : 'PENDING_HO' });
    });
    // one alert per route (not one per item)
    var lineTxt = function (list) { return list.map(function (r) { return r.qty + ' × ' + S.spareName(r.spare) + ' (' + r.id + ')'; }).join('; '); };
    if (local.length && (U.role === 'ENGINEER' || S.raisesForAnyBranch(U))) notify({ event: 'REQUEST_RAISED', roles: ['BRANCH_TEAM'], branch: branch, ref: grp, severity: p.priority === 'P1' ? 'crit' : 'info',
      subject: '[SIMS] ' + p.priority + ' spare request ' + grp + ' – issue from branch stock', body: lineTxt(local) + ' for call ' + callNo + ' (' + p.customer + '). Raised by ' + U.name + '.' });
    if (esc.length) {
      // 1.4.0: Mumbai (an HO location with an HO TRCE Manager) → the Manager recommends first; Pune / Ahmedabad → straight to the HO TRCE Head
      var mgr = esc[0].aprStage === 'MANAGER', to = mgr ? S.recommenders(hoLoc) : S.finalApprovers(), short = esc.filter(function (r) { return S.available(hoLoc, r.spare).total < r.qty; });
      notify({ event: mgr ? 'REQUEST_FOR_RECOMMENDATION' : 'REQUEST_FOR_APPROVAL', userIds: to.map(function (u) { return u.userId; }), hoLoc: hoLoc, ref: grp, severity: p.priority === 'P1' ? 'crit' : 'warn',
        subject: '[SIMS] ' + p.priority + ' spare request ' + grp + ' – ' + (mgr ? 'recommendation of HO TRCE Manager' : 'final approval of HO TRCE Head') + ' needed · ' + S.hoName(hoLoc) + ' – ' + S.locName(branch) + (esc.length > 1 ? ' (' + esc.length + ' items)' : ''),
        body: lineTxt(esc) + ' for call ' + callNo + ' (' + p.customer + ', ' + p.customerCategory + ', ' + p.requiredFor + '). Raised by ' + U.name + '. Reason: ' + p.reason + (short.length ? '. Short at ' + S.hoName(hoLoc) + ': ' + short.map(function (r) { return S.spareName(r.spare) + ' ' + S.available(hoLoc, r.spare).total + ' available of ' + r.qty; }).join('; ') + ' – procurement needed.' : '') });
      notify({ event: 'REQUEST_ESCALATED', roles: ['BRANCH_TRCE', 'BRANCH_TEAM'], branch: branch, ref: grp, severity: 'info',
        subject: '[SIMS] Spare request ' + grp + ' sent to ' + S.hoName(hoLoc) + (esc.length > 1 ? ' (' + esc.length + ' items)' : ''), body: lineTxt(esc) + ' for call ' + callNo + '. ' + (mgr ? 'HO TRCE Manager recommends, then the HO TRCE Head approves.' : 'The HO TRCE Head approves.') });
      if (short.length) procurementAlert(short, hoLoc, U);
    }
    var first = made[0];
    return { id: first.id, grp: grp, items: made, status: made.length === 1 ? first.status : S.grpStatus(made).key, local: local.length, escalated: esc.length };
  });

  /* parent status from the items' statuses (Enhancement 6) */
  S.GRP_STATUS = {
    PENDING_APPROVAL: { label: 'Pending Approval', tone: 'warn' },
    PARTIALLY_APPROVED: { label: 'Partially Approved', tone: 'warn' },
    APPROVED: { label: 'Approved', tone: 'info' },
    PARTIALLY_DISPATCHED: { label: 'Partially Dispatched', tone: 'info' },
    DISPATCHED: { label: 'Dispatched', tone: 'info' },
    PARTIALLY_RECEIVED: { label: 'Partially Received', tone: 'info' },
    RECEIVED: { label: 'Received', tone: 'info' },
    COMPLETED: { label: 'Completed · faulty return pending', tone: 'warn' },
    CLOSED: { label: 'Closed', tone: 'mute' },
    REJECTED: { label: 'Rejected', tone: 'crit' },
    CANCELLED: { label: 'Cancelled', tone: 'mute' }
  };
  S.grpStatus = function (items) {
    var k = function (key) { return { key: key, label: S.GRP_STATUS[key].label, tone: S.GRP_STATUS[key].tone }; };
    var live = items.filter(function (r) { return r.status !== 'CANCELLED' && r.status !== 'REJECTED'; });
    if (!live.length) return k(items.some(function (r) { return r.status === 'REJECTED'; }) ? 'REJECTED' : 'CANCELLED');
    var n = function (f) { return live.filter(f).length; }, L = live.length;
    var pend = n(function (r) { return r.status === 'PENDING_HO'; }), waitD = n(function (r) { return S.DISPATCH_WAIT.indexOf(r.status) >= 0; }), local = n(function (r) { return r.status === 'BR_APPROVED'; });
    var trn = n(function (r) { return r.status === 'DISPATCHED'; }), got = n(function (r) { return r.status === 'DELIVERED' || r.status === 'ISSUED'; });
    var inst = n(function (r) { return r.status === 'INSTALLED'; }), closed = n(function (r) { return r.status === 'CLOSED'; });
    if (closed === L) return k('CLOSED');
    if (inst + closed === L) return k('COMPLETED');
    if (pend === L) return k('PENDING_APPROVAL');
    if (pend) return k('PARTIALLY_APPROVED');
    if (waitD + local === L) return k('APPROVED');
    if (waitD) return k('PARTIALLY_DISPATCHED');
    if (trn === L) return k('DISPATCHED');
    if (trn) return k('PARTIALLY_RECEIVED');
    return k('RECEIVED');
  };
  S.grpSummary = function (g) {
    var items = S.grpItems(g), r0 = items[0] || {};
    var sum = function (f) { return items.reduce(function (a, r) { return a + (f(r) || 0); }, 0); };
    var live = items.filter(function (r) { return r.status !== 'CANCELLED' && r.status !== 'REJECTED'; });
    return { id: g, items: items, first: r0, callNo: r0.callNo, branch: r0.branch, customer: r0.customer, priority: items.reduce(function (a, r) { return r.priority < a ? r.priority : a; }, r0.priority || 'P3'), ts: r0.ts,
      raisedByName: r0.raisedByName, engineerName: r0.engineerName, count: items.length,
      reqQty: sum(function (r) { return r.qty; }), aprQty: sum(function (r) { return r.status === 'PENDING_HO' || r.status === 'REJECTED' ? 0 : S.itemApproved(r); }),
      dspQty: sum(S.itemDispatched), rcvQty: sum(S.itemReceived), openItems: live.filter(function (r) { return r.status !== 'CLOSED'; }).length, status: S.grpStatus(items) };
  };
  // item-level quantities for registers and reports
  S.itemApproved = function (r) { if (r.status === 'PENDING_HO' || r.status === 'REJECTED') return 0; if (r.status === 'CANCELLED') return 0; return r.issuedQty || r.approvedQty || (r.alloc || []).reduce(function (a, x) { return a + x.qty; }, 0) || 0; };
  S.itemDispatched = function (r) { if (r.source === 'BRANCH') return 0; var d = st.dispatches.filter(function (x) { return x.reqId === r.id; }); return d.reduce(function (a, x) { return a + x.lines.reduce(function (b, l) { return b + l.qty; }, 0); }, 0); };
  S.itemReceived = function (r) {
    if (r.deliverTo === 'CUSTOMER' && r.status === 'CLOSED') return r.issuedQty || 0;
    if (S.isDirect(r)) return r.engReceivedDate || r.installDate ? (r.issuedQty || 0) : 0;
    if (r.source === 'BRANCH') return ['ISSUED', 'INSTALLED', 'CLOSED'].indexOf(r.status) >= 0 ? (r.issuedQty || r.qty) : 0;
    return st.dispatches.filter(function (x) { return x.reqId === r.id && (x.status === 'RECEIVED' || x.status === 'RECEIVED_SHORT'); }).reduce(function (a, x) { return a + x.lines.reduce(function (b, l) { return b + l.qty; }, 0) - (x.shortQty || 0); }, 0);
  };
  S.itemFaultyStatus = function (r) {
    if (r.returnable === 'No' || r.installation === 'No') return 'Not required';
    var f = S.reqFaulty(r); if (!f.length) return r.status === 'INSTALLED' || r.status === 'CLOSED' ? '' : 'After replacement';
    var pend = f.filter(function (x) { return x.status === 'PENDING_RETURN'; }).length;
    return pend ? pend + ' of ' + f.length + ' pending return' : 'Returned (' + f.length + ')';
  };

  /* ---------------- 1.4.0 (Enhancement 7) – location-wise spare approval ----------------
     HO-MUM:  request → HO TRCE Manager (recommend) → HO TRCE Head (final approval) → Spare Dispatcher Mumbai
     HO-PUN / HO-AMD: request → HO TRCE Head (final approval) → Spare Dispatcher of that location
     Every step is item-wise and written to the item's approval audit trail (aprLog). */
  function aprLog(r, type, prev, next, o, U) {
    var cur = find('requests', r.id) || r, d = new Date(iso());
    var e = { requestId: S.reqGroupId(cur), requestItemId: cur.id, callNo: cur.callNo, hoLocation: S.locCode(S.reqHoLoc(cur)), actionType: type, actionBy: U.name, employeeId: U.userId, role: S.isFinalApprover(U) ? 'HO TRCE Head' : S.isHoManager(U) ? 'HO TRCE Manager' : (S.ROLES[U.role] || U.role),
      previousStatus: prev, newStatus: next, requestedQty: cur.origQty || cur.qty, recommendedQty: o.rec === undefined ? '' : o.rec, approvedQty: o.apr === undefined ? '' : o.apr, remarks: o.remarks || '', ts: iso(), date: localDay(iso()), time: pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) };
    update('requests', cur.id, { aprLog: (cur.aprLog || []).concat([e]) });
    return e;
  }
  S.aprLogOf = function (r) { return (r && r.aprLog) || []; };
  // shortage at the HO location → procurement alert to HO Admin and the HO TRCE Head (also repeated daily by the reminder sweep until resolved)
  function procurementAlert(list, loc, U) {
    var heads = S.finalApprovers().map(function (u) { return u.userId; });
    notify({ event: 'PROCUREMENT_REQUIRED', roles: ['HO_ADMIN'], userIds: heads, ref: list[0].grp || list[0].id, severity: 'warn',
      subject: '[SIMS] Procurement needed at ' + S.hoName(loc) + ': ' + list.length + ' spare item(s) short',
      body: list.map(function (r) { var a = S.available(loc, r.spare).total; return S.spareName(r.spare) + ' – requested ' + r.qty + ', available ' + a + ', short ' + Math.max(0, r.qty - a) + ' (' + r.id + ', call ' + r.callNo + ')'; }).join('; ') + '.' });
  }
  S.aprShortage = function (r) { var a = S.available(S.reqHoLoc(r), r.spare).total; return { avl: a, short: Math.max(0, r.qty - a) }; };
  function aprItems(p) { var ids = Array.isArray(p.items) && p.items.length ? p.items : [p]; need(ids.length <= S.REQ_MAX_ITEMS, 'At most ' + S.REQ_MAX_ITEMS + ' items at a time.'); return ids; }

  // HO TRCE Manager: recommend approval / partial / rejection, item-wise – forwards to the HO TRCE Head. Not a dispatch authorisation.
  action('hoRecommend', ['HO_TRCE'], function (p, U) {
    var heads = S.finalApprovers(), done = [], g = '';
    need(S.isHoManager(U), 'Only the HO TRCE Manager recommends spare requests – the HO TRCE Head gives the final approval.');
    aprItems(p).forEach(function (x) {
      var r = find('requests', x.id); need(r, 'Request ' + (x.id || '') + ' not found.');
      need(r.status === 'PENDING_HO', r.id + ' is not waiting for HO approval (status: ' + S.REQ_STATUS[S.reqStatusKey(r)].label + ').');
      var loc = S.reqHoLoc(r), stg = S.aprStage(r);
      need(S.isRecommender(U, loc), r.id + ' is for ' + S.hoName(loc) + ' – you recommend for ' + S.hoNames(S.recLocsOf(U)) + ' only.');
      need(stg === 'MANAGER', r.id + ' is not waiting for the HO TRCE Manager (' + S.APR_STAGE[stg].label + ').');
      var dec = x.decision || p.decision, rem = str(x.remarks || p.remarks);
      need(['APPROVE', 'PARTIAL', 'REJECT'].indexOf(dec) >= 0, r.id + ': choose Recommend approval, partial approval or rejection.');
      need(rem, r.id + ': enter the recommendation remarks.');
      var q = dec === 'APPROVE' ? r.qty : dec === 'REJECT' ? 0 : checkQty(x.qty, r.id + ' recommended quantity');
      if (dec === 'PARTIAL') need(q < r.qty, r.id + ': a partial recommendation must be less than the requested ' + r.qty + '.');
      guard('once', 'REC:' + r.id + ':' + (r.recCount || 0));   // one recommendation per round – a double click or a second tab is refused
      var sh = S.aprShortage(r), rec = { by: U.userId, byName: U.name, decision: dec, qty: q, remarks: rem, at: iso(), avl: sh.avl, short: sh.short };
      update('requests', r.id, { aprStage: 'HEAD', rec: rec, recCount: (r.recCount || 0) + 1, recs: (r.recs || []).concat([rec]) });
      history('requests', r.id, (dec === 'REJECT' ? 'Rejection recommended' : dec === 'PARTIAL' ? 'Partial approval recommended (' + q + ' of ' + r.qty + ')' : 'Approval recommended (' + q + ')') + ' by HO TRCE Manager ' + U.name + ' · forwarded to the HO TRCE Head for final approval' + (sh.short ? ' · ' + sh.avl + ' available at ' + S.hoName(loc) : ''), rem, U);
      aprLog(r, dec === 'REJECT' ? 'RECOMMEND_REJECTION' : dec === 'PARTIAL' ? 'RECOMMEND_PARTIAL' : 'RECOMMEND_APPROVAL', 'PENDING_MANAGER_REVIEW', 'PENDING_HEAD_APPROVAL', { rec: q, remarks: rem }, U);
      done.push(find('requests', r.id)); g = g || S.reqGroupId(r);
    });
    var r0 = done[0];
    notify({ event: 'RECOMMENDATION_SUBMITTED', userIds: heads.map(function (u) { return u.userId; }), hoLoc: S.reqHoLoc(r0), ref: g, severity: r0.priority === 'P1' ? 'crit' : 'warn',
      subject: '[SIMS] ' + r0.priority + ' ' + S.hoName(S.reqHoLoc(r0)) + ' recommendation for ' + g + ' – final approval needed (' + S.locName(r0.branch) + ')',
      body: done.map(function (r) { return S.spareName(r.spare) + ': requested ' + r.qty + ', recommended ' + (r.rec.decision === 'REJECT' ? 'rejection' : r.rec.qty) + ' (' + r.id + ')'; }).join('; ') + '. Recommended by ' + U.name + ' for call ' + r0.callNo + '.' });
    return { items: done.map(function (r) { return { id: r.id, stage: 'HEAD', recommended: r.rec.qty, decision: r.rec.decision }; }) };
  });

  // HO TRCE Manager → requester; HO TRCE Head → requester or back to the HO TRCE Manager: return for clarification (remarks required)
  action('hoReturn', ['HO_TRCE'], function (p, U) {
    var done = [], to = p.to === 'MANAGER' ? 'MANAGER' : 'REQUESTER', rem = str(p.remarks);
    need(rem, 'Say what needs clarification.');
    aprItems(p).forEach(function (x) {
      var r = find('requests', x.id); need(r, 'Request ' + (x.id || '') + ' not found.');
      need(r.status === 'PENDING_HO', r.id + ' is not waiting for HO approval.');
      var loc = S.reqHoLoc(r), stg = S.aprStage(r);
      if (stg === 'MANAGER') { need(S.isRecommender(U, loc), r.id + ' waits for the HO TRCE Manager of ' + S.hoName(loc) + '.'); need(to === 'REQUESTER', 'The HO TRCE Manager returns a request to the requester.'); }
      else if (stg === 'HEAD') { need(S.isFinalApprover(U), r.id + ' waits for the HO TRCE Head.'); if (to === 'MANAGER') need(S.needsRecommendation(loc), S.hoName(loc) + ' has no HO TRCE Manager – return it to the requester.'); }
      else need(false, r.id + ' is already returned for clarification.');
      guard('once', 'RET:' + r.id + ':' + (r.retCount || 0) + ':' + (r.recCount || 0));
      var next = to === 'MANAGER' ? 'MANAGER' : 'CLARIFY';
      update('requests', r.id, { aprStage: next, clarifyBack: to === 'MANAGER' ? '' : stg, clarifyAsk: { by: U.userId, byName: U.name, at: iso(), remarks: rem, to: to }, retCount: (r.retCount || 0) + 1 });
      history('requests', r.id, 'Returned for clarification to ' + (to === 'MANAGER' ? 'the HO TRCE Manager' : 'the requester') + ' by ' + (stg === 'HEAD' ? 'HO TRCE Head ' : 'HO TRCE Manager ') + U.name, rem, U);
      aprLog(r, to === 'MANAGER' ? 'RETURN_TO_MANAGER' : 'RETURN_FOR_CLARIFICATION', S.APR_STAGE[stg].code, S.APR_STAGE[next].code, { remarks: rem }, U);
      done.push(r);
    });
    var r0 = done[0], g = S.reqGroupId(r0), ids = done.map(function (r) { return r.id; }).join(', ');
    if (to === 'MANAGER') notify({ event: 'RETURNED_TO_MANAGER', userIds: S.recommenders(S.reqHoLoc(r0)).map(function (u) { return u.userId; }), ref: g, severity: 'warn', subject: '[SIMS] HO TRCE Head returned ' + g + ' for your clarification', body: ids + ': ' + rem });
    else notify({ event: 'RETURNED_FOR_CLARIFICATION', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r0.branch, userIds: [r0.raisedBy], ref: g, severity: 'warn', subject: '[SIMS] Spare request ' + g + ' returned for clarification', body: ids + ': ' + rem + ' – answer in SIMS (Spare requests → the request → Send clarification).' });
    return { items: done.map(function (r) { return r.id; }), to: to };
  });

  // requester side answers the clarification (may lower the quantity) – the item goes back to whoever returned it
  action('clarifyRequest', ['BRANCH_TEAM', 'BRANCH_TRCE', 'ENGINEER', 'HELPDESK', 'HO_ADMIN'], function (p, U) {
    var done = [], rem = str(p.remarks);
    need(rem, 'Enter the clarification.');
    aprItems(p).forEach(function (x) {
      var r = find('requests', x.id); need(r, 'Request ' + (x.id || '') + ' not found.');
      need(r.status === 'PENDING_HO' && S.aprStage(r) === 'CLARIFY', r.id + ' is not returned for clarification.');
      if (U.role === 'ENGINEER' || S.raisesForAnyBranch(U)) need(r.raisedBy === U.userId, 'Only the requester or the branch answers a clarification.');
      else ownBranch(U, r.branch);
      var q = x.qty === undefined || x.qty === '' || x.qty === null ? r.qty : checkQty(x.qty, r.id + ' quantity');
      need(q <= r.qty, r.id + ': the quantity can only be lowered (requested ' + r.qty + ').');
      guard('once', 'CLR:' + r.id + ':' + (r.retCount || 0));
      var back = r.clarifyBack === 'HEAD' ? 'HEAD' : 'MANAGER';
      if (back === 'MANAGER' && !S.needsRecommendation(S.reqHoLoc(r))) back = 'HEAD';
      update('requests', r.id, { aprStage: back, qty: q, clarifyBack: '', clarifications: (r.clarifications || []).concat([{ by: U.userId, byName: U.name, at: iso(), remarks: rem, qty: q }]) });
      history('requests', r.id, 'Clarification sent by ' + U.name + (q < r.qty ? ' · quantity lowered to ' + q + ' (was ' + r.qty + ')' : '') + ' · back to the ' + (back === 'HEAD' ? 'HO TRCE Head' : 'HO TRCE Manager'), rem, U);
      aprLog(r, 'CLARIFICATION', 'RETURNED_FOR_CLARIFICATION', S.APR_STAGE[back].code, { remarks: rem + (q < r.qty ? ' (quantity ' + r.qty + ' → ' + q + ')' : '') }, U);
      done.push(find('requests', r.id));
    });
    var r0 = done[0], back0 = r0.aprStage, who = back0 === 'HEAD' ? S.finalApprovers() : S.recommenders(S.reqHoLoc(r0));
    notify({ event: 'CLARIFICATION_RECEIVED', userIds: who.map(function (u) { return u.userId; }), ref: S.reqGroupId(r0), severity: 'warn', subject: '[SIMS] Clarification received for ' + S.reqGroupId(r0) + ' – ' + S.locName(r0.branch), body: done.map(function (r) { return r.id; }).join(', ') + ': ' + rem });
    return { items: done.map(function (r) { return r.id; }) };
  });

  // HO TRCE Head – the only final approval: approve, partially approve (balance kept pending, or closed) or reject. Reserves HO stock and hands the item to the Spare Dispatcher.
  action('hoDecision', ['HO_TRCE'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    need(S.isFinalApprover(U), 'Access denied – only the HO TRCE Head gives the final approval of HO spare requests' + (S.isHoManager(U) ? ' (the HO TRCE Manager recommends).' : '.'));
    need(r.status === 'PENDING_HO', r.id + ' is not waiting for HO approval (status: ' + S.REQ_STATUS[S.reqStatusKey(r)].label + ').');
    var req = S.reqHoLoc(r), src = p.src ? S.normLoc(p.src) : req, stg = S.aprStage(r);
    need(stg === 'HEAD', r.id + ' is not ready for the final approval – ' + S.APR_STAGE[stg].label + (stg === 'MANAGER' ? ' of ' + S.hoName(req) + ' first.' : '.'));
    ownHo(U, req, r.id);
    // the Head works for all three HO locations and chooses which one dispatches; its stock is reserved and its Spare Dispatcher ships
    if (p.decision !== 'REJECT') { need(S.isHO(src), 'Choose the HO TRCE location that dispatches the spare (HO-MUM, HO-PUN or HO-AMD).'); ownHo(U, src, r.id); }
    guard('once', 'HOD:' + r.id);   // one final decision per item – a duplicate approval is refused
    var recQ = r.rec ? r.rec.qty : undefined, mgrNote = r.rec ? ' (HO TRCE Manager recommended ' + (r.rec.decision === 'REJECT' ? 'rejection' : r.rec.qty) + ')' : '';
    var hoTrce = S.recommenders(req).map(function (u) { return u.userId; });
    if (p.decision === 'REJECT') {
      need(p.remarks, 'Give a reason for rejecting.');
      update('requests', r.id, { status: 'REJECTED', approvedQty: 0, decidedBy: U.userId, decidedByName: U.name, decidedAt: iso(), finalApprovalStatus: 'REJECTED', finalApprovedBy: U.userId, finalApprovedByName: U.name, finalApprovedAt: iso(), aprVer: 2, aprStage: '' });
      history('requests', r.id, 'Rejected by HO TRCE Head ' + U.name + mgrNote, p.remarks, U);
      aprLog(r, 'FINAL_REJECT', 'PENDING_HEAD_APPROVAL', 'REJECTED', { rec: recQ, apr: 0, remarks: p.remarks }, U);
      var c = S.call(r.callNo); if (c && c.status === 'Spare Requested' && !st.requests.some(function (x) { return x.callNo === r.callNo && x.id !== r.id && ['REJECTED', 'CANCELLED', 'CLOSED'].indexOf(x.status) < 0; })) update('calls', c.id, { status: 'Open' });
      notify({ event: 'REQUEST_REJECTED', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, userIds: [r.raisedBy].concat(hoTrce), ref: r.id, subject: '[SIMS] Spare request ' + r.id + ' rejected by the HO TRCE Head', body: r.qty + ' × ' + S.spareName(r.spare) + ' for call ' + r.callNo + ': ' + p.remarks });
      return { status: 'REJECTED' };
    }
    var partial = p.decision === 'PARTIAL';
    var q = partial ? checkQty(p.qty, 'Approved quantity') : r.qty;
    if (partial) need(q < r.qty, 'Partial approval must be less than the requested ' + r.qty + '. Use Approve for the full quantity.');
    var alloc = pickAllocation(src, r.spare, q);   // never more than is available – no negative stock
    var av = S.available(src, r.spare);
    need(alloc, S.hoName(src) + ' has only ' + av.total + ' available (New ' + av.NEW + ', Repaired ' + av.REPAIRED + '). ' + (av.total > 0 ? 'Approve partially for up to ' + av.total + ', or receive stock first.' : 'Receive stock (GRN) first.'));
    alloc.forEach(function (a) {
      move(src, r.spare, B(a.ledger, 'AVL'), -a.qty);
      move(src, r.spare, B(a.ledger, 'RSV'), a.qty);
      txn({ type: 'RESERVE', spare: r.spare, qty: a.qty, from: bucketPlace(src, a.ledger, 'AVL'), to: bucketPlace(src, a.ledger, 'RSV'), ref: r.id + ' / ' + S.locName(r.branch), approval: (partial ? 'Partially approved' : 'Approved') + ' by HO TRCE Head ' + U.name }, U);
    });
    // partial: the balance stays an open item of the same Spare Request ID, waiting for the Head (procurement), unless the Head closes it
    var bal = partial ? r.qty - q : 0, keepBal = partial && p.balance !== 'DROP', balId = '';
    if (keepBal) {
      balId = nextId('REQ');
      insert('requests', Object.assign({}, r, { id: balId, grp: S.reqGroupId(r), clientKey: '', ts: iso(), qty: bal, approvedQty: 0, alloc: [], balanceOf: r.id, aprStage: 'HEAD', aprVer: 2, aprLog: [], history: [], rec: r.rec || null, recs: r.recs || [], hoLoc: req,
        finalApprovalStatus: '', finalApprovedBy: '', decidedBy: '', decidedAt: '', aprToken: false, splitTo: [], attachment: '', attachmentName: '' }));
      history('requests', balId, 'Balance ' + bal + ' of ' + r.qty + ' kept pending with the HO TRCE Head after partial approval of ' + r.id + ' (' + q + ') – procurement', p.remarks, U);
      aprLog({ id: balId }, 'BALANCE_PENDING', 'PENDING_HEAD_APPROVAL', 'PENDING_HEAD_APPROVAL', { rec: recQ, apr: 0, remarks: 'Outstanding ' + bal + ' of ' + r.id }, U);
    }
    // approved → the Spare Dispatcher's queue; the final approval gives the dispatch token the server checks at dispatch
    guard('give', 'APR:' + r.id);
    var moved = src !== req ? { reroutes: (r.reroutes || []).concat([{ from: req, to: src, by: U.userId, ts: iso(), atApproval: true }]) } : {};
    var fas = partial ? 'PARTIALLY_APPROVED' : 'APPROVED';
    update('requests', r.id, Object.assign(moved, keepBal ? { origQty: r.qty, qty: q, balanceItem: balId } : {}, { status: 'PENDING_DISPATCH', approvalType: partial ? 'PARTIAL' : 'FULL', approvedQty: q, hoLoc: src, alloc: alloc.map(function (a) { return { ledger: a.ledger, qty: a.qty, loc: src }; }),
      decidedBy: U.userId, decidedByName: U.name, decidedAt: iso(), approvalRemarks: p.remarks || '', dispatchQueue: 'SPARE_DISPATCHER', dispatchLoc: src, aprToken: true, aprStage: '',
      finalApprovalStatus: fas, finalApprovedBy: U.userId, finalApprovedByName: U.name, finalApprovedAt: iso(), aprVer: 2 }));
    history('requests', r.id, (partial ? 'Partially approved (' + q + ' of ' + r.qty + ')' : 'Approved') + ' by HO TRCE Head ' + U.name + mgrNote + ' · dispatch from ' + S.hoName(src) + (src !== req ? ' (requested ' + S.hoName(req) + ')' : '') + ' · sent to the Spare Dispatcher of ' + S.hoSite(src).city + (keepBal ? ' · balance ' + bal + ' kept pending as ' + balId : partial ? ' · balance ' + bal + ' closed' : ''), p.remarks, U);
    aprLog(r, partial ? 'FINAL_PARTIAL_APPROVE' : 'FINAL_APPROVE', 'PENDING_HEAD_APPROVAL', 'PENDING_DISPATCH', { rec: recQ, apr: q, remarks: (p.remarks || '') + (keepBal ? ' · balance ' + bal + ' pending (' + balId + ')' : partial ? ' · balance ' + bal + ' closed' : '') }, U);
    notify({ event: 'REQUEST_APPROVED', bell: 'action', roles: ['SPARE_DISPATCHER'], hoLoc: src, ref: r.id, severity: r.priority === 'P1' ? 'crit' : 'info',
      subject: '[SIMS] ' + r.priority + ' approved spare request ' + r.id + ' to dispatch from ' + S.hoName(src) + ' – ' + S.locName(r.branch),
      body: q + ' × ' + S.spareName(r.spare) + ' (' + alloc.map(function (a) { return a.qty + ' ' + S.LEDGER[a.ledger]; }).join(' + ') + ') reserved at ' + S.hoName(src) + ' for call ' + r.callNo + ' (' + r.customer + '). Final approval by HO TRCE Head ' + U.name + '.' });
    notify({ event: 'FINAL_APPROVAL', roles: ['HO_TRCE'], hoLoc: src, userIds: hoTrce, ref: r.id, subject: '[SIMS] ' + r.id + ' ' + (partial ? 'partially approved (' + q + ' of ' + r.qty + ')' : 'approved') + ' by the HO TRCE Head – pending dispatch at ' + S.hoName(src), body: q + ' × ' + S.spareName(r.spare) + ' for ' + S.locName(r.branch) + ', call ' + r.callNo + '.' + mgrNote });
    notify({ event: 'REQUEST_APPROVED', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, userIds: [r.raisedBy], ref: r.id, subject: '[SIMS] Spare request ' + r.id + ' ' + (partial ? 'partially approved' : 'approved'), body: q + ' × ' + S.spareName(r.spare) + ' approved by the HO TRCE Head. The Spare Dispatcher of ' + S.hoSite(src).city + ' ships it next.' + (keepBal ? ' The balance ' + bal + ' stays pending (' + balId + ').' : '') });
    if (keepBal) procurementAlert([find('requests', balId)], req, U);
    return { status: 'PENDING_DISPATCH', approvalType: partial ? 'PARTIAL' : 'FULL', balance: balId };
  });

  // HO TRCE of the selected location (or HO Admin) passes a request it cannot serve to another HO TRCE location
  action('rerouteRequest', ['HO_TRCE', 'HO_ADMIN'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    need(r.status === 'PENDING_HO', r.id + ' can be sent to another HO location only while it waits for HO approval.');
    var from = S.reqHoLoc(r), to = S.normLoc(p.hoLoc), stg0 = S.aprStage(r);
    ownHo(U, from, r.id);
    // 1.4.0: only who handles the approval may pass it on – HO Admin, the HO TRCE Head, or the HO TRCE Manager while it waits for the recommendation
    if (U.role === 'HO_TRCE') need(S.isFinalApprover(U) || (S.isRecommender(U, from) && stg0 === 'MANAGER'), 'Only the HO TRCE Head' + (S.needsRecommendation(from) ? ' or the HO TRCE Manager of ' + S.hoName(from) : '') + ' can send this request to another HO location.');
    need(S.isHO(to) && to !== from, 'Choose another HO TRCE location.');
    need(str(p.remarks), 'Give a reason (e.g. no stock at ' + S.hoSite(from).city + ').');
    var stg = S.firstStage(to);   // the routing of the new HO location: Mumbai → HO TRCE Manager first; Pune / Ahmedabad → HO TRCE Head
    update('requests', r.id, { hoLoc: to, aprStage: stg, rec: null, clarifyBack: '', reroutes: (r.reroutes || []).concat([{ from: from, to: to, by: U.userId, ts: iso() }]) });
    history('requests', r.id, 'Sent from ' + S.hoName(from) + ' to ' + S.hoName(to) + ' for approval · ' + S.APR_STAGE[stg].label, p.remarks, U);
    aprLog(r, 'REROUTE', S.APR_STAGE[stg0].code, S.APR_STAGE[stg].code, { remarks: S.locCode(from) + ' → ' + S.locCode(to) + ': ' + p.remarks }, U);
    notify({ event: 'REQUEST_ESCALATED', bell: 'action', userIds: (stg === 'MANAGER' ? S.recommenders(to) : S.finalApprovers()).map(function (u) { return u.userId; }), ref: r.id, severity: r.priority === 'P1' ? 'crit' : 'warn', subject: '[SIMS] ' + r.priority + ' spare request ' + r.id + ' passed to ' + S.hoName(to) + ' – ' + S.locName(r.branch), body: r.qty + ' × ' + S.spareName(r.spare) + ' for call ' + r.callNo + '. From ' + S.hoName(from) + ': ' + p.remarks });
    notify({ event: 'REQUEST_REROUTED', roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, ref: r.id, subject: '[SIMS] Spare request ' + r.id + ' passed to ' + S.hoName(to), body: p.remarks });
    return { hoLoc: to };
  });

  action('cancelRequest', ['BRANCH_TEAM', 'BRANCH_TRCE', 'HO_TRCE', 'ENGINEER', 'HELPDESK', 'HO_ADMIN'], function (p, U) {
    var r = find('requests', p.id); need(r, 'Request not found.');
    if (U.role === 'ENGINEER' || S.raisesForAnyBranch(U)) need(r.raisedBy === U.userId, 'You can cancel only requests you raised.');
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
    need(S.awaitingDispatch(r), r.id + ' is not approved by the HO TRCE Head for dispatch (status: ' + S.REQ_STATUS[S.reqStatusKey(r)].label + ').');
    // 1.4.0: only the HO TRCE Head's final approval authorises a dispatch – a manager recommendation never does (items approved before 1.4.0 keep their approval)
    if (r.aprVer >= 2) need(['APPROVED', 'PARTIALLY_APPROVED'].indexOf(r.finalApprovalStatus) >= 0 && !!r.finalApprovedBy, r.id + ' has no final approval of the HO TRCE Head – dispatch refused.');
    // finalApprovedBy must be the user who held the HO TRCE Head authority when approving (users.json trceHead) – checked against the audit trail, by user ID
    if (r.aprVer >= 2) need(S.aprLogOf(r).some(function (e) { return /^FINAL_(PARTIAL_)?APPROVE$/.test(e.actionType) && e.employeeId === r.finalApprovedBy && e.role === 'HO TRCE Head'; }),
      r.id + ': the final approval (' + r.finalApprovedBy + ') is not by the HO TRCE Head – dispatch refused.');
    need((r.alloc || []).reduce(function (a, x) { return a + x.qty; }, 0) > 0, r.id + ' has no approved and reserved quantity – dispatch refused.');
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
    if (q < approved) {   // short dispatch: the rest goes back to HO available stock – or (keepRest) stays reserved as a new item pending dispatch
      need(str(p.remarks), 'Explain why fewer than the approved ' + approved + ' are dispatched.');
      var left = approved - q, keep = [], rest = [], keepRest = p.keepRest === true || p.keepRest === 'Yes';
      r.alloc.slice().reverse().forEach(function (a) {
        var back = Math.min(left, a.qty); left -= back;
        if (back && keepRest) rest.unshift({ ledger: a.ledger, qty: back, loc: a.loc });
        else if (back) { move(src, r.spare, B(a.ledger, 'RSV'), -back); move(src, r.spare, B(a.ledger, 'AVL'), back);
          txn({ type: 'RELEASE', spare: r.spare, qty: back, from: bucketPlace(src, a.ledger, 'RSV'), to: bucketPlace(src, a.ledger, 'AVL'), ref: r.id + ' / short dispatch', remarks: p.remarks }, U); }
        if (a.qty - back) keep.unshift({ ledger: a.ledger, qty: a.qty - back, loc: a.loc });
      });
      if (keepRest) {
        // partial dispatch (Enhancement 6): the remaining approved quantity becomes a new item of the same Spare Request ID,
        // still reserved at the same HO location and waiting for the Spare Dispatcher (it carries its own dispatch token)
        var nid = nextId('REQ'), g = S.reqGroupId(r), split = Object.assign({}, r, { id: nid, grp: g, splitFrom: r.id, clientKey: '', ts: iso(), qty: approved - q, approvedQty: approved - q, alloc: rest, aprToken: true, history: [] });
        insert('requests', split);
        guard('give', 'APR:' + nid);
        history('requests', nid, 'Remaining ' + (approved - q) + ' of the approved ' + approved + ' kept pending dispatch at ' + S.hoName(src) + ' (split from ' + r.id + ' at partial dispatch)', p.remarks, U);
        r = update('requests', r.id, { grp: g, alloc: keep, approvedQty: q, qty: q, splitTo: (r.splitTo || []).concat([nid]) });
        history('requests', r.id, 'Partial dispatch ' + q + ' of ' + approved + ' approved · remaining ' + (approved - q) + ' stays reserved as item ' + nid, p.remarks, U);
      } else {
        r = update('requests', r.id, { alloc: keep, approvedQty: q });
        history('requests', r.id, 'Dispatch quantity ' + q + ' of ' + approved + ' approved · ' + (approved - q) + ' released to ' + S.hoName(src) + ' stock', p.remarks, U);
      }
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
    notify({ event: 'DISPATCHED', bell: 'action', bellRoles: ['BRANCH_TEAM'], roles: ['BRANCH_TEAM', 'BRANCH_TRCE'], branch: r.branch, ref: r.id, subject: '[SIMS] ' + r.id + ' dispatched – tracking ' + d.tracking, body: q + ' × ' + S.spareName(r.spare) + ' · courier ' + courier + ', docket ' + p.docketNo + '. Branch Team: confirm receipt in SIMS when it arrives.' });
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
    if (short) notify({ event: 'SHORT_RECEIPT', bell: 'action', bellRoles: ['HO_ADMIN'], roles: ['HO_ADMIN', 'HO_TRCE'], ref: d.id, severity: 'crit', subject: '[SIMS] Short receipt on ' + d.id + ' at ' + S.locName(d.to), body: short + ' unit(s) missing. Write-off awaits HO Admin approval.' });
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
    var c = S.call(p.ticketNo); need(c, 'Ticket / service call not found.');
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
    // 1.3.6: the day the repair work was finished (default today) – the TRCE KPIs compare it with the day it was entered
    var benchDay = localDay(f.assignedAt && atHO ? f.assignedAt : f.awaitingSince) || '';
    var doneDate = dateOk(str(p.doneDate) || S.todayStr(), 'repair completed date', benchDay && benchDay <= S.todayStr() ? benchDay : '', 'the day the unit reached the bench');
    var common = { repairRemarks: p.remarks || '', repairFindings: str(p.findings), componentsReplaced: p.components || '', repairCost: Number(p.cost) || 0, repairedBy: U.userId, repairedByName: U.name, repairLoc: loc, repairCompletedAt: iso(), repairDoneDate: doneDate };
    var res = {};
    // components used on this repair (Components Inventory) are taken from the engineer's own stock in the same transaction
    if (p.parts && p.parts.length && S.consumeForRepair) res.consumption = S.consumeForRepair(f, p.parts, U, { token: p.token, remarks: p.partsRemarks || p.remarks, outcome: p.outcome, usedDate: doneDate });
    var dfrU = f.kind === 'DFR';
    if (dfrU && (p.outcome === 'REPAIRED' || p.outcome === 'RETURN_UNREPAIRED')) return dfrOutcome(f, p, U, loc, fromPlace, ref, common, res);
    if (p.outcome === 'RETURN_UNREPAIRED') throw SimsError('“Return unrepaired to the engineer” is only for spares an engineer sent directly for repair.');
    if (p.outcome === 'BACK_TO_HO') {
      // 1.3.1: HO TRCE engineer could not repair it (components may have been used) → back to HO TRCE as faulty,
      // tagged "Not Repairable from my End"; it waits in "to hand over to a TRCE engineer" for HO TRCE to re-assign
      need(atHO, '“Not repairable from my end” is for TRCE engineers at an HO TRCE.');
      need(str(p.findings) || str(p.remarks), 'Give the findings – what was tried and why it could not be repaired.');
      var attempt = { by: U.userId, name: U.name, startedAt: f.repairStartedAt || '', at: iso(), doneDate: doneDate, findings: str(p.findings), remarks: str(p.remarks), components: p.components || '', consumed: res.consumption ? res.consumption.qty : 0 };
      update('faulty', f.id, { status: 'AWAITING_REPAIR', assignedTo: '', assignedToName: '', assignedAt: '', technician: '', technicianName: '', repairStartedAt: '', awaitingComponents: false,
        notRepairableTag: 'Not Repairable from my End', notRepairableBy: U.userId, notRepairableByName: U.name, notRepairableAt: iso(), repairAttempts: (f.repairAttempts || []).concat([attempt]), backToHoCount: (f.backToHoCount || 0) + 1, awaitingSince: iso(), repairLevel: 0 });
      history('faulty', f.id, 'Not Repairable from my End – sent back to ' + S.hoName(loc) + ' by TRCE engineer ' + U.name + (res.consumption ? ' (' + res.consumption.qty + ' component unit(s) used)' : '') + ' · waiting for HO TRCE to hand it to a TRCE engineer', [p.findings, p.remarks].filter(Boolean).join(' · '), U);
      txn({ type: 'REPAIR_BACK_TO_HO', spare: f.spare, qty: 1, from: { loc: loc, ledger: 'FAULTY', status: 'With TRCE engineer ' + U.name }, to: { loc: loc, ledger: 'FAULTY', status: 'With HO TRCE – to hand over (Not Repairable from my End)' }, ref: ref, remarks: [p.findings, p.remarks].filter(Boolean).join(' · ') }, U);
      notify({ event: 'REPAIR_BACK_TO_HO', roles: ['HO_TRCE'], hoLoc: loc, ref: f.id, severity: 'warn', subject: '[SIMS] Not repairable from my end: ' + S.spareName(f.spare) + ' (S/N ' + f.oldSerial + ') back from ' + U.name, body: (p.findings || p.remarks) + ' · Hand it to another TRCE engineer, or to the same one when components are available.' });
      if (dfrU) { var dd = find('repairReturns', f.dfrId); if (dd) dfrHist(dd, 'Not Repairable from my End · ' + f.id + ' back to ' + S.hoName(loc) + ' by ' + U.name, p.findings || p.remarks, U); }
      res.backToHo = true;
      return res;
    }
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
      notify({ event: 'SCRAP_APPROVAL', roles: ['HO_ADMIN'], hoLoc: S.isHO(loc) ? loc : '', ref: sid, severity: 'warn', subject: '[SIMS] Scrap approval needed: ' + S.spareName(f.spare) + ' S/N ' + f.oldSerial, body: 'Book value ₹' + (s ? s.unitPrice : 0) + '. Reason: ' + p.remarks + (dfrU ? ' · Unit sent directly by engineer ' + f.engineerName + ' for repair (' + f.dfrId + ') – no replacement obligation is created.' : '') });
      if (dfrU) dfrTell(f, 'DFR_BER', '[SIMS] Your ' + S.spareName(f.spare) + ' (S/N ' + f.oldSerial + ') is beyond economical repair', 'Recommended for scrap by ' + U.name + ' (' + sid + '): ' + p.remarks + '. HO Admin decides.');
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
    notify({ event: 'REPAIRED_HANDOVER', bell: 'info', roles: loc === HO ? ['HO_TRCE'] : ['BRANCH_TEAM'], branch: loc === HO ? '' : loc, ref: s.code, subject: '[SIMS] ' + q + ' repaired ' + s.desc + ' handed over by ' + U.name, body: 'Now in ' + S.locName(loc) + ' repaired stock, available to ' + (loc === HO ? 'dispatch.' : 'issue.') });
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
     Enhancement 5 (1.3.0) – Direct Faulty Repair & Return to Engineer
     Engineer sends a faulty spare straight to Branch TRCE / HO TRCE → TRCE receives → repairs the SAME unit →
     returns it to the same engineer → engineer confirms → closed. Independent of the spare replacement workflow:
     no spare request, no faulty-return task, no exchange obligation is ever created for it.
     Each unit is a faulty record (kind 'DFR') on the normal repair bench; repaired units wait in REP_ENG
     (never available for issue) until they are dispatched back.
     ===================================================================== */
  S.DFR_TYPE = 'DIRECT_FAULTY_REPAIR_RETURN';
  S.DFR_LABEL = 'Direct Faulty Repair & Return';
  S.DFR_STATUS = {
    IN_TRANSIT: { label: 'Faulty Spare In Transit', tone: 'info' },
    REJECTED: { label: 'Receipt rejected by TRCE', tone: 'crit' },
    REPAIR_PENDING: { label: 'Repair Pending', tone: 'warn' },
    REPAIR_IN_PROGRESS: { label: 'Repair in Progress', tone: 'info' },
    AWAITING_COMPONENTS: { label: 'Awaiting Components', tone: 'warn' },
    READY_RETURN: { label: 'Repaired Spare Ready for Return', tone: 'ok' },
    UNREPAIRED_READY: { label: 'Repair Unsuccessful · return pending', tone: 'crit' },
    BER: { label: 'Beyond Economical Repair', tone: 'crit' },
    RETURN_TRANSIT: { label: 'Repaired Spare In Transit', tone: 'info' },
    RETURN_DISCREPANCY: { label: 'Return Receipt Discrepancy', tone: 'crit' },
    NOT_RECEIVED: { label: 'Receipt Discrepancy (not received at TRCE)', tone: 'crit' },
    CLOSED: { label: 'Closed', tone: 'mute' }
  };
  S.DFR_RECEIPT = { RECEIVED: 'Received in full', SHORT: 'Short receipt', DAMAGED: 'Damaged receipt', DISCREPANCY: 'Discrepancy' };
  S.DFR_MODES = { COURIER: 'Courier / transporter', HAND: 'Hand delivery (by hand)' };
  var DFR_MAX_UNITS = 50;
  function dfrAll() { return st.repairReturns = st.repairReturns || []; }
  S.dfrAll = dfrAll;
  S.dfrUnitsOf = function (d) { return st.faulty.filter(function (f) { return f.dfrId === d.id; }); };
  // stage of one unit (one faulty record of a DFR)
  S.dfrUnitState = function (f) {
    if (!f) return 'NOT_RECEIVED';
    if (f.dfrState === 'RECEIVED') return 'CLOSED';
    if (f.dfrState === 'TRANSIT') return 'RETURN_TRANSIT';
    if (f.dfrState === 'SHORT' || f.dfrState === 'DISCREPANCY') return 'RETURN_DISCREPANCY';
    if (f.status === 'SCRAPPED' || f.status === 'SCRAP_RECOMMENDED') return 'BER';
    if (f.status === 'REPAIRED') return 'READY_RETURN';
    if (f.status === 'NOT_REPAIRED') return 'UNREPAIRED_READY';
    if (f.awaitingComponents && (f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS')) return 'AWAITING_COMPONENTS';
    if (f.status === 'REPAIR_IN_PROGRESS') return 'REPAIR_IN_PROGRESS';
    return 'REPAIR_PENDING';   // awaiting repair, or sent on by Branch TRCE to HO
  };
  var DFR_FINAL = ['CLOSED', 'RETURN_DISCREPANCY', 'NOT_RECEIVED'];
  var DFR_ORDER = ['REPAIR_PENDING', 'AWAITING_COMPONENTS', 'REPAIR_IN_PROGRESS', 'UNREPAIRED_READY', 'READY_RETURN', 'RETURN_TRANSIT'];
  // overall status: the least advanced open unit; exceptions (discrepancy, BER) once nothing else is open
  S.dfrStatus = function (d) {
    var k = function (key) { return { key: key, label: S.DFR_STATUS[key].label, tone: S.DFR_STATUS[key].tone }; };
    if (!d) return k('CLOSED');
    if (d.state === 'IN_TRANSIT') return k('IN_TRANSIT');
    if (d.state === 'REJECTED') return k('REJECTED');
    var units = S.dfrUnitsOf(d), states = units.map(S.dfrUnitState);
    for (var i = 0; i < DFR_ORDER.length; i++) if (states.indexOf(DFR_ORDER[i]) >= 0) return k(DFR_ORDER[i]);
    if (states.indexOf('BER') >= 0 && units.some(function (f) { return f.status === 'SCRAP_RECOMMENDED'; })) return k('BER');
    if (states.indexOf('RETURN_DISCREPANCY') >= 0) return k('RETURN_DISCREPANCY');
    if (d.shortQty) return k('NOT_RECEIVED');
    if (states.length && states.every(function (x) { return x === 'BER'; })) return k('BER');
    return k('CLOSED');
  };
  S.dfrCounts = function (d) {
    var c = {}; Object.keys(S.DFR_STATUS).forEach(function (x) { c[x] = 0; });
    if (d.state === 'IN_TRANSIT') { c.IN_TRANSIT = d.qty; return c; }
    if (d.state === 'REJECTED') { c.REJECTED = d.qty; return c; }
    S.dfrUnitsOf(d).forEach(function (f) { c[S.dfrUnitState(f)]++; });
    c.NOT_RECEIVED = d.shortQty || 0;
    return c;
  };
  S.dfrDestOptions = function (U, branch) {
    U = U || S.session.user; var o = [], b = branch || (U && U.branch);
    if (b && S.branchHasTrce(b)) o.push({ value: 'BRANCH', label: 'Branch TRCE – ' + S.locName(b) });
    return o.concat(S.HO_SITES.map(function (x) { return { value: x.code, label: 'HO TRCE – ' + x.city + ' (' + x.id + ')' }; }));
  };
  S.dfrLocName = function (d) { return d.dest === 'BRANCH' ? 'Branch TRCE – ' + S.locName(d.destLoc) : S.hoName(d.destLoc); };
  // the engineer is told at each step (by user id when they have a SIMS login)
  function dfrTell(fOrD, event, subject, body) {
    var d = fOrD.dfrId ? find('repairReturns', fOrD.dfrId) : fOrD; if (!d) return;
    var eu = S.userForEmp(d.engineer);
    notify({ event: event, userIds: eu ? [eu.userId] : [], roles: eu ? [] : ['BRANCH_TEAM'], branch: eu ? '' : d.branch, ref: d.id, subject: subject, body: body });
  }
  function dfrHist(d, act, remarks, U) { history('repairReturns', d.id, act, remarks, U); }
  function dfrMaybeClose(id, U) {
    var d = find('repairReturns', id); if (!d || d.state === 'CLOSED') return;
    var units = S.dfrUnitsOf(d);
    var done = units.every(function (f) { var x = S.dfrUnitState(f); return x === 'CLOSED' || x === 'RETURN_DISCREPANCY' || f.status === 'SCRAPPED'; });
    if (!done) return;
    update('repairReturns', d.id, { state: 'CLOSED', closedAt: iso() });
    dfrHist(d, 'Closed · ' + S.dfrStatus(find('repairReturns', d.id)).label + ' · no faulty return or replacement pending', '', U);
  }
  S.dfrMaybeClose = dfrMaybeClose;
  function dfrRef(d, extra) { return d.id + (extra ? ' / ' + extra : ''); }

  // 1. Engineer sends the faulty spare(s) (Spare Management → Send Faulty Spare for Repair). Branch Team may send on behalf of an engineer.
  // 1.3.1: several spares against one Ticket No / UID / Case ID in one shipment → one Repair Request ID (RR-…) with one
  // repair item (DFR-…) per spare; each item is received, repaired, returned and confirmed on its own.
  S.DFR_MAX_ITEMS = 25;
  S.dfrGroupId = function (d) { return (d && (d.grp || d.id)) || ''; };
  S.dfrGrpItems = function (g) { return dfrAll().filter(function (d) { return (d.grp || d.id) === g; }).sort(function (a, b) { return (a.line || 0) - (b.line || 0); }); };
  action('sendForRepair', ['ENGINEER', 'BRANCH_TEAM', 'HO_ADMIN'], function (p, U) {   // 1.4.4: HO Admin for any branch
    var adm = U.role === 'HO_ADMIN', branch = adm ? str(p.branch) : U.branch;
    need(S.branch(branch), adm ? 'Select the branch of the engineer.' : 'Your user has no branch – ask HO Admin.');
    var eng = U.role === 'ENGINEER' ? (S.employee(U.empId) || { empId: U.empId, name: U.name, branch: U.branch }) : S.employee(p.engineer);
    need(eng && eng.empId, 'Select the engineer who sends the faulty spare.');
    if (U.role !== 'ENGINEER') need(!eng.branch || eng.branch === branch, eng.name + ' is not an engineer of ' + S.locName(branch) + '.');
    var raw = Array.isArray(p.items) ? p.items : [{ spare: p.spare, qty: p.qty, serials: p.serials, serialNA: p.serialNA, faultDesc: p.faultDesc, condition: p.condition }];
    raw = raw.filter(function (x) { return x && (str(x.spare) || str(x.serials) || str(x.faultDesc)); });
    need(raw.length, 'Add at least one faulty spare.');
    need(raw.length <= S.DFR_MAX_ITEMS, 'At most ' + S.DFR_MAX_ITEMS + ' spares in one shipment.');
    var tm = function (x) { return x.charAt(0).toUpperCase() + x.slice(1); };
    var allSerials = [], items = raw.map(function (x, i) {
      var tag = raw.length > 1 ? 'Spare ' + (i + 1) + ': ' : '';
      var s = S.spare(str(x.spare)); need(s, tm(tag + 'select the faulty spare from the Spare Master.')); need(s.active !== false, tag + s.desc + ' is inactive in the Spare Master.');
      var q = int(x.qty); need(q >= 1, tm(tag + 'quantity must be a whole number of 1 or more.'));
      need(q <= DFR_MAX_UNITS, tm(tag + 'send at most ' + DFR_MAX_UNITS + ' units of one spare.'));
      var serials = S.serialList(x.serials), na = x.serialNA === true || x.serialNA === 'Yes';
      if (!na) {
        need(serials.length, tm(tag + 'enter the serial number of each faulty unit (comma separated), or choose “Serial number not available”.'));
        need(serials.length === q, tag + serials.length + ' serial number(s) for ' + q + ' unit(s) – enter one serial per unit.');
      } else need(!serials.length || serials.length === q, tag + serials.length + ' serial number(s) for ' + q + ' unit(s) – enter one serial per unit, or none.');
      serials.forEach(function (sn) { need(allSerials.indexOf(s.code + '|' + sn) < 0, 'Serial ' + sn + ' is entered twice.'); allSerials.push(s.code + '|' + sn); });
      var open = st.faulty.filter(function (f) { return f.spare === s.code && serials.indexOf(f.oldSerial) >= 0 && ['AWAITING_REPAIR', 'REPAIR_IN_PROGRESS', 'IN_TRANSIT_HO', 'RETURN_SUBMITTED'].indexOf(f.status) >= 0; });
      need(!open.length, tag + 'S/N ' + (open[0] || {}).oldSerial + ' of ' + s.desc + ' is already in repair (' + (open[0] || {}).id + ').');
      var inTr = dfrAll().filter(function (d) { return d.state === 'IN_TRANSIT' && d.spare === s.code && d.units.some(function (u) { return u.serial && serials.indexOf(u.serial) >= 0; }); });
      need(!inTr.length, tag + 'S/N already sent for repair in ' + (inTr[0] || {}).id + ' (in transit).');
      var fd = str(x.faultDesc) || str(p.faultDesc); need(fd, tm(tag + 'describe the fault.'));
      return { s: s, q: q, serials: serials, faultDesc: fd, condition: S.FAULT_CONDITIONS.indexOf(x.condition) >= 0 ? x.condition : (S.FAULT_CONDITIONS.indexOf(p.condition) >= 0 ? p.condition : '') };
    });
    var callNo = str(p.callNo);
    if (callNo) { var c = S.call(callNo); if (c) need(!c.branch || c.branch === branch, 'Ticket ' + callNo + ' belongs to ' + S.locName(c.branch) + '.'); }
    var dest = p.sendTo === 'BRANCH' ? 'BRANCH' : S.normLoc(p.sendTo);
    if (dest === 'BRANCH') need(S.branchHasTrce(branch), S.locName(branch) + ' has no Branch TRCE – send it to an HO TRCE location.');
    else need(S.isHO(dest), 'Select where it goes: Branch TRCE, or HO TRCE – Mumbai / Pune / Ahmedabad.');
    var destLoc = dest === 'BRANCH' ? branch : dest;
    var mode = p.mode === 'HAND' ? 'HAND' : 'COURIER', courier = '';
    if (mode === 'COURIER') { courier = courierOf(p); need(str(p.docketNo), 'Enter the docket / AWB / LR number.'); }
    var dd = dateOk(p.dispatchDate, 'dispatch date');
    var key = str(p.clientKey);
    if (key) { need(!dfrAll().some(function (d) { return d.clientKey === key; }), 'Already submitted.'); guard('once', 'SUB:' + key); }
    var grp = nextId('RR'), eu = S.userForEmp(eng.empId), ids = [];
    var who = U.role === 'ENGINEER' ? 'engineer ' + U.name : (U.role === 'HO_ADMIN' ? 'HO Admin ' : 'Branch Team ') + U.name + ' for engineer ' + eng.name;
    items.forEach(function (it, i) {
      var s = it.s, q = it.q, serials = it.serials, id = nextId('DFR'); ids.push(id);
      var units = []; for (var k = 0; k < q; k++) units.push({ n: k + 1, serial: serials[k] || '' });
      insert('repairReturns', { id: id, grp: grp, line: i + 1, lineCount: items.length, ts: iso(), type: S.DFR_TYPE, faultyReturnRequired: false, exchangeRequired: false, originalFaultyAlreadyReceived: false,
        branch: branch, engineer: eng.empId, engineerName: eng.name, engineerUser: eu ? eu.userId : '', callNo: callNo, customer: str(p.customer),
        spare: s.code, qty: q, units: units, faultDesc: it.faultDesc, condition: it.condition,
        dest: dest, destLoc: destLoc, mode: mode, courier: courier, docketNo: str(p.docketNo), handoverTo: str(p.handoverTo), dispatchDate: dd, remarks: str(p.remarks),
        state: 'IN_TRANSIT', returns: [], shortQty: 0, clientKey: key, raisedBy: U.userId, raisedByName: U.name, raisedByRole: U.role, history: [] });
      var d = find('repairReturns', id);
      dfrHist(d, 'Faulty spare dispatch initiated by ' + who + (items.length > 1 ? ' · item ' + (i + 1) + ' of ' + items.length + ' of ' + grp : '') + ' · to ' + S.dfrLocName(d) + ' · ' + (mode === 'HAND' ? 'by hand' : courier + ' docket ' + str(p.docketNo)) + ' · ' + q + ' unit(s)' + (serials.length ? ' · S/N ' + serials.join(', ') : ''), it.faultDesc, U);
      txn({ type: 'DFR_SEND', spare: s.code, qty: q, from: { loc: 'ENGR', ledger: 'FAULTY', status: 'With engineer ' + eng.name }, to: { loc: destLoc, ledger: 'FAULTY', status: 'In transit · sent by engineer for repair' }, ref: dfrRef(d, grp + ' / ' + (serials.length ? 'S/N ' + serials.join(', ') : 'S/N not recorded')), approval: 'Not required', remarks: it.faultDesc }, U);
    });
    var list = items.map(function (it) { return it.q + ' × ' + S.spareName(it.s.code) + (it.serials.length ? ' (S/N ' + it.serials.join(', ') + ')' : ''); }).join('; ');
    notify({ event: 'DFR_SENT', roles: dest === 'BRANCH' ? ['BRANCH_TRCE'] : ['HO_TRCE'], branch: dest === 'BRANCH' ? branch : '', hoLoc: dest === 'BRANCH' ? '' : dest, ref: grp,
      subject: '[SIMS] Faulty spare' + (items.length > 1 ? 's (' + items.length + ')' : ' ' + S.spareName(items[0].s.code)) + ' sent directly for repair by ' + eng.name + ' (' + S.locName(branch) + ') – receive ' + (items.length > 1 ? 'them' : 'it'),
      body: list + ' · ' + (mode === 'HAND' ? 'by hand' : courier + ' ' + str(p.docketNo)) + (callNo ? ' · ticket ' + callNo : '') + '. Repair the same units and return them to the engineer – no exchange.' });
    return { id: ids[0], grp: grp, ids: ids };
  });

  function dfrTrceActor(U, loc, what) {
    if (S.isHO(loc)) { need(U.role === 'HO_TRCE' || U.role === 'TRCE_ENGINEER', 'HO TRCE of ' + S.hoSite(loc).city + ' handles this.'); ownHo(U, loc, what); }
    else { need(U.role === 'BRANCH_TRCE', 'Branch TRCE of ' + S.locName(loc) + ' handles this.'); ownBranch(U, loc); }
  }
  // 2. TRCE receives (Repair Management → Faulty Spares Received from Engineers): confirm, short receipt, or reject
  action('receiveRepairSend', ['BRANCH_TRCE', 'HO_TRCE'], function (p, U) {
    var d = find('repairReturns', p.id); need(d, 'Repair request not found.');
    need(d.state === 'IN_TRANSIT', d.id + ' is not waiting for receipt (' + S.dfrStatus(d).label + ').');
    if (S.isHO(d.destLoc)) { need(U.role === 'HO_TRCE', 'HO TRCE of ' + S.hoSite(d.destLoc).city + ' receives it.'); ownHo(U, d.destLoc, d.id); }
    else { need(U.role === 'BRANCH_TRCE', 'Branch TRCE of ' + S.locName(d.destLoc) + ' receives it.'); ownBranch(U, d.destLoc); }
    guard('once', 'DFRRCV:' + d.id);   // one receipt / rejection, even from two browsers
    var dec = p.decision || 'CONFIRM';
    if (dec === 'REJECT') {
      need(str(p.remarks), 'Give the reason for rejecting the receipt.');
      update('repairReturns', d.id, { state: 'REJECTED', rejectReason: str(p.remarks), rejectedAt: iso(), rejectedBy: U.userId, rejectedByName: U.name });
      dfrHist(d, 'Receipt rejected at ' + S.dfrLocName(d) + ' by ' + U.name, p.remarks, U);
      txn({ type: 'DFR_REJECT', spare: d.spare, qty: d.qty, from: { loc: d.destLoc, ledger: 'FAULTY', status: 'In transit · sent by engineer for repair' }, to: { loc: 'ENGR', ledger: 'FAULTY', status: 'Back with engineer ' + d.engineerName + ' – receipt rejected' }, ref: dfrRef(d), remarks: p.remarks }, U);
      dfrTell(d, 'DFR_REJECTED', '[SIMS] ' + d.id + ': ' + S.dfrLocName(d) + ' rejected your faulty ' + S.spareName(d.spare), str(p.remarks));
      return { state: 'REJECTED' };
    }
    var rcvDate = dateOk(p.receivedDate, 'received date', d.dispatchDate, 'the dispatch date');
    var given = p.units || [], units = d.units.map(function (u, i) {
      var g = given.filter(function (x) { return +x.n === u.n; })[0] || given[i] || {};
      var got = g.received === undefined ? true : (g.received === true || g.received === 'Yes');
      var found = str(g.serial) || u.serial;
      return Object.assign({}, u, { rcv: got, serialFound: got ? found : '', mismatch: !!(got && u.serial && found && found !== u.serial), condition: S.FAULT_CONDITIONS.indexOf(g.condition) >= 0 ? g.condition : (d.condition || '') });
    });
    var nGot = units.filter(function (u) { return u.rcv; }).length, nShort = d.qty - nGot, mism = units.filter(function (u) { return u.mismatch; });
    need(nGot >= 1, 'Nothing received? Use “Reject receipt” with the reason instead.');
    if (dec === 'CONFIRM') need(!nShort, 'Untick nothing for a full receipt – or use “Report short receipt”.');
    if (nShort || mism.length) need(str(p.remarks), (nShort ? nShort + ' unit(s) not received' : 'Serial number mismatch (' + mism.map(function (u) { return u.serial + ' → ' + u.serialFound; }).join(', ') + ')') + ' – explain in the remarks.');
    var loc = d.destLoc, ids = [];
    units.forEach(function (u) {
      if (!u.rcv) return;
      var fid = nextId('FLT'); ids.push(fid); u.fltId = fid;
      insert('faulty', { id: fid, ts: iso(), kind: 'DFR', dfrId: d.id, transactionType: S.DFR_TYPE, faultyReturnRequired: false, exchangeRequired: false, originalFaultyAlreadyReceived: true,
        reqId: '', callNo: d.callNo, customer: d.customer, branch: d.branch, spare: d.spare, engineer: d.engineer, engineerName: d.engineerName,
        oldSerial: u.serialFound || ('Not recorded (' + d.id + ' unit ' + u.n + ')'), sentSerial: u.serial, serialMismatch: u.mismatch, condition: u.condition, faultDesc: d.faultDesc, photo: '',
        status: 'AWAITING_REPAIR', location: loc, returnTo: loc, hoLoc: S.isHO(loc) ? loc : '', returnDate: d.dispatchDate, dispatchDate: d.dispatchDate, courier: d.courier, docketNo: d.docketNo,
        receivedDate: rcvDate, branchReceivedDate: S.isHO(loc) ? '' : rcvDate, hoReceivedDate: S.isHO(loc) ? rcvDate : '', awaitingSince: iso(), firstReceivedAt: iso(),
        reminderLevel: 0, repairLevel: 0, assignedTo: '', assignedToName: '', returnedBy: d.raisedBy, returnedByName: d.raisedByName, dfrState: '', dfrDispatches: 0,
        history: [{ ts: iso(), user: U.userId, name: U.name, action: 'Received directly from engineer ' + d.engineerName + ' at ' + S.dfrLocName(d) + ' (' + d.id + ') · ' + S.DFR_LABEL + ' – repair and return the same unit, no exchange', remarks: u.mismatch ? 'Serial mismatch: sent ' + u.serial + ', found ' + u.serialFound + '. ' + str(p.remarks) : str(p.remarks) }] });
      txn({ type: 'FAULTY_RECEIPT', spare: d.spare, qty: 1, from: { loc: loc, ledger: 'FAULTY', status: 'In transit · sent by engineer for repair' }, to: { loc: loc, ledger: 'FAULTY', status: 'Awaiting Repair' }, ref: dfrRef(d, fid + ' / S/N ' + (u.serialFound || 'not recorded') + ' / recd ' + rcvDate), remarks: 'Faulty received from engineer ' + d.engineerName + (u.mismatch ? ' · S/N mismatch (sent ' + u.serial + ')' : '') }, U);
    });
    if (nShort) txn({ type: 'DFR_SHORT', spare: d.spare, qty: nShort, from: { loc: loc, ledger: 'FAULTY', status: 'In transit · sent by engineer for repair' }, to: { loc: '-', ledger: 'FAULTY', status: 'Not received at TRCE – receipt discrepancy' }, ref: dfrRef(d, units.filter(function (u) { return !u.rcv; }).map(function (u) { return 'unit ' + u.n + (u.serial ? ' S/N ' + u.serial : ''); }).join(', ')), approval: 'Discrepancy', remarks: p.remarks }, U);
    update('repairReturns', d.id, { state: 'RECEIVED', units: units, receivedDate: rcvDate, receivedAt: iso(), receivedBy: U.userId, receivedByName: U.name, receiptRemarks: str(p.remarks), receivedQty: nGot, shortQty: nShort, serialMismatch: mism.length, originalFaultyAlreadyReceived: true, receiptDiscrepancy: !!(nShort || mism.length) });
    dfrHist(d, 'Received at ' + S.dfrLocName(d) + ' on ' + rcvDate + ' · ' + nGot + ' of ' + d.qty + ' unit(s)' + (nShort ? ' · SHORT ' + nShort : '') + (mism.length ? ' · serial mismatch ' + mism.length : '') + ' · on the repair bench (' + ids.join(', ') + ')', p.remarks, U);
    dfrTell(d, 'DFR_RECEIVED', '[SIMS] ' + d.id + ': ' + S.dfrLocName(d) + ' received your faulty ' + S.spareName(d.spare), nGot + ' of ' + d.qty + ' unit(s) received on ' + rcvDate + (nShort ? ' – ' + nShort + ' NOT received: ' + str(p.remarks) : '') + '. It is repaired and returned to you – nothing else to return.');
    if (nShort || mism.length) notify({ event: 'DFR_RECEIPT_DISCREPANCY', roles: ['HO_ADMIN'], ref: d.id, severity: 'crit', subject: '[SIMS] Receipt discrepancy on ' + d.id + ' at ' + S.dfrLocName(d), body: (nShort ? nShort + ' unit(s) not received. ' : '') + (mism.length ? 'Serial mismatch: ' + mism.map(function (u) { return u.serial + ' → ' + u.serialFound; }).join(', ') + '. ' : '') + str(p.remarks) });
    if (S.isHO(loc) && p.assignTo) ids.forEach(function (fid) { assignTo(find('faulty', fid), p.assignTo, p.remarks, U); });
    return { state: 'RECEIVED', fltIds: ids, short: nShort };
  });

  // repair result of a unit sent directly by an engineer: repaired → REP_ENG (held for that engineer), or unsuccessful → returned as it is
  function dfrOutcome(f, p, U, loc, fromPlace, ref, common, res) {
    if (p.outcome === 'REPAIRED') {
      move(loc, f.spare, 'REP_ENG', 1);
      update('faulty', f.id, Object.assign({ status: 'REPAIRED', closedAt: iso(), outcome: 'REPAIRED_DFR', dfrState: 'READY', awaitingComponents: false }, common));
      history('faulty', f.id, 'Repaired at ' + S.locName(loc) + ' by ' + U.name + ' · ready to return to engineer ' + f.engineerName + ' (' + f.dfrId + ')', p.remarks, U);
      txn({ type: 'REPAIR_OK', spare: f.spare, qty: 1, from: fromPlace, to: { loc: loc, ledger: 'REPAIRED', status: S.BUCKETS.REP_ENG.label }, ref: ref + ' / ' + f.dfrId, remarks: p.components }, U);
      dfrTell(f, 'DFR_REPAIRED', '[SIMS] Your ' + S.spareName(f.spare) + ' (S/N ' + f.oldSerial + ') is repaired', 'Repaired at ' + S.locName(loc) + ' by ' + U.name + '. It is being returned to you (' + f.dfrId + ').');
    } else {
      need(str(p.remarks) || str(p.findings), 'Give the findings – why the repair was unsuccessful.');
      update('faulty', f.id, Object.assign({ status: 'NOT_REPAIRED', closedAt: iso(), outcome: 'UNREPAIRED_DFR', dfrState: 'READY', awaitingComponents: false }, common));
      history('faulty', f.id, 'Repair unsuccessful at ' + S.locName(loc) + ' · to be returned unrepaired to engineer ' + f.engineerName + ' (' + f.dfrId + ') · no replacement obligation', p.remarks || p.findings, U);
      txn({ type: 'REPAIR_FAIL', spare: f.spare, qty: 1, from: fromPlace, to: { loc: loc, ledger: 'FAULTY', status: 'Not repaired · to return to engineer' }, ref: ref + ' / ' + f.dfrId, remarks: p.remarks || p.findings }, U);
      dfrTell(f, 'DFR_UNREPAIRED', '[SIMS] Repair unsuccessful: your ' + S.spareName(f.spare) + ' (S/N ' + f.oldSerial + ')', (p.findings || p.remarks) + ' · the unit is returned to you as it is (' + f.dfrId + ').');
    }
    var d = find('repairReturns', f.dfrId);
    if (d) dfrHist(d, (p.outcome === 'REPAIRED' ? 'Repair completed' : 'Repair unsuccessful') + ' · ' + f.id + ' (S/N ' + f.oldSerial + ') by ' + U.name, p.findings || p.remarks, U);
    return res;
  }

  // Awaiting components: a repair on hold (any repair, also normal faulty units)
  action('repairHold', ['BRANCH_TRCE', 'TRCE_ENGINEER'], function (p, U) {
    var f = find('faulty', p.id); need(f, 'Faulty record not found.');
    need(f.status === 'AWAITING_REPAIR' || f.status === 'REPAIR_IN_PROGRESS', f.id + ' is not on the repair bench.');
    repairActor(f, U);
    var on = p.hold === true || p.hold === 'Yes';
    if (on) need(str(p.remarks), 'Which components are awaited?');
    update('faulty', f.id, { awaitingComponents: on, awaitingComponentsNote: on ? str(p.remarks) : '', awaitingComponentsSince: on ? iso() : '' });
    history('faulty', f.id, on ? 'Repair on hold – awaiting components' : 'Components available – repair resumed', p.remarks, U);
    if (f.kind === 'DFR') { var d = find('repairReturns', f.dfrId); if (d) dfrHist(d, (on ? 'Awaiting components' : 'Repair resumed') + ' · ' + f.id, p.remarks, U); }
    return { hold: on };
  });

  // 3. Return the repaired (or unrepaired) unit(s) to the original engineer – no faulty spare is asked for in exchange
  action('dfrReturn', ['BRANCH_TRCE', 'HO_TRCE', 'TRCE_ENGINEER'], function (p, U) {
    var d = find('repairReturns', p.id); need(d, 'Repair request not found.');
    var ids = [].concat(p.fltIds || []);
    if (!ids.length) ids = S.dfrUnitsOf(d).filter(function (f) { return f.dfrState === 'READY'; }).map(function (f) { return f.id; });
    need(ids.length, 'No repaired unit of ' + d.id + ' is ready to return.');
    var fl = ids.map(function (id) { var f = find('faulty', id); need(f && f.dfrId === d.id, id + ' is not a unit of ' + d.id + '.'); return f; });
    var loc = fl[0].location;
    fl.forEach(function (f) {
      need(f.dfrState === 'READY' && (f.status === 'REPAIRED' || f.status === 'NOT_REPAIRED'), f.id + ' is not ready to return (' + (f.dfrState === 'TRANSIT' ? 'already dispatched' : S.FLT_STATUS[f.status].label) + ').');
      need(f.location === loc, 'Units at different locations – dispatch them separately.');
      guard('once', 'DFRR:' + f.id + '#' + (f.dfrDispatches || 0));   // no duplicate dispatch of the same unit
    });
    dfrTrceActor(U, loc, d.id);
    // the recipient is always the engineer who sent it (validated on the server copy of the record as well: no other field takes a recipient)
    need(!p.returnTo || p.returnTo === d.engineer, 'A repaired spare goes back to the engineer who sent it (' + d.engineerName + ').');
    var mode = p.mode === 'HAND' ? 'HAND' : 'COURIER', courier = '';
    if (mode === 'COURIER') { courier = courierOf(p); need(str(p.docketNo), 'Enter the docket / AWB / LR number.'); }
    var done = fl.map(function (f) { return localDay(f.repairCompletedAt || f.closedAt); }).sort().pop();
    var dd = dateOk(p.dispatchDate, 'dispatch date', done, 'the repair completion date');
    var rid = nextId('RTN'), rep = 0, unrep = 0;
    var place = { loc: 'ENGR', ledger: 'ENGINEER', status: 'In transit to engineer ' + d.engineerName + ' · ' + rid };
    fl.forEach(function (f) {
      if (f.status === 'REPAIRED') {
        rep++; move(loc, f.spare, 'REP_ENG', -1);
        txn({ type: 'DFR_RETURN', spare: f.spare, qty: 1, from: bucketPlace(loc, 'REPAIRED', 'ENG'), to: place, ref: dfrRef(d, rid + ' / ' + f.id + ' / S/N ' + f.oldSerial), approval: 'Not required – own unit, no exchange', remarks: p.remarks }, U);
      } else {
        unrep++;
        txn({ type: 'DFR_RETURN_UNREPAIRED', spare: f.spare, qty: 1, from: { loc: loc, ledger: 'FAULTY', status: 'Not repaired · to return to engineer' }, to: { loc: 'ENGR', ledger: 'FAULTY', status: 'In transit to engineer ' + d.engineerName + ' (not repaired) · ' + rid }, ref: dfrRef(d, rid + ' / ' + f.id + ' / S/N ' + f.oldSerial), remarks: p.remarks }, U);
      }
      update('faulty', f.id, { dfrState: 'TRANSIT', returnId: rid, dfrDispatches: (f.dfrDispatches || 0) + 1 });
      history('faulty', f.id, (f.status === 'REPAIRED' ? 'Repaired spare' : 'Unrepaired unit') + ' dispatched to engineer ' + d.engineerName + ' (' + rid + ')', p.remarks, U);
    });
    var ret = { id: rid, ts: iso(), fltIds: ids, qty: ids.length, repaired: rep, unrepaired: unrep, from: loc, to: d.engineer, toName: d.engineerName, mode: mode, courier: courier, docketNo: str(p.docketNo), handoverTo: str(p.handoverTo),
      dispatchDate: dd, by: U.userId, byName: U.name, status: 'IN_TRANSIT', remarks: str(p.remarks), faultyReturnRequired: false, exchangeRequired: false };
    update('repairReturns', d.id, { returns: (d.returns || []).concat([ret]) });
    dfrHist(d, 'Return ' + rid + ' dispatched to engineer ' + d.engineerName + ' by ' + U.name + ' on ' + dd + ' · ' + (rep ? rep + ' repaired' : '') + (rep && unrep ? ' + ' : '') + (unrep ? unrep + ' unrepaired' : '') + ' · ' + (mode === 'HAND' ? 'by hand' : courier + ' docket ' + str(p.docketNo)) + ' · no faulty spare to be returned', p.remarks, U);
    dfrTell(d, 'DFR_RETURNED', '[SIMS] Your ' + (unrep && !rep ? 'unrepaired' : 'repaired') + ' ' + S.spareName(d.spare) + ' is on the way back (' + rid + ')', ids.length + ' unit(s) from ' + S.locName(loc) + ' · ' + (mode === 'HAND' ? 'by hand' : courier + ' ' + str(p.docketNo)) + '. Confirm receipt in SIMS (Repair returns). Nothing to return in exchange.');
    return { id: rid, qty: ids.length };
  });

  // who sees a direct repair request: engineer (own), branch (own branch), Branch TRCE (own branch / sent to it),
  // HO TRCE / TRCE engineer (sent to or repaired at their HO locations), HO Admin and Helpdesk all
  S.dfrVisible = function (d, U) {
    U = U || S.session.user; if (!U || !d) return false;
    if (U.role === 'HO_ADMIN' || U.role === 'HELPDESK') return true;
    if (U.role === 'ENGINEER') return d.engineer === U.empId;
    if (U.role === 'BRANCH_TEAM' || U.role === 'BRANCH_TRCE') return d.branch === U.branch || d.destLoc === U.branch;
    if (S.LOC_ROLES.indexOf(U.role) >= 0) return S.worksAt(U, d.destLoc) || S.dfrUnitsOf(d).some(function (f) { return S.isHO(f.location) && S.worksAt(U, f.location); });
    return false;
  };
  function dfrFindReturn(d, rid) { var r = (d.returns || []).filter(function (x) { return x.id === rid; })[0]; need(r, 'Return ' + rid + ' not found on ' + d.id + '.'); return r; }
  function dfrSetReturn(d, rid, patch) { return update('repairReturns', d.id, { returns: d.returns.map(function (x) { return x.id === rid ? Object.assign({}, x, patch) : x; }) }); }
  // a dispatched return can be cancelled before the engineer confirms it (wrong unit, courier not picked up …) – units go back to “ready”
  action('dfrCancelReturn', ['BRANCH_TRCE', 'HO_TRCE', 'TRCE_ENGINEER'], function (p, U) {
    var d = find('repairReturns', p.id); need(d, 'Repair request not found.');
    var ret = dfrFindReturn(d, p.rid);
    need(ret.status === 'IN_TRANSIT', ret.id + ' cannot be cancelled (' + ret.status.toLowerCase() + ').');
    dfrTrceActor(U, ret.from, ret.id);
    need(str(p.remarks), 'Give the reason for cancelling the return dispatch.');
    guard('once', 'DFRRX:' + ret.id);   // cancel or engineer receipt – only one of them
    ret.fltIds.forEach(function (id) {
      var f = find('faulty', id);
      if (f.status === 'REPAIRED') { move(ret.from, f.spare, 'REP_ENG', 1); txn({ type: 'DFR_RETURN_CANCEL', spare: f.spare, qty: 1, from: { loc: 'ENGR', ledger: 'ENGINEER', status: 'In transit to engineer ' + d.engineerName + ' · ' + ret.id }, to: bucketPlace(ret.from, 'REPAIRED', 'ENG'), ref: dfrRef(d, ret.id + ' / ' + f.id), remarks: p.remarks }, U); }
      else txn({ type: 'DFR_RETURN_CANCEL', spare: f.spare, qty: 1, from: { loc: 'ENGR', ledger: 'FAULTY', status: 'In transit to engineer (not repaired) · ' + ret.id }, to: { loc: ret.from, ledger: 'FAULTY', status: 'Not repaired · to return to engineer' }, ref: dfrRef(d, ret.id + ' / ' + f.id), remarks: p.remarks }, U);
      update('faulty', f.id, { dfrState: 'READY', returnId: '' });
      history('faulty', f.id, 'Return dispatch ' + ret.id + ' cancelled', p.remarks, U);
    });
    d = dfrSetReturn(d, ret.id, { status: 'CANCELLED', cancelledAt: iso(), cancelledBy: U.userId, cancelledByName: U.name, cancelRemarks: str(p.remarks) });
    dfrHist(d, 'Return dispatch cancelled · ' + ret.id, p.remarks, U);
    dfrTell(d, 'DFR_RETURN_CANCELLED', '[SIMS] Return ' + ret.id + ' of your ' + S.spareName(d.spare) + ' was cancelled', str(p.remarks));
    return { status: 'CANCELLED' };
  });

  // 4. Engineer confirms receipt (My Repaired Spare Returns): in full, short, damaged or with a discrepancy → closes the transaction
  action('dfrConfirmReceipt', ['ENGINEER', 'BRANCH_TEAM'], function (p, U) {
    var d = find('repairReturns', p.id); need(d, 'Repair request not found.');
    if (U.role === 'ENGINEER') need(d.engineer === U.empId, d.id + ' belongs to ' + d.engineerName + '.');
    else ownBranch(U, d.branch);
    var ret = dfrFindReturn(d, p.rid);
    need(ret.status === 'IN_TRANSIT', ret.id + ' is already ' + (ret.status === 'CANCELLED' ? 'cancelled' : 'confirmed') + '.');
    guard('once', 'DFRRX:' + ret.id);   // no duplicate receipt confirmation
    var res = S.DFR_RECEIPT[p.result] ? p.result : 'RECEIVED';
    var rd = dateOk(p.receivedDate, 'received date', ret.dispatchDate, 'the dispatch date');
    var got = res === 'SHORT' ? [].concat(p.units || []) : ret.fltIds.slice();
    if (res === 'SHORT') { got = got.filter(function (x) { return ret.fltIds.indexOf(x) >= 0; }); need(got.length < ret.fltIds.length, 'Untick the units that did not arrive – or confirm the full receipt.'); }
    if (res !== 'RECEIVED') need(str(p.remarks), 'Describe the ' + S.DFR_RECEIPT[res].toLowerCase() + '.');
    var who = U.role === 'ENGINEER' ? '' : ' (confirmed by Branch Team ' + U.name + ' for ' + d.engineerName + ')';
    ret.fltIds.forEach(function (id) {
      var f = find('faulty', id), arrived = got.indexOf(id) >= 0;
      var stt = !arrived ? 'SHORT' : res === 'DAMAGED' || res === 'DISCREPANCY' ? 'DISCREPANCY' : 'RECEIVED';
      var inPlace = f.status === 'REPAIRED' ? { loc: 'ENGR', ledger: 'ENGINEER', status: 'In transit to engineer ' + d.engineerName + ' · ' + ret.id } : { loc: 'ENGR', ledger: 'FAULTY', status: 'In transit to engineer ' + d.engineerName + ' (not repaired) · ' + ret.id };
      txn({ type: arrived ? 'DFR_RECEIVED' : 'DFR_RETURN_SHORT', spare: f.spare, qty: 1, from: inPlace, to: arrived ? { loc: 'ENGR', ledger: f.status === 'REPAIRED' ? 'ENGINEER' : 'FAULTY', status: 'With engineer ' + d.engineerName + ' (own unit' + (f.status === 'REPAIRED' ? ', repaired' : ', not repaired') + ')' + (stt === 'DISCREPANCY' ? ' · ' + S.DFR_RECEIPT[res].toLowerCase() : '') } : { loc: '-', ledger: 'WRITE_OFF', status: 'Not received by engineer – return receipt discrepancy' }, ref: dfrRef(d, ret.id + ' / ' + f.id + ' / S/N ' + f.oldSerial + ' / recd ' + rd), approval: stt === 'RECEIVED' ? 'Not required' : 'Discrepancy', remarks: p.remarks }, U);
      update('faulty', f.id, { dfrState: stt, engReceivedDate: arrived ? rd : '', dfrReceipt: res });
      history('faulty', f.id, arrived ? 'Received by engineer ' + d.engineerName + ' on ' + rd + who + (stt === 'DISCREPANCY' ? ' · ' + S.DFR_RECEIPT[res] : '') : 'Not received by engineer (' + ret.id + ') – discrepancy', p.remarks, U);
    });
    d = dfrSetReturn(d, ret.id, { status: res === 'RECEIVED' ? 'RECEIVED' : res, receivedDate: rd, receivedAt: iso(), receivedBy: U.userId, receivedByName: U.name + who, receivedUnits: got, receiptRemarks: str(p.remarks) });
    dfrHist(d, 'Return ' + ret.id + ': ' + S.DFR_RECEIPT[res].toLowerCase() + ' by engineer on ' + rd + who + ' (' + got.length + ' of ' + ret.fltIds.length + ' unit(s))', p.remarks, U);
    var trce = S.isHO(ret.from) ? { roles: ['HO_TRCE'], hoLoc: ret.from } : { roles: ['BRANCH_TRCE'], branch: ret.from };
    notify(Object.assign({ event: res === 'RECEIVED' ? 'DFR_CLOSED' : 'DFR_RETURN_DISCREPANCY', userIds: [ret.by], ref: d.id, severity: res === 'RECEIVED' ? 'info' : 'crit',
      subject: '[SIMS] ' + d.id + ' / ' + ret.id + ': ' + (res === 'RECEIVED' ? 'received by engineer ' + d.engineerName : S.DFR_RECEIPT[res] + ' reported by ' + d.engineerName), body: got.length + ' of ' + ret.fltIds.length + ' unit(s) received on ' + rd + '. ' + str(p.remarks) }, trce));
    if (res !== 'RECEIVED') notify({ event: 'DFR_RETURN_DISCREPANCY', roles: ['HO_ADMIN'], ref: d.id, severity: 'crit', subject: '[SIMS] Return receipt discrepancy on ' + d.id + ' (' + S.DFR_RECEIPT[res] + ')', body: S.spareName(d.spare) + ' · engineer ' + d.engineerName + ' · from ' + S.locName(ret.from) + '. ' + str(p.remarks) });
    dfrMaybeClose(d.id, U);
    return { status: find('repairReturns', d.id).state, result: res };
  });

  // mark notifications read / unread (any signed-in user, own record only)
  action('notifMark', null, function (p, U) {
    var ids = [].concat(p.ids || (p.id ? [p.id] : [])).filter(Boolean), read = p.read !== false;
    need(ids.length, 'Choose a notification.');
    var r = S.notifReadRec(U) || { upTo: '', read: [], unread: [] }, byId = {};
    S.notificationsFor(U).forEach(function (n) { byId[n.id] = n; });
    var rd = (r.read || []).slice(), un = (r.unread || []).slice();
    ids.forEach(function (id) {
      var n = byId[id]; if (!n) return;
      rd = rd.filter(function (x) { return x !== id; }); un = un.filter(function (x) { return x !== id; });
      var base = (r.upTo && n.ts <= r.upTo) || (n.readBy || []).indexOf(U.userId) >= 0;   // read without a mark
      if (read && !base) rd.push(id);
      if (!read && base) un.push(id);
    });
    notifSave(U, { read: rd.slice(-1500), unread: un.slice(-500), at: iso() });
    return { unread: S.notifUnread(U).length };
  });
  action('notifMarkAll', null, function (p, U) {
    var mine = S.notificationsFor(U), top = mine.reduce(function (a, n) { return n.ts > a ? n.ts : a; }, '');
    notifSave(U, { upTo: top > iso() ? top : iso(), read: [], unread: [], at: iso() });
    return { unread: 0 };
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
      var fs = find('faulty', s.fltId); if (fs && fs.kind === 'DFR') dfrMaybeClose(fs.dfrId, U);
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
    calls: { key: 'ticketNo', label: 'Service Call Master', required: ['ticketNo', 'customer', 'branch'] },
    holidays: { key: 'date', label: 'Holiday Master', required: ['date', 'name'] },   // 1.3.6: non-working days for the TRCE KPIs (Mon–Sat minus holidays)
    kpiInputs: { key: 'ref', label: 'KPI inputs (HO TRCE)', required: ['month', 'scope', 'kpi'] }   // 1.3.9: monthly figures SIMS does not hold (Head of TRCE scorecard)
  };
  // 1.3.9 – KPI inputs: what each input means (numerator / denominator) – HO TRCE scorecard KPIs without SIMS data
  S.KPI_INPUTS = {
    plan: { label: 'Repair output vs monthly plan', num: 'Units repaired (blank = from SIMS)', den: 'Units planned for the month' },
    rca: { label: 'Root-cause actions closed on top failures', num: 'Actions closed within 48 hrs and shared with Quality / R&D', den: 'Total actions raised' },
    stockvar: { label: 'Repair-store stock variance (physical vs Tally / SAP)', num: 'Value difference ₹ (physical vs Tally / SAP)', den: 'Book stock value ₹ at reco', optional: true },
    reco: { label: 'Weekly faulty spare, scrap & buyback reco closed', num: 'Branch-weeks with reco completed', den: 'Total branch-weeks' },
    escal: { label: 'Customer escalations due to repair quality', num: 'Number of escalations traced to a repair defect or delay', den: '' }
  };
  S.kpiInputRef = function (r) { return String(r.month || '') + '|' + String(r.scope || 'ALL').toUpperCase() + '|' + String(r.kpi || ''); };
  var NUMERIC = ['unitPrice', 'minStock', 'branchMinStock', 'reorderQty', 'leadTimeDays', 'stdRepairCost', 'numerator', 'denominator'];
  function cleanMaster(coll, rec) {
    var m = S.MASTERS[coll], out = {};
    Object.keys(rec).forEach(function (k) { var v = rec[k]; out[k] = typeof v === 'string' ? v.trim() : v; });
    m.required.forEach(function (k) { need(out[k] !== undefined && out[k] !== '', m.label + ': "' + k + '" is required' + (out[m.key] ? ' for ' + out[m.key] : '') + '.'); });
    NUMERIC.forEach(function (k) { if (out[k] !== undefined && out[k] !== '') { out[k] = Number(out[k]); need(isFinite(out[k]) && out[k] >= 0, m.label + ': ' + k + ' must be a number ≥ 0.'); } });
    if (coll === 'employees' || coll === 'calls') { if (out.branch) out.branch = S.normLoc(out.branch); need(S.isHO(out.branch) || S.branch(out.branch), m.label + ': unknown branch "' + out.branch + '".'); }
    if (coll === 'employees' && out.role) { var er = S.empRole(out.role); need(er, m.label + ': unknown role "' + out.role + '" for ' + out.empId + ' – use ' + S.EMP_ROLES.join(', ') + '.'); out.role = er; }   // 1.4.1 "HO TRCE MANAGER" → HO TRCE Manager
    if (coll === 'kpiInputs') {
      var mo = String(out.month).trim(), mm = /^(\d{4})-(\d{1,2})(-\d{1,2})?$/.exec(mo) || null, mm2 = /^(\d{1,2})[-\/.](\d{4})$/.exec(mo);
      var ms = mm ? mm[1] + '-' + pad(+mm[2], 2) : mm2 ? mm2[2] + '-' + pad(+mm2[1], 2) : '';
      need(ms && +ms.slice(5) >= 1 && +ms.slice(5) <= 12, m.label + ': month "' + out.month + '" – use yyyy-mm (e.g. 2026-12).'); out.month = ms;
      var sc = String(out.scope || 'ALL').trim().toUpperCase(); sc = sc === 'ALL' || sc === 'ALL BRANCHES' ? 'ALL' : S.normLoc(sc);
      need(sc === 'ALL' || S.isHO(sc), m.label + ': scope must be ALL, HO-MUM, HO-PUN or HO-AMD.'); out.scope = sc === 'ALL' ? 'ALL' : S.locCode(sc);
      var kk = Object.keys(S.KPI_INPUTS).filter(function (k) { return k === String(out.kpi).trim() || S.KPI_INPUTS[k].label.toLowerCase() === String(out.kpi).trim().toLowerCase(); })[0];
      need(kk, m.label + ': unknown KPI "' + out.kpi + '" – pick it from the list.'); out.kpi = kk;
      need(out.numerator !== undefined && out.numerator !== '' || out.denominator !== undefined && out.denominator !== '', m.label + ': enter the numerator and / or the denominator.');
      out.ref = S.kpiInputRef(out);
    }
    if (coll === 'holidays') {   // yyyy-mm-dd, dd-mm-yyyy or dd/mm/yyyy
      var dm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(out.date)) || null, dm2 = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(String(out.date));
      var ds = dm ? dm[1] + '-' + pad(+dm[2], 2) + '-' + pad(+dm[3], 2) : dm2 ? dm2[3] + '-' + pad(+dm2[2], 2) + '-' + pad(+dm2[1], 2) : '';
      var dd = ds ? new Date(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10)) : null;
      need(dd && dd.getMonth() === +ds.slice(5, 7) - 1 && dd.getDate() === +ds.slice(8, 10), m.label + ': date "' + out.date + '" – use yyyy-mm-dd or dd-mm-yyyy.');
      out.date = ds;
    }
    if (coll === 'spares' && out.complexity !== undefined && out.complexity !== '') {
      var cx = String(out.complexity).trim().toLowerCase(), cm = { low: 'Low', l: 'Low', medium: 'Medium', med: 'Medium', m: 'Medium', high: 'High', h: 'High' };
      need(cm[cx], m.label + ': repair complexity of ' + (out.code || '') + ' must be Low, Medium or High.'); out.complexity = cm[cx];
    }
    if (coll === 'branches' && out.hoLoc) { out.hoLoc = S.normLoc(locRef(out.hoLoc) || out.hoLoc); need(S.isHO(out.hoLoc), m.label + ': HO TRCE location of ' + out.code + ' must be HO-MUM, HO-PUN or HO-AMD.'); }
    ['models', 'aliases'].forEach(function (k) { if (typeof out[k] === 'string') out[k] = out[k].split(';').map(function (x) { return x.trim(); }).filter(Boolean); });
    var act = String(out.active === undefined || out.active === null ? '' : out.active).trim().toLowerCase();
    if (act === 'false' || act === 'no' || act === 'n' || act === 'inactive') out.active = false;
    else if (act === '' || act === 'true' || act === 'yes' || act === 'y' || act === 'active') out.active = true;
    out.id = coll === 'calls' ? 'CALL-' + out[m.key] : coll === 'holidays' ? 'HOL-' + out[m.key] : coll === 'kpiInputs' ? 'KPI-' + out[m.key].replace(/\|/g, '-') : out[m.key];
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
    if (p.isNew && p.coll === 'kpiInputs' && st.kpiInputs.some(function (r) { return r.ref === k; })) { p.isNew = false; }   // same month, scope and KPI → update it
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
      if (p.coll === 'kpiInputs' && raw.month && raw.kpi) { try { raw.ref = cleanMaster('kpiInputs', Object.assign({}, raw, { numerator: raw.numerator === '' || raw.numerator === undefined ? 0 : raw.numerator })).ref; } catch (e) { throw SimsError('Row ' + (i + 2) + ': ' + e.message); } }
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
    begin(); sweepCap = { n: 0, over: {} };
    try {
      var al = S.computeAlerts(), fd = C.faultyReminderDays, rd = C.repairReminderDays;
      al.faulty.forEach(function (x) {
        if (x.level > (x.f.reminderLevel || 0)) {
          var roles = x.level === 1 ? ['BRANCH_TEAM'] : x.level === 2 ? ['BRANCH_TEAM', 'BRANCH_TRCE'] : ['BRANCH_TRCE', 'HO_TRCE'];
          var eng = S.employee(x.f.engineer);
          update('faulty', x.f.id, { reminderLevel: x.level });
          var eu = S.userForEmp(x.f.engineer);
          notify({ event: 'FAULTY_RETURN_REMINDER', level: x.level, roles: roles, branch: x.f.branch, ref: x.f.id, severity: x.level >= 3 ? 'crit' : 'warn', extraEmails: eng && x.level === 1 ? [eng.email] : [], userIds: eu ? [eu.userId] : [],
            subject: '[SIMS] ' + fd[x.level - 1] + '-day reminder: faulty ' + S.spareName(x.f.spare) + ' not returned (call ' + x.f.callNo + ')',
            body: 'Installed ' + x.f.installedAt + ' by ' + x.f.engineerName + '. Escalated to ' + S.ESCALATION[x.level - 1] + '.' });
        }
      });
      al.repair.forEach(function (x) {
        if (x.level > (x.f.repairLevel || 0)) {
          var atHO = S.isHO(x.f.location);
          update('faulty', x.f.id, { repairLevel: x.level });
          notify({ event: 'REPAIR_PENDING', level: x.level, roles: atHO ? ['HO_TRCE'].concat(x.level >= 3 ? ['HO_ADMIN'] : []) : (x.level >= 3 ? ['BRANCH_TRCE', 'HO_TRCE'] : ['BRANCH_TRCE']), userIds: atHO && x.f.assignedTo ? [x.f.assignedTo] : [], branch: atHO ? '' : x.f.location, hoLoc: atHO ? x.f.location : '', ref: x.f.id, severity: x.level >= 3 ? 'crit' : 'warn',
            subject: '[SIMS] Repair pending ' + rd[x.level - 1] + '+ days at ' + S.locName(x.f.location) + ': ' + S.spareName(x.f.spare),
            body: 'S/N ' + x.f.oldSerial + ', awaiting since ' + String(x.f.awaitingSince).slice(0, 10) + (atHO ? (x.f.assignedToName ? ' · with ' + x.f.assignedToName : ' · not yet handed over to a TRCE engineer') : '') + '.' });
        }
      });
      var today = S.todayStr(), seen = {};
      // low stock: ONE digest per location listing the spares that newly went below minimum (one meta key per location)
      var byLoc = {};
      al.lowStock.forEach(function (x) { (byLoc[x.loc] = byLoc[x.loc] || []).push(x); });
      Object.keys(byLoc).forEach(function (loc) {
        var list = byLoc[loc], key = 'LOWSET|' + loc, prev = String((st.meta.notified || {})[key] || '').split(',').filter(Boolean);
        var codes = list.map(function (x) { return x.spare; }).sort(), fresh = list.filter(function (x) { return prev.indexOf(x.spare) < 0; });
        seen[key] = 1;
        if (codes.join(',') !== prev.slice().sort().join(',')) setMetaMap('notified', key, codes.join(','));
        if (!fresh.length) return;
        var ho = S.isHO(loc);
        notify({ event: 'LOW_STOCK', digest: true, roles: ['HO_TRCE', 'HO_ADMIN'], branch: ho ? '' : loc, hoLoc: ho ? loc : '', ref: loc,   // 1.4.3 SLA sheet: HO TRCE + HO Admin only
          severity: 'warn',
          subject: '[SIMS] Low stock at ' + S.locName(loc) + ': ' + list.length + ' spare(s) below minimum' + (fresh.length < list.length ? ' (' + fresh.length + ' new)' : ''),
          body: fresh.slice(0, 15).map(function (x) { return S.spareName(x.spare) + ' – ' + x.available + ' available, min ' + x.min + ', reorder ' + x.reorder; }).join('; ') + (fresh.length > 15 ? '; … and ' + (fresh.length - 15) + ' more' : '') + '. Full list: Alerts & reminders / Stock ledger.' });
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
      // 1.4.2: end-to-end request SLA (slaHours) breached → whoever the request waits for now (once per request)
      var actors = S.users.filter(function (u) { return u.active !== false && u.role !== 'HO_ADMIN' && u.role !== 'HELPDESK'; });
      st.requests.forEach(function (r) {
        if (['REJECTED', 'CANCELLED', 'CLOSED', 'INSTALLED'].indexOf(r.status) >= 0) return;
        var sl = S.sla(r), key = 'RSLA|' + r.id; if (sl.done || sl.state !== 'br' || sl.h - sl.tgt > 72) return;   // breaches older than 3 days (e.g. at go-live) are left to the reports
        seen[key] = 1; if ((st.meta.notified || {})[key]) return;
        var who = actors.filter(function (u) { return S.reqNext(r, u).mine; }); if (!who.length) return;
        setMetaMap('notified', key, today);
        var nx = S.reqNext(r, who[0]);
        notify({ event: 'REQUEST_SLA_BREACH', userIds: who.map(function (u) { return u.userId; }), ref: r.id, severity: r.priority === 'P1' ? 'crit' : 'warn',
          subject: '[SIMS] SLA breached: ' + r.id + ' (' + r.priority + ', target ' + sl.tgt + ' h) – ' + nx.label.toLowerCase() + ' pending',
          body: S.spareName(r.spare) + ' for ' + S.locName(r.branch) + ', call ' + r.callNo + '. Raised ' + String(r.ts).slice(0, 16).replace('T', ' ') + ' · ' + sl.label + '. Waiting with: ' + nx.who + '.' });
      });
      // 1.4.0: items waiting for HO approval without enough stock at their HO location – one procurement digest a day until resolved
      var shortL = st.requests.filter(function (r) { return r.status === 'PENDING_HO' && S.aprShortage(r).short > 0; });
      seen.PROCDAY = 1;
      if (shortL.length && (st.meta.notified || {}).PROCDAY !== today) {
        setMetaMap('notified', 'PROCDAY', today);
        notify({ event: 'PROCUREMENT_REMINDER', digest: true, roles: ['HO_ADMIN'], userIds: S.finalApprovers().map(function (u) { return u.userId; }), ref: 'PROC', severity: 'warn',
          subject: '[SIMS] Procurement reminder: ' + shortL.length + ' spare request item(s) waiting for HO stock',
          body: shortL.slice(0, 20).map(function (r) { var sh = S.aprShortage(r); return S.locCode(S.reqHoLoc(r)) + ' ' + S.spareName(r.spare) + ' – requested ' + r.qty + ', available ' + sh.avl + ', short ' + sh.short + ' (' + r.id + ')'; }).join('; ') + (shortL.length > 20 ? '; … and ' + (shortL.length - 20) + ' more' : '') + '. Reports → Spare Requested but Not In Stock.' });
      }
      (S.sweepHooks || []).forEach(function (fn) { fn(seen, today); });
      var stale = Object.keys(st.meta.notified || {}).filter(function (k) { return !seen[k]; });
      stale.slice(0, 100).forEach(function (k) { setMetaMap('notified', k, undefined); });   // old per-spare keys are cleared 100 per sweep
      Object.keys(sweepCap.over).forEach(function (ev) {
        var g = sweepCap.over[ev];
        notify({ event: ev, digest: true, roles: ['HO_ADMIN'].concat(g.roles.filter(function (r) { return r !== 'HO_ADMIN'; })), ref: 'SWEEP', severity: 'warn',
          subject: '[SIMS] ' + g.n + ' more reminder(s): ' + ev.replace(/_/g, ' ').toLowerCase(), body: g.samples.join('; ') + (g.n > g.samples.length ? '; …' : '') + '. See Alerts & reminders.' });
      });
      var t = tx; tx = null; sweepCap = null;
      if (t.changes.length) { S.persist(t.changes, { act: 'sweep' }); S.emit('change', { action: 'reminderSweep' }); }
      return t.changes.length;
    } catch (e) {
      var u = tx ? tx.undo : []; for (var i = u.length - 1; i >= 0; i--) u[i](); tx = null;
      console.error(e); return 0;
    } finally { S.session.user = prevUser; sweepCap = null; }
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
      { key: 'central', lb: S.hoSite(S.reqHoLoc(r)).city === 'Mumbai' ? 'Central' : 'HO ' + S.hoSite(S.reqHoLoc(r)).city, sb: st === 'PENDING_HO' ? { MANAGER: 'Manager review', HEAD: 'Head approval', CLARIFY: 'Clarification' }[S.aprStage(r)] : st === 'REJECTED' ? 'Rejected' : S.DISPATCH_WAIT.indexOf(st) >= 0 ? 'Pending dispatch' : dsp ? d(dsp.dispatchDate || dsp.ts) : '', c: 'var(--c-central)', i: 'factory', skip: !viaHO },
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
    if (st === 'PENDING_HO') { var sg = S.aprStage(r);
      if (sg === 'MANAGER') return x('Recommendation', 'HO TRCE Manager – ' + hc, S.isRecommender(U, hl));
      if (sg === 'CLARIFY') return x('Send clarification', (r.raisedByName || 'Requester') + ' / Branch, ' + b, r.raisedBy === U.userId || ((U.role === 'BRANCH_TEAM' || U.role === 'BRANCH_TRCE') && U.branch === r.branch));
      return x('Final approval', 'HO TRCE Head', S.isFinalApprover(U)); }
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
  S.reqStatusKey = function (r) { return r.status === 'PENDING_HO' ? S.APR_STAGE[S.aprStage(r)].key : r.status === 'ISSUED' && r.engReceivedDate ? 'ENG_RECEIVED' : r.status === 'ISSUED' && S.isDirect(r) ? 'ENG_TRANSIT' : r.status === 'PENDING_DISPATCH' && r.approvalType === 'PARTIAL' ? 'PARTIAL' : r.status; };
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
    [/(^Approval|^Partial approval|^Rejection) recommended/, 'HO', 'Recommended by HO TRCE Manager', null],   // 1.4.0 approval workflow
    [/^Returned for clarification/, 'HO', 'Returned for clarification', null],
    [/^Clarification sent/, 'Request', 'Clarification sent', null],
    [/^Balance \d+ of \d+ kept pending/, 'HO', 'Balance pending with HO TRCE Head', null],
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
