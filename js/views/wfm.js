(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var wfmFilter = {
    scheduleMode: 'weekly',
    scheduleOffset: 0,
    scheduleEmployeeId: '',
    scheduleWorkflowId: 'All',
    scheduleSort: 'name',
    copiedScheduleId: '',
    payPeriod: '',
    tsCustomStart: '',
    tsCustomEnd: '',
    tsStatus: 'All',
    tsCadence: 'All',
    tsWorkflowId: 'All',
    tsEmployeeId: 'All',
    tsCategoryTab: 'all'
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getProject(projectId) {
    return Solari.Store.getProjectById(projectId);
  }

  function getEmployee(state, employeeId) {
    return state.employees.find(function (e) { return e.id === employeeId; }) || state.employees[0];
  }

  function renderTimeclock(state) {
    var emp = Solari.Store.getActiveEmployee();
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var openShift = Solari.Store.getOpenShift(emp.id);
    var metrics = openShift ? Solari.Time.getShiftMetrics(openShift, now) : null;
    var activeBreak = metrics ? metrics.activeBreak : null;
    var activeSegment = openShift && openShift.segments && openShift.segments.length
      ? openShift.segments[openShift.segments.length - 1]
      : null;

    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var todayShifts = state.shifts.filter(function (sh) {
      return sh.employeeId === emp.id && Solari.Time.getDateKeyInZone(sh.clockInMs, tz) === todayKey;
    });
    var todaySummary = Solari.Time.summarizeShifts(todayShifts, now);

    var weekKeys = {};
    for (var i = 0; i < 7; i++) weekKeys[Solari.Time.shiftDateKey(todayKey, -i)] = true;
    var weekShifts = state.shifts.filter(function (sh) {
      return sh.employeeId === emp.id && weekKeys[Solari.Time.getDateKeyInZone(sh.clockInMs, tz)];
    });
    var weekSummary = Solari.Time.summarizeShifts(weekShifts, now);
    var prevDaySummary = Solari.Time.getPreviousDaySummary(state, emp.id, tz, now);
    var ptoBalance = Solari.Time.computePtoBalance(emp, state.ptoRequests);

    var activeBrkOver = (openShift && activeBreak && Solari.Time.getBreakOvertimeInfo)
      ? Solari.Time.getBreakOvertimeInfo(activeBreak, now)
      : null;
    var isActiveBrkOver = Boolean(activeBrkOver && activeBrkOver.isOver);
    var statusPillHtml = '<span class="status-pill status-out"><span class="dot"></span>Clocked Out</span>';
    if (openShift && activeBreak) {
      if (activeBreak.isCoaching) {
        statusPillHtml = '<span class="status-pill status-pto"><span class="dot"></span>Coaching</span>';
      } else if (isActiveBrkOver) {
        statusPillHtml = '<span class="status-pill status-late status-overbreak"><span class="dot"></span>' + esc(activeBrkOver.label) + ' · ' + esc(activeBreak.name) + ' (+' + esc(Solari.Time.formatDuration(activeBrkOver.overMs, false)) + ')</span>';
      } else {
        statusPillHtml = '<span class="status-pill status-break"><span class="dot"></span>On Break · ' + esc(activeBreak.name) + '</span>';
      }
    } else if (openShift) {
      statusPillHtml = '<span class="status-pill status-in"><span class="dot"></span>Clocked In · Active</span>';
    }

    var assignedProjects = Solari.Store.getAssignedWorkflowsForEmployee
      ? Solari.Store.getAssignedWorkflowsForEmployee(emp)
      : Solari.Store.getAllProjects();
    var mgmtProjects = Solari.Store.getSolariManagementWorkflows
      ? Solari.Store.getSolariManagementWorkflows()
      : [];
    var allProjects = assignedProjects.concat(mgmtProjects);
    if (activeSegment) {
      var curSegProj = getProject(activeSegment.projectId);
      if (curSegProj && !allProjects.some(function (p) { return p.id === curSegProj.id; })) {
        allProjects = [curSegProj].concat(allProjects);
      }
    }
    var assignedClientsMap = {};
    allProjects.forEach(function (p) { assignedClientsMap[p.client] = true; });
    var assignedClients = (Solari.Store.getClients ? Solari.Store.getClients() : Solari.Data.CLIENTS)
      .filter(function (c) { return assignedClientsMap[c.name]; });
    if (assignedClientsMap['Solari Management'] && !assignedClients.some(function (c) { return c.name === 'Solari Management'; })) {
      assignedClients.push({ name: 'Solari Management' });
    }
    if (!assignedClients.length && allProjects.length) {
      assignedClients = [{ name: allProjects[0].client }];
    }

    var projectOptionsHtml = function (selectedId, clientFilter) {
      var list = clientFilter
        ? allProjects.filter(function (p) { return p.client === clientFilter; })
        : allProjects;
      return list.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (p.id === selectedId ? ' selected' : '') + '>' +
          esc(p.name) + (p.defaultBillable ? ' (Billable)' : ' (Internal)') +
          '</option>';
      }).join('');
    };

    var clockControlsHtml = '';
    if (!openShift) {
      clockControlsHtml =
        '<div style="padding:14px 16px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-md); display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">' +
          '<div>' +
            '<div style="font-weight:600; font-size:13.5px;">Ready to start your shift?</div>' +
            '<div style="font-size:12.5px; color:var(--text-secondary);">Choose one of your assigned workflows and login status when clocking in.</div>' +
          '</div>' +
          '<div class="clock-controls-row">' +
            '<button type="button" class="btn btn-emerald" data-action="open-clockin-modal">Clock In</button>' +
            (Solari.Store.hasPermission('log_manual_shift')
              ? '<button type="button" class="btn btn-secondary" data-action="open-manual-shift">+ Log Past Shift</button>'
              : '') +
          '</div>' +
        '</div>';
    } else if (activeBreak) {
      var brkElapsed = now - activeBreak.startMs;
      clockControlsHtml =
        '<div class="card' + (isActiveBrkOver ? ' break-card-overbreak' : '') + '" data-live-break-card="1" style="background: ' + (isActiveBrkOver ? 'var(--rose-soft)' : 'var(--amber-soft)') + '; border-color: ' + (isActiveBrkOver ? '#ef4444' : 'var(--amber-border)') + '; padding: 16px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">' +
            '<div>' +
              '<div style="font-weight:700; color:' + (isActiveBrkOver ? '#991b1b' : '#92400e') + ';">' + (isActiveBrkOver ? (esc(activeBrkOver.label.toUpperCase()) + ' (+' + esc(Solari.Time.formatDuration(activeBrkOver.overMs, false)) + '): ') : 'Active Break: ') + esc(activeBreak.name) + ' (' + (activeBreak.paid ? 'Paid' : 'Unpaid') + ')</div>' +
              '<div style="font-size:12.5px; color:' + (isActiveBrkOver ? '#b91c1c' : '#b45309') + ';">Started at ' + esc(Solari.Time.formatTimeInZone(activeBreak.startMs, tz, false)) +
              (activeBreak.expectedMinutes ? ' · Target ' + activeBreak.expectedMinutes + 'm' : '') + '</div>' +
            '</div>' +
            '<div class="tabular" data-live-break-timer style="font-size:24px; font-weight:700; color:' + (isActiveBrkOver ? '#991b1b' : '#92400e') + ';">' +
              esc(Solari.Time.formatDuration(brkElapsed, true)) +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="clock-controls-row">' +
          '<button type="button" class="btn btn-primary" data-action="end-break">End Break &amp; Resume ' + esc(openShift.loginStatus || 'Work') + '</button>' +
          '<button type="button" class="btn btn-danger" data-action="clock-out">Clock Out</button>' +
        '</div>';
    } else {
      var curProj = getProject(activeSegment ? activeSegment.projectId : allProjects[0].id);
      var curProjId = curProj.id;
      var curClient = curProj.client;
      var isMgmtCur = curClient === 'Solari Management' || String(curProjId || '').indexOf('solari-mgmt-') === 0;
      var curBillable = isMgmtCur ? false : (activeSegment ? !!activeSegment.billable : !!curProj.defaultBillable);
      var clientOptionsHtml = assignedClients.map(function (c) {
        return '<option value="' + esc(c.name) + '"' + (c.name === curClient ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      }).join('');

      var breakButtonsHtml = Solari.Data.BREAK_TYPES.map(function (b) {
        return '<button type="button" class="break-option" data-action="start-break" data-break-id="' + esc(b.id) + '">' +
          '<div class="break-option-title">' + esc(b.name) + ' · ' + b.expectedMinutes + 'm</div>' +
          '<div class="break-option-meta">' + (b.paid ? 'Paid break' : 'Unpaid break (deducted)') + '</div>' +
        '</button>';
      }).join('');

      clockControlsHtml =
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:10px 12px; background:var(--emerald-soft); border:1px solid var(--emerald-border); border-radius:var(--radius-sm);">' +
          '<div style="font-size:13px; color:#065f46;">Active Context: <strong>' + esc(curProj.client) + ' — ' + esc(curProj.name) + '</strong></div>' +
          '<span class="status-pill ' + (curBillable ? 'status-billable' : 'status-out') + '">' + (curBillable ? 'Billable' : 'Non-Billable') + '</span>' +
        '</div>' +
        '<div class="shift-config-grid">' +
          '<div class="form-group">' +
            '<label class="form-label" for="switch-client">Client</label>' +
            '<select id="switch-client" class="select">' + clientOptionsHtml + '</select>' +
          '</div>' +
          '<div class="form-group">' +
            '<label class="form-label" for="switch-project">Workflow</label>' +
            '<select id="switch-project" class="select">' + projectOptionsHtml(curProjId, curClient) + '</select>' +
          '</div>' +
          '<label class="checkbox-pill">' +
            '<input id="switch-billable" type="checkbox"' + (curBillable ? ' checked' : '') + (isMgmtCur ? ' disabled' : '') + ' />' +
            '<span>' + (isMgmtCur ? 'Non-Billable (Internal)' : 'Billable') + '</span>' +
          '</label>' +
        '</div>' +
        '<div class="form-group">' +
          '<label class="form-label" for="switch-note">Task Switch Note</label>' +
          '<input id="switch-note" class="input" type="text" placeholder="Optional note when switching workflow mid-shift..." />' +
        '</div>' +
        '<div class="clock-controls-row">' +
          '<button type="button" class="btn btn-secondary" data-action="switch-segment">Switch Workflow / Billable Mode</button>' +
          '<button type="button" class="btn btn-danger" data-action="clock-out">Clock Out</button>' +
        '</div>' +
        '<div>' +
          '<div class="form-label" style="margin-bottom:8px;">Select a Break</div>' +
          '<div class="break-grid">' + breakButtonsHtml + '</div>' +
        '</div>';
    }

    var timelineHtml = '';
    if (todayShifts.length === 0) {
      timelineHtml = '<div class="empty-state">No shifts logged today in ' + esc(tz) + ' yet.</div>';
    } else {
      timelineHtml = todayShifts.map(function (sh) {
        var m = Solari.Time.getShiftMetrics(sh, now);
        var segRows = (sh.segments || []).map(function (seg) {
          var proj = getProject(seg.projectId);
          return '<div style="display:flex; justify-content:space-between; gap:8px; padding:6px 0; border-bottom:1px dashed var(--border); font-size:12.5px;">' +
            '<div><strong>' + esc(proj.client) + '</strong> · ' + esc(proj.name) +
              (seg.note ? '<div style="color:var(--text-muted);">' + esc(seg.note) + '</div>' : '') +
            '</div>' +
            '<div style="text-align:right; white-space:nowrap;">' +
              '<span class="status-pill ' + (seg.billable ? 'status-billable' : 'status-out') + '" style="padding:2px 7px; font-size:11px;">' +
                (seg.billable ? 'Billable' : 'Non-Billable') +
              '</span>' +
              '<div class="tabular" style="color:var(--text-muted); margin-top:2px;">' +
                esc(Solari.Time.formatTimeInZone(seg.startMs, tz, false)) + ' – ' +
                (seg.endMs ? esc(Solari.Time.formatTimeInZone(seg.endMs, tz, false)) : 'Now') +
              '</div>' +
            '</div>' +
          '</div>';
        }).join('');

        var brkRows = (sh.breaks || []).map(function (b) {
          var dur = (b.endMs || now) - b.startMs;
          var bOver = Solari.Time.getBreakOvertimeInfo ? Solari.Time.getBreakOvertimeInfo(b, now) : null;
          var isBOver = Boolean(bOver && bOver.isOver);
          return '<span class="status-pill ' + (isBOver ? 'status-late status-overbreak' : 'status-break') + '" style="font-size:11px;">' +
            (isBOver ? (esc(bOver.label) + ' · ') : '') + esc(b.name) + ' (' + esc(Solari.Time.formatDuration(dur, false)) +
            (isBOver ? (' · +' + esc(Solari.Time.formatDuration(bOver.overMs, false))) : '') + ' · ' + (b.paid ? 'Paid' : 'Unpaid') + ')' +
          '</span>';
        }).join(' ');

        return '<div style="padding:10px 0; border-bottom:1px solid var(--border);">' +
          '<div style="display:flex; justify-content:space-between; margin-bottom:6px;">' +
            '<strong>' + esc(Solari.Time.formatTimeInZone(sh.clockInMs, tz, false)) + ' → ' +
              (sh.clockOutMs ? esc(Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false)) : 'Active') + '</strong>' +
            '<span class="tabular" style="font-weight:600;">Net: ' + esc(Solari.Time.formatDuration(m.netWorkedMs, false)) + '</span>' +
          '</div>' +
          segRows +
          (brkRows ? '<div style="margin-top:8px; display:flex; flex-wrap:wrap; gap:6px;">' + brkRows + '</div>' : '') +
        '</div>';
      }).join('');
    }

    var payrollScope = Solari.Store.isManagerOrUp() ? state.employees : [emp];
    var payrollInfo = Solari.Time.computeCutoffPayroll(payrollScope, state.shifts, state.ptoRequests, now, tz);
    var runningPayrollStr = '₱' + payrollInfo.totalEarnedPhp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    // Live Status Dashboard moved from Schedules to Timeclock
    var liveScopeEmps = Solari.Store.getVisibleEmployeesForHome
      ? Solari.Store.getVisibleEmployeesForHome(emp)
      : [emp];
    var canChangeLiveStatus = Solari.Store.isSupervisorOrUp();
    var liveActiveCount = 0;
    var liveStatusRows = liveScopeEmps.map(function (te) {
      var tOpen = Solari.Store.getOpenShift(te.id);
      var onPto = Solari.Time.isDateOnApprovedPto(state.ptoRequests, te.id, todayKey);
      var badge = '<span class="status-pill status-out"><span class="dot"></span>Off Shift</span>';
      var wfText = '—';
      var durText = '—';
      var curLiveMode = 'ClockOut';
      var tOver = null;
      var isTOver = false;
      if (tOpen) {
        liveActiveCount++;
        var tBrk = (tOpen.breaks || []).find(function (b) { return !b.endMs; });
        tOver = tBrk && Solari.Time.getBreakOvertimeInfo ? Solari.Time.getBreakOvertimeInfo(tBrk, now) : null;
        isTOver = Boolean(tOver && tOver.isOver);
        var tSeg = tOpen.segments && tOpen.segments.length ? tOpen.segments[tOpen.segments.length - 1] : null;
        var tProj = tSeg ? getProject(tSeg.projectId) : null;
        wfText = tProj ? (tProj.client + ' · ' + tProj.name) : 'Assigned Workflow';
        durText = Solari.Time.formatDuration(now - tOpen.clockInMs, false);
        curLiveMode = tBrk ? tBrk.typeId : (tOpen.loginStatus || 'Work');
        badge = tBrk
          ? (isTOver
              ? '<span class="status-pill status-late status-overbreak"><span class="dot"></span>' + esc(tOver.label) + ' · ' + esc(tBrk.name) + ' (+' + esc(Solari.Time.formatDuration(tOver.overMs, false)) + ')</span>'
              : '<span class="status-pill status-break"><span class="dot"></span>On Break · ' + esc(tBrk.name) + '</span>')
          : '<span class="status-pill status-in"><span class="dot"></span>' + esc(tOpen.loginStatus || 'Work') + '</span>';
      } else if (onPto) {
        badge = '<span class="status-pill status-pto"><span class="dot"></span>Approved PTO</span>';
      }
      var statusControlHtml = canChangeLiveStatus
        ? '<select class="select" style="padding:4px 8px; font-size:12px; width:auto;" data-action="live-set-status" data-emp-id="' + esc(te.id) + '" aria-label="Change status for ' + esc(te.name) + '">' +
            '<option value="Work"' + (curLiveMode === 'Work' ? ' selected' : '') + '>Work (Active)</option>' +
            '<option value="Training"' + (curLiveMode === 'Training' ? ' selected' : '') + '>Training</option>' +
            '<option value="Coaching"' + (curLiveMode === 'Coaching' ? ' selected' : '') + '>Coaching</option>' +
            '<option value="Huddle"' + (curLiveMode === 'Huddle' ? ' selected' : '') + '>Huddle</option>' +
            '<option value="break-10"' + (curLiveMode === 'break-10' || curLiveMode === 'short-15' ? ' selected' : '') + '>Break (10 mins · Paid)</option>' +
            '<option value="lunch-60"' + (curLiveMode === 'lunch-60' || curLiveMode === 'lunch-30' || curLiveMode === 'meal-60' ? ' selected' : '') + '>Lunch Break (1 hr · Unpaid)</option>' +
            '<option value="lunch-60-paid"' + (curLiveMode === 'lunch-60-paid' ? ' selected' : '') + '>Lunch Break (1 hr · Billable)</option>' +
            '<option value="bio-5"' + (curLiveMode === 'bio-5' || curLiveMode === 'bio-10' ? ' selected' : '') + '>Bio Break (5 mins · Paid)</option>' +
            '<option value="ClockOut"' + (curLiveMode === 'ClockOut' ? ' selected' : '') + '>Off Shift (Clock Out)</option>' +
          '</select>'
        : '';
      return '<tr' + (isTOver ? ' class="row-overbreak"' : '') + ' data-tc-live-row="' + esc(te.id) + '">' +
        '<td><strong>' + esc(te.name) + '</strong>' + (isTOver ? ' <span class="status-pill status-late" style="font-size:10px; padding:1px 6px;">' + esc(tOver.label.toUpperCase()) + '</span>' : '') + '<div style="font-size:11px; color:var(--text-muted);">' + esc(te.location) + ' · ' + esc(te.timezone) + '</div></td>' +
        '<td><div data-tc-live-status="' + esc(te.id) + '">' + badge + '</div>' + (statusControlHtml ? '<div style="margin-top:4px;">' + statusControlHtml + '</div>' : '') + '</td>' +
        '<td>' + esc(wfText) + '</td>' +
        '<td class="tabular" data-tc-live-elapsed="' + esc(te.id) + '">' + esc(durText) + '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">WFM · Timeclock</h1>' +
          '<p class="page-subtitle">Tracking for <strong>' + esc(emp.name) + '</strong> in <strong>' + esc(tz) + '</strong> (' + esc(Solari.Time.getZoneOffsetLabel(now, tz)) + ') · Live shift &amp; break tracking</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-timeclock-mod-modal">✎ Request Timeclock Mod</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-pto-modal">+ Request PTO</button>' +
          (Solari.Store.hasPermission('dispatch_alerts')
            ? '<button type="button" class="btn btn-primary btn-sm" data-action="notify-all-prev-day">Send Yesterday\'s Hours Alerts</button>'
            : '') +
        '</div>' +
      '</div>' +

      '<div class="grid-4">' +
        '<div class="card kpi-card"><div class="kpi-label">Today Net Worked</div><div class="kpi-value tabular" data-live-today-net>' + esc(Solari.Time.formatDuration(todaySummary.netWorkedMs, false)) + '</div><div class="kpi-meta tabular">Unpaid breaks: ' + esc(Solari.Time.formatDuration(todaySummary.unpaidBreakMs, false)) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Yesterday Total</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(prevDaySummary.netWorkedMs, false)) + '</div><div class="kpi-meta">' + esc(prevDaySummary.formattedDate) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Running Payroll Amount</div><div class="kpi-value tabular">' + esc(runningPayrollStr) + '</div><div class="kpi-meta tabular">' + esc(payrollInfo.period.label) + ' · Payday ' + esc(payrollInfo.period.paydayLabel) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Available PTO</div><div class="kpi-value tabular">' + ptoBalance.vacation.remaining + 'h</div><div class="kpi-meta tabular">Sick: ' + ptoBalance.sick.remaining + 'h · Cycles: ' + ptoBalance.cyclesWorked + '</div></div>' +
      '</div>' +

      '<div class="grid-main">' +
        '<div class="clock-hero">' +
          (!openShift
            ? '<div class="clock-hero-top">' +
                '<div>' +
                  '<div class="clock-big-time tabular" data-live-clock>' + esc(Solari.Time.formatTimeInZone(now, tz, true)) + '</div>' +
                  '<div class="clock-date-meta" data-live-date>' + esc(Solari.Time.formatDateInZone(now, tz)) + ' · ' + esc(tz) + '</div>' +
                '</div>' +
                statusPillHtml +
              '</div>'
            : '<div class="clock-hero-top">' +
                '<div>' +
                  '<div style="font-size:15px; font-weight:700; color:var(--text);">Shift Controls &amp; Workflow Switcher</div>' +
                  '<div style="font-size:12.5px; color:var(--text-secondary);">Live shift timer and quick Break / Coaching / Clock Out menu are active in the top bar.</div>' +
                '</div>' +
                statusPillHtml +
              '</div>') +

          clockControlsHtml +
        '</div>' +

        '<div style="display:flex; flex-direction:column; gap:18px;">' +
          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Today\'s Activity (' + esc(todayKey) + ')</h2><button type="button" class="btn-ghost btn-xs" data-view-jump="wfm-timesheets">Timesheets →</button></div>' +
            timelineHtml +
          '</div>' +
          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Previous Day Hours Summary</h2><span class="status-pill status-billable">' + esc(prevDaySummary.dateKey) + '</span></div>' +
            '<div class="grid-2" style="gap:10px;">' +
              '<div style="padding:10px; background:var(--surface-subtle); border-radius:8px;"><div class="kpi-label">Net Worked</div><div class="tabular" style="font-size:18px; font-weight:700;">' + esc(Solari.Time.formatDuration(prevDaySummary.netWorkedMs, false)) + '</div></div>' +
              '<div style="padding:10px; background:var(--surface-subtle); border-radius:8px;"><div class="kpi-label">Billable Hours</div><div class="tabular" style="font-size:18px; font-weight:700;">' + esc(Solari.Time.formatDuration(prevDaySummary.billableMs, false)) + '</div></div>' +
            '</div>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="notify-single-prev-day" style="width:100%; margin-top:12px;">Notify ' + esc(emp.name) + ' Now</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Live Status Dashboard</h2><span class="status-pill status-in tabular">' + liveActiveCount + ' / ' + liveScopeEmps.length + ' Active</span></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Live Status</th><th>Workflow</th><th>Duration</th></tr></thead><tbody>' + liveStatusRows + '</tbody></table></div>' +
      '</div>';
  }

  function renderSchedules(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var anchorKey = Solari.Time.shiftDateKey(todayKey, wfmFilter.scheduleOffset || 0);
    var activeEmp = Solari.Store.getActiveEmployee();
    var canAddSched = Solari.Store.isSupervisorOrUp() || Solari.Store.hasPermission('manage_schedules');
    var canEditSched = Solari.Store.isManagerOrUp();
    var canSeeTeam = Solari.Store.hasPermission('view_attendance') || Solari.Store.hasPermission('view_team_timesheets');
    var isEmpActiveForSched = function (e) {
      if (!e) return false;
      var st = String(e.status || 'Active').trim().toLowerCase();
      return st === 'active';
    };
    var visibleEmployees = (canSeeTeam ? state.employees : [activeEmp]).filter(isEmpActiveForSched);
    var allSchedProjs = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : ((Solari.Data && Solari.Data.PROJECTS) || []);
    if (wfmFilter.scheduleWorkflowId && wfmFilter.scheduleWorkflowId !== 'All') {
      visibleEmployees = visibleEmployees.filter(function (e) {
        if (!e) return false;
        var hasAssigned = Array.isArray(e.assignedWorkflows) && e.assignedWorkflows.indexOf(wfmFilter.scheduleWorkflowId) !== -1;
        var hasAlloc = Array.isArray(e.allocations) && e.allocations.some(function (a) { return a && a.projectId === wfmFilter.scheduleWorkflowId; });
        return hasAssigned || hasAlloc;
      });
    }
    if (wfmFilter.scheduleSort === 'workflow') {
      var getPrimaryWfName = function (empObj) {
        var firstWfId = empObj && Array.isArray(empObj.assignedWorkflows) && empObj.assignedWorkflows[0];
        var pObj = firstWfId ? allSchedProjs.find(function (p) { return p && p.id === firstWfId; }) : null;
        return pObj ? (pObj.client + ' · ' + pObj.name) : (firstWfId || 'zzz');
      };
      visibleEmployees.sort(function (a, b) {
        var wa = getPrimaryWfName(a);
        var wb = getPrimaryWfName(b);
        if (wa !== wb) return wa.localeCompare(wb);
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
    }
    var schedWfOpts = '<option value="All"' + (wfmFilter.scheduleWorkflowId === 'All' ? ' selected' : '') + '>All Workflows</option>' +
      allSchedProjs.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (wfmFilter.scheduleWorkflowId === p.id ? ' selected' : '') + '>' + esc(p.client + ' · ' + p.name) + '</option>';
      }).join('');
    var mode = wfmFilter.scheduleMode || 'weekly';
    if (wfmFilter.scheduleEmployeeId && !visibleEmployees.some(function (e) { return e.id === wfmFilter.scheduleEmployeeId; })) {
      wfmFilter.scheduleEmployeeId = '';
    }
    var drillEmp = wfmFilter.scheduleEmployeeId
      ? visibleEmployees.find(function (e) { return e.id === wfmFilter.scheduleEmployeeId; })
      : null;

    var legendHtml =
      '<div style="display:flex; flex-wrap:wrap; gap:10px; font-size:12px; align-items:center;">' +
        '<span class="cal-legend-pill cal-green">On Time</span>' +
        '<span class="cal-legend-pill cal-orange">Late (&gt;10m)</span>' +
        '<span class="cal-legend-pill cal-red">Missed / No Clock-In</span>' +
        '<span class="cal-legend-pill cal-gray">Past Date (Off)</span>' +
        '<span class="cal-legend-pill cal-white">Future Scheduled</span>' +
        '<span class="cal-legend-pill cal-pto">Approved PTO</span>' +
        '<span class="cal-holiday-pill" style="margin:0;">US Holiday</span>' +
      '</div>';

    var anchorYear = Number(anchorKey.slice(0, 4)) || new Date(now).getUTCFullYear();
    var holidaysMap = (Solari.Store && typeof Solari.Store.getAllHolidaysMap === 'function')
      ? Solari.Store.getAllHolidaysMap(anchorYear)
      : (Solari.Time.getUsHolidaysMap
          ? Object.assign({}, Solari.Time.getUsHolidaysMap(anchorYear - 1), Solari.Time.getUsHolidaysMap(anchorYear), Solari.Time.getUsHolidaysMap(anchorYear + 1))
          : {});
    var copiedSched = wfmFilter.copiedScheduleId
      ? (state.schedules || []).find(function (sc) { return sc.id === wfmFilter.copiedScheduleId; })
      : null;
    if (!copiedSched) wfmFilter.copiedScheduleId = '';
    var clipboardBarHtml = copiedSched
      ? '<div class="sched-clipboard-bar">' +
          '<div><strong>Copied Shift:</strong> ' + esc(getEmployee(state, copiedSched.employeeId).name) + ' · ' + esc(copiedSched.dateKey) + ' (' + esc(copiedSched.flexible ? ('Flex ' + copiedSched.targetHours + 'h') : (copiedSched.start + '–' + copiedSched.end)) + ') — Click <strong>Paste</strong> on any Weekly/Monthly cell or drag shifts to reschedule. <span style="opacity:0.8;">(Press ESC to clear)</span></div>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="wfm-sched-clear-copy">Clear Clipboard</button>' +
        '</div>'
      : '';

    var calendarBodyHtml = '';

    if (mode === 'monthly') {
      var ym = anchorKey.split('-').map(Number);
      var firstDay = new Date(Date.UTC(ym[0], ym[1] - 1, 1, 12, 0, 0));
      var startWeekday = firstDay.getUTCDay();
      var daysInMonth = new Date(Date.UTC(ym[0], ym[1], 0, 12, 0, 0)).getUTCDate();
      var monthLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })
        .format(firstDay);
      var monthCells = [];
      for (var b = 0; b < startWeekday; b++) monthCells.push(null);
      for (var d = 1; d <= daysInMonth; d++) {
        monthCells.push(ym[0] + '-' + String(ym[1]).padStart(2, '0') + '-' + String(d).padStart(2, '0'));
      }
      var calBoxesHtml = monthCells.map(function (dk) {
        if (!dk) return '<div class="sched-month-cell empty"></div>';
        var holidayName = holidaysMap[dk] || '';
        var dayItems = [];
        var dominantColor = dk < todayKey ? 'gray' : 'white';
        visibleEmployees.forEach(function (emp) {
          var empScheds = (state.schedules || []).filter(function (s) { return s.employeeId === emp.id && s.dateKey === dk; });
          if (empScheds.length) {
            empScheds.forEach(function (it) {
              var st = Solari.Time.computeScheduleCellStatus(emp, it, dk, state.shifts, state.ptoRequests, todayKey, now, tz);
              if (st.color === 'red') dominantColor = 'red';
              else if (st.color === 'orange' && dominantColor !== 'red') dominantColor = 'orange';
              else if (st.color === 'green' && dominantColor !== 'red' && dominantColor !== 'orange') dominantColor = 'green';
              else if (st.color === 'pto' && dominantColor === 'white') dominantColor = 'pto';
              var lbl = it.flexible ? ('Flex · ' + (it.targetHours || 8) + ' hrs/' + (String(it.targetUnit || '').indexOf('week') !== -1 ? 'wk' : 'day')) : (it.start + '–' + it.end);
              dayItems.push('<div class="cal-chip cal-' + st.color + (canAddSched ? ' sched-dnd-card' : '') + '"' +
                (canAddSched ? ' draggable="true" data-sched-id="' + esc(it.id) + '"' : '') +
                ' title="' + esc(st.label + (it.holidayExempt ? ' · Holiday Exempt' : '')) + (canAddSched ? ' (Drag to reschedule)' : '') + '">' +
                '<strong>' + esc(emp.name.split(' ')[0]) + '</strong> ' + esc(lbl) +
                (it.holidayExempt ? ' <span class="status-pill status-break" style="font-size:9px; padding:0 4px;">★ Exempt</span>' : '') +
                (canAddSched ? ' <button type="button" class="cal-mini-action" data-action="wfm-sched-copy" data-sched-id="' + esc(it.id) + '" title="Copy shift">Copy</button>' : '') +
              '</div>');
            });
          } else if (Solari.Time.isDateOnApprovedPto(state.ptoRequests, emp.id, dk)) {
            dayItems.push('<div class="cal-chip cal-pto">' + esc(emp.name.split(' ')[0]) + ' PTO</div>');
          }
        });
        var pasteBtnHtml = (canAddSched && copiedSched)
          ? '<button type="button" class="cal-mini-action" style="margin-top:4px;" data-action="wfm-sched-paste" data-date-key="' + esc(dk) + '">' + (holidayName ? '+ Paste (Exempt)' : '+ Paste') + '</button>'
          : '';
        var holExemptBtnMonth = (canAddSched && holidayName)
          ? '<button type="button" class="cal-mini-action" style="margin-top:3px; border-color:#d97706; color:#b45309; font-weight:700;" data-action="open-holiday-exempt-sched" data-date-key="' + esc(dk) + '" title="Schedule an agent to work on this US/recorded holiday">+ Holiday Exempt</button>'
          : '';
        return '<div class="sched-month-cell' + ((!holidayName || canAddSched) ? ' sched-drop-zone' : '') + ' cal-' + dominantColor + (dk === todayKey ? ' is-today' : '') + '" data-drop-date="' + esc(dk) + '">' +
          '<div class="sched-month-num tabular">' + Number(dk.slice(8)) + (dk === todayKey ? ' · Today' : '') + '</div>' +
          (holidayName ? '<span class="cal-holiday-pill" title="Holiday — default blocked; Supervisors+ may add Holiday Exempt shift">🚫 ' + esc(holidayName) + '</span>' : '') +
          '<div class="sched-month-items">' + (dayItems.join('') || (holidayName ? '<span style="font-size:10.5px; color:var(--text-muted);">' + (canAddSched ? 'Holiday · Off' : 'Holiday · Blocked') + '</span>' : '<span style="font-size:11px; color:var(--text-muted);">No shift</span>')) + holExemptBtnMonth + pasteBtnHtml + '</div>' +
        '</div>';
      }).join('');

      calendarBodyHtml =
        clipboardBarHtml +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Monthly Calendar · ' + esc(monthLabel) + '</h2>' + legendHtml + '</div>' +
          '<div class="sched-month-grid">' +
            '<div class="sched-month-head">Sun</div><div class="sched-month-head">Mon</div><div class="sched-month-head">Tue</div>' +
            '<div class="sched-month-head">Wed</div><div class="sched-month-head">Thu</div><div class="sched-month-head">Fri</div><div class="sched-month-head">Sat</div>' +
            calBoxesHtml +
          '</div>' +
        '</div>';
    } else {
      var dayKeys = [];
      if (mode === 'daily') {
        dayKeys = [anchorKey];
      } else {
        var akParts = anchorKey.split('-').map(Number);
        var akDate = new Date(Date.UTC(akParts[0], akParts[1] - 1, akParts[2], 12, 0, 0));
        var wd = akDate.getUTCDay();
        var diffToMon = wd === 0 ? -6 : (1 - wd);
        var mondayKey = Solari.Time.shiftDateKey(anchorKey, diffToMon);
        for (var i = 0; i < 5; i++) {
          dayKeys.push(Solari.Time.shiftDateKey(mondayKey, i));
        }
      }

      var rosterRows = visibleEmployees.map(function (emp) {
        var cells = dayKeys.map(function (dk) {
          var holidayName = holidaysMap[dk] || '';
          var items = (state.schedules || []).filter(function (s) {
            return s.employeeId === emp.id && s.dateKey === dk;
          });
          var pasteBtnCell = (canAddSched && copiedSched)
            ? '<div style="margin-top:4px;"><button type="button" class="cal-mini-action" data-action="wfm-sched-paste" data-date-key="' + esc(dk) + '" data-emp-id="' + esc(emp.id) + '">' + (holidayName ? '+ Paste (Exempt)' : '+ Paste Shift') + '</button></div>'
            : '';
          var holExemptBtnCell = (canAddSched && holidayName)
            ? '<div style="margin-top:4px;"><button type="button" class="cal-mini-action" style="border-color:#d97706; color:#b45309; font-weight:700;" data-action="open-holiday-exempt-sched" data-date-key="' + esc(dk) + '" data-emp-id="' + esc(emp.id) + '" title="Exempt this holiday and schedule agent to work">+ Holiday Exempt</button></div>'
            : '';
          if (items.length) {
            return '<td class="sched-cell' + ((!holidayName || canAddSched) ? ' sched-drop-zone' : '') + '" data-drop-date="' + esc(dk) + '" data-drop-emp="' + esc(emp.id) + '">' +
              (holidayName ? '<span class="cal-holiday-pill" title="Holiday — default blocked; Supervisors+ may add Holiday Exempt shift">🚫 ' + esc(holidayName) + '</span>' : '') +
              items.map(function (it) {
              var st = Solari.Time.computeScheduleCellStatus(emp, it, dk, state.shifts, state.ptoRequests, todayKey, now, tz);
              var timeLabel = it.flexible
                ? ('Flex · ' + (it.targetHours || 8) + ' hrs/' + (String(it.targetUnit || '').indexOf('week') !== -1 ? 'wk' : 'day'))
                : (esc(it.start) + '–' + esc(it.end));
              var canSwapThis = (emp.id === activeEmp.id || canAddSched) && dk >= todayKey;
              return '<div class="cal-shift-card cal-' + st.color + (canAddSched ? ' sched-dnd-card' : '') + '"' +
                (canAddSched ? ' draggable="true" data-sched-id="' + esc(it.id) + '"' : '') +
                ' title="' + esc(st.label + (it.holidayExempt ? ' · Holiday Exempt' : '')) + (canAddSched ? ' (Drag & Drop supported)' : '') + '">' +
                '<div><strong>' + timeLabel + '</strong> <span style="font-size:10px; opacity:0.85;">(' + esc(st.label) + ')</span>' +
                  (it.holidayExempt ? ' <span class="status-pill status-break" style="font-size:9.5px; padding:1px 5px; margin-left:2px;">★ Holiday Exempt</span>' : '') +
                '</div>' +
                '<div style="font-size:11px;">' + esc(String(it.workflow || '').split('·').pop().trim()) + ' · <span style="opacity:0.75;">' + esc(it.timezone || 'General') + '</span></div>' +
                ((canSwapThis || canEditSched || canAddSched)
                  ? '<div class="cal-shift-actions" style="flex-wrap:wrap;">' +
                      (canSwapThis ? '<button type="button" class="cal-mini-action" data-action="open-swap-modal" data-sched-id="' + esc(it.id) + '" data-date-key="' + esc(dk) + '" data-emp-id="' + esc(emp.id) + '">Swap / Cover</button>' : '') +
                      (canAddSched ? '<button type="button" class="cal-mini-action" data-action="wfm-sched-copy" data-sched-id="' + esc(it.id) + '">Copy</button>' : '') +
                      (canEditSched ? '<button type="button" class="cal-mini-action" data-action="open-edit-schedule-modal" data-sched-id="' + esc(it.id) + '">Edit</button>' : '') +
                      (canEditSched ? '<button type="button" class="cal-mini-action danger-text" data-action="delete-schedule" data-sched-id="' + esc(it.id) + '">Del</button>' : '') +
                    '</div>'
                  : '') +
              '</div>';
            }).join('') + pasteBtnCell + '</td>';
          }
          var emptySt = Solari.Time.computeScheduleCellStatus(emp, null, dk, state.shifts, state.ptoRequests, todayKey, now, tz);
          return '<td class="sched-cell' + ((!holidayName || canAddSched) ? ' sched-drop-zone' : '') + ' cal-' + emptySt.color + '" data-drop-date="' + esc(dk) + '" data-drop-emp="' + esc(emp.id) + '">' +
            (holidayName ? '<span class="cal-holiday-pill" title="Holiday — default blocked; Supervisors+ may add Holiday Exempt shift">🚫 ' + esc(holidayName) + '</span>' : '') +
            '<span class="tabular" style="font-size:11px; color:var(--text-muted);">' + esc(holidayName ? (canAddSched ? 'Holiday · Off' : 'Holiday · Blocked') : emptySt.label) + '</span>' +
            holExemptBtnCell +
            pasteBtnCell +
          '</td>';
        }).join('');

        return '<tr>' +
          '<td>' +
            '<button type="button" class="btn-ghost btn-xs" style="padding:0; font-weight:700; font-size:13px; text-align:left;" data-action="wfm-sched-drill" data-emp-id="' + esc(emp.id) + '" title="Drill down into all schedules & timeclocks">' + esc(emp.name) + ' ▸</button>' +
            '<div style="font-size:11.5px; color:var(--text-muted);">' + esc(emp.location) + ' · ' + esc(emp.timezone) + '</div>' +
          '</td>' +
          cells +
        '</tr>';
      }).join('');

      var headers = dayKeys.map(function (dk) {
        var hp = dk.split('-').map(Number);
        var hd = new Date(Date.UTC(hp[0], hp[1] - 1, hp[2], 12, 0, 0));
        var wkName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][hd.getUTCDay()] || '';
        var hName = holidaysMap[dk] || '';
        return '<th class="tabular">' + esc(wkName + ' · ' + dk) + (dk === todayKey ? ' (Today)' : '') +
          (hName ? '<div style="font-size:10px; color:#b91c1c; font-weight:700; margin-top:2px;">★ ' + esc(hName) + '</div>' : '') +
          '</th>';
      }).join('');

      calendarBodyHtml =
        clipboardBarHtml +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">' + (mode === 'daily' ? 'Daily Schedule · ' + esc(anchorKey) : 'Weekly Calendar Grid (Mon – Fri)') + '</h2>' + legendHtml + '</div>' +
          '<div class="table-wrap">' +
            '<table>' +
              '<thead><tr><th>Employee</th>' + headers + '</tr></thead>' +
              '<tbody>' + rosterRows + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>';
    }

    var drillOpts = '<option value="">-- Open User Drill-Down Popup --</option>' + visibleEmployees.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (wfmFilter.scheduleEmployeeId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    }).join('');

    var drillDownHtml = '';

    var swapList = (state.scheduleSwaps || []).filter(function (sw) {
      return canSeeTeam || sw.employeeId === activeEmp.id || sw.targetEmployeeId === activeEmp.id;
    });
    var swapRows = swapList.map(function (sw) {
      var stCls = sw.status === 'Approved' ? 'status-in' : (sw.status === 'Declined' ? 'status-late' : 'status-break');
      return '<tr>' +
        '<td class="tabular">' + esc(sw.dateKey) + '</td>' +
        '<td><strong>' + esc(sw.employeeName) + '</strong></td>' +
        '<td><span class="status-pill status-billable">' + esc(sw.type) + '</span></td>' +
        '<td>' + esc(sw.targetEmployeeName || 'Open Coverage Pool') + '</td>' +
        '<td>' + esc(sw.reason) + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(sw.status) + '</span></td>' +
        '<td style="white-space:nowrap;">' +
          (sw.status === 'Pending' && Solari.Store.isSupervisorOrUp()
            ? '<button type="button" class="btn-ghost btn-xs" data-view-jump="approval-leave">Review in Approval Center →</button>'
            : '<span style="font-size:12px; color:var(--text-muted);">' + esc(sw.status) + '</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">WFM · Schedules &amp; Calendar</h1>' +
          '<p class="page-subtitle">Real-time attendance-coded schedules in <strong>' + esc(tz) + '</strong> · Select any user below to drill down</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
          '<select id="wfm-sched-workflow" class="select" style="width:auto;" aria-label="Filter schedule by workflow">' + schedWfOpts + '</select>' +
          '<select id="wfm-sched-sort" class="select" style="width:auto;" aria-label="Sort schedule roster">' +
            '<option value="name"' + (wfmFilter.scheduleSort !== 'workflow' ? ' selected' : '') + '>Sort: Default / Name</option>' +
            '<option value="workflow"' + (wfmFilter.scheduleSort === 'workflow' ? ' selected' : '') + '>Sort: Per Workflow</option>' +
          '</select>' +
          '<select id="wfm-sched-emp" class="select" style="width:auto;">' + drillOpts + '</select>' +
          '<div class="am-tabs">' +
            '<button type="button" class="am-tab' + (mode === 'daily' ? ' active' : '') + '" data-action="wfm-sched-mode" data-mode="daily">Daily</button>' +
            '<button type="button" class="am-tab' + (mode === 'weekly' ? ' active' : '') + '" data-action="wfm-sched-mode" data-mode="weekly">Weekly</button>' +
            '<button type="button" class="am-tab' + (mode === 'monthly' ? ' active' : '') + '" data-action="wfm-sched-mode" data-mode="monthly">Monthly</button>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="wfm-sched-prev">← Prev</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="wfm-sched-today">Today</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="wfm-sched-next">Next →</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-swap-modal">⇄ Swap / Coverage</button>' +
          (Solari.Store.isManagerOrUp() ? '<button type="button" class="btn btn-secondary btn-sm" data-action="open-holiday-modal">🗓️ Manage Holidays</button>' : '') +
          (canAddSched ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-schedule-modal">+ Add Schedule</button>' : '') +
        '</div>' +
      '</div>' +

      calendarBodyHtml +
      drillDownHtml +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Schedule Swaps &amp; Coverage Requests (' + swapList.length + ')</h2>' +
          (Solari.Store.isSupervisorOrUp() ? '<button type="button" class="btn-ghost btn-xs" data-view-jump="approval-leave">Leave &amp; Swap Approvals →</button>' : '') +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Requester</th><th>Type</th><th>Swap / Cover With</th><th>Reason</th><th>Status</th><th>Review</th></tr></thead><tbody>' +
          (swapRows || '<tr><td colspan="7" class="empty-state">No swap or coverage requests yet.</td></tr>') +
        '</tbody></table></div>' +
      '</div>';
  }

  function ensureDefaultPayPeriod(tz, now) {
    if (!wfmFilter.payPeriod) {
      var curCo = Solari.Time.getCutoffPeriod ? Solari.Time.getCutoffPeriod(now, tz) : null;
      wfmFilter.payPeriod = curCo ? ('cutoff::' + curCo.startKey + '::' + curCo.endKey) : 'all';
    }
    return wfmFilter.payPeriod;
  }

  function getFilteredShifts(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    ensureDefaultPayPeriod(tz, now);
    var activeEmp = Solari.Store.getActiveEmployee();
    var isAllUsersView = Solari.Store.isDirectorOrUp
      ? Solari.Store.isDirectorOrUp()
      : Solari.Store.hasPermission('view_team_timesheets');
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var daysBack = wfmFilter.payPeriod === '7d' ? 7 : (wfmFilter.payPeriod === '14d' ? 14 : (wfmFilter.payPeriod === '30d' ? 30 : 3650));
    var minKey = Solari.Time.shiftDateKey(todayKey, -daysBack);

    return (state.shifts || []).filter(function (sh) {
      if (!isAllUsersView && sh.employeeId !== activeEmp.id) return false;
      if (isAllUsersView && wfmFilter.tsEmployeeId !== 'All' && sh.employeeId !== wfmFilter.tsEmployeeId) return false;
      var shEmpTzObj = getEmployee(state, sh.employeeId);
      var shNativeTz = (shEmpTzObj && shEmpTzObj.timezone) ? shEmpTzObj.timezone : tz;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, shNativeTz);
      if (wfmFilter.payPeriod === 'custom') {
        if (wfmFilter.tsCustomStart && dk < wfmFilter.tsCustomStart) return false;
        if (wfmFilter.tsCustomEnd && dk > wfmFilter.tsCustomEnd) return false;
      } else if (String(wfmFilter.payPeriod || '').indexOf('cutoff::') === 0) {
        var cParts = String(wfmFilter.payPeriod).split('::');
        if (cParts[1] && dk < cParts[1]) return false;
        if (cParts[2] && dk > cParts[2]) return false;
      } else {
        if (dk < minKey) return false;
      }
      var st = sh.approvalStatus || 'Pending';
      if (wfmFilter.tsStatus !== 'All' && st !== wfmFilter.tsStatus) return false;
      if (wfmFilter.tsWorkflowId && wfmFilter.tsWorkflowId !== 'All') {
        var hasWf = (sh.segments || []).some(function (sg) { return sg && sg.projectId === wfmFilter.tsWorkflowId; });
        if (!hasWf) return false;
      }
      if (wfmFilter.tsCadence && wfmFilter.tsCadence !== 'All') {
        var shEmp = getEmployee(state, sh.employeeId);
        var effCad = String(sh.approvalCadence || (shEmp && shEmp.approvalCadence) || 'Daily');
        if (effCad.toLowerCase() !== String(wfmFilter.tsCadence).toLowerCase()) return false;
      }
      return true;
    }).slice().sort(function (a, b) {
      return b.clockInMs - a.clockInMs;
    });
  }

  function renderTimesheets(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    ensureDefaultPayPeriod(tz, now);
    var activeEmp = Solari.Store.getActiveEmployee();
    var isAllUsersView = Solari.Store.isDirectorOrUp
      ? Solari.Store.isDirectorOrUp()
      : Solari.Store.hasPermission('view_team_timesheets');
    var isSupUp = Solari.Store.isSupervisorOrUp();
    var canApprove = isSupUp || Solari.Store.hasPermission('approve_timesheets');
    var canSeeRevenue = Solari.Store.isManagerOrUp() || Solari.Store.hasPermission('view_revenue');
    var canEditShift = Solari.Store.isManagerOrUp();
    var canDeleteShift = Solari.Store.hasPermission('delete_shift') || isSupUp;
    var canManualShift = Solari.Store.hasPermission('log_manual_shift');

    // Compute shared OT (>8h/day or >40h/week) and 40h billable cap (with approved OT exemption) across all shifts
    var otMap = Solari.Time.computeShiftOvertimeMap
      ? Solari.Time.computeShiftOvertimeMap(state.shifts || [], state.employees || [], tz, now)
      : {};

    var allFilteredShifts = getFilteredShifts(state);
    var billableShifts = [];
    var nonBillableShifts = [];
    allFilteredShifts.forEach(function (sh) {
      var shEmp = getEmployee(state, sh.employeeId);
      var autoBill = Solari.Time.isEmployeeAutoBillable ? Solari.Time.isEmployeeAutoBillable(shEmp) : true;
      var oi = otMap[sh.id];
      var isBill = oi ? oi.isShiftBillable : autoBill;
      if (isBill) billableShifts.push(sh);
      else nonBillableShifts.push(sh);
    });

    var shifts = allFilteredShifts;
    if (isAllUsersView) {
      if (wfmFilter.tsCategoryTab !== 'all' && wfmFilter.tsCategoryTab !== 'billable' && wfmFilter.tsCategoryTab !== 'non-billable') {
        wfmFilter.tsCategoryTab = 'all';
      }
      if (wfmFilter.tsCategoryTab === 'billable') shifts = billableShifts;
      else if (wfmFilter.tsCategoryTab === 'non-billable') shifts = nonBillableShifts;
    }

    // Aggregate KPI totals using the shared 40h cap + approved OT exemption engine
    var totalNetMs = 0;
    var totalBillMs = 0;
    var totalNonBillMs = 0;
    var totalEligibleOtMs = 0;
    var totalApprovedOtMs = 0;
    var totalRevenue = 0;
    shifts.forEach(function (sh) {
      var oi = otMap[sh.id];
      var m = oi ? oi.metrics : Solari.Time.getShiftMetrics(sh, now);
      totalNetMs += m.netWorkedMs || 0;
      totalBillMs += oi ? (oi.effectiveBillableMs || 0) : (m.billableMs || 0);
      totalNonBillMs += oi ? (oi.effectiveNonBillableMs || 0) : (m.nonBillableMs || 0);
      totalEligibleOtMs += oi ? (oi.eligibleOtMs || 0) : (m.excessBillableMs || 0);
      totalApprovedOtMs += oi ? (oi.approvedOtMs || 0) : 0;
      totalRevenue += oi ? (oi.effectiveRevenue || 0) : (m.revenue || 0);
    });

    var activeAutoBillable = Solari.Time.isEmployeeAutoBillable ? Solari.Time.isEmployeeAutoBillable(activeEmp) : true;
    var tsEmpPool = (state.employees || []).filter(function (e) {
      if (!e) return false;
      if (!wfmFilter.tsWorkflowId || wfmFilter.tsWorkflowId === 'All') return true;
      var assigned = Array.isArray(e.assignedWorkflows) && e.assignedWorkflows.indexOf(wfmFilter.tsWorkflowId) !== -1;
      var alloc = Array.isArray(e.allocations) && e.allocations.some(function (a) { return a && a.projectId === wfmFilter.tsWorkflowId; });
      return assigned || alloc;
    });
    if (wfmFilter.tsEmployeeId !== 'All' && !tsEmpPool.some(function (e) { return e.id === wfmFilter.tsEmployeeId; })) {
      wfmFilter.tsEmployeeId = 'All';
    }
    var empOpts = '<option value="All"' + (wfmFilter.tsEmployeeId === 'All' ? ' selected' : '') + '>All Users (' + tsEmpPool.length + ')</option>' +
      tsEmpPool.slice().sort(function (a, b) {
        return String(a.name || '').localeCompare(String(b.name || ''));
      }).map(function (e) {
        return '<option value="' + esc(e.id) + '"' + (wfmFilter.tsEmployeeId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
      }).join('');
    var wfProjects = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data.PROJECTS || []);
    var wfOpts = '<option value="All"' + (wfmFilter.tsWorkflowId === 'All' ? ' selected' : '') + '>Per Workflow (All)</option>' + wfProjects.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (wfmFilter.tsWorkflowId === p.id ? ' selected' : '') + '>' + esc(p.client + ' · ' + p.name) + '</option>';
    }).join('');

    var rowsHtml = shifts.map(function (sh) {
      var emp = getEmployee(state, sh.employeeId);
      var oi = otMap[sh.id] || null;
      var m = oi ? oi.metrics : Solari.Time.getShiftMetrics(sh, now);
      var dateKey = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      var clockOutDateKey = sh.clockOutMs ? Solari.Time.getDateKeyInZone(sh.clockOutMs, tz) : '';
      var primaryProj = sh.segments && sh.segments[0] ? getProject(sh.segments[0].projectId) : Solari.Data.PROJECTS[0];
      var status = sh.approvalStatus || 'Pending';
      var statusBadge = status === 'Approved' ? 'status-in' : (status === 'Rejected' ? 'status-late' : 'status-break');
      var approvedByText = (sh.managerSignOff && sh.managerSignOff.by) || sh.approvedBy || '—';

      var isRoleBillable = oi ? oi.autoBillable : (Solari.Time.isEmployeeAutoBillable ? Solari.Time.isEmployeeAutoBillable(emp) : true);
      var effBillMs = oi ? oi.effectiveBillableMs : m.billableMs;
      var eligOtMs = oi ? oi.eligibleOtMs : m.excessBillableMs;
      var otStatus = oi ? oi.otStatus : (eligOtMs > 0 ? m.excessApprovalStatus : 'None');
      var hasOtReq = Boolean(sh.otRequest && typeof sh.otRequest === 'object');
      var canSelfOt = Boolean(activeEmp && sh.employeeId === activeEmp.id) || isSupUp;

      var billableCellHtml = isRoleBillable
        ? ('<strong>' + esc(Solari.Time.formatDuration(effBillMs, false)) + '</strong>' +
            (oi && oi.cappedBy40h ? '<div style="font-size:10px; color:#b45309;">40h/wk cap</div>' : '') +
            (oi && oi.approvedOtMs > 0 ? '<div style="font-size:10px; color:var(--emerald);">incl. +' + (oi.approvedOtMs / 3600000).toFixed(2) + 'h OT</div>' : ''))
        : '<span class="status-pill status-out" style="font-size:10.5px; padding:1px 7px;">Non-Billable</span>';

      var otCellHtml = '<span style="color:var(--text-muted);">0.00h</span>';
      if (eligOtMs > 0) {
        var otPillCls = otStatus === 'Approved' ? 'status-in' : (otStatus === 'Rejected' ? 'status-late' : (otStatus === 'Pending' ? 'status-break' : 'status-out'));
        var otBreakdownTip = 'Daily (>8h/d): ' + ((oi ? oi.dailyOtMs : 0) / 3600000).toFixed(2) + 'h · Weekly (>40h/wk): ' + ((oi ? oi.weeklyOtMs : 0) / 3600000).toFixed(2) + 'h';
        otCellHtml = '<div title="' + esc(otBreakdownTip) + '"><strong>+' + (eligOtMs / 3600000).toFixed(2) + 'h</strong></div>' +
          '<span class="status-pill ' + otPillCls + '" style="font-size:10px; padding:1px 6px;">' + esc(otStatus) + '</span>';
      }

      var applyOtParts = [];
      if (eligOtMs > 0) {
        if (!hasOtReq && otStatus !== 'Approved' && canSelfOt) {
          applyOtParts.push('<button type="button" class="btn btn-primary btn-xs" data-action="open-apply-ot-modal" data-shift-id="' + esc(sh.id) + '">Apply OT</button>');
        } else if (hasOtReq && otStatus === 'Pending') {
          if (canSelfOt) {
            applyOtParts.push('<button type="button" class="btn btn-secondary btn-xs" data-action="cancel-ot-request" data-shift-id="' + esc(sh.id) + '">Cancel OT Request</button>');
          }
          if (isSupUp) {
            applyOtParts.push('<button type="button" class="btn btn-emerald btn-xs" data-action="approve-ot-request" data-shift-id="' + esc(sh.id) + '" title="Approve OT">Approve</button>');
            applyOtParts.push('<button type="button" class="btn-ghost btn-xs danger-text" data-action="reject-ot-request" data-shift-id="' + esc(sh.id) + '" title="Reject OT">Reject</button>');
          }
        } else if (otStatus === 'Rejected' && canSelfOt) {
          applyOtParts.push('<button type="button" class="btn btn-secondary btn-xs" data-action="open-apply-ot-modal" data-shift-id="' + esc(sh.id) + '">Apply OT</button>');
        }
        if (isSupUp && (hasOtReq || otStatus === 'Approved' || otStatus === 'Rejected')) {
          applyOtParts.push('<button type="button" class="btn-ghost btn-xs danger-text" data-action="delete-ot-request" data-shift-id="' + esc(sh.id) + '" title="Delete OT Request (Supervisor+)">Delete OT</button>');
        }
      }
      var applyOtCellHtml = applyOtParts.length
        ? ('<div style="display:flex; gap:4px; flex-wrap:wrap; align-items:center;">' + applyOtParts.join('') + '</div>')
        : '<span style="color:var(--text-muted);">—</span>';

      var clientWfCell = '<td><strong>' + esc(primaryProj ? primaryProj.client : 'Solari') + '</strong><div style="font-size:11.5px; color:var(--text-muted);">' + esc(primaryProj ? primaryProj.name : 'Workflow') + '</div></td>';
      var breaksCell = '<td class="tabular">' + esc(Solari.Time.formatDuration(m.unpaidBreakMs, false)) + ' unpaid</td>';
      var netCell = '<td class="tabular"><strong>' + esc(Solari.Time.formatDuration(m.netWorkedMs, false)) + '</strong></td>';
      var statusCell = '<td><span class="status-pill ' + statusBadge + '">' + esc(status) + '</span></td>';
      var approvedByCell = '<td>' + (approvedByText !== '—'
        ? ('<span style="font-size:12px; font-weight:600;">' + esc(approvedByText) + '</span>' + (sh.managerSignOff && sh.managerSignOff.by ? '<div style="font-size:10px; color:var(--emerald);">Signed Off</div>' : ''))
        : '<span style="color:var(--text-muted);">—</span>') + '</td>';
      var actionsCell = '<td style="white-space:nowrap;">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-action="open-shift-details-modal" data-shift-id="' + esc(sh.id) + '">Details</button> ' +
        (canEditShift ? '<button type="button" class="btn btn-secondary btn-xs" data-action="open-edit-shift-modal" data-shift-id="' + esc(sh.id) + '">Edit</button> ' : '') +
        '<button type="button" class="btn-ghost btn-xs" data-action="open-timeclock-mod-modal" data-shift-id="' + esc(sh.id) + '">Request Mod</button> ' +
        (canDeleteShift ? '<button type="button" class="btn-ghost btn-xs danger-text" data-action="delete-shift" data-shift-id="' + esc(sh.id) + '">Delete</button>' : '') +
      '</td>';

      var lateInfo = Solari.Time.computeShiftLateInfo
        ? Solari.Time.computeShiftLateInfo(sh, emp, state.schedules || [], tz)
        : null;
      var latePillHtml = (lateInfo && lateInfo.isLate)
        ? ('<div style="margin-top:2px;"><span class="status-pill status-late" style="font-size:9.5px; padding:1px 6px;" title="Scheduled ' + esc(lateInfo.scheduledStart) + ' (' + esc(lateInfo.tz) + ')">⏰ Late ' + lateInfo.lateMinutes + 'm</span></div>')
        : '';

      if (!isAllUsersView) {
        // 3A. Individual User View (Roles below Director) — Date as first column:
        // 1. Date, 2. Client/Workflow, 3. Clock In, 4. Clock Out, 5. Breaks, 6. Net Hours, 7. Billable,
        // 8. Overtime, 9. Apply OT, 10. Approval Status, 11. Approved By, 12. Actions / Request Mod
        var dateCell = '<td class="tabular" style="white-space:nowrap;"><strong>' + esc(dateKey) + '</strong></td>';
        var clockInCell = '<td class="tabular" style="white-space:nowrap;"><strong>' + esc(Solari.Time.formatTimeInZone(sh.clockInMs, tz, false)) + '</strong>' + latePillHtml + '</td>';
        var clockOutCell = '<td class="tabular" style="white-space:nowrap;">' +
          (sh.clockOutMs
            ? ('<strong>' + esc(Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false)) + '</strong>' +
                (clockOutDateKey && clockOutDateKey !== dateKey ? '<div style="font-size:10.5px; color:var(--text-muted);">' + esc(clockOutDateKey) + '</div>' : ''))
            : '<span class="status-pill status-in">Active</span>') +
          (sh.autoClockOut ? '<div style="font-size:10px; color:#b45309;">Auto Clock-Out</div>' : '') +
        '</td>';
        return '<tr>' +
          dateCell +
          clientWfCell +
          clockInCell +
          clockOutCell +
          breaksCell +
          netCell +
          '<td class="tabular">' + billableCellHtml + '</td>' +
          '<td class="tabular">' + otCellHtml + '</td>' +
          '<td>' + applyOtCellHtml + '</td>' +
          statusCell +
          approvedByCell +
          actionsCell +
        '</tr>';
      }

      // 3B. Admin and Above View (All Users) — Client/Workflow before Window, no redundant cut-off summary
      return '<tr>' +
        '<td><strong>' + esc(emp.name) + '</strong><div style="font-size:10.5px; color:var(--text-muted);">' + esc((emp.roles || ['Agent']).join(', ')) + ' · ' + (isRoleBillable ? 'Billable' : 'Non-Billable') + '</div></td>' +
        '<td class="tabular" style="white-space:nowrap;">' + esc(dateKey) + '</td>' +
        clientWfCell +
        '<td class="tabular" style="white-space:nowrap;">' + esc(Solari.Time.formatTimeInZone(sh.clockInMs, tz, false)) + ' → ' +
          (sh.clockOutMs ? esc(Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false)) : '<span class="status-pill status-in">Active</span>') +
          latePillHtml +
          (sh.autoClockOut ? '<div style="font-size:10px; color:#b45309;">Auto Clock-Out (&gt;9h Idle)</div>' : '') +
        '</td>' +
        breaksCell +
        netCell +
        '<td class="tabular">' + billableCellHtml + '</td>' +
        '<td class="tabular">' + otCellHtml + '</td>' +
        '<td>' + applyOtCellHtml + '</td>' +
        statusCell +
        approvedByCell +
        actionsCell +
      '</tr>';
    }).join('');

    var tableHeadersHtml = !isAllUsersView
      ? '<tr><th>Date</th><th>Client / Workflow</th><th>Clock In</th><th>Clock Out</th><th>Breaks</th><th>Net Hours</th><th>Billable</th><th>Overtime</th><th>Apply OT</th><th>Approval Status</th><th>Approved By</th><th>Actions / Request Mod</th></tr>'
      : '<tr><th>Employee</th><th>Date</th><th>Client / Workflow</th><th>Window</th><th>Breaks</th><th>Net Hours</th><th>Billable</th><th>Overtime</th><th>Apply OT</th><th>Approval Status</th><th>Approved By</th><th>Actions</th></tr>';
    var colSpanEmpty = 12;

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">WFM · Timesheets</h1>' +
          '<p class="page-subtitle">' +
            (isAllUsersView
              ? 'All Users view in <strong>' + esc(tz) + '</strong> · 40h/wk billable lock enforced (approved OT exempt)'
              : 'Personal timesheets in <strong>' + esc(tz) + '</strong> · Auto-classified as <strong>' + (activeAutoBillable ? 'Billable (Agent)' : 'Non-Billable (' + esc((activeEmp && activeEmp.roles ? activeEmp.roles.join(', ') : 'Staff')) + ')') + '</strong> · 40h/wk billable lock (approved OT exempt)') +
          '</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp()
            ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-timeclock-monitor" title="Run Payroll & Timeclock Monitor Agent to inspect and fix timeclock system errors">⏱ Timeclock Monitor</button>'
            : '') +
          (canApprove ? '<button type="button" class="btn btn-emerald btn-sm" data-view-jump="approval-timesheets">Approval Center →</button>' : '') +
          (Solari.Store.hasPermission('view_billables') ? '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="client-billables">Linked Billables →</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-payroll-dispute-modal">+ Submit Dispute</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-pto-modal">+ Request Leave</button>' +
          (canManualShift ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-manual-shift">+ Add Manual Shift</button>' : '') +
        '</div>' +
      '</div>' +

      '<div class="' + (canSeeRevenue ? 'grid-4' : 'grid-3') + '">' +
        '<div class="card kpi-card"><div class="kpi-label">Filtered Net Hours</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(totalNetMs, false)) + '</div><div class="kpi-meta">' + shifts.length + ' entries</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Billable Hours</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(totalBillMs, false)) + '</div><div class="kpi-meta tabular">Non-billable: ' + esc(Solari.Time.formatDuration(totalNonBillMs, false)) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Overtime (&gt;8h/d or &gt;40h/wk)</div><div class="kpi-value tabular">' + (totalApprovedOtMs / 3600000).toFixed(2) + 'h <span style="font-size:13px; color:var(--text-muted); font-weight:600;">app.</span></div><div class="kpi-meta tabular">Eligible OT: ' + (totalEligibleOtMs / 3600000).toFixed(2) + 'h · Pending: ' + shifts.filter(function (s) { return (s.approvalStatus || 'Pending') === 'Pending'; }).length + '</div></div>' +
        (canSeeRevenue ? '<div class="card kpi-card"><div class="kpi-label">Est. Billable Revenue</div><div class="kpi-value tabular">$' + totalRevenue.toFixed(2) + '</div><div class="kpi-meta">Per Client Profile rates (40h cap + approved OT)</div></div>' : '') +
      '</div>' +

      (isAllUsersView
        ? '<div class="am-tabs" style="margin-bottom:12px;">' +
            '<button type="button" class="am-tab' + (wfmFilter.tsCategoryTab === 'all' ? ' active' : '') + '" data-action="wfm-ts-tab" data-tab="all">All Users (' + allFilteredShifts.length + ')</button>' +
            '<button type="button" class="am-tab' + (wfmFilter.tsCategoryTab === 'billable' ? ' active' : '') + '" data-action="wfm-ts-tab" data-tab="billable">Billable · Agents (' + billableShifts.length + ')</button>' +
            '<button type="button" class="am-tab' + (wfmFilter.tsCategoryTab === 'non-billable' ? ' active' : '') + '" data-action="wfm-ts-tab" data-tab="non-billable">Non-Billable · Other Roles (' + nonBillableShifts.length + ')</button>' +
          '</div>'
        : '') +

      '<div class="card">' +
        '<div class="am-toolbar">' +
          '<div class="am-toolbar-left">' +
            '<h2 class="card-title" style="margin:0;">' + (isAllUsersView ? 'All Users Timesheets (' + shifts.length + ')' : 'My Logged Timesheets (' + shifts.length + ')') + '</h2>' +
          '</div>' +
          '<div class="am-toolbar-right">' +
            (isAllUsersView ? '<select id="wfm-ts-emp" class="select" style="width:auto;">' + empOpts + '</select>' : '') +
            '<select id="wfm-ts-workflow" class="select" style="width:auto;">' + wfOpts + '</select>' +
            '<select id="wfm-ts-status" class="select" style="width:auto;">' +
              '<option value="All"' + (wfmFilter.tsStatus === 'All' ? ' selected' : '') + '>All Statuses</option>' +
              '<option value="Pending"' + (wfmFilter.tsStatus === 'Pending' ? ' selected' : '') + '>Pending</option>' +
              '<option value="Approved"' + (wfmFilter.tsStatus === 'Approved' ? ' selected' : '') + '>Approved</option>' +
              '<option value="Rejected"' + (wfmFilter.tsStatus === 'Rejected' ? ' selected' : '') + '>Rejected</option>' +
            '</select>' +
            '<select id="wfm-ts-period" class="select" style="width:auto;">' +
              '<option value="all"' + (wfmFilter.payPeriod === 'all' ? ' selected' : '') + '>All History</option>' +
              ((Solari.Time.getPayrollCutoffOptions ? Solari.Time.getPayrollCutoffOptions(now, tz, 6) : []).map(function (co) {
                var coVal = 'cutoff::' + co.startKey + '::' + co.endKey;
                return '<option value="' + esc(coVal) + '"' + (wfmFilter.payPeriod === coVal ? ' selected' : '') + '>' + esc(co.label) + '</option>';
              }).join('')) +
              '<option value="7d"' + (wfmFilter.payPeriod === '7d' ? ' selected' : '') + '>Last 7 Days</option>' +
              '<option value="14d"' + (wfmFilter.payPeriod === '14d' ? ' selected' : '') + '>Last 14 Days</option>' +
              '<option value="30d"' + (wfmFilter.payPeriod === '30d' ? ' selected' : '') + '>Last 30 Days</option>' +
              '<option value="custom"' + (wfmFilter.payPeriod === 'custom' ? ' selected' : '') + '>Custom Date Range...</option>' +
            '</select>' +
            (wfmFilter.payPeriod === 'custom'
              ? '<div style="display:inline-flex; gap:6px; align-items:center;">' +
                  '<input id="wfm-ts-custom-start" class="input tabular" type="date" style="width:auto; padding:5px 8px;" value="' + esc(wfmFilter.tsCustomStart || '') + '" aria-label="Custom start date" />' +
                  '<span class="muted">to</span>' +
                  '<input id="wfm-ts-custom-end" class="input tabular" type="date" style="width:auto; padding:5px 8px;" value="' + esc(wfmFilter.tsCustomEnd || '') + '" aria-label="Custom end date" />' +
                '</div>'
              : '') +
            '<button type="button" class="btn btn-primary btn-sm" data-action="export-xlsx-btn">Export to Excel (.xlsx)</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="export-csv-btn">Export CSV</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead>' + tableHeadersHtml + '</thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="' + colSpanEmpty + '" class="empty-state">No timesheet records match the current filters.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.WFM = {
    renderTimeclock: renderTimeclock,
    renderSchedules: renderSchedules,
    renderTimesheets: renderTimesheets,
    getFilteredShifts: getFilteredShifts,
    setScheduleMode: function (m) { wfmFilter.scheduleMode = m; },
    shiftScheduleOffset: function (deltaDays) { wfmFilter.scheduleOffset = (wfmFilter.scheduleOffset || 0) + deltaDays; },
    resetScheduleOffset: function () { wfmFilter.scheduleOffset = 0; },
    setScheduleEmployeeFilter: function (id) { wfmFilter.scheduleEmployeeId = id || ''; },
    setScheduleWorkflowFilter: function (wfId) { wfmFilter.scheduleWorkflowId = wfId || 'All'; },
    setScheduleSort: function (s) { wfmFilter.scheduleSort = s === 'workflow' ? 'workflow' : 'name'; },
    setCopiedScheduleId: function (id) { wfmFilter.copiedScheduleId = id || ''; },
    getCopiedScheduleId: function () { return wfmFilter.copiedScheduleId || ''; },
    setPayPeriod: function (p) { wfmFilter.payPeriod = p; },
    setCustomRange: function (start, end) { wfmFilter.tsCustomStart = start || ''; wfmFilter.tsCustomEnd = end || ''; },
    setStatusFilter: function (s) { wfmFilter.tsStatus = s; },
    setCadenceFilter: function (c) { wfmFilter.tsCadence = c || 'All'; },
    setWorkflowFilter: function (wfId) { wfmFilter.tsWorkflowId = wfId || 'All'; },
    setEmployeeFilter: function (id) { wfmFilter.tsEmployeeId = id; },
    setTimesheetTab: function (tab) { wfmFilter.tsCategoryTab = (tab === 'billable' || tab === 'non-billable') ? tab : 'all'; },
    getTimesheetTab: function () { return wfmFilter.tsCategoryTab || 'all'; }
  };
})(window);
