/* SIMS – small Excel (.xlsx) writer for templates: dropdown lists (data validation), formulas (auto-filled codes),
   styled header, frozen first row, column widths, hidden list sheet with named ranges. No library, works offline.
     var wb = SIMS.xlsx.book();
     wb.sheet('Upload', { rows: [[...], ...], widths: [20, 14], header: true, freeze: true,
       validations: [{ sqref: 'A2:A1001', list: 'L_branches', warn: false, prompt: 'Pick a branch' }] });
     wb.name('L_branches', "'Lists'!$A$2:$A$17");
     wb.save('SIMS template.xlsx');
   Cell: string | number | null | { f: 'IF(A2="","",...)' (no leading =), s: 'auto' } | { v: 'text', s: 'head' } */
(function () {
  'use strict';
  var S = window.SIMS = window.SIMS || {};
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''); }
  function col(n) { var s = ''; n++; while (n) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  var STY = { head: 1, auto: 2, pick: 3, note: 4, title: 5,
    // 1.3.7 (TRCE scorecard): Arial 10 – a: text, ab: bold, aw: wrapped, ag: grey bold heading, ai: input (amber), pct0/pct1/int/n2 number formats, b… bold, i… input
    a: 6, ab: 7, aw: 8, ag: 9, ai: 10, pct0: 11, pct1: 12, int: 13, n2: 14, bpct0: 15, bpct1: 16, ipct: 17, iint: 18, in2: 19, agw: 20 };

  function sheetXml(sh, first) {
    var x = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'];
    if (sh.tab) x.push('<sheetPr><tabColor rgb="' + sh.tab + '"/></sheetPr>');
    x.push('<sheetViews><sheetView workbookViewId="0"' + (first ? ' tabSelected="1"' : '') + '>' + (sh.freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : '') + '</sheetView></sheetViews>');
    x.push('<sheetFormatPr defaultRowHeight="15"/>');
    if (sh.colWidths) x.push('<cols>' + sh.colWidths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (w || 10) + '" customWidth="1"/>'; }).join('') + '</cols>');
    else if (sh.widths && sh.widths.length) x.push('<cols>' + sh.widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (w || 14) + '" customWidth="1"/>'; }).join('') + '</cols>');
    x.push('<sheetData>');
    (sh.rows || []).forEach(function (r, ri) {
      if (!r) return;
      var cells = [];
      r.forEach(function (c, ci) {
        if (c === null || c === undefined || c === '') return;
        var ref = col(ci) + (ri + 1), o = typeof c === 'object' ? c : { v: c };
        var s = o.s ? STY[o.s] : (ri === 0 && sh.header ? STY.head : 0), sa = s ? ' s="' + s + '"' : '';
        if (o.f) cells.push('<c r="' + ref + '"' + sa + '><f>' + esc(o.f) + '</f></c>');
        else if (typeof o.v === 'number' && isFinite(o.v)) cells.push('<c r="' + ref + '"' + sa + '><v>' + o.v + '</v></c>');
        else if (o.v !== undefined && o.v !== null && o.v !== '') cells.push('<c r="' + ref + '"' + sa + ' t="inlineStr"><is><t xml:space="preserve">' + esc(o.v) + '</t></is></c>');
      });
      var ht = sh.heights && sh.heights[ri + 1] ? ' ht="' + sh.heights[ri + 1] + '" customHeight="1"' : ri === 0 && sh.header ? ' ht="32" customHeight="1"' : '';
      if (cells.length) x.push('<row r="' + (ri + 1) + '"' + ht + '>' + cells.join('') + '</row>');
    });
    x.push('</sheetData>');
    if (sh.protect) x.push('<sheetProtection sheet="1" objects="1" scenarios="1"/>');
    if (sh.merges && sh.merges.length) x.push('<mergeCells count="' + sh.merges.length + '">' + sh.merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join('') + '</mergeCells>');
    var pri = 1;
    (sh.cf || []).forEach(function (c) { x.push('<conditionalFormatting sqref="' + c.sqref + '">' + c.rules.map(function (r) { return '<cfRule type="expression" dxfId="' + (r.dxf === 'green' ? 1 : 0) + '" priority="' + (pri++) + '"><formula>' + esc(r.f) + '</formula></cfRule>'; }).join('') + '</conditionalFormatting>'); });
    var dv = sh.validations || [];
    if (dv.length) {
      x.push('<dataValidations count="' + dv.length + '">');
      dv.forEach(function (v) {
        var f = v.list ? v.list : '"' + v.values.join(',').replace(/"/g, '') + '"';
        x.push('<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1"' + (v.warn ? ' errorStyle="warning"' : '') +
          ' errorTitle="' + esc(v.errorTitle || 'Not in the list') + '" error="' + esc(v.error || 'Pick a value from the drop-down list.') + '"' +
          (v.prompt ? ' promptTitle="' + esc((v.promptTitle || 'SIMS').slice(0, 32)) + '" prompt="' + esc(v.prompt.slice(0, 255)) + '"' : '') + ' sqref="' + v.sqref + '"><formula1>' + esc(f) + '</formula1></dataValidation>');
      });
      x.push('</dataValidations>');
    }
    x.push('<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/></worksheet>');
    return x.join('');
  }
  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="2"><numFmt numFmtId="164" formatCode="0.00"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts>' +
    '<fonts count="6"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><i/><sz val="11"/><color rgb="FF1F4E79"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="12"/><color rgb="FF0B3D6B"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><sz val="10"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="10"/><name val="Arial"/><family val="2"/></font></fonts>' +
    '<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0B63B1"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEAF2FB"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF4CC"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF3F3F3"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF9DCA4"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFC9D6E3"/></left><right style="thin"><color rgb="FFC9D6E3"/></right><top style="thin"><color rgb="FFC9D6E3"/></top><bottom style="thin"><color rgb="FFC9D6E3"/></bottom><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="21"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"></xf><xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"></xf><xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="5" fillId="5" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"></xf><xf numFmtId="0" fontId="4" fillId="6" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"></xf><xf numFmtId="9" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="165" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="1" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="4" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="9" fontId="5" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"></xf><xf numFmtId="165" fontId="5" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"></xf><xf numFmtId="9" fontId="4" fillId="6" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="1" fontId="4" fillId="6" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="4" fillId="6" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="5" fillId="5" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '<dxfs count="2"><dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf><dxf><font><color rgb="FF006100"/></font><fill><patternFill><bgColor rgb="FFC6EFCE"/></patternFill></fill></dxf></dxfs></styleSheet>';

  /* ---- zip (stored, no compression) ---- */
  var CRC = (function () { var t = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {   // files: [{ name, data: Uint8Array }]
    var enc = new TextEncoder(), parts = [], central = [], off = 0, d = new Date();
    var time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    function u16(a, v) { a.push(v & 255, (v >>> 8) & 255); } function u32(a, v) { a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }
    files.forEach(function (f) {
      var nm = enc.encode(f.name), crc = crc32(f.data), h = [];
      u32(h, 0x04034b50); u16(h, 20); u16(h, 0x0800); u16(h, 0); u16(h, time); u16(h, date); u32(h, crc); u32(h, f.data.length); u32(h, f.data.length); u16(h, nm.length); u16(h, 0);
      parts.push(new Uint8Array(h), nm, f.data);
      var c = []; u32(c, 0x02014b50); u16(c, 20); u16(c, 20); u16(c, 0x0800); u16(c, 0); u16(c, time); u16(c, date); u32(c, crc); u32(c, f.data.length); u32(c, f.data.length); u16(c, nm.length); u16(c, 0); u16(c, 0); u16(c, 0); u16(c, 0); u32(c, 0); u32(c, off);
      central.push(new Uint8Array(c), nm);
      off += h.length + nm.length + f.data.length;
    });
    var cdSize = central.reduce(function (a, b) { return a + b.length; }, 0), e = [];
    u32(e, 0x06054b50); u16(e, 0); u16(e, 0); u16(e, files.length); u16(e, files.length); u32(e, cdSize); u32(e, off); u16(e, 0);
    return new Blob(parts.concat(central, [new Uint8Array(e)]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  S.xlsx = {
    col: col,
    // 'Lists'!$A$2:$A$10 for a column of a sheet
    range: function (sheet, ci, from, to) { return "'" + sheet.replace(/'/g, "''") + "'!$" + col(ci) + '$' + from + ':$' + col(ci) + '$' + to; },
    book: function () {
      var sheets = [], names = [];
      return {
        sheet: function (name, o) { o = o || {}; o.name = String(name).replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31); sheets.push(o); return o; },
        name: function (n, ref) { names.push({ n: n, ref: ref }); },
        blob: function () {
          var enc = new TextEncoder(), files = [], X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
          var ct = X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
            sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') +
            '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>';
          var now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
          files.push({ name: '[Content_Types].xml', s: ct });
          files.push({ name: '_rels/.rels', s: X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>' });
          files.push({ name: 'docProps/core.xml', s: X + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>SIMS template</dc:title><dc:creator>SIMS</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">' + now + '</dcterms:created></cp:coreProperties>' });
          files.push({ name: 'docProps/app.xml', s: X + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SIMS</Application></Properties>' });
          var first = sheets.findIndex ? sheets.findIndex(function (s) { return !s.hidden; }) : 0;
          files.push({ name: 'xl/workbook.xml', s: X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="' + Math.max(0, first) + '"/></bookViews><sheets>' +
            sheets.map(function (s, i) { return '<sheet name="' + esc(s.name) + '" sheetId="' + (i + 1) + '"' + (s.hidden ? ' state="hidden"' : '') + ' r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets>' +
            (names.length ? '<definedNames>' + names.map(function (d) { return '<definedName name="' + d.n + '">' + esc(d.ref) + '</definedName>'; }).join('') + '</definedNames>' : '') +
            '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>' });
          files.push({ name: 'xl/_rels/workbook.xml.rels', s: X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
            sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
            '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' });
          files.push({ name: 'xl/styles.xml', s: STYLES });
          sheets.forEach(function (s, i) { files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', s: sheetXml(s, i === first) }); });
          return zip(files.map(function (f) { return { name: f.name, data: enc.encode(f.s) }; }));
        },
        save: function (fileName) {
          var b = this.blob(), a = document.createElement('a'), url = URL.createObjectURL(b);
          a.href = url; a.download = /\.xlsx$/i.test(fileName) ? fileName : fileName + '.xlsx';
          document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
        }
      };
    }
  };
})();
