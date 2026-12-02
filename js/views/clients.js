(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var clientUi = {
    crmMode: 'kanban',
    billClient: 'All',
    billProject: 'All',
    billEmp: 'All',
    billRange: '30d',
    selectedWoId: null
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

  function renderBillables(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var daysBack = clientUi.billRange === '7d' ? 7 : (clientUi.billRange === '14d' ? 14 : (clientUi.billRange === '30d' ? 30 : 3650));
    var minKey = Solari.Time.shiftDateKey(todayKey, -daysBack);

    var allProjects = Solari.Store.getAllProjects();
    var clientOpts = '<option value="All">All Clients</option>' + Solari.Data.CLIENTS.map(function (c) {
      return '<option value="' + esc(c.name) + '"' + (clientUi.billClient === c.name ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('');
    var projOpts = '<option value="All">All Projects / Workflows</option>' + allProjects.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (clientUi.billProject === p.id ? ' selected' : '') + '>' + esc(p.client) + ' · ' + esc(p.name) + '</option>';
    }).join('');
    var empOpts = '<option value="All">All Employees</option>' + state.employees.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (clientUi.billEmp === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    }).join('');

    var rows = [];
    var totalBillableMs = 0;
    var totalRevenue = 0;

    state.shifts.forEach(function (sh) {
      if (clientUi.billEmp !== 'All' && sh.employeeId !== clientUi.billEmp) return;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      if (dk < minKey) return;
      var emp = state.employees.find(function (e) { return e.id === sh.employeeId; }) || { name: sh.employeeId, hourlyRate: 95 };
      var m = Solari.Time.getShiftMetrics(sh, now);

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
        var rate = Number(seg.rate) || Number(emp.billableRate !== undefined ? emp.billableRate : emp.hourlyRate) || 0;
        var rev = (segDur / 3600000) * rate;
        totalBillableMs += segDur;
        totalRevenue += rev;

        rows.push({
          dateKey: dk,
          employee: emp.name,
          client: proj.client,
          workflow: proj.name,
          durMs: segDur,
          rate: rate,
          rev: rev,
          status: sh.approvalStatus || 'Pending'
        });
      });
    });

    var totalHours = totalBillableMs / 3600000;
    var effectiveRate = totalHours > 0 ? totalRevenue / totalHours : 0;

    var rowsHtml = rows.map(function (r) {
      return '<tr>' +
        '<td class="tabular">' + esc(r.dateKey) + '</td>' +
        '<td><strong>' + esc(r.employee) + '</strong></td>' +
        '<td>' + esc(r.client) + '</td>' +
        '<td>' + esc(r.workflow) + '</td>' +
        '<td class="tabular">' + esc(Solari.Time.formatDuration(r.durMs, false)) + ' (' + (r.durMs / 3600000).toFixed(2) + 'h)</td>' +
        '<td class="tabular">$' + r.rate.toFixed(2) + '/hr</td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(r.rev)) + '</strong></td>' +
        '<td><span class="status-pill ' + (r.status === 'Approved' ? 'status-in' : 'status-break') + '">' + esc(r.status) + '</span></td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Client Management · Billables</h1>' +
          '<p class="page-subtitle">Financial breakdown multiplying Timesheet logged hours by per-user &amp; workflow billable rates</p>' +
        '</div>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-action="export-csv-btn">Export CSV</button>' +
      '</div>' +

      '<div class="grid-3">' +
        '<div class="card kpi-card"><div class="kpi-label">Total Billable Hours</div><div class="kpi-value tabular">' + totalHours.toFixed(2) + 'h</div><div class="kpi-meta">' + rows.length + ' billable segments</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Effective Blended Rate</div><div class="kpi-value tabular">$' + effectiveRate.toFixed(2) + '/hr</div><div class="kpi-meta">Revenue ÷ Billable Hours</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Total Billable Revenue</div><div class="kpi-value tabular">' + esc(formatUsd(totalRevenue)) + '</div><div class="kpi-meta">Filtered range (' + esc(clientUi.billRange) + ')</div></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="am-toolbar">' +
          '<div class="am-toolbar-left"><h2 class="card-title" style="margin:0;">Billable Hours Ledger</h2></div>' +
          '<div class="am-toolbar-right">' +
            '<select id="bill-filter-client" class="select" style="width:auto;">' + clientOpts + '</select>' +
            '<select id="bill-filter-project" class="select" style="width:auto;">' + projOpts + '</select>' +
            '<select id="bill-filter-emp" class="select" style="width:auto;">' + empOpts + '</select>' +
            '<select id="bill-filter-range" class="select" style="width:auto;">' +
              '<option value="7d"' + (clientUi.billRange === '7d' ? ' selected' : '') + '>Last 7 Days</option>' +
              '<option value="14d"' + (clientUi.billRange === '14d' ? ' selected' : '') + '>Last 14 Days</option>' +
              '<option value="30d"' + (clientUi.billRange === '30d' ? ' selected' : '') + '>Last 30 Days</option>' +
              '<option value="all"' + (clientUi.billRange === 'all' ? ' selected' : '') + '>All Time</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Date</th><th>Employee</th><th>Client</th><th>Workflow</th><th>Logged Hours</th><th>Billable Rate</th><th>Total Revenue</th><th>Timesheet</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="8" class="empty-state">No billable entries match the selected filters.</td></tr>') + '</tbody>' +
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
    var canManage = Solari.Store.hasPermission('manage_workorders');
    if (!clientUi.selectedWoId && list.length) clientUi.selectedWoId = list[0].id;
    var selectedWo = list.find(function (w) { return w.id === clientUi.selectedWoId; }) || list[0];

    var listRows = list.map(function (w) {
      var ftes = (w.staffRows || []).reduce(function (s, r) { return s + Number(r.ftes || 0); }, 0);
      var budget = (w.staffRows || []).reduce(function (s, r) { return s + Number(r.monthlyBudget || 0); }, 0);
      var isSel = selectedWo && selectedWo.id === w.id;
      return '<tr' + (isSel ? ' style="background:var(--primary-soft);"' : '') + '>' +
        '<td class="tabular"><strong>WO # ' + esc(w.woNumber) + '</strong></td>' +
        '<td>' + esc(w.clientName) + '</td>' +
        '<td class="tabular">' + esc(w.date) + '</td>' +
        '<td class="tabular">' + ftes + ' FTEs</td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(budget)) + '</strong>/mo</td>' +
        '<td><span class="status-pill ' + (w.status === 'Executed' ? 'status-in' : 'status-break') + '">' + esc(w.status) + '</span></td>' +
        '<td><button type="button" class="btn btn-secondary btn-xs" data-action="wo-select" data-wo-id="' + esc(w.id) + '">' + (isSel ? 'Viewing' : 'View Document') + '</button></td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header no-print">' +
        '<div>' +
          '<h1 class="page-title">Client Management · Workorders</h1>' +
          '<p class="page-subtitle">Outsourced Services Work Orders, SLA schedules, FTE monthly budgets, and execution signatures</p>' +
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
            '<thead><tr><th>WO #</th><th>Client</th><th>Date</th><th>Staffing</th><th>Expected Monthly Budget</th><th>Status</th><th>Action</th></tr></thead>' +
            '<tbody>' + (listRows || '<tr><td colspan="7" class="empty-state">No work orders yet. Click "+ Generate Work Order" to create one.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +

      (selectedWo ? renderWorkorderDocument(selectedWo, canManage) : '');
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Clients = {
    renderPipelineCrm: renderPipelineCrm,
    renderBillables: renderBillables,
    renderWorkorders: renderWorkorders,
    setCrmMode: function (m) { clientUi.crmMode = m; },
    setBillFilter: function (k, v) { clientUi[k] = v; },
    selectWorkorder: function (id) { clientUi.selectedWoId = id; }
  };
})(window);
