(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var accessUi = {
    tab: 'directory',
    search: '',
    showRevoked: false,
    selectedUserId: null
  };

  var sysCtlUi = {
    tab: 'systems',
    alertFilter: 'all',
    alertSearch: '',
    healthHistory: [],
    loading: false,
    status: null,
    error: '',
    proxyTest: null,
    testingProxy: false,
    manualFixPendingIds: {},
    lastFetchedAt: 0,
    tcMonitor: null,
    tcMonitorLoading: false,
    tcMonitorRepairing: false,
    tcMonitorFilter: 'all',
    tcMonitorSearch: '',
    tcMonitorError: '',
    tcMonitorLastRun: null,
    syncMonitor: null,
    syncMonitorLoading: false,
    syncMonitorError: '',
    syncMonitorFilter: 'all',
    securityPosture: null,
    scheduledPush: null,
    secLoading: false,
    secError: '',
    releaseKanban: null,
    kanbanLoading: false,
    kanbanSyncing: false,
    kanbanLastSyncedAt: 0
  };

  function isSentinelBotNotification(n) {
    if (!n) return false;
    var ch = String(n.channel || '');
    var dk = String(n.dedupeKey || '');
    var tp = String(n.sentinelType || n.type || '').toLowerCase();
    return ch === 'Sentinel Bot Alert' ||
      ch === 'Solari Sentinel Bot' ||
      n.source === 'kv-error-ring' ||
      dk.indexOf('sentinel::') === 0 ||
      tp.indexOf('sentinel') !== -1 ||
      tp.indexOf('command_center') !== -1 ||
      tp.indexOf('failed_status') !== -1 ||
      tp.indexOf('api_http_500') !== -1 ||
      tp.indexOf('server_500') !== -1 ||
      tp.indexOf('api_sync_error') !== -1 ||
      tp.indexOf('state_sync_failed') !== -1 ||
      tp.indexOf('client_runtime_error') !== -1 ||
      tp.indexOf('overbreak') !== -1 ||
      tp.indexOf('overlunch') !== -1 ||
      tp.indexOf('delayed_break') !== -1 ||
      tp.indexOf('overdue_shift') !== -1;
  }

  function getMergedSentinelAlerts(state, st) {
    var d1List = (state && Array.isArray(state.notifications) ? state.notifications : []).filter(isSentinelBotNotification);
    var kvList = (st && Array.isArray(st.recentServerErrors)) ? st.recentServerErrors : [];
    var seen = {};
    var out = [];
    d1List.concat(kvList).forEach(function (item) {
      if (!item) return;
      var idKey = item.id ? String(item.id) : '';
      var sigKey = String(item.sentinelKey || item.dedupeKey || '') + '|' + Math.floor(Number(item.dispatchedAt || item.at || 0) / 15000);
      if ((idKey && seen['id:' + idKey]) || (item.sentinelKey && seen['sig:' + sigKey])) return;
      if (idKey) seen['id:' + idKey] = true;
      if (item.sentinelKey) seen['sig:' + sigKey] = true;
      out.push(item);
    });
    out.sort(function (a, b) {
      return Number(b.dispatchedAt || b.at || 0) - Number(a.dispatchedAt || a.at || 0);
    });
    return out;
  }

  function isHealthFailureAlert(n) {
    if (!n || n.archived === true || n.selfHealed === true || n.fixedByAntigravity === true) return false;
    var tLow = String((n && (n.sentinelType || n.type || n.title)) || '').toLowerCase();
    if (
      tLow.indexOf('overdue_shift_resolved') !== -1 ||
      tLow.indexOf('overbreak_resolved') !== -1 ||
      tLow.indexOf('status_sync_recovered') !== -1 ||
      tLow.indexOf('state_sync_recovered') !== -1 ||
      tLow.indexOf('antigravity_fix_completed') !== -1
    ) return false;
    return tLow.indexOf('fail') !== -1 ||
      tLow.indexOf('drop') !== -1 ||
      tLow.indexOf('error') !== -1 ||
      tLow.indexOf('500') !== -1 ||
      tLow.indexOf('killswitch') !== -1 ||
      tLow.indexOf('auto_sign_out') !== -1 ||
      tLow.indexOf('overbreak') !== -1 ||
      tLow.indexOf('overlunch') !== -1 ||
      tLow.indexOf('desync') !== -1 ||
      tLow.indexOf('delayed_break') !== -1 ||
      tLow.indexOf('overdue_shift') !== -1;
  }

  function isManualFixEligibleAlert(n) {
    if (!n || n.archived === true || n.selfHealed === true || n.fixedByAntigravity === true) return false;
    var tLow = String((n.sentinelType || n.type || n.title || '')).toLowerCase();
    if (/(resolved|recovered|restore|overbreak|overlunch|overdue_shift|killswitch|antigravity_fix_completed)/.test(tLow)) {
      return false;
    }
    return /(api_http_500|server_500|api_sync_error|state_sync_failed|status_sync_failed|failed_status_sync|client_runtime_error|delayed_break_sync|desync|error|500|fail|exception|bug)/.test(tLow);
  }

  function findFixJobForAlert(n, jobs) {
    if (!n || !Array.isArray(jobs) || !jobs.length) return null;
    for (var i = 0; i < jobs.length; i++) {
      var j = jobs[i];
      if (!j) continue;
      if (n.id && j.alertId && j.alertId === n.id) return j;
      if (n.sentinelKey && j.sentinelKey && j.sentinelKey === n.sentinelKey && Math.abs(Number(j.alertDispatchedAt || 0) - Number(n.dispatchedAt || n.at || 0)) < 60000) {
        return j;
      }
    }
    return null;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderAccessManagement(state) {
    var tz = state.selectedTimezone;
    var canAdd = Solari.Store.hasPermission('add_users');
    var canRevoke = Solari.Store.hasPermission('revoke_users');
    var canDelete = Solari.Store.hasPermission('delete_users');
    var canAllRoles = Solari.Store.hasPermission('manage_all_roles');
    var canBizRoles = Solari.Store.hasPermission('manage_business_roles');
    var canEditRolesPerms = Solari.Store.canEditRolesAndPermissions ? Solari.Store.canEditRolesAndPermissions() : (canAllRoles || canBizRoles);
    var allPermsList = [
      'clock_self', 'take_breaks', 'request_pto', 'view_own_timesheet', 'view_own_alerts',
      'manage_schedules', 'approve_timesheets', 'edit_billable', 'delete_shift', 'approve_pto',
      'view_employees', 'edit_employees', 'view_recruitment', 'manage_recruitment', 'post_announcements',
      'view_crm', 'view_billables', 'view_workorders', 'manage_workorders',
      'view_access_management', 'add_users', 'revoke_users', 'manage_business_roles', 'manage_all_roles', 'delete_users'
    ];

    var headerHtml =
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Access Level · User Management</h1>' +
          '<p class="page-subtitle">Administer directory users, assign access levels, and edit Roles &amp; Permissions (HR, Admin, and up).</p>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">' +
          '<div class="am-tabs">' +
            '<button type="button" class="am-tab' + (accessUi.tab === 'directory' ? ' active' : '') + '" data-action="am-tab" data-tab="directory">Users Directory</button>' +
            '<button type="button" class="am-tab' + (accessUi.tab === 'policies' ? ' active' : '') + '" data-action="am-tab" data-tab="policies">Roles &amp; Permissions</button>' +
          '</div>' +
          (Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner()
            ? '<button type="button" class="btn btn-secondary btn-sm" data-view-jump="system-control">🎛 Command Center</button>'
            : '') +
          (canAdd ? '<button type="button" class="btn btn-primary btn-sm" data-view-jump="emp-add">+ Add User</button>' : '') +
        '</div>' +
      '</div>';

    if (accessUi.tab === 'policies') {
      var policyCards = (Solari.Data.ACCESS_ROLES || []).map(function (role) {
        var effPerms = Solari.Store.getRolePermissions ? Solari.Store.getRolePermissions(role.id) : (role.permissions || []);
        var canEditThisRole = canEditRolesPerms && (canAllRoles || (role.id !== 'Admin' && role.id !== 'CEO'));
        var permPillsHtml = allPermsList.map(function (perm) {
          var enabled = effPerms.indexOf(perm) !== -1;
          return '<label class="checkbox-pill" style="font-size:11px; padding:3px 7px;' + (canEditThisRole ? '' : ' opacity:0.65;') + '">' +
            '<input type="checkbox" data-action="am-toggle-perm" data-role-id="' + esc(role.id) + '" data-perm="' + esc(perm) + '"' +
              (enabled ? ' checked' : '') + (canEditThisRole ? '' : ' disabled') + ' />' +
            '<span>' + esc(perm.replace(/_/g, ' ')) + '</span>' +
          '</label>';
        }).join('');

        return '<div class="card">' +
          '<div class="card-header" style="margin-bottom:10px;">' +
            '<div style="display:flex; align-items:center; gap:8px;">' +
              '<span class="role-pill ' + esc(role.badgeClass) + '" style="font-size:12.5px; padding:3px 11px;">' + esc(role.name) + '</span>' +
              '<span style="font-size:12px; color:var(--text-muted);">' + effPerms.length + ' permissions · ' + role.viewCount + ' views</span>' +
            '</div>' +
          '</div>' +
          '<p style="font-size:13px; color:var(--text-secondary); margin:0 0 12px;">' + esc(role.description) + '</p>' +
          '<div style="margin-bottom:12px;">' +
            '<div class="field-label" style="color:var(--primary); margin-bottom:6px;">Editable Permissions ' + (canEditThisRole ? '(HR, Admin+)' : '(Locked)') + '</div>' +
            '<div style="display:flex; flex-wrap:wrap; gap:5px;">' + permPillsHtml + '</div>' +
          '</div>' +
          '<div style="margin-bottom:10px;">' +
            '<div class="field-label" style="color:var(--emerald);">Allowed Actions &amp; Functionalities</div>' +
            '<ul class="policy-list">' + role.actions.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul>' +
          '</div>' +
          '<div>' +
            '<div class="field-label" style="color:var(--rose);">Limitations &amp; Guardrails</div>' +
            '<ul class="policy-list">' + role.limitations.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' +
          '</div>' +
        '</div>';
      }).join('');

      return headerHtml + '<div class="role-policy-grid">' + policyCards + '</div>';
    }

    var searchLower = (accessUi.search || '').trim().toLowerCase();
    var filteredUsers = state.employees.filter(function (emp) {
      if (!accessUi.showRevoked && emp.status === 'Revoked') return false;
      if (!searchLower) return true;
      var hay = (emp.name + ' ' + emp.email + ' ' + emp.role + ' ' + (emp.roles || []).join(' ')).toLowerCase();
      return hay.indexOf(searchLower) !== -1;
    });

    var selectedUser = accessUi.selectedUserId
      ? state.employees.find(function (e) { return e.id === accessUi.selectedUserId; })
      : null;

    var userRowsHtml = filteredUsers.map(function (emp) {
      var isSelected = selectedUser && selectedUser.id === emp.id;
      var roleBadges = (emp.roles || ['Agent']).map(function (rid) {
        var rDef = (Solari.Data.ACCESS_ROLES || []).find(function (x) { return x.id === rid; });
        return '<span class="role-pill ' + esc(rDef ? rDef.badgeClass : 'role-agent') + '">' + esc(rid) + '</span>';
      }).join('');
      var isRevoked = emp.status === 'Revoked';
      var createdStr = emp.createdAt ? Solari.Time.formatDateInZone(emp.createdAt, tz) : '—';

      return '<tr' + (isSelected ? ' style="background:var(--primary-soft);"' : '') + '>' +
        '<td>' +
          '<div class="am-user-cell">' +
            '<div class="avatar-dot">' + esc(emp.initials) + '</div>' +
            '<div>' +
              '<div style="display:flex; align-items:center; gap:6px;">' +
                '<button type="button" class="btn-ghost btn-xs" style="padding:0; font-weight:700; font-size:13.5px; text-align:left;" data-action="am-open-emp-overview" data-emp-id="' + esc(emp.id) + '" title="Open Employee Overview &amp; Identity">' + esc(emp.name) + ' →</button>' +
                '<span class="status-pill ' + (isRevoked ? 'status-late' : 'status-in') + '" style="padding:1px 7px; font-size:11px;">' + esc(emp.status || 'Active') + '</span>' +
              '</div>' +
              '<div style="font-size:11.5px; color:var(--text-muted);">' + esc(emp.email) + '</div>' +
            '</div>' +
          '</div>' +
        '</td>' +
        '<td class="tabular" style="font-size:12.5px; color:var(--text-secondary);">' + esc(createdStr) + '</td>' +
        '<td>' + roleBadges + '</td>' +
        '<td style="white-space:nowrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="provision-clerk-user" data-emp-id="' + esc(emp.id) + '" title="Provision Clerk Login &amp; Invite Email">✉</button> ' +
          (canRevoke
            ? '<button type="button" class="btn ' + (isRevoked ? 'btn-emerald' : 'btn-secondary') + ' btn-xs" data-action="am-toggle-status" data-emp-id="' + esc(emp.id) + '">' + (isRevoked ? 'Restore' : 'Revoke') + '</button> '
            : '') +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="am-select-user" data-emp-id="' + esc(emp.id) + '" title="Role &amp; Access Settings">' + (isSelected ? 'Inspecting' : '⚙ Roles') + '</button>' +
        '</td>' +
      '</tr>';
    }).join('');

    var drawerHtml = '';
    if (selectedUser) {
      var roleCardsHtml = (Solari.Data.ACCESS_ROLES || []).map(function (r) {
        var granted = (selectedUser.roles || []).indexOf(r.id) !== -1;
        var canEditThis = canAllRoles || (canBizRoles && r.id !== 'Admin' && r.id !== 'CEO');
        return '<div class="role-drawer-card' + (granted ? ' granted' : '') + '">' +
          '<div class="role-drawer-head">' +
            '<strong style="font-size:13.5px;">' + esc(r.name) + '</strong>' +
            '<label class="switch-toggle">' +
              '<input type="checkbox" data-action="am-toggle-role" data-emp-id="' + esc(selectedUser.id) + '" data-role-id="' + esc(r.id) + '"' +
                (granted ? ' checked' : '') + (canEditThis ? '' : ' disabled') + ' />' +
              '<span class="switch-slider"></span>' +
            '</label>' +
          '</div>' +
          '<div style="font-size:12px; color:var(--text-secondary);">' + esc(r.description) + '</div>' +
          '<div class="role-drawer-meta">' + r.viewCount + ' views · ' + r.actionCount + ' actions</div>' +
        '</div>';
      }).join('');

      drawerHtml =
        '<aside class="card am-drawer">' +
          '<div class="card-header" style="margin-bottom:4px;">' +
            '<div>' +
              '<div style="font-weight:700; font-size:14.5px;">Role &amp; Access Settings</div>' +
              '<div style="font-size:12px; color:var(--text-muted);">' + esc(selectedUser.name) + ' · ' + esc(selectedUser.email) + '</div>' +
            '</div>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="am-close-drawer" aria-label="Close drawer">✕</button>' +
          '</div>' +
          roleCardsHtml +
          (canDelete
            ? '<button type="button" class="btn btn-secondary btn-sm danger-text" style="border-color:var(--rose-border); width:100%; margin-top:4px;" data-action="am-delete-user" data-emp-id="' + esc(selectedUser.id) + '">Permanently Delete User Profile</button>'
            : '<div style="font-size:11.5px; color:var(--text-muted); text-align:center;">Profile deletion requires Admin access level.</div>') +
        '</aside>';
    }

    return headerHtml +
      '<div class="am-layout' + (selectedUser ? '' : ' no-drawer') + '">' +
        '<div class="card">' +
          '<div class="am-toolbar">' +
            '<div class="am-toolbar-left"><h2 class="card-title" style="margin:0;">Users Directory</h2><span class="status-pill status-billable tabular">' + state.employees.length + ' total users</span></div>' +
            '<div class="am-toolbar-right">' +
              '<label style="display:inline-flex; align-items:center; gap:6px; font-size:12.5px; cursor:pointer;"><input type="checkbox" id="am-show-revoked"' + (accessUi.showRevoked ? ' checked' : '') + ' />Show Revoked Users</label>' +
              '<input type="search" id="am-search" class="input" style="width:210px; padding:6px 10px;" placeholder="Search users..." value="' + esc(accessUi.search) + '" />' +
            '</div>' +
          '</div>' +
          '<div class="table-wrap"><table><thead><tr><th>User Identity</th><th>Created Date</th><th>Granted Roles</th><th>Administration</th></tr></thead><tbody>' +
            (userRowsHtml || '<tr><td colspan="4" class="empty-state">No matching users found.</td></tr>') +
          '</tbody></table></div>' +
        '</div>' +
        drawerHtml +
      '</div>';
  }

  function renderNotifications(state) {
    var tz = state.selectedTimezone;
    var activeEmp = Solari.Store.getActiveEmployee();
    var canDispatch = Solari.Store.hasPermission('dispatch_alerts');
    var visibleEmployees = canDispatch ? state.employees : [activeEmp];

    var agentDigestRows = visibleEmployees.map(function (emp) {
      var s = Solari.Time.getPreviousDaySummary(state, emp.id, tz);
      return '<tr>' +
        '<td><strong>' + esc(emp.name) + '</strong><div style="font-size:11.5px; color:var(--text-muted);">' + esc(emp.email) + '</div></td>' +
        '<td class="tabular">' + esc(s.dateKey) + '</td>' +
        '<td class="tabular"><strong>' + esc(Solari.Time.formatDuration(s.netWorkedMs, false)) + '</strong></td>' +
        '<td class="tabular">' + esc(Solari.Time.formatDuration(s.billableMs, false)) + '</td>' +
        '<td class="tabular">' + esc(Solari.Time.formatDuration(s.unpaidBreakMs, false)) + '</td>' +
        '<td>' + esc(emp.notifyChannel || 'In-App Digest') + '</td>' +
        '<td><button type="button" class="btn btn-secondary btn-xs" data-action="notify-agent-id" data-emp-id="' + esc(emp.id) + '">Send Digest</button></td>' +
      '</tr>';
    }).join('');

    var visibleAlerts = state.notifications.filter(function (n) {
      if (isSentinelBotNotification(n)) return false;
      return canDispatch ? true : n.employeeId === activeEmp.id;
    });

    var alertsHtml = visibleAlerts.map(function (n) {
      var ts = n.dispatchedAt != null ? n.dispatchedAt : n.at;
      var sentLabel = ts != null ? Solari.Time.formatTimeInZone(ts, tz, true) : '—';
      return '<div class="alert-item' + (n.read ? '' : ' unread') + '">' +
        '<div>' +
          '<div class="alert-title">' + esc(n.employeeName) + ' — ' + esc(n.title) + '</div>' +
          '<div class="alert-body">' + esc(n.message) + '</div>' +
          '<div class="alert-meta"><span>Channel: <strong>' + esc(n.channel) + '</strong></span><span>Day: <strong>' + esc(n.dateKey) + '</strong></span><span>Sent: ' + esc(sentLabel) + ' (' + esc(tz) + ')</span></div>' +
        '</div>' +
        '<div style="display:flex; align-items:flex-start; gap:6px; flex-shrink:0;">' +
          (!n.read ? '<button type="button" class="btn btn-secondary btn-xs" data-action="mark-alert-read" data-notif-id="' + esc(n.id) + '">Mark Read</button>' : '<span style="font-size:11.5px; color:var(--text-muted);">Read</span>') +
        '</div>' +
      '</div>';
    }).join('');

    var desktopPerm = ('Notification' in global) ? global.Notification.permission : 'unsupported';
    var alertsOn = (Solari.UI && typeof Solari.UI.isNotificationsEnabled === 'function') ? Solari.UI.isNotificationsEnabled() : true;

    return '' +
      '<div class="page-header">' +
        '<div><h1 class="page-title">Agent Previous-Day Hours &amp; Chat Notifications</h1><p class="page-subtitle">Manage mention pop-ups, desktop alerts, and previous day hour digests in <strong>' + esc(tz) + '</strong></p></div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="notif-switch-card ' + (alertsOn ? 'is-on' : 'is-off') + '" data-action="toggle-notifications" role="switch" aria-checked="' + String(alertsOn) + '">' +
            '<span class="notif-toggle-track"><span class="notif-toggle-thumb"></span></span>' +
            '<span>Notifications ' + (alertsOn ? 'ON' : 'OFF') + '</span>' +
          '</button>' +
          (desktopPerm !== 'granted' && desktopPerm !== 'unsupported' ? '<button type="button" class="btn btn-secondary btn-sm" data-action="enable-desktop-notify">Enable Browser Alerts</button>' : '') +
          (canDispatch ? '<button type="button" class="btn btn-primary btn-sm" data-action="notify-all-prev-day">Notify All Agents of Yesterday\'s Hours</button>' : '') +
        '</div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title">Daily Notification Schedule &amp; Preview</h2>' +
          '<div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">' +
            '<label style="display:inline-flex; align-items:center; gap:6px; font-size:13px; cursor:pointer;"><input type="checkbox" id="chk-auto-notify"' + (state.autoNotifyOnOpen ? ' checked' : '') + ' />Auto-notify on login</label>' +
            '<label style="display:inline-flex; align-items:center; gap:6px; font-size:13px;">Digest time: <input type="time" id="input-digest-time" class="input" style="width:auto; padding:4px 8px;" value="' + esc(state.digestScheduleTime || '08:30') + '" /></label>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>Agent</th><th>Yesterday</th><th>Net Total</th><th>Billable</th><th>Unpaid Breaks</th><th>Delivery Channel</th><th>Action</th></tr></thead><tbody>' + agentDigestRows + '</tbody></table></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">Dispatched Agent Alerts (' + visibleAlerts.length + ')</h2>' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            ((Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())
              ? '<button type="button" class="btn btn-ghost btn-xs" data-action="open-command-center-bot-alerts">🤖 Bot Alerts moved to Command Center →</button>'
              : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="mark-all-alerts-read">Mark All Read</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; flex-direction:column; gap:10px;">' + (alertsHtml || '<div class="empty-state">No notifications dispatched yet.</div>') + '</div>' +
      '</div>';
  }

  function computeHealthSnapshot(state, st, sysError) {
    var nowMs = Date.now();
    var allAlerts = getMergedSentinelAlerts(state, st);
    var fail1h = allAlerts.filter(function (n) {
      var ts = Number(n.dispatchedAt || n.at || 0);
      return ts >= (nowMs - 3600000) && isHealthFailureAlert(n);
    }).length;
    var http500Count1h = allAlerts.filter(function (n) {
      var ts = Number(n.dispatchedAt || n.at || 0);
      var tLow = String((n && (n.sentinelType || n.type || n.title)) || '').toLowerCase();
      return ts >= (nowMs - 3600000) && (tLow.indexOf('500') !== -1 || tLow.indexOf('server_error') !== -1);
    }).length;
    var fail24h = allAlerts.filter(function (n) {
      var ts = Number(n.dispatchedAt || n.at || 0);
      return ts >= (nowMs - 86400000) && isHealthFailureAlert(n);
    }).length;

    if (st && st.health && typeof st.health.score === 'number') {
      return {
        score: st.health.score,
        status: st.health.status || (st.health.score >= 90 ? 'healthy' : (st.health.score >= 60 ? 'degraded' : 'critical')),
        checks: st.health.checks || {},
        fail1h: Math.max(fail1h, typeof st.health.recentFailureCount1h === 'number' ? st.health.recentFailureCount1h : 0),
        fail24h: Math.max(fail24h, typeof st.health.recentFailureCount24h === 'number' ? st.health.recentFailureCount24h : 0)
      };
    }

    var vps = st && st.vpsCtl;
    var wg = st && st.wgEasy;
    var chat = st && st.chat;
    var online = (typeof navigator === 'undefined' || navigator.onLine !== false);
    var score = online ? 100 : 15;
    if (sysError) score = Math.min(score, 40);
    if (wg && wg.ok === false) score -= 25;
    if (vps && vps.ok === false) score -= 25;
    else if (vps && vps.proxyHealthy === false) score -= 15;
    if (chat && chat.ok === false) score -= 15;
    if (fail1h >= 3) score -= 15;
    else if (fail1h > 0) score -= 5;
    if (http500Count1h > 0) score -= Math.min(35, http500Count1h * 15);
    score = Math.max(0, Math.min(100, score));

    var status = score >= 90 ? 'healthy' : (score >= 60 ? 'degraded' : 'critical');
    return {
      score: score,
      status: status,
      fail1h: fail1h,
      fail24h: fail24h,
      checks: {
        erpApi: { ok: online && !sysError, latencyMs: st && st.erpLatencyMs ? st.erpLatencyMs : null },
        wgEasy: { ok: wg ? Boolean(wg.ok) : null, latencyMs: wg && wg.latencyMs != null ? wg.latencyMs : null },
        proxy: { ok: vps ? Boolean(vps.proxyHealthy) : null, mode: vps && vps.mode ? vps.mode : 'unknown' },
        vpsCtl: { ok: vps ? (vps.ok !== false && Boolean(vps.mode)) : null, latencyMs: vps && vps.latencyMs != null ? vps.latencyMs : null },
        chat: { ok: chat ? Boolean(chat.ok) : null, latencyMs: chat && chat.latencyMs != null ? chat.latencyMs : null }
      }
    };
  }

  function renderHealthMeterHtml(state, st, tz) {
    var h = computeHealthSnapshot(state, st, sysCtlUi.error);
    var browserOnline = (typeof navigator === 'undefined' || navigator.onLine !== false);
    var labelTxt = h.status === 'healthy'
      ? 'All Systems Operational'
      : (h.status === 'degraded' ? 'Degraded Performance' : 'Connectivity Drop / Issue');
    var pillCls = h.status === 'healthy' ? 'status-in' : (h.status === 'degraded' ? 'status-break' : 'status-late');
    var fillCls = h.status === 'healthy' ? 'is-healthy' : (h.status === 'degraded' ? 'is-degraded' : 'is-critical');

    var c = h.checks || {};
    function subTile(title, obj, extra) {
      var has500Burst = Boolean(obj && Number(obj.recent500Count15m) > 0);
      var dotCls = has500Burst ? 'is-down' : (obj && obj.ok === true ? 'is-up' : (obj && obj.ok === false ? 'is-down' : 'is-idle'));
      var statTxt = has500Burst ? (obj.recent500Count15m + ' 5xx/15m') : (obj && obj.ok === true ? 'Online' : (obj && obj.ok === false ? 'Down / Drop' : 'Pending'));
      var latTxt = (obj && typeof obj.latencyMs === 'number') ? (obj.latencyMs + 'ms') : (extra || '');
      return '<div class="health-sub-tile">' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">' +
          '<span style="font-size:11.5px; font-weight:600; color:var(--text-primary);">' + esc(title) + '</span>' +
          '<span class="health-dot ' + dotCls + '"></span>' +
        '</div>' +
        '<div style="font-size:11px; color:var(--text-muted); display:flex; justify-content:space-between; margin-top:3px;">' +
          '<span>' + esc(statTxt) + '</span>' +
          '<span class="tabular">' + esc(latTxt || '—') + '</span>' +
        '</div>' +
      '</div>';
    }

    var hist = Array.isArray(sysCtlUi.healthHistory) ? sysCtlUi.healthHistory.slice(-20) : [];
    var sparkBarsHtml = hist.length
      ? hist.map(function (pt) {
          var pct = Math.max(12, Math.min(100, Number(pt.score) || 0));
          var barCls = pt.status === 'healthy' ? 'is-healthy' : (pt.status === 'degraded' ? 'is-degraded' : 'is-critical');
          var tStr = Solari.Time.formatTimeInZone(pt.at, tz, false);
          return '<div class="health-spark-bar ' + barCls + '" style="height:' + pct + '%;" title="' + esc(tStr + ' · ' + pt.score + '% (' + pt.status + ')') + '"></div>';
        }).join('')
      : '<span style="font-size:11px; color:var(--text-muted);">Live samples record every 30s or on Refresh</span>';

    var tcMonLive = (sysCtlUi.tcMonitor && sysCtlUi.tcMonitor.audit) || (st && st.timeclockMonitor) || null;
    var tcTileObj = tcMonLive
      ? {
          ok: tcMonLive.status === 'healthy',
          latencyMs: null,
          customStat: tcMonLive.healthScore + '% · ' + ((tcMonLive.stats && tcMonLive.stats.totalFindings) || 0) + ' issues'
        }
      : { ok: null, latencyMs: null, customStat: 'Click Monitor' };

    return '' +
      '<div class="card health-meter-card" id="sysctl-health-meter" style="margin-bottom:16px;">' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:10px;">' +
          '<div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">' +
            '<div class="health-score-badge tabular ' + fillCls + '">' + h.score + '%</div>' +
            '<div>' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                '<strong style="font-size:14.5px;">Live Connectivity &amp; System Health Meter</strong>' +
                '<span class="status-pill ' + pillCls + '">' + esc(labelTxt) + '</span>' +
              '</div>' +
              '<div style="font-size:12px; color:var(--text-muted); margin-top:2px;">' +
                'Browser Link: <strong>' + (browserOnline ? 'Connected' : 'Offline') + '</strong> · ' +
                '<button type="button" class="btn-ghost btn-xs" style="padding:0 4px; font-weight:600;" data-action="sysctl-tab" data-tab="bot-alerts">' +
                  'Connectivity / Bot Drops: ' + h.fail1h + ' (1h) · ' + h.fail24h + ' (24h) →' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">' +
            '<div style="font-size:10.5px; color:var(--text-muted); font-weight:600;">RECENT HEALTH TREND (AUTO-POLL 30s)</div>' +
            '<div class="health-sparkline">' + sparkBarsHtml + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="health-meter-track"><div class="health-meter-fill ' + fillCls + '" style="width:' + h.score + '%;"></div></div>' +
        '<div class="health-sub-grid" style="margin-top:12px;">' +
          subTile('ERP API & D1', c.erpApi, 'Cloudflare') +
          subTile('WireGuard VPN', c.wgEasy, 'Vultr CA') +
          subTile('US Residential Proxy', c.proxy, (c.proxy && c.proxy.mode) ? c.proxy.mode : 'SOCKS5') +
          subTile('VPS Watchdog', c.vpsCtl, '30s probe') +
          subTile('Team Chat', c.chat, 'Rocket.Chat') +
          '<div class="health-sub-tile" style="cursor:pointer;" data-action="sysctl-tab" data-tab="timeclock-monitor" title="Open Payroll & Timeclock Monitor">' +
            '<div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">' +
              '<span style="font-size:11.5px; font-weight:600; color:var(--text-primary);">Payroll &amp; Timeclock</span>' +
              '<span class="health-dot ' + (tcTileObj.ok === true ? 'is-up' : (tcTileObj.ok === false ? 'is-down' : 'is-idle')) + '"></span>' +
            '</div>' +
            '<div style="font-size:11px; color:var(--text-muted); display:flex; justify-content:space-between; margin-top:3px;">' +
              '<span>' + esc(tcTileObj.customStat) + '</span>' +
              '<span class="tabular">Watchdog →</span>' +
            '</div>' +
          '</div>' +
          (function () {
            var smLive = sysCtlUi.syncMonitor || (st && st.syncIntegrity) || null;
            var smBugs = smLive ? Number(smLive.bugCount || (Array.isArray(smLive.clientBugs) ? smLive.clientBugs.length : 0)) : 0;
            var smDrops = smLive ? Number(smLive.blockedDropCount || (Array.isArray(smLive.blockedDrops) ? smLive.blockedDrops.length : 0)) : 0;
            var smAnom = smLive ? Number(smLive.anomalyCount || (Array.isArray(smLive.anomalies) ? smLive.anomalies.length : 0)) : 0;
            var smOk = smLive ? (smAnom === 0 && smDrops === 0 && smBugs === 0) : null;
            var smStat = smLive
              ? (smOk ? ('Shield ON · 0 bugs') : (smDrops + ' drops · ' + smBugs + ' bugs'))
              : 'Shield ON · Audit';
            return '<div class="health-sub-tile" style="cursor:pointer;" data-action="sysctl-tab" data-tab="sync-monitor" title="Open Sync Integrity & Bug Capture Monitor">' +
              '<div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">' +
                '<span style="font-size:11.5px; font-weight:600; color:var(--text-primary);">Sync &amp; Bug Guard</span>' +
                '<span class="health-dot ' + (smOk === true ? 'is-up' : (smOk === false ? 'is-down' : 'is-idle')) + '"></span>' +
              '</div>' +
              '<div style="font-size:11px; color:var(--text-muted); display:flex; justify-content:space-between; margin-top:3px;">' +
                '<span>' + esc(smStat) + '</span>' +
                '<span class="tabular">Monitor →</span>' +
              '</div>' +
            '</div>';
          })() +
        '</div>' +
      '</div>';
  }

  function renderSystemControlBox(state) {
    if (!(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())) {
      return '<div class="card"><div class="empty-state">Command Center is strictly restricted to Executive / Admin access.</div></div>';
    }
    var tz = state.selectedTimezone || 'America/Los_Angeles';
    var st = sysCtlUi.status || {};
    var vps = st.vpsCtl || null;
    var wg = st.wgEasy || null;
    var chat = st.chat || null;
    var integ = (state && state.integrations) || {};
    var usBrowser = integ.usPortalBrowser || { enabled: false, browserUrl: 'https://us-browser.solaristaffing.net', seatUrls: {} };
    var eodCfg = integ.eodReportConfig || { enabled: true, sendOnClockOut: true };
    var chatForwardingOn = Boolean(integ.rocketChat && integ.rocketChat.sentinelChatForwarding === true);
    var pausedIds = Array.isArray(st.pausedPeerIds) ? st.pausedPeerIds : (Array.isArray(integ.vpnKillswitchPausedIds) ? integ.vpnKillswitchPausedIds : []);

    var sentinelAlertsAll = getMergedSentinelAlerts(state, st);
    var unreadSentinelCount = sentinelAlertsAll.filter(function (n) { return !n.read; }).length;

    var vpsOnline = Boolean(vps && vps.ok !== false && vps.mode);
    var curMode = vpsOnline ? String(vps.mode) : 'unknown';
    var autoFailover = vpsOnline ? (vps.autoFailover !== false) : true;
    var proxyHealthy = vpsOnline ? Boolean(vps.proxyHealthy) : null;

    var modeBadgeCls = 'status-out';
    var modeBadgeTxt = sysCtlUi.loading ? '⚪ Checking Live Status…' : '⚪ Control Agent Connecting / Unreachable';
    if (curMode === 'residential') {
      modeBadgeCls = 'status-in';
      modeBadgeTxt = '🟢 Residential ISP Active (207.97.186.236)';
    } else if (curMode === 'direct') {
      modeBadgeCls = 'status-break';
      modeBadgeTxt = '🟡 Direct Vultr US Bypass (149.28.85.209)';
    } else if (curMode === 'failover_direct') {
      modeBadgeCls = 'status-break';
      modeBadgeTxt = '🟠 Auto-Failover Active → Direct Vultr US';
    } else if (curMode === 'killswitch' || curMode === 'killswitch_revert' || pausedIds.length > 0) {
      modeBadgeCls = 'status-late';
      modeBadgeTxt = pausedIds.length > 0 ? ('🔴 Killswitch Engaged (' + pausedIds.length + ' peers paused)') : '🔴 Killswitch Bypass Active';
    }

    var localVpnCount = (state.employees || []).filter(function (e) { return e && e.vpnClientId; }).length;
    var localVpnActive = (state.employees || []).filter(function (e) { return e && e.vpnClientId && e.vpnEnabled !== false; }).length;
    var wgTotal = (wg && wg.ok) ? wg.total : localVpnCount;
    var wgEnabled = (wg && wg.ok) ? wg.enabled : localVpnActive;

    var pTest = sysCtlUi.proxyTest;
    var pTestHtml = sysCtlUi.testingProxy
      ? '<span style="font-size:12px; color:var(--text-muted);">Testing 207.97.186.236 against villagebeverlyhills.com &amp; eTRAKiT…</span>'
      : (pTest
          ? '<div style="margin-top:8px; padding:6px 10px; border-radius:6px; background:var(--surface-subtle); font-size:12px;">' +
              '<strong>Live Probe:</strong> IP <code>' + esc(pTest.exitIp || '—') + '</code> · ' +
              'VBH <strong>' + esc(pTest.vbhStatus || 'ERR') + '</strong> · ' +
              'eTRAKiT <strong>' + esc(pTest.etrakitStatus || 'ERR') + '</strong>' +
              (pTest.error ? ' · <span style="color:var(--rose);">' + esc(pTest.error) + '</span>' : '') +
            '</div>'
          : '');

    var lastSyncLabel = sysCtlUi.lastFetchedAt ? new Date(sysCtlUi.lastFetchedAt).toLocaleTimeString() : 'Not fetched yet';

    var activeTab = sysCtlUi.tab === 'bot-alerts'
      ? 'bot-alerts'
      : (sysCtlUi.tab === 'timeclock-monitor'
          ? 'timeclock-monitor'
          : (sysCtlUi.tab === 'sync-monitor'
              ? 'sync-monitor'
              : (sysCtlUi.tab === 'security-deploy' ? 'security-deploy' : 'systems')));

    var systemsTabHtml = '' +
      '<div class="card" id="sysctl-killswitch-card" style="margin-bottom:16px; border:1px solid var(--border-strong);">' +
        '<div class="card-header">' +
          '<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">' +
            '<h2 class="card-title">🛑 Emergency Killswitch &amp; Routing Failover</h2>' +
            '<span class="status-pill ' + modeBadgeCls + '">' + esc(modeBadgeTxt) + '</span>' +
          '</div>' +
          '<button type="button" class="btn btn-xs ' + (autoFailover ? 'btn-emerald' : 'btn-ghost') + '" data-action="sysctl-toggle-autofailover">' +
            'Auto-Failover Watchdog: ' + (autoFailover ? 'ON' : 'OFF') +
          '</button>' +
        '</div>' +
        '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 12px; line-height:1.5;">' +
          'If the Los Angeles Residential Proxy breaks or drops, the 30-second Auto-Failover Watchdog automatically reverts WireGuard agents back to Direct Vultr US (<code>149.28.85.209</code>) so nobody loses internet access, and auto-heals once healthy. Use the buttons below for instant manual override or full pause.' +
          (vps && vps.lastSwitchReason ? ' <br/><strong>Last failover event:</strong> ' + esc(vps.lastSwitchReason) : '') +
        '</p>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<button type="button" class="btn btn-emerald btn-sm" data-action="sysctl-mode-residential">🟢 Residential ISP Mode (207.97.186.236)</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="sysctl-mode-direct">🟡 Revert to Direct US (Bypass Proxy)</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-action="sysctl-killswitch">🔴 Emergency Killswitch (Revert &amp; Pause All VPN)</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="sysctl-restore-peers">' +
            '▶ Restore Paused VPN Peers' + (pausedIds.length ? ' (' + pausedIds.length + ')' : '') +
          '</button>' +
        '</div>' +
      '</div>' +

      '<div class="grid-2" style="gap:14px;">' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h3 class="card-title">🇺🇸 US WireGuard VPN</h3>' +
            '<span class="status-pill ' + (wg && wg.ok === false ? 'status-late' : (wgEnabled > 0 ? 'status-in' : 'status-out')) + '">' +
              (wg && wg.ok === false ? 'Unreachable' : (wgEnabled + ' / ' + wgTotal + ' Peers Enabled')) +
            '</span>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">Endpoint: <code>us-vpn.solaristaffing.net:51820</code> · Vultr CA (<code>149.28.85.209</code>). Dedicated per-agent tunnels managed in HR Hub.</p>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-danger btn-xs" data-action="sysctl-pause-peers">⏸ Pause All Peers</button>' +
            '<button type="button" class="btn btn-emerald btn-xs" data-action="sysctl-restore-peers">▶ Restore Peers</button>' +
            '<a href="https://vpn-admin.solaristaffing.net" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs" style="margin-left:auto;">Open VPN Admin ↗</a>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h3 class="card-title">🏠 US Residential ISP Proxy</h3>' +
            '<span class="status-pill ' + (proxyHealthy === true ? 'status-in' : (proxyHealthy === false ? 'status-late' : 'status-out')) + '">' +
              (proxyHealthy === true ? 'Healthy · 207.97.186.236' : (proxyHealthy === false ? 'Unhealthy / Bypassed' : 'Click Refresh')) +
            '</span>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">Dedicated Los Angeles SOCKS5 gateway (<code>207.97.186.236:12324</code>) for AWS-WAF / F5 portals (<code>villagebeverlyhills.com</code>, <code>eTRAKiT</code>).</p>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-emerald btn-xs" data-action="sysctl-mode-residential">ON (Residential)</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-mode-direct">OFF (Bypass)</button>' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="sysctl-test-proxy"' + (sysCtlUi.testingProxy ? ' disabled' : '') + '>🧪 Test VBH &amp; eTRAKiT</button>' +
          '</div>' +
          pTestHtml +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h3 class="card-title">🌐 Legacy US Browser Seats</h3>' +
            '<span class="status-pill ' + (usBrowser.enabled ? 'status-in' : 'status-out') + '">' + (usBrowser.enabled ? 'ON' : 'OFF') + '</span>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">In-ERP KasmVNC iframe portal (<code>us1–us11.solaristaffing.net</code>, ' + Object.keys(usBrowser.seatUrls || {}).length + ' assigned seats).</p>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-xs ' + (usBrowser.enabled ? 'btn-danger' : 'btn-emerald') + '" data-action="sysctl-toggle-us-browser">' +
              (usBrowser.enabled ? 'Turn OFF Browser Seats' : 'Turn ON Browser Seats') +
            '</button>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h3 class="card-title">💬 Team Chat &amp; Jitsi Video</h3>' +
            '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
              (function () {
                var rcUpd = (st && st.rocketChatUpdater) || {};
                var curVer = String(rcUpd.currentVersion || (chat && chat.version) || '').trim();
                var latVer = String(rcUpd.latestVersion || '').trim();
                var updAvail = Boolean(rcUpd.updateAvailable && latVer && curVer && latVer !== curVer);
                var daemonOn = Boolean(rcUpd.daemonOnline);
                var statusPill = '<span class="status-pill ' + (chat && chat.ok ? 'status-in' : (chat && chat.ok === false ? 'status-late' : 'status-out')) + '">' +
                  (chat && chat.ok ? ('Online · v' + esc(curVer || 'Live')) : (chat && chat.ok === false ? 'Unreachable' : 'Embedded Live')) +
                '</span>';
                var verPill = latVer
                  ? (updAvail
                      ? '<span class="status-pill status-break" style="font-size:10.5px;">⬆ v' + esc(latVer) + ' Available</span>'
                      : '<span class="status-pill status-in" style="font-size:10.5px;">✓ Latest (v' + esc(latVer) + ')</span>')
                  : '';
                var dPill = '<span class="status-pill ' + (daemonOn ? 'status-in' : 'status-out') + '" style="font-size:10px;" title="Local Docker Auto-Updater Daemon">' +
                  (daemonOn ? '🟢 Updater Ready' : '⚪ Updater Standby') +
                '</span>';
                return statusPill + verPill + dPill;
              })() +
            '</div>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">Rocket.Chat (<code>chat.solaristaffing.net</code>) with Jitsi VideoConf. Bot alerts are routed to Command Center → <strong>Bot Alerts</strong> (' + (chatForwardingOn ? '#systemlogs mirror ON' : '#systemlogs mirror OFF') + ').</p>' +
          (function () {
            var rcUpd = (st && st.rocketChatUpdater) || {};
            var job = rcUpd.activeJob || rcUpd.lastJob || null;
            var isBusy = Boolean(job && (job.status === 'queued' || job.status === 'pulling' || job.status === 'restarting' || job.status === 'verifying'));
            var jobMsgHtml = job
              ? '<div style="font-size:11.5px; padding:6px 9px; border-radius:7px; margin-bottom:10px; background:var(--surface-subtle); border:1px solid var(--border); color:var(--text-secondary);">' +
                  '<strong>' + (isBusy ? '⏳ ' : (job.status === 'completed' ? '✅ ' : (job.status === 'failed' ? '❌ ' : 'ℹ '))) + esc(job.message || job.status) + '</strong>' +
                  (job.updatedAt ? (' <span class="muted">(' + esc(Solari.Time.formatTimeInZone(job.updatedAt, tz, false)) + ')</span>') : '') +
                '</div>'
              : '';
            return jobMsgHtml +
              '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
                '<button type="button" class="btn btn-primary btn-xs" id="btn-sysctl-rc-update" data-action="sysctl-rc-update"' + (isBusy ? ' disabled' : '') + '>' +
                  (isBusy ? ('⏳ ' + esc(job.status) + '…') : '🚀 Update Rocket.Chat') +
                '</button>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="emp-chat">Open Team Chat ↗</button>' +
                '<a href="https://chat.solaristaffing.net" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs" style="margin-left:auto;">Open Chat Direct ↗</a>' +
              '</div>';
          })() +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h3 class="card-title">📧 Automated Invoice EOD Dispatch</h3>' +
            '<span class="status-pill ' + (eodCfg.enabled !== false ? 'status-in' : 'status-out') + '">' + (eodCfg.enabled !== false ? 'ON (Auto on Clock-Out)' : 'OFF') + '</span>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">Server-side clock-out EOD email trigger for iPermit Invoice (' + esc(eodCfg.timezone || 'America/Los_Angeles') + '). Last sent: <strong>' + esc(eodCfg.lastSentDateKey || 'None') + '</strong>.</p>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-xs ' + (eodCfg.enabled !== false ? 'btn-danger' : 'btn-emerald') + '" data-action="sysctl-toggle-eod">' +
              (eodCfg.enabled !== false ? 'Turn OFF Auto EOD' : 'Turn ON Auto EOD') +
            '</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-view-jump="client-reporting">Open Reporting ↗</button>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-header">' +
            '<h3 class="card-title">⚡ ERP Cloud Sync &amp; Timeclock Engine</h3>' +
            '<span class="status-pill status-in">Active · Release v32</span>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">Release v32 live on Cloudflare D1/KV: Final Inspection Ops Hub, Digital Site Plan Studio, Timecards &amp; Payroll Run, hardened sync self-healing, and inline Antigravity Diagnostic Console.</p>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
            '<span class="status-pill ' + (st && st.integrationsHealth && st.integrationsHealth.airtableConfigured ? 'status-in' : 'status-out') + '" style="font-size:10.5px;">' +
              (st && st.integrationsHealth && st.integrationsHealth.airtableConfigured ? '✓ Airtable Live' : 'Airtable: Pending') +
            '</span>' +
            '<span class="status-pill ' + (st && st.integrationsHealth && st.integrationsHealth.geminiConfigured ? 'status-in' : 'status-out') + '" style="font-size:10.5px;">' +
              (st && st.integrationsHealth && st.integrationsHealth.geminiConfigured ? '✓ Gemini 3.5 AI Live' : 'Gemini: Fallback') +
            '</span>' +
            '<button type="button" class="btn btn-ghost btn-xs" style="margin-left:auto;" data-action="sysctl-tab" data-tab="bot-alerts">🤖 Inspect Bot Alerts (' + unreadSentinelCount + ' unread) →</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    var curAlertFilter = sysCtlUi.alertFilter || 'all';
    var searchQ = String(sysCtlUi.alertSearch || '').trim().toLowerCase();
    var manualFixJobs = (st && Array.isArray(st.manualFixJobs)) ? st.manualFixJobs : [];
    var agBridge = (st && st.antigravityBridge) ? st.antigravityBridge : null;
    var agBridgeOnline = Boolean(agBridge && agBridge.online);
    var agLastSeenAgo = (agBridge && agBridge.lastSeenAt) ? Math.max(0, Math.round((Date.now() - Number(agBridge.lastSeenAt)) / 1000)) : null;
    var activeAlertsAll = sentinelAlertsAll.filter(function (n) { return n && n.archived !== true; });
    var archivedAlertsAll = sentinelAlertsAll.filter(function (n) { return n && n.archived === true; });
    var activeUnreadCount = activeAlertsAll.filter(function (n) { return !n.read; }).length;
    var needsFixCount = activeAlertsAll.filter(function (n) {
      if (!isManualFixEligibleAlert(n)) return false;
      var j = findFixJobForAlert(n, manualFixJobs);
      return !(j && j.status === 'completed');
    }).length;
    var filteredAlerts = (curAlertFilter === 'archived' ? archivedAlertsAll : activeAlertsAll).filter(function (n) {
      var tp = String(n.sentinelType || n.type || '').toLowerCase();
      var ttl = String(n.title || '').toLowerCase();
      var msg = String(n.message || '').toLowerCase();
      var empNm = String(n.employeeName || '').toLowerCase();
      if (curAlertFilter === 'archived') {
        // show all archived items matching search
      } else if (curAlertFilter === 'needs-fix') {
        if (!isManualFixEligibleAlert(n)) return false;
        var nfJob = findFixJobForAlert(n, manualFixJobs);
        if (nfJob && nfJob.status === 'completed') return false;
      } else if (curAlertFilter === 'critical') {
        if (n.selfHealed || n.fixedByAntigravity) return false;
        if (tp.indexOf('overdue_shift_resolved') !== -1 || tp.indexOf('overbreak_resolved') !== -1 || tp.indexOf('recovered') !== -1) return false;
        if (!/(fail|drop|error|500|killswitch|auto_sign_out|desync|overdue_shift)/.test(tp + ' ' + ttl)) return false;
      } else if (curAlertFilter === 'vpn') {
        if (!/(command_center|vpn|failover|killswitch)/.test(tp + ' ' + ttl)) return false;
      } else if (curAlertFilter === 'timeclock') {
        if (!/(overbreak|overlunch|overdue_shift|break|status|clock|sign_out|sync|desync)/.test(tp + ' ' + ttl)) return false;
      } else if (curAlertFilter === 'unread') {
        if (n.read) return false;
      }
      if (searchQ) {
        var hay = ttl + ' ' + msg + ' ' + empNm + ' ' + tp;
        if (hay.indexOf(searchQ) === -1) return false;
      }
      return true;
    });

    var botAlertsListHtml = filteredAlerts.map(function (n) {
      var ts = n.dispatchedAt != null ? n.dispatchedAt : n.at;
      var ptStr = ts ? Solari.Time.formatTimeInZone(ts, 'America/Los_Angeles', true) : '—';
      var phtStr = ts ? Solari.Time.formatTimeInZone(ts, 'Asia/Manila', true) : '—';
      var tLow = String(n.sentinelType || n.type || n.title || '').toLowerCase();
      var fixJob = findFixJobForAlert(n, manualFixJobs);
      var isFixed = Boolean(n.fixedByAntigravity || (fixJob && fixJob.status === 'completed'));
      var isHealed = Boolean(n.selfHealed);
      var isOkAlert = isFixed || isHealed || /(overdue_shift_resolved|overbreak_resolved|status_sync_recovered|state_sync_recovered|antigravity_fix_completed|recover|restore)/.test(tLow);
      var isCritAlert = !isOkAlert && /(overdue_shift_alert|overbreak_alert|overlunch_alert|api_http_500|server_500|client_runtime_error|state_sync_failed|status_sync_failed|delayed_break_sync|fail|killswitch|auto_sign_out|error|500|desync)/.test(tLow);
      var sevCls = isCritAlert ? 'sev-critical' : (isOkAlert ? 'sev-ok' : 'sev-warn');
      var eligibleForManualFix = isManualFixEligibleAlert(n) && !isFixed;
      var isDispatching = Boolean(sysCtlUi.manualFixPendingIds && sysCtlUi.manualFixPendingIds[n.id]);
      var fixBadgeHtml = '';
      var fixBtnHtml = '';
      if (n.archived) {
        fixBadgeHtml = '<span class="status-pill status-out" style="font-size:10px; padding:1px 7px;">📦 Archived · Fixed</span>';
      } else if (isFixed) {
        fixBadgeHtml = '<span class="status-pill status-in" style="font-size:10px; padding:1px 7px;">✅ Fixed by Antigravity</span>';
      } else if (isHealed) {
        fixBadgeHtml = '<span class="status-pill status-in" style="font-size:10px; padding:1px 7px;">✅ Self-Healed</span>';
      } else if (fixJob && fixJob.status === 'running') {
        fixBadgeHtml = '<span class="status-pill status-billable" style="font-size:10px; padding:1px 7px;">⚡ Antigravity Fixing…</span>';
      } else if (fixJob && fixJob.status === 'queued') {
        fixBadgeHtml = '<span class="status-pill status-break" style="font-size:10px; padding:1px 7px;">🤖 Queued for Antigravity</span>';
      } else if (fixJob && fixJob.status === 'diagnosed') {
        fixBadgeHtml = '<span class="status-pill status-break" style="font-size:10px; padding:1px 7px;">🔍 Root Cause Found — Needs Code Deploy</span>';
      } else if (fixJob && fixJob.status === 'needs_real_fix') {
        fixBadgeHtml = '<span class="status-pill status-late" style="font-size:10px; padding:1px 7px;">⚠ Verification Rejected — Still Open</span>';
      } else if (fixJob && fixJob.status === 'failed') {
        fixBadgeHtml = '<span class="status-pill status-late" style="font-size:10px; padding:1px 7px;">⚠ Fix Failed</span>';
      } else if (eligibleForManualFix) {
        fixBadgeHtml = '<span class="status-pill status-late" style="font-size:10px; padding:1px 7px;">🔴 Unhealed</span>';
      }
      if (eligibleForManualFix) {
        var jobActive = Boolean(fixJob && (fixJob.status === 'running' || (fixJob.status === 'queued' && (Date.now() - Number(fixJob.createdAt || 0)) < 120000)));
        var btnLabel = isDispatching
          ? '⚡ Running Diagnostic…'
          : (fixJob && fixJob.status === 'running'
            ? '⚡ Antigravity Working…'
            : (fixJob && fixJob.status === 'queued' && jobActive
              ? '⏳ Running in Command Center…'
              : (fixJob && (fixJob.status === 'failed' || fixJob.status === 'needs_real_fix') ? '🛠 Re-Diagnose &amp; Fix' : (fixJob && fixJob.status === 'diagnosed' ? '🧠 Queue Real Code Fix' : '🛠 Diagnose &amp; Fix (Real)'))));
        fixBtnHtml = '<button type="button" class="btn btn-primary btn-xs" data-action="sysctl-manual-fix" data-notif-id="' + esc(n.id) + '"' + ((isDispatching || jobActive) ? ' disabled' : '') + ' title="Run Antigravity live diagnostic & auto-fix right inside Command Center">' + esc(btnLabel) + '</button>';
      }
      var fixDetailHtml = '';
      if (fixJob) {
        var logsArr = Array.isArray(fixJob.logs) ? fixJob.logs : [];
        var logRowsHtml = logsArr.map(function (entry) {
          if (!entry) return '';
          var stLow = String(entry.status || 'info').toLowerCase();
          var icon = stLow === 'ok' ? '✓' : (stLow === 'warn' ? '⚠' : (stLow === 'error' ? '✖' : (stLow === 'running' ? '⚡' : '•')));
          var clr = stLow === 'ok' ? '#34d399' : (stLow === 'warn' ? '#fbbf24' : (stLow === 'error' ? '#fb7185' : (stLow === 'running' ? '#60a5fa' : '#94a3b8')));
          var tShort = entry.at ? Solari.Time.formatTimeInZone(entry.at, tz, true) : '';
          return '<div style="display:flex; gap:8px; align-items:flex-start; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:11.5px; line-height:1.45; padding:2px 0;">' +
            '<span style="color:' + clr + '; font-weight:700; width:14px; flex-shrink:0;">' + icon + '</span>' +
            (tShort ? '<span style="color:#64748b; flex-shrink:0;">[' + esc(tShort) + ']</span>' : '') +
            (entry.phase ? '<span style="color:#93c5fd; font-weight:600; flex-shrink:0;">' + esc(entry.phase) + ':</span>' : '') +
            '<span style="color:#e2e8f0; word-break:break-word;">' + esc(entry.message || '') + '</span>' +
          '</div>';
        }).join('');
        var isJobInFlight = fixJob.status === 'running' || fixJob.status === 'queued';
        var modeLabel = fixJob.mode === 'deep-code-fix' ? 'Headless Code Fix' : 'Inline Diagnostic';
        fixDetailHtml = '' +
          '<div class="ag-diag-console" style="margin-top:8px; border-radius:8px; background:#0f172a; border:1px solid rgba(148,163,184,0.22); overflow:hidden;">' +
            '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:7px 10px; background:rgba(30,41,59,0.9); border-bottom:1px solid rgba(148,163,184,0.15);">' +
              '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">' +
                '<span style="font-size:11.5px; font-weight:700; color:#f8fafc;">🤖 Antigravity Diagnostic Console</span>' +
                '<span style="font-size:10px; padding:1px 6px; border-radius:999px; background:rgba(59,130,246,0.2); color:#93c5fd; font-weight:600;">' + esc(modeLabel) + '</span>' +
                '<span style="font-size:10px; padding:1px 6px; border-radius:999px; background:' + (fixJob.status === 'completed' ? 'rgba(16,185,129,0.2); color:#6ee7b7;' : ((fixJob.status === 'failed' || fixJob.status === 'needs_real_fix') ? 'rgba(244,63,94,0.2); color:#fda4af;' : 'rgba(245,158,11,0.2); color:#fcd34d;')) + ' font-weight:600; text-transform:uppercase;">' + esc(fixJob.status === 'diagnosed' ? 'ROOT CAUSE FOUND' : (fixJob.status === 'needs_real_fix' ? 'NEEDS REAL FIX' : (fixJob.status || 'running'))) + '</span>' +
              '</div>' +
              '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
                (!isJobInFlight
                  ? '<button type="button" class="btn btn-ghost btn-xs" style="color:#93c5fd; border-color:rgba(147,197,253,0.3); font-size:10.5px; padding:2px 7px;" data-action="sysctl-manual-fix" data-notif-id="' + esc(n.id) + '" data-force="1">↻ Re-run Diagnostic</button>' +
                    '<button type="button" class="btn btn-ghost btn-xs" style="color:#c4b5fd; border-color:rgba(196,181,253,0.3); font-size:10.5px; padding:2px 7px;" data-action="sysctl-manual-fix-deep" data-notif-id="' + esc(n.id) + '" title="Run headless Antigravity codebase fix in the background and stream results here (does not open a new chat window)">🧠 Deep Code Fix</button>'
                  : '<span style="font-size:10.5px; color:#93c5fd;">Live updating…</span>') +
              '</div>' +
            '</div>' +
            '<div style="padding:8px 10px;">' +
              (logRowsHtml || '<div style="font-family:monospace; font-size:11.5px; color:#94a3b8;">Initializing diagnostic probes…</div>') +
              (fixJob.aiDiagnosis && (fixJob.aiDiagnosis.rootCause || fixJob.aiDiagnosis.targetSnippet)
                ? '<div style="margin-top:8px; padding:8px 10px; border-radius:6px; background:rgba(30,41,59,0.85); border:1px solid rgba(96,165,250,0.3); font-size:11.5px; color:#e2e8f0;">' +
                    '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:5px;">' +
                      '<strong style="color:#93c5fd;">🧠 Gemini Source-Code Diagnosis' + (fixJob.aiDiagnosis.filePath ? (' · ' + esc(fixJob.aiDiagnosis.filePath) + (fixJob.aiDiagnosis.lineNumber ? (':' + esc(fixJob.aiDiagnosis.lineNumber)) : '')) : '') + '</strong>' +
                      '<button type="button" class="btn btn-ghost btn-xs" style="color:#fde68a; border-color:rgba(253,230,138,0.3); font-size:10px; padding:1px 6px;" data-action="sysctl-copy-fix-prompt" data-job-id="' + esc(fixJob.id) + '">📋 Copy Fix Prompt</button>' +
                    '</div>' +
                    (fixJob.aiDiagnosis.rootCause ? '<div style="margin-bottom:5px;"><strong>Root Cause:</strong> ' + esc(fixJob.aiDiagnosis.rootCause) + '</div>' : '') +
                    (fixJob.aiDiagnosis.targetSnippet ? '<pre style="margin:4px 0; padding:6px 8px; background:rgba(244,63,94,0.14); color:#fecdd3; border-radius:4px; overflow-x:auto; font-size:11px; white-space:pre-wrap;">- ' + esc(fixJob.aiDiagnosis.targetSnippet) + '</pre>' : '') +
                    (fixJob.aiDiagnosis.replacementSnippet ? '<pre style="margin:4px 0; padding:6px 8px; background:rgba(16,185,129,0.14); color:#bbf7d0; border-radius:4px; overflow-x:auto; font-size:11px; white-space:pre-wrap;">+ ' + esc(fixJob.aiDiagnosis.replacementSnippet) + '</pre>' : '') +
                    (fixJob.aiDiagnosis.verificationCommand ? '<div style="font-size:10.5px; color:#94a3b8; margin-top:4px;">Verify: <code>' + esc(fixJob.aiDiagnosis.verificationCommand) + '</code></div>' : '') +
                  '</div>'
                : '') +
              (fixJob.summary
                ? '<div style="margin-top:7px; padding-top:7px; border-top:1px dashed rgba(148,163,184,0.2); font-size:12px; color:#f1f5f9;">' +
                    '<strong>Result:</strong> ' + esc(fixJob.summary) +
                    (fixJob.fixedCommitSha ? ' · Commit <code style="color:#6ee7b7;">' + esc(String(fixJob.fixedCommitSha).slice(0, 7)) + '</code>' : '') +
                  '</div>'
                : '') +
            '</div>' +
          '</div>';
      }
      return '<div class="bot-alert-item ' + sevCls + (n.read ? ' is-read' : ' is-unread') + '">' +
        '<div style="flex:1; min-width:0;">' +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<span class="status-pill ' + (sevCls === 'sev-critical' ? 'status-late' : (sevCls === 'sev-ok' ? 'status-in' : 'status-break')) + '" style="font-size:10px; padding:1px 7px;">🤖 Solari Sentinel</span>' +
            '<strong>' + esc(n.title || 'System Alert') + '</strong>' +
            (n.employeeName ? '<span class="muted" style="font-size:11.5px;">· ' + esc(n.employeeName) + '</span>' : '') +
            fixBadgeHtml +
            (!n.read && !isOkAlert ? '<span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;">New</span>' : '') +
          '</div>' +
          '<div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px; line-height:1.45;">' + esc(n.message || '—') + '</div>' +
          fixDetailHtml +
          '<div style="font-size:11px; color:var(--text-muted); margin-top:5px; display:flex; gap:12px; flex-wrap:wrap;">' +
            '<span class="tabular">PT: ' + esc(ptStr) + '</span>' +
            '<span class="tabular">PHT: ' + esc(phtStr) + '</span>' +
            ((n.sentinelType || n.type) ? '<span>Type: <code>' + esc(n.sentinelType || n.type) + '</code></span>' : '') +
          '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:flex-start; gap:6px; flex-shrink:0; flex-wrap:wrap; justify-content:flex-end;">' +
          fixBtnHtml +
          (!n.read
            ? '<button type="button" class="btn btn-secondary btn-xs" data-action="mark-alert-read" data-notif-id="' + esc(n.id) + '">Acknowledge</button>'
            : '<span style="font-size:11.5px; color:var(--text-muted); padding-top:4px;">Acknowledged</span>') +
        '</div>' +
      '</div>';
    }).join('');

    var botAlertsTabHtml = '' +
      '<div class="card" id="sysctl-bot-alerts-panel">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:10px;">' +
          '<div>' +
            '<h2 class="card-title">🤖 Solari Sentinel Bot Alerts &amp; Connectivity Logs (' + activeAlertsAll.length + ' active' + (archivedAlertsAll.length ? (' · ' + archivedAlertsAll.length + ' archived') : '') + ')</h2>' +
            '<p style="font-size:12px; color:var(--text-muted); margin:3px 0 0;">Bot alerts are routed exclusively to Command Center (' +
              (chatForwardingOn ? 'Rocket.Chat <code>#systemlogs</code> mirror is ON' : 'Rocket.Chat <code>#systemlogs</code> forwarding is OFF') +
            '). Unhealed errors can be diagnosed &amp; fixed inline with the <strong>Antigravity Agent</strong>.</p>' +
          '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
            '<span class="status-pill ' + (agBridgeOnline ? 'status-in' : 'status-break') + '" style="font-size:11px;" title="Status of the local Solari Antigravity Manual Fix sidecar">' +
              (agBridgeOnline
                ? ('🟢 Antigravity Agent Online' + (agLastSeenAgo !== null ? (' (' + agLastSeenAgo + 's ago)') : ''))
                : '⚪ Antigravity Agent Standby') +
            '</span>' +
            '<button type="button" class="btn btn-xs ' + (chatForwardingOn ? 'btn-emerald' : 'btn-secondary') + '" data-action="sysctl-toggle-chat-forward">' +
              'Chat #systemlogs Mirror: ' + (chatForwardingOn ? 'ON' : 'OFF') +
            '</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-alerts-archive-fixed">📦 Archive Fixed</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-alerts-mark-all">Mark All Read</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="sysctl-alerts-clear-read">Clear Read</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px;">' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            '<button type="button" class="am-tab' + (curAlertFilter === 'all' ? ' active' : '') + '" data-action="sysctl-alert-filter" data-filter="all">Active (' + activeAlertsAll.length + ')</button>' +
            '<button type="button" class="am-tab' + (curAlertFilter === 'needs-fix' ? ' active' : '') + '" data-action="sysctl-alert-filter" data-filter="needs-fix">🛠 Needs Fix (' + needsFixCount + ')</button>' +
            '<button type="button" class="am-tab' + (curAlertFilter === 'critical' ? ' active' : '') + '" data-action="sysctl-alert-filter" data-filter="critical">Critical / Drops</button>' +
            '<button type="button" class="am-tab' + (curAlertFilter === 'vpn' ? ' active' : '') + '" data-action="sysctl-alert-filter" data-filter="vpn">VPN &amp; Failover</button>' +
            '<button type="button" class="am-tab' + (curAlertFilter === 'timeclock' ? ' active' : '') + '" data-action="sysctl-alert-filter" data-filter="timeclock">Overbreak &amp; Timeclock</button>' +
            '<button type="button" class="am-tab' + (curAlertFilter === 'unread' ? ' active' : '') + '" data-action="sysctl-alert-filter" data-filter="unread">Unread (' + activeUnreadCount + ')</button>' +
            '<button type="button" class="am-tab' + (curAlertFilter === 'archived' ? ' active' : '') + '" data-action="sysctl-alert-filter" data-filter="archived">📦 Archived / Fixed (' + archivedAlertsAll.length + ')</button>' +
          '</div>' +
          '<input type="search" id="sysctl-alert-search" class="input" style="width:230px; padding:6px 10px;" placeholder="Search bot alerts…" value="' + esc(sysCtlUi.alertSearch || '') + '" />' +
        '</div>' +
        '<div style="display:flex; flex-direction:column; gap:10px;">' +
          (botAlertsListHtml || '<div class="empty-state">' + (curAlertFilter === 'archived' ? 'No archived alerts.' : '✅ All clear — no active unhealed alerts.') + '</div>') +
        '</div>' +
      '</div>';

      var tcAuditBadgeData = (sysCtlUi.tcMonitor && sysCtlUi.tcMonitor.audit) || (st && st.timeclockMonitor) || null;
      var tcIssueCount = tcAuditBadgeData && tcAuditBadgeData.stats ? Number(tcAuditBadgeData.stats.totalFindings || 0) : null;
      var timeclockMonitorTabHtml = renderTimeclockMonitorPanel(state, { inModal: false });
      var syncMonBadge = sysCtlUi.syncMonitor || (st && st.syncIntegrity) || null;
      var syncActiveBugsCnt = syncMonBadge
        ? (typeof syncMonBadge.activeBugCount === 'number'
            ? syncMonBadge.activeBugCount
            : (Array.isArray(syncMonBadge.clientBugs)
                ? syncMonBadge.clientBugs.filter(function (b) { return b && !b.archived && !b.fixed; }).length
                : Number(syncMonBadge.bugCount || 0)))
        : 0;
      var syncAlertCnt = syncMonBadge
        ? (Number(syncMonBadge.blockedDropCount || (Array.isArray(syncMonBadge.blockedDrops) ? syncMonBadge.blockedDrops.length : 0)) +
           syncActiveBugsCnt +
           Number(syncMonBadge.anomalyCount || (Array.isArray(syncMonBadge.anomalies) ? syncMonBadge.anomalies.length : 0)))
        : null;
      var syncMonitorTabHtml = renderSyncMonitorPanel(state);

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Command Center</h1>' +
          '<p class="page-subtitle">Personal executive infrastructure control box — live connectivity health meter, Bot Alerts monitor, Payroll &amp; Timeclock Monitor Agent, Sync Integrity &amp; Bug Guard, Auto-Failover Watchdog &amp; Emergency VPN Killswitch.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
          '<span style="font-size:12px; color:var(--text-muted);">Updated: ' + esc(lastSyncLabel) + '</span>' +
          (function () {
            var pendingSp = sysCtlUi.scheduledPush && sysCtlUi.scheduledPush.scheduledJob && sysCtlUi.scheduledPush.scheduledJob.status === 'scheduled';
            return '<button type="button" class="btn btn-emerald btn-sm" data-action="sysctl-open-scheduled-push" title="Open Sprint Kanban & Schedule Production Push">' +
              (pendingSp ? '🕒 Push Scheduled ●' : '🕒 Schedule Prod Push') +
            '</button>';
          })() +
          '<button type="button" class="btn btn-primary btn-sm" data-action="sysctl-refresh"' + (sysCtlUi.loading ? ' disabled' : '') + '>' + (sysCtlUi.loading ? 'Refreshing…' : '🔄 Refresh All Systems') + '</button>' +
        '</div>' +
      '</div>' +

      (sysCtlUi.error
        ? '<div class="card" style="margin-bottom:14px; border-left:4px solid var(--rose);"><strong>Status warning:</strong> ' + esc(sysCtlUi.error) + '</div>'
        : '') +

      renderHealthMeterHtml(state, st, tz) +

      '<div class="am-tabs" style="margin-bottom:14px;">' +
        '<button type="button" class="am-tab' + (activeTab === 'systems' ? ' active' : '') + '" data-action="sysctl-tab" data-tab="systems">🎛 Infrastructure &amp; Killswitch</button>' +
        '<button type="button" class="am-tab' + (activeTab === 'bot-alerts' ? ' active' : '') + '" data-action="sysctl-tab" data-tab="bot-alerts">🤖 Bot Alerts (' + (activeUnreadCount > 0 ? (activeUnreadCount + ' unread · ') : '') + activeAlertsAll.length + ' active)</button>' +
        '<button type="button" class="am-tab' + (activeTab === 'timeclock-monitor' ? ' active' : '') + '" data-action="sysctl-tab" data-tab="timeclock-monitor">⏱ Payroll &amp; Timeclock Monitor' + (tcIssueCount !== null ? (' (' + (tcIssueCount > 0 ? (tcIssueCount + ' issues') : '100% clean') + ')') : '') + '</button>' +
        '<button type="button" class="am-tab' + (activeTab === 'sync-monitor' ? ' active' : '') + '" data-action="sysctl-tab" data-tab="sync-monitor">🛡️ Sync &amp; Bug Monitor' + (syncAlertCnt !== null ? (' (' + (syncAlertCnt > 0 ? (syncAlertCnt + ' captured') : 'Protected') + ')') : '') + '</button>' +
        '<button type="button" class="am-tab' + (activeTab === 'security-deploy' ? ' active' : '') + '" data-action="sysctl-tab" data-tab="security-deploy">🚀 Release Kanban, Security &amp; Push</button>' +
      '</div>' +

      (activeTab === 'bot-alerts'
        ? botAlertsTabHtml
        : (activeTab === 'timeclock-monitor'
            ? timeclockMonitorTabHtml
            : (activeTab === 'sync-monitor'
                ? syncMonitorTabHtml
                : (activeTab === 'security-deploy'
                    ? renderSecurityAndDeployPanel(state)
                    : systemsTabHtml))));
  }

  function renderSecurityAndDeployPanel(state) {
    var sp = sysCtlUi.securityPosture || null;
    var sch = sysCtlUi.scheduledPush || null;
    var kb = sysCtlUi.releaseKanban || null;
    var kbCards = (kb && Array.isArray(kb.cards)) ? kb.cards : [];
    var pendingQa = (kb && kb.pendingQa) || null;
    var pendingCommits = (pendingQa && Array.isArray(pendingQa.commits)) ? pendingQa.commits : [];
    var qaAhead = (pendingQa && typeof pendingQa.aheadCount === 'number') ? pendingQa.aheadCount : pendingCommits.filter(function (c) { return c && c.cardColumn !== 'planned'; }).length;
    var plannedCount = (pendingQa && typeof pendingQa.plannedCount === 'number') ? pendingQa.plannedCount : pendingCommits.filter(function (c) { return c && c.cardColumn === 'planned'; }).length;
    var qaHeadSha = (pendingQa && pendingQa.qaHeadSha) ? String(pendingQa.qaHeadSha) : '';
    var prodShaForKb = (pendingQa && pendingQa.prodSha) ? String(pendingQa.prodSha) : ((sch && sch.activeRelease && sch.activeRelease.sha) || '');
    var dismissedCount = (pendingQa && typeof pendingQa.dismissedCount === 'number') ? pendingQa.dismissedCount : 0;
    var lastSyncedRaw = (kb && kb.lastSyncedAt) || sysCtlUi.kanbanLastSyncedAt || 0;
    var lastSyncedLabel = '';
    if (lastSyncedRaw) {
      try {
        var lsDate = new Date(lastSyncedRaw);
        if (!isNaN(lsDate.getTime())) lastSyncedLabel = lsDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      } catch (_lsE) {}
    }
    var flags = (sp && sp.hardening) || {
      strictInviteOnlySync: false,
      enforceSuspendedGuard: true,
      strictPiiRedaction: true,
      blockQaOnProd: true,
      strictJwtClaims: true
    };
    var checks = (sp && Array.isArray(sp.checks)) ? sp.checks : [];
    var score = (sp && typeof sp.score === 'number') ? sp.score : null;
    var scoreCls = score === null ? 'status-out' : (score >= 85 ? 'status-in' : (score >= 65 ? 'status-break' : 'status-late'));
    var activeRel = (sch && sch.activeRelease) || (sp && sp.activeRelease) || {};
    var schedJob = (sch && sch.scheduledJob) || null;
    var openCount = (sch && typeof sch.openShiftCount === 'number') ? sch.openShiftCount : 0;
    var openNames = (sch && Array.isArray(sch.openShiftAgents)) ? sch.openShiftAgents : [];
    var clerkMode = (sp && sp.clerkMode) || 'pk_test_';
    var isLiveClerk = String(clerkMode).indexOf('pk_live_') === 0;
    var defSchedDt = '';
    try {
      var dNext = new Date(Date.now() + 4 * 3600 * 1000);
      dNext.setMinutes(0, 0, 0);
      var pad2 = function (n) { return String(n).padStart(2, '0'); };
      defSchedDt = dNext.getFullYear() + '-' + pad2(dNext.getMonth() + 1) + '-' + pad2(dNext.getDate()) + 'T' + pad2(dNext.getHours()) + ':00';
    } catch (_e) {}

    var kbCols = [
      { id: 'backlog', label: '📦 Backlog', accent: '#64748b' },
      { id: 'planned', label: '💡 Idea / Planned', accent: '#8b5cf6' },
      { id: 'in_qa', label: '🧪 In QA / Testing', accent: '#6366f1' },
      { id: 'ready_for_prod', label: '✅ Ready for Prod', accent: '#059669' },
      { id: 'scheduled', label: '🕒 Scheduled for Prod', accent: '#d97706' },
      { id: 'live_prod', label: '🚀 Live in Prod', accent: '#2563eb' }
    ];
    var colOrder = ['backlog', 'planned', 'in_qa', 'ready_for_prod', 'scheduled', 'live_prod'];
    var prioCls = function (p) {
      var u = String(p || 'P1').toUpperCase();
      return u === 'P0' ? 'status-late' : (u === 'P2' ? 'status-out' : 'status-break');
    };
    var kanbanColsHtml = kbCols.map(function (col, cIdx) {
      var list = kbCards.filter(function (c) { return c && c.column === col.id; });
      var prevCol = cIdx > 0 ? colOrder[cIdx - 1] : '';
      var nextCol = cIdx < colOrder.length - 1 ? colOrder[cIdx + 1] : '';
      var cardsHtml = list.length
        ? list.map(function (card) {
            var cardSha = card.sha ? String(card.sha).slice(0, 7) : '';
            var canPush = col.id === 'ready_for_prod';
            return '<div style="border:1px solid var(--border); border-left:3px solid ' + col.accent + '; border-radius:8px; padding:9px; background:var(--surface); display:flex; flex-direction:column; gap:5px;">' +
              '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:6px;">' +
                '<strong style="font-size:12.5px; line-height:1.3;">' + esc(card.title || 'Untitled') + '</strong>' +
                '<button type="button" class="btn btn-ghost btn-xs" style="padding:0 5px; line-height:1.2; color:var(--text-muted);" data-action="sysctl-kanban-delete" data-card-id="' + esc(card.id) + '" title="Delete card">×</button>' +
              '</div>' +
              '<div style="display:flex; gap:4px; flex-wrap:wrap; align-items:center;">' +
                '<span class="status-pill ' + prioCls(card.priority) + '" style="font-size:10px; padding:1px 6px;">' + esc(card.priority || 'P1') + '</span>' +
                (card.category ? '<span class="status-pill status-out" style="font-size:10px; padding:1px 6px;">' + esc(card.category) + '</span>' : '') +
                (card.requiresWorkerSync ? '<span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;">⚙ Worker Sync</span>' : '') +
                (card.requiresRelogin ? '<span class="status-pill status-late" style="font-size:10px; padding:1px 6px;">🔑 Re-Login</span>' : '') +
                (card.source === 'qa_sync' ? '<span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;" title="Auto-synced from Pending QA Rollout">🔄 QA Synced</span>' : '') +
                (card.source === 'antigravity_fix' ? '<span class="status-pill status-billable" style="font-size:10px; padding:1px 6px;" title="Auto-created from Antigravity fix">🤖 Antigravity</span>' : '') +
                (cardSha ? '<code style="font-size:10px; background:var(--surface-subtle); padding:1px 5px; border-radius:4px;">' + esc(cardSha) + '</code>' : '') +
              '</div>' +
              (card.notes ? '<div class="muted" style="font-size:11px; line-height:1.35;">' + esc(card.notes) + '</div>' : '') +
              '<div style="display:flex; justify-content:space-between; align-items:center; gap:4px; margin-top:2px; padding-top:4px; border-top:1px dashed var(--border);">' +
                '<div style="display:flex; gap:4px;">' +
                  (prevCol ? '<button type="button" class="btn btn-secondary btn-xs" style="padding:1px 7px;" data-action="sysctl-kanban-move" data-card-id="' + esc(card.id) + '" data-target-col="' + prevCol + '" title="Move Left">←</button>' : '') +
                  (nextCol ? '<button type="button" class="btn btn-secondary btn-xs" style="padding:1px 7px;" data-action="sysctl-kanban-move" data-card-id="' + esc(card.id) + '" data-target-col="' + nextCol + '" title="Move Right">→</button>' : '') +
                '</div>' +
                (canPush
                  ? '<button type="button" class="btn btn-emerald btn-xs" style="padding:2px 7px;" data-action="sysctl-kanban-prefill-push" data-card-id="' + esc(card.id) + '" data-card-title="' + esc(card.title || '') + '" data-card-sha="' + esc(card.sha || '') + '" data-requires-relogin="' + (card.requiresRelogin ? '1' : '0') + '">🕒 Push</button>'
                  : (card.deployedAt ? '<span class="muted" style="font-size:10px;">Live ' + esc(new Date(card.deployedAt).toLocaleDateString()) + '</span>' : '')) +
              '</div>' +
            '</div>';
          }).join('')
        : '<div class="muted" style="font-size:11.5px; text-align:center; padding:12px 4px;">No items</div>';
      return '<div style="background:var(--surface-subtle); border:1px solid var(--border); border-radius:10px; padding:10px; display:flex; flex-direction:column; gap:8px; min-width:0;">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; border-bottom:2px solid ' + col.accent + '; padding-bottom:6px;">' +
          '<span style="font-size:12px; font-weight:700;">' + col.label + '</span>' +
          '<span class="status-pill status-out tabular" style="font-size:10px; padding:1px 6px;">' + list.length + '</span>' +
        '</div>' +
        cardsHtml +
      '</div>';
    }).join('');

    var pendingQaBannerHtml = '' +
      '<div class="card" style="margin-bottom:14px; border-left:4px solid #6366f1;">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:10px; margin-bottom:8px;">' +
          '<div>' +
            '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
              '<h3 class="card-title" style="margin:0;">🧪 Pending QA → Production Rollout</h3>' +
              '<span class="status-pill status-in" style="font-size:10.5px;">🟢 Bi-Directional Auto-Sync (20s)</span>' +
              (lastSyncedLabel ? '<span class="muted tabular" style="font-size:11px;">Last synced: ' + esc(lastSyncedLabel) + '</span>' : '') +
            '</div>' +
            '<div class="muted" style="font-size:12px; margin-top:2px;">' +
              'Live Prod SHA: <code>' + esc((prodShaForKb || activeRel.sha || '—').slice(0, 7)) + '</code>' +
              ' · GitHub <code>qa</code> HEAD: <code>' + esc((qaHeadSha || '—').slice(0, 7)) + '</code>' +
              ' · <strong>' + qaAhead + ' item(s) pending</strong>' +
              (plannedCount > 0 ? (' · <strong>' + plannedCount + ' idea/planned</strong>') : '') +
              (pendingQa && pendingQa.note
                ? (/403|rate limit/i.test(pendingQa.note)
                  ? (' · <span class="status-pill status-break" style="font-size:10px; padding:1px 6px;">⚠ ' + esc(pendingQa.note) + '</span>')
                  : (' · ' + esc(pendingQa.note)))
                : '') +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            (dismissedCount > 0 ? '<button type="button" class="btn btn-ghost btn-xs" data-action="sysctl-kanban-restore-dismissed"' + (sysCtlUi.kanbanSyncing ? ' disabled' : '') + ' title="Restore deleted/dismissed QA commits back to the board">↺ Restore Dismissed (' + dismissedCount + ')</button>' : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-kanban-sync"' + ((sysCtlUi.secLoading || sysCtlUi.kanbanSyncing) ? ' disabled' : '') + '>' + (sysCtlUi.kanbanSyncing ? '↻ Syncing…' : '↻ Sync QA Diff') + '</button>' +
            '<button type="button" class="btn btn-emerald btn-sm" data-action="sysctl-prefill-qa-push" data-qa-sha="' + esc(qaHeadSha) + '"' + (!qaHeadSha && !pendingCommits.length ? ' title="Pre-fill with current QA rollout"' : '') + '>🕒 Pre-Fill QA → Prod Push</button>' +
          '</div>' +
        '</div>' +
        (pendingCommits.length
          ? '<div style="display:flex; flex-direction:column; gap:5px; max-height:220px; overflow-y:auto; padding-right:4px;">' +
              pendingCommits.slice(0, 20).map(function (cm) {
                var isBoardCard = cm.origin === 'board_card';
                var shaShort = cm.sha ? String(cm.sha).slice(0, 7) : '';
                var stageCol = cm.cardColumn || 'in_qa';
                var stageLabel = stageCol === 'planned' ? '💡 Idea / Planned' : (stageCol === 'ready_for_prod' ? '✅ Ready for Prod' : (stageCol === 'scheduled' ? '🕒 Scheduled' : '🧪 In QA'));
                var stageCls = stageCol === 'planned' ? 'status-out' : (stageCol === 'ready_for_prod' ? 'status-in' : (stageCol === 'scheduled' ? 'status-break' : 'status-billable'));
                var quickBtn = '';
                if (cm.cardId) {
                  if (stageCol === 'planned') {
                    quickBtn = '<button type="button" class="btn btn-secondary btn-xs" style="padding:1px 7px; font-size:10.5px;" data-action="sysctl-kanban-move" data-card-id="' + esc(cm.cardId) + '" data-target-col="in_qa" title="Move to In QA">🧪 To QA</button>';
                  } else if (stageCol === 'in_qa') {
                    quickBtn = '<button type="button" class="btn btn-secondary btn-xs" style="padding:1px 7px; font-size:10.5px;" data-action="sysctl-kanban-move" data-card-id="' + esc(cm.cardId) + '" data-target-col="ready_for_prod" title="Promote card to Ready for Prod">✅ Ready</button>';
                  } else if (stageCol === 'ready_for_prod') {
                    quickBtn = '<button type="button" class="btn btn-emerald btn-xs" style="padding:1px 7px; font-size:10.5px;" data-action="sysctl-kanban-prefill-push" data-card-id="' + esc(cm.cardId) + '" data-card-title="' + esc(cm.message || '') + '" data-card-sha="' + esc(cm.sha || '') + '">🕒 Push</button>';
                  } else if (stageCol === 'scheduled') {
                    quickBtn = '<button type="button" class="btn btn-secondary btn-xs" style="padding:1px 7px; font-size:10.5px;" data-action="sysctl-kanban-move" data-card-id="' + esc(cm.cardId) + '" data-target-col="live_prod" title="Mark card as Live in Prod (removes from Pending QA)">🚀 Mark Live</button>';
                  }
                }
                return '<div style="display:flex; gap:8px; align-items:center; font-size:12px; padding:5px 8px; border:1px solid var(--border); border-radius:6px; background:var(--surface-subtle);">' +
                  (isBoardCard
                    ? '<span class="status-pill status-out" style="flex-shrink:0; font-size:9.5px; padding:1px 6px;">BOARD</span>'
                    : '<code style="flex-shrink:0; font-size:11px; color:#4f46e5;">' + esc(shaShort || '—') + '</code>') +
                  '<span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="' + esc(cm.message || '') + '">' + esc(cm.message || '') + '</span>' +
                  '<span class="status-pill ' + stageCls + '" style="flex-shrink:0; font-size:10px; padding:1px 6px;">' + stageLabel + '</span>' +
                  quickBtn +
                  (cm.date ? '<span class="muted tabular" style="flex-shrink:0; font-size:10.5px;">' + esc(String(cm.date).slice(0, 10)) + '</span>' : '') +
                '</div>';
              }).join('') +
            '</div>'
          : '<div class="muted" style="font-size:12px;">' + (sysCtlUi.secLoading || sysCtlUi.kanbanLoading ? 'Checking GitHub qa vs main…' : '✅ QA &amp; Production are in sync — no pending rollout items.') + '</div>') +
      '</div>';

    var kanbanBoardHtml = '' +
      '<div class="card" style="margin-bottom:14px;">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<div>' +
            '<h3 class="card-title" style="margin:0;">📋 Sprint / Release Kanban Board</h3>' +
            '<div class="muted" style="font-size:12px;">Bi-directionally synced with <strong>Pending QA Rollout</strong> (Antigravity QA pushes auto-create cards in <strong>In QA</strong>; moving cards to <strong>Live in Prod</strong> or deleting them updates the Pending QA box automatically). Auto-refreshes every 20s.</div>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-kanban-sync"' + ((sysCtlUi.secLoading || sysCtlUi.kanbanSyncing) ? ' disabled' : '') + '>' + (sysCtlUi.kanbanSyncing ? '↻ Syncing…' : '↻ Refresh Board') + '</button>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:10px; margin-bottom:12px;">' +
          kanbanColsHtml +
        '</div>' +
        '<form id="form-cc-kanban-add" style="display:grid; grid-template-columns:2fr 1fr 0.7fr 1fr 1.5fr auto; gap:8px; align-items:end; padding-top:10px; border-top:1px solid var(--border);">' +
          '<div class="form-group" style="margin:0;"><label class="form-label" for="kb-title" style="font-size:11px;">+ Add Sprint Card</label><input id="kb-title" class="input" type="text" placeholder="e.g., AI Onboarding v2.2 QA Rollout" required /></div>' +
          '<div class="form-group" style="margin:0;"><label class="form-label" for="kb-col" style="font-size:11px;">Column</label><select id="kb-col" class="select"><option value="backlog">Backlog</option><option value="planned">Idea / Planned</option><option value="in_qa" selected>In QA</option><option value="ready_for_prod">Ready for Prod</option><option value="scheduled">Scheduled</option><option value="live_prod">Live in Prod</option></select></div>' +
          '<div class="form-group" style="margin:0;"><label class="form-label" for="kb-prio" style="font-size:11px;">Priority</label><select id="kb-prio" class="select"><option value="P0">P0</option><option value="P1" selected>P1</option><option value="P2">P2</option></select></div>' +
          '<div class="form-group" style="margin:0;"><label class="form-label" for="kb-sha" style="font-size:11px;">Commit SHA</label><input id="kb-sha" class="input tabular" type="text" placeholder="optional" /></div>' +
          '<div class="form-group" style="margin:0;"><label class="form-label" for="kb-notes" style="font-size:11px;">Notes</label><input id="kb-notes" class="input" type="text" placeholder="Short release note" /></div>' +
          '<button type="submit" class="btn btn-primary btn-sm" style="height:36px;">+ Add</button>' +
        '</form>' +
        '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:6px; font-size:11.5px;">' +
          '<label style="display:flex; gap:5px; align-items:center; cursor:pointer;"><input type="checkbox" id="kb-worker-sync" /> ⚙ Requires Worker Sync</label>' +
          '<label style="display:flex; gap:5px; align-items:center; cursor:pointer;"><input type="checkbox" id="kb-relogin" /> 🔑 Requires User Re-Login</label>' +
          '<label style="display:flex; gap:5px; align-items:center;">Category: <input id="kb-cat" class="input" type="text" value="Release" style="width:110px; padding:2px 6px; font-size:11.5px;" /></label>' +
        '</div>' +
      '</div>';

    return '' +
      (sysCtlUi.secError ? '<div class="card" style="margin-bottom:12px; border-left:4px solid var(--rose);"><strong>Security Panel:</strong> ' + esc(sysCtlUi.secError) + '</div>' : '') +
      pendingQaBannerHtml +
      kanbanBoardHtml +

      '<div class="grid-2" style="gap:14px; margin-bottom:14px;">' +
        '<div class="card">' +
          '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
            '<h3 class="card-title" style="margin:0;">🔒 Live Security Posture</h3>' +
            '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
              '<span class="status-pill ' + scoreCls + ' tabular">' + (score !== null ? (score + '% Hardened') : (sysCtlUi.secLoading ? 'Loading…' : 'Check Now')) + '</span>' +
              '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-sec-refresh"' + (sysCtlUi.secLoading ? ' disabled' : '') + '>↻ Audit</button>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px; font-size:12px;">' +
            '<span class="status-pill ' + (isLiveClerk ? 'status-in' : 'status-break') + '">Clerk: ' + (isLiveClerk ? 'pk_live_ Production' : 'pk_test_ Development') + '</span>' +
            '<span class="status-pill ' + (sp && sp.workerEnv === 'prod' ? 'status-billable' : 'status-out') + '">SHA: <code>' + esc((activeRel.sha || '').slice(0, 7) || '—') + '</code></span>' +
          '</div>' +
          '<div style="display:flex; flex-direction:column; gap:6px; font-size:12px;">' +
            (checks.length
              ? checks.map(function (c) {
                  var cls = c.status === 'pass' ? 'status-in' : (c.status === 'warn' ? 'status-break' : 'status-late');
                  return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 9px; border:1px solid var(--border); border-radius:8px;">' +
                    '<div><strong>' + esc(c.label) + '</strong><div class="muted" style="font-size:11px;">' + esc(c.detail || '') + '</div></div>' +
                    '<span class="status-pill ' + cls + '" style="font-size:10px; flex-shrink:0;">' + (c.status === 'pass' ? '✓ Pass' : (c.status === 'warn' ? '⚠ Warn' : '✕ Fix')) + '</span>' +
                  '</div>';
                }).join('')
              : '<div class="muted">Click <strong>↻ Audit</strong> to load live security checks from the Worker.</div>') +
          '</div>' +
        '</div>' +

        '<div style="display:flex; flex-direction:column; gap:14px;">' +
          '<form id="form-cc-hardening" class="card">' +
            '<div class="card-header"><h3 class="card-title" style="margin:0;">🛡️ Zero-Downtime Hardening Switches</h3></div>' +
            '<div style="display:flex; flex-direction:column; gap:8px; font-size:12.5px;">' +
              '<label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer;"><input type="checkbox" id="cc-h-suspended"' + (flags.enforceSuspendedGuard !== false ? ' checked' : '') + ' style="margin-top:2px;" /><span><strong>Global Suspended / Terminated Block</strong><div class="muted" style="font-size:11px;">Block terminated, resigned &amp; suspended users on all API routes (not just timeclock).</div></span></label>' +
              '<label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer;"><input type="checkbox" id="cc-h-pii"' + (flags.strictPiiRedaction !== false ? ' checked' : '') + ' style="margin-top:2px;" /><span><strong>Strict RA 10173 Coworker PII Redaction</strong><div class="muted" style="font-size:11px;">Strip Wise, phone, address, emergency contacts &amp; coworkers\' payslips for non-HR roles.</div></span></label>' +
              '<label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer;"><input type="checkbox" id="cc-h-jwt"' + (flags.strictJwtClaims !== false ? ' checked' : '') + ' style="margin-top:2px;" /><span><strong>Strict JWT Claims Verification</strong><div class="muted" style="font-size:11px;">Require exact issuer, numeric expiry, and exact JWKS key ID match.</div></span></label>' +
              '<label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer;"><input type="checkbox" id="cc-h-blockqa"' + (flags.blockQaOnProd !== false ? ' checked' : '') + ' style="margin-top:2px;" /><span><strong>Block /qa &amp; /qa.html on Production</strong><div class="muted" style="font-size:11px;">Return 404 for QA pages on erp.solaristaffing.net (QA site stays online).</div></span></label>' +
              '<label style="display:flex; gap:8px; align-items:flex-start; cursor:pointer;"><input type="checkbox" id="cc-h-inviteonly"' + (flags.strictInviteOnlySync ? ' checked' : '') + ' style="margin-top:2px;" /><span><strong>Strict Invite-Only Sync</strong><div class="muted" style="font-size:11px;">Reject unknown emails on /api/sync-user unless pre-created by HR.</div></span></label>' +
            '</div>' +
            '<div class="modal-actions" style="margin-top:12px;"><button type="submit" class="btn btn-primary btn-sm">💾 Save Hardening Settings</button></div>' +
          '</form>' +

          '<div class="card">' +
            '<div class="card-header"><h3 class="card-title" style="margin:0;">🤖 Trigger Antigravity Hardening</h3></div>' +
            '<div class="muted" style="font-size:12px; margin-bottom:10px;">Queues a scoped security hardening job via the Antigravity bridge (also available in <code>Solari-Command-Center.ps1</code> option <code>[H]</code>).</div>' +
            '<div class="grid-2" style="gap:8px; margin-bottom:8px;">' +
              '<select id="cc-hardening-scope" class="select">' +
                '<option value="audit_only">Security Audit Only (Read-Only)</option>' +
                '<option value="qa">Harden QA Environment</option>' +
                '<option value="prod">Harden Production Environment</option>' +
              '</select>' +
              '<input id="cc-hardening-note" class="input" type="text" placeholder="Optional focus note (e.g. CSP, WAF rules)" />' +
            '</div>' +
            '<div style="display:flex; gap:8px; align-items:center; justify-content:space-between; flex-wrap:wrap;">' +
              '<span style="font-size:11.5px; color:var(--text-muted);">Bridge: ' + (sp && sp.bridgeOnline ? '<strong style="color:#059669;">● Online</strong>' : '<strong>○ Offline (queues until box wakes)</strong>') + '</span>' +
              '<button type="button" class="btn btn-emerald btn-sm" data-action="sysctl-trigger-hardening">🤖 Trigger Antigravity Hardening</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" id="cc-scheduled-push-card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<div>' +
            '<h3 class="card-title" style="margin:0;">🕒 Shift-Aware Scheduled Production Push &amp; Clerk Re-Login Cutover</h3>' +
            '<div class="muted" style="font-size:12px;">Deploys automatically via Cloudflare Cron (every 15 min) once your scheduled time arrives <strong>and 0 agents are clocked in</strong>. Works even when your PC is off.</div>' +
          '</div>' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            '<span class="status-pill ' + (openCount === 0 ? 'status-in' : 'status-break') + ' tabular">' + (openCount === 0 ? '✓ 0 Agents Clocked In (Safe)' : ('⏳ ' + openCount + ' Agent(s) Clocked In')) + '</span>' +
            (activeRel.prevSha ? '<button type="button" class="btn btn-danger btn-xs" data-action="sysctl-rollback-prod-push">↩ Rollback to ' + esc(String(activeRel.prevSha).slice(0, 7)) + '</button>' : '') +
          '</div>' +
        '</div>' +
        (openCount > 0 && openNames.length
          ? '<div style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">Active shifts: ' + esc(openNames.join(', ')) + '</div>'
          : '') +
        (schedJob && schedJob.status === 'scheduled'
          ? '<div style="padding:12px 14px; border:1.5px solid #4f46e5; border-radius:10px; background:rgba(79,70,229,0.06); margin-bottom:14px; display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">' +
              '<div style="font-size:12.5px;">' +
                '<strong>⏰ Pending Scheduled Push: ' + esc(schedJob.title || 'Production Release') + '</strong>' +
                '<div style="margin-top:4px;">Scheduled for: <strong>' + esc(schedJob.scheduledForIso ? new Date(schedJob.scheduledForIso).toLocaleString() : '—') + '</strong> · Target SHA: <code>' + esc((schedJob.targetSha || activeRel.sha || 'current').slice(0, 7)) + '</code> · Wait for 0 agents: <strong>' + (schedJob.waitForZeroAgents !== false ? 'YES' : 'NO') + '</strong></div>' +
                (schedJob.clerkCutover && schedJob.clerkCutover.enabled ? '<div style="margin-top:3px; color:#b45309;">🔑 Includes Clerk <strong>pk_live_</strong> re-login cutover (<code>' + esc(schedJob.clerkCutover.expectedIss || '') + '</code>)</div>' : '') +
                (schedJob.lastDeferredReason ? '<div style="margin-top:3px; color:#b45309;">Last check: ' + esc(schedJob.lastDeferredReason) + '</div>' : '') +
              '</div>' +
              '<button type="button" class="btn btn-danger btn-xs" data-action="sysctl-cancel-scheduled-push">✕ Cancel Scheduled Push</button>' +
            '</div>'
          : (schedJob && schedJob.status === 'completed'
              ? '<div style="padding:10px 12px; border:1px solid #10b981; border-radius:9px; background:rgba(16,185,129,0.07); margin-bottom:14px; font-size:12px;"><strong>✓ Last Scheduled Push Completed:</strong> ' + esc(schedJob.title || '') + ' · ' + esc(schedJob.completedAt ? new Date(schedJob.completedAt).toLocaleString() : '') + ' · Active SHA: <code>' + esc((activeRel.sha || '').slice(0, 7)) + '</code></div>'
              : '')) +

        '<form id="form-cc-schedule-push" style="display:flex; flex-direction:column; gap:10px;">' +
          '<div class="grid-3">' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="sp-title">Release Title</label><input id="sp-title" class="input" type="text" value="Clerk Production (pk_live_) Cutover" required /></div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="sp-sha">Target Commit SHA / Branch (Optional)</label><input id="sp-sha" class="input tabular" type="text" placeholder="7–40 char SHA or branch (blank = keep ' + esc((activeRel.sha || '').slice(0, 7)) + ')" /></div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="sp-when">Scheduled Date &amp; Time (Local)</label><input id="sp-when" class="input" type="datetime-local" value="' + esc(defSchedDt) + '" required /></div>' +
          '</div>' +
          '<div style="display:flex; gap:14px; flex-wrap:wrap; align-items:center;">' +
            '<label style="display:flex; gap:7px; align-items:center; font-size:12.5px; cursor:pointer;"><input type="checkbox" id="sp-wait-zero" checked /><span><strong>Wait until 0 agents are clocked in</strong> (recommended — never interrupts live shifts)</span></label>' +
            '<label style="display:flex; gap:7px; align-items:center; font-size:12px; color:var(--text-secondary);">Hard fallback cutoff (optional): <input id="sp-force-after" class="input" type="datetime-local" style="width:auto; padding:3px 7px;" /></label>' +
          '</div>' +
          '<div style="padding:11px 13px; border:1px solid var(--border); border-radius:9px; background:var(--surface-subtle);">' +
            '<label style="display:flex; gap:8px; align-items:center; font-size:12.5px; font-weight:700; cursor:pointer;"><input type="checkbox" id="sp-clerk-enabled" /><span>🔑 Include Clerk Production (<code>pk_live_</code>) Re-Login Cutover</span></label>' +
            '<div class="grid-2" style="gap:8px; margin-top:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="sp-clerk-pk">Clerk Production Publishable Key</label><input id="sp-clerk-pk" class="input tabular" type="text" placeholder="pk_live_..." /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="sp-clerk-iss">Clerk Production Issuer URL</label><input id="sp-clerk-iss" class="input tabular" type="text" placeholder="https://clerk.solaristaffing.net" /></div>' +
            '</div>' +
            '<div class="muted" style="font-size:11px; margin-top:5px;">Before switching, Cloudflare smoke-tests <code>&lt;issuer&gt;/.well-known/jwks.json</code>. Users will simply sign in once on the next shift after the cutover completes.</div>' +
          '</div>' +
          '<div class="modal-actions" style="margin-top:4px;"><button type="submit" class="btn btn-primary btn-sm">🕒 Schedule Production Push</button></div>' +
        '</form>' +
      '</div>';
  }

  function renderSyncMonitorPanel(state) {
    var tz = (state && state.selectedTimezone) || 'America/Los_Angeles';
    var sm = sysCtlUi.syncMonitor || null;
    var filter = sysCtlUi.syncMonitorFilter || 'all';
    var collections = (sm && sm.collections) || {};
    var anomalies = (sm && Array.isArray(sm.anomalies)) ? sm.anomalies : [];
    var blockedDrops = (sm && Array.isArray(sm.blockedDrops)) ? sm.blockedDrops : [];
    var allClientBugs = (sm && Array.isArray(sm.clientBugs)) ? sm.clientBugs : [];
    var activeBugs = allClientBugs.filter(function (b) { return b && !b.archived && !b.fixed; });
    var archivedBugs = allClientBugs.filter(function (b) { return b && (b.archived || b.fixed); });
    var wlByAgent = (sm && Array.isArray(sm.workspaceLogsByAgent)) ? sm.workspaceLogsByAgent : [];
    var score = sm && typeof sm.healthScore === 'number' ? sm.healthScore : 100;
    var scoreCls = score >= 95 ? 'status-in' : (score >= 75 ? 'status-break' : 'status-late');
    var fmtWhen = function (ms) {
      if (!ms) return '—';
      try { return Solari.Time.getDateKeyInZone(ms, tz) + ' ' + Solari.Time.formatTimeInZone(ms, tz, true); } catch (_e) { return new Date(ms).toLocaleString(); }
    };

    var filteredBugs = (filter === 'archived' ? archivedBugs : activeBugs).filter(function (b) {
      if (!b) return false;
      if (filter === 'js') return b.kind === 'js_error' || b.kind === 'unhandled_rejection';
      if (filter === 'sync') return b.kind === 'sync_error' || b.kind === 'api_error';
      return true;
    });

    var colKeys = [
      { key: 'workspaceLogs', label: 'Workspace Logs (FI / Permit / Mailing)' },
      { key: 'invoicingTracker', label: 'Invoicing Tracker' },
      { key: 'shifts', label: 'Timeclock Shifts' },
      { key: 'employees', label: 'Employees Directory' },
      { key: 'schedules', label: 'WFM Schedules' },
      { key: 'candidates', label: 'Recruitment Candidates' },
      { key: 'payslips', label: 'Saved Payslips' },
      { key: 'payrollRuns', label: 'Payroll Runs' }
    ];

    var colRowsHtml = colKeys.map(function (c) {
      var info = collections[c.key] || {};
      var count = typeof info.count === 'number' ? info.count : ((state && Array.isArray(state[c.key])) ? state[c.key].length : 0);
      var tomb = typeof info.tombstones === 'number' ? info.tombstones : 0;
      var guardTxt = info.guarded !== false ? '🛡️ Protected (Merge + Guardrail)' : 'Unchecked';
      return '<tr>' +
        '<td><strong>' + esc(c.label) + '</strong></td>' +
        '<td class="tabular"><strong>' + count + '</strong></td>' +
        '<td class="tabular">' + tomb + '</td>' +
        '<td><span class="status-pill status-in" style="font-size:11px;">' + esc(guardTxt) + '</span></td>' +
      '</tr>';
    }).join('');

    var agentWlHtml = wlByAgent.map(function (r) {
      return '<tr>' +
        '<td><strong>' + esc(r.agentName || 'Unknown') + '</strong></td>' +
        '<td>' + esc(r.workflowName || r.workflowId || '—') + '</td>' +
        '<td class="tabular"><strong>' + (r.count || 0) + '</strong></td>' +
        '<td class="tabular" style="font-size:11.5px; color:var(--text-muted);">' + esc(fmtWhen(r.latestAt)) + '</td>' +
      '</tr>';
    }).join('');

    var dropsHtml = blockedDrops.map(function (d) {
      return '<tr>' +
        '<td class="tabular" style="white-space:nowrap; font-size:11.5px;">' + esc(fmtWhen(d.at)) + '</td>' +
        '<td><span class="status-pill status-late" style="font-size:10.5px;">BLOCKED DROP</span></td>' +
        '<td><strong>' + esc(d.collection || '—') + '</strong></td>' +
        '<td class="tabular"><strong>+' + (d.rescuedCount || 0) + ' rescued</strong> (' + (d.prevCount || 0) + ' &rarr; ' + (d.attemptedCount || 0) + ')</td>' +
        '<td>' + esc(d.actor || 'Unknown') + (d.isDelta ? ' <span class="badge badge-slate">delta</span>' : '') + '</td>' +
        '<td style="font-size:11px; color:var(--text-muted); max-width:240px; word-break:break-word;"><code>' + esc((d.sampleIds || []).join(', ') || '—') + '</code></td>' +
      '</tr>';
    }).join('');

    var bugsHtml = filteredBugs.map(function (b) {
      var isFixedBug = Boolean(b.fixed || b.archived);
      var kindCls = isFixedBug ? 'status-in' : ((b.kind === 'sync_error' || b.kind === 'api_error') ? 'status-break' : 'status-late');
      var bugId = String(b.id || ((b.kind || 'bug') + '::' + String(b.message || '').slice(0, 64)));
      return '<tr>' +
        '<td class="tabular" style="white-space:nowrap; font-size:11.5px;">' + esc(fmtWhen(b.lastSeenAt || b.at)) + '</td>' +
        '<td><span class="status-pill ' + kindCls + '" style="font-size:10.5px;">' + esc(b.kind || 'js_error') + '</span></td>' +
        '<td class="tabular"><strong>&times;' + (b.hits || 1) + '</strong></td>' +
        '<td>' + esc(b.actorName || 'Anonymous') + (b.view ? '<div style="font-size:10.5px; color:var(--text-muted);">' + esc(b.view) + '</div>' : '') + '</td>' +
        '<td style="max-width:380px;">' +
          '<div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px;">' +
            '<div style="min-width:0; flex:1;">' +
              '<div style="font-weight:600; font-size:12px; color:var(--text-primary); word-break:break-word;">' + esc(b.message || 'Unknown error') + '</div>' +
              (b.source ? '<div style="font-size:10.5px; color:var(--text-muted);">' + esc(b.source) + '</div>' : '') +
              (b.fixSummary ? '<div style="font-size:10.5px; color:#047857; margin-top:3px;">✅ ' + esc(b.fixSummary) + (b.fixedAt ? (' · ' + esc(fmtWhen(b.fixedAt))) : '') + '</div>' : '') +
              (b.stack ? '<details style="margin-top:4px;"><summary style="font-size:10.5px; cursor:pointer; color:var(--primary);">Stack trace</summary><pre style="font-size:10px; white-space:pre-wrap; margin:4px 0 0; max-height:140px; overflow:auto; background:var(--surface-subtle); padding:6px; border-radius:6px;">' + esc(b.stack) + '</pre></details>' : '') +
            '</div>' +
            '<div style="flex-shrink:0;">' +
              (!isFixedBug
                ? '<button type="button" class="btn btn-primary btn-xs" data-action="sysctl-syncmon-fix-bug" data-bug-id="' + esc(bugId) + '" title="Auto-heal state/cache, verify integrity & archive this bug">🛠 Fix</button>'
                : '<span class="status-pill status-in" style="font-size:10px;">📦 Fixed</span>') +
            '</div>' +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');

    return '' +
      '<div class="card" style="margin-bottom:14px; border:1px solid var(--border-strong);">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<h2 class="card-title">🛡️ Sync Integrity Guardrail &amp; Live Bug Capture Monitor</h2>' +
            '<span class="status-pill ' + scoreCls + '">Integrity: ' + score + '%</span>' +
            '<span class="status-pill status-in">Pre-Commit Data-Drop Shield: ACTIVE</span>' +
            (sm && sm.d1Version ? '<span class="status-pill status-billable">D1 CAS v' + sm.d1Version + '</span>' : '') +
          '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="sysctl-syncmon-audit"' + (sysCtlUi.syncMonitorLoading ? ' disabled' : '') + '>' + (sysCtlUi.syncMonitorLoading ? 'Auditing…' : '🔄 Run Live Sync Audit') + '</button>' +
          '</div>' +
        '</div>' +
        '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 12px; line-height:1.5;">' +
          'Monitors every cloud write (<code>PUT /api/state</code>) in real time. Any attempt by a stale tab, delta sync, or privileged override to silently drop records (<code>workspaceLogs</code>, <code>invoicingTracker</code>, <code>shifts</code>, <code>employees</code>, <code>schedules</code>, <code>candidates</code>, <code>payslips</code>) without explicit tombstone IDs is <strong>automatically blocked &amp; rescued before committing to D1</strong>, and logged below alongside live client-side JS runtime errors and sync failures.' +
        '</p>' +
        (sysCtlUi.syncMonitorError ? '<div style="padding:8px 10px; border-radius:8px; background:#fef2f2; color:#b91c1c; font-size:12px; margin-bottom:10px;">' + esc(sysCtlUi.syncMonitorError) + '</div>' : '') +
        (anomalies.length
          ? '<div style="padding:10px 12px; border-radius:8px; background:#fffbeb; border:1px solid #f59e0b; color:#92400e; font-size:12px; margin-bottom:12px;"><strong>⚠ Structural Anomalies Detected (' + anomalies.length + '):</strong><ul style="margin:6px 0 0 18px;">' +
              anomalies.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') +
            '</ul></div>'
          : '<div style="padding:8px 12px; border-radius:8px; background:rgba(16,185,129,0.08); border:1px solid rgba(16,185,129,0.25); color:#047857; font-size:12px; margin-bottom:12px;">✅ Zero structural anomalies detected across D1 collections &amp; Worker merge paths.</div>') +
        '<div class="grid-2">' +
          '<div>' +
            '<div style="font-weight:700; font-size:12.5px; margin-bottom:6px;">Guarded D1 Collections</div>' +
            '<div class="table-wrap"><table>' +
              '<thead><tr><th>Collection</th><th>Live Records</th><th>Tombstones</th><th>Guardrail</th></tr></thead>' +
              '<tbody>' + colRowsHtml + '</tbody>' +
            '</table></div>' +
          '</div>' +
          '<div>' +
            '<div style="font-weight:700; font-size:12.5px; margin-bottom:6px;">Live Workspace Logs by Agent &amp; Workflow (D1 Verified)</div>' +
            '<div class="table-wrap"><table>' +
              '<thead><tr><th>Agent</th><th>Workflow</th><th>Logs</th><th>Latest Entry</th></tr></thead>' +
              '<tbody>' + (agentWlHtml || '<tr><td colspan="4" class="empty-state">Click "Run Live Sync Audit" to load live D1 breakdown.</td></tr>') + '</tbody>' +
            '</table></div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px;">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<div><h3 class="card-title">🛑 Blocked Silent Data-Drops &amp; Rescued Overwrites (' + blockedDrops.length + ')</h3>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Every incident where the server guardrail caught and rescued records that would otherwise have been overwritten.</div></div>' +
          (blockedDrops.length ? '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-syncmon-clear-drops">🧹 Clear Resolved Drops</button>' : '') +
        '</div>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Timestamp</th><th>Action</th><th>Collection</th><th>Rescued</th><th>Triggered By</th><th>Sample Rescued IDs</th></tr></thead>' +
          '<tbody>' + (dropsHtml || '<tr><td colspan="6" class="empty-state">✅ No silent data-drop attempts recorded.</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<div><h3 class="card-title">🐛 Captured Runtime Bugs &amp; Sync Errors (' + activeBugs.length + ' active' + (archivedBugs.length ? (' · ' + archivedBugs.length + ' archived') : '') + ')</h3>' +
          '<div style="font-size:11.5px; color:var(--text-muted);">Showing recent unresolved bugs only. Click <strong>🛠 Fix</strong> next to any error to auto-heal &amp; archive it cleanly.</div></div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
            '<button type="button" class="btn btn-xs ' + (filter === 'all' ? 'btn-primary' : 'btn-secondary') + '" data-action="sysctl-syncmon-filter" data-filter="all">Active (' + activeBugs.length + ')</button>' +
            '<button type="button" class="btn btn-xs ' + (filter === 'js' ? 'btn-primary' : 'btn-secondary') + '" data-action="sysctl-syncmon-filter" data-filter="js">JS / Promise</button>' +
            '<button type="button" class="btn btn-xs ' + (filter === 'sync' ? 'btn-primary' : 'btn-secondary') + '" data-action="sysctl-syncmon-filter" data-filter="sync">Sync / API</button>' +
            '<button type="button" class="btn btn-xs ' + (filter === 'archived' ? 'btn-primary' : 'btn-secondary') + '" data-action="sysctl-syncmon-filter" data-filter="archived">📦 Archived / Fixed (' + archivedBugs.length + ')</button>' +
            (activeBugs.length ? '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-syncmon-clear-bugs">📦 Archive All</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table>' +
          '<thead><tr><th>Last Seen</th><th>Type</th><th>Hits</th><th>User / View</th><th>Error, Stack &amp; Auto-Heal</th></tr></thead>' +
          '<tbody>' + (bugsHtml || '<tr><td colspan="5" class="empty-state">' + (filter === 'archived' ? 'No archived bugs yet.' : '✅ Zero active runtime bugs or sync errors.') + '</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</div>';
  }

  function renderTimeclockMonitorPanel(state, opts) {
    var tz = (state && state.selectedTimezone) || 'America/Los_Angeles';
    var mon = sysCtlUi.tcMonitor || null;
    var audit = mon && mon.audit ? mon.audit : null;
    var stats = (audit && audit.stats) || {
      employeesScanned: 0, shiftsScanned: 0, totalFindings: 0,
      safeAutoFixCount: 0, oneClickFixCount: 0, advisoryCount: 0,
      criticalCount: 0, highCount: 0, mediumCount: 0, lowCount: 0,
      estimatedExcessHoursImpacted: 0, categoryCounts: {}
    };
    var autoHealOn = mon ? (mon.autoHealEnabled !== false) : true;
    var runs = (mon && Array.isArray(mon.runs)) ? mon.runs : [];
    var latestRun = sysCtlUi.tcMonitorLastRun || runs[0] || null;
    var findings = (audit && Array.isArray(audit.findings)) ? audit.findings : [];
    var archivedFindings = (mon && Array.isArray(mon.archivedFindings)) ? mon.archivedFindings : ((audit && Array.isArray(audit.archivedFindings)) ? audit.archivedFindings : []);

    var curFilter = sysCtlUi.tcMonitorFilter || 'all';
    var searchQ = String(sysCtlUi.tcMonitorSearch || '').trim().toLowerCase();

    var filteredFindings = curFilter === 'archived'
      ? archivedFindings.filter(function (f) {
          if (!f) return false;
          if (!searchQ) return true;
          var hayA = (String(f.employeeName || '') + ' ' + String(f.dateKey || '') + ' ' + String(f.shiftId || '') + ' ' + String(f.title || '') + ' ' + String(f.detail || '') + ' ' + String(f.reason || '')).toLowerCase();
          return hayA.indexOf(searchQ) !== -1;
        })
      : findings.filter(function (f) {
      if (!f) return false;
      if (curFilter === 'safe' && !f.autoSafe) return false;
      else if (curFilter === 'duplicates' && f.category !== 'exact_duplicate_shift' && f.category !== 'zero_or_inverted_shift') return false;
      else if (curFilter === 'windows' && f.category !== 'overflowing_break' && f.category !== 'corrupt_segment' && f.category !== 'billable_flag_mismatch') return false;
      else if (curFilter === 'runaway' && f.category !== 'runaway_closed_shift' && f.category !== 'stale_open_shift') return false;
      else if (curFilter === 'overlaps' && f.category !== 'partial_overlap_shift') return false;
      else if (curFilter === 'payroll' && f.category !== 'approved_ot_anomaly' && f.category !== 'missing_payroll_profile') return false;
      if (searchQ) {
        var hay = (String(f.employeeName || '') + ' ' + String(f.dateKey || '') + ' ' + String(f.shiftId || '') + ' ' + String(f.title || '') + ' ' + String(f.detail || '') + ' ' + String(f.category || '')).toLowerCase();
        if (hay.indexOf(searchQ) === -1) return false;
      }
      return true;
    });

    var score = audit ? Number(audit.healthScore) : 100;
    var scoreStatus = audit ? (audit.status || 'healthy') : 'healthy';
    var fillCls = scoreStatus === 'healthy' ? 'is-healthy' : (scoreStatus === 'degraded' ? 'is-degraded' : 'is-critical');
    var pillCls = scoreStatus === 'healthy' ? 'status-in' : (scoreStatus === 'degraded' ? 'status-break' : 'status-late');
    var statusLabel = !audit
      ? (sysCtlUi.tcMonitorLoading ? 'Scanning Timeclocks…' : 'Ready to Audit')
      : (scoreStatus === 'healthy' ? '✅ Timeclocks & Payroll Accurate' : (scoreStatus === 'degraded' ? '⚠ Minor Anomalies Detected' : '🔴 Action Required — Hours Affected'));

    var catLabelMap = {
      exact_duplicate_shift: 'Duplicate Shift',
      zero_or_inverted_shift: 'Invalid Shift',
      overflowing_break: 'Break Overflow',
      corrupt_segment: 'Corrupt Segment',
      billable_flag_mismatch: 'Billable Flag',
      runaway_closed_shift: 'Runaway (>14h)',
      partial_overlap_shift: 'Shift Overlap',
      stale_open_shift: 'Stale Open Shift',
      approved_ot_anomaly: 'OT Audit',
      missing_payroll_profile: 'Payroll Profile'
    };

    var findingsHtml = filteredFindings.map(function (f) {
      var sevCls = f.severity === 'critical' ? 'sev-critical' : (f.severity === 'high' ? 'sev-warn' : 'sev-ok');
      var sevPill = f.severity === 'critical' ? 'status-late' : (f.severity === 'high' ? 'status-break' : (f.severity === 'medium' ? 'status-billable' : 'status-out'));
      var catLbl = catLabelMap[f.category] || f.category;
      var fixTierBadge = f.autoSafe
        ? '<span class="status-pill status-in" style="font-size:10px; padding:1px 7px;">🤖 Safe Auto-Fix</span>'
        : (f.oneClickFix
          ? '<span class="status-pill status-break" style="font-size:10px; padding:1px 7px;">⚡ 1-Click Repair</span>'
          : '<span class="status-pill status-out" style="font-size:10px; padding:1px 7px;">ℹ Advisory</span>');
      var hrsImpactHtml = (Number(f.hoursDelta || 0) !== 0)
        ? '<span class="status-pill status-late tabular" style="font-size:10.5px; padding:1px 7px;">' + esc(Number(f.beforeHours || 0).toFixed(2)) + 'h → ' + esc(Number(f.afterHours || 0).toFixed(2)) + 'h (' + (f.hoursDelta > 0 ? '+' : '') + esc(Number(f.hoursDelta || 0).toFixed(2)) + 'h)</span>'
        : '';

      return '<div class="bot-alert-item ' + sevCls + '">' +
        '<div style="flex:1; min-width:0;">' +
          '<div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">' +
            '<span class="status-pill ' + sevPill + '" style="font-size:10px; padding:1px 7px; text-transform:uppercase;">' + esc(f.severity) + '</span>' +
            '<span class="status-pill status-out" style="font-size:10px; padding:1px 7px;">' + esc(catLbl) + '</span>' +
            fixTierBadge +
            '<strong>' + esc(f.title) + '</strong>' +
            '<span class="muted" style="font-size:11.5px;">· ' + esc(f.employeeName) + (f.dateKey ? (' · ' + esc(f.dateKey)) : '') + '</span>' +
            hrsImpactHtml +
          '</div>' +
          '<div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px; line-height:1.45;">' + esc(f.detail) + '</div>' +
          '<div style="font-size:11.5px; color:var(--text-muted); margin-top:4px; line-height:1.4;">' +
            '<strong>Recommended Fix:</strong> ' + esc(f.recommendedFix) +
            (f.shiftId ? ' · Shift <code>' + esc(f.shiftId) + '</code>' : '') +
          '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:flex-start; gap:6px; flex-shrink:0; flex-wrap:wrap; justify-content:flex-end;">' +
          (curFilter === 'archived'
            ? '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-tcmon-restore" data-finding-id="' + esc(f.id) + '"' + (sysCtlUi.tcMonitorRepairing ? ' disabled' : '') + '>↺ Restore</button>'
            : (
                ((f.autoSafe || f.oneClickFix)
                  ? '<button type="button" class="btn ' + (f.autoSafe ? 'btn-emerald' : 'btn-primary') + ' btn-xs" data-action="sysctl-tcmon-fix-one" data-finding-id="' + esc(f.id) + '"' + (sysCtlUi.tcMonitorRepairing ? ' disabled' : '') + '>🛠 Fix Now</button>'
                  : '') +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-tcmon-archive-one" data-finding-id="' + esc(f.id) + '"' + (sysCtlUi.tcMonitorRepairing ? ' disabled' : '') + ' title="Mark resolved and move to Archived / Fixed">✓ Mark Fixed</button>'
              )) +
          (f.employeeId
            ? '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-tcmon-jump-ts" data-emp-id="' + esc(f.employeeId) + '">📅 Timesheets</button>'
            : '') +
        '</div>' +
      '</div>';
    }).join('');

    // Build inline dark diagnostic console (matches Command Center's Antigravity Console)
    var consoleLogsHtml = '';
    if (latestRun && Array.isArray(latestRun.logs) && latestRun.logs.length) {
      consoleLogsHtml = latestRun.logs.map(function (entry) {
        if (!entry) return '';
        var stLow = String(entry.status || 'info').toLowerCase();
        var icon = stLow === 'ok' ? '✓' : (stLow === 'warn' ? '⚠' : (stLow === 'error' ? '✖' : '•'));
        var clr = stLow === 'ok' ? '#34d399' : (stLow === 'warn' ? '#fbbf24' : (stLow === 'error' ? '#fb7185' : '#94a3b8'));
        var tShort = entry.at ? Solari.Time.formatTimeInZone(entry.at, tz, true) : '';
        return '<div style="display:flex; gap:8px; align-items:flex-start; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:11.5px; line-height:1.45; padding:2px 0;">' +
          '<span style="color:' + clr + '; font-weight:700; width:14px; flex-shrink:0;">' + icon + '</span>' +
          (tShort ? '<span style="color:#64748b; flex-shrink:0;">[' + esc(tShort) + ']</span>' : '') +
          (entry.phase ? '<span style="color:#93c5fd; font-weight:600; flex-shrink:0;">' + esc(entry.phase) + ':</span>' : '') +
          '<span style="color:#e2e8f0; word-break:break-word;">' + esc(entry.message || '') + '</span>' +
        '</div>';
      }).join('');
    } else {
      consoleLogsHtml = '<div style="font-family:monospace; font-size:11.5px; color:#94a3b8;">' +
        (sysCtlUi.tcMonitorLoading ? 'Running full live timeclock & payroll integrity audit…' : 'Monitor Agent standing by. Click "Run Full Audit" or "Auto-Fix Safe Errors" to stream live repair telemetry.') +
      '</div>';
    }

    var historyRowsHtml = runs.slice(0, 8).map(function (r) {
      var ts = r.at ? Solari.Time.formatTimeInZone(r.at, tz, true) : '—';
      var dk = r.at ? Solari.Time.getDateKeyInZone(r.at, tz) : '';
      return '<tr>' +
        '<td class="tabular">' + esc(dk + ' ' + ts) + '</td>' +
        '<td><span class="status-pill ' + (r.trigger === 'cron' ? 'status-billable' : 'status-out') + '" style="font-size:10px;">' + esc(r.trigger === 'cron' ? '⏰ Hourly Cron' : '👤 Manual') + '</span></td>' +
        '<td><code>' + esc(r.mode || 'auto_safe') + '</code></td>' +
        '<td class="tabular"><strong>' + esc(r.fixedCount || 0) + '</strong> fixed (' + esc(Number(r.hoursCorrected || 0).toFixed(2)) + 'h)</td>' +
        '<td class="tabular">' + esc(r.scoreBefore) + '% → <strong>' + esc(r.scoreAfter) + '%</strong></td>' +
        '<td style="font-size:12px; color:var(--text-secondary);">' + esc(r.summary || '—') + '</td>' +
      '</tr>';
    }).join('');

    var dupCount = (stats.categoryCounts.exact_duplicate_shift || 0) + (stats.categoryCounts.zero_or_inverted_shift || 0);
    var winCount = (stats.categoryCounts.overflowing_break || 0) + (stats.categoryCounts.corrupt_segment || 0) + (stats.categoryCounts.billable_flag_mismatch || 0);
    var runCount = (stats.categoryCounts.runaway_closed_shift || 0) + (stats.categoryCounts.stale_open_shift || 0);
    var ovlCount = (stats.categoryCounts.partial_overlap_shift || 0);
    var payCount = (stats.categoryCounts.approved_ot_anomaly || 0) + (stats.categoryCounts.missing_payroll_profile || 0);

    return '' +
      '<div class="card" id="sysctl-tcmon-panel" style="margin-bottom:14px; border:1px solid var(--border-strong);">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:10px;">' +
          '<div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">' +
            '<div class="health-score-badge tabular ' + fillCls + '">' + (audit ? (score + '%') : '—') + '</div>' +
            '<div>' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                '<h2 class="card-title" style="margin:0;">⏱ Payroll &amp; Timeclock Monitor Agent</h2>' +
                '<span class="status-pill ' + pillCls + '">' + esc(statusLabel) + '</span>' +
              '</div>' +
              '<p style="font-size:12px; color:var(--text-muted); margin:3px 0 0;">Showing <strong>current cut-off unresolved issues only</strong>. Past cut-off &amp; resolved findings are automatically archived with full audit logging.</p>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
            '<button type="button" class="btn btn-xs ' + (autoHealOn ? 'btn-emerald' : 'btn-secondary') + '" data-action="sysctl-tcmon-toggle-auto"' + (sysCtlUi.tcMonitorRepairing ? ' disabled' : '') + ' title="Hourly Cloudflare Worker watchdog automatically fixes safe structural errors (duplicates, overflowing breaks, corrupt segments)">' +
              'Hourly Auto-Heal Watchdog: ' + (autoHealOn ? 'ON' : 'OFF') +
            '</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-tcmon-audit"' + (sysCtlUi.tcMonitorLoading ? ' disabled' : '') + '>' +
              (sysCtlUi.tcMonitorLoading ? '⏳ Scanning…' : '🔍 Run Full Audit') +
            '</button>' +
            '<button type="button" class="btn btn-emerald btn-xs" data-action="sysctl-tcmon-repair-safe"' + ((sysCtlUi.tcMonitorRepairing || !stats.safeAutoFixCount) ? ' disabled' : '') + '>' +
              (sysCtlUi.tcMonitorRepairing ? '⚡ Repairing…' : ('🛠 Auto-Fix Safe Errors (' + stats.safeAutoFixCount + ')')) +
            '</button>' +
            '<button type="button" class="btn btn-primary btn-xs" data-action="sysctl-tcmon-repair-all"' + ((sysCtlUi.tcMonitorRepairing || !stats.oneClickFixCount) ? ' disabled' : '') + ' title="Repair all safe structural errors PLUS cap runaway missed clock-out shifts (&gt;14h) and trim overlaps to scheduled hours">' +
              '⚡ Fix All Detected (' + stats.oneClickFixCount + ')' +
            '</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="sysctl-tcmon-archive-past"' + (sysCtlUi.tcMonitorRepairing ? ' disabled' : '') + ' title="Archive any remaining past cut-off historical findings">' +
              '📦 Archive Past Issues' +
            '</button>' +
          '</div>' +
        '</div>' +

        (sysCtlUi.tcMonitorError
          ? '<div style="margin-bottom:10px; padding:8px 12px; border-radius:6px; background:rgba(244,63,94,0.1); border:1px solid rgba(244,63,94,0.3); color:var(--rose); font-size:12.5px;"><strong>Monitor Error:</strong> ' + esc(sysCtlUi.tcMonitorError) + '</div>'
          : '') +

        '<div class="grid-4" style="gap:10px; margin-bottom:14px;">' +
          '<div class="card kpi-card" style="margin:0; padding:10px 12px;"><div class="kpi-label">Shifts Audited</div><div class="kpi-value tabular" style="font-size:20px;">' + esc(stats.shiftsScanned) + '</div><div class="kpi-meta">' + esc(stats.employeesScanned) + ' employees</div></div>' +
          '<div class="card kpi-card" style="margin:0; padding:10px 12px;"><div class="kpi-label">Safe Auto-Fixable</div><div class="kpi-value tabular" style="font-size:20px; color:' + (stats.safeAutoFixCount > 0 ? 'var(--amber)' : 'var(--emerald)') + ';">' + esc(stats.safeAutoFixCount) + '</div><div class="kpi-meta">Duplicates, breaks, segments</div></div>' +
          '<div class="card kpi-card" style="margin:0; padding:10px 12px;"><div class="kpi-label">Runaway / Overlaps</div><div class="kpi-value tabular" style="font-size:20px; color:' + ((runCount + ovlCount) > 0 ? 'var(--rose)' : 'var(--emerald)') + ';">' + esc(runCount + ovlCount) + '</div><div class="kpi-meta">&gt;14h shifts &amp; partial overlaps</div></div>' +
          '<div class="card kpi-card" style="margin:0; padding:10px 12px;"><div class="kpi-label">Est. Excess Hours</div><div class="kpi-value tabular" style="font-size:20px; color:' + (stats.estimatedExcessHoursImpacted > 0 ? 'var(--rose)' : 'var(--emerald)') + ';">' + esc(Number(stats.estimatedExcessHoursImpacted || 0).toFixed(2)) + 'h</div><div class="kpi-meta">Over-counted hours at risk</div></div>' +
        '</div>' +

        '<div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:12px;">' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            '<button type="button" class="am-tab' + (curFilter === 'all' ? ' active' : '') + '" data-action="sysctl-tcmon-filter" data-filter="all">All (' + findings.length + ')</button>' +
            '<button type="button" class="am-tab' + (curFilter === 'safe' ? ' active' : '') + '" data-action="sysctl-tcmon-filter" data-filter="safe">🤖 Safe Auto-Fix (' + stats.safeAutoFixCount + ')</button>' +
            '<button type="button" class="am-tab' + (curFilter === 'duplicates' ? ' active' : '') + '" data-action="sysctl-tcmon-filter" data-filter="duplicates">Duplicates (' + dupCount + ')</button>' +
            '<button type="button" class="am-tab' + (curFilter === 'windows' ? ' active' : '') + '" data-action="sysctl-tcmon-filter" data-filter="windows">Breaks &amp; Segments (' + winCount + ')</button>' +
            '<button type="button" class="am-tab' + (curFilter === 'runaway' ? ' active' : '') + '" data-action="sysctl-tcmon-filter" data-filter="runaway">Runaway &gt;14h (' + runCount + ')</button>' +
            '<button type="button" class="am-tab' + (curFilter === 'overlaps' ? ' active' : '') + '" data-action="sysctl-tcmon-filter" data-filter="overlaps">Overlaps (' + ovlCount + ')</button>' +
            '<button type="button" class="am-tab' + (curFilter === 'payroll' ? ' active' : '') + '" data-action="sysctl-tcmon-filter" data-filter="payroll">Payroll (' + payCount + ')</button>' +
            '<button type="button" class="am-tab' + (curFilter === 'archived' ? ' active' : '') + '" data-action="sysctl-tcmon-filter" data-filter="archived">📦 Archived / Fixed (' + archivedFindings.length + ')</button>' +
          '</div>' +
          '<input type="search" id="sysctl-tcmon-search" class="input" style="width:230px; padding:6px 10px;" placeholder="Search employee, date, shift…" value="' + esc(sysCtlUi.tcMonitorSearch || '') + '" />' +
        '</div>' +

        '<div style="display:flex; flex-direction:column; gap:10px; max-height:460px; overflow-y:auto;">' +
          (findingsHtml || '<div class="empty-state">' + (sysCtlUi.tcMonitorLoading ? '⏳ Auditing live production timeclocks…' : '✅ All clear — zero timeclock or payroll anomalies match this filter.') + '</div>') +
        '</div>' +
      '</div>' +

      '<div class="ag-diag-console" style="margin-bottom:14px; border-radius:8px; background:#0f172a; border:1px solid rgba(148,163,184,0.22); overflow:hidden;">' +
        '<div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:8px 12px; background:rgba(30,41,59,0.9); border-bottom:1px solid rgba(148,163,184,0.15);">' +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<span style="font-size:12px; font-weight:700; color:#f8fafc;">🤖 Timeclock &amp; Payroll Monitor Agent Console</span>' +
            (latestRun ? '<span style="font-size:10px; padding:1px 7px; border-radius:999px; background:rgba(16,185,129,0.2); color:#6ee7b7; font-weight:600;">' + esc(latestRun.mode || 'audit') + ' · ' + esc(latestRun.trigger || 'manual') + '</span>' : '') +
          '</div>' +
          '<span style="font-size:11px; color:#94a3b8;">' + (latestRun && latestRun.at ? ('Last Run: ' + esc(Solari.Time.getDateKeyInZone(latestRun.at, tz) + ' ' + Solari.Time.formatTimeInZone(latestRun.at, tz, true))) : 'No repair runs yet') + '</span>' +
        '</div>' +
        '<div style="padding:10px 12px; max-height:240px; overflow-y:auto;">' +
          consoleLogsHtml +
          (latestRun && latestRun.summary
            ? '<div style="margin-top:8px; padding-top:8px; border-top:1px dashed rgba(148,163,184,0.2); font-size:12px; color:#f1f5f9;"><strong>Summary:</strong> ' + esc(latestRun.summary) + '</div>'
            : '') +
        '</div>' +
      '</div>' +

      (runs.length
        ? '<div class="card">' +
            '<div class="card-header"><h3 class="card-title">📋 Recent Monitor Agent Repair History (' + runs.length + ')</h3></div>' +
            '<div class="table-wrap"><table>' +
              '<thead><tr><th>Timestamp (' + esc(tz) + ')</th><th>Trigger</th><th>Mode</th><th>Repairs</th><th>Integrity Score</th><th>Summary</th></tr></thead>' +
              '<tbody>' + historyRowsHtml + '</tbody>' +
            '</table></div>' +
          '</div>'
        : '');
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Admin = {
    renderAccessManagement: renderAccessManagement,
    renderNotifications: renderNotifications,
    renderSystemControlBox: renderSystemControlBox,
    renderTimeclockMonitorPanel: renderTimeclockMonitorPanel,
    setSystemControlState: function (patch) { sysCtlUi = Object.assign({}, sysCtlUi, patch || {}); },
    getSystemControlState: function () { return sysCtlUi; },
    getSentinelAlertById: function (state, id) {
      if (!id) return null;
      var list = getMergedSentinelAlerts(state, sysCtlUi.status);
      for (var i = 0; i < list.length; i++) {
        if (list[i] && String(list[i].id) === String(id)) return list[i];
      }
      return null;
    },
    pushHealthSample: function (sample) {
      if (!sample) return;
      sysCtlUi.healthHistory = Array.isArray(sysCtlUi.healthHistory) ? sysCtlUi.healthHistory.slice(-19) : [];
      sysCtlUi.healthHistory.push({
        at: sample.at || Date.now(),
        score: typeof sample.score === 'number' ? sample.score : 100,
        status: sample.status || 'healthy'
      });
    },
    setAccessTab: function (tab) { accessUi.tab = tab; },
    setAccessSearch: function (q) { accessUi.search = q; },
    setShowRevoked: function (v) { accessUi.showRevoked = !!v; },
    selectAccessUser: function (id) { accessUi.selectedUserId = id; }
  };
})(window);
