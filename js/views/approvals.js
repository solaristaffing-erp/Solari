(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var approvalFilter = {
    billableStatus: 'All',
    billableCutoff: '',
    billableEmployeeId: 'All',
    billableWorkflowId: 'All',
    leaveStatus: 'All',
    disputeStatus: 'All'
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getEmployee(state, empId) {
    return (state.employees || []).find(function (e) { return e.id === empId; }) || {
      id: empId,
      name: empId || 'Unknown',
      roles: ['Agent'],
      assignedClient: ''
    };
  }

  function isBillableShift(sh, now) {
    if (!sh) return false;
    var m = Solari.Time.getShiftMetrics(sh, now);
    if (m.billableMs > 0) return true;
    return (sh.segments || []).some(function (seg) {
      return seg.billable && String(seg.projectId || '').indexOf('solari-mgmt-') !== 0;
    });
  }

  function renderTimesheetBillables(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var canApprove = Solari.Store.isSupervisorOrUp() || Solari.Store.hasPermission('approve_timesheets');
    var isManager = Solari.Store.isManagerOrUp();

    var billableShifts = (state.shifts || []).filter(function (sh) {
      return isBillableShift(sh, now);
    }).slice().sort(function (a, b) {
      return b.clockInMs - a.clockInMs;
    });

    var cutoffOptions = Solari.Time.getPayrollCutoffOptions ? Solari.Time.getPayrollCutoffOptions(now, tz, 6) : [];
    if (!approvalFilter.billableCutoff && cutoffOptions.length > 0) {
      approvalFilter.billableCutoff = cutoffOptions[0].startKey + '::' + cutoffOptions[0].endKey;
    } else if (!approvalFilter.billableCutoff) {
      approvalFilter.billableCutoff = 'All';
    }
    var cutoffLabelMap = {};
    cutoffOptions.forEach(function (co) {
      cutoffLabelMap[co.startKey + '::' + co.endKey] = co.label;
    });

    var filtered = billableShifts.filter(function (sh) {
      if (approvalFilter.billableEmployeeId && approvalFilter.billableEmployeeId !== 'All' && sh.employeeId !== approvalFilter.billableEmployeeId) {
        return false;
      }
      if (approvalFilter.billableWorkflowId && approvalFilter.billableWorkflowId !== 'All') {
        var hasWfMatch = (sh.segments || []).some(function (sg) { return sg && sg.projectId === approvalFilter.billableWorkflowId; });
        if (!hasWfMatch) return false;
      }
      var stSh = sh.approvalStatus || 'Pending';
      if (approvalFilter.billableStatus === 'Pending') {
        if (stSh !== 'Pending') return false;
      } else if (approvalFilter.billableStatus === 'Approved') {
        if (stSh !== 'Approved') return false;
      } else if (approvalFilter.billableStatus === 'Rejected') {
        if (stSh !== 'Rejected') return false;
      } else if (approvalFilter.billableStatus === 'PendingExcess') {
        if (Solari.Time.getShiftMetrics(sh, now).pendingExcessMs <= 0) return false;
      } else if (approvalFilter.billableStatus === 'PendingSignOff') {
        if (sh.managerSignOff && stSh !== 'Pending') return false;
      } else if (approvalFilter.billableStatus === 'SignedOff') {
        if (!sh.managerSignOff || !sh.managerSignOff.by) return false;
      }
      if (approvalFilter.billableCutoff && approvalFilter.billableCutoff !== 'All') {
        var coParts = String(approvalFilter.billableCutoff).split('::');
        var dkCo = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
        if (coParts[0] && dkCo < coParts[0]) return false;
        if (coParts[1] && dkCo > coParts[1]) return false;
      }
      return true;
    });
    var billCutoffOpts = '<option value="All"' + (approvalFilter.billableCutoff === 'All' ? ' selected' : '') + '>All Payroll Cut-offs</option>' +
      cutoffOptions.map(function (co) {
        var val = co.startKey + '::' + co.endKey;
        return '<option value="' + esc(val) + '"' + (approvalFilter.billableCutoff === val ? ' selected' : '') + '>' + esc(co.label) + '</option>';
      }).join('');
    var billEmpOpts = '<option value="All"' + (approvalFilter.billableEmployeeId === 'All' ? ' selected' : '') + '>All Users</option>' +
      (state.employees || []).map(function (e) {
        return '<option value="' + esc(e.id) + '"' + (approvalFilter.billableEmployeeId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
      }).join('');
    var billProjects = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data.PROJECTS || []);
    var billWfOpts = '<option value="All"' + (approvalFilter.billableWorkflowId === 'All' ? ' selected' : '') + '>All Workflows</option>' +
      billProjects.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (approvalFilter.billableWorkflowId === p.id ? ' selected' : '') + '>' + esc(p.client + ' · ' + p.name) + '</option>';
      }).join('');

    var totals = Solari.Time.summarizeShifts(filtered, now);
    var pendingCount = filtered.filter(function (sh) {
      return !sh.managerSignOff || (sh.approvalStatus || 'Pending') === 'Pending';
    }).length;
    var signedCount = filtered.filter(function (sh) {
      return Boolean(sh.managerSignOff && sh.managerSignOff.by);
    }).length;

    var groupMap = {};
    var groups = [];
    filtered.forEach(function (sh) {
      var emp = getEmployee(state, sh.employeeId);
      var m = Solari.Time.getShiftMetrics(sh, now);
      var shCutoff = Solari.Time.getCutoffPeriod ? Solari.Time.getCutoffPeriod(sh.clockInMs, tz) : null;
      var coKey = (approvalFilter.billableCutoff && approvalFilter.billableCutoff !== 'All')
        ? approvalFilter.billableCutoff
        : (shCutoff ? (shCutoff.startKey + '::' + shCutoff.endKey) : 'all::all');
      var coLabel = cutoffLabelMap[coKey] || (shCutoff ? (shCutoff.startKey + ' – ' + shCutoff.endKey) : 'Payroll Cut-off');
      var gKey = String(emp.id || sh.employeeId) + '||' + coKey;
      if (!groupMap[gKey]) {
        groupMap[gKey] = {
          key: gKey,
          emp: emp,
          cutoffKey: coKey,
          cutoffLabel: coLabel,
          shifts: [],
          clients: {},
          workflows: {},
          billableMs: 0,
          excessBillableMs: 0,
          pendingExcessCount: 0,
          revenue: 0,
          approvedCount: 0,
          pendingCount: 0,
          rejectedCount: 0,
          signedCount: 0,
          latestMs: 0
        };
        groups.push(groupMap[gKey]);
      }
      var grp = groupMap[gKey];
      grp.shifts.push(sh);
      grp.billableMs += (m.billableMs || 0);
      grp.excessBillableMs += (m.excessBillableMs || 0);
      if (m.excessBillableMs > 0 && m.excessApprovalStatus === 'Pending') grp.pendingExcessCount++;
      grp.revenue += (m.revenue || 0);
      var stSh = sh.approvalStatus || 'Pending';
      if (stSh === 'Approved') grp.approvedCount++;
      else if (stSh === 'Rejected') grp.rejectedCount++;
      else grp.pendingCount++;
      if (sh.managerSignOff && sh.managerSignOff.by) grp.signedCount++;
      if ((sh.clockInMs || 0) > grp.latestMs) grp.latestMs = sh.clockInMs || 0;
      (sh.segments || []).forEach(function (sg) {
        if (!sg || !sg.projectId) return;
        var p = Solari.Store.getProjectById(sg.projectId);
        if (p) {
          if (p.client) grp.clients[p.client] = true;
          if (p.name) grp.workflows[p.name] = true;
        }
      });
    });

    groups.sort(function (a, b) {
      return (b.latestMs - a.latestMs) || String(a.emp.name || '').localeCompare(String(b.emp.name || ''));
    });

    var rowsHtml = groups.map(function (grp) {
      var emp = grp.emp;
      var totalCount = grp.shifts.length;
      var clientListTxt = Object.keys(grp.clients).join(', ') || (emp.assignedClient || 'Solari');
      var wfListTxt = Object.keys(grp.workflows).slice(0, 2).join(', ');
      var totalHoursDec = (grp.billableMs / 3600000).toFixed(2);
      var excessTagHtml = grp.excessBillableMs > 0
        ? ('<div style="font-size:10.5px; margin-top:2px;"><span class="status-pill ' +
            (grp.pendingExcessCount > 0 ? 'status-break' : 'status-in') +
            '" style="padding:1px 6px; font-size:10px;">+' + esc(Solari.Time.formatDuration(grp.excessBillableMs, false)) +
            ' excess' + (grp.pendingExcessCount > 0 ? (' (' + grp.pendingExcessCount + ' pending)') : '') + '</span></div>')
        : '';

      var appSummaryPill = '';
      if (grp.approvedCount === totalCount && totalCount > 0) {
        appSummaryPill = '<span class="status-pill status-in">All Approved (' + totalCount + '/' + totalCount + ')</span>';
      } else if (grp.rejectedCount === totalCount && totalCount > 0) {
        appSummaryPill = '<span class="status-pill status-late">Rejected (' + totalCount + ')</span>';
      } else {
        appSummaryPill = '<span class="status-pill status-break">' + grp.pendingCount + ' Pending · ' + grp.approvedCount + ' Approved' +
          (grp.rejectedCount ? (' · ' + grp.rejectedCount + ' Rej') : '') + '</span>';
      }

      var signSummaryPill = grp.signedCount === totalCount && totalCount > 0
        ? '<span class="status-pill status-in">✓ ' + grp.signedCount + '/' + totalCount + ' Signed Off</span>'
        : '<span class="status-pill status-out">' + (totalCount - grp.signedCount) + ' Awaiting Sign-Off (' + grp.signedCount + '/' + totalCount + ')</span>';

      return '<tr>' +
        '<td>' +
          '<button type="button" class="btn-ghost btn-xs" style="padding:0; font-weight:700; font-size:13px; text-align:left;" data-action="wfm-sched-drill" data-emp-id="' + esc(emp.id) + '" title="Open Schedule &amp; Timeclock Drill-Down">' + esc(emp.name) + ' ↗</button>' +
          '<div style="font-size:11px; color:var(--text-muted);">' + esc(clientListTxt) + (wfListTxt ? (' · ' + esc(wfListTxt)) : '') + '</div>' +
        '</td>' +
        '<td><strong>' + esc(grp.cutoffLabel) + '</strong><div style="font-size:11px; color:var(--text-muted);">' + totalCount + ' logged shift' + (totalCount === 1 ? '' : 's') + '</div></td>' +
        '<td class="tabular"><strong>' + esc(Solari.Time.formatDuration(grp.billableMs, false)) + '</strong> <span style="font-size:11px; color:var(--text-muted);">(' + totalHoursDec + 'h)</span>' + excessTagHtml + '</td>' +
        (isManager ? '<td class="tabular"><strong>$' + grp.revenue.toFixed(2) + '</strong></td>' : '') +
        '<td>' + appSummaryPill + '</td>' +
        '<td>' + signSummaryPill + '</td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="open-timecard-modal" data-emp-id="' + esc(emp.id) + '" data-cutoff-key="' + esc(grp.cutoffKey) + '">📋 Timecard</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Approval Center · Timesheet &amp; Billables</h1>' +
          '<p class="page-subtitle">Consolidated cut-off hours per employee in <strong>' + esc(tz) + '</strong> · Open <strong>Timecard</strong> for schedule drilldown, daily approvals, &amp; timeclock logs</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="wfm-timesheets">← All Timesheets</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="approval-disputes">Dispute &amp; Correction →</button>' +
        '</div>' +
      '</div>' +

      '<div class="' + (isManager ? 'grid-4' : 'grid-3') + '">' +
        '<div class="card kpi-card"><div class="kpi-label">Pending Manager Sign-Off</div><div class="kpi-value tabular">' + pendingCount + '</div><div class="kpi-meta">Cut-off shifts awaiting sign-off</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Signed-Off Billables</div><div class="kpi-value tabular">' + signedCount + '</div><div class="kpi-meta">Manager verified in cut-off</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Cut-off Total Hours</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(totals.billableMs, false)) + '</div><div class="kpi-meta">' + groups.length + ' employee cut-off(s) · ' + filtered.length + ' shifts</div></div>' +
        (isManager ? '<div class="card kpi-card"><div class="kpi-label">Est. Billable Total</div><div class="kpi-value tabular">$' + totals.revenue.toFixed(2) + '</div><div class="kpi-meta">Selected Payroll Cut-off total</div></div>' : '') +
      '</div>' +

      '<div class="card">' +
        '<div class="am-toolbar">' +
          '<div class="am-toolbar-left">' +
            '<h2 class="card-title" style="margin:0;">Cut-off Billable Summary (' + groups.length + ' users · ' + filtered.length + ' shifts)</h2>' +
          '</div>' +
          '<div class="am-toolbar-right">' +
            '<select id="app-billable-emp" class="select" style="width:auto;">' + billEmpOpts + '</select>' +
            '<select id="app-billable-workflow" class="select" style="width:auto;">' + billWfOpts + '</select>' +
            '<select id="app-billable-cutoff" class="select" style="width:auto;">' + billCutoffOpts + '</select>' +
            '<select id="app-billable-filter" class="select" style="width:auto;">' +
              '<option value="All"' + (approvalFilter.billableStatus === 'All' ? ' selected' : '') + '>All Statuses</option>' +
              '<option value="Pending"' + (approvalFilter.billableStatus === 'Pending' ? ' selected' : '') + '>Pending</option>' +
              '<option value="Approved"' + (approvalFilter.billableStatus === 'Approved' ? ' selected' : '') + '>Approved</option>' +
              '<option value="Rejected"' + (approvalFilter.billableStatus === 'Rejected' ? ' selected' : '') + '>Rejected</option>' +
              '<option value="PendingExcess"' + (approvalFilter.billableStatus === 'PendingExcess' ? ' selected' : '') + '>Excess &gt;8h Pending</option>' +
              '<option value="PendingSignOff"' + (approvalFilter.billableStatus === 'PendingSignOff' ? ' selected' : '') + '>Pending Sign-Off</option>' +
              '<option value="SignedOff"' + (approvalFilter.billableStatus === 'SignedOff' ? ' selected' : '') + '>Manager Signed Off</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Employee</th><th>Payroll Cut-off</th><th>Total Hours</th>' +
              (isManager ? '<th>Est. Value</th>' : '') +
              '<th>Approval Summary</th><th>Approval Manager Sign-Off</th><th>Actions</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="' + (isManager ? 7 : 6) + '" class="empty-state">No billable timeclock entries match this cut-off filter.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function renderLeaveAbsence(state) {
    var tz = state.selectedTimezone;
    var activeEmp = Solari.Store.getActiveEmployee();
    var canApprovePto = Solari.Store.hasPermission('approve_pto') || Solari.Store.isSupervisorOrUp();
    var canApproveSwap = Solari.Store.isSupervisorOrUp() || Solari.Store.hasPermission('manage_schedules');

    var ptoRequests = (state.ptoRequests || []).filter(function (r) {
      if (approvalFilter.leaveStatus !== 'All' && r.status !== approvalFilter.leaveStatus) return false;
      return canApprovePto ? true : r.employeeId === activeEmp.id;
    }).slice().sort(function (a, b) {
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

    var swapList = (state.scheduleSwaps || []).filter(function (sw) {
      if (approvalFilter.leaveStatus !== 'All' && sw.status !== approvalFilter.leaveStatus) return false;
      return canApproveSwap ? true : (sw.employeeId === activeEmp.id || sw.targetEmployeeId === activeEmp.id);
    });

    var pendingPto = (state.ptoRequests || []).filter(function (r) {
      return r.status === 'Pending' && (canApprovePto || r.employeeId === activeEmp.id);
    }).length;
    var pendingSwaps = (state.scheduleSwaps || []).filter(function (sw) {
      return sw.status === 'Pending' && (canApproveSwap || sw.employeeId === activeEmp.id || sw.targetEmployeeId === activeEmp.id);
    }).length;

    var ptoRowsHtml = ptoRequests.map(function (req) {
      var emp = getEmployee(state, req.employeeId);
      var bal = Solari.Time.computePtoBalance(emp, state.ptoRequests || []);
      var bucket = req.type === 'sick' ? bal.sick : (req.type === 'personal' ? bal.personal : bal.vacation);
      var rem = bucket ? bucket.remaining : 0;
      var badgeCls = req.status === 'Approved' ? 'status-in' : (req.status === 'Pending' ? 'status-break' : 'status-late');
      return '<tr>' +
        '<td><strong>' + esc(emp.name) + '</strong></td>' +
        '<td><span class="status-pill status-billable">' + esc(req.type) + '</span></td>' +
        '<td class="tabular">' + esc(req.startDate) + (req.endDate !== req.startDate ? ' → ' + esc(req.endDate) : '') + '</td>' +
        '<td class="tabular"><strong>' + req.hours + 'h</strong></td>' +
        '<td class="tabular">' + rem + 'h available</td>' +
        '<td>' + esc(req.reason) + '</td>' +
        '<td><span class="status-pill ' + badgeCls + '">' + esc(req.status) + '</span></td>' +
        '<td style="white-space:nowrap;">' +
          (req.status === 'Pending' && canApprovePto
            ? '<button type="button" class="btn btn-emerald btn-xs" data-action="pto-approve" data-pto-id="' + esc(req.id) + '">Approve</button> ' +
              '<button type="button" class="btn btn-danger btn-xs" data-action="pto-decline" data-pto-id="' + esc(req.id) + '">Decline</button>'
            : '<span style="color:var(--text-muted); font-size:12px;">' + esc(req.status) + '</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    var swapRowsHtml = swapList.map(function (sw) {
      var stCls = sw.status === 'Approved' ? 'status-in' : (sw.status === 'Declined' ? 'status-late' : 'status-break');
      return '<tr>' +
        '<td class="tabular">' + esc(sw.dateKey) + '</td>' +
        '<td><strong>' + esc(sw.employeeName) + '</strong></td>' +
        '<td><span class="status-pill status-billable">' + esc(sw.type) + '</span></td>' +
        '<td>' + esc(sw.targetEmployeeName || 'Open Coverage Pool') + '</td>' +
        '<td>' + esc(sw.reason) + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(sw.status) + '</span></td>' +
        '<td style="white-space:nowrap;">' +
          (sw.status === 'Pending' && canApproveSwap
            ? '<button type="button" class="btn btn-emerald btn-xs" data-action="swap-approve" data-swap-id="' + esc(sw.id) + '">Approve</button> ' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="swap-decline" data-swap-id="' + esc(sw.id) + '">Decline</button>'
            : '<span style="color:var(--text-muted); font-size:12px;">' + esc(sw.status) + '</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Approval Center · Leave &amp; Absence</h1>' +
          '<p class="page-subtitle">' + (canApprovePto ? 'Time-off (PTO / SL) accrual-verified approvals and shift swap / coverage decisions in ' : 'Your filed time-offs, approval status &amp; shift swap coverage in ') + '<strong>' + esc(tz) + '</strong></p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<select id="app-leave-filter" class="select" style="width:auto;">' +
            '<option value="All"' + (approvalFilter.leaveStatus === 'All' ? ' selected' : '') + '>All Requests</option>' +
            '<option value="Pending"' + (approvalFilter.leaveStatus === 'Pending' ? ' selected' : '') + '>Pending Only</option>' +
            '<option value="Approved"' + (approvalFilter.leaveStatus === 'Approved' ? ' selected' : '') + '>Approved</option>' +
            '<option value="Declined"' + (approvalFilter.leaveStatus === 'Declined' ? ' selected' : '') + '>Declined</option>' +
          '</select>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="open-pto-modal">+ Request Leave</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-swap-modal">⇄ Request Swap / Coverage</button>' +
        '</div>' +
      '</div>' +

      '<div class="grid-3">' +
        '<div class="card kpi-card"><div class="kpi-label">Pending Time-Off Requests</div><div class="kpi-value tabular">' + pendingPto + '</div><div class="kpi-meta">PTO / Sick Leave</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Pending Shift Swaps</div><div class="kpi-value tabular">' + pendingSwaps + '</div><div class="kpi-meta">Coverage &amp; Swap queue</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Total Pending Leave Items</div><div class="kpi-value tabular">' + (pendingPto + pendingSwaps) + '</div><div class="kpi-meta">Awaiting supervisor / manager</div></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Time-Off Approvals (' + ptoRequests.length + ')</h2></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Hours</th><th>Accrued Remaining</th><th>Reason</th><th>Status</th><th>Review</th></tr></thead>' +
            '<tbody>' + (ptoRowsHtml || '<tr><td colspan="8" class="empty-state">No time-off requests match this filter.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Shift Swap &amp; Coverage Approvals (' + swapList.length + ')</h2></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Date</th><th>Requester</th><th>Type</th><th>Swap / Cover With</th><th>Reason</th><th>Status</th><th>Review</th></tr></thead>' +
            '<tbody>' + (swapRowsHtml || '<tr><td colspan="7" class="empty-state">No swap or coverage requests match this filter.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function renderDisputesCorrections(state) {
    var tz = state.selectedTimezone;
    var activeEmp = Solari.Store.getActiveEmployee();
    var isManager = Solari.Store.isManagerOrUp();

    var mods = (state.timeclockModifications || []).filter(function (m) {
      if (approvalFilter.disputeStatus !== 'All' && m.status !== approvalFilter.disputeStatus) return false;
      return isManager ? true : m.employeeId === activeEmp.id;
    });

    var disputes = (state.payrollDisputes || []).filter(function (d) {
      if (approvalFilter.disputeStatus !== 'All' && d.status !== approvalFilter.disputeStatus) return false;
      return isManager ? true : d.employeeId === activeEmp.id;
    });

    var pendingMods = (state.timeclockModifications || []).filter(function (m) { return m.status === 'Pending'; }).length;
    var pendingDisp = (state.payrollDisputes || []).filter(function (d) { return d.status === 'Pending'; }).length;

    var modRowsHtml = mods.map(function (req) {
      var stCls = req.status === 'Approved' ? 'status-in' : (req.status === 'Declined' ? 'status-late' : 'status-break');
      var proj = req.requestedProjectId ? Solari.Store.getProjectById(req.requestedProjectId) : null;
      return '<tr>' +
        '<td><strong>' + esc(req.employeeName) + '</strong></td>' +
        '<td class="tabular">' + esc(req.dateKey) + '</td>' +
        '<td class="tabular">' + esc(Solari.Time.formatTimeInZone(req.requestedClockInMs, tz, false)) + ' → ' +
          (req.requestedClockOutMs ? esc(Solari.Time.formatTimeInZone(req.requestedClockOutMs, tz, false)) : '—') +
          '<div style="font-size:11px; color:var(--text-muted);">Break: ' + (req.requestedUnpaidBreakMinutes || 0) + 'm</div>' +
        '</td>' +
        '<td>' + (proj ? esc(proj.client + ' · ' + proj.name) : '—') + '</td>' +
        '<td>' + esc(req.reason) + (req.reviewNote ? '<div style="font-size:11px; color:var(--text-muted);">Reviewer: ' + esc(req.reviewNote) + '</div>' : '') + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(req.status) + '</span>' +
          (req.reviewedBy ? '<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">by ' + esc(req.reviewedBy) + '</div>' : '') +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          (req.status === 'Pending' && isManager
            ? '<button type="button" class="btn btn-emerald btn-xs" data-action="mod-approve" data-mod-id="' + esc(req.id) + '">Approve &amp; Apply</button> ' +
              '<button type="button" class="btn btn-danger btn-xs" data-action="mod-decline" data-mod-id="' + esc(req.id) + '">Decline</button>'
            : '<span style="font-size:12px; color:var(--text-muted);">' + (req.status === 'Pending' ? 'Awaiting Manager+' : esc(req.status)) + '</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    var disputeRowsHtml = disputes.map(function (d) {
      var stCls = d.status === 'Approved' ? 'status-in' : (d.status === 'Rejected' ? 'status-late' : 'status-break');
      return '<tr>' +
        '<td><strong>' + esc(d.employeeName) + '</strong><div style="font-size:11px; color:var(--text-muted);">' + esc(d.cutoffLabel) + '</div></td>' +
        '<td class="tabular">' + esc(d.dateKey) + '</td>' +
        '<td><span class="status-pill status-billable">' + esc(d.category) + '</span></td>' +
        '<td class="tabular">' + Number(d.claimedHours || 0).toFixed(2) + 'h · ₱' + Number(d.claimedAmountPhp || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</td>' +
        '<td>' + esc(d.reason) +
          (d.attachmentName
            ? '<div style="margin-top:4px; font-size:11.5px;">' +
                (d.attachmentData
                  ? '<a href="' + esc(d.attachmentData) + '" download="' + esc(d.attachmentName) + '" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:600; text-decoration:underline;">📎 ' + esc(d.attachmentName) + '</a>'
                  : '<span style="color:var(--text-muted);">📎 ' + esc(d.attachmentName) + '</span>') +
              '</div>'
            : '') +
          (d.resolutionNote ? '<div style="font-size:11px; color:var(--text-muted);">Resolution: ' + esc(d.resolutionNote) + '</div>' : '') + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(d.status) + '</span>' +
          (d.reviewedBy ? '<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">by ' + esc(d.reviewedBy) + '</div>' : '') +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          (d.status === 'Pending' && isManager
            ? '<button type="button" class="btn btn-emerald btn-xs" data-action="open-dispute-review-modal" data-dispute-id="' + esc(d.id) + '">Review &amp; Approve</button>'
            : '<span style="font-size:12px; color:var(--text-muted);">' + (d.status === 'Pending' ? 'Awaiting Manager+' : esc(d.status)) + '</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Approval Center · Dispute &amp; Correction</h1>' +
          '<p class="page-subtitle">Timecard / timesheet correction requests &amp; payroll dispute review (Manager and up approval) in <strong>' + esc(tz) + '</strong></p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<select id="app-dispute-filter" class="select" style="width:auto;">' +
            '<option value="All"' + (approvalFilter.disputeStatus === 'All' ? ' selected' : '') + '>All Items</option>' +
            '<option value="Pending"' + (approvalFilter.disputeStatus === 'Pending' ? ' selected' : '') + '>Pending Only</option>' +
            '<option value="Approved"' + (approvalFilter.disputeStatus === 'Approved' ? ' selected' : '') + '>Approved</option>' +
            '<option value="Declined"' + (approvalFilter.disputeStatus === 'Declined' ? ' selected' : '') + '>Declined / Rejected</option>' +
          '</select>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-timeclock-mod-modal">✎ Request Timecard Correction</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="open-payroll-dispute-modal">+ Submit Payroll Dispute</button>' +
        '</div>' +
      '</div>' +

      '<div class="grid-3">' +
        '<div class="card kpi-card"><div class="kpi-label">Pending Timecard Corrections</div><div class="kpi-value tabular">' + pendingMods + '</div><div class="kpi-meta">Manager+ approval updates timesheet</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Pending Payroll Disputes</div><div class="kpi-value tabular">' + pendingDisp + '</div><div class="kpi-meta">Payroll review &amp; adjustment</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Your Review Authority</div><div class="kpi-value" style="font-size:18px;">' + (isManager ? 'Manager+ (Approver)' : 'Requester (View Own)') + '</div><div class="kpi-meta">Timeclock mods &amp; disputes require Manager+</div></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Timecard / Timesheet Correction Approvals (' + mods.length + ')</h2></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Employee</th><th>Date</th><th>Requested Window &amp; Break</th><th>Workflow</th><th>Reason</th><th>Status</th><th>Manager Decision</th></tr></thead>' +
            '<tbody>' + (modRowsHtml || '<tr><td colspan="7" class="empty-state">No timecard modification requests submitted yet.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Payroll Dispute Review &amp; Approval (' + disputes.length + ')</h2></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Employee / Cutoff</th><th>Date</th><th>Category</th><th>Claimed Impact</th><th>Explanation / Resolution</th><th>Status</th><th>Review</th></tr></thead>' +
            '<tbody>' + (disputeRowsHtml || '<tr><td colspan="7" class="empty-state">No payroll disputes filed yet.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function buildTimecardModalData(state, empId, cutoffKey) {
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var now = Solari.Time.now();
    var emp = getEmployee(state, empId);
    var cutoffOptions = Solari.Time.getPayrollCutoffOptions ? Solari.Time.getPayrollCutoffOptions(now, tz, 6) : [];
    var parts = String(cutoffKey || '').split('::');
    var startKey = parts[0] && parts[0] !== 'all' && parts[0] !== 'All' ? parts[0] : '';
    var endKey = parts[1] && parts[1] !== 'all' && parts[1] !== 'All' ? parts[1] : '';
    if (!startKey || !endKey) {
      var curCo = Solari.Time.getCutoffPeriod ? Solari.Time.getCutoffPeriod(now, tz) : null;
      if (curCo) {
        startKey = curCo.startKey;
        endKey = curCo.endKey;
      }
    }
    var effectiveKey = startKey && endKey ? (startKey + '::' + endKey) : 'All';
    var matchedOpt = cutoffOptions.find(function (co) { return (co.startKey + '::' + co.endKey) === effectiveKey; });
    var cutoffLabel = matchedOpt ? matchedOpt.label : (startKey && endKey ? (startKey + ' – ' + endKey) : 'All Payroll Cut-offs');

    var dayMap = {};
    function ensureDay(dk) {
      if (!dayMap[dk]) {
        var wd = '';
        try {
          var dt = new Date(dk + 'T12:00:00Z');
          wd = dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
        } catch (e) {}
        dayMap[dk] = { dateKey: dk, weekday: wd, schedules: [], shifts: [] };
      }
      return dayMap[dk];
    }

    (state.schedules || []).forEach(function (sc) {
      if (!sc || sc.employeeId !== empId) return;
      var dk = sc.dateKey || '';
      if (!dk) return;
      if (startKey && dk < startKey) return;
      if (endKey && dk > endKey) return;
      ensureDay(dk).schedules.push(sc);
    });

    var totalBillableMs = 0;
    var totalExcessMs = 0;
    var totalRevenue = 0;
    var shiftCount = 0;
    var pendingCount = 0;
    var approvedCount = 0;
    var signedCount = 0;
    var shiftIds = [];
    var pendingShiftIds = [];
    var unsignedShiftIds = [];

    (state.shifts || []).forEach(function (sh) {
      if (!sh || sh.employeeId !== empId || !isBillableShift(sh, now)) return;
      if (approvalFilter.billableWorkflowId && approvalFilter.billableWorkflowId !== 'All') {
        var hasWf = (sh.segments || []).some(function (sg) { return sg && sg.projectId === approvalFilter.billableWorkflowId; });
        if (!hasWf) return;
      }
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      if (startKey && dk < startKey) return;
      if (endKey && dk > endKey) return;
      var m = Solari.Time.getShiftMetrics(sh, now);
      var primaryProj = sh.segments && sh.segments[0] ? Solari.Store.getProjectById(sh.segments[0].projectId) : Solari.Data.PROJECTS[0];
      var status = sh.approvalStatus || 'Pending';
      var signOff = sh.managerSignOff && sh.managerSignOff.by ? sh.managerSignOff : null;

      totalBillableMs += (m.billableMs || 0);
      totalExcessMs += (m.excessBillableMs || 0);
      totalRevenue += (m.revenue || 0);
      shiftCount++;
      shiftIds.push(sh.id);
      if (status === 'Approved') approvedCount++;
      if (status === 'Pending') {
        pendingCount++;
        pendingShiftIds.push(sh.id);
      }
      if (signOff) signedCount++;
      else unsignedShiftIds.push(sh.id);

      ensureDay(dk).shifts.push({
        shift: sh,
        metrics: m,
        primaryProj: primaryProj,
        status: status,
        signOff: signOff
      });
    });

    var days = Object.keys(dayMap).sort().map(function (dk) {
      var d = dayMap[dk];
      d.shifts.sort(function (a, b) { return (a.shift.clockInMs || 0) - (b.shift.clockInMs || 0); });
      return d;
    });

    var scheduledDaysCount = days.filter(function (d) { return d.schedules.length > 0; }).length;

    return {
      emp: emp,
      tz: tz,
      cutoffKey: effectiveKey,
      cutoffLabel: cutoffLabel,
      startKey: startKey,
      endKey: endKey,
      totalBillableMs: totalBillableMs,
      totalExcessMs: totalExcessMs,
      totalRevenue: totalRevenue,
      shiftCount: shiftCount,
      scheduledDaysCount: scheduledDaysCount,
      pendingCount: pendingCount,
      approvedCount: approvedCount,
      signedCount: signedCount,
      shiftIds: shiftIds,
      pendingShiftIds: pendingShiftIds,
      unsignedShiftIds: unsignedShiftIds,
      days: days
    };
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Approvals = {
    renderTimesheetBillables: renderTimesheetBillables,
    buildTimecardModalData: buildTimecardModalData,
    renderLeaveAbsence: renderLeaveAbsence,
    renderDisputesCorrections: renderDisputesCorrections,
    setBillableFilter: function (v) { approvalFilter.billableStatus = v || 'All'; },
    setBillableCutoff: function (v) { approvalFilter.billableCutoff = v || 'All'; },
    setBillableCadence: function (v) { approvalFilter.billableCutoff = v || 'All'; },
    setBillableEmployee: function (v) { approvalFilter.billableEmployeeId = v || 'All'; },
    setBillableWorkflow: function (v) { approvalFilter.billableWorkflowId = v || 'All'; },
    setLeaveFilter: function (v) { approvalFilter.leaveStatus = v || 'All'; },
    setDisputeFilter: function (v) { approvalFilter.disputeStatus = v || 'All'; }
  };
})(window);
