(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var clientUi = {
    crmMode: 'kanban',
    billClient: 'All',
    billProject: 'All',
    billEmp: 'All',
    billRange: '30d',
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

  function renderBillables(state) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var daysBack = clientUi.billRange === '7d' ? 7 : (clientUi.billRange === '14d' ? 14 : (clientUi.billRange === '30d' ? 30 : 3650));
    var minKey = Solari.Time.shiftDateKey(todayKey, -daysBack);

    var allProjects = Solari.Store.getAllProjects();
    var clientList = Solari.Store.getClients ? Solari.Store.getClients() : Solari.Data.CLIENTS;
    var clientOpts = '<option value="All">All Clients</option>' + clientList.map(function (c) {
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

    var filteredShifts = (state.shifts || []).filter(function (sh) {
      if (clientUi.billEmp !== 'All' && sh.employeeId !== clientUi.billEmp) return false;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      return dk >= minKey;
    });
    var cappedEntries = Solari.Time.getCappedShiftEntries
      ? Solari.Time.getCappedShiftEntries(filteredShifts, tz, now)
      : filteredShifts.map(function (sh) { return { shift: sh, metrics: Solari.Time.getShiftMetrics(sh, now), dayRatio: 1 }; });

    cappedEntries.forEach(function (entry) {
      var sh = entry.shift;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      var emp = state.employees.find(function (e) { return e.id === sh.employeeId; }) || { name: sh.employeeId, hourlyRate: 95 };
      var m = entry.metrics;
      var ratio = entry.dayRatio != null ? entry.dayRatio : 1;

      (m.segmentMetrics || []).forEach(function (sm) {
        var seg = sm.segment;
        var proj = Solari.Store.getProjectById(seg.projectId);
        if (clientUi.billClient !== 'All' && proj.client !== clientUi.billClient) return;
        if (clientUi.billProject !== 'All' && proj.id !== clientUi.billProject) return;
        if (!seg.billable) return;

        var segDur = Math.max(0, (sm.billableMs || 0) * ratio);
        var fallbackRate = Number(emp.billableRate !== undefined ? emp.billableRate : emp.hourlyRate) || Number(seg.rate) || 0;
        var rate = Solari.Store.getEffectiveWorkflowRate
          ? Solari.Store.getEffectiveWorkflowRate(seg.projectId, fallbackRate)
          : (Number(proj && proj.rate) || fallbackRate);
        var rev = (segDur / 3600000) * rate;
        totalBillableMs += segDur;
        totalRevenue += rev;

        rows.push({
          shiftId: sh.id,
          employeeId: emp.id || sh.employeeId,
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
        '<td class="tabular">$' + r.rate.toFixed(2) + '/hr <span style="font-size:10.5px; color:var(--text-muted);">(Workflow)</span></td>' +
        '<td class="tabular"><strong>' + esc(formatUsd(r.rev)) + '</strong></td>' +
        '<td style="white-space:nowrap;">' +
          '<span class="status-pill ' + (r.status === 'Approved' ? 'status-in' : 'status-break') + '" style="margin-right:6px;">' + esc(r.status) + '</span>' +
          '<button type="button" class="btn-ghost btn-xs" data-action="bill-open-timesheet" data-emp-id="' + esc(r.employeeId) + '">Timesheet →</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Client Management · Billables</h1>' +
          '<p class="page-subtitle">Linked to Hourly Timesheets and calculated using each workflow hourly rate configured under Client Profiles</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="wfm-timesheets">Hourly Timesheets →</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="client-profiles">Edit Workflow Rates</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="export-csv-btn">Export CSV</button>' +
        '</div>' +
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
      var monthShifts = (state.shifts || []).filter(function (sh) {
        return Solari.Time.getDateKeyInZone(sh.clockInMs, tz).slice(0, 7) === monthPrefix;
      });
      var cappedMonthEntries = Solari.Time.getCappedShiftEntries
        ? Solari.Time.getCappedShiftEntries(monthShifts, tz, now)
        : monthShifts.map(function (sh) { return { shift: sh, metrics: Solari.Time.getShiftMetrics(sh, now), dayRatio: 1 }; });
      cappedMonthEntries.forEach(function (entry) {
        var sh = entry.shift;
        var m = entry.metrics;
        var ratio = entry.dayRatio != null ? entry.dayRatio : 1;
        var emp = employees.find(function (e) { return e.id === sh.employeeId; }) || {};
        (m.segmentMetrics || []).forEach(function (sm) {
          var seg = sm.segment;
          var proj = Solari.Store.getProjectById(seg.projectId);
          if (!proj || proj.client !== client.name || !seg.billable) return;
          var dur = Math.max(0, (sm.billableMs || 0) * ratio);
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
            return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 10px; border:1px solid var(--border); border-radius:var(--radius-sm); background:var(--surface-subtle);">' +
              '<div>' +
                '<div style="font-weight:600; font-size:12.5px;">' + esc(wf.name) + '</div>' +
                '<div style="font-size:11px; color:var(--text-muted);">' + wfAssignedCount + ' assigned staff</div>' +
              '</div>' +
              '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
                '<span class="status-pill ' + (wf.defaultBillable ? 'status-billable' : 'status-out') + '" style="font-size:11px; padding:2px 7px;">' +
                  (wf.defaultBillable ? ('$' + Number(wf.rate || 0).toFixed(2) + '/hr') : 'Internal') +
                '</span>' +
                (canManage ? '<button type="button" class="btn-ghost btn-xs" data-action="open-edit-client-wf-modal" data-wf-id="' + esc(wf.id) + '" title="Edit workflow name, billing mode & hourly rate">Edit</button>' : '') +
                (canManage ? '<button type="button" class="btn-ghost btn-xs danger-text" data-action="delete-client-wf" data-wf-id="' + esc(wf.id) + '" title="Remove workflow">✕</button>' : '') +
              '</div>' +
            '</div>';
          }).join('')
        : '<div style="font-size:12px; color:var(--text-muted); padding:6px 0;">No workflows configured for this client yet.</div>';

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
            '<div style="font-size:12.5px; color:var(--text-secondary); margin-top:3px;">' + esc(c.subtitle || '') + '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            seatStatusHtml +
            (canManage ? '<button type="button" class="btn btn-secondary btn-xs" data-action="open-add-client-wf-modal" data-client-name="' + esc(c.name) + '">+ Workflow</button>' : '') +
            (canManage ? '<button type="button" class="btn btn-secondary btn-xs" data-action="open-edit-client-modal" data-client-name="' + esc(c.name) + '">Edit</button>' : '') +
          '</div>' +
        '</div>' +

        '<div class="grid-4" style="gap:10px;">' +
          '<div style="padding:10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm);">' +
            '<div class="info-cell-label">Workorder FTEs</div>' +
            '<div class="tabular" style="font-size:17px; font-weight:700;">' + row.woFtes + ' FTEs</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">' + row.workorders.length + ' Work Order' + (row.workorders.length === 1 ? '' : 's') + '</div>' +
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
    setCrmMode: function (m) { clientUi.crmMode = m; },
    setBillFilter: function (k, v) { clientUi[k] = v; },
    setProfileFilter: function (k, v) { clientUi[k] = v; },
    selectWorkorder: function (id) { clientUi.selectedWoId = id; }
  };
})(window);
