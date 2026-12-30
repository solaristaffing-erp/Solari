(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var approvalFilter = {
    billableStatus: 'All',
    billableClient: 'All',
    billableCutoff: '',
    billableEmployeeId: 'All',
    billableWorkflowId: 'All',
    collapsedClients: {},
    collapsedWorkflows: {},
    leaveStatus: 'All',
    disputeStatus: 'All'
  };

  function getEmployeeMonthlySalaryPhp(emp) {
    if (!emp) return 32000;
    var monthlyPhp = Number(emp.monthlyCompensation || emp.monthlySalary || 32000);
    if (monthlyPhp > 0 && monthlyPhp < 5000 && emp.usdToPhpRate) {
      monthlyPhp = monthlyPhp * Number(emp.usdToPhpRate);
    }
    var basePhp = Number.isFinite(monthlyPhp) && monthlyPhp > 0 ? monthlyPhp : 32000;
    var stipendPhp = Math.max(0, Number(emp.internetStipendAmount || 0));
    return basePhp + stipendPhp;
  }

  function getEmployeeHourlySalaryPhp(emp) {
    // Standard monthly hours (160h = 80h semi-monthly x 2) using total flat monthly compensation incl. internet stipend
    return getEmployeeMonthlySalaryPhp(emp) / 160;
  }

  function fmtPhp(val) {
    return '₱' + Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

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
    var isManager = Solari.Store.isManagerOrUp();

    var allProjects = (Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data.PROJECTS || [])).concat(
      Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : []
    );

    var billableShifts = (state.shifts || []).filter(function (sh) {
      return isBillableShift(sh, now);
    }).slice().sort(function (a, b) {
      return b.clockInMs - a.clockInMs;
    });

    // Collect available clients from billable shifts & configured projects
    var clientSet = {};
    billableShifts.forEach(function (sh) {
      var segs = sh.segments || [];
      if (segs.length) {
        segs.forEach(function (sg) {
          var p = sg && sg.projectId ? Solari.Store.getProjectById(sg.projectId) : null;
          if (p && p.client) clientSet[p.client] = true;
        });
      } else {
        var empFallback = getEmployee(state, sh.employeeId);
        clientSet[empFallback.assignedClient || 'Solari'] = true;
      }
    });
    allProjects.forEach(function (p) { if (p && p.client && !p.internal) clientSet[p.client] = true; });
    var clientList = Object.keys(clientSet).sort();

    // Filter workflows by selected Client
    var availableProjects = allProjects.filter(function (p) {
      if (!p || p.internal) return false;
      if (approvalFilter.billableClient && approvalFilter.billableClient !== 'All') {
        return p.client === approvalFilter.billableClient;
      }
      return true;
    });
    if (approvalFilter.billableWorkflowId && approvalFilter.billableWorkflowId !== 'All') {
      var wfStillValid = availableProjects.some(function (p) { return p.id === approvalFilter.billableWorkflowId; });
      if (!wfStillValid) approvalFilter.billableWorkflowId = 'All';
    }

    // Sync "All Users" dropdown with the selected Workflow (and Client)
    var syncedEmpIds = {};
    var hasWfScope = Boolean(approvalFilter.billableWorkflowId && approvalFilter.billableWorkflowId !== 'All');
    var hasClientScope = Boolean(approvalFilter.billableClient && approvalFilter.billableClient !== 'All');
    if (hasWfScope || hasClientScope) {
      (state.employees || []).forEach(function (e) {
        if (!e) return;
        var assignedWfs = Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : [];
        var allocWfs = (e.allocations || []).map(function (a) { return a && a.projectId; }).filter(Boolean);
        var wfPool = assignedWfs.concat(allocWfs);
        if (hasWfScope) {
          if (wfPool.indexOf(approvalFilter.billableWorkflowId) !== -1) syncedEmpIds[e.id] = true;
        } else if (hasClientScope) {
          if (String(e.assignedClient || '') === approvalFilter.billableClient) syncedEmpIds[e.id] = true;
        }
      });
      if (!Object.keys(syncedEmpIds).length) {
        billableShifts.forEach(function (sh) {
          if (!sh) return;
          var segs = sh.segments || [];
          var match = segs.some(function (sg) {
            if (!sg || !sg.projectId) return false;
            if (hasWfScope) return sg.projectId === approvalFilter.billableWorkflowId;
            var p = Solari.Store.getProjectById(sg.projectId);
            return p && p.client === approvalFilter.billableClient;
          });
          if (match) syncedEmpIds[sh.employeeId] = true;
        });
      }
      (state.schedules || []).forEach(function (sc) {
        if (!sc || !sc.employeeId) return;
        if (hasWfScope) {
          var pSel = Solari.Store.getProjectById(approvalFilter.billableWorkflowId);
          if (sc.projectId === approvalFilter.billableWorkflowId || (pSel && sc.workflow === pSel.name)) {
            syncedEmpIds[sc.employeeId] = true;
          }
        }
      });
    }

    var syncedEmployees = (state.employees || []).filter(function (e) {
      if (!hasWfScope && !hasClientScope) return true;
      return Boolean(syncedEmpIds[e.id]);
    }).slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    if (approvalFilter.billableEmployeeId && approvalFilter.billableEmployeeId !== 'All') {
      var empStillValid = syncedEmployees.some(function (e) { return e.id === approvalFilter.billableEmployeeId; });
      if (!empStillValid) approvalFilter.billableEmployeeId = 'All';
    }

    var cutoffOptions = Solari.Time.getPayrollCutoffOptions ? Solari.Time.getPayrollCutoffOptions(now, tz, 8) : [];
    if (!approvalFilter.billableCutoff) {
      var curCoDefault = Solari.Time.getCutoffPeriod ? Solari.Time.getCutoffPeriod(now, tz) : null;
      approvalFilter.billableCutoff = curCoDefault ? (curCoDefault.startKey + '::' + curCoDefault.endKey) : 'All';
    }

    var filtered = billableShifts.filter(function (sh) {
      if (approvalFilter.billableEmployeeId && approvalFilter.billableEmployeeId !== 'All' && sh.employeeId !== approvalFilter.billableEmployeeId) {
        return false;
      }
      if (hasClientScope) {
        var hasClientMatch = (sh.segments || []).some(function (sg) {
          var p = sg && sg.projectId ? Solari.Store.getProjectById(sg.projectId) : null;
          return p && p.client === approvalFilter.billableClient;
        });
        if (!hasClientMatch) return false;
      }
      if (hasWfScope) {
        var hasWfMatch = (sh.segments || []).some(function (sg) { return sg && sg.projectId === approvalFilter.billableWorkflowId; });
        if (!hasWfMatch) return false;
      }
      if (approvalFilter.billableCutoff && approvalFilter.billableCutoff !== 'All') {
        var coParts = String(approvalFilter.billableCutoff).split('::');
        var shEmpCo = getEmployee(state, sh.employeeId);
        var shNativeTz = (shEmpCo && shEmpCo.timezone) ? shEmpCo.timezone : tz;
        var dkCo = Solari.Time.getDateKeyInZone(sh.clockInMs, shNativeTz);
        if (coParts[0] && dkCo < coParts[0]) return false;
        if (coParts[1] && dkCo > coParts[1]) return false;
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
      return true;
    });

    var billCutoffOpts = '<option value="All"' + (approvalFilter.billableCutoff === 'All' ? ' selected' : '') + '>All Payroll Cut-offs</option>' +
      cutoffOptions.map(function (co) {
        var val = co.startKey + '::' + co.endKey;
        return '<option value="' + esc(val) + '"' + (approvalFilter.billableCutoff === val ? ' selected' : '') + '>' + esc(co.label) + '</option>';
      }).join('');
    var billClientOpts = '<option value="All"' + (approvalFilter.billableClient === 'All' ? ' selected' : '') + '>All Clients</option>' +
      clientList.map(function (c) {
        return '<option value="' + esc(c) + '"' + (approvalFilter.billableClient === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');
    var billWfOpts = '<option value="All"' + (approvalFilter.billableWorkflowId === 'All' ? ' selected' : '') + '>All Workflows</option>' +
      availableProjects.map(function (p) {
        return '<option value="' + esc(p.id) + '"' + (approvalFilter.billableWorkflowId === p.id ? ' selected' : '') + '>' + esc(p.client + ' · ' + p.name) + '</option>';
      }).join('');
    var billEmpOpts = '<option value="All"' + (approvalFilter.billableEmployeeId === 'All' ? ' selected' : '') + '>All Users (' + syncedEmployees.length + ')</option>' +
      syncedEmployees.map(function (e) {
        return '<option value="' + esc(e.id) + '"' + (approvalFilter.billableEmployeeId === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
      }).join('');

    // Hierarchical Aggregation: Client -> Workflow -> Agent
    var clientMap = {};
    var totalBillableMsAll = 0;
    var totalExcessMsAll = 0;
    var totalPayoutPhpAll = 0;
    var pendingCount = 0;
    var signedCount = 0;
    var uniqueAgentKeys = {};

    filtered.forEach(function (sh) {
      var emp = getEmployee(state, sh.employeeId);
      var m = Solari.Time.getShiftMetrics(sh, now);
      var hourlySalaryPhp = getEmployeeHourlySalaryPhp(emp);

      // Resolve primary billable project for Client & Workflow categorization
      var segMatch = (sh.segments || []).find(function (sg) {
        if (!sg || !sg.projectId) return false;
        if (hasWfScope) return sg.projectId === approvalFilter.billableWorkflowId;
        return sg.billable && String(sg.projectId).indexOf('solari-mgmt-') !== 0;
      }) || (sh.segments && sh.segments[0]) || null;
      var proj = segMatch && segMatch.projectId ? Solari.Store.getProjectById(segMatch.projectId) : null;
      var clientName = (proj && proj.client) || emp.assignedClient || 'Solari';
      var wfId = (proj && proj.id) || 'unassigned-wf';
      var wfName = (proj && proj.name) || 'General Workflow';

      var stSh = sh.approvalStatus || 'Pending';
      if (!sh.managerSignOff || stSh === 'Pending') pendingCount++;
      if (sh.managerSignOff && sh.managerSignOff.by) signedCount++;
      uniqueAgentKeys[emp.id] = true;

      if (!clientMap[clientName]) {
        clientMap[clientName] = {
          name: clientName,
          workflows: {},
          billableMs: 0,
          excessMs: 0,
          payoutPhp: 0,
          shiftCount: 0,
          approvedCount: 0,
          pendingCount: 0,
          rejectedCount: 0,
          signedCount: 0
        };
      }
      var cNode = clientMap[clientName];
      cNode.shiftCount++;
      if (stSh === 'Approved') cNode.approvedCount++;
      else if (stSh === 'Rejected') cNode.rejectedCount++;
      else cNode.pendingCount++;
      if (sh.managerSignOff && sh.managerSignOff.by) cNode.signedCount++;

      if (!cNode.workflows[wfId]) {
        cNode.workflows[wfId] = {
          id: wfId,
          name: wfName,
          clientName: clientName,
          agents: {},
          billableMs: 0,
          excessMs: 0,
          payoutPhp: 0,
          shiftCount: 0,
          approvedCount: 0,
          pendingCount: 0,
          rejectedCount: 0,
          signedCount: 0
        };
      }
      var wNode = cNode.workflows[wfId];
      wNode.shiftCount++;
      if (stSh === 'Approved') wNode.approvedCount++;
      else if (stSh === 'Rejected') wNode.rejectedCount++;
      else wNode.pendingCount++;
      if (sh.managerSignOff && sh.managerSignOff.by) wNode.signedCount++;

      if (!wNode.agents[emp.id]) {
        wNode.agents[emp.id] = {
          emp: emp,
          hourlySalaryPhp: hourlySalaryPhp,
          monthlySalaryPhp: getEmployeeMonthlySalaryPhp(emp),
          shifts: [],
          billableMs: 0,
          excessMs: 0,
          pendingExcessCount: 0,
          payoutPhp: 0,
          payoutMeta: null,
          approvedCount: 0,
          pendingCount: 0,
          rejectedCount: 0,
          signedCount: 0,
          latestMs: 0
        };
      }
      var aNode = wNode.agents[emp.id];
      aNode.shifts.push(sh);
      aNode.excessMs += (m.excessBillableMs || 0);
      if (m.excessBillableMs > 0 && m.excessApprovalStatus === 'Pending') aNode.pendingExcessCount++;
      if (stSh === 'Approved') aNode.approvedCount++;
      else if (stSh === 'Rejected') aNode.rejectedCount++;
      else aNode.pendingCount++;
      if (sh.managerSignOff && sh.managerSignOff.by) aNode.signedCount++;
      if ((sh.clockInMs || 0) > aNode.latestMs) aNode.latestMs = sh.clockInMs || 0;
    });

    // Compute flat semi-monthly cut-off payouts ONCE per unique agent across all workflows,
    // then proportionally allocate across workflows so multi-workflow agents NEVER double-count!
    var activeCoParts = (approvalFilter.billableCutoff && approvalFilter.billableCutoff !== 'All')
      ? String(approvalFilter.billableCutoff).split('::')
      : [];
    var selCoStart = activeCoParts[0] || '';
    var selCoEnd = activeCoParts[1] || '';

    var agNodesByEmpId = {};
    Object.keys(clientMap).forEach(function (cName) {
      var cNode = clientMap[cName];
      Object.keys(cNode.workflows).forEach(function (wfId) {
        var wNode = cNode.workflows[wfId];
        Object.keys(wNode.agents).forEach(function (empId) {
          if (!agNodesByEmpId[empId]) agNodesByEmpId[empId] = [];
          agNodesByEmpId[empId].push(wNode.agents[empId]);
        });
      });
    });

    Object.keys(agNodesByEmpId).forEach(function (empId) {
      var nodes = agNodesByEmpId[empId];
      if (!nodes.length) return;
      var empObj = nodes[0].emp;
      var allEmpFilteredShifts = [];
      nodes.forEach(function (n) {
        var nBill = 0;
        n.shifts.forEach(function (sh) {
          allEmpFilteredShifts.push(sh);
          var m2 = Solari.Time.getShiftMetrics(sh, now);
          nBill += (m2.billableMs || 0);
        });
        n.billableMs = nBill;
      });

      var payoutSum = 0;
      var cappedBillMsAll = 0;
      var aggMeta = {
        cutoffFlatCapPhp: getEmployeeMonthlySalaryPhp(empObj) / 2,
        presentDays: 0,
        expectedDays: 0,
        absentDays: 0,
        totalLateMinutes: 0,
        lateDeductionPhp: 0,
        absenceDeductionPhp: 0,
        undertimeDeductionPhp: 0,
        approvedExcessPayoutPhp: 0,
        cutoffsCount: 0
      };
      if (Solari.Time.computeEmployeeCutoffPayout) {
        if (selCoStart && selCoEnd) {
          var pm = Solari.Time.computeEmployeeCutoffPayout(empObj, allEmpFilteredShifts, state.schedules || [], state.ptoRequests || [], selCoStart, selCoEnd, tz, now, { approvedOnly: true, allShiftsForOt: state.shifts || [], candidates: state.candidates || [] });
          payoutSum = pm.totalPayoutPhp;
          cappedBillMsAll = pm.cappedRegularMs + Math.round((pm.approvedExcessHours || 0) * 3600000);
          aggMeta = Object.assign({}, pm, { cutoffsCount: 1 });
        } else {
          var byCo = {};
          allEmpFilteredShifts.forEach(function (sh) {
            var coObj = Solari.Time.getCutoffPeriod(sh.clockInMs, tz);
            var ck = coObj.startKey + '::' + coObj.endKey;
            if (!byCo[ck]) byCo[ck] = { startKey: coObj.startKey, endKey: coObj.endKey, shifts: [] };
            byCo[ck].shifts.push(sh);
          });
          Object.keys(byCo).forEach(function (ck) {
            var b = byCo[ck];
            var pm = Solari.Time.computeEmployeeCutoffPayout(empObj, b.shifts, state.schedules || [], state.ptoRequests || [], b.startKey, b.endKey, tz, now, { approvedOnly: true, allShiftsForOt: state.shifts || [], candidates: state.candidates || [] });
            payoutSum += pm.totalPayoutPhp;
            cappedBillMsAll += pm.cappedRegularMs + Math.round((pm.approvedExcessHours || 0) * 3600000);
            aggMeta.presentDays += pm.presentDays;
            aggMeta.expectedDays += pm.expectedDays;
            aggMeta.absentDays += pm.absentDays;
            aggMeta.totalLateMinutes += pm.totalLateMinutes;
            aggMeta.lateDeductionPhp += pm.lateDeductionPhp;
            aggMeta.absenceDeductionPhp += pm.absenceDeductionPhp;
            aggMeta.undertimeDeductionPhp += pm.undertimeDeductionPhp;
            aggMeta.approvedExcessPayoutPhp += pm.approvedExcessPayoutPhp;
            aggMeta.cutoffsCount++;
          });
        }
      } else {
        cappedBillMsAll = nodes.reduce(function (s, n) { return s + (n.billableMs || 0); }, 0);
        payoutSum = Math.min(aggMeta.cutoffFlatCapPhp, (cappedBillMsAll / 3600000) * nodes[0].hourlySalaryPhp);
      }

      if (nodes.length === 1) {
        nodes[0].billableMs = cappedBillMsAll;
        nodes[0].payoutPhp = Math.round(payoutSum * 100) / 100;
        nodes[0].payoutMeta = aggMeta;
      } else {
        var totalW = nodes.reduce(function (s, n) { return s + (n.billableMs || 0); }, 0);
        var allocPay = 0;
        var primaryIdx = 0;
        var maxW = -1;
        nodes.forEach(function (n, idx) {
          if ((n.billableMs || 0) > maxW) { maxW = n.billableMs || 0; primaryIdx = idx; }
        });
        nodes.forEach(function (n, idx) {
          var share = totalW > 0 ? ((n.billableMs || 0) / totalW) : (idx === primaryIdx ? 1 : 0);
          n.billableMs = Math.round(cappedBillMsAll * share);
          n.payoutPhp = Math.round(payoutSum * share * 100) / 100;
          n.payoutMeta = aggMeta;
          allocPay = Math.round((allocPay + n.payoutPhp) * 100) / 100;
        });
        var diffC = Math.round((payoutSum - allocPay) * 100) / 100;
        if (Math.abs(diffC) >= 0.01) {
          nodes[primaryIdx].payoutPhp = Math.max(0, Math.round((nodes[primaryIdx].payoutPhp + diffC) * 100) / 100);
        }
      }
    });

    Object.keys(clientMap).forEach(function (cName) {
      var cNode = clientMap[cName];
      cNode.billableMs = 0;
      cNode.excessMs = 0;
      cNode.payoutPhp = 0;
      Object.keys(cNode.workflows).forEach(function (wfId) {
        var wNode = cNode.workflows[wfId];
        wNode.billableMs = 0;
        wNode.excessMs = 0;
        wNode.payoutPhp = 0;
        Object.keys(wNode.agents).forEach(function (empId) {
          var ag = wNode.agents[empId];
          wNode.billableMs += ag.billableMs;
          wNode.excessMs += ag.excessMs;
          wNode.payoutPhp = Math.round((wNode.payoutPhp + ag.payoutPhp) * 100) / 100;
        });
        cNode.billableMs += wNode.billableMs;
        cNode.excessMs += wNode.excessMs;
        cNode.payoutPhp = Math.round((cNode.payoutPhp + wNode.payoutPhp) * 100) / 100;
      });
      totalBillableMsAll += cNode.billableMs;
      totalExcessMsAll += cNode.excessMs;
      totalPayoutPhpAll = Math.round((totalPayoutPhpAll + cNode.payoutPhp) * 100) / 100;
    });

    var sortedClientNames = Object.keys(clientMap).sort();
    var uniqueAgentCount = Object.keys(uniqueAgentKeys).length;

    var treeHtml = sortedClientNames.map(function (cName) {
      var cNode = clientMap[cName];
      var cCollapsed = Boolean(approvalFilter.collapsedClients[cName]);
      var wfKeys = Object.keys(cNode.workflows).sort(function (a, b) {
        return String(cNode.workflows[a].name || '').localeCompare(String(cNode.workflows[b].name || ''));
      });

      var wfBlocksHtml = cCollapsed ? '' : wfKeys.map(function (wfKey) {
        var wNode = cNode.workflows[wfKey];
        var wfStateKey = cName + '::' + wfKey;
        var wCollapsed = Boolean(approvalFilter.collapsedWorkflows[wfStateKey]);
        var agentList = Object.keys(wNode.agents).map(function (aid) { return wNode.agents[aid]; }).sort(function (a, b) {
          return (b.latestMs - a.latestMs) || String(a.emp.name || '').localeCompare(String(b.emp.name || ''));
        });

        var agentRowsHtml = wCollapsed ? '' : agentList.map(function (ag) {
          var emp = ag.emp;
          var totalCount = ag.shifts.length;
          var billDec = (ag.billableMs / 3600000).toFixed(2);
          var excessDec = (ag.excessMs / 3600000).toFixed(2);
          var excessCellHtml = ag.excessMs > 0
            ? ('<span class="status-pill ' + (ag.pendingExcessCount > 0 ? 'status-break' : 'status-in') + '" style="padding:2px 7px; font-size:11px;">+' +
                esc(Solari.Time.formatDuration(ag.excessMs, false)) + ' (' + excessDec + 'h)' +
                (ag.pendingExcessCount > 0 ? (' · ' + ag.pendingExcessCount + ' pend') : '') + '</span>')
            : '<span style="color:var(--text-muted); font-size:12px;">0m</span>';

          var appSummaryPill = '';
          if (ag.approvedCount === totalCount && totalCount > 0) {
            appSummaryPill = '<span class="status-pill status-in">All Approved (' + totalCount + '/' + totalCount + ')</span>';
          } else if (ag.rejectedCount === totalCount && totalCount > 0) {
            appSummaryPill = '<span class="status-pill status-late">Rejected (' + totalCount + ')</span>';
          } else {
            appSummaryPill = '<span class="status-pill status-break">' + ag.pendingCount + ' Pending · ' + ag.approvedCount + ' Approved' +
              (ag.rejectedCount ? (' · ' + ag.rejectedCount + ' Rej') : '') + '</span>';
          }

          var signSummaryPill = ag.signedCount === totalCount && totalCount > 0
            ? '<span class="status-pill status-in">✓ ' + ag.signedCount + '/' + totalCount + ' Signed Off</span>'
            : '<span class="status-pill status-out">' + (totalCount - ag.signedCount) + ' Awaiting Sign-Off (' + ag.signedCount + '/' + totalCount + ')</span>';

          var pm = ag.payoutMeta || {};
          // Compute visible Late summary across ALL shifts in this row (Approved + Pending) using employee's native timezone
          var shiftLateDays = [];
          var shiftLateTotalMin = 0;
          if (Solari.Time.computeShiftLateInfo) {
            var seenLateDk = {};
            ag.shifts.slice().sort(function (a, b) { return a.clockInMs - b.clockInMs; }).forEach(function (shL) {
              var li = Solari.Time.computeShiftLateInfo(shL, emp, state.schedules || [], tz);
              if (li && li.isLate) {
                var dkL = Solari.Time.getDateKeyInZone(shL.clockInMs, li.tz || tz);
                if (!seenLateDk[dkL]) {
                  seenLateDk[dkL] = true;
                  shiftLateTotalMin += li.lateMinutes;
                  shiftLateDays.push({ dateKey: dkL, lateMinutes: li.lateMinutes, scheduledStart: li.scheduledStart });
                }
              }
            });
          }
          var displayLateMins = Math.max(Number(pm.allLoggedLateMinutes || 0), Number(pm.totalLateMinutes || 0), shiftLateTotalMin);
          var displayLateDays = shiftLateDays.length ? shiftLateDays : (Array.isArray(pm.lateDays) ? pm.lateDays : []);
          var lateTip = displayLateDays.length
            ? ('Late clock-ins (sched ' + (displayLateDays[0].scheduledStart || emp.scheduledStart || '') + '): ' +
                displayLateDays.map(function (d) { return d.dateKey + ' (+' + d.lateMinutes + 'm)'; }).join(', '))
            : (displayLateMins + 'm total late');
          var lateBadgeHtml = displayLateMins > 0
            ? (' <span class="status-pill status-late" style="font-size:10px; padding:1px 6px; margin-left:4px;" title="' + esc(lateTip) + '">⏰ ' + displayLateMins + 'm Late' + (displayLateDays.length ? (' (' + displayLateDays.length + 'd)') : '') + '</span>')
            : '';

          var dedNotes = [];
          if (pm.lateDeductionPhp > 0) dedNotes.push('-' + fmtPhp(pm.lateDeductionPhp) + ' late (' + pm.totalLateMinutes + 'm)');
          else if (displayLateMins > 0) dedNotes.push(displayLateMins + 'm late logged');
          if (pm.absenceDeductionPhp > 0) dedNotes.push('-' + fmtPhp(pm.absenceDeductionPhp) + ' absent (' + pm.absentDays + 'd)');
          if (pm.undertimeDeductionPhp > 0) dedNotes.push('-' + fmtPhp(pm.undertimeDeductionPhp) + ' undertime');
          var payoutSubHtml = dedNotes.length
            ? ('<div style="font-size:10.5px; color:#b45309;">' + esc(dedNotes.join(' · ')) + '</div>')
            : ('<div style="font-size:10.5px; color:var(--text-muted);">Flat ' + fmtPhp(pm.cutoffFlatCapPhp || (ag.monthlySalaryPhp / 2)) + '/cut-off' +
                (pm.expectedDays ? (' · ' + pm.presentDays + '/' + pm.expectedDays + 'd') : '') + '</div>');

          return '<tr>' +
            '<td style="padding-left:34px;">' +
              '<strong>' + esc(emp.name) + '</strong>' + lateBadgeHtml +
              '<div style="font-size:11px; color:var(--text-muted);">' + esc(emp.employeeId || emp.id) + ' · ' + totalCount + ' shift' + (totalCount === 1 ? '' : 's') +
                (emp.scheduledStart ? (' · Sched ' + esc(emp.scheduledStart)) : '') + '</div>' +
            '</td>' +
            '<td class="tabular"><strong>' + esc(Solari.Time.formatDuration(ag.billableMs, false)) + '</strong> <span style="font-size:11px; color:var(--text-muted);">(' + billDec + 'h)</span></td>' +
            '<td class="tabular">' + excessCellHtml + '</td>' +
            (isManager
              ? ('<td class="tabular"><strong>' + fmtPhp(ag.payoutPhp) + '</strong>' + payoutSubHtml + '</td>')
              : '') +
            '<td>' + appSummaryPill + '</td>' +
            '<td>' + signSummaryPill + '</td>' +
            '<td style="white-space:nowrap;">' +
              '<button type="button" class="btn btn-primary btn-xs" data-action="wfm-sched-drill" data-emp-id="' + esc(emp.id) + '" data-cutoff-key="' + esc(approvalFilter.billableCutoff || 'All') + '" title="Open Interactive Schedule &amp; Shift Details Drill-Down">📅 Schedule Drill-Down</button>' +
            '</td>' +
          '</tr>';
        }).join('');

        return '<div class="tc-wf-block" data-tc-wf-block="' + esc(wfStateKey) + '">' +
          '<div class="tc-wf-head" data-action="tc-toggle-wf" data-tc-key="' + esc(wfStateKey) + '">' +
            '<div style="display:flex; align-items:center; gap:8px;">' +
              '<span class="tc-chev">' + (wCollapsed ? '▸' : '▾') + '</span>' +
              '<strong>' + esc(wNode.name) + '</strong>' +
              '<span class="status-pill status-out" style="font-size:10.5px; padding:1px 7px;">' + agentList.length + ' agent' + (agentList.length === 1 ? '' : 's') + ' · ' + wNode.shiftCount + ' shift' + (wNode.shiftCount === 1 ? '' : 's') + '</span>' +
            '</div>' +
            '<div class="tc-head-metrics tabular">' +
              '<span>Billable: <strong>' + esc(Solari.Time.formatDuration(wNode.billableMs, false)) + '</strong></span>' +
              '<span>Excess: <strong>' + esc(Solari.Time.formatDuration(wNode.excessMs, false)) + '</strong></span>' +
              (isManager ? ('<span>Payout: <strong style="color:var(--emerald);">' + fmtPhp(wNode.payoutPhp) + '</strong></span>') : '') +
            '</div>' +
          '</div>' +
          (wCollapsed
            ? ''
            : ('<div class="table-wrap">' +
                '<table>' +
                  '<thead><tr>' +
                    '<th style="padding-left:34px;">Agent</th>' +
                    '<th>Total Billable Hours</th>' +
                    '<th>Total Excess Hours</th>' +
                    (isManager ? '<th>Total Payout</th>' : '') +
                    '<th>Approval Summary</th>' +
                    '<th>Approval Manager Status</th>' +
                    '<th>Actions</th>' +
                  '</tr></thead>' +
                  '<tbody>' + agentRowsHtml + '</tbody>' +
                '</table>' +
              '</div>')) +
        '</div>';
      }).join('');

      return '<div class="tc-client-card" data-tc-client-card="' + esc(cName) + '">' +
        '<div class="tc-client-head" data-action="tc-toggle-client" data-tc-key="' + esc(cName) + '">' +
          '<div style="display:flex; align-items:center; gap:8px;">' +
            '<span class="tc-chev">' + (cCollapsed ? '▸' : '▾') + '</span>' +
            '<span style="font-size:14px; font-weight:800;">🏢 ' + esc(cName) + '</span>' +
            '<span class="status-pill status-billable" style="font-size:10.5px; padding:1px 8px;">' + wfKeys.length + ' workflow' + (wfKeys.length === 1 ? '' : 's') + ' · ' + cNode.shiftCount + ' shift' + (cNode.shiftCount === 1 ? '' : 's') + '</span>' +
          '</div>' +
          '<div class="tc-head-metrics tabular">' +
            '<span>Total Billable: <strong>' + esc(Solari.Time.formatDuration(cNode.billableMs, false)) + '</strong></span>' +
            '<span>Total Excess: <strong>' + esc(Solari.Time.formatDuration(cNode.excessMs, false)) + '</strong></span>' +
            (isManager ? ('<span>Total Payout: <strong style="color:var(--emerald);">' + fmtPhp(cNode.payoutPhp) + '</strong></span>') : '') +
            '<span class="status-pill ' + (cNode.pendingCount > 0 ? 'status-break' : 'status-in') + '" style="font-size:10.5px;">' + cNode.approvedCount + '/' + cNode.shiftCount + ' Approved</span>' +
          '</div>' +
        '</div>' +
        wfBlocksHtml +
      '</div>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Approval Center · Timecards</h1>' +
          '<p class="page-subtitle">Categorized by <strong>Client → Workflow → Agent</strong> in <strong>' + esc(tz) + '</strong> · Open <strong>Schedule Drill-Down</strong> under Actions for shift details, approvals, &amp; timeclock logs</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="wfm-timesheets">← All Timesheets</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="emp-payroll">HR Payroll →</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="approval-disputes">Dispute &amp; Correction →</button>' +
        '</div>' +
      '</div>' +

      '<div class="' + (isManager ? 'grid-4' : 'grid-3') + '">' +
        '<div class="card kpi-card"><div class="kpi-label">Pending Manager Sign-Off</div><div class="kpi-value tabular">' + pendingCount + '</div><div class="kpi-meta">' + signedCount + ' signed off · ' + filtered.length + ' total shifts</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Total Billable Hours</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(totalBillableMsAll, false)) + '</div><div class="kpi-meta">' + uniqueAgentCount + ' agent(s) · ' + sortedClientNames.length + ' client(s)</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Total Excess Hours</div><div class="kpi-value tabular">' + esc(Solari.Time.formatDuration(totalExcessMsAll, false)) + '</div><div class="kpi-meta">Hours exceeding 8h daily threshold</div></div>' +
        (isManager ? '<div class="card kpi-card"><div class="kpi-label">Total Payout</div><div class="kpi-value tabular" style="color:var(--emerald);">' + fmtPhp(totalPayoutPhpAll) + '</div><div class="kpi-meta">Flat cut-off salary + stipend, less late/absences · unapproved excess excluded</div></div>' : '') +
      '</div>' +

      '<div class="card">' +
        '<div class="am-toolbar" style="margin-bottom:12px;">' +
          '<div class="am-toolbar-left" style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<h2 class="card-title" style="margin:0;">Timecards Breakdown (' + uniqueAgentCount + ' agents · ' + filtered.length + ' shifts)</h2>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="tc-expand-all">Expand All</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="tc-collapse-all">Collapse All</button>' +
          '</div>' +
          '<div class="am-toolbar-right">' +
            '<select id="app-billable-cutoff" class="select" style="width:auto;">' + billCutoffOpts + '</select>' +
            '<select id="app-billable-client" class="select" style="width:auto;">' + billClientOpts + '</select>' +
            '<select id="app-billable-workflow" class="select" style="width:auto;">' + billWfOpts + '</select>' +
            '<select id="app-billable-emp" class="select" style="width:auto;">' + billEmpOpts + '</select>' +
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
        (treeHtml || '<div class="empty-state" style="padding:28px;">No billable timecards match the selected filters.</div>') +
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

      ((canApprovePto || Solari.Store.isManagerOrUp()) ? (function () {
        var lp = Solari.Store.getLeavePolicyConfig
          ? Solari.Store.getLeavePolicyConfig()
          : { allowSickBackfileInCutoff: true, ptoAdvanceNoticeDays: 14 };
        var co = (Solari.Time && typeof Solari.Time.getCutoffPeriod === 'function')
          ? Solari.Time.getCutoffPeriod(Solari.Time.now(), tz)
          : { startKey: '', endKey: '', label: 'Current Cut-Off' };
        return '<form id="form-leave-policy" class="card" style="padding:14px 16px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:10px;">' +
            '<div>' +
              '<h2 class="card-title" style="margin:0;">⚙ Leave Filing Policy</h2>' +
              '<div style="font-size:12px; color:var(--text-secondary); margin-top:2px;">Current payroll cut-off: <strong>' + esc(co.label) + '</strong> (' + esc(co.startKey) + ' → ' + esc(co.endKey) + ')</div>' +
            '</div>' +
            '<span class="status-pill ' + (lp.allowSickBackfileInCutoff ? 'status-in' : 'status-out') + '">' +
              (lp.allowSickBackfileInCutoff ? 'SL Back-File: Current Cut-Off' : 'SL Back-File: Disabled') +
            '</span>' +
          '</div>' +
          '<div style="display:flex; gap:18px; align-items:center; flex-wrap:wrap;">' +
            '<label style="display:flex; align-items:center; gap:8px; font-size:13px; cursor:pointer; flex:1; min-width:260px;">' +
              '<input id="lp-sick-backfile" type="checkbox"' + (lp.allowSickBackfileInCutoff ? ' checked' : '') + ' />' +
              '<span>Allow <strong>Sick Leave</strong> back-filing within current cut-off period only (blocks dates before <strong>' + esc(co.startKey) + '</strong>)</span>' +
            '</label>' +
            '<label style="display:flex; align-items:center; gap:8px; font-size:12.5px;">' +
              '<span>PTO Notice (days)</span>' +
              '<input id="lp-pto-notice" class="input tabular" type="number" min="0" max="90" step="1" style="width:74px;" value="' + esc(lp.ptoAdvanceNoticeDays) + '" />' +
            '</label>' +
            '<button type="submit" class="btn btn-primary btn-sm">Save Policy</button>' +
          '</div>' +
        '</form>';
      })() : '') +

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
    setBillableClient: function (v) { approvalFilter.billableClient = v || 'All'; approvalFilter.billableWorkflowId = 'All'; approvalFilter.billableEmployeeId = 'All'; },
    setBillableCutoff: function (v) { approvalFilter.billableCutoff = v || 'All'; },
    setBillableCadence: function (v) { approvalFilter.billableCutoff = v || 'All'; },
    setBillableEmployee: function (v) { approvalFilter.billableEmployeeId = v || 'All'; },
    setBillableWorkflow: function (v) { approvalFilter.billableWorkflowId = v || 'All'; approvalFilter.billableEmployeeId = 'All'; },
    toggleClientNode: function (cKey) {
      if (!cKey) return;
      approvalFilter.collapsedClients[cKey] = !approvalFilter.collapsedClients[cKey];
    },
    toggleWorkflowNode: function (wKey) {
      if (!wKey) return;
      approvalFilter.collapsedWorkflows[wKey] = !approvalFilter.collapsedWorkflows[wKey];
    },
    expandAllTimecards: function () {
      approvalFilter.collapsedClients = {};
      approvalFilter.collapsedWorkflows = {};
    },
    collapseAllTimecards: function (state) {
      var now = Solari.Time.now();
      (state && state.shifts || []).forEach(function (sh) {
        if (!isBillableShift(sh, now)) return;
        var sg = (sh.segments || [])[0];
        var p = sg && sg.projectId ? Solari.Store.getProjectById(sg.projectId) : null;
        var cName = (p && p.client) || 'Solari';
        approvalFilter.collapsedClients[cName] = true;
      });
    },
    getEmployeeMonthlySalaryPhp: getEmployeeMonthlySalaryPhp,
    getEmployeeHourlySalaryPhp: getEmployeeHourlySalaryPhp,
    setLeaveFilter: function (v) { approvalFilter.leaveStatus = v || 'All'; },
    setDisputeFilter: function (v) { approvalFilter.disputeStatus = v || 'All'; }
  };
})(window);
