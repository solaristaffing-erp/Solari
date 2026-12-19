(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var DEFAULT_REPORT_TZ = 'America/Los_Angeles';

  var repUi = {
    preset: 'all',
    customStart: '',
    customEnd: '',
    dateBasis: 'completedAt',
    shiftWindow: 'all',
    selectedClient: 'All',
    selectedWfId: 'All',
    agent: 'All',
    subTab: 'overview',
    pivotDate: 'All',
    pivotCompany: 'All',
    pivotFlag: 'All',
    pivotDim: 'company',
    matrixDim: 'company',
    hideInactiveHours: true,
    bizSearch: '',
    bizSort: 'total',
    logStatus: 'All',
    logSearch: '',
    logQuickTag: 'All',
    logPage: 1
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDurationSec(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '—';
    return s + 's';
  }

  function formatMmSs(totalSec) {
    var sec = Math.max(0, Math.round(Number(totalSec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function formatStamp(ms, tz) {
    if (!ms) return '—';
    var dk = Solari.Time.getDateKeyInZone(ms, tz || DEFAULT_REPORT_TZ);
    var tm = Solari.Time.formatTimeInZone(ms, tz || DEFAULT_REPORT_TZ, true);
    return dk + ', ' + tm;
  }

  function parseUsOrIsoToIso(rawDate, fallbackMs, tz) {
    var txt = String(rawDate || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(txt)) return txt;
    var m = txt.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) {
      return m[3] + '-' + String(Number(m[1])).padStart(2, '0') + '-' + String(Number(m[2])).padStart(2, '0');
    }
    return fallbackMs ? Solari.Time.getDateKeyInZone(fallbackMs, tz || DEFAULT_REPORT_TZ) : '';
  }

  function getHourInZone(ms, tz) {
    try {
      var fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz || DEFAULT_REPORT_TZ, hour: 'numeric', hour12: false });
      var val = Number(fmt.format(new Date(ms)));
      return isNaN(val) ? new Date(ms).getUTCHours() : (val === 24 ? 0 : val);
    } catch (e) {
      return new Date(ms).getUTCHours();
    }
  }

  function formatHourLabel(hr) {
    var h = ((Number(hr) % 24) + 24) % 24;
    if (h === 0) return '12 AM';
    if (h < 12) return h + ' AM';
    if (h === 12) return '12 PM';
    return (h - 12) + ' PM';
  }

  function getClientList() {
    var raw = (Solari.Store && Solari.Store.getClients) ? Solari.Store.getClients() : ['iPermit'];
    var names = raw.map(function (c) {
      return typeof c === 'string' ? c : (c && c.name ? String(c.name) : '');
    }).filter(function (name) {
      return name && name.toLowerCase() !== 'solari management';
    });
    return names.length ? names : ['iPermit'];
  }

  function getAllWorkflows(clientFilter) {
    var all = (Solari.Store && Solari.Store.getAllProjects) ? Solari.Store.getAllProjects() : [];
    return all.filter(function (p) {
      if (!p || p.internal) return false;
      if (clientFilter && clientFilter !== 'All' && p.client !== clientFilter) return false;
      return true;
    });
  }

  function getUnifiedTransactions(state, overrideTz) {
    var tz = overrideTz || state.selectedTimezone || DEFAULT_REPORT_TZ;
    var empByName = {};
    var empById = {};
    (state.employees || []).forEach(function (e) {
      if (e) {
        empById[e.id] = e;
        if (e.name) empByName[e.name.toLowerCase()] = e;
      }
    });
    var list = [];

    (state.invoicingTracker || []).forEach(function (r) {
      if (!r) return;
      var completedAt = Number(r.completedAt || r.updatedAt || r.createdAt || Solari.Time.now());
      var hSec = Math.max(0, Number(r.handlingSec) || 0);
      var startedAt = Number(r.startedAt) || (completedAt - hSec * 1000);
      var isoTracker = parseUsOrIsoToIso(r.date, completedAt, tz);
      var isoCompleted = Solari.Time.getDateKeyInZone(completedAt, tz);
      var empObj = (r.agentId && empById[r.agentId]) || (r.agentName && empByName[String(r.agentName).toLowerCase()]) || null;
      var normStatus = (!r.status || r.status === 'Completed') ? 'Invoiced' : r.status;
      var needsReview = Boolean(r.needsReview || r.heldForJenReview || r.feesInExt);
      var feeFlag = r.feesInExt && needsReview
        ? 'Fees in Ext + Review'
        : (r.feesInExt ? 'Fees in Ext' : (needsReview ? 'Needs Review' : 'Standard'));
      var slaBucket = !hSec ? 'Untimed' : (hSec <= 300 ? 'Standard (<=5m)' : 'Extended (>5m)');
      list.push({
        id: r.id,
        sourceType: 'invoicing',
        instanceId: r.instanceId || r.id,
        refNumber: r.jobId || '—',
        secondaryRef: r.qbInvoiceNumber || '',
        dateUs: r.date || isoTracker,
        isoTrackerDate: isoTracker,
        isoCompletedDate: isoCompleted,
        hourOfDay: getHourInZone(completedAt, tz),
        clientName: r.clientName || 'iPermit',
        workflowId: 'ipermit-invoice',
        workflowName: 'Invoice',
        company: r.company || 'Unspecified',
        agentName: r.agentName || (empObj && empObj.name) || 'Jeneza Gallego',
        agentEmail: r.agentEmail || (empObj && empObj.email) || '',
        status: normStatus,
        feeFlag: feeFlag,
        needsReview: needsReview,
        reviewNote: String(r.reviewNote || ''),
        slaBucket: slaBucket,
        handlingSec: hSec,
        startedAt: startedAt,
        completedAt: completedAt,
        notes: r.notes || '',
        raw: r
      });
    });

    (state.workspaceLogs || []).forEach(function (l) {
      if (!l) return;
      var proj = (Solari.Store && Solari.Store.getProjectById) ? Solari.Store.getProjectById(l.workflowId) : null;
      var completedAt = Number(l.completedAt || l.createdAt || Solari.Time.now());
      var hSec = Math.max(0, Number(l.handlingSec) || 0);
      var startedAt = Number(l.startedAt) || (completedAt - hSec * 1000);
      var iso = Solari.Time.getDateKeyInZone(completedAt, tz);
      var empObj = (l.employeeId && empById[l.employeeId]) || null;
      var slaBucket = !hSec ? 'Untimed' : (hSec <= 300 ? 'Standard (<=5m)' : 'Extended (>5m)');
      list.push({
        id: l.id,
        sourceType: 'workflow',
        instanceId: l.instanceId || l.id,
        refNumber: l.caseNumber || '—',
        secondaryRef: '',
        dateUs: iso,
        isoTrackerDate: iso,
        isoCompletedDate: iso,
        hourOfDay: getHourInZone(completedAt, tz),
        clientName: l.clientName || (proj && proj.client) || 'iPermit',
        workflowId: l.workflowId || 'ipermit-permit-application',
        workflowName: l.workflowName || (proj && proj.name) || l.workflowId,
        company: l.municipality || '—',
        agentName: l.employeeName || (empObj && empObj.name) || 'Agent',
        agentEmail: l.agentEmail || (empObj && empObj.email) || '',
        status: l.status || 'Completed',
        feeFlag: l.needsReview ? 'Needs Review' : 'Standard',
        needsReview: Boolean(l.needsReview),
        reviewNote: String(l.reviewNote || ''),
        slaBucket: slaBucket,
        handlingSec: hSec,
        startedAt: startedAt,
        completedAt: completedAt,
        notes: l.notes || '',
        raw: l
      });
    });

    list.sort(function (a, b) {
      return (b.completedAt || 0) - (a.completedAt || 0);
    });
    return list;
  }

  function getDateBoundsForPreset(state) {
    var tz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz);
    var p = repUi.preset || 'all';
    if (p === 'all') return { start: '', end: '' };
    if (p === 'today') return { start: todayKey, end: todayKey };
    if (p === 'yesterday') {
      var y = Solari.Time.shiftDateKey(todayKey, -1);
      return { start: y, end: y };
    }
    if (p === 'last-7d') return { start: Solari.Time.shiftDateKey(todayKey, -6), end: todayKey };
    if (p === 'last-14d') return { start: Solari.Time.shiftDateKey(todayKey, -13), end: todayKey };
    if (p === 'this-week' || p === 'last-week') {
      var parts = todayKey.split('-').map(Number);
      var d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
      var wd = d.getUTCDay();
      var diffMon = wd === 0 ? -6 : (1 - wd);
      var monThis = Solari.Time.shiftDateKey(todayKey, diffMon);
      if (p === 'this-week') return { start: monThis, end: Solari.Time.shiftDateKey(monThis, 6) };
      var monLast = Solari.Time.shiftDateKey(monThis, -7);
      return { start: monLast, end: Solari.Time.shiftDateKey(monLast, 6) };
    }
    if (p === 'this-month') return { start: todayKey.slice(0, 7) + '-01', end: todayKey };
    if (p === 'last-month') {
      var mp = todayKey.split('-').map(Number);
      var pmY = mp[1] === 1 ? (mp[0] - 1) : mp[0];
      var pmM = mp[1] === 1 ? 12 : (mp[1] - 1);
      var lastDay = new Date(Date.UTC(mp[0], mp[1] - 1, 0)).getUTCDate();
      var ym = pmY + '-' + String(pmM).padStart(2, '0');
      return { start: ym + '-01', end: ym + '-' + String(lastDay).padStart(2, '0') };
    }
    if (p === 'custom') return { start: repUi.customStart || '', end: repUi.customEnd || '' };
    return { start: '', end: '' };
  }

  function getFilteredTransactions(state) {
    var all = getUnifiedTransactions(state);
    var bounds = getDateBoundsForPreset(state);
    return all.filter(function (tx) {
      if (repUi.selectedClient !== 'All' && tx.clientName !== repUi.selectedClient) return false;
      if (repUi.selectedWfId !== 'All' && tx.workflowId !== repUi.selectedWfId) return false;
      if (repUi.agent !== 'All' && tx.agentName !== repUi.agent) return false;
      var iso = repUi.dateBasis === 'trackerDate' ? tx.isoTrackerDate : tx.isoCompletedDate;
      if (bounds.start && iso && iso < bounds.start) return false;
      if (bounds.end && iso && iso > bounds.end) return false;
      if (repUi.shiftWindow === 'morning' && (tx.hourOfDay < 6 || tx.hourOfDay >= 14)) return false;
      if (repUi.shiftWindow === 'afternoon' && (tx.hourOfDay < 14 || tx.hourOfDay >= 22)) return false;
      if (repUi.shiftWindow === 'night' && (tx.hourOfDay >= 6 && tx.hourOfDay < 22)) return false;
      return true;
    });
  }

  function computeAhtAvg(rows) {
    var timed = (rows || []).filter(function (r) { return Number(r.handlingSec) > 0; });
    if (!timed.length) return 0;
    return Math.round(timed.reduce(function (acc, r) { return acc + Number(r.handlingSec); }, 0) / timed.length);
  }

  function computeAvgInvoicesPerHour(rows, tz) {
    var list = rows || [];
    if (!list.length) return 0;
    var buckets = {};
    var bucketCount = 0;
    var zone = tz || DEFAULT_REPORT_TZ;
    list.forEach(function (tx) {
      if (!tx) return;
      var dk = tx.isoCompletedDate || tx.isoTrackerDate || (tx.completedAt ? Solari.Time.getDateKeyInZone(tx.completedAt, zone) : 'day');
      var hr = (typeof tx.hourOfDay === 'number') ? tx.hourOfDay : (tx.completedAt ? getHourInZone(tx.completedAt, zone) : 0);
      var k = dk + '|' + hr;
      if (!buckets[k]) {
        buckets[k] = true;
        bucketCount++;
      }
    });
    return bucketCount > 0 ? Number((list.length / bucketCount).toFixed(1)) : 0;
  }

  function isCompletedDisposition(st) {
    return st === 'Invoiced' || st === 'Completed' || st === 'Submitted' || st === 'Approved';
  }

  function buildCompanyBreakdown(rows, tz) {
    var zone = tz || DEFAULT_REPORT_TZ;
    var map = {};
    (rows || []).forEach(function (tx) {
      var c = String((tx && tx.company) || 'Unspecified').trim() || 'Unspecified';
      if (!map[c]) {
        map[c] = {
          company: c,
          total: 0,
          invoiced: 0,
          completed: 0,
          onHold: 0,
          pending: 0,
          flagged: 0,
          feesExt: 0,
          ahtSum: 0,
          ahtCnt: 0,
          avgAhtSec: 0,
          completionRate: 0,
          firstDate: '',
          lastDate: '',
          agentsMap: {},
          agents: [],
          rows: []
        };
      }
      var rec = map[c];
      rec.total++;
      rec.rows.push(tx);
      if (isCompletedDisposition(tx.status)) {
        rec.completed++;
        if (tx.status === 'Invoiced' || tx.status === 'Completed') rec.invoiced++;
      } else {
        rec.pending++;
        if (tx.status === 'On Hold') rec.onHold++;
      }
      if (tx.needsReview) rec.flagged++;
      if (tx.feeFlag !== 'Standard') rec.feesExt++;
      if (Number(tx.handlingSec) > 0) {
        rec.ahtSum += Number(tx.handlingSec);
        rec.ahtCnt++;
      }
      if (tx.agentName) rec.agentsMap[tx.agentName] = true;
      var dIso = (tx.completedAt ? Solari.Time.getDateKeyInZone(tx.completedAt, zone) : '') || tx.isoCompletedDate || tx.isoTrackerDate || '';
      if (dIso) {
        if (!rec.firstDate || dIso < rec.firstDate) rec.firstDate = dIso;
        if (!rec.lastDate || dIso > rec.lastDate) rec.lastDate = dIso;
      }
    });
    return Object.keys(map).map(function (k) {
      var rec = map[k];
      rec.rows.sort(function (a, b) { return (Number(b.completedAt) || 0) - (Number(a.completedAt) || 0); });
      rec.avgAhtSec = rec.ahtCnt ? Math.round(rec.ahtSum / rec.ahtCnt) : 0;
      rec.completionRate = rec.total ? Math.round((rec.completed / rec.total) * 100) : 0;
      rec.agents = Object.keys(rec.agentsMap).sort();
      return rec;
    }).sort(function (a, b) {
      return b.total - a.total || a.company.localeCompare(b.company);
    });
  }

  function getBusinessInvoiceSummary(state, businessName, opts) {
    var o = opts || {};
    var tz = o.timezone || DEFAULT_REPORT_TZ;
    var target = String(businessName || 'Unspecified').trim() || 'Unspecified';
    var pool = o.scope === 'reporting'
      ? getFilteredTransactions(state)
      : getUnifiedTransactions(state, tz).filter(function (tx) { return tx.sourceType === 'invoicing'; });
    var matched = pool.filter(function (tx) {
      return String((tx && tx.company) || 'Unspecified').trim() === target;
    });
    if (!matched.length) {
      var lowTarget = target.toLowerCase();
      matched = pool.filter(function (tx) {
        return String((tx && tx.company) || 'Unspecified').trim().toLowerCase() === lowTarget;
      });
    }
    var statusCounts = {};
    var agentCounts = {};
    matched.forEach(function (tx) {
      var st = tx.status || 'Pending';
      statusCounts[st] = (statusCounts[st] || 0) + 1;
      var ag = tx.agentName || 'Team Member';
      agentCounts[ag] = (agentCounts[ag] || 0) + 1;
    });
    var breakdown = buildCompanyBreakdown(matched, tz)[0] || {
      company: target,
      total: 0,
      invoiced: 0,
      completed: 0,
      onHold: 0,
      pending: 0,
      flagged: 0,
      feesExt: 0,
      avgAhtSec: 0,
      completionRate: 0,
      firstDate: '',
      lastDate: '',
      agents: [],
      rows: []
    };
    return Object.assign({}, breakdown, {
      company: target,
      timezone: tz,
      statusCounts: statusCounts,
      agentCounts: agentCounts
    });
  }

  function renderBusinessSummaryTab(rows, state) {
    var tz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var bizListAll = buildCompanyBreakdown(rows, tz);
    var q = String(repUi.bizSearch || '').trim().toLowerCase();
    var filtered = q
      ? bizListAll.filter(function (b) { return b.company.toLowerCase().indexOf(q) !== -1; })
      : bizListAll.slice();
    var sortBy = repUi.bizSort || 'total';
    filtered.sort(function (a, b) {
      if (sortBy === 'name') return a.company.localeCompare(b.company);
      if (sortBy === 'flagged') return b.flagged - a.flagged || b.total - a.total || a.company.localeCompare(b.company);
      if (sortBy === 'aht') return b.avgAhtSec - a.avgAhtSec || b.total - a.total || a.company.localeCompare(b.company);
      return b.total - a.total || a.company.localeCompare(b.company);
    });
    var totalFiled = rows.length;
    var topBiz = bizListAll[0] || null;
    var totalFlagged = rows.filter(function (r) { return r && r.needsReview; }).length;
    var tableRowsHtml = filtered.map(function (b, idx) {
      var share = totalFiled ? ((b.total / totalFiled) * 100).toFixed(1) + '%' : '0%';
      var rangeTxt = (b.firstDate && b.lastDate)
        ? (b.firstDate === b.lastDate ? b.firstDate : (b.firstDate + ' → ' + b.lastDate))
        : '—';
      return '<tr>' +
        '<td class="tabular" style="color:var(--text-muted); font-weight:700;">#' + (idx + 1) + '</td>' +
        '<td><button type="button" class="btn-ghost" data-action="open-business-summary" data-business="' + esc(b.company) + '" data-scope="reporting" style="padding:0; text-align:left; font-weight:700; color:var(--primary, #2563eb); text-decoration:underline;">' + esc(b.company) + '</button></td>' +
        '<td class="tabular"><strong>' + b.total + '</strong> <span style="font-size:11px; color:var(--text-muted);">(' + share + ')</span></td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + b.completed + ' <span style="font-size:10.5px; color:var(--text-muted);">(' + b.completionRate + '%)</span></td>' +
        '<td class="tabular">' + (b.onHold ? '<span class="status-pill status-late" style="font-size:10.5px;">' + b.onHold + '</span>' : '0') + '</td>' +
        '<td class="tabular">' + (b.flagged ? '<span class="status-pill status-break" style="font-size:10.5px;">&#128681; ' + b.flagged + '</span>' : '0') + '</td>' +
        '<td class="tabular">' + formatDurationSec(b.avgAhtSec) + '</td>' +
        '<td class="tabular" style="font-size:11.5px; color:var(--text-muted);">' + esc(rangeTxt) + '</td>' +
        '<td><button type="button" class="rep-inspect-btn" data-action="open-business-summary" data-business="' + esc(b.company) + '" data-scope="reporting">Summarize ↗</button></td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="rep-kpi-5" style="margin-bottom:14px; grid-template-columns:repeat(4, minmax(0, 1fr));">' +
        '<div class="rep-kpi-card accent-navy">' +
          '<div class="rep-kpi-title">UNIQUE BUSINESSES</div>' +
          '<div class="rep-kpi-num tabular" style="color:#312e81;">' + bizListAll.length + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Click any business name to summarize invoices</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-emerald">' +
          '<div class="rep-kpi-title">TOTAL INVOICES FILED</div>' +
          '<div class="rep-kpi-num tabular" style="color:#059669;">' + totalFiled + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Across ' + filtered.length + ' matching business account(s)</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-cyan">' +
          '<div class="rep-kpi-title">TOP BUSINESS ACCOUNT</div>' +
          '<div class="rep-kpi-num tabular" style="color:#0284c7; font-size:16px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="' + esc(topBiz ? topBiz.company : '—') + '">' + esc(topBiz ? topBiz.company : '—') + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">' + (topBiz ? (topBiz.total + ' filed (' + topBiz.completionRate + '% done)') : 'No filings') + '</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-amber">' +
          '<div class="rep-kpi-title">FLAGGED ACROSS BUSINESSES</div>' +
          '<div class="rep-kpi-num tabular" style="color:#d97706;">' + totalFlagged + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Needs review / priority items</div>' +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<div>' +
            '<h2 class="card-title">&#127970; Business Names &mdash; Filed Invoices Summary (' + filtered.length + ' of ' + bizListAll.length + ')</h2>' +
            '<div style="font-size:11.5px; color:var(--text-muted);">Click any business name or <strong>Summarize ↗</strong> to inspect every invoice filed for that business.</div>' +
          '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
            '<input id="rep-biz-search" class="input" type="search" value="' + esc(repUi.bizSearch) + '" placeholder="Search business name..." style="width:220px; padding:5px 9px; font-size:12px;" />' +
            '<select id="rep-biz-sort" class="select" style="width:auto; padding:5px 9px; font-size:12px;">' +
              '<option value="total"' + (repUi.bizSort === 'total' ? ' selected' : '') + '>Sort: Most Filed</option>' +
              '<option value="name"' + (repUi.bizSort === 'name' ? ' selected' : '') + '>Sort: Business Name (A-Z)</option>' +
              '<option value="flagged"' + (repUi.bizSort === 'flagged' ? ' selected' : '') + '>Sort: Most Flagged</option>' +
              '<option value="aht"' + (repUi.bizSort === 'aht' ? ' selected' : '') + '>Sort: Highest Avg AHT</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap" style="max-height:520px; overflow-y:auto;">' +
          '<table>' +
            '<thead><tr><th>Rank</th><th>Business Name</th><th>Total Filed</th><th>Invoiced / Done</th><th>On Hold</th><th>Flagged</th><th>Avg AHT</th><th>Filing Dates</th><th>Summary</th></tr></thead>' +
            '<tbody>' + (tableRowsHtml || '<tr><td colspan="9" class="empty-state">No businesses match your search.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function renderOverviewTab(rows, state) {
    var total = rows.length;
    var completedRows = rows.filter(function (r) { return isCompletedDisposition(r.status); });
    var completedCnt = completedRows.length;
    var pctComp = total ? Math.round((completedCnt / total) * 100) : 0;

    var agentMap = {};
    var dayMap = {};
    var hourPeakMap = {};
    rows.forEach(function (tx) {
      var ag = tx.agentName || 'Agent';
      if (!agentMap[ag]) agentMap[ag] = { name: ag, count: 0, ahtSum: 0, ahtCnt: 0 };
      agentMap[ag].count++;
      if (tx.handlingSec > 0) { agentMap[ag].ahtSum += tx.handlingSec; agentMap[ag].ahtCnt++; }

      var dk = repUi.dateBasis === 'trackerDate' ? tx.isoTrackerDate : tx.isoCompletedDate;
      dayMap[dk] = (dayMap[dk] || 0) + 1;

      var hk = dk + ' ' + formatHourLabel(tx.hourOfDay);
      hourPeakMap[hk] = (hourPeakMap[hk] || 0) + 1;
    });

    var agentList = Object.keys(agentMap).map(function (k) { return agentMap[k]; }).sort(function (a, b) {
      return b.count - a.count || a.name.localeCompare(b.name);
    });
    var repTz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var topProducer = agentList[0] ? agentList[0].name : '—';
    var avgAht = computeAhtAvg(rows);
    var avgInvPerHr = computeAvgInvoicesPerHour(rows, repTz);

    var dayRowsMap = {};
    rows.forEach(function (tx) {
      var dk = repUi.dateBasis === 'trackerDate' ? tx.isoTrackerDate : tx.isoCompletedDate;
      if (!dk) return;
      if (!dayRowsMap[dk]) dayRowsMap[dk] = [];
      dayRowsMap[dk].push(tx);
    });
    var dailyBreakdownRows = Object.keys(dayRowsMap).sort().reverse().map(function (dk) {
      var list = dayRowsMap[dk];
      var invC = list.filter(function (r) { return isCompletedDisposition(r.status); }).length;
      var holdC = list.filter(function (r) { return r.status === 'On Hold'; }).length;
      var flagC = list.filter(function (r) { return r.needsReview; }).length;
      var dPerHr = computeAvgInvoicesPerHour(list, repTz);
      var dAht = computeAhtAvg(list);
      return { dateKey: dk, total: list.length, invoiced: invC, onHold: holdC, flagged: flagC, avgPerHr: dPerHr, avgAhtSec: dAht };
    });
    var dailyBreakdownHtml = dailyBreakdownRows.slice(0, 14).map(function (d) {
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(d.dateKey) + '</strong></td>' +
        '<td class="tabular"><strong>' + d.total + '</strong></td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + d.invoiced + '</td>' +
        '<td class="tabular">' + (d.onHold || 0) + '</td>' +
        '<td class="tabular">' + (d.flagged || 0) + '</td>' +
        '<td class="tabular"><strong style="font-size:13.5px; color:#d97706;">' + (d.avgPerHr ? (d.avgPerHr + ' / hr') : '0 / hr') + '</strong>' +
          '<div style="font-size:10.5px; color:var(--text-muted);">AHT: ' + (d.avgAhtSec ? (d.avgAhtSec + 's') : '—') + '</div></td>' +
      '</tr>';
    }).join('');

    var dayKeys = Object.keys(dayMap).filter(Boolean).sort();
    var peakDayKey = '';
    var peakDayVal = 0;
    dayKeys.forEach(function (k) {
      if (dayMap[k] > peakDayVal) { peakDayVal = dayMap[k]; peakDayKey = k; }
    });
    var peakHrVal = 0;
    Object.keys(hourPeakMap).forEach(function (k) {
      if (hourPeakMap[k] > peakHrVal) peakHrVal = hourPeakMap[k];
    });

    var minD = dayKeys[0] || '—';
    var maxD = dayKeys[dayKeys.length - 1] || '—';
    var maxBar = Math.max(1, peakDayVal);

    var barColsHtml = dayKeys.slice(-14).map(function (dk) {
      var val = dayMap[dk] || 0;
      var hPct = Math.max(6, Math.round((val / maxBar) * 100));
      var lbl = dk.length === 10 ? dk.slice(5).replace('-', '/') : dk;
      return '<div class="rep-bar-col">' +
        '<div class="rep-bar-val tabular">' + val + '</div>' +
        '<div class="rep-bar-fill" style="height:' + hPct + '%;"></div>' +
        '<div class="rep-bar-lbl tabular">' + esc(lbl) + '</div>' +
      '</div>';
    }).join('') || '<div class="empty-state">No volume across selected date range.</div>';

    var leaderHtml = agentList.map(function (ag, idx) {
      var share = total ? ((ag.count / total) * 100).toFixed(1) : '0.0';
      var ahtTxt = ag.ahtCnt ? formatDurationSec(Math.round(ag.ahtSum / ag.ahtCnt)) : '—';
      return '<tr>' +
        '<td class="tabular" style="color:var(--text-muted); font-weight:700;">#' + (idx + 1) + '</td>' +
        '<td><strong>' + esc(ag.name) + '</strong></td>' +
        '<td class="tabular"><strong>' + ag.count + '</strong></td>' +
        '<td><div class="rep-share-wrap"><div class="rep-share-track"><div class="rep-share-fill" style="width:' + share + '%;"></div></div><span class="tabular" style="font-size:11.5px;">' + share + '%</span></div></td>' +
        '<td class="tabular">' + esc(ahtTxt) + '</td>' +
      '</tr>';
    }).join('');

    var compBreakdown = buildCompanyBreakdown(rows, state.selectedTimezone || DEFAULT_REPORT_TZ);
    var compRowsHtml = compBreakdown.slice(0, 12).map(function (c) {
      var share = total ? ((c.total / total) * 100).toFixed(1) + '%' : '0%';
      return '<tr>' +
        '<td style="max-width:170px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="' + esc(c.company) + '"><button type="button" class="btn-ghost" data-action="open-business-summary" data-business="' + esc(c.company) + '" data-scope="reporting" style="padding:0; font-weight:700; color:var(--primary, #2563eb); text-decoration:underline; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:inline-block;">' + esc(c.company) + '</button></td>' +
        '<td class="tabular">' + c.total + '</td>' +
        '<td class="tabular">' + share + '</td>' +
        '<td class="tabular">' + (c.pending ? '<span class="status-pill status-break" style="font-size:10.5px;">' + c.pending + '</span>' : '0') + '</td>' +
      '</tr>';
    }).join('');

    var slaBuckets = ['Standard (<=5m)', 'Extended (>5m)', 'Untimed'].map(function (bName) {
      var bRows = rows.filter(function (r) { return r.slaBucket === bName; });
      var bShare = total ? ((bRows.length / total) * 100).toFixed(1) + '%' : '0%';
      var bAvg = computeAhtAvg(bRows);
      var pillCls = bName.indexOf('Standard') !== -1 ? 'status-in' : (bName.indexOf('Extended') !== -1 ? 'status-late' : 'status-break');
      return '<tr>' +
        '<td><span class="status-pill ' + pillCls + '" style="font-size:10.5px;">' + esc(bName) + '</span></td>' +
        '<td class="tabular">' + bRows.length + '</td>' +
        '<td class="tabular">' + bShare + '</td>' +
        '<td class="tabular">' + formatDurationSec(bAvg) + '</td>' +
      '</tr>';
    }).join('');

    var statusMap = {};
    rows.forEach(function (r) {
      var st = r.status || 'Pending';
      statusMap[st] = (statusMap[st] || 0) + 1;
    });
    var statusMixHtml = Object.keys(statusMap).sort(function (a, b) { return statusMap[b] - statusMap[a]; }).map(function (st) {
      var cnt = statusMap[st];
      var feesCnt = rows.filter(function (r) { return r.status === st && r.feeFlag !== 'Standard'; }).length;
      return '<tr>' +
        '<td><strong>' + esc(st) + '</strong></td>' +
        '<td class="tabular">' + cnt + '</td>' +
        '<td class="tabular">' + (feesCnt ? '<span class="status-pill status-late" style="font-size:10.5px;">' + feesCnt + ' fees in ext</span>' : '—') + '</td>' +
      '</tr>';
    }).join('');

    var detailRowsHtml = rows.slice(0, 60).map(function (tx) {
      var stCls = isCompletedDisposition(tx.status) ? 'status-in' : (tx.status.indexOf('Fees') !== -1 ? 'status-late' : 'status-break');
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(tx.refNumber) + '</strong></td>' +
        '<td class="tabular">' + esc(tx.secondaryRef || '—') + '</td>' +
        '<td>' + esc(tx.agentName) + '</td>' +
        '<td style="max-width:200px;"><strong>' + esc(tx.company) + '</strong></td>' +
        '<td>' + esc(tx.workflowName) + '</td>' +
        '<td>' + (tx.needsReview ? '<span class="status-pill status-late" style="font-size:10.5px; background:#fef3c7; color:#92400e; border-color:#f59e0b;">&#128681; ' + esc(tx.feeFlag) + '</span>' : (tx.feeFlag !== 'Standard' ? '<span class="status-pill status-late" style="font-size:10.5px;">' + esc(tx.feeFlag) + '</span>' : '<span style="font-size:11.5px; color:var(--text-muted);">Standard</span>')) + (tx.reviewNote ? '<div style="font-size:10.5px; color:#92400e; margin-top:2px;">' + esc(tx.reviewNote) + '</div>' : '') + '</td>' +
        '<td class="tabular">' + formatDurationSec(tx.handlingSec) + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(tx.status) + '</span></td>' +
        '<td><button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + esc(tx.id) + '">Inspect</button></td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="rep-kpi-5">' +
        '<div class="rep-kpi-card accent-navy">' +
          '<div class="rep-kpi-title">TOTAL PRODUCTION OUTPUTS</div>' +
          '<div class="rep-kpi-num tabular" style="color:#312e81;">' + total + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Across ' + dayKeys.length + ' day(s) (' + esc(minD) + ' to ' + esc(maxD) + ')</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-emerald">' +
          '<div class="rep-kpi-title">' + (repUi.selectedWfId === 'ipermit-invoice' ? 'INVOICED ITEMS' : 'INVOICED / COMPLETED ITEMS') + '</div>' +
          '<div class="rep-kpi-num tabular" style="color:#059669;">' + completedCnt + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">' + pctComp + '% Invoiced / Completed rate</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-cyan">' +
          '<div class="rep-kpi-title">ACTIVE AGENTS</div>' +
          '<div class="rep-kpi-num tabular" style="color:#0284c7;">' + agentList.length + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Top producer: ' + esc(topProducer) + '</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-amber">' +
          '<div class="rep-kpi-title">AVG INVOICES PROCESSED / HR</div>' +
          '<div class="rep-kpi-num tabular" style="color:#d97706;">' + (avgInvPerHr ? (avgInvPerHr + ' <span style="font-size:13px; font-weight:700;">/ hr</span>') : '0 <span style="font-size:13px; font-weight:700;">/ hr</span>') + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted);">AHT: ' + (avgAht ? avgAht + 's' : '0s') + ' per item</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-purple">' +
          '<div class="rep-kpi-title">PEAK DAILY / HOURLY OUTPUT</div>' +
          '<div class="rep-kpi-num tabular" style="color:#7c3aed;">' + peakDayVal + ' <span style="font-size:13px; font-weight:600; color:var(--text-muted);">/ day</span></div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Peak day: ' + esc(peakDayKey ? peakDayKey.slice(5).replace('-', '/') : '—') + ' &bull; Peak hr: ' + peakHrVal + '/hr</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">Daily Volume Chart &amp; Hourly Throughput</h2><div style="font-size:11.5px; color:var(--text-muted);">Daily production trend &amp; Average Invoices Processed / Hour</div></div><span class="status-pill status-billable tabular">Total: ' + total + '</span></div>' +
          '<div class="rep-bar-chart">' + barColsHtml + '</div>' +
          '<div class="table-wrap" style="margin-top:12px; max-height:210px; overflow-y:auto;">' +
            '<table><thead><tr><th>Date</th><th>Total</th><th>Done</th><th>Hold</th><th>Flag</th><th>Avg Inv / Hr (AHT)</th></tr></thead>' +
            '<tbody>' + (dailyBreakdownHtml || '<tr><td colspan="6" class="empty-state">No daily data.</td></tr>') + '</tbody></table>' +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">Agent Leaderboard</h2><div style="font-size:11.5px; color:var(--text-muted);">Ranked production volume, output share %, and Average Handle Time (AHT)</div></div><span class="status-pill status-in tabular">' + agentList.length + ' Agents</span></div>' +
          '<div class="table-wrap" style="max-height:220px; overflow-y:auto;">' +
            '<table><thead><tr><th>Rank</th><th>Agent Name</th><th>Outputs</th><th>Share %</th><th>Avg AHT</th></tr></thead>' +
            '<tbody>' + (leaderHtml || '<tr><td colspan="5" class="empty-state">No agent outputs yet.</td></tr>') + '</tbody></table>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-3" style="margin-bottom:14px;">' +
        '<div class="card" style="border-top:3px solid #6366f1;">' +
          '<div class="card-header"><div><h2 class="card-title" style="font-size:14px;">Company Breakdown (' + compBreakdown.length + ')</h2><div style="font-size:11px; color:var(--text-muted);">Click a business to summarize invoices</div></div><button type="button" class="btn btn-secondary btn-xs" data-action="rep-subtab" data-tab="businesses">All Businesses &rarr;</button></div>' +
          '<div class="table-wrap" style="max-height:220px; overflow-y:auto;"><table><thead><tr><th>Company</th><th>Total</th><th>Share %</th><th>Pending</th></tr></thead><tbody>' +
            (compRowsHtml || '<tr><td colspan="4" class="empty-state">No company data.</td></tr>') +
          '</tbody></table></div>' +
        '</div>' +
        '<div class="card" style="border-top:3px solid #0ea5e9;">' +
          '<div class="card-header"><div><h2 class="card-title" style="font-size:14px;">5-Minute AHT SLA Complexity Rule</h2><div style="font-size:11px; color:var(--text-muted);">Standard (&lt;=5m / 300s) vs. Extended (&gt;5m)</div></div></div>' +
          '<div class="table-wrap"><table><thead><tr><th>SLA Bucket</th><th>Count</th><th>Share %</th><th>Avg AHT</th></tr></thead><tbody>' + slaBuckets + '</tbody></table></div>' +
        '</div>' +
        '<div class="card" style="border-top:3px solid #d97706;">' +
          '<div class="card-header"><div><h2 class="card-title" style="font-size:14px;">Disposition &amp; Fee Flags Mix</h2><div style="font-size:11px; color:var(--text-muted);">External notes fee flags &amp; QA outcomes</div></div></div>' +
          '<div class="table-wrap"><table><thead><tr><th>Status</th><th>Items</th><th>Fees in Ext</th></tr></thead><tbody>' +
            (statusMixHtml || '<tr><td colspan="3" class="empty-state">No dispositions.</td></tr>') +
          '</tbody></table></div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><div><h2 class="card-title">Workflow Execution Details (' + esc(repUi.selectedClient + ' — ' + repUi.selectedWfId) + ')</h2><div style="font-size:11.5px; color:var(--text-muted);">Live client-facing production records with AHT &amp; External Fee Flags</div></div><span class="status-pill status-billable tabular">' + total + ' Total Records</span></div>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Job ID / Ref #</th><th>QB Inv #</th><th>Agent Name</th><th>Company / Account</th><th>Workflow</th><th>QA / Review Flag</th><th>AHT (s)</th><th>Outcome</th><th>Inspect</th></tr></thead>' +
          '<tbody>' + (detailRowsHtml || '<tr><td colspan="9" class="empty-state">No records match the current filters.</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>';
  }

  function renderPivotTab(rows) {
    var dates = {};
    var comps = {};
    var flags = {};
    rows.forEach(function (r) {
      if (r.dateUs) dates[r.dateUs] = true;
      if (r.company) comps[r.company] = true;
      if (r.feeFlag) flags[r.feeFlag] = true;
    });

    var sliced = rows.filter(function (r) {
      if (repUi.pivotDate !== 'All' && r.dateUs !== repUi.pivotDate) return false;
      if (repUi.pivotCompany !== 'All' && r.company !== repUi.pivotCompany) return false;
      if (repUi.pivotFlag !== 'All' && r.feeFlag !== repUi.pivotFlag) return false;
      return true;
    });

    var statuses = [];
    var stSet = {};
    sliced.forEach(function (r) {
      var st = r.status || 'Pending';
      if (!stSet[st]) { stSet[st] = true; statuses.push(st); }
    });
    if (!statuses.length) statuses = ['Invoiced', 'On Hold', 'Pending'];

    var agentAgg = {};
    sliced.forEach(function (r) {
      var ag = r.agentName || 'Agent';
      if (!agentAgg[ag]) agentAgg[ag] = { name: ag, byStatus: {}, total: 0, ahtSum: 0, ahtCnt: 0 };
      var st = r.status || 'Pending';
      agentAgg[ag].byStatus[st] = (agentAgg[ag].byStatus[st] || 0) + 1;
      agentAgg[ag].total++;
      if (r.handlingSec > 0) { agentAgg[ag].ahtSum += r.handlingSec; agentAgg[ag].ahtCnt++; }
    });
    var agentNames = Object.keys(agentAgg).sort();

    var outcomeRowsHtml = agentNames.map(function (ag) {
      var obj = agentAgg[ag];
      var avgA = obj.ahtCnt ? Math.round(obj.ahtSum / obj.ahtCnt) + 's' : '—';
      return '<tr><td><strong>' + esc(ag) + '</strong></td>' +
        statuses.map(function (st) { return '<td class="tabular">' + (obj.byStatus[st] || '-') + '</td>'; }).join('') +
        '<td class="tabular"><strong>' + obj.total + '</strong></td>' +
        '<td class="tabular">' + avgA + '</td></tr>';
    }).join('');

    var grandBySt = {};
    statuses.forEach(function (st) {
      grandBySt[st] = sliced.filter(function (r) { return (r.status || 'Pending') === st; }).length;
    });

    var secDimKey = repUi.pivotDim || 'company';
    var dimVals = [];
    var dimSet = {};
    sliced.forEach(function (r) {
      var v = String(r[secDimKey] || '(Blank)');
      if (!dimSet[v]) { dimSet[v] = true; dimVals.push(v); }
    });
    dimVals = dimVals.slice(0, 10);

    var secRowsHtml = agentNames.map(function (ag) {
      var agRows = sliced.filter(function (r) { return (r.agentName || 'Agent') === ag; });
      return '<tr><td><strong>' + esc(ag) + '</strong></td>' +
        dimVals.map(function (dv) {
          var cnt = agRows.filter(function (r) { return String(r[secDimKey] || '(Blank)') === dv; }).length;
          return '<td class="tabular">' + (cnt || '-') + '</td>';
        }).join('') +
        '<td class="tabular"><strong>' + agRows.length + '</strong></td></tr>';
    }).join('');

    var matDimKey = repUi.matrixDim || 'company';
    var matRowsMap = {};
    sliced.forEach(function (r) {
      var rv = String(r[matDimKey] || '(Blank)');
      if (!matRowsMap[rv]) matRowsMap[rv] = { label: rv, total: 0, byAg: {} };
      matRowsMap[rv].total++;
      var ag = r.agentName || 'Agent';
      matRowsMap[rv].byAg[ag] = (matRowsMap[rv].byAg[ag] || 0) + 1;
    });
    var matList = Object.keys(matRowsMap).map(function (k) { return matRowsMap[k]; }).sort(function (a, b) {
      return b.total - a.total || a.label.localeCompare(b.label);
    });
    var matRowsHtml = matList.slice(0, 40).map(function (m) {
      return '<tr><td><strong>' + esc(m.label) + '</strong></td>' +
        agentNames.map(function (ag) { return '<td class="tabular">' + (m.byAg[ag] || '-') + '</td>'; }).join('') +
        '<td class="tabular"><strong>' + m.total + '</strong></td></tr>';
    }).join('');

    return '' +
      '<div class="rep-slicer-bar">' +
        '<span style="font-size:12px; font-weight:700; color:var(--text-muted);">&#9663; Pivot Slicers:</span>' +
        '<select id="rep-pivot-date" class="select" style="width:auto; padding:4px 8px; font-size:12px;"><option value="All">All Tracker Dates</option>' +
          Object.keys(dates).sort().reverse().map(function (d) { return '<option value="' + esc(d) + '"' + (repUi.pivotDate === d ? ' selected' : '') + '>' + esc(d) + '</option>'; }).join('') +
        '</select>' +
        '<select id="rep-pivot-company" class="select" style="width:auto; max-width:240px; padding:4px 8px; font-size:12px;"><option value="All">All Companies (' + Object.keys(comps).length + ')</option>' +
          Object.keys(comps).sort().map(function (c) { return '<option value="' + esc(c) + '"' + (repUi.pivotCompany === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
        '</select>' +
        '<select id="rep-pivot-flag" class="select" style="width:auto; padding:4px 8px; font-size:12px;"><option value="All">All Fee / QA Flags</option>' +
          Object.keys(flags).sort().map(function (f) { return '<option value="' + esc(f) + '"' + (repUi.pivotFlag === f ? ' selected' : '') + '>' + esc(f) + '</option>'; }).join('') +
        '</select>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">Outcome / Status Breakdown by Agent</h2><div style="font-size:11.5px; color:var(--text-muted);">Count of Status &amp; Average Handle Time (AHT) per Agent</div></div><span class="status-pill status-billable tabular">Total: ' + sliced.length + '</span></div>' +
          '<div class="table-wrap"><table>' +
            '<thead><tr><th>Agent Name</th>' + statuses.map(function (st) { return '<th>' + esc(st) + '</th>'; }).join('') + '<th>Grand Total</th><th>Avg AHT (s)</th></tr></thead>' +
            '<tbody>' + (outcomeRowsHtml || '<tr><td colspan="' + (statuses.length + 3) + '" class="empty-state">No records.</td></tr>') +
              (sliced.length ? '<tr style="background:var(--surface-subtle); font-weight:700;"><td>Grand Total</td>' + statuses.map(function (st) { return '<td class="tabular">' + (grandBySt[st] || 0) + '</td>'; }).join('') + '<td class="tabular">' + sliced.length + '</td><td class="tabular">' + formatDurationSec(computeAhtAvg(sliced)) + '</td></tr>' : '') +
            '</tbody></table></div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header" style="flex-wrap:wrap; gap:6px;">' +
            '<div><h2 class="card-title">Secondary Dimension Pivot by Agent</h2><div style="font-size:11.5px; color:var(--text-muted);">Dynamic breakdown across workflow fields</div></div>' +
            '<select id="rep-pivot-dim" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' +
              '<option value="company"' + (secDimKey === 'company' ? ' selected' : '') + '>Dimension: Company</option>' +
              '<option value="workflowName"' + (secDimKey === 'workflowName' ? ' selected' : '') + '>Dimension: Workflow</option>' +
              '<option value="feeFlag"' + (secDimKey === 'feeFlag' ? ' selected' : '') + '>Dimension: Fee / QA Flag</option>' +
              '<option value="dateUs"' + (secDimKey === 'dateUs' ? ' selected' : '') + '>Dimension: Date</option>' +
            '</select>' +
          '</div>' +
          '<div class="table-wrap" style="overflow-x:auto;"><table>' +
            '<thead><tr><th>Agent Name</th>' + dimVals.map(function (dv) { return '<th style="max-width:120px; overflow:hidden; text-overflow:ellipsis;">' + esc(dv) + '</th>'; }).join('') + '<th>Grand Total</th></tr></thead>' +
            '<tbody>' + (secRowsHtml || '<tr><td colspan="' + (dimVals.length + 2) + '" class="empty-state">No records.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<div><h2 class="card-title">Dimension &times; Agent Matrix Pivot</h2><div style="font-size:11.5px; color:var(--text-muted);">Cross-tabulation of rows against active Agent columns and Grand Totals</div></div>' +
          '<div style="display:flex; gap:8px; align-items:center;">' +
            '<select id="rep-matrix-dim" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' +
              '<option value="company"' + (matDimKey === 'company' ? ' selected' : '') + '>Row Dimension: Company</option>' +
              '<option value="workflowName"' + (matDimKey === 'workflowName' ? ' selected' : '') + '>Row Dimension: Workflow</option>' +
              '<option value="feeFlag"' + (matDimKey === 'feeFlag' ? ' selected' : '') + '>Row Dimension: Fee / QA Flag</option>' +
            '</select>' +
            '<span class="status-pill status-in tabular">' + matList.length + ' Rows &times; ' + agentNames.length + ' Agents</span>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap" style="max-height:360px; overflow:auto;"><table>' +
          '<thead><tr><th>' + esc(matDimKey === 'company' ? 'Company Name' : (matDimKey === 'workflowName' ? 'Workflow' : 'Fee / QA Flag')) + '</th>' +
            agentNames.map(function (ag) { return '<th>' + esc(ag) + '</th>'; }).join('') +
          '<th>Grand Total</th></tr></thead>' +
          '<tbody>' + (matRowsHtml || '<tr><td colspan="' + (agentNames.length + 2) + '" class="empty-state">No matrix rows.</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>';
  }

  function renderHourlyTab(rows, state) {
    var activeHoursMap = {};
    var agentSet = {};
    var matrix = {};
    rows.forEach(function (r) {
      var hr = Number(r.hourOfDay) || 0;
      var ag = r.agentName || 'Agent';
      activeHoursMap[hr] = true;
      agentSet[ag] = true;
      if (!matrix[ag]) matrix[ag] = {};
      matrix[ag][hr] = (matrix[ag][hr] || 0) + 1;
    });

    var hours = [];
    for (var h = 0; h < 24; h++) {
      if (!repUi.hideInactiveHours || activeHoursMap[h]) hours.push(h);
    }
    var agents = Object.keys(agentSet).sort();

    var rowsHtml = agents.map(function (ag) {
      var gt = 0;
      var actHr = 0;
      var cells = hours.map(function (hr) {
        var val = (matrix[ag] && matrix[ag][hr]) || 0;
        gt += val;
        if (val > 0) actHr++;
        return '<td class="tabular">' + (val || '-') + '</td>';
      }).join('');
      var avgHr = actHr ? (gt / actHr).toFixed(2) : '0.00';
      return '<tr><td><strong>' + esc(ag) + '</strong></td>' + cells + '<td class="tabular"><strong>' + gt + '</strong></td><td class="tabular" style="color:#0284c7; font-weight:700;">' + avgHr + '</td></tr>';
    }).join('');

    var totByHr = hours.map(function (hr) {
      var sum = agents.reduce(function (acc, ag) { return acc + ((matrix[ag] && matrix[ag][hr]) || 0); }, 0);
      return '<td class="tabular"><strong>' + sum + '</strong></td>';
    }).join('');
    var avgGrand = hours.length ? (rows.length / hours.length).toFixed(2) : '0.00';

    return '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
        '<div><h2 class="card-title">Hourly Velocity Matrix (Agent &times; Hour of Day &mdash; ' + esc(state.selectedTimezone || DEFAULT_REPORT_TZ) + ')</h2>' +
        '<div style="font-size:11.5px; color:var(--text-muted);">Completed workflow steps bucketed by hour of day + Grand Total + Average per Active Hour</div></div>' +
        '<label class="checkbox-pill" style="font-size:12px;"><input id="rep-hide-inactive-hrs" type="checkbox"' + (repUi.hideInactiveHours ? ' checked' : '') + ' /><span>Hide inactive hours (0 completions)</span></label>' +
      '</div>' +
      '<div class="table-wrap" style="overflow-x:auto;"><table>' +
        '<thead><tr><th>Agent Name</th>' + hours.map(function (hr) { return '<th>' + esc(formatHourLabel(hr)) + '</th>'; }).join('') + '<th>Grand Total</th><th>Avg / Active Hr</th></tr></thead>' +
        '<tbody>' + (rowsHtml || '<tr><td colspan="' + (hours.length + 3) + '" class="empty-state">No hourly completions in current filter.</td></tr>') +
          (agents.length ? '<tr style="background:var(--surface-subtle);"><td><strong>Grand Total</strong></td>' + totByHr + '<td class="tabular"><strong>' + rows.length + '</strong></td><td class="tabular" style="color:#0284c7;"><strong>' + avgGrand + '</strong></td></tr>' : '') +
        '</tbody>' +
      '</table></div>' +
    '</div>';
  }

  function renderLedgerTab(rows, state) {
    var tz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var q = String(repUi.logSearch || '').trim().toLowerCase();
    var stCounts = {};
    rows.forEach(function (r) {
      var st = r.status || 'Pending';
      stCounts[st] = (stCounts[st] || 0) + 1;
    });

    var filtered = rows.filter(function (r) {
      if (repUi.logStatus !== 'All' && r.status !== repUi.logStatus) return false;
      if (repUi.logQuickTag === '__REVIEW__') {
        if (!r.needsReview) return false;
      } else if (repUi.logQuickTag !== 'All' && r.status !== repUi.logQuickTag) {
        return false;
      }
      if (q) {
        var hay = (r.refNumber + ' ' + r.secondaryRef + ' ' + r.company + ' ' + r.agentName + ' ' + r.agentEmail + ' ' + r.workflowName + ' ' + r.notes + ' ' + (r.reviewNote || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var pageSize = 100;
    var totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (repUi.logPage > totalPages) repUi.logPage = totalPages;
    if (repUi.logPage < 1) repUi.logPage = 1;
    var startIdx = (repUi.logPage - 1) * pageSize;
    var pageRows = filtered.slice(startIdx, startIdx + pageSize);

    var reviewCount = rows.filter(function (r) { return r.needsReview; }).length;
    var quickTagsHtml = '<button type="button" class="rep-preset-btn' + (repUi.logQuickTag === 'All' ? ' active' : '') + '" data-action="rep-log-tag" data-tag="All">All (' + rows.length + ')</button>' +
      '<button type="button" class="rep-preset-btn' + (repUi.logQuickTag === '__REVIEW__' ? ' active' : '') + '" data-action="rep-log-tag" data-tag="__REVIEW__" style="' + (repUi.logQuickTag === '__REVIEW__' ? '' : 'border-color:#f59e0b; color:#92400e;') + '">&#128681; Needs Review (' + reviewCount + ')</button>' +
      Object.keys(stCounts).sort(function (a, b) { return stCounts[b] - stCounts[a]; }).map(function (tag) {
        var cnt = stCounts[tag];
        var act = repUi.logQuickTag === tag;
        return '<button type="button" class="rep-preset-btn' + (act ? ' active' : '') + '" data-action="rep-log-tag" data-tag="' + esc(tag) + '">' + esc(tag) + ' (' + cnt + ')</button>';
      }).join('');

    var rowsHtml = pageRows.map(function (tx) {
      var stCls = isCompletedDisposition(tx.status) ? 'status-in' : (tx.status.indexOf('Fees') !== -1 || tx.status === 'On Hold' ? 'status-late' : 'status-break');
      return '<tr' + (tx.needsReview ? ' style="background:rgba(245, 158, 11, 0.06);"' : '') + '>' +
        '<td><button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + esc(tx.id) + '">Inspect</button></td>' +
        '<td class="tabular" style="font-size:11px; color:var(--text-muted); max-width:110px; overflow:hidden; text-overflow:ellipsis;">' + esc(tx.instanceId) + '</td>' +
        '<td class="tabular" style="white-space:nowrap; font-size:11.5px;">' + esc(formatStamp(tx.startedAt, tz)) + '</td>' +
        '<td class="tabular" style="white-space:nowrap; font-size:11.5px;">' + esc(formatStamp(tx.completedAt, tz)) + '</td>' +
        '<td class="tabular">' + formatDurationSec(tx.handlingSec) + '</td>' +
        '<td><strong>' + esc(tx.agentName) + '</strong></td>' +
        '<td style="font-size:11.5px; color:var(--text-muted);">' + esc(tx.agentEmail || '—') + '</td>' +
        '<td>' + esc(tx.workflowName) + '</td>' +
        '<td class="tabular">' + esc(tx.dateUs) + '</td>' +
        '<td class="tabular"><strong>' + esc(tx.refNumber) + '</strong></td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(tx.status) + '</span>' + (tx.needsReview ? ' <span class="status-pill status-late" style="font-size:10px; background:#fef3c7; color:#92400e; border-color:#f59e0b;">&#128681; Review</span>' : '') + '</td>' +
        '<td class="tabular">' + esc(tx.secondaryRef || '—') + '</td>' +
        '<td style="max-width:200px;"><button type="button" class="btn-ghost" data-action="open-business-summary" data-business="' + esc(tx.company) + '" data-scope="reporting" style="padding:0; text-align:left; font-weight:600; color:var(--primary, #2563eb); text-decoration:underline;">' + esc(tx.company) + '</button>' + (tx.reviewNote ? '<div style="font-size:10.5px; color:#92400e;">Review: ' + esc(tx.reviewNote) + '</div>' : '') + '</td>' +
      '</tr>';
    }).join('');

    return '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
        '<div><h2 class="card-title">Transaction Responses Ledger &amp; QA Review Inspector</h2>' +
        '<div style="font-size:11.5px; color:var(--text-muted);">Full agent inputs (Job ID, QB Invoice #, Company, Status, Notes, Timestamps). Click Inspect on any row to open the QA Inspector card.</div></div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<select id="rep-log-status" class="select" style="width:auto; padding:5px 8px; font-size:12px;"><option value="All">All Statuses (' + rows.length + ')</option>' +
            Object.keys(stCounts).sort().map(function (st) { return '<option value="' + esc(st) + '"' + (repUi.logStatus === st ? ' selected' : '') + '>' + esc(st) + ' (' + stCounts[st] + ')</option>'; }).join('') +
          '</select>' +
          '<input id="rep-log-search" class="input" type="search" value="' + esc(repUi.logSearch) + '" placeholder="Search Job ID, QB #, Company, Agent..." style="width:220px; padding:5px 9px; font-size:12px;" />' +
        '</div>' +
      '</div>' +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">' +
        '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;"><span style="font-size:11.5px; color:var(--text-muted); font-weight:600;">Quick Tag Filter:</span>' + quickTagsHtml + '</div>' +
        '<div style="display:flex; align-items:center; gap:6px; font-size:12px;">' +
          '<span class="tabular" style="color:var(--text-muted);">Showing ' + (filtered.length ? (startIdx + 1) : 0) + '&ndash;' + Math.min(filtered.length, startIdx + pageSize) + ' of ' + filtered.length + '</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-log-page" data-page="1"' + (repUi.logPage <= 1 ? ' disabled' : '') + '>First</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-log-page" data-page="' + (repUi.logPage - 1) + '"' + (repUi.logPage <= 1 ? ' disabled' : '') + '>Prev</button>' +
          '<span class="tabular">Page ' + repUi.logPage + ' of ' + totalPages + '</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-log-page" data-page="' + (repUi.logPage + 1) + '"' + (repUi.logPage >= totalPages ? ' disabled' : '') + '>Next</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-log-page" data-page="' + totalPages + '"' + (repUi.logPage >= totalPages ? ' disabled' : '') + '>Last</button>' +
        '</div>' +
      '</div>' +
      '<div class="table-wrap"><table>' +
        '<thead><tr><th>QA Review</th><th>Id</th><th>Start Time</th><th>Completion Time</th><th>AHT (s)</th><th>Agent Name</th><th>Agent Email</th><th>Workflow</th><th>Tracker Date</th><th>Job ID / Ref #</th><th>Status / Review</th><th>QB Invoice #</th><th>Company / Account</th></tr></thead>' +
        '<tbody>' + (rowsHtml || '<tr><td colspan="13" class="empty-state">No records match filter.</td></tr>') + '</tbody>' +
      '</table></div>' +
    '</div>';
  }

  function renderReporting(state) {
    var clients = getClientList();
    var workflows = getAllWorkflows(repUi.selectedClient);
    var rows = getFilteredTransactions(state);
    var allTx = getUnifiedTransactions(state);
    var agents = {};
    allTx.forEach(function (t) { if (t.agentName) agents[t.agentName] = true; });

    var presetBtns = [
      'today:Today', 'yesterday:Yesterday', 'this-week:This Week', 'last-week:Last Week',
      'last-7d:Last 7 Days', 'last-14d:Last 14 Days', 'this-month:This Month', 'last-month:Last Month',
      'all:All Time', 'custom:Custom'
    ].map(function (pair) {
      var p = pair.split(':');
      return '<button type="button" class="rep-preset-btn' + (repUi.preset === p[0] ? ' active' : '') + '" data-action="rep-preset" data-preset="' + p[0] + '">' + p[1] + '</button>';
    }).join('');

    var clientOpts = '<option value="All"' + (repUi.selectedClient === 'All' ? ' selected' : '') + '>All Clients</option>' +
      clients.map(function (c) { return '<option value="' + esc(c) + '"' + (repUi.selectedClient === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    var wfOpts = '<option value="All"' + (repUi.selectedWfId === 'All' ? ' selected' : '') + '>All Workflows</option>' +
      workflows.map(function (w) { return '<option value="' + esc(w.id) + '"' + (repUi.selectedWfId === w.id ? ' selected' : '') + '>' + esc(w.client + ' · ' + w.name) + '</option>'; }).join('');
    var agentOpts = '<option value="All"' + (repUi.agent === 'All' ? ' selected' : '') + '>All Agents</option>' +
      Object.keys(agents).sort().map(function (a) { return '<option value="' + esc(a) + '"' + (repUi.agent === a ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join('');

    var customDatesHtml = repUi.preset === 'custom'
      ? '<div style="display:flex; gap:6px; align-items:center;"><input id="rep-custom-start" class="input" type="date" value="' + esc(repUi.customStart) + '" style="padding:4px 8px; font-size:12px;" /><span>to</span><input id="rep-custom-end" class="input" type="date" value="' + esc(repUi.customEnd) + '" style="padding:4px 8px; font-size:12px;" /></div>'
      : '';

    var bizCount = buildCompanyBreakdown(rows, state.selectedTimezone || DEFAULT_REPORT_TZ).length;
    var bodyHtml = '';
    if (repUi.subTab === 'pivot') bodyHtml = renderPivotTab(rows);
    else if (repUi.subTab === 'hourly') bodyHtml = renderHourlyTab(rows, state);
    else if (repUi.subTab === 'businesses') bodyHtml = renderBusinessSummaryTab(rows, state);
    else if (repUi.subTab === 'ledger') bodyHtml = renderLedgerTab(rows, state);
    else bodyHtml = renderOverviewTab(rows, state);

    var isInvoiceWorkflow = String(repUi.selectedWfId || '').toLowerCase() === 'ipermit-invoice';
    var eodPreview = isInvoiceWorkflow ? buildEodReport(state) : null;
    var eodCfg = (state.integrations && state.integrations.eodReportConfig) || {};
    var eodLastLog = (state.eodEmailLogs || [])[0] || null;

    return '' +
      '<div class="rep-header-bar">' +
        '<div>' +
          '<h1 class="page-title">Agent Production &amp; Workflow Analytics</h1>' +
          '<p class="page-subtitle">Universal daily rollups, status &amp; outcome pivots, hourly velocity matrix, and transaction response ledger &mdash; tailored to client workflows.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="agent-workspace">&larr; Operations Hub</button>' +
          (isInvoiceWorkflow ? '<button type="button" class="btn btn-primary btn-xs" data-action="rep-open-eod-modal">&#128231; EOD Report &amp; Auto-Email</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-copy-digest">&#9993; Copy Client Digest</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-export-csv">📄 CSV</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-print-pdf">🖨️ Print / PDF</button>' +
          '<button type="button" class="rep-export-xlsx" data-action="rep-export-xlsx">&darr; Export Workbook (.xlsx)</button>' +
        '</div>' +
      '</div>' +

      (isInvoiceWorkflow && eodPreview
        ? '<div class="rep-eod-banner">' +
            '<div style="display:flex; flex-direction:column; gap:3px;">' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                '<strong style="font-size:13px; color:#1e3a8a;">&#128231; Automated End-of-Day Report (' + esc(eodPreview.dateKey) + ')</strong>' +
                '<span class="status-pill ' + (eodCfg.enabled !== false ? 'status-in' : 'status-break') + '" style="font-size:10.5px;">' + (eodCfg.enabled !== false ? 'Auto-Send Active (On Jeneza Clock-Out · Pacific Time)' : 'Auto-Send Paused') + '</span>' +
                '<span class="status-pill status-billable" style="font-size:10px;">Cloudflare Email (Primary) &rarr; Google Apps Script (Failover)</span>' +
                (eodLastLog ? '<span style="font-size:11px; color:var(--text-muted);">Last dispatch: ' + esc(eodLastLog.dateKey) + (eodLastLog.emailSent ? ' ✓' : ' (Queued)') + ' &middot; ' + esc(eodLastLog.provider === 'cloudflare_email_service' ? 'Cloudflare Email' : (eodLastLog.provider === 'google_workspace_eod_mailer_failover' ? 'GAS Failover' : (eodLastLog.provider === 'google_workspace_eod_mailer' ? 'Google Workspace' : String(eodLastLog.provider || 'Worker')))) + '</span>' : '') +
              '</div>' +
              '<div style="font-size:12px; color:var(--text);">' +
                '<strong>To:</strong> ' + esc(eodPreview.recipients.join(', ')) + ' &bull; ' +
                '<strong>' + esc(eodPreview.agentName) + ' Timeclock:</strong> <span class="tabular">' + esc(eodPreview.clockSummaryText) + '</span> &bull; ' +
                '<strong>Today:</strong> <span style="color:#059669; font-weight:700;">' + eodPreview.invoicedCount + ' Invoiced</span>, ' +
                '<span style="color:#dc2626; font-weight:700;">' + eodPreview.onHoldCount + ' On Hold</span>' +
                (eodPreview.flaggedRows.length ? ', <span style="color:#d97706; font-weight:700;">&#128681; ' + eodPreview.flaggedRows.length + ' Job ID(s) Flagged for Review</span>' : '') +
              '</div>' +
            '</div>' +
            '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
              '<a class="btn btn-secondary btn-xs" href="' + esc(eodPreview.seeTotalUrl || '/api/public/invoicing-daily') + '" target="_blank" rel="noopener noreferrer">&#128202; See Total ↗</a>' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="rep-send-eod-now">&#128231; Send EOD Email Now</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-open-eod-modal">&#9881; Preview &amp; Settings</button>' +
            '</div>' +
          '</div>'
        : '') +

      '<div class="rep-filter-panel">' +
        '<div style="display:flex; justify-content:space-between; align-items:flex-end; flex-wrap:wrap; gap:12px;">' +
          '<div>' +
            '<div style="font-size:11.5px; font-weight:700; color:var(--text-muted); margin-bottom:5px;">&#128197; Time Preset</div>' +
            '<div class="rep-preset-row">' + presetBtns + customDatesHtml + '</div>' +
          '</div>' +
          '<div style="display:flex; gap:10px; flex-wrap:wrap;">' +
            '<div><div style="font-size:11px; font-weight:700; color:var(--text-muted); margin-bottom:4px;">Date Filter Basis</div>' +
              '<select id="rep-date-basis" class="select" style="padding:5px 9px; font-size:12px;"><option value="completedAt"' + (repUi.dateBasis === 'completedAt' ? ' selected' : '') + '>Completion Time</option><option value="trackerDate"' + (repUi.dateBasis === 'trackerDate' ? ' selected' : '') + '>Tracker Date</option></select>' +
            '</div>' +
            '<div><div style="font-size:11px; font-weight:700; color:var(--text-muted); margin-bottom:4px;">Shift / Time Window</div>' +
              '<select id="rep-shift-window" class="select" style="padding:5px 9px; font-size:12px;"><option value="all"' + (repUi.shiftWindow === 'all' ? ' selected' : '') + '>Full Day (12:00 AM - 11:59 PM)</option><option value="morning"' + (repUi.shiftWindow === 'morning' ? ' selected' : '') + '>Morning (6 AM - 2 PM)</option><option value="afternoon"' + (repUi.shiftWindow === 'afternoon' ? ' selected' : '') + '>Afternoon (2 PM - 10 PM)</option><option value="night"' + (repUi.shiftWindow === 'night' ? ' selected' : '') + '>Night (10 PM - 6 AM)</option></select>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="rep-client-sel">Client</label><select id="rep-client-sel" class="select">' + clientOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="rep-wf-sel">Workflow</label><select id="rep-wf-sel" class="select">' + wfOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="rep-agent">Agent</label><select id="rep-agent" class="select">' + agentOpts + '</select></div>' +
        '</div>' +

        '<div class="rep-subtabs-row">' +
          '<div class="rep-subtabs">' +
            '<button type="button" class="rep-subtab' + (repUi.subTab === 'overview' ? ' active' : '') + '" data-action="rep-subtab" data-tab="overview">&#9636; Overview &amp; Daily</button>' +
            '<button type="button" class="rep-subtab' + (repUi.subTab === 'pivot' ? ' active' : '') + '" data-action="rep-subtab" data-tab="pivot">&#9776; Disposition Pivot</button>' +
            '<button type="button" class="rep-subtab' + (repUi.subTab === 'hourly' ? ' active' : '') + '" data-action="rep-subtab" data-tab="hourly">&#9201; Hourly Matrix</button>' +
            '<button type="button" class="rep-subtab' + (repUi.subTab === 'businesses' ? ' active' : '') + '" data-action="rep-subtab" data-tab="businesses">&#127970; Businesses (' + bizCount + ')</button>' +
            '<button type="button" class="rep-subtab' + (repUi.subTab === 'ledger' ? ' active' : '') + '" data-action="rep-subtab" data-tab="ledger">&#128221; Responses Log (' + rows.length + ')</button>' +
          '</div>' +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="btn-ghost btn-xs" data-action="rep-reset-filters">Reset Filters</button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="rep-run-report">&#8635; Run Report</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      bodyHtml;
  }

  function buildEodReport(state, opts) {
    var cfg = (state && state.integrations && state.integrations.eodReportConfig) || {};
    var o = opts || {};
    var tz = o.timezone || cfg.timezone || DEFAULT_REPORT_TZ;
    var nowMsVal = Solari.Time.now();
    var dateKey = o.dateKey || Solari.Time.getDateKeyInZone(nowMsVal, tz);
    var pacificDateKey = Solari.Time.getDateKeyInZone(nowMsVal, DEFAULT_REPORT_TZ);
    if (tz === DEFAULT_REPORT_TZ && !o.dateKey) pacificDateKey = dateKey;
    var subjectDateKey = o.dateKey ? dateKey : pacificDateKey;
    var recipients = Array.isArray(o.recipients) && o.recipients.length
      ? o.recipients.slice()
      : (Array.isArray(cfg.recipients) && cfg.recipients.length ? cfg.recipients.slice() : ['jp@solaristaffing.com', 'jgallego@ipermitusa.com', 'jjacoby@ipermitusa.com', 'kjacoby@ipermitusa.com']);
    var agentMatch = String(o.agentMatch || cfg.agentMatch || 'Jeneza').trim() || 'Jeneza';
    var lowMatch = agentMatch.toLowerCase();

    var empObj = (state.employees || []).find(function (e) {
      return e && String(e.name || '').toLowerCase().indexOf(lowMatch) !== -1;
    }) || null;
    var agentName = (empObj && empObj.name) || 'Jeneza Gallego';

    var allAgentShifts = empObj
      ? (state.shifts || []).filter(function (sh) { return sh && sh.employeeId === empObj.id; })
      : [];
    allAgentShifts.sort(function (a, b) { return (a.clockInMs || 0) - (b.clockInMs || 0); });
    var dayShifts = allAgentShifts.filter(function (sh) {
      return sh && sh.clockInMs && Solari.Time.getDateKeyInZone(sh.clockInMs, tz) === dateKey;
    });
    var clockInTime = 'Not Clocked In';
    var clockOutTime = '—';
    var netWorkedLabel = '0h 00m';
    var shiftNotes = '';
    if (dayShifts.length) {
      var firstInMs = Math.min.apply(null, dayShifts.map(function (s) { return s.clockInMs; }));
      clockInTime = Solari.Time.formatTimeInZone(firstInMs, tz, false);
      var anyOpen = dayShifts.some(function (s) { return !s.clockOutMs; });
      if (anyOpen) {
        clockOutTime = 'Active (Still Clocked In)';
      } else {
        var lastOutMs = Math.max.apply(null, dayShifts.map(function (s) { return s.clockOutMs || 0; }));
        clockOutTime = Solari.Time.formatTimeInZone(lastOutMs, tz, false);
      }
      var sum = Solari.Time.summarizeShifts(dayShifts, nowMsVal);
      netWorkedLabel = Solari.Time.formatDuration(sum.netWorkedMs, false);
      shiftNotes = clockInTime + ' -> ' + clockOutTime + ' (' + netWorkedLabel + ' net, ' + dayShifts.length + ' shift' + (dayShifts.length > 1 ? 's' : '') + ')';
    } else if (allAgentShifts.length) {
      var prevSh = allAgentShifts[allAgentShifts.length - 1];
      var prevDk = Solari.Time.getDateKeyInZone(prevSh.clockInMs, tz);
      var prevIn = Solari.Time.formatTimeInZone(prevSh.clockInMs, tz, false);
      var prevOut = prevSh.clockOutMs ? Solari.Time.formatTimeInZone(prevSh.clockOutMs, tz, false) : 'Open';
      shiftNotes = 'No shift today (' + dateKey + ') · Last shift: ' + prevDk + ' ' + prevIn + ' -> ' + prevOut;
    } else {
      shiftNotes = 'No clock-in recorded for ' + dateKey;
    }

    var allTx = getUnifiedTransactions(state, tz).filter(function (tx) { return tx.sourceType === 'invoicing'; });
    function txEffectiveDk(tx) {
      return (tx && tx.completedAt && tx.isoCompletedDate) ? tx.isoCompletedDate : ((tx && tx.isoTrackerDate) || '');
    }
    var dayInvoices = allTx.filter(function (tx) {
      return txEffectiveDk(tx) === dateKey;
    });
    var invoicedRows = dayInvoices.filter(function (r) { return r.status === 'Invoiced'; });
    var onHoldRows = dayInvoices.filter(function (r) { return r.status === 'On Hold'; });
    var otherRows = dayInvoices.filter(function (r) { return r.status !== 'Invoiced' && r.status !== 'On Hold'; });
    var flaggedRows = allTx.filter(function (r) {
      if (!r.needsReview) return false;
      return txEffectiveDk(r) === dateKey || r.status === 'On Hold' || r.status === 'Pending' || r.status.indexOf('Fees') !== -1;
    });
    var dayAvgAht = computeAhtAvg(dayInvoices);
    var dayAvgPerHr = computeAvgInvoicesPerHour(dayInvoices, tz);
    var hostOriginEod = (global.location && global.location.origin && global.location.origin.indexOf('http') === 0)
      ? global.location.origin
      : (global.SOLARI_ENV === 'qa' ? 'https://qa.solaristaffing.net' : 'https://erp.solaristaffing.net');
    var seeTotalBaseUrl = hostOriginEod + '/api/public/invoicing-daily';

    // Compute Running Weekly Summary from Monday to Friday (plus weekend day if EOD runs Sat/Sun)
    var dkParts = String(dateKey || '').split('-').map(Number);
    var wkStartKey = dateKey;
    var wkEndKey = dateKey;
    var allWeekDates = [dateKey];
    if (dkParts.length === 3 && dkParts[0] && dkParts[1] && dkParts[2]) {
      var refUtc = new Date(Date.UTC(dkParts[0], dkParts[1] - 1, dkParts[2], 12, 0, 0));
      var dow = refUtc.getUTCDay();
      var diffToMon = dow === 0 ? 6 : (dow - 1);
      var monUtc = new Date(refUtc.getTime());
      monUtc.setUTCDate(monUtc.getUTCDate() - diffToMon);
      wkStartKey = monUtc.toISOString().slice(0, 10);
      var friUtc = new Date(monUtc.getTime());
      friUtc.setUTCDate(friUtc.getUTCDate() + 4);
      wkEndKey = friUtc.toISOString().slice(0, 10);
      var weekRangeEnd = dateKey > wkEndKey ? dateKey : wkEndKey;
      var curUtc = new Date(monUtc.getTime());
      allWeekDates = [];
      for (var dIdx = 0; dIdx < 7; dIdx++) {
        var stepKey = curUtc.toISOString().slice(0, 10);
        if (stepKey > weekRangeEnd) break;
        allWeekDates.push(stepKey);
        curUtc.setUTCDate(curUtc.getUTCDate() + 1);
      }
    } else {
      var weekRangeEnd = dateKey;
    }
    var seeTotalUrl = seeTotalBaseUrl + '?start=' + encodeURIComponent(wkStartKey) + '&end=' + encodeURIComponent(weekRangeEnd) + '&tz=' + encodeURIComponent(tz);
    var dayNamesShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var weeklyDateMap = {};
    allWeekDates.forEach(function (dk) {
      weeklyDateMap[dk] = { dateKey: dk, rows: [] };
    });
    allTx.forEach(function (tx) {
      var txDk = txEffectiveDk(tx);
      if (!txDk || txDk < wkStartKey || txDk > weekRangeEnd) return;
      if (!weeklyDateMap[txDk]) weeklyDateMap[txDk] = { dateKey: txDk, rows: [] };
      weeklyDateMap[txDk].rows.push(tx);
    });
    var weeklyDailyRows = Object.keys(weeklyDateMap).sort().map(function (dk) {
      var list = weeklyDateMap[dk].rows;
      var invC = list.filter(function (r) { return r.status === 'Invoiced'; }).length;
      var holdC = list.filter(function (r) { return r.status === 'On Hold'; }).length;
      var flagC = list.filter(function (r) { return r.needsReview; }).length;
      var avgSec = computeAhtAvg(list);
      var avgPerHr = computeAvgInvoicesPerHour(list, tz);
      var dayIdx = new Date(dk + 'T12:00:00Z').getUTCDay();
      return {
        dateKey: dk,
        dayLabel: dayNamesShort[dayIdx] || '',
        seeTotalDayUrl: seeTotalBaseUrl + '?date=' + encodeURIComponent(dk) + '&tz=' + encodeURIComponent(tz),
        total: list.length,
        invoiced: invC,
        onHold: holdC,
        flagged: flagC,
        avgPerHr: avgPerHr,
        avgAhtSec: avgSec
      };
    });
    var weekTotals = weeklyDailyRows.reduce(function (acc, r) {
      acc.total += r.total;
      acc.invoiced += r.invoiced;
      acc.onHold += r.onHold;
      acc.flagged += r.flagged;
      return acc;
    }, { total: 0, invoiced: 0, onHold: 0, flagged: 0 });
    var weekAllRows = allTx.filter(function (tx) {
      var txDk = txEffectiveDk(tx);
      return txDk && txDk >= wkStartKey && txDk <= weekRangeEnd;
    });
    var weekAvgAht = computeAhtAvg(weekAllRows);
    var weekAvgPerHr = computeAvgInvoicesPerHour(weekAllRows, tz);

    var subject = 'iPermit Invoice - End of Day Report - ' + subjectDateKey;

    var plainLines = [
      'iPermit Invoice — End of Day Report (' + subjectDateKey + ' · ' + tz + ')',
      '====================================================================',
      'Recipients: ' + recipients.join(', '),
      '',
      '1. INVOICES SUMMARY (' + dateKey + ')',
      '   - Invoiced:                ' + invoicedRows.length + ' (' + dayInvoices.length + ' total processed)',
      '   - On Hold:                 ' + onHoldRows.length,
      '   - Flagged for Review:      ' + flaggedRows.length,
      '   - Avg Invoices / Hour:     ' + (dayAvgPerHr ? (dayAvgPerHr + ' / hr') : '0 / hr') + ' (AHT: ' + (dayAvgAht ? dayAvgAht + 's' : 'N/A') + ')',
      '',
      '',
      '2. ATTENDANCE / CLOCK IN & OUT (' + agentName.toUpperCase() + ')',
      '   - Clock In:   ' + clockInTime,
      '   - Clock Out:  ' + clockOutTime,
      '   - Net Worked: ' + netWorkedLabel,
      '',
      '3. ITEMIZED RUNNING WEEKLY SUMMARY (Week of ' + wkStartKey + ' – ' + wkEndKey + ')',
      '   See Total Daily Itemized Invoices (This Week): ' + seeTotalUrl
    ];
    weeklyDailyRows.forEach(function (wd) {
      plainLines.push(
        '   • ' + wd.dayLabel + ' ' + wd.dateKey + ' | Processed: ' + wd.total + ' | Invoiced: ' + wd.invoiced +
        ' | On Hold: ' + wd.onHold + ' | Flagged: ' + wd.flagged + ' | Avg/Hr: ' + (wd.avgPerHr ? (wd.avgPerHr + '/hr') : '—') + ' | AHT: ' + (wd.avgAhtSec ? (wd.avgAhtSec + 's') : '—') +
        ' | Itemized: ' + wd.seeTotalDayUrl
      );
    });
    plainLines.push(
      '   TOTAL (Week of ' + wkStartKey + ' – ' + wkEndKey + '): ' + weekTotals.total + ' processed | ' +
      weekTotals.invoiced + ' invoiced | ' + weekTotals.onHold + ' on hold | ' + weekTotals.flagged + ' flagged'
    );
    if (dayInvoices.length) {
      plainLines.push('');
      plainLines.push('   Today Processed Job IDs (' + dayInvoices.length + '):');
      dayInvoices.slice(0, 60).forEach(function (r) {
        plainLines.push(
          '   • Job ID #' + r.refNumber + ' | ' + r.company + ' | Status: ' + r.status +
          (r.secondaryRef ? (' | QB #' + r.secondaryRef) : '') +
          (r.needsReview ? ' | [FLAGGED FOR REVIEW]' : '') +
          (r.reviewNote ? (' — Review Note: ' + r.reviewNote) : (r.notes ? (' — ' + r.notes) : ''))
        );
      });
    }
    plainLines.push('');
    plainLines.push('4. IMPORTANT JOB IDs FLAGGED FOR REVIEW (' + flaggedRows.length + ')');
    if (flaggedRows.length) {
      flaggedRows.slice(0, 40).forEach(function (f) {
        plainLines.push(
          '   • Job ID #' + f.refNumber + ' | ' + f.company + ' | Status: ' + f.status +
          (f.secondaryRef ? (' | QB #' + f.secondaryRef) : '') +
          ' — ' + (f.reviewNote || f.notes || 'Flagged in Operations Hub')
        );
      });
    } else {
      plainLines.push('   No Job IDs flagged for review.');
    }

    var weeklyHtmlRows = weeklyDailyRows.map(function (wd, idx) {
      var rowBg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
      return '<tr style="background:' + rowBg + ';">' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:Consolas,monospace;font-weight:700;color:#0f172a;white-space:nowrap;">' + esc((wd.dayLabel ? wd.dayLabel + ' ' : '') + wd.dateKey) + (wd.dateKey === dateKey ? ' <span style="font-size:10px;color:#1d4ed8;font-weight:700;">(Today)</span>' : '') + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">' + wd.total + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#047857;">' + wd.invoiced + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#b91c1c;">' + wd.onHold + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#b45309;">' + wd.flagged + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#0f172a;white-space:nowrap;"><strong style="font-size:13px;color:#1e3a8a;">' + (wd.avgPerHr ? (wd.avgPerHr + ' / hr') : '—') + '</strong></td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#475569;font-size:11px;white-space:nowrap;">' + (wd.avgAhtSec ? (wd.avgAhtSec + 's') : '—') + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;white-space:nowrap;">' +
          '<a href="' + esc(wd.seeTotalDayUrl) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:4px 9px;border-radius:6px;background:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-weight:700;font-size:11px;text-decoration:none;">See Total Itemized ↗</a>' +
        '</td>' +
      '</tr>';
    }).join('');
    var weeklySummaryFooter = '<tr style="background:#eef2ff;font-weight:800;color:#1e3a8a;border-top:2px solid #c7d2fe;">' +
      '<td style="padding:8px 10px;">Weekly Total (Week of ' + esc(wkStartKey) + ' – ' + esc(wkEndKey) + ')</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.total + '</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.invoiced + '</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.onHold + '</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.flagged + '</td>' +
      '<td style="padding:8px 10px;white-space:nowrap;"><strong>' + (weekAvgPerHr ? (weekAvgPerHr + ' / hr') : '—') + '</strong></td>' +
      '<td style="padding:8px 10px;font-size:11px;white-space:nowrap;">' + (weekAvgAht ? (weekAvgAht + 's') : '—') + '</td>' +
      '<td style="padding:8px 10px;white-space:nowrap;"><a href="' + esc(seeTotalUrl) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:5px 10px;border-radius:6px;background:#1e3a8a;color:#ffffff;font-weight:700;font-size:11px;text-decoration:none;white-space:nowrap;">See Total Daily Itemized Invoices ↗</a></td>' +
    '</tr>';

    var flagHtmlRows = flaggedRows.slice(0, 40).map(function (f) {
      return '<tr style="background:#fffdf5;">' +
        '<td style="padding:8px 10px;border-bottom:1px solid #fde68a;font-family:Consolas,monospace;font-weight:700;color:#92400e;white-space:nowrap;">#' + esc(f.refNumber) + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #fde68a;color:#1e293b;font-weight:600;">' + esc(f.company) + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #fde68a;font-weight:700;color:#b45309;white-space:nowrap;">' + esc(f.status) + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #fde68a;color:#78350f;">' + esc(f.reviewNote || f.notes || 'Flagged in Operations Hub for client/supervisor review') + '</td>' +
      '</tr>';
    }).join('');

    var compRate = dayInvoices.length ? Math.round((invoicedRows.length / dayInvoices.length) * 100) : 0;
    var htmlBody =
      '<div style="font-family:\'Segoe UI\',Inter,Arial,sans-serif;color:#0f172a;max-width:780px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;box-shadow:0 4px 18px rgba(15,23,42,0.06);">' +
        '<div style="background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#ffffff;padding:20px 24px;">' +
          '<table style="width:100%;border-collapse:collapse;"><tr>' +
            '<td style="vertical-align:top;">' +
              '<div style="font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#93c5fd;margin-bottom:4px;">SOLARI STAFFING &bull; CLIENT OPERATIONS REPORT</div>' +
              '<div style="font-size:20px;font-weight:800;letter-spacing:-0.01em;color:#ffffff;">iPermit Invoicing &mdash; End of Day Summary</div>' +
              '<div style="font-size:12.5px;color:#cbd5e1;margin-top:4px;">Prepared for <strong style="color:#ffffff;">iPermit Billing &amp; Operations</strong> &bull; Specialist: <strong style="color:#ffffff;">' + esc(agentName) + '</strong></div>' +
            '</td>' +
            '<td style="vertical-align:top;text-align:right;white-space:nowrap;">' +
              '<div style="display:inline-block;padding:6px 12px;border-radius:8px;background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.22);font-size:12px;font-weight:700;color:#ffffff;">' + esc(dateKey) + '</div>' +
              '<div style="font-size:11px;color:#93c5fd;margin-top:4px;">Timezone: ' + esc(tz) + '</div>' +
            '</td>' +
          '</tr></table>' +
        '</div>' +

        '<div style="padding:20px 24px;background:#ffffff;">' +
          '<table style="width:100%;border-collapse:separate;border-spacing:10px 0;margin:0 -10px 14px;"><tr>' +
            '<td style="width:25%;background:#ecfdf5;border:1px solid #a7f3d0;border-top:3px solid #059669;border-radius:8px;padding:12px 14px;">' +
              '<div style="font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#065f46;">TOTAL INVOICED</div>' +
              '<div style="font-size:24px;font-weight:800;color:#047857;margin:3px 0 2px;">' + invoicedRows.length + '</div>' +
              '<div style="font-size:11px;color:#065f46;">TOTAL PROCESSED: ' + dayInvoices.length + ' (' + compRate + '%)</div>' +
            '</td>' +
            '<td style="width:25%;background:#fef2f2;border:1px solid #fecaca;border-top:3px solid #dc2626;border-radius:8px;padding:12px 14px;">' +
              '<div style="font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#991b1b;">ON HOLD</div>' +
              '<div style="font-size:24px;font-weight:800;color:#b91c1c;margin:3px 0 2px;">' + onHoldRows.length + '</div>' +
              '<div style="font-size:11px;color:#991b1b;">' + (otherRows.length ? ('+ ' + otherRows.length + ' Pending / Ext') : 'Pending follow-up') + '</div>' +
            '</td>' +
            '<td style="width:25%;background:#fffbeb;border:1px solid #fde68a;border-top:3px solid #d97706;border-radius:8px;padding:12px 14px;">' +
              '<div style="font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#92400e;">FLAGGED</div>' +
              '<div style="font-size:24px;font-weight:800;color:#b45309;margin:3px 0 2px;">' + flaggedRows.length + '</div>' +
              '<div style="font-size:11px;color:#92400e;">Priority Job IDs</div>' +
            '</td>' +
            '<td style="width:25%;background:#f8fafc;border:1px solid #e2e8f0;border-top:3px solid #1e3a8a;border-radius:8px;padding:12px 14px;">' +
              '<div style="font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#1e3a8a;">AVG INVOICES / HR</div>' +
              '<div style="font-size:24px;font-weight:800;color:#0f172a;margin:3px 0 2px;">' + (dayAvgPerHr ? (dayAvgPerHr + ' <span style="font-size:13px;font-weight:700;color:#475569;">/ hr</span>') : '0 <span style="font-size:13px;font-weight:700;color:#475569;">/ hr</span>') + '</div>' +
              '<div style="font-size:10.5px;color:#64748b;">AHT: ' + (dayAvgAht ? (dayAvgAht + 's') : '0s') + '</div>' +
            '</td>' +
          '</tr></table>' +

          '<div style="height:14px;line-height:14px;font-size:1px;">&nbsp;</div>' +

          '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #2563eb;border-radius:8px;padding:12px 16px;margin-top:6px;margin-bottom:18px;">' +
            '<div style="font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#1e3a8a;margin-bottom:6px;">Attendance &amp; Shift Coverage &mdash; ' + esc(agentName) + '</div>' +
            '<table style="width:100%;border-collapse:collapse;font-size:13px;"><tr>' +
              '<td style="padding:2px 12px 2px 0;"><span style="color:#64748b;">Clock In:</span> <strong style="color:#0f172a;">' + esc(clockInTime) + '</strong></td>' +
              '<td style="padding:2px 12px 2px 0;"><span style="color:#64748b;">Clock Out:</span> <strong style="color:#0f172a;">' + esc(clockOutTime) + '</strong></td>' +
              '<td style="padding:2px 0;"><span style="color:#64748b;">Net Worked:</span> <strong style="color:#1e3a8a;">' + esc(netWorkedLabel) + '</strong></td>' +
            '</tr></table>' +
          '</div>' +

          (flaggedRows.length
            ? '<div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #f59e0b;border-radius:8px;padding:12px 14px;margin-bottom:18px;">' +
                '<div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#92400e;margin-bottom:8px;">Priority Attention: Important Job IDs Flagged for Review (' + flaggedRows.length + ')</div>' +
                '<table style="width:100%;border-collapse:collapse;font-size:12px;background:#ffffff;border:1px solid #fde68a;border-radius:6px;overflow:hidden;">' +
                  '<thead><tr style="background:#fef3c7;color:#78350f;"><th style="padding:7px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Job ID</th><th style="padding:7px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Company</th><th style="padding:7px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Status</th><th style="padding:7px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Review Note</th></tr></thead>' +
                  '<tbody>' + flagHtmlRows + '</tbody>' +
                '</table>' +
              '</div>'
            : '') +

          '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">' +
            '<div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#1e3a8a;">Itemized Running Weekly Summary (Week of ' + esc(wkStartKey) + ' &ndash; ' + esc(wkEndKey) + ')</div>' +
          '</div>' +
          '<table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">' +
            '<thead><tr style="background:#f1f5f9;color:#334155;border-bottom:2px solid #cbd5e1;"><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Date</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Processed</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Invoiced</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">On Hold</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Flagged</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Avg Inv / Hr</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">AHT</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Itemized</th></tr></thead>' +
            '<tbody>' + weeklyHtmlRows + weeklySummaryFooter + '</tbody>' +
          '</table>' +
        '</div>' +

        '<div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:12px 24px;font-size:11px;color:#64748b;text-align:center;">' +
          'Prepared automatically by <strong>Solari Staffing ERP &bull; Client Operations Reporting</strong> &bull; Recipients: ' + esc(recipients.join(', ')) +
        '</div>' +
      '</div>';

    return {
      dateKey: dateKey,
      weekStartKey: wkStartKey,
      weekEndKey: wkEndKey,
      seeTotalUrl: seeTotalUrl,
      timezone: tz,
      recipients: recipients,
      agentName: agentName,
      clockInTime: clockInTime,
      clockOutTime: clockOutTime,
      netWorkedLabel: netWorkedLabel,
      clockSummaryText: shiftNotes,
      totalToday: dayInvoices.length,
      invoicedCount: invoicedRows.length,
      onHoldCount: onHoldRows.length,
      otherCount: otherRows.length,
      dayAvgAht: dayAvgAht,
      dayAvgPerHr: dayAvgPerHr,
      weekAvgPerHr: weekAvgPerHr,
      weeklyDailyRows: weeklyDailyRows,
      dayInvoices: dayInvoices,
      flaggedRows: flaggedRows,
      reportFormatVersion: 22,
      subject: subject,
      plainText: plainLines.join('\n'),
      htmlBody: htmlBody
    };
  }

  function buildEmailDigest(state) {
    var rows = getFilteredTransactions(state);
    var client = repUi.selectedClient === 'All' ? 'All Clients' : repUi.selectedClient;
    var wfObj = repUi.selectedWfId === 'All' ? null : getAllWorkflows('All').find(function (w) { return w.id === repUi.selectedWfId; });
    var wfLabel = wfObj ? wfObj.name : 'All Workflows';
    var completed = rows.filter(function (r) { return isCompletedDisposition(r.status); }).length;
    var onHold = rows.filter(function (r) { return r.status === 'On Hold'; }).length;
    var flaggedRows = rows.filter(function (r) { return r.needsReview; });
    var breakdown = buildCompanyBreakdown(rows).slice(0, 12);
    var avgAht = computeAhtAvg(rows);
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone || DEFAULT_REPORT_TZ);

    var lines = [
      client + ' · ' + wfLabel + ' Client Production Report (' + todayKey + ')',
      '============================================================',
      'Summary KPIs:',
      '- Total Production Outputs: ' + rows.length,
      '- Invoiced / Completed Items: ' + completed + ' (' + (rows.length ? Math.round((completed / rows.length) * 100) : 0) + '%)',
      '- On Hold: ' + onHold,
      '- Important Job IDs Flagged for Review: ' + flaggedRows.length,
      '- Average Handle Time (AHT): ' + (avgAht ? avgAht + 's' : 'N/A'),
      '',
      'Top Companies Breakdown:'
    ];
    breakdown.forEach(function (b) {
      lines.push('  • ' + b.company + ': ' + b.total + ' total (' + b.completed + ' invoiced/done, ' + b.pending + ' pending/on hold' + (b.feesExt ? ', ' + b.feesExt + ' flagged' : '') + ')');
    });
    if (flaggedRows.length) {
      lines.push('');
      lines.push('Important Job IDs Flagged for Review (' + flaggedRows.length + '):');
      flaggedRows.slice(0, 20).forEach(function (f) {
        lines.push('  • Job ID #' + f.refNumber + ' | ' + f.company + ' | ' + f.status + (f.secondaryRef ? ' | QB #' + f.secondaryRef : '') + (f.reviewNote || f.notes ? ' — ' + (f.reviewNote || f.notes) : ''));
      });
    }
    return lines.join('\n');
  }

  function getExportDataset(state) {
    var rows = getFilteredTransactions(state);
    return {
      client: repUi.selectedClient === 'All' ? 'All-Clients' : repUi.selectedClient,
      workflow: repUi.selectedWfId === 'All' ? 'Analytics' : repUi.selectedWfId,
      headers: ['Id', 'Client', 'Workflow', 'Agent', 'Tracker Date', 'Job ID / Ref #', 'QB Invoice #', 'Company / Account', 'Status', 'Needs Review', 'Review Note', 'Fee Flag', 'AHT (s)', 'Notes'],
      rows: rows.map(function (r) {
        return [
          r.instanceId || r.id,
          r.clientName,
          r.workflowName,
          r.agentName,
          r.dateUs,
          r.refNumber,
          r.secondaryRef || '',
          r.company,
          r.status,
          r.needsReview ? 'Yes' : 'No',
          r.reviewNote || '',
          r.feeFlag,
          r.handlingSec || 0,
          r.notes || ''
        ];
      })
    };
  }

  function openEodPrintWindow(eod) {
    if (!eod || !eod.htmlBody) return false;
    var w = global.open('', '_blank', 'width=980,height=780');
    if (!w) return false;
    w.document.open();
    w.document.write(
      '<!DOCTYPE html><html><head><title>Solari Client EOD Report · ' + esc(eod.dateKey) + '</title>' +
      '<style>@page{margin:16mm;}body{font-family:Inter,Arial,sans-serif;margin:0;padding:24px;background:#f8fafc;color:#0f172a;-webkit-print-color-adjust:exact;print-color-adjust:exact;}@media print{body{background:#fff;padding:0;}}</style>' +
      '</head><body>' + eod.htmlBody + '<script>window.onload=function(){window.print();};</script></body></html>'
    );
    w.document.close();
    return true;
  }

  function openClientReportPdfWindow(state) {
    var rows = getFilteredTransactions(state);
    var client = repUi.selectedClient === 'All' ? 'All Clients' : repUi.selectedClient;
    var wfObj = repUi.selectedWfId === 'All' ? null : getAllWorkflows('All').find(function (w) { return w.id === repUi.selectedWfId; });
    var wfName = wfObj ? wfObj.name : 'All Workflows';
    var invoicedCnt = rows.filter(function (r) { return isCompletedDisposition(r.status); }).length;
    var onHoldCnt = rows.filter(function (r) { return r.status === 'On Hold'; }).length;
    var flagged = rows.filter(function (r) { return r.needsReview; });
    var avgAht = computeAhtAvg(rows);
    var eod = buildEodReport(state);
    var pct = rows.length ? Math.round((invoicedCnt / rows.length) * 100) : 0;

    var tableRows = rows.slice(0, 250).map(function (r, idx) {
      var bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
      var stColor = isCompletedDisposition(r.status) ? '#047857' : (r.status === 'On Hold' ? '#b91c1c' : '#92400e');
      var stBg = isCompletedDisposition(r.status) ? '#ecfdf5' : (r.status === 'On Hold' ? '#fef2f2' : '#fffbeb');
      return '<tr style="background:' + bg + ';">' +
        '<td style="font-family:Consolas,monospace;font-weight:700;">#' + esc(r.refNumber) + '</td>' +
        '<td><strong>' + esc(r.company) + '</strong></td>' +
        '<td style="font-family:Consolas,monospace;">' + esc(r.secondaryRef || '—') + '</td>' +
        '<td>' + esc(r.dateUs) + '</td>' +
        '<td>' + esc(r.agentName) + '</td>' +
        '<td><span style="display:inline-block;padding:2px 7px;border-radius:999px;background:' + stBg + ';color:' + stColor + ';font-weight:700;font-size:10.5px;">' + esc(r.status) + '</span>' + (r.needsReview ? ' <span style="display:inline-block;padding:2px 6px;border-radius:999px;background:#fef3c7;color:#92400e;font-weight:700;font-size:10px;">FLAG</span>' : '') + '</td>' +
        '<td>' + (r.handlingSec ? (r.handlingSec + 's') : '—') + '</td>' +
        '<td>' + esc(r.reviewNote || r.notes || '—') + '</td>' +
      '</tr>';
    }).join('');

    var w = global.open('', '_blank', 'width=1080,height=780');
    if (!w) return false;
    w.document.open();
    w.document.write(
      '<!DOCTYPE html><html><head><title>Solari Client Report · ' + esc(client) + '</title>' +
      '<style>@page{margin:14mm;}body{font-family:Inter,Arial,sans-serif;padding:24px;color:#0f172a;background:#f8fafc;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
      '.sheet{max-width:980px;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;}' +
      '.hero{background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#fff;padding:20px 24px;display:flex;justify-content:space-between;align-items:flex-start;}' +
      '.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px;}' +
      '.kpi{background:#f8fafc;border:1px solid #e2e8f0;border-top:3px solid #1e3a8a;border-radius:8px;padding:10px 12px;}' +
      '.shift{background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #2563eb;border-radius:8px;padding:10px 14px;margin-bottom:16px;font-size:12.5px;}' +
      'table{width:100%;border-collapse:collapse;font-size:11.5px;}th,td{border-bottom:1px solid #e2e8f0;padding:7px 9px;text-align:left;}th{background:#f1f5f9;font-weight:700;text-transform:uppercase;font-size:10.5px;color:#334155;}' +
      '@media print{body{background:#fff;padding:0;}.sheet{border:none;}}</style></head><body>' +
      '<div class="sheet">' +
        '<div class="hero"><div><div style="font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:#93c5fd;font-weight:700;">SOLARI STAFFING &bull; CLIENT ANALYTICS REPORT</div><h1 style="margin:4px 0;font-size:20px;">' + esc(client) + ' &mdash; ' + esc(wfName) + '</h1><div style="font-size:12px;color:#cbd5e1;">Generated ' + esc(eod.dateKey) + ' (' + esc(eod.timezone) + ')</div></div><div style="text-align:right;font-size:12px;color:#cbd5e1;"><strong>' + rows.length + '</strong> Total Records<br/>Avg AHT: <strong>' + (avgAht ? avgAht + 's' : 'N/A') + '</strong></div></div>' +
        '<div style="padding:20px 24px;">' +
          '<div class="kpis">' +
            '<div class="kpi"><div style="font-size:10px;font-weight:800;color:#64748b;">TOTAL OUTPUTS</div><div style="font-size:22px;font-weight:800;">' + rows.length + '</div></div>' +
            '<div class="kpi" style="border-top-color:#059669;background:#ecfdf5;"><div style="font-size:10px;font-weight:800;color:#065f46;">INVOICED / DONE</div><div style="font-size:22px;font-weight:800;color:#047857;">' + invoicedCnt + ' <span style="font-size:12px;">(' + pct + '%)</span></div></div>' +
            '<div class="kpi" style="border-top-color:#dc2626;background:#fef2f2;"><div style="font-size:10px;font-weight:800;color:#991b1b;">ON HOLD</div><div style="font-size:22px;font-weight:800;color:#b91c1c;">' + onHoldCnt + '</div></div>' +
            '<div class="kpi" style="border-top-color:#d97706;background:#fffbeb;"><div style="font-size:10px;font-weight:800;color:#92400e;">FLAGGED REVIEW</div><div style="font-size:22px;font-weight:800;color:#b45309;">' + flagged.length + '</div></div>' +
          '</div>' +
          '<div class="shift"><strong>Attendance (' + esc(eod.agentName) + ' &mdash; ' + esc(eod.dateKey) + '):</strong> Clock In: <strong>' + esc(eod.clockInTime) + '</strong> &nbsp;|&nbsp; Clock Out: <strong>' + esc(eod.clockOutTime) + '</strong> &nbsp;|&nbsp; Net Worked: <strong>' + esc(eod.netWorkedLabel) + '</strong></div>' +
          '<table><thead><tr><th>Job ID</th><th>Company / Account</th><th>QB #</th><th>Date</th><th>Specialist</th><th>Status</th><th>AHT</th><th>Notes / Review</th></tr></thead><tbody>' +
            (tableRows || '<tr><td colspan="8">No matching records.</td></tr>') +
          '</tbody></table>' +
        '</div>' +
      '</div><script>window.onload=function(){window.print();};</script></body></html>'
    );
    w.document.close();
    return true;
  }

  function getTransactionById(state, id) {
    return getUnifiedTransactions(state).find(function (t) { return t && t.id === id; }) || null;
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Reporting = {
    render: renderReporting,
    selectClient: function (client) {
      repUi.selectedClient = client || 'All';
      repUi.selectedWfId = 'All';
      repUi.logPage = 1;
    },
    selectWorkflow: function (wfId) {
      repUi.selectedWfId = wfId || 'All';
      repUi.logPage = 1;
    },
    setSubTab: function (tab) { repUi.subTab = tab || 'overview'; },
    setPreset: function (preset) { repUi.preset = preset || 'all'; repUi.logPage = 1; },
    setFilter: function (key, val) {
      repUi[key] = val;
      if (key !== 'logPage') repUi.logPage = 1;
    },
    resetFilters: function () {
      repUi.preset = 'all';
      repUi.customStart = '';
      repUi.customEnd = '';
      repUi.dateBasis = 'completedAt';
      repUi.shiftWindow = 'all';
      repUi.selectedClient = 'All';
      repUi.selectedWfId = 'All';
      repUi.agent = 'All';
      repUi.pivotDate = 'All';
      repUi.pivotCompany = 'All';
      repUi.pivotFlag = 'All';
      repUi.pivotDim = 'company';
      repUi.matrixDim = 'company';
      repUi.bizSearch = '';
      repUi.bizSort = 'total';
      repUi.logStatus = 'All';
      repUi.logSearch = '';
      repUi.logQuickTag = 'All';
      repUi.logPage = 1;
    },
    getTransactionById: getTransactionById,
    buildCompanyBreakdown: buildCompanyBreakdown,
    getBusinessInvoiceSummary: getBusinessInvoiceSummary,
    buildEodReport: buildEodReport,
    buildEmailDigest: buildEmailDigest,
    getExportDataset: getExportDataset,
    openPdfPrint: openClientReportPdfWindow,
    openEodPrintWindow: openEodPrintWindow
  };
})(window);
