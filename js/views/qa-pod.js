/* Solari Staffing ERP — QA Pod: Automated AI QA Evaluation (Phases 1, 2 & 3) */
(function (global) {
  'use strict';

  var Solari = global.Solari = global.Solari || {};
  Solari.Views = Solari.Views || {};

  var qaUi = {
    tab: 'queue', // 'queue' | 'unaudited' | 'disputes' | 'rubrics'
    filterClient: 'All',
    filterWf: 'All',
    filterStatus: 'All',
    filterGrade: 'All',
    filterEmp: 'All',
    evaluations: [],
    loading: false,
    busyId: '',
    error: '',
    lastSyncedAt: 0,
    stats: {
      total: 0,
      avgScore: 0,
      pendingCount: 0,
      disputedCount: 0,
      coachingCount: 0,
      calibrationPct: 100
    }
  };

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isQaSup() {
    return Boolean(Solari.Store && Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp());
  }

  function wfBadgeLabel(src) {
    if (src === 'fi-standard') return 'FI Standard';
    if (src === 'ars-outbound') return 'ARS Outbound';
    if (src === 'invoicing') return 'Invoicing';
    if (src === 'permit-app') return 'Permit App';
    return 'Standard';
  }

  function gradeClass(g) {
    if (g === 'A') return 'status-in';
    if (g === 'B') return 'status-billable';
    if (g === 'C') return 'status-break';
    return 'status-late';
  }

  function statusClass(st) {
    var s = String(st || '').toLowerCase();
    if (s === 'approved' || s === 'resolved') return 'status-in';
    if (s === 'overridden') return 'status-billable';
    if (s === 'disputed') return 'status-late';
    return 'status-break';
  }

  function parseJsonObj(raw) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    try {
      var p = JSON.parse(String(raw || '{}'));
      return (p && typeof p === 'object' && !Array.isArray(p)) ? p : {};
    } catch (e) { return {}; }
  }

  function sourceTypeToWorkflowId(src) {
    if (src === 'fi-standard' || src === 'ars-outbound') return 'ipermit-final-inspection';
    if (src === 'invoicing') return 'ipermit-invoice';
    if (src === 'permit-app') return 'ipermit-permit-application';
    return '';
  }

  function parseJsonArr(raw) {
    if (Array.isArray(raw)) return raw;
    try {
      var p = JSON.parse(String(raw || '[]'));
      return Array.isArray(p) ? p : [];
    } catch (e) {
      return [];
    }
  }

  function buildUnauditedCandidates(state) {
    var evalMap = {};
    (qaUi.evaluations || []).forEach(function (ev) {
      if (ev && ev.log_id) evalMap[ev.source_type + ':' + ev.log_id] = true;
    });
    var list = [];
    (state.workspaceLogs || []).slice(0, 60).forEach(function (l) {
      if (!l || !l.id) return;
      var st = l.workflowId === 'ipermit-final-inspection'
        ? 'fi-standard'
        : (l.workflowId === 'ipermit-permit-application' ? 'permit-app' : 'standard');
      if (evalMap[st + ':' + l.id]) return;
      list.push({
        sourceType: st,
        recordId: l.id,
        refLabel: '#' + (l.jobNumber || l.caseNumber || l.id),
        employeeId: l.employeeId || '',
        employeeName: l.employeeName || '',
        dateKey: l.lockedDate || (l.createdAt ? new Date(l.createdAt).toISOString().slice(0, 10) : ''),
        disposition: l.disposition || l.status || 'Completed',
        snippet: String(l.summaryNotes || l.notes || l.address || '').slice(0, 110),
        rawRecord: l
      });
    });
    (state.invoicingTracker || []).slice(0, 40).forEach(function (r) {
      if (!r || !r.id) return;
      if (evalMap['invoicing:' + r.id]) return;
      list.push({
        sourceType: 'invoicing',
        recordId: r.id,
        refLabel: 'INV #' + (r.jobId || r.qbInvoiceNumber || r.id),
        employeeId: r.agentId || '',
        employeeName: r.agentName || '',
        dateKey: r.date || '',
        disposition: r.status || 'Invoiced',
        snippet: String((r.company || '') + ' · ' + (r.notes || '')).slice(0, 110),
        rawRecord: r
      });
    });
    (state.fiOutboundQueue || []).filter(function (j) {
      return j && j.id && (Number(j.numberOfCalls || 0) > 0 || Boolean(j.completedAt));
    }).slice(0, 30).forEach(function (j) {
      if (evalMap['ars-outbound:' + j.id]) return;
      list.push({
        sourceType: 'ars-outbound',
        recordId: j.id,
        refLabel: 'ARS #' + (j.jobNumber || j.id),
        employeeId: j.completedById || j.claimedById || '',
        employeeName: j.completedByName || j.claimedByName || '',
        dateKey: j.completedAt ? new Date(j.completedAt).toISOString().slice(0, 10) : '',
        disposition: j.lastDisposition || j.queueStatus || 'Worked',
        snippet: String((j.homeowner || '') + ' · Calls: ' + (j.numberOfCalls || 0) + ' · ' + (j.callNote || '')).slice(0, 110),
        rawRecord: j
      });
    });
    return list;
  }

  function renderQueueTab(state) {
    var canReview = isQaSup();
    var me = Solari.Store && Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
    var myId = me ? me.id : '';
    var empMap = {};
    var empObjMap = {};
    (state.employees || []).forEach(function (e) { if (e && e.id) { empMap[e.id] = e.name || e.id; empObjMap[e.id] = e; } });
    var wfClientMap = { 'fi-standard': 'iPermit', 'ars-outbound': 'iPermit', 'invoicing': 'iPermit', 'permit-app': 'iPermit', 'standard': 'All' };
    var clientsSet = {};
    (state.employees || []).forEach(function (e) {
      if (e && String(e.status || 'Active').toLowerCase() === 'active' && e.assignedClient && String(e.assignedClient).toLowerCase() !== 'all') {
        clientsSet[String(e.assignedClient).trim()] = true;
      }
    });
    clientsSet['iPermit'] = true;
    var clientList = Object.keys(clientsSet).sort();
    if (qaUi.filterClient !== 'All' && !clientsSet[qaUi.filterClient]) qaUi.filterClient = 'All';

    var wfChoices = [
      { id: 'fi-standard', label: 'FI Standard', client: 'iPermit' },
      { id: 'ars-outbound', label: 'ARS Outbound', client: 'iPermit' },
      { id: 'invoicing', label: 'Invoicing', client: 'iPermit' },
      { id: 'permit-app', label: 'Permit Application', client: 'iPermit' },
      { id: 'standard', label: 'Standard', client: 'All' }
    ].filter(function (w) { return qaUi.filterClient === 'All' || w.client === qaUi.filterClient || w.client === 'All'; });
    if (qaUi.filterWf !== 'All' && !wfChoices.some(function (w) { return w.id === qaUi.filterWf; })) qaUi.filterWf = 'All';

    var scopedEmps = (state.employees || []).filter(function (e) {
      if (!e || String(e.status || 'Active').toLowerCase() !== 'active') return false;
      if (qaUi.filterClient !== 'All' && String(e.assignedClient || '').trim() !== qaUi.filterClient) return false;
      if (qaUi.filterWf !== 'All') {
        var reqWf = sourceTypeToWorkflowId(qaUi.filterWf);
        if (reqWf) {
          var wfs = Array.isArray(e.assignedWorkflows) ? e.assignedWorkflows : [];
          if (wfs.indexOf(reqWf) === -1) return false;
        }
      }
      return true;
    }).slice().sort(function (a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    if (qaUi.filterEmp !== 'All' && !scopedEmps.some(function (e) { return e.id === qaUi.filterEmp; })) qaUi.filterEmp = 'All';

    var empOpts = scopedEmps.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (qaUi.filterEmp === e.id ? ' selected' : '') + '>' + esc(e.name) + '</option>';
    }).join('');
    var clientOpts = clientList.map(function (c) {
      return '<option value="' + esc(c) + '"' + (qaUi.filterClient === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var wfOpts = wfChoices.map(function (w) {
      return '<option value="' + esc(w.id) + '"' + (qaUi.filterWf === w.id ? ' selected' : '') + '>' + esc(w.label) + '</option>';
    }).join('');

    var all = (qaUi.evaluations || []).filter(function (ev) {
      if (!ev) return false;
      if (!canReview && ev.employee_id && ev.employee_id !== myId) return false;
      if (qaUi.filterClient !== 'All') {
        var evEmp = empObjMap[ev.employee_id];
        var evCli = (evEmp && evEmp.assignedClient) ? String(evEmp.assignedClient).trim() : (wfClientMap[ev.source_type] || '');
        if (evCli && evCli !== qaUi.filterClient) return false;
      }
      if (qaUi.filterWf !== 'All' && ev.source_type !== qaUi.filterWf) return false;
      if (qaUi.filterStatus !== 'All' && String(ev.status || 'Pending Review') !== qaUi.filterStatus) return false;
      if (qaUi.filterGrade !== 'All' && String(ev.grade || '') !== qaUi.filterGrade) return false;
      if (qaUi.filterEmp !== 'All' && String(ev.employee_id || '') !== qaUi.filterEmp) return false;
      return true;
    });

    var rowsHtml = all.map(function (ev) {
      var defects = parseJsonArr(ev.defects_json);
      var critCnt = defects.filter(function (d) { return d && d.severity === 'critical'; }).length;
      var majCnt = defects.filter(function (d) { return d && d.severity === 'major'; }).length;
      var minCnt = defects.filter(function (d) { return d && d.severity === 'minor'; }).length;
      var defectBadges = [];
      if (critCnt) defectBadges.push('<span class="status-pill status-late" style="font-size:10px; padding:1px 6px;">' + critCnt + ' Crit</span>');
      if (majCnt) defectBadges.push('<span class="status-pill status-break" style="font-size:10px; padding:1px 6px;">' + majCnt + ' Maj</span>');
      if (minCnt) defectBadges.push('<span class="status-pill status-out" style="font-size:10px; padding:1px 6px;">' + minCnt + ' Min</span>');
      if (!defectBadges.length) defectBadges.push('<span class="status-pill status-in" style="font-size:10px; padding:1px 6px;">Clean</span>');
      if (ev.evidence_blob_id) defectBadges.push('<span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;">📎 Proof</span>');
      var effScore = ev.reviewer_score != null ? Number(ev.reviewer_score) : Number(ev.final_score || 0);
      var empName = ev.employee_name || empMap[ev.employee_id] || ev.employee_id || '—';

      return '<tr>' +
        '<td style="white-space:nowrap;"><strong>' + esc(ev.ref_label || ev.log_id) + '</strong><div class="muted" style="font-size:10.5px;">' + esc(wfBadgeLabel(ev.source_type)) + ' · ' + esc(String(ev.created_at || '').slice(0, 10)) + '</div></td>' +
        '<td><strong>' + esc(empName) + '</strong><div class="muted" style="font-size:10.5px;">' + (ev.used_gemini ? ('🤖 ' + esc(ev.model_name || 'gemini-2.5-flash')) : '⚙️ Rule Engine') + '</div></td>' +
        '<td class="tabular" style="font-size:11.5px;">Rule: <strong>' + Number(ev.rule_score || 0) + '</strong> · AI: <strong>' + (ev.ai_score != null ? Number(ev.ai_score) : '—') + '</strong></td>' +
        '<td class="tabular" style="text-align:center;"><strong style="font-size:15px;">' + effScore + '</strong> <span class="status-pill ' + gradeClass(ev.grade) + '" style="font-size:10.5px; padding:1px 6px;">' + esc(ev.grade || '—') + '</span>' + (ev.reviewer_score != null ? '<div class="muted" style="font-size:9.5px;">Human Override</div>' : '') + '</td>' +
        '<td><div style="display:flex; gap:4px; flex-wrap:wrap;">' + defectBadges.join('') + '</div></td>' +
        '<td><span class="status-pill ' + statusClass(ev.status) + '" style="font-size:10.5px;">' + esc(ev.status || 'Pending Review') + '</span>' + (ev.coaching_sent_at ? '<div class="muted" style="font-size:9.5px; margin-top:2px;">💬 Coached</div>' : '') + '</td>' +
        '<td style="text-align:right; white-space:nowrap;">' +
          '<div style="display:flex; gap:4px; justify-content:flex-end; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="qapod-inspect" data-eval-id="' + esc(ev.id) + '">🔍 Inspect</button>' +
            (canReview && ev.status === 'Pending Review' ? '<button type="button" class="btn btn-emerald btn-xs" data-action="qapod-quick-approve" data-eval-id="' + esc(ev.id) + '">✓ Approve</button>' : '') +
            (canReview ? '<button type="button" class="btn btn-primary btn-xs" data-action="qapod-open-coach" data-eval-id="' + esc(ev.id) + '">💬 Coach</button>' : '') +
            (!canReview && ev.status !== 'Disputed' ? '<button type="button" class="btn btn-ghost btn-xs" style="color:#b45309;" data-action="qapod-open-dispute" data-eval-id="' + esc(ev.id) + '">🚩 Dispute</button>' : '') +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');

    return '<div class="card dash-filter-bar" style="margin-bottom:12px;">' +
      (canReview ? '<label>Client <select id="qapod-filter-client" class="select"><option value="All">All Clients</option>' + clientOpts + '</select></label>' : '') +
      '<label>Workflow <select id="qapod-filter-wf" class="select"><option value="All">All Workflows</option>' + wfOpts + '</select></label>' +
      '<label>Status <select id="qapod-filter-status" class="select">' +
        '<option value="All">All Statuses</option>' +
        '<option value="Pending Review"' + (qaUi.filterStatus === 'Pending Review' ? ' selected' : '') + '>Pending Review</option>' +
        '<option value="Approved"' + (qaUi.filterStatus === 'Approved' ? ' selected' : '') + '>Approved</option>' +
        '<option value="Overridden"' + (qaUi.filterStatus === 'Overridden' ? ' selected' : '') + '>Overridden</option>' +
        '<option value="Disputed"' + (qaUi.filterStatus === 'Disputed' ? ' selected' : '') + '>Disputed</option>' +
        '<option value="Resolved"' + (qaUi.filterStatus === 'Resolved' ? ' selected' : '') + '>Resolved</option>' +
      '</select></label>' +
      '<label>Grade <select id="qapod-filter-grade" class="select">' +
        '<option value="All">All Grades</option>' +
        ['A', 'B', 'C', 'F'].map(function (g) {
          return '<option value="' + g + '"' + (qaUi.filterGrade === g ? ' selected' : '') + '>Grade ' + g + '</option>';
        }).join('') +
      '</select></label>' +
      (canReview ? '<label>Agent <select id="qapod-filter-emp" class="select"><option value="All">All Agents</option>' + empOpts + '</select></label>' : '') +
    '</div>' +
    '<div class="card" style="margin:0;">' +
      '<div class="card-header"><h2 class="card-title" style="margin:0;">AI QA Review Queue (' + all.length + ')</h2><span class="muted" style="font-size:11.5px;">' + (qaUi.loading ? 'Syncing D1 qa_evaluations…' : 'Rule Engine + Gemini 2.5 Flash + Human-in-the-Loop') + '</span></div>' +
      '<div class="table-wrap"><table><thead><tr><th>Record</th><th>Agent &amp; Engine</th><th>Rule / AI</th><th style="text-align:center;">Final Score</th><th>Defects</th><th>Status</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="7" class="empty-state" style="padding:26px;">No AI QA evaluations found yet. Use <strong>⚡ Run AI Audit Batch</strong> or open <strong>🎯 Unaudited Logs</strong> to evaluate records.</td></tr>') +
      '</tbody></table></div>' +
    '</div>';
  }

  function renderUnauditedTab(state) {
    if (!isQaSup()) {
      return '<div class="card"><div class="empty-state">Unaudited batch auditing is restricted to QA, Supervisor, and above.</div></div>';
    }
    var cands = buildUnauditedCandidates(state).slice(0, 60);
    var rows = cands.map(function (c) {
      var busy = qaUi.busyId === c.recordId;
      return '<tr>' +
        '<td style="white-space:nowrap;"><strong>' + esc(c.refLabel) + '</strong><div class="muted" style="font-size:10.5px;">' + esc(wfBadgeLabel(c.sourceType)) + ' · ' + esc(c.dateKey || '—') + '</div></td>' +
        '<td>' + esc(c.employeeName || c.employeeId || '—') + '</td>' +
        '<td><span class="status-pill status-out" style="font-size:10.5px;">' + esc(c.disposition) + '</span></td>' +
        '<td style="max-width:300px; font-size:11.5px;" class="muted">' + esc(c.snippet || '—') + '</td>' +
        '<td style="text-align:right; white-space:nowrap;">' +
          '<div style="display:flex; gap:5px; justify-content:flex-end; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="qapod-eval-one" data-source-type="' + esc(c.sourceType) + '" data-record-id="' + esc(c.recordId) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? '⏳ Auditing…' : '🤖 AI Evaluate') + '</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="qapod-open-multimodal" data-source-type="' + esc(c.sourceType) + '" data-record-id="' + esc(c.recordId) + '" data-ref-label="' + esc(c.refLabel) + '">📎 Proof + Audit</button>' +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');
    return '<div class="card" style="margin:0;">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
        '<div><h2 class="card-title" style="margin:0;">Unaudited Delivery Logs (' + cands.length + ')</h2><div class="muted" style="font-size:11.5px;">Run single-record, batch, or Phase 3 multimodal (R2 screenshot/PDF) Gemini 2.5 Flash accuracy audits.</div></div>' +
        '<button type="button" class="btn btn-emerald btn-sm" data-action="qapod-run-batch">⚡ Audit Top 10 Unaudited</button>' +
      '</div>' +
      '<div class="table-wrap"><table><thead><tr><th>Record</th><th>Agent</th><th>Disposition / Status</th><th>Preview</th><th style="text-align:right;">Audit</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="5" class="empty-state" style="padding:26px;">All recent logs have been evaluated! 🎉</td></tr>') +
      '</tbody></table></div>' +
    '</div>';
  }

  function renderDisputesTab(state) {
    var canReview = isQaSup();
    var me = Solari.Store && Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
    var myId = me ? me.id : '';
    var disputed = (qaUi.evaluations || []).filter(function (ev) {
      return ev && (ev.status === 'Disputed' || ev.dispute_reason) && (canReview || ev.employee_id === myId);
    });
    var coached = (qaUi.evaluations || []).filter(function (ev) {
      return ev && ev.coaching_sent_at && (canReview || ev.employee_id === myId);
    });

    var dRows = disputed.map(function (ev) {
      return '<tr>' +
        '<td><strong>' + esc(ev.ref_label || ev.log_id) + '</strong><div class="muted" style="font-size:10.5px;">' + esc(wfBadgeLabel(ev.source_type)) + '</div></td>' +
        '<td>' + esc(ev.employee_name || ev.employee_id) + '</td>' +
        '<td class="tabular"><strong>' + (ev.reviewer_score != null ? ev.reviewer_score : ev.final_score) + '</strong> (' + esc(ev.grade) + ')</td>' +
        '<td style="max-width:260px; font-size:12px;">' + esc(ev.dispute_reason || '—') + '</td>' +
        '<td><span class="status-pill ' + statusClass(ev.status) + '" style="font-size:10.5px;">' + esc(ev.status) + '</span></td>' +
        '<td style="text-align:right;"><button type="button" class="btn btn-primary btn-xs" data-action="qapod-inspect" data-eval-id="' + esc(ev.id) + '">' + (canReview ? 'Resolve / Override' : 'View') + '</button></td>' +
      '</tr>';
    }).join('');

    var cRows = coached.map(function (ev) {
      return '<tr>' +
        '<td><strong>' + esc(ev.ref_label || ev.log_id) + '</strong></td>' +
        '<td>' + esc(ev.employee_name || ev.employee_id) + '</td>' +
        '<td class="tabular">' + esc(String(ev.coaching_sent_at || '').slice(0, 16).replace('T', ' ')) + '</td>' +
        '<td style="font-size:12px; max-width:340px;">' + esc(ev.coaching_note || 'Coaching DM dispatched via Rocket.Chat') + '</td>' +
      '</tr>';
    }).join('');

    return '<div style="display:flex; flex-direction:column; gap:14px;">' +
      '<div class="card" style="margin:0;">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">🚩 Agent Disputes (' + disputed.length + ')</h2></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Record</th><th>Agent</th><th>Score</th><th>Dispute Reason</th><th>Status</th><th></th></tr></thead><tbody>' +
          (dRows || '<tr><td colspan="6" class="empty-state">No disputed QA evaluations.</td></tr>') +
        '</tbody></table></div>' +
      '</div>' +
      '<div class="card" style="margin:0;">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">💬 Coaching DMs Dispatched via Rocket.Chat (' + coached.length + ')</h2></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Record</th><th>Agent</th><th>Sent At</th><th>Message Preview</th></tr></thead><tbody>' +
          (cRows || '<tr><td colspan="4" class="empty-state">No coaching DMs sent yet.</td></tr>') +
        '</tbody></table></div>' +
      '</div>' +
    '</div>';
  }

  function renderRubricsTab() {
    var rubrics = [
      { wf: 'Final Inspection — Standard', phase: 'Phase 1–3 (Process + Live Airtable)', det: 'Status Tagging (e.g. Scheduled vs Hold/Undecided contradiction, missing date, linked Correction Requests); Live Airtable Data (unknown contractor code, contractor ladder rule mismatch, city portal vs phone channel mismatch, missed Hot Tip / MUST DO); SOP Template ([PLACEHOLDER] tokens, ambiguous ladder wording).', ai: 'Gemini 2.5 Flash receives the matched Airtable City & Contractor records + SOP checklist and outputs 4 process pillars: Status Tagging, Airtable Data, SOP / Process, and Documentation.' },
      { wf: 'Final Inspection — ARS Outbound', phase: 'Phase 3 (Expanded Workflows)', det: 'Disposition logged with 0 calls; missing call note or homeowner; missing scheduled date on Scheduled status; Mail Certified Letter escalation check.', ai: 'Gemini 2.5 Flash evaluates call note completeness (attempt #, next step, escalation accuracy) and homeowner outcome alignment.' },
      { wf: 'Invoicing (iPermit · Invoice)', phase: 'Phase 3 (Multimodal + Expanded)', det: 'Missing QB Invoice # on Invoiced status; missing Company or Job ID; Fees in Ext flag inconsistency; Zoho price / QBO email checklist.', ai: 'Gemini 2.5 Flash checks invoice notes clarity and (when proof screenshot/PDF is attached via R2) verifies scope/amount accuracy.' },
      { wf: 'Permit Application', phase: 'Phase 3 (Multimodal + Expanded)', det: 'Missing Case/Job ID or Municipality; missing notes; missing required status confirmation.', ai: 'Gemini 2.5 Flash evaluates scope wording, attachment/proof screenshot accuracy, and readiness checklist quality.' }
    ];
    return '<div style="display:flex; flex-direction:column; gap:14px;">' +
      '<div class="card" style="margin:0; border-left:4px solid #10b981;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
          '<div><strong style="font-size:14px;">✓ All 3 AI QA Evaluation Phases Active in QA</strong>' +
          '<div class="muted" style="font-size:12px; margin-top:3px;"><strong>Phase 1:</strong> Async Shadow-Mode auto-audit runs silently on new saved logs via <code>ctx.waitUntil</code> (zero agent slowdown). · <strong>Phase 2:</strong> QA Review Queue, Human Override, Disputes &amp; Rocket.Chat Coaching DMs. · <strong>Phase 3:</strong> Multimodal R2 proof inspection + cross-workflow rubrics (ARS Outbound, Invoicing, Permit App).</div></div>' +
          '<span class="status-pill status-in">Calibration: ' + qaUi.stats.calibrationPct + '%</span>' +
        '</div>' +
      '</div>' +
      '<div class="grid-2" style="gap:14px;">' +
        rubrics.map(function (r) {
          return '<div class="card" style="margin:0;">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;"><strong>' + esc(r.wf) + '</strong><span class="status-pill status-billable" style="font-size:10px;">' + esc(r.phase) + '</span></div>' +
            '<div style="font-size:12px; margin-bottom:6px;"><strong>⚙️ Deterministic Rules (40%):</strong> <span class="muted">' + esc(r.det) + '</span></div>' +
            '<div style="font-size:12px;"><strong>🤖 Gemini 2.5 Flash Rubric (60%):</strong> <span class="muted">' + esc(r.ai) + '</span></div>' +
          '</div>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function render(state) {
    var st = qaUi.stats;
    var activeTab = qaUi.tab || 'queue';
    var canReview = isQaSup();
    var unauditedCnt = canReview ? buildUnauditedCandidates(state).length : 0;

    return '<div class="hc-shell">' +
      '<div class="hc-header">' +
        '<div>' +
          '<h1 class="hc-title"><span class="hc-head-ico">🛡️</span>QA Pod · Automated AI QA Evaluation <span class="status-pill status-billable" style="font-size:10.5px; vertical-align:middle;">Phases 1–3 Live (QA)</span></h1>' +
          '<p class="hc-subtitle">Deterministic Rule Engine + <strong>Gemini 2.5 Flash</strong> multimodal accuracy auditing · Feeds directly into <strong>Agent Scorecard → Quality (30%)</strong>.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          (canReview ? '<button type="button" class="btn btn-emerald btn-sm" data-action="qapod-run-batch">⚡ Run AI Audit Batch</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="qapod-export-csv">📤 Export CSV</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="qapod-refresh">↻ Refresh</button>' +
        '</div>' +
      '</div>' +
      '<div class="hc-kpi-grid">' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-blue">🤖</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + st.total + '</div><div class="hc-kpi-lbl">TOTAL EVALUATED</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon ' + (st.avgScore >= 85 ? 'is-green' : 'is-red') + '">🎯</div><div class="hc-kpi-body"><div class="hc-kpi-val ' + (st.avgScore >= 85 ? 'is-green' : 'is-red') + ' tabular">' + st.avgScore + '%</div><div class="hc-kpi-lbl">AVG QA ACCURACY</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-red">⏳</div><div class="hc-kpi-body"><div class="hc-kpi-val tabular">' + st.pendingCount + ' <span style="font-size:13px; color:var(--text-muted);">/ ' + st.disputedCount + ' disp</span></div><div class="hc-kpi-lbl">PENDING / DISPUTES</div></div></div>' +
        '<div class="card hc-kpi-card"><div class="hc-kpi-icon is-green">📏</div><div class="hc-kpi-body"><div class="hc-kpi-val is-green tabular">' + st.calibrationPct + '%</div><div class="hc-kpi-lbl">AI ↔ HUMAN CALIBRATION</div></div></div>' +
      '</div>' +
      '<div class="hc-tabs am-tabs">' +
        '<button type="button" class="am-tab' + (activeTab === 'queue' ? ' active' : '') + '" data-action="qapod-tab" data-tab="queue">📋 AI Review Queue (' + (qaUi.evaluations || []).length + ')</button>' +
        (canReview ? '<button type="button" class="am-tab' + (activeTab === 'unaudited' ? ' active' : '') + '" data-action="qapod-tab" data-tab="unaudited">🎯 Unaudited Logs (' + unauditedCnt + ')</button>' : '') +
        '<button type="button" class="am-tab' + (activeTab === 'disputes' ? ' active' : '') + '" data-action="qapod-tab" data-tab="disputes">🚩 Disputes &amp; Coaching (' + st.disputedCount + ')</button>' +
        '<button type="button" class="am-tab' + (activeTab === 'rubrics' ? ' active' : '') + '" data-action="qapod-tab" data-tab="rubrics">📐 Rubrics &amp; Shadow Mode</button>' +
      '</div>' +
      (qaUi.error ? '<div class="card" style="margin:0; border-color:#ef4444; color:#b91c1c; font-size:12.5px;">⚠ ' + esc(qaUi.error) + '</div>' : '') +
      (activeTab === 'unaudited'
        ? renderUnauditedTab(state)
        : (activeTab === 'disputes'
            ? renderDisputesTab(state)
            : (activeTab === 'rubrics' ? renderRubricsTab() : renderQueueTab(state)))) +
    '</div>';
  }

  function openEvalDetailModal(evalId) {
    var ev = (qaUi.evaluations || []).find(function (x) { return x && x.id === evalId; });
    if (!ev) return;
    var canReview = isQaSup();
    var defects = parseJsonArr(ev.defects_json);
    var strengths = parseJsonArr(ev.strengths_json);
    var effScore = ev.reviewer_score != null ? Number(ev.reviewer_score) : Number(ev.final_score || 0);

    var pb = parseJsonObj(ev.process_breakdown_json);
    var atCtx = parseJsonObj(ev.airtable_context_json);
    var hasBreakdown = pb && (pb.statusAccuracy != null || pb.airtableAccuracy != null || pb.sopCompliance != null || pb.documentationQuality != null);
    var breakdownHtml = hasBreakdown
      ? '<div class="grid-4" style="gap:8px;">' +
          [
            { k: 'statusAccuracy', lbl: 'Status Tagging' },
            { k: 'airtableAccuracy', lbl: 'Airtable Data' },
            { k: 'sopCompliance', lbl: 'SOP / Process' },
            { k: 'documentationQuality', lbl: 'Documentation' }
          ].map(function (p) {
            var val = pb[p.k] != null ? Number(pb[p.k]) : 100;
            var col = val >= 90 ? '#10b981' : (val >= 75 ? '#f59e0b' : '#ef4444');
            return '<div class="card" style="margin:0; padding:8px 10px;">' +
              '<div style="display:flex; justify-content:space-between; font-size:10.5px; font-weight:700;"><span>' + esc(p.lbl) + '</span><span class="tabular" style="color:' + col + ';">' + val + '%</span></div>' +
              '<div style="height:6px; border-radius:999px; background:var(--surface-subtle); overflow:hidden; margin-top:5px;"><div style="width:' + Math.max(0, Math.min(100, val)) + '%; height:100%; background:' + col + ';"></div></div>' +
            '</div>';
          }).join('') +
        '</div>'
      : '';
    var airtableCardHtml = (atCtx && (atCtx.matchedCity || atCtx.matchedContractor || atCtx.linkedCorrection || atCtx.airtableChecked))
      ? '<div class="card" style="margin:0; padding:10px 12px; border-left:3px solid #2563eb;">' +
          '<strong>🔗 Live Airtable Source-of-Truth Match</strong>' +
          '<div style="display:flex; flex-direction:column; gap:4px; font-size:11.5px; margin-top:6px;">' +
            (atCtx.matchedCity
              ? '<div><strong>City:</strong> ' + esc(atCtx.matchedCity.city || '') + ' · Channel: <code>' + esc(atCtx.matchedCity.channel || 'portal') + '</code>' + (atCtx.matchedCity.scheduleBy ? ' · By: ' + esc(atCtx.matchedCity.scheduleBy) : '') + (atCtx.matchedCity.mustDo ? ' · <span style="color:#b45309;">MUST DO: ' + esc(String(atCtx.matchedCity.mustDo).slice(0, 120)) + '</span>' : '') + '</div>'
              : '<div class="muted"><strong>City:</strong> No matching city row in Airtable cache.</div>') +
            (atCtx.matchedContractor
              ? '<div><strong>Contractor:</strong> ' + esc(atCtx.matchedContractor.contractor || '') + ' · Provide Ladder: <code>' + esc(atCtx.matchedContractor.provideLadder || 'N/A') + '</code>' + (atCtx.matchedContractor.onsiteAvailability ? ' · Onsite: ' + esc(atCtx.matchedContractor.onsiteAvailability) : '') + (atCtx.matchedContractor.hotTip ? ' · <span style="color:#b91c1c;">Tip: ' + esc(String(atCtx.matchedContractor.hotTip).slice(0, 120)) + '</span>' : '') + '</div>'
              : '') +
            (atCtx.linkedCorrection
              ? '<div style="color:#b91c1c;"><strong>⚠ Correction Request Found:</strong> ' + esc(atCtx.linkedCorrection.refLabel || '') + ' — ' + esc(atCtx.linkedCorrection.reason || '') + '</div>'
              : '') +
          '</div>' +
        '</div>'
      : '';
    var defectsHtml = defects.length
      ? defects.map(function (d) {
          var cls = d.severity === 'critical' ? 'status-late' : (d.severity === 'major' ? 'status-break' : 'status-out');
          return '<div style="display:flex; gap:8px; align-items:flex-start; padding:6px 8px; border:1px solid var(--border); border-radius:6px; font-size:12px;">' +
            '<span class="status-pill ' + cls + '" style="font-size:9.5px; text-transform:uppercase; flex-shrink:0;">' + esc(d.severity || 'minor') + '</span>' +
            '<div style="flex:1;"><strong>' + esc(d.code || d.rule || 'Check') + '</strong>' + (d.category ? ' <span class="status-pill status-out" style="font-size:9.5px; padding:0 5px;">' + esc(d.category) + '</span>' : '') + ' <span class="muted">(' + esc(d.source || 'rule') + ')</span><div>' + esc(d.message || '') + '</div>' +
              ((d.expected || d.actual) ? '<div style="font-size:11px; margin-top:3px; color:var(--text-muted);">' + (d.expected ? '<span><strong>Expected:</strong> ' + esc(d.expected) + '</span> ' : '') + (d.actual ? '<span><strong>Actual:</strong> ' + esc(d.actual) + '</span>' : '') + '</div>' : '') +
            '</div>' +
          '</div>';
        }).join('')
      : '<div class="muted" style="font-size:12px;">✓ No process or Airtable accuracy defects detected.</div>';

    var html = '<div style="display:flex; flex-direction:column; gap:12px;">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border);">' +
        '<div><strong style="font-size:15px;">' + esc(ev.ref_label || ev.log_id) + '</strong> <span class="status-pill status-out" style="font-size:10px;">' + esc(wfBadgeLabel(ev.source_type)) + '</span>' +
        '<div class="muted" style="font-size:11.5px;">Agent: <strong>' + esc(ev.employee_name || ev.employee_id) + '</strong> · Engine: ' + (ev.used_gemini ? ('🤖 ' + esc(ev.model_name || 'gemini-2.5-flash')) : '⚙️ Deterministic Rule Engine') + (ev.evidence_blob_id ? ' · 📎 R2 Proof Attached' : '') + '</div></div>' +
        '<div style="display:flex; align-items:center; gap:8px;"><strong class="tabular" style="font-size:26px;">' + effScore + '</strong><span class="status-pill ' + gradeClass(ev.grade) + '">Grade ' + esc(ev.grade) + '</span></div>' +
      '</div>' +
      '<div class="grid-3" style="gap:8px;">' +
        '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">Rule Engine (40%)</div><div class="kpi-value tabular" style="font-size:18px;">' + Number(ev.rule_score || 0) + '%</div></div>' +
        '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">Gemini AI Score (60%)</div><div class="kpi-value tabular" style="font-size:18px;">' + (ev.ai_score != null ? (Number(ev.ai_score) + '%') : 'N/A') + '</div></div>' +
        '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">Status</div><div style="margin-top:4px;"><span class="status-pill ' + statusClass(ev.status) + '">' + esc(ev.status || 'Pending Review') + '</span></div></div>' +
      '</div>' +
      breakdownHtml +
      airtableCardHtml +
      '<div class="card" style="margin:0; padding:10px 12px;"><strong>AI QA Summary</strong><div style="font-size:12.5px; margin-top:4px;">' + esc(ev.ai_summary || 'Evaluated by deterministic rule engine.') + '</div></div>' +
      '<div class="card" style="margin:0; padding:10px 12px;"><strong>Defects Found (' + defects.length + ')</strong><div style="display:flex; flex-direction:column; gap:6px; margin-top:6px;">' + defectsHtml + '</div></div>' +
      (strengths.length ? '<div class="card" style="margin:0; padding:10px 12px;"><strong>✓ Strengths</strong><ul style="margin:4px 0 0 18px; font-size:12px;">' + strengths.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>' : '') +
      (ev.dispute_reason ? '<div class="card" style="margin:0; padding:10px 12px; border-color:#f59e0b;"><strong>🚩 Agent Dispute Reason</strong><div style="font-size:12px; margin-top:4px;">' + esc(ev.dispute_reason) + '</div></div>' : '') +
      (canReview
        ? '<form id="form-qapod-review" style="display:flex; flex-direction:column; gap:8px; padding:10px 12px; border:1px solid var(--border); border-radius:8px;">' +
            '<strong>Human QA Review / Override</strong>' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label">Override Score (0–100)</label><input id="qapod-rev-score" type="number" min="0" max="100" class="input tabular" value="' + esc(effScore) + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label">Decision</label><select id="qapod-rev-decision" class="select">' +
                '<option value="Approved">Approved (Accept Score)</option>' +
                '<option value="Overridden">Overridden (Human Score)</option>' +
                '<option value="Resolved">Resolved (Dispute Closed)</option>' +
              '</select></div>' +
            '</div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label">Reviewer Note</label><input id="qapod-rev-note" class="input" type="text" value="' + esc(ev.reviewer_note || '') + '" placeholder="Explain approval, override, or dispute resolution" /></div>' +
            '<div class="modal-actions" style="margin-top:4px;">' +
              '<button type="button" class="btn btn-primary" data-action="qapod-open-coach" data-eval-id="' + esc(ev.id) + '" style="margin-right:auto;">💬 Send RC Coaching DM</button>' +
              '<button type="button" class="btn btn-secondary" data-action="close-modal">Close</button>' +
              '<button type="submit" class="btn btn-emerald">✓ Save QA Review</button>' +
            '</div>' +
          '</form>'
        : '<div class="modal-actions">' +
            (ev.status !== 'Disputed' ? '<button type="button" class="btn btn-primary" data-action="qapod-open-dispute" data-eval-id="' + esc(ev.id) + '" style="margin-right:auto;">🚩 Dispute This Score</button>' : '') +
            '<button type="button" class="btn btn-secondary" data-action="close-modal">Close</button>' +
          '</div>') +
    '</div>';

    if (Solari.UI && Solari.UI.openModal) {
      Solari.UI.openModal('🛡️ AI QA Evaluation · ' + (ev.ref_label || ev.log_id), html, { wide: true });
    }
    var form = document.getElementById('form-qapod-review');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var dec = (document.getElementById('qapod-rev-decision') || {}).value || 'Approved';
        var sc = Number((document.getElementById('qapod-rev-score') || {}).value);
        var nt = ((document.getElementById('qapod-rev-note') || {}).value || '').trim();
        Solari.Store.reviewQaEvaluation({ id: ev.id, decision: dec, reviewerScore: sc, reviewerNote: nt }).then(function (res) {
          if (res && res.ok) {
            Solari.UI.closeModal();
            Solari.UI.showToast('Saved QA review (' + dec + ') for ' + (ev.ref_label || ev.log_id) + '.');
            if (global.__solariRefreshQaPod) global.__solariRefreshQaPod();
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to save QA review.');
          }
        });
      });
    }
  }

  function openMultimodalUploadModal(sourceType, recordId, refLabel) {
    var html = '<form id="form-qapod-mm" style="display:flex; flex-direction:column; gap:12px;">' +
      '<div class="muted" style="font-size:12.5px;">Phase 3 Multimodal Audit for <strong>' + esc(refLabel) + '</strong> (' + esc(wfBadgeLabel(sourceType)) + '). Upload a proof screenshot (PNG/JPG/WebP) or PDF to store in R2 and audit with <strong>Gemini 2.5 Flash Vision</strong>.</div>' +
      '<div class="form-group" style="margin:0;"><label class="form-label">Proof Screenshot or PDF (max 4 MB)</label><input id="qapod-mm-file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" class="input" required /></div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>' +
        '<button type="submit" class="btn btn-emerald">📎 Upload &amp; Run Gemini Vision Audit</button>' +
      '</div>' +
    '</form>';
    Solari.UI.openModal('📎 Multimodal AI QA Audit · ' + refLabel, html);
    var form = document.getElementById('form-qapod-mm');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var fi = document.getElementById('qapod-mm-file');
        var file = fi && fi.files && fi.files[0];
        if (!file) return Solari.UI.showToast('Choose an image or PDF file.');
        if (file.size > 4 * 1024 * 1024) return Solari.UI.showToast('File must be 4 MB or smaller.');
        var btn = form.querySelector('button[type="submit"]');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ Uploading & Auditing…'; }
        Solari.Store.uploadQaEvidenceBlob(file).then(function (upRes) {
          if (!upRes || !upRes.ok) {
            if (btn) { btn.disabled = false; btn.textContent = '📎 Upload & Run Gemini Vision Audit'; }
            return Solari.UI.showToast((upRes && upRes.error) || 'Upload failed.');
          }
          return Solari.Store.runAiQaEvaluation({
            items: [{ sourceType: sourceType, recordId: recordId }],
            evidenceBlobId: upRes.blobId,
            evidenceMimeType: upRes.mimeType
          }).then(function (evRes) {
            if (evRes && evRes.ok) {
              Solari.UI.closeModal();
              Solari.UI.showToast('Multimodal AI QA audit completed for ' + refLabel + '!');
              if (global.__solariRefreshQaPod) global.__solariRefreshQaPod();
            } else {
              if (btn) { btn.disabled = false; btn.textContent = '📎 Upload & Run Gemini Vision Audit'; }
              Solari.UI.showToast((evRes && evRes.error) || 'Audit failed.');
            }
          });
        });
      });
    }
  }

  function exportCsv() {
    var rows = qaUi.evaluations || [];
    var csvEsc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var headers = ['Eval ID', 'Workflow', 'Record', 'Agent', 'Rule Score', 'AI Score', 'Final Score', 'Human Override', 'Grade', 'Status', 'Model', 'Coaching Sent', 'Summary'];
    var text = [headers.map(csvEsc).join(',')].concat(rows.map(function (ev) {
      return [ev.id, wfBadgeLabel(ev.source_type), ev.ref_label, ev.employee_name || ev.employee_id, ev.rule_score, ev.ai_score, ev.final_score, ev.reviewer_score, ev.grade, ev.status, ev.model_name, ev.coaching_sent_at || '', ev.ai_summary || ''].map(csvEsc).join(',');
    })).join('\n');
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'solari-qa-pod-evaluations.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  Solari.Views.QaPod = {
    render: render,
    setTab: function (t) { qaUi.tab = t || 'queue'; },
    setFilter: function (k, v) {
      if (k === 'client') { qaUi.filterClient = v || 'All'; qaUi.filterWf = 'All'; qaUi.filterEmp = 'All'; }
      else if (k === 'wf') { qaUi.filterWf = v || 'All'; qaUi.filterEmp = 'All'; }
      else if (k === 'status') qaUi.filterStatus = v || 'All';
      else if (k === 'grade') qaUi.filterGrade = v || 'All';
      else if (k === 'emp') qaUi.filterEmp = v || 'All';
    },
    setLoading: function (b) { qaUi.loading = Boolean(b); },
    setBusyId: function (id) { qaUi.busyId = id || ''; },
    setData: function (payload) {
      var list = (payload && Array.isArray(payload.evaluations)) ? payload.evaluations : [];
      qaUi.evaluations = list;
      qaUi.error = (payload && payload.error) || '';
      qaUi.loading = false;
      qaUi.lastSyncedAt = Date.now();
      var total = list.length;
      var sumScore = 0;
      var pending = 0;
      var disputed = 0;
      var coached = 0;
      var reviewedCount = 0;
      var alignedCount = 0;
      list.forEach(function (ev) {
        var eff = ev.reviewer_score != null ? Number(ev.reviewer_score) : Number(ev.final_score || 0);
        sumScore += eff;
        if ((ev.status || 'Pending Review') === 'Pending Review') pending++;
        if (ev.status === 'Disputed') disputed++;
        if (ev.coaching_sent_at) coached++;
        if (ev.reviewer_score != null || ev.status === 'Approved') {
          reviewedCount++;
          var diff = Math.abs(eff - Number(ev.final_score || 0));
          if (ev.status === 'Approved' || diff <= 10) alignedCount++;
        }
      });
      qaUi.stats = {
        total: total,
        avgScore: total ? Math.round(sumScore / total) : 0,
        pendingCount: pending,
        disputedCount: disputed,
        coachingCount: coached,
        calibrationPct: reviewedCount ? Math.round((alignedCount / reviewedCount) * 100) : 100
      };
    },
    getData: function () { return qaUi; },
    buildUnauditedCandidates: buildUnauditedCandidates,
    openEvalDetailModal: openEvalDetailModal,
    openMultimodalUploadModal: openMultimodalUploadModal,
    exportCsv: exportCsv
  };
})(window);
