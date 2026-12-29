(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var actionLog = [];
  var lastSuiteRun = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function updateQaClockPill() {
    var pill = document.getElementById('qa-clock-status');
    if (!pill) return;
    var offset = Solari.Time.getClockOffsetMs();
    var tz = Solari.Store.getState().selectedTimezone;
    if (offset === 0) {
      pill.textContent = 'Clock: Real Time';
      pill.classList.remove('shifted');
    } else {
      var hrs = (offset / 3600000).toFixed(1);
      var sign = offset >= 0 ? '+' : '';
      pill.textContent = 'Simulated (' + sign + hrs + 'h): ' +
        Solari.Time.getDateKeyInZone(Solari.Time.now(), tz) + ' ' +
        Solari.Time.formatTimeInZone(Solari.Time.now(), tz, false);
      pill.classList.add('shifted');
    }
  }

  function shiftTimeByMs(deltaMs, label) {
    var prevTz = Solari.Store.getState().selectedTimezone;
    var prevDayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), prevTz);

    Solari.Time.setClockOffsetMs(Solari.Time.getClockOffsetMs() + deltaMs);

    var newDayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), prevTz);
    // If simulated time crossed into a new day and auto-notify is enabled, trigger previous-day alert
    var state = Solari.Store.getState();
    if (newDayKey !== prevDayKey && state.autoNotifyOnOpen) {
      Solari.Store.ensurePreviousDayNotificationForEmployee(state.activeEmployeeId, false);
      Solari.Store.save();
    }

    updateQaClockPill();
    Solari.UI.renderAll();
    Solari.UI.showToast(label || 'QA simulated clock updated.');
  }

  function jumpToZonedTime(dayOffsetFromToday, timeStr, label) {
    var tz = Solari.Store.getState().selectedTimezone;
    var currentSim = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(currentSim, tz);
    var targetDayKey = Solari.Time.shiftDateKey(todayKey, dayOffsetFromToday);
    var targetMs = Solari.Time.zonedDateTimeToMs(targetDayKey, timeStr, tz);
    var newOffset = targetMs - Date.now();
    Solari.Time.setClockOffsetMs(newOffset);

    var state = Solari.Store.getState();
    if (dayOffsetFromToday !== 0 && state.autoNotifyOnOpen) {
      Solari.Store.ensurePreviousDayNotificationForEmployee(state.activeEmployeeId, false);
      Solari.Store.save();
    }

    updateQaClockPill();
    Solari.UI.renderAll();
    Solari.UI.showToast(label || ('Jumped to ' + targetDayKey + ' ' + timeStr + ' (' + tz + ')'));
  }

  function resetClock() {
    Solari.Time.setClockOffsetMs(0);
    updateQaClockPill();
    Solari.UI.renderAll();
    Solari.UI.showToast('QA clock reset to real system time.');
  }

  function applyPreset(presetId) {
    var tz = Solari.Store.getState().selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var yestKey = Solari.Time.shiftDateKey(todayKey, -1);

    if (presetId === 'default') {
      Solari.Store.resetDemo(true);
      Solari.UI.showToast('Loaded Default Demo Roster.');
      return;
    }

    if (presetId === 'empty') {
      var emptyState = {
        version: 1,
        activeEmployeeId: 'emp-qa-1',
        selectedTimezone: tz,
        workspaceRole: 'employee',
        autoNotifyOnOpen: true,
        digestScheduleTime: '08:30',
        employees: [
          {
            id: 'emp-qa-1',
            name: 'Taylor QA',
            initials: 'TQ',
            role: 'QA Test Agent',
            department: 'Quality Assurance',
            timezone: tz,
            scheduledStart: '09:00',
            hourlyRate: 95,
            ptoAllowance: { vacation: 120, sick: 64, personal: 24 },
            notifyChannel: 'In-App + Desktop + Email Digest',
            email: 'taylor.qa@solari.work'
          }
        ],
        shifts: [],
        ptoRequests: [],
        notifications: [],
        dismissedBannerKeys: {}
      };
      Solari.Store.replaceState(emptyState);
      Solari.Store.ensurePreviousDayNotificationForEmployee('emp-qa-1', false);
      Solari.Store.save();
      Solari.UI.renderAll();
      Solari.UI.showToast('Loaded Empty / Zero-Data state.');
      return;
    }

    if (presetId === 'edge-tz') {
      var base = Solari.Data.createSeedState({ withDemo: true });
      base.selectedTimezone = 'America/New_York';
      var nyYest = Solari.Time.getPreviousDayKey('America/New_York', now);
      var nyStart = Solari.Time.zonedDateTimeToMs(nyYest, '22:00', 'America/New_York');
      var nyEnd = nyStart + 6 * 3600000; // Cross-midnight 22:00 -> 04:00
      base.shifts = [
        {
          id: 'sh-qa-cross',
          employeeId: 'emp-maya',
          clockInMs: nyStart,
          clockOutMs: nyEnd,
          breaks: [
            { id: 'brk-qa-1', typeId: 'lunch-30', name: 'Lunch Break', paid: false, startMs: nyStart + 2 * 3600000, endMs: nyStart + 2.5 * 3600000 }
          ],
          segments: [
            { id: 'seg-qa-1', projectId: 'ipermit-permit-application', billable: true, rate: 105, startMs: nyStart, endMs: nyEnd, note: 'Overnight cross-midnight queue' }
          ]
        }
      ];
      base.notifications = [];
      Solari.Store.replaceState(base);
      Solari.Store.ensurePreviousDayNotificationForEmployee('emp-maya', false);
      Solari.Store.save();
      Solari.UI.renderAll();
      Solari.UI.showToast('Loaded Cross-Midnight & Multi-TZ Edge Case preset.');
      return;
    }

    if (presetId === 'overtime') {
      var otState = Solari.Data.createSeedState({ withDemo: true });
      var startMs = Solari.Time.zonedDateTimeToMs(yestKey, '07:30', tz);
      var endMs = startMs + 11 * 3600000; // 11h gross
      otState.shifts.unshift({
        id: 'sh-qa-ot',
        employeeId: otState.activeEmployeeId,
        clockInMs: startMs,
        clockOutMs: endMs,
        breaks: [
          { id: 'b1', typeId: 'short-15', name: 'Short Break', paid: true, startMs: startMs + 2 * 3600000, endMs: startMs + 2.25 * 3600000 },
          { id: 'b2', typeId: 'lunch-30', name: 'Lunch Break', paid: false, startMs: startMs + 4.5 * 3600000, endMs: startMs + 5 * 3600000 },
          { id: 'b3', typeId: 'wellness-20', name: 'Wellness / Personal', paid: false, startMs: startMs + 8 * 3600000, endMs: startMs + 8.5 * 3600000 }
        ],
        segments: [
          { id: 's1', projectId: 'ipermit-permit-application', billable: true, rate: 105, startMs: startMs, endMs: startMs + 5 * 3600000, note: 'Morning permit sprint' },
          { id: 's2', projectId: 'ipermit-final-inspection', billable: true, rate: 95, startMs: startMs + 5 * 3600000, endMs: startMs + 9 * 3600000, note: 'Afternoon inspections' },
          { id: 's3', projectId: 'ipermit-mailing', billable: false, rate: 0, startMs: startMs + 9 * 3600000, endMs: endMs, note: 'Internal mailing prep review' }
        ]
      });
      otState.notifications = [];
      Solari.Store.replaceState(otState);
      Solari.Store.ensurePreviousDayNotificationForEmployee(otState.activeEmployeeId, true);
      Solari.Store.save();
      Solari.UI.renderAll();
      Solari.UI.showToast('Loaded Overtime & Multi-Break preset (yesterday).');
      return;
    }

    if (presetId === 'stress') {
      var stress = Solari.Data.createSeedState({ withDemo: true });
      var extraEmps = [];
      var extraShifts = [];
      var extraPto = [];
      var tzPool = ['America/New_York', 'America/Los_Angeles', 'Europe/London', 'Asia/Singapore', 'Asia/Tokyo'];

      for (var i = 1; i <= 14; i++) {
        var eid = 'emp-stress-' + i;
        var empTz = tzPool[i % tzPool.length];
        extraEmps.push({
          id: eid,
          name: 'Agent #' + (i + 4),
          initials: 'A' + i,
          role: i % 2 === 0 ? 'Support Agent' : 'Account Specialist',
          department: i % 3 === 0 ? 'Enterprise Care' : 'Customer Delivery',
          timezone: empTz,
          scheduledStart: '09:00',
          hourlyRate: 85 + (i % 4) * 10,
          ptoAllowance: { vacation: 120, sick: 64, personal: 24 },
          notifyChannel: 'In-App + Email Digest',
          email: 'agent' + (i + 4) + '@solari.work'
        });

        for (var d = -4; d <= -1; d++) {
          var dk = Solari.Time.shiftDateKey(todayKey, d);
          var stMs = Solari.Time.zonedDateTimeToMs(dk, i % 5 === 0 ? '09:16' : '08:57', tz);
          extraShifts.push({
            id: 'sh-st-' + i + '-' + d,
            employeeId: eid,
            clockInMs: stMs,
            clockOutMs: stMs + 8.5 * 3600000,
            breaks: [
              { id: 'b-st-' + i + '-' + d, typeId: 'lunch-30', name: 'Lunch Break', paid: false, startMs: stMs + 4 * 3600000, endMs: stMs + 4.5 * 3600000 }
            ],
            segments: [
              { id: 'sg-st-' + i + '-' + d, projectId: 'ipermit-auditing', billable: true, rate: 95, startMs: stMs, endMs: stMs + 8.5 * 3600000, note: 'Stress fixture shift' }
            ]
          });
        }

        if (i % 3 === 0) {
          extraPto.push({
            id: 'pto-st-' + i,
            employeeId: eid,
            type: 'vacation',
            startDate: todayKey,
            endDate: todayKey,
            hours: 8,
            status: i % 2 === 0 ? 'Approved' : 'Pending',
            reason: 'Stress test PTO',
            createdAt: now - 86400000
          });
        }
      }

      stress.employees = stress.employees.concat(extraEmps);
      stress.shifts = stress.shifts.concat(extraShifts);
      stress.ptoRequests = stress.ptoRequests.concat(extraPto);
      stress.workspaceRole = 'manager';
      Solari.Store.replaceState(stress);
      Solari.UI.renderAll();
      Solari.UI.showToast('Loaded Stress Fixture (18 agents, 60+ shifts).');
    }
  }

  function runAutomatedQaSuite() {
    var startPerf = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
    var snapshotJson = JSON.stringify(Solari.Store.getState());
    var savedOffset = Solari.Time.getClockOffsetMs();
    var savedView = Solari.UI.getView();

    var results = [];
    function check(name, cond, detail) {
      results.push({
        name: name,
        pass: Boolean(cond),
        detail: detail || ''
      });
    }

    try {
      Solari.Time.setClockOffsetMs(0);
      var state = Solari.Store.resetDemo(true);
      var emp = Solari.Store.getActiveEmployee();

      check('Seed state creates active employee & shifts', state.employees.length >= 4 && state.shifts.length >= 5,
        state.employees.length + ' employees, ' + state.shifts.length + ' shifts');

      // Auto previous-day notification
      check('Auto previous-day notification created on reset', state.notifications.length >= 1,
        'notifications=' + state.notifications.length);

      var prevSum = Solari.Time.getPreviousDaySummary(state, emp.id, state.selectedTimezone);
      check('Previous-day hours summary computes net & billable', prevSum.netWorkedMs > 0 && prevSum.billableMs > 0,
        'net=' + Solari.Time.formatDuration(prevSum.netWorkedMs) + ', billable=' + Solari.Time.formatDuration(prevSum.billableMs));

      // Client & Workflow catalog (iPermit active, Solari removed as client)
      var solariClient = Solari.Store.getClients().some(function (c) { return c.name === 'Solari'; });
      var ipermitWfs = Solari.Store.getWorkflowsForClient('iPermit').map(function (w) { return w.name; });
      check('Client catalog excludes Solari and matches iPermit workflow specs',
        !solariClient &&
        ipermitWfs.indexOf('Final Inspection') !== -1 &&
        ipermitWfs.indexOf('Auditing') !== -1 &&
        ipermitWfs.indexOf('Invoice') !== -1 &&
        ipermitWfs.indexOf('Mailing') !== -1 &&
        ipermitWfs.indexOf('Permit Application') !== -1);

      // RBAC 7 access levels + permissions & guardrails
      Solari.Store.setRolePreview('Agent');
      var agentDenied = !Solari.Store.hasPermission('approve_pto') && !Solari.Store.hasPermission('view_access_management');
      Solari.Store.setRolePreview('CEO');
      var ceoCanViewAccess = Solari.Store.hasPermission('view_access_management') && !Solari.Store.hasPermission('delete_users');
      var ceoBlockedAdmin = !Solari.Store.toggleUserRole('emp-maya', 'Admin').ok;
      Solari.Store.setRolePreview('Admin');
      var adminGrantHr = Solari.Store.toggleUserRole('emp-maya', 'HR').ok;
      var newUser = Solari.Store.addEmployee({ name: 'RBAC Test User', roles: ['Supervisor'], selectAfterAdd: false });
      var adminDeleteUser = newUser && Solari.Store.deleteUser(newUser.id).ok;
      Solari.Store.setRolePreview(null);
      check('RBAC enforces all 9 access levels (incl. Director & Executive), CEO limits, and Admin user management',
        Solari.Data.ACCESS_ROLES.length === 9 && agentDenied && ceoCanViewAccess && ceoBlockedAdmin && adminGrantHr && adminDeleteUser);

      // Clock in -> switch segment -> break -> end break -> clock out
      var sh = Solari.Store.clockIn(emp.id, { projectId: 'ipermit-permit-application', billable: true, note: 'QA Test' });
      check('Clock In opens active shift', Boolean(sh && !sh.clockOutMs));

      var seg2 = Solari.Store.switchSegment(emp.id, { projectId: 'ipermit-mailing', billable: false, note: 'QA Non-Billable' });
      check('Mid-shift task switch adds non-billable segment', sh.segments.length === 2 && seg2.billable === false);

      var brkPaid = Solari.Store.startBreak(emp.id, 'short-15');
      check('Start paid break marks break active', Boolean(brkPaid && brkPaid.paid === true && !brkPaid.endMs));
      Solari.Store.endBreak(emp.id);

      var brkUnpaid = Solari.Store.startBreak(emp.id, 'lunch-30');
      check('Start unpaid lunch marks break unpaid', Boolean(brkUnpaid && brkUnpaid.paid === false));
      Solari.Store.endBreak(emp.id);

      var closed = Solari.Store.clockOut(emp.id);
      check('Clock Out closes shift and all breaks/segments', Boolean(closed && closed.clockOutMs && closed.breaks.every(function (b) { return !!b.endMs; })));

      // Exact break/billable math check on deterministic synthetic shift
      var t0 = Date.UTC(2026, 11, 2, 9, 0, 0);
      var syntheticShift = {
        id: 'qa-math',
        employeeId: emp.id,
        clockInMs: t0,
        clockOutMs: t0 + 8 * 3600000, // 8h gross
        breaks: [
          { id: 'b1', paid: true, startMs: t0 + 2 * 3600000, endMs: t0 + 2.25 * 3600000 },   // 15m paid
          { id: 'b2', paid: false, startMs: t0 + 4 * 3600000, endMs: t0 + 4.5 * 3600000 }   // 30m unpaid
        ],
        segments: [
          { id: 's1', billable: true, rate: 100, startMs: t0, endMs: t0 + 6 * 3600000 },    // 6h minus 30m unpaid = 5.5h billable
          { id: 's2', billable: false, rate: 0, startMs: t0 + 6 * 3600000, endMs: t0 + 8 * 3600000 } // 2h non-billable
        ]
      };
      var m = Solari.Time.getShiftMetrics(syntheticShift);
      check('Paid break keeps net hours; unpaid break deducts exact overlap',
        m.netWorkedMs === 7.5 * 3600000 && m.billableMs === 5.5 * 3600000 && Math.abs(m.revenue - 550) < 0.01,
        'net=7.5h, billable=5.5h, rev=$' + m.revenue.toFixed(2));

      // Timezone selection & punctuality
      Solari.Store.setTimezone('America/New_York');
      var nyKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/New_York');
      var nyLateMs = Solari.Time.zonedDateTimeToMs(nyKey, '09:15', 'America/New_York');
      var nyOnTimeMs = Solari.Time.zonedDateTimeToMs(nyKey, '09:05', 'America/New_York');
      check('Timezone zonedDateTimeToMs & punctuality grace period (10m)',
        Solari.Time.isLateClockIn(nyLateMs, '09:00', 'America/New_York') === true &&
        Solari.Time.isLateClockIn(nyOnTimeMs, '09:00', 'America/New_York') === false);

      // PTO request & approval balance update (contractual 14-day advance notice + accrual caps)
      var vacBefore = Solari.Time.computePtoBalance(emp, Solari.Store.getState().ptoRequests).vacation.remaining;
      var rejectedShortNotice = Solari.Store.requestPto({
        employeeId: emp.id,
        type: 'vacation',
        startDate: Solari.Time.shiftDateKey(nyKey, 3),
        endDate: Solari.Time.shiftDateKey(nyKey, 3),
        hours: 8,
        enforceNotice: true,
        reason: 'Too short notice'
      });
      var immediateSl = Solari.Store.requestPto({
        employeeId: emp.id,
        type: 'sick',
        startDate: nyKey,
        endDate: nyKey,
        hours: 4,
        enforceNotice: true,
        reason: 'Acute flu notice'
      });
      var ptoTargetKey = Solari.Time.shiftDateKey(nyKey, 15);
      var ptoSameYear = ptoTargetKey.slice(0, 4) === nyKey.slice(0, 4);
      var pto = Solari.Store.requestPto({
        employeeId: emp.id,
        type: 'vacation',
        startDate: ptoSameYear ? ptoTargetKey : nyKey,
        endDate: ptoSameYear ? ptoTargetKey : nyKey,
        hours: 8,
        enforceNotice: ptoSameYear,
        reason: 'QA PTO test'
      });
      Solari.Store.updatePtoStatus(pto.id, 'Approved');
      var vacAfter = Solari.Time.computePtoBalance(emp, Solari.Store.getState().ptoRequests).vacation.remaining;
      check('PTO enforces 2-week notice, SL allows immediate notice, and PTO approval deducts accrued credits',
        Boolean(rejectedShortNotice && rejectedShortNotice.ok === false && immediateSl && immediateSl.id && vacBefore - vacAfter === 8),
        vacBefore + 'h -> ' + vacAfter + 'h');

      // Notify all agents of previous day hours
      var batch = Solari.Store.dispatchAllAgentsPreviousDayNotifications();
      check('Notify All Agents generates yesterday digest for every employee',
        batch.length === Solari.Store.getState().employees.length,
        'dispatched=' + batch.length);

      // CSV export
      var csv = Solari.Store.exportCsv();
      check('CSV export includes header & shift rows', csv.indexOf('Billable Hours') !== -1 && csv.split('\n').length >= 5);

      // Time Travel simulation check
      Solari.Time.setClockOffsetMs(24 * 3600000);
      var futureKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/New_York');
      check('QA Time Travel shifts Solari.Time.now() forward +1 day', futureKey === Solari.Time.shiftDateKey(nyKey, 1));

      // ERP/HRIS Modules: Schedules, Timesheet Approvals, ATS, Pipeline CRM, Workorders
      Solari.Time.setClockOffsetMs(0);
      Solari.Store.setRolePreview('Admin');
      var sched = Solari.Store.addScheduleShift({ employeeId: emp.id, dateKey: nyKey, start: '09:00', end: '18:00', workflow: 'iPermit · Auditing' });
      Solari.Store.setShiftApprovalStatus(closed.id, 'Approved');
      var deal = Solari.Store.addCrmDeal({ title: 'QA Deal', client: 'iPermit', value: 15000, stage: 'Lead In' });
      Solari.Store.moveCrmDealStage(deal.id, 'Negotiation');
      var cand = Solari.Store.addCandidate({ name: 'QA Candidate', reqId: 'req-1' });
      Solari.Store.moveCandidateStage(cand.id, 'Interview');
      var wo = Solari.Store.addWorkorder({
        woNumber: '99',
        clientName: 'Test Client',
        signatoryName: 'John Smith',
        signatoryTitle: 'VP of Operations',
        billingContact: 'jane.doe@acmecorp.com',
        kpis: [{ metric: 'CSAT', target: '>= 90%', frequency: 'Monthly', weight: 50 }],
        workflows: [],
        staffRows: [{ num: 1, workflow: 'Auditing', ftes: 2, location: 'Philippines', minHoursWk: 80, hourlyRate: 10, monthlyBudget: 3460, billingPeriod: 'monthly', startDate: 'n/a' }]
      });
      Solari.Store.signWorkorderClient(wo.id, 'QA Signer');
      check('ERP/HRIS services (Schedules, Timesheet Approval, ATS, Pipeline CRM, Workorder KPIs) mutate cleanly',
        Boolean(sched && closed.approvalStatus === 'Approved' && deal.stage === 'Negotiation' && cand.stage === 'Interview' && wo.status === 'Executed' && wo.kpis && wo.kpis.length === 1));

      // RBAC guard & hash view allowance
      Solari.Store.setRolePreview('Agent');
      var agentBlocksClients = !Solari.UI.isViewAllowed('crm-pipeline') && !Solari.UI.isViewAllowed('client-workorders') && !Solari.UI.isViewAllowed('emp-directory') && Solari.UI.isViewAllowed('wfm-timeclock');
      Solari.Store.setRolePreview('Admin');
      var adminAllowsAll = Solari.UI.isViewAllowed('crm-pipeline') && Solari.UI.isViewAllowed('client-workorders') && Solari.UI.isViewAllowed('emp-directory') && !Solari.UI.isViewAllowed('nonexistent-view');
      check('RBAC route guard filters Agent from restricted modules while Admin allows authorized views', agentBlocksClients && adminAllowsAll);

      // Top-Bar Timeclock aux states (Work / Coaching / Break)
      var shAux = Solari.Store.clockIn(emp.id, { projectId: 'ip-invoice', billable: true, loginStatus: 'Work' });
      var coachAux = Solari.Store.setShiftAuxState(emp.id, 'Coaching');
      var brkAux = Solari.Store.setShiftAuxState(emp.id, 'short-15');
      var brkMetrics = Solari.Time.getShiftMetrics(Solari.Store.getOpenShift(emp.id));
      Solari.Store.setShiftAuxState(emp.id, 'Work');
      var resumedOpen = Solari.Store.getOpenShift(emp.id);
      var resumedMetrics = Solari.Time.getShiftMetrics(resumedOpen);
      Solari.Store.clockOut(emp.id);
      check('Top-Bar login status & break states transition cleanly (Work -> Coaching -> Break -> Work)',
        Boolean(shAux && coachAux && coachAux.isCoaching && brkAux && brkMetrics.activeBreak && resumedOpen.loginStatus === 'Work' && !resumedMetrics.activeBreak));

      // Segmented Schedule Batch (Weekly + Flexible Target Hours)
      var batchCreated = Solari.Store.addScheduleBatch({
        employeeId: emp.id,
        dateKey: nyKey,
        mode: 'weekly',
        flexible: true,
        targetHours: 40,
        targetUnit: 'week',
        timezone: 'America/New_York',
        workflow: 'iPermit · Auditing'
      });
      var hasFlexSched = Solari.Store.getState().schedules.some(function (s) { return s.employeeId === emp.id && s.flexible && s.targetHours === 40; });
      check('Segmented Schedule Batch generates Weekly Flexible schedule entries', Array.isArray(batchCreated) && batchCreated.length === 5 && hasFlexSched, 'count=' + (batchCreated ? batchCreated.length : 0));

      // OOXML .xlsx binary generator check
      var xlsxBytes = Solari.XLSX.createWorkbookBytes('Timesheets', ['Employee ID', 'Name', 'Overtime'], [['EMP-2026-0001', emp.name, '0.00']]);
      check('XLSX binary generator emits valid PKZIP workbook header & payload',
        xlsxBytes instanceof Uint8Array && xlsxBytes[0] === 0x50 && xlsxBytes[1] === 0x4B && xlsxBytes[2] === 0x03 && xlsxBytes[3] === 0x04 && xlsxBytes.length > 500,
        'bytes=' + (xlsxBytes ? xlsxBytes.length : 0));

      // Auto Employee ID, Salary PHP Comp, Contractual PTO/SL Accrual, Overview Edit & Lifecycle Transitions
      var hiredEmp = Solari.Store.addEmployee({ firstName: 'Jane', lastName: 'QA', status: 'Hired', monthlyCompensation: 32000, billingCyclesWorked: 4, assignedClient: 'iPermit', assignedWorkflows: ['ipermit-auditing'], email: 'jane.qa@solaristaffing.net', selectAfterAdd: false });
      Solari.Store.updateEmployeeCompensation(hiredEmp.id, { monthlyCompensation: 45000, billingCyclesWorked: 20 });
      Solari.Store.updateEmployeeOverview(hiredEmp.id, { employeeId: 'EMP-CUSTOM-99', manager: 'Jordan Alvarez', assignedClient: 'iPermit', assignedWorkflows: ['ipermit-invoice'] });
      Solari.Store.updateEmployeeLifecycle(hiredEmp.id, { status: 'Suspended', suspensionStart: nyKey, suspensionReason: 'QA check' });
      var fetchedHired = Solari.Store.getState().employees.find(function (e) { return e.id === hiredEmp.id; });
      var hiredBal = Solari.Time.computePtoBalance(fetchedHired, []);
      var hasEmailNotif = Solari.Store.getState().notifications.some(function (n) { return n.employeeId === hiredEmp.id && n.channel === 'Email Notification'; });
      check('Auto ID, Salary PHP comp, PTO/SL accrual caps (56h PTO / 40h SL), Email notice & lifecycle persist cleanly',
        Boolean(fetchedHired && fetchedHired.employeeId === 'EMP-CUSTOM-99' && fetchedHired.payType === 'Salary' && fetchedHired.monthlyCompensation === 45000 && hiredBal.vacation.total === 56 && hiredBal.sick.total === 30 && fetchedHired.assignedWorkflows[0] === 'ipermit-invoice' && hasEmailNotif && fetchedHired.status === 'Suspended'),
        fetchedHired ? (fetchedHired.payType + ',' + hiredBal.vacation.total + 'h/' + hiredBal.sick.total + 'h') : 'missing');

      // Clerk Auth Key Validation, Frontend API Decoding & User Sync
      var validSamplePk = 'pk_test_' + btoa('clerk.example.com$').replace(/=+$/, '');
      var decodedHost = Solari.Auth ? Solari.Auth.decodeClerkFrontendApi(validSamplePk) : '';
      var syncedUser = Solari.Store.syncAuthenticatedUser({
        clerkUserId: 'user_qa_123',
        email: 'clerk.qa@fairtradeoutsourcing.com',
        firstName: 'Clerk',
        lastName: 'Tester',
        name: 'Clerk Tester',
        role: 'HR'
      });
      check('Clerk auth helper validates keys, decodes FAPI host & syncs authenticated user',
        Boolean(Solari.Auth && Solari.Auth.isValidPublishableKey(validSamplePk) && !Solari.Auth.isValidPublishableKey('bad_key') && decodedHost === 'clerk.example.com' && syncedUser && syncedUser.clerkUserId === 'user_qa_123' && syncedUser.roles.indexOf('HR') !== -1),
        decodedHost || 'missing');

      // Post-login blocking context modal gate
      var savedReqAuth = global.SOLARI_REQUIRE_AUTH;
      global.SOLARI_REQUIRE_AUTH = true;
      var syncOpenSh = Solari.Store.getOpenShift(syncedUser.id);
      if (syncOpenSh) Solari.Store.clockOut(syncedUser.id);
      var gateTriggered = Solari.App ? Solari.App.ensureContextGateOnLogin() : false;
      var modalBlocked = Solari.UI.isModalBlocking();
      Solari.UI.closeModal();
      Solari.Store.clockIn(syncedUser.id, { projectId: 'ip-auditing', billable: true });
      var gateAfterClockIn = Solari.App ? Solari.App.ensureContextGateOnLogin() : true;
      Solari.Store.clockOut(syncedUser.id);
      global.SOLARI_REQUIRE_AUTH = savedReqAuth;
      check('Post-login context gate forces Select Active Context modal when clocked out and unlocks once active',
        Boolean(gateTriggered && modalBlocked && !gateAfterClockIn));

      // Strict Production RBAC Enforcement (non-Admin cannot escalate & [hidden] hides nav items)
      global.SOLARI_REQUIRE_AUTH = true;
      var agentUser = Solari.Store.syncAuthenticatedUser({
        clerkUserId: 'user_qa_agent',
        email: 'qa.agent@solaristaffing.net',
        firstName: 'Agent',
        lastName: 'User',
        name: 'Agent User',
        role: 'Agent'
      });
      var canEscalate = Solari.Store.setRolePreview('Admin');
      var effectiveWhileAgent = Solari.Store.getEffectiveRoles();
      Solari.UI.renderAll();
      var empDirNav = document.querySelector('.nav-item[data-view="emp-directory"]');
      var roleToggleEl = document.getElementById('role-toggle-box');
      var roleReadonlyEl = document.getElementById('role-readonly-box');
      var rtHiddenWhileAgent = Boolean(roleToggleEl && roleToggleEl.hidden);
      var rrHiddenWhileAgent = Boolean(roleReadonlyEl && roleReadonlyEl.hidden);
      var empDirHiddenDisplay = empDirNav ? global.getComputedStyle(empDirNav).display : '';
      // Now verify Admin role promotion from Clerk metadata
      var promotedAdmin = Solari.Store.syncAuthenticatedUser({
        clerkUserId: 'user_qa_agent',
        email: 'qa.agent@solaristaffing.net',
        name: 'Agent User',
        role: 'Admin'
      });
      var canSwitchAsAdmin = Solari.Store.canSwitchAccess();
      global.SOLARI_REQUIRE_AUTH = savedReqAuth;
      check('Production locks access switching for non-Admins & hides restricted sidebar links via CSS',
        Boolean(!canEscalate && effectiveWhileAgent[0] === 'Agent' && empDirHiddenDisplay === 'none' && rtHiddenWhileAgent && !rrHiddenWhileAgent && promotedAdmin && canSwitchAsAdmin),
        'canEsc=' + canEscalate + ',eff=' + effectiveWhileAgent[0] + ',disp=' + empDirHiddenDisplay + ',rtH=' + rtHiddenWhileAgent + ',rrH=' + rrHiddenWhileAgent + ',adm=' + canSwitchAsAdmin);
      Solari.Store.setRolePreview(null);

      // Verify remote cloud sync hydration merges peer Clerk users into active directory cleanly
      var preRemoteState = JSON.parse(JSON.stringify(Solari.Store.getState()));
      preRemoteState.employees.push({
        id: 'emp-jaypee-qa',
        employeeId: 'EMP-2026-0009',
        clerkUserId: 'user_3Mvx7LCyUQQqTlBCN8TgJELXukr',
        firstName: 'Jaypee',
        lastName: 'Zapanta',
        name: 'Jaypee Zapanta',
        initials: 'JZ',
        role: 'Support Agent',
        roles: ['Agent'],
        status: 'Active',
        email: 'zapanta.jaypee@gmail.com',
        manager: 'JP Zapanta',
        assignedClient: 'Solari',
        assignedWorkflows: ['solari-ops']
      });
      var beforeActiveId = Solari.Store.getState().activeEmployeeId;
      Solari.Store.applyRemoteState(preRemoteState, { forceRender: true });
      var afterRemoteState = Solari.Store.getState();
      var jaypeeFound = afterRemoteState.employees.some(function (e) {
        return e.email === 'zapanta.jaypee@gmail.com' && e.status === 'Active';
      });
      check('Cloud remote state hydration merges peer Clerk users while preserving active user',
        Boolean(jaypeeFound && afterRemoteState.activeEmployeeId === beforeActiveId),
        'found=' + jaypeeFound + ',activePreserved=' + (afterRemoteState.activeEmployeeId === beforeActiveId));

      // Verify auth provider switcher selects Cloudflare in QA and Clerk in Production
      var savedAuthProvider = global.SOLARI_AUTH_PROVIDER;
      global.SOLARI_AUTH_PROVIDER = 'cloudflare';
      var isCfProvider = Solari.Auth && typeof Solari.Auth.getAuthProvider === 'function' && Solari.Auth.getAuthProvider() === 'cloudflare';
      global.SOLARI_AUTH_PROVIDER = 'clerk';
      var isClerkProvider = Solari.Auth && Solari.Auth.getAuthProvider() === 'clerk';
      global.SOLARI_AUTH_PROVIDER = savedAuthProvider;
      check('Auth provider toggles cleanly between Cloudflare Access (QA) and Clerk (Prod)',
        Boolean(isCfProvider && isClerkProvider),
        'cf=' + isCfProvider + ',clerk=' + isClerkProvider);

      // Verify WVA removal, assigned-only workflow filtering, no per-workflow rates, and Client Profiles analytics
      var hasWvaClient = Solari.Store.getClients().some(function (c) {
        return c.name.indexOf('Wisconsin Vision') !== -1;
      });
      var hasWvaProj = Solari.Store.getAllProjects().some(function (p) {
        return String(p.id || '').indexOf('wva-') === 0 || p.client.indexOf('Wisconsin Vision') !== -1;
      });
      var scopedEmp = Solari.Store.addEmployee({
        firstName: 'Scoped',
        lastName: 'Agent',
        status: 'Active',
        assignedClient: 'iPermit',
        assignedWorkflows: ['ipermit-auditing'],
        email: 'scoped.qa@solaristaffing.net',
        selectAfterAdd: true
      });
      var assignedList = Solari.Store.getAssignedWorkflowsForEmployee(scopedEmp);
      Solari.Views.WFM && Solari.UI.setView('wfm-timeclock');
      var tcHtml = document.getElementById('main-content').innerHTML;
      var tcHasRate = tcHtml.indexOf('/hr)') !== -1 || tcHtml.indexOf('/h<') !== -1;

      Solari.Store.addClient({
        name: 'Northstar QA Client',
        subtitle: 'QA Clinical Support',
        defaultRate: 22,
        billingContact: 'ap@northstar.test',
        accountOwner: 'JP Zapanta'
      });
      var qaIpermitWo = Solari.Store.addWorkorder({
        clientName: 'iPermit',
        dependability: 'Core Dedicated',
        status: 'Executed',
        staffRows: [
          { num: 1, workflow: 'Permit Application', ftes: 3, location: 'Philippines', minHoursWk: 120, hourlyRate: 105.00, monthlyBudget: 54495.00, billingPeriod: 'monthly', startDate: '12/1/2026' },
          { num: 2, workflow: 'Auditing', ftes: 2, location: 'Philippines', minHoursWk: 80, hourlyRate: 95.00, monthlyBudget: 32870.00, billingPeriod: 'monthly', startDate: '12/1/2026' }
        ]
      });
      Solari.Store.setRolePreview('Admin');
      Solari.UI.setView('client-profiles');
      var cpHtmlBeforeRate = document.getElementById('main-content').innerHTML;
      Solari.Store.updateWorkflow('ipermit-auditing', { name: 'Auditing QA', defaultBillable: true, rate: 120 });
      var rateCheckShift = Solari.Time.getShiftMetrics({
        clockInMs: t0,
        clockOutMs: t0 + 2 * 3600000,
        breaks: [],
        segments: [{ id: 's-wf', projectId: 'ipermit-auditing', billable: true, rate: 95, startMs: t0, endMs: t0 + 2 * 3600000 }]
      });
      Solari.UI.setView('client-profiles');
      var cpHtml = document.getElementById('main-content').innerHTML;
      Solari.UI.setView('client-billables');
      var billHtml = document.getElementById('main-content').innerHTML;
      var cpView = 'client-profiles';
      var cpOk = cpHtml.indexOf('Northstar QA Client') !== -1 &&
        cpHtml.indexOf('Auditing QA') !== -1 &&
        cpHtml !== cpHtmlBeforeRate &&
        cpHtml.indexOf('$96,015.00') !== -1 &&
        cpHtml.indexOf('data-action="open-edit-client-wf-modal"') !== -1 &&
        cpHtml.indexOf('Workorder FTEs') !== -1 &&
        cpHtml.indexOf('Monthly Billable Est.') !== -1 &&
        cpHtml.indexOf('MTD Actual Pacing') !== -1 &&
        Math.round(rateCheckShift.revenue) === 240 &&
        billHtml.indexOf('Timesheet →') !== -1;
      if (qaIpermitWo) Solari.Store.deleteWorkorder(qaIpermitWo.id);
      Solari.Store.setRolePreview(null);

      check('WVA removed, Clock-In/Timeclock hide per-workflow rates & scope to assigned workflows, and Client Profiles compute FTE/estimates',
        Boolean(!hasWvaClient && !hasWvaProj && assignedList.length === 1 && assignedList[0].id === 'ipermit-auditing' && !tcHasRate && cpOk),
        'noWva=' + (!hasWvaClient && !hasWvaProj) + ',scopedLen=' + assignedList.length + ',tcRate=' + tcHasRate + ',cpView=' + cpView + ',cpOk=' + cpOk);

      Solari.Store.setRolePreview('Admin');
      Solari.Views.Employees.openProfile(scopedEmp.id);
      Solari.UI.setView('emp-directory');
      var dirHtml = document.getElementById('main-content').innerHTML;
      var provPromise = Solari.Store.provisionClerkUser ? Solari.Store.provisionClerkUser(scopedEmp) : null;
      var hasProvisionBtn = dirHtml.indexOf('data-action="provision-clerk-user"') !== -1;
      Solari.Views.Employees.closeProfile();
      Solari.Store.setRolePreview(null);
      check('Clerk auto-provisioning API & Overview button render for unlinked employees',
        Boolean(typeof Solari.Store.provisionClerkUser === 'function' && provPromise && typeof provPromise.then === 'function' && hasProvisionBtn),
        'api=' + (typeof Solari.Store.provisionClerkUser === 'function') + ',btn=' + hasProvisionBtn);

      // Verify Solari Management workflows, Running Payroll cutoff (5th & 20th), Schedule status colors + Swaps, Timesheets gating, Recruitment CRUD/Contracts, Workorder clean/delete, Workspace & Chat
      var mgmtList = Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : [];
      var mgmtProj = Solari.Store.getProjectById('solari-mgmt-ops');
      var cleanSeedWos = Solari.Data.createSeedState({ withDemo: true }).workorders;
      var cutoff = Solari.Time.getCutoffPeriod(Solari.Time.now(), 'Asia/Manila');
      var payrollCalc = Solari.Time.computeCutoffPayroll([emp], Solari.Store.getState().shifts, [], Solari.Time.now(), 'Asia/Manila');
      var autoWoNum = Solari.Store.generateNextWoNumber('Core Dedicated', 'Executed');

      // Home scoping & Timesheets gating (Supervisor vs Manager/Director/Executive)
      Solari.Store.setRolePreview('Supervisor');
      var supExempt = Solari.Store.isHomeTeamExempt();
      var supCanApprove = Solari.Store.isSupervisorOrUp();
      Solari.UI.setView('wfm-timesheets');
      var supTsHtml = document.getElementById('main-content').innerHTML;
      Solari.Store.setRolePreview('Director');
      var dirExempt = Solari.Store.isHomeTeamExempt();
      var dirCanEditEmp = Solari.Store.isManagerOrUp();
      Solari.UI.setView('wfm-timesheets');
      var dirTsHtml = document.getElementById('main-content').innerHTML;
      Solari.Store.setRolePreview(null);

      // Schedule color rules & swaps
      var pastKey = Solari.Time.shiftDateKey(nyKey, -2);
      var futureKey2 = Solari.Time.shiftDateKey(nyKey, 3);
      var onTimeSt = Solari.Time.computeScheduleCellStatus(emp, { dateKey: nyKey, start: '09:00', end: '18:00' }, nyKey, [{ employeeId: emp.id, clockInMs: Solari.Time.zonedDateTimeToMs(nyKey, '09:05', 'America/New_York') }], [], nyKey, Solari.Time.now(), 'America/New_York');
      var lateSt = Solari.Time.computeScheduleCellStatus(emp, { dateKey: nyKey, start: '09:00', end: '18:00' }, nyKey, [{ employeeId: emp.id, clockInMs: Solari.Time.zonedDateTimeToMs(nyKey, '09:15', 'America/New_York') }], [], nyKey, Solari.Time.now(), 'America/New_York');
      var redSt = Solari.Time.computeScheduleCellStatus(emp, { dateKey: pastKey, start: '09:00', end: '18:00' }, pastKey, [], [], nyKey, Solari.Time.now(), 'America/New_York');
      var graySt = Solari.Time.computeScheduleCellStatus(emp, null, pastKey, [], [], nyKey, Solari.Time.now(), 'America/New_York');
      var whiteSt = Solari.Time.computeScheduleCellStatus(emp, { dateKey: futureKey2, start: '09:00', end: '18:00' }, futureKey2, [], [], nyKey, Solari.Time.now(), 'America/New_York');
      var swReq = Solari.Store.requestScheduleSwap({ employeeId: emp.id, dateKey: futureKey2, type: 'Coverage', reason: 'QA swap check' });
      Solari.Store.updateScheduleSwapStatus(swReq.id, 'Approved');

      // Recruitment skillset/stipend/edit/delete/contract + Workspace + Chat + Delete Record
      var qaReq = Solari.Store.addRequisition({ title: 'QA Voice Spec', skillset: 'Voice', salaryOffered: 40000, includeInternetStipend: true, internetStipendAmount: 1500 });
      Solari.Store.updateRequisition(qaReq.id, { skillset: 'Non-Voice' });
      var qaCand = Solari.Store.addCandidate({ name: 'Contract Cand', email: 'cc@test.local', reqId: qaReq.id, resumeName: 'cv.pdf' });
      var ctr = Solari.Store.saveCandidateContract(qaCand.id, { salaryOffered: 40000, signedByCandidate: 'Contract Cand', ceoSignedBy: 'Daryl Llorca' });
      Solari.Store.deleteCandidate(qaCand.id);
      Solari.Store.deleteRequisition(qaReq.id);

      var wsLog = Solari.Store.addWorkspaceLog({ workflowId: 'ipermit-final-inspection', caseNumber: 'FI-101', status: 'Completed' });
      Solari.UI.setView('agent-workspace');
      var wsHtml = document.getElementById('main-content').innerHTML;
      var chatMsg = Solari.Store.sendChatMessage({ channel: 'general', text: 'QA Ping' });
      Solari.UI.setView('emp-chat');
      var chatHtml = document.getElementById('main-content').innerHTML;

      Solari.Store.setRolePreview('Manager');
      var delScoped = Solari.Store.deleteUser(scopedEmp.id, { fromLifecycle: true });
      Solari.Store.setRolePreview(null);

      var allNewOk = mgmtList.length >= 5 && mgmtProj && mgmtProj.client === 'Solari Management' &&
        cleanSeedWos.length === 0 && (cutoff.paydayKey.endsWith('-05') || cutoff.paydayKey.endsWith('-20')) &&
        typeof payrollCalc.totalEarnedPhp === 'number' && autoWoNum.indexOf('WO-COR-EXE-') === 0 &&
        !supExempt && supCanApprove && supTsHtml.indexOf('Est. Billable Revenue') === -1 &&
        dirExempt && dirCanEditEmp && dirTsHtml.indexOf('Est. Billable Revenue') !== -1 &&
        onTimeSt.color === 'green' && lateSt.color === 'orange' && redSt.color === 'red' && graySt.color === 'gray' && whiteSt.color === 'white' &&
        swReq.status === 'Approved' && ctr && ctr.status === 'Signed' &&
        wsLog && wsHtml.indexOf('Final Inspection') !== -1 && wsHtml.indexOf('Permit Application') !== -1 &&
        chatMsg && chatHtml.indexOf('QA Ping') !== -1 && delScoped && delScoped.ok;

      check('Management workflows, 5th/20th Payroll cutoff, Calendar color codes & swaps, Timesheet RBAC, Recruitment contracts, Workspace & Chat pass',
        Boolean(allNewOk),
        'mgmt=' + mgmtList.length + ',cleanWos=' + cleanSeedWos.length + ',wo=' + autoWoNum + ',colors=' + [onTimeSt.color, lateSt.color, redSt.color, graySt.color, whiteSt.color].join('/') + ',del=' + Boolean(delScoped && delScoped.ok));

      // Verify Production Upgrade: Admin Tasks workflow strictly non-billable, Leave accrual cap, Announcement Edit & Mentions,
      // Auto Clock-Out (>9h idle), Schedule Edit/Delete/General TZ/Drilldown, Timesheet Cadence filter/Delete tombstone/Manager Edit, & Approval Center
      Solari.Store.setRolePreview('Admin');
      var adminTaskProj = Solari.Store.getProjectById('solari-mgmt-admin');
      var mgmtClk = Solari.Store.clockIn(emp.id, { projectId: 'solari-mgmt-admin', billable: true });
      var mgmtBillableForcedOff = Boolean(mgmtClk && mgmtClk.segments[0] && mgmtClk.segments[0].billable === false && mgmtClk.segments[0].rate === 0);
      if (mgmtClk) Solari.Store.clockOut(emp.id);

      var excessPto = Solari.Store.requestPto({ employeeId: emp.id, type: 'vacation', startDate: Solari.Time.shiftDateKey(nyKey, 20), endDate: Solari.Time.shiftDateKey(nyKey, 20), hours: 999, enforceNotice: true, reason: 'Over cap' });
      var capBlocked = Boolean(excessPto && excessPto.ok === false);

      var annCreated = Solari.Store.addAnnouncement({ category: 'WFM Policy', pinned: true, title: 'Ping @Abigail', body: 'Hello @Abigail please review' });
      var annEdited = annCreated ? Solari.Store.updateAnnouncement(annCreated.id, { title: 'Updated @Abigail' }) : null;
      var annHasMention = Boolean(annEdited && annEdited.title === 'Updated @Abigail' && annEdited.mentions && annEdited.mentions.length >= 1);

      var genSched = Solari.Store.addScheduleShift({ employeeId: emp.id, dateKey: futureKey2, start: '09:00', end: '18:00', workflow: 'iPermit · Auditing' });
      var updGenSched = Solari.Store.updateScheduleShift(genSched.id, { start: '10:00', end: '19:00' });
      var generalTzDefault = genSched.timezone === 'General' && updGenSched.ok && updGenSched.schedule.start === '10:00';
      Solari.Store.deleteScheduleShift(genSched.id);
      var schedDeleted = (Solari.Store.getState().deletedScheduleIds || []).indexOf(genSched.id) !== -1;

      Solari.Store.setRolePreview('Agent');
      var agentEditBlocked = Solari.Store.updateShift(closed.id, { note: 'Hack' });
      Solari.Store.setRolePreview('Manager');
      var mgrEditOk = Solari.Store.updateShift(closed.id, { note: 'Mgr verified edit' });
      var modReq = Solari.Store.requestTimeclockModification({ shiftId: closed.id, employeeId: emp.id, dateKey: nyKey, requestedClockInMs: closed.clockInMs, requestedClockOutMs: closed.clockInMs + 8 * 3600000, requestedUnpaidBreakMinutes: 30, reason: 'QA mod check' });
      var modRes = Solari.Store.resolveTimeclockModification(modReq.id, 'Approved', 'Verified by mgr');
      var billSignRes = Solari.Store.signOffBillableShift(closed.id, 'Manager QA sign-off');
      var dispReq = Solari.Store.submitPayrollDispute({ employeeId: emp.id, dateKey: nyKey, category: 'Hours Discrepancy', claimedHours: 1, claimedAmountPhp: 500, reason: 'QA dispute' });
      var dispRes = Solari.Store.resolvePayrollDispute(dispReq.id, 'Approved', { approvedHours: 1, approvedAmountPhp: 500, note: 'Settled' });

      // Auto clock-out disabled check (>9h idle must stay open)
      var idleOpen = Solari.Store.clockIn(emp.id, { projectId: 'ipermit-auditing', billable: true });
      var autoClosedList = Solari.Store.enforceIdleClockOuts({ nowMs: idleOpen.clockInMs + (9 * 3600000) + (20 * 60000), idleWindowMs: 15 * 60000, checkAllEmployees: true });
      var autoOutDisabledOk = autoClosedList.length === 0 && Boolean(idleOpen && !idleOpen.autoClockOut && !idleOpen.clockOutMs);

      Solari.Store.deleteShift(idleOpen.id);
      var delShiftTomb = (Solari.Store.getState().deletedShiftIds || []).indexOf(idleOpen.id) !== -1;

      Solari.UI.setView('home');
      var homeHtmlNew = document.getElementById('main-content').innerHTML;
      Solari.UI.setView('approval-timesheets');
      var appTsHtml = document.getElementById('main-content').innerHTML;
      Solari.UI.setView('approval-disputes');
      var appDispHtml = document.getElementById('main-content').innerHTML;
      Solari.Store.setRolePreview(null);

      var prodUpgradesOk = Boolean(adminTaskProj && adminTaskProj.name === 'Administrative Tasks' &&
        mgmtBillableForcedOff && capBlocked && annHasMention && generalTzDefault && schedDeleted &&
        agentEditBlocked && !agentEditBlocked.ok && mgrEditOk && mgrEditOk.ok &&
        modRes && modRes.ok && billSignRes && billSignRes.ok && dispRes && dispRes.ok &&
        autoOutDisabledOk && delShiftTomb &&
        homeHtmlNew.indexOf('home-recent-activity-section') !== -1 &&
        (appTsHtml.indexOf('Approval Manager Status') !== -1 || appTsHtml.indexOf('Approval Manager Sign-Off') !== -1) &&
        appDispHtml.indexOf('Payroll Dispute Review') !== -1);
      check('Production upgrades (Admin Tasks non-billable, accrual cap, @mention edit, auto-out disabled, Schedule TZ/CRUD, Manager timeclock edit/tombstone & Approval Center) pass',
        prodUpgradesOk,
        'adm=' + Boolean(adminTaskProj) + ',cap=' + capBlocked + ',ann=' + annHasMention + ',tz=' + generalTzDefault + ',autoOutOff=' + autoOutDisabledOk + ',app=' + Boolean(modRes && modRes.ok && billSignRes && billSignRes.ok && dispRes && dispRes.ok));

      // Verify Latest Production Wave: Mon-Fri Weekly Grid, Cadence Filter & Drill-Down in Approval Center,
      // Manager Overview/Identity Edit, Solari Staffing Workflow Assignment, Auto Billing Cycles, HR Roles/Permissions, & ATS Offer/Exam/Hired Linking
      Solari.Store.setRolePreview('Admin');
      Solari.UI.setView('wfm-schedules');
      var schedPageHtml = document.getElementById('main-content').innerHTML;
      var hasMonFriGrid = schedPageHtml.indexOf('Weekly Calendar Grid (Mon – Fri)') !== -1 && schedPageHtml.indexOf('Mon · ') !== -1 && schedPageHtml.indexOf('Fri · ') !== -1 && schedPageHtml.indexOf('Sat · ') === -1;

      Solari.UI.setView('approval-timesheets');
      var appBillHtml = document.getElementById('main-content').innerHTML;
      var hasCadenceAndDrill = (appBillHtml.indexOf('app-billable-client') !== -1 || appBillHtml.indexOf('app-billable-workflow') !== -1) && appBillHtml.indexOf('data-action="wfm-sched-drill"') !== -1;

      var solariStaffBoxes = Solari.Views.Employees.buildWorkflowCheckboxesHtml('ob-workflows', 'Solari Staffing', ['solari-mgmt-admin']);
      var hasSolariStaffingWf = solariStaffBoxes.indexOf('solari-mgmt-admin') !== -1;

      Solari.Store.setRolePreview('Manager');
      var updIdRes = Solari.Store.updateEmployeeOverview(emp.id, {
        firstName: 'UpdatedFirst',
        lastName: 'UpdatedLast',
        email: 'updated.emp@solaristaffing.net',
        assignedClient: 'Solari Staffing',
        assignedWorkflows: ['solari-mgmt-admin']
      });
      var mgrEditedIdentity = Boolean(updIdRes && updIdRes.firstName === 'UpdatedFirst' && updIdRes.assignedWorkflows[0] === 'solari-mgmt-admin');

      var autoCyclesJan = Solari.Time.computeCompletedBillingCycles('2026-01-01', Solari.Time.zonedDateTimeToMs('2026-03-02', '10:00', 'Asia/Manila'), 'Asia/Manila');

      Solari.Store.setRolePreview('HR');
      var hrCanEditRoles = Boolean(Solari.Store.canEditRolesAndPermissions && Solari.Store.canEditRolesAndPermissions());
      var hrPermToggle = Solari.Store.toggleRolePermission('Supervisor', 'post_announcements');
      var hrPermOk = Boolean(hrCanEditRoles && hrPermToggle && hrPermToggle.ok);

      // Recruitment Offer contract gate, optional Interview exam, & Hired auto-link draft (without requiring exam or CEO signature)
      var atsCand = Solari.Store.addCandidate({ name: 'Wave Cand', email: 'wave@test.local', reqId: 'req-1', resumeName: 'wave_cv.pdf' });
      var offerBlocked = Solari.Store.moveCandidateStage(atsCand.id, 'Offer');
      var intMoved = Solari.Store.moveCandidateStage(atsCand.id, 'Interview');
      var hireBlockedWithoutCtr = Solari.Store.moveCandidateStage(atsCand.id, 'Hired');
      Solari.Store.saveCandidateContract(atsCand.id, { salaryOffered: 38000, signedByCandidate: 'Wave Cand', targetStage: 'Offer' });
      var hireAllowedWithoutExamOrCeo = Solari.Store.moveCandidateStage(atsCand.id, 'Hired');
      Solari.Store.moveCandidateStage(atsCand.id, 'Offer', { force: true });
      Solari.Store.attachCandidateExam(atsCand.id, { name: 'fi_exam.pdf', score: '96%' });
      Solari.Store.reviewCandidateExam(atsCand.id, 'Approved', '96%');
      var hrBlockedCeoSign = Solari.Store.signContractByCeo(atsCand.id, { ceoSignedBy: 'Not CEO' });
      Solari.Store.setRolePreview('CEO');
      var ceoSignWave = Solari.Store.signContractByCeo(atsCand.id, { ceoSignedBy: 'Daryl Llorca', ceoTitle: 'Chief Executive Officer' });
      var hiredOk = Solari.Store.moveCandidateStage(atsCand.id, 'Hired');
      var hiredDraft = Solari.Store.getHiredCandidateOnboardDraft(atsCand.id);
      Solari.Store.deleteCandidate(atsCand.id);
      Solari.Store.setRolePreview(null);

      var wave2Ok = Boolean(
        hasMonFriGrid && hasCadenceAndDrill && hasSolariStaffingWf && mgrEditedIdentity &&
        autoCyclesJan === 4 && hrPermOk &&
        offerBlocked && offerBlocked.reason === 'contract_required' &&
        intMoved && intMoved.ok &&
        hireBlockedWithoutCtr && hireBlockedWithoutCtr.reason === 'requirements_incomplete' &&
        hireAllowedWithoutExamOrCeo && hireAllowedWithoutExamOrCeo.ok &&
        hrBlockedCeoSign && hrBlockedCeoSign.ok === false &&
        ceoSignWave && ceoSignWave.ok &&
        hiredOk && hiredOk.ok &&
        hiredDraft && hiredDraft.firstName === 'Wave' && hiredDraft.requirementAttachments.length >= 2
      );
      check('Mon-Fri grid, Approval Cadence/Drilldown, Manager Overview/Solari Staffing WFs, Auto Cycles, HR Role Permissions & ATS Offer/Exam/Hired flow pass',
        wave2Ok,
        'monFri=' + hasMonFriGrid + ',cad=' + hasCadenceAndDrill + ',staff=' + hasSolariStaffingWf + ',id=' + mgrEditedIdentity + ',cyc=' + autoCyclesJan + ',hr=' + hrPermOk + ',ats=' + Boolean(offerBlocked && !offerBlocked.ok && hiredOk && hiredOk.ok));

      // Wave 3 checks: SOLARI STAFFING ERP branding, topbar impersonation persistence, Supervisor Live Status change,
      // US Holidays + Schedule Drag/Drop + Copy/Paste, Contract Scope, Client Profile FTEs/WO links, & 40h Cap + Executive Invoice Sign-Off
      var brandOk = String(document.title || '').indexOf('SOLARI STAFFING ERP') !== -1 &&
        Boolean(document.getElementById('topbar-role-preview') && document.getElementById('btn-stop-impersonate'));

      global.SOLARI_REQUIRE_AUTH = true;
      var ceoAuth = Solari.Store.syncAuthenticatedUser({
        clerkUserId: 'user_qa_ceo',
        email: 'ceo.qa@solaristaffing.net',
        name: 'CEO Impersonator',
        role: 'Admin'
      });
      Solari.Store.setActiveEmployee(emp.id);
      var canStillSwitchWhileImpersonating = Solari.Store.canSwitchAccess() && Solari.Store.isImpersonating();
      Solari.Store.stopImpersonating();
      var restoredCeo = Solari.Store.getActiveEmployee().id === ceoAuth.id && !Solari.Store.isImpersonating();
      global.SOLARI_REQUIRE_AUTH = savedReqAuth;

      Solari.Store.setRolePreview('Supervisor');
      var liveToWork = Solari.Store.setEmployeeLiveStatus(emp.id, 'Training');
      var liveToBrk = Solari.Store.setEmployeeLiveStatus(emp.id, 'short-15');
      var liveToOut = Solari.Store.setEmployeeLiveStatus(emp.id, 'ClockOut');
      var supLiveOk = Boolean(liveToWork.ok && liveToBrk.ok && liveToOut.ok && !Solari.Store.getOpenShift(emp.id));

      var usHol2026 = Solari.Time.getUsHolidaysMap(2026);
      var holidaysOk = Boolean(usHol2026['2026-11-26'] && usHol2026['2026-12-25'] && usHol2026['2026-07-03']);
      var pastedSch = Solari.Store.copyPasteScheduleEntry(sched.id, Solari.Time.shiftDateKey(nyKey, 2), emp.id);
      var movedSch = pastedSch.ok ? Solari.Store.rescheduleShiftEntry(pastedSch.schedule.id, Solari.Time.shiftDateKey(nyKey, 3), emp.id) : { ok: false };
      var schedInteractivityOk = Boolean(pastedSch.ok && movedSch.ok && movedSch.schedule.dateKey === Solari.Time.shiftDateKey(nyKey, 3));

      Solari.Store.setRolePreview('Admin');
      var newCli = Solari.Store.addClient({ name: 'Wave3 Client', workflowName: 'Custom QA Flow', contractedFtes: 4, defaultRate: 25 });
      var cliWfs = Solari.Store.getWorkflowsForClient('Wave3 Client');
      Solari.UI.setView('client-profiles');
      var cpHtml = document.getElementById('main-content').innerHTML;
      var clientProfileWave3Ok = Boolean(newCli && cliWfs.length === 1 && cliWfs[0].contractedFtes === 4 && cpHtml.indexOf('Contracted FTEs:') !== -1 && cpHtml.indexOf('+ Additional Workflow') !== -1);

      var invMonth = nyKey.slice(0, 7);
      var w3MonDay = 1;
      for (var w3d = 1; w3d <= 7; w3d++) {
        if (new Date(invMonth + '-' + String(w3d).padStart(2, '0') + 'T12:00:00Z').getUTCDay() === 1) {
          w3MonDay = w3d;
          break;
        }
      }
      var longSh = null;
      [8, 8, 8, 8, 8, 5].forEach(function (w3Hrs, w3Idx) {
        var w3Key = invMonth + '-' + String(w3MonDay + w3Idx).padStart(2, '0');
        var w3T0 = Solari.Time.zonedDateTimeToMs(w3Key, '08:00', 'America/New_York');
        var shItem = Solari.Store.addManualShift(emp.id, {
          clockInMs: w3T0,
          clockOutMs: w3T0 + w3Hrs * 3600000,
          unpaidBreakMinutes: 0,
          projectId: 'ipermit-final-inspection',
          billable: true
        });
        if (!longSh) longSh = shItem;
      });
      var invBeforeExcess = Solari.Views.Clients.computeMonthlyInvoiceData(Solari.Store.getState(), invMonth, 'iPermit');
      Solari.Store.setRolePreview('Manager');
      var exAppRes = Solari.Store.approveMonthlyExcessHours(invMonth, emp.id, 45);
      var ovRes = Solari.Store.overrideShiftWorkflowHours(longSh.id, 'Final Inspection', 42, 'Adjusted per QA review');
      var revWfRes = Solari.Store.completeInvoiceWorkflowReview(invMonth, 'iPermit', 'Final Inspection', { totalHours: 42, allWorkflowsApproved: true });
      Solari.UI.setView('client-billables');
      var billHtml = document.getElementById('main-content').innerHTML;
      var invoiceWorkflowOk = Boolean(
        longSh && invBeforeExcess.pendingExcessCount >= 1 && invBeforeExcess.coverageStart && invBeforeExcess.coverageEnd &&
        exAppRes.ok && ovRes.ok && revWfRes.ok && revWfRes.record.workflowReviews['Final Inspection'].status === 'Approved' &&
        billHtml.indexOf('bill-review-wf-hours') !== -1 &&
        billHtml.indexOf('generate-billables-invoice') !== -1 &&
        billHtml.indexOf('bill-request-signoff') === -1 &&
        billHtml.indexOf('bill-admin-signoff') === -1
      );
      Solari.Store.setRolePreview(null);

      var wave3Ok = Boolean(brandOk && canStillSwitchWhileImpersonating && restoredCeo && supLiveOk && holidaysOk && schedInteractivityOk && clientProfileWave3Ok && invoiceWorkflowOk);
      check('ERP branding, Topbar impersonation, Supervisor live status, US Holidays + DnD/Copy-Paste, Client FTEs/WO links & 40h Cap + Per-Workflow Invoice Review pass',
        wave3Ok,
        'brand=' + brandOk + ',imp=' + (canStillSwitchWhileImpersonating && restoredCeo) + ',live=' + supLiveOk + ',hol=' + holidaysOk + ',dnd=' + schedInteractivityOk + ',cli=' + clientProfileWave3Ok + ',inv=' + invoiceWorkflowOk);

      // Wave 4 checks: Slack Web API Importer (channels, threads, reactions, pins, idempotent dedupe) & Team Chat UI
      var slackModReady = Boolean(Solari.SlackImporter && typeof Solari.SlackImporter.buildDemoSlackData === 'function');
      var customCh = Solari.Store.createChatChannel({ name: 'qa-smoke-room', topic: 'Automated QA channel' });
      var demoSlack = slackModReady ? Solari.SlackImporter.buildDemoSlackData() : null;
      var impRun1 = demoSlack ? Solari.Store.importSlackData({
        workspaceName: demoSlack.workspace.name,
        workspaceId: demoSlack.workspace.id,
        users: demoSlack.users,
        channels: demoSlack.channels,
        messages: demoSlack.messages
      }) : { ok: false };
      var impRun2 = demoSlack ? Solari.Store.importSlackData({
        workspaceName: demoSlack.workspace.name,
        workspaceId: demoSlack.workspace.id,
        users: demoSlack.users,
        channels: demoSlack.channels,
        messages: demoSlack.messages
      }) : { ok: false };
      var importedMsgs = (Solari.Store.getState().chatMessages || []).filter(function (m) { return m && m.channel === 'ipermit-ops'; });
      var topImported = importedMsgs.find(function (m) { return !m.parentId; });
      var thRep = topImported ? Solari.Store.sendChatMessage({ channel: 'ipermit-ops', parentId: topImported.id, text: 'QA thread reply' }) : null;
      var reactToggled = topImported ? Solari.Store.toggleChatReaction(topImported.id, '🎉') : null;
      var pinToggled = topImported ? Solari.Store.toggleChatPin(topImported.id) : null;
      Solari.Views.Employees.selectChatChannel('ipermit-ops');
      Solari.UI.setView('emp-chat');
      var slackChatHtml = document.getElementById('main-content').innerHTML;
      var slackImporterOk = Boolean(
        slackModReady && customCh && customCh.slug === 'qa-smoke-room' &&
        impRun1.ok && impRun1.messagesImported >= 7 && impRun1.channelsAdded >= 3 && impRun1.threadsLinked >= 3 &&
        impRun2.ok && impRun2.messagesImported === 0 && impRun2.messagesSkipped >= 7 &&
        thRep && thRep.parentId === topImported.id &&
        reactToggled && pinToggled &&
        slackChatHtml.indexOf('data-action="slack-open-modal"') !== -1 &&
        slackChatHtml.indexOf('ipermit-ops') !== -1 &&
        slackChatHtml.indexOf('Slack') !== -1
      );
      check('Slack API Importer (channel creation, thread linking, reactions, pins, idempotent dedupe) & Team Chat UI pass',
        slackImporterOk,
        'run1=' + (impRun1.messagesImported || 0) + ',dedupeSkip=' + (impRun2.messagesSkipped || 0) + ',threads=' + (impRun1.threadsLinked || 0) + ',ch=' + (impRun1.channelsAdded || 0));

      // Wave 5 checks: Chat Pop-Out Window, Left-Panel Notifications, Top Mention Banner & Desktop Notification Hooks
      var testMentionMsg = Solari.Store.triggerTestMentionAlert('general');
      Solari.UI.setView('home');
      var navChatPill = document.getElementById('nav-chat-unread');
      var topMentionBanner = document.getElementById('chat-mention-top-banner');
      var leftBadgeVisible = Boolean(navChatPill && !navChatPill.hidden && String(navChatPill.textContent || '').indexOf('@') === 0);
      var topBannerVisible = Boolean(topMentionBanner && topMentionBanner.innerHTML.indexOf('MENTION ALERT') !== -1);
      Solari.UI.setView('emp-chat');
      var chatPopHtml = document.getElementById('main-content').innerHTML;
      var hasPopoutAndLeftNotifs = Boolean(
        chatPopHtml.indexOf('data-action="chat-popout-window"') !== -1 &&
        chatPopHtml.indexOf('data-action="chat-float-pip"') !== -1 &&
        chatPopHtml.indexOf('chat-left-notifs-panel') !== -1 &&
        chatPopHtml.indexOf('data-action="chat-enable-desktop-alerts"') !== -1
      );
      Solari.Store.markChatChannelRead('general');
      Solari.UI.renderAll();
      var clearedAfterRead = Boolean(!document.getElementById('chat-mention-top-banner'));
      var popoutFnsReady = Boolean(
        typeof Solari.UI.openChatPopoutWindow === 'function' &&
        typeof Solari.UI.openChatFloatingWindow === 'function' &&
        typeof Solari.UI.requestDesktopNotificationPermission === 'function'
      );
      check('Chat Pop-Out/Floating window, Left-panel mention badge, Top @mention alert banner & Desktop Notification hooks pass',
        Boolean(testMentionMsg && leftBadgeVisible && topBannerVisible && hasPopoutAndLeftNotifs && clearedAfterRead && popoutFnsReady),
        'leftBadge=' + leftBadgeVisible + ',topBanner=' + topBannerVisible + ',ui=' + hasPopoutAndLeftNotifs + ',clear=' + clearedAfterRead);

      // Wave 7 checks: Slack -> ERP Employee Sync (idempotent) & Add/Remove Users in Channels
      var demoForSync = Solari.SlackImporter.buildDemoSlackData();
      var empBeforeSync = (Solari.Store.getState().employees || []).length;
      var syncRun1 = Solari.Store.syncEmployeesFromSlack(demoForSync.users, { workspaceName: 'QA Slack Sync' });
      var syncRun2 = Solari.Store.syncEmployeesFromSlack(demoForSync.users, { workspaceName: 'QA Slack Sync' });
      var claireSynced = (Solari.Store.getState().employees || []).find(function (e) { return e && e.email === 'claire.mendoza@solaristaffing.com'; });
      var rafaelSynced = (Solari.Store.getState().employees || []).find(function (e) { return e && e.email === 'rafael.santos@solaristaffing.com'; });
      var teamCh = Solari.Store.createChatChannel({ name: 'qa-collab-room', topic: 'Member add/remove check' });
      var addMemRes = (claireSynced && rafaelSynced)
        ? Solari.Store.addMembersToChannel('qa-collab-room', [claireSynced.id, rafaelSynced.id])
        : { ok: false };
      var memsAfterAdd = Solari.Store.getChannelMembers('qa-collab-room');
      var remMemRes = rafaelSynced ? Solari.Store.removeMemberFromChannel('qa-collab-room', rafaelSynced.id) : { ok: false };
      var memsAfterRem = Solari.Store.getChannelMembers('qa-collab-room');
      var modalMemHtml = Solari.Views.Employees.renderChannelMembersModalHtml('qa-collab-room', '');
      Solari.UI.setView('emp-directory');
      var dirWithSlackBtn = document.getElementById('main-content').innerHTML.indexOf('data-action="slack-open-emp-sync"') !== -1;
      var wave7Ok = Boolean(
        syncRun1.ok && syncRun1.createdCount >= 2 &&
        (Solari.Store.getState().employees || []).length >= empBeforeSync + 2 &&
        syncRun2.ok && syncRun2.createdCount === 0 &&
        claireSynced && claireSynced.slackUserId === 'U_SLK_03' &&
        teamCh && addMemRes.ok && addMemRes.addedCount === 2 &&
        memsAfterAdd.some(function (m) { return m.id === claireSynced.id; }) &&
        remMemRes.ok && !memsAfterRem.some(function (m) { return m.id === rafaelSynced.id; }) &&
        modalMemHtml.indexOf('form-add-channel-members') !== -1 &&
        dirWithSlackBtn
      );
      check('Slack -> ERP Employee Sync (idempotent) & Add/Remove Channel Members pass',
        wave7Ok,
        'created=' + (syncRun1.createdCount || 0) + ',reRunNew=' + (syncRun2.createdCount || 0) + ',added=' + (addMemRes.addedCount || 0) + ',dirBtn=' + dirWithSlackBtn);

      var allEmpsNow = Solari.Store.getState().employees || [];
      var activeNow = Solari.Store.getActiveEmployee();
      var mentionAfterEmail = claireSynced ? Solari.Store.extractChatMentions('Reach out to test@company.com and @Claire Mendoza please', allEmpsNow, activeNow.id) : [];
      var mentionByHandle = claireSynced ? Solari.Store.extractChatMentions('Ping @claire.mendoza on Slack handle', allEmpsNow, activeNow.id) : [];
      Solari.UI.setView('emp-chat');
      var chatPickerHtml = document.getElementById('main-content').innerHTML;
      var mentionPickerOk = Boolean(
        claireSynced &&
        mentionAfterEmail.indexOf(claireSynced.id) !== -1 &&
        mentionByHandle.indexOf(claireSynced.id) !== -1 &&
        chatPickerHtml.indexOf('id="chat-mention-menu"') !== -1 &&
        chatPickerHtml.indexOf('data-action="chat-insert-at"') !== -1
      );
      check('Team Chat @mention autocomplete UI & multi-occurrence/handle parsing pass',
        mentionPickerOk,
        'emailSafe=' + (claireSynced ? mentionAfterEmail.indexOf(claireSynced.id) !== -1 : false) + ',handle=' + (claireSynced ? mentionByHandle.indexOf(claireSynced.id) !== -1 : false));
      // Wave 6 checks: Requisition Hybrid skill + assigned workflow & Google Doc/Email Option A contract delivery tracking
      Solari.Store.setRolePreview('Admin');
      var hybridReq = Solari.Store.addRequisition({
        title: 'Hybrid QA Auditor',
        client: 'iPermit',
        assignedWorkflow: 'Auditing',
        skillset: 'Hybrid',
        salaryOffered: 36000,
        includeInternetStipend: true
      });
      Solari.Store.updateRequisition(hybridReq.id, { assignedWorkflow: 'Final Inspection', skillset: 'Hybrid' });
      var gCand = Solari.Store.addCandidate({ name: 'Google Doc Cand', email: 'gdoc@test.local', reqId: hybridReq.id });
      var gCtr = Solari.Store.saveCandidateContract(gCand.id, { salaryOffered: 36000, targetStage: 'Offer' });
      Solari.Store.updateCandidateContractDelivery(gCand.id, {
        googleDocUrl: 'https://docs.google.com/document/d/demo-doc-id/edit',
        googleDocId: 'demo-doc-id',
        emailStatus: 'Sent (google_workspace)',
        emailProvider: 'google_workspace',
        emailDispatchedAt: Date.now()
      });
      Solari.Store.setIntegrationConfig('googleContractWebhookUrl', 'https://script.google.com/macros/s/demo/exec');
      Solari.UI.setView('emp-recruitment');
      var recHtml = document.getElementById('main-content').innerHTML;
      var gCandModalHtml = Solari.Views.Employees.renderCandidateDetailsModalHtml(gCand.id, Solari.Store.getState());
      var gReqModalHtml = Solari.Views.Employees.renderRequisitionDetailsModalHtml(hybridReq.id, Solari.Store.getState());
      var wave6Ok = Boolean(
        hybridReq && hybridReq.skillset === 'Hybrid' && hybridReq.assignedWorkflow === 'Final Inspection' &&
        gCtr && gCtr.workflowName === 'Final Inspection' && gCtr.skillset === 'Hybrid' &&
        Solari.Store.getState().integrations.googleContractWebhookUrl === 'https://script.google.com/macros/s/demo/exec' &&
        recHtml.indexOf('ats-req-card-compact') !== -1 &&
        recHtml.indexOf('Final Inspection') !== -1 &&
        gReqModalHtml.indexOf('Client Workflow: <strong>Final Inspection</strong>') !== -1 &&
        recHtml.indexOf('Hybrid') !== -1 &&
        gCandModalHtml.indexOf('https://docs.google.com/document/d/demo-doc-id/edit') !== -1 &&
        recHtml.indexOf('open-contract-bridge-setup') !== -1
      );
      Solari.Store.deleteCandidate(gCand.id);
      Solari.Store.deleteRequisition(hybridReq.id);
      Solari.Store.setRolePreview(null);
      check('Requisition Hybrid skill + Assigned Workflow & Option A Google Doc/Email contract integration pass',
        wave6Ok,
        'skill=' + (hybridReq && hybridReq.skillset) + ',wf=' + (gCtr && gCtr.workflowName));

      // Wave 7 checks: Dual-Signature E-Sign Portal (Contractor + CEO Counter-Signature) + CC Routing
      Solari.Store.setRolePreview('Admin');
      var signCand = Solari.Store.addCandidate({ name: 'ESign Tester', email: 'esign@test.local', reqId: 'req-1' });
      Solari.Store.moveCandidateStage(signCand.id, 'Interview');
      Solari.Store.attachCandidateExam(signCand.id, { name: 'exam.pdf', score: '95%' });
      Solari.Store.reviewCandidateExam(signCand.id, 'Approved', '95%');
      var signCtr = Solari.Store.saveCandidateContract(signCand.id, { salaryOffered: 34000, targetStage: 'Offer' });
      var dummySig = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      var signRes = Solari.Store.signContractByToken(signCtr.signingToken, {
        signerRole: 'contractor',
        signedByCandidate: 'ESign Tester',
        signedSignatureData: dummySig
      });
      var midCandAfter = Solari.Store.getState().candidates.find(function (c) { return c.id === signCand.id; });
      var midStatus = signRes && signRes.contract && signRes.contract.status;
      var midStage = midCandAfter && midCandAfter.stage;
      var midCandSig = (signRes && signRes.contract && signRes.contract.signedSignatureData) || '';
      Solari.UI.setView('emp-recruitment');
      var recHtmlSign = document.getElementById('main-content').innerHTML;
      var signCandModalHtml = Solari.Views.Employees.renderCandidateDetailsModalHtml(signCand.id, Solari.Store.getState());
      var ceoRes = Solari.Store.signContractByToken(signCtr.ceoSigningToken, {
        signerRole: 'ceo',
        ceoSignedBy: 'Daryl Llorca',
        ceoTitle: 'Chief Executive Officer',
        ceoSignatureData: dummySig
      });
      var signedCandAfter = Solari.Store.getState().candidates.find(function (c) { return c.id === signCand.id; });
      var esignOk = Boolean(
        signCtr && signCtr.signingToken && signCtr.signingUrl.indexOf('sign=') !== -1 &&
        signCtr.ceoSigningToken && signCtr.ceoSigningUrl.indexOf('role=ceo') !== -1 &&
        signRes && signRes.ok && midStatus === 'Pending CEO Signature' &&
        midStage === 'Offer' &&
        midCandSig.indexOf('data:image/png') === 0 &&
        ceoRes && ceoRes.ok && ceoRes.contract.status === 'Signed' &&
        ceoRes.contract.ceoSignatureData.indexOf('data:image/png') === 0 &&
        signedCandAfter && signedCandAfter.stage === 'Hired' &&
        recHtmlSign.indexOf('open-cand-details-modal') !== -1 &&
        signCandModalHtml.indexOf('copy-signing-link') !== -1 &&
        signCandModalHtml.indexOf('open-ceo-sign-modal') !== -1 &&
        Solari.App && typeof Solari.App.renderPublicSigningPortal === 'function'
      );
      Solari.Store.deleteCandidate(signCand.id);
      Solari.Store.setRolePreview(null);
      check('Dual-Signature E-Sign Portal (Contractor + CEO), drawn signatures, Pending CEO gate & Hired progression pass',
        esignOk,
        'tok=' + Boolean(signCtr && signCtr.signingToken && signCtr.ceoSigningToken) + ',mid=' + midStatus + ',final=' + (ceoRes && ceoRes.contract && ceoRes.contract.status) + ',stage=' + (signedCandAfter && signedCandAfter.stage));
      // Wave 8 checks: Announcement Board category toggles (General Announcement, Memos, RecruitCaster, ERP Releases, Message from Executive)
      Solari.Store.setRolePreview('Admin');
      var expectedBoards = ['General Announcement', 'Memos', 'RecruitCaster', 'ERP Releases', 'Message from Executive'];
      var hasAllBoards = Boolean(
        Solari.Views.Home && Array.isArray(Solari.Views.Home.ANNOUNCEMENT_BOARDS) &&
        JSON.stringify(Solari.Views.Home.ANNOUNCEMENT_BOARDS) === JSON.stringify(expectedBoards)
      );
      var aRel = Solari.Store.addAnnouncement({ category: 'ERP Releases', pinned: true, title: 'QA Board Rel Item', body: 'Release note item' });
      var aMemo = Solari.Store.addAnnouncement({ category: 'Memos', pinned: false, title: 'QA Board Memo Item', body: 'Memo note item' });
      var aLegacy = Solari.Store.addAnnouncement({ category: 'WFM Policy', pinned: false, title: 'QA Legacy Policy Item', body: 'Maps to Memos' });
      var aGen = Solari.Store.addAnnouncement({ category: 'General Announcement', pinned: false, title: 'QA Board Gen Item', body: 'General note item' });
      var aCeo = Solari.Store.addAnnouncement({ category: 'Message from Executive', pinned: true, title: 'QA Board Exec Item', body: 'Executive note item' });

      Solari.Views.Home.setAnnouncementBoard('All');
      Solari.UI.setView('home');
      var homeAllHtml = document.getElementById('main-content').innerHTML;
      var hasToggleBtns = expectedBoards.every(function (b) {
        return homeAllHtml.indexOf('data-action="home-ann-board"') !== -1 && homeAllHtml.indexOf('data-board="' + b + '"') !== -1;
      });

      Solari.Views.Home.setAnnouncementBoard('ERP Releases');
      Solari.UI.renderAll();
      var homeRelHtml = document.getElementById('main-content').innerHTML;
      var relFilteredOk = homeRelHtml.indexOf('QA Board Rel Item') !== -1 && homeRelHtml.indexOf('QA Board Exec Item') === -1 && homeRelHtml.indexOf('QA Board Memo Item') === -1;

      Solari.Views.Home.setAnnouncementBoard('Memos');
      Solari.UI.renderAll();
      var homeMemoHtml = document.getElementById('main-content').innerHTML;
      var memoFilteredOk = homeMemoHtml.indexOf('QA Board Memo Item') !== -1 && homeMemoHtml.indexOf('QA Legacy Policy Item') !== -1 && homeMemoHtml.indexOf('QA Board Gen Item') === -1;

      Solari.Views.Home.setAnnouncementBoard('All');
      [aRel, aMemo, aLegacy, aGen, aCeo].forEach(function (item) {
        if (item && item.id) Solari.Store.deleteAnnouncement(item.id);
      });
      Solari.Store.setRolePreview(null);
      check('Announcement Board toggles (General Announcement, Memos, ERP Releases, Message from Executive) filter cleanly',
        Boolean(hasAllBoards && hasToggleBtns && relFilteredOk && memoFilteredOk),
        'boards=' + hasAllBoards + ',btns=' + hasToggleBtns + ',relFilter=' + relFilteredOk + ',memoFilter=' + memoFilteredOk);

      // Wave 9 checks: Designations, FI02 Simulator + Script + AI Bot, ESC clipboard clear, Timesheet 2 Tabs, Dispute Attachment, Manual Shift TZ, Invoice Override/Coverage & Workorder Multi-Workflow
      Solari.Store.setRolePreview('Admin');
      var cleanSt9 = Solari.Data.createSeedState();
      var st9 = Solari.Store.getState();
      var jpEmp9 = (cleanSt9.employees || []).find(function (e) { return e.id === 'emp-admin'; });
      var darylClean9 = (cleanSt9.employees || []).find(function (e) { return e.email === 'daryl@solaristaffing.com'; });
      var darylDemo9 = (st9.employees || []).find(function (e) { return e.email === 'daryl@solaristaffing.com'; });
      var desigOk = Boolean(
        jpEmp9 && jpEmp9.name === 'JP Zapanta' && jpEmp9.role === 'Executive' &&
        darylClean9 && darylClean9.name === 'Daryl Llorca' && darylClean9.role === 'CEO' &&
        darylDemo9 && darylDemo9.name === 'Daryl Llorca' && darylDemo9.role === 'CEO'
      );

      var fiSimOk = Boolean(
        !Solari.Views.FiSimulator &&
        !document.querySelector('[data-view="fi-simulator"]')
      );

      Solari.Views.WFM.setCopiedScheduleId('sch-1');
      global.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      var escClearOk = Solari.Views.WFM.getCopiedScheduleId() === '';

      var tsDate9 = Solari.Time.getDateKeyInZone(Solari.Time.now(), 'Asia/Manila');
      var tsManRes = Solari.Store.addManualShiftBatch('emp-maya', [tsDate9], {
        timezone: 'America/New_York',
        startTime: '09:00',
        endTime: '17:00',
        projectId: 'solari-mgmt-admin',
        billable: false,
        note: 'Internal QA Check'
      });
      Solari.Views.WFM.setEmployeeFilter('All');
      Solari.Views.WFM.setPayPeriod('all');
      Solari.Views.WFM.setStatusFilter('All');
      Solari.Views.WFM.setCadenceFilter('All');
      Solari.Views.WFM.setTimesheetTab('billable');
      Solari.UI.setView('wfm-timesheets');
      var tsHtmlB = document.getElementById('main-content').innerHTML;
      var tsBillTabOk = tsHtmlB.indexOf('data-action="wfm-ts-tab"') !== -1 && tsHtmlB.indexOf('Non-Billable (') !== -1;
      Solari.Views.WFM.setTimesheetTab('non-billable');
      Solari.UI.renderAll();
      var tsHtmlNB = document.getElementById('main-content').innerHTML;
      var tsNonBillOk = tsHtmlNB.indexOf('Administrative Tasks') !== -1;
      Solari.Views.WFM.setTimesheetTab('billable');

      var dispWithAtt = Solari.Store.submitPayrollDispute({
        employeeId: 'emp-maya',
        category: 'Hours Discrepancy',
        dateKey: '2026-12-03',
        claimedHours: 2,
        claimedAmountPhp: 500,
        reason: 'QA attachment proof test',
        attachmentName: 'evidence_screenshot.png',
        attachmentData: 'data:text/plain;base64,cWE='
      });
      Solari.UI.setView('approval-disputes');
      var dispHtml9 = document.getElementById('main-content').innerHTML;
      var dispOk9 = Boolean(dispWithAtt && dispWithAtt.attachmentName === 'evidence_screenshot.png' && dispHtml9.indexOf('evidence_screenshot.png') !== -1);

      var multiWo9 = Solari.Store.addWorkorder({
        clientName: 'Wave9 Multi Corp',
        workflows: [
          { num: 1, name: 'Primary Queue', branch: 'Iloilo', rate: '$11/hour' },
          { num: 2, name: 'Secondary Queue', branch: 'Iloilo', rate: '$14/hour' }
        ],
        staffRows: [
          { num: 1, workflow: 'Primary Queue', ftes: 3, location: 'Philippines', minHoursWk: 120, hourlyRate: 11, monthlyBudget: 5709 },
          { num: 2, workflow: 'Secondary Queue', ftes: 2, location: 'Philippines', minHoursWk: 80, hourlyRate: 14, monthlyBudget: 4844 }
        ]
      });
      var multiWoOk9 = Boolean(multiWo9 && multiWo9.workflows.length === 2 && multiWo9.staffRows.length === 2);
      if (multiWo9 && multiWo9.id) Solari.Store.deleteWorkorder(multiWo9.id);
      Solari.Store.setRolePreview(null);

      check('QA Enhancements: Designations, FI02 Simulator + AI Bot, ESC Copy Clear, Timesheet 2 Tabs, Dispute Attach, Manual TZ & Multi-Workflow WO pass',
        Boolean(desigOk && fiSimOk && escClearOk && tsManRes.length === 1 && tsManRes[0].timezone === 'America/New_York' && tsBillTabOk && tsNonBillOk && dispOk9 && multiWoOk9),
        'desig=' + desigOk + ',fi=' + fiSimOk + ',esc=' + escClearOk + ',tz=' + (tsManRes[0] && tsManRes[0].timezone) + ',tsTabs=' + (tsBillTabOk && tsNonBillOk) + ',disp=' + dispOk9 + ',wo=' + multiWoOk9);

      // Wave 10 checks: 3 Break Types (10m break, 1h unpaid lunch, 5m bio, no extended), Active Break Timer on Topbar, Fixed Dropdown Menu, Strict Private Channels, Auto-Scroll Chat & Floating Mention Toggle
      Solari.Store.setRolePreview(null);
      var brkDefs = Solari.Data.BREAK_TYPES || [];
      var brkTypesOk = Boolean(
        brkDefs.length === 4 &&
        brkDefs.some(function (b) { return b.id === 'break-10' && b.expectedMinutes === 10 && b.paid === true; }) &&
        brkDefs.some(function (b) { return b.id === 'lunch-60' && b.expectedMinutes === 60 && b.paid === false; }) &&
        brkDefs.some(function (b) { return b.id === 'lunch-60-paid' && b.expectedMinutes === 60 && b.paid === true; }) &&
        brkDefs.some(function (b) { return b.id === 'bio-5' && b.expectedMinutes === 5 && b.paid === true; }) &&
        !brkDefs.some(function (b) { return b.id === 'meal-60' || /extended/i.test(b.name); })
      );

      var brkEmp = Solari.Store.getActiveEmployee();
      Solari.Store.clockIn(brkEmp.id, { projectId: 'ipermit-permit-application', billable: true });
      Solari.Store.setShiftAuxState(brkEmp.id, 'break-10');
      Solari.UI.renderAll();
      var brkTimerEl = document.getElementById('topbar-tc-break-timer');
      var brkTimerVisibleOk = Boolean(brkTimerEl && !brkTimerEl.hidden && /10m/.test(brkTimerEl.textContent || ''));
      Solari.Store.endBreak(brkEmp.id);
      Solari.UI.renderAll();
      var brkTimerHiddenOk = Boolean(brkTimerEl && brkTimerEl.hidden);

      var privOwner = Solari.Store.getActiveEmployee();
      var otherEmp = (Solari.Store.getState().employees || []).find(function (e) { return e && e.id !== privOwner.id; });
      var privCh = Solari.Store.createChatChannel({ name: 'secret-room-w10', isPrivate: true, leadOnly: false, memberIds: [] });
      var ownerSeesPriv = Solari.Store.canUserAccessChannel(privCh, privOwner.id);
      var otherBlockedPriv = otherEmp ? !Solari.Store.canUserAccessChannel(privCh, otherEmp.id) : true;
      var origActiveId = Solari.Store.getState().activeEmployeeId;
      if (otherEmp) Solari.Store.setActiveEmployee(otherEmp.id);
      Solari.UI.setView('emp-chat');
      var otherChatHtml = document.getElementById('main-content').innerHTML;
      var otherSidebarHidesPriv = otherEmp ? (otherChatHtml.indexOf('secret-room-w10') === -1) : true;
      Solari.Store.setActiveEmployee(origActiveId);
      Solari.UI.setView('emp-chat');
      var ownerChatHtml = document.getElementById('main-content').innerHTML;
      var chatUiPolishOk = Boolean(
        ownerChatHtml.indexOf('secret-room-w10') !== -1 &&
        ownerChatHtml.indexOf('id="chat-thread-box"') !== -1 &&
        ownerChatHtml.indexOf('data-channel-key=') !== -1 &&
        typeof Solari.UI.scrollChatToBottom === 'function'
      );

      Solari.UI.setView('home');
      Solari.UI.setNotificationsEnabled(false);
      Solari.UI.renderAll();
      var suppressedOff = !Solari.UI.showMentionFloat({
        id: 'notif-w10-off',
        employeeId: privOwner.id,
        channel: 'Team Chat Mention',
        chatChannel: 'general',
        fromName: 'Maya',
        message: 'Should be suppressed',
        at: Date.now()
      });
      Solari.UI.setNotificationsEnabled(true);
      Solari.UI.renderAll();
      var shownOn = Solari.UI.showMentionFloat({
        id: 'notif-w10-on',
        employeeId: privOwner.id,
        channel: 'Team Chat Mention',
        chatChannel: 'general',
        fromName: 'Maya',
        message: 'Ping @you from QA',
        at: Date.now()
      });
      var floatStack = document.getElementById('mention-float-stack');
      var floatCardVisible = Boolean(floatStack && floatStack.innerHTML.indexOf('Ping @you from QA') !== -1);
      Solari.UI.dismissMentionFloat('notif-w10-on');

      check('Breaks (10m/1h/5m), Topbar Break Timer, Private Channel Isolation, Chat Auto-Scroll & Floating Mention Toggle pass',
        Boolean(brkTypesOk && brkTimerVisibleOk && brkTimerHiddenOk && ownerSeesPriv && otherBlockedPriv && otherSidebarHidesPriv && chatUiPolishOk && suppressedOff && shownOn && floatCardVisible),
        'brk=' + brkTypesOk + ',timer=' + (brkTimerVisibleOk && brkTimerHiddenOk) + ',priv=' + (ownerSeesPriv && otherBlockedPriv && otherSidebarHidesPriv) + ',chat=' + chatUiPolishOk + ',float=' + (suppressedOff && shownOn && floatCardVisible));

      // Wave 11 checks: Solari Chat Installable Mobile App (PWA manifest, meta tags, standalone auth-gate skip, mobile install/drawer UI)
      var hasManifestLink = Boolean(document.querySelector('link[rel="manifest"]'));
      var hasAppleCapable = Boolean(document.querySelector('meta[name="apple-mobile-web-app-capable"][content="yes"]'));
      var hasMobileMeta = Boolean(document.querySelector('meta[name="mobile-web-app-capable"][content="yes"]'));
      var prevPopoutFlag = global.SOLARI_CHAT_POPOUT;
      global.SOLARI_CHAT_POPOUT = true;
      var gateSkippedInChatApp = Boolean(Solari.App && typeof Solari.App.ensureContextGateOnLogin === 'function' && Solari.App.ensureContextGateOnLogin() === false);
      global.SOLARI_CHAT_POPOUT = prevPopoutFlag;
      Solari.UI.setView('emp-chat');
      var pwaChatHtml = document.getElementById('main-content').innerHTML;
      var pwaUiOk = Boolean(
        Solari.UI && typeof Solari.UI.isStandalonePwa === 'function' &&
        pwaChatHtml.indexOf('data-action="chat-install-mobile"') !== -1 &&
        pwaChatHtml.indexOf('data-action="chat-mobile-sidebar-toggle"') !== -1
      );
      check('Solari Chat Mobile PWA (manifest, mobile/iOS meta tags, context-gate bypass & mobile drawer UI) passes',
        Boolean(hasManifestLink && hasAppleCapable && hasMobileMeta && gateSkippedInChatApp && pwaUiOk),
        'manifest=' + hasManifestLink + ',apple=' + hasAppleCapable + ',mobile=' + hasMobileMeta + ',gateSkip=' + gateSkippedInChatApp + ',ui=' + pwaUiOk);

      // Wave 12 checks: Auto ERP Releases, Schedule Auto Clock-Out, Holiday Schedule Block & Manager CRUD, Executive Opt-Out Logging, Shift Sync Merge Guard
      Solari.Store.setRolePreview('Manager');
      var st12 = Solari.Store.getState();
      var relCatalogOk = Array.isArray(Solari.Data.ERP_RELEASE_CATALOG) && Solari.Data.ERP_RELEASE_CATALOG.every(function (rel) {
        return (st12.announcements || []).some(function (a) { return a && a.id === rel.id; });
      });
      var holAddRes = Solari.Store.addCustomHoliday({ dateKey: '2026-12-26', name: 'Solari Year-End Break', type: 'Company Holiday' });
      var emp12 = (st12.employees || [])[0];
      var holBlockRes = emp12 ? Solari.Store.addScheduleShift({ employeeId: emp12.id, dateKey: '2026-12-26', start: '09:00', end: '18:00', timezone: 'America/New_York', workflow: 'ipermit-invoice' }) : null;
      var holFedBlockRes = emp12 ? Solari.Store.addScheduleShift({ employeeId: emp12.id, dateKey: '2026-12-25', start: '09:00', end: '18:00', timezone: 'America/New_York', workflow: 'ipermit-invoice' }) : null;
      var nonHolSched = emp12 ? Solari.Store.addScheduleShift({ employeeId: emp12.id, dateKey: '2026-12-28', start: '09:00', end: '18:00', timezone: 'America/New_York', workflow: 'ipermit-invoice' }) : null;
      var dragHolBlockRes = (nonHolSched && nonHolSched.id) ? Solari.Store.rescheduleShiftEntry(nonHolSched.id, '2026-12-26', emp12.id) : null;
      var schedEndExpectMs = Solari.Time.zonedDateTimeToMs('2026-12-28', '18:00', 'America/New_York');
      var schedInMs = Solari.Time.zonedDateTimeToMs('2026-12-28', '09:00', 'America/New_York');
      var testShId = 'sh-w12-sched';
      st12.shifts.unshift({
        id: testShId, employeeId: emp12.id, clockInMs: schedInMs, clockOutMs: null, lastActivityMs: schedInMs,
        updatedAt: Date.now(), loginStatus: 'Work', timezone: 'America/New_York', breaks: [],
        segments: [{ id: 'seg-w12', projectId: 'ipermit-invoice', billable: true, rate: 85, startMs: schedInMs, endMs: null, loginStatus: 'Work' }],
        approvalStatus: 'Pending'
      });
      var compEndMs = Solari.Store.getScheduledAutoClockOutMs(st12.shifts[0]);
      var autoClosed = Solari.Store.enforceIdleClockOuts({ nowMs: schedEndExpectMs + 6 * 60000 });
      var w12ClosedShift = st12.shifts.find(function (s) { return s.id === testShId; });
      var schedAutoOutOk = Boolean(compEndMs === null && autoClosed.length === 0 && w12ClosedShift && !w12ClosedShift.clockOutMs && !w12ClosedShift.autoClockOut);
      Solari.Store.deleteShift(testShId);
      if (nonHolSched && nonHolSched.id) Solari.Store.deleteScheduleShift(nonHolSched.id);
      if (holAddRes && holAddRes.holiday && holAddRes.holiday.id) Solari.Store.deleteCustomHoliday(holAddRes.holiday.id);

      var liveSh = Solari.Store.clockIn(emp12.id, { projectId: 'ipermit-invoice', billable: true, loginStatus: 'Work' });
      Solari.Store.setShiftAuxState(emp12.id, 'Training');
      var staleSnap = JSON.parse(JSON.stringify(Solari.Store.getState()));
      staleSnap.shifts.forEach(function (rs) {
        if (liveSh && rs.id === liveSh.id) {
          rs.loginStatus = 'Work';
          rs.updatedAt = (liveSh.updatedAt || Date.now()) - 60000;
        }
      });
      Solari.Store.applyRemoteState(staleSnap);
      var afterRemoteOpen = Solari.Store.getOpenShift(emp12.id);
      var shiftSyncGuardOk = Boolean(afterRemoteOpen && afterRemoteOpen.loginStatus === 'Training');
      Solari.Store.clockOut(emp12.id);

      Solari.Store.setRolePreview('Executive');
      var execEligibleOk = Solari.Store.isExecutiveOptOutEligible();
      Solari.Store.setExecutiveClockInOptOut(true, false);
      var execSkipGateOk = Boolean(Solari.App && Solari.App.ensureContextGateOnLogin && Solari.App.ensureContextGateOnLogin() === false);
      var execLogEntry = Solari.Store.logExecutiveActivity('Wave12 QA Check', 'Verified usage tracking');
      Solari.Store.setExecutiveClockInOptOut(false, false);
      Solari.Store.setRolePreview(null);

      check('Wave 12 (Auto ERP Releases, Schedule Auto Clock-Out, Holiday Block & CRUD, Exec Opt-Out & Shift Sync Guard) passes',
        Boolean(relCatalogOk && holAddRes && holAddRes.ok && holBlockRes && holBlockRes.blockedByHoliday && holFedBlockRes && holFedBlockRes.blockedByHoliday && dragHolBlockRes && dragHolBlockRes.blockedByHoliday && schedAutoOutOk && shiftSyncGuardOk && execEligibleOk && execSkipGateOk && execLogEntry),
        'rel=' + relCatalogOk + ',holBlk=' + Boolean(holBlockRes && holBlockRes.blockedByHoliday && holFedBlockRes && holFedBlockRes.blockedByHoliday) + ',schedOut=' + schedAutoOutOk + ',syncGuard=' + shiftSyncGuardOk + ',execLog=' + Boolean(execLogEntry));

      // Wave 13 checks (QA Only): Migrated Invoicing Seed (236 rows), Mission Control Workspace (Queue -> Active Recorder -> Ledger) + 4 Zoho/QBO Tools + Per-Client Reporting
      var seedOk = Array.isArray(Solari.Store.getState().invoicingTracker) && Solari.Store.getState().invoicingTracker.length >= 230 &&
        Array.isArray(Solari.Data.INVOICING_TOOLS) && Solari.Data.INVOICING_TOOLS.length === 4;
      Solari.Views.Workspace.exitMission();
      Solari.UI.setView('agent-workspace');
      var wsQueueHtml = document.getElementById('main-content').innerHTML;
      Solari.Views.Workspace.selectWorkflow('ipermit-invoice');
      Solari.Views.Workspace.setRightMode('docked');
      Solari.UI.renderAll();
      var wsInvHtml = document.getElementById('main-content').innerHTML;
      var autoStartedOk = Boolean(Solari.Views.Workspace.isAhtRunning && Solari.Views.Workspace.isAhtRunning());
      var addedInv = Solari.Store.addInvoicingRecord({
        jobId: '9998881', company: 'TEST HVAC CORP', qbInvoiceNumber: '739999',
        feesInExt: true, heldForJenReview: true, zohoPriceVerified: true, qboEmailsChecked: true, qboFeesOrdered: true, handlingSec: 95
      });
      Solari.Views.Workspace.setRightMode('ledger');
      Solari.UI.renderAll();
      var wsLedgerHtml = document.getElementById('main-content').innerHTML;
      Solari.Views.Workspace.selectWorkflow('ipermit-final-inspection');
      Solari.UI.renderAll();
      var wsFiHtml = document.getElementById('main-content').innerHTML;
      var wsPerWorkflowOk = Boolean(
        wsQueueHtml.indexOf('Operations Hub') !== -1 &&
        wsQueueHtml.indexOf('Start Recording') !== -1 &&
        autoStartedOk &&
        wsInvHtml.indexOf('form-ws-inv') !== -1 &&
        wsInvHtml.indexOf('one.zoho.com') !== -1 &&
        wsInvHtml.indexOf('qbo.intuit.com') !== -1 &&
        wsInvHtml.indexOf('ws-mc-flag-review') !== -1 &&
        addedInv && addedInv.ok && addedInv.record && addedInv.record.instanceId && addedInv.record.startedAt &&
        wsLedgerHtml.indexOf('TEST HVAC CORP') !== -1 &&
        wsFiHtml.indexOf('fi-simulator') === -1 &&
        wsFiHtml.indexOf('ws-fi-contractor-code') !== -1
      );
      Solari.UI.setView('client-reporting');
      Solari.Views.Reporting.resetFilters();
      Solari.Views.Reporting.selectClient('iPermit');
      Solari.Views.Reporting.selectWorkflow('ipermit-invoice');
      Solari.Views.Reporting.setSubTab('overview');
      Solari.UI.renderAll();
      var repHtml = document.getElementById('main-content').innerHTML;
      var repDigest = Solari.Views.Reporting.buildEmailDigest(Solari.Store.getState());
      var rHasBk = repHtml.indexOf('Company Breakdown') !== -1;
      var rHasCo = repHtml.indexOf('TEST HVAC CORP') !== -1;
      var rHasJob = repHtml.indexOf('9998881') !== -1;
      var rHasDig = repDigest.indexOf('TEST HVAC CORP') !== -1;
      var repOk = Boolean(rHasBk && rHasCo && rHasJob && rHasDig);
      check('Wave 13 QA (Migrated 236-row Invoicing Tracker, Operations Hub Workspace & Per-Client Reporting) passes',
        Boolean(seedOk && wsPerWorkflowOk && repOk),
        'seedLen=' + (Solari.Store.getState().invoicingTracker || []).length + ',wsOk=' + wsPerWorkflowOk + ',autoStart=' + autoStartedOk + ',repOk=' + repOk);

      // Wave 14 checks (QA Only): Sidebar Reporting Placement After Agent Workspace + Full 4-Tab Analytics (Overview, Pivot, Hourly, Ledger+Inspector)
      var navViews = Array.prototype.map.call(document.querySelectorAll('.nav-list [data-view]'), function (el) { return el.dataset.view; });
      var idxWsNav = navViews.indexOf('agent-workspace');
      var idxRepNav = navViews.indexOf('client-reporting');
      var idxWfmNav = navViews.indexOf('wfm-timeclock');
      var sidebarOrderOk = Boolean(idxWsNav !== -1 && idxRepNav > idxWsNav && idxWfmNav > idxRepNav && Boolean(document.querySelector('.nav-group-label[data-nav-group="client-tools"]')));
      var wsHasRepLink = wsInvHtml.indexOf('data-view-jump="client-reporting"') !== -1 && wsQueueHtml.indexOf('data-view-jump="client-reporting"') !== -1;

      Solari.Views.Reporting.setSubTab('pivot');
      Solari.UI.renderAll();
      var pivotHtml = document.getElementById('main-content').innerHTML;
      Solari.Views.Reporting.setSubTab('hourly');
      Solari.UI.renderAll();
      var hourlyHtml = document.getElementById('main-content').innerHTML;
      Solari.Views.Reporting.setSubTab('ledger');
      Solari.UI.renderAll();
      var ledgerHtml = document.getElementById('main-content').innerHTML;
      Solari.Views.Reporting.setSubTab('overview');

      var analyticsTabsOk = Boolean(
        repHtml.indexOf('Daily Volume Chart') !== -1 &&
        repHtml.indexOf('Agent Leaderboard') !== -1 &&
        pivotHtml.indexOf('Outcome / Status Breakdown by Agent') !== -1 &&
        hourlyHtml.indexOf('Hourly Velocity Matrix') !== -1 &&
        ledgerHtml.indexOf('Transaction Responses Ledger') !== -1 &&
        ledgerHtml.indexOf('data-action="rep-inspect-tx"') !== -1
      );
      if (addedInv && addedInv.record) Solari.Store.deleteInvoicingRecord(addedInv.record.id);
      Solari.Views.Workspace.exitMission();
      check('Wave 14 QA (Sidebar Reporting Position & 4-Tab Production Analytics Suite) passes',
        Boolean(sidebarOrderOk && wsHasRepLink && analyticsTabsOk),
        'navOrder=' + sidebarOrderOk + '(' + idxWsNav + '->' + idxRepNav + '->' + idxWfmNav + '),wsLink=' + wsHasRepLink + ',tabs=' + analyticsTabsOk);

      // Wave 15 checks (QA Only): Phase 1 Real-Time WebSocket + D1 Unlimited History Engine
      var rtApiOk = Boolean(
        Solari.ChatRealtime &&
        typeof Solari.ChatRealtime.connect === 'function' &&
        typeof Solari.ChatRealtime.loadOlderMessages === 'function' &&
        typeof Solari.ChatRealtime.searchHistory === 'function' &&
        typeof Solari.ChatRealtime.handleSimulatedEvent === 'function' &&
        Solari.Store && typeof Solari.Store.editChatMessage === 'function' &&
        typeof Solari.Store.prependChatHistory === 'function'
      );
      Solari.Views.Employees.selectChatChannel('general');
      Solari.UI.setView('emp-chat');
      var w15Emp = Solari.Store.getActiveEmployee();
      var peerW15 = (Solari.Store.getState().employees || []).find(function (e) { return e && e.id !== w15Emp.id; }) || { id: 'emp-peer-w15', name: 'Teammate Peer', initials: 'TP' };
      Solari.ChatRealtime.handleSimulatedEvent({ type: 'chat:presence', payload: { onlineUserIds: [w15Emp.id, peerW15.id] } });
      var presenceOk = Boolean(Solari.ChatRealtime.isOnlineUser(peerW15.id));
      Solari.ChatRealtime.handleSimulatedEvent({ type: 'chat:typing', payload: { channel: 'general', userId: peerW15.id, userName: peerW15.name } });
      var typingOk = Solari.ChatRealtime.getTypingNames('general').indexOf(peerW15.name) !== -1;

      var rtMsgId = 'msg-rt-w15-live';
      Solari.ChatRealtime.handleSimulatedEvent({
        type: 'chat:message',
        payload: {
          message: {
            id: rtMsgId, channel: 'general', fromId: peerW15.id, fromName: peerW15.name, fromInitials: peerW15.initials || 'TP',
            text: 'Phase 1 WS live message @' + w15Emp.name, mentionedIds: [w15Emp.id], reactions: [], isPinned: false, source: 'solari', at: Date.now()
          }
        }
      });
      var mySent = Solari.Store.sendChatMessage({ channel: 'general', text: 'Original Phase 1 text' });
      var editedRes = mySent ? Solari.Store.editChatMessage(mySent.id, 'Edited Phase 1 text') : null;
      var olderCnt = Solari.Store.prependChatHistory([{
        id: 'msg-d1-arch-1', channel: 'general', fromId: peerW15.id, fromName: peerW15.name, fromInitials: 'TP',
        text: 'Archived 2025 D1 message', reactions: [], isPinned: false, source: 'solari', at: Date.now() - 86400000 * 30
      }]);
      Solari.UI.renderAll();
      var chatPhase1Html = document.getElementById('main-content').innerHTML;
      Solari.ChatRealtime.handleSimulatedEvent({ type: 'chat:delete', payload: { messageId: rtMsgId } });
      var deletedViaWs = !(Solari.Store.getState().chatMessages || []).some(function (m) { return m && m.id === rtMsgId; });
      if (mySent) Solari.Store.deleteChatMessage(mySent.id);
      if (Solari.Store.applyRealtimeChatDelete) Solari.Store.applyRealtimeChatDelete('msg-d1-arch-1');
      check('Wave 15 QA (Phase 1 WebSocket Events, Typing, Presence, Edit & D1 Archive UI) passes',
        Boolean(
          rtApiOk && presenceOk && typingOk && editedRes && editedRes.editedAt && olderCnt === 1 && deletedViaWs &&
          chatPhase1Html.indexOf('Edited Phase 1 text') !== -1 &&
          chatPhase1Html.indexOf('(edited)') !== -1 &&
          chatPhase1Html.indexOf('chat-load-older') !== -1 &&
          chatPhase1Html.indexOf('chat-typing-bar') !== -1 &&
          chatPhase1Html.indexOf('chat-search-d1') !== -1
        ),
        'api=' + rtApiOk + ',pres=' + presenceOk + ',typ=' + typingOk + ',edit=' + Boolean(editedRes && editedRes.editedAt) + ',older=' + olderCnt + ',delWs=' + deletedViaWs);

      // Wave 16 checks (QA Only): Operations Hub Scrollable Fit Screen, Zoho Right-Side Docked + Embed Frame, Job ID Required, Invoiced/On Hold/Flag Sync Guard & Executive EOD Report
      Solari.Views.Workspace.selectWorkflow('ipermit-invoice');
      Solari.Views.Workspace.setHeightMode('fit');
      Solari.Views.Workspace.setRightMode('docked');
      Solari.UI.setView('agent-workspace');
      Solari.UI.renderAll();
      var wsDockHtml = document.getElementById('main-content').innerHTML;
      var paneBodyEl = document.querySelector('.mc-pane-body');
      var paneStyle = (paneBodyEl && global.getComputedStyle) ? global.getComputedStyle(paneBodyEl) : null;
      var fitScrollOk = Boolean(paneStyle && (paneStyle.overflowY === 'scroll' || paneStyle.overflowY === 'auto') && paneStyle.minHeight === '0px');
      Solari.Views.Workspace.setRightMode('embed');
      Solari.UI.renderAll();
      var wsEmbedHtml = document.getElementById('main-content').innerHTML;
      Solari.Views.Workspace.setRightMode('docked');
      var portalRightOk = Boolean(
        wsDockHtml.indexOf('data-action="ws-mc-switch-portal"') !== -1 &&
        wsDockHtml.indexOf('target="_blank"') === -1 &&
        wsEmbedHtml.indexOf('mc-portal-iframe') !== -1
      );

      var missingJobRes = Solari.Store.addInvoicingRecord({ company: 'No Job ID Co' });
      var invCreated = Solari.Store.addInvoicingRecord({ jobId: '2288001', company: 'SOLARI TEST CO', qbInvoiceNumber: '740001' });
      var holdFlagged = Solari.Store.addInvoicingRecord({
        jobId: '2288002', company: 'HOLD REVIEW CO', status: 'On Hold',
        needsReview: true, reviewNote: 'Check missing permit fee on Zoho'
      });

      // Verify dirtyInvoicingIds protects newly logged Job ID when remote poll arrives with stale empty invoicingTracker
      var staleSnap = JSON.parse(JSON.stringify(Solari.Store.getState()));
      staleSnap.invoicingTracker = [];
      Solari.Store.applyRemoteState(staleSnap, { forceRender: true });
      var survivedSync = (Solari.Store.getState().invoicingTracker || []).some(function (r) { return r && r.jobId === '2288001' && r.status === 'Invoiced'; });

      // Add Jeneza employee + today shift in EOD timezone and test EOD Report builder
      var jenEmp = Solari.Store.addEmployee({ firstName: 'Jeneza', lastName: 'Gallego', email: 'jgallego@ipermitusa.com', roles: ['Agent'] });
      var eodShift = jenEmp ? Solari.Store.clockIn(jenEmp.id, { projectId: 'ipermit-invoice', billable: true }) : null;
      if (eodShift) Solari.Store.clockOut(jenEmp.id);
      Solari.Views.Reporting.selectWorkflow('ipermit-invoice');
      Solari.UI.setView('client-reporting');
      Solari.UI.renderAll();
      var repBannerHtml = document.getElementById('main-content').innerHTML;
      Solari.Views.Reporting.selectWorkflow('All');
      var eodObj = Solari.Views.Reporting.buildEodReport(Solari.Store.getState());
      var eodOk = Boolean(
        eodObj &&
        eodObj.recipients.indexOf('jp@solaristaffing.com') !== -1 &&
        eodObj.recipients.indexOf('jgallego@ipermitusa.com') !== -1 &&
        eodObj.recipients.indexOf('jjacoby@ipermitusa.com') !== -1 &&
        eodObj.recipients.indexOf('kjacoby@ipermitusa.com') !== -1 &&
        eodObj.agentName.indexOf('Jeneza') !== -1 &&
        eodObj.clockInTime !== 'Not Clocked In' &&
        eodObj.invoicedCount >= 1 &&
        eodObj.onHoldCount >= 1 &&
        eodObj.flaggedRows.some(function (f) { return f.refNumber === '2288002'; }) &&
        eodObj.plainText.indexOf('2288001') !== -1 &&
        eodObj.plainText.indexOf('2288002') !== -1 &&
        eodObj.plainText.indexOf('Check missing permit fee on Zoho') !== -1 &&
        eodObj.htmlBody.indexOf('SOLARI STAFFING') !== -1 &&
        eodObj.htmlBody.indexOf('TOTAL PROCESSED') !== -1 &&
        typeof Solari.Views.Reporting.openEodPrintWindow === 'function' &&
        repBannerHtml.indexOf('rep-send-eod-now') !== -1
      );
      Solari.Views.Workspace.exitMission();
      check('Wave 16 QA (Operations Hub Fit Scroll, Zoho Right Launch, Required Job ID, Sync Guard & Executive EOD Report) passes',
        Boolean(fitScrollOk && portalRightOk && missingJobRes && !missingJobRes.ok && invCreated.ok && invCreated.record.status === 'Invoiced' && holdFlagged.ok && survivedSync && eodOk),
        'scroll=' + fitScrollOk + ',zohoRight=' + portalRightOk + ',reqJob=' + Boolean(missingJobRes && !missingJobRes.ok) + ',invSt=' + (invCreated.record && invCreated.record.status) + ',syncGuard=' + survivedSync + ',eodOk=' + eodOk);

      // Wave 17 checks (QA Only): Operations Hub Scroll/Draft Preservation, Drill-Down Behind Modals, Auto EOD Bridge Default & Advance Month-Ahead Net 30 + IP-0002 + Credit Carryover
      Solari.Views.Workspace.selectWorkflow('ipermit-invoice');
      Solari.UI.setView('agent-workspace');
      var jobDraftEl = document.getElementById('ws-inv-job');
      if (jobDraftEl) jobDraftEl.value = '9988776';
      Solari.UI.renderAll();
      var jobDraftAfterRender = (document.getElementById('ws-inv-job') || {}).value || '';
      var hasPaneScrollBody = Boolean(document.querySelector('.mc-pane-body'));
      Solari.Views.Workspace.setRightMode('ledger');
      Solari.UI.renderAll();
      var hasLedgerScrollHook = Boolean(hasPaneScrollBody && document.querySelector('[data-ws-ledger-scroll="1"]'));
      Solari.Views.Workspace.setRightMode('docked');
      Solari.UI.renderAll();
      Solari.Store.applyRemoteState(JSON.parse(JSON.stringify(Solari.Store.getState())));
      var jobDraftAfterPoll = (document.getElementById('ws-inv-job') || {}).value || '';
      Solari.Views.Workspace.exitMission();

      var ddTargetEmp = (Solari.Store.getState().employees || [])[0];
      var ddOpened = ddTargetEmp ? Solari.App.openScheduleDrillDownPopup(ddTargetEmp.id) : false;
      var ddEl = document.getElementById('drilldown-backdrop');
      var mbEl = document.getElementById('modal-backdrop');
      var ddZ = ddEl ? Number(global.getComputedStyle(ddEl).zIndex || 0) : 0;
      var mbZ = mbEl ? Number(global.getComputedStyle(mbEl).zIndex || 0) : 0;
      if (Solari.PopupBridge && ddTargetEmp) Solari.PopupBridge.addSchedule(ddTargetEmp.id);
      var modalInFrontOfDrilldown = Boolean(ddOpened && ddEl && !ddEl.hidden && mbEl && !mbEl.hidden && mbZ > ddZ);
      Solari.UI.closeModal();
      if (Solari.PopupBridge && Solari.PopupBridge.close) Solari.PopupBridge.close();

      Solari.Store.setIntegrationConfig('googleContractWebhookUrl', 'https://script.google.com/macros/s/CONTRACT-ONLY-TEST/exec');
      var blockedReuseRes = Solari.Store.setEodReportConfig({ eodEmailWebhookUrl: 'https://script.google.com/macros/s/CONTRACT-ONLY-TEST/exec' });
      Solari.Store.setEodReportConfig({ eodEmailWebhookUrl: 'https://script.google.com/macros/s/EOD-ONLY-TEST/exec' });
      var blockedContractReuseRes = Solari.Store.setIntegrationConfig('googleContractWebhookUrl', 'https://script.google.com/macros/s/EOD-ONLY-TEST/exec');
      var eodCfgNow = Solari.Store.getEodReportConfig();
      var integNow = Solari.Store.getState().integrations || {};
      var eodIsolatedOk = Boolean(
        eodCfgNow.senderEmail === 'jp@solaristaffing.com' &&
        eodCfgNow.useContractBridge === false &&
        blockedReuseRes && blockedReuseRes.rejectedContractBridgeUrl === true &&
        blockedContractReuseRes && blockedContractReuseRes.rejectedEodMailerUrl === true &&
        eodCfgNow.eodEmailWebhookUrl === 'https://script.google.com/macros/s/EOD-ONLY-TEST/exec' &&
        integNow.googleContractSenderEmail === 'jp@solaristaffing.com' &&
        integNow.googleContractWebhookUrl === 'https://script.google.com/macros/s/CONTRACT-ONLY-TEST/exec'
      );

      var decInv = Solari.Views.Clients.computeMonthlyInvoiceData(Solari.Store.getState(), '2026-12', 'iPermit');
      var decHtml = Solari.App.buildBillablesInvoiceHtml ? Solari.App.buildBillablesInvoiceHtml('2026-12', 'iPermit') : '';
      var decIp0002Ok = Boolean(
        decInv &&
        decInv.invoiceMeta.invoiceNumber === 'IP-0002' &&
        decInv.totalActivePlacements === 11 &&
        decInv.invoicedProjectedHours === 1824 &&
        decInv.appliedCreditHours === -75.5 &&
        Math.abs(decInv.netBilledHours - 1748.5) < 0.01 &&
        Math.abs(decInv.totalAdvanceInvoiceUsd - 12239.50) < 0.01 &&
        decInv.invoiceMeta.terms.indexOf('Net 30') !== -1 &&
        decHtml.indexOf('size: letter landscape') !== -1 &&
        decHtml.indexOf('Project/Dept') !== -1 &&
        decHtml.indexOf('Overtime Hours') !== -1 &&
        decHtml.indexOf('TOTALS &amp; SUMMARY') !== -1 &&
        decHtml.indexOf('Tax / Surcharge:') !== -1 &&
        decHtml.indexOf('Total Due:') !== -1 &&
        decHtml.indexOf('Beneficiary Name:') !== -1 &&
        decHtml.indexOf('Bank Address:') !== -1 &&
        decHtml.indexOf('Account Number:') !== -1 &&
        decHtml.indexOf('Routing / ABA (ACH):') !== -1 &&
        decHtml.indexOf('Routing / ABA (Wire):') !== -1 &&
        decHtml.indexOf('SWIFT / BIC:') !== -1 &&
        decHtml.indexOf('Payment Memo / Reference:') !== -1 &&
        decHtml.indexOf('Notes / Remittance Instructions:') !== -1 &&
        decHtml.indexOf('IP-0002') !== -1 &&
        decHtml.indexOf('1,749') !== -1 &&
        decHtml.indexOf('Reg: 1748.5h | OT: 0h') !== -1 &&
        decHtml.indexOf('12,239.50') !== -1 &&
        decHtml.indexOf('(528.50)') !== -1 &&
        decHtml.indexOf('iPermit USA') !== -1 &&
        decHtml.indexOf('Wise US Inc') !== -1 &&
        decHtml.indexOf('696207549721961') !== -1
      );

      // Test automatic Next-Billing Credit when actual logged hours are less than month-ahead projected hours (holiday/absence)
      Solari.Store.setRolePreview('Manager');
      var advJanRes = Solari.Store.saveAdvanceInvoiceConfig('2027-01', 'iPermit', {
        invoiceNumber: 'IP-0003',
        invoiceDate: '2026-12-25',
        paymentDueDate: '2027-01-24',
        terms: 'Net 30 (Month-Ahead 40h/agent/wk)',
        staffLines: [{ name: 'Final Inspections', ftes: 1, regularHours: 168, otHours: 0, rate: 7.00 }]
      });
      var janDays20 = [
        '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08',
        '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15',
        '2027-01-18', '2027-01-19', '2027-01-20', '2027-01-21', '2027-01-22',
        '2027-01-25', '2027-01-26', '2027-01-27', '2027-01-28', '2027-01-29'
      ];
      var janSh = null;
      if (ddTargetEmp) {
        janDays20.forEach(function (dk17) {
          var t0 = Solari.Time.zonedDateTimeToMs(dk17, '08:00', 'America/New_York');
          var sh17 = Solari.Store.addManualShift(ddTargetEmp.id, {
            clockInMs: t0,
            clockOutMs: t0 + 8 * 3600000,
            unpaidBreakMinutes: 0,
            projectId: 'ipermit-final-inspection',
            billable: true
          });
          if (!janSh) janSh = sh17;
        });
      }
      var janInv = Solari.Views.Clients.computeMonthlyInvoiceData(Solari.Store.getState(), '2027-01', 'iPermit');
      var febInv = Solari.Views.Clients.computeMonthlyInvoiceData(Solari.Store.getState(), '2027-02', 'iPermit');
      var creditCarryoverOk = Boolean(
        advJanRes && advJanRes.ok && janSh &&
        Math.abs(janInv.invoicedProjectedHours - 168) < 0.01 &&
        Math.abs(janInv.totalActualHours - 160) < 0.01 &&
        Math.abs(janInv.creditForNextBillingHours - 8) < 0.01 &&
        Math.abs(febInv.appliedCreditHours - (-8)) < 0.01
      );
      Solari.Store.setRolePreview(null);

      // Watchdog regressions: post-schedule clock-in must stay open; other browsers must not close another agent's >9h shift
      var stWd = Solari.Store.getState();
      var peerEmp = (stWd.employees || []).find(function (e) { return ddTargetEmp && e.id !== ddTargetEmp.id; }) || ddTargetEmp;
      var wdSched = peerEmp ? Solari.Store.addScheduleShift({ employeeId: peerEmp.id, dateKey: '2026-12-29', start: '09:00', end: '17:00', timezone: 'America/New_York', workflow: 'ipermit-invoice' }) : null;
      var afterSchedInMs = Solari.Time.zonedDateTimeToMs('2026-12-29', '17:15', 'America/New_York');
      stWd.shifts.unshift({
        id: 'sh-w17-postsched', employeeId: peerEmp.id, clockInMs: afterSchedInMs, clockOutMs: null, lastActivityMs: afterSchedInMs,
        updatedAt: Date.now(), loginStatus: 'Work', timezone: 'America/New_York', breaks: [],
        segments: [{ id: 'seg-w17-post', projectId: 'ipermit-invoice', billable: true, rate: 7, startMs: afterSchedInMs, endMs: null, loginStatus: 'Work' }],
        approvalStatus: 'Pending'
      });
      var peerIdleInMs = Solari.Time.zonedDateTimeToMs('2026-12-29', '08:00', 'America/New_York');
      if (ddTargetEmp && peerEmp && ddTargetEmp.id !== peerEmp.id) {
        stWd.shifts.unshift({
          id: 'sh-w17-peeridle', employeeId: ddTargetEmp.id, clockInMs: peerIdleInMs, clockOutMs: null, lastActivityMs: peerIdleInMs,
          updatedAt: Date.now(), loginStatus: 'Work', timezone: 'America/New_York', breaks: [],
          segments: [{ id: 'seg-w17-peer', projectId: 'ipermit-invoice', billable: true, rate: 7, startMs: peerIdleInMs, endMs: null, loginStatus: 'Work' }],
          approvalStatus: 'Pending'
        });
      }
      var activeNowForWd = Solari.Store.getActiveEmployee();
      var otherEmpId = (ddTargetEmp && activeNowForWd && ddTargetEmp.id === activeNowForWd.id) ? (peerEmp && peerEmp.id) : (ddTargetEmp && ddTargetEmp.id);
      if (otherEmpId === peerEmp.id) {
        stWd.shifts.unshift({
          id: 'sh-w17-other-open', employeeId: otherEmpId, clockInMs: peerIdleInMs, clockOutMs: null, lastActivityMs: peerIdleInMs,
          updatedAt: Date.now(), loginStatus: 'Work', timezone: 'America/New_York', breaks: [],
          segments: [{ id: 'seg-w17-oth', projectId: 'ipermit-invoice', billable: true, rate: 7, startMs: peerIdleInMs, endMs: null, loginStatus: 'Work' }],
          approvalStatus: 'Pending'
        });
      }
      var wdClosed = Solari.Store.enforceIdleClockOuts({ nowMs: afterSchedInMs + 20 * 60000 });
      var postSchedKeptOpen = !wdClosed.some(function (s) { return s.id === 'sh-w17-postsched'; });
      var peerNotFalselyClosed = !wdClosed.some(function (s) { return s.id === 'sh-w17-peeridle' || s.id === 'sh-w17-other-open'; });
      Solari.Store.deleteShift('sh-w17-postsched');
      Solari.Store.deleteShift('sh-w17-peeridle');
      Solari.Store.deleteShift('sh-w17-other-open');
      if (wdSched && wdSched.id) Solari.Store.deleteScheduleShift(wdSched.id);

      // Clock-In KV stale-read guard regression: open shift must survive a stale remote snapshot missing the shift
      var clkTarget = ddTargetEmp || Solari.Store.getActiveEmployee();
      var prevClkOpen = clkTarget ? Solari.Store.getOpenShift(clkTarget.id) : null;
      if (prevClkOpen) Solari.Store.clockOut(clkTarget.id);
      var clkStaleSh = clkTarget ? Solari.Store.clockIn(clkTarget.id, { projectId: 'ipermit-final-inspection', billable: true }) : null;
      var staleShiftSnap = JSON.parse(JSON.stringify(Solari.Store.getState()));
      staleShiftSnap.shifts = (staleShiftSnap.shifts || []).filter(function (s) { return clkStaleSh && s && s.id !== clkStaleSh.id; });
      Solari.Store.applyRemoteState(staleShiftSnap, { forceRender: false });
      var openAfterStale = clkTarget ? Solari.Store.getOpenShift(clkTarget.id) : null;
      var clockInSurvivesStaleKv = Boolean(clkStaleSh && openAfterStale && openAfterStale.id === clkStaleSh.id);
      if (clkStaleSh && clkTarget) Solari.Store.deleteShift(clkStaleSh.id);

      // Recruitment sync regression: new candidate + contract survives stale remote sync with candidates:[], deleteCandidate records tombstone
      var sgReqId = (stWd.requisitions && stWd.requisitions[0] && stWd.requisitions[0].id) || 'req-w17-guard';
      var sgCand = Solari.Store.addCandidate({ reqId: sgReqId, name: 'Sync Guard Applicant', email: 'syncguard@example.com' });
      var sgCtr = sgCand ? Solari.Store.saveCandidateContract(sgCand.id, { roleTitle: 'Permit Application', salaryOffered: 30000 }) : null;
      var staleSnap = JSON.parse(JSON.stringify(Solari.Store.getState()));
      staleSnap.candidates = [];
      staleSnap.contracts = [];
      Solari.Store.applyRemoteState(staleSnap, { forceRender: false });
      var sgAfterRemote = (Solari.Store.getState().candidates || []).find(function (c) { return sgCand && c.id === sgCand.id; });
      var candSurvivesStalePoll = Boolean(
        sgAfterRemote &&
        sgAfterRemote.contract &&
        sgCtr &&
        sgAfterRemote.contract.signingToken === sgCtr.signingToken
      );
      var sgDelOk = sgCand ? Solari.Store.deleteCandidate(sgCand.id) : false;
      var candTombstoneRecorded = Boolean(
        sgDelOk &&
        sgCand &&
        (Solari.Store.getState().deletedCandidateIds || []).indexOf(sgCand.id) !== -1 &&
        !(Solari.Store.getState().candidates || []).some(function (c) { return c.id === sgCand.id; })
      );

      check('Wave 17 QA (Ops Hub Scroll/Draft Guard, Drill-Down Layering, Decoupled EOD jp@solaristaffing.com & Month-Ahead Net 30 IP-0002 + Credit Carryover) passes',
        Boolean(hasLedgerScrollHook && jobDraftAfterRender === '9988776' && jobDraftAfterPoll === '9988776' && modalInFrontOfDrilldown && eodIsolatedOk && decIp0002Ok && creditCarryoverOk && postSchedKeptOpen && peerNotFalselyClosed && clockInSurvivesStaleKv && candSurvivesStalePoll && candTombstoneRecorded),
        'scrollHook=' + hasLedgerScrollHook + ',draft=' + jobDraftAfterPoll + ',modalZ=' + mbZ + '>ddZ=' + ddZ + ',open=' + modalInFrontOfDrilldown + ',eodIsolated=' + eodIsolatedOk + ',ip0002=' + decIp0002Ok + ',carryover=' + creditCarryoverOk + ',postSched=' + postSchedKeptOpen + ',peerSafe=' + peerNotFalselyClosed + ',clockInKv=' + clockInSurvivesStaleKv + ',candSurvives=' + candSurvivesStalePoll + ',candTombstone=' + candTombstoneRecorded);

      // Wave 18 checks: Configurable Rocket.Chat Embedded Team Chat Integration
      var rcBadUrlRes = Solari.Store.setRocketChatConfig({ enabled: true, workspaceUrl: 'javascript:alert(1)' });
      var rcRejectedBadUrl = Boolean(rcBadUrlRes && rcBadUrlRes.ok === false);
      var rcFullRes = Solari.Store.setRocketChatConfig({
        enabled: true,
        workspaceUrl: 'https://solari.rocket.chat/',
        defaultPath: '/channel/general',
        compactLayout: false
      });
      var rcNormOk = Boolean(
        rcFullRes && rcFullRes.ok &&
        rcFullRes.config.workspaceUrl === 'https://solari.rocket.chat' &&
        rcFullRes.config.defaultPath === 'channel/general' &&
        Solari.Store.isRocketChatActive() &&
        Solari.Store.buildRocketChatEmbedUrl() === 'https://solari.rocket.chat/channel/general'
      );
      var rcCompactRes = Solari.Store.setRocketChatConfig({ compactLayout: true });
      var rcCompactUrlOk = Boolean(
        rcCompactRes && rcCompactRes.ok &&
        Solari.Store.buildRocketChatEmbedUrl() === 'https://solari.rocket.chat/channel/general?layout=embedded'
      );
      Solari.UI.setView('emp-chat');
      var rcFrameEl = document.getElementById('rc-iframe-frame');
      var rcIframeRendered = Boolean(
        rcFrameEl &&
        rcFrameEl.getAttribute('src') === 'https://solari.rocket.chat/channel/general?layout=embedded' &&
        rcFrameEl.getAttribute('data-rc-key')
      );
      if (rcFrameEl) rcFrameEl.__rcPreserved = true;
      Solari.UI.renderAll();
      var rcFrameAfterRender = document.getElementById('rc-iframe-frame');
      var rcIframePreserved = Boolean(rcFrameAfterRender && rcFrameAfterRender.__rcPreserved === true);
      var rcPopoutDirectOk = Boolean(
        Solari.UI.buildChatPopoutUrl &&
        Solari.UI.buildChatPopoutUrl() === 'https://solari.rocket.chat/channel/general'
      );
      var rcNavBadgeHidden = Boolean(document.getElementById('nav-chat-unread') && document.getElementById('nav-chat-unread').hidden);
      var rcResetRes = Solari.Store.setRocketChatConfig({ enabled: false, workspaceUrl: '', defaultPath: 'home', compactLayout: false });
      var rcResetOk = Boolean(rcResetRes && rcResetRes.ok && !Solari.Store.isRocketChatActive());

      var stSrcEmp = Solari.Store.getActiveEmployee();
      var stSrcShift = Solari.Store.clockIn(stSrcEmp.id, { projectId: 'ipermit-invoice', billable: true, loginStatus: 'Work' });
      Solari.Store.setShiftAuxState(stSrcEmp.id, 'Training', 'topbar-menu');
      var topbarSrcOk = Boolean(stSrcShift && stSrcShift.lastStatusChangeSource === 'topbar-menu');
      Solari.Store.startBreak(stSrcEmp.id, 'lunch-60', 'break-button');
      Solari.UI.setView('wfm-timeclock');
      var wfmTimeclockHtml = document.getElementById('main-content').innerHTML;
      var wfmCopyOk = Boolean(
        wfmTimeclockHtml.indexOf('Auto clock-out active') === -1 &&
        wfmTimeclockHtml.indexOf('End Break &amp; Resume Training') !== -1
      );
      Solari.Store.endBreak(stSrcEmp.id);
      var endBreakSrcOk = Boolean(stSrcShift && stSrcShift.lastStatusChangeSource === 'end-break-btn');
      Solari.Store.clockOut(stSrcEmp.id);

      check('Wave 18 QA (Rocket.Chat Cloud URL validation, embed layout toggle, iframe preservation, popout routing & status-change audit source) passes',
        Boolean(rcRejectedBadUrl && rcNormOk && rcCompactUrlOk && rcIframeRendered && rcIframePreserved && rcPopoutDirectOk && rcNavBadgeHidden && rcResetOk && topbarSrcOk && wfmCopyOk && endBreakSrcOk),
        'badBlocked=' + rcRejectedBadUrl + ',norm=' + rcNormOk + ',compact=' + rcCompactUrlOk + ',frame=' + rcIframeRendered + ',preserved=' + rcIframePreserved + ',popout=' + rcPopoutDirectOk + ',badgeHidden=' + rcNavBadgeHidden + ',reset=' + rcResetOk + ',src=' + (topbarSrcOk && endBreakSrcOk) + ',wfm=' + wfmCopyOk);

      // Wave 19 checks: Real-Time Rocket.Chat Pop-Up, ERP Release Auto-Board, Sentinel Bot Alert, Hired Auto-Account & Uncrowded ATS
      var relV5Ok = Boolean((Solari.Store.getState().announcements || []).find(function (a) { return a && a.releaseId === 'rel-v5-rc-sentinel-ats'; }));
      Solari.Store.setRocketChatConfig({ enabled: true, workspaceUrl: 'https://chat.solaristaffing.net', defaultPath: 'home', compactLayout: false });
      Solari.UI.setView('wfm-overview');
      var fabRenderedOk = Boolean(document.getElementById('rc-popup-fab') && document.getElementById('rc-persistent-shell'));
      Solari.UI.openRocketChatPopup();
      var popupModeOk = Boolean(document.getElementById('rc-persistent-shell') && document.getElementById('rc-persistent-shell').classList.contains('rc-mode-popup'));
      Solari.UI.handleRocketChatPostMessage({ origin: 'https://chat.solaristaffing.net', data: { eventName: 'unread-changed', data: 4 } });
      var fabBadgeEl = document.getElementById('rc-popup-fab-badge');
      var navBadgeEl = document.getElementById('nav-chat-unread');
      var liveUnreadOk = Boolean(Solari.UI.getRocketChatLiveUnread() === 4 && fabBadgeEl && !fabBadgeEl.hidden && fabBadgeEl.textContent === '4' && navBadgeEl && !navBadgeEl.hidden && navBadgeEl.textContent === '4');
      Solari.UI.handleRocketChatPostMessage({ origin: 'https://chat.solaristaffing.net', data: { eventName: 'notification', data: { title: 'Sentinel Test', text: 'Real-time RC message', payload: { _id: 'w19msg1', name: 'general' } } } });
      var liveFloatOk = Boolean(document.querySelector('[data-float-notif-id="rc-live-w19msg1"]'));
      Solari.UI.dismissMentionFloat('rc-live-w19msg1');
      Solari.UI.closeRocketChatPopup();
      Solari.Store.setRocketChatConfig({ enabled: false, workspaceUrl: '', defaultPath: 'home', compactLayout: false });

      Solari.Store.setRolePreview('Admin');
      Solari.Store.reportSentinelAlert({
        type: 'auto_sign_out',
        employeeName: 'Ronalyn Brol',
        message: 'Unexpected automatic sign-out detected for Ronalyn Brol.',
        detail: 'Test QA automated sign-out watchdog event'
      });
      Solari.UI.refreshTopAndAlerts();
      var sentinelAlertOk = Boolean(
        (Solari.Store.getState().notifications || []).find(function (n) { return n && n.channel === 'Sentinel Bot Alert' && !n.read; }) &&
        document.getElementById('sentinel-top-banner')
      );

      var w19Cand = Solari.Store.addCandidate({ name: 'Wave19 Hired User', email: 'wave19.hired@solaristaffing.net', stage: 'Applied', score: '95%' });
      Solari.Store.moveCandidateStage(w19Cand.id, 'Interview');
      Solari.Store.attachCandidateExam(w19Cand.id, { name: 'w19_exam.pdf', score: '98%' });
      Solari.Store.reviewCandidateExam(w19Cand.id, 'Approved', '98%');
      Solari.Store.saveCandidateContract(w19Cand.id, { salaryOffered: 36000, signedByCandidate: 'Wave19 Hired User', targetStage: 'Offer' });
      Solari.Store.setRolePreview('CEO');
      Solari.Store.signContractByCeo(w19Cand.id, { ceoSignedBy: 'Daryl Llorca', ceoTitle: 'Chief Executive Officer' });
      var w19UpdatedCand = (Solari.Store.getState().candidates || []).find(function (c) { return c.id === w19Cand.id; });
      var w19LinkedEmp = w19UpdatedCand && w19UpdatedCand.linkedEmployeeId
        ? (Solari.Store.getState().employees || []).find(function (e) { return e.id === w19UpdatedCand.linkedEmployeeId; })
        : null;
      var empCountAfterAuto = (Solari.Store.getState().employees || []).length;
      var idemAutoRes = Solari.Store.autoCreateEmployeeFromHiredCandidate(w19Cand.id);
      var hiredAutoOk = Boolean(w19LinkedEmp && w19LinkedEmp.email === 'wave19.hired@solaristaffing.net' && idemAutoRes && idemAutoRes.ok && idemAutoRes.created === false && (Solari.Store.getState().employees || []).length === empCountAfterAuto);

      Solari.UI.setView('emp-recruitment');
      var atsBoardOk = Boolean(document.querySelector('.ats-board') && document.querySelector('.ats-stage-pills') && document.querySelector('[data-action="open-cand-details-modal"]'));
      Solari.Views.Employees.toggleAtsCard(w19Cand.id);
      Solari.UI.renderAll();
      var atsExpandOk = Boolean(Solari.Views.Employees.getAtsUiState().expandedCards[w19Cand.id] === true);
      Solari.Store.deleteCandidate(w19Cand.id);
      Solari.Store.setRolePreview(null);

      check('Wave 19 QA (Real-time Rocket.Chat pop-up/badges, release auto-publish, Sentinel Bot alert banner, Hired auto-user provisioning & uncrowded ATS) passes',
        Boolean(relV5Ok && fabRenderedOk && popupModeOk && liveUnreadOk && liveFloatOk && sentinelAlertOk && hiredAutoOk && atsBoardOk && atsExpandOk),
        'relV5=' + relV5Ok + ',fab=' + fabRenderedOk + ',popup=' + popupModeOk + ',unread=' + liveUnreadOk + ',float=' + liveFloatOk + ',sentinel=' + sentinelAlertOk + ',hiredAuto=' + hiredAutoOk + ',atsBoard=' + atsBoardOk + ',atsExpand=' + atsExpandOk);

      // Wave 20 checks: Updated Invoice SOP/Locked Date/Invoice#, EOD Weekly + See Total, Billable Lunch & FI Training Paid Lunch,
      // WFM Per-Workflow + Custom Dates, Approvals User/Workflow + Agent Leave Access, ATS Applicant Statuses + No-CEO Hire, 40h/Wk Cap, & RC UI Fit
      var relV6Ok = Boolean((Solari.Store.getState().announcements || []).find(function (a) { return a && a.releaseId === 'rel-v6-ops-wfm-ats-rc'; }));
      var relV7Ok = Boolean((Solari.Store.getState().announcements || []).find(function (a) { return a && a.releaseId === 'rel-v7-eod-rc-favicon'; }));
      var relV8Ok = Boolean((Solari.Store.getState().announcements || []).find(function (a) { return a && a.releaseId === 'rel-v8-eod-monfri-stipend-rc'; }));
      var relV9Ok = Boolean((Solari.Store.getState().announcements || []).find(function (a) { return a && a.releaseId === 'rel-v9-sync500-apply-wo-layout'; }));
      var sopV6Ok = Boolean(
        Array.isArray(Solari.Data.INVOICING_SOP) &&
        Solari.Data.INVOICING_SOP.some(function (s) { return s.indexOf('Company Price list') !== -1; }) &&
        Solari.Data.INVOICING_SOP.some(function (s) { return s.indexOf('Preview Invoice') !== -1; })
      );
      Solari.Views.Workspace.selectWorkflow('ipermit-invoice');
      Solari.UI.setView('agent-workspace');
      var invDateLockedEl = document.getElementById('ws-inv-date');
      var refRowEl = document.querySelector('.mc-ref-row');
      var invFormLayoutOk = Boolean(
        invDateLockedEl && invDateLockedEl.hasAttribute('readonly') &&
        refRowEl && refRowEl.querySelector('#ws-inv-job') && refRowEl.querySelector('#ws-inv-qb')
      );
      Solari.Views.Workspace.exitMission();

      var eodV6 = Solari.Views.Reporting.buildEodReport(Solari.Store.getState());
      var wkMonDay = eodV6 && eodV6.weekStartKey ? new Date(eodV6.weekStartKey + 'T12:00:00Z').getUTCDay() : -1;
      var wkFriDay = eodV6 && eodV6.weekEndKey ? new Date(eodV6.weekEndKey + 'T12:00:00Z').getUTCDay() : -1;
      var eodWeeklyOk = Boolean(
        eodV6 &&
        eodV6.seeTotalUrl && eodV6.seeTotalUrl.indexOf('/api/public/invoicing-daily') !== -1 &&
        eodV6.seeTotalUrl.indexOf('tz=') !== -1 &&
        wkMonDay === 1 && wkFriDay === 5 &&
        Array.isArray(eodV6.weeklyDailyRows) && eodV6.weeklyDailyRows.length >= 5 &&
        eodV6.weeklyDailyRows.every(function (wd) { return wd.seeTotalDayUrl && wd.seeTotalDayUrl.indexOf('?date=') !== -1 && wd.seeTotalDayUrl.indexOf('&tz=') !== -1; }) &&
        eodV6.htmlBody.indexOf('TOTAL INVOICED') !== -1 &&
        eodV6.htmlBody.indexOf('AHT') !== -1 &&
        eodV6.htmlBody.indexOf('Itemized Running Weekly Summary') !== -1 &&
        eodV6.htmlBody.indexOf('Week of ') !== -1 &&
        eodV6.htmlBody.indexOf('See Total Itemized') !== -1 &&
        eodV6.htmlBody.indexOf('See Total Daily Itemized Invoices') !== -1 &&
        eodV6.htmlBody.indexOf('All Days ↗') === -1
      );
      var topbarMenuPaidLunchOk = Boolean(document.querySelector('#topbar-tc-menu [data-mode="lunch-60-paid"]'));

      var fiEmp = Solari.Store.getActiveEmployee();
      var fiSh = Solari.Store.clockIn(fiEmp.id, { projectId: 'ipermit-final-inspection', billable: true, loginStatus: 'Training' });
      var fiBrk = Solari.Store.startBreak(fiEmp.id, 'lunch-60', 'break-button');
      if (fiSh && fiBrk) {
        fiBrk.startMs = Solari.Time.now() - 3600000;
        fiSh.clockInMs = Solari.Time.now() - 7200000;
        fiSh.segments[0].startMs = fiSh.clockInMs;
      }
      Solari.Store.endBreak(fiEmp.id);
      var fiMetrics = fiSh ? Solari.Time.getShiftMetrics(fiSh, Solari.Time.now()) : null;
      Solari.Store.clockOut(fiEmp.id);
      var fiPaidLunchOk = Boolean(fiBrk && fiBrk.paid === true && fiMetrics && fiMetrics.unpaidBreakMs === 0 && fiMetrics.paidBreakMs >= 3590000);

      Solari.UI.setView('wfm-timesheets');
      var tsWfSelOk = Boolean(document.getElementById('wfm-ts-workflow') && !document.getElementById('wfm-ts-cadence'));
      Solari.Views.WFM.setPayPeriod('custom');
      Solari.UI.renderAll();
      var tsCustomDateOk = Boolean(document.getElementById('wfm-ts-custom-start') && document.getElementById('wfm-ts-custom-end'));
      Solari.Views.WFM.setPayPeriod('all');

      Solari.Store.setRolePreview('Agent');
      var agentLeaveAllowedOk = Solari.UI.isViewAllowed('approval-leave') === true;
      Solari.Store.setRolePreview('Manager');
      Solari.UI.setView('approval-timesheets');
      var appBillFiltersOk = Boolean(document.getElementById('app-billable-emp') && document.getElementById('app-billable-workflow'));

      var w20Cand = Solari.Store.addCandidate({ name: 'Wave20 Status Cand', email: 'w20@solaristaffing.net', stage: 'Applied', score: '92%' });
      var w20AppSt = Solari.Store.setCandidateApplicantStatus(w20Cand.id, 'Reprofiled');
      Solari.UI.setView('emp-recruitment');
      var w20RecHtml = document.getElementById('main-content').innerHTML;
      var atsStatusesOk = Boolean(w20AppSt.ok && w20AppSt.applicantStatus === 'Reprofiled' && w20RecHtml.indexOf('No Show') !== -1 && w20RecHtml.indexOf('Rejected') !== -1 && w20RecHtml.indexOf('Reprofiled') !== -1 && w20RecHtml.indexOf('Accepted') !== -1);
      Solari.Store.deleteCandidate(w20Cand.id);
      Solari.Store.setRolePreview(null);

      // 40h/week per-employee cap test (two 36h weeks in same month = 72h actual, 0 excess!)
      var w20EmpCap = Solari.Store.addEmployee({ firstName: 'Weekly', lastName: 'CapTester', email: 'wkcap@solaristaffing.net', role: 'Agent' });
      [
        { d: '2027-03-01', h: 8 }, { d: '2027-03-02', h: 8 }, { d: '2027-03-03', h: 8 }, { d: '2027-03-04', h: 8 }, { d: '2027-03-05', h: 4 },
        { d: '2027-03-08', h: 8 }, { d: '2027-03-09', h: 8 }, { d: '2027-03-10', h: 8 }, { d: '2027-03-11', h: 8 }, { d: '2027-03-12', h: 4 }
      ].forEach(function (w20Day) {
        var t0 = Solari.Time.zonedDateTimeToMs(w20Day.d, '08:00', 'America/New_York');
        Solari.Store.addManualShift(w20EmpCap.id, { clockInMs: t0, clockOutMs: t0 + w20Day.h * 3600000, unpaidBreakMinutes: 0, projectId: 'ipermit-invoice', billable: true });
      });
      var marInv = Solari.Views.Clients.computeMonthlyInvoiceData(Solari.Store.getState(), '2027-03', 'iPermit');
      var w20CapRow = marInv.empCaps.find(function (u) { return u.employeeId === w20EmpCap.id; });
      var weekly40CapOk = Boolean(w20CapRow && Math.abs(w20CapRow.actualHours - 72) < 0.01 && Math.abs(w20CapRow.excessHours) < 0.01 && Math.abs(w20CapRow.authorizedHours - 72) < 0.01 && w20CapRow.weeksWorked === 2);

      Solari.Store.setRocketChatConfig({ enabled: true, workspaceUrl: 'https://chat.solaristaffing.net', defaultPath: 'home', compactLayout: false });
      Solari.UI.setView('emp-chat');
      var rcSteadyOk = document.body.classList.contains('view-emp-chat-locked');
      var legacySuppressedOk = Solari.UI.showMentionFloat({ id: 'legacy-slack-float-test', channel: 'Team Chat Mention', fromName: 'Slack Bot', message: 'Legacy ping' }) === false;
      Solari.UI.handleRocketChatPostMessage({ origin: 'https://chat.solaristaffing.net', data: { eventName: 'notification', data: { title: 'RC Float', text: 'Styled notice', payload: { _id: 'w20rc1', name: 'general' } } } });
      var rcFloatStyleOk = Boolean(document.querySelector('[data-float-notif-id="rc-live-w20rc1"].is-rc-float'));
      Solari.UI.dismissMentionFloat('rc-live-w20rc1');
      Solari.Store.setRocketChatConfig({ enabled: false, workspaceUrl: '', defaultPath: 'home', compactLayout: false });
      Solari.UI.openModal('Wide EOD Test', '<div>Body</div>', { wide: true });
      var modalWideOk = Boolean(document.querySelector('.modal.modal-wide'));
      Solari.UI.closeModal();
      Solari.UI.setView('home');
      var brandImgOnlyOk = Boolean(document.querySelector('.brand-logo-full') && !document.querySelector('.brand .brand-text'));

      // Stipend persistence + clickable Signed Contract attachment check
      var w20StipCand = Solari.Store.addCandidate({ name: 'Wave20 Stipend Test', email: 'w20.stipend@solaristaffing.net', stage: 'Applied', score: '95%' });
      Solari.Store.saveCandidateContract(w20StipCand.id, { salaryOffered: 30000, internetStipendAmount: 2000, includeInternetStipend: true, signedByCandidate: 'Wave20 Stipend Test', targetStage: 'Offer' });
      var w20DraftStip = Solari.Store.getHiredCandidateOnboardDraft(w20StipCand.id);
      var w20StipRes = Solari.Store.autoCreateEmployeeFromHiredCandidate(w20StipCand.id);
      var w20StipEmp = w20StipRes && w20StipRes.employee ? w20StipRes.employee : null;
      var w20SignedAtt = w20StipEmp && Array.isArray(w20StipEmp.requirementAttachments)
        ? w20StipEmp.requirementAttachments.find(function (a) { return a && a.category === 'Signed Contract'; })
        : null;
      Solari.Store.updateEmployeeCompensation(w20StipEmp.id, { monthlyCompensation: 32000, internetStipendAmount: 2500 });
      var w20EmpStipOk = Boolean(
        w20DraftStip && w20DraftStip.internetStipendAmount === 2000 &&
        w20StipEmp && w20StipEmp.monthlyCompensation === 32000 && w20StipEmp.internetStipendAmount === 2500 &&
        w20SignedAtt && w20SignedAtt.candidateId === w20StipCand.id
      );
      Solari.Store.deleteCandidate(w20StipCand.id);

      // Requisition openings decrement on Hired, Public Apply link + Workflow-based Work Order draft checks
      Solari.Store.setRolePreview('Manager');
      var w20Req = Solari.Store.addRequisition({ title: 'Wave20 Auto Openings Role', client: 'iPermit', openings: 1, skillset: 'Non-Voice', salaryOffered: 32000 });
      var w20ReqCand = w20Req ? Solari.Store.addCandidate({ name: 'Wave20 Hire Opening', email: 'w20.open@solaristaffing.net', reqId: w20Req.id, stage: 'Offer', resumeName: 'resume.pdf' }) : null;
      if (w20ReqCand) Solari.Store.saveCandidateContract(w20ReqCand.id, { salaryOffered: 32000, signedByCandidate: 'Wave20 Hire Opening' });
      var w20HireMove = w20ReqCand ? Solari.Store.moveCandidateStage(w20ReqCand.id, 'Hired') : null;
      var w20ReqAfter = w20Req ? (Solari.Store.getState().requisitions || []).find(function (r) { return r && r.id === w20Req.id; }) : null;
      Solari.UI.setView('emp-recruitment');
      var w20RecHtml2 = document.getElementById('main-content').innerHTML;
      var w20ReqOpeningsOk = Boolean(
        w20HireMove && w20HireMove.ok &&
        w20ReqAfter && w20ReqAfter.hiredCount === 1 && w20ReqAfter.remainingOpenings === 0 && w20ReqAfter.status === 'Closed' &&
        w20RecHtml2.indexOf('/apply?req=') !== -1 && w20RecHtml2.indexOf('copy-req-apply-link') !== -1
      );
      if (w20ReqCand) Solari.Store.deleteCandidate(w20ReqCand.id);
      if (w20Req && w20Req.announcementId) Solari.Store.deleteAnnouncement(w20Req.announcementId);
      if (w20Req) Solari.Store.deleteRequisition(w20Req.id);
      Solari.Store.setRolePreview(null);

      var w20WoDraft = Solari.Store.buildWorkorderDraftFromWorkflow ? Solari.Store.buildWorkorderDraftFromWorkflow('ipermit-invoice') : null;
      var w20WoFromWfOk = Boolean(
        w20WoDraft && w20WoDraft.clientName === 'iPermit' &&
        w20WoDraft.workflowName && w20WoDraft.ftes >= 1 &&
        w20WoDraft.rate > 0 && Array.isArray(w20WoDraft.kpis) && w20WoDraft.kpis.length >= 3
      );

      Solari.Store.setRolePreview('Admin');
      var w20NotifEmpId = (Solari.Store.getActiveEmployee() && Solari.Store.getActiveEmployee().id) || 'emp-1';
      Solari.Store.getState().notifications.unshift(
        { id: 'notif-w20-legacy', employeeId: w20NotifEmpId, employeeName: 'Legacy Alert', channel: 'Rocket.Chat', title: 'Sentinel Watch', message: 'Legacy alert payload', dateKey: '2026-12-08', at: 1796354617203, read: false },
        { id: 'notif-w20-notime', employeeId: w20NotifEmpId, employeeName: 'NoTime Alert', channel: 'Rocket.Chat', title: 'Sentinel Watch', message: 'Missing ts', dateKey: '2026-12-08', read: false }
      );
      var w20NotifHtml = (Solari.Views && Solari.Views.Admin && Solari.Views.Admin.renderNotifications)
        ? Solari.Views.Admin.renderNotifications(Solari.Store.getState())
        : '';
      Solari.Store.setRolePreview(null);
      Solari.Store.getState().notifications = (Solari.Store.getState().notifications || []).filter(function (n) {
        return n && n.id !== 'notif-w20-legacy' && n.id !== 'notif-w20-notime';
      });
      var w20NotifSafeOk = Boolean(
        Solari.Time.formatTimeInZone(undefined, 'America/New_York', true) === '—' &&
        Solari.Time.formatTimeInZone('invalid', 'America/New_York', true) === '—' &&
        w20NotifHtml.indexOf('Legacy Alert') !== -1 &&
        w20NotifHtml.indexOf('NoTime Alert') !== -1
      );
      var w20EodCfg = Solari.Store.getEodReportConfig();
      var w20EodRecipOk = Boolean(
        w20EodCfg && Number(w20EodCfg.recipientsVersion || 0) >= 2 &&
        Array.isArray(w20EodCfg.recipients) &&
        w20EodCfg.recipients.indexOf('jjacoby@ipermitusa.com') !== -1 &&
        w20EodCfg.recipients.indexOf('kjacoby@ipermitusa.com') !== -1
      );

      check('Wave 20 QA (EOD Mon-Fri/See Total/Recipients, Sentinel Safe Time, Stipend & Contract, Requisition Openings/Apply Portal, Workflow WO, ATS, 40h Cap, Docked RC & Branding) passes',
        Boolean(relV6Ok && relV7Ok && relV8Ok && relV9Ok && sopV6Ok && invFormLayoutOk && eodWeeklyOk && topbarMenuPaidLunchOk && fiPaidLunchOk && tsWfSelOk && tsCustomDateOk && agentLeaveAllowedOk && appBillFiltersOk && atsStatusesOk && weekly40CapOk && rcSteadyOk && legacySuppressedOk && rcFloatStyleOk && modalWideOk && brandImgOnlyOk && w20EmpStipOk && w20ReqOpeningsOk && w20WoFromWfOk && w20NotifSafeOk && w20EodRecipOk),
        'eodWk=' + eodWeeklyOk + ',lunch=' + topbarMenuPaidLunchOk + ',fi=' + fiPaidLunchOk + ',ts=' + (tsWfSelOk && tsCustomDateOk) + ',app=' + (agentLeaveAllowedOk && appBillFiltersOk) + ',atsSt=' + atsStatusesOk + ',cap=' + weekly40CapOk + ',rc=' + (rcSteadyOk && legacySuppressedOk && rcFloatStyleOk && modalWideOk && brandImgOnlyOk) + ',reqOpen=' + w20ReqOpeningsOk);

      // Wave 21 checks: FI02 Simulation completely removed from QA workspace & navigation
      var simRemoved21 = Boolean(
        !Solari.Fi02Engine &&
        !Solari.Views.FiSimulator &&
        !document.querySelector('[data-view="fi-simulator"]')
      );
      check('Wave 21 QA (FI02 Simulation module and nav completely removed without dead references) passes',
        simRemoved21,
        'removed=' + simRemoved21);

      // Wave 22 checks: US Browser removed from Agent Workspace while store seat validation remains safe
      Solari.Store.setRolePreview('Admin');
      var badUs1 = Solari.Store.setUsPortalBrowserConfig({ enabled: true, browserUrl: 'javascript:alert(1)' });
      var badUs2 = Solari.Store.setUsPortalBrowserConfig({ enabled: true, browserUrl: 'http://bad' });
      var goodUs = Solari.Store.setUsPortalBrowserConfig({
        enabled: true,
        browserUrl: 'https://browser.solaristaffing.net/',
        regionLabel: 'US-West · San Jose, CA'
      });
      var urlValidation22 = Boolean(
        badUs1 && !badUs1.ok &&
        badUs2 && !badUs2.ok &&
        goodUs && goodUs.ok &&
        Solari.Store.isUsPortalBrowserActive()
      );
      Solari.Views.Workspace.selectWorkflow('ipermit-final-inspection');
      Solari.UI.setView('agent-workspace');
      var fiWsUsHtml = document.getElementById('main-content').innerHTML;
      var usRemovedFromWs22 = Boolean(
        Solari.Views.Workspace.getRightMode() === 'airtable' &&
        fiWsUsHtml.indexOf('id="mc-us-browser-iframe"') === -1 &&
        fiWsUsHtml.indexOf('data-action="ws-mc-view-us-browser"') === -1 &&
        fiWsUsHtml.indexOf('https://ipermitpro.com') !== -1
      );
      Solari.Store.setUsPortalBrowserConfig({
        enabled: true,
        browserUrl: 'https://us-browser.solaristaffing.net',
        seatUrls: {
          'emp-qa-fi-1': 'https://us1.solaristaffing.net',
          'emp-qa-fi-2': 'https://us5.solaristaffing.net'
        },
        seatPool: ['https://us1.solaristaffing.net', 'https://us5.solaristaffing.net']
      });
      var rSeat1 = Solari.Store.resolveUsBrowserUrlForEmployee({ id: 'emp-qa-fi-1', name: 'Agent 1' });
      var rSeat2 = Solari.Store.resolveUsBrowserUrlForEmployee({ id: 'emp-qa-fi-2', name: 'Agent 2' });
      var seatIsolationOk22 = Boolean(
        rSeat1 && rSeat1.url === 'https://us1.solaristaffing.net' &&
        rSeat2 && rSeat2.url === 'https://us5.solaristaffing.net'
      );
      Solari.Views.Workspace.exitMission();
      Solari.Store.setUsPortalBrowserConfig({ enabled: false, browserUrl: '', seatUrls: {}, seatPool: [] });
      Solari.Store.setRolePreview(null);

      check('Wave 22 QA (US Browser removed from Agent Workspace cleanly & iPermit Pro updated to ipermitpro.com) passes',
        Boolean(urlValidation22 && usRemovedFromWs22 && seatIsolationOk22),
        'val=' + urlValidation22 + ',usRemoved=' + usRemovedFromWs22 + ',seats=' + seatIsolationOk22);

      // Wave 23 checks: Recruitment Hub One-Window 5-Stage Pipeline + Details Pop-up Modal + Home Active-Only Presence Filter
      Solari.Store.setRolePreview('CEO');
      var w23Req = (Solari.Store.getState().requisitions || [])[0];
      var w23Cand = Solari.Store.addCandidate({
        name: 'Wave23 Modal Applicant',
        email: 'wave23@solaristaffing.net',
        phone: '+63 917 555 0123',
        reqId: w23Req ? w23Req.id : '',
        stage: 'Offer',
        score: '95%'
      });
      Solari.UI.setView('emp-recruitment');
      var atsColsCount23 = document.querySelectorAll('.ats-board .ats-col').length;
      var atsDetailsBtn23 = w23Cand ? document.querySelector('.ats-details-link[data-action="open-cand-details-modal"][data-cand-id="' + w23Cand.id + '"]') : null;
      var candModalHtml23 = w23Cand ? Solari.Views.Employees.renderCandidateDetailsModalHtml(w23Cand.id, Solari.Store.getState()) : '';
      var recModalOk23 = Boolean(
        atsColsCount23 === 5 &&
        atsDetailsBtn23 &&
        candModalHtml23.indexOf('data-ats-detail-modal-cand-id="' + w23Cand.id + '"') !== -1 &&
        candModalHtml23.indexOf('+63 917 555 0123') !== -1
      );
      if (w23Cand) Solari.Store.deleteCandidate(w23Cand.id);

      var st23 = Solari.Store.getState();
      var w23TermEmp = {
        id: 'emp-w23-term',
        employeeId: 'SOL-T23',
        name: 'Wave23 Terminated Staff',
        roles: ['Agent'],
        role: 'Agent',
        status: 'Terminated',
        location: 'Manila',
        country: 'Philippines'
      };
      var w23SuspEmp = {
        id: 'emp-w23-susp',
        employeeId: 'SOL-S23',
        name: 'Wave23 Suspended Staff',
        roles: ['Agent'],
        role: 'Agent',
        status: 'Suspended',
        location: 'Manila',
        country: 'Philippines'
      };
      var w23OnlineEmp = {
        id: 'emp-w23-online',
        employeeId: 'SOL-ON23',
        name: 'Wave23 Online Active',
        roles: ['Agent'],
        role: 'Agent',
        status: 'Active',
        location: 'Manila',
        country: 'Philippines'
      };
      var w23OfflineEmp = {
        id: 'emp-w23-offline',
        employeeId: 'SOL-OF23',
        name: 'Wave23 Offline Active',
        roles: ['Agent'],
        role: 'Agent',
        status: 'Active',
        location: 'Manila',
        country: 'Philippines'
      };
      st23.employees.push(w23TermEmp, w23SuspEmp, w23OnlineEmp, w23OfflineEmp);
      var w23OnlineProj = (st23.projects || [])[0];
      Solari.Store.clockIn(w23OnlineEmp.id, { projectId: w23OnlineProj ? w23OnlineProj.id : '', billable: false });

      Solari.Views.Home.setPresenceFilter('all');
      var homeAllHtml23 = Solari.Views.Home.render(Solari.Store.getState());
      var inactiveHiddenAll23 = (
        homeAllHtml23.indexOf('Wave23 Terminated Staff') === -1 &&
        homeAllHtml23.indexOf('Wave23 Suspended Staff') === -1 &&
        homeAllHtml23.indexOf('Wave23 Online Active') !== -1 &&
        homeAllHtml23.indexOf('Wave23 Offline Active') !== -1 &&
        homeAllHtml23.indexOf('id="home-presence-filters"') !== -1
      );
      Solari.Views.Home.setPresenceFilter('online');
      var homeOnlineHtml23 = Solari.Views.Home.render(Solari.Store.getState());
      var onlineFilterOk23 = (
        homeOnlineHtml23.indexOf('Wave23 Online Active') !== -1 &&
        homeOnlineHtml23.indexOf('Wave23 Offline Active') === -1 &&
        homeOnlineHtml23.indexOf('Wave23 Terminated Staff') === -1 &&
        homeOnlineHtml23.indexOf('Wave23 Suspended Staff') === -1 &&
        homeOnlineHtml23.indexOf('>Off Shift<') === -1
      );
      Solari.Views.Home.setPresenceFilter('offline');
      var homeOfflineHtml23 = Solari.Views.Home.render(Solari.Store.getState());
      var offlineFilterOk23 = (
        homeOfflineHtml23.indexOf('Wave23 Offline Active') !== -1 &&
        homeOfflineHtml23.indexOf('Wave23 Online Active') === -1 &&
        homeOfflineHtml23.indexOf('Wave23 Terminated Staff') === -1 &&
        homeOfflineHtml23.indexOf('Wave23 Suspended Staff') === -1
      );

      Solari.Store.clockOut(w23OnlineEmp.id);
      st23.employees = st23.employees.filter(function (e) {
        return e.id !== w23TermEmp.id && e.id !== w23SuspEmp.id && e.id !== w23OnlineEmp.id && e.id !== w23OfflineEmp.id;
      });
      Solari.Views.Home.setPresenceFilter('all');
      Solari.Store.setRolePreview(null);

      check('Wave 23 QA (Recruitment 5-Stage One-Window + Details Modal & Home Active-Only Presence Filter) passes',
        Boolean(recModalOk23 && inactiveHiddenAll23 && onlineFilterOk23 && offlineFilterOk23),
        'recModal=' + recModalOk23 + ',cols=' + atsColsCount23 + ',hideInactive=' + inactiveHiddenAll23 + ',online=' + onlineFilterOk23 + ',offline=' + offlineFilterOk23);

      // Wave 24 checks: Client Tools Quick Links (Left Panel Category under FI02 Simulation, By Client -> Workflow from SOPs, Interactive Filters & CRUD)
      var navListEl24 = document.querySelector('.nav-list');
      var navItems24 = navListEl24 ? Array.prototype.slice.call(navListEl24.children) : [];
      var fiIdx24 = navItems24.findIndex(function (el) { return el.dataset && el.dataset.view === 'fi-simulator'; });
      var ctGroupIdx24 = navItems24.findIndex(function (el) { return el.dataset && el.dataset.navGroup === 'client-tools'; });
      var ctNavIdx24 = navItems24.findIndex(function (el) { return el.dataset && el.dataset.view === 'client-tools'; });
      var sidebarOrderOk24 = Boolean(ctGroupIdx24 !== -1 && ctNavIdx24 > ctGroupIdx24 && fiIdx24 === -1);

      Solari.Store.setRolePreview('Admin');
      Solari.Views.ClientTools.resetFilters();
      Solari.UI.setView('client-tools');
      var ctHtml24 = document.getElementById('main-content').innerHTML;
      var workflowsOk24 = Boolean(
        ctHtml24.indexOf('Final Inspection') !== -1 &&
        ctHtml24.indexOf('Invoice') !== -1 &&
        ctHtml24.indexOf('Permit Application') !== -1 &&
        ctHtml24.indexOf('Auditing') !== -1 &&
        ctHtml24.indexOf('Mailing') !== -1 &&
        ctHtml24.indexOf('Shared / Internal') !== -1 &&
        ctHtml24.indexOf('iPermit Pro Portal') !== -1 &&
        ctHtml24.indexOf('QuickBooks Online') !== -1
      );

      Solari.Views.ClientTools.setClient('iPermit');
      Solari.Views.ClientTools.setWorkflow('Invoice');
      Solari.Views.ClientTools.setSearch('QuickBooks');
      Solari.Views.ClientTools.toggleSop('iPermit::Invoice');
      Solari.UI.renderAll();
      var ctFilteredHtml24 = document.getElementById('main-content').innerHTML;
      var interactiveFilterOk24 = Boolean(
        ctFilteredHtml24.indexOf('QuickBooks Online') !== -1 &&
        ctFilteredHtml24.indexOf('Airtable Codebook') === -1 &&
        ctFilteredHtml24.indexOf('Hide SOP Steps') !== -1 &&
        document.querySelector('[data-ct-group="iPermit::Invoice"] .ct-sop-drawer:not([hidden])')
      );

      var wasPinned24 = Solari.Views.ClientTools.togglePin('ct-inv-qbo-cust');
      Solari.Views.ClientTools.resetFilters();
      Solari.UI.renderAll();
      var pinOk24 = Boolean(wasPinned24 && document.querySelector('.ct-pinned-strip') && Solari.Views.ClientTools.isPinned('ct-inv-qbo-cust'));
      Solari.Views.ClientTools.togglePin('ct-inv-qbo-cust');

      var addedTool24 = Solari.Store.addClientTool({
        client: 'iPermit',
        workflow: 'Invoice',
        workflowId: 'ipermit-invoice',
        name: 'Wave24 Tax Lookup',
        url: 'https://tax.example.org/lookup',
        tag: 'Tax',
        sopStep: 'SOP Step 6'
      });
      var updTool24 = addedTool24.ok
        ? Solari.Store.updateClientTool(addedTool24.tool.id, { name: 'Wave24 Tax Lookup v2' })
        : { ok: false };
      var delTool24 = addedTool24.ok ? Solari.Store.deleteClientTool(addedTool24.tool.id) : { ok: false };
      var crudOk24 = Boolean(addedTool24.ok && updTool24.ok && updTool24.tool.name === 'Wave24 Tax Lookup v2' && delTool24.ok);

      Solari.UI.setView('home');
      var homeCtHtml24 = document.getElementById('main-content').innerHTML;
      var homeJumpOk24 = homeCtHtml24.indexOf('data-view-jump="client-tools"') === -1 && homeCtHtml24.indexOf('home-approved-ts-section') !== -1;

      Solari.Views.ClientTools.resetFilters();
      Solari.Store.setRolePreview(null);

      check('Wave 24 QA (Client Tools Quick Links Left Panel under FI02 Simulation, By Client/Workflow SOP Grouping, Interactive Filters, Pin & CRUD) passes',
        Boolean(sidebarOrderOk24 && workflowsOk24 && interactiveFilterOk24 && pinOk24 && crudOk24 && homeJumpOk24),
        'nav=' + sidebarOrderOk24 + ',wfs=' + workflowsOk24 + ',filter=' + interactiveFilterOk24 + ',pin=' + pinOk24 + ',crud=' + crudOk24 + ',home=' + homeJumpOk24);

      // Wave 25 checks: Automatic ERP Releases Sync (v12–v14 present, only latest release pinned, non-release pinned preserved, newest-first sort)
      Solari.Store.setRolePreview('Admin');
      var anns25 = Solari.Store.getState().announcements || [];
      var relEntries25 = anns25.filter(function (a) { return a && a.category === 'ERP Releases'; });
      var pinnedRels25 = relEntries25.filter(function (a) { return Boolean(a.pinned); });
      var hasV12_25 = relEntries25.some(function (a) { return a.releaseId === 'rel-v12-isolated-us-seats'; });
      var hasV13_25 = relEntries25.some(function (a) { return a.releaseId === 'rel-v13-ats-modal-home-filter-rc-names'; });
      var hasV14_25 = relEntries25.some(function (a) { return a.releaseId === 'rel-v14-client-tools-auto-releases'; });
      var latestCat25 = (Solari.Data && Array.isArray(Solari.Data.ERP_RELEASE_CATALOG) && Solari.Data.ERP_RELEASE_CATALOG.length)
        ? Solari.Data.ERP_RELEASE_CATALOG[Solari.Data.ERP_RELEASE_CATALOG.length - 1]
        : { id: 'ann-rel-v15' };
      var onlyLatestPinned25 = Boolean(pinnedRels25.length === 1 && pinnedRels25[0].id === latestCat25.id);

      anns25.unshift({
        id: 'ann-gen-pin-w25',
        category: 'General Announcement',
        title: 'Wave25 General Pinned Memo',
        body: 'General memo stays pinned',
        dateKey: '2026-12-08',
        pinned: true,
        updatedAt: Date.UTC(2026, 11, 8, 5, 0, 0)
      });
      Solari.Store.replaceState(Solari.Store.getState());
      var afterSync25 = Solari.Store.getState().announcements || [];
      var genStillPinned25 = Boolean((afterSync25.find(function (a) { return a && a.id === 'ann-gen-pin-w25'; }) || {}).pinned);
      Solari.Views.Home.setAnnouncementBoard('ERP Releases');
      var homeRelHtml25 = Solari.Views.Home.render(Solari.Store.getState());
      var i14_25 = homeRelHtml25.indexOf('Release v14');
      var i13_25 = homeRelHtml25.indexOf('Release v13');
      var i12_25 = homeRelHtml25.indexOf('Release v12');
      var orderOk25 = Boolean(i14_25 !== -1 && i13_25 !== -1 && i12_25 !== -1 && i14_25 < i13_25 && i13_25 < i12_25);
      Solari.Store.getState().announcements = afterSync25.filter(function (a) { return a && a.id !== 'ann-gen-pin-w25'; });
      Solari.Views.Home.setAnnouncementBoard('All');
      Solari.Store.setRolePreview(null);

      check('Wave 25 QA (ERP Releases Auto-Sync v12–v14, Single Latest Release Pin & Newest-First Sort) passes',
        Boolean(hasV12_25 && hasV13_25 && hasV14_25 && onlyLatestPinned25 && genStillPinned25 && orderOk25),
        'v12=' + hasV12_25 + ',v13=' + hasV13_25 + ',v14=' + hasV14_25 + ',onlyLatestPin=' + onlyLatestPinned25 + ',genPin=' + genStillPinned25 + ',order=' + orderOk25);

      // Wave 26 checks: Manager shift mutations mark shift dirty (updatedAt increments) for cloud D1 persistence
      Solari.Store.setRolePreview('Manager');
      var w26BaseIn = Date.now() - 4 * 3600000;
      var w26Sh = Solari.Store.addManualShift('emp-maya', {
        clockInMs: w26BaseIn,
        clockOutMs: w26BaseIn + 3 * 3600000,
        projectId: 'ipermit-invoice',
        billable: true,
        note: 'Wave26 seed shift'
      });
      var ts0_26 = Number(w26Sh && w26Sh.updatedAt) || 0;
      w26Sh.updatedAt = ts0_26 - 5000;
      var upd26 = Solari.Store.updateShift(w26Sh.id, {
        clockInMs: w26BaseIn,
        clockOutMs: w26BaseIn + 4 * 3600000,
        projectId: 'ipermit-invoice',
        billable: true,
        note: 'Wave26 edited shift'
      });
      var tsAfterUpdate26 = Number(w26Sh.updatedAt) || 0;
      var updDirty26 = Boolean(upd26 && upd26.ok && tsAfterUpdate26 > ts0_26 - 5000);

      w26Sh.updatedAt = tsAfterUpdate26 - 5000;
      Solari.Store.toggleShiftBillable(w26Sh.id);
      var billDirty26 = Number(w26Sh.updatedAt) > tsAfterUpdate26 - 5000;

      var tsBeforeApp26 = Number(w26Sh.updatedAt) || 0;
      w26Sh.updatedAt = tsBeforeApp26 - 5000;
      Solari.Store.setShiftApprovalStatus(w26Sh.id, 'Approved', { signOff: true });
      var appDirty26 = Number(w26Sh.updatedAt) > tsBeforeApp26 - 5000;

      var tsBeforeOv26 = Number(w26Sh.updatedAt) || 0;
      w26Sh.updatedAt = tsBeforeOv26 - 5000;
      var ov26 = Solari.Store.overrideShiftWorkflowHours(w26Sh.id, 'Invoice', 3.5, 'Wave26 QA');
      var ovDirty26 = Boolean(ov26 && ov26.ok && Number(w26Sh.updatedAt) > tsBeforeOv26 - 5000);

      Solari.Store.deleteShift(w26Sh.id);
      Solari.Store.setRolePreview(null);

      check('Wave 26 QA (Shift Edit, Billable Toggle, Approval & Workflow Override Mark Shift Dirty for Cloud Sync) passes',
        Boolean(updDirty26 && billDirty26 && appDirty26 && ovDirty26),
        'update=' + updDirty26 + ',bill=' + billDirty26 + ',approval=' + appDirty26 + ',override=' + ovDirty26);

      // Wave 27 checks: Live Status & Break monotonic updatedAt under clock skew + persisted dirty shifts + pending mutation tracking
      var w27Emp = Solari.Store.getState().employees.find(function (e) { return e && e.id === 'emp-maya'; }) || emp;
      if (Solari.Store.getOpenShift(w27Emp.id)) Solari.Store.clockOut(w27Emp.id);
      var w27Sh = Solari.Store.clockIn(w27Emp.id, { projectId: 'ipermit-final-inspection', loginStatus: 'Training' });
      var skewedTs27 = Date.now() + 60000;
      w27Sh.updatedAt = skewedTs27;
      Solari.Store.setShiftAuxState(w27Emp.id, 'lunch-60-paid', 'topbar-menu');
      var monoLunchOk27 = Boolean(w27Sh.updatedAt > skewedTs27);
      w27Sh.updatedAt = w27Sh.updatedAt + 60000;
      var skewedBeforeEnd27 = w27Sh.updatedAt;
      Solari.Store.setShiftAuxState(w27Emp.id, 'Training', 'topbar-menu');
      var monoReturnOk27 = Boolean(
        w27Sh.updatedAt > skewedBeforeEnd27 &&
        w27Sh.loginStatus === 'Training' &&
        (w27Sh.breaks || []).every(function (b) { return Boolean(b.endMs); })
      );
      var dirtyKey27 = (global.SOLARI_STORAGE_KEY || 'solari_workforce_state_v1') + ':dirty_shifts';
      var persistedRaw27 = global.localStorage ? global.localStorage.getItem(dirtyKey27) : '';
      var persistedMap27 = persistedRaw27 ? JSON.parse(persistedRaw27) : {};
      var pendingTrue27 = Boolean(Solari.Store.hasPendingCloudMutations() && Number(persistedMap27[w27Sh.id]) === w27Sh.updatedAt);
      Solari.Store.clockOut(w27Emp.id);
      Solari.Store.deleteShift(w27Sh.id);
      var tokenApiOk27 = Boolean(Solari.Auth && typeof Solari.Auth.getSessionToken === 'function' && Solari.Auth.getSessionToken({ forceRefresh: true }) && typeof Solari.Auth.getSessionToken({ forceRefresh: true }).then === 'function');
      Solari.Store.replaceState(Solari.Store.getState());
      var clearedAfterReplace27 = Boolean(!Solari.Store.hasPendingCloudMutations() && (!global.localStorage || !global.localStorage.getItem(dirtyKey27)));

      check('Wave 27 QA (Monotonic Status Timestamps Under Clock Skew, Persisted Dirty Shifts & Pending Mutation Sync State) passes',
        Boolean(monoLunchOk27 && monoReturnOk27 && pendingTrue27 && tokenApiOk27 && clearedAfterReplace27),
        'monoLunch=' + monoLunchOk27 + ',monoReturn=' + monoReturnOk27 + ',pending=' + pendingTrue27 + ',tokenApi=' + tokenApiOk27 + ',cleared=' + clearedAfterReplace27);

      // Wave 28 checks: Pacific Time Default, EOD Pacific Bucketing Despite PH Session TZ, Clock-Out-Only Banner & Clickable Business Invoice Summaries in Ledger + Reporting
      var cleanState28 = Solari.Data.createCleanState();
      var cleanTzOk28 = cleanState28.selectedTimezone === 'America/Los_Angeles';
      var eodCfg28 = Solari.Store.getEodReportConfig();
      var eodTzOk28 = eodCfg28 && eodCfg28.timezone === 'America/Los_Angeles' && eodCfg28.sendOnClockOut === true;

      var st28 = Solari.Store.getState();
      var prevTz28 = st28.selectedTimezone;
      st28.selectedTimezone = 'Asia/Manila';
      var ptLateMs28 = Solari.Time.zonedDateTimeToMs('2026-12-08', '23:15', 'America/Los_Angeles');
      var w28Inv1 = Solari.Store.addInvoicingRecord({
        jobId: '8828001',
        company: 'ACME SOLAR & ROOFING LLC',
        qbInvoiceNumber: '750001',
        date: '12/9/2026',
        status: 'Invoiced',
        completedAt: ptLateMs28,
        startedAt: ptLateMs28 - 120000,
        handlingSec: 120
      });
      var w28Inv2 = Solari.Store.addInvoicingRecord({
        jobId: '8828002',
        company: 'ACME SOLAR & ROOFING LLC',
        qbInvoiceNumber: '750002',
        date: '12/9/2026',
        status: 'On Hold',
        needsReview: true,
        reviewNote: 'Wave28 fee check',
        completedAt: ptLateMs28 + 300000,
        startedAt: ptLateMs28 + 180000,
        handlingSec: 120
      });
      var eodPt28 = Solari.Views.Reporting.buildEodReport(st28, { dateKey: '2026-12-08' });
      var eodPhNext28 = Solari.Views.Reporting.buildEodReport(st28, { dateKey: '2026-12-09' });
      var ptBucketingOk28 = Boolean(
        eodPt28.timezone === 'America/Los_Angeles' &&
        eodPt28.dayInvoices.some(function (r) { return r && r.refNumber === '8828001'; }) &&
        !eodPhNext28.dayInvoices.some(function (r) { return r && r.refNumber === '8828001'; })
      );

      Solari.Views.Workspace.selectWorkflow('ipermit-invoice');
      Solari.Views.Workspace.setRightMode('ledger');
      Solari.Views.Workspace.setBizSearch('ACME SOLAR');
      Solari.UI.setView('agent-workspace');
      Solari.UI.renderAll();
      var wsBizEl28 = document.querySelector('[data-ws-biz-report="1"]');
      var wsBizClickEl28 = wsBizEl28 ? wsBizEl28.querySelector('[data-action="open-business-summary"][data-business="ACME SOLAR & ROOFING LLC"]') : null;
      var wsLedgerOk28 = Boolean(wsBizEl28 && wsBizClickEl28);
      Solari.Views.Workspace.setBizSearch('');
      Solari.Views.Workspace.setRightMode('docked');
      Solari.Views.Workspace.exitMission();

      Solari.Views.Reporting.selectWorkflow('ipermit-invoice');
      Solari.Views.Reporting.setSubTab('overview');
      Solari.UI.setView('client-reporting');
      Solari.UI.renderAll();
      var repOvHtml28 = document.getElementById('main-content').innerHTML;
      Solari.Views.Reporting.setSubTab('businesses');
      Solari.UI.renderAll();
      var repBizHtml28 = document.getElementById('main-content').innerHTML;
      Solari.Views.Reporting.setSubTab('ledger');
      Solari.UI.renderAll();
      var repLogHtml28 = document.getElementById('main-content').innerHTML;
      Solari.Views.Reporting.selectWorkflow('All');
      Solari.Views.Reporting.setSubTab('overview');

      var bizSum28 = Solari.Views.Reporting.getBusinessInvoiceSummary(st28, 'ACME SOLAR & ROOFING LLC', { scope: 'ledger', timezone: 'America/Los_Angeles' });
      Solari.App.openBusinessInvoiceSummaryModal('ACME SOLAR & ROOFING LLC', 'ledger');
      var modalBizEl28 = document.querySelector('#modal-backdrop [data-biz-summary-modal="1"]');
      var modalHtml28 = modalBizEl28 ? modalBizEl28.innerHTML : '';
      Solari.UI.closeModal();

      var bizViewsOk28 = Boolean(
        repOvHtml28.indexOf('On Jeneza Clock-Out · Pacific Time') !== -1 &&
        repOvHtml28.indexOf('data-action="open-business-summary"') !== -1 &&
        repBizHtml28.indexOf('id="rep-biz-search"') !== -1 &&
        repBizHtml28.indexOf('ACME SOLAR &amp; ROOFING LLC') !== -1 &&
        repLogHtml28.indexOf('ACME SOLAR &amp; ROOFING LLC') !== -1 &&
        bizSum28 && bizSum28.total === 2 && bizSum28.completed === 1 && bizSum28.pending === 1 && bizSum28.flagged === 1 &&
        modalBizEl28 && modalHtml28.indexOf('8828001') !== -1 && modalHtml28.indexOf('8828002') !== -1
      );

      if (w28Inv1 && w28Inv1.ok) Solari.Store.deleteInvoicingRecord(w28Inv1.record.id);
      if (w28Inv2 && w28Inv2.ok) Solari.Store.deleteInvoicingRecord(w28Inv2.record.id);
      st28.selectedTimezone = prevTz28 || 'America/Los_Angeles';

      check('Wave 28 QA (Pacific Time Default, EOD Pacific Isolation & Clickable Business Invoice Summaries in Ledger + Reporting) passes',
        Boolean(cleanTzOk28 && eodTzOk28 && ptBucketingOk28 && wsLedgerOk28 && bizViewsOk28),
        'cleanTz=' + cleanTzOk28 + ',eodTz=' + eodTzOk28 + ',ptBucket=' + ptBucketingOk28 + ',wsLedger=' + wsLedgerOk28 + ',bizViews=' + bizViewsOk28);

      // Wave 29 QA: Separate Sign-In/Sign-Up mount nodes & pre-sync 403 guard
      var signInMountEl29 = document.getElementById('clerk-signin-mount');
      var signUpMountEl29 = document.getElementById('clerk-signup-mount');
      var mountsOk29 = Boolean(signInMountEl29 && signUpMountEl29 && signInMountEl29 !== signUpMountEl29);

      var syncGateOk29 = false;
      if (Solari.Store && typeof Solari.Store.configureCloudSync === 'function' &&
          typeof Solari.Store.isCloudUserSynced === 'function' &&
          typeof Solari.Store.resetCloudSyncSession === 'function') {
        Solari.Store.configureCloudSync({
          getToken: function () { return Promise.resolve('qa-tok'); },
          profile: { email: 'qa-new@solaristaffing.com' },
          deferRealtime: true
        });
        var deferredBeforeSync = !Solari.Store.isCloudUserSynced();
        var prevReqAuth29 = global.SOLARI_REQUIRE_AUTH;
        global.SOLARI_REQUIRE_AUTH = true;
        var rtAllowedPreSync = Solari.ChatRealtime && Solari.ChatRealtime.isRealtimeAllowed
          ? Solari.ChatRealtime.isRealtimeAllowed()
          : true;
        var prevClerkCfg29 = global.SOLARI_CLERK_CONFIG;
        var prevApiBase29 = global.SOLARI_API_BASE_URL;
        global.SOLARI_API_BASE_URL = '';
        global.SOLARI_CLERK_CONFIG = { apiBaseUrl: 'https://api.solaristaffing.net/' };
        var apiBaseOk29 = Solari.ChatRealtime && Solari.ChatRealtime.getApiBase &&
          Solari.ChatRealtime.getApiBase() === 'https://api.solaristaffing.net';
        global.SOLARI_API_BASE_URL = prevApiBase29;
        global.SOLARI_CLERK_CONFIG = prevClerkCfg29;
        global.SOLARI_REQUIRE_AUTH = prevReqAuth29;
        Solari.Store.resetCloudSyncSession();
        syncGateOk29 = Boolean(deferredBeforeSync && !rtAllowedPreSync && apiBaseOk29 && !Solari.Store.isCloudUserSynced());
      }

      check('Wave 29 QA (Separate Clerk Sign-Up Mount & Pre-Sync ChatRealtime 403 Guard) passes',
        Boolean(mountsOk29 && syncGateOk29),
        'mounts=' + mountsOk29 + ',syncGate=' + syncGateOk29);

      // Wave 30 QA: Overbreak/Overlunch Red Highlight, Failed Status #systemlogs Audit, Timesheet Details Modal, Company Breakdown Perf, EOD Subject & Weekly Filter, Avg Invoices/Hr + AHT
      var st30 = Solari.Store.getState();
      var emp30 = Solari.Store.getActiveEmployee() || st30.employees[0];
      if (Solari.Store.getOpenShift(emp30.id)) {
        Solari.Store.clockOut(emp30.id);
      }
      Solari.Store.clockIn(emp30.id, { projectId: 'ipermit-permit-application', billable: true, loginStatus: 'Work' });
      var sh30 = Solari.Store.getOpenShift(emp30.id);
      var brk30 = Solari.Store.startBreak(emp30.id, 'lunch-60', 'topbar-menu');
      if (brk30) {
        brk30.startMs = Solari.Time.now() - (75 * 60000);
      }
      var overInfo30 = brk30 && Solari.Time.getBreakOvertimeInfo ? Solari.Time.getBreakOvertimeInfo(brk30, Solari.Time.now()) : null;
      Solari.Store.switchSegment(emp30.id, { projectId: 'ipermit-auditing', billable: true, note: 'Wave 30 segment switch' });
      Solari.Views.Home.setPresenceFilter('all');
      Solari.UI.setView('home');
      Solari.UI.renderAll();
      var homeHtml30 = document.getElementById('main-content').innerHTML;
      Solari.UI.setView('wfm-timeclock');
      Solari.UI.renderAll();
      var wfmTcHtml30 = document.getElementById('main-content').innerHTML;
      var overBreakOk30 = Boolean(
        overInfo30 && overInfo30.isOver && overInfo30.label === 'Overlunch' &&
        homeHtml30.indexOf('row-overbreak') !== -1 && homeHtml30.indexOf('Overlunch') !== -1 &&
        wfmTcHtml30.indexOf('row-overbreak') !== -1 && wfmTcHtml30.indexOf('status-overbreak') !== -1
      );
      Solari.Store.endBreak(emp30.id);
      Solari.Store.clockOut(emp30.id);

      // Trigger a failed status update (no open shift) and check auditTrail + Recent Activity Feed
      if (Solari.Store.logFailedTimeclockAction) {
        Solari.Store.logFailedTimeclockAction(emp30.id, 'Simulated live status sync failure', 'QA verification');
      }
      Solari.UI.setView('home');
      Solari.UI.renderAll();
      var homeFailFeed30 = document.getElementById('main-content').innerHTML;
      var failMonitorOk30 = Boolean(
        (Solari.Store.getState().auditTrail || []).some(function (a) { return a && String(a.action || '').indexOf('Failed') !== -1; }) &&
        homeFailFeed30.indexOf('FAILED') !== -1
      );

      // Timesheet Details button + modal
      Solari.UI.setView('wfm-timesheets');
      Solari.UI.renderAll();
      var tsHtml30 = document.getElementById('main-content').innerHTML;
      var tsHasDetailsBtn30 = tsHtml30.indexOf('data-action="open-shift-details-modal"') !== -1;
      if (Solari.App && Solari.App.openShiftDetailsModal && sh30) {
        Solari.App.openShiftDetailsModal(sh30.id);
      }
      var sdModalEl30 = document.querySelector('#modal-backdrop [data-shift-details-modal="1"]');
      var sdHtml30 = sdModalEl30 ? sdModalEl30.innerHTML : '';
      Solari.UI.closeModal();
      var timesheetDetailsOk30 = Boolean(tsHasDetailsBtn30 && sdModalEl30 && sdHtml30.indexOf('Clock In') !== -1 && sdHtml30.indexOf('Workflow Switched') !== -1 && sdHtml30.indexOf('Clock Out') !== -1);

      // Invoice Reporting: O(N) fast Company Breakdown summary + EOD Subject + Weekly URL + Avg Invoices/Hr with AHT below
      var inv30 = Solari.Store.addInvoicingRecord({
        jobId: '3099001',
        company: 'FAST SUMMARY CORP',
        qbInvoiceNumber: '740001',
        status: 'Invoiced',
        handlingSec: 120
      });
      var bizT0 = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
      var bizSum30 = Solari.Views.Reporting.getBusinessInvoiceSummary(Solari.Store.getState(), 'FAST SUMMARY CORP', { scope: 'reporting', timezone: 'America/Los_Angeles' });
      var bizElapsed30 = ((global.performance && global.performance.now) ? global.performance.now() : Date.now()) - bizT0;
      var eod30 = Solari.Views.Reporting.buildEodReport(Solari.Store.getState(), { timezone: 'America/Los_Angeles' });
      Solari.Views.Reporting.selectClient('All');
      Solari.Views.Reporting.selectWorkflow('All');
      Solari.Views.Reporting.setSubTab('overview');
      Solari.UI.setView('client-reporting');
      Solari.UI.renderAll();
      var repOvHtml30 = document.getElementById('main-content').innerHTML;
      if (inv30 && inv30.ok) Solari.Store.deleteInvoicingRecord(inv30.record.id);

      var weeklyIdx30 = eod30 && eod30.htmlBody ? eod30.htmlBody.indexOf('Itemized Running Weekly Summary') : -1;
      var weeklyPart30 = weeklyIdx30 !== -1 ? eod30.htmlBody.slice(weeklyIdx30) : '';
      var reportingOk30 = Boolean(
        bizSum30 && bizSum30.company === 'FAST SUMMARY CORP' && bizSum30.total >= 1 && bizElapsed30 < 500 &&
        eod30 && eod30.reportFormatVersion === 22 &&
        eod30.subject === ('iPermit Invoice - End of Day Report - ' + eod30.dateKey) &&
        eod30.seeTotalUrl.indexOf('start=' + eod30.weekStartKey) !== -1 &&
        eod30.seeTotalUrl.indexOf('end=') !== -1 &&
        eod30.htmlBody.indexOf('AVG INVOICES / HR') !== -1 &&
        eod30.htmlBody.indexOf('Avg Inv / Hr') !== -1 &&
        eod30.htmlBody.indexOf('AHT:') !== -1 &&
        weeklyIdx30 !== -1 &&
        weeklyPart30.indexOf('Avg Inv / Hr') !== -1 &&
        weeklyPart30.indexOf('>AHT<') !== -1 &&
        weeklyPart30.indexOf('AHT:') === -1 &&
        repOvHtml30.indexOf('AVG INVOICES PROCESSED / HR') !== -1 &&
        repOvHtml30.indexOf('Avg Inv / Hr (AHT)') !== -1
      );

      check('Wave 30 QA (Overbreak/Overlunch Red, #systemlogs Failure Monitor, Timesheet Details Modal, Company Breakdown Speed & EOD Subject/Week/Inv-Per-Hr) passes',
        Boolean(overBreakOk30 && failMonitorOk30 && timesheetDetailsOk30 && reportingOk30),
        'overBreak=' + overBreakOk30 + ',failMon=' + failMonitorOk30 + ',tsDetails=' + timesheetDetailsOk30 + ',reporting=' + reportingOk30);

      // Wave 31 QA: Employee Directory Export CSV, ERP Releases Admin-Only, RecruitCaster Fancy @all Job Openings & ATS Status/Client/Workflow Categorization
      Solari.Store.setRolePreview('Admin');
      Solari.Views.Employees.setSubTab('directory');
      Solari.Views.Employees.setClientFilter('iPermit');
      Solari.UI.setView('emp-directory');
      Solari.UI.renderAll();
      var empDirHtml31 = document.getElementById('main-content').innerHTML;
      var filteredDir31 = Solari.Views.Employees.getFilteredDirectoryEmployees(Solari.Store.getState());
      var csvDir31 = Solari.Views.Employees.buildEmployeesCsv(filteredDir31);
      var wiseSampleCsv31 = Solari.Views.Employees.buildEmployeesCsv([{ employeeId: 'QA-W', firstName: 'Wise', lastName: 'Check', email: 'w@test.com', wiseAccount: 'wise.qa@test.com' }]);
      Solari.Views.Employees.setClientFilter('All');
      var empExportOk31 = Boolean(
        empDirHtml31.indexOf('data-action="emp-export-csv"') !== -1 &&
        empDirHtml31.indexOf('id="emp-dir-client"') !== -1 &&
        filteredDir31.length >= 1 &&
        csvDir31.indexOf('Employee ID,First Name,Last Name,Full Name') !== -1 &&
        csvDir31.indexOf('Wise Account') !== -1 &&
        wiseSampleCsv31.indexOf('wise.qa@test.com') !== -1 &&
        csvDir31.indexOf('iPermit') !== -1
      );

      // Non-Admin should NOT see ERP Releases; Admin SHOULD see ERP Releases and RecruitCaster
      Solari.Store.setRolePreview('Agent');
      Solari.Views.Home.setAnnouncementBoard('All');
      Solari.UI.setView('home');
      Solari.UI.renderAll();
      var agentHomeHtml31 = document.getElementById('main-content').innerHTML;
      var erpHiddenForNonAdmin31 = agentHomeHtml31.indexOf('data-board="ERP Releases"') === -1 && agentHomeHtml31.indexOf('Release v23') === -1;

      Solari.Store.setRolePreview('Admin');
      var holdReq31 = Solari.Store.addRequisition({
        title: 'Wave31 Hold Spec',
        client: 'Solari Staffing',
        assignedWorkflow: 'Operations Administration',
        status: 'On Hold',
        openings: 1,
        jobDescriptionName: 'hold_jd.pdf'
      });
      var openReq31 = Solari.Store.addRequisition({
        title: 'Wave31 Final Inspection Spec',
        client: 'iPermit',
        assignedWorkflow: 'Final Inspection',
        status: 'Open',
        openings: 1,
        jobDescriptionName: 'fi_job_desc.pdf',
        jobDescriptionSummary: 'Schedule & coordinate municipal final inspections.'
      });
      var autoAnn31 = openReq31 && openReq31.announcementId
        ? (Solari.Store.getState().announcements || []).find(function (a) { return a && a.id === openReq31.announcementId; })
        : null;
      Solari.Views.Home.setAnnouncementBoard('RecruitCaster');
      Solari.UI.setView('home');
      Solari.UI.renderAll();
      var adminRecruitCasterHtml31 = document.getElementById('main-content').innerHTML;
      var recruitCasterOk31 = Boolean(
        holdReq31 && !holdReq31.announcementId &&
        openReq31 && openReq31.announcementId &&
        autoAnn31 && autoAnn31.category === 'RecruitCaster' &&
        autoAnn31.type === 'job-opening' &&
        Array.isArray(autoAnn31.mentions) && autoAnn31.mentions.length >= 2 &&
        adminRecruitCasterHtml31.indexOf('data-board="ERP Releases"') !== -1 &&
        adminRecruitCasterHtml31.indexOf('data-board="RecruitCaster"') !== -1 &&
        adminRecruitCasterHtml31.indexOf('rc-job-card') !== -1 &&
        adminRecruitCasterHtml31.indexOf('assets/solari-logo.png') !== -1 &&
        adminRecruitCasterHtml31.indexOf('@all') !== -1 &&
        adminRecruitCasterHtml31.indexOf('open-req-in-hub') !== -1
      );

      // Candidates per client + client workflow chip + automatic Closed when all hired
      var c31A = Solari.Store.addCandidate({ name: 'Wave31 Cand iPermit', email: 'w31.ip@solaristaffing.net', reqId: openReq31.id, stage: 'Offer', workflow: 'Final Inspection' });
      var c31B = Solari.Store.addCandidate({ name: 'Wave31 Cand Solari', email: 'w31.ss@solaristaffing.net', reqId: holdReq31.id, stage: 'Applied', workflow: 'Operations Administration' });
      if (c31A) Solari.Store.saveCandidateContract(c31A.id, { salaryOffered: 32000, signedByCandidate: 'Wave31 Cand iPermit' });
      var hire31Res = c31A ? Solari.Store.moveCandidateStage(c31A.id, 'Hired') : null;
      var openReqAfterHire31 = (Solari.Store.getState().requisitions || []).find(function (r) { return r && r.id === openReq31.id; });
      Solari.Views.Employees.setAtsClientFilter('All');
      Solari.Views.Employees.setAtsReqStatusFilter('All');
      Solari.UI.setView('emp-recruitment');
      Solari.UI.renderAll();
      var atsHtml31 = document.getElementById('main-content').innerHTML;
      var openReqModalHtml31 = Solari.Views.Employees.renderRequisitionDetailsModalHtml(openReq31.id, Solari.Store.getState());
      var atsOk31 = Boolean(
        hire31Res && hire31Res.ok &&
        openReqAfterHire31 && openReqAfterHire31.status === 'Closed' &&
        atsHtml31.indexOf('ats-req-card-compact') !== -1 &&
        atsHtml31.indexOf('data-action="open-req-details-modal"') !== -1 &&
        openReqModalHtml31.indexOf('Job Description:') !== -1 &&
        openReqModalHtml31.indexOf('fi_job_desc.pdf') !== -1 &&
        openReqModalHtml31.indexOf('Attachment for Resume') === -1 &&
        openReqModalHtml31.indexOf('data-action="ats-set-req-status"') !== -1 &&
        atsHtml31.indexOf('data-ats-client-group="iPermit"') !== -1 &&
        atsHtml31.indexOf('data-cand-workflow="Final Inspection"') !== -1 &&
        atsHtml31.indexOf('Open Requisitions') !== -1 &&
        atsHtml31.indexOf('Closed Requisitions') !== -1
      );

      if (c31A) Solari.Store.deleteCandidate(c31A.id);
      if (c31B) Solari.Store.deleteCandidate(c31B.id);
      if (autoAnn31) Solari.Store.deleteAnnouncement(autoAnn31.id);
      if (openReq31) Solari.Store.deleteRequisition(openReq31.id);
      if (holdReq31) Solari.Store.deleteRequisition(holdReq31.id);
      Solari.Views.Home.setAnnouncementBoard('All');
      Solari.Views.Home.setShowArchivedAnnouncements(false);
      Solari.Store.setRolePreview(null);

      check('Wave 31 QA (Employees CSV Export, ERP Releases Admin-Only, RecruitCaster Fancy @all Openings & ATS JobDesc/Status/Client Pipeline) passes',
        Boolean(empExportOk31 && erpHiddenForNonAdmin31 && recruitCasterOk31 && atsOk31),
        'empExp=' + empExportOk31 + ',erpHidden=' + erpHiddenForNonAdmin31 + ',recruitCaster=' + recruitCasterOk31 + ',ats=' + atsOk31);

      // Wave 32 QA: Compact Req Preview + Modal, Cand Details Client/Workflow Alignment & Training Date Auto-Archive, RecruitCaster Auto-Close/Archive + Admin-Only Archive Editing
      Solari.Store.setRolePreview('Admin');
      var todayDk32 = Solari.Time.getDateKeyInZone(Solari.Time.now(), Solari.Store.getState().selectedTimezone || 'America/Los_Angeles');
      var req32 = Solari.Store.addRequisition({
        title: 'Wave32 Permit Intake Specialist',
        client: 'iPermit',
        assignedWorkflow: 'Permit Application',
        status: 'Open',
        openings: 1,
        jobDescriptionName: 'w32_pa_jd.pdf',
        jobDescriptionSummary: 'Permit filing and intake coordination.'
      });
      var cand32 = req32 ? Solari.Store.addCandidate({
        name: 'Wave32 Trainee Hire',
        email: 'w32.trainee@solaristaffing.net',
        reqId: req32.id,
        stage: 'Offer',
        workflow: 'Wrong Workflow Placeholder'
      }) : null;
      if (cand32 && Solari.Store.updateCandidateDetails) {
        Solari.Store.updateCandidateDetails(cand32.id, { reqId: req32.id, trainingStartDate: todayDk32 });
      }
      var cand32BeforeHire = cand32 ? (Solari.Store.getState().candidates || []).find(function (c) { return c.id === cand32.id; }) : null;
      var alignedBeforeHire32 = Boolean(cand32BeforeHire && cand32BeforeHire.client === 'iPermit' && cand32BeforeHire.workflow === 'Permit Application' && !cand32BeforeHire.archived);
      if (cand32) {
        Solari.Store.saveCandidateContract(cand32.id, { salaryOffered: 32000, signedByCandidate: 'Wave32 Trainee Hire' });
        Solari.Store.moveCandidateStage(cand32.id, 'Hired', { skipAutoCreateUser: true });
      }
      var cand32AfterHire = cand32 ? (Solari.Store.getState().candidates || []).find(function (c) { return c.id === cand32.id; }) : null;
      var req32AfterHire = req32 ? (Solari.Store.getState().requisitions || []).find(function (r) { return r.id === req32.id; }) : null;
      var ann32AfterHire = (req32 && req32.announcementId)
        ? (Solari.Store.getState().announcements || []).find(function (a) { return a && a.id === req32.announcementId; })
        : null;

      Solari.Views.Employees.setShowArchivedHires(false);
      Solari.UI.setView('emp-recruitment');
      Solari.UI.renderAll();
      var atsActiveHtml32 = document.getElementById('main-content').innerHTML;
      Solari.Views.Employees.setShowArchivedHires(true);
      Solari.UI.renderAll();
      var atsArchHtml32 = document.getElementById('main-content').innerHTML;
      var candDetHtml32 = cand32 ? Solari.Views.Employees.renderCandidateDetailsModalHtml(cand32.id, Solari.Store.getState()) : '';
      var reqDetHtml32 = req32 ? Solari.Views.Employees.renderRequisitionDetailsModalHtml(req32.id, Solari.Store.getState()) : '';

      var compactReqOk32 = Boolean(
        atsActiveHtml32.indexOf('ats-req-grid') !== -1 &&
        atsActiveHtml32.indexOf('ats-req-card-compact') !== -1 &&
        atsActiveHtml32.indexOf('data-action="open-req-details-modal" data-req-id="' + req32.id + '"') !== -1 &&
        reqDetHtml32.indexOf('w32_pa_jd.pdf') !== -1 &&
        reqDetHtml32.indexOf('Closed &amp; Archived') !== -1
      );
      var trainingArchiveOk32 = Boolean(
        alignedBeforeHire32 &&
        cand32AfterHire && cand32AfterHire.archived === true && cand32AfterHire.trainingStartDate === todayDk32 &&
        req32AfterHire && req32AfterHire.status === 'Closed' && req32AfterHire.remainingOpenings === 0 &&
        atsActiveHtml32.indexOf('Wave32 Trainee Hire') === -1 &&
        atsArchHtml32.indexOf('id="ats-archived-hires-section"') !== -1 &&
        atsArchHtml32.indexOf('Wave32 Trainee Hire') !== -1 &&
        candDetHtml32.indexOf('id="form-cand-details-align"') !== -1 &&
        candDetHtml32.indexOf('Training Start Date:') !== -1
      );

      // RecruitCaster auto-closed & archived + Admin-only editing on archived announcements
      Solari.Store.setRolePreview('Agent');
      Solari.Views.Home.setAnnouncementBoard('RecruitCaster');
      Solari.Views.Home.setShowArchivedAnnouncements(false);
      Solari.UI.setView('home');
      Solari.UI.renderAll();
      var agentActiveHome32 = document.getElementById('main-content').innerHTML;
      Solari.Views.Home.setShowArchivedAnnouncements(true);
      Solari.UI.renderAll();
      var agentArchHome32 = document.getElementById('main-content').innerHTML;
      var blockedEdit32 = ann32AfterHire ? Solari.Store.updateAnnouncement(ann32AfterHire.id, { title: 'Agent Cannot Edit' }) : 'skip';

      Solari.Store.setRolePreview('Admin');
      Solari.UI.setView('home');
      Solari.UI.renderAll();
      var adminArchHome32 = document.getElementById('main-content').innerHTML;
      var adminEdit32 = ann32AfterHire ? Solari.Store.updateAnnouncement(ann32AfterHire.id, { title: 'Now Hiring: Wave32 Closed Archive Edit' }) : null;
      var recruitArchiveOk32 = Boolean(
        ann32AfterHire && ann32AfterHire.archived === true && ann32AfterHire.pinned === false && ann32AfterHire.recruitmentStatus === 'Closed' &&
        agentActiveHome32.indexOf(req32.id) === -1 &&
        agentArchHome32.indexOf('rc-job-card is-archived') !== -1 &&
        agentArchHome32.indexOf('data-ann-id="' + ann32AfterHire.id + '"') === -1 &&
        blockedEdit32 === null &&
        adminArchHome32.indexOf('data-action="open-edit-announcement-modal" data-ann-id="' + ann32AfterHire.id + '"') !== -1 &&
        adminEdit32 && adminEdit32.title === 'Now Hiring: Wave32 Closed Archive Edit'
      );

      if (cand32) Solari.Store.deleteCandidate(cand32.id);
      if (ann32AfterHire) Solari.Store.deleteAnnouncement(ann32AfterHire.id);
      if (req32) Solari.Store.deleteRequisition(req32.id);
      Solari.Views.Employees.setShowArchivedHires(false);
      Solari.Views.Home.setAnnouncementBoard('All');
      Solari.Views.Home.setShowArchivedAnnouncements(false);
      Solari.Store.setRolePreview(null);

      check('Wave 32 QA (Compact Requisitions Modal, Candidate Requisition Alignment & Training Auto-Archive, RecruitCaster Auto-Close/Archive + Admin-Only Edit) passes',
        Boolean(compactReqOk32 && trainingArchiveOk32 && recruitArchiveOk32),
        'compactReq=' + compactReqOk32 + ',trainArch=' + trainingArchiveOk32 + ',rcArch=' + recruitArchiveOk32);

      // Wave 33 QA: Automatic Requisition <-> Hired Applicant <-> RecruitCaster Sync + Official CEO (Daryl Llorca)
      Solari.Store.setRolePreview('Admin');
      var req33A = Solari.Store.addRequisition({
        title: 'Wave33 Permit Filing Specialist',
        client: 'iPermit',
        assignedWorkflow: 'Permit Application',
        status: 'Open',
        openings: 3
      });
      var req33B = Solari.Store.addRequisition({
        title: 'Wave33 Mailing Coordinator',
        client: 'iPermit',
        assignedWorkflow: 'Mailing',
        status: 'Open',
        openings: 1
      });
      // Candidate added without reqId but matching (iPermit, Permit Application) -> should auto-link to req33A on sync
      var cand33Unlinked = Solari.Store.addCandidate({
        name: 'Wave33 Unlinked Hire',
        email: 'w33.unlinked@solaristaffing.net',
        reqId: '',
        client: 'iPermit',
        workflow: 'Permit Application',
        stage: 'Hired'
      });
      Solari.Store.syncRequisitionOpenings(null);
      var req33AAfterUnlinked = (Solari.Store.getState().requisitions || []).find(function (r) { return r && r.id === req33A.id; });
      var ann33A = req33AAfterUnlinked && req33AAfterUnlinked.announcementId
        ? (Solari.Store.getState().announcements || []).find(function (a) { return a && a.id === req33AAfterUnlinked.announcementId; })
        : null;
      var cand33LinkedReqIdSnap = cand33Unlinked ? cand33Unlinked.reqId : '';
      var req33AHiredSnap = req33AAfterUnlinked ? req33AAfterUnlinked.hiredCount : -1;
      var req33ARemSnap = req33AAfterUnlinked ? req33AAfterUnlinked.remainingOpenings : -1;
      var ann33AHiredSnap = (ann33A && ann33A.jobMeta) ? ann33A.jobMeta.hiredCount : -1;
      var ann33ARemSnap = (ann33A && ann33A.jobMeta) ? ann33A.jobMeta.remainingOpenings : -1;
      var ann33ABodySnap = ann33A ? String(ann33A.body || '') : '';
      Solari.Views.Home.setAnnouncementBoard('RecruitCaster');
      Solari.Views.Home.setShowArchivedAnnouncements(false);
      Solari.UI.setView('home');
      Solari.UI.renderAll();
      var homeHtml33 = document.getElementById('main-content').innerHTML;

      // Reassign cand33Unlinked to req33B (1 opening) -> req33A returns to 0 hired, req33B becomes Closed (1 hired) & ann33B archives!
      if (cand33Unlinked && req33B) {
        Solari.Store.updateCandidateDetails(cand33Unlinked.id, { reqId: req33B.id });
      }
      var req33AAfterMove = (Solari.Store.getState().requisitions || []).find(function (r) { return r && r.id === req33A.id; });
      var req33BAfterMove = (Solari.Store.getState().requisitions || []).find(function (r) { return r && r.id === req33B.id; });
      var ann33BAfterMove = req33BAfterMove && req33BAfterMove.announcementId
        ? (Solari.Store.getState().announcements || []).find(function (a) { return a && a.id === req33BAfterMove.announcementId; })
        : null;
      var syncOk33 = Boolean(
        cand33LinkedReqIdSnap === req33A.id &&
        req33AHiredSnap === 1 && req33ARemSnap === 2 &&
        ann33AHiredSnap === 1 && ann33ARemSnap === 2 &&
        ann33ABodySnap.indexOf('2 remaining of 3 seat(s) (1 hired)') !== -1 &&
        homeHtml33.indexOf('2/3 open · 1 hired') !== -1 &&
        req33AAfterMove && req33AAfterMove.hiredCount === 0 && req33AAfterMove.remainingOpenings === 3 &&
        req33BAfterMove && req33BAfterMove.hiredCount === 1 && req33BAfterMove.remainingOpenings === 0 && req33BAfterMove.status === 'Closed' &&
        ann33BAfterMove && ann33BAfterMove.archived === true && ann33BAfterMove.recruitmentStatus === 'Closed'
      );

      // Official CEO checks: Daryl Llorca is sole CEO; JP Zapanta is Executive; contracts default to Daryl Llorca
      var ceoEmp33 = Solari.Store.getCeoEmployee ? Solari.Store.getCeoEmployee() : null;
      var candCtr33 = req33A ? Solari.Store.addCandidate({ name: 'Wave33 Ctr Cand', email: 'w33.ctr@solaristaffing.net', reqId: req33A.id, stage: 'Offer' }) : null;
      var savedCtr33 = candCtr33 ? Solari.Store.saveCandidateContract(candCtr33.id, { salaryOffered: 32000, signedByCandidate: 'Wave33 Ctr Cand' }) : null;
      // Verify legacy contract & legacy emp-admin CEO rewrite on normalize/replaceState
      if (savedCtr33) {
        savedCtr33.companyRep = 'JP Zapanta';
        savedCtr33.companyRepTitle = 'CEO';
      }
      var curSnap33 = JSON.parse(JSON.stringify(Solari.Store.getState()));
      var jpInSnap33 = (curSnap33.employees || []).find(function (e) { return e && (e.id === 'emp-admin' || String(e.email || '').toLowerCase() === 'jp@solaristaffing.com'); });
      if (!jpInSnap33) {
        jpInSnap33 = { id: 'emp-admin', employeeId: 'EMP-2026-0001', name: 'JP Zapanta', email: 'jp@solaristaffing.com', role: 'CEO', roles: ['CEO', 'Executive', 'Admin'], status: 'Active' };
        curSnap33.employees.unshift(jpInSnap33);
      } else {
        jpInSnap33.role = 'CEO';
        jpInSnap33.roles = ['CEO', 'Executive', 'Admin'];
      }
      Solari.Store.replaceState(curSnap33);
      var emps33 = Solari.Store.getState().employees || [];
      var jp33 = emps33.find(function (e) { return e && (e.id === 'emp-admin' || String(e.email || '').toLowerCase() === 'jp@solaristaffing.com'); });
      var daryl33 = emps33.find(function (e) { return e && String(e.email || '').toLowerCase() === 'daryl@solaristaffing.com'; });
      var candCtrAfterReload33 = candCtr33 ? (Solari.Store.getState().candidates || []).find(function (c) { return c.id === candCtr33.id; }) : null;
      Solari.Store.setRolePreview('CEO');
      var ceoSignRes33 = candCtr33 ? Solari.Store.signContractByCeo(candCtr33.id, {}) : null;
      Solari.Store.setRolePreview('Admin');
      var ceoOk33 = Boolean(
        ceoEmp33 && ceoEmp33.name === 'Daryl Llorca' &&
        daryl33 && daryl33.role === 'CEO' && Array.isArray(daryl33.roles) && daryl33.roles.indexOf('CEO') !== -1 &&
        jp33 && jp33.role === 'Executive' && (!Array.isArray(jp33.roles) || jp33.roles.indexOf('CEO') === -1) &&
        savedCtr33 && candCtrAfterReload33 && candCtrAfterReload33.contract &&
        candCtrAfterReload33.contract.companyRep === 'Daryl Llorca' &&
        candCtrAfterReload33.contract.companyRepTitle === 'Chief Executive Officer' &&
        ceoSignRes33 && ceoSignRes33.ok && ceoSignRes33.contract && ceoSignRes33.contract.ceoSignedBy === 'Daryl Llorca'
      );

      if (candCtr33) Solari.Store.deleteCandidate(candCtr33.id);
      if (cand33Unlinked) Solari.Store.deleteCandidate(cand33Unlinked.id);
      if (ann33A) Solari.Store.deleteAnnouncement(ann33A.id);
      if (ann33BAfterMove) Solari.Store.deleteAnnouncement(ann33BAfterMove.id);
      if (req33A) Solari.Store.deleteRequisition(req33A.id);
      if (req33B) Solari.Store.deleteRequisition(req33B.id);
      Solari.Views.Home.setAnnouncementBoard('All');
      Solari.Views.Home.setShowArchivedAnnouncements(false);
      Solari.Store.setRolePreview(null);

      var ceoDiag33 = 'emp=' + (ceoEmp33 && ceoEmp33.name) +
        ',dar=' + (daryl33 ? (daryl33.role + ':' + (daryl33.roles || []).join('/')) : 'none') +
        ',jp=' + (jp33 ? (jp33.role + ':' + (jp33.roles || []).join('/')) : 'none') +
        ',rep=' + (candCtrAfterReload33 && candCtrAfterReload33.contract && candCtrAfterReload33.contract.companyRep) +
        ',sign=' + (ceoSignRes33 ? (ceoSignRes33.ok ? (ceoSignRes33.contract && ceoSignRes33.contract.ceoSignedBy) : ceoSignRes33.error) : 'null');
      check('Wave 33 QA (Requisition <-> Hired <-> RecruitCaster Auto-Sync & Official CEO Daryl Llorca Across Profile/Contracts) passes',
        Boolean(syncOk33 && ceoOk33),
        'sync=' + syncOk33 + ',ceo=' + ceoOk33 + ' [' + ceoDiag33 + ']');

      // 34. Wave 34 QA: iPermit Final Inspection Outbound Call Queue (CA · 0 Calls · Assigned City + CSV Import)
      var obSeed34 = (Solari.Data && Array.isArray(Solari.Data.FI_OUTBOUND_SEED)) ? Solari.Data.FI_OUTBOUND_SEED : [];
      var seedClean34 = obSeed34.length >= 500 && obSeed34.every(function (r) {
        return Number(r.numberOfCalls) === 0 && Boolean(String(r.assignedCity || '').trim()) && /,\s*CA(\s+\d{5}(-\d{4})?)?\b/i.test(String(r.streetAddress || ''));
      });
      var logsBefore34 = (Solari.Store.getState().workspaceLogs || []).length;
      Solari.Views.Workspace.startMission('ipermit-final-inspection');
      Solari.Views.Workspace.setFiSubWorkflow('outbound');
      Solari.UI.setView('agent-workspace');
      var subWfSel34 = document.getElementById('ws-fi-subworkflow');
      var subWfOk34 = Boolean(subWfSel34 && subWfSel34.value === 'outbound');
      var claim34 = Solari.Store.claimFiOutboundJob(null, {});
      if (claim34 && claim34.ok && Solari.Views.Workspace.setFiObActiveJobId) {
        Solari.Views.Workspace.setFiObActiveJobId(claim34.job.id);
        Solari.UI.renderAll();
      }
      var activeCard34 = document.querySelector('[data-fi-ob-active-job-id]');
      var formRendered34 = Boolean(
        activeCard34 &&
        document.getElementById('ws-fi-ob-date') &&
        document.getElementById('ws-fi-ob-sms') &&
        document.getElementById('ws-fi-ob-note')
      );
      var comp34 = (claim34 && claim34.ok) ? Solari.Store.completeFiOutboundJob(claim34.job.id, {
        disposition: 'VM + Text Sent',
        scheduledDate: '2026-12-15',
        callNote: 'QA left VM & Textline SMS',
        textlineSent: true,
        handlingSec: 42
      }) : null;
      var logsAfter34 = (Solari.Store.getState().workspaceLogs || []);
      var logOk34 = logsAfter34.length === logsBefore34 + 1 &&
        Boolean(comp34 && comp34.logEntry && logsAfter34[0].workflowId === 'ipermit-final-inspection' && String(logsAfter34[0].caseNumber || '').indexOf(claim34.job.jobNumber) !== -1);
      var dispOk34 = Boolean(
        comp34 && comp34.ok && comp34.job &&
        Number(comp34.job.numberOfCalls) === 1 &&
        comp34.job.queueStatus === 'VM + Text Sent' &&
        comp34.job.lastDisposition === 'VM + Text Sent' &&
        comp34.job.textlineSent === true &&
        logOk34
      );
      var sampleCsv34 = [
        '"Job Number","Street Address","Homeowner Name","Assigned City","City Type","Company Name","Job Type","Number of Calls","Last Note"',
        '"990001","123 Sunset Blvd, Los Angeles, CA 90001","QA CA Owner","Los Angeles","Core","Test Solar Co","Final Inspection","0","Line 1\nLine 2 note"',
        '"990002","456 Oak St, San Diego, CA 92101","QA NonZero Owner","San Diego","Core","Test Solar Co","Final Inspection","1","Already called"',
        '"990003","789 Congress Ave, Austin, TX 78701","QA Texas Owner","Austin-TX","Core","Test Solar Co","Final Inspection","0","Outside CA"',
        '"990004","101 Market St, San Francisco, CA 94105","QA Blank City","","Core","Test Solar Co","Final Inspection","0","Missing assigned city"'
      ].join('\n');
      var parsed34 = Solari.Views.Workspace.parseArsCsvText(sampleCsv34);
      var imp34 = Solari.Store.importFiOutboundRows(parsed34);
      var importedRow34 = Solari.Store.getFiOutboundQueue().find(function (x) { return x.jobNumber === '990001'; });
      var importOk34 = Boolean(
        parsed34.length === 4 &&
        imp34 && imp34.ok &&
        imp34.added === 1 &&
        imp34.skippedNonZero >= 1 &&
        imp34.skippedNonCa >= 1 &&
        imp34.skippedNoCity >= 1 &&
        importedRow34 &&
        importedRow34.assignedCity === 'Los Angeles' &&
        String(importedRow34.lastNote || '').indexOf('Line 2 note') !== -1
      );
      if (Solari.Views.Workspace.setFiSubWorkflow) Solari.Views.Workspace.setFiSubWorkflow('standard');
      if (Solari.Views.Workspace.setFiObActiveJobId) Solari.Views.Workspace.setFiObActiveJobId('');
      if (Solari.Views.Workspace.setFiObCity) Solari.Views.Workspace.setFiObCity('All');
      if (Solari.Views.Workspace.setFiObStatus) Solari.Views.Workspace.setFiObStatus('Queued');
      if (Solari.Views.Workspace.setFiObSearch) Solari.Views.Workspace.setFiObSearch('');
      Solari.Views.Workspace.exitMission();
      check('Wave 34 QA (iPermit FI Outbound CA 0-Call Queue, Claim/Disposition Flow & Multi-Line CSV Filter) passes',
        Boolean(seedClean34 && subWfOk34 && formRendered34 && dispOk34 && importOk34),
        'seed=' + obSeed34.length + ',clean=' + seedClean34 + ',subWf=' + subWfOk34 + ',form=' + formRendered34 + ',disp=' + dispOk34 + ',imp=' + importOk34);

      // 35. Wave 35 QA: Permit Application US VPN Browser Seats, Pool Fallback & Auto-Routing
      var usPool35 = ['https://us1.solaristaffing.net', 'https://us6.solaristaffing.net'];
      Solari.Store.setUsPortalBrowserConfig({
        enabled: true,
        browserUrl: 'https://us-browser.solaristaffing.net',
        regionLabel: 'US-West / Mainland US',
        provider: 'Isolated Per-Agent KasmVNC Chrome (Proton Free)',
        seatUrls: { 'emp-mxdw8fzw-2y5i': 'https://us6.solaristaffing.net' },
        seatPool: usPool35
      });
      var empMapped35 = { id: 'emp-mxdw8fzw-2y5i', name: 'Angie Mae Lumayag', status: 'Active', assignedWorkflows: ['ipermit-permit-application'] };
      var resMapped35 = Solari.Store.resolveUsBrowserUrlForEmployee(empMapped35);
      var paPoolEmp35 = { id: 'emp-qa-pa-pool-35', name: 'QA Pool Permit Agent', status: 'Active', assignedWorkflows: ['ipermit-permit-application'] };
      Solari.Store.getState().employees.push(paPoolEmp35);
      var resPool35 = Solari.Store.resolveUsBrowserUrlForEmployee(paPoolEmp35);
      Solari.Views.Workspace.startMission('ipermit-permit-application');
      Solari.UI.setView('agent-workspace');
      var paRightMode35 = Solari.Views.Workspace.getRightMode ? Solari.Views.Workspace.getRightMode() : '';
      var paBtn35 = document.querySelector('[data-action="ws-mc-view-us-browser"]');
      var paIframe35 = document.getElementById('mc-us-browser-iframe');
      Solari.Views.Workspace.exitMission();
      Solari.Store.getState().employees = Solari.Store.getState().employees.filter(function (e) { return e && e.id !== 'emp-qa-pa-pool-35'; });
      var ok35 = Boolean(
        resMapped35 && resMapped35.url === 'https://us6.solaristaffing.net' && resMapped35.isDedicated === true &&
        resPool35 && resPool35.isDedicated === true && usPool35.indexOf(resPool35.url) !== -1 &&
        paRightMode35 !== 'us-browser' && !paBtn35 && !paIframe35
      );
      Solari.Store.setUsPortalBrowserConfig({ enabled: false, browserUrl: '', seatUrls: {}, seatPool: [] });
      check('Wave 35 QA (Permit Application Dedicated US VPN Seats, Pool Fallback & Auto-Routing) passes',
        ok35,
        'mapped=' + (resMapped35 && resMapped35.url) + ',pool=' + (resPool35 && resPool35.url) + ',mode=' + paRightMode35 + ',btn=' + Boolean(paBtn35) + ',iframe=' + Boolean(paIframe35));

      // Wave 36: Release v27 (Home role-scoped feed & approved TS, Client Hub & Workflow Resources, EOD per workflow, Schedule workflow/sort, Payroll Cut-off & 8h Billable Cap, HR Hub Wise/Multi-attach/Recruitment Fail+Rejected archive+Notes, Delta Sync)
      var st36 = Solari.Store.getState();
      var origSess36 = Object.assign({}, st36.session);
      var ok36 = false;
      var diag36 = '';
      try {
        Solari.Store.setRolePreview('Admin');
        // 1. Home: Approved Timesheet Summary + role-scoped feed + no Client Tools Quick-Links
        Solari.UI.setView('home');
        var homeAdminHtml36 = document.getElementById('main-content').innerHTML;
        var homeBaseOk36 = homeAdminHtml36.indexOf('home-approved-ts-section') !== -1 && homeAdminHtml36.indexOf('data-view-jump="client-tools"') === -1;

        // 2. Nav & Client Hub + Workflow Resources CRUD
        var navHtml36 = document.querySelector('.nav-list') ? document.querySelector('.nav-list').innerHTML : '';
        var hubsRenamed36 = navHtml36.indexOf('Client Hub') !== -1 && navHtml36.indexOf('HR Hub') !== -1;
        Solari.UI.setView('client-resources');
        var crHtml36 = document.getElementById('main-content').innerHTML;
        var crViewOk36 = Boolean(document.getElementById('cr-filter-client') || crHtml36.indexOf('Workflow Resources') !== -1);
        var savedSop36 = Solari.Store.saveCustomSop({
          title: 'QA Test SOP v27',
          client: 'iPermit',
          workflowId: 'ipermit-invoice',
          workflowName: 'iPermit · Invoice',
          sla: 'Same day',
          contactsNote: 'ops@ipermitusa.com',
          steps: ['Step 1 QA', 'Step 2 QA']
        });
        var savedRes36 = Solari.Store.saveTrainingResource({
          title: 'QA Training Video v27',
          client: 'iPermit',
          workflowId: 'ipermit-invoice',
          workflowName: 'iPermit · Invoice',
          kind: 'Video',
          url: 'https://example.com/training',
          description: 'QA training resource',
          attachments: []
        });
        var sopId36 = savedSop36 && savedSop36.sop && savedSop36.sop.id;
        var resId36 = savedRes36 && savedRes36.resource && savedRes36.resource.id;
        var sopResCrudOk36 = Boolean(savedSop36 && savedSop36.ok && sopId36 && savedRes36 && savedRes36.ok && resId36);
        if (sopId36) Solari.Store.deleteCustomSop(sopId36);
        if (resId36) Solari.Store.deleteTrainingResource(resId36);

        // 3. Reporting EOD scoped to ipermit-invoice only
        Solari.UI.setView('client-reporting');
        Solari.Views.Reporting.selectWorkflow('ipermit-invoice');
        Solari.UI.renderAll();
        var repInvHtml36 = document.getElementById('main-content').innerHTML;
        Solari.Views.Reporting.selectWorkflow('ipermit-permit-application');
        Solari.UI.renderAll();
        var repPaHtml36 = document.getElementById('main-content').innerHTML;
        Solari.Views.Reporting.selectWorkflow('All');
        Solari.UI.renderAll();
        var repAllHtml36 = document.getElementById('main-content').innerHTML;
        var repEodScopedOk36 = (repInvHtml36.indexOf('rep-open-eod-modal') !== -1 && repInvHtml36.indexOf('rep-send-eod-now') !== -1) &&
          repPaHtml36.indexOf('rep-open-eod-modal') === -1 && repPaHtml36.indexOf('rep-send-eod-now') === -1 &&
          repAllHtml36.indexOf('rep-send-eod-now') === -1;

        // 4. Schedule workflow filter & sort + Payroll Cut-off & 8h Billable Cap
        Solari.UI.setView('wfm-schedules');
        var schedOk36 = Boolean(document.getElementById('wfm-sched-workflow') && document.getElementById('wfm-sched-sort'));
        Solari.Store.setRolePreview('Manager');
        Solari.UI.setView('approval-timesheets');
        var appHtml36 = document.getElementById('main-content').innerHTML;
        var appCutoffOk36 = Boolean(document.getElementById('app-billable-workflow')) && appHtml36.indexOf('PendingExcess') !== -1 && appHtml36.indexOf('data-action="wfm-sched-drill"') !== -1;
        var m10h36 = Solari.Time.getShiftMetrics({
          id: 'sh-qa-36-cap',
          employeeId: st36.employees[0] ? st36.employees[0].id : 'emp-1',
          clockInMs: Date.now() - 10 * 3600000,
          clockOutMs: Date.now(),
          segments: [{ id: 'seg1', type: 'Working', billable: true, startMs: Date.now() - 10 * 3600000, endMs: Date.now() }],
          status: 'Approved',
          hourlyRate: 10
        }, Date.now());
        var capOk36 = Boolean(m10h36 && Math.round(m10h36.rawBillableMs / 3600000) === 10 && Math.round(m10h36.billableMs / 3600000) === 8 && Math.round(m10h36.excessBillableMs / 3600000) === 2 && m10h36.excessApprovalStatus === 'Pending');
        var realSh36 = (Solari.Store.getState().shifts || [])[0];
        var excessFnOk36 = typeof Solari.Store.approveShiftExcessHours === 'function';

        // 5. HR Hub: Wise Account, Recruitment Fail + Rejected Auto-Archive + Notes
        Solari.Store.setRolePreview('Admin');
        var targetEmp36 = (Solari.Store.getState().employees || [])[0];
        var prevWise36 = targetEmp36 ? targetEmp36.wiseAccount : '';
        var wiseOk36 = false;
        if (targetEmp36 && typeof Solari.Store.updateEmployeeOverview === 'function') {
          Solari.Store.updateEmployeeOverview(targetEmp36.id, { wiseAccount: 'qa-wise@solaristaffing.com' });
          var updEmp36 = Solari.Store.getState().employees.find(function (e) { return e.id === targetEmp36.id; });
          wiseOk36 = Boolean(updEmp36 && updEmp36.wiseAccount === 'qa-wise@solaristaffing.com');
          Solari.Store.updateEmployeeOverview(targetEmp36.id, { wiseAccount: prevWise36 || '' });
        }
        var targetCand36 = Solari.Store.addCandidate({
          name: 'Wave36 QA Cand',
          email: 'w36cand@solaristaffing.net',
          stage: 'Applied',
          applicantStatus: 'Active'
        });
        var candOk36 = false;
        if (targetCand36 && targetCand36.id) {
          Solari.Store.updateCandidateDetails(targetCand36.id, { recruitmentNotes: 'QA Recruitment Note v27' });
          Solari.Store.setCandidateApplicantStatus(targetCand36.id, 'Fail');
          var failCand36 = Solari.Store.getState().candidates.find(function (c) { return c.id === targetCand36.id; });
          var failStatus36 = failCand36 ? failCand36.applicantStatus : '';
          Solari.Store.setCandidateApplicantStatus(targetCand36.id, 'Rejected');
          var rejCand36 = Solari.Store.getState().candidates.find(function (c) { return c.id === targetCand36.id; });
          candOk36 = Boolean(failStatus36 === 'Fail' && rejCand36 && rejCand36.applicantStatus === 'Rejected' && rejCand36.archived === true && rejCand36.recruitmentNotes === 'QA Recruitment Note v27');
          Solari.Store.deleteCandidate(targetCand36.id);
        }

        // 6. Delta sync payload builder (Agent hot delta keeps payload tiny & omits heavy collections)
        Solari.Store.setRolePreview('Agent');
        var shMap36 = {};
        if (realSh36 && realSh36.id) shMap36[realSh36.id] = true;
        var deltaObj36 = typeof Solari.Store.buildDeltaCloudStateForTest === 'function'
          ? Solari.Store.buildDeltaCloudStateForTest(Solari.Store.getState(), { shifts: shMap36 }, false)
          : null;
        var deltaOk36 = Boolean(deltaObj36 && deltaObj36.isDelta === true && !deltaObj36.invoicingTracker && !deltaObj36.candidates && (!realSh36 || (Array.isArray(deltaObj36.shifts) && deltaObj36.shifts.length >= 1)));

        ok36 = homeBaseOk36 && hubsRenamed36 && crViewOk36 && sopResCrudOk36 && repEodScopedOk36 && schedOk36 && appCutoffOk36 && capOk36 && excessFnOk36 && wiseOk36 && candOk36 && deltaOk36;
        diag36 = 'home=' + homeBaseOk36 + ',hubs=' + hubsRenamed36 + ',cr=' + crViewOk36 + ',crud=' + sopResCrudOk36 + ',eod=' + repEodScopedOk36 + ',sched=' + schedOk36 + ',cutoff=' + appCutoffOk36 + ',cap=' + capOk36 + ',wise=' + wiseOk36 + ',cand=' + candOk36 + ',delta=' + deltaOk36;
      } finally {
        Solari.Store.setRolePreview(null);
        Solari.Store.getState().session = origSess36;
        Solari.UI.setView('home');
      }
      check('Wave 36 QA (Release v27 Sync, Hubs, EOD Scope, Schedule Sort, 8h Cap & HR/Recruitment) passes', ok36, diag36);

      // Wave 37: Release v28 Personal US WireGuard VPN in HR Hub
      var vpnApiOk37 = Boolean(
        typeof Solari.Store.provisionEmployeeVpn === 'function' &&
        typeof Solari.Store.getEmployeeVpnConfig === 'function' &&
        typeof Solari.Store.toggleEmployeeVpn === 'function' &&
        typeof Solari.Store.revokeEmployeeVpn === 'function'
      );
      var vpnEmp37 = (Solari.Store.getState().employees || [])[0];
      var origVpn37 = vpnEmp37 ? {
        id: vpnEmp37.vpnClientId,
        name: vpnEmp37.vpnClientName,
        addr: vpnEmp37.vpnAddress,
        en: vpnEmp37.vpnEnabled
      } : null;
      var ok37 = false;
      var diag37 = '';
      try {
        Solari.Store.setRolePreview('Admin');
        if (vpnEmp37) {
          vpnEmp37.vpnClientId = '';
          vpnEmp37.vpnAddress = '';
          vpnEmp37.vpnEnabled = false;
          Solari.Views.Employees.openProfile(vpnEmp37.id);
          Solari.UI.setView('emp-directory');
          var unprovHtml37 = document.getElementById('main-content').innerHTML;
          var hasProvBtn37 = unprovHtml37.indexOf('id="emp-vpn-card"') !== -1 && unprovHtml37.indexOf('data-action="emp-vpn-provision"') !== -1;

          vpnEmp37.vpnClientId = 'wg-qa-test-37';
          vpnEmp37.vpnClientName = vpnEmp37.name;
          vpnEmp37.vpnAddress = '10.8.0.99';
          vpnEmp37.vpnEnabled = true;
          Solari.UI.renderAll();
          var provHtml37 = document.getElementById('main-content').innerHTML;
          var hasCtrlBtns37 = (
            provHtml37.indexOf('data-action="emp-vpn-download"') !== -1 &&
            provHtml37.indexOf('data-action="emp-vpn-toggle"') !== -1 &&
            provHtml37.indexOf('data-action="emp-vpn-revoke"') !== -1 &&
            provHtml37.indexOf('10.8.0.99') !== -1 &&
            provHtml37.indexOf('🇺🇸 VPN') !== -1
          );
          ok37 = vpnApiOk37 && hasProvBtn37 && hasCtrlBtns37;
          diag37 = 'api=' + vpnApiOk37 + ',provBtn=' + hasProvBtn37 + ',ctrls=' + hasCtrlBtns37;
        }
      } finally {
        if (vpnEmp37 && origVpn37) {
          vpnEmp37.vpnClientId = origVpn37.id || '';
          vpnEmp37.vpnClientName = origVpn37.name || '';
          vpnEmp37.vpnAddress = origVpn37.addr || '';
          vpnEmp37.vpnEnabled = Boolean(origVpn37.en);
        }
        if (Solari.Views.Employees && Solari.Views.Employees.closeProfile) Solari.Views.Employees.closeProfile();
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 37 QA (Release v28 HR Hub WireGuard VPN Card, Provision/Download/Toggle/Revoke & Badge) passes', ok37, diag37);

      // Wave 38: Release v29 Dedicated Timeclock Sync Fast-Path & Catalog
      var fnOk38 = typeof Solari.Store.isTimeclockOnlyPushForTest === 'function';
      var shiftOnlyTrue38 = fnOk38 && Solari.Store.isTimeclockOnlyPushForTest({ dirtyShiftIds: ['sh-1'], wasFullSync: false }) === true;
      var mixedFalse38 = fnOk38 && Solari.Store.isTimeclockOnlyPushForTest({ dirtyShiftIds: ['sh-1'], dirtyCandIds: ['c-1'], wasFullSync: false }) === false;
      var forceFullFalse38 = fnOk38 && Solari.Store.isTimeclockOnlyPushForTest({ dirtyShiftIds: ['sh-1'], forceFull: true }) === false;
      var rel29Obj38 = (Solari.Data.ERP_RELEASE_CATALOG || []).find(function (r) { return r && r.id === 'ann-rel-v29'; });
      var rel29Ok38 = Boolean(rel29Obj38);
      check('Wave 38 QA (Release v29 Dedicated Timeclock Sync Fast-Path & Release Catalog) passes',
        Boolean(fnOk38 && shiftOnlyTrue38 && mixedFalse38 && forceFullFalse38 && rel29Ok38),
        'fn=' + fnOk38 + ',shiftOnly=' + shiftOnlyTrue38 + ',mixedFalse=' + mixedFalse38 + ',fullFalse=' + forceFullFalse38 + ',rel29=' + rel29Ok38);

      // Wave 39: Release v30 Personal Executive Command Center & Killswitch
      var sysApiOk39 = Boolean(
        typeof Solari.Store.isCommandCenterOwner === 'function' &&
        typeof Solari.Store.getSystemControlStatus === 'function' &&
        typeof Solari.Store.setVpnRoutingMode === 'function' &&
        typeof Solari.Store.bulkToggleVpnPeers === 'function' &&
        typeof Solari.Store.testResidentialProxy === 'function'
      );
      var adminRenderOk39 = false;
      var mgrBlockedOk39 = false;
      var agentBlockedOk39 = false;
      try {
        Solari.Store.setRolePreview('Admin');
        var isOwnerAdm39 = Solari.Store.isCommandCenterOwner();
        Solari.UI.setView('system-control');
        var ccHtml39 = document.getElementById('main-content').innerHTML;
        adminRenderOk39 = Boolean(
          isOwnerAdm39 &&
          ccHtml39.indexOf('id="sysctl-killswitch-card"') !== -1 &&
          ccHtml39.indexOf('data-action="sysctl-mode-residential"') !== -1 &&
          ccHtml39.indexOf('data-action="sysctl-mode-direct"') !== -1 &&
          ccHtml39.indexOf('data-action="sysctl-killswitch"') !== -1 &&
          ccHtml39.indexOf('data-action="sysctl-restore-peers"') !== -1 &&
          ccHtml39.indexOf('data-action="sysctl-toggle-us-browser"') !== -1 &&
          ccHtml39.indexOf('data-action="sysctl-toggle-eod"') !== -1
        );
        Solari.Store.setRolePreview('Manager');
        Solari.UI.setView('system-control');
        mgrBlockedOk39 = !Solari.Store.isCommandCenterOwner() && document.getElementById('main-content').innerHTML.indexOf('id="sysctl-killswitch-card"') === -1;
        Solari.Store.setRolePreview('Agent');
        Solari.UI.setView('system-control');
        agentBlockedOk39 = !Solari.Store.isCommandCenterOwner() && document.getElementById('main-content').innerHTML.indexOf('id="sysctl-killswitch-card"') === -1;
      } finally {
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 39 QA (Release v30 Executive Command Center, Killswitch UI & Strict RBAC Lock) passes',
        Boolean(sysApiOk39 && adminRenderOk39 && mgrBlockedOk39 && agentBlockedOk39),
        'api=' + sysApiOk39 + ',admin=' + adminRenderOk39 + ',mgrBlk=' + mgrBlockedOk39 + ',agentBlk=' + agentBlockedOk39);

      // Wave 40: Release v31 Timesheet & Billables Cut-off Timecard Drilldown + Command Center Health Meter & Bot Alerts Tab
      var tcSummaryOk40 = false;
      var tcModalOk40 = false;
      var tcDetailsBackOk40 = false;
      var ccHealthOk40 = false;
      var ccBotTabOk40 = false;
      var ccRbacOk40 = false;
      try {
        Solari.Store.setRolePreview('Admin');
        var st40 = Solari.Store.getState();
        var sh40 = (st40.shifts || []).find(function (s) {
          return s && Solari.Time.getShiftMetrics(s, Solari.Time.now()).billableMs > 0;
        });
        if (sh40 && Solari.Views.Approvals) {
          var co40 = Solari.Time.getCutoffPeriod(sh40.clockInMs, st40.selectedTimezone || 'America/Los_Angeles');
          var coKey40 = co40.startKey + '::' + co40.endKey;
          Solari.Views.Approvals.setBillableCutoff(coKey40);
          Solari.UI.setView('approval-timesheets');
          var billHtml40 = document.getElementById('main-content').innerHTML;
          tcSummaryOk40 = Boolean(
            billHtml40.indexOf('Approval Center · Timecards') !== -1 &&
            billHtml40.indexOf('data-action="wfm-sched-drill"') !== -1 &&
            billHtml40.indexOf('data-action="open-timecard-modal"') === -1
          );
          Solari.App.openTimecardModal(sh40.employeeId, coKey40);
          var tcModalEl = document.querySelector('[data-timecard-modal="1"]');
          var tcModalHtml = tcModalEl ? tcModalEl.innerHTML : '';
          tcModalOk40 = Boolean(
            tcModalEl &&
            tcModalHtml.indexOf('data-action="open-shift-details-modal"') !== -1 &&
            tcModalHtml.indexOf('data-from-timecard="1"') !== -1
          );
          Solari.App.openShiftDetailsModal(sh40.id, true);
          var sdModalEl = document.querySelector('[data-shift-details-modal="1"]');
          tcDetailsBackOk40 = Boolean(sdModalEl && document.getElementById('sd-back-timecard-btn'));
          Solari.UI.closeModal();
        }

        Solari.Store.reportSentinelAlert({
          type: 'failed_status_sync',
          employeeName: 'QA Probe User',
          title: 'Wave 40 Bot Alert Check',
          message: 'Connectivity probe test alert inside Command Center.',
          detail: 'Wave 40 test'
        });
        Solari.Views.Admin.setSystemControlState({ tab: 'systems', alertFilter: 'all', alertSearch: '' });
        Solari.UI.setView('system-control');
        var sysHtml40 = document.getElementById('main-content').innerHTML;
        ccHealthOk40 = Boolean(
          document.getElementById('sysctl-health-meter') &&
          sysHtml40.indexOf('data-action="sysctl-tab"') !== -1 &&
          sysHtml40.indexOf('data-tab="bot-alerts"') !== -1
        );
        Solari.Views.Admin.setSystemControlState({ tab: 'bot-alerts' });
        Solari.UI.renderAll();
        var botHtml40 = document.getElementById('main-content').innerHTML;
        ccBotTabOk40 = Boolean(
          document.getElementById('sysctl-bot-alerts-panel') &&
          botHtml40.indexOf('Wave 40 Bot Alert Check') !== -1 &&
          botHtml40.indexOf('sysctl-toggle-chat-forward') !== -1
        );
        Solari.Views.Admin.setSystemControlState({ tab: 'systems' });
        Solari.Store.setRolePreview('Manager');
        Solari.UI.setView('system-control');
        ccRbacOk40 = !Solari.Store.isCommandCenterOwner() && !document.getElementById('sysctl-health-meter');
      } finally {
        Solari.UI.closeModal();
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 40 QA (Release v31 Timecard Drilldown + Command Center Health Meter & Bot Alerts Tab) passes',
        Boolean(tcSummaryOk40 && tcModalOk40 && tcDetailsBackOk40 && ccHealthOk40 && ccBotTabOk40 && ccRbacOk40),
        'tcSum=' + tcSummaryOk40 + ',tcMod=' + tcModalOk40 + ',tcBack=' + tcDetailsBackOk40 + ',health=' + ccHealthOk40 + ',bot=' + ccBotTabOk40 + ',rbac=' + ccRbacOk40);

      // Wave 41: Final Inspections Operations Hub SOP Workspace + Locked PT Date + Follow-Up Alerts + Airtable Codebook
      var fiFormOk41 = false;
      var fiDateLocked41 = false;
      var fiCodebookOk41 = false;
      var fiFollowUpOk41 = false;
      var fiOutboundOk41 = false;
      try {
        Solari.Store.setRolePreview('Admin');
        Solari.Store.setUsPortalBrowserConfig({ enabled: false, browserUrl: '', seatUrls: {}, seatPool: [] });
        Solari.Views.Workspace.setFiSubWorkflow('standard');
        Solari.Views.Workspace.selectWorkflow('ipermit-final-inspection');
        Solari.UI.setView('agent-workspace');
        var fiDefaultTab41 = Solari.Views.Workspace.getFiCodebookTab ? Solari.Views.Workspace.getFiCodebookTab() : '';
        if (Solari.Views.Workspace.setFiCodebookTab) {
          Solari.Views.Workspace.setFiCodebookTab('search');
          Solari.UI.renderAll();
        }
        var todayPt41 = Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles');
        var fiDateEl41 = document.getElementById('ws-fi-date');
        fiFormOk41 = Boolean(
          document.getElementById('form-ws-fi') &&
          document.getElementById('ws-fi-job') &&
          document.getElementById('ws-fi-address') &&
          document.getElementById('ws-fi-phone') &&
          document.getElementById('ws-fi-pref-date') &&
          document.getElementById('ws-fi-name') &&
          document.getElementById('ws-fi-ladder') &&
          document.getElementById('ws-fi-sys-loc') &&
          document.getElementById('ws-fi-gate-code') &&
          document.getElementById('ws-fi-inspector-req') &&
          document.getElementById('ws-fi-permit') &&
          document.getElementById('ws-fi-disposition')
        );
        fiDateLocked41 = Boolean(fiDateEl41 && fiDateEl41.readOnly === true && fiDateEl41.value === todayPt41);

        var rightPane41 = document.getElementById('ws-fi-airtable-pane');
        var rightHtml41 = rightPane41 ? rightPane41.innerHTML : '';
        fiCodebookOk41 = Boolean(
          fiDefaultTab41 === 'overview' &&
          Solari.Views.Workspace.getRightMode() === 'airtable' &&
          rightPane41 &&
          document.getElementById('ws-fi-cb-search') &&
          rightHtml41.indexOf('Lexington, MA (Town)') !== -1 &&
          rightHtml41.indexOf('Jetson Account') !== -1 &&
          rightHtml41.indexOf('US VPN Required') !== -1
        );

        var loggedFi41 = Solari.Store.addWorkspaceLog({
          workflowId: 'ipermit-final-inspection',
          jobNumber: '2499881',
          address: '34250 east St, Lexington, MA',
          phoneNumber: '(555) 010-2499',
          homeownerName: 'QA Test Homeowner',
          ladder: 'iPermit-Provided Ladder (Email Robert Magana)',
          systemLocation: 'Attic',
          gateCode: '#1234',
          inspectorRequired: 'Standard (No Tech)',
          permitNumber: 'LEX-991',
          disposition: 'Follow-Up Required',
          tags: ['2-Week Follow-Up', 'Ladder Needed']
        });
        var attemptedDateEdit41 = loggedFi41
          ? Solari.Store.updateWorkspaceLog(loggedFi41.id, { lockedDate: '2020-01-01', notes: 'locked check' })
          : null;
        Solari.UI.renderAll();
        var alertsHtml41 = (document.getElementById('ws-fi-followup-alerts') || {}).innerHTML || '';
        var resFu41 = loggedFi41 ? Solari.Store.resolveFiFollowUp(loggedFi41.id, 'Scheduled') : null;
        fiFollowUpOk41 = Boolean(
          loggedFi41 &&
          loggedFi41.needsFollowUp === true &&
          loggedFi41.lockedDate === todayPt41 &&
          attemptedDateEdit41 &&
          attemptedDateEdit41.lockedDate === todayPt41 &&
          alertsHtml41.indexOf('2499881') !== -1 &&
          resFu41 && resFu41.ok && resFu41.item.followUpResolved === true
        );

        Solari.Views.Workspace.setFiSubWorkflow('outbound');
        Solari.UI.renderAll();
        fiOutboundOk41 = Boolean(document.getElementById('ws-fi-ob-city'));
      } finally {
        Solari.Views.Workspace.setFiSubWorkflow('standard');
        Solari.Views.Workspace.exitMission();
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 41 QA (Final Inspections SOP Workspace, Locked PT Date, Follow-Up Alerts & Airtable Codebook) passes',
        Boolean(fiFormOk41 && fiDateLocked41 && fiCodebookOk41 && fiFollowUpOk41 && fiOutboundOk41),
        'form=' + fiFormOk41 + ',lockedDate=' + fiDateLocked41 + ',cb=' + fiCodebookOk41 + ',followUp=' + fiFollowUpOk41 + ',ob=' + fiOutboundOk41);

      // Wave 42: Live Read-Only Airtable Integration (City MUST DO, Contractor Notes, Logins & Contacts, All Bases Explorer)
      var liveBadgeOk42 = false;
      var liveRichFieldsOk42 = false;
      var liveLoginsOk42 = false;
      var liveExplorerOk42 = false;
      try {
        Solari.Store.setRolePreview('Admin');
        Solari.Store.setUsPortalBrowserConfig({ enabled: false, browserUrl: '', seatUrls: {}, seatPool: [] });
        Solari.Views.Workspace.setLiveAirtableData({
          ok: true,
          syncedAt: Date.now(),
          cities: [
            {
              city: 'Beverly Hills, CA',
              state: 'CA',
              county: 'Los Angeles',
              channel: 'portal',
              scheduleBy: 'Online Portal',
              mustDo: 'ALWAYS verify OG job card signed prior to final.',
              cityStep: 'Submit portal request 2 days out',
              contractorStep: 'Homeowner ladder required',
              cutoff: '3:00 PM',
              hours: '8 AM - 4 PM',
              phone: '310-555-0199',
              portalUrl: 'https://www.beverlyhills.org/permits',
              notes: 'Live Airtable city test note.'
            }
          ],
          contractors: [
            {
              contractor: 'ARS Rescue Rooter QA',
              state: 'CA',
              provideLadder: 'Yes',
              laddersPerDay: '4',
              advanceNotice: '1 week',
              hotTip: 'Call dispatch 48h prior for roof access.',
              notes: 'Live Airtable contractor note.'
            }
          ],
          portalLogins: [
            { city: 'Beverly Hills, CA', contractor: 'ARS', link: 'https://www.beverlyhills.org/permits', username: 'ipermit_bh', password: 'secret_qa_pass_42', notes: 'City portal login' }
          ],
          inspectors: [
            { name: 'Inspector Alex', city: 'Beverly Hills', email: 'alex@bh.gov', phone: '310-555-0112', notes: 'Morning slot' }
          ],
          procedures: [
            { name: 'Attic Access Verification', category: 'Final Inspections', notes: 'Never assume attic access.' }
          ],
          maPortalEntries: []
        });
        Solari.Views.Workspace.setFiSubWorkflow('standard');
        Solari.Views.Workspace.selectWorkflow('ipermit-final-inspection');
        Solari.Views.Workspace.setFiCodebookTab('search');
        Solari.Views.Workspace.setFiDraftState({ address: '90210 Beverly Hills, CA' });
        Solari.UI.setView('agent-workspace');
        var livePane42 = (document.getElementById('ws-fi-airtable-pane') || {}).innerHTML || '';
        liveBadgeOk42 = livePane42.indexOf('Live Airtable') !== -1 && livePane42.indexOf('AUTO-MATCH') !== -1;
        liveRichFieldsOk42 = Boolean(
          livePane42.indexOf('ALWAYS verify OG job card signed prior to final.') !== -1 &&
          livePane42.indexOf('3:00 PM') !== -1 &&
          livePane42.indexOf('Call dispatch 48h prior for roof access.') !== -1 &&
          livePane42.indexOf('Inspector Alex') !== -1
        );
        Solari.Views.Workspace.setFiCodebookTab('logins');
        Solari.UI.renderAll();
        var loginsHtml42 = (document.getElementById('ws-fi-airtable-pane') || {}).innerHTML || '';
        liveLoginsOk42 = loginsHtml42.indexOf('ipermit_bh') !== -1 && loginsHtml42.indexOf('Copy User') !== -1 && loginsHtml42.indexOf('Copy Pass') !== -1 && loginsHtml42.indexOf('secret_qa_pass_42') !== -1 && loginsHtml42.indexOf('••••••••') !== -1;

        Solari.Views.Workspace.setFiCodebookTab('explorer');
        Solari.UI.renderAll();
        liveExplorerOk42 = Boolean(document.getElementById('ws-fi-at-base-sel') && document.getElementById('ws-fi-at-table-sel') && document.getElementById('ws-fi-at-explorer-search'));
      } finally {
        Solari.Views.Workspace.setLiveAirtableData(null);
        Solari.Views.Workspace.setFiCodebookTab('search');
        Solari.Views.Workspace.resetFiDrafts();
        Solari.Views.Workspace.exitMission();
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 42 QA (Live Read-Only Airtable Integration, City/Contractor Schemas, Logins & All Bases Explorer) passes',
        Boolean(liveBadgeOk42 && liveRichFieldsOk42 && liveLoginsOk42 && liveExplorerOk42),
        'badge=' + liveBadgeOk42 + ',rich=' + liveRichFieldsOk42 + ',logins=' + liveLoginsOk42 + ',explorer=' + liveExplorerOk42);

      // Wave 43: Final Inspection UI Restructuring, Auto SOP Top Bar, Phone SLA Trigger, Contractor Code Auto-Search, User-Scoped Alerts & Removals
      var layoutHierarchyOk43 = false;
      var headerSopOk43 = false;
      var rightPortalToolsOk43 = false;
      var phoneTimerOk43 = false;
      var contractorAutoOk43 = false;
      var inspSyncOk43 = false;
      var userScopedAlertsOk43 = false;
      var removalsCleanOk43 = false;
      var st43 = Solari.Store.getState();
      var origEmpId43 = st43.activeEmployeeId;
      try {
        Solari.Store.setRolePreview('Admin');
        Solari.Views.Workspace.setLiveAirtableData({
          ok: true,
          syncedAt: Date.now(),
          cities: [
            {
              id: 'recCity43',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tblv0k58UhysHhnBa/recCity43',
              city: 'Beverly Hills, CA',
              state: 'CA',
              channel: 'portal',
              portalUrl: 'https://ipermitpro.com'
            }
          ],
          contractors: [
            {
              id: 'recCt43',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/recCt43',
              contractor: 'HVAC ALLIANCE EXPERT, INC. (1041772)',
              contractorCode: '1041772',
              contractorCodes: ['1041772'],
              provideLadder: 'YES - CONTR. DROPS LADDER OFF',
              laddersPerDay: '1 Ladder',
              advanceNotice: '1-2 Weeks',
              hotTip: 'NOTIFY CONTRACTOR OF ALL INSPECTIONS',
              notes: 'Notify contractor info@hvacallianceexpert.com',
              state: 'CA'
            },
            {
              id: 'recYaKR2Qh7bBF59V',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/viwD9IFEpRFr7Zcbr/recYaKR2Qh7bBF59V',
              contractor: 'JETSON HOME - MASSACHUSETTS (cs-103140)',
              contractorCode: 'cs-103140',
              contractorCodes: ['cs-103140'],
              provideLadder: 'YES - CONTR. WILL SET UP LADDER',
              laddersPerDay: '1 Ladder',
              advanceNotice: '1 Week',
              hotTip: 'NO MAIL CERTIFIED LETTER',
              notes: 'Main Contact: Joseph DeNatale',
              state: 'MA'
            }
          ],
          portalLogins: [],
          inspectors: [],
          procedures: [],
          maPortalEntries: []
        });
        Solari.Views.Workspace.setFiSubWorkflow('standard');
        Solari.Views.Workspace.selectWorkflow('ipermit-final-inspection');
        Solari.Views.Workspace.setFiCodebookTab('search');
        Solari.UI.setView('agent-workspace');

        var timerInitialOff43 = Boolean(Solari.Views.Workspace.isAhtRunning() === false);
        var wsHtml43 = document.getElementById('main-content').innerHTML;
        var idxJob43 = wsHtml43.indexOf('id="ws-fi-job"');
        var idxPhone43 = wsHtml43.indexOf('id="ws-fi-phone"');
        var idxCode43 = wsHtml43.indexOf('id="ws-fi-contractor-code"');
        var idxCap43 = wsHtml43.indexOf('id="form-ws-fi"');
        var idxSla43 = wsHtml43.indexOf('class="mc-sla-monitor"');
        layoutHierarchyOk43 = Boolean(
          idxJob43 !== -1 && idxPhone43 > idxJob43 && idxCode43 > idxPhone43 && idxCap43 > idxCode43 && idxSla43 > idxCap43 &&
          document.querySelectorAll('#ws-fi-phone').length === 1
        );

        var topStrip43 = document.querySelector('.mc-toolbar-strip');
        var hiddenByDefault43 = !document.getElementById('ws-mc-sop-drawer');
        Solari.Views.Workspace.toggleSop();
        Solari.UI.renderAll();
        var sopDrawerShown43 = Boolean(document.getElementById('ws-mc-sop-drawer') && document.getElementById('ws-mc-sop-drawer').innerHTML.indexOf('FINAL INSPECTION') !== -1);
        headerSopOk43 = Boolean(topStrip43 && document.getElementById('ws-mc-sop-top-btn') && hiddenByDefault43 && sopDrawerShown43);

        var rightPaneEl43 = document.getElementById('ws-fi-airtable-pane');
        var atToolbarEl43 = rightPaneEl43 ? rightPaneEl43.querySelector('.fi-at-toolbar') : null;
        rightPortalToolsOk43 = Boolean(
          atToolbarEl43 &&
          atToolbarEl43.querySelector('#ws-fi-cb-search') &&
          atToolbarEl43.querySelector('#ws-fi-portal-tools') &&
          atToolbarEl43.innerHTML.indexOf('https://ipermitpro.com') !== -1
        );

        var phoneEl43 = document.getElementById('ws-fi-phone');
        phoneEl43.value = '(310) 555-0188';
        phoneEl43.dispatchEvent(new Event('input', { bubbles: true }));
        phoneTimerOk43 = Boolean(timerInitialOff43 && Solari.Views.Workspace.isAhtRunning() === true);

        var codeEl43 = document.getElementById('ws-fi-contractor-code');
        codeEl43.value = '1041772';
        codeEl43.dispatchEvent(new Event('input', { bubbles: true }));
        var matchBoxHtml43 = (document.getElementById('ws-fi-contractor-match-box') || {}).innerHTML || '';
        var linkBarHtml43 = (document.getElementById('ws-fi-at-direct-link-bar') || {}).innerHTML || '';
        var csMatch1 = Solari.Views.Workspace.findMatchedContractorsByCode('CS-103140');
        var csMatch2 = Solari.Views.Workspace.findMatchedContractorsByCode('103140');
        var jetsonPrefixOk43 = Boolean(
          typeof Solari.Store.isCloudSyncEnabled === 'function' &&
          typeof Solari.Store.getApiBaseUrl === 'function' &&
          csMatch1.length && csMatch1[0].contractor === 'JETSON HOME - MASSACHUSETTS (cs-103140)' &&
          String(csMatch1[0].recordUrl || '').indexOf('viwD9IFEpRFr7Zcbr/recYaKR2Qh7bBF59V') !== -1 &&
          csMatch2.length && csMatch2[0].contractor === 'JETSON HOME - MASSACHUSETTS (cs-103140)'
        );

        contractorAutoOk43 = Boolean(
          matchBoxHtml43.indexOf('HVAC ALLIANCE EXPERT') !== -1 &&
          matchBoxHtml43.indexOf('NOTIFY CONTRACTOR OF ALL INSPECTIONS') !== -1 &&
          matchBoxHtml43.indexOf('https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/recCt43') !== -1 &&
          linkBarHtml43.indexOf('https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/recCt43') !== -1 &&
          jetsonPrefixOk43
        );

        var inspEl43 = document.getElementById('ws-fi-inspector-req');
        inspEl43.value = 'Contractor Tech On-Site';
        inspEl43.dispatchEvent(new Event('change', { bubbles: true }));
        inspSyncOk43 = Boolean(document.getElementById('ws-fi-insp-sync-badge'));

        var ownerEmp43 = Solari.Store.getActiveEmployee();
        var otherEmp43 = (st43.employees || []).find(function (e) { return e && ownerEmp43 && e.id !== ownerEmp43.id && e.status === 'Active'; });
        var fuJobOwner43 = Solari.Store.addWorkspaceLog({
          workflowId: 'ipermit-final-inspection',
          jobNumber: '4399111',
          contractorCode: '1041772',
          phoneNumber: '(310) 555-0188',
          homeownerName: 'Owner Scoped Test',
          disposition: 'Follow-Up Required',
          tags: ['Follow-Up 24h']
        });
        Solari.UI.renderAll();
        var ownerAlerts43 = (document.getElementById('ws-fi-followup-alerts') || {}).innerHTML || '';
        var otherAlerts43 = '';
        if (otherEmp43) {
          Solari.Store.setActiveEmployee(otherEmp43.id);
          Solari.UI.renderAll();
          otherAlerts43 = (document.getElementById('ws-fi-followup-alerts') || {}).innerHTML || '';
        }
        userScopedAlertsOk43 = Boolean(
          fuJobOwner43 &&
          ownerAlerts43.indexOf('4399111') !== -1 &&
          (!otherEmp43 || otherAlerts43.indexOf('4399111') === -1)
        );

        var fullHtml43 = document.getElementById('main-content').innerHTML;
        removalsCleanOk43 = Boolean(
          fullHtml43.indexOf('Same-Day Production SLA') === -1 &&
          fullHtml43.indexOf('mc-sla-banner') === -1 &&
          fullHtml43.indexOf('mc-us-browser-iframe') === -1 &&
          fullHtml43.indexOf('us-browser') === -1 &&
          fullHtml43.indexOf('fi-simulator') === -1
        );
      } finally {
        st43.activeEmployeeId = origEmpId43;
        Solari.Views.Workspace.setLiveAirtableData(null);
        Solari.Views.Workspace.resetFiDrafts();
        Solari.Views.Workspace.exitMission();
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 43 QA (FI Hierarchy, Auto-Hide SOP Top Bar, Right Portal Tools, Phone SLA, Contractor Code Lookup, User-Scoped Alerts & Removals) passes',
        Boolean(layoutHierarchyOk43 && headerSopOk43 && rightPortalToolsOk43 && phoneTimerOk43 && contractorAutoOk43 && inspSyncOk43 && userScopedAlertsOk43 && removalsCleanOk43),
        'hier=' + layoutHierarchyOk43 + ',sop=' + headerSopOk43 + ',portals=' + rightPortalToolsOk43 + ',phone=' + phoneTimerOk43 + ',ct=' + contractorAutoOk43 + ',insp=' + inspSyncOk43 + ',alerts=' + userScopedAlertsOk43 + ',rem=' + removalsCleanOk43);

      // Wave 44: Contractor Overview (Auto-Matched Only) & Modal Follow-Up Ledger
      var overviewOnlyOk44 = false;
      var modalLedgerOk44 = false;
      var modalLoadCloseOk44 = false;
      try {
        Solari.Store.setRolePreview('Admin');
        Solari.Views.Workspace.setLiveAirtableData({
          ok: true,
          syncedAt: Date.now(),
          cities: [
            {
              id: 'recCityBH44',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tblv0k58UhysHhnBa/viwJEuf1f8UnMMFKn/recCityBH44',
              city: 'Beverly Hills, CA',
              state: 'CA',
              channel: 'portal',
              mustDo: 'BH MUST DO ONLY',
              portalUrl: 'https://ipermitpro.com'
            },
            {
              id: 'recCityOther44',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tblv0k58UhysHhnBa/viwJEuf1f8UnMMFKn/recCityOther44',
              city: 'Unrelated Town, TX',
              state: 'TX',
              channel: 'phone',
              mustDo: 'SHOULD NOT LEAK IN OVERVIEW'
            }
          ],
          contractors: [
            {
              id: 'recYaKR2Qh7bBF59V',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/viwD9IFEpRFr7Zcbr/recYaKR2Qh7bBF59V',
              contractor: 'JETSON HOME - MASSACHUSETTS (cs-103140)',
              contractorCode: 'cs-103140',
              contractorCodes: ['cs-103140'],
              state: 'MA',
              hotTip: 'JETSON OVERVIEW MATCH'
            },
            {
              id: 'recOtherCt44',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/viwD9IFEpRFr7Zcbr/recOtherCt44',
              contractor: 'HVAC ALLIANCE EXPERT, INC. (1041772)',
              contractorCode: '1041772',
              contractorCodes: ['1041772'],
              state: 'CA',
              hotTip: 'UNRELATED CONTRACTOR LEAK'
            }
          ],
          portalLogins: [],
          inspectors: [],
          procedures: [],
          maPortalEntries: []
        });
        Solari.Views.Workspace.setFiSubWorkflow('standard');
        Solari.Views.Workspace.selectWorkflow('ipermit-final-inspection');
        Solari.Views.Workspace.setFiCodebookTab('overview');
        Solari.Views.Workspace.setFiDraftState({ address: '123 Rodeo Dr, Beverly Hills, CA', contractorCode: 'CS-103140' });
        Solari.UI.setView('agent-workspace');
        var ovEl44 = document.getElementById('ws-fi-overview-pane');
        var ovHtml44 = ovEl44 ? ovEl44.innerHTML : '';
        overviewOnlyOk44 = Boolean(
          ovEl44 &&
          ovHtml44.indexOf('JETSON HOME - MASSACHUSETTS (cs-103140)') !== -1 &&
          ovHtml44.indexOf('Beverly Hills, CA') !== -1 &&
          ovHtml44.indexOf('Unrelated Town, TX') === -1 &&
          ovHtml44.indexOf('SHOULD NOT LEAK IN OVERVIEW') === -1 &&
          ovHtml44.indexOf('HVAC ALLIANCE EXPERT') === -1 &&
          ovHtml44.indexOf('UNRELATED CONTRACTOR LEAK') === -1
        );

        var fuLog44 = Solari.Store.addWorkspaceLog({
          workflowId: 'ipermit-final-inspection',
          jobNumber: '4455667',
          contractorCode: 'CS-103140',
          homeownerName: 'Modal Ledger Test',
          address: '123 Rodeo Dr, Beverly Hills, CA',
          phoneNumber: '(310) 555-0144',
          permitNumber: 'BH-445',
          disposition: 'Follow-Up Required',
          tags: ['Follow-Up 24h', 'Ladder Needed', 'Extra Tag']
        });
        Solari.UI.renderAll();
        var openBtn44 = document.querySelector('[data-action="ws-fi-open-followup-modal"]');
        if (openBtn44) openBtn44.click();
        var mb44 = document.getElementById('modal-backdrop');
        var modalCard44 = mb44 ? mb44.querySelector('.modal') : null;
        var root44 = document.getElementById('ws-fi-ledger-modal-root');
        var rootHtml44 = root44 ? root44.innerHTML : '';
        var detailBtn44 = root44 ? root44.querySelector('[data-action="ws-fi-ledger-toggle-detail"][data-log-id="' + fuLog44.id + '"]') : null;
        if (detailBtn44) detailBtn44.click();
        var rootNow44 = document.getElementById('ws-fi-ledger-modal-root');
        var rootHtmlExp44 = rootNow44 ? rootNow44.innerHTML : '';
        modalLedgerOk44 = Boolean(
          mb44 && !mb44.hidden &&
          modalCard44 && modalCard44.classList.contains('modal-wide') &&
          rootNow44 &&
          rootHtml44.indexOf('4455667') !== -1 &&
          rootHtml44.indexOf('+1 more') !== -1 &&
          rootNow44.querySelectorAll('.fi-fu-table thead th').length === 5 &&
          rootHtmlExp44.indexOf('BH-445') !== -1
        );
        var loadBtn44 = document.querySelector('#ws-fi-ledger-modal-root [data-action="ws-fi-load-log"][data-log-id="' + fuLog44.id + '"]');
        if (loadBtn44) loadBtn44.click();
        modalLoadCloseOk44 = Boolean(
          mb44 && mb44.hidden &&
          modalCard44 && !modalCard44.classList.contains('modal-wide') &&
          Solari.Views.Workspace.getFiEditingLogId() === fuLog44.id
        );
      } finally {
        if (Solari.UI.closeModal) Solari.UI.closeModal();
        Solari.Views.Workspace.setLiveAirtableData(null);
        Solari.Views.Workspace.setFiCodebookTab('search');
        Solari.Views.Workspace.resetFiDrafts();
        Solari.Views.Workspace.exitMission();
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 44 QA (Contractor Overview Auto-Matched Only & Wide Modal Follow-Up Ledger) passes',
        Boolean(overviewOnlyOk44 && modalLedgerOk44 && modalLoadCloseOk44),
        'overview=' + overviewOnlyOk44 + ',modal=' + modalLedgerOk44 + ',loadClose=' + modalLoadCloseOk44);

      // Wave 45: Inspection Workspace Sections, Order, Templates, Summary Copy & Auto-Clear on New Job
      var orderOk45 = false;
      var sectionsOk45 = false;
      var templatesOk45 = false;
      var summaryCopyOk45 = false;
      var autoClearOk45 = false;
      try {
        Solari.Store.setRolePreview('Admin');
        Solari.Views.Workspace.setFiSubWorkflow('standard');
        Solari.Views.Workspace.startMission('ipermit-final-inspection');
        Solari.UI.setView('agent-workspace');

        var defTab45 = Solari.Views.Workspace.getFiCodebookTab ? Solari.Views.Workspace.getFiCodebookTab() : '';
        var ovPane45 = document.getElementById('ws-fi-overview-pane');
        var ovHtml45 = ovPane45 ? ovPane45.innerHTML : '';
        var idxAddrOv45 = ovHtml45.indexOf('id="ws-fi-overview-address"');
        var idxCtOv45 = ovHtml45.indexOf('id="ws-fi-overview-contractor"');
        orderOk45 = Boolean(defTab45 === 'overview' && idxAddrOv45 !== -1 && idxCtOv45 > idxAddrOv45);

        var formHtml45 = (document.getElementById('form-ws-fi') || {}).innerHTML || '';
        var iHo45 = formHtml45.indexOf('id="ws-fi-sec-ho"');
        var iDet45 = formHtml45.indexOf('id="ws-fi-sec-details"');
        var iSum45 = formHtml45.indexOf('id="ws-fi-sec-summary"');
        var hoEl45 = document.getElementById('ws-fi-sec-ho');
        var detEl45 = document.getElementById('ws-fi-sec-details');
        var sumEl45 = document.getElementById('ws-fi-sec-summary');
        sectionsOk45 = Boolean(
          iHo45 !== -1 && iDet45 > iHo45 && iSum45 > iDet45 &&
          hoEl45 && hoEl45.innerHTML.indexOf('H/O Information Page') !== -1 &&
          detEl45 && detEl45.innerHTML.indexOf('Inspection Details') !== -1 &&
          detEl45.querySelector('#ws-fi-job-source') &&
          detEl45.querySelector('#ws-fi-insp-type') &&
          detEl45.querySelector('#ws-fi-sched-channel') &&
          detEl45.querySelector('#ws-fi-pref-date') &&
          detEl45.querySelector('#ws-fi-backup-date') &&
          sumEl45 && sumEl45.querySelector('#ws-fi-tpl-select') &&
          sumEl45.querySelector('#ws-fi-summary-notes') &&
          sumEl45.querySelector('#ws-fi-notes') &&
          sumEl45.querySelector('[data-action="ws-fi-copy-inspection-summary"]') &&
          sumEl45.querySelector('[data-action="ws-fi-copy-card"]') &&
          sumEl45.querySelector('[data-action="ws-fi-copy-ext-notes"]')
        );

        var sampleVals45 = {
          jobNumber: '2500999',
          jobSource: 'Phone Call',
          homeownerName: 'Jane Doe',
          address: '34250 East St, Beverly Hills, CA',
          phoneNumber: '(310) 555-0199',
          email: 'jane@example.com',
          inspectionType: 'Final',
          schedulingChannel: 'Portal Scheduling',
          preferredDate: '2026-12-22',
          backupDate: '2026-12-24',
          followUpDueDate: '2026-12-29',
          confirmationMethod: 'TEXT CONF - PHONE NUMBER',
          permitStatus: 'On Hand (Ready)',
          ladder: 'Contractor Ladder',
          gateCode: '78221'
        };
        var tpl1Text45 = Solari.Views.Workspace.buildFiTemplateNotes('phone-call', sampleVals45, { city: 'Beverly Hills, CA' });
        var tpl2Text45 = Solari.Views.Workspace.buildFiTemplateNotes('future-date', Object.assign({}, sampleVals45, { ladder: 'No Ladder Needed', gateCode: '' }), { city: 'Beverly Hills, CA' });
        var tplSel45 = document.getElementById('ws-fi-tpl-select');
        var sumNotesEl45 = document.getElementById('ws-fi-summary-notes');
        if (sumNotesEl45) {
          sumNotesEl45.value = 'Agent custom edited note';
          sumNotesEl45.dispatchEvent(new Event('input', { bubbles: true }));
        }
        var editedPersisted45 = Boolean(Solari.Views.Workspace.isFiSummaryNotesEdited && Solari.Views.Workspace.isFiSummaryNotesEdited() === true);
        if (tplSel45) {
          tplSel45.value = 'future-date';
          tplSel45.dispatchEvent(new Event('change', { bubbles: true }));
        }
        templatesOk45 = Boolean(
          tpl1Text45.indexOf('PER PHONE CALL, (Jane Doe, 34250 East St, Beverly Hills, CA, (310) 555-0199), H/O HAS PERMIT DOCS, SCHED FINAL INSPECTION 2026-12-22 (VIA CITY PORTAL), CONTRACTOR WILL PROVIDE LADDER, GATE CODE 78221, WILL SEND CONF: TEXT CONF - (310) 555-0199.') !== -1 &&
          tpl2Text45.indexOf('PER JOTFORM, HOMEOWNER (Jane Doe, 34250 East St, Beverly Hills, CA, jane@example.com) WILL SCHEDULE THE INSPECTION FOR 2026-12-22 WHEN DATE IS AVAILABLE. SET FUTURE DATE 2026-12-29, WILL SEND THE PERMIT VIA EMAIL (jane@example.com), NO LADDER NEEDED, NO GATE CODE, TEXT CONF - (310) 555-0199.') !== -1 &&
          editedPersisted45 &&
          document.getElementById('ws-fi-summary-notes') &&
          document.getElementById('ws-fi-summary-notes').value.indexOf('PER JOTFORM, HOMEOWNER') !== -1
        );

        var copy9Text45 = Solari.Views.Workspace.buildFiInspectionSummaryText(sampleVals45);
        summaryCopyOk45 = Boolean(
          copy9Text45.indexOf('1. Job Number: 2500999') !== -1 &&
          copy9Text45.indexOf('2. Job Source: Per Phone Call') !== -1 &&
          copy9Text45.indexOf('3. Inspection Details (H/O): Jane Doe, 34250 East St, Beverly Hills, CA, (310) 555-0199') !== -1 &&
          copy9Text45.indexOf('4. Inspection Type: Final') !== -1 &&
          copy9Text45.indexOf('5. Scheduling Channel: Portal Scheduling') !== -1 &&
          copy9Text45.indexOf('6. Permit Status: H/O has permit') !== -1 &&
          copy9Text45.indexOf('7. Ladder Status: Contractor will provide') !== -1 &&
          copy9Text45.indexOf('8. Gate Code / Access Instructions: 78221') !== -1 &&
          copy9Text45.indexOf('9. Homeowner Confirmation: TEXT CONF - (310) 555-0199') !== -1
        );

        var jobEl45 = document.getElementById('ws-fi-job');
        var nameEl45 = document.getElementById('ws-fi-name');
        var addrEl45 = document.getElementById('ws-fi-address');
        var codeEl45 = document.getElementById('ws-fi-contractor-code');
        var notesEl45 = document.getElementById('ws-fi-notes');
        if (jobEl45) jobEl45.value = '2500999';
        if (nameEl45) nameEl45.value = 'Dirty Name';
        if (addrEl45) addrEl45.value = '999 Dirty Blvd, Beverly Hills, CA';
        if (codeEl45) codeEl45.value = 'CS-103140';
        if (notesEl45) notesEl45.value = 'Dirty Call Note';
        Solari.Views.Workspace.setFiDraftState({ address: '999 Dirty Blvd, Beverly Hills, CA', contractorCode: 'CS-103140' });
        var newBtn45 = document.querySelector('[data-action="ws-mc-new"]');
        if (newBtn45) newBtn45.click();
        autoClearOk45 = Boolean(
          (!document.getElementById('ws-fi-job') || document.getElementById('ws-fi-job').value === '') &&
          (!document.getElementById('ws-fi-name') || document.getElementById('ws-fi-name').value === '') &&
          (!document.getElementById('ws-fi-address') || document.getElementById('ws-fi-address').value === '') &&
          (!document.getElementById('ws-fi-contractor-code') || document.getElementById('ws-fi-contractor-code').value === '') &&
          (!document.getElementById('ws-fi-notes') || document.getElementById('ws-fi-notes').value === '') &&
          Solari.Views.Workspace.isFiSummaryNotesEdited() === false &&
          (Solari.Views.Workspace.getFiSelectedTags ? Solari.Views.Workspace.getFiSelectedTags().length === 0 : true)
        );
      } finally {
        Solari.Views.Workspace.resetFiDrafts();
        Solari.Views.Workspace.exitMission();
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 45 QA (Inspection Workspace Order, Sections, Templates, 9-Item Summary Copy & Auto-Clear) passes',
        Boolean(orderOk45 && sectionsOk45 && templatesOk45 && summaryCopyOk45 && autoClearOk45),
        'order=' + orderOk45 + ',sec=' + sectionsOk45 + ',tpl=' + templatesOk45 + ',copy9=' + summaryCopyOk45 + ',clear=' + autoClearOk45);

      // Wave 46: Permit Application Reconstruction (Airtable Auto-Match, Site Plan Generator PDF & PDF Reader/Editor)
      var paLayoutOk46 = false;
      var paAirtableMatchOk46 = false;
      var paSitePlanOk46 = false;
      var paPdfEditorOk46 = false;
      var paSaveLogOk46 = false;
      try {
        Solari.Store.setRolePreview('Admin');
        Solari.Views.Workspace.setLiveAirtableData({
          ok: true,
          syncedAt: Date.now(),
          cities: [
            {
              id: 'recCityBH46',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tblv0k58UhysHhnBa/viwJEuf1f8UnMMFKn/recCityBH46',
              city: 'Beverly Hills, CA',
              state: 'CA',
              channel: 'portal',
              mustDo: 'BH PERMIT APP RULE'
            }
          ],
          contractors: [
            {
              id: 'recYaKR2Qh7bBF59V',
              recordUrl: 'https://airtable.com/app2IR5bEsg3r9FHh/tbleB7x3CGKbV9wNc/viwD9IFEpRFr7Zcbr/recYaKR2Qh7bBF59V',
              contractor: 'JETSON HOME - MASSACHUSETTS (cs-103140)',
              contractorCode: 'cs-103140',
              contractorCodes: ['cs-103140'],
              state: 'MA',
              hotTip: 'PA JETSON MATCH'
            }
          ],
          portalLogins: [],
          inspectors: [],
          procedures: [],
          maPortalEntries: []
        });
        Solari.Views.Workspace.selectWorkflow('ipermit-permit-application');
        Solari.UI.setView('agent-workspace');
        paLayoutOk46 = Boolean(
          Solari.Views.Workspace.getRightMode() === 'airtable' &&
          Solari.Views.Workspace.getFiCodebookTab() === 'overview' &&
          document.getElementById('ws-pa-job') &&
          document.getElementById('ws-pa-contractor-code') &&
          document.getElementById('ws-pa-address') &&
          document.getElementById('ws-pa-sec-siteplan') &&
          document.getElementById('ws-pa-sec-pdf') &&
          !document.getElementById('mc-us-browser-iframe')
        );

        var paCodeEl46 = document.getElementById('ws-pa-contractor-code');
        if (paCodeEl46) {
          paCodeEl46.value = 'CS-103140';
          paCodeEl46.dispatchEvent(new Event('input', { bubbles: true }));
        }
        var paAddrEl46 = document.getElementById('ws-pa-address');
        if (paAddrEl46) {
          paAddrEl46.value = '1045 23rd Street, Beverly Hills, CA';
          paAddrEl46.dispatchEvent(new Event('input', { bubbles: true }));
        }
        Solari.UI.renderAll();
        var paOvHtml46 = (document.getElementById('ws-fi-overview-pane') || {}).innerHTML || '';
        var idxPaAddr46 = paOvHtml46.indexOf('id="ws-fi-overview-address"');
        var idxPaCt46 = paOvHtml46.indexOf('id="ws-fi-overview-contractor"');
        paAirtableMatchOk46 = Boolean(
          idxPaAddr46 !== -1 && idxPaCt46 > idxPaAddr46 &&
          paOvHtml46.indexOf('Beverly Hills, CA') !== -1 &&
          paOvHtml46.indexOf('JETSON HOME - MASSACHUSETTS (cs-103140)') !== -1
        );

        // Synthetic aerial photo with bright white roof + red X marker
        var synCanvas46 = document.createElement('canvas');
        synCanvas46.width = 240;
        synCanvas46.height = 240;
        var synCtx46 = synCanvas46.getContext('2d');
        synCtx46.fillStyle = '#3f5c3a';
        synCtx46.fillRect(0, 0, 240, 240);
        synCtx46.fillStyle = '#f8fafc';
        synCtx46.fillRect(60, 45, 120, 140);
        synCtx46.strokeStyle = '#dc2626';
        synCtx46.lineWidth = 6;
        synCtx46.beginPath();
        synCtx46.moveTo(110, 95); synCtx46.lineTo(132, 117);
        synCtx46.moveTo(132, 95); synCtx46.lineTo(110, 117);
        synCtx46.stroke();
        var synUrl46 = synCanvas46.toDataURL('image/png');
        Solari.Views.Workspace.setPaDraftState({
          jobId: '2280961',
          homeowner: 'STEVEN CHEN',
          scope: 'CHANGEOUT (2) HEAT PUMP PACKAGE UNITS ON ROOF',
          siteImageDataUrl: synUrl46,
          siteImageMeta: { label: 'QA Synthetic Satellite', width: 240, height: 240 }
        });

        var spBytes46 = Solari.PermitTools.exportSitePlanPdfBytes();
        var spIsPdf46 = Boolean(
          spBytes46 && spBytes46.length > 500 &&
          spBytes46[0] === 37 && spBytes46[1] === 80 && spBytes46[2] === 68 && spBytes46[3] === 70
        );
        var spHtmlCheck46 = false;
        Solari.PermitTools.openSitePlanModal({
          jobId: '2280961',
          homeowner: 'STEVEN CHEN',
          address: '1045 23rd Street, Santa Monica, CA, 90403',
          scope: 'CHANGEOUT (2) HEAT PUMP PACKAGE UNITS ON ROOF',
          imageDataUrl: synUrl46
        });
        // Also test blank modal synchronously + PDF bytes check
        var spSampleBytes46 = Solari.PermitTools.buildSamplePermitPolicyPdfBytes();
        spHtmlCheck46 = Boolean(
          spSampleBytes46 && spSampleBytes46.length > 500 &&
          spSampleBytes46[0] === 37 && spSampleBytes46[1] === 80 && spSampleBytes46[2] === 68 && spSampleBytes46[3] === 70
        );
        paSitePlanOk46 = Boolean(spIsPdf46 && spHtmlCheck46 && typeof Solari.PermitTools.openSitePlanModal === 'function');

        Solari.PermitTools.openPdfEditorModal({ loadSample: true });
        var pdfRoot46 = document.getElementById('ws-pdf-editor-modal-root');
        var pdfBase46 = document.getElementById('ws-pdf-base-canvas');
        var pdfAnnot46 = document.getElementById('ws-pdf-annot-canvas');
        var addedAnnot46 = Solari.PermitTools.addPdfAnnotationForTest({ type: 'text', x: 100, y: 120, text: 'QA Approved' });
        var addedCheck46 = Solari.PermitTools.addPdfAnnotationForTest({ type: 'check', x: 70, y: 560 });
        var edFallback46 = Solari.PermitTools.getPdfEditorState();
        paPdfEditorOk46 = Boolean(
          pdfRoot46 && pdfBase46 && pdfAnnot46 &&
          addedAnnot46 && addedCheck46 &&
          edFallback46 && edFallback46.pageCount >= 1
        );
        Solari.UI.closeModal();

        var logsBefore46 = (Solari.Store.getState().workspaceLogs || []).length;
        var paJobIn46 = document.getElementById('ws-pa-job');
        if (paJobIn46) paJobIn46.value = '2280961';
        var paSubBtn46 = document.querySelector('[data-action="ws-mc-submit-disp"][data-disp="Submitted"]');
        if (paSubBtn46) paSubBtn46.click();
        var logsAfter46 = Solari.Store.getState().workspaceLogs || [];
        var savedPa46 = logsAfter46[0];
        paSaveLogOk46 = Boolean(
          logsAfter46.length === logsBefore46 + 1 &&
          savedPa46 &&
          savedPa46.workflowId === 'ipermit-permit-application' &&
          savedPa46.jobNumber === '2280961' &&
          savedPa46.contractorCode === 'CS-103140' &&
          String(savedPa46.address || '').indexOf('Beverly Hills') !== -1 &&
          (!document.getElementById('ws-pa-job') || document.getElementById('ws-pa-job').value === '')
        );
      } finally {
        Solari.UI.closeModal();
        Solari.Views.Workspace.setLiveAirtableData(null);
        Solari.Views.Workspace.resetPaDrafts();
        Solari.Views.Workspace.resetFiDrafts();
        Solari.Views.Workspace.exitMission();
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 46 QA (Permit Application Airtable Auto-Match, Site Plan Generator PDF & PDF Reader/Editor) passes',
        Boolean(paLayoutOk46 && paAirtableMatchOk46 && paSitePlanOk46 && paPdfEditorOk46 && paSaveLogOk46),
        'layout=' + paLayoutOk46 + ',match=' + paAirtableMatchOk46 + ',sp=' + paSitePlanOk46 + ',pdf=' + paPdfEditorOk46 + ',save=' + paSaveLogOk46);

      // Wave 47: Digital Site Plan Module (Google Earth, Ruler, Scope 'like for like', Pages-Style Objects, Gemini Auto-Draw, Clear All + Undo & '[Job#] Site Plan.pdf')
      var earthOk47 = false;
      var scopeOk47 = false;
      var objectsOk47 = false;
      var copyClearUndoOk47 = false;
      var exportNamePdfOk47 = false;
      try {
        var geUrl47 = Solari.PermitTools.getGoogleEarthUrl('1045 23rd Street, Santa Monica, CA, 90403');
        var svUrl47 = Solari.PermitTools.getGoogleStreetViewUrl('1045 23rd Street, Santa Monica, CA, 90403', { lat: 34.032, lon: -118.477 });
        var rulerFt47 = Solari.PermitTools.measureAerialDistanceFt({ x: 0, y: 0 }, { x: 100, y: 0 }, 0.28);
        earthOk47 = Boolean(
          geUrl47.indexOf('earth.google.com/web/search/') !== -1 &&
          svUrl47.indexOf('map_action=pano') !== -1 &&
          rulerFt47 === 28
        );

        var scChg47 = Solari.PermitTools.formatSitePlanScope('Change out two heat pump package units on roof', 'changeout');
        var scNew47 = Solari.PermitTools.formatSitePlanScope('Install new split heat pump system', 'new');
        scopeOk47 = Boolean(
          scChg47.indexOf('SCOPE:') === 0 && /like for like/i.test(scChg47) &&
          scNew47.indexOf('SCOPE:') === 0 && !/like for like/i.test(scNew47)
        );

        Solari.PermitTools.openSitePlanModal({
          jobId: '2280961',
          homeowner: 'STEVEN CHEN',
          address: '1045 23rd Street, Santa Monica, CA, 90403',
          scope: 'Change out (2) heat pump package units on roof',
          jobType: 'changeout',
          buildingType: 'SFR'
        });
        var st47 = Solari.PermitTools.getSitePlanState();
        var objs47 = st47.objects || [];
        var hasKind = function (k, role) {
          return objs47.some(function (o) { return o && o.kind === k && (!role || o.role === role); });
        };
        objectsOk47 = Boolean(
          document.getElementById('ws-sp-gemini-draw') &&
          document.getElementById('ws-sp-clear-all') &&
          document.getElementById('ws-sp-ref-drawer') &&
          document.getElementById('ws-sp-inspector') &&
          hasKind('header') &&
          hasKind('polygon', 'propertyLine') &&
          hasKind('polygon', 'building') &&
          hasKind('rect', 'equipment') &&
          hasKind('line', 'setback') &&
          hasKind('line', 'street') &&
          hasKind('north') &&
          hasKind('text', 'buildingLabel')
        );

        var baseCount47 = objs47.length;
        var added47 = Solari.PermitTools.addSitePlanObject({ kind: 'rect', role: 'equipment', x: 350, y: 500, w: 24, h: 24, fill: '#000000', stroke: '#000000' });
        Solari.PermitTools.copySelectedSitePlanObject();
        var pasted47 = Solari.PermitTools.pasteSitePlanObject();
        var afterPasteCount47 = Solari.PermitTools.getSitePlanState().objects.length;
        var clearedOk47 = Solari.PermitTools.clearAllSitePlanObjects({ skipConfirm: true });
        var afterClearCount47 = Solari.PermitTools.getSitePlanState().objects.length;
        var undoneOk47 = Solari.PermitTools.undoSitePlan();
        var afterUndoCount47 = Solari.PermitTools.getSitePlanState().objects.length;
        copyClearUndoOk47 = Boolean(
          added47 && pasted47 &&
          afterPasteCount47 === baseCount47 + 2 &&
          clearedOk47 && afterClearCount47 === 0 &&
          undoneOk47 && afterUndoCount47 === baseCount47 + 2
        );

        var fname47 = Solari.PermitTools.getExportPdfFilename('2280961');
        var pdfBytes47 = Solari.PermitTools.exportSitePlanPdfBytes();
        exportNamePdfOk47 = Boolean(
          fname47 === '2280961 Site Plan.pdf' &&
          pdfBytes47 && pdfBytes47.length > 500 &&
          pdfBytes47[0] === 37 && pdfBytes47[1] === 80 && pdfBytes47[2] === 68 && pdfBytes47[3] === 70
        );
      } finally {
        Solari.UI.closeModal();
      }
      check('Wave 47 QA (Digital Site Plan Google Earth, Ruler, Scope Rule, Pages Objects, Clear All + Undo & PDF Naming) passes',
        Boolean(earthOk47 && scopeOk47 && objectsOk47 && copyClearUndoOk47 && exportNamePdfOk47),
        'earth=' + earthOk47 + ',scope=' + scopeOk47 + ',objs=' + objectsOk47 + ',ccu=' + copyClearUndoOk47 + ',pdf=' + exportNamePdfOk47);

      // Wave 48 (Command Center Error Capture, Monotonic Break Merge & Automated Overbreak Alerts)
      var monoBrkOk48 = false;
      var overbrkOnceOk48 = false;
      var cc500Ok48 = false;
      var ccKvMergeOk48 = false;
      try {
        var nowTest48 = Solari.Time.now();
        var mergedBrks48 = Solari.Store.mergeBreaksMonotonic(
          [{ id: 'brk-mono-48', name: 'Break (10m)', startMs: nowTest48 - 900000, endMs: nowTest48 - 10000 }],
          [{ id: 'brk-mono-48', name: 'Break (10m)', startMs: nowTest48 - 900000, endMs: null }],
          false
        );
        monoBrkOk48 = Boolean(mergedBrks48.length === 1 && mergedBrks48[0].endMs === (nowTest48 - 10000));

        Solari.Store.setRolePreview('Admin');
        var stOb48 = Solari.Store.getState();
        var empOb48 = (stOb48.employees || [])[0];
        var obShift48 = {
          id: 'sh-qa-overbrk48-' + nowTest48,
          employeeId: empOb48.id,
          clockInMs: nowTest48 - 7200000,
          clockOutMs: null,
          loginStatus: 'Work',
          breaks: [{ id: 'brk-qa-over-48', typeId: 'break-10', name: 'Break (10m)', paid: true, isCoaching: false, expectedMinutes: 10, startMs: nowTest48 - 960000, endMs: null }],
          segments: [],
          statusEvents: []
        };
        stOb48.shifts.unshift(obShift48);
        var fired48a = Solari.Store.checkActiveOverbreaks({ nowMs: nowTest48 });
        var fired48b = Solari.Store.checkActiveOverbreaks({ nowMs: nowTest48 });
        var obNotifCount48 = (Solari.Store.getState().notifications || []).filter(function (n) {
          return n && n.sentinelKey === ('overbreak:' + obShift48.id + ':brk-qa-over-48');
        }).length;
        overbrkOnceOk48 = Boolean(fired48a.length === 1 && fired48b.length === 0 && obNotifCount48 === 1);

        // Overdue Shift / Missed Clock-Out check (>8h 15m net, exact-once)
        var odShift48 = {
          id: 'sh-qa-overdue48-' + nowTest48,
          employeeId: empOb48.id,
          clockInMs: nowTest48 - (9 * 3600000),
          clockOutMs: null,
          loginStatus: 'Work',
          breaks: [],
          segments: [],
          statusEvents: []
        };
        stOb48.shifts.unshift(odShift48);
        var od48a = Solari.Store.checkOverdueShifts({ nowMs: nowTest48 });
        var od48b = Solari.Store.checkOverdueShifts({ nowMs: nowTest48 });
        Solari.Views.Admin.setSystemControlState({ tab: 'bot-alerts', alertFilter: 'timeclock', alertSearch: '', status: null, error: '' });
        var ccOdTcHtml48 = Solari.Views.Admin.renderSystemControlBox(Solari.Store.getState());
        Solari.Views.Admin.setSystemControlState({ tab: 'bot-alerts', alertFilter: 'critical', alertSearch: '', status: null, error: '' });
        var ccOdCritHtml48 = Solari.Views.Admin.renderSystemControlBox(Solari.Store.getState());
        var overdueOk48 = Boolean(
          od48a.length >= 1 && od48b.length === 0 &&
          ccOdTcHtml48.indexOf('Overdue Shift / Missed Clock-Out') !== -1 &&
          ccOdCritHtml48.indexOf('Overdue Shift / Missed Clock-Out') !== -1
        );
        // Timezone normalization ('Pacific' -> 'America/Los_Angeles') + guaranteed clock-out sync exports
        var tzNormOk48 = Boolean(
          Solari.Time.normalizeTimeZone('Pacific') === 'America/Los_Angeles' &&
          /^\d{4}-\d{2}-\d{2}$/.test(Solari.Time.getDateKeyInZone(nowTest48, 'Pacific')) &&
          typeof Solari.Store.flushPendingTimeclockSync === 'function' &&
          typeof Solari.Store.hasPendingShiftSync === 'function'
        );
        stOb48.schedules = Array.isArray(stOb48.schedules) ? stOb48.schedules : [];
        stOb48.schedules.push({ employeeId: empOb48.id, dateKey: Solari.Time.getDateKeyInZone(odShift48.clockInMs, 'America/Los_Angeles'), startTime: '08:00', endTime: '17:00', timezone: 'Pacific' });
        Solari.Store.checkOverdueShifts({ nowMs: nowTest48 });
        var badSchedEmpId48 = 'emp-qa-badsched-test48';
        var badSchedShift48 = {
          id: 'sh-qa-badsched48-' + nowTest48,
          employeeId: badSchedEmpId48,
          clockInMs: nowTest48 - (4 * 3600000),
          clockOutMs: null,
          loginStatus: 'Work',
          breaks: [],
          segments: [],
          statusEvents: []
        };
        stOb48.shifts.unshift(badSchedShift48);
        stOb48.schedules.unshift({ employeeId: badSchedEmpId48, dateKey: Solari.Time.getDateKeyInZone(badSchedShift48.clockInMs, 'America/Los_Angeles'), startTime: '08:00', endTime: '40 week', timezone: 'America/Los_Angeles' });
        var badSchedFired48 = Solari.Store.checkOverdueShifts({ nowMs: nowTest48 });
        var badSchedGuarded48 = !badSchedFired48.some(function (n) { return n && n.sentinelKey === ('overdue_shift:' + badSchedShift48.id); });
        var noDoubleAmpOk48 = ccOdTcHtml48.indexOf('ERP API &amp; D1') !== -1 && ccOdTcHtml48.indexOf('ERP API &amp;amp; D1') === -1;
        // Sign-Out Open-Shift Guard modal check
        var signOutGuardOk48 = false;
        if (Solari.Auth && typeof Solari.Auth.signOut === 'function') {
          var prevActId48 = stOb48.activeEmployeeId;
          stOb48.activeEmployeeId = empOb48.id;
          Solari.Auth.signOut({ testOpenShiftGuard: true });
          signOutGuardOk48 = Boolean(document.getElementById('signout-open-shift-guard') && document.getElementById('so-guard-clockout-btn'));
          Solari.UI.closeModal();
          stOb48.activeEmployeeId = prevActId48;
        }
        overbrkOnceOk48 = overbrkOnceOk48 && overdueOk48 && tzNormOk48 && badSchedGuarded48 && noDoubleAmpOk48 && signOutGuardOk48;

        Solari.Views.Admin.setSystemControlState({ tab: 'bot-alerts', alertFilter: 'critical', alertSearch: '', status: null, error: '' });
        var baseHtmlScore48 = Solari.Views.Admin.renderSystemControlBox(Solari.Store.getState());
        var scoreMatchBase48 = baseHtmlScore48.match(/health-score-badge[^>]*>(\d+)%/);
        var baseScore48 = scoreMatchBase48 ? Number(scoreMatchBase48[1]) : 100;

        Solari.Store.reportSentinelAlert({
          type: 'api_http_500',
          sentinelKey: 'api_err:PUT:/api/state:500',
          dedupeWindowMs: 30000,
          employeeName: empOb48.name,
          title: 'API HTTP 500 · PUT /api/state',
          message: 'PUT /api/state failed (HTTP 500): QA simulated error',
          detail: 'QA simulated 500'
        });
        Solari.Views.Admin.setSystemControlState({
          tab: 'bot-alerts',
          alertFilter: 'critical',
          alertSearch: '',
          status: {
            recentServerErrors: [{
              id: 'kv-err-qa-48',
              type: 'server_500',
              sentinelType: 'server_500',
              sentinelKey: 'server_500:PUT:/api/state:qa48',
              title: 'KV Worker 500 Probe',
              message: 'KV error ring buffer merge test',
              channel: 'Sentinel Bot Alert',
              dispatchedAt: nowTest48,
              read: false,
              source: 'kv-error-ring'
            }]
          }
        });
        Solari.UI.setView('system-control');
        var ccErrHtml48 = document.getElementById('main-content').innerHTML;
        var scoreMatchAfter48 = ccErrHtml48.match(/health-score-badge[^>]*>(\d+)%/);
        var afterScore48 = scoreMatchAfter48 ? Number(scoreMatchAfter48[1]) : 100;
        cc500Ok48 = Boolean(ccErrHtml48.indexOf('API HTTP 500 · PUT /api/state') !== -1 && afterScore48 < baseScore48);
        ccKvMergeOk48 = Boolean(ccErrHtml48.indexOf('KV Worker 500 Probe') !== -1);
      } finally {
        Solari.Views.Admin.setSystemControlState({ tab: 'systems', alertFilter: 'all', alertSearch: '', status: null, error: '' });
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 48 QA (Command Center 500/KV Capture, Monotonic Break Merge & Exact-Once Overbreak Alert) passes',
        Boolean(monoBrkOk48 && overbrkOnceOk48 && cc500Ok48 && ccKvMergeOk48),
        'mono=' + monoBrkOk48 + ',overbrk=' + overbrkOnceOk48 + ',cc500=' + cc500Ok48 + ',kv=' + ccKvMergeOk48);

      // Wave 49 QA: Cloudflare Email Service Primary + GAS Failover (EOD) & Applicant Confirmation UI
      var eodBannerOk49 = false;
      var candModalOk49 = false;
      var storeFnOk49 = typeof Solari.Store.sendApplicantConfirmationEmail === 'function';
      var tempCand49 = null;
      try {
        Solari.Store.setRolePreview('Admin');
        var st49 = Solari.Store.getState();
        st49.eodEmailLogs = Array.isArray(st49.eodEmailLogs) ? st49.eodEmailLogs : [];
        st49.eodEmailLogs.unshift({
          id: 'eod-qa-49',
          dateKey: '2026-12-19',
          recipients: ['jp@solaristaffing.com'],
          subject: 'QA EOD Test',
          provider: 'cloudflare_email_service',
          emailSent: true,
          trigger: 'manual',
          sentAt: Solari.Time.now()
        });
        if (Solari.Views.Reporting && Solari.Views.Reporting.selectWorkflow) {
          Solari.Views.Reporting.selectWorkflow('ipermit-invoice');
        }
        Solari.UI.setView('client-reporting');
        var repHtml49 = document.getElementById('main-content').innerHTML;
        eodBannerOk49 = Boolean(
          repHtml49.indexOf('Cloudflare Email (Primary)') !== -1 &&
          repHtml49.indexOf('Google Apps Script (Failover)') !== -1 &&
          repHtml49.indexOf('Cloudflare Email') !== -1
        );
        var openEodBtn49 = document.querySelector('[data-action="rep-open-eod-modal"]');
        if (openEodBtn49) openEodBtn49.click();
        var sampleBtnOk49 = Boolean(document.getElementById('eod-send-sample-btn'));
        Solari.UI.closeModal();

        tempCand49 = {
          id: 'cand-qa-49-' + Date.now(),
          name: 'QA Applicant Email Check',
          email: 'jp@solaristaffing.com',
          stage: 'Applied',
          applicantStatus: 'Active',
          confirmationEmailSent: true,
          confirmationEmailSentAt: Solari.Time.now(),
          confirmationEmailProvider: 'cloudflare_email_service',
          confirmationEmailId: 'msg-qa-49'
        };
        st49.candidates = Array.isArray(st49.candidates) ? st49.candidates : [];
        st49.candidates.unshift(tempCand49);
        var candModalHtml49 = Solari.Views.Employees.renderCandidateDetailsModalHtml ? Solari.Views.Employees.renderCandidateDetailsModalHtml(tempCand49.id, st49) : '';
        candModalOk49 = Boolean(
          candModalHtml49.indexOf('Confirmation Sent') !== -1 &&
          candModalHtml49.indexOf('data-action="cand-send-confirmation-email"') !== -1
        );
      } finally {
        Solari.UI.closeModal();
        Solari.Store.setRolePreview(null);
      }
      check('Wave 49 QA (Cloudflare Email Primary + GAS Failover EOD Banner, Sample Button & Applicant Confirmation Modal) passes',
        Boolean(eodBannerOk49 && sampleBtnOk49 && candModalOk49 && storeFnOk49),
        'eodBanner=' + eodBannerOk49 + ',sampleBtn=' + sampleBtnOk49 + ',candModal=' + candModalOk49 + ',storeFn=' + storeFnOk49);

      // Wave 50 QA: Topbar zero horizontal overflow & Sign Out button visibility
      var tb50 = document.querySelector('.topbar');
      var so50 = document.getElementById('btn-clerk-signout');
      var prevSoHidden50 = so50 ? so50.hidden : true;
      var topbarSignoutOk50 = false;
      try {
        if (so50) so50.hidden = false;
        Solari.UI.renderAll();
        if (tb50 && so50) {
          var soRect50 = so50.getBoundingClientRect();
          topbarSignoutOk50 = Boolean(
            tb50.scrollWidth <= tb50.clientWidth + 2 &&
            soRect50.width > 0 &&
            soRect50.left >= 0 &&
            soRect50.right <= (global.innerWidth || 1280) + 1 &&
            Boolean(tb50.querySelector('.topbar-account')) &&
            Boolean(tb50.querySelector('.topbar-utilities'))
          );
        }
      } finally {
        if (so50) so50.hidden = prevSoHidden50;
      }
      check('Wave 50 QA (Responsive Topbar Zero-Clip Layout & Sign Out Button Visibility) passes',
        topbarSignoutOk50,
        'tbScroll=' + (tb50 ? tb50.scrollWidth : -1) + ',tbClient=' + (tb50 ? tb50.clientWidth : -1));

      // Wave 51 QA: Brand-Red Topbar, Sentinel Contrast, Timecards Revamp & HR Hub Payroll (Payroll Run + Paystub Generator)
      var tcRevampOk51 = false;
      var wfUserSyncOk51 = false;
      var drillShiftDetailsOk51 = false;
      var payrollRunOk51 = false;
      var paystubOk51 = false;
      try {
        Solari.Store.setRolePreview('Manager');
        Solari.Views.Approvals.setBillableClient('All');
        Solari.Views.Approvals.setBillableWorkflow('All');
        Solari.UI.setView('approval-timesheets');
        var tcHtml51 = document.getElementById('main-content').innerHTML;
        tcRevampOk51 = Boolean(
          tcHtml51.indexOf('Approval Center · Timecards') !== -1 &&
          tcHtml51.indexOf('Total Billable Hours') !== -1 &&
          tcHtml51.indexOf('Total Excess Hours') !== -1 &&
          tcHtml51.indexOf('Total Payout') !== -1 &&
          tcHtml51.indexOf('Approval Summary') !== -1 &&
          tcHtml51.indexOf('Approval Manager Status') !== -1 &&
          tcHtml51.indexOf('Est. Value') === -1 &&
          tcHtml51.indexOf('Est. Billable Total') === -1 &&
          tcHtml51.indexOf('app-billable-cutoff') !== -1 &&
          tcHtml51.indexOf('open-timecard-modal') === -1 &&
          tcHtml51.indexOf('data-action="wfm-sched-drill"') !== -1
        );

        // Workflow -> All Users sync check
        var allUserOptsCount = (document.getElementById('app-billable-emp') || { options: [] }).options.length;
        Solari.Views.Approvals.setBillableWorkflow('ipermit-invoice');
        Solari.UI.renderAll();
        var syncedUserOptsCount = (document.getElementById('app-billable-emp') || { options: [] }).options.length;
        wfUserSyncOk51 = Boolean(syncedUserOptsCount > 0 && syncedUserOptsCount <= allUserOptsCount);
        Solari.Views.Approvals.setBillableWorkflow('All');

        // Shift details inside interactive schedule drill-down
        var validEmpIds51 = {};
        (Solari.Store.getState().employees || []).forEach(function (e) { if (e && e.id) validEmpIds51[e.id] = true; });
        var sh51 = (Solari.Store.getState().shifts || []).find(function (s) { return s && s.id && validEmpIds51[s.employeeId]; });
        if (sh51 && Solari.App && Solari.App.openScheduleDrillDownPopup) {
          Solari.App.openScheduleDrillDownPopup(sh51.employeeId, { selectedShiftId: sh51.id });
          var ddPanel51 = document.getElementById('dd-shift-detail-panel');
          var ddCo51 = document.getElementById('dd-cutoff-filter');
          drillShiftDetailsOk51 = Boolean(ddPanel51 && ddPanel51.textContent.indexOf('Shift Details') !== -1 && ddCo51 && ddCo51.options.length > 1);
          if (Solari.PopupBridge && Solari.PopupBridge.close) Solari.PopupBridge.close();
        }

        // HR Hub Payroll Run
        Solari.UI.setView('emp-payroll');
        var prHtml51 = document.getElementById('main-content').innerHTML;
        payrollRunOk51 = Boolean(
          prHtml51.indexOf('HR Hub · Payroll') !== -1 &&
          prHtml51.indexOf('Total Payable Hours') !== -1 &&
          prHtml51.indexOf('Approved Hours') !== -1 &&
          prHtml51.indexOf('Non-Approved Hours') !== -1 &&
          prHtml51.indexOf('Solari Management') !== -1 &&
          Boolean(document.getElementById('pr-cutoff-select'))
        );

        // HR Hub Payslip Generator (Exact Paystub format match)
        Solari.Views.Payroll.setTab('payslip');
        Solari.UI.renderAll();
        var psPreview51 = document.getElementById('solari-paystub-preview');
        var psTxt51 = psPreview51 ? psPreview51.textContent : '';
        paystubOk51 = Boolean(
          psPreview51 &&
          psTxt51.indexOf('SOLARI STAFFING') !== -1 &&
          psTxt51.indexOf('PAYSTUB') !== -1 &&
          psTxt51.indexOf('Regular Hours') !== -1 &&
          psTxt51.indexOf('Overtime (OT)') !== -1 &&
          psTxt51.indexOf('Sick Leave (SL)') !== -1 &&
          psTxt51.indexOf('Paid Time Off (PTO)') !== -1 &&
          psTxt51.indexOf('Internet Stipend') !== -1 &&
          psTxt51.indexOf('TOTAL GROSS EARNINGS') !== -1 &&
          psTxt51.indexOf('TOTAL DEDUCTIONS') !== -1 &&
          psTxt51.indexOf('NET TAKE-HOME PAY') !== -1 &&
          psTxt51.indexOf('Paystub ID#') !== -1
        );
      } finally {
        Solari.Store.setRolePreview(null);
        Solari.UI.setView('home');
      }
      check('Wave 51 QA (Timecards Revamp, Workflow-User Sync, Drill-Down Shift Details, HR Payroll Run & Paystub Generator) passes',
        Boolean(tcRevampOk51 && wfUserSyncOk51 && drillShiftDetailsOk51 && payrollRunOk51 && paystubOk51),
        'tc=' + tcRevampOk51 + ',wfSync=' + wfUserSyncOk51 + ',ddShift=' + drillShiftDetailsOk51 + ',prRun=' + payrollRunOk51 + ',paystub=' + paystubOk51);

      // Wave 52 QA: Final Inspection Operations Hub — Backup Date (2nd H/O Availability), Future Date Reminder from Follow-Up Due Date, Confirmation Dropdown, 18 Dispositions & 84 Job Tags
      var fiDispOk52 = false;
      var fiTagsOk52 = false;
      var fiConfOk52 = false;
      var fiFutureRemOk52 = false;
      var fiBackupLabelOk52 = false;
      try {
        Solari.Views.Workspace.selectWorkflow('ipermit-final-inspection');
        Solari.UI.setView('agent-workspace');
        var dispSel52 = document.getElementById('ws-fi-disposition');
        var dispVals52 = dispSel52 ? Array.prototype.map.call(dispSel52.options, function (o) { return o.value; }) : [];
        fiDispOk52 = Boolean(
          dispVals52.length === 18 &&
          dispVals52.indexOf('New') !== -1 &&
          dispVals52.indexOf('Final Scheduled') !== -1 &&
          dispVals52.indexOf('Future Date') !== -1 &&
          dispVals52.indexOf('Mail Certified Letter 3') !== -1 &&
          dispVals52.indexOf('Customer Declined') !== -1
        );
        var tagsCat52 = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_TAGS)) ? Solari.Fi02Data.FI_TAGS : [];
        var tagIds52 = tagsCat52.map(function (t) { return t.id; });
        fiTagsOk52 = Boolean(
          tagsCat52.length === 84 &&
          tagIds52.indexOf('HIGH PRIORITY') !== -1 &&
          tagIds52.indexOf('F/U SMOKE') !== -1 &&
          tagIds52.indexOf('F/U WAITING TO BE FINALIZED') !== -1 &&
          tagIds52.indexOf('NOTIFY CONTRACTOR-TECH ON SITE') !== -1 &&
          tagIds52.indexOf('ORANGE') !== -1 &&
          tagIds52.indexOf('TAKEN CARE OF') !== -1 &&
          tagIds52.indexOf('TENTATIVE') !== -1 &&
          tagIds52.indexOf('WATER HEATER') !== -1 &&
          Boolean(document.getElementById('ws-fi-tag-search'))
        );
        var confSel52 = document.getElementById('ws-fi-confirmation');
        var confVals52 = confSel52 ? Array.prototype.map.call(confSel52.options, function (o) { return o.value; }) : [];
        fiConfOk52 = Boolean(
          confVals52.length === 2 &&
          confVals52[0] === 'TEXT CONF - PHONE NUMBER' &&
          confVals52[1] === 'EMAIL CONF - EMAIL ADDRESS'
        );
        var fiHtml52 = document.getElementById('main-content').innerHTML;
        fiBackupLabelOk52 = fiHtml52.indexOf('Backup Date (2nd H/O Availability)') !== -1;
        var futTpl52 = Solari.Views.Workspace.buildFiTemplateNotes('future-date', {
          homeownerName: 'Jane Doe',
          address: '123 Oak St',
          phoneNumber: '555-0100',
          email: 'jane@example.com',
          preferredDate: '2026-12-28',
          backupDate: '2026-12-30',
          followUpDueDate: '2027-01-05',
          confirmationMethod: 'EMAIL CONF - EMAIL ADDRESS'
        }, null);
        fiFutureRemOk52 = Boolean(
          futTpl52.indexOf('SET FUTURE DATE 2027-01-05') !== -1 &&
          futTpl52.indexOf('2026-12-30') === -1 &&
          futTpl52.indexOf('EMAIL CONF - jane@example.com') !== -1
        );
      } finally {
        Solari.Views.Workspace.exitMission();
        Solari.UI.setView('home');
      }
      check('Wave 52 QA (FI Operations Hub: Backup 2nd Availability, Future Date Follow-Up Reminder, Confirmation Dropdown, 18 Dispositions & 84 Job Tags) passes',
        Boolean(fiDispOk52 && fiTagsOk52 && fiConfOk52 && fiFutureRemOk52 && fiBackupLabelOk52),
        'disp=' + fiDispOk52 + ',tags=' + fiTagsOk52 + ',conf=' + fiConfOk52 + ',futRem=' + fiFutureRemOk52 + ',backupLbl=' + fiBackupLabelOk52);
    } catch (err) {
      check('Suite executed without uncaught error', false, err.message);
    } finally {
      // Restore tester's previous QA state & clock offset cleanly
      Solari.Time.setClockOffsetMs(savedOffset);
      Solari.Store.replaceState(JSON.parse(snapshotJson));
      updateQaClockPill();
    }

    var endPerf = (global.performance && global.performance.now) ? global.performance.now() : Date.now();
    var passed = results.filter(function (r) { return r.pass; }).length;
    lastSuiteRun = {
      ranAt: Date.now(),
      durationMs: Math.round(endPerf - startPerf),
      passed: passed,
      total: results.length,
      results: results
    };

    var pill = document.getElementById('nav-qa-status');
    if (pill) {
      pill.textContent = passed + '/' + results.length;
      pill.style.background = passed === results.length ? 'var(--emerald-soft)' : 'var(--rose-soft)';
      pill.style.color = passed === results.length ? 'var(--emerald)' : 'var(--rose)';
      pill.style.borderColor = passed === results.length ? 'var(--emerald-border)' : 'var(--rose-border)';
    }

    if (Solari.UI.getView() !== savedView) {
      Solari.UI.setView(savedView);
    } else {
      Solari.UI.renderAll();
    }

    return lastSuiteRun;
  }

  function renderQaBenchView(state) {
    var tz = state.selectedTimezone;
    var simNow = Solari.Time.now();
    var suite = lastSuiteRun;

    var suiteRowsHtml = suite
      ? suite.results.map(function (r) {
          return '<div class="qa-test-row">' +
            '<div>' +
              '<strong>' + esc(r.name) + '</strong>' +
              (r.detail ? '<div style="font-size:12px; color:var(--text-muted);">' + esc(r.detail) + '</div>' : '') +
            '</div>' +
            '<span class="' + (r.pass ? 'qa-badge-pass' : 'qa-badge-fail') + '">' + (r.pass ? 'PASS' : 'FAIL') + '</span>' +
          '</div>';
        }).join('')
      : '<div class="empty-state">Click <strong>Run Automated QA Suite</strong> to verify all core checks non-destructively.</div>';

    var logHtml = actionLog.slice(0, 30).map(function (item) {
      return '<div class="qa-log-item">' +
        '<span><strong>' + esc(item.name) + '</strong> · ' + esc(item.detail) + '</span>' +
        '<span class="tabular" style="color:var(--text-muted);">' + esc(Solari.Time.formatTimeInZone(item.at, tz, true)) + '</span>' +
      '</div>';
    }).join('') || '<div class="empty-state">Interact with the app to record store actions here.</div>';

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">QA Test Bench &amp; Sandbox Controls</h1>' +
          '<p class="page-subtitle">Simulated clock, scenario fixtures, automated test suite, action log, and JSON state inspector</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-qa-action="time-reset">Reset Clock</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-qa-action="run-suite">Run Automated QA Suite</button>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Time Travel &amp; Clock Simulation</h2>' +
            '<span class="status-pill status-billable tabular">' + esc(Solari.Time.getDateKeyInZone(simNow, tz)) + ' · ' + esc(Solari.Time.formatTimeInZone(simNow, tz, true)) + '</span>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin-top:0;">Shift the simulated clock in <strong>' + esc(tz) + '</strong> to test next-day hour alerts, late clock-ins, or cross-midnight shifts without waiting.</p>' +
          '<div style="display:flex; flex-wrap:wrap; gap:8px;">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-qa-action="time-plus-1h">+1 Hour</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-qa-action="time-plus-1d">+24 Hours</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-qa-action="jump-next-morning">Tomorrow 08:30 AM</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-qa-action="jump-late">Today 09:15 AM (Late)</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-qa-action="jump-midnight">Today 23:55 (Midnight)</button>' +
            '<button type="button" class="btn btn-danger btn-sm" data-qa-action="time-reset">Real Time</button>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Scenario Fixture Presets</h2></div>' +
          '<div class="qa-preset-grid">' +
            '<button type="button" class="qa-preset-card" data-qa-action="preset" data-preset="default">' +
              '<div class="qa-preset-title">Default Demo Roster</div>' +
              '<div class="qa-preset-desc">4 agents, yesterday shifts, active shifts, PTOs</div>' +
            '</button>' +
            '<button type="button" class="qa-preset-card" data-qa-action="preset" data-preset="empty">' +
              '<div class="qa-preset-title">Empty / Zero-Data</div>' +
              '<div class="qa-preset-desc">1 agent, 0 shifts, 0h yesterday alert test</div>' +
            '</button>' +
            '<button type="button" class="qa-preset-card" data-qa-action="preset" data-preset="edge-tz">' +
              '<div class="qa-preset-title">Cross-Midnight &amp; NY TZ</div>' +
              '<div class="qa-preset-desc">22:00→04:00 overnight shift in America/New_York</div>' +
            '</button>' +
            '<button type="button" class="qa-preset-card" data-qa-action="preset" data-preset="overtime">' +
              '<div class="qa-preset-title">Overtime + Multi-Break</div>' +
              '<div class="qa-preset-desc">11h shift, 3 breaks, 3 billable/internal splits</div>' +
            '</button>' +
            '<button type="button" class="qa-preset-card" data-qa-action="preset" data-preset="stress" style="grid-column: 1 / -1;">' +
              '<div class="qa-preset-title">High-Volume Stress Test (18 Agents · 60+ Shifts)</div>' +
              '<div class="qa-preset-desc">Switches to Manager view to test bulk Attendance, Timesheets &amp; Digest alerts</div>' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Automated QA Suite Results</h2>' +
          (suite
            ? '<span class="' + (suite.passed === suite.total ? 'qa-badge-pass' : 'qa-badge-fail') + ' tabular">' +
              suite.passed + ' / ' + suite.total + ' Passed (' + suite.durationMs + 'ms)</span>'
            : '<span class="status-pill status-out">Not Run Yet</span>') +
        '</div>' +
        '<div style="border:1px solid var(--border); border-radius:var(--radius-sm);">' + suiteRowsHtml + '</div>' +
      '</div>' +

      '<div class="grid-2">' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Store Action Log (' + actionLog.length + ')</h2>' +
            '<button type="button" class="btn-ghost btn-xs" data-qa-action="clear-log">Clear Log</button>' +
          '</div>' +
          '<div class="qa-log-list">' + logHtml + '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Raw State JSON Inspector</h2>' +
            '<div style="display:flex; gap:6px;">' +
              '<button type="button" class="btn btn-secondary btn-xs" data-qa-action="copy-json">Copy JSON</button>' +
              '<button type="button" class="btn btn-primary btn-xs" data-qa-action="apply-json">Apply Edited JSON</button>' +
            '</div>' +
          '</div>' +
          '<textarea id="qa-json-editor" class="qa-json-box">' + esc(JSON.stringify(state, null, 2)) + '</textarea>' +
        '</div>' +
      '</div>';
  }

  function handleQaAction(btn) {
    var act = btn.dataset.qaAction;
    if (!act) return;

    if (act === 'time-plus-1h') {
      shiftTimeByMs(3600000, 'Simulated clock advanced +1 hour.');
    } else if (act === 'time-plus-1d') {
      shiftTimeByMs(86400000, 'Simulated clock advanced +24 hours.');
    } else if (act === 'jump-next-morning') {
      jumpToZonedTime(1, '08:30', 'Jumped to tomorrow 08:30 AM (Digest time).');
    } else if (act === 'jump-late') {
      jumpToZonedTime(0, '09:15', 'Jumped to today 09:15 AM (Late threshold test).');
    } else if (act === 'jump-midnight') {
      jumpToZonedTime(0, '23:55', 'Jumped to today 23:55 (Cross-midnight test).');
    } else if (act === 'time-reset') {
      resetClock();
    } else if (act === 'preset') {
      applyPreset(btn.dataset.preset);
    } else if (act === 'run-suite' || act === 'run-suite-open') {
      var res = runAutomatedQaSuite();
      if (act === 'run-suite-open') {
        Solari.UI.setView('qa-bench');
      }
      Solari.UI.showToast('QA Suite: ' + res.passed + '/' + res.total + ' assertions passed (' + res.durationMs + 'ms).');
    } else if (act === 'clear-log') {
      actionLog = [];
      Solari.UI.renderAll();
    } else if (act === 'copy-json') {
      var editor = document.getElementById('qa-json-editor');
      if (editor && navigator.clipboard) {
        navigator.clipboard.writeText(editor.value);
        Solari.UI.showToast('Copied QA state JSON to clipboard.');
      }
    } else if (act === 'apply-json') {
      var box = document.getElementById('qa-json-editor');
      if (!box) return;
      try {
        var parsed = JSON.parse(box.value);
        if (!parsed || !Array.isArray(parsed.employees)) {
          throw new Error('State must contain an employees array.');
        }
        Solari.Store.replaceState(parsed);
        Solari.UI.showToast('Applied custom JSON state snapshot.');
      } catch (e) {
        Solari.UI.showToast('Invalid JSON: ' + e.message);
      }
    }
  }

  function initQa() {
    Solari.UI.registerView('qa-bench', renderQaBenchView);

    Solari.Store.onAction(function (entry) {
      actionLog.unshift(entry);
      if (actionLog.length > 100) actionLog.length = 100;
    });

    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-qa-action]');
      if (btn) handleQaAction(btn);
    });

    setInterval(updateQaClockPill, 1000);
    updateQaClockPill();
  }

  Solari.QA = {
    runAutomatedQaSuite: runAutomatedQaSuite,
    applyPreset: applyPreset,
    shiftTimeByMs: shiftTimeByMs,
    resetClock: resetClock,
    getLastSuiteRun: function () { return lastSuiteRun; }
  };

  initQa();
})(window);
