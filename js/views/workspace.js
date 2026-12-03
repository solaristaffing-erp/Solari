(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var WORKSPACE_IDS = [
    'ipermit-final-inspection',
    'ipermit-invoice',
    'ipermit-auditing',
    'ipermit-mailing',
    'ipermit-permit-application'
  ];

  var wsUi = {
    selectedWfId: global.SOLARI_ENV === 'qa' ? 'ipermit-final-inspection' : 'ipermit-permit-application',
    fiSubMode: 'simulation'
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderAgentWorkspace(state) {
    var emp = Solari.Store.getActiveEmployee();
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var openShift = Solari.Store.getOpenShift(emp.id);
    var activeSeg = openShift && openShift.segments && openShift.segments.length
      ? openShift.segments[openShift.segments.length - 1]
      : null;

    if (!wsUi.selectedWfId || WORKSPACE_IDS.indexOf(wsUi.selectedWfId) === -1) {
      wsUi.selectedWfId = (activeSeg && WORKSPACE_IDS.indexOf(activeSeg.projectId) !== -1)
        ? activeSeg.projectId
        : 'ipermit-permit-application';
    }

    var playbooks = Solari.Data.WORKSPACE_PLAYBOOKS || {};
    var currentPb = playbooks[wsUi.selectedWfId] || playbooks['ipermit-permit-application'];
    var currentProj = Solari.Store.getProjectById(wsUi.selectedWfId);
    var logs = (state.workspaceLogs || []).filter(function (l) {
      return l.workflowId === wsUi.selectedWfId && (Solari.Store.isSupervisorOrUp() || l.employeeId === emp.id);
    });
    var todayMyCount = (state.workspaceLogs || []).filter(function (l) {
      return l.employeeId === emp.id && Solari.Time.getDateKeyInZone(l.createdAt || now, tz) === todayKey;
    }).length;
    var isClockedOnThis = Boolean(activeSeg && activeSeg.projectId === wsUi.selectedWfId);

    var tabsHtml = WORKSPACE_IDS.map(function (wfId) {
      var pb = playbooks[wfId];
      var count = (state.workspaceLogs || []).filter(function (l) {
        return l.workflowId === wfId && (Solari.Store.isSupervisorOrUp() || l.employeeId === emp.id);
      }).length;
      var activeCls = wsUi.selectedWfId === wfId ? ' active' : '';
      var liveDot = (activeSeg && activeSeg.projectId === wfId) ? ' 🟢' : '';
      return '<button type="button" class="am-tab' + activeCls + '" data-action="ws-select-wf" data-wf-id="' + esc(wfId) + '">' +
        esc(pb ? pb.title : wfId) + liveDot + ' <span class="tabular" style="opacity:0.75;">(' + count + ')</span>' +
      '</button>';
    }).join('');

    var checklistHtml = (currentPb.steps || []).map(function (step, idx) {
      return '<label style="display:flex; align-items:flex-start; gap:8px; padding:8px 10px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle); font-size:13px; cursor:pointer;">' +
        '<input type="checkbox" class="ws-step-chk" checked style="margin-top:2px;" />' +
        '<span><strong>Step ' + (idx + 1) + ':</strong> ' + esc(step) + '</span>' +
      '</label>';
    }).join('');

    var rowsHtml = logs.map(function (l) {
      var stCls = l.status === 'Completed' ? 'status-in' : (l.status === 'Exception / Hold' ? 'status-late' : 'status-break');
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(l.caseNumber) + '</strong></td>' +
        '<td>' + esc(l.municipality || '—') + '</td>' +
        '<td>' + esc(l.employeeName || emp.name) + '</td>' +
        '<td class="tabular">' + esc(Solari.Time.formatTimeInZone(l.createdAt || now, tz, false)) + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(l.status) + '</span></td>' +
        '<td>' + esc(l.notes || '—') + '</td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ws-delete-log" data-log-id="' + esc(l.id) + '">Remove</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    var hasFiSim = Boolean(
      wsUi.selectedWfId === 'ipermit-final-inspection' &&
      global.SOLARI_ENV === 'qa' &&
      Solari.Views.FiSimulator
    );
    var fiSubTabsHtml = hasFiSim
      ? '<div class="am-tabs" style="margin-bottom:16px;">' +
          '<button type="button" class="am-tab' + (wsUi.fiSubMode === 'simulation' ? ' active' : '') + '" data-action="ws-fi-mode" data-mode="simulation">🎓 Final Inspection Simulation (SOP FI02)</button>' +
          '<button type="button" class="am-tab' + (wsUi.fiSubMode === 'queue' ? ' active' : '') + '" data-action="ws-fi-mode" data-mode="queue">📋 Production Queue Log</button>' +
        '</div>'
      : '';

    var workspaceBodyHtml = (hasFiSim && wsUi.fiSubMode === 'simulation')
      ? Solari.Views.FiSimulator.render(state)
      : (
        '<div class="grid-3" style="margin-bottom:16px;">' +
          '<div class="card kpi-card"><div class="kpi-label">Active Queue Workflow</div><div class="kpi-value" style="font-size:20px;">' + esc(currentProj.name) + '</div><div class="kpi-meta">' + esc(currentProj.client) + ' · ' + esc(currentPb.sla) + '</div></div>' +
          '<div class="card kpi-card"><div class="kpi-label">Processed Today (My Output)</div><div class="kpi-value tabular">' + todayMyCount + '</div><div class="kpi-meta">Cases / Packets completed today</div></div>' +
          '<div class="card kpi-card"><div class="kpi-label">Queue Log Entries</div><div class="kpi-value tabular">' + logs.length + '</div><div class="kpi-meta">In ' + esc(currentPb.title) + '</div></div>' +
        '</div>' +

        '<div class="grid-main">' +
          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Log Processed Item · ' + esc(currentPb.title) + '</h2></div>' +
            '<form id="form-ws-log" style="display:flex; flex-direction:column; gap:12px;">' +
              '<div class="grid-2">' +
                '<div class="form-group"><label class="form-label" for="ws-case-num">Case / Permit / Invoice #</label><input id="ws-case-num" class="input tabular" type="text" placeholder="e.g., PERM-2026-4418" required /></div>' +
                '<div class="form-group"><label class="form-label" for="ws-muni">Municipality / Reference</label><input id="ws-muni" class="input" type="text" placeholder="e.g., City of Austin TX" /></div>' +
              '</div>' +
              '<div class="grid-2">' +
                '<div class="form-group"><label class="form-label" for="ws-status">Disposition Status</label>' +
                  '<select id="ws-status" class="select">' +
                    '<option value="Completed">Completed</option>' +
                    '<option value="Submitted">Submitted</option>' +
                    '<option value="Exception / Hold">Exception / Hold</option>' +
                    '<option value="Escalated">Escalated</option>' +
                  '</select>' +
                '</div>' +
                '<div class="form-group"><label class="form-label" for="ws-notes">Production Notes</label><input id="ws-notes" class="input" type="text" placeholder="Optional disposition summary or tracking #..." /></div>' +
              '</div>' +
              '<div class="modal-actions" style="justify-content:flex-start;">' +
                '<button type="submit" class="btn btn-primary btn-sm">+ Log Completed Item</button>' +
              '</div>' +
            '</form>' +

            '<div style="margin-top:16px;">' +
              '<div class="field-label" style="margin-bottom:8px;">Standard Operating Checklist (' + esc(currentPb.title) + ')</div>' +
              '<div style="display:flex; flex-direction:column; gap:6px;">' + checklistHtml + '</div>' +
            '</div>' +
          '</div>' +

          '<div class="card">' +
            '<div class="card-header"><h2 class="card-title">Completed Queue Log (' + logs.length + ')</h2></div>' +
            '<div class="table-wrap">' +
              '<table>' +
                '<thead><tr><th>Reference #</th><th>Municipality / Account</th><th>Agent</th><th>Logged</th><th>Disposition</th><th>Notes</th><th>Action</th></tr></thead>' +
                '<tbody>' + (rowsHtml || '<tr><td colspan="7" class="empty-state">No items logged in ' + esc(currentPb.title) + ' yet.</td></tr>') + '</tbody>' +
              '</table>' +
            '</div>' +
          '</div>' +
        '</div>'
      );

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Agent Workspace · ' + esc(currentPb.title) + '</h1>' +
          '<p class="page-subtitle">Production workspace for Final Inspection, Invoice, Auditing, Mailing &amp; Permit Application · SLA: <strong>' + esc(currentPb.sla) + '</strong></p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          (isClockedOnThis
            ? '<span class="status-pill status-in"><span class="dot"></span>Clocked In on ' + esc(currentPb.title) + '</span>'
            : '<button type="button" class="btn btn-emerald btn-sm" data-action="ws-clock-switch" data-wf-id="' + esc(wsUi.selectedWfId) + '">' +
                (openShift ? 'Switch Shift to ' : 'Clock In on ') + esc(currentPb.title) +
              '</button>') +
        '</div>' +
      '</div>' +

      '<div class="am-tabs" style="margin-bottom:12px; flex-wrap:wrap;">' + tabsHtml + '</div>' +
      fiSubTabsHtml +
      workspaceBodyHtml;
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Workspace = {
    render: renderAgentWorkspace,
    selectWorkflow: function (wfId) { wsUi.selectedWfId = wfId; },
    setFiMode: function (mode) { wsUi.fiSubMode = mode || 'simulation'; },
    getSelectedWorkflowId: function () { return wsUi.selectedWfId; }
  };
})(window);
