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
    granularity: 'daily',
    excludeOutliers: false,
    clientSafeMode: false,
    fiStatusFilter: 'All',
    fiChannelFilter: 'All',
    fiSourceFilter: 'All',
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
    logPage: 1,
    selectedTxIds: {}
  };

  function getReportingWorkflowsHelper() {
    return (Solari.Data && Solari.Data.ReportingWorkflows) || null;
  }

  function getReportingScope(state) {
    var activeEmp = (Solari.Store && Solari.Store.getActiveEmployee) ? Solari.Store.getActiveEmployee() : null;
    var canViewAll = true;
    if (Solari.Store && typeof Solari.Store.isSupervisorOrUp === 'function') {
      canViewAll = Boolean(Solari.Store.isSupervisorOrUp());
    } else if (activeEmp) {
      var roles = Array.isArray(activeEmp.accessRoles) && activeEmp.accessRoles.length
        ? activeEmp.accessRoles
        : [activeEmp.role || 'Agent'];
      canViewAll = roles.some(function (r) {
        return ['Supervisor', 'Manager', 'Director', 'HR', 'Executive', 'Admin', 'CEO'].indexOf(r) !== -1;
      });
    }
    var lockedAgentName = (!canViewAll && activeEmp && activeEmp.name) ? String(activeEmp.name) : '';
    var lockedEmployeeId = (!canViewAll && activeEmp && activeEmp.id) ? String(activeEmp.id) : '';
    return {
      activeEmployee: activeEmp,
      canViewAll: canViewAll,
      isAgentOnly: !canViewAll,
      lockedAgentName: lockedAgentName,
      lockedEmployeeId: lockedEmployeeId
    };
  }

  function txMatchesEmployeeScope(tx, scope) {
    if (!scope || scope.canViewAll) return true;
    if (scope.lockedEmployeeId && tx.employeeId && tx.employeeId === scope.lockedEmployeeId) return true;
    if (scope.lockedAgentName && tx.agentName && tx.agentName.toLowerCase() === scope.lockedAgentName.toLowerCase()) return true;
    return false;
  }

  function getPeriodKey(isoDate, granularity) {
    var d = String(isoDate || '').trim();
    if (!d || d.length < 7) return d || 'Unknown';
    var g = granularity || 'daily';
    if (g === 'yearly') return d.slice(0, 4);
    if (g === 'monthly') return d.slice(0, 7);
    if (g === 'weekly') {
      var parts = d.slice(0, 10).split('-').map(Number);
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        var dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
        var wd = dt.getUTCDay();
        var diffMon = wd === 0 ? -6 : (1 - wd);
        dt.setUTCDate(dt.getUTCDate() + diffMon);
        return dt.toISOString().slice(0, 10);
      }
      return d.slice(0, 10);
    }
    return d.slice(0, 10);
  }

  function formatPeriodLabel(periodKey, granularity) {
    var k = String(periodKey || '');
    var g = granularity || 'daily';
    if (!k) return '—';
    if (g === 'yearly') return k;
    if (g === 'monthly') return k;
    if (g === 'weekly') return k.length === 10 ? ('Wk ' + k.slice(5).replace('-', '/')) : k;
    return k.length === 10 ? k.slice(5).replace('-', '/') : k;
  }

  function getGranularityMeta(granularity) {
    var g = granularity || 'daily';
    if (g === 'weekly') return { key: 'weekly', label: 'Weekly', noun: 'Week', maxBars: 16 };
    if (g === 'monthly') return { key: 'monthly', label: 'Monthly', noun: 'Month', maxBars: 18 };
    if (g === 'yearly') return { key: 'yearly', label: 'Yearly', noun: 'Year', maxBars: 10 };
    return { key: 'daily', label: 'Daily', noun: 'Day', maxBars: 14 };
  }

  function computeAhtStats(rows, excludeOutliers) {
    var list = rows || [];
    var outlierCount = 0;
    var timedVals = [];
    list.forEach(function (r) {
      if (!r) return;
      var sec = Number(r.handlingSec) || 0;
      if (sec <= 0) return;
      var isOut = Boolean(r.isOutlier);
      if (isOut) outlierCount++;
      if (excludeOutliers && isOut) return;
      timedVals.push(sec);
    });
    if (!timedVals.length) {
      return { avgSec: 0, medianSec: 0, timedCount: 0, outlierCount: outlierCount };
    }
    var sum = timedVals.reduce(function (a, b) { return a + b; }, 0);
    var avgSec = Math.round(sum / timedVals.length);
    timedVals.sort(function (a, b) { return a - b; });
    var mid = Math.floor(timedVals.length / 2);
    var medianSec = timedVals.length % 2 === 1
      ? Math.round(timedVals[mid])
      : Math.round((timedVals[mid - 1] + timedVals[mid]) / 2);
    return { avgSec: avgSec, medianSec: medianSec, timedCount: timedVals.length, outlierCount: outlierCount };
  }

  function isTxCompletedOrScheduled(tx) {
    if (!tx) return false;
    if (tx.workflowId === 'ipermit-final-inspection') {
      return tx.coreStatus === 'Scheduled';
    }
    return isCompletedDisposition(tx.status);
  }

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
    var rw = getReportingWorkflowsHelper();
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
      var isOut = rw ? rw.isHandlingOutlier(hSec, 'ipermit-invoice') : (hSec > 0 && (hSec < 10 || hSec > 3600));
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
        employeeId: r.agentId || (empObj && empObj.id) || '',
        agentName: r.agentName || (empObj && empObj.name) || 'Jeneza Gallego',
        agentEmail: r.agentEmail || (empObj && empObj.email) || '',
        status: normStatus,
        coreStatus: normStatus,
        disposition: normStatus,
        rawDisposition: normStatus,
        schedulingChannel: '',
        inspectionType: '',
        jobSource: '',
        targetDate: '',
        followUpResolved: false,
        feeFlag: feeFlag,
        needsReview: needsReview,
        reviewNote: String(r.reviewNote || ''),
        slaBucket: slaBucket,
        handlingSec: hSec,
        isOutlier: isOut,
        startedAt: startedAt,
        completedAt: completedAt,
        notes: r.notes || '',
        raw: r
      });
    });

    var fiSeenByJob = {};
    (state.workspaceLogs || []).forEach(function (l) {
      if (!l) return;
      var wfId = l.workflowId || 'ipermit-permit-application';
      var proj = (Solari.Store && Solari.Store.getProjectById) ? Solari.Store.getProjectById(wfId) : null;
      var completedAt = Number(l.completedAt || l.createdAt || Solari.Time.now());
      var hSec = Math.max(0, Number(l.handlingSec) || 0);
      var startedAt = Number(l.startedAt) || (completedAt - hSec * 1000);
      var iso = Solari.Time.getDateKeyInZone(completedAt, tz);
      var empObj = (l.employeeId && empById[l.employeeId]) || (l.employeeName && empByName[String(l.employeeName).toLowerCase()]) || null;
      var slaBucket = !hSec ? 'Untimed' : (hSec <= 300 ? 'Standard (<=5m)' : 'Extended (>5m)');
      var isOut = rw ? rw.isHandlingOutlier(hSec, wfId) : (hSec > 0 && (hSec < 10 || hSec > 3600));
      var fiNorm = (wfId === 'ipermit-final-inspection' && rw) ? rw.normalizeFinalInspectionRecord(l) : null;
      if (wfId === 'ipermit-final-inspection' && l.caseNumber) {
        var jk = String(l.caseNumber).trim().toLowerCase();
        if (!fiSeenByJob[jk]) fiSeenByJob[jk] = [];
        fiSeenByJob[jk].push(completedAt);
      }
      list.push({
        id: l.id,
        sourceType: 'workflow',
        instanceId: l.instanceId || l.id,
        refNumber: l.caseNumber || '—',
        secondaryRef: l.contactPhone || '',
        dateUs: iso,
        isoTrackerDate: iso,
        isoCompletedDate: iso,
        hourOfDay: getHourInZone(completedAt, tz),
        clientName: l.clientName || (proj && proj.client) || 'iPermit',
        workflowId: wfId,
        workflowName: l.workflowName || (proj && proj.name) || wfId,
        company: l.municipality || '—',
        employeeId: l.employeeId || (empObj && empObj.id) || '',
        agentName: l.employeeName || (empObj && empObj.name) || 'Agent',
        agentEmail: l.agentEmail || (empObj && empObj.email) || '',
        status: fiNorm ? fiNorm.coreStatus : (l.status || 'Completed'),
        coreStatus: fiNorm ? fiNorm.coreStatus : (l.status || 'Completed'),
        disposition: fiNorm ? fiNorm.disposition : (l.disposition || l.status || 'Completed'),
        rawDisposition: fiNorm ? fiNorm.rawDisposition : (l.disposition || l.status || 'Completed'),
        schedulingChannel: fiNorm ? fiNorm.schedulingChannel : '',
        inspectionType: fiNorm ? fiNorm.inspectionType : (l.inspectionType || ''),
        jobSource: fiNorm ? fiNorm.jobSource : (l.jobSource || ''),
        targetDate: fiNorm ? fiNorm.targetDate : (l.preferredDate || l.followUpDueDate || ''),
        followUpResolved: Boolean(l.followUpResolved),
        feeFlag: l.needsReview ? 'Needs Review' : 'Standard',
        needsReview: Boolean(l.needsReview),
        reviewNote: String(l.reviewNote || ''),
        slaBucket: slaBucket,
        handlingSec: hSec,
        isOutlier: isOut,
        startedAt: startedAt,
        completedAt: completedAt,
        notes: l.notes || '',
        raw: l
      });
    });

    (state.fiOutboundQueue || []).forEach(function (q) {
      if (!q) return;
      var hasActivity = Number(q.completedAt) > 0 || Number(q.numberOfCalls) > 0 || (q.lastDisposition && q.lastDisposition !== 'New');
      if (!hasActivity) return;
      var completedAt = Number(q.completedAt || q.lastAttemptAt || q.updatedAt || q.createdAt || 0);
      if (!completedAt) return;
      var jobRef = String(q.jobNumber || q.caseNumber || q.id || '—').trim();
      var jk = jobRef.toLowerCase();
      var seenTs = fiSeenByJob[jk] || [];
      var isDup = seenTs.some(function (ts) { return Math.abs(ts - completedAt) <= 60000; });
      if (isDup) return;
      var hSec = Math.max(0, Number(q.handlingSec) || 0);
      var startedAt = Number(q.startedAt) || (completedAt - hSec * 1000);
      var iso = Solari.Time.getDateKeyInZone(completedAt, tz);
      var empObj = (q.assignedTo && empById[q.assignedTo]) || (q.employeeId && empById[q.employeeId]) || (q.completedBy && empByName[String(q.completedBy).toLowerCase()]) || (q.assignedToName && empByName[String(q.assignedToName).toLowerCase()]) || null;
      var fiNorm = rw
        ? rw.normalizeFinalInspectionRecord({
            disposition: q.lastDisposition || q.queueStatus || 'Follow-Up',
            status: q.queueStatus || q.lastDisposition || 'Follow-Up',
            schedulingChannel: q.schedulingChannel || 'Phone Scheduling',
            jobSource: q.jobSource || 'iPermit Pro Queue',
            inspectionType: q.inspectionType || q.jobType || '',
            preferredDate: q.preferredDate || q.scheduledDate || q.followUpDueDate || '',
            notes: q.callNote || q.notes || ''
          })
        : {
            coreStatus: 'Follow-Up',
            disposition: q.lastDisposition || 'Follow-Up',
            rawDisposition: q.lastDisposition || 'Follow-Up',
            schedulingChannel: 'Phone Scheduling',
            inspectionType: 'Mechanical Final',
            jobSource: 'iPermit Pro Queue',
            targetDate: q.preferredDate || q.followUpDueDate || ''
          };
      var isOut = rw ? rw.isHandlingOutlier(hSec, 'ipermit-final-inspection') : (hSec > 0 && (hSec < 10 || hSec > 3600));
      var slaBucket = !hSec ? 'Untimed' : (hSec <= 300 ? 'Standard (<=5m)' : 'Extended (>5m)');
      list.push({
        id: 'fiq-' + (q.id || jobRef),
        sourceType: 'fi-outbound',
        instanceId: q.id || ('fiq-' + jobRef),
        refNumber: jobRef,
        secondaryRef: q.phone || q.contactPhone || '',
        dateUs: iso,
        isoTrackerDate: iso,
        isoCompletedDate: iso,
        hourOfDay: getHourInZone(completedAt, tz),
        clientName: 'iPermit',
        workflowId: 'ipermit-final-inspection',
        workflowName: 'Final Inspection',
        company: q.municipality || q.city || q.contractor || '—',
        employeeId: (empObj && empObj.id) || q.assignedTo || q.employeeId || '',
        agentName: q.completedBy || q.assignedToName || (empObj && empObj.name) || 'Agent',
        agentEmail: (empObj && empObj.email) || '',
        status: fiNorm.coreStatus,
        coreStatus: fiNorm.coreStatus,
        disposition: fiNorm.disposition,
        rawDisposition: fiNorm.rawDisposition,
        schedulingChannel: fiNorm.schedulingChannel,
        inspectionType: fiNorm.inspectionType,
        jobSource: fiNorm.jobSource,
        targetDate: fiNorm.targetDate,
        followUpResolved: Boolean(q.queueStatus === 'Completed' || fiNorm.coreStatus === 'Scheduled'),
        feeFlag: 'Standard',
        needsReview: false,
        reviewNote: '',
        slaBucket: slaBucket,
        handlingSec: hSec,
        isOutlier: isOut,
        startedAt: startedAt,
        completedAt: completedAt,
        notes: q.callNote || q.notes || '',
        raw: q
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
    if (p === 'this-year') return { start: todayKey.slice(0, 4) + '-01-01', end: todayKey };
    if (p === 'last-year') {
      var ly = String(Number(todayKey.slice(0, 4)) - 1);
      return { start: ly + '-01-01', end: ly + '-12-31' };
    }
    if (p === 'custom') return { start: repUi.customStart || '', end: repUi.customEnd || '' };
    return { start: '', end: '' };
  }

  function getFilteredTransactions(state) {
    var all = getUnifiedTransactions(state);
    var bounds = getDateBoundsForPreset(state);
    var scope = getReportingScope(state);
    if (scope.isAgentOnly && scope.lockedAgentName) {
      repUi.agent = scope.lockedAgentName;
    }
    return all.filter(function (tx) {
      if (!txMatchesEmployeeScope(tx, scope)) return false;
      if (repUi.selectedClient !== 'All' && tx.clientName !== repUi.selectedClient) return false;
      if (repUi.selectedWfId !== 'All' && tx.workflowId !== repUi.selectedWfId) return false;
      if (scope.canViewAll && !repUi.clientSafeMode && repUi.agent !== 'All' && tx.agentName !== repUi.agent) return false;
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
    var clientSafe = Boolean(repUi.clientSafeMode);
    var gran = repUi.granularity || 'daily';
    var gMeta = getGranularityMeta(gran);

    var agentMap = {};
    var periodMap = {};
    var periodRowsMap = {};
    var hourPeakMap = {};
    rows.forEach(function (tx) {
      var ag = tx.agentName || 'Agent';
      if (!agentMap[ag]) agentMap[ag] = { name: ag, count: 0, rows: [] };
      agentMap[ag].count++;
      agentMap[ag].rows.push(tx);

      var dk = repUi.dateBasis === 'trackerDate' ? tx.isoTrackerDate : tx.isoCompletedDate;
      var pk = getPeriodKey(dk, gran);
      periodMap[pk] = (periodMap[pk] || 0) + 1;
      if (pk) {
        if (!periodRowsMap[pk]) periodRowsMap[pk] = [];
        periodRowsMap[pk].push(tx);
      }

      var hk = dk + ' ' + formatHourLabel(tx.hourOfDay);
      hourPeakMap[hk] = (hourPeakMap[hk] || 0) + 1;
    });

    var agentList = Object.keys(agentMap).map(function (k) { return agentMap[k]; }).sort(function (a, b) {
      return b.count - a.count || a.name.localeCompare(b.name);
    });
    var repTz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var topProducer = agentList[0] ? agentList[0].name : '—';
    var ahtStats = computeAhtStats(rows, repUi.excludeOutliers);
    var avgAht = repUi.excludeOutliers ? ahtStats.avgSec : computeAhtAvg(rows);
    var avgInvPerHr = computeAvgInvoicesPerHour(rows, repTz);

    var periodBreakdownRows = Object.keys(periodRowsMap).sort().reverse().map(function (pk) {
      var list = periodRowsMap[pk];
      var invC = list.filter(function (r) { return isCompletedDisposition(r.status); }).length;
      var holdC = list.filter(function (r) { return r.status === 'On Hold'; }).length;
      var flagC = list.filter(function (r) { return r.needsReview; }).length;
      var dPerHr = computeAvgInvoicesPerHour(list, repTz);
      var dAht = repUi.excludeOutliers ? computeAhtStats(list, true).avgSec : computeAhtAvg(list);
      return { periodKey: pk, total: list.length, invoiced: invC, onHold: holdC, flagged: flagC, avgPerHr: dPerHr, avgAhtSec: dAht };
    });
    var dailyBreakdownHtml = periodBreakdownRows.slice(0, 18).map(function (d) {
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(gran === 'weekly' ? ('Wk of ' + d.periodKey) : d.periodKey) + '</strong></td>' +
        '<td class="tabular"><strong>' + d.total + '</strong></td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + d.invoiced + '</td>' +
        '<td class="tabular">' + (d.onHold || 0) + '</td>' +
        '<td class="tabular">' + (d.flagged || 0) + '</td>' +
        '<td class="tabular"><strong style="font-size:13.5px; color:#d97706;">' + (d.avgPerHr ? (d.avgPerHr + ' / hr') : '0 / hr') + '</strong>' +
          '<div style="font-size:10.5px; color:var(--text-muted);">AHT: ' + (d.avgAhtSec ? (d.avgAhtSec + 's') : '—') + '</div></td>' +
      '</tr>';
    }).join('');

    var periodKeys = Object.keys(periodMap).filter(Boolean).sort();
    var peakPeriodKey = '';
    var peakPeriodVal = 0;
    periodKeys.forEach(function (k) {
      if (periodMap[k] > peakPeriodVal) { peakPeriodVal = periodMap[k]; peakPeriodKey = k; }
    });
    var peakHrVal = 0;
    Object.keys(hourPeakMap).forEach(function (k) {
      if (hourPeakMap[k] > peakHrVal) peakHrVal = hourPeakMap[k];
    });

    var minD = periodKeys[0] || '—';
    var maxD = periodKeys[periodKeys.length - 1] || '—';
    var maxBar = Math.max(1, peakPeriodVal);

    var barColsHtml = periodKeys.slice(-gMeta.maxBars).map(function (pk) {
      var val = periodMap[pk] || 0;
      var hPct = Math.max(6, Math.round((val / maxBar) * 100));
      var lbl = formatPeriodLabel(pk, gran);
      return '<div class="rep-bar-col">' +
        '<div class="rep-bar-val tabular">' + val + '</div>' +
        '<div class="rep-bar-fill" style="height:' + hPct + '%;"></div>' +
        '<div class="rep-bar-lbl tabular">' + esc(lbl) + '</div>' +
      '</div>';
    }).join('') || '<div class="empty-state">No volume across selected date range.</div>';

    var leaderHtml = agentList.map(function (ag, idx) {
      var share = total ? ((ag.count / total) * 100).toFixed(1) : '0.0';
      var agStats = computeAhtStats(ag.rows, repUi.excludeOutliers);
      var ahtTxt = agStats.avgSec ? formatDurationSec(agStats.avgSec) : '—';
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
      var bAvg = repUi.excludeOutliers ? computeAhtStats(bRows, true).avgSec : computeAhtAvg(bRows);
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
        (clientSafe ? '' : '<td>' + esc(tx.agentName) + '</td>') +
        '<td style="max-width:200px;"><strong>' + esc(tx.company) + '</strong></td>' +
        '<td>' + esc(tx.workflowName) + '</td>' +
        '<td>' + (tx.needsReview ? '<span class="status-pill status-late" style="font-size:10.5px; background:#fef3c7; color:#92400e; border-color:#f59e0b;">&#128681; ' + esc(tx.feeFlag) + '</span>' : (tx.feeFlag !== 'Standard' ? '<span class="status-pill status-late" style="font-size:10.5px;">' + esc(tx.feeFlag) + '</span>' : '<span style="font-size:11.5px; color:var(--text-muted);">Standard</span>')) + (tx.reviewNote ? '<div style="font-size:10.5px; color:#92400e; margin-top:2px;">' + esc(tx.reviewNote) + '</div>' : '') + '</td>' +
        '<td class="tabular">' + formatDurationSec(tx.handlingSec) + (tx.isOutlier ? ' <span class="rep-outlier-pill" title="Outlier handling time">!</span>' : '') + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(tx.status) + '</span></td>' +
        '<td><button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + esc(tx.id) + '">Inspect</button></td>' +
      '</tr>';
    }).join('');

    var rightPanelHtml = clientSafe
      ? '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">Team Aggregate Summary (Client-Safe View)</h2><div style="font-size:11.5px; color:var(--text-muted);">Individual agent rankings hidden in Client-Safe Mode</div></div><span class="status-pill status-in">Client-Safe</span></div>' +
          '<div class="table-wrap"><table><thead><tr><th>Metric</th><th>Team Value</th></tr></thead><tbody>' +
            '<tr><td>Total Production Outputs</td><td class="tabular"><strong>' + total + '</strong></td></tr>' +
            '<tr><td>Invoiced / Completed</td><td class="tabular" style="color:#059669; font-weight:700;">' + completedCnt + ' (' + pctComp + '%)</td></tr>' +
            '<tr><td>Avg Invoices Processed / Hr</td><td class="tabular"><strong>' + (avgInvPerHr ? (avgInvPerHr + ' / hr') : '0 / hr') + '</strong></td></tr>' +
            '<tr><td>Average Handle Time (AHT)</td><td class="tabular"><strong>' + formatDurationSec(avgAht) + '</strong>' + (ahtStats.medianSec ? ' (Median: ' + formatDurationSec(ahtStats.medianSec) + ')' : '') + '</td></tr>' +
            '<tr><td>Active Specialists Contributing</td><td class="tabular">' + agentList.length + '</td></tr>' +
          '</tbody></table></div>' +
        '</div>'
      : '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">Agent Leaderboard</h2><div style="font-size:11.5px; color:var(--text-muted);">Ranked production volume, output share %, and Average Handle Time (AHT)</div></div><span class="status-pill status-in tabular">' + agentList.length + ' Agents</span></div>' +
          '<div class="table-wrap" style="max-height:220px; overflow-y:auto;">' +
            '<table><thead><tr><th>Rank</th><th>Agent Name</th><th>Outputs</th><th>Share %</th><th>Avg AHT</th></tr></thead>' +
            '<tbody>' + (leaderHtml || '<tr><td colspan="5" class="empty-state">No agent outputs yet.</td></tr>') + '</tbody></table>' +
          '</div>' +
        '</div>';

    return '' +
      '<div class="rep-kpi-5">' +
        '<div class="rep-kpi-card accent-navy">' +
          '<div class="rep-kpi-title">TOTAL PRODUCTION OUTPUTS</div>' +
          '<div class="rep-kpi-num tabular" style="color:#312e81;">' + total + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Across ' + periodKeys.length + ' ' + gMeta.noun.toLowerCase() + '(s) (' + esc(minD) + ' to ' + esc(maxD) + ')</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-emerald">' +
          '<div class="rep-kpi-title">' + (repUi.selectedWfId === 'ipermit-invoice' ? 'INVOICED ITEMS' : 'INVOICED / COMPLETED ITEMS') + '</div>' +
          '<div class="rep-kpi-num tabular" style="color:#059669;">' + completedCnt + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">' + pctComp + '% Invoiced / Completed rate</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-cyan">' +
          '<div class="rep-kpi-title">ACTIVE AGENTS</div>' +
          '<div class="rep-kpi-num tabular" style="color:#0284c7;">' + agentList.length + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">' + (clientSafe ? 'Client-Safe aggregate view' : ('Top producer: ' + esc(topProducer))) + '</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-amber">' +
          '<div class="rep-kpi-title">AVG INVOICES PROCESSED / HR</div>' +
          '<div class="rep-kpi-num tabular" style="color:#d97706;">' + (avgInvPerHr ? (avgInvPerHr + ' <span style="font-size:13px; font-weight:700;">/ hr</span>') : '0 <span style="font-size:13px; font-weight:700;">/ hr</span>') + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted);">AHT: ' + (avgAht ? avgAht + 's' : '0s') + (ahtStats.medianSec ? (' &bull; Med: ' + ahtStats.medianSec + 's') : '') + '</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-purple">' +
          '<div class="rep-kpi-title">PEAK ' + gMeta.label.toUpperCase() + ' / HOURLY OUTPUT</div>' +
          '<div class="rep-kpi-num tabular" style="color:#7c3aed;">' + peakPeriodVal + ' <span style="font-size:13px; font-weight:600; color:var(--text-muted);">/ ' + gMeta.noun.toLowerCase() + '</span></div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Peak: ' + esc(formatPeriodLabel(peakPeriodKey, gran)) + ' &bull; Peak hr: ' + peakHrVal + '/hr</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">' + esc(gMeta.label) + ' Volume Chart &amp; Hourly Throughput</h2><div style="font-size:11.5px; color:var(--text-muted);">' + esc(gMeta.label) + ' production trend &amp; Average Invoices Processed / Hour</div></div><span class="status-pill status-billable tabular">Total: ' + total + '</span></div>' +
          '<div class="rep-bar-chart">' + barColsHtml + '</div>' +
          '<div class="table-wrap" style="margin-top:12px; max-height:210px; overflow-y:auto;">' +
            '<table><thead><tr><th>' + esc(gMeta.noun) + '</th><th>Total</th><th>Done</th><th>Hold</th><th>Flag</th><th>Avg Inv / Hr (AHT)</th></tr></thead>' +
            '<tbody>' + (dailyBreakdownHtml || '<tr><td colspan="6" class="empty-state">No period data.</td></tr>') + '</tbody></table>' +
          '</div>' +
        '</div>' +
        rightPanelHtml +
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
          '<thead><tr><th>Job ID / Ref #</th><th>QB Inv #</th>' + (clientSafe ? '' : '<th>Agent Name</th>') + '<th>Company / Account</th><th>Workflow</th><th>QA / Review Flag</th><th>AHT (s)</th><th>Outcome</th><th>Inspect</th></tr></thead>' +
          '<tbody>' + (detailRowsHtml || '<tr><td colspan="' + (clientSafe ? 8 : 9) + '" class="empty-state">No records match the current filters.</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>';
  }

  function getFiAgingBucket(tx, nowMs) {
    var elapsedHrs = Math.max(0, (nowMs - (Number(tx.completedAt) || nowMs)) / 3600000);
    if (elapsedHrs < 24) return '0-24h';
    if (elapsedHrs < 48) return '24-48h';
    return '48h+';
  }

  function getFiPipelineWeekKey(tx) {
    var td = String(tx.targetDate || '').trim();
    var iso = parseUsOrIsoToIso(td, 0, DEFAULT_REPORT_TZ);
    if (!iso || iso.length < 10) return 'Unscheduled';
    return getPeriodKey(iso, 'weekly');
  }

  function getFilteredFiPivotRows(rows) {
    return (rows || []).filter(function (r) {
      if (repUi.fiStatusFilter !== 'All' && r.coreStatus !== repUi.fiStatusFilter) return false;
      if (repUi.fiChannelFilter !== 'All' && r.schedulingChannel !== repUi.fiChannelFilter) return false;
      if (repUi.fiSourceFilter !== 'All' && r.jobSource !== repUi.fiSourceFilter) return false;
      return true;
    });
  }

  function isNonActionableFiTouch(tx) {
    if (!tx) return true;
    var dispLow = String(tx.disposition || tx.rawDisposition || '').trim().toLowerCase();
    var refLow = String(tx.refNumber || tx.jobNumber || tx.caseNumber || '').trim().toLowerCase();
    var noteLow = String(tx.notes || '').trim().toLowerCase();
    if (dispLow === 'no details provided') return true;
    if (!refLow || refLow === 'na' || refLow === 'n/a' || refLow === '—' || refLow === '-') return true;
    if (refLow.indexOf('n/a') === 0 || refLow.indexOf('na ') === 0 || refLow.indexOf('wrong number') !== -1 || refLow.indexOf('hang up') !== -1 || refLow.indexOf('hung up') !== -1) return true;
    if (noteLow.indexOf('wrong number') !== -1 && !/^\d{5,}$/.test(refLow)) return true;
    return false;
  }

  function fiStatusPillClass(coreStatus) {
    if (coreStatus === 'Scheduled') return 'status-in';
    if (coreStatus === 'Unresolved') return 'status-late';
    if (coreStatus === 'Future Dated') return 'status-billable';
    return 'status-break';
  }

  function renderFinalInspectionOverviewTab(rows, state) {
    var repTz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var nowMs = Solari.Time.now();
    var total = rows.length;
    var scheduledCnt = rows.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
    var followUpCnt = rows.filter(function (r) { return r.coreStatus === 'Follow-Up'; }).length;
    var unresolvedCnt = rows.filter(function (r) { return r.coreStatus === 'Unresolved'; }).length;
    var futureDatedCnt = rows.filter(function (r) { return r.coreStatus === 'Future Dated'; }).length;
    var convPct = total ? ((scheduledCnt / total) * 100).toFixed(1) : '0.0';
    var itemsPerHr = computeAvgInvoicesPerHour(rows, repTz);
    var ahtStats = computeAhtStats(rows, repUi.excludeOutliers);
    var clientSafe = Boolean(repUi.clientSafeMode);
    var gran = repUi.granularity || 'daily';
    var gMeta = getGranularityMeta(gran);

    var agingBuckets = {
      '0-24h': { total: 0, followUp: 0, unresolved: 0 },
      '24-48h': { total: 0, followUp: 0, unresolved: 0 },
      '48h+': { total: 0, followUp: 0, unresolved: 0 }
    };
    rows.forEach(function (tx) {
      if (tx.followUpResolved) return;
      if (isNonActionableFiTouch(tx)) return;
      if (tx.coreStatus !== 'Follow-Up' && tx.coreStatus !== 'Unresolved') return;
      var bk = getFiAgingBucket(tx, nowMs);
      agingBuckets[bk].total++;
      if (tx.coreStatus === 'Follow-Up') agingBuckets[bk].followUp++;
      else agingBuckets[bk].unresolved++;
    });

    var pipelineMap = {};
    rows.forEach(function (tx) {
      if (tx.coreStatus !== 'Future Dated') return;
      var wk = getFiPipelineWeekKey(tx);
      if (!pipelineMap[wk]) pipelineMap[wk] = { weekKey: wk, count: 0, dates: {} };
      pipelineMap[wk].count++;
      var td = String(tx.targetDate || 'Unspecified').trim() || 'Unspecified';
      pipelineMap[wk].dates[td] = (pipelineMap[wk].dates[td] || 0) + 1;
    });
    var pipelineList = Object.keys(pipelineMap).sort(function (a, b) {
      if (a === 'Unscheduled') return 1;
      if (b === 'Unscheduled') return -1;
      return a.localeCompare(b);
    }).map(function (k) { return pipelineMap[k]; });

    var periodRowsMap = {};
    rows.forEach(function (tx) {
      var dk = repUi.dateBasis === 'trackerDate' ? tx.isoTrackerDate : tx.isoCompletedDate;
      var pk = getPeriodKey(dk, gran);
      if (!pk) return;
      if (!periodRowsMap[pk]) periodRowsMap[pk] = [];
      periodRowsMap[pk].push(tx);
    });
    var periodKeys = Object.keys(periodRowsMap).sort();
    var maxBar = Math.max(1, periodKeys.reduce(function (m, k) { return Math.max(m, periodRowsMap[k].length); }, 0));
    var barColsHtml = periodKeys.slice(-gMeta.maxBars).map(function (pk) {
      var val = periodRowsMap[pk].length;
      var hPct = Math.max(6, Math.round((val / maxBar) * 100));
      return '<div class="rep-bar-col">' +
        '<div class="rep-bar-val tabular">' + val + '</div>' +
        '<div class="rep-bar-fill" style="height:' + hPct + '%;"></div>' +
        '<div class="rep-bar-lbl tabular">' + esc(formatPeriodLabel(pk, gran)) + '</div>' +
      '</div>';
    }).join('') || '<div class="empty-state">No Final Inspection activity in range.</div>';

    var periodTableHtml = periodKeys.slice().reverse().slice(0, 18).map(function (pk) {
      var list = periodRowsMap[pk];
      var sc = list.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
      var fu = list.filter(function (r) { return r.coreStatus === 'Follow-Up'; }).length;
      var un = list.filter(function (r) { return r.coreStatus === 'Unresolved'; }).length;
      var fd = list.filter(function (r) { return r.coreStatus === 'Future Dated'; }).length;
      var pConv = list.length ? Math.round((sc / list.length) * 100) + '%' : '0%';
      var pRate = computeAvgInvoicesPerHour(list, repTz);
      var pAht = computeAhtStats(list, repUi.excludeOutliers);
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(gran === 'weekly' ? ('Wk of ' + pk) : pk) + '</strong></td>' +
        '<td class="tabular"><strong>' + list.length + '</strong></td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + sc + ' <span style="font-size:10.5px; color:var(--text-muted);">(' + pConv + ')</span></td>' +
        '<td class="tabular">' + fu + '</td>' +
        '<td class="tabular">' + un + '</td>' +
        '<td class="tabular">' + fd + '</td>' +
        '<td class="tabular"><strong style="color:#d97706;">' + pRate + '/hr</strong><div style="font-size:10.5px; color:var(--text-muted);">AHT: ' + formatDurationSec(pAht.avgSec) + '</div></td>' +
      '</tr>';
    }).join('');

    var channelMap = {};
    rows.forEach(function (tx) {
      var ch = tx.schedulingChannel || 'Portal Scheduling';
      if (!channelMap[ch]) channelMap[ch] = { channel: ch, total: 0, scheduled: 0 };
      channelMap[ch].total++;
      if (tx.coreStatus === 'Scheduled') channelMap[ch].scheduled++;
    });
    var channelRowsHtml = Object.keys(channelMap).sort(function (a, b) { return channelMap[b].total - channelMap[a].total; }).map(function (k) {
      var c = channelMap[k];
      var share = total ? ((c.total / total) * 100).toFixed(1) + '%' : '0%';
      var cConv = c.total ? Math.round((c.scheduled / c.total) * 100) + '%' : '0%';
      return '<tr><td><strong>' + esc(c.channel) + '</strong></td><td class="tabular"><strong>' + c.total + '</strong></td><td class="tabular">' + share + '</td><td class="tabular" style="color:#059669; font-weight:700;">' + c.scheduled + ' (' + cConv + ')</td></tr>';
    }).join('');

    var agentMap = {};
    rows.forEach(function (tx) {
      var ag = tx.agentName || 'Agent';
      if (!agentMap[ag]) agentMap[ag] = { name: ag, rows: [] };
      agentMap[ag].rows.push(tx);
    });
    var agentRowsHtml = Object.keys(agentMap).map(function (k) { return agentMap[k]; }).sort(function (a, b) {
      return b.rows.length - a.rows.length || a.name.localeCompare(b.name);
    }).map(function (ag) {
      var sc = ag.rows.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
      var fu = ag.rows.filter(function (r) { return r.coreStatus === 'Follow-Up'; }).length;
      var un = ag.rows.filter(function (r) { return r.coreStatus === 'Unresolved'; }).length;
      var st = computeAhtStats(ag.rows, repUi.excludeOutliers);
      var cPct = ag.rows.length ? Math.round((sc / ag.rows.length) * 100) + '%' : '0%';
      return '<tr>' +
        '<td><strong>' + esc(ag.name) + '</strong></td>' +
        '<td class="tabular"><strong>' + ag.rows.length + '</strong></td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + sc + ' (' + cPct + ')</td>' +
        '<td class="tabular">' + fu + '</td>' +
        '<td class="tabular">' + un + '</td>' +
        '<td class="tabular">' + formatDurationSec(st.avgSec) + ' / ' + formatDurationSec(st.medianSec) + '</td>' +
      '</tr>';
    }).join('');

    var pipelineRowsHtml = pipelineList.map(function (p) {
      var dateSummary = Object.keys(p.dates).sort().slice(0, 4).map(function (d) {
        return esc(d) + ' (' + p.dates[d] + ')';
      }).join(', ');
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(p.weekKey === 'Unscheduled' ? 'No Target Date Logged' : ('Week of ' + p.weekKey)) + '</strong></td>' +
        '<td style="font-size:11.5px; color:var(--text-muted);">' + dateSummary + '</td>' +
        '<td class="tabular"><button type="button" class="rep-pivot-drill-btn" data-action="rep-pivot-drilldown" data-drill-type="fi-pipeline" data-drill-val="' + esc(p.weekKey) + '">' + p.count + ' job(s)</button></td>' +
      '</tr>';
    }).join('');

    var recentRowsHtml = rows.slice(0, 50).map(function (tx) {
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(tx.refNumber) + '</strong></td>' +
        '<td><span class="status-pill ' + fiStatusPillClass(tx.coreStatus) + '">' + esc(tx.coreStatus) + '</span></td>' +
        '<td style="max-width:210px;">' + esc(tx.disposition) + '</td>' +
        '<td>' + esc(tx.schedulingChannel || '—') + '</td>' +
        '<td>' + esc(tx.inspectionType || '—') + '</td>' +
        '<td class="tabular">' + esc(tx.targetDate || '—') + '</td>' +
        (clientSafe ? '' : '<td>' + esc(tx.agentName) + '</td>') +
        '<td class="tabular">' + formatDurationSec(tx.handlingSec) + (tx.isOutlier ? ' <span class="rep-outlier-pill" title="Outlier handling time">!</span>' : '') + '</td>' +
        '<td><button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + esc(tx.id) + '">Inspect</button></td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="rep-kpi-7">' +
        '<div class="rep-kpi-card accent-navy">' +
          '<div class="rep-kpi-title">TOTAL TOUCHED</div>' +
          '<div class="rep-kpi-num tabular" style="color:#312e81;">' + total + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted);">Final Inspection touches</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-emerald">' +
          '<div class="rep-kpi-title">SCHEDULED (CONV %)</div>' +
          '<div class="rep-kpi-num tabular" style="color:#059669;">' + scheduledCnt + '</div>' +
          '<div style="font-size:11px; color:#047857; font-weight:700;">' + convPct + '% Conversion Rate</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-amber">' +
          '<div class="rep-kpi-title">FOLLOW-UP</div>' +
          '<div class="rep-kpi-num tabular" style="color:#d97706;">' + followUpCnt + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted);">' + (total ? Math.round((followUpCnt / total) * 100) : 0) + '% of touched</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-rose">' +
          '<div class="rep-kpi-title">UNRESOLVED</div>' +
          '<div class="rep-kpi-num tabular" style="color:#dc2626;">' + unresolvedCnt + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted);">' + (total ? Math.round((unresolvedCnt / total) * 100) : 0) + '% of touched</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-cyan">' +
          '<div class="rep-kpi-title">FUTURE DATED</div>' +
          '<div class="rep-kpi-num tabular" style="color:#0284c7;">' + futureDatedCnt + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted);">Scheduled pipeline</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-purple">' +
          '<div class="rep-kpi-title">JOBS / HR</div>' +
          '<div class="rep-kpi-num tabular" style="color:#7c3aed;">' + itemsPerHr + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted);">Active-hour velocity</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-slate">' +
          '<div class="rep-kpi-title">AHT &amp; MEDIAN HT</div>' +
          '<div class="rep-kpi-num tabular" style="color:#0f172a; font-size:21px;">' + formatDurationSec(ahtStats.avgSec) + '</div>' +
          '<div style="font-size:11px; color:var(--text-muted);">Median: <strong>' + formatDurationSec(ahtStats.medianSec) + '</strong>' + (ahtStats.outlierCount ? (' &bull; ' + ahtStats.outlierCount + ' outlier(s)') : '') + '</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">&#9200; Open Follow-Up &amp; Unresolved Aging Buckets</h2><div style="font-size:11.5px; color:var(--text-muted);">Flags 24&ndash;48h voicemail/callback SLA warnings &amp; 48h+ breaches &mdash; click count to drill down</div></div></div>' +
          '<div class="rep-aging-grid">' +
            '<div class="rep-aging-card is-ok">' +
              '<div class="rep-aging-lbl">0&ndash;24 Hours (On Track)</div>' +
              '<button type="button" class="rep-pivot-drill-btn rep-aging-num tabular" data-action="rep-pivot-drilldown" data-drill-type="fi-aging" data-drill-val="0-24h">' + agingBuckets['0-24h'].total + '</button>' +
              '<div class="rep-aging-sub">Follow-Up: ' + agingBuckets['0-24h'].followUp + ' &bull; Unresolved: ' + agingBuckets['0-24h'].unresolved + '</div>' +
            '</div>' +
            '<div class="rep-aging-card is-warn">' +
              '<div class="rep-aging-lbl">24&ndash;48 Hours (SLA Watch)</div>' +
              '<button type="button" class="rep-pivot-drill-btn rep-aging-num tabular" data-action="rep-pivot-drilldown" data-drill-type="fi-aging" data-drill-val="24-48h">' + agingBuckets['24-48h'].total + '</button>' +
              '<div class="rep-aging-sub">Follow-Up: ' + agingBuckets['24-48h'].followUp + ' &bull; Unresolved: ' + agingBuckets['24-48h'].unresolved + '</div>' +
            '</div>' +
            '<div class="rep-aging-card is-breach">' +
              '<div class="rep-aging-lbl">48h+ (SLA Breach)</div>' +
              '<button type="button" class="rep-pivot-drill-btn rep-aging-num tabular" data-action="rep-pivot-drilldown" data-drill-type="fi-aging" data-drill-val="48h+">' + agingBuckets['48h+'].total + '</button>' +
              '<div class="rep-aging-sub">Follow-Up: ' + agingBuckets['48h+'].followUp + ' &bull; Unresolved: ' + agingBuckets['48h+'].unresolved + '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">&#128197; Future-Dated Inspection Pipeline</h2><div style="font-size:11.5px; color:var(--text-muted);">Future-dated jobs grouped by target week &amp; date &mdash; click count to inspect</div></div><span class="status-pill status-billable tabular">' + futureDatedCnt + ' Future Dated</span></div>' +
          '<div class="table-wrap" style="max-height:190px; overflow-y:auto;"><table>' +
            '<thead><tr><th>Target Week</th><th>Target Dates</th><th>Jobs</th></tr></thead>' +
            '<tbody>' + (pipelineRowsHtml || '<tr><td colspan="3" class="empty-state">No Future-Dated pipeline items in filter.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">' + esc(gMeta.label) + ' Final Inspection Volume &amp; Conversion</h2><div style="font-size:11.5px; color:var(--text-muted);">' + esc(gMeta.label) + ' rollup trend &amp; scheduling conversion</div></div><span class="status-pill status-billable tabular">Total: ' + total + '</span></div>' +
          '<div class="rep-bar-chart">' + barColsHtml + '</div>' +
          '<div class="table-wrap" style="margin-top:12px; max-height:210px; overflow-y:auto;"><table>' +
            '<thead><tr><th>' + esc(gMeta.noun) + '</th><th>Touched</th><th>Scheduled</th><th>Follow-Up</th><th>Unres.</th><th>Future</th><th>Jobs/Hr</th></tr></thead>' +
            '<tbody>' + (periodTableHtml || '<tr><td colspan="7" class="empty-state">No period data.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>' +
        '<div class="card">' +
          (clientSafe
            ? '<div class="card-header"><div><h2 class="card-title">Scheduling Channel Performance (Client-Safe View)</h2><div style="font-size:11.5px; color:var(--text-muted);">Team aggregates by channel (individual agent rankings hidden)</div></div><span class="status-pill status-in">Client-Safe</span></div>' +
              '<div class="table-wrap"><table><thead><tr><th>Scheduling Channel</th><th>Touched</th><th>Share %</th><th>Scheduled (Conv %)</th></tr></thead><tbody>' +
                (channelRowsHtml || '<tr><td colspan="4" class="empty-state">No channel records.</td></tr>') +
              '</tbody></table></div>'
            : '<div class="card-header"><div><h2 class="card-title">Final Inspection Specialist Performance</h2><div style="font-size:11.5px; color:var(--text-muted);">Touches, Scheduling Conversion, Follow-Up, Unresolved &amp; AHT / Median HT</div></div><span class="status-pill status-in tabular">' + Object.keys(agentMap).length + ' Agents</span></div>' +
              '<div class="table-wrap" style="max-height:220px; overflow-y:auto;"><table><thead><tr><th>Agent</th><th>Touched</th><th>Scheduled</th><th>Follow-Up</th><th>Unres.</th><th>Avg / Med HT</th></tr></thead><tbody>' +
                (agentRowsHtml || '<tr><td colspan="6" class="empty-state">No agent records.</td></tr>') +
              '</tbody></table></div>' +
              '<div style="margin-top:12px; border-top:1px solid var(--border); padding-top:10px;">' +
                '<div style="font-size:12px; font-weight:700; margin-bottom:6px;">Scheduling Channel Mix</div>' +
                '<div class="table-wrap"><table><thead><tr><th>Channel</th><th>Touched</th><th>Share %</th><th>Scheduled (Conv %)</th></tr></thead><tbody>' +
                  (channelRowsHtml || '<tr><td colspan="4" class="empty-state">No channel data.</td></tr>') +
                '</tbody></table></div>' +
              '</div>') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><div><h2 class="card-title">Final Inspection Execution Details</h2><div style="font-size:11.5px; color:var(--text-muted);">Normalized Core Status, Disposition, Scheduling Channel, Inspection Type &amp; Target Date</div></div><span class="status-pill status-billable tabular">' + total + ' Records</span></div>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Job #</th><th>Core Status</th><th>Disposition</th><th>Channel</th><th>Inspection Type</th><th>Target Date</th>' + (clientSafe ? '' : '<th>Agent</th>') + '<th>AHT (s)</th><th>Inspect</th></tr></thead>' +
          '<tbody>' + (recentRowsHtml || '<tr><td colspan="' + (clientSafe ? 8 : 9) + '" class="empty-state">No Final Inspection records match current filters.</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>';
  }

  function renderFinalInspectionPivotTab(rows) {
    var rw = getReportingWorkflowsHelper();
    var cfg = (rw && rw.getWorkflowConfig('ipermit-final-inspection')) || null;
    var coreStatuses = (cfg && cfg.statuses) || ['Scheduled', 'Follow-Up', 'Unresolved', 'Future Dated'];
    var channels = (cfg && cfg.dimensions && cfg.dimensions.schedulingChannel) || ['Portal Scheduling', 'Phone Scheduling', 'Email', 'Voicemail'];
    var sources = (cfg && cfg.dimensions && cfg.dimensions.jobSource) || ['iPermit Pro Queue', 'JotForm', 'Inbound Call', 'Voicemail / Text Line'];
    var clientSafe = Boolean(repUi.clientSafeMode);

    var sliced = getFilteredFiPivotRows(rows);

    var dispSet = {};
    sliced.forEach(function (r) { dispSet[r.disposition || r.coreStatus] = true; });
    var dispositions = Object.keys(dispSet).sort();

    function drillBtn(count, type, rowVal, colVal) {
      if (!count) return '<span style="color:var(--text-muted);">-</span>';
      return '<button type="button" class="rep-pivot-drill-btn tabular" data-action="rep-pivot-drilldown" data-drill-type="' + esc(type) + '" data-drill-row="' + esc(rowVal) + '" data-drill-col="' + esc(colVal) + '">' + count + '</button>';
    }

    // Matrix 1: Agent x Core Status (or Team Total in Client-Safe mode)
    var agGroups = {};
    if (clientSafe) {
      agGroups['Team Aggregate'] = sliced.slice();
    } else {
      sliced.forEach(function (r) {
        var ag = r.agentName || 'Agent';
        if (!agGroups[ag]) agGroups[ag] = [];
        agGroups[ag].push(r);
      });
    }
    var agNames = Object.keys(agGroups).sort();

    var m1RowsHtml = agNames.map(function (ag) {
      var list = agGroups[ag];
      var rowKey = clientSafe ? '__ALL__' : ag;
      var sc = list.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
      var conv = list.length ? Math.round((sc / list.length) * 100) + '%' : '0%';
      var st = computeAhtStats(list, repUi.excludeOutliers);
      return '<tr><td><strong>' + esc(ag) + '</strong></td>' +
        coreStatuses.map(function (cs) {
          var cnt = list.filter(function (r) { return r.coreStatus === cs; }).length;
          return '<td class="tabular">' + drillBtn(cnt, 'fi-agent-status', rowKey, cs) + '</td>';
        }).join('') +
        '<td class="tabular">' + drillBtn(list.length, 'fi-agent-status', rowKey, '__ALL__') + '</td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + conv + '</td>' +
        '<td class="tabular">' + formatDurationSec(st.avgSec) + ' / ' + formatDurationSec(st.medianSec) + '</td>' +
      '</tr>';
    }).join('');

    var grandStats = computeAhtStats(sliced, repUi.excludeOutliers);
    var grandSc = sliced.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
    var grandConv = sliced.length ? Math.round((grandSc / sliced.length) * 100) + '%' : '0%';

    // Matrix 2: Agent x Disposition (or Team Disposition Breakdown in Client-Safe mode)
    var m2Head = clientSafe
      ? '<thead><tr><th>Disposition</th><th>Core Status</th><th>Count</th><th>Share %</th><th>Avg AHT</th></tr></thead>'
      : '<thead><tr><th>Disposition</th>' + agNames.map(function (ag) { return '<th>' + esc(ag) + '</th>'; }).join('') + '<th>Grand Total</th></tr></thead>';
    var m2RowsHtml = dispositions.map(function (dp) {
      var dRows = sliced.filter(function (r) { return (r.disposition || r.coreStatus) === dp; });
      if (clientSafe) {
        var cSt = dRows[0] ? dRows[0].coreStatus : 'Follow-Up';
        var sh = sliced.length ? ((dRows.length / sliced.length) * 100).toFixed(1) + '%' : '0%';
        var dAht = computeAhtStats(dRows, repUi.excludeOutliers);
        return '<tr><td><strong>' + esc(dp) + '</strong></td>' +
          '<td><span class="status-pill ' + fiStatusPillClass(cSt) + '" style="font-size:10.5px;">' + esc(cSt) + '</span></td>' +
          '<td class="tabular">' + drillBtn(dRows.length, 'fi-agent-disp', '__ALL__', dp) + '</td>' +
          '<td class="tabular">' + sh + '</td>' +
          '<td class="tabular">' + formatDurationSec(dAht.avgSec) + '</td></tr>';
      }
      return '<tr><td><strong>' + esc(dp) + '</strong></td>' +
        agNames.map(function (ag) {
          var cnt = dRows.filter(function (r) { return (r.agentName || 'Agent') === ag; }).length;
          return '<td class="tabular">' + drillBtn(cnt, 'fi-agent-disp', ag, dp) + '</td>';
        }).join('') +
        '<td class="tabular">' + drillBtn(dRows.length, 'fi-agent-disp', '__ALL__', dp) + '</td></tr>';
    }).join('');

    // Matrix 3: Disposition x Scheduling Channel
    var m3RowsHtml = dispositions.map(function (dp) {
      var dRows = sliced.filter(function (r) { return (r.disposition || r.coreStatus) === dp; });
      return '<tr><td><strong>' + esc(dp) + '</strong></td>' +
        channels.map(function (ch) {
          var cnt = dRows.filter(function (r) { return r.schedulingChannel === ch; }).length;
          return '<td class="tabular">' + drillBtn(cnt, 'fi-disp-channel', dp, ch) + '</td>';
        }).join('') +
        '<td class="tabular">' + drillBtn(dRows.length, 'fi-disp-channel', dp, '__ALL__') + '</td></tr>';
    }).join('');

    return '' +
      '<div class="rep-slicer-bar">' +
        '<span style="font-size:12px; font-weight:700; color:var(--text-muted);">&#9663; Final Inspection Slicers:</span>' +
        '<select id="rep-fi-status" class="select" style="width:auto; padding:4px 8px; font-size:12px;"><option value="All">All Core Statuses</option>' +
          coreStatuses.map(function (s) { return '<option value="' + esc(s) + '"' + (repUi.fiStatusFilter === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
        '</select>' +
        '<select id="rep-fi-channel" class="select" style="width:auto; padding:4px 8px; font-size:12px;"><option value="All">All Scheduling Channels</option>' +
          channels.map(function (c) { return '<option value="' + esc(c) + '"' + (repUi.fiChannelFilter === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
        '</select>' +
        '<select id="rep-fi-source" class="select" style="width:auto; padding:4px 8px; font-size:12px;"><option value="All">All Job Sources</option>' +
          sources.map(function (s) { return '<option value="' + esc(s) + '"' + (repUi.fiSourceFilter === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
        '</select>' +
        '<span style="font-size:11.5px; color:var(--text-muted); margin-left:auto;">Click any count cell to open the job drill-down modal.</span>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px;">' +
        '<div class="card-header"><div><h2 class="card-title">' + (clientSafe ? 'Team Status Breakdown (Client-Safe)' : 'Agent &times; Core Status Matrix') + '</h2><div style="font-size:11.5px; color:var(--text-muted);">Scheduled, Follow-Up, Unresolved, Future Dated, Conversion %, and Avg / Median HT</div></div><span class="status-pill status-billable tabular">Total: ' + sliced.length + '</span></div>' +
        '<div class="table-wrap" style="overflow-x:auto;"><table>' +
          '<thead><tr><th>' + (clientSafe ? 'Scope' : 'Agent') + '</th>' + coreStatuses.map(function (cs) { return '<th>' + esc(cs) + '</th>'; }).join('') + '<th>Total</th><th>Conv %</th><th>Avg / Med HT</th></tr></thead>' +
          '<tbody>' + (m1RowsHtml || '<tr><td colspan="' + (coreStatuses.length + 4) + '" class="empty-state">No records match slicers.</td></tr>') +
            (sliced.length && !clientSafe
              ? '<tr style="background:var(--surface-subtle); font-weight:700;"><td>Grand Total</td>' +
                  coreStatuses.map(function (cs) {
                    var cnt = sliced.filter(function (r) { return r.coreStatus === cs; }).length;
                    return '<td class="tabular">' + drillBtn(cnt, 'fi-agent-status', '__ALL__', cs) + '</td>';
                  }).join('') +
                  '<td class="tabular">' + drillBtn(sliced.length, 'fi-agent-status', '__ALL__', '__ALL__') + '</td>' +
                  '<td class="tabular" style="color:#059669;">' + grandConv + '</td>' +
                  '<td class="tabular">' + formatDurationSec(grandStats.avgSec) + ' / ' + formatDurationSec(grandStats.medianSec) + '</td>' +
                '</tr>'
              : '') +
          '</tbody></table></div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">' + (clientSafe ? 'Disposition Mix (Client-Safe)' : 'Agent &times; Disposition Matrix') + '</h2><div style="font-size:11.5px; color:var(--text-muted);">Exact disposition volume &mdash; click any count to inspect jobs</div></div><span class="status-pill status-in tabular">' + dispositions.length + ' Dispositions</span></div>' +
          '<div class="table-wrap" style="max-height:360px; overflow:auto;"><table>' +
            m2Head +
            '<tbody>' + (m2RowsHtml || '<tr><td colspan="' + (clientSafe ? 5 : (agNames.length + 2)) + '" class="empty-state">No dispositions logged.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">Disposition &times; Scheduling Channel Matrix</h2><div style="font-size:11.5px; color:var(--text-muted);">Cross-tab across Portal, Phone, Email &amp; Voicemail channels</div></div><span class="status-pill status-billable tabular">' + channels.length + ' Channels</span></div>' +
          '<div class="table-wrap" style="max-height:360px; overflow:auto;"><table>' +
            '<thead><tr><th>Disposition</th>' + channels.map(function (ch) { return '<th>' + esc(ch) + '</th>'; }).join('') + '<th>Total</th></tr></thead>' +
            '<tbody>' + (m3RowsHtml || '<tr><td colspan="' + (channels.length + 2) + '" class="empty-state">No channel rows.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>' +
      '</div>';
  }

  function renderFinalInspectionLedgerTab(rows, state) {
    var tz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var clientSafe = Boolean(repUi.clientSafeMode);
    var q = String(repUi.logSearch || '').trim().toLowerCase();
    var stCounts = {};
    rows.forEach(function (r) {
      var st = r.coreStatus || 'Follow-Up';
      stCounts[st] = (stCounts[st] || 0) + 1;
    });
    var outlierCount = rows.filter(function (r) { return r.isOutlier; }).length;

    var filtered = rows.filter(function (r) {
      if (repUi.logStatus !== 'All' && r.coreStatus !== repUi.logStatus) return false;
      if (repUi.logQuickTag === '__OUTLIER__') {
        if (!r.isOutlier) return false;
      } else if (repUi.logQuickTag !== 'All' && r.coreStatus !== repUi.logQuickTag) {
        return false;
      }
      if (q) {
        var hay = (r.refNumber + ' ' + r.coreStatus + ' ' + r.disposition + ' ' + r.schedulingChannel + ' ' + r.inspectionType + ' ' + r.jobSource + ' ' + r.targetDate + ' ' + r.company + ' ' + (clientSafe ? '' : r.agentName) + ' ' + r.notes).toLowerCase();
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

    var quickTagsHtml = '<button type="button" class="rep-preset-btn' + (repUi.logQuickTag === 'All' ? ' active' : '') + '" data-action="rep-log-tag" data-tag="All">All (' + rows.length + ')</button>' +
      ['Scheduled', 'Follow-Up', 'Unresolved', 'Future Dated'].map(function (st) {
        var cnt = stCounts[st] || 0;
        return '<button type="button" class="rep-preset-btn' + (repUi.logQuickTag === st ? ' active' : '') + '" data-action="rep-log-tag" data-tag="' + esc(st) + '">' + esc(st) + ' (' + cnt + ')</button>';
      }).join('') +
      '<button type="button" class="rep-preset-btn' + (repUi.logQuickTag === '__OUTLIER__' ? ' active' : '') + '" data-action="rep-log-tag" data-tag="__OUTLIER__" style="' + (repUi.logQuickTag === '__OUTLIER__' ? '' : 'border-color:#f59e0b; color:#92400e;') + '">&#9888; Outliers (' + outlierCount + ')</button>';

    var canDelete = Boolean(getReportingScope(state).canViewAll);
    var selectedMap = repUi.selectedTxIds || {};
    var filteredIdSet = {};
    filtered.forEach(function (tx) { if (tx && tx.id) filteredIdSet[tx.id] = true; });
    var selectedCount = Object.keys(selectedMap).filter(function (id) { return selectedMap[id] && filteredIdSet[id]; }).length;
    var allPageSelected = canDelete && pageRows.length > 0 && pageRows.every(function (tx) { return Boolean(selectedMap[tx.id]); });

    var rowsHtml = pageRows.map(function (tx) {
      var isChecked = Boolean(selectedMap[tx.id]);
      return '<tr' + (tx.isOutlier ? ' style="background:rgba(245, 158, 11, 0.06);"' : '') + '>' +
        (canDelete ? '<td style="width:32px; text-align:center;"><input type="checkbox" class="rep-select-tx-cb" data-tx-id="' + esc(tx.id) + '"' + (isChecked ? ' checked' : '') + ' aria-label="Select record" /></td>' : '') +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + esc(tx.id) + '">Inspect</button>' +
          (canDelete ? ' <button type="button" class="rep-delete-btn" data-action="rep-delete-row" data-tx-id="' + esc(tx.id) + '" title="Delete this record">&#128465;</button>' : '') +
        '</td>' +
        '<td class="tabular" style="white-space:nowrap; font-size:11.5px;">' + esc(formatStamp(tx.completedAt, tz)) + '</td>' +
        '<td class="tabular"><strong>' + esc(tx.refNumber) + '</strong></td>' +
        '<td><span class="status-pill ' + fiStatusPillClass(tx.coreStatus) + '">' + esc(tx.coreStatus) + '</span></td>' +
        '<td>' + esc(tx.disposition) + '</td>' +
        '<td>' + esc(tx.schedulingChannel || '—') + '</td>' +
        '<td>' + esc(tx.inspectionType || '—') + '</td>' +
        '<td>' + esc(tx.jobSource || '—') + '</td>' +
        '<td class="tabular">' + esc(tx.targetDate || '—') + '</td>' +
        (clientSafe ? '' : '<td><strong>' + esc(tx.agentName) + '</strong></td>') +
        '<td class="tabular">' + formatDurationSec(tx.handlingSec) + (tx.isOutlier ? ' <span class="rep-outlier-pill" title="Flagged outlier (<10s or >3600s)">Outlier</span>' : '') + '</td>' +
        '<td style="max-width:200px; font-size:11.5px; color:var(--text-muted);">' + esc(tx.notes || '—') + '</td>' +
      '</tr>';
    }).join('');

    return '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
        '<div><h2 class="card-title">Final Inspection Responses Ledger &amp; QA Inspector</h2>' +
        '<div style="font-size:11.5px; color:var(--text-muted);">Job #, Core Status, Disposition, Scheduling Channel, Inspection Type, Job Source, Target Date &amp; Handle Time</div></div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          (canDelete && selectedCount > 0 ? '<button type="button" class="btn btn-danger btn-xs" data-action="rep-delete-selected">&#128465; Delete Selected (' + selectedCount + ')</button>' : '') +
          (canDelete ? '<button type="button" class="btn btn-danger-outline btn-xs" data-action="rep-open-delete-modal">&#128465; Delete Data</button>' : '') +
          '<select id="rep-log-status" class="select" style="width:auto; padding:5px 8px; font-size:12px;"><option value="All">All Core Statuses (' + rows.length + ')</option>' +
            ['Scheduled', 'Follow-Up', 'Unresolved', 'Future Dated'].map(function (st) { return '<option value="' + esc(st) + '"' + (repUi.logStatus === st ? ' selected' : '') + '>' + esc(st) + ' (' + (stCounts[st] || 0) + ')</option>'; }).join('') +
          '</select>' +
          '<input id="rep-log-search" class="input" type="search" value="' + esc(repUi.logSearch) + '" placeholder="Search Job #, Disposition, Channel..." style="width:230px; padding:5px 9px; font-size:12px;" />' +
        '</div>' +
      '</div>' +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">' +
        '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;"><span style="font-size:11.5px; color:var(--text-muted); font-weight:600;">Quick Filter:</span>' + quickTagsHtml + '</div>' +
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
        '<thead><tr>' + (canDelete ? '<th style="width:32px; text-align:center;"><input type="checkbox" id="rep-select-all-tx"' + (allPageSelected ? ' checked' : '') + ' title="Select all visible rows on this page" /></th>' : '') + '<th>QA</th><th>Completed</th><th>Job #</th><th>Core Status</th><th>Disposition</th><th>Channel</th><th>Inspection Type</th><th>Job Source</th><th>Target Date</th>' + (clientSafe ? '' : '<th>Agent</th>') + '<th>AHT (s)</th><th>Notes</th></tr></thead>' +
        '<tbody>' + (rowsHtml || '<tr><td colspan="' + ((clientSafe ? 11 : 12) + (canDelete ? 1 : 0)) + '" class="empty-state">No Final Inspection records match filter.</td></tr>') + '</tbody>' +
      '</table></div>' +
    '</div>';
  }

  function renderSummaryAllOverviewTab(rows, state) {
    var repTz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var clientSafe = Boolean(repUi.clientSafeMode);
    var gran = repUi.granularity || 'daily';
    var gMeta = getGranularityMeta(gran);
    var total = rows.length;
    var completedCnt = rows.filter(isTxCompletedOrScheduled).length;
    var pctComp = total ? ((completedCnt / total) * 100).toFixed(1) : '0.0';
    var ahtStats = computeAhtStats(rows, repUi.excludeOutliers);
    var itemsPerHr = computeAvgInvoicesPerHour(rows, repTz);

    var wfMap = {};
    var agWfMap = {};
    var agentSet = {};
    var periodRowsMap = {};
    var hourPeakMap = {};

    rows.forEach(function (tx) {
      var wfId = tx.workflowId || 'unknown';
      var wfName = tx.workflowName || wfId;
      var ag = tx.agentName || 'Agent';
      agentSet[ag] = true;

      if (!wfMap[wfId]) wfMap[wfId] = { workflowId: wfId, workflowName: wfName, rows: [] };
      wfMap[wfId].rows.push(tx);

      var k = ag + '||' + wfId;
      if (!agWfMap[k]) agWfMap[k] = { agentName: ag, workflowId: wfId, workflowName: wfName, rows: [] };
      agWfMap[k].rows.push(tx);

      var dk = repUi.dateBasis === 'trackerDate' ? tx.isoTrackerDate : tx.isoCompletedDate;
      var pk = getPeriodKey(dk, gran);
      if (pk) {
        if (!periodRowsMap[pk]) periodRowsMap[pk] = [];
        periodRowsMap[pk].push(tx);
      }
      var hk = dk + ' ' + formatHourLabel(tx.hourOfDay);
      hourPeakMap[hk] = (hourPeakMap[hk] || 0) + 1;
    });

    var periodKeys = Object.keys(periodRowsMap).sort();
    var peakPeriodKey = '';
    var peakPeriodVal = 0;
    periodKeys.forEach(function (k) {
      if (periodRowsMap[k].length > peakPeriodVal) { peakPeriodVal = periodRowsMap[k].length; peakPeriodKey = k; }
    });
    var peakHrVal = 0;
    Object.keys(hourPeakMap).forEach(function (k) {
      if (hourPeakMap[k] > peakHrVal) peakHrVal = hourPeakMap[k];
    });
    var maxBar = Math.max(1, peakPeriodVal);

    var barColsHtml = periodKeys.slice(-gMeta.maxBars).map(function (pk) {
      var val = periodRowsMap[pk].length;
      var hPct = Math.max(6, Math.round((val / maxBar) * 100));
      return '<div class="rep-bar-col">' +
        '<div class="rep-bar-val tabular">' + val + '</div>' +
        '<div class="rep-bar-fill" style="height:' + hPct + '%;"></div>' +
        '<div class="rep-bar-lbl tabular">' + esc(formatPeriodLabel(pk, gran)) + '</div>' +
      '</div>';
    }).join('') || '<div class="empty-state">No production volume across selected range.</div>';

    var periodTableHtml = periodKeys.slice().reverse().slice(0, 18).map(function (pk) {
      var list = periodRowsMap[pk];
      var doneC = list.filter(isTxCompletedOrScheduled).length;
      var rate = list.length ? Math.round((doneC / list.length) * 100) + '%' : '0%';
      var pIph = computeAvgInvoicesPerHour(list, repTz);
      var pSt = computeAhtStats(list, repUi.excludeOutliers);
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(gran === 'weekly' ? ('Wk of ' + pk) : pk) + '</strong></td>' +
        '<td class="tabular"><strong>' + list.length + '</strong></td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + doneC + ' (' + rate + ')</td>' +
        '<td class="tabular"><strong style="color:#d97706;">' + pIph + ' / hr</strong></td>' +
        '<td class="tabular">' + formatDurationSec(pSt.avgSec) + ' / ' + formatDurationSec(pSt.medianSec) + '</td>' +
      '</tr>';
    }).join('');

    var wfSummaryRows = Object.keys(wfMap).map(function (k) { return wfMap[k]; }).sort(function (a, b) {
      return b.rows.length - a.rows.length || a.workflowName.localeCompare(b.workflowName);
    });

    var wfTableHtml = wfSummaryRows.map(function (wf) {
      var doneC = wf.rows.filter(isTxCompletedOrScheduled).length;
      var rate = wf.rows.length ? ((doneC / wf.rows.length) * 100).toFixed(1) + '%' : '0.0%';
      var st = computeAhtStats(wf.rows, repUi.excludeOutliers);
      var iph = computeAvgInvoicesPerHour(wf.rows, repTz);
      return '<tr>' +
        '<td><button type="button" class="btn-ghost" data-action="rep-wf-pill" data-wf-id="' + esc(wf.workflowId) + '" style="padding:0; font-weight:700; color:var(--primary, #2563eb); text-decoration:underline;">' + esc(wf.workflowName) + '</button></td>' +
        '<td class="tabular"><strong>' + wf.rows.length + '</strong></td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + doneC + ' (' + rate + ')</td>' +
        '<td class="tabular">' + formatDurationSec(st.avgSec) + '</td>' +
        '<td class="tabular">' + formatDurationSec(st.medianSec) + '</td>' +
        '<td class="tabular"><strong style="color:#d97706;">' + iph + ' / hr</strong></td>' +
      '</tr>';
    }).join('');

    var agWfRows = Object.keys(agWfMap).map(function (k) { return agWfMap[k]; }).sort(function (a, b) {
      return a.agentName.localeCompare(b.agentName) || b.rows.length - a.rows.length;
    });
    var agWfMatrixHtml = agWfRows.map(function (rec) {
      var doneC = rec.rows.filter(isTxCompletedOrScheduled).length;
      var rate = rec.rows.length ? ((doneC / rec.rows.length) * 100).toFixed(1) + '%' : '0.0%';
      var st = computeAhtStats(rec.rows, repUi.excludeOutliers);
      var iph = computeAvgInvoicesPerHour(rec.rows, repTz);
      return '<tr>' +
        '<td><strong>' + esc(rec.agentName) + '</strong></td>' +
        '<td><button type="button" class="btn-ghost" data-action="rep-wf-pill" data-wf-id="' + esc(rec.workflowId) + '" style="padding:0; font-weight:600; color:var(--primary, #2563eb); text-decoration:underline;">' + esc(rec.workflowName) + '</button></td>' +
        '<td class="tabular"><strong>' + rec.rows.length + '</strong></td>' +
        '<td class="tabular" style="color:#059669; font-weight:700;">' + doneC + ' <span style="font-size:11px; color:var(--text-muted);">(' + rate + ')</span></td>' +
        '<td class="tabular">' + formatDurationSec(st.avgSec) + '</td>' +
        '<td class="tabular">' + formatDurationSec(st.medianSec) + '</td>' +
        '<td class="tabular"><strong style="color:#d97706;">' + iph + ' / hr</strong></td>' +
      '</tr>';
    }).join('');

    var recentHtml = rows.slice(0, 50).map(function (tx) {
      var ok = isTxCompletedOrScheduled(tx);
      var stCls = ok ? 'status-in' : (tx.coreStatus === 'Unresolved' || tx.status === 'On Hold' ? 'status-late' : 'status-break');
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(tx.refNumber) + '</strong></td>' +
        '<td>' + esc(tx.workflowName) + '</td>' +
        (clientSafe ? '' : '<td>' + esc(tx.agentName) + '</td>') +
        '<td><span class="status-pill ' + stCls + '">' + esc(tx.coreStatus || tx.status) + '</span></td>' +
        '<td style="max-width:210px;">' + esc(tx.disposition || tx.status) + '</td>' +
        '<td class="tabular">' + formatDurationSec(tx.handlingSec) + (tx.isOutlier ? ' <span class="rep-outlier-pill">!</span>' : '') + '</td>' +
        '<td><button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + esc(tx.id) + '">Inspect</button></td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="rep-kpi-5">' +
        '<div class="rep-kpi-card accent-navy">' +
          '<div class="rep-kpi-title">TOTAL PRODUCTION OUTPUTS</div>' +
          '<div class="rep-kpi-num tabular" style="color:#312e81;">' + total + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Across ' + wfSummaryRows.length + ' active workflow(s)</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-emerald">' +
          '<div class="rep-kpi-title">COMPLETED / SCHEDULED</div>' +
          '<div class="rep-kpi-num tabular" style="color:#059669;">' + completedCnt + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">' + pctComp + '% Completed / Scheduled rate</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-cyan">' +
          '<div class="rep-kpi-title">ACTIVE SPECIALISTS</div>' +
          '<div class="rep-kpi-num tabular" style="color:#0284c7;">' + Object.keys(agentSet).length + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">' + (clientSafe ? 'Client-Safe Team Aggregates' : 'Across all selected workflows') + '</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-amber">' +
          '<div class="rep-kpi-title">AVG ITEMS PROCESSED / HR</div>' +
          '<div class="rep-kpi-num tabular" style="color:#d97706;">' + itemsPerHr + ' <span style="font-size:13px; font-weight:700;">/ hr</span></div>' +
          '<div style="font-size:11px; color:var(--text-muted);">AHT: ' + formatDurationSec(ahtStats.avgSec) + ' &bull; Med: ' + formatDurationSec(ahtStats.medianSec) + '</div>' +
        '</div>' +
        '<div class="rep-kpi-card accent-purple">' +
          '<div class="rep-kpi-title">PEAK ' + gMeta.label.toUpperCase() + ' / HOURLY</div>' +
          '<div class="rep-kpi-num tabular" style="color:#7c3aed;">' + peakPeriodVal + ' <span style="font-size:13px; font-weight:600; color:var(--text-muted);">/ ' + gMeta.noun.toLowerCase() + '</span></div>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Peak: ' + esc(formatPeriodLabel(peakPeriodKey, gran)) + ' &bull; Peak hr: ' + peakHrVal + '/hr</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px;">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title">' + (clientSafe ? 'Per-Workflow Team Summary Matrix (Client-Safe)' : 'Per-Agent &times; Per-Workflow Summary Matrix') + '</h2>' +
            '<div style="font-size:11.5px; color:var(--text-muted);">Volume, Completed/Scheduled %, Avg AHT, Median HT, and Avg Items/Hr across all workflows (click a workflow to drill in)</div>' +
          '</div>' +
          '<span class="status-pill status-billable tabular">' + (clientSafe ? (wfSummaryRows.length + ' Workflows') : (agWfRows.length + ' Agent-Workflow Rows')) + '</span>' +
        '</div>' +
        '<div class="table-wrap" style="max-height:360px; overflow:auto;"><table>' +
          (clientSafe
            ? '<thead><tr><th>Workflow</th><th>Volume</th><th>Completed / Scheduled %</th><th>Avg AHT</th><th>Median HT</th><th>Avg Items / Hr</th></tr></thead>' +
              '<tbody>' + (wfTableHtml || '<tr><td colspan="6" class="empty-state">No workflow activity in range.</td></tr>') + '</tbody>'
            : '<thead><tr><th>Agent</th><th>Workflow</th><th>Volume</th><th>Completed / Scheduled %</th><th>Avg AHT</th><th>Median HT</th><th>Avg Items / Hr</th></tr></thead>' +
              '<tbody>' + (agWfMatrixHtml || '<tr><td colspan="7" class="empty-state">No cross-workflow activity in range.</td></tr>') + '</tbody>') +
        '</table></div>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">' + esc(gMeta.label) + ' Cross-Workflow Volume Trend</h2><div style="font-size:11.5px; color:var(--text-muted);">' + esc(gMeta.label) + ' output volume &amp; Avg Items / Hr</div></div><span class="status-pill status-billable tabular">Total: ' + total + '</span></div>' +
          '<div class="rep-bar-chart">' + barColsHtml + '</div>' +
          '<div class="table-wrap" style="margin-top:12px; max-height:210px; overflow-y:auto;"><table>' +
            '<thead><tr><th>' + esc(gMeta.noun) + '</th><th>Volume</th><th>Done / Sched</th><th>Items / Hr</th><th>Avg / Med HT</th></tr></thead>' +
            '<tbody>' + (periodTableHtml || '<tr><td colspan="5" class="empty-state">No period rows.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header"><div><h2 class="card-title">Workflow Rollup Breakdown</h2><div style="font-size:11.5px; color:var(--text-muted);">Team totals per workflow &mdash; click a workflow to open its dedicated view</div></div><span class="status-pill status-in tabular">' + wfSummaryRows.length + ' Workflows</span></div>' +
          '<div class="table-wrap" style="max-height:360px; overflow-y:auto;"><table>' +
            '<thead><tr><th>Workflow</th><th>Volume</th><th>Done / Sched</th><th>Avg AHT</th><th>Median HT</th><th>Items / Hr</th></tr></thead>' +
            '<tbody>' + (wfTableHtml || '<tr><td colspan="6" class="empty-state">No workflow records.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><div><h2 class="card-title">Recent Cross-Workflow Executions</h2><div style="font-size:11.5px; color:var(--text-muted);">Unified activity across Invoicing, Final Inspection, Permit Application &amp; Mailing</div></div><span class="status-pill status-billable tabular">' + total + ' Total Records</span></div>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Job / Ref #</th><th>Workflow</th>' + (clientSafe ? '' : '<th>Agent</th>') + '<th>Status</th><th>Disposition</th><th>AHT (s)</th><th>Inspect</th></tr></thead>' +
          '<tbody>' + (recentHtml || '<tr><td colspan="' + (clientSafe ? 6 : 7) + '" class="empty-state">No records match the current filters.</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>';
  }

  function getPivotDrilldownRows(state, spec) {
    var s = spec || {};
    var rows = getFilteredTransactions(state);
    var type = String(s.type || '');
    var rowVal = String(s.row || '');
    var colVal = String(s.col || '');
    var val = String(s.val || '');
    var nowMs = Solari.Time.now();

    if (type === 'fi-aging') {
      var aged = rows.filter(function (tx) {
        if (tx.followUpResolved) return false;
        if (tx.coreStatus !== 'Follow-Up' && tx.coreStatus !== 'Unresolved') return false;
        return getFiAgingBucket(tx, nowMs) === val;
      });
      return {
        title: 'Aging Drill-Down · ' + val,
        subtitle: 'Open Follow-Up & Unresolved Final Inspection items in the ' + val + ' SLA bucket',
        rows: aged
      };
    }
    if (type === 'fi-pipeline') {
      var pipe = rows.filter(function (tx) {
        return tx.coreStatus === 'Future Dated' && getFiPipelineWeekKey(tx) === val;
      });
      return {
        title: 'Future-Dated Pipeline · ' + (val === 'Unscheduled' ? 'No Target Date' : ('Week of ' + val)),
        subtitle: 'Future-Dated Final Inspection jobs targeting this week',
        rows: pipe
      };
    }
    var sliced = getFilteredFiPivotRows(rows);
    if (type === 'fi-agent-status') {
      var m1 = sliced.filter(function (tx) {
        if (rowVal && rowVal !== '__ALL__' && (tx.agentName || 'Agent') !== rowVal) return false;
        if (colVal && colVal !== '__ALL__' && tx.coreStatus !== colVal) return false;
        return true;
      });
      return {
        title: (rowVal === '__ALL__' ? 'All Agents' : rowVal) + ' · ' + (colVal === '__ALL__' ? 'All Statuses' : colVal),
        subtitle: 'Final Inspection Agent × Core Status drill-down',
        rows: m1
      };
    }
    if (type === 'fi-agent-disp') {
      var m2 = sliced.filter(function (tx) {
        if (rowVal && rowVal !== '__ALL__' && (tx.agentName || 'Agent') !== rowVal) return false;
        if (colVal && colVal !== '__ALL__' && (tx.disposition || tx.coreStatus) !== colVal) return false;
        return true;
      });
      return {
        title: (rowVal === '__ALL__' ? 'All Agents' : rowVal) + ' · ' + colVal,
        subtitle: 'Final Inspection Disposition drill-down',
        rows: m2
      };
    }
    if (type === 'fi-disp-channel') {
      var m3 = sliced.filter(function (tx) {
        if (rowVal && rowVal !== '__ALL__' && (tx.disposition || tx.coreStatus) !== rowVal) return false;
        if (colVal && colVal !== '__ALL__' && tx.schedulingChannel !== colVal) return false;
        return true;
      });
      return {
        title: rowVal + ' · ' + (colVal === '__ALL__' ? 'All Channels' : colVal),
        subtitle: 'Final Inspection Disposition × Scheduling Channel drill-down',
        rows: m3
      };
    }
    return { title: 'Drill-Down Records', subtitle: '', rows: rows };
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

    var clientSafe = Boolean(repUi.clientSafeMode);
    var agentAgg = {};
    sliced.forEach(function (r) {
      var ag = clientSafe ? 'Team Total' : (r.agentName || 'Agent');
      if (!agentAgg[ag]) agentAgg[ag] = { name: ag, byStatus: {}, total: 0, rows: [] };
      var st = r.status || 'Pending';
      agentAgg[ag].byStatus[st] = (agentAgg[ag].byStatus[st] || 0) + 1;
      agentAgg[ag].total++;
      agentAgg[ag].rows.push(r);
    });
    var agentNames = Object.keys(agentAgg).sort();

    var outcomeRowsHtml = agentNames.map(function (ag) {
      var obj = agentAgg[ag];
      var avgSec = repUi.excludeOutliers ? computeAhtStats(obj.rows, true).avgSec : computeAhtAvg(obj.rows);
      var avgA = avgSec ? avgSec + 's' : '—';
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
      var agRows = clientSafe ? sliced : sliced.filter(function (r) { return (r.agentName || 'Agent') === ag; });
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
      var ag = clientSafe ? 'Team Total' : (r.agentName || 'Agent');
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
    var clientSafe = Boolean(repUi.clientSafeMode);
    var activeHoursMap = {};
    var agentSet = {};
    var matrix = {};
    var hourRowsMap = {};
    rows.forEach(function (r) {
      var hr = Number(r.hourOfDay) || 0;
      var ag = clientSafe ? 'Team Total' : (r.agentName || 'Agent');
      activeHoursMap[hr] = true;
      agentSet[ag] = true;
      if (!matrix[ag]) matrix[ag] = {};
      if (!matrix[ag][hr]) matrix[ag][hr] = [];
      matrix[ag][hr].push(r);
      if (!hourRowsMap[hr]) hourRowsMap[hr] = [];
      hourRowsMap[hr].push(r);
    });

    var hours = [];
    for (var h = 0; h < 24; h++) {
      if (!repUi.hideInactiveHours || activeHoursMap[h]) hours.push(h);
    }
    var agents = Object.keys(agentSet).sort();

    var rowsHtml = agents.map(function (ag) {
      var gt = 0;
      var actHr = 0;
      var agAllRows = [];
      var cells = hours.map(function (hr) {
        var bucket = (matrix[ag] && matrix[ag][hr]) || [];
        var val = bucket.length;
        gt += val;
        if (val > 0) {
          actHr++;
          agAllRows = agAllRows.concat(bucket);
          var cellStats = computeAhtStats(bucket, repUi.excludeOutliers);
          return '<td class="tabular"><strong>' + val + '</strong>' +
            (cellStats.avgSec ? '<div style="font-size:10px; color:var(--text-muted);">' + cellStats.avgSec + 's</div>' : '') +
          '</td>';
        }
        return '<td class="tabular">-</td>';
      }).join('');
      var avgHr = actHr ? (gt / actHr).toFixed(2) : '0.00';
      var agStats = computeAhtStats(agAllRows, repUi.excludeOutliers);
      return '<tr><td><strong>' + esc(ag) + '</strong></td>' + cells +
        '<td class="tabular"><strong>' + gt + '</strong></td>' +
        '<td class="tabular" style="color:#0284c7; font-weight:700;">' + avgHr +
          (agStats.avgSec ? '<div style="font-size:10px; color:var(--text-muted); font-weight:500;">AHT: ' + agStats.avgSec + 's</div>' : '') +
        '</td></tr>';
    }).join('');

    var totByHr = hours.map(function (hr) {
      var hrList = hourRowsMap[hr] || [];
      var hrStats = computeAhtStats(hrList, repUi.excludeOutliers);
      return '<td class="tabular"><strong>' + hrList.length + '</strong>' +
        (hrStats.avgSec ? '<div style="font-size:10px; color:var(--text-muted);">' + hrStats.avgSec + 's</div>' : '') +
      '</td>';
    }).join('');
    var avgGrand = hours.length ? (rows.length / hours.length).toFixed(2) : '0.00';
    var grandStats = computeAhtStats(rows, repUi.excludeOutliers);

    return '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
        '<div><h2 class="card-title">Hourly Velocity Matrix (' + (clientSafe ? 'Team Total' : 'Agent') + ' &times; Hour of Day &mdash; ' + esc(state.selectedTimezone || DEFAULT_REPORT_TZ) + ')</h2>' +
        '<div style="font-size:11.5px; color:var(--text-muted);">Completed items &amp; Avg AHT per active hour + Grand Total + Average per Active Hour</div></div>' +
        '<label class="checkbox-pill" style="font-size:12px;"><input id="rep-hide-inactive-hrs" type="checkbox"' + (repUi.hideInactiveHours ? ' checked' : '') + ' /><span>Hide inactive hours (0 completions)</span></label>' +
      '</div>' +
      '<div class="table-wrap" style="overflow-x:auto;"><table>' +
        '<thead><tr><th>' + (clientSafe ? 'Scope' : 'Agent Name') + '</th>' + hours.map(function (hr) { return '<th>' + esc(formatHourLabel(hr)) + '</th>'; }).join('') + '<th>Grand Total</th><th>Avg / Active Hr</th></tr></thead>' +
        '<tbody>' + (rowsHtml || '<tr><td colspan="' + (hours.length + 3) + '" class="empty-state">No hourly completions in current filter.</td></tr>') +
          (agents.length && !clientSafe
            ? '<tr style="background:var(--surface-subtle);"><td><strong>Grand Total</strong></td>' + totByHr +
                '<td class="tabular"><strong>' + rows.length + '</strong></td>' +
                '<td class="tabular" style="color:#0284c7;"><strong>' + avgGrand + '</strong>' +
                  (grandStats.avgSec ? '<div style="font-size:10px; color:var(--text-muted);">AHT: ' + grandStats.avgSec + 's</div>' : '') +
                '</td></tr>'
            : '') +
        '</tbody>' +
      '</table></div>' +
    '</div>';
  }

  function renderLedgerTab(rows, state) {
    var tz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var clientSafe = Boolean(repUi.clientSafeMode);
    var q = String(repUi.logSearch || '').trim().toLowerCase();
    var stCounts = {};
    rows.forEach(function (r) {
      var st = r.status || 'Pending';
      stCounts[st] = (stCounts[st] || 0) + 1;
    });
    var outlierCount = rows.filter(function (r) { return r.isOutlier; }).length;

    var filtered = rows.filter(function (r) {
      if (repUi.logStatus !== 'All' && r.status !== repUi.logStatus) return false;
      if (repUi.logQuickTag === '__REVIEW__') {
        if (!r.needsReview) return false;
      } else if (repUi.logQuickTag === '__OUTLIER__') {
        if (!r.isOutlier) return false;
      } else if (repUi.logQuickTag !== 'All' && r.status !== repUi.logQuickTag) {
        return false;
      }
      if (q) {
        var hay = (r.refNumber + ' ' + r.secondaryRef + ' ' + r.company + ' ' + (clientSafe ? '' : (r.agentName + ' ' + r.agentEmail)) + ' ' + r.workflowName + ' ' + r.notes + ' ' + (r.reviewNote || '')).toLowerCase();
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
      (outlierCount ? '<button type="button" class="rep-preset-btn' + (repUi.logQuickTag === '__OUTLIER__' ? ' active' : '') + '" data-action="rep-log-tag" data-tag="__OUTLIER__" style="' + (repUi.logQuickTag === '__OUTLIER__' ? '' : 'border-color:#f59e0b; color:#92400e;') + '">&#9888; Outliers (' + outlierCount + ')</button>' : '') +
      Object.keys(stCounts).sort(function (a, b) { return stCounts[b] - stCounts[a]; }).map(function (tag) {
        var cnt = stCounts[tag];
        var act = repUi.logQuickTag === tag;
        return '<button type="button" class="rep-preset-btn' + (act ? ' active' : '') + '" data-action="rep-log-tag" data-tag="' + esc(tag) + '">' + esc(tag) + ' (' + cnt + ')</button>';
      }).join('');

    var canDelete = Boolean(getReportingScope(state).canViewAll);
    var selectedMap = repUi.selectedTxIds || {};
    var filteredIdSet = {};
    filtered.forEach(function (tx) { if (tx && tx.id) filteredIdSet[tx.id] = true; });
    var selectedCount = Object.keys(selectedMap).filter(function (id) { return selectedMap[id] && filteredIdSet[id]; }).length;
    var allPageSelected = canDelete && pageRows.length > 0 && pageRows.every(function (tx) { return Boolean(selectedMap[tx.id]); });

    var rowsHtml = pageRows.map(function (tx) {
      var stCls = isTxCompletedOrScheduled(tx) ? 'status-in' : (tx.status.indexOf('Fees') !== -1 || tx.status === 'On Hold' || tx.coreStatus === 'Unresolved' ? 'status-late' : 'status-break');
      var isChecked = Boolean(selectedMap[tx.id]);
      return '<tr' + (tx.needsReview || tx.isOutlier ? ' style="background:rgba(245, 158, 11, 0.06);"' : '') + '>' +
        (canDelete ? '<td style="width:32px; text-align:center;"><input type="checkbox" class="rep-select-tx-cb" data-tx-id="' + esc(tx.id) + '"' + (isChecked ? ' checked' : '') + ' aria-label="Select record" /></td>' : '') +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + esc(tx.id) + '">Inspect</button>' +
          (canDelete ? ' <button type="button" class="rep-delete-btn" data-action="rep-delete-row" data-tx-id="' + esc(tx.id) + '" title="Delete this record">&#128465;</button>' : '') +
        '</td>' +
        '<td class="tabular" style="font-size:11px; color:var(--text-muted); max-width:110px; overflow:hidden; text-overflow:ellipsis;">' + esc(tx.instanceId) + '</td>' +
        '<td class="tabular" style="white-space:nowrap; font-size:11.5px;">' + esc(formatStamp(tx.startedAt, tz)) + '</td>' +
        '<td class="tabular" style="white-space:nowrap; font-size:11.5px;">' + esc(formatStamp(tx.completedAt, tz)) + '</td>' +
        '<td class="tabular">' + formatDurationSec(tx.handlingSec) + (tx.isOutlier ? ' <span class="rep-outlier-pill">!</span>' : '') + '</td>' +
        (clientSafe ? '' : '<td><strong>' + esc(tx.agentName) + '</strong></td><td style="font-size:11.5px; color:var(--text-muted);">' + esc(tx.agentEmail || '—') + '</td>') +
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
          (canDelete && selectedCount > 0 ? '<button type="button" class="btn btn-danger btn-xs" data-action="rep-delete-selected">&#128465; Delete Selected (' + selectedCount + ')</button>' : '') +
          (canDelete ? '<button type="button" class="btn btn-danger-outline btn-xs" data-action="rep-open-delete-modal">&#128465; Delete Data</button>' : '') +
          '<select id="rep-log-status" class="select" style="width:auto; padding:5px 8px; font-size:12px;"><option value="All">All Statuses (' + rows.length + ')</option>' +
            Object.keys(stCounts).sort().map(function (st) { return '<option value="' + esc(st) + '"' + (repUi.logStatus === st ? ' selected' : '') + '>' + esc(st) + ' (' + stCounts[st] + ')</option>'; }).join('') +
          '</select>' +
          '<input id="rep-log-search" class="input" type="search" value="' + esc(repUi.logSearch) + '" placeholder="Search Job ID, QB #, Company..." style="width:220px; padding:5px 9px; font-size:12px;" />' +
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
        '<thead><tr>' + (canDelete ? '<th style="width:32px; text-align:center;"><input type="checkbox" id="rep-select-all-tx"' + (allPageSelected ? ' checked' : '') + ' title="Select all visible rows on this page" /></th>' : '') + '<th>QA Review</th><th>Id</th><th>Start Time</th><th>Completion Time</th><th>AHT (s)</th>' + (clientSafe ? '' : '<th>Agent Name</th><th>Agent Email</th>') + '<th>Workflow</th><th>Tracker Date</th><th>Job ID / Ref #</th><th>Status / Review</th><th>QB Invoice #</th><th>Company / Account</th></tr></thead>' +
        '<tbody>' + (rowsHtml || '<tr><td colspan="' + ((clientSafe ? 11 : 13) + (canDelete ? 1 : 0)) + '" class="empty-state">No records match filter.</td></tr>') + '</tbody>' +
      '</table></div>' +
    '</div>';
  }

  function renderReporting(state) {
    var clients = getClientList();
    var workflows = getAllWorkflows(repUi.selectedClient);
    var scope = getReportingScope(state);
    if (scope.isAgentOnly && scope.lockedAgentName) {
      repUi.agent = scope.lockedAgentName;
    }
    var rows = getFilteredTransactions(state);
    var allTx = getUnifiedTransactions(state).filter(function (tx) { return txMatchesEmployeeScope(tx, scope); });
    var agents = {};
    var wfCounts = { All: 0 };
    allTx.forEach(function (t) {
      if (t.agentName) agents[t.agentName] = true;
      if (repUi.selectedClient === 'All' || t.clientName === repUi.selectedClient) {
        wfCounts.All++;
        wfCounts[t.workflowId] = (wfCounts[t.workflowId] || 0) + 1;
      }
    });

    var isInvoiceWorkflow = String(repUi.selectedWfId || '').toLowerCase() === 'ipermit-invoice';
    var isFinalInspectionWorkflow = String(repUi.selectedWfId || '').toLowerCase() === 'ipermit-final-inspection';
    var isAllWorkflows = String(repUi.selectedWfId || 'All') === 'All';

    if (isFinalInspectionWorkflow && repUi.subTab === 'businesses') {
      repUi.subTab = 'overview';
    }

    var wfSelectorTabs = [
      { id: 'All', label: 'Summary (All Workflows)', icon: '&#128202;' },
      { id: 'ipermit-invoice', label: 'Invoice', icon: '&#129534;' },
      { id: 'ipermit-final-inspection', label: 'Final Inspection', icon: '&#128203;' }
    ];
    workflows.forEach(function (w) {
      if (!wfSelectorTabs.some(function (t) { return t.id === w.id; })) {
        wfSelectorTabs.push({ id: w.id, label: w.name, icon: '&#128196;' });
      }
    });
    var wfBarHtml = '<div class="rep-wf-bar" role="tablist" aria-label="Reporting Workflow Selector">' +
      wfSelectorTabs.map(function (t) {
        var act = repUi.selectedWfId === t.id;
        var cnt = wfCounts[t.id] || 0;
        return '<button type="button" class="rep-wf-pill' + (act ? ' active' : '') + '" data-action="rep-wf-pill" data-wf-id="' + esc(t.id) + '">' +
          '<span>' + t.icon + ' ' + esc(t.label) + '</span>' +
          '<span class="rep-wf-count tabular">' + cnt + '</span>' +
        '</button>';
      }).join('') +
    '</div>';

    var presetBtns = [
      'today:Today', 'yesterday:Yesterday', 'this-week:This Week', 'last-week:Last Week',
      'last-7d:Last 7 Days', 'last-14d:Last 14 Days', 'this-month:This Month', 'last-month:Last Month',
      'this-year:This Year', 'last-year:Last Year',
      'all:All Time', 'custom:Custom'
    ].map(function (pair) {
      var p = pair.split(':');
      return '<button type="button" class="rep-preset-btn' + (repUi.preset === p[0] ? ' active' : '') + '" data-action="rep-preset" data-preset="' + p[0] + '">' + p[1] + '</button>';
    }).join('');

    var granBtns = [
      'daily:Daily', 'weekly:Weekly', 'monthly:Monthly', 'yearly:Yearly'
    ].map(function (pair) {
      var p = pair.split(':');
      return '<button type="button" class="rep-preset-btn' + (repUi.granularity === p[0] ? ' active' : '') + '" data-action="rep-granularity" data-granularity="' + p[0] + '">' + p[1] + '</button>';
    }).join('');

    var clientOpts = '<option value="All"' + (repUi.selectedClient === 'All' ? ' selected' : '') + '>All Clients</option>' +
      clients.map(function (c) { return '<option value="' + esc(c) + '"' + (repUi.selectedClient === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    var wfOpts = '<option value="All"' + (repUi.selectedWfId === 'All' ? ' selected' : '') + '>All Workflows</option>' +
      workflows.map(function (w) { return '<option value="' + esc(w.id) + '"' + (repUi.selectedWfId === w.id ? ' selected' : '') + '>' + esc(w.client + ' · ' + w.name) + '</option>'; }).join('');
    var agentOpts = scope.isAgentOnly
      ? '<option value="' + esc(scope.lockedAgentName || 'Agent') + '" selected>' + esc(scope.lockedAgentName || 'My Records') + ' (Agent Scope)</option>'
      : (repUi.clientSafeMode
        ? '<option value="All" selected>Team Aggregate (Client-Safe)</option>'
        : '<option value="All"' + (repUi.agent === 'All' ? ' selected' : '') + '>All Agents</option>' +
          Object.keys(agents).sort().map(function (a) { return '<option value="' + esc(a) + '"' + (repUi.agent === a ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join(''));

    var customDatesHtml = repUi.preset === 'custom'
      ? '<div style="display:flex; gap:6px; align-items:center;"><input id="rep-custom-start" class="input" type="date" value="' + esc(repUi.customStart) + '" style="padding:4px 8px; font-size:12px;" /><span>to</span><input id="rep-custom-end" class="input" type="date" value="' + esc(repUi.customEnd) + '" style="padding:4px 8px; font-size:12px;" /></div>'
      : '';

    var outlierTotal = rows.filter(function (r) { return r.isOutlier; }).length;
    var bizCount = buildCompanyBreakdown(rows, state.selectedTimezone || DEFAULT_REPORT_TZ).length;

    var bodyHtml = '';
    if (isFinalInspectionWorkflow) {
      if (repUi.subTab === 'pivot') bodyHtml = renderFinalInspectionPivotTab(rows, state);
      else if (repUi.subTab === 'hourly') bodyHtml = renderHourlyTab(rows, state);
      else if (repUi.subTab === 'ledger') bodyHtml = renderFinalInspectionLedgerTab(rows, state);
      else bodyHtml = renderFinalInspectionOverviewTab(rows, state);
    } else if (isAllWorkflows) {
      if (repUi.subTab === 'pivot') bodyHtml = renderPivotTab(rows);
      else if (repUi.subTab === 'hourly') bodyHtml = renderHourlyTab(rows, state);
      else if (repUi.subTab === 'businesses') bodyHtml = renderBusinessSummaryTab(rows, state);
      else if (repUi.subTab === 'ledger') bodyHtml = renderLedgerTab(rows, state);
      else bodyHtml = renderSummaryAllOverviewTab(rows, state);
    } else {
      if (repUi.subTab === 'pivot') bodyHtml = renderPivotTab(rows);
      else if (repUi.subTab === 'hourly') bodyHtml = renderHourlyTab(rows, state);
      else if (repUi.subTab === 'businesses') bodyHtml = renderBusinessSummaryTab(rows, state);
      else if (repUi.subTab === 'ledger') bodyHtml = renderLedgerTab(rows, state);
      else bodyHtml = renderOverviewTab(rows, state);
    }

    var eodPreview = isInvoiceWorkflow ? buildEodReport(state) : null;
    var eodCfg = (state.integrations && state.integrations.eodReportConfig) || {};
    var eodLastLog = (state.eodEmailLogs || []).find(function (l) {
      return l && (!l.workflowId || l.workflowId === 'ipermit-invoice');
    }) || null;

    var fiEodPreview = isFinalInspectionWorkflow ? buildFinalInspectionEodReport(state) : null;
    var fiEodCfg = (state.integrations && state.integrations.fiEodReportConfig) || {};
    var fiEodLastLog = (state.eodEmailLogs || []).find(function (l) {
      return l && l.workflowId === 'ipermit-final-inspection';
    }) || null;
    var fiTriggerBadge = fiEodCfg.enabled === false
      ? 'Auto-Send Paused'
      : (fiEodCfg.sendOnClockOut !== false
        ? ('Auto-Send Active (On ' + (fiEodCfg.agentMatch ? esc(fiEodCfg.agentMatch) : 'FI Team') + ' Clock-Out · ' + esc(fiEodCfg.timezone || DEFAULT_REPORT_TZ) + ')')
        : ('Auto-Send Active (Weekdays ' + String(fiEodCfg.sendHour !== undefined ? fiEodCfg.sendHour : 17).padStart(2, '0') + ':00 · ' + esc(fiEodCfg.timezone || DEFAULT_REPORT_TZ) + ')'));

    return '' +
      '<div class="rep-header-bar">' +
        '<div>' +
          '<h1 class="page-title">Agent Production &amp; Workflow Analytics</h1>' +
          '<p class="page-subtitle">Universal daily/weekly/monthly/yearly rollups, workflow-specific disposition pivots, hourly velocity matrix, and QA ledger.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="agent-workspace">&larr; Operations Hub</button>' +
          (isInvoiceWorkflow ? '<button type="button" class="btn btn-primary btn-xs" data-action="rep-open-eod-modal" data-wf-id="ipermit-invoice">&#128231; EOD Report &amp; Auto-Email</button>' : '') +
          (isFinalInspectionWorkflow ? '<button type="button" class="btn btn-primary btn-xs" data-action="rep-open-eod-modal" data-wf-id="ipermit-final-inspection">&#128231; FI EOD Report &amp; Auto-Email</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-copy-digest">&#9993; Copy Client Digest</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-export-csv">📄 CSV</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-print-pdf">🖨️ Print / PDF</button>' +
          '<button type="button" class="rep-export-xlsx" data-action="rep-export-xlsx">&darr; Export Workbook (.xlsx)</button>' +
          (scope.canViewAll ? '<button type="button" class="btn btn-danger-outline btn-xs" data-action="rep-open-delete-modal">&#128465; Delete Data</button>' : '') +
        '</div>' +
      '</div>' +

      wfBarHtml +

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
                '<strong>To (' + eodPreview.recipients.length + '):</strong> ' + esc(eodPreview.recipients.join(', ')) + ' &bull; ' +
                '<strong>' + esc(eodPreview.agentName) + ' Timeclock:</strong> <span class="tabular">' + esc(eodPreview.clockSummaryText) + '</span> &bull; ' +
                '<strong>Today:</strong> <span style="color:#059669; font-weight:700;">' + eodPreview.invoicedCount + ' Invoiced</span>, ' +
                '<span style="color:#dc2626; font-weight:700;">' + eodPreview.onHoldCount + ' On Hold</span>' +
                (eodPreview.flaggedRows.length ? ', <span style="color:#d97706; font-weight:700;">&#128681; ' + eodPreview.flaggedRows.length + ' Job ID(s) Flagged for Review</span>' : '') +
              '</div>' +
            '</div>' +
            '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
              '<a class="btn btn-secondary btn-xs" href="' + esc(eodPreview.seeTotalUrl || '/api/public/invoicing-daily') + '" target="_blank" rel="noopener noreferrer">&#128202; See Total ↗</a>' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="rep-send-eod-now" data-wf-id="ipermit-invoice">&#128231; Send EOD Email Now</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-open-eod-modal" data-wf-id="ipermit-invoice">&#9881; Recipients, Preview &amp; Settings</button>' +
            '</div>' +
          '</div>'
        : '') +

      (isFinalInspectionWorkflow && fiEodPreview
        ? '<div class="rep-eod-banner">' +
            '<div style="display:flex; flex-direction:column; gap:3px;">' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                '<strong style="font-size:13px; color:#1e3a8a;">&#128231; Automated Final Inspection EOD Report (' + esc(fiEodPreview.dateKey) + ')</strong>' +
                '<span class="status-pill ' + (fiEodCfg.enabled !== false ? 'status-in' : 'status-break') + '" style="font-size:10.5px;">' + fiTriggerBadge + '</span>' +
                '<span class="status-pill status-billable" style="font-size:10px;">Cloudflare Email (Primary) &rarr; Google Apps Script (Failover)</span>' +
                (fiEodLastLog ? '<span style="font-size:11px; color:var(--text-muted);">Last dispatch: ' + esc(fiEodLastLog.dateKey) + (fiEodLastLog.emailSent ? ' ✓' : ' (Queued)') + ' &middot; ' + esc(fiEodLastLog.provider === 'cloudflare_email_service' ? 'Cloudflare Email' : (fiEodLastLog.provider === 'google_workspace_eod_mailer_failover' ? 'GAS Failover' : (fiEodLastLog.provider === 'cloudflare_email_service+google_workspace_eod_mailer_failover' ? 'Cloudflare + GAS Failover' : String(fiEodLastLog.provider || 'Worker')))) + '</span>' : '') +
              '</div>' +
              '<div style="font-size:12px; color:var(--text);">' +
                '<strong>To (' + fiEodPreview.recipients.length + '):</strong> ' + esc(fiEodPreview.recipients.join(', ')) + ' &bull; ' +
                '<strong>Today:</strong> <span style="color:#312e81; font-weight:700;">' + fiEodPreview.totalToday + ' Touched</span>, ' +
                '<span style="color:#059669; font-weight:700;">' + fiEodPreview.scheduledCount + ' Scheduled (' + fiEodPreview.conversionPct + '%)</span>, ' +
                '<span style="color:#d97706; font-weight:700;">' + fiEodPreview.followUpCount + ' Follow-Up</span>, ' +
                '<span style="color:#dc2626; font-weight:700;">' + fiEodPreview.unresolvedCount + ' Unresolved</span>, ' +
                '<span style="color:#0284c7; font-weight:700;">' + fiEodPreview.futureDatedCount + ' Future Dated</span>' +
                (fiEodPreview.agingBreachCount ? ' &bull; <span style="color:#dc2626; font-weight:700;">&#9888; ' + fiEodPreview.agingBreachCount + ' Aging 48h+</span>' : '') +
              '</div>' +
            '</div>' +
            '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
              '<a class="btn btn-secondary btn-xs" href="' + esc(fiEodPreview.weekDetailsUrl || '/api/public/final-inspection-daily') + '" data-action="rep-open-fi-daily" data-start="' + esc(fiEodPreview.weekStartKey || '') + '" data-end="' + esc(fiEodPreview.weekRangeEnd || fiEodPreview.dateKey || '') + '" data-tz="' + esc(fiEodPreview.timezone || 'America/Los_Angeles') + '" target="_blank" rel="noopener noreferrer">&#128202; See Total ↗</a>' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="rep-send-eod-now" data-wf-id="ipermit-final-inspection">&#128231; Send FI EOD Now</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-open-eod-modal" data-wf-id="ipermit-final-inspection">&#9881; Recipients, Preview &amp; Settings</button>' +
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
          '<div class="form-group"><label class="form-label" for="rep-agent">Agent' + (scope.isAgentOnly ? ' <span class="status-pill status-break" style="font-size:10px; margin-left:4px;">Scoped to Self</span>' : (repUi.clientSafeMode ? ' <span class="status-pill status-in" style="font-size:10px; margin-left:4px;">Client-Safe</span>' : '')) + '</label><select id="rep-agent" class="select"' + (scope.isAgentOnly || repUi.clientSafeMode ? ' disabled' : '') + '>' + agentOpts + '</select></div>' +
        '</div>' +

        '<div class="rep-gov-bar">' +
          '<div class="rep-granularity-group">' +
            '<span style="font-size:11.5px; font-weight:700; color:var(--text-muted);">Rollup:</span>' +
            granBtns +
          '</div>' +
          '<div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">' +
            '<label class="checkbox-pill" style="font-size:12px;"><input id="rep-exclude-outliers" type="checkbox"' + (repUi.excludeOutliers ? ' checked' : '') + ' /><span>Exclude outliers from AHT</span>' +
              (outlierTotal ? ' <span class="rep-outlier-pill tabular">' + outlierTotal + '</span>' : '') +
            '</label>' +
            '<label class="checkbox-pill" style="font-size:12px;' + (repUi.clientSafeMode ? ' border-color:#059669; background:#ecfdf5; color:#065f46;' : '') + '"><input id="rep-client-safe" type="checkbox"' + (repUi.clientSafeMode ? ' checked' : '') + ' /><span>Client-Safe View (Hide Agent Rankings)</span></label>' +
          '</div>' +
        '</div>' +

        '<div class="rep-subtabs-row">' +
          '<div class="rep-subtabs">' +
            '<button type="button" class="rep-subtab' + (repUi.subTab === 'overview' ? ' active' : '') + '" data-action="rep-subtab" data-tab="overview">&#9636; Overview &amp; Rollup</button>' +
            '<button type="button" class="rep-subtab' + (repUi.subTab === 'pivot' ? ' active' : '') + '" data-action="rep-subtab" data-tab="pivot">&#9776; Disposition Pivot</button>' +
            '<button type="button" class="rep-subtab' + (repUi.subTab === 'hourly' ? ' active' : '') + '" data-action="rep-subtab" data-tab="hourly">&#9201; Hourly Matrix</button>' +
            (!isFinalInspectionWorkflow ? '<button type="button" class="rep-subtab' + (repUi.subTab === 'businesses' ? ' active' : '') + '" data-action="rep-subtab" data-tab="businesses">&#127970; Businesses (' + bizCount + ')</button>' : '') +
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

  function buildFinalInspectionEodReport(state, opts) {
    var cfg = (state && state.integrations && state.integrations.fiEodReportConfig) || {};
    var o = opts || {};
    var tz = o.timezone || cfg.timezone || DEFAULT_REPORT_TZ;
    var nowMsVal = Solari.Time.now();
    var dateKey = o.dateKey || Solari.Time.getDateKeyInZone(nowMsVal, tz);
    var pacificDateKey = Solari.Time.getDateKeyInZone(nowMsVal, DEFAULT_REPORT_TZ);
    if (tz === DEFAULT_REPORT_TZ && !o.dateKey) pacificDateKey = dateKey;
    var subjectDateKey = o.dateKey ? dateKey : pacificDateKey;
    var recipients = Array.isArray(o.recipients) && o.recipients.length
      ? o.recipients.slice()
      : (Array.isArray(cfg.recipients) && cfg.recipients.length ? cfg.recipients.slice() : ['jp@solaristaffing.com', 'jmansueto@solaristaffing.com']);
    var matchRaw = String(o.agentMatch !== undefined ? o.agentMatch : (cfg.agentMatch || '')).trim();
    var matchTerms = matchRaw ? matchRaw.split(/[,;]+/).map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean) : [];

    var allFiTx = getUnifiedTransactions(state, tz).filter(function (tx) {
      return tx && tx.workflowId === 'ipermit-final-inspection';
    });
    var dayItems = allFiTx.filter(function (tx) {
      var dk = (tx.completedAt && tx.isoCompletedDate) ? tx.isoCompletedDate : (tx.isoTrackerDate || '');
      return dk === dateKey;
    });

    // Identify Final Inspection specialists for Attendance summary
    var fiEmpMap = {};
    (state.employees || []).forEach(function (e) {
      if (!e || !e.id) return;
      var assigned = []
        .concat(Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : [])
        .concat(Array.isArray(e.assignedProjects) ? e.assignedProjects : [])
        .concat(Array.isArray(e.projectIds) ? e.projectIds : []);
      var hasFi = (!e.status || e.status === 'Active') && (assigned.indexOf('ipermit-final-inspection') !== -1 || String(e.defaultProjectId || '') === 'ipermit-final-inspection');
      if (matchTerms.length) {
        var nm = String(e.name || '').toLowerCase();
        if (matchTerms.some(function (t) { return nm.indexOf(t) !== -1; })) fiEmpMap[e.id] = e;
      } else if (hasFi) {
        fiEmpMap[e.id] = e;
      }
    });
    dayItems.forEach(function (tx) {
      if (tx.employeeId && !fiEmpMap[tx.employeeId]) {
        var found = (state.employees || []).find(function (e) { return e && e.id === tx.employeeId; });
        if (found && (!matchTerms.length || matchTerms.some(function (t) { return String(found.name || '').toLowerCase().indexOf(t) !== -1; }))) {
          fiEmpMap[found.id] = found;
        }
      }
    });

    var attendanceRows = Object.keys(fiEmpMap).map(function (empId) {
      var emp = fiEmpMap[empId];
      var dayShifts = (state.shifts || []).filter(function (sh) {
        return sh && sh.employeeId === empId && sh.clockInMs && Solari.Time.getDateKeyInZone(sh.clockInMs, tz) === dateKey;
      }).sort(function (a, b) { return (a.clockInMs || 0) - (b.clockInMs || 0); });
      if (!dayShifts.length) {
        return { name: emp.name || 'Specialist', clockIn: 'Not Clocked In', clockOut: '—', netWorked: '0h 00m', active: false };
      }
      var firstIn = Math.min.apply(null, dayShifts.map(function (s) { return s.clockInMs; }));
      var anyOpen = dayShifts.some(function (s) { return !s.clockOutMs; });
      var lastOut = anyOpen ? 'Active (Still Clocked In)' : Solari.Time.formatTimeInZone(Math.max.apply(null, dayShifts.map(function (s) { return s.clockOutMs || 0; })), tz, false);
      var sum = Solari.Time.summarizeShifts(dayShifts, nowMsVal);
      return {
        name: emp.name || 'Specialist',
        clockIn: Solari.Time.formatTimeInZone(firstIn, tz, false),
        clockOut: lastOut,
        netWorked: Solari.Time.formatDuration(sum.netWorkedMs, false),
        active: true
      };
    }).sort(function (a, b) { return (b.active ? 1 : 0) - (a.active ? 1 : 0) || a.name.localeCompare(b.name); });

    var schedRows = dayItems.filter(function (r) { return r.coreStatus === 'Scheduled'; });
    var fuRows = dayItems.filter(function (r) { return r.coreStatus === 'Follow-Up'; });
    var unresRows = dayItems.filter(function (r) { return r.coreStatus === 'Unresolved'; });
    var futureRows = dayItems.filter(function (r) { return r.coreStatus === 'Future Dated'; });
    var conversionPct = dayItems.length ? Math.round((schedRows.length / dayItems.length) * 100) : 0;
    var dayAhtStats = computeAhtStats(dayItems, true);
    var dayAvgPerHr = computeAvgInvoicesPerHour(dayItems, tz);

    // Aging buckets across ALL open actionable Follow-Up & Unresolved FI jobs (excludes NA / No Details Provided)
    var agingCounts = { '0-24h': 0, '24-48h': 0, '48h+': 0 };
    var priorityAgingRows = [];
    allFiTx.forEach(function (tx) {
      if (tx.followUpResolved) return;
      if (isNonActionableFiTouch(tx)) return;
      if (tx.coreStatus !== 'Follow-Up' && tx.coreStatus !== 'Unresolved') return;
      var bk = getFiAgingBucket(tx, nowMsVal);
      agingCounts[bk] = (agingCounts[bk] || 0) + 1;
      if (bk === '48h+' || tx.coreStatus === 'Unresolved') {
        priorityAgingRows.push(Object.assign({}, tx, { agingBucket: bk }));
      }
    });

    // Scheduling Channel Breakdown (Today)
    var channelCounts = {};
    dayItems.forEach(function (r) {
      var ch = r.schedulingChannel || 'Portal Scheduling';
      if (!channelCounts[ch]) channelCounts[ch] = { total: 0, scheduled: 0 };
      channelCounts[ch].total++;
      if (r.coreStatus === 'Scheduled') channelCounts[ch].scheduled++;
    });

    // Running Weekly Summary (Mon-Fri or through today)
    var dkParts = String(dateKey || '').split('-').map(Number);
    var wkStartKey = dateKey;
    var wkEndKey = dateKey;
    var allWeekDates = [dateKey];
    var weekRangeEnd = dateKey;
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
      weekRangeEnd = dateKey > wkEndKey ? dateKey : wkEndKey;
      var curUtc = new Date(monUtc.getTime());
      allWeekDates = [];
      for (var dIdx = 0; dIdx < 7; dIdx++) {
        var stepKey = curUtc.toISOString().slice(0, 10);
        if (stepKey > weekRangeEnd) break;
        allWeekDates.push(stepKey);
        curUtc.setUTCDate(curUtc.getUTCDate() + 1);
      }
    }
    var hostOriginFi = (global.location && global.location.origin && /^https?:\/\//i.test(global.location.origin) && global.location.origin.indexOf('null') === -1)
      ? global.location.origin.replace(/\/+$/, '')
      : 'https://erp.solaristaffing.net';
    var fiDetailsBaseUrl = hostOriginFi + '/api/public/final-inspection-daily';
    var fiWeekDetailsUrl = fiDetailsBaseUrl + '?start=' + encodeURIComponent(wkStartKey) + '&end=' + encodeURIComponent(weekRangeEnd) + '&tz=' + encodeURIComponent(tz);

    var dayNamesShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var weeklyDateMap = {};
    allWeekDates.forEach(function (dk) { weeklyDateMap[dk] = { dateKey: dk, rows: [] }; });
    allFiTx.forEach(function (tx) {
      var txDk = (tx.completedAt && tx.isoCompletedDate) ? tx.isoCompletedDate : (tx.isoTrackerDate || '');
      if (!txDk || txDk < wkStartKey || txDk > weekRangeEnd) return;
      if (!weeklyDateMap[txDk]) weeklyDateMap[txDk] = { dateKey: txDk, rows: [] };
      weeklyDateMap[txDk].rows.push(tx);
    });
    var weeklyDailyRows = Object.keys(weeklyDateMap).sort().map(function (dk) {
      var list = weeklyDateMap[dk].rows;
      var sc = list.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
      var fu = list.filter(function (r) { return r.coreStatus === 'Follow-Up'; }).length;
      var un = list.filter(function (r) { return r.coreStatus === 'Unresolved'; }).length;
      var fd = list.filter(function (r) { return r.coreStatus === 'Future Dated'; }).length;
      var st = computeAhtStats(list, true);
      var avgPerHr = computeAvgInvoicesPerHour(list, tz);
      var dayIdx = new Date(dk + 'T12:00:00Z').getUTCDay();
      return {
        dateKey: dk,
        dayLabel: dayNamesShort[dayIdx] || '',
        detailsUrl: fiDetailsBaseUrl + '?date=' + encodeURIComponent(dk) + '&tz=' + encodeURIComponent(tz),
        total: list.length,
        scheduled: sc,
        conversionPct: list.length ? Math.round((sc / list.length) * 100) : 0,
        followUp: fu,
        unresolved: un,
        futureDated: fd,
        avgPerHr: avgPerHr,
        avgAhtSec: st.avgSec
      };
    });
    var weekTotals = weeklyDailyRows.reduce(function (acc, r) {
      acc.total += r.total;
      acc.scheduled += r.scheduled;
      acc.followUp += r.followUp;
      acc.unresolved += r.unresolved;
      acc.futureDated += r.futureDated;
      return acc;
    }, { total: 0, scheduled: 0, followUp: 0, unresolved: 0, futureDated: 0 });
    var weekAllRows = allFiTx.filter(function (tx) {
      var txDk = (tx.completedAt && tx.isoCompletedDate) ? tx.isoCompletedDate : (tx.isoTrackerDate || '');
      return txDk && txDk >= wkStartKey && txDk <= weekRangeEnd;
    });
    var weekAhtStats = computeAhtStats(weekAllRows, true);
    var weekAvgPerHr = computeAvgInvoicesPerHour(weekAllRows, tz);
    var weekConvPct = weekTotals.total ? Math.round((weekTotals.scheduled / weekTotals.total) * 100) : 0;

    // Helper to build per-agent breakdown with exact disposition counts
    function buildFiAgentBreakdown(list) {
      var byAgent = {};
      (list || []).forEach(function (tx) {
        var ag = tx.agentName || 'Specialist';
        if (!byAgent[ag]) {
          byAgent[ag] = { agentName: ag, rows: [], daysSet: {}, dispMap: {} };
        }
        byAgent[ag].rows.push(tx);
        var dkVal = (tx.completedAt && tx.isoCompletedDate) ? tx.isoCompletedDate : (tx.isoTrackerDate || '');
        if (dkVal) byAgent[ag].daysSet[dkVal] = true;
        var dispName = tx.disposition || tx.coreStatus || 'Follow-Up';
        if (!byAgent[ag].dispMap[dispName]) {
          byAgent[ag].dispMap[dispName] = { disposition: dispName, coreStatus: tx.coreStatus || 'Follow-Up', count: 0 };
        }
        byAgent[ag].dispMap[dispName].count++;
      });
      return Object.keys(byAgent).map(function (k) {
        var rec = byAgent[k];
        var rList = rec.rows;
        var sc = rList.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
        var fu = rList.filter(function (r) { return r.coreStatus === 'Follow-Up'; }).length;
        var un = rList.filter(function (r) { return r.coreStatus === 'Unresolved'; }).length;
        var fd = rList.filter(function (r) { return r.coreStatus === 'Future Dated'; }).length;
        var st = computeAhtStats(rList, true);
        var dispList = Object.keys(rec.dispMap).map(function (dk) { return rec.dispMap[dk]; }).sort(function (a, b) {
          return b.count - a.count || a.disposition.localeCompare(b.disposition);
        });
        return {
          agentName: rec.agentName,
          activeDays: Object.keys(rec.daysSet).length,
          total: rList.length,
          scheduled: sc,
          conversionPct: rList.length ? Math.round((sc / rList.length) * 100) : 0,
          followUp: fu,
          unresolved: un,
          futureDated: fd,
          avgPerHr: computeAvgInvoicesPerHour(rList, tz),
          avgAhtSec: st.avgSec,
          dispositions: dispList
        };
      }).sort(function (a, b) {
        return b.total - a.total || a.agentName.localeCompare(b.agentName);
      });
    }

    var dailyAgentBreakdown = buildFiAgentBreakdown(dayItems);
    var wtdAgentBreakdown = buildFiAgentBreakdown(weekAllRows);

    var subject = 'iPermit Final Inspection - End of Day Report - ' + subjectDateKey;

    var plainLines = [
      'iPermit Final Inspection — End of Day Report (' + subjectDateKey + ' · ' + tz + ')',
      '====================================================================',
      'Recipients: ' + recipients.join(', '),
      '',
      '1. TEAM SHIFT COVERAGE (' + dateKey + ')'
    ];
    if (attendanceRows.length) {
      attendanceRows.forEach(function (a) {
        plainLines.push('   • ' + a.name + ': In ' + a.clockIn + ' -> Out ' + a.clockOut + ' (' + a.netWorked + ' net)');
      });
    } else {
      plainLines.push('   • No Final Inspection shifts recorded for ' + dateKey + '.');
    }
    plainLines.push('');
    plainLines.push('2. FINAL INSPECTION SUMMARY (' + dateKey + ')');
    plainLines.push('   - Total Touched:      ' + dayItems.length);
    plainLines.push('   - Scheduled:          ' + schedRows.length + ' (' + conversionPct + '% Conversion Rate)');
    plainLines.push('   - Follow-Up:          ' + fuRows.length);
    plainLines.push('   - Unresolved:         ' + unresRows.length);
    plainLines.push('   - Future Dated:       ' + futureRows.length);
    plainLines.push('   - Jobs / Hour:        ' + (dayAvgPerHr ? (dayAvgPerHr + ' jobs/hr') : '0 jobs/hr') + ' (AHT: ' + (dayAhtStats.avgSec ? dayAhtStats.avgSec + 's' : 'N/A') + ', Median: ' + (dayAhtStats.medianSec ? dayAhtStats.medianSec + 's' : 'N/A') + ')');
    plainLines.push('');
    plainLines.push('3. OPEN SLA AGING BUCKETS (FOLLOW-UP & UNRESOLVED)');
    plainLines.push('   - 0-24h (On Track):   ' + agingCounts['0-24h']);
    plainLines.push('   - 24-48h (SLA Watch): ' + agingCounts['24-48h']);
    plainLines.push('   - 48h+ (SLA Breach):  ' + agingCounts['48h+']);
    plainLines.push('');
    plainLines.push('4. PER-AGENT DAILY BREAKDOWN BY DISPOSITION (' + dateKey + ')');
    if (dailyAgentBreakdown.length) {
      dailyAgentBreakdown.forEach(function (ag) {
        plainLines.push('   • ' + ag.agentName + ': ' + ag.total + ' touched | ' + ag.scheduled + ' Scheduled (' + ag.conversionPct + '%) | ' + ag.followUp + ' Follow-Up | ' + ag.unresolved + ' Unresolved | ' + ag.futureDated + ' Future | ' + (ag.avgPerHr ? (ag.avgPerHr + '/hr') : '—') + ' (AHT: ' + (ag.avgAhtSec ? (ag.avgAhtSec + 's') : '—') + ')');
        ag.dispositions.forEach(function (d) {
          plainLines.push('       - [' + d.coreStatus + '] ' + d.disposition + ': ' + d.count);
        });
      });
    } else {
      plainLines.push('   • No Final Inspection touches logged for ' + dateKey + '.');
    }
    plainLines.push('');
    plainLines.push('5. RUNNING WEEKLY SUMMARY (Week of ' + wkStartKey + ' – ' + wkEndKey + ')');
    weeklyDailyRows.forEach(function (wd) {
      plainLines.push(
        '   • ' + wd.dayLabel + ' ' + wd.dateKey + ' | Touched: ' + wd.total + ' | Scheduled: ' + wd.scheduled + ' (' + wd.conversionPct + '%) | Follow-Up: ' + wd.followUp + ' | Unresolved: ' + wd.unresolved + ' | Future: ' + wd.futureDated + ' | ' + (wd.avgPerHr ? (wd.avgPerHr + '/hr') : '—') + (wd.total > 0 ? (' | Details: ' + wd.detailsUrl) : '')
      );
    });
    plainLines.push(
      '   TOTAL: ' + weekTotals.total + ' touched | ' + weekTotals.scheduled + ' scheduled (' + weekConvPct + '%) | ' + weekTotals.followUp + ' follow-up | ' + weekTotals.unresolved + ' unresolved | ' + weekTotals.futureDated + ' future dated | Full Week Details: ' + fiWeekDetailsUrl
    );
    if (priorityAgingRows.length) {
      plainLines.push('');
      plainLines.push('6. PRIORITY ATTENTION: UNRESOLVED / 48H+ AGING JOBS (' + priorityAgingRows.length + ')');
      priorityAgingRows.slice(0, 30).forEach(function (r) {
        plainLines.push('   • Job #' + r.refNumber + ' | ' + r.coreStatus + ' (' + r.agingBucket + ') | ' + r.disposition + (r.notes ? (' — ' + r.notes) : ''));
      });
    }

    function dispBadgeStyle(coreStatus) {
      if (coreStatus === 'Scheduled') return 'background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;';
      if (coreStatus === 'Unresolved') return 'background:#fef2f2;border:1px solid #fecaca;color:#991b1b;';
      if (coreStatus === 'Future Dated') return 'background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;';
      return 'background:#fffbeb;border:1px solid #fde68a;color:#92400e;';
    }

    var dailyAgentHtmlRows = dailyAgentBreakdown.length
      ? dailyAgentBreakdown.map(function (ag) {
          var dispPills = ag.dispositions.map(function (d) {
            return '<span style="display:inline-block;margin:2px 5px 2px 0;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:600;' + dispBadgeStyle(d.coreStatus) + '">' + esc(d.disposition) + ': <strong>' + d.count + '</strong></span>';
          }).join('');
          return '<tr style="background:#ffffff;">' +
              '<td style="padding:8px 10px 4px;font-weight:800;color:#0f172a;white-space:nowrap;">' + esc(ag.agentName) + '</td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#0f172a;">' + ag.total + '</td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#047857;">' + ag.scheduled + ' <span style="font-size:10.5px;color:#64748b;">(' + ag.conversionPct + '%)</span></td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#b45309;">' + ag.followUp + '</td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#b91c1c;">' + ag.unresolved + '</td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#0369a1;">' + ag.futureDated + '</td>' +
              '<td style="padding:8px 10px 4px;white-space:nowrap;"><strong style="color:#1e3a8a;">' + (ag.avgPerHr ? (ag.avgPerHr + '/hr') : '—') + '</strong> <span style="font-size:10.5px;color:#64748b;">(' + (ag.avgAhtSec ? (ag.avgAhtSec + 's') : '—') + ')</span></td>' +
            '</tr>' +
            '<tr style="background:#f8fafc;">' +
              '<td colspan="7" style="padding:4px 10px 8px 18px;border-bottom:1px solid #e2e8f0;font-size:11px;color:#475569;">' +
                '<strong style="color:#334155;margin-right:4px;">Dispositions:</strong>' + (dispPills || '—') +
              '</td>' +
            '</tr>';
        }).join('') +
        '<tr style="background:#eef2ff;font-weight:800;color:#1e3a8a;border-top:2px solid #c7d2fe;">' +
          '<td style="padding:8px 10px;">Daily Team Total (' + dailyAgentBreakdown.length + ' agent' + (dailyAgentBreakdown.length > 1 ? 's' : '') + ')</td>' +
          '<td style="padding:8px 10px;">' + dayItems.length + '</td>' +
          '<td style="padding:8px 10px;">' + schedRows.length + ' (' + conversionPct + '%)</td>' +
          '<td style="padding:8px 10px;">' + fuRows.length + '</td>' +
          '<td style="padding:8px 10px;">' + unresRows.length + '</td>' +
          '<td style="padding:8px 10px;">' + futureRows.length + '</td>' +
          '<td style="padding:8px 10px;white-space:nowrap;">' + (dayAvgPerHr ? (dayAvgPerHr + '/hr') : '—') + ' (' + (dayAhtStats.avgSec ? (dayAhtStats.avgSec + 's') : '—') + ')</td>' +
        '</tr>'
      : '<tr><td colspan="7" style="padding:10px;color:#64748b;text-align:center;">No Final Inspection touches logged for ' + esc(dateKey) + '.</td></tr>';

    var wtdAgentHtmlRows = wtdAgentBreakdown.length
      ? wtdAgentBreakdown.map(function (ag) {
          var dispPills = ag.dispositions.map(function (d) {
            return '<span style="display:inline-block;margin:2px 5px 2px 0;padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:600;' + dispBadgeStyle(d.coreStatus) + '">' + esc(d.disposition) + ': <strong>' + d.count + '</strong></span>';
          }).join('');
          return '<tr style="background:#ffffff;">' +
              '<td style="padding:8px 10px 4px;font-weight:800;color:#0f172a;white-space:nowrap;">' + esc(ag.agentName) + '</td>' +
              '<td style="padding:8px 10px 4px;color:#475569;font-weight:700;">' + ag.activeDays + 'd</td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#0f172a;">' + ag.total + '</td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#047857;">' + ag.scheduled + ' <span style="font-size:10.5px;color:#64748b;">(' + ag.conversionPct + '%)</span></td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#b45309;">' + ag.followUp + '</td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#b91c1c;">' + ag.unresolved + '</td>' +
              '<td style="padding:8px 10px 4px;font-weight:700;color:#0369a1;">' + ag.futureDated + '</td>' +
              '<td style="padding:8px 10px 4px;white-space:nowrap;"><strong style="color:#1e3a8a;">' + (ag.avgPerHr ? (ag.avgPerHr + '/hr') : '—') + '</strong> <span style="font-size:10.5px;color:#64748b;">(' + (ag.avgAhtSec ? (ag.avgAhtSec + 's') : '—') + ')</span></td>' +
            '</tr>' +
            '<tr style="background:#f8fafc;">' +
              '<td colspan="8" style="padding:4px 10px 8px 18px;border-bottom:1px solid #e2e8f0;font-size:11px;color:#475569;">' +
                '<strong style="color:#334155;margin-right:4px;">WTD Dispositions:</strong>' + (dispPills || '—') +
              '</td>' +
            '</tr>';
        }).join('') +
        '<tr style="background:#eef2ff;font-weight:800;color:#1e3a8a;border-top:2px solid #c7d2fe;">' +
          '<td style="padding:8px 10px;">WTD Team Total (' + wtdAgentBreakdown.length + ' agent' + (wtdAgentBreakdown.length > 1 ? 's' : '') + ')</td>' +
          '<td style="padding:8px 10px;">—</td>' +
          '<td style="padding:8px 10px;">' + weekTotals.total + '</td>' +
          '<td style="padding:8px 10px;">' + weekTotals.scheduled + ' (' + weekConvPct + '%)</td>' +
          '<td style="padding:8px 10px;">' + weekTotals.followUp + '</td>' +
          '<td style="padding:8px 10px;">' + weekTotals.unresolved + '</td>' +
          '<td style="padding:8px 10px;">' + weekTotals.futureDated + '</td>' +
          '<td style="padding:8px 10px;white-space:nowrap;">' + (weekAvgPerHr ? (weekAvgPerHr + '/hr') : '—') + ' (' + (weekAhtStats.avgSec ? (weekAhtStats.avgSec + 's') : '—') + ')</td>' +
        '</tr>'
      : '<tr><td colspan="8" style="padding:10px;color:#64748b;text-align:center;">No Final Inspection touches logged week-to-date.</td></tr>';

    var attHtmlRows = attendanceRows.length
      ? attendanceRows.map(function (a) {
          return '<tr>' +
            '<td style="padding:4px 10px 4px 0;font-weight:700;color:#0f172a;">' + esc(a.name) + '</td>' +
            '<td style="padding:4px 10px 4px 0;"><span style="color:#64748b;">In:</span> <strong>' + esc(a.clockIn) + '</strong></td>' +
            '<td style="padding:4px 10px 4px 0;"><span style="color:#64748b;">Out:</span> <strong>' + esc(a.clockOut) + '</strong></td>' +
            '<td style="padding:4px 0;"><span style="color:#64748b;">Net:</span> <strong style="color:#1e3a8a;">' + esc(a.netWorked) + '</strong></td>' +
          '</tr>';
        }).join('')
      : '<tr><td style="padding:4px 0;color:#64748b;">No Final Inspection shifts recorded for ' + esc(dateKey) + '.</td></tr>';

    var chHtmlChips = Object.keys(channelCounts).sort().map(function (ch) {
      var c = channelCounts[ch];
      var pct = c.total ? Math.round((c.scheduled / c.total) * 100) : 0;
      return '<span style="display:inline-block;margin:2px 6px 2px 0;padding:4px 9px;border-radius:6px;background:#f1f5f9;border:1px solid #cbd5e1;font-size:11.5px;color:#0f172a;"><strong>' + esc(ch) + ':</strong> ' + c.total + ' (' + c.scheduled + ' sched · ' + pct + '%)</span>';
    }).join('');

    var weeklyHtmlRows = weeklyDailyRows.map(function (wd, idx) {
      var rowBg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
      return '<tr style="background:' + rowBg + ';">' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:Consolas,monospace;font-weight:700;color:#0f172a;white-space:nowrap;">' + esc((wd.dayLabel ? wd.dayLabel + ' ' : '') + wd.dateKey) + (wd.dateKey === dateKey ? ' <span style="font-size:10px;color:#1d4ed8;font-weight:700;">(Today)</span>' : '') + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">' + wd.total + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#047857;">' + wd.scheduled + ' <span style="font-size:10.5px;color:#64748b;">(' + wd.conversionPct + '%)</span></td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#b45309;">' + wd.followUp + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#b91c1c;">' + wd.unresolved + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0369a1;">' + wd.futureDated + '</td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;white-space:nowrap;"><strong style="color:#1e3a8a;">' + (wd.avgPerHr ? (wd.avgPerHr + '/hr') : '—') + '</strong> <span style="font-size:10.5px;color:#64748b;">(' + (wd.avgAhtSec ? (wd.avgAhtSec + 's') : '—') + ')</span></td>' +
        '<td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;white-space:nowrap;">' +
          (wd.total > 0
            ? '<a href="' + esc(wd.detailsUrl) + '" data-action="rep-open-fi-daily" data-date="' + esc(wd.dateKey) + '" data-tz="' + esc(tz) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:3px 9px;border-radius:6px;background:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:11px;font-weight:700;text-decoration:none;">See Details &rarr;</a>'
            : '<span style="color:#94a3b8;font-size:11px;">&mdash;</span>') +
        '</td>' +
      '</tr>';
    }).join('');
    var weeklyFooterHtml = '<tr style="background:#eef2ff;font-weight:800;color:#1e3a8a;border-top:2px solid #c7d2fe;">' +
      '<td style="padding:8px 10px;">Weekly Total (' + esc(wkStartKey) + ' – ' + esc(wkEndKey) + ')</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.total + '</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.scheduled + ' (' + weekConvPct + '%)</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.followUp + '</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.unresolved + '</td>' +
      '<td style="padding:8px 10px;">' + weekTotals.futureDated + '</td>' +
      '<td style="padding:8px 10px;white-space:nowrap;">' + (weekAvgPerHr ? (weekAvgPerHr + '/hr') : '—') + ' (' + (weekAhtStats.avgSec ? (weekAhtStats.avgSec + 's') : '—') + ')</td>' +
      '<td style="padding:8px 10px;white-space:nowrap;"><a href="' + esc(fiWeekDetailsUrl) + '" data-action="rep-open-fi-daily" data-start="' + esc(wkStartKey) + '" data-end="' + esc(weekRangeEnd) + '" data-tz="' + esc(tz) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:3px 9px;border-radius:6px;background:#1d4ed8;color:#ffffff;font-size:11px;font-weight:700;text-decoration:none;">See Total &rarr;</a></td>' +
    '</tr>';

    var prioHtmlRows = priorityAgingRows.slice(0, 25).map(function (r) {
      return '<tr style="background:#fffdf5;">' +
        '<td style="padding:7px 10px;border-bottom:1px solid #fde68a;font-family:Consolas,monospace;font-weight:700;color:#92400e;white-space:nowrap;">#' + esc(r.refNumber) + '</td>' +
        '<td style="padding:7px 10px;border-bottom:1px solid #fde68a;font-weight:700;color:#b91c1c;white-space:nowrap;">' + esc(r.coreStatus) + ' · ' + esc(r.agingBucket) + '</td>' +
        '<td style="padding:7px 10px;border-bottom:1px solid #fde68a;color:#1e293b;">' + esc(r.disposition) + '</td>' +
        '<td style="padding:7px 10px;border-bottom:1px solid #fde68a;color:#475569;">' + esc(r.schedulingChannel || '—') + '</td>' +
      '</tr>';
    }).join('');

    var htmlBody =
      '<div style="font-family:\'Segoe UI\',Inter,Arial,sans-serif;color:#0f172a;max-width:780px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;box-shadow:0 4px 18px rgba(15,23,42,0.06);">' +
        '<div style="background:linear-gradient(135deg,#0f172a 0%,#0369a1 100%);color:#ffffff;padding:20px 24px;">' +
          '<table style="width:100%;border-collapse:collapse;"><tr>' +
            '<td style="vertical-align:top;">' +
              '<div style="font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#bae6fd;margin-bottom:4px;">SOLARI STAFFING &bull; CLIENT OPERATIONS REPORT</div>' +
              '<div style="font-size:20px;font-weight:800;letter-spacing:-0.01em;color:#ffffff;">iPermit Final Inspection &mdash; End of Day Summary</div>' +
              '<div style="font-size:12.5px;color:#e0f2fe;margin-top:4px;">Prepared for <strong style="color:#ffffff;">iPermit Inspection &amp; Scheduling Operations</strong></div>' +
            '</td>' +
            '<td style="vertical-align:top;text-align:right;white-space:nowrap;">' +
              '<div style="display:inline-block;padding:6px 12px;border-radius:8px;background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.22);font-size:12px;font-weight:700;color:#ffffff;">' + esc(dateKey) + '</div>' +
              '<div style="font-size:11px;color:#bae6fd;margin-top:4px;">Timezone: ' + esc(tz) + '</div>' +
            '</td>' +
          '</tr></table>' +
        '</div>' +

        '<div style="padding:20px 24px;background:#ffffff;">' +
          '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #2563eb;border-radius:8px;padding:10px 14px;margin-bottom:14px;">' +
            '<div style="font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#1e3a8a;margin-bottom:6px;">Attendance &amp; Shift Coverage &mdash; Final Inspection Team</div>' +
            '<table style="width:100%;border-collapse:collapse;font-size:12.5px;">' + attHtmlRows + '</table>' +
          '</div>' +

          '<table style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px 14px;"><tr>' +
            '<td style="width:25%;background:#ecfdf5;border:1px solid #a7f3d0;border-top:3px solid #059669;border-radius:8px;padding:11px 12px;">' +
              '<div style="font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#065f46;">SCHEDULED</div>' +
              '<div style="font-size:23px;font-weight:800;color:#047857;margin:3px 0 2px;">' + schedRows.length + '</div>' +
              '<div style="font-size:11px;color:#065f46;">' + conversionPct + '% of ' + dayItems.length + ' touched</div>' +
            '</td>' +
            '<td style="width:25%;background:#fffbeb;border:1px solid #fde68a;border-top:3px solid #d97706;border-radius:8px;padding:11px 12px;">' +
              '<div style="font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#92400e;">FOLLOW-UP / FUTURE</div>' +
              '<div style="font-size:23px;font-weight:800;color:#b45309;margin:3px 0 2px;">' + fuRows.length + ' <span style="font-size:13px;color:#0369a1;">/ ' + futureRows.length + '</span></div>' +
              '<div style="font-size:11px;color:#92400e;">Follow-Up / Future Dated</div>' +
            '</td>' +
            '<td style="width:25%;background:#fef2f2;border:1px solid #fecaca;border-top:3px solid #dc2626;border-radius:8px;padding:11px 12px;">' +
              '<div style="font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#991b1b;">UNRESOLVED</div>' +
              '<div style="font-size:23px;font-weight:800;color:#b91c1c;margin:3px 0 2px;">' + unresRows.length + '</div>' +
              '<div style="font-size:11px;color:#991b1b;">48h+ Aging: ' + agingCounts['48h+'] + '</div>' +
            '</td>' +
            '<td style="width:25%;background:#f8fafc;border:1px solid #e2e8f0;border-top:3px solid #1e3a8a;border-radius:8px;padding:11px 12px;">' +
              '<div style="font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#1e3a8a;">JOBS / HR</div>' +
              '<div style="font-size:23px;font-weight:800;color:#0f172a;margin:3px 0 2px;">' + (dayAvgPerHr ? (dayAvgPerHr + ' <span style="font-size:12px;color:#475569;">jobs/hr</span>') : '0 <span style="font-size:12px;color:#475569;">jobs/hr</span>') + '</div>' +
              '<div style="font-size:10.5px;color:#64748b;">AHT: ' + (dayAhtStats.avgSec ? (dayAhtStats.avgSec + 's') : '—') + ' &bull; Med: ' + (dayAhtStats.medianSec ? (dayAhtStats.medianSec + 's') : '—') + '</div>' +
            '</td>' +
          '</tr></table>' +

          '<div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #0284c7;border-radius:8px;padding:10px 14px;margin-bottom:16px;">' +
            '<div style="font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#0369a1;margin-bottom:6px;">Open Follow-Up &amp; Unresolved SLA Aging Buckets</div>' +
            '<div style="font-size:12.5px;">' +
              '<span style="display:inline-block;margin-right:14px;"><strong style="color:#047857;">0&ndash;24h (On Track):</strong> ' + agingCounts['0-24h'] + '</span>' +
              '<span style="display:inline-block;margin-right:14px;"><strong style="color:#b45309;">24&ndash;48h (SLA Watch):</strong> ' + agingCounts['24-48h'] + '</span>' +
              '<span style="display:inline-block;"><strong style="color:#b91c1c;">48h+ (SLA Breach):</strong> ' + agingCounts['48h+'] + '</span>' +
            '</div>' +
            (chHtmlChips ? '<div style="margin-top:8px;">' + chHtmlChips + '</div>' : '') +
          '</div>' +

          '<div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#1e3a8a;margin-bottom:8px;">Per-Agent Daily Breakdown by Disposition (' + esc(dateKey) + ')</div>' +
          '<table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;margin-bottom:16px;">' +
            '<thead><tr style="background:#f1f5f9;color:#334155;border-bottom:2px solid #cbd5e1;"><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Agent</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Touched</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Scheduled</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Follow-Up</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Unres.</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Future</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Rate (AHT)</th></tr></thead>' +
            '<tbody>' + dailyAgentHtmlRows + '</tbody>' +
          '</table>' +

          (priorityAgingRows.length
            ? '<div style="background:#fffbeb;border:1px solid #fcd34d;border-left:4px solid #f59e0b;border-radius:8px;padding:11px 14px;margin-bottom:16px;">' +
                '<div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#92400e;margin-bottom:8px;">Priority Attention: Unresolved &amp; 48h+ Aging Jobs (' + priorityAgingRows.length + ')</div>' +
                '<table style="width:100%;border-collapse:collapse;font-size:12px;background:#ffffff;border:1px solid #fde68a;border-radius:6px;overflow:hidden;">' +
                  '<thead><tr style="background:#fef3c7;color:#78350f;"><th style="padding:7px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Job #</th><th style="padding:7px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Status / Age</th><th style="padding:7px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Disposition</th><th style="padding:7px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Channel</th></tr></thead>' +
                  '<tbody>' + prioHtmlRows + '</tbody>' +
                '</table>' +
              '</div>'
            : '') +

          '<div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#1e3a8a;margin-bottom:8px;">Running Weekly Summary (Week of ' + esc(wkStartKey) + ' &ndash; ' + esc(wkEndKey) + ')</div>' +
          '<table style="width:100%;border-collapse:collapse;font-size:12px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">' +
            '<thead><tr style="background:#f1f5f9;color:#334155;border-bottom:2px solid #cbd5e1;"><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Date</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Touched</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Scheduled</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Follow-Up</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Unres.</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Future</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Rate (AHT)</th><th style="padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase;">Details</th></tr></thead>' +
            '<tbody>' + weeklyHtmlRows + weeklyFooterHtml + '</tbody>' +
          '</table>' +
        '</div>' +

        '<div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:12px 24px;font-size:11px;color:#64748b;text-align:center;">' +
          'Prepared automatically by <strong>Solari Staffing ERP &bull; Final Inspection Operations Reporting</strong> &bull; Recipients: ' + esc(recipients.join(', ')) +
        '</div>' +
      '</div>';

    return {
      workflowId: 'ipermit-final-inspection',
      dateKey: dateKey,
      weekStartKey: wkStartKey,
      weekEndKey: wkEndKey,
      timezone: tz,
      recipients: recipients,
      totalToday: dayItems.length,
      scheduledCount: schedRows.length,
      conversionPct: conversionPct,
      followUpCount: fuRows.length,
      unresolvedCount: unresRows.length,
      futureDatedCount: futureRows.length,
      agingCounts: agingCounts,
      agingBreachCount: agingCounts['48h+'],
      dayAvgAht: dayAhtStats.avgSec,
      dayMedianHt: dayAhtStats.medianSec,
      dayAvgPerHr: dayAvgPerHr,
      weekAvgPerHr: weekAvgPerHr,
      dailyAgentBreakdown: dailyAgentBreakdown,
      wtdAgentBreakdown: wtdAgentBreakdown,
      attendanceRows: attendanceRows,
      weeklyDailyRows: weeklyDailyRows,
      weekDetailsUrl: fiWeekDetailsUrl,
      priorityAgingRows: priorityAgingRows,
      reportFormatVersion: 3,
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
    var tz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz);
    var clientSafe = Boolean(repUi.clientSafeMode);
    var ahtStats = computeAhtStats(rows, repUi.excludeOutliers);
    var itemsPerHr = computeAvgInvoicesPerHour(rows, tz);

    if (repUi.selectedWfId === 'ipermit-final-inspection') {
      var sc = rows.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
      var fu = rows.filter(function (r) { return r.coreStatus === 'Follow-Up'; }).length;
      var un = rows.filter(function (r) { return r.coreStatus === 'Unresolved'; }).length;
      var fd = rows.filter(function (r) { return r.coreStatus === 'Future Dated'; }).length;
      var conv = rows.length ? ((sc / rows.length) * 100).toFixed(1) + '%' : '0.0%';
      var nowMs = Solari.Time.now();
      var ag0 = 0, ag24 = 0, ag48 = 0;
      rows.forEach(function (r) {
        if (r.followUpResolved) return;
        if (r.coreStatus !== 'Follow-Up' && r.coreStatus !== 'Unresolved') return;
        var bk = getFiAgingBucket(r, nowMs);
        if (bk === '0-24h') ag0++;
        else if (bk === '24-48h') ag24++;
        else ag48++;
      });
      var chCounts = {};
      rows.forEach(function (r) {
        var ch = r.schedulingChannel || 'Portal Scheduling';
        chCounts[ch] = (chCounts[ch] || 0) + 1;
      });
      var fiLines = [
        client + ' · Final Inspection Report (' + todayKey + ')' + (clientSafe ? ' [Client-Safe]' : ''),
        '============================================================',
        'Summary KPIs:',
        '- Total Touched: ' + rows.length,
        '- Scheduled: ' + sc + ' (Conversion Rate: ' + conv + ')',
        '- Follow-Up: ' + fu,
        '- Unresolved: ' + un,
        '- Future Dated: ' + fd,
        '- Jobs / Hr: ' + itemsPerHr,
        '- AHT: ' + (ahtStats.avgSec ? ahtStats.avgSec + 's' : 'N/A') + ' | Median HT: ' + (ahtStats.medianSec ? ahtStats.medianSec + 's' : 'N/A') + (repUi.excludeOutliers ? ' (outliers excluded)' : ''),
        '',
        'Open Follow-Up / Unresolved Aging Buckets:',
        '  • 0-24h (On Track): ' + ag0,
        '  • 24-48h (SLA Watch): ' + ag24,
        '  • 48h+ (SLA Breach): ' + ag48,
        '',
        'Scheduling Channel Mix:'
      ];
      Object.keys(chCounts).sort(function (a, b) { return chCounts[b] - chCounts[a]; }).forEach(function (ch) {
        fiLines.push('  • ' + ch + ': ' + chCounts[ch]);
      });
      return fiLines.join('\n');
    }

    if (repUi.selectedWfId === 'All') {
      var doneAll = rows.filter(isTxCompletedOrScheduled).length;
      var wfMap = {};
      rows.forEach(function (r) {
        var wn = r.workflowName || r.workflowId;
        if (!wfMap[wn]) wfMap[wn] = [];
        wfMap[wn].push(r);
      });
      var allLines = [
        client + ' · Cross-Workflow Production Summary (' + todayKey + ')' + (clientSafe ? ' [Client-Safe]' : ''),
        '============================================================',
        'Summary KPIs:',
        '- Total Production Outputs: ' + rows.length,
        '- Completed / Scheduled: ' + doneAll + ' (' + (rows.length ? Math.round((doneAll / rows.length) * 100) : 0) + '%)',
        '- Avg Items / Hr: ' + itemsPerHr,
        '- AHT: ' + (ahtStats.avgSec ? ahtStats.avgSec + 's' : 'N/A') + ' | Median HT: ' + (ahtStats.medianSec ? ahtStats.medianSec + 's' : 'N/A'),
        '',
        'Workflow Breakdown:'
      ];
      Object.keys(wfMap).sort().forEach(function (wn) {
        var list = wfMap[wn];
        var dCnt = list.filter(isTxCompletedOrScheduled).length;
        var st = computeAhtStats(list, repUi.excludeOutliers);
        var iph = computeAvgInvoicesPerHour(list, tz);
        allLines.push('  • ' + wn + ': ' + list.length + ' total | ' + dCnt + ' done/sched (' + (list.length ? Math.round((dCnt / list.length) * 100) : 0) + '%) | AHT: ' + (st.avgSec ? st.avgSec + 's' : 'N/A') + ' | ' + iph + '/hr');
      });
      return allLines.join('\n');
    }

    var completed = rows.filter(function (r) { return isCompletedDisposition(r.status); }).length;
    var onHold = rows.filter(function (r) { return r.status === 'On Hold'; }).length;
    var flaggedRows = rows.filter(function (r) { return r.needsReview; });
    var breakdown = buildCompanyBreakdown(rows).slice(0, 12);
    var avgAht = repUi.excludeOutliers ? ahtStats.avgSec : computeAhtAvg(rows);

    var lines = [
      client + ' · ' + wfLabel + ' Client Production Report (' + todayKey + ')' + (clientSafe ? ' [Client-Safe]' : ''),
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
    var clientSafe = Boolean(repUi.clientSafeMode);
    var clientTag = repUi.selectedClient === 'All' ? 'All-Clients' : repUi.selectedClient;
    var wfTag = repUi.selectedWfId === 'All' ? 'All-Workflows' : repUi.selectedWfId;

    if (repUi.selectedWfId === 'ipermit-final-inspection') {
      var fiHeaders = ['Id', 'Client', 'Workflow'];
      if (!clientSafe) fiHeaders.push('Agent');
      fiHeaders = fiHeaders.concat(['Completed Date', 'Job #', 'Core Status', 'Disposition', 'Scheduling Channel', 'Inspection Type', 'Job Source', 'Target / Scheduled Date', 'Municipality', 'AHT (s)', 'Outlier Flag', 'Notes']);
      return {
        client: clientTag,
        workflow: wfTag,
        headers: fiHeaders,
        rows: rows.map(function (r) {
          var row = [r.instanceId || r.id, r.clientName, r.workflowName];
          if (!clientSafe) row.push(r.agentName);
          return row.concat([
            r.isoCompletedDate || r.dateUs,
            r.refNumber,
            r.coreStatus || r.status,
            r.disposition || r.status,
            r.schedulingChannel || '',
            r.inspectionType || '',
            r.jobSource || '',
            r.targetDate || '',
            r.company || '',
            r.handlingSec || 0,
            r.isOutlier ? 'Yes' : 'No',
            r.notes || ''
          ]);
        })
      };
    }

    if (repUi.selectedWfId === 'All') {
      var allHeaders = ['Id', 'Client', 'Workflow'];
      if (!clientSafe) allHeaders.push('Agent');
      allHeaders = allHeaders.concat(['Date', 'Job / Ref #', 'Company / Municipality', 'Status', 'Disposition', 'Scheduling Channel', 'Target / Scheduled Date', 'AHT (s)', 'Outlier Flag', 'Notes']);
      return {
        client: clientTag,
        workflow: wfTag,
        headers: allHeaders,
        rows: rows.map(function (r) {
          var row = [r.instanceId || r.id, r.clientName, r.workflowName];
          if (!clientSafe) row.push(r.agentName);
          return row.concat([
            r.dateUs,
            r.refNumber,
            r.company,
            r.coreStatus || r.status,
            r.disposition || r.status,
            r.schedulingChannel || '',
            r.targetDate || '',
            r.handlingSec || 0,
            r.isOutlier ? 'Yes' : 'No',
            r.notes || ''
          ]);
        })
      };
    }

    var invHeaders = ['Id', 'Client', 'Workflow'];
    if (!clientSafe) invHeaders.push('Agent');
    invHeaders = invHeaders.concat(['Tracker Date', 'Job ID / Ref #', 'QB Invoice #', 'Company / Account', 'Status', 'Needs Review', 'Review Note', 'Fee Flag', 'AHT (s)', 'Outlier Flag', 'Notes']);
    return {
      client: clientTag,
      workflow: wfTag,
      headers: invHeaders,
      rows: rows.map(function (r) {
        var row = [r.instanceId || r.id, r.clientName, r.workflowName];
        if (!clientSafe) row.push(r.agentName);
        return row.concat([
          r.dateUs,
          r.refNumber,
          r.secondaryRef || '',
          r.company,
          r.status,
          r.needsReview ? 'Yes' : 'No',
          r.reviewNote || '',
          r.feeFlag,
          r.handlingSec || 0,
          r.isOutlier ? 'Yes' : 'No',
          r.notes || ''
        ]);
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
    var tz = state.selectedTimezone || DEFAULT_REPORT_TZ;
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz);
    var clientSafe = Boolean(repUi.clientSafeMode);
    var isFi = repUi.selectedWfId === 'ipermit-final-inspection';
    var isInv = repUi.selectedWfId === 'ipermit-invoice';
    var ahtStats = computeAhtStats(rows, repUi.excludeOutliers);
    var avgAht = repUi.excludeOutliers ? ahtStats.avgSec : computeAhtAvg(rows);
    var eod = isInv ? buildEodReport(state) : null;

    var kpiHtml = '';
    var headHtml = '';
    var tableRows = '';

    if (isFi) {
      var sc = rows.filter(function (r) { return r.coreStatus === 'Scheduled'; }).length;
      var fu = rows.filter(function (r) { return r.coreStatus === 'Follow-Up'; }).length;
      var un = rows.filter(function (r) { return r.coreStatus === 'Unresolved'; }).length;
      var fd = rows.filter(function (r) { return r.coreStatus === 'Future Dated'; }).length;
      var conv = rows.length ? ((sc / rows.length) * 100).toFixed(1) + '%' : '0.0%';
      kpiHtml =
        '<div class="kpi"><div style="font-size:10px;font-weight:800;color:#64748b;">TOTAL TOUCHED</div><div style="font-size:22px;font-weight:800;">' + rows.length + '</div></div>' +
        '<div class="kpi" style="border-top-color:#059669;background:#ecfdf5;"><div style="font-size:10px;font-weight:800;color:#065f46;">SCHEDULED (CONV %)</div><div style="font-size:22px;font-weight:800;color:#047857;">' + sc + ' <span style="font-size:12px;">(' + conv + ')</span></div></div>' +
        '<div class="kpi" style="border-top-color:#d97706;background:#fffbeb;"><div style="font-size:10px;font-weight:800;color:#92400e;">FOLLOW-UP / FUTURE</div><div style="font-size:22px;font-weight:800;color:#b45309;">' + fu + ' / ' + fd + '</div></div>' +
        '<div class="kpi" style="border-top-color:#dc2626;background:#fef2f2;"><div style="font-size:10px;font-weight:800;color:#991b1b;">UNRESOLVED</div><div style="font-size:22px;font-weight:800;color:#b91c1c;">' + un + '</div></div>';
      headHtml = '<tr><th>Job #</th><th>Core Status</th><th>Disposition</th><th>Channel</th><th>Target Date</th>' + (clientSafe ? '' : '<th>Specialist</th>') + '<th>AHT</th><th>Notes</th></tr>';
      tableRows = rows.slice(0, 250).map(function (r, idx) {
        var bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
        return '<tr style="background:' + bg + ';">' +
          '<td style="font-family:Consolas,monospace;font-weight:700;">#' + esc(r.refNumber) + '</td>' +
          '<td><strong>' + esc(r.coreStatus) + '</strong></td>' +
          '<td>' + esc(r.disposition) + '</td>' +
          '<td>' + esc(r.schedulingChannel || '—') + '</td>' +
          '<td>' + esc(r.targetDate || '—') + '</td>' +
          (clientSafe ? '' : '<td>' + esc(r.agentName) + '</td>') +
          '<td>' + (r.handlingSec ? (r.handlingSec + 's') : '—') + '</td>' +
          '<td>' + esc(r.notes || '—') + '</td>' +
        '</tr>';
      }).join('');
    } else {
      var doneCnt = rows.filter(isTxCompletedOrScheduled).length;
      var onHoldCnt = rows.filter(function (r) { return r.status === 'On Hold' || r.coreStatus === 'Unresolved'; }).length;
      var flagged = rows.filter(function (r) { return r.needsReview; });
      var pct = rows.length ? Math.round((doneCnt / rows.length) * 100) : 0;
      kpiHtml =
        '<div class="kpi"><div style="font-size:10px;font-weight:800;color:#64748b;">TOTAL OUTPUTS</div><div style="font-size:22px;font-weight:800;">' + rows.length + '</div></div>' +
        '<div class="kpi" style="border-top-color:#059669;background:#ecfdf5;"><div style="font-size:10px;font-weight:800;color:#065f46;">' + (isInv ? 'INVOICED / DONE' : 'COMPLETED / SCHEDULED') + '</div><div style="font-size:22px;font-weight:800;color:#047857;">' + doneCnt + ' <span style="font-size:12px;">(' + pct + '%)</span></div></div>' +
        '<div class="kpi" style="border-top-color:#dc2626;background:#fef2f2;"><div style="font-size:10px;font-weight:800;color:#991b1b;">' + (isInv ? 'ON HOLD' : 'HOLD / UNRESOLVED') + '</div><div style="font-size:22px;font-weight:800;color:#b91c1c;">' + onHoldCnt + '</div></div>' +
        '<div class="kpi" style="border-top-color:#d97706;background:#fffbeb;"><div style="font-size:10px;font-weight:800;color:#92400e;">FLAGGED REVIEW</div><div style="font-size:22px;font-weight:800;color:#b45309;">' + flagged.length + '</div></div>';
      headHtml = '<tr><th>Job ID</th><th>' + (isInv ? 'Company / Account' : 'Workflow') + '</th><th>' + (isInv ? 'QB #' : 'Company / City') + '</th><th>Date</th>' + (clientSafe ? '' : '<th>Specialist</th>') + '<th>Status</th><th>AHT</th><th>Notes / Review</th></tr>';
      tableRows = rows.slice(0, 250).map(function (r, idx) {
        var bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
        var ok = isTxCompletedOrScheduled(r);
        var stColor = ok ? '#047857' : (r.status === 'On Hold' || r.coreStatus === 'Unresolved' ? '#b91c1c' : '#92400e');
        var stBg = ok ? '#ecfdf5' : (r.status === 'On Hold' || r.coreStatus === 'Unresolved' ? '#fef2f2' : '#fffbeb');
        return '<tr style="background:' + bg + ';">' +
          '<td style="font-family:Consolas,monospace;font-weight:700;">#' + esc(r.refNumber) + '</td>' +
          '<td><strong>' + esc(isInv ? r.company : r.workflowName) + '</strong></td>' +
          '<td style="font-family:Consolas,monospace;">' + esc(isInv ? (r.secondaryRef || '—') : (r.company || '—')) + '</td>' +
          '<td>' + esc(r.dateUs) + '</td>' +
          (clientSafe ? '' : '<td>' + esc(r.agentName) + '</td>') +
          '<td><span style="display:inline-block;padding:2px 7px;border-radius:999px;background:' + stBg + ';color:' + stColor + ';font-weight:700;font-size:10.5px;">' + esc(r.coreStatus || r.status) + '</span>' + (r.needsReview ? ' <span style="display:inline-block;padding:2px 6px;border-radius:999px;background:#fef3c7;color:#92400e;font-weight:700;font-size:10px;">FLAG</span>' : '') + '</td>' +
          '<td>' + (r.handlingSec ? (r.handlingSec + 's') : '—') + '</td>' +
          '<td>' + esc(r.reviewNote || r.notes || '—') + '</td>' +
        '</tr>';
      }).join('');
    }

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
        '<div class="hero"><div><div style="font-size:10px;letter-spacing:0.12em;text-transform:uppercase;color:#93c5fd;font-weight:700;">SOLARI STAFFING &bull; CLIENT ANALYTICS REPORT' + (clientSafe ? ' &bull; CLIENT-SAFE' : '') + '</div><h1 style="margin:4px 0;font-size:20px;">' + esc(client) + ' &mdash; ' + esc(wfName) + '</h1><div style="font-size:12px;color:#cbd5e1;">Generated ' + esc(todayKey) + ' (' + esc(tz) + ')</div></div><div style="text-align:right;font-size:12px;color:#cbd5e1;"><strong>' + rows.length + '</strong> Total Records<br/>Avg AHT: <strong>' + (avgAht ? avgAht + 's' : 'N/A') + '</strong>' + (ahtStats.medianSec ? (' &bull; Med: <strong>' + ahtStats.medianSec + 's</strong>') : '') + '</div></div>' +
        '<div style="padding:20px 24px;">' +
          '<div class="kpis">' + kpiHtml + '</div>' +
          (isInv && eod && !clientSafe
            ? '<div class="shift"><strong>Attendance (' + esc(eod.agentName) + ' &mdash; ' + esc(eod.dateKey) + '):</strong> Clock In: <strong>' + esc(eod.clockInTime) + '</strong> &nbsp;|&nbsp; Clock Out: <strong>' + esc(eod.clockOutTime) + '</strong> &nbsp;|&nbsp; Net Worked: <strong>' + esc(eod.netWorkedLabel) + '</strong></div>'
            : '') +
          '<table><thead>' + headHtml + '</thead><tbody>' +
            (tableRows || '<tr><td colspan="' + (clientSafe ? 7 : 8) + '">No matching records.</td></tr>') +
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
      if (repUi.selectedWfId === 'ipermit-final-inspection' && repUi.subTab === 'businesses') {
        repUi.subTab = 'overview';
      }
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
      repUi.granularity = 'daily';
      repUi.excludeOutliers = false;
      repUi.clientSafeMode = false;
      repUi.fiStatusFilter = 'All';
      repUi.fiChannelFilter = 'All';
      repUi.fiSourceFilter = 'All';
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
      repUi.selectedTxIds = {};
    },
    toggleSelectTx: function (txId, checked) {
      if (!txId) return;
      repUi.selectedTxIds = repUi.selectedTxIds || {};
      if (checked) repUi.selectedTxIds[txId] = true;
      else delete repUi.selectedTxIds[txId];
    },
    setSelectTxIds: function (ids, checked) {
      repUi.selectedTxIds = repUi.selectedTxIds || {};
      (ids || []).forEach(function (id) {
        if (!id) return;
        if (checked) repUi.selectedTxIds[id] = true;
        else delete repUi.selectedTxIds[id];
      });
    },
    clearSelectedTx: function () { repUi.selectedTxIds = {}; },
    getSelectedTransactions: function (state) {
      var sel = repUi.selectedTxIds || {};
      return getFilteredTransactions(state).filter(function (tx) { return tx && sel[tx.id]; });
    },
    getFilteredTransactions: getFilteredTransactions,
    getUnifiedTransactions: getUnifiedTransactions,
    getWorkflowMetaLabel: function (wfId) {
      var w = wfId || repUi.selectedWfId || 'All';
      if (w === 'All') return 'All Workflows';
      var proj = (Solari.Store && Solari.Store.getProjectById) ? Solari.Store.getProjectById(w) : null;
      return (proj && proj.name) || w;
    },
    getUiState: function () { return Object.assign({}, repUi); },
    getPivotDrilldownRows: getPivotDrilldownRows,
    getTransactionById: getTransactionById,
    buildCompanyBreakdown: buildCompanyBreakdown,
    getBusinessInvoiceSummary: getBusinessInvoiceSummary,
    buildEodReport: buildEodReport,
    buildFinalInspectionEodReport: buildFinalInspectionEodReport,
    buildEmailDigest: buildEmailDigest,
    getExportDataset: getExportDataset,
    openPdfPrint: openClientReportPdfWindow,
    openEodPrintWindow: openEodPrintWindow
  };
})(window);
