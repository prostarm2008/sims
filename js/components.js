/* =====================================================================
   SIMS – Components Inventory Management
   Small electronic parts (MOSFET, IGBT, capacitor …) that TRCE engineers
   use to repair faulty spares and UPS units. Independent of spare stock.

   Owners (each has its own balance per component):
     HO            HO TRCE store at Head Office – Mumbai (central: inward, transfer out)
     HO-PUN/HO-AMD HO TRCE stores at Pune / Ahmedabad – used once the HO TRCE Head inwards components there (1.2.4)
     U:<userId>    one Central TRCE engineer or one Branch TRCE user
     B:<branch>    Branch TRCE stock shared by a branch – only for branches
                   listed in config componentSharedBranches
   Buckets: AVL available · TRN in transit to the owner (credited only on
   receipt) · SHT short on receipt, held at HO until HO TRCE resolves it.

   Every movement goes through the same engine as spares: atomic action,
   undo on error, hash-chained audit entry, and a server guard (flow
   SIMS-02 keeps the authoritative balance and refuses negative stock,
   duplicates and other users' stock).
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS, C = window.SIMS_CONFIG, K = S._k, HO = S.HO;
  var action = K.action, find = K.find, insert = K.insert, update = K.update, history = K.history, nextId = K.nextId,
    need = K.need, int = K.int, str = K.str, iso = K.iso, notify = K.notify, guard = K.guard, dateOk = K.dateOk, txn = K.txn;
  function st() { return K.state(); }

  /* ---------------- vocabularies ---------------- */
  // Categories (by component type). The type detail – e.g. Zener / Schottky / TVS diode, current-sense resistor – goes in Description.
  S.COMP_CATEGORIES = ['Resistor', 'Capacitor', 'Inductor', 'Diode', 'Bridge Rectifier', 'MOSFET', 'IGBT', 'Transistor', 'Controller IC', 'Driver IC', 'Voltage Regulator', 'Logic / Comparator IC',
    'Optocoupler', 'Thermistor', 'Fuse', 'Relay', 'Transformer', 'Cooling Fan', 'PCB Connector', 'Other'];
  S.compCategory = function (v) {   // the list spelling of a typed category (case / spaces ignored)
    var k = String(v || '').trim(), n = k.toLowerCase().replace(/[^a-z0-9]/g, ''), hit = S.COMP_CATEGORIES.filter(function (c) { return c.toLowerCase().replace(/[^a-z0-9]/g, '') === n; })[0];
    if (hit) return hit;
    (st().componentMaster || []).some(function (c) { if (c.category && c.category.toLowerCase().replace(/[^a-z0-9]/g, '') === n) { hit = c.category; return true; } return false; });
    return hit || k;
  };
  S.COMP_UOM = ['Nos', 'Pcs', 'Set', 'Pair', 'Meter', 'Roll', 'Pack'];
  S.CT_STATUS = {
    DRAFT: { label: 'Draft', tone: 'mute' },
    IN_TRANSIT: { label: 'Dispatched · In transit', tone: 'info' },
    PARTIALLY_RECEIVED: { label: 'Partially received', tone: 'warn' },
    RECEIVED: { label: 'Received', tone: 'ok' },
    SHORT_RECEIVED: { label: 'Short received', tone: 'crit' },
    CANCELLED: { label: 'Cancelled', tone: 'mute' }
  };
  S.CAJ_STATUS = { OPEN: { label: 'Open – HO TRCE to resolve', tone: 'crit' }, RESOLVED: { label: 'Resolved', tone: 'ok' }, POSTED: { label: 'Posted', tone: 'ok' } };
  S.SHORT_RESOLUTION = { RECOVERED: 'Found – add to the recipient', RETURNED_HO: 'Returned to HO stock', WRITE_OFF: 'Write off (lost / damaged)' };
  S.JOB_STATUS = { IN_PROGRESS: { label: 'Repair in progress', tone: 'info' }, COMPLETED: { label: 'Repaired', tone: 'ok' }, NOT_REPAIRED: { label: 'Not repaired', tone: 'crit' } };
  S.COMP_ROLES = ['HO_TRCE', 'TRCE_ENGINEER', 'BRANCH_TRCE'];       // only these roles open Components Inventory
  S.COMP_HOLDERS = ['TRCE_ENGINEER', 'BRANCH_TRCE'];                // receive, hold and consume components
  var BK = { AVL: 'Available', TRN: 'In transit', SHT: 'Short on receipt (pending)' };

  /* ---------------- owners ---------------- */
  function sharedBranch(b) { return (C.componentSharedBranches || []).indexOf(b) >= 0; }
  S.compOwnerOfUser = function (u) {
    if (!u) return '';
    if (u.role === 'HO_TRCE') return S.compStores(u).indexOf(S.hoLocOf(u)) >= 0 ? S.hoLocOf(u) : (S.compStores(u)[0] || '');   // the HO store they work from
    if (u.role === 'BRANCH_TRCE' && sharedBranch(u.branch)) return 'B:' + u.branch;
    return S.COMP_HOLDERS.indexOf(u.role) >= 0 ? 'U:' + u.userId : '';
  };
  function userById(id) { return S.users.filter(function (x) { return x.userId === id; })[0] || null; }
  S.compOwnerName = function (o) {
    if (!o) return '';
    if (o === HO) return 'HO TRCE – Mumbai (central components)';
    if (S.isHO(o)) return S.hoName(o) + ' (components)';
    if (o.indexOf('B:') === 0) return 'Branch TRCE ' + S.locName(o.slice(2)) + ' (shared)';
    var u = userById(o.slice(2));
    return u ? u.name + ' · ' + (u.role === 'TRCE_ENGINEER' ? 'TRCE engineer, ' + S.hoName(S.hoLocOf(u)) : 'Branch TRCE ' + S.locName(u.branch)) : o.slice(2);
  };
  S.compOwnerType = function (o) { if (S.isHO(o)) return 'HO_TRCE'; if (o.indexOf('B:') === 0) return 'BRANCH_TRCE (shared)'; var u = userById(o.slice(2)); return u ? u.role : 'USER'; };
  S.compOwnerBranch = function (o) { if (S.isHO(o)) return o; if (o.indexOf('B:') === 0) return o.slice(2); var u = userById(o.slice(2)); return u ? (u.role === 'TRCE_ENGINEER' ? S.hoLocOf(u) : u.branch) : ''; };
  S.compOwnerUsers = function (o) {   // who may receive / consume for this owner
    if (S.isHO(o)) return S.users.filter(function (u) { return u.role === 'HO_TRCE' && u.active !== false && S.compStores(u).indexOf(o) >= 0; });
    if (o.indexOf('B:') === 0) return S.users.filter(function (u) { return u.role === 'BRANCH_TRCE' && u.branch === o.slice(2) && u.active !== false; });
    var u = userById(o.slice(2)); return u && u.active !== false ? [u] : [];
  };
  // transfer destinations: every active Central TRCE engineer and Branch TRCE account (one entry per shared branch)
  S.compRecipients = function () {
    var seen = {}, out = [];
    S.users.forEach(function (u) {
      if (u.active === false || S.COMP_HOLDERS.indexOf(u.role) < 0) return;
      var o = S.compOwnerOfUser(u); if (seen[o]) return; seen[o] = 1;
      out.push({ owner: o, userId: o.indexOf('U:') === 0 ? u.userId : '', name: o.indexOf('B:') === 0 ? 'Branch TRCE ' + S.locName(u.branch) + ' (shared stock)' : u.name, role: u.role, branch: u.role === 'TRCE_ENGINEER' ? S.hoLocOf(u) : u.branch });
    });
    return out.sort(function (a, b) { return (a.role === b.role ? 0 : a.role === 'TRCE_ENGINEER' ? -1 : 1) || String(a.branch).localeCompare(b.branch) || a.name.localeCompare(b.name); });
  };
  function mayAct(U, owner) { return S.compOwnerOfUser(U) === owner; }
  /* HO component stores. Mumbai (HO) is the central store. The HO TRCE Head (and HO Admin) may also inward at Pune / Ahmedabad;
     a store is then worked by every HO TRCE of that location (transfer out, cancel, shortages). Other HO TRCE inward only at Mumbai. */
  S.compStores = function (U) {
    if (!U) return []; if (U.role === 'HO_ADMIN') return S.HO_LOCS.slice(); if (U.role !== 'HO_TRCE') return [];
    var cs = st().componentStock || {};
    return S.hoLocsOf(U).filter(function (l) { return l === HO || S.isTrceHead(U) || !!cs[l]; });
  };
  S.compInwardStores = function (U) { if (!U) return []; if (U.role === 'HO_ADMIN' || S.isTrceHead(U)) return S.HO_LOCS.slice(); return U.role === 'HO_TRCE' && S.isMumbai(U) ? [HO] : []; };
  // the store an action works on: the one chosen (several stores) or the user's own
  function storeFor(U, chosen, inward) {
    var ok = inward ? S.compInwardStores(U) : S.compStores(U), own = S.hoLocOf(U), c = chosen ? S.normLoc(chosen) : ok.indexOf(own) >= 0 ? own : ok[0];
    need(ok.length, 'Components Inventory is central at HO TRCE – Mumbai. ' + S.hoName(own) + ' does not ' + (inward ? 'inward' : 'inward, transfer or hold') + ' components.');
    need(ok.indexOf(c) >= 0, 'You cannot ' + (inward ? 'inward components at ' : 'move components of ') + S.hoName(c) + ' – yours: ' + S.hoNames(ok) + '.');
    return c;
  }
  S.compStoreFor = storeFor;
  S.compCentral = function (U) { return S.compStores(U).length > 0; };

  /* ---------------- master lookup ---------------- */
  S.component = function (code) { var l = st().componentMaster || []; for (var i = 0; i < l.length; i++) if (l[i].code === code) return l[i]; return null; };
  S.compName = function (code) { var c = S.component(code); return c ? c.name : code; };
  S.compUnitCost = function (code) { var c = S.component(code); return c ? (Number(c.unitPrice) || Number(c.lastInwardPrice) || 0) : 0; };
  function activeComp(code) { var c = S.component(code); need(c, 'Select a component from the Components Master.'); need(c.active !== false, c.name + ' is inactive in the Components Master.'); return c; }

  /* ---------------- balances ---------------- */
  var ZERO = function () { return { AVL: 0, TRN: 0, SHT: 0 }; };
  S.compRow = function (owner, code) { var o = (st().componentStock || {})[owner]; return (o && o[code]) || ZERO(); };
  S.compOwners = function () { return Object.keys(st().componentStock || {}); };
  // every component holder: HO, each active Central TRCE engineer / Branch TRCE account (even with nothing yet), shared branches, and anyone who still holds stock
  S.compHolders = function () {
    var m = {}; m[HO] = 1;
    (S.users || []).forEach(function (u) { if (u.active === false) return; var o = S.compOwnerOfUser(u); if (o && o !== HO) m[o] = 1; });
    S.compOwners().forEach(function (o) { m[o] = 1; });
    return Object.keys(m).sort(function (a, b) { if (a === HO) return -1; if (b === HO) return 1; var ta = S.isHO(a) ? -1 : a.indexOf('U:') === 0 && S.isHO(S.compOwnerBranch(a)) ? 0 : 1, tb = S.isHO(b) ? -1 : b.indexOf('U:') === 0 && S.isHO(S.compOwnerBranch(b)) ? 0 : 1; return ta - tb || S.compOwnerName(a).localeCompare(S.compOwnerName(b)); });
  };
  function cmove(owner, code, bucket, d) {
    if (!d) return;
    var cs = st().componentStock = st().componentStock || {}, o = cs[owner] = cs[owner] || {}, r = o[code] = o[code] || ZERO();
    if ((r[bucket] || 0) + d < 0) throw S.Error('Not enough ' + S.compName(code) + ' (' + code + ') with ' + S.compOwnerName(owner) + ' – ' + BK[bucket].toLowerCase() + ' ' + (r[bucket] || 0) + ', ' + (-d) + ' needed.');
    r[bucket] = (r[bucket] || 0) + d;
    K.track({ op: 'cstock', owner: owner, comp: code, bucket: bucket, delta: d }, function () { r[bucket] -= d; });
    guard('moves', { k: owner + '|' + code + '|' + bucket, d: d });
  }
  function place(owner, bucket) { return { loc: owner, ledger: 'COMPONENT', status: BK[bucket] }; }
  function ctxn(type, code, qty, from, to, ref, U, remarks, approval) {
    var own = function (x) { return S.isHO(x) || /^[UB]:/.test(x || ''); };
    return txn({ type: type, spare: code, qty: qty, from: from, to: to, ref: ref, remarks: remarks || '', approval: approval || 'Not required', branch: S.compOwnerBranch(own(to.loc) ? to.loc : own(from.loc) ? from.loc : HO) || HO }, U);
  }

  // consolidate duplicate component lines (same code → one line, quantities added)
  function lines(raw, opts) {
    opts = opts || {};
    var out = [], idx = {};
    (raw || []).forEach(function (l, i) {
      if (!l || (!str(l.code) && !str(l.qty))) return;
      var c = activeComp(str(l.code)), q = int(l.qty);
      need(q >= 1, 'Line ' + (i + 1) + ' (' + c.name + '): quantity must be a whole number of 1 or more.');
      var price = opts.price ? (l.unitPrice === undefined || l.unitPrice === '' ? Number(c.unitPrice) || 0 : Number(l.unitPrice)) : undefined;
      if (opts.price) need(isFinite(price) && price >= 0, c.name + ': unit price must be a number of 0 or more.');
      if (idx[c.code] !== undefined) {
        var x = out[idx[c.code]];
        if (opts.price) need(x.unitPrice === price, c.name + ' is entered twice with different prices – use one line per price.');
        x.qty += q;
      } else { idx[c.code] = out.length; out.push({ code: c.code, name: c.name, qty: q, unitPrice: price }); }
    });
    need(out.length, 'Add at least one component line.');
    need(out.length <= 100, 'At most 100 component lines in one document.');
    return out;
  }
  function tokenOnce(prefix, p) { if (p && p.token) guard('once', prefix + ':' + String(p.token).slice(0, 60)); }

  /* =====================================================================
     Components Master – HO TRCE (and HO Admin) add / edit; never deleted
     ===================================================================== */
  var COMP_NUM = ['unitPrice', 'minStock', 'minStockUser'];
  function cleanComp(raw, prev) {
    var r = {};
    Object.keys(raw || {}).forEach(function (k) { var v = raw[k]; r[k] = typeof v === 'string' ? v.trim() : v; });
    need(r.name, 'Component name is required.');
    need(r.category, 'Select the component category.');
    need(r.uom, 'Select the unit of measurement.');
    COMP_NUM.forEach(function (k) { if (r[k] === undefined || r[k] === '') r[k] = k === 'minStockUser' ? 0 : (prev ? prev[k] : 0); r[k] = Number(r[k]); need(isFinite(r[k]) && r[k] >= 0, r.name + ': ' + k + ' must be a number of 0 or more.'); });
    r.active = ['false', 'no', 'n', 'inactive'].indexOf(String(r.active === undefined || r.active === null ? '' : r.active).trim().toLowerCase()) < 0;
    var out = Object.assign({}, prev || {}, { name: r.name, desc: r.desc || '', category: r.category, partNo: r.partNo || '', manufacturer: r.manufacturer || '', spec: r.spec || '', uom: r.uom,
      unitPrice: r.unitPrice, minStock: r.minStock, minStockUser: r.minStockUser, active: r.active });
    if (r.image !== undefined) out.image = r.image;
    return out;
  }
  function saveComp(raw, isNew, U, how) {
    var ms = st().componentMaster = st().componentMaster || [];
    var code = str(raw.code).toUpperCase(), prev = code ? S.component(code) : null;
    if (isNew) {
      if (!code) code = S.nextMasterCode('CMP', ms);
      need(!prev && !ms.some(function (x) { return x.code.toUpperCase() === code; }), 'Component code ' + code + ' already exists.');
      guard('once', 'MST:componentMaster:' + code);
    } else need(prev, 'Component ' + code + ' not found.');
    if (raw.category) raw.category = S.compCategory(raw.category);
    var rec = cleanComp(raw, prev);
    rec.code = code; rec.id = code;
    if (rec.partNo) {
      var dup = ms.filter(function (x) { return x.code !== code && x.active !== false && x.partNo && x.partNo.toUpperCase() === rec.partNo.toUpperCase() && (x.manufacturer || '').toUpperCase() === (rec.manufacturer || '').toUpperCase(); })[0];
      need(!dup, 'Part number ' + rec.partNo + (rec.manufacturer ? ' (' + rec.manufacturer + ')' : '') + ' is already component ' + (dup && dup.code) + '.');
    }
    if (prev) { update('componentMaster', code, rec); S._auditMaster('componentMaster', 'Components Master', prev, rec, U, how); return { result: 'updated', code: code }; }
    rec.createdAt = iso(); rec.createdBy = U.userId; rec.createdByName = U.name;
    insert('componentMaster', rec); S._auditMaster('componentMaster', 'Components Master', null, rec, U, how); return { result: 'added', code: code };
  }
  // same name (case and spaces ignored) = same component, so a master file can be uploaded again safely
  S.compByName = function (name) {
    var n = String(name || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (!n) return null;
    return (st().componentMaster || []).filter(function (c) { return String(c.name || '').toLowerCase().replace(/\s+/g, ' ').trim() === n; })[0] || null;
  };
  // component reference from an upload: code, exact part number (one match) or exact name
  S.compRef = function (v) {
    v = str(v); if (!v) return null;
    var c = S.component(v.toUpperCase()) || S.component(v); if (c) return c;
    var up = v.toUpperCase(), hits = (st().componentMaster || []).filter(function (x) { return x.partNo && x.partNo.toUpperCase() === up; });
    return hits.length === 1 ? hits[0] : S.compByName(v);
  };
  action('saveComponent', ['HO_TRCE', 'HO_ADMIN'], function (p, U) { return saveComp(p.rec || {}, !!p.isNew, U, p.isNew ? 'added' : ''); });
  action('bulkComponents', ['HO_TRCE', 'HO_ADMIN'], function (p, U) {
    var rows = p.rows || []; need(rows.length, 'The file has no data rows.'); need(rows.length <= 1000, 'Upload at most 1000 rows at a time.');
    var added = 0, updated = 0;
    rows.forEach(function (raw, i) {
      raw = Object.assign({}, raw);
      var code = str(raw.code).toUpperCase(), prev = code ? S.component(code) : S.compByName(raw.name);
      try {
        if (code && !prev) need(/^[A-Z0-9][A-Z0-9\-\/._]{1,39}$/.test(code), 'component code "' + raw.code + '" – use letters, digits and - / . _ only (or leave it blank to generate one).');
        if (prev) { var merged = Object.assign({}, prev); Object.keys(raw).forEach(function (k) { if (raw[k] !== '' && raw[k] !== undefined && raw[k] !== null) merged[k] = raw[k]; }); merged.code = prev.code; raw = merged; }
        else if (!str(raw.uom)) raw.uom = 'Nos';
        if (saveComp(raw, !prev, U, 'bulk upload').result === 'added') added++; else updated++;
      } catch (e) { throw S.Error('Row ' + (i + 2) + ': ' + e.message); }
    });
    insert('activity', { id: nextId('ACT'), ts: iso(), user: U.userId, name: U.name, role: U.role, branch: U.branch, event: 'MASTER_BULK', detail: 'Components Master bulk upload ' + (p.fileName || '') + ': ' + added + ' added, ' + updated + ' updated', agent: '' });
    return { added: added, updated: updated };
  });

  /* =====================================================================
     Component opening stock at HO (first-time load) – HO TRCE, HO Admin.
     Posted like an inward from "Opening balance", so registers and valuation include it.
     ===================================================================== */
  action('compOpening', ['HO_TRCE', 'HO_ADMIN'], function (p, U) { var store = storeFor(U, p.store, true);
    var rows = p.rows || []; need(rows.length, 'The file has no data rows.'); need(rows.length <= 1000, 'Upload at most 1000 rows at a time.');
    var idx = {}, L = [];
    rows.forEach(function (r, i) {
      var n = 'Row ' + (i + 2) + ': ', c = S.compRef(r.code || r.name);
      need(c, n + 'component "' + (r.code || r.name || '') + '" is not in the Components Master (use the component code, exact part number or exact name).');
      need(c.active !== false, n + c.name + ' is inactive in the Components Master.');
      var qv = str(r.qty), q = Number(qv);
      need(qv !== '' && isFinite(q) && q === Math.floor(q) && q >= 0, n + 'quantity must be a whole number of 0 or more (found "' + qv + '").');
      var pv = str(r.unitPrice), price = pv === '' ? Number(c.unitPrice) || 0 : Number(pv);
      need(isFinite(price) && price >= 0, n + 'unit price must be a number of 0 or more.');
      if (!q) return;
      if (idx[c.code] !== undefined) { need(L[idx[c.code]].unitPrice === price, n + c.name + ' is entered twice with different prices – use one row per component.'); L[idx[c.code]].qty += q; }
      else { idx[c.code] = L.length; L.push({ code: c.code, name: c.name, qty: q, unitPrice: price }); }
    });
    need(L.length, 'Every row has quantity 0 – nothing to post.');
    if (p.addMore === false) need(!(st().componentInwards || []).some(function (x) { return x.opening && (x.store || HO) === store; }), S.hoName(store) + ' component opening stock is already posted. Tick "add to the opening stock already posted" if this file adds more; use Stock adjustment for corrections.');
    if (p.token) guard('once', 'COPN:' + String(p.token).slice(0, 60));
    var id = nextId('CIN'), d = S.todayStr(), total = 0, ref = (p.fileName || 'Opening stock upload');
    L.forEach(function (l) {
      l.value = Math.round(l.qty * l.unitPrice * 100) / 100; total += l.value;
      cmove(store, l.code, 'AVL', l.qty);
      ctxn('COMP_OPENING', l.code, l.qty, { loc: 'ADJ', ledger: 'OPENING', status: 'Opening balance' }, place(store, 'AVL'), id + ' / ' + ref, U, p.remarks, S.ROLES[U.role] + ' ' + U.name);
    });
    insert('componentInwards', { id: id, ts: iso(), date: d, store: store, supplier: 'Opening balance', invoiceNo: 'OPENING', opening: true, lines: L, total: Math.round(total * 100) / 100, remarks: str(p.remarks) || ref,
      attachment: '', attachmentName: '', by: U.userId, byName: U.name, history: [{ ts: iso(), user: U.userId, name: U.name, action: 'Opening stock posted · ' + L.length + ' component line(s) into ' + S.hoName(store) + ' component stock', remarks: ref }] });
    insert('activity', { id: nextId('ACT'), ts: iso(), user: U.userId, name: U.name, role: U.role, branch: U.branch, event: 'OPENING_STOCK', detail: 'Components opening stock at ' + S.locCode(store) + ' ' + id + ' · ' + ref + ': ' + L.length + ' line(s)', agent: '' });
    return { id: id, lines: L.length, qty: L.reduce(function (a, l) { return a + l.qty; }, 0), total: Math.round(total * 100) / 100 };
  });

  /* =====================================================================
     HO TRCE – new component inward (supplier invoice / DC, many lines)
     ===================================================================== */
  function postInward(p, L, U, d, store) {
    var id = nextId('CIN'), total = 0;
    L.forEach(function (l) {
      l.value = Math.round(l.qty * l.unitPrice * 100) / 100; total += l.value;
      cmove(store, l.code, 'AVL', l.qty);
      ctxn('COMP_INWARD', l.code, l.qty, { loc: 'VENDOR', ledger: 'VENDOR', status: str(p.supplier) }, place(store, 'AVL'), id + ' / Inv ' + str(p.invoiceNo), U, p.remarks);
      var c = S.component(l.code);
      if (c && Number(c.lastInwardPrice) !== l.unitPrice) update('componentMaster', c.code, { lastInwardPrice: l.unitPrice, lastInwardDate: d, priceHistory: (c.priceHistory || []).concat([{ date: d, price: l.unitPrice, prev: Number(c.lastInwardPrice || c.unitPrice) || 0, by: U.userId, name: U.name, source: 'Inward ' + id }]).slice(-50) });
      else if (c) update('componentMaster', c.code, { lastInwardDate: d });
    });
    insert('componentInwards', { id: id, ts: iso(), date: d, store: store, supplier: str(p.supplier), invoiceNo: str(p.invoiceNo), lines: L, total: Math.round(total * 100) / 100, remarks: str(p.remarks), bulk: !!p.bulk,
      attachment: p.attachment || '', attachmentName: p.attachmentName || '', by: U.userId, byName: U.name, history: [{ ts: iso(), user: U.userId, name: U.name, action: 'Inward posted · ' + L.length + ' line(s) into ' + S.hoName(store) + ' component stock' + (p.bulk ? ' (Excel ' + str(p.fileName) + ')' : ''), remarks: str(p.remarks) }] });
    return { id: id, lines: L.length, qty: L.reduce(function (a, l) { return a + l.qty; }, 0), total: Math.round(total * 100) / 100 };
  }
  // Component GRN: one supplier invoice / DC, many lines – HO TRCE and HO Admin (Receive new (GRN) → Components)
  action('compInward', ['HO_TRCE', 'HO_ADMIN'], function (p, U) { var store = storeFor(U, p.store, true);
    var d = dateOk(p.date, 'inward date');
    need(str(p.supplier), 'Enter the supplier name.');
    need(str(p.invoiceNo), 'Enter the invoice / DC number.');
    var L = lines(p.lines, { price: true });
    tokenOnce('CIN', p);
    return postInward(p, L, U, d, store);
  });
  /* Component GRN – Excel bulk upload. Rows of the same supplier + invoice / DC + date become one inward document.
     Every row is checked first: one wrong row → nothing is posted. */
  action('compInwardBulk', ['HO_TRCE', 'HO_ADMIN'], function (p, U) { var store0 = storeFor(U, p.store, true);
    var rows = p.rows || []; need(rows.length, 'The file has no data rows.'); need(rows.length <= 1000, 'Upload at most 1000 rows at a time.');
    var groups = [], gi = {};
    rows.forEach(function (r, i) {
      var n = 'Row ' + (i + 2) + ': ', c = S.compRef(r.code || r.name);
      need(c, n + 'component "' + (r.code || r.name || '') + '" is not in the Components Master (use the component code, exact part number or exact name).');
      need(c.active !== false, n + c.name + ' is inactive in the Components Master.');
      var qv = str(r.qty), q = Number(qv);
      need(qv !== '' && isFinite(q) && q === Math.floor(q) && q >= 1, n + 'quantity must be a whole number of 1 or more (found "' + qv + '").');
      var pv = str(r.unitPrice), price = pv === '' ? Number(c.unitPrice) || 0 : Number(pv);
      need(isFinite(price) && price >= 0, n + 'unit price must be a number of 0 or more.');
      need(str(r.supplier), n + 'enter the supplier.');
      need(str(r.invoiceNo), n + 'enter the invoice / DC number.');
      var d; try { d = dateOk(str(r.date) || S.todayStr(), 'invoice date'); } catch (e) { need(false, n + e.message); }
      var store; try { store = str(r.store) ? storeFor(U, r.store, true) : store0; } catch (e) { need(false, n + e.message); }
      var key = str(r.supplier).toUpperCase() + '|' + str(r.invoiceNo).toUpperCase() + '|' + d + '|' + store;
      if (gi[key] === undefined) { gi[key] = groups.length; groups.push({ supplier: str(r.supplier), invoiceNo: str(r.invoiceNo), date: d, store: store, remarks: [], lines: [] }); }
      var g = groups[gi[key]];
      if (str(r.remarks) && g.remarks.indexOf(str(r.remarks)) < 0) g.remarks.push(str(r.remarks));
      var ex = g.lines.filter(function (l) { return l.code === c.code; })[0];
      if (ex) { need(ex.unitPrice === price, n + c.name + ' is on invoice ' + g.invoiceNo + ' twice with different prices – use one row per price.'); ex.qty += q; }
      else g.lines.push({ code: c.code, name: c.name, qty: q, unitPrice: price });
    });
    tokenOnce('CINB', p);
    var out = groups.map(function (g) { return postInward({ supplier: g.supplier, invoiceNo: g.invoiceNo, remarks: g.remarks.join('; '), bulk: true, fileName: p.fileName }, g.lines, U, g.date, g.store); });
    return { docs: out.length, first: out[0].id, last: out[out.length - 1].id, lines: out.reduce(function (a, x) { return a + x.lines; }, 0), qty: out.reduce(function (a, x) { return a + x.qty; }, 0), total: Math.round(out.reduce(function (a, x) { return a + x.total; }, 0) * 100) / 100 };
  });

  /* =====================================================================
     HO TRCE – transfer to a Central TRCE engineer or a Branch TRCE account
     HO available goes down at once; the recipient's stock goes up only on receipt.
     ===================================================================== */
  function dispatchMoves(t, U, remarks) {
    t.lines.forEach(function (l) {
      cmove(t.from || HO, l.code, 'AVL', -l.qty);
      cmove(t.to, l.code, 'TRN', l.qty);
      ctxn('COMP_TRANSFER', l.code, l.qty, place(t.from || HO, 'AVL'), place(t.to, 'TRN'), t.id + ' → ' + S.compOwnerName(t.to), U, remarks);
    });
  }
  function notifyRecipient(t, U) {
    var to = S.compOwnerUsers(t.to).map(function (u) { return u.userId; });
    notify({ event: 'COMP_TRANSFER', userIds: to, ref: t.id, subject: '[SIMS] Components on the way to you – ' + t.id, body: t.lines.map(function (l) { return l.qty + ' × ' + l.name; }).join(', ') + ' from ' + S.hoName(t.from || HO) + (t.courier ? ' via ' + t.courier + (t.docketNo ? ' ' + t.docketNo : '') : '') + '. Confirm receipt in SIMS (Components → Receive components) when they arrive.' });
  }
  /* 1.3.4 – recipient reference from an Excel row: TRCE user ID, branch code of a shared Branch TRCE (or of a branch with
     one Branch TRCE), the owner key, or the exact name */
  S.compRecipientRef = function (v) {
    v = str(v); if (!v) return null;
    var all = S.compRecipients(), up = v.toUpperCase(), nm = v.toLowerCase().replace(/\s+/g, ' ');
    var hit = all.filter(function (x) { return x.owner.toUpperCase() === up || (x.userId && x.userId.toUpperCase() === up); })[0]; if (hit) return hit;
    var u = S.users.filter(function (x) { return String(x.userId).toUpperCase() === up && x.active !== false; })[0];
    if (u) { var o = S.compOwnerOfUser(u); return all.filter(function (x) { return x.owner === o; })[0] || null; }
    var br = all.filter(function (x) { return x.role === 'BRANCH_TRCE' && String(x.branch).toUpperCase() === up; }); if (br.length === 1) return br[0];
    var byName = all.filter(function (x) { return String(x.name).toLowerCase().replace(/\s+/g, ' ') === nm; });
    return byName.length === 1 ? byName[0] : null;
  };
  S.compRecipientCode = function (x) { return x.userId || x.branch; };
  /* 1.3.4 – Component transfer, Excel bulk upload (HO TRCE). Same action as a single transfer (p.rows), so the server
     permission list does not change. Rows with the same recipient + HO store + date + courier + docket + draft become one
     transfer (CTR-…). Every row is checked first and the HO available stock for the whole file: one wrong row → nothing moves. */
  function compTransferBulk(p, U) {
    var rows = p.rows || []; need(rows.length, 'The file has no data rows.'); need(rows.length <= 1000, 'Upload at most 1000 rows at a time.');
    var groups = [], gi = {}, use = {}, file = str(p.fileName) || 'Excel';
    rows.forEach(function (r, i) {
      var n = 'Row ' + (i + 2) + ': ';
      var rc = S.compRecipientRef(r.to);
      need(rc, n + 'TRCE recipient "' + str(r.to) + '" not found – use the user ID of the Central TRCE engineer / Branch TRCE (sheet TRCE recipients).');
      var c = S.compRef(r.code || r.name);
      need(c, n + 'component "' + (str(r.code) || str(r.name)) + '" is not in the Components Master (use the component code, exact part number or exact name).');
      need(c.active !== false, n + c.name + ' is inactive in the Components Master.');
      var qv = str(r.qty), q = Number(qv);
      need(qv !== '' && isFinite(q) && q === Math.floor(q) && q >= 1, n + 'quantity must be a whole number of 1 or more (found "' + qv + '").');
      var from; try { from = storeFor(U, str(r.from) || p.from); } catch (e) { need(false, n + e.message); }
      var d; try { d = dateOk(str(r.date) || S.todayStr(), 'transfer date'); } catch (e) { need(false, n + e.message); }
      var dv = str(r.draft).toLowerCase(), draft = /^(y|yes|draft|true|1)$/.test(dv);
      need(!dv || draft || /^(n|no|false|0|dispatch|dispatch now)$/.test(dv), n + 'Save as draft must be Yes or No (found "' + str(r.draft) + '").');
      var courier = str(r.courier);
      need(courier.toLowerCase() !== 'others', n + 'type the courier / transporter name instead of "Others".');
      var key = [rc.owner, from, d, courier.toUpperCase(), str(r.docketNo).toUpperCase(), draft ? 1 : 0].join('|');
      if (gi[key] === undefined) { gi[key] = groups.length; groups.push({ rc: rc, from: from, date: d, courier: courier, docketNo: str(r.docketNo), draft: draft, remarks: [], lines: [], rows: [] }); }
      var g = groups[gi[key]];
      g.rows.push(i + 2);
      if (str(r.remarks) && g.remarks.indexOf(str(r.remarks)) < 0) g.remarks.push(str(r.remarks));
      var ex = g.lines.filter(function (l) { return l.code === c.code; })[0];
      if (ex) ex.qty += q; else g.lines.push({ code: c.code, name: c.name, qty: q, unitPrice: S.compUnitCost(c.code), received: 0, short: 0 });
      need(g.lines.length <= 100, n + 'at most 100 component lines in one transfer to ' + rc.name + '.');
      if (!draft) { var k = from + '|' + c.code, x = use[k] = use[k] || { from: from, code: c.code, name: c.name, q: 0, rows: [] }; x.q += q; x.rows.push(i + 2); }
    });
    Object.keys(use).forEach(function (k) {
      var x = use[k], av = S.compRow(x.from, x.code).AVL;
      need(av >= x.q, x.name + ': ' + (x.from === HO ? 'HO' : S.locCode(x.from)) + ' has only ' + av + ' available; the file dispatches ' + x.q + ' (row' + (x.rows.length > 1 ? 's ' : ' ') + x.rows.slice(0, 15).join(', ') + (x.rows.length > 15 ? '…' : '') + ').');
    });
    tokenOnce('CTFB', p);
    var out = [], perOwner = {};
    groups.forEach(function (g) {
      var id = nextId('CTR'), rc = g.rc;
      var t = { id: id, ts: iso(), date: g.date, status: g.draft ? 'DRAFT' : 'IN_TRANSIT', from: g.from, to: rc.owner, toUser: rc.userId, toName: rc.name, toRole: rc.role, toBranch: rc.branch,
        lines: g.lines, courier: g.courier, docketNo: g.docketNo, dispatchDate: '', remarks: g.remarks.join('; '), bulk: true, fileName: file, by: U.userId, byName: U.name, receipts: [], history: [] };
      if (!g.draft) { t.dispatchDate = g.date; t.dispatchedAt = iso(); t.dispatchedBy = U.userId; t.dispatchedByName = U.name; guard('once', 'CTD:' + id); }
      insert('componentTransfers', t);
      history('componentTransfers', id, (g.draft ? 'Draft saved' : 'Dispatched to ' + rc.name + (g.courier ? ' via ' + g.courier + (g.docketNo ? ' ' + g.docketNo : '') : '')) + ' (Excel ' + file + ', row' + (g.rows.length > 1 ? 's ' : ' ') + g.rows.join(', ') + ')', t.remarks, U);
      if (!g.draft) { dispatchMoves(t, U, t.remarks); (perOwner[t.to] = perOwner[t.to] || []).push(t); }
      out.push(t);
    });
    // one message per recipient (not per transfer)
    Object.keys(perOwner).forEach(function (o) {
      var ts = perOwner[o]; if (ts.length === 1) return notifyRecipient(ts[0], U);
      notify({ event: 'COMP_TRANSFER', userIds: S.compOwnerUsers(o).map(function (u) { return u.userId; }), ref: ts[0].id, subject: '[SIMS] Components on the way to you – ' + ts.length + ' transfers (' + ts.map(function (t) { return t.id; }).join(', ') + ')',
        body: ts.map(function (t) { return t.id + ': ' + t.lines.map(function (l) { return l.qty + ' × ' + l.name; }).join(', ') + ' from ' + S.hoName(t.from || HO) + (t.courier ? ' via ' + t.courier + (t.docketNo ? ' ' + t.docketNo : '') : ''); }).join(' | ') + '. Confirm receipt in SIMS (Components → Receive components) when they arrive.' });
    });
    var sent = out.filter(function (t) { return t.status !== 'DRAFT'; }), units = function (l) { return l.reduce(function (a, t) { return a + t.lines.reduce(function (b, x) { return b + x.qty; }, 0); }, 0); };
    insert('activity', { id: nextId('ACT'), ts: iso(), user: U.userId, name: U.name, role: U.role, branch: U.branch, event: 'COMP_TRANSFER_BULK', detail: 'Component transfer Excel ' + file + ': ' + out.length + ' transfer(s) ' + out[0].id + (out.length > 1 ? ' – ' + out[out.length - 1].id : '') + ', ' + rows.length + ' row(s), ' + units(out) + ' unit(s)', agent: '' });
    return { transfers: out.length, first: out[0].id, last: out[out.length - 1].id, dispatched: sent.length, drafts: out.length - sent.length, recipients: Object.keys(out.reduce(function (m, t) { m[t.to] = 1; return m; }, {})).length,
      lines: out.reduce(function (a, t) { return a + t.lines.length; }, 0), qty: units(out), inTransit: units(sent) };
  }
  action('compTransfer', ['HO_TRCE'], function (p, U) { if (p.rows) return compTransferBulk(p, U); var from = storeFor(U, p.from);
    var rc = S.compRecipients().filter(function (x) { return x.owner === p.to; })[0];
    need(rc, 'Select the Central TRCE engineer or Branch TRCE who receives the components.');
    var d = dateOk(p.date || S.todayStr(), 'transfer date');
    var L = lines(p.lines).map(function (l) { return { code: l.code, name: l.name, qty: l.qty, unitPrice: S.compUnitCost(l.code), received: 0, short: 0 }; });
    var courier = str(p.courier) ? K.courierOf(p) : '';
    tokenOnce('CTF', p);
    var id = nextId('CTR'), draft = !!p.draft;
    var t = { id: id, ts: iso(), date: d, status: draft ? 'DRAFT' : 'IN_TRANSIT', from: from, to: rc.owner, toUser: rc.userId, toName: rc.name, toRole: rc.role, toBranch: rc.branch,
      lines: L, courier: courier, docketNo: str(p.docketNo), dispatchDate: '', remarks: str(p.remarks), by: U.userId, byName: U.name, receipts: [], history: [] };
    if (!draft) {
      t.dispatchDate = dateOk(p.dispatchDate || S.todayStr(), 'dispatch date', d, 'the transfer date'); t.dispatchedAt = iso(); t.dispatchedBy = U.userId; t.dispatchedByName = U.name;
      L.forEach(function (l) { var av = S.compRow(from, l.code).AVL; need(av >= l.qty, l.name + ': ' + (from === HO ? 'HO' : S.locCode(from)) + ' has only ' + av + ' available, ' + l.qty + ' asked.'); });
      guard('once', 'CTD:' + id);
    }
    insert('componentTransfers', t);
    history('componentTransfers', id, draft ? 'Draft saved' : 'Dispatched to ' + rc.name + (courier ? ' via ' + courier + (t.docketNo ? ' ' + t.docketNo : '') : ''), t.remarks, U);
    if (!draft) { dispatchMoves(t, U, t.remarks); notifyRecipient(t, U); }
    return { id: id, status: t.status };
  });
  action('compDispatchDraft', ['HO_TRCE'], function (p, U) {
    var t = find('componentTransfers', p.id); need(t, 'Transfer not found.'); need(t.status === 'DRAFT', t.id + ' is not a draft.');
    var from = storeFor(U, t.from || HO);
    need(S.compOwnerUsers(t.to).length, S.compOwnerName(t.to) + ' is no longer an active TRCE account.');
    var courier = str(p.courier) ? K.courierOf(p) : t.courier;
    var dd = dateOk(p.dispatchDate || S.todayStr(), 'dispatch date', t.date, 'the transfer date');
    guard('once', 'CTD:' + t.id);
    t.lines.forEach(function (l) { activeComp(l.code); var av = S.compRow(from, l.code).AVL; need(av >= l.qty, l.name + ': ' + (from === HO ? 'HO' : S.locCode(from)) + ' has only ' + av + ' available, ' + l.qty + ' asked.'); });
    t = update('componentTransfers', t.id, { status: 'IN_TRANSIT', courier: courier, docketNo: str(p.docketNo) || t.docketNo, dispatchDate: dd, dispatchedAt: iso(), dispatchedBy: U.userId, dispatchedByName: U.name });
    history('componentTransfers', t.id, 'Dispatched to ' + t.toName + (courier ? ' via ' + courier : ''), p.remarks, U);
    dispatchMoves(t, U, p.remarks || t.remarks); notifyRecipient(t, U);
    return { id: t.id, status: 'IN_TRANSIT' };
  });
  // Cancel: a draft, or a dispatched transfer nothing of which has been received (stock returns to HO available)
  action('compCancelTransfer', ['HO_TRCE'], function (p, U) {
    var t = find('componentTransfers', p.id); need(t, 'Transfer not found.');
    var from = storeFor(U, t.from || HO);
    need(str(p.remarks).length >= 5, 'Give the reason for cancelling (at least 5 characters).');
    need(t.status === 'DRAFT' || (t.status === 'IN_TRANSIT' && !(t.receipts || []).length), t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED' ? 'Part of ' + t.id + ' has been received – the recipient confirms the rest or closes it short.' : t.id + ' can no longer be cancelled (' + S.CT_STATUS[t.status].label + ').');
    guard('once', 'CTX:' + t.id);
    if (t.status === 'IN_TRANSIT') t.lines.forEach(function (l) {
      cmove(t.to, l.code, 'TRN', -l.qty); cmove(from, l.code, 'AVL', l.qty);
      ctxn('COMP_TRANSFER_CANCEL', l.code, l.qty, place(t.to, 'TRN'), place(from, 'AVL'), t.id + ' cancelled', U, p.remarks, 'Cancelled by HO TRCE ' + U.name);
    });
    var was = t.status;
    update('componentTransfers', t.id, { status: 'CANCELLED', cancelledAt: iso(), cancelledBy: U.userId, cancelledByName: U.name, cancelReason: str(p.remarks) });
    history('componentTransfers', t.id, 'Cancelled' + (was === 'IN_TRANSIT' ? ' · stock back in HO' : ''), p.remarks, U);
    if (was === 'IN_TRANSIT') notify({ event: 'COMP_TRANSFER_CANCELLED', userIds: S.compOwnerUsers(t.to).map(function (u) { return u.userId; }), ref: t.id, subject: '[SIMS] Component transfer ' + t.id + ' cancelled by HO TRCE', body: str(p.remarks) });
    return { id: t.id, status: 'CANCELLED' };
  });

  /* =====================================================================
     Recipient – confirm receipt (credited only now). Line by line:
     received now, the rest either still expected (partially received) or
     closed as short (short goes to HO's shortage list, never silently lost).
     ===================================================================== */
  S.ctPending = function (t, l) { return l.qty - (l.received || 0) - (l.short || 0); };
  action('compReceive', ['TRCE_ENGINEER', 'BRANCH_TRCE'], function (p, U) {
    var t = find('componentTransfers', p.id); need(t, 'Transfer not found.');
    need(mayAct(U, t.to), t.id + ' is for ' + t.toName + '. Only the recipient confirms receipt.');
    need(t.status === 'IN_TRANSIT' || t.status === 'PARTIALLY_RECEIVED', t.id + ' is not waiting for receipt (' + S.CT_STATUS[t.status].label + ').');
    var rd = dateOk(p.receiptDate, 'receipt date', t.dispatchDate, 'the dispatch date');
    var n = (t.receipts || []).length;
    guard('once', 'CRC:' + t.id + ':' + n);          // the same receipt cannot be confirmed twice (two tabs, double tap)
    var closeShort = !!p.closeShort, got = p.received || {}, rl = [], gotAll = 0, shortAll = 0;
    var newLines = t.lines.map(function (l, i) {
      var pend = S.ctPending(t, l), g = got[i] === undefined || got[i] === '' ? (closeShort ? 0 : pend) : int(got[i]);
      need(isFinite(g) && g >= 0 && g <= pend, l.name + ': received quantity must be between 0 and ' + pend + ' (still to receive).');
      var sh = closeShort ? pend - g : 0;
      if (g) { cmove(t.to, l.code, 'TRN', -g); cmove(t.to, l.code, 'AVL', g); ctxn('COMP_RECEIPT', l.code, g, place(t.to, 'TRN'), place(t.to, 'AVL'), t.id + ' / recd ' + rd, U, p.remarks); }
      if (sh) { cmove(t.to, l.code, 'TRN', -sh); cmove(t.from || HO, l.code, 'SHT', sh); ctxn('COMP_SHORT', l.code, sh, place(t.to, 'TRN'), place(t.from || HO, 'SHT'), t.id + ' / short on receipt ' + rd, U, p.remarks, 'Pending HO TRCE'); }
      gotAll += g; shortAll += sh;
      rl.push({ code: l.code, name: l.name, dispatched: l.qty, received: g, short: sh, pendingAfter: pend - g - sh });
      return Object.assign({}, l, { received: (l.received || 0) + g, short: (l.short || 0) + sh });
    });
    need(gotAll > 0 || shortAll > 0, 'Enter the quantity received' + (closeShort ? '' : ', or tick “Close as short” if nothing more will come') + '.');
    var pendingLeft = newLines.some(function (l) { return l.qty - l.received - l.short > 0; }), anyShort = newLines.some(function (l) { return l.short > 0; });
    var status = pendingLeft ? 'PARTIALLY_RECEIVED' : anyShort ? 'SHORT_RECEIVED' : 'RECEIVED';
    var rid = nextId('CRC');
    insert('componentReceipts', { id: rid, ts: iso(), transferId: t.id, receiptDate: rd, owner: t.to, lines: rl, received: gotAll, short: shortAll, closeShort: closeShort, remarks: str(p.remarks), by: U.userId, byName: U.name });
    update('componentTransfers', t.id, { lines: newLines, status: status, receipts: (t.receipts || []).concat([rid]), lastReceiptDate: rd, receivedAt: pendingLeft ? (t.receivedAt || '') : iso() });
    history('componentTransfers', t.id, 'Receipt ' + rid + ' on ' + rd + ': ' + gotAll + ' received' + (shortAll ? ', ' + shortAll + ' short' : '') + (pendingLeft ? ', rest still in transit' : ''), p.remarks, U);
    var shorts = rl.filter(function (l) { return l.short; });
    shorts.forEach(function (l) {
      insert('componentAdjustments', { id: nextId('CAJ'), ts: iso(), type: 'SHORTAGE', status: 'OPEN', transferId: t.id, receiptId: rid, store: t.from || HO, owner: t.to, ownerName: t.toName, code: l.code, name: l.name, qty: l.short,
        unitCost: S.compUnitCost(l.code), value: l.short * S.compUnitCost(l.code), reason: 'Short on receipt of ' + t.id + (p.remarks ? ' · ' + str(p.remarks) : ''), by: U.userId, byName: U.name, history: [] });
    });
    notify({ event: 'COMP_RECEIVED', roles: ['HO_TRCE'], ref: t.id, subject: '[SIMS] ' + t.toName + ' received components – ' + t.id, body: gotAll + ' unit(s) received on ' + rd + (pendingLeft ? '; the rest is still in transit.' : '.') });
    if (shortAll) notify({ event: 'COMP_SHORT', roles: ['HO_TRCE'], ref: t.id, severity: 'crit', subject: '[SIMS] Component shortage on ' + t.id + ': ' + shortAll + ' unit(s) not received by ' + t.toName,
      body: shorts.map(function (l) { return l.short + ' × ' + l.name; }).join(', ') + '. Resolve it under Components → Transfer components → Shortages.' });
    return { id: rid, status: status, received: gotAll, short: shortAll };
  });
  action('compResolveShort', ['HO_TRCE'], function (p, U) {
    var a = find('componentAdjustments', p.id); need(a && a.type === 'SHORTAGE', 'Shortage not found.');
    var store = storeFor(U, a.store || HO);
    need(a.status === 'OPEN', a.id + ' is already resolved.');
    need(S.SHORT_RESOLUTION[p.resolution], 'Choose how the shortage is resolved.');
    need(str(p.remarks).length >= 5, 'Remarks are required (at least 5 characters).');
    guard('once', 'CAJR:' + a.id);
    cmove(store, a.code, 'SHT', -a.qty);
    var to = p.resolution === 'RECOVERED' ? a.owner : p.resolution === 'RETURNED_HO' ? store : '';
    if (to) cmove(to, a.code, 'AVL', a.qty);
    ctxn('COMP_SHORT_RESOLVE', a.code, a.qty, place(store, 'SHT'), to ? place(to, 'AVL') : { loc: '-', ledger: 'WRITE_OFF', status: 'Written off' }, a.id + ' / ' + a.transferId + ' / ' + p.resolution, U, p.remarks, S.SHORT_RESOLUTION[p.resolution] + ' · HO TRCE ' + U.name);
    update('componentAdjustments', a.id, { status: 'RESOLVED', resolution: p.resolution, resolvedAt: iso(), resolvedBy: U.userId, resolvedByName: U.name, resolutionRemarks: str(p.remarks) });
    history('componentAdjustments', a.id, 'Resolved: ' + S.SHORT_RESOLUTION[p.resolution], p.remarks, U);
    if (p.resolution === 'RECOVERED') notify({ event: 'COMP_SHORT_RESOLVED', userIds: S.compOwnerUsers(a.owner).map(function (u) { return u.userId; }), ref: a.id, subject: '[SIMS] ' + a.qty + ' × ' + a.name + ' added to your component stock (shortage ' + a.transferId + ' found)', body: str(p.remarks) });
    return { id: a.id };
  });

  /* =====================================================================
     Consumption during repair – from the engineer's OWN stock only,
     linked to the faulty spare (FLT-…) or a UPS / other repair job (RJ-…).
     ===================================================================== */
  function consume(target, parts, U, o) {
    var owner = S.compOwnerOfUser(U);
    need(owner && !S.isHO(owner), 'Only Central TRCE engineers and Branch TRCE use components in repairs.');
    var L = lines(parts);
    var batch = nextId('CCB');
    guard('once', 'CCB:' + batch);                    // same batch number from two tabs → the second is refused by the server
    tokenOnce('CC', o);
    var ids = [], total = 0, now = iso(), day = S.todayStr();
    // 1.3.6: the day the components were actually used (default today) – TRCE KPI "components booked on the same day"
    var usedDate = str(o.usedDate) || day;
    need(/^\d{4}-\d{2}-\d{2}$/.test(usedDate) && usedDate <= day, 'Date used cannot be in the future.');
    L.forEach(function (l) {
      var av = S.compRow(owner, l.code).AVL;
      need(av >= l.qty, l.name + ': you have ' + av + ' available, ' + l.qty + ' entered. Consumption cannot exceed your stock.');
      var cost = S.compUnitCost(l.code), id = nextId('CC');
      cmove(owner, l.code, 'AVL', -l.qty);
      ctxn('COMP_CONSUME', l.code, l.qty, place(owner, 'AVL'), { loc: target.repairId, ledger: 'CONSUMED', status: 'Used in repair ' + target.repairId }, target.repairId + ' / ' + id + (target.serial ? ' / S/N ' + target.serial : ''), U, o.remarks);
      insert('componentConsumption', { id: id, batch: batch, ts: now, date: day, usedDate: usedDate, repairType: target.type, repairId: target.repairId, spare: target.spare || '', spareDesc: target.desc || '', serial: target.serial || '',
        callNo: target.callNo || '', code: l.code, name: l.name, qty: l.qty, unitCost: cost, totalCost: Math.round(cost * l.qty * 100) / 100, engineer: U.userId, engineerName: U.name, engineerEmp: U.empId || U.userId,
        role: U.role, owner: owner, branch: S.compOwnerBranch(owner), repairStatusAt: target.status || '', remarks: str(o.remarks), status: 'ACTIVE', reversedQty: 0 });
      ids.push(id); total += cost * l.qty;
    });
    return { batch: batch, ids: ids, lines: L.length, qty: L.reduce(function (a, l) { return a + l.qty; }, 0), cost: Math.round(total * 100) / 100 };
  }
  function faultyTarget(f) { return { type: 'FAULTY', repairId: f.id, spare: f.spare, desc: S.spareName(f.spare), serial: f.oldSerial, callNo: f.callNo, status: f.status }; }
  // called by repairOutcome in js/core.js (same transaction: outcome + consumption are saved together or not at all)
  S.consumeForRepair = function (f, parts, U, o) { return consume(faultyTarget(f), parts, U, o || {}); };
  action('compConsume', ['TRCE_ENGINEER', 'BRANCH_TRCE'], function (p, U) {
    var target;
    if (p.faultyId) {
      var f = find('faulty', p.faultyId); need(f, 'Faulty unit ' + p.faultyId + ' not found.');
      K.repairActor(f, U);
      need(['REPAIR_IN_PROGRESS', 'AWAITING_REPAIR', 'SCRAP_RECOMMENDED', 'REPAIRED'].indexOf(f.status) >= 0 && (f.status === 'REPAIR_IN_PROGRESS' || f.status === 'AWAITING_REPAIR' || f.repairedBy === U.userId || f.technician === U.userId),
        f.id + ' is not on your repair bench (' + S.FLT_STATUS[f.status].label + ').');
      if (f.status === 'AWAITING_REPAIR') {   // using parts means the repair has started
        update('faulty', f.id, { status: 'REPAIR_IN_PROGRESS', repairStartedAt: iso(), technician: U.userId, technicianName: U.name });
        history('faulty', f.id, 'Repair started at ' + S.locName(f.location) + ' (components used)', '', U);
        f = find('faulty', f.id);
      }
      target = faultyTarget(f);
    } else if (p.jobId) {
      var j = find('repairJobs', p.jobId); need(j, 'Repair job not found.'); need(j.by === U.userId || S.compOwnerOfUser(U) === j.owner, j.id + ' belongs to ' + j.byName + '.');
      need(j.status === 'IN_PROGRESS', j.id + ' is closed (' + S.JOB_STATUS[j.status].label + ').');
      target = { type: 'JOB', repairId: j.id, desc: j.unit, serial: j.serial, callNo: j.callNo, status: j.status };
    } else {
      // new UPS / other repair job, created with its first consumption
      need(str(p.job && p.job.unit), 'Describe the unit being repaired (e.g. UPS 10 kVA online, inverter PCB).');
      var jid = nextId('RJ');
      var jb = { id: jid, ts: iso(), unit: str(p.job.unit), serial: str(p.job.serial), callNo: str(p.job.callNo), customer: str(p.job.customer), status: 'IN_PROGRESS', startedAt: iso(), findings: str(p.job.findings),
        owner: S.compOwnerOfUser(U), branch: S.compOwnerBranch(S.compOwnerOfUser(U)), by: U.userId, byName: U.name, history: [] };
      insert('repairJobs', jb); history('repairJobs', jid, 'Repair job opened', jb.findings, U);
      target = { type: 'JOB', repairId: jid, desc: jb.unit, serial: jb.serial, callNo: jb.callNo, status: 'IN_PROGRESS' };
    }
    var res = consume(target, p.parts, U, p);
    var hcoll = target.type === 'FAULTY' ? 'faulty' : 'repairJobs';
    history(hcoll, target.repairId, 'Components used: ' + p.parts.filter(function (x) { return x && x.code; }).map(function (x) { return int(x.qty) + ' × ' + S.compName(x.code); }).join(', ') + ' (₹' + res.cost + ')', p.remarks, U);
    res.repairId = target.repairId;
    return res;
  });
  action('updateRepairJob', ['TRCE_ENGINEER', 'BRANCH_TRCE'], function (p, U) {
    var j = find('repairJobs', p.id); need(j, 'Repair job not found.'); need(j.by === U.userId || S.compOwnerOfUser(U) === j.owner, 'Only ' + j.byName + ' can update ' + j.id + '.');
    need(S.JOB_STATUS[p.status], 'Choose the repair status.');
    need(j.status === 'IN_PROGRESS', j.id + ' is already closed.');
    if (p.status !== 'IN_PROGRESS') need(str(p.findings || j.findings), 'Enter the repair findings.');
    update('repairJobs', j.id, { status: p.status, findings: str(p.findings) || j.findings, completedAt: p.status === 'IN_PROGRESS' ? '' : iso() });
    history('repairJobs', j.id, S.JOB_STATUS[p.status].label, p.findings, U);
    return { id: j.id };
  });
  // Authorised correction: HO TRCE puts (part of) a consumption back into the engineer's stock, with mandatory remarks.
  action('compReverse', ['HO_TRCE'], function (p, U) { storeFor(U);
    var c = find('componentConsumption', p.id); need(c, 'Consumption record not found.');
    var left = c.qty - (c.reversedQty || 0), q = int(p.qty === undefined || p.qty === '' ? left : p.qty);
    need(left > 0, c.id + ' has already been fully reversed.');
    need(q >= 1 && q <= left, 'Reverse between 1 and ' + left + '.');
    need(str(p.remarks).length >= 10, 'A reversal needs remarks (at least 10 characters) – they go on the audit trail.');
    guard('once', 'CCR:' + c.id + ':' + (c.reversals || []).length);
    cmove(c.owner, c.code, 'AVL', q);
    var aid = nextId('CAJ');
    insert('componentAdjustments', { id: aid, ts: iso(), type: 'REVERSAL', status: 'POSTED', consumptionId: c.id, repairId: c.repairId, owner: c.owner, ownerName: c.engineerName, code: c.code, name: c.name, qty: q,
      unitCost: c.unitCost, value: q * c.unitCost, reason: str(p.remarks), by: U.userId, byName: U.name, history: [] });
    ctxn('COMP_REVERSAL', c.code, q, { loc: c.repairId, ledger: 'CONSUMED', status: 'Used in repair ' + c.repairId }, place(c.owner, 'AVL'), aid + ' / ' + c.id, U, p.remarks, 'Authorised by HO TRCE ' + U.name);
    var rev = (c.reversedQty || 0) + q;
    update('componentConsumption', c.id, { reversedQty: rev, status: rev >= c.qty ? 'REVERSED' : 'PARTLY_REVERSED', reversals: (c.reversals || []).concat([{ id: aid, qty: q, ts: iso(), by: U.userId, name: U.name, remarks: str(p.remarks) }]) });
    notify({ event: 'COMP_REVERSAL', userIds: S.compOwnerUsers(c.owner).map(function (u) { return u.userId; }), ref: c.id, subject: '[SIMS] Component consumption ' + c.id + ' corrected: ' + q + ' × ' + c.name + ' back in your stock', body: str(p.remarks) + ' – ' + U.name });
    return { id: aid };
  });

  /* ---------------- queries for screens and reports ---------------- */
  S.compConsumedNet = function (c) { return c.qty - (c.reversedQty || 0); };
  S.compStockList = function (filter) {   // one row per owner × component (the componentStock structure of the specification)
    filter = filter || {}; var out = [], s = st(), cons = {}, recv = {}, last = {};
    (s.componentConsumption || []).forEach(function (c) { var k = c.owner + '|' + c.code; cons[k] = (cons[k] || 0) + S.compConsumedNet(c); last[k] = c.ts > (last[k] || '') ? c.ts : last[k]; });
    (s.componentReceipts || []).forEach(function (r) { r.lines.forEach(function (l) { var k = r.owner + '|' + l.code; recv[k] = (recv[k] || 0) + l.received; last[k] = r.ts > (last[k] || '') ? r.ts : last[k]; }); });
    Object.keys(s.componentStock || {}).forEach(function (o) {
      if (filter.owner && o !== filter.owner) return;
      Object.keys(s.componentStock[o]).forEach(function (code) {
        var r = s.componentStock[o][code], k = o + '|' + code, c = S.component(code) || {};
        if (!filter.all && !r.AVL && !r.TRN && !r.SHT && !cons[k] && !recv[k]) return;
        out.push({ ownerType: S.compOwnerType(o), ownerId: S.isHO(o) ? o : o.slice(2), owner: o, ownerName: S.compOwnerName(o), branch: S.compOwnerBranch(o), componentCode: code, name: c.name || code, category: c.category || '', uom: c.uom || '',
          availableQty: r.AVL || 0, inTransitQty: r.TRN || 0, shortQty: r.SHT || 0, consumedQty: cons[k] || 0, receivedQty: recv[k] || 0, unitCost: S.compUnitCost(code), value: (r.AVL || 0) * S.compUnitCost(code), lastUpdated: last[k] || '',
          min: o === HO ? Number(c.minStock) || 0 : S.isHO(o) ? 0 : Number(c.minStockUser) || 0 });
      });
    });
    return out;
  };
  S.compLow = function (owner) { return S.compStockList({ owner: owner }).filter(function (r) { return r.min && r.availableQty < r.min; }); };
  S.compHoLow = function () {   // HO: every active component below its minimum, including ones never inwarded
    return (st().componentMaster || []).filter(function (c) { return c.active !== false && Number(c.minStock) > 0 && S.compRow(HO, c.code).AVL < Number(c.minStock); })
      .map(function (c) { return { owner: HO, componentCode: c.code, name: c.name, category: c.category, availableQty: S.compRow(HO, c.code).AVL, min: Number(c.minStock) }; });
  };
  // what a user may see: HO TRCE all, a TRCE user only their own owner
  S.compScope = function (U) { var o = S.compOwnerOfUser(U); return U.role === 'HO_TRCE' || U.role === 'HO_ADMIN' ? function () { return true; } : function (rec) { return rec.owner === o || rec.to === o; }; };

  /* ---------------- reminders: low component stock, receipts not confirmed ---------------- */
  (S.sweepHooks = S.sweepHooks || []).push(function (seen, today) {
    var meta = st().meta, ms = st().componentMaster || [];
    if (!ms.length) return;
    S.compHoLow().forEach(function (x) {
      var key = 'C|HO|' + x.componentCode; seen[key] = 1;
      if (!(meta.notified || {})[key]) { K.setMetaMap('notified', key, today);
        notify({ event: 'COMP_LOW_STOCK', roles: ['HO_TRCE', 'HO_ADMIN'], ref: x.componentCode, severity: 'warn', subject: '[SIMS] Low component stock at HO: ' + x.name + ' (' + x.availableQty + ' < min ' + x.min + ')', body: 'Inward more ' + x.name + ' (' + x.componentCode + ').' }); }
    });
    S.compOwners().forEach(function (o) {
      if (S.isHO(o)) return;
      S.compLow(o).forEach(function (x) {
        var key = 'C|' + o + '|' + x.componentCode; seen[key] = 1;
        if (!(meta.notified || {})[key]) { K.setMetaMap('notified', key, today);
          notify({ event: 'COMP_LOW_STOCK', roles: ['HO_TRCE', 'HO_ADMIN'], ref: x.componentCode,   // 1.4.3 SLA sheet: HO TRCE + HO Admin only severity: 'warn',
            subject: '[SIMS] Low component stock: ' + x.name + ' with ' + x.ownerName + ' (' + x.availableQty + ' < min ' + x.min + ')', body: 'HO TRCE can transfer more from HO stock.' }); }
      });
    });
    var days = C.componentReceiptReminderDays || 3;
    (st().componentTransfers || []).forEach(function (t) {
      if (t.status !== 'IN_TRANSIT' && t.status !== 'PARTIALLY_RECEIVED') return;
      var key = 'CTR|' + t.id; seen[key] = 1;
      if (S.daysBetween(t.dispatchedAt || t.ts, K.now()) >= days && !(meta.notified || {})[key]) { K.setMetaMap('notified', key, today);
        notify({ event: 'COMP_AWAITING_RECEIPT', userIds: S.compOwnerUsers(t.to).map(function (u) { return u.userId; }), roles: ['HO_TRCE'], ref: t.id, severity: 'warn',
          subject: '[SIMS] Components awaiting your receipt for ' + days + '+ days – ' + t.id, body: t.toName + ': confirm receipt (or close short) under Components → Receive components.' }); }
    });
  });
})();
