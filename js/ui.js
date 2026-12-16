/* =====================================================================
   SIMS UI kit – DOM helper, icons, formatting, data grid, modal forms,
   drawer, toasts, SVG charts, Code 128 barcodes, QR, import/export.
   No external libraries required; SheetJS / QR load on demand if online.
   ===================================================================== */
(function () {
  'use strict';
  var S = window.SIMS, C = window.SIMS_CONFIG;
  var U = S.ui = {};
  S.views = S.views || {}; S.open = S.open || {}; S.dlg = S.dlg || {};

  /* ---------------- DOM ---------------- */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
  }
  U.h = h;
  U.clear = function (el) { while (el.firstChild) el.removeChild(el.firstChild); return el; };
  U.esc = function (s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  /* ---------------- icons (24px stroke) ---------------- */
  var P = {
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    dash: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    store: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/><path d="M5 13v8h14v-8M10 21v-5h4v5"/>',
    factory: '<path d="M2 21V10l6 4V10l6 4V6l8-3v18z"/><path d="M6 17h2M11 17h2M16 17h2"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    approve: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    truck: '<path d="M1 3h15v13H1zM16 8h4l3 3v5h-7z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
    box: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96 12 12.01l8.73-5.05M12 22.08V12"/>',
    trash: '<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M17 8v8"/>',
    menu: '<path d="M3 12h18M3 6h18M3 18h18"/>',
    sun: '<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    chart: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
    tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><path d="M7 7h.01"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3M12 17h.01"/>',
    cog: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68 1.65 1.65 0 0 0 10 3.17V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    swap: '<path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
    trend: '<path d="M23 6l-9.5 9.5-5-5L1 18"/><path d="M17 6h6v6"/>',
    clipboard: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="m9 14 2 2 4-4"/>',
    send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
    refresh: '<path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>'
  };
  U.icon = function (name, cls) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
    s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls);
    s.innerHTML = P[name] || P.box;
    return s;
  };

  /* ---------------- formatting ---------------- */
  var nf = new Intl.NumberFormat('en-IN'), cf = new Intl.NumberFormat('en-IN', { style: 'currency', currency: C.currency || 'INR', maximumFractionDigits: 0 });
  U.n = function (v) { return nf.format(v || 0); };
  U.inr = function (v) { return cf.format(v || 0); };
  U.inrShort = function (v) { v = v || 0; if (Math.abs(v) >= 1e7) return '₹' + (v / 1e7).toFixed(2) + ' Cr'; if (Math.abs(v) >= 1e5) return '₹' + (v / 1e5).toFixed(2) + ' L'; return cf.format(v); };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  U.MON = MON;
  U.dt = function (v) { if (!v) return ''; var d = new Date(v.length === 10 ? v + 'T00:00:00' : v); if (isNaN(d)) return v; return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear(); };
  U.dtt = function (v) { if (!v) return ''; var d = new Date(v); if (isNaN(d)) return v; return U.dt(v) + ', ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); };
  U.ago = function (v) {
    if (!v) return ''; var m = Math.round((S.clock.now() - new Date(v)) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; var hh = Math.round(m / 60); if (hh < 24) return hh + ' h ago';
    var d = Math.round(hh / 24); return d + (d === 1 ? ' day ago' : ' days ago');
  };
  U.initials = function (n) { return String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(function (x) { return x[0]; }).join('').toUpperCase(); };

  U.chip = function (map, key) { var m = map[key] || { label: key, tone: 'mute' }; return h('span', { class: 'chip tone-' + m.tone }, m.label); };
  U.tone = function (tone, text) { return h('span', { class: 'chip tone-' + tone }, text); };
  U.ltag = function (ledger, text) { return h('span', { class: 'ltag ' + ledger }, text || (S.LEDGER[ledger] || ledger).toUpperCase()); };
  /* Request tracker strip (S.route). mini = dots only, for cards and tables */
  U.route = function (r, mini) {
    var N = S.route(r);
    return h('div', { class: 'route' + (mini ? ' mini' : ''), role: 'list', 'aria-label': 'Request progress: ' + N.filter(function (n) { return n.state === 'cur'; }).map(function (n) { return 'at ' + n.lb; }).join('') },
      N.map(function (n) {
        var node = h('div', { class: 'node ' + n.state + (n.skip ? ' skip' : '') + (n.ret ? ' ret' : ''), role: 'listitem', title: n.lb + (n.skip ? ' · not needed' : n.sb ? ' · ' + n.sb : '') },
          h('div', { class: 'dot' }, U.icon(n.i)),
          mini ? null : h('div', { class: 'lb' }, n.lb), mini ? null : h('div', { class: 'sb' }, n.skip ? 'Not needed' : n.sb || ''));
        node.style.setProperty('--nc', n.c);
        return node;
      }));
  };
  U.reqChip = function (r) { return U.chip(S.REQ_STATUS, S.reqStatusKey(r)); };
  U.slaChip = function (r) { var x = S.sla(r); return x.state === 'na' ? h('span', { class: 'muted small' }, 'SLA n/a') : h('span', { class: 'sla-chip ' + x.state, title: 'Spare at engineer within ' + x.tgt + ' h (' + r.priority + ')' }, x.label); };
  U.prio = function (p) { return h('span', { class: 'prio ' + p, title: S.PRIORITY[p] }, p); };
  U.level = function (lvl, max) { var w = h('span', { class: 'lvl l' + lvl, title: lvl ? 'Escalation level ' + lvl + ' – ' + S.ESCALATION[lvl - 1] : 'Within time' }); for (var i = 1; i <= (max || 3); i++) w.appendChild(h('i', { class: i <= lvl ? 'on' : '' })); return w; };
  U.place = function (p) { return h('span', { class: 'nowrap' }, U.ltag(p.ledger), ' ', h('span', { class: 'small' }, S.locCode(p.loc) + ' · ' + p.status)); };

  /* ---------------- toast ---------------- */
  var toastBox = null;
  U.toast = function (msg, kind) {
    if (!toastBox) { toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(toastBox); }
    var t = h('div', { class: 'toast ' + (kind || '') }, msg);
    toastBox.appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'err' ? 7000 : 4200);
  };

  /* ---------------- modal ---------------- */
  U.modal = function (o) {
    var back = h('div', { class: 'backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title });
    var close = function () { back.remove(); document.removeEventListener('keydown', esc); o.onClose && o.onClose(); };
    function esc(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc);
    var body = h('div', { class: 'modal-b' }, o.body);
    var foot = o.footer ? h('div', { class: 'modal-f' }, o.footer) : null;
    var m = h('div', { class: 'modal' + (o.wide ? ' wide' : '') },
      h('div', { class: 'modal-h' }, h('h2', null, o.title), o.subtitle ? h('span', { class: 'muted small' }, o.subtitle) : null,
        h('button', { class: 'icon-btn x', 'aria-label': 'Close', onclick: close }, U.icon('x'))),
      body, foot);
    back.appendChild(m);
    back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
    document.body.appendChild(back);
    var f = m.querySelector('input:not([type=hidden]):not([readonly]),select,textarea'); if (f) try { f.focus({ preventScroll: true }); } catch (e) { }
    return { close: close, body: body, el: m };
  };
  U.confirm = function (title, text, okLabel, onOk, danger) {
    var md = U.modal({ title: title, body: h('p', { style: 'margin:0' }, text), footer: [
      h('button', { class: 'btn', onclick: function () { md.close(); } }, 'Cancel'),
      h('button', { class: 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), onclick: function () { md.close(); onOk(); } }, okLabel)] });
  };

  /* ---------------- form builder ---------------- */
  U.field = function (f, values, onInput) {
    var id = 'f_' + f.id;
    var lab = h('label', { for: id }, f.label, f.required ? h('span', { class: 'req' }, ' *') : null);
    var inp;
    var val = values[f.id] !== undefined ? values[f.id] : (f.value !== undefined ? f.value : '');
    if (f.type === 'select') {
      inp = h('select', { id: id, class: 'input', disabled: f.disabled });
      if (f.placeholder !== false) inp.appendChild(h('option', { value: '' }, f.placeholder || '— Select —'));
      (typeof f.options === 'function' ? f.options(values) : f.options || []).forEach(function (o) {
        var ov = typeof o === 'object' ? o.value : o, ol = typeof o === 'object' ? o.label : o;
        inp.appendChild(h('option', { value: ov, selected: String(ov) === String(val) }, ol));
      });
    } else if (f.type === 'textarea') {
      inp = h('textarea', { id: id, class: 'input', placeholder: f.placeholder || '', maxlength: f.max || 1000 }); inp.value = val;
    } else if (f.type === 'photo') {
      var prev = h('div');
      if (values[f.id]) prev.appendChild(h('img', { class: 'photo-prev', src: values[f.id], alt: 'Photo of returned spare' }));
      inp = h('input', { id: id, class: 'input', type: 'file', accept: 'image/*', capture: 'environment' });
      inp.addEventListener('change', function () {
        var file = inp.files[0]; if (!file) return;
        U.compressImage(file, C.maxPhotoPx || 1000).then(function (url) { values[f.id] = url; U.clear(prev).appendChild(h('img', { class: 'photo-prev', src: url, alt: 'Photo of returned spare' })); onInput && onInput(); })
          .catch(function () { U.toast('That file could not be read as an image.', 'err'); });
      });
      return h('div', { class: 'field' + (f.full ? ' full' : '') }, lab, inp, prev, f.hint ? h('div', { class: 'hint' }, f.hint) : null);
    } else if (f.type === 'file') {
      var fprev = h('div', { class: 'small muted' }, values[f.id + 'Name'] ? 'Attached: ' + values[f.id + 'Name'] : '');
      inp = h('input', { id: id, class: 'input', type: 'file', accept: f.accept || 'image/*,application/pdf' });
      inp.addEventListener('change', function () {
        var file = inp.files[0]; if (!file) return;
        var done = function (url) { values[f.id] = url; values[f.id + 'Name'] = file.name; fprev.textContent = 'Attached: ' + file.name; };
        if (/^image\//.test(file.type)) U.compressImage(file, C.maxPhotoPx || 1000).then(done).catch(function () { U.toast('That image could not be read.', 'err'); });
        else if (file.size > 2 * 1024 * 1024) { U.toast('Attach a file under 2 MB (PDF or image).', 'err'); inp.value = ''; }
        else { var fr = new FileReader(); fr.onload = function () { done(fr.result); }; fr.readAsDataURL(file); }
      });
      return h('div', { class: 'field' + (f.full ? ' full' : '') }, h('label', { for: id }, f.label), inp, fprev, f.hint ? h('div', { class: 'hint' }, f.hint) : null);
    } else if (f.type === 'spare') {
      return U.sparePicker(f, values, onInput);
    } else if (f.type === 'custom') {
      return h('div', { class: 'field' + (f.full ? ' full' : ''), 'data-fid': f.id }, f.label ? lab : null, f.render(values));
    } else {
      inp = h('input', { id: id, class: 'input', type: f.type || 'text', placeholder: f.placeholder || '', min: f.min, max: f.maxv, step: f.step, readonly: f.disabled || f.readonly, list: f.list ? id + '_dl' : null, autocomplete: 'off', maxlength: f.type === 'number' || f.type === 'date' ? null : (f.max || 200) });
      inp.value = val;
    }
    var on = function () { values[f.id] = inp.value; onInput && onInput(f.id); };
    inp.addEventListener('input', on); inp.addEventListener('change', on);
    if (val !== '' && values[f.id] === undefined) values[f.id] = val;
    var dl = null;
    if (f.list) { dl = h('datalist', { id: id + '_dl' }); (typeof f.list === 'function' ? f.list(values) : f.list).forEach(function (o) { dl.appendChild(h('option', { value: o.value, label: o.label })); }); }
    return h('div', { class: 'field' + (f.full ? ' full' : '') }, lab, inp, dl, f.hint ? h('div', { class: 'hint' }, typeof f.hint === 'function' ? f.hint(values) : f.hint) : null);
  };

  /* ---------------- searchable spare picker with live stock ----------------
     f.loc(values)          location whose stock is shown (default: the user's own location)
     f.productLine(values)  list spares of this product line first
     f.stockBox             show the availability box under the field                       */
  function spareStock(loc, code) {
    var r = S.stockRow(loc, code);
    return { NEW: r.NEW_AVL, REP: r.REP_AVL, total: r.NEW_AVL + r.REP_AVL, reserved: r.NEW_RSV + r.REP_RSV, transit: r.NEW_TRN + r.REP_TRN };
  }
  U.spareStock = spareStock;
  U.spareMatches = function (q, opts) {
    opts = opts || {};
    var toks = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var line = opts.productLine, loc = opts.loc;
    var out = [];
    S.state().spares.forEach(function (sp) {
      if (sp.active === false) return;
      var hay = (sp.code + ' ' + sp.partNo + ' ' + sp.desc + ' ' + (sp.model || '') + ' ' + (sp.models || []).join(' ') + ' ' + (sp.aliases || []).join(' ') + ' ' + (sp.category || '')).toLowerCase();
      for (var i = 0; i < toks.length; i++) if (hay.indexOf(toks[i]) < 0) return;
      var st = loc ? spareStock(loc, sp.code) : null;
      var score = (line && (sp.productLine || 'UPS') === line ? 0 : 10) + (st && st.total ? 0 : 5) + (toks.length && sp.desc.toLowerCase().indexOf(toks[0]) === 0 ? 0 : 1)
        + (opts.prefer && sp.code === opts.prefer.code ? -100 : opts.prefer && sp.model && sp.model === opts.prefer.model ? -3 : opts.prefer && sp.category === opts.prefer.category ? -1 : 0);
      out.push({ sp: sp, st: st, score: score });
    });
    out.sort(function (a, b) { return a.score - b.score || a.sp.desc.localeCompare(b.sp.desc); });
    return out;
  };
  U.stockBox = function (loc, code, extra) {
    if (!code) return h('div', { class: 'avail-box' }, 'Choose a spare to see stock.');
    // the user's own HO location for comparison – branch users and engineers never see HO stock
    var mine = S.session.user ? S.visibleLocs(S.session.user).filter(S.isHO) : [], myHo = mine.length > 1 && S.session.user.role !== 'HO_ADMIN' ? null : mine[0];
    var st = spareStock(loc, code), ho = myHo && loc !== myHo ? spareStock(myHo, code) : null;
    var more = !myHo && mine.length > 1 ? mine.filter(function (l) { return l !== loc; }).map(function (l) { var x = spareStock(l, code); return S.locCode(l) + ' ' + x.total; }).join(' · ') : '';
    return h('div', { class: 'avail-box ' + (st.total ? 'ok' : 'warn') },
      h('div', null, h('strong', null, S.locName(loc) + ': ' + st.total + ' available'), ' · ', U.ltag('NEW'), ' ' + st.NEW + '  ', U.ltag('REPAIRED'), ' ' + st.REP,
        st.reserved ? ' · ' + st.reserved + ' reserved' : '', st.transit ? ' · ' + st.transit + ' in transit' : ''),
      ho ? h('div', { class: 'small' }, S.hoName(myHo) + ': ' + ho.total + ' available (New ' + ho.NEW + ', Repaired ' + ho.REP + ')') : null,
      more ? h('div', { class: 'small' }, 'Other HO locations available: ' + more) : null,
      extra ? h('div', { class: 'small' }, extra) : null);
  };
  U.sparePicker = function (f, values, onInput) {
    var id = 'f_' + f.id;
    var loc = function () { return (f.loc ? f.loc(values) : null) || (S.session.user ? S.actorLoc(S.session.user) : S.HO); };
    var label = function (code) { var sp = S.spare(code); return sp ? sp.desc + ' · ' + sp.code : ''; };
    var inp = h('input', { id: id, class: 'input', type: 'text', autocomplete: 'off', placeholder: f.placeholder || 'Type part name, part no., model…', role: 'combobox', 'aria-expanded': 'false', 'aria-autocomplete': 'list', value: label(values[f.id]), readonly: f.disabled });
    var list = h('div', { class: 'sp-results', role: 'listbox', hidden: true });
    var box = h('div');
    var sel = -1, items = [];
    function drawBox() { if (f.stockBox) U.clear(box).appendChild(U.stockBox(loc(), values[f.id], f.stockNote ? f.stockNote(values) : null)); }
    function choose(code) {
      values[f.id] = code; inp.value = label(code); list.hidden = true; inp.setAttribute('aria-expanded', 'false');
      drawBox(); f.onPick && f.onPick(code, values); onInput && onInput(f.id);
    }
    function draw() {
      var l = loc(), cur = inp.value === label(values[f.id]) && values[f.id];
      var m = U.spareMatches(cur ? '' : inp.value, { loc: l, productLine: f.productLine ? f.productLine(values) : null, prefer: cur ? S.spare(values[f.id]) : null });
      items = m.slice(0, 40); sel = items.length ? 0 : -1;
      U.clear(list);
      if (!items.length) list.appendChild(h('div', { class: 'sp-empty' }, 'No spare matches "' + inp.value + '". HO Admin can add it under Masters → Spare Master.'));
      items.forEach(function (it, i) {
        var sp = it.sp, st = it.st;
        list.appendChild(h('div', { class: 'sp-opt' + (i === 0 ? ' sel' : ''), role: 'option', 'data-i': i, onmousedown: function (e) { e.preventDefault(); choose(sp.code); } },
          h('div', { class: 'sp-main' }, h('strong', null, sp.desc), h('div', { class: 'small muted' }, sp.code + (sp.model ? ' · ' + sp.model : '') + (sp.category ? ' · ' + sp.category : '') + ((sp.productLine || 'UPS') !== 'UPS' ? ' · ' + sp.productLine : ''))),
          st ? h('span', { class: 'sp-stock ' + (st.total ? 'ok' : 'none'), title: 'Available at ' + S.locName(l) }, st.total ? st.total + ' avl' : '0') : null));
      });
      if (m.length > 40) list.appendChild(h('div', { class: 'sp-empty' }, (m.length - 40) + ' more – type more of the name or part number'));
      list.hidden = false; inp.setAttribute('aria-expanded', 'true');
    }
    function move(d) {
      if (!items.length) return;
      var opts = list.querySelectorAll('.sp-opt'); if (opts[sel]) opts[sel].classList.remove('sel');
      sel = (sel + d + items.length) % items.length; opts[sel].classList.add('sel'); opts[sel].scrollIntoView({ block: 'nearest' });
    }
    if (!f.disabled) {
      inp.addEventListener('mousedown', function () { if (list.hidden) setTimeout(function () { inp.select(); draw(); }, 0); });
      inp.addEventListener('input', function () { values[f.id] = ''; draw(); });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) draw(); else move(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
        else if (e.key === 'Enter') { if (!list.hidden && items[sel]) { e.preventDefault(); choose(items[sel].sp.code); } }
        else if (e.key === 'Escape') { if (!list.hidden) { e.stopPropagation(); list.hidden = true; } }
      });
      inp.addEventListener('blur', function () { setTimeout(function () { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); if (!values[f.id]) inp.value = ''; else inp.value = label(values[f.id]); }, 120); });
    }
    drawBox();
    var lab = h('label', { for: id }, f.label, f.required ? h('span', { class: 'req' }, ' *') : null);
    return h('div', { class: 'field' + (f.full ? ' full' : '') }, lab, h('div', { class: 'sp-wrap' }, inp, list), f.hint ? h('div', { class: 'hint' }, typeof f.hint === 'function' ? f.hint(values) : f.hint) : null, box);
  };

  // 1.3.1: re-drawing a form (a field that shows / hides others, e.g. Courier) must not move the page or the dialog:
  // keep the height while redrawing, then put every scrolled ancestor back where it was and the cursor in the same field
  U.keepPlace = function (box, fn) {
    var sc = [], el = box;
    for (; el; el = el.parentElement) if (el.scrollTop) sc.push([el, el.scrollTop]);
    var se = document.scrollingElement || document.documentElement, y = se.scrollTop, x = se.scrollLeft;
    var ae = document.activeElement, aid = ae && ae.id;
    var hgt = box.offsetHeight; box.style.minHeight = hgt + 'px';
    try { fn(); } finally {
      sc.forEach(function (p) { p[0].scrollTop = p[1]; });
      se.scrollTop = y; se.scrollLeft = x;
      if (aid) { var n = document.getElementById(aid); if (n && n !== document.activeElement) try { n.focus({ preventScroll: true }); } catch (e) { } }
      box.style.minHeight = '';
      sc.forEach(function (p) { p[0].scrollTop = p[1]; }); se.scrollTop = y;
    }
  };
  U.formModal = function (o) {
    var values = Object.assign({}, o.values || {});
    var err = h('div', { class: 'err-box', hidden: true });
    var grid = h('div', { class: 'form-grid' });
    var focusId = null;
    var rendering = false;
    function render(changed) {
      if (rendering) return;
      rendering = true;
      try { doRender(); } finally { rendering = false; }
    }
    function doRender() {
      var active = document.activeElement && document.activeElement.id;
      U.keepPlace(grid, function () {
        U.clear(grid);
        o.fields.forEach(function (f) {
          if (f.show && !f.show(values)) return;
          grid.appendChild(U.field(f, values, function (fid) {
            if (o.fields.some(function (x) { return x.show || x.dynamic; }) || o.onChange) { o.onChange && o.onChange(values, fid); render(fid); }
          }));
        });
      });
      if (active) { var el = document.getElementById(active); if (el) { try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); } if (el.setSelectionRange && el.type === 'text') try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { } } }
    }
    render();
    var submit = h('button', { class: 'btn ' + (o.danger ? 'btn-danger' : 'btn-primary'), type: 'submit' }, o.submitLabel || 'Save');
    var form = h('form', { novalidate: true }, err, o.intro || null, grid);
    var md = U.modal({ title: o.title, subtitle: o.subtitle, wide: o.wide, body: form, footer: [h('button', { class: 'btn', type: 'button', onclick: function () { md.close(); } }, 'Cancel'), submit] });
    function go(e) {
      e && e.preventDefault();
      err.hidden = true;
      var missing = o.fields.filter(function (f) { return f.required && (!f.show || f.show(values)) && (values[f.id] === undefined || values[f.id] === ''); });
      if (missing.length) { err.textContent = 'Fill in: ' + missing.map(function (f) { return f.label; }).join(', ') + '.'; err.hidden = false; return; }
      submit.disabled = true;
      try {
        var r = o.onSubmit(values);
        Promise.resolve(r).then(function (res) {
          md.close();
          if (o.success) U.toast(typeof o.success === 'function' ? o.success(res, values) : o.success, 'ok');
          if (S.rerender && !document.querySelector('.backdrop, .drawer')) S.rerender();
        })
          .catch(function (ex) { submit.disabled = false; err.textContent = ex.message; err.hidden = false; });
      } catch (ex) { submit.disabled = false; err.textContent = ex.message; err.hidden = false; if (!ex.sims) console.error(ex); }
    }
    form.addEventListener('submit', go);
    submit.addEventListener('click', go);
    return md;
  };

  /* Courier / transporter pick-list with "Others" → name box. show(values) optional. */
  U.courierFields = function (show, label) {
    var vis = function (v) { return !show || show(v); };
    return [
      { id: 'courier', label: label || 'Courier / transporter', type: 'select', options: S.COURIERS, required: true, show: show, dynamic: true },
      { id: 'courierOther', label: 'Courier / transporter name', required: true, placeholder: 'Enter the courier or transporter name', show: function (v) { return vis(v) && v.courier === 'Others'; } }];
  };

  /* ---------------- drawer ---------------- */
  U.drawer = function (title, sub, content, actions, wide) {
    var back = h('div', { class: 'drawer-back' });
    var close = function () { back.remove(); dr.remove(); document.removeEventListener('keydown', esc); };
    function esc(e) { if (e.key === 'Escape' && !document.querySelector('.backdrop')) close(); }
    document.addEventListener('keydown', esc);
    back.addEventListener('click', close);
    var dr = h('aside', { class: 'drawer' + (wide ? ' wide' : ''), role: 'dialog', 'aria-label': title },
      h('div', { class: 'modal-h' }, h('div', null, h('h2', null, title), sub ? h('div', { class: 'muted small' }, sub) : null), h('button', { class: 'icon-btn x', 'aria-label': 'Close', onclick: close }, U.icon('x'))),
      h('div', { class: 'modal-b' }, content),
      actions && actions.length ? h('div', { class: 'modal-f' }, actions) : null);
    document.body.appendChild(back); document.body.appendChild(dr);
    return { close: close };
  };
  U.kv = function (pairs) { var dl = h('dl', { class: 'kv' }); pairs.forEach(function (p) { if (p[1] === undefined || p[1] === null || p[1] === '') return; dl.appendChild(h('dt', null, p[0])); dl.appendChild(h('dd', null, p[1])); }); return dl; };
  U.timeline = function (hist) {
    var ul = h('ul', { class: 'timeline' });
    (hist || []).slice().reverse().forEach(function (e) { ul.appendChild(h('li', null, h('div', null, h('strong', null, e.action)), e.remarks ? h('div', null, e.remarks) : null, h('div', { class: 'when' }, U.dtt(e.ts) + ' · ' + (e.name || e.user)))); });
    return ul;
  };

  /* ---------------- data grid ---------------- */
  U.grid = function (o) {
    var state = { q: '', sort: o.sort || null, dir: o.dir || -1, page: 0 };
    var size = o.pageSize || 25;
    var wrap = h('div');
    var search = o.search === false ? null : h('input', { class: 'input', type: 'search', placeholder: o.placeholder || 'Filter rows…', 'aria-label': 'Filter rows', style: 'max-width:260px' });
    var tools = h('div', { class: 'panel-h' }, o.title ? h('h2', null, o.title) : null, o.sub ? h('span', { class: 'sub' }, o.sub) : null,
      h('div', { class: 'right' }, o.tools || null, search,
        o.exportName ? U.exportMenu(function () { return exportRows(); }, o.exportName, null, o.onExcel) : null));
    var tblWrap = h('div', { class: 'tbl-wrap' });
    var foot = h('div', { class: 'tbl-foot' });
    if (o.title || search || o.exportName || o.tools) wrap.appendChild(tools);
    wrap.appendChild(tblWrap); wrap.appendChild(foot);
    function isWrap(c) { return c.wrap !== undefined ? c.wrap : !c.num && /spare|desc|reason|customer|subject|remark|detail|items|engineer|name|condition|complaint|reference|source|destination|approval|call ·|what|finding|by$|supplier|invoice|components|email|designation/i.test(c.label); }
    function vis() { return o.columns.filter(function (c) { return !c.noShow; }); }
    function cellText(c, r) { var v = c.exp ? c.exp(r) : c.value ? c.value(r) : r[c.key]; return v === undefined || v === null ? '' : v; }
    function filtered() {
      var rows = o.rows;
      if (state.q) {
        var q = state.q.toLowerCase();
        rows = rows.filter(function (r) { return o.columns.some(function (c) { return String(cellText(c, r)).toLowerCase().indexOf(q) >= 0; }) || (o.searchText && o.searchText(r).toLowerCase().indexOf(q) >= 0); });
      }
      if (state.sort !== null) {
        var c = vis()[state.sort], key = c.sortv || function (r) { return cellText(c, r); };
        rows = rows.slice().sort(function (a, b) { var x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * state.dir; });
      }
      return rows;
    }
    function exportRows() { var rows = filtered(); return { head: o.columns.filter(function (c) { return !c.noExport; }).map(function (c) { return c.label; }), rows: rows.map(function (r) { return o.columns.filter(function (c) { return !c.noExport; }).map(function (c) { return cellText(c, r); }); }) }; }
    function draw() {
      var rows = filtered(), pages = Math.max(1, Math.ceil(rows.length / size));
      if (state.page >= pages) state.page = pages - 1;
      var slice = rows.slice(state.page * size, state.page * size + size);
      var t = h('table', { class: 'tbl grid-t' + (o.tableClass ? ' ' + o.tableClass : '') });
      var tr = h('tr');
      vis().forEach(function (c, i) {
        var th = h('th', { class: (c.num ? 'n ' : '') + (c.nosort ? '' : 'sortable') + (c.grp ? ' grp' : '') + (c.hcls ? ' ' + c.hcls : ''), scope: 'col', title: c.title || null }, c.label, state.sort === i ? (state.dir > 0 ? ' ▲' : ' ▼') : '');
        if (!c.nosort) th.addEventListener('click', function () { if (state.sort === i) state.dir = -state.dir; else { state.sort = i; state.dir = c.num ? -1 : 1; } draw(); });
        tr.appendChild(th);
      });
      t.appendChild(h('thead', null, tr));
      var tb = h('tbody');
      slice.forEach(function (r) {
        var row = h('tr', { class: (o.onRow ? 'click ' : '') + (o.rowClass ? o.rowClass(r) : '') });
        vis().forEach(function (c) {
          var v = c.render ? c.render(r) : cellText(c, r);
          row.appendChild(h('td', { 'data-label': c.label, class: (c.num ? 'n ' : '') + (c.grp ? 'grp ' : '') + (isWrap(c) ? 'wrap ' : '') + (c.cls || '') }, c.num && typeof v === 'number' ? U.n(v) : v));
        });
        if (o.onRow) row.addEventListener('click', function (e) { if (e.target.closest('button,a,input,select')) return; o.onRow(r); });
        tb.appendChild(row);
      });
      t.appendChild(tb);
      if (o.totals && rows.length) {
        var fr = h('tr');
        vis().forEach(function (c, i) {
          if (i === 0) { fr.appendChild(h('td', { 'data-label': '' }, 'Total')); return; }
          if (c.total) { var s = rows.reduce(function (a, r) { return a + (Number(c.value ? c.value(r) : r[c.key]) || 0); }, 0); fr.appendChild(h('td', { 'data-label': c.label, class: 'n' + (c.grp ? ' grp' : '') }, c.fmt ? c.fmt(s) : U.n(s))); }
          else fr.appendChild(h('td', { class: 'mob-hide' + (c.grp ? ' grp' : '') }));
        });
        t.appendChild(h('tfoot', null, fr));
      }
      U.clear(tblWrap);
      if (!rows.length) tblWrap.appendChild(h('div', { class: 'empty' }, h('strong', null, o.emptyTitle || 'Nothing here'), o.empty || (state.q ? 'No rows match "' + state.q + '".' : '')));
      else tblWrap.appendChild(t);
      U.clear(foot);
      foot.appendChild(h('span', null, rows.length ? (state.page * size + 1) + '–' + (state.page * size + slice.length) + ' of ' + U.n(rows.length) : ''));
      if (pages > 1) foot.appendChild(h('div', { class: 'right' },
        h('button', { class: 'btn btn-sm', disabled: state.page === 0, onclick: function () { state.page--; draw(); } }, 'Previous'),
        h('span', null, 'Page ' + (state.page + 1) + ' / ' + pages),
        h('button', { class: 'btn btn-sm', disabled: state.page >= pages - 1, onclick: function () { state.page++; draw(); } }, 'Next')));
    }
    if (search) search.addEventListener('input', function () { state.q = search.value.trim(); state.page = 0; draw(); });
    if (o.query && search) { search.value = o.query; state.q = o.query; }
    draw();
    wrap.redraw = function (rows) { if (rows) o.rows = rows; draw(); };
    return wrap;
  };

  /* ---------------- export ---------------- */
  function download(name, blob) {
    var a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    S.logActivity && S.session.user && S.logActivity('EXPORT', name);
  }
  U.download = download;
  function csvCell(v) { v = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  U.toCsv = function (head, rows) { return [head].concat(rows).map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); };
  U.exportCsv = function (name, data) { download(name + '.csv', new Blob(['﻿' + U.toCsv(data.head, data.rows)], { type: 'text/csv;charset=utf-8' })); };
  U.exportExcel = function (name, data) {
    var stamp = { 'Report': name, 'Generated': U.dtt(new Date().toISOString()), 'By': S.session.user ? S.session.user.name : '' };
    U.lib('sheetjs', 'XLSX').then(function (X) {
      var ws = X.utils.aoa_to_sheet([data.head].concat(data.rows));
      ws['!cols'] = data.head.map(function (hh, i) { var w = Math.max(String(hh).length, ...data.rows.slice(0, 200).map(function (r) { return String(r[i] === undefined ? '' : r[i]).length; })); return { wch: Math.min(50, w + 2) }; });
      var wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, name.slice(0, 31).replace(/[\\\/\?\*\[\]:]/g, ' '));
      var info = X.utils.aoa_to_sheet(Object.keys(stamp).map(function (k) { return [k, stamp[k]]; })); X.utils.book_append_sheet(wb, info, 'About');
      X.writeFile(wb, name + '.xlsx');
      S.logActivity && S.logActivity('EXPORT', name + '.xlsx');
    }).catch(function () {
      var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body><table border="1"><tr>' +
        data.head.map(function (x) { return '<th style="background:#0b63b1;color:#fff">' + U.esc(x) + '</th>'; }).join('') + '</tr>' +
        data.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + U.esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></body></html>';
      download(name + '.xls', new Blob([html], { type: 'application/vnd.ms-excel' }));
    });
  };
  /* Excel workbook with several sheets: sheets = [{ name, head, rows, note }] (rows = arrays). Sheet names are made Excel-safe and unique. */
  U.exportWorkbook = function (fileName, sheets) {
    var stamp = [['Report', fileName], ['Generated', U.dtt(new Date().toISOString())], ['By', S.session.user ? S.session.user.name + ' (' + S.roleLabel(S.session.user) + ')' : '']];
    return U.lib('sheetjs', 'XLSX').then(function (X) {
      var wb = X.utils.book_new(), used = {};
      sheets.forEach(function (sh) {
        var nm = String(sh.name).replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31).trim() || 'Sheet', base = nm, k = 2;
        while (used[nm.toLowerCase()]) { nm = base.slice(0, 28) + ' ' + k++; }
        used[nm.toLowerCase()] = 1;
        var aoa = (sh.note ? [[sh.note], []] : []).concat([sh.head]).concat(sh.rows);
        var ws = X.utils.aoa_to_sheet(aoa);
        ws['!cols'] = sh.head.map(function (hh, i) { var w = String(hh).length; sh.rows.slice(0, 300).forEach(function (r) { var l = String(r[i] === undefined || r[i] === null ? '' : r[i]).length; if (l > w) w = l; }); return { wch: Math.min(48, w + 2) }; });
        var hr = sh.note ? 2 : 0;
        ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: hr, c: 0 }, e: { r: hr + sh.rows.length, c: sh.head.length - 1 } }) };
        ws['!freeze'] = { xSplit: 0, ySplit: hr + 1 };
        X.utils.book_append_sheet(wb, ws, nm);
      });
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(stamp), 'About');
      X.writeFile(wb, fileName + '.xlsx');
      S.logActivity && S.logActivity('EXPORT', fileName + '.xlsx');
    });
  };
  U.printReport = function (title, node) {
    var w = h('div', { class: 'print-area' },
      h('div', { class: 'print-head' }, h('img', { src: 'assets/img/logo-color.png', alt: 'Prostarm' }), h('div', { style: 'text-align:right' }, h('strong', null, title), h('div', { class: 'small' }, 'SIMS · ' + U.dtt(new Date().toISOString()) + ' · ' + (S.session.user ? S.session.user.name : '')))),
      node.cloneNode(true));
    var holder = document.getElementById('print-holder') || h('div', { id: 'print-holder' });
    U.clear(holder).appendChild(w); document.body.appendChild(holder);
    document.body.classList.add('printing');
    setTimeout(function () { window.print(); document.body.classList.remove('printing'); U.clear(holder); }, 50);
    S.logActivity && S.logActivity('PRINT', title);
  };
  U.exportMenu = function (getData, name, printNode, onExcel) {
    var wrap = h('div', { class: 'btn-row' });
    wrap.appendChild(h('button', { class: 'btn btn-sm', type: 'button', title: onExcel ? 'Download an Excel workbook' : 'Download as Excel', onclick: function () { if (onExcel) onExcel(); else U.exportExcel(name, getData()); } }, U.icon('download'), 'Excel'));
    wrap.appendChild(h('button', { class: 'btn btn-sm', type: 'button', title: 'Download as CSV', onclick: function () { U.exportCsv(name, getData()); } }, 'CSV'));
    wrap.appendChild(h('button', { class: 'btn btn-sm', type: 'button', title: 'Print or save as PDF', onclick: function () {
      var d = getData(), t = h('table', { class: 'tbl' }, h('thead', null, h('tr', null, d.head.map(function (x) { return h('th', null, x); }))), h('tbody', null, d.rows.map(function (r) { return h('tr', null, r.map(function (c) { return h('td', null, c); })); })));
      U.printReport(name, printNode ? printNode() : t);
    } }, U.icon('print'), 'PDF'));
    return wrap;
  };

  /* ---------------- on-demand libraries ---------------- */
  var libs = {};
  U.lib = function (key, global) {
    if (window[global]) return Promise.resolve(window[global]);
    if (!libs[key]) libs[key] = new Promise(function (res, rej) {
      var timer = setTimeout(function () { rej(new Error('timeout')); }, 6000);
      S.loadScript(C.cdn[key]).then(function () { clearTimeout(timer); window[global] ? res(window[global]) : rej(new Error('missing')); }).catch(function (e) { clearTimeout(timer); libs[key] = null; rej(e); });
    });
    return libs[key];
  };

  /* ---------------- import (CSV always, XLSX when online) ---------------- */
  U.parseCsv = function (text) {
    var rows = [], row = [], cell = '', q = false;
    text = text.replace(/^﻿/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  };
  U.readTable = function (file) {
    var isX = /\.xlsx?$/i.test(file.name);
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onerror = function () { rej(new Error('Could not read the file.')); };
      fr.onload = function () {
        if (!isX) { var rows = U.parseCsv(fr.result); res(toObjects(rows)); return; }
        U.lib('sheetjs', 'XLSX').then(function (X) {
          var wb = X.read(new Uint8Array(fr.result), { type: 'array', cellDates: true });
          var ws = wb.Sheets[wb.SheetNames[0]];
          res(toObjects(X.utils.sheet_to_json(ws, { header: 1, raw: false, dateNF: 'yyyy-mm-dd', defval: '' })));
        }).catch(function () { rej(new Error('This Excel file could not be read. Save it as .xlsx (or CSV) and try again.')); });
      };
      if (isX) fr.readAsArrayBuffer(file); else fr.readAsText(file);
    });
    function toObjects(rows) {
      if (!rows.length) return [];
      var head = rows[0].map(function (x) { return String(x).trim(); });
      return rows.slice(1).map(function (r) { var o = {}; head.forEach(function (k, i) { if (k) o[k] = r[i] === undefined ? '' : String(r[i]).trim(); }); return o; });
    }
  };

  // 2026-11-26, 26-11-2026, 26/11/2026, 26.11.26 → 2026-11-26 (Indian day-first order)
  U.normDate = function (v) {
    v = String(v || '').trim(); if (!v) return '';
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v); if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(v);
    if (m) { var y = m[3].length === 2 ? '20' + m[3] : m[3]; return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); }
    return v;
  };

  /* ---------------- Excel template lists (drop-downs) – built from the current masters ----------------
     column options in a template definition:
       list: '<name>'   → drop-down on that column (values the upload accepts)
       pick: '<name>'   → an extra column before it, "<pickHead> ▼", to pick by name; this column then fills in by formula
       lookup: { from: '<key>', list: '<name>' } → fills in the description of the code in column <key>              */
  var PICK_SEP = ' · ';
  S.xlList = function (n) {
    var st = S.state(), u = S.session.user || {}, srt = function (a) { return a.slice().sort(function (x, y) { return String(x).localeCompare(String(y)); }); };
    var br = st.branches.filter(function (b) { return b.active !== false; }).map(function (b) { return b.code; }).sort();
    var hoIds = S.HO_SITES.map(function (x) { return x.id; });
    switch (n) {
      case 'spares': var sp = st.spares.filter(function (x) { return x.active !== false; }).slice().sort(function (a, b) { return String(a.desc).localeCompare(String(b.desc)); });
        return { values: sp.map(S.spPick), codes: sp.map(function (x) { return x.code; }), desc: sp.map(function (x) { return x.desc; }), prompt: 'Type a few letters or pick the spare – the code fills in by itself.' };
      case 'components': var cm = (st.componentMaster || []).filter(function (x) { return x.active !== false; }).slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
        return { values: cm.map(S.cmPick), codes: cm.map(function (x) { return x.code; }), desc: cm.map(function (x) { return x.name; }), prompt: 'Pick the component – the code fills in by itself.' };
      case 'trceRecipients': var rc = S.compRecipients ? S.compRecipients() : [];
        return { values: rc.map(S.rcPick),
          codes: rc.map(S.compRecipientCode), desc: rc.map(function (x) { return x.name; }), prompt: 'Pick the Central TRCE engineer or Branch TRCE – the user ID fills in by itself.' };
      case 'kpiInputs': return { values: Object.keys(S.KPI_INPUTS || {}).map(function (k) { return S.KPI_INPUTS[k].label; }), prompt: 'HO TRCE scorecard KPI the figures are for.' };
      case 'kpiScope': return { values: ['ALL'].concat(S.HO_LOCS.map(S.locCode)), prompt: 'ALL = all branches, or one HO TRCE location.' };
      case 'complexity': return { values: ['Low', 'Medium', 'High'], prompt: 'Low = 1 · Medium = 1.5 · High = 2 (weights the TRCE KPI). Blank = 1.' };
      case 'compStores': return { values: (S.compStores ? S.compStores(u) : []).map(S.locCode), prompt: 'HO store the components go out from. Blank = your own.' };
      case 'locations': return { values: S.visibleLocs(u).map(S.locCode), prompt: 'HO location (HO-MUM / HO-PUN / HO-AMD) or branch code.' };
      case 'hoLocs': return { values: hoIds, prompt: 'HO-MUM Mumbai, HO-PUN Pune, HO-AMD Ahmedabad.' };
      case 'destinations': var own = S.locCode(S.actorLoc(u)); return { values: hoIds.filter(function (x) { return x !== own; }).concat(br), prompt: 'Branch code, or another HO location.' };
      case 'branches': return { values: br, prompt: 'Branch code.' };
      case 'empBranch': return { values: hoIds.concat(br), prompt: 'Branch code, or HO location for HO staff.' };
      case 'couriers': return { values: S.COURIERS.slice(), warn: true, prompt: 'Pick, or type another transporter name.' };
      case 'stockNR': return { values: ['NEW', 'REPAIRED'] };
      case 'stockNRF': return { values: ['New', 'Repaired', 'Faulty'] };
      case 'conditions': return { values: S.FAULT_CONDITIONS.slice() };
      case 'yesno': return { values: ['Yes', 'No'] };
      case 'spareCats': var c = {}; st.spares.forEach(function (x) { if (x.category) c[x.category] = 1; }); return { values: srt(Object.keys(c)), warn: true, prompt: 'Pick a category (a new name is allowed).' };
      case 'productLines': return { values: S.REQUIRED_FOR.slice() };
      case 'regions': return { values: ['North', 'South', 'East', 'West', 'Central', 'North-East'] };
      case 'branchTrce': return { values: srt(S.users.filter(function (x) { return x.role === 'BRANCH_TRCE' && x.active !== false; }).map(function (x) { return x.userId; })), warn: true };
      case 'empRoles': return { values: S.EMP_ROLES.slice(), warn: true };   // 1.4.1: + HO TRCE Manager, HO TRCE Head
      case 'callStatus': return { values: S.CALL_STATUS.slice() };
      case 'compCats': return { values: (S.COMP_CATEGORIES || []).slice(), warn: true };
      case 'uom': var um = { Nos: 1, Mtr: 1, Kg: 1, Set: 1, Pair: 1, Roll: 1, Box: 1, Ltr: 1 }; (st.componentMaster || []).forEach(function (x) { if (x.uom) um[x.uom] = 1; }); return { values: srt(Object.keys(um)), warn: true };
      case 'customerCats': return { values: S.CUSTOMER_CATEGORY.slice() };
    }
    return { values: [] };
  };
  S.spPick = function (s) { return s.desc + PICK_SEP + s.code; };                 // spare  → "description · code"
  S.cmPick = function (c) { return c.name + PICK_SEP + c.code; };                 // component → "name · code"
  S.rcPick = function (x) { return x.name + ' (' + (x.role === 'TRCE_ENGINEER' ? 'Central TRCE engineer, ' + S.hoName(x.branch).replace(/^HO TRCE – /, '') : 'Branch TRCE, ' + S.locName(x.branch)) + ')' + PICK_SEP + S.compRecipientCode(x); };
  S.pickCode = function (v) { v = String(v || '').trim(); var i = v.lastIndexOf(PICK_SEP.trim()); return i >= 0 && v.indexOf(PICK_SEP) >= 0 ? v.slice(i + 1).trim() : v; };
  function pickHead(c) { return c.pickHead || 'Pick ' + c.pick.replace(/s$/, '') + ' from list'; }
  U.pickHeadOf = pickHead;

  /* Excel template: Upload sheet (header, examples, drop-downs, formulas), Instructions, reference sheets, hidden Lists */
  U.downloadTemplate = function (name, columns, examples, extraSheets, notesExtra, opt) {
    opt = opt || {};
    if (!S.xlsx) return legacyTemplate(name, columns, examples, extraSheets, notesExtra);
    var X = S.xlsx, wb = X.book(), lists = {}, order = [];
    function L(n) { if (!lists[n]) { lists[n] = S.xlList(n); order.push(n); } return lists[n]; }
    var cols = [];
    columns.forEach(function (c) { if (c.pick) cols.push({ pickFor: c, head: pickHead(c) + ' ▼', width: 46 }); cols.push(c); });
    var at = {}; cols.forEach(function (c, i) { at[c.pickFor ? '__pick_' + c.pickFor.key : c.key] = i; });
    var ex = examples || [], last = Math.max(opt.rows || 1000, ex.length + 300) + 1, R = function (k, r) { return '$' + X.col(at[k]) + r; };
    var head = cols.map(function (c) { return c.pickFor ? c.head : c.head + (c.list && !c.pick ? ' ▼' : ''); });
    var rows = [head];
    for (var r = 2; r <= last; r++) {
      var e = ex[r - 2], any = false, row = cols.map(function (c) {
        if (c.pickFor) {   // the picked label of the example's code
          var pl = L(c.pickFor.pick), code = e ? e[c.pickFor.key] : '', ix = code ? pl.codes.indexOf(String(code)) : -1;
          if (ix < 0 && code) ix = pl.desc.indexOf(String(code));
          return ix >= 0 ? pl.values[ix] : '';
        }
        if (c.pick) { L(c.pick); return { f: 'IF(' + R('__pick_' + c.key, r) + '="","",IFERROR(INDEX(L_' + c.pick + '_code,MATCH(' + R('__pick_' + c.key, r) + ',L_' + c.pick + ',0)),""))', s: 'auto' }; }
        if (c.lookup) { L(c.lookup.list); return { f: 'IF(' + R(c.lookup.from, r) + '="","",IFERROR(INDEX(L_' + c.lookup.list + '_desc,MATCH(' + R(c.lookup.from, r) + ',L_' + c.lookup.list + '_code,0)),""))', s: 'auto' }; }
        var v = e ? e[c.key] : ''; if (v !== undefined && v !== '' && v !== null) any = true;
        return v === undefined || v === null ? '' : v;
      });
      rows.push(row);
    }
    var dv = [];
    cols.forEach(function (c, i) {
      var nm = c.pickFor ? c.pickFor.pick : c.pick ? null : c.list;
      if (!nm) return;
      var li = L(nm);
      if (!li.values.length) return;
      dv.push({ sqref: X.col(i) + '2:' + X.col(i) + last, list: 'L_' + nm, warn: !!li.warn || !!c.listWarn, prompt: li.prompt || '', promptTitle: c.pickFor ? 'Pick from the list' : c.head });
    });
    wb.sheet('Upload', { rows: rows, header: true, freeze: true, tab: 'FF0B63B1', validations: dv,
      widths: cols.map(function (c) { return c.pickFor ? 46 : Math.min(48, Math.max(14, String(c.head).length + 4, c.width || 0)); }) });
    var notes = [[{ v: name, s: 'title' }], [], ['Column', 'Required', 'What to enter']].concat(cols.map(function (c) {
      if (c.pickFor) return [c.head, 'Pick', 'Drop-down: pick by name (type a few letters). "' + c.pickFor.head + '" then fills in by itself.'];
      return [c.head + (c.list && !c.pick ? ' ▼' : ''), c.req ? 'Yes' : 'No', (c.pick ? 'Fills in from the pick column (formula). You may also type the code here instead. ' : c.lookup ? 'Fills in by itself (formula) – reference only. ' : c.list ? 'Drop-down list. ' : '') + (c.help || '')];
    }));
    notes.push([], [{ v: 'Columns with ▼ have a drop-down list. Blue cells fill in by themselves. Delete the example rows before uploading. Keep the header row as it is. One bad row rejects the whole file, so nothing is half-posted.', s: 'note' }]);
    (notesExtra || []).forEach(function (n) { notes.push([{ v: n, s: 'note' }]); });
    notes[2] = notes[2].map(function (x) { return { v: x, s: 'head' }; });
    wb.sheet('Instructions', { rows: notes, widths: [34, 10, 100] });
    (extraSheets || []).forEach(function (x) { wb.sheet(x.name, { rows: x.rows, header: true, freeze: true, widths: x.widths || x.rows[0].map(function (h0, i) { return i === 0 ? 22 : 28; }) }); });
    // hidden sheet with every list; named ranges L_<name> (and L_<name>_code / _desc for pick lists)
    var lr = [[]], lc = 0;
    order.forEach(function (n) {
      var li = lists[n], parts = [['L_' + n, li.values]].concat(li.codes ? [['L_' + n + '_code', li.codes], ['L_' + n + '_desc', li.desc]] : []);
      parts.forEach(function (p) {
        lr[0][lc] = p[0]; p[1].forEach(function (v, i) { (lr[i + 1] = lr[i + 1] || [])[lc] = v; });
        if (p[1].length) wb.name(p[0], X.range('Lists', lc, 2, p[1].length + 1));
        lc++;
      });
    });
    wb.sheet('Lists', { rows: lr, hidden: true, header: true });
    wb.save(name + '.xlsx');
    S.logActivity && S.logActivity('EXPORT', name + '.xlsx (template)');
  };
  function legacyTemplate(name, columns, examples, extraSheets, notesExtra) {
    var head = columns.map(function (c) { return c.head; });
    var rows = (examples || []).map(function (e) { return columns.map(function (c) { return e[c.key] === undefined ? '' : e[c.key]; }); });
    U.exportCsv(name, { head: head, rows: rows });
  }

  /* Bulk upload dialog: template download → choose Excel/CSV → preview → post (all rows or none) */
  U.bulkUpload = function (o) {
    var rows = null, fileName = '';
    var status = h('div', { class: 'small muted' }, 'No file chosen yet.');
    var preview = h('div');
    var err = h('div', { class: 'err-box', hidden: true });
    function keyOf(hd) { var n = String(hd).toLowerCase().replace(/[^a-z0-9]/g, ''); var pk = o.columns.filter(function (c) { return c.pick && pickHead(c).toLowerCase().replace(/[^a-z0-9]/g, '') === n; })[0]; if (pk) return '__pick_' + pk.key; var c = o.columns.filter(function (c) { return c.head.toLowerCase().replace(/[^a-z0-9]/g, '') === n || c.key.toLowerCase() === n || (c.alias || []).some(function (a) { return String(a).toLowerCase().replace(/[^a-z0-9]/g, '') === n; }); })[0]; return c ? c.key : null; }
    var file = h('input', { type: 'file', accept: '.xlsx,.csv', class: 'input', id: 'bulk-file', onchange: function () {
      var f = file.files[0]; if (!f) return; err.hidden = true; fileName = f.name;
      U.readTable(f).then(function (objs) {
        rows = objs.map(function (raw) { var r = {}; Object.keys(raw).forEach(function (k) { var key = keyOf(k); if (key) r[key] = raw[k]; }); (o.dateKeys || []).forEach(function (k) { if (r[k]) r[k] = U.normDate(r[k]); }); o.columns.forEach(function (c) { if (!c.pick) return; var pv = r['__pick_' + c.key]; delete r['__pick_' + c.key]; if (!String(r[c.key] || '').trim() && pv) r[c.key] = S.pickCode(pv); else if (r[c.key]) r[c.key] = S.pickCode(r[c.key]); }); return r; })
          .filter(function (r) { return Object.keys(r).some(function (k) { return String(r[k]).trim() !== ''; }); });
        var missingCols = o.columns.filter(function (c) { return c.req && !rows.some(function (r) { return r[c.key] !== undefined; }); });
        if (missingCols.length) { rows = null; err.textContent = 'Column(s) not found: ' + missingCols.map(function (c) { return c.head; }).join(', ') + '. Use the template.'; err.hidden = false; U.clear(preview); status.textContent = f.name; return; }
        status.textContent = f.name + ' · ' + rows.length + ' row(s) read';
        U.clear(preview).appendChild(h('div', null, h('div', { class: 'tbl-wrap', style: 'max-height:260px' }, h('table', { class: 'tbl' },
          h('thead', null, h('tr', null, h('th', null, 'Row'), o.columns.map(function (c) { return h('th', null, c.head); }))),
          h('tbody', null, rows.slice(0, 100).map(function (r, i) { return h('tr', null, h('td', { class: 'small' }, i + 2), o.columns.map(function (c) { return h('td', { class: 'small' }, r[c.key] || ''); })); })))),
          rows.length > 100 ? h('div', { class: 'small muted' }, 'Showing the first 100 rows.') : null,
          o.summary ? h('div', { class: 'avail-box', style: 'margin-top:8px' }, o.summary(rows)) : null));
      }).catch(function (ex) { rows = null; err.textContent = ex.message; err.hidden = false; });
    } });
    // onSubmit may return a value or a promise (wait for SharePoint before closing)
    var busy = false;
    function fail(ex) { busy = false; submit.disabled = false; err.textContent = ex && ex.message ? ex.message : String(ex); err.hidden = false; if (ex && !ex.sims && !ex.rejected) console.error(ex); }
    var submit = h('button', { class: 'btn btn-primary', type: 'button', onclick: function () {
      if (busy) return;
      err.hidden = true;
      if (!rows || !rows.length) { err.textContent = 'Choose a filled-in template first.'; err.hidden = false; return; }
      var res;
      try { res = o.onSubmit(rows, fileName); } catch (ex) { fail(ex); return; }
      busy = true; submit.disabled = true;
      Promise.resolve(res).then(function (r) { busy = false; md.close(); U.toast(o.success(r), 'ok'); S.rerender && S.rerender(); }, fail);
    } }, o.submitLabel || 'Upload');
    var body = h('div', { class: 'stack' }, err,
      h('div', { class: 'small' }, o.intro || ''),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', type: 'button', onclick: function () { U.downloadTemplate(o.templateName, o.columns, o.examples, o.extraSheets ? o.extraSheets() : null, o.notes); } }, U.icon('download'), 'Download Excel template'), o.fullData ? h('button', { class: 'btn', type: 'button', title: 'Every existing record in the same layout – edit and upload it back', onclick: function () { U.downloadTemplate(o.fullData.name, o.columns, o.fullData.rows(), o.extraSheets ? o.extraSheets() : null, o.notes, { rows: 300 }); } }, U.icon('download'), 'Download all records (Excel)') : null),
      h('div', { class: 'field' }, h('label', { for: 'bulk-file' }, 'Filled-in template (.xlsx or .csv)'), file, status), o.extra || null, preview);
    var md = U.modal({ title: o.title, subtitle: o.subtitle, wide: true, body: body, footer: [h('button', { class: 'btn', type: 'button', onclick: function () { md.close(); } }, 'Cancel'), submit] });
    return md;
  };

  U.compressImage = function (file, max) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onerror = rej;
      fr.onload = function () {
        var img = new Image();
        img.onerror = rej;
        img.onload = function () {
          var k = Math.min(1, max / Math.max(img.width, img.height));
          var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          res(c.toDataURL('image/jpeg', 0.72));
        };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
  };

  /* ---------------- SVG charts ---------------- */
  function svgEl(w, hgt, inner, label) { return h('div', { html: '<svg class="chart" viewBox="0 0 ' + w + ' ' + hgt + '" role="img" aria-label="' + U.esc(label || '') + '">' + inner + '</svg>' }); }
  function niceMax(v) { if (v <= 0) return 1; var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; var steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]; for (var i = 0; i < steps.length; i++) if (n <= steps[i] + 1e-9) return steps[i] * p; return 10 * p; }
  U.niceMax = niceMax;
  // horizontal stacked bars: rows [{label, values:[..]}], series [{name, color}]
  function tick(v) { return Number.isInteger(v) ? U.n(v) : (Math.round(v * 10) / 10).toString(); }
  U.hbars = function (o) {
    var W = o.width || 640, rowH = 26, top = 6, labW = o.labelWidth || 150, right = 54;
    var H = top + o.rows.length * rowH + 22;
    var max = niceMax(Math.max.apply(null, o.rows.map(function (r) { return r.values.reduce(function (a, b) { return a + b; }, 0); }).concat([1])));
    var sx = function (v) { return (W - labW - right) * v / max; };
    var g = '';
    [0, .2, .4, .6, .8, 1].forEach(function (t) { var x = labW + sx(max * t); g += '<line class="grid" x1="' + x + '" x2="' + x + '" y1="' + top + '" y2="' + (H - 20) + '"/><text x="' + x + '" y="' + (H - 6) + '" text-anchor="middle">' + tick(max * t) + '</text>'; });
    o.rows.forEach(function (r, i) {
      var y = top + i * rowH, x = labW, tot = 0;
      g += '<text x="' + (labW - 8) + '" y="' + (y + 16) + '" text-anchor="end">' + U.esc(r.label) + '</text>';
      r.values.forEach(function (v, k) { if (v > 0) { var w = sx(v); g += '<rect x="' + x + '" y="' + (y + 5) + '" width="' + Math.max(1, w) + '" height="' + (rowH - 10) + '" rx="2" fill="' + o.series[k].color + '"><title>' + U.esc(r.label + ' · ' + o.series[k].name + ': ' + v) + '</title></rect>'; x += w; } tot += v; });
      g += '<text class="val" x="' + (x + 6) + '" y="' + (y + 16) + '">' + (o.fmt ? o.fmt(tot) : U.n(tot)) + '</text>';
    });
    return svgEl(W, H, g, o.label);
  };
  // vertical columns (stacked) with optional line overlay (percent axis on right)
  U.columns = function (o) {
    var W = o.width || 640, H = o.height || 230, L = 44, R = o.line ? 44 : 12, T = 14, B = 26;
    var totals = o.labels.map(function (_, i) { return o.series.reduce(function (a, s) { return a + (s.values[i] || 0); }, 0); });
    var max = niceMax(Math.max.apply(null, totals.concat([1])));
    var bw = (W - L - R) / o.labels.length, sy = function (v) { return (H - T - B) * v / max; };
    var g = '';
    [0, .2, .4, .6, .8, 1].forEach(function (t) { var y = H - B - sy(max * t); g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/><text x="' + (L - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + (o.yfmt ? o.yfmt(max * t) : tick(max * t)) + '</text>'; });
    o.labels.forEach(function (lab, i) {
      var x = L + i * bw + bw * 0.18, w = bw * 0.64, y = H - B;
      o.series.forEach(function (s) { var v = s.values[i] || 0; if (!v) return; var hh = sy(v); y -= hh; g += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + Math.max(1, hh) + '" fill="' + s.color + '"><title>' + U.esc(lab + ' · ' + s.name + ': ' + (o.fmt ? o.fmt(v) : v)) + '</title></rect>'; });
      if (o.showTotals !== false && totals[i]) g += '<text class="val" x="' + (x + w / 2) + '" y="' + (y - 4) + '" text-anchor="middle">' + (o.fmt ? o.fmt(totals[i]) : U.n(totals[i])) + '</text>';
      g += '<text x="' + (x + w / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + U.esc(lab) + '</text>';
    });
    if (o.line) {
      var ly = function (p) { return H - B - (H - T - B) * p / 100; }, pts = [];
      [0, 50, 100].forEach(function (p) { g += '<text x="' + (W - R + 6) + '" y="' + (ly(p) + 4) + '">' + p + '%</text>'; });
      o.line.values.forEach(function (v, i) { if (v === null) return; pts.push((L + i * bw + bw / 2) + ',' + ly(v)); });
      g += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + o.line.color + '" stroke-width="2.5"/>';
      o.line.values.forEach(function (v, i) { if (v === null) return; var cx = L + i * bw + bw / 2; g += '<circle cx="' + cx + '" cy="' + ly(v) + '" r="3.5" fill="' + o.line.color + '"><title>' + o.line.name + ': ' + v.toFixed(1) + '%</title></circle>'; });
    }
    g += '<line class="axis" x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '"/>';
    return svgEl(W, H, g, o.label);
  };
  U.legend = function (items) { return h('div', { class: 'legend' }, items.map(function (i) { return h('span', null, h('i', { style: 'background:' + i.color }), i.name); })); };
  U.cssVar = function (n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#0b63b1'; };
})();
