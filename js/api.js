/* =====================================================================
   SIMS data adapters
   - local:          whole state kept in this browser (localStorage)
   - powerautomate:  snapshot read + change-set commit to HTTP-triggered
                     Power Automate flows backed by SharePoint lists.
                     Failed commits are queued and retried (offline-safe).
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS, C = window.SIMS_CONFIG;
  var KEY = 'sims.v2.state', QKEY = 'sims.v2.paQueue', CACHE = 'sims.v2.paCache', UKEY = 'sims.v2.usersOverride';   // v2: Prostarm masters (Nov 2026)

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { S.emit('storage-error', e); return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { } }
  S.ls = { get: lsGet, set: lsSet, del: lsDel };

  /* session code from flow SIMS-04 (after a correct password) – sent with every data call; this tab only */
  var TOKKEY = 'sims.tok', sessTok = null;
  try { sessTok = JSON.parse(sessionStorage.getItem(TOKKEY) || 'null'); } catch (e) { }
  function setToken(userId, t, exp) {
    sessTok = t ? { userId: userId, t: t, exp: exp || '' } : null;
    try { if (sessTok) sessionStorage.setItem(TOKKEY, JSON.stringify(sessTok)); else sessionStorage.removeItem(TOKKEY); } catch (e) { }
  }
  /* Every call to a flow costs Power Automate actions (≈25 for one snapshot read) and they all count against the daily
     limit of the flow owner – when it is used up, Microsoft slows the flows down and SIMS looks "hung" or "offline".
     So: few calls, never from hidden tabs or idle screens, and back off when the server is slow or busy. */
  var PAC = C.powerAutomate || {};
  var POLL_MS = (PAC.pollSeconds || 120) * 1000;          // read others' changes while the tab is visible and in use
  var NAV_MS = (PAC.navPullSeconds || 60) * 1000;         // opening another page reads changes only if the last read is older than this
  var IDLE_MS = (PAC.idleStopMinutes || 10) * 60000;      // no clicks / keys for this long → stop reading until the user is back
  var MAX_BACKOFF = (PAC.maxBackoffSeconds || 600) * 1000;
  var lastUse = Date.now();
  if (typeof document !== 'undefined' && document.addEventListener) ['click', 'keydown', 'touchstart', 'wheel'].forEach(function (ev) {
    document.addEventListener(ev, function () { var was = lastUse; lastUse = Date.now(); if (lastUse - was > IDLE_MS && S.adapter && S.adapter.wake) S.adapter.wake(); }, { capture: true, passive: true });
  });
  function visible() { return typeof document === 'undefined' || document.visibilityState !== 'hidden'; }
  function idle() { return Date.now() - lastUse > IDLE_MS; }
  function backoff(base, n, e) { return Math.max(e && e.retryAfter || 0, Math.min(MAX_BACKOFF, base * Math.pow(2, Math.max(0, n - 1)))); }
  function netError(e, url, ms) {
    if (e && e.name === 'AbortError') {
      var x = new Error('The SIMS server (Power Automate) did not answer within ' + Math.round(ms / 1000) + ' s – it is busy or slowed down. SIMS retries automatically; wait a minute before trying again.');
      x.timeout = true; return x;
    }
    if (e && e.name === 'TypeError') { var y = new Error('No connection to the SIMS server – check the internet connection. SIMS retries automatically.'); y.network = true; return y; }
    return e;
  }
  function postJson(url, body, timeoutMs) {
    var ms = timeoutMs || PAC.timeoutMs || 30000;
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl && setTimeout(function () { ctl.abort(); }, ms);
    var headers = { 'Content-Type': 'application/json' };
    if (C.powerAutomate.sharedKey) headers['x-sims-key'] = C.powerAutomate.sharedKey;
    if (sessTok && url !== C.powerAutomate.authUrl) { headers['x-sims-user'] = sessTok.userId; headers['x-sims-token'] = sessTok.t; }
    return fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body), signal: ctl && ctl.signal })
      .catch(function (e) { clearTimeout(timer); throw netError(e, url, ms); })
      .then(function (r) {
        clearTimeout(timer);
        // 429 = Power Automate throttling; 502/503/504 = flow did not answer in time (busy / slowed down)
        if (r.status === 429 || r.status === 502 || r.status === 503 || r.status === 504) return r.text().then(function () {
          var ra = parseInt(r.headers.get('Retry-After'), 10);
          var e = new Error(r.status === 429 ? 'Power Automate is throttling the SIMS flows (too many requests) – SIMS waits and retries automatically.' : 'The SIMS server (Power Automate) is busy (HTTP ' + r.status + ') – SIMS retries automatically.');
          e.status = r.status; e.busy = true; if (ra > 0) e.retryAfter = ra * 1000;
          throw e;
        });
        if (r.status === 401 && url !== C.powerAutomate.authUrl) return r.text().then(function (t) {
          var e = new Error('Your session has expired – sign in again.'); e.status = 401; e.session = /session/i.test(t);
          if (e.session && S.session && S.session.user) setTimeout(function () { S.emit('session-expired', e); }, 0);
          throw e;
        });
        if (!r.ok) return r.text().then(function (t) {
          var b = null; try { b = JSON.parse(t); } catch (x) { }
          // 409 = the server guard refused the change (stock, duplicate, role, approval) – it will never be accepted, so it is not retried
          var e = new Error(b && b.message ? b.message : 'Server replied ' + r.status + ': ' + t.slice(0, 200)); e.status = r.status; e.body = b; e.rejected = r.status === 409 && !!(b && b.rejected);
          throw e;
        });
        return r.json().catch(function () { return {}; });
      });
  }

  /* ---------------- IndexedDB key-value store (no 5 MB limit like localStorage) ---------------- */
  var idb = (function () {
    var dbp = null;
    function open() {
      if (dbp) return dbp;
      dbp = new Promise(function (res, rej) {
        if (typeof indexedDB === 'undefined') return rej(new Error('no indexedDB'));
        var rq = indexedDB.open('sims', 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { rej(rq.error); };
      });
      return dbp;
    }
    function op(mode, fn) {
      return open().then(function (db) {
        return new Promise(function (res, rej) {
          var t = db.transaction('kv', mode), store = t.objectStore('kv'), out = fn(store);
          t.oncomplete = function () { res(out && out.result); };
          t.onerror = t.onabort = function () { rej(t.error); };
        });
      });
    }
    return {
      get: function (k) { return op('readonly', function (s) { return s.get(k); }); },
      set: function (k, v) { return op('readwrite', function (s) { s.put(v, k); }); },
      del: function (k) { return op('readwrite', function (s) { s.delete(k); }); }
    };
  })();
  S.idb = idb;

  /* ---------------- local adapter ---------------- */
  var saveTimer = null, useIdb = true;
  var local = {
    name: 'local',
    label: 'This browser (IndexedDB)',
    load: function () {
      return idb.get(KEY).then(function (raw) {
        if (raw) return JSON.parse(raw);
        var ls = lsGet(KEY); return ls ? JSON.parse(ls) : null;
      }).catch(function () {
        useIdb = false; local.label = 'This browser (localStorage)';
        var ls = lsGet(KEY); return ls ? JSON.parse(ls) : null;
      });
    },
    persist: function () {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(local.flush, 80);
    },
    flush: function () {
      var json = JSON.stringify(S.state());
      if (useIdb) return idb.set(KEY, json).catch(function (e) { useIdb = false; if (!lsSet(KEY, json)) S.emit('storage-error', e); });
      if (!lsSet(KEY, json)) S.emit('storage-error', new Error('Browser storage is full'));
      return Promise.resolve();
    },
    reset: function () { lsDel(KEY); return idb.del(KEY).catch(function () { }); },
    status: function () { return { online: true, pending: 0, label: 'Saved in this browser' }; }
  };

  /* ---------------- Power Automate adapter ----------------
     Contract (see docs/04-power-automate-flows.md):
       SIMS-01 snapshotUrl  {action:'snapshot', full:true}  →  {base, baseSeq, baseTs, changeSets after baseSeq}
                            {action:'snapshot', sinceSeq:n} →  {baseSeq, baseTs, changeSets with seq > n}
       SIMS-02 commitUrl    {action:'commit', changeSet}   →  {seq}
                            {action:'compact', baseSeq, state, kpi} → {baseSeq, baseTs}
     The flows only store and return JSON; the browser replays change sets onto the base snapshot. */
  /* unsent change sets are kept per user (sims.v2.paQueue.<userId>): several tabs signed in as different users
     must never overwrite – or send – each other's changes */
  var queue = [], qUser = null;
  function qKey(uid) { return QKEY + '.' + String(uid || '').toUpperCase(); }
  function saveQueue() { if (qUser) { if (queue.length) lsSet(qKey(qUser), JSON.stringify(queue)); else lsDel(qKey(qUser)); } }
  function useQueue(uid) {
    uid = String(uid || '').toUpperCase();
    if (!uid || uid === qUser) return;
    qUser = uid; queue = [];
    try { queue = JSON.parse(lsGet(qKey(uid)) || '[]'); } catch (e) { queue = []; }
    // before v1.1.7 one queue was shared by all tabs: take over only this user's change sets from it
    try {
      var old = JSON.parse(lsGet(QKEY) || '[]');
      if (old.length) {
        var mine = old.filter(function (q) { return String(q.user || '').toUpperCase() === uid; }), rest = old.filter(function (q) { return String(q.user || '').toUpperCase() !== uid; });
        mine.forEach(function (q) { if (!queue.some(function (x) { return x.id === q.id; })) queue.push(q); });
        if (rest.length) lsSet(QKEY, JSON.stringify(rest)); else lsDel(QKEY);
      }
    } catch (e) { }
    // 1.2.8: a reminder sweep with hundreds of changes (e.g. one low-stock mail per spare) blocked the queue for good – drop such sets
    var big = queue.filter(function (q) { return q.act === 'sweep' && (q.changes || []).length > SWEEP_MAX; });
    if (big.length) { queue = queue.filter(function (q) { return big.indexOf(q) < 0; }); dropped += big.length; console.warn('SIMS: dropped ' + big.length + ' oversized reminder sweep(s) from the queue'); }
    queue.forEach(function (q) { applied[q.id] = true; });
    saveQueue();
  }
  var SWEEP_MAX = 150, dropped = 0, sweepFails = {};
  // a reminder sweep that cannot be saved is not worth blocking real work for: drop it and reload the true state
  function dropSweep(batch, why) {
    if (queue[0] !== batch) return Promise.resolve();
    queue.shift(); saveQueue(); dropped++; lastError = ''; settle(batch.id, null);
    console.warn('SIMS: reminder sweep ' + batch.id + ' dropped – ' + why);
    fresh = false; clearTimeout(retryTimer); retryTimer = null;
    return pa.loadFresh().then(function (st) {
      if (st && S.session.user) { S.setState(migrate(st)); S.emit('change', { action: 'remote', count: 1, refreshed: true }); saveCache(); }
      S.emit('sync', pa.status());
      return queue.length ? pa.sync() : null;
    }).catch(function (x) { fail(x); retryFull(1); });
  }
  // device copy of the whole data (shown when SharePoint does not answer at sign-in): IndexedDB, written at most every few seconds
  var cacheTimer = null;
  function saveCache(now) {
    clearTimeout(cacheTimer);
    var go = function () { var st = S.state(); if (!st) return; var v = JSON.stringify({ state: st, lastSeq: lastSeq, baseSeq: baseSeq }); idb.set(CACHE, v).then(function () { lsDel(CACHE); }).catch(function () { lsSet(CACHE, v); }); };
    if (now) go(); else cacheTimer = setTimeout(go, 4000);
  }
  function readCache() { return idb.get(CACHE).catch(function () { return null; }).then(function (v) { return v || lsGet(CACHE); }); }
  var syncing = false, lastError = '', lastSeq = 0, baseSeq = 0, baseTs = '', sinceBase = 0, applied = {}, pollTimer = null, lastCsId = null, waiters = {};
  var pullFails = 0, syncFails = 0, syncTimer = null, lastOk = 0, lastErrAt = 0;
  // kind: 'network' (no internet), 'busy' (Power Automate slow / throttled / timed out) or 'server' (the flow answered with an error)
  var lastErrKind = '';
  function fail(e) { lastError = e.message; lastErrKind = e.network ? 'network' : e.busy || e.timeout ? 'busy' : 'server'; lastErrAt = Date.now(); S.emit('sync', pa.status()); }
  function settle(id, err) { var w = waiters[id]; delete waiters[id]; (w || []).forEach(function (f) { try { f(err); } catch (x) { console.error(x); } }); }
  // the server guard refused a change set: drop it, tell the user, and reload from SharePoint so this browser shows the true state
  function rejected(batch, e) {
    queue.shift(); saveQueue(); lastError = '';
    var m0 = (e.body && e.body.message) || e.message, err = new Error(S.prettyGuard ? S.prettyGuard(m0) : m0); err.sims = true; err.rejected = true; err.duplicate = !!(e.body && e.body.duplicate);
    S.emit('commit-rejected', { changeSet: batch, act: batch.act, message: err.message, duplicate: err.duplicate, waiting: !!waiters[batch.id] });
    settle(batch.id, err);
    fresh = false; clearTimeout(retryTimer); retryTimer = null;
    return pa.loadFresh().then(function (st) {
      if (st && S.session.user) { S.setState(migrate(st)); S.emit('change', { action: 'remote', count: 1, refreshed: true }); saveCache(); }
      S.emit('sync', pa.status());
      return queue.length ? pa.sync() : null;
    }).catch(function (x) { fail(x); retryFull(1); });
  }
  // fresh = this page holds a full load from SharePoint (not the device copy); retryTimer = background full reload after a failed load
  var fresh = false, retryTimer = null, lastPull = 0;
  var LOAD_TIMEOUT = 110000;   // full load at sign-in: Power Automate answers within 120 s at most
  var OVERLAP = 10;            // re-read the last few change sets: two saves at the same moment may share a number
  var pa = {
    name: 'powerautomate',
    label: 'Power Automate · SharePoint',
    // full load from SharePoint; on failure the counters are restored so the device copy stays consistent
    loadFresh: function () {
      var keep = { lastSeq: lastSeq, baseSeq: baseSeq, baseTs: baseTs, sinceBase: sinceBase, applied: Object.assign({}, applied) };
      if (!fresh) { applied = {}; queue.forEach(function (q) { applied[q.id] = true; }); }
      return postJson(C.powerAutomate.snapshotUrl, { action: 'snapshot', full: true, sinceSeq: 0 }, LOAD_TIMEOUT)
        .then(function (res) {
          var st = res.base ? migrate(typeof res.base === 'string' ? JSON.parse(res.base) : res.base) : null;
          var sets = (res.changeSets || []).slice().sort(function (a, b) { return a.seq - b.seq; });
          if (!st && sets.length) st = S.emptyState();
          baseSeq = res.baseSeq || 0; baseTs = res.baseTs || ''; lastSeq = baseSeq; sinceBase = sets.length;
          sets.forEach(function (cs) { applyRemote(st, cs); });
          return res.more ? readMore(st).then(function () { return st; }) : st;
        })
        .then(function (st) {
          if (st) queue.forEach(function (q) { S.applyChanges(st, q.changes); });   // my own unsynced work
          lastError = ''; fresh = true; lastPull = lastOk = Date.now(); pullFails = 0;
          return st;
        })
        .catch(function (e) {
          lastSeq = keep.lastSeq; baseSeq = keep.baseSeq; baseTs = keep.baseTs; sinceBase = keep.sinceBase; applied = keep.applied;
          throw e;
        });
    },
    load: function () {
      if (!C.powerAutomate.snapshotUrl || !C.powerAutomate.commitUrl) return Promise.reject(new Error('Power Automate flow URLs are not set in js/config.js'));
      clearTimeout(retryTimer); retryTimer = null; fresh = false; pullFails = 0; syncFails = 0;
      if (S.session.user) useQueue(S.session.user.userId);
      return pa.loadFresh()
        .then(function (st) { pa.startPolling(); if (st) setTimeout(function () { saveCache(true); }, 0); if (queue.length) pa.sync(); return st; })
        .catch(function (e) {
          if (e.status === 401) throw e;
          return readCache().then(function (cached) {
            if (!cached) throw e;
            // SharePoint did not answer in time: show the device copy for now and keep trying the full load in the background
            var c = JSON.parse(cached); lastSeq = c.lastSeq; baseSeq = c.baseSeq; fail(e);
            pa.startPolling(); retryFull(1);
            return c.state;
          });
        });
    },
    pull: function () {
      if (!S.state() || !S.session.user) return Promise.resolve(0);
      lastPull = Date.now();
      // after a full load every change set since the snapshot is known, so re-reading a few is safe (duplicates are skipped by id)
      var since = fresh ? Math.max(baseSeq, lastSeq - OVERLAP) : lastSeq;
      return postJson(C.powerAutomate.snapshotUrl, { action: 'snapshot', sinceSeq: since }).then(function (res) {
        var n = 0;
        (res.changeSets || []).sort(function (a, b) { return a.seq - b.seq; }).forEach(function (cs) { if (fresh ? !applied[cs.id] : cs.seq > lastSeq) { if (applyRemote(S.state(), cs)) { n++; sinceBase++; } } else lastSeq = Math.max(lastSeq, cs.seq || 0); });
        if (res.baseSeq && res.baseSeq > baseSeq) { baseSeq = res.baseSeq; baseTs = res.baseTs || baseTs; }
        if (n) { S.emit('change', { action: 'remote', count: n }); saveCache(); }
        lastError = ''; lastOk = Date.now(); pullFails = 0; S.emit('sync', pa.status());
        return res.more && (res.changeSets || []).length ? pa.pull().then(function (m) { return n + m; }) : n;   // the flow returns at most 5000 change sets per call
      }).catch(function (e) { pullFails++; fail(e); return 0; });
    },
    // read changes now unless the last read is recent (page changes, coming back to the tab)
    pullIfStale: function (ms) {
      if (!S.session.user || !S.state() || syncing || queue.length) return Promise.resolve(0);
      if (!fresh) { if (!retryTimer) retryFull(1); return Promise.resolve(0); }
      if (Date.now() - lastPull < (ms === undefined ? NAV_MS : ms)) return Promise.resolve(0);
      return pa.pull();
    },
    // one timer per tab: reads only while the tab is visible and in use; waits longer after each failure (max 10 min)
    startPolling: function () {
      clearTimeout(pollTimer);
      var delay = pullFails ? backoff(POLL_MS, pullFails, null) : POLL_MS;
      pollTimer = setTimeout(function () {
        if (!S.session.user) return;                                   // signed out: stop (sign-in starts it again)
        if (!visible() || idle() || syncing || queue.length || !fresh) return pa.startPolling();
        if (Date.now() - lastPull < POLL_MS / 2) return pa.startPolling();
        pa.pull().then(function () { pa.startPolling(); });
      }, delay);
    },
    // the user is back after a pause: catch up once, then the normal rhythm
    wake: function () { if (S.adapter === pa && S.session.user) pa.pullIfStale(POLL_MS / 2); },
    // sync status → "Retry now"
    retryNow: function () {
      pullFails = 0; syncFails = 0; clearTimeout(syncTimer);
      if (queue.length) return pa.sync();
      if (!fresh) { clearTimeout(retryTimer); retryTimer = null; return pa.loadFresh().then(function (st) { if (st && S.session.user) { S.setState(migrate(st)); S.emit('change', { action: 'remote', count: 1, refreshed: true }); saveCache(); } S.emit('sync', pa.status()); }).catch(function (e) { fail(e); retryFull(1); }); }
      return pa.pull();
    },
    persist: function (changes, meta) {
      if (!changes || !changes.length) return;
      var cs = { id: 'CS-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36), user: S.session.user ? S.session.user.userId : 'SYSTEM', clientTs: new Date().toISOString(), changes: changes };
      // action name + server guard (role check, once-keys, component stock moves, approval tokens) – see flow SIMS-02
      if (meta && meta.act) cs.act = meta.act;
      if (meta && ['once', 'moves', 'need', 'give', 'drop'].some(function (k) { return meta[k] && meta[k].length; })) { cs.guard = {}; ['once', 'moves', 'need', 'give', 'drop'].forEach(function (k) { if (meta[k] && meta[k].length) cs.guard[k] = meta[k]; }); }
      if (S.session.user) useQueue(S.session.user.userId);
      lastCsId = cs.id;
      applied[cs.id] = true;
      queue.push(cs);
      saveQueue();
      syncFails = 0; clearTimeout(syncTimer);
      pa.sync();
    },
    sync: function () {
      if (syncing || !queue.length) { S.emit('sync', pa.status()); return Promise.resolve(); }
      if (!S.session.user) { S.emit('sync', pa.status()); return Promise.resolve(); }   // sent after the next sign-in
      clearTimeout(syncTimer);
      syncing = true; S.emit('sync', pa.status());
      var batch = queue[0];
      // change sets queued by an earlier version may carry several moves per stock key – merge them (same result, one server step)
      if (batch.guard && batch.guard.moves && S.mergeMoves) { var mm = S.mergeMoves(batch.guard.moves); if (mm.length !== batch.guard.moves.length) { if (mm.length) batch.guard.moves = mm; else delete batch.guard.moves; saveQueue(); } }
      if (batch.act === 'sweep' && (batch.changes || []).length > SWEEP_MAX) { syncing = false; return dropSweep(batch, (batch.changes || []).length + ' changes'); }
      // the commit flow runs one at a time – a commit may wait behind another user's, so allow 60 s
      return postJson(C.powerAutomate.commitUrl, { action: 'commit', changeSet: batch }, PAC.commitTimeoutMs || 60000)
        .then(function (res) {
          if (queue[0] === batch) queue.shift();
          saveQueue(); lastError = ''; sinceBase++; syncFails = 0; lastOk = Date.now();
          syncing = false; S.emit('sync', pa.status());
          settle(batch.id, null);
          saveCache();
          return queue.length ? pa.sync() : pa.pull();
        })
        .catch(function (e) {
          syncing = false;
          if (e.rejected && queue[0] === batch) return rejected(batch, e);
          if (batch.act === 'sweep' && e.status !== 401 && !e.network && (sweepFails[batch.id] = (sweepFails[batch.id] || 0) + 1) >= 2) return dropSweep(batch, e.message);
          syncFails++; fail(e);
          if (e.status === 401) return;                                  // signed out – sent after the next sign-in
          // 409 without "rejected" = server busy: retry soon; otherwise wait longer after each failure (max 10 min)
          clearTimeout(syncTimer);
          syncTimer = setTimeout(pa.sync, e.status === 409 ? 5000 : backoff(20000, syncFails, e));
        });
    },
    // promise: resolves when the change set of the last action is saved in SharePoint, rejects if the server refuses it;
    // after maxMs (offline / slow) it resolves with { queued: true } – the change stays queued and is sent later
    whenSaved: function (maxMs) {
      var id = lastCsId;
      if (!id || !queue.some(function (q) { return q.id === id; })) return Promise.resolve({ saved: true });
      return new Promise(function (res, rej) {
        var done = false, timer = setTimeout(function () { if (!done) { done = true; res({ queued: true }); } }, maxMs || 25000);
        (waiters[id] = waiters[id] || []).push(function (err) { if (done) { if (err) S.emit('commit-rejected-late', err); return; } done = true; clearTimeout(timer); if (err) rej(err); else res({ saved: true }); });
        if (!syncing) pa.sync();
      });
    },
    // HO Admin tools: server component balances (guard.json) and the "one run at a time" check of flow SIMS-02
    guardGet: function () { return postJson(C.powerAutomate.commitUrl, { action: 'guard_get' }); },
    guardReset: function (bal) { return postJson(C.powerAutomate.commitUrl, { action: 'guard_reset', bal: bal }); },
    probe: function () {
      var one = function () { var t0 = Date.now(); return postJson(C.powerAutomate.commitUrl, { action: 'probe' }, 120000).then(function (r) { return { t0: t0, t1: Date.now(), r: r }; }); };
      return Promise.all([one(), one()]).then(function (x) {
        var a = x[0].r, b = x[1].r;
        if (a.start && a.end && b.start && b.end) { var overlap = a.start < b.end && b.start < a.end; return { serial: !overlap, detail: [a, b] }; }
        return { serial: null, detail: [a, b] };
      });
    },
    // write the full state as the new base snapshot (+ KPI block for the MIS flows); change sets up to baseSeq can then be archived
    compact: function () {
      if (queue.length) return Promise.reject(new Error('Wait until all changes are synced, then try again.'));
      var upto = lastSeq;
      return postJson(C.powerAutomate.commitUrl, { action: 'compact', baseSeq: upto, state: S.state(), kpi: S.metrics && S.metrics.kpiSnapshot ? S.metrics.kpiSnapshot() : null }, LOAD_TIMEOUT)
        .then(function (res) { baseSeq = res.baseSeq || upto; baseTs = res.baseTs || new Date().toISOString(); sinceBase = 0; return res; });
    },
    needsCompaction: function () { return sinceBase > 300 || !baseTs || (Date.now() - new Date(baseTs)) > 12 * 3600000; },
    reset: function () { lsDel(CACHE); idb.del(CACHE).catch(function () { }); if (qUser) lsDel(qKey(qUser)); lsDel(QKEY); queue = []; },
    // what is waiting (for the connection panel): action, size, time
    queueInfo: function () { return queue.map(function (q) { return { act: q.act || 'change', n: (q.changes || []).length, at: q.clientTs }; }); },
    status: function () {
      return { online: !lastError, pending: queue.length, error: lastError, errorAt: lastErrAt, lastOk: lastOk, fresh: fresh,
        kind: lastError ? lastErrKind : '', dropped: dropped,
        label: lastError ? (lastErrKind === 'network' ? 'Offline – ' : lastErrKind === 'busy' ? 'SharePoint busy – ' : 'Not saved yet – ') + queue.length + ' change(s) queued' : syncing ? 'Saving to SharePoint…' : queue.length ? queue.length + ' change(s) to sync' : 'Synced with SharePoint' };
    }
  };
  // the full load failed at sign-in (device copy shown): retry after 30 s, 1, 2, 4 … max 10 min – never from a hidden tab
  function retryFull(n) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (!S.session.user || fresh) return;
      if (queue.length || syncing || !visible()) return retryFull(n);   // my own changes reach SharePoint first; hidden tabs wait
      pa.loadFresh().then(function (st) {
        if (!st || !S.session.user) return;
        S.setState(migrate(st)); lastError = ''; saveCache();
        S.emit('sync', pa.status()); S.emit('change', { action: 'remote', count: 1, refreshed: true });
        if (S.ui && S.ui.toast) S.ui.toast('Updated with the latest data from SharePoint.', 'ok');
      }).catch(function (e) { fail(e); if (e.status !== 401) retryFull(n + 1); });
    }, backoff(30000, n, null));
  }
  // coming back to the tab: read what others changed (only if the last read is older than a minute)
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.adapter === pa && S.session.user && S.state()) pa.pullIfStale();
  });
  // full load with more than 5000 change sets after the snapshot: read the rest page by page
  function readMore(st) {
    return postJson(C.powerAutomate.snapshotUrl, { action: 'snapshot', sinceSeq: lastSeq }, LOAD_TIMEOUT).then(function (res) {
      var sets = (res.changeSets || []).slice().sort(function (a, b) { return a.seq - b.seq; });
      if (!sets.length) return;
      sets.forEach(function (cs) { applyRemote(st, cs); sinceBase++; });
      return res.more ? readMore(st) : null;
    });
  }
  function applyRemote(st, cs) {
    lastSeq = Math.max(lastSeq, cs.seq || 0);
    if (applied[cs.id]) return false;          // my own change set coming back
    applied[cs.id] = true;
    S.applyChanges(st, cs.changes);
    // two users committed against the same last units within one sync window → a bucket can dip below zero
    cs.changes.forEach(function (c) {
      if (c.op !== 'stock') return;
      var v = st.stock[c.loc] && st.stock[c.loc][c.spare] && st.stock[c.loc][c.spare][c.bucket];
      if (v < 0) S.emit('stock-conflict', { loc: c.loc, spare: c.spare, bucket: c.bucket, qty: v, changeSet: cs.id, user: cs.user });
    });
    return true;
  }
  window.addEventListener && window.addEventListener('online', function () { if (S.adapter === pa && S.session.user) { syncFails = 0; pullFails = 0; if (queue.length) pa.sync(); else pa.pullIfStale(0); } });

  S.adapter = C.backend === 'powerautomate' ? pa : local;
  S.persist = function (changes, meta) { S.adapter.persist(changes, meta); };
  // forms of guarded actions wait for the server: S.whenSaved().then(...) – immediate in local mode
  S.whenSaved = function (ms) { return S.adapter.whenSaved ? S.adapter.whenSaved(ms) : Promise.resolve({ saved: true }); };

  /* photo upload: inline data URL locally, SharePoint library via flow in PA mode */
  S.uploadPhoto = function (dataUrl, name) {
    if (S.adapter !== pa || !C.powerAutomate.uploadUrl) return Promise.resolve(dataUrl);
    return postJson(C.powerAutomate.uploadUrl, { fileName: name, contentBase64: dataUrl.split(',')[1] }).then(function (r) { return r.url || dataUrl; });
  };

  /* ---------------- users (users.json) ----------------
     usersFrom 'file'       – users.json next to index.html (local testing, or a private site)
     usersFrom 'sharepoint' – (backend powerautomate) users.json lives in SharePoint SIMS Files/Data; flow SIMS-04
                              returns it only after a correct password, so the published site holds no staff data.
                              Kept in this tab's sessionStorage for the session only. */
  var DIRKEY = 'sims.dir';
  S.usersFromSharePoint = function () { return C.backend === 'powerautomate' && C.usersFrom === 'sharepoint'; };
  S.setDirectory = function (list) { S.users = S.normUsers(list || []); S.usersSource = 'SharePoint – SIMS Files/Data/users.json'; try { sessionStorage.setItem(DIRKEY, JSON.stringify(S.users)); } catch (e) { } };
  S.clearDirectory = function () { if (S.auth) S.auth.forget(); if (!S.usersFromSharePoint()) return; S.users = []; try { sessionStorage.removeItem(DIRKEY); } catch (e) { } };
  S.loadUsers = function () {
    if (S.usersFromSharePoint()) {
      var cached = null; try { cached = JSON.parse(sessionStorage.getItem(DIRKEY) || 'null'); } catch (e) { }
      S.users = S.normUsers(cached || []); S.usersSource = 'SharePoint – SIMS Files/Data/users.json';
      return Promise.resolve(S.users);
    }
    var override = lsGet(UKEY);
    if (override && C.backend === 'local') { try { S.users = S.normUsers(JSON.parse(override)); S.usersSource = 'Edited in this browser (download users.json to publish)'; return Promise.resolve(S.users); } catch (e) { } }
    return fetch('users.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (u) { S.users = S.normUsers(u); S.usersSource = 'users.json'; return u; })
      .catch(function () {
        S.users = S.normUsers(window.SIMS_USERS_FALLBACK || []);
        S.usersSource = 'js/users.js (offline copy of users.json)';
        return S.users;
      });
  };
  S.saveUsersOverride = function (list) { if (S.usersFromSharePoint()) { S.setDirectory(list); S.usersSource = 'Edited in this session – download users.json and upload it to SharePoint SIMS Files/Data'; return; } S.users = list; lsSet(UKEY, JSON.stringify(list)); S.usersSource = 'Edited in this browser (download users.json to publish)'; };
  S.clearUsersOverride = function () { lsDel(UKEY); };

  /* ---------------- authentication ----------------
     Sign-in with the common password → the user must set a personal password before using SIMS.
     The browser only ever sends SHA-256 hashes, never the password itself:
       hash       = SHA-256(lower(userId) + '|' + password)      – personal password, salted with the user ID
       commonHash = SHA-256('SIMS-COMMON|' + password)          – checked against config.commonPasswordHash
     Power Automate mode: flow SIMS-04 stores the personal hash in SharePoint list SIMS_Credentials
       (service account only). Local mode (testing): separate browser store sims.cred.v1 – never part of
       SIMS data, backups, exports or users.json, and not shown to anyone (HO Admin sees only the status). */
  S.hashPassword = function (userId, pwd) { return S.sha256(String(userId).toLowerCase() + '|' + pwd); };
  var commonHash = function (pwd) { return S.sha256('SIMS-COMMON|' + pwd); };
  // with an empty commonPasswordHash (published site) the flow does this check instead
  S.isCommonPassword = function (pwd) { return !!C.commonPasswordHash && commonHash(pwd) === C.commonPasswordHash; };
  var CRED = 'sims.cred.v1', POL = C.passwordPolicy || { minLength: 8, maxFailed: 5, lockMinutes: 15 };
  function credAll() { try { return JSON.parse(lsGet(CRED) || '{}'); } catch (e) { return {}; } }
  function credSave(all) { lsSet(CRED, JSON.stringify(all)); }
  function findUser(userId) { var id = String(userId || '').trim().toLowerCase(); return S.users.filter(function (x) { return x.userId.toLowerCase() === id; })[0]; }
  function authErr(msg, code) { var e = new Error(msg); e.code = code; return e; }
  var usePA = function () { return C.backend === 'powerautomate'; };

  // Rules for a personal password. Returns '' when fine.
  S.passwordProblem = function (userId, pwd, oldPwd) {
    pwd = String(pwd || '');
    if (pwd.length < POL.minLength) return 'Use at least ' + POL.minLength + ' characters.';
    if (!/[A-Za-z]/.test(pwd) || !/\d/.test(pwd)) return 'Use letters and at least one number.';
    if (S.isCommonPassword(pwd)) return 'Do not reuse the common password.';
    if (userId && pwd.toLowerCase().indexOf(String(userId).toLowerCase()) >= 0) return 'The password must not contain your user ID.';
    if (oldPwd && pwd === oldPwd) return 'The new password must be different from the current one.';
    return '';
  };
  S.passwordRules = function () { return ['At least ' + POL.minLength + ' characters', 'Letters and at least one number', 'Not the common password', 'Must not contain your user ID']; };

  // the signed-in user's own hash, kept in memory only (never stored) – used once at first setup to load the masters
  var lastAuth = null;
  S.auth = {
    forget: function () { lastAuth = null; setToken(null); },
    // first setup: HO Admin loads SIMS Files/Data/SIMS_Masters.json through flow SIMS-04 (only while SharePoint is empty)
    masters: function () {
      if (!usePA() || !C.powerAutomate.authUrl) return Promise.reject(authErr('No sign-in service.', 'CONFIG'));
      if (!lastAuth) return Promise.reject(authErr('Sign out and sign in again to load the master data from SharePoint.', 'NOAUTH'));
      return postJson(C.powerAutomate.authUrl, { action: 'masters', userId: lastAuth.userId, hash: lastAuth.hash }).then(function (r) {
        if (!r.ok || !r.masters) throw authErr(r.message || 'Master data not received.', r.missing ? 'MISSING' : 'BAD');
        return r.masters;
      });
    },
    // → Promise<{ user, mustChange }>
    login: function (userId, pwd) {
      var dir = S.usersFromSharePoint();
      var u = dir ? { userId: String(userId || '').trim().toUpperCase() } : findUser(userId);
      if (!u || !u.userId || u.active === false) return Promise.reject(authErr('User ID or password is not correct. Check with HO Admin if your account is active.', 'BAD'));
      var h = S.hashPassword(u.userId, pwd || ''), ch = commonHash(pwd || '');
      if (usePA()) {
        if (!C.powerAutomate.authUrl) return Promise.reject(authErr('Sign-in service (flow SIMS-04) is not configured in js/config.js – authUrl.', 'CONFIG'));
        return postJson(C.powerAutomate.authUrl, { action: 'login', userId: u.userId, hash: h, commonHash: ch }).then(function (r) {
          if (r.locked) throw authErr('Too many wrong passwords. Try again after ' + (r.lockedUntil ? new Date(r.lockedUntil).toLocaleTimeString() : POL.lockMinutes + ' minutes') + ' or ask HO Admin to reset your password.', 'LOCKED');
          if (!r.ok) throw authErr(r.unknownUser ? 'User ID or password is not correct. Check with HO Admin if your account is active.' : 'User ID or password is not correct.' + (r.remaining !== undefined ? ' ' + r.remaining + ' attempt(s) left.' : ''), 'BAD');
          if (dir) {
            if (!Array.isArray(r.users)) throw authErr('The sign-in service did not return the user list – check users.json in SharePoint SIMS Files/Data.', 'CONFIG');
            S.setDirectory(r.users); u = findUser(u.userId);
            if (!u || u.active === false) { S.clearDirectory(); throw authErr('User ID or password is not correct. Check with HO Admin if your account is active.', 'BAD'); }
          }
          lastAuth = r.mustChange ? null : { userId: u.userId, hash: h };
          setToken(u.userId, r.mustChange ? null : r.token, r.tokenExp);
          return { user: u, mustChange: !!r.mustChange };
        });
      }
      var all = credAll(), c = all[u.userId] || {}, now = Date.now();
      if (c.lockedUntil && c.lockedUntil > now) return Promise.reject(authErr('Too many wrong passwords. Try again after ' + new Date(c.lockedUntil).toLocaleTimeString() + ' or ask HO Admin to reset your password.', 'LOCKED'));
      var ok = c.hash ? h === c.hash : ch === C.commonPasswordHash;
      if (!ok) {
        c.failed = (c.failed || 0) + 1;
        if (c.failed >= POL.maxFailed) { c.lockedUntil = now + POL.lockMinutes * 60000; c.failed = 0; }
        all[u.userId] = c; credSave(all);
        return Promise.reject(authErr(c.lockedUntil > now ? 'Too many wrong passwords – locked for ' + POL.lockMinutes + ' minutes.' : 'User ID or password is not correct. ' + (POL.maxFailed - c.failed) + ' attempt(s) left.', 'BAD'));
      }
      if (c.failed || c.lockedUntil) { c.failed = 0; delete c.lockedUntil; all[u.userId] = c; credSave(all); }
      return Promise.resolve({ user: u, mustChange: !c.hash || !!c.mustChange });
    },
    // current password (common or personal) → new personal password
    change: function (userId, oldPwd, newPwd) {
      var u = findUser(userId); if (!u) return Promise.reject(authErr('Unknown user.', 'BAD'));
      var p = S.passwordProblem(u.userId, newPwd, oldPwd); if (p) return Promise.reject(authErr(p, 'POLICY'));
      var hOld = S.hashPassword(u.userId, oldPwd || ''), chOld = commonHash(oldPwd || ''), hNew = S.hashPassword(u.userId, newPwd);
      if (usePA()) {
        if (!C.powerAutomate.authUrl) return Promise.reject(authErr('Sign-in service (flow SIMS-04) is not configured.', 'CONFIG'));
        return postJson(C.powerAutomate.authUrl, { action: 'change', userId: u.userId, hash: hOld, commonHash: chOld, newHash: hNew, newCommonHash: commonHash(newPwd) }).then(function (r) {
          if (!r.ok) throw authErr(r.message || 'Current password is not correct.', 'BAD');
          lastAuth = { userId: u.userId, hash: hNew };
          setToken(u.userId, r.token, r.tokenExp);
          return { changedAt: r.changedAt || new Date().toISOString() };
        });
      }
      var all = credAll(), c = all[u.userId] || {};
      var ok = c.hash ? hOld === c.hash : chOld === C.commonPasswordHash;
      if (!ok) return Promise.reject(authErr('Current password is not correct.', 'BAD'));
      all[u.userId] = { hash: hNew, mustChange: false, changedAt: new Date().toISOString(), failed: 0 };
      credSave(all);
      return Promise.resolve({ changedAt: all[u.userId].changedAt });
    },
    // HO Admin: back to the common password; the user must change it at next sign-in
    // byPwd = the admin's own password: the flow only resets for an admin ID listed in its settings whose password matches
    reset: function (userId, by, byPwd) {
      var bu = findUser(by);
      if (!bu) return Promise.reject(authErr('Unknown admin user.', 'BAD'));
      var bh = S.hashPassword(bu.userId, byPwd || ''), bch = commonHash(byPwd || '');
      if (usePA()) {
        if (!C.powerAutomate.authUrl) return Promise.reject(authErr('Sign-in service (flow SIMS-04) is not configured.', 'CONFIG'));
        return postJson(C.powerAutomate.authUrl, { action: 'reset', userId: userId, by: bu.userId, byHash: bh }).then(function (r) { if (r.ok === false) throw authErr(r.message || 'Reset failed.', 'BAD'); return r; });
      }
      var all = credAll(), ac = all[bu.userId] || {};
      if (!(ac.hash ? ac.hash === bh : bch === C.commonPasswordHash)) return Promise.reject(authErr('Your password is not correct.', 'BAD'));
      delete all[userId]; credSave(all); return Promise.resolve({ ok: true });
    },
    // 1.4.4 HO Admin: every user except the admin back to the common password (flow SIMS-04 action resetAll); resolves { ok, count }
    resetAll: function (by, byPwd) {
      var bu = findUser(by);
      if (!bu) return Promise.reject(authErr('Unknown admin user.', 'BAD'));
      var bh = S.hashPassword(bu.userId, byPwd || ''), bch = commonHash(byPwd || '');
      if (usePA()) {
        if (!C.powerAutomate.authUrl) return Promise.reject(authErr('Sign-in service (flow SIMS-04) is not configured.', 'CONFIG'));
        return postJson(C.powerAutomate.authUrl, { action: 'resetAll', userId: bu.userId, by: bu.userId, byHash: bh }).then(function (r) {
          if (!r || r.ok !== true) throw authErr((r && r.message) || 'Reset failed – the sign-in flow SIMS-04 may be older than Power Automate 1.0.1.8.', 'BAD');
          return r;
        });
      }
      var all = credAll(), ac = all[bu.userId] || {};
      if (!(ac.hash ? ac.hash === bh : bch === C.commonPasswordHash)) return Promise.reject(authErr('Your password is not correct.', 'BAD'));
      var n = 0; Object.keys(all).forEach(function (k) { if (k !== bu.userId) { delete all[k]; n++; } }); credSave(all);
      return Promise.resolve({ ok: true, count: n });
    },
    // status for HO Admin – never the hash. Local mode only (in SharePoint the list is closed to users).
    status: function (userId) {
      if (usePA()) return null;
      var c = credAll()[userId];
      if (c && c.lockedUntil && c.lockedUntil > Date.now()) return { label: 'Locked', tone: 'crit' };
      return c && c.hash ? { label: 'Personal · ' + new Date(c.changedAt).toLocaleDateString('en-IN'), tone: 'ok' } : { label: 'Common – must change', tone: 'warn' };
    }
  };
  // users.json content without any password data
  S.publicUsers = function () { return S.users.map(function (u) { var x = Object.assign({}, u); delete x.passwordHash; delete x.roleFixed; return x; }); };   // 1.4.1: written in the server's form (role HO_TRCE + trceHead / recommendLocs)
  S.loginLocal = function (userId, pwd) {   // kept for scripts/tests: true if the password is accepted right now (no lockout counting)
    var u = findUser(userId); if (!u || u.active === false) return null;
    var c = credAll()[u.userId] || {};
    return (c.hash ? S.hashPassword(u.userId, pwd || '') === c.hash : commonHash(pwd || '') === C.commonPasswordHash) ? u : null;
  };
  var msalApp = null;
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = function () { rej(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }
  S.loadScript = loadScript;
  S.loginEntra = function () {
    var E = C.entra;
    if (!E.clientId || !E.tenantId) return Promise.reject(new Error('Entra ID client and tenant IDs are not set in js/config.js'));
    return (window.msal ? Promise.resolve() : loadScript(E.msalCdn)).then(function () {
      msalApp = msalApp || new window.msal.PublicClientApplication({ auth: { clientId: E.clientId, authority: 'https://login.microsoftonline.com/' + E.tenantId, redirectUri: E.redirectUri || location.href.split('#')[0] }, cache: { cacheLocation: 'sessionStorage' } });
      return (msalApp.initialize ? msalApp.initialize() : Promise.resolve()).then(function () { return msalApp.loginPopup({ scopes: ['User.Read'] }); });
    }).then(function (res) {
      var email = (res.account.username || '').toLowerCase();
      var u = S.users.filter(function (x) { return (x.email || '').toLowerCase() === email && x.active !== false; })[0];
      if (!u) throw new Error(email + ' is signed in with Microsoft but has no SIMS role. Ask HO Admin to add you to users.json.');
      return u;
    });
  };
  S.logoutEntra = function () { if (msalApp) try { msalApp.logoutPopup(); } catch (e) { } };

  /* ---------------- boot ---------------- */
  S.loadData = function () {
    return S.adapter.load().then(function (data) {
      if (data && data.meta) { S.setState(migrate(data)); return 'loaded'; }
      var st = S.emptyState();
      S.setState(st);
      if (S.adapter === pa) {
        // first ever start on SharePoint: HO Admin initialises it with the masters, everyone else waits
        var u = S.session.user;
        if (!u || u.role !== 'HO_ADMIN') throw new Error('SIMS has not been set up on SharePoint yet. HO Admin needs to sign in once to initialise it.');
        // the published site carries no master data: it comes from SharePoint SIMS Files/Data/SIMS_Masters.json (flow SIMS-04);
        // if that is not possible, HO Admin selects the file from the computer
        var valid = function (m) { return m && Array.isArray(m.spares) && m.spares.length && Array.isArray(m.branches) && Array.isArray(m.employees); };
        var need = valid(window.SIMS_MASTERS) ? Promise.resolve()
          : S.auth.masters().then(function (m) {
              if (!valid(m)) throw new Error('SIMS_Masters.json in SharePoint is not a SIMS master data file.');
              window.SIMS_MASTERS = m;
            }).catch(function (ex) {
              if (!S.askMasters) throw new Error('The master data file (SIMS_Masters.json) is needed for the first setup. ' + ex.message);
              return S.askMasters(ex.message);
            });
        return need.then(function () {
          var save = S.persist; S.persist = function () { };     // the first snapshot carries everything – no change sets needed
          try { S.seed.live(); } finally { S.persist = save; }
          S.session.user = u;
          return pa.compact().then(function () { return 'initialised'; });
        });
      }
      if (C.sampleData && S.seed) { S.seed.build(); local.flush(); return 'seeded'; }
      if (S.seed) S.seed.live();
      local.flush();
      return 'empty';
    });
  };
  function migrate(d) {
    var base = S.emptyState();
    Object.keys(base).forEach(function (k) { if (d[k] === undefined) d[k] = base[k]; });
    d.meta.notified = d.meta.notified || {};
    return d;
  }
  S.resetData = function (withSample) {
    S.adapter.reset();
    var st = S.emptyState(); S.setState(st);
    if (withSample) S.seed.build(); else S.seed.live();
    if (S.adapter === local) local.flush();
  };
  S.importBackup = function (json) {
    var d = JSON.parse(json);
    if (!d || !d.meta || !d.txns) throw S.Error('This file is not a SIMS backup.');
    S.setState(migrate(d));
    if (S.adapter === local) local.flush();
  };
})();
