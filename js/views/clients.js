(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var clientUi = {
    crmMode: 'kanban',
    billClient: 'All',
    billProject: 'All',
    billEmp: 'All',
    billRange: 'month',
    billMonth: '',
    billInvoiceClient: '',
    selectedWoId: null,
    profileSearch: '',
    profileFilter: 'All'
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatUsd(val) {
    return '$' + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function renderPipelineCrm(state) {
    var stages = state.crmStages || ['Lead In', 'Contact Made', 'Proposal Sent', 'Negotiation', 'Won', 'Lost'];
    var deals = state.crmDeals || [];
    var canManage = Solari.Store.hasPermission('manage_crm');
    var totalPipelineVal = deals.filter(function (d) { return d.stage !== 'Lost'; }).reduce(function (s, d) { return s + Number(d.value || 0); }, 0);
    var wonVal = deals.filter(function (d) { return d.stage === 'Won'; }).reduce(function (s, d) { return s + Number(d.value || 0); }, 0);

    var headerHtml =
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Client Management · Pipeline CRM</h1>' +
          '<p class="page-subtitle">Visual deal pipeline with drag-and-drop stages, expected close dates, and activity tracking</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
          '<div class="am-tabs">' +
            '<button type="button" class="am-tab' + (clientUi.crmMode === 'kanban' ? ' active' : '') + '" data-action="crm-mode" data-mode="kanban">Kanban</button>' +
            '<button type="button" class="am-tab' + (clientUi.crmMode === 'list' ? ' active' : '') + '" data-action="crm-mode" data-mode="list">List View</button>' +
          '</div>' +
          (canManage ? '<button type="button" class="btn btn-secondary btn-sm" data-action="open-crm-stage-modal">+ Add Stage</button>' : '') +
          (canManage ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-crm-deal-modal">+ New Deal</button>' : '') +
        '</div>' +
      '</div>' +
      '<div class="grid-3">' +
        '<div class="card kpi-card"><div class="kpi-label">Active Pipeline Value</div><div class="kpi-value tabular">' + esc(formatUsd(totalPipelineVal)) + '</div><div class="kpi-meta">' + deals.length + ' total deals</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Closed Won</div><div class="kpi-value tabular">' + esc(formatUsd(wonVal)) + '</div><div class="kpi-meta">' + deals.filter(function (d) { return d.stage === 'Won'; }).length + ' won deals</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Pipeline Stages</div><div class="kpi-value tabular">' + stages.length + '</div><div class="kpi-meta">Drag cards between stages</div></div>' +
      '</div>';

    if (clientUi.crmMode === 'list') {
      var rowsHtml = deals.map(function (d) {
        var stageOpts = stages.map(function (st) {
          return '<option value="' + esc(st) + '"' + (st === d.stage ? ' selected' : '') + '>' + esc(st) + '</option>';
        }).join('');
        return '<tr>' +
          '<td><strong>' + esc(d.title) + '</strong></td>' +
          '<td>' + esc(d.client) + '</td>' +
          '<td class="tabular"><strong>' + esc(formatUsd(d.value)) + '</strong></td>' +
          '<td>' + (canManage
            ? '<select class="select" style="width:auto; padding:4px 8px;" data-action="crm-select-stage" data-deal-id="' + esc(d.id) + '">' + stageOpts + '</select>'
            : '<span class="status-pill status-billable">' + esc(d.stage) + '</span>') + '</td>' +
          '<td class="tabular">' + esc(d.closeDate) + '</td>' +
          '<td>' + esc(d.owner) + '</td>' +
          '<td><span class="status-pill status-in" style="font-size:11px;">' + esc(d.activity) + '</span></td>' +
        '</tr>';
      }).join('');
      return headerHtml + '<div class="card"><div class="table-wrap"><table><thead><tr><th>Deal</th><th>Client</th><th>Value</th><th>Stage</th><th>Expected Close</th><th>Owner</th><th>Activity</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div></div>';
    }

    var colsHtml = stages.map(function (stage) {
      var stageDeals = deals.filter(function (d) { return d.stage === stage; });
      var stageSum = stageDeals.reduce(function (s, d) { return s + Number(d.value || 0); }, 0);

      var cardsHtml = stageDeals.map(function (d) {
        return '<div class="kanban-card" draggable="' + (canManage ? 'true' : 'false') + '" data-deal-id="' + esc(d.id) + '">' +
          '<div style="font-weight:700; font-size:13px;">' + esc(d.title) + '</div>' +
          '<div style="font-size:12px; color:var(--text-secondary);">' + esc(d.client) + '</div>' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px;">' +
            '<strong class="tabular" style="color:var(--emerald); font-size:13px;">' + esc(formatUsd(d.value)) + '</strong>' +
            '<span class="tabular" style="font-size:11px; color:var(--text-muted);">' + esc(d.closeDate) + '</span>' +
          '</div>' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px; gap:6px;">' +
            '<span class="status-pill status-billable" style="padding:1px 7px; font-size:10.5px;">' + esc(d.activity) + '</span>' +
          '</div>' +
        '</div>';
      }).join('');

      return '<div class="kanban-col" data-crm-stage="' + esc(stage) + '">' +
        '<div class="kanban-col-head">' +
          '<div><strong style="font-size:13px;">' + esc(stage) + '</strong><div class="tabular" style="font-size:11.5px; color:var(--text-muted);">' + esc(formatUsd(stageSum)) + '</div></div>' +
          '<span class="status-pill status-out tabular">' + stageDeals.length + '</span>' +
        '</div>' +
        (cardsHtml || '<div style="font-size:12px; color:var(--text-muted); padding:12px 4px;">Drop deals here</div>') +
      '</div>';
    }).join('');

    return headerHtml + '<div class="kanban-board">' + colsHtml + '</div>';
  }

  function getWeekOfMondayKey(dateKey) {
    var parts = String(dateKey || '').split('-').map(Number);
    if (parts.length !== 3 || !parts[0]) return dateKey;
    var d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
    var wd = d.getUTCDay();
    var diffToMon = wd === 0 ? -6 : (1 - wd);
    d.setUTCDate(d.getUTCDate() + diffToMon);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }

  function shiftMonthKey(monthKey, delta) {
    var parts = String(monthKey || '2026-12').split('-').map(Number);
    var d = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1 + Number(delta || 0), 15, 12, 0, 0));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
  }

  function addDaysToDateKey(dateKey, days) {
    var parts = String(dateKey || '2026-12-01').split('-').map(Number);
    if (parts.length !== 3 || !parts[0]) return dateKey;
    var d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + Number(days || 0), 12, 0, 0));
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }

  function countWeekdaysInMonth(monthKey) {
    var parts = String(monthKey || '').split('-').map(Number);
    var y = parts[0] || 2026;
    var m = parts[1] || 1;
    var lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var count = 0;
    for (var day = 1; day <= lastDay; day++) {
      var wd = new Date(Date.UTC(y, m - 1, day, 12, 0, 0)).getUTCDay();
      if (wd >= 1 && wd <= 5) count++;
    }
    return count;
  }

  function getHolidaysInMonthList(state, monthKey) {
    var yr = Number(String(monthKey || '').slice(0, 4)) || 2026;
    var hMap = Solari.Store.getAllHolidaysMap ? Solari.Store.getAllHolidaysMap(yr) : {};
    return Object.keys(hMap).filter(function (k) {
      return k.indexOf(monthKey + '-') === 0;
    }).sort().map(function (k) {
      return { dateKey: k, name: hMap[k] };
    });
  }

  function formatMonthWeekHeader(weekOfMondayKey, monthKey) {
    var mParts = String(monthKey || '').split('-').map(Number);
    var mYear = mParts[0] || 2026;
    var mNum = mParts[1] || 1;
    var lastDay = new Date(Date.UTC(mYear, mNum, 0)).getUTCDate();
    var covStart = monthKey + '-01';
    var covEnd = monthKey + '-' + String(lastDay).padStart(2, '0');
    var monStart = String(weekOfMondayKey || covStart);
    var sunEnd = addDaysToDateKey(monStart, 6);
    var dispStart = monStart < covStart ? covStart : monStart;
    var dispEnd = sunEnd > covEnd ? covEnd : sunEnd;
    var toMmDd = function (dk) {
      var p = String(dk || '').split('-');
      return p.length === 3 ? (p[1] + '/' + p[2]) : dk;
    };
    var shortLabel = dispStart === dispEnd ? toMmDd(dispStart) : (toMmDd(dispStart) + '–' + toMmDd(dispEnd));
    var tooltip = 'Mon ' + toMmDd(monStart) + '–' + toMmDd(sunEnd) + (dispStart !== monStart || dispEnd !== sunEnd ? (' · Calendar month ' + shortLabel) : '');
    return {
      weekOf: monStart,
      start: dispStart,
      end: dispEnd,
      short: shortLabel,
      tooltip: tooltip
    };
  }

  function normalizeWorkflowMatchKey(name) {
    var s = String(name || '').toLowerCase().trim();
    if (!s) return '';
    if (s.indexOf('final') !== -1 && s.indexOf('inspect') !== -1) return 'final inspection';
    if (s.indexOf('mailing') !== -1 || s.indexOf('mail ') !== -1) return 'mailing';
    if (s.indexOf('permit') !== -1) return 'permit application';
    if (s.indexOf('audit') !== -1) return 'auditing';
    if (s.indexOf('invoice') !== -1 || s.indexOf('invoicing') !== -1) return 'invoice';
    return s.replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function computeMonthActualCore(state, monthKey, targetClient) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var mParts = String(monthKey || '').split('-').map(Number);
    var mYear = mParts[0] || 2026;
    var mNum = mParts[1] || 1;
    var monthLabel = monthNames[(mNum - 1 + 12) % 12] || monthKey;
    var lastDay = new Date(Date.UTC(mYear, mNum, 0)).getUTCDate();
    var coverageStart = String(monthKey || '2026-01') + '-01';
    var coverageEnd = String(monthKey || '2026-01') + '-' + String(lastDay).padStart(2, '0');
    var coverageRangeLabel = coverageStart + ' to ' + coverageEnd;

    var weekSet = {};
    var workflowMap = {};
    var empMonthlyMap = {};
    var detailBucket = {};

    var otMap = Solari.Time.computeShiftOvertimeMap
      ? Solari.Time.computeShiftOvertimeMap(state.shifts || [], state.employees || [], tz, now)
      : {};
    var approvedOtHrsByEmpWeek = {};

    (state.shifts || []).forEach(function (sh) {
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      // Strict calendar-month scoping: shifts outside monthKey are excluded
      if (dk.slice(0, 7) !== monthKey) return;
      var emp = (state.employees || []).find(function (e) { return e.id === sh.employeeId; }) || {
        id: sh.employeeId,
        employeeId: sh.employeeId,
        name: sh.employeeId,
        role: 'Specialist',
        department: 'Delivery',
        hourlyRate: 0
      };
      // Auto-billability & Training/Start Date proration
      if (Solari.Time.isEmployeeAutoBillable && !Solari.Time.isEmployeeAutoBillable(emp)) return;
      var effStart = Solari.Time.getEmployeeEffectiveStartDate ? Solari.Time.getEmployeeEffectiveStartDate(emp) : '';
      if (effStart && dk < effStart) return;

      var oi = otMap[sh.id] || null;
      var m = oi ? oi.metrics : Solari.Time.getShiftMetrics(sh, now);
      var weekOf = getWeekOfMondayKey(dk);
      if (oi && oi.otStatus === 'Approved' && oi.approvedOtMs > 0) {
        var otKey = emp.id + '::' + weekOf;
        approvedOtHrsByEmpWeek[otKey] = (approvedOtHrsByEmpWeek[otKey] || 0) + (oi.approvedOtMs / 3600000);
      }
      var effBillTargetMs = oi ? (oi.effectiveBillableMs || 0) : (m.billableMs || 0);
      var shCapScale = (m.rawBillableMs > 0 && effBillTargetMs < m.rawBillableMs) ? (effBillTargetMs / m.rawBillableMs) : 1;
      var shRegRatio = (oi && effBillTargetMs > 0)
        ? Math.min(1, Math.max(0, (oi.regularBillableMs || 0) / effBillTargetMs))
        : 1;
      var shOtRatio = Math.max(0, 1 - shRegRatio);
      var shWfBucket = {};

      (sh.segments || []).forEach(function (seg) {
        if (!seg.billable) return;
        var proj = Solari.Store.getProjectById(seg.projectId);
        if (!proj || (targetClient && targetClient !== 'All' && proj.client !== targetClient)) return;
        if (Solari.Store.isSolariManagementWorkflow && Solari.Store.isSolariManagementWorkflow(proj)) return;

        var sEnd = seg.endMs || sh.clockOutMs || now;
        var segDur = Math.max(0, sEnd - seg.startMs);
        if (m.grossMs > 0 && m.unpaidBreakMs > 0) {
          segDur = segDur * (m.netWorkedMs / m.grossMs);
        }
        segDur = segDur * shCapScale;
        var hrs = segDur / 3600000;
        if (hrs <= 0) return;

        var fallbackRate = Number(emp.billableRate !== undefined ? emp.billableRate : emp.hourlyRate) || Number(seg.rate) || 0;
        var rate = Solari.Store.getEffectiveWorkflowRate
          ? Solari.Store.getEffectiveWorkflowRate(seg.projectId, fallbackRate)
          : (Number(proj.rate) || fallbackRate);

        if (!shWfBucket[proj.name]) {
          shWfBucket[proj.name] = { proj: proj, origHrs: 0, rate: rate };
        }
        shWfBucket[proj.name].origHrs += hrs;
      });

      Object.keys(shWfBucket).forEach(function (wfName) {
        var b = shWfBucket[wfName];
        var proj = b.proj;
        var origHrs = b.origHrs;
        var ovRec = sh.workflowHourOverrides && sh.workflowHourOverrides[wfName];
        var hasOv = Boolean(ovRec && typeof ovRec.hours === 'number' && isFinite(ovRec.hours) && ovRec.hours >= 0);
        var hrs = hasOv ? ovRec.hours : origHrs;
        var segRegHrs = hrs * shRegRatio;
        var segOtHrs = hrs * shOtRatio;
        var rate = b.rate;

        weekSet[weekOf] = true;
        if (!workflowMap[wfName]) {
          workflowMap[wfName] = {
            name: wfName,
            client: proj.client,
            rate: rate,
            contractedFtes: Number(proj.contractedFtes) || 0,
            empSet: {},
            fteCount: 0,
            weeks: {},
            weekDetails: {},
            shiftEntries: [],
            totalActualHours: 0,
            totalRegularHours: 0,
            totalOtHours: 0,
            totalAuthorizedHours: 0,
            amountUsd: 0
          };
        }
        workflowMap[wfName].empSet[emp.id] = true;
        workflowMap[wfName].totalActualHours += hrs;
        workflowMap[wfName].shiftEntries.push({
          shiftId: sh.id,
          employeeId: emp.id,
          employeeName: emp.name,
          dateKey: dk,
          clockInMs: sh.clockInMs,
          clockOutMs: sh.clockOutMs,
          originalHours: origHrs,
          effectiveHours: hrs,
          regHours: segRegHrs,
          otHours: segOtHrs,
          overrideRecord: hasOv ? ovRec : null,
          rate: rate,
          approvalStatus: sh.approvalStatus || 'Pending'
        });

        if (!empMonthlyMap[emp.id]) {
          empMonthlyMap[emp.id] = {
            employeeId: emp.id,
            employeeCode: emp.employeeId || emp.id,
            name: emp.name,
            role: emp.role || 'Specialist',
            department: emp.department || 'Delivery',
            primaryClient: proj.client,
            actualHours: 0,
            authorizedHours: 0,
            regularHours: 0,
            otHours: 0,
            excessHours: 0,
            excessApproved: false,
            excessRecord: null,
            weightedRateSum: 0,
            authorizedAmount: 0,
            weeklyMap: {}
          };
        }
        empMonthlyMap[emp.id].actualHours += hrs;
        empMonthlyMap[emp.id].weightedRateSum += hrs * rate;
        if (!empMonthlyMap[emp.id].weeklyMap[weekOf]) {
          empMonthlyMap[emp.id].weeklyMap[weekOf] = {
            weekOf: weekOf,
            actualHours: 0,
            rawRegHours: 0,
            rawOtHours: 0,
            weightedRateSum: 0,
            excessHours: 0,
            excessApproved: false,
            excessRecord: null,
            authorizedHours: 0,
            regAuthorizedHours: 0,
            otAuthorizedHours: 0
          };
        }
        empMonthlyMap[emp.id].weeklyMap[weekOf].actualHours += hrs;
        empMonthlyMap[emp.id].weeklyMap[weekOf].rawRegHours += segRegHrs;
        empMonthlyMap[emp.id].weeklyMap[weekOf].rawOtHours += segOtHrs;
        empMonthlyMap[emp.id].weeklyMap[weekOf].weightedRateSum += hrs * rate;

        var bKey = emp.id + '::' + wfName + '::' + weekOf;
        if (!detailBucket[bKey]) {
          detailBucket[bKey] = {
            employeeId: emp.id,
            employeeCode: emp.employeeId || emp.id,
            name: emp.name,
            workflow: wfName,
            client: proj.client,
            role: emp.role || 'Specialist',
            department: emp.department || wfName,
            weekOf: weekOf,
            monthLabel: monthLabel,
            rawRegHrs: 0,
            rawOtHrs: 0,
            regHrs: 0,
            otHrs: 0,
            slHrs: 0,
            ptoHrs: 0,
            totalHrs: 0,
            rate: rate
          };
        }
        detailBucket[bKey].rawRegHrs += segRegHrs;
        detailBucket[bKey].rawOtHrs += segOtHrs;
        detailBucket[bKey].totalHrs += hrs;
      });
    });

    var excessApprovals = state.excessHourApprovals || {};
    var pendingExcessCount = 0;
    var empWeekSplitMap = {};
    var empCaps = Object.keys(empMonthlyMap).map(function (empId) {
      var u = empMonthlyMap[empId];
      var wkKeys = Object.keys(u.weeklyMap || {}).sort();
      var empMonthRec = excessApprovals[monthKey + '::' + empId] || null;
      var totalExcess = 0;
      var totalAuth = 0;
      var totalRegAuth = 0;
      var totalOtAuth = 0;
      var totalAuthAmt = 0;
      var anyUnapprovedExcess = false;
      var allExcessApproved = true;
      var maxWkHrs = 0;
      var lastExRec = empMonthRec;
      var overWeekKey = '';

      u.weeklyBreakdown = wkKeys.map(function (wk) {
        var w = u.weeklyMap[wk];
        var wkExRec = excessApprovals[monthKey + '::' + empId + '::' + wk] || empMonthRec || null;
        var approvedOtWkHrs = approvedOtHrsByEmpWeek[empId + '::' + wk] || 0;
        var allowedCapWithApprovedOt = 40 + approvedOtWkHrs;
        w.excessHours = Math.max(0, w.actualHours - 40);
        w.approvedOtHours = Math.round(approvedOtWkHrs * 100) / 100;
        w.excessApproved = Boolean((wkExRec && wkExRec.status === 'Approved') || (w.excessHours > 0 && w.actualHours <= allowedCapWithApprovedOt + 0.01));
        w.excessRecord = wkExRec || (approvedOtWkHrs > 0 ? { status: 'Approved', approvedBy: 'OT Approved' } : null);
        w.authorizedHours = (w.excessHours > 0 && !w.excessApproved)
          ? Math.min(w.actualHours, allowedCapWithApprovedOt)
          : w.actualHours;
        // Split authorized weekly hours into Regular (capped at 40h & raw regular share) vs OT
        w.regAuthorizedHours = Math.min(w.authorizedHours, Math.min(40, w.rawRegHours));
        w.otAuthorizedHours = Math.max(0, w.authorizedHours - w.regAuthorizedHours);
        if (w.actualHours > maxWkHrs) maxWkHrs = w.actualHours;
        if (w.excessHours > 0.001) {
          overWeekKey = overWeekKey || wk;
          if (!w.excessApproved) anyUnapprovedExcess = true;
        }
        if (wkExRec) lastExRec = wkExRec;
        var wkRate = w.actualHours > 0 ? (w.weightedRateSum / w.actualHours) : 0;
        totalExcess += w.excessHours;
        totalAuth += w.authorizedHours;
        totalRegAuth += w.regAuthorizedHours;
        totalOtAuth += w.otAuthorizedHours;
        totalAuthAmt += w.authorizedHours * wkRate;
        empWeekSplitMap[empId + '::' + wk] = {
          ratio: w.actualHours > 0 ? (w.authorizedHours / w.actualHours) : 1,
          rawTotal: w.actualHours,
          rawReg: w.rawRegHours,
          rawOt: w.rawOtHours,
          regAuth: w.regAuthorizedHours,
          otAuth: w.otAuthorizedHours
        };
        return w;
      });
      if (anyUnapprovedExcess) {
        pendingExcessCount++;
        allExcessApproved = false;
      } else if (totalExcess <= 0.001) {
        allExcessApproved = false;
      }

      u.weeksWorked = wkKeys.length;
      u.weeklyCapTotal = wkKeys.length * 40;
      u.maxWeekHours = maxWkHrs;
      u.overWeekKey = overWeekKey;
      u.excessHours = totalExcess;
      u.excessApproved = allExcessApproved;
      u.excessRecord = lastExRec;
      u.authorizedHours = totalAuth;
      u.regularHours = totalRegAuth;
      u.otHours = totalOtAuth;
      var avgRate = u.actualHours > 0 ? (u.weightedRateSum / u.actualHours) : 0;
      u.avgRate = avgRate;
      u.authorizedAmount = totalAuthAmt;
      return u;
    }).sort(function (a, b) { return b.actualHours - a.actualHours; });

    var groupMap = {};
    var detailRows = Object.keys(detailBucket).map(function (k) {
      var row = detailBucket[k];
      var split = empWeekSplitMap[row.employeeId + '::' + row.weekOf];
      if (split) {
        var regShare = split.rawReg > 0.0001
          ? (row.rawRegHrs / split.rawReg)
          : (split.rawTotal > 0.0001 ? (row.totalHrs / split.rawTotal) : 0);
        var otShare = split.rawOt > 0.0001
          ? (row.rawOtHrs / split.rawOt)
          : (split.rawTotal > 0.0001 ? (row.totalHrs / split.rawTotal) : 0);
        row.regHrs = split.regAuth * regShare;
        row.otHrs = split.otAuth * otShare;
        row.authorizedHrs = row.regHrs + row.otHrs;
      } else {
        row.regHrs = row.rawRegHrs;
        row.otHrs = row.rawOtHrs;
        row.authorizedHrs = row.totalHrs;
      }
      row.amountUsd = row.authorizedHrs * row.rate;

      var wf = workflowMap[row.workflow];
      if (wf) {
        wf.weeks[row.weekOf] = (wf.weeks[row.weekOf] || 0) + row.authorizedHrs;
        if (!wf.weekDetails[row.weekOf]) {
          wf.weekDetails[row.weekOf] = { regHrs: 0, otHrs: 0, totalHrs: 0 };
        }
        wf.weekDetails[row.weekOf].regHrs += row.regHrs;
        wf.weekDetails[row.weekOf].otHrs += row.otHrs;
        wf.weekDetails[row.weekOf].totalHrs += row.authorizedHrs;
        wf.totalRegularHours += row.regHrs;
        wf.totalOtHours += row.otHrs;
        wf.totalAuthorizedHours += row.authorizedHrs;
        wf.amountUsd += row.amountUsd;
      }

      if (!groupMap[row.workflow]) {
        groupMap[row.workflow] = {
          workflow: row.workflow,
          department: row.workflow,
          client: row.client,
          rate: row.rate,
          fteCount: 0,
          weeks: {},
          regHrs: 0,
          otHrs: 0,
          totalHrs: 0,
          amountUsd: 0,
          agentsMap: {},
          agents: []
        };
      }
      var grp = groupMap[row.workflow];
      grp.weeks[row.weekOf] = (grp.weeks[row.weekOf] || 0) + row.authorizedHrs;
      grp.regHrs += row.regHrs;
      grp.otHrs += row.otHrs;
      grp.totalHrs += row.authorizedHrs;
      grp.amountUsd += row.amountUsd;

      if (!grp.agentsMap[row.employeeId]) {
        grp.agentsMap[row.employeeId] = {
          employeeId: row.employeeId,
          employeeCode: row.employeeCode,
          name: row.name,
          role: row.role,
          department: row.department,
          weeks: {},
          weekDetails: {},
          regHrs: 0,
          otHrs: 0,
          totalHrs: 0,
          rate: row.rate,
          amountUsd: 0
        };
      }
      var ag = grp.agentsMap[row.employeeId];
      ag.weeks[row.weekOf] = (ag.weeks[row.weekOf] || 0) + row.authorizedHrs;
      if (!ag.weekDetails[row.weekOf]) {
        ag.weekDetails[row.weekOf] = { regHrs: 0, otHrs: 0, totalHrs: 0 };
      }
      ag.weekDetails[row.weekOf].regHrs += row.regHrs;
      ag.weekDetails[row.weekOf].otHrs += row.otHrs;
      ag.weekDetails[row.weekOf].totalHrs += row.authorizedHrs;
      ag.regHrs += row.regHrs;
      ag.otHrs += row.otHrs;
      ag.totalHrs += row.authorizedHrs;
      ag.amountUsd += row.amountUsd;
      return row;
    }).sort(function (a, b) {
      return a.workflow.localeCompare(b.workflow) || a.weekOf.localeCompare(b.weekOf) || a.name.localeCompare(b.name);
    });

    var weeks = Object.keys(weekSet).sort();
    var weekLabels = {};
    weeks.forEach(function (wk) {
      weekLabels[wk] = formatMonthWeekHeader(wk, monthKey);
    });

    var workflows = Object.keys(workflowMap).sort().map(function (k) {
      var wf = workflowMap[k];
      wf.fteCount = Object.keys(wf.empSet || {}).length;
      delete wf.empSet;
      return wf;
    });
    var agentWorkflowGroups = Object.keys(groupMap).sort().map(function (k) {
      var g = groupMap[k];
      g.agents = Object.keys(g.agentsMap).map(function (aid) { return g.agentsMap[aid]; }).sort(function (a, b) {
        return a.name.localeCompare(b.name);
      });
      g.fteCount = g.agents.length;
      delete g.agentsMap;
      return g;
    });

    var totalActualHours = workflows.reduce(function (s, w) { return s + w.totalActualHours; }, 0);
    var totalRegularHours = workflows.reduce(function (s, w) { return s + w.totalRegularHours; }, 0);
    var totalOtHours = workflows.reduce(function (s, w) { return s + w.totalOtHours; }, 0);
    var totalAuthorizedHours = workflows.reduce(function (s, w) { return s + w.totalAuthorizedHours; }, 0);
    var actualInvoiceUsd = workflows.reduce(function (s, w) { return s + w.amountUsd; }, 0);

    return {
      monthKey: monthKey,
      monthLabel: monthLabel,
      coverageStart: coverageStart,
      coverageEnd: coverageEnd,
      coverageRangeLabel: coverageRangeLabel,
      weeks: weeks,
      weekLabels: weekLabels,
      workflows: workflows,
      agentWorkflowGroups: agentWorkflowGroups,
      empCaps: empCaps,
      detailRows: detailRows,
      pendingExcessCount: pendingExcessCount,
      totalActualHours: totalActualHours,
      totalRegularHours: totalRegularHours,
      totalOtHours: totalOtHours,
      totalAuthorizedHours: totalAuthorizedHours,
      actualInvoiceUsd: actualInvoiceUsd
    };
  }

  function buildDynamicAdvanceLines(state, monthKey, targetClient, actualCore) {
    var weekdays = countWeekdaysInMonth(monthKey);
    var hoursPerFte = weekdays * 8; // 40h/agent/wk
    var allProjs = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : [];
    var cliProjs = allProjs.filter(function (p) {
      return p && (!targetClient || targetClient === 'All' || p.client === targetClient) &&
        !(Solari.Store.isSolariManagementWorkflow && Solari.Store.isSolariManagementWorkflow(p));
    });
    var clientWos = (state.workorders || []).filter(function (w) {
      return w && (!targetClient || targetClient === 'All' || w.client === targetClient);
    });
    var woFteByRole = {};
    clientWos.forEach(function (w) {
      (w.staffRows || []).forEach(function (sr) {
        var nm = String(sr.role || sr.workflow || '').trim();
        if (nm) woFteByRole[nm.toLowerCase()] = (woFteByRole[nm.toLowerCase()] || 0) + (Number(sr.ftes) || 0);
      });
    });

    var lines = [];
    var seenNames = {};
    cliProjs.forEach(function (p) {
      var assignedCount = (state.employees || []).filter(function (e) {
        return e && e.status === 'Active' && (e.assignedClient === p.client) &&
          (e.assignedWorkflowId === p.id || e.assignedWorkflow === p.name || e.role === p.name);
      }).length;
      var woFtes = Number(p.contractedFtes) || Number(woFteByRole[String(p.name || '').toLowerCase()]) || 0;
      var ftes = Math.max(woFtes, assignedCount);
      if (ftes <= 0 && actualCore && actualCore.workflows) {
        var matchWf = actualCore.workflows.find(function (w) { return w.name === p.name; });
        if (matchWf && matchWf.shiftEntries) {
          var empSet = {};
          matchWf.shiftEntries.forEach(function (en) { if (en.employeeId) empSet[en.employeeId] = true; });
          ftes = Object.keys(empSet).length;
        }
      }
      if (ftes <= 0) return;
      var rate = Solari.Store.getEffectiveWorkflowRate ? Solari.Store.getEffectiveWorkflowRate(p.id, Number(p.rate) || 7.00) : (Number(p.rate) || 7.00);
      var regHrs = ftes * hoursPerFte;
      seenNames[p.name] = true;
      lines.push({
        name: p.name,
        ftes: ftes,
        regularHours: regHrs,
        otHours: 0,
        rate: rate,
        amountUsd: regHrs * rate
      });
    });

    if (!lines.length && actualCore && actualCore.workflows.length) {
      actualCore.workflows.forEach(function (wf) {
        if (seenNames[wf.name]) return;
        var empSet = {};
        (wf.shiftEntries || []).forEach(function (en) { if (en.employeeId) empSet[en.employeeId] = true; });
        var ftes = Math.max(1, Object.keys(empSet).length);
        var rate = Number(wf.rate) || 7.00;
        var regHrs = ftes * hoursPerFte;
        lines.push({
          name: wf.name,
          ftes: ftes,
          regularHours: regHrs,
          otHours: 0,
          rate: rate,
          amountUsd: regHrs * rate
        });
      });
    }
    return lines;
  }

  function computeMonthlyInvoiceData(state, monthKey, targetClient) {
    var actualCore = computeMonthActualCore(state, monthKey, targetClient);
    var clientKey = targetClient || 'All';
    var advMap = state.advanceInvoices || {};
    var advCfg = advMap[monthKey + '::' + clientKey] || null;
    var rawLines = (advCfg && Array.isArray(advCfg.staffLines) && advCfg.staffLines.length)
      ? advCfg.staffLines
      : buildDynamicAdvanceLines(state, monthKey, clientKey, actualCore);

    var advanceLines = rawLines.map(function (ln) {
      var ftes = Math.max(0, Number(ln.ftes) || 0);
      var reg = Number(ln.regularHours) || 0;
      var ot = Math.max(0, Number(ln.otHours) || 0);
      var rate = Number(ln.rate) || 0;
      return {
        name: ln.name,
        ftes: ftes,
        regularHours: reg,
        otHours: ot,
        rate: rate,
        amountUsd: (reg + ot) * rate
      };
    });

    var advanceRegularHours = advanceLines.reduce(function (s, l) { return s + l.regularHours; }, 0);
    var advanceOtHours = advanceLines.reduce(function (s, l) { return s + l.otHours; }, 0);
    var invoicedProjectedHours = advanceRegularHours + advanceOtHours;
    var grossProjectedUsd = advanceLines.reduce(function (s, l) { return s + l.amountUsd; }, 0);
    var totalActivePlacements = advanceLines.reduce(function (s, l) { return s + l.ftes; }, 0);
    var blendedAdvanceRate = invoicedProjectedHours > 0 ? (grossProjectedUsd / invoicedProjectedHours) : 7.00;

    // Build automatic per-workflow prior-month reconciliation (signed: + Additional Hours, - Credit)
    var prevMonthKey = shiftMonthKey(monthKey, -1);
    var prevActualCore = computeMonthActualCore(state, prevMonthKey, clientKey);
    var prevAdvCfg = advMap[prevMonthKey + '::' + clientKey] || null;
    var prevLines = (prevAdvCfg && Array.isArray(prevAdvCfg.staffLines) && prevAdvCfg.staffLines.length)
      ? prevAdvCfg.staffLines
      : buildDynamicAdvanceLines(state, prevMonthKey, clientKey, prevActualCore);
    var prevProjectedHours = prevLines.reduce(function (s, l) { return s + Number(l.regularHours || 0) + Number(l.otHours || 0); }, 0);
    var prevProjectedUsd = prevLines.reduce(function (s, l) { return s + (Number(l.regularHours || 0) + Number(l.otHours || 0)) * Number(l.rate || 0); }, 0);
    var prevBlendedRate = prevProjectedHours > 0 ? (prevProjectedUsd / prevProjectedHours) : blendedAdvanceRate;

    var autoAdjBucket = {};
    prevLines.forEach(function (ln, idx) {
      var nm = String(ln.name || '').trim();
      if (!nm) return;
      var mk = normalizeWorkflowMatchKey(nm) || ('line-' + idx);
      if (!autoAdjBucket[mk]) {
        autoAdjBucket[mk] = {
          id: 'auto-' + prevMonthKey + '-' + mk.replace(/\W+/g, '-'),
          serviceDescription: nm,
          priorBilledHours: 0,
          priorActualHours: 0,
          rate: Number(ln.rate) || prevBlendedRate,
          note: 'Auto-pulled from ' + prevMonthKey + ' billed vs. actual'
        };
      }
      autoAdjBucket[mk].priorBilledHours += Number(ln.regularHours || 0) + Number(ln.otHours || 0);
    });
    (prevActualCore.workflows || []).forEach(function (wf) {
      var mk = normalizeWorkflowMatchKey(wf.name) || wf.name.toLowerCase();
      if (!autoAdjBucket[mk]) {
        autoAdjBucket[mk] = {
          id: 'auto-' + prevMonthKey + '-' + mk.replace(/\W+/g, '-'),
          serviceDescription: wf.name,
          priorBilledHours: 0,
          priorActualHours: 0,
          rate: Number(wf.rate) || prevBlendedRate,
          note: 'Auto-pulled from ' + prevMonthKey + ' actuals'
        };
      }
      autoAdjBucket[mk].priorActualHours += Number(wf.totalAuthorizedHours || 0);
    });
    var autoPriorMonthAdjustments = Object.keys(autoAdjBucket).map(function (mk) {
      var r = autoAdjBucket[mk];
      var billed = Math.round(r.priorBilledHours * 100) / 100;
      var actual = Math.round(r.priorActualHours * 100) / 100;
      var diff = Math.round((actual - billed) * 100) / 100;
      return {
        id: r.id,
        serviceDescription: r.serviceDescription,
        priorBilledHours: billed,
        priorActualHours: actual,
        hoursDiff: diff,
        rate: r.rate,
        amountUsd: Math.round(diff * r.rate * 100) / 100,
        note: r.note
      };
    });

    var hasSavedAdjustments = Boolean(advCfg && Array.isArray(advCfg.priorMonthAdjustments));
    var hasLegacyCredit = Boolean(!hasSavedAdjustments && advCfg && typeof advCfg.projectCreditHours === 'number' && isFinite(advCfg.projectCreditHours));
    var priorMonthAdjustments = [];
    var adjustmentSource = 'none';

    if (hasSavedAdjustments) {
      adjustmentSource = 'saved';
      priorMonthAdjustments = advCfg.priorMonthAdjustments.map(function (row, idx) {
        var billed = Number(row.priorBilledHours) || 0;
        var actual = Number(row.priorActualHours) || 0;
        var diff = Math.round((actual - billed) * 100) / 100;
        var rate = Math.max(0, Number(row.rate) || 0);
        return {
          id: String(row.id || ('adj-' + idx)),
          serviceDescription: String(row.serviceDescription || row.workflow || 'Prior-Month Adjustment').trim(),
          priorBilledHours: billed,
          priorActualHours: actual,
          hoursDiff: diff,
          rate: rate,
          amountUsd: Math.round(diff * rate * 100) / 100,
          note: String(row.note || '').trim()
        };
      });
    } else if (hasLegacyCredit) {
      adjustmentSource = 'legacy';
      var legHrs = Number(advCfg.projectCreditHours) || 0;
      var legRate = (typeof advCfg.projectCreditRate === 'number' && advCfg.projectCreditRate > 0) ? Number(advCfg.projectCreditRate) : prevBlendedRate;
      if (Math.abs(legHrs) > 0.001) {
        priorMonthAdjustments = [{
          id: 'legacy-credit',
          serviceDescription: String(advCfg.projectCreditNote || 'Prior-Month Adjustment'),
          priorBilledHours: legHrs < 0 ? Math.abs(legHrs) : 0,
          priorActualHours: legHrs > 0 ? legHrs : 0,
          hoursDiff: legHrs,
          rate: legRate,
          amountUsd: Math.round(legHrs * legRate * 100) / 100,
          note: 'Legacy credit config — click Save Adjustments to itemize per workflow'
        }];
      }
    } else if (prevActualCore.totalActualHours > 0) {
      adjustmentSource = 'auto';
      priorMonthAdjustments = autoPriorMonthAdjustments.slice();
    }

    var adjustmentTotalBilledHours = Math.round(priorMonthAdjustments.reduce(function (s, r) { return s + r.priorBilledHours; }, 0) * 100) / 100;
    var adjustmentTotalActualHours = Math.round(priorMonthAdjustments.reduce(function (s, r) { return s + r.priorActualHours; }, 0) * 100) / 100;
    var appliedAdjustmentHours = Math.round(priorMonthAdjustments.reduce(function (s, r) { return s + r.hoursDiff; }, 0) * 100) / 100;
    var appliedAdjustmentUsd = Math.round(priorMonthAdjustments.reduce(function (s, r) { return s + r.amountUsd; }, 0) * 100) / 100;
    var appliedCreditHours = appliedAdjustmentHours;
    var appliedCreditRate = Math.abs(appliedAdjustmentHours) > 0.001
      ? Math.max(0, Math.round((appliedAdjustmentUsd / appliedAdjustmentHours) * 100) / 100)
      : prevBlendedRate;
    var appliedCreditUsd = appliedAdjustmentUsd;

    var netBilledHours = Math.max(0, invoicedProjectedHours + appliedAdjustmentHours);
    var totalAdvanceInvoiceUsd = Math.max(0, grossProjectedUsd + appliedAdjustmentUsd);

    // Reconciliation once actual hours are in for THIS month -> signed adjustment for NEXT billing
    var holidaysInMonth = getHolidaysInMonthList(state, monthKey);
    var varianceHours = invoicedProjectedHours - actualCore.totalAuthorizedHours;
    var nextMonthAdjustmentHours = actualCore.totalAuthorizedHours > 0
      ? Math.round((actualCore.totalAuthorizedHours - invoicedProjectedHours) * 100) / 100
      : 0;
    var nextMonthAdjustmentUsd = Math.round(nextMonthAdjustmentHours * blendedAdvanceRate * 100) / 100;
    var creditForNextBillingHours = (actualCore.totalAuthorizedHours > 0 && varianceHours > 0.005) ? varianceHours : 0;
    var creditForNextBillingUsd = creditForNextBillingHours * blendedAdvanceRate;
    var nextMonthKey = shiftMonthKey(monthKey, 1);

    var clientObj = (Solari.Store.getClients ? Solari.Store.getClients() : []).find(function (c) { return c.name === clientKey; }) || {};
    var appRec = (state.monthlyBillableApprovals || {})[monthKey + '::' + clientKey] || {};
    var defaultInvDate = shiftMonthKey(monthKey, -1) + '-25';
    var invoiceDate = (advCfg && advCfg.invoiceDate) || defaultInvDate;
    var paymentDueDate = (advCfg && advCfg.paymentDueDate) || addDaysToDateKey(invoiceDate, 30);

    var invoiceMeta = {
      invoiceNumber: (advCfg && advCfg.invoiceNumber) || appRec.invoiceNumber || ('IP-' + String(monthKey || '').replace(/-/g, '')),
      invoiceDate: invoiceDate,
      paymentDueDate: paymentDueDate,
      terms: (advCfg && advCfg.terms) || 'Net 30 (Month-Ahead 40h/agent/wk)',
      billToCompany: (advCfg && advCfg.billToCompany) || (clientKey === 'iPermit' ? 'iPermit USA' : (clientObj.name || clientKey)),
      attention: (advCfg && advCfg.attention) || (clientKey === 'iPermit' ? 'Senior VP of Operations / Kim Jacoby' : (clientObj.billingContact || clientObj.accountOwner || 'Accounts Payable')),
      address: (advCfg && advCfg.address) || (clientKey === 'iPermit' ? '31225 La Baya Drive, Suite 213, Westlake Village, CA 91362' : 'United States'),
      billingEmail: (advCfg && advCfg.billingEmail) || (clientKey === 'iPermit' ? 'meisenberg@ipermitusa.com' : (clientObj.billingContact || '')),
      projectCreditNote: (advCfg && advCfg.projectCreditNote) || ('US Holidays (' + holidaysInMonth.length + ') & Prior-Month Actual Variance Credit'),
      remittance: (advCfg && advCfg.remittance) || {
        beneficiary: 'SOLARI CALL CENTER MANAGEMENT SERVICES',
        bank: 'Wise US Inc, 108 W 13th St, Wilmington, DE, 19801, United States',
        account: '696207549721961',
        routing: '84009519',
        swift: 'TRWIUS35XXX',
        confirmEmail: 'daryl@solaristaffing.com'
      }
    };

    var contractedBilledHours = actualCore.empCaps.reduce(function (s, u) { return s + (u.weeklyCapTotal || (u.weeksWorked ? u.weeksWorked * 40 : 40)); }, 0);

    return {
      monthKey: monthKey,
      monthLabel: actualCore.monthLabel,
      nextMonthKey: nextMonthKey,
      prevMonthKey: prevMonthKey,
      coverageStart: actualCore.coverageStart,
      coverageEnd: actualCore.coverageEnd,
      coverageRangeLabel: actualCore.coverageRangeLabel,
      clientName: clientKey,
      weekdaysInMonth: countWeekdaysInMonth(monthKey),
      holidaysInMonth: holidaysInMonth,
      weeks: actualCore.weeks,
      weekLabels: actualCore.weekLabels,
      workflows: actualCore.workflows,
      agentWorkflowGroups: actualCore.agentWorkflowGroups,
      empCaps: actualCore.empCaps,
      detailRows: actualCore.detailRows,
      pendingExcessCount: actualCore.pendingExcessCount,
      contractedBilledHours: contractedBilledHours,
      advanceLines: advanceLines,
      advanceRegularHours: advanceRegularHours,
      advanceOtHours: advanceOtHours,
      totalActivePlacements: totalActivePlacements,
      invoicedProjectedHours: invoicedProjectedHours,
      grossProjectedUsd: grossProjectedUsd,
      priorMonthAdjustments: priorMonthAdjustments,
      autoPriorMonthAdjustments: autoPriorMonthAdjustments,
      adjustmentSource: adjustmentSource,
      adjustmentTotalBilledHours: adjustmentTotalBilledHours,
      adjustmentTotalActualHours: adjustmentTotalActualHours,
      appliedAdjustmentHours: appliedAdjustmentHours,
      appliedAdjustmentUsd: appliedAdjustmentUsd,
      appliedCreditHours: appliedCreditHours,
      appliedCreditRate: appliedCreditRate,
      appliedCreditUsd: appliedCreditUsd,
      netBilledHours: netBilledHours,
      totalAdvanceInvoiceUsd: totalAdvanceInvoiceUsd,
      totalActualHours: actualCore.totalActualHours,
      totalRegularHours: actualCore.totalRegularHours,
      totalOtHours: actualCore.totalOtHours,
      totalAuthorizedHours: actualCore.totalAuthorizedHours,
      actualInvoiceUsd: actualCore.actualInvoiceUsd,
      varianceHours: varianceHours,
      nextMonthAdjustmentHours: nextMonthAdjustmentHours,
      nextMonthAdjustmentUsd: nextMonthAdjustmentUsd,
      creditForNextBillingHours: creditForNextBillingHours,
      creditForNextBillingUsd: creditForNextBillingUsd,
      projectCreditHours: Math.abs(appliedCreditHours),
      totalInvoiceUsd: totalAdvanceInvoiceUsd > 0 ? totalAdvanceInvoiceUsd : actualCore.actualInvoiceUsd,
      invoiceMeta: invoiceMeta
    };
  }

  function renderBillables(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);

    var availMonthsMap = {};
    availMonthsMap[todayKey.slice(0, 7)] = true;
    availMonthsMap[shiftMonthKey(todayKey.slice(0, 7), 1)] = true;
    availMonthsMap['2026-12'] = true;
    Object.keys(state.advanceInvoices || {}).forEach(function (k) {
      var mk = String(k || '').split('::')[0];
      if (/^\d{4}-\d{2}$/.test(mk)) availMonthsMap[mk] = true;
    });
    (state.invoiceArchive || []).forEach(function (arc) {
      if (arc && /^\d{4}-\d{2}$/.test(String(arc.billingMonth || ''))) {
        availMonthsMap[arc.billingMonth] = true;
      }
    });
    state.shifts.forEach(function (sh) {
      var dk0 = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      availMonthsMap[dk0.slice(0, 7)] = true;
    });
    var sortedMonths = Object.keys(availMonthsMap).sort().reverse();
    if (!clientUi.billMonth || !availMonthsMap[clientUi.billMonth]) {
      clientUi.billMonth = todayKey.slice(0, 7) || sortedMonths[0];
    }

    var daysBack = clientUi.billRange === '7d' ? 7 : (clientUi.billRange === '14d' ? 14 : (clientUi.billRange === '30d' ? 30 : 3650));
    var minKey = Solari.Time.shiftDateKey(todayKey, -daysBack);
    var useCalendarMonth = clientUi.billRange === 'month';

    var allProjects = Solari.Store.getAllProjects();
    var isManager = Solari.Store.isManagerOrUp();
    var clientList = Solari.Store.getClients ? Solari.Store.getClients() : Solari.Data.CLIENTS;
    var cascBill = (Solari.Store.getCascadingFilterOptions)
      ? Solari.Store.getCascadingFilterOptions(state, {
          client: clientUi.billClient || 'All',
          workflow: clientUi.billProject || 'All',
          employee: clientUi.billEmp || 'All',
          projects: allProjects,
          includeProjectsWithoutEmps: true,
          matchShiftWorkflows: true
        })
      : { clients: clientList.map(function (c) { return c.name; }), workflows: allProjects.map(function (p) { return { id: p.id, label: p.client + ' · ' + p.name }; }), employees: state.employees, resolvedClient: clientUi.billClient || 'All', resolvedWorkflow: clientUi.billProject || 'All', resolvedEmployee: clientUi.billEmp || 'All' };
    clientUi.billClient = cascBill.resolvedClient;
    clientUi.billProject = cascBill.resolvedWorkflow;
    clientUi.billEmp = cascBill.resolvedEmployee;
    var clientOpts = '<option value="All">All Clients</option>' + cascBill.clients.map(function (cName) {
      return '<option value="' + esc(cName) + '"' + (clientUi.billClient === cName ? ' selected' : '') + '>' + esc(cName) + '</option>';
    }).join('');
    var projOpts = '<option value="All">All Projects / Workflows</option>' + cascBill.workflows.map(function (w) {
      return '<option value="' + esc(w.id) + '"' + (clientUi.billProject === w.id ? ' selected' : '') + '>' + esc(w.label) + '</option>';
    }).join('');
    var empOpts = '<option value="All">All Employees</option>' + cascBill.employees.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (clientUi.billEmp === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    }).join('');

    var otMapLedger = Solari.Time.computeShiftOvertimeMap
      ? Solari.Time.computeShiftOvertimeMap(state.shifts || [], state.employees || [], tz, now)
      : {};

    var rows = [];
    var totalBillableMs = 0;
    var totalRegularMs = 0;
    var totalOtMs = 0;
    var totalRevenue = 0;

    state.shifts.forEach(function (sh) {
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      if (clientUi.billEmp !== 'All' && sh.employeeId !== clientUi.billEmp) return;
      if (useCalendarMonth) {
        if (dk.slice(0, 7) !== clientUi.billMonth) return;
      } else if (dk < minKey) {
        return;
      }
      var emp = state.employees.find(function (e) { return e.id === sh.employeeId; }) || { name: sh.employeeId, hourlyRate: 95 };
      var oi = otMapLedger[sh.id] || null;
      var m = oi ? oi.metrics : Solari.Time.getShiftMetrics(sh, now);
      var effBillMs = oi ? (oi.effectiveBillableMs || 0) : (m.billableMs || 0);
      var shCapScale = (m.rawBillableMs > 0 && effBillMs < m.rawBillableMs) ? (effBillMs / m.rawBillableMs) : 1;
      var shRegRatio = (oi && effBillMs > 0) ? Math.min(1, Math.max(0, (oi.regularBillableMs || 0) / effBillMs)) : 1;
      var shOtRatio = Math.max(0, 1 - shRegRatio);

      (sh.segments || []).forEach(function (seg) {
        var proj = Solari.Store.getProjectById(seg.projectId);
        if (clientUi.billClient !== 'All' && proj.client !== clientUi.billClient) return;
        if (clientUi.billProject !== 'All' && proj.id !== clientUi.billProject) return;
        if (!seg.billable) return;

        var sEnd = seg.endMs || sh.clockOutMs || now;
        var segDur = Math.max(0, sEnd - seg.startMs);
        if (m.grossMs > 0 && m.unpaidBreakMs > 0) {
          segDur = segDur * (m.netWorkedMs / m.grossMs);
        }
        segDur = segDur * shCapScale;
        var segRegMs = segDur * shRegRatio;
        var segOtMs = segDur * shOtRatio;
        var fallbackRate = Number(emp.billableRate !== undefined ? emp.billableRate : emp.hourlyRate) || Number(seg.rate) || 0;
        var rate = Solari.Store.getEffectiveWorkflowRate
          ? Solari.Store.getEffectiveWorkflowRate(seg.projectId, fallbackRate)
          : (Number(proj && proj.rate) || fallbackRate);
        var rev = (segDur / 3600000) * rate;
        totalBillableMs += segDur;
        totalRegularMs += segRegMs;
        totalOtMs += segOtMs;
        totalRevenue += rev;

        rows.push({
          shiftId: sh.id,
          employeeId: emp.id || sh.employeeId,
          dateKey: dk,
          employee: emp.name,
          client: proj.client,
          workflow: proj.name,
          durMs: segDur,
          regMs: segRegMs,
          otMs: segOtMs,
          excessMs: m.excessBillableMs,
          excessStatus: m.excessApprovalStatus,
          rate: rate,
          rev: rev,
          status: sh.approvalStatus || 'Pending'
        });
      });
    });

    var externalClients = clientList.filter(function (c) { return c.defaultBillable !== false && c.name !== 'Solari Management'; });
    var invoiceClient = clientUi.billInvoiceClient || (clientUi.billClient !== 'All' ? clientUi.billClient : ((externalClients[0] && externalClients[0].name) || 'iPermit'));
    clientUi.billInvoiceClient = invoiceClient;

    var invMonthOpts = sortedMonths.map(function (mk) {
      return '<option value="' + esc(mk) + '"' + (mk === clientUi.billMonth ? ' selected' : '') + '>' + esc(mk) + '</option>';
    }).join('');
    var invClientOpts = externalClients.map(function (c) {
      return '<option value="' + esc(c.name) + '"' + (c.name === invoiceClient ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');

    var invData = computeMonthlyInvoiceData(state, clientUi.billMonth, invoiceClient);
    var approvalKey = clientUi.billMonth + '::' + invoiceClient;
    var invApproval = (state.monthlyBillableApprovals || {})[approvalKey] || { status: 'Draft' };

    var totalHours = totalBillableMs / 3600000;
    var totalRegHours = totalRegularMs / 3600000;
    var totalOtHours = totalOtMs / 3600000;
    var effectiveRate = totalHours > 0 ? totalRevenue / totalHours : 0;

    var rowsHtml = rows.map(function (r) {
      var excessTag = r.excessMs > 0
        ? (' <span class="status-pill ' + (r.excessStatus === 'Approved' ? 'status-in' : 'status-break') + '" style="font-size:10px; padding:1px 6px;">+' + Solari.Time.formatDuration(r.excessMs, false) + ' ' + esc(r.excessStatus === 'Approved' ? 'excess ✓' : 'excess >8h') + '</span>')
        : '';
      return '<tr>' +
        '<td class="tabular">' + esc(r.dateKey) + '</td>' +
        '<td><strong>' + esc(r.employee) + '</strong></td>' +
        '<td>' + esc(r.client) + '</td>' +
        '<td>' + esc(r.workflow) + '</td>' +
        '<td class="tabular">' + (r.regMs / 3600000).toFixed(2) + 'h</td>' +
        '<td class="tabular">' + (r.otMs > 0.001 ? ('<strong style="color:var(--emerald);">' + (r.otMs / 3600000).toFixed(2) + 'h</strong>') : '0.00h') + '</td>' +
        '<td class="tabular"><strong>' + (r.durMs / 3600000).toFixed(2) + 'h</strong>' + excessTag + '</td>' +
        '<td class="tabular">$' + r.rate.toFixed(2) + '/hr</td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(r.rev)) + '</strong></td>' +
        '<td style="white-space:nowrap;">' +
          '<span class="status-pill ' + (r.status === 'Approved' ? 'status-in' : 'status-break') + '" style="margin-right:6px;">' + esc(r.status) + '</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="open-shift-details-modal" data-shift-id="' + esc(r.shiftId) + '">Details</button> ' +
          (isManager && r.excessMs > 0 && r.excessStatus !== 'Approved'
            ? '<button type="button" class="btn btn-primary btn-xs" data-action="ts-approve-excess" data-shift-id="' + esc(r.shiftId) + '">Approve &gt;8h</button> '
            : '') +
          '<button type="button" class="btn-ghost btn-xs" data-action="bill-open-timesheet" data-emp-id="' + esc(r.employeeId) + '">Timesheet →</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    var weekHeaderHtml = function (wk) {
      var wl = (invData.weekLabels && invData.weekLabels[wk]) || { short: wk, tooltip: 'Mon ' + wk };
      return '<th class="tabular" title="' + esc(wl.tooltip) + '">Wk ' + esc(wl.short) + '</th>';
    };

    var wfReviewsMap = (invApproval && invApproval.workflowReviews) || {};
    var wfPivotWeekSums = {};
    invData.weeks.forEach(function (wk) { wfPivotWeekSums[wk] = 0; });
    var wfPivotFteSum = 0;
    var wfPivotRowsHtml = invData.workflows.map(function (wf) {
      wfPivotFteSum += Number(wf.fteCount || 0);
      var weekCells = invData.weeks.map(function (wk) {
        var h = wf.weeks[wk] || 0;
        wfPivotWeekSums[wk] += h;
        return '<td class="tabular">' + h.toFixed(2) + '</td>';
      }).join('');
      var wfRev = wfReviewsMap[wf.name];
      var isWfApproved = Boolean(wfRev && wfRev.status === 'Approved');
      return '<tr' + (isWfApproved ? ' style="background:rgba(16,185,129,0.06);"' : '') + '>' +
        '<td><strong>' + esc(wf.name) + '</strong></td>' +
        '<td class="tabular">' + esc(wf.fteCount || 0) + '</td>' +
        weekCells +
        '<td class="tabular">' + (wf.totalRegularHours || 0).toFixed(2) + 'h</td>' +
        '<td class="tabular">' + ((wf.totalOtHours || 0) > 0.001 ? ('<strong style="color:var(--emerald);">' + (wf.totalOtHours || 0).toFixed(2) + 'h</strong>') : '0.00h') + '</td>' +
        '<td class="tabular"><strong>' + wf.totalAuthorizedHours.toFixed(2) + 'h</strong>' + (Math.abs(wf.totalActualHours - wf.totalAuthorizedHours) > 0.01 ? ('<div style="font-size:10px; color:#b45309;">raw ' + wf.totalActualHours.toFixed(2) + 'h</div>') : '') + '</td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(wf.amountUsd)) + '</strong></td>' +
        '<td>' +
          (isWfApproved
            ? '<span class="status-pill status-in">☑ Approved</span>' +
              '<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">by ' + esc(wfRev.reviewedBy || 'Manager') + '</div>'
            : '<span class="status-pill status-break">Pending Review</span>') +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn ' + (isWfApproved ? 'btn-secondary' : 'btn-primary') + ' btn-xs" data-action="bill-review-wf-hours" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '" data-workflow-name="' + esc(wf.name) + '">' + (isWfApproved ? 'Re-Inspect' : 'Review Hours') + '</button>' +
        '</td>' +
      '</tr>';
    }).join('');
    var wfPivotFootHtml = invData.workflows.length
      ? '<tfoot><tr style="background:var(--surface-subtle); font-weight:700;">' +
          '<td>TOTAL (' + invData.workflows.length + ' Workflows)</td>' +
          '<td class="tabular">' + wfPivotFteSum + '</td>' +
          invData.weeks.map(function (wk) { return '<td class="tabular">' + wfPivotWeekSums[wk].toFixed(2) + '</td>'; }).join('') +
          '<td class="tabular">' + (invData.totalRegularHours || 0).toFixed(2) + 'h</td>' +
          '<td class="tabular">' + (invData.totalOtHours || 0).toFixed(2) + 'h</td>' +
          '<td class="tabular">' + (invData.totalAuthorizedHours || 0).toFixed(2) + 'h</td>' +
          '<td class="tabular">' + esc(formatUsd(invData.actualInvoiceUsd)) + '</td>' +
          '<td colspan="2"></td>' +
        '</tr></tfoot>'
      : '';

    var agentMatrixColCount = 7 + invData.weeks.length;
    var agentMatrixRowsHtml = (invData.agentWorkflowGroups || []).map(function (grp) {
      var headRow = '<tr style="background:rgba(30,58,138,0.06);">' +
        '<td colspan="' + agentMatrixColCount + '"><strong>' + esc(grp.workflow) + '</strong> <span style="font-size:11px; color:var(--text-muted);">· ' + grp.fteCount + ' FTE' + (grp.fteCount === 1 ? '' : 's') + ' · $' + Number(grp.rate || 0).toFixed(2) + '/hr</span></td>' +
      '</tr>';
      var agRows = (grp.agents || []).map(function (ag) {
        var wkCells = invData.weeks.map(function (wk) {
          var wd = ag.weekDetails && ag.weekDetails[wk];
          var h = ag.weeks[wk] || 0;
          var otTag = (wd && wd.otHrs > 0.005) ? ('<div style="font-size:9.5px; color:var(--emerald);">+' + wd.otHrs.toFixed(2) + ' OT</div>') : '';
          return '<td class="tabular">' + (h > 0.001 ? h.toFixed(2) : '—') + otTag + '</td>';
        }).join('');
        return '<tr>' +
          '<td style="padding-left:20px;"><strong>' + esc(ag.name) + '</strong><div style="font-size:10.5px; color:var(--text-muted);">' + esc(ag.employeeCode || '') + '</div></td>' +
          '<td>' + esc(ag.role) + '</td>' +
          wkCells +
          '<td class="tabular">' + ag.regHrs.toFixed(2) + 'h</td>' +
          '<td class="tabular">' + (ag.otHrs > 0.001 ? ('<strong style="color:var(--emerald);">' + ag.otHrs.toFixed(2) + 'h</strong>') : '0.00h') + '</td>' +
          '<td class="tabular"><strong>' + ag.totalHrs.toFixed(2) + 'h</strong></td>' +
          '<td class="tabular">$' + Number(ag.rate || 0).toFixed(2) + '</td>' +
          '<td class="tabular"><strong>' + esc(formatUsd(ag.amountUsd)) + '</strong></td>' +
        '</tr>';
      }).join('');
      var subRow = '<tr style="background:var(--surface-subtle); font-weight:700;">' +
        '<td colspan="2" style="padding-left:20px;">Subtotal · ' + esc(grp.workflow) + ' (' + grp.fteCount + ' FTE)</td>' +
        invData.weeks.map(function (wk) { return '<td class="tabular">' + (grp.weeks[wk] || 0).toFixed(2) + '</td>'; }).join('') +
        '<td class="tabular">' + grp.regHrs.toFixed(2) + 'h</td>' +
        '<td class="tabular">' + grp.otHrs.toFixed(2) + 'h</td>' +
        '<td class="tabular">' + grp.totalHrs.toFixed(2) + 'h</td>' +
        '<td class="tabular">$' + Number(grp.rate || 0).toFixed(2) + '</td>' +
        '<td class="tabular">' + esc(formatUsd(grp.amountUsd)) + '</td>' +
      '</tr>';
      return headRow + agRows + subRow;
    }).join('');
    var agentMatrixFootHtml = (invData.agentWorkflowGroups || []).length
      ? '<tfoot><tr style="background:#eef2f7; font-weight:800;">' +
          '<td colspan="2">GRAND TOTAL (All Workflows)</td>' +
          invData.weeks.map(function (wk) { return '<td class="tabular">' + wfPivotWeekSums[wk].toFixed(2) + '</td>'; }).join('') +
          '<td class="tabular">' + (invData.totalRegularHours || 0).toFixed(2) + 'h</td>' +
          '<td class="tabular">' + (invData.totalOtHours || 0).toFixed(2) + 'h</td>' +
          '<td class="tabular">' + (invData.totalAuthorizedHours || 0).toFixed(2) + 'h</td>' +
          '<td></td>' +
          '<td class="tabular">' + esc(formatUsd(invData.actualInvoiceUsd)) + '</td>' +
        '</tr></tfoot>'
      : '';

    var empCapRowsHtml = invData.empCaps.map(function (u) {
      var over = u.excessHours > 0.001;
      var overWksText = (u.weeklyBreakdown || []).filter(function (w) { return w.excessHours > 0.001; }).map(function (w) {
        return 'Wk ' + w.weekOf + ': ' + w.actualHours.toFixed(1) + 'h';
      }).join(', ');
      var statusCell = !over
        ? '<span class="status-pill status-in">Within 40h/wk Cap</span>'
        : (u.excessApproved
            ? '<span class="status-pill status-in">Excess Approved (' + esc((u.excessRecord && u.excessRecord.approvedBy) || 'Manager') + ')</span>' + (overWksText ? '<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">' + esc(overWksText) + '</div>' : '')
            : '<span class="status-pill status-late">Exceeds 40h/wk (+' + u.excessHours.toFixed(2) + 'h) · Pending Mgr</span>' + (overWksText ? '<div style="font-size:10.5px; color:#b45309; margin-top:2px;">' + esc(overWksText) + '</div>' : ''));
      var capDesc = '40.00h/wk' + (u.weeksWorked ? (' (' + u.weeksWorked + ' wk = ' + u.weeklyCapTotal.toFixed(0) + 'h)') : '');
      var actionCell = !over
        ? '<span style="font-size:11.5px; color:var(--text-muted);">No excess</span>'
        : (u.excessApproved
            ? (isManager ? '<button type="button" class="btn-ghost btn-xs" data-action="bill-revoke-excess" data-month-key="' + esc(invData.monthKey) + '" data-emp-id="' + esc(u.employeeId) + '">Revoke</button>' : '<span style="font-size:11.5px; color:#047857;">Approved</span>')
            : (isManager ? '<button type="button" class="btn btn-secondary btn-xs" data-action="bill-approve-excess" data-month-key="' + esc(invData.monthKey) + '" data-emp-id="' + esc(u.employeeId) + '" data-hours="' + (u.maxWeekHours || u.actualHours).toFixed(2) + '">Approve Excess Hrs</button>' : '<span style="font-size:11.5px; color:#b45309;">Manager Approval Required</span>'));
      return '<tr>' +
        '<td><strong>' + esc(u.name) + '</strong><div style="font-size:11px; color:var(--text-muted);">' + esc(u.role) + '</div></td>' +
        '<td class="tabular">' + u.actualHours.toFixed(2) + 'h</td>' +
        '<td class="tabular">' + esc(capDesc) + '</td>' +
        '<td class="tabular"><strong>' + u.authorizedHours.toFixed(2) + 'h</strong></td>' +
        '<td>' + statusCell + '</td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(u.authorizedAmount)) + '</strong></td>' +
        '<td>' + actionCell + '</td>' +
      '</tr>';
    }).join('');

    var approvedWfCount = invData.workflows.filter(function (w) {
      return wfReviewsMap[w.name] && wfReviewsMap[w.name].status === 'Approved';
    }).length;
    var allWfsReviewed = invData.workflows.length > 0 && approvedWfCount === invData.workflows.length;
    var invBadgeText = allWfsReviewed ? ('All ' + approvedWfCount + ' Workflows Approved') : (approvedWfCount + ' / ' + invData.workflows.length + ' Workflows Reviewed');
    var invBadgeCls = allWfsReviewed ? 'status-in' : (approvedWfCount > 0 ? 'status-break' : 'status-out');
    var invActionsHtml =
      (isManager
        ? '<button type="button" class="btn btn-secondary btn-sm" data-action="bill-edit-advance-invoice" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '">Configure Advance Invoice</button>'
        : '') +
      '<button type="button" class="btn btn-primary btn-sm" data-action="generate-billables-invoice" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '">📄 Generate Invoice</button>';

    var advanceLinesRowsHtml = (invData.advanceLines || []).map(function (ln) {
      return '<tr>' +
        '<td><strong>' + esc(ln.name) + '</strong></td>' +
        '<td class="tabular">' + ln.ftes + '</td>' +
        '<td class="tabular">' + ln.regularHours.toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'h</td>' +
        '<td class="tabular">' + ln.otHours + 'h</td>' +
        '<td class="tabular">$' + ln.rate.toFixed(2) + '</td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(ln.amountUsd)) + '</strong></td>' +
      '</tr>';
    }).join('');

    var adjLinesOnAdvHtml = (invData.priorMonthAdjustments || []).filter(function (adj) {
      return Math.abs(adj.hoursDiff) > 0.001;
    }).map(function (adj) {
      var isPos = adj.hoursDiff > 0;
      var bg = isPos ? 'rgba(16,185,129,0.08)' : '#fef2f2';
      var clr = isPos ? '#047857' : '#b91c1c';
      var lbl = isPos ? 'Prior-Month Additional Hours' : 'Project Credit';
      var amtStr = adj.amountUsd < 0
        ? ('$ (' + Math.abs(adj.amountUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')')
        : ('+' + formatUsd(adj.amountUsd));
      return '<tr style="background:' + bg + ';">' +
        '<td><strong>' + esc(lbl) + '</strong> · ' + esc(adj.serviceDescription) + (adj.note ? (' <span style="font-size:10.5px; color:var(--text-muted);">(' + esc(adj.note) + ')</span>') : '') + '</td>' +
        '<td class="tabular">—</td>' +
        '<td class="tabular" style="color:' + clr + '; font-weight:700;">' + (isPos ? '+' : '') + adj.hoursDiff.toFixed(2) + 'h</td>' +
        '<td class="tabular">0h</td>' +
        '<td class="tabular">$' + Number(adj.rate || 0).toFixed(2) + '</td>' +
        '<td class="tabular" style="color:' + clr + '; font-weight:700;">' + esc(amtStr) + '</td>' +
      '</tr>';
    }).join('');

    var adjTableRowsHtml = (invData.priorMonthAdjustments || []).map(function (adj, idx) {
      var isPos = adj.hoursDiff > 0.001;
      var isNeg = adj.hoursDiff < -0.001;
      var diffClr = isPos ? '#047857' : (isNeg ? '#b91c1c' : 'var(--text-muted)');
      var amtTxt = adj.amountUsd < -0.004
        ? ('$' + ' (' + Math.abs(adj.amountUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')')
        : ((adj.amountUsd > 0.004 ? '+' : '') + formatUsd(adj.amountUsd));
      return '<tr data-adj-idx="' + idx + '" data-adj-id="' + esc(adj.id || ('adj-' + idx)) + '">' +
        '<td>' + (isManager
          ? '<input class="input bill-adj-desc" type="text" value="' + esc(adj.serviceDescription) + '" style="min-width:155px;" />'
          : '<strong>' + esc(adj.serviceDescription) + '</strong>') + '</td>' +
        '<td class="tabular">' + (isManager
          ? '<input class="input tabular bill-adj-billed" type="number" step="0.01" value="' + esc(adj.priorBilledHours.toFixed(2)) + '" style="width:92px;" />'
          : adj.priorBilledHours.toFixed(2) + 'h') + '</td>' +
        '<td class="tabular">' + (isManager
          ? '<input class="input tabular bill-adj-actual" type="number" step="0.01" value="' + esc(adj.priorActualHours.toFixed(2)) + '" style="width:92px;" />'
          : adj.priorActualHours.toFixed(2) + 'h') + '</td>' +
        '<td class="tabular bill-adj-diff" style="color:' + diffClr + '; font-weight:700;">' + (adj.hoursDiff > 0 ? '+' : '') + adj.hoursDiff.toFixed(2) + 'h</td>' +
        '<td class="tabular">' + (isManager
          ? '<input class="input tabular bill-adj-rate" type="number" min="0" step="0.01" value="' + esc(Number(adj.rate || 0).toFixed(2)) + '" style="width:78px;" />'
          : '$' + Number(adj.rate || 0).toFixed(2)) + '</td>' +
        '<td class="tabular bill-adj-amt" style="color:' + diffClr + '; font-weight:700;">' + esc(amtTxt) + '</td>' +
        '<td>' + (isManager
          ? '<input class="input bill-adj-note" type="text" value="' + esc(adj.note || '') + '" placeholder="Reason / ref..." style="min-width:130px;" />'
          : '<span style="font-size:11.5px; color:var(--text-muted);">' + esc(adj.note || '—') + '</span>') + '</td>' +
        '<td>' + (isManager ? '<button type="button" class="btn-ghost btn-xs danger-text" data-action="bill-adj-del-row">×</button>' : '') + '</td>' +
      '</tr>';
    }).join('');
    var netAdjPos = invData.appliedAdjustmentHours > 0.001;
    var netAdjNeg = invData.appliedAdjustmentHours < -0.001;
    var netAdjClr = netAdjPos ? '#047857' : (netAdjNeg ? '#b91c1c' : 'var(--text-secondary)');
    var netAdjKindLabel = netAdjPos ? 'Additional Hours to Invoice' : (netAdjNeg ? 'Project Credit' : 'No Variance');
    var adjSourceLabel = invData.adjustmentSource === 'saved' ? 'Saved' : (invData.adjustmentSource === 'auto' ? ('Auto-pulled from ' + invData.prevMonthKey) : (invData.adjustmentSource === 'legacy' ? 'Legacy Config' : 'Not Configured'));

    var nextMonthAdjClr = invData.nextMonthAdjustmentHours > 0.001 ? '#047857' : (invData.nextMonthAdjustmentHours < -0.001 ? '#b91c1c' : 'var(--text-secondary)');
    var nextMonthAdjLabel = invData.nextMonthAdjustmentHours > 0.001
      ? ('+' + invData.nextMonthAdjustmentHours.toFixed(1) + 'h Additional')
      : (invData.nextMonthAdjustmentHours < -0.001 ? (invData.nextMonthAdjustmentHours.toFixed(1) + 'h Credit') : '0.0h');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Client Management · Billables</h1>' +
          '<p class="page-subtitle">Calendar-month billing (' + esc(invData.coverageRangeLabel) + '), Regular vs. OT segmentation, Monday-start weekly breakdowns &amp; Prior-Month True-Up Adjustments</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="wfm-timesheets">Hourly Timesheets →</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="client-profiles">Edit Workflow Rates</button>' +
          (isManager ? '<button type="button" class="btn btn-secondary btn-sm" data-action="open-import-invoice-modal" data-client-name="' + esc(invoiceClient) + '">📥 Import Previous Invoice</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="bill-export-csv" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '">Export Billables (.csv)</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="bill-export-xlsx" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '">📊 Export Billables (.xlsx)</button>' +
        '</div>' +
      '</div>' +

      '<div class="grid-4">' +
        '<div class="card kpi-card"><div class="kpi-label">Total Billable Hours</div><div class="kpi-value tabular">' + totalHours.toFixed(2) + 'h</div><div class="kpi-meta">' + (useCalendarMonth ? ('Calendar Month ' + esc(clientUi.billMonth)) : ('Filtered range (' + esc(clientUi.billRange) + ')')) + ' · ' + rows.length + ' segments</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Regular vs. OT Split</div><div class="kpi-value tabular" style="font-size:20px;">' + totalRegHours.toFixed(2) + 'h / <span style="color:var(--emerald);">' + totalOtHours.toFixed(2) + 'h</span></div><div class="kpi-meta">Regular Hours / Approved OT Hours</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Effective Blended Rate</div><div class="kpi-value tabular">$' + effectiveRate.toFixed(2) + '/hr</div><div class="kpi-meta">Revenue ÷ Billable Hours</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Logged Billable Revenue</div><div class="kpi-value tabular">' + esc(formatUsd(totalRevenue)) + '</div><div class="kpi-meta">' + (useCalendarMonth ? ('Calendar Month ' + esc(clientUi.billMonth)) : ('Filtered range (' + esc(clientUi.billRange) + ')')) + '</div></div>' +
      '</div>' +

      '<div class="card" style="display:flex; flex-direction:column; gap:14px;">' +
        '<div class="am-toolbar">' +
          '<div class="am-toolbar-left">' +
            '<h2 class="card-title" style="margin:0;">Advance Invoice &amp; Monthly Billing · ' + esc(invData.monthLabel) + ' (' + esc(invoiceClient) + ')</h2>' +
            '<span class="status-pill ' + invBadgeCls + '" style="margin-left:8px;">' + esc(invData.invoiceMeta.invoiceNumber) + ' · Net 30</span>' +
            '<span class="status-pill status-out tabular" style="margin-left:6px;">Calendar Month: ' + esc(invData.coverageRangeLabel) + '</span>' +
          '</div>' +
          '<div class="am-toolbar-right">' +
            '<select id="bill-invoice-client" class="select" style="width:auto;">' + invClientOpts + '</select>' +
            '<select id="bill-invoice-month" class="select" style="width:auto;">' + invMonthOpts + '</select>' +
            invActionsHtml +
          '</div>' +
        '</div>' +
        (invData.pendingExcessCount > 0
          ? '<div style="padding:8px 12px; border-radius:var(--radius-sm); background:var(--amber-soft); border:1px solid var(--amber-border); color:#92400e; font-size:12px;">' +
              '<strong>Weekly 40h/Employee Cap Policy:</strong> ' + invData.pendingExcessCount + ' user(s) logged over 40.00 hours in a single week in ' + esc(invData.monthKey) + '. Hours above 40h/week require Manager approval below before inclusion in Authorized Invoice totals.' +
            '</div>'
          : '') +
        '<div class="grid-4" style="gap:10px;">' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px;">' +
            '<div class="info-cell-label">Invoiced Projected Hours (Advance)</div>' +
            '<div class="tabular" style="font-size:16px; font-weight:700;">' + invData.invoicedProjectedHours.toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'h</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">Reg: ' + invData.advanceRegularHours.toFixed(1) + 'h · OT: ' + invData.advanceOtHours.toFixed(1) + 'h · ' + invData.totalActivePlacements + ' FTE</div>' +
          '</div>' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px;">' +
            '<div class="info-cell-label">Actual Authorized Hours (' + esc(invData.monthKey) + ')</div>' +
            '<div class="tabular" style="font-size:16px; font-weight:700;">' + invData.totalAuthorizedHours.toFixed(2) + 'h</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">Reg: ' + invData.totalRegularHours.toFixed(2) + 'h · OT: ' + invData.totalOtHours.toFixed(2) + 'h · ' + invData.holidaysInMonth.length + ' holiday(s)</div>' +
          '</div>' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px;">' +
            '<div class="info-cell-label">Prior-Mo Adjustment / Next (' + esc(invData.nextMonthKey) + ')</div>' +
            '<div class="tabular" style="font-size:16px; font-weight:700; color:' + netAdjClr + ';">' + (invData.appliedAdjustmentHours > 0 ? '+' : '') + invData.appliedAdjustmentHours.toFixed(1) + 'h <span style="font-size:12px; color:' + nextMonthAdjClr + ';">/ ' + esc(nextMonthAdjLabel) + '</span></div>' +
            '<div style="font-size:11px; color:var(--text-muted);">Applied here: ' + (invData.appliedAdjustmentUsd > 0 ? '+' : '') + esc(formatUsd(invData.appliedAdjustmentUsd)) + '</div>' +
          '</div>' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px;">' +
            '<div class="info-cell-label">Advance Net Invoice Total</div>' +
            '<div class="tabular" style="font-size:16px; font-weight:700; color:var(--primary);">' + esc(formatUsd(invData.totalAdvanceInvoiceUsd)) + '</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">Net Billable: ' + invData.netBilledHours.toFixed(1) + 'h (' + esc(invBadgeText) + ')</div>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div class="form-label" style="margin-bottom:6px;">Advance Month-Ahead Staffing Breakdown (40h/agent/wk · Includes Prior-Month Adjustments)</div>' +
          '<div class="table-wrap"><table><thead><tr><th>Service Description</th><th class="tabular">Assigned (FTE)</th><th class="tabular">Regular Hours</th><th class="tabular">OT Hours</th><th class="tabular">Hourly Rate</th><th class="tabular">Total Amount</th></tr></thead>' +
            '<tbody>' + (advanceLinesRowsHtml || '<tr><td colspan="6" class="empty-state">No advance staffing lines configured for this client/month.</td></tr>') + adjLinesOnAdvHtml + '</tbody>' +
            '<tfoot><tr style="background:#eef2f7; font-weight:800;"><td>NET INVOICE TOTAL</td><td class="tabular">' + invData.totalActivePlacements + '</td><td class="tabular">' + invData.netBilledHours.toFixed(1) + 'h</td><td class="tabular">' + invData.advanceOtHours.toFixed(1) + 'h</td><td></td><td class="tabular">' + esc(formatUsd(invData.totalAdvanceInvoiceUsd)) + '</td></tr></tfoot>' +
          '</table></div>' +
        '</div>' +
      '</div>' +

      '<div class="card" id="bill-project-adjustments-card" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '" style="display:flex; flex-direction:column; gap:10px; border-left:4px solid var(--primary);">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<div>' +
            '<h2 class="card-title" style="margin:0;">Project Adjustments &amp; Prior-Month True-Up (' + esc(invData.prevMonthKey) + ' Billed vs. Actual → ' + esc(invData.monthKey) + ' Invoice)</h2>' +
            '<div style="font-size:12px; color:var(--text-secondary); margin-top:2px;">Hours Difference = Actual Hours − Billed Hours. Positive (+) bills Additional Hours from previous month; Negative (−) applies Project Credit. <span class="status-pill status-out" style="font-size:10px; margin-left:4px;">' + esc(adjSourceLabel) + '</span></div>' +
          '</div>' +
          (isManager
            ? '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="bill-adj-autopull" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '">↻ Auto-Pull ' + esc(invData.prevMonthKey) + '</button>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="bill-adj-add-row">+ Add Adjustment Row</button>' +
                '<button type="button" class="btn btn-primary btn-xs" data-action="bill-adj-save" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '">💾 Save Adjustments</button>' +
              '</div>'
            : '') +
        '</div>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Workflow / Service Description</th><th class="tabular">Billed Hrs (' + esc(invData.prevMonthKey) + ')</th><th class="tabular">Actual Hrs (' + esc(invData.prevMonthKey) + ')</th><th class="tabular">Hours Difference</th><th class="tabular">Rate ($/hr)</th><th class="tabular">Adjustment ($USD)</th><th>Note</th><th></th></tr></thead>' +
          '<tbody id="bill-adj-tbody">' + (adjTableRowsHtml || '<tr class="bill-adj-empty"><td colspan="8" class="empty-state">No prior-month adjustment rows. Click "Auto-Pull ' + esc(invData.prevMonthKey) + '" or "+ Add Adjustment Row".</td></tr>') + '</tbody>' +
          '<tfoot><tr style="background:var(--surface-subtle); font-weight:700;">' +
            '<td>NET ADJUSTMENT (<span id="bill-adj-kind">' + esc(netAdjKindLabel) + '</span>)</td>' +
            '<td class="tabular" id="bill-adj-tot-billed">' + invData.adjustmentTotalBilledHours.toFixed(2) + 'h</td>' +
            '<td class="tabular" id="bill-adj-tot-actual">' + invData.adjustmentTotalActualHours.toFixed(2) + 'h</td>' +
            '<td class="tabular" id="bill-adj-tot-diff" style="color:' + netAdjClr + ';">' + (invData.appliedAdjustmentHours > 0 ? '+' : '') + invData.appliedAdjustmentHours.toFixed(2) + 'h</td>' +
            '<td></td>' +
            '<td class="tabular" id="bill-adj-tot-usd" style="color:' + netAdjClr + ';">' + (invData.appliedAdjustmentUsd < -0.004 ? ('$ (' + Math.abs(invData.appliedAdjustmentUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')') : ((invData.appliedAdjustmentUsd > 0.004 ? '+' : '') + formatUsd(invData.appliedAdjustmentUsd))) + '</td>' +
            '<td colspan="2"></td>' +
          '</tr></tfoot>' +
        '</table></div>' +
      '</div>' +

      (function () {
        var archiveList = (state.invoiceArchive || []).slice().sort(function (a, b) {
          return String((b && b.billingMonth) || '').localeCompare(String((a && a.billingMonth) || '')) ||
            (Number((b && b.importedAt) || 0) - Number((a && a.importedAt) || 0));
        });
        var archiveRowsHtml = archiveList.map(function (rec) {
          var st = rec.status || 'Draft';
          var stCls = st === 'Paid' ? 'status-in' : (st === 'Sent' ? 'status-billable' : 'status-out');
          var regSum = (rec.staffLines || []).reduce(function (s, l) { return s + (Number(l && l.regularHours) || 0); }, 0);
          var otSum = (rec.staffLines || []).reduce(function (s, l) { return s + (Number(l && l.otHours) || 0); }, 0);
          var adjSum = Number(rec.projectCreditHours || 0);
          var totHrs = Number(rec.totalBilledHours !== undefined ? rec.totalBilledHours : (regSum + otSum + adjSum));
          var hrsMeta = 'Reg ' + regSum.toFixed(1) + 'h' + (otSum > 0.001 ? (' · OT ' + otSum.toFixed(1) + 'h') : '') + (Math.abs(adjSum) > 0.001 ? (' · Adj ' + (adjSum > 0 ? '+' : '') + adjSum.toFixed(1) + 'h') : '');
          var hasFile = Boolean(rec.blobId || rec.fileData);
          var fileCell = hasFile
            ? '<button type="button" class="btn btn-secondary btn-xs" data-action="bill-archive-open-file" data-archive-id="' + esc(rec.id) + '">📎 ' + esc(rec.fileName || 'View File') + '</button>'
            : '<span style="font-size:11.5px; color:var(--text-muted);">' + esc(rec.source === 'generated' ? 'ERP Snapshot' : 'Manual Entry') + '</span>';
          var statusCell = isManager
            ? '<select class="select" style="width:auto; padding:3px 6px; font-size:11.5px;" data-action="bill-archive-status" data-archive-id="' + esc(rec.id) + '">' +
                '<option value="Draft"' + (st === 'Draft' ? ' selected' : '') + '>Draft</option>' +
                '<option value="Sent"' + (st === 'Sent' ? ' selected' : '') + '>Sent (Manual)</option>' +
                '<option value="Paid"' + (st === 'Paid' ? ' selected' : '') + '>Paid</option>' +
              '</select>'
            : '<span class="status-pill ' + stCls + '">' + esc(st === 'Sent' ? 'Sent (Manual)' : st) + '</span>';
          return '<tr>' +
            '<td><strong>' + esc(rec.invoiceNumber || '—') + '</strong>' + (rec.syncedToBillingMonth ? ' <span class="status-pill status-in" style="font-size:9.5px; padding:1px 5px;" title="Synced as billing baseline for prior-month Auto-Pull">Baseline</span>' : '') + '</td>' +
            '<td class="tabular">' + esc(rec.billingMonth || '—') + '</td>' +
            '<td>' + esc(rec.clientName || 'iPermit') + '</td>' +
            '<td class="tabular"><strong>' + totHrs.toFixed(2) + 'h</strong><div style="font-size:10.5px; color:var(--text-muted);">' + esc(hrsMeta) + '</div></td>' +
            '<td class="tabular"><strong>' + esc(formatUsd(rec.totalAmountUsd || 0)) + '</strong></td>' +
            '<td>' + fileCell + '</td>' +
            '<td>' + statusCell + '</td>' +
            '<td style="white-space:nowrap;">' +
              (rec.billingMonth ? '<button type="button" class="btn btn-secondary btn-xs" data-action="bill-archive-load-month" data-month-key="' + esc(rec.billingMonth) + '" data-client-name="' + esc(rec.clientName || invoiceClient) + '">View Month</button> ' : '') +
              (isManager ? '<button type="button" class="btn-ghost btn-xs danger-text" data-action="bill-archive-delete" data-archive-id="' + esc(rec.id) + '">Delete</button>' : '') +
            '</td>' +
          '</tr>';
        }).join('');
        return '<div class="card" id="bill-invoice-archive-card" style="display:flex; flex-direction:column; gap:10px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<div>' +
              '<h2 class="card-title" style="margin:0;">Invoice Archive &amp; Historical Storage (' + archiveList.length + ')</h2>' +
              '<div style="font-size:12px; color:var(--text-secondary); margin-top:2px;">Import previous invoices (PDF / Image / CSV) with Gemini AI parsing &amp; R2 file storage, or snapshot the current month to track manual sending &amp; payment status.</div>' +
            '</div>' +
            (isManager
              ? '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
                  '<button type="button" class="btn btn-secondary btn-sm" data-action="bill-archive-snapshot" data-month-key="' + esc(invData.monthKey) + '" data-client-name="' + esc(invoiceClient) + '">📌 Archive Current (' + esc(invData.monthKey) + ')</button>' +
                  '<button type="button" class="btn btn-primary btn-sm" data-action="open-import-invoice-modal" data-client-name="' + esc(invoiceClient) + '">📥 Import Previous Invoice</button>' +
                '</div>'
              : '') +
          '</div>' +
          '<div class="table-wrap"><table>' +
            '<thead><tr><th>Invoice #</th><th>Billing Month</th><th>Client</th><th class="tabular">Billed Hours</th><th class="tabular">Total USD</th><th>Original File</th><th>Status</th><th>Actions</th></tr></thead>' +
            '<tbody>' + (archiveRowsHtml || '<tr><td colspan="8" class="empty-state">No archived invoices yet. Click "Import Previous Invoice" to upload &amp; parse past invoices (e.g., IP-0001, IP-0002), or "Archive Current" to save a snapshot.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>';
      })() +

      '<div class="card" style="display:flex; flex-direction:column; gap:14px;">' +
        '<div>' +
          '<div class="form-label" style="margin-bottom:6px;">Monthly Breakdown per Workflow / Department (' + invData.workflows.length + ' · Calendar Month ' + esc(invData.monthKey) + ' · Monday Week Start)</div>' +
          '<div class="table-wrap"><table><thead><tr><th>Service Description (Workflow)</th><th class="tabular">FTE</th>' +
            invData.weeks.map(weekHeaderHtml).join('') +
            '<th class="tabular">Regular Hours</th><th class="tabular">OT Hours</th><th class="tabular">Total Billable Hours</th><th class="tabular">Invoice Amt</th><th>Review</th><th>Action</th></tr></thead>' +
            '<tbody>' + (wfPivotRowsHtml || '<tr><td colspan="' + (8 + invData.weeks.length) + '" class="empty-state">No monthly workflow hours found for ' + esc(invData.monthKey) + '.</td></tr>') + '</tbody>' +
            wfPivotFootHtml +
          '</table></div>' +
        '</div>' +
        '<div>' +
          '<div class="form-label" style="margin-bottom:6px;">Department &amp; Per-Agent Weekly Breakdown (Segregated per Workflow · Calendar Month ' + esc(invData.monthKey) + ')</div>' +
          '<div class="table-wrap"><table><thead><tr><th>Workflow / Agent</th><th>Role</th>' +
            invData.weeks.map(weekHeaderHtml).join('') +
            '<th class="tabular">Regular Hours</th><th class="tabular">OT Hours</th><th class="tabular">Total Billable Hours</th><th class="tabular">Rate</th><th class="tabular">Total USD</th></tr></thead>' +
            '<tbody>' + (agentMatrixRowsHtml || '<tr><td colspan="' + agentMatrixColCount + '" class="empty-state">No per-agent workflow hours recorded for ' + esc(invData.monthKey) + '.</td></tr>') + '</tbody>' +
            agentMatrixFootHtml +
          '</table></div>' +
        '</div>' +
        '<div>' +
          '<div class="form-label" style="margin-bottom:6px;">40h/Week Per-Employee Cap &amp; Manager Excess Hours Approval</div>' +
          '<div class="table-wrap"><table><thead><tr><th>User</th><th>Actual Hrs</th><th>Weekly Cap (40h/wk)</th><th>Authorized Hrs</th><th>Cap Status</th><th>Authorized USD</th><th>Manager Action</th></tr></thead>' +
            '<tbody>' + (empCapRowsHtml || '<tr><td colspan="7" class="empty-state">No employee hours recorded for this month/client.</td></tr>') + '</tbody>' +
          '</table></div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="am-toolbar">' +
          '<div class="am-toolbar-left"><h2 class="card-title" style="margin:0;">Billable Hours Ledger</h2></div>' +
          '<div class="am-toolbar-right">' +
            '<select id="bill-filter-client" class="select" style="width:auto;">' + clientOpts + '</select>' +
            '<select id="bill-filter-project" class="select" style="width:auto;">' + projOpts + '</select>' +
            '<select id="bill-filter-emp" class="select" style="width:auto;">' + empOpts + '</select>' +
            '<select id="bill-filter-range" class="select" style="width:auto;">' +
              '<option value="month"' + (clientUi.billRange === 'month' ? ' selected' : '') + '>Calendar Month (' + esc(clientUi.billMonth) + ')</option>' +
              '<option value="7d"' + (clientUi.billRange === '7d' ? ' selected' : '') + '>Last 7 Days</option>' +
              '<option value="14d"' + (clientUi.billRange === '14d' ? ' selected' : '') + '>Last 14 Days</option>' +
              '<option value="30d"' + (clientUi.billRange === '30d' ? ' selected' : '') + '>Last 30 Days</option>' +
              '<option value="all"' + (clientUi.billRange === 'all' ? ' selected' : '') + '>All Time</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Date</th><th>Employee</th><th>Client</th><th>Workflow</th><th class="tabular">Reg Hrs</th><th class="tabular">OT Hrs</th><th class="tabular">Total Hours</th><th class="tabular">Billable Rate</th><th class="tabular">Total Revenue</th><th>Timesheet</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="10" class="empty-state">No billable entries match the selected filters.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function renderWorkorderDocument(wo, canManage) {
    var totalFtes = (wo.staffRows || []).reduce(function (s, r) { return s + Number(r.ftes || 0); }, 0);
    var totalBudget = (wo.staffRows || []).reduce(function (s, r) { return s + Number(r.monthlyBudget || 0); }, 0);

    var wfRowsHtml = (wo.workflows || []).map(function (w) {
      return '<tr>' +
        '<td class="tabular">' + esc(w.num) + '</td>' +
        '<td>' + esc(w.name) + '</td>' +
        '<td>' + esc(w.branch) + '</td>' +
        '<td class="tabular">' + esc(w.rate) + '</td>' +
        '<td>' + esc(w.prodKpi) + '</td>' +
        '<td>' + esc(w.qualKpi) + '</td>' +
        '<td>' + esc(w.otherKpi) + '</td>' +
      '</tr>';
    }).join('');

    var staffRowsHtml = (wo.staffRows || []).map(function (r) {
      return '<tr>' +
        '<td class="tabular">' + esc(r.num) + '</td>' +
        '<td>' + esc(r.workflow) + '</td>' +
        '<td class="tabular">' + esc(r.ftes) + '</td>' +
        '<td>' + esc(r.location) + '</td>' +
        '<td class="tabular">' + esc(r.minHoursWk) + '</td>' +
        '<td class="tabular">' + esc(formatUsd(r.hourlyRate)) + '</td>' +
        '<td class="tabular">' + esc(formatUsd(r.monthlyBudget)) + '</td>' +
        '<td>' + esc(r.billingPeriod) + '</td>' +
        '<td class="tabular">' + esc(r.startDate) + '</td>' +
      '</tr>';
    }).join('');

    return '<div class="wo-document">' +
      '<div>' +
        '<h2 class="wo-doc-title">OUTSOURCED SERVICES WORK ORDER</h2>' +
        '<p class="wo-doc-sub">' + esc(wo.headerTitle) + '</p>' +
      '</div>' +

      '<table class="wo-table">' +
        '<tbody>' +
          '<tr><th style="width:36%;">Date</th><td class="tabular">' + esc(wo.date) + '</td></tr>' +
          '<tr><th>Client (hereafter, "Client")</th><td><strong>' + esc(wo.clientName) + '</strong></td></tr>' +
          '<tr><th>Company (hereafter "FTO")</th><td><strong>' + esc(wo.companyName) + '</strong></td></tr>' +
          '<tr><th>Incorporated Into Contract</th><td>' + esc(wo.incorporatedInto) + '</td></tr>' +
          '<tr><th>Original Contract dated</th><td>' + esc(wo.originalContractDated) + '</td></tr>' +
          '<tr><th>Delivery Center</th><td>' + esc(wo.deliveryCenter) + '</td></tr>' +
          (wo.billingContact ? '<tr><th>Client Billing Contact</th><td>' + esc(wo.billingContact) + '</td></tr>' : '') +
          '<tr><th>Work order ("WO") #/SOW # (WO#/SOW# this revokes)</th><td>' + esc(wo.revokesNote) + '</td></tr>' +
          (wo.dependability ? '<tr><th>Dependability / Staffing Tier</th><td>' + esc(wo.dependability) + '</td></tr>' : '') +
        '</tbody>' +
      '</table>' +

      '<div>' +
        '<div class="wo-section-heading">Workflows Constituting the Services Provided</div>' +
        '<p style="font-size:12.5px; margin:0 0 10px;">' + esc(wo.workflowsIntro) + '</p>' +
        '<table class="wo-table">' +
          '<thead><tr><th>#</th><th>Workflow(s)</th><th>Service Branch(es) (Location)</th><th>Hourly Rate ($USD/Hour)</th><th>Production KPI ("SLA\'s")</th><th>Quality KPI ("SLA\'s")</th><th>Other KPI\'s ("SLA\'s")</th></tr></thead>' +
          '<tbody>' + wfRowsHtml + '</tbody>' +
        '</table>' +
      '</div>' +

      '<div class="wo-penalty-box"><strong>Penalties for Non-compliance to KPI\'s:</strong> ' + esc(wo.penalties) + '</div>' +

      (wo.kpis && wo.kpis.length
        ? '<div>' +
            '<div class="wo-section-heading">Service Level Agreements (SLAs) &amp; KPIs</div>' +
            '<table class="wo-table">' +
              '<thead><tr><th>Metric Name</th><th>Target Value</th><th>Measurement Frequency</th><th>Weight (%)</th></tr></thead>' +
              '<tbody>' + wo.kpis.map(function (k) {
                return '<tr><td><strong>' + esc(k.metric) + '</strong></td><td class="tabular">' + esc(k.target) + '</td><td>' + esc(k.frequency) + '</td><td class="tabular">' + esc(k.weight) + '%</td></tr>';
              }).join('') + '</tbody>' +
            '</table>' +
          '</div>'
        : '') +

      '<div>' +
        '<div class="wo-section-heading">Staff Provided and Costs</div>' +
        '<p style="font-size:12.5px; margin:0 0 10px;">' + esc(wo.staffIntro) + '</p>' +
        '<table class="wo-table">' +
          '<thead><tr><th>#</th><th>Workflow(s)</th><th># FTE\'s</th><th>Location</th><th>Min # of Hours / Wk</th><th>Hourly Rate ($USD)</th><th>Expected Monthly Budget (173 hr/mo)</th><th>Billing Period</th><th>Start Date</th></tr></thead>' +
          '<tbody>' + staffRowsHtml +
            '<tr class="wo-total-row"><td></td><td>TOTAL</td><td class="tabular">' + totalFtes + '</td><td></td><td></td><td></td><td class="tabular">' + esc(formatUsd(totalBudget)) + '</td><td></td><td></td></tr>' +
          '</tbody>' +
        '</table>' +
      '</div>' +

      '<div>' +
        '<div class="wo-section-heading">Terms &amp; Conditions</div>' +
        '<table class="wo-table">' +
          '<tbody>' +
            '<tr><th style="width:36%;">FTO shall endeavor to adhere to Client practices &amp; policies within the following terms:</th><td style="white-space:pre-line;">' + esc(wo.termsCompliance) + '</td></tr>' +
            '<tr><th>Neither FTO, nor its Agents/staff, are authorized to:</th><td>' + esc(wo.termsNotAuthorized) + '</td></tr>' +
            '<tr><th>Schedule</th><td style="white-space:pre-line;">' + esc(wo.termsSchedule) + '</td></tr>' +
            '<tr><th>Superseding</th><td>' + esc(wo.termsSuperseding) + '</td></tr>' +
            '<tr><th>Miscellaneous</th><td>' + esc(wo.termsMisc) + '</td></tr>' +
          '</tbody>' +
        '</table>' +
      '</div>' +

      '<div>' +
        '<div class="wo-section-heading">Execution &amp; Signatures</div>' +
        '<p style="font-size:12px; margin:0 0 10px;">IN WITNESS WHEREOF, the parties hereto have caused this Work Order to be executed by their duly authorized representatives, under seal, the day and year first above written, and incorporated the original contract referenced above, agreeing to be bound by the terms set forth in that contract:</p>' +
        '<div class="wo-sign-grid">' +
          '<div class="wo-sign-box">' +
            '<div><strong>' + esc(wo.companyName) + '</strong></div>' +
            '<div>By: <u>' + esc(wo.executionCompanySigned || '_____________________________') + '</u></div>' +
            '<div>Name: ' + esc(wo.executionCompanyRep) + '</div>' +
            '<div>Date: ' + esc(wo.executionCompanyDate || '_____________________________') + '</div>' +
          '</div>' +
          '<div class="wo-sign-box">' +
            '<div><strong>' + esc(wo.clientName) + '</strong></div>' +
            '<div>By: <u>' + esc(wo.executionClientSigned || '_____________________________') + '</u></div>' +
            '<div>Name: ' + esc(wo.signatoryName || wo.executionClientRep || '_____________________________') + '</div>' +
            (wo.signatoryTitle ? '<div>Title: ' + esc(wo.signatoryTitle) + '</div>' : '') +
            '<div>Date: ' + esc(wo.executionClientDate || '_____________________________') + '</div>' +
            (!wo.executionClientSigned && canManage
              ? '<div class="no-print" style="margin-top:8px;"><button type="button" class="btn btn-emerald btn-xs" data-action="wo-sign-client" data-wo-id="' + esc(wo.id) + '">Record Client Signature</button></div>'
              : '') +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderWorkorders(state) {
    var list = state.workorders || [];
    var canManage = Solari.Store.hasPermission('manage_workorders') || (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp());
    if (clientUi.selectedWoId && !list.some(function (w) { return w.id === clientUi.selectedWoId; })) {
      clientUi.selectedWoId = list.length ? list[0].id : null;
    }
    if (!clientUi.selectedWoId && list.length) clientUi.selectedWoId = list[0].id;
    var selectedWo = list.find(function (w) { return w.id === clientUi.selectedWoId; }) || list[0];

    var listRows = list.map(function (w) {
      var ftes = (w.staffRows || []).reduce(function (s, r) { return s + Number(r.ftes || 0); }, 0);
      var budget = (w.staffRows || []).reduce(function (s, r) { return s + Number(r.monthlyBudget || 0); }, 0);
      var isSel = selectedWo && selectedWo.id === w.id;
      return '<tr' + (isSel ? ' style="background:var(--primary-soft);"' : '') + '>' +
        '<td class="tabular"><strong>' + esc(w.woNumber) + '</strong></td>' +
        '<td>' + esc(w.clientName) + '</td>' +
        '<td>' + esc(w.dependability || 'Core Dedicated') + '</td>' +
        '<td class="tabular">' + esc(w.date) + '</td>' +
        '<td class="tabular">' + ftes + ' FTEs</td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(budget)) + '</strong>/mo</td>' +
        '<td><span class="status-pill ' + (w.status === 'Executed' ? 'status-in' : 'status-break') + '">' + esc(w.status) + '</span></td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="wo-select" data-wo-id="' + esc(w.id) + '">' + (isSel ? 'Viewing' : 'View') + '</button> ' +
          (canManage ? '<button type="button" class="btn btn-danger btn-xs" data-action="wo-delete" data-wo-id="' + esc(w.id) + '">Delete</button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header no-print">' +
        '<div>' +
          '<h1 class="page-title">Client Management · Workorders</h1>' +
          '<p class="page-subtitle">Outsourced Services Work Orders, auto-generated WO numbers by dependability &amp; status, and deletion controls</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="wo-print">Print / Export PDF</button>' +
          (canManage ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-wo-modal">+ Add Work Order</button>' : '') +
        '</div>' +
      '</div>' +

      '<div class="card no-print">' +
        '<div class="card-header"><h2 class="card-title">Work Orders Registry (' + list.length + ')</h2></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>WO #</th><th>Client</th><th>Dependability</th><th>Date</th><th>Staffing</th><th>Expected Monthly Budget</th><th>Status</th><th>Actions</th></tr></thead>' +
            '<tbody>' + (listRows || '<tr><td colspan="8" class="empty-state">No work orders yet. Click "+ Add Work Order" to auto-generate one.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +

      (selectedWo ? renderWorkorderDocument(selectedWo, canManage) : '');
  }

  function renderClientProfiles(state) {
    var baseClients = Solari.Store.getClients ? Solari.Store.getClients() : (Solari.Data.CLIENTS || []);
    var allProjects = Solari.Store.getAllProjects();
    var workorders = state.workorders || [];
    var employees = state.employees || [];
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var monthPrefix = Solari.Time.getDateKeyInZone(now, tz).slice(0, 7);
    var canManage = Solari.Store.hasPermission('manage_workorders') || Solari.Store.hasPermission('manage_crm');

    // Discover any client referenced in workorders that isn't explicitly in customClients yet
    var clientMap = {};
    var clientsList = [];
    baseClients.forEach(function (c) {
      if (!c || !c.name || c.name === 'Wisconsin Vision Associates, Inc.') return;
      clientMap[c.name.toLowerCase()] = c;
      clientsList.push(c);
    });
    workorders.forEach(function (wo) {
      if (!wo || !wo.clientName || wo.clientName === 'Wisconsin Vision Associates, Inc.') return;
      var k = wo.clientName.toLowerCase();
      if (!clientMap[k]) {
        var syn = {
          id: 'wo-client-' + k.replace(/[^a-z0-9]/g, ''),
          name: wo.clientName,
          subtitle: 'Work Order Client Account',
          status: 'Active',
          defaultBillable: true,
          defaultRate: (wo.staffRows && wo.staffRows[0]) ? Number(wo.staffRows[0].hourlyRate || 0) : 0,
          billingContact: wo.billingContact || '',
          accountOwner: wo.executionCompanyRep || 'Operations',
          renewalDate: wo.date || '',
          slaTarget: (wo.kpis && wo.kpis[0]) ? (wo.kpis[0].metric + ' ' + wo.kpis[0].target) : 'Per SOW SLA',
          health: 'Healthy'
        };
        clientMap[k] = syn;
        clientsList.push(syn);
      }
    });

    function matchWorkflowForRow(wfs, rowWfName) {
      var target = String(rowWfName || '').trim().toLowerCase();
      if (!target) return null;
      return wfs.find(function (w) {
        var wn = String(w.name || '').trim().toLowerCase();
        return wn === target || target.indexOf(wn) === 0 || wn.indexOf(target) === 0;
      }) || null;
    }

    // Aggregate per-client metrics
    var enriched = clientsList.map(function (client) {
      var wfs = allProjects.filter(function (p) { return p.client === client.name; });
      var clientWos = workorders.filter(function (w) { return w.clientName === client.name; });
      var woFtes = 0;
      var woMonthlyEstimate = 0;
      clientWos.forEach(function (w) {
        (w.staffRows || []).forEach(function (r) {
          var fte = Number(r.ftes || 0);
          var matchedWf = matchWorkflowForRow(wfs, r.workflow);
          var liveRate = matchedWf
            ? (matchedWf.defaultBillable === false ? 0 : Number(matchedWf.rate || 0))
            : Number(r.hourlyRate || client.defaultRate || 0);
          woFtes += fte;
          if (matchedWf || !Number(r.monthlyBudget)) {
            woMonthlyEstimate += fte * 173 * liveRate;
          } else {
            woMonthlyEstimate += Number(r.monthlyBudget || 0);
          }
        });
      });

      var assignedStaff = employees.filter(function (e) {
        if (e.status === 'Terminated' || e.status === 'Revoked') return false;
        if (e.assignedClient === client.name) return true;
        return (e.assignedWorkflows || []).some(function (wfId) {
          return wfs.some(function (wf) { return wf.id === wfId; });
        });
      });

      var staffProjectedMonthly = assignedStaff.reduce(function (sum, e) {
        var empWfs = wfs.filter(function (wf) { return (e.assignedWorkflows || []).indexOf(wf.id) !== -1; });
        var wfAvgRate = empWfs.length
          ? (empWfs.reduce(function (acc, wf) { return acc + (wf.defaultBillable === false ? 0 : Number(wf.rate || 0)); }, 0) / empWfs.length)
          : Number(client.defaultRate || 0);
        return sum + (173 * wfAvgRate);
      }, 0);

      var monthlyEstimate = woMonthlyEstimate > 0 ? woMonthlyEstimate : (client.defaultBillable ? staffProjectedMonthly : 0);
      var estimateSource = woMonthlyEstimate > 0
        ? ('Live workflow rates × ' + woFtes + ' WO FTE' + (woFtes === 1 ? '' : 's') + ' (173h/mo)')
        : (client.defaultBillable ? 'Live workflow rates × assigned staff (173h/mo)' : 'Internal Ops');

      var mtdActualRev = 0;
      var mtdBillableHours = 0;
      (state.shifts || []).forEach(function (sh) {
        var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
        if (dk.slice(0, 7) !== monthPrefix) return;
        var m = Solari.Time.getShiftMetrics(sh, now);
        var mtdCapScale = (m.rawBillableMs > 0 && m.billableMs < m.rawBillableMs) ? (m.billableMs / m.rawBillableMs) : 1;
        var emp = employees.find(function (e) { return e.id === sh.employeeId; }) || {};
        (sh.segments || []).forEach(function (seg) {
          var proj = Solari.Store.getProjectById(seg.projectId);
          if (!proj || proj.client !== client.name || !seg.billable) return;
          var sEnd = seg.endMs || sh.clockOutMs || now;
          var dur = Math.max(0, sEnd - seg.startMs);
          if (m.grossMs > 0 && m.unpaidBreakMs > 0) dur = dur * (m.netWorkedMs / m.grossMs);
          dur = dur * mtdCapScale;
          var hrs = dur / 3600000;
          var rate = Solari.Store.getEffectiveWorkflowRate
            ? Solari.Store.getEffectiveWorkflowRate(seg.projectId, Number(emp.billableRate || client.defaultRate || seg.rate || 0))
            : (Number(proj.rate) || Number(client.defaultRate || 0));
          mtdBillableHours += hrs;
          mtdActualRev += hrs * rate;
        });
      });

      var pacingPct = monthlyEstimate > 0 ? Math.min(100, Math.round((mtdActualRev / monthlyEstimate) * 100)) : 0;
      var seatGap = woFtes - assignedStaff.length;

      return {
        client: client,
        workflows: wfs,
        workorders: clientWos,
        woFtes: woFtes,
        assignedStaff: assignedStaff,
        monthlyEstimate: monthlyEstimate,
        estimateSource: estimateSource,
        mtdActualRev: mtdActualRev,
        mtdBillableHours: mtdBillableHours,
        pacingPct: pacingPct,
        seatGap: seatGap
      };
    });

    var q = (clientUi.profileSearch || '').trim().toLowerCase();
    var filtered = enriched.filter(function (row) {
      if (clientUi.profileFilter === 'External' && !row.client.defaultBillable) return false;
      if (clientUi.profileFilter === 'Internal' && row.client.defaultBillable) return false;
      if (clientUi.profileFilter === 'Active' && row.client.status === 'Inactive') return false;
      if (!q) return true;
      var wfNames = row.workflows.map(function (w) { return w.name.toLowerCase(); }).join(' ');
      return row.client.name.toLowerCase().indexOf(q) !== -1 ||
        String(row.client.subtitle || '').toLowerCase().indexOf(q) !== -1 ||
        wfNames.indexOf(q) !== -1;
    });

    var activeCount = enriched.filter(function (r) { return r.client.status !== 'Inactive'; }).length;
    var totalFtes = enriched.reduce(function (s, r) { return s + r.woFtes; }, 0);
    var totalMonthlyEst = enriched.reduce(function (s, r) { return s + r.monthlyEstimate; }, 0);
    var totalWfs = allProjects.length;

    var cardsHtml = filtered.map(function (row) {
      var c = row.client;
      var wfRowsHtml = row.workflows.length
        ? row.workflows.map(function (wf) {
            var wfAssignedCount = row.assignedStaff.filter(function (e) {
              return (e.assignedWorkflows || []).indexOf(wf.id) !== -1;
            }).length;
            var wfContractFtes = Number(wf.contractedFtes || 0);
            if (!wfContractFtes && row.workorders.length) {
              row.workorders.forEach(function (wo) {
                (wo.staffRows || []).forEach(function (sr) {
                  if (String(sr.workflow || '').toLowerCase().indexOf(String(wf.name || '').toLowerCase()) !== -1) {
                    wfContractFtes += Number(sr.ftes || 0);
                  }
                });
              });
            }
            return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 10px; border:1px solid var(--border); border-radius:var(--radius-sm); background:var(--surface-subtle);">' +
              '<div>' +
                '<div style="font-weight:600; font-size:12.5px;">' + esc(wf.name) + '</div>' +
                '<div style="font-size:11px; color:var(--text-muted);">Contracted FTEs: <strong>' + wfContractFtes + '</strong> · ' + wfAssignedCount + ' assigned staff</div>' +
              '</div>' +
              '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
                '<span class="status-pill ' + (wf.defaultBillable ? 'status-billable' : 'status-out') + '" style="font-size:11px; padding:2px 7px;">' +
                  (wf.defaultBillable ? ('$' + Number(wf.rate || 0).toFixed(2) + '/hr') : 'Internal') +
                '</span>' +
                (canManage ? '<button type="button" class="btn btn-primary btn-xs" data-action="generate-wo-from-wf" data-wf-id="' + esc(wf.id) + '" title="Generate a Work Order pre-filled from this Workflow Profile">Generate WO</button>' : '') +
                (canManage ? '<button type="button" class="btn-ghost btn-xs" data-action="open-edit-client-wf-modal" data-wf-id="' + esc(wf.id) + '" title="Edit workflow name, contracted FTEs &amp; hourly rate">Edit</button>' : '') +
                (canManage ? '<button type="button" class="btn-ghost btn-xs danger-text" data-action="delete-client-wf" data-wf-id="' + esc(wf.id) + '" title="Remove workflow">✕</button>' : '') +
              '</div>' +
            '</div>';
          }).join('')
        : '<div style="font-size:12px; color:var(--text-muted); padding:6px 0;">No workflows configured for this client yet.</div>';

      var woLinksHtml = row.workorders.length
        ? row.workorders.map(function (wo) {
            return '<button type="button" class="btn-ghost btn-xs" style="padding:1px 6px; font-weight:700; text-decoration:underline; color:var(--primary);" data-action="cp-open-wo" data-wo-id="' + esc(wo.id) + '">' + esc(wo.woNumber || wo.id) + '</button>';
          }).join(' ')
        : '<span style="font-size:11.5px; color:var(--text-muted);">None</span>';
      var wfHeadline = row.workflows.length
        ? row.workflows.map(function (w) { return w.name; }).join(' · ')
        : (c.subtitle || '');

      var seatStatusHtml = row.woFtes > 0
        ? (row.seatGap > 0
            ? '<span class="status-pill status-break" style="font-size:11px;">' + row.assignedStaff.length + ' / ' + row.woFtes + ' FTEs Staffed (' + row.seatGap + ' open)</span>'
            : '<span class="status-pill status-in" style="font-size:11px;">' + row.assignedStaff.length + ' / ' + row.woFtes + ' FTEs Staffed</span>')
        : '<span class="status-pill status-out" style="font-size:11px;">' + row.assignedStaff.length + ' Assigned Staff · No Active WO</span>';

      return '<div class="card" style="display:flex; flex-direction:column; gap:14px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">' +
          '<div>' +
            '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<h3 style="margin:0; font-size:16px; font-weight:700;">' + esc(c.name) + '</h3>' +
              '<span class="status-pill ' + (c.status === 'Active' ? 'status-in' : (c.status === 'Internal' ? 'status-billable' : 'status-out')) + '" style="font-size:11px;">' + esc(c.status || 'Active') + '</span>' +
              '<span class="status-pill status-in" style="font-size:11px;">Health: ' + esc(c.health || 'Healthy') + '</span>' +
            '</div>' +
            '<div style="font-size:12.5px; color:var(--text-secondary); margin-top:3px;"><strong>Workflows:</strong> ' + esc(c.subtitle || wfHeadline) + '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            seatStatusHtml +
            (canManage ? '<button type="button" class="btn btn-secondary btn-xs" data-action="open-add-client-wf-modal" data-client-name="' + esc(c.name) + '">+ Additional Workflow</button>' : '') +
            (canManage ? '<button type="button" class="btn btn-secondary btn-xs" data-action="open-edit-client-modal" data-client-name="' + esc(c.name) + '">Edit</button>' : '') +
          '</div>' +
        '</div>' +

        '<div class="grid-4" style="gap:10px;">' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm);">' +
            '<div class="info-cell-label">Workorder FTEs</div>' +
            '<div class="tabular" style="font-size:17px; font-weight:700;">' + row.woFtes + ' FTEs</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">Workorders: ' + woLinksHtml + '</div>' +
          '</div>' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm);">' +
            '<div class="info-cell-label">Monthly Billable Est.</div>' +
            '<div class="tabular" style="font-size:17px; font-weight:700; color:var(--primary);">' + esc(formatUsd(row.monthlyEstimate)) + '</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">' + esc(row.estimateSource) + '</div>' +
          '</div>' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm);">' +
            '<div class="info-cell-label">MTD Actual Pacing</div>' +
            '<div class="tabular" style="font-size:17px; font-weight:700;">' + esc(formatUsd(row.mtdActualRev)) + '</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">' + row.mtdBillableHours.toFixed(1) + 'h logged (' + row.pacingPct + '% of est.)</div>' +
          '</div>' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm);">' +
            '<div class="info-cell-label">SLA &amp; Governance</div>' +
            '<div style="font-size:12.5px; font-weight:600;">' + esc(c.slaTarget || 'Per SOW') + '</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">Owner: ' + esc(c.accountOwner || '—') + (c.renewalDate ? ' · Renew: ' + esc(c.renewalDate) : '') + '</div>' +
          '</div>' +
        '</div>' +

        '<div>' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">' +
            '<span class="form-label" style="margin:0;">Active Workflows (' + row.workflows.length + ')</span>' +
            (c.billingContact ? '<span style="font-size:11.5px; color:var(--text-muted);">Billing Contact: <strong>' + esc(c.billingContact) + '</strong></span>' : '') +
          '</div>' +
          '<div class="grid-2" style="gap:8px;">' + wfRowsHtml + '</div>' +
        '</div>' +

        '<div style="display:flex; justify-content:flex-end; gap:8px; padding-top:6px; border-top:1px solid var(--border);">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-workorders">View Workorders</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="client-billables">Open Billables</button>' +
        '</div>' +
      '</div>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Client Management · Client Profiles</h1>' +
          '<p class="page-subtitle">Active clients, assigned workflows, Workorder FTE commitments, monthly billable estimates, staffing fill, and SLA governance</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px;">' +
          (canManage ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-add-client-modal">+ Add Client Profile</button>' : '') +
        '</div>' +
      '</div>' +

      '<div class="grid-4">' +
        '<div class="card kpi-card"><div class="kpi-label">Active Clients</div><div class="kpi-value tabular">' + activeCount + '</div><div class="kpi-meta">' + enriched.length + ' total profiles</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Workorder FTEs</div><div class="kpi-value tabular">' + totalFtes + '</div><div class="kpi-meta">Across ' + workorders.length + ' active Workorders</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Monthly Billable Est.</div><div class="kpi-value tabular">' + esc(formatUsd(totalMonthlyEst)) + '</div><div class="kpi-meta">Based on WO &amp; assigned rates</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Configured Workflows</div><div class="kpi-value tabular">' + totalWfs + '</div><div class="kpi-meta">Available for assignment</div></div>' +
      '</div>' +

      '<div class="card" style="padding:12px 16px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">' +
          '<input id="client-profile-search" class="input" type="search" style="max-width:300px;" placeholder="Search client or workflow..." value="' + esc(clientUi.profileSearch) + '" />' +
          '<div class="am-tabs">' +
            ['All', 'External', 'Internal'].map(function (f) {
              return '<button type="button" class="am-tab' + (clientUi.profileFilter === f ? ' active' : '') + '" data-action="client-profile-filter" data-filter="' + f + '">' + (f === 'All' ? 'All Profiles' : f) + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div style="display:flex; flex-direction:column; gap:14px;">' +
        (cardsHtml || '<div class="card empty-state">No client profiles match your filter.</div>') +
      '</div>';
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Clients = {
    renderClientProfiles: renderClientProfiles,
    renderPipelineCrm: renderPipelineCrm,
    renderBillables: renderBillables,
    renderWorkorders: renderWorkorders,
    computeMonthlyInvoiceData: computeMonthlyInvoiceData,
    setCrmMode: function (m) { clientUi.crmMode = m; },
    setBillFilter: function (k, v) { clientUi[k] = v; },
    setProfileFilter: function (k, v) { clientUi[k] = v; },
    selectWorkorder: function (id) { clientUi.selectedWoId = id; }
  };
})(window);
