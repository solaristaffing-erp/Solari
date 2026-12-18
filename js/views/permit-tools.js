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
    var safeName = String(filename || 'document.pdf').replace(/[^a-zA-Z0-9._-]+/g, '-');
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
  // 1B. Site Plan Generator Engine & Interactive Editor Modal
  // ---------------------------------------------------------------------------
  var DEFAULT_LOT_BOX = { x: 230, y: 295, w: 310, h: 580 };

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
    // Default stepped SFR matching architectural reference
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

  function extractStreetName(address) {
    var s = String(address || '').trim();
    if (!s) return 'STREET NAME';
    var firstPart = s.split(',')[0].trim();
    var withoutNum = firstPart.replace(/^\d+[a-zA-Z0-9-]*\s+/, '').trim();
    return (withoutNum || firstPart).toUpperCase();
  }

  function createDefaultSitePlanState() {
    var lot = clone(DEFAULT_LOT_BOX);
    return {
      importedImageDataUrl: '',
      importedImageWidth: 0,
      importedImageHeight: 0,
      importedSourceLabel: '',
      autoTracedPoly: null,
      showUnderlay: false,
      underlayOpacity: 0.32,
      includeUnderlayInPdf: false,
      underlayScale: 1,
      underlayOffsetX: 0,
      underlayOffsetY: 0,
      jobId: '',
      homeowner: '',
      address: '',
      scope: 'CHANGEOUT (2) HEAT PUMP PACKAGE UNITS ON ROOF, LIKE FOR LIKE.',
      streetName: 'STREET NAME',
      buildingLabel: 'SFR',
      equipmentLabel: '(2) HEAT PUMP PACKAGE UNITS',
      lotWidthFt: 65,
      lotDepthFt: 130,
      overrideRearFt: '',
      overrideFrontFt: '',
      overrideLeftFt: '',
      overrideRightFt: '',
      northAngleDeg: -30,
      lotBox: lot,
      buildingPoly: makePresetPolygon('stepped', lot),
      sfrLabelPos: { x: lot.x + 132, y: lot.y + 192 },
      equipmentUnits: [
        { id: 'eq-1', x: lot.x + 198, y: lot.y + 302, size: 26 },
        { id: 'eq-2', x: lot.x + 206, y: lot.y + 408, size: 26 }
      ],
      calloutPos: { x: 615, y: 560 },
      customItems: [],
      tool: 'select',
      selectedRef: null,
      history: [],
      redoStack: [],
      lastGeneratedPdfBytes: null,
      lastGeneratedFilename: ''
    };
  }

  var sitePlanState = createDefaultSitePlanState();
  var cachedUnderlayImg = null;
  var cachedUnderlaySrc = '';
  var spDrag = null;
  var spModalOpts = null;

  function ensureUnderlayImageLoaded(src, cb) {
    if (!src) {
      cachedUnderlayImg = null;
      cachedUnderlaySrc = '';
      return;
    }
    if (cachedUnderlaySrc === src && cachedUnderlayImg && cachedUnderlayImg.complete) {
      return;
    }
    var img = new Image();
    cachedUnderlaySrc = src;
    cachedUnderlayImg = img;
    img.onload = function () {
      if (cb) cb();
    };
    img.src = src;
  }

  function pushSpHistory() {
    var snap = clone({
      buildingPoly: sitePlanState.buildingPoly,
      sfrLabelPos: sitePlanState.sfrLabelPos,
      equipmentUnits: sitePlanState.equipmentUnits,
      calloutPos: sitePlanState.calloutPos,
      customItems: sitePlanState.customItems,
      buildingLabel: sitePlanState.buildingLabel,
      equipmentLabel: sitePlanState.equipmentLabel,
      overrideRearFt: sitePlanState.overrideRearFt,
      overrideFrontFt: sitePlanState.overrideFrontFt,
      overrideLeftFt: sitePlanState.overrideLeftFt,
      overrideRightFt: sitePlanState.overrideRightFt,
      northAngleDeg: sitePlanState.northAngleDeg
    });
    sitePlanState.history.push(snap);
    if (sitePlanState.history.length > 30) sitePlanState.history.shift();
    sitePlanState.redoStack = [];
  }

  function applySpSnapshot(snap) {
    if (!snap) return;
    Object.keys(snap).forEach(function (k) {
      sitePlanState[k] = clone(snap[k]);
    });
  }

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
          { id: uid('eq'), x: lot.x + 198, y: lot.y + 302, size: 26 },
          { id: uid('eq'), x: lot.x + 206, y: lot.y + 408, size: 26 }
        ],
        croppedW: natW,
        croppedH: natH
      };
    }

    var d = imgData.data;
    // Detect & exclude solid black/white bottom text caption banner
    var cropH = h;
    var minCropH = Math.round(h * 0.78);
    for (var y = h - 1; y >= minCropH; y--) {
      var darkCnt = 0;
      var whiteCnt = 0;
      var sumL = 0;
      for (var x = 0; x < w; x++) {
        var idx = (y * w + x) * 4;
        var luma = 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
        sumL += luma;
        if (luma < 45) darkCnt++;
        else if (luma > 235) whiteCnt++;
      }
      var fracUniform = Math.max(darkCnt, whiteCnt) / w;
      if (fracUniform > 0.72) {
        cropH = y;
      } else {
        break;
      }
    }

    // 1. Detect bright red markers (e.g., red X / pin)
    var redMask = new Uint8Array(w * cropH);
    var redPts = [];
    for (var ry = 2; ry < cropH - 2; ry++) {
      for (var rx = 2; rx < w - 2; rx++) {
        var ri = (ry * w + rx) * 4;
        var r = d[ri], g = d[ri + 1], b = d[ri + 2];
        if (r > 165 && g < 85 && b < 85) {
          redMask[ry * w + rx] = 1;
          redPts.push({ x: rx, y: ry });
        }
      }
    }

    // Cluster nearby red pixels into centroids (simple distance clustering)
    var clusters = [];
    for (var pi = 0; pi < redPts.length; pi++) {
      var p = redPts[pi];
      var found = null;
      for (var ci = 0; ci < clusters.length; ci++) {
        var cl = clusters[ci];
        var dx = p.x - cl.cx;
        var dy = p.y - cl.cy;
        if (dx * dx + dy * dy <= 28 * 28) {
          found = cl;
          break;
        }
      }
      if (found) {
        found.sumX += p.x;
        found.sumY += p.y;
        found.count++;
        found.cx = found.sumX / found.count;
        found.cy = found.sumY / found.count;
      } else {
        clusters.push({ sumX: p.x, sumY: p.y, count: 1, cx: p.x, cy: p.y });
      }
    }
    var validClusters = clusters.filter(function (cl) { return cl.count >= 4; }).slice(0, 6);

    // 2. Adaptive brightness + low-saturation roof segmentation inside central 70%
    var x0 = Math.round(w * 0.14);
    var x1 = Math.round(w * 0.86);
    var y0 = Math.round(cropH * 0.14);
    var y1 = Math.round(cropH * 0.86);
    var lumas = [];
    for (var sy = y0; sy < y1; sy++) {
      for (var sx = x0; sx < x1; sx++) {
        var si = (sy * w + sx) * 4;
        var sr = d[si], sg = d[si + 1], sb = d[si + 2];
        var lum = 0.299 * sr + 0.587 * sg + 0.114 * sb;
        lumas.push(lum);
      }
    }
    var mean = 0;
    for (var li = 0; li < lumas.length; li++) mean += lumas[li];
    mean /= Math.max(1, lumas.length);
    var variance = 0;
    for (var vi = 0; vi < lumas.length; vi++) {
      var dv = lumas[vi] - mean;
      variance += dv * dv;
    }
    var std = Math.sqrt(variance / Math.max(1, lumas.length));
    var thresh = clamp(mean + 0.45 * std, 110, 220);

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
          if (ol > thresh && sat < 0.35) {
            xs.push(xCol);
          }
        }
      }
      if (xs.length >= 12) {
        xs.sort(function (a, b) { return a - b; });
        var p10 = xs[Math.floor(xs.length * 0.12)];
        var p90 = xs[Math.floor(xs.length * 0.88)];
        spans.push({
          bandIdx: bi,
          leftFrac: clamp((p10 - x0) / Math.max(1, x1 - x0), 0.04, 0.44),
          rightFrac: clamp((p90 - x0) / Math.max(1, x1 - x0), 0.56, 0.96)
        });
      }
    }

    var poly;
    if (spans.length >= 2) {
      // Build clean stepped orthogonal rectilinear polygon inside lotBox
      var padX = 48;
      var padYTop = 112;
      var padYBot = 92;
      var availW = lot.w - padX * 2;
      var availH = lot.h - padYTop - padYBot;
      var stepH = availH / spans.length;
      var topPts = [];
      var botPts = [];
      for (var sIdx = 0; sIdx < spans.length; sIdx++) {
        var sp = spans[sIdx];
        var syTop = Math.round(lot.y + padYTop + sIdx * stepH);
        var syBot = Math.round(lot.y + padYTop + (sIdx + 1) * stepH);
        var lx = Math.round(lot.x + padX + sp.leftFrac * availW);
        var rxP = Math.round(lot.x + padX + sp.rightFrac * availW);
        // Right edge going downward
        if (sIdx === 0) topPts.push({ x: lx, y: syTop });
        topPts.push({ x: rxP, y: syTop });
        topPts.push({ x: rxP, y: syBot });
        // Left edge going upward
        botPts.push({ x: lx, y: syBot });
        botPts.push({ x: lx, y: syTop });
      }
      poly = topPts.concat(botPts.reverse());
      // Remove duplicate consecutive points
      poly = poly.filter(function (pt, idx) {
        var prev = poly[(idx - 1 + poly.length) % poly.length];
        return Math.abs(pt.x - prev.x) > 3 || Math.abs(pt.y - prev.y) > 3;
      });
      if (poly.length < 4 || poly.length > 14) {
        poly = makePresetPolygon('stepped', lot);
      }
    } else {
      poly = makePresetPolygon('stepped', lot);
    }

    // Compute polygon bounding box to clamp equipment units cleanly inside
    var minPx = Infinity, maxPx = -Infinity, minPy = Infinity, maxPy = -Infinity;
    poly.forEach(function (pt) {
      if (pt.x < minPx) minPx = pt.x;
      if (pt.x > maxPx) maxPx = pt.x;
      if (pt.y < minPy) minPy = pt.y;
      if (pt.y > maxPy) maxPy = pt.y;
    });

    var units = [];
    if (validClusters.length > 0) {
      validClusters.forEach(function (cl) {
        var ux = clamp(Math.round(lot.x + (cl.cx / w) * lot.w), minPx + 22, maxPx - 22);
        var uy = clamp(Math.round(lot.y + (cl.cy / cropH) * lot.h), minPy + 22, maxPy - 22);
        units.push({ id: uid('eq'), x: ux, y: uy, size: 26 });
      });
    } else {
      units = [
        { id: uid('eq'), x: Math.round((minPx + maxPx) / 2 + 12), y: Math.round(minPy + (maxPy - minPy) * 0.44), size: 26 },
        { id: uid('eq'), x: Math.round((minPx + maxPx) / 2 + 18), y: Math.round(minPy + (maxPy - minPy) * 0.72), size: 26 }
      ];
    }

    return {
      buildingPoly: poly,
      sfrLabelPos: { x: Math.round(minPx + (maxPx - minPx) * 0.36), y: Math.round(minPy + (maxPy - minPy) * 0.22) },
      equipmentUnits: units,
      croppedW: natW,
      croppedH: Math.round(natH * (cropH / h))
    };
  }

  function analyzeSiteImageToPlan(dataUrl, meta) {
    var m = meta || {};
    var basePatch = {
      jobId: String(m.jobId || '').trim(),
      homeowner: String(m.homeowner || '').trim(),
      address: String(m.address || '').trim(),
      scope: String(m.scope || '').trim() || 'CHANGEOUT (2) HEAT PUMP PACKAGE UNITS ON ROOF, LIKE FOR LIKE.',
      streetName: extractStreetName(m.address)
    };
    if (!dataUrl) {
      var defLot = clone(DEFAULT_LOT_BOX);
      return Promise.resolve(Object.assign(basePatch, {
        importedImageDataUrl: '',
        importedImageWidth: 0,
        importedImageHeight: 0,
        importedSourceLabel: 'Architectural Template',
        lotBox: defLot,
        buildingPoly: makePresetPolygon('stepped', defLot),
        autoTracedPoly: null,
        sfrLabelPos: { x: defLot.x + 132, y: defLot.y + 192 },
        equipmentUnits: [
          { id: uid('eq'), x: defLot.x + 198, y: defLot.y + 302, size: 26 },
          { id: uid('eq'), x: defLot.x + 206, y: defLot.y + 408, size: 26 }
        ]
      }));
    }

    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var traced = getAutoTraceFromImage(img);
        resolve(Object.assign(basePatch, {
          importedImageDataUrl: dataUrl,
          importedImageWidth: img.naturalWidth || img.width || 0,
          importedImageHeight: img.naturalHeight || img.height || 0,
          importedSourceLabel: String(m.sourceLabel || 'Imported Site Photo'),
          lotBox: clone(DEFAULT_LOT_BOX),
          buildingPoly: traced.buildingPoly,
          autoTracedPoly: clone(traced.buildingPoly),
          sfrLabelPos: traced.sfrLabelPos,
          equipmentUnits: traced.equipmentUnits
        }));
      };
      img.onerror = function () {
        var defLot = clone(DEFAULT_LOT_BOX);
        resolve(Object.assign(basePatch, {
          importedImageDataUrl: dataUrl,
          importedSourceLabel: String(m.sourceLabel || 'Imported Image (Fallback Template)'),
          lotBox: defLot,
          buildingPoly: makePresetPolygon('stepped', defLot),
          autoTracedPoly: null
        }));
      };
      img.src = dataUrl;
    });
  }

  function wrapTextLines(ctx, text, maxWidth) {
    var words = String(text || '').split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    var lines = [];
    var cur = words[0];
    for (var i = 1; i < words.length; i++) {
      var test = cur + ' ' + words[i];
      if (ctx.measureText(test).width <= maxWidth) {
        cur = test;
      } else {
        lines.push(cur);
        cur = words[i];
      }
    }
    lines.push(cur);
    return lines;
  }

  function drawArrowLine(ctx, x1, y1, x2, y2, headLen) {
    var len = headLen || 10;
    var angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - len * Math.cos(angle - Math.PI / 6), y2 - len * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - len * Math.cos(angle + Math.PI / 6), y2 - len * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  }

  function drawNorthArrow(ctx, cx, cy, angleDeg) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((Number(angleDeg) || 0) * Math.PI / 180);
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#000000';
    ctx.lineWidth = 2.2;

    // Main shaft
    ctx.beginPath();
    ctx.moveTo(0, 34);
    ctx.lineTo(0, -34);
    ctx.stroke();

    // Solid pointed arrowhead
    ctx.beginPath();
    ctx.moveTo(0, -40);
    ctx.lineTo(-9, -16);
    ctx.lineTo(0, -21);
    ctx.lineTo(9, -16);
    ctx.closePath();
    ctx.fill();

    // 4 feathered tail fins
    for (var i = 0; i < 4; i++) {
      var fy = 12 + i * 6;
      ctx.beginPath();
      ctx.moveTo(0, fy);
      ctx.lineTo(-8, fy + 6);
      ctx.moveTo(0, fy);
      ctx.lineTo(8, fy + 6);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx - 22, cy + 28);
    ctx.restore();
  }

  function computeAutoSetbacks(st) {
    var lot = st.lotBox || DEFAULT_LOT_BOX;
    var units = Array.isArray(st.equipmentUnits) ? st.equipmentUnits : [];
    var lotW = Math.max(10, Number(st.lotWidthFt) || 65);
    var lotD = Math.max(20, Number(st.lotDepthFt) || 130);
    if (!units.length) {
      return { rearFt: 0, frontFt: 0, leftFt: 0, rightFt: 0, rearU: null, frontU: null, leftU: null, rightU: null };
    }
    var rearU = units[0], frontU = units[0], leftU = units[0], rightU = units[0];
    units.forEach(function (u) {
      if (u.y < rearU.y) rearU = u;
      if (u.y > frontU.y) frontU = u;
      if (u.x < leftU.x) leftU = u;
      if (u.x > rightU.x) rightU = u;
    });
    return {
      rearU: rearU,
      frontU: frontU,
      leftU: leftU,
      rightU: rightU,
      rearFt: Math.max(0, Math.round(((rearU.y - lot.y) / lot.h) * lotD)),
      frontFt: Math.max(0, Math.round(((lot.y + lot.h - frontU.y) / lot.h) * lotD)),
      leftFt: Math.max(0, Math.round(((leftU.x - lot.x) / lot.w) * lotW)),
      rightFt: Math.max(0, Math.round(((lot.x + lot.w - rightU.x) / lot.w) * lotW))
    };
  }

  function renderSitePlanCanvas(canvas, st, opts) {
    if (!canvas || !st) return;
    var cfg = opts || {};
    var forPdf = Boolean(cfg.forPdf);
    var ctx = canvas.getContext('2d');
    var scale = canvas.width / PAGE_W;

    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // Pure white architectural sheet
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    var lot = st.lotBox || DEFAULT_LOT_BOX;

    // Optional faint satellite photo underlay inside lotBox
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
        var uScale = Number(st.underlayScale) || 1;
        var drawW = lot.w * uScale;
        var drawH = lot.h * uScale;
        ctx.drawImage(
          cachedUnderlayImg,
          lot.x + (lot.w - drawW) / 2 + (Number(st.underlayOffsetX) || 0),
          lot.y + (lot.h - drawH) / 2 + (Number(st.underlayOffsetY) || 0),
          drawW,
          drawH
        );
        ctx.restore();
      }
    }

    // Header block (top-left, architectural sans-serif)
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '18px Arial, Helvetica, sans-serif';
    var jobTxt = st.jobId ? ('JOB ID #' + String(st.jobId).replace(/^#+/, '')) : 'JOB ID #______';
    ctx.fillText(jobTxt, 100, 96);

    var ownerAddr = [st.homeowner ? String(st.homeowner).toUpperCase() : '', st.address || ''].filter(Boolean).join(' - ') || 'HOMEOWNER - PROPERTY ADDRESS';
    var ownerLines = wrapTextLines(ctx, ownerAddr, 660);
    var curY = 136;
    ownerLines.slice(0, 2).forEach(function (ln) {
      ctx.fillText(ln, 100, curY);
      curY += 24;
    });

    curY += 16;
    var scopeLines = wrapTextLines(ctx, 'SCOPE: ' + (st.scope || '').toUpperCase(), 660);
    scopeLines.slice(0, 3).forEach(function (ln) {
      ctx.fillText(ln, 100, curY);
      curY += 24;
    });

    // Lot Property Line rectangle
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(lot.x, lot.y, lot.w, lot.h);

    ctx.fillStyle = '#000000';
    ctx.font = '16px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('REAR PL', lot.x - 10, lot.y - 24);
    ctx.fillText('FRONT PL', lot.x - 16, lot.y + lot.h + 12);
    ctx.textAlign = 'right';
    ctx.fillText('SIDE PL', lot.x - 14, lot.y + lot.h - 46);
    ctx.textAlign = 'left';
    ctx.fillText('SIDE PL', lot.x + lot.w + 14, lot.y + lot.h - 46);

    // Building footprint polygon
    var poly = Array.isArray(st.buildingPoly) ? st.buildingPoly : [];
    if (poly.length >= 3) {
      ctx.beginPath();
      ctx.moveTo(poly[0].x, poly[0].y);
      for (var i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
      ctx.closePath();
      if (!st.showUnderlay || forPdf && !st.includeUnderlayInPdf) {
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // SFR label
    var sfrPos = st.sfrLabelPos || { x: lot.x + 132, y: lot.y + 192 };
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 17px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.buildingLabel || 'SFR', sfrPos.x, sfrPos.y);

    // Automatic Setback Dimension Arrows (4 sides)
    var sb = computeAutoSetbacks(st);
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#000000';
    ctx.lineWidth = 1.5;
    ctx.font = '16px Arial, Helvetica, sans-serif';

    var rearLabel = String(st.overrideRearFt || '').trim() ? (String(st.overrideRearFt).trim().replace(/\s*FT$/i, '') + ' FT') : (sb.rearFt + ' FT');
    var frontLabel = String(st.overrideFrontFt || '').trim() ? (String(st.overrideFrontFt).trim().replace(/\s*FT$/i, '') + ' FT') : (sb.frontFt + ' FT');
    var leftLabel = String(st.overrideLeftFt || '').trim() ? (String(st.overrideLeftFt).trim().replace(/\s*FT$/i, '') + ' FT') : (sb.leftFt + ' FT');
    var rightLabel = String(st.overrideRightFt || '').trim() ? (String(st.overrideRightFt).trim().replace(/\s*FT$/i, '') + ' FT') : (sb.rightFt + ' FT');

    if (sb.rearU) {
      drawArrowLine(ctx, sb.rearU.x, sb.rearU.y - (sb.rearU.size / 2), sb.rearU.x, lot.y + 2, 9);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(rearLabel, sb.rearU.x + 10, lot.y + 20);
    }
    if (sb.frontU) {
      drawArrowLine(ctx, sb.frontU.x, sb.frontU.y + (sb.frontU.size / 2), sb.frontU.x, lot.y + lot.h - 2, 9);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(frontLabel, sb.frontU.x + 10, lot.y + lot.h - 18);
    }
    if (sb.leftU) {
      drawArrowLine(ctx, sb.leftU.x - (sb.leftU.size / 2), sb.leftU.y, lot.x + 2, sb.leftU.y, 9);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(leftLabel, lot.x + 8, sb.leftU.y + 10);
    }
    if (sb.rightU) {
      drawArrowLine(ctx, sb.rightU.x + (sb.rightU.size / 2), sb.rightU.y, lot.x + lot.w - 2, sb.rightU.y, 9);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText(rightLabel, lot.x + lot.w - 8, sb.rightU.y + 10);
    }

    // Callout leader lines + equipment squares + label
    var units = Array.isArray(st.equipmentUnits) ? st.equipmentUnits : [];
    var cp = st.calloutPos || { x: 615, y: 560 };
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.0;
    units.forEach(function (u) {
      ctx.beginPath();
      ctx.moveTo(u.x, u.y);
      ctx.lineTo(cp.x - 8, cp.y + 14);
      ctx.stroke();
    });

    units.forEach(function (u) {
      var sz = Number(u.size) || 26;
      ctx.fillStyle = '#000000';
      ctx.fillRect(u.x - sz / 2, u.y - sz / 2, sz, sz);
    });

    ctx.fillStyle = '#000000';
    ctx.font = '16px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    var eqLines = wrapTextLines(ctx, String(st.equipmentLabel || '(2) HEAT PUMP PACKAGE UNITS').toUpperCase(), 195);
    eqLines.forEach(function (ln, idx) {
      ctx.fillText(ln, cp.x, cp.y + idx * 21);
    });

    // Bottom street curb parallel lines + centered street name
    var stTopY = lot.y + lot.h + 48;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(lot.x, stTopY);
    ctx.lineTo(lot.x + lot.w, stTopY);
    ctx.moveTo(lot.x, stTopY + 34);
    ctx.lineTo(lot.x + lot.w, stTopY + 34);
    ctx.stroke();

    ctx.fillStyle = '#000000';
    ctx.font = '16px Arial, Helvetica, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(st.streetName || 'STREET NAME').toUpperCase(), lot.x + lot.w / 2, stTopY + 17);

    // Feathered North Arrow (bottom-right)
    drawNorthArrow(ctx, 682, 922, st.northAngleDeg);

    // Custom drawn user items (lines, dimensions, freehand, text)
    (st.customItems || []).forEach(function (it) {
      ctx.save();
      ctx.strokeStyle = it.color || '#000000';
      ctx.fillStyle = it.color || '#000000';
      if (it.type === 'line') {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(it.x1, it.y1);
        ctx.lineTo(it.x2, it.y2);
        ctx.stroke();
      } else if (it.type === 'dim') {
        ctx.lineWidth = 1.6;
        drawArrowLine(ctx, it.x1, it.y1, it.x2, it.y2, 8);
        drawArrowLine(ctx, it.x2, it.y2, it.x1, it.y1, 8);
        var mx = (it.x1 + it.x2) / 2;
        var my = (it.y1 + it.y2) / 2;
        ctx.font = 'bold 14px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(mx - 28, my - 10, 56, 20);
        ctx.fillStyle = '#000000';
        ctx.fillText(it.label || '10 FT', mx, my + 4);
      } else if (it.type === 'freehand' && Array.isArray(it.points) && it.points.length > 1) {
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(it.points[0].x, it.points[0].y);
        for (var fp = 1; fp < it.points.length; fp++) {
          ctx.lineTo(it.points[fp].x, it.points[fp].y);
        }
        ctx.stroke();
      } else if (it.type === 'text') {
        ctx.font = 'bold 15px Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(it.text || 'Note', it.x, it.y);
      }
      ctx.restore();
    });

    // Interactive blue handles when editing on screen (hidden on PDF export)
    if (!forPdf) {
      poly.forEach(function (pt, idx) {
        var isSel = st.selectedRef && st.selectedRef.kind === 'vertex' && st.selectedRef.index === idx;
        ctx.fillStyle = isSel ? '#dc2626' : '#2563eb';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isSel ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      units.forEach(function (u, idx) {
        var isSelU = st.selectedRef && st.selectedRef.kind === 'equipment' && st.selectedRef.index === idx;
        ctx.strokeStyle = isSelU ? '#dc2626' : '#2563eb';
        ctx.lineWidth = isSelU ? 2.5 : 1.5;
        ctx.strokeRect(u.x - u.size / 2 - 4, u.y - u.size / 2 - 4, u.size + 8, u.size + 8);
      });
      // Callout handle
      ctx.fillStyle = (st.selectedRef && st.selectedRef.kind === 'callout') ? '#dc2626' : '#0284c7';
      ctx.fillRect(cp.x - 10, cp.y + 8, 8, 8);
      // SFR handle
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.4)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sfrPos.x - 24, sfrPos.y - 12, 48, 24);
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
    var jId = String(sitePlanState.jobId || 'draft').replace(/[^a-zA-Z0-9_-]+/g, '');
    sitePlanState.lastGeneratedFilename = 'site-plan-' + (jId || 'draft') + '.pdf';
    return bytes;
  }

  function pointInPoly(pt, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i].x, yi = poly[i].y;
      var xj = poly[j].x, yj = poly[j].y;
      var intersect = ((yi > pt.y) !== (yj > pt.y)) && (pt.x < (xj - xi) * (pt.y - yi) / ((yj - yi) || 0.0001) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function distPtToSeg(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    var t = len2 ? clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1) : 0;
    var cx = x1 + t * dx, cy = y1 + t * dy;
    return Math.hypot(px - cx, py - cy);
  }

  function getCanvasLogicalCoords(canvas, ev) {
    var rect = canvas.getBoundingClientRect();
    var sx = PAGE_W / Math.max(1, rect.width);
    var sy = PAGE_H / Math.max(1, rect.height);
    return {
      x: Math.round((ev.clientX - rect.left) * sx),
      y: Math.round((ev.clientY - rect.top) * sy)
    };
  }

  function redrawSpModalCanvas() {
    var canvas = document.getElementById('ws-sp-canvas');
    if (canvas) renderSitePlanCanvas(canvas, sitePlanState, { forPdf: false });
  }

  function notifySitePlanAttached() {
    if (Solari.Views && Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) {
      Solari.Views.Workspace.setPaDraftState({
        sitePlanReady: true,
        sitePlanFileName: sitePlanState.lastGeneratedFilename || 'site-plan.pdf'
      });
    }
    if (spModalOpts && typeof spModalOpts.onAttached === 'function') {
      spModalOpts.onAttached({
        fileName: sitePlanState.lastGeneratedFilename,
        bytes: sitePlanState.lastGeneratedPdfBytes
      });
    }
  }

  function buildSitePlanModalHtml() {
    var st = sitePlanState;
    var tools = [
      ['select', '↖ Select / Move'],
      ['equipment', '■ Add Unit'],
      ['dim', '↔ Dimension'],
      ['line', '／ Line'],
      ['freehand', '✏ Freehand'],
      ['text', 'T Text']
    ];
    return '<div id="ws-siteplan-modal-root" class="sp-modal-shell">' +
      '<div class="sp-toolbar">' +
        '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">' +
          tools.map(function (t) {
            return '<button type="button" class="btn btn-xs ' + (st.tool === t[0] ? 'btn-primary' : 'btn-secondary') + '" data-sp-tool="' + t[0] + '">' + esc(t[1]) + '</button>';
          }).join('') +
        '</div>' +
        '<div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">' +
          '<span class="muted" style="font-size:11px;">Footprint:</span>' +
          (st.autoTracedPoly ? '<button type="button" class="btn btn-secondary btn-xs" data-sp-preset="auto">Auto-Traced</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-xs" data-sp-preset="stepped">Stepped SFR</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-sp-preset="l-shape">L-Shape</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-sp-preset="rect">Rectangle</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-undo">↩ Undo</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-redo">↪ Redo</button>' +
          '<button type="button" class="btn btn-secondary btn-xs danger-text" id="ws-sp-del">🗑 Delete</button>' +
        '</div>' +
      '</div>' +
      '<div class="sp-modal-layout">' +
        '<div class="sp-canvas-stage">' +
          '<canvas id="ws-sp-canvas" width="850" height="1100" class="sp-canvas"></canvas>' +
          '<div class="muted" style="font-size:11px; margin-top:6px;">Tip: Drag blue corner dots to reshape SFR, drag inside building to shift, double-click an edge to add a corner, or drag black squares / callout label.</div>' +
        '</div>' +
        '<div class="sp-props-panel">' +
          '<div class="sp-prop-group">' +
            '<div class="sp-prop-title">Plan Header</div>' +
            '<label class="form-label">Job ID</label><input id="ws-sp-job" class="input tabular" type="text" value="' + esc(st.jobId) + '" placeholder="2280961" />' +
            '<label class="form-label">Homeowner Name</label><input id="ws-sp-owner" class="input" type="text" value="' + esc(st.homeowner) + '" placeholder="STEVEN CHEN" />' +
            '<label class="form-label">Property Address</label><input id="ws-sp-address" class="input" type="text" value="' + esc(st.address) + '" placeholder="1045 23rd Street, Santa Monica, CA, 90403" />' +
            '<label class="form-label">Scope of Work</label><textarea id="ws-sp-scope" class="input" rows="2">' + esc(st.scope) + '</textarea>' +
          '</div>' +
          '<div class="sp-prop-group">' +
            '<div class="sp-prop-title">Labels &amp; Street</div>' +
            '<label class="form-label">Street Name</label><input id="ws-sp-street" class="input" type="text" value="' + esc(st.streetName) + '" />' +
            '<label class="form-label">Building Label</label><input id="ws-sp-bldg-lbl" class="input" type="text" value="' + esc(st.buildingLabel) + '" />' +
            '<label class="form-label">Equipment Callout</label><textarea id="ws-sp-eq-lbl" class="input" rows="2">' + esc(st.equipmentLabel) + '</textarea>' +
          '</div>' +
          '<div class="sp-prop-group">' +
            '<div class="sp-prop-title">Lot &amp; Setback Dimensions (FT)</div>' +
            '<div class="grid-2" style="gap:6px;">' +
              '<div><label class="form-label">Lot Width</label><input id="ws-sp-lot-w" class="input tabular" type="number" value="' + esc(st.lotWidthFt) + '" /></div>' +
              '<div><label class="form-label">Lot Depth</label><input id="ws-sp-lot-d" class="input tabular" type="number" value="' + esc(st.lotDepthFt) + '" /></div>' +
            '</div>' +
            '<div class="grid-2" style="gap:6px;">' +
              '<div><label class="form-label">Rear Override</label><input id="ws-sp-ov-rear" class="input tabular" type="text" value="' + esc(st.overrideRearFt) + '" placeholder="Auto" /></div>' +
              '<div><label class="form-label">Front Override</label><input id="ws-sp-ov-front" class="input tabular" type="text" value="' + esc(st.overrideFrontFt) + '" placeholder="Auto" /></div>' +
            '</div>' +
            '<div class="grid-2" style="gap:6px;">' +
              '<div><label class="form-label">Left Override</label><input id="ws-sp-ov-left" class="input tabular" type="text" value="' + esc(st.overrideLeftFt) + '" placeholder="Auto" /></div>' +
              '<div><label class="form-label">Right Override</label><input id="ws-sp-ov-right" class="input tabular" type="text" value="' + esc(st.overrideRightFt) + '" placeholder="Auto" /></div>' +
            '</div>' +
            '<label class="form-label">North Arrow Angle (<span id="ws-sp-north-val">' + esc(st.northAngleDeg) + '</span>°)</label>' +
            '<input id="ws-sp-north" type="range" min="-180" max="180" value="' + esc(st.northAngleDeg) + '" style="width:100%;" />' +
          '</div>' +
          (st.importedImageDataUrl
            ? '<div class="sp-prop-group">' +
                '<div class="sp-prop-title">Photo Underlay (' + esc(st.importedSourceLabel || 'Imported') + ')</div>' +
                '<label style="display:flex; align-items:center; gap:6px; font-size:12px; cursor:pointer;"><input id="ws-sp-show-underlay" type="checkbox"' + (st.showUnderlay ? ' checked' : '') + ' /><span>Show satellite photo underlay</span></label>' +
                '<label class="form-label">Opacity</label><input id="ws-sp-underlay-op" type="range" min="10" max="85" value="' + Math.round((st.underlayOpacity || 0.32) * 100) + '" style="width:100%;" />' +
                '<label style="display:flex; align-items:center; gap:6px; font-size:12px; cursor:pointer;"><input id="ws-sp-pdf-underlay" type="checkbox"' + (st.includeUnderlayInPdf ? ' checked' : '') + ' /><span>Include photo underlay in PDF</span></label>' +
              '</div>'
            : '') +
        '</div>' +
      '</div>' +
      '<div class="sp-footer-bar">' +
        '<span class="muted" style="font-size:11.5px;">Source: <strong>' + esc(st.importedSourceLabel || 'Architectural Template') + '</strong> · Output: US Letter PDF (612 × 792 pt)</span>' +
        '<div style="display:flex; gap:7px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-save-png">🖼 Download PNG</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ws-sp-open-pdf-editor">📄 Open in PDF Editor</button>' +
          '<button type="button" class="btn btn-primary btn-xs" id="ws-sp-save-pdf">💾 Save as PDF</button>' +
          '<button type="button" class="btn btn-emerald btn-xs" id="ws-sp-attach-close">✓ Done &amp; Attach to Job</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function wireSitePlanModalEvents() {
    var root = document.getElementById('ws-siteplan-modal-root');
    var canvas = document.getElementById('ws-sp-canvas');
    if (!root || !canvas) return;

    root.querySelectorAll('[data-sp-tool]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        sitePlanState.tool = btn.getAttribute('data-sp-tool') || 'select';
        root.querySelectorAll('[data-sp-tool]').forEach(function (b) {
          b.className = 'btn btn-xs ' + (b.getAttribute('data-sp-tool') === sitePlanState.tool ? 'btn-primary' : 'btn-secondary');
        });
      });
    });

    root.querySelectorAll('[data-sp-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var preset = btn.getAttribute('data-sp-preset');
        pushSpHistory();
        if (preset === 'auto' && sitePlanState.autoTracedPoly) {
          sitePlanState.buildingPoly = clone(sitePlanState.autoTracedPoly);
        } else {
          sitePlanState.buildingPoly = makePresetPolygon(preset, sitePlanState.lotBox);
        }
        sitePlanState.selectedRef = null;
        redrawSpModalCanvas();
      });
    });

    var undoBtn = document.getElementById('ws-sp-undo');
    if (undoBtn) undoBtn.addEventListener('click', function () {
      if (!sitePlanState.history.length) return;
      sitePlanState.redoStack.push(clone({
        buildingPoly: sitePlanState.buildingPoly,
        sfrLabelPos: sitePlanState.sfrLabelPos,
        equipmentUnits: sitePlanState.equipmentUnits,
        calloutPos: sitePlanState.calloutPos,
        customItems: sitePlanState.customItems,
        buildingLabel: sitePlanState.buildingLabel,
        equipmentLabel: sitePlanState.equipmentLabel,
        overrideRearFt: sitePlanState.overrideRearFt,
        overrideFrontFt: sitePlanState.overrideFrontFt,
        overrideLeftFt: sitePlanState.overrideLeftFt,
        overrideRightFt: sitePlanState.overrideRightFt,
        northAngleDeg: sitePlanState.northAngleDeg
      }));
      applySpSnapshot(sitePlanState.history.pop());
      redrawSpModalCanvas();
    });

    var redoBtn = document.getElementById('ws-sp-redo');
    if (redoBtn) redoBtn.addEventListener('click', function () {
      if (!sitePlanState.redoStack.length) return;
      sitePlanState.history.push(clone({
        buildingPoly: sitePlanState.buildingPoly,
        sfrLabelPos: sitePlanState.sfrLabelPos,
        equipmentUnits: sitePlanState.equipmentUnits,
        calloutPos: sitePlanState.calloutPos,
        customItems: sitePlanState.customItems,
        buildingLabel: sitePlanState.buildingLabel,
        equipmentLabel: sitePlanState.equipmentLabel,
        overrideRearFt: sitePlanState.overrideRearFt,
        overrideFrontFt: sitePlanState.overrideFrontFt,
        overrideLeftFt: sitePlanState.overrideLeftFt,
        overrideRightFt: sitePlanState.overrideRightFt,
        northAngleDeg: sitePlanState.northAngleDeg
      }));
      applySpSnapshot(sitePlanState.redoStack.pop());
      redrawSpModalCanvas();
    });

    var delBtn = document.getElementById('ws-sp-del');
    if (delBtn) delBtn.addEventListener('click', function () {
      var ref = sitePlanState.selectedRef;
      if (!ref) return Solari.UI.showToast('Click an item on the drawing first to delete it.');
      pushSpHistory();
      if (ref.kind === 'equipment') {
        sitePlanState.equipmentUnits.splice(ref.index, 1);
      } else if (ref.kind === 'vertex' && sitePlanState.buildingPoly.length > 3) {
        sitePlanState.buildingPoly.splice(ref.index, 1);
      } else if (ref.kind === 'custom') {
        sitePlanState.customItems = sitePlanState.customItems.filter(function (c) { return c.id !== ref.id; });
      }
      sitePlanState.selectedRef = null;
      redrawSpModalCanvas();
    });

    function bindInput(id, key, transform) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', function () {
        var val = transform ? transform(el.value) : el.value;
        sitePlanState[key] = val;
        if (id === 'ws-sp-address' && !document.activeElement.id.startsWith('ws-sp-street')) {
          var stEl = document.getElementById('ws-sp-street');
          if (stEl) {
            sitePlanState.streetName = extractStreetName(el.value);
            stEl.value = sitePlanState.streetName;
          }
        }
        if (id === 'ws-sp-north') {
          var nv = document.getElementById('ws-sp-north-val');
          if (nv) nv.textContent = String(val);
        }
        redrawSpModalCanvas();
      });
    }
    bindInput('ws-sp-job', 'jobId');
    bindInput('ws-sp-owner', 'homeowner');
    bindInput('ws-sp-address', 'address');
    bindInput('ws-sp-scope', 'scope');
    bindInput('ws-sp-street', 'streetName');
    bindInput('ws-sp-bldg-lbl', 'buildingLabel');
    bindInput('ws-sp-eq-lbl', 'equipmentLabel');
    bindInput('ws-sp-lot-w', 'lotWidthFt', Number);
    bindInput('ws-sp-lot-d', 'lotDepthFt', Number);
    bindInput('ws-sp-ov-rear', 'overrideRearFt');
    bindInput('ws-sp-ov-front', 'overrideFrontFt');
    bindInput('ws-sp-ov-left', 'overrideLeftFt');
    bindInput('ws-sp-ov-right', 'overrideRightFt');
    bindInput('ws-sp-north', 'northAngleDeg', Number);

    var showUl = document.getElementById('ws-sp-show-underlay');
    if (showUl) showUl.addEventListener('change', function () {
      sitePlanState.showUnderlay = Boolean(showUl.checked);
      redrawSpModalCanvas();
    });
    var ulOp = document.getElementById('ws-sp-underlay-op');
    if (ulOp) ulOp.addEventListener('input', function () {
      sitePlanState.underlayOpacity = clamp(Number(ulOp.value) / 100, 0.05, 0.9);
      redrawSpModalCanvas();
    });
    var pdfUl = document.getElementById('ws-sp-pdf-underlay');
    if (pdfUl) pdfUl.addEventListener('change', function () {
      sitePlanState.includeUnderlayInPdf = Boolean(pdfUl.checked);
    });

    // Canvas pointer interactions
    canvas.addEventListener('mousedown', function (ev) {
      var pt = getCanvasLogicalCoords(canvas, ev);
      var tool = sitePlanState.tool || 'select';

      if (tool === 'equipment') {
        pushSpHistory();
        sitePlanState.equipmentUnits.push({ id: uid('eq'), x: pt.x, y: pt.y, size: 26 });
        sitePlanState.selectedRef = { kind: 'equipment', index: sitePlanState.equipmentUnits.length - 1 };
        redrawSpModalCanvas();
        return;
      }
      if (tool === 'text') {
        var txt = global.prompt('Enter annotation text for site plan:', 'NOTE');
        if (txt && txt.trim()) {
          pushSpHistory();
          var newId = uid('txt');
          sitePlanState.customItems.push({ id: newId, type: 'text', x: pt.x, y: pt.y, text: txt.trim(), color: '#000000' });
          sitePlanState.selectedRef = { kind: 'custom', id: newId };
          redrawSpModalCanvas();
        }
        return;
      }
      if (tool === 'line' || tool === 'dim') {
        pushSpHistory();
        var item = { id: uid(tool), type: tool, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, label: tool === 'dim' ? '10 FT' : '', color: '#000000' };
        sitePlanState.customItems.push(item);
        sitePlanState.selectedRef = { kind: 'custom', id: item.id };
        spDrag = { mode: 'draw-shape', item: item };
        redrawSpModalCanvas();
        return;
      }
      if (tool === 'freehand') {
        pushSpHistory();
        var fh = { id: uid('fh'), type: 'freehand', points: [{ x: pt.x, y: pt.y }], color: '#000000' };
        sitePlanState.customItems.push(fh);
        sitePlanState.selectedRef = { kind: 'custom', id: fh.id };
        spDrag = { mode: 'draw-freehand', item: fh };
        redrawSpModalCanvas();
        return;
      }

      // Select mode hit testing
      // 1. Callout handle / label
      var cp = sitePlanState.calloutPos || { x: 615, y: 560 };
      if (pt.x >= cp.x - 16 && pt.x <= cp.x + 170 && pt.y >= cp.y - 6 && pt.y <= cp.y + 52) {
        pushSpHistory();
        sitePlanState.selectedRef = { kind: 'callout' };
        spDrag = { mode: 'callout', offX: pt.x - cp.x, offY: pt.y - cp.y };
        redrawSpModalCanvas();
        return;
      }
      // 2. Equipment units
      for (var ui = sitePlanState.equipmentUnits.length - 1; ui >= 0; ui--) {
        var u = sitePlanState.equipmentUnits[ui];
        if (Math.abs(pt.x - u.x) <= u.size / 2 + 8 && Math.abs(pt.y - u.y) <= u.size / 2 + 8) {
          pushSpHistory();
          sitePlanState.selectedRef = { kind: 'equipment', index: ui };
          spDrag = { mode: 'equipment', index: ui, offX: pt.x - u.x, offY: pt.y - u.y };
          redrawSpModalCanvas();
          return;
        }
      }
      // 3. Building vertices
      for (var vi = 0; vi < sitePlanState.buildingPoly.length; vi++) {
        var vp = sitePlanState.buildingPoly[vi];
        if (Math.hypot(pt.x - vp.x, pt.y - vp.y) <= 10) {
          pushSpHistory();
          sitePlanState.selectedRef = { kind: 'vertex', index: vi };
          spDrag = { mode: 'vertex', index: vi };
          redrawSpModalCanvas();
          return;
        }
      }
      // 4. SFR Label
      var sl = sitePlanState.sfrLabelPos || { x: 360, y: 485 };
      if (Math.abs(pt.x - sl.x) <= 28 && Math.abs(pt.y - sl.y) <= 16) {
        pushSpHistory();
        sitePlanState.selectedRef = { kind: 'sfrLabel' };
        spDrag = { mode: 'sfrLabel', offX: pt.x - sl.x, offY: pt.y - sl.y };
        redrawSpModalCanvas();
        return;
      }
      // 5. Custom items
      for (var ci = sitePlanState.customItems.length - 1; ci >= 0; ci--) {
        var cit = sitePlanState.customItems[ci];
        if (cit.type === 'text' && pt.x >= cit.x - 4 && pt.x <= cit.x + 120 && pt.y >= cit.y - 4 && pt.y <= cit.y + 24) {
          pushSpHistory();
          sitePlanState.selectedRef = { kind: 'custom', id: cit.id };
          spDrag = { mode: 'custom-text', item: cit, offX: pt.x - cit.x, offY: pt.y - cit.y };
          redrawSpModalCanvas();
          return;
        }
        if ((cit.type === 'line' || cit.type === 'dim') && distPtToSeg(pt.x, pt.y, cit.x1, cit.y1, cit.x2, cit.y2) <= 10) {
          sitePlanState.selectedRef = { kind: 'custom', id: cit.id };
          redrawSpModalCanvas();
          return;
        }
      }
      // 6. Drag entire building polygon if clicked inside
      if (sitePlanState.buildingPoly.length >= 3 && pointInPoly(pt, sitePlanState.buildingPoly)) {
        pushSpHistory();
        sitePlanState.selectedRef = { kind: 'building' };
        spDrag = { mode: 'building', startPt: pt, origPoly: clone(sitePlanState.buildingPoly), origSfr: clone(sitePlanState.sfrLabelPos) };
        redrawSpModalCanvas();
        return;
      }

      sitePlanState.selectedRef = null;
      redrawSpModalCanvas();
    });

    canvas.addEventListener('mousemove', function (ev) {
      if (!spDrag) return;
      var pt = getCanvasLogicalCoords(canvas, ev);
      if (spDrag.mode === 'vertex') {
        sitePlanState.buildingPoly[spDrag.index] = { x: clamp(pt.x, 40, PAGE_W - 40), y: clamp(pt.y, 40, PAGE_H - 40) };
      } else if (spDrag.mode === 'equipment') {
        sitePlanState.equipmentUnits[spDrag.index].x = clamp(pt.x - spDrag.offX, 40, PAGE_W - 40);
        sitePlanState.equipmentUnits[spDrag.index].y = clamp(pt.y - spDrag.offY, 40, PAGE_H - 40);
      } else if (spDrag.mode === 'callout') {
        sitePlanState.calloutPos = { x: clamp(pt.x - spDrag.offX, 40, PAGE_W - 140), y: clamp(pt.y - spDrag.offY, 40, PAGE_H - 60) };
      } else if (spDrag.mode === 'sfrLabel') {
        sitePlanState.sfrLabelPos = { x: pt.x - spDrag.offX, y: pt.y - spDrag.offY };
      } else if (spDrag.mode === 'building') {
        var dx = pt.x - spDrag.startPt.x;
        var dy = pt.y - spDrag.startPt.y;
        sitePlanState.buildingPoly = spDrag.origPoly.map(function (p) { return { x: p.x + dx, y: p.y + dy }; });
        sitePlanState.sfrLabelPos = { x: spDrag.origSfr.x + dx, y: spDrag.origSfr.y + dy };
      } else if (spDrag.mode === 'custom-text') {
        spDrag.item.x = pt.x - spDrag.offX;
        spDrag.item.y = pt.y - spDrag.offY;
      } else if (spDrag.mode === 'draw-shape') {
        spDrag.item.x2 = pt.x;
        spDrag.item.y2 = pt.y;
        if (spDrag.item.type === 'dim') {
          var lot = sitePlanState.lotBox || DEFAULT_LOT_BOX;
          var ftPerPx = (Number(sitePlanState.lotDepthFt) || 130) / Math.max(1, lot.h);
          var ftVal = Math.max(1, Math.round(Math.hypot(pt.x - spDrag.item.x1, pt.y - spDrag.item.y1) * ftPerPx));
          spDrag.item.label = ftVal + ' FT';
        }
      } else if (spDrag.mode === 'draw-freehand') {
        spDrag.item.points.push({ x: pt.x, y: pt.y });
      }
      redrawSpModalCanvas();
    });

    var endDrag = function () { spDrag = null; };
    canvas.addEventListener('mouseup', endDrag);
    canvas.addEventListener('mouseleave', endDrag);

    canvas.addEventListener('dblclick', function (ev) {
      var pt = getCanvasLogicalCoords(canvas, ev);
      var poly = sitePlanState.buildingPoly || [];
      for (var i = 0; i < poly.length; i++) {
        var p1 = poly[i];
        var p2 = poly[(i + 1) % poly.length];
        if (distPtToSeg(pt.x, pt.y, p1.x, p1.y, p2.x, p2.y) <= 10) {
          pushSpHistory();
          poly.splice(i + 1, 0, { x: pt.x, y: pt.y });
          sitePlanState.selectedRef = { kind: 'vertex', index: i + 1 };
          redrawSpModalCanvas();
          return;
        }
      }
    });

    // Save / Export buttons
    var pngBtn = document.getElementById('ws-sp-save-png');
    if (pngBtn) pngBtn.addEventListener('click', function () {
      var off = document.createElement('canvas');
      off.width = PAGE_W * 2;
      off.height = PAGE_H * 2;
      renderSitePlanCanvas(off, sitePlanState, { forPdf: true });
      var url = off.toDataURL('image/png');
      var a = document.createElement('a');
      a.href = url;
      a.download = 'site-plan-' + (String(sitePlanState.jobId || 'draft').replace(/[^a-zA-Z0-9_-]+/g, '') || 'draft') + '.png';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      Solari.UI.showToast('Downloaded Site Plan PNG.');
    });

    var pdfBtn = document.getElementById('ws-sp-save-pdf');
    if (pdfBtn) pdfBtn.addEventListener('click', function () {
      var bytes = exportSitePlanPdfBytes();
      downloadBytesAsPdf(bytes, sitePlanState.lastGeneratedFilename);
      notifySitePlanAttached();
      Solari.UI.showToast('Saved Site Plan PDF (' + sitePlanState.lastGeneratedFilename + ').');
    });

    var openEdBtn = document.getElementById('ws-sp-open-pdf-editor');
    if (openEdBtn) openEdBtn.addEventListener('click', function () {
      var bytes = exportSitePlanPdfBytes();
      var off = document.createElement('canvas');
      off.width = PAGE_W * 1.25;
      off.height = PAGE_H * 1.25;
      renderSitePlanCanvas(off, sitePlanState, { forPdf: true });
      notifySitePlanAttached();
      openPdfEditorModal({
        bytes: bytes,
        fileName: sitePlanState.lastGeneratedFilename,
        fallbackCanvases: [off]
      });
    });

    var attachBtn = document.getElementById('ws-sp-attach-close');
    if (attachBtn) attachBtn.addEventListener('click', function () {
      exportSitePlanPdfBytes();
      notifySitePlanAttached();
      Solari.UI.closeModal();
      Solari.UI.renderAll();
      Solari.UI.showToast('Site Plan generated & attached (' + sitePlanState.lastGeneratedFilename + ').');
    });
  }

  function openSitePlanModal(meta, opts) {
    spModalOpts = opts || {};
    var m = meta || {};
    var dataUrl = String(m.imageDataUrl || '').trim();
    return analyzeSiteImageToPlan(dataUrl, m).then(function (patch) {
      sitePlanState = Object.assign(createDefaultSitePlanState(), patch);
      if (dataUrl) {
        sitePlanState.showUnderlay = true;
        ensureUnderlayImageLoaded(dataUrl, redrawSpModalCanvas);
      }
      Solari.UI.openModal(
        '📐 Site Plan Generator — Editable Architectural Drawing',
        buildSitePlanModalHtml(),
        { wide: true, xl: true }
      );
      wireSitePlanModalEvents();
      redrawSpModalCanvas();
      return { ok: true, state: sitePlanState };
    });
  }

  // Satellite Auto-Fetch (Nominatim + ArcGIS World Imagery 3x3 stitch)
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
          throw new Error('Address not found on map. Try pasting a Google Maps screenshot instead.');
        }
        var lat = Number(rows[0].lat);
        var lon = Number(rows[0].lon);
        var z = 19;
        var center = latLngToTile(lat, lon, z);
        var stitch = document.createElement('canvas');
        stitch.width = 768;
        stitch.height = 768;
        var sCtx = stitch.getContext('2d');
        var promises = [];
        for (var dy = -1; dy <= 1; dy++) {
          for (var dx = -1; dx <= 1; dx++) {
            (function (ox, oy) {
              promises.push(new Promise(function (resolveTile) {
                var img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = function () {
                  sCtx.drawImage(img, (ox + 1) * 256, (oy + 1) * 256, 256, 256);
                  resolveTile(true);
                };
                img.onerror = function () { resolveTile(false); };
                img.src = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/' + z + '/' + (center.y + oy) + '/' + (center.x + ox);
              }));
            })(dx, dy);
          }
        }
        return Promise.all(promises).then(function (results) {
          if (!results.some(Boolean)) {
            throw new Error('Could not load aerial tiles (blocked or offline). Paste a Google Maps screenshot instead.');
          }
          var crop = document.createElement('canvas');
          crop.width = 600;
          crop.height = 600;
          crop.getContext('2d').drawImage(stitch, 84, 84, 600, 600, 0, 0, 600, 600);
          return crop.toDataURL('image/jpeg', 0.92);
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
    analyzeSiteImageToPlan: analyzeSiteImageToPlan,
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
