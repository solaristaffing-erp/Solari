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
    loading: false,
    status: null,
    error: '',
    proxyTest: null,
    testingProxy: false,
    lastFetchedAt: 0
  };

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
        '<div class="card-header"><h2 class="card-title">Dispatched Agent Alerts (' + visibleAlerts.length + ')</h2><button type="button" class="btn btn-secondary btn-xs" data-action="mark-all-alerts-read">Mark All Read</button></div>' +
        '<div style="display:flex; flex-direction:column; gap:10px;">' + (alertsHtml || '<div class="empty-state">No notifications dispatched yet.</div>') + '</div>' +
      '</div>';
  }

  function renderSystemControlBox(state) {
    if (!(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())) {
      return '<div class="card"><div class="empty-state">Command Center is strictly restricted to Executive / Admin access.</div></div>';
    }
    var st = sysCtlUi.status || {};
    var vps = st.vpsCtl || null;
    var wg = st.wgEasy || null;
    var chat = st.chat || null;
    var integ = (state && state.integrations) || {};
    var usBrowser = integ.usPortalBrowser || { enabled: false, browserUrl: 'https://us-browser.solaristaffing.net', seatUrls: {} };
    var eodCfg = integ.eodReportConfig || { enabled: true, sendOnClockOut: true };
    var pausedIds = Array.isArray(st.pausedPeerIds) ? st.pausedPeerIds : (Array.isArray(integ.vpnKillswitchPausedIds) ? integ.vpnKillswitchPausedIds : []);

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

    return '' +
      '<div class="page-header">' +
        '<div>' +
          '<h1 class="page-title">Command Center</h1>' +
          '<p class="page-subtitle">Personal executive infrastructure control box — master ON/OFF switches, live health, Auto-Failover Watchdog &amp; Emergency VPN Killswitch.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
          '<span style="font-size:12px; color:var(--text-muted);">Updated: ' + esc(lastSyncLabel) + '</span>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="sysctl-refresh"' + (sysCtlUi.loading ? ' disabled' : '') + '>' + (sysCtlUi.loading ? 'Refreshing…' : '🔄 Refresh All Systems') + '</button>' +
        '</div>' +
      '</div>' +

      (sysCtlUi.error
        ? '<div class="card" style="margin-bottom:14px; border-left:4px solid var(--rose);"><strong>Status warning:</strong> ' + esc(sysCtlUi.error) + '</div>'
        : '') +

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
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">Dedicated Los Angeles SOCKS5 gateway (`207.97.186.236:12324`) for AWS-WAF / F5 portals (`villagebeverlyhills.com`, `eTRAKiT`).</p>' +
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
            '<span class="status-pill ' + (chat && chat.ok ? 'status-in' : (chat && chat.ok === false ? 'status-late' : 'status-out')) + '">' +
              (chat && chat.ok ? ('Online · v' + esc(chat.version || 'Live')) : (chat && chat.ok === false ? 'Unreachable' : 'Embedded Live')) +
            '</span>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">Rocket.Chat (`chat.solaristaffing.net`) with Jitsi VideoConf enabled and `#systemlogs` Sentinel webhooks.</p>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="emp-chat">Open Team Chat ↗</button>' +
            '<a href="https://chat.solaristaffing.net" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-xs" style="margin-left:auto;">Open Chat Direct ↗</a>' +
          '</div>' +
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
            '<span class="status-pill status-in">Active · Release v30</span>' +
          '</div>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 10px;">Isolated <code>POST /api/timeclock/sync</code> fast-path on Cloudflare D1/KV + KV blobs + 180s JWT leeway + wake-from-sleep auto-recovery.</p>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="emp-directory">Open HR Hub ↗</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-view-jump="notifications">Inspect System Alerts ↗</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  Solari.Views = Solari.Views || {};
  Solari.Views.Admin = {
    renderAccessManagement: renderAccessManagement,
    renderNotifications: renderNotifications,
    renderSystemControlBox: renderSystemControlBox,
    setSystemControlState: function (patch) { sysCtlUi = Object.assign({}, sysCtlUi, patch || {}); },
    getSystemControlState: function () { return sysCtlUi; },
    setAccessTab: function (tab) { accessUi.tab = tab; },
    setAccessSearch: function (q) { accessUi.search = q; },
    setShowRevoked: function (v) { accessUi.showRevoked = !!v; },
    selectAccessUser: function (id) { accessUi.selectedUserId = id; }
  };
})(window);
