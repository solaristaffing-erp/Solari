(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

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
    var dk = Solari.Time.getDateKeyInZone(ms, tz || 'America/New_York');
    var tm = Solari.Time.formatTimeInZone(ms, tz || 'America/New_York', true);
    return dk + ', ' + tm;
  }

  function parseUsOrIsoToIso(rawDate, fallbackMs, tz) {
    var txt = String(rawDate || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(txt)) return txt;
    var m = txt.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) {
      return m[3] + '-' + String(Number(m[1])).padStart(2, '0') + '-' + String(Number(m[2])).padStart(2, '0');
    }
    return fallbackMs ? Solari.Time.getDateKeyInZone(fallbackMs, tz || 'America/New_York') : '';
  }

  function getHourInZone(ms, tz) {
    try {
      var fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz || 'America/New_York', hour: 'numeric', hour12: false });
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

  function getUnifiedTransactions(state) {
    var tz = state.selectedTimezone || 'America/New_York';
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
      var feeFlag = r.feesInExt && r.heldForJenReview
        ? 'Fees in Ext + Jen Review'
        : (r.feesInExt ? 'Fees in Ext' : (r.heldForJenReview ? 'Jen Review' : 'Standard'));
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
        status: r.status || 'Pending',
        feeFlag: feeFlag,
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
        feeFlag: 'Standard',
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
    var tz = state.selectedTimezone || 'America/New_York';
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

  function isCompletedDisposition(st) {
    return st === 'Completed' || st === 'Submitted' || st === 'Approved';
  }

  function buildCompanyBreakdown(rows) {
    var map = {};
    (rows || []).forEach(function (tx) {
      var c = tx.company || 'Unspecified';
      if (!map[c]) map[c] = { company: c, total: 0, completed: 0, pending: 0, feesExt: 0 };
      map[c].total++;
      if (isCompletedDisposition(tx.status)) map[c].completed++;
      else map[c].pending++;
      if (tx.feeFlag !== 'Standard') map[c].feesExt++;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      return b.total - a.total || a.company.localeCompare(b.company);
    });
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
    var topProducer = agentList[0] ? agentList[0].name : '—';
    var avgAht = computeAhtAvg(rows);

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

    var compBreakdown = buildCompanyBreakdown(rows);
    var compRowsHtml = compBreakdown.slice(0, 12).map(function (c) {
      var share = total ? ((c.total / total) * 100).toFixed(1) + '%' : '0%';
      return '<tr>' +
        '<td style="max-width:170px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="' + esc(c.company) + '"><strong>' + esc(c.company) + '</strong></td>' +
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
        '<td>' + (tx.feeFlag !== 'Standard' ? '<span class="status-pill status-late" style="font-size:10.5px;">' + esc(tx.feeFlag) + '</span>' : '<span style="font-size:11.5px; color:var(--text-muted);">Standard</span>') + '</td>' +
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
          '<div class="rep-kpi-title">COMPLETED WORKFLOW ITEMS</div>' +
          '<div class="rep-kpi-num tabular" style="color:#059669;">' + completedCnt + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">' + pctComp + '% Completed / Submitted rate</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-cyan">' +
          '<div class="rep-kpi-title">ACTIVE AGENTS</div>' +
          '<div class="rep-kpi-num tabular" style="color:#0284c7;">' + agentList.length + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Top producer: ' + esc(topProducer) + '</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-amber">' +
          '<div class="rep-kpi-title">AVG HANDLE TIME (AHT)</div>' +
          '<div class="rep-kpi-num tabular" style="color:#d97706;">' + (avgAht ? avgAht + 's' : '0s') + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Mean step completion latency</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-purple">' +
          '<div class="rep-kpi-title">PEAK DAILY / HOURLY OUTPUT</div>' +
          '<div class="rep-kpi-num tabular" style="color:#7c3aed;">' + peakDayVal + ' <span style="font-size:13px; font-weight:600; color:var(--text-muted);">/ day</span></div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Peak day: ' + esc(peakDayKey ? peakDayKey.slice(5).replace('-', '/') : '—') + ' &bull; Peak hr: ' + peakHrVal + '/hr</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">Daily Volume Chart</h2><div style="font-size:11.5px; color:var(--text-muted);">Daily production output trend across selected date range</div></div><span class="status-pill status-billable tabular">Total: ' + total + '</span></div>' +
          '<div class="rep-bar-chart">' + barColsHtml + '</div>' +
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
          '<div class="card-header"><div><h2 class="card-title" style="font-size:14px;">Company Breakdown (' + compBreakdown.length + ')</h2><div style="font-size:11px; color:var(--text-muted);">Client account volume &amp; pending count</div></div></div>' +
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
          '<thead><tr><th>Job / Ref #</th><th>QB Inv #</th><th>Agent Name</th><th>Company / Account</th><th>Workflow</th><th>QA / Fee Flag</th><th>AHT (s)</th><th>Outcome</th><th>Inspect</th></tr></thead>' +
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
    if (!statuses.length) statuses = ['Completed', 'Pending'];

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
        '<div><h2 class="card-title">Hourly Velocity Matrix (Agent &times; Hour of Day &mdash; ' + esc(state.selectedTimezone || 'America/New_York') + ')</h2>' +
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
    var tz = state.selectedTimezone || 'America/New_York';
    var q = String(repUi.logSearch || '').trim().toLowerCase();
    var stCounts = {};
    rows.forEach(function (r) {
      var st = r.status || 'Pending';
      stCounts[st] = (stCounts[st] || 0) + 1;
    });

    var filtered = rows.filter(function (r) {
      if (repUi.logStatus !== 'All' && r.status !== repUi.logStatus) return false;
      if (repUi.logQuickTag !== 'All' && r.status !== repUi.logQuickTag) return false;
      if (q) {
        var hay = (r.refNumber + ' ' + r.secondaryRef + ' ' + r.company + ' ' + r.agentName + ' ' + r.agentEmail + ' ' + r.workflowName + ' ' + r.notes).toLowerCase();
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

    var quickTagsHtml = ['All'].concat(Object.keys(stCounts).sort(function (a, b) { return stCounts[b] - stCounts[a]; })).map(function (tag) {
      var cnt = tag === 'All' ? rows.length : stCounts[tag];
      var act = repUi.logQuickTag === tag;
      return '<button type="button" class="rep-preset-btn' + (act ? ' active' : '') + '" data-action="rep-log-tag" data-tag="' + esc(tag) + '">' + esc(tag) + ' (' + cnt + ')</button>';
    }).join('');

    var rowsHtml = pageRows.map(function (tx) {
      var stCls = isCompletedDisposition(tx.status) ? 'status-in' : (tx.status.indexOf('Fees') !== -1 || tx.status === 'On Hold' ? 'status-late' : 'status-break');
      return '<tr>' +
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
        '<td><span class="status-pill ' + stCls + '">' + esc(tx.status) + '</span></td>' +
        '<td class="tabular">' + esc(tx.secondaryRef || '—') + '</td>' +
        '<td style="max-width:200px;">' + esc(tx.company) + '</td>' +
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
        '<thead><tr><th>QA Review</th><th>Id</th><th>Start Time</th><th>Completion Time</th><th>AHT (s)</th><th>Agent Name</th><th>Agent Email</th><th>Workflow</th><th>Tracker Date</th><th>Job / Ref #</th><th>Status / Tagging</th><th>QB Invoice #</th><th>Company / Account</th></tr></thead>' +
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

    var bodyHtml = '';
    if (repUi.subTab === 'pivot') bodyHtml = renderPivotTab(rows);
    else if (repUi.subTab === 'hourly') bodyHtml = renderHourlyTab(rows, state);
    else if (repUi.subTab === 'ledger') bodyHtml = renderLedgerTab(rows, state);
    else bodyHtml = renderOverviewTab(rows, state);

    return '' +
      '<div class="rep-header-bar">' +
        '<div>' +
          '<h1 class="page-title">Agent Production &amp; Workflow Analytics</h1>' +
          '<p class="page-subtitle">Universal daily rollups, status &amp; outcome pivots, hourly velocity matrix, and transaction response ledger &mdash; tailored to client workflows.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="agent-workspace">&larr; Agent Workspace</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-copy-digest">✉️ Copy Client Digest</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-export-csv">📄 CSV</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-print-pdf">🖨️ Print / PDF</button>' +
          '<button type="button" class="rep-export-xlsx" data-action="rep-export-xlsx">&darr; Export Workbook (.xlsx)</button>' +
        '</div>' +
      '</div>' +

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

  function buildEmailDigest(state) {
    var rows = getFilteredTransactions(state);
    var client = repUi.selectedClient === 'All' ? 'All Clients' : repUi.selectedClient;
    var wfObj = repUi.selectedWfId === 'All' ? null : getAllWorkflows('All').find(function (w) { return w.id === repUi.selectedWfId; });
    var wfLabel = wfObj ? wfObj.name : 'All Workflows';
    var completed = rows.filter(function (r) { return isCompletedDisposition(r.status); }).length;
    var pending = rows.length - completed;
    var feesRows = rows.filter(function (r) { return r.feeFlag !== 'Standard'; });
    var breakdown = buildCompanyBreakdown(rows).slice(0, 12);
    var avgAht = computeAhtAvg(rows);
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone || 'America/New_York');

    var lines = [
      client + ' · ' + wfLabel + ' Client Production Report (' + todayKey + ')',
      '============================================================',
      'Summary KPIs:',
      '- Total Production Outputs: ' + rows.length,
      '- Completed Workflow Items: ' + completed + ' (' + (rows.length ? Math.round((completed / rows.length) * 100) : 0) + '%)',
      '- Pending / Follow-Up: ' + pending,
      '- Fees in External Notes (Jen Review): ' + feesRows.length,
      '- Average Handle Time (AHT): ' + (avgAht ? avgAht + 's' : 'N/A'),
      '',
      'Top Companies Breakdown:'
    ];
    breakdown.forEach(function (b) {
      lines.push('  • ' + b.company + ': ' + b.total + ' total (' + b.completed + ' completed, ' + b.pending + ' pending' + (b.feesExt ? ', ' + b.feesExt + ' fees in ext' : '') + ')');
    });
    if (feesRows.length) {
      lines.push('');
      lines.push('Items Flagged "fees in ext" / Held for Review (' + feesRows.length + '):');
      feesRows.slice(0, 15).forEach(function (f) {
        lines.push('  • Job #' + f.refNumber + ' | ' + f.company + (f.secondaryRef ? ' | QB #' + f.secondaryRef : '') + (f.notes ? ' — ' + f.notes : ''));
      });
    }
    return lines.join('\n');
  }

  function getExportDataset(state) {
    var rows = getFilteredTransactions(state);
    return {
      client: repUi.selectedClient === 'All' ? 'All-Clients' : repUi.selectedClient,
      workflow: repUi.selectedWfId === 'All' ? 'Analytics' : repUi.selectedWfId,
      headers: ['Id', 'Client', 'Workflow', 'Agent', 'Tracker Date', 'Job / Ref #', 'QB Invoice #', 'Company / Account', 'Status', 'Fee Flag', 'AHT (s)', 'Notes'],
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
          r.feeFlag,
          r.handlingSec || 0,
          r.notes || ''
        ];
      })
    };
  }

  function openClientReportPdfWindow(state) {
    var ds = getExportDataset(state);
    var tableHead = ds.headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('');
    var tableRows = ds.rows.slice(0, 250).map(function (row) {
      return '<tr>' + row.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
    }).join('');
    var w = global.open('', '_blank', 'width=1080,height=780');
    if (!w) return false;
    w.document.open();
    w.document.write(
      '<!DOCTYPE html><html><head><title>Solari Client Analytics Report</title>' +
      '<style>body{font-family:Inter,Arial,sans-serif;padding:24px;color:#0f172a;}h1{margin:0 0 4px;font-size:20px;}p{margin:0 0 16px;color:#475569;font-size:13px;}' +
      'table{width:100%;border-collapse:collapse;font-size:11.5px;}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}th{background:#f1f5f9;font-weight:700;}</style></head><body>' +
      '<h1>Solari Staffing — Agent Production &amp; Workflow Analytics</h1>' +
      '<p>Client: <strong>' + esc(ds.client) + '</strong> &bull; Workflow: <strong>' + esc(ds.workflow) + '</strong> &bull; Records: <strong>' + ds.rows.length + '</strong></p>' +
      '<table><thead><tr>' + tableHead + '</tr></thead><tbody>' + (tableRows || '<tr><td colspan="' + ds.headers.length + '">No matching records.</td></tr>') + '</tbody></table>' +
      '<script>window.onload=function(){window.print();};</script></body></html>'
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
      repUi.logStatus = 'All';
      repUi.logSearch = '';
      repUi.logQuickTag = 'All';
      repUi.logPage = 1;
    },
    getTransactionById: getTransactionById,
    buildEmailDigest: buildEmailDigest,
    getExportDataset: getExportDataset,
    openPdfPrint: openClientReportPdfWindow
  };
})(window);
