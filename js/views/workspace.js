(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var wsUi = {
    selectedWfId: 'ipermit-invoice',
    invSearch: '',
    invStatus: 'All',
    invDate: '',
    invFeesOnly: false,
    invShowAll: false,
    lockCompany: false,
    lockedCompanyName: '',
    sopCollapsed: true,
    ahtRunning: false,
    ahtStartMs: 0,
    ahtAccumMs: 0
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getOperationalWorkflows() {
    var all = (Solari.Store && Solari.Store.getAllProjects) ? Solari.Store.getAllProjects() : [];
    var nonInternal = all.filter(function (p) { return p && !p.internal; });
    var preferredOrder = [
      'ipermit-invoice',
      'ipermit-final-inspection',
      'ipermit-permit-application',
      'ipermit-auditing',
      'ipermit-mailing'
    ];
    nonInternal.sort(function (a, b) {
      var ia = preferredOrder.indexOf(a.id);
      var ib = preferredOrder.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return String(a.client + ' ' + a.name).localeCompare(String(b.client + ' ' + b.name));
    });
    return nonInternal;
  }

  function getAhtElapsedMs() {
    var base = wsUi.ahtAccumMs || 0;
    if (wsUi.ahtRunning && wsUi.ahtStartMs) {
      return base + Math.max(0, Date.now() - wsUi.ahtStartMs);
    }
    return base;
  }

  function getAhtElapsedSec() {
    return Math.round(getAhtElapsedMs() / 1000);
  }

  function formatMmSs(totalSec) {
    var sec = Math.max(0, Math.round(Number(totalSec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function startAht(autoFromInput) {
    if (autoFromInput && (wsUi.ahtRunning || wsUi.ahtAccumMs > 0)) return false;
    if (!wsUi.ahtRunning) {
      wsUi.ahtRunning = true;
      wsUi.ahtStartMs = Date.now();
    }
    return true;
  }

  function pauseAht() {
    if (wsUi.ahtRunning && wsUi.ahtStartMs) {
      wsUi.ahtAccumMs = (wsUi.ahtAccumMs || 0) + Math.max(0, Date.now() - wsUi.ahtStartMs);
      wsUi.ahtRunning = false;
      wsUi.ahtStartMs = 0;
    }
  }

  function resetAht() {
    wsUi.ahtRunning = false;
    wsUi.ahtStartMs = 0;
    wsUi.ahtAccumMs = 0;
  }

  function getUsTodayDate(tz) {
    var dk = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz || 'America/New_York');
    var p = dk.split('-');
    return p.length === 3 ? (Number(p[1]) + '/' + Number(p[2]) + '/' + p[0]) : dk;
  }

  function getFilteredInvoicingRecords(state) {
    var list = (state.invoicingTracker || []).slice();
    var q = String(wsUi.invSearch || '').trim().toLowerCase();
    var stFilter = wsUi.invStatus || 'All';
    var dateFilter = String(wsUi.invDate || '').trim();
    var feesOnly = Boolean(wsUi.invFeesOnly);
    return list.filter(function (r) {
      if (!r) return false;
      if (stFilter !== 'All' && String(r.status || 'Pending') !== stFilter) return false;
      if (dateFilter && String(r.date || '').trim() !== dateFilter) return false;
      if (feesOnly && !r.feesInExt && !r.heldForJenReview) return false;
      if (q) {
        var hay = (r.jobId + ' ' + r.company + ' ' + r.qbInvoiceNumber + ' ' + r.notes + ' ' + r.status).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderInvoicingWorkspace(state, emp, currentProj, isClockedOnThis, openShift) {
    var tz = (emp && emp.timezone) || state.selectedTimezone || 'America/New_York';
    var allInv = state.invoicingTracker || [];
    var filtered = getFilteredInvoicingRecords(state);
    var completedCnt = 0;
    var pendingCnt = 0;
    var feesCnt = 0;
    var ahtSum = 0;
    var ahtCnt = 0;
    var uniqueCompanies = {};
    var uniqueDates = {};

    allInv.forEach(function (r) {
      if (!r) return;
      var st = String(r.status || 'Pending');
      if (st === 'Completed') completedCnt++;
      else pendingCnt++;
      if (r.feesInExt || r.heldForJenReview || st.indexOf('Fees') !== -1) feesCnt++;
      if (Number(r.handlingSec) > 0) {
        ahtSum += Number(r.handlingSec);
        ahtCnt++;
      }
      if (r.company) uniqueCompanies[r.company] = true;
      if (r.date) uniqueDates[r.date] = true;
    });

    var avgAhtSec = ahtCnt ? Math.round(ahtSum / ahtCnt) : 0;
    var companyList = Object.keys(uniqueCompanies).sort();
    var companyOptions = companyList.map(function (c) {
      return '<option value="' + esc(c) + '"></option>';
    }).join('');
    var dateOptions = Object.keys(uniqueDates).sort().reverse().map(function (d) {
      return '<option value="' + esc(d) + '"' + (wsUi.invDate === d ? ' selected' : '') + '>' + esc(d) + '</option>';
    }).join('');

    var tools = (Solari.Data && Solari.Data.INVOICING_TOOLS) ? Solari.Data.INVOICING_TOOLS : [];
    var sopSteps = (Solari.Data && Solari.Data.INVOICING_SOP) ? Solari.Data.INVOICING_SOP : [];

    var toolsHtml = tools.map(function (t) {
      return '<a href="' + esc(t.url) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs" title="' + esc(t.note) + '">↗ ' + esc(t.shortLabel || t.label) + '</a>';
    }).join('');

    var sopHtml = sopSteps.map(function (step) {
      return '<label style="display:flex; align-items:flex-start; gap:8px; padding:7px 10px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle); font-size:12.5px; cursor:pointer;">' +
        '<input type="checkbox" class="ws-inv-sop-chk" style="margin-top:2px;" />' +
        '<span>' + esc(step) + '</span>' +
      '</label>';
    }).join('');

    var limit = wsUi.invShowAll ? filtered.length : 50;
    var visibleRows = filtered.slice(0, limit);
    var todayUs = getUsTodayDate(tz);

    var tableRowsHtml = visibleRows.map(function (r) {
      var st = r.status || 'Pending';
      var stCls = st === 'Completed' ? 'status-in' : (st.indexOf('Fees') !== -1 || st === 'On Hold' ? 'status-late' : 'status-break');
      var flagsHtml = [];
      if (r.feesInExt) flagsHtml.push('<span class="status-pill status-late" style="font-size:10.5px;">fees in ext</span>');
      if (r.heldForJenReview) flagsHtml.push('<span class="status-pill status-pto" style="font-size:10.5px;">Jen Review</span>');
      if (r.zohoPriceVerified) flagsHtml.push('<span class="status-pill status-in" style="font-size:10.5px;">Price ✓</span>');
      if (r.qboEmailsChecked) flagsHtml.push('<span class="status-pill status-billable" style="font-size:10.5px;">Email ✓</span>');
      if (r.qboFeesOrdered) flagsHtml.push('<span class="status-pill status-in" style="font-size:10.5px;">Order ✓</span>');

      return '<tr>' +
        '<td class="tabular"><strong>' + esc(r.jobId || '—') + '</strong></td>' +
        '<td class="tabular" style="white-space:nowrap;">' + esc(r.date || '—') + '</td>' +
        '<td style="max-width:240px;"><strong>' + esc(r.company || '—') + '</strong><div style="font-size:11px; color:var(--text-muted);">' + esc(r.agentName || 'Jeneza Gallego') + '</div></td>' +
        '<td class="tabular">' + (r.qbInvoiceNumber ? '<strong>' + esc(r.qbInvoiceNumber) + '</strong>' : '<span style="color:var(--text-muted);">Pending QB #</span>') + '</td>' +
        '<td>' +
          '<select class="select ws-inv-row-status" data-action="ws-inv-row-status" data-inv-id="' + esc(r.id) + '" style="padding:4px 8px; font-size:12px; min-width:140px;">' +
            '<option value="Completed"' + (st === 'Completed' ? ' selected' : '') + '>Completed</option>' +
            '<option value="Pending"' + (st === 'Pending' ? ' selected' : '') + '>Pending</option>' +
            '<option value="Fees in Ext — Needs Review"' + (st === 'Fees in Ext — Needs Review' ? ' selected' : '') + '>Fees in Ext — Needs Review</option>' +
            '<option value="On Hold"' + (st === 'On Hold' ? ' selected' : '') + '>On Hold</option>' +
          '</select>' +
          '<div style="margin-top:3px;"><span class="status-pill ' + stCls + '" style="font-size:10.5px;">' + esc(st) + '</span></div>' +
        '</td>' +
        '<td style="min-width:140px;"><div style="display:flex; flex-wrap:wrap; gap:4px;">' + (flagsHtml.join('') || '<span style="color:var(--text-muted); font-size:11px;">Standard</span>') + '</div></td>' +
        '<td class="tabular" style="white-space:nowrap;">' + (Number(r.handlingSec) > 0 ? esc(formatMmSs(r.handlingSec)) : '—') + '</td>' +
        '<td style="max-width:200px; font-size:12px;">' + esc(r.notes || '—') + '</td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ws-inv-delete" data-inv-id="' + esc(r.id) + '">Remove</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="grid-4" style="margin-bottom:14px;">' +
        '<div class="card kpi-card"><div class="kpi-label">Total Tracked Invoices</div><div class="kpi-value tabular">' + allInv.length + '</div><div class="kpi-meta">' + companyList.length + ' unique companies migrated from Excel</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Completed in QBO</div><div class="kpi-value tabular" style="color:var(--emerald);">' + completedCnt + '</div><div class="kpi-meta">' + (allInv.length ? Math.round((completedCnt / allInv.length) * 100) : 0) + '% completion rate</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Pending / Fees in Ext Review</div><div class="kpi-value tabular" style="color:var(--amber);">' + pendingCnt + '</div><div class="kpi-meta">' + feesCnt + ' flagged Fees in Ext / Jen Review</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Session Handling Timer (AHT)</div><div id="ws-aht-clock" class="kpi-value tabular">' + formatMmSs(getAhtElapsedSec()) + '</div><div class="kpi-meta">' + (avgAhtSec ? ('Avg logged AHT: ' + formatMmSs(avgAhtSec) + ' (' + ahtCnt + ' timed)') : 'Auto-starts on Job ID input') + '</div></div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px; padding:12px 16px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">' +
          '<div>' +
            '<div style="font-weight:700; font-size:13px;">Invoicing Production Tools (Zoho CRM + QuickBooks Online)</div>' +
            '<div style="font-size:11.5px; color:var(--text-muted);">Jeneza’s 4-tab workflow — open Price List in Standard View &amp; verify all billing emails in QBO</div>' +
          '</div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">' +
            toolsHtml +
            '<button type="button" class="btn btn-primary btn-xs" data-action="ws-inv-open-all">🚀 Open All 4 Tools</button>' +
            (isClockedOnThis
              ? '<span class="status-pill status-in"><span class="dot"></span>Clocked on iPermit · Invoice</span>'
              : '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-clock-switch" data-wf-id="' + esc(currentProj.id) + '">' + (openShift ? 'Switch Segment to Invoice' : 'Clock In on Invoice') + '</button>') +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="grid-main" style="margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Log Invoice Entry · iPermit Invoicing</h2>' +
            '<div style="display:flex; gap:6px; align-items:center;">' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-aht-toggle">' + (wsUi.ahtRunning ? '⏸ Pause Timer' : '▶ Start Timer') + '</button>' +
              '<button type="button" class="btn-ghost btn-xs" data-action="ws-aht-reset">Reset</button>' +
            '</div>' +
          '</div>' +
          '<form id="form-ws-inv" style="display:flex; flex-direction:column; gap:10px;">' +
            '<datalist id="ws-inv-companies">' + companyOptions + '</datalist>' +
            '<div class="grid-3">' +
              '<div class="form-group"><label class="form-label" for="ws-inv-job">Zoho Job ID</label><input id="ws-inv-job" class="input tabular" type="text" placeholder="e.g., 2278550" required /></div>' +
              '<div class="form-group"><label class="form-label" for="ws-inv-date">Date</label><input id="ws-inv-date" class="input tabular" type="text" value="' + esc(todayUs) + '" required /></div>' +
              '<div class="form-group"><label class="form-label" for="ws-inv-qb">QB Invoice #</label><input id="ws-inv-qb" class="input tabular" type="text" placeholder="e.g., 734810 (optional if pending)" /></div>' +
            '</div>' +
            '<div class="grid-2">' +
              '<div class="form-group">' +
                '<div style="display:flex; justify-content:space-between; align-items:center;">' +
                  '<label class="form-label" for="ws-inv-company">Company (Same-Company Batching Ready)</label>' +
                  '<label style="display:inline-flex; align-items:center; gap:4px; font-size:11px; color:var(--text-muted); cursor:pointer;"><input id="ws-inv-lock-company" type="checkbox"' + (wsUi.lockCompany ? ' checked' : '') + ' /> Lock Company</label>' +
                '</div>' +
                '<input id="ws-inv-company" class="input" list="ws-inv-companies" type="text" value="' + esc(wsUi.lockCompany ? wsUi.lockedCompanyName : '') + '" placeholder="Type or select company (e.g., ADEEDO (1042744))" required />' +
              '</div>' +
              '<div class="form-group"><label class="form-label" for="ws-inv-status">Status</label>' +
                '<select id="ws-inv-status" class="select">' +
                  '<option value="Completed">Completed</option>' +
                  '<option value="Pending">Pending</option>' +
                  '<option value="Fees in Ext — Needs Review">Fees in Ext — Needs Review</option>' +
                  '<option value="On Hold">On Hold</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            '<div class="form-group"><label class="form-label" for="ws-inv-notes">External / Production Notes</label><input id="ws-inv-notes" class="input" type="text" placeholder="e.g., Permit fee $167 + processing fee added before service fee in QBO..." /></div>' +
            '<div style="display:flex; flex-wrap:wrap; gap:8px; padding:8px 10px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:12px;">' +
              '<label class="checkbox-pill"><input id="ws-inv-chk-price" type="checkbox" checked /><span>Zoho Standard View Price Verified</span></label>' +
              '<label class="checkbox-pill"><input id="ws-inv-chk-email" type="checkbox" checked /><span>QBO Multi-Emails Checked</span></label>' +
              '<label class="checkbox-pill"><input id="ws-inv-chk-order" type="checkbox" checked /><span>Permit/Proc Fees Above Service Fee</span></label>' +
              '<label class="checkbox-pill"><input id="ws-inv-chk-ext" type="checkbox" /><span>Tag: fees in ext</span></label>' +
              '<label class="checkbox-pill"><input id="ws-inv-chk-jen" type="checkbox" /><span>Held for Jen Review</span></label>' +
            '</div>' +
            '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
              '<button type="submit" class="btn btn-primary btn-sm">+ Save to Invoicing Tracker</button>' +
              '<button type="button" class="btn-ghost btn-xs" data-view-jump="client-reporting">📊 Open Client Reporting →</button>' +
            '</div>' +
          '</form>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">Invoicing SOP Walkthrough (7 Steps)</h2>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="ws-inv-toggle-sop">' + (wsUi.sopCollapsed ? 'Expand SOP ▾' : 'Collapse SOP ▴') + '</button>' +
          '</div>' +
          (wsUi.sopCollapsed
            ? '<div style="font-size:12.5px; color:var(--text-muted); line-height:1.5;">' +
                '<p style="margin:0 0 8px;">Quick reminder: Open <strong>2 Zoho tabs</strong> (Queue + Company Standard View Price List) and <strong>2 QBO tabs</strong> (Customer Emails + Invoice). Always check <strong>External Notes</strong> for extra Permit/Processing fees and place them <strong>above Service Fees</strong> in QBO.</p>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-inv-toggle-sop">View All 7 SOP Checklist Steps</button>' +
              '</div>'
            : '<div style="display:flex; flex-direction:column; gap:6px;">' + sopHtml + '</div>') +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:10px;">' +
          '<div>' +
            '<h2 class="card-title">Migrated Excel Invoicing Tracker (' + filtered.length + ' shown of ' + allInv.length + ' total)</h2>' +
            '<div style="font-size:11.5px; color:var(--text-muted);">Live workspace tracker replacing spreadsheet · synced directly to Client Reporting</div>' +
          '</div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">' +
            '<input id="ws-inv-search" class="input" type="search" value="' + esc(wsUi.invSearch) + '" placeholder="Search Job ID, Company, QB #..." style="width:200px; padding:5px 9px; font-size:12px;" />' +
            '<select id="ws-inv-filter-status" class="select" style="width:auto; padding:5px 8px; font-size:12px;">' +
              '<option value="All"' + (wsUi.invStatus === 'All' ? ' selected' : '') + '>All Statuses</option>' +
              '<option value="Completed"' + (wsUi.invStatus === 'Completed' ? ' selected' : '') + '>Completed</option>' +
              '<option value="Pending"' + (wsUi.invStatus === 'Pending' ? ' selected' : '') + '>Pending</option>' +
              '<option value="Fees in Ext — Needs Review"' + (wsUi.invStatus === 'Fees in Ext — Needs Review' ? ' selected' : '') + '>Fees in Ext — Needs Review</option>' +
              '<option value="On Hold"' + (wsUi.invStatus === 'On Hold' ? ' selected' : '') + '>On Hold</option>' +
            '</select>' +
            '<select id="ws-inv-filter-date" class="select" style="width:auto; padding:5px 8px; font-size:12px;">' +
              '<option value="">All Dates</option>' + dateOptions +
            '</select>' +
            '<label class="checkbox-pill" style="font-size:11.5px;"><input id="ws-inv-filter-fees" type="checkbox"' + (wsUi.invFeesOnly ? ' checked' : '') + ' /><span>Fees in Ext Only</span></label>' +
            '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">📥 Import CSV<input id="ws-inv-csv-file" type="file" accept=".csv,text/csv" style="display:none;" /></label>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-inv-export-csv">📤 Export CSV</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>JOB ID</th><th>Date</th><th>Company</th><th>QB Invoice #</th><th>Status</th><th>Verification / Flags</th><th>AHT</th><th>Notes</th><th>Action</th></tr></thead>' +
            '<tbody>' + (tableRowsHtml || '<tr><td colspan="9" class="empty-state">No invoicing rows match your current filter.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
        (filtered.length > 50
          ? '<div style="margin-top:10px; display:flex; justify-content:space-between; align-items:center;">' +
              '<span style="font-size:12px; color:var(--text-muted);">Showing ' + visibleRows.length + ' of ' + filtered.length + ' matching invoices</span>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-inv-toggle-all">' + (wsUi.invShowAll ? 'Show Latest 50 Only' : 'Show All ' + filtered.length + ' Rows') + '</button>' +
            '</div>'
          : '') +
      '</div>';
  }

  function renderStandardWorkflowWorkspace(state, emp, currentProj, isClockedOnThis, openShift) {
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var playbooks = Solari.Data.WORKSPACE_PLAYBOOKS || {};
    var currentPb = playbooks[currentProj.id] || {
      title: currentProj.name,
      sla: currentProj.defaultBillable ? 'Billable Production Queue' : 'Internal Queue',
      steps: [
        'Open client queue and verify intake completeness',
        'Process required application, audit, or inspection checks',
        'Verify quality standards and supporting documentation',
        'Log reference # and disposition below before closing item'
      ]
    };
    var logs = (state.workspaceLogs || []).filter(function (l) {
      return l.workflowId === currentProj.id && (Solari.Store.isSupervisorOrUp() || l.employeeId === emp.id);
    });
    var todayMyCount = (state.workspaceLogs || []).filter(function (l) {
      return l.employeeId === emp.id && Solari.Time.getDateKeyInZone(l.createdAt || now, tz) === todayKey;
    }).length;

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

    return '' +
      '<div class="grid-3" style="margin-bottom:16px;">' +
        '<div class="card kpi-card"><div class="kpi-label">Active Queue Workflow</div><div class="kpi-value" style="font-size:20px;">' + esc(currentProj.name) + '</div><div class="kpi-meta">' + esc(currentProj.client) + ' · ' + esc(currentPb.sla) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Processed Today (My Output)</div><div class="kpi-value tabular">' + todayMyCount + '</div><div class="kpi-meta">Cases / Packets completed today</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Queue Log Entries</div><div class="kpi-value tabular">' + logs.length + '</div><div class="kpi-meta">In ' + esc(currentProj.client + ' · ' + currentPb.title) + '</div></div>' +
      '</div>' +

      (currentProj.id === 'ipermit-final-inspection'
        ? '<div class="card" style="margin-bottom:14px; padding:12px 16px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">' +
            '<div><strong>FI02 Final Inspection Simulation &amp; AI Coach Bot</strong><div style="font-size:12px; color:var(--text-muted);">Practice the Suggested Script and get AI coaching feedback before live inspection calls.</div></div>' +
            '<button type="button" class="btn btn-primary btn-sm" data-view-jump="fi-simulator">🎓 Open FI02 Simulation &amp; AI Coach →</button>' +
          '</div>'
        : '') +

      '<div class="grid-main">' +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Log Processed Item · ' + esc(currentPb.title) + '</h2>' +
            (isClockedOnThis
              ? '<span class="status-pill status-in"><span class="dot"></span>Clocked In</span>'
              : '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-clock-switch" data-wf-id="' + esc(currentProj.id) + '">' + (openShift ? 'Switch Shift Here' : 'Clock In Here') + '</button>') +
          '</div>' +
          '<form id="form-ws-log" style="display:flex; flex-direction:column; gap:12px;">' +
            '<div class="grid-2">' +
              '<div class="form-group"><label class="form-label" for="ws-case-num">Case / Permit / Reference #</label><input id="ws-case-num" class="input tabular" type="text" placeholder="e.g., PERM-2026-4418" required /></div>' +
              '<div class="form-group"><label class="form-label" for="ws-muni">Municipality / Company</label><input id="ws-muni" class="input" type="text" placeholder="e.g., City of Austin TX" /></div>' +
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
          '<div class="card-header"><h2 class="card-title">Completed Queue Log (' + logs.length + ')</h2><button type="button" class="btn-ghost btn-xs" data-view-jump="client-reporting">📊 Client Reporting →</button></div>' +
          '<div class="table-wrap">' +
            '<table>' +
              '<thead><tr><th>Reference #</th><th>Municipality / Account</th><th>Agent</th><th>Logged</th><th>Disposition</th><th>Notes</th><th>Action</th></tr></thead>' +
              '<tbody>' + (rowsHtml || '<tr><td colspan="7" class="empty-state">No items logged in ' + esc(currentPb.title) + ' yet.</td></tr>') + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderAgentWorkspace(state) {
    var emp = Solari.Store.getActiveEmployee();
    var workflows = getOperationalWorkflows();
    var openShift = Solari.Store.getOpenShift(emp.id);
    var activeSeg = openShift && openShift.segments && openShift.segments.length
      ? openShift.segments[openShift.segments.length - 1]
      : null;

    var validIds = workflows.map(function (w) { return w.id; });
    if (!wsUi.selectedWfId || validIds.indexOf(wsUi.selectedWfId) === -1) {
      wsUi.selectedWfId = (activeSeg && validIds.indexOf(activeSeg.projectId) !== -1)
        ? activeSeg.projectId
        : (validIds.indexOf('ipermit-invoice') !== -1 ? 'ipermit-invoice' : (validIds[0] || 'ipermit-invoice'));
    }

    var currentProj = workflows.find(function (w) { return w.id === wsUi.selectedWfId; }) || workflows[0] || { id: 'ipermit-invoice', client: 'iPermit', name: 'Invoice', defaultBillable: true };
    var isClockedOnThis = Boolean(activeSeg && activeSeg.projectId === currentProj.id);

    var tabsHtml = workflows.map(function (wf) {
      var count = wf.id === 'ipermit-invoice'
        ? (state.invoicingTracker || []).length
        : (state.workspaceLogs || []).filter(function (l) {
            return l.workflowId === wf.id && (Solari.Store.isSupervisorOrUp() || l.employeeId === emp.id);
          }).length;
      var activeCls = currentProj.id === wf.id ? ' active' : '';
      var liveDot = (activeSeg && activeSeg.projectId === wf.id) ? ' 🟢' : '';
      var tabTitle = (wf.client && wf.client !== 'iPermit') ? (wf.client + ' · ' + wf.name) : wf.name;
      return '<button type="button" class="am-tab' + activeCls + '" data-action="ws-select-wf" data-wf-id="' + esc(wf.id) + '">' +
        esc(tabTitle) + liveDot + ' <span class="tabular" style="opacity:0.75;">(' + count + ')</span>' +
      '</button>';
    }).join('');

    var bodyHtml = currentProj.id === 'ipermit-invoice'
      ? renderInvoicingWorkspace(state, emp, currentProj, isClockedOnThis, openShift)
      : renderStandardWorkflowWorkspace(state, emp, currentProj, isClockedOnThis, openShift);

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Agent Workspace · ' + esc(currentProj.client + ' · ' + currentProj.name) + '</h1>' +
          '<p class="page-subtitle">Categorized by workflow · Switch tabs below between Invoicing, Final Inspection, Permit Application, Auditing &amp; Mailing</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="client-reporting">📊 Client Reporting →</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="fi-simulator">🎓 FI02 Simulator</button>' +
        '</div>' +
      '</div>' +
      '<div class="am-tabs" style="margin-bottom:16px; flex-wrap:wrap;">' + tabsHtml + '</div>' +
      bodyHtml;
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Workspace = {
    render: renderAgentWorkspace,
    selectWorkflow: function (wfId) { wsUi.selectedWfId = wfId; },
    getSelectedWorkflowId: function () { return wsUi.selectedWfId; },
    setInvSearch: function (q) { wsUi.invSearch = q || ''; },
    setInvStatus: function (st) { wsUi.invStatus = st || 'All'; },
    setInvDate: function (d) { wsUi.invDate = d || ''; },
    setInvFeesOnly: function (flag) { wsUi.invFeesOnly = Boolean(flag); },
    toggleInvShowAll: function () { wsUi.invShowAll = !wsUi.invShowAll; },
    toggleSop: function () { wsUi.sopCollapsed = !wsUi.sopCollapsed; },
    setLockCompany: function (locked, name) {
      wsUi.lockCompany = Boolean(locked);
      if (name !== undefined) wsUi.lockedCompanyName = String(name || '');
    },
    startAht: startAht,
    pauseAht: pauseAht,
    resetAht: resetAht,
    isAhtRunning: function () { return wsUi.ahtRunning; },
    getAhtElapsedSec: getAhtElapsedSec,
    formatMmSs: formatMmSs,
    getFilteredInvoicingRecords: getFilteredInvoicingRecords
  };
})(window);
