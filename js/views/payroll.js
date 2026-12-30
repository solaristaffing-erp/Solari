(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var payrollState = {
    tab: 'run', // 'run' | 'payslip'
    cutoffKey: '',
    clientFilter: 'All',
    workflowFilter: 'All',
    employeeFilter: 'All',
    approvalFilter: 'All',
    collapsedClients: {},
    collapsedWorkflows: {},
    // Payslip Generator draft state
    psEmployeeId: '',
    psCutoffKey: '',
    psHoursBasis: 'approved', // 'approved' | 'all' | 'fixed80'
    psDraft: null,
    wiseStatus: null,
    wiseBatches: [],
    wisePaidMap: {},
    wiseLoading: false
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtPhp(val) {
    return '₱' + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtNum(val) {
    return Number(val || 0).toFixed(2);
  }

  function getEmployeeMonthlySalaryPhp(emp) {
    if (!emp) return 32000;
    var monthlyPhp = Number(emp.monthlyCompensation || emp.monthlySalary || 32000);
    if (monthlyPhp > 0 && monthlyPhp < 5000 && emp.usdToPhpRate) {
      monthlyPhp = monthlyPhp * Number(emp.usdToPhpRate);
    }
    return Number.isFinite(monthlyPhp) && monthlyPhp > 0 ? monthlyPhp : 32000;
  }

  function getEmployeeHourlySalaryPhp(emp) {
    return getEmployeeMonthlySalaryPhp(emp) / 160;
  }

  function getEmployeeStipendPhp(emp) {
    return Math.max(0, Number((emp && emp.internetStipendAmount) || 0));
  }

  function formatPayPeriodShort(startKey, endKey) {
    if (!startKey || !endKey) return '01/01-01/15';
    var sp = String(startKey).split('-');
    var ep = String(endKey).split('-');
    if (sp.length === 3 && ep.length === 3) {
      return sp[1] + '/' + sp[2] + '-' + ep[1] + '/' + ep[2];
    }
    return startKey + ' - ' + endKey;
  }

  function computeDefaultPayDate(endKey) {
    if (!endKey || !/^\d{4}-\d{2}-\d{2}$/.test(endKey)) {
      var dNow = new Date();
      return dNow.toISOString().slice(0, 10);
    }
    var parts = endKey.split('-').map(Number);
    var dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 5));
    return dt.toISOString().slice(0, 10);
  }

  function formatPayDateSlash(isoDate) {
    var p = String(isoDate || '').split('-');
    if (p.length === 3) return p[1] + '/' + p[2] + '/' + p[0];
    return String(isoDate || '');
  }

  function getAllProjectsWithInternal() {
    var billable = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data.PROJECTS || []);
    var internal = Solari.Store.getSolariManagementWorkflows
      ? Solari.Store.getSolariManagementWorkflows()
      : (Solari.Data.SOLARI_MANAGEMENT_WORKFLOWS || []);
    return billable.concat(internal);
  }

  function resolveShiftClientWorkflow(sh, emp) {
    var seg = (sh && sh.segments && sh.segments[0]) || null;
    var proj = seg && seg.projectId ? Solari.Store.getProjectById(seg.projectId) : null;
    if (proj) {
      return {
        client: proj.client || (proj.internal ? 'Solari Management' : 'Solari'),
        workflowId: proj.id,
        workflowName: proj.name || 'General'
      };
    }
    var assignedClient = (emp && emp.assignedClient) || 'Solari Management';
    var isInternal = /solari|internal/i.test(assignedClient);
    return {
      client: isInternal ? 'Solari Management' : assignedClient,
      workflowId: isInternal ? 'solari-mgmt-ops' : 'general-workflow',
      workflowName: isInternal ? 'Operations & Shift Oversight' : 'General Operations'
    };
  }

  function computeCutoffPayrollData(state, cutoffKey) {
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var now = Solari.Time.now();
    var cutoffOptions = Solari.Time.getPayrollCutoffOptions ? Solari.Time.getPayrollCutoffOptions(now, tz, 8) : [];
    var activeKey = cutoffKey || (cutoffOptions[0] ? (cutoffOptions[0].startKey + '::' + cutoffOptions[0].endKey) : '');
    var parts = String(activeKey).split('::');
    var startKey = parts[0] || '';
    var endKey = parts[1] || '';
    var matchedCo = cutoffOptions.find(function (c) { return (c.startKey + '::' + c.endKey) === activeKey; });
    var cutoffLabel = matchedCo ? matchedCo.label : (startKey && endKey ? (startKey + ' – ' + endKey) : 'Current Cut-Off');

    var employees = (state.employees || []).filter(Boolean);
    var empById = {};
    employees.forEach(function (e) { empById[e.id] = e; });

    // Shifts in selected cut-off (ALL clients including Solari Management / Internal!)
    var cutoffShifts = (state.shifts || []).filter(function (sh) {
      if (!sh || !sh.clockInMs) return false;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      if (startKey && dk < startKey) return false;
      if (endKey && dk > endKey) return false;
      return true;
    });

    // Approved Paid Leave (SL / PTO) inside cut-off per employee
    var leaveByEmp = {};
    (state.ptoRequests || []).forEach(function (req) {
      if (!req || req.status !== 'Approved') return;
      var dk = req.startDate || '';
      if (startKey && dk < startKey) return;
      if (endKey && dk > endKey) return;
      if (!leaveByEmp[req.employeeId]) leaveByEmp[req.employeeId] = { slHours: 0, ptoHours: 0 };
      var hrs = Number(req.hours || 0);
      if (String(req.type || '').toLowerCase() === 'sick') leaveByEmp[req.employeeId].slHours += hrs;
      else leaveByEmp[req.employeeId].ptoHours += hrs;
    });

    // Build per-employee summary & per-Client -> Workflow -> User hierarchy
    var clientMap = {};
    var empRollup = {};
    var readiness = {
      unapprovedShifts: 0,
      openShifts: 0,
      pendingExcessShifts: 0,
      missingPayInfoCount: 0,
      pendingDisputes: 0,
      unapprovedShiftIds: []
    };

    (state.payrollDisputes || []).forEach(function (d) {
      if (d && d.status === 'Pending') readiness.pendingDisputes++;
    });

    // Compute shared OT (>8h/day or >40h/wk) & 40h billable lock w/ approved OT exemption across ALL shifts
    var otMap = Solari.Time.computeShiftOvertimeMap
      ? Solari.Time.computeShiftOvertimeMap(state.shifts || [], employees, tz, now)
      : {};

    cutoffShifts.forEach(function (sh) {
      var emp = empById[sh.employeeId] || { id: sh.employeeId, name: sh.employeeId, employeeId: sh.employeeId, assignedClient: 'Solari Management' };
      var dkSh = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      var effStart = Solari.Time.getEmployeeEffectiveStartDate ? Solari.Time.getEmployeeEffectiveStartDate(emp) : '';
      if (effStart && dkSh < effStart) return; // Exclude pre-start shifts before employee's Training / Start Date

      var oi = otMap[sh.id] || null;
      var m = oi ? oi.metrics : Solari.Time.getShiftMetrics(sh, now);
      var regularMs = oi ? (oi.regularWithin40Ms || 0) : Math.min(8 * 3600000, m.netWorkedMs || 0);
      var eligOtMs = oi ? (oi.eligibleOtMs || 0) : (m.excessBillableMs || 0);
      var otStatus = oi ? oi.otStatus : (eligOtMs > 0 ? m.excessApprovalStatus : 'None');
      var otMs = (otStatus === 'Approved' && sh.approvalStatus !== 'Rejected') ? (oi ? (oi.approvedOtMs || 0) : eligOtMs) : 0;
      var payableMs = regularMs + otMs;
      var isApproved = (sh.approvalStatus || 'Pending') === 'Approved';
      var cw = resolveShiftClientWorkflow(sh, emp);

      if (!isApproved) {
        readiness.unapprovedShifts++;
        readiness.unapprovedShiftIds.push(sh.id);
      }
      if (!sh.clockOutMs) readiness.openShifts++;
      if (eligOtMs > 0 && otStatus === 'Pending') readiness.pendingExcessShifts++;

      var hourlyPhp = getEmployeeHourlySalaryPhp(emp);
      // Only approved regular hours and approved OT count toward Est. Payout
      var shiftPayPhp = (isApproved ? ((regularMs / 3600000) * hourlyPhp) : 0) + ((otMs / 3600000) * hourlyPhp * 1.25);

      if (!empRollup[emp.id]) {
        empRollup[emp.id] = {
          emp: emp,
          totalPayableMs: 0,
          approvedMs: 0,
          approvedRegularMs: 0,
          unapprovedMs: 0,
          approvedOtMs: 0,
          pendingExcessMs: 0,
          shiftCount: 0,
          approvedShifts: 0,
          unapprovedShifts: 0,
          slHours: (leaveByEmp[emp.id] && leaveByEmp[emp.id].slHours) || 0,
          ptoHours: (leaveByEmp[emp.id] && leaveByEmp[emp.id].ptoHours) || 0,
          hourlyPhp: hourlyPhp,
          monthlySalaryPhp: getEmployeeMonthlySalaryPhp(emp),
          stipendPhp: getEmployeeStipendPhp(emp),
          regularPayPhp: 0,
          otPayPhp: 0,
          clients: {},
          workflows: {}
        };
      }
      var er = empRollup[emp.id];
      er.totalPayableMs += payableMs;
      if (isApproved) {
        er.approvedRegularMs += regularMs;
        er.approvedMs += (regularMs + otMs);
        er.approvedShifts++;
        er.regularPayPhp += (regularMs / 3600000) * hourlyPhp;
      } else {
        er.unapprovedMs += regularMs;
        er.unapprovedShifts++;
        if (otMs > 0) er.approvedMs += otMs;
      }
      if (otMs > 0) {
        er.approvedOtMs += otMs;
        er.otPayPhp += (otMs / 3600000) * hourlyPhp * 1.25;
      }
      if (eligOtMs > 0 && otStatus === 'Pending') er.pendingExcessMs += eligOtMs;
      er.shiftCount++;
      er.clients[cw.client] = true;
      er.workflows[cw.workflowId] = cw.workflowName;

      // Client -> Workflow -> User node
      if (!clientMap[cw.client]) {
        clientMap[cw.client] = {
          name: cw.client,
          workflows: {},
          totalPayableMs: 0,
          approvedMs: 0,
          approvedOtMs: 0,
          unapprovedMs: 0,
          payoutPhp: 0,
          shiftCount: 0
        };
      }
      var cNode = clientMap[cw.client];
      cNode.totalPayableMs += payableMs;
      if (isApproved) cNode.approvedMs += (regularMs + otMs);
      else {
        cNode.unapprovedMs += regularMs;
        if (otMs > 0) cNode.approvedMs += otMs;
      }
      cNode.approvedOtMs += otMs;
      cNode.payoutPhp += shiftPayPhp;
      cNode.shiftCount++;

      if (!cNode.workflows[cw.workflowId]) {
        cNode.workflows[cw.workflowId] = {
          id: cw.workflowId,
          name: cw.workflowName,
          client: cw.client,
          users: {},
          totalPayableMs: 0,
          approvedMs: 0,
          approvedOtMs: 0,
          unapprovedMs: 0,
          payoutPhp: 0,
          shiftCount: 0
        };
      }
      var wNode = cNode.workflows[cw.workflowId];
      wNode.totalPayableMs += payableMs;
      if (isApproved) wNode.approvedMs += (regularMs + otMs);
      else {
        wNode.unapprovedMs += regularMs;
        if (otMs > 0) wNode.approvedMs += otMs;
      }
      wNode.approvedOtMs += otMs;
      wNode.payoutPhp += shiftPayPhp;
      wNode.shiftCount++;

      if (!wNode.users[emp.id]) {
        wNode.users[emp.id] = {
          emp: emp,
          totalPayableMs: 0,
          approvedMs: 0,
          approvedRegularMs: 0,
          approvedOtMs: 0,
          unapprovedMs: 0,
          payoutPhp: 0,
          shiftCount: 0,
          approvedShifts: 0,
          unapprovedShifts: 0,
          hourlyPhp: hourlyPhp,
          stipendPhp: getEmployeeStipendPhp(emp)
        };
      }
      var uNode = wNode.users[emp.id];
      uNode.totalPayableMs += payableMs;
      if (isApproved) {
        uNode.approvedRegularMs += regularMs;
        uNode.approvedMs += (regularMs + otMs);
        uNode.approvedShifts++;
      } else {
        uNode.unapprovedMs += regularMs;
        uNode.unapprovedShifts++;
        if (otMs > 0) uNode.approvedMs += otMs;
      }
      uNode.approvedOtMs += otMs;
      uNode.payoutPhp += shiftPayPhp;
      uNode.shiftCount++;
    });

    // Include salaried Solari / Internal employees with no shifts in cut-off under Solari Management so Solari is always represented
    employees.forEach(function (emp) {
      if (!emp.wiseAccount && !emp.bankAccount) readiness.missingPayInfoCount++;
      if (!empRollup[emp.id]) {
        var assignedClient = emp.assignedClient || 'Solari Management';
        var isInternal = /solari|internal/i.test(assignedClient);
        var cName = isInternal ? 'Solari Management' : assignedClient;
        var wfId = (Array.isArray(emp.assignedWorkflows) && emp.assignedWorkflows[0]) || (isInternal ? 'solari-mgmt-ops' : 'general-workflow');
        var pObj = Solari.Store.getProjectById ? Solari.Store.getProjectById(wfId) : null;
        var wfName = (pObj && pObj.name) || (isInternal ? 'Operations & Shift Oversight' : 'General Operations');
        if (!clientMap[cName]) {
          clientMap[cName] = { name: cName, workflows: {}, totalPayableMs: 0, approvedMs: 0, unapprovedMs: 0, payoutPhp: 0, shiftCount: 0 };
        }
        if (!clientMap[cName].workflows[wfId]) {
          clientMap[cName].workflows[wfId] = { id: wfId, name: wfName, client: cName, users: {}, totalPayableMs: 0, approvedMs: 0, unapprovedMs: 0, payoutPhp: 0, shiftCount: 0 };
        }
        if (!clientMap[cName].workflows[wfId].users[emp.id]) {
          clientMap[cName].workflows[wfId].users[emp.id] = {
            emp: emp,
            totalPayableMs: 0,
            approvedMs: 0,
            unapprovedMs: 0,
            payoutPhp: 0,
            shiftCount: 0,
            approvedShifts: 0,
            unapprovedShifts: 0,
            hourlyPhp: getEmployeeHourlySalaryPhp(emp),
            stipendPhp: getEmployeeStipendPhp(emp)
          };
        }
      }
    });

    // Reconcile per-user cut-off payouts ONCE per employee using approved regular hours & approved OT ONLY,
    // then proportionally allocate across workflows when an employee worked multiple workflows so Client & KPI totals NEVER double-count!
    var userNodesByEmpId = {};
    Object.keys(clientMap).forEach(function (cName) {
      var cNode = clientMap[cName];
      Object.keys(cNode.workflows).forEach(function (wfId) {
        var wNode = cNode.workflows[wfId];
        Object.keys(wNode.users).forEach(function (uid) {
          if (!userNodesByEmpId[uid]) userNodesByEmpId[uid] = [];
          userNodesByEmpId[uid].push(wNode.users[uid]);
        });
      });
    });

    Object.keys(userNodesByEmpId).forEach(function (uid) {
      var nodes = userNodesByEmpId[uid];
      if (!nodes.length) return;
      var empObj = nodes[0].emp;
      var empShiftsInCo = cutoffShifts.filter(function (sh) { return sh && sh.employeeId === uid; });
      var pmU = Solari.Time.computeEmployeeCutoffPayout
        ? Solari.Time.computeEmployeeCutoffPayout(
            empObj,
            empShiftsInCo,
            state.schedules || [],
            state.ptoRequests || [],
            startKey,
            endKey,
            tz,
            now,
            { approvedOnly: true, allShiftsForOt: state.shifts || [], candidates: state.candidates || [] }
          )
        : null;
      var totalEmpPayout = pmU ? Number(pmU.totalPayoutPhp || 0) : 0;

      if (nodes.length === 1) {
        nodes[0].payoutPhp = Math.round(totalEmpPayout * 100) / 100;
        nodes[0].totalEmpCutoffPayoutPhp = nodes[0].payoutPhp;
        nodes[0].workflowSplitCount = 1;
        if (pmU) nodes[0].payoutMeta = pmU;
      } else {
        // Proportionally allocate single employee cut-off payout across workflows by approved hours (fallback to total payable hours)
        var totalWeight = nodes.reduce(function (s, n) { return s + (n.approvedMs || 0); }, 0);
        var useTotalPayable = totalWeight <= 0;
        if (useTotalPayable) {
          totalWeight = nodes.reduce(function (s, n) { return s + (n.totalPayableMs || 0); }, 0);
        }
        var allocated = 0;
        var primaryIdx = 0;
        var maxWeight = -1;
        nodes.forEach(function (n, idx) {
          var w = useTotalPayable ? (n.totalPayableMs || 0) : (n.approvedMs || 0);
          if (w > maxWeight) { maxWeight = w; primaryIdx = idx; }
        });
        nodes.forEach(function (n, idx) {
          var w = useTotalPayable ? (n.totalPayableMs || 0) : (n.approvedMs || 0);
          var share = totalWeight > 0 ? (w / totalWeight) : (idx === primaryIdx ? 1 : 0);
          var amt = Math.round(totalEmpPayout * share * 100) / 100;
          n.payoutPhp = amt;
          n.totalEmpCutoffPayoutPhp = Math.round(totalEmpPayout * 100) / 100;
          n.workflowSplitCount = nodes.length;
          if (pmU) n.payoutMeta = pmU;
          allocated = Math.round((allocated + amt) * 100) / 100;
        });
        var diffCents = Math.round((totalEmpPayout - allocated) * 100) / 100;
        if (Math.abs(diffCents) >= 0.01) {
          nodes[primaryIdx].payoutPhp = Math.max(0, Math.round((nodes[primaryIdx].payoutPhp + diffCents) * 100) / 100);
        }
      }
    });

    Object.keys(clientMap).forEach(function (cName) {
      var cNode = clientMap[cName];
      cNode.payoutPhp = 0;
      Object.keys(cNode.workflows).forEach(function (wfId) {
        var wNode = cNode.workflows[wfId];
        wNode.payoutPhp = 0;
        Object.keys(wNode.users).forEach(function (uid) {
          wNode.payoutPhp = Math.round((wNode.payoutPhp + (wNode.users[uid].payoutPhp || 0)) * 100) / 100;
        });
        cNode.payoutPhp = Math.round((cNode.payoutPhp + wNode.payoutPhp) * 100) / 100;
      });
    });

    return {
      cutoffOptions: cutoffOptions,
      cutoffKey: activeKey,
      cutoffLabel: cutoffLabel,
      startKey: startKey,
      endKey: endKey,
      clientMap: clientMap,
      empRollup: empRollup,
      readiness: readiness,
      cutoffShifts: cutoffShifts
    };
  }

  function buildPayslipDraftForEmployee(state, empId, cutoffKey, hoursBasis) {
    var employees = state.employees || [];
    var emp = employees.find(function (e) { return e && e.id === empId; }) || employees[0];
    if (!emp) return null;
    var coData = computeCutoffPayrollData(state, cutoffKey || payrollState.cutoffKey);
    var er = coData.empRollup[emp.id] || null;
    var monthlySalaryPhp = getEmployeeMonthlySalaryPhp(emp);
    var hourlyRatePhp = monthlySalaryPhp / 160;
    var basis = hoursBasis || payrollState.psHoursBasis || 'approved';

    var regularHours = 80.00;
    var otHours = 0;
    var slHours = er ? er.slHours : 0;
    var ptoHours = er ? er.ptoHours : 0;
    var absentDays = 0;
    var absenceDeduction = 0;
    var lateMinutes = 0;
    var lateDeduction = 0;
    var miscDed = 0;
    var otherDed = 0;
    var effectiveStartDate = Solari.Time.getEmployeeEffectiveStartDate ? Solari.Time.getEmployeeEffectiveStartDate(emp) : '';
    var isProrated = false;
    var prorationNote = '';
    var stipendAmount = Number((getEmployeeStipendPhp(emp) / 2).toFixed(2));
    var regularAmount = 0;

    if (basis === 'fixed80') {
      regularHours = 80.00;
      otHours = er ? Number(((er.approvedOtMs || 0) / 3600000).toFixed(2)) : 0;
      regularAmount = Number((regularHours * hourlyRatePhp).toFixed(2));
    } else if (Solari.Time.computeEmployeeCutoffPayout) {
      var empCoShifts = coData.cutoffShifts.filter(function (s) { return s && s.employeeId === emp.id; });
      var pmPs = Solari.Time.computeEmployeeCutoffPayout(
        emp,
        empCoShifts,
        state.schedules || [],
        state.ptoRequests || [],
        coData.startKey,
        coData.endKey,
        state.selectedTimezone || 'America/Los_Angeles',
        Solari.Time.now(),
        { approvedOnly: basis === 'approved', allShiftsForOt: state.shifts || [], candidates: state.candidates || [] }
      );
      effectiveStartDate = pmPs.effectiveStartDate || effectiveStartDate;
      isProrated = Boolean(pmPs.isProrated);
      if (isProrated) {
        prorationNote = 'Training Start ' + effectiveStartDate + ' (' + pmPs.expectedDays + '/' + pmPs.totalCutoffExpectedDays + ' workdays · ₱' + Number(pmPs.dailyRatePhp || 0).toFixed(2) + '/day)';
      }
      regularHours = Number((pmPs.cappedRegularMs / 3600000).toFixed(2));
      otHours = Number((pmPs.approvedExcessHours || 0).toFixed(2));
      absentDays = Number(pmPs.absentDays || 0);
      absenceDeduction = Number((pmPs.absenceDeductionPhp || 0).toFixed(2));
      lateMinutes = Number(pmPs.totalLateMinutes || 0);
      lateDeduction = Number((pmPs.lateDeductionPhp || 0).toFixed(2));
      miscDed = Number((pmPs.undertimeDeductionPhp || 0).toFixed(2));

      var hasAnyApprovedRegular = pmPs.presentDays > 0 || regularHours > 0;
      if (basis === 'approved' && !hasAnyApprovedRegular) {
        // Strictly exclude unapproved entries from Est. Payout, while preserving auto-detected Absences (no clock-in)
        regularAmount = 0;
        stipendAmount = 0;
        lateDeduction = 0;
        miscDed = 0;
      } else {
        stipendAmount = Number((pmPs.proratedStipendCutoffPhp !== undefined ? pmPs.proratedStipendCutoffPhp : (getEmployeeStipendPhp(emp) / 2)).toFixed(2));
        // Show base earnings before itemized Absences & Late deductions so Net Take-Home Pay reconciles exactly
        var grossBaseBeforeDed = Number(pmPs.baseBeforeDedPhp || pmPs.regularPayoutPhp || 0);
        regularAmount = Number(Math.max(0, grossBaseBeforeDed - stipendAmount).toFixed(2));
        if (grossBaseBeforeDed < stipendAmount) {
          stipendAmount = Number(Math.max(0, grossBaseBeforeDed).toFixed(2));
        }
      }
    } else {
      regularHours = er ? Number(((basis === 'approved' ? (er.approvedRegularMs || 0) : (er.totalPayableMs || 0)) / 3600000).toFixed(2)) : 0;
      otHours = er ? Number(((er.approvedOtMs || 0) / 3600000).toFixed(2)) : 0;
      regularAmount = Number((regularHours * hourlyRatePhp).toFixed(2));
    }

    var otAmount = Number((otHours * hourlyRatePhp * 1.25).toFixed(2));
    var slAmount = Number((slHours * hourlyRatePhp).toFixed(2));
    var ptoAmount = Number((ptoHours * hourlyRatePhp).toFixed(2));
    var bonusAmount = 0;

    var payDate = computeDefaultPayDate(coData.endKey);
    var empCode = emp.employeeId || emp.id || 'SOL-EMP-0001';
    var clientAcct = (!emp.assignedClient || /solari|internal/i.test(emp.assignedClient)) ? 'Internal' : emp.assignedClient;
    var roleText = emp.title || (Array.isArray(emp.roles) ? emp.roles.join(' · ') : (emp.role || 'Specialist'));

    return {
      employeeId: emp.id,
      employeeName: emp.name || 'Employee',
      employeeEmail: emp.email || '',
      employeeCode: empCode,
      department: emp.department || 'Operations',
      role: roleText,
      clientAccount: clientAcct,
      effectiveStartDate: effectiveStartDate,
      isProrated: isProrated,
      prorationNote: prorationNote,
      payPeriod: formatPayPeriodShort(coData.startKey, coData.endKey),
      cutoffKey: coData.cutoffKey,
      cutoffLabel: coData.cutoffLabel,
      payDate: payDate,
      salary: monthlySalaryPhp,
      payMethod: emp.wiseAccount ? ('Wise (' + emp.wiseAccount + ')') : 'Direct Deposit',
      regularHours: regularHours,
      regularAmount: regularAmount,
      otHours: otHours,
      otAmount: otAmount,
      slHours: slHours,
      slAmount: slAmount,
      ptoHours: ptoHours,
      ptoAmount: ptoAmount,
      internetStipend: stipendAmount,
      bonus: bonusAmount,
      absentDays: absentDays,
      absenceDeduction: absenceDeduction,
      lateMinutes: lateMinutes,
      lateDeduction: lateDeduction,
      miscDeduction: miscDed,
      otherDeduction: otherDed,
      paymentStatus: 'Pending Final Approval',
      finalApproved: false,
      emailSent: false,
      paystubId: empCode + '-' + formatPayDateSlash(payDate)
    };
  }

  function computePayslipTotals(d) {
    var totalPayableHours = Number(d.regularHours || 0) + Number(d.otHours || 0) + Number(d.slHours || 0) + Number(d.ptoHours || 0);
    var totalGross = Number(d.regularAmount || 0) + Number(d.otAmount || 0) + Number(d.slAmount || 0) + Number(d.ptoAmount || 0) + Number(d.internetStipend || 0) + Number(d.bonus || 0);
    var totalDeductions = Number(d.absenceDeduction || 0) + Number(d.lateDeduction || 0) + Number(d.miscDeduction || 0) + Number(d.otherDeduction || 0);
    var netPay = Math.max(0, totalGross - totalDeductions);
    return {
      totalPayableHours: totalPayableHours,
      totalGross: totalGross,
      totalDeductions: totalDeductions,
      netPay: netPay
    };
  }

  function renderPaystubSheetHtml(d, opts) {
    if (!d) return '';
    var t = computePayslipTotals(d);
    var paystubId = (d.employeeCode || 'SOL-EMP') + '-' + formatPayDateSlash(d.payDate);
    var logoUrl = (opts && opts.logoUrl) || '/assets/solari-logo.png';
    var absDays = Number(d.absentDays || 0);
    var lateMins = Number(d.lateMinutes || 0);
    return '' +
      '<div class="paystub-sheet" id="solari-paystub-preview">' +
        '<div class="paystub-banner">' +
          '<div class="paystub-banner-brand-wrap">' +
            '<img src="' + esc(logoUrl) + '" alt="Solari Staffing" class="paystub-banner-logo" />' +
            '<span class="paystub-banner-brand">SOLARI STAFFING</span>' +
          '</div>' +
          '<span class="paystub-banner-title">OFFICIAL PAYSTUB</span>' +
        '</div>' +
        '<div class="paystub-meta-grid">' +
          '<div class="paystub-meta-col">' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Employee Name</span><span class="paystub-meta-val">' + esc(d.employeeName) + '</span></div>' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Employee ID</span><span class="paystub-meta-val">' + esc(d.employeeCode) + '</span></div>' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Department</span><span class="paystub-meta-val">' + esc(d.department) + '</span></div>' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Role</span><span class="paystub-meta-val">' + esc(d.role) + '</span></div>' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Client Account</span><span class="paystub-meta-val">' + esc(d.clientAccount) + '</span></div>' +
          '</div>' +
          '<div class="paystub-meta-col">' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Pay Period</span><span class="paystub-meta-val">' + esc(d.payPeriod) + '</span></div>' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Pay Date</span><span class="paystub-meta-val">' + esc(d.payDate) + '</span></div>' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Salary</span><span class="paystub-meta-val tabular">' + fmtPhp(d.salary) + '</span></div>' +
            '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Pay Method</span><span class="paystub-meta-val">' + esc(d.payMethod) + '</span></div>' +
            (d.effectiveStartDate ? '<div class="paystub-meta-row"><span class="paystub-meta-lbl">Start / Training</span><span class="paystub-meta-val tabular">' + esc(d.effectiveStartDate) + (d.isProrated ? ' (Prorated)' : '') + '</span></div>' : '') +
          '</div>' +
        '</div>' +
        '<div class="paystub-tables-grid">' +
          '<div>' +
            '<table class="paystub-tbl">' +
              '<thead><tr><th>Earnings Description</th><th class="num">Hours / Qty</th><th class="num">Amount</th></tr></thead>' +
              '<tbody>' +
                '<tr><td>Regular Hours (Approved)</td><td class="num">' + fmtNum(d.regularHours) + '</td><td class="num">' + fmtPhp(d.regularAmount) + '</td></tr>' +
                '<tr><td>Overtime (Approved OT)</td><td class="num">' + fmtNum(d.otHours) + '</td><td class="num">' + fmtPhp(d.otAmount) + '</td></tr>' +
                '<tr><td>Sick Leave (SL)</td><td class="num">' + fmtNum(d.slHours) + '</td><td class="num">' + fmtPhp(d.slAmount) + '</td></tr>' +
                '<tr><td>Paid Time Off (PTO)</td><td class="num">' + fmtNum(d.ptoHours) + '</td><td class="num">' + fmtPhp(d.ptoAmount) + '</td></tr>' +
                '<tr><td>Internet Stipend</td><td class="num">-</td><td class="num">' + fmtPhp(d.internetStipend) + '</td></tr>' +
                '<tr><td>Bonus</td><td class="num">-</td><td class="num">' + fmtPhp(d.bonus) + '</td></tr>' +
                '<tr class="paystub-sub-row"><td>Total Payable Hours</td><td class="num">' + fmtNum(t.totalPayableHours) + '</td><td class="num"></td></tr>' +
                '<tr class="paystub-gross-row"><td colspan="2">TOTAL GROSS EARNINGS</td><td class="num">' + fmtPhp(t.totalGross) + '</td></tr>' +
              '</tbody>' +
            '</table>' +
          '</div>' +
          '<div>' +
            '<table class="paystub-tbl">' +
              '<thead><tr><th>Deductions &amp; Adjustments</th><th>Time / Type</th><th class="num">Amount</th></tr></thead>' +
              '<tbody>' +
                '<tr><td>Absences</td><td style="color:#6b7280;">' + esc(absDays + (absDays === 1 ? ' day' : ' days')) + '</td><td class="num">' + fmtPhp(d.absenceDeduction || 0) + '</td></tr>' +
                '<tr><td>Late / Tardiness</td><td style="color:#6b7280;">' + esc(lateMins + (lateMins === 1 ? ' min' : ' mins')) + '</td><td class="num">' + fmtPhp(d.lateDeduction || 0) + '</td></tr>' +
                '<tr><td>Misc / Undertime</td><td style="color:#6b7280;">Adjustments</td><td class="num">' + fmtPhp(d.miscDeduction || 0) + '</td></tr>' +
                '<tr><td>Other Deductions</td><td style="color:#6b7280;">Adjustments</td><td class="num">' + fmtPhp(d.otherDeduction || 0) + '</td></tr>' +
              '</tbody>' +
            '</table>' +
            '<div class="paystub-net-box">' +
              '<div class="paystub-net-row is-ded"><span>TOTAL DEDUCTIONS</span><span class="tabular">' + fmtPhp(t.totalDeductions) + '</span></div>' +
              '<div class="paystub-net-row is-net"><span>NET TAKE-HOME PAY</span><span class="tabular">' + fmtPhp(t.netPay) + '</span></div>' +
              '<div class="paystub-net-row is-status"><span>Payment Status</span><strong>' + esc(d.paymentStatus) + (d.finalApprovedBy ? (' · ' + esc(d.finalApprovedBy)) : '') + '</strong></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="paystub-footer-id">Paystub ID# ' + esc(paystubId) + (d.prorationNote ? (' · ' + esc(d.prorationNote)) : '') + '</div>' +
        '<div class="paystub-privacy-notice">' +
          '<strong>CONFIDENTIALITY &amp; DATA PRIVACY NOTICE:</strong> This paystub contains strictly confidential compensation and personal information intended solely for the named recipient. Unauthorized disclosure, copying, distribution, or retention of this document is strictly prohibited. All personal and payroll data herein are collected, processed, and protected in strict compliance with the <strong>Philippine Data Privacy Act of 2012 (Republic Act No. 10173)</strong> and its Implementing Rules and Regulations.' +
        '</div>' +
      '</div>';
  }

  function openPaystubPrintWindow(d) {
    if (!d) return;
    var originUrl = (global.location && global.location.origin && global.location.origin !== 'null') ? global.location.origin : '';
    var sheetHtml = renderPaystubSheetHtml(d, { logoUrl: originUrl + '/assets/solari-logo.png' });
    var paystubId = (d.employeeCode || 'SOL-EMP') + '-' + formatPayDateSlash(d.payDate);
    var pop = null;
    try { pop = global.open('', '_blank', 'width=1050,height=780,resizable=yes,scrollbars=yes'); } catch (e) { pop = null; }
    if (!pop || !pop.document) {
      global.print();
      return;
    }
    var css = '' +
      '@page { size: landscape; margin: 12mm; }' +
      'body { margin: 0; padding: 18px; background: #fff; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #111827; -webkit-print-color-adjust: exact; print-color-adjust: exact; }' +
      '.paystub-sheet { max-width: 960px; margin: 0 auto; background: #fff; padding: 10px; }' +
      '.paystub-banner { background: #1f3d73; color: #fff; display: flex; justify-content: space-between; align-items: center; padding: 11px 16px; font-weight: 800; }' +
      '.paystub-banner-brand-wrap { display: flex; align-items: center; gap: 10px; }' +
      '.paystub-banner-logo { height: 28px; width: auto; background: #fff; border-radius: 4px; padding: 2px 5px; object-fit: contain; }' +
      '.paystub-banner-brand { font-size: 16px; } .paystub-banner-title { font-size: 13px; letter-spacing: 0.06em; }' +
      '.paystub-meta-grid { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #d1d5db; border-top: 0; margin-bottom: 16px; }' +
      '.paystub-meta-col { padding: 6px 12px; } .paystub-meta-col:first-child { border-right: 1px solid #e5e7eb; }' +
      '.paystub-meta-row { display: grid; grid-template-columns: 126px 1fr; gap: 8px; padding: 4px 0; font-size: 12px; }' +
      '.paystub-meta-lbl { color: #4b5563; } .paystub-meta-val { color: #111827; font-weight: 700; }' +
      '.paystub-tables-grid { display: grid; grid-template-columns: 1.08fr 1fr; gap: 20px; align-items: start; }' +
      '.paystub-tbl { width: 100%; border-collapse: collapse; font-size: 12px; border: 1px solid #d1d5db; }' +
      '.paystub-tbl thead th { background: #1f3d73; color: #fff; font-weight: 700; padding: 7px 10px; text-align: left; }' +
      '.paystub-tbl thead th.num, .paystub-tbl tbody td.num { text-align: right; font-variant-numeric: tabular-nums; }' +
      '.paystub-tbl tbody td { padding: 6px 10px; border-bottom: 1px solid #e5e7eb; }' +
      '.paystub-tbl tbody tr.paystub-sub-row td { font-weight: 700; background: #f8fafc; }' +
      '.paystub-tbl tbody tr.paystub-gross-row td { font-weight: 800; background: #eef2f7; border-top: 1px solid #cbd5e1; }' +
      '.paystub-net-box { margin-top: 18px; border: 1px solid #d1d5db; }' +
      '.paystub-net-row { display: flex; justify-content: space-between; padding: 7px 10px; font-size: 12px; border-bottom: 1px solid #e5e7eb; }' +
      '.paystub-net-row.is-ded { font-weight: 700; background: #f8fafc; border-bottom: 2px solid #047857; }' +
      '.paystub-net-row.is-net { font-weight: 800; font-size: 13.5px; background: #f0fdf4; color: #064e3b; border-bottom: 2px solid #047857; }' +
      '.paystub-net-row.is-status { border-bottom: 0; color: #4b5563; } .paystub-net-row.is-status strong { color: #047857; }' +
      '.paystub-footer-id { margin-top: 14px; font-size: 11px; font-style: italic; color: #6b7280; }' +
      '.paystub-privacy-notice { margin-top: 10px; padding: 8px 10px; border-top: 1px solid #d1d5db; background: #f8fafc; font-size: 9.5px; line-height: 1.45; color: #4b5563; }' +
      '.paystub-privacy-notice strong { color: #1f3d73; }';
    pop.document.open();
    pop.document.write('<!DOCTYPE html><html><head><title>Solari Paystub · ' + esc(paystubId) + '</title><style>' + css + '</style></head><body>' + sheetHtml + '<script>window.onload=function(){window.print();};<\/script></body></html>');
    pop.document.close();
  }

  function buildPayrollRegisterTable(state) {
    var co = computeCutoffPayrollData(state, payrollState.cutoffKey);
    var headers = [
      'Cut-Off', 'Client', 'Workflow', 'Employee ID', 'Employee Name',
      'Training / Start Date', 'Prorated', 'Wise Account',
      'Total Payable Hours', 'Approved Regular Hours', 'Approved OT Hours', 'Non-Approved Hours',
      'Absences (Days)', 'Late / Tardiness (Mins)',
      'Monthly Salary (PHP)', 'Hourly Rate (PHP)', 'Deductions (PHP)', 'Est. Approved Cut-Off Payout (PHP)'
    ];
    var rows = [];
    Object.keys(co.clientMap).sort().forEach(function (cName) {
      var cNode = co.clientMap[cName];
      Object.keys(cNode.workflows).forEach(function (wfId) {
        var wNode = cNode.workflows[wfId];
        Object.keys(wNode.users).forEach(function (uid) {
          var u = wNode.users[uid];
          var emp = u.emp;
          var pm = u.payoutMeta || {};
          var totalDed = Number(((pm.absenceDeductionPhp || 0) + (pm.lateDeductionPhp || 0) + (pm.undertimeDeductionPhp || 0)).toFixed(2));
          rows.push([
            co.cutoffLabel,
            cName,
            wNode.name,
            emp.employeeId || emp.id,
            emp.name,
            pm.effectiveStartDate || (Solari.Time.getEmployeeEffectiveStartDate ? Solari.Time.getEmployeeEffectiveStartDate(emp) : ''),
            pm.isProrated ? ('Yes (' + Math.round((pm.prorationFactor || 0) * 100) + '%)') : 'No',
            emp.wiseAccount || '',
            Number((u.totalPayableMs / 3600000).toFixed(2)),
            Number(((u.approvedRegularMs !== undefined ? u.approvedRegularMs : u.approvedMs) / 3600000).toFixed(2)),
            Number(((u.approvedOtMs || 0) / 3600000).toFixed(2)),
            Number((u.unapprovedMs / 3600000).toFixed(2)),
            Number(pm.absentDays || 0),
            Number(pm.totalLateMinutes || 0),
            Number(getEmployeeMonthlySalaryPhp(emp).toFixed(2)),
            Number(u.hourlyPhp.toFixed(2)),
            totalDed,
            Number(u.payoutPhp.toFixed(2))
          ]);
        });
      });
    });
    return { co: co, headers: headers, rows: rows };
  }

  function exportPayrollRegisterCsv(state) {
    var tbl = buildPayrollRegisterTable(state);
    var lines = [tbl.headers.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(',')];
    tbl.rows.forEach(function (r) {
      lines.push(r.map(function (v) {
        return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      }).join(','));
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'Solari_Payroll_Register_' + (tbl.co.startKey || 'cutoff') + '_to_' + (tbl.co.endKey || 'end') + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function exportPayrollRegisterXlsx(state) {
    var tbl = buildPayrollRegisterTable(state);
    var fname = 'Solari_Payroll_Register_' + (tbl.co.startKey || 'cutoff') + '_to_' + (tbl.co.endKey || 'end') + '.xlsx';
    if (Solari.XLSX && typeof Solari.XLSX.downloadWorkbook === 'function') {
      Solari.XLSX.downloadWorkbook(fname, 'Payroll Register', tbl.headers, tbl.rows);
    } else {
      exportPayrollRegisterCsv(state);
    }
  }

  function renderPayrollRunTab(state) {
    var isManager = Solari.Store.isManagerOrUp();
    var co = computeCutoffPayrollData(state, payrollState.cutoffKey);
    if (!payrollState.cutoffKey && co.cutoffKey) payrollState.cutoffKey = co.cutoffKey;

    var clientNames = Object.keys(co.clientMap).sort(function (a, b) {
      if (a === 'Solari Management') return 1;
      if (b === 'Solari Management') return -1;
      return a.localeCompare(b);
    });

    // Build synced workflow & user dropdowns
    var wfList = [];
    var seenWf = {};
    clientNames.forEach(function (cName) {
      if (payrollState.clientFilter !== 'All' && payrollState.clientFilter !== cName) return;
      var cNode = co.clientMap[cName];
      Object.keys(cNode.workflows).forEach(function (wfId) {
        if (!seenWf[wfId]) {
          seenWf[wfId] = true;
          wfList.push({ id: wfId, label: cName + ' · ' + cNode.workflows[wfId].name });
        }
      });
    });
    if (payrollState.workflowFilter !== 'All' && !wfList.some(function (w) { return w.id === payrollState.workflowFilter; })) {
      payrollState.workflowFilter = 'All';
    }

    var syncedUsers = [];
    var seenU = {};
    clientNames.forEach(function (cName) {
      if (payrollState.clientFilter !== 'All' && payrollState.clientFilter !== cName) return;
      var cNode = co.clientMap[cName];
      Object.keys(cNode.workflows).forEach(function (wfId) {
        if (payrollState.workflowFilter !== 'All' && payrollState.workflowFilter !== wfId) return;
        var wNode = cNode.workflows[wfId];
        Object.keys(wNode.users).forEach(function (uid) {
          if (!seenU[uid]) {
            seenU[uid] = true;
            syncedUsers.push(wNode.users[uid].emp);
          }
        });
      });
    });
    syncedUsers.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    if (payrollState.employeeFilter !== 'All' && !syncedUsers.some(function (e) { return e.id === payrollState.employeeFilter; })) {
      payrollState.employeeFilter = 'All';
    }

    var totalPayableMs = 0;
    var totalApprovedMs = 0;
    var totalUnapprovedMs = 0;
    var totalPayoutPhp = 0;

    var treeHtml = clientNames.filter(function (cName) {
      return payrollState.clientFilter === 'All' || payrollState.clientFilter === cName;
    }).map(function (cName) {
      var cNode = co.clientMap[cName];
      var cCollapsed = Boolean(payrollState.collapsedClients[cName]);
      var cPayable = 0;
      var cApproved = 0;
      var cUnapproved = 0;
      var cPayout = 0;
      var cWfBlocks = [];

      Object.keys(cNode.workflows).sort(function (a, b) {
        return String(cNode.workflows[a].name || '').localeCompare(String(cNode.workflows[b].name || ''));
      }).forEach(function (wfId) {
        if (payrollState.workflowFilter !== 'All' && payrollState.workflowFilter !== wfId) return;
        var wNode = cNode.workflows[wfId];
        var wKey = cName + '::' + wfId;
        var wCollapsed = Boolean(payrollState.collapsedWorkflows[wKey]);
        var wPayable = 0;
        var wApproved = 0;
        var wUnapproved = 0;
        var wPayout = 0;
        var userRows = [];

        Object.keys(wNode.users).map(function (uid) { return wNode.users[uid]; }).sort(function (a, b) {
          return (b.totalPayableMs - a.totalPayableMs) || String(a.emp.name || '').localeCompare(String(b.emp.name || ''));
        }).forEach(function (u) {
          if (payrollState.employeeFilter !== 'All' && payrollState.employeeFilter !== u.emp.id) return;
          if (payrollState.approvalFilter === 'ApprovedOnly' && u.approvedMs <= 0) return;
          if (payrollState.approvalFilter === 'HasUnapproved' && u.unapprovedMs <= 0) return;

          wPayable += u.totalPayableMs;
          wApproved += u.approvedMs;
          wUnapproved += u.unapprovedMs;
          wPayout += u.payoutPhp;

          var totalDec = (u.totalPayableMs / 3600000).toFixed(2);
          var appDec = (u.approvedMs / 3600000).toFixed(2);
          var unappDec = (u.unapprovedMs / 3600000).toFixed(2);
          var statusPill = u.shiftCount === 0
            ? '<span class="status-pill status-out">Salaried / No Logs</span>'
            : (u.unapprovedMs > 0
                ? '<span class="status-pill status-break">' + u.unapprovedShifts + ' Pending · ' + u.approvedShifts + ' Approved</span>'
                : '<span class="status-pill status-in">✓ 100% Approved</span>');

          var pmU = u.payoutMeta || {};
          var otDec = ((u.approvedOtMs || 0) / 3600000).toFixed(2);
          var absentDatesTip = Array.isArray(pmU.absentDates) && pmU.absentDates.length
            ? ('Absent (no clock-in): ' + pmU.absentDates.join(', '))
            : '';
          var prorateTag = pmU.isProrated
            ? (' <span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;" title="Fixed monthly salary retained · counted per day from Training Date">Training: ' + esc(pmU.effectiveStartDate) + ' (' + (pmU.presentDays || 0) + '/' + (pmU.expectedDays || 0) + 'd)</span>')
            : '';
          var absentBadgeHtml = pmU.absentDays > 0
            ? (' <span class="status-pill status-late" style="font-size:10px; padding:1px 6px;" title="' + esc(absentDatesTip) + '">⚠ ' + pmU.absentDays + 'd Absent</span>')
            : '';
          var dedTags = [];
          if (pmU.absentDays > 0) dedTags.push(pmU.absentDays + 'd absent (-' + fmtPhp(pmU.absenceDeductionPhp || 0) + ')');
          if (pmU.totalLateMinutes > 0) dedTags.push(pmU.totalLateMinutes + 'm late');

          userRows.push(
            '<tr>' +
              '<td style="padding-left:34px;">' +
                '<strong>' + esc(u.emp.name) + '</strong>' + prorateTag + absentBadgeHtml +
                '<div style="font-size:11px; color:var(--text-muted);">' + esc(u.emp.employeeId || u.emp.id) +
                  (u.emp.wiseAccount ? (' · Wise: ' + esc(u.emp.wiseAccount)) : ' · <span style="color:#b45309;">⚠ No Wise Info</span>') +
                  (pmU.effectiveStartDate ? (' · Training/Start: ' + esc(pmU.effectiveStartDate)) : '') +
                  (pmU.dailyRatePhp ? (' · ' + fmtPhp(pmU.dailyRatePhp) + '/day') : '') + '</div>' +
                (function () {
                  var psKeyW = (u.emp.employeeId || u.emp.id) + '-' + (co.endKey || '');
                  var wp = (payrollState.wisePaidMap && (payrollState.wisePaidMap[psKeyW] || payrollState.wisePaidMap[u.emp.id + '::' + co.cutoffKey])) || null;
                  if (!wp) return '';
                  var wpSt = String(wp.status || 'queued').toLowerCase();
                  var wpCls = wpSt === 'paid' || wpSt === 'outgoing_payment_sent' ? 'status-in' : (wpSt === 'failed' || wpSt === 'bounced_back' ? 'status-late' : 'status-break');
                  var wpLbl = wpSt === 'paid' || wpSt === 'outgoing_payment_sent' ? '✓ Wise Paid' : (wpSt === 'failed' || wpSt === 'bounced_back' ? '✖ Wise Failed' : '⏳ Wise ' + wpSt);
                  return '<div style="margin-top:3px;"><span class="status-pill ' + wpCls + '" style="font-size:9.5px; padding:1px 6px;">' + esc(wpLbl) + '</span></div>';
                })() +
              '</td>' +
              '<td class="tabular"><strong>' + esc(Solari.Time.formatDuration(u.totalPayableMs, false)) + '</strong> <span style="font-size:11px; color:var(--text-muted);">(' + totalDec + 'h)</span></td>' +
              '<td class="tabular"><span class="status-pill status-in" style="font-size:11px; padding:1px 7px;">✓ ' + appDec + 'h</span>' +
                (u.approvedOtMs > 0 ? '<div style="font-size:10px; color:var(--emerald); margin-top:2px;">incl. +' + otDec + 'h Approved OT</div>' : '') + '</td>' +
              '<td class="tabular">' + (u.unapprovedMs > 0
                ? '<span class="status-pill status-break" style="font-size:11px; padding:1px 7px;">⏳ ' + unappDec + 'h</span>'
                : '<span style="color:var(--text-muted); font-size:12px;">0.00h</span>') + '</td>' +
              '<td class="tabular"><strong>' + fmtPhp(u.payoutPhp) + '</strong><div style="font-size:10.5px; color:var(--text-muted);" title="' + esc(absentDatesTip) + '">' +
                (u.workflowSplitCount > 1
                  ? ('<span>Split across ' + u.workflowSplitCount + ' workflows · ' + fmtPhp(u.totalEmpCutoffPayoutPhp) + ' total</span>')
                  : (dedTags.length ? ('<span style="color:#b91c1c;">' + esc(dedTags.join(' · ')) + '</span>') : ((pmU.presentDays || 0) + '/' + (pmU.expectedDays || 0) + 'd · ' + fmtPhp(pmU.monthlyTotalPhp || getEmployeeMonthlySalaryPhp(u.emp)) + '/mo fixed'))) +
              '</div></td>' +
              '<td>' + statusPill + '</td>' +
              '<td style="white-space:nowrap;">' +
                '<button type="button" class="btn btn-primary btn-xs" data-action="pr-open-payslip" data-emp-id="' + esc(u.emp.id) + '" data-cutoff-key="' + esc(co.cutoffKey) + '">🧾 Payslip</button> ' +
                (function () {
                  if (!(Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())) return '';
                  var psKeyRow = (u.emp.employeeId || u.emp.id) + '-' + (co.endKey || '');
                  var wpRow = (payrollState.wisePaidMap && (payrollState.wisePaidMap[psKeyRow] || payrollState.wisePaidMap[u.emp.id + '::' + co.cutoffKey])) || null;
                  if (wpRow && !['failed', 'bounced_back', 'cancelled'].includes(String(wpRow.status || '').toLowerCase())) {
                    return '<span class="status-pill status-in" style="font-size:10px; padding:2px 6px; margin-right:3px;">✓ Paid</span>';
                  }
                  var amtRow = Number(u.totalEmpCutoffPayoutPhp !== undefined ? u.totalEmpCutoffPayoutPhp : u.payoutPhp || 0);
                  return '<button type="button" class="btn btn-emerald btn-xs" data-action="pr-wise-pay-single" data-emp-id="' + esc(u.emp.id) + '" data-cutoff-key="' + esc(co.cutoffKey) + '" data-paystub-id="' + esc(psKeyRow) + '" data-amount-php="' + esc(amtRow.toFixed(2)) + '" title="1-Click Wise transfer for this agent">💸 Wise Pay</button> ';
                })() +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="wfm-sched-drill" data-emp-id="' + esc(u.emp.id) + '">📅 Drill-Down</button>' +
              '</td>' +
            '</tr>'
          );
        });

        if (!userRows.length) return;
        cPayable += wPayable;
        cApproved += wApproved;
        cUnapproved += wUnapproved;
        cPayout += wPayout;

        cWfBlocks.push(
          '<div class="tc-wf-block">' +
            '<div class="tc-wf-head" data-action="pr-toggle-wf" data-pr-key="' + esc(wKey) + '">' +
              '<div style="display:flex; align-items:center; gap:8px;">' +
                '<span class="tc-chev">' + (wCollapsed ? '▸' : '▾') + '</span>' +
                '<strong>' + esc(wNode.name) + '</strong>' +
                '<span class="status-pill status-out" style="font-size:10.5px; padding:1px 7px;">' + userRows.length + ' user' + (userRows.length === 1 ? '' : 's') + '</span>' +
              '</div>' +
              '<div class="tc-head-metrics tabular">' +
                '<span>Payable: <strong>' + (wPayable / 3600000).toFixed(2) + 'h</strong></span>' +
                '<span style="color:var(--emerald);">Approved: <strong>' + (wApproved / 3600000).toFixed(2) + 'h</strong></span>' +
                '<span style="color:' + (wUnapproved > 0 ? '#b45309' : 'var(--text-muted)') + ';">Non-Approved: <strong>' + (wUnapproved / 3600000).toFixed(2) + 'h</strong></span>' +
                '<span>Payout: <strong>' + fmtPhp(wPayout) + '</strong></span>' +
              '</div>' +
            '</div>' +
            (wCollapsed ? '' : (
              '<div class="table-wrap"><table>' +
                '<thead><tr><th style="padding-left:34px;">User</th><th>Total Payable Hours</th><th>Approved Hours</th><th>Non-Approved Hours</th><th>Est. Payout (Salary/hr)</th><th>Readiness</th><th>Actions</th></tr></thead>' +
                '<tbody>' + userRows.join('') + '</tbody>' +
              '</table></div>'
            )) +
          '</div>'
        );
      });

      if (!cWfBlocks.length) return '';
      totalPayableMs += cPayable;
      totalApprovedMs += cApproved;
      totalUnapprovedMs += cUnapproved;
      totalPayoutPhp += cPayout;

      var isSolari = /solari/i.test(cName);
      return '<div class="tc-client-card">' +
        '<div class="tc-client-head" data-action="pr-toggle-client" data-pr-key="' + esc(cName) + '">' +
          '<div style="display:flex; align-items:center; gap:8px;">' +
            '<span class="tc-chev">' + (cCollapsed ? '▸' : '▾') + '</span>' +
            '<span style="font-size:14px; font-weight:800;">' + (isSolari ? '🏛️ ' : '🏢 ') + esc(cName) + '</span>' +
            (isSolari ? '<span class="status-pill status-pto" style="font-size:10px; padding:1px 7px;">Internal / Solari</span>' : '') +
          '</div>' +
          '<div class="tc-head-metrics tabular">' +
            '<span>Payable: <strong>' + (cPayable / 3600000).toFixed(2) + 'h</strong></span>' +
            '<span style="color:var(--emerald);">✓ Approved: <strong>' + (cApproved / 3600000).toFixed(2) + 'h</strong></span>' +
            '<span style="color:' + (cUnapproved > 0 ? '#b45309' : 'var(--text-muted)') + ';">⏳ Non-Approved: <strong>' + (cUnapproved / 3600000).toFixed(2) + 'h</strong></span>' +
            '<span>Payout: <strong style="color:var(--emerald);">' + fmtPhp(cPayout) + '</strong></span>' +
          '</div>' +
        '</div>' +
        (cCollapsed ? '' : cWfBlocks.join('')) +
      '</div>';
    }).join('');

    var approvedPct = totalPayableMs > 0 ? Math.round((totalApprovedMs / totalPayableMs) * 100) : 100;
    var cutoffOptsHtml = co.cutoffOptions.map(function (c) {
      var val = c.startKey + '::' + c.endKey;
      return '<option value="' + esc(val) + '"' + (val === co.cutoffKey ? ' selected' : '') + '>' + esc(c.label) + '</option>';
    }).join('');
    var clientOptsHtml = '<option value="All"' + (payrollState.clientFilter === 'All' ? ' selected' : '') + '>All Clients (incl. Solari)</option>' +
      clientNames.map(function (c) { return '<option value="' + esc(c) + '"' + (payrollState.clientFilter === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    var wfOptsHtml = '<option value="All"' + (payrollState.workflowFilter === 'All' ? ' selected' : '') + '>All Workflows</option>' +
      wfList.map(function (w) { return '<option value="' + esc(w.id) + '"' + (payrollState.workflowFilter === w.id ? ' selected' : '') + '>' + esc(w.label) + '</option>'; }).join('');
    var userOptsHtml = '<option value="All"' + (payrollState.employeeFilter === 'All' ? ' selected' : '') + '>All Users (' + syncedUsers.length + ')</option>' +
      syncedUsers.map(function (e) { return '<option value="' + esc(e.id) + '"' + (payrollState.employeeFilter === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>'; }).join('');

    var pastRuns = (state.payrollRuns || []).slice(0, 8);
    var pastRunsHtml = pastRuns.map(function (r) {
      return '<tr>' +
        '<td><strong>' + esc(r.cutoffLabel || r.cutoffKey) + '</strong></td>' +
        '<td class="tabular">' + fmtNum(r.approvedHours) + 'h / ' + fmtNum(r.totalPayableHours) + 'h</td>' +
        '<td class="tabular"><strong>' + fmtPhp(r.totalPayoutPhp) + '</strong></td>' +
        '<td><span class="status-pill status-in">' + esc(r.status || 'Finalized') + '</span></td>' +
        '<td style="font-size:11.5px; color:var(--text-muted);">' + esc(r.finalizedBy || 'Manager') + ' · ' + esc(Solari.Time.formatDateTimeInZone ? Solari.Time.formatDateTimeInZone(r.finalizedAt || Date.now(), state.selectedTimezone) : new Date(r.finalizedAt || Date.now()).toLocaleDateString()) + '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="grid-4" style="margin-bottom:12px;">' +
        '<div class="card kpi-card"><div class="kpi-label">Total Payable Hours</div><div class="kpi-value tabular">' + (totalPayableMs / 3600000).toFixed(2) + 'h</div><div class="kpi-meta">' + esc(co.cutoffLabel) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Approved Hours</div><div class="kpi-value tabular" style="color:var(--emerald);">' + (totalApprovedMs / 3600000).toFixed(2) + 'h</div><div class="kpi-meta">' + approvedPct + '% cleared for payroll</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Non-Approved Hours</div><div class="kpi-value tabular" style="color:' + (totalUnapprovedMs > 0 ? '#d97706' : 'var(--text-muted)') + ';">' + (totalUnapprovedMs / 3600000).toFixed(2) + 'h</div><div class="kpi-meta">' + co.readiness.unapprovedShifts + ' shift(s) pending approval</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Est. Cut-Off Payout</div><div class="kpi-value tabular" style="color:var(--emerald);">' + fmtPhp(totalPayoutPhp) + '</div><div class="kpi-meta">Approved regular &amp; approved OT only (excl. pending)</div></div>' +
      '</div>' +

      // Pre-Run Readiness & Actions Bar
      '<div class="card" style="margin-bottom:12px; border-left:4px solid ' + (co.readiness.unapprovedShifts > 0 || co.readiness.openShifts > 0 ? '#d97706' : '#10b981') + ';">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">' +
          '<div>' +
            '<div style="font-weight:700; font-size:13px; margin-bottom:3px;">Payroll Pre-Run Readiness Check · ' + esc(co.cutoffLabel) + '</div>' +
            '<div style="display:flex; gap:8px; flex-wrap:wrap; font-size:11.5px;">' +
              '<span class="status-pill ' + (co.readiness.unapprovedShifts > 0 ? 'status-break' : 'status-in') + '">' + (co.readiness.unapprovedShifts > 0 ? ('⚠ ' + co.readiness.unapprovedShifts + ' Unapproved Shifts') : '✓ All Shifts Approved') + '</span>' +
              '<span class="status-pill ' + (co.readiness.openShifts > 0 ? 'status-late' : 'status-in') + '">' + (co.readiness.openShifts > 0 ? ('⚠ ' + co.readiness.openShifts + ' Open Clock-Ins') : '✓ Zero Open Shifts') + '</span>' +
              '<span class="status-pill ' + (co.readiness.pendingExcessShifts > 0 ? 'status-break' : 'status-out') + '">Pending OT Requests: ' + co.readiness.pendingExcessShifts + '</span>' +
              '<span class="status-pill ' + (co.readiness.pendingDisputes > 0 ? 'status-break' : 'status-out') + '">Open Disputes: ' + co.readiness.pendingDisputes + '</span>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            (isManager && co.readiness.unapprovedShiftIds.length > 0 ? '<button type="button" class="btn btn-emerald btn-xs" data-action="pr-bulk-approve-cutoff">✓ Approve All ' + co.readiness.unapprovedShiftIds.length + ' Pending Shifts</button>' : '') +
            '<button type="button" class="btn btn-primary btn-xs" data-action="pr-export-xlsx">📊 Export Excel (.xlsx)</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="pr-export-csv">📥 Export CSV</button>' +
            (isManager ? '<button type="button" class="btn btn-secondary btn-xs" data-action="pr-batch-payslips">🧾 Batch Generate Payslips</button>' : '') +
            (isManager ? '<button type="button" class="btn btn-secondary btn-xs" data-action="pr-finalize-run">🔒 Lock Cut-Off</button>' : '') +
            (isManager ? '<button type="button" class="btn btn-emerald btn-xs" data-action="pr-final-approve-all">✅ Final Approval &amp; Email Paystubs</button>' : '') +
            ((Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp()) ? '<button type="button" class="btn btn-primary btn-xs" data-action="pr-open-wise-modal">💸 1-Click Wise Payroll (Sandbox)</button>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:12px;">' +
        '<div class="am-toolbar" style="margin-bottom:12px;">' +
          '<div class="am-toolbar-left"><h2 class="card-title" style="margin:0;">Cut-Off Payable Hours by Client, Workflow &amp; User</h2></div>' +
          '<div class="am-toolbar-right">' +
            '<select id="pr-cutoff-select" class="select" style="width:auto;">' + cutoffOptsHtml + '</select>' +
            '<select id="pr-client-filter" class="select" style="width:auto;">' + clientOptsHtml + '</select>' +
            '<select id="pr-workflow-filter" class="select" style="width:auto;">' + wfOptsHtml + '</select>' +
            '<select id="pr-user-filter" class="select" style="width:auto;">' + userOptsHtml + '</select>' +
            '<select id="pr-approval-filter" class="select" style="width:auto;">' +
              '<option value="All"' + (payrollState.approvalFilter === 'All' ? ' selected' : '') + '>All Hours</option>' +
              '<option value="ApprovedOnly"' + (payrollState.approvalFilter === 'ApprovedOnly' ? ' selected' : '') + '>Approved Hours Only</option>' +
              '<option value="HasUnapproved"' + (payrollState.approvalFilter === 'HasUnapproved' ? ' selected' : '') + '>Needs Approval</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        (treeHtml || '<div class="empty-state" style="padding:24px;">No payroll entries match the selected cut-off filters.</div>') +
      '</div>' +

      '<div class="card" style="margin-bottom:12px;">' +
        '<div class="card-header"><h2 class="card-title">Finalized Payroll Runs History (' + pastRuns.length + ')</h2></div>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Cut-Off Period</th><th>Approved / Total Hours</th><th>Total Payout</th><th>Status</th><th>Finalized By</th></tr></thead>' +
          '<tbody>' + (pastRunsHtml || '<tr><td colspan="5" class="empty-state">No finalized payroll runs recorded yet. Click "Finalize &amp; Lock Cut-Off" when ready.</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>' +

      ((Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())
        ? '<div class="card">' +
            '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
              '<div>' +
                '<h2 class="card-title" style="margin:0;">💸 Wise Sandbox Transfer Batches (' + (payrollState.wiseBatches || []).length + ')</h2>' +
                '<div class="muted" style="font-size:11.5px;">' +
                  (payrollState.wiseStatus && payrollState.wiseStatus.liveSandboxConfigured
                    ? '🟢 Connected to Wise Sandbox API (<code>api.wise-sandbox.com</code>) · RSA-2048 SCA ready'
                    : '🧪 Sandbox Dry-Run Simulator active (add <code>WISE_API_TOKEN</code>, <code>WISE_PROFILE_ID</code> &amp; <code>WISE_SCA_PRIVATE_KEY_PEM</code> to switch to live Wise Sandbox)') +
                '</div>' +
              '</div>' +
              '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
                '<button type="button" class="btn btn-primary btn-xs" data-action="pr-open-wise-recipients">🔄 Manage &amp; Sync Recipients</button>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="pr-refresh-wise">↻ Refresh Wise</button>' +
              '</div>' +
            '</div>' +
            (function () {
              var rs = (Solari.Store && Solari.Store.getWiseReadinessSummary) ? Solari.Store.getWiseReadinessSummary(state) : null;
              if (!rs) return '';
              return '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; padding:8px 10px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:11.5px; align-items:center;">' +
                '<strong>Phase 2 Recipient Readiness:</strong>' +
                '<span class="status-pill status-in">✓ ' + rs.verifiedCount + ' Verified</span>' +
                '<span class="status-pill status-billable">⚡ ' + rs.readyToSyncCount + ' Ready to Sync</span>' +
                '<span class="status-pill ' + (rs.missingCount > 0 ? 'status-break' : 'status-out') + '">⚠ ' + rs.missingCount + ' Missing Info</span>' +
                '<span class="status-pill status-out">⊘ ' + rs.excludedCount + ' Excluded</span>' +
              '</div>';
            })() +
            '<div class="table-wrap"><table>' +
              '<thead><tr><th>Batch ID</th><th>Mode</th><th>Cut-Off</th><th>Transfers</th><th>Total PHP</th><th>Source Debit</th><th>Status</th></tr></thead>' +
              '<tbody>' + ((payrollState.wiseBatches || []).length
                ? (payrollState.wiseBatches || []).slice(0, 10).map(function (b) {
                    var bSt = String(b.status || 'completed').toLowerCase();
                    var bCls = bSt === 'paid' || bSt === 'completed' || bSt === 'simulated' ? 'status-in' : (bSt === 'failed' ? 'status-late' : 'status-break');
                    return '<tr>' +
                      '<td><code>' + esc(b.id || b.batchGroupId || '—') + '</code></td>' +
                      '<td><span class="status-pill status-billable" style="font-size:10px;">' + esc(b.mode === 'wise_sandbox' ? 'Wise Sandbox API' : 'Sandbox Simulator') + '</span></td>' +
                      '<td class="tabular">' + esc(b.cutoffKey || '—') + '</td>' +
                      '<td class="tabular">' + esc((b.transfers || []).length) + '</td>' +
                      '<td class="tabular"><strong>' + fmtPhp(b.totalPhp || 0) + '</strong></td>' +
                      '<td class="tabular">' + esc(b.sourceCurrency || 'USD') + ' ' + esc(Number(b.totalSourceDebit || 0).toFixed(2)) + '</td>' +
                      '<td><span class="status-pill ' + bCls + '" style="font-size:10px;">' + esc(b.status || 'simulated') + '</span></td>' +
                    '</tr>';
                  }).join('')
                : '<tr><td colspan="7" class="empty-state">No Wise transfer batches yet. Click <strong>💸 1-Click Wise Payroll (Sandbox)</strong> to preview &amp; test a batch.</td></tr>') + '</tbody>' +
            '</table></div>' +
          '</div>'
        : '');
  }

  function renderPayslipGeneratorTab(state) {
    var employees = (state.employees || []).slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    var co = computeCutoffPayrollData(state, payrollState.psCutoffKey || payrollState.cutoffKey);
    if (!payrollState.psCutoffKey && co.cutoffKey) payrollState.psCutoffKey = co.cutoffKey;
    if (!payrollState.psEmployeeId && employees[0]) payrollState.psEmployeeId = employees[0].id;
    if (!payrollState.psDraft) {
      payrollState.psDraft = buildPayslipDraftForEmployee(state, payrollState.psEmployeeId, payrollState.psCutoffKey, payrollState.psHoursBasis);
    }
    var d = payrollState.psDraft;
    var empOpts = employees.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (e.id === payrollState.psEmployeeId ? ' selected' : '') + '>' + esc(e.name) + ' (' + esc(e.employeeId || e.id) + ')</option>';
    }).join('');
    var cutoffOpts = co.cutoffOptions.map(function (c) {
      var val = c.startKey + '::' + c.endKey;
      return '<option value="' + esc(val) + '"' + (val === payrollState.psCutoffKey ? ' selected' : '') + '>' + esc(c.label) + '</option>';
    }).join('');

    var isMgrPs = Solari.Store.isManagerOrUp();
    var savedPayslips = (state.payslips || []).slice(0, 25);
    var historyRows = savedPayslips.map(function (ps) {
      var t = computePayslipTotals(ps);
      var isFinal = Boolean(ps.finalApproved || ps.paymentStatus === 'Final Approved' || ps.paymentStatus === 'Processed & Paid');
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(ps.paystubId) + '</strong></td>' +
        '<td><strong>' + esc(ps.employeeName) + '</strong><div style="font-size:11px; color:var(--text-muted);">' + esc(ps.clientAccount) + ' · ' + esc(ps.role) + '</div></td>' +
        '<td class="tabular">' + esc(ps.payPeriod) + '<div style="font-size:11px; color:var(--text-muted);">Pay Date: ' + esc(ps.payDate) + '</div></td>' +
        '<td class="tabular">' + fmtNum(t.totalPayableHours) + 'h</td>' +
        '<td class="tabular"><strong>' + fmtPhp(t.netPay) + '</strong></td>' +
        '<td><span class="status-pill ' + (isFinal ? 'status-in' : 'status-break') + '">' + esc(ps.paymentStatus) + '</span>' +
          (ps.emailSent ? '<div style="font-size:10px; color:var(--emerald); margin-top:2px;">✉ Emailed</div>' : '') +
        '</td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="ps-load-saved" data-ps-id="' + esc(ps.paystubId) + '">Edit</button> ' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="ps-print-saved" data-ps-id="' + esc(ps.paystubId) + '">🖨 PDF</button> ' +
          (isMgrPs ? '<button type="button" class="btn btn-emerald btn-xs" data-action="ps-final-approve-saved" data-ps-id="' + esc(ps.paystubId) + '">' + (ps.emailSent ? '↻ Re-Email' : '✅ Final Approval') + '</button> ' : '') +
          (function () {
            if (!(Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())) return '';
            var wpPs = payrollState.wisePaidMap && payrollState.wisePaidMap[ps.paystubId];
            if (wpPs && !['failed', 'bounced_back', 'cancelled'].includes(String(wpPs.status || '').toLowerCase())) {
              return '<span class="status-pill status-in" style="font-size:10px; padding:2px 6px; margin-right:3px;">✓ Wise Paid</span>';
            }
            return '<button type="button" class="btn btn-emerald btn-xs" data-action="pr-wise-pay-saved" data-ps-id="' + esc(ps.paystubId) + '">💸 Wise Pay</button> ';
          })() +
          '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ps-delete-saved" data-ps-id="' + esc(ps.paystubId) + '">Del</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="grid-2" style="align-items:start; gap:14px; margin-bottom:14px;">' +
        // Left: Payslip Builder Form
        '<div class="card">' +
          '<div class="card-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
            '<h2 class="card-title" style="margin:0;">Payslip Builder (Auto-Fill from Cut-Off)</h2>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ps-reload-auto">↻ Recalculate from Timecards</button>' +
          '</div>' +
          '<div class="grid-3" style="margin-bottom:10px;">' +
            '<div class="form-group"><label class="form-label" for="ps-emp-select">Employee</label><select id="ps-emp-select" class="select">' + empOpts + '</select></div>' +
            '<div class="form-group"><label class="form-label" for="ps-cutoff-select">Pay Cut-Off</label><select id="ps-cutoff-select" class="select">' + cutoffOpts + '</select></div>' +
            '<div class="form-group"><label class="form-label" for="ps-basis-select">Hours Basis</label><select id="ps-basis-select" class="select">' +
              '<option value="approved"' + (payrollState.psHoursBasis === 'approved' ? ' selected' : '') + '>Approved Hours Only</option>' +
              '<option value="all"' + (payrollState.psHoursBasis === 'all' ? ' selected' : '') + '>All Logged Hours</option>' +
              '<option value="fixed80"' + (payrollState.psHoursBasis === 'fixed80' ? ' selected' : '') + '>Fixed Semi-Monthly (80h)</option>' +
            '</select></div>' +
          '</div>' +
          (d ? (
            '<div class="grid-3" style="margin-bottom:8px;">' +
              '<div class="form-group"><label class="form-label">Employee ID</label><input class="input ps-field" data-ps-field="employeeCode" value="' + esc(d.employeeCode) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Department</label><input class="input ps-field" data-ps-field="department" value="' + esc(d.department) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Client Account</label><input class="input ps-field" data-ps-field="clientAccount" value="' + esc(d.clientAccount) + '" /></div>' +
            '</div>' +
            '<div class="grid-4" style="margin-bottom:10px;">' +
              '<div class="form-group"><label class="form-label">Pay Period</label><input class="input ps-field" data-ps-field="payPeriod" value="' + esc(d.payPeriod) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Pay Date</label><input type="date" class="input ps-field" data-ps-field="payDate" value="' + esc(d.payDate) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Monthly Salary (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="salary" value="' + esc(d.salary) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Pay Method</label><input class="input ps-field" data-ps-field="payMethod" value="' + esc(d.payMethod) + '" /></div>' +
            '</div>' +
            '<div style="font-size:11.5px; font-weight:700; color:var(--text-secondary); margin:6px 0 4px;">Earnings (Hours / Qty &amp; ₱ Amount)</div>' +
            '<div class="grid-2" style="gap:8px; margin-bottom:8px;">' +
              '<div class="form-group"><label class="form-label">Regular Hours</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="regularHours" value="' + esc(d.regularHours) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Regular Amount (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="regularAmount" value="' + esc(d.regularAmount) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Overtime (OT) Hours</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="otHours" value="' + esc(d.otHours) + '" /></div>' +
              '<div class="form-group"><label class="form-label">OT Amount (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="otAmount" value="' + esc(d.otAmount) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Sick Leave (SL) Hours</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="slHours" value="' + esc(d.slHours) + '" /></div>' +
              '<div class="form-group"><label class="form-label">SL Amount (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="slAmount" value="' + esc(d.slAmount) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Paid Time Off (PTO) Hours</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="ptoHours" value="' + esc(d.ptoHours) + '" /></div>' +
              '<div class="form-group"><label class="form-label">PTO Amount (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="ptoAmount" value="' + esc(d.ptoAmount) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Internet Stipend (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="internetStipend" value="' + esc(d.internetStipend) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Bonus (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="bonus" value="' + esc(d.bonus) + '" /></div>' +
            '</div>' +
            '<div style="font-size:11.5px; font-weight:700; color:var(--text-secondary); margin:6px 0 4px;">Deductions &amp; Adjustments (Absences, Late/Tardiness &amp; Misc)</div>' +
            '<div class="grid-2" style="gap:8px; margin-bottom:8px;">' +
              '<div class="form-group"><label class="form-label">Absences (Days)</label><input type="number" step="0.5" min="0" class="input tabular ps-field" data-ps-field="absentDays" value="' + esc(d.absentDays || 0) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Absences Deduction (₱)</label><input type="number" step="0.01" min="0" class="input tabular ps-field" data-ps-field="absenceDeduction" value="' + esc(d.absenceDeduction || 0) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Late / Tardiness (Minutes)</label><input type="number" step="1" min="0" class="input tabular ps-field" data-ps-field="lateMinutes" value="' + esc(d.lateMinutes || 0) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Late / Tardiness Deduction (₱)</label><input type="number" step="0.01" min="0" class="input tabular ps-field" data-ps-field="lateDeduction" value="' + esc(d.lateDeduction || 0) + '" /></div>' +
            '</div>' +
            '<div class="grid-3" style="gap:8px; margin-bottom:12px;">' +
              '<div class="form-group"><label class="form-label">Misc / Undertime (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="miscDeduction" value="' + esc(d.miscDeduction || 0) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Other Deductions (₱)</label><input type="number" step="0.01" class="input tabular ps-field" data-ps-field="otherDeduction" value="' + esc(d.otherDeduction || 0) + '" /></div>' +
              '<div class="form-group"><label class="form-label">Payment Status</label><select class="select ps-field" data-ps-field="paymentStatus">' +
                ['Pending Final Approval', 'Final Approved', 'Processed & Paid', 'Scheduled', 'Draft'].map(function (st) {
                  return '<option value="' + esc(st) + '"' + (d.paymentStatus === st ? ' selected' : '') + '>' + esc(st) + '</option>';
                }).join('') +
              '</select></div>' +
            '</div>' +
            '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="ps-print-pdf">🖨️ Download / Print PDF</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="ps-save-draft">💾 Save Draft</button>' +
              (isMgrPs ? '<button type="button" class="btn btn-emerald btn-sm" data-action="ps-final-approve">✅ Final Approval &amp; Email Employee</button>' : '') +
              ((Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp()) ? '<button type="button" class="btn btn-emerald btn-sm" data-action="pr-wise-pay-draft">💸 1-Click Wise Transfer</button>' : '') +
            '</div>'
          ) : '<div class="empty-state">No employees available.</div>') +
        '</div>' +

        // Right: Live Exact Solari Staffing Paystub Preview
        '<div class="card" style="background:var(--surface-subtle);">' +
          '<div class="card-header" style="display:flex; justify-content:space-between; align-items:center;">' +
            '<h2 class="card-title" style="margin:0;">Live Paystub Preview (Official Format)</h2>' +
            '<span class="status-pill status-billable" style="font-size:10.5px;">Exact PDF Match</span>' +
          '</div>' +
          '<div id="ps-live-preview-mount">' + renderPaystubSheetHtml(d) + '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Generated Payslips History (' + savedPayslips.length + ')</h2></div>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Paystub ID</th><th>Employee</th><th>Pay Period</th><th>Payable Hours</th><th>Net Take-Home Pay</th><th>Status</th><th>Actions</th></tr></thead>' +
          '<tbody>' + (historyRows || '<tr><td colspan="7" class="empty-state">No saved payslips yet. Save a payslip above or click "Batch Generate Payslips" in Payroll Run.</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>';
  }

  function render(state) {
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">HR Hub · Payroll</h1>' +
          '<p class="page-subtitle">Cut-off <strong>Payroll Run</strong> (all Clients including Solari, Approved vs. Non-Approved hours) &amp; official <strong>Solari Staffing Payslip Generator</strong> · TZ: <strong>' + esc(tz) + '</strong></p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          ((Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())
            ? '<button type="button" class="btn btn-emerald btn-sm" data-action="pr-open-wise-modal">💸 1-Click Wise Payroll (Sandbox)</button>'
            : '') +
          (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp()
            ? '<button type="button" class="btn btn-primary btn-sm" data-action="open-timeclock-monitor" title="Run Payroll & Timeclock Monitor Agent to inspect and auto-correct timeclock system errors">⏱ Timeclock Monitor</button>'
            : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="approval-timesheets">← Timecards</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="emp-directory">Employee Directory</button>' +
        '</div>' +
      '</div>' +
      '<div class="am-tabs" style="margin-bottom:14px;">' +
        '<button type="button" class="am-tab' + (payrollState.tab === 'run' ? ' active' : '') + '" data-action="pr-switch-tab" data-tab="run">📊 Payroll Run</button>' +
        '<button type="button" class="am-tab' + (payrollState.tab === 'payslip' ? ' active' : '') + '" data-action="pr-switch-tab" data-tab="payslip">🧾 Payslip Generator</button>' +
      '</div>' +
      (payrollState.tab === 'payslip' ? renderPayslipGeneratorTab(state) : renderPayrollRunTab(state));
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Payroll = {
    render: render,
    getState: function () { return payrollState; },
    setTab: function (tab) { payrollState.tab = tab === 'payslip' ? 'payslip' : 'run'; },
    setWiseState: function (patch) { payrollState = Object.assign({}, payrollState, patch || {}); },
    setCutoff: function (v) { payrollState.cutoffKey = v || ''; },
    setClient: function (v) { payrollState.clientFilter = v || 'All'; payrollState.workflowFilter = 'All'; payrollState.employeeFilter = 'All'; },
    setWorkflow: function (v) { payrollState.workflowFilter = v || 'All'; payrollState.employeeFilter = 'All'; },
    setEmployee: function (v) { payrollState.employeeFilter = v || 'All'; },
    setApprovalFilter: function (v) { payrollState.approvalFilter = v || 'All'; },
    toggleClient: function (k) { if (k) payrollState.collapsedClients[k] = !payrollState.collapsedClients[k]; },
    toggleWorkflow: function (k) { if (k) payrollState.collapsedWorkflows[k] = !payrollState.collapsedWorkflows[k]; },
    openPayslipFor: function (state, empId, cutoffKey) {
      payrollState.tab = 'payslip';
      if (empId) payrollState.psEmployeeId = empId;
      if (cutoffKey) payrollState.psCutoffKey = cutoffKey;
      payrollState.psDraft = buildPayslipDraftForEmployee(state, payrollState.psEmployeeId, payrollState.psCutoffKey, payrollState.psHoursBasis);
    },
    setPayslipSelector: function (state, empId, cutoffKey, basis) {
      if (empId !== undefined) payrollState.psEmployeeId = empId;
      if (cutoffKey !== undefined) payrollState.psCutoffKey = cutoffKey;
      if (basis !== undefined) payrollState.psHoursBasis = basis;
      payrollState.psDraft = buildPayslipDraftForEmployee(state, payrollState.psEmployeeId, payrollState.psCutoffKey, payrollState.psHoursBasis);
    },
    updatePayslipField: function (field, value) {
      if (!payrollState.psDraft || !field) return;
      var numFields = ['salary', 'regularHours', 'regularAmount', 'otHours', 'otAmount', 'slHours', 'slAmount', 'ptoHours', 'ptoAmount', 'internetStipend', 'bonus', 'absentDays', 'absenceDeduction', 'lateMinutes', 'lateDeduction', 'miscDeduction', 'otherDeduction'];
      if (numFields.indexOf(field) !== -1) {
        var nVal = Number(value);
        payrollState.psDraft[field] = Number.isFinite(nVal) ? nVal : 0;
        var hr = (Number(payrollState.psDraft.salary || 0)) / 160;
        if (field === 'regularHours' || field === 'salary') {
          payrollState.psDraft.regularAmount = Number((Number(payrollState.psDraft.regularHours || 0) * hr).toFixed(2));
        }
        if (field === 'otHours' || field === 'salary') {
          payrollState.psDraft.otAmount = Number((Number(payrollState.psDraft.otHours || 0) * hr * 1.25).toFixed(2));
        }
        if (field === 'slHours' || field === 'salary') {
          payrollState.psDraft.slAmount = Number((Number(payrollState.psDraft.slHours || 0) * hr).toFixed(2));
        }
        if (field === 'ptoHours' || field === 'salary') {
          payrollState.psDraft.ptoAmount = Number((Number(payrollState.psDraft.ptoHours || 0) * hr).toFixed(2));
        }
        if (field === 'absentDays') {
          payrollState.psDraft.absenceDeduction = Number((Number(payrollState.psDraft.absentDays || 0) * hr * 8).toFixed(2));
        }
        if (field === 'lateMinutes') {
          payrollState.psDraft.lateDeduction = Number((Number(payrollState.psDraft.lateMinutes || 0) * (hr / 60)).toFixed(2));
        }
      } else {
        payrollState.psDraft[field] = String(value == null ? '' : value);
      }
      payrollState.psDraft.paystubId = (payrollState.psDraft.employeeCode || 'SOL-EMP') + '-' + formatPayDateSlash(payrollState.psDraft.payDate);
      var mount = document.getElementById('ps-live-preview-mount');
      if (mount) mount.innerHTML = renderPaystubSheetHtml(payrollState.psDraft);
    },
    loadSavedPayslip: function (state, paystubId) {
      var found = (state.payslips || []).find(function (p) { return p && p.paystubId === paystubId; });
      if (!found) return false;
      payrollState.tab = 'payslip';
      payrollState.psEmployeeId = found.employeeId || payrollState.psEmployeeId;
      payrollState.psCutoffKey = found.cutoffKey || payrollState.psCutoffKey;
      payrollState.psDraft = JSON.parse(JSON.stringify(found));
      return true;
    },
    printCurrentPayslip: function () {
      if (payrollState.psDraft) openPaystubPrintWindow(payrollState.psDraft);
    },
    printSavedPayslip: function (state, paystubId) {
      var found = (state.payslips || []).find(function (p) { return p && p.paystubId === paystubId; });
      if (found) openPaystubPrintWindow(found);
    },
    computeCutoffPayrollData: computeCutoffPayrollData,
    buildPayslipDraftForEmployee: buildPayslipDraftForEmployee,
    computePayslipTotals: computePayslipTotals,
    exportPayrollRegisterCsv: exportPayrollRegisterCsv,
    exportPayrollRegisterXlsx: exportPayrollRegisterXlsx
  };
})(window);
