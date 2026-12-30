(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var draggedDealId = null;
  var dockedClientWin = null;

  function launchDockedPortal(portalUrl) {
    if (!portalUrl) return null;
    var sLeft = (global.screen && typeof global.screen.availLeft === 'number') ? global.screen.availLeft : 0;
    var sTop = (global.screen && typeof global.screen.availTop === 'number') ? global.screen.availTop : 0;
    var sw = (global.screen && global.screen.availWidth) || 1440;
    var sh = (global.screen && global.screen.availHeight) || 900;
    var halfW = Math.max(480, Math.floor(sw / 2));
    var rightLeft = sLeft + halfW;
    var rightW = sw - halfW;
    var features = 'popup=yes,left=' + rightLeft + ',top=' + sTop + ',width=' + rightW + ',height=' + sh + ',resizable=yes,scrollbars=yes';
    try {
      dockedClientWin = global.open(portalUrl, 'solari_docked_client', features);
      if (dockedClientWin) {
        try {
          if (typeof dockedClientWin.moveTo === 'function') dockedClientWin.moveTo(rightLeft, sTop);
          if (typeof dockedClientWin.resizeTo === 'function') dockedClientWin.resizeTo(rightW, sh);
          if (typeof dockedClientWin.focus === 'function') dockedClientWin.focus();
        } catch (winErr) {}
      } else {
        Solari.UI.showToast('Popup blocked — allow popups for this site so Zoho snaps to the right half.');
      }
    } catch (e) {}
    return dockedClientWin;
  }

  function maybeShowBrowserNotification(title, body) {
    if (!('Notification' in global)) return;
    if (global.Notification.permission === 'granted') {
      try {
        new global.Notification(title, { body: body });
      } catch (e) {
        // Ignore browser notification errors
      }
    }
  }

  function targetIconSvg() {
    return '<span class="ctx-target-icon" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none">' +
        '<circle cx="12" cy="12" r="9" fill="#fee2e2" stroke="#dc2626" stroke-width="2"/>' +
        '<circle cx="12" cy="12" r="5" fill="#fff" stroke="#dc2626" stroke-width="2"/>' +
        '<circle cx="12" cy="12" r="2" fill="#dc2626"/>' +
        '<path d="M18 6l-5 5" stroke="#2563eb" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>' +
    '</span>';
  }

  function buildWorkflowOptionsHtml(clientName, selectedId, assignedOnly) {
    var list = assignedOnly && Solari.Store.getAssignedWorkflowsForEmployee
      ? Solari.Store.getAssignedWorkflowsForEmployee(Solari.Store.getActiveEmployee()).filter(function (w) {
          return !clientName || w.client === clientName;
        })
      : Solari.Store.getWorkflowsForClient(clientName);
    return list.map(function (w) {
      return '<option value="' + w.id + '"' + (w.id === selectedId ? ' selected' : '') + '>' +
        w.name.replace(/</g, '&lt;') + (w.defaultBillable ? ' (Billable)' : ' (Internal)') +
        '</option>';
    }).join('');
  }

  function renderGroupedContextMenuHtml(selectedId, emp, clientFilter) {
    var targetEmp = emp || Solari.Store.getActiveEmployee();
    var assignedWfs = Solari.Store.getAssignedWorkflowsForEmployee
      ? Solari.Store.getAssignedWorkflowsForEmployee(targetEmp)
      : Solari.Store.getAllProjects();
    var mgmtWfs = Solari.Store.getSolariManagementWorkflows
      ? Solari.Store.getSolariManagementWorkflows()
      : [];
    var pool = [];
    if (clientFilter === 'Solari Management') {
      pool = mgmtWfs;
    } else if (clientFilter && clientFilter !== 'All') {
      pool = assignedWfs.filter(function (w) { return w.client === clientFilter; });
    } else {
      pool = assignedWfs.concat(mgmtWfs);
    }
    if (!pool.length) {
      return '<div class="ctx-placeholder-row">No workflows available for this Client selection.</div>';
    }
    var html = '<div class="ctx-placeholder-row">-- Select Workflow --</div>';
    var grouped = {};
    var clientOrder = [];
    pool.forEach(function (w) {
      var cName = w.client || 'Solari Management';
      if (!grouped[cName]) {
        grouped[cName] = [];
        clientOrder.push(cName);
      }
      grouped[cName].push(w);
    });
    clientOrder.forEach(function (cName) {
      html += '<div class="ctx-group-label">' + cName.replace(/</g, '&lt;') + '</div>';
      grouped[cName].forEach(function (w) {
        var isSel = w.id === selectedId;
        html += '<button type="button" class="ctx-option' + (isSel ? ' selected' : '') + '" data-ctx-id="' + w.id + '">' +
          targetIconSvg() +
          '<span>' + w.name.replace(/</g, '&lt;') + '</span>' +
          '<span class="ctx-option-meta">' + (w.defaultBillable ? 'Billable' : 'Internal') + '</span>' +
        '</button>';
      });
    });
    return html;
  }

  function openClockInModal(opts) {
    var options = opts || {};
    var blocking = !!options.blocking;
    var emp = Solari.Store.getActiveEmployee();
    var openShift = Solari.Store.getOpenShift(emp.id);
    var activeSeg = openShift && openShift.segments && openShift.segments.length
      ? openShift.segments[openShift.segments.length - 1]
      : null;

    var selectedId = activeSeg ? activeSeg.projectId : '';
    var selectedProj = selectedId ? Solari.Store.getProjectById(selectedId) : null;
    var initialClientFilter = 'All';

    var assignedList = Solari.Store.getAssignedWorkflowsForEmployee ? Solari.Store.getAssignedWorkflowsForEmployee(emp) : [];
    var ctxClients = ['All'];
    assignedList.forEach(function (w) {
      if (w.client && ctxClients.indexOf(w.client) === -1) ctxClients.push(w.client);
    });
    if (ctxClients.indexOf('Solari Management') === -1) ctxClients.push('Solari Management');
    var clientFilterOpts = ctxClients.map(function (cname) {
      return '<option value="' + cname.replace(/"/g, '&quot;') + '">' + (cname === 'All' ? 'All Assigned Clients + Solari Management' : cname.replace(/</g, '&lt;')) + '</option>';
    }).join('');

    var currentLoginStatus = (openShift && openShift.loginStatus) ? openShift.loginStatus : 'Work';
    var loginStatusOpts = (Solari.Data.LOGIN_STATUSES || ['Work', 'Training', 'Coaching', 'Huddle']).map(function (st) {
      return '<option value="' + st + '"' + (st === currentLoginStatus ? ' selected' : '') + '>' + st + '</option>';
    }).join('');

    var triggerLabelHtml = selectedProj
      ? targetIconSvg() + '<span>' + selectedProj.client.replace(/</g, '&lt;') + ' — ' + selectedProj.name.replace(/</g, '&lt;') + '</span>'
      : '<span style="color:#64748b;">-- Select a Workflow --</span>';

    Solari.UI.openModal(
      'Select a Workflow',
      '<form id="form-clockin" style="display:flex; flex-direction:column; gap:14px;">' +
        '<div>' +
          '<h2 class="ctx-heading">Select a Workflow</h2>' +
          '<p class="ctx-subtext">Choose a Client (or Solari Management), Workflow, and Login Status to clock in.</p>' +
        '</div>' +

        '<div class="form-group">' +
          '<label class="form-label" for="ctx-client-filter">Client Selection</label>' +
          '<select id="ctx-client-filter" class="select">' + clientFilterOpts + '</select>' +
        '</div>' +

        '<div class="ctx-dropdown" id="ctx-dropdown">' +
          '<button type="button" class="ctx-trigger" id="ctx-dropdown-trigger" aria-expanded="false">' +
            '<span id="ctx-trigger-content" style="display:flex; align-items:center; gap:8px;">' + triggerLabelHtml + '</span>' +
            '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>' +
          '</button>' +
          '<div class="ctx-menu" id="ctx-dropdown-menu" hidden>' +
            renderGroupedContextMenuHtml(selectedId, emp, initialClientFilter) +
          '</div>' +
          '<input type="hidden" id="ci-workflow" value="' + selectedId + '" />' +
        '</div>' +

        '<div class="form-group">' +
          '<label class="form-label" for="ci-login-status">Login Status</label>' +
          '<select id="ci-login-status" class="select">' + loginStatusOpts + '</select>' +
        '</div>' +

        '<div class="form-group" id="ci-note-wrap" style="' + (selectedProj ? '' : 'display:none;') + '">' +
          '<label class="form-label" for="ci-note">Work Note (optional)</label>' +
          '<input id="ci-note" class="input" type="text" placeholder="Optional work summary or queue..." />' +
        '</div>' +

        ((Solari.Store.isExecutiveOptOutEligible && Solari.Store.isExecutiveOptOutEligible(emp) && !openShift)
          ? '<div style="padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); display:flex; flex-direction:column; gap:8px;">' +
              '<div style="font-size:12px; font-weight:600; color:var(--text);">Executive Option: Work Without Clocking In</div>' +
              '<label class="checkbox-pill" style="align-self:flex-start; font-size:12px;"><input id="ci-exec-remember" type="checkbox" ' + (Solari.Store.isExecutiveClockInOptedOut && Solari.Store.isExecutiveClockInOptedOut(emp.id) ? 'checked' : '') + ' /><span>Remember my preference (log app usage instead of clock-in)</span></label>' +
              '<button type="button" class="btn btn-secondary btn-sm" id="ci-exec-skip">Continue Without Clocking In (Log Usage Only)</button>' +
            '</div>'
          : '') +

        '<div class="modal-actions" style="justify-content:center;">' +
          (blocking && Solari.Auth && Solari.Auth.isAuthRequired() ? '<button type="button" class="btn btn-secondary" id="ci-signout">Sign Out</button>' : '') +
          (!blocking ? '<button type="button" class="btn btn-secondary" id="ci-cancel">Cancel</button>' : '') +
          '<button type="submit" class="btn btn-primary" id="ci-submit"' + (selectedProj ? '' : ' disabled') + '>Clock In</button>' +
        '</div>' +
      '</form>',
      { contextGate: true, blocking: blocking }
    );

    var trigger = document.getElementById('ctx-dropdown-trigger');
    var triggerContent = document.getElementById('ctx-trigger-content');
    var menu = document.getElementById('ctx-dropdown-menu');
    var clientFilterSel = document.getElementById('ctx-client-filter');
    var wfInput = document.getElementById('ci-workflow');
    var loginStatusSel = document.getElementById('ci-login-status');
    var noteWrap = document.getElementById('ci-note-wrap');
    var submitBtn = document.getElementById('ci-submit');

    function setMenuOpen(open) {
      menu.hidden = !open;
      trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    function selectWorkflow(projId) {
      var proj = Solari.Store.getProjectById(projId);
      if (!proj) return;
      selectedId = proj.id;
      wfInput.value = proj.id;
      triggerContent.innerHTML = targetIconSvg() + '<span>' + proj.client.replace(/</g, '&lt;') + ' — ' + proj.name.replace(/</g, '&lt;') + '</span>';
      noteWrap.style.display = 'flex';
      submitBtn.disabled = false;
      menu.innerHTML = renderGroupedContextMenuHtml(selectedId, emp, clientFilterSel ? clientFilterSel.value : 'All');
      setMenuOpen(false);
    }

    if (clientFilterSel) {
      clientFilterSel.addEventListener('change', function () {
        menu.innerHTML = renderGroupedContextMenuHtml(selectedId, emp, clientFilterSel.value);
        setMenuOpen(true);
      });
    }

    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      setMenuOpen(menu.hidden);
    });

    menu.addEventListener('click', function (e) {
      var opt = e.target.closest('[data-ctx-id]');
      if (opt) selectWorkflow(opt.dataset.ctxId);
    });

    var cancelBtn = document.getElementById('ci-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', Solari.UI.closeModal);
    var signOutCtxBtn = document.getElementById('ci-signout');
    if (signOutCtxBtn) {
      signOutCtxBtn.addEventListener('click', function () {
        if (Solari.Auth && typeof Solari.Auth.signOut === 'function') Solari.Auth.signOut();
      });
    }
    var execSkipBtn = document.getElementById('ci-exec-skip');
    if (execSkipBtn) {
      execSkipBtn.addEventListener('click', function () {
        var rem = Boolean((document.getElementById('ci-exec-remember') || {}).checked);
        if (Solari.Store.setExecutiveClockInOptOut) Solari.Store.setExecutiveClockInOptOut(true, rem);
        if (Solari.Store.logExecutiveActivity) Solari.Store.logExecutiveActivity('Executive Session', 'Continued into ERP without clocking in (usage logging active)');
        Solari.UI.closeModal();
        Solari.UI.showToast('Executive access granted — app usage recorded in Activity Logs.');
        setTimeout(function () { maybeShowSupervisorPendingTimecardsModal(false); }, 450);
      });
    }

    document.getElementById('form-clockin').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!wfInput.value) return;
      var proj = Solari.Store.getProjectById(wfInput.value);
      var noteVal = document.getElementById('ci-note').value;
      var chosenLoginStatus = loginStatusSel ? loginStatusSel.value : 'Work';
      var projBillable = !!proj.defaultBillable;
      var projRate = projBillable ? (proj.rate || emp.billableRate || emp.hourlyRate || 0) : 0;

      if (Solari.Store.getOpenShift(emp.id)) {
        Solari.Store.switchSegment(emp.id, {
          projectId: proj.id,
          billable: projBillable,
          rate: projRate,
          loginStatus: chosenLoginStatus,
          note: noteVal
        });
        Solari.UI.closeModal();
        Solari.UI.showToast('Clocked in to ' + proj.client + ' · ' + proj.name + ' (' + chosenLoginStatus + ').');
      } else {
        Solari.Store.clockIn(emp.id, {
          projectId: proj.id,
          billable: projBillable,
          rate: projRate,
          loginStatus: chosenLoginStatus,
          note: noteVal
        });
        Solari.UI.closeModal();
        Solari.UI.showToast(emp.name + ' clocked in (' + proj.client + ' · ' + proj.name + ' · ' + chosenLoginStatus + ').');
        setTimeout(function () {
          if (!maybeShowPendingJobCorrectionsModal({ trigger: 'clock-in' })) {
            maybeShowSupervisorPendingTimecardsModal(false);
          }
        }, 450);
      }
    });
  }

  function executeClockOut(emp) {
    if (!emp || !emp.id) return;
    var coName = emp.name || 'Employee';
    Solari.Store.clockOut(emp.id);
    if (Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()) {
      Solari.UI.showToast('Syncing Clock-Out to cloud — please keep tab open...');
      var coProm = Solari.Store.getLastClockOutSyncPromise ? Solari.Store.getLastClockOutSyncPromise() : Promise.resolve({ ok: true });
      Promise.resolve(coProm).then(function (coRes) {
        if (coRes && coRes.ok !== false && !coRes.error) {
          Solari.UI.showToast('✓ ' + coName + ' clock-out confirmed & saved to cloud!');
        } else {
          Solari.UI.showToast('⚠️ Clock-Out pending cloud sync — retrying automatically (keep tab open)!');
        }
      });
    } else {
      Solari.UI.showToast(coName + ' clocked out.');
    }
  }

  function openClockOutConfirmModal(emp) {
    if (!emp || !emp.id) return;
    var openSh = Solari.Store.getOpenShift ? Solari.Store.getOpenShift(emp.id) : null;
    if (!openSh) {
      Solari.UI.showToast('You are already clocked out.');
      return;
    }
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var now = Solari.Time.now();
    var m = Solari.Time.getShiftMetrics ? Solari.Time.getShiftMetrics(openSh, now) : { netWorkedMs: 0, activeBreak: null };
    var activeSeg = (openSh.segments && openSh.segments.length) ? openSh.segments[openSh.segments.length - 1] : null;
    var activeProj = activeSeg && Solari.Store.getProjectById ? Solari.Store.getProjectById(activeSeg.projectId) : null;
    var escCo = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var clockInStr = Solari.Time.formatTimeInZone ? Solari.Time.formatTimeInZone(openSh.clockInMs, tz, false) : '';
    var netStr = Solari.Time.formatDuration ? Solari.Time.formatDuration(m.netWorkedMs || 0, false) : '0h 00m';
    var wfLabel = activeProj ? (activeProj.client + ' · ' + activeProj.name) : 'Active Shift';

    Solari.UI.openModal(
      'Confirm Clock Out',
      '<div id="clockout-confirm-modal" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:10px 12px; border-radius:8px; background:#fef2f2; border:1px solid #fecaca; border-left:4px solid #dc2626; color:#991b1b; font-size:13px; line-height:1.45;">' +
          '<strong>Did you mean to click Clock Out?</strong><br/>' +
          'Confirming will end your current shift and record your clock-out timestamp immediately.' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:8px;">' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">CLOCKED IN</div><div class="tabular" style="font-size:13px; font-weight:700;">' + escCo(clockInStr) + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">NET WORKED</div><div class="tabular" style="font-size:13px; font-weight:700; color:var(--emerald);">' + escCo(netStr) + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">WORKFLOW</div><div style="font-size:12px; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="' + escCo(wfLabel) + '">' + escCo(wfLabel) + '</div></div>' +
        '</div>' +
        (m.activeBreak
          ? '<div style="padding:8px 10px; border-radius:8px; background:#fffbeb; border:1px solid #fde68a; color:#92400e; font-size:12px;">⚠️ You are currently on <strong>' + escCo(m.activeBreak.name || 'Break') + '</strong> — clocking out will automatically end this break.</div>'
          : '') +
        '<div class="modal-actions" style="justify-content:flex-end; gap:8px;">' +
          '<button type="button" class="btn btn-secondary" id="co-confirm-cancel">Cancel — Stay Clocked In</button>' +
          '<button type="button" class="btn btn-danger" id="co-confirm-yes">✓ Yes, Clock Out Now</button>' +
        '</div>' +
      '</div>'
    );
    var cancelBtn = document.getElementById('co-confirm-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', Solari.UI.closeModal);
    var yesBtn = document.getElementById('co-confirm-yes');
    if (yesBtn) {
      yesBtn.addEventListener('click', function () {
        Solari.UI.closeModal();
        executeClockOut(emp);
      });
    }
  }

  function openMobileChatInstallModal() {
    var originUrl = (global.location && global.location.origin && global.location.origin.indexOf('http') === 0)
      ? (global.location.origin + '/chat')
      : 'https://erp.solaristaffing.net/chat';
    Solari.UI.openModal(
      'Install Solari Chat on Your Phone',
      '<div style="display:flex; flex-direction:column; gap:12px; font-size:13px;">' +
        '<div style="padding:10px 12px; border-radius:9px; background:var(--surface-subtle); border:1px solid var(--border);">' +
          '<div style="font-size:11.5px; color:var(--text-muted); margin-bottom:4px;">Direct Mobile App URL</div>' +
          '<div style="display:flex; gap:8px; align-items:center;">' +
            '<input id="pwa-chat-url-input" class="input" type="text" readonly value="' + originUrl.replace(/"/g, '&quot;') + '" style="flex:1; font-size:12.5px;" />' +
            '<button type="button" class="btn btn-primary btn-xs" id="btn-copy-pwa-url">Copy URL</button>' +
          '</div>' +
        '</div>' +
        '<div style="padding:10px 12px; border-radius:9px; border:1px solid var(--border);">' +
          '<div style="font-weight:700; margin-bottom:4px;">📱 iPhone / iPad (Safari)</div>' +
          '<ol style="margin:0; padding-left:18px; line-height:1.55; color:var(--text-secondary);">' +
            '<li>Open <strong>' + originUrl.replace(/</g, '&lt;') + '</strong> in <strong>Safari</strong> and sign in.</li>' +
            '<li>Tap the <strong>Share</strong> icon (square with arrow ↑) at the bottom/top bar.</li>' +
            '<li>Tap <strong>Add to Home Screen</strong> → tap <strong>Add</strong>.</li>' +
          '</ol>' +
        '</div>' +
        '<div style="padding:10px 12px; border-radius:9px; border:1px solid var(--border);">' +
          '<div style="font-weight:700; margin-bottom:4px;">🤖 Android (Chrome)</div>' +
          '<ol style="margin:0; padding-left:18px; line-height:1.55; color:var(--text-secondary);">' +
            '<li>Open <strong>' + originUrl.replace(/</g, '&lt;') + '</strong> in <strong>Chrome</strong> and sign in.</li>' +
            '<li>Tap the <strong>⋮ Menu</strong> (top-right) → tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>).</li>' +
          '</ol>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="pwa-modal-close">Done</button>' +
        '</div>' +
      '</div>'
    );
    var cpyBtn = document.getElementById('btn-copy-pwa-url');
    if (cpyBtn) {
      cpyBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(originUrl);
          Solari.UI.showToast('Copied ' + originUrl + ' to clipboard.');
        }
      });
    }
    var clsBtn = document.getElementById('pwa-modal-close');
    if (clsBtn) clsBtn.addEventListener('click', Solari.UI.closeModal);
  }


  var _supCorrSnoozeUntil = 0;
  var _supCorrSnoozeMaxTs = 0;

  function maybeShowPendingJobCorrectionsModal(opts) {
    try {
      var o = opts || {};
      var trigger = o.trigger || 'poll';
      if (global.SOLARI_CHAT_POPOUT || global.SOLARI_QA_RUNNING) return false;
      if (Solari.UI && typeof Solari.UI.isStandalonePwa === 'function' && Solari.UI.isStandalonePwa()) return false;
      if (!Solari.Store || !Solari.Store.isQaOrSupervisorOrUp || !Solari.Store.isQaOrSupervisorOrUp()) return false;
      var emp = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
      if (!emp || !emp.id) return false;
      var esc = function (v) {
        return String(v == null ? '' : v)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      };
      var state = Solari.Store.getState();
      var pending = (Array.isArray(state.ledgerCorrectionRequests) ? state.ledgerCorrectionRequests : []).filter(function (r) {
        return r && r.status === 'Pending';
      }).sort(function (a, b) {
        return Number(b.requestedAt || 0) - Number(a.requestedAt || 0);
      });
      if (!pending.length) {
        _supCorrSnoozeUntil = 0;
        _supCorrSnoozeMaxTs = 0;
        return false;
      }
      var maxReqTs = pending.reduce(function (mx, r) { return Math.max(mx, Number(r.requestedAt || 0)); }, 0);
      if (trigger === 'poll') {
        if (!Solari.Store.getOpenShift || !Solari.Store.getOpenShift(emp.id)) return false;
        var mb = document.getElementById('modal-backdrop');
        if (mb && !mb.hidden && !document.getElementById('sup-job-corr-modal')) return false;
        if (Date.now() < _supCorrSnoozeUntil && maxReqTs <= _supCorrSnoozeMaxTs) return false;
      }
      var rowsHtml = pending.map(function (r) {
        var cur = r.currentSnapshot || {};
        var prop = r.proposedChanges || {};
        var diffsHtml = Object.keys(prop).map(function (k) {
          return '<div style="font-size:11.5px; padding:3px 7px; border-radius:6px; background:var(--surface-subtle); border:1px solid var(--border); display:inline-flex; gap:5px; align-items:center; flex-wrap:wrap;">' +
            '<strong>' + esc(k) + ':</strong> ' +
            '<span style="text-decoration:line-through; color:#b91c1c;">' + esc(cur[k] == null || cur[k] === '' ? '—' : cur[k]) + '</span>' +
            '<span>→</span>' +
            '<span style="font-weight:700; color:#047857;">' + esc(prop[k]) + '</span>' +
          '</div>';
        }).join(' ');
        var ageMins = Math.max(0, Math.round((Date.now() - Number(r.requestedAt || Date.now())) / 60000));
        var ageStr = ageMins >= 60 ? (Math.floor(ageMins / 60) + 'h ' + (ageMins % 60) + 'm ago') : (ageMins + 'm ago');
        return '<div class="card" style="margin:0; padding:10px 12px; border-left:4px solid #dc2626;">' +
          '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; flex-wrap:wrap;">' +
            '<div><strong>' + esc(r.refLabel || r.recordId) + '</strong> <span class="status-pill status-out" style="font-size:10px;">' + esc(r.ledgerType || 'ledger') + '</span>' +
            '<div class="muted" style="font-size:11px; margin-top:2px;">Requested by <strong>' + esc(r.requestedByName || 'Agent') + '</strong> · ' + esc(ageStr) + '</div></div>' +
            '<span class="status-pill status-break" style="font-size:10px;">Pending</span>' +
          '</div>' +
          '<div style="font-size:12px; margin:6px 0;"><strong>Reason:</strong> ' + esc(r.reason || '—') + '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:8px;">' + (diffsHtml || '<span class="muted">See full record</span>') + '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
            '<input id="sup-corr-note-' + esc(r.id) + '" class="input" type="text" placeholder="Reviewer note (optional)" style="flex:1; min-width:160px; padding:4px 8px; font-size:12px;" />' +
            '<button type="button" class="btn btn-emerald btn-xs" data-action="sup-corr-modal-approve" data-req-id="' + esc(r.id) + '">✓ Approve &amp; Apply</button>' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="sup-corr-modal-edit" data-req-id="' + esc(r.id) + '">✎ Edit &amp; Apply</button>' +
            '<button type="button" class="btn btn-danger btn-xs" data-action="sup-corr-modal-reject" data-req-id="' + esc(r.id) + '">✕ Reject</button>' +
          '</div>' +
        '</div>';
      }).join('');

      Solari.UI.openModal(
        '📝 Pending Job Correction Requests (' + pending.length + ') — Action Required',
        '<div id="sup-job-corr-modal" style="display:flex; flex-direction:column; gap:10px;">' +
          '<div style="padding:8px 10px; border-radius:8px; background:#fef2f2; border:1px solid #fecaca; color:#7f1d1d; font-size:12px;">' +
            'These job correction requests stay active on your screen and top banner every time you clock in until each item is <strong>Approved</strong> or <strong>Rejected</strong>.' +
          '</div>' +
          '<div style="display:flex; flex-direction:column; gap:8px; max-height:56vh; overflow-y:auto;">' + rowsHtml + '</div>' +
          '<div class="modal-actions" style="justify-content:space-between; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="sup-corr-modal-open-ops">Open Ops Hub → Corrections</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="sup-corr-modal-snooze">Minimize for 15 min</button>' +
          '</div>' +
        '</div>'
      );
      return true;
    } catch (_e) {
      return false;
    }
  }

  var supPendingTcModalChecked = false;
  function maybeShowSupervisorPendingTimecardsModal(forceOpen) {
    try {
      if (global.SOLARI_CHAT_POPOUT || global.SOLARI_QA_RUNNING) return false;
      if (Solari.UI && typeof Solari.UI.isStandalonePwa === 'function' && Solari.UI.isStandalonePwa()) return false;
      if (!Solari.Store || !Solari.Store.isSupervisorOrUp || !Solari.Store.isSupervisorOrUp()) return false;
      var emp = Solari.Store.getActiveEmployee();
      if (!emp || !emp.id) return false;
      // Do not interrupt an already-open modal (e.g., blocking Clock-In gate)
      var mb = typeof document !== 'undefined' ? document.getElementById('modal-backdrop') : null;
      if (!forceOpen && mb && !mb.hidden) return false;

      var state = Solari.Store.getState();
      var tz = state.selectedTimezone || 'America/Los_Angeles';
      var now = Solari.Time.now();
      var cutoff = Solari.Time.getCutoffPeriod ? Solari.Time.getCutoffPeriod(now, tz) : null;
      if (!cutoff) return false;
      var todayKey = Solari.Time.getDateKeyInZone(now, tz);
      var cutoffKey = cutoff.startKey + '::' + cutoff.endKey;
      var dismissKey = 'solari_sup_pending_tc_dismissed_' + emp.id + '_' + cutoffKey;
      if (!forceOpen) {
        if (supPendingTcModalChecked) return false;
        try {
          if (global.sessionStorage && global.sessionStorage.getItem(dismissKey) === '1') {
            supPendingTcModalChecked = true;
            return false;
          }
        } catch (_e) {}
      }

      var empMap = {};
      (state.employees || []).forEach(function (e) { if (e && e.id) empMap[e.id] = e; });
      var pendingByEmp = {};
      var pendingTotal = 0;
      (state.shifts || []).forEach(function (sh) {
        if (!sh || !sh.id || !sh.clockInMs) return;
        var stSh = sh.approvalStatus || 'Pending';
        if (stSh !== 'Pending') return;
        var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
        if (dk < cutoff.startKey || dk > cutoff.endKey) return;
        pendingTotal++;
        var eObj = empMap[sh.employeeId] || { id: sh.employeeId, name: sh.employeeId || 'Unknown' };
        if (!pendingByEmp[eObj.id]) {
          pendingByEmp[eObj.id] = { emp: eObj, count: 0, netMs: 0 };
        }
        var m = Solari.Time.getShiftMetrics(sh, now);
        pendingByEmp[eObj.id].count++;
        pendingByEmp[eObj.id].netMs += (m.netWorkedMs || 0);
      });

      supPendingTcModalChecked = true;
      if (pendingTotal === 0) return false;

      var daysLeft = Math.max(0, Math.round((Date.parse(cutoff.endKey + 'T12:00:00Z') - Date.parse(todayKey + 'T12:00:00Z')) / 86400000));
      var urgencyText = daysLeft === 0
        ? 'Cut-off ends TODAY (' + cutoff.endKey + ')!'
        : (daysLeft === 1
            ? 'Cut-off ends TOMORROW (' + cutoff.endKey + ')!'
            : (daysLeft + ' days left before cut-off ends (' + cutoff.endKey + ')'));
      var escP = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
      var agList = Object.keys(pendingByEmp).map(function (id) { return pendingByEmp[id]; }).sort(function (a, b) {
        return (b.count - a.count) || String(a.emp.name || '').localeCompare(String(b.emp.name || ''));
      });
      var agRowsHtml = agList.slice(0, 12).map(function (r) {
        return '<tr>' +
          '<td><strong>' + escP(r.emp.name) + '</strong></td>' +
          '<td class="tabular"><span class="status-pill status-break" style="font-size:11px;">' + r.count + ' pending</span></td>' +
          '<td class="tabular">' + escP(Solari.Time.formatDuration(r.netMs, false)) + '</td>' +
        '</tr>';
      }).join('');
      if (agList.length > 12) {
        agRowsHtml += '<tr><td colspan="3" style="font-size:11.5px; color:var(--text-muted); text-align:center;">+ ' + (agList.length - 12) + ' more employee(s) with pending timecards</td></tr>';
      }

      var markDismissed = function () {
        try { if (global.sessionStorage) global.sessionStorage.setItem(dismissKey, '1'); } catch (_e) {}
      };

      Solari.UI.openModal(
        '⏰ Pending Timecard Approvals — Cut-Off Reminder',
        '<div id="sup-pending-tc-modal" style="display:flex; flex-direction:column; gap:12px;">' +
          '<div style="padding:10px 12px; border-radius:8px; background:#fffbeb; border:1px solid #fcd34d; border-left:4px solid #d97706; color:#92400e; font-size:12.5px; line-height:1.45;">' +
            '<strong>' + escP(urgencyText) + '</strong><br/>' +
            'You have <strong>' + pendingTotal + ' pending timecard shift' + (pendingTotal === 1 ? '' : 's') + '</strong> across <strong>' + agList.length + ' team member' + (agList.length === 1 ? '' : 's') + '</strong> in the current cut-off (<strong>' + escP(cutoff.label || (cutoff.startKey + ' – ' + cutoff.endKey)) + '</strong>). Please review &amp; approve before payroll lock.' +
          '</div>' +
          '<div class="table-wrap" style="max-height:260px; overflow-y:auto;">' +
            '<table>' +
              '<thead><tr><th>Employee</th><th>Pending Shifts</th><th>Logged Hours</th></tr></thead>' +
              '<tbody>' + agRowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
          '<div class="modal-actions" style="justify-content:flex-end; gap:8px;">' +
            '<button type="button" class="btn btn-secondary btn-sm" id="sup-tc-remind-close">Close</button>' +
            '<button type="button" class="btn btn-primary btn-sm" id="sup-tc-remind-review">Review &amp; Approve Timecards →</button>' +
          '</div>' +
        '</div>'
      );

      var closeBtn = document.getElementById('sup-tc-remind-close');
      if (closeBtn) {
        closeBtn.addEventListener('click', function () {
          markDismissed();
          Solari.UI.closeModal();
        });
      }
      var revBtn = document.getElementById('sup-tc-remind-review');
      if (revBtn) {
        revBtn.addEventListener('click', function () {
          markDismissed();
          Solari.UI.closeModal();
          Solari.UI.setView('approval-timesheets');
        });
      }
      var xClose = document.getElementById('modal-close-btn');
      if (xClose) {
        xClose.addEventListener('click', markDismissed, { once: true });
      }
      return true;
    } catch (_err) {
      return false;
    }
  }

  function ensureContextGateOnLogin() {
    if (global.SOLARI_CHAT_POPOUT) return false;
    if (Solari.UI && typeof Solari.UI.isStandalonePwa === 'function' && Solari.UI.isStandalonePwa()) return false;
    if (!Solari.Auth || !Solari.Auth.isAuthRequired()) return false;
    var emp = Solari.Store.getActiveEmployee();
    if (!emp) return false;
    if (Solari.Store.isExecutiveOptOutEligible && Solari.Store.isExecutiveOptOutEligible(emp) &&
        Solari.Store.isExecutiveClockInOptedOut && Solari.Store.isExecutiveClockInOptedOut(emp.id)) {
      if (Solari.Store.logExecutiveActivity) {
        Solari.Store.logExecutiveActivity('Executive Login', 'Entered ERP without clock-in (opt-out preference active)');
      }
      setTimeout(function () {
        if (!maybeShowPendingJobCorrectionsModal({ trigger: 'poll' })) {
          maybeShowSupervisorPendingTimecardsModal(false);
        }
      }, 650);
      return false;
    }
    var openShift = Solari.Store.getOpenShift(emp.id);
    if (!openShift) {
      if (typeof document !== 'undefined' && document.getElementById('form-clockin')) {
        return true;
      }
      openClockInModal({ blocking: true });
      return true;
    }
    setTimeout(function () { maybeShowSupervisorPendingTimecardsModal(false); }, 650);
    return false;
  }

  function openClerkProvisionModal(emp) {
    if (!emp) return;
    var safeEmail = String(emp.email || '').replace(/"/g, '&quot;');
    var safeName = String(emp.name || '').replace(/"/g, '&quot;');
    var primaryRole = (emp.roles && emp.roles[0]) ? emp.roles[0] : 'Agent';
    var loginUrl = (global.location && global.location.origin && global.location.origin.indexOf('http') === 0)
      ? (global.location.origin + '/')
      : 'https://erp.solaristaffing.net/';
    var subject = 'Your Solari ERP Access Is Provisioned (' + (emp.employeeId || '') + ')';
    var emailBody = 'Hi ' + (emp.firstName || emp.name) + ',\n\n' +
      'Your Solari ERP account has been provisioned.\n' +
      '- Employee ID: ' + (emp.employeeId || '') + '\n' +
      '- Access Role(s): ' + (emp.roles || [primaryRole]).join(', ') + '\n' +
      '- Assigned Client: ' + (emp.assignedClient || 'Solari') + '\n' +
      '- Reporting Manager: ' + (emp.manager || '—') + '\n\n' +
      'Sign in at: ' + loginUrl + '\n' +
      '(If signing in for the first time, click "Activate / Sign Up" with ' + (emp.email || '') + ' or use Google OAuth.)\n';
    var mailtoUrl = 'mailto:' + encodeURIComponent(emp.email || '') +
      '?subject=' + encodeURIComponent(subject) +
      '&body=' + encodeURIComponent(emailBody);
    var cliCmd = 'clerk users create --email-address "' + (emp.email || '') + '" --first-name "' + (emp.firstName || '') + '" --last-name "' + (emp.lastName || '') + '" --skip-password-requirement';
    Solari.UI.openModal(
      'ERP Access Provisioned · Send Email Notification',
      '<div style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:10px 12px; border-radius:var(--radius-sm); background:var(--emerald-soft); border:1px solid var(--emerald-border); font-size:12.5px; color:#065f46;">' +
          '<strong>' + safeName + '</strong> (' + safeEmail + ') has been provisioned in Solari ERP and an access notification entry was logged.' +
        '</div>' +
        '<div id="cp-auto-status" style="padding:10px 12px; border-radius:var(--radius-sm); background:var(--surface-subtle); border:1px solid var(--border); font-size:12.5px; color:var(--text-secondary);">' +
          'Checking Clerk provisioning &amp; sending invitation email via Cloudflare Worker...' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<a class="btn btn-emerald btn-sm" id="cp-send-email" href="' + mailtoUrl + '">✉ Send ERP Access Email</a>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="cp-copy-email">Copy Invite Email Text</button>' +
        '</div>' +
        '<div style="font-size:12.5px; color:var(--text-secondary);">' +
          'Manual Clerk fallback (if automatic provisioning is not configured yet):' +
          '<ol style="margin:6px 0 0; padding-left:18px; display:flex; flex-direction:column; gap:5px;">' +
            '<li>Add <code>' + safeEmail + '</code> in <a href="https://dashboard.clerk.com/apps/app_3MvrAukCJv7cHpXLvuBR3jXXhjy/instances/ins_3MvrAo4qbdI6PSYjg2zTFvBXq1K/users" target="_blank" rel="noopener noreferrer"><strong>Clerk Dashboard → Users</strong></a> with <code>publicMetadata: {"role":"' + primaryRole + '"}</code>, or</li>' +
            '<li>Run this Clerk CLI command:</li>' +
          '</ol>' +
        '</div>' +
        '<pre id="clerk-cli-snippet" style="margin:0; padding:10px; border-radius:6px; background:var(--surface-subtle); border:1px solid var(--border); font-size:11.5px; overflow-x:auto;">' + cliCmd.replace(/</g, '&lt;') + '</pre>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="cp-copy-cli">Copy CLI Command</button>' +
          '<button type="button" class="btn btn-primary" id="cp-done">Done</button>' +
        '</div>' +
      '</div>'
    );
    if (Solari.Store && typeof Solari.Store.provisionClerkUser === 'function') {
      Solari.Store.provisionClerkUser(emp).then(function (res) {
        var box = document.getElementById('cp-auto-status');
        if (!box) return;
        if (res && res.provisioned) {
          box.style.background = 'var(--emerald-soft)';
          box.style.borderColor = 'var(--emerald-border)';
          box.style.color = '#065f46';
          var idRef = String(res.clerkUserId || res.invitationId || '').replace(/</g, '&lt;');
          if (res.emailSent) {
            box.innerHTML = '<strong>✅ Provisioned in Clerk &amp; invitation email sent automatically to ' + safeEmail + '</strong>' +
              (idRef ? ' (<code>' + idRef + '</code>)' : '') + '.';
          } else {
            var label = res.status === 'existing' ? 'Linked existing Clerk account' : 'Created Clerk login account';
            box.innerHTML = '<strong>✅ ' + label + ':</strong> <code>' + idRef + '</code>. ' +
              (res.emailNote ? String(res.emailNote).replace(/</g, '&lt;') : 'Click "Send ERP Access Email" below to send a personalized welcome note.');
          }
        } else if (res && res.reason === 'missing_secret') {
          box.style.background = 'rgba(245, 158, 11, 0.1)';
          box.style.borderColor = 'rgba(245, 158, 11, 0.35)';
          box.style.color = '#92400e';
          box.innerHTML = '<strong>⚠ Automatic email &amp; Clerk invite not active yet:</strong> Cloudflare Worker Secret <code>CLERK_SECRET_KEY</code> (or optional <code>RESEND_API_KEY</code>) is not configured on <code>solari-sync-api</code>, <code>solari-prod-site</code>, and <code>solari-qa-site</code>. Add <code>CLERK_SECRET_KEY</code> in Cloudflare Dashboard → Workers → Settings → Variables and Secrets so Clerk sends invite emails automatically. Until then, click <strong>✉ Send ERP Access Email</strong> below.';
        } else if (res && res.reason === 'disabled') {
          box.innerHTML = 'Local QA / offline mode — automatic Clerk user creation runs on live Cloudflare deployments.';
        } else {
          box.style.background = 'rgba(239, 68, 68, 0.08)';
          box.style.borderColor = 'rgba(239, 68, 68, 0.3)';
          box.style.color = '#991b1b';
          var errText = (res && res.error) ? String(res.error).replace(/</g, '&lt;') : 'Automatic Clerk provisioning unavailable; use the manual fallback below.';
          box.innerHTML = '<strong>Clerk Auto-Provision Note:</strong> ' + errText;
        }
      });
    }
    document.getElementById('cp-copy-email').addEventListener('click', function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText('To: ' + (emp.email || '') + '\nSubject: ' + subject + '\n\n' + emailBody);
        Solari.UI.showToast('Copied ERP invitation email text.');
      }
    });
    document.getElementById('cp-copy-cli').addEventListener('click', function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(cliCmd);
        Solari.UI.showToast('Copied Clerk user creation command.');
      }
    });
    document.getElementById('cp-done').addEventListener('click', Solari.UI.closeModal);
  }

  function openHolidayModal() {
    if (!Solari.Store.isManagerOrUp()) {
      return Solari.UI.showToast('Only Managers and up can record or delete holidays.');
    }
    var state = Solari.Store.getState();
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone);
    var escH = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var customList = (state.customHolidays || []).map(function (h) {
      return '<tr>' +
        '<td class="tabular"><strong>' + escH(h.dateKey) + '</strong></td>' +
        '<td>' + escH(h.name) + '</td>' +
        '<td>' + escH(h.type || 'Company Holiday') + '</td>' +
        '<td>' + escH(h.addedBy || 'Manager') + '</td>' +
        '<td><button type="button" class="btn btn-danger btn-xs" data-action="delete-custom-holiday" data-hol-id="' + escH(h.id) + '">Remove</button></td>' +
      '</tr>';
    }).join('');
    var holYear = Number(todayKey.slice(0, 4)) || new Date().getUTCFullYear();
    var usMap = (Solari.Time.getUsHolidaysMap && Solari.Time.getUsHolidaysMap(holYear)) || {};
    var usHolidayRows = Object.keys(usMap).sort().map(function (dk) {
      return '<tr>' +
        '<td class="tabular"><strong>' + escH(dk) + '</strong></td>' +
        '<td>' + escH(usMap[dk]) + '</td>' +
        '<td style="text-align:right;"><button type="button" class="btn btn-secondary btn-xs" data-action="open-holiday-exempt-sched" data-date-key="' + escH(dk) + '">+ Exempt Agent Shift</button></td>' +
      '</tr>';
    }).join('');
    Solari.UI.openModal(
      'Manage Holidays (Blocks Scheduling)',
      '<div style="display:flex; flex-direction:column; gap:14px;">' +
        '<form id="form-add-holiday" style="display:flex; flex-direction:column; gap:10px; padding:12px; border:1px solid var(--border); border-radius:8px; background:var(--surface-subtle);">' +
          '<div style="font-weight:700; font-size:13px;">Add Holiday (Schedule Blocked Automatically)</div>' +
          '<div class="grid-3">' +
            '<div class="form-group"><label class="form-label" for="hol-date">Holiday Date</label><input id="hol-date" class="input" type="date" value="' + todayKey + '" required /></div>' +
            '<div class="form-group"><label class="form-label" for="hol-name">Holiday Name</label><input id="hol-name" class="input" type="text" placeholder="e.g. Bonifacio Day / Company Day" required /></div>' +
            '<div class="form-group"><label class="form-label" for="hol-type">Type</label><select id="hol-type" class="select"><option>Company Holiday</option><option>PH Holiday</option><option>US Holiday</option></select></div>' +
          '</div>' +
          '<div style="display:flex; justify-content:flex-end;"><button type="submit" class="btn btn-primary btn-sm">+ Record Holiday</button></div>' +
        '</form>' +
        '<div>' +
          '<div class="field-label" style="margin-bottom:6px;">US Federal Holidays (' + holYear + ') — Quick Agent Exemption</div>' +
          '<div class="table-wrap" style="max-height:200px; overflow-y:auto;"><table><thead><tr><th>Date</th><th>US Holiday</th><th style="text-align:right;">Exemption</th></tr></thead><tbody>' +
            (usHolidayRows || '<tr><td colspan="3" class="empty-state">No US federal holidays found.</td></tr>') +
          '</tbody></table></div>' +
        '</div>' +
        '<div>' +
          '<div class="field-label" style="margin-bottom:6px;">Custom Recorded Holidays (' + (state.customHolidays || []).length + ' + US Federal Holidays)</div>' +
          '<div class="table-wrap" style="max-height:180px; overflow-y:auto;"><table><thead><tr><th>Date</th><th>Holiday</th><th>Type</th><th>Added By</th><th>Action</th></tr></thead><tbody>' +
            (customList || '<tr><td colspan="5" class="empty-state">No custom holidays recorded yet. US Federal Holidays are blocked automatically unless exempted per agent.</td></tr>') +
          '</tbody></table></div>' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="hol-close">Done</button></div>' +
      '</div>'
    );
    document.getElementById('hol-close').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-add-holiday').addEventListener('submit', function (e) {
      e.preventDefault();
      var res = Solari.Store.addCustomHoliday({
        dateKey: document.getElementById('hol-date').value,
        name: document.getElementById('hol-name').value,
        type: document.getElementById('hol-type').value
      });
      if (res && res.ok) {
        Solari.UI.showToast('Recorded holiday ' + res.holiday.dateKey + ' (' + res.holiday.name + '). Scheduling is now blocked on this date.');
        openHolidayModal();
      } else {
        Solari.UI.showToast((res && res.error) || 'Could not record holiday.');
      }
    });
  }

  function openManualShiftModal() {
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone;
    var emp = Solari.Store.getActiveEmployee();
    var canPickEmp = Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp();
    var prevKey = Solari.Time.getPreviousDayKey(tz, Solari.Time.now());
    var clientList = (Solari.Store.getClients ? Solari.Store.getClients() : Solari.Data.CLIENTS).concat([{ name: 'Solari Management' }]);
    var clientOpts = clientList.map(function (c) {
      return '<option value="' + c.name + '"' + (c.name === 'iPermit' ? ' selected' : '') + '>' + c.name + '</option>';
    }).join('');
    var empOpts = (state.employees || []).map(function (e) {
      return '<option value="' + e.id + '"' + (e.id === emp.id ? ' selected' : '') + '>' + e.name.replace(/</g, '&lt;') + '</option>';
    }).join('');
    var dayCheckHtml = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (lbl, idx) {
      return '<label class="checkbox-pill"><input type="checkbox" name="ms-week-day" value="' + idx + '"' + (idx < 5 ? ' checked' : '') + ' /><span>' + lbl + '</span></label>';
    }).join('');

    var tzOpts = (Solari.Data.TIMEZONES || [{ id: tz, label: tz }]).map(function (z) {
      return '<option value="' + z.id + '"' + (z.id === tz ? ' selected' : '') + '>' + (z.label || z.id) + '</option>';
    }).join('');

    Solari.UI.openModal(
      'Add Manual Shift',
      '<form id="form-manual-shift" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="am-tabs" id="ms-mode-tabs">' +
          '<button type="button" class="am-tab active" data-ms-mode="daily">Daily</button>' +
          '<button type="button" class="am-tab" data-ms-mode="weekly">Weekly Selection</button>' +
          '<button type="button" class="am-tab" data-ms-mode="manual">Manual Range</button>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="ms-emp">Employee</label>' +
            '<select id="ms-emp" class="select"' + (canPickEmp ? '' : ' disabled') + '>' + empOpts + '</select>' +
          '</div>' +
          '<div class="form-group"><label class="form-label" for="ms-tz">Timezone</label>' +
            '<select id="ms-tz" class="select">' + tzOpts + '</select>' +
          '</div>' +
        '</div>' +
        '<div id="ms-daily-row">' +
          '<div class="form-group"><label class="form-label" for="ms-date">Shift Date</label><input id="ms-date" class="input" type="date" value="' + prevKey + '" /></div>' +
        '</div>' +
        '<div id="ms-weekly-row" hidden>' +
          '<div class="form-group" style="margin-bottom:8px;"><label class="form-label" for="ms-week-start">Week Start Date</label><input id="ms-week-start" class="input" type="date" value="' + prevKey + '" /></div>' +
          '<div class="form-group"><span class="form-label">Select Weekdays to Log</span><div style="display:flex; flex-wrap:wrap; gap:6px;">' + dayCheckHtml + '</div></div>' +
        '</div>' +
        '<div id="ms-manual-row" hidden>' +
          '<div class="grid-2">' +
            '<div class="form-group"><label class="form-label" for="ms-range-from">From Date</label><input id="ms-range-from" class="input" type="date" value="' + prevKey + '" /></div>' +
            '<div class="form-group"><label class="form-label" for="ms-range-to">To Date</label><input id="ms-range-to" class="input" type="date" value="' + prevKey + '" /></div>' +
          '</div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="ms-start">Clock In</label><input id="ms-start" class="input" type="time" value="09:00" required /></div>' +
          '<div class="form-group"><label class="form-label" for="ms-end">Clock Out</label><input id="ms-end" class="input" type="time" value="17:30" required /></div>' +
          '<div class="form-group"><label class="form-label" for="ms-break">Unpaid Break (m)</label><input id="ms-break" class="input" type="number" min="0" max="240" value="60" /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="ms-client">Client</label><select id="ms-client" class="select">' + clientOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="ms-project">Workflow</label><select id="ms-project" class="select">' + buildWorkflowOptionsHtml('iPermit') + '</select></div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:12px;">' +
          '<label class="checkbox-pill"><input id="ms-billable" type="checkbox" checked /><span>Billable Hours</span></label>' +
          '<div class="form-group" style="flex:1;"><input id="ms-note" class="input" type="text" placeholder="Optional work summary..." /></div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="ms-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Save Shift(s)</button>' +
        '</div>' +
      '</form>'
    );

    var msMode = 'daily';
    document.querySelectorAll('#ms-mode-tabs [data-ms-mode]').forEach(function (tabBtn) {
      tabBtn.addEventListener('click', function () {
        msMode = tabBtn.dataset.msMode;
        document.querySelectorAll('#ms-mode-tabs [data-ms-mode]').forEach(function (b) {
          b.classList.toggle('active', b === tabBtn);
        });
        document.getElementById('ms-daily-row').hidden = msMode !== 'daily';
        document.getElementById('ms-weekly-row').hidden = msMode !== 'weekly';
        document.getElementById('ms-manual-row').hidden = msMode !== 'manual';
      });
    });

    document.getElementById('ms-client').addEventListener('change', function (e) {
      var wfSel = document.getElementById('ms-project');
      if (e.target.value === 'Solari Management') {
        wfSel.innerHTML = (Solari.Store.getSolariManagementWorkflows() || []).map(function (w) {
          return '<option value="' + w.id + '">' + w.name + ' (Internal)</option>';
        }).join('');
        document.getElementById('ms-billable').checked = false;
      } else {
        wfSel.innerHTML = buildWorkflowOptionsHtml(e.target.value);
        var proj = Solari.Store.getProjectById(wfSel.value);
        document.getElementById('ms-billable').checked = !!(proj && proj.defaultBillable);
      }
    });
    document.getElementById('ms-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-manual-shift').addEventListener('submit', function (e) {
      e.preventDefault();
      var targetEmpId = document.getElementById('ms-emp').value || emp.id;
      var dates = [];
      if (msMode === 'daily') {
        dates = [document.getElementById('ms-date').value];
      } else if (msMode === 'weekly') {
        var wkBase = document.getElementById('ms-week-start').value || prevKey;
        document.querySelectorAll('input[name="ms-week-day"]:checked').forEach(function (chk) {
          dates.push(Solari.Time.shiftDateKey(wkBase, Number(chk.value) || 0));
        });
      } else {
        var fromKey = document.getElementById('ms-range-from').value || prevKey;
        var toKey = document.getElementById('ms-range-to').value || fromKey;
        var cur = fromKey;
        var guard = 0;
        while (cur <= toKey && guard < 31) {
          dates.push(cur);
          cur = Solari.Time.shiftDateKey(cur, 1);
          guard++;
        }
      }
      var chosenTz = (document.getElementById('ms-tz') && document.getElementById('ms-tz').value) || tz;
      var createdList = Solari.Store.addManualShiftBatch(targetEmpId, dates, {
        timezone: chosenTz,
        startTime: document.getElementById('ms-start').value,
        endTime: document.getElementById('ms-end').value,
        projectId: document.getElementById('ms-project').value,
        unpaidBreakMinutes: Number(document.getElementById('ms-break').value) || 0,
        billable: document.getElementById('ms-billable').checked,
        note: document.getElementById('ms-note').value
      });
      Solari.UI.closeModal();
      Solari.UI.showToast('Logged ' + createdList.length + ' shift entry(s).');
    });
  }

  function openSwapModal(prefill) {
    var opts = prefill || {};
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone;
    var active = Solari.Store.getActiveEmployee();
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz);
    var peerOpts = '<option value="">Open Coverage Pool (Any Available Colleague)</option>' +
      (state.employees || []).filter(function (e) { return e.id !== (opts.empId || active.id); }).map(function (e) {
        return '<option value="' + e.id + '">' + e.name.replace(/</g, '&lt;') + ' (' + e.location + ')</option>';
      }).join('');

    Solari.UI.openModal(
      'Request Schedule Swap / Coverage',
      '<form id="form-swap" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="sw-type">Request Type</label>' +
            '<select id="sw-type" class="select"><option value="Swap">Schedule Swap (Trade Shifts)</option><option value="Coverage">Shift Coverage Request</option></select>' +
          '</div>' +
          '<div class="form-group"><label class="form-label" for="sw-date">Shift Date</label>' +
            '<input id="sw-date" class="input" type="date" value="' + (opts.dateKey || todayKey) + '" required />' +
          '</div>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="sw-target">Swap / Cover Colleague</label><select id="sw-target" class="select">' + peerOpts + '</select></div>' +
        '<div class="form-group"><label class="form-label" for="sw-reason">Reason / Shift Notes</label><input id="sw-reason" class="input" type="text" placeholder="e.g., Agreed trade with colleague for morning shift..." required /></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="sw-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Submit Request</button>' +
        '</div>' +
      '</form>'
    );
    document.getElementById('sw-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-swap').addEventListener('submit', function (e) {
      e.preventDefault();
      Solari.Store.requestScheduleSwap({
        scheduleId: opts.schedId || '',
        employeeId: opts.empId || active.id,
        dateKey: document.getElementById('sw-date').value,
        type: document.getElementById('sw-type').value,
        targetEmployeeId: document.getElementById('sw-target').value,
        reason: document.getElementById('sw-reason').value
      });
      Solari.UI.closeModal();
      Solari.UI.showToast('Schedule swap/coverage request submitted.');
    });
  }

  function openOpexModal(existingId) {
    var list = (Solari.Store && Solari.Store.getOpexSubscriptions) ? Solari.Store.getOpexSubscriptions() : [];
    var it = existingId ? list.find(function (x) { return x && x.id === existingId; }) : null;
    var escAttr = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var cats = ((Solari.Views.OpEx && Solari.Views.OpEx.CATEGORIES) || ['Infrastructure', 'AI & Dev Tools', 'Networking & Proxy', 'Domains & Email', 'Auth & SaaS', 'Operations']).filter(function (c) { return c !== 'All'; });
    var techTypes = ((Solari.Views.OpEx && Solari.Views.OpEx.TECH_TYPES) || ['Agentic / AI', 'Host Server', 'VPN', 'Residential Proxy', 'Domain / DNS', 'Email & Workspace', 'Auth / SSO', 'Database / API', 'Code & CI/CD', 'Team Chat & Video', 'Other']).filter(function (t) { return t !== 'All'; });
    var methods = (Solari.Views.OpEx && Solari.Views.OpEx.PAYMENT_METHODS) || ['Credit / Debit Card', 'PayPal', 'Wise', 'Bank Transfer', 'GCash', 'Google Pay', 'Free Tier', 'Other'];
    var statuses = (Solari.Views.OpEx && Solari.Views.OpEx.STATUS_OPTIONS) || ['Active', 'Free Tier', 'Usage-Based', 'Paused', 'Cancelled'];
    var tzs = ['Asia/Manila', 'America/Los_Angeles', 'America/New_York', 'Europe/Berlin', 'UTC'];

    var curCat = (it && it.category) || 'Infrastructure';
    var curTechType = (it && it.techType) || 'Other';
    var curStatus = (it && it.status) || 'Active';
    var curCycle = (it && it.billingCycle) || 'monthly';
    var curCurrency = (it && it.currency) || 'USD';
    var curTz = (it && it.billingTimezone) || 'Asia/Manila';
    var curPay = (it && it.paymentMethod) || 'Credit / Debit Card';

    Solari.UI.openModal(
      it ? ('Edit Payable / Subscription') : 'Add Payable / Subscription',
      '<form id="form-opex-edit" data-opex-id="' + escAttr(it ? it.id : '') + '" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="opx-name">Service / Subscription Name</label><input id="opx-name" class="input" type="text" required placeholder="e.g., Hetzner Cloud CAX11" value="' + escAttr(it ? it.name : '') + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="opx-vendor">Vendor</label><input id="opx-vendor" class="input" type="text" placeholder="e.g., Hetzner, Google, Vultr" value="' + escAttr(it ? it.vendor : '') + '" /></div>' +
        '</div>' +
        '<div class="grid-4" style="display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:10px;">' +
          '<div class="form-group"><label class="form-label" for="opx-category">Category</label><select id="opx-category" class="select">' +
            cats.map(function (c) { return '<option value="' + escAttr(c) + '"' + (c === curCat ? ' selected' : '') + '>' + escAttr(c) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label" for="opx-tech-type">Tech Type</label><select id="opx-tech-type" class="select">' +
            techTypes.map(function (tt) { return '<option value="' + escAttr(tt) + '"' + (tt === curTechType ? ' selected' : '') + '>' + escAttr(tt) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label" for="opx-status">Status</label><select id="opx-status" class="select">' +
            statuses.map(function (st) { return '<option value="' + escAttr(st) + '"' + (st === curStatus ? ' selected' : '') + '>' + escAttr(st) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label" for="opx-cycle">Billing Cycle</label><select id="opx-cycle" class="select">' +
            '<option value="monthly"' + (curCycle === 'monthly' ? ' selected' : '') + '>Monthly</option>' +
            '<option value="yearly"' + (curCycle === 'yearly' ? ' selected' : '') + '>Yearly</option>' +
          '</select></div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="opx-currency">Currency</label><select id="opx-currency" class="select">' +
            ['USD', 'PHP', 'EUR'].map(function (c) { return '<option value="' + c + '"' + (c === curCurrency ? ' selected' : '') + '>' + c + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label" for="opx-monthly">Monthly Price</label><input id="opx-monthly" class="input tabular" type="number" min="0" step="0.01" value="' + escAttr(it ? it.monthlyAmount : '0.00') + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="opx-yearly">Yearly Price (Editable)</label><input id="opx-yearly" class="input tabular" type="number" min="0" step="0.01" value="' + escAttr(it ? it.yearlyAmount : '0.00') + '" /></div>' +
        '</div>' +
        '<div class="grid-4" style="display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:10px;">' +
          '<div class="form-group"><label class="form-label" for="opx-next-due">Next Due Date</label><input id="opx-next-due" class="input" type="date" value="' + escAttr(it ? it.nextDueDate : '') + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="opx-day">Billing Day (1–31)</label><input id="opx-day" class="input tabular" type="number" min="1" max="31" value="' + escAttr(it ? it.billingDay : 1) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="opx-time">Billing Time</label><input id="opx-time" class="input tabular" type="time" value="' + escAttr(it ? (it.billingTime || '09:00') : '09:00') + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="opx-tz">Timezone</label><select id="opx-tz" class="select">' +
            tzs.map(function (z) { return '<option value="' + z + '"' + (z === curTz ? ' selected' : '') + '>' + z + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="opx-pay-method">Payment Method</label><select id="opx-pay-method" class="select">' +
            methods.map(function (m) { return '<option value="' + escAttr(m) + '"' + (m === curPay ? ' selected' : '') + '>' + escAttr(m) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label" for="opx-pay-account">Card / Account Label</label><input id="opx-pay-account" class="input" type="text" placeholder="e.g., PayPal (jp@solaristaffing.com)" value="' + escAttr(it ? it.paymentAccount : '') + '" /></div>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="opx-billing-url">Vendor Billing / Payment Settings URL</label><input id="opx-billing-url" class="input" type="url" placeholder="https://accounts.hetzner.com/invoice" value="' + escAttr(it ? (it.billingUrl || '') : '') + '" /></div>' +
        '<label style="display:flex; align-items:center; gap:8px; font-size:12.5px; cursor:pointer;">' +
          '<input id="opx-auto-renew" type="checkbox"' + (!it || it.autoRenew ? ' checked' : '') + ' />' +
          '<span>Auto-Renew enabled (uncheck for manual invoice payment)</span>' +
        '</label>' +
        '<div class="form-group"><label class="form-label" for="opx-purpose">Purpose in Solari Stack</label><input id="opx-purpose" class="input" type="text" placeholder="What this service powers..." value="' + escAttr(it ? it.purpose : '') + '" /></div>' +
        '<div class="form-group"><label class="form-label" for="opx-notes">Notes</label><textarea id="opx-notes" class="textarea" rows="2" placeholder="Invoice reminders, seat counts, discount notes...">' + escAttr(it ? it.notes : '') + '</textarea></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="opx-cancel-btn">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">' + (it ? 'Save Changes' : 'Add to OpEx') + '</button>' +
        '</div>' +
      '</form>',
      { wide: true }
    );

    var mInp = document.getElementById('opx-monthly');
    var yInp = document.getElementById('opx-yearly');
    if (mInp && yInp) {
      mInp.addEventListener('input', function () {
        var m = Number(mInp.value);
        if (!isNaN(m) && m >= 0) yInp.value = (m * 12).toFixed(2);
      });
    }
    var cancelBtn = document.getElementById('opx-cancel-btn');
    if (cancelBtn) cancelBtn.addEventListener('click', Solari.UI.closeModal);
  }

  function openOpexPaymentModal(opexId) {
    var list = (Solari.Store && Solari.Store.getOpexSubscriptions) ? Solari.Store.getOpexSubscriptions() : [];
    var it = list.find(function (x) { return x && x.id === opexId; });
    if (!it) return Solari.UI.showToast('Subscription not found.');
    var escAttr = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var methods = (Solari.Views.OpEx && Solari.Views.OpEx.PAYMENT_METHODS) || ['Credit / Debit Card', 'PayPal', 'Wise', 'Bank Transfer', 'GCash', 'Google Pay', 'Free Tier', 'Other'];

    Solari.UI.openModal(
      'Change Payment Method · ' + it.name,
      '<form id="form-opex-payment" data-opex-id="' + escAttr(it.id) + '" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="font-size:12.5px; color:var(--text-secondary);">Update the payment method, card/account label, or auto-renewal preference for <strong>' + escAttr(it.name) + '</strong>.</div>' +
        '<div class="form-group"><label class="form-label" for="opx-pm-method">Payment Method</label><select id="opx-pm-method" class="select">' +
          methods.map(function (m) { return '<option value="' + escAttr(m) + '"' + (m === it.paymentMethod ? ' selected' : '') + '>' + escAttr(m) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="form-group"><label class="form-label" for="opx-pm-account">Card / Account Label</label><input id="opx-pm-account" class="input" type="text" placeholder="e.g., Wise Business / Visa •••• 1234" value="' + escAttr(it.paymentAccount || '') + '" /></div>' +
        '<div class="form-group"><label class="form-label" for="opx-pm-url">Billing / Payment Settings URL</label><input id="opx-pm-url" class="input" type="url" placeholder="https://..." value="' + escAttr(it.billingUrl || '') + '" /></div>' +
        (it.billingUrl && /^https?:\/\//i.test(it.billingUrl)
          ? '<a href="' + escAttr(it.billingUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm" style="align-self:flex-start;">Open Vendor Billing Portal ↗</a>'
          : '') +
        '<label style="display:flex; align-items:center; gap:8px; font-size:12.5px; cursor:pointer;">' +
          '<input id="opx-pm-auto" type="checkbox"' + (it.autoRenew ? ' checked' : '') + ' />' +
          '<span>Auto-Renew enabled</span>' +
        '</label>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="opx-pm-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Update Payment Method</button>' +
        '</div>' +
      '</form>'
    );
    var cBtn = document.getElementById('opx-pm-cancel');
    if (cBtn) cBtn.addEventListener('click', Solari.UI.closeModal);
  }

  function openPtoModal() {
    var state = Solari.Store.getState();
    var emp = Solari.Store.getActiveEmployee();
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone);
    var lp = (Solari.Store && Solari.Store.getLeavePolicyConfig)
      ? Solari.Store.getLeavePolicyConfig()
      : { allowSickBackfileInCutoff: true, ptoAdvanceNoticeDays: 14 };
    var ptoNoticeDays = Math.max(0, Number(lp.ptoAdvanceNoticeDays !== undefined ? lp.ptoAdvanceNoticeDays : 14) || 0);
    var cutoff = (Solari.Time && typeof Solari.Time.getCutoffPeriod === 'function')
      ? Solari.Time.getCutoffPeriod(Solari.Time.now(), state.selectedTimezone)
      : { startKey: todayKey, endKey: todayKey, label: todayKey };
    var nextKey = Solari.Time.shiftDateKey(todayKey, ptoNoticeDays);
    var ptoBal = Solari.Time.computePtoBalance(emp, state.ptoRequests || []);
    var typeOpts = Solari.Data.PTO_TYPES.map(function (t) {
      return '<option value="' + t.id + '">' + t.label + '</option>';
    }).join('');
    var sickPolicyText = lp.allowSickBackfileInCutoff
      ? ('same-day or back-filed within current cut-off (<strong>' + cutoff.label + '</strong>, from <strong>' + cutoff.startKey + '</strong>)')
      : 'same-day / future only (back-filing disabled)';

    Solari.UI.openModal(
      'Request Leave (PTO / Sick Leave)',
      '<form id="form-pto" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="form-group"><label class="form-label">Employee</label><input class="input" type="text" value="' + emp.name.replace(/"/g, '&quot;') + '" disabled /></div>' +
        '<div style="font-size:12px; color:var(--text-secondary); padding:8px 10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm);">' +
          '<strong>Accrual &amp; Policy:</strong> PTO requires <strong>' + ptoNoticeDays + ' days advance notice</strong>. Sick Leave: ' + sickPolicyText + '. Hours are capped to your <strong>available accrued balance</strong>.' +
          '<div id="pto-avail-banner" style="margin-top:4px; font-weight:600; color:var(--text);"></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="pto-type">Leave Type</label><select id="pto-type" class="select">' + typeOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="pto-hours">Hours Requested (Accrued Available)</label><input id="pto-hours" class="input tabular" type="number" min="0" step="0.5" max="0" value="0" required /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="pto-start">Start Date</label><input id="pto-start" class="input" type="date" value="' + nextKey + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="pto-end">End Date</label><input id="pto-end" class="input" type="date" value="' + nextKey + '" required /></div>' +
        '</div>' +
        '<div id="pto-err-box" class="auth-error-box" hidden></div>' +
        '<div class="form-group"><label class="form-label" for="pto-reason">Notes</label><textarea id="pto-reason" class="textarea" rows="2" placeholder="Coverage plan or reason..."></textarea></div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="pto-cancel">Cancel</button><button type="submit" class="btn btn-primary" id="pto-submit-btn">Submit Leave Request</button></div>' +
      '</form>'
    );

    var ptoTypeSel = document.getElementById('pto-type');
    var ptoStartEl = document.getElementById('pto-start');
    var ptoEndEl = document.getElementById('pto-end');
    var ptoHoursEl = document.getElementById('pto-hours');
    var ptoAvailBanner = document.getElementById('pto-avail-banner');
    var ptoSubmitBtn = document.getElementById('pto-submit-btn');

    function syncPtoDateHint() {
      var errElHint = document.getElementById('pto-err-box');
      if (errElHint) { errElHint.hidden = true; errElHint.textContent = ''; }
      var minDate = ptoTypeSel.value === 'vacation'
        ? Solari.Time.shiftDateKey(todayKey, ptoNoticeDays)
        : (ptoTypeSel.value === 'sick'
            ? (lp.allowSickBackfileInCutoff ? cutoff.startKey : todayKey)
            : todayKey);
      ptoStartEl.min = minDate;
      ptoEndEl.min = minDate;
      if (ptoTypeSel.value === 'vacation' && ptoStartEl.value < minDate) {
        ptoStartEl.value = minDate;
        if (ptoEndEl.value < minDate) ptoEndEl.value = minDate;
      } else if (ptoTypeSel.value === 'sick') {
        ptoStartEl.value = todayKey;
        ptoEndEl.value = todayKey;
      }
      var bucket = ptoTypeSel.value === 'sick' ? ptoBal.sick : (ptoTypeSel.value === 'personal' ? ptoBal.personal : ptoBal.vacation);
      var avail = Math.max(0, Math.round(((bucket ? bucket.remaining : 0) - (bucket ? bucket.pending : 0)) * 100) / 100);
      if (ptoHoursEl) {
        ptoHoursEl.min = avail > 0 ? '0.5' : '0';
        ptoHoursEl.max = String(Math.max(0, avail));
        ptoHoursEl.value = String(avail);
        ptoHoursEl.disabled = avail <= 0;
      }
      if (ptoAvailBanner) {
        ptoAvailBanner.textContent = 'Available accrued balance for selected leave: ' + avail + 'h remaining (PTO: ' + ptoBal.vacation.remaining + 'h · Sick: ' + ptoBal.sick.remaining + 'h)';
      }
      if (ptoSubmitBtn) {
        ptoSubmitBtn.disabled = avail <= 0;
      }
    }
    syncPtoDateHint();
    ptoTypeSel.addEventListener('change', syncPtoDateHint);
    ptoStartEl.addEventListener('change', function () {
      if (ptoStartEl.value) {
        ptoEndEl.min = ptoStartEl.value;
        if (!ptoEndEl.value || ptoEndEl.value < ptoStartEl.value) {
          ptoEndEl.value = ptoStartEl.value;
        }
      }
    });

    document.getElementById('pto-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-pto').addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = document.getElementById('pto-err-box');
      var startDate = ptoStartEl.value;
      var endDate = ptoEndEl.value;
      if (endDate < startDate) endDate = startDate;
      var res = Solari.Store.requestPto({
        employeeId: emp.id,
        type: ptoTypeSel.value,
        startDate: startDate,
        endDate: endDate,
        hours: Number(document.getElementById('pto-hours').value) || 0,
        reason: document.getElementById('pto-reason').value,
        autoApprove: false,
        enforceNotice: true
      });
      if (res && res.ok === false) {
        if (errEl) {
          errEl.textContent = res.error;
          errEl.hidden = false;
        }
        return;
      }
      Solari.UI.closeModal();
      Solari.UI.showToast('Leave request submitted to Approval Center.');
    });
  }

  function openAddUserModal(options) {
    var opts = options || {};
    var state = Solari.Store.getState();
    var tzOpts = Solari.Data.TIMEZONES.map(function (tz) {
      return '<option value="' + tz.id + '"' + (tz.id === state.selectedTimezone ? ' selected' : '') + '>' + tz.label + '</option>';
    }).join('');

    var canAllRoles = Solari.Store.hasPermission('manage_all_roles');
    var canBizRoles = Solari.Store.hasPermission('manage_business_roles');
    var roleBoxesHtml = (Solari.Data.ACCESS_ROLES || []).map(function (r) {
      var disabled = !canAllRoles && (!canBizRoles || r.id === 'Admin' || r.id === 'CEO');
      return '<label class="checkbox-pill" style="font-size:12.5px; padding:5px 9px;' + (disabled ? ' opacity:0.55;' : '') + '">' +
        '<input type="checkbox" name="emp-access-role" value="' + r.id + '"' + (r.id === 'Agent' ? ' checked' : '') + (disabled ? ' disabled' : '') + ' />' +
        '<span>' + r.name + '</span>' +
      '</label>';
    }).join('');

    Solari.UI.openModal(
      'Add User to Directory',
      '<form id="form-add-emp" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="emp-name">Full Name</label><input id="emp-name" class="input" type="text" placeholder="e.g., Alex Rivera" required /></div>' +
          '<div class="form-group"><label class="form-label" for="emp-email">Work Email</label><input id="emp-email" class="input" type="email" placeholder="alex@fairtradeoutsourcing.com" /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="emp-role">Job Title</label><input id="emp-role" class="input" type="text" value="Support Agent" /></div>' +
          '<div class="form-group"><label class="form-label" for="emp-dept">Department</label><input id="emp-dept" class="input" type="text" value="Delivery" /></div>' +
        '</div>' +
        '<div class="form-group"><span class="form-label">Access Levels</span><div style="display:flex; flex-wrap:wrap; gap:6px;">' + roleBoxesHtml + '</div></div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="emp-tz">Home Timezone</label><select id="emp-tz" class="select">' + tzOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="emp-start">Shift Start</label><input id="emp-start" class="input" type="time" value="09:00" /></div>' +
          '<div class="form-group"><label class="form-label" for="emp-rate">Billable $/hr</label><input id="emp-rate" class="input" type="number" min="0" value="95" /></div>' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="emp-cancel">Cancel</button><button type="submit" class="btn btn-primary">Create User</button></div>' +
      '</form>'
    );

    document.getElementById('emp-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-add-emp').addEventListener('submit', function (e) {
      e.preventDefault();
      var chosenRoles = Array.prototype.map.call(document.querySelectorAll('input[name="emp-access-role"]:checked'), function (el) { return el.value; });
      if (!chosenRoles.length) chosenRoles = ['Agent'];
      var emp = Solari.Store.addEmployee({
        name: document.getElementById('emp-name').value,
        email: document.getElementById('emp-email').value,
        role: document.getElementById('emp-role').value,
        roles: chosenRoles,
        department: document.getElementById('emp-dept').value,
        timezone: document.getElementById('emp-tz').value,
        scheduledStart: document.getElementById('emp-start').value,
        hourlyRate: document.getElementById('emp-rate').value,
        selectAfterAdd: opts.selectAfterAdd !== false
      });
      Solari.UI.closeModal();
      if (emp) {
        if (opts.selectAfterAdd === false) Solari.UI.selectAccessUser(emp.id);
        Solari.UI.showToast('Added user ' + emp.name + ' & queued ERP email notice.');
        openClerkProvisionModal(emp);
      }
    });
  }

  function openScheduleModal(editSchedId, defaultEmpId, defaultDateKey, modalOpts) {
    var state = Solari.Store.getState();
    var opts = modalOpts || {};
    var existing = editSchedId ? (state.schedules || []).find(function (s) { return s.id === editSchedId; }) : null;
    if (existing && !Solari.Store.isManagerOrUp()) {
      return Solari.UI.showToast('Only Managers and up can edit schedules.');
    }
    var canExemptHol = Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp();
    var preCheckExempt = Boolean((existing && existing.holidayExempt) || opts.holidayExempt);
    var todayKey = defaultDateKey || Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone);
    var activeSchedEmps = (state.employees || []).filter(function (e) {
      if (!e) return false;
      if (existing && e.id === existing.employeeId) return true;
      return String(e.status || 'Active').trim().toLowerCase() === 'active';
    });
    var targetEmpId = existing ? existing.employeeId : (defaultEmpId || (activeSchedEmps[0] && activeSchedEmps[0].id));
    var empOpts = activeSchedEmps.map(function (e) {
      return '<option value="' + e.id + '"' + (targetEmpId === e.id ? ' selected' : '') + '>' + e.name.replace(/</g, '&lt;') + '</option>';
    }).join('');
    var allWorkflows = Solari.Store.getAllProjects().concat(Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : []);
    var wfOpts = allWorkflows.map(function (p) {
      var val = p.client + ' · ' + p.name;
      return '<option value="' + val.replace(/"/g, '&quot;') + '"' + (existing && existing.workflow === val ? ' selected' : '') + '>' + val.replace(/</g, '&lt;') + '</option>';
    }).join('');
    var chosenTz = existing ? (existing.timezone || 'General') : 'General';
    var tzDropdownOpts = '<option value="General"' + (chosenTz === 'General' ? ' selected' : '') + '>General (Org / User Default Timezone)</option>' +
      Solari.Data.TIMEZONES.map(function (tz) {
        return '<option value="' + tz.id + '"' + (chosenTz === tz.id ? ' selected' : '') + '>' + tz.label + '</option>';
      }).join('');
    var schedMode = existing ? (existing.mode || 'daily') : 'daily';

    Solari.UI.openModal(
      existing ? 'Edit Schedule Entry' : 'Add Schedule',
      '<form id="form-assign-sched" style="display:flex; flex-direction:column; gap:12px;">' +
        (!existing
          ? '<div class="am-tabs" id="sc-mode-tabs" style="align-self:flex-start;">' +
              '<button type="button" class="am-tab active" data-sc-mode="daily">Daily</button>' +
              '<button type="button" class="am-tab" data-sc-mode="weekly">Weekly</button>' +
              '<button type="button" class="am-tab" data-sc-mode="monthly">Monthly</button>' +
            '</div>'
          : '') +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="sc-emp">Employee</label><select id="sc-emp" class="select">' + empOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="sc-date">' + (existing ? 'Schedule Date' : 'Start / Reference Date') + '</label><input id="sc-date" class="input" type="date" value="' + (existing ? existing.dateKey : todayKey) + '" required /></div>' +
        '</div>' +
        '<label class="checkbox-pill" style="align-self:flex-start;">' +
          '<input id="sc-flexible" type="checkbox"' + (existing && existing.flexible ? ' checked' : '') + ' />' +
          '<span>Flexible Schedule (Target Hours instead of Fixed Shift Times)</span>' +
        '</label>' +
        '<div id="sc-fixed-row" class="grid-3"' + (existing && existing.flexible ? ' hidden' : '') + '>' +
          '<div class="form-group"><label class="form-label" for="sc-start">Start Time</label><input id="sc-start" class="input" type="time" value="' + (existing && !existing.flexible ? existing.start : '09:00') + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="sc-end">End Time</label><input id="sc-end" class="input" type="time" value="' + (existing && !existing.flexible ? existing.end : '18:00') + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="sc-tz">Timezone</label><select id="sc-tz" class="select">' + tzDropdownOpts + '</select></div>' +
        '</div>' +
        '<div id="sc-flex-row" class="grid-2"' + (existing && existing.flexible ? '' : ' hidden') + '>' +
          '<div class="form-group"><label class="form-label" for="sc-target-hrs">Required Target Hours</label><input id="sc-target-hrs" class="input tabular" type="number" min="1" step="0.5" value="' + (existing ? (existing.targetHours || 8) : 8) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="sc-target-unit">Target Cadence</label><select id="sc-target-unit" class="select"><option value="day"' + (existing && String(existing.targetUnit || '').indexOf('week') !== -1 ? '' : ' selected') + '>Hours / Day</option><option value="week"' + (existing && String(existing.targetUnit || '').indexOf('week') !== -1 ? ' selected' : '') + '>Hours / Week</option></select></div>' +
        '</div>' +
        '<div id="sc-holiday-box" hidden style="padding:10px 12px; border:1.5px solid #f59e0b; border-radius:9px; background:rgba(245,158,11,0.1); font-size:12.5px;">' +
          '<div style="font-weight:700; color:#b45309; margin-bottom:4px;">★ US / Recorded Holiday Detected: <span id="sc-holiday-list"></span></div>' +
          (canExemptHol
            ? '<label style="display:flex; align-items:flex-start; gap:8px; cursor:pointer; font-weight:600; margin-top:4px;">' +
                '<input id="sc-holiday-exempt" type="checkbox"' + (preCheckExempt ? ' checked' : '') + ' style="margin-top:2px;" />' +
                '<span>Exempt &amp; schedule agent to work on this holiday</span>' +
              '</label>' +
              '<div style="font-size:11px; color:var(--text-secondary); margin-top:4px;">Unchecked = holiday dates are automatically skipped/blocked. Checked = agent is scheduled with a <strong>★ Holiday Exempt</strong> badge.</div>'
            : '<div style="font-size:11.5px; color:var(--text-secondary);">Contact a Supervisor or Manager to request a Holiday Exemption.</div>') +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="sc-wf">Workflow</label><select id="sc-wf" class="select">' + wfOpts + '</select></div>' +
        '<div id="sc-mode-hint" style="font-size:12px; color:var(--text-muted);">' + (existing ? 'Update this schedule item.' : 'Adds a schedule entry on the selected date (General timezone by default).') + '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="sc-cancel">Cancel</button><button type="submit" class="btn btn-primary">' + (existing ? 'Save Changes' : 'Save Schedule') + '</button></div>' +
      '</form>'
    );

    var flexChk = document.getElementById('sc-flexible');
    var fixedRow = document.getElementById('sc-fixed-row');
    var flexRow = document.getElementById('sc-flex-row');
    var targetHrsEl = document.getElementById('sc-target-hrs');
    var targetUnitEl = document.getElementById('sc-target-unit');
    var modeHintEl = document.getElementById('sc-mode-hint');
    var scDateEl = document.getElementById('sc-date');
    var scHolidayBox = document.getElementById('sc-holiday-box');
    var scHolidayList = document.getElementById('sc-holiday-list');
    var scHolidayExemptChk = document.getElementById('sc-holiday-exempt');

    function refreshHolidaySuggestion() {
      if (!scHolidayBox || !scHolidayList || !scDateEl) return;
      var baseDk = scDateEl.value;
      if (!baseDk || !Solari.Store.getHolidayForDate) {
        scHolidayBox.hidden = true;
        return;
      }
      var modeNow = existing ? 'daily' : schedMode;
      var maxDays = modeNow === 'daily' ? 1 : (modeNow === 'weekly' ? 5 : 20);
      var found = [];
      var cursor = 0;
      var checked = 0;
      while (checked < maxDays && cursor < 40) {
        var dk = Solari.Time.shiftDateKey(baseDk, cursor);
        cursor++;
        if (modeNow !== 'daily' && Solari.Time.isWeekendDateKey(dk)) continue;
        var h = Solari.Store.getHolidayForDate(dk);
        if (h) found.push(dk + ' · ' + h.name);
        checked++;
      }
      if (found.length) {
        scHolidayList.textContent = found.join(', ');
        scHolidayBox.hidden = false;
      } else {
        scHolidayBox.hidden = true;
        if (scHolidayExemptChk && !opts.holidayExempt) scHolidayExemptChk.checked = false;
      }
    }
    refreshHolidaySuggestion();
    if (scDateEl) {
      scDateEl.addEventListener('change', refreshHolidaySuggestion);
      scDateEl.addEventListener('input', refreshHolidaySuggestion);
    }

    document.querySelectorAll('#sc-mode-tabs [data-sc-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        schedMode = btn.dataset.scMode;
        document.querySelectorAll('#sc-mode-tabs [data-sc-mode]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        if (schedMode === 'daily') {
          targetUnitEl.value = 'day';
          if (Number(targetHrsEl.value) === 40) targetHrsEl.value = '8';
          modeHintEl.textContent = 'Adds a schedule entry on the selected date.';
        } else if (schedMode === 'weekly') {
          targetUnitEl.value = 'week';
          if (Number(targetHrsEl.value) === 8) targetHrsEl.value = '40';
          modeHintEl.textContent = 'Populates Mon–Fri weekday shifts for the selected week (5 workdays).';
        } else {
          modeHintEl.textContent = 'Populates Mon–Fri weekday shifts across a 30-day monthly horizon.';
        }
        refreshHolidaySuggestion();
      });
    });

    flexChk.addEventListener('change', function () {
      fixedRow.hidden = flexChk.checked;
      flexRow.hidden = !flexChk.checked;
    });

    document.getElementById('sc-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-assign-sched').addEventListener('submit', function (e) {
      e.preventDefault();
      var tzVal = document.getElementById('sc-tz') ? document.getElementById('sc-tz').value : 'General';
      var allowHolidayVal = Boolean(scHolidayExemptChk && scHolidayExemptChk.checked);
      if (existing) {
        var upd = Solari.Store.updateScheduleShift(existing.id, {
          employeeId: document.getElementById('sc-emp').value,
          dateKey: document.getElementById('sc-date').value,
          flexible: flexChk.checked,
          targetHours: Number(targetHrsEl.value) || 8,
          targetUnit: targetUnitEl.value === 'week' ? 'hrs/week' : 'hrs/day',
          start: document.getElementById('sc-start').value,
          end: document.getElementById('sc-end').value,
          timezone: tzVal || 'General',
          workflow: document.getElementById('sc-wf').value,
          allowHoliday: allowHolidayVal
        });
        if (upd && upd.blockedByHoliday) {
          refreshHolidaySuggestion();
          return Solari.UI.showToast(upd.error + ' Check "Exempt & schedule agent" above to override.');
        }
        Solari.UI.closeModal();
        Solari.UI.showToast(upd.ok ? ('Schedule updated' + (upd.schedule && upd.schedule.holidayExempt ? ' (★ Holiday Exempt).' : '.')) : upd.error);
        return;
      }
      var created = Solari.Store.addScheduleBatch({
        employeeId: document.getElementById('sc-emp').value,
        dateKey: document.getElementById('sc-date').value,
        mode: schedMode,
        flexible: flexChk.checked,
        targetHours: Number(targetHrsEl.value) || 8,
        targetUnit: targetUnitEl.value,
        start: document.getElementById('sc-start').value,
        end: document.getElementById('sc-end').value,
        timezone: tzVal || 'General',
        workflow: document.getElementById('sc-wf').value,
        allowHoliday: allowHolidayVal
      });
      var blockedList = created && created.blockedHolidayDates ? created.blockedHolidayDates : [];
      var exemptList = created && created.exemptedHolidayDates ? created.exemptedHolidayDates : [];
      if (created.length === 0 && blockedList.length) {
        refreshHolidaySuggestion();
        return Solari.UI.showToast('Schedule blocked: ' + blockedList[0].dateKey + ' is a holiday (' + blockedList[0].name + '). Check "Exempt & schedule agent" to override.');
      }
      Solari.UI.closeModal();
      if (exemptList.length) {
        Solari.UI.showToast('Added ' + created.length + ' schedule(s) (★ Holiday Exempt: ' + exemptList.map(function (b) { return b.dateKey; }).join(', ') + ').');
      } else if (blockedList.length) {
        Solari.UI.showToast('Added ' + created.length + ' schedule(s). Skipped ' + blockedList.length + ' holiday date(s): ' + blockedList.map(function (b) { return b.dateKey; }).join(', ') + '.');
      } else {
        Solari.UI.showToast('Added ' + created.length + ' ' + schedMode + (flexChk.checked ? ' flexible' : '') + ' schedule record(s).');
      }
    });
  }

  function openAnnouncementModal(editAnnId) {
    var state = Solari.Store.getState();
    var existing = editAnnId ? (state.announcements || []).find(function (a) { return a.id === editAnnId; }) : null;
    var isAdmin = Boolean(Solari.Store.isAdminOrCeo && Solari.Store.isAdminOrCeo());
    if (existing && existing.archived && !isAdmin) {
      return Solari.UI.showToast('Only Admin or CEO can edit archived announcements.');
    }
    var cats = ['General Announcement', 'Memos', 'RecruitCaster', 'ERP Releases', 'Message from Executive'].filter(function (c) {
      return c !== 'ERP Releases' || isAdmin;
    });
    var activeCat = existing
      ? (Solari.Views.Home && Solari.Views.Home.normalizeBoard ? Solari.Views.Home.normalizeBoard(existing.category) : existing.category)
      : (Solari.Views.Home && Solari.Views.Home.getAnnouncementBoard && Solari.Views.Home.getAnnouncementBoard() !== 'All'
          ? Solari.Views.Home.getAnnouncementBoard()
          : 'General Announcement');
    if (cats.indexOf(activeCat) === -1) activeCat = 'General Announcement';
    var catOpts = cats.map(function (c) {
      return '<option value="' + c + '"' + (activeCat === c ? ' selected' : '') + '>' + c + '</option>';
    }).join('');
    var reqLinkOpts = '<option value="">-- Optional: Link to Recruitment Hub Requisition --</option>' +
      (state.requisitions || []).map(function (req) {
        var sel = existing && existing.requisitionId === req.id;
        return '<option value="' + req.id.replace(/"/g, '&quot;') + '"' + (sel ? ' selected' : '') + '>' +
          (req.title + ' (' + req.client + (req.assignedWorkflow ? ' · ' + req.assignedWorkflow : '') + ')').replace(/</g, '&lt;') +
        '</option>';
      }).join('');
    var mentionHintList = (state.employees || []).slice(0, 6).map(function (e) {
      return '@' + (e.firstName || e.name.split(' ')[0]);
    }).join(', ');

    Solari.UI.openModal(
      existing ? 'Edit Announcement / Memo' : 'Post Announcement / Memo',
      '<form id="form-ann" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="ann-cat">Board Type</label><select id="ann-cat" class="select">' + catOpts + '</select></div>' +
          '<div style="display:flex; gap:10px; align-items:end; flex-wrap:wrap;">' +
            '<label class="checkbox-pill"><input id="ann-pin" type="checkbox"' + (!existing || existing.pinned ? ' checked' : '') + ' /><span>Pin to Top</span></label>' +
            (isAdmin && existing ? '<label class="checkbox-pill"><input id="ann-archived" type="checkbox"' + (existing.archived ? ' checked' : '') + ' /><span>Archived</span></label>' : '') +
          '</div>' +
        '</div>' +
        '<div class="form-group" id="ann-req-link-wrap"' + (activeCat === 'RecruitCaster' ? '' : ' hidden') + '>' +
          '<label class="form-label" for="ann-req-link">Link Job Opening to Recruitment Hub</label>' +
          '<select id="ann-req-link" class="select">' + reqLinkOpts + '</select>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="ann-title">Title</label><input id="ann-title" class="input" type="text" required placeholder="Headline..." value="' + (existing ? existing.title.replace(/"/g, '&quot;') : '') + '" /></div>' +
        '<div class="form-group"><label class="form-label" for="ann-body">Message (tag teammates with @Name or @all for desktop notifications)</label><textarea id="ann-body" class="textarea" rows="5" required>' + (existing ? existing.body.replace(/</g, '&lt;') : '') + '</textarea></div>' +
        '<div style="font-size:11.5px; color:var(--text-muted);">Quick mentions: @all, @everyone' + (mentionHintList ? (', ' + mentionHintList) : '') + '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="ann-cancel">Cancel</button><button type="submit" class="btn btn-primary">' + (existing ? 'Save Announcement' : 'Publish Memo') + '</button></div>' +
      '</form>'
    );
    var annCatEl = document.getElementById('ann-cat');
    var annReqWrapEl = document.getElementById('ann-req-link-wrap');
    if (annCatEl && annReqWrapEl) {
      annCatEl.addEventListener('change', function () {
        annReqWrapEl.hidden = annCatEl.value !== 'RecruitCaster';
      });
    }
    document.getElementById('ann-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-ann').addEventListener('submit', function (e) {
      e.preventDefault();
      var chosenCat = document.getElementById('ann-cat').value;
      var chosenReqId = (chosenCat === 'RecruitCaster' && document.getElementById('ann-req-link'))
        ? document.getElementById('ann-req-link').value
        : (existing ? existing.requisitionId : '');
      var linkedReq = chosenReqId ? (Solari.Store.getState().requisitions || []).find(function (rq) { return rq.id === chosenReqId; }) : null;
      var payload = {
        category: chosenCat,
        pinned: document.getElementById('ann-pin').checked,
        title: document.getElementById('ann-title').value,
        body: document.getElementById('ann-body').value
      };
      if (isAdmin && existing && document.getElementById('ann-archived')) {
        payload.archived = document.getElementById('ann-archived').checked;
      }
      if (chosenCat === 'RecruitCaster' && linkedReq) {
        payload.type = 'job-opening';
        payload.requisitionId = linkedReq.id;
        payload.jobMeta = {
          reqId: linkedReq.id,
          title: linkedReq.title,
          client: linkedReq.client,
          workflow: linkedReq.assignedWorkflow || '',
          department: linkedReq.department || 'Delivery',
          location: linkedReq.location || 'Iloilo, PH',
          openings: linkedReq.openings || 1,
          skillset: linkedReq.skillset || 'Non-Voice',
          salaryOffered: linkedReq.salaryOffered || 32000,
          includeInternetStipend: !!linkedReq.includeInternetStipend,
          internetStipendAmount: linkedReq.internetStipendAmount || 0,
          jobDescriptionName: linkedReq.jobDescriptionName || linkedReq.resumeAttachmentName || '',
          jobDescriptionSummary: linkedReq.jobDescriptionSummary || '',
          hiringManager: linkedReq.hiringManager || ''
        };
      }
      var hasMentionToken = /@\S+/.test((payload.title || '') + ' ' + (payload.body || ''));
      if (hasMentionToken && 'Notification' in global && global.Notification && global.Notification.permission === 'default') {
        try { global.Notification.requestPermission(); } catch (err) {}
      }
      var resAnn = existing
        ? Solari.Store.updateAnnouncement(existing.id, payload)
        : Solari.Store.addAnnouncement(payload);
      if (resAnn && resAnn.mentions && resAnn.mentions.length) {
        var names = resAnn.mentions.map(function (m) { return '@' + m.name; }).join(', ');
        maybeShowBrowserNotification('Solari Mention: ' + resAnn.title, 'Mentioned ' + names + ' — ' + (resAnn.body || '').slice(0, 140));
        Solari.UI.showToast((existing ? 'Announcement updated' : 'Announcement published') + ' · Desktop notification queued (' + resAnn.mentions.length + ' notified)');
      } else {
        Solari.UI.showToast(existing ? 'Announcement updated.' : 'Announcement published.');
      }
      Solari.UI.closeModal();
    });
  }

  function formatMsToDateAndTime(ms, tz) {
    var dateKey = Solari.Time.getDateKeyInZone(ms, tz);
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit'
    }).formatToParts(new Date(ms));
    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    var h = map.hour === '24' ? '00' : (map.hour || '09');
    return { dateKey: dateKey, time: h + ':' + (map.minute || '00') };
  }

  function openEditShiftModal(shiftId) {
    if (!Solari.Store.isManagerOrUp()) {
      return Solari.UI.showToast('Only Managers and up can edit timeclocks directly.');
    }
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone;
    var sh = (state.shifts || []).find(function (item) { return item.id === shiftId; });
    if (!sh) return Solari.UI.showToast('Shift not found.');
    var emp = (state.employees || []).find(function (e) { return e.id === sh.employeeId; }) || { name: sh.employeeId };
    var inDT = formatMsToDateAndTime(sh.clockInMs, tz);
    var outDT = sh.clockOutMs ? formatMsToDateAndTime(sh.clockOutMs, tz) : formatMsToDateAndTime(Solari.Time.now(), tz);
    var endRef = sh.clockOutMs || Solari.Time.now();
    var unpaidMins = Math.round(((sh.breaks || []).filter(function (b) { return b && !b.paid; }).reduce(function (sum, b) {
      return sum + Math.max(0, (b.endMs || endRef) - b.startMs);
    }, 0)) / 60000);
    var seg0 = (sh.segments && sh.segments[0]) || { projectId: 'ipermit-permit-application', billable: false, note: '' };
    var allWorkflows = Solari.Store.getAllProjects().concat(Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : []);
    var wfOpts = allWorkflows.map(function (p) {
      return '<option value="' + p.id + '"' + (p.id === seg0.projectId ? ' selected' : '') + '>' + p.client.replace(/</g, '&lt;') + ' · ' + p.name.replace(/</g, '&lt;') + '</option>';
    }).join('');

    Solari.UI.openModal(
      'Edit Timeclock (' + emp.name + ')',
      '<form id="form-edit-shift" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="es-date">Date</label><input id="es-date" class="input" type="date" value="' + inDT.dateKey + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="es-in">Clock In</label><input id="es-in" class="input" type="time" value="' + inDT.time + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="es-out">Clock Out</label><input id="es-out" class="input" type="time" value="' + outDT.time + '" required /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="es-wf">Workflow</label><select id="es-wf" class="select">' + wfOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="es-break">Unpaid Break (min)</label><input id="es-break" class="input" type="number" min="0" max="720" value="' + unpaidMins + '" /></div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:12px;">' +
          '<label class="checkbox-pill"><input id="es-billable" type="checkbox"' + (seg0.billable ? ' checked' : '') + ' /><span>Billable Hours</span></label>' +
          '<div class="form-group" style="flex:1;"><input id="es-note" class="input" type="text" placeholder="Edit note..." value="' + String(seg0.note || '').replace(/"/g, '&quot;') + '" /></div>' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="es-cancel">Cancel</button><button type="submit" class="btn btn-primary">Save Timeclock Changes</button></div>' +
      '</form>'
    );

    var wfSel = document.getElementById('es-wf');
    var billChk = document.getElementById('es-billable');
    function syncEditBillable() {
      var isMgmt = Solari.Store.isSolariManagementWorkflow && Solari.Store.isSolariManagementWorkflow(wfSel.value);
      if (isMgmt) {
        billChk.checked = false;
        billChk.disabled = true;
      } else {
        billChk.disabled = false;
      }
    }
    syncEditBillable();
    wfSel.addEventListener('change', syncEditBillable);
    document.getElementById('es-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-edit-shift').addEventListener('submit', function (e) {
      e.preventDefault();
      var dk = document.getElementById('es-date').value;
      var inMs = Solari.Time.zonedDateTimeToMs(dk, document.getElementById('es-in').value, tz);
      var outMs = Solari.Time.zonedDateTimeToMs(dk, document.getElementById('es-out').value, tz);
      if (outMs <= inMs) outMs += 86400000;
      var res = Solari.Store.updateShift(shiftId, {
        clockInMs: inMs,
        clockOutMs: outMs,
        unpaidBreakMinutes: Number(document.getElementById('es-break').value) || 0,
        projectId: wfSel.value,
        billable: billChk.checked,
        note: document.getElementById('es-note').value
      });
      Solari.UI.closeModal();
      Solari.UI.showToast(res.ok ? 'Timeclock updated.' : res.error);
      var liveDdEdit = document.getElementById('drilldown-backdrop');
      if (res && res.ok && liveDdEdit && !liveDdEdit.hidden) {
        var ddEmpEdit = liveDdEdit.getAttribute('data-emp-id');
        if (ddEmpEdit) openScheduleDrillDownPopup(ddEmpEdit, { preserveFilters: true });
      }
    });
  }

  var activeTimecardCtx = null;

  function openTimecardModal(empId, cutoffKey) {
    if (!Solari.Views.Approvals || !Solari.Views.Approvals.buildTimecardModalData) {
      return Solari.UI.showToast('Timecard drilldown helper unavailable.');
    }
    var state = Solari.Store.getState();
    var data = Solari.Views.Approvals.buildTimecardModalData(state, empId, cutoffKey);
    activeTimecardCtx = { empId: empId, cutoffKey: data.cutoffKey || cutoffKey || '' };
    var canApprove = Solari.Store.isSupervisorOrUp() || Solari.Store.hasPermission('approve_timesheets');
    var isManager = Solari.Store.isManagerOrUp();
    var escTc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };

    var rowsHtml = '';
    data.days.forEach(function (d) {
      var schedSummary = d.schedules.length
        ? d.schedules.map(function (sc) {
            var scProj = sc.projectId ? Solari.Store.getProjectById(sc.projectId) : null;
            return '<div><strong>' + escTc(sc.startTime || '') + ' – ' + escTc(sc.endTime || '') + '</strong>' +
              (scProj ? ('<div style="font-size:10.5px; color:var(--text-muted);">' + escTc(scProj.name) + '</div>') : '') +
              '</div>';
          }).join('')
        : '<span style="font-size:11px; color:var(--text-muted);">Unscheduled / Ad-hoc</span>';

      if (!d.shifts.length) {
        rowsHtml += '<tr>' +
          '<td class="tabular"><strong>' + escTc(d.dateKey) + '</strong><div style="font-size:10.5px; color:var(--text-muted);">' + escTc(d.weekday) + '</div></td>' +
          '<td>' + schedSummary + '</td>' +
          '<td colspan="4" style="font-size:12px; color:var(--text-muted);">Scheduled shift — no billable timeclock logged for this date.</td>' +
        '</tr>';
        return;
      }

      d.shifts.forEach(function (item, idx) {
        var sh = item.shift;
        var m = item.metrics;
        var status = item.status;
        var stCls = status === 'Approved' ? 'status-in' : (status === 'Rejected' ? 'status-late' : 'status-break');
        var signOff = item.signOff;
        var excessTag = m.excessBillableMs > 0
          ? ('<div style="font-size:10.5px; margin-top:2px;"><span class="status-pill ' +
              (m.excessApprovalStatus === 'Approved' ? 'status-in' : (m.excessApprovalStatus === 'Rejected' ? 'status-late' : 'status-break')) +
              '" style="padding:1px 6px; font-size:10px;">+' + escTc(Solari.Time.formatDuration(m.excessBillableMs, false)) + ' excess (' + escTc(m.excessApprovalStatus) + ')</span></div>')
          : '';
        var lateInfoTc = Solari.Time.computeShiftLateInfo
          ? Solari.Time.computeShiftLateInfo(sh, data.emp, state.schedules || [], data.tz)
          : null;
        var lateTagTc = (lateInfoTc && lateInfoTc.isLate)
          ? (' <span class="status-pill status-late" style="padding:1px 6px; font-size:10px;" title="Scheduled ' + escTc(lateInfoTc.scheduledStart) + ' (' + escTc(lateInfoTc.tz) + ')">⏰ Late ' + lateInfoTc.lateMinutes + 'm</span>')
          : '';
        rowsHtml += '<tr>' +
          '<td class="tabular">' + (idx === 0 ? ('<strong>' + escTc(d.dateKey) + '</strong><div style="font-size:10.5px; color:var(--text-muted);">' + escTc(d.weekday) + '</div>') : '<span style="color:var(--text-muted);">↳</span>') + '</td>' +
          '<td>' + (idx === 0 ? schedSummary : '<span style="font-size:11px; color:var(--text-muted);">Same day</span>') + '</td>' +
          '<td class="tabular">' +
            '<div>' + escTc(Solari.Time.formatTimeInZone(sh.clockInMs, data.tz, false)) + ' → ' +
              (sh.clockOutMs ? escTc(Solari.Time.formatTimeInZone(sh.clockOutMs, data.tz, false)) : '<span class="status-pill status-in">Active</span>') +
              lateTagTc +
            '</div>' +
            '<div style="font-size:11px; color:var(--text-muted);">' + escTc(item.primaryProj.client + ' · ' + item.primaryProj.name) + '</div>' +
          '</td>' +
          '<td class="tabular"><strong>' + escTc(Solari.Time.formatDuration(m.billableMs, false)) + '</strong>' +
            (isManager ? (' <span style="font-size:11px; color:var(--text-muted);">($' + m.revenue.toFixed(2) + ')</span>') : '') +
            excessTag +
          '</td>' +
          '<td>' +
            '<span class="status-pill ' + stCls + '">' + escTc(status) + '</span>' +
            '<div style="font-size:10.5px; color:var(--text-muted); margin-top:2px;">' +
              (signOff ? ('✓ ' + escTc(signOff.by)) : 'Awaiting Sign-Off') +
            '</div>' +
          '</td>' +
          '<td style="white-space:nowrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="open-shift-details-modal" data-shift-id="' + escTc(sh.id) + '" data-from-timecard="1">Details</button> ' +
            (isManager && m.excessBillableMs > 0 && m.excessApprovalStatus !== 'Approved'
              ? '<button type="button" class="btn btn-primary btn-xs" data-action="ts-approve-excess" data-shift-id="' + escTc(sh.id) + '">Approve &gt;8h</button> '
              : '') +
            (isManager && m.excessBillableMs > 0 && m.excessApprovalStatus !== 'Rejected'
              ? '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ts-decline-excess" data-shift-id="' + escTc(sh.id) + '">Cap 8h</button> '
              : '') +
            (canApprove && status !== 'Approved'
              ? '<button type="button" class="btn btn-secondary btn-xs" data-action="ts-approve" data-shift-id="' + escTc(sh.id) + '">Pre-Approve</button> '
              : '') +
            (canApprove && status !== 'Rejected'
              ? '<button type="button" class="btn-ghost btn-xs danger-text" data-action="ts-reject" data-shift-id="' + escTc(sh.id) + '">Reject</button> '
              : '') +
            (isManager
              ? '<button type="button" class="btn btn-emerald btn-xs" data-action="open-billable-signoff-modal" data-shift-id="' + escTc(sh.id) + '" data-from-timecard="1">' + (signOff ? 'Update Sign-Off' : 'Sign-Off') + '</button>'
              : '') +
          '</td>' +
        '</tr>';
      });
    });

    Solari.UI.openModal(
      'Timecard · ' + escTc(data.emp.name) + ' (' + escTc(data.cutoffLabel) + ')',
      '<div data-timecard-modal="1" data-emp-id="' + escTc(empId) + '" data-cutoff-key="' + escTc(data.cutoffKey) + '" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px;">' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">SCHEDULED DAYS</div><div class="tabular" style="font-size:14px; font-weight:700;">' + data.scheduledDaysCount + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">SHIFTS LOGGED</div><div class="tabular" style="font-size:14px; font-weight:700;">' + data.shiftCount + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">CUT-OFF HOURS</div><div class="tabular" style="font-size:14px; font-weight:700;">' + escTc(Solari.Time.formatDuration(data.totalBillableMs, false)) + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">PENDING APPROVAL</div><div class="tabular" style="font-size:14px; font-weight:700;">' + data.pendingCount + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">SIGNED OFF</div><div class="tabular" style="font-size:14px; font-weight:700;">' + data.signedCount + ' / ' + data.shiftCount + '</div></div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">' +
          '<div style="font-size:12px; color:var(--text-secondary);">Schedule drilldown &amp; daily hours for <strong>' + escTc(data.cutoffLabel) + '</strong> (' + escTc(data.tz) + '). Click <strong>Details</strong> on any day for timeclock logs.</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            (canApprove && data.pendingShiftIds.length > 0 ? '<button type="button" class="btn btn-secondary btn-xs" data-action="tc-approve-all">Approve All Pending (' + data.pendingShiftIds.length + ')</button>' : '') +
            (isManager && data.shiftIds.length > 0 && data.signedCount < data.shiftCount ? '<button type="button" class="btn btn-emerald btn-xs" data-action="tc-signoff-all">Sign Off All (' + (data.shiftCount - data.signedCount) + ')</button>' : '') +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="wfm-sched-drill" data-emp-id="' + escTc(empId) + '">Schedule Grid ↗</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap" style="max-height:400px; overflow-y:auto;">' +
          '<table>' +
            '<thead><tr><th>Date</th><th>Scheduled Shift</th><th>Logged Window / Workflow</th><th>Daily Hours</th><th>Approval / Sign-Off</th><th>Actions</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="6" class="empty-state">No schedule entries or billable shifts found for this cut-off.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-primary btn-xs" id="tc-close-btn">Close</button>' +
        '</div>' +
      '</div>',
      { wide: true }
    );
    document.getElementById('tc-close-btn').addEventListener('click', function () {
      activeTimecardCtx = null;
      Solari.UI.closeModal();
    });
  }

  function openShiftDetailsModal(shiftId, returnToTimecard) {
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var targetSh = (state.shifts || []).find(function (s) { return s && s.id === shiftId; });
    if (!targetSh) return Solari.UI.showToast('Shift not found.');
    var emp = (state.employees || []).find(function (e) { return e && e.id === targetSh.employeeId; }) || { id: targetSh.employeeId, name: targetSh.employeeId };
    var dk = Solari.Time.getDateKeyInZone(targetSh.clockInMs, tz);
    var now = Solari.Time.now();
    var escD = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };

    var dayShifts = (state.shifts || []).filter(function (s) {
      return s && s.employeeId === targetSh.employeeId && Solari.Time.getDateKeyInZone(s.clockInMs, tz) === dk;
    }).slice().sort(function (a, b) { return a.clockInMs - b.clockInMs; });
    var daySummary = Solari.Time.summarizeShifts(dayShifts, now);

    var events = [];
    var seenKeys = {};
    function pushEvt(atMs, badgeCls, eventName, detail, actor) {
      var ts = Number(atMs) || 0;
      if (!ts) return;
      var k = String(Math.floor(ts / 1000)) + '|' + eventName + '|' + detail;
      if (seenKeys[k]) return;
      seenKeys[k] = true;
      events.push({ at: ts, badgeCls: badgeCls || 'status-out', eventName: eventName, detail: detail || '—', actor: actor || emp.name });
    }

    dayShifts.forEach(function (sh, idx) {
      var shTag = dayShifts.length > 1 ? (' [Shift #' + (idx + 1) + ']') : '';
      var hasExplicitEvents = Array.isArray(sh.statusEvents) && sh.statusEvents.length > 0;
      var segs = Array.isArray(sh.segments) ? sh.segments : [];
      var firstProj = segs[0] ? Solari.Store.getProjectById(segs[0].projectId) : null;
      var inDesc = (firstProj ? (firstProj.client + ' · ' + firstProj.name + (segs[0].billable ? ' (Billable)' : ' (Non-Billable)')) : 'Shift Started') +
        (sh.loginStatus ? (' · Mode: ' + sh.loginStatus) : '') + shTag;
      pushEvt(sh.clockInMs, 'status-in', 'Clock In', inDesc, emp.name);

      segs.forEach(function (seg, sIdx) {
        if (!seg || !seg.startMs) return;
        var sProj = Solari.Store.getProjectById(seg.projectId);
        var sEnd = seg.endMs || sh.clockOutMs || now;
        var sDur = Solari.Time.formatDuration(Math.max(0, sEnd - seg.startMs), false);
        var sDesc = (sProj ? (sProj.client + ' · ' + sProj.name) : seg.projectId) +
          ' (' + (seg.billable ? 'Billable' : 'Non-Billable') + ' · ' + sDur + (seg.endMs ? '' : ' ongoing') + ')' +
          (seg.note ? (' — ' + seg.note) : '') + shTag;
        if (sIdx > 0 || Math.abs(seg.startMs - sh.clockInMs) > 2000) {
          pushEvt(seg.startMs, 'status-billable', 'Workflow Switched', sDesc, emp.name);
        }
      });

      (sh.breaks || []).forEach(function (b) {
        if (!b || !b.startMs) return;
        var bEnd = b.endMs || now;
        var bDurStr = Solari.Time.formatDuration(Math.max(0, bEnd - b.startMs), false);
        var bOver = Solari.Time.getBreakOvertimeInfo ? Solari.Time.getBreakOvertimeInfo(b, now) : null;
        var isOver = Boolean(bOver && bOver.isOver);
        pushEvt(
          b.startMs,
          isOver ? 'status-late status-overbreak' : 'status-break',
          isOver ? (bOver.label + ' Started') : 'Break Started',
          (b.name || 'Break') + ' (' + (b.paid ? 'Paid' : 'Unpaid') + ' · ' + bDurStr +
            (isOver ? (' · Exceeded by ' + Solari.Time.formatDuration(bOver.overMs, false)) : '') + ')' + shTag,
          emp.name
        );
        if (b.endMs) {
          pushEvt(
            b.endMs,
            isOver ? 'status-late' : 'status-in',
            isOver ? (bOver.label + ' Ended') : 'Break Ended',
            (b.name || 'Break') + ' completed (' + bDurStr + ')' + shTag,
            emp.name
          );
        }
      });

      if (hasExplicitEvents) {
        sh.statusEvents.forEach(function (se) {
          if (!se || !se.at) return;
          var cls = se.type === 'clock_in' || se.type === 'break_end'
            ? 'status-in'
            : (se.type === 'workflow_switch' ? 'status-billable' : (se.type === 'break_start' ? 'status-break' : (se.type === 'clock_out' ? 'status-out' : 'status-pto')));
          pushEvt(se.at, cls, se.label || 'Status Event', (se.detail || '') + shTag, se.actor || emp.name);
        });
      }

      if (sh.clockOutMs) {
        var mSh = Solari.Time.getShiftMetrics(sh, now);
        pushEvt(sh.clockOutMs, 'status-out', 'Clock Out', 'Shift completed · Net ' + Solari.Time.formatDuration(mSh.netWorkedMs, false) + shTag, emp.name);
      }
    });

    (state.auditTrail || []).forEach(function (a) {
      if (!a || !a.at) return;
      if (a.employeeId !== targetSh.employeeId) return;
      if (Solari.Time.getDateKeyInZone(a.at, tz) !== dk) return;
      var actLow = String(a.action || '').toLowerCase();
      var isFail = actLow.indexOf('fail') !== -1 || actLow.indexOf('sentinel') !== -1;
      var badge = isFail ? 'status-late' : (actLow.indexOf('status') !== -1 || actLow.indexOf('break') !== -1 ? 'status-pto' : 'status-out');
      pushEvt(a.at, badge, a.action || 'Audit Event', a.detail || '', a.actor || 'System');
    });

    events.sort(function (a, b) { return a.at - b.at; });

    var timelineRows = events.map(function (ev) {
      var timeStr = Solari.Time.formatTimeInZone(ev.at, tz, true);
      var isErr = String(ev.badgeCls || '').indexOf('status-late') !== -1;
      return '<tr' + (isErr ? ' class="row-overbreak"' : '') + '>' +
        '<td class="tabular" style="white-space:nowrap; font-weight:600;">' + escD(timeStr) + '</td>' +
        '<td><span class="status-pill ' + escD(ev.badgeCls) + '" style="font-size:10.5px;">' + escD(ev.eventName) + '</span></td>' +
        '<td style="font-size:12px;">' + escD(ev.detail) + '</td>' +
        '<td style="font-size:11.5px; color:var(--text-muted);">' + escD(ev.actor) + '</td>' +
      '</tr>';
    }).join('');

    var firstIn = dayShifts.length ? Math.min.apply(null, dayShifts.map(function (s) { return s.clockInMs; })) : targetSh.clockInMs;
    var anyOpen = dayShifts.some(function (s) { return !s.clockOutMs; });
    var lastOut = (!anyOpen && dayShifts.length) ? Math.max.apply(null, dayShifts.map(function (s) { return s.clockOutMs || 0; })) : 0;

    Solari.UI.openModal(
      'Daily Timeclock Logs · ' + escD(emp.name) + ' (' + escD(dk) + ')',
      '<div data-shift-details-modal="1" data-shift-id="' + escD(targetSh.id) + '" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:8px;">' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">CLOCK IN</div><div class="tabular" style="font-size:14px; font-weight:700;">' + escD(Solari.Time.formatTimeInZone(firstIn, tz, false)) + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">CLOCK OUT</div><div class="tabular" style="font-size:14px; font-weight:700;">' + (anyOpen ? '<span class="status-pill status-in" style="font-size:10.5px;">Active</span>' : escD(Solari.Time.formatTimeInZone(lastOut, tz, false))) + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">UNPAID BREAKS</div><div class="tabular" style="font-size:14px; font-weight:700;">' + escD(Solari.Time.formatDuration(daySummary.unpaidBreakMs, false)) + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">NET WORKED</div><div class="tabular" style="font-size:14px; font-weight:700;">' + escD(Solari.Time.formatDuration(daySummary.netWorkedMs, false)) + '</div></div>' +
          '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:8px; padding:8px 10px;"><div style="font-size:10px; font-weight:700; color:var(--text-muted);">BILLABLE</div><div class="tabular" style="font-size:14px; font-weight:700;">' + escD(Solari.Time.formatDuration(daySummary.billableMs, false)) + '</div></div>' +
        '</div>' +
        '<div style="font-size:12px; color:var(--text-secondary);">Showing all recorded clock punches, breaks, workflow switches, live status updates, and system logs for <strong>' + escD(dk) + '</strong> (' + escD(tz) + ').</div>' +
        '<div class="table-wrap" style="max-height:380px; overflow-y:auto;">' +
          '<table>' +
            '<thead><tr><th>Time (' + escD(tz) + ')</th><th>Event</th><th>Details</th><th>Actor / Source</th></tr></thead>' +
            '<tbody>' + (timelineRows || '<tr><td colspan="4" class="empty-state">No timeline logs recorded for this date.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="modal-actions">' +
          ((returnToTimecard && activeTimecardCtx) ? '<button type="button" class="btn btn-secondary btn-xs" id="sd-back-timecard-btn">← Back to Timecard</button>' : '') +
          '<button type="button" class="btn btn-primary btn-xs" id="sd-close-btn">Close</button>' +
        '</div>' +
      '</div>',
      { wide: true }
    );
    var sdBackBtn = document.getElementById('sd-back-timecard-btn');
    if (sdBackBtn && activeTimecardCtx) {
      sdBackBtn.addEventListener('click', function () {
        openTimecardModal(activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
      });
    }
    document.getElementById('sd-close-btn').addEventListener('click', function () {
      activeTimecardCtx = null;
      Solari.UI.closeModal();
    });
  }

  function openTimeclockModModal(shiftId) {
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone;
    var emp = Solari.Store.getActiveEmployee();
    var empShifts = (state.shifts || []).filter(function (s) {
      return Solari.Store.isManagerOrUp() ? true : s.employeeId === emp.id;
    }).slice().sort(function (a, b) { return b.clockInMs - a.clockInMs; });
    var chosen = (shiftId ? empShifts.find(function (s) { return s.id === shiftId; }) : null) || empShifts[0] || null;
    if (!chosen) {
      return Solari.UI.showToast('No shifts available yet to request a modification for.');
    }
    var inDT = formatMsToDateAndTime(chosen.clockInMs, tz);
    var outDT = chosen.clockOutMs ? formatMsToDateAndTime(chosen.clockOutMs, tz) : formatMsToDateAndTime(Solari.Time.now(), tz);
    var seg0 = (chosen.segments && chosen.segments[0]) || { projectId: 'ipermit-permit-application', billable: false };
    var allWorkflows = Solari.Store.getAllProjects().concat(Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : []);
    var shiftOpts = empShifts.slice(0, 20).map(function (sh) {
      var shEmp = (state.employees || []).find(function (e) { return e.id === sh.employeeId; }) || emp;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      return '<option value="' + sh.id + '"' + (sh.id === chosen.id ? ' selected' : '') + '>' +
        shEmp.name.replace(/</g, '&lt;') + ' · ' + dk + ' (' + Solari.Time.formatTimeInZone(sh.clockInMs, tz, false) + ')' +
      '</option>';
    }).join('');
    var wfOpts = allWorkflows.map(function (p) {
      return '<option value="' + p.id + '"' + (p.id === seg0.projectId ? ' selected' : '') + '>' + p.client.replace(/</g, '&lt;') + ' · ' + p.name.replace(/</g, '&lt;') + '</option>';
    }).join('');

    Solari.UI.openModal(
      'Request Timeclock Modification',
      '<form id="form-tc-mod" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="font-size:12px; color:var(--text-secondary); padding:8px 10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm);">' +
          'Modification requests are routed to <strong>Managers and up</strong> inside <strong>Approval Center → Dispute &amp; Correction</strong>.' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="tm-shift">Shift Record</label><select id="tm-shift" class="select">' + shiftOpts + '</select></div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="tm-date">Date</label><input id="tm-date" class="input" type="date" value="' + inDT.dateKey + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="tm-in">Requested In</label><input id="tm-in" class="input" type="time" value="' + inDT.time + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="tm-out">Requested Out</label><input id="tm-out" class="input" type="time" value="' + outDT.time + '" required /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="tm-wf">Workflow</label><select id="tm-wf" class="select">' + wfOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="tm-break">Unpaid Break (min)</label><input id="tm-break" class="input" type="number" min="0" max="240" value="30" /></div>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="tm-reason">Reason for Correction</label><textarea id="tm-reason" class="textarea" rows="2" required placeholder="e.g., Missed clock-out or wrong workflow selected"></textarea></div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="tm-cancel">Cancel</button><button type="submit" class="btn btn-primary">Send Modification Request</button></div>' +
      '</form>'
    );

    document.getElementById('tm-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-tc-mod').addEventListener('submit', function (e) {
      e.preventDefault();
      var shId = document.getElementById('tm-shift').value;
      var targetSh = (state.shifts || []).find(function (s) { return s.id === shId; }) || chosen;
      var dk = document.getElementById('tm-date').value;
      var inMs = Solari.Time.zonedDateTimeToMs(dk, document.getElementById('tm-in').value, tz);
      var outMs = Solari.Time.zonedDateTimeToMs(dk, document.getElementById('tm-out').value, tz);
      if (outMs <= inMs) outMs += 86400000;
      var wfId = document.getElementById('tm-wf').value;
      var proj = Solari.Store.getProjectById(wfId);
      Solari.Store.requestTimeclockModification({
        shiftId: targetSh.id,
        employeeId: targetSh.employeeId,
        dateKey: dk,
        requestedClockInMs: inMs,
        requestedClockOutMs: outMs,
        requestedUnpaidBreakMinutes: Number(document.getElementById('tm-break').value) || 0,
        requestedProjectId: wfId,
        requestedBillable: proj ? !!proj.defaultBillable : false,
        reason: document.getElementById('tm-reason').value
      });
      Solari.UI.closeModal();
      Solari.UI.showToast('Timeclock modification submitted to Approval Center.');
    });
  }

  function openBillableSignOffModal(shiftId, returnToTimecard) {
    if (!Solari.Store.isManagerOrUp()) {
      return Solari.UI.showToast('Only Managers and up can sign off billable timesheets.');
    }
    var state = Solari.Store.getState();
    var sh = (state.shifts || []).find(function (item) { return item.id === shiftId; });
    if (!sh) return;
    var emp = (state.employees || []).find(function (e) { return e.id === sh.employeeId; }) || { name: sh.employeeId };
    var m = Solari.Time.getShiftMetrics(sh, Solari.Time.now());
    Solari.UI.openModal(
      'Approval Manager Sign-Off',
      '<form id="form-bill-signoff" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:10px 12px; border-radius:var(--radius-sm); background:var(--surface-subtle); border:1px solid var(--border); font-size:12.5px;">' +
          '<strong>' + emp.name.replace(/</g, '&lt;') + '</strong> · Billable: <strong>' + Solari.Time.formatDuration(m.billableMs, false) + '</strong> ($' + m.revenue.toFixed(2) + ')' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="bs-note">Manager Sign-Off Note</label><input id="bs-note" class="input" type="text" value="Verified billable hours &amp; client workflow" /></div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="bs-cancel">Cancel</button><button type="submit" class="btn btn-emerald">Confirm Manager Sign-Off</button></div>' +
      '</form>'
    );
    document.getElementById('bs-cancel').addEventListener('click', function () {
      if (returnToTimecard && activeTimecardCtx) {
        openTimecardModal(activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
      } else {
        Solari.UI.closeModal();
      }
    });
    document.getElementById('form-bill-signoff').addEventListener('submit', function (e) {
      e.preventDefault();
      var res = Solari.Store.signOffBillableShift(shiftId, document.getElementById('bs-note').value);
      Solari.UI.showToast(res.ok ? 'Manager sign-off recorded.' : res.error);
      if (returnToTimecard && activeTimecardCtx) {
        openTimecardModal(activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
      } else {
        Solari.UI.closeModal();
      }
    });
  }

  function openPayrollDisputeModal() {
    var state = Solari.Store.getState();
    var emp = Solari.Store.getActiveEmployee();
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone);
    var cutoff = Solari.Time.getCutoffPeriod(Solari.Time.now(), state.selectedTimezone);
    Solari.UI.openModal(
      'Submit Payroll / Timesheet Dispute',
      '<form id="form-disp-submit" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="pd-cat">Dispute Category</label><select id="pd-cat" class="select"><option>Hours Discrepancy</option><option>Missing Shift / Auto Clock-Out</option><option>Unpaid Break Deduction</option><option>Pay Rate / Allowance</option></select></div>' +
          '<div class="form-group"><label class="form-label" for="pd-date">Affected Date</label><input id="pd-date" class="input" type="date" value="' + todayKey + '" required /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="pd-hrs">Claimed Hours Diff</label><input id="pd-hrs" class="input" type="number" step="0.25" value="1.0" /></div>' +
          '<div class="form-group"><label class="form-label" for="pd-amt">Claimed PHP Amount (₱)</label><input id="pd-amt" class="input" type="number" step="10" value="0" /></div>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="pd-cutoff">Cutoff Period</label><input id="pd-cutoff" class="input" type="text" value="' + cutoff.label.replace(/"/g, '&quot;') + '" /></div>' +
        '<div class="form-group"><label class="form-label" for="pd-reason">Explanation</label><textarea id="pd-reason" class="textarea" rows="2" required placeholder="Describe discrepancy for manager payroll review..."></textarea></div>' +
        '<div class="form-group"><label class="form-label" for="pd-attach">Evidence Attachment (Optional)</label><input id="pd-attach" class="input" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.csv,.txt,image/*" /></div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="pd-cancel">Cancel</button><button type="submit" class="btn btn-primary">Submit Payroll Dispute</button></div>' +
      '</form>'
    );
    document.getElementById('pd-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-disp-submit').addEventListener('submit', function (e) {
      e.preventDefault();
      readOptionalFileMeta(document.getElementById('pd-attach'), function (fm) {
        Solari.Store.submitPayrollDispute({
          employeeId: emp.id,
          category: document.getElementById('pd-cat').value,
          dateKey: document.getElementById('pd-date').value,
          claimedHours: Number(document.getElementById('pd-hrs').value) || 0,
          claimedAmountPhp: Number(document.getElementById('pd-amt').value) || 0,
          cutoffLabel: document.getElementById('pd-cutoff').value,
          reason: document.getElementById('pd-reason').value,
          attachmentName: (fm && fm.name) || '',
          attachmentData: (fm && fm.data) || ''
        });
        Solari.UI.closeModal();
        Solari.UI.showToast('Payroll dispute submitted to Approval Center.');
      });
    });
  }

  function openDisputeReviewModal(disputeId) {
    if (!Solari.Store.isManagerOrUp()) {
      return Solari.UI.showToast('Only Managers and up can review payroll disputes.');
    }
    var state = Solari.Store.getState();
    var d = (state.payrollDisputes || []).find(function (item) { return item.id === disputeId; });
    if (!d) return;
    Solari.UI.openModal(
      'Review Payroll Dispute (' + d.employeeName + ')',
      '<form id="form-disp-review" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:10px 12px; border-radius:var(--radius-sm); background:var(--surface-subtle); border:1px solid var(--border); font-size:12.5px;">' +
          '<strong>' + d.category.replace(/</g, '&lt;') + '</strong> (' + d.cutoffLabel + ') · ' + d.reason.replace(/</g, '&lt;') +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="dr-hrs">Approved Hours</label><input id="dr-hrs" class="input" type="number" step="0.25" value="' + Number(d.claimedHours || 0) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="dr-amt">Approved PHP (₱)</label><input id="dr-amt" class="input" type="number" step="10" value="' + Number(d.claimedAmountPhp || 0) + '" /></div>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="dr-note">Resolution Note</label><textarea id="dr-note" class="textarea" rows="2" placeholder="Payroll adjustment decision note..."></textarea></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="dr-cancel">Cancel</button>' +
          '<button type="button" class="btn btn-danger" id="dr-reject">Reject Dispute</button>' +
          '<button type="submit" class="btn btn-emerald">Approve Adjustment</button>' +
        '</div>' +
      '</form>'
    );
    document.getElementById('dr-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('dr-reject').addEventListener('click', function () {
      var res = Solari.Store.resolvePayrollDispute(disputeId, 'Rejected', {
        approvedHours: 0,
        approvedAmountPhp: 0,
        note: document.getElementById('dr-note').value
      });
      Solari.UI.closeModal();
      Solari.UI.showToast(res.ok ? 'Dispute rejected.' : res.error);
    });
    document.getElementById('form-disp-review').addEventListener('submit', function (e) {
      e.preventDefault();
      var res = Solari.Store.resolvePayrollDispute(disputeId, 'Approved', {
        approvedHours: Number(document.getElementById('dr-hrs').value) || 0,
        approvedAmountPhp: Number(document.getElementById('dr-amt').value) || 0,
        note: document.getElementById('dr-note').value
      });
      Solari.UI.closeModal();
      Solari.UI.showToast(res.ok ? 'Payroll dispute approved for adjustment.' : res.error);
    });
  }

  function openCompModal() {
    var emp = Solari.Store.getActiveEmployee();
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), Solari.Store.getState().selectedTimezone);
    Solari.UI.openModal(
      'Submit Compensation Request',
      '<form id="form-comp" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="comp-rate">Requested Rate ($/hr)</label><input id="comp-rate" class="input" type="number" step="0.5" value="' + (Number(emp.hourlyRate || 95) + 5) + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="comp-date">Effective Date</label><input id="comp-date" class="input" type="date" value="' + Solari.Time.shiftDateKey(todayKey, 14) + '" required /></div>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="comp-reason">Justification</label><textarea id="comp-reason" class="textarea" rows="2" required></textarea></div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="comp-cancel">Cancel</button><button type="submit" class="btn btn-primary">Submit Request</button></div>' +
      '</form>'
    );
    document.getElementById('comp-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-comp').addEventListener('submit', function (e) {
      e.preventDefault();
      Solari.Store.addCompensationRequest({
        employeeId: emp.id,
        currentRate: emp.hourlyRate || 95,
        requestedRate: document.getElementById('comp-rate').value,
        effectiveDate: document.getElementById('comp-date').value,
        reason: document.getElementById('comp-reason').value
      });
      Solari.UI.closeModal();
      Solari.UI.showToast('Compensation request submitted.');
    });
  }

  function readOptionalFileMeta(inputEl, cb) {
    var file = inputEl && inputEl.files && inputEl.files[0];
    if (!file) return cb({ name: '', data: '' });
    if (file.size <= 120000 && typeof FileReader !== 'undefined') {
      var fr = new FileReader();
      fr.onload = function () { cb({ name: file.name, data: String(fr.result || '') }); };
      fr.onerror = function () { cb({ name: file.name, data: '' }); };
      fr.readAsDataURL(file);
    } else {
      cb({ name: file.name, data: '' });
    }
  }

  function buildReqWorkflowOptionsHtml(clientName, selectedWfName) {
    var allProjects = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data.PROJECTS || []);
    var mgmt = Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : [];
    var pool = (clientName === 'Solari Staffing' || clientName === 'Solari Management') ? mgmt : allProjects;
    var matching = pool.filter(function (p) {
      if (clientName === 'Solari Staffing' || clientName === 'Solari Management') return true;
      return !clientName || p.client === clientName;
    });
    if (!matching.length) matching = allProjects;
    var opts = '<option value="">-- Select Assigned Workflow --</option>' + matching.map(function (p) {
      var val = p.name;
      return '<option value="' + val.replace(/"/g, '&quot;') + '"' + (selectedWfName === val ? ' selected' : '') + '>' + p.client.replace(/</g, '&lt;') + ' · ' + val.replace(/</g, '&lt;') + '</option>';
    }).join('');
    if (selectedWfName && !matching.some(function (p) { return p.name === selectedWfName; })) {
      opts += '<option value="' + selectedWfName.replace(/"/g, '&quot;') + '" selected>' + selectedWfName.replace(/</g, '&lt;') + '</option>';
    }
    return opts;
  }

  function openRecruitCasterPreviewModal(annId) {
    var state = Solari.Store.getState();
    var ann = (state.announcements || []).find(function (a) { return a && a.id === annId; });
    if (!ann || !Solari.Views.Home || !Solari.Views.Home.renderFancyJobAnnouncementCard) return;
    var cardHtml = Solari.Views.Home.renderFancyJobAnnouncementCard(ann, state, { hideActions: true });
    Solari.UI.openModal(
      'RecruitCaster · @all Job Opening Published',
      '<div data-rc-preview-modal="1" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:8px 12px; border-radius:8px; background:#eff6ff; border:1px solid #bfdbfe; color:#1e3a8a; font-size:12px;">' +
          '<strong>Automatic @all Announcement Live:</strong> Every active Solari teammate was mentioned and notified on the <strong>RecruitCaster</strong> board.' +
        '</div>' +
        cardHtml +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" data-action="close-modal">Stay in Recruitment Hub</button>' +
          '<button type="button" class="btn btn-primary" data-action="open-recruitcaster-board">View RecruitCaster Board →</button>' +
        '</div>' +
      '</div>',
      { wide: true }
    );
  }

  function openReqModal(existingReq) {
    var r = existingReq || {};
    var isEdit = Boolean(r.id);
    var clients = (Solari.Store.getClients ? Solari.Store.getClients() : (Solari.Data.CLIENTS || []))
      .map(function (c) { return c.name; });
    if (clients.indexOf('Solari Staffing') === -1) clients.push('Solari Staffing');
    var curClient = r.client || clients[0] || 'iPermit';
    if (clients.indexOf(curClient) === -1) clients.push(curClient);
    var clientOptsHtml = clients.map(function (cName) {
      return '<option value="' + cName.replace(/"/g, '&quot;') + '"' + (curClient === cName ? ' selected' : '') + '>' + cName.replace(/</g, '&lt;') + '</option>';
    }).join('');
    var curSkill = ['Non-Voice', 'Voice', 'Hybrid'].indexOf(r.skillset) !== -1 ? r.skillset : 'Non-Voice';
    var rawSt = String(r.status || 'Open');
    var curStatus = rawSt === 'Filled' ? 'Closed' : (['Open', 'On Hold', 'Canceled', 'Closed'].indexOf(rawSt) !== -1 ? rawSt : 'Open');
    var statusOptsHtml = ['Open', 'On Hold', 'Canceled', 'Closed'].map(function (stOpt) {
      return '<option value="' + stOpt + '"' + (curStatus === stOpt ? ' selected' : '') + '>' + stOpt + '</option>';
    }).join('');
    var existingJdName = r.jobDescriptionName || r.resumeAttachmentName || '';

    Solari.UI.openModal(
      isEdit ? ('Edit Requisition · ' + r.title) : 'New Job Requisition',
      '<form id="form-req" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="req-title">Role Title</label><input id="req-title" class="input" type="text" required value="' + (r.title || '').replace(/"/g, '&quot;') + '" placeholder="e.g., iPermit Auditing Specialist" /></div>' +
          '<div class="form-group"><label class="form-label" for="req-status">Requisition Status</label><select id="req-status" class="select">' + statusOptsHtml + '</select></div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="req-client">Client</label><select id="req-client" class="select">' + clientOptsHtml + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="req-loc">Location</label><input id="req-loc" class="input" type="text" value="' + (r.location || 'Iloilo, PH').replace(/"/g, '&quot;') + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="req-open">Openings</label><input id="req-open" class="input" type="number" min="1" value="' + (r.openings || 2) + '" /></div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="req-workflow">Assigned Client Workflow</label><select id="req-workflow" class="select">' + buildReqWorkflowOptionsHtml(curClient, r.assignedWorkflow || '') + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="req-skillset">Skillset (In Assigned Workflow)</label>' +
            '<select id="req-skillset" class="select">' +
              '<option value="Non-Voice"' + (curSkill === 'Non-Voice' ? ' selected' : '') + '>Non-Voice</option>' +
              '<option value="Voice"' + (curSkill === 'Voice' ? ' selected' : '') + '>Voice</option>' +
              '<option value="Hybrid"' + (curSkill === 'Hybrid' ? ' selected' : '') + '>Hybrid</option>' +
            '</select>' +
          '</div>' +
          '<div class="form-group"><label class="form-label" for="req-salary">Salary Offered (₱ PHP / mo)</label><input id="req-salary" class="input tabular" type="number" min="0" step="any" value="' + (r.salaryOffered || 32000) + '" required /></div>' +
        '</div>' +
        '<div class="grid-2" style="align-items:center;">' +
          '<label class="checkbox-pill"><input id="req-stipend-chk" type="checkbox"' + (r.includeInternetStipend ? ' checked' : '') + ' /><span>Include Internet Stipend</span></label>' +
          '<div class="form-group"><label class="form-label" for="req-stipend-amt">Stipend Amount (₱/mo)</label><input id="req-stipend-amt" class="input tabular" type="number" min="0" step="any" value="' + (r.internetStipendAmount || 1500) + '" /></div>' +
        '</div>' +
        '<div class="form-group">' +
          '<label class="form-label" for="req-jd-file">Job Description Attachment (PDF, DOCX, TXT, Image — optional)</label>' +
          '<input id="req-jd-file" class="input" type="file" accept=".pdf,.doc,.docx,.txt,.png,.jpg" />' +
          (existingJdName ? '<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">Current Job Description: <strong>' + existingJdName.replace(/</g, '&lt;') + '</strong></div>' : '') +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="req-jd-summary">Job Description Overview (optional — featured on RecruitCaster)</label><textarea id="req-jd-summary" class="textarea" rows="2" placeholder="Key responsibilities, shift hours, and qualifications...">' + (r.jobDescriptionSummary || '').replace(/</g, '&lt;') + '</textarea></div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="req-cancel">Cancel</button><button type="submit" class="btn btn-primary">' + (isEdit ? 'Save Requisition Changes' : 'Open Requisition &amp; Broadcast @all') + '</button></div>' +
      '</form>'
    );

    var reqClientEl = document.getElementById('req-client');
    var reqWfEl = document.getElementById('req-workflow');
    if (reqClientEl && reqWfEl) {
      reqClientEl.addEventListener('change', function () {
        reqWfEl.innerHTML = buildReqWorkflowOptionsHtml(reqClientEl.value, '');
      });
    }

    document.getElementById('req-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-req').addEventListener('submit', function (e) {
      e.preventDefault();
      readOptionalFileMeta(document.getElementById('req-jd-file'), function (fileMeta) {
        var payload = {
          title: document.getElementById('req-title').value,
          status: document.getElementById('req-status').value,
          client: document.getElementById('req-client').value,
          assignedWorkflow: document.getElementById('req-workflow').value,
          location: document.getElementById('req-loc').value,
          openings: document.getElementById('req-open').value,
          skillset: document.getElementById('req-skillset').value,
          salaryOffered: document.getElementById('req-salary').value,
          includeInternetStipend: document.getElementById('req-stipend-chk').checked,
          internetStipendAmount: document.getElementById('req-stipend-amt').value,
          jobDescriptionName: fileMeta.name || r.jobDescriptionName || r.resumeAttachmentName || '',
          jobDescriptionData: fileMeta.data || r.jobDescriptionData || r.resumeAttachmentData || '',
          jobDescriptionSummary: document.getElementById('req-jd-summary').value
        };
        if (isEdit) {
          Solari.Store.updateRequisition(r.id, payload);
          Solari.UI.closeModal();
          Solari.UI.showToast('Requisition updated.');
          refreshOpenReqDetailsModal(r.id);
        } else {
          var createdReq = Solari.Store.addRequisition(payload);
          Solari.UI.closeModal();
          if (createdReq && createdReq.announcementId) {
            maybeShowBrowserNotification('Solari RecruitCaster (@all): ' + createdReq.title, 'New opening for ' + createdReq.client + (createdReq.assignedWorkflow ? (' · ' + createdReq.assignedWorkflow) : ''));
            Solari.UI.showToast('Requisition opened & @all RecruitCaster announcement posted!');
            openRecruitCasterPreviewModal(createdReq.announcementId);
          } else {
            Solari.UI.showToast('Requisition created (' + ((createdReq && createdReq.status) || payload.status) + ').');
          }
        }
      });
    });
  }

  function openCandModal() {
    var reqs = Solari.Store.getState().requisitions || [];
    var reqOpts = '<option value="">General Talent Pool</option>' + reqs.map(function (r) {
      return '<option value="' + r.id + '">' + (r.title + ' (' + r.client + (r.assignedWorkflow ? ' · ' + r.assignedWorkflow : '') + ')').replace(/</g, '&lt;') + '</option>';
    }).join('');
    Solari.UI.openModal(
      'Add Candidate to ATS',
      '<form id="form-cand" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="cand-name">Full Name</label><input id="cand-name" class="input" type="text" required /></div>' +
          '<div class="form-group"><label class="form-label" for="cand-email">Email</label><input id="cand-email" class="input" type="email" /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="cand-req">Requisition</label><select id="cand-req" class="select">' + reqOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="cand-workflow">Client Workflow (from Requisition)</label><input id="cand-workflow" class="input" type="text" placeholder="Auto-aligned to selected requisition" /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="cand-training-date">Training Start Date (optional — auto-archives Hired)</label><input id="cand-training-date" class="input" type="date" /></div>' +
          '<div class="form-group"><label class="form-label" for="cand-resume-file">Candidate Resume (optional)</label><input id="cand-resume-file" class="input" type="file" accept=".pdf,.doc,.docx,.txt,.png,.jpg" /></div>' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="cand-cancel">Cancel</button><button type="submit" class="btn btn-primary">Add Candidate</button></div>' +
      '</form>'
    );
    var candReqEl = document.getElementById('cand-req');
    var candWfEl = document.getElementById('cand-workflow');
    if (candReqEl && candWfEl) {
      candReqEl.addEventListener('change', function () {
        var matched = (Solari.Store.getState().requisitions || []).find(function (rq) { return rq.id === candReqEl.value; });
        if (matched && matched.assignedWorkflow) {
          candWfEl.value = matched.assignedWorkflow;
          candWfEl.readOnly = true;
          candWfEl.style.background = 'var(--bg-subtle)';
        } else {
          candWfEl.readOnly = false;
          candWfEl.style.background = '';
        }
      });
    }
    document.getElementById('cand-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-cand').addEventListener('submit', function (e) {
      e.preventDefault();
      readOptionalFileMeta(document.getElementById('cand-resume-file'), function (fileMeta) {
        Solari.Store.addCandidate({
          name: document.getElementById('cand-name').value,
          email: document.getElementById('cand-email').value,
          reqId: document.getElementById('cand-req').value,
          workflow: document.getElementById('cand-workflow').value,
          trainingStartDate: (document.getElementById('cand-training-date') || {}).value || '',
          resumeName: fileMeta.name,
          resumeData: fileMeta.data
        });
        Solari.UI.closeModal();
        Solari.UI.showToast('Candidate added to ATS.');
      });
    });
  }

  function openClientToolModal(toolId) {
    if (!Solari.Views.ClientTools || !Solari.Views.ClientTools.renderToolModalHtml) return;
    var state = Solari.Store.getState();
    var html = Solari.Views.ClientTools.renderToolModalHtml(toolId, state);
    Solari.UI.openModal(toolId ? 'Edit Client Tool Link' : 'Add Client Tool Link', html);
  }

  function bindCandidateDetailsModalEvents() {
    var form = document.getElementById('form-cand-details-align');
    if (!form || form.dataset.bound === '1') return;
    form.dataset.bound = '1';
    var candId = form.getAttribute('data-cand-id');
    var reqSel = document.getElementById('cand-detail-req');
    var clientInp = document.getElementById('cand-detail-client');
    var wfInp = document.getElementById('cand-detail-workflow');
    if (reqSel && clientInp && wfInp) {
      reqSel.addEventListener('change', function () {
        var reqs = (Solari.Store.getState().requisitions || []);
        var matched = reqSel.value ? reqs.find(function (rq) { return rq && rq.id === reqSel.value; }) : null;
        if (matched) {
          clientInp.value = matched.client || 'iPermit';
          clientInp.readOnly = true;
          clientInp.style.background = 'var(--bg-subtle)';
          if (matched.assignedWorkflow) {
            wfInp.value = matched.assignedWorkflow;
            wfInp.readOnly = true;
            wfInp.style.background = 'var(--bg-subtle)';
          } else {
            wfInp.readOnly = false;
            wfInp.style.background = '';
          }
        } else {
          clientInp.value = 'General Pool';
          clientInp.readOnly = false;
          clientInp.style.background = '';
          wfInp.readOnly = false;
          wfInp.style.background = '';
        }
      });
    }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var reqVal = reqSel ? reqSel.value : '';
      var clientVal = clientInp ? clientInp.value : '';
      var wfVal = wfInp ? wfInp.value : '';
      var trainEl = document.getElementById('cand-detail-training-date');
      var trainVal = trainEl ? trainEl.value : '';
      if (Solari.Store.updateCandidateDetails) {
        Solari.Store.updateCandidateDetails(candId, {
          reqId: reqVal,
          client: clientVal,
          workflow: wfVal,
          trainingStartDate: trainVal
        });
        Solari.UI.showToast('Applicant alignment & training date updated.');
        refreshOpenCandidateDetailsModal(candId);
      }
    });
  }

  function openCandidateDetailsModal(candId) {
    var state = Solari.Store.getState();
    var cand = (state.candidates || []).find(function (c) { return c && c.id === candId; });
    if (!cand || !Solari.Views.Employees || !Solari.Views.Employees.renderCandidateDetailsModalHtml) return;
    var html = Solari.Views.Employees.renderCandidateDetailsModalHtml(candId, state);
    Solari.UI.openModal('Applicant Details · ' + cand.name, html, { wide: true });
    bindCandidateDetailsModalEvents();
  }

  function refreshOpenCandidateDetailsModal(candId) {
    var backdrop = document.getElementById('modal-backdrop');
    if (!backdrop || backdrop.hidden) return;
    var container = backdrop.querySelector('[data-ats-detail-modal-cand-id]');
    if (!container) return;
    var activeId = container.getAttribute('data-ats-detail-modal-cand-id');
    if (candId && activeId !== candId) return;
    var state = Solari.Store.getState();
    var cand = (state.candidates || []).find(function (c) { return c && c.id === activeId; });
    if (!cand || !Solari.Views.Employees || !Solari.Views.Employees.renderCandidateDetailsModalHtml) {
      Solari.UI.closeModal();
      return;
    }
    Solari.UI.openModal(
      'Applicant Details · ' + cand.name,
      Solari.Views.Employees.renderCandidateDetailsModalHtml(cand.id, state),
      { wide: true }
    );
    bindCandidateDetailsModalEvents();
  }

  function openInterviewStageAiPromptModal(candId, opts) {
    var esc = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var options = opts || {};
    var state = Solari.Store.getState();
    var cand = (state.candidates || []).find(function (c) { return c && c.id === candId; });
    if (!cand) return;
    var req = (state.requisitions || []).find(function (r) { return r && r.id === cand.reqId; }) || null;
    var ai = cand.aiInterview || null;
    var defaultLvl = (ai && ai.level) ? ai.level : (Solari.Store.inferAiInterviewLevel ? Solari.Store.inferAiInterviewLevel(cand, req) : 'agent');
    var expMs = ai ? (ai.expiresAt ? Date.parse(ai.expiresAt) : ((Date.parse(ai.invitedAt || '') || 0) + 24 * 60 * 60 * 1000)) : 0;
    var isExpired = Boolean(ai && (ai.status === 'expired' || ((ai.status === 'invited' || ai.status === 'in_progress') && expMs && Date.now() > expMs)));
    var hasFreshLink = Boolean(ai && ai.inviteUrl && !isExpired);
    var lvlOpts = [
      ['agent', 'Agent (7 Qs · ~10–11m)'],
      ['supervisor', 'Supervisor / TL (7 Qs · ~12–13m)'],
      ['manager', 'Manager / Ops Mgr (7 Qs · ~13–14m)']
    ].map(function (pair) {
      return '<option value="' + pair[0] + '"' + (defaultLvl === pair[0] ? ' selected' : '') + '>' + esc(pair[1]) + '</option>';
    }).join('');
    var expLabel = expMs ? new Date(expMs).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

    var body = '' +
      '<div style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:11px 13px; border-radius:9px; background:#fffbeb; border:1px solid #fde68a; border-left:4px solid #d97706; font-size:12.5px; color:#78350f; line-height:1.5;">' +
          '<strong>🔔 Recruiter Notification:</strong> ' +
          (options.triggeredByMove
            ? ('<strong>' + esc(cand.name) + '</strong> was just moved to the <strong>Interview</strong> stage. Send their AI Interview link now so they can complete their initial screening.')
            : ('<strong>' + esc(cand.name) + '</strong> is in the <strong>Interview</strong> stage' + (isExpired ? ' and their previous AI Interview link has expired.' : ' and needs an AI Interview link.'))) +
        '</div>' +

        '<div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; padding:10px 12px; border-radius:8px; background:var(--surface-subtle, #f8fafc); border:1px solid var(--border); font-size:12px;">' +
          '<div><span class="muted">Applicant:</span> <strong>' + esc(cand.name) + '</strong></div>' +
          '<div><span class="muted">Role:</span> <strong>' + esc((req && req.title) || cand.roleApplied || 'General Pool') + '</strong></div>' +
          '<div><span class="muted">Email:</span> <strong>' + esc(cand.email || 'No email on file') + '</strong></div>' +
          '<div><span class="muted">Client:</span> <strong>' + esc((req && req.client) || cand.client || 'Solari Staffing') + '</strong></div>' +
        '</div>' +

        '<div style="padding:9px 12px; border-radius:8px; background:#fef2f2; border:1px solid #fecaca; font-size:12px; color:#991b1b; line-height:1.5;">' +
          '<strong>Interview Link Policy:</strong> Interviewee gets <strong>1 attempt only</strong> and must complete it within <strong>24 hours</strong>. After 24 hours (or once an attempt is used), the link expires and prompts them to contact <strong>jp@solaristaffing.com</strong> for consideration.' +
        '</div>' +

        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="prompt-ai-level">Interview Track / Level</label>' +
          '<select id="prompt-ai-level" class="select">' + lvlOpts + '</select>' +
        '</div>' +

        (hasFreshLink
          ? '<div style="padding:10px 12px; border-radius:8px; background:#ecfdf5; border:1px solid #a7f3d0; display:flex; flex-direction:column; gap:7px;">' +
              '<div style="font-size:12.5px; font-weight:700; color:#065f46;">' +
                (options.justSent || ai.emailSent ? '✅ AI Interview Link Generated &amp; Emailed!' : '✅ AI Interview Link Ready (Expires ' + esc(expLabel || 'in 24 hours') + ')') +
              '</div>' +
              '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
                '<input type="text" class="input tabular" id="cand-ai-invite-url" readonly value="' + esc(ai.inviteUrl) + '" style="flex:1 1 260px; font-size:11.5px; padding:5px 8px; background:#fff;" />' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="cand-copy-ai-interview-link" data-cand-id="' + esc(cand.id) + '">📋 Copy Link</button>' +
                (cand.email && !ai.emailSent
                  ? '<button type="button" class="btn btn-emerald btn-xs" data-action="cand-email-ai-interview-invite" data-cand-id="' + esc(cand.id) + '">✉️ Email Now</button>'
                  : '') +
              '</div>' +
              '<div style="font-size:11px; color:#047857;">Valid for <strong>1 attempt only</strong> · Expires: <strong>' + esc(expLabel || '24 hours from creation') + '</strong></div>' +
            '</div>'
          : '') +

        '<div class="modal-actions" style="justify-content:space-between; flex-wrap:wrap; gap:8px; margin-top:4px;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">' + (hasFreshLink ? 'Done' : 'Remind Me Later') + '</button>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="prompt-send-ai-interview" data-send-mode="generate_only" data-cand-id="' + esc(cand.id) + '">' + (hasFreshLink ? '↻ Regenerate Link' : '🔗 Generate Link Only') + '</button>' +
            (cand.email
              ? '<button type="button" class="btn btn-primary btn-sm" data-action="prompt-send-ai-interview" data-send-mode="generate_and_email" data-cand-id="' + esc(cand.id) + '">' + (hasFreshLink ? '✉️ Regenerate &amp; Email Link' : '🎥 Generate &amp; Email AI Link') + '</button>'
              : '<span style="font-size:11.5px; color:var(--text-muted); align-self:center;">Add applicant email to auto-send</span>') +
          '</div>' +
        '</div>' +
      '</div>';

    Solari.UI.openModal('🔔 Send AI Interview Link · ' + cand.name, body);
  }

  function openReqDetailsModal(reqId) {
    var state = Solari.Store.getState();
    var req = (state.requisitions || []).find(function (r) { return r && r.id === reqId; });
    if (!req || !Solari.Views.Employees || !Solari.Views.Employees.renderRequisitionDetailsModalHtml) return;
    var html = Solari.Views.Employees.renderRequisitionDetailsModalHtml(reqId, state);
    Solari.UI.openModal('Requisition Details · ' + req.title, html, { wide: true });
  }

  function refreshOpenReqDetailsModal(reqId) {
    var backdrop = document.getElementById('modal-backdrop');
    if (!backdrop || backdrop.hidden) return;
    var container = backdrop.querySelector('[data-ats-req-detail-modal-id]');
    if (!container) return;
    var activeId = container.getAttribute('data-ats-req-detail-modal-id');
    if (reqId && activeId !== reqId) return;
    var state = Solari.Store.getState();
    var req = (state.requisitions || []).find(function (r) { return r && r.id === activeId; });
    if (!req || !Solari.Views.Employees || !Solari.Views.Employees.renderRequisitionDetailsModalHtml) {
      Solari.UI.closeModal();
      return;
    }
    Solari.UI.openModal(
      'Requisition Details · ' + req.title,
      Solari.Views.Employees.renderRequisitionDetailsModalHtml(req.id, state),
      { wide: true }
    );
  }

  function openExamModal(candId) {
    var state = Solari.Store.getState();
    var cand = (state.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand) return;
    var canReview = Solari.Store.isManagerOrUp() || Solari.Store.hasPermission('manage_recruitment');
    Solari.UI.openModal(
      'Interview Assessment Exam · ' + cand.name,
      '<form id="form-cand-exam" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:10px 12px; border-radius:var(--radius-sm); background:var(--surface-subtle); border:1px solid var(--border); font-size:12.5px;">' +
          'Exam Status: <strong>' + (cand.examApprovalStatus || 'Pending Exam') + '</strong>' +
          (cand.examAttachmentName ? (' · File: <strong>' + cand.examAttachmentName.replace(/</g, '&lt;') + '</strong>') : ' · No exam file uploaded yet.') +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="ex-file">Attach Exam (PDF, Photos, Docs)</label><input id="ex-file" class="input" type="file" accept=".pdf,.doc,.docx,image/*" /></div>' +
          '<div class="form-group"><label class="form-label" for="ex-score">Assessment Score</label><input id="ex-score" class="input" type="text" value="' + (cand.examScore || cand.score || '').replace(/"/g, '&quot;') + '" placeholder="e.g., 94% / Passed" /></div>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="ex-note">Reviewer Note</label><textarea id="ex-note" class="textarea" rows="2" placeholder="Interviewer / QA evaluation notes...">' + (cand.examReviewNote || '').replace(/</g, '&lt;') + '</textarea></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="ex-cancel">Close</button>' +
          (canReview ? '<button type="button" class="btn btn-danger" id="ex-reject">Reject Exam</button>' : '') +
          '<button type="submit" class="btn btn-primary">' + (canReview ? 'Attach &amp; Approve Exam' : 'Upload Exam for Approval') + '</button>' +
        '</div>' +
      '</form>'
    );
    document.getElementById('ex-cancel').addEventListener('click', Solari.UI.closeModal);
    var rejBtn = document.getElementById('ex-reject');
    if (rejBtn) {
      rejBtn.addEventListener('click', function () {
        readOptionalFileMeta(document.getElementById('ex-file'), function (fm) {
          if (fm && fm.name) Solari.Store.attachCandidateExam(cand.id, { name: fm.name, data: fm.data, score: document.getElementById('ex-score').value });
          Solari.Store.reviewCandidateExam(cand.id, 'Rejected', document.getElementById('ex-score').value, document.getElementById('ex-note').value);
          Solari.UI.closeModal();
          Solari.UI.showToast('Candidate exam marked Rejected.');
        });
      });
    }
    document.getElementById('form-cand-exam').addEventListener('submit', function (e) {
      e.preventDefault();
      readOptionalFileMeta(document.getElementById('ex-file'), function (fm) {
        var fName = (fm && fm.name) || cand.examAttachmentName;
        if (fName) {
          Solari.Store.attachCandidateExam(cand.id, {
            name: fName,
            data: (fm && fm.data) || cand.examAttachmentData || '',
            score: document.getElementById('ex-score').value
          });
        }
        if (canReview) {
          if (!fName) {
            return Solari.UI.showToast('Please attach an exam file before approving.');
          }
          Solari.Store.reviewCandidateExam(cand.id, 'Approved', document.getElementById('ex-score').value, document.getElementById('ex-note').value);
          Solari.UI.showToast('Interview exam attached & approved.');
        } else {
          Solari.UI.showToast('Interview exam uploaded for approval.');
        }
        Solari.UI.closeModal();
      });
    });
  }

  function handleAutoOnboardHiredCandidate(candId, preCreatedEmp) {
    var st = Solari.Store.getState();
    var cand = (st.candidates || []).find(function (c) { return c && c.id === candId; });
    if (cand && cand.linkedEmployeeId) {
      Solari.UI.showToast('🎉 Candidate already linked to active ERP user profile.');
      Solari.UI.renderAll();
      return true;
    }
    Solari.UI.showToast('🎉 Marked Hired! Click "Start Onboarding →" to launch their 4-step AI Onboarding (ERP user is created automatically upon completion).');
    Solari.UI.renderAll();
    return true;
  }

  function linkAndRedirectHiredCandidate(candId) {
    var draft = Solari.Store.getHiredCandidateOnboardDraft ? Solari.Store.getHiredCandidateOnboardDraft(candId) : null;
    if (!draft) return false;
    if (Solari.Views.Employees && typeof Solari.Views.Employees.setOnboardDraft === 'function') {
      Solari.Views.Employees.setOnboardDraft(draft);
    }
    Solari.UI.setView('emp-add');
    Solari.UI.showToast('Hired candidate pre-filled into Add Employee / User (' + draft.firstName + ' ' + draft.lastName + ').');
    return true;
  }

  function getDefaultScopeForWorkflow(workflowName, skillset, clientName) {
    var key = String(workflowName || '').toLowerCase();
    var acct = clientName || 'iPermit';
    if (key.indexOf('final inspection') !== -1) {
      return 'Contractor (' + skillset + ', ' + acct + ') shall coordinate and schedule municipal/AHJ final building & solar inspections, perform permit package pre-verification against approved engineering sets, log inspection outcomes and deficiency corrective actions in iPermit/CRM, communicate real-time field updates, and support final close-out (Certificate of Completion / Occupancy) processing.';
    }
    if (key.indexOf('permit') !== -1) {
      return 'Contractor (' + skillset + ', ' + acct + ') shall prepare, validate, and submit municipal permit intake packets, verify contractor license/COI/engineered stamp completeness across AHJ portals, track municipal plan-check comments through issuance, and maintain >= 98% first-pass submission accuracy.';
    }
    if (key.indexOf('audit') !== -1) {
      return 'Contractor (' + skillset + ', ' + acct + ') shall audit closed permit files, parcel records, inspection photos, and billing line-items against municipal compliance checklists, flag missing stamps or exception holds, and log final Audit Pass / Exception dispositions.';
    }
    if (key.indexOf('invoice') !== -1) {
      return 'Contractor (' + skillset + ', ' + acct + ') shall reconcile municipal permit & review fee schedules, validate PO / work order references, prepare client billing packets and monthly reconciliations, and maintain remittance tracking status.';
    }
    if (key.indexOf('mail') !== -1) {
      return 'Contractor (' + skillset + ', ' + acct + ') shall verify municipality physical/PO Box dispatch addresses, prepare certified mail / courier manifests and enclosed check requisitions, attach carrier tracking numbers, and confirm delivery timestamps.';
    }
    return 'Contractor (' + skillset + ', ' + acct + ') shall perform dedicated ' + (workflowName || 'operations') + ' deliverables in accordance with Solari Staffing quality standards, SLA turnaround targets, and client operational procedures.';
  }

  function openFormalContractDocument(ctr) {
    if (!ctr) return;
    var esc = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var baseOrigin = (global.location && global.location.origin && global.location.origin.indexOf('http') === 0)
      ? (global.location.origin + '/assets/solari-logo.png')
      : 'assets/solari-logo.png';
    var salFmt = Number(ctr.salaryOffered || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var stipFmt = Number(ctr.internetStipendAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var scopeParagraphs = String(ctr.engagementScope || getDefaultScopeForWorkflow(ctr.workflowName || ctr.roleTitle, ctr.skillset, ctr.client))
      .split(/\n+/)
      .filter(Boolean)
      .map(function (p) { return '<p style="margin:0 0 6px;">' + esc(p) + '</p>'; })
      .join('');

    var docHtml = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<title>Independent Contractor Agreement — ' + esc(ctr.candidateName) + '</title>' +
      '<style>' +
        '@page { size: letter; margin: 0.65in 0.72in; }' +
        'body { font-family: Georgia, "Times New Roman", serif; color: #111827; font-size: 11pt; line-height: 1.5; margin: 0; padding: 28px 38px; background: #fff; }' +
        '.toolbar { font-family: system-ui, sans-serif; display:flex; justify-content:space-between; align-items:center; background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:10px 14px; margin-bottom:20px; }' +
        '.btn { padding:7px 14px; border-radius:6px; border:1px solid #cbd5e1; background:#fff; cursor:pointer; font-weight:600; font-size:12.5px; }' +
        '.btn-primary { background:#991b1b; color:#fff; border-color:#991b1b; }' +
        '.doc-header { display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #991b1b; padding-bottom:12px; margin-bottom:18px; }' +
        '.doc-header img { height:58px; width:auto; object-fit:contain; }' +
        '.doc-meta { text-align:right; font-family:system-ui,sans-serif; font-size:9.5pt; color:#4b5563; }' +
        'h1 { text-align:center; font-size:15.5pt; letter-spacing:0.06em; margin:0 0 14px; text-transform:uppercase; color:#111827; }' +
        'h2 { font-family:system-ui,sans-serif; font-size:10.5pt; font-weight:700; text-transform:uppercase; letter-spacing:0.03em; color:#991b1b; margin:14px 0 5px; border-bottom:1px solid #e5e7eb; padding-bottom:2px; }' +
        'p { margin:0 0 8px; text-align:justify; }' +
        'table.comp-table { width:100%; border-collapse:collapse; margin:8px 0 12px; font-family:system-ui,sans-serif; font-size:9.8pt; }' +
        'table.comp-table th, table.comp-table td { border:1px solid #cbd5e1; padding:7px 10px; text-align:left; }' +
        'table.comp-table th { background:#f8fafc; font-weight:700; width:36%; color:#334155; }' +
        '.sig-grid { display:grid; grid-template-columns:1fr 1fr; gap:28px; margin-top:26px; page-break-inside:avoid; }' +
        '.sig-box { border:1px solid #cbd5e1; border-radius:6px; padding:14px; background:#fafafa; }' +
        '.sig-line { border-bottom:1px solid #334155; min-height:30px; margin:16px 0 6px; font-style:italic; font-size:12pt; color:#0f172a; }' +
        '@media print { body { padding:0; } .toolbar { display:none !important; } }' +
      '</style></head><body>' +
      '<div class="toolbar">' +
        '<div><strong>SOLARI STAFFING ERP · Formal Contractor Agreement</strong> — Use Print / Save as PDF</div>' +
        '<div style="display:flex;gap:8px;"><button class="btn btn-primary" onclick="window.print()">Print / Save as PDF</button><button class="btn" onclick="window.close()">Close</button></div>' +
      '</div>' +
      '<div class="doc-header">' +
        '<img src="' + esc(baseOrigin) + '" alt="Solari Staffing" />' +
        '<div class="doc-meta"><strong>SOLARI STAFFING PH</strong><br/>DTI Registration #8533608<br/>Effective Date: ' + esc(ctr.startDate) + '<br/>Status: ' + esc(ctr.status || 'Draft') + '</div>' +
      '</div>' +
      '<h1>Independent Contractor Agreement</h1>' +
      '<p>This Independent Contractor Agreement (the &ldquo;Agreement&rdquo;) is entered into and made effective as of <strong>' + esc(ctr.startDate) + '</strong> (the &ldquo;Effective Date&rdquo;), by and between:</p>' +
      '<table class="comp-table">' +
        '<tr><th>Company</th><td><strong>Solari Staffing</strong>, operating in the Philippines under DTI Registration <strong>#8533608</strong></td></tr>' +
        '<tr><th>Independent Contractor</th><td><strong>' + esc(ctr.candidateName) + '</strong> (' + esc(ctr.candidateEmail || 'On file') + ')</td></tr>' +
        '<tr><th>Contractor Address</th><td>' + esc(ctr.contractorAddress || 'The Philippines') + '</td></tr>' +
        '<tr><th>Assigned Client / Workflow</th><td>' + esc(ctr.client || 'Solari Staffing') + ' &mdash; <strong>' + esc(ctr.workflowName || ctr.roleTitle) + '</strong> (' + esc(ctr.skillset || 'Non-Voice') + ')</td></tr>' +
      '</table>' +
      '<h2>1. Engagement &amp; Scope of Services &mdash; ' + esc(ctr.roleTitle) + '</h2>' +
      scopeParagraphs +
      '<h2>2. Work Hours, Workspace Requirements &amp; Availability</h2>' +
      '<p>Anticipated engagement volume is approximately <strong>40 hours per week</strong> in alignment with assigned client hours. Contractor shall maintain a quiet, distraction-free professional workspace equipped with dual monitors, a high-performance computer, reliable high-speed broadband internet, noise-canceling headset, and an operational webcam kept active during operational check-ins and conferences. Unexcused tardiness, No-Call / No-Show, or three (3) consecutive business days of unexcused absence constitutes job abandonment subject to immediate termination under Section 8.</p>' +
      '<h2>3. Compensation &amp; Fee Schedule</h2>' +
      '<table class="comp-table">' +
        '<tr><th>Monthly Contractor Retainer</th><td><strong>Php ' + salFmt + ' / Month</strong> (pro-rated under No Work, No Pay; est. 40 hrs/week)</td></tr>' +
        '<tr><th>Monthly Internet Stipend</th><td><strong>Php ' + stipFmt + ' / Month</strong>' + (ctr.includeInternetStipend === false ? ' (Not Included)' : ' (Included)') + '</td></tr>' +
        '<tr><th>Payment Schedule &amp; Tax Responsibility</th><td>Processed bi-weekly on the 5th and 20th via Wise or authorized remittance channels. Contractor is solely responsible for applicable local and self-employment taxes.</td></tr>' +
      '</table>' +
      '<h2>4. Contractual Paid Time Off (PTO) &amp; Sick Leave Credits</h2>' +
      '<p>&bull; <strong>Paid Time Off (PTO):</strong> Accrues at <strong>3.0 hours per completed billing cycle</strong> up to an annual maximum of <strong>7 days (56 hours)</strong> per calendar year (requested at least 2 weeks in advance).<br/>' +
      '&bull; <strong>Sick Leave (SL):</strong> Accrues at <strong>1.5 hours per completed billing cycle</strong> up to an annual maximum of <strong>5 days (40 hours)</strong> per calendar year.<br/>' +
      '&bull; <strong>Non-Carryover &amp; Non-Cashable:</strong> Accrued hours do not carry over across calendar years and carry zero cash surrender value upon separation unless mandated by law.</p>' +
      '<h2>5. Code of Conduct &amp; Professional Expectations</h2>' +
      '<p>&bull; <strong>Professional Integrity:</strong> Perform all services ethically, honestly, and in compliance with all applicable laws.<br/>' +
      '&bull; <strong>Confidentiality &amp; Data Protection:</strong> Safeguard all proprietary, trade secret, and sensitive information belonging to the Company or its clients.<br/>' +
      '&bull; <strong>Respectful Communication:</strong> Maintain professional, non-discriminatory, and courteous communication in all interactions.<br/>' +
      '&bull; <strong>Conflict of Interest:</strong> Promptly disclose any potential or existing conflict of interest that might interfere with Contractor&rsquo;s performance or objectivity.</p>' +
      '<h2>6. Independent Contractor Status</h2>' +
      '<p>It is expressly understood and agreed that Contractor is an independent contractor and not an employee, agent, partner, or joint venturer of Company. Contractor shall not be entitled to traditional employee benefits except as explicitly structured as contract credits under Section 4.</p>' +
      '<h2>7. Intellectual Property Rights</h2>' +
      '<p>Contractor agrees that all work product, inventions, designs, code, materials, and documentation created or developed by Contractor specifically for the Company under this Agreement (&ldquo;Work Product&rdquo;) shall belong exclusively to the Company upon payment in full.</p>' +
      '<h2>8. Term &amp; Termination</h2>' +
      '<p>&bull; <strong>Termination for Convenience:</strong> Either party may terminate this Agreement at any time by providing written notice at least 30 days in advance.<br/>' +
      '&bull; <strong>Termination for Cause:</strong> Either party may terminate immediately upon material breach, gross misconduct under Section 5, or violation of the Contractor Code of Conduct and Quality Matrix.<br/>' +
      '&bull; <strong>Data Protection:</strong> Contractor must immediately surrender, return, or securely destroy all Company and Client data upon termination.</p>' +
      '<h2>9. Governing Law &amp; Dispute Resolution</h2>' +
      '<p>This Agreement shall be construed and governed in accordance with the laws of the <strong>Republic of the Philippines</strong>. Any disputes arising hereunder shall be resolved through good-faith negotiation, followed by binding arbitration if necessary.</p>' +
      '<h2>10. Non-Solicitation, Confidentiality &amp; Data Privacy Act of 2012 (RA 10173)</h2>' +
      '<p>&bull; <strong>Non-Solicitation (12 Months):</strong> During engagement and for twelve (12) months thereafter, Contractor shall not directly or indirectly solicit, recruit, or entice any Company personnel, sub-contractor, or active client.<br/>' +
      '&bull; <strong>Obligations of Confidentiality:</strong> Contractor shall hold all trade secrets, workflows, client records, pricing, and technical data in strict confidence indefinitely.<br/>' +
      '&bull; <strong>Compliance with RA 10173:</strong> Contractor agrees to strictly comply with Republic Act No. 10173 (Data Privacy Act of 2012) and maintain physical, organizational, and technical safeguards.<br/>' +
      '&bull; <strong>Entire Agreement:</strong> This Agreement constitutes the entire agreement between the parties regarding its subject matter and supersedes all prior understandings.</p>' +
      '<div class="sig-grid">' +
        '<div class="sig-box">' +
          '<div style="font-family:system-ui,sans-serif;font-size:9.5pt;font-weight:700;color:#475569;">FOR SOLARI STAFFING (COMPANY &mdash; CEO)</div>' +
          (ctr.ceoSignatureData
            ? '<div style="margin:8px 0 4px;"><img src="' + esc(ctr.ceoSignatureData) + '" alt="CEO E-Signature" style="max-height:46px; max-width:220px; display:block;" /></div>'
            : '<div class="sig-line">' + esc(ctr.ceoSignedBy || (ctr.requireCeoSignature !== false ? '__________________________' : (ctr.companyRep || ''))) + '</div>') +
          '<div><strong>' + esc(ctr.ceoSignedBy || (ctr.companyRep && ctr.companyRep !== 'JP Zapanta' ? ctr.companyRep : 'Daryl Llorca')) + '</strong></div>' +
          '<div style="font-size:9.5pt;color:#475569;">' +
            (ctr.ceoSignedBy
              ? ('Electronically Counter-Signed: ' + esc(ctr.ceoSignedBy) + ' (' + esc(ctr.ceoTitle && ctr.ceoTitle !== 'CEO' && ctr.ceoTitle !== 'CEO / Founder' ? ctr.ceoTitle : 'Chief Executive Officer') + ')')
              : (ctr.requireCeoSignature !== false
                  ? 'Pending CEO Counter-Signature (Daryl Llorca · Chief Executive Officer)'
                  : esc(ctr.companyRepTitle && ctr.companyRepTitle !== 'CEO' ? ctr.companyRepTitle : 'Chief Executive Officer'))) +
          '</div>' +
        '</div>' +
        '<div class="sig-box">' +
          '<div style="font-family:system-ui,sans-serif;font-size:9.5pt;font-weight:700;color:#475569;">INDEPENDENT CONTRACTOR</div>' +
          (ctr.signedSignatureData
            ? '<div style="margin:8px 0 4px;"><img src="' + esc(ctr.signedSignatureData) + '" alt="Contractor E-Signature" style="max-height:46px; max-width:220px; display:block;" /></div>'
            : '<div class="sig-line">' + esc(ctr.signedByCandidate || '__________________________') + '</div>') +
          '<div><strong>' + esc(ctr.candidateName || '') + '</strong></div>' +
          '<div style="font-size:9.5pt;color:#475569;">' + (ctr.signedByCandidate ? ('Electronically Signed: ' + esc(ctr.signedByCandidate)) : 'Pending Contractor Signature') + '</div>' +
        '</div>' +
      '</div>' +
      '</body></html>';

    var win = null;
    try {
      win = global.open('', 'SolariContractPdf_' + (ctr.candidateId || 'doc'), 'width=940,height=860,resizable=yes,scrollbars=yes');
    } catch (err) {
      win = null;
    }
    if (win && !win.closed && win.document) {
      win.document.open();
      win.document.write(docHtml);
      win.document.close();
      if (win.focus) win.focus();
      return;
    }
    global.print();
  }

  function openGoogleContractBridgeModal(cand, ctr, dispatchRes) {
    var s = Solari.Store.getState();
    var savedHook = (s.integrations && s.integrations.googleContractWebhookUrl) || '';
    var savedSender = (s.integrations && s.integrations.googleContractSenderEmail) || 'jp@solaristaffing.com';
    var esc = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var hasSent = dispatchRes && dispatchRes.ok && (dispatchRes.emailSent || dispatchRes.googleDocUrl);
    var mailtoSubject = ctr ? ('Solari Staffing — Independent Contractor Agreement (' + (ctr.workflowName || ctr.roleTitle) + ')') : 'Independent Contractor Agreement';
    var mailtoBody = ctr
      ? ('Hi ' + ctr.candidateName + ',\n\nYour Independent Contractor Agreement (' + (ctr.workflowName || ctr.roleTitle) + ' · ' + (ctr.skillset || 'Non-Voice') + ') is ready.' +
         (ctr.googleDocUrl ? ('\n\nGoogle Doc Link: ' + ctr.googleDocUrl) : '') +
         '\nMonthly Retainer: Php ' + Number(ctr.salaryOffered || 0).toLocaleString('en-US') +
         '\nEffective Date: ' + (ctr.startDate || '') +
         '\n\nPlease review and complete signature.')
      : '';
    var mailtoHref = (cand && (ctr && ctr.candidateEmail || cand.email))
      ? ('mailto:' + encodeURIComponent((ctr && ctr.candidateEmail) || cand.email) + '?subject=' + encodeURIComponent(mailtoSubject) + '&body=' + encodeURIComponent(mailtoBody))
      : '';

    var gsSnippet = '// Auto-creates "Solari Contractor Agreements" folder in Drive — no restricted folder ID needed!\n' +
      '// Open https://erp.solaristaffing.net/scripts/google-workspace-contract-bridge.gs or copy below\n' +
      '// Deploy in script.google.com -> New deployment -> Web app (Who has access: Anyone)';

    Solari.UI.openModal(
      'Google Docs eSignature & Automated Email (Option A)',
      '<div style="display:flex; flex-direction:column; gap:12px;">' +
        (hasSent
          ? '<div style="padding:10px 12px; border-radius:var(--radius-sm); background:var(--emerald-soft); border:1px solid var(--emerald-border); color:#065f46; font-size:12.5px;">' +
              '<strong>Dispatched!</strong> Automated email sent via <strong>' + esc(dispatchRes.provider || 'Google Workspace') + '</strong>' +
              (dispatchRes.googleDocUrl
                ? (' · <a href="' + esc(dispatchRes.googleDocUrl) + '" target="_blank" rel="noopener noreferrer" style="font-weight:700; text-decoration:underline;">Open Google Doc → Tools → eSignature ↗</a>')
                : '') +
            '</div>'
          : '<div style="padding:10px 12px; border-radius:var(--radius-sm); background:var(--amber-soft); border:1px solid var(--amber-border); color:#92400e; font-size:12.5px;">' +
              (cand ? ('<strong>Contract saved for ' + esc(cand.name) + '.</strong> ') : '') +
              'Paste your deployed <strong>Google Apps Script Web App URL</strong> below (auto-creates an open <code>Solari Contractor Agreements</code> folder in Drive + sends Gmail).' +
              (dispatchRes && dispatchRes.error ? ('<div style="margin-top:4px;"><strong>Detail:</strong> ' + esc(dispatchRes.error) + '</div>') : '') +
            '</div>') +
        '<form id="form-google-bridge-cfg" style="display:flex; flex-direction:column; gap:10px;">' +
          '<div class="grid-2">' +
            '<div class="form-group">' +
              '<label class="form-label" for="gb-sender-email">Contract Sender Email</label>' +
              '<input id="gb-sender-email" class="input" type="email" value="' + esc(savedSender) + '" placeholder="jp@solaristaffing.com" required />' +
            '</div>' +
            '<div class="form-group">' +
              '<label class="form-label" for="gb-webhook-url">Google Apps Script Web App URL (Contract Bridge Only)</label>' +
              '<input id="gb-webhook-url" class="input" type="url" placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(savedHook) + '" />' +
            '</div>' +
          '</div>' +
          '<div style="font-size:12px; color:var(--text-secondary); line-height:1.5;">' +
            '<strong>3-Step Setup under <code>jp@solaristaffing.com</code> (separate project from Reporting EOD Mailer):</strong><br/>' +
            '1. Sign into <strong>jp@solaristaffing.com</strong> (or configure <em>Send mail as jp@solaristaffing.com</em> alias in Gmail), click <strong>Copy Apps Script (.gs)</strong> below, and paste it in <a href="https://script.google.com/" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:600; text-decoration:underline;">script.google.com</a>.<br/>' +
            '2. Click <strong>Deploy → New deployment → Web app</strong> (Execute as: <em>Me</em>, Who has access: <em>Anyone</em>).<br/>' +
            '3. Paste the <code>/exec</code> URL above and click <strong>Save URL' + (cand ? ' &amp; Dispatch Now' : '') + '</strong>. Docs are saved into <strong>Solari Contractor Agreements</strong>.' +
          '</div>' +
          '<pre style="margin:0; padding:8px 10px; border-radius:6px; background:var(--surface-subtle); border:1px solid var(--border); font-size:11px; overflow:auto;">' + esc(gsSnippet) + '</pre>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-secondary" id="gb-copy-gs">Copy Apps Script (.gs)</button>' +
            (mailtoHref ? '<a href="' + mailtoHref + '" class="btn btn-secondary">Open Gmail Draft</a>' : '') +
            (ctr && ctr.googleDocUrl ? '<a href="' + esc(ctr.googleDocUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">Open Google Doc ↗</a>' : '') +
            '<button type="button" class="btn btn-secondary" id="gb-close">Close</button>' +
            '<button type="submit" class="btn btn-primary">' + (cand ? 'Save URL &amp; Send Now' : 'Save Bridge URL') + '</button>' +
          '</div>' +
        '</form>' +
      '</div>'
    );

    var copyGsBtn = document.getElementById('gb-copy-gs');
    if (copyGsBtn) {
      copyGsBtn.addEventListener('click', function () {
        fetch('scripts/google-workspace-contract-bridge.gs')
          .then(function (r) { return r.text(); })
          .then(function (txt) {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              return navigator.clipboard.writeText(txt).then(function () {
                Solari.UI.showToast('Copied full Google Apps Script (.gs) to clipboard!');
              });
            }
            global.open('scripts/google-workspace-contract-bridge.gs', '_blank');
          })
          .catch(function () {
            global.open('scripts/google-workspace-contract-bridge.gs', '_blank');
          });
      });
    }

    document.getElementById('gb-close').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-google-bridge-cfg').addEventListener('submit', function (e) {
      e.preventDefault();
      var urlVal = document.getElementById('gb-webhook-url').value.trim();
      var senderVal = (document.getElementById('gb-sender-email') && document.getElementById('gb-sender-email').value.trim()) || 'jp@solaristaffing.com';
      var st = Solari.Store.getState();
      var eodHook = String((st.integrations && st.integrations.eodReportConfig && st.integrations.eodReportConfig.eodEmailWebhookUrl) || '').trim();
      if (eodHook && urlVal && urlVal === eodHook) {
        Solari.UI.showToast('Blocked: Recruitment Contract Bridge must be a separate project from the Reporting EOD Mailer URL.');
        return;
      }
      if (Solari.Store.setIntegrationConfig) {
        Solari.Store.setIntegrationConfig('googleContractSenderEmail', senderVal);
        var hookRes = Solari.Store.setIntegrationConfig('googleContractWebhookUrl', urlVal);
        if (hookRes && hookRes.rejectedEodMailerUrl) {
          Solari.UI.showToast('Blocked: Recruitment Contract Bridge URL cannot reuse the Reporting EOD Mailer URL.');
          return;
        }
      }
      if (!cand || !urlVal) {
        Solari.UI.closeModal();
        Solari.UI.showToast(urlVal ? ('Recruitment Contract Bridge saved (' + senderVal + ').') : 'Bridge URL cleared.');
        return;
      }
      Solari.UI.showToast('Dispatching Google Doc + Email...');
      Solari.Store.sendCandidateContractWorkspaceEmail(cand.id, ctr).then(function (res2) {
        Solari.UI.closeModal();
        if (res2 && res2.ok && (res2.emailSent || res2.googleDocUrl)) {
          Solari.UI.showToast('Google Doc created & email sent to ' + ((ctr && ctr.candidateEmail) || cand.email || 'candidate') + '!');
        } else {
          openGoogleContractBridgeModal(cand, ctr, res2);
        }
      });
    });
  }

  function openContractModal(candId, opts) {
    var options = opts || {};
    var state = Solari.Store.getState();
    var cand = (state.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand) return;
    var req = (state.requisitions || []).find(function (r) { return r.id === cand.reqId; }) || {};
    var existing = cand.contract || {};
    var salaryPhp = Number(existing.salaryOffered || req.salaryOffered || 32000);
    var skillset = existing.skillset || req.skillset || 'Non-Voice';
    var stipendIncluded = existing.includeInternetStipend !== undefined ? existing.includeInternetStipend : (req.includeInternetStipend !== undefined ? !!req.includeInternetStipend : true);
    var stipendAmt = stipendIncluded ? Number(existing.internetStipendAmount || req.internetStipendAmount || 2000) : 0;
    var startDate = existing.startDate || Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone);
    var roleTitle = existing.roleTitle || req.title || 'Final Inspections Scheduler';
    var clientName = existing.client || req.client || 'iPermit';
    var workflowName = existing.workflowName || req.assignedWorkflow || roleTitle;
    var scopeText = existing.engagementScope || getDefaultScopeForWorkflow(workflowName, skillset, clientName);
    var candAddress = existing.contractorAddress || cand.address || 'The Philippines';
    var candEmail = existing.candidateEmail || cand.email || '';
    var ceoEmp = (Solari.Store.getCeoEmployee && Solari.Store.getCeoEmployee()) || { name: 'Daryl Llorca' };
    var repName = (existing.companyRep && existing.companyRep !== 'JP Zapanta') ? existing.companyRep : (ceoEmp.name || 'Daryl Llorca');
    var repTitle = (existing.companyRepTitle && existing.companyRepTitle !== 'CEO' && existing.companyRepTitle !== 'CEO / Authorized Signatory')
      ? existing.companyRepTitle
      : 'Chief Executive Officer';

    var allWfs = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : (Solari.Data.PROJECTS || []);
    var wfPresetOpts = '<option value="Custom"' + (!allWfs.some(function (w) { return w.name === workflowName; }) ? ' selected' : '') + '>Custom / General Workflow</option>' +
      allWfs.map(function (w) {
        return '<option value="' + w.name.replace(/"/g, '&quot;') + '"' + (workflowName === w.name ? ' selected' : '') + '>' + w.client.replace(/</g, '&lt;') + ' · ' + w.name.replace(/</g, '&lt;') + '</option>';
      }).join('');

    Solari.UI.openModal(
      'Independent Contractor Agreement · ' + cand.name,
      '<form id="form-contract" style="display:flex; flex-direction:column; gap:12px;">' +
        (options.targetStage === 'Offer'
          ? '<div style="padding:8px 10px; border-radius:var(--radius-sm); background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); color:#92400e; font-size:12px;"><strong>Required for Offer Stage:</strong> Complete and save this Contractor Agreement template to move <strong>' + cand.name.replace(/</g, '&lt;') + '</strong> to Offer.</div>'
          : '') +
        (existing.googleDocUrl
          ? '<div style="padding:8px 10px; border-radius:var(--radius-sm); background:var(--emerald-soft); border:1px solid var(--emerald-border); font-size:12px; color:#065f46;"><strong>Google Doc Ready:</strong> <a href="' + existing.googleDocUrl.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener noreferrer" style="font-weight:700; text-decoration:underline;">Open in Google Docs (Tools → eSignature) ↗</a>' + (existing.emailStatus ? (' · Email: ' + existing.emailStatus.replace(/</g, '&lt;')) : '') + '</div>'
          : '<div style="border:1px solid var(--border); border-radius:8px; padding:10px 14px; background:var(--surface-subtle); font-size:12px; line-height:1.5;">' +
              '<strong>Contract Summary:</strong> DTI #8533608 · Effective <strong id="ctr-view-start">' + startDate + '</strong> · Account: <strong>' + clientName.replace(/</g, '&lt;') + '</strong> · Skill: <strong>' + skillset.replace(/</g, '&lt;') + '</strong>' +
            '</div>') +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="ctr-role">Contractor Role Title</label><input id="ctr-role" class="input" type="text" value="' + roleTitle.replace(/"/g, '&quot;') + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="ctr-workflow">Workflow Preset</label><select id="ctr-workflow" class="select">' + wfPresetOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="ctr-email">Candidate Email (For Automated Email)</label><input id="ctr-email" class="input" type="email" value="' + candEmail.replace(/"/g, '&quot;') + '" placeholder="candidate@email.com" /></div>' +
        '</div>' +
        '<div class="form-group">' +
          '<label class="form-label" for="ctr-scope">1. Engagement &amp; Scope of Services (Editable per Workflow)</label>' +
          '<textarea id="ctr-scope" class="input" rows="4" required style="resize:vertical;">' + scopeText.replace(/</g, '&lt;') + '</textarea>' +
        '</div>' +
        '<div class="grid-4">' +
          '<div class="form-group"><label class="form-label" for="ctr-start">Effective Date</label><input id="ctr-start" class="input" type="date" value="' + startDate + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="ctr-salary">Monthly Fee (Php)</label><input id="ctr-salary" class="input tabular" type="number" step="500" value="' + salaryPhp + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="ctr-stipend">Internet Stipend (Php)</label><input id="ctr-stipend" class="input tabular" type="number" step="100" value="' + stipendAmt + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="ctr-rep">Company Signatory</label><input id="ctr-rep" class="input" type="text" value="' + repName.replace(/"/g, '&quot;') + '" required /></div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="ctr-addr">Contractor Address</label><input id="ctr-addr" class="input" type="text" value="' + candAddress.replace(/"/g, '&quot;') + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="ctr-sign">Contractor E-Signature</label><input id="ctr-sign" class="input" type="text" value="' + (existing.signedByCandidate || '').replace(/"/g, '&quot;') + '" placeholder="Type Full Name to Sign" /></div>' +
          '<div class="form-group"><label class="form-label" for="ctr-attach">Attach Signed Copy (PDF/Doc)</label><input id="ctr-attach" class="input" type="file" accept=".pdf,.doc,.docx,image/*" /></div>' +
        '</div>' +
        (existing.signingUrl
          ? '<div style="padding:8px 10px; border-radius:var(--radius-sm); background:var(--surface-subtle); border:1px solid var(--border); font-size:12px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<span><strong>Contractor E-Sign:</strong> <a href="' + existing.signingUrl.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener noreferrer" style="color:#991b1b; font-weight:700; text-decoration:underline;">Open Portal ↗</a> (' + (existing.signedByCandidate ? ('Signed by ' + existing.signedByCandidate.replace(/</g, '&lt;')) : 'Pending') + ')</span>' +
              '<button type="button" class="btn btn-secondary btn-xs" id="ctr-copy-sign-link">Copy Contractor Link</button>' +
            '</div>'
          : '') +
        (existing.requireCeoSignature !== false && Solari.Store.isAdminOrCeo()
          ? '<div style="padding:8px 10px; border-radius:var(--radius-sm); background:#eff6ff; border:1px solid #bfdbfe; font-size:12px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<span><strong>CEO Counter-Signature:</strong> ' +
                (existing.ceoSignedBy
                  ? ('<span style="color:#047857;font-weight:700;">✓ Signed by ' + existing.ceoSignedBy.replace(/</g, '&lt;') + '</span>')
                  : '<span style="color:#b45309;font-weight:700;">Pending CEO Signature</span>') +
                (existing.ceoSigningUrl
                  ? (' · <a href="' + existing.ceoSigningUrl.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener noreferrer" style="color:#1e40af; font-weight:700; text-decoration:underline;">CEO Portal ↗</a>')
                  : '') +
              '</span>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
                (existing.ceoSigningUrl ? '<button type="button" class="btn btn-secondary btn-xs" id="ctr-copy-ceo-link">Copy CEO Link</button>' : '') +
                (!existing.ceoSignedBy ? '<button type="button" class="btn btn-primary btn-xs" id="ctr-ceo-sign-now">✍️ Counter-Sign as CEO</button>' : '') +
              '</div>' +
            '</div>'
          : '') +
        '<label class="checkbox-pill" style="align-self:flex-start;">' +
          '<input id="ctr-req-ceo" type="checkbox"' + (existing.requireCeoSignature === false ? '' : ' checked') + ' />' +
          '<span>Require CEO Counter-Signature (Contract &amp; Hired status wait until both Contractor &amp; CEO sign · CC: daryl@solaristaffing.com, jp@solaristaffing.com)</span>' +
        '</label>' +
        '<label class="checkbox-pill" style="align-self:flex-start;">' +
          '<input id="ctr-auto-dispatch" type="checkbox" checked />' +
          '<span>Auto-create Google Doc (Drive) &amp; send E-Sign Email (CC: daryl@solaristaffing.com, jp@solaristaffing.com) upon saving</span>' +
        '</label>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="ctr-print">Generate Formal PDF</button>' +
          '<button type="button" class="btn btn-secondary" id="ctr-cancel">Close</button>' +
          '<button type="submit" class="btn btn-primary">' + (options.targetStage === 'Offer' ? 'Save Contract &amp; Move to Offer' : 'Save &amp; Record Contract') + '</button>' +
        '</div>' +
      '</form>'
    );

    var wfSelect = document.getElementById('ctr-workflow');
    if (wfSelect) {
      wfSelect.addEventListener('change', function () {
        var chosenWf = wfSelect.value === 'Custom' ? document.getElementById('ctr-role').value : wfSelect.value;
        document.getElementById('ctr-scope').value = getDefaultScopeForWorkflow(chosenWf, skillset, clientName);
      });
    }

    document.getElementById('ctr-print').addEventListener('click', function () {
      openFormalContractDocument({
        candidateId: cand.id,
        candidateName: cand.name,
        candidateEmail: document.getElementById('ctr-email').value,
        contractorAddress: document.getElementById('ctr-addr').value,
        roleTitle: document.getElementById('ctr-role').value,
        workflowName: wfSelect && wfSelect.value !== 'Custom' ? wfSelect.value : document.getElementById('ctr-role').value,
        engagementScope: document.getElementById('ctr-scope').value,
        client: clientName,
        skillset: skillset,
        salaryOffered: Number(document.getElementById('ctr-salary').value || 0),
        includeInternetStipend: Number(document.getElementById('ctr-stipend').value || 0) > 0,
        internetStipendAmount: Number(document.getElementById('ctr-stipend').value || 0),
        startDate: document.getElementById('ctr-start').value,
        companyRep: document.getElementById('ctr-rep').value,
        companyRepTitle: repTitle,
        signedByCandidate: document.getElementById('ctr-sign').value,
        signedSignatureData: existing.signedSignatureData || '',
        ceoSignedBy: existing.ceoSignedBy || '',
        ceoSignatureData: existing.ceoSignatureData || '',
        ceoTitle: existing.ceoTitle || '',
        requireCeoSignature: Boolean((document.getElementById('ctr-req-ceo') || {}).checked),
        status: existing.status || (document.getElementById('ctr-sign').value.trim() ? 'Pending CEO Signature' : 'Pending Signature')
      });
    });

    var copySignBtn = document.getElementById('ctr-copy-sign-link');
    if (copySignBtn && existing.signingUrl) {
      copySignBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(existing.signingUrl);
          Solari.UI.showToast('Copied E-Sign link to clipboard.');
        }
      });
    }
    var copyCeoBtn = document.getElementById('ctr-copy-ceo-link');
    if (copyCeoBtn && existing.ceoSigningUrl) {
      copyCeoBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(existing.ceoSigningUrl);
          Solari.UI.showToast('Copied CEO Counter-Sign link to clipboard.');
        }
      });
    }
    var ceoSignNowBtn = document.getElementById('ctr-ceo-sign-now');
    if (ceoSignNowBtn) {
      ceoSignNowBtn.addEventListener('click', function () {
        openCeoSignModal(cand.id);
      });
    }

    document.getElementById('ctr-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-contract').addEventListener('submit', function (e) {
      e.preventDefault();
      var autoDispatch = Boolean((document.getElementById('ctr-auto-dispatch') || {}).checked);
      var reqCeo = Boolean((document.getElementById('ctr-req-ceo') || {}).checked);
      readOptionalFileMeta(document.getElementById('ctr-attach'), function (fm) {
        var ctr = Solari.Store.saveCandidateContract(cand.id, {
          candidateEmail: document.getElementById('ctr-email').value.trim(),
          roleTitle: document.getElementById('ctr-role').value,
          workflowName: wfSelect && wfSelect.value !== 'Custom' ? wfSelect.value : document.getElementById('ctr-role').value,
          engagementScope: document.getElementById('ctr-scope').value,
          client: clientName,
          skillset: skillset,
          contractorAddress: document.getElementById('ctr-addr').value,
          salaryOffered: document.getElementById('ctr-salary').value,
          includeInternetStipend: Number(document.getElementById('ctr-stipend').value || 0) > 0,
          internetStipendAmount: Number(document.getElementById('ctr-stipend').value || 0),
          startDate: document.getElementById('ctr-start').value,
          companyRep: document.getElementById('ctr-rep').value,
          companyRepTitle: repTitle,
          signedByCandidate: document.getElementById('ctr-sign').value,
          requireCeoSignature: reqCeo,
          contractAttachmentName: (fm && fm.name) || existing.contractAttachmentName || '',
          contractAttachmentData: (fm && fm.data) || existing.contractAttachmentData || '',
          targetStage: options.targetStage || ''
        });
        Solari.UI.closeModal();
        var updatedCand = (Solari.Store.getState().candidates || []).find(function (c) { return c.id === cand.id; });
        if (updatedCand && updatedCand.stage === 'Hired') {
          handleAutoOnboardHiredCandidate(cand.id);
        } else {
          Solari.UI.showToast('Contract saved (' + (ctr ? ctr.status : 'Recorded') + ').');
        }
        if (autoDispatch && ctr && Solari.Store.sendCandidateContractWorkspaceEmail) {
          Solari.Store.sendCandidateContractWorkspaceEmail(cand.id, ctr).then(function (dRes) {
            if (dRes && dRes.ok && (dRes.emailSent || dRes.googleDocUrl)) {
              Solari.UI.showToast('Google Doc created & automated contract email sent!');
            } else {
              openGoogleContractBridgeModal(updatedCand || cand, ctr, dRes);
            }
          });
        }
      });
    });
  }

  function attachSignatureCanvas(canvasId, clearBtnId) {
    var canvas = document.getElementById(canvasId);
    var state = { hasDrawn: false, toDataUrl: function () { return (state.hasDrawn && canvas) ? canvas.toDataURL('image/png') : ''; } };
    if (!canvas || !canvas.getContext) return state;
    var ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    var drawing = false;
    var getPt = function (ev) {
      var r = canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - r.left) / (r.width || 1)) * canvas.width,
        y: ((ev.clientY - r.top) / (r.height || 1)) * canvas.height
      };
    };
    canvas.addEventListener('pointerdown', function (ev) {
      drawing = true;
      state.hasDrawn = true;
      var p = getPt(ev);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    });
    canvas.addEventListener('pointermove', function (ev) {
      if (!drawing) return;
      var p = getPt(ev);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });
    global.addEventListener('pointerup', function () { drawing = false; });
    var clrBtn = document.getElementById(clearBtnId);
    if (clrBtn) {
      clrBtn.addEventListener('click', function () {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        state.hasDrawn = false;
      });
    }
    return state;
  }

  function openCeoSignModal(candId) {
    if (!Solari.Store.isAdminOrCeo()) {
      return Solari.UI.showToast('Only Admin or CEO can counter-sign contracts.');
    }
    var state = Solari.Store.getState();
    var cand = (state.candidates || []).find(function (c) { return c.id === candId; });
    if (!cand || !cand.contract) return Solari.UI.showToast('Save the contract before CEO counter-signing.');
    var ctr = cand.contract;
    var ceoEmpSign = (Solari.Store.getCeoEmployee && Solari.Store.getCeoEmployee()) || { name: 'Daryl Llorca' };
    var defaultCeoName = (ctr.ceoSignedBy && ctr.ceoSignedBy !== 'JP Zapanta') ? ctr.ceoSignedBy : (ceoEmpSign.name || 'Daryl Llorca');
    var defaultCeoTitle = (ctr.ceoTitle && ctr.ceoTitle !== 'CEO' && ctr.ceoTitle !== 'CEO / Founder') ? ctr.ceoTitle : 'Chief Executive Officer';
    var escHtml = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };

    Solari.UI.openModal(
      'CEO Counter-Signature · ' + cand.name,
      '<form id="form-ceo-sign" style="display:flex;flex-direction:column;gap:12px;">' +
        '<div style="padding:10px 12px;border-radius:var(--radius-sm);background:var(--surface-subtle);border:1px solid var(--border);font-size:12.5px;line-height:1.5;">' +
          '<strong>Agreement:</strong> ' + escHtml(ctr.roleTitle || '') + ' (' + escHtml(ctr.client || '') + ') · Php ' + Number(ctr.salaryOffered || 0).toLocaleString('en-US') + '/mo<br/>' +
          '<strong>Contractor Signature:</strong> ' +
            (ctr.signedByCandidate
              ? ('<span style="color:#047857;font-weight:700;">✓ Signed by ' + escHtml(ctr.signedByCandidate) + '</span>')
              : '<span style="color:#b45309;font-weight:700;">Pending Contractor Signature (CEO can pre-sign now)</span>') +
        '</div>' +
        '<div>' +
          '<label class="form-label" for="ceo-sig-canvas">Draw CEO Signature</label>' +
          '<canvas id="ceo-sig-canvas" width="420" height="120" style="width:100%;height:120px;background:#fff;border:1px dashed #94a3b8;border-radius:8px;touch-action:none;cursor:crosshair;"></canvas>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="ceo-sig-clear" style="margin-top:6px;">Clear Signature Pad</button>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="ceo-sign-name">CEO Full Legal Name</label><input id="ceo-sign-name" class="input" type="text" required value="' + escHtml(defaultCeoName) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="ceo-sign-title">Official Title</label><input id="ceo-sign-title" class="input" type="text" required value="' + escHtml(defaultCeoTitle) + '" /></div>' +
        '</div>' +
        '<div style="font-size:12px;color:var(--text-muted);">Executing notifies &amp; copies <code>daryl@solaristaffing.com</code> and <code>jp@solaristaffing.com</code> once fully signed.</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="ceo-sign-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">✍️ Execute CEO Counter-Signature</button>' +
        '</div>' +
      '</form>'
    );

    var pad = attachSignatureCanvas('ceo-sig-canvas', 'ceo-sig-clear');
    document.getElementById('ceo-sign-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-ceo-sign').addEventListener('submit', function (e) {
      e.preventDefault();
      var ceoName = document.getElementById('ceo-sign-name').value.trim();
      var ceoTitle = document.getElementById('ceo-sign-title').value.trim();
      if (!ceoName) return;
      var res = Solari.Store.signContractByCeo(cand.id, {
        ceoSignedBy: ceoName,
        ceoTitle: ceoTitle,
        ceoSignatureData: pad.toDataUrl()
      });
      if (!res || !res.ok) {
        return Solari.UI.showToast((res && res.error) || 'Could not execute CEO counter-signature.');
      }
      Solari.UI.closeModal();
      var updated = (Solari.Store.getState().candidates || []).find(function (c) { return c.id === cand.id; });
      if (updated && updated.stage === 'Hired') {
        handleAutoOnboardHiredCandidate(cand.id);
      } else {
        Solari.UI.showToast('CEO signature recorded (' + res.contract.status + ').');
      }
      if (res.contract && res.contract.status === 'Signed' && Solari.Store.sendCandidateContractWorkspaceEmail) {
        Solari.Store.sendCandidateContractWorkspaceEmail(cand.id, Object.assign({}, res.contract, { actionMode: 'fully_executed' }));
      }
    });
  }

  function openApplyOtModal(shiftId, opts) {
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var now = Solari.Time.now();
    var sh = (state.shifts || []).find(function (s) { return s && s.id === shiftId; });
    if (!sh) return Solari.UI.showToast('Shift not found.');
    var emp = (state.employees || []).find(function (e) { return e && e.id === sh.employeeId; }) || { id: sh.employeeId, name: sh.employeeId };
    var otMap = Solari.Time.computeShiftOvertimeMap
      ? Solari.Time.computeShiftOvertimeMap(state.shifts || [], state.employees || [], tz, now)
      : {};
    var otInfo = otMap[shiftId] || null;
    var eligibleMs = otInfo ? (otInfo.eligibleOtMs || 0) : (Solari.Time.getShiftMetrics(sh, now).excessBillableMs || 0);
    if (eligibleMs <= 0) {
      return Solari.UI.showToast('No eligible overtime (>8h/day or >40h/week) recorded on this shift.');
    }
    var eligibleHours = Math.round((eligibleMs / 3600000) * 100) / 100;
    var dailyOtHrs = otInfo ? ((otInfo.dailyOtMs || 0) / 3600000).toFixed(2) : '0.00';
    var weeklyOtHrs = otInfo ? ((otInfo.weeklyOtMs || 0) / 3600000).toFixed(2) : '0.00';
    var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
    var existingReason = (sh.otRequest && sh.otRequest.reason) ? sh.otRequest.reason : '';
    var escOt = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };

    Solari.UI.openModal(
      'Apply Overtime (OT) · ' + escOt(emp.name),
      '<form id="form-apply-ot" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:12.5px;">' +
          '<div><strong>Employee:</strong> ' + escOt(emp.name) + ' · <strong>Date:</strong> <span class="tabular">' + escOt(dk) + '</span></div>' +
          '<div style="margin-top:4px; color:var(--text-secondary);"><strong>Shift Window:</strong> <span class="tabular">' +
            escOt(Solari.Time.formatTimeInZone(sh.clockInMs, tz, false)) + ' → ' +
            (sh.clockOutMs ? escOt(Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false)) : 'Active') +
          '</span> · <strong>Net Worked:</strong> <span class="tabular">' + escOt(Solari.Time.formatDuration(otInfo ? otInfo.netWorkedMs : 0, false)) + '</span></div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px;">' +
            '<span class="status-pill status-break tabular">Daily Excess (&gt;8h/day): ' + dailyOtHrs + 'h</span>' +
            '<span class="status-pill status-break tabular">Weekly Excess (&gt;40h/wk): ' + weeklyOtHrs + 'h</span>' +
            '<span class="status-pill status-billable tabular"><strong>Total Eligible OT: ' + eligibleHours.toFixed(2) + 'h</strong></span>' +
          '</div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group">' +
            '<label class="form-label" for="ot-req-hours">OT Hours to Apply (Max ' + eligibleHours.toFixed(2) + 'h)</label>' +
            '<input id="ot-req-hours" class="input tabular" type="number" step="0.01" min="0.01" max="' + eligibleHours.toFixed(2) + '" value="' + eligibleHours.toFixed(2) + '" required />' +
          '</div>' +
          '<div class="form-group">' +
            '<label class="form-label">Billable / Payroll Rule</label>' +
            '<div style="font-size:11.5px; color:var(--text-secondary); padding-top:6px;">Approved OT is exempted from the 40h/wk billable lock and included in payroll upon approval.</div>' +
          '</div>' +
        '</div>' +
        '<div class="form-group">' +
          '<label class="form-label" for="ot-req-reason">Reason / Justification</label>' +
          '<textarea id="ot-req-reason" class="input" rows="3" placeholder="Explain reason for overtime (e.g., client deliverable, extended coverage, high volume)...">' + escOt(existingReason) + '</textarea>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="ot-req-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Submit OT Request</button>' +
        '</div>' +
      '</form>'
    );

    document.getElementById('ot-req-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-apply-ot').addEventListener('submit', function (e) {
      e.preventDefault();
      var reqHrs = Number(document.getElementById('ot-req-hours').value);
      var reasonVal = document.getElementById('ot-req-reason').value;
      var res = Solari.Store.applyOvertimeRequest
        ? Solari.Store.applyOvertimeRequest(shiftId, { requestedHours: reqHrs, reason: reasonVal })
        : { ok: false, error: 'OT request helper unavailable.' };
      if (!res || !res.ok) {
        return Solari.UI.showToast((res && res.error) || 'Failed to submit OT request.');
      }
      Solari.UI.closeModal();
      Solari.UI.showToast('Submitted OT request (' + Number(res.otRequest.requestedHours || 0).toFixed(2) + 'h) for approval.');
      if (opts && opts.parentEmpId) {
        openScheduleDrillDownPopup(opts.parentEmpId, { preserveFilters: true });
      }
    });
  }

  function closeDrillDownOverlay() {
    var ddEl = document.getElementById('drilldown-backdrop');
    if (ddEl) ddEl.hidden = true;
  }

  function applyDrillDownFilters(container) {
    if (!container) return;
    var co = (container.querySelector('#dd-cutoff-filter') || {}).value || '';
    var coParts = co && co !== 'All' ? co.split('::') : [];
    var coStart = coParts[0] || '';
    var coEnd = coParts[1] || '';
    var m = (container.querySelector('#dd-month-filter') || {}).value || '';
    var s = ((container.querySelector('#dd-status-filter') || {}).value || '').toLowerCase();
    var visSchedCount = 0;
    var visShiftCount = 0;
    var sumNetMs = 0;
    var sumBillMs = 0;
    var sumEligOtMs = 0;
    var sumAppOtMs = 0;
    var sumLateMins = 0;
    var sumUndertimeMins = 0;
    container.querySelectorAll('tbody tr[data-row-month]').forEach(function (tr) {
      var rd = tr.getAttribute('data-row-date') || '';
      var rm = tr.getAttribute('data-row-month') || '';
      var rs = (tr.getAttribute('data-row-status') || '').toLowerCase();
      var coOk = (!coStart || !rd || rd >= coStart) && (!coEnd || !rd || rd <= coEnd);
      var ok = coOk && (!m || rm === m) && (!s || rs.indexOf(s) !== -1);
      tr.style.display = ok ? '' : 'none';
      if (ok) {
        if (tr.getAttribute('data-row-kind') === 'shift') {
          visShiftCount++;
          sumNetMs += Number(tr.getAttribute('data-net-ms') || 0);
          sumBillMs += Number(tr.getAttribute('data-bill-ms') || 0);
          sumEligOtMs += Number(tr.getAttribute('data-elig-ot-ms') || 0);
          sumAppOtMs += Number(tr.getAttribute('data-app-ot-ms') || 0);
          sumLateMins += Number(tr.getAttribute('data-late-mins') || 0);
          sumUndertimeMins += Number(tr.getAttribute('data-undertime-mins') || 0);
        } else if (tr.getAttribute('data-row-kind') === 'sched') {
          visSchedCount++;
        }
      }
    });
    var setTxt = function (sel, val, color) {
      var el = container.querySelector(sel);
      if (el) {
        el.textContent = val;
        if (color) el.style.color = color;
      }
    };
    var fmtMinsShort = function (mins) {
      var mVal = Math.max(0, Math.round(Number(mins) || 0));
      if (mVal <= 0) return '0m';
      var h = Math.floor(mVal / 60);
      var rem = mVal % 60;
      return h > 0 ? (h + 'h ' + (rem < 10 ? '0' : '') + rem + 'm') : (rem + 'm');
    };
    setTxt('#dd-sum-scheds', String(visSchedCount));
    setTxt('#dd-sum-shifts', String(visShiftCount));
    setTxt('#dd-sum-net', Solari.Time.formatDuration(sumNetMs, false));
    setTxt('#dd-sum-bill', Solari.Time.formatDuration(sumBillMs, false));
    setTxt('#dd-sum-ot', (sumEligOtMs / 3600000).toFixed(2) + 'h');
    setTxt('#dd-sum-app-ot', (sumAppOtMs / 3600000).toFixed(2) + 'h');
    setTxt('#dd-sum-late', fmtMinsShort(sumLateMins), sumLateMins > 0 ? '#b91c1c' : 'var(--emerald)');
    setTxt('#dd-sum-undertime', fmtMinsShort(sumUndertimeMins), sumUndertimeMins > 0 ? '#b45309' : 'var(--emerald)');
  }

  function openScheduleDrillDownPopup(empId, existingOpts) {
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var todayKey = Solari.Time.getDateKeyInZone(now, tz);
    var emp = (state.employees || []).find(function (e) { return e.id === empId; });
    if (!emp) return Solari.UI.showToast('Employee record not found.');

    var activeEmp = Solari.Store.getActiveEmployee();
    var isSupUp = Solari.Store.isSupervisorOrUp();
    var isMgrUp = Solari.Store.isManagerOrUp();
    var canDeleteShift = Solari.Store.hasPermission('delete_shift') || isSupUp;
    var escHtml = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };

    var scheds = (state.schedules || []).filter(function (s) { return s.employeeId === emp.id; }).slice().sort(function (a, b) {
      return String(b.dateKey || '').localeCompare(String(a.dateKey || ''));
    });
    var shifts = (state.shifts || []).filter(function (sh) { return sh.employeeId === emp.id; }).slice().sort(function (a, b) {
      return b.clockInMs - a.clockInMs;
    });
    var otMap = Solari.Time.computeShiftOvertimeMap
      ? Solari.Time.computeShiftOvertimeMap(state.shifts || [], state.employees || [], tz, now)
      : {};
    var empIsBillableRole = Solari.Time.isEmployeeAutoBillable ? Solari.Time.isEmployeeAutoBillable(emp) : true;

    var schedRows = scheds.map(function (sc) {
      var st = Solari.Time.computeScheduleCellStatus(emp, sc, sc.dateKey, state.shifts, state.ptoRequests, todayKey, now, tz);
      var winStr = sc.flexible ? ('Flex ' + (sc.targetHours || 8) + 'h') : (sc.start + '–' + sc.end);
      var tzShort = String(sc.timezone || 'Gen').replace('America/Los_Angeles', 'PT').replace('America/New_York', 'ET').replace('America/Chicago', 'CT').replace('America/Denver', 'MT').replace('Asia/Manila', 'PHT');
      var wfShort = String(sc.workflow || '—').split('·').pop().trim();
      var acts = [];
      if (isSupUp) acts.push('<button type="button" class="btn btn-secondary btn-xs" data-dd-fn="copySchedule" data-dd-arg="' + escHtml(sc.id) + '">Copy</button>');
      if (isMgrUp) acts.push('<button type="button" class="btn btn-secondary btn-xs" data-dd-fn="editSchedule" data-dd-arg="' + escHtml(sc.id) + '">Edit</button>');
      if (isMgrUp) acts.push('<button type="button" class="btn-ghost btn-xs danger-text" data-dd-fn="deleteSchedule" data-dd-arg="' + escHtml(sc.id) + '">Del</button>');
      var pillCls = st.color === 'red' ? 'status-late' : (st.color === 'orange' ? 'status-break' : (st.color === 'pto' ? 'status-pto' : 'status-in'));
      return '<tr data-row-kind="sched" data-row-date="' + escHtml(sc.dateKey || '') + '" data-row-month="' + escHtml(String(sc.dateKey || '').slice(0, 7)) + '" data-row-status="' + escHtml(st.label) + '">' +
        '<td class="tabular" style="white-space:nowrap;">' + escHtml(sc.dateKey) + '</td>' +
        '<td class="tabular" style="white-space:nowrap;"><strong>' + escHtml(winStr) + '</strong> <span style="font-size:10px; color:var(--text-muted);">' + escHtml(tzShort) + '</span></td>' +
        '<td class="dd-wf-cell" title="' + escHtml(sc.workflow || '—') + '">' + escHtml(wfShort) + '</td>' +
        '<td><span class="status-pill ' + pillCls + '">' + escHtml(st.label) + '</span></td>' +
        '<td class="dd-actions-td"><div class="dd-actions-cell">' + (acts.join('') || '—') + '</div></td>' +
      '</tr>';
    }).join('');

    var selectedShiftId = (existingOpts && existingOpts.selectedShiftId !== undefined)
      ? existingOpts.selectedShiftId
      : (existingOpts && existingOpts.preserveFilters && document.getElementById('drilldown-backdrop')
          ? (document.getElementById('drilldown-backdrop').getAttribute('data-selected-shift-id') || '')
          : '');

    var shiftRows = shifts.map(function (sh) {
      var m = Solari.Time.getShiftMetrics(sh, now);
      var otInfo = otMap[sh.id] || null;
      var dk = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      var pProj = sh.segments && sh.segments[0] ? Solari.Store.getProjectById(sh.segments[0].projectId) : Solari.Data.PROJECTS[0];
      var wfShort = pProj ? pProj.name : 'Workflow';
      var wfFull = pProj ? (pProj.client + ' · ' + pProj.name) : 'Workflow';
      var isSel = selectedShiftId === sh.id;
      var effBillMs = otInfo ? otInfo.effectiveBillableMs : m.billableMs;
      var eligOtMs = otInfo ? otInfo.eligibleOtMs : m.excessBillableMs;
      var appOtMs = otInfo ? otInfo.approvedOtMs : (m.excessApprovalStatus === 'Approved' ? m.excessBillableMs : 0);
      var otStatus = otInfo ? otInfo.otStatus : (eligOtMs > 0 ? m.excessApprovalStatus : 'None');
      var hasOtReq = Boolean(sh.otRequest && typeof sh.otRequest === 'object');
      var canSelfOt = Boolean(activeEmp && sh.employeeId === activeEmp.id) || isSupUp;

      var otCellHtml = '<span style="color:var(--text-muted);">0.00h</span>';
      if (eligOtMs > 0) {
        var otHrsLabel = '+' + (eligOtMs / 3600000).toFixed(2) + 'h';
        var otBadgeCls = otStatus === 'Approved' ? 'status-in' : (otStatus === 'Rejected' ? 'status-late' : (otStatus === 'Pending' ? 'status-break' : 'status-out'));
        var otTip = 'Daily (>8h): ' + ((otInfo ? otInfo.dailyOtMs : 0) / 3600000).toFixed(2) + 'h · Weekly (>40h): ' + ((otInfo ? otInfo.weeklyOtMs : 0) / 3600000).toFixed(2) + 'h';
        otCellHtml = '<div title="' + escHtml(otTip) + '"><strong class="tabular">' + escHtml(otHrsLabel) + '</strong></div>' +
          '<span class="status-pill ' + otBadgeCls + '">' + escHtml(otStatus) + '</span>';
      }

      var applyOtBtns = [];
      if (isSupUp) {
        // Supervisors and up: ONLY show OT Approval controls (no Apply OT / Cancel OT)
        if (eligOtMs > 0) {
          if (hasOtReq && otStatus === 'Pending') {
            applyOtBtns.push('<button type="button" class="btn btn-emerald btn-xs" data-dd-fn="approveOt" data-dd-arg="' + escHtml(sh.id) + '" title="Approve OT Request">Approve</button>');
            applyOtBtns.push('<button type="button" class="btn btn-secondary btn-xs danger-text" data-dd-fn="rejectOt" data-dd-arg="' + escHtml(sh.id) + '" title="Reject OT Request">Reject</button>');
            applyOtBtns.push('<button type="button" class="btn-ghost btn-xs danger-text" data-dd-fn="deleteOt" data-dd-arg="' + escHtml(sh.id) + '" title="Delete OT Request">Del</button>');
          } else if (otStatus === 'Approved') {
            applyOtBtns.push('<span class="status-pill status-in">✓ Approved</span>');
            applyOtBtns.push('<button type="button" class="btn-ghost btn-xs danger-text" data-dd-fn="deleteOt" data-dd-arg="' + escHtml(sh.id) + '" title="Delete OT Request">Del</button>');
          } else if (otStatus === 'Rejected') {
            applyOtBtns.push('<span class="status-pill status-late">Rejected</span>');
            applyOtBtns.push('<button type="button" class="btn-ghost btn-xs danger-text" data-dd-fn="deleteOt" data-dd-arg="' + escHtml(sh.id) + '" title="Delete OT Request">Del</button>');
          } else {
            applyOtBtns.push('<span style="font-size:10px; color:var(--text-muted);">Awaiting Req</span>');
          }
        }
      } else if (eligOtMs > 0) {
        if (!hasOtReq && otStatus !== 'Approved' && canSelfOt) {
          applyOtBtns.push('<button type="button" class="btn btn-primary btn-xs" data-dd-fn="applyOt" data-dd-arg="' + escHtml(sh.id) + '">Apply OT</button>');
        } else if (hasOtReq && otStatus === 'Pending' && canSelfOt) {
          applyOtBtns.push('<button type="button" class="btn btn-secondary btn-xs" data-dd-fn="cancelOt" data-dd-arg="' + escHtml(sh.id) + '">Cancel OT</button>');
        } else if (otStatus === 'Rejected' && canSelfOt) {
          applyOtBtns.push('<button type="button" class="btn btn-secondary btn-xs" data-dd-fn="applyOt" data-dd-arg="' + escHtml(sh.id) + '">Re-Apply</button>');
        }
      }

      var sActs = [
        '<button type="button" class="btn ' + (isSel ? 'btn-primary' : 'btn-secondary') + ' btn-xs" data-dd-fn="shiftDetails" data-dd-arg="' + escHtml(sh.id) + '">' + (isSel ? 'Hide' : 'Details') + '</button>',
        '<button type="button" class="btn btn-secondary btn-xs" data-dd-fn="requestMod" data-dd-arg="' + escHtml(sh.id) + '">Mod</button>'
      ];
      if (isSupUp && (sh.approvalStatus || 'Pending') !== 'Approved') {
        sActs.unshift('<button type="button" class="btn btn-emerald btn-xs" data-dd-fn="approveShift" data-dd-arg="' + escHtml(sh.id) + '">Approve</button>');
      }
      if (isMgrUp) sActs.push('<button type="button" class="btn btn-secondary btn-xs" data-dd-fn="editShift" data-dd-arg="' + escHtml(sh.id) + '">Edit</button>');
      if (canDeleteShift) sActs.push('<button type="button" class="btn-ghost btn-xs danger-text" data-dd-fn="deleteShift" data-dd-arg="' + escHtml(sh.id) + '" title="Delete timeclock entry">Del</button>');

      var signTxt = sh.managerSignOff && sh.managerSignOff.by
        ? ('<div style="font-size:9.5px; color:var(--emerald);">✓ ' + escHtml(sh.managerSignOff.by) + '</div>')
        : (sh.approvedBy ? ('<div style="font-size:9.5px; color:var(--text-muted);">by ' + escHtml(sh.approvedBy) + '</div>') : '');
      var billLabel = empIsBillableRole
        ? ('<strong>' + escHtml(Solari.Time.formatDuration(effBillMs, false)) + '</strong>' + (otInfo && otInfo.cappedBy40h ? '<div style="font-size:9.5px; color:#b45309;">40h cap</div>' : ''))
        : '<span style="font-size:10px; color:var(--text-muted);">Non-Billable</span>';

      var lateDd = Solari.Time.computeShiftLateInfo
        ? Solari.Time.computeShiftLateInfo(sh, emp, state.schedules || [], tz)
        : null;
      var lateMinsDd = (lateDd && lateDd.isLate) ? Number(lateDd.lateMinutes || 0) : 0;
      var lateDdPill = lateMinsDd > 0
        ? ('<div style="margin-top:2px;"><span class="status-pill status-late" style="font-size:9px; padding:1px 5px;" title="Scheduled ' + escHtml(lateDd.scheduledStart) + ' (' + escHtml(lateDd.tz) + ')">⏰ Late ' + lateMinsDd + 'm</span></div>')
        : '';
      var undertimeMinsDd = 0;
      if (sh.clockOutMs && (sh.approvalStatus || 'Pending') !== 'Rejected') {
        var netWorkedMinsDd = Math.floor((m.netWorkedMs || 0) / 60000);
        if (netWorkedMinsDd < 477) {
          undertimeMinsDd = Math.max(0, (480 - netWorkedMinsDd) - lateMinsDd);
        }
      }
      var undertimeDdPill = undertimeMinsDd > 0
        ? ('<div style="margin-top:2px;"><span class="status-pill status-break" style="font-size:9px; padding:1px 5px;" title="Short of 8h net shift target (excl. late mins)">⏳ UT ' + (undertimeMinsDd >= 60 ? (Math.floor(undertimeMinsDd / 60) + 'h ' + (undertimeMinsDd % 60 < 10 ? '0' : '') + (undertimeMinsDd % 60) + 'm') : (undertimeMinsDd + 'm')) + '</span></div>')
        : '';

      return '<tr data-row-kind="shift" data-row-date="' + escHtml(dk || '') + '" data-row-month="' + escHtml(String(dk || '').slice(0, 7)) + '" data-row-status="' + escHtml(sh.approvalStatus || 'Pending') + '" data-net-ms="' + (m.netWorkedMs || 0) + '" data-bill-ms="' + (effBillMs || 0) + '" data-elig-ot-ms="' + (eligOtMs || 0) + '" data-app-ot-ms="' + (appOtMs || 0) + '" data-late-mins="' + lateMinsDd + '" data-undertime-mins="' + undertimeMinsDd + '"' + (isSel ? ' style="background:rgba(185,28,28,0.06);"' : '') + '>' +
        '<td class="tabular" style="white-space:nowrap;">' + escHtml(dk) + '</td>' +
        '<td class="tabular" style="white-space:nowrap;">' + escHtml(Solari.Time.formatTimeInZone(sh.clockInMs, tz, false)) + lateDdPill + '</td>' +
        '<td class="tabular" style="white-space:nowrap;">' + (sh.clockOutMs ? escHtml(Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false)) : '<span class="status-pill status-in">Active</span>') + undertimeDdPill + '</td>' +
        '<td class="dd-wf-cell" title="' + escHtml(wfFull) + '">' + escHtml(wfShort) + '</td>' +
        '<td class="tabular">' + billLabel + '</td>' +
        '<td class="tabular">' + otCellHtml + '</td>' +
        '<td style="text-align:center; white-space:nowrap;"><div class="dd-ot-cell">' + (applyOtBtns.join('') || '<span style="color:var(--text-muted);">—</span>') + '</div></td>' +
        '<td><span class="status-pill ' + ((sh.approvalStatus || 'Pending') === 'Approved' ? 'status-in' : ((sh.approvalStatus || '') === 'Rejected' ? 'status-late' : 'status-break')) + '">' + escHtml(sh.approvalStatus || 'Pending') + '</span>' + signTxt + '</td>' +
        '<td class="dd-actions-td"><div class="dd-actions-cell">' + sActs.join('') + '</div></td>' +
      '</tr>';
    }).join('');

    // Build Inline Shift Details Panel inside Interactive Schedule Drill-Down
    var shiftDetailHtml = '';
    var detailSh = selectedShiftId ? shifts.find(function (s) { return s && s.id === selectedShiftId; }) : null;
    if (detailSh) {
      var dm = Solari.Time.getShiftMetrics(detailSh, now);
      var dOt = otMap[detailSh.id] || null;
      var dDateKey = Solari.Time.getDateKeyInZone(detailSh.clockInMs, tz);
      var segItemsHtml = (detailSh.segments || []).map(function (sg) {
        var sp = Solari.Store.getProjectById(sg.projectId);
        var sDur = Solari.Time.formatDuration(Math.max(0, (sg.endMs || detailSh.clockOutMs || now) - sg.startMs), false);
        return '<div style="display:flex; justify-content:space-between; gap:8px; padding:4px 0; border-bottom:1px dashed var(--border); font-size:12px;">' +
          '<span><strong>' + escHtml(sp ? (sp.client + ' · ' + sp.name) : sg.projectId) + '</strong> · ' + (empIsBillableRole && sg.billable ? 'Billable' : 'Non-Billable') + '</span>' +
          '<span class="tabular">' + escHtml(Solari.Time.formatTimeInZone(sg.startMs, tz, false)) + ' → ' + (sg.endMs ? escHtml(Solari.Time.formatTimeInZone(sg.endMs, tz, false)) : (detailSh.clockOutMs ? escHtml(Solari.Time.formatTimeInZone(detailSh.clockOutMs, tz, false)) : 'Active')) + ' (<strong>' + escHtml(sDur) + '</strong>)</span>' +
        '</div>';
      }).join('') || '<div class="muted" style="font-size:12px;">No workflow segments logged.</div>';

      var brkItemsHtml = (detailSh.breaks || []).map(function (b) {
        var bDur = Solari.Time.formatDuration(Math.max(0, (b.endMs || now) - b.startMs), false);
        var bOver = Solari.Time.getBreakOvertimeInfo ? Solari.Time.getBreakOvertimeInfo(b, now) : null;
        return '<div style="display:flex; justify-content:space-between; gap:8px; padding:4px 0; border-bottom:1px dashed var(--border); font-size:12px;">' +
          '<span><strong>' + escHtml(b.name || 'Break') + '</strong> (' + (b.paid ? 'Paid' : 'Unpaid') + ')' +
            (bOver && bOver.isOver ? ' <span class="status-pill status-late" style="font-size:10px; padding:1px 6px;">' + escHtml(bOver.label) + ' +' + escHtml(Solari.Time.formatDuration(bOver.overMs, false)) + '</span>' : '') +
          '</span>' +
          '<span class="tabular">' + escHtml(Solari.Time.formatTimeInZone(b.startMs, tz, false)) + ' → ' + (b.endMs ? escHtml(Solari.Time.formatTimeInZone(b.endMs, tz, false)) : 'Active') + ' (<strong>' + escHtml(bDur) + '</strong>)</span>' +
        '</div>';
      }).join('') || '<div class="muted" style="font-size:12px;">No breaks logged on this shift.</div>';

      var hourlySalDd = Solari.Views.Approvals && Solari.Views.Approvals.getEmployeeHourlySalaryPhp
        ? Solari.Views.Approvals.getEmployeeHourlySalaryPhp(emp)
        : (Number(emp.monthlyCompensation || emp.monthlySalary || 32000) / 160);
      var dBillMs = dOt ? dOt.effectiveBillableMs : dm.billableMs;
      var dEligOtMs = dOt ? dOt.eligibleOtMs : dm.excessBillableMs;
      var dOtSt = dOt ? dOt.otStatus : (dm.excessApprovalStatus || 'None');
      var dAppOtMs = dOt ? dOt.approvedOtMs : 0;
      var isShiftApprovedDd = (detailSh.approvalStatus || 'Pending') === 'Approved';
      var dRegMs = dOt ? dOt.regularWithin40Ms : Math.min(8 * 3600000, dm.netWorkedMs);
      var shiftPayDd = (isShiftApprovedDd ? ((dRegMs / 3600000) * hourlySalDd) : 0) + ((dAppOtMs / 3600000) * hourlySalDd * 1.25);

      shiftDetailHtml = '<div class="dd-shift-detail-panel" id="dd-shift-detail-panel" style="margin-bottom:10px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">' +
          '<div>' +
            '<strong style="font-size:13px;">📋 Shift Details · ' + escHtml(dDateKey) + '</strong> ' +
            '<span class="status-pill ' + (isShiftApprovedDd ? 'status-in' : 'status-break') + '" style="font-size:10.5px;">' + escHtml(detailSh.approvalStatus || 'Pending') + '</span>' +
            (detailSh.managerSignOff && detailSh.managerSignOff.by ? ' <span class="status-pill status-in" style="font-size:10.5px;">✓ Signed off by ' + escHtml(detailSh.managerSignOff.by) + '</span>' : '') +
          '</div>' +
          '<div style="display:flex; gap:5px; flex-wrap:wrap;">' +
            (isSupUp && !isShiftApprovedDd ? '<button type="button" class="btn btn-emerald btn-xs" data-dd-fn="approveShift" data-dd-arg="' + escHtml(detailSh.id) + '">✓ Approve Shift</button>' : '') +
            (isMgrUp && !(detailSh.managerSignOff && detailSh.managerSignOff.by) ? '<button type="button" class="btn btn-primary btn-xs" data-dd-fn="signOffShift" data-dd-arg="' + escHtml(detailSh.id) + '">✓ Manager Sign-Off</button>' : '') +
            (dEligOtMs > 0 && dOtSt === 'Pending' && isSupUp
              ? '<button type="button" class="btn btn-emerald btn-xs" data-dd-fn="approveOt" data-dd-arg="' + escHtml(detailSh.id) + '">✓ Approve OT</button>' +
                '<button type="button" class="btn btn-danger btn-xs" data-dd-fn="rejectOt" data-dd-arg="' + escHtml(detailSh.id) + '">Reject OT</button>'
              : '') +
            (!isSupUp && dEligOtMs > 0 && dOtSt === 'Eligible' ? '<button type="button" class="btn btn-primary btn-xs" data-dd-fn="applyOt" data-dd-arg="' + escHtml(detailSh.id) + '">Apply OT</button>' : '') +
            (canDeleteShift ? '<button type="button" class="btn btn-danger btn-xs" data-dd-fn="deleteShift" data-dd-arg="' + escHtml(detailSh.id) + '">Delete Shift</button>' : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-dd-fn="fullShiftLog" data-dd-arg="' + escHtml(detailSh.id) + '">Full Log ↗</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-dd-fn="shiftDetails" data-dd-arg="">Close</button>' +
          '</div>' +
        '</div>' +
        '<div class="grid-4" style="margin-bottom:8px; gap:8px;">' +
          '<div class="card" style="padding:6px 9px;"><div style="font-size:10px; color:var(--text-muted);">Clock In / Out</div><div class="tabular" style="font-weight:700; font-size:11.5px;">' + escHtml(Solari.Time.formatTimeInZone(detailSh.clockInMs, tz, false)) + ' → ' + (detailSh.clockOutMs ? escHtml(Solari.Time.formatTimeInZone(detailSh.clockOutMs, tz, false)) : 'Active') + '</div></div>' +
          '<div class="card" style="padding:6px 9px;"><div style="font-size:10px; color:var(--text-muted);">Net Worked / Billable</div><div class="tabular" style="font-weight:700; font-size:11.5px;">' + escHtml(Solari.Time.formatDuration(dm.netWorkedMs, false)) + ' / ' + escHtml(Solari.Time.formatDuration(dBillMs, false)) + '</div></div>' +
          '<div class="card" style="padding:6px 9px;"><div style="font-size:10px; color:var(--text-muted);">Overtime (&gt;8h/d or &gt;40h/wk)</div><div class="tabular" style="font-weight:700; font-size:11.5px;">' + (dEligOtMs > 0 ? ('+' + (dEligOtMs / 3600000).toFixed(2) + 'h (' + escHtml(dOtSt) + ')') : '0.00h') + '</div></div>' +
          '<div class="card" style="padding:6px 9px;"><div style="font-size:10px; color:var(--text-muted);">Approved Shift Payout</div><div class="tabular" style="font-weight:700; font-size:11.5px; color:var(--emerald);">₱' + shiftPayDd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' <span style="font-weight:500; color:var(--text-muted);">' + (isShiftApprovedDd ? '(Approved)' : '(Pending)') + '</span></div></div>' +
        '</div>' +
        '<div class="grid-2" style="gap:10px;">' +
          '<div><div style="font-size:11px; font-weight:700; margin-bottom:4px;">Workflow Segments</div>' + segItemsHtml + '</div>' +
          '<div><div style="font-size:11px; font-weight:700; margin-bottom:4px;">Breaks &amp; Aux Logs</div>' + brkItemsHtml + '</div>' +
        '</div>' +
      '</div>';
    }

    var cutoffOptsDdList = Solari.Time.getPayrollCutoffOptions ? Solari.Time.getPayrollCutoffOptions(now, tz, 8) : [];
    var cutoffOptsDd = '<option value="">All Payroll Cut-offs</option>' + cutoffOptsDdList.map(function (co) {
      var val = co.startKey + '::' + co.endKey;
      return '<option value="' + escHtml(val) + '">' + escHtml(co.label) + '</option>';
    }).join('');
    var monthsSet = {};
    scheds.forEach(function (sc) { if (sc.dateKey) monthsSet[sc.dateKey.slice(0, 7)] = true; });
    shifts.forEach(function (sh) { monthsSet[Solari.Time.getDateKeyInZone(sh.clockInMs, tz).slice(0, 7)] = true; });
    var monthOpts = '<option value="">All Months</option>' + Object.keys(monthsSet).sort().reverse().map(function (mk) {
      return '<option value="' + escHtml(mk) + '">' + escHtml(mk) + '</option>';
    }).join('');

    var rootEl = document.getElementById('modal-root') || document.body;
    var ddEl = document.getElementById('drilldown-backdrop');
    if (!ddEl) {
      ddEl = document.createElement('div');
      ddEl.id = 'drilldown-backdrop';
      ddEl.className = 'drilldown-backdrop';
      ddEl.setAttribute('role', 'dialog');
      ddEl.setAttribute('aria-modal', 'true');
      var mbEl = document.getElementById('modal-backdrop');
      if (mbEl && mbEl.parentNode === rootEl) rootEl.insertBefore(ddEl, mbEl);
      else rootEl.appendChild(ddEl);

      ddEl.addEventListener('click', function (ev) {
        if (ev.target === ddEl) {
          closeDrillDownOverlay();
          return;
        }
        var btn = ev.target.closest ? ev.target.closest('[data-dd-fn],[data-dd-close],[data-dd-print]') : null;
        if (!btn) return;
        if (btn.hasAttribute('data-dd-close')) {
          closeDrillDownOverlay();
          return;
        }
        if (btn.hasAttribute('data-dd-print')) {
          var pop = null;
          try { pop = global.open('', '_blank', 'width=1100,height=760,resizable=yes,scrollbars=yes'); } catch (e) { pop = null; }
          if (pop && pop.document) {
            var bodySnap = ddEl.querySelector('.drilldown-body');
            pop.document.open();
            pop.document.write('<!DOCTYPE html><html><head><title>Drill-Down</title><style>body{font-family:system-ui,sans-serif;margin:20px;}table{width:100%;border-collapse:collapse;font-size:12px;}th,td{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:left;}th{background:#f1f5f9;}button{display:none;}</style></head><body><h2>' + escHtml((ddEl.querySelector('h2') || {}).textContent || 'Drill-Down') + '</h2>' + (bodySnap ? bodySnap.innerHTML : '') + '<script>window.print();<\/script></body></html>');
            pop.document.close();
          } else {
            global.print();
          }
          return;
        }
        var fnName = btn.getAttribute('data-dd-fn');
        var fnArg = btn.getAttribute('data-dd-arg');
        var curEmpId = ddEl.getAttribute('data-emp-id') || '';
        if (fnName && Solari.PopupBridge && typeof Solari.PopupBridge[fnName] === 'function') {
          Solari.PopupBridge[fnName](fnArg, curEmpId);
        }
      });

      ddEl.addEventListener('change', function (ev) {
        if (ev.target && (ev.target.id === 'dd-cutoff-filter' || ev.target.id === 'dd-month-filter' || ev.target.id === 'dd-status-filter')) {
          applyDrillDownFilters(ddEl);
        }
      });

      if (Solari.Store && typeof Solari.Store.subscribe === 'function') {
        Solari.Store.subscribe(function () {
          var liveDd = document.getElementById('drilldown-backdrop');
          if (!liveDd || liveDd.hidden) return;
          var activeEmpId = liveDd.getAttribute('data-emp-id');
          if (activeEmpId) openScheduleDrillDownPopup(activeEmpId, { preserveFilters: true });
        });
      }
    }

    var ddCurCo = Solari.Time.getCutoffPeriod ? Solari.Time.getCutoffPeriod(now, tz) : { startKey: '', endKey: '' };
    var ddCurCoKey = (ddCurCo && ddCurCo.startKey && ddCurCo.endKey) ? (ddCurCo.startKey + '::' + ddCurCo.endKey) : '';
    var prevCo = (existingOpts && existingOpts.cutoffKey && existingOpts.cutoffKey !== 'All')
      ? existingOpts.cutoffKey
      : ((existingOpts && existingOpts.preserveFilters && ddEl.querySelector('#dd-cutoff-filter'))
          ? ddEl.querySelector('#dd-cutoff-filter').value
          : ddCurCoKey);
    var prevM = (existingOpts && existingOpts.preserveFilters && ddEl.querySelector('#dd-month-filter')) ? ddEl.querySelector('#dd-month-filter').value : '';
    var prevS = (existingOpts && existingOpts.preserveFilters && ddEl.querySelector('#dd-status-filter')) ? ddEl.querySelector('#dd-status-filter').value : '';
    var prevScroll = (existingOpts && existingOpts.preserveFilters && ddEl.querySelector('.drilldown-body')) ? ddEl.querySelector('.drilldown-body').scrollTop : 0;

    var ddCoParts = prevCo && prevCo.indexOf('::') !== -1 ? prevCo.split('::') : [];
    var ddPmStart = ddCoParts[0] || ddCurCo.startKey;
    var ddPmEnd = ddCoParts[1] || ddCurCo.endKey;
    var ddPayoutInfo = Solari.Time.computeEmployeeCutoffPayout
      ? Solari.Time.computeEmployeeCutoffPayout(emp, shifts, state.schedules || [], state.ptoRequests || [], ddPmStart, ddPmEnd, tz, now, { approvedOnly: true, allShiftsForOt: state.shifts || [], candidates: state.candidates || [] })
      : null;
    var ddTrainDate = ddPayoutInfo ? (ddPayoutInfo.effectiveStartDate || '') : (Solari.Time.getEmployeeEffectiveStartDate ? Solari.Time.getEmployeeEffectiveStartDate(emp, state.candidates || []) : '');
    var ddAbsCount = ddPayoutInfo ? Number(ddPayoutInfo.absentDays || 0) : 0;
    var ddAbsTip = ddPayoutInfo && Array.isArray(ddPayoutInfo.absentDates) && ddPayoutInfo.absentDates.length
      ? ('Auto-detected Absent (no clock-in): ' + ddPayoutInfo.absentDates.join(', '))
      : 'No absences detected in cut-off';

    ddEl.setAttribute('data-emp-id', emp.id);
    ddEl.setAttribute('data-selected-shift-id', selectedShiftId || '');
    ddEl.innerHTML =
      '<div class="drilldown-modal">' +
        '<div class="drilldown-header">' +
          '<div>' +
            '<h2 style="margin:0; font-size:15px;">Interactive Schedule &amp; Timeclock Drill-Down · ' + escHtml(emp.name) + '</h2>' +
            '<div style="color:#64748b; font-size:11.5px;">ID: ' + escHtml(emp.employeeId) + ' · Role: ' + escHtml((emp.roles || ['Agent']).join(', ')) + ' (' + (empIsBillableRole ? 'Billable' : 'Non-Billable') + ')' + (ddTrainDate ? (' · Training Date: ' + escHtml(ddTrainDate)) : '') + ' · TZ: ' + escHtml(tz) + '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
            '<select id="dd-cutoff-filter" class="select" style="width:auto; padding:3px 7px; font-size:11.5px;">' + cutoffOptsDd + '</select>' +
            '<select id="dd-month-filter" class="select" style="width:auto; padding:3px 7px; font-size:11.5px;">' + monthOpts + '</select>' +
            '<select id="dd-status-filter" class="select" style="width:auto; padding:3px 7px; font-size:11.5px;"><option value="">All Statuses</option><option value="Approved">Approved</option><option value="Pending">Pending</option><option value="On Time">On Time</option><option value="Late">Late</option><option value="Missed">Missed</option></select>' +
            (isSupUp ? '<button type="button" class="btn btn-primary btn-xs" data-dd-fn="addSchedule" data-dd-arg="' + escHtml(emp.id) + '">+ Schedule</button>' : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-dd-fn="exportEmpCsv" data-dd-arg="' + escHtml(emp.id) + '">CSV</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-dd-print="1">Print</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-dd-close="1">Close</button>' +
          '</div>' +
        '</div>' +
        '<div class="drilldown-body">' +
          '<div class="drilldown-summary-bar tabular">' +
            '<span class="drilldown-summary-chip">Schedules: <strong id="dd-sum-scheds">' + scheds.length + '</strong></span>' +
            '<span class="drilldown-summary-chip">Logged Shifts: <strong id="dd-sum-shifts">' + shifts.length + '</strong></span>' +
            '<span class="drilldown-summary-chip">Net Hours: <strong id="dd-sum-net">0h 00m</strong></span>' +
            '<span class="drilldown-summary-chip">Billable (40h Cap + App. OT): <strong id="dd-sum-bill" style="color:var(--emerald);">0h 00m</strong></span>' +
            '<span class="drilldown-summary-chip">Eligible OT: <strong id="dd-sum-ot">0.00h</strong></span>' +
            '<span class="drilldown-summary-chip">Approved OT: <strong id="dd-sum-app-ot" style="color:var(--emerald);">0.00h</strong></span>' +
            '<span class="drilldown-summary-chip" title="Total late minutes across visible shifts (Flexible schedules = 0m)">Late Total: <strong id="dd-sum-late" style="color:var(--emerald);">0m</strong></span>' +
            '<span class="drilldown-summary-chip" title="Total undertime across visible completed shifts (<8h net worked, excl. late)">Undertime Total: <strong id="dd-sum-undertime" style="color:var(--emerald);">0m</strong></span>' +
            '<span class="drilldown-summary-chip" title="' + escHtml(ddAbsTip) + '">Absences (No Clock-In): <strong style="color:' + (ddAbsCount > 0 ? '#b91c1c' : 'var(--emerald)') + ';">' + ddAbsCount + 'd</strong></span>' +
          '</div>' +
          shiftDetailHtml +
          '<div class="drilldown-grid">' +
            '<div class="drilldown-box">' +
              '<h3><span>Assigned Schedules (' + scheds.length + ')</span></h3>' +
              '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Window</th><th>Workflow</th><th>Status</th><th class="dd-th-center">Actions</th></tr></thead><tbody>' +
                (schedRows || '<tr><td colspan="5" class="empty-state">No schedules assigned yet.</td></tr>') +
              '</tbody></table></div>' +
            '</div>' +
            '<div class="drilldown-box">' +
              '<h3><span>Logged Timeclocks &amp; Overtime (' + shifts.length + ')</span></h3>' +
              '<div class="table-wrap"><table><thead><tr><th>Date</th><th>In</th><th>Out</th><th>Workflow</th><th>Billable</th><th>Overtime</th><th class="dd-th-center">' + (isSupUp ? 'OT Approval' : 'Apply OT') + '</th><th>Status</th><th class="dd-th-center">Actions</th></tr></thead><tbody>' +
                (shiftRows || '<tr><td colspan="9" class="empty-state">No timeclock entries recorded yet.</td></tr>') +
              '</tbody></table></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    ddEl.hidden = false;
    var coSel = ddEl.querySelector('#dd-cutoff-filter');
    var mSel = ddEl.querySelector('#dd-month-filter');
    var sSel = ddEl.querySelector('#dd-status-filter');
    if (coSel && prevCo) coSel.value = prevCo;
    if (mSel && prevM) mSel.value = prevM;
    if (sSel && prevS) sSel.value = prevS;
    applyDrillDownFilters(ddEl);
    var bodyEl = ddEl.querySelector('.drilldown-body');
    if (bodyEl && prevScroll) bodyEl.scrollTop = prevScroll;
    return true;
  }

  function openCrmDealModal() {
    var stages = Solari.Store.getState().crmStages || [];
    var stOpts = stages.map(function (s) { return '<option value="' + s + '">' + s + '</option>'; }).join('');
    Solari.UI.openModal(
      'New Pipeline Deal',
      '<form id="form-crm-deal" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="form-group"><label class="form-label" for="cd-title">Deal Name</label><input id="cd-title" class="input" type="text" required placeholder="e.g., iPermit Q1 Expansion" /></div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="cd-client">Client</label><input id="cd-client" class="input" type="text" value="iPermit" required /></div>' +
          '<div class="form-group"><label class="form-label" for="cd-val">Monthly Value ($USD)</label><input id="cd-val" class="input" type="number" min="0" value="18500" required /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="cd-stage">Stage</label><select id="cd-stage" class="select">' + stOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="cd-act">Next Activity</label><input id="cd-act" class="input" type="text" value="Scheduled · Discovery call" /></div>' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="cd-cancel">Cancel</button><button type="submit" class="btn btn-primary">Create Deal</button></div>' +
      '</form>'
    );
    document.getElementById('cd-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-crm-deal').addEventListener('submit', function (e) {
      e.preventDefault();
      Solari.Store.addCrmDeal({
        title: document.getElementById('cd-title').value,
        client: document.getElementById('cd-client').value,
        value: document.getElementById('cd-val').value,
        stage: document.getElementById('cd-stage').value,
        activity: document.getElementById('cd-act').value
      });
      Solari.UI.closeModal();
      Solari.UI.showToast('Pipeline deal created.');
    });
  }

  function openClientProfileModal(existingClientName) {
    var clients = Solari.Store.getClients ? Solari.Store.getClients() : (Solari.Data.CLIENTS || []);
    var existing = existingClientName
      ? clients.find(function (c) { return c.name === existingClientName; })
      : null;
    var isEdit = Boolean(existing);

    Solari.UI.openModal(
      isEdit ? ('Edit Client Profile · ' + existing.name) : 'Add Client Profile',
      '<form id="form-client-profile" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="cp-name">Client Name</label><input id="cp-name" class="input" type="text" value="' + (existing ? existing.name : '') + '"' + (isEdit ? ' readonly' : ' required placeholder="e.g., Northstar Health"') + ' /></div>' +
          '<div class="form-group"><label class="form-label" for="cp-status">Status</label><select id="cp-status" class="select">' +
            ['Active', 'Onboarding', 'Internal', 'Inactive'].map(function (st) {
              return '<option value="' + st + '"' + ((existing ? existing.status : 'Active') === st ? ' selected' : '') + '>' + st + '</option>';
            }).join('') +
          '</select></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="cp-sub">Workflow Name</label><input id="cp-sub" class="input" type="text" value="' + (existing ? (existing.subtitle || '') : '') + '" placeholder="e.g., Final Inspection" /></div>' +
          '<div class="form-group"><label class="form-label" for="cp-ftes">Contracted FTEs' + (isEdit ? ' (Initial)' : '') + '</label><input id="cp-ftes" class="input tabular" type="number" min="0" step="1" value="' + (existing ? Number(existing.contractedFtes || 0) : 1) + '" /></div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="cp-rate">Default Rate ($USD/hr)</label><input id="cp-rate" class="input tabular" type="number" step="0.5" min="0" value="' + (existing ? Number(existing.defaultRate || 0) : 15) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="cp-health">Account Health</label><select id="cp-health" class="select">' +
            ['Healthy', 'Watch', 'Onboarding'].map(function (h) {
              return '<option value="' + h + '"' + ((existing ? (existing.health || 'Healthy') : 'Healthy') === h ? ' selected' : '') + '>' + h + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="form-group"><label class="form-label" for="cp-renew">Renewal Date</label><input id="cp-renew" class="input" type="text" value="' + (existing ? (existing.renewalDate || '') : '') + '" placeholder="YYYY-MM-DD" /></div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="cp-owner">Account Owner</label><input id="cp-owner" class="input" type="text" value="' + (existing ? (existing.accountOwner || '') : 'Jordan Alvarez') + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="cp-bill">Billing Contact</label><input id="cp-bill" class="input" type="email" value="' + (existing ? (existing.billingContact || '') : '') + '" placeholder="ap@client.com" /></div>' +
          '<div class="form-group"><label class="form-label" for="cp-sla">SLA Target</label><input id="cp-sla" class="input" type="text" value="' + (existing ? (existing.slaTarget || '') : '>= 95% CSAT') + '" /></div>' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="cp-cancel">Cancel</button><button type="submit" class="btn btn-primary">' + (isEdit ? 'Save Profile' : 'Create Client Profile') + '</button></div>' +
      '</form>'
    );

    document.getElementById('cp-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-client-profile').addEventListener('submit', function (e) {
      e.preventDefault();
      var wfNameVal = document.getElementById('cp-sub').value.trim();
      var payload = {
        name: document.getElementById('cp-name').value.trim(),
        status: document.getElementById('cp-status').value,
        subtitle: wfNameVal,
        workflowName: wfNameVal,
        contractedFtes: Number((document.getElementById('cp-ftes') || {}).value || 0),
        defaultBillable: document.getElementById('cp-status').value !== 'Internal',
        defaultRate: Number(document.getElementById('cp-rate').value) || 0,
        health: document.getElementById('cp-health').value,
        renewalDate: document.getElementById('cp-renew').value.trim(),
        accountOwner: document.getElementById('cp-owner').value.trim(),
        billingContact: document.getElementById('cp-bill').value.trim(),
        slaTarget: document.getElementById('cp-sla').value.trim()
      };
      if (isEdit) {
        Solari.Store.updateClient(existing.name, payload);
        Solari.UI.showToast('Updated client profile: ' + existing.name);
      } else {
        Solari.Store.addClient(payload);
        Solari.UI.showToast('Created client profile: ' + payload.name);
      }
      Solari.UI.closeModal();
    });
  }

  function openClientWorkflowModal(clientName) {
    Solari.UI.openModal(
      'Add Additional Workflow · ' + clientName,
      '<form id="form-client-wf" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="form-group"><label class="form-label" for="cwf-name">Workflow Name</label><input id="cwf-name" class="input" type="text" required placeholder="e.g., Claims Quality Audit" /></div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="cwf-billable">Billing Mode</label><select id="cwf-billable" class="select"><option value="true" selected>Billable</option><option value="false">Internal / Non-Billable</option></select></div>' +
          '<div class="form-group"><label class="form-label" for="cwf-rate">Client Hourly Rate ($USD)</label><input id="cwf-rate" class="input tabular" type="number" step="0.5" min="0" value="15" /></div>' +
          '<div class="form-group"><label class="form-label" for="cwf-ftes">Contracted FTEs</label><input id="cwf-ftes" class="input tabular" type="number" step="1" min="0" value="1" /></div>' +
        '</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="cwf-cancel">Cancel</button><button type="submit" class="btn btn-primary">Add Workflow</button></div>' +
      '</form>'
    );
    document.getElementById('cwf-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-client-wf').addEventListener('submit', function (e) {
      e.preventDefault();
      var wf = Solari.Store.addCustomWorkflow(clientName, document.getElementById('cwf-name').value.trim(), {
        billable: document.getElementById('cwf-billable').value === 'true',
        rate: Number(document.getElementById('cwf-rate').value) || 0,
        contractedFtes: Number((document.getElementById('cwf-ftes') || {}).value || 0)
      });
      Solari.UI.closeModal();
      if (wf) Solari.UI.showToast('Added workflow "' + wf.name + '" (' + (wf.contractedFtes || 0) + ' FTEs) to ' + clientName + '.');
    });
  }

  function openEditClientWorkflowModal(wfId) {
    var wf = Solari.Store.getProjectById(wfId);
    if (!wf) return;
    Solari.UI.openModal(
      'Edit Workflow · ' + wf.client,
      '<form id="form-edit-client-wf" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="form-group"><label class="form-label" for="ecwf-name">Workflow Name</label><input id="ecwf-name" class="input" type="text" required value="' + wf.name.replace(/"/g, '&quot;') + '" /></div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="ecwf-billable">Billing Mode</label><select id="ecwf-billable" class="select"><option value="true"' + (wf.defaultBillable ? ' selected' : '') + '>Billable</option><option value="false"' + (!wf.defaultBillable ? ' selected' : '') + '>Internal / Non-Billable</option></select></div>' +
          '<div class="form-group"><label class="form-label" for="ecwf-rate">Hourly Rate ($USD)</label><input id="ecwf-rate" class="input tabular" type="number" step="0.5" min="0" value="' + Number(wf.rate || 0) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="ecwf-ftes">Contracted FTEs</label><input id="ecwf-ftes" class="input tabular" type="number" step="1" min="0" value="' + Number(wf.contractedFtes || 0) + '" /></div>' +
        '</div>' +
        '<div style="font-size:12px; color:var(--text-muted);">Updating the hourly rate and contracted FTEs recalculates Client Profiles and Billables immediately.</div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="ecwf-cancel">Cancel</button><button type="submit" class="btn btn-primary">Save Workflow</button></div>' +
      '</form>'
    );
    document.getElementById('ecwf-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-edit-client-wf').addEventListener('submit', function (e) {
      e.preventDefault();
      var updated = Solari.Store.updateWorkflow(wfId, {
        name: document.getElementById('ecwf-name').value.trim(),
        defaultBillable: document.getElementById('ecwf-billable').value === 'true',
        rate: Number(document.getElementById('ecwf-rate').value) || 0,
        contractedFtes: Number((document.getElementById('ecwf-ftes') || {}).value || 0)
      });
      Solari.UI.closeModal();
      if (updated) Solari.UI.showToast('Updated workflow "' + updated.name + '" (' + (updated.contractedFtes || 0) + ' FTEs · $' + Number(updated.rate || 0).toFixed(2) + '/hr).');
    });
  }

  function openWorkflowHoursReviewModal(monthKey, clientName, workflowName) {
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone;
    var invData = Solari.Views.Clients.computeMonthlyInvoiceData(state, monthKey, clientName);
    var wf = (invData.workflows || []).find(function (w) { return w.name === workflowName; });
    if (!wf) {
      return Solari.UI.showToast('No billable timesheet entries found for "' + workflowName + '" in ' + monthKey + '.');
    }
    var isManager = Solari.Store.isManagerOrUp();
    var entries = (wf.shiftEntries || []).slice().sort(function (a, b) {
      return String(a.dateKey || '').localeCompare(String(b.dateKey || '')) || String(a.employeeName || '').localeCompare(String(b.employeeName || ''));
    });
    var escHtml = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var appRec = (state.monthlyBillableApprovals || {})[monthKey + '::' + clientName] || {};
    var curWfRev = (appRec.workflowReviews || {})[workflowName];

    var rowsHtml = entries.map(function (en, idx) {
      var winStr = Solari.Time.formatTimeInZone(en.clockInMs, tz, false) + ' → ' +
        (en.clockOutMs ? Solari.Time.formatTimeInZone(en.clockOutMs, tz, false) : 'Active');
      var ovNote = (en.overrideRecord && en.overrideRecord.note) || '';
      return '<tr data-shift-id="' + escHtml(en.shiftId) + '" data-orig-hrs="' + en.originalHours.toFixed(4) + '" data-rate="' + Number(en.rate || 0) + '">' +
        '<td><strong>' + escHtml(en.employeeName) + '</strong></td>' +
        '<td class="tabular">' + escHtml(en.dateKey) + '</td>' +
        '<td class="tabular">' + escHtml(winStr) + '</td>' +
        '<td class="tabular">' + en.originalHours.toFixed(2) + 'h</td>' +
        '<td>' +
          (isManager
            ? '<input type="number" step="0.01" min="0" class="input tabular wf-ov-hrs" data-idx="' + idx + '" value="' + en.effectiveHours.toFixed(2) + '" style="width:92px;" />'
            : '<strong class="tabular">' + en.effectiveHours.toFixed(2) + 'h</strong>') +
        '</td>' +
        '<td>' +
          (isManager
            ? '<input type="text" class="input wf-ov-note" data-idx="' + idx + '" value="' + escHtml(ovNote) + '" placeholder="Optional correction reason..." />'
            : '<span style="font-size:11.5px; color:var(--text-muted);">' + escHtml(ovNote || en.approvalStatus) + '</span>') +
        '</td>' +
      '</tr>';
    }).join('');

    Solari.UI.openModal(
      'Review Hours · ' + workflowName + ' (' + clientName + ' · ' + invData.monthLabel + ')',
      '<div style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:12.5px;">' +
          '<div><strong>Coverage:</strong> ' + escHtml(invData.coverageRangeLabel) + ' · Rate: <strong>$' + Number(wf.rate || 0).toFixed(2) + '/hr</strong></div>' +
          '<div class="tabular">Total Reviewed Hours: <strong id="wf-rev-total-hrs">' + wf.totalActualHours.toFixed(2) + 'h</strong> (<strong id="wf-rev-total-usd">$' + (wf.totalActualHours * Number(wf.rate || 0)).toFixed(2) + '</strong>)</div>' +
        '</div>' +
        (curWfRev && curWfRev.status === 'Approved'
          ? '<div style="padding:7px 10px; border-radius:6px; background:var(--emerald-soft); border:1px solid var(--emerald-border); color:#065f46; font-size:12px;">✓ Currently marked <strong>Approved</strong> by ' + escHtml(curWfRev.reviewedBy || 'Manager') + '</div>'
          : '') +
        '<div class="table-wrap" style="max-height:360px; overflow-y:auto;">' +
          '<table>' +
            '<thead><tr><th>Employee</th><th>Date</th><th>Timesheet Window</th><th class="tabular">Logged Hrs</th><th class="tabular">' + (isManager ? 'Manager Override Hrs' : 'Billable Hrs') + '</th><th>Correction Note</th></tr></thead>' +
            '<tbody id="wf-rev-tbody">' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="modal-actions" style="justify-content:space-between; align-items:center;">' +
          '<span style="font-size:11.5px; color:var(--text-muted);">' + (isManager ? 'Edit any Manager Override cell that needs correction, then click Review Complete.' : 'Manager+ role required to override hours or complete review.') + '</span>' +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="btn btn-secondary" id="wf-rev-close">Close</button>' +
            (isManager ? '<button type="button" class="btn btn-emerald" id="wf-review-complete-btn">✓ Review Complete</button>' : '') +
          '</div>' +
        '</div>' +
      '</div>'
    );

    var recomputePreview = function () {
      var sumHrs = 0;
      var sumUsd = 0;
      document.querySelectorAll('#wf-rev-tbody tr[data-shift-id]').forEach(function (tr) {
        var inp = tr.querySelector('.wf-ov-hrs');
        var h = inp ? Number(inp.value) : Number(tr.dataset.origHrs || 0);
        if (!isFinite(h) || h < 0) h = 0;
        sumHrs += h;
        sumUsd += h * (Number(tr.dataset.rate) || 0);
      });
      var hEl = document.getElementById('wf-rev-total-hrs');
      var uEl = document.getElementById('wf-rev-total-usd');
      if (hEl) hEl.textContent = sumHrs.toFixed(2) + 'h';
      if (uEl) uEl.textContent = '$' + sumUsd.toFixed(2);
      return sumHrs;
    };

    document.querySelectorAll('#wf-rev-tbody .wf-ov-hrs').forEach(function (inp) {
      inp.addEventListener('input', recomputePreview);
    });
    document.getElementById('wf-rev-close').addEventListener('click', Solari.UI.closeModal);

    var completeBtn = document.getElementById('wf-review-complete-btn');
    if (completeBtn) {
      completeBtn.addEventListener('click', function () {
        var rows = document.querySelectorAll('#wf-rev-tbody tr[data-shift-id]');
        var overrideCount = 0;
        rows.forEach(function (tr) {
          var shiftId = tr.dataset.shiftId;
          var orig = Number(tr.dataset.origHrs || 0);
          var hrsInp = tr.querySelector('.wf-ov-hrs');
          var noteInp = tr.querySelector('.wf-ov-note');
          var nextHrs = hrsInp ? Number(hrsInp.value) : orig;
          var noteTxt = noteInp ? noteInp.value.trim() : '';
          var existingOv = (entries.find(function (x) { return x.shiftId === shiftId; }) || {}).overrideRecord;
          if (isFinite(nextHrs) && nextHrs >= 0 && (Math.abs(nextHrs - orig) > 0.005 || noteTxt || existingOv)) {
            Solari.Store.overrideShiftWorkflowHours(shiftId, workflowName, nextHrs, noteTxt);
            overrideCount++;
          }
        });
        var finalTotalHrs = recomputePreview();
        var prevReviews = (appRec && appRec.workflowReviews) || {};
        var allDone = (invData.workflows || []).every(function (w) {
          return w.name === workflowName || (prevReviews[w.name] && prevReviews[w.name].status === 'Approved');
        });
        var res = Solari.Store.completeInvoiceWorkflowReview(monthKey, clientName, workflowName, {
          totalHours: finalTotalHrs,
          allWorkflowsApproved: allDone
        });
        Solari.UI.closeModal();
        Solari.UI.showToast(res.ok
          ? ('Review Complete: "' + workflowName + '" marked Approved' + (overrideCount ? (' (' + overrideCount + ' override saved)') : '') + '.')
          : res.error);
      });
    }
  }

  function openAdvanceInvoiceModal(monthKey, clientName) {
    var state = Solari.Store.getState();
    var invData = Solari.Views.Clients.computeMonthlyInvoiceData(state, monthKey, clientName);
    var meta = invData.invoiceMeta || {};
    var esc = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var linesHtml = (invData.advanceLines || []).map(function (ln, idx) {
      return '<tr data-adv-line="' + idx + '">' +
        '<td><input class="input adv-ln-name" type="text" value="' + esc(ln.name) + '" style="min-width:150px;" /></td>' +
        '<td><input class="input tabular adv-ln-fte" type="number" min="0" step="1" value="' + esc(ln.ftes) + '" style="width:65px;" /></td>' +
        '<td><input class="input tabular adv-ln-reg" type="number" step="0.5" value="' + esc(ln.regularHours) + '" style="width:85px;" /></td>' +
        '<td><input class="input tabular adv-ln-ot" type="number" min="0" step="0.5" value="' + esc(ln.otHours || 0) + '" style="width:65px;" /></td>' +
        '<td><input class="input tabular adv-ln-rate" type="number" min="0" step="0.01" value="' + esc(Number(ln.rate || 0).toFixed(2)) + '" style="width:75px;" /></td>' +
        '<td><button type="button" class="btn-ghost btn-xs danger-text adv-ln-del">×</button></td>' +
      '</tr>';
    }).join('');

    Solari.UI.openModal(
      'Configure Advance Invoice · ' + esc(clientName) + ' (' + esc(invData.monthLabel) + ')',
      '<form id="form-adv-invoice" style="display:flex; flex-direction:column; gap:10px; max-height:76vh; overflow-y:auto;">' +
        '<div style="padding:8px 10px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:12px;">' +
          'Month-ahead contracted billing (<strong>40h/agent/wk × ' + invData.weekdaysInMonth + ' weekdays = ' + (invData.weekdaysInMonth * 8) + 'h/FTE</strong>, Net 30). ' +
          (invData.adjustmentSource === 'saved'
            ? 'Prior-month adjustments are managed item-by-item in the <strong>Project Adjustments &amp; Prior-Month True-Up</strong> panel on the Billables page.'
            : 'Positive prior-month variance bills Additional Hours; negative variance deducts as Project Credit.') +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="adv-inv-num">Invoice #</label><input id="adv-inv-num" class="input tabular" type="text" value="' + esc(meta.invoiceNumber) + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="adv-inv-date">Invoice Date</label><input id="adv-inv-date" class="input tabular" type="date" value="' + esc(meta.invoiceDate) + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="adv-due-date">Payment Due (Net 30)</label><input id="adv-due-date" class="input tabular" type="date" value="' + esc(meta.paymentDueDate) + '" required /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="adv-terms">Payment Terms</label><input id="adv-terms" class="input" type="text" value="' + esc(meta.terms) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="adv-company">Bill To Company</label><input id="adv-company" class="input" type="text" value="' + esc(meta.billToCompany) + '" /></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label" for="adv-attn">Attention</label><input id="adv-attn" class="input" type="text" value="' + esc(meta.attention) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="adv-email">Billing Email</label><input id="adv-email" class="input" type="email" value="' + esc(meta.billingEmail) + '" /></div>' +
        '</div>' +
        '<div class="form-group"><label class="form-label" for="adv-addr">Client Address</label><input id="adv-addr" class="input" type="text" value="' + esc(meta.address) + '" /></div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="adv-cred-hrs">Project Credit Hrs (Negative = Deduct)</label><input id="adv-cred-hrs" class="input tabular" type="number" step="0.5" value="' + esc(invData.appliedCreditHours) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="adv-cred-rate">Credit Rate ($/hr)</label><input id="adv-cred-rate" class="input tabular" type="number" min="0" step="0.01" value="' + esc(Number(invData.appliedCreditRate || 7).toFixed(2)) + '" /></div>' +
          '<div class="form-group"><label class="form-label" for="adv-cred-note">Credit Note</label><input id="adv-cred-note" class="input" type="text" value="' + esc(meta.projectCreditNote) + '" /></div>' +
        '</div>' +
        '<div>' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">' +
            '<label class="form-label" style="margin:0;">Projected Staffing Breakdown (40h/agent/wk)</label>' +
            '<div style="display:flex; gap:6px;">' +
              '<button type="button" class="btn btn-secondary btn-xs" id="adv-autofill-40h">Auto-Calc FTE × ' + (invData.weekdaysInMonth * 8) + 'h</button>' +
              '<button type="button" class="btn btn-secondary btn-xs" id="adv-add-line">+ Add Row</button>' +
            '</div>' +
          '</div>' +
          '<div class="table-wrap"><table><thead><tr><th>Service Description</th><th>FTE</th><th>Reg Hrs</th><th>OT Hrs</th><th>Rate</th><th></th></tr></thead><tbody id="adv-lines-tbody">' + linesHtml + '</tbody></table></div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="adv-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-primary">Save Advance Invoice</button>' +
        '</div>' +
      '</form>'
    );

    var invDateEl = document.getElementById('adv-inv-date');
    var dueDateEl = document.getElementById('adv-due-date');
    if (invDateEl && dueDateEl) {
      invDateEl.addEventListener('change', function () {
        var pts = String(invDateEl.value || '').split('-').map(Number);
        if (pts.length === 3 && pts[0]) {
          var d = new Date(Date.UTC(pts[0], pts[1] - 1, pts[2] + 30, 12, 0, 0));
          dueDateEl.value = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
        }
      });
    }

    var tbodyEl = document.getElementById('adv-lines-tbody');
    tbodyEl.addEventListener('click', function (ev) {
      if (ev.target && ev.target.classList.contains('adv-ln-del')) {
        var tr = ev.target.closest('tr');
        if (tr) tr.parentNode.removeChild(tr);
      }
    });
    document.getElementById('adv-add-line').addEventListener('click', function () {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td><input class="input adv-ln-name" type="text" placeholder="Workflow / Role" style="min-width:150px;" /></td>' +
        '<td><input class="input tabular adv-ln-fte" type="number" min="0" step="1" value="1" style="width:65px;" /></td>' +
        '<td><input class="input tabular adv-ln-reg" type="number" step="0.5" value="' + (invData.weekdaysInMonth * 8) + '" style="width:85px;" /></td>' +
        '<td><input class="input tabular adv-ln-ot" type="number" min="0" step="0.5" value="0" style="width:65px;" /></td>' +
        '<td><input class="input tabular adv-ln-rate" type="number" min="0" step="0.01" value="7.00" style="width:75px;" /></td>' +
        '<td><button type="button" class="btn-ghost btn-xs danger-text adv-ln-del">×</button></td>';
      tbodyEl.appendChild(tr);
    });
    document.getElementById('adv-autofill-40h').addEventListener('click', function () {
      tbodyEl.querySelectorAll('tr').forEach(function (tr) {
        var fteVal = Math.max(0, Number((tr.querySelector('.adv-ln-fte') || {}).value) || 0);
        var regEl = tr.querySelector('.adv-ln-reg');
        if (regEl) regEl.value = String(fteVal * invData.weekdaysInMonth * 8);
      });
    });
    document.getElementById('adv-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-adv-invoice').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var staffLines = [];
      tbodyEl.querySelectorAll('tr').forEach(function (tr) {
        var nm = (tr.querySelector('.adv-ln-name') || {}).value || '';
        if (!nm.trim()) return;
        staffLines.push({
          name: nm.trim(),
          ftes: Math.max(0, Number((tr.querySelector('.adv-ln-fte') || {}).value) || 0),
          regularHours: Number((tr.querySelector('.adv-ln-reg') || {}).value) || 0,
          otHours: Math.max(0, Number((tr.querySelector('.adv-ln-ot') || {}).value) || 0),
          rate: Math.max(0, Number((tr.querySelector('.adv-ln-rate') || {}).value) || 0)
        });
      });
      var res = Solari.Store.saveAdvanceInvoiceConfig(monthKey, clientName, {
        invoiceNumber: document.getElementById('adv-inv-num').value,
        invoiceDate: document.getElementById('adv-inv-date').value,
        paymentDueDate: document.getElementById('adv-due-date').value,
        terms: document.getElementById('adv-terms').value,
        billToCompany: document.getElementById('adv-company').value,
        attention: document.getElementById('adv-attn').value,
        billingEmail: document.getElementById('adv-email').value,
        address: document.getElementById('adv-addr').value,
        projectCreditHours: Number(document.getElementById('adv-cred-hrs').value) || 0,
        projectCreditRate: Number(document.getElementById('adv-cred-rate').value) || 7.00,
        projectCreditNote: document.getElementById('adv-cred-note').value,
        staffLines: staffLines
      });
      Solari.UI.closeModal();
      Solari.UI.showToast(res.ok ? ('Saved Advance Invoice ' + document.getElementById('adv-inv-num').value + '.') : res.error);
    });
  }

  function buildBillablesInvoiceHtml(monthKey, clientName) {
    var state = Solari.Store.getState();
    var invData = Solari.Views.Clients.computeMonthlyInvoiceData(state, monthKey, clientName);
    var meta = invData.invoiceMeta || {};
    var rem = meta.remittance || {};
    var esc = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var toUsSlash = function (dk) {
      var pts = String(dk || '').split('-');
      return pts.length === 3 ? (pts[1] + '/' + pts[2] + '/' + pts[0]) : dk;
    };
    var fmtAcctAmt = function (n) {
      var val = Number(n || 0);
      if (val < -0.004) {
        return '(' + Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')';
      }
      return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };

    var staffRowsHtml = (invData.advanceLines || []).map(function (ln) {
      return '<tr>' +
        '<td>' + esc(ln.name) + '</td>' +
        '<td class="cen tabular">' + esc(ln.ftes) + '</td>' +
        '<td class="cen tabular">' + Number(ln.regularHours || 0).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '</td>' +
        '<td class="cen tabular">' + Number(ln.otHours || 0) + '</td>' +
        '<td class="cen tabular">$' + Number(ln.rate || 0).toFixed(2) + '</td>' +
        '<td class="amt-cell tabular"><div class="acct"><span>$</span><strong>' + esc(fmtAcctAmt(ln.amountUsd)) + '</strong></div></td>' +
      '</tr>';
    }).join('');

    var creditRowHtml = (invData.priorMonthAdjustments || []).filter(function (adj) {
      return Math.abs(adj.hoursDiff) > 0.001;
    }).map(function (adj) {
      var isPos = adj.hoursDiff > 0;
      var label = isPos
        ? ('Prior-Month Adjustment — ' + adj.serviceDescription + ' (Additional Hours)')
        : ('Project Credit — ' + adj.serviceDescription);
      var clrStyle = isPos ? 'color:#047857;' : 'color:#b91c1c;';
      var hrsTxt = (isPos ? '+' : '') + Number(adj.hoursDiff || 0).toFixed(2);
      return '<tr>' +
        '<td>' + esc(label) + '</td>' +
        '<td class="cen">—</td>' +
        '<td class="cen tabular" style="' + clrStyle + 'font-weight:700;">' + esc(hrsTxt) + '</td>' +
        '<td class="cen tabular">0</td>' +
        '<td class="cen tabular">$' + Number(adj.rate || 0).toFixed(2) + '</td>' +
        '<td class="amt-cell tabular" style="' + clrStyle + '"><div class="acct"><span>$</span><strong>' + esc(fmtAcctAmt(adj.amountUsd)) + '</strong></div></td>' +
      '</tr>';
    }).join('');

    var weekHeaderPdf = function (wk) {
      var wl = (invData.weekLabels && invData.weekLabels[wk]) || { short: wk };
      return '<th class="num">Wk ' + esc(wl.short) + '</th>';
    };

    var weekTotals = {};
    invData.weeks.forEach(function (wk) { weekTotals[wk] = 0; });
    var totalPdfFtes = 0;
    var pivotRows = invData.workflows.map(function (wf) {
      totalPdfFtes += Number(wf.fteCount || 0);
      var cells = invData.weeks.map(function (wk) {
        var h = wf.weeks[wk] || 0;
        weekTotals[wk] += h;
        return '<td class="num tabular">' + h.toFixed(2) + '</td>';
      }).join('');
      return '<tr><td><strong>' + esc(wf.name) + '</strong></td>' +
        '<td class="cen tabular">' + esc(wf.fteCount || 0) + '</td>' +
        cells +
        '<td class="num tabular">' + Number(wf.totalRegularHours || 0).toFixed(2) + '</td>' +
        '<td class="num tabular">' + Number(wf.totalOtHours || 0).toFixed(2) + '</td>' +
        '<td class="num tabular"><strong>' + wf.totalAuthorizedHours.toFixed(2) + '</strong></td>' +
        '<td class="num tabular">$' + Number(wf.amountUsd || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</td></tr>';
    }).join('');
    var pivotFoot = invData.workflows.length
      ? '<tr style="background:#f1f5f9;font-weight:700;"><td>TOTAL</td><td class="cen tabular">' + totalPdfFtes + '</td>' +
          invData.weeks.map(function (wk) { return '<td class="num tabular">' + weekTotals[wk].toFixed(2) + '</td>'; }).join('') +
          '<td class="num tabular">' + Number(invData.totalRegularHours || 0).toFixed(2) + '</td>' +
          '<td class="num tabular">' + Number(invData.totalOtHours || 0).toFixed(2) + '</td>' +
          '<td class="num tabular">' + Number(invData.totalAuthorizedHours || 0).toFixed(2) + '</td>' +
          '<td class="num tabular">$' + Number(invData.actualInvoiceUsd || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</td></tr>'
      : '';

    var adjPdfRows = (invData.priorMonthAdjustments || []).map(function (adj) {
      var clrStyle = adj.hoursDiff > 0.001 ? 'color:#047857;' : (adj.hoursDiff < -0.001 ? 'color:#b91c1c;' : '');
      return '<tr>' +
        '<td>' + esc(adj.serviceDescription) + (adj.note ? (' <span style="color:#64748b;font-size:9.5px;">(' + esc(adj.note) + ')</span>') : '') + '</td>' +
        '<td class="num tabular">' + Number(adj.priorBilledHours || 0).toFixed(2) + '</td>' +
        '<td class="num tabular">' + Number(adj.priorActualHours || 0).toFixed(2) + '</td>' +
        '<td class="num tabular" style="' + clrStyle + 'font-weight:700;">' + (adj.hoursDiff > 0 ? '+' : '') + Number(adj.hoursDiff || 0).toFixed(2) + '</td>' +
        '<td class="num tabular">$' + Number(adj.rate || 0).toFixed(2) + '</td>' +
        '<td class="num tabular" style="' + clrStyle + 'font-weight:700;">$' + esc(fmtAcctAmt(adj.amountUsd)) + '</td>' +
      '</tr>';
    }).join('');

    var agentColSpan = 5 + invData.weeks.length;
    var agentPdfRows = (invData.agentWorkflowGroups || []).map(function (grp) {
      var hdr = '<tr style="background:#eef2f7;"><td colspan="' + agentColSpan + '"><strong>' + esc(grp.workflow) + '</strong> (' + grp.fteCount + ' FTE · $' + Number(grp.rate || 0).toFixed(2) + '/hr)</td></tr>';
      var ags = (grp.agents || []).map(function (ag) {
        return '<tr><td style="padding-left:18px;">' + esc(ag.name) + '</td>' +
          invData.weeks.map(function (wk) { return '<td class="num tabular">' + ((ag.weeks[wk] || 0) > 0.001 ? (ag.weeks[wk] || 0).toFixed(2) : '—') + '</td>'; }).join('') +
          '<td class="num tabular">' + ag.regHrs.toFixed(2) + '</td>' +
          '<td class="num tabular">' + ag.otHrs.toFixed(2) + '</td>' +
          '<td class="num tabular"><strong>' + ag.totalHrs.toFixed(2) + '</strong></td>' +
          '<td class="num tabular">$' + Number(ag.amountUsd || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</td></tr>';
      }).join('');
      var sub = '<tr style="background:#f8fafc;font-weight:700;"><td style="padding-left:18px;">Subtotal · ' + esc(grp.workflow) + '</td>' +
        invData.weeks.map(function (wk) { return '<td class="num tabular">' + (grp.weeks[wk] || 0).toFixed(2) + '</td>'; }).join('') +
        '<td class="num tabular">' + grp.regHrs.toFixed(2) + '</td>' +
        '<td class="num tabular">' + grp.otHrs.toFixed(2) + '</td>' +
        '<td class="num tabular">' + grp.totalHrs.toFixed(2) + '</td>' +
        '<td class="num tabular">$' + Number(grp.amountUsd || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</td></tr>';
      return hdr + ags + sub;
    }).join('');

    var netHrsRounded = Math.round(invData.netBilledHours).toLocaleString('en-US');
    var advRegNum = Number(invData.advanceRegularHours || 0);
    var advOtNum = Number(invData.advanceOtHours || 0);
    var netAdjTag = Math.abs(invData.appliedAdjustmentHours || 0) > 0.001
      ? (' | Adj: ' + (invData.appliedAdjustmentHours > 0 ? '+' : '') + Number(invData.appliedAdjustmentHours).toFixed(1) + 'h')
      : '';
    var billingPeriodStr = toUsSlash(invData.coverageStart) + ' - ' + toUsSlash(invData.coverageEnd);
    var invDateSlash = toUsSlash(meta.invoiceDate);
    var dueDateSlash = toUsSlash(meta.paymentDueDate);
    var totalAmtStr = fmtAcctAmt(invData.totalAdvanceInvoiceUsd);

    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      '<title>Solari Staffing - INV ' + esc(meta.invoiceNumber) + '</title>' +
      '<style>' +
        '@page { size: letter landscape; margin: 0.45in; }' +
        '* { box-sizing: border-box; }' +
        'body { font-family: Arial, "Helvetica Neue", Helvetica, sans-serif; color:#111827; margin:0; padding:18px; background:#f1f5f9; font-size:10.5px; line-height:1.38; -webkit-print-color-adjust: exact; print-color-adjust: exact; }' +
        '.toolbar { max-width:980px; margin:0 auto 12px; display:flex; justify-content:space-between; align-items:center; background:#fff; border:1px solid #cbd5e1; border-radius:8px; padding:10px 14px; gap:10px; flex-wrap:wrap; }' +
        '.btn { padding:7px 14px; border-radius:6px; border:1px solid #cbd5e1; background:#fff; cursor:pointer; font-weight:600; font-size:12px; }' +
        '.btn-primary { background:#1b365d; color:#fff; border-color:#1b365d; }' +
        '.page-sheet { max-width:980px; margin:0 auto 18px; background:#fff; padding:26px 34px 28px; box-shadow:0 4px 18px rgba(15,23,42,0.08); }' +
        '.page-break { page-break-before: always; }' +
        '.sender-block { margin-bottom:14px; }' +
        '.sender-name { font-size:12px; font-weight:700; color:#1b365d; letter-spacing:0.02em; margin:0 0 2px; }' +
        '.sender-line { font-size:10.5px; color:#64748b; line-height:1.35; }' +
        '.sec-title { font-size:11px; font-weight:700; color:#1b365d; letter-spacing:0.02em; text-transform:uppercase; margin:0 0 4px; }' +
        '.inv-top-row { display:grid; grid-template-columns:1.1fr 0.9fr 1.55fr; gap:16px; align-items:start; margin-bottom:14px; }' +
        '.kv-grid { display:grid; grid-template-columns:138px 1fr; gap:2px 10px; align-items:baseline; }' +
        '.kv-mid { display:grid; grid-template-columns:138px 1fr; gap:2px 10px; align-items:baseline; }' +
        '.kv-bill { display:grid; grid-template-columns:138px 1fr; gap:2px 10px; align-items:baseline; margin-bottom:16px; }' +
        '.kv-remit { display:grid; grid-template-columns:195px 1fr; gap:2px 12px; align-items:baseline; margin-bottom:18px; }' +
        '.kv-lbl { text-align:right; font-weight:700; color:#1f2937; font-size:10.5px; }' +
        '.kv-val { text-align:left; color:#111827; font-size:10.5px; }' +
        '.kpi-panel { border:1px solid #cbd5e1; background:#f4f7fb; display:grid; grid-template-columns:1.1fr 0.95fr 1fr; }' +
        '.kpi-cell { padding:4px 8px; text-align:center; }' +
        '.kpi-head { font-size:10px; font-weight:700; color:#1b365d; margin-bottom:2px; }' +
        '.kpi-num { font-size:12px; font-weight:700; color:#111827; margin-bottom:2px; font-variant-numeric:tabular-nums; }' +
        '.kpi-sub { font-size:9.5px; font-style:italic; color:#64748b; }' +
        'table.staff-tbl { width:100%; border-collapse:collapse; margin-bottom:12px; font-size:10px; border-bottom:1.5px solid #1b365d; }' +
        'table.staff-tbl th { background:#1b365d; color:#fff; padding:4px 7px; font-size:9.5px; font-weight:700; text-align:center; }' +
        'table.staff-tbl th:first-child { text-align:left; width:28%; }' +
        'table.staff-tbl td { padding:4px 7px; border-bottom:1px solid #cbd5e1; color:#111827; }' +
        '.cen { text-align:center; }' +
        '.num { text-align:right; }' +
        '.amt-cell { width:17%; }' +
        '.acct { display:flex; justify-content:space-between; align-items:center; width:100%; font-variant-numeric:tabular-nums; }' +
        '.totals-row-wrap { display:grid; grid-template-columns:1fr 30%; align-items:start; margin-bottom:16px; }' +
        'table.totals-tbl { width:100%; border-collapse:collapse; font-size:10.5px; border:1px solid #cbd5e1; }' +
        'table.totals-tbl td { padding:4px 8px; border-bottom:1px solid #e2e8f0; }' +
        'table.totals-tbl td.t-lbl { text-align:right; width:44%; font-weight:700; color:#334155; }' +
        'table.totals-tbl tr.tax-row td.t-lbl { font-weight:400; color:#475569; }' +
        'table.totals-tbl tr.grand-row td { background:#1b365d; color:#fff; font-weight:700; border-bottom:none; }' +
        'table.totals-tbl tr.grand-row td.t-lbl { color:#fff; }' +
        '.notes-bar { border-top:1px solid #cbd5e1; border-bottom:1px solid #cbd5e1; border-left:2px solid #64748b; background:#f8fafc; padding:4px 8px; font-size:10px; font-style:italic; color:#475569; }' +
        '.notes-bar strong { font-style:normal; color:#334155; }' +
        '.tabular { font-variant-numeric:tabular-nums; }' +
        'body.hide-recon .page-break { display:none; }' +
        '@media print { body{background:#fff;padding:0;} .toolbar{display:none!important;} .page-sheet{box-shadow:none;padding:0;margin:0;max-width:none;} body.hide-recon .page-break{display:none!important;} }' +
      '</style></head><body>' +
      '<div class="toolbar">' +
        '<div><strong>SOLARI STAFFING ERP · Invoice ' + esc(meta.invoiceNumber) + ' (' + esc(invData.monthLabel) + ')</strong></div>' +
        '<div style="display:flex;gap:10px;align-items:center;">' +
          '<label style="font-size:12px;display:inline-flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" checked onchange="document.body.classList.toggle(\'hide-recon\', !this.checked)" /> Include Monthly &amp; Per-Agent Weekly Breakdown Appendix (Page 2)</label>' +
          '<button class="btn btn-primary" onclick="window.print()">Print / Save Formal PDF</button>' +
          '<button class="btn" onclick="window.close()">Close</button>' +
        '</div>' +
      '</div>' +

      '<div class="page-sheet">' +
        '<div class="sender-block">' +
          '<div class="sender-name">SOLARI STAFFING</div>' +
          '<div class="sender-line">Philippines<br/>5000<br/>daryl@solaristaffing.com</div>' +
        '</div>' +

        '<div class="sec-title">INVOICE</div>' +
        '<div class="inv-top-row">' +
          '<div class="kv-grid">' +
            '<span class="kv-lbl">Invoice Number:</span><span class="kv-val tabular">' + esc(meta.invoiceNumber) + '</span>' +
            '<span class="kv-lbl">Invoice Date:</span><span class="kv-val tabular">' + esc(invDateSlash) + '</span>' +
            '<span class="kv-lbl">Billing Period:</span><span class="kv-val tabular">' + esc(billingPeriodStr) + '</span>' +
          '</div>' +
          '<div class="kv-mid">' +
            '<span class="kv-lbl">Payment Due Date:</span><span class="kv-val tabular">' + esc(dueDateSlash) + '</span>' +
          '</div>' +
          '<div class="kpi-panel">' +
            '<div class="kpi-cell"><div class="kpi-head">Total Billable Hours</div><div class="kpi-num">' + esc(netHrsRounded) + '</div><div class="kpi-sub">Reg: ' + esc(advRegNum.toFixed(1)) + 'h | OT: ' + esc(advOtNum.toFixed(1)) + 'h' + esc(netAdjTag) + '</div></div>' +
            '<div class="kpi-cell"><div class="kpi-head">Active Placements</div><div class="kpi-num">' + esc(invData.totalActivePlacements) + '</div><div class="kpi-sub">Assigned Personnel</div></div>' +
            '<div class="kpi-cell"><div class="kpi-head">Total Amount Due</div><div class="kpi-num"><div class="acct"><span>$</span><strong>' + esc(totalAmtStr) + '</strong></div></div><div class="kpi-sub">Due ' + esc(meta.paymentDueDate) + '</div></div>' +
          '</div>' +
        '</div>' +

        '<div class="sec-title">BILL TO:</div>' +
        '<div class="kv-bill">' +
          '<span class="kv-lbl">Client Company:</span><span class="kv-val">' + esc(meta.billToCompany || clientName) + '</span>' +
          '<span class="kv-lbl">Attention:</span><span class="kv-val">' + esc(meta.attention) + '</span>' +
          '<span class="kv-lbl">Address:</span><span class="kv-val">' + esc(meta.address) + '</span>' +
          '<span class="kv-lbl">Email:</span><span class="kv-val">' + esc(meta.billingEmail || '—') + '</span>' +
        '</div>' +

        '<div class="sec-title">STAFFING BREAKDOWN</div>' +
        '<table class="staff-tbl">' +
          '<thead><tr><th>Project/Dept</th><th>FTE</th><th>Regular Hours</th><th>Overtime Hours</th><th>Rate</th><th>Total</th></tr></thead>' +
          '<tbody>' + (staffRowsHtml || '<tr><td colspan="6">No staffing lines configured.</td></tr>') + creditRowHtml + '</tbody>' +
        '</table>' +

        '<div class="totals-row-wrap">' +
          '<div class="sec-title" style="padding-top:2px;">TOTALS &amp; SUMMARY</div>' +
          '<table class="totals-tbl">' +
            '<tbody>' +
              '<tr><td class="t-lbl">Subtotal:</td><td><div class="acct"><span>$</span><strong>' + esc(totalAmtStr) + '</strong></div></td></tr>' +
              '<tr class="tax-row"><td class="t-lbl">Tax / Surcharge:</td><td><div class="acct"><span>$</span><span>-</span></div></td></tr>' +
              '<tr class="grand-row"><td class="t-lbl">Total Due:</td><td><div class="acct"><span>$</span><strong>' + esc(totalAmtStr) + '</strong></div></td></tr>' +
            '</tbody>' +
          '</table>' +
        '</div>' +

        '<div class="sec-title">REMITTANCE &amp; BANK DETAILS</div>' +
        '<div class="kv-remit">' +
          '<span class="kv-lbl">Beneficiary Name:</span><span class="kv-val">' + esc(rem.beneficiary || 'SOLARI CALL CENTER MANAGEMENT SERVICES') + '</span>' +
          '<span class="kv-lbl">Bank Address:</span><span class="kv-val">' + esc(rem.bank || 'Wise US Inc, 108 W 13th St, Wilmington, DE, 19801, United States') + '</span>' +
          '<span class="kv-lbl">Account Number:</span><span class="kv-val tabular">' + esc(rem.account || '696207549721961') + '</span>' +
          '<span class="kv-lbl">Routing / ABA (ACH):</span><span class="kv-val tabular">' + esc(rem.routingAch || rem.routing || '84009519') + '</span>' +
          '<span class="kv-lbl">Routing / ABA (Wire):</span><span class="kv-val tabular">' + esc(rem.routingWire || rem.routing || '84009519') + '</span>' +
          '<span class="kv-lbl">SWIFT / BIC:</span><span class="kv-val tabular">' + esc(rem.swift || 'TRWIUS35XXX') + '</span>' +
          '<span class="kv-lbl">Payment Memo / Reference:</span><span class="kv-val tabular">' + esc(meta.invoiceNumber) + '</span>' +
        '</div>' +

        '<div class="notes-bar"><strong>Notes / Remittance Instructions:</strong> Please send payment confirmations to ' + esc(rem.confirmEmail || 'daryl@solaristaffing.com') + '</div>' +
      '</div>' +

      '<div class="page-sheet page-break">' +
        '<div class="sec-title" style="margin-bottom:8px;">Monthly Breakdown &amp; Reconciliation Appendix · ' + esc(invData.monthLabel) + ' (Calendar Month ' + esc(billingPeriodStr) + ' · Monday Week Start)</div>' +
        '<div class="kpi-panel" style="margin-bottom:14px;">' +
          '<div class="kpi-cell"><div class="kpi-head">Invoiced Projected Hours</div><div class="kpi-num">' + invData.invoicedProjectedHours.toFixed(1) + 'h</div><div class="kpi-sub">Reg: ' + advRegNum.toFixed(1) + 'h | OT: ' + advOtNum.toFixed(1) + 'h</div></div>' +
          '<div class="kpi-cell"><div class="kpi-head">Actual Authorized Hours</div><div class="kpi-num">' + Number(invData.totalAuthorizedHours || 0).toFixed(2) + 'h</div><div class="kpi-sub">Reg: ' + Number(invData.totalRegularHours || 0).toFixed(2) + 'h | OT: ' + Number(invData.totalOtHours || 0).toFixed(2) + 'h</div></div>' +
          '<div class="kpi-cell"><div class="kpi-head">Net Adjustment for Next Billing (' + esc(invData.nextMonthKey) + ')</div><div class="kpi-num">' + (invData.nextMonthAdjustmentHours > 0 ? '+' : '') + Number(invData.nextMonthAdjustmentHours || 0).toFixed(2) + 'h</div><div class="kpi-sub">Value: $' + esc(fmtAcctAmt(invData.nextMonthAdjustmentUsd || 0)) + '</div></div>' +
        '</div>' +

        (adjPdfRows
          ? '<div class="sec-title" style="margin-top:8px;">Project Adjustments &amp; Prior-Month True-Up (' + esc(invData.prevMonthKey) + ' Billed vs. Actual)</div>' +
            '<table class="staff-tbl"><thead><tr><th>Workflow / Service Description</th><th class="num">Last Mo Billed Hrs</th><th class="num">Actual Hrs</th><th class="num">Hours Diff</th><th class="num">Rate</th><th class="num">Adjustment USD</th></tr></thead><tbody>' + adjPdfRows + '</tbody></table>'
          : '') +

        '<div class="sec-title" style="margin-top:10px;">Monthly Workflow Summary (Segregated per Workflow)</div>' +
        (pivotRows
          ? '<table class="staff-tbl"><thead><tr><th>Service Description</th><th>FTE</th>' + invData.weeks.map(weekHeaderPdf).join('') + '<th class="num">Regular Hrs</th><th class="num">OT Hrs</th><th class="num">Total Billable Hrs</th><th class="num">Actual USD</th></tr></thead><tbody>' + pivotRows + pivotFoot + '</tbody></table>'
          : '<div style="padding:10px;border:1px solid #cbd5e1;color:#475569;margin-bottom:12px;">No billable hours recorded for ' + esc(invData.monthLabel) + ' yet.</div>') +

        (agentPdfRows
          ? '<div class="sec-title" style="margin-top:10px;">Per-Agent Weekly Breakdown (Segregated per Workflow · Monday Week Start)</div>' +
            '<table class="staff-tbl"><thead><tr><th>Workflow / Agent</th>' + invData.weeks.map(weekHeaderPdf).join('') + '<th class="num">Regular Hrs</th><th class="num">OT Hrs</th><th class="num">Total Billable Hrs</th><th class="num">Total USD</th></tr></thead><tbody>' + agentPdfRows + '</tbody></table>'
          : '') +
      '</div>' +
      '</body></html>';
  }

  function openBillablesInvoiceWindow(monthKey, clientName) {
    var invHtml = buildBillablesInvoiceHtml(monthKey, clientName);
    var invWin = null;
    try {
      invWin = global.open('', 'SolariInvoice_' + monthKey + '_' + clientName.replace(/\W+/g, ''), 'width=980,height=920,resizable=yes,scrollbars=yes');
    } catch (e) {
      invWin = null;
    }
    if (invWin && !invWin.closed && invWin.document) {
      invWin.document.open();
      invWin.document.write(invHtml);
      invWin.document.close();
      if (invWin.focus) invWin.focus();
      return true;
    }
    global.print();
    return false;
  }

  function recomputeBillablesAdjTotals() {
    var tbody = document.getElementById('bill-adj-tbody');
    if (!tbody) return;
    var totBilled = 0;
    var totActual = 0;
    var totDiff = 0;
    var totUsd = 0;
    var fmtMoney = function (n) {
      if (n < -0.004) {
        return '$ (' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')';
      }
      return (n > 0.004 ? '+' : '') + '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    };
    tbody.querySelectorAll('tr[data-adj-id]').forEach(function (tr) {
      var billed = Number((tr.querySelector('.bill-adj-billed') || {}).value) || 0;
      var actual = Number((tr.querySelector('.bill-adj-actual') || {}).value) || 0;
      var rate = Math.max(0, Number((tr.querySelector('.bill-adj-rate') || {}).value) || 0);
      var diff = Math.round((actual - billed) * 100) / 100;
      var usd = Math.round(diff * rate * 100) / 100;
      totBilled += billed;
      totActual += actual;
      totDiff += diff;
      totUsd += usd;
      var clr = diff > 0.001 ? '#047857' : (diff < -0.001 ? '#b91c1c' : 'var(--text-muted)');
      var diffEl = tr.querySelector('.bill-adj-diff');
      var amtEl = tr.querySelector('.bill-adj-amt');
      if (diffEl) {
        diffEl.textContent = (diff > 0 ? '+' : '') + diff.toFixed(2) + 'h';
        diffEl.style.color = clr;
      }
      if (amtEl) {
        amtEl.textContent = fmtMoney(usd);
        amtEl.style.color = clr;
      }
    });
    var netClr = totDiff > 0.001 ? '#047857' : (totDiff < -0.001 ? '#b91c1c' : 'var(--text-secondary)');
    var kindEl = document.getElementById('bill-adj-kind');
    var tbEl = document.getElementById('bill-adj-tot-billed');
    var taEl = document.getElementById('bill-adj-tot-actual');
    var tdEl = document.getElementById('bill-adj-tot-diff');
    var tuEl = document.getElementById('bill-adj-tot-usd');
    if (kindEl) kindEl.textContent = totDiff > 0.001 ? 'Additional Hours to Invoice' : (totDiff < -0.001 ? 'Project Credit' : 'No Variance');
    if (tbEl) tbEl.textContent = totBilled.toFixed(2) + 'h';
    if (taEl) taEl.textContent = totActual.toFixed(2) + 'h';
    if (tdEl) {
      tdEl.textContent = (totDiff > 0 ? '+' : '') + totDiff.toFixed(2) + 'h';
      tdEl.style.color = netClr;
    }
    if (tuEl) {
      tuEl.textContent = fmtMoney(totUsd);
      tuEl.style.color = netClr;
    }
  }

  function exportBillablesReport(monthKey, clientName, fmt) {
    var state = Solari.Store.getState();
    var invData = Solari.Views.Clients.computeMonthlyInvoiceData(state, monthKey, clientName);
    var wkCols = (invData.weeks || []).map(function (wk) {
      var wl = (invData.weekLabels && invData.weekLabels[wk]) || { short: wk };
      return 'Wk ' + wl.short;
    });
    var headers = ['Section', 'Workflow / Service Description', 'Agent / Detail', 'Role / FTE']
      .concat(wkCols)
      .concat(['Regular Hours', 'OT Hours', 'Total Billable Hours', 'Prior Billed Hrs', 'Prior Actual Hrs', 'Hours Diff', 'Rate ($/hr)', 'Amount ($USD)', 'Note']);
    var padWks = function (vals) {
      var arr = [];
      for (var i = 0; i < wkCols.length; i++) arr.push(vals && vals[i] !== undefined ? vals[i] : '');
      return arr;
    };
    var rows = [];

    (invData.workflows || []).forEach(function (wf) {
      var wkVals = invData.weeks.map(function (wk) { return Number((wf.weeks[wk] || 0).toFixed(2)); });
      rows.push(['Workflow Summary', wf.name, 'All Agents', Number(wf.fteCount || 0) + ' FTE']
        .concat(padWks(wkVals))
        .concat([
          Number((wf.totalRegularHours || 0).toFixed(2)),
          Number((wf.totalOtHours || 0).toFixed(2)),
          Number((wf.totalAuthorizedHours || 0).toFixed(2)),
          '', '', '',
          Number(Number(wf.rate || 0).toFixed(2)),
          Number(Number(wf.amountUsd || 0).toFixed(2)),
          'Calendar month ' + invData.coverageRangeLabel
        ]));
    });

    (invData.agentWorkflowGroups || []).forEach(function (grp) {
      (grp.agents || []).forEach(function (ag) {
        var wkVals = invData.weeks.map(function (wk) { return Number((ag.weeks[wk] || 0).toFixed(2)); });
        rows.push(['Per-Agent Breakdown', grp.workflow, ag.name + (ag.employeeCode ? (' (' + ag.employeeCode + ')') : ''), ag.role]
          .concat(padWks(wkVals))
          .concat([
            Number(ag.regHrs.toFixed(2)),
            Number(ag.otHrs.toFixed(2)),
            Number(ag.totalHrs.toFixed(2)),
            '', '', '',
            Number(Number(ag.rate || 0).toFixed(2)),
            Number(Number(ag.amountUsd || 0).toFixed(2)),
            ''
          ]));
      });
    });

    (invData.priorMonthAdjustments || []).forEach(function (adj) {
      rows.push(['Project Adjustments (' + invData.prevMonthKey + ')', adj.serviceDescription, adj.hoursDiff >= 0 ? 'Additional Hours' : 'Project Credit', '']
        .concat(padWks([]))
        .concat([
          '', '', '',
          Number(adj.priorBilledHours.toFixed(2)),
          Number(adj.priorActualHours.toFixed(2)),
          Number(adj.hoursDiff.toFixed(2)),
          Number(Number(adj.rate || 0).toFixed(2)),
          Number(Number(adj.amountUsd || 0).toFixed(2)),
          adj.note || ''
        ]));
    });

    var safeClient = String(clientName || 'Client').replace(/[^a-zA-Z0-9_-]+/g, '_');
    var baseName = 'Solari_Billables_' + safeClient + '_' + (monthKey || 'month');
    if (fmt === 'xlsx' && Solari.XLSX && typeof Solari.XLSX.downloadWorkbook === 'function') {
      Solari.XLSX.downloadWorkbook(baseName + '.xlsx', 'Billables ' + monthKey, headers, rows);
      Solari.UI.showToast('Exported ' + baseName + '.xlsx');
      return;
    }
    var csvLines = [headers].concat(rows).map(function (r) {
      return r.map(function (c) {
        return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"';
      }).join(',');
    }).join('\n');
    var blob = new Blob([csvLines], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = baseName + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    Solari.UI.showToast('Exported ' + baseName + '.csv');
  }

  function parseInvoiceCsvText(csvText) {
    var lines = String(csvText || '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length < 2) return null;
    var splitCsvLine = function (ln) {
      var out = [];
      var cur = '';
      var inQ = false;
      for (var i = 0; i < ln.length; i++) {
        var ch = ln[i];
        if (ch === '"') {
          if (inQ && ln[i + 1] === '"') { cur += '"'; i++; }
          else inQ = !inQ;
        } else if (ch === ',' && !inQ) {
          out.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      out.push(cur.trim());
      return out;
    };
    var hdr = splitCsvLine(lines[0]).map(function (h) { return h.toLowerCase(); });
    var idxDesc = hdr.findIndex(function (h) { return /service|workflow|project|dept|desc|name/.test(h); });
    var idxFte = hdr.findIndex(function (h) { return /fte|headcount|assign|qty/.test(h); });
    var idxReg = hdr.findIndex(function (h) { return /reg/.test(h); });
    var idxOt = hdr.findIndex(function (h) { return /\bot\b|overtime/.test(h); });
    var idxRate = hdr.findIndex(function (h) { return /rate/.test(h); });
    var idxHrs = hdr.findIndex(function (h) { return /hour|hrs/.test(h); });
    var cleanNum = function (v) {
      var s = String(v || '').replace(/[$,\s]/g, '');
      var neg = /^\(.*\)$/.test(s);
      if (neg) s = s.slice(1, -1);
      var n = parseFloat(s);
      return isFinite(n) ? (neg ? -n : n) : 0;
    };
    var staffLines = [];
    var creditHrs = 0;
    var creditRate = 7;
    var creditNotes = [];
    for (var r = 1; r < lines.length; r++) {
      var cols = splitCsvLine(lines[r]);
      var desc = idxDesc >= 0 ? cols[idxDesc] : cols[0];
      if (!desc || /^total|^subtotal|^grand/i.test(desc)) continue;
      var reg = idxReg >= 0 ? cleanNum(cols[idxReg]) : (idxHrs >= 0 ? cleanNum(cols[idxHrs]) : 0);
      var ot = idxOt >= 0 ? Math.max(0, cleanNum(cols[idxOt])) : 0;
      var rate = idxRate >= 0 ? Math.max(0, cleanNum(cols[idxRate])) : 7;
      var ftes = idxFte >= 0 ? Math.max(0, cleanNum(cols[idxFte])) : 0;
      if (/credit|adjust|true.?up/i.test(desc)) {
        creditHrs += reg + ot;
        if (rate > 0) creditRate = rate;
        creditNotes.push(desc);
      } else {
        staffLines.push({ name: desc, ftes: ftes, regularHours: reg, otHours: ot, rate: rate || 7 });
      }
    }
    return {
      staffLines: staffLines,
      projectCreditHours: Math.round(creditHrs * 100) / 100,
      projectCreditRate: creditRate,
      projectCreditNote: creditNotes.join('; ')
    };
  }

  function openImportInvoiceModal(defaultClientName) {
    var state = Solari.Store.getState();
    var clients = (Solari.Store.getClients ? Solari.Store.getClients() : []).filter(function (c) {
      return c && c.defaultBillable !== false && c.name !== 'Solari Management';
    });
    var chosenClient = defaultClientName || (clients[0] && clients[0].name) || 'iPermit';
    var esc = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone);
    var curYm = todayKey.slice(0, 7);
    var curParts = curYm.split('-').map(Number);
    var prevD = new Date(Date.UTC(curParts[0] || 2026, (curParts[1] || 1) - 2, 15, 12, 0, 0));
    var defaultPrevMonth = prevD.getUTCFullYear() + '-' + String(prevD.getUTCMonth() + 1).padStart(2, '0');

    var clientOpts = clients.map(function (c) {
      return '<option value="' + esc(c.name) + '"' + (c.name === chosenClient ? ' selected' : '') + '>' + esc(c.name) + '</option>';
    }).join('') || '<option value="iPermit">iPermit</option>';

    var uploadedMeta = { dataUrl: '', textContent: '', fileName: '', mimeType: '', fileSize: 0 };

    Solari.UI.openModal(
      'Import Previous Invoice & Archive',
      '<form id="form-import-invoice" style="display:flex; flex-direction:column; gap:10px; max-height:78vh; overflow-y:auto;">' +
        '<div style="padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px dashed var(--border); display:flex; flex-direction:column; gap:8px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<div><strong style="font-size:12.5px;">1. Upload Original Invoice (PDF, Image, or CSV)</strong><div style="font-size:11px; color:var(--text-muted);">Stored securely in R2. PDFs &amp; images are auto-parsed with Gemini AI; CSVs parse instantly.</div></div>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="imp-inv-ai-btn">✨ Smart Parse (Gemini AI)</button>' +
          '</div>' +
          '<input id="imp-inv-file" class="input" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.txt" />' +
          '<div id="imp-inv-parse-status" style="font-size:11.5px; color:var(--text-secondary); display:none;"></div>' +
        '</div>' +

        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="imp-inv-client">Client</label><select id="imp-inv-client" class="select">' + clientOpts + '</select></div>' +
          '<div class="form-group"><label class="form-label" for="imp-inv-month">Billing Month *</label><input id="imp-inv-month" class="input tabular" type="month" value="' + esc(defaultPrevMonth) + '" required /></div>' +
          '<div class="form-group"><label class="form-label" for="imp-inv-num">Invoice # *</label><input id="imp-inv-num" class="input tabular" type="text" placeholder="e.g., IP-0001" required /></div>' +
        '</div>' +
        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="imp-inv-date">Invoice Date</label><input id="imp-inv-date" class="input tabular" type="date" /></div>' +
          '<div class="form-group"><label class="form-label" for="imp-inv-due">Payment Due Date</label><input id="imp-inv-due" class="input tabular" type="date" /></div>' +
          '<div class="form-group"><label class="form-label" for="imp-inv-status">Status</label>' +
            '<select id="imp-inv-status" class="select">' +
              '<option value="Sent" selected>Sent (Manual)</option>' +
              '<option value="Paid">Paid</option>' +
              '<option value="Draft">Draft</option>' +
            '</select>' +
          '</div>' +
        '</div>' +

        '<div>' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">' +
            '<label class="form-label" style="margin:0;">2. Extracted / Manual Staffing Lines</label>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="imp-inv-add-line">+ Add Line</button>' +
          '</div>' +
          '<div class="table-wrap"><table><thead><tr><th>Service Description</th><th>FTE</th><th>Reg Hrs</th><th>OT Hrs</th><th>Rate ($/hr)</th><th></th></tr></thead>' +
            '<tbody id="imp-inv-lines-tbody"></tbody>' +
          '</table></div>' +
        '</div>' +

        '<div class="grid-3">' +
          '<div class="form-group"><label class="form-label" for="imp-inv-cred-hrs">Adjustment / Credit Hrs (±)</label><input id="imp-inv-cred-hrs" class="input tabular" type="number" step="0.01" value="0" /></div>' +
          '<div class="form-group"><label class="form-label" for="imp-inv-cred-rate">Adjustment Rate ($/hr)</label><input id="imp-inv-cred-rate" class="input tabular" type="number" min="0" step="0.01" value="7.00" /></div>' +
          '<div class="form-group"><label class="form-label" for="imp-inv-notes">Notes / Reference</label><input id="imp-inv-notes" class="input" type="text" placeholder="e.g., Historical invoice uploaded" /></div>' +
        '</div>' +

        '<label style="display:inline-flex; align-items:center; gap:8px; font-size:12px; padding:6px 10px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:6px; cursor:pointer;">' +
          '<input id="imp-inv-sync-baseline" type="checkbox" checked />' +
          '<span><strong>Sync as Billing Month baseline</strong> (automatically feeds next month&apos;s Project Adjustments Auto-Pull)</span>' +
        '</label>' +

        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="imp-inv-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-primary" id="imp-inv-submit">💾 Save &amp; Archive Invoice</button>' +
        '</div>' +
      '</form>'
    );

    var tbodyEl = document.getElementById('imp-inv-lines-tbody');
    var statusEl = document.getElementById('imp-inv-parse-status');
    var setStatus = function (msg, tone) {
      if (!statusEl) return;
      statusEl.style.display = 'block';
      statusEl.textContent = msg;
      statusEl.style.color = tone === 'ok' ? '#047857' : (tone === 'err' ? '#b91c1c' : 'var(--text-secondary)');
    };

    var appendLineRow = function (ln) {
      var l = ln || {};
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td><input class="input imp-ln-name" type="text" value="' + esc(l.name || '') + '" placeholder="Workflow / Service" style="min-width:150px;" /></td>' +
        '<td><input class="input tabular imp-ln-fte" type="number" min="0" step="1" value="' + esc(l.ftes !== undefined ? l.ftes : 0) + '" style="width:60px;" /></td>' +
        '<td><input class="input tabular imp-ln-reg" type="number" step="0.01" value="' + esc(l.regularHours !== undefined ? l.regularHours : 0) + '" style="width:85px;" /></td>' +
        '<td><input class="input tabular imp-ln-ot" type="number" min="0" step="0.01" value="' + esc(l.otHours !== undefined ? l.otHours : 0) + '" style="width:70px;" /></td>' +
        '<td><input class="input tabular imp-ln-rate" type="number" min="0" step="0.01" value="' + esc(Number(l.rate !== undefined ? l.rate : 7).toFixed(2)) + '" style="width:75px;" /></td>' +
        '<td><button type="button" class="btn-ghost btn-xs danger-text imp-ln-del">×</button></td>';
      tbodyEl.appendChild(tr);
    };
    appendLineRow({ name: 'Final Inspection', ftes: 5, regularHours: 0, otHours: 0, rate: 7 });

    var applyParsed = function (p) {
      if (!p || typeof p !== 'object') return;
      if (p.invoiceNumber) document.getElementById('imp-inv-num').value = p.invoiceNumber;
      if (p.billingMonth && /^\d{4}-\d{2}$/.test(p.billingMonth)) document.getElementById('imp-inv-month').value = p.billingMonth;
      if (p.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(p.invoiceDate)) document.getElementById('imp-inv-date').value = p.invoiceDate;
      if (p.paymentDueDate && /^\d{4}-\d{2}-\d{2}$/.test(p.paymentDueDate)) document.getElementById('imp-inv-due').value = p.paymentDueDate;
      if (p.projectCreditHours !== undefined && isFinite(Number(p.projectCreditHours))) {
        document.getElementById('imp-inv-cred-hrs').value = String(p.projectCreditHours);
      }
      if (p.projectCreditRate !== undefined && Number(p.projectCreditRate) > 0) {
        document.getElementById('imp-inv-cred-rate').value = Number(p.projectCreditRate).toFixed(2);
      }
      if (p.projectCreditNote) document.getElementById('imp-inv-notes').value = p.projectCreditNote;
      if (Array.isArray(p.staffLines) && p.staffLines.length) {
        tbodyEl.innerHTML = '';
        p.staffLines.forEach(appendLineRow);
      }
    };

    var runAiParse = function () {
      if (!uploadedMeta.dataUrl && !uploadedMeta.textContent) {
        setStatus('Upload a PDF, image, or CSV file first.', 'err');
        return;
      }
      var b64 = uploadedMeta.dataUrl.indexOf(',') !== -1 ? uploadedMeta.dataUrl.split(',')[1] : '';
      setStatus('Parsing "' + uploadedMeta.fileName + '" with Gemini AI…', 'info');
      Solari.Store.parseInvoiceWithAi({
        fileName: uploadedMeta.fileName,
        mimeType: uploadedMeta.mimeType,
        dataBase64: uploadedMeta.textContent ? '' : b64,
        textContent: uploadedMeta.textContent ? uploadedMeta.textContent.slice(0, 12000) : '',
        clientHint: document.getElementById('imp-inv-client').value
      }).then(function (res) {
        if (res && res.ok && res.parsed) {
          applyParsed(res.parsed);
          var nLines = (res.parsed.staffLines || []).length;
          setStatus('Parsed via ' + (res.model || 'Gemini AI') + ' (' + nLines + ' staffing line' + (nLines === 1 ? '' : 's') + '). Review & edit below before saving.', 'ok');
        } else {
          setStatus('AI parse unavailable: ' + ((res && res.error) || 'Enter details manually below.'), 'err');
        }
      });
    };

    tbodyEl.addEventListener('click', function (ev) {
      if (ev.target && ev.target.classList.contains('imp-ln-del')) {
        var tr = ev.target.closest('tr');
        if (tr) tr.parentNode.removeChild(tr);
      }
    });
    document.getElementById('imp-inv-add-line').addEventListener('click', function () { appendLineRow({}); });
    document.getElementById('imp-inv-ai-btn').addEventListener('click', runAiParse);
    document.getElementById('imp-inv-cancel').addEventListener('click', Solari.UI.closeModal);

    document.getElementById('imp-inv-file').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      uploadedMeta = { dataUrl: '', textContent: '', fileName: file.name, mimeType: file.type || 'application/octet-stream', fileSize: file.size || 0 };
      var isText = /\.(csv|txt)$/i.test(file.name) || /^text\//i.test(file.type || '');
      var reader = new FileReader();
      reader.onload = function () {
        uploadedMeta.dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (isText) {
          var tr2 = new FileReader();
          tr2.onload = function () {
            uploadedMeta.textContent = typeof tr2.result === 'string' ? tr2.result : '';
            var localParsed = parseInvoiceCsvText(uploadedMeta.textContent);
            if (localParsed && localParsed.staffLines && localParsed.staffLines.length) {
              applyParsed(localParsed);
              setStatus('Auto-parsed CSV (' + localParsed.staffLines.length + ' lines). Review & edit before saving, or click Smart Parse.', 'ok');
            } else {
              setStatus('Loaded "' + file.name + '". Click Smart Parse or fill lines manually.', 'info');
            }
          };
          tr2.readAsText(file);
        } else {
          runAiParse();
        }
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('form-import-invoice').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var submitBtn = document.getElementById('imp-inv-submit');
      var staffLines = [];
      tbodyEl.querySelectorAll('tr').forEach(function (tr) {
        var nm = ((tr.querySelector('.imp-ln-name') || {}).value || '').trim();
        if (!nm) return;
        staffLines.push({
          name: nm,
          ftes: Math.max(0, Number((tr.querySelector('.imp-ln-fte') || {}).value) || 0),
          regularHours: Number((tr.querySelector('.imp-ln-reg') || {}).value) || 0,
          otHours: Math.max(0, Number((tr.querySelector('.imp-ln-ot') || {}).value) || 0),
          rate: Math.max(0, Number((tr.querySelector('.imp-ln-rate') || {}).value) || 0)
        });
      });
      var clientName = document.getElementById('imp-inv-client').value;
      var billingMonth = document.getElementById('imp-inv-month').value;
      var invNum = document.getElementById('imp-inv-num').value.trim();
      var syncBase = document.getElementById('imp-inv-sync-baseline').checked;
      var finishSave = function (blobId) {
        var res = Solari.Store.importPreviousInvoice({
          invoiceNumber: invNum,
          billingMonth: billingMonth,
          clientName: clientName,
          invoiceDate: document.getElementById('imp-inv-date').value,
          paymentDueDate: document.getElementById('imp-inv-due').value,
          status: document.getElementById('imp-inv-status').value,
          staffLines: staffLines,
          projectCreditHours: Number(document.getElementById('imp-inv-cred-hrs').value) || 0,
          projectCreditRate: Number(document.getElementById('imp-inv-cred-rate').value) || 7,
          projectCreditNote: document.getElementById('imp-inv-notes').value,
          notes: document.getElementById('imp-inv-notes').value,
          blobId: blobId || '',
          fileName: uploadedMeta.fileName || '',
          mimeType: uploadedMeta.mimeType || '',
          fileSize: uploadedMeta.fileSize || 0,
          fileData: (!blobId && uploadedMeta.dataUrl && uploadedMeta.dataUrl.length <= 240000) ? uploadedMeta.dataUrl : '',
          source: uploadedMeta.fileName ? 'import' : 'manual'
        }, { syncToBillingMonth: syncBase });
        Solari.UI.closeModal();
        if (res && res.ok) {
          Solari.UI.showToast('Archived ' + invNum + ' (' + billingMonth + ')' + (syncBase ? ' & synced as billing baseline.' : '.'));
          Solari.UI.renderAll();
        } else {
          Solari.UI.showToast((res && res.error) || 'Failed to archive invoice.');
        }
      };

      if (uploadedMeta.dataUrl && Solari.Store.uploadBlobFile) {
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Uploading to R2…'; }
        Solari.Store.uploadBlobFile(uploadedMeta.dataUrl, {
          name: uploadedMeta.fileName,
          mimeType: uploadedMeta.mimeType,
          size: uploadedMeta.fileSize,
          category: 'invoice-archive'
        }).then(function (up) {
          finishSave(up && up.ok && up.blobId ? up.blobId : '');
        }).catch(function () {
          finishSave('');
        });
      } else {
        finishSave('');
      }
    });
  }

  function openCrmStageModal() {
    Solari.UI.openModal(
      'Add Custom Deal Stage',
      '<form id="form-crm-stage" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="form-group"><label class="form-label" for="cs-name">Stage Name</label><input id="cs-name" class="input" type="text" required placeholder="e.g., Legal / MSA Review" /></div>' +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="cs-cancel">Cancel</button><button type="submit" class="btn btn-primary">Add Stage</button></div>' +
      '</form>'
    );
    document.getElementById('cs-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-crm-stage').addEventListener('submit', function (e) {
      e.preventDefault();
      Solari.Store.addCrmStage(document.getElementById('cs-name').value);
      Solari.UI.closeModal();
      Solari.UI.showToast('Deal stage added.');
    });
  }

  function helpTip(text) {
    return '<span class="help-tip" tabindex="0" data-tip="' + String(text).replace(/"/g, '&quot;') + '">?</span>';
  }

  function openWorkorderModal(preselectedWfId) {
    var state = Solari.Store.getState();
    var initialDep = 'Core Dedicated';
    var initialSt = 'Pending Approval';
    var nextNum = Solari.Store.generateNextWoNumber ? Solari.Store.generateNextWoNumber(initialDep, initialSt) : 'WO-COR-PND-001';
    var todayKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), state.selectedTimezone);
    var crmDeals = state.crmDeals || [];
    var crmOpts = '<option value="">-- Autofill from Client CRM Record --</option>' + crmDeals.map(function (d) {
      return '<option value="' + d.id + '">' + d.client + ' — ' + d.title + '</option>';
    }).join('');
    var allWfProfiles = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : [];
    var wfProfileOpts = '<option value="">-- Autofill from Workflow Profile --</option>' + allWfProfiles.map(function (wf) {
      var rateTxt = wf.defaultBillable === false ? 'Internal' : ('$' + Number(wf.rate || 0).toFixed(2) + '/hr');
      return '<option value="' + wf.id + '"' + (preselectedWfId === wf.id ? ' selected' : '') + '>' + String(wf.client || '').replace(/</g, '&lt;') + ' · ' + String(wf.name || '').replace(/</g, '&lt;') + ' (' + rateTxt + ')</option>';
    }).join('');
    var prevWoOpts = '<option value="">None (Standalone)</option>' + (state.workorders || []).map(function (w) {
      return '<option value="' + w.id + '">' + w.woNumber + ' · ' + w.clientName + '</option>';
    }).join('');

    function wfRowHtml(wfName, ftes, rate, isPrimary) {
      return '<div class="wo-wf-row grid-4" style="grid-template-columns:2fr 1fr 1fr auto; gap:8px; align-items:end;">' +
        '<div class="form-group"><label class="form-label"' + (isPrimary ? ' for="wo-wf"' : '') + '>' + (isPrimary ? 'Primary Workflow ' + helpTip('Core operational queue or service line covered.') : 'Additional Workflow') + '</label><input' + (isPrimary ? ' id="wo-wf"' : '') + ' class="input wo-wf-name" type="text" placeholder="e.g., Prescription Verification" value="' + (wfName || '').replace(/"/g, '&quot;') + '" required /></div>' +
        '<div class="form-group"><label class="form-label"' + (isPrimary ? ' for="wo-ftes"' : '') + '># FTEs</label><input' + (isPrimary ? ' id="wo-ftes"' : '') + ' class="input tabular wo-wf-ftes" type="number" min="1" value="' + (ftes != null ? ftes : 5) + '" required /></div>' +
        '<div class="form-group"><label class="form-label"' + (isPrimary ? ' for="wo-rate"' : '') + '>Hourly Rate ($USD)</label><input' + (isPrimary ? ' id="wo-rate"' : '') + ' class="input tabular wo-wf-rate" type="number" step="0.5" value="' + (rate != null ? rate : 11) + '" required /></div>' +
        '<button type="button" class="btn btn-danger btn-xs wo-wf-del-btn" title="Remove Workflow"' + (isPrimary ? ' style="visibility:hidden;" disabled' : '') + '>✕</button>' +
      '</div>';
    }

    function kpiRowHtml(metric, target, freq, weight) {
      return '<div class="kpi-builder-row">' +
        '<input class="input kpi-metric" type="text" placeholder="e.g., CSAT Score" value="' + (metric || '') + '" required />' +
        '<input class="input kpi-target" type="text" placeholder="e.g., >= 90%" value="' + (target || '') + '" required />' +
        '<select class="select kpi-freq">' +
          '<option value="Daily"' + (freq === 'Daily' ? ' selected' : '') + '>Daily</option>' +
          '<option value="Weekly"' + (freq === 'Weekly' ? ' selected' : '') + '>Weekly</option>' +
          '<option value="Monthly"' + (!freq || freq === 'Monthly' ? ' selected' : '') + '>Monthly</option>' +
        '</select>' +
        '<input class="input tabular kpi-weight" type="number" min="0" max="100" placeholder="%" value="' + (weight != null ? weight : 25) + '" />' +
        '<button type="button" class="btn btn-danger btn-xs kpi-del-btn" title="Remove KPI">✕</button>' +
      '</div>';
    }

    Solari.UI.openModal(
      'Create Outsourced Services Work Order',
      '<form id="form-wo" style="display:flex; flex-direction:column; gap:14px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; padding:10px 12px; background:var(--surface-subtle); border:1px solid var(--border); border-radius:var(--radius-sm);">' +
          '<select id="wo-wf-profile-fill" class="select" style="width:auto; flex:1; min-width:220px;">' + wfProfileOpts + '</select>' +
          '<select id="wo-crm-fill" class="select" style="width:auto; flex:1; min-width:210px;">' + crmOpts + '</select>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="wo-quick-fill">Quick-Fill Sample Data</button>' +
        '</div>' +

        '<div style="border:1px solid var(--border); border-radius:var(--radius-sm); padding:12px;">' +
          '<div style="font-weight:700; font-size:13px; margin-bottom:10px; color:var(--primary);">1. Dependability, Status &amp; Signatory Details</div>' +
          '<div class="grid-3">' +
            '<div class="form-group"><label class="form-label" for="wo-dep">Dependability / Tier</label>' +
              '<select id="wo-dep" class="select">' +
                '<option value="Core Dedicated" selected>Core Dedicated</option>' +
                '<option value="Flexible">Flexible</option>' +
                '<option value="Project Fixed-Term">Project Fixed-Term</option>' +
                '<option value="Standard">Standard</option>' +
              '</select>' +
            '</div>' +
            '<div class="form-group"><label class="form-label" for="wo-status">Lifecycle Status</label>' +
              '<select id="wo-status" class="select">' +
                '<option value="Draft">Draft</option>' +
                '<option value="Pending Approval" selected>Pending Approval</option>' +
                '<option value="Executed">Executed</option>' +
              '</select>' +
            '</div>' +
            '<div class="form-group"><label class="form-label" for="wo-num">Auto WO # ' + helpTip('Auto-generated from Dependability Tier, Status & sequence.') + '</label><input id="wo-num" class="input tabular" type="text" value="' + nextNum + '" required /></div>' +
          '</div>' +
          '<div class="grid-3" style="margin-top:8px;">' +
            '<div class="form-group"><label class="form-label" for="wo-prev">Dependent On Prior WO</label><select id="wo-prev" class="select">' + prevWoOpts + '</select></div>' +
            '<div class="form-group"><label class="form-label" for="wo-date">Effective Date ' + helpTip('Execution date recorded in the SOW header block.') + '</label><input id="wo-date" class="input" type="text" value="' + todayKey + '" required /></div>' +
            '<div class="form-group"><label class="form-label" for="wo-center">Delivery Center ' + helpTip('Primary BPO delivery location or hub.') + '</label><input id="wo-center" class="input" type="text" placeholder="e.g., Philippines (Iloilo Hub)" value="Philippines" /></div>' +
          '</div>' +
          '<div class="grid-2" style="margin-top:8px;">' +
            '<div class="form-group"><label class="form-label" for="wo-client">Client Legal Name ' + helpTip('Exact legal entity name of the client company.') + '</label><input id="wo-client" class="input" type="text" placeholder="e.g., Acme Healthcare Corp." required /></div>' +
            '<div class="form-group"><label class="form-label" for="wo-bill-contact">Client Billing Contact ' + helpTip('AP / finance contact email receiving monthly invoices.') + '</label><input id="wo-bill-contact" class="input" type="email" placeholder="e.g., jane.doe@acmecorp.com" /></div>' +
          '</div>' +
          '<div class="grid-2" style="margin-top:8px;">' +
            '<div class="form-group"><label class="form-label" for="wo-sig-name">Signatory Name ' + helpTip('Authorized client executive signing this Work Order.') + '</label><input id="wo-sig-name" class="input" type="text" placeholder="e.g., John Smith" required /></div>' +
            '<div class="form-group"><label class="form-label" for="wo-sig-title">Signatory Title ' + helpTip('Official corporate title displayed under the signature block.') + '</label><input id="wo-sig-title" class="input" type="text" placeholder="e.g., VP of Operations" required /></div>' +
          '</div>' +
        '</div>' +

        '<div style="border:1px solid var(--border); border-radius:var(--radius-sm); padding:12px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">' +
            '<div style="font-weight:700; font-size:13px; color:var(--primary);">2. Scope &amp; Billables</div>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="wo-add-wf">+ Additional Workflow</button>' +
          '</div>' +
          '<div id="wo-wf-list" style="display:flex; flex-direction:column; gap:10px;">' +
            wfRowHtml('', 5, 11, true) +
          '</div>' +
        '</div>' +

        '<div style="border:1px solid var(--border); border-radius:var(--radius-sm); padding:12px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">' +
            '<div style="font-weight:700; font-size:13px; color:var(--primary);">3. Service Level Agreements (SLAs) &amp; KPIs ' + helpTip('Define measurable delivery targets, cadence, and SLA weights.') + '</div>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="wo-add-kpi">+ Add KPI</button>' +
          '</div>' +
          '<div id="wo-kpi-list" style="display:flex; flex-direction:column; gap:8px;">' +
            kpiRowHtml('CSAT', '>= 90%', 'Monthly', 40) +
            kpiRowHtml('AHT', '< 240s', 'Weekly', 30) +
            kpiRowHtml('QA Score', '>= 95%', 'Monthly', 30) +
          '</div>' +
        '</div>' +

        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="wo-cancel">Cancel</button><button type="submit" class="btn btn-primary">Generate Work Order</button></div>' +
      '</form>'
    );

    var depSel = document.getElementById('wo-dep');
    var stSel = document.getElementById('wo-status');
    var numInput = document.getElementById('wo-num');
    function syncAutoWoNum() {
      if (Solari.Store.generateNextWoNumber && depSel && stSel && numInput) {
        numInput.value = Solari.Store.generateNextWoNumber(depSel.value, stSel.value);
      }
    }
    if (depSel) depSel.addEventListener('change', syncAutoWoNum);
    if (stSel) stSel.addEventListener('change', syncAutoWoNum);

    var wfListEl = document.getElementById('wo-wf-list');
    function bindWfDelete() {
      if (!wfListEl) return;
      wfListEl.querySelectorAll('.wo-wf-del-btn').forEach(function (btn) {
        btn.onclick = function () {
          if (wfListEl.children.length > 1) btn.closest('.wo-wf-row').remove();
        };
      });
    }
    bindWfDelete();
    var addWfBtn = document.getElementById('wo-add-wf');
    if (addWfBtn && wfListEl) {
      addWfBtn.addEventListener('click', function () {
        var wrap = document.createElement('div');
        wrap.innerHTML = wfRowHtml('', 2, 11, false);
        wfListEl.appendChild(wrap.firstChild);
        bindWfDelete();
      });
    }

    var kpiListEl = document.getElementById('wo-kpi-list');
    function bindKpiDelete() {
      kpiListEl.querySelectorAll('.kpi-del-btn').forEach(function (btn) {
        btn.onclick = function () {
          if (kpiListEl.children.length > 1) btn.closest('.kpi-builder-row').remove();
        };
      });
    }
    bindKpiDelete();

    document.getElementById('wo-add-kpi').addEventListener('click', function () {
      var wrap = document.createElement('div');
      wrap.innerHTML = kpiRowHtml('', '', 'Monthly', 20);
      kpiListEl.appendChild(wrap.firstChild);
      bindKpiDelete();
    });

    var selectedSourceWfId = preselectedWfId || '';
    function applyWorkflowProfileToModal(wfId) {
      if (!wfId || !Solari.Store.buildWorkorderDraftFromWorkflow) return;
      var draft = Solari.Store.buildWorkorderDraftFromWorkflow(wfId);
      if (!draft) return;
      selectedSourceWfId = draft.wfId || wfId;
      if (document.getElementById('wo-client')) document.getElementById('wo-client').value = draft.clientName || '';
      if (document.getElementById('wo-bill-contact')) document.getElementById('wo-bill-contact').value = draft.billingContact || '';
      if (document.getElementById('wo-sig-name')) document.getElementById('wo-sig-name').value = draft.signatoryName || '';
      if (document.getElementById('wo-sig-title')) document.getElementById('wo-sig-title').value = draft.signatoryTitle || '';
      if (document.getElementById('wo-center')) document.getElementById('wo-center').value = draft.deliveryCenter || 'Philippines (Iloilo Hub)';
      if (document.getElementById('wo-wf')) document.getElementById('wo-wf').value = draft.workflowName || '';
      if (document.getElementById('wo-ftes')) document.getElementById('wo-ftes').value = String(draft.ftes || 1);
      if (document.getElementById('wo-rate')) document.getElementById('wo-rate').value = String(draft.rate != null ? draft.rate : 11);
      if (kpiListEl && Array.isArray(draft.kpis) && draft.kpis.length) {
        kpiListEl.innerHTML = '';
        draft.kpis.forEach(function (k) {
          var kw = document.createElement('div');
          kw.innerHTML = kpiRowHtml(k.metric, k.target, k.frequency, k.weight);
          kpiListEl.appendChild(kw.firstChild);
        });
        bindKpiDelete();
      }
      Solari.UI.showToast('Autofilled Work Order from Workflow Profile: ' + draft.clientName + ' · ' + draft.workflowName);
    }

    var wfProfileFillSel = document.getElementById('wo-wf-profile-fill');
    if (wfProfileFillSel) {
      wfProfileFillSel.addEventListener('change', function (e) {
        applyWorkflowProfileToModal(e.target.value);
      });
    }
    if (preselectedWfId) {
      applyWorkflowProfileToModal(preselectedWfId);
    }

    document.getElementById('wo-crm-fill').addEventListener('change', function (e) {
      var deal = crmDeals.find(function (d) { return d.id === e.target.value; });
      if (!deal) return;
      document.getElementById('wo-client').value = deal.client;
      document.getElementById('wo-sig-name').value = deal.contact || 'John Smith';
      document.getElementById('wo-sig-title').value = 'VP of Operations';
      document.getElementById('wo-bill-contact').value = 'billing@' + deal.client.toLowerCase().replace(/[^a-z0-9]/g, '') + '.com';
      document.getElementById('wo-wf').value = deal.title;
      Solari.UI.showToast('Autofilled Work Order from CRM deal: ' + deal.client);
    });

    document.getElementById('wo-quick-fill').addEventListener('click', function () {
      document.getElementById('wo-client').value = 'Acme Healthcare Corp.';
      document.getElementById('wo-bill-contact').value = 'jane.doe@acmecorp.com';
      document.getElementById('wo-sig-name').value = 'John Smith';
      document.getElementById('wo-sig-title').value = 'VP of Operations';
      document.getElementById('wo-wf').value = 'Claims Verification & Order Support';
      document.getElementById('wo-ftes').value = '5';
      document.getElementById('wo-rate').value = '11';
      Solari.UI.showToast('Populated sample client & signatory data.');
    });

    document.getElementById('wo-cancel').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('form-wo').addEventListener('submit', function (e) {
      e.preventDefault();
      var sigName = document.getElementById('wo-sig-name').value.trim();
      var sigTitle = document.getElementById('wo-sig-title').value.trim();
      var billContact = document.getElementById('wo-bill-contact').value.trim();
      var center = document.getElementById('wo-center').value;
      var kpis = Array.prototype.map.call(kpiListEl.querySelectorAll('.kpi-builder-row'), function (row) {
        return {
          metric: row.querySelector('.kpi-metric').value.trim(),
          target: row.querySelector('.kpi-target').value.trim(),
          frequency: row.querySelector('.kpi-freq').value,
          weight: Number(row.querySelector('.kpi-weight').value) || 0
        };
      }).filter(function (k) { return k.metric; });

      var wfEntries = Array.prototype.map.call((wfListEl || document).querySelectorAll('.wo-wf-row'), function (row, idx) {
        var wName = (row.querySelector('.wo-wf-name').value || '').trim();
        var wFtes = Number(row.querySelector('.wo-wf-ftes').value) || 1;
        var wRate = Number(row.querySelector('.wo-wf-rate').value) || 10;
        return {
          num: idx + 1,
          name: wName,
          ftes: wFtes,
          rate: wRate,
          budget: wFtes * 173 * wRate
        };
      }).filter(function (w) { return w.name; });

      var woWorkflows = wfEntries.map(function (w) {
        return {
          num: w.num,
          name: w.name,
          branch: center || 'Iloilo',
          rate: '$' + w.rate + '/hour',
          prodKpi: kpis[1] ? kpis[1].target : '20/hour',
          qualKpi: kpis[0] ? kpis[0].target : '95%',
          otherKpi: kpis[2] ? (kpis[2].metric + ' ' + kpis[2].target) : 'Attendance KPI 95%'
        };
      });
      var woStaffRows = wfEntries.map(function (w) {
        return {
          num: w.num,
          workflow: w.name,
          ftes: w.ftes,
          location: center,
          minHoursWk: w.ftes * 40,
          hourlyRate: w.rate,
          monthlyBudget: w.budget,
          billingPeriod: 'monthly',
          startDate: 'n/a'
        };
      });

      var wo = Solari.Store.addWorkorder({
        woNumber: document.getElementById('wo-num').value,
        dependability: depSel ? depSel.value : 'Core Dedicated',
        status: stSel ? stSel.value : 'Pending Approval',
        dependentOnWoId: document.getElementById('wo-prev') ? document.getElementById('wo-prev').value : '',
        sourceWorkflowId: selectedSourceWfId || '',
        date: document.getElementById('wo-date').value,
        clientName: document.getElementById('wo-client').value,
        deliveryCenter: center,
        signatoryName: sigName,
        signatoryTitle: sigTitle,
        billingContact: billContact,
        executionClientRep: sigName + (sigTitle ? ', ' + sigTitle : ''),
        kpis: kpis,
        workflows: woWorkflows,
        staffRows: woStaffRows
      });
      Solari.UI.closeModal();
      if (wo) Solari.Views.Clients.selectWorkorder(wo.id);
      Solari.UI.setView('client-workorders');
      Solari.UI.renderAll();
      Solari.UI.showToast('Generated Work Order ' + wo.woNumber + ' (' + wfEntries.length + ' workflow(s))');
    });
  }

  function downloadTimesheetXlsx() {
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var shifts = Solari.Views.WFM.getFilteredShifts(state);
    var otMap = Solari.Time.computeShiftOvertimeMap
      ? Solari.Time.computeShiftOvertimeMap(state.shifts || [], state.employees || [], tz, now)
      : {};
    var headers = [
      'Employee ID',
      'Name',
      'Client / Workflow',
      'Date',
      'Shift Schedule',
      'Clock In',
      'Clock Out',
      'Breaks',
      'Net Hours',
      'Billable Hours',
      'Overtime Hours',
      'OT Status',
      'Approval Status',
      'Approved By'
    ];
    var rows = shifts.map(function (sh) {
      var emp = state.employees.find(function (e) { return e.id === sh.employeeId; }) || { name: sh.employeeId, employeeId: sh.employeeId };
      var oi = otMap[sh.id] || null;
      var m = oi ? oi.metrics : Solari.Time.getShiftMetrics(sh, now);
      var dateKey = Solari.Time.getDateKeyInZone(sh.clockInMs, tz);
      var sched = (state.schedules || []).find(function (s) { return s.employeeId === sh.employeeId && s.dateKey === dateKey; });
      var schedLabel = sched
        ? (sched.flexible ? ('Flex ' + (sched.targetHours || 8) + 'h') : (sched.start + '-' + sched.end))
        : ((emp.scheduledStart || '09:00') + ' Scheduled');
      var proj = sh.segments && sh.segments[0] ? Solari.Store.getProjectById(sh.segments[0].projectId) : null;
      var workedHrs = m.netWorkedMs / 3600000;
      var billHrs = (oi ? oi.effectiveBillableMs : m.billableMs) / 3600000;
      var overtimeHrs = (oi ? oi.eligibleOtMs : m.excessBillableMs) / 3600000;
      var otSt = oi ? oi.otStatus : (overtimeHrs > 0 ? m.excessApprovalStatus : 'None');
      return [
        emp.employeeId || emp.id,
        emp.name,
        proj ? (proj.client + ' · ' + proj.name) : 'General',
        dateKey,
        schedLabel,
        Solari.Time.formatTimeInZone(sh.clockInMs, tz, false),
        sh.clockOutMs ? Solari.Time.formatTimeInZone(sh.clockOutMs, tz, false) : 'Active',
        Solari.Time.formatDuration(m.unpaidBreakMs, false),
        Number(workedHrs.toFixed(2)),
        Number(billHrs.toFixed(2)),
        Number(overtimeHrs.toFixed(2)),
        otSt,
        sh.approvalStatus || 'Pending',
        (sh.managerSignOff && sh.managerSignOff.by) || sh.approvedBy || ''
      ];
    });
    var fname = 'solari-timesheet-' + Solari.Time.getDateKeyInZone(now, tz) + '.xlsx';
    Solari.XLSX.downloadWorkbook(fname, 'Timesheets', headers, rows);
    Solari.UI.showToast('Exported ' + rows.length + ' timesheet row(s) to Excel (.xlsx).');
  }

  function downloadCsv() {
    var csv = Solari.Store.exportCsv();
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'solari-timesheet-' + Solari.Time.getDateKeyInZone(Solari.Time.now(), Solari.Store.getState().selectedTimezone) + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    Solari.UI.showToast('Exported timesheet CSV.');
  }

  function handleAction(target) {
    var action = target.dataset.action;
    if (!action) return;
    var emp = Solari.Store.getActiveEmployee();

    if (action === 'open-clockin-modal') {
      openClockInModal();
    } else if (action === 'switch-segment') {
      var sProj = document.getElementById('switch-project');
      var sBill = document.getElementById('switch-billable');
      var sNote = document.getElementById('switch-note');
      Solari.Store.switchSegment(emp.id, {
        projectId: sProj ? sProj.value : null,
        billable: sBill ? sBill.checked : true,
        note: sNote ? sNote.value : ''
      });
      Solari.UI.showToast('Updated active workflow / billable segment.');
    } else if (action === 'start-break') {
      var brk = Solari.Store.startBreak(emp.id, target.dataset.breakId, 'break-button');
      if (brk) Solari.UI.showToast('Started ' + brk.name + ' (' + (brk.paid ? 'Paid' : 'Unpaid') + ').');
    } else if (action === 'end-break') {
      Solari.Store.endBreak(emp.id);
      Solari.UI.showToast('Break ended. Welcome back!');
    } else if (action === 'toggle-notifications') {
      var curOn = Solari.UI.isNotificationsEnabled ? Solari.UI.isNotificationsEnabled() : true;
      if (Solari.UI.setNotificationsEnabled) {
        Solari.UI.setNotificationsEnabled(!curOn);
      }
      Solari.UI.renderAll();
      Solari.UI.showToast(!curOn ? 'Notifications turned ON.' : 'Notifications turned OFF.');
    } else if (action === 'chat-dismiss-float') {
      var fId = target.dataset.notifId;
      if (Solari.UI.dismissMentionFloat) Solari.UI.dismissMentionFloat(fId);
      if (fId && Solari.Store.dismissChatMentionBanner) Solari.Store.dismissChatMentionBanner(fId);
    } else if (action === 'tc-toggle-menu') {
      var tcMenu = document.getElementById('topbar-tc-menu');
      var tcBtn = document.getElementById('topbar-tc-menu-btn');
      if (tcMenu && tcBtn) {
        var nextHidden = !tcMenu.hidden;
        if (!nextHidden && tcBtn.getBoundingClientRect) {
          var rect = tcBtn.getBoundingClientRect();
          tcMenu.style.position = 'fixed';
          tcMenu.style.top = Math.round(rect.bottom + 6) + 'px';
          tcMenu.style.right = Math.max(8, Math.round(global.innerWidth - rect.right)) + 'px';
          tcMenu.style.zIndex = '9999';
        }
        tcMenu.hidden = nextHidden;
        tcBtn.setAttribute('aria-expanded', String(!nextHidden));
      }
    } else if (action === 'tc-aux-state') {
      var mode = target.dataset.mode;
      var auxRes = Solari.Store.setShiftAuxState(emp.id, mode, 'topbar-menu');
      var tcMenuEl = document.getElementById('topbar-tc-menu');
      if (tcMenuEl) tcMenuEl.hidden = true;
      try { if (target && typeof target.blur === 'function') target.blur(); } catch (e) {}
      if (auxRes) {
        Solari.UI.showToast(mode === 'active' ? 'Returned to Active Work.' : ('Switched shift state to ' + auxRes.name + '.'));
      }
    } else if (action === 'clock-out') {
      var tcMenuClose = document.getElementById('topbar-tc-menu');
      if (tcMenuClose) tcMenuClose.hidden = true;
      openClockOutConfirmModal(emp);
    } else if (action === 'open-manual-shift') {
      openManualShiftModal();
    } else if (action === 'open-pto-modal') {
      openPtoModal();
    } else if (action === 'view-alerts') {
      Solari.UI.setView('notifications');
    } else if (action === 'dismiss-banner') {
      Solari.Store.dismissPrevDayBanner(target.dataset.dateKey, emp.id);
    } else if (action === 'export-xlsx-btn') {
      downloadTimesheetXlsx();
    } else if (action === 'export-csv-btn') {
      downloadCsv();
    } else if (action === 'home-cal-day') {
      Solari.Views.Home.selectDate(target.dataset.dateKey);
      Solari.UI.renderAll();
    } else if (action === 'home-ann-board') {
      if (Solari.Views.Home && Solari.Views.Home.setAnnouncementBoard) {
        Solari.Views.Home.setAnnouncementBoard(target.dataset.board || 'All');
      }
      Solari.UI.renderAll();
    } else if (action === 'home-ann-toggle-archived') {
      if (Solari.Views.Home && Solari.Views.Home.setShowArchivedAnnouncements && Solari.Views.Home.getShowArchivedAnnouncements) {
        Solari.Views.Home.setShowArchivedAnnouncements(!Solari.Views.Home.getShowArchivedAnnouncements());
      }
      Solari.UI.renderAll();
    } else if (action === 'home-presence-filter') {
      if (Solari.Views.Home && Solari.Views.Home.setPresenceFilter) {
        Solari.Views.Home.setPresenceFilter(target.dataset.filter || 'all');
      }
      Solari.UI.renderAll();
    } else if (action === 'ct-select-client') {
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.setClient) {
        Solari.Views.ClientTools.setClient(target.dataset.client || 'All');
        Solari.UI.renderAll();
      }
    } else if (action === 'ct-select-workflow') {
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.setWorkflow) {
        Solari.Views.ClientTools.setWorkflow(target.dataset.workflow || 'All');
        Solari.UI.renderAll();
      }
    } else if (action === 'ct-toggle-pinned-only') {
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.togglePinnedOnly) {
        Solari.Views.ClientTools.togglePinnedOnly();
        Solari.UI.renderAll();
      }
    } else if (action === 'ct-reset-filters') {
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.resetFilters) {
        Solari.Views.ClientTools.resetFilters();
        Solari.UI.renderAll();
      }
    } else if (action === 'ct-toggle-sop') {
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.toggleSop) {
        Solari.Views.ClientTools.toggleSop(target.dataset.groupKey || '');
        Solari.UI.renderAll();
      }
    } else if (action === 'ct-toggle-pin') {
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.togglePin) {
        var nowPinned = Solari.Views.ClientTools.togglePin(target.dataset.toolId || '');
        Solari.UI.renderAll();
        Solari.UI.showToast(nowPinned ? 'Tool pinned to quick links.' : 'Tool unpinned.');
      }
    } else if (action === 'ct-copy-url') {
      var copyUrl = target.dataset.url || '';
      var copyName = target.dataset.toolName || 'Tool';
      if (copyUrl) {
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            Promise.resolve(navigator.clipboard.writeText(copyUrl)).then(function () {
              Solari.UI.showToast('Copied ' + copyName + ' URL.');
            }).catch(function () {
              global.prompt('Copy URL for ' + copyName + ':', copyUrl);
            });
          } else {
            global.prompt('Copy URL for ' + copyName + ':', copyUrl);
          }
        } catch (errCopy) {
          global.prompt('Copy URL for ' + copyName + ':', copyUrl);
        }
      }
    } else if (action === 'ct-open-workspace') {
      var wfJumpId = target.dataset.workflowId || '';
      if (wfJumpId && Solari.Views.Workspace && Solari.Views.Workspace.selectWorkflow) {
        Solari.Views.Workspace.selectWorkflow(wfJumpId);
      }
      Solari.UI.setView('agent-workspace');
    } else if (action === 'open-add-client-tool-modal') {
      openClientToolModal(null);
    } else if (action === 'open-edit-client-tool-modal') {
      openClientToolModal(target.dataset.toolId || '');
    } else if (action === 'delete-client-tool') {
      if (Solari.Store.deleteClientTool) {
        var delToolRes = Solari.Store.deleteClientTool(target.dataset.toolId || '');
        Solari.UI.showToast(delToolRes && delToolRes.ok ? 'Removed client tool link.' : ((delToolRes && delToolRes.error) || 'Could not remove tool.'));
      }
    } else if (action === 'cr-tab') {
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.setCrTab) {
        Solari.Views.ClientTools.setCrTab(target.dataset.tab || 'sops');
        Solari.UI.renderAll();
      }
    } else if (action === 'open-sop-builder') {
      var sopIdOpen = target.dataset.sopId || '';
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.renderSopBuilderModalHtml) {
        Solari.UI.openModal(sopIdOpen ? 'Edit Workflow SOP' : 'Build New Workflow SOP', Solari.Views.ClientTools.renderSopBuilderModalHtml(sopIdOpen, Solari.Store.getState()));
      }
    } else if (action === 'sop-add-step' || action === 'sop-remove-step' || action === 'sop-move-step') {
      if (Solari.Views.ClientTools) {
        var curInputs = Array.prototype.map.call(document.querySelectorAll('.sop-step-input'), function (el) { return el.value; });
        Solari.Views.ClientTools.setBuilderSteps(curInputs);
        var sIdx = Number(target.dataset.stepIdx || 0);
        if (action === 'sop-add-step') Solari.Views.ClientTools.addBuilderStep();
        else if (action === 'sop-remove-step') Solari.Views.ClientTools.removeBuilderStep(sIdx);
        else Solari.Views.ClientTools.moveBuilderStep(sIdx, Number(target.dataset.dir || 0));
        var sbWrap = document.getElementById('sb-steps-wrap');
        if (sbWrap) {
          var nextSteps = Solari.Views.ClientTools.getBuilderSteps();
          sbWrap.innerHTML = nextSteps.map(function (stTxt, idx2) {
            return '<div style="display:flex; gap:6px; align-items:center; margin-bottom:6px;">' +
              '<span class="tabular muted" style="width:22px; font-weight:700;">' + (idx2 + 1) + '.</span>' +
              '<input class="input sop-step-input" data-step-idx="' + idx2 + '" type="text" value="' + String(stTxt || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '" placeholder="Describe SOP step..." required style="flex:1;" />' +
              '<button type="button" class="btn-ghost btn-xs" data-action="sop-move-step" data-step-idx="' + idx2 + '" data-dir="-1" title="Move Up">↑</button>' +
              '<button type="button" class="btn-ghost btn-xs" data-action="sop-move-step" data-step-idx="' + idx2 + '" data-dir="1" title="Move Down">↓</button>' +
              '<button type="button" class="btn-ghost btn-xs danger-text" data-action="sop-remove-step" data-step-idx="' + idx2 + '">✕</button>' +
            '</div>';
          }).join('');
        }
      }
    } else if (action === 'sop-delete') {
      var sopDelRes = Solari.Store.deleteCustomSop ? Solari.Store.deleteCustomSop(target.dataset.sopId || '') : null;
      Solari.UI.showToast(sopDelRes && sopDelRes.ok ? 'Deleted custom SOP.' : ((sopDelRes && sopDelRes.error) || 'Could not delete SOP.'));
    } else if (action === 'open-training-resource-modal') {
      var resIdOpen = target.dataset.resId || '';
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.renderTrainingResourceModalHtml) {
        Solari.UI.openModal(resIdOpen ? 'Edit Training Material' : 'Add Client Training Material', Solari.Views.ClientTools.renderTrainingResourceModalHtml(resIdOpen, Solari.Store.getState()));
      }
    } else if (action === 'tr-remove-att') {
      if (Solari.Views.ClientTools && Solari.Views.ClientTools.removePendingTrainingAtt) {
        Solari.Views.ClientTools.removePendingTrainingAtt(Number(target.dataset.idx || 0));
        var trAttWrap = document.getElementById('tr-att-list');
        if (trAttWrap) {
          var remAtts = Solari.Views.ClientTools.getPendingTrainingAtts();
          trAttWrap.innerHTML = remAtts.map(function (a, idx3) {
            return '<span class="status-pill status-billable" style="font-size:11px;">📎 ' + String(a.name || 'file').replace(/</g, '&lt;') + ' <button type="button" class="btn-ghost btn-xs danger-text" data-action="tr-remove-att" data-idx="' + idx3 + '">×</button></span>';
          }).join(' ') || '<span class="muted" style="font-size:12px;">No files attached yet.</span>';
        }
      }
    } else if (action === 'res-delete') {
      var resDel = Solari.Store.deleteTrainingResource ? Solari.Store.deleteTrainingResource(target.dataset.resId || '') : null;
      Solari.UI.showToast(resDel && resDel.ok ? 'Removed training material.' : ((resDel && resDel.error) || 'Could not remove material.'));
    } else if (action === 'open-blob-att') {
      if (Solari.Store.openBlobAttachment) {
        Solari.Store.openBlobAttachment(target.dataset.blobId || '', target.dataset.fileName || 'attachment', target.dataset.fallbackUrl || '');
      }
    } else if (action === 'open-announcement-modal') {
      openAnnouncementModal();
    } else if (action === 'open-edit-announcement-modal') {
      openAnnouncementModal(target.dataset.annId);
    } else if (action === 'delete-announcement') {
      Solari.Store.deleteAnnouncement(target.dataset.annId);
      Solari.UI.showToast('Announcement deleted.');
    } else if (action === 'sync-live-now') {
      Solari.Store.fetchCloudState({ forceRender: true }).then(function () {
        Solari.UI.showToast('Synced live status.');
      });
    } else if (action === 'wfm-sched-mode') {
      Solari.Views.WFM.setScheduleMode(target.dataset.mode);
      Solari.UI.renderAll();
    } else if (action === 'wfm-sched-prev') {
      var modeNow = target.closest('.page-header') ? 7 : 7;
      Solari.Views.WFM.shiftScheduleOffset(-modeNow);
      Solari.UI.renderAll();
    } else if (action === 'wfm-sched-today') {
      Solari.Views.WFM.resetScheduleOffset();
      Solari.UI.renderAll();
    } else if (action === 'wfm-sched-next') {
      Solari.Views.WFM.shiftScheduleOffset(7);
      Solari.UI.renderAll();
    } else if (action === 'wfm-sched-drill') {
      openScheduleDrillDownPopup(target.dataset.empId, target.dataset.cutoffKey && target.dataset.cutoffKey !== 'All' ? { cutoffKey: target.dataset.cutoffKey } : undefined);
    } else if (action === 'wfm-sched-drill-clear') {
      Solari.Views.WFM.setScheduleEmployeeFilter('');
      Solari.UI.renderAll();
    } else if (action === 'wfm-sched-copy') {
      if (Solari.Views.WFM && Solari.Views.WFM.setCopiedScheduleId) {
        Solari.Views.WFM.setCopiedScheduleId(target.dataset.schedId);
        Solari.UI.renderAll();
        Solari.UI.showToast('Schedule copied. Click Paste on any day cell or drag shifts to move.');
      }
    } else if (action === 'wfm-sched-paste') {
      var copiedId = Solari.Views.WFM && Solari.Views.WFM.getCopiedScheduleId ? Solari.Views.WFM.getCopiedScheduleId() : '';
      var pasteRes = Solari.Store.copyPasteScheduleEntry(copiedId, target.dataset.dateKey, target.dataset.empId || '');
      if (pasteRes && pasteRes.blockedByHoliday && Solari.Store.isSupervisorOrUp()) {
        var phName = (pasteRes.holiday && pasteRes.holiday.name) || 'Holiday';
        if (global.confirm(target.dataset.dateKey + ' is a recorded holiday (' + phName + ').\n\nApply Holiday Exemption and paste shift anyway?')) {
          pasteRes = Solari.Store.copyPasteScheduleEntry(copiedId, target.dataset.dateKey, target.dataset.empId || '', { allowHoliday: true });
          Solari.UI.showToast(pasteRes.ok ? ('Pasted shift onto ' + target.dataset.dateKey + ' (★ Holiday Exempt).') : pasteRes.error);
        } else {
          Solari.UI.showToast('Paste canceled (holiday kept blocked).');
        }
      } else {
        Solari.UI.showToast(pasteRes.ok ? ('Pasted shift onto ' + target.dataset.dateKey + '.') : pasteRes.error);
      }
    } else if (action === 'open-holiday-exempt-sched') {
      openScheduleModal(null, target.dataset.empId || '', target.dataset.dateKey || '', { holidayExempt: true });
    } else if (action === 'wfm-sched-clear-copy') {
      if (Solari.Views.WFM && Solari.Views.WFM.setCopiedScheduleId) {
        Solari.Views.WFM.setCopiedScheduleId('');
        Solari.UI.renderAll();
      }
    } else if (action === 'open-swap-modal') {
      openSwapModal({ schedId: target.dataset.schedId, dateKey: target.dataset.dateKey, empId: target.dataset.empId });
    } else if (action === 'swap-approve') {
      Solari.Store.updateScheduleSwapStatus(target.dataset.swapId, 'Approved');
      Solari.UI.showToast('Schedule swap / coverage approved.');
    } else if (action === 'swap-decline') {
      Solari.Store.updateScheduleSwapStatus(target.dataset.swapId, 'Declined');
      Solari.UI.showToast('Schedule swap / coverage declined.');
    } else if (action === 'open-holiday-modal') {
      openHolidayModal();
    } else if (action === 'delete-custom-holiday') {
      var delHolRes = Solari.Store.deleteCustomHoliday(target.dataset.holId);
      Solari.UI.showToast(delHolRes && delHolRes.ok ? 'Removed custom holiday.' : ((delHolRes && delHolRes.error) || 'Remove failed.'));
      if (document.getElementById('form-add-holiday')) openHolidayModal();
    } else if (action === 'open-schedule-modal') {
      openScheduleModal();
    } else if (action === 'open-edit-schedule-modal') {
      openScheduleModal(target.dataset.schedId);
    } else if (action === 'delete-schedule') {
      if (!Solari.Store.isManagerOrUp()) return Solari.UI.showToast('Only Managers and up can delete schedules.');
      Solari.Store.deleteScheduleShift(target.dataset.schedId);
      Solari.UI.showToast('Schedule deleted.');
    } else if (action === 'tc-toggle-client') {
      if (Solari.Views.Approvals && Solari.Views.Approvals.toggleClientNode) {
        Solari.Views.Approvals.toggleClientNode(target.dataset.tcKey);
        Solari.UI.renderAll();
      }
    } else if (action === 'tc-toggle-wf') {
      if (Solari.Views.Approvals && Solari.Views.Approvals.toggleWorkflowNode) {
        Solari.Views.Approvals.toggleWorkflowNode(target.dataset.tcKey);
        Solari.UI.renderAll();
      }
    } else if (action === 'tc-expand-all') {
      if (Solari.Views.Approvals && Solari.Views.Approvals.expandAllTimecards) {
        Solari.Views.Approvals.expandAllTimecards();
        Solari.UI.renderAll();
      }
    } else if (action === 'tc-collapse-all') {
      if (Solari.Views.Approvals && Solari.Views.Approvals.collapseAllTimecards) {
        Solari.Views.Approvals.collapseAllTimecards(Solari.Store.getState());
        Solari.UI.renderAll();
      }
    } else if (action === 'pr-switch-tab' && Solari.Views.Payroll) {
      Solari.Views.Payroll.setTab(target.dataset.tab);
      Solari.UI.renderAll();
    } else if (action === 'pr-refresh-wise' && Solari.Views.Payroll) {
      refreshWisePayrollState();
    } else if (action === 'pr-open-wise-modal' && Solari.Views.Payroll) {
      if (!(Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())) {
        return Solari.UI.showToast('Wise Payroll Transfer is restricted to Executive / CEO / Admin access.');
      }
      openWisePayrollBatchModal();
    } else if (action === 'pr-open-wise-recipients' && Solari.Views.Payroll) {
      if (!(Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())) {
        return Solari.UI.showToast('Wise Recipient Sync is restricted to Executive / CEO / Admin access.');
      }
      openWiseRecipientsModal();
    } else if (action === 'pr-wise-pay-single' && Solari.Views.Payroll) {
      if (!(Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())) {
        return Solari.UI.showToast('Wise Payroll Transfer is restricted to Executive / CEO / Admin access.');
      }
      openWiseSingleTransferModal({
        empId: target.dataset.empId || '',
        cutoffKey: target.dataset.cutoffKey || '',
        paystubId: target.dataset.paystubId || '',
        amountPhp: Number(target.dataset.amountPhp || 0)
      });
    } else if (action === 'pr-wise-pay-draft' && Solari.Views.Payroll) {
      if (!(Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())) {
        return Solari.UI.showToast('Wise Payroll Transfer is restricted to Executive / CEO / Admin access.');
      }
      var wd = Solari.Views.Payroll.getState().psDraft;
      if (!wd) return Solari.UI.showToast('No payslip draft loaded.');
      var wdTot = Solari.Views.Payroll.computePayslipTotals(wd);
      openWiseSingleTransferModal({
        empId: wd.employeeId || '',
        cutoffKey: wd.cutoffKey || '',
        cutoffLabel: wd.payPeriod || wd.cutoffKey || '',
        paystubId: wd.paystubId || '',
        amountPhp: Number(wdTot.netPay || 0),
        draftRef: wd
      });
    } else if (action === 'pr-wise-pay-saved' && Solari.Views.Payroll) {
      if (!(Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp())) {
        return Solari.UI.showToast('Wise Payroll Transfer is restricted to Executive / CEO / Admin access.');
      }
      var wpPs = (Solari.Store.getState().payslips || []).find(function (p) { return p && p.paystubId === target.dataset.psId; });
      if (!wpPs) return Solari.UI.showToast('Saved payslip not found.');
      var wpTot = Solari.Views.Payroll.computePayslipTotals(wpPs);
      openWiseSingleTransferModal({
        empId: wpPs.employeeId || '',
        cutoffKey: wpPs.cutoffKey || '',
        cutoffLabel: wpPs.payPeriod || wpPs.cutoffKey || '',
        paystubId: wpPs.paystubId || '',
        amountPhp: Number(wpTot.netPay || 0),
        savedPayslipRef: wpPs
      });
    } else if (action === 'emp-sync-wise-single') {
      var wsEmpId = target.dataset.empId;
      if (!wsEmpId || !Solari.Store.syncWiseRecipients) return;
      var wsPayload = {
        employeeId: wsEmpId,
        wisePayoutMode: (document.getElementById('eo-wise-mode') || {}).value || 'wise_email',
        wiseEmail: ((document.getElementById('eo-wise-email') || {}).value || '').trim(),
        wiseTargetCurrency: (document.getElementById('eo-wise-currency') || {}).value || 'PHP',
        wiseBankCode: (document.getElementById('eo-wise-bank') || {}).value || '',
        wiseAccountNumber: ((document.getElementById('eo-wise-acct-num') || {}).value || '').trim(),
        wiseAccount: ((document.getElementById('eo-wise') || {}).value || '').trim(),
        wiseAccountHolder: ((document.getElementById('eo-wise-holder') || {}).value || '').trim()
      };
      if (Solari.Store.updateEmployeeWiseProfile) {
        Solari.Store.updateEmployeeWiseProfile(wsEmpId, wsPayload);
      }
      var wsOrigTxt = target.textContent;
      target.disabled = true;
      target.textContent = '⏳ Syncing…';
      Solari.Store.syncWiseRecipients({ employees: [wsPayload] }).then(function (sRes) {
        target.disabled = false;
        target.textContent = wsOrigTxt;
        if (sRes && sRes.ok && Array.isArray(sRes.results) && sRes.results[0]) {
          var r0 = sRes.results[0];
          if (Solari.Store.updateEmployeeWiseProfile) {
            Solari.Store.updateEmployeeWiseProfile(wsEmpId, {
              wisePayoutMode: r0.wisePayoutMode !== undefined ? r0.wisePayoutMode : wsPayload.wisePayoutMode,
              wiseEmail: r0.wiseEmail !== undefined ? r0.wiseEmail : wsPayload.wiseEmail,
              wiseTargetCurrency: r0.wiseTargetCurrency || wsPayload.wiseTargetCurrency,
              wiseBankCode: r0.wiseBankCode !== undefined ? r0.wiseBankCode : wsPayload.wiseBankCode,
              wiseAccountNumber: r0.wiseAccountNumber !== undefined ? r0.wiseAccountNumber : wsPayload.wiseAccountNumber,
              wiseRecipientId: r0.wiseRecipientId || '',
              wiseRecipientStatus: r0.status || '',
              wiseVerifiedAt: r0.wiseVerifiedAt || null,
              wiseLastError: r0.error || ''
            });
          }
          if (typeof refreshWisePayrollState === 'function') refreshWisePayrollState();
          Solari.UI.renderAll();
          if (r0.ok) {
            Solari.UI.showToast(
              r0.status === 'excluded'
                ? 'Employee marked excluded from Wise payroll.'
                : ('Wise recipient verified' + (r0.wiseRecipientId ? ' (' + r0.wiseRecipientId + ')' : '') + ' · ' + (sRes.liveSandboxConfigured ? 'Wise Sandbox API' : 'Simulator'))
            );
          } else {
            Solari.UI.showToast(r0.error || 'Wise recipient verification needs valid email or PH bank details.');
          }
        } else {
          Solari.UI.showToast((sRes && sRes.error) || 'Failed to sync Wise recipient.');
        }
      });
    } else if (action === 'ws-ops-tab' && Solari.Views.Workspace) {
      if (Solari.Views.Workspace.setOpsHubTab) Solari.Views.Workspace.setOpsHubTab(target.dataset.tab || 'workflows');
      Solari.UI.renderAll();
    } else if (action === 'ws-ops-corr-filter' && Solari.Views.Workspace) {
      if (Solari.Views.Workspace.setOpsCorrFilter) Solari.Views.Workspace.setOpsCorrFilter(target.dataset.filter || 'all');
      Solari.UI.renderAll();
    } else if (action === 'rc-toggle-drawer' && Solari.RingCentral) {
      Solari.RingCentral.toggleDrawer();
    } else if (action === 'rc-dial-input' && Solari.RingCentral) {
      var rcInp = document.getElementById(target.dataset.targetId || '');
      Solari.RingCentral.dialNumber(rcInp ? rcInp.value : '');
    } else if (action === 'open-pending-corr-modal') {
      maybeShowPendingJobCorrectionsModal({ trigger: 'manual', force: true });
    } else if (action === 'sup-corr-modal-snooze') {
      var _stSnz = Solari.Store.getState();
      _supCorrSnoozeUntil = Date.now() + 15 * 60 * 1000;
      _supCorrSnoozeMaxTs = ((_stSnz && _stSnz.ledgerCorrectionRequests) || []).reduce(function (mx, r) { return r && r.status === 'Pending' ? Math.max(mx, Number(r.requestedAt || 0)) : mx; }, 0);
      Solari.UI.closeModal();
      Solari.UI.showToast('Snoozed for 15 minutes. Banner remains active until cleared.');
    } else if (action === 'sup-corr-modal-open-ops') {
      Solari.UI.closeModal();
      if (Solari.Views.Workspace && Solari.Views.Workspace.setOpsHubTab) Solari.Views.Workspace.setOpsHubTab('corrections');
      Solari.UI.setView('agent-workspace');
    } else if (action === 'sup-corr-modal-approve') {
      var scId = target.dataset.reqId || '';
      var scNote = document.getElementById('sup-corr-note-' + scId);
      var scRes = Solari.Store.resolveLedgerCorrectionRequest(scId, 'Approved', scNote ? scNote.value : '');
      if (scRes && scRes.ok) {
        Solari.UI.showToast('Approved & applied correction for ' + ((scRes.request && scRes.request.refLabel) || 'record') + '.');
        Solari.UI.renderAll();
        if (!maybeShowPendingJobCorrectionsModal({ trigger: 'manual' })) {
          Solari.UI.closeModal();
          Solari.UI.showToast('All pending job correction requests cleared!');
        }
      } else {
        Solari.UI.showToast((scRes && scRes.error) || 'Failed to approve correction.');
      }
    } else if (action === 'sup-corr-modal-edit') {
      var sceId = target.dataset.reqId || '';
      var sceReq = (Solari.Store.getState().ledgerCorrectionRequests || []).find(function (r) { return r && r.id === sceId; });
      if (sceReq) openLedgerCorrectionModal(sceReq.ledgerType, sceReq.recordId, 'edit', sceReq);
    } else if (action === 'sup-corr-modal-reject') {
      var scrId = target.dataset.reqId || '';
      var scrNote = document.getElementById('sup-corr-note-' + scrId);
      var scrRes = Solari.Store.resolveLedgerCorrectionRequest(scrId, 'Rejected', scrNote ? scrNote.value : '');
      if (scrRes && scrRes.ok) {
        Solari.UI.showToast('Rejected correction request for ' + ((scrRes.request && scrRes.request.refLabel) || 'record') + '.');
        Solari.UI.renderAll();
        if (!maybeShowPendingJobCorrectionsModal({ trigger: 'manual' })) {
          Solari.UI.closeModal();
          Solari.UI.showToast('All pending job correction requests cleared!');
        }
      } else {
        Solari.UI.showToast((scrRes && scrRes.error) || 'Failed to reject correction.');
      }
    } else if (action === 'dash-hc-tab' && Solari.Views.Dashboards) {
      Solari.Views.Dashboards.setHcTab(target.dataset.tab || 'headcount');
      Solari.UI.renderAll();
    } else if (action === 'dash-abs-refresh') {
      if (Solari.Store && typeof Solari.Store.fetchCloudState === 'function') {
        Solari.Store.fetchCloudState({ full: true, forceRender: true }).then(function () {
          Solari.UI.renderAll();
          Solari.UI.showToast('Absenteeism & Undertime metrics refreshed.');
        });
      } else {
        Solari.UI.renderAll();
        Solari.UI.showToast('Absenteeism & Undertime metrics refreshed.');
      }
    } else if (action === 'dash-abs-export-csv' && Solari.Views.Dashboards) {
      Solari.Views.Dashboards.exportAbsenteeismCsv(Solari.Store.getState());
      Solari.UI.showToast('Exported Absenteeism & Undertime CSV.');
    } else if (action === 'dash-hc-reset-filters' && Solari.Views.Dashboards && Solari.Views.Dashboards.resetHcFilters) {
      Solari.Views.Dashboards.resetHcFilters();
      Solari.UI.renderAll();
    } else if (action === 'dash-hc-refresh') {
      if (Solari.Store && typeof Solari.Store.fetchCloudState === 'function') {
        Solari.Store.fetchCloudState({ full: true, forceRender: true }).then(function () {
          Solari.UI.renderAll();
          Solari.UI.showToast('Headcount metrics refreshed.');
        });
      } else {
        Solari.UI.renderAll();
        Solari.UI.showToast('Headcount metrics refreshed.');
      }
    } else if (action === 'dash-hc-drill' && Solari.Views.Dashboards) {
      Solari.Views.Dashboards.openDrilldownModal(Solari.Store.getState(), target.dataset.kind, target.dataset.key);
    } else if (action === 'dash-hc-open-emp' && Solari.Views.Employees) {
      var dEmpId = target.dataset.empId;
      Solari.UI.closeModal();
      Solari.UI.setView('emp-directory');
      Solari.Views.Employees.openProfile(dEmpId);
      Solari.UI.renderAll();
    } else if (action === 'emp-dir-reset' && Solari.Views.Employees) {
      if (Solari.Views.Employees.resetDirFilters) {
        Solari.Views.Employees.resetDirFilters();
        Solari.UI.renderAll();
      }
    } else if (action === 'pr-toggle-client' && Solari.Views.Payroll) {
      Solari.Views.Payroll.toggleClient(target.dataset.prKey);
      Solari.UI.renderAll();
    } else if (action === 'pr-toggle-wf' && Solari.Views.Payroll) {
      Solari.Views.Payroll.toggleWorkflow(target.dataset.prKey);
      Solari.UI.renderAll();
    } else if (action === 'pr-open-payslip' && Solari.Views.Payroll) {
      Solari.Views.Payroll.openPayslipFor(Solari.Store.getState(), target.dataset.empId, target.dataset.cutoffKey);
      Solari.UI.renderAll();
    } else if (action === 'pr-bulk-approve-cutoff' && Solari.Views.Payroll) {
      var coBulk = Solari.Views.Payroll.computeCutoffPayrollData(Solari.Store.getState(), Solari.Views.Payroll.getState().cutoffKey);
      var bulkRes = Solari.Store.approveShiftsBulk ? Solari.Store.approveShiftsBulk(coBulk.readiness.unapprovedShiftIds) : { ok: false };
      Solari.UI.showToast(bulkRes.ok ? ('Approved ' + bulkRes.count + ' pending shift(s) for cut-off.') : (bulkRes.error || 'Unable to bulk approve.'));
    } else if (action === 'pr-export-csv' && Solari.Views.Payroll) {
      Solari.Views.Payroll.exportPayrollRegisterCsv(Solari.Store.getState());
      Solari.UI.showToast('Exported Payroll Register CSV.');
    } else if (action === 'pr-export-xlsx' && Solari.Views.Payroll) {
      if (Solari.Views.Payroll.exportPayrollRegisterXlsx) {
        Solari.Views.Payroll.exportPayrollRegisterXlsx(Solari.Store.getState());
        Solari.UI.showToast('Exported Payroll Register Excel (.xlsx).');
      } else {
        Solari.UI.showToast('Excel exporter unavailable.');
      }
    } else if (action === 'pr-finalize-run' && Solari.Views.Payroll) {
      var stFin = Solari.Store.getState();
      var coFin = Solari.Views.Payroll.computeCutoffPayrollData(stFin, Solari.Views.Payroll.getState().cutoffKey);
      var totPayMsFin = 0, totAppMsFin = 0, totOutPhpFin = 0;
      Object.keys(coFin.clientMap).forEach(function (cn) {
        totPayMsFin += coFin.clientMap[cn].totalPayableMs;
        totAppMsFin += coFin.clientMap[cn].approvedMs;
        totOutPhpFin += coFin.clientMap[cn].payoutPhp;
      });
      var finRes = Solari.Store.savePayrollRun({
        cutoffKey: coFin.cutoffKey,
        cutoffLabel: coFin.cutoffLabel,
        totalPayableHours: Number((totPayMsFin / 3600000).toFixed(2)),
        approvedHours: Number((totAppMsFin / 3600000).toFixed(2)),
        totalPayoutPhp: Number(totOutPhpFin.toFixed(2)),
        status: 'Finalized & Locked'
      });
      Solari.UI.showToast(finRes.ok ? ('Payroll Run finalized & locked for ' + coFin.cutoffLabel + '.') : finRes.error);
    } else if (action === 'pr-final-approve-all' && Solari.Views.Payroll) {
      var stFa = Solari.Store.getState();
      var coKeyFa = Solari.Views.Payroll.getState().cutoffKey;
      var coFa = Solari.Views.Payroll.computeCutoffPayrollData(stFa, coKeyFa);
      if (!global.confirm('Grant Final Approval for ' + coFa.cutoffLabel + '?\n\nThis will finalize & lock the cut-off, approve all eligible paystubs (based on approved hours & approved OT only), and automatically email paystubs to employees.')) return;
      var totPayMsFa = 0, totAppMsFa = 0, totOutPhpFa = 0;
      Object.keys(coFa.clientMap).forEach(function (cn) {
        totPayMsFa += coFa.clientMap[cn].totalPayableMs;
        totAppMsFa += coFa.clientMap[cn].approvedMs;
        totOutPhpFa += coFa.clientMap[cn].payoutPhp;
      });
      Solari.Store.savePayrollRun({
        cutoffKey: coFa.cutoffKey,
        cutoffLabel: coFa.cutoffLabel,
        totalPayableHours: Number((totPayMsFa / 3600000).toFixed(2)),
        approvedHours: Number((totAppMsFa / 3600000).toFixed(2)),
        totalPayoutPhp: Number(totOutPhpFa.toFixed(2)),
        status: 'Final Approved & Emailed'
      });
      var empTargets = (stFa.employees || []).filter(function (eFa) {
        if (!eFa || eFa.status === 'Terminated' || eFa.status === 'Revoked') return false;
        var erFa = coFa.empRollup && coFa.empRollup[eFa.id];
        return Boolean(erFa && (erFa.approvedMs > 0 || erFa.approvedOtMs > 0 || erFa.slHours > 0 || erFa.ptoHours > 0));
      });
      if (!empTargets.length) {
        Solari.UI.showToast('Payroll finalized. No employees had approved hours/OT to email in this cut-off.');
        return;
      }
      Solari.UI.showToast('Finalizing ' + empTargets.length + ' paystub(s) & sending automated emails...');
      Promise.all(empTargets.map(function (eFa) {
        var drFa = Solari.Views.Payroll.buildPayslipDraftForEmployee(stFa, eFa.id, coFa.cutoffKey, 'approved');
        return drFa && Solari.Store.finalizePayslipApproval
          ? Solari.Store.finalizePayslipApproval(drFa)
          : Promise.resolve({ ok: false, emailSent: false });
      })).then(function (results) {
        var sentCnt = results.filter(function (r) { return r && r.emailSent; }).length;
        var okCnt = results.filter(function (r) { return r && r.ok; }).length;
        Solari.UI.showToast('Final Approved ' + okCnt + ' paystub(s) · ' + sentCnt + '/' + results.length + ' email(s) dispatched.');
        Solari.UI.renderAll();
      });
    } else if (action === 'pr-batch-payslips' && Solari.Views.Payroll) {
      var stBat = Solari.Store.getState();
      var coKeyBat = Solari.Views.Payroll.getState().cutoffKey;
      var genCnt = 0;
      (stBat.employees || []).forEach(function (eBat) {
        if (!eBat) return;
        var dr = Solari.Views.Payroll.buildPayslipDraftForEmployee(stBat, eBat.id, coKeyBat, 'approved');
        if (dr && Solari.Store.savePayslip(dr).ok) genCnt++;
      });
      Solari.Views.Payroll.setTab('payslip');
      Solari.UI.renderAll();
      Solari.UI.showToast('Generated ' + genCnt + ' payslip(s) for cut-off.');
    } else if (action === 'ps-reload-auto' && Solari.Views.Payroll) {
      var psSt = Solari.Views.Payroll.getState();
      Solari.Views.Payroll.setPayslipSelector(Solari.Store.getState(), psSt.psEmployeeId, psSt.psCutoffKey, psSt.psHoursBasis);
      Solari.UI.renderAll();
      Solari.UI.showToast('Recalculated payslip from cut-off timecards.');
    } else if (action === 'ps-print-pdf' && Solari.Views.Payroll) {
      Solari.Views.Payroll.printCurrentPayslip();
    } else if (action === 'ps-save-draft' && Solari.Views.Payroll) {
      var curDr = Solari.Views.Payroll.getState().psDraft;
      var savePs = curDr ? Solari.Store.savePayslip(curDr) : { ok: false, error: 'No payslip draft loaded.' };
      Solari.UI.showToast(savePs.ok ? ('Saved Paystub ' + curDr.paystubId + ' to history.') : savePs.error);
    } else if (action === 'ps-final-approve' && Solari.Views.Payroll) {
      var curFaDr = Solari.Views.Payroll.getState().psDraft;
      if (!curFaDr) return Solari.UI.showToast('No payslip draft loaded.');
      var faEmp = (Solari.Store.getState().employees || []).find(function (e) { return e && e.id === curFaDr.employeeId; });
      var faEmail = curFaDr.employeeEmail || (faEmp && faEmp.email) || 'No email on file';
      var faTot = Solari.Views.Payroll.computePayslipTotals(curFaDr);
      if (!global.confirm('Grant Final Approval for ' + curFaDr.employeeName + ' (' + curFaDr.payPeriod + ')?\nNet Take-Home Pay: ₱' + Number(faTot.netPay || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\n\nAn automated paystub email will be sent to: ' + faEmail)) return;
      Solari.UI.showToast('Finalizing paystub & emailing ' + faEmail + '...');
      Solari.Store.finalizePayslipApproval(curFaDr).then(function (faRes) {
        if (faRes && faRes.record) {
          Solari.Views.Payroll.getState().psDraft = Object.assign({}, faRes.record);
        }
        Solari.UI.renderAll();
        if (faRes && faRes.emailSent) {
          Solari.UI.showToast('Final Approved & paystub emailed to ' + faEmail + '.');
        } else {
          Solari.UI.showToast('Paystub Final Approved · Email note: ' + ((faRes && faRes.error) || 'Not dispatched.'));
        }
      });
    } else if (action === 'ps-final-approve-saved' && Solari.Views.Payroll) {
      var savedPs = (Solari.Store.getState().payslips || []).find(function (p) { return p && p.paystubId === target.dataset.psId; });
      if (!savedPs) return Solari.UI.showToast('Saved payslip not found.');
      var savedEmp = (Solari.Store.getState().employees || []).find(function (e) { return e && e.id === savedPs.employeeId; });
      var savedEmail = savedPs.employeeEmail || (savedEmp && savedEmp.email) || 'No email on file';
      if (!global.confirm('Grant Final Approval & email Paystub ' + savedPs.paystubId + ' to ' + savedPs.employeeName + ' (' + savedEmail + ')?')) return;
      Solari.UI.showToast('Finalizing & emailing paystub to ' + savedEmail + '...');
      Solari.Store.finalizePayslipApproval(savedPs).then(function (faRes) {
        Solari.UI.renderAll();
        if (faRes && faRes.emailSent) {
          Solari.UI.showToast('Final Approved & emailed ' + savedPs.paystubId + ' to ' + savedEmail + '.');
        } else {
          Solari.UI.showToast('Final Approved · Email note: ' + ((faRes && faRes.error) || 'Not dispatched.'));
        }
      });
    } else if (action === 'ps-load-saved' && Solari.Views.Payroll) {
      if (Solari.Views.Payroll.loadSavedPayslip(Solari.Store.getState(), target.dataset.psId)) {
        Solari.UI.renderAll();
      }
    } else if (action === 'ps-print-saved' && Solari.Views.Payroll) {
      Solari.Views.Payroll.printSavedPayslip(Solari.Store.getState(), target.dataset.psId);
    } else if (action === 'ps-delete-saved' && Solari.Views.Payroll) {
      Solari.Store.deletePayslip(target.dataset.psId);
      Solari.UI.showToast('Removed payslip from history.');
    } else if (action === 'open-timecard-modal') {
      openTimecardModal(target.dataset.empId, target.dataset.cutoffKey);
    } else if (action === 'tc-approve-all') {
      if (!activeTimecardCtx || !Solari.Views.Approvals || !Solari.Views.Approvals.buildTimecardModalData) return;
      var tcDataApp = Solari.Views.Approvals.buildTimecardModalData(Solari.Store.getState(), activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
      var tcAppRes = Solari.Store.approveShiftsBulk(tcDataApp.pendingShiftIds);
      Solari.UI.showToast(tcAppRes.ok ? ('Approved ' + tcAppRes.count + ' shift(s) in cut-off.') : tcAppRes.error);
      openTimecardModal(activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
    } else if (action === 'tc-signoff-all') {
      if (!activeTimecardCtx || !Solari.Views.Approvals || !Solari.Views.Approvals.buildTimecardModalData) return;
      var tcDataSo = Solari.Views.Approvals.buildTimecardModalData(Solari.Store.getState(), activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
      var toSign = tcDataSo.unsignedShiftIds.length ? tcDataSo.unsignedShiftIds : tcDataSo.shiftIds;
      var tcSoRes = Solari.Store.signOffShiftsBulk(toSign, 'Cut-off billable hours verified & signed off');
      Solari.UI.showToast(tcSoRes.ok ? ('Signed off ' + tcSoRes.count + ' shift(s).') : tcSoRes.error);
      openTimecardModal(activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
    } else if (action === 'open-shift-details-modal') {
      openShiftDetailsModal(target.dataset.shiftId, target.dataset.fromTimecard === '1');
    } else if (action === 'open-edit-shift-modal') {
      openEditShiftModal(target.dataset.shiftId);
    } else if (action === 'open-timeclock-mod-modal') {
      openTimeclockModModal(target.dataset.shiftId);
    } else if (action === 'open-billable-signoff-modal') {
      openBillableSignOffModal(target.dataset.shiftId, target.dataset.fromTimecard === '1');
    } else if (action === 'open-payroll-dispute-modal') {
      openPayrollDisputeModal();
    } else if (action === 'open-dispute-review-modal') {
      openDisputeReviewModal(target.dataset.disputeId);
    } else if (action === 'mod-approve') {
      var modAppRes = Solari.Store.resolveTimeclockModification(target.dataset.modId, 'Approved', 'Approved & applied to timesheet');
      Solari.UI.showToast(modAppRes.ok ? 'Timecard correction approved & applied.' : modAppRes.error);
    } else if (action === 'mod-decline') {
      var modDecRes = Solari.Store.resolveTimeclockModification(target.dataset.modId, 'Declined', 'Declined by Manager');
      Solari.UI.showToast(modDecRes.ok ? 'Timecard correction declined.' : modDecRes.error);
    } else if (action === 'ts-approve') {
      Solari.Store.setShiftApprovalStatus(target.dataset.shiftId, 'Approved');
      Solari.UI.showToast('Timesheet approved.');
      if (document.querySelector('[data-timecard-modal="1"]') && activeTimecardCtx) {
        openTimecardModal(activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
      }
    } else if (action === 'ts-reject') {
      Solari.Store.setShiftApprovalStatus(target.dataset.shiftId, 'Rejected');
      Solari.UI.showToast('Timesheet rejected.');
      if (document.querySelector('[data-timecard-modal="1"]') && activeTimecardCtx) {
        openTimecardModal(activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
      }
    } else if (action === 'ts-approve-excess' || action === 'ts-decline-excess') {
      var exApproved = action === 'ts-approve-excess';
      var exRes = Solari.Store.approveShiftExcessHours
        ? Solari.Store.approveShiftExcessHours(target.dataset.shiftId, exApproved)
        : { ok: false, error: 'Excess approval helper unavailable.' };
      Solari.UI.showToast(exRes && exRes.ok
        ? (exApproved ? 'Approved billable hours exceeding 8h.' : 'Excess hours declined (capped at 8h).')
        : ((exRes && exRes.error) || 'Could not update excess approval.'));
      if (document.querySelector('[data-timecard-modal="1"]') && activeTimecardCtx) {
        openTimecardModal(activeTimecardCtx.empId, activeTimecardCtx.cutoffKey);
      }
    } else if (action === 'toggle-billable') {
      if (!Solari.Store.hasPermission('edit_billable')) return Solari.UI.showToast('Permission denied.');
      Solari.Store.toggleShiftBillable(target.dataset.shiftId);
      Solari.UI.showToast('Updated billable status.');
    } else if (action === 'open-apply-ot-modal') {
      openApplyOtModal(target.dataset.shiftId);
    } else if (action === 'cancel-ot-request') {
      if (!global.confirm('Cancel and withdraw this submitted OT request?')) return;
      var cOtRes = Solari.Store.cancelOvertimeRequest ? Solari.Store.cancelOvertimeRequest(target.dataset.shiftId) : { ok: false, error: 'Unavailable.' };
      Solari.UI.showToast(cOtRes && cOtRes.ok ? 'OT request cancelled.' : ((cOtRes && cOtRes.error) || 'Unable to cancel OT request.'));
    } else if (action === 'delete-ot-request') {
      if (!Solari.Store.isSupervisorOrUp()) return Solari.UI.showToast('Only Supervisor and above can delete OT requests.');
      if (!global.confirm('Delete this OT request permanently? This will recalculate billable hours and payroll totals.')) return;
      var dOtRes = Solari.Store.deleteOvertimeRequest ? Solari.Store.deleteOvertimeRequest(target.dataset.shiftId) : { ok: false, error: 'Unavailable.' };
      Solari.UI.showToast(dOtRes && dOtRes.ok ? 'OT request deleted.' : ((dOtRes && dOtRes.error) || 'Unable to delete OT request.'));
    } else if (action === 'approve-ot-request' || action === 'reject-ot-request') {
      var otAppFlag = action === 'approve-ot-request';
      var otRevRes = Solari.Store.approveShiftExcessHours ? Solari.Store.approveShiftExcessHours(target.dataset.shiftId, otAppFlag) : { ok: false, error: 'Unavailable.' };
      Solari.UI.showToast(otRevRes && otRevRes.ok
        ? (otAppFlag ? 'OT request approved (exempt from 40h billable lock).' : 'OT request rejected.')
        : ((otRevRes && otRevRes.error) || 'Unable to review OT request.'));
    } else if (action === 'delete-shift') {
      if (!Solari.Store.hasPermission('delete_shift') && !Solari.Store.isSupervisorOrUp()) return Solari.UI.showToast('Permission denied.');
      if (!global.confirm('Delete this logged timeclock entry? All shift totals, billables, and payroll figures will update immediately.')) return;
      Solari.Store.deleteShift(target.dataset.shiftId);
      Solari.UI.showToast('Shift deleted.');
    } else if (action === 'pto-approve') {
      if (!Solari.Store.hasPermission('approve_pto')) return Solari.UI.showToast('Permission denied.');
      Solari.Store.updatePtoStatus(target.dataset.ptoId, 'Approved');
      Solari.UI.showToast('PTO request approved.');
    } else if (action === 'pto-decline') {
      if (!Solari.Store.hasPermission('approve_pto')) return Solari.UI.showToast('Permission denied.');
      Solari.Store.updatePtoStatus(target.dataset.ptoId, 'Declined');
      Solari.UI.showToast('PTO request declined.');
    } else if (action === 'notify-all-prev-day') {
      if (!Solari.Store.hasPermission('dispatch_alerts')) return Solari.UI.showToast('Permission denied.');
      var list = Solari.Store.dispatchAllAgentsPreviousDayNotifications();
      var activeNotif = list.find(function (n) { return n.employeeId === emp.id; });
      if (activeNotif) maybeShowBrowserNotification(activeNotif.title, activeNotif.message);
      Solari.UI.showToast('Dispatched previous-day total hours alerts to all ' + list.length + ' agents.');
    } else if (action === 'notify-single-prev-day' || action === 'notify-agent-id') {
      var targetId = target.dataset.empId || emp.id;
      var n = Solari.Store.ensurePreviousDayNotificationForEmployee(targetId, true);
      Solari.Store.save();
      Solari.UI.renderAll();
      if (n) {
        maybeShowBrowserNotification(n.title, n.message);
        Solari.UI.showToast('Sent yesterday\'s hours alert to ' + n.employeeName + '.');
      }
    } else if (action === 'mark-alert-read') {
      Solari.Store.markNotificationRead(target.dataset.notifId);
    } else if (action === 'mark-all-alerts-read') {
      Solari.Store.markAllNotificationsRead(Solari.Store.hasPermission('dispatch_alerts') ? null : emp.id);
      Solari.UI.showToast('Marked alerts as read.');
    } else if (action === 'enable-desktop-notify') {
      if ('Notification' in global) {
        global.Notification.requestPermission().then(function (perm) {
          Solari.UI.renderAll();
          Solari.UI.showToast('Browser notification permission: ' + perm);
        });
      }
    } else if (action === 'emp-subtab') {
      Solari.Views.Employees.setSubTab(target.dataset.tab);
      Solari.UI.renderAll();
    } else if (action === 'emp-open-profile') {
      Solari.Views.Employees.openProfile(target.dataset.empId);
      Solari.UI.renderAll();
    } else if (action === 'emp-back-dir' || action === 'emp-backdrop-close') {
      Solari.Views.Employees.closeProfile();
      Solari.UI.renderAll();
    } else if (action === 'emp-profile-tab') {
      Solari.Views.Employees.setProfileTab(target.dataset.tab);
      Solari.UI.renderAll();
    } else if (action === 'emp-offboard-add-acct') {
      var customAcctEl = document.getElementById('offb-custom-acct-input');
      var acctBox = document.getElementById('offb-client-accts-list');
      var valAcct = customAcctEl ? customAcctEl.value.trim() : '';
      if (!valAcct) {
        Solari.UI.showToast('Enter a client account or login name to add.');
        return;
      }
      if (acctBox) {
        var lbl = document.createElement('label');
        lbl.style.cssText = 'display:flex; align-items:center; gap:7px; font-size:12.5px; cursor:pointer;';
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'offb-acct-cb';
        cb.value = valAcct;
        cb.checked = true;
        var sp = document.createElement('span');
        sp.textContent = valAcct;
        lbl.appendChild(cb);
        lbl.appendChild(sp);
        acctBox.appendChild(lbl);
      }
      if (customAcctEl) customAcctEl.value = '';
      refreshOffboardingPreviewFromForm();
    } else if (action === 'emp-offboard-refresh-preview') {
      refreshOffboardingPreviewFromForm();
    } else if (action === 'emp-offboard-send-email') {
      var offEmpId = target.dataset.empId || '';
      var offPayload = collectOffboardingFormPayload();
      if (!offPayload) return;
      target.disabled = true;
      Solari.UI.showToast('Sending client offboarding email...');
      Solari.Store.sendOffboardingEmail(offEmpId, offPayload).then(function (res) {
        target.disabled = false;
        if (res && res.ok) {
          Solari.UI.showToast('Client offboarding email sent to ' + ((res.recipients || []).join(', ') || 'configured recipients') + ' via ' + (res.provider || 'mailer') + '!');
          Solari.UI.renderAll();
        } else {
          Solari.UI.showToast((res && res.error) || 'Failed to send client offboarding email.');
        }
      });
    } else if (action === 'emp-offboard-reactivate') {
      var reEmpId = target.dataset.empId || '';
      if (!global.confirm('Restore Active employment status and re-enable ERP access for this employee?')) return;
      var reRes = Solari.Store.reactivateOffboardedEmployee(reEmpId);
      if (reRes && reRes.ok) {
        Solari.UI.showToast('Employee restored to Active status and ERP access re-enabled.');
        Solari.UI.renderAll();
      } else {
        Solari.UI.showToast((reRes && reRes.error) || 'Unable to reactivate employee.');
      }
    } else if (action === 'open-comp-modal') {
      openCompModal();
    } else if (action === 'comp-approve') {
      Solari.Store.updateCompensationStatus(target.dataset.compId, 'Approved');
      Solari.UI.showToast('Compensation request approved.');
    } else if (action === 'comp-decline') {
      Solari.Store.updateCompensationStatus(target.dataset.compId, 'Declined');
      Solari.UI.showToast('Compensation request declined.');
    } else if (action === 'open-req-modal') {
      openReqModal(null);
    } else if (action === 'open-edit-req-modal') {
      var editReq = (Solari.Store.getState().requisitions || []).find(function (r) { return r.id === target.dataset.reqId; });
      if (editReq) openReqModal(editReq);
    } else if (action === 'delete-req') {
      if (Solari.Store.deleteRequisition(target.dataset.reqId)) {
        Solari.UI.showToast('Requisition deleted.');
        refreshOpenReqDetailsModal(target.dataset.reqId);
      }
    } else if (action === 'open-req-details-modal') {
      openReqDetailsModal(target.dataset.reqId);
    } else if (action === 'open-cand-modal') {
      openCandModal();
    } else if (action === 'delete-cand') {
      if (Solari.Store.deleteCandidate(target.dataset.candId)) {
        Solari.UI.showToast('Candidate removed from ATS.');
      }
      refreshOpenCandidateDetailsModal(target.dataset.candId);
    } else if (action === 'open-cand-details-modal') {
      openCandidateDetailsModal(target.dataset.candId);
    } else if (action === 'close-modal') {
      Solari.UI.closeModal();
    } else if (action === 'open-exam-modal') {
      openExamModal(target.dataset.candId);
    } else if (action === 'cand-approve-exam') {
      Solari.Store.reviewCandidateExam(target.dataset.candId, 'Approved');
      Solari.UI.showToast('Candidate exam approved.');
      refreshOpenCandidateDetailsModal(target.dataset.candId);
    } else if (action === 'cand-reject-exam') {
      Solari.Store.reviewCandidateExam(target.dataset.candId, 'Rejected');
      Solari.UI.showToast('Candidate exam rejected.');
      refreshOpenCandidateDetailsModal(target.dataset.candId);
    } else if (action === 'open-contract-modal') {
      openContractModal(target.dataset.candId);
    } else if (action === 'open-contract-bridge-setup') {
      openGoogleContractBridgeModal(null, null, null);
    } else if (action === 'cand-send-confirmation-email') {
      var confCandId = target.dataset.candId;
      if (confCandId && Solari.Store.sendApplicantConfirmationEmail) {
        Solari.UI.showToast('Sending application confirmation email...');
        Solari.Store.sendApplicantConfirmationEmail(confCandId).then(function (cRes) {
          if (cRes && cRes.emailSent) {
            Solari.UI.showToast('Confirmation email sent via ' + (cRes.provider === 'cloudflare_email_service' ? 'Cloudflare Email' : (cRes.provider || 'mailer')) + '!');
          } else {
            Solari.UI.showToast('Confirmation email failed: ' + ((cRes && cRes.error) || 'Unable to deliver.'));
          }
          refreshOpenCandidateDetailsModal(confCandId);
        });
      }
    } else if (action === 'open-interview-ai-prompt') {
      openInterviewStageAiPromptModal(target.dataset.candId);
    } else if (action === 'prompt-send-ai-interview') {
      var pCandId = target.dataset.candId;
      var pMode = target.dataset.sendMode || 'generate_and_email';
      var pLvlSel = document.getElementById('prompt-ai-level');
      var pLevel = pLvlSel ? pLvlSel.value : 'agent';
      if (pCandId && Solari.Store.createAiInterviewSession) {
        target.disabled = true;
        var origTxt = target.textContent;
        target.textContent = pMode === 'generate_and_email' ? '⏳ Generating & Sending…' : '⏳ Generating Link…';
        Solari.Store.createAiInterviewSession(pCandId, {
          level: pLevel,
          moveAppliedToScreening: false
        }).then(function (aiRes) {
          if (!aiRes || !aiRes.ok) {
            target.disabled = false;
            target.textContent = origTxt;
            Solari.UI.showToast((aiRes && aiRes.error) || 'Failed to generate AI Interview link.');
            return;
          }
          if (pMode === 'generate_and_email' && Solari.Store.sendAiInterviewInviteEmail) {
            return Solari.Store.sendAiInterviewInviteEmail(pCandId).then(function (eRes) {
              if (eRes && eRes.emailSent) {
                Solari.UI.showToast('AI Interview link generated (1 try · 24h expiry) and emailed to applicant!');
              } else {
                Solari.UI.showToast('Link generated, but email failed: ' + ((eRes && eRes.error) || 'Copy link manually.'));
              }
              openInterviewStageAiPromptModal(pCandId, { justSent: Boolean(eRes && eRes.emailSent) });
            });
          } else {
            Solari.UI.showToast('AI Interview link generated (1 try · 24h expiry).');
            openInterviewStageAiPromptModal(pCandId, { justSent: false });
          }
        });
      }
    } else if (action === 'cand-generate-ai-interview') {
      var aiCandId = target.dataset.candId;
      var aiLvlSel = document.getElementById('cand-ai-level');
      var aiMoveChk = document.getElementById('cand-ai-move-screening');
      var aiLevel = aiLvlSel ? aiLvlSel.value : 'agent';
      var aiMove = Boolean(aiMoveChk && aiMoveChk.checked);
      if (aiCandId && Solari.Store.createAiInterviewSession) {
        target.disabled = true;
        Solari.Store.createAiInterviewSession(aiCandId, {
          level: aiLevel,
          moveAppliedToScreening: aiMove
        }).then(function (aiRes) {
          target.disabled = false;
          if (aiRes && aiRes.ok) {
            Solari.UI.showToast('AI Interview link generated (' + aiLevel.toUpperCase() + ')' + (aiMove ? ' · moved to Screening.' : '.'));
          } else {
            Solari.UI.showToast((aiRes && aiRes.error) || 'Failed to generate AI Interview link.');
          }
          refreshOpenCandidateDetailsModal(aiCandId);
        });
      }
    } else if (action === 'cand-copy-ai-interview-link') {
      var cpCand = (Solari.Store.getState().candidates || []).find(function (c) { return c && c.id === target.dataset.candId; });
      var cpUrl = (cpCand && cpCand.aiInterview && cpCand.aiInterview.inviteUrl) || ((document.getElementById('cand-ai-invite-url') || {}).value) || '';
      if (cpUrl) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cpUrl);
          Solari.UI.showToast('Copied AI Interview link to clipboard!');
        } else {
          global.prompt('Copy AI Interview Link:', cpUrl);
        }
      }
    } else if (action === 'cand-email-ai-interview-invite') {
      var emCandId = target.dataset.candId;
      if (emCandId && Solari.Store.sendAiInterviewInviteEmail) {
        target.disabled = true;
        Solari.UI.showToast('Sending AI Interview invitation email...');
        Solari.Store.sendAiInterviewInviteEmail(emCandId).then(function (eRes) {
          target.disabled = false;
          if (eRes && eRes.emailSent) {
            Solari.UI.showToast('AI Interview invitation sent via ' + (eRes.provider === 'cloudflare_email_service' ? 'Cloudflare Email' : (eRes.provider || 'mailer')) + '!');
          } else {
            Solari.UI.showToast('Invite email failed: ' + ((eRes && eRes.error) || 'Unable to send.'));
          }
          refreshOpenCandidateDetailsModal(emCandId);
        });
      }
    } else if (action === 'ats-start-onboarding') {
      var stObCandId = target.dataset.candId;
      if (stObCandId && Solari.Store.startCandidateOnboarding) {
        target.disabled = true;
        target.textContent = '⏳ Starting…';
        Solari.Store.startCandidateOnboarding(stObCandId).then(function (res) {
          target.disabled = false;
          if (res && res.ok) {
            Solari.UI.showToast('🎓 Moved to Onboarding!' + (res.emailSent ? ' Invite email sent via Cloudflare Email.' : ' Copy/send invite link from Details modal.'));
          } else {
            Solari.UI.showToast((res && res.error) || 'Could not start onboarding.');
          }
          Solari.UI.renderAll();
          refreshOpenCandidateDetailsModal(stObCandId);
        });
      }
    } else if (action === 'cand-generate-onboarding') {
      var obCandId = target.dataset.candId;
      if (obCandId && Solari.Store.createOnboardingSession) {
        var obRole = (document.getElementById('cand-ob-role') || {}).value || 'Agent';
        var obTrack = (document.getElementById('cand-ob-track') || {}).value || 'ipermit-general';
        var obStart = (document.getElementById('cand-ob-start') || {}).value || '';
        var obChs = (document.getElementById('cand-ob-channels') || {}).value || '';
        target.disabled = true;
        Solari.Store.createOnboardingSession(obCandId, {
          roleTrack: obRole,
          clientTrack: obTrack,
          startDate: obStart,
          rocketChatChannels: obChs
        }).then(function (obRes) {
          target.disabled = false;
          if (obRes && obRes.ok) {
            Solari.UI.showToast('AI Onboarding link generated (' + obRole + ' · ' + obTrack + ')!');
          } else {
            Solari.UI.showToast((obRes && obRes.error) || 'Failed to generate AI Onboarding link.');
          }
          refreshOpenCandidateDetailsModal(obCandId);
        });
      }
    } else if (action === 'cand-copy-onboarding-link') {
      var obCpCand = (Solari.Store.getState().candidates || []).find(function (c) { return c && c.id === target.dataset.candId; });
      var obCpUrl = (obCpCand && obCpCand.aiOnboarding && obCpCand.aiOnboarding.inviteUrl) || ((document.getElementById('cand-ob-invite-url') || {}).value) || '';
      if (obCpUrl) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          Promise.resolve(navigator.clipboard.writeText(obCpUrl)).then(function () {
            Solari.UI.showToast('Copied AI Onboarding link to clipboard!');
          }).catch(function () { global.prompt('Copy Onboarding Link:', obCpUrl); });
        } else {
          global.prompt('Copy Onboarding Link:', obCpUrl);
        }
      }
    } else if (action === 'cand-email-onboarding-invite') {
      var obEmId = target.dataset.candId;
      if (obEmId && Solari.Store.sendOnboardingInviteEmail) {
        target.disabled = true;
        Solari.UI.showToast('Sending AI Onboarding invitation email...');
        Solari.Store.sendOnboardingInviteEmail(obEmId).then(function (eRes) {
          target.disabled = false;
          if (eRes && eRes.emailSent) {
            Solari.UI.showToast('AI Onboarding invitation sent via Cloudflare Email!');
          } else {
            Solari.UI.showToast('Onboarding invite email failed: ' + ((eRes && eRes.error) || 'Unable to send.'));
          }
          refreshOpenCandidateDetailsModal(obEmId);
        });
      }
    } else if (action === 'send-contract-google') {
      var gcCand = (Solari.Store.getState().candidates || []).find(function (c) { return c.id === target.dataset.candId; });
      if (gcCand && gcCand.contract) {
        Solari.UI.showToast('Sending Google Doc + Contract Email...');
        Solari.Store.sendCandidateContractWorkspaceEmail(gcCand.id, gcCand.contract).then(function (dRes) {
          if (dRes && dRes.ok && (dRes.emailSent || dRes.googleDocUrl)) {
            Solari.UI.showToast('Google Doc created & automated contract email sent!');
          } else {
            openGoogleContractBridgeModal(gcCand, gcCand.contract, dRes);
          }
        });
      }
    } else if (action === 'copy-signing-link') {
      var lnkCand = (Solari.Store.getState().candidates || []).find(function (c) { return c.id === target.dataset.candId; });
      if (lnkCand && lnkCand.contract && lnkCand.contract.signingUrl) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(lnkCand.contract.signingUrl);
          Solari.UI.showToast('Copied contractor E-Sign link.');
        } else {
          global.prompt('Copy Contractor E-Sign Link:', lnkCand.contract.signingUrl);
        }
      }
    } else if (action === 'open-ceo-sign-modal') {
      openCeoSignModal(target.dataset.candId);
    } else if (action === 'onboard-hired-cand') {
      var detailModalBeforeOnboard = document.querySelector('#modal-backdrop [data-ats-detail-modal-cand-id]');
      if (detailModalBeforeOnboard) Solari.UI.closeModal();
      linkAndRedirectHiredCandidate(target.dataset.candId);
    } else if (action === 'emp-view-att') {
      var vState = Solari.Store.getState();
      var viewEmp = (vState.employees || []).find(function (e) { return e.id === target.dataset.empId; });
      var viewAtt = viewEmp && Array.isArray(viewEmp.requirementAttachments)
        ? viewEmp.requirementAttachments[Number(target.dataset.attIdx) || 0]
        : null;
      if (viewEmp && viewAtt) {
        if (viewAtt.r2Key && Solari.Store.getSignedOnboardingDocUrl) {
          Solari.UI.showToast('Opening secure document…');
          Solari.Store.getSignedOnboardingDocUrl(viewAtt.r2Key).then(function (sRes) {
            var targetUrl = (sRes && sRes.ok && sRes.url) ? sRes.url : (viewAtt.url || '');
            if (targetUrl) {
              global.open(targetUrl, '_blank', 'noopener,noreferrer');
            } else {
              Solari.UI.showToast('Could not open document: ' + ((sRes && sRes.error) || 'Access denied or missing file.'));
            }
          });
        } else if (viewAtt.url && !viewAtt.data) {
          global.open(viewAtt.url, '_blank', 'noopener,noreferrer');
        } else if (viewAtt.signedName && viewAtt.acknowledgedAt && !viewAtt.data) {
          global.alert('RA 10173 & WFH Policy Consent\n\nEmployee: ' + (viewEmp.name || '') + '\nSigned Legal Name: ' + viewAtt.signedName + '\nAcknowledged: ' + new Date(viewAtt.acknowledgedAt).toLocaleString() + (viewAtt.category ? ('\nCategory: ' + viewAtt.category) : ''));
        } else if (viewAtt.data) {
          var dlLink = document.createElement('a');
          dlLink.href = viewAtt.data;
          dlLink.download = viewAtt.name || 'attachment';
          dlLink.target = '_blank';
          dlLink.rel = 'noopener noreferrer';
          document.body.appendChild(dlLink);
          dlLink.click();
          dlLink.remove();
        } else {
          var empMail = String(viewEmp.email || '').trim().toLowerCase();
          var empNameLower = String(viewEmp.name || '').trim().toLowerCase();
          var matchedCand = (vState.candidates || []).find(function (c) {
            if (!c) return false;
            if (viewAtt.candidateId && c.id === viewAtt.candidateId) return true;
            if (c.linkedEmployeeId === viewEmp.id) return true;
            if (empMail && String(c.email || '').trim().toLowerCase() === empMail) return true;
            return empNameLower && String(c.name || '').trim().toLowerCase() === empNameLower;
          });
          if (matchedCand && matchedCand.contract) {
            var mc = matchedCand.contract;
            var mcReq = (vState.requisitions || []).find(function (r) { return r.id === matchedCand.reqId; }) || {};
            var mcStipendInc = mc.includeInternetStipend !== undefined ? mc.includeInternetStipend : (Number(viewEmp.internetStipendAmount || mc.internetStipendAmount || 0) > 0);
            openFormalContractDocument({
              candidateId: matchedCand.id,
              candidateName: matchedCand.name || viewEmp.name,
              candidateEmail: mc.candidateEmail || matchedCand.email || viewEmp.email || '',
              contractorAddress: mc.contractorAddress || matchedCand.address || viewEmp.location || 'The Philippines',
              roleTitle: mc.roleTitle || mcReq.title || viewEmp.role || 'Independent Contractor',
              workflowName: mc.workflowName || mcReq.assignedWorkflow || viewEmp.role || 'Operations',
              engagementScope: mc.engagementScope || '',
              client: mc.client || mcReq.client || viewEmp.assignedClient || 'iPermit',
              skillset: mc.skillset || mcReq.skillset || 'Non-Voice',
              salaryOffered: Number(mc.salaryOffered || viewEmp.monthlyCompensation || mcReq.salaryOffered || 32000),
              includeInternetStipend: mcStipendInc,
              internetStipendAmount: mcStipendInc ? Number(mc.internetStipendAmount !== undefined ? mc.internetStipendAmount : (viewEmp.internetStipendAmount || 2000)) : 0,
              startDate: mc.startDate || viewEmp.hireDate || '',
              companyRep: (mc.companyRep && mc.companyRep !== 'JP Zapanta') ? mc.companyRep : 'Daryl Llorca',
              companyRepTitle: (mc.companyRepTitle && mc.companyRepTitle !== 'CEO' && mc.companyRepTitle !== 'CEO / Authorized Signatory') ? mc.companyRepTitle : 'Chief Executive Officer',
              signedByCandidate: mc.signedByCandidate || matchedCand.name || viewEmp.name,
              signedSignatureData: mc.signedSignatureData || '',
              ceoSignedBy: mc.ceoSignedBy || '',
              ceoSignatureData: mc.ceoSignatureData || '',
              ceoTitle: mc.ceoTitle || '',
              requireCeoSignature: mc.requireCeoSignature !== false,
              status: mc.status || 'Executed'
            });
          } else if (viewAtt.googleDocUrl || viewAtt.signingUrl) {
            global.open(viewAtt.googleDocUrl || viewAtt.signingUrl, '_blank', 'noopener,noreferrer');
          } else {
            var fbStipend = Math.max(0, Number(viewEmp.internetStipendAmount || 0));
            openFormalContractDocument({
              candidateId: viewEmp.id,
              candidateName: viewEmp.name,
              candidateEmail: viewEmp.email || '',
              contractorAddress: viewEmp.location || 'The Philippines',
              roleTitle: viewEmp.role || 'Independent Contractor',
              workflowName: viewEmp.role || 'Operations',
              engagementScope: '',
              client: viewEmp.assignedClient || 'iPermit',
              skillset: 'Non-Voice',
              salaryOffered: Number(viewEmp.monthlyCompensation || 32000),
              includeInternetStipend: fbStipend > 0,
              internetStipendAmount: fbStipend,
              startDate: viewEmp.hireDate || viewEmp.activeStartDate || '',
              companyRep: 'Daryl Llorca',
              companyRepTitle: 'Chief Executive Officer',
              signedByCandidate: viewEmp.name,
              signedSignatureData: '',
              requireCeoSignature: false,
              status: 'Executed'
            });
          }
        }
      }
    } else if (action === 'emp-remove-att') {
      var attEmp = Solari.Store.getState().employees.find(function (e) { return e.id === target.dataset.empId; });
      if (attEmp && Array.isArray(attEmp.requirementAttachments)) {
        var nextAtts = attEmp.requirementAttachments.slice();
        nextAtts.splice(Number(target.dataset.attIdx) || 0, 1);
        Solari.Store.updateEmployeeOverview(attEmp.id, { requirementAttachments: nextAtts });
        Solari.UI.showToast('Removed requirement attachment.');
      }
    } else if (action === 'ob-remove-att') {
      var draftNow = (Solari.Views.Employees.getOnboardDraft && Solari.Views.Employees.getOnboardDraft()) || {};
      var dAtts = Array.isArray(draftNow.requirementAttachments) ? draftNow.requirementAttachments.slice() : [];
      dAtts.splice(Number(target.dataset.attIdx) || 0, 1);
      Solari.Views.Employees.updateOnboardDraft('requirementAttachments', dAtts);
      Solari.UI.renderAll();
    } else if (action === 'ob-clear-draft') {
      Solari.Views.Employees.clearOnboardDraft();
      Solari.UI.renderAll();
    } else if (action === 'crm-mode') {
      Solari.Views.Clients.setCrmMode(target.dataset.mode);
      Solari.UI.renderAll();
    } else if (action === 'open-crm-deal-modal') {
      openCrmDealModal();
    } else if (action === 'open-crm-stage-modal') {
      openCrmStageModal();
    } else if (action === 'wo-select') {
      Solari.Views.Clients.selectWorkorder(target.dataset.woId);
      Solari.UI.renderAll();
    } else if (action === 'wo-delete') {
      if (Solari.Store.deleteWorkorder(target.dataset.woId)) {
        Solari.UI.showToast('Work order deleted.');
      }
    } else if (action === 'wo-print') {
      global.print();
    } else if (action === 'copy-req-apply-link') {
      var applyLink = target.dataset.applyUrl || '';
      if (applyLink) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(applyLink);
          Solari.UI.showToast('Copied applicant application link.');
        } else {
          global.prompt('Copy Applicant Application Link:', applyLink);
        }
      }
    } else if (action === 'open-wo-modal') {
      openWorkorderModal();
    } else if (action === 'generate-wo-from-wf') {
      openWorkorderModal(target.dataset.wfId);
    } else if (action === 'wo-sign-client') {
      Solari.Store.signWorkorderClient(target.dataset.woId);
      Solari.UI.showToast('Work Order executed with client signature.');
    } else if (action === 'client-profile-filter') {
      Solari.Views.Clients.setProfileFilter('profileFilter', target.dataset.filter || 'All');
      Solari.UI.renderAll();
    } else if (action === 'open-add-client-modal') {
      openClientProfileModal(null);
    } else if (action === 'open-edit-client-modal') {
      openClientProfileModal(target.dataset.clientName);
    } else if (action === 'open-add-client-wf-modal') {
      openClientWorkflowModal(target.dataset.clientName);
    } else if (action === 'open-edit-client-wf-modal') {
      openEditClientWorkflowModal(target.dataset.wfId);
    } else if (action === 'delete-client-wf') {
      Solari.Store.deleteWorkflow(target.dataset.wfId);
      Solari.UI.showToast('Removed workflow.');
    } else if (action === 'bill-open-timesheet') {
      if (Solari.Views.WFM && typeof Solari.Views.WFM.setEmployeeFilter === 'function') {
        Solari.Views.WFM.setEmployeeFilter(target.dataset.empId || 'All');
      }
      Solari.UI.setView('wfm-timesheets');
    } else if (action === 'cp-open-wo') {
      if (Solari.Views.Clients && typeof Solari.Views.Clients.selectWorkorder === 'function') {
        Solari.Views.Clients.selectWorkorder(target.dataset.woId || '');
      }
      Solari.UI.setView('client-workorders');
    } else if (action === 'bill-approve-excess') {
      var exRes = Solari.Store.approveMonthlyExcessHours(target.dataset.monthKey, target.dataset.empId, Number(target.dataset.hours || 0), target.dataset.weekOf || '');
      Solari.UI.showToast(exRes.ok ? 'Manager approved excess hours (>40h/week).' : exRes.error);
    } else if (action === 'bill-revoke-excess') {
      var rvRes = Solari.Store.revokeMonthlyExcessHours(target.dataset.monthKey, target.dataset.empId);
      Solari.UI.showToast(rvRes.ok ? 'Excess hours approval revoked.' : rvRes.error);
    } else if (action === 'wfm-ts-tab') {
      if (Solari.Views.WFM && typeof Solari.Views.WFM.setTimesheetTab === 'function') {
        Solari.Views.WFM.setTimesheetTab(target.dataset.tab);
      }
      Solari.UI.renderAll();
    } else if (action === 'bill-review-wf-hours') {
      openWorkflowHoursReviewModal(target.dataset.monthKey, target.dataset.clientName, target.dataset.workflowName);
    } else if (action === 'bill-edit-advance-invoice') {
      openAdvanceInvoiceModal(target.dataset.monthKey, target.dataset.clientName);
    } else if (action === 'generate-billables-invoice') {
      openBillablesInvoiceWindow(target.dataset.monthKey, target.dataset.clientName);
    } else if (action === 'bill-adj-add-row') {
      var adjTbodyAdd = document.getElementById('bill-adj-tbody');
      if (adjTbodyAdd) {
        var emptyAdj = adjTbodyAdd.querySelector('.bill-adj-empty');
        if (emptyAdj) emptyAdj.remove();
        var trAdj = document.createElement('tr');
        trAdj.dataset.adjId = 'adj-' + Date.now().toString(36);
        trAdj.innerHTML =
          '<td><input class="input bill-adj-desc" type="text" placeholder="Workflow / Service Description" style="min-width:155px;" /></td>' +
          '<td class="tabular"><input class="input tabular bill-adj-billed" type="number" step="0.01" value="0.00" style="width:92px;" /></td>' +
          '<td class="tabular"><input class="input tabular bill-adj-actual" type="number" step="0.01" value="0.00" style="width:92px;" /></td>' +
          '<td class="tabular bill-adj-diff" style="color:var(--text-muted); font-weight:700;">0.00h</td>' +
          '<td class="tabular"><input class="input tabular bill-adj-rate" type="number" min="0" step="0.01" value="7.00" style="width:78px;" /></td>' +
          '<td class="tabular bill-adj-amt" style="color:var(--text-muted); font-weight:700;">$0.00</td>' +
          '<td><input class="input bill-adj-note" type="text" placeholder="Reason / ref..." style="min-width:130px;" /></td>' +
          '<td><button type="button" class="btn-ghost btn-xs danger-text" data-action="bill-adj-del-row">×</button></td>';
        adjTbodyAdd.appendChild(trAdj);
        recomputeBillablesAdjTotals();
      }
    } else if (action === 'bill-adj-del-row') {
      var trDelAdj = target.closest('tr');
      if (trDelAdj && trDelAdj.parentNode) {
        trDelAdj.parentNode.removeChild(trDelAdj);
        recomputeBillablesAdjTotals();
      }
    } else if (action === 'bill-adj-autopull') {
      var apMonth = target.dataset.monthKey;
      var apClient = target.dataset.clientName;
      var apData = Solari.Views.Clients.computeMonthlyInvoiceData(Solari.Store.getState(), apMonth, apClient);
      var apTbody = document.getElementById('bill-adj-tbody');
      if (apTbody) {
        var escA = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
        apTbody.innerHTML = (apData.autoPriorMonthAdjustments || []).map(function (adj, idx) {
          var clrA = adj.hoursDiff > 0.001 ? '#047857' : (adj.hoursDiff < -0.001 ? '#b91c1c' : 'var(--text-muted)');
          var amtA = adj.amountUsd < -0.004
            ? ('$ (' + Math.abs(adj.amountUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')')
            : ((adj.amountUsd > 0.004 ? '+' : '') + '$' + adj.amountUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
          return '<tr data-adj-idx="' + idx + '" data-adj-id="' + escA(adj.id || ('adj-' + idx)) + '">' +
            '<td><input class="input bill-adj-desc" type="text" value="' + escA(adj.serviceDescription) + '" style="min-width:155px;" /></td>' +
            '<td class="tabular"><input class="input tabular bill-adj-billed" type="number" step="0.01" value="' + escA(adj.priorBilledHours.toFixed(2)) + '" style="width:92px;" /></td>' +
            '<td class="tabular"><input class="input tabular bill-adj-actual" type="number" step="0.01" value="' + escA(adj.priorActualHours.toFixed(2)) + '" style="width:92px;" /></td>' +
            '<td class="tabular bill-adj-diff" style="color:' + clrA + '; font-weight:700;">' + (adj.hoursDiff > 0 ? '+' : '') + adj.hoursDiff.toFixed(2) + 'h</td>' +
            '<td class="tabular"><input class="input tabular bill-adj-rate" type="number" min="0" step="0.01" value="' + escA(Number(adj.rate || 0).toFixed(2)) + '" style="width:78px;" /></td>' +
            '<td class="tabular bill-adj-amt" style="color:' + clrA + '; font-weight:700;">' + escA(amtA) + '</td>' +
            '<td><input class="input bill-adj-note" type="text" value="' + escA(adj.note || '') + '" placeholder="Reason / ref..." style="min-width:130px;" /></td>' +
            '<td><button type="button" class="btn-ghost btn-xs danger-text" data-action="bill-adj-del-row">×</button></td>' +
          '</tr>';
        }).join('') || '<tr class="bill-adj-empty"><td colspan="8" class="empty-state">No prior-month data found to auto-pull.</td></tr>';
        recomputeBillablesAdjTotals();
        Solari.UI.showToast('Pulled ' + apData.prevMonthKey + ' billed vs. actual variance. Click Save Adjustments to persist.');
      }
    } else if (action === 'bill-adj-save') {
      var svTbody = document.getElementById('bill-adj-tbody');
      var svRows = [];
      if (svTbody) {
        svTbody.querySelectorAll('tr[data-adj-id]').forEach(function (tr) {
          var desc = ((tr.querySelector('.bill-adj-desc') || {}).value || '').trim();
          var billed = Number((tr.querySelector('.bill-adj-billed') || {}).value) || 0;
          var actual = Number((tr.querySelector('.bill-adj-actual') || {}).value) || 0;
          var rate = Math.max(0, Number((tr.querySelector('.bill-adj-rate') || {}).value) || 0);
          var note = ((tr.querySelector('.bill-adj-note') || {}).value || '').trim();
          if (!desc && Math.abs(billed) < 0.001 && Math.abs(actual) < 0.001) return;
          svRows.push({
            id: tr.dataset.adjId || ('adj-' + svRows.length),
            serviceDescription: desc || 'Prior-Month Adjustment',
            priorBilledHours: billed,
            priorActualHours: actual,
            hoursDiff: Math.round((actual - billed) * 100) / 100,
            rate: rate,
            note: note
          });
        });
      }
      var svAdjRes = Solari.Store.saveBillablesProjectAdjustments(target.dataset.monthKey, target.dataset.clientName, svRows);
      Solari.UI.showToast(svAdjRes.ok
        ? ('Saved ' + svRows.length + ' adjustment line(s) · Net ' + (svAdjRes.netHours >= 0 ? '+' : '') + svAdjRes.netHours.toFixed(2) + 'h.')
        : svAdjRes.error);
    } else if (action === 'bill-export-csv' || action === 'bill-export-xlsx') {
      exportBillablesReport(target.dataset.monthKey, target.dataset.clientName, action === 'bill-export-xlsx' ? 'xlsx' : 'csv');
    } else if (action === 'open-import-invoice-modal') {
      openImportInvoiceModal(target.dataset.clientName);
    } else if (action === 'bill-archive-snapshot') {
      var snapMonth = target.dataset.monthKey;
      var snapClient = target.dataset.clientName;
      var snapInv = Solari.Views.Clients.computeMonthlyInvoiceData(Solari.Store.getState(), snapMonth, snapClient);
      var snapRes = Solari.Store.importPreviousInvoice({
        invoiceNumber: (snapInv.invoiceMeta && snapInv.invoiceMeta.invoiceNumber) || ('INV-' + snapMonth.replace(/-/g, '')),
        billingMonth: snapMonth,
        clientName: snapClient,
        invoiceDate: (snapInv.invoiceMeta && snapInv.invoiceMeta.invoiceDate) || '',
        paymentDueDate: (snapInv.invoiceMeta && snapInv.invoiceMeta.paymentDueDate) || '',
        terms: (snapInv.invoiceMeta && snapInv.invoiceMeta.terms) || '',
        status: 'Draft',
        source: 'generated',
        staffLines: snapInv.advanceLines || [],
        projectCreditHours: snapInv.appliedAdjustmentHours || 0,
        projectCreditRate: snapInv.appliedCreditRate || 7,
        projectCreditNote: (snapInv.invoiceMeta && snapInv.invoiceMeta.projectCreditNote) || 'Snapshot from Billables',
        notes: 'Snapshot saved from Billables (' + snapInv.coverageRangeLabel + ')'
      }, { syncToBillingMonth: false });
      Solari.UI.showToast(snapRes.ok ? ('Archived snapshot ' + snapRes.record.invoiceNumber + ' (' + snapMonth + ').') : snapRes.error);
    } else if (action === 'bill-archive-open-file') {
      var arcRec = (Solari.Store.getState().invoiceArchive || []).find(function (x) { return x && x.id === target.dataset.archiveId; });
      if (arcRec && Solari.Store.openBlobAttachment) {
        Solari.Store.openBlobAttachment(arcRec.blobId, arcRec.fileName, arcRec.fileData);
      } else {
        Solari.UI.showToast('Original file not found.');
      }
    } else if (action === 'bill-archive-load-month') {
      if (Solari.Views.Clients && Solari.Views.Clients.setBillFilter) {
        if (target.dataset.monthKey) Solari.Views.Clients.setBillFilter('billMonth', target.dataset.monthKey);
        if (target.dataset.clientName) Solari.Views.Clients.setBillFilter('billInvoiceClient', target.dataset.clientName);
      }
      Solari.UI.renderAll();
    } else if (action === 'bill-archive-delete') {
      if (!global.confirm('Remove this archived invoice from history?')) return;
      var delArcRes = Solari.Store.deleteArchivedInvoice(target.dataset.archiveId);
      Solari.UI.showToast(delArcRes.ok ? 'Removed archived invoice.' : delArcRes.error);
    } else if (action === 'emp-add-cycle') {
      var cycEmp = Solari.Store.addBillingCycleCredit(target.dataset.empId);
      if (cycEmp) Solari.UI.showToast('Recorded +1 billing cycle for ' + cycEmp.name + ' (+3h PTO, +1.5h SL accrued up to annual caps).');
    } else if (action === 'emp-vpn-provision') {
      if (!(Solari.Store.isManagerOrUp() || Solari.Store.hasPermission('edit_employees') || Solari.Store.hasPermission('add_users') || Solari.Store.hasPermission('manage_all_roles'))) {
        return Solari.UI.showToast('Permission denied.');
      }
      var provEmpId = target.dataset.empId;
      var origProvTxt = target.textContent;
      target.disabled = true;
      target.textContent = 'Provisioning…';
      Solari.Store.provisionEmployeeVpn(provEmpId).then(function (res) {
        if (res && res.ok) {
          var addrLabel = (res.vpn && res.vpn.vpnAddress) ? (' (' + res.vpn.vpnAddress + ')') : '';
          Solari.UI.showToast('US WireGuard VPN provisioned' + addrLabel + '.');
          if (res.config) {
            var b = new Blob([res.config], { type: 'text/plain;charset=utf-8' });
            var dlUrl = URL.createObjectURL(b);
            var a = document.createElement('a');
            a.href = dlUrl;
            a.download = res.fileName || 'solari-us-vpn.conf';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function () { URL.revokeObjectURL(dlUrl); }, 1000);
          }
          Solari.UI.renderAll();
        } else {
          target.disabled = false;
          target.textContent = origProvTxt;
          Solari.UI.showToast((res && res.error) || 'Failed to provision US WireGuard VPN peer.');
        }
      });
    } else if (action === 'emp-vpn-download') {
      var dlEmpId = target.dataset.empId;
      var origDlTxt = target.textContent;
      target.disabled = true;
      target.textContent = 'Fetching…';
      Solari.Store.getEmployeeVpnConfig(dlEmpId).then(function (res) {
        target.disabled = false;
        target.textContent = origDlTxt;
        if (res && res.ok && res.config) {
          var b = new Blob([res.config], { type: 'text/plain;charset=utf-8' });
          var dlUrl = URL.createObjectURL(b);
          var a = document.createElement('a');
          a.href = dlUrl;
          a.download = res.fileName || 'solari-us-vpn.conf';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(function () { URL.revokeObjectURL(dlUrl); }, 1000);
          Solari.UI.showToast('Downloaded ' + (res.fileName || 'solari-us-vpn.conf') + '.');
        } else {
          Solari.UI.showToast((res && res.error) || 'Unable to download WireGuard config.');
        }
      });
    } else if (action === 'emp-vpn-toggle') {
      if (!(Solari.Store.isManagerOrUp() || Solari.Store.hasPermission('edit_employees') || Solari.Store.hasPermission('add_users') || Solari.Store.hasPermission('manage_all_roles'))) {
        return Solari.UI.showToast('Permission denied.');
      }
      var togEmpId = target.dataset.empId;
      var nextVpnEnabled = target.dataset.enabled === 'true';
      var origTogTxt = target.textContent;
      target.disabled = true;
      target.textContent = nextVpnEnabled ? 'Enabling…' : 'Disabling…';
      Solari.Store.toggleEmployeeVpn(togEmpId, nextVpnEnabled).then(function (res) {
        if (res && res.ok) {
          Solari.UI.showToast(nextVpnEnabled ? 'US VPN enabled for employee.' : 'US VPN disabled (immediate disconnect).');
          Solari.UI.renderAll();
        } else {
          target.disabled = false;
          target.textContent = origTogTxt;
          Solari.UI.showToast((res && res.error) || 'Failed to update VPN state.');
        }
      });
    } else if (action === 'emp-vpn-revoke') {
      if (!(Solari.Store.isManagerOrUp() || Solari.Store.hasPermission('edit_employees') || Solari.Store.hasPermission('add_users') || Solari.Store.hasPermission('manage_all_roles'))) {
        return Solari.UI.showToast('Permission denied.');
      }
      if (!global.confirm('Permanently revoke and delete this employee\'s WireGuard VPN peer? They will need a new .conf file if re-provisioned.')) return;
      var revEmpId = target.dataset.empId;
      var origRevTxt = target.textContent;
      target.disabled = true;
      target.textContent = 'Revoking…';
      Solari.Store.revokeEmployeeVpn(revEmpId).then(function (res) {
        if (res && res.ok) {
          Solari.UI.showToast('US VPN peer revoked and deleted.');
          Solari.UI.renderAll();
        } else {
          target.disabled = false;
          target.textContent = origRevTxt;
          Solari.UI.showToast((res && res.error) || 'Failed to revoke VPN peer.');
        }
      });
    } else if (action === 'open-add-user') {
      if (!Solari.Store.hasPermission('add_users')) return Solari.UI.showToast('Permission denied.');
      Solari.UI.setView('emp-add');
    } else if (action === 'am-open-emp-overview') {
      if (Solari.Views.Employees) Solari.Views.Employees.openProfile(target.dataset.empId);
      Solari.UI.setView('emp-directory');
    } else if (action === 'am-tab') {
      Solari.UI.setAccessTab(target.dataset.tab);
    } else if (action === 'am-select-user') {
      Solari.UI.selectAccessUser(target.dataset.empId);
    } else if (action === 'open-command-center-bot-alerts') {
      if (!(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())) {
        return Solari.UI.showToast('Command Center is restricted to Executive / Admin access.');
      }
      if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
        Solari.Views.Admin.setSystemControlState({ tab: 'bot-alerts' });
      }
      Solari.UI.setView('system-control');
      refreshSystemControlBox();
    } else if (action === 'open-timeclock-monitor') {
      if (!(Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp())) {
        return Solari.UI.showToast('Payroll & Timeclock Monitor requires Manager or above access.');
      }
      if (Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner()) {
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ tab: 'timeclock-monitor' });
        }
        Solari.UI.setView('system-control');
        refreshSystemControlBox(true);
        refreshTimeclockMonitor();
      } else {
        openTimeclockMonitorModal();
        refreshTimeclockMonitor(true);
      }
    } else if (action && action.indexOf('sysctl-tcmon-') === 0) {
      if (!(Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp())) {
        return Solari.UI.showToast('Payroll & Timeclock Monitor requires Manager or above access.');
      }
      if (action === 'sysctl-tcmon-audit') {
        refreshTimeclockMonitor(Boolean(document.getElementById('tcmon-modal-body')));
      } else if (action === 'sysctl-tcmon-filter') {
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ tcMonitorFilter: target.dataset.filter || 'all' });
        }
        renderTimeclockMonitorEverywhere();
      } else if (action === 'sysctl-tcmon-toggle-auto') {
        var curSysTc = (Solari.Views.Admin && Solari.Views.Admin.getSystemControlState) ? Solari.Views.Admin.getSystemControlState() : {};
        var curOn = !(curSysTc.tcMonitor && curSysTc.tcMonitor.autoHealEnabled === false);
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ tcMonitorRepairing: true });
        }
        renderTimeclockMonitorEverywhere();
        Solari.Store.toggleTimeclockMonitorAutoHeal(!curOn).then(function (res) {
          if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
            var nextMon = Object.assign({}, (curSysTc.tcMonitor || {}), { autoHealEnabled: res && res.ok ? Boolean(res.autoHealEnabled) : curOn });
            Solari.Views.Admin.setSystemControlState({ tcMonitorRepairing: false, tcMonitor: nextMon });
          }
          Solari.UI.showToast(res && res.ok ? ('Hourly Timeclock Auto-Heal Watchdog turned ' + (res.autoHealEnabled ? 'ON.' : 'OFF.')) : ((res && res.error) || 'Failed to toggle Auto-Heal Watchdog.'));
          renderTimeclockMonitorEverywhere();
        });
      } else if (action === 'sysctl-tcmon-repair-safe' || action === 'sysctl-tcmon-repair-all' || action === 'sysctl-tcmon-fix-one') {
        var repairMode = action === 'sysctl-tcmon-fix-one' ? 'single' : (action === 'sysctl-tcmon-repair-all' ? 'auto_all' : 'auto_safe');
        var findingId = target.dataset.findingId || '';
        if (repairMode === 'auto_all') {
          if (!global.confirm('Run full repair on ALL detected fixable timeclock errors (including capping runaway >14h missed clock-out shifts and trimming overlaps to scheduled windows)? All edits are logged in the Audit Trail.')) return;
        }
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ tcMonitorRepairing: true, tcMonitorError: '' });
        }
        renderTimeclockMonitorEverywhere();
        Solari.Store.runTimeclockMonitorRepair({
          mode: repairMode,
          findingIds: findingId ? [findingId] : []
        }).then(function (res) {
          if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
            if (res && res.ok) {
              var prevMon = (Solari.Views.Admin.getSystemControlState().tcMonitor || {});
              var nextRuns = Array.isArray(res.runs) ? res.runs : ((res.run ? [res.run] : []).concat(prevMon.runs || []).slice(0, 40));
              Solari.Views.Admin.setSystemControlState({
                tcMonitorRepairing: false,
                tcMonitorError: '',
                tcMonitorLastRun: res.run || null,
                tcMonitor: Object.assign({}, prevMon, {
                  audit: res.audit || prevMon.audit,
                  runs: nextRuns,
                  autoHealEnabled: res.autoHealEnabled !== undefined ? res.autoHealEnabled : prevMon.autoHealEnabled
                })
              });
            } else {
              Solari.Views.Admin.setSystemControlState({
                tcMonitorRepairing: false,
                tcMonitorError: (res && res.error) || 'Repair failed.'
              });
            }
          }
          if (res && res.ok) {
            Solari.UI.showToast((res.run && res.run.summary) || ('Fixed ' + (res.fixedCount || 0) + ' timeclock error(s).'));
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to repair timeclocks.');
          }
          renderTimeclockMonitorEverywhere();
        });
      } else if (action === 'sysctl-tcmon-archive-one' || action === 'sysctl-tcmon-archive-past' || action === 'sysctl-tcmon-restore') {
        var arcAction = action === 'sysctl-tcmon-restore' ? 'restore_finding' : (action === 'sysctl-tcmon-archive-past' ? 'archive_past' : 'archive_finding');
        var arcFid = target.dataset.findingId || '';
        var curTcSt = (Solari.Views.Admin && Solari.Views.Admin.getSystemControlState) ? Solari.Views.Admin.getSystemControlState() : {};
        var curFindingsArr = (curTcSt.tcMonitor && curTcSt.tcMonitor.audit && Array.isArray(curTcSt.tcMonitor.audit.findings)) ? curTcSt.tcMonitor.audit.findings : [];
        var arcObj = arcFid ? curFindingsArr.find(function (x) { return x && x.id === arcFid; }) : null;
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ tcMonitorRepairing: true, tcMonitorError: '' });
        }
        renderTimeclockMonitorEverywhere();
        Solari.Store.archiveTimeclockFinding({ action: arcAction, findingId: arcFid, finding: arcObj }).then(function (res) {
          if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
            if (res && res.ok) {
              Solari.Views.Admin.setSystemControlState({ tcMonitorRepairing: false, tcMonitor: res });
            } else {
              Solari.Views.Admin.setSystemControlState({ tcMonitorRepairing: false, tcMonitorError: (res && res.error) || 'Archive update failed.' });
            }
          }
          if (res && res.ok) {
            var arcMsg = arcAction === 'restore_finding' ? 'Restored issue back to active list.'
              : (arcAction === 'archive_past' ? ('Archived ' + (res.archivedCount || 0) + ' past/resolved issue(s).') : 'Marked fixed & archived.');
            Solari.UI.showToast(arcMsg);
          } else {
            Solari.UI.showToast((res && res.error) || 'Archive update failed.');
          }
          renderTimeclockMonitorEverywhere();
        });
      } else if (action === 'sysctl-tcmon-jump-ts') {
        var jmpEmpId = target.dataset.empId || '';
        if (Solari.UI && Solari.UI.closeModal) Solari.UI.closeModal();
        if (Solari.Views.WFM && Solari.Views.WFM.setEmployeeFilter && jmpEmpId) {
          Solari.Views.WFM.setEmployeeFilter(jmpEmpId);
        }
        Solari.UI.setView('wfm-timesheets');
      }
    } else if (action && action.indexOf('sysctl-') === 0) {
      if (!(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())) {
        return Solari.UI.showToast('Command Center is restricted to Executive / Admin access.');
      }
      if (action === 'sysctl-tab') {
        var nextSysTab = target.dataset.tab === 'bot-alerts'
          ? 'bot-alerts'
          : (target.dataset.tab === 'timeclock-monitor'
              ? 'timeclock-monitor'
              : (target.dataset.tab === 'sync-monitor'
                  ? 'sync-monitor'
                  : (target.dataset.tab === 'security-deploy' ? 'security-deploy' : 'systems')));
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ tab: nextSysTab });
        }
        Solari.UI.renderAll();
        if (nextSysTab === 'timeclock-monitor') {
          var curStMon = Solari.Views.Admin && Solari.Views.Admin.getSystemControlState ? Solari.Views.Admin.getSystemControlState() : {};
          if (!curStMon.tcMonitor && !curStMon.tcMonitorLoading) {
            refreshTimeclockMonitor();
          }
        } else if (nextSysTab === 'sync-monitor') {
          var curSyMon = Solari.Views.Admin && Solari.Views.Admin.getSystemControlState ? Solari.Views.Admin.getSystemControlState() : {};
          if (!curSyMon.syncMonitor && !curSyMon.syncMonitorLoading) {
            refreshSyncIntegrityMonitor();
          }
        } else if (nextSysTab === 'security-deploy') {
          refreshSecurityAndScheduledPush();
          startKanbanAutoSyncPoll();
        }
        if (nextSysTab !== 'security-deploy') {
          stopKanbanAutoSyncPoll();
        }
      } else if (action === 'sysctl-sec-refresh') {
        refreshSecurityAndScheduledPush();
      } else if (action === 'sysctl-kanban-sync') {
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ kanbanSyncing: true });
        }
        Solari.UI.renderAll();
        Solari.Store.syncReleaseKanban({ force: true }).then(function (res) {
          if (res && res.ok) {
            applyReleaseKanbanPayload(res, { announceNew: false });
            var pqCount = (res.pendingQa && typeof res.pendingQa.aheadCount === 'number') ? res.pendingQa.aheadCount : 0;
            var parts = ['QA Rollout & Sprint Board synced (' + pqCount + ' pending'];
            if (res.syncedCreated > 0) parts.push('+' + res.syncedCreated + ' new card(s)');
            if (res.syncedPromoted > 0) parts.push(res.syncedPromoted + ' auto-moved to Live');
            Solari.UI.showToast(parts.join(' · ') + ').');
          } else {
            if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
              Solari.Views.Admin.setSystemControlState({ kanbanSyncing: false });
            }
            Solari.UI.renderAll();
            Solari.UI.showToast((res && res.error) || 'Failed to sync QA Rollout & Sprint Board.');
          }
        });
      } else if (action === 'sysctl-kanban-restore-dismissed') {
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ kanbanSyncing: true });
        }
        Solari.UI.renderAll();
        Solari.Store.syncReleaseKanban({ force: true, restoreDismissed: true }).then(function (res) {
          if (res && res.ok) {
            applyReleaseKanbanPayload(res, { announceNew: false });
            Solari.UI.showToast('Restored dismissed QA commits (' + (res.syncedCreated || 0) + ' card(s) re-synced).');
          } else {
            if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
              Solari.Views.Admin.setSystemControlState({ kanbanSyncing: false });
            }
            Solari.UI.renderAll();
            Solari.UI.showToast((res && res.error) || 'Failed to restore dismissed commits.');
          }
        });
      } else if (action === 'sysctl-open-scheduled-push') {
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ tab: 'security-deploy' });
        }
        Solari.UI.renderAll();
        refreshSecurityAndScheduledPush();
        startKanbanAutoSyncPoll();
        setTimeout(function () {
          var cardEl = document.getElementById('cc-scheduled-push-card');
          if (cardEl && cardEl.scrollIntoView) cardEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      } else if (action === 'sysctl-prefill-qa-push') {
        var qaShaFill = (target.dataset.qaSha || '').trim();
        var spTitleEl = document.getElementById('sp-title');
        var spShaEl = document.getElementById('sp-sha');
        var spClerkEl = document.getElementById('sp-clerk-enabled');
        var spCardEl = document.getElementById('cc-scheduled-push-card');
        if (spTitleEl) spTitleEl.value = 'QA → Production Rollout' + (qaShaFill ? (' (' + qaShaFill.slice(0, 7) + ')') : '');
        if (spShaEl) spShaEl.value = qaShaFill;
        if (spClerkEl) spClerkEl.checked = false;
        if (spCardEl && spCardEl.scrollIntoView) spCardEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        Solari.UI.showToast('Pre-filled QA → Prod scheduled push form below. Review time & click Schedule.');
      } else if (action === 'sysctl-kanban-prefill-push') {
        var kbTitleFill = (target.dataset.cardTitle || 'Scheduled Production Release').trim();
        var kbShaFill = (target.dataset.cardSha || '').trim();
        var kbNeedsRelogin = target.dataset.requiresRelogin === '1';
        var elTitle = document.getElementById('sp-title');
        var elSha = document.getElementById('sp-sha');
        var elClerk = document.getElementById('sp-clerk-enabled');
        var elCard = document.getElementById('cc-scheduled-push-card');
        if (elTitle) elTitle.value = kbTitleFill;
        if (elSha) elSha.value = kbShaFill;
        if (elClerk) elClerk.checked = kbNeedsRelogin;
        if (elCard && elCard.scrollIntoView) elCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        Solari.UI.showToast('Pre-filled scheduled push for "' + kbTitleFill + '".');
      } else if (action === 'sysctl-kanban-move') {
        var mvId = target.dataset.cardId || '';
        var mvCol = target.dataset.targetCol || '';
        if (!mvId || !mvCol) return;
        target.disabled = true;
        Solari.Store.saveReleaseKanbanCard({ id: mvId, column: mvCol }).then(function (res) {
          target.disabled = false;
          if (res && res.ok) {
            if (res.pendingQa && Array.isArray(res.cards)) {
              applyReleaseKanbanPayload(res, { announceNew: false });
            } else {
              refreshSecurityAndScheduledPush();
            }
            Solari.UI.showToast('Moved card to ' + mvCol.replace(/_/g, ' ') + (mvCol === 'live_prod' ? ' (removed from Pending QA).' : '.'));
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to move card.');
          }
        });
      } else if (action === 'sysctl-kanban-delete') {
        var delId = target.dataset.cardId || '';
        if (!delId || !global.confirm('Delete this sprint/release Kanban card?')) return;
        target.disabled = true;
        Solari.Store.deleteReleaseKanbanCard(delId).then(function (res) {
          target.disabled = false;
          if (res && res.ok) {
            if (res.pendingQa && Array.isArray(res.cards)) {
              applyReleaseKanbanPayload(res, { announceNew: false });
            } else {
              refreshSecurityAndScheduledPush();
            }
            Solari.UI.showToast('Deleted Kanban card & synced Pending QA box.');
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to delete card.');
          }
        });
      } else if (action === 'sysctl-trigger-hardening') {
        var hScope = (document.getElementById('cc-hardening-scope') || {}).value || 'audit_only';
        var hNote = ((document.getElementById('cc-hardening-note') || {}).value || '').trim();
        target.disabled = true;
        Solari.Store.triggerAntigravityHardening({ scope: hScope, note: hNote }).then(function (res) {
          target.disabled = false;
          if (res && res.ok) {
            Solari.UI.showToast('Antigravity hardening job queued (' + hScope + ').' + (res.bridgeOnline ? ' Local box picked it up!' : ' Waiting for local box.'));
            refreshSecurityAndScheduledPush();
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to queue hardening job.');
          }
        });
      } else if (action === 'sysctl-cancel-scheduled-push') {
        if (!global.confirm('Cancel the pending scheduled Production push?')) return;
        Solari.Store.cancelScheduledProdPush().then(function (res) {
          Solari.UI.showToast(res && res.ok ? 'Scheduled Production push canceled.' : ((res && res.error) || 'Cancel failed.'));
          refreshSecurityAndScheduledPush();
        });
      } else if (action === 'sysctl-rollback-prod-push') {
        if (!global.confirm('ROLLBACK PRODUCTION?\n\nThis reverts the active release SHA immediately back to the previous release.')) return;
        Solari.Store.rollbackProdPush().then(function (res) {
          Solari.UI.showToast(res && res.ok ? ('Rolled back active release to ' + String((res.activeRelease && res.activeRelease.sha) || '').slice(0, 7) + '.') : ((res && res.error) || 'Rollback failed.'));
          refreshSecurityAndScheduledPush();
        });
      } else if (action === 'sysctl-syncmon-audit') {
        refreshSyncIntegrityMonitor();
      } else if (action === 'sysctl-syncmon-filter') {
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ syncMonitorFilter: target.dataset.filter || 'all' });
        }
        Solari.UI.renderAll();
      } else if (action === 'sysctl-syncmon-fix-bug') {
        var bugIdFix = target.dataset.bugId || '';
        if (!bugIdFix) return;
        target.disabled = true;
        target.textContent = '⚡ Healing…';
        Solari.Store.fixCapturedBug(bugIdFix).then(function (res) {
          if (res && res.ok) {
            Solari.UI.showToast(res.fixSummary || 'Auto-healed & archived bug cleanly.');
            refreshSyncIntegrityMonitor();
            if (Solari.Store.fetchCloudState) Solari.Store.fetchCloudState({ full: true });
          } else {
            target.disabled = false;
            target.textContent = '🛠 Fix';
            Solari.UI.showToast((res && res.error) || 'Failed to auto-heal bug.');
          }
        });
      } else if (action === 'sysctl-syncmon-clear-bugs' || action === 'sysctl-syncmon-clear-drops') {
        var clearScope = action === 'sysctl-syncmon-clear-drops' ? 'drops' : 'bugs';
        if (!global.confirm('Clear resolved ' + (clearScope === 'drops' ? 'blocked data-drop' : 'captured bug') + ' entries from Command Center?')) return;
        target.disabled = true;
        Solari.Store.clearSyncIntegrityMonitor(clearScope).then(function (res) {
          target.disabled = false;
          if (res && res.ok) {
            Solari.UI.showToast('Cleared ' + (clearScope === 'drops' ? 'blocked data-drop' : 'captured bug') + ' logs.');
            refreshSyncIntegrityMonitor();
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to clear monitor logs.');
          }
        });
      } else if (action === 'sysctl-alert-filter') {
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ alertFilter: target.dataset.filter || 'all' });
        }
        Solari.UI.renderAll();
      } else if (action === 'sysctl-alerts-mark-all') {
        var mkRes = Solari.Store.markAllSentinelAlertsRead ? Solari.Store.markAllSentinelAlertsRead() : { ok: true, count: 0 };
        Solari.UI.showToast('Marked ' + (mkRes.count || 0) + ' bot alert(s) as read.');
      } else if (action === 'sysctl-alerts-archive-fixed') {
        target.disabled = true;
        Solari.Store.archiveFixedSentinelAlerts().then(function (res) {
          target.disabled = false;
          if (res && res.ok) {
            Solari.UI.showToast('Archived ' + (res.archivedCount || 0) + ' fixed/resolved alert(s).');
            if (Solari.Store.fetchCloudState) Solari.Store.fetchCloudState({ full: true });
            refreshSystemControlBox(true);
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to archive fixed alerts.');
          }
        });
      } else if (action === 'sysctl-alerts-clear-read') {
        var clrRes = Solari.Store.clearReadSentinelAlerts ? Solari.Store.clearReadSentinelAlerts() : { ok: true, removed: 0 };
        Solari.UI.showToast('Cleared ' + (clrRes.removed || 0) + ' acknowledged bot alert(s).');
      } else if (action === 'sysctl-toggle-chat-forward') {
        var stInteg = (Solari.Store.getState().integrations && Solari.Store.getState().integrations.rocketChat) || {};
        var nextFwd = !(stInteg.sentinelChatForwarding === true);
        var fwdRes = Solari.Store.setSentinelChatForwarding(nextFwd);
        Solari.UI.showToast(fwdRes && fwdRes.ok ? ('Rocket.Chat #systemlogs mirror turned ' + (nextFwd ? 'ON.' : 'OFF (Command Center only).')) : ((fwdRes && fwdRes.error) || 'Failed to update alert routing.'));
      } else if (action === 'sysctl-rc-update') {
        if (!(Solari.Store && Solari.Store.triggerRocketChatUpdate)) {
          return Solari.UI.showToast('Rocket.Chat updater API unavailable.');
        }
        if (!global.confirm('Update Rocket.Chat (chat.solaristaffing.net) to the latest stable version now? Chat will briefly reconnect for ~20–30 seconds while the container restarts.')) return;
        target.disabled = true;
        Solari.Store.triggerRocketChatUpdate({ targetVersion: 'latest' }).then(function (res) {
          if (res && res.ok) {
            Solari.UI.showToast(res.daemonOnline
              ? 'Rocket.Chat update queued — Local Auto-Updater is pulling the latest image now!'
              : 'Rocket.Chat update queued — will execute automatically as soon as Local Auto-Updater daemon polls.');
            refreshSystemControlBox(true);
            var polls = 0;
            var rcPollIv = setInterval(function () {
              polls++;
              refreshSystemControlBox(true);
              var curStRc = Solari.Views.Admin && Solari.Views.Admin.getSystemControlState ? Solari.Views.Admin.getSystemControlState().status : null;
              var rJob = curStRc && curStRc.rocketChatUpdater && (curStRc.rocketChatUpdater.activeJob || curStRc.rocketChatUpdater.lastJob);
              if (polls >= 30 || (rJob && (rJob.status === 'completed' || rJob.status === 'failed'))) {
                clearInterval(rcPollIv);
                if (rJob && rJob.status === 'completed') {
                  Solari.UI.showToast('✅ ' + (rJob.message || 'Rocket.Chat updated successfully!'));
                } else if (rJob && rJob.status === 'failed') {
                  Solari.UI.showToast('❌ Rocket.Chat update failed: ' + (rJob.error || rJob.message || 'Unknown error'));
                }
              }
            }, 5000);
          } else {
            target.disabled = false;
            Solari.UI.showToast((res && res.error) || 'Could not queue Rocket.Chat update.');
          }
        });
      } else if (action === 'sysctl-refresh') {
        refreshSystemControlBox();
        var curRefreshTab = Solari.Views.Admin && Solari.Views.Admin.getSystemControlState ? Solari.Views.Admin.getSystemControlState().tab : '';
        if (curRefreshTab === 'timeclock-monitor') {
          refreshTimeclockMonitor();
        } else if (curRefreshTab === 'sync-monitor') {
          refreshSyncIntegrityMonitor();
        }
      } else if (action === 'sysctl-mode-residential') {
        target.disabled = true;
        Solari.Store.setVpnRoutingMode({ mode: 'residential', autoFailover: true }).then(function (res) {
          target.disabled = false;
          Solari.UI.showToast(res && res.ok ? 'Switched WireGuard outbound routing to Residential ISP (207.97.186.236).' : ((res && res.error) || 'Failed to switch routing mode.'));
          refreshSystemControlBox();
        });
      } else if (action === 'sysctl-mode-direct') {
        target.disabled = true;
        Solari.Store.setVpnRoutingMode({ mode: 'direct' }).then(function (res) {
          target.disabled = false;
          Solari.UI.showToast(res && res.ok ? 'Reverted WireGuard traffic to Direct Vultr US (Proxy Bypassed).' : ((res && res.error) || 'Failed to revert routing mode.'));
          refreshSystemControlBox();
        });
      } else if (action === 'sysctl-killswitch') {
        if (!global.confirm('ENGAGE EMERGENCY KILLSWITCH? This will immediately revert proxy routing and PAUSE all enabled WireGuard VPN peers.')) return;
        target.disabled = true;
        Solari.Store.setVpnRoutingMode({ mode: 'killswitch_revert', autoFailover: false, pauseAllPeers: true }).then(function (res) {
          target.disabled = false;
          Solari.UI.showToast(res && res.ok ? ('Emergency Killswitch engaged' + (typeof res.pausedCount === 'number' ? (' (' + res.pausedCount + ' peers paused).') : '.')) : ((res && res.error) || 'Killswitch call failed.'));
          refreshSystemControlBox();
        });
      } else if (action === 'sysctl-toggle-autofailover') {
        var curSys = (Solari.Views.Admin && Solari.Views.Admin.getSystemControlState) ? Solari.Views.Admin.getSystemControlState() : {};
        var curAuto = !(curSys.status && curSys.status.vpsCtl && curSys.status.vpsCtl.autoFailover === false);
        target.disabled = true;
        Solari.Store.setVpnRoutingMode({ autoFailover: !curAuto }).then(function (res) {
          target.disabled = false;
          Solari.UI.showToast(res && res.ok ? ('Auto-Failover Watchdog turned ' + (!curAuto ? 'ON.' : 'OFF.')) : ((res && res.error) || 'Failed to toggle Auto-Failover.'));
          refreshSystemControlBox();
        });
      } else if (action === 'sysctl-pause-peers') {
        if (!global.confirm('Pause all currently active WireGuard VPN peers?')) return;
        target.disabled = true;
        Solari.Store.bulkToggleVpnPeers('pause_all').then(function (res) {
          target.disabled = false;
          Solari.UI.showToast(res && res.ok ? ('Paused ' + (res.pausedCount || 0) + ' WireGuard peer(s).') : ((res && res.error) || 'Failed to pause peers.'));
          refreshSystemControlBox();
        });
      } else if (action === 'sysctl-restore-peers') {
        target.disabled = true;
        Solari.Store.bulkToggleVpnPeers('restore_all').then(function (res) {
          target.disabled = false;
          Solari.UI.showToast(res && res.ok ? ('Restored ' + (res.restoredCount || 0) + ' WireGuard peer(s).') : ((res && res.error) || 'Failed to restore peers.'));
          refreshSystemControlBox();
        });
      } else if (action === 'sysctl-test-proxy') {
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ testingProxy: true });
          Solari.UI.renderAll();
        }
        Solari.Store.testResidentialProxy().then(function (res) {
          if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
            Solari.Views.Admin.setSystemControlState({ testingProxy: false, proxyTest: res });
          }
          Solari.UI.renderAll();
          Solari.UI.showToast(res && res.ok ? ('Proxy test: VBH=' + (res.vbhStatus || 'ERR') + ', eTRAKiT=' + (res.etrakitStatus || 'ERR')) : ((res && res.error) || 'Proxy test failed.'));
        });
      } else if (action === 'sysctl-toggle-us-browser') {
        var curBrowser = (Solari.Store.getState().integrations && Solari.Store.getState().integrations.usPortalBrowser) || {};
        var nextBrowserEnabled = !curBrowser.enabled;
        Solari.Store.setUsPortalBrowserConfig({ enabled: nextBrowserEnabled });
        Solari.UI.showToast('Legacy US Browser Seats turned ' + (nextBrowserEnabled ? 'ON.' : 'OFF.'));
        Solari.UI.renderAll();
      } else if (action === 'sysctl-toggle-eod') {
        var curEod = Solari.Store.getEodReportConfig ? Solari.Store.getEodReportConfig() : {};
        var nextEodEnabled = (curEod.enabled === false);
        Solari.Store.setEodReportConfig({ enabled: nextEodEnabled });
        Solari.UI.showToast('Automated Invoice EOD Dispatch turned ' + (nextEodEnabled ? 'ON.' : 'OFF.'));
        Solari.UI.renderAll();
      } else if (action === 'sysctl-copy-fix-prompt') {
        var cpJobId = target.dataset.jobId || '';
        var cpSys = (Solari.Views.Admin && Solari.Views.Admin.getSystemControlState) ? Solari.Views.Admin.getSystemControlState() : {};
        var cpJobs = (cpSys && cpSys.status && Array.isArray(cpSys.status.manualFixJobs)) ? cpSys.status.manualFixJobs : [];
        var cpJob = cpJobs.find(function (x) { return x && x.id === cpJobId; });
        var cpDiag = (cpJob && cpJob.aiDiagnosis) || {};
        var cpPrompt = cpJob ? [
          'Fix this real Solari ERP bug:',
          'Title: ' + (cpJob.title || ''),
          'Message: ' + (cpJob.message || ''),
          cpDiag.filePath ? ('File: ' + cpDiag.filePath + (cpDiag.lineNumber ? (':' + cpDiag.lineNumber) : '')) : '',
          cpDiag.rootCause ? ('Root Cause: ' + cpDiag.rootCause) : '',
          cpDiag.targetSnippet ? ('Replace:\n' + cpDiag.targetSnippet) : '',
          cpDiag.replacementSnippet ? ('With:\n' + cpDiag.replacementSnippet) : '',
          cpDiag.verificationCommand ? ('Verify: ' + cpDiag.verificationCommand) : ''
        ].filter(Boolean).join('\n\n') : '';
        if (cpPrompt && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cpPrompt).then(function () { Solari.UI.showToast('Copied exact Fix Prompt to clipboard!'); });
        } else if (cpPrompt) {
          global.prompt('Copy Fix Prompt:', cpPrompt);
        } else {
          Solari.UI.showToast('No diagnosis prompt available for this job yet.');
        }
      } else if (action === 'sysctl-manual-fix' || action === 'sysctl-manual-fix-deep') {
        var fixNotifId = target.dataset.notifId || '';
        var isDeepCodeFix = action === 'sysctl-manual-fix-deep';
        var forceRun = isDeepCodeFix || target.dataset.force === '1';
        var fixAlert = (Solari.Views.Admin && Solari.Views.Admin.getSentinelAlertById)
          ? Solari.Views.Admin.getSentinelAlertById(Solari.Store.getState(), fixNotifId)
          : null;
        if (!fixAlert) {
          return Solari.UI.showToast('Could not locate alert details for diagnostic.');
        }
        var curSysState = (Solari.Views.Admin && Solari.Views.Admin.getSystemControlState)
          ? Solari.Views.Admin.getSystemControlState()
          : {};
        var pendingMap = Object.assign({}, curSysState.manualFixPendingIds || {});
        pendingMap[fixNotifId] = true;
        if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
          Solari.Views.Admin.setSystemControlState({ manualFixPendingIds: pendingMap });
          Solari.UI.renderAll();
        }
        Solari.Store.triggerAntigravityManualFix({
          alertId: fixAlert.id || fixNotifId,
          sentinelKey: fixAlert.sentinelKey || fixAlert.dedupeKey || '',
          type: fixAlert.sentinelType || fixAlert.type || 'api_sync_error',
          title: fixAlert.title || 'System Alert',
          message: fixAlert.message || fixAlert.detail || '',
          detail: fixAlert.detail || fixAlert.message || '',
          employeeId: fixAlert.employeeId || '',
          employeeName: fixAlert.employeeName || '',
          dispatchedAt: fixAlert.dispatchedAt || fixAlert.at || Date.now(),
          source: fixAlert.source || 'bot-alert',
          mode: isDeepCodeFix ? 'deep-code-fix' : 'diagnostic',
          force: forceRun
        }).then(function (res) {
          var nextPending = Object.assign({}, ((Solari.Views.Admin && Solari.Views.Admin.getSystemControlState && Solari.Views.Admin.getSystemControlState().manualFixPendingIds) || {}));
          delete nextPending[fixNotifId];
          if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
            Solari.Views.Admin.setSystemControlState({ manualFixPendingIds: nextPending });
          }
          if (res && res.ok) {
            var jStatus = res.job && res.job.status;
            if (jStatus === 'completed') {
              Solari.UI.showToast('Verified code fix committed & resolved (' + ((res.job && res.job.fixedCommitSha) ? String(res.job.fixedCommitSha).slice(0, 7) : 'ok') + ').');
              if (Solari.Store.fetchCloudState) Solari.Store.fetchCloudState({ full: true });
            } else if (jStatus === 'diagnosed') {
              Solari.UI.showToast('Root cause & proposed code patch ready in console! Bug stays OPEN until a verified commit is deployed.');
            } else if (jStatus === 'needs_real_fix') {
              Solari.UI.showToast('Verification rejected fake/stale fix — bug remains OPEN. Review patch diagnosis in console.');
            } else if (isDeepCodeFix) {
              Solari.UI.showToast(res.bridgeOnline
                ? 'Real Antigravity Code Fix queued — bridge will patch, syntax-check, commit & push.'
                : 'Deep Code Fix queued — start scripts/solari-antigravity-fixer.mjs or copy the patch prompt from console.');
            } else {
              Solari.UI.showToast('Diagnostic running — streaming live status.');
            }
            if (jStatus === 'queued' || jStatus === 'running') {
              if (global._solariManualFixPollTimer) global.clearInterval(global._solariManualFixPollTimer);
              var pollTicks = 0;
              global._solariManualFixPollTimer = global.setInterval(function () {
                pollTicks++;
                if (pollTicks > 60 || !(Solari.UI && Solari.UI.getView && Solari.UI.getView() === 'system-control')) {
                  global.clearInterval(global._solariManualFixPollTimer);
                  global._solariManualFixPollTimer = null;
                  return;
                }
                Solari.Store.getSystemControlStatus().then(function (stRes) {
                  if (stRes && stRes.ok && Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
                    Solari.Views.Admin.setSystemControlState({ status: stRes, lastFetchedAt: Date.now() });
                    Solari.UI.renderAll();
                    var activeJobs = (stRes.manualFixJobs || []).filter(function (x) { return x && (x.status === 'running' || x.status === 'queued'); });
                    if (!activeJobs.length) {
                      global.clearInterval(global._solariManualFixPollTimer);
                      global._solariManualFixPollTimer = null;
                      if (Solari.Store.fetchCloudState) Solari.Store.fetchCloudState({ full: true });
                    }
                  }
                });
              }, 2500);
            }
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to run Antigravity diagnostic.');
          }
          refreshSystemControlBox(true);
        });
      }
    } else if (action === 'am-close-drawer') {
      Solari.UI.selectAccessUser(null);
    } else if (action === 'am-toggle-status') {
      var stRes = Solari.Store.toggleUserStatus(target.dataset.empId);
      Solari.UI.showToast(stRes.ok ? ('User status updated to ' + stRes.status + '.') : stRes.error);
    } else if (action === 'am-delete-user') {
      var delRes = Solari.Store.deleteUser(target.dataset.empId);
      if (delRes.ok) {
        Solari.UI.selectAccessUser(null);
        Solari.UI.showToast('User profile permanently deleted.');
      } else {
        Solari.UI.showToast(delRes.error);
      }
    } else if (action === 'emp-delete-record') {
      var delLife = Solari.Store.deleteUser(target.dataset.empId, { fromLifecycle: true });
      if (delLife.ok) {
        Solari.Views.Employees.closeProfile();
        Solari.UI.showToast('Employee record permanently deleted.');
      } else {
        Solari.UI.showToast(delLife.error);
      }
    } else if (action === 'ws-ops-filter') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setOpsFilter) {
        Solari.Views.Workspace.setOpsFilter(target.dataset.filter || 'all');
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-ops-layout') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setOpsLayout) {
        Solari.Views.Workspace.setOpsLayout(target.dataset.layout || 'list');
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-ops-reset-filters') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.resetOpsFilters) {
        Solari.Views.Workspace.resetOpsFilters();
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-select-wf') {
      Solari.Views.Workspace.startMission(target.dataset.wfId);
      Solari.UI.renderAll();
    } else if (action === 'ws-mc-start') {
      Solari.Views.Workspace.startMission(target.dataset.wfId);
      Solari.UI.renderAll();
      var startPortalUrl = Solari.Views.Workspace.getActivePortalUrl ? Solari.Views.Workspace.getActivePortalUrl() : '';
      var curRightMode = Solari.Views.Workspace.getRightMode ? Solari.Views.Workspace.getRightMode() : 'docked';
      if (startPortalUrl && curRightMode === 'docked') {
        launchDockedPortal(startPortalUrl);
      }
      Solari.UI.showToast('Operations Hub started — Zoho opened on right side & handle time running.');
    } else if (action === 'ws-mc-start-outbound') {
      Solari.Views.Workspace.startMission('ipermit-final-inspection');
      if (Solari.Views.Workspace.setFiSubWorkflow) Solari.Views.Workspace.setFiSubWorkflow('outbound');
      if (Solari.Store && Solari.Store.recordArsWorkspaceAccess) Solari.Store.recordArsWorkspaceAccess();
      if (Solari.Views.Workspace.fetchLiveFiAirtable && Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()) {
        Solari.Views.Workspace.fetchLiveFiAirtable(false, { silent: true });
      }
      Solari.UI.renderAll();
      Solari.UI.showToast('ARS Outbound — Final Inspection Flight Deck opened.');
    } else if (action === 'ars-filter' && Solari.Views.ArsOutbound) {
      Solari.Views.ArsOutbound.setFilter(target.dataset.filter || '0calls', Solari.Store.getState());
      Solari.UI.renderAll();
    } else if (action === 'ars-center-tab' && Solari.Views.ArsOutbound) {
      Solari.Views.ArsOutbound.setCenterTab(target.dataset.tab || 'bluebook');
      Solari.UI.renderAll();
    } else if (action === 'ars-toggle-queue' && Solari.Views.ArsOutbound) {
      Solari.Views.ArsOutbound.toggleQueue();
      Solari.UI.renderAll();
    } else if (action === 'ars-select-job' && Solari.Views.ArsOutbound) {
      var arsSelId = target.dataset.jobId || '';
      Solari.Views.ArsOutbound.selectJob(arsSelId, Solari.Store.getState());
      Solari.Views.Workspace.resetAht(true);
      Solari.UI.renderAll();
    } else if (action === 'ars-outreach-tab' && Solari.Views.ArsOutbound) {
      Solari.Views.ArsOutbound.setOutreachTab(target.dataset.tab || 'checklist');
      Solari.UI.renderAll();
    } else if (action === 'ars-pick-disp' && Solari.Views.ArsOutbound) {
      Solari.Views.ArsOutbound.setSelectedDisp(target.dataset.disp || 'Scheduled');
      Solari.UI.renderAll();
    } else if (action === 'ars-double-dial' && Solari.Views.ArsOutbound) {
      var dCnt = Solari.Views.ArsOutbound.bumpDoubleDial();
      if (Solari.Store.pingArsRingCentral) Solari.Store.pingArsRingCentral();
      Solari.UI.renderAll();
      Solari.UI.showToast('Logged RingCentral Dial #' + dCnt + ' — presence timer reset.');
    } else if (action === 'ars-rc-ping') {
      if (Solari.Store.pingArsRingCentral) Solari.Store.pingArsRingCentral();
      Solari.UI.renderAll();
      Solari.UI.showToast('RingCentral Active heartbeat reset (0m ago).');
    } else if (action === 'ars-toggle-jur-override' && Solari.Views.ArsOutbound) {
      Solari.Views.ArsOutbound.toggleJurOverride();
      Solari.UI.renderAll();
    } else if (action === 'ars-apply-jur-override' && Solari.Views.ArsOutbound) {
      var ovSel = document.getElementById('ars-jur-override-sel');
      var ovVal = ovSel ? String(ovSel.value || '').trim() : '';
      var activeArsJob = Solari.Views.ArsOutbound.getActiveJobObj(Solari.Store.getState());
      if (activeArsJob && Solari.Store.updateFiOutboundJobMeta) {
        if (!ovVal) {
          Solari.Store.updateFiOutboundJobMeta(activeArsJob.id, { jurisdictionOverride: null });
        } else {
          var partsOv = ovVal.split(',');
          var cNameOv = (partsOv[0] || ovVal).trim().replace(/\b\w/g, function (ch) { return ch.toUpperCase(); });
          var sNameOv = (partsOv[1] || activeArsJob.state || 'CA').trim().toUpperCase();
          Solari.Store.updateFiOutboundJobMeta(activeArsJob.id, {
            jurisdictionOverride: {
              city: cNameOv,
              county: cNameOv + ' (Override)',
              state: sNameOv,
              jurisdictionType: 'Manual Override',
              airtableLookupKey: cNameOv + (sNameOv ? (', ' + sNameOv) : '')
            }
          });
        }
        Solari.Views.ArsOutbound.toggleJurOverride();
        Solari.UI.renderAll();
        Solari.UI.showToast(ovVal ? ('Jurisdiction overridden to ' + ovVal) : 'Restored automatic jurisdiction detection.');
      }
    } else if (action === 'ars-qr-save' && Solari.Views.ArsOutbound) {
      var qrJob = Solari.Views.ArsOutbound.getActiveJobObj(Solari.Store.getState());
      var qrVal = (Solari.Views.ArsOutbound.getState() || {}).qrLastValue || '';
      if (qrJob && qrVal && Solari.Store.updateFiOutboundJobMeta) {
        Solari.Store.updateFiOutboundJobMeta(qrJob.id, { decodedQrUrl: qrVal, hasQrPermit: true });
        Solari.UI.renderAll();
        Solari.UI.showToast('Saved decoded QR URL to Job #' + qrJob.jobNumber + '.');
      }
    } else if (action === 'ars-qr-webcam' && Solari.Views.ArsOutbound && Solari.ArsOutbound) {
      openArsQrWebcamModal();
    } else if (action === 'ars-qr-webcam-stop') {
      stopArsQrWebcam();
      Solari.UI.closeModal();
    } else if (action === 'ars-ask-gemini' && Solari.Views.ArsOutbound && Solari.ArsOutbound) {
      var gemJob = Solari.Views.ArsOutbound.getActiveJobObj(Solari.Store.getState());
      if (gemJob) {
        var gemCb = Solari.Views.Workspace && Solari.Views.Workspace.getCombinedFiCodebook ? Solari.Views.Workspace.getCombinedFiCodebook() : { cities: [] };
        var gemJur = gemJob.jurisdictionOverride || Solari.ArsOutbound.resolveJurisdictionFromAddress(gemJob.streetAddress, gemJob.assignedCity, gemJob.state, gemJob.zip, gemJob.jobType);
        var gemBb = Solari.ArsOutbound.resolveFinalSchedulingPortal(gemJur, gemJob, gemCb);
        Solari.Views.ArsOutbound.setGeminiState({ loading: true, error: '' });
        Solari.UI.renderAll();
        Solari.Store.askGeminiPortalNav({
          city: gemJur.city,
          county: gemJur.county,
          state: gemJur.state,
          finalSchedulingPortalUrl: (gemBb.finalSchedulingSite && gemBb.finalSchedulingSite.directScheduleUrl) || '',
          permitType: gemJob.jobType || 'Final Inspection',
          contractorId: gemJob.contractorId || gemJob.company || 'ARS',
          blueBookNotes: [gemBb.specialRule, gemBb.portalOutageNotice, gemBb.docsRequired].filter(Boolean).join(' | ')
        }).then(function (res) {
          Solari.Views.ArsOutbound.setGeminiState({ loading: false, guide: res });
          Solari.UI.renderAll();
          Solari.UI.showToast('Portal navigation click-path ready for ' + gemJur.city + '.');
        });
      }
    } else if (action === 'ars-gemini-verify' && Solari.Views.ArsOutbound) {
      var vJurKey = target.dataset.jurKey || '';
      var curGuide = (Solari.Views.ArsOutbound.getState() || {}).geminiTransientGuide;
      if (vJurKey && curGuide && Solari.Store.saveArsGeminiPortalGuide) {
        Solari.Store.saveArsGeminiPortalGuide(vJurKey, Object.assign({}, curGuide, { verified: true }));
        Solari.UI.renderAll();
        Solari.UI.showToast('Path verified & cached for entire ARS Outbound team!');
      }
    } else if (action === 'ars-complete-next' && Solari.Views.ArsOutbound) {
      var curArsJob = Solari.Views.ArsOutbound.getActiveJobObj(Solari.Store.getState());
      if (!curArsJob) {
        Solari.UI.showToast('Select an ARS Outbound job first.');
        return;
      }
      var uiSt = Solari.Views.ArsOutbound.getState();
      var noteGenerated = Solari.Views.ArsOutbound.buildCurrentIpNote(curArsJob);
      var hSecArs = Solari.Views.Workspace.getAhtElapsedSec ? Solari.Views.Workspace.getAhtElapsedSec() : 0;
      var compRes = Solari.Store.completeFiOutboundJob(curArsJob.id, {
        disposition: uiSt.selectedDisp || 'Scheduled',
        scheduledDate: uiSt.scheduledDate || '',
        callNote: noteGenerated,
        textlineSent: Boolean(uiSt.textlineSent),
        tenantName: uiSt.tenantName,
        tenantPhone: uiSt.tenantPhone,
        verifiedEmail: uiSt.verifiedEmail,
        decodedQrUrl: uiSt.qrLastValue,
        handlingSec: hSecArs
      });
      if (compRes && compRes.ok) {
        var nextArs = Solari.Views.ArsOutbound.advanceAfterComplete(Solari.Store.getState(), curArsJob.id);
        Solari.Views.Workspace.resetAht(true);
        Solari.UI.renderAll();
        Solari.UI.showToast(
          'Logged "' + compRes.job.queueStatus + '" for Job #' + compRes.job.jobNumber +
          (compRes.hitCertifiedMail ? ' — ✉️ Flagged for Certified Mail!' : '') +
          (nextArs ? (' · Loaded #' + nextArs.jobNumber) : ' · Filter queue clear!')
        );
      }
    } else if (action === 'ars-open-batch-import' && Solari.Views.ArsOutbound) {
      if (!Solari.Store.isSupervisorOrUp || !Solari.Store.isSupervisorOrUp()) {
        Solari.UI.showToast('Only Supervisors and above can import IPP batches.');
        return;
      }
      Solari.UI.openModal('Supervisor — Import IPP Batch (.xlsx / .csv / Paste)', Solari.Views.ArsOutbound.renderBatchImportModalHtml(), { wide: true });
    } else if (action === 'ars-batch-preview' && Solari.Views.ArsOutbound && Solari.ArsOutbound) {
      if (!Solari.Store.isSupervisorOrUp || !Solari.Store.isSupervisorOrUp()) {
        Solari.UI.showToast('Only Supervisors and above can import IPP batches.');
        return;
      }
      var ta = document.getElementById('ars-batch-textarea');
      var rawBatch = ta ? ta.value : '';
      if (rawBatch.trim()) {
        var parsedBatch = Solari.ArsOutbound.parseIpBatchText(rawBatch, 'Pasted IPP Rows');
        Solari.Views.ArsOutbound.setBatchState(rawBatch, parsedBatch, '');
      }
      Solari.UI.openModal('Supervisor — Import IPP Batch (.xlsx / .csv / Paste)', Solari.Views.ArsOutbound.renderBatchImportModalHtml(), { wide: true });
    } else if (action === 'ars-batch-confirm' && Solari.Views.ArsOutbound && Solari.ArsOutbound) {
      if (!Solari.Store.isSupervisorOrUp || !Solari.Store.isSupervisorOrUp()) {
        Solari.UI.showToast('Only Supervisors and above can import IPP batches.');
        return;
      }
      var taC = document.getElementById('ars-batch-textarea');
      var rawBatchC = taC ? taC.value : ((Solari.Views.ArsOutbound.getState() || {}).batchPasteText || '');
      var incExcl = Boolean((document.getElementById('ars-batch-include-excluded') || {}).checked);
      var updEl = document.getElementById('ars-batch-update-existing');
      var updExisting = updEl ? Boolean(updEl.checked) : true;
      var existingPrev = (Solari.Views.ArsOutbound.getState() || {}).batchPreview;
      var parsedC = (existingPrev && Array.isArray(existingPrev.rows) && existingPrev.rows.length && (!rawBatchC.trim() || (Solari.Views.ArsOutbound.getState() || {}).batchFileName))
        ? existingPrev
        : Solari.ArsOutbound.parseIpBatchText(rawBatchC, 'Pasted IPP Rows');
      if (!parsedC || !parsedC.rows || !parsedC.rows.length) {
        Solari.UI.showToast('Upload an .xlsx / .csv file or paste at least 1 job row from iPermit Pro Portal (IPP) first.');
        return;
      }
      var batchImp = Solari.Store.importArsBatchRows(parsedC.rows, { includeExcluded: incExcl, updateExisting: updExisting });
      Solari.Views.ArsOutbound.setBatchState('', null, '');
      Solari.UI.closeModal();
      var firstEligible = parsedC.rows.find(function (r) { return incExcl || !r.exclusionReason; }) || parsedC.rows[0];
      if (firstEligible) {
        Solari.Views.ArsOutbound.selectJob(firstEligible.id, Solari.Store.getState());
      }
      Solari.UI.renderAll();
      Solari.UI.showToast(
        'IPP Batch synced: ' + batchImp.added + ' added, ' + (batchImp.updated || 0) + ' updated · Skipped: ' +
        batchImp.skippedExcluded + ' excluded (NV/Riverside), ' + batchImp.skippedDup + ' duplicate.'
      );
    } else if (action === 'ws-mc-exit') {
      Solari.Views.Workspace.exitMission();
      Solari.UI.renderAll();
    } else if (action === 'ws-mc-new') {
      var curWfNew = Solari.Views.Workspace.getSelectedWorkflowId ? Solari.Views.Workspace.getSelectedWorkflowId() : '';
      var isFiNew = curWfNew === 'ipermit-final-inspection';
      var isPaNew = curWfNew === 'ipermit-permit-application';
      if (isFiNew && Solari.Views.Workspace.resetFiDrafts) Solari.Views.Workspace.resetFiDrafts();
      if (isPaNew && Solari.Views.Workspace.resetPaDrafts) Solari.Views.Workspace.resetPaDrafts();
      if ((isFiNew || isPaNew) && Solari.Views.Workspace.setFiCodebookTab) Solari.Views.Workspace.setFiCodebookTab('overview');
      Solari.Views.Workspace.resetAht(!(isFiNew || isPaNew));
      global.__solariWsResetDraft = true;
      try {
        Solari.UI.renderAll();
      } finally {
        global.__solariWsResetDraft = false;
      }
      Solari.UI.showToast(isFiNew ? 'Cleared all fields — ready for new Final Inspection job.' : (isPaNew ? 'Cleared all fields — ready for new Permit Application job.' : 'Started fresh item timer.'));
    } else if (action === 'ws-mc-width') {
      Solari.Views.Workspace.setWidthMode(target.dataset.val);
      Solari.UI.renderAll();
    } else if (action === 'ws-mc-height') {
      Solari.Views.Workspace.setHeightMode(target.dataset.val);
      Solari.UI.renderAll();
    } else if (action === 'ws-mc-toggle-sop') {
      Solari.Views.Workspace.toggleSop();
      Solari.UI.renderAll();
    } else if (action === 'ws-mc-toggle-capture') {
      Solari.Views.Workspace.toggleCapture();
      Solari.UI.renderAll();
    } else if (action === 'ws-mc-reset-batch') {
      Solari.Views.Workspace.resetBatch(Solari.Store.getState());
      Solari.UI.renderAll();
      Solari.UI.showToast('Daily batch target counter reset to 0 / 25.');
    } else if (action === 'ws-mc-today-date') {
      var dateEl = document.getElementById('ws-inv-date');
      if (dateEl) {
        var dkNow = Solari.Time.getDateKeyInZone(Solari.Time.now(), (emp && emp.timezone) || Solari.Store.getState().selectedTimezone || 'America/New_York');
        var ptsD = dkNow.split('-');
        dateEl.value = ptsD.length === 3 ? (Number(ptsD[1]) + '/' + Number(ptsD[2]) + '/' + ptsD[0]) : dkNow;
      }
    } else if (action === 'ws-mc-copy-instance') {
      var instTxt = Solari.Views.Workspace.getInstanceId ? Solari.Views.Workspace.getInstanceId() : '';
      if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
        global.navigator.clipboard.writeText(instTxt).catch(function () {});
      }
      Solari.UI.showToast('Copied Instance ID: ' + instTxt);
    } else if (action === 'ws-mc-preset') {
      var pMode = target.dataset.preset;
      var stSel = document.getElementById('ws-inv-status');
      var chkPrice = document.getElementById('ws-inv-chk-price');
      var chkEmail = document.getElementById('ws-inv-chk-email');
      var chkOrder = document.getElementById('ws-inv-chk-order');
      var chkExt = document.getElementById('ws-inv-chk-ext');
      var chkJen = document.getElementById('ws-inv-chk-jen');
      var chkRev = document.getElementById('ws-inv-chk-review');
      if (pMode === 'fees-ext') {
        if (stSel) stSel.value = 'Fees in Ext — Needs Review';
        if (chkExt) chkExt.checked = true;
        if (chkJen) chkJen.checked = true;
        if (chkRev) chkRev.checked = true;
        Solari.UI.showToast('Applied Fees in Ext Preset (tagged & flagged for review).');
      } else {
        if (stSel) stSel.value = 'Invoiced';
        if (chkPrice) chkPrice.checked = true;
        if (chkEmail) chkEmail.checked = true;
        if (chkOrder) chkOrder.checked = true;
        if (chkExt) chkExt.checked = false;
        if (chkJen) chkJen.checked = false;
        if (chkRev) chkRev.checked = false;
        Solari.UI.showToast('Applied Standard Invoice Preset.');
      }
    } else if (action === 'ws-mc-launch-docked' || action === 'ws-mc-switch-portal') {
      var portalUrl = target.dataset.url || (Solari.Views.Workspace.getActivePortalUrl ? Solari.Views.Workspace.getActivePortalUrl() : '');
      if (target.dataset.url && Solari.Views.Workspace.setActivePortalUrl) {
        Solari.Views.Workspace.setActivePortalUrl(portalUrl);
        Solari.UI.renderAll();
      }
      var rmNow = Solari.Views.Workspace.getRightMode ? Solari.Views.Workspace.getRightMode() : 'docked';
      if (portalUrl && (action === 'ws-mc-launch-docked' || rmNow !== 'embed')) {
        launchDockedPortal(portalUrl);
      }
    } else if (action === 'ws-mc-view-embed') {
      Solari.Views.Workspace.setRightMode('embed');
      Solari.UI.renderAll();
    } else if (action === 'ws-mc-view-ledger') {
      Solari.Views.Workspace.setRightMode('ledger');
      Solari.UI.renderAll();
    } else if (action === 'ws-ars-open-ledger-modal') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.renderFiOutboundLedgerModal) {
        Solari.UI.openModal(
          'ARS Outbound · Queue & Worked Ledger',
          Solari.Views.Workspace.renderFiOutboundLedgerModal(Solari.Store.getState()),
          { wide: true }
        );
      }
    } else if (action === 'ws-mc-complete-next') {
      submitMissionControlDisposition('');
    } else if (action === 'ws-mc-flag-review') {
      submitMissionControlDisposition('', { forceReview: true });
    } else if (action === 'ws-mc-submit-disp') {
      submitMissionControlDisposition(target.dataset.disp || '');
    } else if (action === 'ws-clock-switch') {
      var wsProj = Solari.Store.getProjectById(target.dataset.wfId);
      var _wasOpenWs = Boolean(Solari.Store.getOpenShift(emp.id));
      if (_wasOpenWs) {
        Solari.Store.switchSegment(emp.id, { projectId: wsProj.id, billable: !!wsProj.defaultBillable, note: 'Workspace queue switch' });
      } else {
        Solari.Store.clockIn(emp.id, { projectId: wsProj.id, billable: !!wsProj.defaultBillable, loginStatus: 'Work' });
      }
      Solari.UI.showToast('Active workflow set to ' + wsProj.name + '.');
      if (!_wasOpenWs) setTimeout(function () { maybeShowPendingJobCorrectionsModal({ trigger: 'clock-in' }); }, 450);
    } else if (action === 'ws-delete-log') {
      if (!(Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp())) {
        return Solari.UI.showToast('Only Supervisor, QA, or above can remove ledger entries. Use Request Correction instead.');
      }
      var delWsRes = Solari.Store.deleteWorkspaceLog(target.dataset.logId);
      if (document.getElementById('ws-fi-ledger-modal-root') && Solari.Views.Workspace && Solari.Views.Workspace.renderFinalInspectionLedgerModal) {
        var mbDel = document.getElementById('modal-body');
        if (mbDel) mbDel.innerHTML = Solari.Views.Workspace.renderFinalInspectionLedgerModal(Solari.Store.getState());
      }
      Solari.UI.showToast(delWsRes && delWsRes.ok ? 'Removed workspace entry.' : ((delWsRes && delWsRes.error) || 'Could not remove entry.'));
    } else if (action === 'ws-ledger-edit') {
      if (!(Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp())) {
        return Solari.UI.showToast('Only Supervisor, QA, or above can edit ledger entries directly. Use Request Correction instead.');
      }
      openLedgerCorrectionModal(target.dataset.ledgerType || 'standard', target.dataset.recordId || '', 'edit');
    } else if (action === 'ws-ledger-request-edit') {
      openLedgerCorrectionModal(target.dataset.ledgerType || 'standard', target.dataset.recordId || '', 'request');
    } else if (action === 'ws-open-correction-queue') {
      openCorrectionRequestsQueueModal(target.dataset.ledgerType || 'all');
    } else if (action === 'ws-corr-approve') {
      if (!(Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp())) {
        return Solari.UI.showToast('Only Supervisor, QA, or above can approve correction requests.');
      }
      var appReqId = target.dataset.reqId || '';
      var appNoteEl = document.getElementById('ws-ops-corr-note-' + appReqId) || document.getElementById('ws-corr-note-' + appReqId);
      var appRes = Solari.Store.resolveLedgerCorrectionRequest(appReqId, 'Approved', appNoteEl ? appNoteEl.value : '');
      if (appRes && appRes.ok) {
        Solari.UI.showToast('Approved & applied correction for ' + ((appRes.request && appRes.request.refLabel) || 'record') + '.');
        if (target.dataset.inline !== '1') openCorrectionRequestsQueueModal(target.dataset.filterType || 'all');
        Solari.UI.renderAll();
      } else {
        Solari.UI.showToast((appRes && appRes.error) || 'Failed to approve correction.');
      }
    } else if (action === 'ws-corr-edit-approve') {
      if (!(Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp())) {
        return Solari.UI.showToast('Only Supervisor, QA, or above can edit & approve correction requests.');
      }
      var eaReqId = target.dataset.reqId || '';
      var eaReq = (Solari.Store.getState().ledgerCorrectionRequests || []).find(function (r) { return r && r.id === eaReqId; });
      if (eaReq) openLedgerCorrectionModal(eaReq.ledgerType, eaReq.recordId, 'edit', eaReq);
    } else if (action === 'ws-corr-reject') {
      if (!(Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp())) {
        return Solari.UI.showToast('Only Supervisor, QA, or above can reject correction requests.');
      }
      var rejReqId = target.dataset.reqId || '';
      var rejNoteEl = document.getElementById('ws-ops-corr-note-' + rejReqId) || document.getElementById('ws-corr-note-' + rejReqId);
      var rejRes = Solari.Store.resolveLedgerCorrectionRequest(rejReqId, 'Rejected', rejNoteEl ? rejNoteEl.value : '');
      if (rejRes && rejRes.ok) {
        Solari.UI.showToast('Rejected correction request for ' + ((rejRes.request && rejRes.request.refLabel) || 'record') + '.');
        if (target.dataset.inline !== '1') openCorrectionRequestsQueueModal(target.dataset.filterType || 'all');
        Solari.UI.renderAll();
      } else {
        Solari.UI.showToast((rejRes && rejRes.error) || 'Failed to reject correction.');
      }
    } else if (action === 'ws-inv-open-all') {
      var tools = (Solari.Data && Solari.Data.INVOICING_TOOLS) ? Solari.Data.INVOICING_TOOLS : [];
      if (tools[0] && tools[0].url) {
        if (Solari.Views.Workspace.setActivePortalUrl) Solari.Views.Workspace.setActivePortalUrl(tools[0].url);
        launchDockedPortal(tools[0].url);
      }
      tools.slice(1).forEach(function (tool) {
        if (tool && tool.url) global.open(tool.url, '_blank', 'noopener,noreferrer');
      });
      Solari.UI.showToast('Snapped Zoho Invoices to right half & opened remaining Zoho/QBO tabs.');
    } else if (action === 'ws-aht-toggle') {
      if (Solari.Views.Workspace.isAhtRunning()) Solari.Views.Workspace.pauseAht();
      else Solari.Views.Workspace.startAht(false);
      Solari.UI.renderAll();
    } else if (action === 'ws-aht-reset') {
      Solari.Views.Workspace.resetAht(true);
      Solari.UI.renderAll();
    } else if (action === 'ws-inv-toggle-all') {
      Solari.Views.Workspace.toggleInvShowAll();
      Solari.UI.renderAll();
    } else if (action === 'ws-biz-toggle-all' && Solari.Views.Workspace) {
      Solari.Views.Workspace.toggleBizShowAll();
      Solari.UI.renderAll();
    } else if (action === 'ws-biz-toggle-collapse' && Solari.Views.Workspace) {
      Solari.Views.Workspace.toggleBizCollapsed();
      Solari.UI.renderAll();
    } else if (action === 'open-business-summary') {
      openBusinessInvoiceSummaryModal(target.dataset.business || '', target.dataset.scope || 'reporting');
    } else if (action === 'ws-inv-toggle-review') {
      var revTog = Solari.Store.toggleInvoicingReviewFlag(target.dataset.invId);
      if (revTog && revTog.ok && revTog.record) {
        Solari.UI.showToast(revTog.record.needsReview
          ? ('Flagged Job #' + (revTog.record.jobId || '—') + ' for Review (Operations Hub + EOD).')
          : ('Cleared Review flag on Job #' + (revTog.record.jobId || '—') + '.'));
      }
    } else if (action === 'ws-inv-delete') {
      if (!(Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp())) {
        return Solari.UI.showToast('Only Supervisor, QA, or above can remove invoicing entries. Use Request Correction instead.');
      }
      var delInv = Solari.Store.deleteInvoicingRecord(target.dataset.invId);
      Solari.UI.showToast(delInv && delInv.ok ? 'Removed invoicing entry.' : ((delInv && delInv.error) || 'Could not remove entry.'));
    } else if (action === 'ws-inv-export-csv') {
      var invRows = Solari.Views.Workspace.getFilteredInvoicingRecords(Solari.Store.getState());
      var csvEsc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      var csvText = [['JOB ID', 'Date', 'Company', 'Invoice #', 'Status', 'Notes', 'Fees in Ext', 'Jen Review', 'AHT Sec', 'Agent'].join(',')]
        .concat(invRows.map(function (r) {
          return [r.jobId, r.date, r.company, r.qbInvoiceNumber, r.status, r.notes, r.feesInExt ? 'Yes' : 'No', r.heldForJenReview ? 'Yes' : 'No', r.handlingSec || 0, r.agentName || ''].map(csvEsc).join(',');
        })).join('\n');
      var invBlob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
      var invUrl = URL.createObjectURL(invBlob);
      var invA = document.createElement('a');
      invA.href = invUrl;
      invA.download = 'ipermit-invoicing-tracker.csv';
      document.body.appendChild(invA);
      invA.click();
      document.body.removeChild(invA);
      URL.revokeObjectURL(invUrl);
      Solari.UI.showToast('Exported ' + invRows.length + ' invoicing rows to CSV.');
    } else if (action === 'ws-fi-ob-claim-next') {
      var cityFilterNext = (document.getElementById('ws-fi-ob-city') || {}).value || (Solari.Views.Workspace.getFiObCity ? Solari.Views.Workspace.getFiObCity() : 'All');
      var searchFilterNext = (document.getElementById('ws-fi-ob-search') || {}).value || (Solari.Views.Workspace.getFiObSearch ? Solari.Views.Workspace.getFiObSearch() : '');
      var claimNextRes = Solari.Store.claimFiOutboundJob(null, { city: cityFilterNext, search: searchFilterNext });
      if (claimNextRes && claimNextRes.ok) {
        if (Solari.Views.Workspace.setFiObActiveJobId) Solari.Views.Workspace.setFiObActiveJobId(claimNextRes.job.id);
        Solari.Views.Workspace.resetAht(true);
        Solari.UI.renderAll();
        Solari.UI.showToast('Claimed Job #' + claimNextRes.job.jobNumber + ' (' + claimNextRes.job.assignedCity + ').');
      } else {
        Solari.UI.showToast((claimNextRes && claimNextRes.error) || 'No queued California 0-call jobs match your filter.');
      }
    } else if (action === 'ws-fi-ob-claim') {
      var claimId = target.dataset.jobId || '';
      var claimRes = Solari.Store.claimFiOutboundJob(claimId);
      if (claimRes && claimRes.ok) {
        if (Solari.Views.Workspace.setFiObActiveJobId) Solari.Views.Workspace.setFiObActiveJobId(claimRes.job.id);
        Solari.Views.Workspace.resetAht(true);
        Solari.UI.renderAll();
        Solari.UI.showToast('Opened Job #' + claimRes.job.jobNumber + ' (' + claimRes.job.assignedCity + ').');
      } else {
        Solari.UI.showToast((claimRes && claimRes.error) || 'Could not claim job.');
      }
    } else if (action === 'ws-fi-ob-release') {
      var relJobId = target.dataset.jobId || '';
      var relOk = Solari.Store.releaseFiOutboundJob(relJobId);
      if (Solari.Views.Workspace.setFiObActiveJobId) Solari.Views.Workspace.setFiObActiveJobId('');
      Solari.UI.renderAll();
      Solari.UI.showToast(relOk ? 'Released job back to CA 0-call queue.' : 'Could not release job.');
    } else if (action === 'ws-fi-ob-requeue') {
      var reqJobId = target.dataset.jobId || '';
      var reqOk = Solari.Store.requeueFiOutboundJob(reqJobId);
      Solari.UI.renderAll();
      Solari.UI.showToast(reqOk ? 'Requeued job for outbound call.' : 'Could not requeue job.');
    } else if (action === 'ws-fi-ob-toggle-note') {
      if (Solari.Views.Workspace.toggleFiObNote) Solari.Views.Workspace.toggleFiObNote();
      Solari.UI.renderAll();
    } else if (action === 'ws-fi-ob-toggle-all') {
      if (Solari.Views.Workspace.toggleFiObShowAll) Solari.Views.Workspace.toggleFiObShowAll();
      Solari.UI.renderAll();
    } else if (action === 'ws-fi-ob-copy') {
      var copyVal = target.dataset.copyVal || '';
      if (copyVal && global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
        global.navigator.clipboard.writeText(copyVal).catch(function () {});
      }
      Solari.UI.showToast(copyVal ? ('Copied: ' + copyVal) : 'Nothing to copy.');
    } else if (action === 'ws-fi-ob-disp') {
      var activeCard = document.querySelector('[data-fi-ob-active-job-id]');
      var obJobId = activeCard ? (activeCard.getAttribute('data-fi-ob-active-job-id') || '') : '';
      if (!obJobId && Solari.Views.Workspace.getFiObActiveJobId) {
        obJobId = Solari.Views.Workspace.getFiObActiveJobId();
      }
      if (!obJobId) {
        Solari.UI.showToast('Select or claim an ARS Outbound job before recording an outbound call.');
        return;
      }
      var obDispVal = target.dataset.disp || 'Scheduled';
      var obDateVal = (document.getElementById('ws-fi-ob-date') || {}).value || '';
      var obNoteVal = (document.getElementById('ws-fi-ob-note') || {}).value || '';
      var obSmsVal = Boolean((document.getElementById('ws-fi-ob-sms') || {}).checked);
      var obHSec = Solari.Views.Workspace.getAhtElapsedSec ? Solari.Views.Workspace.getAhtElapsedSec() : 0;
      var exitAfterOb = Boolean((document.getElementById('ws-mc-exit-after') || {}).checked);
      var obRes = Solari.Store.completeFiOutboundJob(obJobId, {
        disposition: obDispVal,
        scheduledDate: obDateVal,
        callNote: obNoteVal,
        textlineSent: obSmsVal,
        handlingSec: obHSec
      });
      if (obRes && obRes.ok) {
        if (Solari.Views.Workspace.setFiObActiveJobId) Solari.Views.Workspace.setFiObActiveJobId('');
        if (exitAfterOb) {
          Solari.Views.Workspace.exitMission();
          Solari.UI.renderAll();
          Solari.UI.showToast('Logged "' + obDispVal + '" for Job #' + obRes.job.jobNumber + ' (Calls: ' + obRes.job.numberOfCalls + '). Exited queue.');
        } else {
          var nextCityOb = Solari.Views.Workspace.getFiObCity ? Solari.Views.Workspace.getFiObCity() : 'All';
          var nextSearchOb = Solari.Views.Workspace.getFiObSearch ? Solari.Views.Workspace.getFiObSearch() : '';
          var autoNext = Solari.Store.claimFiOutboundJob(null, { city: nextCityOb, search: nextSearchOb });
          if (autoNext && autoNext.ok && Solari.Views.Workspace.setFiObActiveJobId) {
            Solari.Views.Workspace.setFiObActiveJobId(autoNext.job.id);
          }
          Solari.Views.Workspace.resetAht(true);
          Solari.UI.renderAll();
          Solari.UI.showToast('Logged "' + obDispVal + '" for Job #' + obRes.job.jobNumber + ' (Calls: ' + obRes.job.numberOfCalls + ')' + (autoNext && autoNext.ok ? (' · Next: #' + autoNext.job.jobNumber) : ' · Queue empty!'));
        }
      } else {
        Solari.UI.showToast((obRes && obRes.error) || 'Could not log outbound disposition.');
      }
    } else if (action === 'ws-fi-ob-export-csv') {
      var obEmpNow = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
      var obRows = Solari.Views.Workspace.getFilteredFiOutboundQueue ? Solari.Views.Workspace.getFilteredFiOutboundQueue(Solari.Store.getState(), obEmpNow) : [];
      var obEsc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      var obCsv = [['Job Number', 'Homeowner Name', 'Street Address', 'Assigned City', 'City Type', 'Company Name', 'Job Type', 'Number of Calls', 'Status', 'Disposition', 'Scheduled Date', 'Textline Sent', 'Call Note', 'Assigned / Completed By'].join(',')]
        .concat(obRows.map(function (r) {
          return [r.jobNumber, r.homeowner || r.homeownerName || '', r.streetAddress, r.assignedCity, r.cityType, r.company || r.companyName || '', r.jobType, r.numberOfCalls, r.queueStatus, r.lastDisposition || r.disposition || '', r.scheduledDate, r.textlineSent ? 'Yes' : 'No', r.callNote, r.completedByName || r.claimedByName || ''].map(obEsc).join(',');
        })).join('\n');
      var obBlob = new Blob([obCsv], { type: 'text/csv;charset=utf-8;' });
      var obUrl = URL.createObjectURL(obBlob);
      var obA = document.createElement('a');
      obA.href = obUrl;
      obA.download = 'ipermit-fi-outbound-ca.csv';
      document.body.appendChild(obA);
      obA.click();
      document.body.removeChild(obA);
      URL.revokeObjectURL(obUrl);
      Solari.UI.showToast('Exported ' + obRows.length + ' CA outbound queue row(s) to CSV.');
    } else if (action === 'ws-fi-toggle-tag') {
      var fiTg = target.dataset.tag || '';
      if (fiTg && Solari.Views.Workspace && Solari.Views.Workspace.toggleFiTag) {
        Solari.Views.Workspace.toggleFiTag(fiTg);
        syncFiDraftStateFromDom();
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-inspect-job') {
      openFiJobDetailsModal(target.dataset.logId || '');
    } else if (action === 'ws-fi-load-log') {
      var loadLogId = target.dataset.logId || '';
      var loadedLog = (Solari.Store.getState().workspaceLogs || []).find(function (l) { return l && l.id === loadLogId; });
      if (loadedLog && !(Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp()) && !(loadedLog.needsFollowUp && !loadedLog.followUpResolved)) {
        openLedgerCorrectionModal('final-inspection', loadedLog.id, 'request');
        return Solari.UI.showToast('Closed FI records require Supervisor/QA approval to edit — submit a Correction Request.');
      }
      if (loadedLog && Solari.Views.Workspace) {
        if (document.getElementById('ws-fi-ledger-modal-root') && Solari.UI.closeModal) {
          Solari.UI.closeModal();
        }
        if (Solari.Views.Workspace.resetFiDrafts) Solari.Views.Workspace.resetFiDrafts();
        if (Solari.Views.Workspace.setFiSubWorkflow) Solari.Views.Workspace.setFiSubWorkflow('standard');
        if (Solari.Views.Workspace.setFiEditingLogId) Solari.Views.Workspace.setFiEditingLogId(loadedLog.id);
        if (Solari.Views.Workspace.setFiSelectedTags) Solari.Views.Workspace.setFiSelectedTags(loadedLog.tags || []);
        if (Solari.Views.Workspace.setFiDraftState) {
          Solari.Views.Workspace.setFiDraftState({
            address: loadedLog.address || '',
            contractorCode: loadedLog.contractorCode || '',
            prefDate: loadedLog.preferredDate || '',
            backupDate: loadedLog.backupDate || '',
            ladder: loadedLog.ladder || 'No Ladder Needed',
            permitStatus: loadedLog.permitStatus || 'On Hand (Ready)',
            disposition: loadedLog.disposition || loadedLog.status || 'Final Scheduled',
            jobSource: loadedLog.jobSource || 'Phone Call',
            inspectionType: loadedLog.inspectionType || 'Electrical',
            schedulingChannel: loadedLog.schedulingChannel || 'Portal Scheduling',
            summaryTemplate: loadedLog.summaryTemplate || 'phone-call',
            summaryNotes: loadedLog.summaryNotes || '',
            summaryNotesEdited: Boolean(loadedLog.summaryNotes)
          });
        }
        if (Solari.Views.Workspace.setFiCodebookTab) Solari.Views.Workspace.setFiCodebookTab('overview');
        global.__solariWsResetDraft = true;
        try {
          Solari.UI.renderAll();
        } finally {
          global.__solariWsResetDraft = false;
        }
        Solari.UI.showToast('Loaded Job #' + (loadedLog.jobNumber || loadedLog.caseNumber) + ' for follow-up update.');
      }
    } else if (action === 'ws-pa-toggle-section') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.togglePaSection) {
        Solari.Views.Workspace.togglePaSection(target.dataset.section || '');
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-pa-open-gearth') {
      var geAddr = ((document.getElementById('ws-pa-address') || {}).value) || (Solari.Views.Workspace.getPaDraftState ? Solari.Views.Workspace.getPaDraftState().address : '');
      var geUrl = (Solari.PermitTools && Solari.PermitTools.getGoogleEarthUrl) ? Solari.PermitTools.getGoogleEarthUrl(geAddr) : ('https://earth.google.com/web/search/' + encodeURIComponent(geAddr || ''));
      target.href = geUrl;
    } else if (action === 'ws-pa-open-streetview') {
      var svDraft = Solari.Views.Workspace.getPaDraftState ? Solari.Views.Workspace.getPaDraftState() : {};
      var svAddr = ((document.getElementById('ws-pa-address') || {}).value) || svDraft.address || '';
      var svUrl = (Solari.PermitTools && Solari.PermitTools.getGoogleStreetViewUrl) ? Solari.PermitTools.getGoogleStreetViewUrl(svAddr, svDraft.coords) : ('https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(svAddr || '') + '&layer=c');
      target.href = svUrl;
    } else if (action === 'ws-pa-mode-aerial') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) Solari.Views.Workspace.setPaDraftState({ mapViewMode: 'aerial' });
      Solari.UI.renderAll();
    } else if (action === 'ws-pa-mode-street') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) Solari.Views.Workspace.setPaDraftState({ mapViewMode: 'street' });
      Solari.UI.renderAll();
    } else if (action === 'ws-pa-propmap-clear') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) Solari.Views.Workspace.setPaDraftState({ propertyMapDataUrl: '', propertyMapMeta: null });
      Solari.UI.renderAll();
    } else if (action === 'ws-pa-fetch-sat') {
      var satAddr = ((document.getElementById('ws-pa-address') || {}).value) || (Solari.Views.Workspace.getPaDraftState ? Solari.Views.Workspace.getPaDraftState().address : '');
      if (!satAddr) return Solari.UI.showToast('Enter an Address first to auto-fetch satellite imagery.');
      if (!Solari.PermitTools || !Solari.PermitTools.fetchSatelliteImageForAddress) return Solari.UI.showToast('Site Plan Tools unavailable.');
      Solari.UI.showToast('Fetching aerial satellite imagery...');
      Solari.PermitTools.fetchSatelliteImageForAddress(satAddr).then(function (res) {
        var dUrl = typeof res === 'string' ? res : (res && res.dataUrl);
        var coords = (res && typeof res === 'object' && isFinite(res.lat)) ? { lat: res.lat, lon: res.lon } : null;
        var ftPerPx = (res && typeof res === 'object' && res.ftPerPx) ? res.ftPerPx : 0.35;
        Solari.Views.Workspace.setPaDraftState({
          siteImageDataUrl: dUrl || '',
          coords: coords,
          ftPerPx: ftPerPx,
          siteImageMeta: { label: 'Satellite Imagery (' + satAddr + ')', width: 600, height: 600 }
        });
        Solari.UI.renderAll();
        Solari.UI.showToast('Loaded aerial imagery (' + Number(ftPerPx).toFixed(2) + ' ft/px)! Click Gemini Auto-Draw or Done Import.');
      }).catch(function (err) {
        Solari.UI.showToast((err && err.message) || 'Could not auto-fetch satellite map.');
      });
    } else if (action === 'ws-pa-site-paste') {
      if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.read) {
        global.navigator.clipboard.read().then(function (items) {
          for (var i = 0; i < items.length; i++) {
            var imgType = items[i].types.find(function (tp) { return tp.indexOf('image/') === 0; });
            if (imgType) {
              return items[i].getType(imgType).then(function (blob) {
                var r = new FileReader();
                r.onload = function () {
                  var dUrl = String(r.result || '');
                  var im = new Image();
                  im.onload = function () {
                    Solari.Views.Workspace.setPaDraftState({
                      siteImageDataUrl: dUrl,
                      siteImageMeta: { label: 'Pasted Clipboard Image', width: im.naturalWidth, height: im.naturalHeight }
                    });
                    Solari.UI.renderAll();
                    Solari.UI.showToast('Pasted image! Click "Done Import — Generate Site Plan".');
                  };
                  im.src = dUrl;
                };
                r.readAsDataURL(blob);
              });
            }
          }
          Solari.UI.showToast('No image found in clipboard. Copy a map/photo or press Ctrl+V.');
        }).catch(function () {
          Solari.UI.showToast('Press Ctrl+V anywhere in Permit Application to paste a screenshot.');
        });
      } else {
        Solari.UI.showToast('Press Ctrl+V anywhere in Permit Application to paste a screenshot.');
      }
    } else if (action === 'ws-pa-site-load-url') {
      var imgUrlVal = String(((document.getElementById('ws-pa-site-url') || {}).value) || '').trim();
      if (!imgUrlVal) return Solari.UI.showToast('Paste an image URL first.');
      Solari.Views.Workspace.setPaDraftState({ siteImageUrl: imgUrlVal });
      var uImg = new Image();
      uImg.crossOrigin = 'anonymous';
      uImg.onload = function () {
        var dataOut = imgUrlVal;
        try {
          var tc = document.createElement('canvas');
          tc.width = uImg.naturalWidth;
          tc.height = uImg.naturalHeight;
          tc.getContext('2d').drawImage(uImg, 0, 0);
          dataOut = tc.toDataURL('image/jpeg', 0.92);
        } catch (e) {}
        Solari.Views.Workspace.setPaDraftState({
          siteImageDataUrl: dataOut,
          siteImageMeta: { label: 'Image from URL', width: uImg.naturalWidth, height: uImg.naturalHeight }
        });
        Solari.UI.renderAll();
        Solari.UI.showToast('Loaded site image URL! Click "Done Import — Generate Site Plan".');
      };
      uImg.onerror = function () {
        Solari.UI.showToast('Could not load URL (site may block hotlinking). Take a screenshot and press Ctrl+V or upload it.');
      };
      uImg.src = imgUrlVal;
    } else if (action === 'ws-pa-site-clear') {
      Solari.Views.Workspace.setPaDraftState({ siteImageDataUrl: '', siteImageMeta: null, siteImageUrl: '' });
      Solari.UI.renderAll();
    } else if (action === 'ws-pa-done-import' || action === 'ws-pa-open-blank-siteplan' || action === 'ws-pa-gemini-draw') {
      if (!Solari.PermitTools || !Solari.PermitTools.openSitePlanModal) return Solari.UI.showToast('Site Plan Generator unavailable.');
      var paDraftNow = Solari.Views.Workspace.getPaDraftState ? Solari.Views.Workspace.getPaDraftState() : {};
      var spMeta = {
        jobId: ((document.getElementById('ws-pa-job') || {}).value) || paDraftNow.jobId || '',
        contractorCode: ((document.getElementById('ws-pa-contractor-code') || {}).value) || paDraftNow.contractorCode || '',
        address: ((document.getElementById('ws-pa-address') || {}).value) || paDraftNow.address || '',
        homeowner: ((document.getElementById('ws-pa-homeowner') || {}).value) || paDraftNow.homeowner || '',
        scope: ((document.getElementById('ws-pa-scope') || {}).value) || paDraftNow.scope || '',
        jobType: ((document.getElementById('ws-pa-job-type') || {}).value) || paDraftNow.jobType || 'changeout',
        buildingType: ((document.getElementById('ws-pa-bldg-type') || {}).value) || paDraftNow.buildingType || 'SFR',
        aerialImageDataUrl: action === 'ws-pa-open-blank-siteplan' ? '' : (paDraftNow.siteImageDataUrl || ''),
        imageDataUrl: action === 'ws-pa-open-blank-siteplan' ? '' : (paDraftNow.siteImageDataUrl || ''),
        propertyMapDataUrl: paDraftNow.propertyMapDataUrl || '',
        propertyMapLabel: (paDraftNow.propertyMapMeta && paDraftNow.propertyMapMeta.label) || '',
        coords: paDraftNow.coords || null,
        ftPerPx: paDraftNow.ftPerPx || 0.35,
        autoGemini: action === 'ws-pa-gemini-draw',
        sourceLabel: (paDraftNow.siteImageMeta && paDraftNow.siteImageMeta.label) || 'Google Earth / Aerial Scan'
      };
      Solari.PermitTools.openSitePlanModal(spMeta, {
        onAttached: function () {
          if (Solari.UI && Solari.UI.renderAll) Solari.UI.renderAll();
        }
      });
    } else if (action === 'ws-pa-download-siteplan') {
      if (Solari.PermitTools && Solari.PermitTools.getSitePlanState) {
        var spSt = Solari.PermitTools.getSitePlanState();
        var spBytes = spSt.lastGeneratedPdfBytes || Solari.PermitTools.exportSitePlanPdfBytes();
        Solari.PermitTools.downloadBytesAsPdf(spBytes, spSt.lastGeneratedFilename || 'site-plan.pdf');
      }
    } else if (action === 'ws-pa-open-pdf-editor' || action === 'ws-pa-open-sample-pdf') {
      if (Solari.PermitTools && Solari.PermitTools.openPdfEditorModal) {
        Solari.PermitTools.openPdfEditorModal({ loadSample: true });
      }
    } else if (action === 'ws-pa-edit-siteplan-pdf') {
      if (Solari.PermitTools && Solari.PermitTools.openPdfEditorModal) {
        var spStateNow = Solari.PermitTools.getSitePlanState();
        var bytesNow = spStateNow.lastGeneratedPdfBytes || Solari.PermitTools.exportSitePlanPdfBytes();
        var offSp = document.createElement('canvas');
        offSp.width = 1062;
        offSp.height = 1375;
        Solari.PermitTools.renderSitePlanCanvas(offSp, spStateNow, { forPdf: true });
        Solari.PermitTools.openPdfEditorModal({
          bytes: bytesNow,
          fileName: spStateNow.lastGeneratedFilename || 'site-plan.pdf',
          fallbackCanvases: [offSp]
        });
      }
    } else if (action === 'ws-fi-toggle-section') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.toggleFiSection) {
        Solari.Views.Workspace.toggleFiSection(target.dataset.section || '');
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-section-tab') {
      var nextSec = target.dataset.section || 'ho';
      if (Solari.Views.Workspace && Solari.Views.Workspace.setFiActiveSection) {
        Solari.Views.Workspace.setFiActiveSection(nextSec);
      }
      var isAllView = Solari.Views.Workspace && Solari.Views.Workspace.getFiViewMode && Solari.Views.Workspace.getFiViewMode() === 'all';
      ['ho', 'details', 'summary'].forEach(function (secKey) {
        var panel = document.getElementById('ws-fi-sec-' + secKey);
        if (panel) panel.classList.toggle('fi-sec-hidden', !isAllView && secKey !== nextSec);
      });
      var tabButtons = document.querySelectorAll('#ws-fi-section-tabs .fi-sec-tab');
      Array.prototype.forEach.call(tabButtons, function (btn) {
        var isAct = btn.dataset.section === nextSec;
        btn.classList.toggle('active', isAct);
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      });
      if (isAllView) {
        var jumpPanel = document.getElementById('ws-fi-sec-' + nextSec);
        if (jumpPanel && jumpPanel.scrollIntoView) {
          try { jumpPanel.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
        }
      }
      updateFiLiveIndicators();
    } else if (action === 'ws-fi-toggle-view-mode') {
      var newMode = (Solari.Views.Workspace && Solari.Views.Workspace.toggleFiViewMode)
        ? Solari.Views.Workspace.toggleFiViewMode()
        : 'focused';
      var curActiveSec = (Solari.Views.Workspace && Solari.Views.Workspace.getFiActiveSection)
        ? Solari.Views.Workspace.getFiActiveSection()
        : 'ho';
      var focusedNow = newMode !== 'all';
      ['ho', 'details', 'summary'].forEach(function (secKey) {
        var panel = document.getElementById('ws-fi-sec-' + secKey);
        if (panel) panel.classList.toggle('fi-sec-hidden', focusedNow && secKey !== curActiveSec);
      });
      var vmBtn = document.getElementById('ws-fi-view-mode-btn');
      if (vmBtn) vmBtn.textContent = focusedNow ? 'View: Focused Step' : 'View: All Sections';
    } else if (action === 'ws-fi-toggle-all-tags') {
      var showAllNow = (Solari.Views.Workspace && Solari.Views.Workspace.toggleFiShowAllTags)
        ? Solari.Views.Workspace.toggleFiShowAllTags()
        : false;
      var srchEl = document.getElementById('ws-fi-tag-search');
      renderFiTagTrayInPlace(srchEl ? srchEl.value : '', showAllNow);
      var allBtn = document.getElementById('ws-fi-toggle-all-tags-btn');
      var totalTagCnt = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_TAGS)) ? Solari.Fi02Data.FI_TAGS.length : 84;
      if (allBtn) allBtn.textContent = showAllNow ? 'Hide All ▴' : ('All ' + totalTagCnt + ' ▾');
    } else if (action === 'ws-fi-jump-followups') {
      if (Solari.Views.Workspace) {
        if (Solari.Views.Workspace.setRightMode) Solari.Views.Workspace.setRightMode('airtable');
        if (Solari.Views.Workspace.setFiCodebookTab) Solari.Views.Workspace.setFiCodebookTab('followups');
        if (Solari.Views.Workspace.setWidthMode && document.querySelector('.mc-split.mc-w-full')) {
          Solari.Views.Workspace.setWidthMode('5050');
        }
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-jump-sop') {
      if (Solari.Views.Workspace) {
        if (Solari.Views.Workspace.setRightMode) Solari.Views.Workspace.setRightMode('airtable');
        if (Solari.Views.Workspace.setFiCodebookTab) Solari.Views.Workspace.setFiCodebookTab('script');
        if (Solari.Views.Workspace.setWidthMode && document.querySelector('.mc-split.mc-w-full')) {
          Solari.Views.Workspace.setWidthMode('5050');
        }
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-layout-toggle') {
      var layPop = document.getElementById('ws-fi-layout-popover');
      var layBtn = document.getElementById('ws-fi-layout-btn');
      if (layPop) {
        var nextHidden = !layPop.hidden;
        layPop.hidden = nextHidden;
        if (layBtn) layBtn.setAttribute('aria-expanded', nextHidden ? 'false' : 'true');
      }
    } else if (action === 'ws-fi-gb-apply-onsite' || action === 'ws-fi-gb-modal-fix-onsite') {
      var inspElGb = document.getElementById('ws-fi-inspector-req');
      if (inspElGb) {
        inspElGb.value = 'Contractor Tech On-Site';
      }
      if (Solari.Views.Workspace && Solari.Views.Workspace.getFiSelectedTags && Solari.Views.Workspace.toggleFiTag) {
        var curTagsGb = Solari.Views.Workspace.getFiSelectedTags();
        if (curTagsGb.indexOf('NOTIFY CONTRACTOR-TECH ON SITE') === -1) {
          Solari.Views.Workspace.toggleFiTag('NOTIFY CONTRACTOR-TECH ON SITE');
        }
      }
      if (Solari.Views.Workspace && Solari.Views.Workspace.setFiInspectorSynced) {
        Solari.Views.Workspace.setFiInspectorSynced(Date.now());
      }
      syncFiDraftStateFromDom();
      if (action === 'ws-fi-gb-modal-fix-onsite' && Solari.UI && Solari.UI.closeModal) {
        Solari.UI.closeModal();
      }
      Solari.UI.renderAll();
      var inspElAfter = document.getElementById('ws-fi-inspector-req');
      if (inspElAfter) inspElAfter.value = 'Contractor Tech On-Site';
      Solari.UI.showToast('Applied: Inspector = Contractor Tech On-Site + Tag "NOTIFY CONTRACTOR-TECH ON SITE".');
    } else if (action === 'ws-fi-gb-apply-ladder' || action === 'ws-fi-gb-modal-fix-ladder') {
      var ladValGb = target.dataset.ladderVal || 'Contractor Ladder';
      var ladElGb = document.getElementById('ws-fi-ladder');
      if (ladElGb) ladElGb.value = ladValGb;
      if (Solari.Views.Workspace && Solari.Views.Workspace.setFiDraftState) {
        Solari.Views.Workspace.setFiDraftState({ ladder: ladValGb });
      }
      if (Solari.Views.Workspace && Solari.Views.Workspace.getFiSelectedTags && Solari.Views.Workspace.toggleFiTag) {
        var ladTag = /ipermit/i.test(ladValGb) ? 'IPERMIT PROVIDING LADDER' : 'CALL CONTRACTOR TO BOOK LADDER';
        if (Solari.Views.Workspace.getFiSelectedTags().indexOf(ladTag) === -1) {
          Solari.Views.Workspace.toggleFiTag(ladTag);
        }
      }
      syncFiDraftStateFromDom();
      refreshFiSummaryTemplate(false);
      if (action === 'ws-fi-gb-modal-fix-ladder' && Solari.UI && Solari.UI.closeModal) {
        Solari.UI.closeModal();
      }
      Solari.UI.renderAll();
      Solari.UI.showToast('Applied Ladder Rule: ' + ladValGb + '.');
    } else if (action === 'ws-fi-gb-ack') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.ackFiGuidebookAlerts) {
        var curScanAck = Solari.Views.Workspace.getActiveFiGuidebookScan ? Solari.Views.Workspace.getActiveFiGuidebookScan() : null;
        Solari.Views.Workspace.ackFiGuidebookAlerts(!(curScanAck && curScanAck.acked));
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-gb-toggle') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.toggleFiGuidebookCollapse) {
        Solari.Views.Workspace.toggleFiGuidebookCollapse();
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-gb-modal-confirm-save') {
      var pendingDispGb = target.dataset.pendingDisp || '';
      if (Solari.Views.Workspace && Solari.Views.Workspace.ackFiGuidebookAlerts) {
        Solari.Views.Workspace.ackFiGuidebookAlerts(true);
      }
      if (Solari.UI && Solari.UI.closeModal) Solari.UI.closeModal();
      submitMissionControlDisposition(pendingDispGb, { bypassGuidebookGuard: true });
    } else if (action === 'ws-fi-refill-tpl') {
      refreshFiSummaryTemplate(true);
      Solari.UI.showToast('Re-filled summary notes from captured form fields.');
    } else if (action === 'ws-fi-copy-summary-notes') {
      var snVal = ((document.getElementById('ws-fi-summary-notes') || {}).value) || '';
      copyTextWithFallback(snVal, 'Summary Notes (Template)', 'Copied Summary Notes to clipboard.');
    } else if (action === 'ws-fi-copy-inspection-summary') {
      var fvInsp = getFiActiveFormValues();
      var inspSumTxt = (Solari.Views.Workspace && Solari.Views.Workspace.buildFiInspectionSummaryText)
        ? Solari.Views.Workspace.buildFiInspectionSummaryText(fvInsp)
        : '';
      copyTextWithFallback(inspSumTxt, 'Inspection Summary', 'Copied formatted Inspection Summary to clipboard.');
    } else if (action === 'ws-fi-open-followup-modal') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.renderFinalInspectionLedgerModal) {
        Solari.UI.openModal(
          'Final Inspections · Follow-Up & Tracking Ledger',
          Solari.Views.Workspace.renderFinalInspectionLedgerModal(Solari.Store.getState()),
          { wide: true }
        );
      }
    } else if (action === 'ws-fi-ledger-filter-pill') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setFiLedgerFilter) {
        Solari.Views.Workspace.setFiLedgerFilter(target.dataset.filter || 'all');
        if (document.getElementById('ws-fi-ledger-modal-root') && Solari.Views.Workspace.renderFinalInspectionLedgerModal) {
          var mbFlt = document.getElementById('modal-body');
          if (mbFlt) mbFlt.innerHTML = Solari.Views.Workspace.renderFinalInspectionLedgerModal(Solari.Store.getState());
        } else {
          Solari.UI.renderAll();
        }
      }
    } else if (action === 'ws-fi-ledger-toggle-detail') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.toggleFiLedgerDetail) {
        Solari.Views.Workspace.toggleFiLedgerDetail(target.dataset.logId || '');
        if (document.getElementById('ws-fi-ledger-modal-root') && Solari.Views.Workspace.renderFinalInspectionLedgerModal) {
          var mbDet = document.getElementById('modal-body');
          if (mbDet) mbDet.innerHTML = Solari.Views.Workspace.renderFinalInspectionLedgerModal(Solari.Store.getState());
        } else {
          Solari.UI.renderAll();
        }
      }
    } else if (action === 'ws-fi-ledger-toggle-mine') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.toggleFiLedgerMineOnly) {
        Solari.Views.Workspace.toggleFiLedgerMineOnly();
        if (document.getElementById('ws-fi-ledger-modal-root') && Solari.Views.Workspace.renderFinalInspectionLedgerModal) {
          var mbMine = document.getElementById('modal-body');
          if (mbMine) mbMine.innerHTML = Solari.Views.Workspace.renderFinalInspectionLedgerModal(Solari.Store.getState());
        } else {
          Solari.UI.renderAll();
        }
      }
    } else if (action === 'ws-fi-clear-edit') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.resetFiDrafts) Solari.Views.Workspace.resetFiDrafts();
      if (Solari.Views.Workspace && Solari.Views.Workspace.setFiCodebookTab) Solari.Views.Workspace.setFiCodebookTab('overview');
      if (Solari.Views.Workspace && Solari.Views.Workspace.resetAht) Solari.Views.Workspace.resetAht(false);
      global.__solariWsResetDraft = true;
      try {
        Solari.UI.renderAll();
      } finally {
        global.__solariWsResetDraft = false;
      }
      Solari.UI.showToast('Cleared all fields — ready for new Final Inspection job.');
    } else if (action === 'ws-fi-resolve-followup') {
      var fuLogId = target.dataset.logId || '';
      var fuRes = Solari.Store.resolveFiFollowUp ? Solari.Store.resolveFiFollowUp(fuLogId) : null;
      if (fuRes && fuRes.ok) {
        if (Solari.Views.Workspace && Solari.Views.Workspace.getFiEditingLogId && Solari.Views.Workspace.getFiEditingLogId() === fuLogId) {
          Solari.Views.Workspace.setFiEditingLogId('');
        }
        if (document.getElementById('ws-fi-ledger-modal-root') && Solari.Views.Workspace && Solari.Views.Workspace.renderFinalInspectionLedgerModal) {
          var mbRes = document.getElementById('modal-body');
          if (mbRes) mbRes.innerHTML = Solari.Views.Workspace.renderFinalInspectionLedgerModal(Solari.Store.getState());
        }
        Solari.UI.renderAll();
        Solari.UI.showToast('Marked Follow-Up resolved for Job #' + (fuRes.item.jobNumber || fuRes.item.caseNumber) + '.');
      } else {
        Solari.UI.showToast((fuRes && fuRes.error) || 'Could not resolve follow-up.');
      }
    } else if (action === 'ws-fi-toggle-followups') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.toggleFiFollowUps) {
        Solari.Views.Workspace.toggleFiFollowUps();
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-cb-tab') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setFiCodebookTab) {
        var nextAtTab = target.dataset.tab || 'search';
        Solari.Views.Workspace.setFiCodebookTab(nextAtTab);
        Solari.UI.renderAll();
        if (nextAtTab === 'explorer' && Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()) {
          var expNow = Solari.Views.Workspace.getFiAtExplorerState ? Solari.Views.Workspace.getFiAtExplorerState() : null;
          if (expNow && (!expNow.bases || !expNow.bases.length) && !expNow.loading) {
            loadFiAirtableExplorerBases(false);
          }
        }
      }
    } else if (action === 'ws-fi-at-sync') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.fetchLiveFiAirtable) {
        Solari.UI.renderAll();
        Solari.Views.Workspace.fetchLiveFiAirtable(true).then(function (r) {
          if (r && r.ok) {
            Solari.UI.showToast('Synced ' + (r.cities ? r.cities.length : 0) + ' cities & ' + (r.contractors ? r.contractors.length : 0) + ' contractors from Airtable (Read-Only).');
          } else {
            Solari.UI.showToast((r && r.error) || 'Could not sync live Airtable.');
          }
        });
      }
    } else if (action === 'ws-fi-at-copy') {
      var atCopyVal = target.dataset.copyVal || '';
      var atCopyLbl = target.dataset.copyLabel || 'value';
      copyTextWithFallback(atCopyVal, 'Airtable ' + atCopyLbl + ' (Read-Only)', 'Copied ' + atCopyLbl + ' to clipboard.');
    } else if (action === 'ws-fi-at-explorer-load-bases') {
      loadFiAirtableExplorerBases(true);
    } else if (action === 'ws-fi-at-explorer-search-btn') {
      var expStateBtn = (Solari.Views.Workspace && Solari.Views.Workspace.getFiAtExplorerState) ? Solari.Views.Workspace.getFiAtExplorerState() : {};
      var expQBtn = ((document.getElementById('ws-fi-at-explorer-search') || {}).value) || expStateBtn.search || '';
      if (Solari.Views.Workspace && Solari.Views.Workspace.setFiAtExplorerState) {
        Solari.Views.Workspace.setFiAtExplorerState({ fiAtExplorerSearch: expQBtn });
      }
      loadFiAirtableExplorerRecords(expStateBtn.baseId, expStateBtn.tableId, expQBtn);
    } else if (action === 'ws-fi-cb-filter') {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setFiCodebookFilter) {
        Solari.Views.Workspace.setFiCodebookFilter(target.dataset.filter || 'all');
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-ask-gemini' && Solari.Views.Workspace && Solari.Store.askGeminiPortalNav) {
      var fiGemCity = target.dataset.city || '';
      var fiGemKey = (target.dataset.jurKey || fiGemCity || '').trim().toLowerCase();
      if (fiGemKey) {
        var fiGemCtx = Solari.Views.Workspace.getFiCityGuideContext
          ? Solari.Views.Workspace.getFiCityGuideContext(fiGemCity)
          : { city: fiGemCity };
        Solari.Views.Workspace.setFiGeminiState(fiGemKey, { loading: true, open: true });
        Solari.UI.renderAll();
        Solari.Store.askGeminiPortalNav(fiGemCtx).then(function (res) {
          Solari.Views.Workspace.setFiGeminiState(fiGemKey, { loading: false, guide: res, open: true });
          Solari.UI.renderAll();
          Solari.UI.showToast('Scheduling click-path ready for ' + (fiGemCity || fiGemKey) + '.');
        });
      }
    } else if (action === 'ws-fi-gemini-verify' && Solari.Views.Workspace && Solari.Store.saveArsGeminiPortalGuide) {
      var fiVerKey = (target.dataset.jurKey || '').trim().toLowerCase();
      var fiStMap = (Solari.Store.getState().fiArsOutbound && Solari.Store.getState().fiArsOutbound.geminiPortalGuideCache) || {};
      var fiVerGuide = (Solari.Views.Workspace.getFiGeminiTransientGuide && Solari.Views.Workspace.getFiGeminiTransientGuide(fiVerKey)) || fiStMap[fiVerKey] || null;
      if (fiVerKey && fiVerGuide) {
        Solari.Store.saveArsGeminiPortalGuide(fiVerKey, Object.assign({}, fiVerGuide, { verified: true }));
        Solari.UI.renderAll();
        Solari.UI.showToast('Scheduling path verified & shared across Final Inspection & ARS Outbound!');
      }
    } else if (action === 'ws-fi-gemini-close' && Solari.Views.Workspace) {
      var fiClsKey = (target.dataset.jurKey || '').trim().toLowerCase();
      if (fiClsKey && Solari.Views.Workspace.setFiGeminiState) {
        Solari.Views.Workspace.setFiGeminiState(fiClsKey, { open: false });
        Solari.UI.renderAll();
      }
    } else if (action === 'ws-fi-cb-apply') {
      var cbCity = target.dataset.city || '';
      var cbVpn = target.dataset.vpn === '1';
      var cbNoteEl = document.getElementById('ws-fi-notes');
      if (cbNoteEl && cbCity && cbNoteEl.value.indexOf(cbCity) === -1) {
        cbNoteEl.value = (cbNoteEl.value ? (cbNoteEl.value.trim() + ' · ') : '') + '[City Codebook: ' + cbCity + (cbVpn ? ' (US VPN)' : '') + ']';
      }
      if (cbVpn && Solari.Views.Workspace && Solari.Views.Workspace.getFiSelectedTags && Solari.Views.Workspace.toggleFiTag) {
        var curFiTags = Solari.Views.Workspace.getFiSelectedTags();
        if (curFiTags.indexOf('Out-of-State (VPN)') === -1) {
          Solari.Views.Workspace.toggleFiTag('Out-of-State (VPN)');
          Solari.UI.renderAll();
        }
      }
      Solari.UI.showToast('Applied Codebook rules for ' + (cbCity || 'city') + (cbVpn ? ' — ensure US WireGuard VPN is active!' : '.'));
    } else if (action === 'ws-fi-at-save-embed') {
      var atUrlVal = (document.getElementById('ws-fi-at-embed-url') || {}).value || '';
      var atSaveRes = Solari.Store.setFiAirtableConfig ? Solari.Store.setFiAirtableConfig({ embedUrl: atUrlVal }) : null;
      if (atSaveRes && atSaveRes.ok) {
        Solari.UI.renderAll();
        Solari.UI.showToast(atSaveRes.config.embedUrl ? 'Saved read-only Airtable Embed URL.' : 'Cleared Airtable Embed URL.');
      } else {
        Solari.UI.showToast((atSaveRes && atSaveRes.error) || 'Could not save Airtable URL.');
      }
    } else if (action === 'ws-fi-cb-add-modal') {
      Solari.UI.openModal(
        'Add Airtable Codebook Rule (City or Contractor)',
        '<form id="form-fi-cb-rule" style="display:flex; flex-direction:column; gap:10px;">' +
          '<div class="grid-2" style="gap:10px;">' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="fi-cb-kind">Rule Type</label><select id="fi-cb-kind" class="select"><option value="city">City / Jurisdiction Rule</option><option value="contractor">Contractor Account Rule</option></select></div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="fi-cb-name">City / Contractor Name *</label><input id="fi-cb-name" class="input" type="text" placeholder="e.g., Lexington, MA (Town) or Jetson Account" required /></div>' +
          '</div>' +
          '<div class="grid-2" style="gap:10px;">' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="fi-cb-channel">Scheduling Channel</label><select id="fi-cb-channel" class="select"><option value="portal">Online Portal</option><option value="phone">Phone / IVR</option><option value="email">Email City</option><option value="textLine">Textline / Direct</option></select></div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="fi-cb-phone">Phone / IVR</label><input id="fi-cb-phone" class="input" type="text" placeholder="Phone or IVR code" /></div>' +
          '</div>' +
          '<div class="grid-2" style="gap:10px;">' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="fi-cb-portal">Portal URL (Optional)</label><input id="fi-cb-portal" class="input" type="url" placeholder="https://..." /></div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="fi-cb-ladder">Ladder / Tech Rule</label><input id="fi-cb-ladder" class="input" type="text" placeholder="e.g., Attic ladder required / HCD no tech" /></div>' +
          '</div>' +
          '<div class="form-group" style="margin:0;"><label class="form-label" for="fi-cb-timeframe">Inspector Window / Advance Notice</label><input id="fi-cb-timeframe" class="input" type="text" placeholder="e.g., Check morning after 7:30 AM (7d advance)" /></div>' +
          '<div class="form-group" style="margin:0;"><label class="form-label" for="fi-cb-notes">Guidelines / SOP Notes</label><textarea id="fi-cb-notes" class="input" rows="3" placeholder="Cloudflare/VPN requirement, OG permit rules, escalation notes..."></textarea></div>' +
          '<label class="checkbox-pill"><input id="fi-cb-vpn" type="checkbox" /><span>Out-of-State / US WireGuard VPN Required</span></label>' +
          '<div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>' +
            '<button type="submit" class="btn btn-primary btn-sm">Save Codebook Rule</button>' +
          '</div>' +
        '</form>'
      );
    } else if (action === 'ws-fi-copy-card') {
      var fvCard = getFiActiveFormValues();
      var tgCard = (Solari.Views.Workspace && Solari.Views.Workspace.getFiSelectedTags) ? Solari.Views.Workspace.getFiSelectedTags() : [];
      var cardTxt = [
        'Job#: ' + (fvCard.jobNumber || '—'),
        'Date (Locked PT): ' + (fvCard.lockedDate || '—'),
        'Phone number: ' + (fvCard.phoneNumber || '—'),
        'Contractor Code: ' + (fvCard.contractorCode || '—'),
        'Address: ' + (fvCard.address || '—'),
        'Preferred date: ' + (fvCard.preferredDate || '—') + (fvCard.backupDate ? (' (Backup: ' + fvCard.backupDate + ')') : ''),
        'Name: ' + (fvCard.homeownerName || '—'),
        'Email: ' + (fvCard.email || '—'),
        'Ladder: ' + (fvCard.ladder || 'No Ladder Needed'),
        'System Location: ' + (fvCard.systemLocation || '—'),
        'Gate code: ' + (fvCard.gateCode || 'None'),
        'Inspector required: ' + (fvCard.inspectorRequired || 'Standard (No Tech)'),
        'Permit: ' + (fvCard.permitNumber || '—') + ' (' + (fvCard.permitStatus || '') + ')',
        'Disposition: ' + (fvCard.disposition || '—'),
        tgCard.length ? ('Tags: ' + tgCard.join(', ')) : '',
        fvCard.notes ? ('Notes: ' + fvCard.notes) : ''
      ].filter(Boolean).join('\n');
      copyTextWithFallback(cardTxt, 'Final Inspection Job Card (SOP Template)', 'Copied Job Summary Card to clipboard.');
    } else if (action === 'ws-fi-copy-ext-notes') {
      var fvExt = getFiActiveFormValues();
      var extTxt = [
        '1. Inspection Status: ' + (fvExt.disposition || 'Final Scheduled'),
        '2. Scheduled / Preferred Date: ' + (fvExt.preferredDate || 'Pending') + (fvExt.backupDate ? (' (Backup: ' + fvExt.backupDate + ')') : ''),
        '3. Ladder Requirement: ' + (fvExt.ladder || 'No Ladder Needed'),
        '4. Contractor / Tech Attendance: ' + (fvExt.inspectorRequired || 'Standard (No Tech)'),
        '5. Inspection Time Frame: Per city guidelines (subject to inspector availability; not guaranteed)',
        '6. Proof & Verification: Permit ' + (fvExt.permitNumber || 'N/A') + ' (' + (fvExt.permitStatus || 'Verified') + ') · Gate/Access: ' + (fvExt.gateCode || 'Clear') + ' · H/O: ' + (fvExt.homeownerName || 'N/A') + (fvExt.notes ? (' · Notes: ' + fvExt.notes) : '')
      ].join('\n');
      copyTextWithFallback(extTxt, '6-Item External Notes (SOP Format)', 'Copied 6-Item External Notes to clipboard.');
    } else if (action === 'ws-fi-copy-tpl') {
      var tplKey = target.dataset.tpl || 'voicemail';
      var fvTpl = getFiActiveFormValues();
      var tpls = (Solari.Fi02Data && Solari.Fi02Data.SOP_V13 && Solari.Fi02Data.SOP_V13.templates) || {};
      var cbData = (Solari.Views.Workspace && Solari.Views.Workspace.getCombinedFiCodebook) ? Solari.Views.Workspace.getCombinedFiCodebook() : { cities: [] };
      var matchedCityTpl = (Solari.Views.Workspace && Solari.Views.Workspace.findMatchedCityFromAddress)
        ? Solari.Views.Workspace.findMatchedCityFromAddress(fvTpl.address, cbData.cities)
        : null;
      var winTxt = (matchedCityTpl && matchedCityTpl.timeframeInstructions) || 'Please check the city portal morning of inspection after 7:30 AM';
      var outTpl = '';
      if (tplKey === 'voicemail') {
        outTpl = String(tpls.voicemailScript || '')
          .replace(/\[Permit #\]/g, fvTpl.permitNumber || '[Permit #]')
          .replace(/\[Address\]/g, fvTpl.address || '[Address]')
          .replace(/\[Name\]/g, fvTpl.homeownerName || '[Homeowner Name]')
          .replace(/\[Phone #\]/g, fvTpl.phoneNumber || '[Phone #]')
          .replace(/\[Gate Code\]/g, fvTpl.gateCode || 'None');
      } else if (tplKey === 'sms') {
        var smsBase = String(fvTpl.ladder || '').indexOf('Homeowner') !== -1
          ? tpls.hoConfirmHoLadder
          : (String(fvTpl.ladder || '').indexOf('Contractor') !== -1 || String(fvTpl.ladder || '').indexOf('iPermit') !== -1
              ? tpls.hoConfirmContractorLadder
              : tpls.hoConfirmNoLadder);
        outTpl = String(smsBase || '')
          .replace(/\[Homeowner\]/g, fvTpl.homeownerName || 'Homeowner')
          .replace(/\[Trade\]/g, 'HVAC / Electrical')
          .replace(/\[Address\]/g, fvTpl.address || '[Address]')
          .replace(/\[Date\]/g, fvTpl.preferredDate || '[Date]')
          .replace(/\[HERS_CA\]/g, '')
          .replace(/\[CityTimeframe\]/g, winTxt);
      } else if (tplKey === 'ladderEmail') {
        outTpl = String(tpls.contractorLadder || '')
          .replace(/\[Job # \/ Address\]/g, '#' + (fvTpl.jobNumber || 'TBD') + ' · ' + (fvTpl.address || 'Address'))
          .replace(/\[Job #\]/g, fvTpl.jobNumber || 'TBD')
          .replace(/\[Date\]/g, fvTpl.preferredDate || 'TBD');
      } else if (tplKey === 'techEmail') {
        outTpl = String(tpls.contractorTech || '')
          .replace(/\[Job # \/ Address\]/g, '#' + (fvTpl.jobNumber || 'TBD') + ' · ' + (fvTpl.address || 'Address'))
          .replace(/\[Job #\]/g, fvTpl.jobNumber || 'TBD')
          .replace(/\[Date\]/g, fvTpl.preferredDate || 'TBD');
      }
      copyTextWithFallback(outTpl, 'SOP Call / Email Template', 'Copied auto-filled SOP template.');
    } else if (action === 'ws-fi-export-csv') {
      var fiEmpNow = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
      var fiLogsExp = (Solari.Store.getState().workspaceLogs || []).filter(function (l) {
        return l && l.workflowId === 'ipermit-final-inspection' && (Solari.Store.isSupervisorOrUp() || !fiEmpNow || l.employeeId === fiEmpNow.id);
      });
      var fiEsc = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      var fiCsv = [['Locked Date (PT)', 'Job#', 'Job Source', 'Inspection Type', 'Scheduling Channel', 'Contractor Code', 'Homeowner Name', 'Phone', 'Email', 'Address', 'Preferred Date', 'Backup Date', 'Ladder', 'System Location', 'Gate Code', 'Inspector Required', 'Permit#', 'Permit Status', 'Disposition', 'Tags', 'Follow-Up Needed', 'Follow-Up Due', 'Follow-Up Resolved', 'AHT Sec', 'Summary Notes', 'Notes'].join(',')]
        .concat(fiLogsExp.map(function (r) {
          return [r.lockedDate || '', r.jobNumber || r.caseNumber || '', r.jobSource || '', r.inspectionType || '', r.schedulingChannel || '', r.contractorCode || '', r.homeownerName || '', r.phoneNumber || '', r.email || '', r.address || '', r.preferredDate || '', r.backupDate || '', r.ladder || '', r.systemLocation || '', r.gateCode || '', r.inspectorRequired || '', r.permitNumber || '', r.permitStatus || '', r.disposition || r.status || '', (r.tags || []).join('; '), r.needsFollowUp ? 'Yes' : 'No', r.followUpDueDate || '', r.followUpResolved ? 'Yes' : 'No', Number(r.handlingSec) || 0, r.summaryNotes || '', r.notes || ''].map(fiEsc).join(',');
        })).join('\n');
      var fiBlob = new Blob([fiCsv], { type: 'text/csv;charset=utf-8;' });
      var fiUrl = URL.createObjectURL(fiBlob);
      var fiA = document.createElement('a');
      fiA.href = fiUrl;
      fiA.download = 'ipermit-final-inspections.csv';
      document.body.appendChild(fiA);
      fiA.click();
      document.body.removeChild(fiA);
      URL.revokeObjectURL(fiUrl);
      Solari.UI.showToast('Exported ' + fiLogsExp.length + ' Final Inspection record(s) to CSV.');
    } else if (action === 'rep-select-client' && Solari.Views.Reporting) {
      Solari.Views.Reporting.selectClient(target.dataset.client);
      Solari.UI.renderAll();
    } else if (action === 'rep-select-wf' && Solari.Views.Reporting) {
      Solari.Views.Reporting.selectWorkflow(target.dataset.wfId);
      Solari.UI.renderAll();
    } else if (action === 'rep-wf-pill' && Solari.Views.Reporting) {
      Solari.Views.Reporting.selectWorkflow(target.dataset.wfId || 'All');
      Solari.UI.renderAll();
    } else if (action === 'rep-fi-track' && Solari.Views.Reporting && Solari.Views.Reporting.setFiTrack) {
      Solari.Views.Reporting.setFiTrack(target.dataset.track || 'all');
      Solari.UI.renderAll();
    } else if (action === 'rep-toggle-client-view' && Solari.Views.Reporting && Solari.Views.Reporting.toggleClientSafe) {
      Solari.Views.Reporting.toggleClientSafe();
      Solari.UI.renderAll();
    } else if (action === 'rep-open-agent-drawer' && Solari.Views.Reporting && Solari.Views.Reporting.openAgentDrawer) {
      Solari.Views.Reporting.openAgentDrawer(target.dataset.agentName || '', target.dataset.tab || 'all');
      Solari.UI.renderAll();
    } else if (action === 'rep-close-agent-drawer' && Solari.Views.Reporting && Solari.Views.Reporting.closeAgentDrawer) {
      Solari.Views.Reporting.closeAgentDrawer();
      Solari.UI.renderAll();
    } else if (action === 'rep-drawer-tab' && Solari.Views.Reporting && Solari.Views.Reporting.setDrawerTab) {
      Solari.Views.Reporting.setDrawerTab(target.dataset.tab || 'all');
      Solari.UI.renderAll();
    } else if (action === 'rep-export-agent-csv' && Solari.Views.Reporting && Solari.Views.Reporting.getAgentDrawerExportDataset) {
      var agDs = Solari.Views.Reporting.getAgentDrawerExportDataset(Solari.Store.getState());
      var escAg = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      var agCsv = [agDs.headers.map(escAg).join(',')].concat(agDs.rows.map(function (r) { return r.map(escAg).join(','); })).join('\n');
      var agBlob = new Blob([agCsv], { type: 'text/csv;charset=utf-8;' });
      var agUrl = URL.createObjectURL(agBlob);
      var agLink = document.createElement('a');
      agLink.href = agUrl;
      agLink.download = agDs.agentName.replace(/\s+/g, '_') + '_DrillDown.csv';
      document.body.appendChild(agLink);
      agLink.click();
      document.body.removeChild(agLink);
      URL.revokeObjectURL(agUrl);
      Solari.UI.showToast('Exported ' + agDs.rows.length + ' drill-down row(s) for ' + agDs.agentName + '.');
    } else if (action === 'rep-open-targets' && Solari.Views.Reporting && Solari.Views.Reporting.renderTargetSettingsModalHtml) {
      Solari.UI.openModal('⚙ Reporting Target Settings', Solari.Views.Reporting.renderTargetSettingsModalHtml());
    } else if (action === 'rep-save-targets' && Solari.Views.Reporting && Solari.Views.Reporting.saveTargets) {
      var gv = function (id, fb) { var el = document.getElementById(id); var n = el ? parseFloat(el.value) : NaN; return isFinite(n) && n > 0 ? n : fb; };
      Solari.Views.Reporting.saveTargets({
        attendancePct: gv('rep-tgt-att', 95),
        fiStandardPerHr: gv('rep-tgt-fi-hr', 6),
        fiConvPct: gv('rep-tgt-fi-conv', 65),
        arsDailyQuota: gv('rep-tgt-ars-quota', 25),
        arsPerHr: gv('rep-tgt-ars-hr', 5),
        invoicePerHr: gv('rep-tgt-inv-hr', 12),
        invoiceCompletionPct: gv('rep-tgt-inv-comp', 92)
      });
      Solari.UI.closeModal();
      Solari.UI.renderAll();
      Solari.UI.showToast('Updated Reporting targets — Ring cards & quadrants recalculated.');
    } else if (action === 'rep-metric-guide') {
      var mTitle = target.dataset.metricTitle || 'Metric Guide';
      var mDesc = target.dataset.metricDesc || '';
      var mFormula = target.dataset.metricFormula || '';
      var escM = function (s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
      Solari.UI.openModal(
        mTitle,
        '<div style="display:flex; flex-direction:column; gap:10px;">' +
          '<p style="margin:0; font-size:13px; color:var(--text-secondary);">' + escM(mDesc) + '</p>' +
          '<div class="rep-oi-affected"><div class="rep-oi-affected-lbl">Platform Formula &amp; Target Rule</div><div style="font-size:12.5px; font-weight:700; color:var(--text);">' + escM(mFormula) + '</div></div>' +
          '<div style="display:flex; justify-content:flex-end;"><button type="button" class="btn btn-primary btn-xs" data-action="close-modal">Got it</button></div>' +
        '</div>'
      );
    } else if (action === 'rep-granularity' && Solari.Views.Reporting) {
      Solari.Views.Reporting.setFilter('granularity', target.dataset.granularity || 'daily');
      Solari.UI.renderAll();
    } else if (action === 'rep-pivot-drilldown' && Solari.Views.Reporting && Solari.Views.Reporting.getPivotDrilldownRows) {
      openReportingDrilldownModal({
        type: target.dataset.drillType || '',
        row: target.dataset.drillRow || '',
        col: target.dataset.drillCol || '',
        val: target.dataset.drillVal || ''
      });
    } else if (action === 'rep-reset-filters' && Solari.Views.Reporting) {
      Solari.Views.Reporting.resetFilters();
      Solari.UI.renderAll();
    } else if (action === 'rep-copy-digest' && Solari.Views.Reporting) {
      var digestText = Solari.Views.Reporting.buildEmailDigest(Solari.Store.getState());
      if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
        global.navigator.clipboard.writeText(digestText).then(function () {
          Solari.UI.showToast('Client email digest copied to clipboard!');
        }).catch(function () {
          Solari.UI.openModal('Client Email Digest (Copy Ready)', '<textarea class="input" rows="14" style="width:100%; font-family:monospace; font-size:12px;">' + digestText.replace(/</g, '&lt;') + '</textarea>');
        });
      } else {
        Solari.UI.openModal('Client Email Digest (Copy Ready)', '<textarea class="input" rows="14" style="width:100%; font-family:monospace; font-size:12px;">' + digestText.replace(/</g, '&lt;') + '</textarea>');
      }
    } else if (action === 'rep-export-csv' && Solari.Views.Reporting) {
      var dsCsv = Solari.Views.Reporting.getExportDataset(Solari.Store.getState());
      var escC = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
      var bodyC = [dsCsv.headers.map(escC).join(',')].concat(dsCsv.rows.map(function (r) { return r.map(escC).join(','); })).join('\n');
      var bC = new Blob([bodyC], { type: 'text/csv;charset=utf-8;' });
      var uC = URL.createObjectURL(bC);
      var aC = document.createElement('a');
      aC.href = uC;
      aC.download = (dsCsv.client + '-' + dsCsv.workflow + '-report.csv').toLowerCase().replace(/[^a-z0-9.-]+/g, '-');
      document.body.appendChild(aC);
      aC.click();
      document.body.removeChild(aC);
      URL.revokeObjectURL(uC);
      Solari.UI.showToast('Exported client report CSV (' + dsCsv.rows.length + ' rows).');
    } else if (action === 'rep-export-xlsx' && Solari.Views.Reporting && Solari.XLSX) {
      var dsX = Solari.Views.Reporting.getExportDataset(Solari.Store.getState());
      var fname = (dsX.client + '-' + dsX.workflow + '-report.xlsx').toLowerCase().replace(/[^a-z0-9.-]+/g, '-');
      Solari.XLSX.downloadWorkbook(fname, dsX.workflow.slice(0, 28), dsX.headers, dsX.rows);
      Solari.UI.showToast('Exported client report Excel (.xlsx).');
    } else if (action === 'rep-print-pdf' && Solari.Views.Reporting) {
      var printed = Solari.Views.Reporting.openPdfPrint(Solari.Store.getState());
      if (!printed) Solari.UI.showToast('Popup blocked — please allow popups to print PDF report.');
    } else if (action === 'rep-preset' && Solari.Views.Reporting) {
      Solari.Views.Reporting.setPreset(target.dataset.preset);
      Solari.UI.renderAll();
    } else if (action === 'rep-subtab' && Solari.Views.Reporting) {
      Solari.Views.Reporting.setSubTab(target.dataset.tab);
      Solari.UI.renderAll();
    } else if (action === 'rep-run-report' && Solari.Views.Reporting) {
      Solari.UI.renderAll();
      Solari.UI.showToast('Analytics report refreshed.');
    } else if (action === 'rep-log-tag' && Solari.Views.Reporting) {
      Solari.Views.Reporting.setFilter('logQuickTag', target.dataset.tag || 'All');
      Solari.UI.renderAll();
    } else if (action === 'rep-log-page' && Solari.Views.Reporting) {
      Solari.Views.Reporting.setFilter('logPage', Math.max(1, Number(target.dataset.page) || 1));
      Solari.UI.renderAll();
    } else if (action === 'rep-inspect-tx' && Solari.Views.Reporting) {
      openQaInspectorModal(target.dataset.txId);
    } else if (action === 'rep-open-delete-modal' && Solari.Views.Reporting) {
      openReportingDeleteModal();
    } else if (action === 'rep-delete-row' && Solari.Views.Reporting) {
      var delTxId = target.dataset.txId;
      if (!Solari.Store.isSupervisorOrUp || !Solari.Store.isSupervisorOrUp()) {
        Solari.UI.showToast('Only Supervisors and above can delete reporting records.');
        return;
      }
      var delTx = Solari.Views.Reporting.getTransactionById(Solari.Store.getState(), delTxId);
      if (!delTx) {
        Solari.UI.showToast('Reporting record not found.');
        return;
      }
      if (!global.confirm('Permanently delete reporting record "' + (delTx.refNumber || delTx.id) + '" (' + (delTx.workflowName || delTx.workflowId) + ' · ' + (delTx.agentName || 'Agent') + ')?')) {
        return;
      }
      var delRes = Solari.Store.deleteReportingRecords([delTx]);
      if (delRes && delRes.ok) {
        if (Solari.Views.Reporting.toggleSelectTx) Solari.Views.Reporting.toggleSelectTx(delTx.id, false);
        Solari.UI.showToast('Deleted reporting record "' + (delTx.refNumber || delTx.id) + '".');
        if (target.closest && target.closest('.modal-card')) {
          Solari.UI.closeModal();
        }
        Solari.UI.renderAll();
      } else {
        Solari.UI.showToast((delRes && delRes.error) || 'Failed to delete reporting record.');
      }
    } else if (action === 'rep-delete-selected' && Solari.Views.Reporting) {
      if (!Solari.Store.isSupervisorOrUp || !Solari.Store.isSupervisorOrUp()) {
        Solari.UI.showToast('Only Supervisors and above can delete reporting records.');
        return;
      }
      var selTxList = Solari.Views.Reporting.getSelectedTransactions ? Solari.Views.Reporting.getSelectedTransactions(Solari.Store.getState()) : [];
      if (!selTxList.length) {
        Solari.UI.showToast('No reporting records selected.');
        return;
      }
      if (!global.confirm('Permanently delete ' + selTxList.length + ' selected reporting record(s) from cloud storage?')) {
        return;
      }
      var selDelRes = Solari.Store.deleteReportingRecords(selTxList);
      if (selDelRes && selDelRes.ok) {
        if (Solari.Views.Reporting.clearSelectedTx) Solari.Views.Reporting.clearSelectedTx();
        Solari.UI.showToast('Deleted ' + selDelRes.deletedCount + ' selected reporting record(s).');
        Solari.UI.renderAll();
      } else {
        Solari.UI.showToast((selDelRes && selDelRes.error) || 'Failed to delete selected records.');
      }
    } else if (action === 'rep-open-eod-modal' && Solari.Views.Reporting) {
      openEodEmailModal(null, target.dataset.wfId || 'ipermit-invoice');
    } else if (action === 'rep-send-eod-now' && Solari.Views.Reporting) {
      var eodWfId = target.dataset.wfId || 'ipermit-invoice';
      var isFiArsEodNow = eodWfId === 'ipermit-final-inspection-ars';
      var isFiEodNow = eodWfId === 'ipermit-final-inspection';
      var isAnyFiEodNow = isFiEodNow || isFiArsEodNow;
      var eodLblNow = isFiArsEodNow ? 'Final Inspection (ARS Outbound)' : (isFiEodNow ? 'Final Inspection (Standard)' : 'Invoice');
      var builtNow = isAnyFiEodNow && Solari.Views.Reporting.buildFinalInspectionEodReport
        ? Solari.Views.Reporting.buildFinalInspectionEodReport(Solari.Store.getState(), { track: isFiArsEodNow ? 'ars-outbound' : 'standard', workflowId: eodWfId })
        : Solari.Views.Reporting.buildEodReport(Solari.Store.getState());
      Solari.UI.showToast('Dispatching ' + eodLblNow + ' End-of-Day report to ' + builtNow.recipients.join(', ') + '...');
      Solari.Store.sendEodReportEmail(Object.assign({}, builtNow, { workflowId: eodWfId, trigger: 'manual' })).then(function (eodRes) {
        if (eodRes && eodRes.ok && eodRes.emailSent) {
          Solari.UI.showToast(eodLblNow + ' EOD Report emailed automatically to ' + (eodRes.sentTo || eodRes.recipients || builtNow.recipients).join(', ') + '!');
        } else {
          openEodEmailModal(eodRes || { ok: false, configured: false, error: 'Automatic mailer bridge needs to be enabled.' }, eodWfId);
        }
      });
    } else if (action === 'chat-select-channel') {
      Solari.Views.Employees.selectChatChannel(target.dataset.channel);
      if (Solari.Store.markChatChannelRead) Solari.Store.markChatChannelRead(target.dataset.channel);
      Solari.UI.renderAll();
    } else if (action === 'chat-select-dm') {
      Solari.Views.Employees.selectChatDm(target.dataset.empId);
      var dmSelf = Solari.Store.getActiveEmployee();
      if (dmSelf && target.dataset.empId && Solari.Store.markChatChannelRead) {
        Solari.Store.markChatChannelRead('dm:' + [dmSelf.id, target.dataset.empId].sort().join('::'));
      }
      Solari.UI.renderAll();
    } else if (action === 'chat-popout-window') {
      if (Solari.UI.requestDesktopNotificationPermission) {
        Solari.UI.requestDesktopNotificationPermission({ autoOnce: true, silent: true });
      }
      Solari.UI.openChatPopoutWindow({
        channel: target.dataset.channel || '',
        dmEmpId: target.dataset.dmId || ''
      });
    } else if (action === 'chat-float-pip') {
      if (Solari.UI.requestDesktopNotificationPermission) {
        Solari.UI.requestDesktopNotificationPermission({ autoOnce: true, silent: true });
      }
      Solari.UI.openChatFloatingWindow({
        channel: target.dataset.channel || '',
        dmEmpId: target.dataset.dmId || ''
      });
    } else if (action === 'chat-install-app') {
      Solari.UI.installDesktopChatApp();
    } else if (action === 'chat-install-mobile') {
      if (Solari.UI.canInstallDesktopChat && Solari.UI.canInstallDesktopChat()) {
        Solari.UI.installDesktopChatApp();
      } else {
        openMobileChatInstallModal();
      }
    } else if (action === 'chat-mobile-sidebar-toggle') {
      if (Solari.Views.Employees && Solari.Views.Employees.toggleMobileSidebar) {
        Solari.Views.Employees.toggleMobileSidebar();
      }
      Solari.UI.renderAll();
    } else if (action === 'chat-mobile-sidebar-close') {
      if (Solari.Views.Employees && Solari.Views.Employees.closeMobileSidebar) {
        Solari.Views.Employees.closeMobileSidebar();
      }
      Solari.UI.renderAll();
    } else if (action === 'chat-enable-desktop-alerts') {
      Solari.UI.requestDesktopNotificationPermission({ silent: false });
    } else if (action === 'chat-test-mention') {
      if (Solari.UI.requestDesktopNotificationPermission) {
        Solari.UI.requestDesktopNotificationPermission({ autoOnce: true, silent: true });
      }
      var simMsg = Solari.Store.triggerTestMentionAlert(target.dataset.channel || 'general');
      if (simMsg) {
        Solari.UI.showToast('Simulated @mention alert — check the top banner, left panel badge, and desktop notification.');
      }
    } else if (action === 'chat-jump-mention') {
      var jumpCh = target.dataset.channel || 'general';
      var jumpFrom = target.dataset.fromId || '';
      var jumpNotifId = target.dataset.notifId || '';
      if (jumpNotifId && Solari.Store.dismissChatMentionBanner) {
        Solari.Store.dismissChatMentionBanner(jumpNotifId);
      }
      if (String(jumpCh).indexOf('dm:') === 0 && jumpFrom) {
        Solari.Views.Employees.selectChatDm(jumpFrom);
      } else {
        Solari.Views.Employees.selectChatChannel(jumpCh);
      }
      if (Solari.Store.markChatChannelRead) Solari.Store.markChatChannelRead(jumpCh);
      Solari.UI.setView('emp-chat');
    } else if (action === 'chat-dismiss-mention-banner') {
      if (Solari.Store.dismissChatMentionBanner) {
        Solari.Store.dismissChatMentionBanner(target.dataset.notifId);
      }
    } else if (action === 'chat-open-full-erp') {
      var erpUrl = (global.SOLARI_ENV === 'qa') ? 'qa.html#/emp-chat' : 'index.html#/emp-chat';
      global.open(erpUrl, '_blank');
    } else if (action === 'opex-tab') {
      if (Solari.Views.OpEx) {
        Solari.Views.OpEx.setFilter('activeTab', target.dataset.tab || 'payables');
        Solari.UI.renderAll();
      }
    } else if (action === 'opex-mark-paid') {
      var paidRes = Solari.Store.markOpexPaid
        ? Solari.Store.markOpexPaid(target.dataset.opexId)
        : { ok: false, error: 'OpEx payment helper unavailable.' };
      if (!paidRes || !paidRes.ok) {
        Solari.UI.showToast((paidRes && paidRes.error) || 'Could not mark payable as paid.');
      } else {
        Solari.UI.renderAll();
        Solari.UI.showToast('Marked "' + paidRes.record.name + '" paid — next due date refreshed to ' + (paidRes.record.nextDueDate || 'updated cycle') + '.');
      }
    } else if (action === 'opex-view-mode') {
      if (Solari.Views.OpEx) {
        Solari.Views.OpEx.setFilter('viewMode', target.dataset.mode === 'yearly' ? 'yearly' : 'monthly');
        Solari.UI.renderAll();
      }
    } else if (action === 'opex-filter-cycle-tab') {
      if (Solari.Views.OpEx) {
        Solari.Views.OpEx.setFilter('cycleFilter', target.dataset.cycle || 'All');
        Solari.UI.renderAll();
      }
    } else if (action === 'opex-dismiss-due-banner') {
      if (Solari.Store && Solari.Store.dismissOpexDueBanner) {
        Solari.Store.dismissOpexDueBanner(target.dataset.dateKey || '');
      }
    } else if (action === 'opex-filter-cat') {
      if (Solari.Views.OpEx) {
        Solari.Views.OpEx.setFilter('category', target.dataset.category || 'All');
        Solari.UI.renderAll();
      }
    } else if (action === 'opex-export-csv') {
      if (Solari.Views.OpEx && Solari.Views.OpEx.exportCsv) {
        Solari.Views.OpEx.exportCsv(Solari.Store.getState());
        Solari.UI.showToast('Exported OpEx Payables & Subscriptions CSV.');
      }
    } else if (action === 'opex-open-add') {
      openOpexModal(null);
    } else if (action === 'opex-edit') {
      openOpexModal(target.dataset.opexId || null);
    } else if (action === 'opex-toggle-cycle') {
      var togRes = Solari.Store.toggleOpexBillingCycle
        ? Solari.Store.toggleOpexBillingCycle(target.dataset.opexId, target.dataset.cycle)
        : { ok: false, error: 'OpEx store helper unavailable.' };
      if (!togRes || !togRes.ok) {
        Solari.UI.showToast((togRes && togRes.error) || 'Could not update billing cycle.');
      } else {
        Solari.UI.renderAll();
        Solari.UI.showToast(togRes.record.name + ' switched to ' + (togRes.record.billingCycle === 'yearly' ? 'Yearly' : 'Monthly') + ' billing.');
      }
    } else if (action === 'opex-change-payment') {
      openOpexPaymentModal(target.dataset.opexId);
    } else if (action === 'opex-delete') {
      if (global.confirm && !global.confirm('Remove this payable/subscription from OpEx tracking?')) return;
      var delOpRes = Solari.Store.deleteOpexSubscription
        ? Solari.Store.deleteOpexSubscription(target.dataset.opexId)
        : { ok: false, error: 'OpEx store helper unavailable.' };
      if (!delOpRes || !delOpRes.ok) {
        Solari.UI.showToast((delOpRes && delOpRes.error) || 'Could not delete item.');
      } else {
        Solari.UI.renderAll();
        Solari.UI.showToast('Removed payable/subscription.');
      }
    } else if (action === 'rc-open-config') {
      if (Solari.Views.Employees && Solari.Views.Employees.renderRocketChatConfigModalHtml) {
        Solari.UI.openModal('Configure Rocket.Chat Workspace', Solari.Views.Employees.renderRocketChatConfigModalHtml());
      }
    } else if (action === 'rc-config-cancel') {
      Solari.UI.closeModal();
    } else if (action === 'rc-reload-iframe') {
      var rcFrame = document.getElementById('rc-iframe-frame');
      if (rcFrame && rcFrame.src) {
        rcFrame.src = rcFrame.src;
        Solari.UI.showToast('Reloading Rocket.Chat workspace…');
      }
    } else if (action === 'rc-popup-toggle') {
      if (Solari.UI && Solari.UI.toggleRocketChatPopup) Solari.UI.toggleRocketChatPopup();
    } else if (action === 'rc-popup-close') {
      if (Solari.UI && Solari.UI.closeRocketChatPopup) Solari.UI.closeRocketChatPopup();
    } else if (action === 'rc-open-popup') {
      if (target.dataset.notifId && Solari.UI && Solari.UI.dismissMentionFloat) {
        Solari.UI.dismissMentionFloat(target.dataset.notifId);
      }
      if (Solari.UI && Solari.UI.openRocketChatPopup) Solari.UI.openRocketChatPopup();
    } else if (action === 'rc-start-video') {
      var rcCfgVid = (Solari.Store && Solari.Store.getRocketChatConfig) ? Solari.Store.getRocketChatConfig() : {};
      var vidPrefix = String((rcCfgVid && rcCfgVid.videoRoomPrefix) || 'SolariStaffing').replace(/[^a-zA-Z0-9_-]/g, '') || 'SolariStaffing';
      var daySlug = Solari.Time ? Solari.Time.getDateKeyInZone(Date.now(), Solari.Store.getState().selectedTimezone).replace(/[^0-9]/g, '') : String(Date.now()).slice(-6);
      var jitsiUrl = 'https://meet.jit.si/' + encodeURIComponent(vidPrefix + '-TeamCall-' + daySlug);
      global.open(jitsiUrl, '_blank', 'noopener,noreferrer');
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(jitsiUrl);
      } catch (e) {}
      Solari.UI.showToast('📹 Video conference launched — link copied to clipboard!');
    } else if (action === 'sentinel-dismiss-banner') {
      if (target.dataset.notifId && Solari.Store && Solari.Store.markNotificationRead) {
        Solari.Store.markNotificationRead(target.dataset.notifId);
      }
      if (Solari.UI && Solari.UI.refreshTopAndAlerts) Solari.UI.refreshTopAndAlerts();
    } else if (action === 'ats-stage-filter') {
      if (Solari.Views.Employees && Solari.Views.Employees.setAtsStageFilter) {
        Solari.Views.Employees.setAtsStageFilter(target.dataset.stage || 'All');
        Solari.UI.renderAll();
      }
    } else if (action === 'ats-req-status-filter') {
      if (Solari.Views.Employees && Solari.Views.Employees.setAtsReqStatusFilter) {
        Solari.Views.Employees.setAtsReqStatusFilter(target.dataset.status || 'All');
        Solari.UI.renderAll();
      }
    } else if (action === 'ats-client-filter') {
      if (Solari.Views.Employees && Solari.Views.Employees.setAtsClientFilter) {
        Solari.Views.Employees.setAtsClientFilter(target.dataset.client || 'All');
        Solari.UI.renderAll();
      }
    } else if (action === 'ats-toggle-archived-hires') {
      if (Solari.Views.Employees && Solari.Views.Employees.toggleArchivedHires) {
        Solari.Views.Employees.toggleArchivedHires();
        Solari.UI.renderAll();
      }
    } else if (action === 'ats-unarchive-cand') {
      if (Solari.Store.updateCandidateDetails) {
        Solari.Store.updateCandidateDetails(target.dataset.candId, { archived: false });
        Solari.UI.showToast('Candidate restored to active pipeline.');
        Solari.UI.renderAll();
        refreshOpenCandidateDetailsModal(target.dataset.candId);
      }
    } else if (action === 'open-req-in-hub') {
      Solari.UI.closeModal();
      if (Solari.Views.Employees && Solari.Views.Employees.focusRequisition) {
        Solari.Views.Employees.focusRequisition(target.dataset.reqId || '');
      }
      Solari.UI.setView('emp-recruitment');
      var reqCardFocus = document.querySelector('[data-req-card-id="' + (target.dataset.reqId || '') + '"]');
      if (reqCardFocus && reqCardFocus.scrollIntoView) {
        try { reqCardFocus.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
      }
    } else if (action === 'open-recruitcaster-board') {
      Solari.UI.closeModal();
      if (Solari.Views.Home && Solari.Views.Home.setAnnouncementBoard) {
        Solari.Views.Home.setAnnouncementBoard('RecruitCaster');
      }
      Solari.UI.setView('home');
    } else if (action === 'emp-export-csv') {
      if (Solari.Views.Employees && Solari.Views.Employees.getFilteredDirectoryEmployees && Solari.Views.Employees.buildEmployeesCsv) {
        var expState = Solari.Store.getState();
        var expList = Solari.Views.Employees.getFilteredDirectoryEmployees(expState);
        var expCsv = Solari.Views.Employees.buildEmployeesCsv(expList);
        var expDate = Solari.Time.getDateKeyInZone(Solari.Time.now(), expState.selectedTimezone || 'America/Los_Angeles');
        var expClient = ((document.getElementById('emp-dir-client') || {}).value || 'all').toLowerCase().replace(/[^a-z0-9]+/g, '-');
        var expBlob = new Blob([expCsv], { type: 'text/csv;charset=utf-8;' });
        var expUrl = URL.createObjectURL(expBlob);
        var expLink = document.createElement('a');
        expLink.href = expUrl;
        expLink.download = 'solari-employees-' + expClient + '-' + expDate + '.csv';
        document.body.appendChild(expLink);
        expLink.click();
        document.body.removeChild(expLink);
        URL.revokeObjectURL(expUrl);
        Solari.UI.showToast('Exported ' + expList.length + ' employee(s) to CSV.');
      }
    } else if (action === 'ats-toggle-card') {
      if (Solari.Views.Employees && Solari.Views.Employees.toggleAtsCard) {
        Solari.Views.Employees.toggleAtsCard(target.dataset.candId);
        Solari.UI.renderAll();
      }
    } else if (action === 'ats-view-linked-emp') {
      if (target.dataset.empId && Solari.Views.Employees && Solari.Views.Employees.openProfile) {
        var detailModalBeforeProfile = document.querySelector('#modal-backdrop [data-ats-detail-modal-cand-id]');
        if (detailModalBeforeProfile) Solari.UI.closeModal();
        Solari.Views.Employees.openProfile(target.dataset.empId);
        Solari.UI.setView('emp-directory');
      }
    } else if (action === 'chat-open-thread') {
      Solari.Views.Employees.openChatThread(target.dataset.msgId);
      Solari.UI.renderAll();
    } else if (action === 'chat-close-thread') {
      Solari.Views.Employees.closeChatThread();
      Solari.UI.renderAll();
    } else if (action === 'chat-toggle-pins-only') {
      Solari.Views.Employees.toggleChatPinsOnly();
      Solari.UI.renderAll();
    } else if (action === 'chat-toggle-reaction') {
      Solari.Store.toggleChatReaction(target.dataset.msgId, target.dataset.emoji);
    } else if (action === 'chat-toggle-pin') {
      var pinnedMsg = Solari.Store.toggleChatPin(target.dataset.msgId);
      if (pinnedMsg) Solari.UI.showToast(pinnedMsg.isPinned ? 'Message pinned.' : 'Message unpinned.');
    } else if (action === 'chat-edit-msg') {
      var editMsgId = target.dataset.msgId;
      var editMsgObj = (Solari.Store.getState().chatMessages || []).find(function (m) { return m && m.id === editMsgId; });
      if (!editMsgObj) return Solari.UI.showToast('Message not found.');
      var escEdit = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
      Solari.UI.openModal(
        'Edit Chat Message',
        '<form id="form-chat-edit-msg" class="form-stack">' +
          '<div class="form-group">' +
            '<label class="form-label" for="chat-edit-text">Message Text</label>' +
            '<textarea id="chat-edit-text" class="input" rows="3" required>' + escEdit(editMsgObj.text) + '</textarea>' +
          '</div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-secondary" id="chat-edit-cancel">Cancel</button>' +
            '<button type="submit" class="btn btn-primary">Save Edit</button>' +
          '</div>' +
        '</form>'
      );
      document.getElementById('chat-edit-cancel').addEventListener('click', Solari.UI.closeModal);
      document.getElementById('form-chat-edit-msg').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var nextText = document.getElementById('chat-edit-text').value;
        var edited = Solari.Store.editChatMessage(editMsgId, nextText);
        Solari.UI.closeModal();
        Solari.UI.showToast(edited ? 'Message updated.' : 'Could not edit message.');
      });
    } else if (action === 'chat-load-older') {
      var olderCh = target.dataset.channel || 'general';
      var chMsgs = (Solari.Store.getState().chatMessages || []).filter(function (m) { return m && m.channel === olderCh; });
      var oldestMs = chMsgs.reduce(function (minVal, m) {
        var t = Number(m.at) || 0;
        return (!minVal || (t && t < minVal)) ? t : minVal;
      }, 0);
      if (Solari.ChatRealtime && Solari.ChatRealtime.loadOlderMessages) {
        Solari.ChatRealtime.loadOlderMessages(olderCh, oldestMs, 100).then(function (res) {
          if (res && res.offline) {
            Solari.UI.showToast('Local sandbox mode — D1 archive pagination activates on hosted QA.');
          } else {
            var cnt = (res && Array.isArray(res.messages)) ? res.messages.length : 0;
            Solari.UI.showToast(cnt ? ('Loaded ' + cnt + ' older message(s) from D1.') : 'No older messages in D1 archive.');
          }
        });
      }
    } else if (action === 'chat-search-d1') {
      var d1Ch = target.dataset.channel || 'ALL';
      Solari.UI.openModal(
        'Search Unlimited Chat History (D1 FTS5)',
        '<form id="form-chat-d1-search" class="form-stack">' +
          '<div class="form-group">' +
            '<label class="form-label" for="chat-d1-query">Search Keyword / Name / Phrase</label>' +
            '<input id="chat-d1-query" class="input" type="text" placeholder="e.g., iPermit, QA, invoice..." required autofocus />' +
          '</div>' +
          '<div class="form-group">' +
            '<label class="form-label" for="chat-d1-scope">Scope</label>' +
            '<select id="chat-d1-scope" class="select">' +
              '<option value="ALL">All Accessible Channels &amp; DMs</option>' +
              '<option value="' + d1Ch + '" selected>Current Channel (' + d1Ch + ')</option>' +
            '</select>' +
          '</div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-secondary" id="chat-d1-cancel">Cancel</button>' +
            '<button type="submit" class="btn btn-primary">Search D1 Archive</button>' +
          '</div>' +
        '</form>'
      );
      document.getElementById('chat-d1-cancel').addEventListener('click', Solari.UI.closeModal);
      document.getElementById('form-chat-d1-search').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var q = document.getElementById('chat-d1-query').value;
        var sc = document.getElementById('chat-d1-scope').value;
        Solari.UI.closeModal();
        if (Solari.ChatRealtime && Solari.ChatRealtime.searchHistory) {
          Solari.ChatRealtime.searchHistory(q, sc);
        }
      });
    } else if (action === 'chat-clear-d1-search') {
      if (Solari.ChatRealtime && Solari.ChatRealtime.clearD1Search) {
        Solari.ChatRealtime.clearD1Search();
        Solari.UI.renderAll();
      }
    } else if (action === 'chat-delete-msg') {
      if (Solari.Store.deleteChatMessage(target.dataset.msgId)) {
        Solari.UI.showToast('Message deleted.');
      }
    } else if (action === 'chat-insert-at') {
      var atTargetId = target.dataset.targetInput || 'chat-msg-input';
      var atInput = document.getElementById(atTargetId);
      if (atInput) {
        atInput.focus();
        var curPos = typeof atInput.selectionStart === 'number' ? atInput.selectionStart : atInput.value.length;
        var before = atInput.value.slice(0, curPos);
        var after = atInput.value.slice(curPos);
        var prefix = before && !/\s$/.test(before) ? ' @' : '@';
        atInput.value = before + prefix + after;
        var nextPos = before.length + prefix.length;
        if (atInput.setSelectionRange) atInput.setSelectionRange(nextPos, nextPos);
        renderChatMentionMenu(atInput);
      }
    } else if (action === 'chat-open-members') {
      var memSlug = target.dataset.channel || 'general';
      Solari.UI.openModal(
        'Channel Members · #' + memSlug,
        Solari.Views.Employees.renderChannelMembersModalHtml(memSlug, '')
      );
    } else if (action === 'chat-remove-member') {
      var remSlug = target.dataset.channel || '';
      var remEmpId = target.dataset.empId || '';
      var remRes = Solari.Store.removeMemberFromChannel(remSlug, remEmpId);
      if (remRes && remRes.ok) {
        var modalBodyRem = document.getElementById('modal-body');
        if (modalBodyRem) {
          modalBodyRem.innerHTML = Solari.Views.Employees.renderChannelMembersModalHtml(remSlug, '');
        }
        Solari.UI.showToast('Removed member from #' + remSlug + '.');
      } else if (remRes && remRes.error) {
        Solari.UI.showToast(remRes.error);
      }
    } else if (action === 'chat-open-new-channel') {
      var allEmpsForCh = (Solari.Store.getState().employees || []).filter(function (e) {
        return e && e.id !== Solari.Store.getActiveEmployee().id;
      });
      var empPickHtml = allEmpsForCh.length
        ? allEmpsForCh.map(function (e) {
            return '<label class="slack-channel-pick">' +
              '<input type="checkbox" name="new-ch-member" value="' + e.id + '" />' +
              '<div class="slack-ch-info"><div class="slack-ch-title"><strong>' + e.name + '</strong></div>' +
              '<div class="slack-ch-desc">' + (e.role || 'Team Member') + (e.department ? (' · ' + e.department) : '') + '</div></div>' +
            '</label>';
          }).join('')
        : '<div class="muted" style="font-size:12px; padding:8px;">No other employees yet — sync from Slack or onboard employees first.</div>';

      Solari.UI.openModal('Create Team Chat Channel', '' +
        '<form id="form-create-chat-channel" class="form-stack">' +
          '<div class="form-group">' +
            '<label class="form-label" for="new-chat-ch-name">Channel Name</label>' +
            '<input id="new-chat-ch-name" class="input" type="text" placeholder="e.g. ipermit-escalations" required autocomplete="off" />' +
          '</div>' +
          '<div class="form-group">' +
            '<label class="form-label" for="new-chat-ch-topic">Topic / Description</label>' +
            '<input id="new-chat-ch-topic" class="input" type="text" placeholder="What is this channel used for?" autocomplete="off" />' +
          '</div>' +
          '<label style="display:flex; align-items:center; gap:8px; font-size:13px;">' +
            '<input id="new-chat-ch-private" type="checkbox" /> Private channel (Invite-only / Leads)' +
          '</label>' +
          '<div class="form-group">' +
            '<span class="form-label">Add people to this channel (optional)</span>' +
            '<div class="slack-channel-list" style="max-height:150px;">' + empPickHtml + '</div>' +
          '</div>' +
          '<div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">' +
            '<button type="button" class="btn btn-ghost" data-action="slack-close-modal">Cancel</button>' +
            '<button type="submit" class="btn btn-primary">Create Channel</button>' +
          '</div>' +
        '</form>'
      );
    } else if (action && action.indexOf('slack-') === 0 && Solari.SlackImporter) {
      Solari.SlackImporter.handleAction(action, target);
    } else if (action === 'provision-clerk-user') {
      var targetEmp = Solari.Store.getState().employees.find(function (e) { return e.id === target.dataset.empId; });
      if (targetEmp) {
        openClerkProvisionModal(targetEmp);
      }
    } else if (action === 'emp-copy-profile-update-link') {
      var puCopyUrl = target.dataset.url || '';
      if (puCopyUrl && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(puCopyUrl).then(function () {
          Solari.UI.showToast('Profile & Policy Update link copied!');
        }).catch(function () { global.prompt('Copy Profile & Policy Update link:', puCopyUrl); });
      }
    } else if (action === 'emp-request-profile-update') {
      var puEmpId = target.dataset.empId;
      var puEmp = Solari.Store.getState().employees.find(function (e) { return e && e.id === puEmpId; });
      if (!puEmp || !Solari.Store.requestEmployeeProfileUpdate) return;
      var prevTxt = target.textContent;
      target.disabled = true;
      target.textContent = '⏳ Creating Link…';
      Solari.Store.requestEmployeeProfileUpdate(puEmpId, { sendEmail: true }).then(function (res) {
        target.disabled = false;
        target.textContent = prevTxt;
        if (!res || !res.ok || !res.session) {
          return Solari.UI.showToast((res && res.error) || 'Failed to generate Profile & Policy Update link.');
        }
        var invUrl = res.session.inviteUrl || '';
        var escH = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
        Solari.UI.openModal(
          '📋 Profile & Policy Update Ready · ' + puEmp.name,
          '<div style="display:flex; flex-direction:column; gap:12px;">' +
            '<div style="padding:10px 12px; border-radius:8px; background:' + (res.emailSent ? '#ecfdf5' : '#eff6ff') + '; border:1px solid ' + (res.emailSent ? '#a7f3d0' : '#bfdbfe') + '; font-size:12.5px;">' +
              (res.emailSent
                ? '<strong>✓ Email Sent to ' + escH(puEmp.email) + '!</strong> Their 2-step Profile &amp; Policy Update portal is live with pre-filled HR data &amp; docs.'
                : '<strong>✓ Portal Link Ready!</strong>' + (res.emailError ? (' Email note: ' + escH(res.emailError)) : ' Share this direct link with ' + escH(puEmp.name) + '.')) +
            '</div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label">Direct 2-Step Portal Link</label>' +
              '<div style="display:flex; gap:6px;"><input type="text" class="input tabular" readonly value="' + escH(invUrl) + '" style="flex:1; font-size:12px;" />' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="emp-copy-profile-update-link" data-url="' + escH(invUrl) + '">📋 Copy</button>' +
              '<a href="' + escH(invUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs">Open ↗</a></div>' +
            '</div>' +
            '<div class="muted" style="font-size:11.5px;">Preserves existing <code>hireDate</code>, <code>trainingStartDate</code>, compensation, and schedules. Syncs profile, avatar, R2 docs &amp; Rocket.Chat display name/avatar only (skips Clerk/RC user creation &amp; Welcome email).</div>' +
            '<div class="modal-actions">' +
              '<a href="ai-onboarding-studio.html?session=' + encodeURIComponent(res.session.id) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🎓 Open in Onboarding Studio ↗</a>' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="close-modal">Done</button>' +
            '</div>' +
          '</div>'
        );
        Solari.UI.renderAll();
      });
    } else if (action === 'emp-bulk-profile-update') {
      var stBulk = Solari.Store.getState();
      var escB = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
      var incompleteList = (stBulk.employees || []).map(function (e) {
        var miss = Solari.Store.isEmployeeProfileIncomplete ? Solari.Store.isEmployeeProfileIncomplete(e) : false;
        return miss ? { emp: e, missing: miss } : null;
      }).filter(Boolean);
      if (!incompleteList.length) {
        return Solari.UI.showToast('All active employees already have complete profiles & signed policies!');
      }
      var rowsB = incompleteList.map(function (item) {
        var e = item.emp;
        return '<label style="display:flex; align-items:flex-start; gap:8px; padding:8px 10px; border:1px solid var(--border); border-radius:8px; font-size:12px; cursor:pointer;">' +
          '<input type="checkbox" name="bulk-pu-emp" value="' + escB(e.id) + '" checked style="margin-top:3px;" />' +
          '<div style="flex:1; min-width:0;">' +
            '<div><strong>' + escB(e.name) + '</strong> <span class="muted tabular">(' + escB(e.employeeId || e.id) + ')</span> · ' + escB(e.email || 'No email') + '</div>' +
            '<div class="muted" style="font-size:11px; margin-top:2px;">Missing: ' + escB(item.missing.join(', ')) + '</div>' +
          '</div>' +
        '</label>';
      }).join('');
      Solari.UI.openModal(
        '📨 Bulk Profile & Policy Update (' + incompleteList.length + ' Incomplete Active Employees)',
        '<div style="display:flex; flex-direction:column; gap:12px;">' +
          '<div style="padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:12px; line-height:1.5;">' +
            'Generates personalized <strong>2-step Profile &amp; Policy Update</strong> portal links (<code>onboarding.html?token=...&amp;mode=profile_update</code>) pre-filled with existing HR data &amp; matched R2 documents. <strong>Preserves hire dates, compensation &amp; schedules</strong> and skips Clerk/RC creation &amp; Welcome emails.' +
          '</div>' +
          '<div style="display:flex; flex-direction:column; gap:6px; max-height:320px; overflow-y:auto;">' + rowsB + '</div>' +
          '<label style="display:flex; align-items:center; gap:8px; font-size:12.5px; cursor:pointer; padding:8px 10px; border-radius:8px; background:#eff6ff; border:1px solid #bfdbfe;">' +
            '<input type="checkbox" id="bulk-pu-send-email" />' +
            '<span><strong>Also email portal links immediately</strong> via Cloudflare Email (leave unchecked to generate &amp; review links first)</span>' +
          '</label>' +
          '<div id="bulk-pu-results"></div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>' +
            '<button type="button" class="btn btn-emerald btn-sm" id="btn-run-bulk-pu" data-action="emp-bulk-profile-update-run">🚀 Generate &amp; Dispatch Selected</button>' +
          '</div>' +
        '</div>',
        { wide: true }
      );
    } else if (action === 'emp-bulk-profile-update-run') {
      var pickedIds = Array.prototype.map.call(document.querySelectorAll('input[name="bulk-pu-emp"]:checked'), function (el) { return el.value; });
      if (!pickedIds.length) return Solari.UI.showToast('Select at least one employee.');
      var sendMailFlag = Boolean((document.getElementById('bulk-pu-send-email') || {}).checked);
      target.disabled = true;
      target.textContent = '⏳ Processing ' + pickedIds.length + ' employees…';
      Solari.Store.bulkRequestEmployeeProfileUpdates({ employeeIds: pickedIds, incompleteOnly: false, sendEmail: sendMailFlag }).then(function (res) {
        target.disabled = false;
        target.textContent = '✓ Completed';
        var resHost = document.getElementById('bulk-pu-results');
        if (!res || !res.ok) {
          Solari.UI.showToast((res && res.error) || 'Bulk request failed.');
          return;
        }
        var escR = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
        var okCnt = (res.results || []).filter(function (r) { return r && r.ok; }).length;
        var sentCnt = (res.results || []).filter(function (r) { return r && r.emailSent; }).length;
        Solari.UI.showToast('Prepared ' + okCnt + ' Profile & Policy Update session(s)' + (sendMailFlag ? (' · ' + sentCnt + ' email(s) sent') : '') + '!');
        if (resHost) {
          resHost.innerHTML = '<div style="padding:10px; border-radius:8px; background:#ecfdf5; border:1px solid #a7f3d0; font-size:12px;">' +
            '<strong>✓ Ready: ' + okCnt + '/' + pickedIds.length + ' sessions created</strong>' + (sendMailFlag ? (' · ' + sentCnt + ' email(s) dispatched') : ' (links ready to copy or review in Onboarding Studio)') +
            '<div style="margin-top:8px; max-height:150px; overflow-y:auto; display:flex; flex-direction:column; gap:4px;">' +
              (res.results || []).map(function (r) {
                var u = (r.session && r.session.inviteUrl) || '';
                return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">' +
                  '<span><strong>' + escR(r.name || r.employeeId) + '</strong>' + (r.emailSent ? ' · ✉️ Sent' : '') + (r.prefilled ? ' · 📎 Pre-filled' : '') + '</span>' +
                  (u ? '<button type="button" class="btn btn-secondary btn-xs" data-action="emp-copy-profile-update-link" data-url="' + escR(u) + '">📋 Copy Link</button>' : '') +
                '</div>';
              }).join('') +
            '</div>' +
          '</div>';
        }
        Solari.UI.renderAll();
      });
    }
  }

  var chatMentionActiveIdx = 0;
  var lastMentionPickedAt = 0;

  function getMentionMenuForInput(inputEl) {
    if (!inputEl) return null;
    if (inputEl.id === 'chat-msg-input') return document.getElementById('chat-mention-menu');
    if (inputEl.id === 'chat-thread-input') return document.getElementById('chat-thread-mention-menu');
    return null;
  }

  function hideAllMentionMenus() {
    ['chat-mention-menu', 'chat-thread-mention-menu'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) {
        el.hidden = true;
        el.innerHTML = '';
      }
    });
    chatMentionActiveIdx = 0;
  }

  function getMentionTriggerContext(inputEl) {
    if (!inputEl || typeof inputEl.value !== 'string') return null;
    var cursor = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : inputEl.value.length;
    var before = inputEl.value.slice(0, cursor);
    var m = before.match(/(?:^|\s)@([A-Za-z0-9._ -]{0,30})$/);
    if (!m) return null;
    var atIdx = before.lastIndexOf('@');
    if (atIdx === -1) return null;
    return { start: atIdx, end: cursor, query: (m[1] || '').toLowerCase() };
  }

  function escHtmlAttr(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderChatMentionMenu(inputEl) {
    var menu = getMentionMenuForInput(inputEl);
    if (!menu) return;
    var ctx = getMentionTriggerContext(inputEl);
    if (!ctx) {
      menu.hidden = true;
      menu.innerHTML = '';
      chatMentionActiveIdx = 0;
      return;
    }

    var state = Solari.Store.getState();
    var allEmps = state.employees || [];
    var q = ctx.query.trim();

    var empMatches = allEmps.filter(function (e) {
      if (!e || !e.name) return false;
      if (!q) return true;
      var hay = [e.name, e.firstName, e.lastName, e.email, e.slackHandle, e.role, e.department]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.indexOf(q) !== -1;
    }).map(function (e) {
      var isOnline = !!Solari.Store.getOpenShift(e.id);
      return {
        insertText: '@' + e.name,
        label: e.name,
        initials: e.initials || String(e.name).slice(0, 2).toUpperCase(),
        meta: (e.role || 'Team Member') + (e.slackHandle ? (' · @' + e.slackHandle) : ''),
        isOnline: isOnline,
        isSpecial: false
      };
    });

    var specialItems = [
      { insertText: '@channel', label: '@channel', initials: 'CH', meta: 'Notify everyone in this channel', isOnline: true, isSpecial: true },
      { insertText: '@here', label: '@here', initials: 'HR', meta: 'Notify active teammates', isOnline: true, isSpecial: true }
    ].filter(function (sp) {
      return !q || sp.label.toLowerCase().indexOf('@' + q) !== -1 || sp.label.toLowerCase().indexOf(q) !== -1;
    });

    var items = empMatches.concat(specialItems).slice(0, 8);
    if (!items.length) {
      menu.hidden = true;
      menu.innerHTML = '';
      chatMentionActiveIdx = 0;
      return;
    }

    if (chatMentionActiveIdx >= items.length) chatMentionActiveIdx = 0;

    menu.innerHTML =
      '<div class="chat-mention-menu-title">Mention teammate or channel (↑↓ · Enter / Tab)</div>' +
      items.map(function (it, idx) {
        return '<button type="button" class="chat-mention-option' + (idx === chatMentionActiveIdx ? ' active' : '') + '" data-mention-insert="' + escHtmlAttr(it.insertText) + '" data-target-input="' + escHtmlAttr(inputEl.id) + '">' +
          '<span class="chat-msg-avatar' + (it.isSpecial ? ' special' : '') + '" style="width:24px;height:24px;font-size:10px;">' + escHtmlAttr(it.initials) + '</span>' +
          '<span class="chat-mention-option-main">' +
            '<strong>' + escHtmlAttr(it.label) + '</strong>' +
            (!it.isSpecial ? '<span class="dot" style="background:' + (it.isOnline ? 'var(--emerald)' : '#94a3b8') + '; display:inline-block; width:7px; height:7px; border-radius:999px;"></span>' : '') +
            '<span class="chat-mention-option-meta">' + escHtmlAttr(it.meta) + '</span>' +
          '</span>' +
        '</button>';
      }).join('');
    menu.hidden = false;
  }

  function applyChatMentionSelection(inputEl, mentionText) {
    if (!inputEl || !mentionText) return;
    var ctx = getMentionTriggerContext(inputEl);
    var val = inputEl.value || '';
    var nextVal;
    var caretPos;
    if (ctx) {
      nextVal = val.slice(0, ctx.start) + mentionText + ' ' + val.slice(ctx.end);
      caretPos = ctx.start + mentionText.length + 1;
    } else {
      var sep = val && !/\s$/.test(val) ? ' ' : '';
      nextVal = val + sep + mentionText + ' ';
      caretPos = nextVal.length;
    }
    inputEl.value = nextVal;
    lastMentionPickedAt = Date.now();
    hideAllMentionMenus();
    inputEl.focus();
    if (inputEl.setSelectionRange) inputEl.setSelectionRange(caretPos, caretPos);
  }

  function shouldBlockSubmitForMention(inputEl) {
    if (Date.now() - lastMentionPickedAt < 250) return true;
    var openMenu = getMentionMenuForInput(inputEl);
    if (openMenu && !openMenu.hidden) {
      var picked = openMenu.querySelector('.chat-mention-option.active') || openMenu.querySelector('.chat-mention-option[data-mention-insert]');
      if (picked && picked.dataset && picked.dataset.mentionInsert) {
        applyChatMentionSelection(inputEl, picked.dataset.mentionInsert);
        return true;
      }
    }
    return false;
  }

  function preserveInputFocus(id, fn) {
    var el = document.getElementById(id);
    if (!el) return;
    var pos = el.selectionStart || el.value.length;
    fn(el.value);
    var nextEl = document.getElementById(id);
    if (nextEl) {
      nextEl.focus();
      if (nextEl.setSelectionRange) nextEl.setSelectionRange(pos, pos);
    }
  }

  function getPublicSignTokenFromUrl() {
    if (!global.location || !global.location.search) return '';
    var m = String(global.location.search).match(/[?&]sign=([^&#]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function getPublicSignRoleFromUrl() {
    if (!global.location || !global.location.search) return '';
    var m = String(global.location.search).match(/[?&]role=([^&#]+)/);
    return m ? decodeURIComponent(m[1]).toLowerCase() : '';
  }

  function renderPublicSigningPortal(token) {
    ['auth-gate', 'qa-env-bar', 'app-shell', 'modal-backdrop'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.hidden = true;
    });
    var root = document.getElementById('public-sign-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'public-sign-root';
      root.style.cssText = 'min-height:100vh;background:#f8fafc;padding:28px 16px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;';
      document.body.appendChild(root);
    }
    root.hidden = false;
    root.innerHTML = '<div style="max-width:860px;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:12px;padding:28px;text-align:center;">Loading contractor agreement...</div>';

    var esc = function (v) {
      return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    var urlRole = getPublicSignRoleFromUrl();
    var isCeoLink = urlRole === 'ceo' || String(token || '').indexOf('ceo-') === 0;

    var loadPromise = (global.SOLARI_API_BASE_URL || global.SOLARI_REQUIRE_AUTH === true)
      ? fetch(((global.SOLARI_API_BASE_URL || '') + '/api/public/contract?token=' + encodeURIComponent(token) + (isCeoLink ? '&role=ceo' : '')))
          .then(function (r) { return r.json(); })
          .catch(function () { return null; })
      : Promise.resolve(null);

    loadPromise.then(function (apiRes) {
      var ctr = (apiRes && apiRes.ok && apiRes.contract) ? apiRes.contract : null;
      if (!ctr) {
        var st = Solari.Store.getState();
        var matchCand = (st.candidates || []).find(function (c) {
          return c && c.contract && (c.contract.signingToken === token || c.contract.ceoSigningToken === token || c.contract.id === token);
        });
        if (matchCand && matchCand.contract) ctr = matchCand.contract;
      }

      if (!ctr) {
        root.innerHTML = '<div style="max-width:640px;margin:40px auto;background:#fff;border:1px solid #fecaca;border-radius:12px;padding:28px;text-align:center;">' +
          '<img src="assets/solari-logo.png" alt="Solari Staffing" style="height:54px;margin-bottom:12px;" />' +
          '<h2 style="margin:0 0 8px;color:#991b1b;">Invalid or Expired Signing Link</h2>' +
          '<p style="color:#475569;margin:0;">Please contact your Solari Staffing recruiter for a new agreement link.</p>' +
        '</div>';
        return;
      }

      var signerRole = (apiRes && apiRes.signerRole) ? apiRes.signerRole : ((isCeoLink || ctr.ceoSigningToken === token) ? 'ceo' : 'contractor');
      var reqCeo = ctr.requireCeoSignature !== false;
      var salFmt = Number(ctr.salaryOffered || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      var stipFmt = Number(ctr.internetStipendAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      var scopeHtml = String(ctr.engagementScope || getDefaultScopeForWorkflow(ctr.workflowName || ctr.roleTitle, ctr.skillset, ctr.client))
        .split(/\n+/).filter(Boolean).map(function (p) { return '<p style="margin:0 0 8px;">' + esc(p) + '</p>'; }).join('');
      var isFullyExecuted = ctr.status === 'Signed';
      var thisPartySigned = signerRole === 'ceo' ? Boolean(ctr.ceoSignedBy) : Boolean(ctr.signedByCandidate);

      var sigSummaryHtml =
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px;">' +
          '<div style="padding:12px 14px;border:1px solid ' + (ctr.ceoSignedBy ? '#a7f3d0' : '#e2e8f0') + ';background:' + (ctr.ceoSignedBy ? '#ecfdf5' : '#fff') + ';border-radius:8px;">' +
            '<div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#475569;">Solari Staffing (CEO Counter-Signature)</div>' +
            (ctr.ceoSignedBy
              ? '<div style="margin-top:6px;color:#065f46;font-size:13px;"><strong>✓ ' + esc(ctr.ceoSignedBy) + '</strong> (' + esc(ctr.ceoTitle && ctr.ceoTitle !== 'CEO' && ctr.ceoTitle !== 'CEO / Founder' ? ctr.ceoTitle : 'Chief Executive Officer') + ')</div>' +
                (ctr.ceoSignatureData ? '<img src="' + esc(ctr.ceoSignatureData) + '" alt="CEO Signature" style="max-height:42px;margin-top:6px;background:#fff;padding:3px;border:1px solid #cbd5e1;border-radius:4px;" />' : '')
              : '<div style="margin-top:6px;color:#b45309;font-size:13px;font-weight:600;">' + (reqCeo ? 'Pending CEO Counter-Signature' : 'Optional / Not Required') + '</div>') +
          '</div>' +
          '<div style="padding:12px 14px;border:1px solid ' + (ctr.signedByCandidate ? '#a7f3d0' : '#e2e8f0') + ';background:' + (ctr.signedByCandidate ? '#ecfdf5' : '#fff') + ';border-radius:8px;">' +
            '<div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#475569;">Independent Contractor</div>' +
            (ctr.signedByCandidate
              ? '<div style="margin-top:6px;color:#065f46;font-size:13px;"><strong>✓ ' + esc(ctr.signedByCandidate) + '</strong></div>' +
                (ctr.signedSignatureData ? '<img src="' + esc(ctr.signedSignatureData) + '" alt="Contractor Signature" style="max-height:42px;margin-top:6px;background:#fff;padding:3px;border:1px solid #cbd5e1;border-radius:4px;" />' : '')
              : '<div style="margin-top:6px;color:#b45309;font-size:13px;font-weight:600;">Pending Contractor Signature</div>') +
          '</div>' +
        '</div>';

      root.innerHTML =
        '<div style="max-width:880px;margin:0 auto;background:#fff;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 10px 30px rgba(15,23,42,0.08);overflow:hidden;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;padding:18px 28px;border-bottom:3px solid #991b1b;background:#fff;flex-wrap:wrap;gap:12px;">' +
            '<img src="assets/solari-logo.png" alt="Solari Staffing" style="height:54px;width:auto;" />' +
            '<div style="text-align:right;font-size:12.5px;color:#475569;">' +
              '<strong style="color:#111827;">SOLARI STAFFING PH · ' + (signerRole === 'ceo' ? 'CEO COUNTER-SIGN PORTAL' : 'E-SIGNATURE PORTAL') + '</strong><br/>' +
              'DTI Registration #8533608 · Effective: ' + esc(ctr.startDate || '') + '<br/>' +
              'Status: <strong style="color:' + (isFullyExecuted ? '#047857' : '#b45309') + ';">' + esc(ctr.status || 'Pending Signature') + '</strong>' +
            '</div>' +
          '</div>' +
          '<div style="padding:26px 30px;font-family:Georgia,serif;font-size:14.5px;line-height:1.58;color:#111827;">' +
            '<h1 style="text-align:center;font-size:21px;letter-spacing:0.05em;margin:0 0 16px;text-transform:uppercase;">Independent Contractor Agreement</h1>' +
            '<p>This Independent Contractor Agreement (the &ldquo;Agreement&rdquo;) is entered into and made effective as of <strong>' + esc(ctr.startDate) + '</strong>, by and between <strong>Solari Staffing</strong> (DTI Registration <strong>#8533608</strong>) and <strong>' + esc(ctr.candidateName) + '</strong> (' + esc(ctr.candidateEmail || 'On File') + '), residing at ' + esc(ctr.contractorAddress || 'The Philippines') + '.</p>' +
            '<h3 style="font-family:system-ui,sans-serif;font-size:13px;color:#991b1b;text-transform:uppercase;border-bottom:1px solid #e5e7eb;padding-bottom:3px;margin:18px 0 6px;">1. Engagement &amp; Scope of Services &mdash; ' + esc(ctr.roleTitle) + ' (' + esc(ctr.workflowName || ctr.roleTitle) + ' · ' + esc(ctr.skillset || 'Non-Voice') + ')</h3>' +
            scopeHtml +
            '<h3 style="font-family:system-ui,sans-serif;font-size:13px;color:#991b1b;text-transform:uppercase;border-bottom:1px solid #e5e7eb;padding-bottom:3px;margin:18px 0 6px;">2. Work Hours, Requirements &amp; Availability</h3>' +
            '<p>Anticipated volume is ~40 hours/week. Contractor shall maintain dual monitors, a reliable computer and broadband internet, noise-canceling headset, and an operational webcam active during check-ins and conferences. No-Call / No-Show or 3 consecutive business days absence constitutes termination grounds under Section 8.</p>' +
            '<h3 style="font-family:system-ui,sans-serif;font-size:13px;color:#991b1b;text-transform:uppercase;border-bottom:1px solid #e5e7eb;padding-bottom:3px;margin:18px 0 6px;">3. Compensation &amp; Fee Schedule</h3>' +
            '<table style="width:100%;border-collapse:collapse;font-family:system-ui,sans-serif;font-size:13px;margin:8px 0 14px;">' +
              '<tr><th style="border:1px solid #cbd5e1;background:#f8fafc;padding:8px;text-align:left;width:36%;">Monthly Contractor Retainer</th><td style="border:1px solid #cbd5e1;padding:8px;"><strong>Php ' + salFmt + ' / Month</strong> (pro-rated under No Work, No Pay)</td></tr>' +
              '<tr><th style="border:1px solid #cbd5e1;background:#f8fafc;padding:8px;text-align:left;">Monthly Internet Stipend</th><td style="border:1px solid #cbd5e1;padding:8px;"><strong>Php ' + stipFmt + ' / Month</strong>' + (ctr.includeInternetStipend === false ? ' (Not Included)' : ' (Included)') + '</td></tr>' +
              '<tr><th style="border:1px solid #cbd5e1;background:#f8fafc;padding:8px;text-align:left;">Payment Schedule &amp; Taxes</th><td style="border:1px solid #cbd5e1;padding:8px;">Bi-weekly (5th &amp; 20th) via Wise or agreed channels. Contractor handles local/self-employment taxes.</td></tr>' +
            '</table>' +
            '<h3 style="font-family:system-ui,sans-serif;font-size:13px;color:#991b1b;text-transform:uppercase;border-bottom:1px solid #e5e7eb;padding-bottom:3px;margin:18px 0 6px;">4–10. Leave Credits, Conduct, IP, Termination, Governing Law &amp; RA 10173</h3>' +
            '<p><strong>Leave Credits:</strong> PTO 3.0h/cycle (56h/yr cap, 2 weeks notice); Sick Leave 1.5h/cycle (40h/yr cap); non-carryover and non-cashable.<br/>' +
            '<strong>Relationship &amp; IP:</strong> Independent Contractor status; all paid Work Product belongs exclusively to Company/Client. Termination with 30 days convenience notice or immediate for cause.<br/>' +
            '<strong>Non-Solicitation (12 Months) &amp; Data Privacy (RA 10173):</strong> 12-month non-solicitation of Company staff and clients; indefinite confidentiality and Republic Act 10173 compliance under laws of the <strong>Republic of the Philippines</strong>.</p>' +
          '</div>' +
          '<div id="pub-sign-action-box" style="padding:22px 30px;background:#f8fafc;border-top:1px solid #cbd5e1;font-family:system-ui,sans-serif;">' +
            sigSummaryHtml +
            (thisPartySigned
              ? '<div style="padding:16px;background:' + (isFullyExecuted ? '#ecfdf5' : '#eff6ff') + ';border:1px solid ' + (isFullyExecuted ? '#a7f3d0' : '#bfdbfe') + ';border-radius:10px;color:' + (isFullyExecuted ? '#065f46' : '#1e3a8a') + ';display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">' +
                  '<div>' +
                    '<strong style="font-size:15px;">' +
                      (isFullyExecuted
                        ? '✓ Agreement Fully Executed (Contractor &amp; CEO Signed)'
                        : (signerRole === 'ceo'
                            ? '✓ CEO Counter-Signature Recorded · Awaiting Contractor Signature'
                            : '✓ Contractor Signature Recorded · Pending CEO Counter-Signature')) +
                    '</strong><br/>' +
                    '<span style="font-size:12.5px;">' +
                      (isFullyExecuted
                        ? 'Both signatures are locked on record and copied to daryl@solaristaffing.com and jp@solaristaffing.com.'
                        : (signerRole === 'ceo'
                            ? 'The agreement will become Fully Executed once the contractor completes their e-signature.'
                            : 'Solari Staffing CEO — Daryl Llorca (daryl@solaristaffing.com) &amp; Operations (jp@solaristaffing.com) have been notified for counter-signature.')) +
                    '</span>' +
                  '</div>' +
                  '<button type="button" id="pub-download-pdf" style="padding:10px 18px;border:none;border-radius:8px;background:#991b1b;color:#fff;font-weight:700;cursor:pointer;">Print / Save Agreement PDF</button>' +
                '</div>'
              : '<form id="form-pub-esign" style="display:flex;flex-direction:column;gap:14px;">' +
                  '<div style="font-weight:700;font-size:15px;color:#0f172a;">' + (signerRole === 'ceo' ? 'Execute CEO Counter-Signature (Solari Staffing)' : 'Execute Contractor Electronic Signature') + '</div>' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">' +
                    '<div>' +
                      '<label style="display:block;font-size:12px;font-weight:600;color:#475569;margin-bottom:4px;">Draw Signature Here</label>' +
                      '<canvas id="pub-sig-canvas" width="380" height="120" style="width:100%;height:120px;background:#fff;border:1px dashed #94a3b8;border-radius:8px;touch-action:none;cursor:crosshair;"></canvas>' +
                      '<button type="button" id="pub-sig-clear" style="margin-top:6px;padding:4px 10px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;font-size:11.5px;cursor:pointer;">Clear Pad</button>' +
                    '</div>' +
                    '<div>' +
                      '<label for="pub-sign-name" style="display:block;font-size:12px;font-weight:600;color:#475569;margin-bottom:4px;">' + (signerRole === 'ceo' ? 'CEO Full Legal Name (Required)' : 'Type Full Legal Name (Required)') + '</label>' +
                      '<input id="pub-sign-name" type="text" required value="' + esc(signerRole === 'ceo' ? ((ctr.companyRep && ctr.companyRep !== 'JP Zapanta') ? ctr.companyRep : 'Daryl Llorca') : (ctr.candidateName || '')) + '" style="width:100%;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;" />' +
                      (signerRole === 'ceo'
                        ? '<label for="pub-sign-title" style="display:block;font-size:12px;font-weight:600;color:#475569;margin:10px 0 4px;">CEO Title</label>' +
                          '<input id="pub-sign-title" type="text" required value="' + esc(ctr.ceoTitle || 'Chief Executive Officer') + '" style="width:100%;padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;font-size:13px;" />'
                        : '') +
                      '<label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px;font-size:12.5px;color:#334155;cursor:pointer;">' +
                        '<input id="pub-sign-agree" type="checkbox" required style="margin-top:3px;" />' +
                        '<span>' + (signerRole === 'ceo'
                          ? 'I confirm that I am executing this Independent Contractor Agreement on behalf of Solari Staffing as CEO.'
                          : 'I confirm that I have reviewed this Independent Contractor Agreement and agree to execute it electronically with full legal effect.') + '</span>' +
                      '</label>' +
                    '</div>' +
                  '</div>' +
                  '<div id="pub-sign-err" style="display:none;padding:8px 12px;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:6px;font-size:12.5px;"></div>' +
                  '<div style="display:flex;justify-content:flex-end;gap:10px;">' +
                    '<button type="button" id="pub-preview-pdf" style="padding:10px 16px;border:1px solid #cbd5e1;background:#fff;border-radius:8px;font-weight:600;cursor:pointer;">Preview Printable PDF</button>' +
                    '<button type="submit" id="pub-sign-submit" style="padding:10px 22px;border:none;border-radius:8px;background:#991b1b;color:#fff;font-weight:700;font-size:14px;cursor:pointer;">' + (signerRole === 'ceo' ? 'Counter-Sign as CEO →' : 'Execute & Sign Contract →') + '</button>' +
                  '</div>' +
                '</form>') +
          '</div>' +
        '</div>';

      var dlBtn = document.getElementById('pub-download-pdf') || document.getElementById('pub-preview-pdf');
      if (dlBtn) {
        dlBtn.addEventListener('click', function () { openFormalContractDocument(ctr); });
      }
      var previewBtn = document.getElementById('pub-preview-pdf');
      if (previewBtn && previewBtn !== dlBtn) {
        previewBtn.addEventListener('click', function () { openFormalContractDocument(ctr); });
      }

      var pad = attachSignatureCanvas('pub-sig-canvas', 'pub-sig-clear');
      var signForm = document.getElementById('form-pub-esign');
      if (signForm) {
        signForm.addEventListener('submit', function (e) {
          e.preventDefault();
          var errBox = document.getElementById('pub-sign-err');
          var subBtn = document.getElementById('pub-sign-submit');
          var typed = (document.getElementById('pub-sign-name').value || '').trim();
          if (!typed) return;
          var ceoTitleEl = document.getElementById('pub-sign-title');
          var ceoTitleVal = ceoTitleEl ? ceoTitleEl.value.trim() : '';
          var sigImg = pad.toDataUrl();
          if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Executing...'; }

          var payload = signerRole === 'ceo'
            ? { token: token, signerRole: 'ceo', ceoSignedBy: typed, ceoTitle: ceoTitleVal || 'Chief Executive Officer', ceoSignatureData: sigImg }
            : { token: token, signerRole: 'contractor', signedByCandidate: typed, signedSignatureData: sigImg };

          var submitPromise = (global.SOLARI_API_BASE_URL || global.SOLARI_REQUIRE_AUTH === true)
            ? fetch(((global.SOLARI_API_BASE_URL || '') + '/api/public/contract/sign'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
              }).then(function (r) { return r.json(); })
            : Promise.resolve(Solari.Store.signContractByToken(token, payload));

          submitPromise.then(function (res) {
            if (!res || res.ok === false) {
              if (subBtn) { subBtn.disabled = false; subBtn.textContent = signerRole === 'ceo' ? 'Counter-Sign as CEO →' : 'Execute & Sign Contract →'; }
              if (errBox) { errBox.style.display = 'block'; errBox.textContent = (res && res.error) || 'Failed to record electronic signature.'; }
              return;
            }
            if (Solari.Store && Solari.Store.signContractByToken) {
              Solari.Store.signContractByToken(token, payload);
            }
            renderPublicSigningPortal(token);
          }).catch(function (err) {
            if (subBtn) { subBtn.disabled = false; subBtn.textContent = signerRole === 'ceo' ? 'Counter-Sign as CEO →' : 'Execute & Sign Contract →'; }
            if (errBox) { errBox.style.display = 'block'; errBox.textContent = (err && err.message) || 'Network error while signing.'; }
          });
        });
      }
    });
  }

  function renderTimeclockMonitorEverywhere() {
    var modalBody = document.getElementById('tcmon-modal-body');
    if (modalBody && Solari.Views.Admin && Solari.Views.Admin.renderTimeclockMonitorPanel) {
      modalBody.innerHTML = Solari.Views.Admin.renderTimeclockMonitorPanel(Solari.Store.getState(), { inModal: true });
    }
    Solari.UI.renderAll();
  }

  function openTimeclockMonitorModal() {
    if (!(Solari.Views.Admin && Solari.Views.Admin.renderTimeclockMonitorPanel)) return;
    var bodyHtml = '<div id="tcmon-modal-body" style="max-height:76vh; overflow-y:auto;">' +
      Solari.Views.Admin.renderTimeclockMonitorPanel(Solari.Store.getState(), { inModal: true }) +
    '</div>';
    Solari.UI.openModal('⏱ Payroll & Timeclock Monitor Agent', bodyHtml, '');
  }

  function isUserEditingKanbanForm() {
    var ae = document.activeElement;
    if (!ae || !ae.closest) return false;
    return Boolean(ae.closest('#form-cc-kanban-add, #form-cc-schedule-push, #form-cc-hardening'));
  }

  function computeKanbanSignature(kbRes) {
    if (!kbRes) return '';
    try {
      return JSON.stringify({
        c: (kbRes.cards || []).map(function (x) { return [x.id, x.column, x.title, x.sha, x.priority, x.category, x.updatedAt]; }),
        p: kbRes.pendingQa ? {
          a: kbRes.pendingQa.aheadCount,
          h: kbRes.pendingQa.qaHeadSha,
          d: kbRes.pendingQa.dismissedCount,
          items: (kbRes.pendingQa.commits || []).map(function (m) { return [m.sha, m.cardId, m.cardColumn, m.origin, m.message]; })
        } : null,
        s: kbRes.scheduledJob ? [kbRes.scheduledJob.id, kbRes.scheduledJob.status, kbRes.scheduledJob.scheduledForIso] : null
      });
    } catch (_sigE) {
      return String(Date.now());
    }
  }

  function applyReleaseKanbanPayload(kbRes, opts) {
    if (!kbRes || !kbRes.ok) return;
    var patch = {
      kanbanLoading: false,
      kanbanSyncing: false,
      kanbanLastSyncedAt: Date.now(),
      releaseKanban: kbRes
    };
    if (kbRes.scheduledJob !== undefined) {
      var curSc = (Solari.Views.Admin && Solari.Views.Admin.getSystemControlState) ? (Solari.Views.Admin.getSystemControlState().scheduledPush || {}) : {};
      patch.scheduledPush = Object.assign({}, curSc, {
        activeRelease: kbRes.activeRelease || curSc.activeRelease || null,
        scheduledJob: kbRes.scheduledJob,
        openShiftCount: typeof kbRes.openShiftCount === 'number' ? kbRes.openShiftCount : curSc.openShiftCount,
        openShiftAgents: Array.isArray(kbRes.openShiftAgents) ? kbRes.openShiftAgents : curSc.openShiftAgents
      });
    }
    if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
      Solari.Views.Admin.setSystemControlState(patch);
    }
    global._solariKanbanLastSig = computeKanbanSignature(kbRes);
    Solari.UI.renderAll();
    if (opts && opts.announceNew) {
      var notes = [];
      if (kbRes.syncedCreated > 0) notes.push('🔄 Synced ' + kbRes.syncedCreated + ' new QA commit(s) to Sprint Board');
      if (kbRes.syncedPromoted > 0) notes.push('🚀 Auto-moved ' + kbRes.syncedPromoted + ' deployed card(s) to Live in Prod');
      if (notes.length) Solari.UI.showToast(notes.join(' · '));
    }
  }

  function runSilentKanbanSync(force) {
    if (!(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())) return;
    if (!(Solari.UI && Solari.UI.getView && Solari.UI.getView() === 'system-control')) {
      stopKanbanAutoSyncPoll();
      return;
    }
    var scSt = Solari.Views.Admin && Solari.Views.Admin.getSystemControlState ? Solari.Views.Admin.getSystemControlState() : {};
    if (scSt.tab !== 'security-deploy') {
      stopKanbanAutoSyncPoll();
      return;
    }
    if (document.visibilityState === 'hidden' || scSt.kanbanSyncing || scSt.kanbanLoading || isUserEditingKanbanForm()) return;
    if (!Solari.Store.getReleaseKanban) return;
    Solari.Store.getReleaseKanban(force ? { force: true } : undefined).then(function (kbRes) {
      if (!kbRes || !kbRes.ok) return;
      if (isUserEditingKanbanForm()) return;
      var nextSig = computeKanbanSignature(kbRes);
      if (nextSig !== global._solariKanbanLastSig || kbRes.syncedCreated > 0 || kbRes.syncedPromoted > 0) {
        applyReleaseKanbanPayload(kbRes, { announceNew: true });
      } else if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
        Solari.Views.Admin.setSystemControlState({ kanbanLastSyncedAt: Date.now() });
      }
    });
  }

  function stopKanbanAutoSyncPoll() {
    if (global._solariKanbanPollTimer) {
      global.clearInterval(global._solariKanbanPollTimer);
      global._solariKanbanPollTimer = null;
    }
  }

  function startKanbanAutoSyncPoll() {
    stopKanbanAutoSyncPoll();
    if (!global._solariKanbanFocusBound) {
      global._solariKanbanFocusBound = true;
      global.addEventListener('focus', function () {
        runSilentKanbanSync(true);
      });
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') runSilentKanbanSync(true);
      });
    }
    global._solariKanbanPollTimer = global.setInterval(function () {
      runSilentKanbanSync(false);
    }, 20000);
  }

  function refreshSecurityAndScheduledPush() {
    if (!(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())) return;
    if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
      Solari.Views.Admin.setSystemControlState({ secLoading: true, kanbanLoading: true, secError: '' });
    }
    Solari.UI.renderAll();
    Promise.all([
      Solari.Store.getSecurityPosture ? Solari.Store.getSecurityPosture() : Promise.resolve({ ok: false }),
      Solari.Store.getScheduledProdPush ? Solari.Store.getScheduledProdPush() : Promise.resolve({ ok: false }),
      Solari.Store.getReleaseKanban ? Solari.Store.getReleaseKanban({ force: true }) : Promise.resolve({ ok: false })
    ]).then(function (arr) {
      var spRes = arr[0];
      var schRes = arr[1];
      var kbRes = arr[2];
      if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
        Solari.Views.Admin.setSystemControlState({
          secLoading: false,
          kanbanLoading: false,
          kanbanSyncing: false,
          kanbanLastSyncedAt: (kbRes && kbRes.ok) ? Date.now() : 0,
          securityPosture: spRes && spRes.ok ? spRes : null,
          scheduledPush: schRes && schRes.ok ? schRes : null,
          releaseKanban: kbRes && kbRes.ok ? kbRes : null,
          secError: (!spRes || !spRes.ok) ? ((spRes && spRes.error) || '') : ''
        });
      }
      if (kbRes && kbRes.ok) {
        global._solariKanbanLastSig = computeKanbanSignature(kbRes);
      }
      Solari.UI.renderAll();
      startKanbanAutoSyncPoll();
    });
  }

  function refreshSyncIntegrityMonitor() {
    if (!(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())) return;
    if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
      Solari.Views.Admin.setSystemControlState({ syncMonitorLoading: true, syncMonitorError: '' });
    }
    Solari.UI.renderAll();
    Solari.Store.runSyncIntegrityAudit().then(function (res) {
      if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
        if (res && res.ok) {
          Solari.Views.Admin.setSystemControlState({
            syncMonitorLoading: false,
            syncMonitorError: '',
            syncMonitor: res
          });
        } else {
          Solari.Views.Admin.setSystemControlState({
            syncMonitorLoading: false,
            syncMonitorError: (res && res.error) || 'Unable to run Sync Integrity audit.'
          });
        }
      }
      Solari.UI.renderAll();
    });
  }

  function installGlobalBugCapture() {
    if (global.__solariBugCaptureInstalled) return;
    global.__solariBugCaptureInstalled = true;
    global.addEventListener('error', function (ev) {
      try {
        var msg = (ev && (ev.message || (ev.error && ev.error.message))) || '';
        if (!msg || /ResizeObserver loop|Script error\.?$/i.test(msg)) return;
        if (Solari.Store && typeof Solari.Store.reportClientBug === 'function') {
          var activeView = (Solari.UI && Solari.UI.getView) ? Solari.UI.getView() : '';
          Solari.Store.reportClientBug({
            kind: 'js_error',
            message: msg,
            stack: (ev.error && ev.error.stack) || '',
            source: (ev.filename || '') + (ev.lineno ? (':' + ev.lineno + (ev.colno ? (':' + ev.colno) : '')) : ''),
            view: activeView
          });
        }
      } catch (_e) {}
    });
    global.addEventListener('unhandledrejection', function (ev) {
      try {
        var reason = ev && ev.reason;
        var msg = (reason && (reason.message || String(reason))) || 'Unhandled promise rejection';
        if (!msg || /AbortError|ResizeObserver/i.test(msg)) return;
        if (Solari.Store && typeof Solari.Store.reportClientBug === 'function') {
          var activeView = (Solari.UI && Solari.UI.getView) ? Solari.UI.getView() : '';
          Solari.Store.reportClientBug({
            kind: 'unhandled_rejection',
            message: msg,
            stack: (reason && reason.stack) || '',
            source: 'Promise',
            view: activeView
          });
        }
      } catch (_e) {}
    });
  }
  installGlobalBugCapture();

  function refreshTimeclockMonitor(inModal) {
    if (!(Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp())) return;
    if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
      Solari.Views.Admin.setSystemControlState({ tcMonitorLoading: true, tcMonitorError: '' });
    }
    renderTimeclockMonitorEverywhere();
    Solari.Store.runTimeclockMonitorAudit().then(function (res) {
      if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
        if (res && res.ok) {
          Solari.Views.Admin.setSystemControlState({
            tcMonitorLoading: false,
            tcMonitorError: '',
            tcMonitor: res
          });
        } else {
          Solari.Views.Admin.setSystemControlState({
            tcMonitorLoading: false,
            tcMonitorError: (res && res.error) || 'Unable to run Payroll & Timeclock audit.'
          });
        }
      }
      renderTimeclockMonitorEverywhere();
    });
  }

  function refreshSystemControlBox(silent) {
    if (!(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())) return;
    if (!silent && Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
      Solari.Views.Admin.setSystemControlState({ loading: true, error: '' });
      Solari.UI.renderAll();
    }
    Solari.Store.getSystemControlStatus().then(function (res) {
      if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
        Solari.Views.Admin.setSystemControlState({
          loading: false,
          status: (res && res.ok) ? res : null,
          error: (res && !res.ok && res.reason !== 'disabled') ? (res.error || 'Unable to query VPS Command Center.') : '',
          lastFetchedAt: Date.now()
        });
        if (Solari.Views.Admin.pushHealthSample) {
          if (res && res.ok && res.health && typeof res.health.score === 'number') {
            Solari.Views.Admin.pushHealthSample({ at: Date.now(), score: res.health.score, status: res.health.status || 'healthy' });
          } else if (res && res.ok) {
            Solari.Views.Admin.pushHealthSample({ at: Date.now(), score: 100, status: 'healthy' });
          } else if (res && res.reason !== 'disabled') {
            Solari.Views.Admin.pushHealthSample({ at: Date.now(), score: 0, status: 'critical' });
          }
        }
      }
      Solari.UI.renderAll();
    });
  }

  function init() {
    var publicSignToken = getPublicSignTokenFromUrl();
    if (publicSignToken) {
      Solari.Store.load();
      renderPublicSigningPortal(publicSignToken);
      return;
    }

    var state = Solari.Store.load();
    if (state.autoNotifyOnOpen) {
      Solari.Store.ensurePreviousDayNotificationForEmployee(state.activeEmployeeId, false);
      Solari.Store.save();
    }

    Solari.Store.subscribe(function () {
      Solari.UI.renderAll();
    });

    document.querySelectorAll('.nav-item').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.dataset.view === 'emp-chat' && Solari.UI.requestDesktopNotificationPermission) {
          Solari.UI.requestDesktopNotificationPermission({ autoOnce: true, silent: true });
        }
        Solari.UI.setView(btn.dataset.view);
        if (btn.dataset.view === 'system-control') {
          refreshSystemControlBox();
        }
      });
    });

    var collapseBtn = document.getElementById('btn-collapse-sidebar');
    if (collapseBtn) {
      collapseBtn.addEventListener('click', function () {
        if (Solari.UI && Solari.UI.toggleSidebarManual) {
          Solari.UI.toggleSidebarManual();
        } else {
          Solari.Store.toggleSidebarCollapsed();
        }
      });
    }

    var themeBtn = document.getElementById('btn-theme-toggle');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        var cur = Solari.Store.getState().theme;
        Solari.Store.setTheme(cur === 'dark' ? 'light' : 'dark');
      });
    }

    var rolePreviewEl = document.getElementById('role-preview-select');
    if (rolePreviewEl) {
      rolePreviewEl.addEventListener('change', function (e) {
        if (!Solari.Store.setRolePreview(e.target.value || null)) {
          Solari.UI.showToast('Only Admins can switch access level preview.');
          return;
        }
        Solari.UI.showToast('Access level: ' + Solari.Store.getEffectiveRoles().join(', '));
      });
    }

    var topRolePreviewEl = document.getElementById('topbar-role-preview');
    if (topRolePreviewEl) {
      topRolePreviewEl.addEventListener('change', function (e) {
        if (!Solari.Store.setRolePreview(e.target.value || null)) {
          Solari.UI.showToast('Only Admin / CEO can impersonate roles.');
          return;
        }
        Solari.UI.showToast('Impersonating role: ' + Solari.Store.getEffectiveRoles().join(', '));
      });
    }

    var stopImpBtn = document.getElementById('btn-stop-impersonate');
    if (stopImpBtn) {
      stopImpBtn.addEventListener('click', function () {
        if (Solari.Store.stopImpersonating) Solari.Store.stopImpersonating();
        Solari.UI.showToast('Returned to your primary Admin/CEO account.');
      });
    }

    document.getElementById('active-employee-select').addEventListener('change', function (e) {
      if (Solari.Store.canSwitchAccess && !Solari.Store.canSwitchAccess()) {
        Solari.UI.renderAll();
        return Solari.UI.showToast('Only Admins can switch active employee view.');
      }
      Solari.Store.setActiveEmployee(e.target.value);
    });

    document.getElementById('timezone-select').addEventListener('change', function (e) {
      Solari.Store.setTimezone(e.target.value);
      Solari.UI.showToast('Timezone switched to ' + e.target.value);
    });

    function closeTopbarPopovers(exceptId) {
      var notifPop = document.getElementById('topbar-notif-popover');
      var bellBtnEl = document.getElementById('btn-bell');
      var profPop = document.getElementById('topbar-profile-popover');
      var profBtnEl = document.getElementById('btn-profile-menu');
      var tcMenuEl = document.getElementById('topbar-tc-menu');
      var tcBtnEl = document.getElementById('topbar-tc-menu-btn');
      if (notifPop && exceptId !== 'topbar-notif-popover') {
        notifPop.hidden = true;
        if (bellBtnEl) bellBtnEl.setAttribute('aria-expanded', 'false');
      }
      if (profPop && exceptId !== 'topbar-profile-popover') {
        profPop.hidden = true;
        if (profBtnEl) profBtnEl.setAttribute('aria-expanded', 'false');
      }
      if (tcMenuEl && exceptId !== 'topbar-tc-menu') {
        tcMenuEl.hidden = true;
        if (tcBtnEl) tcBtnEl.setAttribute('aria-expanded', 'false');
      }
    }

    var bellBtnInit = document.getElementById('btn-bell');
    if (bellBtnInit) {
      bellBtnInit.addEventListener('click', function (e) {
        e.stopPropagation();
        var pop = document.getElementById('topbar-notif-popover');
        if (!pop) {
          Solari.UI.setView('notifications');
          return;
        }
        var willOpen = pop.hidden;
        closeTopbarPopovers('topbar-notif-popover');
        pop.hidden = !willOpen;
        bellBtnInit.setAttribute('aria-expanded', String(willOpen));
      });
    }

    var profBtnInit = document.getElementById('btn-profile-menu');
    if (profBtnInit) {
      profBtnInit.addEventListener('click', function (e) {
        e.stopPropagation();
        var pop = document.getElementById('topbar-profile-popover');
        if (!pop) return;
        var willOpen = pop.hidden;
        closeTopbarPopovers('topbar-profile-popover');
        pop.hidden = !willOpen;
        profBtnInit.setAttribute('aria-expanded', String(willOpen));
      });
    }

    document.getElementById('btn-mobile-menu').addEventListener('click', function () {
      document.getElementById('sidebar').classList.toggle('open');
    });

    document.getElementById('btn-export-csv').addEventListener('click', downloadCsv);

    document.getElementById('btn-reset-demo').addEventListener('click', function () {
      if (global.SOLARI_REQUIRE_AUTH === true && !Solari.Store.hasPermission('delete_users')) {
        return Solari.UI.showToast('Permission denied.');
      }
      Solari.Store.resetDemo(false);
      Solari.UI.showToast('All workspace data cleared.');
    });

    document.getElementById('modal-close').addEventListener('click', function () {
      if (!Solari.UI.isModalBlocking()) Solari.UI.closeModal();
    });
    document.getElementById('modal-backdrop').addEventListener('click', function (e) {
      if (e.target.id === 'modal-backdrop' && !Solari.UI.isModalBlocking()) {
        Solari.UI.closeModal();
      }
      var menu = document.getElementById('ctx-dropdown-menu');
      var trigger = document.getElementById('ctx-dropdown-trigger');
      if (menu && trigger && !e.target.closest('#ctx-dropdown')) {
        menu.hidden = true;
        trigger.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('mousedown', function (e) {
      var mentionOpt = e.target.closest('.chat-mention-option[data-mention-insert]');
      if (mentionOpt) {
        e.preventDefault();
        var targetInp = document.getElementById(mentionOpt.dataset.targetInput || 'chat-msg-input');
        applyChatMentionSelection(targetInp, mentionOpt.dataset.mentionInsert);
      }
    });

    document.addEventListener('click', function (e) {
      if (!e.target.closest('.chat-compose-wrap')) {
        hideAllMentionMenus();
      }
      var tcWidget = document.getElementById('topbar-timeclock-widget');
      var tcMenu = document.getElementById('topbar-tc-menu');
      var tcTrigger = document.getElementById('topbar-tc-menu-btn');
      if (tcWidget && tcMenu && !e.target.closest('#topbar-timeclock-widget')) {
        tcMenu.hidden = true;
        if (tcTrigger) tcTrigger.setAttribute('aria-expanded', 'false');
      }
      var notifWrap = document.getElementById('topbar-notif-wrap');
      var notifPopClk = document.getElementById('topbar-notif-popover');
      var bellBtnClk = document.getElementById('btn-bell');
      if (notifPopClk && !notifPopClk.hidden && (!notifWrap || !e.target.closest('#topbar-notif-wrap'))) {
        notifPopClk.hidden = true;
        if (bellBtnClk) bellBtnClk.setAttribute('aria-expanded', 'false');
      }
      var profWrap = document.getElementById('topbar-profile-wrap');
      var profPopClk = document.getElementById('topbar-profile-popover');
      var profBtnClk = document.getElementById('btn-profile-menu');
      if (profPopClk && !profPopClk.hidden && (!profWrap || !e.target.closest('#topbar-profile-wrap'))) {
        profPopClk.hidden = true;
        if (profBtnClk) profBtnClk.setAttribute('aria-expanded', 'false');
      }
      var fiLayPop = document.getElementById('ws-fi-layout-popover');
      var fiLayBtn = document.getElementById('ws-fi-layout-btn');
      if (fiLayPop && !fiLayPop.hidden && !e.target.closest('.fi-layout-wrap')) {
        fiLayPop.hidden = true;
        if (fiLayBtn) fiLayBtn.setAttribute('aria-expanded', 'false');
      }
      var autoHiddenShell = document.getElementById('app-shell');
      var openSideEl = document.getElementById('sidebar');
      if (autoHiddenShell && autoHiddenShell.classList.contains('sidebar-auto-hidden') && openSideEl && openSideEl.classList.contains('open') && !e.target.closest('#sidebar') && !e.target.closest('#btn-mobile-menu')) {
        openSideEl.classList.remove('open');
      }
      var jump = e.target.closest('[data-view-jump]');
      if (jump) {
        if (notifPopClk) { notifPopClk.hidden = true; if (bellBtnClk) bellBtnClk.setAttribute('aria-expanded', 'false'); }
        if (profPopClk) { profPopClk.hidden = true; if (profBtnClk) profBtnClk.setAttribute('aria-expanded', 'false'); }
        var destView = jump.dataset.viewJump;
        if (destView === 'client-reporting' && Solari.Views.Reporting) {
          var jumpWfId = jump.dataset.reportWfId || '';
          var jumpClient = jump.dataset.reportClient || '';
          if (jumpClient && Solari.Views.Reporting.selectClient) {
            Solari.Views.Reporting.selectClient(jumpClient);
          }
          if (jumpWfId && Solari.Views.Reporting.selectWorkflow) {
            Solari.Views.Reporting.selectWorkflow(jumpWfId);
          }
          var canSupView = Boolean(Solari.Store && Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp());
          var curActEmp = Solari.Store && Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
          if (!canSupView && curActEmp && curActEmp.name && Solari.Views.Reporting.setFilter) {
            Solari.Views.Reporting.setFilter('agent', curActEmp.name);
          } else if (canSupView && jumpWfId && Solari.Views.Reporting.setFilter) {
            Solari.Views.Reporting.setFilter('agent', 'All');
          }
        }
        Solari.UI.setView(destView);
        if (destView === 'system-control') {
          refreshSystemControlBox();
        }
        return;
      }
      var pubLinkEl = e.target.closest('a[href*="/api/public/final-inspection-daily"], a[href*="/api/public/invoicing-daily"], [data-action="rep-open-fi-daily"]');
      if (pubLinkEl) {
        var rawHref = pubLinkEl.getAttribute('href') || '';
        var alreadySigned = /[?&]tok=[^&]+/.test(rawHref);
        if (!alreadySigned && Solari.Store && typeof Solari.Store.getSignedPublicReportLink === 'function') {
          e.preventDefault();
          var isInvPub = rawHref.indexOf('/api/public/invoicing-daily') !== -1 && pubLinkEl.dataset.action !== 'rep-open-fi-daily';
          var parsedParams = {};
          try {
            var uObj = new URL(rawHref || '/api/public/final-inspection-daily', global.location.origin);
            if (uObj.searchParams.get('date')) parsedParams.date = uObj.searchParams.get('date');
            if (uObj.searchParams.get('start')) parsedParams.start = uObj.searchParams.get('start');
            if (uObj.searchParams.get('end')) parsedParams.end = uObj.searchParams.get('end');
            if (uObj.searchParams.get('tz')) parsedParams.tz = uObj.searchParams.get('tz');
            if (uObj.searchParams.get('track')) parsedParams.track = uObj.searchParams.get('track');
          } catch (_uErr) {}
          if (pubLinkEl.dataset.date) parsedParams.date = pubLinkEl.dataset.date;
          if (pubLinkEl.dataset.start) parsedParams.start = pubLinkEl.dataset.start;
          if (pubLinkEl.dataset.end) parsedParams.end = pubLinkEl.dataset.end;
          if (pubLinkEl.dataset.tz) parsedParams.tz = pubLinkEl.dataset.tz;
          if (pubLinkEl.dataset.track) parsedParams.track = pubLinkEl.dataset.track;
          var popWin = null;
          try { popWin = global.open('about:blank', '_blank'); } catch (_pErr) {}
          Solari.Store.getSignedPublicReportLink(isInvPub ? 'invoicing' : 'fi', parsedParams).then(function (res) {
            var dest = (res && res.ok && res.url) ? res.url : rawHref;
            if (popWin && !popWin.closed) {
              popWin.location.href = dest;
            } else if (dest) {
              global.open(dest, '_blank', 'noopener,noreferrer');
            }
          });
          return;
        }
      }
      var btn = e.target.closest('[data-action]');
      if (btn && btn.tagName !== 'SELECT' && btn.tagName !== 'INPUT') {
        if (btn.dataset.action === 'emp-backdrop-close' && !e.target.classList.contains('drawer-backdrop')) {
          return;
        }
        handleAction(btn);
      }
    });

    document.addEventListener('submit', function (e) {
      if (e.target && e.target.id === 'form-onboard-employee') {
        e.preventDefault();
        var first = document.getElementById('ob-first').value.trim();
        var last = document.getElementById('ob-last').value.trim();
        var roles = Array.prototype.map.call(document.querySelectorAll('input[name="onboard-role"]:checked'), function (el) { return el.value; });
        if (!roles.length) roles = ['Agent'];
        var obWorkflows = Array.prototype.map.call(document.querySelectorAll('input[name="ob-workflows"]:checked'), function (el) { return el.value; });
        var obStatus = document.getElementById('ob-status') ? document.getElementById('ob-status').value : 'Hired';
        var obActiveStart = document.getElementById('ob-active-start') ? document.getElementById('ob-active-start').value : '';
        var obMonthlyPhp = Number((document.getElementById('ob-monthly-php') || {}).value || 32000);
        var obStipendPhp = Number((document.getElementById('ob-stipend-php') || {}).value || 0);
        var obCyclesEl = document.getElementById('ob-cycles');
        var obCycles = obCyclesEl ? Number(obCyclesEl.value || 0) : undefined;
        var currentDraft = (Solari.Views.Employees.getOnboardDraft && Solari.Views.Employees.getOnboardDraft()) || {};
        var emp = Solari.Store.addEmployee({
          firstName: first,
          lastName: last,
          name: first + ' ' + last,
          employeeId: document.getElementById('ob-empid').value,
          status: obStatus,
          activeStartDate: obActiveStart,
          email: document.getElementById('ob-email').value,
          location: document.getElementById('ob-loc').value,
          country: document.getElementById('ob-country').value,
          wiseAccount: document.getElementById('ob-wise') ? document.getElementById('ob-wise').value : '',
          role: document.getElementById('ob-title').value,
          department: document.getElementById('ob-dept').value,
          manager: document.getElementById('ob-mgr').value,
          assignedClient: document.getElementById('ob-client') ? document.getElementById('ob-client').value : 'iPermit',
          assignedWorkflows: obWorkflows,
          company: document.getElementById('ob-company').value,
          timezone: document.getElementById('ob-tz').value,
          approvalCadence: document.getElementById('ob-cadence').value,
          monthlyCompensation: obMonthlyPhp,
          internetStipendAmount: obStipendPhp,
          billingCyclesWorked: obCycles,
          payType: 'Salary',
          scheduledStart: document.getElementById('ob-start').value,
          roles: roles,
          requirementAttachments: currentDraft.requirementAttachments || [],
          selectAfterAdd: false
        });
        if (emp) {
          if (currentDraft.candidateId && Solari.Store.linkHiredCandidateToEmployee) {
            Solari.Store.linkHiredCandidateToEmployee(currentDraft.candidateId, emp.id);
          }
          Solari.Views.Employees.clearOnboardDraft();
          Solari.Views.Employees.openProfile(emp.id);
          Solari.UI.setView('emp-directory');
          Solari.UI.showToast('Onboarded ' + emp.name + ' (' + emp.employeeId + ') & prepared access email.');
          openClerkProvisionModal(emp);
        }
      } else if (e.target && e.target.id === 'form-cc-kanban-add') {
        e.preventDefault();
        var kbPayload = {
          title: ((document.getElementById('kb-title') || {}).value || '').trim(),
          column: (document.getElementById('kb-col') || {}).value || 'in_qa',
          priority: (document.getElementById('kb-prio') || {}).value || 'P1',
          sha: ((document.getElementById('kb-sha') || {}).value || '').trim(),
          notes: ((document.getElementById('kb-notes') || {}).value || '').trim(),
          category: ((document.getElementById('kb-cat') || {}).value || 'Release').trim(),
          requiresWorkerSync: Boolean((document.getElementById('kb-worker-sync') || {}).checked),
          requiresRelogin: Boolean((document.getElementById('kb-relogin') || {}).checked)
        };
        if (!kbPayload.title) return Solari.UI.showToast('Enter a card title.');
        Solari.Store.saveReleaseKanbanCard(kbPayload).then(function (res) {
          if (res && res.ok) {
            if (res.pendingQa && Array.isArray(res.cards)) {
              applyReleaseKanbanPayload(res, { announceNew: false });
            } else {
              refreshSecurityAndScheduledPush();
            }
            Solari.UI.showToast('Added sprint card: ' + kbPayload.title);
          } else {
            Solari.UI.showToast((res && res.error) || 'Failed to add card.');
          }
        });
      } else if (e.target && e.target.id === 'form-cc-hardening') {
        e.preventDefault();
        var hPayload = {
          enforceSuspendedGuard: Boolean((document.getElementById('cc-h-suspended') || {}).checked),
          strictPiiRedaction: Boolean((document.getElementById('cc-h-pii') || {}).checked),
          strictJwtClaims: Boolean((document.getElementById('cc-h-jwt') || {}).checked),
          blockQaOnProd: Boolean((document.getElementById('cc-h-blockqa') || {}).checked),
          strictInviteOnlySync: Boolean((document.getElementById('cc-h-inviteonly') || {}).checked)
        };
        Solari.Store.saveSecurityHardening(hPayload).then(function (res) {
          Solari.UI.showToast(res && res.ok ? 'Saved live hardening switches.' : ((res && res.error) || 'Save failed.'));
          refreshSecurityAndScheduledPush();
        });
      } else if (e.target && e.target.id === 'form-cc-schedule-push') {
        e.preventDefault();
        var whenRaw = (document.getElementById('sp-when') || {}).value || '';
        var forceRaw = (document.getElementById('sp-force-after') || {}).value || '';
        var clerkOn = Boolean((document.getElementById('sp-clerk-enabled') || {}).checked);
        var clerkPk = ((document.getElementById('sp-clerk-pk') || {}).value || '').trim();
        var clerkIss = ((document.getElementById('sp-clerk-iss') || {}).value || '').trim();
        if (clerkOn && (!/^pk_live_/.test(clerkPk) || !/^https:\/\//.test(clerkIss))) {
          return Solari.UI.showToast('Enter a valid pk_live_ publishable key and https:// issuer URL for Clerk cutover.');
        }
        var spPayload = {
          title: ((document.getElementById('sp-title') || {}).value || 'Scheduled Production Push').trim(),
          targetSha: ((document.getElementById('sp-sha') || {}).value || '').trim(),
          scheduledForIso: whenRaw ? new Date(whenRaw).toISOString() : new Date().toISOString(),
          waitForZeroAgents: Boolean((document.getElementById('sp-wait-zero') || {}).checked),
          forceAfterIso: forceRaw ? new Date(forceRaw).toISOString() : '',
          clerkCutover: clerkOn ? { enabled: true, publishableKey: clerkPk, expectedIss: clerkIss } : { enabled: false }
        };
        Solari.Store.scheduleProdPush(spPayload).then(function (res) {
          Solari.UI.showToast(res && res.ok ? 'Scheduled Production push saved! Cron will deploy once 0 agents are clocked in.' : ((res && res.error) || 'Could not schedule push.'));
          refreshSecurityAndScheduledPush();
        });
      } else if (e.target && e.target.id === 'form-emp-overview') {
        e.preventDefault();
        var ovEmpId = e.target.dataset.empId;
        var eoWorkflows = Array.prototype.map.call(document.querySelectorAll('input[name="eo-workflows"]:checked'), function (el) { return el.value; });
        var updatedOv = Solari.Store.updateEmployeeOverview(ovEmpId, {
          firstName: document.getElementById('eo-first') ? document.getElementById('eo-first').value : undefined,
          lastName: document.getElementById('eo-last') ? document.getElementById('eo-last').value : undefined,
          email: document.getElementById('eo-email') ? document.getElementById('eo-email').value : undefined,
          employeeId: document.getElementById('eo-empid') ? document.getElementById('eo-empid').value : undefined,
          role: document.getElementById('eo-role') ? document.getElementById('eo-role').value : undefined,
          department: document.getElementById('eo-dept') ? document.getElementById('eo-dept').value : undefined,
          location: document.getElementById('eo-loc') ? document.getElementById('eo-loc').value : undefined,
          country: document.getElementById('eo-country') ? document.getElementById('eo-country').value : undefined,
          approvalCadence: document.getElementById('eo-cadence') ? document.getElementById('eo-cadence').value : undefined,
          manager: document.getElementById('eo-mgr') ? document.getElementById('eo-mgr').value : undefined,
          assignedClient: document.getElementById('eo-client') ? document.getElementById('eo-client').value : undefined,
          wiseAccount: document.getElementById('eo-wise') ? document.getElementById('eo-wise').value : undefined,
          wiseAccountHolder: document.getElementById('eo-wise-holder') ? document.getElementById('eo-wise-holder').value : undefined,
          wisePayoutMode: document.getElementById('eo-wise-mode') ? document.getElementById('eo-wise-mode').value : undefined,
          wiseEmail: document.getElementById('eo-wise-email') ? document.getElementById('eo-wise-email').value : undefined,
          wiseTargetCurrency: document.getElementById('eo-wise-currency') ? document.getElementById('eo-wise-currency').value : undefined,
          wiseBankCode: document.getElementById('eo-wise-bank') ? document.getElementById('eo-wise-bank').value : undefined,
          wiseAccountNumber: document.getElementById('eo-wise-acct-num') ? document.getElementById('eo-wise-acct-num').value : undefined,
          phone: document.getElementById('eo-phone') ? document.getElementById('eo-phone').value : undefined,
          address: document.getElementById('eo-address') ? document.getElementById('eo-address').value : undefined,
          backupIspNote: document.getElementById('eo-backup-isp') ? document.getElementById('eo-backup-isp').value : undefined,
          emergencyContact: document.getElementById('eo-emergency-contact') ? document.getElementById('eo-emergency-contact').value : undefined,
          assignedWorkflows: eoWorkflows
        });
        if (updatedOv) Solari.UI.showToast('Updated Employee Overview, Identity & Workflow Assignments.');
      } else if (e.target && e.target.id === 'form-emp-comp') {
        e.preventDefault();
        var compEmpId = e.target.dataset.empId;
        var ecMonthlyPhp = Number((document.getElementById('ec-monthly-php') || {}).value || 0);
        var ecStipendPhp = Number((document.getElementById('ec-stipend-php') || {}).value || 0);
        var ecCycles = document.getElementById('ec-cycles') ? Number(document.getElementById('ec-cycles').value) : undefined;
        var updatedComp = Solari.Store.updateEmployeeCompensation(compEmpId, {
          payType: 'Salary',
          monthlyCompensation: ecMonthlyPhp,
          internetStipendAmount: ecStipendPhp,
          billingCyclesWorked: ecCycles
        });
        if (updatedComp) Solari.UI.showToast('Saved monthly Salary compensation, stipend & accrual credits.');
      } else if (e.target && e.target.id === 'form-emp-lifecycle') {
        e.preventDefault();
        var lifeEmpId = e.target.dataset.empId;
        var updatedLife = Solari.Store.updateEmployeeLifecycle(lifeEmpId, {
          status: document.getElementById('el-status').value,
          hireDate: document.getElementById('el-hire').value,
          trainingStartDate: (document.getElementById('el-training-start') || {}).value || '',
          activeStartDate: document.getElementById('el-active-start').value,
          resignationDate: (document.getElementById('el-resign-date') || {}).value || '',
          resignationReason: (document.getElementById('el-resign-reason') || {}).value || '',
          suspensionStart: document.getElementById('el-susp-start').value,
          suspensionEnd: document.getElementById('el-susp-end').value,
          suspensionReason: document.getElementById('el-susp-reason').value,
          terminationDate: document.getElementById('el-term-date').value,
          terminationReason: document.getElementById('el-term-reason').value
        });
        if (updatedLife) Solari.UI.showToast('Lifecycle updated (' + updatedLife.status + ' · ' + updatedLife.employeeId + ').');
      } else if (e.target && e.target.id === 'form-leave-policy') {
        e.preventDefault();
        var allowSlBackfile = Boolean(document.getElementById('lp-sick-backfile') && document.getElementById('lp-sick-backfile').checked);
        var ptoNoticeInput = document.getElementById('lp-pto-notice');
        var ptoNoticeVal = ptoNoticeInput ? Number(ptoNoticeInput.value) : 14;
        var lpRes = Solari.Store.setLeavePolicyConfig
          ? Solari.Store.setLeavePolicyConfig({
              allowSickBackfileInCutoff: allowSlBackfile,
              ptoAdvanceNoticeDays: ptoNoticeVal
            })
          : { ok: false, error: 'Leave policy helper unavailable.' };
        if (!lpRes || !lpRes.ok) {
          Solari.UI.showToast((lpRes && lpRes.error) || 'Could not update leave policy.');
          return;
        }
        Solari.UI.renderAll();
        Solari.UI.showToast(
          'Leave Filing Policy saved: Sick Leave cut-off back-filing ' + (allowSlBackfile ? 'ENABLED' : 'DISABLED') +
          ' · PTO notice ' + lpRes.config.ptoAdvanceNoticeDays + ' days.'
        );
      } else if (e.target && e.target.id === 'form-emp-offb-cfg') {
        e.preventDefault();
        var cfgClient = (document.getElementById('offb-cfg-client') || {}).value || e.target.dataset.client || 'iPermit';
        var savedOffbCfg = Solari.Store.setOffboardingConfig(cfgClient.trim(), {
          senderEmail: (document.getElementById('offb-cfg-sender') || {}).value || 'jp@solaristaffing.com',
          recipients: (document.getElementById('offb-cfg-to') || {}).value || '',
          ccEmails: (document.getElementById('offb-cfg-cc') || {}).value || '',
          accounts: (document.getElementById('offb-cfg-accounts') || {}).value || '',
          webhookUrl: (document.getElementById('offb-cfg-webhook') || {}).value || ''
        });
        Solari.UI.showToast('Saved ' + savedOffbCfg.clientName + ' offboarding auto-email config (' + (savedOffbCfg.recipients || []).length + ' recipient(s), ' + (savedOffbCfg.accounts || []).length + ' account(s)).');
        Solari.UI.renderAll();
      } else if (e.target && e.target.id === 'form-emp-offboarding') {
        e.preventDefault();
        var offConfEmpId = e.target.dataset.empId || '';
        var offConfPayload = collectOffboardingFormPayload();
        if (!offConfPayload) return;
        var sendMailCb = document.getElementById('offb-send-email-on-confirm');
        offConfPayload.sendClientEmail = Boolean(sendMailCb && sendMailCb.checked);
        if (!global.confirm('CONFIRM OFFBOARDING?\n\nThis will:\n• Immediately SUSPEND ALL Solari ERP access\n• Set final employment status (' + (/resign/i.test(offConfPayload.reason) ? 'Resigned' : (/terminat|awol/i.test(offConfPayload.reason) ? 'Terminated' : 'Inactive')) + ')\n• Archive all user logs & revoke VPN if active' + (offConfPayload.sendClientEmail ? '\n• Automatically email the client to suspend checked logins' : ''))) {
          return;
        }
        Solari.UI.showToast('Confirming offboarding, suspending ERP access & archiving logs...');
        Solari.Store.confirmEmployeeOffboarding(offConfEmpId, offConfPayload).then(function (res) {
          if (res && res.ok) {
            var emNote = offConfPayload.sendClientEmail
              ? (res.emailResult && res.emailResult.ok ? ' + client email sent!' : (' (client email notice: ' + ((res.emailResult && res.emailResult.error) || 'check config') + ')'))
              : '';
            Solari.UI.showToast('Offboarding confirmed (' + res.status + ') · ERP access suspended & logs archived' + emNote);
            Solari.UI.renderAll();
          } else {
            Solari.UI.showToast((res && res.error) || 'Offboarding confirmation failed.');
          }
        });
      } else if (e.target && e.target.id === 'form-ws-log') {
        e.preventDefault();
        submitMissionControlDisposition('');
      } else if (e.target && e.target.id === 'form-ws-inv') {
        e.preventDefault();
        submitMissionControlDisposition('');
      } else if (e.target && e.target.id === 'form-client-tool') {
        e.preventDefault();
        var editId = e.target.dataset.toolId || '';
        var ctClientEl = document.getElementById('ct-tool-client');
        var ctClientCustomEl = document.getElementById('ct-tool-client-custom');
        var ctWfEl = document.getElementById('ct-tool-workflow');
        var ctWfCustomEl = document.getElementById('ct-tool-workflow-custom');
        var ctNameEl = document.getElementById('ct-tool-name');
        var ctTagEl = document.getElementById('ct-tool-tag');
        var ctUrlEl = document.getElementById('ct-tool-url');
        var ctSopEl = document.getElementById('ct-tool-sop');
        var ctDescEl = document.getElementById('ct-tool-desc');
        var ctUsEl = document.getElementById('ct-tool-us-ip');
        var clientValClean = ctClientEl ? ctClientEl.value : 'iPermit';
        if (clientValClean === '__custom__') {
          clientValClean = (ctClientCustomEl && ctClientCustomEl.value.trim()) || '';
          if (!clientValClean) return Solari.UI.showToast('Please enter a custom client name.');
        }
        var wfNameClean = ctWfEl ? ctWfEl.value.trim() : '';
        if (wfNameClean === '__custom__') {
          wfNameClean = (ctWfCustomEl && ctWfCustomEl.value.trim()) || '';
          if (!wfNameClean) return Solari.UI.showToast('Please enter a custom workflow name.');
        }
        var allProjsCt = Solari.Store.getAllProjects ? Solari.Store.getAllProjects() : [];
        var matchedProjCt = allProjsCt.find(function (p) {
          return p && String(p.name || '').toLowerCase() === wfNameClean.toLowerCase();
        });
        var payloadCt = {
          client: clientValClean || 'iPermit',
          workflow: wfNameClean || 'Shared / Internal',
          workflowId: matchedProjCt ? matchedProjCt.id : (wfNameClean.toLowerCase().indexOf('shared') !== -1 ? 'solari-shared' : ''),
          name: ctNameEl ? ctNameEl.value : '',
          tag: ctTagEl ? ctTagEl.value : 'Portal',
          url: ctUrlEl ? ctUrlEl.value : '',
          sopStep: ctSopEl ? ctSopEl.value : '',
          desc: ctDescEl ? ctDescEl.value : '',
          requiresUsIp: Boolean(ctUsEl && ctUsEl.checked)
        };
        var saveToolRes = editId
          ? Solari.Store.updateClientTool(editId, payloadCt)
          : Solari.Store.addClientTool(payloadCt);
        if (!saveToolRes || !saveToolRes.ok) {
          return Solari.UI.showToast((saveToolRes && saveToolRes.error) || 'Could not save client tool.');
        }
        Solari.UI.closeModal();
        Solari.UI.showToast(editId ? 'Client tool updated.' : 'Client tool added.');
      } else if (e.target && e.target.id === 'form-sop-builder') {
        e.preventDefault();
        var sbId = e.target.dataset.sopId || '';
        var sbWfEl = document.getElementById('sb-workflow');
        var sbWfOpt = sbWfEl && sbWfEl.options && sbWfEl.selectedIndex >= 0 ? sbWfEl.options[sbWfEl.selectedIndex] : null;
        var sbSteps = Array.prototype.map.call(document.querySelectorAll('.sop-step-input'), function (el) { return el.value.trim(); }).filter(Boolean);
        var sbRes = Solari.Store.saveCustomSop ? Solari.Store.saveCustomSop({
          id: sbId,
          title: (document.getElementById('sb-title') || {}).value || '',
          client: (document.getElementById('sb-client') || {}).value || 'iPermit',
          workflowId: sbWfEl ? sbWfEl.value : '',
          workflowName: sbWfOpt ? sbWfOpt.textContent : '',
          sla: (document.getElementById('sb-sla') || {}).value || '',
          contactsNote: (document.getElementById('sb-contacts') || {}).value || '',
          steps: sbSteps
        }) : null;
        if (!sbRes || !sbRes.ok) {
          return Solari.UI.showToast((sbRes && sbRes.error) || 'Could not save SOP.');
        }
        Solari.UI.closeModal();
        Solari.UI.showToast(sbId ? 'Workflow SOP updated.' : 'Published new Workflow SOP.');
      } else if (e.target && e.target.id === 'form-training-resource') {
        e.preventDefault();
        var trId = e.target.dataset.resId || '';
        var trWfEl = document.getElementById('tr-workflow');
        var trWfOpt = trWfEl && trWfEl.options && trWfEl.selectedIndex >= 0 ? trWfEl.options[trWfEl.selectedIndex] : null;
        var trAtts = Solari.Views.ClientTools && Solari.Views.ClientTools.getPendingTrainingAtts
          ? Solari.Views.ClientTools.getPendingTrainingAtts()
          : [];
        var trSave = Solari.Store.saveTrainingResource ? Solari.Store.saveTrainingResource({
          id: trId,
          title: (document.getElementById('tr-title') || {}).value || '',
          kind: (document.getElementById('tr-kind') || {}).value || 'Guide',
          client: (document.getElementById('tr-client') || {}).value || 'iPermit',
          workflowId: trWfEl ? trWfEl.value : '',
          workflowName: trWfOpt ? trWfOpt.textContent : '',
          url: (document.getElementById('tr-url') || {}).value || '',
          description: (document.getElementById('tr-desc') || {}).value || '',
          attachments: trAtts
        }) : null;
        if (!trSave || !trSave.ok) {
          return Solari.UI.showToast((trSave && trSave.error) || 'Could not save training material.');
        }
        Solari.UI.closeModal();
        Solari.UI.showToast(trId ? 'Training material updated.' : 'Training material added.');
      } else if (e.target && e.target.id === 'form-fi-cb-rule') {
        e.preventDefault();
        var cbKind = (document.getElementById('fi-cb-kind') || {}).value || 'city';
        var cbName = (document.getElementById('fi-cb-name') || {}).value || '';
        var cbNotes = (document.getElementById('fi-cb-notes') || {}).value || '';
        var cbRes = Solari.Store.addFiCodebookEntry ? Solari.Store.addFiCodebookEntry(cbKind, cbKind === 'contractor' ? {
          contractor: cbName,
          rule: cbNotes
        } : {
          city: cbName,
          channel: (document.getElementById('fi-cb-channel') || {}).value || 'portal',
          phone: (document.getElementById('fi-cb-phone') || {}).value || '',
          portalUrl: (document.getElementById('fi-cb-portal') || {}).value || '',
          ladderRule: (document.getElementById('fi-cb-ladder') || {}).value || '',
          timeframeInstructions: (document.getElementById('fi-cb-timeframe') || {}).value || '',
          outOfState: Boolean((document.getElementById('fi-cb-vpn') || {}).checked),
          vpnRequired: Boolean((document.getElementById('fi-cb-vpn') || {}).checked),
          notes: cbNotes
        }) : null;
        if (!cbRes || !cbRes.ok) {
          return Solari.UI.showToast((cbRes && cbRes.error) || 'Could not add Codebook rule.');
        }
        Solari.UI.closeModal();
        Solari.UI.renderAll();
        Solari.UI.showToast('Added Codebook rule for ' + cbName + '.');
      } else if (e.target && e.target.id === 'form-cand-hr-notes') {
        e.preventDefault();
        var hrCandId = e.target.dataset.candId || '';
        var hrNotesVal = (document.getElementById('cand-detail-hr-notes') || {}).value || '';
        if (hrCandId && Solari.Store.updateCandidateDetails) {
          Solari.Store.updateCandidateDetails(hrCandId, { recruitmentNotes: hrNotesVal });
          Solari.UI.showToast('Saved HR Recruitment Notes.');
          refreshOpenCandidateDetailsModal(hrCandId);
        }
      } else if (e.target && e.target.id === 'form-fi-bot') {
        e.preventDefault();
        var botInp = document.getElementById('fi-bot-input');
        var qTxt = botInp ? botInp.value.trim() : '';
        if (qTxt && Solari.Views.FiSimulator && Solari.Views.FiSimulator.askAiBot) {
          Solari.Views.FiSimulator.askAiBot(qTxt);
          Solari.UI.renderAll();
        }
      } else if (e.target && e.target.id === 'form-opex-edit') {
        e.preventDefault();
        var opPayload = {
          id: e.target.dataset.opexId || undefined,
          name: (document.getElementById('opx-name') || {}).value || '',
          vendor: (document.getElementById('opx-vendor') || {}).value || '',
          category: (document.getElementById('opx-category') || {}).value || 'Infrastructure',
          techType: (document.getElementById('opx-tech-type') || {}).value || 'Other',
          status: (document.getElementById('opx-status') || {}).value || 'Active',
          purpose: (document.getElementById('opx-purpose') || {}).value || '',
          billingCycle: (document.getElementById('opx-cycle') || {}).value || 'monthly',
          currency: (document.getElementById('opx-currency') || {}).value || 'USD',
          monthlyAmount: (document.getElementById('opx-monthly') || {}).value,
          yearlyAmount: (document.getElementById('opx-yearly') || {}).value,
          billingDay: (document.getElementById('opx-day') || {}).value,
          billingTime: (document.getElementById('opx-time') || {}).value || '09:00',
          billingTimezone: (document.getElementById('opx-tz') || {}).value || 'Asia/Manila',
          nextDueDate: (document.getElementById('opx-next-due') || {}).value || '',
          paymentMethod: (document.getElementById('opx-pay-method') || {}).value || 'Credit / Debit Card',
          paymentAccount: (document.getElementById('opx-pay-account') || {}).value || '',
          billingUrl: (document.getElementById('opx-billing-url') || {}).value || '',
          autoRenew: Boolean(document.getElementById('opx-auto-renew') && document.getElementById('opx-auto-renew').checked),
          notes: (document.getElementById('opx-notes') || {}).value || ''
        };
        var saveOpRes = Solari.Store.saveOpexSubscription
          ? Solari.Store.saveOpexSubscription(opPayload)
          : { ok: false, error: 'OpEx store helper unavailable.' };
        if (!saveOpRes || !saveOpRes.ok) {
          Solari.UI.showToast((saveOpRes && saveOpRes.error) || 'Could not save subscription.');
          return;
        }
        Solari.UI.closeModal();
        Solari.UI.renderAll();
        Solari.UI.showToast((opPayload.id ? 'Updated "' : 'Added "') + saveOpRes.record.name + '".');
      } else if (e.target && e.target.id === 'form-opex-payment') {
        e.preventDefault();
        var pmId = e.target.dataset.opexId;
        var pmMethod = (document.getElementById('opx-pm-method') || {}).value || 'Credit / Debit Card';
        var pmAcct = (document.getElementById('opx-pm-account') || {}).value || '';
        var pmUrl = (document.getElementById('opx-pm-url') || {}).value || '';
        var pmAuto = Boolean(document.getElementById('opx-pm-auto') && document.getElementById('opx-pm-auto').checked);
        var pmRes = Solari.Store.updateOpexPaymentMethod
          ? Solari.Store.updateOpexPaymentMethod(pmId, pmMethod, pmAcct, pmAuto, pmUrl)
          : { ok: false, error: 'OpEx store helper unavailable.' };
        if (!pmRes || !pmRes.ok) {
          Solari.UI.showToast((pmRes && pmRes.error) || 'Could not update payment method.');
          return;
        }
        Solari.UI.closeModal();
        Solari.UI.renderAll();
        Solari.UI.showToast('Payment method & billing link updated.');
      } else if (e.target && e.target.id === 'form-opex-alert-cfg') {
        e.preventDefault();
        var alEnabled = Boolean(document.getElementById('opx-alert-enabled') && document.getElementById('opx-alert-enabled').checked);
        var alDays = Number((document.getElementById('opx-alert-days') || {}).value || 5);
        var alRes = Solari.Store.setOpexAlertConfig
          ? Solari.Store.setOpexAlertConfig({ enabled: alEnabled, daysBeforeDue: alDays })
          : { ok: false, error: 'OpEx alert helper unavailable.' };
        if (!alRes || !alRes.ok) {
          Solari.UI.showToast((alRes && alRes.error) || 'Could not save alert rule.');
          return;
        }
        Solari.UI.renderAll();
        Solari.UI.showToast('Executive billing alert rule saved (' + (alEnabled ? ('Active · ≤ ' + alRes.config.daysBeforeDue + ' days') : 'Paused') + ').');
      } else if (e.target && e.target.id === 'form-emp-chat') {
        e.preventDefault();
        var msgInput = document.getElementById('chat-msg-input');
        if (shouldBlockSubmitForMention(msgInput)) return;
        var msgTxt = msgInput ? msgInput.value : '';
        var ch = e.target.dataset.channel || 'general';
        var toId = e.target.dataset.toId || '';
        if (msgInput && msgTxt.trim()) msgInput.value = '';
        if (msgTxt && Solari.Store.sendChatMessage({ channel: ch, toId: toId, text: msgTxt })) {
          var nextInput = document.getElementById('chat-msg-input');
          if (nextInput) nextInput.focus();
          if (Solari.UI.scrollChatToBottom) Solari.UI.scrollChatToBottom(true);
        }
      } else if (e.target && e.target.id === 'form-chat-thread-reply') {
        e.preventDefault();
        var thInput = document.getElementById('chat-thread-input');
        if (shouldBlockSubmitForMention(thInput)) return;
        var thTxt = thInput ? thInput.value : '';
        var thCh = e.target.dataset.channel || 'general';
        var thParentId = e.target.dataset.parentId || '';
        var thToId = e.target.dataset.toId || '';
        if (thInput && thTxt.trim()) thInput.value = '';
        if (thTxt && thParentId && Solari.Store.sendChatMessage({ channel: thCh, toId: thToId, parentId: thParentId, text: thTxt })) {
          var nextThInput = document.getElementById('chat-thread-input');
          if (nextThInput) nextThInput.focus();
          if (Solari.UI.scrollChatToBottom) Solari.UI.scrollChatToBottom(true);
        }
      } else if (e.target && e.target.id === 'form-create-chat-channel') {
        e.preventDefault();
        var chNameEl = document.getElementById('new-chat-ch-name');
        var chTopicEl = document.getElementById('new-chat-ch-topic');
        var chPrivEl = document.getElementById('new-chat-ch-private');
        var pickedMemberIds = Array.prototype.map.call(
          document.querySelectorAll('input[name="new-ch-member"]:checked'),
          function (el) { return el.value; }
        );
        var createdCh = Solari.Store.createChatChannel({
          name: chNameEl ? chNameEl.value : '',
          topic: chTopicEl ? chTopicEl.value : '',
          isPrivate: Boolean(chPrivEl && chPrivEl.checked),
          leadOnly: false,
          memberIds: pickedMemberIds
        });
        if (createdCh) {
          Solari.Views.Employees.selectChatChannel(createdCh.slug);
          Solari.UI.closeModal();
          Solari.UI.renderAll();
          Solari.UI.showToast('Channel #' + createdCh.name + ' created' + (pickedMemberIds.length ? (' with ' + pickedMemberIds.length + ' member(s).') : '.'));
        }
      } else if (e.target && e.target.id === 'form-rc-config') {
        e.preventDefault();
        var rcEnEl = document.getElementById('rc-enabled');
        var rcUrlEl = document.getElementById('rc-workspace-url');
        var rcPathEl = document.getElementById('rc-default-path');
        var rcCompactEl = document.getElementById('rc-compact-layout');
        var rcHookEl = document.getElementById('rc-sentinel-webhook');
        var rcRes = Solari.Store.setRocketChatConfig
          ? Solari.Store.setRocketChatConfig({
              enabled: Boolean(rcEnEl && rcEnEl.checked),
              workspaceUrl: rcUrlEl ? rcUrlEl.value : '',
              defaultPath: rcPathEl ? rcPathEl.value : 'home',
              compactLayout: Boolean(rcCompactEl && rcCompactEl.checked),
              sentinelWebhookUrl: rcHookEl ? rcHookEl.value : undefined
            })
          : { ok: false, error: 'Rocket.Chat store helper unavailable.' };
        if (!rcRes || !rcRes.ok) {
          Solari.UI.showToast((rcRes && rcRes.error) || 'Invalid Rocket.Chat settings.');
          return;
        }
        Solari.UI.closeModal();
        Solari.UI.renderAll();
        Solari.UI.showToast(
          rcRes.config && rcRes.config.enabled && rcRes.config.workspaceUrl
            ? 'Rocket.Chat workspace activated and synced!'
            : 'Rocket.Chat settings saved.'
        );
      } else if (e.target && e.target.id === 'form-add-channel-members') {
        e.preventDefault();
        var addSlug = e.target.dataset.channel || 'general';
        var selectedIds = Array.prototype.map.call(
          e.target.querySelectorAll('input[name="add-ch-member"]:checked'),
          function (el) { return el.value; }
        );
        if (!selectedIds.length) {
          return Solari.UI.showToast('Select at least one employee to add.');
        }
        var addRes = Solari.Store.addMembersToChannel(addSlug, selectedIds);
        if (addRes && addRes.ok) {
          var modalBodyAdd = document.getElementById('modal-body');
          if (modalBodyAdd) {
            modalBodyAdd.innerHTML = Solari.Views.Employees.renderChannelMembersModalHtml(addSlug, '');
          }
          Solari.UI.showToast('Added ' + addRes.addedCount + ' member(s) to #' + addSlug + '.');
        }
      }
    });

    document.addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'switch-client') {
        var wfSel = document.getElementById('switch-project');
        if (wfSel) {
          if (t.value === 'Solari Management') {
            wfSel.innerHTML = (Solari.Store.getSolariManagementWorkflows ? Solari.Store.getSolariManagementWorkflows() : []).map(function (w) {
              return '<option value="' + w.id + '">' + w.name + ' (Internal)</option>';
            }).join('');
            var swChk = document.getElementById('switch-billable');
            if (swChk) {
              swChk.checked = false;
              swChk.disabled = true;
            }
          } else {
            wfSel.innerHTML = buildWorkflowOptionsHtml(t.value, null, true);
            var firstProj = Solari.Store.getProjectById(wfSel.value);
            var switchChk = document.getElementById('switch-billable');
            if (firstProj && switchChk) {
              switchChk.disabled = false;
              switchChk.checked = !!firstProj.defaultBillable;
            }
          }
        }
      } else if (t.id === 'switch-project') {
        var proj = Solari.Store.getProjectById(t.value);
        var targetChk = document.getElementById('switch-billable');
        if (proj && targetChk) {
          var isMgmtSw = Solari.Store.isSolariManagementWorkflow && Solari.Store.isSolariManagementWorkflow(proj);
          targetChk.disabled = !!isMgmtSw;
          targetChk.checked = isMgmtSw ? false : !!proj.defaultBillable;
        }
      } else if (t.id === 'wfm-sched-workflow') {
        if (Solari.Views.WFM && Solari.Views.WFM.setScheduleWorkflowFilter) Solari.Views.WFM.setScheduleWorkflowFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'wfm-sched-sort') {
        if (Solari.Views.WFM && Solari.Views.WFM.setScheduleSort) Solari.Views.WFM.setScheduleSort(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'wfm-sched-emp') {
        if (t.value) {
          openScheduleDrillDownPopup(t.value);
          t.value = '';
        }
      } else if (t.id === 'wfm-ts-cadence') {
        Solari.Views.WFM.setCadenceFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'wfm-ts-workflow') {
        if (Solari.Views.WFM && Solari.Views.WFM.setWorkflowFilter) Solari.Views.WFM.setWorkflowFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'wfm-ts-custom-start' || t.id === 'wfm-ts-custom-end') {
        var csEl = document.getElementById('wfm-ts-custom-start');
        var ceEl = document.getElementById('wfm-ts-custom-end');
        if (Solari.Views.WFM && Solari.Views.WFM.setCustomRange) {
          Solari.Views.WFM.setCustomRange(csEl ? csEl.value : '', ceEl ? ceEl.value : '');
        }
        Solari.UI.renderAll();
      } else if (t.id === 'app-billable-client' && Solari.Views.Approvals) {
        if (Solari.Views.Approvals.setBillableClient) Solari.Views.Approvals.setBillableClient(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'app-billable-emp' && Solari.Views.Approvals) {
        if (Solari.Views.Approvals.setBillableEmployee) Solari.Views.Approvals.setBillableEmployee(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'app-billable-workflow' && Solari.Views.Approvals) {
        if (Solari.Views.Approvals.setBillableWorkflow) Solari.Views.Approvals.setBillableWorkflow(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'cr-filter-client' && Solari.Views.ClientTools) {
        if (Solari.Views.ClientTools.setCrClient) Solari.Views.ClientTools.setCrClient(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'cr-filter-wf' && Solari.Views.ClientTools) {
        if (Solari.Views.ClientTools.setCrWorkflow) Solari.Views.ClientTools.setCrWorkflow(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'cand-ob-track') {
        var chInp = document.getElementById('cand-ob-channels');
        var chDefaults = {
          'ipermit-final-inspection': '#general, #announcements, #attendance, #ipermit-ops, #finalinspection',
          'ipermit-permitting': '#general, #announcements, #attendance, #ipermit-ops, #permitting',
          'ipermit-invoicing': '#general, #announcements, #attendance, #ipermit-ops, #invoicing',
          'ipermit-mailing': '#general, #announcements, #attendance, #ipermit-ops, #mailing',
          'ipermit-supervisor': '#general, #announcements, #attendance, #ipermit-ops, #leaders',
          'ipermit-general': '#general, #announcements, #attendance, #ipermit-ops',
          'solari-general': '#general, #announcements, #attendance'
        };
        if (chInp && chDefaults[t.value]) chInp.value = chDefaults[t.value];
      } else if (t.id === 'ct-tool-client' || t.id === 'ct-tool-workflow') {
        var ctCustomInput = document.getElementById(t.id + '-custom');
        if (ctCustomInput) {
          var isCustomOpt = t.value === '__custom__';
          ctCustomInput.style.display = isCustomOpt ? 'block' : 'none';
          ctCustomInput.required = isCustomOpt;
          if (isCustomOpt) ctCustomInput.focus();
        }
      } else if ((t.id === 'app-billable-cutoff' || t.id === 'app-billable-cadence') && Solari.Views.Approvals) {
        if (Solari.Views.Approvals.setBillableCutoff) Solari.Views.Approvals.setBillableCutoff(t.value);
        else Solari.Views.Approvals.setBillableCadence(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'app-billable-filter' && Solari.Views.Approvals) {
        Solari.Views.Approvals.setBillableFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'app-leave-filter' && Solari.Views.Approvals) {
        Solari.Views.Approvals.setLeaveFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'app-dispute-filter' && Solari.Views.Approvals) {
        Solari.Views.Approvals.setDisputeFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'pr-cutoff-select' && Solari.Views.Payroll) {
        Solari.Views.Payroll.setCutoff(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'pr-client-filter' && Solari.Views.Payroll) {
        Solari.Views.Payroll.setClient(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'pr-workflow-filter' && Solari.Views.Payroll) {
        Solari.Views.Payroll.setWorkflow(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'pr-user-filter' && Solari.Views.Payroll) {
        Solari.Views.Payroll.setEmployee(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'pr-approval-filter' && Solari.Views.Payroll) {
        Solari.Views.Payroll.setApprovalFilter(t.value);
        Solari.UI.renderAll();
      } else if ((t.id === 'ps-emp-select' || t.id === 'ps-cutoff-select' || t.id === 'ps-basis-select') && Solari.Views.Payroll) {
        var pe = document.getElementById('ps-emp-select');
        var pc = document.getElementById('ps-cutoff-select');
        var pb = document.getElementById('ps-basis-select');
        Solari.Views.Payroll.setPayslipSelector(Solari.Store.getState(), pe ? pe.value : undefined, pc ? pc.value : undefined, pb ? pb.value : undefined);
        Solari.UI.renderAll();
      } else if (t.dataset && t.dataset.psField && Solari.Views.Payroll) {
        Solari.Views.Payroll.updatePayslipField(t.dataset.psField, t.value);
      } else if (t.id === 'wfm-ts-period') {
        Solari.Views.WFM.setPayPeriod(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'wfm-ts-status') {
        Solari.Views.WFM.setStatusFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'wfm-ts-emp') {
        Solari.Views.WFM.setEmployeeFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.classList && t.classList.contains('ws-inv-row-status')) {
        if (!(Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp())) {
          Solari.UI.renderAll();
          return Solari.UI.showToast('Only Supervisor, QA, or above can edit invoice status directly.');
        }
        Solari.Store.updateInvoicingRecord(t.dataset.invId, { status: t.value });
        Solari.UI.showToast('Updated invoice status to ' + t.value + '.');
      } else if (t.id === 'ws-inv-filter-status') {
        Solari.Views.Workspace.setInvStatus(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'ws-inv-filter-date') {
        Solari.Views.Workspace.setInvDate(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'ws-inv-filter-fees') {
        Solari.Views.Workspace.setInvFeesOnly(t.checked);
        Solari.UI.renderAll();
      } else if (t.id === 'ws-inv-filter-review') {
        Solari.Views.Workspace.setInvReviewOnly(t.checked);
        Solari.UI.renderAll();
      } else if (t.id === 'ws-inv-lock-company') {
        Solari.Views.Workspace.setLockCompany(t.checked, (document.getElementById('ws-inv-company') || {}).value || '');
      } else if (t.id === 'ws-mc-lock-muni') {
        Solari.Views.Workspace.setLockMuni(t.checked, (document.getElementById('ws-muni') || {}).value || '');
      } else if (t.id === 'ws-mc-right-mode') {
        Solari.Views.Workspace.setRightMode(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'ws-inv-csv-file' && t.files && t.files[0]) {
        var csvFile = t.files[0];
        var reader = new FileReader();
        reader.onload = function (ev) {
          var raw = String((ev && ev.target && ev.target.result) || '');
          var lines = raw.split(/\r?\n/).filter(function (l) { return l.replace(/,/g, '').trim(); });
          if (lines.length < 2) return Solari.UI.showToast('No valid data rows found in CSV.');
          var parseLine = function (ln) {
            var arr = [], cur = '', inQ = false;
            for (var i = 0; i < ln.length; i++) {
              var ch = ln[i];
              if (ch === '"') {
                if (inQ && ln[i + 1] === '"') { cur += '"'; i++; }
                else inQ = !inQ;
              } else if (ch === ',' && !inQ) { arr.push(cur.trim()); cur = ''; }
              else cur += ch;
            }
            arr.push(cur.trim());
            return arr;
          };
          var hdr = parseLine(lines[0]).map(function (h) { return h.toLowerCase(); });
          var idxJob = hdr.findIndex(function (h) { return h.indexOf('job') !== -1; });
          var idxDate = hdr.findIndex(function (h) { return h.indexOf('date') !== -1; });
          var idxComp = hdr.findIndex(function (h) { return h.indexOf('company') !== -1; });
          var idxInv = hdr.findIndex(function (h) { return h.indexOf('invoice') !== -1; });
          var idxStat = hdr.findIndex(function (h) { return h.indexOf('status') !== -1; });
          var idxNotes = hdr.findIndex(function (h) { return h.indexOf('note') !== -1; });
          var mapped = lines.slice(1).map(function (ln) {
            var c = parseLine(ln);
            return {
              jobId: c[idxJob >= 0 ? idxJob : 0] || '',
              date: c[idxDate >= 0 ? idxDate : 1] || '12/3/2026',
              company: c[idxComp >= 0 ? idxComp : 2] || '',
              qbInvoiceNumber: c[idxInv >= 0 ? idxInv : 3] || '',
              status: c[idxStat >= 0 ? idxStat : 4] || '',
              notes: c[idxNotes >= 0 ? idxNotes : 5] || ''
            };
          });
          var impRes = Solari.Store.importInvoicingCsvRows(mapped);
          Solari.UI.showToast('Imported ' + (impRes ? impRes.added : 0) + ' new invoicing row(s). Total: ' + (impRes ? impRes.total : 0));
        };
        reader.readAsText(csvFile);
      } else if (t.dataset && t.dataset.arsGate && Solari.Views.ArsOutbound) {
        Solari.Views.ArsOutbound.setGate(t.dataset.arsGate, t.checked);
        Solari.UI.renderAll();
      } else if (t.dataset && t.dataset.arsChk && Solari.Views.ArsOutbound) {
        Solari.Views.ArsOutbound.setChecklistFlag(t.dataset.arsChk, t.checked);
        Solari.UI.renderAll();
      } else if (t.id === 'ars-sched-date' && Solari.Views.ArsOutbound) {
        Solari.Views.ArsOutbound.setField('scheduledDate', t.value);
        if (t.value) Solari.Views.ArsOutbound.setChecklistFlag('portalDate', true);
        Solari.UI.renderAll();
      } else if (t.id === 'ars-confirm-chan' && Solari.Views.ArsOutbound) {
        Solari.Views.ArsOutbound.setField('confirmChannel', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'ars-qr-file-input' && t.files && t.files[0] && Solari.Views.ArsOutbound && Solari.ArsOutbound) {
        var qrFile = t.files[0];
        Solari.Views.ArsOutbound.setQrState({ decoding: true, statusMsg: 'Decoding uploaded image…' });
        Solari.UI.renderAll();
        Solari.ArsOutbound.decodeQrFromImageSource(qrFile).then(function (qrRes) {
          if (qrRes && qrRes.ok) {
            Solari.Views.ArsOutbound.setQrState({ decoding: false, lastValue: qrRes.value, engine: qrRes.engine, statusMsg: '✓ Decoded QR code successfully!' });
            Solari.UI.showToast('Decoded QR URL: ' + qrRes.value);
          } else {
            Solari.Views.ArsOutbound.setQrState({ decoding: false, statusMsg: (qrRes && qrRes.error) || 'No QR detected.' });
          }
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ars-batch-file-input' && t.files && t.files[0] && Solari.Views.ArsOutbound && Solari.ArsOutbound && Solari.ArsOutbound.parseIppBatchFile) {
        if (!Solari.Store.isSupervisorOrUp || !Solari.Store.isSupervisorOrUp()) {
          Solari.UI.showToast('Only Supervisors and above can import IPP batches.');
          return;
        }
        var ippFile = t.files[0];
        Solari.ArsOutbound.parseIppBatchFile(ippFile).then(function (parsedFileRes) {
          Solari.Views.ArsOutbound.setBatchState('', parsedFileRes, ippFile.name);
          Solari.UI.openModal('Supervisor — Import IPP Batch (.xlsx / .csv / Paste)', Solari.Views.ArsOutbound.renderBatchImportModalHtml(), { wide: true });
          Solari.UI.showToast('Parsed ' + parsedFileRes.rows.length + ' row(s) from ' + ippFile.name + ' (Header Row ' + (parsedFileRes.headerRowIndex >= 0 ? (parsedFileRes.headerRowIndex + 1) : 'fallback') + ').');
        }).catch(function (err) {
          Solari.UI.showToast((err && err.message) || 'Could not parse uploaded file.');
        });
      } else if (t.id === 'ws-fi-subworkflow' && Solari.Views.Workspace && Solari.Views.Workspace.setFiSubWorkflow) {
        Solari.Views.Workspace.setFiSubWorkflow(t.value);
        if (t.value === 'outbound' && Solari.Store && Solari.Store.recordArsWorkspaceAccess) Solari.Store.recordArsWorkspaceAccess();
        if (t.value === 'outbound' && Solari.Views.Workspace.fetchLiveFiAirtable && Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()) {
          Solari.Views.Workspace.fetchLiveFiAirtable(false, { silent: true });
        }
        Solari.UI.renderAll();
      } else if (t.id === 'ws-fi-ob-city' && Solari.Views.Workspace && Solari.Views.Workspace.setFiObCity) {
        Solari.Views.Workspace.setFiObCity(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'ws-fi-ob-status' && Solari.Views.Workspace && Solari.Views.Workspace.setFiObStatus) {
        Solari.Views.Workspace.setFiObStatus(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'ws-fi-ob-csv-file' && t.files && t.files[0]) {
        var obCsvFile = t.files[0];
        var obReader = new FileReader();
        obReader.onload = function (ev) {
          var rawOb = String((ev && ev.target && ev.target.result) || '');
          var parsedRows = Solari.Views.Workspace && Solari.Views.Workspace.parseArsCsvText ? Solari.Views.Workspace.parseArsCsvText(rawOb) : [];
          var obImp = Solari.Store.importFiOutboundRows ? Solari.Store.importFiOutboundRows(parsedRows) : null;
          Solari.UI.renderAll();
          if (obImp && obImp.ok) {
            Solari.UI.showToast('Imported ' + obImp.added + ' CA 0-call job(s) · Skipped: ' + obImp.skippedNonZero + ' non-zero calls, ' + obImp.skippedNonCa + ' non-CA, ' + obImp.skippedNoCity + ' blank city, ' + obImp.skippedDup + ' dup.');
          } else {
            Solari.UI.showToast('Could not import Outbound CSV.');
          }
        };
        obReader.readAsText(obCsvFile);
      } else if (t.id === 'ws-fi-cb-csv-file' && t.files && t.files[0]) {
        var cbCsvFile = t.files[0];
        var cbReader = new FileReader();
        cbReader.onload = function (ev) {
          var rawCb = String((ev && ev.target && ev.target.result) || '');
          var parsedCb = Solari.Views.Workspace && Solari.Views.Workspace.parseArsCsvText ? Solari.Views.Workspace.parseArsCsvText(rawCb) : [];
          var cbImp = Solari.Store.importFiCodebookCsv ? Solari.Store.importFiCodebookCsv(parsedCb) : null;
          Solari.UI.renderAll();
          if (cbImp && cbImp.ok) {
            Solari.UI.showToast('Imported ' + cbImp.added + ' Airtable Codebook rule(s).');
          } else {
            Solari.UI.showToast((cbImp && cbImp.error) || 'Could not import Codebook CSV.');
          }
        };
        cbReader.readAsText(cbCsvFile);
      } else if (t.id === 'ws-fi-ledger-filter' && Solari.Views.Workspace && Solari.Views.Workspace.setFiLedgerFilter) {
        Solari.Views.Workspace.setFiLedgerFilter(t.value);
        if (document.getElementById('ws-fi-ledger-modal-root') && Solari.Views.Workspace.renderFinalInspectionLedgerModal) {
          var mbSelFlt = document.getElementById('modal-body');
          if (mbSelFlt) mbSelFlt.innerHTML = Solari.Views.Workspace.renderFinalInspectionLedgerModal(Solari.Store.getState());
        } else {
          Solari.UI.renderAll();
        }
      } else if (t.id === 'ws-fi-at-state-filter' && Solari.Views.Workspace && Solari.Views.Workspace.setFiAtStateFilter) {
        Solari.Views.Workspace.setFiAtStateFilter(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'ws-fi-at-base-sel' && Solari.Views.Workspace && Solari.Views.Workspace.setFiAtExplorerState) {
        Solari.Views.Workspace.setFiAtExplorerState({ fiAtExplorerBaseId: t.value, fiAtExplorerTables: [], fiAtExplorerTableId: '', fiAtExplorerRecords: [] });
        Solari.UI.renderAll();
        loadFiAirtableExplorerTables(t.value);
      } else if (t.id === 'ws-fi-at-table-sel' && Solari.Views.Workspace && Solari.Views.Workspace.setFiAtExplorerState) {
        var expStTbl = Solari.Views.Workspace.getFiAtExplorerState ? Solari.Views.Workspace.getFiAtExplorerState() : {};
        Solari.Views.Workspace.setFiAtExplorerState({ fiAtExplorerTableId: t.value });
        loadFiAirtableExplorerRecords(expStTbl.baseId, t.value, expStTbl.search || '');
      } else if (t.id === 'ws-pa-site-file' && t.files && t.files[0]) {
        var paImgFile = t.files[0];
        var paImgReader = new FileReader();
        paImgReader.onload = function (ev) {
          var dUrlPa = String((ev && ev.target && ev.target.result) || '');
          var pIm = new Image();
          pIm.onload = function () {
            Solari.Views.Workspace.setPaDraftState({
              siteImageDataUrl: dUrlPa,
              siteImageMeta: { label: paImgFile.name || 'Uploaded Photo', width: pIm.naturalWidth, height: pIm.naturalHeight }
            });
            Solari.UI.renderAll();
            Solari.UI.showToast('Imported "' + paImgFile.name + '" — click Done Import to generate Site Plan.');
          };
          pIm.src = dUrlPa;
        };
        paImgReader.readAsDataURL(paImgFile);
        t.value = '';
      } else if (t.id === 'ws-pa-pdf-file' && t.files && t.files[0]) {
        var paPdfFile = t.files[0];
        var paPdfReader = new FileReader();
        paPdfReader.onload = function (ev) {
          var buf = ev && ev.target && ev.target.result;
          if (buf && Solari.PermitTools && Solari.PermitTools.openPdfEditorModal) {
            Solari.PermitTools.openPdfEditorModal({ bytes: new Uint8Array(buf), fileName: paPdfFile.name });
          }
        };
        paPdfReader.readAsArrayBuffer(paPdfFile);
        t.value = '';
      } else if (t.id === 'ws-pa-propmap-file' && t.files && t.files[0]) {
        var pmFile = t.files[0];
        var pmReader = new FileReader();
        pmReader.onload = function (ev) {
          var pmUrl = String((ev && ev.target && ev.target.result) || '');
          var pmIm = new Image();
          pmIm.onload = function () {
            Solari.Views.Workspace.setPaDraftState({
              propertyMapDataUrl: pmUrl,
              propertyMapMeta: { label: pmFile.name || 'Property Map', width: pmIm.naturalWidth, height: pmIm.naturalHeight }
            });
            Solari.UI.renderAll();
            Solari.UI.showToast('Loaded Contractor Property Map "' + pmFile.name + '".');
          };
          pmIm.src = pmUrl;
        };
        pmReader.readAsDataURL(pmFile);
        t.value = '';
      } else if (t.id === 'ws-pa-job-type') {
        if (Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) {
          Solari.Views.Workspace.setPaDraftState({ jobType: t.value });
        }
      } else if (t.id === 'ws-pa-bldg-type') {
        if (Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) {
          Solari.Views.Workspace.setPaDraftState({ buildingType: t.value });
        }
      } else if (t.id === 'ws-pa-status') {
        if (Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) {
          Solari.Views.Workspace.setPaDraftState({ status: t.value });
        }
      } else if (t.id === 'ws-fi-tpl-select') {
        if (Solari.Views.Workspace && Solari.Views.Workspace.setFiDraftState) {
          Solari.Views.Workspace.setFiDraftState({ summaryTemplate: t.value, summaryNotesEdited: false });
        }
        refreshFiSummaryTemplate(true);
      } else if (t.id === 'ws-fi-job-source' || t.id === 'ws-fi-insp-type' || t.id === 'ws-fi-sched-channel' || t.id === 'ws-fi-confirmation' || t.id === 'ws-fi-followup-date' || t.id === 'ws-fi-backup-date' || t.id === 'ws-fi-pref-date' || t.id === 'ws-fi-ladder' || t.id === 'ws-fi-permit-status' || t.id === 'ws-fi-disposition' || t.id === 'ws-fi-inspector-req') {
        syncFiDraftStateFromDom();
        if (t.id !== 'ws-fi-disposition' && t.id !== 'ws-fi-inspector-req') {
          refreshFiSummaryTemplate(false);
        }
        if (t.id === 'ws-fi-inspector-req') {
          if (Solari.Views.Workspace && Solari.Views.Workspace.setFiInspectorSynced) {
            Solari.Views.Workspace.setFiInspectorSynced(Date.now());
          }
          var inspEditId = (Solari.Views.Workspace && Solari.Views.Workspace.getFiEditingLogId) ? Solari.Views.Workspace.getFiEditingLogId() : '';
          if (inspEditId && Solari.Store && Solari.Store.updateWorkspaceLog) {
            Solari.Store.updateWorkspaceLog(inspEditId, { inspectorRequired: t.value });
          } else if (Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled() && Solari.Store.pushStateToCloud) {
            Solari.Store.pushStateToCloud();
          }
          if (Solari.Views.Workspace && Solari.Views.Workspace.fetchLiveFiAirtable && Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()) {
            Solari.Views.Workspace.fetchLiveFiAirtable(true, { silent: false });
          } else {
            Solari.UI.renderAll();
          }
          Solari.UI.showToast('Inspector Required ("' + t.value + '") synced automatically.');
        }
        if (t.id === 'ws-fi-disposition') {
          var dispCat = (Solari.Fi02Data && Array.isArray(Solari.Fi02Data.FI_DISPOSITIONS)) ? Solari.Fi02Data.FI_DISPOSITIONS : [];
          var pickedD = dispCat.find(function (d) { return d && d.value === t.value; });
          var fuDateEl = document.getElementById('ws-fi-followup-date');
          if (pickedD && pickedD.triggersFollowUp && fuDateEl && !fuDateEl.value && Solari.Time && Solari.Time.shiftDateKey) {
            var basePt = Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles');
            fuDateEl.value = Solari.Time.shiftDateKey(basePt, Number(pickedD.defaultFollowUpDays) || 2);
            syncFiDraftStateFromDom();
          }
          if (t.value === 'Future Date') {
            var tplSel = document.getElementById('ws-fi-tpl-select');
            if (tplSel && tplSel.value !== 'future-date') {
              tplSel.value = 'future-date';
              if (Solari.Views.Workspace && Solari.Views.Workspace.setFiDraftState) {
                Solari.Views.Workspace.setFiDraftState({ summaryTemplate: 'future-date' });
              }
            }
            refreshFiSummaryTemplate(false);
          }
          updateFiLiveIndicators();
        }
        updateFiLiveIndicators();
      } else if (t.id === 'rep-date' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('date', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-company' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('company', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-status' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('status', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-agent' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('agent', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-client-sel' && Solari.Views.Reporting) {
        Solari.Views.Reporting.selectClient(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-wf-sel' && Solari.Views.Reporting) {
        Solari.Views.Reporting.selectWorkflow(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-date-basis' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('dateBasis', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-shift-window' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('shiftWindow', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-custom-start' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('customStart', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-custom-end' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('customEnd', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-pivot-date' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('pivotDate', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-pivot-company' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('pivotCompany', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-pivot-flag' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('pivotFlag', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-pivot-dim' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('pivotDim', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-matrix-dim' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('matrixDim', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-hide-inactive-hrs' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('hideInactiveHours', t.checked);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-exclude-outliers' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('excludeOutliers', t.checked);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-client-safe' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('clientSafeMode', t.checked);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-fi-status' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('fiStatusFilter', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-fi-channel' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('fiChannelFilter', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-fi-source' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('fiSourceFilter', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-log-status' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('logStatus', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'rep-select-all-tx' && Solari.Views.Reporting) {
        var pageBoxes = document.querySelectorAll('.rep-select-tx-cb');
        var idsOnPage = [];
        for (var pbIdx = 0; pbIdx < pageBoxes.length; pbIdx++) {
          if (pageBoxes[pbIdx].dataset && pageBoxes[pbIdx].dataset.txId) {
            idsOnPage.push(pageBoxes[pbIdx].dataset.txId);
          }
        }
        if (Solari.Views.Reporting.setSelectTxIds) {
          Solari.Views.Reporting.setSelectTxIds(idsOnPage, Boolean(t.checked));
        }
        Solari.UI.renderAll();
      } else if (t.classList && t.classList.contains('rep-select-tx-cb') && Solari.Views.Reporting) {
        if (Solari.Views.Reporting.toggleSelectTx && t.dataset && t.dataset.txId) {
          Solari.Views.Reporting.toggleSelectTx(t.dataset.txId, Boolean(t.checked));
        }
        Solari.UI.renderAll();
      } else if (t.id === 'rep-biz-sort' && Solari.Views.Reporting) {
        Solari.Views.Reporting.setFilter('bizSort', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'emp-dir-status') {
        if (Solari.Views.Employees && Solari.Views.Employees.setStatusFilter) {
          Solari.Views.Employees.setStatusFilter(t.value || 'Active');
          Solari.UI.renderAll();
        }
      } else if (t.id === 'dash-hc-client' && Solari.Views.Dashboards && Solari.Views.Dashboards.setHcFilter) {
        Solari.Views.Dashboards.setHcFilter('client', t.value); Solari.UI.renderAll();
      } else if (t.id === 'dash-hc-workflow' && Solari.Views.Dashboards && Solari.Views.Dashboards.setHcFilter) {
        Solari.Views.Dashboards.setHcFilter('workflow', t.value); Solari.UI.renderAll();
      } else if (t.id === 'dash-hc-dept' && Solari.Views.Dashboards && Solari.Views.Dashboards.setHcFilter) {
        Solari.Views.Dashboards.setHcFilter('dept', t.value); Solari.UI.renderAll();
      } else if (t.id === 'dash-hc-emp' && Solari.Views.Dashboards && Solari.Views.Dashboards.setHcFilter) {
        Solari.Views.Dashboards.setHcFilter('emp', t.value); Solari.UI.renderAll();
      } else if (t.id === 'dash-abs-period' && Solari.Views.Dashboards) {
        Solari.Views.Dashboards.setAbsFilter('period', t.value); Solari.UI.renderAll();
      } else if (t.id === 'dash-abs-client' && Solari.Views.Dashboards) {
        Solari.Views.Dashboards.setAbsFilter('client', t.value); Solari.UI.renderAll();
      } else if (t.id === 'dash-abs-workflow' && Solari.Views.Dashboards) {
        Solari.Views.Dashboards.setAbsFilter('workflow', t.value); Solari.UI.renderAll();
      } else if (t.id === 'dash-abs-dept' && Solari.Views.Dashboards) {
        Solari.Views.Dashboards.setAbsFilter('dept', t.value); Solari.UI.renderAll();
      } else if (t.id === 'dash-abs-emp' && Solari.Views.Dashboards) {
        Solari.Views.Dashboards.setAbsFilter('emp', t.value); Solari.UI.renderAll();
      } else if (t.id === 'emp-dir-active') {
        Solari.Views.Employees.setShowActiveOnly(t.checked);
        Solari.UI.renderAll();
      } else if (t.id === 'emp-dir-employee') {
        if (Solari.Views.Employees && Solari.Views.Employees.setDirDropdownFilter) {
          Solari.Views.Employees.setDirDropdownFilter('employee', t.value || 'All');
          Solari.UI.renderAll();
        }
      } else if (t.id === 'emp-dir-dept') {
        if (Solari.Views.Employees && Solari.Views.Employees.setDirDropdownFilter) {
          Solari.Views.Employees.setDirDropdownFilter('dept', t.value || 'All');
          Solari.UI.renderAll();
        }
      } else if (t.id === 'emp-dir-workflow') {
        if (Solari.Views.Employees && Solari.Views.Employees.setDirDropdownFilter) {
          Solari.Views.Employees.setDirDropdownFilter('workflow', t.value || 'All');
          Solari.UI.renderAll();
        }
      } else if (t.id === 'emp-dir-manager') {
        if (Solari.Views.Employees && Solari.Views.Employees.setDirDropdownFilter) {
          Solari.Views.Employees.setDirDropdownFilter('manager', t.value || 'All');
          Solari.UI.renderAll();
        }
      } else if (t.id === 'emp-dir-client') {
        if (Solari.Views.Employees && Solari.Views.Employees.setClientFilter) {
          Solari.Views.Employees.setClientFilter(t.value || 'All');
          Solari.UI.renderAll();
        }
      } else if (t.id === 'emp-dir-asof') {
        Solari.Views.Employees.setAsOfDate(t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'bill-filter-client') {
        Solari.Views.Clients.setBillFilter('billClient', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'bill-filter-project') {
        Solari.Views.Clients.setBillFilter('billProject', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'bill-filter-emp') {
        Solari.Views.Clients.setBillFilter('billEmp', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'bill-filter-range') {
        Solari.Views.Clients.setBillFilter('billRange', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'bill-invoice-month') {
        Solari.Views.Clients.setBillFilter('billMonth', t.value);
        Solari.UI.renderAll();
      } else if (t.id === 'opex-filter-cycle') {
        if (Solari.Views.OpEx) { Solari.Views.OpEx.setFilter('cycleFilter', t.value || 'All'); Solari.UI.renderAll(); }
      } else if (t.id === 'opex-filter-tech') {
        if (Solari.Views.OpEx) { Solari.Views.OpEx.setFilter('techTypeFilter', t.value || 'All'); Solari.UI.renderAll(); }
      } else if (t.id === 'opex-sort') {
        if (Solari.Views.OpEx) { Solari.Views.OpEx.setFilter('sortBy', t.value || 'due_asc'); Solari.UI.renderAll(); }
      } else if (t.id === 'opex-filter-due') {
        if (Solari.Views.OpEx) { Solari.Views.OpEx.setFilter('dueFilter', t.value || 'All'); Solari.UI.renderAll(); }
      } else if (t.id === 'opex-filter-pay') {
        if (Solari.Views.OpEx) { Solari.Views.OpEx.setFilter('paymentFilter', t.value || 'All'); Solari.UI.renderAll(); }
      } else if (t.id === 'opex-search') {
        if (Solari.Views.OpEx) { Solari.Views.OpEx.setFilter('search', t.value || ''); Solari.UI.renderAll(); }
      } else if (t.id === 'bill-invoice-client') {
        Solari.Views.Clients.setBillFilter('billInvoiceClient', t.value);
        Solari.UI.renderAll();
      } else if (t.dataset && t.dataset.action === 'bill-archive-status') {
        var arcStRes = Solari.Store.updateArchivedInvoiceStatus(t.dataset.archiveId, t.value);
        Solari.UI.showToast(arcStRes.ok ? ('Invoice status updated to ' + t.value + '.') : arcStRes.error);
      } else if (t.dataset && t.dataset.action === 'live-set-status') {
        var liveRes = Solari.Store.setEmployeeLiveStatus(t.dataset.empId, t.value);
        try { t.blur(); } catch (e) {}
        Solari.UI.showToast(liveRes && liveRes.ok ? ('Live status updated: ' + liveRes.status) : ((liveRes && liveRes.error) || 'Could not update status.'));
        if (!liveRes || !liveRes.ok) Solari.UI.renderAll();
      } else if (t.dataset && t.dataset.action === 'ats-set-req-status') {
        var updReqSt = Solari.Store.updateRequisition(t.dataset.reqId, { status: t.value });
        Solari.UI.showToast(updReqSt ? ('Requisition "' + updReqSt.title + '" categorized as ' + updReqSt.status + '.') : 'Could not update requisition status.');
        Solari.UI.renderAll();
        refreshOpenReqDetailsModal(t.dataset.reqId);
      } else if (t.dataset && t.dataset.action === 'ats-move-stage') {
        var mvRes = Solari.Store.moveCandidateStage(t.dataset.candId, t.value);
        if (mvRes && mvRes.ok === false) {
          Solari.UI.renderAll();
          if (mvRes.reason === 'contract_required') {
            Solari.UI.showToast(mvRes.error);
            openContractModal(t.dataset.candId, { targetStage: 'Offer' });
          } else {
            Solari.UI.showToast(mvRes.error);
            refreshOpenCandidateDetailsModal(t.dataset.candId);
          }
        } else if (t.value === 'Interview') {
          var mvCand = (Solari.Store.getState().candidates || []).find(function (c) { return c && c.id === t.dataset.candId; });
          var mvAi = mvCand && mvCand.aiInterview ? mvCand.aiInterview : null;
          var mvExpMs = mvAi ? (mvAi.expiresAt ? Date.parse(mvAi.expiresAt) : ((Date.parse(mvAi.invitedAt || '') || 0) + 24 * 60 * 60 * 1000)) : 0;
          var mvNeedsAiLink = Boolean(mvCand && (!mvAi || !mvAi.inviteUrl || mvAi.status === 'expired' || ((mvAi.status === 'invited' || mvAi.status === 'in_progress') && mvExpMs && Date.now() > mvExpMs)));
          if (mvNeedsAiLink) {
            Solari.UI.showToast('🔔 Moved ' + (mvCand.name || 'applicant') + ' to Interview — action needed: send AI Interview link (1 try · 24h expiry).');
            openInterviewStageAiPromptModal(t.dataset.candId, { triggeredByMove: true });
          } else {
            Solari.UI.showToast('Moved to Interview (Exam attachment is optional).');
            refreshOpenCandidateDetailsModal(t.dataset.candId);
          }
        } else if (t.value === 'Hired') {
          var detailModalBeforeHired = document.querySelector('#modal-backdrop [data-ats-detail-modal-cand-id]');
          if (detailModalBeforeHired) Solari.UI.closeModal();
          handleAutoOnboardHiredCandidate(t.dataset.candId, mvRes && mvRes.autoCreatedEmployee);
        } else if (t.value === 'Onboarding') {
          var obMoveCand = (Solari.Store.getState().candidates || []).find(function (c) { return c && c.id === t.dataset.candId; });
          if (obMoveCand && (!obMoveCand.aiOnboarding || !obMoveCand.aiOnboarding.sessionId) && Solari.Store.startCandidateOnboarding) {
            Solari.Store.startCandidateOnboarding(t.dataset.candId).then(function (obR) {
              Solari.UI.showToast(obR && obR.ok ? ('Moved to Onboarding!' + (obR.emailSent ? ' Invite emailed.' : ' Link ready in Details.')) : 'Moved to Onboarding.');
              refreshOpenCandidateDetailsModal(t.dataset.candId);
            });
          } else {
            Solari.UI.showToast('Candidate moved to Onboarding.');
            refreshOpenCandidateDetailsModal(t.dataset.candId);
          }
        } else {
          Solari.UI.showToast('Candidate stage updated to ' + t.value);
          refreshOpenCandidateDetailsModal(t.dataset.candId);
        }
      } else if (t.dataset && t.dataset.action === 'ats-set-applicant-status') {
        var asRes = Solari.Store.setCandidateApplicantStatus
          ? Solari.Store.setCandidateApplicantStatus(t.dataset.candId, t.value)
          : { ok: false, error: 'Status update helper unavailable.' };
        Solari.UI.showToast(asRes && asRes.ok ? ('Applicant status set to ' + asRes.applicantStatus + '.') : ((asRes && asRes.error) || 'Could not update status.'));
        refreshOpenCandidateDetailsModal(t.dataset.candId);
      } else if (t.dataset && t.dataset.action === 'crm-select-stage') {
        Solari.Store.moveCrmDealStage(t.dataset.dealId, t.value);
        Solari.UI.showToast('Deal moved to ' + t.value);
      } else if (t.id === 'chk-auto-notify' || t.id === 'input-digest-time') {
        var chk = document.getElementById('chk-auto-notify');
        var timeEl = document.getElementById('input-digest-time');
        Solari.Store.updateNotificationSettings(chk ? chk.checked : true, timeEl ? timeEl.value : '08:30');
      } else if (t.dataset && t.dataset.action === 'am-toggle-role') {
        var roleRes = Solari.Store.toggleUserRole(t.dataset.empId, t.dataset.roleId);
        if (!roleRes.ok) {
          Solari.UI.showToast(roleRes.error);
          Solari.UI.renderAll();
        } else {
          Solari.UI.showToast('Updated roles: ' + roleRes.roles.join(', '));
        }
      } else if (t.dataset && t.dataset.action === 'am-toggle-perm') {
        var permRes = Solari.Store.toggleRolePermission(t.dataset.roleId, t.dataset.perm);
        if (!permRes.ok) {
          Solari.UI.showToast(permRes.error);
          Solari.UI.renderAll();
        } else {
          Solari.UI.showToast('Updated permissions for ' + t.dataset.roleId + '.');
        }
      } else if (t.id === 'am-show-revoked') {
        Solari.UI.setShowRevoked(t.checked);
      } else if (t.id === 'el-status' || t.id === 'el-resign-date' || t.id === 'el-susp-start' || t.id === 'el-term-date') {
        var elSt = document.getElementById('el-status');
        var elResignDate = document.getElementById('el-resign-date');
        var elSuspStart = document.getElementById('el-susp-start');
        var elTermDate = document.getElementById('el-term-date');
        var resignWrap = document.getElementById('el-resign-reason-wrap');
        var suspWrap = document.getElementById('el-susp-reason-wrap');
        var termWrap = document.getElementById('el-term-reason-wrap');
        if (resignWrap) resignWrap.style.display = ((elSt && elSt.value === 'Resigned') || (elResignDate && elResignDate.value)) ? '' : 'none';
        if (suspWrap) suspWrap.style.display = ((elSt && elSt.value === 'Suspended') || (elSuspStart && elSuspStart.value)) ? '' : 'none';
        if (termWrap) termWrap.style.display = ((elSt && elSt.value === 'Terminated') || (elTermDate && elTermDate.value)) ? '' : 'none';
      } else if (t.closest && t.closest('#form-emp-offboarding')) {
        refreshOffboardingPreviewFromForm();
      } else if (t.id === 'ob-status') {
        var obBadge = document.getElementById('ob-id-badge');
        var obEmpIdEl = document.getElementById('ob-empid');
        var canAdminId = Solari.Store.hasPermission('manage_all_roles');
        if (obBadge && obEmpIdEl) {
          var isHired = t.value === 'Hired' || t.value === 'Active';
          obEmpIdEl.readOnly = !canAdminId && isHired;
          if (isHired && !obEmpIdEl.value) obEmpIdEl.value = Solari.Store.generateNextEmployeeId();
          obBadge.style.display = isHired ? '' : 'none';
        }
        Solari.Views.Employees.updateOnboardDraft('status', t.value);
      } else if (t.id === 'ob-client') {
        var obWfBox = document.getElementById('ob-wf-boxes');
        var existingChecked = Array.prototype.map.call(document.querySelectorAll('input[name="ob-workflows"]:checked'), function (el) { return el.value; });
        if (obWfBox && Solari.Views.Employees.buildWorkflowCheckboxesHtml) {
          obWfBox.innerHTML = Solari.Views.Employees.buildWorkflowCheckboxesHtml('ob-workflows', t.value, existingChecked);
        }
        Solari.Views.Employees.updateOnboardDraft('assignedClient', t.value);
      } else if (t.id === 'eo-client') {
        var eoWfBox = document.getElementById('eo-wf-boxes');
        var existingEo = Array.prototype.map.call(document.querySelectorAll('input[name="eo-workflows"]:checked'), function (el) { return el.value; });
        if (eoWfBox && Solari.Views.Employees.buildWorkflowCheckboxesHtml) {
          eoWfBox.innerHTML = Solari.Views.Employees.buildWorkflowCheckboxesHtml('eo-workflows', t.value, existingEo);
        }
      } else if (t.id === 'ob-active-start') {
        Solari.Views.Employees.updateOnboardDraft('activeStartDate', t.value);
        var autoCyc = Solari.Time.computeCompletedBillingCycles ? Solari.Time.computeCompletedBillingCycles(t.value) : 0;
        Solari.Views.Employees.updateOnboardDraft('billingCyclesWorked', autoCyc);
        var obCycEl = document.getElementById('ob-cycles');
        if (obCycEl) obCycEl.value = String(autoCyc);
      } else if (t.id === 'ob-attachments') {
        var filesList = Array.prototype.slice.call(t.files || []);
        t.value = '';
        if (filesList.length) {
          var existingAtts = ((Solari.Views.Employees.getOnboardDraft && Solari.Views.Employees.getOnboardDraft()) || {}).requirementAttachments || [];
          var nextAtts = existingAtts.slice();
          var pending = filesList.length;
          filesList.forEach(function (file) {
            var reader = new FileReader();
            reader.onload = function () {
              var dataStr = typeof reader.result === 'string' ? reader.result : '';
              var finalizeOb = function (blobId) {
                nextAtts.push({
                  id: 'att-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
                  name: file.name,
                  category: 'Requirement Doc',
                  mimeType: file.type || 'application/octet-stream',
                  size: file.size || 0,
                  blobId: blobId || '',
                  data: (!blobId && dataStr.length <= 220000) ? dataStr : ''
                });
                pending--;
                if (pending === 0) {
                  Solari.Views.Employees.updateOnboardDraft('requirementAttachments', nextAtts);
                  Solari.UI.renderAll();
                  Solari.UI.showToast('Attached ' + filesList.length + ' requirement file(s).');
                }
              };
              if (dataStr && Solari.Store.uploadBlobFile) {
                Solari.Store.uploadBlobFile(dataStr, { name: file.name, mimeType: file.type, size: file.size })
                  .then(function (up) { finalizeOb(up && up.ok && up.blobId ? up.blobId : ''); })
                  .catch(function () { finalizeOb(''); });
              } else {
                finalizeOb('');
              }
            };
            reader.readAsDataURL(file);
          });
        }
      } else if (t.id === 'eo-attach-input') {
        var eoEmpId = t.dataset.empId;
        var eoFiles = Array.prototype.slice.call(t.files || []);
        t.value = '';
        var eoEmp = eoEmpId ? Solari.Store.getState().employees.find(function (x) { return x.id === eoEmpId; }) : null;
        if (eoEmp && eoFiles.length) {
          var eoAtts = Array.isArray(eoEmp.requirementAttachments) ? eoEmp.requirementAttachments.slice() : [];
          var eoPend = eoFiles.length;
          eoFiles.forEach(function (file) {
            var r = new FileReader();
            r.onload = function () {
              var dataStr = typeof r.result === 'string' ? r.result : '';
              var finalizeEo = function (blobId) {
                eoAtts.push({
                  id: 'att-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
                  name: file.name,
                  category: 'Requirement Doc',
                  mimeType: file.type || 'application/octet-stream',
                  size: file.size || 0,
                  blobId: blobId || '',
                  data: (!blobId && dataStr.length <= 220000) ? dataStr : ''
                });
                eoPend--;
                if (eoPend === 0) {
                  Solari.Store.updateEmployeeOverview(eoEmp.id, { requirementAttachments: eoAtts });
                  Solari.UI.showToast('Uploaded ' + eoFiles.length + ' requirement attachment(s).');
                }
              };
              if (dataStr && Solari.Store.uploadBlobFile) {
                Solari.Store.uploadBlobFile(dataStr, { name: file.name, mimeType: file.type, size: file.size })
                  .then(function (up) { finalizeEo(up && up.ok && up.blobId ? up.blobId : ''); })
                  .catch(function () { finalizeEo(''); });
              } else {
                finalizeEo('');
              }
            };
            r.readAsDataURL(file);
          });
        }
      } else if (t.id === 'tr-attach-input') {
        var trFiles = Array.prototype.slice.call(t.files || []);
        t.value = '';
        if (trFiles.length && Solari.Views.ClientTools) {
          var trPend = trFiles.length;
          trFiles.forEach(function (file) {
            var trR = new FileReader();
            trR.onload = function () {
              var dUrl = typeof trR.result === 'string' ? trR.result : '';
              var doneTr = function (blobId) {
                Solari.Views.ClientTools.addPendingTrainingAtt({
                  id: 'tratt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
                  name: file.name,
                  mimeType: file.type || 'application/octet-stream',
                  size: file.size || 0,
                  blobId: blobId || '',
                  data: (!blobId && dUrl.length <= 220000) ? dUrl : ''
                });
                trPend--;
                if (trPend === 0) {
                  var trListEl = document.getElementById('tr-att-list');
                  if (trListEl) {
                    var attsNow = Solari.Views.ClientTools.getPendingTrainingAtts();
                    trListEl.innerHTML = attsNow.map(function (a, i2) {
                      return '<span class="status-pill status-billable" style="font-size:11px;">📎 ' + String(a.name || 'file').replace(/</g, '&lt;') + ' <button type="button" class="btn-ghost btn-xs danger-text" data-action="tr-remove-att" data-idx="' + i2 + '">×</button></span>';
                    }).join(' ');
                  }
                  Solari.UI.showToast('Attached ' + trFiles.length + ' training file(s).');
                }
              };
              if (dUrl && Solari.Store.uploadBlobFile) {
                Solari.Store.uploadBlobFile(dUrl, { name: file.name, mimeType: file.type, size: file.size })
                  .then(function (up) { doneTr(up && up.ok && up.blobId ? up.blobId : ''); })
                  .catch(function () { doneTr(''); });
              } else {
                doneTr('');
              }
            };
            trR.readAsDataURL(file);
          });
        }
      } else if (t.dataset && t.dataset.obField) {
        Solari.Views.Employees.updateOnboardDraft(t.dataset.obField, t.value);
      } else if (t.name === 'onboard-role') {
        var draftRoles = Array.prototype.map.call(document.querySelectorAll('input[name="onboard-role"]:checked'), function (el) { return el.value; });
        Solari.Views.Employees.updateOnboardDraft('roles', draftRoles);
      } else if (t.name === 'ob-workflows') {
        var draftWfs = Array.prototype.map.call(document.querySelectorAll('input[name="ob-workflows"]:checked'), function (el) { return el.value; });
        Solari.Views.Employees.updateOnboardDraft('assignedWorkflows', draftWfs);
      }
    });

    var fiContractorDebounceTimer = null;
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'ws-fi-tag-search' && Solari.Views.Workspace && Solari.Views.Workspace.setFiDraftState) {
        Solari.Views.Workspace.setFiDraftState({ tagSearch: t.value });
        var showAllTagsFlag = Boolean(Solari.Views.Workspace.getFiShowAllTags && Solari.Views.Workspace.getFiShowAllTags());
        renderFiTagTrayInPlace(t.value, showAllTagsFlag);
      }
      if (t.classList && (t.classList.contains('bill-adj-billed') || t.classList.contains('bill-adj-actual') || t.classList.contains('bill-adj-rate'))) {
        recomputeBillablesAdjTotals();
      }
      if (t.dataset && t.dataset.obField) {
        Solari.Views.Employees.updateOnboardDraft(t.dataset.obField, t.value);
      }
      if (t.dataset && t.dataset.psField && Solari.Views.Payroll) {
        Solari.Views.Payroll.updatePayslipField(t.dataset.psField, t.value);
        var drSync = Solari.Views.Payroll.getState().psDraft;
        if (drSync && (t.dataset.psField === 'regularHours' || t.dataset.psField === 'otHours' || t.dataset.psField === 'slHours' || t.dataset.psField === 'ptoHours' || t.dataset.psField === 'salary')) {
          ['regularAmount', 'otAmount', 'slAmount', 'ptoAmount'].forEach(function (af) {
            var elA = document.querySelector('[data-ps-field="' + af + '"]');
            if (elA && elA !== t) elA.value = drSync[af];
          });
        }
      }
      if (t.id === 'ec-monthly-php' || t.id === 'ec-stipend-php') {
        var enteredPhp = Number((document.getElementById('ec-monthly-php') || {}).value || 0);
        var enteredStip = Number((document.getElementById('ec-stipend-php') || {}).value || 0);
        var pMo = document.getElementById('comp-preview-php-month');
        var pStip = document.getElementById('comp-preview-stipend-month');
        var pTot = document.getElementById('comp-preview-total-month');
        if (pMo) pMo.textContent = '₱' + enteredPhp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' / mo';
        if (pStip) pStip.textContent = '₱' + enteredStip.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' / mo';
        if (pTot) pTot.textContent = '₱' + (enteredPhp + enteredStip).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' / mo';
      } else if (t.id === 'ob-monthly-php' || t.id === 'ob-stipend-php') {
        var obEntered = Number((document.getElementById('ob-monthly-php') || {}).value || 0);
        var obStip = Number((document.getElementById('ob-stipend-php') || {}).value || 0);
        Solari.Views.Employees.updateOnboardDraft('monthlyCompensation', obEntered);
        Solari.Views.Employees.updateOnboardDraft('internetStipendAmount', obStip);
        var obPrev = document.getElementById('ob-php-preview');
        if (obPrev) obPrev.textContent = '₱' + obEntered.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' / mo + ₱' + obStip.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Stipend · Salary';
      } else if (t.id === 'am-search') {
        preserveInputFocus('am-search', function (v) { Solari.UI.setAccessSearch(v); });
      } else if (t.id === 'sysctl-alert-search') {
        preserveInputFocus('sysctl-alert-search', function (v) {
          if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
            Solari.Views.Admin.setSystemControlState({ alertSearch: v || '' });
          }
          Solari.UI.renderAll();
        });
      } else if (t.id === 'sysctl-tcmon-search') {
        preserveInputFocus('sysctl-tcmon-search', function (v) {
          if (Solari.Views.Admin && Solari.Views.Admin.setSystemControlState) {
            Solari.Views.Admin.setSystemControlState({ tcMonitorSearch: v || '' });
          }
          renderTimeclockMonitorEverywhere();
        });
      } else if (t.id === 'client-profile-search') {
        preserveInputFocus('client-profile-search', function (v) {
          Solari.Views.Clients.setProfileFilter('profileSearch', v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ws-fi-summary-notes') {
        if (Solari.Views.Workspace && Solari.Views.Workspace.setFiDraftState) {
          Solari.Views.Workspace.setFiDraftState({ summaryNotes: t.value, summaryNotesEdited: true });
        }
        updateFiLiveIndicators();
      } else if (t.id === 'ws-fi-name' || t.id === 'ws-fi-email' || t.id === 'ws-fi-gate-code' || t.id === 'ws-fi-phone' || t.id === 'ws-fi-permit' || t.id === 'ws-fi-sys-loc' || t.id === 'ws-fi-notes' || t.id === 'ws-fi-pref-date' || t.id === 'ws-fi-backup-date' || t.id === 'ws-fi-followup-date') {
        if (t.id === 'ws-fi-phone' && t.value && t.value.trim() && Solari.Views.Workspace && Solari.Views.Workspace.startAht(true)) {
          var ahtClkFi = document.getElementById('ws-aht-clock');
          var secStartFi = Solari.Views.Workspace.getAhtElapsedSec();
          if (ahtClkFi) ahtClkFi.textContent = Solari.Views.Workspace.formatMmSs(secStartFi);
          updateFiTopSlaPill(secStartFi, true);
        }
        if (t.id === 'ws-fi-pref-date' || t.id === 'ws-fi-backup-date' || t.id === 'ws-fi-followup-date') {
          syncFiDraftStateFromDom();
        }
        refreshFiSummaryTemplate(false);
        updateFiLiveIndicators();
      } else if (t.id === 'ws-inv-job' || t.id === 'ws-case-num' || t.id === 'ws-pa-job') {
        if (t.id === 'ws-pa-job' && Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) {
          Solari.Views.Workspace.setPaDraftState({ jobId: t.value });
        }
        if (t.value && t.value.trim() && Solari.Views.Workspace && Solari.Views.Workspace.startAht(true)) {
          var ahtClk = document.getElementById('ws-aht-clock');
          var secStart = Solari.Views.Workspace.getAhtElapsedSec();
          if (ahtClk) ahtClk.textContent = Solari.Views.Workspace.formatMmSs(secStart);
          var slaLiveStart = document.getElementById('ws-sla-live-text');
          if (slaLiveStart && Solari.Views.Workspace.formatSlaStatus) {
            slaLiveStart.textContent = Solari.Views.Workspace.formatSlaStatus(secStart);
            slaLiveStart.className = 'status-pill status-in tabular';
          }
        }
      } else if (t.id === 'ws-pa-homeowner' || t.id === 'ws-pa-scope' || t.id === 'ws-pa-notes' || t.id === 'ws-pa-site-url') {
        if (Solari.Views.Workspace && Solari.Views.Workspace.setPaDraftState) {
          var paPatchInp = {};
          if (t.id === 'ws-pa-homeowner') paPatchInp.homeowner = t.value;
          if (t.id === 'ws-pa-scope') paPatchInp.scope = t.value;
          if (t.id === 'ws-pa-notes') paPatchInp.notes = t.value;
          if (t.id === 'ws-pa-site-url') paPatchInp.siteImageUrl = t.value;
          Solari.Views.Workspace.setPaDraftState(paPatchInp);
        }
      } else if (t.id === 'ws-fi-contractor-code' || t.id === 'ws-pa-contractor-code') {
        var ccInputId = t.id;
        preserveInputFocus(ccInputId, function (v) {
          if (Solari.Views.Workspace && Solari.Views.Workspace.setFiDraftState) {
            Solari.Views.Workspace.setFiDraftState({ contractorCode: v });
          }
          if (Solari.Views.Workspace && Solari.Views.Workspace.setFiCodebookTab) {
            var curCbTabNow = Solari.Views.Workspace.getFiCodebookTab ? Solari.Views.Workspace.getFiCodebookTab() : 'search';
            if (curCbTabNow !== 'overview' && curCbTabNow !== 'search') {
              Solari.Views.Workspace.setFiCodebookTab('search');
            }
          }
          Solari.UI.renderAll();
        });
        var ccTrim = String(t.value || '').trim();
        if (ccTrim && Solari.Views.Workspace && Solari.Views.Workspace.startAht) {
          Solari.Views.Workspace.startAht(true);
        }
        if (fiContractorDebounceTimer) clearTimeout(fiContractorDebounceTimer);
        if (ccTrim && Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled() && Solari.Store.fetchLiveAirtableContractorSearch) {
          if (Solari.Views.Workspace && Solari.Views.Workspace.setFiContractorMatchState) {
            Solari.Views.Workspace.setFiContractorMatchState({ loading: true, error: '' });
          }
          if (Solari.Views.Workspace && Solari.Views.Workspace.getCombinedFiCodebook && Solari.Views.Workspace.fetchLiveFiAirtable) {
            var curCbSnap = Solari.Views.Workspace.getCombinedFiCodebook();
            if (!curCbSnap || !curCbSnap.isLive) {
              Solari.Views.Workspace.fetchLiveFiAirtable(false, { silent: true });
            }
          }
          fiContractorDebounceTimer = setTimeout(function () {
            var latestCode = ((document.getElementById(ccInputId) || {}).value || ccTrim).trim();
            if (!latestCode) return;
            Solari.Store.fetchLiveAirtableContractorSearch(latestCode).then(function (res) {
              if (!Solari.Views.Workspace || !Solari.Views.Workspace.setFiContractorMatchState) return;
              Solari.Views.Workspace.setFiContractorMatchState({
                matches: (res && res.ok && Array.isArray(res.contractors)) ? res.contractors : [],
                loading: false,
                error: (res && res.ok) ? '' : ((res && res.error) || ''),
                syncedAt: (res && res.syncedAt) || Date.now()
              });
              var activeNow = document.activeElement;
              if (activeNow && activeNow.id === ccInputId) {
                preserveInputFocus(ccInputId, function () { Solari.UI.renderAll(); });
              } else {
                Solari.UI.renderAll();
              }
              triggerFiGuidebookAiScanIfNeeded();
            }).catch(function (err) {
              if (!Solari.Views.Workspace || !Solari.Views.Workspace.setFiContractorMatchState) return;
              Solari.Views.Workspace.setFiContractorMatchState({
                loading: false,
                error: (err && err.message) || 'Failed to search Airtable contractor notes.'
              });
              Solari.UI.renderAll();
            });
          }, 250);
        } else if (!ccTrim && Solari.Views.Workspace && Solari.Views.Workspace.setFiContractorMatchState) {
          Solari.Views.Workspace.setFiContractorMatchState({ matches: [], loading: false, error: '' });
        }
      } else if (t.id === 'ws-pa-address') {
        var prevPaCity = '';
        if (Solari.Views.Workspace && Solari.Views.Workspace.getCombinedFiCodebook && Solari.Views.Workspace.findMatchedCityFromAddress) {
          var prevPaCb = Solari.Views.Workspace.getCombinedFiCodebook();
          var prevPaDraft = Solari.Views.Workspace.getPaDraftState ? Solari.Views.Workspace.getPaDraftState() : {};
          var prevPaObj = Solari.Views.Workspace.findMatchedCityFromAddress(prevPaDraft.address || '', prevPaCb.cities);
          prevPaCity = prevPaObj ? prevPaObj.city : '';
        }
        if (Solari.Views.Workspace && Solari.Views.Workspace.setFiDraftState) {
          Solari.Views.Workspace.setFiDraftState({ address: t.value });
        }
        if (t.value && t.value.trim() && Solari.Views.Workspace && Solari.Views.Workspace.startAht) {
          Solari.Views.Workspace.startAht(true);
        }
        if (Solari.Views.Workspace && Solari.Views.Workspace.getCombinedFiCodebook && Solari.Views.Workspace.findMatchedCityFromAddress) {
          var nextPaCb = Solari.Views.Workspace.getCombinedFiCodebook();
          var nextPaObj = Solari.Views.Workspace.findMatchedCityFromAddress(t.value, nextPaCb.cities);
          var nextPaCity = nextPaObj ? nextPaObj.city : '';
          var paAtPane = document.getElementById('ws-fi-airtable-pane');
          if (nextPaCity !== prevPaCity && paAtPane && !paAtPane.querySelector('iframe')) {
            preserveInputFocus('ws-pa-address', function (v) {
              Solari.Views.Workspace.setFiDraftState({ address: v });
              Solari.UI.renderAll();
            });
          }
        }
      } else if (t.id === 'ws-fi-address') {
        var prevCityMatch = '';
        if (Solari.Views.Workspace && Solari.Views.Workspace.getCombinedFiCodebook && Solari.Views.Workspace.findMatchedCityFromAddress) {
          var prevCb = Solari.Views.Workspace.getCombinedFiCodebook();
          var prevDraftEl = document.getElementById('ws-fi-address');
          var prevObj = prevDraftEl ? Solari.Views.Workspace.findMatchedCityFromAddress((Solari.Views.Workspace.buildFiComplianceSignals && (Solari.Views.Workspace.buildFiComplianceSignals('').matchedCity || {}).city) || '', prevCb.cities) : null;
          prevCityMatch = prevObj ? prevObj.city : '';
        }
        syncFiDraftStateFromDom();
        refreshFiSummaryTemplate(false);
        if (Solari.Views.Workspace && Solari.Views.Workspace.getCombinedFiCodebook && Solari.Views.Workspace.findMatchedCityFromAddress) {
          var nextCb = Solari.Views.Workspace.getCombinedFiCodebook();
          var nextObj = Solari.Views.Workspace.findMatchedCityFromAddress(t.value, nextCb.cities);
          var nextCityMatch = nextObj ? nextObj.city : '';
          var atPane = document.getElementById('ws-fi-airtable-pane');
          if (nextCityMatch !== prevCityMatch && atPane && !atPane.querySelector('iframe')) {
            preserveInputFocus('ws-fi-address', function (v) {
              Solari.Views.Workspace.setFiDraftState({ address: v });
              Solari.UI.renderAll();
            });
            triggerFiGuidebookAiScanIfNeeded();
          }
        }
      } else if (t.id === 'ws-fi-cb-search' && Solari.Views.Workspace && Solari.Views.Workspace.setFiCodebookSearch) {
        preserveInputFocus('ws-fi-cb-search', function (v) {
          Solari.Views.Workspace.setFiCodebookSearch(v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ws-fi-at-explorer-search' && Solari.Views.Workspace && Solari.Views.Workspace.setFiAtExplorerState) {
        preserveInputFocus('ws-fi-at-explorer-search', function (v) {
          Solari.Views.Workspace.setFiAtExplorerState({ fiAtExplorerSearch: v });
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ws-fi-ledger-search' && Solari.Views.Workspace && Solari.Views.Workspace.setFiLedgerSearch) {
        preserveInputFocus('ws-fi-ledger-search', function (v) {
          Solari.Views.Workspace.setFiLedgerSearch(v);
          if (document.getElementById('ws-fi-ledger-modal-root') && Solari.Views.Workspace.renderFinalInspectionLedgerModal) {
            var mbSrch = document.getElementById('modal-body');
            if (mbSrch) mbSrch.innerHTML = Solari.Views.Workspace.renderFinalInspectionLedgerModal(Solari.Store.getState());
          } else {
            Solari.UI.renderAll();
          }
        });
      } else if (t.id === 'ws-ops-search' && Solari.Views.Workspace && Solari.Views.Workspace.setOpsSearch) {
        preserveInputFocus('ws-ops-search', function (v) {
          Solari.Views.Workspace.setOpsSearch(v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ws-inv-search') {
        preserveInputFocus('ws-inv-search', function (v) {
          Solari.Views.Workspace.setInvSearch(v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ars-q-search' && Solari.Views.ArsOutbound) {
        preserveInputFocus('ars-q-search', function (v) {
          Solari.Views.ArsOutbound.setSearch(v);
          Solari.UI.renderAll();
        });
      } else if (
        (t.id === 'ars-tenant-name' || t.id === 'ars-tenant-phone' || t.id === 'ars-gate-code' || t.id === 'ars-verified-email' || t.id === 'ars-custom-note') &&
        Solari.Views.ArsOutbound
      ) {
        var fieldKeyMap = {
          'ars-tenant-name': 'tenantName',
          'ars-tenant-phone': 'tenantPhone',
          'ars-gate-code': 'gateCode',
          'ars-verified-email': 'verifiedEmail',
          'ars-custom-note': 'customNote'
        };
        Solari.Views.ArsOutbound.setField(fieldKeyMap[t.id], t.value);
        var noteEl = document.getElementById('ars-ip-note-box');
        var actArs = Solari.Views.ArsOutbound.getActiveJobObj(Solari.Store.getState());
        if (noteEl && actArs) noteEl.value = Solari.Views.ArsOutbound.buildCurrentIpNote(actArs);
      } else if (t.id === 'ws-fi-ob-search' && Solari.Views.Workspace && Solari.Views.Workspace.setFiObSearch) {
        preserveInputFocus('ws-fi-ob-search', function (v) {
          Solari.Views.Workspace.setFiObSearch(v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ws-biz-search' && Solari.Views.Workspace) {
        preserveInputFocus('ws-biz-search', function (v) {
          Solari.Views.Workspace.setBizSearch(v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'rep-biz-search' && Solari.Views.Reporting) {
        preserveInputFocus('rep-biz-search', function (v) {
          Solari.Views.Reporting.setFilter('bizSearch', v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'rep-log-search' && Solari.Views.Reporting) {
        preserveInputFocus('rep-log-search', function (v) {
          Solari.Views.Reporting.setFilter('logSearch', v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'rep-search' && Solari.Views.Reporting) {
        preserveInputFocus('rep-search', function (v) {
          Solari.Views.Reporting.setFilter('search', v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'emp-dir-search') {
        preserveInputFocus('emp-dir-search', function (v) {
          Solari.Views.Employees.setSearch(v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'chat-msg-input' || t.id === 'chat-thread-input') {
        chatMentionActiveIdx = 0;
        renderChatMentionMenu(t);
        if (t.value && Solari.ChatRealtime && Solari.ChatRealtime.sendTyping) {
          var typCh = (t.form && t.form.dataset && t.form.dataset.channel) || 'general';
          Solari.ChatRealtime.sendTyping(typCh);
        }
      } else if (t.id === 'chat-search-input') {
        preserveInputFocus('chat-search-input', function (v) {
          Solari.Views.Employees.setChatSearch(v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ct-search-input') {
        preserveInputFocus('ct-search-input', function (v) {
          if (Solari.Views.ClientTools && Solari.Views.ClientTools.setSearch) {
            Solari.Views.ClientTools.setSearch(v);
            Solari.UI.renderAll();
          }
        });
      } else if (t.id === 'cr-search-input') {
        preserveInputFocus('cr-search-input', function (v) {
          if (Solari.Views.ClientTools && Solari.Views.ClientTools.setCrSearch) {
            Solari.Views.ClientTools.setCrSearch(v);
            Solari.UI.renderAll();
          }
        });
      } else if (t.id === 'ats-search-input') {
        preserveInputFocus('ats-search-input', function (v) {
          Solari.Views.Employees.setAtsSearch(v);
          Solari.UI.renderAll();
        });
      } else if (t.id === 'ch-member-search') {
        var memSearchSlug = t.dataset.channel || 'general';
        var memPos = t.selectionStart || t.value.length;
        var memVal = t.value;
        var modalBodyFilter = document.getElementById('modal-body');
        if (modalBodyFilter) {
          modalBodyFilter.innerHTML = Solari.Views.Employees.renderChannelMembersModalHtml(memSearchSlug, memVal);
          var nextMemInput = document.getElementById('ch-member-search');
          if (nextMemInput) {
            nextMemInput.focus();
            if (nextMemInput.setSelectionRange) nextMemInput.setSelectionRange(memPos, memPos);
          }
        }
      } else if (t.dataset && t.dataset.empCol) {
        var col = t.dataset.empCol;
        var pos = t.selectionStart || t.value.length;
        Solari.Views.Employees.setColFilter(col, t.value);
        Solari.UI.renderAll();
        var nextCol = document.querySelector('.col-filter-input[data-emp-col="' + col + '"]');
        if (nextCol) {
          nextCol.focus();
          if (nextCol.setSelectionRange) nextCol.setSelectionRange(pos, pos);
        }
      }
    });

    // HTML5 Drag & Drop for Pipedrive Kanban CRM
    document.addEventListener('dragstart', function (e) {
      var card = e.target.closest('.kanban-card[data-deal-id]');
      if (card) {
        draggedDealId = card.dataset.dealId;
        if (e.dataTransfer) e.dataTransfer.setData('text/plain', draggedDealId);
      }
    });
    document.addEventListener('dragover', function (e) {
      var col = e.target.closest('.kanban-col[data-crm-stage]');
      if (col && draggedDealId) {
        e.preventDefault();
        col.classList.add('drag-over');
      }
    });
    document.addEventListener('dragleave', function (e) {
      var col = e.target.closest('.kanban-col[data-crm-stage]');
      if (col) col.classList.remove('drag-over');
    });
    document.addEventListener('drop', function (e) {
      var col = e.target.closest('.kanban-col[data-crm-stage]');
      if (col && draggedDealId) {
        e.preventDefault();
        col.classList.remove('drag-over');
        Solari.Store.moveCrmDealStage(draggedDealId, col.dataset.crmStage);
        Solari.UI.showToast('Deal moved to ' + col.dataset.crmStage);
        draggedDealId = null;
      }
    });

    document.addEventListener('keydown', function (e) {
      var activeEl = document.activeElement;
      if (activeEl && activeEl.id === 'ws-inv-job' && e.key === 'Enter') {
        e.preventDefault();
        var compElEnter = document.getElementById('ws-inv-company');
        if (activeEl.value.trim() && (!compElEnter || !compElEnter.value.trim())) {
          if (compElEnter) compElEnter.focus();
        } else {
          submitMissionControlDisposition('');
        }
        return;
      }
      if (!activeEl || (activeEl.id !== 'chat-msg-input' && activeEl.id !== 'chat-thread-input')) return;
      var mMenu = getMentionMenuForInput(activeEl);
      if (!mMenu || mMenu.hidden) return;
      var opts = mMenu.querySelectorAll('.chat-mention-option[data-mention-insert]');
      if (!opts.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        chatMentionActiveIdx = (chatMentionActiveIdx + 1) % opts.length;
        Array.prototype.forEach.call(opts, function (el, idx) {
          el.classList.toggle('active', idx === chatMentionActiveIdx);
        });
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        chatMentionActiveIdx = (chatMentionActiveIdx - 1 + opts.length) % opts.length;
        Array.prototype.forEach.call(opts, function (el, idx) {
          el.classList.toggle('active', idx === chatMentionActiveIdx);
        });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        var picked = opts[chatMentionActiveIdx] || opts[0];
        if (picked) {
          applyChatMentionSelection(activeEl, picked.dataset.mentionInsert);
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        hideAllMentionMenus();
      }
    }, true);

    global.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !Solari.UI.isModalBlocking()) {
        var tcMenuEsc = document.getElementById('topbar-tc-menu');
        if (tcMenuEsc && !tcMenuEsc.hidden) {
          tcMenuEsc.hidden = true;
          var tcBtnEsc = document.getElementById('topbar-tc-menu-btn');
          if (tcBtnEsc) tcBtnEsc.setAttribute('aria-expanded', 'false');
          return;
        }
        var notifPopEsc = document.getElementById('topbar-notif-popover');
        var profPopEsc = document.getElementById('topbar-profile-popover');
        if ((notifPopEsc && !notifPopEsc.hidden) || (profPopEsc && !profPopEsc.hidden)) {
          if (notifPopEsc) notifPopEsc.hidden = true;
          if (profPopEsc) profPopEsc.hidden = true;
          var bellEsc = document.getElementById('btn-bell');
          var profEsc = document.getElementById('btn-profile-menu');
          if (bellEsc) bellEsc.setAttribute('aria-expanded', 'false');
          if (profEsc) profEsc.setAttribute('aria-expanded', 'false');
          return;
        }
        var fiLayPopEsc = document.getElementById('ws-fi-layout-popover');
        if (fiLayPopEsc && !fiLayPopEsc.hidden) {
          fiLayPopEsc.hidden = true;
          var fiLayBtnEsc = document.getElementById('ws-fi-layout-btn');
          if (fiLayBtnEsc) fiLayBtnEsc.setAttribute('aria-expanded', 'false');
          return;
        }
        var mb = document.getElementById('modal-backdrop');
        if (mb && !mb.hidden) {
          Solari.UI.closeModal();
        } else if (Solari.Views.WFM && Solari.Views.WFM.getCopiedScheduleId && Solari.Views.WFM.getCopiedScheduleId()) {
          Solari.Views.WFM.setCopiedScheduleId('');
          Solari.UI.renderAll();
          Solari.UI.showToast('Schedule clipboard cleared (ESC).');
        }
      }
    });

    if (Solari.Store.initCrossWindowSync) {
      Solari.Store.initCrossWindowSync();
    }

    global.addEventListener('hashchange', function () {
      Solari.UI.syncRouteFromHash();
    });
    if (global.SOLARI_CHAT_POPOUT) {
      if (global.SOLARI_CHAT_INITIAL_DM && Solari.Views && Solari.Views.Employees) {
        Solari.Views.Employees.selectChatDm(global.SOLARI_CHAT_INITIAL_DM);
      } else if (global.SOLARI_CHAT_INITIAL_CHANNEL && Solari.Views && Solari.Views.Employees) {
        Solari.Views.Employees.selectChatChannel(global.SOLARI_CHAT_INITIAL_CHANNEL);
      }
      Solari.UI.setView('emp-chat', { skipHash: false });
    } else {
      Solari.UI.syncRouteFromHash();
    }
    Solari.UI.renderAll();
    if (Solari.Auth && typeof Solari.Auth.init === 'function') {
      Solari.Auth.init();
    }

    // Track user activity to keep live shift activity timestamp current
    var markUserActive = function () {
      if (Solari.Store && typeof Solari.Store.recordShiftActivity === 'function') {
        Solari.Store.recordShiftActivity();
      }
    };
    ['pointerdown', 'keydown', 'mousemove'].forEach(function (evName) {
      document.addEventListener(evName, markUserActive, { passive: true });
    });
    document.addEventListener('wheel', function (e) {
      var act = document.activeElement;
      if (act && act.dataset && act.dataset.action === 'live-set-status') {
        try { act.blur(); } catch (err) {}
      }
      var tgt = e && e.target && e.target.closest ? e.target.closest('select[data-action="live-set-status"]') : null;
      if (tgt) {
        try { tgt.blur(); } catch (err) {}
      }
    }, { passive: true });

    setInterval(Solari.UI.updateLiveTicks, 1000);
    setInterval(function () {
      if (Solari.UI && Solari.UI.getView && Solari.UI.getView() === 'system-control' && Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner()) {
        refreshSystemControlBox(true);
      }
    }, 30000);

    var mainContentEl = document.getElementById('main-content');
    var draggingSchedId = '';
    if (mainContentEl) {
      mainContentEl.addEventListener('dragstart', function (e) {
        var card = e.target && e.target.closest ? e.target.closest('.sched-dnd-card[data-sched-id]') : null;
        if (!card) return;
        draggingSchedId = card.dataset.schedId || '';
        card.classList.add('dnd-dragging');
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          try { e.dataTransfer.setData('text/plain', draggingSchedId); } catch (err) {}
        }
      });
      mainContentEl.addEventListener('dragend', function () {
        document.querySelectorAll('.dnd-dragging').forEach(function (el) { el.classList.remove('dnd-dragging'); });
        document.querySelectorAll('.dnd-drop-over').forEach(function (el) { el.classList.remove('dnd-drop-over'); });
        draggingSchedId = '';
      });
      mainContentEl.addEventListener('dragover', function (e) {
        var zone = e.target && e.target.closest ? e.target.closest('.sched-drop-zone[data-drop-date]') : null;
        if (!zone || !draggingSchedId) return;
        e.preventDefault();
        zone.classList.add('dnd-drop-over');
      });
      mainContentEl.addEventListener('dragleave', function (e) {
        var zone = e.target && e.target.closest ? e.target.closest('.sched-drop-zone') : null;
        if (zone) zone.classList.remove('dnd-drop-over');
      });
      mainContentEl.addEventListener('drop', function (e) {
        var zone = e.target && e.target.closest ? e.target.closest('.sched-drop-zone[data-drop-date]') : null;
        if (!zone) return;
        e.preventDefault();
        zone.classList.remove('dnd-drop-over');
        var droppedId = draggingSchedId || (e.dataTransfer ? e.dataTransfer.getData('text/plain') : '');
        if (!droppedId) return;
        var mv = Solari.Store.rescheduleShiftEntry(droppedId, zone.dataset.dropDate, zone.dataset.dropEmp || '');
        if (mv && mv.blockedByHoliday && Solari.Store.isSupervisorOrUp()) {
          var mhName = (mv.holiday && mv.holiday.name) || 'Holiday';
          if (global.confirm(zone.dataset.dropDate + ' is a recorded holiday (' + mhName + ').\n\nApply Holiday Exemption and move shift anyway?')) {
            mv = Solari.Store.rescheduleShiftEntry(droppedId, zone.dataset.dropDate, zone.dataset.dropEmp || '', { allowHoliday: true });
            Solari.UI.showToast(mv && mv.ok ? ('Moved schedule to ' + zone.dataset.dropDate + ' (★ Holiday Exempt).') : ((mv && mv.error) || 'Move failed.'));
          } else {
            Solari.UI.showToast('Move canceled (holiday kept blocked).');
          }
        } else {
          Solari.UI.showToast(mv && mv.ok ? ('Moved schedule to ' + zone.dataset.dropDate + '.') : ((mv && mv.error) || 'Move failed.'));
        }
      });
    }

    Solari.PopupBridge = {
      addSchedule: function (empId) {
        openScheduleModal(null, empId);
      },
      editSchedule: function (schedId) {
        openScheduleModal(schedId);
      },
      copySchedule: function (schedId) {
        if (Solari.Views.WFM && Solari.Views.WFM.setCopiedScheduleId) {
          Solari.Views.WFM.setCopiedScheduleId(schedId);
          Solari.UI.renderAll();
          Solari.UI.showToast('Schedule copied to clipboard.');
        }
      },
      deleteSchedule: function (schedId, parentEmpId) {
        var ok = Solari.Store.deleteScheduleShift(schedId);
        if (ok && parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      approveShift: function (shiftId, parentEmpId) {
        Solari.Store.setShiftApprovalStatus(shiftId, 'Approved', { signOff: true });
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      signOffShift: function (shiftId, parentEmpId) {
        if (Solari.Store.signOffShiftsBulk) {
          Solari.Store.signOffShiftsBulk([shiftId], 'Verified in Interactive Schedule Drill-Down');
        } else {
          Solari.Store.setShiftApprovalStatus(shiftId, 'Approved', { signOff: true });
        }
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      approveExcess: function (shiftId, parentEmpId) {
        if (Solari.Store.approveShiftExcessHours) Solari.Store.approveShiftExcessHours(shiftId, true);
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      declineExcess: function (shiftId, parentEmpId) {
        if (Solari.Store.approveShiftExcessHours) Solari.Store.approveShiftExcessHours(shiftId, false);
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      applyOt: function (shiftId, parentEmpId) {
        openApplyOtModal(shiftId, { parentEmpId: parentEmpId });
      },
      cancelOt: function (shiftId, parentEmpId) {
        if (!global.confirm('Cancel and withdraw this submitted OT request?')) return;
        var res = Solari.Store.cancelOvertimeRequest ? Solari.Store.cancelOvertimeRequest(shiftId) : { ok: false };
        Solari.UI.showToast(res && res.ok ? 'OT request cancelled.' : ((res && res.error) || 'Unable to cancel OT request.'));
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      approveOt: function (shiftId, parentEmpId) {
        var res = Solari.Store.approveShiftExcessHours ? Solari.Store.approveShiftExcessHours(shiftId, true) : { ok: false };
        Solari.UI.showToast(res && res.ok ? 'OT request approved.' : ((res && res.error) || 'Unable to approve OT.'));
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      rejectOt: function (shiftId, parentEmpId) {
        var res = Solari.Store.approveShiftExcessHours ? Solari.Store.approveShiftExcessHours(shiftId, false) : { ok: false };
        Solari.UI.showToast(res && res.ok ? 'OT request rejected.' : ((res && res.error) || 'Unable to reject OT.'));
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      deleteOt: function (shiftId, parentEmpId) {
        if (!Solari.Store.isSupervisorOrUp()) return Solari.UI.showToast('Only Supervisor and above can delete OT requests.');
        if (!global.confirm('Delete this OT request permanently? Totals will update immediately.')) return;
        var res = Solari.Store.deleteOvertimeRequest ? Solari.Store.deleteOvertimeRequest(shiftId) : { ok: false };
        Solari.UI.showToast(res && res.ok ? 'OT request deleted.' : ((res && res.error) || 'Unable to delete OT request.'));
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true });
      },
      deleteShift: function (shiftId, parentEmpId) {
        if (!Solari.Store.hasPermission('delete_shift') && !Solari.Store.isSupervisorOrUp()) {
          return Solari.UI.showToast('Permission denied.');
        }
        if (!global.confirm('Delete this logged timeclock entry? All shift totals, billables, and payroll figures will update immediately.')) return;
        Solari.Store.deleteShift(shiftId);
        Solari.UI.showToast('Logged timeclock entry deleted.');
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true, selectedShiftId: '' });
      },
      shiftDetails: function (shiftId, parentEmpId) {
        var dd = document.getElementById('drilldown-backdrop');
        var curSel = dd ? (dd.getAttribute('data-selected-shift-id') || '') : '';
        var nextSel = (shiftId && shiftId !== curSel) ? shiftId : '';
        if (parentEmpId) openScheduleDrillDownPopup(parentEmpId, { preserveFilters: true, selectedShiftId: nextSel });
      },
      fullShiftLog: function (shiftId) {
        openShiftDetailsModal(shiftId, false);
      },
      editShift: function (shiftId) {
        openEditShiftModal(shiftId);
      },
      requestMod: function (shiftId) {
        openTimeclockModModal(shiftId);
      },
      exportEmpCsv: function () {
        downloadCsv();
      },
      refresh: function (empId, parentEmpId) {
        openScheduleDrillDownPopup(empId || parentEmpId, { preserveFilters: true });
      },
      close: closeDrillDownOverlay
    };

    // Live AHT timer + SLA monitor tick for Mission Control Agent Workspace
    setInterval(function () {
      if (Solari.Views.Workspace && Solari.Views.Workspace.isAhtRunning && Solari.Views.Workspace.isAhtRunning()) {
        var sec = Solari.Views.Workspace.getAhtElapsedSec();
        var clk = document.getElementById('ws-aht-clock');
        if (clk) clk.textContent = Solari.Views.Workspace.formatMmSs(sec);
        var slaEl = document.getElementById('ws-sla-live-text');
        if (slaEl) {
          updateFiTopSlaPill(sec, true);
        }
      }
    }, 1000);

    // 5-second live Airtable polling for Final Inspection & Permit Application
    setInterval(function () {
      if (document.visibilityState === 'hidden') return;
      if (global.SOLARI_QA_RUNNING) return;
      var modalBackdrop = document.getElementById('modal-backdrop');
      if (modalBackdrop && !modalBackdrop.hidden) return;
      if (
        Solari.UI && Solari.UI.getView && Solari.UI.getView() === 'agent-workspace' &&
        Solari.Views.Workspace && Solari.Views.Workspace.getMode && Solari.Views.Workspace.getMode() === 'active' &&
        Solari.Views.Workspace.getSelectedWorkflowId &&
        (Solari.Views.Workspace.usesAirtableCodebook ? Solari.Views.Workspace.usesAirtableCodebook(Solari.Views.Workspace.getSelectedWorkflowId()) : Solari.Views.Workspace.getSelectedWorkflowId() === 'ipermit-final-inspection') &&
        Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()
      ) {
        if (Solari.Views.Workspace.fetchLiveFiAirtable) {
          Solari.Views.Workspace.fetchLiveFiAirtable(false, { silent: true });
        }
      }
    }, 5000);

    // Direct Ctrl+V image paste into Permit Application Site Plan Importer
    document.addEventListener('paste', function (ev) {
      if (!Solari.UI || !Solari.UI.getView || Solari.UI.getView() !== 'agent-workspace') return;
      if (!Solari.Views.Workspace || Solari.Views.Workspace.getMode() !== 'active' || Solari.Views.Workspace.getSelectedWorkflowId() !== 'ipermit-permit-application') return;
      var mbPaste = document.getElementById('modal-backdrop');
      if (mbPaste && !mbPaste.hidden) return;
      var items = ev.clipboardData && ev.clipboardData.items;
      if (!items) return;
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var blob = items[i].getAsFile();
          if (blob) {
            var r = new FileReader();
            r.onload = function () {
              var dUrl = String(r.result || '');
              var im = new Image();
              im.onload = function () {
                Solari.Views.Workspace.setPaDraftState({
                  siteImageDataUrl: dUrl,
                  siteImageMeta: { label: 'Pasted Site Screenshot', width: im.naturalWidth, height: im.naturalHeight }
                });
                Solari.UI.renderAll();
                Solari.UI.showToast('Pasted site photo — click Done Import to generate Site Plan.');
              };
              im.src = dUrl;
            };
            r.readAsDataURL(blob);
          }
          break;
        }
      }
    });

    // Real-time cloud sync polling across sessions (Team Chat, Mentions, Live status, Approvals)
    setInterval(function () {
      if (document.visibilityState === 'hidden') return;
      var modalBackdrop = document.getElementById('modal-backdrop');
      if (modalBackdrop && !modalBackdrop.hidden) return;
      if (Solari.Store && typeof Solari.Store.fetchCloudState === 'function') {
        Solari.Store.fetchCloudState();
      }
    }, 3000);

    // Automated Overbreak / Overlunch monitor (timeclock excess is reviewed in Payroll & Timeclock Monitor, NOT alerted as a Sentinel error)
    setInterval(function () {
      if (document.visibilityState === 'hidden' || global.SOLARI_QA_RUNNING) return;
      if (Solari.Store && typeof Solari.Store.checkActiveOverbreaks === 'function') {
        Solari.Store.checkActiveOverbreaks();
      }
    }, 15000);

    // Throttled client-side runtime error capture to Command Center Bot Alerts
    var clientRuntimeErrMap = {};
    function reportClientRuntimeErr(label, detail) {
      if (global.SOLARI_QA_RUNNING) return;
      var msg = String(detail || label || 'Unknown runtime error').slice(0, 360);
      var low = msg.toLowerCase();
      if (
        !msg ||
        low.indexOf('resizeobserver') !== -1 ||
        low.indexOf('aborterror') !== -1 ||
        low.indexOf('play() request was interrupted') !== -1 ||
        low.indexOf('chrome-extension://') !== -1 ||
        low.indexOf('moz-extension://') !== -1 ||
        low === 'script error.'
      ) return;
      var dKey = 'client_err:' + String(label || 'runtime').slice(0, 40) + ':' + msg.slice(0, 80);
      var nowR = Date.now();
      if (clientRuntimeErrMap[dKey] && (nowR - clientRuntimeErrMap[dKey]) < 60000) return;
      clientRuntimeErrMap[dKey] = nowR;
      if (Solari.Store && typeof Solari.Store.reportSentinelAlert === 'function') {
        Solari.Store.reportSentinelAlert({
          type: 'client_runtime_error',
          sentinelKey: dKey,
          dedupeWindowMs: 60000,
          title: 'Client Runtime Error · ' + String(label || 'ERP'),
          message: msg,
          detail: msg
        });
      }
    }
    global.addEventListener('error', function (ev) {
      if (!ev) return;
      var src = ev.filename ? (' (' + ev.filename.split('/').pop() + ':' + (ev.lineno || 0) + ')') : '';
      if (ev.filename && (ev.filename.indexOf('chrome-extension://') === 0 || ev.filename.indexOf('moz-extension://') === 0)) return;
      reportClientRuntimeErr('JS Error', (ev.message || 'Uncaught error') + src);
    });
    global.addEventListener('unhandledrejection', function (ev) {
      if (!ev) return;
      var r = ev.reason;
      var msg = r ? (r.message || String(r)) : 'Unhandled promise rejection';
      reportClientRuntimeErr('Promise Rejection', msg);
    });

    global.addEventListener('focus', function () {
      if (Solari.Store && typeof Solari.Store.fetchCloudState === 'function') {
        Solari.Store.fetchCloudState();
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && Solari.Store && typeof Solari.Store.fetchCloudState === 'function') {
        Solari.Store.fetchCloudState();
      }
    });
    global.addEventListener('online', function () {
      if (Solari.Store && typeof Solari.Store.fetchCloudState === 'function') {
        Solari.Store.fetchCloudState();
      }
    });
    global.addEventListener('beforeunload', function (e) {
      if (global.SOLARI_QA_RUNNING) return;
      if (Solari.Store && typeof Solari.Store.hasPendingShiftSync === 'function' && Solari.Store.hasPendingShiftSync()) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
    global.addEventListener('pagehide', function () {
      if (global.SOLARI_QA_RUNNING) return;
      if (Solari.Store && typeof Solari.Store.flushTimeclockKeepaliveSync === 'function') {
        Solari.Store.flushTimeclockKeepaliveSync();
      }
    });

    // Detect newly deployed ERP releases in long-running open tabs and refresh safely when idle
    var lastReleaseCheckMs = 0;
    var releaseCheckInFlight = false;
    var lastNotifiedReleaseId = '';
    function checkForNewErpRelease(force) {
      if (
        !global.location ||
        (global.location.protocol !== 'http:' && global.location.protocol !== 'https:') ||
        global.location.hostname === '127.0.0.1' ||
        global.location.hostname === 'localhost' ||
        global.SOLARI_QA_RUNNING ||
        typeof global.fetch !== 'function'
      ) {
        return;
      }
      var nowTs = Date.now();
      if (!force && (nowTs - lastReleaseCheckMs) < 60000) return;
      if (releaseCheckInFlight) return;
      lastReleaseCheckMs = nowTs;
      releaseCheckInFlight = true;
      var cat = (Solari.Data && Array.isArray(Solari.Data.ERP_RELEASE_CATALOG)) ? Solari.Data.ERP_RELEASE_CATALOG : [];
      var bundledReleaseId = cat.length ? (cat[cat.length - 1].releaseId || '') : '';
      if (!bundledReleaseId) {
        releaseCheckInFlight = false;
        return;
      }
      global.fetch('/releases.json?t=' + nowTs, { cache: 'no-store' }).then(function (res) {
        return res && res.ok ? res.json() : null;
      }).then(function (data) {
        releaseCheckInFlight = false;
        if (!data || !data.latestReleaseId || data.latestReleaseId === bundledReleaseId) return;
        try {
          if (global.sessionStorage && global.sessionStorage.getItem('solari_reloaded_rel') === data.latestReleaseId) return;
        } catch (ssErr) {}
        var fiLayPopEsc = document.getElementById('ws-fi-layout-popover');
        if (fiLayPopEsc && !fiLayPopEsc.hidden) {
          fiLayPopEsc.hidden = true;
          var fiLayBtnEsc = document.getElementById('ws-fi-layout-btn');
          if (fiLayBtnEsc) fiLayBtnEsc.setAttribute('aria-expanded', 'false');
          return;
        }
        var mb = document.getElementById('modal-backdrop');
        var modalOpen = Boolean(mb && !mb.hidden);
        var ae = document.activeElement;
        var aeTag = ae && ae.tagName ? String(ae.tagName).toUpperCase() : '';
        var isTyping = Boolean(ae && (aeTag === 'INPUT' || aeTag === 'TEXTAREA' || aeTag === 'SELECT' || ae.isContentEditable));
        var ahtRunning = Boolean(Solari.Views.Workspace && Solari.Views.Workspace.isAhtRunning && Solari.Views.Workspace.isAhtRunning());
        if (!modalOpen && !isTyping && !ahtRunning) {
          try {
            if (global.sessionStorage) global.sessionStorage.setItem('solari_reloaded_rel', data.latestReleaseId);
          } catch (ssSetErr) {}
          global.location.reload();
        } else if (lastNotifiedReleaseId !== data.latestReleaseId) {
          lastNotifiedReleaseId = data.latestReleaseId;
          Solari.UI.showToast('New Solari ERP update is live — refresh when ready.');
        }
      }).catch(function () {
        releaseCheckInFlight = false;
      });
    }
    setInterval(function () { checkForNewErpRelease(true); }, 300000);
    global.addEventListener('focus', function () { checkForNewErpRelease(false); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') checkForNewErpRelease(false);
    });
  }

  function loadFiAirtableExplorerBases(forceRefresh) {
    if (!Solari.Views.Workspace || !Solari.Store || !Solari.Store.fetchLiveAirtableBases) return;
    Solari.Views.Workspace.setFiAtExplorerState({ fiAtExplorerLoading: true, fiAtExplorerError: '' });
    Solari.UI.renderAll();
    Solari.Store.fetchLiveAirtableBases(forceRefresh).then(function (res) {
      if (res && res.ok && Array.isArray(res.bases)) {
        var cur = Solari.Views.Workspace.getFiAtExplorerState ? Solari.Views.Workspace.getFiAtExplorerState() : {};
        var chosenBase = cur.baseId && res.bases.some(function (b) { return b.id === cur.baseId; })
          ? cur.baseId
          : ((res.bases[0] && res.bases[0].id) || 'app2IR5bEsg3r9FHh');
        Solari.Views.Workspace.setFiAtExplorerState({
          fiAtExplorerBases: res.bases,
          fiAtExplorerBaseId: chosenBase,
          fiAtExplorerLoading: false,
          fiAtExplorerError: ''
        });
        Solari.UI.renderAll();
        loadFiAirtableExplorerTables(chosenBase);
      } else {
        Solari.Views.Workspace.setFiAtExplorerState({
          fiAtExplorerLoading: false,
          fiAtExplorerError: (res && res.error) || 'Could not load Airtable bases.'
        });
        Solari.UI.renderAll();
      }
    });
  }

  function loadFiAirtableExplorerTables(baseId) {
    if (!baseId || !Solari.Views.Workspace || !Solari.Store || !Solari.Store.fetchLiveAirtableTables) return;
    Solari.Views.Workspace.setFiAtExplorerState({ fiAtExplorerLoading: true, fiAtExplorerError: '' });
    Solari.UI.renderAll();
    Solari.Store.fetchLiveAirtableTables(baseId).then(function (res) {
      if (res && res.ok && Array.isArray(res.tables)) {
        var firstTbl = (res.tables[0] && res.tables[0].id) || '';
        Solari.Views.Workspace.setFiAtExplorerState({
          fiAtExplorerTables: res.tables,
          fiAtExplorerTableId: firstTbl,
          fiAtExplorerLoading: false,
          fiAtExplorerError: ''
        });
        Solari.UI.renderAll();
        if (firstTbl) loadFiAirtableExplorerRecords(baseId, firstTbl, '');
      } else {
        Solari.Views.Workspace.setFiAtExplorerState({
          fiAtExplorerLoading: false,
          fiAtExplorerError: (res && res.error) || 'Could not load Airtable tables.'
        });
        Solari.UI.renderAll();
      }
    });
  }

  function loadFiAirtableExplorerRecords(baseId, tableId, query) {
    if (!baseId || !tableId || !Solari.Views.Workspace || !Solari.Store || !Solari.Store.fetchLiveAirtableRecords) return;
    Solari.Views.Workspace.setFiAtExplorerState({ fiAtExplorerLoading: true, fiAtExplorerError: '' });
    Solari.UI.renderAll();
    Solari.Store.fetchLiveAirtableRecords(baseId, tableId, query).then(function (res) {
      if (res && res.ok && Array.isArray(res.records)) {
        Solari.Views.Workspace.setFiAtExplorerState({
          fiAtExplorerRecords: res.records,
          fiAtExplorerLoading: false,
          fiAtExplorerError: ''
        });
      } else {
        Solari.Views.Workspace.setFiAtExplorerState({
          fiAtExplorerLoading: false,
          fiAtExplorerError: (res && res.error) || 'Could not load Airtable records.'
        });
      }
      Solari.UI.renderAll();
    });
  }

  function getFiActiveFormValues() {
    function gv(id) {
      var el = document.getElementById(id);
      return el ? String(el.value || '').trim() : '';
    }
    var lockedPt = (Solari.Time && Solari.Time.getDateKeyInZone)
      ? Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles')
      : '';
    return {
      jobNumber: gv('ws-fi-job'),
      lockedDate: gv('ws-fi-date') || lockedPt,
      homeownerName: gv('ws-fi-name'),
      phoneNumber: gv('ws-fi-phone'),
      contractorCode: gv('ws-fi-contractor-code'),
      address: gv('ws-fi-address'),
      email: gv('ws-fi-email'),
      preferredDate: gv('ws-fi-pref-date'),
      backupDate: gv('ws-fi-backup-date'),
      ladder: gv('ws-fi-ladder') || 'No Ladder Needed',
      systemLocation: gv('ws-fi-sys-loc'),
      gateCode: gv('ws-fi-gate-code'),
      inspectorRequired: gv('ws-fi-inspector-req') || 'Standard (No Tech)',
      permitNumber: gv('ws-fi-permit'),
      permitStatus: gv('ws-fi-permit-status') || 'On Hand (Ready)',
      jobSource: gv('ws-fi-job-source') || 'Phone Call',
      inspectionType: gv('ws-fi-insp-type') || 'Electrical',
      schedulingChannel: gv('ws-fi-sched-channel') || 'Portal Scheduling',
      confirmationMethod: gv('ws-fi-confirmation') || 'TEXT CONF - PHONE NUMBER',
      summaryTemplate: gv('ws-fi-tpl-select') || 'phone-call',
      summaryNotes: (document.getElementById('ws-fi-summary-notes') || {}).value || '',
      disposition: gv('ws-fi-disposition') || 'Final Scheduled',
      followUpDueDate: gv('ws-fi-followup-date'),
      notes: gv('ws-fi-notes')
    };
  }

  function refreshFiSummaryTemplate(forceOverwrite) {
    if (!Solari.Views.Workspace || !Solari.Views.Workspace.buildFiTemplateNotes) return;
    if (!forceOverwrite && Solari.Views.Workspace.isFiSummaryNotesEdited && Solari.Views.Workspace.isFiSummaryNotesEdited()) return;
    var vals = getFiActiveFormValues();
    var tplKey = (forceOverwrite && vals.summaryTemplate) ? vals.summaryTemplate : ((Solari.Views.Workspace.getFiTemplateKey && Solari.Views.Workspace.getFiTemplateKey()) || vals.summaryTemplate || 'phone-call');
    var cbNow = Solari.Views.Workspace.getCombinedFiCodebook ? Solari.Views.Workspace.getCombinedFiCodebook() : { cities: [] };
    var matchedCityNow = Solari.Views.Workspace.findMatchedCityFromAddress
      ? Solari.Views.Workspace.findMatchedCityFromAddress(vals.address, cbNow.cities)
      : null;
    var built = Solari.Views.Workspace.buildFiTemplateNotes(tplKey, vals, matchedCityNow);
    var patch = { summaryTemplate: tplKey, summaryNotes: built };
    if (forceOverwrite) patch.summaryNotesEdited = false;
    if (Solari.Views.Workspace.setFiDraftState) Solari.Views.Workspace.setFiDraftState(patch);
    var ta = document.getElementById('ws-fi-summary-notes');
    if (ta && document.activeElement !== ta) {
      ta.value = built;
    } else if (ta && forceOverwrite) {
      ta.value = built;
    }
    updateFiLiveIndicators();
  }

  function updateFiTopSlaPill(sec, isRunning) {
    var slaEl = document.getElementById('ws-sla-live-text');
    if (!slaEl || !Solari.Views.Workspace) return;
    if (Solari.Views.Workspace.isFiStandardActive && Solari.Views.Workspace.isFiStandardActive()) {
      if (Solari.Views.Workspace.formatFiTopSlaText) {
        slaEl.textContent = Solari.Views.Workspace.formatFiTopSlaText(sec, isRunning);
      }
      if (Solari.Views.Workspace.getFiTopSlaClass) {
        slaEl.className = Solari.Views.Workspace.getFiTopSlaClass(sec, isRunning);
      }
    } else if (Solari.Views.Workspace.formatSlaStatus) {
      slaEl.textContent = Solari.Views.Workspace.formatSlaStatus(sec);
      slaEl.className = 'status-pill status-in tabular';
    }
  }

  function updateFiLiveIndicators() {
    if (!document.getElementById('ws-fi-streamlined-root')) return;
    var vals = getFiActiveFormValues();
    var hoChk = document.getElementById('ws-fi-tab-ho-chk');
    var detChk = document.getElementById('ws-fi-tab-details-chk');
    var sumChk = document.getElementById('ws-fi-tab-summary-chk');
    var unfilled = (Solari.Views.Workspace && Solari.Views.Workspace.countUnfilledFiPlaceholders)
      ? Solari.Views.Workspace.countUnfilledFiPlaceholders(vals.summaryNotes)
      : ((String(vals.summaryNotes || '').match(/\[[A-Z0-9 _/\-#]+\]/g) || []).length);
    if (hoChk) hoChk.classList.toggle('is-done', Boolean(vals.homeownerName && vals.address));
    if (detChk) detChk.classList.toggle('is-done', Boolean((vals.preferredDate || vals.permitNumber) && vals.disposition));
    if (sumChk) sumChk.classList.toggle('is-done', Boolean(String(vals.summaryNotes || '').trim() && unfilled === 0));
    var phBadge = document.getElementById('ws-fi-placeholder-badge');
    if (phBadge) {
      phBadge.className = 'fi-placeholder-badge ' + (unfilled > 0 ? 'is-unfilled' : 'is-ready');
      phBadge.textContent = unfilled > 0 ? ('⚠ Unfilled placeholders (' + unfilled + ')') : '✓ All fields filled';
    }
    var saveBtn = document.getElementById('ws-fi-save-primary-btn');
    if (saveBtn) {
      saveBtn.textContent = '✓ Save: ' + (vals.disposition || 'Final Scheduled') + ' & Next';
    }
  }

  function renderFiTagTrayInPlace(queryText, showAllFlag) {
    var tray = document.getElementById('ws-fi-tag-tray');
    if (!tray || !Solari.Fi02Data || !Array.isArray(Solari.Fi02Data.FI_TAGS)) return;
    var tq = String(queryText || '').trim().toLowerCase();
    var shouldShow = Boolean(tq || showAllFlag);
    tray.style.display = shouldShow ? '' : 'none';
    if (!shouldShow) return;
    var selT = (Solari.Views.Workspace && Solari.Views.Workspace.getFiSelectedTags) ? Solari.Views.Workspace.getFiSelectedTags() : [];
    var escT = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var htmlT = Solari.Fi02Data.FI_TAGS.filter(function (tg) {
      return !tq || String(tg.label || tg.id || '').toLowerCase().indexOf(tq) !== -1;
    }).map(function (tg) {
      var act = selT.indexOf(tg.id) !== -1;
      return '<button type="button" class="fi-tag-pill' + (act ? ' active' : '') + '" data-action="ws-fi-toggle-tag" data-tag="' + escT(tg.id) + '">' + (act ? '✓ ' : '+ ') + escT(tg.label) + '</button>';
    }).join('');
    tray.innerHTML = htmlT || '<span class="muted" style="font-size:11.5px;">No matching job tags.</span>';
  }

  function syncFiDraftStateFromDom() {
    if (!Solari.Views.Workspace || !Solari.Views.Workspace.setFiDraftState) return;
    var vals = getFiActiveFormValues();
    Solari.Views.Workspace.setFiDraftState({
      address: vals.address,
      contractorCode: vals.contractorCode,
      prefDate: vals.preferredDate,
      backupDate: vals.backupDate,
      followUpDueDate: vals.followUpDueDate,
      confirmationMethod: vals.confirmationMethod,
      ladder: vals.ladder,
      permitStatus: vals.permitStatus,
      jobSource: vals.jobSource,
      inspectionType: vals.inspectionType,
      schedulingChannel: vals.schedulingChannel,
      summaryTemplate: vals.summaryTemplate,
      disposition: vals.disposition
    });
    var compBox = document.getElementById('ws-fi-compliance-alerts');
    if (compBox && Solari.Views.Workspace.buildFiComplianceSignals) {
      var ptNow = (Solari.Time && Solari.Time.getDateKeyInZone) ? Solari.Time.getDateKeyInZone(Solari.Time.now(), 'America/Los_Angeles') : '';
      var sig = Solari.Views.Workspace.buildFiComplianceSignals(ptNow);
      if (sig && sig.items && sig.items.length) {
        var escC = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
        compBox.className = 'fi-compliance-box';
        compBox.style.display = '';
        compBox.innerHTML = sig.items.map(function (ci) {
          return '<div class="fi-comp-line is-' + escC(ci.level) + '">' + escC(ci.text) + '</div>';
        }).join('');
      } else {
        compBox.className = '';
        compBox.style.display = 'none';
        compBox.innerHTML = '';
      }
    }
  }

  function copyTextWithFallback(txt, modalTitle, toastMsg) {
    if (!txt) return Solari.UI.showToast('Nothing to copy.');
    var safeEsc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
      global.navigator.clipboard.writeText(txt).then(function () {
        Solari.UI.showToast(toastMsg || 'Copied to clipboard.');
      }).catch(function () {
        Solari.UI.openModal(modalTitle || 'Copy Ready', '<textarea class="input" rows="10" style="width:100%; font-family:monospace; font-size:12px;">' + safeEsc(txt) + '</textarea>');
      });
    } else {
      Solari.UI.openModal(modalTitle || 'Copy Ready', '<textarea class="input" rows="10" style="width:100%; font-family:monospace; font-size:12px;">' + safeEsc(txt) + '</textarea>');
    }
  }

  var fiAiScanDebounceTimer = null;
  function triggerFiGuidebookAiScanIfNeeded() {
    if (!Solari.Views.Workspace || !Solari.Views.Workspace.getActiveFiGuidebookScan) return;
    if (!Solari.Store || !Solari.Store.scanFiGuidebookWithAi || !Solari.Store.isCloudSyncEnabled || !Solari.Store.isCloudSyncEnabled()) return;
    if (fiAiScanDebounceTimer) clearTimeout(fiAiScanDebounceTimer);
    fiAiScanDebounceTimer = setTimeout(function () {
      var sc = Solari.Views.Workspace.getActiveFiGuidebookScan();
      if (!sc || !sc.needsAiScan || !sc.matchKey || !sc.combinedProse) return;
      var scanKey = sc.matchKey;
      Solari.Views.Workspace.setFiGuidebookAiLoading(scanKey);
      Solari.UI.renderAll();
      Solari.Store.scanFiGuidebookWithAi({
        matchKey: scanKey,
        prose: sc.combinedProse.slice(0, 4500),
        inspectionType: ((document.getElementById('ws-fi-insp-type') || {}).value) || ''
      }).then(function (res) {
        Solari.Views.Workspace.setFiGuidebookAiResult(scanKey, {
          usedGemini: Boolean(res && res.usedGemini),
          alerts: (res && Array.isArray(res.alerts)) ? res.alerts : []
        });
        Solari.UI.renderAll();
      }).catch(function () {
        Solari.Views.Workspace.setFiGuidebookAiResult(scanKey, { usedGemini: false, alerts: [] });
        Solari.UI.renderAll();
      });
    }, 350);
  }

  function submitMissionControlDisposition(overrideStatus, opts) {
    if (!Solari.Views.Workspace) return;
    var wfId = Solari.Views.Workspace.getSelectedWorkflowId();
    var exitAfter = Boolean((document.getElementById('ws-mc-exit-after') || {}).checked);
    var hSec = Solari.Views.Workspace.getAhtElapsedSec ? Solari.Views.Workspace.getAhtElapsedSec() : 0;
    var startedAt = Solari.Views.Workspace.getAhtStartedAtMs ? Solari.Views.Workspace.getAhtStartedAtMs() : (Date.now() - hSec * 1000);
    var completedAt = Date.now();
    var instId = Solari.Views.Workspace.getInstanceId ? Solari.Views.Workspace.getInstanceId() : '';
    var forceRev = Boolean(opts && opts.forceReview);

    if (wfId === 'ipermit-invoice') {
      var jobEl = document.getElementById('ws-inv-job');
      var compEl = document.getElementById('ws-inv-company');
      var dateEl = document.getElementById('ws-inv-date');
      var qbEl = document.getElementById('ws-inv-qb');
      var stEl = document.getElementById('ws-inv-status');
      var notesEl = document.getElementById('ws-inv-notes');
      var revChkEl = document.getElementById('ws-inv-chk-review');
      var revNoteEl = document.getElementById('ws-inv-review-note');
      var jobVal = jobEl ? jobEl.value.trim() : '';
      var compVal = compEl ? compEl.value.trim() : '';
      var qbVal = qbEl ? qbEl.value.trim() : '';
      if (!jobVal) {
        Solari.UI.showToast('Please enter a Zoho Job ID before recording.');
        if (jobEl) jobEl.focus();
        return;
      }
      var lockComp = Boolean((document.getElementById('ws-inv-lock-company') || {}).checked);
      Solari.Views.Workspace.setLockCompany(lockComp, compVal);
      var chosenSt = overrideStatus || (stEl ? stEl.value : 'Invoiced');
      if (chosenSt === 'Completed') chosenSt = 'Invoiced';
      if (forceRev && !overrideStatus && chosenSt === 'Invoiced' && !qbVal) {
        chosenSt = 'On Hold';
      }
      var isFees = Boolean((document.getElementById('ws-inv-chk-ext') || {}).checked || chosenSt.indexOf('Fees') !== -1);
      var needsRev = Boolean(forceRev || (revChkEl && revChkEl.checked) || isFees);
      var isJen = Boolean((document.getElementById('ws-inv-chk-jen') || {}).checked || isFees || needsRev);
      var invEmpNow = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
      var invTzNow = Solari.Store.getState().selectedTimezone || (invEmpNow && invEmpNow.timezone) || 'America/Los_Angeles';
      var invDkNow = Solari.Time.getDateKeyInZone(Solari.Time.now(), invTzNow);
      var invPtsNow = invDkNow.split('-');
      var realTimeDateUs = invPtsNow.length === 3 ? (Number(invPtsNow[1]) + '/' + Number(invPtsNow[2]) + '/' + invPtsNow[0]) : invDkNow;
      var invRes = Solari.Store.addInvoicingRecord({
        instanceId: instId,
        jobId: jobVal,
        date: realTimeDateUs,
        company: compVal || 'Unspecified Company',
        qbInvoiceNumber: qbVal,
        status: chosenSt,
        notes: notesEl ? notesEl.value : '',
        zohoPriceVerified: Boolean((document.getElementById('ws-inv-chk-price') || {}).checked),
        qboEmailsChecked: Boolean((document.getElementById('ws-inv-chk-email') || {}).checked),
        qboFeesOrdered: Boolean((document.getElementById('ws-inv-chk-order') || {}).checked),
        feesInExt: isFees,
        heldForJenReview: isJen,
        needsReview: needsRev,
        reviewNote: revNoteEl ? revNoteEl.value : '',
        handlingSec: hSec,
        startedAt: startedAt,
        completedAt: completedAt
      });
      if (invRes && invRes.ok) {
        if (Solari.Views.Workspace.setLastRecorded) Solari.Views.Workspace.setLastRecorded(invRes.record);
        if (exitAfter) Solari.Views.Workspace.exitMission();
        else Solari.Views.Workspace.resetAht(true);
        global.__solariWsResetDraft = true;
        try {
          Solari.UI.renderAll();
        } finally {
          global.__solariWsResetDraft = false;
        }
        Solari.UI.showToast('Recorded Job #' + invRes.record.jobId + ' (' + invRes.record.status + (invRes.record.needsReview ? ' · Flagged Review' : '') + ', ' + hSec + 's AHT).');
      } else {
        Solari.UI.showToast((invRes && invRes.error) || 'Could not record invoice item.');
      }
      return;
    }

    if (wfId === 'ipermit-final-inspection' && (!Solari.Views.Workspace.getFiSubWorkflow || Solari.Views.Workspace.getFiSubWorkflow() !== 'outbound')) {
      var fiVals = getFiActiveFormValues();
      var chosenDispRaw = (overrideStatus && overrideStatus !== 'Completed' && overrideStatus !== 'Invoiced')
        ? overrideStatus
        : (fiVals.disposition || 'Final Scheduled');
      var chosenDisp = String(chosenDispRaw || '').toLowerCase() === 'invoiced' ? 'Final Scheduled' : chosenDispRaw;
      if (!fiVals.jobNumber) {
        if (chosenDisp === 'No Details Provided' || chosenDisp === 'General Inquiry') {
          fiVals.jobNumber = 'NA';
        } else {
          Solari.UI.showToast('Please enter Job# (or NA) before saving.');
          var fjEl = document.getElementById('ws-fi-job');
          if (fjEl) fjEl.focus();
          return;
        }
      }
      var fiTags = Solari.Views.Workspace.getFiSelectedTags ? Solari.Views.Workspace.getFiSelectedTags() : [];
      var gbScanNow = (Solari.Views.Workspace && Solari.Views.Workspace.getActiveFiGuidebookScan)
        ? Solari.Views.Workspace.getActiveFiGuidebookScan()
        : { alerts: [], acked: true };
      var isSchedulingDisp = /^(final scheduled|rough scheduled|re scheduled|completed)$/i.test(String(chosenDisp || '').trim());
      if (isSchedulingDisp && !(opts && opts.bypassGuidebookGuard) && gbScanNow && gbScanNow.alerts && gbScanNow.alerts.length) {
        var unaddressedGb = gbScanNow.alerts.filter(function (al) {
          if (al.category === 'onsite') {
            return String(fiVals.inspectorRequired || 'Standard (No Tech)') === 'Standard (No Tech)' && !gbScanNow.acked;
          }
          if (al.category === 'ladder') {
            return String(fiVals.ladder || 'No Ladder Needed') === 'No Ladder Needed' && !gbScanNow.acked;
          }
          if (al.severity === 'critical' || al.severity === 'warn') {
            return !gbScanNow.acked;
          }
          return false;
        });
        if (unaddressedGb.length > 0 && Solari.UI && Solari.UI.openModal) {
          var escGb = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
          var needsOnsiteFix = unaddressedGb.some(function (a) { return a.category === 'onsite' && String(fiVals.inspectorRequired || 'Standard (No Tech)') === 'Standard (No Tech)'; });
          var needsLadderFix = unaddressedGb.some(function (a) { return a.category === 'ladder' && String(fiVals.ladder || 'No Ladder Needed') === 'No Ladder Needed'; });
          var modalListHtml = unaddressedGb.map(function (a) {
            return '<div class="fi-gb-modal-item is-' + escGb(a.severity) + '">' +
              '<div style="display:flex; justify-content:space-between; gap:8px; align-items:center; flex-wrap:wrap;">' +
                '<strong>' + (a.severity === 'critical' ? '🚨 ' : '⚠ ') + escGb(a.title) + '</strong>' +
                '<span class="fi-gb-src-pill">' + escGb(a.source) + '</span>' +
              '</div>' +
              '<div style="font-size:12px; margin-top:4px; line-height:1.45;">' + escGb(a.excerpt) + '</div>' +
            '</div>';
          }).join('');
          var fixBtnsHtml = '' +
            (needsOnsiteFix ? '<button type="button" class="btn btn-primary btn-sm" data-action="ws-fi-gb-modal-fix-onsite">⚡ Set Contractor Tech On-Site &amp; Tag</button>' : '') +
            (needsLadderFix ? '<button type="button" class="btn btn-secondary btn-sm" data-action="ws-fi-gb-modal-fix-ladder" data-ladder-val="Contractor Ladder">⚡ Set Contractor Ladder</button>' : '');
          Solari.UI.openModal(
            '⚠ Guidebook Oversight Check — Review Before Saving',
            '<div id="ws-fi-gb-guard-modal">' +
              '<p style="margin:0 0 10px; font-size:12.5px; color:var(--text-secondary);">Airtable matched <strong>' + unaddressedGb.length + ' guidebook rule(s)</strong> for this job that have not been applied or marked N/A yet (e.g., Contractor Tech On-Site for split systems, ladder requirements, or special routing):</p>' +
              '<div style="display:flex; flex-direction:column; gap:8px; margin-bottom:14px;">' + modalListHtml + '</div>' +
              '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; border-top:1px solid var(--border); padding-top:12px;">' +
                '<div style="display:flex; gap:8px; flex-wrap:wrap;">' + fixBtnsHtml + '</div>' +
                '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-left:auto;">' +
                  '<button type="button" class="btn btn-ghost btn-sm" data-action="close-modal">Review Form</button>' +
                  '<button type="button" class="btn btn-emerald btn-sm" id="ws-fi-gb-confirm-save-btn" data-action="ws-fi-gb-modal-confirm-save" data-pending-disp="' + escGb(chosenDisp) + '">✓ Confirm Reviewed / N/A &amp; Save</button>' +
                '</div>' +
              '</div>' +
            '</div>'
          );
          return;
        }
      }
      var fiDoneChk = document.querySelectorAll('#form-ws-fi input[type="checkbox"]:checked').length;
      var fiPayload = {
        guidebookAlertsCount: (gbScanNow && gbScanNow.alerts) ? gbScanNow.alerts.length : 0,
        guidebookAlertsAcknowledged: Boolean(gbScanNow && (gbScanNow.acked || (opts && opts.bypassGuidebookGuard))),
        guidebookAlertSummary: (gbScanNow && gbScanNow.alerts) ? gbScanNow.alerts.slice(0, 5).map(function (a) { return a.title + ' (' + a.source + ')'; }) : [],
        instanceId: instId,
        workflowId: 'ipermit-final-inspection',
        caseNumber: fiVals.jobNumber,
        jobNumber: fiVals.jobNumber,
        homeownerName: fiVals.homeownerName,
        phoneNumber: fiVals.phoneNumber,
        contractorCode: fiVals.contractorCode,
        address: fiVals.address,
        email: fiVals.email,
        preferredDate: fiVals.preferredDate,
        backupDate: fiVals.backupDate,
        ladder: fiVals.ladder,
        systemLocation: fiVals.systemLocation,
        gateCode: fiVals.gateCode,
        inspectorRequired: fiVals.inspectorRequired,
        permitNumber: fiVals.permitNumber,
        permitStatus: fiVals.permitStatus,
        jobSource: fiVals.jobSource,
        inspectionType: fiVals.inspectionType,
        schedulingChannel: fiVals.schedulingChannel,
        confirmationMethod: fiVals.confirmationMethod,
        summaryTemplate: fiVals.summaryTemplate,
        summaryNotes: fiVals.summaryNotes,
        disposition: chosenDisp,
        status: chosenDisp,
        tags: fiTags,
        followUpDueDate: fiVals.followUpDueDate,
        notes: fiVals.notes,
        proofUploaded: Boolean((document.getElementById('ws-fi-chk-proof') || {}).checked),
        callLogVerified: Boolean((document.getElementById('ws-fi-chk-calllog') || {}).checked),
        externalNotesDone: Boolean((document.getElementById('ws-fi-chk-extnotes') || {}).checked),
        homeownerNotified: Boolean((document.getElementById('ws-fi-chk-sms') || {}).checked),
        checklistDone: fiDoneChk,
        handlingSec: hSec,
        startedAt: startedAt,
        completedAt: completedAt
      };
      var editingId = Solari.Views.Workspace.getFiEditingLogId ? Solari.Views.Workspace.getFiEditingLogId() : '';
      var savedFi = editingId
        ? Solari.Store.updateWorkspaceLog(editingId, fiPayload)
        : Solari.Store.addWorkspaceLog(fiPayload);
      if (savedFi) {
        if (Solari.Views.Workspace.resetFiDrafts) Solari.Views.Workspace.resetFiDrafts();
        if (Solari.Views.Workspace.setFiLastSavedBanner) Solari.Views.Workspace.setFiLastSavedBanner(savedFi);
        if (exitAfter) Solari.Views.Workspace.exitMission();
        else Solari.Views.Workspace.resetAht(false);
        global.__solariWsResetDraft = true;
        try {
          Solari.UI.renderAll();
        } finally {
          global.__solariWsResetDraft = false;
        }
        Solari.UI.showToast(
          (editingId ? 'Updated ' : 'Saved ') + 'Job #' + (savedFi.jobNumber || savedFi.caseNumber) +
          ' · ' + (savedFi.disposition || savedFi.status) +
          (savedFi.needsFollowUp ? (' · 🔔 Follow-Up ' + (savedFi.followUpDueDate || 'Flagged')) : '')
        );
      } else {
        Solari.UI.showToast('Could not save Final Inspection record.');
      }
      return;
    }

    if (wfId === 'ipermit-permit-application') {
      var paJobEl = document.getElementById('ws-pa-job');
      var paCodeEl = document.getElementById('ws-pa-contractor-code');
      var paAddrEl = document.getElementById('ws-pa-address');
      var paOwnerEl = document.getElementById('ws-pa-homeowner');
      var paScopeEl = document.getElementById('ws-pa-scope');
      var paStatusEl = document.getElementById('ws-pa-status');
      var paNotesEl = document.getElementById('ws-pa-notes');
      var paDraft = Solari.Views.Workspace.getPaDraftState ? Solari.Views.Workspace.getPaDraftState() : {};
      var paJobVal = (paJobEl ? paJobEl.value : (paDraft.jobId || '')).trim();
      if (!paJobVal) {
        Solari.UI.showToast('Please enter Job ID before saving.');
        if (paJobEl) paJobEl.focus();
        return;
      }
      var paDisp = (overrideStatus && overrideStatus !== 'Completed') ? overrideStatus : ((paStatusEl ? paStatusEl.value : paDraft.status) || 'Submitted');
      var savedPa = Solari.Store.addWorkspaceLog({
        instanceId: instId,
        workflowId: 'ipermit-permit-application',
        caseNumber: paJobVal,
        jobNumber: paJobVal,
        contractorCode: (paCodeEl ? paCodeEl.value : (paDraft.contractorCode || '')).trim(),
        address: (paAddrEl ? paAddrEl.value : (paDraft.address || '')).trim(),
        homeownerName: (paOwnerEl ? paOwnerEl.value : (paDraft.homeowner || '')).trim(),
        scopeOfWork: (paScopeEl ? paScopeEl.value : (paDraft.scope || '')).trim(),
        sitePlanGenerated: Boolean(paDraft.sitePlanReady),
        disposition: paDisp,
        status: paDisp,
        notes: (paNotesEl ? paNotesEl.value : (paDraft.notes || '')).trim(),
        handlingSec: hSec,
        startedAt: startedAt,
        completedAt: completedAt
      });
      if (savedPa) {
        if (Solari.Views.Workspace.setPaLastSavedBanner) Solari.Views.Workspace.setPaLastSavedBanner(savedPa);
        if (Solari.Views.Workspace.resetPaDrafts) Solari.Views.Workspace.resetPaDrafts();
        if (exitAfter) Solari.Views.Workspace.exitMission();
        else Solari.Views.Workspace.resetAht(false);
        global.__solariWsResetDraft = true;
        try {
          Solari.UI.renderAll();
        } finally {
          global.__solariWsResetDraft = false;
        }
        Solari.UI.showToast('Saved Permit App Job #' + savedPa.jobNumber + ' · ' + savedPa.status + (savedPa.sitePlanGenerated ? ' · Site Plan Ready' : ''));
      } else {
        Solari.UI.showToast('Could not save Permit Application record.');
      }
      return;
    }

    var caseEl = document.getElementById('ws-case-num');
    var muniEl = document.getElementById('ws-muni');
    var wfStEl = document.getElementById('ws-status');
    var wfNotesEl = document.getElementById('ws-notes');
    var caseVal = caseEl ? caseEl.value.trim() : '';
    if (!caseVal) {
      Solari.UI.showToast('Please enter a Case / Permit / Reference # before submitting.');
      if (caseEl) caseEl.focus();
      return;
    }
    var lockMuni = Boolean((document.getElementById('ws-mc-lock-muni') || {}).checked);
    Solari.Views.Workspace.setLockMuni(lockMuni, muniEl ? muniEl.value : '');
    var doneCount = document.querySelectorAll('.ws-step-chk:checked').length;
    var wsItem = Solari.Store.addWorkspaceLog({
      instanceId: instId,
      workflowId: wfId,
      caseNumber: caseVal,
      municipality: muniEl ? muniEl.value : '',
      status: overrideStatus || (wfStEl ? wfStEl.value : 'Completed'),
      notes: wfNotesEl ? wfNotesEl.value : '',
      checklistDone: doneCount,
      handlingSec: hSec,
      startedAt: startedAt,
      completedAt: completedAt
    });
    if (wsItem) {
      if (exitAfter) Solari.Views.Workspace.exitMission();
      else Solari.Views.Workspace.resetAht(true);
      global.__solariWsResetDraft = true;
      try {
        Solari.UI.renderAll();
      } finally {
        global.__solariWsResetDraft = false;
      }
      Solari.UI.showToast('Recorded ' + wsItem.caseNumber + ' (' + wsItem.status + ', ' + hSec + 's AHT).');
    }
  }

  function openEodEmailModal(dispatchRes, workflowId) {
    if (!Solari.Views.Reporting) return;
    var wfId = String(workflowId || (dispatchRes && dispatchRes.workflowId) || 'ipermit-invoice').trim().toLowerCase();
    var isFiArs = wfId === 'ipermit-final-inspection-ars';
    var isFi = wfId === 'ipermit-final-inspection';
    var isAnyFi = isFi || isFiArs;
    var fiTrackKey = isFiArs ? 'ars-outbound' : 'standard';
    var eodModalTitle = isFiArs ? 'Final Inspection (ARS Outbound) EOD Report' : (isFi ? 'Final Inspection (Standard) EOD Report' : 'Executive Client EOD Report');
    var eodLabel = isFiArs ? 'Final Inspection (ARS Outbound)' : (isFi ? 'Final Inspection (Standard)' : 'Invoice');
    if (isAnyFi && !Solari.Views.Reporting.buildFinalInspectionEodReport) return;
    if (!isAnyFi && !Solari.Views.Reporting.buildEodReport) return;
    var state = Solari.Store.getState();
    var cfg = Solari.Store.getEodReportConfig(wfId);
    var fiCfgStd = Solari.Store.getEodReportConfig('ipermit-final-inspection');
    var invCfg = Solari.Store.getEodReportConfig('ipermit-invoice');
    var inheritedGasUrl = isFiArs ? (fiCfgStd.eodEmailWebhookUrl || invCfg.eodEmailWebhookUrl) : (isFi ? invCfg.eodEmailWebhookUrl : '');
    var eod = isAnyFi
      ? Solari.Views.Reporting.buildFinalInspectionEodReport(state, { track: fiTrackKey, workflowId: wfId })
      : Solari.Views.Reporting.buildEodReport(state);
    var escE = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var activeRecips = (cfg.recipients || eod.recipients || []).slice();
    var mailtoHref = 'mailto:' + encodeURIComponent(activeRecips.join(',')) +
      '?subject=' + encodeURIComponent(eod.subject) +
      '&body=' + encodeURIComponent(eod.plainText);
    var logsHtml = (state.eodEmailLogs || []).filter(function (lg) {
      if (!lg) return false;
      if (isFiArs) return lg.workflowId === 'ipermit-final-inspection-ars';
      if (isFi) return lg.workflowId === 'ipermit-final-inspection';
      return !lg.workflowId || lg.workflowId === 'ipermit-invoice';
    }).slice(0, 6).map(function (lg) {
      return '<div style="display:flex; justify-content:space-between; font-size:11.5px; padding:4px 0; border-bottom:1px solid var(--border);">' +
        '<span><strong>' + escE(lg.dateKey) + '</strong> -> ' + escE((lg.recipients || []).join(', ')) + ' (' + escE(lg.trigger || 'manual') + ')</span>' +
        '<span class="status-pill ' + (lg.emailSent ? 'status-in' : 'status-break') + '" style="font-size:10px;">' + (lg.emailSent ? 'Sent Automatically (' + escE(lg.provider || 'mailer') + ')' : 'Delivery Pending') + '</span>' +
      '</div>';
    }).join('');
    var statusBanner = '';
    if (dispatchRes) {
      var sentTo = Array.isArray(dispatchRes.sentTo) && dispatchRes.sentTo.length ? dispatchRes.sentTo : (dispatchRes.recipients || eod.recipients);
      if (dispatchRes.ok && dispatchRes.emailSent) {
        statusBanner = '<div style="padding:10px 12px; border-radius:8px; background:#ecfdf5; border:1px solid #a7f3d0; color:#065f46; font-size:12.5px;"><strong>Email Sent Automatically!</strong> Delivered via <strong>' + escE(dispatchRes.provider || 'Cloudflare Email / Google Workspace') + '</strong> to ' + escE(sentTo.join(', ')) + '.</div>';
      } else {
        statusBanner = '<div style="padding:10px 12px; border-radius:8px; background:#fffbeb; border:1px solid #fde68a; color:#92400e; font-size:12.5px;">' +
          '<strong>Delivery Notice:</strong> ' + escE((dispatchRes && dispatchRes.error) || 'Configure a separate Google Apps Script EOD Mailer project signed in as jp@solaristaffing.com for automatic failover.') +
          '<div style="margin-top:6px; font-size:11.5px; line-height:1.45;">' +
            '<strong>Separate Project Setup (2 mins):</strong> ' +
            '1) Sign into <strong>jp@solaristaffing.com</strong> and open <code>https://script.new</code> &nbsp;·&nbsp; ' +
            '2) Click <strong>Copy Dedicated Reporting Mailer (.gs)</strong>, paste, and deploy as Web App (Anyone) &nbsp;·&nbsp; ' +
            '3) Paste the new <code>/exec</code> URL below (must be separate from the Contractor Agreement Bridge).' +
          '</div>' +
        '</div>';
      }
    }

    var recipChipsHtml = activeRecips.map(function (em) {
      return '<span class="eod-recip-chip">' +
        '<span>' + escE(em) + '</span>' +
        '<button type="button" class="eod-recip-remove" data-remove-recip="' + escE(em) + '" title="Remove recipient" aria-label="Remove ' + escE(em) + '">&times;</button>' +
      '</span>';
    }).join('');

    var triggerSectionHtml = isAnyFi
      ? '<div style="display:flex; gap:12px; flex-wrap:wrap; align-items:center;">' +
          '<label class="checkbox-pill"><input id="eod-cfg-enabled" type="checkbox"' + (cfg.enabled ? ' checked' : '') + ' /><span>Enable Auto-EOD Report</span></label>' +
          '<label class="checkbox-pill"><input id="eod-cfg-clockout" type="checkbox"' + (cfg.sendOnClockOut ? ' checked' : '') + ' /><span>Auto-Send on ' + (isFiArs ? 'ARS Outbound' : 'Final Inspection') + ' Clock-Out</span></label>' +
          '<div style="display:inline-flex; align-items:center; gap:6px; font-size:12px;">' +
            '<label for="eod-cfg-sendhour" style="color:var(--text-muted); font-weight:600;">Or Weekday Hour:</label>' +
            '<select id="eod-cfg-sendhour" class="select" style="width:auto; padding:3px 7px; font-size:12px;">' +
              [14, 15, 16, 17, 18, 19, 20].map(function (hr) {
                var curHr = cfg.sendHour !== undefined ? Number(cfg.sendHour) : 17;
                var lbl = (hr > 12 ? (hr - 12) + ':00 PM' : hr + ':00 PM');
                return '<option value="' + hr + '"' + (curHr === hr ? ' selected' : '') + '>' + lbl + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
        '</div>' +
        '<div style="font-size:11.5px; color:var(--text-muted);">When <strong>Auto-Send on Clock-Out</strong> is checked, the report sends once the matched ' + (isFiArs ? 'ARS Outbound' : 'FI') + ' agent (or last clocked-in Final Inspection agent) clocks out. Uncheck to send automatically on weekdays at the selected hour.</div>'
      : '<div style="display:flex; gap:12px; flex-wrap:wrap; align-items:center;">' +
          '<label class="checkbox-pill"><input id="eod-cfg-enabled" type="checkbox"' + (cfg.enabled ? ' checked' : '') + ' /><span>Enable Auto-EOD Report</span></label>' +
          '<label class="checkbox-pill"><input id="eod-cfg-clockout" type="checkbox"' + (cfg.sendOnClockOut ? ' checked' : '') + ' /><span>Auto-Send Only When Jeneza Clocks Out</span></label>' +
          '<span style="font-size:11.5px; color:var(--text-muted);">Auto-dispatch triggers strictly when Jeneza clocks out (no clock-in or hourly cron auto-send).</span>' +
        '</div>';

    Solari.UI.openModal(
      eodModalTitle + ' · ' + escE(eod.dateKey),
      '<div style="display:flex; flex-direction:column; gap:12px;">' +
        statusBanner +
        '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
          '<div style="display:flex; flex-direction:column; gap:4px; font-size:12px;">' +
            '<div><strong>Subject:</strong> <span data-eod-subject="1">' + escE(eod.subject) + '</span></div>' +
            '<div><strong>Sender:</strong> ' + escE(cfg.senderEmail || 'jp@solaristaffing.com') + ' &nbsp;·&nbsp; <strong>Recipients (' + activeRecips.length + '):</strong> ' + escE(activeRecips.join(', ')) + '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; align-items:center;">' +
            '<button type="button" class="btn btn-secondary btn-xs" id="eod-expand-preview">⤢ Expand Details</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="eod-toggle-preview-mode">View Plain Text</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="eod-print-pdf">&#128424; Print Client PDF</button>' +
          '</div>' +
        '</div>' +
        '<div id="eod-preview-visual" class="eod-visual-preview-frame is-expanded">' + eod.htmlBody + '</div>' +
        '<textarea id="eod-preview-text" class="input tabular" rows="9" readonly hidden style="font-size:11.5px; font-family:monospace;">' + escE(eod.plainText) + '</textarea>' +
        '<form id="form-eod-cfg" style="display:flex; flex-direction:column; gap:10px; padding-top:8px; border-top:1px solid var(--border);">' +
          triggerSectionHtml +
          '<div class="eod-recip-manager">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">' +
              '<label class="form-label" for="eod-add-recip-input" style="margin:0;">Recipients (' + activeRecips.length + ') &mdash; ' + (isAnyFi ? 'Shared across FI Standard &amp; ARS Outbound EOD' : 'Freely Add or Remove') + '</label>' +
              '<span style="font-size:11px; color:var(--text-muted);">Validated automatically for Cloudflare Email + Google Apps Script failover</span>' +
            '</div>' +
            '<div class="eod-recip-chips" id="eod-recip-chips">' + recipChipsHtml + '</div>' +
            '<div style="display:flex; gap:8px; margin-top:8px;">' +
              '<input id="eod-add-recip-input" class="input" type="text" placeholder="Add recipient email (e.g. manager@ipermitusa.com) — press Enter or click Add" style="flex:1; font-size:12.5px;" />' +
              '<button type="button" class="btn btn-secondary btn-xs" id="eod-add-recip-btn">+ Add Recipient</button>' +
            '</div>' +
          '</div>' +
          '<div class="grid-3">' +
            '<div class="form-group"><label class="form-label" for="eod-cfg-sender">Dedicated Sender Email</label><input id="eod-cfg-sender" class="input" type="email" value="' + escE(cfg.senderEmail || 'jp@solaristaffing.com') + '" required /></div>' +
            (isAnyFi
              ? '<div class="form-group"><label class="form-label" for="eod-cfg-agentmatch">' + (isFiArs ? 'ARS Agent Match (Optional)' : 'FI Agent Match (Optional)') + '</label><input id="eod-cfg-agentmatch" class="input" type="text" placeholder="Blank = All FI agents (or e.g. Maria)" value="' + escE(cfg.agentMatch || '') + '" /></div>'
              : '<div class="form-group"><label class="form-label" for="eod-cfg-agentmatch">Specialist Match</label><input id="eod-cfg-agentmatch" class="input" type="text" value="' + escE(cfg.agentMatch || 'Jeneza') + '" /></div>') +
            '<div class="form-group"><label class="form-label" for="eod-cfg-timezone">Report Timezone</label><select id="eod-cfg-timezone" class="select">' +
              ['America/Los_Angeles|Pacific Time (America/Los_Angeles)', 'America/New_York|Eastern Time (America/New_York)', 'America/Chicago|Central Time (America/Chicago)', 'America/Denver|Mountain Time (America/Denver)', 'Asia/Manila|Manila / PHT (Asia/Manila)'].map(function (pair) {
                var parts = pair.split('|');
                var curTz = cfg.timezone || 'America/Los_Angeles';
                return '<option value="' + escE(parts[0]) + '"' + (curTz === parts[0] ? ' selected' : '') + '>' + escE(parts[1]) + '</option>';
              }).join('') +
            '</select></div>' +
          '</div>' +
          '<div class="form-group">' +
            '<label class="form-label" for="eod-cfg-webhook">Dedicated Google Apps Script Reporting Mailer URL (Failover' + (isAnyFi && !cfg.eodEmailWebhookUrl && inheritedGasUrl ? ' — Automatically inheriting ' + (isFiArs && fiCfgStd.eodEmailWebhookUrl ? 'Standard FI' : 'Invoice') + ' GAS URL' : '') + ')</label>' +
            '<input id="eod-cfg-webhook" class="input" type="url" placeholder="' + (isAnyFi && inheritedGasUrl ? 'Leave blank to reuse configured GAS Mailer URL' : 'https://script.google.com/macros/s/.../exec (from jp@solaristaffing.com script.new)') + '" value="' + escE(cfg.eodEmailWebhookUrl || '') + '" />' +
          '</div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-secondary btn-xs" id="eod-copy-gs">Copy Dedicated Reporting Mailer (.gs)</button>' +
            '<a class="btn btn-secondary btn-xs" href="' + escE(mailtoHref) + '">&#9993; Open in Mail App</a>' +
            '<button type="submit" class="btn btn-secondary btn-xs">Save EOD Settings</button>' +
            '<button type="button" class="btn btn-emerald btn-xs" id="eod-send-sample-btn">&#129514; Send Sample to Me Only</button>' +
            '<button type="button" class="btn btn-primary btn-xs" id="eod-send-modal-btn">&#128231; Send EOD Email Now</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" id="eod-close-btn">Close</button>' +
          '</div>' +
        '</form>' +
        (logsHtml ? '<div style="padding-top:6px; border-top:1px solid var(--border);"><strong style="font-size:12px;">Recent ' + escE(eodLabel) + ' EOD Dispatches</strong>' + logsHtml + '</div>' : '') +
      '</div>',
      { wide: true }
    );
    document.getElementById('eod-close-btn').addEventListener('click', Solari.UI.closeModal);
    var expBtn = document.getElementById('eod-expand-preview');
    if (expBtn) {
      expBtn.textContent = '⊟ Compact View';
      expBtn.addEventListener('click', function () {
        var box = document.getElementById('eod-preview-visual');
        if (!box) return;
        var nextExpanded = !box.classList.contains('is-expanded');
        box.classList.toggle('is-expanded', nextExpanded);
        expBtn.textContent = nextExpanded ? '⊟ Compact View' : '⤢ Expand Details';
      });
    }
    document.getElementById('eod-print-pdf').addEventListener('click', function () {
      if (Solari.Views.Reporting && Solari.Views.Reporting.openEodPrintWindow) {
        if (!Solari.Views.Reporting.openEodPrintWindow(eod)) {
          Solari.UI.showToast('Popup blocked — please allow popups to print PDF.');
        }
      }
    });
    var togBtn = document.getElementById('eod-toggle-preview-mode');
    var visBox = document.getElementById('eod-preview-visual');
    var txtBox = document.getElementById('eod-preview-text');
    if (togBtn && visBox && txtBox) {
      togBtn.addEventListener('click', function () {
        var showingVisual = !visBox.hidden;
        visBox.hidden = showingVisual;
        txtBox.hidden = !showingVisual;
        togBtn.textContent = showingVisual ? 'View Visual Client Report' : 'View Plain Text';
      });
    }
    document.getElementById('eod-copy-gs').addEventListener('click', function () {
      fetch('scripts/google-workspace-eod-mailer.gs').then(function (r) { return r.text(); }).then(function (txt) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          return navigator.clipboard.writeText(txt).then(function () { Solari.UI.showToast('Copied Dedicated Reporting EOD Mailer (.gs) — deploy as a separate project under jp@solaristaffing.com!'); });
        }
        global.open('scripts/google-workspace-eod-mailer.gs', '_blank');
      }).catch(function () { global.open('scripts/google-workspace-eod-mailer.gs', '_blank'); });
    });

    // Interactive Add / Remove Recipients
    var addRecipInput = document.getElementById('eod-add-recip-input');
    var addRecipBtn = document.getElementById('eod-add-recip-btn');
    var handleAddRecip = function () {
      if (!addRecipInput) return;
      var rawVal = addRecipInput.value.trim();
      if (!rawVal) {
        Solari.UI.showToast('Enter an email address to add.');
        return;
      }
      var resAdd = Solari.Store.addEodRecipient(rawVal, wfId);
      if (!resAdd || !resAdd.ok) {
        Solari.UI.showToast((resAdd && resAdd.error) || 'Unable to add recipient.');
        return;
      }
      Solari.UI.showToast('Added recipient: ' + resAdd.added.join(', ') + (resAdd.invalid && resAdd.invalid.length ? (' (ignored invalid: ' + resAdd.invalid.join(', ') + ')') : ''));
      openEodEmailModal(null, wfId);
    };
    if (addRecipBtn) addRecipBtn.addEventListener('click', handleAddRecip);
    if (addRecipInput) {
      addRecipInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          handleAddRecip();
        }
      });
    }
    var chipsBox = document.getElementById('eod-recip-chips');
    if (chipsBox) {
      chipsBox.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-remove-recip]');
        if (!btn) return;
        var em = btn.getAttribute('data-remove-recip');
        var resRem = Solari.Store.removeEodRecipient(em, wfId);
        if (!resRem || !resRem.ok) {
          Solari.UI.showToast((resRem && resRem.error) || 'Unable to remove recipient.');
          return;
        }
        Solari.UI.showToast('Removed recipient: ' + resRem.removed);
        openEodEmailModal(null, wfId);
      });
    }

    var saveEodFormFromInputs = function () {
      var enteredHook = document.getElementById('eod-cfg-webhook').value.trim();
      var contractHook = String((Solari.Store.getState().integrations && Solari.Store.getState().integrations.googleContractWebhookUrl) || '').trim();
      if (contractHook && enteredHook && enteredHook === contractHook) {
        Solari.UI.showToast('Blocked: paste the NEW separate Reporting Mailer URL, not the Contractor Agreement Bridge URL.');
        return { ok: false, blocked: true };
      }
      // If user typed an email into the Add box and clicked Save without pressing Add, auto-include it
      if (addRecipInput && addRecipInput.value.trim()) {
        var autoAdd = Solari.Store.addEodRecipient(addRecipInput.value.trim(), wfId);
        if (!autoAdd.ok && !autoAdd.duplicate) {
          Solari.UI.showToast(autoAdd.error || 'Invalid recipient email in Add field.');
          return { ok: false };
        }
      }
      var tzInputEl = document.getElementById('eod-cfg-timezone');
      var agInputEl = document.getElementById('eod-cfg-agentmatch');
      var hrInputEl = document.getElementById('eod-cfg-sendhour');
      var latestCfgRecips = Solari.Store.getEodReportConfig(wfId).recipients;
      var resCfg = Solari.Store.setEodReportConfig({
        workflowId: wfId,
        enabled: Boolean(document.getElementById('eod-cfg-enabled').checked),
        sendOnClockOut: Boolean(document.getElementById('eod-cfg-clockout').checked),
        useContractBridge: false,
        senderEmail: document.getElementById('eod-cfg-sender').value.trim() || 'jp@solaristaffing.com',
        recipients: latestCfgRecips,
        agentMatch: agInputEl ? agInputEl.value.trim() : (isAnyFi ? '' : 'Jeneza'),
        sendHour: hrInputEl ? Number(hrInputEl.value) : cfg.sendHour,
        timezone: tzInputEl ? tzInputEl.value : 'America/Los_Angeles',
        eodEmailWebhookUrl: enteredHook
      }, wfId);
      return { ok: !(resCfg && resCfg.rejectedContractBridgeUrl), cfg: resCfg };
    };
    document.getElementById('form-eod-cfg').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var sv = saveEodFormFromInputs();
      if (!sv.ok) return;
      Solari.UI.showToast('Saved ' + eodLabel + ' EOD auto-email configuration (' + (sv.cfg.recipients || []).length + ' recipient(s)).');
      openEodEmailModal(null, wfId);
    });
    document.getElementById('eod-send-sample-btn').addEventListener('click', function () {
      var latestEodS = isAnyFi
        ? Solari.Views.Reporting.buildFinalInspectionEodReport(Solari.Store.getState(), { track: fiTrackKey, workflowId: wfId })
        : Solari.Views.Reporting.buildEodReport(Solari.Store.getState());
      Solari.UI.showToast('Sending sample ' + eodLabel + ' EOD report to jp@solaristaffing.com only...');
      Solari.Store.sendEodReportEmail(Object.assign({}, latestEodS, { workflowId: wfId, trigger: 'sample', sampleOnly: true, recipients: ['jp@solaristaffing.com'] })).then(function (resSample) {
        if (resSample && resSample.ok && resSample.emailSent) {
          Solari.UI.showToast('Sample EOD sent to jp@solaristaffing.com via ' + (resSample.provider === 'cloudflare_email_service' ? 'Cloudflare Email' : (resSample.provider || 'mailer')) + '!');
        }
        openEodEmailModal(resSample, wfId);
      });
    });
    document.getElementById('eod-send-modal-btn').addEventListener('click', function () {
      var sv = saveEodFormFromInputs();
      if (!sv.ok) return;
      var latestEod = isAnyFi
        ? Solari.Views.Reporting.buildFinalInspectionEodReport(Solari.Store.getState(), { track: fiTrackKey, workflowId: wfId })
        : Solari.Views.Reporting.buildEodReport(Solari.Store.getState());
      Solari.UI.showToast('Sending ' + eodLabel + ' EOD Report to ' + (sv.cfg.recipients || []).join(', ') + '...');
      Solari.Store.sendEodReportEmail(Object.assign({}, latestEod, { workflowId: wfId, trigger: 'manual' })).then(function (resSend) {
        openEodEmailModal(resSend, wfId);
      });
    });
  }

  function openReportingDeleteModal() {
    if (!Solari.Views.Reporting || !Solari.Store) return;
    if (!Solari.Store.isSupervisorOrUp || !Solari.Store.isSupervisorOrUp()) {
      Solari.UI.showToast('Only Supervisors and above can delete reporting data.');
      return;
    }
    var state = Solari.Store.getState();
    var uiSt = Solari.Views.Reporting.getUiState ? Solari.Views.Reporting.getUiState() : {};
    var activeWf = uiSt.selectedWfId || 'All';
    var wfLabel = Solari.Views.Reporting.getWorkflowMetaLabel ? Solari.Views.Reporting.getWorkflowMetaLabel(activeWf) : activeWf;
    var filteredRows = Solari.Views.Reporting.getFilteredTransactions ? Solari.Views.Reporting.getFilteredTransactions(state) : [];
    var allUnified = Solari.Views.Reporting.getUnifiedTransactions ? Solari.Views.Reporting.getUnifiedTransactions(state) : [];
    var wfAllRows = activeWf === 'All'
      ? allUnified
      : allUnified.filter(function (tx) { return tx && tx.workflowId === activeWf; });
    var countBySrc = function (arr) {
      var c = { invoicing: 0, workflow: 0, fiOutbound: 0 };
      (arr || []).forEach(function (tx) {
        if (!tx) return;
        if (tx.sourceType === 'invoicing') c.invoicing++;
        else if (tx.sourceType === 'fi-outbound') c.fiOutbound++;
        else c.workflow++;
      });
      return c;
    };
    var fBreak = countBySrc(filteredRows);
    var wBreak = countBySrc(wfAllRows);
    var escDel = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };

    Solari.UI.openModal(
      'Delete Reporting Data · ' + escDel(wfLabel),
      '<form id="form-rep-delete-data" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="padding:10px 12px; border-radius:8px; background:#fef2f2; border:1px solid #fecaca; color:#991b1b; font-size:12.5px;">' +
          '<strong>Permanent Cloud Deletion:</strong> Deleted reporting records are removed from the ERP and synced to Cloudflare D1/KV so they will not reappear on reload.' +
        '</div>' +
        '<div style="display:flex; flex-direction:column; gap:8px;">' +
          '<label style="display:flex; align-items:flex-start; gap:8px; padding:10px 12px; border:1px solid var(--border); border-radius:8px; cursor:pointer;">' +
            '<input type="radio" name="rep-del-scope" value="filtered" checked style="margin-top:3px;" />' +
            '<div style="font-size:12.5px;">' +
              '<div><strong>Delete Currently Filtered Records (' + filteredRows.length + ')</strong></div>' +
              '<div style="font-size:11.5px; color:var(--text-muted);">Matches your active Workflow, Date Range, Agent, and Status filters (Invoicing: ' + fBreak.invoicing + ' &middot; Workflow Logs: ' + fBreak.workflow + ' &middot; FI Outbound Activity: ' + fBreak.fiOutbound + ').</div>' +
            '</div>' +
          '</label>' +
          '<label style="display:flex; align-items:flex-start; gap:8px; padding:10px 12px; border:1px solid #fecaca; background:rgba(254,242,242,0.4); border-radius:8px; cursor:pointer;">' +
            '<input type="radio" name="rep-del-scope" value="workflow" style="margin-top:3px;" />' +
            '<div style="font-size:12.5px;">' +
              '<div style="color:#b91c1c;"><strong>Clear ALL "' + escDel(wfLabel) + '" Reporting Data (' + wfAllRows.length + ')</strong></div>' +
              '<div style="font-size:11.5px; color:var(--text-muted);">Clears every historical record for ' + escDel(wfLabel) + ' regardless of date or agent filter (Invoicing: ' + wBreak.invoicing + ' &middot; Workflow Logs: ' + wBreak.workflow + ' &middot; FI Outbound Activity: ' + wBreak.fiOutbound + ').</div>' +
            '</div>' +
          '</label>' +
        '</div>' +
        '<div class="form-group" id="rep-del-confirm-wrap">' +
          '<label class="form-label" for="rep-del-confirm-input">Type <code>DELETE</code> to confirm permanent removal</label>' +
          '<input id="rep-del-confirm-input" class="input" type="text" placeholder="DELETE" autocomplete="off" required />' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" id="rep-del-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-danger" id="rep-del-submit">&#128465; Permanently Delete Data</button>' +
        '</div>' +
      '</form>'
    );
    var cancelBtn = document.getElementById('rep-del-cancel');
    if (cancelBtn) cancelBtn.addEventListener('click', Solari.UI.closeModal);
    var formEl = document.getElementById('form-rep-delete-data');
    if (formEl) {
      formEl.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var confirmInput = document.getElementById('rep-del-confirm-input');
        if (!confirmInput || String(confirmInput.value || '').trim().toUpperCase() !== 'DELETE') {
          Solari.UI.showToast('Please type DELETE to confirm permanent removal.');
          return;
        }
        var scopeRadio = formEl.querySelector('input[name="rep-del-scope"]:checked');
        var scopeVal = scopeRadio ? scopeRadio.value : 'filtered';
        var res;
        if (scopeVal === 'workflow') {
          res = Solari.Store.clearWorkflowReportingData(activeWf);
        } else {
          res = filteredRows.length ? Solari.Store.deleteReportingRecords(filteredRows) : { ok: true, deletedCount: 0 };
        }
        if (res && res.ok) {
          if (Solari.Views.Reporting.clearSelectedTx) Solari.Views.Reporting.clearSelectedTx();
          Solari.UI.closeModal();
          Solari.UI.showToast(res.deletedCount > 0 ? ('Deleted ' + res.deletedCount + ' reporting record(s) from ' + wfLabel + '.') : 'No matching reporting records to delete.');
          Solari.UI.renderAll();
        } else {
          Solari.UI.showToast((res && res.error) || 'Failed to delete reporting data.');
        }
      });
    }
  }

  function openReportingDrilldownModal(spec) {
    if (!Solari.Views.Reporting || !Solari.Views.Reporting.getPivotDrilldownRows) return;
    var state = Solari.Store.getState();
    var res = Solari.Views.Reporting.getPivotDrilldownRows(state, spec || {});
    var uiSt = Solari.Views.Reporting.getUiState ? Solari.Views.Reporting.getUiState() : {};
    var clientSafe = Boolean(uiSt && uiSt.clientSafeMode);
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var escD = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var rows = res.rows || [];
    var canDelDrill = Boolean(Solari.Store && Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp());
    var rowsHtml = rows.slice(0, 150).map(function (tx) {
      var dtStr = tx.completedAt ? (Solari.Time.getDateKeyInZone(tx.completedAt, tz) + ' ' + Solari.Time.formatTimeInZone(tx.completedAt, tz, false)) : (tx.dateUs || '—');
      return '<tr>' +
        '<td class="tabular"><strong>' + escD(tx.refNumber) + '</strong></td>' +
        '<td><strong>' + escD(tx.coreStatus || tx.status) + '</strong></td>' +
        '<td>' + escD(tx.disposition || tx.status) + '</td>' +
        '<td>' + escD(tx.schedulingChannel || '—') + '</td>' +
        '<td class="tabular">' + escD(tx.targetDate || '—') + '</td>' +
        (clientSafe ? '' : '<td>' + escD(tx.agentName) + '</td>') +
        '<td class="tabular">' + (tx.handlingSec ? (tx.handlingSec + 's') : '—') + (tx.isOutlier ? ' <span class="rep-outlier-pill">!</span>' : '') + '</td>' +
        '<td class="tabular" style="font-size:11px; color:var(--text-muted); white-space:nowrap;">' + escD(dtStr) + '</td>' +
        '<td style="white-space:nowrap;"><button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + escD(tx.id) + '">Inspect</button>' + (canDelDrill ? ' <button type="button" class="rep-delete-btn" data-action="rep-delete-row" data-tx-id="' + escD(tx.id) + '" title="Delete this record">&#128465;</button>' : '') + '</td>' +
      '</tr>';
    }).join('');
    Solari.UI.openModal(
      escD(res.title || 'Drill-Down Records') + ' (' + rows.length + ')',
      '<div style="display:flex; flex-direction:column; gap:10px;">' +
        (res.subtitle ? '<div style="font-size:12px; color:var(--text-muted);">' + escD(res.subtitle) + '</div>' : '') +
        '<div class="table-wrap" style="max-height:440px; overflow:auto;"><table>' +
          '<thead><tr><th>Job #</th><th>Core Status</th><th>Disposition</th><th>Channel</th><th>Target Date</th>' + (clientSafe ? '' : '<th>Agent</th>') + '<th>AHT</th><th>Completed</th><th>QA</th></tr></thead>' +
          '<tbody>' + (rowsHtml || '<tr><td colspan="' + (clientSafe ? 8 : 9) + '" class="empty-state">No matching records.</td></tr>') + '</tbody>' +
        '</table></div>' +
        (rows.length > 150 ? '<div style="font-size:11px; color:var(--text-muted);">Showing first 150 of ' + rows.length + ' matching records.</div>' : '') +
        '<div class="modal-actions"><button type="button" class="btn btn-secondary" id="rep-drill-close">Close</button></div>' +
      '</div>'
    );
    var closeBtn = document.getElementById('rep-drill-close');
    if (closeBtn) closeBtn.addEventListener('click', Solari.UI.closeModal);
  }

  function collectOffboardingFormPayload() {
    var form = document.getElementById('form-emp-offboarding');
    if (!form) return null;
    var accts = [];
    var cbs = form.querySelectorAll('.offb-acct-cb:checked');
    for (var i = 0; i < cbs.length; i++) accts.push(cbs[i].value);
    var intChecks = [];
    var icbs = form.querySelectorAll('.offb-int-cb:checked');
    for (var j = 0; j < icbs.length; j++) intChecks.push(icbs[j].value);
    return {
      clientName: form.dataset.client || 'iPermit',
      clientEmail: (document.getElementById('offb-client-email') || {}).value || '',
      workflowLabel: (document.getElementById('offb-workflow') || {}).value || '',
      reported: (document.getElementById('offb-reported') || {}).value || '',
      effectiveDate: (document.getElementById('offb-effective') || {}).value || '',
      reason: (document.getElementById('offb-reason') || {}).value || 'Resignation',
      pronoun: (document.getElementById('offb-pronoun') || {}).value || 'their',
      urgency: (document.getElementById('offb-urgency') || {}).value || 'Immediate',
      handoverContact: (document.getElementById('offb-handover') || {}).value || '',
      extraNotes: (document.getElementById('offb-extra-notes') || {}).value || '',
      accounts: accts,
      internalChecklist: intChecks
    };
  }

  function refreshOffboardingPreviewFromForm() {
    var form = document.getElementById('form-emp-offboarding');
    var pre = document.getElementById('offb-email-preview');
    if (!form || !pre || !Solari.Store || !Solari.Store.buildOffboardingEmailPayload) return;
    var empId = form.dataset.empId || '';
    var emp = (Solari.Store.getState().employees || []).find(function (e) { return e && e.id === empId; });
    if (!emp) return;
    var payload = collectOffboardingFormPayload();
    var built = Solari.Store.buildOffboardingEmailPayload(emp, payload);
    pre.textContent = built.plainText || '';
  }

  function renderFiFullDetailsSectionsHtml(raw, txMeta, tz) {
    var r = raw || {};
    var m = txMeta || {};
    var escF = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var valOr = function (v) { var s = String(v == null ? '' : v).trim(); return s ? escF(s) : '<span style="color:var(--text-muted);">&mdash;</span>'; };
    var tagsArr = Array.isArray(r.tags) ? r.tags.filter(Boolean) : [];
    var tagsHtml = tagsArr.length
      ? tagsArr.map(function (tg) { return '<span class="status-pill status-out" style="font-size:10.5px; padding:2px 7px; margin:2px 4px 2px 0;">' + escF(tg) + '</span>'; }).join('')
      : '<span style="color:var(--text-muted);">None</span>';
    var startedAt = Number(m.startedAt || r.startedAt || r.createdAt || 0);
    var completedAt = Number(m.completedAt || r.completedAt || r.createdAt || 0);
    var hSec = Number(m.handlingSec != null ? m.handlingSec : (r.handlingSec || 0));
    var fmtTs = function (ms) { return ms ? (Solari.Time.getDateKeyInZone(ms, tz) + ' ' + Solari.Time.formatTimeInZone(ms, tz, true)) : '—'; };
    var boolPill = function (b, lbl) {
      return '<span class="status-pill ' + (b ? 'status-in' : 'status-out') + '" style="font-size:10.5px; padding:2px 7px; margin:2px 4px 2px 0;">' + (b ? '✓ ' : '○ ') + escF(lbl) + '</span>';
    };
    return '' +
      '<div style="display:flex; flex-direction:column; gap:10px; font-size:12px;">' +
        '<div style="padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); display:grid; grid-template-columns:1fr 1fr; gap:6px;">' +
          '<div><strong>Job #:</strong> <span class="tabular" style="font-weight:800;">#' + escF(r.jobNumber || r.caseNumber || m.refNumber || '—') + '</span></div>' +
          '<div><strong>Locked Date (PT):</strong> <span class="tabular">' + valOr(r.lockedDate || m.dateUs) + '</span></div>' +
          '<div><strong>Agent:</strong> ' + valOr((m.agentName || r.employeeName || '') + ((m.agentEmail || r.agentEmail) ? (' (' + (m.agentEmail || r.agentEmail) + ')') : '')) + '</div>' +
          '<div><strong>Handle Time (AHT):</strong> <span class="tabular">' + escF(hSec) + 's</span>' + (m.isOutlier ? ' <span class="rep-outlier-pill">Outlier</span>' : '') + '</div>' +
          '<div><strong>Start Time:</strong> <span class="tabular">' + escF(fmtTs(startedAt)) + '</span></div>' +
          '<div><strong>Completion Time:</strong> <span class="tabular">' + escF(fmtTs(completedAt)) + '</span></div>' +
          '<div><strong>Instance Id:</strong> <code class="tabular">' + escF(m.instanceId || r.instanceId || r.id || '—') + '</code></div>' +
          '<div><strong>Client / Workflow:</strong> ' + escF((m.clientName || r.clientName || 'iPermit') + ' · ' + (m.workflowName || r.workflowName || 'Final Inspection')) + '</div>' +
        '</div>' +

        '<div style="padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--surface);">' +
          '<div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.05em; color:#1e3a8a; margin-bottom:6px;">Homeowner &amp; Contractor Information</div>' +
          '<div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">' +
            '<div><strong>Homeowner Name:</strong> ' + valOr(r.homeownerName || r.homeowner) + '</div>' +
            '<div><strong>Contractor Code:</strong> <span class="tabular">' + valOr(r.contractorCode) + '</span></div>' +
            '<div style="grid-column:1 / -1;"><strong>Property Address:</strong> ' + valOr(r.address || r.streetAddress) + '</div>' +
            '<div><strong>Phone Number:</strong> <span class="tabular">' + valOr(r.phoneNumber || r.contactPhone || r.phone) + '</span></div>' +
            '<div><strong>Homeowner Email:</strong> ' + valOr(r.email) + '</div>' +
          '</div>' +
        '</div>' +

        '<div style="padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--surface);">' +
          '<div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.05em; color:#1e3a8a; margin-bottom:6px;">Inspection Details, Site Prep &amp; Scheduling</div>' +
          '<div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">' +
            '<div><strong>Permit #:</strong> <span class="tabular">' + valOr(r.permitNumber) + '</span></div>' +
            '<div><strong>Permit Status:</strong> ' + valOr(r.permitStatus) + '</div>' +
            '<div><strong>Job Source:</strong> ' + valOr(r.jobSource || m.jobSource) + '</div>' +
            '<div><strong>Inspection Type:</strong> ' + valOr(r.inspectionType || m.inspectionType) + '</div>' +
            '<div><strong>Scheduling Channel:</strong> ' + valOr(r.schedulingChannel || m.schedulingChannel) + '</div>' +
            '<div><strong>Confirmation Method:</strong> ' + valOr(r.confirmationMethod) + '</div>' +
            '<div><strong>Preferred Date:</strong> <span class="tabular">' + valOr(r.preferredDate || m.targetDate) + '</span></div>' +
            '<div><strong>Backup Date (2nd Avail.):</strong> <span class="tabular">' + valOr(r.backupDate) + '</span></div>' +
            '<div><strong>Ladder:</strong> ' + valOr(r.ladder) + '</div>' +
            '<div><strong>System Location:</strong> ' + valOr(r.systemLocation) + '</div>' +
            '<div><strong>Gate Code / Access:</strong> ' + valOr(r.gateCode) + '</div>' +
            '<div><strong>Inspector Required:</strong> ' + valOr(r.inspectorRequired) + '</div>' +
            (r.scopeOfWork ? '<div style="grid-column:1 / -1;"><strong>Scope of Work:</strong> ' + escF(r.scopeOfWork) + '</div>' : '') +
            '<div><strong>Core Status:</strong> ' + valOr(m.coreStatus || r.status) + '</div>' +
            '<div><strong>Disposition:</strong> <strong>' + valOr(r.disposition || m.disposition || r.status) + '</strong></div>' +
            '<div style="grid-column:1 / -1;"><strong>Job Tags:</strong> ' + tagsHtml + '</div>' +
          '</div>' +
        '</div>' +

        '<div style="padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--surface);">' +
          '<div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.05em; color:#1e3a8a; margin-bottom:6px;">Follow-Up &amp; Verification Checklist</div>' +
          '<div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:6px;">' +
            '<div><strong>Follow-Up Required:</strong> ' + (r.needsFollowUp ? (r.followUpResolved ? '<span style="color:#047857; font-weight:700;">✓ Resolved</span>' : '<span style="color:#b45309; font-weight:700;">🔔 Open Follow-Up</span>') : 'No') + '</div>' +
            '<div><strong>Follow-Up Due Date:</strong> <span class="tabular">' + valOr(r.followUpDueDate) + '</span></div>' +
            (r.followUpReason ? '<div style="grid-column:1 / -1;"><strong>Follow-Up Reason:</strong> ' + escF(r.followUpReason) + '</div>' : '') +
          '</div>' +
          '<div>' +
            boolPill(Boolean(r.callLogVerified), 'Call Log Verified') +
            boolPill(Boolean(r.proofUploaded), 'Proof Uploaded') +
            boolPill(Boolean(r.externalNotesDone), 'External Notes Done') +
            boolPill(Boolean(r.homeownerNotified), 'Homeowner Notified') +
          '</div>' +
        '</div>' +

        (r.summaryNotes
          ? '<div style="padding:10px 12px; border-radius:8px; border:1px solid #bfdbfe; background:#eff6ff;">' +
              '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">' +
                '<span style="font-size:11px; font-weight:800; text-transform:uppercase; color:#1e3a8a;">Generated Summary (' + escF(r.summaryTemplate || 'Standard') + ')</span>' +
                '<button type="button" class="btn btn-secondary btn-xs" id="fi-detail-copy-summary">📋 Copy Summary</button>' +
              '</div>' +
              '<div id="fi-detail-summary-text" style="font-size:12px; color:#0f172a; white-space:pre-wrap;">' + escF(r.summaryNotes) + '</div>' +
            '</div>'
          : '') +
      '</div>';
  }

  function openFiJobDetailsModal(logId) {
    var state = Solari.Store.getState();
    var log = (state.workspaceLogs || []).find(function (l) { return l && l.id === logId; });
    if (!log) return Solari.UI.showToast('Final Inspection job record not found.');
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var escL = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var detailsHtml = renderFiFullDetailsSectionsHtml(log, null, tz);
    var notesHtml = '<div style="padding:10px 12px; border-radius:8px; border:1px solid var(--border); background:var(--surface-subtle); font-size:12px;">' +
      '<strong>Call / Execution Notes:</strong><div style="margin-top:4px; white-space:pre-wrap;">' + escL(log.notes || '—') + '</div>' +
    '</div>';
    Solari.UI.openModal(
      'Final Inspection Job Details · #' + escL(log.jobNumber || log.caseNumber || log.id),
      '<div style="display:flex; flex-direction:column; gap:12px; max-height:76vh; overflow-y:auto; padding-right:2px;">' +
        detailsHtml +
        notesHtml +
        '<div class="modal-actions" style="justify-content:space-between; flex-wrap:wrap; gap:8px;">' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-primary btn-xs" id="fi-det-load">Load into Form</button>' +
            ((log.needsFollowUp && !log.followUpResolved) ? '<button type="button" class="btn btn-emerald btn-xs" id="fi-det-resolve">✓ Resolve Follow-Up</button>' : '') +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="fi-det-close">Close</button>' +
        '</div>' +
      '</div>'
    );
    var closeEl = document.getElementById('fi-det-close');
    if (closeEl) closeEl.addEventListener('click', Solari.UI.closeModal);
    var copyBtn = document.getElementById('fi-detail-copy-summary');
    if (copyBtn && log.summaryNotes) {
      copyBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(log.summaryNotes).then(function () { Solari.UI.showToast('Copied inspection summary!'); });
        }
      });
    }
    var loadEl = document.getElementById('fi-det-load');
    if (loadEl) {
      loadEl.addEventListener('click', function () {
        Solari.UI.closeModal();
        if (Solari.Views.Workspace) {
          if (Solari.Views.Workspace.resetFiDrafts) Solari.Views.Workspace.resetFiDrafts();
          if (Solari.Views.Workspace.setFiSubWorkflow) Solari.Views.Workspace.setFiSubWorkflow('standard');
          if (Solari.Views.Workspace.setFiEditingLogId) Solari.Views.Workspace.setFiEditingLogId(log.id);
          if (Solari.Views.Workspace.setFiSelectedTags) Solari.Views.Workspace.setFiSelectedTags(log.tags || []);
          Solari.UI.renderAll();
          Solari.UI.showToast('Loaded Job #' + (log.jobNumber || log.caseNumber) + ' into Final Inspection form.');
        }
      });
    }
    var resEl = document.getElementById('fi-det-resolve');
    if (resEl) {
      resEl.addEventListener('click', function () {
        Solari.Store.resolveFiFollowUp(log.id, 'Resolved from Tracker Ledger Job Details');
        Solari.UI.closeModal();
        Solari.UI.showToast('Marked Follow-Up resolved for Job #' + (log.jobNumber || log.caseNumber) + '.');
        Solari.UI.renderAll();
      });
    }
  }

  function refreshWisePayrollState() {
    if (!(Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp()) || !Solari.Views.Payroll) return;
    if (!Solari.Store.getWisePayrollStatus || !Solari.Store.getWisePayrollBatches) return;
    Promise.all([
      Solari.Store.getWisePayrollStatus(),
      Solari.Store.getWisePayrollBatches()
    ]).then(function (arr) {
      var stRes = arr[0];
      var bRes = arr[1];
      Solari.Views.Payroll.setWiseState({
        wiseStatus: stRes && stRes.ok ? stRes : null,
        wiseBatches: bRes && bRes.ok && Array.isArray(bRes.batches) ? bRes.batches : [],
        wisePaidMap: bRes && bRes.ok && bRes.paidMap ? bRes.paidMap : {}
      });
      if (Solari.UI && Solari.UI.getView && Solari.UI.getView() === 'emp-payroll') {
        Solari.UI.renderAll();
      }
    });
  }

  function openWiseRecipientsModal() {
    var escH = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    Solari.UI.openModal('🔄 Wise Recipients — Sync & Validate (Phase 2)', '<div class="muted" style="padding:18px; text-align:center;">Loading active employee Wise payout profiles…</div>', { wide: true });
    var fetchFn = Solari.Store.fetchWiseRecipients ? Solari.Store.fetchWiseRecipients() : Promise.resolve({ ok: false });
    fetchFn.then(function (rRes) {
      var st = Solari.Store.getState();
      var banks = (Solari.Store && Solari.Store.WISE_PH_BANKS) || [];
      var isLiveSb = Boolean(rRes && rRes.liveSandboxConfigured);
      var remoteList = (rRes && Array.isArray(rRes.recipients)) ? rRes.recipients : [];
      var emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      var activeEmps = (st.employees || []).filter(function (e) {
        return e && String(e.status || 'Active').toLowerCase() === 'active';
      }).slice().sort(function (a, b) {
        return String(a.name || a.id).localeCompare(String(b.name || b.id));
      });
      var rs = Solari.Store.getWiseReadinessSummary ? Solari.Store.getWiseReadinessSummary(st) : null;
      var rowsHtml = activeEmps.map(function (emp) {
        var legacyAcct = String(emp.wiseAccount || '').trim();
        var curEmail = String(emp.wiseEmail || (emailRe.test(legacyAcct) ? legacyAcct : '')).trim();
        var curMode = String(emp.wisePayoutMode || (emp.wiseBankCode ? 'ph_bank' : 'wise_email')).trim();
        if (curMode !== 'wise_email' && curMode !== 'ph_bank' && curMode !== 'exclude') curMode = 'wise_email';
        var curCurr = String(emp.wiseTargetCurrency || 'PHP').toUpperCase() === 'USD' ? 'USD' : 'PHP';
        var curBank = String(emp.wiseBankCode || '').trim();
        var curAcct = String(emp.wiseAccountNumber || '').trim();
        var rcptId = String(emp.wiseRecipientId || '').trim();
        var statusHtml = curMode === 'exclude'
          ? '<span class="status-pill status-out" style="font-size:10px;">⊘ Excluded</span>'
          : (rcptId
              ? '<span class="status-pill status-in" style="font-size:10px;" title="' + escH(rcptId) + '">✓ ' + escH(rcptId.length > 14 ? rcptId.slice(0, 14) + '…' : rcptId) + '</span>'
              : (emp.wiseLastError
                  ? '<span class="status-pill status-late" style="font-size:10px;" title="' + escH(emp.wiseLastError) + '">⚠ Error</span>'
                  : ((curMode === 'ph_bank' && curBank && curAcct.replace(/\D+/g, '').length >= 8) || (curMode === 'wise_email' && emailRe.test(curEmail))
                      ? '<span class="status-pill status-billable" style="font-size:10px;">⚡ Ready</span>'
                      : '<span class="status-pill status-break" style="font-size:10px;">Missing</span>')));
        var bankOpts = '<option value="">— Select —</option>' + banks.map(function (b) {
          return '<option value="' + escH(b.code) + '"' + (curBank === b.code ? ' selected' : '') + '>' + escH(b.label) + '</option>';
        }).join('');
        return '<tr class="wr-row" data-emp-id="' + escH(emp.id) + '">' +
          '<td><strong>' + escH(emp.name || emp.id) + '</strong><div class="muted" style="font-size:11px;">' + escH(emp.employeeId || emp.id) + (legacyAcct && !emailRe.test(legacyAcct) ? ' · Tag: <code>' + escH(legacyAcct) + '</code>' : '') + '</div></td>' +
          '<td><select class="select wr-mode" style="padding:4px 6px; font-size:11.5px; min-width:128px;">' +
            '<option value="wise_email"' + (curMode === 'wise_email' ? ' selected' : '') + '>Wise Email</option>' +
            '<option value="ph_bank"' + (curMode === 'ph_bank' ? ' selected' : '') + '>PH Bank / e-Wallet</option>' +
            '<option value="exclude"' + (curMode === 'exclude' ? ' selected' : '') + '>Exclude</option>' +
          '</select></td>' +
          '<td><input type="email" class="input wr-email" value="' + escH(curEmail) + '" placeholder="email@domain.com" style="padding:4px 6px; font-size:11.5px; min-width:165px;" /></td>' +
          '<td><select class="select wr-currency" style="padding:4px 6px; font-size:11.5px; width:68px;">' +
            '<option value="PHP"' + (curCurr === 'PHP' ? ' selected' : '') + '>PHP</option>' +
            '<option value="USD"' + (curCurr === 'USD' ? ' selected' : '') + '>USD</option>' +
          '</select></td>' +
          '<td><select class="select wr-bank" style="padding:4px 6px; font-size:11.5px; min-width:140px;">' + bankOpts + '</select></td>' +
          '<td><input type="text" class="input tabular wr-acct" value="' + escH(curAcct) + '" placeholder="Account / Mobile #" style="padding:4px 6px; font-size:11.5px; min-width:120px;" /></td>' +
          '<td>' + statusHtml + '</td>' +
        '</tr>';
      }).join('');

      var html = '<form id="form-wise-recipients-sync" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:12px;">' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            '<span class="status-pill ' + (isLiveSb ? 'status-in' : 'status-billable') + '" style="font-size:11px;">' + (isLiveSb ? '🟢 Wise Sandbox API Connected' : '🧪 Sandbox Dry-Run Simulator') + '</span>' +
            (rs ? '<span>✓ <strong>' + rs.verifiedCount + '</strong> Verified · ⚡ <strong>' + rs.readyToSyncCount + '</strong> Ready · ⚠ <strong>' + rs.missingCount + '</strong> Missing · ⊘ <strong>' + rs.excludedCount + '</strong> Excluded</span>' : '') +
          '</div>' +
          '<span class="muted" style="font-size:11px;">' + (isLiveSb ? ('Wise API accounts found: ' + remoteList.length) : 'Wise API accepts Email or PH Bank/e-Wallet (not raw @wisetag).') + '</span>' +
        '</div>' +
        '<div class="table-wrap" style="max-height:380px; overflow-y:auto;"><table>' +
          '<thead><tr><th>Employee</th><th>Mode</th><th>Wise Email</th><th>Cur.</th><th>PH Bank / e-Wallet</th><th>Account #</th><th>Status</th></tr></thead>' +
          '<tbody>' + (rowsHtml || '<tr><td colspan="7" class="empty-state">No active employees found.</td></tr>') + '</tbody>' +
        '</table></div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary" data-action="close-modal">Close</button>' +
          '<button type="submit" class="btn btn-emerald">✓ Save &amp; Validate Eligible Recipients</button>' +
        '</div>' +
      '</form>';
      Solari.UI.openModal('🔄 Wise Recipients — Sync & Validate (Phase 2)', html, { wide: true });
      var formEl = document.getElementById('form-wise-recipients-sync');
      if (formEl) {
        formEl.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var empRows = Array.prototype.map.call(formEl.querySelectorAll('tr.wr-row'), function (tr) {
            return {
              employeeId: tr.dataset.empId,
              wisePayoutMode: (tr.querySelector('.wr-mode') || {}).value || 'wise_email',
              wiseEmail: ((tr.querySelector('.wr-email') || {}).value || '').trim(),
              wiseTargetCurrency: (tr.querySelector('.wr-currency') || {}).value || 'PHP',
              wiseBankCode: (tr.querySelector('.wr-bank') || {}).value || '',
              wiseAccountNumber: ((tr.querySelector('.wr-acct') || {}).value || '').trim()
            };
          });
          var submitBtn = formEl.querySelector('button[type="submit"]');
          if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '⏳ Saving & Validating…'; }
          empRows.forEach(function (row) {
            if (Solari.Store.updateEmployeeWiseProfile) Solari.Store.updateEmployeeWiseProfile(row.employeeId, row);
          });
          Solari.Store.syncWiseRecipients({ employees: empRows }).then(function (sRes) {
            if (!sRes || !sRes.ok) {
              if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '✓ Save & Validate Eligible Recipients'; }
              Solari.UI.showToast((sRes && sRes.error) || 'Failed to sync Wise recipients.');
              return;
            }
            (sRes.results || []).forEach(function (r) {
              if (Solari.Store.updateEmployeeWiseProfile) {
                Solari.Store.updateEmployeeWiseProfile(r.employeeId, {
                  wisePayoutMode: r.wisePayoutMode,
                  wiseEmail: r.wiseEmail,
                  wiseTargetCurrency: r.wiseTargetCurrency,
                  wiseBankCode: r.wiseBankCode,
                  wiseAccountNumber: r.wiseAccountNumber,
                  wiseRecipientId: r.wiseRecipientId || '',
                  wiseRecipientStatus: r.status || '',
                  wiseVerifiedAt: r.wiseVerifiedAt || null,
                  wiseLastError: r.error || ''
                });
              }
            });
            refreshWisePayrollState();
            Solari.UI.renderAll();
            Solari.UI.showToast(
              'Wise Recipients synced: ' + (sRes.verifiedCount || 0) + ' verified, ' +
              (sRes.excludedCount || 0) + ' excluded, ' +
              (sRes.failedCount || 0) + ' missing/invalid.'
            );
            openWiseRecipientsModal();
          });
        });
      }
    });
  }

  function openWiseSingleTransferModal(opts) {
    var o = opts || {};
    var st = Solari.Store.getState();
    var emp = (st.employees || []).find(function (e) { return e && e.id === o.empId; });
    if (!emp) return Solari.UI.showToast('Employee not found for Wise transfer.');
    var cutoffKey = o.cutoffKey || (Solari.Views.Payroll.getState && Solari.Views.Payroll.getState().cutoffKey) || '';
    var cutoffLabel = o.cutoffLabel || cutoffKey || 'Current Pay Period';
    var paystubId = o.paystubId || ((emp.employeeId || emp.id) + '-' + (cutoffKey.split('::')[1] || new Date().toISOString().slice(0, 10)));
    var amountPhp = Math.max(0, Math.round(Number(o.amountPhp || 0) * 100) / 100);
    var item = {
      paystubId: paystubId,
      employeeId: emp.id,
      employeeCode: emp.employeeId || emp.id,
      employeeName: emp.name || emp.id,
      wiseAccount: String(emp.wiseAccount || '').trim(),
      wisePayoutMode: String(emp.wisePayoutMode || '').trim(),
      wiseEmail: String(emp.wiseEmail || '').trim(),
      wiseTargetCurrency: String(emp.wiseTargetCurrency || 'PHP').trim(),
      wiseBankCode: String(emp.wiseBankCode || '').trim(),
      wiseAccountNumber: String(emp.wiseAccountNumber || '').trim(),
      wiseRecipientId: String(emp.wiseRecipientId || '').trim(),
      amountPhp: amountPhp
    };
    Solari.UI.openModal('💸 1-Click Wise Transfer · ' + (emp.name || emp.id), '<div class="muted" style="padding:18px; text-align:center;">Preparing Wise quote &amp; recipient verification check…</div>');
    var renderSingle = function (cur) {
      Solari.Store.previewWisePayrollBatch({
        cutoffKey: cutoffKey,
        cutoffLabel: cutoffLabel,
        sourceCurrency: cur,
        items: [item]
      }).then(function (res) {
        if (!res || !res.ok || !res.items || !res.items[0]) {
          return Solari.UI.openModal('💸 Wise Transfer Error', '<div style="padding:14px; color:var(--rose);">' + String((res && res.error) || 'Failed to preview transfer.').replace(/</g, '&lt;') + '</div>');
        }
        var escH = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
        var it = res.items[0];
        var isLiveSb = Boolean(res.liveSandboxConfigured);
        var hasDest = Boolean(it.wiseRecipientId || it.wiseEmail || (it.wiseBankCode && it.wiseAccountNumber) || it.wiseAccount);
        var isExcluded = Boolean(it.excluded || it.wisePayoutMode === 'exclude');
        var badge = it.alreadyPaid
          ? '<span class="status-pill status-in">✓ Already Paid (Locked)</span>'
          : (isExcluded
              ? '<span class="status-pill status-out">⊘ Excluded from Wise Payroll</span>'
              : (!hasDest
                  ? '<span class="status-pill status-late">⚠ Missing Wise Recipient Info</span>'
                  : (amountPhp <= 0
                      ? '<span class="status-pill status-out">₱0.00 Net Payout</span>'
                      : (it.wiseRecipientId
                          ? '<span class="status-pill status-in">✓ Verified Recipient</span>'
                          : '<span class="status-pill status-break">Unverified Recipient</span>'))));
        var destText = isExcluded
          ? 'Excluded'
          : (it.wiseRecipientId
              ? ((it.wiseEmail || (it.wiseBankCode ? (it.wiseBankCode + ' ••' + String(it.wiseAccountNumber || '').slice(-4)) : it.wiseAccount) || '') + ' (ID: ' + it.wiseRecipientId + ')')
              : (it.wiseEmail || (it.wiseBankCode && it.wiseAccountNumber ? (it.wiseBankCode + ' · ' + it.wiseAccountNumber) : it.wiseAccount) || 'Not configured yet'));
        var html = '<form id="form-wise-single-send" style="display:flex; flex-direction:column; gap:12px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:9px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border);">' +
            '<span class="status-pill ' + (isLiveSb ? 'status-in' : 'status-billable') + '" style="font-size:11px;">' + (isLiveSb ? '🟢 Wise Sandbox API Connected' : '🧪 Sandbox Dry-Run Simulator') + '</span>' +
            '<label style="display:flex; gap:6px; align-items:center; font-size:12px;">Source: <select id="wise-single-src-cur" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' +
              '<option value="USD"' + (res.sourceCurrency === 'USD' ? ' selected' : '') + '>USD</option>' +
              '<option value="PHP"' + (res.sourceCurrency === 'PHP' ? ' selected' : '') + '>PHP</option>' +
            '</select></label>' +
          '</div>' +
          '<div class="card" style="margin:0; padding:12px; display:flex; flex-direction:column; gap:6px; font-size:12.5px;">' +
            '<div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;"><strong>' + escH(it.employeeName) + ' (' + escH(it.employeeCode) + ')</strong>' + badge + '</div>' +
            '<div class="muted" style="font-size:11.5px;">Paystub ID (Idempotency Key): <code>' + escH(paystubId) + '</code></div>' +
            '<div style="font-size:12px;"><strong>Destination:</strong> ' + escH(destText) + '</div>' +
            '<div style="font-size:12px;"><strong>Pay Period:</strong> ' + escH(cutoffLabel) + '</div>' +
          '</div>' +
          '<div class="grid-3" style="display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:8px;">' +
            '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">Net Payout (PHP)</div><div class="kpi-value tabular" style="font-size:17px;">₱' + amountPhp.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</div></div>' +
            '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">FX / Est. Fee</div><div class="kpi-value tabular" style="font-size:14px;">' + escH(res.fxRate) + ' · ' + escH(res.sourceCurrency) + ' ' + Number(res.estimatedFee || 0).toFixed(2) + '</div></div>' +
            '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">Total Debit</div><div class="kpi-value tabular" style="font-size:17px; color:var(--emerald);">' + escH(res.sourceCurrency) + ' ' + Number(res.totalSourceDebit || 0).toFixed(2) + '</div></div>' +
          '</div>' +
          '<label style="display:flex; gap:8px; align-items:center; font-size:12px; cursor:pointer; padding:8px 10px; border:1px solid var(--border); border-radius:8px;">' +
            '<input type="checkbox" id="wise-single-confirm" required />' +
            '<span>I confirm sending this <strong>' + (isLiveSb ? 'Wise Sandbox API' : 'Sandbox Dry-Run Simulation') + '</strong> transfer for <strong>' + escH(it.employeeName) + '</strong>.</span>' +
          '</label>' +
          '<div class="modal-actions">' +
            ((!it.wiseRecipientId || !hasDest) && !isExcluded ? '<button type="button" class="btn btn-primary" data-action="pr-open-wise-recipients" style="margin-right:auto;">🔄 Manage Recipients</button>' : '') +
            '<button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>' +
            '<button type="submit" class="btn btn-emerald"' + (!it.eligible ? ' disabled' : '') + '>💸 Confirm &amp; Send Transfer</button>' +
          '</div>' +
        '</form>';
        Solari.UI.openModal('💸 1-Click Wise Transfer · ' + (emp.name || emp.id), html);
        var cSel = document.getElementById('wise-single-src-cur');
        if (cSel) cSel.addEventListener('change', function () { renderSingle(cSel.value || 'USD'); });
        var fEl = document.getElementById('form-wise-single-send');
        if (fEl) {
          fEl.addEventListener('submit', function (ev) {
            ev.preventDefault();
            var btn = fEl.querySelector('button[type="submit"]');
            if (btn) { btn.disabled = true; btn.textContent = '⏳ Sending…'; }
            Solari.Store.executeWisePayrollBatch({
              cutoffKey: cutoffKey,
              cutoffLabel: cutoffLabel,
              sourceCurrency: res.sourceCurrency,
              fxRate: res.fxRate,
              items: [it]
            }).then(function (exRes) {
              if (exRes && exRes.ok) {
                if (o.savedPayslipRef && Solari.Store.savePayslip) {
                  var updatedPs = Object.assign({}, o.savedPayslipRef, { paymentStatus: 'Processed & Paid' });
                  Solari.Store.savePayslip(updatedPs);
                } else if (o.draftRef && Solari.Store.savePayslip) {
                  o.draftRef.paymentStatus = 'Processed & Paid';
                  Solari.Store.savePayslip(o.draftRef);
                }
                Solari.UI.closeModal();
                Solari.UI.showToast('Wise transfer sent for ' + (emp.name || emp.id) + ' (' + ((exRes.batch && exRes.batch.id) || '') + ').');
                refreshWisePayrollState();
              } else {
                if (btn) { btn.disabled = false; btn.textContent = '💸 Confirm & Send Transfer'; }
                Solari.UI.showToast((exRes && exRes.error) || 'Wise transfer failed.');
              }
            });
          });
        }
      });
    };
    renderSingle('USD');
  }

  function openWisePayrollBatchModal() {
    var st = Solari.Store.getState();
    var prSt = Solari.Views.Payroll.getState ? Solari.Views.Payroll.getState() : {};
    var co = Solari.Views.Payroll.computeCutoffPayrollData(st, prSt.cutoffKey || '');
    var items = [];
    Object.keys(co.clients || {}).forEach(function (cName) {
      var cNode = co.clients[cName];
      Object.keys(cNode.workflows || {}).forEach(function (wId) {
        var wNode = cNode.workflows[wId];
        Object.keys(wNode.users || {}).forEach(function (uId) {
          var u = wNode.users[uId];
          if (!u || !u.emp) return;
          var amt = Number(u.totalEmpCutoffPayoutPhp !== undefined ? u.totalEmpCutoffPayoutPhp : u.payoutPhp || 0);
          var existing = items.find(function (x) { return x.employeeId === u.emp.id; });
          if (existing) {
            if (amt > existing.amountPhp) existing.amountPhp = amt;
            return;
          }
          items.push({
            paystubId: (u.emp.employeeId || u.emp.id) + '-' + (co.endKey || ''),
            employeeId: u.emp.id,
            employeeCode: u.emp.employeeId || u.emp.id,
            employeeName: u.emp.name || u.emp.id,
            wiseAccount: String(u.emp.wiseAccount || '').trim(),
            wisePayoutMode: String(u.emp.wisePayoutMode || '').trim(),
            wiseEmail: String(u.emp.wiseEmail || '').trim(),
            wiseTargetCurrency: String(u.emp.wiseTargetCurrency || 'PHP').trim(),
            wiseBankCode: String(u.emp.wiseBankCode || '').trim(),
            wiseAccountNumber: String(u.emp.wiseAccountNumber || '').trim(),
            wiseRecipientId: String(u.emp.wiseRecipientId || '').trim(),
            amountPhp: Math.round(amt * 100) / 100
          });
        });
      });
    });

    Solari.UI.openModal('💸 Wise 1-Click Payroll Batch (Sandbox)', '<div class="muted" style="padding:18px; text-align:center;">Preparing Wise Sandbox FX quote &amp; recipient readiness check…</div>', { wide: true });
    var sourceCur = 'USD';
    var renderPreview = function (cur) {
      Solari.Store.previewWisePayrollBatch({
        cutoffKey: co.cutoffKey,
        cutoffLabel: co.cutoffLabel || co.cutoffKey,
        sourceCurrency: cur,
        items: items
      }).then(function (res) {
        if (!res || !res.ok) {
          Solari.UI.openModal('💸 Wise Payroll Batch Error', '<div style="padding:14px; color:var(--rose);">' + String((res && res.error) || 'Failed to preview Wise batch.').replace(/</g, '&lt;') + '</div>');
          return;
        }
        var escH = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
        var isLiveSb = Boolean(res.liveSandboxConfigured);
        var needsRecipientSync = false;
        var rowsHtml = (res.items || []).map(function (it) {
          var disabled = !it.eligible;
          var hasDest = Boolean(it.wiseRecipientId || it.wiseEmail || (it.wiseBankCode && it.wiseAccountNumber) || it.wiseAccount);
          var isExcluded = Boolean(it.excluded || it.wisePayoutMode === 'exclude');
          if (!isExcluded && (!it.wiseRecipientId || !hasDest)) needsRecipientSync = true;
          var statusBadge = it.alreadyPaid
            ? '<span class="status-pill status-in" style="font-size:10px;">Already Paid</span>'
            : (isExcluded
                ? '<span class="status-pill status-out" style="font-size:10px;">⊘ Excluded</span>'
                : (!hasDest
                    ? '<span class="status-pill status-late" style="font-size:10px;">Missing Wise Info</span>'
                    : (Number(it.amountPhp || 0) <= 0
                        ? '<span class="status-pill status-out" style="font-size:10px;">₱0.00</span>'
                        : (it.wiseRecipientId
                            ? '<span class="status-pill status-in" style="font-size:10px;">✓ Verified</span>'
                            : '<span class="status-pill status-break" style="font-size:10px;">Unverified</span>'))));
          var destLabel = isExcluded
            ? '<span class="muted">Excluded from batch</span>'
            : (it.wiseRecipientId
                ? '<strong>' + escH(it.wiseEmail || (it.wiseBankCode ? (it.wiseBankCode + ' ••' + String(it.wiseAccountNumber || '').slice(-4)) : it.wiseAccount) || it.wiseRecipientId) + '</strong><div class="muted" style="font-size:10.5px;">ID: <code>' + escH(it.wiseRecipientId) + '</code></div>'
                : (it.wiseEmail
                    ? escH(it.wiseEmail)
                    : (it.wiseBankCode && it.wiseAccountNumber
                        ? escH(it.wiseBankCode + ' · ' + it.wiseAccountNumber)
                        : (it.wiseAccount ? escH(it.wiseAccount) : '<span class="muted">—</span>'))));
          return '<tr>' +
            '<td><input type="checkbox" class="wise-emp-chk" value="' + escH(it.paystubId) + '"' + (disabled ? ' disabled' : ' checked') + ' /></td>' +
            '<td><strong>' + escH(it.employeeName) + '</strong><div class="muted" style="font-size:11px;">' + escH(it.employeeCode) + '</div></td>' +
            '<td style="font-size:12px;">' + destLabel + '</td>' +
            '<td class="tabular">₱' + Number(it.amountPhp || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</td>' +
            '<td class="tabular">' + escH(res.sourceCurrency) + ' ' + Number(it.sourceAmount || 0).toFixed(2) + '</td>' +
            '<td>' + statusBadge + '</td>' +
          '</tr>';
        }).join('');

        var html = '<form id="form-wise-batch-send" style="display:flex; flex-direction:column; gap:12px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border);">' +
            '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
              '<span class="status-pill ' + (isLiveSb ? 'status-in' : 'status-billable') + '" style="font-size:11px;">' + (isLiveSb ? '🟢 Wise Sandbox API Connected' : '🧪 Sandbox Dry-Run Simulator') + '</span>' +
              '<span style="font-size:12px;">Cut-off: <strong>' + escH(co.cutoffLabel || co.cutoffKey) + '</strong></span>' +
            '</div>' +
            '<label style="display:flex; gap:6px; align-items:center; font-size:12px;">Source: <select id="wise-src-currency" class="select" style="width:auto; padding:4px 8px; font-size:12px;">' +
              '<option value="USD"' + (res.sourceCurrency === 'USD' ? ' selected' : '') + '>USD</option>' +
              '<option value="PHP"' + (res.sourceCurrency === 'PHP' ? ' selected' : '') + '>PHP</option>' +
            '</select></label>' +
          '</div>' +
          '<div class="grid-4" style="display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:8px;">' +
            '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">Eligible Recipients</div><div class="kpi-value tabular" style="font-size:18px;">' + escH(res.eligibleCount) + ' / ' + escH((res.items || []).length) + '</div></div>' +
            '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">Total PHP Payout</div><div class="kpi-value tabular" style="font-size:18px;">₱' + Number(res.totalPhp || 0).toLocaleString('en-US', { minimumFractionDigits: 2 }) + '</div></div>' +
            '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">FX Rate / Fee</div><div class="kpi-value tabular" style="font-size:15px;">' + escH(res.fxRate) + ' · ' + escH(res.sourceCurrency) + ' ' + Number(res.estimatedFee || 0).toFixed(2) + '</div></div>' +
            '<div class="card kpi-card" style="margin:0; padding:8px 10px;"><div class="kpi-label">Est. Total Debit</div><div class="kpi-value tabular" style="font-size:18px; color:var(--emerald);">' + escH(res.sourceCurrency) + ' ' + Number(res.totalSourceDebit || 0).toFixed(2) + '</div></div>' +
          '</div>' +
          '<div class="table-wrap" style="max-height:280px; overflow-y:auto;"><table>' +
            '<thead><tr><th></th><th>Employee</th><th>Wise Account</th><th>Payout (PHP)</th><th>Est. Debit</th><th>Status</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="6" class="empty-state">No payable employees found for this cut-off.</td></tr>') + '</tbody>' +
          '</table></div>' +
          '<label style="display:flex; gap:8px; align-items:center; font-size:12.5px; cursor:pointer; padding:8px 10px; border:1px solid var(--border); border-radius:8px;">' +
            '<input type="checkbox" id="wise-confirm-chk" required />' +
            '<span>I confirm this <strong>' + (isLiveSb ? 'Wise Sandbox API' : 'Sandbox Dry-Run Simulation') + '</strong> batch for cut-off <strong>' + escH(co.cutoffLabel || co.cutoffKey) + '</strong>. (Idempotency locked by <code>paystubId</code>)</span>' +
          '</label>' +
          '<div class="modal-actions">' +
            (needsRecipientSync ? '<button type="button" class="btn btn-primary" data-action="pr-open-wise-recipients" style="margin-right:auto;">🔄 Manage Recipients</button>' : '') +
            '<button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>' +
            '<button type="submit" class="btn btn-emerald"' + (res.eligibleCount === 0 ? ' disabled' : '') + '>💸 Confirm &amp; Send Wise Batch</button>' +
          '</div>' +
        '</form>';
        Solari.UI.openModal('💸 Wise 1-Click Payroll Batch (Sandbox)', html, { wide: true });
        var curSel = document.getElementById('wise-src-currency');
        if (curSel) curSel.addEventListener('change', function () { renderPreview(curSel.value || 'USD'); });
        var formEl = document.getElementById('form-wise-batch-send');
        if (formEl) {
          formEl.addEventListener('submit', function (ev) {
            ev.preventDefault();
            var selectedIds = Array.prototype.map.call(document.querySelectorAll('.wise-emp-chk:checked'), function (el) { return el.value; });
            if (!selectedIds.length) return Solari.UI.showToast('Select at least one eligible employee.');
            var selectedItems = (res.items || []).filter(function (x) { return selectedIds.indexOf(x.paystubId) !== -1; });
            var btn = formEl.querySelector('button[type="submit"]');
            if (btn) { btn.disabled = true; btn.textContent = '⏳ Sending Batch…'; }
            Solari.Store.executeWisePayrollBatch({
              cutoffKey: co.cutoffKey,
              cutoffLabel: co.cutoffLabel || co.cutoffKey,
              sourceCurrency: res.sourceCurrency,
              fxRate: res.fxRate,
              items: selectedItems
            }).then(function (exRes) {
              if (exRes && exRes.ok) {
                Solari.UI.closeModal();
                Solari.UI.showToast('Wise batch ' + (exRes.batch && exRes.batch.id) + ' completed (' + selectedItems.length + ' transfer(s), ' + (exRes.batch && exRes.batch.mode === 'wise_sandbox' ? 'Wise Sandbox API' : 'Sandbox Simulator') + ').');
                refreshWisePayrollState();
              } else {
                if (btn) { btn.disabled = false; btn.textContent = '💸 Confirm & Send Wise Batch'; }
                Solari.UI.showToast((exRes && exRes.error) || 'Wise batch execution failed.');
              }
            });
          });
        }
      });
    };
    renderPreview(sourceCur);
  }


  var LEDGER_FIELD_META = {
    'invoicing': [
      { key: 'jobId', label: 'Job ID', type: 'text' },
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'company', label: 'Company', type: 'text' },
      { key: 'qbInvoiceNumber', label: 'QB Invoice #', type: 'text' },
      { key: 'status', label: 'Status', type: 'select', options: ['Invoiced', 'On Hold', 'Fees in Ext — Needs Review', 'Pending'] },
      { key: 'reviewNote', label: 'Review Note', type: 'text' },
      { key: 'notes', label: 'Notes', type: 'textarea', full: true }
    ],
    'final-inspection': [
      { key: 'jobNumber', label: 'Job #', type: 'text' },
      { key: 'contractorCode', label: 'Contractor Code', type: 'text' },
      { key: 'homeownerName', label: 'Homeowner', type: 'text' },
      { key: 'phoneNumber', label: 'Phone #', type: 'text' },
      { key: 'preferredDate', label: 'Preferred Date', type: 'date' },
      { key: 'permitNumber', label: 'Permit #', type: 'text' },
      { key: 'ladder', label: 'Ladder Prep', type: 'select', options: ['No Ladder Needed', 'H/O Will Provide Ladder', 'Contractor Will Provide Ladder', 'iPermit Will Provide Ladder', 'Ladder Needed'] },
      { key: 'disposition', label: 'Disposition', type: 'select', options: ['Final Scheduled', 'Rough Scheduled', 'Re Scheduled', 'Follow-Up Needed', 'Awaiting Homeowner', 'Awaiting City / Inspector', 'Voicemail / No Answer', 'General Inquiry', 'No Details Provided', 'Hold / Not Ready', 'Cancelled / Exception', 'Completed'] },
      { key: 'address', label: 'Property Address', type: 'text', full: true },
      { key: 'notes', label: 'Call Notes', type: 'textarea', full: true }
    ],
    'ars-outbound': [
      { key: 'jobNumber', label: 'Job #', type: 'text' },
      { key: 'homeowner', label: 'Homeowner', type: 'text' },
      { key: 'assignedCity', label: 'Assigned City', type: 'text' },
      { key: 'queueStatus', label: 'Queue Status', type: 'select', options: ['Queued', 'In Progress', 'Scheduled', 'Scheduled by Other', 'Portal Blocked', 'Certified Mail', 'Hold / Not Ready', 'No Answer', 'Completed'] },
      { key: 'lastDisposition', label: 'Last Disposition', type: 'text' },
      { key: 'scheduledDate', label: 'Scheduled / Callback Date', type: 'date' },
      { key: 'numberOfCalls', label: '# of Calls', type: 'number' },
      { key: 'callNote', label: 'Call / Disposition Note', type: 'textarea', full: true }
    ],
    'standard': [
      { key: 'caseNumber', label: 'Reference / Case #', type: 'text' },
      { key: 'municipality', label: 'Account / Municipality', type: 'text' },
      { key: 'status', label: 'Status', type: 'select', options: ['Completed', 'Submitted', 'In Progress', 'On Hold', 'Pending', 'Cancelled'] },
      { key: 'notes', label: 'Notes', type: 'textarea', full: true }
    ]
  };

  function ledgerTypeLabel(t) {
    if (t === 'invoicing') return 'Invoicing';
    if (t === 'final-inspection') return 'Final Inspection (Standard)';
    if (t === 'ars-outbound') return 'FI — ARS Outbound';
    return 'Operations Workflow';
  }

  function openLedgerCorrectionModal(ledgerType, recordId, mode, linkedReq) {
    var escH = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var canEdit = Boolean(Solari.Store && Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp());
    var effectiveMode = (mode === 'edit' && canEdit) ? 'edit' : 'request';
    var snap = Solari.Store && Solari.Store.getLedgerRecordSnapshot ? Solari.Store.getLedgerRecordSnapshot(ledgerType, recordId) : null;
    if (!snap || !snap.record) {
      return Solari.UI.showToast('Ledger record not found.');
    }
    var st = Solari.Store.getState();
    var me = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
    var existingPend = (!linkedReq && effectiveMode === 'request')
      ? (st.ledgerCorrectionRequests || []).find(function (r) {
          return r && r.status === 'Pending' && r.ledgerType === snap.ledgerType && r.recordId === recordId && me && r.requestedById === me.id;
        })
      : null;
    var prefillPatch = (linkedReq && linkedReq.proposedChanges) || (existingPend && existingPend.proposedChanges) || {};
    var fieldDefs = LEDGER_FIELD_META[snap.ledgerType] || LEDGER_FIELD_META['standard'];

    var inputsHtml = fieldDefs.map(function (fd) {
      var curVal = snap.fields[fd.key] != null ? String(snap.fields[fd.key]) : '';
      var hasProp = prefillPatch[fd.key] !== undefined && String(prefillPatch[fd.key]) !== curVal;
      var val = prefillPatch[fd.key] !== undefined ? String(prefillPatch[fd.key]) : curVal;
      var wrapStyle = fd.full ? 'grid-column:1 / -1; margin:0;' : 'margin:0;';
      var badge = hasProp ? ' <span class="status-pill status-break" style="font-size:9.5px; padding:1px 5px;">Proposed</span>' : '';
      var ctrl;
      if (fd.type === 'select') {
        var opts = (fd.options || []).slice();
        if (val && opts.indexOf(val) === -1) opts.unshift(val);
        ctrl = '<select class="select lc-field" data-field="' + escH(fd.key) + '">' + opts.map(function (o) {
          return '<option value="' + escH(o) + '"' + (val === o ? ' selected' : '') + '>' + escH(o) + '</option>';
        }).join('') + '</select>';
      } else if (fd.type === 'textarea') {
        ctrl = '<textarea class="input lc-field" data-field="' + escH(fd.key) + '" rows="2">' + escH(val) + '</textarea>';
      } else if (fd.type === 'number') {
        ctrl = '<input type="number" min="0" step="1" class="input tabular lc-field" data-field="' + escH(fd.key) + '" value="' + escH(val) + '" />';
      } else {
        ctrl = '<input type="' + escH(fd.type || 'text') + '" class="input lc-field" data-field="' + escH(fd.key) + '" value="' + escH(val) + '" />';
      }
      return '<div class="form-group" style="' + wrapStyle + '">' +
        '<label class="form-label">' + escH(fd.label) + badge + (hasProp ? (' <span class="muted" style="font-size:10px; font-weight:400;">(was: ' + escH(curVal || '—') + ')</span>') : '') + '</label>' +
        ctrl +
      '</div>';
    }).join('');

    var hist = Array.isArray(snap.record.correctionHistory) ? snap.record.correctionHistory : [];
    var histHtml = hist.length
      ? '<div style="margin-top:8px; padding:10px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border);">' +
          '<strong style="font-size:11.5px;">✎ Correction Audit History (' + hist.length + ')</strong>' +
          '<div style="display:flex; flex-direction:column; gap:6px; margin-top:6px; max-height:140px; overflow-y:auto;">' +
            hist.slice(0, 8).map(function (h) {
              var dt = h.at ? new Date(h.at).toLocaleString() : '';
              var chTxt = (h.changes || []).map(function (c) { return escH(c.field) + ': "' + escH(c.from) + '" → "' + escH(c.to) + '"'; }).join(' · ');
              return '<div style="font-size:11px; border-bottom:1px solid var(--border); padding-bottom:5px;">' +
                '<strong>' + escH(h.byName || 'QA') + '</strong> <span class="muted">(' + escH(h.byRole || '') + ' · ' + escH(dt) + ')</span>' +
                '<div>' + chTxt + '</div>' +
                '<div class="muted">Reason: ' + escH(h.reason || '') + '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>'
      : '';

    var title = effectiveMode === 'edit'
      ? (linkedReq ? ('✎ Review & Approve Correction · ' + snap.refLabel) : ('✎ Edit Ledger Entry · ' + snap.refLabel))
      : ('📝 Request Ledger Correction · ' + snap.refLabel);

    var banner = effectiveMode === 'edit'
      ? '<div style="padding:8px 10px; border-radius:8px; background:rgba(16,185,129,0.10); border:1px solid rgba(16,185,129,0.35); font-size:12px;">' +
          '<strong>' + escH(ledgerTypeLabel(snap.ledgerType)) + '</strong> · Direct edit enabled for <strong>Supervisor, QA &amp; up</strong>.' +
          (linkedReq ? (' Reviewing request from <strong>' + escH(linkedReq.requestedByName || 'Agent') + '</strong>: "' + escH(linkedReq.reason || '') + '"') : ' Every change is logged to the audit trail.') +
        '</div>'
      : '<div style="padding:8px 10px; border-radius:8px; background:rgba(245,158,11,0.10); border:1px solid rgba(245,158,11,0.4); font-size:12px;">' +
          '<strong>' + escH(ledgerTypeLabel(snap.ledgerType)) + '</strong> · Agents cannot edit ledger entries directly. Propose your changes below for <strong>Supervisor / QA</strong> review.' +
          (existingPend ? ' <em>(Updating your existing pending request.)</em>' : '') +
        '</div>';

    var reasonDefault = linkedReq ? (linkedReq.reason || '') : (existingPend ? (existingPend.reason || '') : '');
    var html = '<form id="form-ledger-correction" style="display:flex; flex-direction:column; gap:12px;">' +
      banner +
      '<div style="display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:10px;">' + inputsHtml + '</div>' +
      '<div class="form-group" style="margin:0;">' +
        '<label class="form-label" for="lc-reason">' + (effectiveMode === 'edit' ? 'Correction Reason (required for audit log)' : 'Why is this correction needed? (required)') + '</label>' +
        '<input id="lc-reason" class="input" type="text" required minlength="3" placeholder="e.g., Typo in Job ID / wrong homeowner phone / updated disposition per QA" value="' + escH(reasonDefault) + '" />' +
      '</div>' +
      (linkedReq ? '<div class="form-group" style="margin:0;"><label class="form-label" for="lc-review-note">Reviewer Note (optional)</label><input id="lc-review-note" class="input" type="text" placeholder="Visible to requesting agent" /></div>' : '') +
      histHtml +
      '<div class="modal-actions">' +
        '<button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>' +
        '<button type="submit" class="btn ' + (effectiveMode === 'edit' ? 'btn-emerald' : 'btn-primary') + '">' +
          (effectiveMode === 'edit'
            ? (linkedReq ? '✓ Apply Changes & Approve Request' : '✓ Save Audited Correction')
            : (existingPend ? '📝 Update Pending Request' : '📝 Submit Correction Request')) +
        '</button>' +
      '</div>' +
    '</form>';

    Solari.UI.openModal(title, html, { wide: true });
    var formEl = document.getElementById('form-ledger-correction');
    if (formEl) {
      formEl.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var patch = {};
        Array.prototype.forEach.call(formEl.querySelectorAll('.lc-field'), function (el) {
          patch[el.dataset.field] = el.value;
        });
        var reasonVal = ((document.getElementById('lc-reason') || {}).value || '').trim();
        var revNoteVal = ((document.getElementById('lc-review-note') || {}).value || '').trim();
        var res;
        if (effectiveMode === 'edit') {
          res = linkedReq
            ? Solari.Store.resolveLedgerCorrectionRequest(linkedReq.id, 'Approved', revNoteVal || reasonVal, patch)
            : Solari.Store.applyLedgerCorrection(snap.ledgerType, recordId, patch, reasonVal);
        } else {
          res = Solari.Store.submitLedgerCorrectionRequest({
            ledgerType: snap.ledgerType,
            recordId: recordId,
            proposedChanges: patch,
            reason: reasonVal
          });
        }
        if (!res || !res.ok) {
          return Solari.UI.showToast((res && res.error) || 'Could not save correction.');
        }
        Solari.UI.closeModal();
        if (linkedReq) {
          openCorrectionRequestsQueueModal(linkedReq.ledgerType || 'all');
        }
        Solari.UI.renderAll();
        Solari.UI.showToast(
          effectiveMode === 'edit'
            ? (linkedReq ? ('Approved & applied correction for ' + snap.refLabel + '.') : ('Saved audited correction for ' + snap.refLabel + '.'))
            : ('Correction request submitted for ' + snap.refLabel + ' — Supervisor/QA notified.')
        );
      });
    }
  }

  function openCorrectionRequestsQueueModal(initialFilter) {
    var escH = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var canEdit = Boolean(Solari.Store && Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp());
    var st = Solari.Store.getState();
    var me = Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
    var myId = me ? me.id : '';
    var flt = initialFilter || 'all';
    var allReqs = (Array.isArray(st.ledgerCorrectionRequests) ? st.ledgerCorrectionRequests : []).filter(function (r) {
      if (!r) return false;
      if (!canEdit && r.requestedById !== myId) return false;
      if (flt !== 'all' && r.ledgerType !== flt) return false;
      return true;
    }).slice().sort(function (a, b) {
      var aP = a.status === 'Pending' ? 0 : 1;
      var bP = b.status === 'Pending' ? 0 : 1;
      if (aP !== bP) return aP - bP;
      return Number(b.requestedAt || 0) - Number(a.requestedAt || 0);
    });

    var filterTabs = [
      ['all', 'All Workflows'],
      ['invoicing', 'Invoicing'],
      ['final-inspection', 'FI Standard'],
      ['ars-outbound', 'ARS Outbound'],
      ['standard', 'Standard']
    ].map(function (pair) {
      return '<button type="button" class="am-tab' + (flt === pair[0] ? ' active' : '') + '" data-action="ws-open-correction-queue" data-ledger-type="' + pair[0] + '" style="font-size:11.5px; padding:4px 10px;">' + escH(pair[1]) + '</button>';
    }).join('');

    var rowsHtml = allReqs.map(function (r) {
      var stCls = r.status === 'Approved' ? 'status-in' : (r.status === 'Rejected' ? 'status-late' : 'status-break');
      var diffLines = Object.keys(r.proposedChanges || {}).map(function (k) {
        var oldV = (r.currentSnapshot && r.currentSnapshot[k] != null) ? r.currentSnapshot[k] : '';
        return '<div><code>' + escH(k) + '</code>: <span class="muted">"' + escH(oldV) + '"</span> → <strong>"' + escH(r.proposedChanges[k]) + '"</strong></div>';
      }).join('');
      var dt = r.requestedAt ? new Date(r.requestedAt).toLocaleString() : '';
      var actionCol;
      if (canEdit && r.status === 'Pending') {
        actionCol = '<div style="display:flex; flex-direction:column; gap:5px; min-width:175px;">' +
          '<input id="ws-corr-note-' + escH(r.id) + '" class="input" type="text" placeholder="Reviewer note (optional)" style="padding:4px 6px; font-size:11px;" />' +
          '<div style="display:flex; gap:4px; flex-wrap:wrap; justify-content:flex-end;">' +
            '<button type="button" class="btn btn-emerald btn-xs" data-action="ws-corr-approve" data-req-id="' + escH(r.id) + '" data-filter-type="' + escH(flt) + '">✓ Approve</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="ws-corr-edit-approve" data-req-id="' + escH(r.id) + '">✎ Edit</button>' +
            '<button type="button" class="btn btn-ghost btn-xs danger-text" data-action="ws-corr-reject" data-req-id="' + escH(r.id) + '" data-filter-type="' + escH(flt) + '">Reject</button>' +
          '</div>' +
        '</div>';
      } else {
        actionCol = '<span class="status-pill ' + stCls + '" style="font-size:10px;">' + escH(r.status) + '</span>' +
          (r.reviewedByName ? '<div class="muted" style="font-size:10.5px; margin-top:3px;">by ' + escH(r.reviewedByName) + '</div>' : '') +
          (r.reviewNote ? '<div style="font-size:10.5px; margin-top:2px;">Note: ' + escH(r.reviewNote) + '</div>' : '');
      }
      return '<tr>' +
        '<td style="white-space:nowrap;"><strong>' + escH(r.refLabel || r.recordId) + '</strong><div class="muted" style="font-size:10.5px;">' + escH(ledgerTypeLabel(r.ledgerType)) + '</div><div class="muted" style="font-size:10px;">' + escH(dt) + '</div></td>' +
        '<td>' + escH(r.requestedByName || 'Agent') + '<div class="muted" style="font-size:11px; margin-top:2px;">Reason: ' + escH(r.reason || '') + '</div></td>' +
        '<td style="font-size:11.5px;">' + (diffLines || '<span class="muted">—</span>') + '</td>' +
        '<td style="text-align:right; vertical-align:top;">' + actionCol + '</td>' +
      '</tr>';
    }).join('');

    var html = '<div style="display:flex; flex-direction:column; gap:10px;">' +
      '<div class="am-tabs" style="margin:0; flex-wrap:wrap;">' + filterTabs + '</div>' +
      '<div class="table-wrap" style="max-height:58vh; overflow-y:auto;"><table>' +
        '<thead><tr><th>Record</th><th>Requester &amp; Reason</th><th>Proposed Changes</th><th style="text-align:right;">' + (canEdit ? 'Review' : 'Status') + '</th></tr></thead>' +
        '<tbody>' + (rowsHtml || '<tr><td colspan="4" class="empty-state" style="padding:24px;">No ledger correction requests in this view.</td></tr>') + '</tbody>' +
      '</table></div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-secondary" data-action="close-modal">Close</button></div>' +
    '</div>';

    Solari.UI.openModal(canEdit ? '📝 Ledger Correction Requests Queue' : '📝 My Ledger Correction Requests', html, { wide: true });
  }

  function openQaInspectorModal(txId) {
    if (!Solari.Views.Reporting || !Solari.Views.Reporting.getTransactionById) return;
    var state = Solari.Store.getState();
    var tx = Solari.Views.Reporting.getTransactionById(state, txId);
    if (!tx) return Solari.UI.showToast('Transaction record not found.');
    var escM = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var isFi = tx.workflowId === 'ipermit-final-inspection';
    var stOpts = tx.sourceType === 'invoicing'
      ? ['Invoiced', 'On Hold', 'Fees in Ext — Needs Review', 'Pending']
      : (isFi ? ['Scheduled', 'Follow-Up', 'Unresolved', 'Future Dated'] : ['Completed', 'Submitted', 'Exception / Hold', 'Escalated']);
    if (stOpts.indexOf(tx.status) === -1 && tx.status) stOpts = [tx.status].concat(stOpts);
    var headerMetaHtml = isFi
      ? renderFiFullDetailsSectionsHtml(tx.raw || {}, tx, tz)
      : '<div style="padding:10px 12px; border-radius:8px; background:var(--surface-subtle); border:1px solid var(--border); font-size:12px; display:grid; grid-template-columns:1fr 1fr; gap:6px;">' +
          '<div><strong>Instance Id:</strong> <code class="tabular">' + escM(tx.instanceId) + '</code></div>' +
          '<div><strong>Client / Workflow:</strong> ' + escM(tx.clientName + ' · ' + tx.workflowName) + '</div>' +
          '<div><strong>Agent:</strong> ' + escM(tx.agentName + (tx.agentEmail ? ' (' + tx.agentEmail + ')' : '')) + '</div>' +
          '<div><strong>Handle Time (AHT):</strong> <span class="tabular">' + escM(tx.handlingSec || 0) + 's</span>' + (tx.isOutlier ? ' <span class="rep-outlier-pill">Outlier</span>' : '') + '</div>' +
          '<div><strong>Start Time:</strong> <span class="tabular">' + escM(Solari.Time.getDateKeyInZone(tx.startedAt, tz) + ' ' + Solari.Time.formatTimeInZone(tx.startedAt, tz, true)) + '</span></div>' +
          '<div><strong>Completion Time:</strong> <span class="tabular">' + escM(Solari.Time.getDateKeyInZone(tx.completedAt, tz) + ' ' + Solari.Time.formatTimeInZone(tx.completedAt, tz, true)) + '</span></div>' +
        '</div>';
    Solari.UI.openModal(
      (isFi ? 'Final Inspection Execution Details · #' : 'QA Review Inspector · ') + escM(tx.refNumber),
      '<form id="form-qa-inspect" style="display:flex; flex-direction:column; gap:12px; max-height:78vh; overflow-y:auto; padding-right:2px;">' +
        headerMetaHtml +
        '<div class="grid-2">' +
          '<div class="form-group"><label class="form-label">' + (isFi ? 'Address / Contractor' : 'Company / Account') + '</label><input class="input" type="text" value="' + escM(isFi ? ((tx.raw && (tx.raw.address || tx.raw.contractorCode)) || tx.company) : tx.company) + '" readonly /></div>' +
          '<div class="form-group"><label class="form-label" for="qa-ins-status">Disposition / Tag</label><select id="qa-ins-status" class="select">' +
            stOpts.map(function (s) { return '<option value="' + escM(s) + '"' + (tx.status === s ? ' selected' : '') + '>' + escM(s) + '</option>'; }).join('') +
          '</select></div>' +
        '</div>' +
        (tx.sourceType === 'invoicing'
          ? '<div class="grid-2">' +
              '<div class="form-group"><label class="form-label" for="qa-ins-job">Zoho Job ID</label><input id="qa-ins-job" class="input tabular" type="text" value="' + escM(tx.refNumber === '—' ? '' : tx.refNumber) + '" /></div>' +
              '<div class="form-group"><label class="form-label" for="qa-ins-qb">QB Invoice #</label><input id="qa-ins-qb" class="input tabular" type="text" value="' + escM(tx.secondaryRef) + '" /></div>' +
            '</div>' +
            '<label class="checkbox-pill" style="border-color:#f59e0b; background:#fffbeb; color:#92400e;"><input id="qa-ins-review" type="checkbox"' + (tx.needsReview ? ' checked' : '') + ' /><span>&#128681; Flag Job ID for Review (Operations Hub + EOD Report)</span></label>' +
            '<div class="form-group"><label class="form-label" for="qa-ins-review-note">Review Note</label><input id="qa-ins-review-note" class="input" type="text" value="' + escM(tx.reviewNote || '') + '" placeholder="Important review note for EOD report..." /></div>'
          : '') +
        '<div class="form-group"><label class="form-label" for="qa-ins-notes">QA / Production Notes</label><textarea id="qa-ins-notes" class="input" rows="3">' + escM(tx.notes) + '</textarea></div>' +
        '<div class="modal-actions" style="justify-content:space-between; width:100%;">' +
          ((Solari.Store && Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp())
            ? '<button type="button" class="btn btn-danger-outline" id="qa-ins-delete">&#128465; Delete Record</button>'
            : '<span></span>') +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="btn btn-secondary" id="qa-ins-cancel">Close</button>' +
            '<button type="submit" class="btn btn-primary">Save QA Review</button>' +
          '</div>' +
        '</div>' +
      '</form>'
    );
    document.getElementById('qa-ins-cancel').addEventListener('click', Solari.UI.closeModal);
    var copySumBtn = document.getElementById('fi-detail-copy-summary');
    if (copySumBtn && tx.raw && tx.raw.summaryNotes) {
      copySumBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(tx.raw.summaryNotes).then(function () { Solari.UI.showToast('Copied inspection summary!'); });
        }
      });
    }
    var qaDelBtn = document.getElementById('qa-ins-delete');
    if (qaDelBtn) {
      qaDelBtn.addEventListener('click', function () {
        if (!global.confirm('Permanently delete reporting record "' + (tx.refNumber || tx.id) + '" (' + (tx.workflowName || tx.workflowId) + ')?')) return;
        var resDel = Solari.Store.deleteReportingRecords([tx]);
        if (resDel && resDel.ok) {
          Solari.UI.closeModal();
          Solari.UI.showToast('Deleted reporting record "' + (tx.refNumber || tx.id) + '".');
          Solari.UI.renderAll();
        } else {
          Solari.UI.showToast((resDel && resDel.error) || 'Failed to delete record.');
        }
      });
    }
    document.getElementById('form-qa-inspect').addEventListener('submit', function (e) {
      e.preventDefault();
      var nextSt = document.getElementById('qa-ins-status').value;
      var nextNotes = document.getElementById('qa-ins-notes').value;
      if (tx.sourceType === 'invoicing') {
        var jobInput = document.getElementById('qa-ins-job');
        var qbInput = document.getElementById('qa-ins-qb');
        var revInput = document.getElementById('qa-ins-review');
        var revNoteInput = document.getElementById('qa-ins-review-note');
        Solari.Store.updateInvoicingRecord(tx.id, {
          jobId: jobInput ? jobInput.value : tx.refNumber,
          status: nextSt,
          notes: nextNotes,
          qbInvoiceNumber: qbInput ? qbInput.value : tx.secondaryRef,
          needsReview: revInput ? Boolean(revInput.checked) : tx.needsReview,
          reviewNote: revNoteInput ? revNoteInput.value : tx.reviewNote,
          feesInExt: nextSt.indexOf('Fees') !== -1 || (tx.raw && tx.raw.feesInExt)
        });
      } else {
        Solari.Store.updateWorkspaceLogStatus(tx.id, { status: nextSt, notes: nextNotes });
      }
      Solari.UI.closeModal();
      Solari.UI.showToast('QA Inspector saved updates for ' + tx.refNumber + '.');
    });
  }

  function openBusinessInvoiceSummaryModal(businessName, scope) {
    if (!Solari.Views.Reporting || !Solari.Views.Reporting.getBusinessInvoiceSummary) return;
    var state = Solari.Store.getState();
    var tz = 'America/Los_Angeles';
    var sum = Solari.Views.Reporting.getBusinessInvoiceSummary(state, businessName, { scope: scope || 'reporting', timezone: tz });
    var escB = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var fmtDur = function (sec) {
      var s = Math.max(0, Math.round(Number(sec) || 0));
      return s ? (s + 's') : '—';
    };
    var statusPills = Object.keys(sum.statusCounts || {}).sort().map(function (st) {
      var cls = (st === 'Invoiced' || st === 'Completed' || st === 'Submitted' || st === 'Approved') ? 'status-in' : (st === 'On Hold' || st.indexOf('Fees') !== -1 ? 'status-late' : 'status-break');
      return '<span class="status-pill ' + cls + '" style="font-size:11px;">' + escB(st) + ': ' + sum.statusCounts[st] + '</span>';
    }).join(' ');
    var agentPills = Object.keys(sum.agentCounts || {}).sort().map(function (ag) {
      return '<span class="status-pill status-billable" style="font-size:11px;">' + escB(ag) + ': ' + sum.agentCounts[ag] + '</span>';
    }).join(' ');
    var dateRangeTxt = (sum.firstDate && sum.lastDate)
      ? (sum.firstDate === sum.lastDate ? sum.firstDate : (sum.firstDate + ' → ' + sum.lastDate))
      : '—';
    var allBizRows = sum.rows || [];
    var displayBizRows = allBizRows.slice(0, 200);
    var tableRowsHtml = displayBizRows.map(function (tx) {
      var st = tx.status || 'Invoiced';
      var stCls = (st === 'Invoiced' || st === 'Completed') ? 'status-in' : (st === 'On Hold' || st.indexOf('Fees') !== -1 ? 'status-late' : 'status-break');
      var datePt = tx.completedAt ? Solari.Time.getDateKeyInZone(tx.completedAt, tz) : (tx.isoCompletedDate || tx.isoTrackerDate || '—');
      var timePt = tx.completedAt ? Solari.Time.formatTimeInZone(tx.completedAt, tz, true) : '—';
      return '<tr' + (tx.needsReview ? ' style="background:rgba(245, 158, 11, 0.06);"' : '') + '>' +
        '<td class="tabular"><strong>' + escB(tx.refNumber || '—') + '</strong></td>' +
        '<td class="tabular">' + escB(tx.secondaryRef || '—') + '</td>' +
        '<td class="tabular">' + escB(datePt) + '</td>' +
        '<td class="tabular" style="white-space:nowrap;">' + escB(timePt) + '</td>' +
        '<td>' + escB(tx.agentName || '—') + '</td>' +
        '<td><span class="status-pill ' + stCls + '" style="font-size:10.5px;">' + escB(st) + '</span></td>' +
        '<td>' + (tx.needsReview ? '<span class="status-pill status-break" style="font-size:10px;">&#128681; Review</span>' : '<span style="font-size:11px; color:var(--text-muted);">Standard</span>') + '</td>' +
        '<td class="tabular">' + fmtDur(tx.handlingSec) + '</td>' +
        '<td style="max-width:190px; font-size:11.5px;">' + escB(tx.reviewNote || tx.notes || '—') + '</td>' +
        '<td><button type="button" class="rep-inspect-btn" data-action="rep-inspect-tx" data-tx-id="' + escB(tx.id) + '">Inspect</button></td>' +
      '</tr>';
    }).join('');

    Solari.UI.openModal(
      'Business Invoice Summary · ' + escB(sum.company),
      '<div data-biz-summary-modal="1" data-business="' + escB(sum.company) + '" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:8px;">' +
          '<div style="background:#f8fafc; border:1px solid #e2e8f0; border-top:3px solid #312e81; border-radius:8px; padding:9px 11px;">' +
            '<div style="font-size:10px; font-weight:800; color:#475569;">TOTAL FILED</div>' +
            '<div class="tabular" style="font-size:20px; font-weight:800; color:#312e81;">' + sum.total + '</div>' +
          '</div>' +
          '<div style="background:#ecfdf5; border:1px solid #a7f3d0; border-top:3px solid #059669; border-radius:8px; padding:9px 11px;">' +
            '<div style="font-size:10px; font-weight:800; color:#065f46;">INVOICED</div>' +
            '<div class="tabular" style="font-size:20px; font-weight:800; color:#047857;">' + sum.completed + ' <span style="font-size:12px;">(' + sum.completionRate + '%)</span></div>' +
          '</div>' +
          '<div style="background:#fef2f2; border:1px solid #fecaca; border-top:3px solid #dc2626; border-radius:8px; padding:9px 11px;">' +
            '<div style="font-size:10px; font-weight:800; color:#991b1b;">ON HOLD / PENDING</div>' +
            '<div class="tabular" style="font-size:20px; font-weight:800; color:#b91c1c;">' + sum.pending + '</div>' +
          '</div>' +
          '<div style="background:#fffbeb; border:1px solid #fde68a; border-top:3px solid #d97706; border-radius:8px; padding:9px 11px;">' +
            '<div style="font-size:10px; font-weight:800; color:#92400e;">FLAGGED REVIEW</div>' +
            '<div class="tabular" style="font-size:20px; font-weight:800; color:#b45309;">' + sum.flagged + '</div>' +
          '</div>' +
          '<div style="background:#f8fafc; border:1px solid #e2e8f0; border-top:3px solid #0284c7; border-radius:8px; padding:9px 11px;">' +
            '<div style="font-size:10px; font-weight:800; color:#0369a1;">AVG AHT · PT RANGE</div>' +
            '<div class="tabular" style="font-size:18px; font-weight:800; color:#0f172a;">' + fmtDur(sum.avgAhtSec) + '</div>' +
            '<div style="font-size:10px; color:#64748b;">' + escB(dateRangeTxt) + '</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; flex-direction:column; gap:6px; font-size:12px;">' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;"><strong style="font-size:11.5px; color:var(--text-muted);">Status Mix:</strong> ' + (statusPills || '<span>None</span>') + '</div>' +
          '<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;"><strong style="font-size:11.5px; color:var(--text-muted);">Specialists:</strong> ' + (agentPills || '<span>None</span>') + '</div>' +
        '</div>' +
        '<div class="table-wrap" style="max-height:360px; overflow-y:auto;">' +
          '<table>' +
            '<thead><tr><th>Job ID</th><th>QB Inv #</th><th>Date (PT)</th><th>Time (PT)</th><th>Agent</th><th>Status</th><th>Flags</th><th>AHT</th><th>Notes</th><th>Inspect</th></tr></thead>' +
            '<tbody>' + (tableRowsHtml || '<tr><td colspan="10" class="empty-state">No invoices filed for this business yet.</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-secondary btn-xs" id="biz-sum-filter-ledger">Filter Ledger to Business</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" id="biz-sum-export-csv">Export Business CSV</button>' +
          '<button type="button" class="btn btn-primary btn-xs" id="biz-sum-close">Close</button>' +
        '</div>' +
      '</div>',
      { wide: true }
    );
    document.getElementById('biz-sum-close').addEventListener('click', Solari.UI.closeModal);
    document.getElementById('biz-sum-filter-ledger').addEventListener('click', function () {
      if (Solari.Views.Workspace && Solari.Views.Workspace.setInvSearch) {
        Solari.Views.Workspace.setInvSearch(sum.company);
      }
      if (Solari.Views.Reporting && Solari.Views.Reporting.setFilter) {
        Solari.Views.Reporting.setFilter('logSearch', sum.company);
      }
      Solari.UI.closeModal();
      Solari.UI.renderAll();
      Solari.UI.showToast('Filtered to business: ' + sum.company);
    });
    document.getElementById('biz-sum-export-csv').addEventListener('click', function () {
      var headers = ['Business', 'Job ID', 'QB Invoice #', 'Date (PT)', 'Time (PT)', 'Agent', 'Status', 'Flagged', 'AHT (s)', 'Notes'];
      var csvRows = [headers].concat((sum.rows || []).map(function (tx) {
        var datePt = tx.completedAt ? Solari.Time.getDateKeyInZone(tx.completedAt, tz) : (tx.isoCompletedDate || tx.isoTrackerDate || '');
        var timePt = tx.completedAt ? Solari.Time.formatTimeInZone(tx.completedAt, tz, true) : '';
        return [sum.company, tx.refNumber || '', tx.secondaryRef || '', datePt, timePt, tx.agentName || '', tx.status || '', tx.needsReview ? 'Yes' : 'No', String(tx.handlingSec || 0), tx.reviewNote || tx.notes || ''];
      }));
      var csv = csvRows.map(function (row) {
        return row.map(function (cell) { return '"' + String(cell == null ? '' : cell).replace(/"/g, '""') + '"'; }).join(',');
      }).join('\n');
      var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'solari-business-invoices-' + String(sum.company).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      Solari.UI.showToast('Exported ' + (sum.rows || []).length + ' invoice(s) for ' + sum.company + '.');
    });
  }

  Solari.App = {
    openClockInModal: openClockInModal,
    openClockOutConfirmModal: openClockOutConfirmModal,
    ensureContextGateOnLogin: ensureContextGateOnLogin,
    maybeShowSupervisorPendingTimecardsModal: maybeShowSupervisorPendingTimecardsModal,
    maybeShowPendingJobCorrectionsModal: maybeShowPendingJobCorrectionsModal,
    openClerkProvisionModal: openClerkProvisionModal,
    openScheduleDrillDownPopup: openScheduleDrillDownPopup,
    openTimecardModal: openTimecardModal,
    openShiftDetailsModal: openShiftDetailsModal,
    openBusinessInvoiceSummaryModal: openBusinessInvoiceSummaryModal,
    buildBillablesInvoiceHtml: buildBillablesInvoiceHtml,
    renderPublicSigningPortal: renderPublicSigningPortal
  };

  // Optional Webcam QR Scan fallback modal for ARS Outbound
  var arsWebcamStream = null;
  var arsWebcamTimer = null;

  function stopArsQrWebcam() {
    if (arsWebcamTimer) {
      clearInterval(arsWebcamTimer);
      arsWebcamTimer = null;
    }
    if (arsWebcamStream) {
      try {
        arsWebcamStream.getTracks().forEach(function (t) { t.stop(); });
      } catch (_e) {}
      arsWebcamStream = null;
    }
  }

  function openArsQrWebcamModal() {
    stopArsQrWebcam();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      Solari.UI.showToast('Webcam access is unavailable in this browser. Use Ctrl+V paste or Upload QR Image.');
      return;
    }
    Solari.UI.openModal(
      '🎥 Scan Permit QR via Webcam',
      '<div style="display:flex; flex-direction:column; gap:10px;">' +
        '<p class="muted" style="margin:0; font-size:12px;">Hold the permit QR code up to your camera. Decoding happens locally inside your browser.</p>' +
        '<video id="ars-qr-webcam-video" class="ars-qr-cam-video" autoplay playsinline muted></video>' +
        '<div id="ars-qr-webcam-status" class="muted" style="font-size:12px;">Starting camera…</div>' +
        '<div style="display:flex; justify-content:flex-end; gap:8px;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="ars-qr-webcam-stop">Close Camera</button>' +
        '</div>' +
      '</div>'
    );
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (stream) {
      arsWebcamStream = stream;
      var vid = document.getElementById('ars-qr-webcam-video');
      var stEl = document.getElementById('ars-qr-webcam-status');
      if (!vid) {
        stopArsQrWebcam();
        return;
      }
      vid.srcObject = stream;
      if (stEl) stEl.textContent = 'Scanning frames for QR code…';
      var canvas = document.createElement('canvas');
      var scanning = false;
      arsWebcamTimer = setInterval(function () {
        if (!document.getElementById('ars-qr-webcam-video')) {
          stopArsQrWebcam();
          return;
        }
        if (scanning || !vid.videoWidth || !vid.videoHeight) return;
        scanning = true;
        canvas.width = vid.videoWidth;
        canvas.height = vid.videoHeight;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) {
          if (!blob) { scanning = false; return; }
          Solari.ArsOutbound.decodeQrFromImageSource(blob).then(function (res) {
            scanning = false;
            if (res && res.ok && res.value) {
              stopArsQrWebcam();
              Solari.UI.closeModal();
              Solari.Views.ArsOutbound.setQrState({
                decoding: false,
                lastValue: res.value,
                engine: res.engine,
                statusMsg: '✓ Decoded via Webcam (' + res.engine + ')'
              });
              Solari.UI.renderAll();
              Solari.UI.showToast('QR Decoded: ' + res.value);
            }
          }).catch(function () { scanning = false; });
        }, 'image/png');
      }, 650);
    }).catch(function (err) {
      var stEl = document.getElementById('ars-qr-webcam-status');
      if (stEl) stEl.textContent = 'Camera permission denied or unavailable: ' + ((err && err.message) || 'Unknown error');
    });
  }

  // Global Ctrl+V clipboard paste & drag-and-drop QR Code decoder when ARS Outbound Flight Deck is open
  function handleArsQrBlob(blob, sourceLabel) {
    if (!blob || !Solari.Views.ArsOutbound || !Solari.ArsOutbound) return;
    Solari.Views.ArsOutbound.setQrState({ decoding: true, statusMsg: 'Decoding QR from ' + sourceLabel + '…' });
    Solari.UI.renderAll();
    Solari.ArsOutbound.decodeQrFromImageSource(blob).then(function (qrRes) {
      if (qrRes && qrRes.ok) {
        Solari.Views.ArsOutbound.setQrState({
          decoding: false,
          lastValue: qrRes.value,
          engine: qrRes.engine,
          statusMsg: '✓ Decoded via ' + sourceLabel + ' (' + qrRes.engine + ')'
        });
        Solari.UI.showToast('QR Decoded: ' + qrRes.value);
      } else {
        Solari.Views.ArsOutbound.setQrState({
          decoding: false,
          statusMsg: (qrRes && qrRes.error) || 'No QR code found in pasted image.'
        });
      }
      Solari.UI.renderAll();
    });
  }

  document.addEventListener('paste', function (e) {
    if (!document.getElementById('ars-outbound-root')) return;
    var items = (e.clipboardData && e.clipboardData.items) ? e.clipboardData.items : [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf('image/') === 0) {
        var imgBlob = items[i].getAsFile();
        if (imgBlob) {
          e.preventDefault();
          handleArsQrBlob(imgBlob, 'Clipboard Paste');
          return;
        }
      }
    }
  });

  document.addEventListener('dragover', function (e) {
    var dz = e.target && e.target.closest ? e.target.closest('#ars-qr-dropzone') : null;
    if (dz) {
      e.preventDefault();
      dz.classList.add('is-dragover');
    }
  });

  document.addEventListener('dragleave', function (e) {
    var dz = e.target && e.target.closest ? e.target.closest('#ars-qr-dropzone') : null;
    if (dz) dz.classList.remove('is-dragover');
  });

  document.addEventListener('drop', function (e) {
    var dz = e.target && e.target.closest ? e.target.closest('#ars-qr-dropzone') : null;
    if (!dz) return;
    e.preventDefault();
    dz.classList.remove('is-dragover');
    var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file && file.type && file.type.indexOf('image/') === 0) {
      handleArsQrBlob(file, 'Drag & Drop');
    }
  });

  // Refresh RingCentral heartbeat elapsed badge every 60s when ARS Outbound is visible
  setInterval(function () {
    var rcBtn = document.getElementById('ars-rc-heartbeat');
    if (!rcBtn || !Solari.Store || !Solari.Store.getArsOutboundTelemetry) return;
    var tel = Solari.Store.getArsOutboundTelemetry();
    var mins = Math.max(0, Math.floor((Date.now() - Number(tel.rcLastPingAt || Date.now())) / 60000));
    var stale = mins >= 15;
    rcBtn.className = 'ars-rc-pill ' + (stale ? 'is-stale' : 'is-live');
    var txtEl = rcBtn.querySelector('.tabular');
    if (txtEl) txtEl.textContent = stale ? 'Ping RingCentral — JJ Monitoring' : ('RC Active · ' + (mins === 0 ? 'just now' : (mins + 'm ago')));
  }, 60000);

  document.addEventListener('DOMContentLoaded', init);
})(window);
