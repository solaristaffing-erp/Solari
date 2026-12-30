(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var PALETTE = [
    '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444',
    '#06b6d4', '#84cc16', '#f97316', '#6366f1', '#14b8a6',
    '#ec4899', '#64748b'
  ];

  var MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isDummyEmployee(emp) {
    if (!emp) return true;
    if (emp.isDummy === true) return true;
    if (emp.id === 'emp-mxe10j4y-9mrz') return true;
    var nameLow = String(emp.name || '').trim().toLowerCase();
    if (nameLow === 'solari staffing' || nameLow === 'dummy user' || nameLow === 'test user') return true;
    var emailLow = String(emp.email || '').trim().toLowerCase();
    if (emailLow === 'zapantajp@gmail.com') return true;
    return false;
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

  function normalizeClientLabel(rawClient) {
    var c = String(rawClient || '').trim();
    if (!c) return 'Unassigned';
    var low = c.toLowerCase();
    if (low === 'solari staffing' || low === 'solari management' || low === 'internal' || low === 'solari') {
      return 'Solari';
    }
    return c;
  }

  function isSolariInternalEmployee(emp) {
    if (!emp) return false;
    if (normalizeClientLabel(emp.assignedClient) === 'Solari') return true;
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

  function isActiveLikeStatus(status) {
    var s = String(status || 'Active').trim().toLowerCase();
    return s === 'active' || s === 'training' || s === 'probationary' || s === 'hired' || s === 'suspended';
  }

  function isSeparatedStatus(status) {
    var s = String(status || '').trim().toLowerCase();
    return s === 'resigned' || s === 'terminated' || s === 'inactive' || s === 'separated';
  }

  function parseDateKey(raw) {
    if (!raw) return '';
    var str = String(raw).trim();
    var m = str.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    var ms = Date.parse(str);
    if (!isNaN(ms)) return new Date(ms).toISOString().slice(0, 10);
    return '';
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

  function getHireDateKey(emp) {
    if (!emp) return '';
    return parseDateKey(emp.hireDate || emp.activeStartDate || emp.createdAt);
  }

  function getWorkflowNameMap() {
    var map = {};
    var allProjs = (Solari.Store && Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data && Solari.Data.PROJECTS) || []).concat(
      (Solari.Store && Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : [])
    );
    allProjs.forEach(function (p) {
      if (p && p.id) map[p.id] = p.name || p.id;
    });
    return map;
  }

  function buildTrailing12Months(tz) {
    var nowMs = (Solari.Time && Solari.Time.now) ? Solari.Time.now() : Date.now();
    var todayKey = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(nowMs, tz || 'Asia/Manila')
      : new Date(nowMs).toISOString().slice(0, 10);
    var parts = todayKey.split('-');
    var curYear = Number(parts[0]) || new Date().getUTCFullYear();
    var curMonthIdx = (Number(parts[1]) || 1) - 1;
    var months = [];
    for (var i = 11; i >= 0; i--) {
      var d = new Date(Date.UTC(curYear, curMonthIdx - i, 1));
      var y = d.getUTCFullYear();
      var m = d.getUTCMonth();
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
        headcount: 0
      });
    }
    return months;
  }

  function computeHeadcountMetrics(state) {
    var employees = (state && Array.isArray(state.employees)) ? state.employees.filter(function (e) { return e && !isDummyEmployee(e); }) : [];
    var tz = (state && state.selectedTimezone) || 'Asia/Manila';
    var wfMap = getWorkflowNameMap();
    var months = buildTrailing12Months(tz);
    var windowStart = months[0].startKey;
    var windowEnd = months[months.length - 1].endKey;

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

      var client = normalizeClientLabel(e.assignedClient);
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

    function toSortedArray(obj) {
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

    var newHires12m = 0;
    var separations12m = 0;

    employees.forEach(function (e) {
      var hk = getHireDateKey(e);
      if (hk && hk >= windowStart && hk <= windowEnd) {
        newHires12m++;
        var hMonth = hk.slice(0, 7);
        var hm = months.find(function (x) { return x.key === hMonth; });
        if (hm) hm.hires++;
      }
      var sk = getSeparationDateKey(e);
      if (sk && sk >= windowStart && sk <= windowEnd) {
        separations12m++;
        var sMonth = sk.slice(0, 7);
        var sm = months.find(function (x) { return x.key === sMonth; });
        if (sm) sm.separations++;
      }
    });

    // End-of-month active headcount per trailing month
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
    });

    return {
      totalActive: totalActive,
      newHires12m: newHires12m,
      separations12m: separations12m,
      netGrowth: newHires12m - separations12m,
      byDept: toSortedArray(deptBuckets),
      byClient: toSortedArray(clientBuckets),
      byWorkflow: toSortedArray(wfBuckets),
      months: months,
      wfMap: wfMap
    };
  }

  function renderDonutSvg(items) {
    var total = items.reduce(function (s, x) { return s + (x.count || 0); }, 0);
    var r = 56;
    var c = 2 * Math.PI * r;
    if (!total) {
      return '<svg class="hc-donut-svg" viewBox="0 0 160 160" aria-hidden="true">' +
        '<circle cx="80" cy="80" r="' + r + '" fill="none" stroke="var(--border)" stroke-width="22" />' +
        '<text x="80" y="84" text-anchor="middle" font-size="13" font-weight="700" fill="var(--text-muted)">0</text>' +
      '</svg>';
    }
    var offset = 0;
    var segs = items.map(function (it) {
      var frac = it.count / total;
      var len = Math.max(0, frac * c);
      var gap = items.length > 1 ? Math.min(2, len * 0.08) : 0;
      var dash = Math.max(0, len - gap);
      var seg = '<circle cx="80" cy="80" r="' + r + '" fill="none" stroke="' + esc(it.color) + '" stroke-width="22" ' +
        'stroke-dasharray="' + dash.toFixed(2) + ' ' + c.toFixed(2) + '" ' +
        'stroke-dashoffset="' + (-offset).toFixed(2) + '" ' +
        'transform="rotate(-90 80 80)"><title>' + esc(it.label) + ': ' + it.count + ' (' + Math.round(frac * 100) + '%)</title></circle>';
      offset += len;
      return seg;
    }).join('');
    return '<svg class="hc-donut-svg" viewBox="0 0 160 160" role="img" aria-label="Distribution donut chart">' +
      segs +
      '<text x="80" y="79" text-anchor="middle" font-size="22" font-weight="800" fill="var(--text)">' + total + '</text>' +
      '<text x="80" y="96" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text-muted)" letter-spacing="0.06em">TOTAL</text>' +
    '</svg>';
  }

  function renderDonutCard(title, iconSvg, colHeader, kind, items, subNote) {
    var rows = items.length
      ? items.map(function (it) {
          return '<tr class="hc-drill-row" data-action="dash-hc-drill" data-kind="' + esc(kind) + '" data-key="' + esc(it.key) + '">' +
            '<td><span class="hc-dot" style="background:' + esc(it.color) + ';"></span><span class="hc-row-label" title="' + esc(it.label) + '">' + esc(it.label) + '</span></td>' +
            '<td class="tabular hc-row-count">' + it.count + '</td>' +
          '</tr>';
        }).join('')
      : '<tr><td colspan="2" class="muted" style="text-align:center; padding:18px;">No active employees</td></tr>';

    return '<div class="card hc-donut-card">' +
      '<div class="hc-donut-head">' +
        '<div class="hc-donut-title">' + iconSvg + '<span>' + esc(title) + '</span></div>' +
        '<span class="hc-donut-hint">' + esc(subNote || 'Click name to view') + '</span>' +
      '</div>' +
      '<div class="hc-donut-body">' +
        '<div class="hc-donut-chart-wrap">' + renderDonutSvg(items) + '</div>' +
        '<div class="hc-donut-table-wrap">' +
          '<table class="hc-mini-table">' +
            '<thead><tr><th>' + esc(colHeader) + '</th><th style="text-align:right;">Count</th></tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function niceMax(val, minTop) {
    var v = Math.max(Number(val) || 0, Number(minTop) || 4);
    var step = Math.ceil(v / 4);
    if (step <= 1) step = 1;
    else if (step <= 2) step = 2;
    else if (step <= 5) step = 5;
    else if (step <= 10) step = 10;
    else step = Math.ceil(step / 5) * 5;
    return { max: step * 4, step: step };
  }

  function renderTrendComboChart(months) {
    var W = 1060;
    var H = 310;
    var padL = 52;
    var padR = 54;
    var padT = 20;
    var padB = 46;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var maxBarRaw = 0;
    var minHc = Infinity;
    var maxHc = 0;
    months.forEach(function (m) {
      if (m.hires > maxBarRaw) maxBarRaw = m.hires;
      if (m.separations > maxBarRaw) maxBarRaw = m.separations;
      if (m.headcount < minHc) minHc = m.headcount;
      if (m.headcount > maxHc) maxHc = m.headcount;
    });
    var barScale = niceMax(maxBarRaw, 4);
    if (!isFinite(minHc)) minHc = 0;
    var hcMin = Math.max(0, Math.floor((minHc - 2) / 2) * 2);
    var hcMax = Math.max(hcMin + 8, Math.ceil((maxHc + 2) / 4) * 4);
    var hcSpan = hcMax - hcMin || 1;

    var gridHtml = '';
    for (var g = 0; g <= 4; g++) {
      var frac = g / 4;
      var y = padT + plotH - frac * plotH;
      var barTick = Math.round(barScale.step * g);
      var hcTick = Math.round(hcMin + hcSpan * frac);
      gridHtml +=
        '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3,4" stroke-width="1" />' +
        '<text x="' + (padL - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="var(--text-muted)">' + barTick + '</text>' +
        '<text x="' + (W - padR + 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="start" font-size="10.5" fill="#2563eb">' + hcTick + '</text>';
    }

    var slotW = plotW / months.length;
    var barW = Math.min(20, Math.max(8, slotW * 0.24));
    var gapB = 4;
    var barsHtml = '';
    var linePoints = [];
    var dotsHtml = '';
    var labelsHtml = '';

    months.forEach(function (m, idx) {
      var cx = padL + slotW * idx + slotW / 2;
      var hH = (m.hires / barScale.max) * plotH;
      var sH = (m.separations / barScale.max) * plotH;
      var hy = padT + plotH - hH;
      var sy = padT + plotH - sH;

      barsHtml +=
        '<line x1="' + cx.toFixed(1) + '" y1="' + padT + '" x2="' + cx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--border)" stroke-opacity="0.4" stroke-dasharray="2,4" />' +
        '<rect x="' + (cx - barW - gapB / 2).toFixed(1) + '" y="' + hy.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(0, hH).toFixed(1) + '" rx="3" fill="#10b981"><title>' + esc(m.label) + ' — New Hires: +' + m.hires + '</title></rect>' +
        '<rect x="' + (cx + gapB / 2).toFixed(1) + '" y="' + sy.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(0, sH).toFixed(1) + '" rx="3" fill="#ef4444"><title>' + esc(m.label) + ' — Separations: -' + m.separations + '</title></rect>';

      var ly = padT + plotH - ((m.headcount - hcMin) / hcSpan) * plotH;
      linePoints.push(cx.toFixed(1) + ',' + ly.toFixed(1));
      dotsHtml += '<circle cx="' + cx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="4.5" fill="#3b82f6" stroke="#ffffff" stroke-width="2"><title>' + esc(m.label) + ' — Total Headcount: ' + m.headcount + '</title></circle>';

      labelsHtml += '<text x="' + cx.toFixed(1) + '" y="' + (H - 22) + '" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">' + esc(m.shortLabel) + '</text>';
    });

    var leftAxisTitle = '<text x="14" y="' + (padT + plotH / 2) + '" transform="rotate(-90 14 ' + (padT + plotH / 2) + ')" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--text-muted)">Hires / Separations</text>';
    var rightAxisTitle = '<text x="' + (W - 12) + '" y="' + (padT + plotH / 2) + '" transform="rotate(90 ' + (W - 12) + ' ' + (padT + plotH / 2) + ')" text-anchor="middle" font-size="10.5" font-weight="600" fill="#2563eb">Total Headcount</text>';

    return '<div class="hc-trend-svg-wrap">' +
      '<svg class="hc-trend-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Monthly hires vs separations and headcount trend">' +
        gridHtml +
        '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH) + '" stroke="var(--border-strong)" stroke-width="1" />' +
        barsHtml +
        '<polyline fill="none" stroke="#3b82f6" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="' + linePoints.join(' ') + '" />' +
        dotsHtml +
        labelsHtml +
        leftAxisTitle +
        rightAxisTitle +
      '</svg>' +
      '<div class="hc-trend-legend">' +
        '<span class="hc-leg-item"><i class="hc-leg-box" style="background:#10b981;"></i>New Hires (+)</span>' +
        '<span class="hc-leg-item"><i class="hc-leg-box" style="background:#ef4444;"></i>Separations (-)</span>' +
        '<span class="hc-leg-item"><i class="hc-leg-line"></i>Total Headcount Trend Line</span>' +
      '</div>' +
    '</div>';
  }

  function renderHeadcount(state) {
    var m = computeHeadcountMetrics(state);
    var netPos = m.netGrowth >= 0;
    var netSign = m.netGrowth > 0 ? '+' : '';

    var iconUsers = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';
    var iconHire = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>';
    var iconSep = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="18" y1="11" x2="23" y2="11"/></svg>';
    var iconTrend = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>';
    var iconTrendDown = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/></svg>';

    var iconDept = '<svg class="hc-card-ico" style="color:#d97706;" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="9" y1="7" x2="9" y2="7.01"/><line x1="15" y1="7" x2="15" y2="7.01"/><line x1="9" y1="11" x2="9" y2="11.01"/><line x1="15" y1="11" x2="15" y2="11.01"/><path d="M9 22v-4h6v4"/></svg>';
    var iconClient = '<svg class="hc-card-ico" style="color:#0284c7;" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>';
    var iconWf = '<svg class="hc-card-ico" style="color:#6366f1;" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>';

    return '<div class="hc-page">' +
      '<div class="page-header">' +
        '<div style="display:flex; align-items:center; gap:12px;">' +
          '<div class="hc-head-ico">' + iconUsers + '</div>' +
          '<div>' +
            '<h1 class="page-title">Headcount Dashboard</h1>' +
            '<p class="page-subtitle">Real-time headcount report, onboarding vs. separation trends, and department, client &amp; workflow metrics.</p>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center;">' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="dash-hc-refresh">↻ Refresh Metrics</button>' +
        '</div>' +
      '</div>' +

      '<div class="hc-kpi-grid">' +
        '<div class="card hc-kpi-card">' +
          '<div class="hc-kpi-icon is-blue">' + iconUsers + '</div>' +
          '<div>' +
            '<div class="hc-kpi-val tabular">' + m.totalActive + '</div>' +
            '<div class="hc-kpi-lbl">TOTAL HEADCOUNT</div>' +
          '</div>' +
        '</div>' +
        '<div class="card hc-kpi-card">' +
          '<div class="hc-kpi-icon is-green">' + iconHire + '</div>' +
          '<div>' +
            '<div class="hc-kpi-val tabular is-green">+' + m.newHires12m + '</div>' +
            '<div class="hc-kpi-lbl">NEW HIRES (12 MO)</div>' +
          '</div>' +
        '</div>' +
        '<div class="card hc-kpi-card">' +
          '<div class="hc-kpi-icon is-red">' + iconSep + '</div>' +
          '<div>' +
            '<div class="hc-kpi-val tabular is-red">-' + m.separations12m + '</div>' +
            '<div class="hc-kpi-lbl">SEPARATIONS (12 MO)</div>' +
          '</div>' +
        '</div>' +
        '<div class="card hc-kpi-card">' +
          '<div class="hc-kpi-icon ' + (netPos ? 'is-green' : 'is-red') + '">' + (netPos ? iconTrend : iconTrendDown) + '</div>' +
          '<div>' +
            '<div class="hc-kpi-val tabular ' + (netPos ? 'is-green' : 'is-red') + '">' + netSign + m.netGrowth + '</div>' +
            '<div class="hc-kpi-lbl">NET GROWTH</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="hc-donut-grid">' +
        renderDonutCard('Headcount by Department', iconDept, 'Department', 'dept', m.byDept, 'Click name to view') +
        renderDonutCard('Headcount by Client', iconClient, 'Client / LoB', 'client', m.byClient, 'Click name to view') +
        renderDonutCard('Headcount by Workflow', iconWf, 'Workflow', 'workflow', m.byWorkflow, 'Multi-workflow counted per slot') +
      '</div>' +

      '<div class="card hc-trend-card">' +
        '<div class="hc-donut-head" style="margin-bottom:8px;">' +
          '<div class="hc-donut-title">' +
            '<svg class="hc-card-ico" style="color:#059669;" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>' +
            '<span>Monthly Hires vs. Separations &amp; Total Headcount Trend</span>' +
          '</div>' +
          '<span class="hc-donut-hint">Trailing 12 months</span>' +
        '</div>' +
        renderTrendComboChart(m.months) +
      '</div>' +
    '</div>';
  }

  function openDrilldownModal(state, kind, key) {
    var m = computeHeadcountMetrics(state);
    var pool = kind === 'client' ? m.byClient : (kind === 'workflow' ? m.byWorkflow : m.byDept);
    var bucket = pool.find(function (b) { return b.key === key; });
    if (!bucket) return;
    var kindLabel = kind === 'client' ? 'Client' : (kind === 'workflow' ? 'Workflow' : 'Department');
    var rows = bucket.employees.slice()
      .sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); })
      .map(function (e) {
        return '<tr>' +
          '<td><strong>' + esc(e.name) + '</strong><div class="muted" style="font-size:11px;">' + esc(e.email || '') + '</div></td>' +
          '<td class="tabular">' + esc(e.employeeId || '—') + '</td>' +
          '<td>' + esc(e.department || '—') + '</td>' +
          '<td>' + esc(e.assignedClient || '—') + '</td>' +
          '<td><span class="status-pill status-in" style="font-size:10.5px;">' + esc(e.status || 'Active') + '</span></td>' +
          '<td style="text-align:right;"><button type="button" class="btn btn-secondary btn-xs" data-action="dash-hc-open-emp" data-emp-id="' + esc(e.id) + '">View Profile →</button></td>' +
        '</tr>';
      }).join('');
    var html = '<div style="display:flex; flex-direction:column; gap:10px;">' +
      '<div class="muted" style="font-size:12.5px;">Showing <strong>' + bucket.count + '</strong> active employee(s) in ' + esc(kindLabel) + ': <strong>' + esc(bucket.label) + '</strong>.</div>' +
      '<div class="table-wrap" style="max-height:380px; overflow-y:auto;">' +
        '<table><thead><tr><th>Employee</th><th>Employee ID</th><th>Department</th><th>Client</th><th>Status</th><th></th></tr></thead>' +
        '<tbody>' + (rows || '<tr><td colspan="6" class="empty-state">No employees found.</td></tr>') + '</tbody></table>' +
      '</div>' +
    '</div>';
    if (Solari.UI && Solari.UI.openModal) {
      Solari.UI.openModal(kindLabel + ': ' + bucket.label + ' (' + bucket.count + ')', html, { wide: true });
    }
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Dashboards = {
    renderHeadcount: renderHeadcount,
    computeHeadcountMetrics: computeHeadcountMetrics,
    openDrilldownModal: openDrilldownModal
  };
})(window);
