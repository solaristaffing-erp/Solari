/* Solari Staffing ERP — Dashboards (Headcount & Attrition, Absenteeism & Undertime, Agent Scorecard) */
(function (global) {
  'use strict';

  var Solari = global.Solari = global.Solari || {};
  Solari.Views = Solari.Views || {};

  var PALETTE = [
    '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444',
    '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#6366f1',
    '#14b8a6', '#eab308', '#a855f7', '#64748b'
  ];

  var MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var dashUi = {
    hcTab: 'headcount',
    hcClient: 'All',
    hcWorkflow: 'All',
    hcDept: 'All',
    hcEmp: 'All',
    absPeriod: 'current-cutoff',
    absClient: 'All',
    absWorkflow: 'All',
    absDept: 'All',
    absEmp: 'All',
    scPeriod: 'current-cutoff',
    scClient: 'All',
    scWorkflow: 'All',
    scSupervisor: 'All'
  };

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isDummyEmployee(emp) {
    if (!emp) return true;
    if (emp.isDummy === true) return true;
    var idLow = String(emp.id || '').trim().toLowerCase();
    var codeUp = String(emp.employeeId || '').trim().toUpperCase();
    if (idLow === 'emp-mxe10j4y-9mrz' || idLow === 'emp-jaypee' || codeUp === 'EMP-2026-0002') return true;
    var nameLow = String(emp.name || '').trim().toLowerCase();
    if (nameLow === 'solari staffing' || nameLow === 'jaypee zapanta' || nameLow === 'dummy user' || nameLow === 'test user') return true;
    var emailLow = String(emp.email || '').trim().toLowerCase();
    if (emailLow === 'zapantajp@gmail.com' || emailLow === 'zapanta.jaypee@gmail.com') return true;
    return false;
  }

  function isSolariForcedInternal(emp) {
    if (!emp) return false;
    var idLow = String(emp.id || '').trim().toLowerCase();
    var emailLow = String(emp.email || '').trim().toLowerCase();
    return idLow === 'emp-mx6tfyfp-pcun' || emailLow === 'jmansueto@solaristaffing.com';
  }

  function isActiveLikeStatus(status) {
    var s = String(status || 'Active').trim().toLowerCase();
    return s === 'active' || s === 'training' || s === 'probationary' || s === 'hired' || s === 'suspended';
  }

  function isSeparatedStatus(status) {
    var s = String(status || '').trim().toLowerCase();
    return s === 'resigned' || s === 'terminated' || s === 'inactive' || s === 'separated';
  }

  function isExecutiveEmployee(emp) {
    if (!emp) return false;
    var roles = Array.isArray(emp.roles)
      ? emp.roles.map(function (r) { return String(r || '').trim().toLowerCase(); })
      : [];
    if (roles.indexOf('executive') !== -1 || roles.indexOf('ceo') !== -1) return true;
    var deptLow = String(emp.department || '').trim().toLowerCase();
    if (deptLow === 'executive' || deptLow === 'executives') return true;
    var roleLow = String(emp.role || '').trim().toLowerCase();
    return /\b(ceo|chief|executive|founder|owner|president|coo|cfo)\b/i.test(roleLow);
  }

  function isClientWorkflowId(wfId) {
    if (!wfId) return false;
    var idLow = String(wfId).trim().toLowerCase();
    if (idLow.indexOf('solari-mgmt-') === 0 || idLow.indexOf('solari-') === 0 || idLow.indexOf('internal-') === 0) return false;
    if (Solari.Store && typeof Solari.Store.isSolariManagementWorkflow === 'function' && Solari.Store.isSolariManagementWorkflow(wfId)) {
      return false;
    }
    return true;
  }

  function normalizeClientLabel(rawClient, emp) {
    if (emp && isSolariForcedInternal(emp)) return 'Solari';
    var c = String(rawClient || '').trim();
    if (!c) return 'Unassigned';
    var low = c.toLowerCase();
    if (low === 'all' || low === 'solari staffing' || low === 'solari management' || low === 'internal' || low === 'solari') {
      return 'Solari';
    }
    return c;
  }

  function isSolariInternalEmployee(emp) {
    if (!emp) return false;
    if (isSolariForcedInternal(emp)) return true;
    var clientNorm = normalizeClientLabel(emp.assignedClient, emp);
    if (clientNorm === 'Solari') return true;
    var deptLow = String(emp.department || '').trim().toLowerCase();
    if (deptLow === 'executive' || deptLow === 'executives') return true;
    var wfs = Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows.filter(Boolean) : [];
    if (wfs.length > 0 && wfs.every(function (wfId) { return !isClientWorkflowId(wfId); })) return true;
    return false;
  }

  function getSolariManagementBucket(emp) {
    var roles = Array.isArray(emp && emp.roles)
      ? emp.roles.map(function (r) { return String(r || '').trim().toLowerCase(); })
      : [];
    var titleLow = String((emp && emp.role) || '').trim().toLowerCase();
    if (isExecutiveEmployee(emp) || roles.indexOf('admin') !== -1) {
      return { key: 'solari-exec', label: 'Solari · Executive' };
    }
    if (roles.indexOf('director') !== -1 || roles.indexOf('manager') !== -1 || /\b(manager|director)\b/i.test(titleLow)) {
      return { key: 'solari-mgr', label: 'Solari · Manager' };
    }
    return { key: 'solari-sup', label: 'Solari · Supervisor' };
  }

  function parseDateKey(raw) {
    if (!raw) return '';
    var str = String(raw).trim();
    var m = str.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    var num = Number(raw);
    if (num > 100000000000) {
      var d = new Date(num);
      if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
    var parsed = new Date(str);
    if (!isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return '';
  }

  function getHireDateKey(emp) {
    if (!emp) return '';
    return parseDateKey(emp.hireDate || emp.activeStartDate || emp.trainingStartDate || emp.startDate || emp.createdAt);
  }

  function getSeparationDateKey(emp) {
    if (!emp || !isSeparatedStatus(emp.status)) return '';
    return parseDateKey(
      emp.resignationDate ||
      emp.separationDate ||
      emp.terminationDate ||
      emp.endDate ||
      emp.offboardedAt ||
      (emp.offboarding && (emp.offboarding.lastDay || emp.offboarding.effectiveDate)) ||
      emp.updatedAt ||
      emp.hireDate
    );
  }

  function getWorkflowNameMap() {
    var map = {};
    var projects = (Solari.Data && Array.isArray(Solari.Data.PROJECTS)) ? Solari.Data.PROJECTS : [];
    var customWfs = [];
    try {
      var st = Solari.Store && Solari.Store.getState ? Solari.Store.getState() : {};
      customWfs = Array.isArray(st.customWorkflows) ? st.customWorkflows : [];
    } catch (e) {}
    projects.concat(customWfs).forEach(function (w) {
      if (w && w.id) map[w.id] = w.name || w.id;
    });
    return map;
  }

  function buildTrailing12Months(tz) {
    var todayKey = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(Date.now(), tz || 'Asia/Manila')
      : new Date().toISOString().slice(0, 10);
    var curY = Number(todayKey.slice(0, 4));
    var curM = Number(todayKey.slice(5, 7)) - 1;
    var months = [];
    for (var i = 11; i >= 0; i--) {
      var dt = new Date(Date.UTC(curY, curM - i, 1));
      var y = dt.getUTCFullYear();
      var m = dt.getUTCMonth();
      var key = y + '-' + String(m + 1).padStart(2, '0');
      var lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      months.push({
        key: key,
        label: MONTH_SHORT[m] + ' ' + y,
        shortLabel: MONTH_SHORT[m] + ' ' + y,
        startKey: key + '-01',
        endKey: key + '-' + String(lastDay).padStart(2, '0'),
        hires: 0,
        separations: 0,
        headcount: 0,
        attritionRate: 0
      });
    }
    return months;
  }

  function toSortedBucketArray(obj) {
    return Object.keys(obj).map(function (k) { return obj[k]; })
      .sort(function (a, b) {
        if (b.count !== a.count) return b.count - a.count;
        return String(a.label).localeCompare(String(b.label));
      })
      .map(function (item, idx) {
        item.color = PALETTE[idx % PALETTE.length];
        return item;
      });
  }

  function resolvePeriodRange(periodId, tz) {
    var zone = tz || 'America/Los_Angeles';
    var nowMs = (Solari.Time && Solari.Time.now) ? Solari.Time.now() : Date.now();
    var todayKey = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(nowMs, zone)
      : new Date(nowMs).toISOString().slice(0, 10);
    var curCo = (Solari.Time && Solari.Time.getCutoffPeriod)
      ? Solari.Time.getCutoffPeriod(nowMs, zone)
      : { startKey: todayKey.slice(0, 7) + '-01', endKey: todayKey, label: todayKey.slice(0, 7) };

    if (periodId === 'prev-cutoff') {
      var prevRefKey = (Solari.Time && Solari.Time.shiftDateKey)
        ? Solari.Time.shiftDateKey(curCo.startKey, -2)
        : curCo.startKey;
      var prevMs = new Date(prevRefKey + 'T12:00:00Z').getTime();
      var prevCo = (Solari.Time && Solari.Time.getCutoffPeriod)
        ? Solari.Time.getCutoffPeriod(prevMs, zone)
        : { startKey: prevRefKey, endKey: curCo.startKey, label: 'Previous Cut-Off' };
      return { id: 'prev-cutoff', startKey: prevCo.startKey, endKey: prevCo.endKey, label: 'Prev Cut-Off (' + prevCo.startKey + ' – ' + prevCo.endKey + ')' };
    }
    if (periodId === 'last-30') {
      var start30 = (Solari.Time && Solari.Time.shiftDateKey)
        ? Solari.Time.shiftDateKey(todayKey, -29)
        : todayKey.slice(0, 7) + '-01';
      return { id: 'last-30', startKey: start30, endKey: todayKey, label: 'Last 30 Days (' + start30 + ' – ' + todayKey + ')' };
    }
    if (periodId === 'mtd') {
      var mtdStart = todayKey.slice(0, 7) + '-01';
      return { id: 'mtd', startKey: mtdStart, endKey: todayKey, label: 'Month to Date (' + mtdStart + ' – ' + todayKey + ')' };
    }
    return { id: 'current-cutoff', startKey: curCo.startKey, endKey: curCo.endKey, label: 'Current Cut-Off (' + curCo.startKey + ' – ' + curCo.endKey + ')' };
  }

  function daysBetweenKeys(a, b) {
    if (!a || !b) return 0;
    var da = new Date(a + 'T00:00:00Z').getTime();
    var db = new Date(b + 'T00:00:00Z').getTime();
    if (isNaN(da) || isNaN(db)) return 0;
    return Math.max(0, Math.round((db - da) / 86400000));
  }

  function exportCsvFile(filename, headers, rows) {
    var csvEsc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var text = [headers.map(csvEsc).join(',')]
      .concat(rows.map(function (r) { return r.map(csvEsc).join(','); }))
      .join('\n');
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // =========================================================================
  // SHARED SVG CHARTS
  // =========================================================================
  function renderDonutSvg(items, totalOverride) {
    var total = totalOverride !== undefined
      ? totalOverride
      : items.reduce(function (acc, it) { return acc + (Number(it.count) || 0); }, 0);
    var size = 148;
    var cx = size / 2;
    var cy = size / 2;
    var r = 52;
    var circ = 2 * Math.PI * r;
    if (!total || !items.length) {
      return '<svg viewBox="0 0 ' + size + ' ' + size + '" class="hc-donut-svg" aria-hidden="true">' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="var(--border)" stroke-width="22" />' +
        '<text x="' + cx + '" y="' + (cy - 1) + '" text-anchor="middle" font-size="22" font-weight="800" fill="var(--text-muted)">0</text>' +
        '<text x="' + cx + '" y="' + (cy + 15) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text-muted)" letter-spacing="0.06em">TOTAL</text>' +
      '</svg>';
    }
    var offset = 0;
    var slices = items.filter(function (it) { return (Number(it.count) || 0) > 0; }).map(function (it) {
      var val = Number(it.count) || 0;
      var frac = val / total;
      var len = Math.max(0.8, frac * circ);
      var dashArr = Math.max(0, len - 1.2) + ' ' + circ;
      var svgSlice = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + esc(it.color) + '" stroke-width="22" stroke-dasharray="' + dashArr + '" stroke-dashoffset="' + (-offset) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')"><title>' + esc(it.label) + ': ' + esc(it.displayCount !== undefined ? it.displayCount : val) + '</title></circle>';
      offset += len;
      return svgSlice;
    }).join('');
    var dispTotal = Number.isInteger(total) ? String(total) : String(Math.round(total * 10) / 10);
    var fontSize = dispTotal.length >= 5 ? 16 : (dispTotal.length >= 4 ? 19 : 22);
    return '<svg viewBox="0 0 ' + size + ' ' + size + '" class="hc-donut-svg" role="img" aria-label="Distribution chart">' +
      slices +
      '<circle cx="' + cx + '" cy="' + cy + '" r="38" fill="var(--surface)" />' +
      '<text x="' + cx + '" y="' + (cy - 1) + '" text-anchor="middle" font-size="' + fontSize + '" font-weight="800" fill="var(--text)">' + esc(dispTotal) + '</text>' +
      '<text x="' + cx + '" y="' + (cy + 15) + '" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text-muted)" letter-spacing="0.06em">TOTAL</text>' +
    '</svg>';
  }

  function renderDonutCard(opts) {
    var colLabel = opts.colLabel || 'Category';
    var valLabel = opts.valLabel || 'Count';
    var items = opts.items || [];
    var kind = opts.kind || '';
    var clickable = opts.clickable !== false && kind;
    var rows = items.length
      ? items.map(function (it) {
          var disp = it.displayCount !== undefined ? it.displayCount : it.count;
          if (clickable) {
            return '<tr class="hc-drill-row" data-action="dash-hc-drill" data-kind="' + esc(kind) + '" data-key="' + esc(it.key) + '">' +
              '<td><span class="hc-dot" style="background:' + esc(it.color) + ';"></span><span class="hc-row-label" title="' + esc(it.label) + '">' + esc(it.label) + '</span></td>' +
              '<td class="hc-row-count tabular">' + esc(disp) + '</td>' +
            '</tr>';
          }
          return '<tr>' +
            '<td><span class="hc-dot" style="background:' + esc(it.color) + ';"></span><span class="hc-row-label" title="' + esc(it.label) + '">' + esc(it.label) + '</span></td>' +
            '<td class="hc-row-count tabular">' + esc(disp) + '</td>' +
          '</tr>';
        }).join('')
      : '<tr><td colspan="2" class="muted" style="text-align:center; padding:18px 8px;">No records</td></tr>';

    return '<div class="card hc-donut-card">' +
      '<div class="hc-card-head">' +
        '<div class="hc-card-title">' + esc(opts.icon || '📊') + ' ' + esc(opts.title) + '</div>' +
        (clickable ? '<span class="hc-card-hint">Click name to view</span>' : '') +
      '</div>' +
      '<div class="hc-donut-body">' +
        '<div class="hc-donut-wrap">' + renderDonutSvg(items) + '</div>' +
        '<div class="hc-mini-table-wrap">' +
          '<table class="hc-mini-table">' +
            '<thead><tr><th>' + esc(colLabel) + '</th><th style="text-align:right;">' + esc(valLabel) + '</th></tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderComboTrendSvg(months) {
    var w = 1040;
    var h = 290;
    var padL = 48;
    var padR = 54;
    var padT = 22;
    var padB = 46;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    var maxBarRaw = 1;
    var maxHcRaw = 1;
    var minHcRaw = Infinity;
    months.forEach(function (m) {
      if (m.hires > maxBarRaw) maxBarRaw = m.hires;
      if (m.separations > maxBarRaw) maxBarRaw = m.separations;
      if (m.headcount > maxHcRaw) maxHcRaw = m.headcount;
      if (m.headcount < minHcRaw) minHcRaw = m.headcount;
    });
    var maxBar = Math.max(4, Math.ceil(maxBarRaw / 4) * 4);
    var minHc = Math.max(0, Math.floor((isFinite(minHcRaw) ? minHcRaw : 0) * 0.85));
    var maxHc = Math.max(minHc + 4, Math.ceil(maxHcRaw * 1.15));
    var hcSpan = Math.max(1, maxHc - minHc);

    var grid = '';
    for (var g = 0; g <= 4; g++) {
      var gy = padT + plotH - (g / 4) * plotH;
      var leftVal = Math.round((g / 4) * maxBar);
      var rightVal = Math.round(minHc + (g / 4) * hcSpan);
      grid += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="var(--border)" stroke-dasharray="3 3" />' +
        '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="11" fill="var(--text-muted)">' + leftVal + '</text>' +
        '<text x="' + (w - padR + 8) + '" y="' + (gy + 4) + '" text-anchor="start" font-size="11" fill="#3b82f6">' + rightVal + '</text>';
    }

    var stepX = plotW / months.length;
    var barW = Math.min(20, Math.max(8, stepX * 0.28));
    var bars = '';
    var pts = [];
    var xLabels = '';

    months.forEach(function (m, idx) {
      var cx = padL + stepX * idx + stepX / 2;
      var hH = (m.hires / maxBar) * plotH;
      var sH = (m.separations / maxBar) * plotH;
      bars += '<rect x="' + (cx - barW - 2) + '" y="' + (padT + plotH - hH) + '" width="' + barW + '" height="' + Math.max(0, hH) + '" rx="2" fill="#10b981"><title>' + esc(m.label) + ' — New Hires: ' + m.hires + '</title></rect>';
      bars += '<rect x="' + (cx + 2) + '" y="' + (padT + plotH - sH) + '" width="' + barW + '" height="' + Math.max(0, sH) + '" rx="2" fill="#ef4444"><title>' + esc(m.label) + ' — Separations: ' + m.separations + '</title></rect>';
      var py = padT + plotH - ((m.headcount - minHc) / hcSpan) * plotH;
      pts.push({ x: cx, y: py, val: m.headcount, label: m.label });
      xLabels += '<text x="' + cx + '" y="' + (padT + plotH + 18) + '" text-anchor="middle" font-size="11" fill="var(--text-muted)">' + esc(m.shortLabel) + '</text>';
    });

    var polyPath = pts.map(function (p, idx) { return (idx === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ');
    var dots = pts.map(function (p) {
      return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4.5" fill="#3b82f6" stroke="var(--surface)" stroke-width="2"><title>' + esc(p.label) + ' — Total Headcount: ' + p.val + '</title></circle>';
    }).join('');

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" class="hc-trend-svg" role="img" aria-label="Monthly hires vs separations and headcount trend">' +
      grid +
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH) + '" stroke="var(--border-strong)" />' +
      bars +
      '<path d="' + polyPath + '" fill="none" stroke="#3b82f6" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />' +
      dots +
      xLabels +
      '<text x="14" y="' + (padT + plotH / 2) + '" text-anchor="middle" font-size="10.5" fill="var(--text-muted)" transform="rotate(-90 14 ' + (padT + plotH / 2) + ')">Hires / Separations</text>' +
      '<text x="' + (w - 12) + '" y="' + (padT + plotH / 2) + '" text-anchor="middle" font-size="10.5" fill="#3b82f6" transform="rotate(90 ' + (w - 12) + ' ' + (padT + plotH / 2) + ')">Total Headcount</text>' +
    '</svg>';
  }

  function renderRateTrendSvg(months, valueKey, colorHex, yLabel, unitSuffix) {
    var w = 1040;
    var h = 250;
    var padL = 52;
    var padR = 26;
    var padT = 22;
    var padB = 42;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var maxV = 5;
    months.forEach(function (m) {
      var v = Number(m[valueKey] || 0);
      if (v > maxV) maxV = v;
    });
    maxV = Math.ceil(maxV * 1.2 / 5) * 5;
    var grid = '';
    for (var g = 0; g <= 4; g++) {
      var gy = padT + plotH - (g / 4) * plotH;
      var val = Math.round((g / 4) * maxV);
      grid += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="var(--border)" stroke-dasharray="3 3" />' +
        '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="11" fill="var(--text-muted)">' + val + unitSuffix + '</text>';
    }
    var stepX = plotW / months.length;
    var barW = Math.min(34, Math.max(12, stepX * 0.45));
    var bars = '';
    var xLabels = '';
    months.forEach(function (m, idx) {
      var v = Number(m[valueKey] || 0);
      var cx = padL + stepX * idx + stepX / 2;
      var bH = (v / Math.max(1, maxV)) * plotH;
      bars += '<rect x="' + (cx - barW / 2) + '" y="' + (padT + plotH - bH) + '" width="' + barW + '" height="' + Math.max(0, bH) + '" rx="3" fill="' + colorHex + '"><title>' + esc(m.label) + ': ' + v.toFixed(1) + unitSuffix + ' (' + m.separations + ' separated)</title></rect>';
      if (v > 0) {
        bars += '<text x="' + cx + '" y="' + Math.max(12, padT + plotH - bH - 5) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text)">' + v.toFixed(1) + unitSuffix + '</text>';
      }
      xLabels += '<text x="' + cx + '" y="' + (padT + plotH + 18) + '" text-anchor="middle" font-size="11" fill="var(--text-muted)">' + esc(m.shortLabel) + '</text>';
    });
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" class="hc-trend-svg" role="img" aria-label="' + esc(yLabel) + '">' +
      grid +
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (w - padR) + '" y2="' + (padT + plotH) + '" stroke="var(--border-strong)" />' +
      bars + xLabels +
    '</svg>';
  }

  // =========================================================================
  // 1. HEADCOUNT & ATTRITION REPORTING
  // =========================================================================
  function computeHeadcountMetrics(state) {
    var allEmps = (state && Array.isArray(state.employees)) ? state.employees.filter(function (e) { return e && !isDummyEmployee(e); }) : [];
    var tz = (state && state.selectedTimezone) || 'Asia/Manila';
    var wfMap = getWorkflowNameMap();
    var months = buildTrailing12Months(tz);
    var windowStart = months[0].startKey;
    var windowEnd = months[months.length - 1].endKey;

    var clientsSet = {};
    var wfsSet = {};
    var deptsSet = {};
    allEmps.forEach(function (e) {
      clientsSet[normalizeClientLabel(e.assignedClient, e)] = true;
    });
    if (dashUi.hcClient !== 'All' && !clientsSet[dashUi.hcClient]) dashUi.hcClient = 'All';
    var clientScoped = allEmps.filter(function (e) {
      return dashUi.hcClient === 'All' || normalizeClientLabel(e.assignedClient, e) === dashUi.hcClient;
    });
    clientScoped.forEach(function (e) {
      if (isSolariInternalEmployee(e)) {
        var sb = getSolariManagementBucket(e);
        wfsSet[sb.key] = sb.label;
      } else {
        var cw = (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).filter(isClientWorkflowId);
        if (!cw.length) {
          wfsSet.__unassigned = 'Unassigned Client Workflow';
        } else {
          cw.forEach(function (wfId) {
            wfsSet[wfId] = wfMap[wfId] || wfId;
          });
        }
      }
    });
    if (dashUi.hcWorkflow !== 'All' && !wfsSet[dashUi.hcWorkflow]) dashUi.hcWorkflow = 'All';
    var wfScoped = clientScoped.filter(function (e) {
      if (dashUi.hcWorkflow === 'All') return true;
      if (isSolariInternalEmployee(e)) return getSolariManagementBucket(e).key === dashUi.hcWorkflow;
      var cw = (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).filter(isClientWorkflowId);
      if (dashUi.hcWorkflow === '__unassigned') return cw.length === 0;
      return cw.indexOf(dashUi.hcWorkflow) !== -1;
    });
    wfScoped.forEach(function (e) {
      deptsSet[String(e.department || 'Unassigned').trim() || 'Unassigned'] = true;
    });
    if (dashUi.hcDept !== 'All' && !deptsSet[dashUi.hcDept]) dashUi.hcDept = 'All';
    var deptScoped = wfScoped.filter(function (e) {
      return dashUi.hcDept === 'All' || (String(e.department || 'Unassigned').trim() || 'Unassigned') === dashUi.hcDept;
    });
    if (dashUi.hcEmp !== 'All' && !deptScoped.some(function (e) { return e.id === dashUi.hcEmp; })) dashUi.hcEmp = 'All';

    var employees = deptScoped.filter(function (e) {
      return dashUi.hcEmp === 'All' || e.id === dashUi.hcEmp;
    });

    var activeEmps = employees.filter(function (e) { return isActiveLikeStatus(e.status); });
    var totalActive = activeEmps.length;

    var deptBuckets = {};
    var clientBuckets = {};
    var wfBuckets = {};

    activeEmps.forEach(function (e) {
      var dept = String(e.department || 'Unassigned').trim() || 'Unassigned';
      if (!deptBuckets[dept]) deptBuckets[dept] = { key: dept, label: dept, count: 0, employees: [] };
      deptBuckets[dept].count++;
      deptBuckets[dept].employees.push(e);

      var client = normalizeClientLabel(e.assignedClient, e);
      if (!clientBuckets[client]) clientBuckets[client] = { key: client, label: client, count: 0, employees: [] };
      clientBuckets[client].count++;
      clientBuckets[client].employees.push(e);

      if (isSolariInternalEmployee(e)) {
        var solBucket = getSolariManagementBucket(e);
        if (!wfBuckets[solBucket.key]) wfBuckets[solBucket.key] = { key: solBucket.key, label: solBucket.label, count: 0, employees: [] };
        wfBuckets[solBucket.key].count++;
        wfBuckets[solBucket.key].employees.push(e);
      } else {
        var clientWfs = (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).filter(isClientWorkflowId);
        if (!clientWfs.length) {
          if (!wfBuckets.__unassigned) wfBuckets.__unassigned = { key: '__unassigned', label: 'Unassigned Client Workflow', count: 0, employees: [] };
          wfBuckets.__unassigned.count++;
          wfBuckets.__unassigned.employees.push(e);
        } else {
          var seenWf = {};
          clientWfs.forEach(function (wfId) {
            if (seenWf[wfId]) return;
            seenWf[wfId] = true;
            var label = wfMap[wfId] || wfId;
            if (!wfBuckets[wfId]) wfBuckets[wfId] = { key: wfId, label: label, count: 0, employees: [] };
            wfBuckets[wfId].count++;
            wfBuckets[wfId].employees.push(e);
          });
        }
      }
    });

    var newHires12m = 0;
    var separations12m = 0;
    var sepEmployees = [];

    employees.forEach(function (e) {
      var hk = getHireDateKey(e);
      if (hk && hk >= windowStart && hk <= windowEnd) {
        newHires12m++;
        var hm = months.find(function (x) { return x.key === hk.slice(0, 7); });
        if (hm) hm.hires++;
      }
      var sk = getSeparationDateKey(e);
      if (sk && sk >= windowStart && sk <= windowEnd) {
        separations12m++;
        sepEmployees.push(e);
        var sm = months.find(function (x) { return x.key === sk.slice(0, 7); });
        if (sm) sm.separations++;
      }
    });

    var hcSum = 0;
    var hcCountMonths = 0;
    months.forEach(function (mo) {
      var cnt = 0;
      employees.forEach(function (e) {
        var hk = getHireDateKey(e);
        if (hk && hk > mo.endKey) return;
        var sk = getSeparationDateKey(e);
        if (sk && sk <= mo.endKey) return;
        if (!sk && isSeparatedStatus(e.status)) return;
        cnt++;
      });
      mo.headcount = cnt;
      mo.attritionRate = cnt > 0 ? Math.round((mo.separations / cnt) * 1000) / 10 : 0;
      if (cnt > 0) {
        hcSum += cnt;
        hcCountMonths++;
      }
    });

    var avgHeadcount12m = hcCountMonths > 0 ? (hcSum / hcCountMonths) : totalActive;
    var attritionRate12m = avgHeadcount12m > 0 ? (separations12m / avgHeadcount12m) * 100 : 0;

    // Attrition breakdowns (dummy excluded)
    var typeBuckets = {};
    var attrDeptBuckets = {};
    var tenureBuckets = {
      'lt30': { key: 'lt30', label: '< 30 Days', count: 0, employees: [] },
      '30_90': { key: '30_90', label: '30 – 90 Days', count: 0, employees: [] },
      '90_180': { key: '90_180', label: '90 – 180 Days', count: 0, employees: [] },
      'gt180': { key: 'gt180', label: '180+ Days', count: 0, employees: [] }
    };
    var voluntaryCount = 0;
    var involuntaryCount = 0;

    var separatedAll = employees.filter(function (e) { return isSeparatedStatus(e.status); });
    separatedAll.forEach(function (e) {
      var stLow = String(e.status || '').trim().toLowerCase();
      var typeLbl = stLow === 'resigned' ? 'Voluntary (Resigned)' : (stLow === 'terminated' ? 'Involuntary (Terminated)' : String(e.status || 'Separated'));
      if (stLow === 'resigned') voluntaryCount++;
      else involuntaryCount++;
      if (!typeBuckets[typeLbl]) typeBuckets[typeLbl] = { key: typeLbl, label: typeLbl, count: 0, employees: [] };
      typeBuckets[typeLbl].count++;
      typeBuckets[typeLbl].employees.push(e);

      var dLbl = String(e.department || 'Unassigned').trim() || 'Unassigned';
      if (!attrDeptBuckets[dLbl]) attrDeptBuckets[dLbl] = { key: dLbl, label: dLbl, count: 0, employees: [] };
      attrDeptBuckets[dLbl].count++;
      attrDeptBuckets[dLbl].employees.push(e);

      var hk = getHireDateKey(e);
      var sk = getSeparationDateKey(e);
      var tenDays = (hk && sk) ? daysBetweenKeys(hk, sk) : 0;
      var tKey = tenDays < 30 ? 'lt30' : (tenDays <= 90 ? '30_90' : (tenDays <= 180 ? '90_180' : 'gt180'));
      tenureBuckets[tKey].count++;
      tenureBuckets[tKey].employees.push(e);
    });

    return {
      totalActive: totalActive,
      newHires12m: newHires12m,
      separations12m: separations12m,
      netGrowth: newHires12m - separations12m,
      byDept: toSortedBucketArray(deptBuckets),
      byClient: toSortedBucketArray(clientBuckets),
      byWorkflow: toSortedBucketArray(wfBuckets),
      months: months,
      wfMap: wfMap,
      filterOptions: {
        clients: Object.keys(clientsSet).sort(),
        wfs: Object.keys(wfsSet).map(function (k) { return { id: k, label: wfsSet[k] }; }).sort(function (a, b) { return a.label.localeCompare(b.label); }),
        depts: Object.keys(deptsSet).sort(),
        emps: deptScoped.slice().sort(function (a, b) { return String(a.name || a.id).localeCompare(String(b.name || b.id)); })
      },
      attrition: {
        avgHeadcount12m: Math.round(avgHeadcount12m * 10) / 10,
        attritionRate12m: Math.round(attritionRate12m * 10) / 10,
        voluntaryCount: voluntaryCount,
        involuntaryCount: involuntaryCount,
        separatedEmployees: separatedAll,
        byType: toSortedBucketArray(typeBuckets),
        byDept: toSortedBucketArray(attrDeptBuckets),
        byTenure: Object.keys(tenureBuckets).map(function (k) { return tenureBuckets[k]; }).filter(function (b) { return b.count > 0; }).map(function (b, idx) {
          b.color = PALETTE[idx % PALETTE.length];
          return b;
        })
      }
    };
  }

  function renderHeadcount(state) {
    var m = computeHeadcountMetrics(state);
    var activeTab = dashUi.hcTab === 'attrition' ? 'attrition' : 'headcount';
    var netPrefix = m.netGrowth > 0 ? '+' : '';
    var netCls = m.netGrowth >= 0 ? 'is-green' : 'is-red';

    var tabBarHtml = '<div class="hc-tabs am-tabs">' +
      '<button type="button" class="am-tab' + (activeTab === 'headcount' ? ' active' : '') + '" data-action="dash-hc-tab" data-tab="headcount">👥 Headcount</button>' +
      '<button type="button" class="am-tab' + (activeTab === 'attrition' ? ' active' : '') + '" data-action="dash-hc-tab" data-tab="attrition">📉 Attrition (' + m.separations12m + ')</button>' +
    '</div>';

    var opts = m.filterOptions;
    var hasHcFilter = dashUi.hcClient !== 'All' || dashUi.hcWorkflow !== 'All' || dashUi.hcDept !== 'All' || dashUi.hcEmp !== 'All';
    var filterBarHtml = '<div class="card dash-filter-bar">' +
      '<label>Client <select id="dash-hc-client" class="select"><option value="All">All Clients</option>' +
        opts.clients.map(function (c) { return '<option value="' + esc(c) + '"' + (dashUi.hcClient === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
      '</select></label>' +
      '<label>Workflow / Role <select id="dash-hc-workflow" class="select"><option value="All">All</option>' +
        opts.wfs.map(function (w) { return '<option value="' + esc(w.id) + '"' + (dashUi.hcWorkflow === w.id ? ' selected' : '') + '>' + esc(w.label) + '</option>'; }).join('') +
      '</select></label>' +
      '<label>Department <select id="dash-hc-dept" class="select"><option value="All">All Departments</option>' +
        opts.depts.map(function (d) { return '<option value="' + esc(d) + '"' + (dashUi.hcDept === d ? ' selected' : '') + '>' + esc(d) + '</option>'; }).join('') +
      '</select></label>' +
      '<label>Employee <select id="dash-hc-emp" class="select"><option value="All">All Employees</option>' +
        opts.emps.map(function (e) { return '<option value="' + esc(e.id) + '"' + (dashUi.hcEmp === e.id ? ' selected' : '') + '>' + esc(e.name || e.id) + '</option>'; }).join('') +
      '</select></label>' +
      (hasHcFilter ? '<button type="button" class="btn btn-secondary btn-xs" data-action="dash-hc-reset-filters">✕ Clear Filters</button>' : '') +
    '</div>';

    var bodyHtml;
    if (activeTab === 'attrition') {
      var att = m.attrition;
      var sepRows = att.separatedEmployees.slice().sort(function (a, b) {
        return getSeparationDateKey(b).localeCompare(getSeparationDateKey(a));
      }).map(function (e) {
        var hk = getHireDateKey(e);
        var sk = getSeparationDateKey(e);
        var tenure = (hk && sk) ? (daysBetweenKeys(hk, sk) + ' days') : '—';
        var reason = e.resignationReason || e.terminationReason || '—';
        return '<tr>' +
          '<td><strong>' + esc(e.name || e.id) + '</strong><div class="muted" style="font-size:11px;">' + esc(e.employeeId || e.id) + '</div></td>' +
          '<td>' + esc(e.department || '—') + '</td>' +
          '<td>' + esc(normalizeClientLabel(e.assignedClient, e)) + '</td>' +
          '<td><span class="status-pill ' + (String(e.status).toLowerCase() === 'resigned' ? 'status-break' : 'status-late') + '" style="font-size:10.5px;">' + esc(e.status || 'Separated') + '</span></td>' +
          '<td class="tabular">' + esc(hk || '—') + '</td>' +
          '<td class="tabular">' + esc(sk || '—') + '</td>' +
          '<td class="tabular">' + esc(tenure) + '</td>' +
          '<td style="max-width:220px; font-size:12px;">' + esc(reason) + '</td>' +
          '<td style="text-align:right;"><button type="button" class="btn btn-secondary btn-xs" data-action="dash-hc-open-emp" data-emp-id="' + esc(e.id) + '">Profile →</button></td>' +
        '</tr>';
      }).join('');

      bodyHtml =
        '<div class="hc-kpi-grid">' +
          '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-red">📉</div><div class="hc-kpi-body"><div class="hc-kpi-val is-red tabular">' + att.attritionRate12m.toFixed(1) + '%</div><div class="hc-kpi-lbl">ATTRITION RATE (12 MO)</div></div></div>' +
          '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-red">🚪</div><div class="hc-kpi-body"><div class="hc-kpi-val is-red tabular">' + m.separations12m + '</div><div class="hc-kpi-lbl">SEPARATIONS (12 MO)</div></div></div>' +
          '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-blue">✋</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + att.voluntaryCount + '</div><div class="hc-kpi-lbl">VOLUNTARY (RESIGNED)</div></div></div>' +
          '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-red">⛔</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + att.involuntaryCount + '</div><div class="hc-kpi-lbl">INVOLUNTARY (TERMINATED)</div></div></div>' +
        '</div>' +
        '<div class="hc-donut-grid">' +
          renderDonutCard({ title: 'Attrition by Type', icon: '🏷️', colLabel: 'Separation Type', valLabel: 'Count', items: att.byType, clickable: false }) +
          renderDonutCard({ title: 'Attrition by Department', icon: '🏢', colLabel: 'Department', valLabel: 'Count', items: att.byDept, clickable: false }) +
          renderDonutCard({ title: 'Attrition by Tenure', icon: '⏳', colLabel: 'Tenure Bucket', valLabel: 'Count', items: att.byTenure, clickable: false }) +
        '</div>' +
        '<div class="card hc-trend-card">' +
          '<div class="hc-card-head" style="margin-bottom:8px;"><div class="hc-card-title">📊 Monthly Attrition Rate (%) — Trailing 12 Months</div><span class="muted" style="font-size:11.5px;">Dummy profiles excluded · Avg Headcount: ' + att.avgHeadcount12m + '</span></div>' +
          '<div class="hc-trend-svg-wrap">' + renderRateTrendSvg(m.months, 'attritionRate', '#ef4444', 'Monthly attrition rate', '%') + '</div>' +
        '</div>' +
        '<div class="card" style="margin:0;">' +
          '<div class="card-header"><h2 class="card-title" style="margin:0;">Separated Employees (' + att.separatedEmployees.length + ')</h2><span class="muted" style="font-size:11.5px;">Excludes dummy/system accounts</span></div>' +
          '<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Department</th><th>Client</th><th>Type</th><th>Hire Date</th><th>Separation Date</th><th>Tenure</th><th>Reason</th><th></th></tr></thead><tbody>' +
            (sepRows || '<tr><td colspan="9" class="empty-state">No separated employees recorded.</td></tr>') +
          '</tbody></table></div>' +
        '</div>';
    } else {
      bodyHtml =
        '<div class="hc-kpi-grid">' +
          '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-blue">👥</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + m.totalActive + '</div><div class="hc-kpi-lbl">TOTAL HEADCOUNT</div></div></div>' +
          '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-green">➕</div><div class="hc-kpi-body"><div class="hc-kpi-val is-green tabular">+' + m.newHires12m + '</div><div class="hc-kpi-lbl">NEW HIRES (12 MO)</div></div></div>' +
          '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-red">➖</div><div class="hc-kpi-body"><div class="hc-kpi-val is-red tabular">-' + m.separations12m + '</div><div class="hc-kpi-lbl">SEPARATIONS (12 MO)</div></div></div>' +
          '<div class="card hc-kpi-card"><div class="hc-kpi-icon ' + (m.netGrowth >= 0 ? 'is-green' : 'is-red') + '">' + (m.netGrowth >= 0 ? '📈' : '📉') + '</div><div class="hc-kpi-body"><div class="hc-kpi-val ' + netCls + ' tabular">' + netPrefix + m.netGrowth + '</div><div class="hc-kpi-lbl">NET GROWTH</div></div></div>' +
        '</div>' +
        '<div class="hc-donut-grid">' +
          renderDonutCard({ title: 'Headcount by Department', icon: '🏢', colLabel: 'Department', valLabel: 'Count', items: m.byDept, kind: 'dept' }) +
          renderDonutCard({ title: 'Headcount by Client', icon: '💼', colLabel: 'Client / LoB', valLabel: 'Count', items: m.byClient, kind: 'client' }) +
          renderDonutCard({ title: 'Headcount by Workflow / Role', icon: '⚙️', colLabel: 'Workflow (Solari = Role)', valLabel: 'Count', items: m.byWorkflow, kind: 'workflow' }) +
        '</div>' +
        '<div class="card hc-trend-card">' +
          '<div class="hc-card-head" style="margin-bottom:8px;"><div class="hc-card-title">📊 Monthly Hires vs. Separations &amp; Total Headcount Trend</div><span class="muted" style="font-size:11.5px;">Client workflows only · Solari grouped by Supervisor / Manager / Executive</span></div>' +
          '<div class="hc-trend-svg-wrap">' + renderComboTrendSvg(m.months) + '</div>' +
          '<div class="hc-trend-legend">' +
            '<span class="hc-leg-item"><span class="hc-leg-box" style="background:#10b981;"></span>New Hires (+)</span>' +
            '<span class="hc-leg-item"><span class="hc-leg-box" style="background:#ef4444;"></span>Separations (-)</span>' +
            '<span class="hc-leg-item"><span class="hc-leg-line"></span>Total Headcount Trend Line</span>' +
          '</div>' +
        '</div>';
    }

    return '<div class="hc-shell">' +
      '<div class="hc-header">' +
        '<div>' +
          '<h1 class="hc-title"><span class="hc-head-ico">👥</span>Headcount &amp; Attrition Dashboard</h1>' +
          '<p class="hc-subtitle">Real-time headcount, client workflow allocation, attrition trends, and separation metrics (dummy profiles excluded).</p>' +
        '</div>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="dash-hc-refresh">↻ Refresh Metrics</button>' +
      '</div>' +
      tabBarHtml +
      filterBarHtml +
      bodyHtml +
    '</div>';
  }

  function openDrilldownModal(state, kind, key) {
    var m = computeHeadcountMetrics(state);
    var pool = kind === 'dept' ? m.byDept : (kind === 'client' ? m.byClient : m.byWorkflow);
    var bucket = pool.find(function (b) { return b.key === key; });
    if (!bucket) return;
    var labelPrefix = kind === 'dept' ? 'Department' : (kind === 'client' ? 'Client' : 'Workflow / Role');
    var rows = (bucket.employees || []).slice().sort(function (a, b) {
      return String(a.name || a.id).localeCompare(String(b.name || b.id));
    }).map(function (e) {
      return '<tr>' +
        '<td><strong>' + esc(e.name || e.id) + '</strong><div class="muted" style="font-size:11px;">' + esc(e.employeeId || e.id) + '</div></td>' +
        '<td>' + esc(e.role || '—') + '</td>' +
        '<td>' + esc(e.department || '—') + '</td>' +
        '<td>' + esc(normalizeClientLabel(e.assignedClient, e)) + '</td>' +
        '<td class="tabular">' + esc(getHireDateKey(e) || '—') + '</td>' +
        '<td style="text-align:right;"><button type="button" class="btn btn-secondary btn-xs" data-action="dash-hc-open-emp" data-emp-id="' + esc(e.id) + '">View Profile →</button></td>' +
      '</tr>';
    }).join('');
    var html = '<div class="table-wrap" style="max-height:60vh; overflow-y:auto;">' +
      '<table><thead><tr><th>Employee</th><th>Role</th><th>Department</th><th>Client</th><th>Hire Date</th><th></th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="6" class="empty-state">No employees found.</td></tr>') + '</tbody></table>' +
    '</div>' +
    '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-action="close-modal">Close</button></div>';
    if (Solari.UI && Solari.UI.openModal) {
      Solari.UI.openModal(labelPrefix + ': ' + bucket.label + ' (' + bucket.count + ')', html, { wide: true });
    }
  }

  // =========================================================================
  // 2. ABSENTEEISM & UNDERTIME REPORTING
  // =========================================================================
  function computeAbsenteeismMetrics(state) {
    var tz = (state && state.selectedTimezone) || 'America/Los_Angeles';
    var range = resolvePeriodRange(dashUi.absPeriod, tz);
    var wfMap = getWorkflowNameMap();
    var allEmps = (state && Array.isArray(state.employees)) ? state.employees.filter(function (e) {
      return e && !isDummyEmployee(e) && isActiveLikeStatus(e.status) && !isExecutiveEmployee(e);
    }) : [];

    var clientsSet = {};
    var deptsSet = {};
    var wfsSet = {};
    allEmps.forEach(function (e) {
      clientsSet[normalizeClientLabel(e.assignedClient, e)] = true;
    });
    if (dashUi.absClient !== 'All' && !clientsSet[dashUi.absClient]) dashUi.absClient = 'All';
    var clientScopedAbs = allEmps.filter(function (e) {
      return dashUi.absClient === 'All' || normalizeClientLabel(e.assignedClient, e) === dashUi.absClient;
    });
    clientScopedAbs.forEach(function (e) {
      if (isSolariInternalEmployee(e)) {
        var sb = getSolariManagementBucket(e);
        wfsSet[sb.key] = sb.label;
      } else {
        (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).filter(isClientWorkflowId).forEach(function (wfId) {
          wfsSet[wfId] = wfMap[wfId] || wfId;
        });
      }
    });
    if (dashUi.absWorkflow !== 'All' && !wfsSet[dashUi.absWorkflow]) dashUi.absWorkflow = 'All';
    var wfScopedAbs = clientScopedAbs.filter(function (e) {
      if (dashUi.absWorkflow === 'All') return true;
      if (isSolariInternalEmployee(e)) return getSolariManagementBucket(e).key === dashUi.absWorkflow;
      var wfs = (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).filter(isClientWorkflowId);
      return wfs.indexOf(dashUi.absWorkflow) !== -1;
    });
    wfScopedAbs.forEach(function (e) {
      deptsSet[String(e.department || 'Unassigned').trim() || 'Unassigned'] = true;
    });
    if (dashUi.absDept !== 'All' && !deptsSet[dashUi.absDept]) dashUi.absDept = 'All';
    if (dashUi.absEmp !== 'All' && !wfScopedAbs.some(function (e) { return e.id === dashUi.absEmp; })) dashUi.absEmp = 'All';

    var filteredEmps = wfScopedAbs.filter(function (e) {
      if (dashUi.absDept !== 'All' && (String(e.department || 'Unassigned').trim() || 'Unassigned') !== dashUi.absDept) return false;
      if (dashUi.absEmp !== 'All' && e.id !== dashUi.absEmp) return false;
      return true;
    });

    var allShifts = (state && Array.isArray(state.shifts)) ? state.shifts : [];
    var allScheds = (state && Array.isArray(state.schedules)) ? state.schedules : [];
    var allPto = (state && Array.isArray(state.ptoRequests)) ? state.ptoRequests : [];
    var allCands = (state && Array.isArray(state.candidates)) ? state.candidates : [];
    var nowMs = (Solari.Time && Solari.Time.now) ? Solari.Time.now() : Date.now();

    var totalExpected = 0;
    var totalPresent = 0;
    var totalAbsent = 0;
    var totalUndertimeHrs = 0;
    var totalLateDays = 0;
    var totalLateMins = 0;
    var clientIssueBuckets = {};

    var rows = filteredEmps.map(function (emp) {
      var empShifts = allShifts.filter(function (s) { return s && s.employeeId === emp.id; });
      var pm = (Solari.Time && Solari.Time.computeEmployeeCutoffPayout)
        ? Solari.Time.computeEmployeeCutoffPayout(emp, empShifts, allScheds, allPto, range.startKey, range.endKey, tz, nowMs, { approvedOnly: false, allShiftsForOt: allShifts, candidates: allCands })
        : { expectedDays: 0, presentDays: 0, absentDays: 0, totalUndertimeHours: 0, lateDays: 0, totalLateMinutes: 0 };

      var expD = Number(pm.expectedDays || 0);
      var presD = Number(pm.presentDays || 0);
      var absD = Number(pm.absentDays || 0);
      var utHrs = Math.round(Number(pm.totalUndertimeHours || 0) * 100) / 100;
      var lDays = Number(pm.lateDays || 0);
      var lMins = Number(pm.totalLateMinutes || 0);
      var absRate = expD > 0 ? Math.round((absD / expD) * 1000) / 10 : 0;
      // Attendance reliability: penalize absences (day weight) and undertime (hours / 8)
      var reliability = expD > 0 ? Math.max(0, Math.min(100, Math.round((1 - (absD + utHrs / 8) / expD) * 1000) / 10)) : 100;

      totalExpected += expD;
      totalPresent += presD;
      totalAbsent += absD;
      totalUndertimeHrs += utHrs;
      totalLateDays += lDays;
      totalLateMins += lMins;

      var cLbl = normalizeClientLabel(emp.assignedClient, emp);
      if (!clientIssueBuckets[cLbl]) clientIssueBuckets[cLbl] = { key: cLbl, label: cLbl, count: 0, absent: 0, ut: 0 };
      clientIssueBuckets[cLbl].absent += absD;
      clientIssueBuckets[cLbl].ut += utHrs;
      clientIssueBuckets[cLbl].count = Math.round((clientIssueBuckets[cLbl].absent + clientIssueBuckets[cLbl].ut / 8) * 10) / 10;

      var wfLabel = isSolariInternalEmployee(emp)
        ? getSolariManagementBucket(emp).label
        : ((Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows : []).filter(isClientWorkflowId).map(function (id) { return wfMap[id] || id; }).join(', ') || 'Unassigned');

      return {
        emp: emp,
        client: cLbl,
        wfLabel: wfLabel,
        expectedDays: expD,
        presentDays: presD,
        absentDays: absD,
        absenteeismRate: absRate,
        undertimeHours: utHrs,
        lateDays: lDays,
        lateMinutes: lMins,
        reliability: reliability
      };
    }).sort(function (a, b) {
      if (b.absentDays !== a.absentDays) return b.absentDays - a.absentDays;
      if (b.undertimeHours !== a.undertimeHours) return b.undertimeHours - a.undertimeHours;
      return b.lateMinutes - a.lateMinutes;
    });

    var issueBuckets = [
      { key: 'abs', label: 'Absent Days (No Clock-In)', count: totalAbsent, displayCount: totalAbsent + ' d', color: '#ef4444' },
      { key: 'ut', label: 'Undertime Hours (0-Grace)', count: Math.round(totalUndertimeHrs * 10) / 10, displayCount: totalUndertimeHrs.toFixed(2) + ' h', color: '#f59e0b' },
      { key: 'late', label: 'Late Days (>10m Grace)', count: totalLateDays, displayCount: totalLateDays + ' d', color: '#3b82f6' }
    ];

    var overallRate = totalExpected > 0 ? Math.round((totalAbsent / totalExpected) * 1000) / 10 : 0;
    return {
      range: range,
      overallRate: overallRate,
      totalExpected: totalExpected,
      totalPresent: totalPresent,
      totalAbsent: totalAbsent,
      totalUndertimeHrs: Math.round(totalUndertimeHrs * 100) / 100,
      totalLateDays: totalLateDays,
      totalLateMins: totalLateMins,
      byClient: toSortedBucketArray(clientIssueBuckets).map(function (b) {
        b.displayCount = b.absent + 'd · ' + b.ut.toFixed(1) + 'h';
        return b;
      }),
      byIssue: issueBuckets,
      rows: rows,
      filterOptions: {
        clients: Object.keys(clientsSet).sort(),
        depts: Object.keys(deptsSet).sort(),
        wfs: Object.keys(wfsSet).map(function (k) { return { id: k, label: wfsSet[k] }; }).sort(function (a, b) { return a.label.localeCompare(b.label); }),
        emps: wfScopedAbs.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); })
      }
    };
  }

  function renderAbsenteeism(state) {
    var m = computeAbsenteeismMetrics(state);
    var opts = m.filterOptions;
    var rowsHtml = m.rows.map(function (r) {
      var relCls = r.reliability >= 95 ? 'status-in' : (r.reliability >= 85 ? 'status-break' : 'status-late');
      return '<tr>' +
        '<td><strong>' + esc(r.emp.name || r.emp.id) + '</strong><div class="muted" style="font-size:11px;">' + esc(r.emp.employeeId || r.emp.id) + '</div></td>' +
        '<td>' + esc(r.client) + '</td>' +
        '<td style="font-size:12px;">' + esc(r.wfLabel) + '</td>' +
        '<td class="tabular" style="text-align:center;">' + r.expectedDays + '</td>' +
        '<td class="tabular" style="text-align:center;">' + r.presentDays + '</td>' +
        '<td class="tabular" style="text-align:center; font-weight:700; color:' + (r.absentDays > 0 ? '#ef4444' : 'var(--text-muted)') + ';">' + r.absentDays + '</td>' +
        '<td class="tabular" style="text-align:center;">' + r.absenteeismRate.toFixed(1) + '%</td>' +
        '<td class="tabular" style="text-align:center; font-weight:700; color:' + (r.undertimeHours > 0 ? '#d97706' : 'var(--text-muted)') + ';">' + r.undertimeHours.toFixed(2) + 'h</td>' +
        '<td class="tabular" style="text-align:center;">' + r.lateDays + 'd <span class="muted">(' + r.lateMinutes + 'm)</span></td>' +
        '<td style="text-align:center;"><span class="status-pill ' + relCls + ' tabular" style="font-size:10.5px;">' + r.reliability.toFixed(1) + '%</span></td>' +
        '<td style="text-align:right;"><button type="button" class="btn btn-secondary btn-xs" data-action="wfm-sched-drill" data-emp-id="' + esc(r.emp.id) + '">📅 Drill-Down</button></td>' +
      '</tr>';
    }).join('');

    return '<div class="hc-shell">' +
      '<div class="hc-header">' +
        '<div>' +
          '<h1 class="hc-title"><span class="hc-head-ico">⏱️</span>Absenteeism &amp; Undertime Reporting</h1>' +
          '<p class="hc-subtitle">' + esc(m.range.label) + ' · Lateness: <strong>10-min grace</strong> · Undertime: <strong>0-min grace</strong> · Dummy &amp; Executive profiles excluded.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="dash-abs-export-csv">📤 Export CSV</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="dash-abs-refresh">↻ Refresh</button>' +
        '</div>' +
      '</div>' +
      '<div class="card dash-filter-bar">' +
        '<label>Period <select id="dash-abs-period" class="select">' +
          '<option value="current-cutoff"' + (dashUi.absPeriod === 'current-cutoff' ? ' selected' : '') + '>Current Cut-Off</option>' +
          '<option value="prev-cutoff"' + (dashUi.absPeriod === 'prev-cutoff' ? ' selected' : '') + '>Previous Cut-Off</option>' +
          '<option value="last-30"' + (dashUi.absPeriod === 'last-30' ? ' selected' : '') + '>Last 30 Days</option>' +
          '<option value="mtd"' + (dashUi.absPeriod === 'mtd' ? ' selected' : '') + '>Month to Date</option>' +
        '</select></label>' +
        '<label>Client <select id="dash-abs-client" class="select"><option value="All">All Clients</option>' +
          opts.clients.map(function (c) { return '<option value="' + esc(c) + '"' + (dashUi.absClient === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
        '</select></label>' +
        '<label>Workflow / Role <select id="dash-abs-workflow" class="select"><option value="All">All</option>' +
          opts.wfs.map(function (w) { return '<option value="' + esc(w.id) + '"' + (dashUi.absWorkflow === w.id ? ' selected' : '') + '>' + esc(w.label) + '</option>'; }).join('') +
        '</select></label>' +
        '<label>Department <select id="dash-abs-dept" class="select"><option value="All">All Departments</option>' +
          opts.depts.map(function (d) { return '<option value="' + esc(d) + '"' + (dashUi.absDept === d ? ' selected' : '') + '>' + esc(d) + '</option>'; }).join('') +
        '</select></label>' +
        '<label>Employee <select id="dash-abs-emp" class="select"><option value="All">All Employees</option>' +
          opts.emps.map(function (e) { return '<option value="' + esc(e.id) + '"' + (dashUi.absEmp === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('') +
        '</select></label>' +
      '</div>' +
      '<div class="hc-kpi-grid">' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon ' + (m.overallRate > 5 ? 'is-red' : 'is-green') + '">📊</div><div class="hc-kpi-body"><div class="hc-kpi-val ' + (m.overallRate > 5 ? 'is-red' : 'is-green') + ' tabular">' + m.overallRate.toFixed(1) + '%</div><div class="hc-kpi-lbl">ABSENTEEISM RATE</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-red">🚫</div><div class="hc-kpi-body"><div class="hc-kpi-val is-red tabular">' + m.totalAbsent + '</div><div class="hc-kpi-lbl">TOTAL ABSENT DAYS</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-red">⌛</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + m.totalUndertimeHrs.toFixed(2) + 'h</div><div class="hc-kpi-lbl">UNDERTIME (0-GRACE)</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-blue">⏰</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + m.totalLateDays + 'd <span style="font-size:13px; color:var(--text-muted);">(' + m.totalLateMins + 'm)</span></div><div class="hc-kpi-lbl">LATE DAYS (&gt;10M GRACE)</div></div></div>' +
      '</div>' +
      '<div class="hc-donut-grid-2">' +
        renderDonutCard({ title: 'Absences & Undertime by Client', icon: '💼', colLabel: 'Client', valLabel: 'Abs · UT', items: m.byClient, clickable: false }) +
        renderDonutCard({ title: 'Attendance Issue Breakdown', icon: '📋', colLabel: 'Issue Type', valLabel: 'Total', items: m.byIssue, clickable: false }) +
      '</div>' +
      '<div class="card" style="margin:0;">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">Per-Agent Absenteeism &amp; Undertime (' + m.rows.length + ')</h2><span class="muted" style="font-size:11.5px;">Sorted by highest absent days, then undertime hours</span></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Client</th><th>Workflow / Role</th><th style="text-align:center;">Sched Days</th><th style="text-align:center;">Present</th><th style="text-align:center;">Absent</th><th style="text-align:center;">Abs %</th><th style="text-align:center;">Undertime</th><th style="text-align:center;">Late (&gt;10m)</th><th style="text-align:center;">Reliability</th><th></th></tr></thead><tbody>' +
          (rowsHtml || '<tr><td colspan="11" class="empty-state">No employees match the current filter.</td></tr>') +
        '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  // =========================================================================
  // 3. AGENT SCORECARD REPORTING (4 Weighted Pillars — Live ERP Data)
  // =========================================================================
  function getDailyTargetForAgent(emp) {
    var wfs = (Array.isArray(emp && emp.assignedWorkflows) ? emp.assignedWorkflows : []).filter(isClientWorkflowId);
    if (wfs.indexOf('ipermit-final-inspection') !== -1) return 25;
    if (wfs.indexOf('ipermit-invoice') !== -1) return 25;
    if (wfs.indexOf('ipermit-permit-application') !== -1) return 8;
    return 15;
  }

  function computeScorecardMetrics(state) {
    var tz = (state && state.selectedTimezone) || 'America/Los_Angeles';
    var range = resolvePeriodRange(dashUi.scPeriod, tz);
    var wfMap = getWorkflowNameMap();
    var allEmps = (state && Array.isArray(state.employees)) ? state.employees.filter(function (e) {
      return e && !isDummyEmployee(e) && isActiveLikeStatus(e.status) && !isExecutiveEmployee(e) && !isSolariInternalEmployee(e);
    }) : [];

    var clientsSet = {};
    var wfsSet = {};
    var supsSet = {};
    allEmps.forEach(function (e) {
      clientsSet[normalizeClientLabel(e.assignedClient, e)] = true;
    });
    if (dashUi.scClient !== 'All' && !clientsSet[dashUi.scClient]) dashUi.scClient = 'All';
    var clientScopedSc = allEmps.filter(function (e) {
      return dashUi.scClient === 'All' || normalizeClientLabel(e.assignedClient, e) === dashUi.scClient;
    });
    clientScopedSc.forEach(function (e) {
      (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).filter(isClientWorkflowId).forEach(function (id) {
        wfsSet[id] = wfMap[id] || id;
      });
    });
    if (dashUi.scWorkflow !== 'All' && !wfsSet[dashUi.scWorkflow]) dashUi.scWorkflow = 'All';
    var wfScopedSc = clientScopedSc.filter(function (e) {
      if (dashUi.scWorkflow === 'All') return true;
      var wfs = (Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : []).filter(isClientWorkflowId);
      return wfs.indexOf(dashUi.scWorkflow) !== -1;
    });
    wfScopedSc.forEach(function (e) {
      if (e.manager && e.manager !== '—') supsSet[e.manager] = true;
    });
    if (dashUi.scSupervisor !== 'All' && !supsSet[dashUi.scSupervisor]) dashUi.scSupervisor = 'All';

    var filteredEmps = wfScopedSc.filter(function (e) {
      if (dashUi.scSupervisor !== 'All' && String(e.manager || '') !== dashUi.scSupervisor) return false;
      return true;
    });

    var wsLogs = (state && Array.isArray(state.workspaceLogs)) ? state.workspaceLogs : [];
    var invLogs = (state && Array.isArray(state.invoicingTracker)) ? state.invoicingTracker : [];
    var obQueue = (state && Array.isArray(state.fiOutboundQueue)) ? state.fiOutboundQueue : [];
    var corrReqs = (state && Array.isArray(state.ledgerCorrectionRequests)) ? state.ledgerCorrectionRequests : [];
    var allShifts = (state && Array.isArray(state.shifts)) ? state.shifts : [];
    var allScheds = (state && Array.isArray(state.schedules)) ? state.schedules : [];
    var allPto = (state && Array.isArray(state.ptoRequests)) ? state.ptoRequests : [];
    var allCands = (state && Array.isArray(state.candidates)) ? state.candidates : [];
    var nowMs = (Solari.Time && Solari.Time.now) ? Solari.Time.now() : Date.now();
    var todayPt = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(nowMs, 'America/Los_Angeles')
      : new Date().toISOString().slice(0, 10);

    var inRangeDateKey = function (raw) {
      var dk = parseDateKey(raw);
      return dk && dk >= range.startKey && dk <= range.endKey;
    };

    var rows = filteredEmps.map(function (emp) {
      var empShifts = allShifts.filter(function (s) { return s && s.employeeId === emp.id; });
      var pm = (Solari.Time && Solari.Time.computeEmployeeCutoffPayout)
        ? Solari.Time.computeEmployeeCutoffPayout(emp, empShifts, allScheds, allPto, range.startKey, range.endKey, tz, nowMs, { approvedOnly: false, allShiftsForOt: allShifts, candidates: allCands })
        : { expectedDays: 0, presentDays: 0, absentDays: 0, totalUndertimeHours: 0, lateDays: 0, totalLateMinutes: 0 };

      var empWs = wsLogs.filter(function (l) {
        return l && l.employeeId === emp.id && inRangeDateKey(l.lockedDate || l.completedAt || l.createdAt);
      });
      var empInv = invLogs.filter(function (r) {
        return r && (r.agentId === emp.id || String(r.agentName || '').toLowerCase() === String(emp.name || '').toLowerCase()) && inRangeDateKey(r.date || r.completedAt || r.createdAt);
      });
      var empObDone = obQueue.filter(function (j) {
        return j && j.completedById === emp.id && inRangeDateKey(j.completedAt || j.updatedAt);
      });

      var jobsCompleted = empWs.length + empInv.length + empObDone.length;
      var dailyTarget = getDailyTargetForAgent(emp);
      var targetTotal = Math.max(1, dailyTarget * Math.max(1, Number(pm.presentDays || 0)));
      var productivityScore = pm.presentDays > 0
        ? Math.min(110, Math.round((jobsCompleted / targetTotal) * 100))
        : (jobsCompleted > 0 ? 100 : 0);
      var prodCapped = Math.min(100, productivityScore);

      // Quality & Accuracy (30%)
      var reviewFlags = empInv.filter(function (r) { return Boolean(r.needsReview || r.feesInExt || r.heldForJenReview); }).length;
      var corrHits = 0;
      empWs.concat(empInv).forEach(function (rec) {
        if (Array.isArray(rec.correctionHistory)) corrHits += rec.correctionHistory.length;
      });
      var reqApprovedHits = corrReqs.filter(function (cr) {
        return cr && cr.status === 'Approved' && cr.requestedById === emp.id && inRangeDateKey(cr.requestedAt);
      }).length;
      var unackAlerts = empWs.filter(function (l) { return Number(l.guidebookAlertsCount || 0) > 0 && !l.guidebookAlertsAcknowledged; }).length;
      var ruleQualityScore = Math.max(0, Math.min(100, 100 - (reviewFlags * 8) - ((corrHits + reqApprovedHits) * 10) - (unackAlerts * 5)));
      var qaPodEvals = ((Solari.Store && Solari.Store.getCachedQaEvaluations) ? Solari.Store.getCachedQaEvaluations() : []).filter(function (ev) {
        return ev && ev.employee_id === emp.id && inRangeDateKey(ev.created_at);
      });
      var qaPodAvg = qaPodEvals.length
        ? Math.round(qaPodEvals.reduce(function (acc, ev) {
            return acc + Number(ev.reviewer_score != null ? ev.reviewer_score : (ev.final_score || 0));
          }, 0) / qaPodEvals.length)
        : null;
      var qualityScore = qaPodAvg !== null ? Math.round((qaPodAvg * 0.7) + (ruleQualityScore * 0.3)) : ruleQualityScore;

      // Attendance & Adherence (20%)
      var overbreaks = 0;
      empShifts.forEach(function (sh) {
        if (!inRangeDateKey(sh.clockInMs)) return;
        (sh.breaks || []).forEach(function (b) {
          if (!b || !b.startMs || !b.endMs) return;
          var expMin = /lunch/i.test(b.name || '') ? 60 : (/bio/i.test(b.name || '') ? 5 : 10);
          if ((b.endMs - b.startMs) / 60000 > expMin + 1) overbreaks++;
        });
      });
      var absentD = Number(pm.absentDays || 0);
      var utHrs = Math.round(Number(pm.totalUndertimeHours || 0) * 100) / 100;
      var lateD = Number(pm.lateDays || 0);
      var attendanceScore = Math.max(0, Math.min(100, Math.round(100 - (absentD * 12) - (utHrs * 4) - (lateD * 3) - (overbreaks * 2))));

      // SLA & Compliance (15%)
      var overdueFu = wsLogs.filter(function (l) {
        return l && l.employeeId === emp.id && l.needsFollowUp && !l.followUpResolved && (!l.followUpDueDate || l.followUpDueDate <= todayPt);
      }).length;
      var ahtVals = empWs.concat(empInv).map(function (r) { return Number(r.handlingSec || 0); }).filter(function (v) { return v > 0; });
      var avgAhtSec = ahtVals.length ? Math.round(ahtVals.reduce(function (a, b) { return a + b; }, 0) / ahtVals.length) : 0;
      var hasProfileBasics = Boolean(emp.phone && (emp.wiseEmail || emp.wiseAccount || emp.wiseBankCode));
      var slaScore = Math.max(0, Math.min(100, 100 - (overdueFu * 8) - (hasProfileBasics ? 0 : 10)));

      var overall = Math.round((prodCapped * 0.35) + (qualityScore * 0.30) + (attendanceScore * 0.20) + (slaScore * 0.15));
      var tier = overall >= 90 ? { label: '🥇 Gold', cls: 'status-in' }
        : (overall >= 80 ? { label: '🥈 Silver', cls: 'status-billable' }
        : (overall >= 75 ? { label: '✓ On Track', cls: 'status-break' }
        : { label: '⚠ Coaching', cls: 'status-late' }));

      var wfLabels = (Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows : []).filter(isClientWorkflowId).map(function (id) { return wfMap[id] || id; }).join(', ') || 'Unassigned';

      return {
        emp: emp,
        client: normalizeClientLabel(emp.assignedClient, emp),
        wfLabel: wfLabels,
        overall: overall,
        tier: tier,
        productivityScore: productivityScore,
        qualityScore: qualityScore,
        attendanceScore: attendanceScore,
        slaScore: slaScore,
        jobsCompleted: jobsCompleted,
        targetTotal: targetTotal,
        reviewFlags: reviewFlags,
        corrHits: corrHits + reqApprovedHits,
        qaPodCount: qaPodEvals.length,
        qaPodAvg: qaPodAvg,
        absentDays: absentD,
        undertimeHours: utHrs,
        lateDays: lateD,
        lateMinutes: Number(pm.totalLateMinutes || 0),
        overbreaks: overbreaks,
        overdueFu: overdueFu,
        avgAhtSec: avgAhtSec,
        hasProfileBasics: hasProfileBasics
      };
    }).sort(function (a, b) { return b.overall - a.overall; });

    var avgOverall = rows.length ? Math.round(rows.reduce(function (a, r) { return a + r.overall; }, 0) / rows.length) : 0;
    var goldCount = rows.filter(function (r) { return r.overall >= 90; }).length;
    var coachingCount = rows.filter(function (r) { return r.overall < 75; }).length;
    var avgQuality = rows.length ? Math.round(rows.reduce(function (a, r) { return a + r.qualityScore; }, 0) / rows.length) : 0;

    return {
      range: range,
      avgOverall: avgOverall,
      goldCount: goldCount,
      coachingCount: coachingCount,
      avgQuality: avgQuality,
      rows: rows,
      filterOptions: {
        clients: Object.keys(clientsSet).sort(),
        wfs: Object.keys(wfsSet).map(function (k) { return { id: k, label: wfsSet[k] }; }).sort(function (a, b) { return a.label.localeCompare(b.label); }),
        sups: Object.keys(supsSet).sort()
      }
    };
  }

  function renderPillarMini(val) {
    var color = val >= 90 ? '#10b981' : (val >= 75 ? '#3b82f6' : '#ef4444');
    return '<div class="sc-pillar-cell tabular"><span>' + val + '%</span><span class="sc-pillar-track"><span class="sc-pillar-fill" style="width:' + Math.min(100, val) + '%; background:' + color + ';"></span></span></div>';
  }

  function renderScorecard(state) {
    var m = computeScorecardMetrics(state);
    var opts = m.filterOptions;
    var rowsHtml = m.rows.map(function (r, idx) {
      return '<tr>' +
        '<td class="tabular" style="font-weight:800; text-align:center;">#' + (idx + 1) + '</td>' +
        '<td><strong>' + esc(r.emp.name || r.emp.id) + '</strong><div class="muted" style="font-size:11px;">' + esc(r.client) + ' · ' + esc(r.wfLabel) + '</div></td>' +
        '<td>' + renderPillarMini(r.productivityScore) + '<div class="muted" style="font-size:10px;">' + r.jobsCompleted + ' / ' + r.targetTotal + ' jobs</div></td>' +
        '<td>' + renderPillarMini(r.qualityScore) + '<div class="muted" style="font-size:10px;">' + (r.qaPodCount ? ('🤖 ' + r.qaPodCount + ' AI eval(s) · ') : '') + r.reviewFlags + ' flags · ' + r.corrHits + ' corr</div></td>' +
        '<td>' + renderPillarMini(r.attendanceScore) + '<div class="muted" style="font-size:10px;">' + r.absentDays + 'd abs · ' + r.undertimeHours.toFixed(1) + 'h UT</div></td>' +
        '<td>' + renderPillarMini(r.slaScore) + '<div class="muted" style="font-size:10px;">' + r.overdueFu + ' overdue FU</div></td>' +
        '<td class="tabular" style="text-align:center;"><strong style="font-size:16px;">' + r.overall + '</strong><span class="muted" style="font-size:11px;">/100</span></td>' +
        '<td style="text-align:center;"><span class="status-pill ' + r.tier.cls + '" style="font-size:10.5px;">' + esc(r.tier.label) + '</span></td>' +
        '<td style="text-align:right;"><button type="button" class="btn btn-secondary btn-xs" data-action="dash-sc-detail" data-emp-id="' + esc(r.emp.id) + '">📊 Scorecard</button></td>' +
      '</tr>';
    }).join('');

    return '<div class="hc-shell">' +
      '<div class="hc-header">' +
        '<div>' +
          '<h1 class="hc-title"><span class="hc-head-ico">🏆</span>Agent Scorecard Reporting <span class="status-pill status-billable" style="font-size:10.5px; vertical-align:middle;">QA Live</span></h1>' +
          '<p class="hc-subtitle">' + esc(m.range.label) + ' · Weighted: <strong>Productivity 35%</strong> · <strong>Quality 30%</strong> · <strong>Attendance 20%</strong> · <strong>SLA &amp; Compliance 15%</strong></p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="dash-sc-export-csv">📤 Export CSV</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="dash-sc-refresh">↻ Refresh</button>' +
        '</div>' +
      '</div>' +
      '<div class="card dash-filter-bar">' +
        '<label>Period <select id="dash-sc-period" class="select">' +
          '<option value="current-cutoff"' + (dashUi.scPeriod === 'current-cutoff' ? ' selected' : '') + '>Current Cut-Off</option>' +
          '<option value="prev-cutoff"' + (dashUi.scPeriod === 'prev-cutoff' ? ' selected' : '') + '>Previous Cut-Off</option>' +
          '<option value="last-30"' + (dashUi.scPeriod === 'last-30' ? ' selected' : '') + '>Last 30 Days</option>' +
          '<option value="mtd"' + (dashUi.scPeriod === 'mtd' ? ' selected' : '') + '>Month to Date</option>' +
        '</select></label>' +
        '<label>Client <select id="dash-sc-client" class="select"><option value="All">All Clients</option>' +
          opts.clients.map(function (c) { return '<option value="' + esc(c) + '"' + (dashUi.scClient === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
        '</select></label>' +
        '<label>Workflow <select id="dash-sc-workflow" class="select"><option value="All">All Client Workflows</option>' +
          opts.wfs.map(function (w) { return '<option value="' + esc(w.id) + '"' + (dashUi.scWorkflow === w.id ? ' selected' : '') + '>' + esc(w.label) + '</option>'; }).join('') +
        '</select></label>' +
        '<label>Supervisor <select id="dash-sc-sup" class="select"><option value="All">All Supervisors</option>' +
          opts.sups.map(function (s) { return '<option value="' + esc(s) + '"' + (dashUi.scSupervisor === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
        '</select></label>' +
      '</div>' +
      '<div class="hc-kpi-grid">' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-blue">🎯</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + m.avgOverall + '</div><div class="hc-kpi-lbl">TEAM AVG SCORE</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-green">🥇</div><div class="hc-kpi-body"><div class="hc-kpi-val is-green tabular">' + m.goldCount + '</div><div class="hc-kpi-lbl">GOLD PERFORMERS (≥90%)</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-red">⚠️</div><div class="hc-kpi-body"><div class="hc-kpi-val is-red tabular">' + m.coachingCount + '</div><div class="hc-kpi-lbl">COACHING WATCH (&lt;75%)</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-blue">✅</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + m.avgQuality + '%</div><div class="hc-kpi-lbl">AVG QUALITY &amp; ACCURACY</div></div></div>' +
      '</div>' +
      '<div class="card" style="margin:0;">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">Agent Scorecard Leaderboard (' + m.rows.length + ' Billable Agents)</h2><span class="muted" style="font-size:11.5px;">Gold ≥90 · Silver 80–89 · On Track 75–79 · Coaching &lt;75</span></div>' +
        '<div class="table-wrap"><table><thead><tr><th style="text-align:center;">Rank</th><th>Agent</th><th>Productivity (35%)</th><th>Quality (30%)</th><th>Attendance (20%)</th><th>SLA / Comp (15%)</th><th style="text-align:center;">Overall</th><th style="text-align:center;">Tier</th><th></th></tr></thead><tbody>' +
          (rowsHtml || '<tr><td colspan="9" class="empty-state">No client agents match this filter.</td></tr>') +
        '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  function openScorecardDetailModal(state, empId) {
    var m = computeScorecardMetrics(state);
    var r = m.rows.find(function (x) { return x.emp.id === empId; });
    if (!r) return;
    var strengths = [];
    var opps = [];
    if (r.productivityScore >= 90) strengths.push('Exceeds/meets job output target (' + r.jobsCompleted + '/' + r.targetTotal + ')');
    else opps.push('Output below target (' + r.jobsCompleted + '/' + r.targetTotal + ' jobs)');
    if (r.qualityScore >= 95) strengths.push('High ledger & QA accuracy (' + r.reviewFlags + ' flags, ' + r.corrHits + ' corrections)');
    else opps.push('Quality deductions: ' + r.reviewFlags + ' review flag(s), ' + r.corrHits + ' ledger correction(s)');
    if (r.attendanceScore >= 95) strengths.push('Strong attendance reliability');
    else opps.push('Attendance impact: ' + r.absentDays + 'd absent, ' + r.undertimeHours.toFixed(1) + 'h undertime, ' + r.lateDays + 'd late, ' + r.overbreaks + ' overbreak(s)');
    if (r.overdueFu > 0) opps.push(r.overdueFu + ' overdue Final Inspection follow-up(s)');
    if (!r.hasProfileBasics) opps.push('Incomplete profile/Wise payout details');

    var html = '<div style="display:flex; flex-direction:column; gap:12px;">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border);">' +
        '<div><strong style="font-size:15px;">' + esc(r.emp.name) + '</strong> <span class="muted">(' + esc(r.emp.employeeId || r.emp.id) + ')</span><div class="muted" style="font-size:12px;">' + esc(r.client) + ' · ' + esc(r.wfLabel) + ' · ' + esc(m.range.label) + '</div></div>' +
        '<div style="display:flex; gap:10px; align-items:center;"><strong class="tabular" style="font-size:28px;">' + r.overall + '</strong><span class="status-pill ' + r.tier.cls + '">' + esc(r.tier.label) + '</span></div>' +
      '</div>' +
      '<div class="grid-2" style="gap:10px;">' +
        '<div class="card" style="margin:0; padding:12px;"><strong>Productivity (35%)</strong><div style="margin-top:6px;">' + renderPillarMini(r.productivityScore) + '</div><div class="muted" style="font-size:11.5px; margin-top:4px;">' + r.jobsCompleted + ' completed vs. ' + r.targetTotal + ' target</div></div>' +
        '<div class="card" style="margin:0; padding:12px;"><strong>Quality &amp; Accuracy (30%)</strong><div style="margin-top:6px;">' + renderPillarMini(r.qualityScore) + '</div><div class="muted" style="font-size:11.5px; margin-top:4px;">' + r.reviewFlags + ' review flag(s) · ' + r.corrHits + ' approved correction(s)</div></div>' +
        '<div class="card" style="margin:0; padding:12px;"><strong>Attendance &amp; Adherence (20%)</strong><div style="margin-top:6px;">' + renderPillarMini(r.attendanceScore) + '</div><div class="muted" style="font-size:11.5px; margin-top:4px;">' + r.absentDays + 'd absent · ' + r.undertimeHours.toFixed(2) + 'h UT · ' + r.lateDays + 'd late (' + r.lateMinutes + 'm) · ' + r.overbreaks + ' overbreak(s)</div></div>' +
        '<div class="card" style="margin:0; padding:12px;"><strong>SLA &amp; Compliance (15%)</strong><div style="margin-top:6px;">' + renderPillarMini(r.slaScore) + '</div><div class="muted" style="font-size:11.5px; margin-top:4px;">' + r.overdueFu + ' overdue FU · Avg AHT: ' + (r.avgAhtSec > 0 ? (r.avgAhtSec + 's') : '—') + '</div></div>' +
      '</div>' +
      '<div class="grid-2" style="gap:10px;">' +
        '<div class="card" style="margin:0; padding:12px;"><strong>✅ Strengths</strong><ul style="margin:6px 0 0 18px; font-size:12px;">' + (strengths.length ? strengths.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') : '<li class="muted">No standout strengths yet for this period.</li>') + '</ul></div>' +
        '<div class="card" style="margin:0; padding:12px;"><strong>🎯 Coaching Opportunities</strong><ul style="margin:6px 0 0 18px; font-size:12px;">' + (opps.length ? opps.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') : '<li class="muted">All metrics currently on target!</li>') + '</ul></div>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="close-modal">Close</button>' +
        '<button type="button" class="btn btn-primary" data-action="dash-hc-open-emp" data-emp-id="' + esc(r.emp.id) + '">View Employee Profile →</button>' +
      '</div>' +
    '</div>';
    if (Solari.UI && Solari.UI.openModal) {
      Solari.UI.openModal('📊 Agent Scorecard · ' + (r.emp.name || r.emp.id), html, { wide: true });
    }
  }

  function exportAbsenteeismCsv(state) {
    var m = computeAbsenteeismMetrics(state);
    exportCsvFile(
      'solari-absenteeism-undertime-' + m.range.startKey + '-to-' + m.range.endKey + '.csv',
      ['Employee ID', 'Name', 'Client', 'Workflow / Role', 'Scheduled Days', 'Present Days', 'Absent Days', 'Absenteeism %', 'Undertime Hrs (0-Grace)', 'Late Days (>10m)', 'Late Mins', 'Reliability %'],
      m.rows.map(function (r) {
        return [r.emp.employeeId || r.emp.id, r.emp.name, r.client, r.wfLabel, r.expectedDays, r.presentDays, r.absentDays, r.absenteeismRate.toFixed(1), r.undertimeHours.toFixed(2), r.lateDays, r.lateMinutes, r.reliability.toFixed(1)];
      })
    );
  }

  function exportScorecardCsv(state) {
    var m = computeScorecardMetrics(state);
    exportCsvFile(
      'solari-agent-scorecard-' + m.range.startKey + '-to-' + m.range.endKey + '.csv',
      ['Rank', 'Employee ID', 'Name', 'Client', 'Workflow', 'Jobs Completed', 'Target Jobs', 'Productivity %', 'Quality %', 'Attendance %', 'SLA %', 'Overall Score', 'Tier'],
      m.rows.map(function (r, idx) {
        return [idx + 1, r.emp.employeeId || r.emp.id, r.emp.name, r.client, r.wfLabel, r.jobsCompleted, r.targetTotal, r.productivityScore, r.qualityScore, r.attendanceScore, r.slaScore, r.overall, r.tier.label.replace(/^[^\w]+/, '')];
      })
    );
  }

  Solari.Views.Dashboards = {
    renderHeadcount: renderHeadcount,
    computeHeadcountMetrics: computeHeadcountMetrics,
    openDrilldownModal: openDrilldownModal,
    renderAbsenteeism: renderAbsenteeism,
    computeAbsenteeismMetrics: computeAbsenteeismMetrics,
    exportAbsenteeismCsv: exportAbsenteeismCsv,
    renderScorecard: renderScorecard,
    computeScorecardMetrics: computeScorecardMetrics,
    openScorecardDetailModal: openScorecardDetailModal,
    exportScorecardCsv: exportScorecardCsv,
    setHcTab: function (t) { dashUi.hcTab = t === 'attrition' ? 'attrition' : 'headcount'; },
    setHeadcountTab: function (t) { dashUi.hcTab = t === 'attrition' ? 'attrition' : 'headcount'; },
    setHcFilter: function (k, v) {
      if (k === 'client') dashUi.hcClient = v || 'All';
      else if (k === 'workflow') dashUi.hcWorkflow = v || 'All';
      else if (k === 'dept') dashUi.hcDept = v || 'All';
      else if (k === 'emp') dashUi.hcEmp = v || 'All';
    },
    resetHcFilters: function () {
      dashUi.hcClient = 'All';
      dashUi.hcWorkflow = 'All';
      dashUi.hcDept = 'All';
      dashUi.hcEmp = 'All';
    },
    setAbsFilter: function (k, v) {
      if (k === 'period') dashUi.absPeriod = v || 'current-cutoff';
      else if (k === 'client') dashUi.absClient = v || 'All';
      else if (k === 'workflow') dashUi.absWorkflow = v || 'All';
      else if (k === 'dept') dashUi.absDept = v || 'All';
      else if (k === 'emp') dashUi.absEmp = v || 'All';
    },
    setScFilter: function (k, v) {
      if (k === 'period') dashUi.scPeriod = v || 'current-cutoff';
      else if (k === 'client') dashUi.scClient = v || 'All';
      else if (k === 'workflow') dashUi.scWorkflow = v || 'All';
      else if (k === 'supervisor') dashUi.scSupervisor = v || 'All';
    }
  };
})(window);
