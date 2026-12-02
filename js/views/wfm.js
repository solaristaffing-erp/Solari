(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var wfmFilter = {
    scheduleMode: 'weekly',
    payPeriod: '14d',
    tsStatus: 'All',
    tsEmployeeId: 'All'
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

    var statusPillHtml = '<span class="status-pill status-out"><span class="dot"></span>Clocked Out</span>';
    if (openShift && activeBreak) {
      statusPillHtml = activeBreak.isCoaching
        ? '<span class="status-pill status-pto"><span class="dot"></span>Coaching</span>'
        : '<span class="status-pill status-break"><span class="dot"></span>On Break · ' + esc(activeBreak.name) + '</span>';
    } else if (openShift) {
      statusPillHtml = '<span class="status-pill status-in"><span class="dot"></span>Clocked In · Active</span>';
    }

    var allProjects = Solari.Store.getAssignedWorkflowsForEmployee
      ? Solari.Store.getAssignedWorkflowsForEmployee(emp)
      : Solari.Store.getAllProjects();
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
        '<div class="card" style="background: var(--amber-soft); border-color: var(--amber-border); padding: 16px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">' +
            '<div>' +
              '<div style="font-weight:700; color:#92400e;">Active Break: ' + esc(activeBreak.name) + ' (' + (activeBreak.paid ? 'Paid' : 'Unpaid') + ')</div>' +
              '<div style="font-size:12.5px; color:#b45309;">Started at ' + esc(Solari.Time.formatTimeInZone(activeBreak.startMs, tz, false)) +
              (activeBreak.expectedMinutes ? ' · Target ' + activeBreak.expectedMinutes + 'm' : '') + '</div>' +
            '</div>' +
            '<div class="tabular" data-live-break-timer style="font-size:24px; font-weight:700; color:#92400e;">' +
              esc(Solari.Time.formatDuration(brkElapsed, true)) +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="clock-controls-row">' +
          '<button type="button" class="btn btn-primary" data-action="end-break">End Break &amp; Resume Work</button>' +
          '<button type="button" class="btn btn-danger" data-action="clock-out">Clock Out</button>' +
        '</div>';
    } else {
      var curProj = getProject(activeSegment ? activeSegment.projectId : allProjects[0].id);
      var curProjId = curProj.id;
      var curClient = curProj.client;
      var curBillable = activeSegment ? !!activeSegment.billable : !!curProj.defaultBillable;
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
            '<input id="switch-billable" type="checkbox"' + (curBillable ? ' checked' : '') + ' />' +
            '<span>Billable</span>' +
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
          return '<span class="status-pill status-break" style="font-size:11px;">' +
            esc(b.name) + ' (' + esc(Solari.Time.formatDuration(dur, false)) + ' · ' + (b.paid ? 'Paid' : 'Unpaid') + ')' +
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

    var utilPct = weekSummary.netWorkedMs > 0
      ? Math.round((weekSummary.billableMs / weekSummary.netWorkedMs) * 100)
      : 0;

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">WFM · Timeclock</h1>' +
          '<p class="page-subtitle">Tracking for <strong>' + esc(emp.name) + '</strong> in <strong>' + esc(tz) + '</strong> (' + esc(Solari.Time.getZoneOffsetLabel(now, tz)) + ')</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-pto-modal">+ Request PTO</button>' +
          (Solari.Store.hasPermission('dispatch_alerts')
            ? '<button type="button" class="btn btn-primary btn-sm" data-action="notify-all-prev-day">Send Yesterday\'s Hours Alerts</button>'
            : '') +
        '</div>' +
      '</div>' +

      '<div class="grid-4">' +
        '<div class="card kpi-card"><div class="kpi-label">Today Net Worked</div><div class="kpi-value tabular" data-live-today-net>' + esc(Solari.Time.formatDuration(todaySummary.netWorkedMs, false)) + '</div><div class="kpi-meta tabular">Unpaid breaks: ' + esc(Solari.Time.formatDuration(todaySummary.unpaidBreakMs, false)) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Yesterday Total</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(prevDaySummary.netWorkedMs, false)) + '</div><div class="kpi-meta">' + esc(prevDaySummary.formattedDate) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">7-Day Billable</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(weekSummary.billableMs, false)) + '</div><div class="kpi-meta tabular">' + utilPct + '% billable utilization</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Available PTO</div><div class="kpi-value tabular">' + ptoBalance.vacation.remaining + 'h</div><div class="kpi-meta tabular">Sick: ' + ptoBalance.sick.remaining + 'h · Personal: ' + ptoBalance.personal.remaining + 'h</div></div>' +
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
      '</div>';
  }

  function renderSchedules(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var activeEmp = Solari.Store.getActiveEmployee();
    var canManage = Solari.Store.hasPermission('manage_schedules');
    var canSeeTeam = Solari.Store.hasPermission('view_attendance') || Solari.Store.hasPermission('view_team_timesheets');
    var visibleEmployees = canSeeTeam ? state.employees : [activeEmp];

    var dayCount = wfmFilter.scheduleMode === 'monthly' ? 14 : 7;
    var dayKeys = [];
    for (var i = 0; i < dayCount; i++) {
      dayKeys.push(Solari.Time.shiftDateKey(todayKey, i - 1));
    }

    var rosterRows = visibleEmployees.map(function (emp) {
      var openShift = Solari.Store.getOpenShift(emp.id);
      var onPtoToday = Solari.Time.isDateOnApprovedPto(state.ptoRequests, emp.id, todayKey);
      var liveStatus = '<span class="status-pill status-out"><span class="dot"></span>Off Shift</span>';
      if (openShift) {
        var activeBrk = (openShift.breaks || []).find(function (b) { return !b.endMs; });
        liveStatus = activeBrk
          ? '<span class="status-pill status-break"><span class="dot"></span>On Break</span>'
          : '<span class="status-pill status-in"><span class="dot"></span>Working</span>';
      } else if (onPtoToday) {
        liveStatus = '<span class="status-pill status-pto"><span class="dot"></span>Approved PTO</span>';
      }

      var cells = dayKeys.map(function (dk) {
        var items = (state.schedules || []).filter(function (s) {
          return s.employeeId === emp.id && s.dateKey === dk;
        });
        if (Solari.Time.isDateOnApprovedPto(state.ptoRequests, emp.id, dk)) {
          return '<td><span class="att-badge att-pto">PTO</span></td>';
        }
        if (items.length) {
          return '<td>' + items.map(function (it) {
            var timeLabel = it.flexible
              ? ('Flex · ' + (it.targetHours || 8) + ' hrs/' + (String(it.targetUnit || '').indexOf('week') !== -1 ? 'wk' : 'day'))
              : (esc(it.start) + '–' + esc(it.end));
            var badgeBg = it.flexible ? 'var(--emerald-soft)' : 'var(--primary-soft)';
            var badgeColor = it.flexible ? '#047857' : 'var(--primary)';
            return '<div style="font-size:11px; padding:3px 6px; border-radius:6px; background:' + badgeBg + '; color:' + badgeColor + '; margin-bottom:3px;">' +
              '<strong>' + timeLabel + '</strong><div>' + esc(String(it.workflow || '').split('·').pop().trim()) + '</div>' +
            '</div>';
          }).join('') + '</td>';
        }
        if (Solari.Time.isWeekendDateKey(dk)) {
          return '<td><span class="att-badge att-off">Off</span></td>';
        }
        return '<td style="color:var(--text-muted); font-size:11.5px;">—</td>';
      }).join('');

      return '<tr>' +
        '<td><strong>' + esc(emp.name) + '</strong><div style="font-size:11.5px; color:var(--text-muted);">' + esc(emp.location) + ' · ' + esc(emp.timezone) + '</div></td>' +
        '<td>' + liveStatus + '</td>' +
        cells +
      '</tr>';
    }).join('');

    var headers = dayKeys.map(function (dk) {
      return '<th class="tabular">' + esc(dk.slice(5)) + (dk === todayKey ? ' (Today)' : '') + '</th>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">WFM · Schedules &amp; Roster</h1>' +
          '<p class="page-subtitle">Shift management and multi-timezone coverage displayed in <strong>' + esc(tz) + '</strong></p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center;">' +
          '<div class="am-tabs">' +
            '<button type="button" class="am-tab' + (wfmFilter.scheduleMode === 'weekly' ? ' active' : '') + '" data-action="wfm-sched-mode" data-mode="weekly">Weekly (7d)</button>' +
            '<button type="button" class="am-tab' + (wfmFilter.scheduleMode === 'monthly' ? ' active' : '') + '" data-action="wfm-sched-mode" data-mode="monthly">Bi-Weekly / Month (14d)</button>' +
          '</div>' +
          (canManage ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-schedule-modal">+ Add Schedule</button>' : '') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Shift Roster Grid</h2></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Employee</th><th>Live Status</th>' + headers + '</tr></thead>' +
            '<tbody>' + rosterRows + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function getFilteredShifts(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var activeEmp = Solari.Store.getActiveEmployee();
    var showAll = Solari.Store.hasPermission('view_team_timesheets');
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var daysBack = wfmFilter.payPeriod === '7d' ? 7 : (wfmFilter.payPeriod === '14d' ? 14 : (wfmFilter.payPeriod === '30d' ? 30 : 3650));
    var minKey = Solari.Time.shiftDateKey(todayKey, -daysBack);

    return state.shifts.filter(function (sh) {
      if (!showAll && sh.employeeId !== activeEmp.id) return false;
      if (showAll && wfmFilter.tsEmployeeId !== 'All' && sh.employeeId !== wfmFilter.tsEmployeeId) return false;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      if (dk < minKey) return false;
      var st = sh.approvalStatus || 'Pending';
      if (wfmFilter.tsStatus !== 'All' && st !== wfmFilter.tsStatus) return false;
      return true;
    }).slice().sort(function (a, b) {
      return b.clockInMs - a.clockInMs;
    });
  }

  function renderTimesheets(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var activeEmp = Solari.Store.getActiveEmployee();
    var showAll = Solari.Store.hasPermission('view_team_timesheets');
    var canApprove = Solari.Store.hasPermission('approve_timesheets');
    var canEditBillable = Solari.Store.hasPermission('edit_billable');
    var canDeleteShift = Solari.Store.hasPermission('delete_shift');
    var canManualShift = Solari.Store.hasPermission('log_manual_shift');
    var canApprovePto = Solari.Store.hasPermission('approve_pto');

    var shifts = getFilteredShifts(state);

    var totals = Solari.Time.summarizeShifts(shifts, now);
    var empOpts = '<option value="All">All Employees</option>' + state.employees.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (wfmFilter.tsEmployeeId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    }).join('');

    var rowsHtml = shifts.map(function (sh) {
      var emp = getEmployee(state, sh.employeeId);
      var m = Solari.Time.getShiftMetrics(sh, now);
      var dateKey = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      var primaryProj = sh.segments && sh.segments[0] ? getProject(sh.segments[0].projectId) : Solari.Data.PROJECTS[0];
      var status = sh.approvalStatus || 'Pending';
      var statusBadge = status === 'Approved' ? 'status-in' : (status === 'Rejected' ? 'status-late' : 'status-break');

      return '<tr>' +
        (showAll ? '<td><strong>' + esc(emp.name) + '</strong></td>' : '') +
        '<td class="tabular">' + esc(dateKey) + '</td>' +
        '<td class="tabular">' + esc(Solari.Time.formatTimeInZone(sh.clockInMs, tz, false)) + ' → ' +
          (sh.clockOutMs ? esc(Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false)) : '<span class="status-pill status-in">Active</span>') + '</td>' +
        '<td>' + esc(primaryProj.client) + '<div style="font-size:11.5px; color:var(--text-muted);">' + esc(primaryProj.name) + '</div></td>' +
        '<td class="tabular">' + esc(Solari.Time.formatDuration(m.unpaidBreakMs, false)) + ' unpaid</td>' +
        '<td class="tabular"><strong>' + esc(Solari.Time.formatDuration(m.netWorkedMs, false)) + '</strong></td>' +
        '<td class="tabular">' + esc(Solari.Time.formatDuration(m.billableMs, false)) + '</td>' +
        '<td><span class="status-pill ' + statusBadge + '">' + esc(status) + '</span></td>' +
        '<td style="white-space:nowrap;">' +
          (canApprove && status !== 'Approved' ? '<button type="button" class="btn btn-emerald btn-xs" data-action="ts-approve" data-shift-id="' + esc(sh.id) + '">Approve</button> ' : '') +
          (canApprove && status !== 'Rejected' ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ts-reject" data-shift-id="' + esc(sh.id) + '">Reject</button> ' : '') +
          (canEditBillable ? '<button type="button" class="btn-ghost btn-xs" data-action="toggle-billable" data-shift-id="' + esc(sh.id) + '">Billable</button>' : '') +
          (canDeleteShift ? '<button type="button" class="btn-ghost btn-xs danger-text" data-action="delete-shift" data-shift-id="' + esc(sh.id) + '">Delete</button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');

    var ptoRequests = state.ptoRequests.filter(function (r) {
      return Solari.Store.hasPermission('view_pto_team') ? true : r.employeeId === activeEmp.id;
    });
    var ptoRowsHtml = ptoRequests.map(function (req) {
      var emp = getEmployee(state, req.employeeId);
      var badgeClass = req.status === 'Approved' ? 'status-in' : (req.status === 'Pending' ? 'status-break' : 'status-late');
      return '<tr>' +
        '<td><strong>' + esc(emp.name) + '</strong></td>' +
        '<td>' + esc(req.type) + '</td>' +
        '<td class="tabular">' + esc(req.startDate) + (req.endDate !== req.startDate ? ' → ' + esc(req.endDate) : '') + '</td>' +
        '<td class="tabular">' + req.hours + 'h</td>' +
        '<td>' + esc(req.reason) + '</td>' +
        '<td><span class="status-pill ' + badgeClass + '">' + esc(req.status) + '</span></td>' +
        '<td>' +
          (req.status === 'Pending' && canApprovePto
            ? '<button type="button" class="btn btn-emerald btn-xs" data-action="pto-approve" data-pto-id="' + esc(req.id) + '">Approve</button> <button type="button" class="btn btn-danger btn-xs" data-action="pto-decline" data-pto-id="' + esc(req.id) + '">Decline</button>'
            : '<span style="color:var(--text-muted); font-size:12px;">' + esc(req.status) + '</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">WFM · Timesheets &amp; Leave Approvals</h1>' +
          '<p class="page-subtitle">Pay-period logged hours, approval workflows, and PTO requests in <strong>' + esc(tz) + '</strong></p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          (Solari.Store.hasPermission('view_billables') ? '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="client-billables">Linked Billables →</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="open-pto-modal">+ Request Leave</button>' +
          (canManualShift ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-manual-shift">+ Add Manual Shift</button>' : '') +
        '</div>' +
      '</div>' +

      '<div class="grid-4">' +
        '<div class="card kpi-card"><div class="kpi-label">Filtered Net Hours</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(totals.netWorkedMs, false)) + '</div><div class="kpi-meta">' + totals.shiftCount + ' entries</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Billable Hours</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(totals.billableMs, false)) + '</div><div class="kpi-meta tabular">Non-billable: ' + esc(Solari.Time.formatDuration(totals.nonBillableMs, false)) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Pending Approval</div><div class="kpi-value tabular">' + shifts.filter(function (s) { return (s.approvalStatus || 'Pending') === 'Pending'; }).length + '</div><div class="kpi-meta">Timesheet records</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Est. Billable Revenue</div><div class="kpi-value tabular">$' + totals.revenue.toFixed(2) + '</div><div class="kpi-meta">Per Client Profile workflow rates</div></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="am-toolbar">' +
          '<div class="am-toolbar-left">' +
            '<h2 class="card-title" style="margin:0;">Logged Timesheets</h2>' +
          '</div>' +
          '<div class="am-toolbar-right">' +
            '<select id="wfm-ts-period" class="select" style="width:auto;">' +
              '<option value="7d"' + (wfmFilter.payPeriod === '7d' ? ' selected' : '') + '>Last 7 Days</option>' +
              '<option value="14d"' + (wfmFilter.payPeriod === '14d' ? ' selected' : '') + '>Pay Period (14 Days)</option>' +
              '<option value="30d"' + (wfmFilter.payPeriod === '30d' ? ' selected' : '') + '>Last 30 Days</option>' +
              '<option value="all"' + (wfmFilter.payPeriod === 'all' ? ' selected' : '') + '>All History</option>' +
            '</select>' +
            '<select id="wfm-ts-status" class="select" style="width:auto;">' +
              '<option value="All"' + (wfmFilter.tsStatus === 'All' ? ' selected' : '') + '>All Statuses</option>' +
              '<option value="Pending"' + (wfmFilter.tsStatus === 'Pending' ? ' selected' : '') + '>Pending</option>' +
              '<option value="Approved"' + (wfmFilter.tsStatus === 'Approved' ? ' selected' : '') + '>Approved</option>' +
              '<option value="Rejected"' + (wfmFilter.tsStatus === 'Rejected' ? ' selected' : '') + '>Rejected</option>' +
            '</select>' +
            (showAll ? '<select id="wfm-ts-emp" class="select" style="width:auto;">' + empOpts + '</select>' : '') +
            '<button type="button" class="btn btn-primary btn-sm" data-action="export-xlsx-btn">Export to Excel (.xlsx)</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="export-csv-btn">Export CSV</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr>' + (showAll ? '<th>Employee</th>' : '') + '<th>Date</th><th>Window</th><th>Client / Workflow</th><th>Breaks</th><th>Net Hours</th><th>Billable</th><th>Approval</th><th>Actions</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="9" class="empty-state">No timesheet records match the current filters.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">PTO &amp; Leave Requests</h2></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Hours</th><th>Reason</th><th>Status</th><th>Review</th></tr></thead>' +
            '<tbody>' + (ptoRowsHtml || '<tr><td colspan="7" class="empty-state">No PTO requests.</td></tr>') + '</tbody>' +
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
    setPayPeriod: function (p) { wfmFilter.payPeriod = p; },
    setStatusFilter: function (s) { wfmFilter.tsStatus = s; },
    setEmployeeFilter: function (id) { wfmFilter.tsEmployeeId = id; }
  };
})(window);
