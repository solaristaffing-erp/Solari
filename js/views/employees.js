(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var dirState = {
    subTab: 'directory',
    selectedEmpId: null,
    profileTab: 'overview',
    employeeFilter: 'All',
    clientFilter: 'All',
    deptFilter: 'All',
    workflowFilter: 'All',
    managerFilter: 'All',
    statusFilter: 'Active',
    showActiveOnly: true,
    asOfDate: ''
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDateSlash(dateStr) {
    if (!dateStr || dateStr === 'N/A') return dateStr || '—';
    var parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    return Number(parts[1]) + '/' + Number(parts[2]) + '/' + parts[0];
  }

  function statusPillClass(status) {
    if (status === 'Active' || status === 'Hired') return 'status-in';
    if (status === 'Suspended') return 'status-break';
    if (status === 'Terminated' || status === 'Resigned' || status === 'Inactive') return 'status-late';
    return 'status-out';
  }

  function formatPhp(n) {
    return '₱' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  var onboardDraft = null;

  function clearOnboardDraft() {
    onboardDraft = null;
  }

  function updateOnboardDraft(key, value) {
    onboardDraft = onboardDraft || {};
    onboardDraft[key] = value;
  }

  function setOnboardDraft(draftObj) {
    onboardDraft = draftObj ? Object.assign({}, draftObj) : null;
  }

  function buildManagerOptionsHtml(state, selectedManager) {
    var leaders = (state.employees || []).filter(function (e) {
      var r = e.roles || [];
      return r.indexOf('CEO') !== -1 || r.indexOf('Admin') !== -1 || r.indexOf('Manager') !== -1 || r.indexOf('Supervisor') !== -1;
    });
    var html = '<option value="—"' + (!selectedManager || selectedManager === '—' ? ' selected' : '') + '>— (Executive / Top-Level)</option>';
    var seen = { '—': true };
    leaders.forEach(function (l) {
      seen[l.name] = true;
      var leaderRole = (l.roles || []).filter(function (r) {
        return r === 'CEO' || r === 'Manager' || r === 'Supervisor' || r === 'Admin';
      }).join(' / ');
      html += '<option value="' + esc(l.name) + '"' + (selectedManager === l.name ? ' selected' : '') + '>' +
        esc(l.name) + ' (' + esc(leaderRole || l.role) + ' · ' + esc(l.employeeId) + ')' +
      '</option>';
    });
    if (selectedManager && !seen[selectedManager]) {
      html += '<option value="' + esc(selectedManager) + '" selected>' + esc(selectedManager) + '</option>';
    }
    return html;
  }

  function buildClientOptionsHtml(selectedClient) {
    var html = '';
    var list = Solari.Store.getClients ? Solari.Store.getClients() : (Solari.Data.CLIENTS || []);
    list.forEach(function (c) {
      html += '<option value="' + esc(c.name) + '"' + (selectedClient === c.name ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    });
    html += '<option value="Solari Staffing"' + (selectedClient === 'Solari Staffing' ? ' selected' : '') + '>Solari Staffing (Internal Operations)</option>';
    html += '<option value="All"' + (selectedClient === 'All' ? ' selected' : '') + '>All / Multi-Client</option>';
    return html;
  }

  function buildWorkflowCheckboxesHtml(inputName, selectedClient, selectedWfIds) {
    var chosen = Array.isArray(selectedWfIds) ? selectedWfIds : [];
    var allProjs = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data.PROJECTS || []);
    var mgmtProjs = Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : [];
    var filtered = [];
    if (selectedClient === 'Solari Staffing') {
      filtered = mgmtProjs;
    } else if (!selectedClient || selectedClient === 'All') {
      filtered = allProjs.concat(mgmtProjs);
    } else {
      filtered = allProjs.filter(function (p) { return p.client === selectedClient; });
      if (!filtered.length) filtered = allProjs;
    }
    return filtered.map(function (p) {
      var checked = chosen.indexOf(p.id) !== -1;
      return '<label class="checkbox-pill">' +
        '<input type="checkbox" name="' + esc(inputName) + '" value="' + esc(p.id) + '"' + (checked ? ' checked' : '') + ' />' +
        '<span>' + (selectedClient === 'All' ? (esc(p.client) + ' · ') : '') + esc(p.name) + '</span>' +
      '</label>';
    }).join('');
  }

  function renderProfileDrawer(state, emp) {
    var tz = state.selectedTimezone;
    var tab = dirState.profileTab || 'overview';
    var ptoBal = Solari.Time.computePtoBalance(emp, state.ptoRequests);
    var empShifts = state.shifts.filter(function (s) { return s.employeeId === emp.id; });
    var shiftSum = Solari.Time.summarizeShifts(empShifts, Solari.Time.now());
    var empAudits = (state.auditTrail || []).filter(function (a) { return a.employeeId === emp.id; });
    var billRateUsd = 0;
    var monthlyPhp = Number(emp.monthlyCompensation || emp.monthlySalary || 32000);
    if (monthlyPhp > 0 && monthlyPhp < 5000 && emp.usdToPhpRate) {
      monthlyPhp = monthlyPhp * Number(emp.usdToPhpRate);
    }
    var stipendPhp = Math.max(0, Number(emp.internetStipendAmount || 0));
    var totalCompPhp = monthlyPhp + stipendPhp;
    var canEditEmp = (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp()) || Solari.Store.hasPermission('edit_employees') || Solari.Store.hasPermission('add_users') || Solari.Store.hasPermission('edit_billable');
    var canEditBillingCycles = Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp();
    var canEditRoles = Solari.Store.canEditRolesAndPermissions && Solari.Store.canEditRolesAndPermissions();
    var isAdmin = Solari.Store.hasPermission('manage_all_roles');
    var activeEmp = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
    var isSelfEmp = Boolean(activeEmp && activeEmp.id === emp.id);
    var canManageVpn = Boolean(canEditEmp || isAdmin);

    var idLockBadge = emp.idAutoAssigned
      ? '<span class="status-pill status-billable" style="font-size:11px; padding:2px 8px;" title="Auto-assigned &amp; locked upon Hire">' + (canEditEmp ? '✏️ ' : '🔒 ') + esc(emp.employeeId) + (canEditEmp ? ' · Editable' : ' · Auto-Assigned') + '</span>'
      : '<span class="status-pill status-out" style="font-size:11px; padding:2px 8px;">' + esc(emp.employeeId || 'Pending ID') + '</span>';

    var bodyHtml = '';
    if (tab === 'overview') {
      var allocs = emp.allocations || [];
      var allProjs = (Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : []).concat(
        Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : []
      );
      var assignedWfLabels = (emp.assignedWorkflows || []).map(function (wfId) {
        var found = allProjs.find(function (p) { return p.id === wfId; });
        return found ? (found.client + ' · ' + found.name) : wfId;
      });
      var reqAtts = Array.isArray(emp.requirementAttachments) ? emp.requirementAttachments : [];
      var attPillsHtml = reqAtts.map(function (att, aIdx) {
        var isContractAtt = /contract|agreement/i.test(String(att.category || '') + ' ' + String(att.name || '')) || Boolean(att.candidateId || att.contractId);
        var isConsentAtt = Boolean(att.signedName && att.acknowledgedAt);
        var vSt = String(att.verifiedStatus || '').trim().toLowerCase();
        var vTagHtml = vSt === 'approved'
          ? ' <span style="color:#059669; font-weight:800;" title="Approved">✓</span>'
          : (vSt === 'reupload_requested'
              ? ' <span style="color:#dc2626; font-weight:700;">(Re-upload)</span>'
              : (vSt === 'reverify_pending'
                  ? ' <span style="color:#b45309; font-weight:700;">(Re-verify)</span>'
                  : ''));
        var labelHtml = '';
        if (att.blobId || att.data) {
          labelHtml = '<button type="button" class="btn-ghost btn-xs" style="padding:0 2px; font-weight:700; text-decoration:underline; color:inherit; cursor:pointer;" data-action="open-blob-att" data-blob-id="' + esc(att.blobId || '') + '" data-file-name="' + esc(att.name || 'attachment') + '" data-fallback-url="' + esc(att.data || '') + '">📎 ' + esc(att.name) + ' ↗</button>';
        } else if (att.r2Key || att.url || isConsentAtt || isContractAtt || att.googleDocUrl || att.signingUrl) {
          labelHtml = '<button type="button" class="btn-ghost btn-xs" style="padding:0 2px; font-weight:700; text-decoration:underline; color:inherit; cursor:pointer;" data-action="emp-view-att" data-emp-id="' + esc(emp.id) + '" data-att-idx="' + aIdx + '">📎 ' + esc(att.name) + ' ↗</button>';
        } else {
          labelHtml = '📎 ' + esc(att.name);
        }
        return '<span class="status-pill status-billable" style="font-size:11.5px; display:inline-flex; align-items:center; gap:5px;">' +
          labelHtml +
          (att.category ? ' <span style="opacity:0.75;">(' + esc(att.category) + ')</span>' : '') +
          vTagHtml +
          (canEditEmp ? ' <button type="button" class="btn-ghost btn-xs danger-text" style="padding:0 3px;" data-action="emp-remove-att" data-emp-id="' + esc(emp.id) + '" data-att-idx="' + aIdx + '">×</button>' : '') +
        '</span>';
      }).join('');

      var obReverifySt = String(emp.onboardingReverifyStatus || '').trim();
      var obAiVer = emp.onboardingAiVerification || null;
      var canReverifyOb = Boolean((Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp()) || canEditEmp || isAdmin);
      var missingFields = (Solari.Store.isEmployeeProfileIncomplete ? Solari.Store.isEmployeeProfileIncomplete(emp) : false) || [];
      var isActiveEmp = String(emp.status || 'Active').trim().toLowerCase() === 'active';
      var activeSessionId = emp.profileUpdateSessionId || emp.onboardingSessionId || '';
      var obStripHtml = (emp.onboardingSessionId || emp.profileUpdateSessionId || reqAtts.length > 0 || emp.policyAcknowledgedAt || (canReverifyOb && isActiveEmp))
        ? '<div class="card" style="margin-bottom:14px; background:var(--surface-subtle);">' +
            '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                '<h3 class="card-title" style="margin:0;">🎓 Onboarding &amp; Profile Compliance</h3>' +
                (Array.isArray(missingFields) && missingFields.length > 0
                  ? '<span class="status-pill status-break" style="font-size:10.5px;" title="Missing: ' + esc(missingFields.join(', ')) + '">⚠ Missing ' + missingFields.length + ' Field(s)</span>'
                  : (isActiveEmp ? '<span class="status-pill status-in" style="font-size:10.5px;">✓ Profile Complete</span>' : '')) +
                (obReverifySt === 'reupload_requested'
                  ? '<span class="status-pill status-late" style="font-size:10.5px;">⚠ Re-Upload Requested</span>'
                  : (obReverifySt === 'pending_reverify'
                      ? '<span class="status-pill status-break" style="font-size:10.5px;">🔄 Re-Verify Pending</span>'
                      : (emp.onboardingSessionId ? '<span class="status-pill status-in" style="font-size:10.5px;">✓ Requirements Verified</span>' : ''))) +
                (obAiVer
                  ? '<span class="status-pill ' + (obAiVer.passed ? 'status-in' : 'status-late') + '" style="font-size:10.5px;" title="' + esc(obAiVer.summary || '') + '">🤖 AI: ' + (obAiVer.passed ? 'Passed' : 'Needs Review') + '</span>'
                  : '') +
              '</div>' +
              '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
                (canReverifyOb && isActiveEmp
                  ? '<button type="button" class="btn btn-emerald btn-xs" data-action="emp-request-profile-update" data-emp-id="' + esc(emp.id) + '" title="Generate pre-filled 2-step Profile &amp; Policy Update portal link and email employee">📋 ' + (emp.profileUpdateSessionId ? 'Resend Profile &amp; Policy Update' : 'Request Profile &amp; Policy Update') + '</button>'
                  : '') +
                (canReverifyOb && emp.profileUpdateInviteUrl
                  ? '<button type="button" class="btn btn-secondary btn-xs" data-action="emp-copy-profile-update-link" data-url="' + esc(emp.profileUpdateInviteUrl) + '">🔗 Copy Update Link</button>'
                  : '') +
                (canReverifyOb && activeSessionId
                  ? '<a href="ai-onboarding-studio.html?session=' + encodeURIComponent(activeSessionId) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">🔄 Open in Onboarding Studio ↗</a>'
                  : '') +
              '</div>' +
            '</div>' +
            (Array.isArray(missingFields) && missingFields.length > 0
              ? '<div style="font-size:11.5px; color:#b45309; margin-bottom:8px;"><strong>Missing Compliance / Profile Items:</strong> ' + esc(missingFields.join(' · ')) + '</div>'
              : '') +
            (emp.policyAcknowledgedAt
              ? '<div style="font-size:12px; color:var(--text-secondary); margin-bottom:8px;"><strong>RA 10173 &amp; WFH Policy Consent:</strong> <span class="status-pill status-in" style="font-size:10.5px;">✓ Signed by ' + esc(emp.policySignedName || emp.name) + ' · ' + esc(new Date(emp.policyAcknowledgedAt).toLocaleDateString()) + (emp.policyVersion ? (' (v' + esc(emp.policyVersion) + ')') : '') + '</span></div>'
              : '') +
            '<div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">' +
              (attPillsHtml || '<span style="font-size:12px; color:var(--text-muted);">No requirement attachments linked yet.</span>') +
            '</div>' +
          '</div>'
        : '';

      bodyHtml =
        '<div class="card" style="margin-bottom:14px;">' +
          '<div class="card-header"><h3 class="card-title">Overview &amp; Identity</h3>' +
            '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
              (emp.clerkUserId
                ? '<span class="badge badge-emerald" title="' + esc(emp.clerkUserId) + '">Clerk Linked</span>'
                : ((canEditEmp || isAdmin)
                    ? '<button type="button" class="btn btn-primary btn-xs" data-action="provision-clerk-user" data-emp-id="' + esc(emp.id) + '">Provision Clerk Login</button>'
                    : '<span class="badge">Clerk Pending</span>')) +
              idLockBadge +
            '</div>' +
          '</div>' +
          '<div class="info-grid-5" style="grid-template-columns:repeat(3, minmax(0, 1fr));">' +
            '<div><div class="info-cell-label">Employee ID</div><div class="info-cell-val tabular">' + esc(emp.employeeId || 'Unassigned') + '</div></div>' +
            '<div><div class="info-cell-label">Work Email</div><div class="info-cell-val">' + esc(emp.email) + '</div></div>' +
            '<div><div class="info-cell-label">Active Phone</div><div class="info-cell-val tabular">' + esc(emp.phone || emp.activePhone || '—') + '</div></div>' +
            '<div><div class="info-cell-label">Reporting Manager</div><div class="info-cell-val">' + esc(emp.manager || '—') + '</div></div>' +
            '<div><div class="info-cell-label">Assigned Client</div><div class="info-cell-val">' + esc(emp.assignedClient || 'iPermit') + '</div></div>' +
            '<div><div class="info-cell-label">Wise Payout (Phase 2)</div><div class="info-cell-val">' + (function () {
              var wMode = String(emp.wisePayoutMode || '').toLowerCase();
              if (wMode === 'exclude' || emp.wiseRecipientStatus === 'excluded') {
                return '<span class="status-pill status-out" style="font-size:10.5px;">⊘ Excluded from Wise Batch</span>';
              }
              var wMasked = emp.wiseAccountNumber ? ('••••' + String(emp.wiseAccountNumber).replace(/\D+/g, '').slice(-4)) : '';
              var wBadge = emp.wiseRecipientId
                ? '<span class="status-pill status-in" style="font-size:10px;">✓ Verified · ' + esc(emp.wiseRecipientId) + '</span>'
                : '<span class="status-pill status-break" style="font-size:10px;">⚠ Unverified</span>';
              var wDetail = emp.wisePayoutMode === 'ph_bank'
                ? (esc(emp.wiseBankCode || 'PH Bank') + (wMasked ? (' ' + wMasked) : ''))
                : esc(emp.wiseEmail || emp.wiseAccount || 'Not set');
              return wDetail + ' <span class="muted" style="font-size:11px;">(' + esc(emp.wiseTargetCurrency || 'PHP') + ')</span> ' + wBadge;
            })() + (emp.wiseAccountHolder ? ('<div class="muted" style="font-size:11px;">Holder: ' + esc(emp.wiseAccountHolder) + '</div>') : '') + '</div></div>' +
            '<div><div class="info-cell-label">Location / Country</div><div class="info-cell-val">' + esc(emp.location) + ' · ' + esc(emp.country || 'Philippines') + '</div></div>' +
            '<div><div class="info-cell-label">Department</div><div class="info-cell-val">' + esc(emp.department) + '</div></div>' +
            '<div><div class="info-cell-label">Role Profile</div><div class="info-cell-val">' + esc(emp.role) + '</div></div>' +
            '<div><div class="info-cell-label">Access Levels</div><div class="info-cell-val">' + esc((emp.roles || []).join(', ')) + '</div></div>' +
            '<div><div class="info-cell-label">Emergency Contact</div><div class="info-cell-val">' + esc(emp.emergencyContact || '—') + '</div></div>' +
            '<div><div class="info-cell-label">Backup ISP / Power</div><div class="info-cell-val">' + esc(emp.backupIspNote || '—') + '</div></div>' +
            '<div style="grid-column:span 2;"><div class="info-cell-label">Complete Residential Address</div><div class="info-cell-val">' + esc(emp.address || '—') + '</div></div>' +
            '<div><div class="info-cell-label">Assigned Workflows</div><div class="info-cell-val">' + (assignedWfLabels.length ? esc(assignedWfLabels.join(', ')) : 'None assigned') + '</div></div>' +
          '</div>' +
        '</div>' +
        obStripHtml +
        (canEditEmp || isAdmin
          ? '<form id="form-emp-overview" class="card" data-emp-id="' + esc(emp.id) + '" style="margin-bottom:14px;">' +
              '<div class="card-header"><h3 class="card-title">Edit Overview, Identity &amp; Workflow Assignments (Manager+)</h3></div>' +
              '<div class="grid-3">' +
                '<div class="form-group"><label class="form-label" for="eo-first">First Name</label><input id="eo-first" class="input" type="text" value="' + esc(emp.firstName || '') + '" required /></div>' +
                '<div class="form-group"><label class="form-label" for="eo-last">Last Name</label><input id="eo-last" class="input" type="text" value="' + esc(emp.lastName || '') + '" required /></div>' +
                '<div class="form-group"><label class="form-label" for="eo-email">Work Email</label><input id="eo-email" class="input" type="email" value="' + esc(emp.email || '') + '" required /></div>' +
                '<div class="form-group">' +
                  '<label class="form-label" for="eo-empid">Employee ID</label>' +
                  '<input id="eo-empid" class="input tabular" type="text" value="' + esc(emp.employeeId) + '" />' +
                '</div>' +
                '<div class="form-group"><label class="form-label" for="eo-phone">Active Phone</label><input id="eo-phone" class="input tabular" type="text" value="' + esc(emp.phone || emp.activePhone || '') + '" placeholder="+639XXXXXXXXX" /></div>' +
                '<div class="form-group"><label class="form-label" for="eo-role">Role Profile / Title</label><input id="eo-role" class="input" type="text" value="' + esc(emp.role || '') + '" /></div>' +
                '<div class="form-group"><label class="form-label" for="eo-dept">Department</label><input id="eo-dept" class="input" type="text" value="' + esc(emp.department || '') + '" /></div>' +
                '<div class="form-group"><label class="form-label" for="eo-loc">Location</label><input id="eo-loc" class="input" type="text" value="' + esc(emp.location || '') + '" /></div>' +
                '<div class="form-group"><label class="form-label" for="eo-country">Country</label><input id="eo-country" class="input" type="text" value="' + esc(emp.country || 'Philippines') + '" /></div>' +
                '<div class="form-group">' +
                  '<label class="form-label" for="eo-cadence">Timecard Cadence</label>' +
                  '<select id="eo-cadence" class="select">' +
                    ['Daily', 'Weekly', 'Monthly'].map(function (cad) {
                      return '<option value="' + cad + '"' + ((emp.approvalCadence || 'Daily') === cad ? ' selected' : '') + '>' + cad + '</option>';
                    }).join('') +
                  '</select>' +
                '</div>' +
                '<div class="form-group">' +
                  '<label class="form-label" for="eo-mgr">Reporting Manager / Supervisor</label>' +
                  '<select id="eo-mgr" class="select">' + buildManagerOptionsHtml(state, emp.manager) + '</select>' +
                '</div>' +
                '<div class="form-group">' +
                  '<label class="form-label" for="eo-client">Assigned Client</label>' +
                  '<select id="eo-client" class="select">' + buildClientOptionsHtml(emp.assignedClient || 'iPermit') + '</select>' +
                '</div>' +
                '<div class="form-group">' +
                  '<label class="form-label" for="eo-wise">Wise Account (Email / Tag)</label>' +
                  '<input id="eo-wise" class="input" type="text" value="' + esc(emp.wiseAccount || '') + '" placeholder="e.g., name@wise.com or @wisetag" />' +
                '</div>' +
                '<div class="form-group">' +
                  '<label class="form-label" for="eo-wise-holder">Wise Account Holder</label>' +
                  '<input id="eo-wise-holder" class="input" type="text" value="' + esc(emp.wiseAccountHolder || '') + '" placeholder="Full name on Wise account" />' +
                '</div>' +
                '<div class="form-group">' +
                  '<label class="form-label" for="eo-emergency-contact">Emergency Contact</label>' +
                  '<input id="eo-emergency-contact" class="input" type="text" value="' + esc(emp.emergencyContact || '') + '" placeholder="Name · Phone" />' +
                '</div>' +
                '<div class="form-group" style="grid-column:span 2;">' +
                  '<label class="form-label" for="eo-address">Complete Residential Address</label>' +
                  '<input id="eo-address" class="input" type="text" value="' + esc(emp.address || '') + '" placeholder="House/Unit, Street, Barangay, City, Province, Postal Code" />' +
                '</div>' +
                '<div class="form-group">' +
                  '<label class="form-label" for="eo-backup-isp">Backup ISP / Power Plan</label>' +
                  '<input id="eo-backup-isp" class="input" type="text" value="' + esc(emp.backupIspNote || '') + '" placeholder="e.g., Globe prepaid + UPS" />' +
                '</div>' +
              '</div>' +
              '<div class="card" style="margin-top:12px; padding:12px; background:var(--surface-subtle); border:1px solid var(--border);">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px;">' +
                  '<strong style="font-size:12.5px;">💸 Wise Payout Recipient Profile (Phase 2)</strong>' +
                  '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
                    (emp.wisePayoutMode === 'exclude'
                      ? '<span class="status-pill status-out" style="font-size:10px;">⊘ Excluded</span>'
                      : (emp.wiseRecipientId
                          ? '<span class="status-pill status-in" style="font-size:10px;">✓ Verified: ' + esc(emp.wiseRecipientId) + '</span>'
                          : '<span class="status-pill status-break" style="font-size:10px;">⚠ Needs Sync / Verification</span>')) +
                    '<button type="button" class="btn btn-emerald btn-xs" data-action="emp-sync-wise-single" data-emp-id="' + esc(emp.id) + '">✓ Sync &amp; Verify Wise Recipient</button>' +
                  '</div>' +
                '</div>' +
                '<div class="grid-3">' +
                  '<div class="form-group" style="margin:0;">' +
                    '<label class="form-label" for="eo-wise-mode">Payout Mode</label>' +
                    '<select id="eo-wise-mode" class="select">' +
                      '<option value="wise_email"' + ((!emp.wisePayoutMode || emp.wisePayoutMode === 'wise_email') ? ' selected' : '') + '>Wise Account Email</option>' +
                      '<option value="ph_bank"' + (emp.wisePayoutMode === 'ph_bank' ? ' selected' : '') + '>PH Bank / e-Wallet (via Wise)</option>' +
                      '<option value="exclude"' + (emp.wisePayoutMode === 'exclude' ? ' selected' : '') + '>Exclude from Wise Payroll</option>' +
                    '</select>' +
                  '</div>' +
                  '<div class="form-group" style="margin:0;">' +
                    '<label class="form-label" for="eo-wise-email">Wise Account Email</label>' +
                    '<input id="eo-wise-email" class="input" type="email" value="' + esc(emp.wiseEmail || (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emp.wiseAccount || '') ? emp.wiseAccount : '')) + '" placeholder="employee@email.com" />' +
                  '</div>' +
                  '<div class="form-group" style="margin:0;">' +
                    '<label class="form-label" for="eo-wise-currency">Target Currency</label>' +
                    '<select id="eo-wise-currency" class="select">' +
                      '<option value="PHP"' + ((emp.wiseTargetCurrency || 'PHP') === 'PHP' ? ' selected' : '') + '>PHP (Philippine Peso)</option>' +
                      '<option value="USD"' + (emp.wiseTargetCurrency === 'USD' ? ' selected' : '') + '>USD (Wise USD Balance)</option>' +
                    '</select>' +
                  '</div>' +
                  '<div class="form-group" style="margin:0;">' +
                    '<label class="form-label" for="eo-wise-bank">PH Bank / e-Wallet</label>' +
                    '<select id="eo-wise-bank" class="select"><option value="">— Select Bank / e-Wallet —</option>' +
                      ((Solari.Store && Solari.Store.WISE_PH_BANKS) || []).map(function (b) {
                        return '<option value="' + esc(b.code) + '"' + (emp.wiseBankCode === b.code ? ' selected' : '') + '>' + esc(b.label) + '</option>';
                      }).join('') +
                    '</select>' +
                  '</div>' +
                  '<div class="form-group" style="margin:0;">' +
                    '<label class="form-label" for="eo-wise-acct-num">Account / Mobile Number</label>' +
                    '<input id="eo-wise-acct-num" class="input tabular" type="text" value="' + esc(emp.wiseAccountNumber || '') + '" placeholder="e.g., 001234567890" />' +
                  '</div>' +
                  '<div class="form-group" style="margin:0;">' +
                    '<label class="form-label" for="eo-wise">Wise Tag / Legacy Ref</label>' +
                    '<input id="eo-wise" class="input" type="text" value="' + esc(emp.wiseAccount || '') + '" placeholder="e.g., @wisetag" />' +
                  '</div>' +
                '</div>' +
                (emp.wiseLastError ? '<div style="margin-top:6px; font-size:11.5px; color:#b91c1c;">⚠ ' + esc(emp.wiseLastError) + '</div>' : '') +
              '</div>' +
              '<div class="form-group" style="margin-top:10px;">' +
                '<span class="form-label">Assigned Workflows (Multiple Choice)</span>' +
                '<div id="eo-wf-boxes" style="display:flex; flex-wrap:wrap; gap:8px;">' + buildWorkflowCheckboxesHtml('eo-workflows', emp.assignedClient || 'iPermit', emp.assignedWorkflows) + '</div>' +
              '</div>' +
              '<div class="form-group" style="margin-top:12px;">' +
                '<span class="form-label">Requirements Attachments (PDF, Photos, Docs — Select Multiple Allowed) · ' + reqAtts.length + ' attached</span>' +
                '<div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:4px;">' +
                  '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">📎 Upload Attachment(s)<input id="eo-attach-input" data-emp-id="' + esc(emp.id) + '" type="file" multiple accept=".pdf,.doc,.docx,image/*" hidden /></label>' +
                  (attPillsHtml || '<span style="font-size:12px; color:var(--text-muted);">No requirement attachments yet.</span>') +
                '</div>' +
              '</div>' +
              '<div class="modal-actions" style="margin-top:12px;"><button type="submit" class="btn btn-primary btn-sm">Save Overview, Identity &amp; Assignments</button></div>' +
            '</form>'
          : '') +
        ((canManageVpn || (isSelfEmp && emp.vpnClientId && emp.vpnEnabled !== false))
          ? (function () {
              var hasVpn = Boolean(emp.vpnClientId);
              var vpnActive = Boolean(hasVpn && emp.vpnEnabled !== false);
              var vpnPillCls = hasVpn ? (vpnActive ? 'status-in' : 'status-late') : 'status-out';
              var vpnPillLabel = hasVpn ? (vpnActive ? 'Active · US West' : 'Disabled') : 'Not Provisioned';
              return '<div class="card" id="emp-vpn-card" style="margin-bottom:14px;">' +
                '<div class="card-header">' +
                  '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                    '<h3 class="card-title">🇺🇸 Personal US VPN (WireGuard)</h3>' +
                    '<span class="status-pill ' + vpnPillCls + '" style="font-size:11px;">' + esc(vpnPillLabel) + '</span>' +
                  '</div>' +
                  '<span class="badge" title="Vultr US-West WireGuard Server">us-vpn.solaristaffing.net:51820</span>' +
                '</div>' +
                '<div style="font-size:12.5px; color:var(--text-secondary); line-height:1.5; margin-bottom:10px;">' +
                  (hasVpn
                    ? '<div><strong>Assigned VPN IP:</strong> <code class="tabular">' + esc(emp.vpnAddress || '10.8.0.x') + '</code> · <strong>Peer:</strong> ' + esc(emp.vpnClientName || emp.name) + '</div>' +
                      '<div style="margin-top:4px;">Dedicated WireGuard tunnel — adding, toggling, or revoking never interrupts other agents. Auto-disabled if set to Terminated or Suspended.</div>'
                    : 'Generate a dedicated WireGuard profile (<code>.conf</code>) for this employee to access US-only client portals (iPermit / eTRAKiT) cleanly without sharing or disrupting active agents.') +
                '</div>' +
                '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
                  (canManageVpn && !hasVpn
                    ? '<button type="button" class="btn btn-primary btn-xs" data-action="emp-vpn-provision" data-emp-id="' + esc(emp.id) + '">⚡ Provision US VPN</button>'
                    : '') +
                  (hasVpn && (canManageVpn || (isSelfEmp && vpnActive))
                    ? '<button type="button" class="btn btn-secondary btn-xs" data-action="emp-vpn-download" data-emp-id="' + esc(emp.id) + '">⬇ Download .conf</button>'
                    : '') +
                  (canManageVpn && hasVpn
                    ? (vpnActive
                        ? '<button type="button" class="btn btn-ghost btn-xs" data-action="emp-vpn-toggle" data-emp-id="' + esc(emp.id) + '" data-enabled="false">⏸ Disable VPN</button>'
                        : '<button type="button" class="btn btn-emerald btn-xs" data-action="emp-vpn-toggle" data-emp-id="' + esc(emp.id) + '" data-enabled="true">▶ Enable VPN</button>') +
                      '<button type="button" class="btn btn-danger btn-xs" data-action="emp-vpn-revoke" data-emp-id="' + esc(emp.id) + '">🗑 Revoke Peer</button>'
                    : '') +
                  (canManageVpn
                    ? '<a href="https://vpn-admin.solaristaffing.net" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs" style="margin-left:auto;">Open VPN Admin ↗</a>'
                    : '') +
                '</div>' +
              '</div>';
            })()
          : '') +
        '<div class="grid-3" style="margin-bottom:14px;">' +
          '<div class="card kpi-card">' +
            '<div class="kpi-label">PTO Credits Accrued (' + ptoBal.calendarYear + ')</div>' +
            '<div class="kpi-value tabular">' + ptoBal.vacation.remaining + 'h <span style="font-size:12px; font-weight:500; color:var(--text-muted);">/ ' + ptoBal.vacation.total + 'h</span></div>' +
            '<div class="kpi-meta">3h / cycle · Max 7 days (56h) · 2 wks notice</div>' +
          '</div>' +
          '<div class="card kpi-card">' +
            '<div class="kpi-label">Sick Leave (SL) Accrued</div>' +
            '<div class="kpi-value tabular">' + ptoBal.sick.remaining + 'h <span style="font-size:12px; font-weight:500; color:var(--text-muted);">/ ' + ptoBal.sick.total + 'h</span></div>' +
            '<div class="kpi-meta">1.5h / cycle · Max 5 days (40h) · Immediate</div>' +
          '</div>' +
          '<div class="card kpi-card">' +
            '<div class="kpi-label">Billing Cycles Worked (' + ptoBal.calendarYear + ')</div>' +
            '<div class="kpi-value tabular">' + ptoBal.cyclesWorked + ' cycles</div>' +
            '<div class="kpi-meta">' + shiftSum.shiftCount + ' logged shifts' +
              (canEditEmp ? ' · <button type="button" class="btn-ghost btn-xs" data-action="emp-add-cycle" data-emp-id="' + esc(emp.id) + '">+1 Cycle</button>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="card" style="margin-bottom:14px; background:var(--surface-subtle);">' +
          '<div style="font-weight:700; font-size:12.5px; margin-bottom:4px;">Contractual PTO &amp; Sick Leave Fee Credits Policy</div>' +
          '<div style="font-size:12px; color:var(--text-secondary); line-height:1.5;">' +
            '• <strong>PTO Accrual:</strong> 3 hrs per full billing cycle worked (max cap 7 days / 56h per calendar year; 2 weeks advance notice required).<br/>' +
            '• <strong>Sick Leave Accrual:</strong> 1.5 hrs per full billing cycle worked (max cap 5 days / 40h per calendar year; immediate notice for illness/emergency).<br/>' +
            '• <strong>Non-Carryover &amp; Non-Monetary Cashout:</strong> Credits reset annually and carry no cash value upon separation.' +
          '</div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header"><h3 class="card-title">Client &amp; Workflow Allocations</h3></div>' +
          (allocs.length
            ? allocs.map(function (a) {
                return '<div style="margin-bottom:10px;"><div style="display:flex; justify-content:space-between; font-size:12.5px; margin-bottom:4px;"><span><strong>' + esc(a.client) + '</strong> · ' + esc(a.workflow) + '</span><strong class="tabular">' + a.pct + '%</strong></div><div class="progress-track"><div class="progress-fill emerald" style="width:' + a.pct + '%"></div></div></div>';
              }).join('')
            : '<div class="empty-state" style="padding:14px;">No client allocations assigned yet.</div>') +
        '</div>';
    } else if (tab === 'comp') {
      bodyHtml =
        '<div class="grid-3" style="margin-bottom:14px;">' +
          '<div class="card kpi-card">' +
            '<div class="kpi-label">Monthly Salary (₱ PHP)</div>' +
            '<div class="kpi-value tabular" id="comp-preview-php-month" style="color:var(--emerald);">' + esc(formatPhp(monthlyPhp)) + ' / mo</div>' +
            '<div class="kpi-meta">Pay Type: <strong>Salary</strong> · Base contractor compensation</div>' +
          '</div>' +
          '<div class="card kpi-card">' +
            '<div class="kpi-label">Internet Stipend (₱ PHP)</div>' +
            '<div class="kpi-value tabular" id="comp-preview-stipend-month" style="color:var(--accent);">' + esc(formatPhp(stipendPhp)) + ' / mo</div>' +
            '<div class="kpi-meta">Total Package: <strong id="comp-preview-total-month">' + esc(formatPhp(totalCompPhp)) + ' / mo</strong></div>' +
          '</div>' +
          '<div class="card kpi-card">' +
            '<div class="kpi-label">Accrued Time-Off Summary (' + ptoBal.calendarYear + ')</div>' +
            '<div class="kpi-value tabular">' + ptoBal.vacation.remaining + 'h PTO · ' + ptoBal.sick.remaining + 'h SL</div>' +
            '<div class="kpi-meta">' + ptoBal.cyclesWorked + ' cycles worked · No carryover / no cashout</div>' +
          '</div>' +
        '</div>' +
        '<form id="form-emp-comp" class="card" data-emp-id="' + esc(emp.id) + '">' +
          '<div class="card-header"><h3 class="card-title">Salary Compensation, Internet Stipend &amp; Time-Off Accrual</h3></div>' +
          '<div class="grid-2">' +
            '<div class="form-group">' +
              '<label class="form-label" for="ec-paytype">Pay Type</label>' +
              '<select id="ec-paytype" class="select" disabled>' +
                '<option value="Salary" selected>Salary</option>' +
              '</select>' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="ec-cycles">Completed Billing Cycles (' + ptoBal.calendarYear + ' · ' + (canEditBillingCycles ? 'Manager+ Editable' : 'Auto-Computed') + ')</label>' +
              '<input id="ec-cycles" class="input tabular" type="number" min="0" step="1" value="' + ptoBal.cyclesWorked + '"' + (!canEditBillingCycles ? ' disabled' : '') + ' />' +
            '</div>' +
          '</div>' +
          '<div class="grid-2" style="margin-top:10px;">' +
            '<div class="form-group">' +
              '<label class="form-label" for="ec-monthly-php">Monthly Salary (₱ PHP)</label>' +
              '<input id="ec-monthly-php" class="input tabular" type="number" min="0" step="100" value="' + monthlyPhp.toFixed(2) + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="ec-stipend-php">Internet Stipend (₱ PHP)</label>' +
              '<input id="ec-stipend-php" class="input tabular" type="number" min="0" step="100" value="' + stipendPhp.toFixed(2) + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
          '</div>' +
          (canEditEmp
            ? '<div class="modal-actions" style="margin-top:12px;"><button type="submit" class="btn btn-primary btn-sm">Save Salary, Stipend &amp; Accrual Credits</button></div>'
            : '') +
        '</form>';
    } else if (tab === 'roles') {
      var canAllR = Solari.Store.hasPermission('manage_all_roles');
      var canBizR = Solari.Store.hasPermission('manage_business_roles');
      var roleCards = (Solari.Data.ACCESS_ROLES || []).map(function (r) {
        var granted = (emp.roles || []).indexOf(r.id) !== -1;
        var editable = canEditRoles && (canAllR || (canBizR && r.id !== 'Admin' && r.id !== 'CEO'));
        var effPerms = Solari.Store.getRolePermissions ? Solari.Store.getRolePermissions(r.id) : (r.permissions || []);
        return '<div class="role-drawer-card' + (granted ? ' granted' : '') + '" style="margin-bottom:8px;">' +
          '<div class="role-drawer-head">' +
            '<div style="display:flex; align-items:center; gap:8px;">' +
              '<span class="role-pill ' + esc(r.badgeClass) + '">' + esc(r.name) + '</span>' +
              '<span style="font-size:11.5px; color:var(--text-muted);">' + effPerms.length + ' permissions</span>' +
            '</div>' +
            '<label class="switch-toggle">' +
              '<input type="checkbox" data-action="am-toggle-role" data-emp-id="' + esc(emp.id) + '" data-role-id="' + esc(r.id) + '"' +
                (granted ? ' checked' : '') + (editable ? '' : ' disabled') + ' />' +
              '<span class="switch-slider"></span>' +
            '</label>' +
          '</div>' +
          '<div style="font-size:12px; color:var(--text-secondary);">' + esc(r.description) + '</div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:6px;">' +
            effPerms.slice(0, 8).map(function (p) {
              return '<span class="status-pill status-out" style="font-size:10px; padding:1px 6px;">' + esc(p.replace(/_/g, ' ')) + '</span>';
            }).join('') +
            (effPerms.length > 8 ? '<span style="font-size:10.5px; color:var(--text-muted);">+' + (effPerms.length - 8) + ' more</span>' : '') +
          '</div>' +
        '</div>';
      }).join('');
      bodyHtml =
        '<div class="card" style="margin-bottom:14px;">' +
          '<div class="card-header">' +
            '<h3 class="card-title">User Roles &amp; Permissions</h3>' +
            '<span class="status-pill ' + (canEditRoles ? 'status-in' : 'status-out') + '">' + (canEditRoles ? 'HR / Admin+ Editable' : 'Read-Only') + '</span>' +
          '</div>' +
          roleCards +
          (Solari.Store.hasPermission('view_access_management')
            ? '<div style="margin-top:8px;"><button type="button" class="btn btn-secondary btn-xs" data-view-jump="access">Manage Global Role Permissions in User Management →</button></div>'
            : '') +
        '</div>';
    } else if (tab === 'offboarding') {
      var offClient = (emp.assignedClient && emp.assignedClient !== 'All') ? emp.assignedClient : 'iPermit';
      var offCfg = Solari.Store.getOffboardingConfig ? Solari.Store.getOffboardingConfig(offClient) : {
        clientName: offClient, senderEmail: 'jp@solaristaffing.com', recipients: [], ccEmails: [], webhookUrl: '',
        accounts: ['OneArxcis Portal', 'Microsoft (Outlook and Teams)', 'iPermit Pro', 'Zoho', 'Ring Central']
      };
      var offRec = emp.offboarding || {};
      var isOffConfirmed = Boolean(offRec.confirmed);
      var empWfs = Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows : [];
      var wfNamesStr = empWfs.map(function (id) {
        var pr = Solari.Store.getProjectById ? Solari.Store.getProjectById(id) : null;
        return (pr && pr.name) || id;
      }).filter(Boolean).join(', ') || emp.role || 'Operations';
      var nowPtKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles');
      var ptPts = nowPtKey.split('-');
      var defaultReportedPt = ptPts.length === 3 ? (Number(ptPts[1]) + '/' + Number(ptPts[2]) + ' PST') : (nowPtKey + ' PST');
      var defReason = offRec.reason || (emp.resignationDate ? 'Resignation' : (emp.terminationDate ? 'Termination' : 'Resignation'));
      var defEffDate = offRec.effectiveDate || emp.resignationDate || emp.terminationDate || nowPtKey;
      var defClientEmail = emp.clientEmail || offRec.clientEmail || emp.email || '';
      var acctList = (offCfg.accounts && offCfg.accounts.length)
        ? offCfg.accounts
        : ['OneArxcis Portal', 'Microsoft (Outlook and Teams)', 'iPermit Pro', 'Zoho', 'Ring Central'];
      var previewBuilt = Solari.Store.buildOffboardingEmailPayload
        ? Solari.Store.buildOffboardingEmailPayload(emp, {
            clientName: offClient,
            clientEmail: defClientEmail,
            workflowLabel: wfNamesStr,
            reported: offRec.reported || defaultReportedPt,
            effectiveDate: defEffDate,
            reason: defReason,
            pronoun: 'their',
            accounts: acctList
          })
        : { plainText: '' };
      var offLogs = Array.isArray(offRec.emailLogs) ? offRec.emailLogs : [];

      bodyHtml =
        (isOffConfirmed
          ? '<div class="card" style="margin-bottom:14px; border:1px solid #fecaca; border-left:4px solid #dc2626; background:#fef2f2;">' +
              '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
                '<div>' +
                  '<strong style="color:#991b1b; font-size:13.5px;">🔒 Offboarding Confirmed · ALL ERP Access Suspended &amp; User Logs Archived</strong>' +
                  '<div style="font-size:12px; color:#7f1d1d; margin-top:3px;">Status set to <strong>' + esc(emp.status) + '</strong> · Reason: <strong>' + esc(offRec.reason || 'Offboarded') + '</strong> · Confirmed by ' + esc(offRec.confirmedBy || 'HR') + (offRec.confirmedAt ? (' on ' + esc(Solari.Time.formatDateInZone(offRec.confirmedAt, tz))) : '') + '</div>' +
                  (offRec.archivedLogsSummary ? '<div style="font-size:11.5px; color:#991b1b; margin-top:3px;">Archived Logs: ' + (offRec.archivedLogsSummary.workspaceLogs || 0) + ' workspace logs · ' + (offRec.archivedLogsSummary.shifts || 0) + ' shifts · ' + (offRec.archivedLogsSummary.auditEvents || 0) + ' audit events</div>' : '') +
                '</div>' +
                (canEditEmp ? '<button type="button" class="btn btn-secondary btn-xs" data-action="emp-offboard-reactivate" data-emp-id="' + esc(emp.id) + '">↩ Revert &amp; Restore Access</button>' : '') +
              '</div>' +
            '</div>'
          : '') +

        '<details class="card" id="emp-offb-cfg-details" style="margin-bottom:14px; border:1px solid var(--border-strong);">' +
          '<summary style="cursor:pointer; font-weight:800; font-size:13px; color:#1e3a8a; display:flex; align-items:center; justify-content:space-between;">' +
            '<span>⚙ Configure Client Offboarding Auto-Email Module (' + esc(offClient) + ' · ' + (offCfg.recipients || []).length + ' recipient(s))</span>' +
            '<span class="status-pill status-billable" style="font-size:10.5px;">Cloudflare Email → GAS Failover</span>' +
          '</summary>' +
          '<form id="form-emp-offb-cfg" data-client="' + esc(offClient) + '" style="margin-top:12px; display:flex; flex-direction:column; gap:10px;">' +
            '<div class="grid-2">' +
              '<div class="form-group"><label class="form-label" for="offb-cfg-client">Client Profile</label><input id="offb-cfg-client" class="input" type="text" value="' + esc(offClient) + '" required /></div>' +
              '<div class="form-group"><label class="form-label" for="offb-cfg-sender">Dedicated Sender Email</label><input id="offb-cfg-sender" class="input" type="email" value="' + esc(offCfg.senderEmail || 'jp@solaristaffing.com') + '" required /></div>' +
            '</div>' +
            '<div class="form-group"><label class="form-label" for="offb-cfg-to">Client Recipient Emails (To — comma separated)</label><input id="offb-cfg-to" class="input" type="text" value="' + esc((offCfg.recipients || []).join(', ')) + '" placeholder="client-it@company.com, ops@company.com" /></div>' +
            '<div class="form-group"><label class="form-label" for="offb-cfg-cc">Internal CC Emails (comma separated)</label><input id="offb-cfg-cc" class="input" type="text" value="' + esc((offCfg.ccEmails || []).join(', ')) + '" placeholder="jp@solaristaffing.com, jmansueto@solaristaffing.com" /></div>' +
            '<div class="form-group"><label class="form-label" for="offb-cfg-accounts">Default Client Accounts &amp; Logins Checklist (one per line)</label><textarea id="offb-cfg-accounts" class="input" rows="5">' + esc(acctList.join('\n')) + '</textarea></div>' +
            '<div class="form-group"><label class="form-label" for="offb-cfg-webhook">Google Apps Script Failover URL (Optional — inherits Invoice EOD Mailer URL if blank)</label><input id="offb-cfg-webhook" class="input" type="url" value="' + esc(offCfg.webhookUrl || '') + '" placeholder="https://script.google.com/macros/s/.../exec" /></div>' +
            (canEditEmp ? '<div style="display:flex; justify-content:flex-end;"><button type="submit" class="btn btn-primary btn-xs">💾 Save Client Auto-Email Config</button></div>' : '') +
          '</form>' +
        '</details>' +

        '<form id="form-emp-offboarding" class="card" data-emp-id="' + esc(emp.id) + '" data-client="' + esc(offClient) + '">' +
          '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
            '<div>' +
              '<h3 class="card-title">🚪 Employee Offboarding Checklist &amp; Client Notification</h3>' +
              '<div style="font-size:11.5px; color:var(--text-muted);">Select client accounts to suspend, review the automatic email, and confirm offboarding to lock ERP access &amp; archive user logs.</div>' +
            '</div>' +
            '<span class="status-pill ' + (isOffConfirmed ? 'status-late' : 'status-break') + '">' + (isOffConfirmed ? 'Offboarded' : 'Ready to Trigger') + '</span>' +
          '</div>' +

          '<div class="grid-2">' +
            '<div class="form-group"><label class="form-label">User</label><input class="input" type="text" value="' + esc(emp.name + (emp.employeeId ? ', ' + emp.employeeId : '')) + '" readonly /></div>' +
            '<div class="form-group"><label class="form-label" for="offb-client-email">Agent Client / Work Email *</label><input id="offb-client-email" class="input" type="email" value="' + esc(defClientEmail) + '" placeholder="atabirao@ipermitusa.com" required /></div>' +
            '<div class="form-group"><label class="form-label" for="offb-workflow">Workflow</label><input id="offb-workflow" class="input" type="text" value="' + esc(wfNamesStr) + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="offb-reported">Reported Date (PST)</label><input id="offb-reported" class="input" type="text" value="' + esc(offRec.reported || defaultReportedPt) + '" placeholder="12/21 PST" /></div>' +
            '<div class="form-group"><label class="form-label" for="offb-effective">Effective / Last Working Day</label><input id="offb-effective" class="input" type="date" value="' + esc(defEffDate) + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="offb-reason">Offboarding Reason</label><select id="offb-reason" class="select">' +
              ['Resignation', 'Termination', 'End of Contract', 'Client Reassignment', 'AWOL / Abandonment'].map(function (rs) {
                return '<option value="' + esc(rs) + '"' + (defReason === rs ? ' selected' : '') + '>' + esc(rs) + '</option>';
              }).join('') +
            '</select></div>' +
            '<div class="form-group"><label class="form-label" for="offb-pronoun">Pronoun in Email</label><select id="offb-pronoun" class="select"><option value="her">her ("suspend her access")</option><option value="his">his ("suspend his access")</option><option value="their" selected>their ("suspend their access")</option></select></div>' +
            '<div class="form-group"><label class="form-label" for="offb-urgency">Access Suspension Priority</label><select id="offb-urgency" class="select"><option value="Immediate" selected>Immediate (Disable ASAP)</option><option value="End of Shift Today">End of Shift Today</option><option value="On Effective Date">On Effective Date</option></select></div>' +
          '</div>' +

          '<div class="form-group" style="margin-top:8px;"><label class="form-label" for="offb-handover">Supervisor / Handover Contact (Suggested Addition)</label><input id="offb-handover" class="input" type="text" value="' + esc((emp.manager || 'Johnle Mansueto') + ' (jmansueto@solaristaffing.com)') + '" /></div>' +
          '<div class="form-group" style="margin-top:8px;"><label class="form-label" for="offb-extra-notes">Additional Notes / Email Forwarding / Data Retention (Optional)</label><input id="offb-extra-notes" class="input" type="text" placeholder="e.g., Forward open tickets/inbox to supervisor or retain email archive..." /></div>' +

          '<div class="grid-2" style="margin-top:12px;">' +
            '<div style="padding:10px 12px; border:1px solid #fecaca; background:rgba(254,242,242,0.45); border-radius:8px;">' +
              '<div style="font-weight:800; font-size:12px; color:#991b1b; margin-bottom:6px;">Client Accounts &amp; Logins to Suspend</div>' +
              '<div id="offb-client-accts-list" style="display:flex; flex-direction:column; gap:5px;">' +
                acctList.map(function (acc) {
                  return '<label style="display:flex; align-items:center; gap:7px; font-size:12.5px; cursor:pointer;"><input type="checkbox" class="offb-acct-cb" value="' + esc(acc) + '" checked /><span>' + esc(acc) + '</span></label>';
                }).join('') +
              '</div>' +
              '<div style="display:flex; gap:6px; margin-top:8px;">' +
                '<input id="offb-custom-acct-input" class="input" type="text" placeholder="Add another client account..." style="padding:4px 8px; font-size:12px;" />' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="emp-offboard-add-acct">+ Add</button>' +
              '</div>' +
            '</div>' +
            '<div style="padding:10px 12px; border:1px solid var(--border); background:var(--surface-subtle); border-radius:8px;">' +
              '<div style="font-weight:800; font-size:12px; color:var(--text-primary); margin-bottom:6px;">Internal Solari Deactivation Checklist</div>' +
              '<div style="display:flex; flex-direction:column; gap:5px; font-size:12px;">' +
                '<label style="display:flex; align-items:center; gap:7px; cursor:pointer;"><input type="checkbox" class="offb-int-cb" value="Suspend ALL Solari ERP Access" checked /><span><strong>Suspend ALL Solari ERP Access</strong> (auto on confirm)</span></label>' +
                '<label style="display:flex; align-items:center; gap:7px; cursor:pointer;"><input type="checkbox" class="offb-int-cb" value="Set Status from Employment Records" checked /><span><strong>Set Final Status</strong> (Resigned / Terminated)</span></label>' +
                '<label style="display:flex; align-items:center; gap:7px; cursor:pointer;"><input type="checkbox" class="offb-int-cb" value="Archive User Logs & Activity" checked /><span><strong>Archive User Logs</strong> &amp; activity history</span></label>' +
                '<label style="display:flex; align-items:center; gap:7px; cursor:pointer;"><input type="checkbox" class="offb-int-cb" value="Revoke WireGuard US VPN Peer"' + (emp.vpnEnabled ? ' checked' : '') + ' /><span>Revoke WireGuard US VPN Peer' + (emp.vpnEnabled ? ' (Active · Auto-Revoke)' : ' (Not Active)') + '</span></label>' +
                '<label style="display:flex; align-items:center; gap:7px; cursor:pointer;"><input type="checkbox" class="offb-int-cb" value="Deactivate Rocket.Chat & Company Email" checked /><span>Deactivate Rocket.Chat &amp; Company Email</span></label>' +
                '<label style="display:flex; align-items:center; gap:7px; cursor:pointer;"><input type="checkbox" class="offb-int-cb" value="Final Timesheet Approval & Payroll Cutoff Lock" checked /><span>Final Timesheet &amp; Last Pay Cutoff Lock</span></label>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div style="margin-top:12px;">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">' +
              '<label class="form-label" style="margin:0;">Client Email Preview (To: ' + esc((offCfg.recipients || []).join(', ') || 'Not configured') + ')</label>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="emp-offboard-refresh-preview" data-emp-id="' + esc(emp.id) + '">↻ Refresh Preview</button>' +
            '</div>' +
            '<pre id="offb-email-preview" style="margin:0; padding:10px 12px; border-radius:8px; background:#f8fafc; border:1px solid var(--border); font-size:11.5px; white-space:pre-wrap; max-height:210px; overflow:auto; color:#1e293b;">' + esc(previewBuilt.plainText || '') + '</pre>' +
          '</div>' +

          (canEditEmp
            ? '<div style="margin-top:12px; display:flex; flex-direction:column; gap:10px;">' +
                '<label style="display:flex; align-items:center; gap:8px; font-size:12.5px; font-weight:600; cursor:pointer;">' +
                  '<input type="checkbox" id="offb-send-email-on-confirm" checked />' +
                  '<span>Automatically email ' + esc(offClient) + ' (' + esc((offCfg.recipients || []).join(', ') || 'configure above') + ') when confirming offboarding</span>' +
                '</label>' +
                '<div class="modal-actions" style="justify-content:space-between; flex-wrap:wrap; gap:8px; margin-top:0;">' +
                  '<button type="button" class="btn btn-secondary btn-sm" data-action="emp-offboard-send-email" data-emp-id="' + esc(emp.id) + '">📧 Send Client Email Only</button>' +
                  '<button type="submit" class="btn btn-danger btn-sm">🔒 Confirm Offboarding, Suspend ERP &amp; Archive Logs</button>' +
                '</div>' +
              '</div>'
            : '') +
        '</form>' +

        (offLogs.length
          ? '<div class="card" style="margin-top:14px;"><div class="card-header"><h3 class="card-title">📧 Sent Offboarding Notifications (' + offLogs.length + ')</h3></div>' +
              offLogs.map(function (lg) {
                return '<div style="padding:7px 0; border-bottom:1px solid var(--border); font-size:12px; display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;">' +
                  '<div><strong>' + esc(lg.subject || 'Offboarding Notice') + '</strong><div class="muted" style="font-size:11px;">To: ' + esc((lg.recipients || []).join(', ')) + ' · via ' + esc(lg.provider || 'mailer') + '</div></div>' +
                  '<span class="tabular muted">' + esc(Solari.Time.formatDateInZone(lg.sentAt, tz)) + '</span>' +
                '</div>';
              }).join('') +
            '</div>'
          : '');
    } else {
      var st = emp.status || 'Active';
      var showResignReason = st === 'Resigned' || !!emp.resignationDate;
      var showSuspReason = st === 'Suspended' || !!emp.suspensionStart;
      var showTermReason = st === 'Terminated' || !!emp.terminationDate;

      bodyHtml =
        '<div class="card timeline-card" style="margin-bottom:14px;">' +
          '<div class="card-header"><h3 class="card-title">Employment Timeline</h3><span class="status-pill ' + statusPillClass(st) + '">' + esc(st) + '</span></div>' +
          '<div class="timeline-track">' +
            '<div class="timeline-event emerald">' +
              '<span class="timeline-dot emerald"></span>' +
              '<div><div class="timeline-label">Hire Date</div><div class="timeline-date tabular">' + esc(formatDateSlash(emp.hireDate)) + '</div></div>' +
            '</div>' +
            '<div class="timeline-event emerald">' +
              '<span class="timeline-dot emerald"></span>' +
              '<div><div class="timeline-label">Training / Start Date</div><div class="timeline-date tabular">' + esc(formatDateSlash(emp.trainingStartDate || emp.activeStartDate || emp.hireDate)) + '</div></div>' +
            '</div>' +
            '<div class="timeline-event emerald">' +
              '<span class="timeline-dot emerald"></span>' +
              '<div><div class="timeline-label">Active Start Date</div><div class="timeline-date tabular">' + esc(formatDateSlash(emp.activeStartDate || emp.hireDate)) + '</div></div>' +
            '</div>' +
            '<div class="timeline-event amber">' +
              '<span class="timeline-dot amber"></span>' +
              '<div><div class="timeline-label">Suspension Window</div><div class="timeline-date tabular">' +
                (emp.suspensionStart ? esc(formatDateSlash(emp.suspensionStart)) + (emp.suspensionEnd ? ' → ' + esc(formatDateSlash(emp.suspensionEnd)) : '') : 'None') +
              '</div>' +
              (emp.suspensionReason ? '<div style="font-size:11.5px; color:#b45309; margin-top:2px;">Reason: ' + esc(emp.suspensionReason) + '</div>' : '') +
              '</div>' +
            '</div>' +
            '<div class="timeline-event amber">' +
              '<span class="timeline-dot amber"></span>' +
              '<div><div class="timeline-label">Resignation Date</div><div class="timeline-date tabular">' +
                (emp.resignationDate ? esc(formatDateSlash(emp.resignationDate)) : 'N/A') +
              '</div>' +
              (emp.resignationReason ? '<div style="font-size:11.5px; color:#b45309; margin-top:2px;">Reason: ' + esc(emp.resignationReason) + '</div>' : '') +
              '</div>' +
            '</div>' +
            '<div class="timeline-event rose">' +
              '<span class="timeline-dot rose"></span>' +
              '<div><div class="timeline-label">Termination Date</div><div class="timeline-date tabular">' +
                (emp.terminationDate ? esc(formatDateSlash(emp.terminationDate)) : 'N/A (Active)') +
              '</div>' +
              (emp.terminationReason ? '<div style="font-size:11.5px; color:#b91c1c; margin-top:2px;">Reason: ' + esc(emp.terminationReason) + '</div>' : '') +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +

        '<form id="form-emp-lifecycle" class="card" data-emp-id="' + esc(emp.id) + '">' +
          '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
            '<h3 class="card-title">Status &amp; Lifecycle Controls</h3>' +
            '<button type="button" class="btn btn-danger-outline btn-xs" data-action="emp-profile-tab" data-tab="offboarding">🚪 Trigger Offboarding &amp; Client Notice &rarr;</button>' +
          '</div>' +
          '<div class="grid-2">' +
            '<div class="form-group">' +
              '<label class="form-label" for="el-status">Employment Status</label>' +
              '<select id="el-status" class="select"' + (!canEditEmp ? ' disabled' : '') + '>' +
                '<option value="Hired"' + (st === 'Hired' ? ' selected' : '') + '>Hired</option>' +
                '<option value="Active"' + (st === 'Active' ? ' selected' : '') + '>Active</option>' +
                '<option value="Suspended"' + (st === 'Suspended' ? ' selected' : '') + '>Suspended</option>' +
                '<option value="Resigned"' + (st === 'Resigned' ? ' selected' : '') + '>Resigned</option>' +
                '<option value="Terminated"' + (st === 'Terminated' ? ' selected' : '') + '>Terminated</option>' +
              '</select>' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="el-hire">Hire Date</label>' +
              '<input id="el-hire" class="input" type="date" value="' + esc(emp.hireDate || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="el-training-start">Training / Start Date (Payroll Proration)</label>' +
              '<input id="el-training-start" class="input" type="date" value="' + esc(emp.trainingStartDate || emp.activeStartDate || emp.hireDate || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="el-active-start">Active Start Date</label>' +
              '<input id="el-active-start" class="input" type="date" value="' + esc(emp.activeStartDate || emp.hireDate || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="el-resign-date">Resignation Date</label>' +
              '<input id="el-resign-date" class="input" type="date" value="' + esc(emp.resignationDate || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="el-susp-start">Suspension Start Date</label>' +
              '<input id="el-susp-start" class="input" type="date" value="' + esc(emp.suspensionStart || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="el-susp-end">Suspension End Date</label>' +
              '<input id="el-susp-end" class="input" type="date" value="' + esc(emp.suspensionEnd || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="el-term-date">Termination Date</label>' +
              '<input id="el-term-date" class="input" type="date" value="' + esc(emp.terminationDate || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
            '</div>' +
          '</div>' +
          '<div id="el-resign-reason-wrap" class="form-group" style="margin-top:10px;' + (showResignReason ? '' : 'display:none;') + '">' +
            '<label class="form-label" for="el-resign-reason">Resignation Reason</label>' +
            '<input id="el-resign-reason" class="input" type="text" placeholder="Voluntary resignation details..." value="' + esc(emp.resignationReason || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
          '</div>' +
          '<div id="el-susp-reason-wrap" class="form-group" style="margin-top:10px;' + (showSuspReason ? '' : 'display:none;') + '">' +
            '<label class="form-label" for="el-susp-reason">Suspension Reason</label>' +
            '<input id="el-susp-reason" class="input" type="text" placeholder="Enter administrative or attendance suspension reason..." value="' + esc(emp.suspensionReason || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
          '</div>' +
          '<div id="el-term-reason-wrap" class="form-group" style="margin-top:10px;' + (showTermReason ? '' : 'display:none;') + '">' +
            '<label class="form-label" for="el-term-reason">Termination Reason</label>' +
            '<input id="el-term-reason" class="input" type="text" placeholder="End of contract, performance separation..." value="' + esc(emp.terminationReason || '') + '"' + (!canEditEmp ? ' disabled' : '') + ' />' +
          '</div>' +
          (canEditEmp
            ? '<div class="modal-actions" style="margin-top:12px; justify-content:space-between; flex-wrap:wrap; gap:8px;">' +
                '<button type="button" class="btn btn-danger btn-sm" data-action="emp-delete-record" data-emp-id="' + esc(emp.id) + '">Delete Record</button>' +
                '<button type="submit" class="btn btn-primary btn-sm">Update Employment Lifecycle</button>' +
              '</div>'
            : '') +
        '</form>';
    }

    var auditHtml = empAudits.length
      ? '<div class="card" style="margin-top:14px;"><div class="card-header"><h3 class="card-title">Recent Audit Events</h3></div>' +
          empAudits.slice(0, 5).map(function (a) {
            return '<div style="display:flex; justify-content:space-between; padding:6px 0; border-bottom:1px solid var(--border); font-size:12px;">' +
              '<div><strong>' + esc(a.action) + '</strong> — ' + esc(a.detail) + '</div>' +
              '<span class="tabular" style="color:var(--text-muted);">' + esc(Solari.Time.formatDateInZone(a.at, tz)) + '</span>' +
            '</div>';
          }).join('') +
        '</div>'
      : '';

    var vpnStatusHeaderBadge = emp.vpnClientId
      ? (emp.vpnEnabled !== false
          ? '<span class="status-pill status-in" style="font-size:11px; padding:2px 8px;" title="US WireGuard VPN Active (' + esc(emp.vpnAddress || 'Assigned') + ')">🇺🇸 US VPN Active</span>'
          : '<span class="status-pill status-late" style="font-size:11px; padding:2px 8px;" title="US WireGuard VPN Disabled">🇺🇸 US VPN Disabled</span>')
      : '<span class="status-pill status-out" style="font-size:11px; padding:2px 8px;" title="No US WireGuard VPN provisioned">🇺🇸 US VPN Off</span>';

    return '' +
      '<div class="drawer-backdrop" data-action="emp-backdrop-close">' +
        '<div class="drawer-panel" role="dialog" aria-modal="true" aria-label="Employee Profile Drawer">' +
          '<div class="drawer-status-bar">' +
            '<div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">' +
              (emp.avatarUrl
                ? '<div class="profile-avatar-lg emp-has-photo" style="width:48px; height:48px; font-size:16px; overflow:hidden; position:relative;"><img src="' + esc(emp.avatarUrl) + '" alt="' + esc(emp.name) + '" class="emp-profile-avatar-img" onerror="this.style.display=\'none\'; if(this.nextSibling) this.nextSibling.style.display=\'grid\';" /><span style="display:none; width:100%; height:100%; place-items:center;">' + esc(emp.initials) + '</span></div>'
                : '<div class="profile-avatar-lg" style="width:46px; height:46px; font-size:16px;">' + esc(emp.initials) + '</div>') +
              '<div>' +
                '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                  '<h2 style="margin:0; font-size:18px;">' + esc(emp.name) + '</h2>' +
                  '<span class="status-pill ' + statusPillClass(emp.status) + '"><span class="dot"></span>' + esc(emp.status) + '</span>' +
                  vpnStatusHeaderBadge +
                  idLockBadge +
                '</div>' +
                '<div style="font-size:12px; color:var(--text-secondary); margin-top:2px;">' +
                  esc(emp.role) + ' · ' + esc(emp.department) + ' · ' + esc(formatPhp(monthlyPhp)) + '/mo' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="emp-back-dir">✕ Close</button>' +
          '</div>' +

          '<div class="am-tabs drawer-profile-tabs" style="margin-bottom:14px;">' +
            '<button type="button" class="am-tab' + (tab === 'overview' ? ' active' : '') + '" data-action="emp-profile-tab" data-tab="overview">Overview &amp; ID</button>' +
            '<button type="button" class="am-tab' + (tab === 'comp' ? ' active' : '') + '" data-action="emp-profile-tab" data-tab="comp">Compensation &amp; PH Rate</button>' +
            '<button type="button" class="am-tab' + (tab === 'lifecycle' ? ' active' : '') + '" data-action="emp-profile-tab" data-tab="lifecycle">Employment Lifecycle &amp; Status</button>' +
            '<button type="button" class="am-tab' + (tab === 'offboarding' ? ' active' : '') + '" data-action="emp-profile-tab" data-tab="offboarding">🚪 Offboarding</button>' +
            '<button type="button" class="am-tab' + (tab === 'roles' ? ' active' : '') + '" data-action="emp-profile-tab" data-tab="roles">Roles &amp; Permissions</button>' +
          '</div>' +

          bodyHtml +
          auditHtml +
        '</div>' +
      '</div>';
  }

  function csvCellDir(val) {
    var s = String(val == null ? '' : val);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function getFilteredDirectoryEmployees(state) {
    var st = state || (Solari.Store && Solari.Store.getState ? Solari.Store.getState() : {});
    var empFilter = dirState.employeeFilter || 'All';
    var clientFilter = dirState.clientFilter || 'All';
    var deptFilter = dirState.deptFilter || 'All';
    var wfFilter = dirState.workflowFilter || 'All';
    var mgrFilter = dirState.managerFilter || 'All';
    var statusFilter = dirState.statusFilter || (dirState.showActiveOnly ? 'Active' : 'All');
    return (st.employees || []).filter(function (emp) {
      if (!emp) return false;
      var empSt = String(emp.status || 'Active').trim();
      if (statusFilter && statusFilter !== 'All' && empSt.toLowerCase() !== statusFilter.toLowerCase()) return false;
      if (dirState.asOfDate && emp.hireDate && emp.hireDate > dirState.asOfDate) return false;
      if (empFilter && empFilter !== 'All' && emp.id !== empFilter) return false;
      if (clientFilter && clientFilter !== 'All' && String(emp.assignedClient || '').trim() !== clientFilter) return false;
      if (deptFilter && deptFilter !== 'All' && String(emp.department || '').trim() !== deptFilter) return false;
      if (mgrFilter && mgrFilter !== 'All' && String(emp.manager || '—').trim() !== mgrFilter) return false;
      if (wfFilter && wfFilter !== 'All') {
        var wfs = Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows : [];
        if (wfs.indexOf(wfFilter) === -1) return false;
      }
      return true;
    });
  }

  function buildEmployeesCsv(list) {
    var headers = [
      'Employee ID', 'First Name', 'Last Name', 'Full Name', 'Work Email', 'Wise Account', 'Status',
      'Department', 'Role / Position', 'Access Roles', 'Assigned Client', 'Assigned Workflows',
      'Manager', 'Location', 'Country', 'Worker Type', 'Hire Date', 'Active Start Date', 'Timezone'
    ];
    var rows = [headers.map(csvCellDir).join(',')];
    (list || []).forEach(function (emp) {
      if (!emp) return;
      var fullName = emp.name || [emp.firstName, emp.lastName].filter(Boolean).join(' ');
      var wfs = Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows.join('; ') : '';
      var roles = Array.isArray(emp.roles) ? emp.roles.join('; ') : '';
      rows.push([
        emp.employeeId || emp.id || '',
        emp.firstName || '',
        emp.lastName || '',
        fullName,
        emp.email || '',
        emp.wiseAccount || '',
        emp.status || '',
        emp.department || '',
        emp.role || '',
        roles,
        emp.assignedClient || '',
        wfs,
        emp.manager || '',
        emp.location || '',
        emp.country || '',
        emp.workerType || '',
        emp.hireDate || '',
        emp.activeStartDate || '',
        emp.timezone || ''
      ].map(csvCellDir).join(','));
    });
    return rows.join('\n');
  }

  function renderDirectory(state) {
    var drawerHtml = '';
    if (dirState.selectedEmpId) {
      var target = state.employees.find(function (e) { return e.id === dirState.selectedEmpId; });
      if (target) drawerHtml = renderProfileDrawer(state, target);
      else dirState.selectedEmpId = null;
    }

    var tz = state.selectedTimezone;
    var tab = dirState.subTab;
    var headerHtml =
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Employees</h1>' +
          '<p class="page-subtitle">Manage the employee directory, compensation requests, and ESS audit trail.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<div class="am-tabs">' +
            '<button type="button" class="am-tab' + (tab === 'directory' ? ' active' : '') + '" data-action="emp-subtab" data-tab="directory">Employee Directory</button>' +
            '<button type="button" class="am-tab' + (tab === 'comp' ? ' active' : '') + '" data-action="emp-subtab" data-tab="comp">Compensation Requests</button>' +
            '<button type="button" class="am-tab' + (tab === 'audit' ? ' active' : '') + '" data-action="emp-subtab" data-tab="audit">ESS Self-Service Audit Trail</button>' +
          '</div>' +
          (Boolean(Solari.SlackImporter) && (Solari.Store.hasPermission('add_users') || global.SOLARI_ENV === 'qa')
            ? '<button type="button" class="btn btn-secondary btn-sm" data-action="slack-open-emp-sync">⚡ Sync from Slack</button>'
            : '') +
          (Solari.Store.hasPermission('add_users')
            ? '<button type="button" class="btn btn-primary btn-sm" data-view-jump="emp-add">+ Hire new employee</button>'
            : '') +
        '</div>' +
      '</div>';

    if (tab === 'comp') {
      var canApprove = Solari.Store.hasPermission('approve_pto') || Solari.Store.hasPermission('edit_billable');
      var compRows = (state.compensationRequests || []).map(function (c) {
        var emp = state.employees.find(function (e) { return e.id === c.employeeId; }) || { name: c.employeeId };
        var cls = c.status === 'Approved' ? 'status-in' : (c.status === 'Pending' ? 'status-break' : 'status-late');
        return '<tr>' +
          '<td><strong>' + esc(emp.name) + '</strong></td>' +
          '<td class="tabular">$' + Number(c.currentRate).toFixed(2) + '/hr</td>' +
          '<td class="tabular"><strong>$' + Number(c.requestedRate).toFixed(2) + '/hr</strong></td>' +
          '<td class="tabular">' + esc(c.effectiveDate) + '</td>' +
          '<td>' + esc(c.reason) + '</td>' +
          '<td><span class="status-pill ' + cls + '">' + esc(c.status) + '</span></td>' +
          '<td>' + (c.status === 'Pending' && canApprove
            ? '<button type="button" class="btn btn-emerald btn-xs" data-action="comp-approve" data-comp-id="' + esc(c.id) + '">Approve</button> <button type="button" class="btn btn-danger btn-xs" data-action="comp-decline" data-comp-id="' + esc(c.id) + '">Decline</button>'
            : '—') + '</td>' +
        '</tr>';
      }).join('');
      return headerHtml +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">Compensation Requests</h2><button type="button" class="btn btn-secondary btn-xs" data-action="open-comp-modal">+ New Request</button></div>' +
          '<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Current Rate</th><th>Requested Rate</th><th>Effective Date</th><th>Reason</th><th>Status</th><th>Review</th></tr></thead><tbody>' + (compRows || '<tr><td colspan="7" class="empty-state">No compensation requests yet.</td></tr>') + '</tbody></table></div>' +
        '</div>';
    }

    if (tab === 'audit') {
      var audRows = (state.auditTrail || []).map(function (a) {
        var emp = state.employees.find(function (e) { return e.id === a.employeeId; }) || { name: a.employeeId };
        return '<tr>' +
          '<td class="tabular">' + esc(Solari.Time.formatDateInZone(a.at, tz)) + ' ' + esc(Solari.Time.formatTimeInZone(a.at, tz, false)) + '</td>' +
          '<td><strong>' + esc(emp.name) + '</strong></td>' +
          '<td>' + esc(a.action) + '</td>' +
          '<td>' + esc(a.detail) + '</td>' +
          '<td>' + esc(a.actor) + '</td>' +
        '</tr>';
      }).join('');
      return headerHtml +
        '<div class="card"><div class="card-header"><h2 class="card-title">ESS Self-Service Audit Trail</h2></div>' +
        '<div class="table-wrap"><table><thead><tr><th>Timestamp</th><th>Employee</th><th>Event</th><th>Details</th><th>Actor</th></tr></thead><tbody>' + (audRows || '<tr><td colspan="5" class="empty-state">No audit history recorded yet.</td></tr>') + '</tbody></table></div></div>';
    }

    // Employee Directory Table (Pure Dropdown Filters — no type-in boxes)
    var allEmpsList = (state.employees || []).filter(Boolean);
    var filtered = getFilteredDirectoryEmployees(state);

    var wfNameMap = {};
    var allProjsDir = (Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data.PROJECTS || [])).concat(
      Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : []
    );
    allProjsDir.forEach(function (p) {
      if (p && p.id) wfNameMap[p.id] = p.name || p.id;
    });

    var cascDir = (Solari.Store.getCascadingFilterOptions)
      ? Solari.Store.getCascadingFilterOptions(state, {
          client: dirState.clientFilter || 'All',
          workflow: dirState.workflowFilter || 'All',
          employee: dirState.employeeFilter || 'All',
          employees: allEmpsList,
          projects: allProjsDir,
          includeProjectsWithoutEmps: true
        })
      : { clients: [], workflows: [], employees: allEmpsList, resolvedClient: 'All', resolvedWorkflow: 'All', resolvedEmployee: 'All' };
    dirState.clientFilter = cascDir.resolvedClient;
    dirState.workflowFilter = cascDir.resolvedWorkflow;
    dirState.employeeFilter = cascDir.resolvedEmployee;
    filtered = getFilteredDirectoryEmployees(state);

    var empOptsDir = '<option value="All"' + (dirState.employeeFilter === 'All' ? ' selected' : '') + '>All Employees (' + cascDir.employees.length + ')</option>' +
      cascDir.employees.map(function (e) {
        return '<option value="' + esc(e.id) + '"' + (dirState.employeeFilter === e.id ? ' selected' : '') + '>' + esc(e.name || e.id) + (e.employeeId ? (' · ' + esc(e.employeeId)) : '') + '</option>';
      }).join('');

    var deptSet = {};
    var mgrSet = {};
    cascDir.employees.forEach(function (e) {
      if (e.department) deptSet[String(e.department).trim()] = true;
      var mgrVal = String(e.manager || '—').trim();
      if (mgrVal) mgrSet[mgrVal] = true;
    });
    if (dirState.deptFilter && dirState.deptFilter !== 'All' && !deptSet[dirState.deptFilter]) dirState.deptFilter = 'All';
    if (dirState.managerFilter && dirState.managerFilter !== 'All' && !mgrSet[dirState.managerFilter]) dirState.managerFilter = 'All';

    var deptOptsDir = '<option value="All"' + ((!dirState.deptFilter || dirState.deptFilter === 'All') ? ' selected' : '') + '>All Departments</option>' +
      Object.keys(deptSet).sort().map(function (d) {
        return '<option value="' + esc(d) + '"' + (dirState.deptFilter === d ? ' selected' : '') + '>' + esc(d) + '</option>';
      }).join('');

    var mgrOptsDir = '<option value="All"' + ((!dirState.managerFilter || dirState.managerFilter === 'All') ? ' selected' : '') + '>All Managers</option>' +
      Object.keys(mgrSet).sort().map(function (m) {
        return '<option value="' + esc(m) + '"' + (dirState.managerFilter === m ? ' selected' : '') + '>' + esc(m) + '</option>';
      }).join('');

    var wfOptsDir = '<option value="All"' + (dirState.workflowFilter === 'All' ? ' selected' : '') + '>All Workflows (' + cascDir.workflows.length + ')</option>' +
      cascDir.workflows.map(function (w) {
        return '<option value="' + esc(w.id) + '"' + (dirState.workflowFilter === w.id ? ' selected' : '') + '>' + esc(w.label) + '</option>';
      }).join('');

    var clientOptsDir = '<option value="All"' + (dirState.clientFilter === 'All' ? ' selected' : '') + '>All Clients</option>' +
      cascDir.clients.map(function (cName) {
        return '<option value="' + esc(cName) + '"' + (dirState.clientFilter === cName ? ' selected' : '') + '>' + esc(cName) + '</option>';
      }).join('');

    var statusPool = ['Active', 'Training', 'Probationary', 'Suspended', 'Resigned', 'Terminated', 'Inactive'];
    allEmpsList.forEach(function (e) {
      var stVal = String((e && e.status) || '').trim();
      if (stVal && statusPool.indexOf(stVal) === -1) statusPool.push(stVal);
    });
    var curStatusFilter = dirState.statusFilter || 'Active';
    var statusOptsDir = '<option value="All"' + (curStatusFilter === 'All' ? ' selected' : '') + '>All Statuses</option>' +
      statusPool.map(function (stVal) {
        var cnt = allEmpsList.filter(function (e) { return e && String(e.status || 'Active').trim().toLowerCase() === stVal.toLowerCase(); }).length;
        return '<option value="' + esc(stVal) + '"' + (curStatusFilter === stVal ? ' selected' : '') + '>' + esc(stVal) + ' (' + cnt + ')</option>';
      }).join('');

    var hasNonDefaultFilter = (
      (dirState.employeeFilter && dirState.employeeFilter !== 'All') ||
      (dirState.deptFilter && dirState.deptFilter !== 'All') ||
      (dirState.clientFilter && dirState.clientFilter !== 'All') ||
      (dirState.workflowFilter && dirState.workflowFilter !== 'All') ||
      (dirState.managerFilter && dirState.managerFilter !== 'All') ||
      curStatusFilter !== 'Active' ||
      Boolean(dirState.asOfDate)
    );

    var rowsHtml = filtered.map(function (emp) {
      var onLeave = Solari.Time.isDateOnApprovedPto(state.ptoRequests, emp.id, Solari.Time.getDateKeyInZone(Solari.Time.now(), tz));
      var wfs = Array.isArray(emp.assignedWorkflows) ? emp.assignedWorkflows.filter(Boolean) : [];
      var wfBadges = wfs.length
        ? wfs.slice(0, 3).map(function (wfId) {
            return '<span class="status-pill status-out" style="font-size:10px; padding:1px 6px;">' + esc(wfNameMap[wfId] || wfId) + '</span>';
          }).join(' ') + (wfs.length > 3 ? ' <span class="muted" style="font-size:10px;">+' + (wfs.length - 3) + '</span>' : '')
        : '<span class="muted" style="font-size:11px;">—</span>';
      var wiseCellHtml = emp.wisePayoutMode === 'exclude' || emp.wiseRecipientStatus === 'excluded'
        ? '<span class="status-pill status-out" style="font-size:10px;">⊘ Excluded</span>'
        : (emp.wiseRecipientId
            ? '<span class="status-pill status-in" style="font-size:10px;">✓ Verified</span>'
            : '<span class="status-pill status-break" style="font-size:10px;">⚠ Unverified</span>');
      return '<tr class="emp-row-clickable" data-action="emp-open-profile" data-emp-id="' + esc(emp.id) + '">' +
        '<td><div style="display:flex; align-items:center; gap:8px;">' +
          (emp.avatarUrl ? '<img src="' + esc(emp.avatarUrl) + '" alt="" class="emp-dir-avatar-img" onerror="this.style.display=\'none\';" />' : '') +
          '<div><strong>' + esc(emp.name || (emp.firstName + ' ' + emp.lastName)) + '</strong><div class="muted" style="font-size:11px;">' + esc(emp.email || '') + '</div></div></div></td>' +
        '<td class="tabular">' + esc(emp.employeeId || '—') + '</td>' +
        '<td>' + esc(emp.department || '—') + '</td>' +
        '<td><span class="status-pill status-billable" style="font-size:10.5px;">' + esc(emp.assignedClient || '—') + '</span></td>' +
        '<td><div style="display:flex; gap:3px; flex-wrap:wrap; max-width:260px;">' + wfBadges + '</div></td>' +
        '<td>' + esc(emp.manager || '—') + '</td>' +
        '<td class="tabular">' + esc(formatDateSlash(emp.hireDate)) + '</td>' +
        '<td>' + wiseCellHtml + '</td>' +
        '<td>' +
          (onLeave ? '<span class="status-pill status-break" style="font-size:10.5px; margin-bottom:2px;">On Leave</span> ' : '') +
          '<span class="status-pill ' + statusPillClass(emp.status) + '" style="font-size:10.5px;">' + esc(emp.status) + '</span>' +
        '</td>' +
      '</tr>';
    }).join('');

    var canBulkProfileUpdate = Boolean((Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp()) || Solari.Store.hasPermission('edit_employees') || Solari.Store.hasPermission('add_users'));
    var incompleteActiveCount = allEmpsList.filter(function (e) {
      return Boolean(Solari.Store.isEmployeeProfileIncomplete && Solari.Store.isEmployeeProfileIncomplete(e));
    }).length;

    return headerHtml +
      '<div class="card">' +
        '<div class="am-toolbar" style="flex-wrap:wrap; gap:10px;">' +
          '<div class="am-toolbar-left" style="flex-wrap:wrap; gap:8px;">' +
            '<label style="display:inline-flex; align-items:center; gap:5px; font-size:12px;">' +
              'Employee: <select id="emp-dir-employee" class="select" style="width:auto; max-width:210px; padding:4px 8px; font-size:12px;">' + empOptsDir + '</select>' +
            '</label>' +
            '<label style="display:inline-flex; align-items:center; gap:5px; font-size:12px;">' +
              'Status: <select id="emp-dir-status" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' + statusOptsDir + '</select>' +
            '</label>' +
            '<label style="display:inline-flex; align-items:center; gap:5px; font-size:12px;">' +
              'Department: <select id="emp-dir-dept" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' + deptOptsDir + '</select>' +
            '</label>' +
            '<label style="display:inline-flex; align-items:center; gap:5px; font-size:12px;">' +
              'Client: <select id="emp-dir-client" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' + clientOptsDir + '</select>' +
            '</label>' +
            '<label style="display:inline-flex; align-items:center; gap:5px; font-size:12px;">' +
              'Workflow: <select id="emp-dir-workflow" class="select" style="width:auto; max-width:210px; padding:4px 8px; font-size:12px;">' + wfOptsDir + '</select>' +
            '</label>' +
            '<label style="display:inline-flex; align-items:center; gap:5px; font-size:12px;">' +
              'Manager: <select id="emp-dir-manager" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' + mgrOptsDir + '</select>' +
            '</label>' +
            (hasNonDefaultFilter
              ? '<button type="button" class="btn btn-ghost btn-xs" data-action="emp-dir-reset">↺ Reset</button>'
              : '') +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            (canBulkProfileUpdate
              ? '<button type="button" class="btn btn-emerald btn-xs" data-action="emp-bulk-profile-update" title="Generate or bulk-email 2-step Profile &amp; Policy Update links to incomplete active employees">📨 Bulk Profile &amp; Policy Update (' + incompleteActiveCount + ' Incomplete)</button>'
              : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="emp-export-csv">⬇ Export CSV (' + filtered.length + ')</button>' +
            '<span class="status-pill status-out tabular">' + filtered.length + ' of ' + allEmpsList.length + ' shown</span>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table>' +
            '<thead>' +
              '<tr>' +
                '<th>Employee</th><th>Employee ID</th><th>Department</th><th>Client</th><th>Workflows</th><th>Manager</th><th>Hire Date</th><th>Wise Payout</th><th>Status</th>' +
              '</tr>' +
            '</thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="9" class="empty-state">No employees match the selected dropdown filters.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>' +
      drawerHtml;
  }

  function renderAddEmployee(state) {
    var d = onboardDraft || {};
    var tzOpts = Solari.Data.TIMEZONES.map(function (tz) {
      var chosenTz = d.timezone || state.selectedTimezone;
      return '<option value="' + esc(tz.id) + '"' + (tz.id === chosenTz ? ' selected' : '') + '>' + esc(tz.label) + '</option>';
    }).join('');

    var canAllRoles = Solari.Store.hasPermission('manage_all_roles');
    var canBizRoles = Solari.Store.hasPermission('manage_business_roles');
    var chosenRoles = Array.isArray(d.roles) ? d.roles : ['Agent'];
    var roleBoxes = (Solari.Data.ACCESS_ROLES || []).map(function (r) {
      var disabled = !canAllRoles && (!canBizRoles || r.id === 'Admin' || r.id === 'CEO');
      var checked = chosenRoles.indexOf(r.id) !== -1;
      return '<label class="checkbox-pill" style="' + (disabled ? 'opacity:0.55;' : '') + '">' +
        '<input type="checkbox" name="onboard-role" value="' + esc(r.id) + '"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + ' />' +
        '<span>' + esc(r.name) + '</span>' +
      '</label>';
    }).join('');

    var nextEmpId = d.employeeId !== undefined ? d.employeeId : (Solari.Store.generateNextEmployeeId ? Solari.Store.generateNextEmployeeId() : 'EMP-2026-0001');
    var obStatus = d.status || 'Hired';
    var isHiredOrActive = obStatus === 'Hired' || obStatus === 'Active';
    var idReadOnly = !canAllRoles && isHiredOrActive;
    var defaultMonthlyPhp = Number(d.monthlyCompensation !== undefined ? d.monthlyCompensation : 32000);
    var defaultStipendPhp = Math.max(0, Number(d.internetStipendAmount || 0));
    var defaultActiveStart = d.activeStartDate || Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone);
    var canEditCycles = Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp();
    var autoComputedCycles = (Solari.Time && typeof Solari.Time.computeCompletedBillingCycles === 'function')
      ? Solari.Time.computeCompletedBillingCycles(defaultActiveStart, Solari.Time.now(), state.selectedTimezone)
      : 0;
    var defaultCycles = Number(d.billingCyclesWorked !== undefined ? d.billingCyclesWorked : autoComputedCycles);
    var defaultClient = d.assignedClient || 'iPermit';
    var defaultWfs = Array.isArray(d.assignedWorkflows) ? d.assignedWorkflows : [];
    var obAttachments = Array.isArray(d.requirementAttachments) ? d.requirementAttachments : [];
    var obAttHtml = obAttachments.map(function (att, idx) {
      return '<span class="status-pill status-billable" style="font-size:11.5px; display:inline-flex; align-items:center; gap:6px;">' +
        '📎 ' + esc(att.name) + (att.category ? ' (' + esc(att.category) + ')' : '') +
        ' <button type="button" class="btn-ghost btn-xs danger-text" style="padding:0 3px;" data-action="ob-remove-att" data-att-idx="' + idx + '">×</button>' +
      '</span>';
    }).join('');

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Add Employee / User</h1>' +
          '<p class="page-subtitle">Sectioned HRIS onboarding with Solari Staffing &amp; client workflows, auto billing cycles, requirements attachments, and ERP email notice.</p>' +
        '</div>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="emp-directory">← Back to Employees</button>' +
      '</div>' +
      (d.candidateId
        ? '<div class="card" style="margin-bottom:14px; background:var(--emerald-soft); border-color:var(--emerald-border);">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
              '<div><strong>Hired Candidate Pre-Filled:</strong> ' + esc((d.firstName || '') + ' ' + (d.lastName || '')) + ' · Exam Approved &amp; Contract Signed. Complete review and click Create Employee.</div>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="ob-clear-draft">Clear Pre-Fill</button>' +
            '</div>' +
          '</div>'
        : '') +

      '<form id="form-onboard-employee" style="display:flex; flex-direction:column; gap:16px;">' +
        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">1. Personal, Status &amp; Employee Identity</h2><span id="ob-id-badge" class="status-pill status-billable" style="font-size:11px;">' + (canAllRoles ? '✏️ Admin Editable · Auto-Generated' : '🔒 Auto-Assigned · Locked on Hired') + '</span></div>' +
          '<div class="grid-3">' +
            '<div class="form-group"><label class="form-label" for="ob-first">First Name</label><input id="ob-first" data-ob-field="firstName" class="input" type="text" value="' + esc(d.firstName || '') + '" placeholder="e.g., Abigail" required /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-last">Last Name</label><input id="ob-last" data-ob-field="lastName" class="input" type="text" value="' + esc(d.lastName || '') + '" placeholder="e.g., Rodrigo" required /></div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="ob-empid">Employee ID ' + (canAllRoles ? '(Editable by Admin)' : '') + '</label>' +
              '<input id="ob-empid" data-ob-field="employeeId" class="input tabular" type="text" value="' + esc(nextEmpId) + '"' + (idReadOnly ? ' readonly style="background:var(--surface-subtle); font-weight:700;"' : ' style="font-weight:700;"') + ' />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="ob-status">Initial Lifecycle Status</label>' +
              '<select id="ob-status" data-ob-field="status" class="select">' +
                '<option value="Hired"' + (obStatus === 'Hired' ? ' selected' : '') + '>Hired (Auto-Assign ID)</option>' +
                '<option value="Active"' + (obStatus === 'Active' ? ' selected' : '') + '>Active (Auto-Assign ID)</option>' +
                '<option value="Suspended"' + (obStatus === 'Suspended' ? ' selected' : '') + '>Suspended</option>' +
                '<option value="Terminated"' + (obStatus === 'Terminated' ? ' selected' : '') + '>Terminated</option>' +
              '</select>' +
            '</div>' +
            '<div class="form-group"><label class="form-label" for="ob-email">Work Email</label><input id="ob-email" data-ob-field="email" class="input" type="email" value="' + esc(d.email || '') + '" placeholder="name@solaristaffing.net" required /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-active-start">Active Start Date</label><input id="ob-active-start" data-ob-field="activeStartDate" class="input" type="date" value="' + esc(defaultActiveStart) + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-loc">Location / Branch</label><input id="ob-loc" data-ob-field="location" class="input" type="text" value="' + esc(d.location || 'Iloilo') + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-country">Country</label><input id="ob-country" data-ob-field="country" class="input" type="text" value="' + esc(d.country || 'Philippines') + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-wise">Wise Account (Email / Tag)</label><input id="ob-wise" data-ob-field="wiseAccount" class="input" type="text" value="' + esc(d.wiseAccount || '') + '" placeholder="e.g., name@wise.com" /></div>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">2. Organization, Reporting Manager &amp; Workflow Assignments</h2></div>' +
          '<div class="grid-3">' +
            '<div class="form-group"><label class="form-label" for="ob-title">Role Profile / Title</label><input id="ob-title" data-ob-field="role" class="input" type="text" value="' + esc(d.role || 'Support Specialist') + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-dept">Department</label><input id="ob-dept" data-ob-field="department" class="input" type="text" value="' + esc(d.department || 'Delivery') + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-mgr">Reporting Manager / Supervisor</label><select id="ob-mgr" data-ob-field="manager" class="select">' + buildManagerOptionsHtml(state, d.manager || '—') + '</select></div>' +
            '<div class="form-group"><label class="form-label" for="ob-company">Legal Entity / Company</label><input id="ob-company" data-ob-field="company" class="input" type="text" value="' + esc(d.company || 'Solari') + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-tz">Assigned Timezone</label><select id="ob-tz" data-ob-field="timezone" class="select">' + tzOpts + '</select></div>' +
            '<div class="form-group"><label class="form-label" for="ob-cadence">Timecard Approval Cadence</label><select id="ob-cadence" data-ob-field="approvalCadence" class="select"><option>Daily</option><option>Weekly</option><option>Bi-Weekly</option><option>Monthly</option></select></div>' +
          '</div>' +
          '<div class="grid-2" style="margin-top:12px;">' +
            '<div class="form-group"><label class="form-label" for="ob-client">Assign Client</label><select id="ob-client" data-ob-field="assignedClient" class="select">' + buildClientOptionsHtml(defaultClient) + '</select></div>' +
            '<div class="form-group"><label class="form-label" for="ob-start">Expected Shift Start</label><input id="ob-start" data-ob-field="scheduledStart" class="input" type="time" value="' + esc(d.scheduledStart || '09:00') + '" /></div>' +
          '</div>' +
          '<div class="form-group" style="margin-top:10px;">' +
            '<span class="form-label">Assign Workflows (Multiple Choice Checkboxes)</span>' +
            '<div id="ob-wf-boxes" style="display:flex; flex-wrap:wrap; gap:8px;">' + buildWorkflowCheckboxesHtml('ob-workflows', defaultClient, defaultWfs) + '</div>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header"><h2 class="card-title">3. Salary Compensation, Internet Stipend &amp; System Access</h2><span id="ob-php-preview" class="status-pill status-in tabular">' + esc(formatPhp(defaultMonthlyPhp)) + ' / mo + ' + esc(formatPhp(defaultStipendPhp)) + ' Stipend · Salary</span></div>' +
          '<div class="grid-4" style="margin-bottom:14px;">' +
            '<div class="form-group"><label class="form-label" for="ob-paytype">Pay Type</label><select id="ob-paytype" data-ob-field="payType" class="select" disabled><option value="Salary" selected>Salary</option></select></div>' +
            '<div class="form-group"><label class="form-label" for="ob-monthly-php">Monthly Salary (₱ PHP)</label><input id="ob-monthly-php" data-ob-field="monthlyCompensation" class="input tabular" type="number" min="0" step="100" value="' + defaultMonthlyPhp.toFixed(2) + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-stipend-php">Internet Stipend (₱ PHP)</label><input id="ob-stipend-php" data-ob-field="internetStipendAmount" class="input tabular" type="number" min="0" step="100" value="' + defaultStipendPhp.toFixed(2) + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ob-cycles">Completed Billing Cycles (' + (canEditCycles ? 'Auto · Manager+ Editable' : 'Auto-Computed') + ')</label><input id="ob-cycles" data-ob-field="billingCyclesWorked" class="input tabular" type="number" min="0" step="1" value="' + defaultCycles + '"' + (canEditCycles ? '' : ' readonly style="background:var(--surface-subtle);"') + ' /></div>' +
          '</div>' +
          '<div style="font-size:12px; color:var(--text-secondary); padding:8px 10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm); margin-bottom:14px;">' +
            'Contractual Accrual: <strong>3h PTO / cycle</strong> (max 7 days / 56h/yr · 2 wks advance notice) &amp; <strong>1.5h Sick Leave / cycle</strong> (max 5 days / 40h/yr · immediate notice). Non-carryover · no monetary cashout.' +
          '</div>' +
          '<div class="form-group" style="margin-bottom:14px;">' +
            '<span class="form-label">Requirements Attachments (PDF, Photos, Docs)</span>' +
            '<div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:4px;">' +
              '<label class="btn btn-secondary btn-sm" style="cursor:pointer;">📎 Attach Requirements (PDF, Photos, Docs)<input id="ob-attachments" type="file" multiple accept=".pdf,.doc,.docx,image/*" hidden /></label>' +
              '<div id="ob-attach-list" style="display:flex; flex-wrap:wrap; gap:6px;">' + (obAttHtml || '<span style="font-size:12px; color:var(--text-muted);">No requirement files attached yet.</span>') + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="form-group">' +
            '<span class="form-label">Grant System Access Levels</span>' +
            '<div style="display:flex; flex-wrap:wrap; gap:8px;">' + roleBoxes + '</div>' +
          '</div>' +
          '<div class="modal-actions" style="margin-top:14px;">' +
            '<button type="submit" class="btn btn-primary">Create Employee &amp; Send Access Email</button>' +
          '</div>' +
        '</div>' +
      '</form>';
  }

  var atsUi = {
    stageFilter: 'All',
    reqStatusFilter: 'All',
    clientFilter: 'All',
    search: '',
    highlightedReqId: '',
    expandedCards: {},
    showArchivedHires: false
  };

  function normalizeReqStatusUi(raw) {
    var lc = String(raw || 'Open').trim().toLowerCase();
    if (lc === 'on hold' || lc === 'hold') return 'On Hold';
    if (lc === 'canceled' || lc === 'cancelled') return 'Canceled';
    if (lc === 'closed' || lc === 'filled') return 'Closed';
    return 'Open';
  }

  function reqStatusPillClassUi(status) {
    if (status === 'Open') return 'status-in';
    if (status === 'On Hold') return 'status-break';
    if (status === 'Canceled') return 'status-late';
    return 'status-out';
  }

  function renderCandidateDetailsModalHtml(candId, state) {
    var st = state || (Solari.Store && Solari.Store.getState ? Solari.Store.getState() : {});
    var tz = st.selectedTimezone || 'America/Los_Angeles';
    var reqs = st.requisitions || [];
    var cands = st.candidates || [];
    var c = cands.find(function (item) { return item && item.id === candId; });
    if (!c) {
      return '<div class="empty-state">Applicant record was not found or has been removed.</div>';
    }
    var req = reqs.find(function (r) { return r.id === c.reqId; });
    var stages = ['Applied', 'Screening', 'Interview', 'Offer', 'Onboarding', 'Hired'];
    var canManage = Solari.Store.hasPermission('manage_recruitment') || Solari.Store.hasPermission('add_users') || (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp());
    var stageOpts = stages.map(function (stName) {
      return '<option value="' + esc(stName) + '"' + (stName === c.stage ? ' selected' : '') + '>' + esc(stName) + '</option>';
    }).join('');
    var ctrBadge = c.contract
      ? '<span class="status-pill ' + (c.contract.status === 'Signed' ? 'status-in' : 'status-break') + '" style="padding:2px 8px; font-size:11px;">Contract: ' + esc(c.contract.status) + '</span>'
      : '<span class="status-pill status-out" style="padding:2px 8px; font-size:11px;">No Contract</span>';
    var examStatus = c.examApprovalStatus || 'Not Requested';
    var examCls = examStatus === 'Approved' ? 'status-in' : (examStatus === 'Rejected' ? 'status-late' : (examStatus === 'Pending Approval' || examStatus === 'Pending Exam' ? 'status-break' : 'status-out'));
    var examBadge = '<span class="status-pill ' + examCls + '" style="padding:2px 8px; font-size:11px;">Exam: ' + esc(examStatus) + '</span>';
    var showExamControls = canManage && (c.stage === 'Interview' || c.stage === 'Offer' || c.examAttachmentName || examStatus !== 'Not Requested');
    var hasContractorSigned = Boolean(c.contract && (c.contract.status === 'Signed' || c.contract.status === 'Pending CEO Signature' || c.contract.signedByCandidate || c.contract.contractAttachmentName));
    var allReqMet = hasContractorSigned;
    var appStatus = c.applicantStatus || 'Active';
    var appStatusCls = appStatus === 'Accepted' ? 'status-in' : ((appStatus === 'Rejected' || appStatus === 'Fail') ? 'status-late' : (appStatus === 'No Show' ? 'status-break' : (appStatus === 'Reprofiled' ? 'status-billable' : 'status-out')));
    var appStatusOpts = ['Active', 'Accepted', 'Fail', 'Rejected', 'No Show', 'Reprofiled'].map(function (as) {
      return '<option value="' + esc(as) + '"' + (as === appStatus ? ' selected' : '') + '>' + esc(as) + '</option>';
    }).join('');

    var candClient = (req && req.client) ? String(req.client).trim() : (c.client ? String(c.client).trim() : 'General Pool');
    var candWorkflow = String((req && req.assignedWorkflow) || c.workflow || 'General').trim() || 'General';
    var trainingDate = String(c.trainingStartDate || '').trim();
    var profileLines = [
      '<div><span class="muted">Client:</span> <strong>' + esc(candClient) + '</strong></div>',
      '<div><span class="muted">Client Workflow:</span> <strong>' + esc(candWorkflow) + '</strong></div>',
      trainingDate ? '<div><span class="muted">Training Start Date:</span> <strong>' + esc(trainingDate) + '</strong></div>' : '',
      c.email ? '<div><span class="muted">Email:</span> <strong>' + esc(c.email) + '</strong></div>' : '',
      (c.confirmationEmailSent === true
        ? '<div><span class="muted">Confirmation Email:</span> <strong style="color:var(--emerald);">Sent ✓</strong>' +
            (c.confirmationEmailSentAt ? ' <span class="muted">(' + esc(Solari.Time.formatDateInZone(c.confirmationEmailSentAt, tz || 'America/Los_Angeles') + ' ' + Solari.Time.formatTimeInZone(c.confirmationEmailSentAt, tz || 'America/Los_Angeles', false)) + ')</span>' : '') +
            (c.confirmationEmailProvider ? ' <span class="muted">via ' + esc(c.confirmationEmailProvider === 'cloudflare_email_service' ? 'Cloudflare Email' : c.confirmationEmailProvider) + '</span>' : '') +
          '</div>'
        : (c.confirmationEmailError
            ? '<div><span class="muted">Confirmation Email:</span> <strong style="color:var(--rose);">Failed</strong> <span class="muted">(' + esc(c.confirmationEmailError) + ')</span></div>'
            : '')),
      c.phone ? '<div><span class="muted">Phone:</span> <strong>' + esc(c.phone) + '</strong></div>' : '',
      c.address ? '<div><span class="muted">Address:</span> <strong>' + esc(c.address) + '</strong></div>' : '',
      c.currentRole ? '<div><span class="muted">Current Role:</span> <strong>' + esc(c.currentRole) + '</strong></div>' : '',
      c.experienceYears ? '<div><span class="muted">Experience:</span> <strong>' + esc(c.experienceYears) + ' yrs</strong></div>' : '',
      c.expectedSalary ? '<div><span class="muted">Expected Salary:</span> <strong>₱' + esc(c.expectedSalary) + '</strong></div>' : '',
      c.availableStartDate ? '<div><span class="muted">Available Start:</span> <strong>' + esc(c.availableStartDate) + '</strong></div>' : '',
      c.wfhSetup ? '<div><span class="muted">WFH Setup:</span> <strong>' + esc(c.wfhSetup) + '</strong></div>' : '',
      c.interviewStatus ? '<div><span class="muted">Status Note:</span> <strong>' + esc(c.interviewStatus) + '</strong></div>' : '',
      c.recruitmentNotes ? '<div style="margin-top:4px; padding:6px 8px; background:var(--surface-subtle); border-radius:6px;"><span class="muted">HR Recruitment Notes:</span> <strong>' + esc(c.recruitmentNotes) + '</strong></div>' : '',
      c.linkedinUrl ? '<div style="margin-top:4px;"><a href="' + esc(c.linkedinUrl) + '" target="_blank" rel="noopener noreferrer" style="color:var(--primary); text-decoration:underline; font-weight:600;">Profile / Portfolio ↗</a></div>' : '',
      c.coverNote ? '<div style="margin-top:6px; font-style:italic; color:var(--text-secondary);">“' + esc(c.coverNote) + '”</div>' : ''
    ].filter(Boolean).join('');

    var docsLines = [
      c.resumeName
        ? ((c.resumeBlobId || c.resumeData)
            ? '<div><button type="button" class="btn-ghost btn-xs" style="padding:0; font-weight:700; color:var(--primary); text-decoration:underline; cursor:pointer;" data-action="open-blob-att" data-blob-id="' + esc(c.resumeBlobId || '') + '" data-file-name="' + esc(c.resumeName) + '" data-fallback-url="' + esc(c.resumeData || '') + '">📎 Resume: ' + esc(c.resumeName) + ' ↗</button></div>'
            : '<div>📎 Resume: <strong>' + esc(c.resumeName) + '</strong></div>')
        : '<div class="muted">No resume attached.</div>',
      c.examAttachmentName ? '<div style="color:var(--emerald);">📝 Exam: <strong>' + esc(c.examAttachmentName) + '</strong> (' + esc(examStatus) + ')</div>' : '<div class="muted">Exam Status: ' + esc(examStatus) + '</div>',
      c.contract && c.contract.googleDocUrl ? '<div><a href="' + esc(c.contract.googleDocUrl) + '" target="_blank" rel="noopener noreferrer" style="font-weight:700; color:var(--primary); text-decoration:underline;">📄 Google Doc ↗</a></div>' : '',
      c.contract && c.contract.signingUrl ? '<div><a href="' + esc(c.contract.signingUrl) + '" target="_blank" rel="noopener noreferrer" style="font-weight:700; color:#991b1b; text-decoration:underline;">✍️ Contractor Sign (' + (c.contract.signedByCandidate ? 'Signed ✓' : 'Pending') + ') ↗</a></div>' : '',
      c.contract && c.contract.requireCeoSignature !== false && c.contract.ceoSigningUrl && Solari.Store.isAdminOrCeo()
        ? '<div><a href="' + esc(c.contract.ceoSigningUrl) + '" target="_blank" rel="noopener noreferrer" style="font-weight:700; color:#1e40af; text-decoration:underline;">👑 CEO Sign Link (' + (c.contract.ceoSignedBy ? 'Signed ✓' : 'Pending') + ') ↗</a></div>'
        : '',
      c.contract && (c.contract.requireCeoSignature !== false || c.contract.emailStatus)
        ? '<div style="margin-top:6px; display:flex; gap:4px; flex-wrap:wrap;">' +
            (c.contract.requireCeoSignature !== false
              ? '<span class="status-pill ' + (c.contract.signedByCandidate ? 'status-in' : 'status-out') + '" style="padding:1px 6px; font-size:10.5px;">Cand ' + (c.contract.signedByCandidate ? '✓' : 'Pending') + '</span>' +
                '<span class="status-pill ' + (c.contract.ceoSignedBy ? 'status-in' : 'status-out') + '" style="padding:1px 6px; font-size:10.5px;">CEO ' + (c.contract.ceoSignedBy ? '✓' : 'Pending') + '</span>'
              : '') +
            (c.contract.emailStatus
              ? '<span class="status-pill ' + (String(c.contract.emailStatus).indexOf('Sent') === 0 ? 'status-in' : 'status-out') + '" style="padding:1px 6px; font-size:10.5px;">Email: ' + esc(c.contract.emailStatus) + '</span>'
              : '') +
          '</div>'
        : ''
    ].filter(Boolean).join('');

      var reqOptsAlign = '<option value="" data-client="General Pool" data-workflow="General">General Pool (Unassigned)</option>' + reqs.map(function (r) {
        return '<option value="' + esc(r.id) + '" data-client="' + esc(r.client || '') + '" data-workflow="' + esc(r.assignedWorkflow || '') + '"' + (r.id === c.reqId ? ' selected' : '') + '>' +
          esc(r.title + ' (' + (r.client || 'Solari') + (r.assignedWorkflow ? (' · ' + r.assignedWorkflow) : '') + ')') +
        '</option>';
      }).join('');
      var hasMatchedReqWf = Boolean(req && req.assignedWorkflow);

    return '<div data-ats-detail-modal-cand-id="' + esc(c.id) + '">' +
      '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; padding-bottom:10px; border-bottom:1px solid var(--border);">' +
        '<div>' +
          '<div style="font-size:16px; font-weight:700;">' + esc(c.name) + '</div>' +
          '<div style="font-size:12.5px; color:var(--text-muted); margin-top:2px;">' +
            esc(req ? (req.title + ' · ' + candClient) : ('General Pool · ' + candClient)) +
            (candWorkflow ? (' · ' + esc(candWorkflow)) : '') +
            (c.email ? (' · ' + esc(c.email)) : '') +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px;">' +
            '<span class="status-pill status-billable" style="padding:2px 8px; font-size:11px;">Stage: ' + esc(c.stage) + '</span>' +
            '<span class="ats-client-chip">🏢 ' + esc(candClient) + '</span>' +
            '<span class="ats-wf-chip">⚙️ ' + esc(candWorkflow) + '</span>' +
            (trainingDate ? '<span class="status-pill status-in" style="padding:2px 8px; font-size:11px;">🎓 Training: ' + esc(trainingDate) + '</span>' : '') +
            (c.archived ? '<span class="status-pill status-out" style="padding:2px 8px; font-size:11px;">📦 Archived</span>' : '') +
            (examStatus !== 'Not Requested' ? examBadge : '') +
            ctrBadge +
            (appStatus !== 'Active' ? '<span class="status-pill ' + appStatusCls + '" style="padding:2px 8px; font-size:11px;">Status: ' + esc(appStatus) + '</span>' : '') +
            (c.linkedEmployeeId ? '<span class="status-pill status-in" style="padding:2px 8px; font-size:11px;">✓ Account Active</span>' : '') +
            (c.confirmationEmailSent === true
              ? '<span class="status-pill status-in" style="padding:2px 8px; font-size:11px;" title="' + esc('Provider: ' + (c.confirmationEmailProvider || 'cloudflare_email_service')) + '">✉️ Confirmation Sent</span>'
              : (c.confirmationEmailError
                  ? '<span class="status-pill status-late" style="padding:2px 8px; font-size:11px;" title="' + esc(c.confirmationEmailError) + '">⚠️ Confirmation Email Failed</span>'
                  : '')) +
          '</div>' +
        '</div>' +
        '<span class="status-pill status-in" style="padding:3px 10px; font-size:12px;">Score: ' + esc(c.examScore || c.score || '—') + '</span>' +
      '</div>' +
      (canManage
        ? '<div class="grid-2" style="margin-top:12px;">' +
            '<div class="form-group" style="margin:0;"><label class="form-label">Pipeline Stage</label><select class="select" data-action="ats-move-stage" data-cand-id="' + esc(c.id) + '">' + stageOpts + '</select></div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label">Applicant Status</label><select class="select" data-action="ats-set-applicant-status" data-cand-id="' + esc(c.id) + '">' + appStatusOpts + '</select></div>' +
          '</div>' +
          '<form id="form-cand-details-align" data-cand-id="' + esc(c.id) + '" style="margin-top:10px; padding:10px 12px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle);">' +
            '<div style="font-size:12px; font-weight:700; margin-bottom:8px;">Requisition Alignment &amp; Training Schedule</div>' +
            '<div class="grid-2" style="gap:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label">Assigned Requisition</label><select id="cand-detail-req" class="select">' + reqOptsAlign + '</select></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label">Training Start Date <span class="muted" style="font-weight:400;">(auto-archives Hired)</span></label><input id="cand-detail-training-date" class="input" type="date" value="' + esc(trainingDate) + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label">Client (from Requisition)</label><input id="cand-detail-client" class="input" type="text" value="' + esc(candClient) + '"' + (req ? ' readonly style="background:var(--bg-subtle);"' : '') + ' /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label">Client Workflow (from Requisition)</label><input id="cand-detail-workflow" class="input" type="text" value="' + esc(candWorkflow) + '"' + (hasMatchedReqWf ? ' readonly style="background:var(--bg-subtle);"' : '') + ' /></div>' +
            '</div>' +
            '<div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px; flex-wrap:wrap;">' +
              ((c.archived || c.applicantStatus === 'Rejected') ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ats-unarchive-cand" data-cand-id="' + esc(c.id) + '">Restore to Active Pipeline</button>' : '') +
              '<button type="submit" class="btn btn-primary btn-xs">Save Alignment &amp; Training Date</button>' +
            '</div>' +
          '</form>' +
          '<form id="form-cand-hr-notes" data-cand-id="' + esc(c.id) + '" style="margin-top:10px; padding:10px 12px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle);">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">' +
              '<span style="font-size:12px; font-weight:700;">HR Recruitment Notes</span>' +
              (c.recruitmentNotesUpdatedBy ? '<span class="muted" style="font-size:11px;">Updated by ' + esc(c.recruitmentNotesUpdatedBy) + '</span>' : '') +
            '</div>' +
            '<textarea id="cand-detail-hr-notes" class="textarea" rows="3" placeholder="Enter HR interview feedback, screening notes, assessment summary, or follow-up items...">' + esc(c.recruitmentNotes || '') + '</textarea>' +
            '<div style="display:flex; justify-content:flex-end; margin-top:6px;">' +
              '<button type="submit" class="btn btn-secondary btn-xs">Save HR Recruitment Notes</button>' +
            '</div>' +
          '</form>'
        : '') +
      '<div class="ats-detail-grid">' +
        '<div class="ats-detail-box">' +
          '<div style="font-weight:700; font-size:12.5px; margin-bottom:6px;">Applicant Profile &amp; Contact</div>' +
          '<div style="display:flex; flex-direction:column; gap:4px; font-size:12px;">' + (profileLines || '<div class="muted">No additional contact info provided.</div>') + '</div>' +
        '</div>' +
        '<div class="ats-detail-box">' +
          '<div style="font-weight:700; font-size:12.5px; margin-bottom:6px;">Documents, Exam &amp; Contract</div>' +
          '<div style="display:flex; flex-direction:column; gap:5px; font-size:12px;">' + docsLines + '</div>' +
        '</div>' +
      '</div>' +
      (canManage ? (function () {
        var ai = c.aiInterview || null;
        var defaultLvl = (ai && ai.level) ? ai.level : (Solari.Store.inferAiInterviewLevel ? Solari.Store.inferAiInterviewLevel(c, req) : 'agent');
        var expMs = ai ? (ai.expiresAt ? Date.parse(ai.expiresAt) : ((Date.parse(ai.invitedAt || '') || 0) + 24 * 60 * 60 * 1000)) : 0;
        var isAiExpired = Boolean(ai && (ai.status === 'expired' || ((ai.status === 'invited' || ai.status === 'in_progress') && expMs && Date.now() > expMs)));
        var aiSt = (ai && ai.status) ? (isAiExpired ? 'expired' : String(ai.status)) : 'not_sent';
        var aiStLabel = aiSt === 'scored' && ai.overallScore != null
          ? ('Scored · ' + Number(ai.overallScore).toFixed(1) + '/5')
          : (aiSt === 'completed' ? 'Completed' : (aiSt === 'in_progress' ? 'In Progress (1/1 Try)' : (aiSt === 'invited' ? 'Invited (24h · 1 Try)' : (aiSt === 'expired' ? 'Expired' : 'Not Sent'))));
        var aiStCls = aiSt === 'scored' ? 'status-in' : (aiSt === 'completed' || aiSt === 'invited' ? 'status-billable' : (aiSt === 'in_progress' ? 'status-break' : (aiSt === 'expired' ? 'status-late' : 'status-out')));
        var expRemainingTxt = '';
        if (ai && expMs && aiSt === 'invited') {
          var remMin = Math.max(0, Math.round((expMs - Date.now()) / 60000));
          var remH = Math.floor(remMin / 60);
          var remM = remMin % 60;
          expRemainingTxt = remH > 0 ? ('Expires in ' + remH + 'h ' + remM + 'm') : ('Expires in ' + remM + 'm');
        }
        var interviewActionBanner = (c.stage === 'Interview' && (!ai || !ai.inviteUrl || aiSt === 'expired'))
          ? '<div style="margin-bottom:8px; padding:8px 10px; border-radius:7px; background:#fffbeb; border:1px solid #fde68a; border-left:3px solid #d97706; font-size:11.5px; color:#78350f;">' +
              '<strong>🔔 Recruiter Action Needed:</strong> Applicant is in <strong>Interview</strong> stage — ' +
              (aiSt === 'expired' ? 'their previous AI Interview link expired. Regenerate &amp; send a fresh 24h (1-try) link.' : 'generate and email their AI Interview link (1 attempt · expires in 24 hours).') +
            '</div>'
          : '';
        var lvlOpts = [
          ['agent', 'Agent (7 Qs · ~10–11m)'],
          ['supervisor', 'Supervisor / TL (7 Qs · ~12–13m)'],
          ['manager', 'Manager / Ops Mgr (7 Qs · ~13–14m)']
        ].map(function (pair) {
          return '<option value="' + pair[0] + '"' + (defaultLvl === pair[0] ? ' selected' : '') + '>' + esc(pair[1]) + '</option>';
        }).join('');
        var studioSessionHref = 'ai-interview-studio.html' + (ai && ai.sessionId ? ('?' + ((aiSt === 'completed' || aiSt === 'scored') ? 'tab=reviews&' : '') + 'session=' + encodeURIComponent(ai.sessionId)) : '');
        var recBadge = '';
        if (ai && ai.recommendation) {
          var rKey = String(ai.recommendation).toLowerCase();
          var rLbl = rKey === 'strong_pass' ? 'Strong Pass' : (rKey === 'pass' ? 'Pass' : (rKey === 'review' ? 'Review' : 'Reject'));
          var rCls = rKey === 'strong_pass' || rKey === 'pass' ? 'status-in' : (rKey === 'review' ? 'status-break' : 'status-late');
          recBadge = '<span class="status-pill ' + rCls + '" style="font-size:10px; padding:1px 7px;">' + esc(rLbl) + '</span>';
        }
        var aiScoreSummaryHtml = (ai && (aiSt === 'scored' || aiSt === 'completed'))
          ? '<div style="margin-top:8px; padding:9px 11px; border-radius:8px; background:var(--surface, #fff); border:1px solid var(--border); font-size:11.5px; display:flex; flex-direction:column; gap:5px;">' +
              '<div style="display:flex; gap:12px; flex-wrap:wrap; align-items:center;">' +
                (ai.overallScore != null ? '<span><strong>Overall AI Score:</strong> <span class="tabular" style="font-size:13px; font-weight:800; color:#047857;">' + Number(ai.overallScore).toFixed(1) + ' / 5.0</span></span>' : '') +
                recBadge +
                (ai.salaryExtracted ? '<span>💰 <strong>Salary:</strong> ' + esc(ai.salaryExtracted) + '</span>' : '') +
                (ai.startDateExtracted ? '<span>📅 <strong>Start:</strong> ' + esc(ai.startDateExtracted) + '</span>' : '') +
                (Number(ai.tabSwitchCount || 0) > 0 ? '<span class="status-pill status-late" style="font-size:10px;">⚠️ ' + Number(ai.tabSwitchCount) + ' Tab Switch(es)</span>' : '') +
              '</div>' +
              (ai.summary ? '<div style="color:var(--text-secondary); white-space:pre-line; line-height:1.45;">' + esc(ai.summary) + '</div>' : '') +
            '</div>'
          : '';
        return '<div class="ats-ai-interview-box" style="margin-top:12px; padding:11px 13px; border:1px solid var(--border-strong, var(--border)); border-radius:9px; background:var(--surface-subtle);">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">' +
            '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">' +
              '<strong style="font-size:12.5px;">🎥 AI Initial Interview (1 Try · 24h Expiry)</strong>' +
              '<span class="status-pill ' + aiStCls + '" style="font-size:10.5px; padding:1px 7px;">AI Screen: ' + esc(aiStLabel) + '</span>' +
              recBadge +
              (ai && ai.emailSent ? '<span class="status-pill status-in" style="font-size:10px; padding:1px 6px;">✉️ Invite Emailed</span>' : '') +
            '</div>' +
            '<a href="' + esc(studioSessionHref) + '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs" style="font-weight:600;">' + ((aiSt === 'scored' || aiSt === 'completed') ? '⭐ Open Scorecard in Studio ↗' : 'Open Review in Studio ↗') + '</a>' +
          '</div>' +
          interviewActionBanner +
          aiScoreSummaryHtml +
          '<div style="display:flex; gap:8px; align-items:flex-end; flex-wrap:wrap;">' +
            '<div class="form-group" style="margin:0; flex:1 1 210px;">' +
              '<label class="form-label" for="cand-ai-level" style="font-size:11px;">Interview Track / Level</label>' +
              '<select id="cand-ai-level" class="select" style="font-size:12px; padding:6px 9px;">' + lvlOpts + '</select>' +
            '</div>' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="cand-generate-ai-interview" data-cand-id="' + esc(c.id) + '" style="height:32px;">' +
              (ai && ai.inviteUrl ? '↻ Regenerate Interview Link' : '🎥 Generate Interview Link') +
            '</button>' +
          '</div>' +
          (c.stage === 'Applied'
            ? '<label style="display:inline-flex; align-items:center; gap:6px; margin-top:7px; font-size:11.5px; color:var(--text-secondary); cursor:pointer;">' +
                '<input type="checkbox" id="cand-ai-move-screening" checked />' +
                '<span>Also move pipeline stage from <strong>Applied → Screening</strong> when generating link</span>' +
              '</label>'
            : '') +
          (ai && ai.inviteUrl
            ? '<div style="margin-top:9px; padding-top:9px; border-top:1px dashed var(--border); display:flex; flex-direction:column; gap:7px;">' +
                '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
                  '<input type="text" class="input tabular" id="cand-ai-invite-url" readonly value="' + esc(ai.inviteUrl) + '" style="flex:1 1 260px; font-size:11.5px; padding:5px 8px; background:var(--surface, #fff);" />' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="cand-copy-ai-interview-link" data-cand-id="' + esc(c.id) + '">📋 Copy Link</button>' +
                  '<button type="button" class="btn btn-emerald btn-xs" data-action="cand-email-ai-interview-invite" data-cand-id="' + esc(c.id) + '"' + (!c.email ? ' disabled title="Add candidate email first"' : '') + '>' +
                    (ai.emailSent ? '✉️ Resend Invite Email' : '✉️ Email Invite to Applicant') +
                  '</button>' +
                '</div>' +
                '<div style="font-size:11px; color:var(--text-muted); display:flex; gap:10px; flex-wrap:wrap;">' +
                  '<span>Track: <strong>' + esc(String(ai.level || 'agent').toUpperCase()) + '</strong></span>' +
                  '<span>Session: <code>' + esc(ai.sessionId || '—') + '</code></span>' +
                  '<span>Policy: <strong>1 Try · 24h Expiry</strong></span>' +
                  (expRemainingTxt ? '<span style="color:#b45309; font-weight:600;">⏱ ' + esc(expRemainingTxt) + '</span>' : '') +
                  (aiSt === 'expired' ? '<span style="color:var(--rose); font-weight:700;">⛔ Link Expired (applicant prompted to contact jp@solaristaffing.com)</span>' : '') +
                  (ai.invitedAt ? '<span>Created: ' + esc(Solari.Time.formatDateInZone(Date.parse(ai.invitedAt) || Date.now(), tz)) + '</span>' : '') +
                  (ai.emailError ? '<span style="color:var(--rose);">Email error: ' + esc(ai.emailError) + '</span>' : '') +
                '</div>' +
              '</div>'
            : '<div style="font-size:11.5px; color:var(--text-muted); margin-top:6px;">Generate a tokenized AI interview link (<strong>1 attempt only</strong>, expires in <strong>24 hours</strong>; expired links prompt the interviewee to contact <strong>jp@solaristaffing.com</strong> for consideration).</div>') +
        '</div>' +
        (function () {
          var ob = c.aiOnboarding || null;
          var obSt = (ob && ob.status) || '';
          var obDone = Number((ob && ob.completedCount) || 0);
          var obStLabel = obSt === 'activated' ? 'Activated'
            : (obSt === 'activated_rc_pending' ? 'Activated (Rocket.Chat Pending)'
            : (obSt === 'ready_for_verification' ? 'Ready for Verification'
            : (obSt === 'in_progress' ? ('In Progress (' + obDone + '/4)')
            : (obSt === 'invited' ? 'Invited' : 'Not Invited'))));
          var obStCls = obSt === 'activated' ? 'status-in'
            : (obSt === 'ready_for_verification' ? 'status-billable'
            : (obSt === 'in_progress' || obSt === 'activated_rc_pending' ? 'status-break' : 'status-out'));
          var titleLow = String((req && req.title) || c.roleApplied || '').toLowerCase();
          var defRole = (ob && ob.roleTrack) || (titleLow.indexOf('manager') !== -1 ? 'Manager' : (titleLow.indexOf('supervisor') !== -1 || titleLow.indexOf('lead') !== -1 ? 'Supervisor' : 'Agent'));
          var wfLow = [c.client, c.workflow, req && req.client, req && req.assignedWorkflow, req && req.title].join(' ').toLowerCase();
          var defTrack = (ob && ob.clientTrack) || (Solari.OnboardingSeeds && Solari.OnboardingSeeds.inferClientTrackForCandidate
            ? Solari.OnboardingSeeds.inferClientTrackForCandidate(c, req)
            : (wfLow.indexOf('final inspection') !== -1 ? 'ipermit-final-inspection' : (wfLow.indexOf('invoic') !== -1 ? 'ipermit-invoicing' : (wfLow.indexOf('mailing') !== -1 ? 'ipermit-mailing' : (wfLow.indexOf('permit') !== -1 && wfLow.indexOf('ipermit') !== -1 ? 'ipermit-permitting' : (wfLow.indexOf('ipermit') !== -1 ? 'ipermit-general' : 'solari-general'))))));
          var defChMap = {
            'ipermit-final-inspection': '#general, #announcements, #attendance, #ipermit-ops, #finalinspection',
            'ipermit-permitting': '#general, #announcements, #attendance, #ipermit-ops, #permitting',
            'ipermit-invoicing': '#general, #announcements, #attendance, #ipermit-ops, #invoicing',
            'ipermit-mailing': '#general, #announcements, #attendance, #ipermit-ops, #mailing',
            'ipermit-supervisor': '#general, #announcements, #attendance, #ipermit-ops, #leaders',
            'ipermit-general': '#general, #announcements, #attendance, #ipermit-ops',
            'solari-general': '#general, #announcements, #attendance'
          };
          var defChStr = (ob && Array.isArray(ob.rocketChatChannels) && ob.rocketChatChannels.length) ? ob.rocketChatChannels.join(', ') : (defChMap[defTrack] || '#general, #announcements, #attendance');
          var defStart = (ob && ob.startDate) || c.trainingStartDate || '';
          var obStudioHref = 'ai-onboarding-studio.html' + (ob && ob.sessionId ? ('?session=' + encodeURIComponent(ob.sessionId)) : '');
          var roleOpts = ['Agent', 'Supervisor', 'Manager'].map(function (r) {
            return '<option value="' + r + '"' + (defRole === r ? ' selected' : '') + '>' + r + '</option>';
          }).join('');
          var trackOpts = [
            ['ipermit-final-inspection', 'iPermit — Final Inspections'],
            ['ipermit-permitting', 'iPermit — Permitting'],
            ['ipermit-invoicing', 'iPermit — Invoicing'],
            ['ipermit-mailing', 'iPermit — Mailing & CF1R'],
            ['ipermit-supervisor', 'iPermit — Supervisor / Team Lead'],
            ['ipermit-general', 'iPermit — General Operations'],
            ['solari-general', 'General Solari (Internal / Non-Client)']
          ].map(function (p) {
            return '<option value="' + p[0] + '"' + (defTrack === p[0] ? ' selected' : '') + '>' + esc(p[1]) + '</option>';
          }).join('');
          return '<div class="ats-ai-interview-box" style="margin-top:10px; padding:11px 13px; border:1px solid var(--border-strong, var(--border)); border-radius:9px; background:var(--surface-subtle);">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">' +
              '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">' +
                '<strong style="font-size:12.5px;">🎓 AI Onboarding (4 Modules · Docs · Auto-Provisioning)</strong>' +
                '<span class="status-pill ' + obStCls + '" style="font-size:10.5px; padding:1px 7px;">' + esc(obStLabel) + '</span>' +
                (ob && ob.emailSent ? '<span class="status-pill status-in" style="font-size:10px; padding:1px 6px;">✉️ Invite Emailed</span>' : '') +
              '</div>' +
              '<a href="' + esc(obStudioHref) + '" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs" style="font-weight:600;">Open in Onboarding Studio ↗</a>' +
            '</div>' +
            '<div class="grid-2" style="gap:8px; margin-bottom:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="cand-ob-role" style="font-size:11px;">Role Track</label><select id="cand-ob-role" class="select" style="font-size:12px; padding:5px 8px;">' + roleOpts + '</select></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="cand-ob-track" style="font-size:11px;">Client Track</label><select id="cand-ob-track" class="select" style="font-size:12px; padding:5px 8px;">' + trackOpts + '</select></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="cand-ob-start" style="font-size:11px;">Target Start / Training Date</label><input id="cand-ob-start" type="date" class="input" style="font-size:12px; padding:5px 8px;" value="' + esc(defStart) + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="cand-ob-channels" style="font-size:11px;">Rocket.Chat Channels</label><input id="cand-ob-channels" type="text" class="input" style="font-size:12px; padding:5px 8px;" value="' + esc(defChStr) + '" /></div>' +
            '</div>' +
            '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
              ((c.stage === 'Offer' || c.stage === 'Onboarding' || c.stage === 'Hired') && (!ob || !ob.inviteUrl)
                ? '<button type="button" class="btn btn-emerald btn-xs" data-action="ats-start-onboarding" data-cand-id="' + esc(c.id) + '">🎓 Start Onboarding →</button>'
                : '') +
              '<button type="button" class="btn btn-primary btn-xs" data-action="cand-generate-onboarding" data-cand-id="' + esc(c.id) + '">' + (ob && ob.inviteUrl ? '↻ Regenerate Onboarding Link' : 'Generate Link Only') + '</button>' +
              (ob && ob.inviteUrl
                ? '<input type="text" class="input tabular" id="cand-ob-invite-url" readonly value="' + esc(ob.inviteUrl) + '" style="flex:1 1 220px; font-size:11.5px; padding:4px 8px; background:var(--surface, #fff);" />' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="cand-copy-onboarding-link" data-cand-id="' + esc(c.id) + '">📋 Copy Link</button>' +
                  '<button type="button" class="btn btn-emerald btn-xs" data-action="cand-email-onboarding-invite" data-cand-id="' + esc(c.id) + '"' + (!c.email ? ' disabled title="Add candidate email first"' : '') + '>' + (ob.emailSent ? '✉️ Resend Onboarding Invite' : '✉️ Email Onboarding Invite') + '</button>'
                : '') +
            '</div>' +
          '</div>';
        })() + '';
      })() : '') +
      '<div class="modal-actions" style="margin-top:14px; flex-wrap:wrap; justify-content:space-between;">' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
          (canManage
            ? (showExamControls
                ? '<button type="button" class="btn btn-secondary btn-xs" data-action="open-exam-modal" data-cand-id="' + esc(c.id) + '">' + (c.examAttachmentName ? 'Exam File' : 'Attach Exam') + '</button>'
                : '') +
              (showExamControls && c.examAttachmentName && c.examApprovalStatus !== 'Approved'
                ? '<button type="button" class="btn btn-emerald btn-xs" data-action="cand-approve-exam" data-cand-id="' + esc(c.id) + '">Approve Exam</button>'
                : '') +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="open-contract-modal" data-cand-id="' + esc(c.id) + '">' + (c.contract && c.contract.status === 'Signed' ? 'View Contract' : 'Contract Form') + '</button>' +
              (c.contract && !c.contract.ceoSignedBy && c.contract.requireCeoSignature !== false && Solari.Store.isAdminOrCeo()
                ? '<button type="button" class="btn btn-primary btn-xs" data-action="open-ceo-sign-modal" data-cand-id="' + esc(c.id) + '" title="Counter-Sign Contract as CEO">✍️ CEO Sign</button>'
                : '') +
              (c.contract
                ? '<button type="button" class="btn btn-secondary btn-xs" data-action="send-contract-google" data-cand-id="' + esc(c.id) + '" title="Create Google Doc & send E-Sign Email">' + (c.contract.emailStatus && String(c.contract.emailStatus).indexOf('Sent') === 0 ? 'Resend E-Sign Email' : 'Send E-Sign Email') + '</button>'
                : '') +
              (c.email
                ? '<button type="button" class="btn btn-secondary btn-xs" data-action="cand-send-confirmation-email" data-cand-id="' + esc(c.id) + '" title="Send Application Confirmation Email via Cloudflare">' + (c.confirmationEmailSent === true ? '✉️ Resend Confirmation' : '✉️ Send Confirmation Email') + '</button>'
                : '') +
              (c.contract && c.contract.signingUrl
                ? '<button type="button" class="btn btn-secondary btn-xs" data-action="copy-signing-link" data-cand-id="' + esc(c.id) + '" title="Copy Contractor E-Sign Link">Copy E-Sign Link</button>'
                : '') +
              (c.stage === 'Hired' && !c.linkedEmployeeId && allReqMet
                ? '<button type="button" class="btn btn-emerald btn-xs" data-action="onboard-hired-cand" data-cand-id="' + esc(c.id) + '">Add Employee →</button>'
                : '') +
              (c.linkedEmployeeId
                ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ats-view-linked-emp" data-emp-id="' + esc(c.linkedEmployeeId) + '">Profile →</button>'
                : '') +
              '<button type="button" class="btn btn-danger btn-xs" data-action="delete-cand" data-cand-id="' + esc(c.id) + '">Delete</button>'
            : (c.linkedEmployeeId
                ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ats-view-linked-emp" data-emp-id="' + esc(c.linkedEmployeeId) + '">Profile →</button>'
                : '')) +
        '</div>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Close</button>' +
      '</div>' +
    '</div>';
  }

  function renderRequisitionDetailsModalHtml(reqId, state) {
    var st = state || (Solari.Store && Solari.Store.getState ? Solari.Store.getState() : {});
    var reqs = st.requisitions || [];
    var cands = st.candidates || [];
    var anns = st.announcements || [];
    var r = reqs.find(function (item) { return item && item.id === reqId; });
    if (!r) {
      return '<div class="empty-state">Requisition record was not found or has been removed.</div>';
    }
    var canManage = Solari.Store.hasPermission('manage_recruitment') || Solari.Store.hasPermission('add_users') || (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp());
    var reqStatusOrder = ['Open', 'On Hold', 'Canceled', 'Closed'];
    var count = cands.filter(function (c) { return c && c.reqId === r.id; }).length;
    var hiredCount = cands.filter(function (c) { return c && c.reqId === r.id && c.stage === 'Hired'; }).length;
    var totalOpenings = Math.max(1, Number(r.openings || 1));
    var remaining = Math.max(0, totalOpenings - hiredCount);
    var reqStatus = normalizeReqStatusUi(r.status);
    if (reqStatus !== 'Canceled' && remaining === 0) reqStatus = 'Closed';
    var reqStatusCls = reqStatusPillClassUi(reqStatus);
    var hostOriginRec = (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin.indexOf('http') === 0)
      ? window.location.origin
      : (typeof window !== 'undefined' && window.SOLARI_ENV === 'qa' ? 'https://qa.solaristaffing.net' : 'https://erp.solaristaffing.net');
    var applyUrl = hostOriginRec + '/apply?req=' + encodeURIComponent(r.id);
    var salaryStr = r.salaryOffered ? formatPhp(r.salaryOffered) + '/mo' : '₱32,000.00/mo';
    var jdName = r.jobDescriptionName || r.resumeAttachmentName || '';
    var jdData = r.jobDescriptionData || r.resumeAttachmentData || '';
    var linkedAnn = anns.find(function (a) { return a && (a.requisitionId === r.id || (r.announcementId && a.id === r.announcementId)); }) || null;
    var reqStatusOpts = reqStatusOrder.map(function (stOpt) {
      return '<option value="' + esc(stOpt) + '"' + (stOpt === reqStatus ? ' selected' : '') + '>' + esc(stOpt) + '</option>';
    }).join('');
    return '<div data-ats-req-detail-modal-id="' + esc(r.id) + '">' +
      '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap; padding-bottom:10px; border-bottom:1px solid var(--border);">' +
        '<div>' +
          '<div style="font-size:16px; font-weight:700;">' + esc(r.title) + '</div>' +
          '<div style="font-size:12.5px; color:var(--text-muted); margin-top:2px;">' + esc(r.client || 'iPermit') + ' · ' + esc(r.location || 'Iloilo, PH') + ' · ' + esc(r.department || 'Delivery') + '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px;">' +
            '<span class="status-pill ' + reqStatusCls + '">' + esc(reqStatus) + (reqStatus === 'Closed' && remaining === 0 ? ' · All Hired' : '') + '</span>' +
            '<span class="status-pill status-in">' + esc(r.skillset || 'Non-Voice') + '</span>' +
            '<span class="ats-client-chip">🏢 ' + esc(r.client || 'iPermit') + '</span>' +
            (r.assignedWorkflow ? '<span class="ats-wf-chip">⚙️ ' + esc(r.assignedWorkflow) + '</span>' : '') +
            (linkedAnn ? '<span class="status-pill ' + (linkedAnn.archived ? 'status-out' : 'status-recruitcaster') + '">RecruitCaster: ' + (linkedAnn.archived ? 'Closed &amp; Archived' : 'Active') + '</span>' : '') +
          '</div>' +
        '</div>' +
        '<span class="status-pill ' + (remaining === 0 ? 'status-out' : 'status-in') + ' tabular" style="padding:3px 10px; font-size:12px;">' + remaining + ' open · ' + hiredCount + '/' + totalOpenings + ' hired</span>' +
      '</div>' +
      (canManage
        ? '<div class="form-group" style="margin-top:12px;"><label class="form-label">Requisition Status</label><select class="select" data-action="ats-set-req-status" data-req-id="' + esc(r.id) + '" style="max-width:240px;">' + reqStatusOpts + '</select></div>'
        : '') +
      '<div class="ats-detail-grid">' +
        '<div class="ats-detail-box">' +
          '<div style="font-weight:700; font-size:12.5px; margin-bottom:6px;">Role &amp; Compensation Details</div>' +
          '<div style="display:flex; flex-direction:column; gap:4px; font-size:12px;">' +
            '<div><span class="muted">Client:</span> <strong>' + esc(r.client || 'iPermit') + '</strong></div>' +
            (r.assignedWorkflow ? '<div>Client Workflow: <strong>' + esc(r.assignedWorkflow) + '</strong></div>' : '') +
            '<div class="tabular"><span class="muted">Salary:</span> <strong>' + esc(salaryStr) + '</strong>' + (r.includeInternetStipend ? ' · +Internet Stipend (' + esc(formatPhp(r.internetStipendAmount || 1500)) + ')' : '') + '</div>' +
            '<div><span class="muted">Hiring Manager:</span> <strong>' + esc(r.hiringManager || 'Solari Recruitment') + '</strong></div>' +
            '<div class="tabular"><span class="muted">Pipeline:</span> <strong>' + count + ' applicants (' + hiredCount + ' hired)</strong></div>' +
          '</div>' +
        '</div>' +
        '<div class="ats-detail-box">' +
          '<div style="font-weight:700; font-size:12.5px; margin-bottom:6px;">Job Description &amp; Overview</div>' +
          '<div style="display:flex; flex-direction:column; gap:5px; font-size:12px;">' +
            (jdName
              ? ('<div>📄 Job Description: ' + (jdData ? '<a href="' + esc(jdData) + '" download="' + esc(jdName) + '" target="_blank" rel="noopener noreferrer" style="font-weight:700; color:var(--primary); text-decoration:underline;">' + esc(jdName) + ' ↗</a>' : '<strong>' + esc(jdName) + '</strong>') + '</div>')
              : '<div class="muted">No Job Description file attached.</div>') +
            (r.jobDescriptionSummary ? '<div style="white-space:pre-line; color:var(--text-secondary);">' + esc(r.jobDescriptionSummary) + '</div>' : '<div class="muted">No additional role summary added.</div>') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-actions" style="margin-top:14px; flex-wrap:wrap; justify-content:space-between;">' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
          (reqStatus === 'Open' ? '<a class="btn btn-primary btn-xs" href="' + esc(applyUrl) + '" target="_blank" rel="noopener noreferrer">Apply Form ↗</a>' : '') +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="copy-req-apply-link" data-apply-url="' + esc(applyUrl) + '">Copy Apply Link</button>' +
          (canManage ? '<button type="button" class="btn btn-secondary btn-xs" data-action="open-edit-req-modal" data-req-id="' + esc(r.id) + '">Edit Requisition</button>' : '') +
          (canManage ? '<button type="button" class="btn btn-danger btn-xs" data-action="delete-req" data-req-id="' + esc(r.id) + '">Delete</button>' : '') +
        '</div>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Close</button>' +
      '</div>' +
    '</div>';
  }

  function renderRecruitment(state) {
    var reqs = state.requisitions || [];
    var cands = state.candidates || [];
    var stages = ['Applied', 'Screening', 'Interview', 'Offer', 'Onboarding', 'Hired'];
    var reqStatusOrder = ['Open', 'On Hold', 'Canceled', 'Closed'];
    var canManage = Solari.Store.hasPermission('manage_recruitment') || Solari.Store.hasPermission('add_users') || (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp());

    function getReqEffectiveStatus(r) {
      var hiredCount = cands.filter(function (c) { return c && c.reqId === r.id && (c.stage === 'Hired' || c.stage === 'Onboarding'); }).length;
      var totalOpenings = Math.max(1, Number(r.openings || 1));
      var remaining = Math.max(0, totalOpenings - hiredCount);
      var baseStatus = normalizeReqStatusUi(r.status);
      if (baseStatus !== 'Canceled' && remaining === 0) return 'Closed';
      return baseStatus;
    }

    var reqStatusCounts = { All: reqs.length, Open: 0, 'On Hold': 0, Canceled: 0, Closed: 0 };
    reqs.forEach(function (r) {
      var st = getReqEffectiveStatus(r);
      reqStatusCounts[st] = (reqStatusCounts[st] || 0) + 1;
    });
    var activeReqFilter = reqStatusCounts[atsUi.reqStatusFilter] !== undefined ? atsUi.reqStatusFilter : 'All';
    var reqStatusFilterPills = ['All'].concat(reqStatusOrder).map(function (st) {
      var isAct = activeReqFilter === st;
      return '<button type="button" class="ats-stage-pill' + (isAct ? ' is-active' : '') + '" data-action="ats-req-status-filter" data-status="' + esc(st) + '">' +
        '<span>' + esc(st === 'All' ? 'All Statuses' : st) + '</span>' +
        '<span class="ats-stage-count tabular">' + (reqStatusCounts[st] || 0) + '</span>' +
      '</button>';
    }).join('');

    var hostOriginRec = (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin.indexOf('http') === 0)
      ? window.location.origin
      : (typeof window !== 'undefined' && window.SOLARI_ENV === 'qa' ? 'https://qa.solaristaffing.net' : 'https://erp.solaristaffing.net');

    function renderSingleReqCard(r) {
      var count = cands.filter(function (c) { return c.reqId === r.id; }).length;
      var hiredCount = cands.filter(function (c) { return c.reqId === r.id && c.stage === 'Hired'; }).length;
      var totalOpenings = Math.max(1, Number(r.openings || 1));
      var remaining = Math.max(0, totalOpenings - hiredCount);
      var reqStatus = getReqEffectiveStatus(r);
      var reqStatusCls = reqStatusPillClassUi(reqStatus);
      var applyUrl = hostOriginRec + '/apply?req=' + encodeURIComponent(r.id);
      var salaryStr = r.salaryOffered ? formatPhp(r.salaryOffered) + '/mo' : '₱32,000.00/mo';
      var isHighlighted = atsUi.highlightedReqId && atsUi.highlightedReqId === r.id;
      return '<div class="ats-req-card-compact' + (isHighlighted ? ' is-highlighted ats-card-highlight' : '') + '" data-req-card-id="' + esc(r.id) + '">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">' +
          '<span class="status-pill ' + reqStatusCls + '" style="font-size:10px; padding:1px 7px;">' + esc(reqStatus) + (reqStatus === 'Closed' && remaining === 0 ? ' · All Hired' : '') + '</span>' +
          '<span class="tabular" style="font-size:11px; font-weight:700; color:' + (remaining === 0 ? 'var(--emerald)' : 'var(--text-muted)') + ';">' + remaining + '/' + totalOpenings + ' open</span>' +
        '</div>' +
        '<div style="min-width:0;">' +
          '<div title="' + esc(r.title) + '" style="font-weight:700; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(r.title) + '</div>' +
          '<div style="margin-top:4px; display:flex; gap:4px; flex-wrap:wrap; align-items:center;">' +
            '<span class="ats-client-chip">🏢 ' + esc(r.client || 'iPermit') + '</span>' +
            (r.assignedWorkflow ? '<span class="ats-wf-chip" title="' + esc(r.assignedWorkflow) + '">⚙️ ' + esc(r.assignedWorkflow) + '</span>' : '') +
            '<span class="status-pill status-in" style="font-size:9.5px; padding:1px 6px;">' + esc(r.skillset || 'Non-Voice') + '</span>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:var(--text-muted); padding-top:2px;">' +
          '<span class="tabular">' + count + ' applicants · ' + hiredCount + ' hired</span>' +
          '<span class="tabular" style="font-weight:600;">' + esc(salaryStr) + '</span>' +
        '</div>' +
        '<div class="ats-card-footer">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="copy-req-apply-link" data-apply-url="' + esc(applyUrl) + '">Copy Link</button>' +
          '<button type="button" class="ats-details-link" data-action="open-req-details-modal" data-req-id="' + esc(r.id) + '">Details ↗</button>' +
        '</div>' +
      '</div>';
    }

    var reqSectionsHtml = '';
    if (!reqs.length) {
      reqSectionsHtml = '<div class="card"><div class="empty-state">No requisitions created yet. Click "+ New Requisition" to post one.</div></div>';
    } else if (activeReqFilter === 'All') {
      reqSectionsHtml = reqStatusOrder.map(function (st) {
        var groupList = reqs.filter(function (r) { return getReqEffectiveStatus(r) === st; });
        if (!groupList.length) return '';
        return '<div class="ats-req-status-group">' +
          '<div class="ats-req-group-head">' +
            '<div style="display:flex; align-items:center; gap:8px;">' +
              '<span class="status-pill ' + reqStatusPillClassUi(st) + '">' + esc(st) + '</span>' +
              '<strong style="font-size:13px;">' + esc(st) + ' Requisitions (' + groupList.length + ')</strong>' +
            '</div>' +
            (st === 'Closed' ? '<span style="font-size:11.5px; color:var(--text-muted);">Auto-closed once all openings are Hired</span>' : '') +
          '</div>' +
          '<div class="ats-req-grid">' + groupList.map(renderSingleReqCard).join('') + '</div>' +
        '</div>';
      }).join('');
    } else {
      var filteredReqsBySt = reqs.filter(function (r) { return getReqEffectiveStatus(r) === activeReqFilter; });
      reqSectionsHtml = filteredReqsBySt.length
        ? '<div class="ats-req-grid">' + filteredReqsBySt.map(renderSingleReqCard).join('') + '</div>'
        : '<div class="card"><div class="empty-state">No requisitions categorized as "' + esc(activeReqFilter) + '".</div></div>';
    }

    function getCandClient(c) {
      var req = reqs.find(function (r) { return r.id === c.reqId; });
      return (req && req.client) ? String(req.client).trim() : (c.client ? String(c.client).trim() : 'General Pool');
    }
    function getCandWorkflow(c) {
      var req = reqs.find(function (r) { return r.id === c.reqId; });
      return String((req && req.assignedWorkflow) || c.workflow || 'General').trim() || 'General';
    }

    var activeCands = cands.filter(function (c) { return c && !c.archived && c.applicantStatus !== 'Rejected'; });
    var archivedHires = cands.filter(function (c) { return c && (!!c.archived || c.applicantStatus === 'Rejected'); });

    var searchQuery = String(atsUi.search || '').trim().toLowerCase();
    var searchFilteredCands = searchQuery
      ? activeCands.filter(function (c) {
          var req = reqs.find(function (r) { return r.id === c.reqId; });
          var hay = [c.name, c.email, c.interviewStatus, req ? req.title : '', getCandClient(c), getCandWorkflow(c)].join(' ').toLowerCase();
          return hay.indexOf(searchQuery) !== -1;
        })
      : activeCands;

    var clientCandCounts = { All: searchFilteredCands.length };
    var clientOrder = [];
    reqs.forEach(function (r) {
      if (r && r.client && clientOrder.indexOf(r.client) === -1) clientOrder.push(r.client);
    });
    searchFilteredCands.forEach(function (c) {
      var cl = getCandClient(c);
      if (clientOrder.indexOf(cl) === -1) clientOrder.push(cl);
      clientCandCounts[cl] = (clientCandCounts[cl] || 0) + 1;
    });
    var activeClientFilter = (atsUi.clientFilter && atsUi.clientFilter !== 'All' && clientOrder.indexOf(atsUi.clientFilter) !== -1)
      ? atsUi.clientFilter
      : 'All';
    var clientFilterPills = ['All'].concat(clientOrder).map(function (cl) {
      var isAct = activeClientFilter === cl;
      return '<button type="button" class="ats-stage-pill' + (isAct ? ' is-active' : '') + '" data-action="ats-client-filter" data-client="' + esc(cl) + '">' +
        '<span>' + esc(cl === 'All' ? 'All Clients' : cl) + '</span>' +
        '<span class="ats-stage-count tabular">' + (clientCandCounts[cl] || 0) + '</span>' +
      '</button>';
    }).join('');

    var filteredCands = activeClientFilter === 'All'
      ? searchFilteredCands
      : searchFilteredCands.filter(function (c) { return getCandClient(c) === activeClientFilter; });

    var stageCounts = { All: filteredCands.length };
    stages.forEach(function (st) {
      stageCounts[st] = filteredCands.filter(function (c) { return c.stage === st; }).length;
    });
    var visibleStages = (atsUi.stageFilter && atsUi.stageFilter !== 'All' && stages.indexOf(atsUi.stageFilter) !== -1)
      ? [atsUi.stageFilter]
      : stages;
    var isSingleStage = visibleStages.length === 1;

    var stageFilterPills = ['All'].concat(stages).map(function (st) {
      var activePill = (atsUi.stageFilter || 'All') === st;
      var label = st === 'All' ? 'All Stages' : st;
      return '<button type="button" class="ats-stage-pill' + (activePill ? ' is-active' : '') + '" data-action="ats-stage-filter" data-stage="' + esc(st) + '">' +
        '<span>' + esc(label) + '</span>' +
        '<span class="ats-stage-count tabular">' + (stageCounts[st] || 0) + '</span>' +
      '</button>';
    }).join('');

    function renderCandidateCard(c) {
      var req = reqs.find(function (r) { return r.id === c.reqId; });
      var cClient = getCandClient(c);
      var cWf = getCandWorkflow(c);
      var stageOpts = stages.map(function (st) {
        return '<option value="' + esc(st) + '"' + (st === c.stage ? ' selected' : '') + '>' + esc(st) + '</option>';
      }).join('');
      var ctrBadge = c.contract
        ? '<span class="status-pill ' + (c.contract.status === 'Signed' ? 'status-in' : 'status-break') + '" style="padding:1px 5px; font-size:9.5px;">Contract: ' + esc(c.contract.status) + '</span>'
        : '<span class="status-pill status-out" style="padding:1px 5px; font-size:9.5px;">No Contract</span>';
      var examStatus = c.examApprovalStatus || 'Not Requested';
      var examCls = examStatus === 'Approved' ? 'status-in' : (examStatus === 'Rejected' ? 'status-late' : (examStatus === 'Pending Approval' || examStatus === 'Pending Exam' ? 'status-break' : 'status-out'));
      var examBadge = '<span class="status-pill ' + examCls + '" style="padding:1px 5px; font-size:9.5px;">Exam: ' + esc(examStatus) + '</span>';
      var appStatus = c.applicantStatus || 'Active';
      var appStatusCls = appStatus === 'Accepted' ? 'status-in' : ((appStatus === 'Rejected' || appStatus === 'Fail') ? 'status-late' : (appStatus === 'No Show' ? 'status-break' : (appStatus === 'Reprofiled' ? 'status-billable' : 'status-out')));
      var appStatusOpts = ['Active', 'Accepted', 'Fail', 'Rejected', 'No Show', 'Reprofiled'].map(function (as) {
        return '<option value="' + esc(as) + '"' + (as === appStatus ? ' selected' : '') + '>' + esc(as) + '</option>';
      }).join('');
      var roleLabel = req ? req.title : 'General Pool';

      var aiInt = c.aiInterview || null;
      var aiExpMs = aiInt ? (aiInt.expiresAt ? Date.parse(aiInt.expiresAt) : ((Date.parse(aiInt.invitedAt || '') || 0) + 24 * 60 * 60 * 1000)) : 0;
      var aiIsExpired = Boolean(aiInt && (aiInt.status === 'expired' || ((aiInt.status === 'invited' || aiInt.status === 'in_progress') && aiExpMs && Date.now() > aiExpMs)));
      var aiEffStatus = aiInt ? (aiIsExpired ? 'expired' : (aiInt.status || 'not_sent')) : 'not_sent';
      var aiNeedsInviteInInterview = canManage && c.stage === 'Interview' && (!aiInt || !aiInt.inviteUrl || aiEffStatus === 'expired');
      var aiPillHtml = '';
      if (aiNeedsInviteInInterview) {
        aiPillHtml = '<button type="button" class="status-pill status-break" data-action="open-interview-ai-prompt" data-cand-id="' + esc(c.id) + '" style="padding:1px 6px; font-size:9.5px; border:1px solid #f59e0b; cursor:pointer; font-weight:700;" title="Click to generate &amp; send 24h single-attempt AI Interview link">' +
          (aiEffStatus === 'expired' ? '🔔 AI Link Expired · Resend' : '🔔 Send AI Interview Link') +
        '</button>';
      } else if (aiInt && aiEffStatus !== 'not_sent') {
        var aiRemShort = '';
        if (aiEffStatus === 'invited' && aiExpMs && aiExpMs > Date.now()) {
          var hrsLeft = Math.max(1, Math.ceil((aiExpMs - Date.now()) / 3600000));
          aiRemShort = ' · ' + hrsLeft + 'h left';
        }
        var aiCardTxt = (aiInt.overallScore != null)
          ? ('🎥 AI Screen: ' + Number(aiInt.overallScore).toFixed(1) + '/5')
          : ('🎥 AI Screen: ' + (aiEffStatus === 'in_progress' ? 'In Progress' : (aiEffStatus === 'completed' ? 'Completed' : (aiEffStatus === 'expired' ? 'Expired' : ('Invited' + aiRemShort)))));
        var aiCardCls = aiInt.overallScore != null
          ? (Number(aiInt.overallScore) >= 3.5 ? 'status-in' : (Number(aiInt.overallScore) >= 2.8 ? 'status-break' : 'status-late'))
          : (aiEffStatus === 'in_progress' ? 'status-break' : (aiEffStatus === 'expired' ? 'status-late' : 'status-billable'));
        aiPillHtml = '<span class="status-pill ' + aiCardCls + '" style="padding:1px 5px; font-size:9.5px;">' + esc(aiCardTxt) + '</span>';
      }
      var obCardPillHtml = '';
      if (c.aiOnboarding && c.aiOnboarding.sessionId) {
        var obC = c.aiOnboarding;
        var obCSt = obC.status || 'invited';
        var obCCnt = Number(obC.completedCount || 0);
        var obCTxt = obCSt === 'activated' ? '🎓 Active'
          : (obCSt === 'activated_rc_pending' ? '🎓 Active (RC)'
          : (obCSt === 'ready_for_verification' ? '🎓 Verify Docs'
          : ('🎓 Onboarding: ' + obCCnt + '/4')));
        var obCCls = obCSt === 'activated' ? 'status-in'
          : (obCSt === 'ready_for_verification' ? 'status-billable' : 'status-break');
        obCardPillHtml = '<span class="status-pill ' + obCCls + '" style="padding:1px 5px; font-size:9.5px;">' + esc(obCTxt) + '</span>';
      }

      return '<div class="kanban-card ats-card" data-cand-client="' + esc(cClient) + '" data-cand-workflow="' + esc(cWf) + '">' +
        '<div class="ats-card-compact">' +
          '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">' +
            '<div style="min-width:0;">' +
              '<strong title="' + esc(c.name) + '" style="font-size:12.5px; display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(c.name) + '</strong>' +
              '<div title="' + esc(roleLabel + (c.email ? ' · ' + c.email : '')) + '" style="font-size:11px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(roleLabel) + '</div>' +
            '</div>' +
            '<span class="status-pill status-in" style="padding:1px 5px; font-size:10px; flex-shrink:0;">' + esc(c.examScore || c.score || '—') + '</span>' +
          '</div>' +
          '<div style="margin-top:4px; display:flex; gap:4px; flex-wrap:wrap; align-items:center;">' +
            '<span class="ats-client-chip">' + esc(cClient) + '</span>' +
            '<span class="ats-wf-chip" title="' + esc(cWf) + '">' + esc(cWf) + '</span>' +
            (c.trainingStartDate ? '<span class="ats-wf-chip" style="background:#ecfdf5; border-color:#a7f3d0; color:#047857;">🎓 ' + esc(c.trainingStartDate) + '</span>' : '') +
          '</div>' +
          '<div style="margin-top:4px; display:flex; gap:4px; flex-wrap:wrap; align-items:center;">' +
            aiPillHtml + obCardPillHtml +
            (examStatus !== 'Not Requested' ? examBadge : '') + ctrBadge +
            (appStatus !== 'Active'
              ? '<span class="status-pill ' + appStatusCls + '" style="padding:1px 5px; font-size:9.5px;">Status: ' + esc(appStatus) + '</span>'
              : '') +
            (c.linkedEmployeeId
              ? '<span class="status-pill status-in" style="padding:1px 5px; font-size:9.5px;">✓ Account Active</span>'
              : '') +
          '</div>' +
          (canManage
            ? '<div class="ats-card-quick-row">' +
                '<select class="select" data-action="ats-move-stage" data-cand-id="' + esc(c.id) + '" aria-label="Pipeline stage">' + stageOpts + '</select>' +
                '<select class="select" data-action="ats-set-applicant-status" data-cand-id="' + esc(c.id) + '" aria-label="Applicant status">' + appStatusOpts + '</select>' +
              '</div>'
            : '') +
          '<div class="ats-card-footer">' +
            (c.aiOnboarding && c.aiOnboarding.sessionId && c.aiOnboarding.status === 'ready_for_verification'
              ? '<a href="ai-onboarding-studio.html?session=' + encodeURIComponent(c.aiOnboarding.sessionId) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">🔍 Verify &amp; Activate ↗</a>'
              : (c.linkedEmployeeId
                  ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ats-view-linked-emp" data-emp-id="' + esc(c.linkedEmployeeId) + '">Profile →</button>'
                  : (c.aiOnboarding && c.aiOnboarding.sessionId
                      ? '<a href="ai-onboarding-studio.html?session=' + encodeURIComponent(c.aiOnboarding.sessionId) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">🎓 Studio ↗</a>'
                      : ((c.stage === 'Offer' || c.stage === 'Onboarding') && canManage
                          ? '<button type="button" class="btn btn-emerald btn-xs" data-action="ats-start-onboarding" data-cand-id="' + esc(c.id) + '">Start Onboarding →</button>'
                          : '<span></span>')))) +
            '<button type="button" class="ats-details-link" data-action="open-cand-details-modal" data-cand-id="' + esc(c.id) + '">Details ↗</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    function renderStageBoardForList(candList) {
      var cols = visibleStages.map(function (stage) {
        var list = candList.filter(function (c) { return c.stage === stage; });
        var cardsHtml = list.map(renderCandidateCard).join('');
        return '<div class="kanban-col ats-col">' +
          '<div class="kanban-col-head ats-col-head"><strong>' + esc(stage) + '</strong><span class="status-pill status-out tabular">' + list.length + '</span></div>' +
          '<div class="ats-col-body">' + (cardsHtml || '<div style="font-size:12px; color:var(--text-muted); padding:10px 4px;">No candidates</div>') + '</div>' +
        '</div>';
      }).join('');
      return '<div class="kanban-board ats-board' + (isSingleStage ? ' is-single-stage' : '') + '">' + cols + '</div>';
    }

    var activeClientsInCands = clientOrder.filter(function (cl) {
      return filteredCands.some(function (c) { return getCandClient(c) === cl; });
    });
    var pipelineContentHtml = '';
    if (!filteredCands.length) {
      pipelineContentHtml = renderStageBoardForList([]);
    } else if (activeClientFilter === 'All' && activeClientsInCands.length > 1) {
      pipelineContentHtml = activeClientsInCands.map(function (cl) {
        var clientList = filteredCands.filter(function (c) { return getCandClient(c) === cl; });
        var wfSet = [];
        clientList.forEach(function (c) {
          var w = getCandWorkflow(c);
          if (wfSet.indexOf(w) === -1) wfSet.push(w);
        });
        return '<div class="ats-client-group-card" data-ats-client-group="' + esc(cl) + '">' +
          '<div class="ats-client-group-header">' +
            '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<span class="ats-client-chip" style="font-size:11px; padding:2px 9px;">' + esc(cl) + '</span>' +
              '<strong style="font-size:13.5px;">' + esc(cl) + ' Pipeline (' + clientList.length + ')</strong>' +
            '</div>' +
            '<div style="font-size:11.5px; color:var(--text-muted);">Workflows: ' + esc(wfSet.join(', ')) + '</div>' +
          '</div>' +
          renderStageBoardForList(clientList) +
        '</div>';
      }).join('');
    } else {
      pipelineContentHtml = renderStageBoardForList(filteredCands);
    }

    var archivedHiresHtml = '';
    if (atsUi.showArchivedHires) {
      var archivedRows = archivedHires.map(function (c) {
        var req = reqs.find(function (r) { return r.id === c.reqId; });
        return '<tr>' +
          '<td><strong>' + esc(c.name) + '</strong><div class="muted" style="font-size:11px;">' + esc(c.email || '') + '</div></td>' +
          '<td>' + esc(req ? req.title : 'General Pool') + '</td>' +
          '<td><span class="ats-client-chip">' + esc(getCandClient(c)) + '</span></td>' +
          '<td><span class="ats-wf-chip">' + esc(getCandWorkflow(c)) + '</span></td>' +
          '<td class="tabular">' + esc(c.trainingStartDate || '—') + '</td>' +
          '<td><span class="status-pill status-out" style="font-size:10.5px;">' + esc(c.archivedReason || 'Archived') + '</span></td>' +
          '<td style="text-align:right; white-space:nowrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="open-cand-details-modal" data-cand-id="' + esc(c.id) + '">Details ↗</button>' +
            (canManage ? ' <button type="button" class="btn btn-secondary btn-xs" data-action="ats-unarchive-cand" data-cand-id="' + esc(c.id) + '">Restore</button>' : '') +
          '</td>' +
        '</tr>';
      }).join('');
      archivedHiresHtml = '<div class="ats-archived-hires-wrap" id="ats-archived-hires-section">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap;">' +
          '<div>' +
            '<strong style="font-size:13px;">📦 Archived Candidates — Hired &amp; Rejected (' + archivedHires.length + ')</strong>' +
            '<div class="muted" style="font-size:11.5px;">Hired candidates archived on Training Start Date and candidates marked Rejected</div>' +
          '</div>' +
        '</div>' +
        (archivedHires.length
          ? '<div class="table-wrap"><table class="table"><thead><tr><th>Candidate</th><th>Requisition</th><th>Client</th><th>Client Workflow</th><th>Training Date</th><th>Status</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' + archivedRows + '</tbody></table></div>'
          : '<div class="empty-state">No archived candidates yet.</div>') +
      '</div>';
    }

    var pendingInterviewAiCands = canManage ? activeCands.filter(function (c) {
      if (!c || c.stage !== 'Interview') return false;
      var ai = c.aiInterview || null;
      if (!ai || !ai.inviteUrl) return true;
      var expMs = ai.expiresAt ? Date.parse(ai.expiresAt) : ((Date.parse(ai.invitedAt || '') || 0) + 24 * 60 * 60 * 1000);
      var expired = ai.status === 'expired' || ((ai.status === 'invited' || ai.status === 'in_progress') && expMs && Date.now() > expMs);
      return expired;
    }) : [];

    var pendingInterviewBannerHtml = pendingInterviewAiCands.length
      ? '<div class="card ats-interview-alert-banner">' +
          '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">' +
            '<div>' +
              '<div class="ats-interview-alert-title">🔔 Recruiter Action Needed: Send AI Interview Link (' + pendingInterviewAiCands.length + ')</div>' +
              '<div class="ats-interview-alert-sub">Applicants moved to <strong>Interview</strong> need an AI Interview link (<strong>1 attempt only · expires in 24 hours</strong>; expired links prompt applicants to contact <strong>jp@solaristaffing.com</strong>).</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:9px;">' +
            pendingInterviewAiCands.map(function (pc) {
              var pReq = reqs.find(function (r) { return r && r.id === pc.reqId; });
              var pAi = pc.aiInterview || null;
              var isExp = Boolean(pAi && pAi.inviteUrl);
              return '<div class="ats-interview-alert-chip">' +
                '<div>' +
                  '<strong>' + esc(pc.name) + '</strong>' +
                  '<span class="muted" style="font-size:11px;"> · ' + esc((pReq && pReq.title) || 'General Pool') + (isExp ? ' · Link Expired' : '') + '</span>' +
                '</div>' +
                '<button type="button" class="btn btn-primary btn-xs" data-action="open-interview-ai-prompt" data-cand-id="' + esc(pc.id) + '">' + (isExp ? '↻ Resend AI Link' : '🎥 Send AI Link') + '</button>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>'
      : '';

    var pendingOnboardingVerifyCands = canManage ? activeCands.filter(function (c) {
      if (!c || !c.aiOnboarding || !c.aiOnboarding.sessionId) return false;
      return c.aiOnboarding.status === 'ready_for_verification' || c.aiOnboarding.reverificationStatus === 'pending_reverify';
    }) : [];

    var pendingOnboardingVerifyBannerHtml = pendingOnboardingVerifyCands.length
      ? '<div class="card ats-interview-alert-banner" style="border-color:rgba(79,70,229,0.45); background:rgba(79,70,229,0.06);">' +
          '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">' +
            '<div>' +
              '<div class="ats-interview-alert-title" style="color:#4338ca;">🎓 Recruiter / HR Action Needed: Onboarding Ready for Verification (' + pendingOnboardingVerifyCands.length + ')</div>' +
              '<div class="ats-interview-alert-sub">New hires below finished all <strong>4/4 onboarding modules</strong> and are waiting for HR document verification &amp; ERP activation.</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:9px;">' +
            pendingOnboardingVerifyCands.map(function (oc) {
              var oReq = reqs.find(function (r) { return r && r.id === oc.reqId; });
              var oOb = oc.aiOnboarding || {};
              return '<div class="ats-interview-alert-chip" style="border-color:rgba(79,70,229,0.35);">' +
                '<div>' +
                  '<strong>' + esc(oc.name) + '</strong>' +
                  '<span class="muted" style="font-size:11px;"> · ' + esc((oReq && oReq.title) || oOb.clientTrackName || 'Onboarding') + ' · 4/4 Complete</span>' +
                '</div>' +
                '<a href="ai-onboarding-studio.html?session=' + encodeURIComponent(oOb.sessionId) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">🔍 Verify &amp; Activate ↗</a>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>'
      : '';

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Recruitment Hub (ATS)</h1>' +
          '<p class="page-subtitle">Job requisitions by status, Job Descriptions, RecruitCaster @all alerts &amp; client-categorized candidate pipelines</p>' +
        '</div>' +
        (canManage
          ? '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
              '<a href="ai-interview-studio.html" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🎥 AI Interview Studio ↗</a>' +
              '<a href="ai-onboarding-studio.html" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🎓 AI Onboarding Studio ↗</a>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="open-contract-bridge-setup">⚙ Google Docs &amp; Email Setup</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="open-req-modal">+ New Requisition</button>' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="open-cand-modal">+ Add Candidate</button>' +
            '</div>'
          : '') +
      '</div>' +

      pendingOnboardingVerifyBannerHtml +
      pendingInterviewBannerHtml +

      '<div class="card" style="margin-bottom:14px; padding:12px 14px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">' +
          '<div>' +
            '<strong style="font-size:13.5px;">Job Requisitions by Status</strong>' +
            '<div class="muted" style="font-size:11.5px;">Categorized as Open, On Hold, Canceled, or Closed (automatically closed once all openings are Hired)</div>' +
          '</div>' +
          '<div class="ats-stage-pills">' + reqStatusFilterPills + '</div>' +
        '</div>' +
      '</div>' +
      reqSectionsHtml +

      '<div class="card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:10px;">' +
          '<div>' +
            '<h2 class="card-title">Candidate Pipeline Stages (by Client &amp; Workflow)</h2>' +
            '<div class="muted" style="font-size:12px;">Categorized per client with workflow tags on every card · Click <strong>Details</strong> for full applicant profile · Moving to <strong>Hired</strong> auto-creates user account &amp; closes filled requisitions</div>' +
          '</div>' +
          '<div class="ats-toolbar">' +
            '<div class="ats-stage-pills">' + clientFilterPills + '</div>' +
            '<div class="ats-stage-pills">' + stageFilterPills + '</div>' +
            '<input id="ats-search-input" class="input ats-search-input" type="search" placeholder="Filter candidates, client, workflow..." value="' + esc(atsUi.search || '') + '" autocomplete="off" />' +
            '<button type="button" class="btn btn-xs ' + (atsUi.showArchivedHires ? 'btn-primary' : 'btn-secondary') + '" data-action="ats-toggle-archived-hires">📦 Archived (' + archivedHires.length + ')</button>' +
          '</div>' +
        '</div>' +
        pipelineContentHtml +
        archivedHiresHtml +
      '</div>';
  }

  var chatUi = {
    channel: 'general',
    toId: '',
    threadParentId: '',
    search: '',
    pinsOnly: false,
    mobileSidebarOpen: false
  };

  function getDmChannelId(idA, idB) {
    return [idA, idB].sort().join('::');
  }

  function formatChatTextHtml(raw, employees) {
    var safe = esc(raw || '');
    safe = safe.replace(/`([^`\n]+)`/g, '<code class="chat-inline-code">$1</code>');
    safe = safe.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    // Highlight multi-word employee @mentions longest-first so shorter prefixes don't split longer names
    var tokens = [];
    if (Array.isArray(employees) && employees.length) {
      var multiNames = employees
        .map(function (emp) { return emp && emp.name ? String(emp.name).trim() : ''; })
        .filter(function (nm) { return nm && nm.indexOf(' ') !== -1; })
        .sort(function (a, b) { return b.length - a.length; });
      multiNames.forEach(function (nm) {
        var escapedName = esc(nm).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        var fullRe = new RegExp('(^|\\s)(@' + escapedName + ')(?=[\\s.,!?:;)\'"]|$)', 'gi');
        safe = safe.replace(fullRe, function (_, lead, mention) {
          var idx = tokens.length;
          tokens.push('<span class="chat-mention">' + mention + '</span>');
          return lead + '\u0000M' + idx + '\u0000';
        });
      });
    }
    var blobTokens = [];
    safe = safe.replace(/\[📎 ([^\]]+)\]\(blob:(blob-[a-zA-Z0-9_-]+)\)/g, function (_, fileLabel, blobId) {
      var bIdx = blobTokens.length;
      blobTokens.push(
        '<button type="button" class="btn btn-secondary btn-xs" style="margin:3px 4px 0 0;" data-action="chat-open-blob" data-blob-id="' + blobId + '" data-file-name="' + fileLabel + '">📎 ' + fileLabel + '</button>'
      );
      return '\u0000B' + bIdx + '\u0000';
    });
    safe = safe.replace(/(^|\s)(@[A-Za-z0-9._-]+)/g, '$1<span class="chat-mention">$2</span>');
    safe = safe.replace(/\u0000M(\d+)\u0000/g, function (_, i) { return tokens[Number(i)] || ''; });
    safe = safe.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="chat-link">$1</a>');
    safe = safe.replace(/\u0000B(\d+)\u0000/g, function (_, i) { return blobTokens[Number(i)] || ''; });
    safe = safe.replace(/\n/g, '<br />');
    return safe;
  }

  var CHAT_AVATAR_PALETTE = ['#4f46e5', '#0284c7', '#059669', '#d97706', '#dc2626', '#7c3aed', '#0d9488', '#db2777'];
  function getAvatarBgColor(nameStr) {
    var str = String(nameStr || 'TM');
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return CHAT_AVATAR_PALETTE[h % CHAT_AVATAR_PALETTE.length];
  }

  function renderSingleChatMessage(m, opts) {
    var active = opts.active;
    var tz = opts.tz;
    if (m.isSystem) {
      return '<div class="chat-system-msg">' +
        '<span>👥 ' + esc(m.text) + '</span>' +
        '<span class="muted tabular">' + esc(Solari.Time.formatTimeInZone(m.at || Date.now(), tz, false)) + '</span>' +
      '</div>';
    }
    var isSelf = m.fromId === active.id;
    var replyList = opts.repliesByParent && opts.repliesByParent[m.id] ? opts.repliesByParent[m.id] : [];
    var canDelete = isSelf || opts.canManage;
    var isMentioningMe = Array.isArray(m.mentionedIds) && m.mentionedIds.indexOf(active.id) !== -1;
    var initials = m.fromInitials || String(m.fromName || 'TM').split(/\s+/).map(function (p) { return p[0] || ''; }).join('').slice(0, 2).toUpperCase() || 'TM';

    var reactionsHtml = (Array.isArray(m.reactions) && m.reactions.length)
      ? '<div class="chat-reactions">' +
          m.reactions.map(function (r) {
            var mine = Array.isArray(r.userIds) && r.userIds.indexOf(active.id) !== -1;
            return '<button type="button" class="chat-react-pill' + (mine ? ' active' : '') + '" data-action="chat-toggle-reaction" data-msg-id="' + esc(m.id) + '" data-emoji="' + esc(r.emoji) + '">' +
              '<span>' + esc(r.emoji) + '</span> <span class="tabular">' + (r.count || (r.userIds ? r.userIds.length : 1)) + '</span>' +
            '</button>';
          }).join('') +
        '</div>'
      : '';

    var threadBarHtml = (!opts.inThread && replyList.length > 0)
      ? '<button type="button" class="chat-thread-link" data-action="chat-open-thread" data-msg-id="' + esc(m.id) + '">' +
          '<span>💬 ' + replyList.length + ' ' + (replyList.length === 1 ? 'reply' : 'replies') + '</span>' +
          '<span class="muted">· View thread</span>' +
        '</button>'
      : '';

    var actionsHtml = '' +
      '<div class="chat-msg-actions">' +
        '<button type="button" class="chat-act-btn" title="React 👍" data-action="chat-toggle-reaction" data-msg-id="' + esc(m.id) + '" data-emoji="👍">👍</button>' +
        '<button type="button" class="chat-act-btn" title="React 🎉" data-action="chat-toggle-reaction" data-msg-id="' + esc(m.id) + '" data-emoji="🎉">🎉</button>' +
        '<button type="button" class="chat-act-btn" title="React 🔥" data-action="chat-toggle-reaction" data-msg-id="' + esc(m.id) + '" data-emoji="🔥">🔥</button>' +
        (!opts.inThread
          ? '<button type="button" class="chat-act-btn" title="Reply in thread" data-action="chat-open-thread" data-msg-id="' + esc(m.id) + '">💬</button>' +
            '<button type="button" class="chat-act-btn' + (m.isPinned ? ' active' : '') + '" title="' + (m.isPinned ? 'Unpin' : 'Pin message') + '" data-action="chat-toggle-pin" data-msg-id="' + esc(m.id) + '">📌</button>'
          : '') +
        (canDelete
          ? '<button type="button" class="chat-act-btn" title="Edit message" data-action="chat-edit-msg" data-msg-id="' + esc(m.id) + '">✏️</button>' +
            '<button type="button" class="chat-act-btn danger" title="Delete message" data-action="chat-delete-msg" data-msg-id="' + esc(m.id) + '">✕</button>'
          : '') +
      '</div>';

    return '<div class="chat-bubble' + (isSelf ? ' self' : '') + (m.isPinned && !opts.inThread ? ' pinned' : '') + (isMentioningMe ? ' mentioned-me' : '') + '">' +
      '<div class="chat-msg-row">' +
        '<div class="chat-msg-avatar" style="background:' + getAvatarBgColor(m.fromName || m.fromId) + ';">' + esc(initials) + '</div>' +
        '<div class="chat-msg-body">' +
          '<div class="chat-meta">' +
            '<strong>' + esc(m.fromName || 'Team Member') + '</strong>' +
            (m.source === 'slack' ? '<span class="chat-slack-badge" title="Imported from Slack API">Slack</span>' : '') +
            (isMentioningMe ? '<span class="chat-mention-inline-badge">@You</span>' : '') +
            (m.isPinned && !opts.inThread ? '<span class="chat-pin-badge">📌 Pinned</span>' : '') +
            ' · <span class="tabular">' + esc(Solari.Time.formatTimeInZone(m.at || Date.now(), tz, false)) + '</span>' +
            (m.editedAt ? ' <span class="chat-edited-tag">(edited)</span>' : '') +
          '</div>' +
          '<div class="chat-text">' + formatChatTextHtml(m.text, opts.allEmps) + '</div>' +
          reactionsHtml +
          threadBarHtml +
        '</div>' +
      '</div>' +
      actionsHtml +
    '</div>';
  }

  function getRocketChatRenderKey(state) {
    var rc = (Solari.Store && Solari.Store.getRocketChatConfig)
      ? Solari.Store.getRocketChatConfig()
      : { enabled: false, workspaceUrl: '', defaultPath: 'home', compactLayout: false };
    if (!(rc.enabled && rc.workspaceUrl)) return '';
    var active = Solari.Store && Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
    var canManage = Solari.Store && Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp();
    var isInstalledPwa = Boolean(Solari.UI && Solari.UI.isStandalonePwa && Solari.UI.isStandalonePwa());
    var isPopout = Boolean(global.SOLARI_CHAT_POPOUT) || isInstalledPwa;
    var embedUrl = (Solari.Store && Solari.Store.buildRocketChatEmbedUrl)
      ? Solari.Store.buildRocketChatEmbedUrl(rc)
      : rc.workspaceUrl;
    return [
      rc.enabled ? '1' : '0',
      embedUrl,
      isPopout ? '1' : '0',
      canManage ? '1' : '0',
      active ? active.id : ''
    ].join('|');
  }

  function renderRocketChatConfigModalHtml() {
    var rc = (Solari.Store && Solari.Store.getRocketChatConfig)
      ? Solari.Store.getRocketChatConfig()
      : { enabled: false, workspaceUrl: '', defaultPath: 'home', compactLayout: false };
    var hostOrigin = (global.location && global.location.origin && global.location.origin.indexOf('http') === 0)
      ? global.location.origin
      : (global.SOLARI_ENV === 'qa' ? 'https://qa.solaristaffing.net' : 'https://erp.solaristaffing.net');
    var cbHint = rc.workspaceUrl
      ? (rc.workspaceUrl + '/_oauth/google')
      : 'https://<your-workspace>.rocket.chat/_oauth/google';

    return '<form id="form-rc-config" class="form-stack">' +
      '<label style="display:flex; align-items:center; gap:8px; font-weight:600; cursor:pointer;">' +
        '<input type="checkbox" id="rc-enabled"' + (rc.enabled ? ' checked' : '') + ' />' +
        '<span>Enable Rocket.Chat as Solari Team Chat</span>' +
      '</label>' +
      '<div class="form-group">' +
        '<label class="form-label" for="rc-workspace-url">Rocket.Chat Cloud Workspace URL</label>' +
        '<input id="rc-workspace-url" class="input" type="url" placeholder="https://solari.rocket.chat" value="' + esc(rc.workspaceUrl || '') + '" />' +
        '<div class="muted" style="font-size:11.5px; margin-top:4px;">Your Rocket.Chat Cloud URL or custom domain (e.g. <code>https://chat.solaristaffing.net</code>).</div>' +
      '</div>' +
      '<div class="form-group">' +
        '<label class="form-label" for="rc-default-path">Default Channel / Landing Path</label>' +
        '<input id="rc-default-path" class="input" type="text" placeholder="home" value="' + esc(rc.defaultPath || 'home') + '" />' +
        '<div class="muted" style="font-size:11.5px; margin-top:4px;">Examples: <code>home</code>, <code>channel/general</code>, or <code>channel/operations</code>.</div>' +
      '</div>' +
      '<label style="display:flex; align-items:center; gap:8px; cursor:pointer; font-size:13px;">' +
        '<input type="checkbox" id="rc-compact-layout"' + (rc.compactLayout ? ' checked' : '') + ' />' +
        '<span>Compact single-channel embed (<code>?layout=embedded</code>, hides Rocket.Chat left channel sidebar)</span>' +
      '</label>' +
      '<div class="form-group">' +
        '<label class="form-label" for="rc-sentinel-webhook">Sentinel Bot Alert Webhook URL (Optional)</label>' +
        '<input id="rc-sentinel-webhook" class="input" type="url" placeholder="https://chat.solaristaffing.net/hooks/..." value="' + esc(rc.sentinelWebhookUrl || '') + '" />' +
        '<div class="muted" style="font-size:11.5px; margin-top:4px;">Incoming Rocket.Chat webhook where <strong>Solari Sentinel Bot</strong> posts automatic sign-out / unauthorized status-change alerts.</div>' +
      '</div>' +
      '<div class="rc-setup-checklist">' +
        '<div style="font-weight:700; margin-bottom:6px;">Rocket.Chat Cloud Setup Checklist</div>' +
        '<ol style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px; font-size:12px;">' +
          '<li>Create your workspace at <strong>cloud.rocket.chat</strong>.</li>' +
          '<li><strong>Google OAuth:</strong> In Rocket.Chat <em>Admin → Workspace → Settings → OAuth → Google</em>, paste your Google Client ID/Secret. Callback URL: <code>' + esc(cbHint) + '</code></li>' +
          '<li><strong>Allow ERP Iframe:</strong> In Rocket.Chat <em>Admin → Workspace → Settings → General → Iframe Integration</em>, turn <strong>OFF</strong> “Restrict access inside any Iframe” (or allow <code>' + esc(hostOrigin) + '</code> &amp; <code>https://erp.solaristaffing.net</code>).</li>' +
          '<li>Save here — changes sync to Cloudflare so all logged-in team members see Rocket.Chat automatically.</li>' +
        '</ol>' +
      '</div>' +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="rc-config-cancel">Cancel</button>' +
        '<button type="submit" class="btn btn-primary">Save &amp; Apply Rocket.Chat</button>' +
      '</div>' +
    '</form>';
  }

  function renderTeamChat(state) {
    var active = Solari.Store.getActiveEmployee();
    var tz = state.selectedTimezone;
    var allEmps = state.employees || [];
    var canLead = Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp();
    var canManage = Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp();
    var canConfigureRc = canManage || global.SOLARI_ENV === 'qa';
    var canImportSlack = Boolean(Solari.SlackImporter) && (canLead || global.SOLARI_ENV === 'qa');
    var isInstalledPwa = Boolean(Solari.UI && Solari.UI.isStandalonePwa && Solari.UI.isStandalonePwa());
    var isPopout = Boolean(global.SOLARI_CHAT_POPOUT) || isInstalledPwa;
    var notifPerm = (Solari.UI && Solari.UI.getDesktopNotificationPermission) ? Solari.UI.getDesktopNotificationPermission() : 'default';
    var canInstallApp = Boolean(Solari.UI && Solari.UI.canInstallDesktopChat && Solari.UI.canInstallDesktopChat());
    var alertsOn = (Solari.UI && typeof Solari.UI.isNotificationsEnabled === 'function') ? Solari.UI.isNotificationsEnabled() : true;
    var rc = (Solari.Store && Solari.Store.getRocketChatConfig)
      ? Solari.Store.getRocketChatConfig()
      : { enabled: false, workspaceUrl: '', defaultPath: 'home', compactLayout: false };

    if (rc.enabled && rc.workspaceUrl) {
      var embedUrl = Solari.Store.buildRocketChatEmbedUrl(rc);
      var directUrl = Solari.Store.buildRocketChatEmbedUrl(rc, { fullWorkspace: true });
      var rcRenderKey = getRocketChatRenderKey(state);
      var rcHost = '';
      try {
        rcHost = new URL(rc.workspaceUrl).host;
      } catch (e) {
        rcHost = rc.workspaceUrl;
      }
      var rcHeaderHtml = isPopout
        ? '<div class="chat-popout-bar">' +
            '<div class="chat-popout-brand">' +
              '<div class="chat-msg-avatar" style="width:28px;height:28px;font-size:11px;background:#f5455c;">RC</div>' +
              '<div><strong>Solari · Rocket.Chat</strong> <span class="chat-ws-badge is-live">● ' + esc(rcHost) + '</span></div>' +
            '</div>' +
            '<div class="chat-popout-actions">' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="rc-start-video">📹 Video Call</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="rc-reload-iframe">↻ Reload</button>' +
              '<a class="btn btn-secondary btn-xs" href="' + esc(directUrl) + '" target="_blank" rel="noopener noreferrer">↗ New Tab</a>' +
              '<button type="button" class="btn btn-ghost btn-xs" data-action="chat-open-full-erp">Full ERP ↗</button>' +
            '</div>' +
          '</div>'
        : '<div class="page-header rc-embed-header">' +
            '<div>' +
              '<h1 class="page-title">Team Chat · Rocket.Chat <span class="chat-ws-badge is-live">● Rocket.Chat Live</span></h1>' +
              '<p class="page-subtitle">Workspace: <strong>' + esc(rcHost) + '</strong> · Real-time persistent chat &amp; floating pop-up across ERP tabs</p>' +
            '</div>' +
            '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="rc-start-video" title="Launch live Jitsi Video Conference for this room">📹 Start Video Call</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="rc-reload-iframe" title="Reload embedded Rocket.Chat view">↻ Reload</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-popout-window" title="Open Rocket.Chat in a standalone window">↗ Pop Out Window</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-float-pip" title="Float Rocket.Chat always-on-top outside the browser">📌 Float Outside Browser</button>' +
              '<a class="btn btn-primary btn-sm" href="' + esc(directUrl) + '" target="_blank" rel="noopener noreferrer">↗ Open in New Tab</a>' +
              (canConfigureRc
                ? '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-use-cloudflare" title="Switch instantly to always-on Cloudflare Durable Objects + D1 Team Chat (zero Docker needed)">⚡ Switch to Cloudflare 24/7 Chat</button>' +
                  '<button type="button" class="btn btn-secondary btn-sm" data-action="rc-open-config">⚙ Rocket.Chat Setup</button>'
                : '') +
            '</div>' +
          '</div>';

      return '' +
        rcHeaderHtml +
        '<div class="card rc-embed-shell">' +
          (isPopout
            ? '<iframe id="rc-iframe-frame" class="rc-embed-frame" src="' + esc(embedUrl) + '" data-rc-key="' + esc(rcRenderKey) + '" title="Solari Rocket.Chat Workspace" allow="camera; microphone; fullscreen; display-capture; clipboard-read; clipboard-write; autoplay" referrerpolicy="strict-origin-when-cross-origin"></iframe>'
            : '<div id="rc-embed-slot" class="rc-embed-slot"></div>') +
          '<div class="rc-embed-foot">' +
            '<span>Real-time pop-up active on all tabs via the bottom-right <strong>💬 Team Chat</strong> button · First time signing in? Click <strong>Open in New Tab</strong> once or use Google OAuth.</span>' +
            '<a class="btn btn-secondary btn-xs" href="' + esc(directUrl) + '" target="_blank" rel="noopener noreferrer">Open Rocket.Chat ↗</a>' +
          '</div>' +
        '</div>';
    }

    if (rc.enabled && !rc.workspaceUrl) {
      return '' +
        '<div class="page-header">' +
          '<div>' +
            '<h1 class="page-title">Team Chat · Rocket.Chat Setup Required</h1>' +
            '<p class="page-subtitle">Rocket.Chat is enabled, awaiting your Rocket.Chat Cloud workspace URL.</p>' +
          '</div>' +
        '</div>' +
        '<div class="card rc-setup-card" style="padding:24px; max-width:680px;">' +
          '<h3 style="margin:0 0 8px;">Connect Your Rocket.Chat Cloud Workspace</h3>' +
          '<p class="muted" style="margin:0 0 14px;">Rocket.Chat replacement mode is enabled, but no workspace URL has been configured yet.</p>' +
          (canConfigureRc
            ? '<button type="button" class="btn btn-primary" data-action="rc-open-config">⚙ Configure Rocket.Chat URL</button>'
            : '<div class="muted">Please ask a Manager or Admin to enter the Rocket.Chat workspace URL.</div>') +
        '</div>';
    }

    var unreadSummary = (Solari.Store.getChatUnreadSummary)
      ? Solari.Store.getChatUnreadSummary(active.id)
      : { totalUnread: 0, totalMentions: 0, byChannel: {}, activeMentionAlerts: [], chatNotifications: [] };

    var channels = (state.chatChannels || []).filter(function (c) {
      if (!c) return false;
      if (Solari.Store && typeof Solari.Store.canUserAccessChannel === 'function') {
        return Solari.Store.canUserAccessChannel(c, active.id);
      }
      if (c.leadOnly && !canLead) return false;
      if (c.isPrivate && (!Array.isArray(c.memberIds) || c.memberIds.indexOf(active.id) === -1)) return false;
      return true;
    });
    if (!channels.length) {
      channels = [{ slug: 'general', name: 'general', topic: 'Company-Wide', isPrivate: false }];
    }

    var dmPeer = chatUi.toId ? allEmps.find(function (e) { return e.id === chatUi.toId; }) : null;
    var activeChannelObj = !dmPeer
      ? (channels.find(function (c) { return c.slug === chatUi.channel; }) || channels[0])
      : null;
    var activeChannelKey = dmPeer ? ('dm:' + getDmChannelId(active.id, dmPeer.id)) : (activeChannelObj ? activeChannelObj.slug : 'general');
    var activeTitle = dmPeer
      ? ('Direct Message · ' + dmPeer.name)
      : ((activeChannelObj && activeChannelObj.isPrivate ? '🔒 ' : '#') + (activeChannelObj ? activeChannelObj.name : activeChannelKey));
    var activeTopic = dmPeer
      ? (dmPeer.role || dmPeer.department || 'Direct message')
      : ((activeChannelObj && (activeChannelObj.topic || activeChannelObj.description)) || '');

    var allChannelMessages = (state.chatMessages || []).filter(function (m) {
      return m && m.channel === activeChannelKey;
    });

    var repliesByParent = {};
    var topMessages = [];
    allChannelMessages.forEach(function (m) {
      if (m.parentId) {
        repliesByParent[m.parentId] = repliesByParent[m.parentId] || [];
        repliesByParent[m.parentId].push(m);
      } else {
        topMessages.push(m);
      }
    });

    var pinnedCount = topMessages.filter(function (m) { return m.isPinned; }).length;
    var searchQ = String(chatUi.search || '').trim().toLowerCase();
    var visibleMessages = topMessages.filter(function (m) {
      if (chatUi.pinsOnly && !m.isPinned) return false;
      if (!searchQ) return true;
      var inSelf = String(m.text || '').toLowerCase().indexOf(searchQ) !== -1 ||
        String(m.fromName || '').toLowerCase().indexOf(searchQ) !== -1;
      if (inSelf) return true;
      var reps = repliesByParent[m.id] || [];
      return reps.some(function (r) {
        return String(r.text || '').toLowerCase().indexOf(searchQ) !== -1 ||
          String(r.fromName || '').toLowerCase().indexOf(searchQ) !== -1;
      });
    });

    var msgCountByChannel = {};
    (state.chatMessages || []).forEach(function (m) {
      if (m && !m.parentId) {
        msgCountByChannel[m.channel] = (msgCountByChannel[m.channel] || 0) + 1;
      }
    });

    var channelButtonsHtml = channels.map(function (c) {
      var sel = !dmPeer && activeChannelKey === c.slug;
      var cnt = msgCountByChannel[c.slug] || 0;
      var chUnread = (unreadSummary.byChannel && unreadSummary.byChannel[c.slug]) || { unread: 0, mentions: 0 };
      return '<button type="button" class="chat-channel-btn' + (sel ? ' active' : '') + (chUnread.unread > 0 && !sel ? ' has-unread' : '') + '" data-action="chat-select-channel" data-channel="' + esc(c.slug) + '">' +
        '<span class="chat-ch-prefix">' + (c.isPrivate ? '🔒' : '#') + '</span>' +
        '<span class="chat-ch-name">' + esc(c.name) + '</span>' +
        (c.source === 'slack' ? '<span class="chat-slack-mini" title="Imported from Slack">S</span>' : '') +
        (chUnread.mentions > 0 && !sel
          ? '<span class="chat-mention-pill tabular">@' + chUnread.mentions + '</span>'
          : (chUnread.unread > 0 && !sel
            ? '<span class="chat-unread-pill tabular">' + chUnread.unread + '</span>'
            : (cnt > 0 ? '<span class="chat-ch-count tabular">' + cnt + '</span>' : ''))) +
      '</button>';
    }).join('');

    var peerButtons = allEmps.filter(function (e) { return e.id !== active.id; }).map(function (e) {
      var isWsOnline = Boolean(Solari.ChatRealtime && Solari.ChatRealtime.isOnlineUser && Solari.ChatRealtime.isOnlineUser(e.id));
      var isOpen = isWsOnline || !!Solari.Store.getOpenShift(e.id);
      var sel = dmPeer && dmPeer.id === e.id;
      var dmKey = 'dm:' + getDmChannelId(active.id, e.id);
      var cnt = msgCountByChannel[dmKey] || 0;
      var dmUnread = (unreadSummary.byChannel && unreadSummary.byChannel[dmKey]) || { unread: 0, mentions: 0 };
      return '<button type="button" class="chat-channel-btn' + (sel ? ' active' : '') + (dmUnread.unread > 0 && !sel ? ' has-unread' : '') + '" data-action="chat-select-dm" data-emp-id="' + esc(e.id) + '">' +
        '<span class="dot" style="background:' + (isOpen ? 'var(--emerald)' : '#94a3b8') + '; display:inline-block; width:8px; height:8px; border-radius:999px; margin-right:6px; flex-shrink:0;"></span>' +
        '<span class="chat-ch-name">' + esc(e.name) + '</span>' +
        (dmUnread.unread > 0 && !sel
          ? '<span class="chat-mention-pill tabular">' + dmUnread.unread + '</span>'
          : (cnt > 0 ? '<span class="chat-ch-count tabular">' + cnt + '</span>' : '')) +
      '</button>';
    }).join('');

    var recentChatNotifs = (unreadSummary.chatNotifications || []).slice(0, 5);
    var leftNotifsHtml = '' +
      '<div class="chat-left-notifs" id="chat-left-notifs-panel">' +
        '<div class="chat-sidebar-head" style="gap:6px; flex-wrap:wrap;">' +
          '<div class="field-label" style="margin:0;">Alerts' + (unreadSummary.totalMentions > 0 ? ' <span class="chat-mention-pill tabular">@' + unreadSummary.totalMentions + '</span>' : '') + '</div>' +
          '<button type="button" class="notif-switch-card ' + (alertsOn ? 'is-on' : 'is-off') + '" data-action="toggle-notifications" role="switch" aria-checked="' + String(alertsOn) + '" title="Turn pop-up &amp; mention notifications ON or OFF">' +
            '<span class="notif-toggle-track"><span class="notif-toggle-thumb"></span></span>' +
            '<span>' + (alertsOn ? 'ON' : 'OFF') + '</span>' +
          '</button>' +
        '</div>' +
        '<div style="margin-bottom:6px;">' +
          '<button type="button" class="chat-desktop-pill ' + (notifPerm === 'granted' ? 'on' : (notifPerm === 'denied' ? 'blocked' : 'off')) + '" data-action="chat-enable-desktop-alerts" title="Activate or check OS desktop notifications">' +
            (notifPerm === 'granted' ? '🔔 Browser Desktop ON' : (notifPerm === 'denied' ? '🔕 Browser Blocked' : '🔔 Enable Desktop Alerts')) +
          '</button>' +
        '</div>' +
        (recentChatNotifs.length
          ? '<div class="chat-left-notif-list">' +
              recentChatNotifs.map(function (n) {
                var chTag = String(n.chatChannel || 'general').indexOf('dm:') === 0 ? 'DM' : ('#' + (n.chatChannel || 'general'));
                return '<button type="button" class="chat-left-notif-item' + (!n.read ? ' unread' : '') + '" data-action="chat-jump-mention" data-notif-id="' + esc(n.id) + '" data-channel="' + esc(n.chatChannel || 'general') + '" data-from-id="' + esc(n.fromId || '') + '">' +
                  '<div class="chat-left-notif-head"><strong>' + esc(n.fromName || 'Teammate') + '</strong> <span class="chat-left-notif-ch">' + esc(chTag) + '</span></div>' +
                  '<div class="chat-left-notif-msg">' + esc(n.message || '') + '</div>' +
                '</button>';
              }).join('') +
            '</div>'
          : '<div class="chat-left-notif-empty">No @mentions or DM alerts yet.</div>') +
      '</div>';

    var activeChannelMembers = (!dmPeer && Solari.Store.getChannelMembers)
      ? Solari.Store.getChannelMembers(activeChannelKey)
      : [];

    var lastDateLbl = '';
    var msgsHtml = visibleMessages.map(function (m) {
      var dateKey = Solari.Time.getDateKeyInZone(m.at || Date.now(), tz);
      var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz);
      var yestKey = Solari.Time.shiftDateKey(todayKey, -1);
      var dateLbl = dateKey === todayKey ? 'Today' : (dateKey === yestKey ? 'Yesterday' : dateKey);
      var sepHtml = '';
      if (dateLbl !== lastDateLbl) {
        lastDateLbl = dateLbl;
        sepHtml = '<div class="chat-date-divider"><span>' + esc(dateLbl) + '</span></div>';
      }
      return sepHtml + renderSingleChatMessage(m, {
        active: active,
        tz: tz,
        allEmps: allEmps,
        canManage: canManage,
        repliesByParent: repliesByParent,
        inThread: false
      });
    }).join('');

    var threadParent = chatUi.threadParentId
      ? allChannelMessages.find(function (m) { return m.id === chatUi.threadParentId; })
      : null;
    var threadReplies = threadParent ? (repliesByParent[threadParent.id] || []) : [];

    var threadDrawerHtml = threadParent
      ? '<aside class="card chat-thread-drawer">' +
          '<div class="card-header" style="padding-bottom:10px; margin-bottom:8px;">' +
            '<div><h3 class="card-title" style="font-size:14px;">Thread</h3><div class="muted" style="font-size:11.5px;">' + threadReplies.length + ' ' + (threadReplies.length === 1 ? 'reply' : 'replies') + '</div></div>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="chat-close-thread">✕ Close</button>' +
          '</div>' +
          '<div class="chat-thread-drawer-scroll">' +
            renderSingleChatMessage(threadParent, { active: active, tz: tz, allEmps: allEmps, canManage: canManage, inThread: true }) +
            '<div class="chat-thread-sep"><span>Replies</span></div>' +
            (threadReplies.length
              ? threadReplies.map(function (r) {
                  return renderSingleChatMessage(r, { active: active, tz: tz, allEmps: allEmps, canManage: canManage, inThread: true });
                }).join('')
              : '<div class="muted" style="font-size:12px; padding:8px 4px;">No replies yet. Start the thread below.</div>') +
          '</div>' +
          '<div class="chat-compose-wrap">' +
            '<div id="chat-thread-mention-menu" class="chat-mention-menu" hidden></div>' +
            '<form id="form-chat-thread-reply" class="chat-compose" data-channel="' + esc(activeChannelKey) + '" data-parent-id="' + esc(threadParent.id) + '" data-to-id="' + esc(dmPeer ? dmPeer.id : '') + '">' +
              '<button type="button" class="btn btn-secondary btn-xs chat-at-btn" data-action="chat-insert-at" data-target-input="chat-thread-input" title="Mention a teammate (@)">@</button>' +
              '<input id="chat-thread-input" class="input" type="text" placeholder="Reply in thread (type @ to mention)..." autocomplete="off" required />' +
              '<button type="submit" class="btn btn-primary btn-xs">Reply</button>' +
            '</form>' +
          '</div>' +
        '</aside>'
      : '';

    var lastImport = (state.slackImportHistory || [])[0];
    var popoutDataAttrs = dmPeer
      ? (' data-dm-id="' + esc(dmPeer.id) + '"')
      : (' data-channel="' + esc(activeChannelKey) + '"');

    var wsStatus = (Solari.ChatRealtime && Solari.ChatRealtime.getStatus) ? Solari.ChatRealtime.getStatus() : 'offline';
    var wsOnlineCnt = (Solari.ChatRealtime && Solari.ChatRealtime.getOnlineCount) ? Solari.ChatRealtime.getOnlineCount() : 0;
    var wsBadgeCls = wsStatus === 'connected' ? 'is-live' : (wsStatus === 'connecting' ? 'is-connecting' : 'is-offline');
    var wsBadgeTxt = wsStatus === 'connected'
      ? ('⚡ Live WS · D1 History' + (wsOnlineCnt ? (' (' + wsOnlineCnt + ' online)') : ''))
      : (wsStatus === 'connecting' ? '⟳ Connecting Live WS…' : '● Local / Cloud Sync');
    var wsBadgeHtml = '<span class="chat-ws-badge ' + wsBadgeCls + '">' + esc(wsBadgeTxt) + '</span>';
    var d1SearchState = (Solari.ChatRealtime && Solari.ChatRealtime.getSearchState) ? Solari.ChatRealtime.getSearchState() : { query: '', results: null, loading: false };
    var d1SearchBannerHtml = d1SearchState.results
      ? '<div class="chat-d1-search-bar">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">' +
            '<strong>🔍 D1 Archive Results for “' + esc(d1SearchState.query) + '” (' + d1SearchState.results.length + ')</strong>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="chat-clear-d1-search">✕ Close Search</button>' +
          '</div>' +
          (d1SearchState.results.length
            ? '<div class="chat-d1-results-list">' + d1SearchState.results.slice(0, 12).map(function (hit) {
                return '<div class="chat-d1-hit"><strong>' + esc(hit.fromName) + '</strong> <span class="muted">(' + esc(hit.channel) + ' · ' + esc(Solari.Time.getDateKeyInZone(hit.at || Date.now(), tz)) + ')</span>: ' + esc(hit.text) + '</div>';
              }).join('') + '</div>'
            : '<div class="muted" style="font-size:12px;">No historical messages matched.</div>') +
        '</div>'
      : '';
    var typingNames = (Solari.ChatRealtime && Solari.ChatRealtime.getTypingNames) ? Solari.ChatRealtime.getTypingNames(activeChannelKey) : [];
    var typingText = typingNames.length ? ('⋯ ' + typingNames.slice(0, 3).join(', ') + (typingNames.length === 1 ? ' is typing…' : ' are typing…')) : '';
    var loadingOlder = Boolean(Solari.ChatRealtime && Solari.ChatRealtime.isLoadingOlder && Solari.ChatRealtime.isLoadingOlder(activeChannelKey));
    var hasMoreOlder = !Solari.ChatRealtime || !Solari.ChatRealtime.hasMoreOlder || Solari.ChatRealtime.hasMoreOlder(activeChannelKey);

    var headerHtml = isPopout
      ? '<div class="chat-popout-bar">' +
          '<div class="chat-popout-brand">' +
            '<button type="button" class="btn btn-secondary btn-xs chat-mobile-menu-btn" data-action="chat-mobile-sidebar-toggle" title="Channels &amp; Direct Messages">☰</button>' +
            '<div class="chat-msg-avatar" style="width:28px;height:28px;font-size:11px;background:#4f46e5;">S</div>' +
            '<div><strong>Solari Chat</strong> ' + wsBadgeHtml + '</div>' +
          '</div>' +
          '<div class="chat-popout-actions">' +
            '<span class="muted chat-popout-user" style="font-size:12px;">' + esc(active.name) + '</span>' +
            '<button type="button" class="notif-switch-card ' + (alertsOn ? 'is-on' : 'is-off') + '" data-action="toggle-notifications" role="switch" aria-checked="' + String(alertsOn) + '" title="Toggle mention notifications ON or OFF">' +
              '<span class="notif-toggle-track"><span class="notif-toggle-thumb"></span></span>' +
              '<span>' + (alertsOn ? 'ON' : 'OFF') + '</span>' +
            '</button>' +
            (!isInstalledPwa
              ? '<button type="button" class="btn btn-primary btn-xs" data-action="chat-install-mobile">' + (canInstallApp ? '⬇ Install App' : '📱 Install on Phone') + '</button>'
              : '') +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="chat-open-full-erp">Full ERP ↗</button>' +
          '</div>' +
        '</div>'
      : '<div class="page-header">' +
          '<div>' +
            '<h1 class="page-title">Team Chat · Cloudflare Serverless (24/7) ' + wsBadgeHtml + '</h1>' +
            '<p class="page-subtitle">Always-on WebSocket chat (Durable Objects + D1 archive + R2 file attachments) — stays online even when Docker is off</p>' +
          '</div>' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            (lastImport
              ? '<span class="status-pill status-in" title="Last Slack API import">⚡ Slack: ' + esc(lastImport.workspaceName) + '</span>'
              : '') +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="rc-start-video" title="Launch live Jitsi Video Conference for this room">📹 Start Video Call</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-install-mobile" title="Install Solari Chat on Android, iPhone, or Desktop">📱 Install Mobile App</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-popout-window"' + popoutDataAttrs + ' title="Open Team Chat in a dedicated standalone window">↗ Pop Out Window</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-float-pip"' + popoutDataAttrs + ' title="Float Team Chat always-on-top outside the browser">📌 Float Outside Browser</button>' +
            (global.SOLARI_ENV === 'qa'
              ? '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-test-mention" data-channel="' + esc(activeChannelKey) + '" title="Simulate an incoming @mention alert (QA)">@ Test Mention Alert</button>'
              : '') +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-open-new-channel">+ New Channel</button>' +
            (canConfigureRc
              ? '<button type="button" class="btn btn-secondary btn-sm" data-action="rc-open-config" title="Switch or configure Rocket.Chat">⚙ Rocket.Chat Switch</button>'
              : '') +
            (canImportSlack
              ? '<button type="button" class="btn btn-primary btn-sm" data-action="slack-open-modal">⚡ Import from Slack API</button>'
              : '') +
          '</div>' +
        '</div>';

    var rcSetupBannerHtml = (!isPopout && canConfigureRc)
      ? '<div class="rc-setup-banner">' +
          '<div>' +
            '<strong>⚡ Cloudflare 24/7 Serverless Chat Active ($0/mo · Zero Docker)</strong> ' +
            '<span class="muted">Real-time WebSockets, unlimited D1 archive &amp; R2 attachments stay online 24/7 even when local Docker is off.</span>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="rc-open-config">⚙ Rocket.Chat Switch</button>' +
        '</div>'
      : '';

    return '' +
      headerHtml +
      rcSetupBannerHtml +
      '<div class="chat-layout' + (threadParent ? ' has-thread' : '') + (chatUi.mobileSidebarOpen ? ' chat-mobile-drawer-open' : '') + '">' +
        '<div class="chat-mobile-backdrop" data-action="chat-mobile-sidebar-close"></div>' +
        '<aside class="card chat-sidebar">' +
          '<div class="chat-mobile-drawer-head">' +
            '<strong>Channels &amp; DMs</strong>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="chat-mobile-sidebar-close" aria-label="Close channels menu">✕</button>' +
          '</div>' +
          leftNotifsHtml +
          '<div class="chat-sidebar-head" style="margin-top:10px;">' +
            '<div class="field-label" style="margin:0;">Channels (' + channels.length + ')</div>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="chat-open-new-channel" title="Create channel">+</button>' +
          '</div>' +
          '<div style="display:flex; flex-direction:column; gap:3px;">' + channelButtonsHtml + '</div>' +
          '<div class="field-label" style="margin:14px 0 6px;">Direct Messages</div>' +
          '<div style="display:flex; flex-direction:column; gap:3px;">' + (peerButtons || '<div style="font-size:12px; color:var(--text-muted);">No colleagues added yet.</div>') + '</div>' +
        '</aside>' +

        '<section class="card chat-main">' +
          '<div class="chat-main-header">' +
            '<div class="chat-main-title-row">' +
              '<button type="button" class="btn btn-secondary btn-xs chat-mobile-menu-btn" data-action="chat-mobile-sidebar-toggle" title="Open channels list">☰ Channels</button>' +
              '<div class="chat-main-title-wrap">' +
              '<h2 class="card-title">' + esc(activeTitle) + (activeChannelObj && activeChannelObj.isPrivate ? ' <span class="chat-lock-tag">Private</span>' : '') + '</h2>' +
              (activeTopic ? '<span class="chat-topic-text">' + esc(activeTopic) + '</span>' : '') +
              '</div>' +
            '</div>' +
            '<div class="chat-main-tools">' +
              '<input id="chat-search-input" class="input chat-search-input" type="search" placeholder="Search channel..." value="' + esc(chatUi.search) + '" />' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="chat-search-d1" data-channel="' + esc(activeChannelKey) + '" title="Search full unlimited D1 archive">🔍 D1 Archive</button>' +
              (!dmPeer
                ? '<button type="button" class="btn btn-secondary btn-xs" data-action="chat-open-members" data-channel="' + esc(activeChannelKey) + '" title="View or add people to #' + esc(activeChannelKey) + '">👥 ' + activeChannelMembers.length + '</button>' +
                  '<button type="button" class="btn btn-secondary btn-xs" data-action="chat-open-members" data-channel="' + esc(activeChannelKey) + '" title="Add users to this channel">+ Add People</button>'
                : '') +
              '<button type="button" class="btn ' + (chatUi.pinsOnly ? 'btn-primary' : 'btn-secondary') + ' btn-xs" data-action="chat-toggle-pins-only" title="Filter pinned messages">📌 ' + pinnedCount + '</button>' +
              '<span class="status-pill status-in tabular">' + visibleMessages.length + ' msgs</span>' +
            '</div>' +
          '</div>' +
          d1SearchBannerHtml +
          '<div id="chat-thread-box" class="chat-thread" data-channel-key="' + esc(activeChannelKey) + '" data-msg-count="' + visibleMessages.length + '">' +
            (hasMoreOlder
              ? '<div class="chat-load-older-wrap"><button type="button" class="btn btn-secondary btn-xs" data-action="chat-load-older" data-channel="' + esc(activeChannelKey) + '"' + (loadingOlder ? ' disabled' : '') + '>' + (loadingOlder ? 'Loading history from D1…' : '↑ Load Older History (D1)') + '</button></div>'
              : '') +
            (msgsHtml || '<div class="empty-state">' + (chatUi.pinsOnly ? 'No pinned messages in ' + esc(activeTitle) + '.' : (searchQ ? 'No messages matched "' + esc(chatUi.search) + '".' : 'No messages in ' + esc(activeTitle) + ' yet. Say hello!')) + '</div>') +
          '</div>' +
          '<div id="chat-typing-bar" class="chat-typing-bar" data-channel="' + esc(activeChannelKey) + '"' + (typingText ? '' : ' hidden') + '>' + esc(typingText) + '</div>' +
          '<div class="chat-compose-wrap">' +
            '<div id="chat-mention-menu" class="chat-mention-menu" hidden></div>' +
            '<form id="form-emp-chat" class="chat-compose" data-channel="' + esc(activeChannelKey) + '" data-to-id="' + esc(dmPeer ? dmPeer.id : '') + '">' +
              '<input id="chat-attach-input" type="file" style="display:none;" data-channel="' + esc(activeChannelKey) + '" data-to-id="' + esc(dmPeer ? dmPeer.id : '') + '" />' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="chat-attach-file" title="Attach file or screenshot (stored in R2)">📎</button>' +
              '<button type="button" class="btn btn-secondary btn-sm chat-at-btn" data-action="chat-insert-at" data-target-input="chat-msg-input" title="Mention a teammate (@)">@</button>' +
              '<input id="chat-msg-input" class="input" type="text" placeholder="Message ' + esc(activeTitle) + ' (type @ to mention)..." autocomplete="off" required />' +
              '<button type="submit" class="btn btn-primary btn-sm">Send</button>' +
            '</form>' +
          '</div>' +
        '</section>' +

        threadDrawerHtml +
      '</div>';
  }

  function renderChannelMembersModalHtml(channelSlug, searchFilter) {
    var state = Solari.Store.getState();
    var allEmps = state.employees || [];
    var ch = (state.chatChannels || []).find(function (c) { return c && c.slug === channelSlug; });
    if (!ch) return '<div class="empty-state">Channel not found.</div>';

    var members = Solari.Store.getChannelMembers ? Solari.Store.getChannelMembers(channelSlug) : [];
    var memberIdSet = {};
    members.forEach(function (m) { memberIdSet[m.id] = true; });
    var q = String(searchFilter || '').trim().toLowerCase();

    var nonMembers = allEmps.filter(function (e) {
      if (memberIdSet[e.id]) return false;
      if (!q) return true;
      return String(e.name || '').toLowerCase().indexOf(q) !== -1 ||
        String(e.email || '').toLowerCase().indexOf(q) !== -1 ||
        String(e.department || '').toLowerCase().indexOf(q) !== -1 ||
        String(e.role || '').toLowerCase().indexOf(q) !== -1;
    });

    var canRemove = ch.slug !== 'general' && (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp() || ch.createdBy === Solari.Store.getActiveEmployee().id);

    var addListHtml = nonMembers.length
      ? nonMembers.map(function (e) {
          var isOnline = !!Solari.Store.getOpenShift(e.id);
          return '<label class="slack-channel-pick">' +
            '<input type="checkbox" name="add-ch-member" value="' + esc(e.id) + '" />' +
            '<div class="chat-msg-avatar" style="width:26px;height:26px;font-size:10.5px;">' + esc(e.initials || 'TM') + '</div>' +
            '<div class="slack-ch-info">' +
              '<div class="slack-ch-title"><strong>' + esc(e.name) + '</strong>' +
                '<span class="dot" style="background:' + (isOnline ? 'var(--emerald)' : '#94a3b8') + '; display:inline-block; width:7px; height:7px; border-radius:999px;"></span>' +
                (e.slackUserId ? '<span class="chat-slack-badge">Slack</span>' : '') +
              '</div>' +
              '<div class="slack-ch-desc">' + esc((e.role || 'Team Member') + (e.department ? (' · ' + e.department) : '') + (e.email ? (' · ' + e.email) : '')) + '</div>' +
            '</div>' +
          '</label>';
        }).join('')
      : '<div class="muted" style="font-size:12.5px; padding:12px; text-align:center;">' +
          (q ? 'No matching employees found.' : 'All Solari ERP employees are already in #' + esc(ch.name) + '.') +
        '</div>';

    var currentListHtml = members.map(function (m) {
      var isOnline = !!Solari.Store.getOpenShift(m.id);
      return '<div class="ch-member-row">' +
        '<div style="display:flex; align-items:center; gap:9px; min-width:0;">' +
          '<div class="chat-msg-avatar" style="width:28px;height:28px;font-size:11px;">' + esc(m.initials || 'TM') + '</div>' +
          '<div style="min-width:0;">' +
            '<div style="font-size:13px; font-weight:600; display:flex; align-items:center; gap:6px;">' +
              '<span>' + esc(m.name) + '</span>' +
              '<span class="dot" style="background:' + (isOnline ? 'var(--emerald)' : '#94a3b8') + '; display:inline-block; width:7px; height:7px; border-radius:999px;"></span>' +
              (m.slackUserId ? '<span class="chat-slack-badge">Slack</span>' : '') +
            '</div>' +
            '<div class="muted" style="font-size:11.5px;">' + esc((m.role || 'Team Member') + ' · ' + (m.department || 'General')) + '</div>' +
          '</div>' +
        '</div>' +
        (canRemove && m.id !== Solari.Store.getActiveEmployee().id
          ? '<button type="button" class="btn btn-ghost btn-xs danger-text" data-action="chat-remove-member" data-channel="' + esc(ch.slug) + '" data-emp-id="' + esc(m.id) + '">Remove</button>'
          : '<span class="muted" style="font-size:11px;">Member</span>') +
      '</div>';
    }).join('');

    return '' +
      '<div class="slack-modal-wrap">' +
        '<div class="slack-ws-summary">' +
          '<div>' +
            '<div class="slack-ws-name">' + (ch.isPrivate ? '🔒 ' : '#') + esc(ch.name) + '</div>' +
            '<div class="muted" style="font-size:12px;">' + members.length + ' current ' + (members.length === 1 ? 'member' : 'members') + (ch.topic ? (' · ' + esc(ch.topic)) : '') + '</div>' +
          '</div>' +
          (Solari.SlackImporter
            ? '<button type="button" class="btn btn-secondary btn-xs" data-action="slack-open-emp-sync">⚡ Sync More from Slack</button>'
            : '') +
        '</div>' +

        '<form id="form-add-channel-members" data-channel="' + esc(ch.slug) + '" class="form-stack">' +
          '<div class="form-group">' +
            '<label class="form-label" for="ch-member-search">Add people to #' + esc(ch.name) + '</label>' +
            '<input id="ch-member-search" class="input" type="search" data-channel="' + esc(ch.slug) + '" placeholder="Search employees by name, email, or department..." value="' + esc(searchFilter || '') + '" autocomplete="off" />' +
          '</div>' +
          '<div class="slack-channel-list" style="max-height:175px;">' + addListHtml + '</div>' +
          (nonMembers.length
            ? '<div style="display:flex; justify-content:flex-end; gap:8px;">' +
                '<button type="submit" class="btn btn-primary btn-sm">+ Add Selected People</button>' +
              '</div>'
            : '') +
        '</form>' +

        '<div style="border-top:1px solid var(--border); padding-top:10px;">' +
          '<div class="field-label" style="margin-bottom:6px;">Current Channel Members (' + members.length + ')</div>' +
          '<div class="ch-member-current-list">' + currentListHtml + '</div>' +
        '</div>' +
      '</div>';
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Employees = {
    renderDirectory: renderDirectory,
    renderAddEmployee: renderAddEmployee,
    renderRecruitment: renderRecruitment,
    renderCandidateDetailsModalHtml: renderCandidateDetailsModalHtml,
    renderRequisitionDetailsModalHtml: renderRequisitionDetailsModalHtml,
    toggleArchivedHires: function () { atsUi.showArchivedHires = !atsUi.showArchivedHires; },
    setShowArchivedHires: function (v) { atsUi.showArchivedHires = !!v; },
    renderTeamChat: renderTeamChat,
    getRocketChatRenderKey: getRocketChatRenderKey,
    renderRocketChatConfigModalHtml: renderRocketChatConfigModalHtml,
    renderChannelMembersModalHtml: renderChannelMembersModalHtml,
    selectChatChannel: function (ch) {
      var slug = ch || 'general';
      if (Solari.Store && typeof Solari.Store.getChatChannels === 'function' && typeof Solari.Store.canUserAccessChannel === 'function') {
        var cObj = Solari.Store.getChatChannels().find(function (c) { return c && c.slug === slug; });
        var active = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
        if (cObj && active && !Solari.Store.canUserAccessChannel(cObj, active.id)) {
          slug = 'general';
        }
      }
      chatUi.channel = slug; chatUi.toId = ''; chatUi.threadParentId = ''; chatUi.pinsOnly = false; chatUi.mobileSidebarOpen = false;
    },
    selectChatDm: function (empId) { chatUi.toId = empId || ''; chatUi.threadParentId = ''; chatUi.pinsOnly = false; chatUi.mobileSidebarOpen = false; },
    toggleMobileSidebar: function () { chatUi.mobileSidebarOpen = !chatUi.mobileSidebarOpen; },
    closeMobileSidebar: function () { chatUi.mobileSidebarOpen = false; },
    openChatThread: function (msgId) { chatUi.threadParentId = msgId || ''; },
    closeChatThread: function () { chatUi.threadParentId = ''; },
    setChatSearch: function (q) { chatUi.search = q || ''; },
    toggleChatPinsOnly: function () { chatUi.pinsOnly = !chatUi.pinsOnly; },
    setAtsStageFilter: function (st) { atsUi.stageFilter = st || 'All'; },
    setAtsReqStatusFilter: function (st) { atsUi.reqStatusFilter = st || 'All'; },
    setAtsClientFilter: function (cl) { atsUi.clientFilter = cl || 'All'; },
    focusRequisition: function (reqId) {
      atsUi.highlightedReqId = reqId || '';
      atsUi.reqStatusFilter = 'All';
    },
    setAtsSearch: function (q) { atsUi.search = q || ''; },
    getFilteredDirectoryEmployees: getFilteredDirectoryEmployees,
    buildEmployeesCsv: buildEmployeesCsv,
    toggleAtsCard: function (candId) {
      if (!candId) return;
      atsUi.expandedCards[candId] = !atsUi.expandedCards[candId];
    },
    getAtsUiState: function () { return Object.assign({}, atsUi); },
    setSubTab: function (t) { dirState.subTab = t; dirState.selectedEmpId = null; },
    openProfile: function (id) { dirState.selectedEmpId = id; dirState.profileTab = 'overview'; },
    closeProfile: function () { dirState.selectedEmpId = null; },
    setProfileTab: function (t) { dirState.profileTab = t; },
    setSearch: function (q) { dirState.search = q; },
    setClientFilter: function (c) { dirState.clientFilter = c || 'All'; },
    setDirDropdownFilter: function (key, val) {
      if (key === 'employee') dirState.employeeFilter = val || 'All';
      else if (key === 'dept') dirState.deptFilter = val || 'All';
      else if (key === 'workflow') dirState.workflowFilter = val || 'All';
      else if (key === 'manager') dirState.managerFilter = val || 'All';
      else if (key === 'client') dirState.clientFilter = val || 'All';
      else if (key === 'status') {
        dirState.statusFilter = val || 'Active';
        dirState.showActiveOnly = dirState.statusFilter === 'Active';
      }
    },
    resetDirFilters: function () {
      dirState.employeeFilter = 'All';
      dirState.deptFilter = 'All';
      dirState.clientFilter = 'All';
      dirState.workflowFilter = 'All';
      dirState.managerFilter = 'All';
      dirState.statusFilter = 'Active';
      dirState.showActiveOnly = true;
      dirState.asOfDate = '';
    },
    setStatusFilter: function (st) {
      dirState.statusFilter = st || 'Active';
      dirState.showActiveOnly = dirState.statusFilter === 'Active';
    },
    setShowActiveOnly: function (v) {
      dirState.showActiveOnly = !!v;
      dirState.statusFilter = dirState.showActiveOnly ? 'Active' : 'All';
    },
    setAsOfDate: function (d) { dirState.asOfDate = d; },
    setColFilter: function (col, val) {
      if (!dirState.colFilters) dirState.colFilters = {};
      dirState.colFilters[col] = val;
    },
    updateOnboardDraft: updateOnboardDraft,
    setOnboardDraft: setOnboardDraft,
    getOnboardDraft: function () { return onboardDraft; },
    clearOnboardDraft: clearOnboardDraft,
    buildWorkflowCheckboxesHtml: buildWorkflowCheckboxesHtml
  };
})(window);
