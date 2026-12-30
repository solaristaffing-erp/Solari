(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var selectedDateKey = null;
  var ANNOUNCEMENT_BOARDS = ['General Announcement', 'Memos', 'RecruitCaster', 'ERP Releases', 'Message from Executive'];
  var selectedAnnBoard = 'All';
  var showArchivedAnns = false;
  var presenceFilter = 'all';

  function isActiveEmployeeForPresence(emp) {
    if (!emp) return false;
    var st = String(emp.status || 'Active').trim().toLowerCase();
    return st !== 'terminated' && st !== 'suspended' && st !== 'revoked' && st !== 'inactive' && st !== 'resigned' && st !== 'offboarded';
  }

  function normalizeAnnouncementBoard(cat) {
    var raw = String(cat || '').trim();
    var lc = raw.toLowerCase();
    if (lc === 'recruitcaster' || lc.indexOf('recruit') !== -1 || lc.indexOf('job opening') !== -1) return 'RecruitCaster';
    if (lc === 'erp releases' || lc.indexOf('release') !== -1) return 'ERP Releases';
    if (lc === 'memos' || lc === 'memo' || lc.indexOf('policy') !== -1 || lc.indexOf('compliance') !== -1 || lc.indexOf('operations') !== -1 || lc === 'hr & compliance' || lc === 'wfm policy' || lc === 'client operations') return 'Memos';
    if (lc === 'message from executive' || lc === 'message from the ceo' || lc.indexOf('ceo') !== -1 || lc.indexOf('executive') !== -1) return 'Message from Executive';
    return 'General Announcement';
  }

  function boardPillClass(board) {
    if (board === 'RecruitCaster') return 'status-recruitcaster';
    if (board === 'ERP Releases') return 'status-billable';
    if (board === 'Memos') return 'status-break';
    if (board === 'Message from Executive') return 'status-pto';
    return 'status-in';
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getGreeting(nowMs, tz) {
    var mins = Solari.Time.getMinutesSinceMidnightInZone(nowMs, tz);
    if (mins < 720) return 'Good morning';
    if (mins < 1080) return 'Good afternoon';
    return 'Good evening';
  }

  function buildMonthDays(year, monthIdx) {
    var firstDay = new Date(Date.UTC(year, monthIdx, 1, 12, 0, 0));
    var startWeekday = firstDay.getUTCDay();
    var daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0, 12, 0, 0)).getUTCDate();
    var cells = [];
    for (var b = 0; b < startWeekday; b++) cells.push(null);
    for (var d = 1; d <= daysInMonth; d++) {
      var dk = year + '-' + String(monthIdx + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      cells.push({ day: d, dateKey: dk });
    }
    return cells;
  }

  function renderHome(state) {
    var emp = Solari.Store.getActiveEmployee();
    var now = Solari.Time.now();
    var tz = state.selectedTimezone || 'Asia/Manila';
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    if (!selectedDateKey) selectedDateKey = todayKey;

    var openShift = Solari.Store.getOpenShift(emp.id);
    var ptoBal = Solari.Time.computePtoBalance(emp, state.ptoRequests);
    var canPostAnnouncement = Solari.Store.hasPermission('post_announcements');

    // 4 multi-timezone clocks
    var clocksHtml = (Solari.Data.HOME_CLOCK_ZONES || []).map(function (z) {
      return '<div class="home-clock-tile" data-home-tz="' + esc(z.id) + '">' +
        '<div class="home-clock-code">' + esc(z.code) + ' · ' + esc(z.label) + '</div>' +
        '<div class="home-clock-time tabular" data-home-clock-time="' + esc(z.id) + '">' +
          esc(Solari.Time.formatTimeInZone(now, z.id, true)) +
        '</div>' +
        '<div class="home-clock-date" data-home-clock-date="' + esc(z.id) + '">' +
          esc(Solari.Time.formatDateInZone(now, z.id)) +
        '</div>' +
      '</div>';
    }).join('');

    // Calendar data
    var ymParts = todayKey.split('-').map(Number);
    var calCells = buildMonthDays(ymParts[0], ymParts[1] - 1);
    var monthTitle = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })
      .format(new Date(Date.UTC(ymParts[0], ymParts[1] - 1, 1, 12, 0, 0)));

    var mySchedules = (state.schedules || []).filter(function (s) { return s.employeeId === emp.id; });
    var eventByDate = {};
    mySchedules.forEach(function (s) {
      eventByDate[s.dateKey] = eventByDate[s.dateKey] || [];
      eventByDate[s.dateKey].push(s);
    });

    var calDaysHtml = calCells.map(function (cell) {
      if (!cell) return '<div></div>';
      var cls = 'mini-cal-day';
      if (cell.dateKey === todayKey) cls += ' today';
      if (cell.dateKey === selectedDateKey) cls += ' selected';
      if (eventByDate[cell.dateKey] || Solari.Time.isDateOnApprovedPto(state.ptoRequests, emp.id, cell.dateKey)) {
        cls += ' has-event';
      }
      return '<button type="button" class="' + cls + '" data-action="home-cal-day" data-date-key="' + esc(cell.dateKey) + '">' + cell.day + '</button>';
    }).join('');

    var agendaItems = mySchedules.filter(function (s) { return s.dateKey === selectedDateKey; });
    var isSelectedPto = Solari.Time.isDateOnApprovedPto(state.ptoRequests, emp.id, selectedDateKey);
    var agendaHtml = '';
    if (isSelectedPto) {
      agendaHtml += '<div style="padding:8px 10px; border-radius:8px; background:var(--violet-soft); color:var(--violet); font-size:12.5px; font-weight:600; margin-bottom:6px;">Approved Paid Time Off (PTO)</div>';
    }
    if (agendaItems.length) {
      agendaHtml += agendaItems.map(function (ev) {
        return '<div style="display:flex; justify-content:space-between; gap:8px; padding:8px 10px; border:1px solid var(--border); border-radius:8px; margin-bottom:6px; font-size:12.5px;">' +
          '<div><strong>' + esc(ev.workflow) + '</strong><div style="color:var(--text-muted); font-size:11.5px;">' + esc(ev.kind) + ' · ' + esc(ev.timezone) + '</div></div>' +
          '<div class="tabular" style="font-weight:600;">' + esc(ev.start) + '–' + esc(ev.end) + '</div>' +
        '</div>';
      }).join('');
    } else if (!isSelectedPto) {
      agendaHtml += '<div style="color:var(--text-muted); font-size:12.5px; padding:8px 0;">No scheduled shifts or meetings on ' + esc(selectedDateKey) + '.</div>';
    }

    // PTO & Sick Leave Accrual Credits card
    var ptoRowsHtml = Solari.Data.PTO_TYPES.map(function (pt) {
      var b = ptoBal[pt.id];
      var pct = b.capHours > 0 ? Math.min(100, Math.round((b.remaining / b.capHours) * 100)) : 0;
      return '<div style="margin-bottom:10px;">' +
        '<div style="display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:2px;">' +
          '<strong>' + esc(pt.label) + '</strong>' +
          '<span class="tabular"><strong>' + b.remaining + 'h</strong> avail / ' + b.total + 'h accrued (cap ' + b.capDays + 'd · ' + b.capHours + 'h)</span>' +
        '</div>' +
        '<div style="font-size:11px; color:var(--text-muted); margin-bottom:4px;">Accrues ' + pt.ratePerCycle + 'h / full billing cycle · ' + (pt.noticeDays > 0 ? (pt.noticeDays + ' days advance notice') : 'Immediate notification for illness/emergency') + '</div>' +
        '<div class="progress-track"><div class="progress-fill violet" style="width:' + pct + '%"></div></div>' +
      '</div>';
    }).join('') +
      '<div style="font-size:11px; color:var(--text-muted); padding-top:4px; border-top:1px dashed var(--border);">' +
        ptoBal.cyclesWorked + ' billing cycles in ' + ptoBal.calendarYear + ' · Non-carryover · No cash value upon termination' +
      '</div>';

    // Announcements (ERP Releases visible to Admin / CEO only)
    var isAdminUser = Boolean(Solari.Store && Solari.Store.isAdminOrCeo && Solari.Store.isAdminOrCeo());
    var visibleBoards = ANNOUNCEMENT_BOARDS.filter(function (b) {
      return b !== 'ERP Releases' || isAdminUser;
    });
    var allVisibleAnns = (state.announcements || []).filter(function (a) {
      if (!a) return false;
      var nb = normalizeAnnouncementBoard(a.category);
      if (nb === 'ERP Releases' && !isAdminUser) return false;
      return true;
    }).sort(function (a, b) {
      var pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      var dkDiff = String(b.dateKey || '').localeCompare(String(a.dateKey || ''));
      if (dkDiff !== 0) return dkDiff;
      return (Number(b.updatedAt || b.createdAt) || 0) - (Number(a.updatedAt || a.createdAt) || 0);
    });
    var activeAnns = allVisibleAnns.filter(function (a) { return !a.archived; });
    var archivedAnns = allVisibleAnns.filter(function (a) { return !!a.archived; });
    var poolAnns = showArchivedAnns ? archivedAnns : activeAnns;
    var boardCounts = { All: poolAnns.length };
    visibleBoards.forEach(function (b) { boardCounts[b] = 0; });
    poolAnns.forEach(function (a) {
      var nb = normalizeAnnouncementBoard(a && a.category);
      if (boardCounts[nb] !== undefined) boardCounts[nb] = (boardCounts[nb] || 0) + 1;
    });
    var boardFilterOptions = ['All'].concat(visibleBoards);
    if (boardFilterOptions.indexOf(selectedAnnBoard) === -1) selectedAnnBoard = 'All';

    var annTogglesHtml =
      '<div id="home-ann-toggles" style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px; align-items:center;">' +
        boardFilterOptions.map(function (b) {
          var isActive = selectedAnnBoard === b;
          var count = boardCounts[b] || 0;
          return '<button type="button" class="btn btn-xs ' + (isActive ? 'btn-primary' : 'btn-secondary') + '" data-action="home-ann-board" data-board="' + esc(b) + '">' + esc(b) + ' (' + count + ')</button>';
        }).join('') +
        '<button type="button" class="btn btn-xs ' + (showArchivedAnns ? 'btn-primary' : 'btn-ghost') + '" data-action="home-ann-toggle-archived" style="margin-left:auto;">📦 Archived (' + archivedAnns.length + ')</button>' +
      '</div>';

    var annList = selectedAnnBoard === 'All'
      ? poolAnns
      : poolAnns.filter(function (ann) { return normalizeAnnouncementBoard(ann && ann.category) === selectedAnnBoard; });

    var annHtml = annList.map(function (ann) {
      var board = normalizeAnnouncementBoard(ann && ann.category);
      if (ann && (ann.type === 'job-opening' || ann.requisitionId || (board === 'RecruitCaster' && ann.jobMeta))) {
        return Solari.Views.Home.renderFancyJobAnnouncementCard(ann, state, {});
      }
      var hasAllMention = /(^|\s)@(all|everyone)\b/i.test((ann.title || '') + ' ' + (ann.body || ''));
      var mentionTags = Array.isArray(ann.mentions) && ann.mentions.length
        ? (hasAllMention
            ? '<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;"><span class="status-pill status-in" style="font-size:10.5px; padding:1px 8px;">@all (' + ann.mentions.length + ' teammates notified)</span></div>'
            : '<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">' +
                ann.mentions.map(function (m) {
                  return '<span class="status-pill status-in" style="font-size:10.5px; padding:1px 7px;">@' + esc(m.name) + '</span>';
                }).join('') +
              '</div>')
        : '';
      var reqLinkFooter = ann.requisitionId
        ? '<div style="margin-top:8px;"><button type="button" class="btn btn-secondary btn-xs" data-action="open-req-in-hub" data-req-id="' + esc(ann.requisitionId) + '">Open in Recruitment Hub ↗</button></div>'
        : '';
      var canModifyAnn = ann.archived ? isAdminUser : canPostAnnouncement;
      return '<div style="padding:12px; border:1px ' + (ann.archived ? 'dashed' : 'solid') + ' var(--border); border-radius:10px; background:var(--surface-subtle);">' +
        '<div style="display:flex; justify-content:space-between; gap:8px; align-items:center; margin-bottom:4px; flex-wrap:wrap;">' +
          '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
            '<span class="status-pill ' + boardPillClass(board) + '" style="font-size:11px;">' +
              (ann.pinned ? 'Pinned · ' : '') + esc(board) +
            '</span>' +
            (ann.archived ? '<span class="status-pill status-out" style="font-size:10.5px;">Archived</span>' : '') +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:6px;">' +
            '<span class="tabular" style="font-size:11.5px; color:var(--text-muted);">' + esc(ann.dateKey) + '</span>' +
            (canModifyAnn
              ? '<button type="button" class="btn-ghost btn-xs" data-action="open-edit-announcement-modal" data-ann-id="' + esc(ann.id) + '">Edit</button>' +
                '<button type="button" class="btn-ghost btn-xs" style="color:var(--danger);" data-action="delete-announcement" data-ann-id="' + esc(ann.id) + '">Delete</button>'
              : '') +
          '</div>' +
        '</div>' +
        '<div style="font-weight:700; font-size:13.5px;">' + esc(ann.title) + '</div>' +
        '<div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px; white-space:pre-line; line-height:1.5;">' + esc(ann.body) + '</div>' +
        mentionTags +
        reqLinkFooter +
        '<div style="font-size:11.5px; color:var(--text-muted); margin-top:6px;">Posted by ' + esc(ann.author) + (ann.editedBy ? ' · Edited by ' + esc(ann.editedBy) : '') + '</div>' +
      '</div>';
    }).join('') || '<div class="empty-state">' + (showArchivedAnns ? 'No archived announcements yet.' : (selectedAnnBoard === 'All' ? 'No announcements posted yet.' : ('No posts in "' + esc(selectedAnnBoard) + '" yet.'))) + '</div>';

    // My Approved Timesheet Summary (Current Payroll Cut-off)
    var homeCutoff = Solari.Time.getCutoffPeriod ? Solari.Time.getCutoffPeriod(now, tz) : null;
    var myApprovedShifts = (state.shifts || []).filter(function (sh) {
      if (!sh || sh.employeeId !== emp.id || (sh.approvalStatus || 'Pending') !== 'Approved') return false;
      if (!homeCutoff) return true;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      return dk >= homeCutoff.startKey && dk <= homeCutoff.endKey;
    }).slice().sort(function (a, b) { return b.clockInMs - a.clockInMs; });
    var myApprovedTotals = Solari.Time.summarizeShifts(myApprovedShifts, now);
    var myApprovedRowsHtml = myApprovedShifts.slice(0, 5).map(function (sh) {
      var m = Solari.Time.getShiftMetrics(sh, now);
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      var pId = sh.segments && sh.segments[0] ? sh.segments[0].projectId : '';
      var proj = (pId && Solari.Store.getProjectById) ? Solari.Store.getProjectById(pId) : null;
      var excessTag = m.excessBillableMs > 0
        ? (' <span class="status-pill ' + (m.excessApprovalStatus === 'Approved' ? 'status-in' : 'status-break') + '" style="font-size:10px; padding:1px 6px;">+' + Solari.Time.formatDuration(m.excessBillableMs, false) + ' ' + (m.excessApprovalStatus === 'Approved' ? 'excess ✓' : 'excess pending') + '</span>')
        : '';
      return '<tr>' +
        '<td class="tabular">' + esc(dk) + '</td>' +
        '<td class="tabular">' + esc(Solari.Time.formatTimeInZone(sh.clockInMs, tz, false)) + ' → ' + (sh.clockOutMs ? esc(Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false)) : 'Active') + '</td>' +
        '<td>' + esc(proj ? proj.name : 'Shift') + '</td>' +
        '<td class="tabular"><strong>' + esc(Solari.Time.formatDuration(m.billableMs, false)) + '</strong>' + excessTag + '</td>' +
      '</tr>';
    }).join('');
    var approvedTimesheetSummaryHtml =
      '<div class="card" id="home-approved-ts-section">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title">My Approved Timesheet Summary</h2>' +
            (homeCutoff ? '<div style="font-size:11.5px; color:var(--text-muted);">Payroll Cut-off: ' + esc(homeCutoff.label) + '</div>' : '') +
          '</div>' +
          '<button type="button" class="btn-ghost btn-xs" data-view-jump="wfm-timesheets">View All Timesheets →</button>' +
        '</div>' +
        '<div class="grid-3" style="gap:10px; margin-bottom:10px;">' +
          '<div style="padding:10px; background:var(--surface-subtle); border-radius:8px;"><div class="kpi-label">Approved Shifts</div><div class="tabular" style="font-size:17px; font-weight:700;">' + myApprovedTotals.shiftCount + '</div></div>' +
          '<div style="padding:10px; background:var(--surface-subtle); border-radius:8px;"><div class="kpi-label">Approved Net Hrs</div><div class="tabular" style="font-size:17px; font-weight:700;">' + esc(Solari.Time.formatDuration(myApprovedTotals.netWorkedMs, false)) + '</div></div>' +
          '<div style="padding:10px; background:var(--surface-subtle); border-radius:8px;"><div class="kpi-label">Billable Hrs (8h Cap)</div><div class="tabular" style="font-size:17px; font-weight:700; color:#059669;">' + esc(Solari.Time.formatDuration(myApprovedTotals.billableMs, false)) + '</div>' +
            (myApprovedTotals.pendingExcessMs > 0 ? '<div style="font-size:10.5px; color:#b45309;">+' + esc(Solari.Time.formatDuration(myApprovedTotals.pendingExcessMs, false)) + ' excess awaiting approval</div>' : '') +
          '</div>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table><thead><tr><th>Date</th><th>Window</th><th>Workflow</th><th>Billable</th></tr></thead><tbody>' +
            (myApprovedRowsHtml || '<tr><td colspan="4" class="empty-state" style="padding:12px;">No approved timesheets in this Payroll Cut-off yet.</td></tr>') +
          '</tbody></table>' +
        '</div>' +
      '</div>';

    // Visible Employee Login & Live Activities (scoped to assigned employees; Exempt: Manager, Director, Executive, Admin, CEO)
    var isHomeExempt = Solari.Store.isHomeTeamExempt ? Solari.Store.isHomeTeamExempt() : false;
    var scopedTeamEmps = Solari.Store.getVisibleEmployeesForHome
      ? Solari.Store.getVisibleEmployeesForHome(emp)
      : [emp];
    var visibleTeamEmps = scopedTeamEmps.filter(isActiveEmployeeForPresence);
    var visibleIdSet = {};
    scopedTeamEmps.forEach(function (e) { if (e) visibleIdSet[e.id] = true; });

    var loggedInCount = 0;
    var teamPresenceEntries = visibleTeamEmps.map(function (e, idx) {
      var sh = Solari.Store.getOpenShift(e.id);
      if (sh) loggedInCount++;
      return { emp: e, shift: sh, isOnline: Boolean(sh), idx: idx };
    });
    var offlineCount = teamPresenceEntries.length - loggedInCount;
    var activePresenceFilter = (presenceFilter === 'online' || presenceFilter === 'offline') ? presenceFilter : 'all';
    var filteredPresenceEntries = teamPresenceEntries.filter(function (entry) {
      if (activePresenceFilter === 'online') return entry.isOnline;
      if (activePresenceFilter === 'offline') return !entry.isOnline;
      return true;
    });
    if (activePresenceFilter === 'all') {
      filteredPresenceEntries = filteredPresenceEntries.slice().sort(function (a, b) {
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        return a.idx - b.idx;
      });
    }

    var presenceFiltersHtml =
      '<div id="home-presence-filters" style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px;">' +
        [
          { id: 'online', label: 'Online & Active (' + loggedInCount + ')' },
          { id: 'offline', label: 'Offline (' + offlineCount + ')' },
          { id: 'all', label: 'All (' + teamPresenceEntries.length + ')' }
        ].map(function (opt) {
          var isOn = activePresenceFilter === opt.id;
          return '<button type="button" class="btn btn-xs ' + (isOn ? 'btn-primary' : 'btn-secondary') + '" data-action="home-presence-filter" data-filter="' + opt.id + '">' + esc(opt.label) + '</button>';
        }).join('') +
      '</div>';

    var presenceRows = filteredPresenceEntries.map(function (entry) {
      var e = entry.emp;
      var sh = entry.shift;
      var activeSeg = sh && sh.segments && sh.segments.length ? sh.segments[sh.segments.length - 1] : null;
      var activeBrk = sh && sh.breaks ? sh.breaks.find(function (b) { return !b.endMs; }) : null;
      var brkOver = activeBrk && Solari.Time.getBreakOvertimeInfo ? Solari.Time.getBreakOvertimeInfo(activeBrk, now) : null;
      var isOverBrk = Boolean(brkOver && brkOver.isOver);
      var proj = activeSeg ? Solari.Store.getProjectById(activeSeg.projectId) : null;
      var statusHtml = '<span class="status-pill status-out"><span class="dot"></span>Off Shift</span>';
      if (sh) {
        if (activeBrk) {
          if (isOverBrk) {
            statusHtml = '<span class="status-pill status-late status-overbreak"><span class="dot"></span>' + esc(brkOver.label) + ' · ' + esc(activeBrk.name) + ' (+' + esc(Solari.Time.formatDuration(brkOver.overMs, false)) + ')</span>';
          } else {
            statusHtml = '<span class="status-pill status-break"><span class="dot"></span>On Break · ' + esc(activeBrk.name) + '</span>';
          }
        } else {
          var ls = sh.loginStatus || 'Work';
          var cls = ls === 'Coaching' ? 'status-billable' : (ls === 'Training' || ls === 'Huddle' ? 'status-pto' : 'status-in');
          statusHtml = '<span class="status-pill ' + cls + '"><span class="dot"></span>' + esc(ls) + '</span>';
        }
      }
      var rcTel = (Solari.Store.getRingCentralTelemetry ? Solari.Store.getRingCentralTelemetry(e.id) : null);
      var rcFresh = rcTel && rcTel.connected && (now - Number(rcTel.updatedAt || rcTel.lastEventAt || 0) < 20 * 60 * 1000);
      var rcBadgeHtml = rcFresh
        ? (rcTel.onCall
            ? ' <span class="status-pill status-late" style="font-size:9.5px; padding:1px 5px;" title="Active RingCentral Call">📞 On Call</span>'
            : ' <span class="status-pill status-in" style="font-size:9.5px; padding:1px 5px;" title="RingCentral Embeddable Listener Connected">📞 RC Live</span>')
        : '';
      var elapsedStr = sh ? Solari.Time.formatDuration(now - sh.clockInMs, false) : '—';
      return '<tr' + (isOverBrk ? ' class="row-overbreak"' : '') + ' data-home-emp-row="' + esc(e.id) + '">' +
        '<td><strong>' + esc(e.name) + '</strong>' + (isOverBrk ? ' <span class="status-pill status-late" style="font-size:10px; padding:1px 6px;">' + esc(brkOver.label.toUpperCase()) + '</span>' : '') + '<div style="font-size:11px; color:var(--text-muted);">' + esc(e.employeeId) + ' · ' + esc((e.roles || []).join(', ')) + '</div></td>' +
        '<td data-home-emp-status="' + esc(e.id) + '">' + statusHtml + rcBadgeHtml + '</td>' +
        '<td>' + (proj ? esc(proj.client + ' · ' + proj.name) : '<span style="color:var(--text-muted);">—</span>') + '</td>' +
        '<td class="tabular" data-home-emp-elapsed="' + esc(e.id) + '">' + esc(elapsedStr) + '</td>' +
      '</tr>';
    }).join('') || (
      '<tr><td colspan="4" class="empty-state">' +
        (activePresenceFilter === 'online'
          ? 'No active employees are currently clocked in.'
          : (activePresenceFilter === 'offline'
              ? 'No active employees are currently offline.'
              : 'No active employees in your visible scope.')) +
      '</td></tr>'
    );

    var isFeedAdmin = Solari.Store.isAdminOrCeo ? Solari.Store.isAdminOrCeo() : false;
    var filteredAudits = (state.auditTrail || []).filter(function (a) {
      if (isFeedAdmin) return true;
      return Boolean((a.employeeId && a.employeeId === emp.id) || (a.actor && a.actor === emp.name));
    });
    var recentActivities = filteredAudits.slice(0, 12).map(function (a) {
      var actStr = String(a.action || '');
      var isFail = actStr.toLowerCase().indexOf('fail') !== -1 || actStr.indexOf('Sentinel') !== -1;
      var pillBadge = isFail
        ? ' <span class="status-pill status-late" style="font-size:9.5px; padding:1px 6px;">' + (actStr.toLowerCase().indexOf('fail') !== -1 ? 'FAILED' : 'SYSTEM LOG') + '</span>'
        : '';
      return '<div style="display:flex; justify-content:space-between; gap:8px; padding:7px 8px; border-bottom:1px solid var(--border); font-size:12px;' + (isFail ? ' background:rgba(239,68,68,0.06); border-left:3px solid #dc2626; border-radius:4px;' : '') + '">' +
        '<div><strong' + (isFail ? ' style="color:#b91c1c;"' : '') + '>' + esc(a.action) + '</strong>' + pillBadge + ' · ' + esc(a.detail) + '<div style="font-size:11px; color:var(--text-muted);">Actor: ' + esc(a.actor) + '</div></div>' +
        '<span class="tabular" style="color:var(--text-muted); white-space:nowrap;">' + esc(Solari.Time.formatTimeInZone(a.at, tz, false)) + '</span>' +
      '</div>';
    }).join('');

    var teamPresenceHtml =
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">' + (isHomeExempt ? 'All Employee Logins &amp; Live Activities' : 'Assigned Employee Logins &amp; Live Activities') + '</h2>' +
          '<div style="display:flex; align-items:center; gap:6px;">' +
            '<span class="status-pill status-in tabular">' + loggedInCount + ' / ' + teamPresenceEntries.length + ' Active</span>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="sync-live-now" title="Refresh live cloud status">↻ Sync</button>' +
          '</div>' +
        '</div>' +
        presenceFiltersHtml +
        '<div class="table-wrap">' +
          '<table><thead><tr><th>Employee</th><th>Login Status</th><th>Workflow</th><th>Duration</th></tr></thead><tbody>' + presenceRows + '</tbody></table>' +
        '</div>' +
      '</div>';

    var recentActivityCardHtml =
      '<div class="card" id="home-recent-activity-section">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Recent Activity Feed</h2>' +
          '<span class="status-pill status-out tabular">' + (isFeedAdmin ? 'All Updates (Admin) · ' : 'My Updates · ') + Math.min(filteredAudits.length, 12) + '</span>' +
        '</div>' +
        (recentActivities
          ? '<div>' + recentActivities + '</div>'
          : '<div class="empty-state">No recent activity events for your account yet.</div>') +
      '</div>';

    return '' +
      '<div class="home-hero-card">' +
        '<div class="home-hero-top">' +
          '<div>' +
            '<h1 style="margin:0; font-size:22px; font-weight:700;">' + esc(getGreeting(now, tz)) + ', ' + esc(emp.firstName || emp.name) + '</h1>' +
            '<p style="margin:4px 0 0; color:#e0e7ff; font-size:13px;">' + esc(emp.role) + ' · ' + esc(emp.department) + ' (' + esc(emp.location) + ', ' + esc(emp.country) + ')</p>' +
          '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            (openShift
              ? '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="wfm-timeclock">Active Shift · Open Timeclock</button>'
              : '<button type="button" class="btn btn-emerald btn-sm" data-action="open-clockin-modal">Select a Workflow &amp; Clock In</button>') +
          '</div>' +
        '</div>' +
        '<div class="home-clocks-grid">' + clocksHtml + '</div>' +
      '</div>' +

      '<div class="grid-main">' +
        '<div style="display:flex; flex-direction:column; gap:18px;">' +
          teamPresenceHtml +
          '<div class="card">' +
            '<div class="card-header">' +
              '<h2 class="card-title">Announcement Board</h2>' +
              (canPostAnnouncement ? '<button type="button" class="btn btn-secondary btn-xs" data-action="open-announcement-modal">+ Post Memo</button>' : '') +
            '</div>' +
            annTogglesHtml +
            '<div style="display:flex; flex-direction:column; gap:10px;">' + annHtml + '</div>' +
          '</div>' +

          approvedTimesheetSummaryHtml +
        '</div>' +

        '<div style="display:flex; flex-direction:column; gap:18px;">' +
          '<div class="card">' +
            '<div class="card-header">' +
              '<h2 class="card-title">Schedule Calendar · ' + esc(monthTitle) + '</h2>' +
              '<button type="button" class="btn-ghost btn-xs" data-view-jump="wfm-schedules">Full Roster →</button>' +
            '</div>' +
            '<div class="mini-cal-grid">' +
              '<div class="mini-cal-head">Su</div><div class="mini-cal-head">Mo</div><div class="mini-cal-head">Tu</div>' +
              '<div class="mini-cal-head">We</div><div class="mini-cal-head">Th</div><div class="mini-cal-head">Fr</div><div class="mini-cal-head">Sa</div>' +
              calDaysHtml +
            '</div>' +
            '<div class="field-label" style="margin-bottom:6px;">Agenda for ' + esc(selectedDateKey) + '</div>' +
            agendaHtml +
          '</div>' +

          '<div class="card">' +
            '<div class="card-header">' +
              '<h2 class="card-title">PTO &amp; SL Accrual Credits</h2>' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="open-pto-modal">+ Request Leave</button>' +
            '</div>' +
            ptoRowsHtml +
          '</div>' +
          recentActivityCardHtml +
        '</div>' +
      '</div>';
  }

  function updateTicks() {
    var now = Solari.Time.now();
    (Solari.Data.HOME_CLOCK_ZONES || []).forEach(function (z) {
      var tEl = document.querySelector('[data-home-clock-time="' + z.id + '"]');
      var dEl = document.querySelector('[data-home-clock-date="' + z.id + '"]');
      if (tEl) tEl.textContent = Solari.Time.formatTimeInZone(now, z.id, true);
      if (dEl) dEl.textContent = Solari.Time.formatDateInZone(now, z.id);
    });
    document.querySelectorAll('[data-home-emp-elapsed]').forEach(function (el) {
      var empId = el.getAttribute('data-home-emp-elapsed');
      if (!empId) return;
      var sh = Solari.Store.getOpenShift(empId);
      el.textContent = sh ? Solari.Time.formatDuration(now - sh.clockInMs, false) : '—';
      var activeBrk = sh && sh.breaks ? sh.breaks.find(function (b) { return !b.endMs; }) : null;
      var brkOver = activeBrk && Solari.Time.getBreakOvertimeInfo ? Solari.Time.getBreakOvertimeInfo(activeBrk, now) : null;
      var isOverBrk = Boolean(brkOver && brkOver.isOver);
      var rowEl = document.querySelector('[data-home-emp-row="' + empId + '"]');
      if (rowEl) rowEl.classList.toggle('row-overbreak', isOverBrk);
      var stCell = document.querySelector('[data-home-emp-status="' + empId + '"]');
      if (stCell && sh && activeBrk && isOverBrk) {
        stCell.innerHTML = '<span class="status-pill status-late status-overbreak"><span class="dot"></span>' + esc(brkOver.label) + ' · ' + esc(activeBrk.name) + ' (+' + esc(Solari.Time.formatDuration(brkOver.overMs, false)) + ')</span>';
      }
    });
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Home = {
    render: renderHome,
    updateTicks: updateTicks,
    selectDate: function (dk) { selectedDateKey = dk; },
    setAnnouncementBoard: function (b) { selectedAnnBoard = b || 'All'; },
    getAnnouncementBoard: function () { return selectedAnnBoard; },
    setShowArchivedAnnouncements: function (v) { showArchivedAnns = !!v; },
    getShowArchivedAnnouncements: function () { return showArchivedAnns; },
    setPresenceFilter: function (f) { presenceFilter = (f === 'online' || f === 'offline') ? f : 'all'; },
    getPresenceFilter: function () { return presenceFilter; },
    isActiveEmployeeForPresence: isActiveEmployeeForPresence,
    renderFancyJobAnnouncementCard: function (ann, stObj, opts) {
      var stRef = stObj || (Solari.Store && Solari.Store.getState ? Solari.Store.getState() : {});
      var jm = ann && ann.jobMeta ? ann.jobMeta : {};
      var reqIdRef = (ann && ann.requisitionId) || jm.reqId || '';
      var reqList = (stRef && Array.isArray(stRef.requisitions)) ? stRef.requisitions : [];
      var candList = (stRef && Array.isArray(stRef.candidates)) ? stRef.candidates : [];
      var reqObj = reqIdRef ? reqList.find(function (r) { return r && r.id === reqIdRef; }) : null;
      if (!reqObj && (jm.client || jm.workflow || jm.title)) {
        reqObj = reqList.find(function (r) {
          return r && String(r.client || '').trim().toLowerCase() === String(jm.client || '').trim().toLowerCase() &&
            String(r.assignedWorkflow || r.title || '').trim().toLowerCase() === String(jm.workflow || jm.title || '').trim().toLowerCase();
        }) || null;
        if (reqObj && !reqIdRef) reqIdRef = reqObj.id;
      }
      var cTitle = (reqObj && reqObj.title) || jm.title || (ann && ann.title) || 'Open Position';
      var cClient = (reqObj && reqObj.client) || jm.client || 'Solari Staffing';
      var cWf = (reqObj && reqObj.assignedWorkflow) || jm.workflow || '';
      var cLoc = (reqObj && reqObj.location) || jm.location || 'Iloilo, PH';
      var cSkill = (reqObj && reqObj.skillset) || jm.skillset || 'Non-Voice';
      var cOpen = Math.max(1, Number((reqObj && reqObj.openings) || jm.openings || 1));
      var cHired = reqObj
        ? candList.filter(function (c) { return c && c.reqId === reqObj.id && c.stage === 'Hired'; }).length
        : Number(jm.hiredCount || 0);
      var cRem = Math.max(0, cOpen - cHired);
      var cSalary = Number((reqObj && reqObj.salaryOffered) || jm.salaryOffered || 32000);
      var cStipend = (reqObj ? reqObj.includeInternetStipend : jm.includeInternetStipend) ? Number((reqObj && reqObj.internetStipendAmount) || jm.internetStipendAmount || 1500) : 0;
      var cJdName = (reqObj && (reqObj.jobDescriptionName || reqObj.resumeAttachmentName)) || jm.jobDescriptionName || '';
      var cJdData = (reqObj && (reqObj.jobDescriptionData || reqObj.resumeAttachmentData)) || '';
      var cMgr = (reqObj && reqObj.hiringManager) || jm.hiringManager || 'Solari Recruitment';
      var rawSt = String((reqObj && reqObj.status) || (ann && ann.recruitmentStatus) || jm.status || 'Open');
      if (rawSt !== 'Canceled' && cRem === 0) rawSt = 'Closed';
      var cStatus = rawSt === 'Filled' ? 'Closed' : rawSt;
      var cStCls = cStatus === 'Open' ? 'status-in' : (cStatus === 'On Hold' ? 'status-break' : (cStatus === 'Canceled' ? 'status-late' : 'status-out'));
      var hostOri = (global.location && global.location.origin && global.location.origin.indexOf('http') === 0)
        ? global.location.origin
        : (global.SOLARI_ENV === 'qa' ? 'https://qa.solaristaffing.net' : 'https://erp.solaristaffing.net');
      var applyHref = reqIdRef ? (hostOri + '/apply?req=' + encodeURIComponent(reqIdRef)) : '';
      var mentionCnt = Array.isArray(ann && ann.mentions) ? ann.mentions.length : 0;
      var compTxt = '₱' + cSalary.toLocaleString('en-US') + '/mo' + (cStipend ? (' + ₱' + cStipend.toLocaleString('en-US') + ' Stipend') : '');
      var isArchivedAnn = Boolean(ann && ann.archived);
      var isAdminUser = Boolean(Solari.Store && Solari.Store.isAdminOrCeo && Solari.Store.isAdminOrCeo());
      var showEditControls = !(opts && opts.hideActions) && (isArchivedAnn ? isAdminUser : Boolean(Solari.Store && Solari.Store.hasPermission && Solari.Store.hasPermission('post_announcements')));
      return '<div class="rc-job-card' + (isArchivedAnn ? ' is-archived' : '') + '" data-rc-ann-id="' + esc(ann && ann.id) + '">' +
        '<div class="rc-job-banner">' +
          '<div class="rc-job-banner-left">' +
            '<div class="rc-job-logo-wrap"><img src="assets/solari-logo.png?v=20261208b" alt="Solari Staffing" class="rc-job-logo" /></div>' +
            '<div style="min-width:0;">' +
              '<div class="rc-job-kicker">RECRUITCASTER · JOB OPENING</div>' +
              '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:2px;">' +
                '<span class="rc-mention-all-pill">@all' + (mentionCnt ? (' · ' + mentionCnt + ' notified') : '') + '</span>' +
                '<span class="status-pill ' + cStCls + '" style="font-size:10px; padding:1px 7px;">' + esc(cStatus) + '</span>' +
                (isArchivedAnn ? '<span class="status-pill status-out" style="font-size:10px; padding:1px 7px;">Archived</span>' : '') +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:6px;">' +
            '<span class="tabular" style="font-size:11px; color:#cbd5e1;">' + esc((ann && ann.dateKey) || '') + '</span>' +
            (showEditControls && ann && ann.id
              ? '<button type="button" class="btn-ghost btn-xs" style="color:#e2e8f0;" data-action="open-edit-announcement-modal" data-ann-id="' + esc(ann.id) + '">Edit</button>' +
                '<button type="button" class="btn-ghost btn-xs" style="color:#fca5a5;" data-action="delete-announcement" data-ann-id="' + esc(ann.id) + '">Delete</button>'
              : '') +
          '</div>' +
        '</div>' +
        '<div class="rc-job-content">' +
          '<div class="rc-job-title">' + esc((ann && ann.title) || ('Now Hiring: ' + cTitle)) + '</div>' +
          '<div class="rc-job-meta-chips">' +
            '<span class="rc-job-chip is-client">🏢 ' + esc(cClient) + '</span>' +
            (cWf ? '<span class="rc-job-chip is-workflow">⚙️ ' + esc(cWf) + '</span>' : '') +
            '<span class="rc-job-chip">🎯 ' + esc(cSkill) + '</span>' +
            '<span class="rc-job-chip tabular">' + (cRem === 0 ? ('✓ ' + cHired + '/' + cOpen + ' hired · Filled') : ('🪑 ' + cRem + '/' + cOpen + ' open' + (cHired > 0 ? (' · ' + cHired + ' hired') : ''))) + '</span>' +
            '<span class="rc-job-chip">📍 ' + esc(cLoc) + '</span>' +
            '<span class="rc-job-chip tabular">💼 ' + esc(compTxt) + '</span>' +
            (cJdName
              ? (cJdData
                  ? '<a class="rc-job-chip" href="' + esc(cJdData) + '" download="' + esc(cJdName) + '" target="_blank" rel="noopener noreferrer" style="text-decoration:none; color:var(--primary);">📄 JD: ' + esc(cJdName) + ' ↗</a>'
                  : '<span class="rc-job-chip">📄 JD: ' + esc(cJdName) + '</span>')
              : '') +
          '</div>' +
          '<div class="rc-job-body">' + esc((ann && ann.body) || '') + '</div>' +
          '<div class="rc-job-footer">' +
            '<div style="font-size:11.5px; color:var(--text-muted);">Hiring Mgr: <strong>' + esc(cMgr) + '</strong> · Posted by ' + esc((ann && ann.author) || 'Solari RecruitCaster') + '</div>' +
            '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
              (reqIdRef ? '<button type="button" class="btn btn-primary btn-xs" data-action="open-req-in-hub" data-req-id="' + esc(reqIdRef) + '">Open in Recruitment Hub ↗</button>' : '') +
              (applyHref && cStatus === 'Open' ? '<a class="btn btn-secondary btn-xs" href="' + esc(applyHref) + '" target="_blank" rel="noopener noreferrer">Public Apply Form ↗</a>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    },
    normalizeBoard: normalizeAnnouncementBoard,
    ANNOUNCEMENT_BOARDS: ANNOUNCEMENT_BOARDS
  };
})(window);
