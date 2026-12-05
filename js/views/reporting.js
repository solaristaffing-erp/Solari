(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var repUi = {
    selectedClient: 'iPermit',
    selectedWfId: 'ipermit-invoice',
    search: '',
    date: '',
    company: 'All',
    status: 'All',
    agent: 'All'
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatMmSs(totalSec) {
    var sec = Math.max(0, Math.round(Number(totalSec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function getClientList() {
    var raw = (Solari.Store && Solari.Store.getClients) ? Solari.Store.getClients() : ['iPermit'];
    var names = raw.map(function (c) {
      return typeof c === 'string' ? c : (c && c.name ? String(c.name) : '');
    }).filter(function (name) {
      return name && name.toLowerCase() !== 'solari management';
    });
    return names.length ? names : ['iPermit'];
  }

  function getWorkflowsForSelectedClient(client) {
    if (Solari.Store && Solari.Store.getWorkflowsForClient) {
      var list = Solari.Store.getWorkflowsForClient(client) || [];
      if (list.length) return list.slice();
    }
    return ((Solari.Store && Solari.Store.getAllProjects) ? Solari.Store.getAllProjects() : []).filter(function (p) {
      return p && p.client === client && !p.internal;
    });
  }

  function ensureValidSelection() {
    var clients = getClientList();
    if (!clients.length) clients = ['iPermit'];
    if (clients.indexOf(repUi.selectedClient) === -1) {
      repUi.selectedClient = clients.indexOf('iPermit') !== -1 ? 'iPermit' : clients[0];
    }
    var wfs = getWorkflowsForSelectedClient(repUi.selectedClient);
    var wfIds = wfs.map(function (w) { return w.id; });
    if (wfIds.indexOf(repUi.selectedWfId) === -1) {
      repUi.selectedWfId = wfIds.indexOf('ipermit-invoice') !== -1 ? 'ipermit-invoice' : (wfIds[0] || '');
    }
    return { clients: clients, workflows: wfs };
  }

  function getFilteredInvoicing(state) {
    var q = String(repUi.search || '').trim().toLowerCase();
    return (state.invoicingTracker || []).filter(function (r) {
      if (!r) return false;
      if (repUi.status !== 'All' && String(r.status || 'Pending') !== repUi.status) return false;
      if (repUi.date && String(r.date || '').trim() !== repUi.date) return false;
      if (repUi.company !== 'All' && String(r.company || '') !== repUi.company) return false;
      if (repUi.agent !== 'All' && String(r.agentName || '') !== repUi.agent) return false;
      if (q) {
        var hay = (r.jobId + ' ' + r.company + ' ' + r.qbInvoiceNumber + ' ' + r.notes + ' ' + r.status + ' ' + r.agentName).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function buildCompanyBreakdown(rows) {
    var map = {};
    (rows || []).forEach(function (r) {
      if (!r) return;
      var comp = r.company || 'Unspecified Company';
      if (!map[comp]) {
        map[comp] = { company: comp, total: 0, completed: 0, pending: 0, feesExt: 0 };
      }
      map[comp].total++;
      if (String(r.status || '') === 'Completed') map[comp].completed++;
      else map[comp].pending++;
      if (r.feesInExt || r.heldForJenReview || String(r.status || '').indexOf('Fees') !== -1) map[comp].feesExt++;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      return b.total - a.total || a.company.localeCompare(b.company);
    });
  }

  function getFilteredWorkflowLogs(state, wfId) {
    var q = String(repUi.search || '').trim().toLowerCase();
    var tz = state.selectedTimezone || 'America/New_York';
    return (state.workspaceLogs || []).filter(function (l) {
      if (!l || l.workflowId !== wfId) return false;
      if (repUi.status !== 'All' && String(l.status || '') !== repUi.status) return false;
      if (repUi.agent !== 'All' && String(l.employeeName || '') !== repUi.agent) return false;
      if (repUi.date) {
        var dk = Solari.Time.getDateKeyInZone(l.createdAt || Solari.Time.now(), tz);
        if (dk !== repUi.date) return false;
      }
      if (q) {
        var hay = (l.caseNumber + ' ' + l.municipality + ' ' + l.notes + ' ' + l.employeeName).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function getWorkflowShiftHours(state, wfId) {
    var now = Solari.Time.now();
    var totalMs = 0;
    (state.shifts || []).forEach(function (sh) {
      if (!sh || !Array.isArray(sh.segments)) return;
      sh.segments.forEach(function (seg) {
        if (seg && seg.projectId === wfId) {
          var end = seg.endMs || sh.clockOutMs || now;
          totalMs += Math.max(0, end - seg.startMs);
        }
      });
    });
    return Math.round((totalMs / 3600000) * 100) / 100;
  }

  function buildEmailDigest(state) {
    var sel = ensureValidSelection();
    var wfObj = sel.workflows.find(function (w) { return w.id === repUi.selectedWfId; }) || { id: 'ipermit-invoice', name: 'Invoice' };
    var client = repUi.selectedClient;
    var wfName = wfObj.name || 'Invoicing';
    var dateStamp = repUi.date || Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone || 'America/New_York');

    if (wfObj.id === 'ipermit-invoice') {
      var rows = getFilteredInvoicing(state);
      var completed = rows.filter(function (r) { return r.status === 'Completed'; }).length;
      var pending = rows.length - completed;
      var feesRows = rows.filter(function (r) { return r.feesInExt || r.heldForJenReview || String(r.status || '').indexOf('Fees') !== -1; });
      var breakdown = buildCompanyBreakdown(rows).slice(0, 10);
      var ahtRows = rows.filter(function (r) { return Number(r.handlingSec) > 0; });
      var avgAht = ahtRows.length
        ? formatMmSs(Math.round(ahtRows.reduce(function (a, b) { return a + Number(b.handlingSec); }, 0) / ahtRows.length))
        : 'N/A';

      var lines = [
        client + ' · ' + wfName + ' Client Production Report (' + dateStamp + ')',
        '============================================================',
        'Summary KPIs:',
        '- Total Invoices Processed: ' + rows.length,
        '- Completed in QBO: ' + completed + ' (' + (rows.length ? Math.round((completed / rows.length) * 100) : 0) + '%)',
        '- Pending / Follow-Up: ' + pending,
        '- Fees in External Notes (Jen Review): ' + feesRows.length,
        '- Average Handling Time (AHT): ' + avgAht,
        '',
        'Top Companies Breakdown:'
      ];
      breakdown.forEach(function (b) {
        lines.push('  • ' + b.company + ': ' + b.total + ' total (' + b.completed + ' completed, ' + b.pending + ' pending' + (b.feesExt ? ', ' + b.feesExt + ' fees in ext' : '') + ')');
      });
      if (feesRows.length) {
        lines.push('');
        lines.push('Items Flagged "fees in ext" / Held for Review (' + feesRows.length + '):');
        feesRows.slice(0, 15).forEach(function (f) {
          lines.push('  • Job #' + f.jobId + ' | ' + f.company + (f.qbInvoiceNumber ? ' | QB #' + f.qbInvoiceNumber : '') + (f.notes ? ' — ' + f.notes : ''));
        });
      }
      return lines.join('\n');
    }

    var logs = getFilteredWorkflowLogs(state, wfObj.id);
    var hours = getWorkflowShiftHours(state, wfObj.id);
    var completedLogs = logs.filter(function (l) { return l.status === 'Completed' || l.status === 'Submitted'; }).length;
    var out = [
      client + ' · ' + wfName + ' Client Production Report (' + dateStamp + ')',
      '============================================================',
      '- Total Production Items Logged: ' + logs.length,
      '- Completed / Submitted: ' + completedLogs,
      '- Logged Agent Workflow Hours: ' + hours.toFixed(2) + 'h',
      '',
      'Recent Completed Items:'
    ];
    logs.slice(0, 20).forEach(function (l) {
      out.push('  • ' + l.caseNumber + (l.municipality ? ' (' + l.municipality + ')' : '') + ' — ' + l.status + ' by ' + l.employeeName + (l.notes ? ' [' + l.notes + ']' : ''));
    });
    return out.join('\n');
  }

  function getExportDataset(state) {
    var sel = ensureValidSelection();
    var wfObj = sel.workflows.find(function (w) { return w.id === repUi.selectedWfId; }) || { id: 'ipermit-invoice', name: 'Invoicing' };
    if (wfObj.id === 'ipermit-invoice') {
      var rows = getFilteredInvoicing(state);
      return {
        client: repUi.selectedClient,
        workflow: wfObj.name || 'Invoicing',
        headers: ['Job ID', 'Date', 'Company', 'QB Invoice #', 'Status', 'Fees in Ext', 'Held for Jen Review', 'Handling Time', 'Agent', 'Notes'],
        rows: rows.map(function (r) {
          return [
            r.jobId || '',
            r.date || '',
            r.company || '',
            r.qbInvoiceNumber || '',
            r.status || '',
            r.feesInExt ? 'Yes' : 'No',
            r.heldForJenReview ? 'Yes' : 'No',
            Number(r.handlingSec) > 0 ? formatMmSs(r.handlingSec) : '',
            r.agentName || '',
            r.notes || ''
          ];
        })
      };
    }
    var logs = getFilteredWorkflowLogs(state, wfObj.id);
    var tz = state.selectedTimezone || 'America/New_York';
    return {
      client: repUi.selectedClient,
      workflow: wfObj.name || wfObj.id,
      headers: ['Reference #', 'Account / Municipality', 'Date', 'Agent', 'Disposition', 'Notes'],
      rows: logs.map(function (l) {
        return [
          l.caseNumber || '',
          l.municipality || '',
          Solari.Time.getDateKeyInZone(l.createdAt || Solari.Time.now(), tz),
          l.employeeName || '',
          l.status || '',
          l.notes || ''
        ];
      })
    };
  }

  function openClientReportPdfWindow(state) {
    var ds = getExportDataset(state);
    var tableHead = ds.headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('');
    var tableRows = ds.rows.slice(0, 250).map(function (row) {
      return '<tr>' + row.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
    }).join('');
    var w = global.open('', '_blank', 'width=1024,height=780');
    if (!w) return false;
    w.document.open();
    w.document.write(
      '<!DOCTYPE html><html><head><title>' + esc(ds.client + ' - ' + ds.workflow) + ' Client Report</title>' +
      '<style>body{font-family:Inter,Arial,sans-serif;padding:24px;color:#0f172a;}h1{margin:0 0 4px;font-size:20px;}p{margin:0 0 16px;color:#475569;font-size:13px;}' +
      'table{width:100%;border-collapse:collapse;font-size:12px;}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}th{background:#f1f5f9;font-weight:700;}</style></head><body>' +
      '<h1>Solari Staffing — Client Production Report</h1>' +
      '<p>Client: <strong>' + esc(ds.client) + '</strong> · Workflow: <strong>' + esc(ds.workflow) + '</strong> · Total Records: <strong>' + ds.rows.length + '</strong></p>' +
      '<table><thead><tr>' + tableHead + '</tr></thead><tbody>' + (tableRows || '<tr><td colspan="' + ds.headers.length + '">No matching records.</td></tr>') + '</tbody></table>' +
      '<script>window.onload=function(){window.print();};</script></body></html>'
    );
    w.document.close();
    return true;
  }

  function renderInvoicingClientReport(state, wfObj) {
    var allInv = state.invoicingTracker || [];
    var filtered = getFilteredInvoicing(state);
    var companies = {};
    var dates = {};
    var agents = {};
    allInv.forEach(function (r) {
      if (!r) return;
      if (r.company) companies[r.company] = true;
      if (r.date) dates[r.date] = true;
      if (r.agentName) agents[r.agentName] = true;
    });

    var completedCnt = 0;
    var pendingCnt = 0;
    var feesCnt = 0;
    var ahtSum = 0;
    var ahtCnt = 0;
    filtered.forEach(function (r) {
      if (String(r.status || '') === 'Completed') completedCnt++;
      else pendingCnt++;
      if (r.feesInExt || r.heldForJenReview || String(r.status || '').indexOf('Fees') !== -1) feesCnt++;
      if (Number(r.handlingSec) > 0) {
        ahtSum += Number(r.handlingSec);
        ahtCnt++;
      }
    });
    var breakdown = buildCompanyBreakdown(filtered);
    var avgAht = ahtCnt ? formatMmSs(Math.round(ahtSum / ahtCnt)) : '—';

    var dateOpts = Object.keys(dates).sort().reverse().map(function (d) {
      return '<option value="' + esc(d) + '"' + (repUi.date === d ? ' selected' : '') + '>' + esc(d) + '</option>';
    }).join('');
    var compOpts = Object.keys(companies).sort().map(function (c) {
      return '<option value="' + esc(c) + '"' + (repUi.company === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var agentOpts = Object.keys(agents).sort().map(function (a) {
      return '<option value="' + esc(a) + '"' + (repUi.agent === a ? ' selected' : '') + '>' + esc(a) + '</option>';
    }).join('');

    var breakdownRows = breakdown.map(function (b) {
      var pct = b.total ? Math.round((b.completed / b.total) * 100) : 0;
      return '<tr>' +
        '<td><strong>' + esc(b.company) + '</strong></td>' +
        '<td class="tabular">' + b.total + '</td>' +
        '<td class="tabular" style="color:var(--emerald);">' + b.completed + '</td>' +
        '<td class="tabular" style="color:var(--amber);">' + b.pending + '</td>' +
        '<td class="tabular">' + (b.feesExt ? '<span class="status-pill status-late">' + b.feesExt + ' flagged</span>' : '0') + '</td>' +
        '<td class="tabular">' + pct + '%</td>' +
      '</tr>';
    }).join('');

    var detailRows = filtered.slice(0, 100).map(function (r) {
      var st = r.status || 'Pending';
      var stCls = st === 'Completed' ? 'status-in' : (st.indexOf('Fees') !== -1 || st === 'On Hold' ? 'status-late' : 'status-break');
      var flags = [];
      if (r.feesInExt) flags.push('<span class="status-pill status-late" style="font-size:10.5px;">fees in ext</span>');
      if (r.heldForJenReview) flags.push('<span class="status-pill status-pto" style="font-size:10.5px;">Jen Review</span>');
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(r.jobId || '—') + '</strong></td>' +
        '<td class="tabular">' + esc(r.date || '—') + '</td>' +
        '<td><strong>' + esc(r.company || '—') + '</strong></td>' +
        '<td class="tabular">' + (r.qbInvoiceNumber ? esc(r.qbInvoiceNumber) : '<span style="color:var(--text-muted);">Pending</span>') + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(st) + '</span></td>' +
        '<td><div style="display:flex; gap:4px; flex-wrap:wrap;">' + (flags.join('') || 'Standard') + '</div></td>' +
        '<td class="tabular">' + (Number(r.handlingSec) > 0 ? formatMmSs(r.handlingSec) : '—') + '</td>' +
        '<td>' + esc(r.agentName || 'Jeneza Gallego') + '</td>' +
        '<td style="max-width:220px; font-size:12px;">' + esc(r.notes || '—') + '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="grid-4" style="margin-bottom:14px;">' +
        '<div class="card kpi-card"><div class="kpi-label">Client-Ready Invoices</div><div class="kpi-value tabular">' + filtered.length + '</div><div class="kpi-meta">' + breakdown.length + ' unique companies in filter</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Completed &amp; Saved in QBO</div><div class="kpi-value tabular" style="color:var(--emerald);">' + completedCnt + '</div><div class="kpi-meta">' + (filtered.length ? Math.round((completedCnt / filtered.length) * 100) : 0) + '% client SLA completion</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Pending / Fees in Ext Review</div><div class="kpi-value tabular" style="color:var(--amber);">' + pendingCnt + '</div><div class="kpi-meta">' + feesCnt + ' flagged Fees in External Notes</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Avg Handling Time (AHT)</div><div class="kpi-value tabular">' + esc(avgAht) + '</div><div class="kpi-meta">Live from ' + esc(wfObj.name || 'Invoicing') + ' workspace</div></div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px; padding:12px 16px;">' +
        '<div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between;">' +
          '<div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">' +
            '<input id="rep-search" class="input" type="search" value="' + esc(repUi.search) + '" placeholder="Search Job ID, QB #, Company..." style="width:200px; padding:5px 9px; font-size:12px;" />' +
            '<select id="rep-date" class="select" style="width:auto; padding:5px 8px; font-size:12px;"><option value="">All Dates</option>' + dateOpts + '</select>' +
            '<select id="rep-company" class="select" style="width:auto; max-width:220px; padding:5px 8px; font-size:12px;"><option value="All">All Companies (' + Object.keys(companies).length + ')</option>' + compOpts + '</select>' +
            '<select id="rep-status" class="select" style="width:auto; padding:5px 8px; font-size:12px;">' +
              '<option value="All"' + (repUi.status === 'All' ? ' selected' : '') + '>All Statuses</option>' +
              '<option value="Completed"' + (repUi.status === 'Completed' ? ' selected' : '') + '>Completed</option>' +
              '<option value="Pending"' + (repUi.status === 'Pending' ? ' selected' : '') + '>Pending</option>' +
              '<option value="Fees in Ext — Needs Review"' + (repUi.status === 'Fees in Ext — Needs Review' ? ' selected' : '') + '>Fees in Ext — Needs Review</option>' +
              '<option value="On Hold"' + (repUi.status === 'On Hold' ? ' selected' : '') + '>On Hold</option>' +
            '</select>' +
            '<select id="rep-agent" class="select" style="width:auto; padding:5px 8px; font-size:12px;"><option value="All">All Agents</option>' + agentOpts + '</select>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="rep-reset-filters">Reset</button>' +
          '</div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px;">' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="rep-copy-digest">✉️ Copy Client Email Digest</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-export-csv">📄 CSV</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-export-xlsx">📊 Excel (.xlsx)</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-print-pdf">🖨️ Print / PDF</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px;">' +
        '<div class="card-header"><h2 class="card-title">Company Breakdown · ' + esc(repUi.selectedClient + ' · ' + (wfObj.name || 'Invoicing')) + ' (' + breakdown.length + ' Companies)</h2></div>' +
        '<div class="table-wrap" style="max-height:280px; overflow-y:auto;">' +
          '<table>' +
            '<thead><tr><th>Company Name</th><th>Total Jobs</th><th>Completed</th><th>Pending / Review</th><th>Fees in Ext</th><th>Completion %</th></tr></thead>' +
            '<tbody>' + (breakdownRows || '<tr><td colspan="6" class="empty-state">No company data matches current filters.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Detailed Client-Facing Invoicing Log (' + filtered.length + ' Records)</h2><span style="font-size:12px; color:var(--text-muted);">Showing up to 100 rows (CSV/XLSX exports all ' + filtered.length + ')</span></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>JOB ID</th><th>Date</th><th>Company</th><th>QB Invoice #</th><th>Status</th><th>Flags</th><th>AHT</th><th>Agent</th><th>Notes</th></tr></thead>' +
            '<tbody>' + (detailRows || '<tr><td colspan="9" class="empty-state">No invoicing records found.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function renderStandardWorkflowReport(state, wfObj) {
    var logs = getFilteredWorkflowLogs(state, wfObj.id);
    var hours = getWorkflowShiftHours(state, wfObj.id);
    var completed = logs.filter(function (l) { return l.status === 'Completed' || l.status === 'Submitted'; }).length;
    var holds = logs.filter(function (l) { return l.status === 'Exception / Hold' || l.status === 'Escalated'; }).length;
    var tz = state.selectedTimezone || 'America/New_York';

    var rowsHtml = logs.map(function (l) {
      var stCls = l.status === 'Completed' || l.status === 'Submitted' ? 'status-in' : 'status-break';
      return '<tr>' +
        '<td class="tabular"><strong>' + esc(l.caseNumber) + '</strong></td>' +
        '<td>' + esc(l.municipality || '—') + '</td>' +
        '<td class="tabular">' + esc(Solari.Time.getDateKeyInZone(l.createdAt || Solari.Time.now(), tz)) + '</td>' +
        '<td>' + esc(l.employeeName) + '</td>' +
        '<td><span class="status-pill ' + stCls + '">' + esc(l.status) + '</span></td>' +
        '<td>' + esc(l.notes || '—') + '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="grid-3" style="margin-bottom:14px;">' +
        '<div class="card kpi-card"><div class="kpi-label">Client Production Items</div><div class="kpi-value tabular">' + logs.length + '</div><div class="kpi-meta">' + esc(wfObj.client + ' · ' + wfObj.name) + '</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Completed / Exceptions</div><div class="kpi-value tabular">' + completed + ' <span style="font-size:14px; color:var(--text-muted);">/ ' + holds + ' holds</span></div><div class="kpi-meta">From Agent Workspace logs</div></div>' +
        '<div class="card kpi-card"><div class="kpi-label">Tracked Workflow Hours</div><div class="kpi-value tabular">' + hours.toFixed(2) + 'h</div><div class="kpi-meta">Logged shift segments in ' + esc(wfObj.name) + '</div></div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px; padding:12px 16px;">' +
        '<div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; align-items:center;">' +
          '<input id="rep-search" class="input" type="search" value="' + esc(repUi.search) + '" placeholder="Search reference #, municipality, agent..." style="width:260px; padding:5px 9px; font-size:12px;" />' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px;">' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="rep-copy-digest">✉️ Copy Client Email Digest</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-export-csv">📄 CSV</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-export-xlsx">📊 Excel (.xlsx)</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="rep-print-pdf">🖨️ Print / PDF</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Client-Facing Activity Log · ' + esc(wfObj.client + ' · ' + wfObj.name) + ' (' + logs.length + ')</h2></div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead><tr><th>Reference #</th><th>Account / Municipality</th><th>Date</th><th>Agent</th><th>Disposition</th><th>Notes</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="6" class="empty-state">No production logs recorded yet for ' + esc(wfObj.name) + '. Log items in Agent Workspace to populate client reports.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';
  }

  function renderReporting(state) {
    var sel = ensureValidSelection();
    var clientTabsHtml = sel.clients.map(function (c) {
      var active = c === repUi.selectedClient ? ' active' : '';
      return '<button type="button" class="am-tab' + active + '" data-action="rep-select-client" data-client="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('');

    var wfTabsHtml = sel.workflows.map(function (wf) {
      var active = wf.id === repUi.selectedWfId ? ' active' : '';
      var count = wf.id === 'ipermit-invoice'
        ? (state.invoicingTracker || []).length
        : (state.workspaceLogs || []).filter(function (l) { return l.workflowId === wf.id; }).length;
      return '<button type="button" class="am-tab' + active + '" data-action="rep-select-wf" data-wf-id="' + esc(wf.id) + '">' +
        esc(wf.name) + ' <span class="tabular" style="opacity:0.75;">(' + count + ')</span>' +
      '</button>';
    }).join('');

    var currentWf = sel.workflows.find(function (w) { return w.id === repUi.selectedWfId; }) || { id: 'ipermit-invoice', client: repUi.selectedClient, name: 'Invoice' };
    var bodyHtml = currentWf.id === 'ipermit-invoice'
      ? renderInvoicingClientReport(state, currentWf)
      : renderStandardWorkflowReport(state, currentWf);

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Client Reporting · ' + esc(repUi.selectedClient) + ' / ' + esc(currentWf.name) + '</h1>' +
          '<p class="page-subtitle">Client-facing production reporting organized per Client and per Workflow — live synced from Agent Workspace</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="agent-workspace">← Back to Agent Workspace</button>' +
        '</div>' +
      '</div>' +

      '<div style="display:flex; flex-direction:column; gap:8px; margin-bottom:16px;">' +
        '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<span class="field-label" style="margin:0; min-width:70px;">Client:</span>' +
          '<div class="am-tabs" style="margin:0; flex-wrap:wrap;">' + clientTabsHtml + '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<span class="field-label" style="margin:0; min-width:70px;">Workflow:</span>' +
          '<div class="am-tabs" style="margin:0; flex-wrap:wrap;">' + wfTabsHtml + '</div>' +
        '</div>' +
      '</div>' +

      bodyHtml;
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Reporting = {
    render: renderReporting,
    selectClient: function (client) {
      repUi.selectedClient = client;
      repUi.selectedWfId = '';
      ensureValidSelection();
    },
    selectWorkflow: function (wfId) { repUi.selectedWfId = wfId; },
    setFilter: function (key, val) { repUi[key] = val; },
    resetFilters: function () {
      repUi.search = '';
      repUi.date = '';
      repUi.company = 'All';
      repUi.status = 'All';
      repUi.agent = 'All';
    },
    buildEmailDigest: buildEmailDigest,
    getExportDataset: getExportDataset,
    openPdfPrint: openClientReportPdfWindow
  };
})(window);
