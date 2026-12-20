(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var PAGE_W = 850;
  var PAGE_H = 1100;
  var PDF_W = 612;
  var PDF_H = 792;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  // ---------------------------------------------------------------------------
  // 1A. Pure-JS Self-Contained PDF Writer (Zero-CDN Fallback + Crisp Export)
  // ---------------------------------------------------------------------------
  function dataUrlToBytes(dataUrl) {
    var b64 = String(dataUrl || '').split(',')[1] || '';
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function strToBytes(str) {
    var out = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) {
      out[i] = str.charCodeAt(i) & 0xff;
    }
    return out;
  }

  function concatByteChunks(chunks) {
    var total = 0;
    for (var i = 0; i < chunks.length; i++) total += chunks[i].length;
    var out = new Uint8Array(total);
    var offset = 0;
    for (var j = 0; j < chunks.length; j++) {
      out.set(chunks[j], offset);
      offset += chunks[j].length;
    }
    return out;
  }

  function buildPdfFromCanvases(canvases, opts) {
    var list = Array.isArray(canvases) ? canvases.filter(Boolean) : [];
    if (!list.length) return new Uint8Array(0);
    var cfg = opts || {};
    var pageW = Number(cfg.pageWidthPt) || PDF_W;
    var pageH = Number(cfg.pageHeightPt) || PDF_H;
    var jpegQ = Number(cfg.quality) || 0.92;

    var pages = list.map(function (item) {
      if (typeof item === 'string') {
        return { dataUrl: item, w: pageW, h: pageH };
      }
      var cw = item.width || PAGE_W;
      var ch = item.height || PAGE_H;
      var targetW = pageW;
      var targetH = pageH;
      if (cfg.preserveAspect) {
        targetH = Math.round(pageW * (ch / Math.max(1, cw)));
      }
      return {
        dataUrl: item.toDataURL('image/jpeg', jpegQ),
        imgW: cw,
        imgH: ch,
        w: targetW,
        h: targetH
      };
    });

    // Object numbering:
    // 1 = Catalog, 2 = Pages
    // For each page i (0..n-1): imgObj = 3 + i*3, contentObj = 4 + i*3, pageObj = 5 + i*3
    var objMap = {};
    var pageIds = [];
    for (var i = 0; i < pages.length; i++) {
      var pg = pages[i];
      var imgId = 3 + i * 3;
      var contentId = 4 + i * 3;
      var pageId = 5 + i * 3;
      pageIds.push(pageId);

      var imgBytes = dataUrlToBytes(pg.dataUrl);
      var imgW = pg.imgW || Math.round(pageW * 2);
      var imgH = pg.imgH || Math.round(pageH * 2);
      objMap[imgId] = concatByteChunks([
        strToBytes(imgId + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + imgW + ' /Height ' + imgH + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + imgBytes.length + ' >>\nstream\n'),
        imgBytes,
        strToBytes('\nendstream\nendobj\n')
      ]);

      var streamStr = 'q\n' + pg.w + ' 0 0 ' + pg.h + ' 0 0 cm\n/Im' + i + ' Do\nQ\n';
      objMap[contentId] = strToBytes(
        contentId + ' 0 obj\n<< /Length ' + streamStr.length + ' >>\nstream\n' + streamStr + 'endstream\nendobj\n'
      );

      objMap[pageId] = strToBytes(
        pageId + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pg.w + ' ' + pg.h + '] /Resources << /XObject << /Im' + i + ' ' + imgId + ' 0 R >> >> /Contents ' + contentId + ' 0 R >>\nendobj\n'
      );
    }

    objMap[1] = strToBytes('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objMap[2] = strToBytes('2 0 obj\n<< /Type /Pages /Kids [' + pageIds.map(function (id) { return id + ' 0 R'; }).join(' ') + '] /Count ' + pageIds.length + ' >>\nendobj\n');

    var maxObj = 2 + pages.length * 3;
    var chunks = [strToBytes('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
    var offsets = [0];
    var curLen = chunks[0].length;
    for (var id = 1; id <= maxObj; id++) {
      offsets.push(curLen);
      var ob = objMap[id];
      chunks.push(ob);
      curLen += ob.length;
    }

    var xrefLines = ['xref\n0 ' + (maxObj + 1) + '\n', '0000000000 65535 f \n'];
    for (var k = 1; k <= maxObj; k++) {
      xrefLines.push(String(offsets[k]).padStart(10, '0') + ' 00000 n \n');
    }
    var trailer = 'trailer\n<< /Size ' + (maxObj + 1) + ' /Root 1 0 R >>\nstartxref\n' + curLen + '\n%%EOF\n';
    chunks.push(strToBytes(xrefLines.join('') + trailer));
    return concatByteChunks(chunks);
  }

  function downloadBytesAsPdf(bytes, filename) {
    if (!bytes || !bytes.length) return false;
    var safeName = String(filename || 'document.pdf').replace(/[<>:"/\\|?*]+/g, '').trim() || 'document.pdf';
    if (!/\.pdf$/i.test(safeName)) safeName += '.pdf';
    var blob = new Blob([bytes], { type: 'application/pdf' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    return true;
  }

  function buildSamplePolicyCanvases() {
    var pages = [];
    // Page 1
    var c1 = document.createElement('canvas');
    c1.width = 1020;
    c1.height = 1320;
    var g1 = c1.getContext('2d');
    g1.fillStyle = '#ffffff';
    g1.fillRect(0, 0, c1.width, c1.height);
    g1.fillStyle = '#0f172a';
    g1.fillRect(0, 0, c1.width, 108);
    g1.fillStyle = '#ffffff';
    g1.font = 'bold 28px Arial, sans-serif';
    g1.fillText('iPermit · Municipal Permit Application & Site Plan Policy Guide', 56, 56);
    g1.font = '16px Arial, sans-serif';
    g1.fillStyle = '#cbd5e1';
    g1.fillText('SOLARI OPERATIONS HUB · SAMPLE REFERENCE POLICY (PAGE 1 OF 2)', 56, 86);

    g1.fillStyle = '#111827';
    g1.font = 'bold 22px Arial, sans-serif';
    g1.fillText('1. Required Site Plan Components', 56, 170);
    g1.font = '17px Arial, sans-serif';
    var items1 = [
      '• Job ID, Homeowner Name, Full Property Address, and Scope of Work clearly shown at top.',
      '• Property Lines labeled: REAR PL, FRONT PL, and SIDE PL on both sides.',
      '• Structure Footprint (SFR) drawn cleanly with accurate orientation and street frontage.',
      '• Proposed Equipment Units shown as solid markers with leader callout & quantity label.',
      '• Four (4) Setback Dimensions in feet (FT) from equipment to Rear, Front, Left, and Right PL.',
      '• Feathered North Arrow oriented accurately to satellite imagery.',
      '• Street name centered between parallel curb lines at the bottom of the plan.'
    ];
    items1.forEach(function (line, i) {
      g1.fillText(line, 66, 214 + i * 38);
    });

    g1.fillStyle = '#0f172a';
    g1.font = 'bold 22px Arial, sans-serif';
    g1.fillText('2. Pre-Submission Compliance Checklist', 56, 530);
    var checks = [
      'Verify Contractor License / Code matches Airtable Contractor Notes.',
      'Confirm Jurisdiction submission channel (Portal / Email / Mail / In-Person).',
      'Check if HOA approval, equipment spec sheet, or Title 24 docs are required.',
      'Attach generated Site Plan PDF and confirm street name & setbacks match GIS.',
      'Verify equipment noise/setback compliance (typically 3–5 FT side yard minimum).'
    ];
    checks.forEach(function (txt, idx) {
      var y = 576 + idx * 54;
      g1.strokeStyle = '#334155';
      g1.lineWidth = 2;
      g1.strokeRect(66, y - 20, 22, 22);
      g1.fillStyle = '#1e293b';
      g1.font = '17px Arial, sans-serif';
      g1.fillText(txt, 102, y - 3);
    });

    g1.fillStyle = '#f8fafc';
    g1.fillRect(56, 880, c1.width - 112, 210);
    g1.strokeStyle = '#cbd5e1';
    g1.lineWidth = 1.5;
    g1.strokeRect(56, 880, c1.width - 112, 210);
    g1.fillStyle = '#0f172a';
    g1.font = 'bold 18px Arial, sans-serif';
    g1.fillText('Agent Review Notes / Policy Exceptions:', 76, 916);
    for (var l = 0; l < 4; l++) {
      g1.strokeStyle = '#94a3b8';
      g1.lineWidth = 1;
      g1.beginPath();
      g1.moveTo(76, 958 + l * 32);
      g1.lineTo(c1.width - 76, 958 + l * 32);
      g1.stroke();
    }

    g1.fillStyle = '#64748b';
    g1.font = '13px Arial, sans-serif';
    g1.fillText('Use the PDF Editor toolbar above to add text, checkmarks, highlights, whiteout, signatures, or dates.', 56, 1265);
    pages.push(c1);

    // Page 2
    var c2 = document.createElement('canvas');
    c2.width = 1020;
    c2.height = 1320;
    var g2 = c2.getContext('2d');
    g2.fillStyle = '#ffffff';
    g2.fillRect(0, 0, c2.width, c2.height);
    g2.fillStyle = '#1e293b';
    g2.fillRect(0, 0, c2.width, 84);
    g2.fillStyle = '#ffffff';
    g2.font = 'bold 24px Arial, sans-serif';
    g2.fillText('iPermit · Municipal Permit Policy Sign-Off & Setback Summary', 56, 52);

    g2.fillStyle = '#111827';
    g2.font = 'bold 20px Arial, sans-serif';
    g2.fillText('3. Standard Like-for-Like Equipment Setback Reference', 56, 148);
    var rows = [
      ['Jurisdiction Type', 'Typical Side PL', 'Typical Rear PL', 'Roof Unit Rule'],
      ['Standard CA Residential', '3–5 FT min', '5–10 FT min', 'Verify curb weight & screening'],
      ['Coastal / Santa Monica', '4–5 FT min', '10 FT min', 'Check visual screen & noise'],
      ['Massachusetts / OOS', 'Per local zoning', 'Per local zoning', 'Verify US VPN portal access']
    ];
    rows.forEach(function (row, rIdx) {
      var y = 186 + rIdx * 48;
      g2.fillStyle = rIdx === 0 ? '#e2e8f0' : (rIdx % 2 === 0 ? '#f8fafc' : '#ffffff');
      g2.fillRect(56, y, c2.width - 112, 48);
      g2.strokeStyle = '#cbd5e1';
      g2.strokeRect(56, y, c2.width - 112, 48);
      g2.fillStyle = '#0f172a';
      g2.font = (rIdx === 0 ? 'bold ' : '') + '15px Arial, sans-serif';
      g2.fillText(row[0], 70, y + 30);
      g2.fillText(row[1], 320, y + 30);
      g2.fillText(row[2], 510, y + 30);
      g2.fillText(row[3], 695, y + 30);
    });

    g2.fillStyle = '#111827';
    g2.font = 'bold 20px Arial, sans-serif';
    g2.fillText('4. Reviewer Verification & Signature', 56, 460);
    var fields = ['Permit Specialist Name:', 'Job ID / Application #:', 'Date Verified:', 'Reviewer Signature:'];
    fields.forEach(function (lbl, idx) {
      var y = 520 + idx * 72;
      g2.fillStyle = '#334155';
      g2.font = 'bold 16px Arial, sans-serif';
      g2.fillText(lbl, 66, y);
      g2.strokeStyle = '#475569';
      g2.lineWidth = 1.5;
      g2.beginPath();
      g2.moveTo(290, y + 4);
      g2.lineTo(c2.width - 80, y + 4);
      g2.stroke();
    });

    g2.fillStyle = '#64748b';
    g2.font = '13px Arial, sans-serif';
    g2.fillText('Page 2 of 2 · Sample Permit Application Policy Document', 56, 1265);
    pages.push(c2);
    return pages;
  }

  function buildSamplePermitPolicyPdfBytes() {
    var canvases = buildSamplePolicyCanvases();
    return buildPdfFromCanvases(canvases, { pageWidthPt: PDF_W, pageHeightPt: PDF_H, quality: 0.9 });
  }

  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // 1B. Digital Site Plan Module — Google Earth, Pages-Style Vector Editor,
  //     Gemini Automated Site Plan Drawing & Clear All
  // ---------------------------------------------------------------------------
  var DEFAULT_LOT_BOX = { x: 230, y: 295, w: 310, h: 580 };

  function formatSitePlanScope(rawScope, jobType) {
    var s = String(rawScope || '').trim().replace(/^scope\s*:\s*/i, '').trim();
    if (!s) {
      s = jobType === 'new'
        ? 'Install new exterior heat pump equipment'
        : 'Change out (2) heat pump package units on roof';
    }
    var jt = String(jobType || '').trim().toLowerCase();
    var looksChangeout = jt === 'changeout' || (!jt && /change[\s-]*out|replace|replacement/i.test(s));
    if (looksChangeout && !/like\s+for\s+like/i.test(s)) {
      s = s.replace(/[.,;\s]+$/, '') + ', like for like.';
    } else if (!/[.!?]$/.test(s)) {
      s += '.';
    }
    return 'SCOPE: ' + s;
  }

  function extractStreetName(address) {
    var s = String(address || '').trim();
    if (!s) return 'STREET NAME';
    var firstPart = s.split(',')[0].trim();
    var withoutNum = firstPart.replace(/^\d+[a-zA-Z0-9-]*\s+/, '').trim();
    return (withoutNum || firstPart).toUpperCase();
  }

  function getGoogleEarthUrl(address) {
    var q = String(address || '').trim();
    return q ? ('https://earth.google.com/web/search/' + encodeURIComponent(q)) : 'https://earth.google.com/web/';
  }

  function getGoogleStreetViewUrl(address, coords) {
    if (coords && isFinite(Number(coords.lat)) && isFinite(Number(coords.lon)) && (Number(coords.lat) !== 0 || Number(coords.lon) !== 0)) {
      return 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + Number(coords.lat) + ',' + Number(coords.lon);
    }
    var q = String(address || '').trim();
    return q
      ? ('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q) + '&layer=c')
      : 'https://www.google.com/maps';
  }

  function getExportPdfFilename(jobId) {
    var clean = String(jobId || '').trim().replace(/^#+/, '').replace(/[<>:"/\\|?*]+/g, '').trim();
    return (clean || 'Draft') + ' Site Plan.pdf';
  }

  function measureAerialDistanceFt(p1, p2, ftPerPx) {
    if (!p1 || !p2) return 0;
    var px = Math.hypot((Number(p2.x) || 0) - (Number(p1.x) || 0), (Number(p2.y) || 0) - (Number(p1.y) || 0));
    var scale = Number(ftPerPx) > 0 ? Number(ftPerPx) : 0.35;
    return Math.max(0, Math.round(px * scale));
  }

  function makePresetPolygon(presetName, lot) {
    var b = lot || DEFAULT_LOT_BOX;
    if (presetName === 'rect') {
      return [
        { x: b.x + 52, y: b.y + 115 },
        { x: b.x + b.w - 48, y: b.y + 115 },
        { x: b.x + b.w - 48, y: b.y + b.h - 115 },
        { x: b.x + 52, y: b.y + b.h - 115 }
      ];
    }
    if (presetName === 'l-shape') {
      return [
        { x: b.x + 52, y: b.y + 115 },
        { x: b.x + b.w - 48, y: b.y + 115 },
        { x: b.x + b.w - 48, y: b.y + 290 },
        { x: b.x + 170, y: b.y + 290 },
        { x: b.x + 170, y: b.y + b.h - 115 },
        { x: b.x + 52, y: b.y + b.h - 115 }
      ];
    }
    return [
      { x: b.x + 198, y: b.y + 118 },
      { x: b.x + 262, y: b.y + 118 },
      { x: b.x + 262, y: b.y + 460 },
      { x: b.x + 158, y: b.y + 460 },
      { x: b.x + 158, y: b.y + 488 },
      { x: b.x + 52, y: b.y + 488 },
      { x: b.x + 52, y: b.y + 394 },
      { x: b.x + 145, y: b.y + 394 },
      { x: b.x + 145, y: b.y + 225 },
      { x: b.x + 52, y: b.y + 225 },
      { x: b.x + 52, y: b.y + 142 },
      { x: b.x + 198, y: b.y + 142 }
    ];
  }

  function makeLotPolygon(lot) {
    var b = lot || DEFAULT_LOT_BOX;
    return [
      { x: b.x, y: b.y },
      { x: b.x + b.w, y: b.y },
      { x: b.x + b.w, y: b.y + b.h },
      { x: b.x, y: b.y + b.h }
    ];
  }

  function synthesizeObjectsFromPlan(spec) {
    var s = spec || {};
    var lot = s.lotBox || clone(DEFAULT_LOT_BOX);
    var lotPoly = Array.isArray(s.lotPoly) && s.lotPoly.length >= 3 ? clone(s.lotPoly) : makeLotPolygon(lot);
    var bldgPoly = Array.isArray(s.buildingPoly) && s.buildingPoly.length >= 3 ? clone(s.buildingPoly) : makePresetPolygon('stepped', lot);
    var sfrPos = s.sfrLabelPos || { x: lot.x + 132, y: lot.y + 192 };
    var bldgLabel = String(s.buildingType || s.buildingLabel || 'SFR').toUpperCase();
    var eqLabel = String(s.equipmentLabel || '(2) HEAT PUMP PACKAGE UNITS').toUpperCase();
    var streetName = String(s.streetName || extractStreetName(s.address) || 'STREET NAME').toUpperCase();
    var northDeg = isFinite(Number(s.northAngleDeg)) ? Number(s.northAngleDeg) : -30;
    var units = Array.isArray(s.equipmentUnits) && s.equipmentUnits.length
      ? s.equipmentUnits
      : [
          { x: lot.x + 198, y: lot.y + 302, w: 26, h: 26 },
          { x: lot.x + 206, y: lot.y + 408, w: 26, h: 26 }
        ];
    var cp = s.calloutPos || { x: 615, y: 558 };
    var lotW = Math.max(10, Number(s.lotWidthFt) || 65);
    var lotD = Math.max(20, Number(s.lotDepthFt) || 130);
    var measured = s.measuredSetbacks || {};

    // Identify extreme equipment units for setback arrows
    var rearU = units[0], frontU = units[0], leftU = units[0], rightU = units[0];
    units.forEach(function (u) {
      if (u.y < rearU.y) rearU = u;
      if (u.y > frontU.y) frontU = u;
      if (u.x < leftU.x) leftU = u;
      if (u.x > rightU.x) rightU = u;
    });
    var rearFt = measured.rearFt ? String(measured.rearFt) : String(Math.max(1, Math.round(((rearU.y - lot.y) / lot.h) * lotD)));
    var frontFt = measured.frontFt ? String(measured.frontFt) : String(Math.max(1, Math.round(((lot.y + lot.h - frontU.y) / lot.h) * lotD)));
    var leftFt = measured.leftFt ? String(measured.leftFt) : String(Math.max(1, Math.round(((leftU.x - lot.x) / lot.w) * lotW)));
    var rightFt = measured.rightFt ? String(measured.rightFt) : String(Math.max(1, Math.round(((lot.x + lot.w - rightU.x) / lot.w) * lotW)));

    var fmtScope = formatSitePlanScope(s.scope, s.jobType);
    var objs = [];

    // 1. Editable Job Header Block
    objs.push({
      id: uid('hdr'),
      kind: 'header',
      role: 'header',
      x: 96,
      y: 88,
      w: 660,
      jobId: String(s.jobId || '').trim(),
      homeowner: String(s.homeowner || '').trim(),
      address: String(s.address || '').trim(),
      scope: fmtScope,
      jobType: s.jobType || 'changeout',
      fontSize: 18,
      color: '#000000',
      opacity: 1
    });

    // 2. Property Line Polygon + Individual PL Labels
    objs.push({
      id: uid('pl'),
      kind: 'polygon',
      role: 'propertyLine',
      points: lotPoly,
      stroke: '#000000',
      fill: 'transparent',
      lineWidth: 2.6,
      dash: false,
      rotation: 0,
      opacity: 1
    });
    objs.push({ id: uid('txt'), kind: 'text', role: 'plLabel', x: lot.x - 10, y: lot.y - 26, text: 'REAR PL', fontSize: 16, bold: false, color: '#000000', align: 'left', maxWidth: 160, rotation: 0, opacity: 1 });
    objs.push({ id: uid('txt'), kind: 'text', role: 'plLabel', x: lot.x - 16, y: lot.y + lot.h + 12, text: 'FRONT PL', fontSize: 16, bold: false, color: '#000000', align: 'left', maxWidth: 160, rotation: 0, opacity: 1 });
    objs.push({ id: uid('txt'), kind: 'text', role: 'plLabel', x: lot.x - 86, y: lot.y + lot.h - 46, text: 'SIDE PL', fontSize: 15, bold: false, color: '#000000', align: 'left', maxWidth: 120, rotation: 0, opacity: 1 });
    objs.push({ id: uid('txt'), kind: 'text', role: 'plLabel', x: lot.x + lot.w + 14, y: lot.y + lot.h - 46, text: 'SIDE PL', fontSize: 15, bold: false, color: '#000000', align: 'left', maxWidth: 120, rotation: 0, opacity: 1 });

    // 3. Building Footprint Polygon + Building Designation Label
    objs.push({
      id: uid('bldg'),
      kind: 'polygon',
      role: 'building',
      points: bldgPoly,
      stroke: '#000000',
      fill: '#ffffff',
      lineWidth: 2.2,
      dash: false,
      rotation: 0,
      opacity: 1
    });
    objs.push({
      id: uid('blbl'),
      kind: 'text',
      role: 'buildingLabel',
      x: sfrPos.x - 24,
      y: sfrPos.y - 9,
      text: bldgLabel,
      fontSize: 17,
      bold: true,
      color: '#000000',
      align: 'center',
      maxWidth: 160,
      rotation: 0,
      opacity: 1
    });

    // 4. Four Setback Measurement Arrows + Paired Distance Labels
    var rearSz = Number(rearU.h || rearU.size) || 26;
    var frontSz = Number(frontU.h || frontU.size) || 26;
    var leftSz = Number(leftU.w || leftU.size) || 26;
    var rightSz = Number(rightU.w || rightU.size) || 26;
    objs.push({
      id: uid('sb-rear'),
      kind: 'line',
      role: 'setback',
      side: 'rear',
      x1: rearU.x,
      y1: rearU.y - rearSz / 2,
      x2: rearU.x,
      y2: lot.y + 2,
      stroke: '#000000',
      lineWidth: 1.5,
      dash: false,
      startArrow: false,
      endArrow: true,
      label: rearFt.replace(/\s*FT$/i, '') + ' FT',
      labelOffsetX: 34,
      labelOffsetY: -60,
      opacity: 1
    });
    objs.push({
      id: uid('sb-front'),
      kind: 'line',
      role: 'setback',
      side: 'front',
      x1: frontU.x,
      y1: frontU.y + frontSz / 2,
      x2: frontU.x,
      y2: lot.y + lot.h - 2,
      stroke: '#000000',
      lineWidth: 1.5,
      dash: false,
      startArrow: false,
      endArrow: true,
      label: frontFt.replace(/\s*FT$/i, '') + ' FT',
      labelOffsetX: 34,
      labelOffsetY: 50,
      opacity: 1
    });
    objs.push({
      id: uid('sb-left'),
      kind: 'line',
      role: 'setback',
      side: 'left',
      x1: leftU.x - leftSz / 2,
      y1: leftU.y,
      x2: lot.x + 2,
      y2: leftU.y,
      stroke: '#000000',
      lineWidth: 1.5,
      dash: false,
      startArrow: false,
      endArrow: true,
      label: leftFt.replace(/\s*FT$/i, '') + ' FT',
      labelOffsetX: -36,
      labelOffsetY: 18,
      opacity: 1
    });
    objs.push({
      id: uid('sb-right'),
      kind: 'line',
      role: 'setback',
      side: 'right',
      x1: rightU.x + rightSz / 2,
      y1: rightU.y,
      x2: lot.x + lot.w - 2,
      y2: rightU.y,
      stroke: '#000000',
      lineWidth: 1.5,
      dash: false,
      startArrow: false,
      endArrow: true,
      label: rightFt.replace(/\s*FT$/i, '') + ' FT',
      labelOffsetX: 16,
      labelOffsetY: 18,
      opacity: 1
    });

    // 5. Callout Leader Lines + Solid Equipment Units + Equipment Callout Label
    units.forEach(function (u) {
      objs.push({
        id: uid('ldr'),
        kind: 'line',
        role: 'leader',
        x1: u.x,
        y1: u.y,
        x2: cp.x - 8,
        y2: cp.y + 14,
        stroke: '#000000',
        lineWidth: 2.0,
        dash: false,
        startArrow: false,
        endArrow: false,
        label: '',
        opacity: 1
      });
    });
    units.forEach(function (u) {
      var uw = Number(u.w || u.size) || 26;
      var uh = Number(u.h || u.size) || 26;
      objs.push({
        id: uid('eq'),
        kind: 'rect',
        role: 'equipment',
        x: Math.round(u.x - uw / 2),
        y: Math.round(u.y - uh / 2),
        w: uw,
        h: uh,
        fill: '#000000',
        stroke: '#000000',
        lineWidth: 1.5,
        rotation: 0,
        opacity: 1
      });
    });
    objs.push({
      id: uid('eqtxt'),
      kind: 'text',
      role: 'callout',
      x: cp.x,
      y: cp.y,
      text: eqLabel,
      fontSize: 16,
      bold: false,
      color: '#000000',
      align: 'left',
      maxWidth: 195,
      rotation: 0,
      opacity: 1
    });

    // 6. Parallel Street Curb Lines + Street Name Label
    var stTopY = lot.y + lot.h + 48;
    objs.push({
      id: uid('st1'),
      kind: 'line',
      role: 'street',
      x1: lot.x,
      y1: stTopY,
      x2: lot.x + lot.w,
      y2: stTopY,
      stroke: '#000000',
      lineWidth: 2.6,
      dash: false,
      startArrow: false,
      endArrow: false,
      label: '',
      opacity: 1
    });
    objs.push({
      id: uid('st2'),
      kind: 'line',
      role: 'street',
      x1: lot.x,
      y1: stTopY + 34,
      x2: lot.x + lot.w,
      y2: stTopY + 34,
      stroke: '#000000',
      lineWidth: 2.6,
      dash: false,
      startArrow: false,
      endArrow: false,
      label: '',
      opacity: 1
    });
    objs.push({
      id: uid('stlbl'),
      kind: 'text',
      role: 'streetLabel',
      x: lot.x + lot.w / 2 - 80,
      y: stTopY + 9,
      text: streetName,
      fontSize: 16,
      bold: false,
      color: '#000000',
      align: 'center',
      maxWidth: 160,
      rotation: 0,
      opacity: 1
    });

    // 7. Rotatable Feathered North Arrow
    objs.push({
      id: uid('north'),
      kind: 'north',
      role: 'north',
      x: 682,
      y: 922,
      angleDeg: northDeg,
      scale: 1,
      color: '#000000',
      opacity: 1
    });

    return objs;
  }

  function createDefaultSitePlanState() {
    var base = {
      importedImageDataUrl: '',
      importedImageWidth: 0,
      importedImageHeight: 0,
      importedSourceLabel: 'Architectural Template',
      propertyMapDataUrl: '',
      propertyMapLabel: '',
      coords: null,
      ftPerPx: 0.35,
      refTab: 'aerial',
      refDrawerOpen: true,
      inspectorTab: 'job',
      rulerActive: false,
      rulerP1: null,
      rulerP2: null,
      rulerDistFt: 0,
      showUnderlay: false,
      underlayOpacity: 0.32,
      includeUnderlayInPdf: false,
      jobId: '',
      homeowner: '',
      address: '',
      scope: 'Change out (2) heat pump package units on roof, like for like.',
      jobType: 'changeout',
      buildingType: 'SFR',
      streetName: 'STREET NAME',
      equipmentLabel: '(2) HEAT PUMP PACKAGE UNITS',
      lotWidthFt: 65,
      lotDepthFt: 130,
      measuredSetbacks: { rearFt: '', frontFt: '', leftFt: '', rightFt: '' },
      northAngleDeg: -30,
      lotBox: clone(DEFAULT_LOT_BOX),
      objects: [],
      clipboardObj: null,
      selectedId: '',
      selectedVertexIdx: -1,
      tool: 'select',
      aiEngineLabel: '',
      aiBusy: false,
      preExportOpen: false,
      history: [],
      redoStack: [],
      lastGeneratedPdfBytes: null,
      lastGeneratedFilename: ''
    };
    base.objects = synthesizeObjectsFromPlan(base);
    return base;
  }

  var sitePlanState = createDefaultSitePlanState();
  var cachedUnderlayImg = null;
  var cachedUnderlaySrc = '';
  var cachedRulerImg = null;
  var cachedRulerSrc = '';
  var spDrag = null;
  var spHoverPt = null;
  var spModalOpts = null;
  var spKeyHandlerBound = false;

  function ensureUnderlayImageLoaded(src, cb) {
    if (!src) {
      cachedUnderlayImg = null;
      cachedUnderlaySrc = '';
      return;
    }
    if (cachedUnderlaySrc === src && cachedUnderlayImg && cachedUnderlayImg.complete) return;
    var img = new Image();
    cachedUnderlaySrc = src;
    cachedUnderlayImg = img;
    img.onload = function () { if (cb) cb(); };
    img.src = src;
  }

  function pushSpHistory() {
    sitePlanState.history.push(clone({
      objects: sitePlanState.objects,
      jobId: sitePlanState.jobId,
      homeowner: sitePlanState.homeowner,
      address: sitePlanState.address,
      scope: sitePlanState.scope,
      jobType: sitePlanState.jobType,
      buildingType: sitePlanState.buildingType,
      streetName: sitePlanState.streetName,
      measuredSetbacks: sitePlanState.measuredSetbacks,
      northAngleDeg: sitePlanState.northAngleDeg
    }));
    if (sitePlanState.history.length > 35) sitePlanState.history.shift();
    sitePlanState.redoStack = [];
  }

  function applySpSnapshot(snap) {
    if (!snap) return;
    Object.keys(snap).forEach(function (k) {
      sitePlanState[k] = clone(snap[k]);
    });
    sitePlanState.selectedId = '';
    sitePlanState.selectedVertexIdx = -1;
  }

  function undoSitePlan() {
    if (!sitePlanState.history.length) return false;
    sitePlanState.redoStack.push(clone({
      objects: sitePlanState.objects,
      jobId: sitePlanState.jobId,
      homeowner: sitePlanState.homeowner,
      address: sitePlanState.address,
      scope: sitePlanState.scope,
      jobType: sitePlanState.jobType,
      buildingType: sitePlanState.buildingType,
      streetName: sitePlanState.streetName,
      measuredSetbacks: sitePlanState.measuredSetbacks,
      northAngleDeg: sitePlanState.northAngleDeg
    }));
    applySpSnapshot(sitePlanState.history.pop());
    redrawSpModalCanvas();
    refreshInspectorPanel();
    return true;
  }

  function redoSitePlan() {
    if (!sitePlanState.redoStack.length) return false;
    sitePlanState.history.push(clone({
      objects: sitePlanState.objects,
      jobId: sitePlanState.jobId,
      homeowner: sitePlanState.homeowner,
      address: sitePlanState.address,
      scope: sitePlanState.scope,
      jobType: sitePlanState.jobType,
      buildingType: sitePlanState.buildingType,
      streetName: sitePlanState.streetName,
      measuredSetbacks: sitePlanState.measuredSetbacks,
      northAngleDeg: sitePlanState.northAngleDeg
    }));
    applySpSnapshot(sitePlanState.redoStack.pop());
    redrawSpModalCanvas();
    refreshInspectorPanel();
    return true;
  }

  function clearAllSitePlanObjects(opts) {
    var skip = Boolean(opts && opts.skipConfirm);
    if (!skip && sitePlanState.objects.length > 0) {
      if (!global.confirm('Clear all objects from this site plan? You can use Undo to restore them.')) {
        return false;
      }
    }
    pushSpHistory();
    sitePlanState.objects = [];
    sitePlanState.selectedId = '';
    sitePlanState.selectedVertexIdx = -1;
    sitePlanState.aiEngineLabel = '';
    redrawSpModalCanvas();
    refreshInspectorPanel();
    return true;
  }

  function getSelectedObject() {
    if (!sitePlanState.selectedId) return null;
    return (sitePlanState.objects || []).find(function (o) { return o && o.id === sitePlanState.selectedId; }) || null;
  }

  function addSitePlanObject(obj) {
    if (!obj || !obj.kind) return null;
    pushSpHistory();
    var created = Object.assign({ id: uid(obj.kind), opacity: 1 }, clone(obj));
    sitePlanState.objects.push(created);
    sitePlanState.selectedId = created.id;
    sitePlanState.selectedVertexIdx = -1;
    redrawSpModalCanvas();
    refreshInspectorPanel();
    return created;
  }

  function copySelectedSitePlanObject() {
    var sel = getSelectedObject();
    if (!sel) return null;
    sitePlanState.clipboardObj = clone(sel);
    return sitePlanState.clipboardObj;
  }

  function pasteSitePlanObject() {
    if (!sitePlanState.clipboardObj) return null;
    var c = clone(sitePlanState.clipboardObj);
    c.id = uid(c.kind);
    if (c.kind === 'polygon' && Array.isArray(c.points)) {
      c.points = c.points.map(function (p) { return { x: p.x + 22, y: p.y + 22 }; });
    } else if (c.kind === 'line') {
      c.x1 += 22; c.y1 += 22; c.x2 += 22; c.y2 += 22;
    } else if (c.kind === 'freehand' && Array.isArray(c.points)) {
      c.points = c.points.map(function (p) { return { x: p.x + 22, y: p.y + 22 }; });
    } else {
      c.x = (Number(c.x) || 200) + 22;
      c.y = (Number(c.y) || 200) + 22;
    }
    pushSpHistory();
    sitePlanState.objects.push(c);
    sitePlanState.selectedId = c.id;
    sitePlanState.clipboardObj = clone(c);
    redrawSpModalCanvas();
    refreshInspectorPanel();
    return c;
  }

  function syncHeaderObjectFromState() {
    var hdr = (sitePlanState.objects || []).find(function (o) { return o && o.kind === 'header'; });
    if (hdr) {
      hdr.jobId = String(sitePlanState.jobId || '').trim();
      hdr.homeowner = String(sitePlanState.homeowner || '').trim();
      hdr.address = String(sitePlanState.address || '').trim();
      hdr.scope = formatSitePlanScope(sitePlanState.scope, sitePlanState.jobType);
      hdr.jobType = sitePlanState.jobType || 'changeout';
    }
  }

  function applyMeasuredSetbackToSide(side, ftVal) {
    var clean = String(ftVal || '').replace(/[^0-9.]/g, '');
    if (!clean) return false;
    var key = side + 'Ft';
    sitePlanState.measuredSetbacks = sitePlanState.measuredSetbacks || {};
    sitePlanState.measuredSetbacks[key] = clean;
    pushSpHistory();
    var lineObj = (sitePlanState.objects || []).find(function (o) { return o && o.kind === 'line' && o.role === 'setback' && o.side === side; });
    if (lineObj) {
      lineObj.label = clean + ' FT';
    }
    redrawSpModalCanvas();
    refreshInspectorPanel();
    return true;
  }

  function updateBuildingLabelOnCanvas(newLabel) {
    sitePlanState.buildingType = String(newLabel || 'SFR');
    var bLbl = (sitePlanState.objects || []).find(function (o) { return o && o.kind === 'text' && o.role === 'buildingLabel'; });
    if (bLbl) {
      bLbl.text = sitePlanState.buildingType.toUpperCase();
    }
    redrawSpModalCanvas();
    refreshInspectorPanel();
  }

  // Image auto-analysis (crops bottom banner, clusters red X markers, traces roof polygon)
  function getAutoTraceFromImage(img) {
    var lot = clone(DEFAULT_LOT_BOX);
    var maxDim = 280;
    var natW = img.naturalWidth || img.width || 280;
    var natH = img.naturalHeight || img.height || 280;
    var scale = maxDim / Math.max(natW, natH);
    var w = Math.max(40, Math.round(natW * scale));
    var h = Math.max(40, Math.round(natH * scale));
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    var imgData;
    try {
      imgData = ctx.getImageData(0, 0, w, h);
    } catch (e) {
      return {
        buildingPoly: makePresetPolygon('stepped', lot),
        equipmentUnits: [
          { x: lot.x + 198, y: lot.y + 302, w: 26, h: 26 },
          { x: lot.x + 206, y: lot.y + 408, w: 26, h: 26 }
        ],
        sfrLabelPos: { x: lot.x + 132, y: lot.y + 192 }
      };
    }

    var d = imgData.data;
    var cropH = h;
    var minCropH = Math.round(h * 0.78);
    for (var y = h - 1; y >= minCropH; y--) {
      var darkCnt = 0, whiteCnt = 0;
      for (var x = 0; x < w; x++) {
        var idx = (y * w + x) * 4;
        var luma = 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
        if (luma < 45) darkCnt++;
        else if (luma > 235) whiteCnt++;
      }
      if (Math.max(darkCnt, whiteCnt) / w > 0.72) cropH = y;
      else break;
    }

    var redPts = [];
    for (var ry = 2; ry < cropH - 2; ry++) {
      for (var rx = 2; rx < w - 2; rx++) {
        var ri = (ry * w + rx) * 4;
        if (d[ri] > 165 && d[ri + 1] < 85 && d[ri + 2] < 85) redPts.push({ x: rx, y: ry });
      }
    }
    var clusters = [];
    redPts.forEach(function (p) {
      var found = clusters.find(function (cl) {
        var dx = p.x - cl.cx, dy = p.y - cl.cy;
        return dx * dx + dy * dy <= 28 * 28;
      });
      if (found) {
        found.sumX += p.x; found.sumY += p.y; found.count++;
        found.cx = found.sumX / found.count; found.cy = found.sumY / found.count;
      } else {
        clusters.push({ sumX: p.x, sumY: p.y, count: 1, cx: p.x, cy: p.y });
      }
    });
    var validClusters = clusters.filter(function (cl) { return cl.count >= 4; }).slice(0, 6);

    var x0 = Math.round(w * 0.14), x1 = Math.round(w * 0.86);
    var y0 = Math.round(cropH * 0.14), y1 = Math.round(cropH * 0.86);
    var lumas = [];
    for (var sy = y0; sy < y1; sy++) {
      for (var sx = x0; sx < x1; sx++) {
        var si = (sy * w + sx) * 4;
        lumas.push(0.299 * d[si] + 0.587 * d[si + 1] + 0.114 * d[si + 2]);
      }
    }
    var mean = lumas.reduce(function (acc, v) { return acc + v; }, 0) / Math.max(1, lumas.length);
    var variance = lumas.reduce(function (acc, v) { return acc + (v - mean) * (v - mean); }, 0) / Math.max(1, lumas.length);
    var thresh = clamp(mean + 0.45 * Math.sqrt(variance), 110, 220);

    var bandCount = 4;
    var bandH = Math.max(1, Math.floor((y1 - y0) / bandCount));
    var spans = [];
    for (var bi = 0; bi < bandCount; bi++) {
      var by0 = y0 + bi * bandH;
      var by1 = bi === bandCount - 1 ? y1 : (by0 + bandH);
      var xs = [];
      for (var yRow = by0; yRow < by1; yRow++) {
        for (var xCol = x0; xCol < x1; xCol++) {
          var oi = (yRow * w + xCol) * 4;
          var or = d[oi], og = d[oi + 1], ob = d[oi + 2];
          var ol = 0.299 * or + 0.587 * og + 0.114 * ob;
          var maxC = Math.max(or, og, ob);
          var minC = Math.min(or, og, ob);
          var sat = maxC > 0 ? (maxC - minC) / maxC : 0;
          if (ol > thresh && sat < 0.35) xs.push(xCol);
        }
      }
      if (xs.length >= 12) {
        xs.sort(function (a, b) { return a - b; });
        spans.push({
          leftFrac: clamp((xs[Math.floor(xs.length * 0.12)] - x0) / Math.max(1, x1 - x0), 0.04, 0.44),
          rightFrac: clamp((xs[Math.floor(xs.length * 0.88)] - x0) / Math.max(1, x1 - x0), 0.56, 0.96)
        });
      }
    }

    var poly;
    if (spans.length >= 2) {
      var padX = 48, padYTop = 112, padYBot = 92;
      var availW = lot.w - padX * 2, availH = lot.h - padYTop - padYBot;
      var stepH = availH / spans.length;
      var topPts = [], botPts = [];
      spans.forEach(function (sp, sIdx) {
        var syTop = Math.round(lot.y + padYTop + sIdx * stepH);
        var syBot = Math.round(lot.y + padYTop + (sIdx + 1) * stepH);
        var lx = Math.round(lot.x + padX + sp.leftFrac * availW);
        var rxP = Math.round(lot.x + padX + sp.rightFrac * availW);
        if (sIdx === 0) topPts.push({ x: lx, y: syTop });
        topPts.push({ x: rxP, y: syTop });
        topPts.push({ x: rxP, y: syBot });
        botPts.push({ x: lx, y: syBot });
        botPts.push({ x: lx, y: syTop });
      });
      poly = topPts.concat(botPts.reverse()).filter(function (pt, idx, arr) {
        var prev = arr[(idx - 1 + arr.length) % arr.length];
        return Math.abs(pt.x - prev.x) > 3 || Math.abs(pt.y - prev.y) > 3;
      });
      if (poly.length < 4 || poly.length > 14) poly = makePresetPolygon('stepped', lot);
    } else {
      poly = makePresetPolygon('stepped', lot);
    }

    var minPx = Infinity, maxPx = -Infinity, minPy = Infinity, maxPy = -Infinity;
    poly.forEach(function (pt) {
      if (pt.x < minPx) minPx = pt.x;
      if (pt.x > maxPx) maxPx = pt.x;
      if (pt.y < minPy) minPy = pt.y;
      if (pt.y > maxPy) maxPy = pt.y;
    });

    var units = validClusters.length
      ? validClusters.map(function (cl) {
          return {
            x: clamp(Math.round(lot.x + (cl.cx / w) * lot.w), minPx + 22, maxPx - 22),
            y: clamp(Math.round(lot.y + (cl.cy / cropH) * lot.h), minPy + 22, maxPy - 22),
            w: 26,
            h: 26
          };
        })
      : [
          { x: Math.round((minPx + maxPx) / 2 + 12), y: Math.round(minPy + (maxPy - minPy) * 0.44), w: 26, h: 26 },
          { x: Math.round((minPx + maxPx) / 2 + 18), y: Math.round(minPy + (maxPy - minPy) * 0.72), w: 26, h: 26 }
        ];

    return {
      buildingPoly: poly,
      sfrLabelPos: { x: Math.round(minPx + (maxPx - minPx) * 0.36), y: Math.round(minPy + (maxPy - minPy) * 0.22) },
      equipmentUnits: units
    };
  }

  function analyzeSiteImageToPlan(dataUrl, meta) {
    var m = meta || {};
    var jobType = m.jobType || 'changeout';
    var base = {
      jobId: String(m.jobId || '').trim(),
      homeowner: String(m.homeowner || '').trim(),
      address: String(m.address || '').trim(),
      scope: String(m.scope || '').trim() || 'Change out (2) heat pump package units on roof, like for like.',
      jobType: jobType,
      buildingType: String(m.buildingType || 'SFR'),
      streetName: extractStreetName(m.address),
      propertyMapDataUrl: String(m.propertyMapDataUrl || ''),
      propertyMapLabel: String(m.propertyMapLabel || ''),
      coords: m.coords || null,
      ftPerPx: Number(m.ftPerPx) > 0 ? Number(m.ftPerPx) : 0.35
    };
    if (!dataUrl) {
      var objsDef = synthesizeObjectsFromPlan(base);
      return Promise.resolve(Object.assign(base, {
        importedImageDataUrl: '',
        importedSourceLabel: 'Architectural Template',
        objects: objsDef
      }));
    }
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var traced = getAutoTraceFromImage(img);
        // If contractor Property Map was provided separately and aerial had no red markers, inspect property map too
        var finalize = function (unitsOut) {
          var objs = synthesizeObjectsFromPlan(Object.assign({}, base, {
            lotBox: clone(DEFAULT_LOT_BOX),
            buildingPoly: traced.buildingPoly,
            sfrLabelPos: traced.sfrLabelPos,
            equipmentUnits: unitsOut
          }));
          resolve(Object.assign(base, {
            importedImageDataUrl: dataUrl,
            importedImageWidth: img.naturalWidth || img.width || 0,
            importedImageHeight: img.naturalHeight || img.height || 0,
            importedSourceLabel: String(m.sourceLabel || 'Google Earth / Aerial Scan'),
            lotBox: clone(DEFAULT_LOT_BOX),
            objects: objs
          }));
        };
        if (base.propertyMapDataUrl) {
          var pmImg = new Image();
          pmImg.onload = function () {
            var pmTraced = getAutoTraceFromImage(pmImg);
            finalize(pmTraced.equipmentUnits && pmTraced.equipmentUnits.length ? pmTraced.equipmentUnits : traced.equipmentUnits);
          };
          pmImg.onerror = function () { finalize(traced.equipmentUnits); };
          pmImg.src = base.propertyMapDataUrl;
        } else {
          finalize(traced.equipmentUnits);
        }
      };
      img.onerror = function () {
        resolve(Object.assign(base, {
          importedImageDataUrl: dataUrl,
          importedSourceLabel: String(m.sourceLabel || 'Imported Image'),
          objects: synthesizeObjectsFromPlan(base)
        }));
      };
      img.src = dataUrl;
    });
  }

  function drawSitePlanWithGemini(opts) {
    var cfg = opts || {};
    if (cfg.jobId !== undefined) sitePlanState.jobId = String(cfg.jobId || '');
    if (cfg.homeowner !== undefined) sitePlanState.homeowner = String(cfg.homeowner || '');
    if (cfg.address !== undefined) {
      sitePlanState.address = String(cfg.address || '');
      sitePlanState.streetName = extractStreetName(sitePlanState.address);
    }
    if (cfg.scope !== undefined) sitePlanState.scope = String(cfg.scope || '');
    if (cfg.jobType !== undefined) sitePlanState.jobType = String(cfg.jobType || 'changeout');
    if (cfg.buildingType !== undefined) sitePlanState.buildingType = String(cfg.buildingType || 'SFR');
    if (cfg.aerialImageDataUrl) sitePlanState.importedImageDataUrl = cfg.aerialImageDataUrl;
    if (cfg.propertyMapDataUrl) sitePlanState.propertyMapDataUrl = cfg.propertyMapDataUrl;

    pushSpHistory();
    sitePlanState.aiBusy = true;
    sitePlanState.aiEngineLabel = 'Analyzing imagery & generating editable objects...';
    refreshAiStatusBadge();

    var localFallback = function (reasonLabel) {
      return analyzeSiteImageToPlan(sitePlanState.importedImageDataUrl || '', {
        jobId: sitePlanState.jobId,
        homeowner: sitePlanState.homeowner,
        address: sitePlanState.address,
        scope: sitePlanState.scope,
        jobType: sitePlanState.jobType,
        buildingType: sitePlanState.buildingType,
        propertyMapDataUrl: sitePlanState.propertyMapDataUrl,
        coords: sitePlanState.coords,
        ftPerPx: sitePlanState.ftPerPx,
        sourceLabel: sitePlanState.importedSourceLabel
      }).then(function (patch) {
        sitePlanState.objects = patch.objects;
        sitePlanState.streetName = patch.streetName;
        sitePlanState.aiBusy = false;
        sitePlanState.aiEngineLabel = reasonLabel || '✨ Auto-Drawn (Vision Fallback — Ready to Edit)';
        sitePlanState.selectedId = '';
        redrawSpModalCanvas();
        refreshInspectorPanel();
        refreshAiStatusBadge();
        return { ok: true, usedGemini: false, engine: 'local-vision-fallback', objectCount: sitePlanState.objects.length };
      });
    };

    var canCallApi = Boolean(Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled());
    if (!canCallApi) {
      return localFallback('✨ Auto-Drawn (Local Vision — All Objects Editable)');
    }

    var aiPayload = {
      jobId: sitePlanState.jobId,
      homeowner: sitePlanState.homeowner,
      address: sitePlanState.address,
      scope: formatSitePlanScope(sitePlanState.scope, sitePlanState.jobType),
      jobType: sitePlanState.jobType,
      buildingType: sitePlanState.buildingType,
      streetName: sitePlanState.streetName,
      measuredSetbacks: sitePlanState.measuredSetbacks,
      aerialImageDataUrl: (sitePlanState.importedImageDataUrl || '').slice(0, 1200000),
      propertyMapDataUrl: (sitePlanState.propertyMapDataUrl || '').slice(0, 1200000)
    };

    var apiPromise = (Solari.Store && typeof Solari.Store.generateAiSitePlan === 'function')
      ? Solari.Store.generateAiSitePlan(aiPayload)
      : (function () {
          var apiBase = (Solari.Store.getApiBaseUrl && Solari.Store.getApiBaseUrl()) || '';
          var tokenPromise = (Solari.Auth && typeof Solari.Auth.getSessionToken === 'function')
            ? Solari.Auth.getSessionToken().catch(function () { return ''; })
            : Promise.resolve('');
          return tokenPromise.then(function (tok) {
            var headers = { 'Content-Type': 'application/json' };
            if (tok) headers.Authorization = 'Bearer ' + tok;
            return fetch(apiBase + '/api/ai/generate-site-plan', {
              method: 'POST',
              headers: headers,
              body: JSON.stringify(aiPayload)
            }).then(function (res) {
              if (!res.ok) throw new Error('HTTP ' + res.status);
              return res.json();
            });
          });
        })();

    return apiPromise.then(function (data) {
      if (data && data.ok && data.usedGemini && data.plan) {
        var p = data.plan;
        sitePlanState.objects = synthesizeObjectsFromPlan({
          jobId: sitePlanState.jobId,
          homeowner: sitePlanState.homeowner,
          address: sitePlanState.address,
          scope: sitePlanState.scope,
          jobType: sitePlanState.jobType,
          buildingType: p.buildingType || sitePlanState.buildingType,
          streetName: p.streetName || sitePlanState.streetName,
          equipmentLabel: p.equipmentLabel || sitePlanState.equipmentLabel,
          northAngleDeg: isFinite(Number(p.northAngleDeg)) ? Number(p.northAngleDeg) : sitePlanState.northAngleDeg,
          lotBox: p.lotBox || clone(DEFAULT_LOT_BOX),
          buildingPoly: p.buildingPoly,
          equipmentUnits: p.equipmentUnits,
          measuredSetbacks: p.setbacksFt || sitePlanState.measuredSetbacks
        });
        sitePlanState.aiBusy = false;
        sitePlanState.aiEngineLabel = '✨ Drawn with Gemini AI (' + (data.engine || 'gemini-3.5-flash-lite') + ')';
        sitePlanState.selectedId = '';
        redrawSpModalCanvas();
        refreshInspectorPanel();
        refreshAiStatusBadge();
        return { ok: true, usedGemini: true, engine: data.engine || 'gemini-3.5-flash-lite', objectCount: sitePlanState.objects.length };
      }
      return localFallback('✨ Auto-Drawn (' + ((data && data.reason) ? data.reason : 'Vision Fallback — All Objects Editable') + ')');
    }).catch(function () {
      return localFallback('✨ Auto-Drawn (Vision Fallback — All Objects Editable)');
    });
  }

  function refreshAiStatusBadge() {
    var el = document.getElementById('ws-sp-ai-badge');
    if (!el) return;
    el.textContent = sitePlanState.aiEngineLabel || '';
    el.style.display = sitePlanState.aiEngineLabel ? 'inline-flex' : 'none';
  }

  // ---------------------------------------------------------------------------
  // Vector Object Renderer & Geometry Helpers
  // ---------------------------------------------------------------------------
  function wrapTextLines(ctx, text, maxWidth) {
    var words = String(text || '').split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    var lines = [];
    var cur = words[0];
    for (var i = 1; i < words.length; i++) {
      var test = cur + ' ' + words[i];
      if (ctx.measureText(test).width <= maxWidth) cur = test;
      else { lines.push(cur); cur = words[i]; }
    }
    lines.push(cur);
    return lines;
  }

  function drawArrowHead(ctx, x1, y1, x2, y2, headLen) {
    var len = headLen || 9;
    var angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - len * Math.cos(angle - Math.PI / 6), y2 - len * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - len * Math.cos(angle + Math.PI / 6), y2 - len * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  }

  function drawNorthArrowObj(ctx, obj) {
    ctx.save();
    ctx.translate(obj.x, obj.y);
    ctx.rotate((Number(obj.angleDeg) || 0) * Math.PI / 180);
    var sc = Number(obj.scale) || 1;
    ctx.scale(sc, sc);
    ctx.strokeStyle = obj.color || '#000000';
    ctx.fillStyle = obj.color || '#000000';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, 34);
    ctx.lineTo(0, -34);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -40);
    ctx.lineTo(-9, -16);
    ctx.lineTo(0, -21);
    ctx.lineTo(9, -16);
    ctx.closePath();
    ctx.fill();
    for (var i = 0; i < 4; i++) {
      var fy = 12 + i * 6;
      ctx.beginPath();
      ctx.moveTo(0, fy); ctx.lineTo(-8, fy + 6);
      ctx.moveTo(0, fy); ctx.lineTo(8, fy + 6);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.fillStyle = obj.color || '#000000';
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', obj.x - 24, obj.y + 26);
    ctx.restore();
  }

  function getObjBounds(obj) {
    if (!obj) return { x: 0, y: 0, w: 0, h: 0 };
    if (obj.kind === 'header') return { x: obj.x, y: obj.y, w: obj.w || 640, h: 120 };
    if (obj.kind === 'rect') return { x: obj.x, y: obj.y, w: obj.w || 26, h: obj.h || 26 };
    if (obj.kind === 'north') return { x: obj.x - 36, y: obj.y - 44, w: 72, h: 88 };
    if (obj.kind === 'text') {
      var fz = Number(obj.fontSize) || 16;
      var lines = String(obj.text || '').split('\n');
      var estW = Math.min(obj.maxWidth || 240, Math.max(48, Math.max.apply(null, lines.map(function (l) { return l.length * fz * 0.6; }))));
      return { x: obj.x, y: obj.y, w: estW, h: Math.max(fz + 6, lines.length * (fz + 5)) };
    }
    if (obj.kind === 'line') {
      return {
        x: Math.min(obj.x1, obj.x2),
        y: Math.min(obj.y1, obj.y2),
        w: Math.abs(obj.x2 - obj.x1) || 8,
        h: Math.abs(obj.y2 - obj.y1) || 8
      };
    }
    if ((obj.kind === 'polygon' || obj.kind === 'freehand') && Array.isArray(obj.points) && obj.points.length) {
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      obj.points.forEach(function (p) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      });
      return { x: minX, y: minY, w: Math.max(8, maxX - minX), h: Math.max(8, maxY - minY) };
    }
    return { x: 0, y: 0, w: 0, h: 0 };
  }

  function renderSitePlanCanvas(canvas, st, opts) {
    if (!canvas || !st) return;
    var cfg = opts || {};
    var forPdf = Boolean(cfg.forPdf);
    var ctx = canvas.getContext('2d');
    var scale = canvas.width / PAGE_W;

    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    // Optional aerial photo underlay inside lotBox
    var lot = st.lotBox || DEFAULT_LOT_BOX;
    if (st.showUnderlay && st.importedImageDataUrl && (!forPdf || st.includeUnderlayInPdf)) {
      ensureUnderlayImageLoaded(st.importedImageDataUrl, function () {
        if (!forPdf && document.getElementById('ws-sp-canvas')) {
          renderSitePlanCanvas(document.getElementById('ws-sp-canvas'), sitePlanState, { forPdf: false });
        }
      });
      if (cachedUnderlayImg && cachedUnderlayImg.complete && cachedUnderlayImg.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = clamp(Number(st.underlayOpacity) || 0.32, 0.05, 0.9);
        ctx.beginPath();
        ctx.rect(lot.x, lot.y, lot.w, lot.h);
        ctx.clip();
        ctx.drawImage(cachedUnderlayImg, lot.x, lot.y, lot.w, lot.h);
        ctx.restore();
      }
    }

    var objects = Array.isArray(st.objects) ? st.objects : [];
    objects.forEach(function (obj) {
      if (!obj) return;
      ctx.save();
      ctx.globalAlpha = obj.opacity != null ? clamp(Number(obj.opacity), 0.05, 1) : 1;

      if (obj.kind === 'header') {
        ctx.fillStyle = obj.color || '#000000';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.font = (Number(obj.fontSize) || 18) + 'px Arial, Helvetica, sans-serif';
        var jLine = obj.jobId ? ('JOB ID #' + String(obj.jobId).replace(/^#+/, '')) : 'JOB ID #______';
        ctx.fillText(jLine, obj.x, obj.y);
        var ownerAddr = [obj.homeowner ? String(obj.homeowner).toUpperCase() : '', obj.address || ''].filter(Boolean).join(' - ') || 'HOMEOWNER - PROPERTY ADDRESS';
        var cy = obj.y + 38;
        wrapTextLines(ctx, ownerAddr, obj.w || 660).slice(0, 2).forEach(function (ln) {
          ctx.fillText(ln, obj.x, cy);
          cy += 24;
        });
        cy += 14;
        wrapTextLines(ctx, String(obj.scope || 'SCOPE:').toUpperCase(), obj.w || 660).slice(0, 3).forEach(function (ln) {
          ctx.fillText(ln, obj.x, cy);
          cy += 24;
        });
      } else if (obj.kind === 'polygon' && Array.isArray(obj.points) && obj.points.length >= 2) {
        var bnd = getObjBounds(obj);
        if (obj.rotation) {
          ctx.translate(bnd.x + bnd.w / 2, bnd.y + bnd.h / 2);
          ctx.rotate(Number(obj.rotation) * Math.PI / 180);
          ctx.translate(-(bnd.x + bnd.w / 2), -(bnd.y + bnd.h / 2));
        }
        ctx.beginPath();
        ctx.moveTo(obj.points[0].x, obj.points[0].y);
        for (var i = 1; i < obj.points.length; i++) ctx.lineTo(obj.points[i].x, obj.points[i].y);
        ctx.closePath();
        if (obj.fill && obj.fill !== 'transparent' && !(st.showUnderlay && obj.role === 'building' && (!forPdf || st.includeUnderlayInPdf))) {
          ctx.fillStyle = obj.fill;
          ctx.fill();
        }
        ctx.strokeStyle = obj.stroke || '#000000';
        ctx.lineWidth = Number(obj.lineWidth) || 2.2;
        if (obj.dash) ctx.setLineDash([7, 5]);
        ctx.stroke();
      } else if (obj.kind === 'rect') {
        var cxR = obj.x + obj.w / 2, cyR = obj.y + obj.h / 2;
        if (obj.rotation) {
          ctx.translate(cxR, cyR);
          ctx.rotate(Number(obj.rotation) * Math.PI / 180);
          ctx.translate(-cxR, -cyR);
        }
        if (obj.fill && obj.fill !== 'transparent') {
          ctx.fillStyle = obj.fill;
          ctx.fillRect(obj.x, obj.y, obj.w, obj.h);
        }
        ctx.strokeStyle = obj.stroke || '#000000';
        ctx.lineWidth = Number(obj.lineWidth) || 1.5;
        ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);
      } else if (obj.kind === 'line') {
        ctx.strokeStyle = obj.stroke || '#000000';
        ctx.fillStyle = obj.stroke || '#000000';
        ctx.lineWidth = Number(obj.lineWidth) || 1.8;
        if (obj.dash) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(obj.x1, obj.y1);
        ctx.lineTo(obj.x2, obj.y2);
        ctx.stroke();
        ctx.setLineDash([]);
        if (obj.endArrow) drawArrowHead(ctx, obj.x1, obj.y1, obj.x2, obj.y2, 9);
        if (obj.startArrow) drawArrowHead(ctx, obj.x2, obj.y2, obj.x1, obj.y1, 9);
        if (obj.label) {
          var mx = (obj.x1 + obj.x2) / 2 + (Number(obj.labelOffsetX) || 0);
          var my = (obj.y1 + obj.y2) / 2 + (Number(obj.labelOffsetY) || 0);
          ctx.font = '15px Arial, Helvetica, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          var tw = ctx.measureText(obj.label).width;
          ctx.fillStyle = 'rgba(255,255,255,0.88)';
          ctx.fillRect(mx - tw / 2 - 3, my - 9, tw + 6, 18);
          ctx.fillStyle = obj.stroke || '#000000';
          ctx.fillText(obj.label, mx, my);
        }
      } else if (obj.kind === 'north') {
        drawNorthArrowObj(ctx, obj);
      } else if (obj.kind === 'text') {
        var fz = Number(obj.fontSize) || 16;
        if (obj.rotation) {
          var tb = getObjBounds(obj);
          ctx.translate(tb.x + tb.w / 2, tb.y + tb.h / 2);
          ctx.rotate(Number(obj.rotation) * Math.PI / 180);
          ctx.translate(-(tb.x + tb.w / 2), -(tb.y + tb.h / 2));
        }
        ctx.fillStyle = obj.color || '#000000';
        ctx.font = (obj.bold ? 'bold ' : '') + fz + 'px Arial, Helvetica, sans-serif';
        ctx.textAlign = obj.align || 'left';
        ctx.textBaseline = 'top';
        var ax = obj.align === 'center' ? (obj.x + (obj.maxWidth || 160) / 2) : obj.x;
        wrapTextLines(ctx, String(obj.text || ''), obj.maxWidth || 240).forEach(function (ln, li) {
          ctx.fillText(ln, ax, obj.y + li * (fz + 5));
        });
      } else if (obj.kind === 'freehand' && Array.isArray(obj.points) && obj.points.length > 1) {
        ctx.strokeStyle = obj.stroke || '#000000';
        ctx.lineWidth = Number(obj.lineWidth) || 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(obj.points[0].x, obj.points[0].y);
        for (var fp = 1; fp < obj.points.length; fp++) ctx.lineTo(obj.points[fp].x, obj.points[fp].y);
        ctx.stroke();
      }
      ctx.restore();

      // Selection chrome (screen only)
      if (!forPdf && st.selectedId && obj.id === st.selectedId) {
        ctx.save();
        var sb = getObjBounds(obj);
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(sb.x - 4, sb.y - 4, sb.w + 8, sb.h + 8);
        ctx.setLineDash([]);

        if (obj.kind === 'polygon') {
          obj.points.forEach(function (pt, idx) {
            ctx.fillStyle = st.selectedVertexIdx === idx ? '#dc2626' : '#2563eb';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, st.selectedVertexIdx === idx ? 6 : 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          });
        } else if (obj.kind === 'line') {
          [{ x: obj.x1, y: obj.y1 }, { x: obj.x2, y: obj.y2 }].forEach(function (ep) {
            ctx.fillStyle = '#2563eb';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(ep.x, ep.y, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          });
        } else if (obj.kind === 'rect') {
          ctx.fillStyle = '#2563eb';
          ctx.fillRect(obj.x + obj.w - 4, obj.y + obj.h - 4, 9, 9);
        }
        // Rotate handle for rect / text / north / polygon
        if (obj.kind === 'rect' || obj.kind === 'text' || obj.kind === 'north' || obj.kind === 'polygon') {
          var rhx = sb.x + sb.w / 2;
          var rhy = sb.y - 22;
          ctx.strokeStyle = '#2563eb';
          ctx.beginPath(); ctx.moveTo(rhx, sb.y - 4); ctx.lineTo(rhx, rhy); ctx.stroke();
          ctx.fillStyle = '#0ea5e9';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(rhx, rhy, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
    });

    // Apple Pages-style live black coordinate pill when dragging/moving
    if (!forPdf && spDrag && spHoverPt) {
      var xIn = (spHoverPt.x / 100).toFixed(2);
      var yIn = (spHoverPt.y / 100).toFixed(2);
      var pillTxt = 'x: ' + xIn + ' in  y: ' + yIn + ' in';
      ctx.save();
      ctx.font = 'bold 12px ui-monospace, Menlo, monospace';
      var pw = ctx.measureText(pillTxt).width + 16;
      var px = clamp(spHoverPt.x + 14, 12, PAGE_W - pw - 12);
      var py = clamp(spHoverPt.y - 28, 12, PAGE_H - 32);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(px, py, pw, 22, 6) : ctx.rect(px, py, pw, 22);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(pillTxt, px + 8, py + 11);
      ctx.restore();
    }

    ctx.restore();
  }

  function exportSitePlanPdfBytes() {
    var off = document.createElement('canvas');
    off.width = PAGE_W * 2;
    off.height = PAGE_H * 2;
    renderSitePlanCanvas(off, sitePlanState, { forPdf: true });
    var bytes = buildPdfFromCanvases([off], { pageWidthPt: PDF_W, pageHeightPt: PDF_H, quality: 0.94 });
    sitePlanState.lastGeneratedPdfBytes = bytes;
    sitePlanState.lastGeneratedFilename = getExportPdfFilename(sitePlanState.jobId);
    return bytes;
  }

  function pointInPoly(pt, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
      var intersect = ((yi > pt.y) !== (yj > pt.y)) && (pt.x < (xj - xi) * (pt.y - yi) / ((yj - yi) || 0.0001) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function distPtToSeg(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    var t = len2 ? clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1) : 0;
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function hitTestObject(pt, obj) {
    if (!obj) return false;
    var b = getObjBounds(obj);
    if (obj.kind === 'line') return distPtToSeg(pt.x, pt.y, obj.x1, obj.y1, obj.x2, obj.y2) <= 11;
    if (obj.kind === 'polygon' && obj.role === 'propertyLine') {
      for (var i = 0; i < obj.points.length; i++) {
        var p1 = obj.points[i], p2 = obj.points[(i + 1) % obj.points.length];
        if (distPtToSeg(pt.x, pt.y, p1.x, p1.y, p2.x, p2.y) <= 10) return true;
      }
      return false;
    }
    if (obj.kind === 'polygon' && obj.points.length >= 3) {
      return pointInPoly(pt, obj.points);
    }
    if (obj.kind === 'freehand') {
      return pt.x >= b.x - 8 && pt.x <= b.x + b.w + 8 && pt.y >= b.y - 8 && pt.y <= b.y + b.h + 8;
    }
    return pt.x >= b.x - 6 && pt.x <= b.x + b.w + 6 && pt.y >= b.y - 6 && pt.y <= b.y + b.h + 6;
  }

  function getCanvasLogicalCoords(canvas, ev) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: Math.round((ev.clientX - rect.left) * (PAGE_W / Math.max(1, rect.width))),
      y: Math.round((ev.clientY - rect.top) * (PAGE_H / Math.max(1, rect.height)))
    };
  }

  function redrawSpModalCanvas() {
    var canvas = document.getElementById('ws-sp-canvas');
    if (canvas) renderSitePlanCanvas(canvas, sitePlanState, { forPdf: false });
  }

  function renderRulerCanvas() {
    var c = document.getElementById('ws-sp-ruler-canvas');
    if (!c) return;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, c.width, c.height);
    var src = sitePlanState.refTab === 'propmap' ? sitePlanState.propertyMapDataUrl : sitePlanState.importedImageDataUrl;
    if (!src) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sitePlanState.refTab === 'propmap' ? 'No Property Map uploaded yet.' : 'No aerial image loaded yet.', c.width / 2, c.height / 2 - 8);
      ctx.fillText('Use Google Earth ↗ or Auto-Fetch Aerial.', c.width / 2, c.height / 2 + 14);
      return;
    }
    if (cachedRulerSrc !== src) {
      cachedRulerSrc = src;
      cachedRulerImg = new Image();
      cachedRulerImg.onload = renderRulerCanvas;
      cachedRulerImg.src = src;
      return;
    }
    if (cachedRulerImg && cachedRulerImg.complete && cachedRulerImg.naturalWidth > 0) {
      var scale = Math.min(c.width / cachedRulerImg.naturalWidth, c.height / cachedRulerImg.naturalHeight);
      var dw = cachedRulerImg.naturalWidth * scale;
      var dh = cachedRulerImg.naturalHeight * scale;
      ctx.drawImage(cachedRulerImg, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
    }
    // Draw yellow ruler measurement line if active
    if (sitePlanState.rulerP1 && sitePlanState.rulerP2) {
      var p1 = sitePlanState.rulerP1, p2 = sitePlanState.rulerP2;
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.fillStyle = '#facc15';
      ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      [p1, p2].forEach(function (pt) {
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2); ctx.fill();
      });
      var distFt = measureAerialDistanceFt(p1, p2, sitePlanState.ftPerPx);
      sitePlanState.rulerDistFt = distFt;
      var mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fillRect(mx - 28, my - 12, 56, 20);
      ctx.fillStyle = '#facc15';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(distFt + ' ft', mx, my - 2);
      ctx.restore();
    } else if (sitePlanState.rulerP1) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(sitePlanState.rulerP1.x, sitePlanState.rulerP1.y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  function buildRefDrawerHtml() {
    var st = sitePlanState;
    var tab = st.refTab || 'aerial';
    var geUrl = getGoogleEarthUrl(st.address);
    var svUrl = getGoogleStreetViewUrl(st.address, st.coords);
    var body = '';
    if (tab === 'aerial') {
      body = '<div style="display:flex; flex-direction:column; gap:7px;">' +
        '<div style="display:flex; gap:5px; flex-wrap:wrap;">' +
          '<a href="' + esc(geUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs" style="flex:1; text-align:center;">🌍 Open Google Earth ↗</a>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-ruler-toggle">' + (st.rulerActive ? '📏 Ruler: ON' : '📏 Ruler') + '</button>' +
        '</div>' +
        '<canvas id="ws-sp-ruler-canvas" width="256" height="256" style="width:100%; height:auto; border-radius:8px; border:1px solid var(--border); cursor:' + (st.rulerActive ? 'crosshair' : 'default') + ';"></canvas>' +
        '<div class="sp-ruler-bar">' +
          '<span style="font-size:11px;">Scale (ft/px):</span>' +
          '<input id="ws-sp-ft-per-px" class="input tabular" type="number" step="0.01" style="width:68px; padding:3px 6px; font-size:11px;" value="' + esc((Number(st.ftPerPx) || 0.35).toFixed(2)) + '" />' +
          '<strong id="ws-sp-ruler-readout" class="tabular" style="margin-left:auto; font-size:12px;">' + (st.rulerDistFt || 0) + ' ft</strong>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:4px;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-sp-apply-sb="rear">Apply Rear</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-sp-apply-sb="front">Apply Front</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-sp-apply-sb="left">Apply Left</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-sp-apply-sb="right">Apply Right</button>' +
        '</div>' +
      '</div>';
    } else if (tab === 'street') {
      body = '<div style="display:flex; flex-direction:column; gap:8px;">' +
        '<div class="muted" style="font-size:11.5px;">Verify building type via Google Street View (e.g. Single Family Residence vs. apartment/commercial):</div>' +
        '<a href="' + esc(svUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs" style="text-align:center;">🚗 Open Google Street View ↗</a>' +
        '<a href="' + esc(geUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs" style="text-align:center;">🌍 Open Google Earth ↗</a>' +
        '<div style="font-size:11px; font-weight:700; color:var(--text-muted); margin-top:4px;">Set Building Designation on Plan:</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:5px;">' +
          ['SFR', 'APARTMENT', 'DUPLEX', 'COMMERCIAL'].map(function (bt) {
            return '<button type="button" class="btn btn-xs ' + (String(st.buildingType).toUpperCase() === bt ? 'btn-primary' : 'btn-secondary') + '" data-sp-set-bldg="' + bt + '">' + bt + '</button>';
          }).join('') +
        '</div>' +
      '</div>';
    } else {
      body = '<div style="display:flex; flex-direction:column; gap:7px;">' +
        '<div class="muted" style="font-size:11.5px;">Contractor-provided Property Map (exterior equipment locations):</div>' +
        '<canvas id="ws-sp-ruler-canvas" width="256" height="256" style="width:100%; height:auto; border-radius:8px; border:1px solid var(--border);"></canvas>' +
        '<label class="btn btn-secondary btn-xs" style="cursor:pointer; text-align:center;">📁 Upload / Replace Property Map<input id="ws-sp-propmap-in" type="file" accept="image/*" style="display:none;" /></label>' +
      '</div>';
    }
    return '<div class="sp-ref-drawer" id="ws-sp-ref-drawer">' +
      '<div class="sp-inspector-tabs">' +
        '<button type="button" class="' + (tab === 'aerial' ? 'active' : '') + '" data-sp-ref-tab="aerial">🛰️ Aerial</button>' +
        '<button type="button" class="' + (tab === 'street' ? 'active' : '') + '" data-sp-ref-tab="street">🚗 Street</button>' +
        '<button type="button" class="' + (tab === 'propmap' ? 'active' : '') + '" data-sp-ref-tab="propmap">🗺️ Prop Map</button>' +
      '</div>' +
      body +
    '</div>';
  }

  function buildInspectorHtml() {
    var st = sitePlanState;
    var tab = st.inspectorTab || 'job';
    var sel = getSelectedObject();
    var body = '';

    if (tab === 'job') {
      body = '<div class="sp-prop-group">' +
        '<label class="form-label">Job ID</label><input id="ws-sp-job" class="input tabular" type="text" value="' + esc(st.jobId) + '" placeholder="2280961" />' +
        '<label class="form-label">Homeowner Name</label><input id="ws-sp-owner" class="input" type="text" value="' + esc(st.homeowner) + '" placeholder="STEVEN CHEN" />' +
        '<label class="form-label">Property Address</label><input id="ws-sp-address" class="input" type="text" value="' + esc(st.address) + '" placeholder="1045 23rd Street, Santa Monica, CA, 90403" />' +
        '<label class="form-label">Job Type</label>' +
        '<select id="ws-sp-job-type" class="select">' +
          '<option value="changeout"' + (st.jobType !== 'new' ? ' selected' : '') + '>Change-Out (auto "like for like")</option>' +
          '<option value="new"' + (st.jobType === 'new' ? ' selected' : '') + '>New Installation</option>' +
        '</select>' +
        '<label class="form-label">Scope of Work</label><textarea id="ws-sp-scope" class="input" rows="3">' + esc(st.scope) + '</textarea>' +
        '<label class="form-label">Building Type</label>' +
        '<select id="ws-sp-bldg-type" class="select">' +
          ['SFR', 'APARTMENT', 'DUPLEX', 'COMMERCIAL'].map(function (b) {
            return '<option value="' + b + '"' + (String(st.buildingType).toUpperCase() === b ? ' selected' : '') + '>' + b + '</option>';
          }).join('') +
        '</select>' +
        '<label class="form-label">Street Name</label><input id="ws-sp-street" class="input" type="text" value="' + esc(st.streetName) + '" />' +
      '</div>' +
      (st.importedImageDataUrl
        ? '<div class="sp-prop-group">' +
            '<div class="sp-prop-title">Aerial Photo Underlay</div>' +
            '<label style="display:flex; align-items:center; gap:6px; font-size:12px; cursor:pointer;"><input id="ws-sp-show-underlay" type="checkbox"' + (st.showUnderlay ? ' checked' : '') + ' /><span>Show underlay while tracing</span></label>' +
            '<input id="ws-sp-underlay-op" type="range" min="10" max="85" value="' + Math.round((st.underlayOpacity || 0.32) * 100) + '" style="width:100%;" />' +
            '<label style="display:flex; align-items:center; gap:6px; font-size:12px; cursor:pointer;"><input id="ws-sp-pdf-underlay" type="checkbox"' + (st.includeUnderlayInPdf ? ' checked' : '') + ' /><span>Include photo in PDF</span></label>' +
          '</div>'
        : '');
    } else if (tab === 'style') {
      if (!sel) {
        body = '<div class="muted" style="font-size:12px; padding:12px; text-align:center;">Select any object on the canvas (line, building, equipment box, arrow, North arrow, or text) to edit its style.</div>';
      } else {
        var col = sel.stroke || sel.color || sel.fill || '#000000';
        body = '<div class="sp-prop-group">' +
          '<div class="sp-prop-title">Selected: ' + esc(sel.kind.toUpperCase() + (sel.role ? (' · ' + sel.role) : '')) + '</div>' +
          ((sel.kind === 'text' || sel.kind === 'line') ? '<label class="form-label">' + (sel.kind === 'line' ? 'Distance / Arrow Label' : 'Text Content') + '</label><textarea id="ws-sp-sel-text" class="input" rows="2">' + esc(sel.kind === 'line' ? (sel.label || '') : (sel.text || '')) + '</textarea>' : '') +
          '<div class="grid-2" style="gap:6px;">' +
            '<div><label class="form-label">Stroke / Text</label><input id="ws-sp-sel-stroke" type="color" class="input" style="height:30px; padding:2px;" value="' + esc(/^#[0-9a-f]{6}$/i.test(sel.stroke || sel.color || '') ? (sel.stroke || sel.color) : '#000000') + '" /></div>' +
            ((sel.kind === 'rect' || sel.kind === 'polygon') ? '<div><label class="form-label">Fill</label><input id="ws-sp-sel-fill" type="color" class="input" style="height:30px; padding:2px;" value="' + esc(/^#[0-9a-f]{6}$/i.test(sel.fill || '') ? sel.fill : '#ffffff') + '" /></div>' : '<div></div>') +
          '</div>' +
          ((sel.kind === 'line' || sel.kind === 'polygon' || sel.kind === 'rect' || sel.kind === 'freehand') ? '<label class="form-label">Line Weight (' + (sel.lineWidth || 2) + ' pt)</label><input id="ws-sp-sel-lw" type="range" min="1" max="8" step="0.5" value="' + (sel.lineWidth || 2) + '" />' : '') +
          (sel.kind === 'line' ? '<label style="display:flex; gap:6px; align-items:center; font-size:12px;"><input id="ws-sp-sel-dash" type="checkbox"' + (sel.dash ? ' checked' : '') + ' /><span>Dashed Line</span></label>' +
            '<div style="display:flex; gap:8px; font-size:12px;"><label><input id="ws-sp-sel-sarr" type="checkbox"' + (sel.startArrow ? ' checked' : '') + ' /> Start Arrow</label><label><input id="ws-sp-sel-earr" type="checkbox"' + (sel.endArrow ? ' checked' : '') + ' /> End Arrow</label></div>' : '') +
          (sel.kind === 'text' ? '<div class="grid-2" style="gap:6px;"><div><label class="form-label">Font Size</label><input id="ws-sp-sel-fz" class="input tabular" type="number" min="9" max="48" value="' + (sel.fontSize || 16) + '" /></div><label style="display:flex; align-items:flex-end; gap:5px; font-size:12px; padding-bottom:6px;"><input id="ws-sp-sel-bold" type="checkbox"' + (sel.bold ? ' checked' : '') + ' /> Bold</label></div>' : '') +
          '<label class="form-label">Opacity (' + Math.round((sel.opacity != null ? sel.opacity : 1) * 100) + '%)</label>' +
          '<input id="ws-sp-sel-op" type="range" min="10" max="100" value="' + Math.round((sel.opacity != null ? sel.opacity : 1) * 100) + '" />' +
        '</div>';
      }
    } else {
      if (!sel) {
        body = '<div class="muted" style="font-size:12px; padding:12px; text-align:center;">Select an object to arrange position, size, rotation, or layer order.</div>';
      } else {
        var b = getObjBounds(sel);
        var rotVal = sel.kind === 'north' ? (sel.angleDeg || 0) : (sel.rotation || 0);
        body = '<div class="sp-prop-group">' +
          '<div class="sp-prop-title">Position &amp; Size (inches)</div>' +
          '<div class="grid-2" style="gap:6px;">' +
            '<div><label class="form-label">X (in)</label><input id="ws-sp-arr-x" class="input tabular" type="number" step="0.1" value="' + (b.x / 100).toFixed(2) + '" /></div>' +
            '<div><label class="form-label">Y (in)</label><input id="ws-sp-arr-y" class="input tabular" type="number" step="0.1" value="' + (b.y / 100).toFixed(2) + '" /></div>' +
          '</div>' +
          (sel.kind === 'rect' ? '<div class="grid-2" style="gap:6px;"><div><label class="form-label">Width (in)</label><input id="ws-sp-arr-w" class="input tabular" type="number" step="0.05" value="' + (sel.w / 100).toFixed(2) + '" /></div><div><label class="form-label">Height (in)</label><input id="ws-sp-arr-h" class="input tabular" type="number" step="0.05" value="' + (sel.h / 100).toFixed(2) + '" /></div></div>' : '') +
          '<label class="form-label">Rotation (<span id="ws-sp-arr-rot-lbl">' + Math.round(rotVal) + '</span>°)</label>' +
          '<input id="ws-sp-arr-rot" type="range" min="-180" max="180" value="' + Math.round(rotVal) + '" />' +
          '<div class="grid-2" style="gap:5px; margin-top:4px;">' +
            '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-bring-front">Bring Front</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-send-back">Send Back</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-dup-sel">⧉ Duplicate</button>' +
            '<button type="button" class="btn btn-secondary btn-xs danger-text" id="ws-sp-del-sel">🗑 Delete</button>' +
          '</div>' +
        '</div>';
      }
    }

    return '<div class="sp-props-panel" id="ws-sp-inspector">' +
      '<div class="sp-inspector-tabs">' +
        '<button type="button" class="' + (tab === 'job' ? 'active' : '') + '" data-sp-insp-tab="job">Job Info</button>' +
        '<button type="button" class="' + (tab === 'style' ? 'active' : '') + '" data-sp-insp-tab="style">Style</button>' +
        '<button type="button" class="' + (tab === 'arrange' ? 'active' : '') + '" data-sp-insp-tab="arrange">Arrange</button>' +
      '</div>' +
      body +
    '</div>';
  }

  function refreshInspectorPanel() {
    var old = document.getElementById('ws-sp-inspector');
    if (!old || !old.parentNode) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = buildInspectorHtml();
    old.parentNode.replaceChild(tmp.firstChild, old);
    wireInspectorEvents();
  }

  function refreshRefDrawer() {
    var old = document.getElementById('ws-sp-ref-drawer');
    if (!old || !old.parentNode) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = buildRefDrawerHtml();
    old.parentNode.replaceChild(tmp.firstChild, old);
    wireRefDrawerEvents();
    renderRulerCanvas();
  }

  function buildPreExportCheckHtml() {
    var st = sitePlanState;
    var fname = getExportPdfFilename(st.jobId);
    var scopeFmt = formatSitePlanScope(st.scope, st.jobType);
    var hasLfl = /like\s+for\s+like/i.test(scopeFmt);
    return '<div class="sp-preexport-box" id="ws-sp-preexport-box">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
        '<strong>Pre-Export Job Order Check → <code>' + esc(fname) + '</code></strong>' +
        '<button type="button" class="btn-ghost btn-xs" id="ws-sp-preexport-cancel">Cancel</button>' +
      '</div>' +
      '<div style="display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:4px 12px; font-size:11.5px; margin-top:6px;">' +
        '<div>' + (st.jobId ? '✅' : '⚠️') + ' <strong>Job ID:</strong> ' + esc(st.jobId || 'Missing') + '</div>' +
        '<div>' + (st.homeowner ? '✅' : '⚠️') + ' <strong>Homeowner:</strong> ' + esc(st.homeowner || 'Missing') + '</div>' +
        '<div>' + (st.address ? '✅' : '⚠️') + ' <strong>Address:</strong> ' + esc(st.address || 'Missing') + '</div>' +
        '<div>' + (st.jobType === 'new' || hasLfl ? '✅' : '⚠️') + ' <strong>Scope:</strong> ' + esc(scopeFmt) + '</div>' +
      '</div>' +
      '<div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">' +
        '<button type="button" class="btn btn-primary btn-xs" id="ws-sp-confirm-export-pdf">✓ Confirm &amp; Download "' + esc(fname) + '"</button>' +
      '</div>' +
    '</div>';
  }

  function buildSitePlanModalHtml() {
    var st = sitePlanState;
    var tools = [
      ['select', '↖ Select'],
      ['lot', '⬜ Lot/Poly'],
      ['building', '🏠 Building'],
      ['equipment', '⬛ Equip'],
      ['setback', '➡ Arrow'],
      ['line', '➖ Line'],
      ['north', '🧭 North'],
      ['text', 'T Text'],
      ['freehand', '✏ Draw']
    ];
    var presets = [
      ['front-pl', '+ Front PL'],
      ['rear-pl', '+ Rear PL'],
      ['side-pl', '+ Side PL'],
      ['sfr', '+ SFR'],
      ['apt', '+ Apartment'],
      ['comm', '+ Commercial'],
      ['street', '+ Street'],
      ['eq-lbl', '+ Callout'],
      ['dist', '+ Dist (ft)']
    ];
    return '<div id="ws-siteplan-modal-root" class="sp-modal-shell">' +
      '<div class="sp-toolbar">' +
        '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="btn btn-primary btn-xs" id="ws-sp-gemini-draw">✨ Draw Site Plan with Gemini</button>' +
          '<button type="button" class="btn btn-secondary btn-xs danger-text" id="ws-sp-clear-all">🧹 Clear All</button>' +
          '<span id="ws-sp-ai-badge" class="status-pill status-in" style="font-size:10.5px; display:' + (st.aiEngineLabel ? 'inline-flex' : 'none') + ';">' + esc(st.aiEngineLabel || '') + '</span>' +
        '</div>' +
        '<div style="display:flex; gap:4px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-copy">📋 Copy</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-paste">📌 Paste</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-undo">↩ Undo</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-redo">↪ Redo</button>' +
          '<button type="button" class="btn btn-secondary btn-xs danger-text" id="ws-sp-del">🗑 Delete</button>' +
        '</div>' +
      '</div>' +
      '<div class="sp-toolbar sp-preset-strip">' +
        '<div style="display:flex; gap:4px; flex-wrap:wrap; align-items:center;">' +
          tools.map(function (t) {
            return '<button type="button" class="btn btn-xs ' + (st.tool === t[0] ? 'btn-primary' : 'btn-secondary') + '" data-sp-tool="' + t[0] + '">' + esc(t[1]) + '</button>';
          }).join('') +
        '</div>' +
        '<div style="display:flex; gap:4px; flex-wrap:wrap; align-items:center;">' +
          presets.map(function (p) {
            return '<button type="button" class="btn btn-ghost btn-xs" style="border:1px solid var(--border); font-size:10.5px;" data-sp-add-preset="' + p[0] + '">' + esc(p[1]) + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="sp-editor-grid-3">' +
        buildRefDrawerHtml() +
        '<div class="sp-canvas-stage">' +
          '<canvas id="ws-sp-canvas" width="850" height="1100" class="sp-canvas"></canvas>' +
          '<div class="muted" style="font-size:11px; margin-top:6px;">Drag any object to move · Drag blue dots to resize/reshape · Double-click text/distance to edit · Ctrl+C/V/Z/Delete supported.</div>' +
        '</div>' +
        buildInspectorHtml() +
      '</div>' +
      '<div id="ws-sp-preexport-host">' + (st.preExportOpen ? buildPreExportCheckHtml() : '') + '</div>' +
      '<div class="sp-footer-bar">' +
        '<span class="muted" style="font-size:11.5px;">File: <strong id="ws-sp-fname-lbl">' + esc(getExportPdfFilename(st.jobId)) + '</strong> · Objects: <strong id="ws-sp-obj-count">' + st.objects.length + '</strong></span>' +
        '<div style="display:flex; gap:7px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-save-png">🖼 PNG</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-open-pdf-editor">📄 Open in PDF Editor</button>' +
          '<button type="button" class="btn btn-primary btn-xs" id="ws-sp-save-pdf">💾 Export PDF</button>' +
          '<button type="button" class="btn btn-emerald btn-xs" id="ws-sp-attach-close">✓ Done &amp; Attach to Job</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function updateFooterMeta() {
    var fl = document.getElementById('ws-sp-fname-lbl');
    var cl = document.getElementById('ws-sp-obj-count');
    if (fl) fl.textContent = getExportPdfFilename(sitePlanState.jobId);
    if (cl) cl.textContent = String((sitePlanState.objects || []).length);
  }

  function notifySitePlanAttached() {
    if (Solari.Views && Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) {
      Solari.Views.Workspace.setPaDraftState({
        sitePlanReady: true,
        sitePlanFileName: sitePlanState.lastGeneratedFilename || getExportPdfFilename(sitePlanState.jobId)
      });
    }
    if (spModalOpts && typeof spModalOpts.onAttached === 'function') {
      spModalOpts.onAttached({
        fileName: sitePlanState.lastGeneratedFilename,
        bytes: sitePlanState.lastGeneratedPdfBytes
      });
    }
  }

  function wireRefDrawerEvents() {
    var dr = document.getElementById('ws-sp-ref-drawer');
    if (!dr) return;
    dr.querySelectorAll('[data-sp-ref-tab]').forEach(function (b) {
      b.addEventListener('click', function () {
        sitePlanState.refTab = b.getAttribute('data-sp-ref-tab') || 'aerial';
        refreshRefDrawer();
      });
    });
    dr.querySelectorAll('[data-sp-set-bldg]').forEach(function (b) {
      b.addEventListener('click', function () {
        updateBuildingLabelOnCanvas(b.getAttribute('data-sp-set-bldg'));
        refreshRefDrawer();
      });
    });
    dr.querySelectorAll('[data-sp-apply-sb]').forEach(function (b) {
      b.addEventListener('click', function () {
        var side = b.getAttribute('data-sp-apply-sb');
        var val = sitePlanState.rulerDistFt || 0;
        if (!val) return Solari.UI.showToast('Measure a distance on the Aerial image first (click Ruler, then click 2 points).');
        applyMeasuredSetbackToSide(side, val);
        Solari.UI.showToast('Applied ' + val + ' FT to ' + side.toUpperCase() + ' setback arrow.');
      });
    });
    var rTog = document.getElementById('ws-sp-ruler-toggle');
    if (rTog) rTog.addEventListener('click', function () {
      sitePlanState.rulerActive = !sitePlanState.rulerActive;
      if (sitePlanState.rulerActive) {
        sitePlanState.rulerP1 = null;
        sitePlanState.rulerP2 = null;
        sitePlanState.rulerDistFt = 0;
      }
      refreshRefDrawer();
    });
    var fpIn = document.getElementById('ws-sp-ft-per-px');
    if (fpIn) fpIn.addEventListener('input', function () {
      sitePlanState.ftPerPx = Math.max(0.01, Number(fpIn.value) || 0.35);
      renderRulerCanvas();
      var rd = document.getElementById('ws-sp-ruler-readout');
      if (rd) rd.textContent = (sitePlanState.rulerDistFt || 0) + ' ft';
    });
    var rc = document.getElementById('ws-sp-ruler-canvas');
    if (rc) rc.addEventListener('click', function (ev) {
      if (!sitePlanState.rulerActive || sitePlanState.refTab !== 'aerial') return;
      var r = rc.getBoundingClientRect();
      var pt = {
        x: (ev.clientX - r.left) * (rc.width / Math.max(1, r.width)),
        y: (ev.clientY - r.top) * (rc.height / Math.max(1, r.height))
      };
      if (!sitePlanState.rulerP1 || sitePlanState.rulerP2) {
        sitePlanState.rulerP1 = pt;
        sitePlanState.rulerP2 = null;
        sitePlanState.rulerDistFt = 0;
      } else {
        sitePlanState.rulerP2 = pt;
        sitePlanState.rulerDistFt = measureAerialDistanceFt(sitePlanState.rulerP1, pt, sitePlanState.ftPerPx);
      }
      renderRulerCanvas();
      var rd = document.getElementById('ws-sp-ruler-readout');
      if (rd) rd.textContent = (sitePlanState.rulerDistFt || 0) + ' ft';
    });
    var pmIn = document.getElementById('ws-sp-propmap-in');
    if (pmIn) pmIn.addEventListener('change', function () {
      var f = pmIn.files && pmIn.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function (ev) {
        sitePlanState.propertyMapDataUrl = String(ev.target.result || '');
        sitePlanState.propertyMapLabel = f.name || 'Property Map';
        cachedRulerSrc = '';
        renderRulerCanvas();
        Solari.UI.showToast('Loaded Property Map (' + f.name + ').');
      };
      reader.readAsDataURL(f);
    });
  }

  function wireInspectorEvents() {
    var insp = document.getElementById('ws-sp-inspector');
    if (!insp) return;
    insp.querySelectorAll('[data-sp-insp-tab]').forEach(function (b) {
      b.addEventListener('click', function () {
        sitePlanState.inspectorTab = b.getAttribute('data-sp-insp-tab') || 'job';
        refreshInspectorPanel();
      });
    });

    function bindJob(id, key) {
      var el = document.getElementById(id);
      if (!el) return;
      var evt = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, function () {
        sitePlanState[key] = el.value;
        if (key === 'address') {
          sitePlanState.streetName = extractStreetName(el.value);
          var sl = (sitePlanState.objects || []).find(function (o) { return o && o.role === 'streetLabel'; });
          if (sl) sl.text = sitePlanState.streetName;
          var stInput = document.getElementById('ws-sp-street');
          if (stInput) stInput.value = sitePlanState.streetName;
        }
        if (key === 'streetName') {
          var sl2 = (sitePlanState.objects || []).find(function (o) { return o && o.role === 'streetLabel'; });
          if (sl2) sl2.text = el.value.toUpperCase();
        }
        if (key === 'buildingType') updateBuildingLabelOnCanvas(el.value);
        syncHeaderObjectFromState();
        updateFooterMeta();
        redrawSpModalCanvas();
      });
    }
    bindJob('ws-sp-job', 'jobId');
    bindJob('ws-sp-owner', 'homeowner');
    bindJob('ws-sp-address', 'address');
    bindJob('ws-sp-job-type', 'jobType');
    bindJob('ws-sp-scope', 'scope');
    bindJob('ws-sp-bldg-type', 'buildingType');
    bindJob('ws-sp-street', 'streetName');

    var ulChk = document.getElementById('ws-sp-show-underlay');
    if (ulChk) ulChk.addEventListener('change', function () { sitePlanState.showUnderlay = Boolean(ulChk.checked); redrawSpModalCanvas(); });
    var ulOp = document.getElementById('ws-sp-underlay-op');
    if (ulOp) ulOp.addEventListener('input', function () { sitePlanState.underlayOpacity = clamp(Number(ulOp.value) / 100, 0.05, 0.9); redrawSpModalCanvas(); });
    var pdfUl = document.getElementById('ws-sp-pdf-underlay');
    if (pdfUl) pdfUl.addEventListener('change', function () { sitePlanState.includeUnderlayInPdf = Boolean(pdfUl.checked); });

    // Style tab bindings
    var sel = getSelectedObject();
    if (!sel) return;
    var tEl = document.getElementById('ws-sp-sel-text');
    if (tEl) tEl.addEventListener('input', function () {
      if (sel.kind === 'line') sel.label = tEl.value;
      else sel.text = tEl.value;
      redrawSpModalCanvas();
    });
    var stCol = document.getElementById('ws-sp-sel-stroke');
    if (stCol) stCol.addEventListener('input', function () {
      if (sel.kind === 'text' || sel.kind === 'north' || sel.kind === 'header') sel.color = stCol.value;
      else sel.stroke = stCol.value;
      redrawSpModalCanvas();
    });
    var fCol = document.getElementById('ws-sp-sel-fill');
    if (fCol) fCol.addEventListener('input', function () { sel.fill = fCol.value; redrawSpModalCanvas(); });
    var lwEl = document.getElementById('ws-sp-sel-lw');
    if (lwEl) lwEl.addEventListener('input', function () { sel.lineWidth = Number(lwEl.value) || 2; redrawSpModalCanvas(); });
    var dEl = document.getElementById('ws-sp-sel-dash');
    if (dEl) dEl.addEventListener('change', function () { sel.dash = Boolean(dEl.checked); redrawSpModalCanvas(); });
    var saEl = document.getElementById('ws-sp-sel-sarr');
    if (saEl) saEl.addEventListener('change', function () { sel.startArrow = Boolean(saEl.checked); redrawSpModalCanvas(); });
    var eaEl = document.getElementById('ws-sp-sel-earr');
    if (eaEl) eaEl.addEventListener('change', function () { sel.endArrow = Boolean(eaEl.checked); redrawSpModalCanvas(); });
    var fzEl = document.getElementById('ws-sp-sel-fz');
    if (fzEl) fzEl.addEventListener('input', function () { sel.fontSize = clamp(Number(fzEl.value) || 16, 9, 48); redrawSpModalCanvas(); });
    var bldEl = document.getElementById('ws-sp-sel-bold');
    if (bldEl) bldEl.addEventListener('change', function () { sel.bold = Boolean(bldEl.checked); redrawSpModalCanvas(); });
    var opEl = document.getElementById('ws-sp-sel-op');
    if (opEl) opEl.addEventListener('input', function () { sel.opacity = clamp(Number(opEl.value) / 100, 0.1, 1); redrawSpModalCanvas(); });

    // Arrange tab bindings
    var ax = document.getElementById('ws-sp-arr-x');
    if (ax) ax.addEventListener('input', function () {
      var targetX = Number(ax.value) * 100;
      var dx = targetX - getObjBounds(sel).x;
      shiftObject(sel, dx, 0);
      redrawSpModalCanvas();
    });
    var ay = document.getElementById('ws-sp-arr-y');
    if (ay) ay.addEventListener('input', function () {
      var targetY = Number(ay.value) * 100;
      var dy = targetY - getObjBounds(sel).y;
      shiftObject(sel, 0, dy);
      redrawSpModalCanvas();
    });
    var aw = document.getElementById('ws-sp-arr-w');
    if (aw) aw.addEventListener('input', function () { sel.w = Math.max(8, Number(aw.value) * 100); redrawSpModalCanvas(); });
    var ah = document.getElementById('ws-sp-arr-h');
    if (ah) ah.addEventListener('input', function () { sel.h = Math.max(8, Number(ah.value) * 100); redrawSpModalCanvas(); });
    var arot = document.getElementById('ws-sp-arr-rot');
    if (arot) arot.addEventListener('input', function () {
      var deg = Number(arot.value) || 0;
      if (sel.kind === 'north') sel.angleDeg = deg;
      else sel.rotation = deg;
      var rl = document.getElementById('ws-sp-arr-rot-lbl');
      if (rl) rl.textContent = String(Math.round(deg));
      redrawSpModalCanvas();
    });
    var bf = document.getElementById('ws-sp-bring-front');
    if (bf) bf.addEventListener('click', function () {
      sitePlanState.objects = sitePlanState.objects.filter(function (o) { return o.id !== sel.id; });
      sitePlanState.objects.push(sel);
      redrawSpModalCanvas();
    });
    var sbk = document.getElementById('ws-sp-send-back');
    if (sbk) sbk.addEventListener('click', function () {
      sitePlanState.objects = sitePlanState.objects.filter(function (o) { return o.id !== sel.id; });
      sitePlanState.objects.unshift(sel);
      redrawSpModalCanvas();
    });
    var dup = document.getElementById('ws-sp-dup-sel');
    if (dup) dup.addEventListener('click', function () { copySelectedSitePlanObject(); pasteSitePlanObject(); updateFooterMeta(); });
    var del = document.getElementById('ws-sp-del-sel');
    if (del) del.addEventListener('click', function () {
      pushSpHistory();
      sitePlanState.objects = sitePlanState.objects.filter(function (o) { return o.id !== sel.id; });
      sitePlanState.selectedId = '';
      updateFooterMeta();
      redrawSpModalCanvas();
      refreshInspectorPanel();
    });
  }

  function shiftObject(obj, dx, dy) {
    if (!obj) return;
    if (obj.kind === 'polygon' || obj.kind === 'freehand') {
      obj.points.forEach(function (p) { p.x += dx; p.y += dy; });
    } else if (obj.kind === 'line') {
      obj.x1 += dx; obj.y1 += dy; obj.x2 += dx; obj.y2 += dy;
    } else {
      obj.x = (Number(obj.x) || 0) + dx;
      obj.y = (Number(obj.y) || 0) + dy;
    }
  }

  function wireSitePlanModalEvents() {
    var root = document.getElementById('ws-siteplan-modal-root');
    var canvas = document.getElementById('ws-sp-canvas');
    if (!root || !canvas) return;

    wireRefDrawerEvents();
    wireInspectorEvents();
    renderRulerCanvas();

    root.querySelectorAll('[data-sp-tool]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        sitePlanState.tool = btn.getAttribute('data-sp-tool') || 'select';
        root.querySelectorAll('[data-sp-tool]').forEach(function (b) {
          b.className = 'btn btn-xs ' + (b.getAttribute('data-sp-tool') === sitePlanState.tool ? 'btn-primary' : 'btn-secondary');
        });
      });
    });

    root.querySelectorAll('[data-sp-add-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-sp-add-preset');
        var map = {
          'front-pl': { kind: 'text', role: 'plLabel', x: 220, y: 890, text: 'FRONT PL', fontSize: 16, bold: false, color: '#000000', maxWidth: 160 },
          'rear-pl': { kind: 'text', role: 'plLabel', x: 220, y: 268, text: 'REAR PL', fontSize: 16, bold: false, color: '#000000', maxWidth: 160 },
          'side-pl': { kind: 'text', role: 'plLabel', x: 556, y: 830, text: 'SIDE PL', fontSize: 15, bold: false, color: '#000000', maxWidth: 120 },
          'sfr': { kind: 'text', role: 'buildingLabel', x: 350, y: 470, text: 'SFR', fontSize: 17, bold: true, color: '#000000', maxWidth: 160 },
          'apt': { kind: 'text', role: 'buildingLabel', x: 330, y: 470, text: 'APARTMENT', fontSize: 17, bold: true, color: '#000000', maxWidth: 180 },
          'comm': { kind: 'text', role: 'buildingLabel', x: 325, y: 470, text: 'COMMERCIAL', fontSize: 17, bold: true, color: '#000000', maxWidth: 180 },
          'eq-lbl': { kind: 'text', role: 'callout', x: 610, y: 555, text: '(2) HEAT PUMP PACKAGE UNITS', fontSize: 16, bold: false, color: '#000000', maxWidth: 195 },
          'dist': { kind: 'line', role: 'setback', x1: 420, y1: 540, x2: 530, y2: 540, stroke: '#000000', lineWidth: 1.5, endArrow: true, label: '10 FT', labelOffsetX: 0, labelOffsetY: -14 }
        };
        if (key === 'street') {
          addSitePlanObject({ kind: 'line', role: 'street', x1: 230, y1: 925, x2: 540, y2: 925, stroke: '#000000', lineWidth: 2.6 });
          addSitePlanObject({ kind: 'line', role: 'street', x1: 230, y1: 959, x2: 540, y2: 959, stroke: '#000000', lineWidth: 2.6 });
          addSitePlanObject({ kind: 'text', role: 'streetLabel', x: 305, y: 934, text: sitePlanState.streetName || 'STREET NAME', fontSize: 16, color: '#000000', align: 'center', maxWidth: 160 });
        } else if (map[key]) {
          addSitePlanObject(map[key]);
        }
        updateFooterMeta();
      });
    });

    var gBtn = document.getElementById('ws-sp-gemini-draw');
    if (gBtn) gBtn.addEventListener('click', function () {
      drawSitePlanWithGemini().then(function () {
        updateFooterMeta();
        Solari.UI.showToast(sitePlanState.aiEngineLabel || 'Generated editable site plan!');
      });
    });
    var clrBtn = document.getElementById('ws-sp-clear-all');
    if (clrBtn) clrBtn.addEventListener('click', function () {
      if (clearAllSitePlanObjects()) {
        updateFooterMeta();
        Solari.UI.showToast('Cleared canvas. Click Undo to restore.');
      }
    });
    var cpBtn = document.getElementById('ws-sp-copy');
    if (cpBtn) cpBtn.addEventListener('click', function () {
      if (copySelectedSitePlanObject()) Solari.UI.showToast('Copied object.');
      else Solari.UI.showToast('Select an object first to copy.');
    });
    var psBtn = document.getElementById('ws-sp-paste');
    if (psBtn) psBtn.addEventListener('click', function () {
      if (pasteSitePlanObject()) { updateFooterMeta(); Solari.UI.showToast('Pasted object.'); }
      else Solari.UI.showToast('Nothing copied yet.');
    });
    var uBtn = document.getElementById('ws-sp-undo');
    if (uBtn) uBtn.addEventListener('click', function () { undoSitePlan(); updateFooterMeta(); });
    var rBtn = document.getElementById('ws-sp-redo');
    if (rBtn) rBtn.addEventListener('click', function () { redoSitePlan(); updateFooterMeta(); });
    var dBtn = document.getElementById('ws-sp-del');
    if (dBtn) dBtn.addEventListener('click', function () {
      var sel = getSelectedObject();
      if (!sel) return Solari.UI.showToast('Select an object to delete.');
      pushSpHistory();
      if (sel.kind === 'polygon' && sitePlanState.selectedVertexIdx >= 0 && sel.points.length > 3) {
        sel.points.splice(sitePlanState.selectedVertexIdx, 1);
        sitePlanState.selectedVertexIdx = -1;
      } else {
        sitePlanState.objects = sitePlanState.objects.filter(function (o) { return o.id !== sel.id; });
        sitePlanState.selectedId = '';
      }
      updateFooterMeta();
      redrawSpModalCanvas();
      refreshInspectorPanel();
    });

    // Canvas mouse interactions
    canvas.addEventListener('mousedown', function (ev) {
      var pt = getCanvasLogicalCoords(canvas, ev);
      spHoverPt = pt;
      var tool = sitePlanState.tool || 'select';

      if (tool === 'equipment') {
        addSitePlanObject({ kind: 'rect', role: 'equipment', x: pt.x - 13, y: pt.y - 13, w: 26, h: 26, fill: '#000000', stroke: '#000000', lineWidth: 1.5, rotation: 0 });
        updateFooterMeta();
        return;
      }
      if (tool === 'north') {
        addSitePlanObject({ kind: 'north', role: 'north', x: pt.x, y: pt.y, angleDeg: -30, scale: 1, color: '#000000' });
        updateFooterMeta();
        return;
      }
      if (tool === 'lot') {
        addSitePlanObject({ kind: 'polygon', role: 'propertyLine', points: [{ x: pt.x - 120, y: pt.y - 180 }, { x: pt.x + 120, y: pt.y - 180 }, { x: pt.x + 120, y: pt.y + 180 }, { x: pt.x - 120, y: pt.y + 180 }], stroke: '#000000', fill: 'transparent', lineWidth: 2.5, rotation: 0 });
        updateFooterMeta();
        return;
      }
      if (tool === 'building') {
        addSitePlanObject({ kind: 'polygon', role: 'building', points: [{ x: pt.x - 80, y: pt.y - 100 }, { x: pt.x + 80, y: pt.y - 100 }, { x: pt.x + 80, y: pt.y + 100 }, { x: pt.x - 80, y: pt.y + 100 }], stroke: '#000000', fill: '#ffffff', lineWidth: 2.2, rotation: 0 });
        updateFooterMeta();
        return;
      }
      if (tool === 'text') {
        var txt = global.prompt('Enter text label:', 'NOTE');
        if (txt && txt.trim()) {
          addSitePlanObject({ kind: 'text', role: 'note', x: pt.x, y: pt.y, text: txt.trim(), fontSize: 16, color: '#000000', maxWidth: 220, rotation: 0 });
          updateFooterMeta();
        }
        return;
      }
      if (tool === 'line' || tool === 'setback') {
        var createdLine = addSitePlanObject({
          kind: 'line',
          role: tool === 'setback' ? 'setback' : 'line',
          x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y,
          stroke: '#000000',
          lineWidth: tool === 'setback' ? 1.5 : 2.2,
          endArrow: tool === 'setback',
          label: tool === 'setback' ? '10 FT' : '',
          labelOffsetX: 0,
          labelOffsetY: -14
        });
        spDrag = { mode: 'line-end', obj: createdLine, end: 2 };
        updateFooterMeta();
        return;
      }
      if (tool === 'freehand') {
        var fh = addSitePlanObject({ kind: 'freehand', points: [pt], stroke: '#000000', lineWidth: 2 });
        spDrag = { mode: 'freehand', obj: fh };
        updateFooterMeta();
        return;
      }

      // Check active object's handles first (rotate, vertices, line endpoints, rect resize)
      var curSel = getSelectedObject();
      if (curSel) {
        var sb = getObjBounds(curSel);
        if (['rect', 'text', 'north', 'polygon'].indexOf(curSel.kind) !== -1) {
          if (Math.hypot(pt.x - (sb.x + sb.w / 2), pt.y - (sb.y - 22)) <= 9) {
            pushSpHistory();
            spDrag = { mode: 'rotate', obj: curSel, cx: sb.x + sb.w / 2, cy: sb.y + sb.h / 2 };
            return;
          }
        }
        if (curSel.kind === 'polygon') {
          for (var vi = 0; vi < curSel.points.length; vi++) {
            if (Math.hypot(pt.x - curSel.points[vi].x, pt.y - curSel.points[vi].y) <= 10) {
              pushSpHistory();
              sitePlanState.selectedVertexIdx = vi;
              spDrag = { mode: 'vertex', obj: curSel, idx: vi };
              redrawSpModalCanvas();
              return;
            }
          }
        }
        if (curSel.kind === 'line') {
          if (Math.hypot(pt.x - curSel.x1, pt.y - curSel.y1) <= 10) {
            pushSpHistory(); spDrag = { mode: 'line-end', obj: curSel, end: 1 }; return;
          }
          if (Math.hypot(pt.x - curSel.x2, pt.y - curSel.y2) <= 10) {
            pushSpHistory(); spDrag = { mode: 'line-end', obj: curSel, end: 2 }; return;
          }
        }
        if (curSel.kind === 'rect') {
          if (Math.abs(pt.x - (curSel.x + curSel.w)) <= 10 && Math.abs(pt.y - (curSel.y + curSel.h)) <= 10) {
            pushSpHistory(); spDrag = { mode: 'resize-rect', obj: curSel }; return;
          }
        }
      }

      // Hit test top-down
      var hit = null;
      for (var i = sitePlanState.objects.length - 1; i >= 0; i--) {
        if (hitTestObject(pt, sitePlanState.objects[i])) { hit = sitePlanState.objects[i]; break; }
      }
      if (hit) {
        pushSpHistory();
        sitePlanState.selectedId = hit.id;
        sitePlanState.selectedVertexIdx = -1;
        spDrag = { mode: 'move', obj: hit, lastX: pt.x, lastY: pt.y };
      } else {
        sitePlanState.selectedId = '';
        sitePlanState.selectedVertexIdx = -1;
      }
      redrawSpModalCanvas();
      refreshInspectorPanel();
    });

    canvas.addEventListener('mousemove', function (ev) {
      if (!spDrag) return;
      var pt = getCanvasLogicalCoords(canvas, ev);
      spHoverPt = pt;
      var o = spDrag.obj;
      if (spDrag.mode === 'move') {
        shiftObject(o, pt.x - spDrag.lastX, pt.y - spDrag.lastY);
        spDrag.lastX = pt.x; spDrag.lastY = pt.y;
      } else if (spDrag.mode === 'vertex') {
        o.points[spDrag.idx] = { x: clamp(pt.x, 12, PAGE_W - 12), y: clamp(pt.y, 12, PAGE_H - 12) };
      } else if (spDrag.mode === 'line-end') {
        if (spDrag.end === 1) { o.x1 = pt.x; o.y1 = pt.y; }
        else { o.x2 = pt.x; o.y2 = pt.y; }
      } else if (spDrag.mode === 'resize-rect') {
        o.w = Math.max(12, pt.x - o.x);
        o.h = Math.max(12, pt.y - o.y);
      } else if (spDrag.mode === 'rotate') {
        var ang = Math.atan2(pt.y - spDrag.cy, pt.x - spDrag.cx) * 180 / Math.PI + 90;
        if (o.kind === 'north') o.angleDeg = Math.round(ang);
        else o.rotation = Math.round(ang);
      } else if (spDrag.mode === 'freehand') {
        o.points.push(pt);
      }
      redrawSpModalCanvas();
    });

    var endDrag = function () {
      if (spDrag) {
        spDrag = null;
        redrawSpModalCanvas();
        refreshInspectorPanel();
      }
    };
    canvas.addEventListener('mouseup', endDrag);
    canvas.addEventListener('mouseleave', endDrag);

    canvas.addEventListener('dblclick', function (ev) {
      var pt = getCanvasLogicalCoords(canvas, ev);
      var hit = null;
      for (var i = sitePlanState.objects.length - 1; i >= 0; i--) {
        if (hitTestObject(pt, sitePlanState.objects[i])) { hit = sitePlanState.objects[i]; break; }
      }
      if (!hit) return;
      if (hit.kind === 'text') {
        var nextT = global.prompt('Edit text label:', hit.text || '');
        if (nextT !== null) { pushSpHistory(); hit.text = nextT; redrawSpModalCanvas(); refreshInspectorPanel(); }
      } else if (hit.kind === 'line' && hit.role === 'setback') {
        var nextL = global.prompt('Edit setback distance label (e.g., 28 FT):', hit.label || '');
        if (nextL !== null) { pushSpHistory(); hit.label = nextL; redrawSpModalCanvas(); refreshInspectorPanel(); }
      } else if (hit.kind === 'polygon') {
        for (var j = 0; j < hit.points.length; j++) {
          var p1 = hit.points[j], p2 = hit.points[(j + 1) % hit.points.length];
          if (distPtToSeg(pt.x, pt.y, p1.x, p1.y, p2.x, p2.y) <= 10) {
            pushSpHistory();
            hit.points.splice(j + 1, 0, pt);
            sitePlanState.selectedId = hit.id;
            sitePlanState.selectedVertexIdx = j + 1;
            redrawSpModalCanvas();
            return;
          }
        }
      }
    });

    // Keyboard shortcuts (scoped to active Site Plan modal, ignored when typing in inputs)
    if (!spKeyHandlerBound) {
      spKeyHandlerBound = true;
      document.addEventListener('keydown', function (ev) {
        if (!document.getElementById('ws-siteplan-modal-root')) return;
        var tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        var ctrl = ev.ctrlKey || ev.metaKey;
        if (ctrl && ev.key.toLowerCase() === 'c') { copySelectedSitePlanObject(); }
        else if (ctrl && ev.key.toLowerCase() === 'v') { pasteSitePlanObject(); updateFooterMeta(); }
        else if (ctrl && ev.key.toLowerCase() === 'd') { ev.preventDefault(); copySelectedSitePlanObject(); pasteSitePlanObject(); updateFooterMeta(); }
        else if (ctrl && ev.key.toLowerCase() === 'z') { ev.preventDefault(); undoSitePlan(); updateFooterMeta(); }
        else if (ctrl && ev.key.toLowerCase() === 'y') { ev.preventDefault(); redoSitePlan(); updateFooterMeta(); }
        else if (ev.key === 'Delete' || ev.key === 'Backspace') {
          var s = getSelectedObject();
          if (s) {
            ev.preventDefault();
            pushSpHistory();
            sitePlanState.objects = sitePlanState.objects.filter(function (o) { return o.id !== s.id; });
            sitePlanState.selectedId = '';
            updateFooterMeta();
            redrawSpModalCanvas();
            refreshInspectorPanel();
          }
        }
      });
    }

    // Export / Pre-Export Verification handlers
    var pngBtn = document.getElementById('ws-sp-save-png');
    if (pngBtn) pngBtn.addEventListener('click', function () {
      var off = document.createElement('canvas');
      off.width = PAGE_W * 2; off.height = PAGE_H * 2;
      renderSitePlanCanvas(off, sitePlanState, { forPdf: true });
      var a = document.createElement('a');
      a.href = off.toDataURL('image/png');
      a.download = getExportPdfFilename(sitePlanState.jobId).replace(/\.pdf$/i, '.png');
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      Solari.UI.showToast('Downloaded Site Plan PNG.');
    });

    function wirePreExportEvents() {
      var cancelBtn = document.getElementById('ws-sp-preexport-cancel');
      if (cancelBtn) cancelBtn.addEventListener('click', function () {
        sitePlanState.preExportOpen = false;
        var host = document.getElementById('ws-sp-preexport-host');
        if (host) host.innerHTML = '';
      });
      var confBtn = document.getElementById('ws-sp-confirm-export-pdf');
      if (confBtn) confBtn.addEventListener('click', function () {
        var bytes = exportSitePlanPdfBytes();
        downloadBytesAsPdf(bytes, sitePlanState.lastGeneratedFilename);
        notifySitePlanAttached();
        sitePlanState.preExportOpen = false;
        var host = document.getElementById('ws-sp-preexport-host');
        if (host) host.innerHTML = '';
        Solari.UI.showToast('Exported "' + sitePlanState.lastGeneratedFilename + '".');
      });
    }

    var pdfBtn = document.getElementById('ws-sp-save-pdf');
    if (pdfBtn) pdfBtn.addEventListener('click', function () {
      sitePlanState.preExportOpen = true;
      var host = document.getElementById('ws-sp-preexport-host');
      if (host) {
        host.innerHTML = buildPreExportCheckHtml();
        wirePreExportEvents();
      }
    });

    var openEdBtn = document.getElementById('ws-sp-open-pdf-editor');
    if (openEdBtn) openEdBtn.addEventListener('click', function () {
      var bytes = exportSitePlanPdfBytes();
      var off = document.createElement('canvas');
      off.width = Math.round(PAGE_W * 1.25); off.height = Math.round(PAGE_H * 1.25);
      renderSitePlanCanvas(off, sitePlanState, { forPdf: true });
      notifySitePlanAttached();
      openPdfEditorModal({ bytes: bytes, fileName: sitePlanState.lastGeneratedFilename, fallbackCanvases: [off] });
    });

    var attachBtn = document.getElementById('ws-sp-attach-close');
    if (attachBtn) attachBtn.addEventListener('click', function () {
      exportSitePlanPdfBytes();
      notifySitePlanAttached();
      Solari.UI.closeModal();
      Solari.UI.renderAll();
      Solari.UI.showToast('Attached "' + sitePlanState.lastGeneratedFilename + '" to job.');
    });
  }

  function openSitePlanModal(meta, opts) {
    spModalOpts = opts || {};
    var m = meta || {};
    var dataUrl = String(m.aerialImageDataUrl || m.imageDataUrl || '').trim();
    function finalizeOpen(patch) {
      sitePlanState = Object.assign(createDefaultSitePlanState(), patch);
      if (dataUrl) {
        sitePlanState.showUnderlay = true;
        ensureUnderlayImageLoaded(dataUrl, redrawSpModalCanvas);
      }
      Solari.UI.openModal(
        '📐 Digital Site Plan Editor — Pages-Style Canvas',
        buildSitePlanModalHtml(),
        { wide: true, xl: true }
      );
      wireSitePlanModalEvents();
      redrawSpModalCanvas();
      if (m.autoGemini) {
        return drawSitePlanWithGemini().then(function () {
          updateFooterMeta();
          return { ok: true, state: sitePlanState };
        });
      }
      return Promise.resolve({ ok: true, state: sitePlanState });
    }
    if (!dataUrl) {
      var base = {
        jobId: String(m.jobId || '').trim(),
        homeowner: String(m.homeowner || '').trim(),
        address: String(m.address || '').trim(),
        scope: String(m.scope || '').trim() || 'Change out (2) heat pump package units on roof, like for like.',
        jobType: m.jobType || 'changeout',
        buildingType: String(m.buildingType || 'SFR'),
        streetName: extractStreetName(m.address),
        propertyMapDataUrl: String(m.propertyMapDataUrl || ''),
        propertyMapLabel: String(m.propertyMapLabel || ''),
        coords: m.coords || null,
        ftPerPx: Number(m.ftPerPx) > 0 ? Number(m.ftPerPx) : 0.35,
        importedImageDataUrl: '',
        importedSourceLabel: 'Architectural Template'
      };
      base.objects = synthesizeObjectsFromPlan(base);
      return finalizeOpen(base);
    }
    return analyzeSiteImageToPlan(dataUrl, m).then(finalizeOpen);
  }

  // Satellite Auto-Fetch (Nominatim + ArcGIS World Imagery 3x3 stitch with exact ft/px)
  function latLngToTile(lat, lon, z) {
    var n = Math.pow(2, z);
    var x = Math.floor(((lon + 180) / 360) * n);
    var latRad = lat * Math.PI / 180;
    var y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
    return { x: x, y: y };
  }

  function fetchSatelliteImageForAddress(address) {
    var q = String(address || '').trim();
    if (!q) return Promise.reject(new Error('Enter an Address first to auto-fetch satellite imagery.'));
    var geoUrl = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q);
    return fetch(geoUrl, { headers: { 'Accept': 'application/json' } })
      .then(function (res) {
        if (!res.ok) throw new Error('Geocoding lookup failed (' + res.status + ').');
        return res.json();
      })
      .then(function (rows) {
        if (!Array.isArray(rows) || !rows.length) {
          throw new Error('Address not found on map. Try Google Earth or pasting a screenshot.');
        }
        var lat = Number(rows[0].lat);
        var lon = Number(rows[0].lon);
        var z = 19;
        var metersPerPx = 156543.03392 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z);
        var ftPerPx = Number((metersPerPx * 3.28084).toFixed(4));
        var center = latLngToTile(lat, lon, z);
        var stitch = document.createElement('canvas');
        stitch.width = 768; stitch.height = 768;
        var sCtx = stitch.getContext('2d');
        var promises = [];
        for (var dy = -1; dy <= 1; dy++) {
          for (var dx = -1; dx <= 1; dx++) {
            (function (ox, oy) {
              promises.push(new Promise(function (resolveTile) {
                var img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = function () { sCtx.drawImage(img, (ox + 1) * 256, (oy + 1) * 256, 256, 256); resolveTile(true); };
                img.onerror = function () { resolveTile(false); };
                img.src = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/' + z + '/' + (center.y + oy) + '/' + (center.x + ox);
              }));
            })(dx, dy);
          }
        }
        return Promise.all(promises).then(function (results) {
          if (!results.some(Boolean)) {
            throw new Error('Could not load aerial tiles (blocked or offline). Paste a Google Earth screenshot instead.');
          }
          var crop = document.createElement('canvas');
          crop.width = 600; crop.height = 600;
          crop.getContext('2d').drawImage(stitch, 84, 84, 600, 600, 0, 0, 600, 600);
          return {
            dataUrl: crop.toDataURL('image/jpeg', 0.92),
            lat: lat,
            lon: lon,
            zoom: z,
            ftPerPx: ftPerPx
          };
        });
      });
  }

  // ---------------------------------------------------------------------------
  // 1C. Integrated Permit Policies PDF Reader & Editor Modal
  // ---------------------------------------------------------------------------
  var pdfLibLoadPromise = null;

  function loadExternalScript(src, timeoutMs) {
    return new Promise(function (resolve) {
      var done = false;
      var finish = function (ok) {
        if (done) return;
        done = true;
        resolve(ok);
      };
      try {
        var existing = document.querySelector('script[src="' + src + '"]');
        if (existing) {
          if (existing.dataset.loaded === '1') return finish(true);
          existing.addEventListener('load', function () { finish(true); });
          existing.addEventListener('error', function () { finish(false); });
          setTimeout(function () { finish(false); }, timeoutMs || 8000);
          return;
        }
        var s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.crossOrigin = 'anonymous';
        s.onload = function () { s.dataset.loaded = '1'; finish(true); };
        s.onerror = function () { finish(false); };
        document.head.appendChild(s);
        setTimeout(function () { finish(false); }, timeoutMs || 8000);
      } catch (e) {
        finish(false);
      }
    });
  }

  function ensurePdfLibraries() {
    if (pdfLibLoadPromise) return pdfLibLoadPromise;
    pdfLibLoadPromise = Promise.all([
      global.pdfjsLib ? Promise.resolve(true) : loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', 7000),
      global.PDFLib ? Promise.resolve(true) : loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js', 7000)
    ]).then(function () {
      try {
        if (global.pdfjsLib && global.pdfjsLib.GlobalWorkerOptions) {
          global.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        }
      } catch (e) {}
      return {
        hasPdfJs: Boolean(global.pdfjsLib),
        hasPdfLib: Boolean(global.PDFLib)
      };
    });
    return pdfLibLoadPromise;
  }

  var pdfEditorState = {
    fileName: '',
    sourceBytes: null,
    pdfDoc: null,
    fallbackCanvases: [],
    pageCount: 1,
    currentPage: 1,
    zoom: 1.0,
    rotations: {},
    annotationsByPage: {},
    tool: 'select',
    color: '#111827',
    fontSize: 15,
    strokeWidth: 2.5,
    selectedId: '',
    undoStack: []
  };
  var pdfDrag = null;

  function getPageAnnots(pageNum) {
    var k = String(pageNum || 1);
    if (!pdfEditorState.annotationsByPage[k]) pdfEditorState.annotationsByPage[k] = [];
    return pdfEditorState.annotationsByPage[k];
  }

  function pushPdfUndo() {
    pdfEditorState.undoStack.push(clone(pdfEditorState.annotationsByPage));
    if (pdfEditorState.undoStack.length > 25) pdfEditorState.undoStack.shift();
  }

  function hexToRgb01(hex) {
    var h = String(hex || '#111827').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16) || 0;
    var g = parseInt(h.slice(2, 4), 16) || 0;
    var b = parseInt(h.slice(4, 6), 16) || 0;
    return { r: r / 255, g: g / 255, b: b / 255 };
  }

  function drawAnnotationsOnContext(ctx, annots, scale, selectedId) {
    var s = scale || 1;
    (annots || []).forEach(function (a) {
      ctx.save();
      var col = a.color || '#111827';
      if (a.type === 'highlight') {
        ctx.fillStyle = col === '#111827' ? '#facc15' : col;
        ctx.globalAlpha = 0.34;
        ctx.fillRect(a.x * s, a.y * s, a.w * s, a.h * s);
      } else if (a.type === 'whiteout') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(a.x * s, a.y * s, a.w * s, a.h * s);
        if (a.id === selectedId) {
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 1;
          ctx.strokeRect(a.x * s, a.y * s, a.w * s, a.h * s);
        }
      } else if (a.type === 'text' || a.type === 'date' || a.type === 'check' || a.type === 'cross') {
        var fz = Math.round((Number(a.fontSize) || 15) * s);
        ctx.font = (a.type === 'check' || a.type === 'cross' ? 'bold ' : '') + fz + 'px Arial, Helvetica, sans-serif';
        ctx.fillStyle = col;
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        var txt = a.type === 'check' ? '✓' : (a.type === 'cross' ? '✕' : (a.text || ''));
        ctx.fillText(txt, a.x * s, a.y * s);
        if (a.id === selectedId) {
          var tw = Math.max(20, ctx.measureText(txt).width);
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(a.x * s - 3, a.y * s - 2, tw + 6, fz + 4);
        }
      } else if (a.type === 'draw' && Array.isArray(a.points) && a.points.length > 1) {
        ctx.strokeStyle = col;
        ctx.lineWidth = (Number(a.strokeWidth) || 2.5) * s;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(a.points[0].x * s, a.points[0].y * s);
        for (var i = 1; i < a.points.length; i++) {
          ctx.lineTo(a.points[i].x * s, a.points[i].y * s);
        }
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  function renderPdfAnnotationsOnly() {
    var annotCanvas = document.getElementById('ws-pdf-annot-canvas');
    if (!annotCanvas) return;
    var ctx = annotCanvas.getContext('2d');
    ctx.clearRect(0, 0, annotCanvas.width, annotCanvas.height);
    var annots = getPageAnnots(pdfEditorState.currentPage);
    drawAnnotationsOnContext(ctx, annots, pdfEditorState.zoom || 1, pdfEditorState.selectedId);
  }

  function renderPdfCurrentPage() {
    var baseCanvas = document.getElementById('ws-pdf-base-canvas');
    var annotCanvas = document.getElementById('ws-pdf-annot-canvas');
    var pageLbl = document.getElementById('ws-pdf-page-label');
    var zoomLbl = document.getElementById('ws-pdf-zoom-label');
    if (pageLbl) pageLbl.textContent = 'Page ' + pdfEditorState.currentPage + ' of ' + pdfEditorState.pageCount;
    if (zoomLbl) zoomLbl.textContent = Math.round((pdfEditorState.zoom || 1) * 100) + '%';
    if (!baseCanvas || !annotCanvas) return Promise.resolve();

    var pNum = clamp(pdfEditorState.currentPage, 1, Math.max(1, pdfEditorState.pageCount));
    pdfEditorState.currentPage = pNum;
    var rot = Number(pdfEditorState.rotations[String(pNum)] || 0);
    var zoom = Number(pdfEditorState.zoom) || 1;

    if (pdfEditorState.pdfDoc && typeof pdfEditorState.pdfDoc.getPage === 'function') {
      return pdfEditorState.pdfDoc.getPage(pNum).then(function (page) {
        var vp = page.getViewport({ scale: zoom * 1.35, rotation: rot });
        baseCanvas.width = Math.round(vp.width);
        baseCanvas.height = Math.round(vp.height);
        annotCanvas.width = baseCanvas.width;
        annotCanvas.height = baseCanvas.height;
        var ctx = baseCanvas.getContext('2d');
        return page.render({ canvasContext: ctx, viewport: vp }).promise.then(function () {
          renderPdfAnnotationsOnly();
        });
      });
    }

    // Fallback canvas rendering (zero-CDN / offline / sample policy / site plan)
    var srcCanvas = pdfEditorState.fallbackCanvases[pNum - 1];
    if (srcCanvas) {
      var targetW = Math.round(760 * zoom);
      var targetH = Math.round(targetW * (srcCanvas.height / Math.max(1, srcCanvas.width)));
      var swap = (rot % 180) !== 0;
      baseCanvas.width = swap ? targetH : targetW;
      baseCanvas.height = swap ? targetW : targetH;
      annotCanvas.width = baseCanvas.width;
      annotCanvas.height = baseCanvas.height;
      var g = baseCanvas.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, baseCanvas.width, baseCanvas.height);
      g.save();
      g.translate(baseCanvas.width / 2, baseCanvas.height / 2);
      g.rotate(rot * Math.PI / 180);
      g.drawImage(srcCanvas, -targetW / 2, -targetH / 2, targetW, targetH);
      g.restore();
    } else {
      baseCanvas.width = Math.round(760 * zoom);
      baseCanvas.height = Math.round(980 * zoom);
      annotCanvas.width = baseCanvas.width;
      annotCanvas.height = baseCanvas.height;
      var eg = baseCanvas.getContext('2d');
      eg.fillStyle = '#ffffff';
      eg.fillRect(0, 0, baseCanvas.width, baseCanvas.height);
      eg.fillStyle = '#334155';
      eg.font = 'bold 18px Arial, sans-serif';
      eg.fillText('Loaded PDF: ' + (pdfEditorState.fileName || 'document.pdf'), 40, 60);
      eg.font = '14px Arial, sans-serif';
      eg.fillStyle = '#64748b';
      eg.fillText('Live PDF canvas preview requires PDF.js (offline mode). Use Open Sample Policy PDF or edit Site Plan PDF.', 40, 96);
    }
    renderPdfAnnotationsOnly();
    return Promise.resolve();
  }

  function exportEditedPdfBytes() {
    if (global.PDFLib && pdfEditorState.sourceBytes && pdfEditorState.sourceBytes.length) {
      return global.PDFLib.PDFDocument.load(pdfEditorState.sourceBytes).then(function (doc) {
        return doc.embedFont(global.PDFLib.StandardFonts.Helvetica).then(function (font) {
          var pages = doc.getPages();
          var baseScaleRef = 760;
          pages.forEach(function (pg, idx) {
            var pNum = idx + 1;
            var rot = Number(pdfEditorState.rotations[String(pNum)] || 0);
            if (rot) pg.setRotation(global.PDFLib.degrees(rot));
            var sz = pg.getSize();
            var sx = sz.width / baseScaleRef;
            var sy = sz.height / Math.round(baseScaleRef * (sz.height / Math.max(1, sz.width)));
            var annots = getPageAnnots(pNum);
            annots.forEach(function (a) {
              var rgb = hexToRgb01(a.color);
              var c = global.PDFLib.rgb(rgb.r, rgb.g, rgb.b);
              if (a.type === 'highlight') {
                var hc = a.color === '#111827' ? global.PDFLib.rgb(0.98, 0.8, 0.08) : c;
                pg.drawRectangle({
                  x: a.x * sx,
                  y: sz.height - (a.y + a.h) * sy,
                  width: a.w * sx,
                  height: a.h * sy,
                  color: hc,
                  opacity: 0.35
                });
              } else if (a.type === 'whiteout') {
                pg.drawRectangle({
                  x: a.x * sx,
                  y: sz.height - (a.y + a.h) * sy,
                  width: a.w * sx,
                  height: a.h * sy,
                  color: global.PDFLib.rgb(1, 1, 1),
                  opacity: 1
                });
              } else if (a.type === 'text' || a.type === 'date' || a.type === 'check' || a.type === 'cross') {
                var fz = Math.max(8, (Number(a.fontSize) || 15) * sx);
                var str = a.type === 'check' ? 'V' : (a.type === 'cross' ? 'X' : (a.text || ''));
                pg.drawText(str, {
                  x: a.x * sx,
                  y: sz.height - (a.y + (Number(a.fontSize) || 15)) * sy,
                  size: fz,
                  font: font,
                  color: c
                });
              } else if (a.type === 'draw' && Array.isArray(a.points) && a.points.length > 1) {
                for (var pi = 1; pi < a.points.length; pi++) {
                  pg.drawLine({
                    start: { x: a.points[pi - 1].x * sx, y: sz.height - a.points[pi - 1].y * sy },
                    end: { x: a.points[pi].x * sx, y: sz.height - a.points[pi].y * sy },
                    thickness: Math.max(1, (Number(a.strokeWidth) || 2.5) * sx),
                    color: c
                  });
                }
              }
            });
          });
          return doc.save();
        });
      }).catch(function () {
        return exportEditedPdfFallbackBytes();
      });
    }
    return Promise.resolve(exportEditedPdfFallbackBytes());
  }

  function exportEditedPdfFallbackBytes() {
    if (pdfEditorState.fallbackCanvases && pdfEditorState.fallbackCanvases.length) {
      var outPages = pdfEditorState.fallbackCanvases.map(function (srcCanvas, idx) {
        var pNum = idx + 1;
        var out = document.createElement('canvas');
        out.width = srcCanvas.width;
        out.height = srcCanvas.height;
        var g = out.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, out.width, out.height);
        g.drawImage(srcCanvas, 0, 0);
        var annotScale = out.width / 760;
        drawAnnotationsOnContext(g, getPageAnnots(pNum), annotScale, '');
        return out;
      });
      return buildPdfFromCanvases(outPages, { pageWidthPt: PDF_W, pageHeightPt: PDF_H, quality: 0.92 });
    }
    if (pdfEditorState.sourceBytes && pdfEditorState.sourceBytes.length) {
      return pdfEditorState.sourceBytes;
    }
    return buildSamplePermitPolicyPdfBytes();
  }

  function buildPdfEditorModalHtml() {
    var st = pdfEditorState;
    var tools = [
      ['select', '↖ Select'],
      ['text', 'T Text'],
      ['highlight', '🖍 Highlight'],
      ['whiteout', '⬜ Whiteout'],
      ['draw', '✏ Draw / Sign'],
      ['check', '✓ Check'],
      ['cross', '✕ X'],
      ['date', '📅 Date']
    ];
    var colors = ['#111827', '#1d4ed8', '#dc2626', '#facc15', '#16a34a'];
    return '<div id="ws-pdf-editor-modal-root" class="pdf-editor-shell">' +
      '<div class="pdf-toolbar">' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
          '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">📂 Open PDF<input id="ws-pdf-file-input" type="file" accept="application/pdf" style="display:none;" /></label>' +
          (sitePlanState.lastGeneratedPdfBytes ? '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-load-siteplan">📐 Load Site Plan PDF</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-load-sample">📋 Sample Policy PDF</button>' +
          '<span class="status-pill status-out" style="font-size:11px;">' + esc(st.fileName || 'No PDF loaded') + '</span>' +
        '</div>' +
        '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-prev">◀</button>' +
          '<span id="ws-pdf-page-label" class="tabular" style="font-size:12px; font-weight:700;">Page ' + st.currentPage + ' of ' + st.pageCount + '</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-next">▶</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-rotate" title="Rotate 90°">↻ 90°</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-zoom-out">−</button>' +
          '<span id="ws-pdf-zoom-label" class="tabular" style="font-size:11.5px; min-width:38px; text-align:center;">' + Math.round(st.zoom * 100) + '%</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-zoom-in">+</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-print-btn">🖨 Print</button>' +
          '<button type="button" class="btn btn-primary btn-xs" id="ws-pdf-save-btn">💾 Save Edited PDF</button>' +
        '</div>' +
      '</div>' +
      '<div class="pdf-toolbar pdf-toolstrip">' +
        '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">' +
          tools.map(function (t) {
            return '<button type="button" class="btn btn-xs ' + (st.tool === t[0] ? 'btn-primary' : 'btn-secondary') + '" data-pdf-tool="' + t[0] + '">' + esc(t[1]) + '</button>';
          }).join('') +
        '</div>' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
          colors.map(function (c) {
            return '<button type="button" class="pdf-color-dot' + (st.color === c ? ' active' : '') + '" data-pdf-color="' + c + '" style="background:' + c + ';" title="' + c + '"></button>';
          }).join('') +
          '<select id="ws-pdf-font-size" class="select" style="width:auto; padding:2px 6px; font-size:11.5px;">' +
            [11, 13, 15, 18, 22, 26].map(function (sz) {
              return '<option value="' + sz + '"' + (st.fontSize === sz ? ' selected' : '') + '>' + sz + 'px</option>';
            }).join('') +
          '</select>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-undo">↩ Undo</button>' +
          '<button type="button" class="btn btn-secondary btn-xs danger-text" id="ws-pdf-del">🗑 Delete</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-pdf-clear-page">Clear Page</button>' +
        '</div>' +
      '</div>' +
      '<div class="pdf-viewport" id="ws-pdf-viewport">' +
        '<div class="pdf-canvas-stack" id="ws-pdf-canvas-stack">' +
          '<canvas id="ws-pdf-base-canvas"></canvas>' +
          '<canvas id="ws-pdf-annot-canvas"></canvas>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function loadBytesIntoPdfEditor(bytes, fileName, fallbackCanvases) {
    pdfEditorState.fileName = fileName || 'permit-policy.pdf';
    pdfEditorState.sourceBytes = bytes || null;
    pdfEditorState.fallbackCanvases = Array.isArray(fallbackCanvases) ? fallbackCanvases : [];
    pdfEditorState.pdfDoc = null;
    pdfEditorState.pageCount = Math.max(1, pdfEditorState.fallbackCanvases.length || 1);
    pdfEditorState.currentPage = 1;
    pdfEditorState.rotations = {};
    pdfEditorState.annotationsByPage = {};
    pdfEditorState.selectedId = '';
    pdfEditorState.undoStack = [];

    return ensurePdfLibraries().then(function (libs) {
      if (libs.hasPdfJs && bytes && bytes.length && !pdfEditorState.fallbackCanvases.length) {
        return global.pdfjsLib.getDocument({ data: bytes.slice(0) }).promise.then(function (doc) {
          pdfEditorState.pdfDoc = doc;
          pdfEditorState.pageCount = doc.numPages || 1;
          return renderPdfCurrentPage();
        }).catch(function () {
          return renderPdfCurrentPage();
        });
      }
      return renderPdfCurrentPage();
    });
  }

  function wirePdfEditorEvents() {
    var root = document.getElementById('ws-pdf-editor-modal-root');
    var annotCanvas = document.getElementById('ws-pdf-annot-canvas');
    if (!root || !annotCanvas) return;

    root.querySelectorAll('[data-pdf-tool]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        pdfEditorState.tool = btn.getAttribute('data-pdf-tool') || 'select';
        root.querySelectorAll('[data-pdf-tool]').forEach(function (b) {
          b.className = 'btn btn-xs ' + (b.getAttribute('data-pdf-tool') === pdfEditorState.tool ? 'btn-primary' : 'btn-secondary');
        });
      });
    });

    root.querySelectorAll('[data-pdf-color]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        pdfEditorState.color = btn.getAttribute('data-pdf-color') || '#111827';
        root.querySelectorAll('[data-pdf-color]').forEach(function (b) {
          b.classList.toggle('active', b.getAttribute('data-pdf-color') === pdfEditorState.color);
        });
      });
    });

    var fzSel = document.getElementById('ws-pdf-font-size');
    if (fzSel) fzSel.addEventListener('change', function () {
      pdfEditorState.fontSize = Number(fzSel.value) || 15;
    });

    var fileIn = document.getElementById('ws-pdf-file-input');
    if (fileIn) fileIn.addEventListener('change', function () {
      var f = fileIn.files && fileIn.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function (ev) {
        var buf = ev && ev.target && ev.target.result;
        if (buf) {
          loadBytesIntoPdfEditor(new Uint8Array(buf), f.name, []).then(function () {
            Solari.UI.showToast('Loaded PDF: ' + f.name);
          });
        }
      };
      rd.readAsArrayBuffer(f);
    });

    var loadSpBtn = document.getElementById('ws-pdf-load-siteplan');
    if (loadSpBtn) loadSpBtn.addEventListener('click', function () {
      var off = document.createElement('canvas');
      off.width = PAGE_W * 1.25;
      off.height = PAGE_H * 1.25;
      renderSitePlanCanvas(off, sitePlanState, { forPdf: true });
      loadBytesIntoPdfEditor(sitePlanState.lastGeneratedPdfBytes, sitePlanState.lastGeneratedFilename || 'site-plan.pdf', [off]);
    });

    var loadSampleBtn = document.getElementById('ws-pdf-load-sample');
    if (loadSampleBtn) loadSampleBtn.addEventListener('click', function () {
      var cList = buildSamplePolicyCanvases();
      var b = buildPdfFromCanvases(cList, { pageWidthPt: PDF_W, pageHeightPt: PDF_H });
      loadBytesIntoPdfEditor(b, 'ipermit-sample-policy-guide.pdf', cList);
    });

    var prevBtn = document.getElementById('ws-pdf-prev');
    if (prevBtn) prevBtn.addEventListener('click', function () {
      if (pdfEditorState.currentPage > 1) {
        pdfEditorState.currentPage--;
        renderPdfCurrentPage();
      }
    });
    var nextBtn = document.getElementById('ws-pdf-next');
    if (nextBtn) nextBtn.addEventListener('click', function () {
      if (pdfEditorState.currentPage < pdfEditorState.pageCount) {
        pdfEditorState.currentPage++;
        renderPdfCurrentPage();
      }
    });
    var rotBtn = document.getElementById('ws-pdf-rotate');
    if (rotBtn) rotBtn.addEventListener('click', function () {
      var k = String(pdfEditorState.currentPage);
      pdfEditorState.rotations[k] = ((Number(pdfEditorState.rotations[k]) || 0) + 90) % 360;
      renderPdfCurrentPage();
    });
    var zOut = document.getElementById('ws-pdf-zoom-out');
    if (zOut) zOut.addEventListener('click', function () {
      pdfEditorState.zoom = clamp(Number((pdfEditorState.zoom - 0.15).toFixed(2)), 0.5, 2.2);
      renderPdfCurrentPage();
    });
    var zIn = document.getElementById('ws-pdf-zoom-in');
    if (zIn) zIn.addEventListener('click', function () {
      pdfEditorState.zoom = clamp(Number((pdfEditorState.zoom + 0.15).toFixed(2)), 0.5, 2.2);
      renderPdfCurrentPage();
    });

    var undoBtn = document.getElementById('ws-pdf-undo');
    if (undoBtn) undoBtn.addEventListener('click', function () {
      if (!pdfEditorState.undoStack.length) return;
      pdfEditorState.annotationsByPage = pdfEditorState.undoStack.pop();
      pdfEditorState.selectedId = '';
      renderPdfAnnotationsOnly();
    });
    var delBtn = document.getElementById('ws-pdf-del');
    if (delBtn) delBtn.addEventListener('click', function () {
      if (!pdfEditorState.selectedId) return;
      pushPdfUndo();
      var k = String(pdfEditorState.currentPage);
      pdfEditorState.annotationsByPage[k] = getPageAnnots(pdfEditorState.currentPage).filter(function (a) { return a.id !== pdfEditorState.selectedId; });
      pdfEditorState.selectedId = '';
      renderPdfAnnotationsOnly();
    });
    var clrBtn = document.getElementById('ws-pdf-clear-page');
    if (clrBtn) clrBtn.addEventListener('click', function () {
      pushPdfUndo();
      pdfEditorState.annotationsByPage[String(pdfEditorState.currentPage)] = [];
      pdfEditorState.selectedId = '';
      renderPdfAnnotationsOnly();
    });

    var saveBtn = document.getElementById('ws-pdf-save-btn');
    if (saveBtn) saveBtn.addEventListener('click', function () {
      exportEditedPdfBytes().then(function (bytes) {
        var outName = String(pdfEditorState.fileName || 'permit-policy.pdf').replace(/\.pdf$/i, '') + '-edited.pdf';
        downloadBytesAsPdf(bytes, outName);
        Solari.UI.showToast('Saved edited PDF (' + outName + ').');
      });
    });

    var printBtn = document.getElementById('ws-pdf-print-btn');
    if (printBtn) printBtn.addEventListener('click', function () {
      var bc = document.getElementById('ws-pdf-base-canvas');
      var ac = document.getElementById('ws-pdf-annot-canvas');
      if (!bc || !ac) return;
      var comp = document.createElement('canvas');
      comp.width = bc.width;
      comp.height = bc.height;
      var cg = comp.getContext('2d');
      cg.drawImage(bc, 0, 0);
      cg.drawImage(ac, 0, 0);
      var w = global.open('', '_blank', 'width=850,height=1000');
      if (w) {
        w.document.write('<html><body style="margin:0;text-align:center;"><img src="' + comp.toDataURL('image/png') + '" style="max-width:100%;height:auto;" onload="window.print();" /></body></html>');
        w.document.close();
      }
    });

    // Annotation canvas pointer interactions
    function toPdfCoords(ev) {
      var r = annotCanvas.getBoundingClientRect();
      var z = pdfEditorState.zoom || 1;
      return {
        x: Math.round(((ev.clientX - r.left) * (annotCanvas.width / Math.max(1, r.width))) / z),
        y: Math.round(((ev.clientY - r.top) * (annotCanvas.height / Math.max(1, r.height))) / z)
      };
    }

    annotCanvas.addEventListener('mousedown', function (ev) {
      var pt = toPdfCoords(ev);
      var tool = pdfEditorState.tool || 'select';
      var list = getPageAnnots(pdfEditorState.currentPage);

      if (tool === 'text') {
        var txt = global.prompt('Enter text to add to PDF:', 'Approved');
        if (txt && txt.trim()) {
          pushPdfUndo();
          var ta = { id: uid('pa'), type: 'text', x: pt.x, y: pt.y, text: txt.trim(), color: pdfEditorState.color, fontSize: pdfEditorState.fontSize };
          list.push(ta);
          pdfEditorState.selectedId = ta.id;
          renderPdfAnnotationsOnly();
        }
        return;
      }
      if (tool === 'date') {
        var today = new Date().toLocaleDateString('en-US');
        pushPdfUndo();
        var da = { id: uid('pa'), type: 'date', x: pt.x, y: pt.y, text: today, color: pdfEditorState.color, fontSize: pdfEditorState.fontSize };
        list.push(da);
        pdfEditorState.selectedId = da.id;
        renderPdfAnnotationsOnly();
        return;
      }
      if (tool === 'check' || tool === 'cross') {
        pushPdfUndo();
        var ma = { id: uid('pa'), type: tool, x: pt.x - 6, y: pt.y - 10, color: tool === 'check' ? '#16a34a' : '#dc2626', fontSize: Math.max(18, pdfEditorState.fontSize + 4) };
        list.push(ma);
        pdfEditorState.selectedId = ma.id;
        renderPdfAnnotationsOnly();
        return;
      }
      if (tool === 'highlight' || tool === 'whiteout') {
        pushPdfUndo();
        var rectObj = { id: uid('pa'), type: tool, x: pt.x, y: pt.y, w: 4, h: 4, color: tool === 'highlight' ? pdfEditorState.color : '#ffffff' };
        list.push(rectObj);
        pdfEditorState.selectedId = rectObj.id;
        pdfDrag = { mode: 'rect', item: rectObj, startX: pt.x, startY: pt.y };
        renderPdfAnnotationsOnly();
        return;
      }
      if (tool === 'draw') {
        pushPdfUndo();
        var dr = { id: uid('pa'), type: 'draw', points: [pt], color: pdfEditorState.color, strokeWidth: pdfEditorState.strokeWidth };
        list.push(dr);
        pdfEditorState.selectedId = dr.id;
        pdfDrag = { mode: 'draw', item: dr };
        renderPdfAnnotationsOnly();
        return;
      }

      // Select / move existing annotation
      for (var i = list.length - 1; i >= 0; i--) {
        var a = list[i];
        var hit = false;
        if (a.type === 'highlight' || a.type === 'whiteout') {
          hit = pt.x >= a.x && pt.x <= a.x + a.w && pt.y >= a.y && pt.y <= a.y + a.h;
        } else if (a.type === 'text' || a.type === 'date' || a.type === 'check' || a.type === 'cross') {
          hit = pt.x >= a.x - 6 && pt.x <= a.x + 140 && pt.y >= a.y - 6 && pt.y <= a.y + 30;
        }
        if (hit) {
          pushPdfUndo();
          pdfEditorState.selectedId = a.id;
          pdfDrag = { mode: 'move', item: a, offX: pt.x - a.x, offY: pt.y - a.y };
          renderPdfAnnotationsOnly();
          return;
        }
      }
      pdfEditorState.selectedId = '';
      renderPdfAnnotationsOnly();
    });

    annotCanvas.addEventListener('mousemove', function (ev) {
      if (!pdfDrag) return;
      var pt = toPdfCoords(ev);
      if (pdfDrag.mode === 'rect') {
        pdfDrag.item.x = Math.min(pdfDrag.startX, pt.x);
        pdfDrag.item.y = Math.min(pdfDrag.startY, pt.y);
        pdfDrag.item.w = Math.max(8, Math.abs(pt.x - pdfDrag.startX));
        pdfDrag.item.h = Math.max(8, Math.abs(pt.y - pdfDrag.startY));
      } else if (pdfDrag.mode === 'draw') {
        pdfDrag.item.points.push(pt);
      } else if (pdfDrag.mode === 'move') {
        pdfDrag.item.x = pt.x - pdfDrag.offX;
        pdfDrag.item.y = pt.y - pdfDrag.offY;
      }
      renderPdfAnnotationsOnly();
    });

    var stopPdfDrag = function () { pdfDrag = null; };
    annotCanvas.addEventListener('mouseup', stopPdfDrag);
    annotCanvas.addEventListener('mouseleave', stopPdfDrag);
  }

  function openPdfEditorModal(opts) {
    var cfg = opts || {};
    var loadSample = Boolean(cfg.loadSample || (!cfg.bytes && !cfg.fallbackCanvases));
    var initialCanvases = Array.isArray(cfg.fallbackCanvases) ? cfg.fallbackCanvases : (loadSample ? buildSamplePolicyCanvases() : []);
    var initialBytes = cfg.bytes || (initialCanvases.length ? buildPdfFromCanvases(initialCanvases, { pageWidthPt: PDF_W, pageHeightPt: PDF_H }) : null);
    var fileName = cfg.fileName || (loadSample ? 'ipermit-sample-policy-guide.pdf' : 'permit-policy.pdf');

    pdfEditorState.fileName = fileName;
    pdfEditorState.currentPage = 1;
    pdfEditorState.pageCount = Math.max(1, initialCanvases.length || 1);
    pdfEditorState.tool = 'select';

    Solari.UI.openModal(
      '📄 Permit Policies — PDF Reader & Editor',
      buildPdfEditorModalHtml(),
      { wide: true, xl: true }
    );
    wirePdfEditorEvents();
    return loadBytesIntoPdfEditor(initialBytes, fileName, initialCanvases);
  }

  Solari.PermitTools = {
    buildPdfFromCanvases: buildPdfFromCanvases,
    buildSamplePermitPolicyPdfBytes: buildSamplePermitPolicyPdfBytes,
    downloadBytesAsPdf: downloadBytesAsPdf,
    formatSitePlanScope: formatSitePlanScope,
    getGoogleEarthUrl: getGoogleEarthUrl,
    getGoogleStreetViewUrl: getGoogleStreetViewUrl,
    getExportPdfFilename: getExportPdfFilename,
    measureAerialDistanceFt: measureAerialDistanceFt,
    analyzeSiteImageToPlan: analyzeSiteImageToPlan,
    drawSitePlanWithGemini: drawSitePlanWithGemini,
    clearAllSitePlanObjects: clearAllSitePlanObjects,
    undoSitePlan: undoSitePlan,
    redoSitePlan: redoSitePlan,
    addSitePlanObject: addSitePlanObject,
    copySelectedSitePlanObject: copySelectedSitePlanObject,
    pasteSitePlanObject: pasteSitePlanObject,
    renderSitePlanCanvas: renderSitePlanCanvas,
    exportSitePlanPdfBytes: exportSitePlanPdfBytes,
    openSitePlanModal: openSitePlanModal,
    fetchSatelliteImageForAddress: fetchSatelliteImageForAddress,
    openPdfEditorModal: openPdfEditorModal,
    exportEditedPdfBytes: exportEditedPdfBytes,
    getSitePlanState: function () { return sitePlanState; },
    getPdfEditorState: function () { return pdfEditorState; },
    addPdfAnnotationForTest: function (annot) {
      if (!annot || typeof annot !== 'object') return null;
      var a = Object.assign({ id: uid('pa'), color: '#111827', fontSize: 15 }, annot);
      getPageAnnots(pdfEditorState.currentPage).push(a);
      renderPdfAnnotationsOnly();
      return a;
    }
  };
})(window);
