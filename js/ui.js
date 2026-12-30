(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var currentView = 'home';
  var extraViews = {};
  var isContextGateBlocking = false;
  var deferredInstallPrompt = null;
  var desktopNotifRequestedOnce = false;
  var NOTIF_PREF_KEY = 'solari_notifications_enabled';
  var floatedNotifIds = {};
  var prevRenderedView = null;
  var rcPopupOpen = false;
  var rcLiveUnread = 0;
  var rcPostMsgBound = false;
  var rcResizeBound = false;

  function isNotificationsEnabled() {
    try {
      var val = global.localStorage && global.localStorage.getItem(NOTIF_PREF_KEY);
      return val === null ? true : val !== 'false';
    } catch (e) {
      return true;
    }
  }

  function setNotificationsEnabled(enabled) {
    var next = Boolean(enabled);
    try {
      if (global.localStorage) {
        global.localStorage.setItem(NOTIF_PREF_KEY, next ? 'true' : 'false');
      }
    } catch (e) {}
    if (!next) {
      var stack = document.getElementById('mention-float-stack');
      if (stack) stack.innerHTML = '';
    }
    return next;
  }

  if (global.addEventListener) {
    global.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (Solari.UI && typeof Solari.UI.renderAll === 'function') {
        Solari.UI.renderAll();
      }
    });
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function registerView(name, rendererFn) {
    extraViews[name] = rendererFn;
  }

  function showToast(msg) {
    var stack = document.getElementById('toast-stack');
    if (!stack) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3600);
  }

  function openModal(title, bodyHtml, options) {
    if (rcPopupOpen) closeRocketChatPopup();
    var opts = options || {};
    var backdrop = document.getElementById('modal-backdrop');
    var modalEl = backdrop.querySelector('.modal');
    isContextGateBlocking = !!opts.blocking;
    backdrop.classList.toggle('context-gate', !!opts.contextGate);
    if (modalEl) {
      modalEl.classList.toggle('context-modal', !!opts.contextGate);
      modalEl.classList.toggle('modal-wide', !!opts.wide || !!opts.xl);
      modalEl.classList.toggle('modal-xl', !!opts.xl);
    }

    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    backdrop.hidden = false;
  }

  function closeModal() {
    var backdrop = document.getElementById('modal-backdrop');
    var modalEl = backdrop.querySelector('.modal');
    isContextGateBlocking = false;
    backdrop.classList.remove('context-gate');
    if (modalEl) {
      modalEl.classList.remove('context-modal');
      modalEl.classList.remove('modal-wide');
      modalEl.classList.remove('modal-xl');
    }
    backdrop.hidden = true;
    document.getElementById('modal-body').innerHTML = '';
  }

  function isModalBlocking() {
    return isContextGateBlocking;
  }

  function getView() {
    return currentView;
  }

  function setView(view, opts) {
    var options = opts || {};
    var target = view || 'home';
    if (!isViewAllowed(target)) {
      target = 'home';
      if (!options.silent) {
        showToast('Access Denied: Your current access level cannot open that module.');
      }
    }
    currentView = target;
    if (target === 'agent-workspace' && Solari.RingCentral && typeof Solari.RingCentral.ensureActive === 'function') {
      try { Solari.RingCentral.ensureActive(); } catch (_rcErr) {}
    }
    document.querySelectorAll('.nav-item').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.view === target);
    });
    if (!options.skipHash && global.location) {
      var desiredHash = '#/' + target;
      if (global.location.hash !== desiredHash) {
        try { global.location.hash = desiredHash; } catch (e) {}
      }
    }
    if (Solari.Store && typeof Solari.Store.isExecutiveOptOutEligible === 'function' && Solari.Store.isExecutiveOptOutEligible()) {
      var exEmp = Solari.Store.getActiveEmployee();
      if (exEmp && !Solari.Store.getOpenShift(exEmp.id) && typeof Solari.Store.logExecutiveActivity === 'function') {
        Solari.Store.logExecutiveActivity('Navigate View', 'Opened ' + currentView);
      }
    }
    var sidebar = document.getElementById('sidebar');
    if (sidebar) sidebar.classList.remove('open');
    renderAll();
  }

  function syncRouteFromHash() {
    var raw = (global.location && global.location.hash) ? global.location.hash.replace(/^#\/?/, '') : '';
    if (!raw) return;
    setView(raw, { skipHash: false });
  }

  function getDesktopNotificationPermission() {
    if (typeof global === 'undefined' || !('Notification' in global) || !global.Notification) {
      return 'unsupported';
    }
    return global.Notification.permission || 'default';
  }

  function requestDesktopNotificationPermission(options) {
    var opts = options || {};
    var perm = getDesktopNotificationPermission();
    if (perm === 'unsupported') {
      if (!opts.silent) showToast('Desktop notifications are not supported by this browser.');
      return Promise.resolve('unsupported');
    }
    if (perm === 'granted') {
      if (!opts.silent) showToast('Desktop notifications are already enabled.');
      return Promise.resolve('granted');
    }
    if (perm === 'denied') {
      if (!opts.silent) showToast('Desktop notifications are blocked in browser site settings.');
      return Promise.resolve('denied');
    }
    if (opts.autoOnce && desktopNotifRequestedOnce) {
      return Promise.resolve(perm);
    }
    desktopNotifRequestedOnce = true;
    try {
      return Promise.resolve(global.Notification.requestPermission()).then(function (result) {
        if (!opts.silent) {
          if (result === 'granted') showToast('Desktop notifications activated!');
          else if (result === 'denied') showToast('Desktop notifications were declined.');
        }
        renderAll();
        return result;
      }).catch(function () { return perm; });
    } catch (e) {
      return Promise.resolve(perm);
    }
  }

  function playMentionChime() {
    if (!isNotificationsEnabled()) return;
    try {
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      var ctx = new AudioCtx();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(784, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.23);
    } catch (e) {}
  }

  function dismissMentionFloat(notifId) {
    var stack = document.getElementById('mention-float-stack');
    if (!stack) return;
    if (!notifId) {
      stack.innerHTML = '';
      return;
    }
    var card = stack.querySelector('[data-float-notif-id="' + String(notifId).replace(/"/g, '') + '"]');
    if (card && card.parentNode) card.parentNode.removeChild(card);
  }

  function isCriticalSentinelBannerAlert(n) {
    if (!n || n.read || n.archived || n.selfHealed || n.fixedByAntigravity) return false;
    if (n.channel !== 'Sentinel Bot Alert') return false;
    var sType = String((n.sentinelType || n.type || '')).toLowerCase();
    var titleLow = String(n.title || '').toLowerCase();
    var msgLow = String(n.message || '').toLowerCase();
    // NEVER surface timeclock excess, runaway shifts, overdue shifts, overbreaks, or Manager/Admin manual overrides as top-banner errors
    if (
      sType.indexOf('timeclock_monitor') !== -1 ||
      sType.indexOf('overdue_shift') !== -1 ||
      sType.indexOf('overbreak') !== -1 ||
      sType.indexOf('overlunch') !== -1 ||
      sType.indexOf('external_status_change') !== -1 ||
      sType.indexOf('manual_override') !== -1 ||
      sType.indexOf('timeclock_review') !== -1 ||
      sType.indexOf('_resolved') !== -1 ||
      sType.indexOf('_recovered') !== -1 ||
      titleLow.indexOf('runaway shift') !== -1 ||
      titleLow.indexOf('overbreak') !== -1 ||
      titleLow.indexOf('overlunch') !== -1 ||
      titleLow.indexOf('overdue shift') !== -1 ||
      titleLow.indexOf('external status change') !== -1 ||
      titleLow.indexOf('manual override') !== -1 ||
      msgLow.indexOf('exceed 14h') !== -1
    ) {
      return false;
    }
    if (String(n.severity || '').toLowerCase() === 'critical') return true;
    return /(api_http_500|server_500|client_runtime_error|sync_data_drop_blocked|state_sync_failed|status_sync_failed|critical_bug|killswitch|vpn_down|proxy_down|d1_error|worker_error|http 500|5xx|failed to sync|data-drop)/.test(sType + ' ' + titleLow);
  }

  function showMentionFloat(notif) {
    if (!notif || !notif.id) return false;
    if (!isNotificationsEnabled()) return false;
    if (notif.channel === 'Sentinel Bot Alert' && !isCriticalSentinelBannerAlert(notif)) {
      return false;
    }
    var stack = document.getElementById('mention-float-stack');
    if (!stack) return false;
    if (floatedNotifIds[notif.id] && stack.querySelector('[data-float-notif-id="' + notif.id + '"]')) {
      return false;
    }
    floatedNotifIds[notif.id] = true;

    var chLabel = String(notif.chatChannel || 'general').indexOf('dm:') === 0
      ? 'Direct Message'
      : ('#' + (notif.chatChannel || 'general'));
    var isSentinel = notif.channel === 'Sentinel Bot Alert';
    var rcActiveFloat = Boolean(Solari.Store && typeof Solari.Store.isRocketChatActive === 'function' && Solari.Store.isRocketChatActive());
    var isLegacyBuiltInChat = notif.channel === 'Team Chat Mention' || notif.channel === 'Team Chat DM';
    if (rcActiveFloat && isLegacyBuiltInChat && !notif.fromRocketChat) {
      return false;
    }
    var isRc = !isSentinel && (notif.channel === 'Rocket.Chat Message' || notif.fromRocketChat || rcActiveFloat);
    var isDm = notif.channel === 'Team Chat DM';
    var tz = (Solari.Store && Solari.Store.getState) ? Solari.Store.getState().selectedTimezone : 'America/New_York';
    var timeStr = (Solari.Time && Solari.Time.formatTimeInZone) ? Solari.Time.formatTimeInZone(notif.at || Date.now(), tz, false) : '';

    var card = document.createElement('div');
    card.className = 'mention-float-card' + (isSentinel ? ' is-sentinel-float' : (isRc ? ' is-rc-float' : ''));
    card.setAttribute('data-float-notif-id', notif.id);
    card.setAttribute('role', 'status');
    var avatarIcon = isSentinel ? '🤖' : (isRc ? 'RC' : (isDm ? '💬' : '@'));
    var badgeText = isSentinel ? 'Sentinel Bot' : (isRc ? 'Rocket.Chat' : (isDm ? 'Direct Message' : 'Mention'));
    var actionBtnHtml = isSentinel
      ? '<button type="button" class="btn btn-primary btn-xs" data-view-jump="notifications">Inspect Alerts →</button>'
      : (isRc
          ? '<button type="button" class="btn btn-primary btn-xs" data-action="rc-open-popup" data-notif-id="' + esc(notif.id) + '">Open Rocket.Chat →</button>'
          : '<button type="button" class="btn btn-primary btn-xs" data-action="chat-jump-mention" data-notif-id="' + esc(notif.id) + '" data-channel="' + esc(notif.chatChannel || 'general') + '" data-from-id="' + esc(notif.fromId || '') + '">Open Chat →</button>');
    card.innerHTML = '' +
      '<div class="mention-float-top">' +
        '<div class="mention-float-avatar">' + avatarIcon + '</div>' +
        '<div class="mention-float-meta">' +
          '<div class="mention-float-title">' +
            '<span class="mention-float-badge">' + badgeText + '</span>' +
            '<span>' + esc(notif.fromName || (isSentinel ? 'Solari Sentinel' : 'Teammate')) + '</span>' +
          '</div>' +
          '<div class="mention-float-sub">' + (isSentinel ? 'Admin Security Watchdog' : ('in <strong>' + esc(chLabel) + '</strong>')) + (timeStr ? (' · ' + esc(timeStr)) : '') + '</div>' +
        '</div>' +
        '<button type="button" class="mention-float-close" data-action="chat-dismiss-float" data-notif-id="' + esc(notif.id) + '" title="Dismiss notification">✕</button>' +
      '</div>' +
      '<div class="mention-float-body">' + esc(notif.message || notif.title || '') + '</div>' +
      '<div class="mention-float-actions">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-action="chat-dismiss-float" data-notif-id="' + esc(notif.id) + '">Dismiss</button>' +
        actionBtnHtml +
      '</div>';

    while (stack.children.length >= 3) {
      stack.removeChild(stack.lastElementChild);
    }
    stack.prepend(card);
    playMentionChime();

    var hovered = false;
    card.addEventListener('mouseenter', function () { hovered = true; });
    card.addEventListener('mouseleave', function () { hovered = false; });
    setTimeout(function () {
      if (!hovered && card.parentNode) {
        card.parentNode.removeChild(card);
      }
    }, 14000);
    return true;
  }

  function notifyDesktop(title, body, options) {
    if (typeof global === 'undefined') return false;
    if (!isNotificationsEnabled()) return false;
    var opts = options || {};
    var cleanTitle = String(title || 'Solari Team Chat');
    var cleanBody = String(body || '');
    playMentionChime();

    if ('Notification' in global && global.Notification) {
      if (global.Notification.permission === 'granted') {
        try {
          var n = new global.Notification(cleanTitle, {
            body: cleanBody,
            icon: 'assets/favicon.png',
            badge: 'assets/favicon.png',
            tag: opts.tag || undefined,
            requireInteraction: Boolean(opts.requireInteraction)
          });
          n.onclick = function () {
            try { global.focus(); } catch (e) {}
            if (opts.channel && Solari.Views && Solari.Views.Employees) {
              if (String(opts.channel).indexOf('dm:') === 0 && opts.dmEmpId) {
                Solari.Views.Employees.selectChatDm(opts.dmEmpId);
              } else {
                Solari.Views.Employees.selectChatChannel(opts.channel);
              }
              setView('emp-chat');
            }
            try { n.close(); } catch (e) {}
          };
          return true;
        } catch (e) {
          // ignore desktop notification failure
        }
      }
    }
    return false;
  }

  function isStandalonePwa() {
    try {
      return Boolean(
        (global.matchMedia && (global.matchMedia('(display-mode: standalone)').matches || global.matchMedia('(display-mode: window-controls-overlay)').matches)) ||
        (global.navigator && global.navigator.standalone)
      );
    } catch (e) {
      return false;
    }
  }

  function buildChatPopoutUrl(options) {
    if (Solari.Store && typeof Solari.Store.isRocketChatActive === 'function' && Solari.Store.isRocketChatActive()) {
      var rcDirect = Solari.Store.buildRocketChatEmbedUrl(null, { fullWorkspace: true });
      if (rcDirect) return rcDirect;
    }
    var opts = options || {};
    var isHttp = Boolean(global.location && global.location.origin && global.location.origin.indexOf('http') === 0);
    var basePage = isHttp ? '/chat' : ((global.SOLARI_ENV === 'qa') ? 'qa.html' : 'index.html');
    var params = isHttp ? [] : ['popout=chat'];
    if (opts.dmEmpId) {
      params.push('dm=' + encodeURIComponent(opts.dmEmpId));
    } else if (opts.channel && String(opts.channel).indexOf('dm:') !== 0) {
      params.push('channel=' + encodeURIComponent(opts.channel));
    }
    return basePage + (params.length ? ('?' + params.join('&')) : '') + '#/emp-chat';
  }

  function openChatPopoutWindow(options) {
    var url = buildChatPopoutUrl(options);
    var features = 'popup=yes,width=1120,height=760,menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes';
    var win = global.open(url, 'solari_team_chat_window', features);
    if (win) {
      try { win.focus(); } catch (e) {}
      showToast('Opened Solari Team Chat in a standalone window.');
      return win;
    }
    showToast('Popup blocked by browser — allow popups for this site to open Chat in a new window.');
    return null;
  }

  function openChatFloatingWindow(options) {
    var url = buildChatPopoutUrl(options);
    if (global.documentPictureInPicture && typeof global.documentPictureInPicture.requestWindow === 'function') {
      return global.documentPictureInPicture.requestWindow({ width: 460, height: 680 })
        .then(function (pipWin) {
          pipWin.document.title = 'Solari Team Chat · Floating';
          pipWin.document.body.style.margin = '0';
          pipWin.document.body.style.overflow = 'hidden';
          pipWin.document.body.style.background = '#0f172a';
          var iframe = pipWin.document.createElement('iframe');
          iframe.src = url;
          iframe.style.width = '100vw';
          iframe.style.height = '100vh';
          iframe.style.border = '0';
          iframe.style.display = 'block';
          pipWin.document.body.appendChild(iframe);
          showToast('Solari Team Chat is now floating on top outside the browser tab.');
          return pipWin;
        })
        .catch(function () {
          return openChatPopoutWindow(options);
        });
    }
    return Promise.resolve(openChatPopoutWindow(options));
  }

  function canInstallDesktopChat() {
    return Boolean(deferredInstallPrompt);
  }

  function installDesktopChatApp() {
    if (!deferredInstallPrompt) {
      openChatPopoutWindow();
      return Promise.resolve(false);
    }
    var promptEv = deferredInstallPrompt;
    deferredInstallPrompt = null;
    return Promise.resolve(promptEv.prompt()).then(function () {
      return promptEv.userChoice;
    }).then(function (choice) {
      if (choice && choice.outcome === 'accepted') {
        showToast('Solari Team Chat installed as a standalone desktop app!');
      }
      renderAll();
      return Boolean(choice && choice.outcome === 'accepted');
    }).catch(function () { return false; });
  }

  function isViewAllowed(view) {
    if (view === 'home' || view === 'agent-workspace' || view === 'client-reporting' || view === 'client-tools' || view === 'client-resources' || view === 'wfm-timeclock' || view === 'wfm-schedules' || view === 'wfm-timesheets' || view === 'approval-leave' || view === 'approval-disputes' || view === 'emp-chat' || view === 'notifications') return true;
    if (view === 'approval-timesheets') return Solari.Store.hasPermission('approve_timesheets') || Solari.Store.isSupervisorOrUp();
    if (view === 'emp-directory') return Solari.Store.hasPermission('view_employees');
    if (view === 'dash-headcount' || view === 'dash-absenteeism') return Solari.Store.isSupervisorOrUp() || (Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp()) || Solari.Store.hasPermission('view_employees');
    if (view === 'emp-add') return Solari.Store.hasPermission('add_users');
    if (view === 'emp-recruitment') return Solari.Store.hasPermission('view_recruitment');
    if (view === 'emp-payroll') return Solari.Store.hasPermission('view_employees') || Solari.Store.isManagerOrUp();
    if (view === 'client-profiles') return Solari.Store.hasPermission('view_crm') || Solari.Store.hasPermission('view_billables') || Solari.Store.hasPermission('view_workorders');
    if (view === 'crm-pipeline') return Solari.Store.hasPermission('view_crm');
    if (view === 'client-billables') return Solari.Store.hasPermission('view_billables') || Solari.Store.isManagerOrUp();
    if (view === 'client-workorders') return Solari.Store.hasPermission('view_workorders');
    if (view === 'finance-opex') return Solari.Store.hasPermission('view_billables') || Solari.Store.isManagerOrUp();
    if (view === 'access') return Solari.Store.hasPermission('view_access_management');
    if (view === 'system-control') return Boolean(Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner());
    if (extraViews[view]) return true;
    return false;
  }

  function getShortTimezoneCode(tz) {
    var map = {
      'America/Los_Angeles': 'PT',
      'America/New_York': 'ET',
      'America/Chicago': 'CT',
      'America/Denver': 'MT',
      'America/Phoenix': 'MST',
      'Asia/Manila': 'PHT',
      'UTC': 'UTC',
      'Europe/London': 'GMT'
    };
    if (map[tz]) return map[tz];
    try {
      var parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(new Date());
      var zn = parts.find(function (p) { return p.type === 'timeZoneName'; });
      if (zn && zn.value) return zn.value;
    } catch (_e) {}
    return String(tz || 'PT').split('/').pop().replace(/_/g, ' ');
  }

  function getTopbarPageTitle(view) {
    var titles = {
      'home': 'Home',
      'dash-headcount': 'Headcount & Attrition',
      'dash-absenteeism': 'Absenteeism & Undertime',
      'agent-workspace': 'Operations Hub',
      'client-reporting': 'Client Reporting',
      'client-tools': 'Client Tools',
      'client-resources': 'Client Resources',
      'client-profiles': 'Client Profiles',
      'client-billables': 'Client Billables',
      'client-workorders': 'Work Orders',
      'finance-opex': 'HRIS · OpEx & Payables',
      'crm-pipeline': 'CRM Pipeline',
      'wfm-timeclock': 'Timeclock',
      'wfm-schedules': 'Schedules',
      'wfm-timesheets': 'Timesheets',
      'approval-timesheets': 'Approval Center',
      'approval-leave': 'Leave Approvals',
      'approval-disputes': 'Disputes & Mods',
      'emp-directory': 'Employees',
      'emp-add': 'Add User',
      'emp-recruitment': 'Recruitment Hub',
      'emp-payroll': 'Payroll & Payslips',
      'emp-chat': 'Team Chat',
      'notifications': 'Notifications',
      'access': 'Access Management',
      'system-control': 'Command Center'
    };
    return titles[view] || 'Solari ERP';
  }

  function isOpsHubLanding() {
    if (currentView !== 'agent-workspace') return false;
    if (Solari.Views && Solari.Views.Workspace && typeof Solari.Views.Workspace.getMode === 'function') {
      return Solari.Views.Workspace.getMode() === 'queue';
    }
    return true;
  }

  var lastOpsActiveForCollapse = false;
  var opsManualExpandOverride = false;

  function isOpsWorkflowOpenNow() {
    return currentView === 'agent-workspace' &&
      Boolean(Solari.Views && Solari.Views.Workspace && typeof Solari.Views.Workspace.getMode === 'function' && Solari.Views.Workspace.getMode() === 'active');
  }

  function renderTopControls(state) {
    var activeEmp = Solari.Store.getActiveEmployee();

    // Theme & Sidebar collapse state
    var isDarkTheme = state.theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDarkTheme ? 'dark' : 'light');
    var moonIcon = document.getElementById('theme-icon-moon');
    var sunIcon = document.getElementById('theme-icon-sun');
    if (moonIcon) moonIcon.hidden = isDarkTheme;
    if (sunIcon) sunIcon.hidden = !isDarkTheme;
    var opsWfOpen = isOpsWorkflowOpenNow();
    if (opsWfOpen && !lastOpsActiveForCollapse) {
      opsManualExpandOverride = false;
    } else if (!opsWfOpen && lastOpsActiveForCollapse) {
      opsManualExpandOverride = false;
    }
    lastOpsActiveForCollapse = opsWfOpen;
    var appShell = document.getElementById('app-shell');
    if (appShell) {
      appShell.classList.remove('sidebar-auto-hidden');
      var shouldCollapse = opsWfOpen ? !opsManualExpandOverride : !!state.sidebarCollapsed;
      appShell.classList.toggle('sidebar-collapsed', shouldCollapse);
    }

    var pageTitleEl = document.getElementById('topbar-page-title');
    if (pageTitleEl) {
      pageTitleEl.textContent = getTopbarPageTitle(currentView);
    }

    var tzShortEl = document.getElementById('topbar-tz-short');
    if (tzShortEl) {
      tzShortEl.textContent = getShortTimezoneCode(state.selectedTimezone);
    }

    var canSwitchAccess = Solari.Store.canSwitchAccess ? Solari.Store.canSwitchAccess() : true;
    var empRolesList = (activeEmp.roles && activeEmp.roles.length) ? activeEmp.roles : ['Agent'];
    var empRolesText = empRolesList.join(', ');

    var empSelect = document.getElementById('active-employee-select');
    if (empSelect) {
      var pickerList = canSwitchAccess ? state.employees : [activeEmp];
      empSelect.innerHTML = pickerList.map(function (emp) {
        var rText = (emp.roles && emp.roles.length) ? emp.roles.join(', ') : (emp.role || 'Agent');
        return '<option value="' + esc(emp.id) + '"' + (emp.id === activeEmp.id ? ' selected' : '') + '>' +
          esc(emp.name) + ' · ' + esc(rText) + '</option>';
      }).join('');
      empSelect.disabled = !canSwitchAccess;
    }
    var switcherSec = document.getElementById('topbar-switcher-section');
    if (switcherSec) switcherSec.hidden = !canSwitchAccess;

    var avatarEl = document.getElementById('topbar-avatar');
    if (avatarEl) avatarEl.textContent = activeEmp.initials || String(activeEmp.name || 'U').slice(0, 2).toUpperCase();
    var profNameEl = document.getElementById('topbar-profile-name');
    if (profNameEl) profNameEl.textContent = activeEmp.name || 'User';
    var profRoleEl = document.getElementById('topbar-profile-role');
    if (profRoleEl) {
      var primaryRole = empRolesList[0] || 'Agent';
      profRoleEl.textContent = state.rolePreview
        ? (primaryRole + ' · Viewing ' + state.rolePreview)
        : (primaryRole + ' · Default');
    }
    var profCardName = document.getElementById('topbar-profile-card-name');
    if (profCardName) profCardName.textContent = activeEmp.name || 'User';
    var profCardEmail = document.getElementById('topbar-profile-card-email');
    if (profCardEmail) profCardEmail.textContent = activeEmp.email || empRolesText;

    var tzSelect = document.getElementById('timezone-select');
    if (tzSelect) {
      var hasSelected = Solari.Data.TIMEZONES.some(function (tz) { return tz.id === state.selectedTimezone; });
      var tzList = hasSelected
        ? Solari.Data.TIMEZONES
        : [{ id: state.selectedTimezone, label: state.selectedTimezone }].concat(Solari.Data.TIMEZONES);

      tzSelect.innerHTML = tzList.map(function (tz) {
        return '<option value="' + esc(tz.id) + '"' + (tz.id === state.selectedTimezone ? ' selected' : '') + '>' +
          esc(tz.label) + '</option>';
      }).join('');
    }

    var roleToggleBox = document.getElementById('role-toggle-box');
    var roleReadonlyBox = document.getElementById('role-readonly-box');
    var grantedRoleBadge = document.getElementById('sidebar-granted-role');
    if (roleToggleBox) roleToggleBox.hidden = !canSwitchAccess;
    if (roleReadonlyBox) roleReadonlyBox.hidden = canSwitchAccess;
    if (grantedRoleBadge) grantedRoleBadge.textContent = empRolesText;

    var resetDemoBtn = document.getElementById('btn-reset-demo');
    if (resetDemoBtn) {
      resetDemoBtn.hidden = global.SOLARI_REQUIRE_AUTH === true && !Solari.Store.hasPermission('delete_users');
    }

    var roleSel = document.getElementById('role-preview-select');
    if (roleSel) {
      var defaultOpt = roleSel.querySelector('option[value=""]');
      if (defaultOpt) defaultOpt.textContent = 'Default (' + empRolesText + ')';
      roleSel.value = canSwitchAccess ? (state.rolePreview || '') : '';
      roleSel.disabled = !canSwitchAccess;
    }

    var topImpBox = document.getElementById('topbar-impersonation-box');
    var topRoleSel = document.getElementById('topbar-role-preview');
    var impBanner = document.getElementById('impersonation-banner');
    var impBannerText = document.getElementById('impersonation-banner-text');
    if (topImpBox) {
      topImpBox.hidden = !canSwitchAccess;
      topImpBox.title = 'Impersonate Role · Default: ' + empRolesText;
    }
    if (topRoleSel) {
      var topDefOpt = topRoleSel.querySelector('option[value=""]');
      if (topDefOpt) topDefOpt.textContent = 'Default';
      topRoleSel.value = canSwitchAccess ? (state.rolePreview || '') : '';
      topRoleSel.disabled = !canSwitchAccess;
    }
    var isImp = Solari.Store.isImpersonating ? Solari.Store.isImpersonating() : Boolean(state.rolePreview);
    if (impBanner) impBanner.hidden = !isImp;
    if (impBannerText && isImp) {
      var effRoleStr = (Solari.Store.getEffectiveRoles ? Solari.Store.getEffectiveRoles() : empRolesList).join(', ');
      impBannerText.textContent = 'Viewing as ' + activeEmp.name + ' (' + effRoleStr + ')';
    }

    // RBAC Nav Item & Category Visibility
    document.querySelectorAll('.nav-item').forEach(function (btn) {
      btn.hidden = !isViewAllowed(btn.dataset.view);
    });
    document.querySelectorAll('.nav-group-label[data-nav-group]').forEach(function (lbl) {
      var grp = lbl.dataset.navGroup;
      var hasVisibleChild = Array.prototype.some.call(
        document.querySelectorAll('.nav-item[data-group="' + grp + '"]'),
        function (b) { return !b.hidden; }
      );
      lbl.hidden = !hasVisibleChild;
    });

    if (!isViewAllowed(currentView)) {
      currentView = 'home';
      document.querySelectorAll('.nav-item').forEach(function (btn) {
        btn.classList.toggle('active', btn.dataset.view === 'home');
      });
      if (global.location) {
        try { global.location.hash = '#/home'; } catch (e) {}
      }
    }

    var accessBtn = document.getElementById('btn-access-mgmt');
    if (accessBtn) {
      accessBtn.hidden = !Solari.Store.hasPermission('view_access_management');
    }

    // Notification toggle switch sync
    var alertsEnabled = isNotificationsEnabled();
    var notifToggleBtn = document.getElementById('btn-notif-toggle');
    var notifToggleLbl = document.getElementById('notif-toggle-label');
    if (notifToggleBtn) {
      notifToggleBtn.classList.toggle('is-on', alertsEnabled);
      notifToggleBtn.classList.toggle('is-off', !alertsEnabled);
      notifToggleBtn.setAttribute('aria-checked', String(alertsEnabled));
    }
    if (notifToggleLbl) {
      notifToggleLbl.textContent = alertsEnabled ? 'Alerts ON' : 'Alerts OFF';
    }

    // Persistent Top-Bar Timeclock Widget + Active Break Timer
    var openSh = Solari.Store.getOpenShift(activeEmp.id);
    var tcWidget = document.getElementById('topbar-timeclock-widget');
    var tcStatus = document.getElementById('topbar-tc-status');
    var tcBreakTimer = document.getElementById('topbar-tc-break-timer');
    if (tcWidget && tcStatus) {
      if (openSh) {
        tcWidget.hidden = false;
        var activeBrk = (openSh.breaks || []).find(function (b) { return !b.endMs; });
        if (activeBrk && activeBrk.isCoaching) {
          tcStatus.textContent = 'Coaching';
          tcStatus.className = 'status-pill status-billable';
          tcWidget.classList.remove('on-break');
          tcWidget.classList.remove('overbreak');
          if (tcBreakTimer) tcBreakTimer.hidden = true;
        } else if (activeBrk) {
          var brkOverTop = Solari.Time.getBreakOvertimeInfo ? Solari.Time.getBreakOvertimeInfo(activeBrk, Solari.Time.now()) : null;
          var isOverTop = Boolean(brkOverTop && brkOverTop.isOver);
          tcStatus.textContent = (isOverTop ? (brkOverTop.label + ' · ') : 'On Break · ') + activeBrk.name;
          tcStatus.className = isOverTop ? 'status-pill status-late status-overbreak' : 'status-pill status-break';
          tcWidget.classList.add('on-break');
          tcWidget.classList.toggle('overbreak', isOverTop);
          if (tcBreakTimer) {
            var brkElapsed = Math.max(0, Solari.Time.now() - activeBrk.startMs);
            var expMins = (brkOverTop && brkOverTop.expectedMinutes) || Number(activeBrk.expectedMinutes) || 0;
            tcBreakTimer.hidden = false;
            tcBreakTimer.textContent = '⏱ ' + Solari.Time.formatDuration(brkElapsed, true) + (expMins ? (' / ' + expMins + 'm') : '');
            tcBreakTimer.classList.toggle('overtime', isOverTop || (expMins > 0 && brkElapsed > expMins * 60000));
          }
        } else {
          var lStatus = openSh.loginStatus || 'Work';
          tcStatus.textContent = lStatus;
          tcStatus.className = 'status-pill ' + (lStatus === 'Coaching' ? 'status-billable' : (lStatus === 'Training' || lStatus === 'Huddle' ? 'status-pto' : 'status-in'));
          tcWidget.classList.remove('on-break');
          tcWidget.classList.remove('overbreak');
          if (tcBreakTimer) tcBreakTimer.hidden = true;
        }
      } else {
        tcWidget.hidden = true;
        tcWidget.classList.remove('on-break');
        tcWidget.classList.remove('overbreak');
        if (tcBreakTimer) tcBreakTimer.hidden = true;
      }
    }

    // Active workflow topbar pill — hidden on Operations Hub landing view (redundant when already picking a workflow)
    var ctxBtn = document.getElementById('btn-active-context');
    var ctxLabel = document.getElementById('topbar-context-label');
    if (ctxBtn && ctxLabel) {
      var hideCtxPill = isOpsHubLanding() && !(openSh && openSh.segments && openSh.segments.length);
      ctxBtn.hidden = isOpsHubLanding();
      if (openSh && openSh.segments && openSh.segments.length) {
        var activeSeg = openSh.segments[openSh.segments.length - 1];
        var activeProj = Solari.Store.getProjectById(activeSeg.projectId);
        ctxLabel.textContent = activeProj.client + ' · ' + activeProj.name;
        ctxBtn.classList.add('active');
      } else {
        ctxLabel.textContent = 'Select a Workflow';
        ctxBtn.classList.remove('active');
      }
      if (hideCtxPill) ctxBtn.hidden = true;
    }

    // Badges
    var canApproveLeaveNav = Solari.Store.hasPermission('approve_pto') || Solari.Store.isSupervisorOrUp();
    var canApproveSwapNav = Solari.Store.isSupervisorOrUp() || Solari.Store.hasPermission('manage_schedules');
    var pendingPtoCount = (state.ptoRequests || []).filter(function (r) {
      return r.status === 'Pending' && (canApproveLeaveNav || r.employeeId === activeEmp.id);
    }).length;
    var pendingSwapCount = (state.scheduleSwaps || []).filter(function (sw) {
      return sw.status === 'Pending' && (canApproveSwapNav || sw.employeeId === activeEmp.id || sw.targetEmployeeId === activeEmp.id);
    }).length;
    var pendingLeaveTotal = pendingPtoCount + pendingSwapCount;
    var pendingBillableTsCount = (state.shifts || []).filter(function (sh) {
      if (!sh || !sh.clockOutMs) return false;
      var hasBill = (sh.segments || []).some(function (seg) { return seg.billable && String(seg.projectId || '').indexOf('solari-mgmt-') !== 0; });
      return hasBill && (!sh.managerSignOff || sh.approvalStatus === 'Pending');
    }).length;
    var pendingDisputeTotal = (state.timeclockModifications || []).filter(function (m) { return m.status === 'Pending'; }).length +
      (state.payrollDisputes || []).filter(function (d) { return d.status === 'Pending'; }).length;

    var ptoBadge = document.getElementById('nav-pto-pending');
    if (ptoBadge) {
      ptoBadge.textContent = String(pendingLeaveTotal);
      ptoBadge.hidden = pendingLeaveTotal === 0;
    }
    var appTsBadge = document.getElementById('nav-approval-ts-pending');
    if (appTsBadge) {
      appTsBadge.textContent = String(pendingBillableTsCount);
      appTsBadge.hidden = pendingBillableTsCount === 0;
    }
    var appLeaveBadge = document.getElementById('nav-approval-leave-pending');
    if (appLeaveBadge) {
      appLeaveBadge.textContent = String(pendingLeaveTotal);
      appLeaveBadge.hidden = pendingLeaveTotal === 0;
    }
    var appDispBadge = document.getElementById('nav-approval-dispute-pending');
    if (appDispBadge) {
      appDispBadge.textContent = String(pendingDisputeTotal);
      appDispBadge.hidden = pendingDisputeTotal === 0;
    }

    var rcActiveNav = Boolean(Solari.Store && typeof Solari.Store.isRocketChatActive === 'function' && Solari.Store.isRocketChatActive());
    var chatSummary = (!rcActiveNav && Solari.Store.getChatUnreadSummary)
      ? Solari.Store.getChatUnreadSummary(activeEmp.id)
      : { totalUnread: 0, totalMentions: 0 };
    var chatNavBadge = document.getElementById('nav-chat-unread');
    if (chatNavBadge) {
      if (rcActiveNav) {
        updateRocketChatBadges();
      } else if (chatSummary.totalMentions > 0) {
        chatNavBadge.textContent = '@' + chatSummary.totalMentions;
        chatNavBadge.classList.add('nav-pill-mention');
        chatNavBadge.hidden = false;
      } else if (chatSummary.totalUnread > 0) {
        chatNavBadge.textContent = String(chatSummary.totalUnread);
        chatNavBadge.classList.remove('nav-pill-mention');
        chatNavBadge.hidden = false;
      } else {
        chatNavBadge.textContent = '0';
        chatNavBadge.classList.remove('nav-pill-mention');
        chatNavBadge.hidden = true;
      }
    }

    var visibleNotifs = (state.notifications || []).filter(function (n) {
      if (!n || n.archived) return false;
      if (n.channel === 'Sentinel Bot Alert' && !isCriticalSentinelBannerAlert(n)) return false;
      return Solari.Store.hasPermission('dispatch_alerts') ? true : (n.employeeId === activeEmp.id);
    });
    var unreadCount = visibleNotifs.filter(function (n) { return !n.read; }).length;
    var bellBadge = document.getElementById('bell-badge');
    if (bellBadge) {
      bellBadge.textContent = String(unreadCount);
      bellBadge.hidden = unreadCount === 0;
    }
    var notifListEl = document.getElementById('topbar-notif-list');
    if (notifListEl) {
      if (!visibleNotifs.length) {
        notifListEl.innerHTML = '<div class="topbar-popover-empty">You\'re all caught up.</div>';
      } else {
        notifListEl.innerHTML = visibleNotifs.slice(0, 8).map(function (n) {
          var ts = n.dispatchedAt != null ? n.dispatchedAt : (n.at || Date.now());
          var tStr = Solari.Time.formatTimeInZone ? Solari.Time.formatTimeInZone(ts, state.selectedTimezone, false) : '';
          return '<div class="topbar-notif-item' + (n.read ? '' : ' is-unread') + '">' +
            '<div class="topbar-notif-item-body">' +
              '<div class="topbar-notif-item-title">' + (!n.read ? '<span class="topbar-unread-dot" aria-hidden="true"></span>' : '') + esc(n.title || 'Notification') + '</div>' +
              '<div class="topbar-notif-item-msg">' + esc(n.message || '') + '</div>' +
              '<div class="topbar-notif-item-meta">' + esc(n.employeeName || '') + (tStr ? (' · ' + esc(tStr)) : '') + '</div>' +
            '</div>' +
            (!n.read ? '<button type="button" class="btn-ghost btn-xs topbar-notif-read-btn" data-action="mark-alert-read" data-notif-id="' + esc(n.id) + '" title="Mark read">✓</button>' : '') +
          '</div>';
        }).join('');
      }
    }
  }

  function renderPrevDayBanner(state) {
    var container = document.getElementById('prev-day-banner-container');
    if (!container) return;
    container.classList.toggle('is-centered-ops', isOpsHubLanding());
    var emp = Solari.Store.getActiveEmployee();
    var tz = state.selectedTimezone;
    var shortTz = getShortTimezoneCode(tz);
    var blocks = [];

    // 0. Critical-Only Sentinel Bug/Error Top Banner (Admins / Managers / CEOs — NEVER timeclock excess or manual overrides)
    var canSeeSentinel = Solari.Store && (Solari.Store.hasPermission('dispatch_alerts') || (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp()));
    var sentinelAlerts = canSeeSentinel
      ? (state.notifications || []).filter(isCriticalSentinelBannerAlert)
      : [];
    if (sentinelAlerts.length > 0) {
      var latestSent = sentinelAlerts[0];
      blocks.push(
        '<div class="sentinel-alert-banner" id="sentinel-top-banner" role="alert">' +
          '<div class="prev-day-banner-left">' +
            '<div class="chat-mention-banner-icon" style="background:#dc2626;color:#fff;">🚨</div>' +
            '<div>' +
              '<div class="banner-title">' +
                '<span class="chat-mention-tag" style="background:#dc2626;">CRITICAL BUG / ERROR</span> ' +
                esc(latestSent.title || ('Critical System Error · ' + (latestSent.employeeName || 'System'))) +
                (sentinelAlerts.length > 1 ? ' <span class="muted">(+' + (sentinelAlerts.length - 1) + ' more)</span>' : '') +
              '</div>' +
              '<div class="banner-sub">' + esc(latestSent.message || '') + ' · <span class="tabular">' + esc(Solari.Time.formatTimeInZone(latestSent.dispatchedAt || Date.now(), tz, false)) + '</span></div>' +
            '</div>' +
          '</div>' +
          '<div class="prev-day-banner-actions">' +
            ((Solari.Store && Solari.Store.isCommandCenterOwner && Solari.Store.isCommandCenterOwner())
              ? '<button type="button" class="btn btn-primary btn-xs" data-action="open-command-center-bot-alerts">Command Center Bot Alerts →</button>'
              : '<button type="button" class="btn btn-primary btn-xs" data-view-jump="notifications">Inspect Alerts →</button>') +
            '<button type="button" class="btn-ghost btn-xs" data-action="sentinel-dismiss-banner" data-notif-id="' + esc(latestSent.id) + '">Acknowledge</button>' +
          '</div>' +
        '</div>'
      );
    }

    // 0a. Persistent Clocked-In Alert for Pending Job Correction Requests (Supervisor, QA, Manager, Exec, Admin)
    if (!global.SOLARI_CHAT_POPOUT && Solari.Store && Solari.Store.isQaOrSupervisorOrUp && Solari.Store.isQaOrSupervisorOrUp() && Solari.Store.getOpenShift && Solari.Store.getOpenShift(emp.id)) {
      var pendCorrBannerList = ((state && state.ledgerCorrectionRequests) || []).filter(function (r) { return r && r.status === 'Pending'; });
      if (pendCorrBannerList.length > 0) {
        blocks.push(
          '<div class="prev-day-banner" id="pending-job-corr-top-banner" role="alert" style="background:#fef2f2; border-bottom:2px solid #dc2626;">' +
            '<div class="prev-day-banner-left">' +
              '<div class="banner-icon" style="background:#dc2626; color:#fff;">📝</div>' +
              '<div>' +
                '<div class="banner-title" style="color:#7f1d1d;"><strong>Action Required:</strong> ' + pendCorrBannerList.length + ' Pending Job Correction Request(s) awaiting review</div>' +
                '<div class="banner-sub" style="color:#991b1b;">Latest: ' + esc(pendCorrBannerList[0].refLabel || pendCorrBannerList[0].recordId) + ' by ' + esc(pendCorrBannerList[0].requestedByName || 'Agent') + ' — stays active until all requests are cleared.</div>' +
              '</div>' +
            '</div>' +
            '<div class="prev-day-banner-actions">' +
              '<button type="button" class="btn btn-danger btn-xs" data-action="open-pending-corr-modal">Review Requests Now</button>' +
            '</div>' +
          '</div>'
        );
      }
    }

    // 0. Executive 5-Day OpEx Billing Due Alert Banner (Executive, Admin, CEO only)
    if (!global.SOLARI_CHAT_POPOUT && Solari.Store && Solari.Store.isExecutiveOrUp && Solari.Store.isExecutiveOrUp() && Solari.Store.getOpexAlertConfig && Solari.Store.getOpexDueSoonItems) {
      var opexAlertCfg = Solari.Store.getOpexAlertConfig();
      if (opexAlertCfg.enabled) {
        if (Solari.Store.ensureOpexDueNotifications) Solari.Store.ensureOpexDueNotifications();
        var opexDueItems = Solari.Store.getOpexDueSoonItems(opexAlertCfg.daysBeforeDue);
        var todayOpexKey = Solari.Time.getDateKeyInZone(Solari.Time.now(), tz);
        var opexDismissKey = 'opex-due-banner::' + todayOpexKey;
        if (opexDueItems.length > 0 && !(state.dismissedBannerKeys && state.dismissedBannerKeys[opexDismissKey])) {
          var opexTotalDueUsd = opexDueItems.reduce(function (s, d) { return s + (d.amountUsd || 0); }, 0);
          var opexTotalDuePhp = opexDueItems.reduce(function (s, d) { return s + (d.amountPhp || 0); }, 0);
          var opexSummaryNames = opexDueItems.slice(0, 3).map(function (d) {
            var lbl = d.daysUntilDue < 0 ? 'OVERDUE' : (d.daysUntilDue === 0 ? 'TODAY' : (d.daysUntilDue + 'd'));
            return esc(d.item.name) + ' (' + lbl + ' · $' + d.amountUsd.toFixed(2) + ')';
          }).join(', ') + (opexDueItems.length > 3 ? (' +' + (opexDueItems.length - 3) + ' more') : '');
          var singlePortalUrl = (opexDueItems.length === 1 && opexDueItems[0].item.billingUrl && /^https?:\/\//i.test(opexDueItems[0].item.billingUrl))
            ? opexDueItems[0].item.billingUrl
            : '';
          blocks.push(
            '<div class="prev-day-banner" id="opex-due-top-banner" role="alert" style="background:var(--amber-soft); border-bottom:1px solid var(--amber-border);">' +
              '<div class="prev-day-banner-left">' +
                '<div class="banner-icon" style="background:var(--amber); color:#fff;">🔔</div>' +
                '<div>' +
                  '<div class="banner-title">' +
                    '<strong>OpEx Billing Alert:</strong> ' + opexDueItems.length + ' payable(s) due within ' + opexAlertCfg.daysBeforeDue + ' days — ' +
                    '<strong class="tabular">$' + opexTotalDueUsd.toFixed(2) + ' USD (≈ ₱' + Math.round(opexTotalDuePhp).toLocaleString('en-US') + ' PHP)</strong>' +
                  '</div>' +
                  '<div class="banner-sub">' + opexSummaryNames + '</div>' +
                '</div>' +
              '</div>' +
              '<div class="prev-day-banner-actions">' +
                (singlePortalUrl
                  ? '<a href="' + esc(singlePortalUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">Billing Portal ↗</a>'
                  : '') +
                '<button type="button" class="btn btn-primary btn-xs" data-view-jump="finance-opex">Open OpEx →</button>' +
                '<button type="button" class="btn-ghost btn-xs" data-action="opex-dismiss-due-banner" data-date-key="' + esc(todayOpexKey) + '">Dismiss</button>' +
              '</div>' +
            '</div>'
          );
        }
      }
    }

    // 1. High-priority Top Alert Banner for unread Team Chat @Mentions (suppressed when Rocket.Chat replaces built-in chat)
    var rcActiveBanner = Boolean(Solari.Store && typeof Solari.Store.isRocketChatActive === 'function' && Solari.Store.isRocketChatActive());
    var chatSummary = (!rcActiveBanner && Solari.Store.getChatUnreadSummary) ? Solari.Store.getChatUnreadSummary(emp.id) : null;
    var mentionAlerts = (chatSummary && chatSummary.activeMentionAlerts) || [];
    var notifPerm = getDesktopNotificationPermission();

    if (!rcActiveBanner && isNotificationsEnabled() && mentionAlerts.length > 0) {
      var recentCutoff = Date.now() - 15 * 60000;
      mentionAlerts.slice(0, 2).forEach(function (al) {
        if (al && al.id && !floatedNotifIds[al.id] && (!al.at || al.at >= recentCutoff)) {
          showMentionFloat(al);
        }
      });
      var latest = mentionAlerts[0];
      var extraCount = mentionAlerts.length - 1;
      var chLabel = String(latest.chatChannel || 'general').indexOf('dm:') === 0
        ? 'Direct Message'
        : ('#' + (latest.chatChannel || 'general'));
      blocks.push(
        '<div class="chat-mention-banner" id="chat-mention-top-banner" role="alert">' +
          '<div class="prev-day-banner-left">' +
            '<div class="chat-mention-banner-icon">@</div>' +
            '<div>' +
              '<div class="banner-title">' +
                '<span class="chat-mention-tag">MENTION ALERT</span> ' +
                esc(latest.fromName || 'Teammate') + ' mentioned you in <strong>' + esc(chLabel) + '</strong>' +
                (extraCount > 0 ? ' <span class="muted">(+' + extraCount + ' more)</span>' : '') +
              '</div>' +
              '<div class="banner-sub">' + esc(latest.message || '') + ' · <span class="tabular">' + esc(Solari.Time.formatTimeInZone(latest.at || Date.now(), tz, false)) + '</span></div>' +
            '</div>' +
          '</div>' +
          '<div class="prev-day-banner-actions">' +
            (notifPerm === 'default'
              ? '<button type="button" class="btn btn-secondary btn-xs" data-action="chat-enable-desktop-alerts">🔔 Enable Desktop Alerts</button>'
              : '') +
            '<button type="button" class="btn btn-primary btn-xs" data-action="chat-jump-mention" data-notif-id="' + esc(latest.id) + '" data-channel="' + esc(latest.chatChannel || 'general') + '" data-from-id="' + esc(latest.fromId || '') + '">Open Chat →</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="chat-popout-window" data-channel="' + esc(latest.chatChannel || 'general') + '" title="Open chat in a standalone window">↗ Pop Out</button>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="chat-dismiss-mention-banner" data-notif-id="' + esc(latest.id) + '">Dismiss</button>' +
          '</div>' +
        '</div>'
      );
    }

    // 2. Previous-Day Hours Notification Banner (hidden in standalone chat popout window)
    if (!global.SOLARI_CHAT_POPOUT) {
      var summary = Solari.Time.getPreviousDaySummary(state, emp.id, tz);
      var dismissKey = emp.id + '::' + summary.dateKey;

      if (!(state.dismissedBannerKeys && state.dismissedBannerKeys[dismissKey])) {
        var netStr = Solari.Time.formatDuration(summary.netWorkedMs, false);
        var billStr = Solari.Time.formatDuration(summary.billableMs, false);
        var breakStr = Solari.Time.formatDuration(summary.unpaidBreakMs, false);

        blocks.push(
          '<div class="prev-day-banner">' +
            '<div class="prev-day-banner-left">' +
              '<div class="banner-icon">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>' +
              '</div>' +
              '<div>' +
                '<div class="banner-title">' +
                  (summary.shiftCount > 0
                    ? ('Yesterday\'s hours (' + esc(summary.formattedDate) + ' · ' + esc(shortTz) + ')')
                    : ('No shifts logged yesterday (' + esc(summary.formattedDate) + ' · ' + esc(shortTz) + ')')) +
                '</div>' +
                '<div class="banner-sub tabular">' +
                  (summary.shiftCount > 0
                    ? ('<strong>' + esc(netStr) + '</strong> net · ' + esc(billStr) + ' billable · ' + esc(breakStr) + ' unpaid break · ' + esc(emp.name))
                    : ('0h 00m recorded for ' + esc(emp.name) + '.')) +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="prev-day-banner-actions">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-action="view-alerts">View Digest</button>' +
              '<button type="button" class="btn-ghost btn-sm" data-action="dismiss-banner" data-date-key="' + esc(summary.dateKey) + '">Dismiss</button>' +
            '</div>' +
          '</div>'
        );
      }
    }

    container.innerHTML = blocks.join('');
  }

  function scrollChatToBottom(forceScroll) {
    var applyScroll = function () {
      var box = document.getElementById('chat-thread-box');
      if (box) box.scrollTop = box.scrollHeight;
      var drawer = document.querySelector('.chat-thread-drawer-scroll');
      if (drawer && forceScroll) drawer.scrollTop = drawer.scrollHeight;
    };
    applyScroll();
    if (typeof global.requestAnimationFrame === 'function') {
      global.requestAnimationFrame(applyScroll);
    }
  }

  function updateRocketChatBadges() {
    var rcActive = Boolean(Solari.Store && typeof Solari.Store.isRocketChatActive === 'function' && Solari.Store.isRocketChatActive());
    var badgeText = '';
    var hasUnread = false;
    if (rcActive) {
      if (typeof rcLiveUnread === 'number' && rcLiveUnread > 0) {
        badgeText = String(rcLiveUnread > 99 ? '99+' : rcLiveUnread);
        hasUnread = true;
      } else if (typeof rcLiveUnread === 'string' && rcLiveUnread && rcLiveUnread !== '0') {
        badgeText = rcLiveUnread === '•' ? '•' : String(rcLiveUnread);
        hasUnread = true;
      }
    }
    var chatNavBadge = document.getElementById('nav-chat-unread');
    if (chatNavBadge && rcActive) {
      chatNavBadge.textContent = badgeText || '0';
      if (hasUnread) {
        chatNavBadge.classList.add('nav-pill-mention');
      } else {
        chatNavBadge.classList.remove('nav-pill-mention');
      }
      chatNavBadge.hidden = !hasUnread;
    }
    var fabBadge = document.getElementById('rc-popup-fab-badge');
    if (fabBadge) {
      fabBadge.textContent = badgeText;
      fabBadge.hidden = !hasUnread;
    }
  }

  function handleRocketChatPostMessage(event) {
    if (!Solari.Store || typeof Solari.Store.isRocketChatActive !== 'function' || !Solari.Store.isRocketChatActive()) return;
    var cfg = Solari.Store.getRocketChatConfig();
    if (!cfg || !cfg.workspaceUrl) return;
    try {
      var expectedOrigin = new URL(cfg.workspaceUrl).origin;
      if (event && event.origin && event.origin !== expectedOrigin) return;
    } catch (e) {
      return;
    }
    var data = event && event.data;
    if (!data || typeof data !== 'object') return;
    var evName = String(data.eventName || data.event || '').trim();
    if (evName === 'unread-changed' || evName === 'unread-changed-by-subscription') {
      if (typeof data.data === 'number' || typeof data.data === 'string') {
        rcLiveUnread = data.data;
      } else if (data.data && typeof data.data.unread === 'number') {
        rcLiveUnread = data.data.unread;
      } else if (data.unread !== undefined) {
        rcLiveUnread = data.unread;
      }
      updateRocketChatBadges();
    } else if (evName === 'notification') {
      var payload = (data.data && (data.data.notification || data.data)) || data.notification || {};
      var payloadInner = payload.payload || {};
      var senderObj = payloadInner.sender || payload.sender || {};
      var senderName = senderObj.name || senderObj.username || payload.title || 'Rocket.Chat';
      var roomName = payloadInner.name || payloadInner.roomName || (payloadInner.type === 'd' ? 'Direct Message' : 'channel');
      var textMsg = payload.text || (payloadInner.message && payloadInner.message.msg) || payload.message || 'New message in Rocket.Chat';
      var notifId = 'rc-live-' + (payloadInner._id || Date.now());
      showMentionFloat({
        id: notifId,
        fromRocketChat: true,
        channel: 'Rocket.Chat Message',
        fromName: senderName,
        chatChannel: roomName,
        message: textMsg,
        at: Date.now()
      });
      notifyDesktop('Rocket.Chat · ' + senderName, textMsg, { tag: notifId });
      updateRocketChatBadges();
    }
  }

  function ensureRocketChatListeners() {
    if (!rcPostMsgBound && global.addEventListener) {
      rcPostMsgBound = true;
      global.addEventListener('message', handleRocketChatPostMessage);
    }
    if (!rcResizeBound && global.addEventListener) {
      rcResizeBound = true;
      var syncRcPos = function () {
        if (Solari.Store && Solari.Store.isRocketChatActive && Solari.Store.isRocketChatActive()) {
          positionPersistentRocketChat();
        }
      };
      global.addEventListener('resize', syncRcPos);
      global.addEventListener('scroll', syncRcPos, true);
      document.addEventListener('focusin', function (ev) {
        if (!rcPopupOpen) return;
        var tgt = ev && ev.target;
        if (tgt && tgt.tagName === 'SELECT' && tgt.closest && tgt.closest('#main-content')) {
          closeRocketChatPopup();
        }
      }, true);
      document.addEventListener('mousedown', function (ev) {
        if (!rcPopupOpen) return;
        var tgt = ev && ev.target;
        if (!tgt || !tgt.closest) return;
        if (tgt.closest('#rc-persistent-shell') || tgt.closest('#rc-popup-fab')) return;
        closeRocketChatPopup();
      }, true);
      document.addEventListener('change', function (ev) {
        if (!rcPopupOpen) return;
        var tgt = ev && ev.target;
        if (tgt && tgt.closest && tgt.closest('#main-content') && (tgt.tagName === 'SELECT' || tgt.type === 'checkbox' || tgt.type === 'radio')) {
          closeRocketChatPopup();
        }
      }, true);
    }
  }

  function positionPersistentRocketChat() {
    var shell = document.getElementById('rc-persistent-shell');
    if (!shell) return;
    var header = shell.querySelector('.rc-popup-header');
    var slot = currentView === 'emp-chat' ? document.getElementById('rc-embed-slot') : null;
    if (currentView === 'emp-chat' && slot) {
      shell.className = 'rc-persistent-shell rc-mode-docked';
      if (header) header.hidden = true;
      var rect = slot.getBoundingClientRect ? slot.getBoundingClientRect() : null;
      if (rect && rect.width > 50 && rect.height > 50) {
        shell.style.top = Math.round(Math.max(58, rect.top)) + 'px';
        shell.style.left = Math.round(rect.left) + 'px';
        shell.style.width = Math.round(rect.width) + 'px';
        shell.style.height = Math.round(rect.height) + 'px';
        shell.style.right = 'auto';
        shell.style.bottom = 'auto';
      } else {
        var sb = document.getElementById('sidebar');
        var sbW = (sb && sb.getBoundingClientRect) ? Math.round(sb.getBoundingClientRect().width || 0) : 0;
        shell.style.top = '152px';
        shell.style.left = (sbW > 0 ? (sbW + 18) : 266) + 'px';
        shell.style.width = '';
        shell.style.height = '';
        shell.style.right = '18px';
        shell.style.bottom = '52px';
      }
      return;
    }
    shell.style.top = '';
    shell.style.left = '';
    shell.style.width = '';
    shell.style.height = '';
    shell.style.right = '';
    shell.style.bottom = '';
    if (rcPopupOpen) {
      shell.className = 'rc-persistent-shell rc-mode-popup';
      if (header) header.hidden = false;
    } else {
      shell.className = 'rc-persistent-shell rc-mode-hidden';
      if (header) header.hidden = true;
    }
  }

  function syncPersistentRocketChat(state) {
    ensureRocketChatListeners();
    var rcActive = Boolean(Solari.Store && typeof Solari.Store.isRocketChatActive === 'function' && Solari.Store.isRocketChatActive());
    var isStandalone = Boolean(global.SOLARI_CHAT_POPOUT) || isStandalonePwa();
    var shell = document.getElementById('rc-persistent-shell');
    var fab = document.getElementById('rc-popup-fab');

    if (!rcActive || isStandalone || !document.body) {
      if (document.body) document.body.classList.remove('view-emp-chat-locked');
      if (shell && shell.parentNode) shell.parentNode.removeChild(shell);
      if (fab && fab.parentNode) fab.parentNode.removeChild(fab);
      rcLiveUnread = 0;
      return;
    }
    document.body.classList.toggle('view-emp-chat-locked', currentView === 'emp-chat');
    var stackEl = document.getElementById('mention-float-stack');
    if (stackEl) {
      Array.prototype.forEach.call(stackEl.querySelectorAll('.mention-float-card:not(.is-rc-float):not(.is-sentinel-float)'), function (card) {
        if (card.parentNode) card.parentNode.removeChild(card);
      });
    }

    var cfg = Solari.Store.getRocketChatConfig();
    var embedUrl = Solari.Store.buildRocketChatEmbedUrl(cfg);
    var directUrl = Solari.Store.buildRocketChatEmbedUrl(cfg, { fullWorkspace: true });
    var renderKey = (Solari.Views.Employees && Solari.Views.Employees.getRocketChatRenderKey)
      ? Solari.Views.Employees.getRocketChatRenderKey(state)
      : embedUrl;

    if (!shell) {
      shell = document.createElement('div');
      shell.id = 'rc-persistent-shell';
      shell.className = 'rc-persistent-shell rc-mode-hidden';
      shell.innerHTML = '' +
        '<div class="rc-popup-header" hidden>' +
          '<div class="rc-popup-title"><span class="dot" style="background:#10b981;width:8px;height:8px;border-radius:999px;display:inline-block;"></span> <strong>Rocket.Chat</strong> <span class="muted" style="font-size:11px;">Live</span></div>' +
          '<div class="rc-popup-actions">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="rc-start-video" title="Start Video Call (Jitsi)">📹 Call</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="rc-reload-iframe" title="Reload chat">↻</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-view-jump="emp-chat" title="Open full Team Chat tab">↗</button>' +
            '<button type="button" class="btn-ghost btn-xs" data-action="rc-popup-close" title="Minimize pop-up">✕</button>' +
          '</div>' +
        '</div>' +
        '<iframe id="rc-iframe-frame" class="rc-embed-frame rc-persistent-iframe" title="Solari Rocket.Chat Workspace" allow="camera; microphone; fullscreen; display-capture; clipboard-read; clipboard-write; autoplay" referrerpolicy="strict-origin-when-cross-origin"></iframe>';
      document.body.appendChild(shell);
    }

    var iframe = document.getElementById('rc-iframe-frame');
    if (iframe) {
      if (iframe.getAttribute('data-rc-key') !== renderKey) {
        iframe.setAttribute('data-rc-key', renderKey);
        if (iframe.getAttribute('src') !== embedUrl) {
          iframe.setAttribute('src', embedUrl);
        }
      }
    }

    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'rc-popup-fab';
      fab.type = 'button';
      fab.setAttribute('data-action', 'rc-popup-toggle');
      fab.setAttribute('title', 'Open / Minimize Real-Time Rocket.Chat Pop-Up');
      var topUtils = document.querySelector('.topbar-utilities');
      if (topUtils) {
        fab.className = 'rc-popup-fab rc-topbar-fab';
        fab.innerHTML = '<span>💬 Chat</span><span id="rc-popup-fab-badge" class="rc-popup-fab-badge" hidden></span>';
        var themeBtn = document.getElementById('btn-theme-toggle');
        if (themeBtn && themeBtn.parentNode === topUtils) {
          topUtils.insertBefore(fab, themeBtn);
        } else {
          topUtils.insertBefore(fab, topUtils.firstChild);
        }
      } else {
        fab.className = 'rc-popup-fab';
        fab.innerHTML = '<span>💬 Team Chat</span><span id="rc-popup-fab-badge" class="rc-popup-fab-badge" hidden></span>';
        document.body.appendChild(fab);
      }
    }
    fab.hidden = currentView === 'emp-chat';
    fab.classList.toggle('is-open', rcPopupOpen);

    positionPersistentRocketChat();
    if (typeof global.requestAnimationFrame === 'function') {
      global.requestAnimationFrame(positionPersistentRocketChat);
    }
    setTimeout(positionPersistentRocketChat, 60);
    updateRocketChatBadges();
  }

  function openRocketChatPopup() {
    rcPopupOpen = true;
    positionPersistentRocketChat();
    var fab = document.getElementById('rc-popup-fab');
    if (fab) fab.classList.add('is-open');
    return true;
  }

  function closeRocketChatPopup() {
    rcPopupOpen = false;
    positionPersistentRocketChat();
    var fab = document.getElementById('rc-popup-fab');
    if (fab) fab.classList.remove('is-open');
    return false;
  }

  function toggleRocketChatPopup() {
    return rcPopupOpen ? closeRocketChatPopup() : openRocketChatPopup();
  }

  function refreshTopAndAlerts(state) {
    var st = state || Solari.Store.getState();
    renderTopControls(st);
    renderPrevDayBanner(st);
    syncPersistentRocketChat(st);
  }

  function renderAll() {
    var state = Solari.Store.getState();
    renderTopControls(state);
    renderPrevDayBanner(state);

    var main = document.getElementById('main-content');
    if (document.body) document.body.classList.toggle('dash-wide-mode', String(currentView || '').indexOf('dash-') === 0);
    if (!main) return;
    var isFiFullBleed = Boolean(
      currentView === 'agent-workspace' &&
      Solari.Views.Workspace &&
      ((Solari.Views.Workspace.isFiFullBleedActive && Solari.Views.Workspace.isFiFullBleedActive()) ||
       (Solari.Views.Workspace.isFiStandardActive && Solari.Views.Workspace.isFiStandardActive()))
    );
    main.classList.toggle('is-fi-fullbleed', isFiFullBleed);

    var prevThreadBox = document.getElementById('chat-thread-box');
    var prevChatCh = prevThreadBox ? (prevThreadBox.getAttribute('data-channel-key') || '') : '';
    var prevChatCount = prevThreadBox ? Number(prevThreadBox.getAttribute('data-msg-count') || 0) : -1;
    var prevChatScrollTop = prevThreadBox ? prevThreadBox.scrollTop : 0;
    var wasNearBottom = prevThreadBox
      ? ((prevThreadBox.scrollHeight - prevThreadBox.scrollTop - prevThreadBox.clientHeight) < 110)
      : true;

    // Preserve active chat draft & selection during re-render (e.g. cloud sync)
    var activeEl = document.activeElement;
    var savedDraft = null;
    if (activeEl && (activeEl.id === 'chat-msg-input' || activeEl.id === 'chat-thread-input')) {
      savedDraft = {
        id: activeEl.id,
        value: activeEl.value,
        channel: prevChatCh,
        selStart: activeEl.selectionStart,
        selEnd: activeEl.selectionEnd
      };
    }

    // Preserve Operations Hub scroll positions & unsaved form drafts on re-render
    var isSameWsView = (prevRenderedView === 'agent-workspace' && currentView === 'agent-workspace');
    var wsScrollSnap = null;
    var wsDraftSnap = null;
    if (isSameWsView) {
      var paneBodies = main.querySelectorAll('.mc-pane-body');
      var ledgerEl = main.querySelector('[data-ws-ledger-scroll="1"]');
      var arsQEl = main.querySelector('.ars-q-list');
      wsScrollSnap = {
        mainTop: main.scrollTop,
        paneTops: Array.prototype.map.call(paneBodies, function (el) { return el.scrollTop; }),
        ledgerTop: ledgerEl ? ledgerEl.scrollTop : 0,
        arsQueueTop: arsQEl ? arsQEl.scrollTop : null
      };
      if (!global.__solariWsResetDraft) {
        wsDraftSnap = {
          values: {},
          checks: {},
          focusedId: (activeEl && activeEl.id && main.contains(activeEl)) ? activeEl.id : '',
          selStart: (activeEl && typeof activeEl.selectionStart === 'number') ? activeEl.selectionStart : null,
          selEnd: (activeEl && typeof activeEl.selectionEnd === 'number') ? activeEl.selectionEnd : null
        };
        ['ws-inv-job', 'ws-inv-company', 'ws-inv-date', 'ws-inv-qb', 'ws-inv-status', 'ws-inv-notes', 'ws-inv-review-note', 'ws-inv-search', 'ws-biz-search', 'ws-case-num', 'ws-muni', 'ws-status', 'ws-notes', 'ws-fi-job', 'ws-fi-name', 'ws-fi-phone', 'ws-fi-contractor-code', 'ws-fi-address', 'ws-fi-email', 'ws-fi-job-source', 'ws-fi-insp-type', 'ws-fi-sched-channel', 'ws-fi-pref-date', 'ws-fi-backup-date', 'ws-fi-ladder', 'ws-fi-sys-loc', 'ws-fi-gate-code', 'ws-fi-inspector-req', 'ws-fi-permit', 'ws-fi-permit-status', 'ws-fi-disposition', 'ws-fi-confirmation', 'ws-fi-followup-date', 'ws-fi-tpl-select', 'ws-fi-summary-notes', 'ws-fi-notes', 'ws-fi-tag-search', 'ws-fi-cb-search', 'ws-fi-at-explorer-search', 'ws-fi-ledger-search', 'ws-fi-at-embed-url', 'ws-pa-job', 'ws-pa-contractor-code', 'ws-pa-address', 'ws-pa-homeowner', 'ws-pa-job-type', 'ws-pa-bldg-type', 'ws-pa-scope', 'ws-pa-site-url', 'ws-pa-status', 'ws-pa-notes'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) wsDraftSnap.values[id] = el.value;
        });
        ['ws-inv-chk-price', 'ws-inv-chk-email', 'ws-inv-chk-order', 'ws-inv-chk-ext', 'ws-inv-chk-jen', 'ws-inv-chk-review', 'ws-inv-lock-company', 'ws-mc-lock-muni', 'ws-fi-chk-proof', 'ws-fi-chk-calllog', 'ws-fi-chk-extnotes', 'ws-fi-chk-sms'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) wsDraftSnap.checks[id] = Boolean(el.checked);
        });
      }
    }

    if (currentView === 'home') {
      main.innerHTML = Solari.Views.Home.render(state);
    } else if (currentView === 'agent-workspace') {
      main.innerHTML = Solari.Views.Workspace.render(state);
      if (isSameWsView) {
        if (wsDraftSnap) {
          Object.keys(wsDraftSnap.values).forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.value = wsDraftSnap.values[id];
          });
          Object.keys(wsDraftSnap.checks).forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.checked = wsDraftSnap.checks[id];
          });
          if (isFiFullBleed && Solari.Views.Workspace) {
            var rName = ((document.getElementById('ws-fi-name') || {}).value || '').trim();
            var rAddr = ((document.getElementById('ws-fi-address') || {}).value || '').trim();
            var rPref = ((document.getElementById('ws-fi-pref-date') || {}).value || '').trim();
            var rPerm = ((document.getElementById('ws-fi-permit') || {}).value || '').trim();
            var rDisp = ((document.getElementById('ws-fi-disposition') || {}).value || 'Final Scheduled').trim();
            var rSum = ((document.getElementById('ws-fi-summary-notes') || {}).value || '');
            var rUnf = Solari.Views.Workspace.countUnfilledFiPlaceholders ? Solari.Views.Workspace.countUnfilledFiPlaceholders(rSum) : 0;
            var cHo = document.getElementById('ws-fi-tab-ho-chk');
            var cDet = document.getElementById('ws-fi-tab-details-chk');
            var cSum = document.getElementById('ws-fi-tab-summary-chk');
            if (cHo) cHo.classList.toggle('is-done', Boolean(rName && rAddr));
            if (cDet) cDet.classList.toggle('is-done', Boolean((rPref || rPerm) && rDisp));
            if (cSum) cSum.classList.toggle('is-done', Boolean(rSum.trim() && rUnf === 0));
            var pBdg = document.getElementById('ws-fi-placeholder-badge');
            if (pBdg) {
              pBdg.className = 'fi-placeholder-badge ' + (rUnf > 0 ? 'is-unfilled' : 'is-ready');
              pBdg.textContent = rUnf > 0 ? ('⚠ Unfilled placeholders (' + rUnf + ')') : '✓ All fields filled';
            }
            var pBtn = document.getElementById('ws-fi-save-primary-btn');
            if (pBtn) pBtn.textContent = '✓ Save: ' + (rDisp || 'Final Scheduled') + ' & Next';
          }
          if (wsDraftSnap.focusedId) {
            var fEl = document.getElementById(wsDraftSnap.focusedId);
            if (fEl) {
              try { fEl.focus({ preventScroll: true }); } catch (e) { try { fEl.focus(); } catch (e2) {} }
              try {
                if (typeof wsDraftSnap.selStart === 'number' && typeof fEl.setSelectionRange === 'function') {
                  fEl.setSelectionRange(wsDraftSnap.selStart, wsDraftSnap.selEnd);
                }
              } catch (e) {}
            }
          }
        }
        if (wsScrollSnap) {
          main.scrollTop = wsScrollSnap.mainTop;
          var nextPanes = main.querySelectorAll('.mc-pane-body');
          wsScrollSnap.paneTops.forEach(function (topVal, idx) {
            if (nextPanes[idx]) nextPanes[idx].scrollTop = topVal;
          });
          var nextLedger = main.querySelector('[data-ws-ledger-scroll="1"]');
          if (nextLedger) nextLedger.scrollTop = wsScrollSnap.ledgerTop;
          if (wsScrollSnap.arsQueueTop !== null && wsScrollSnap.arsQueueTop !== undefined) {
            var savedArsTop = wsScrollSnap.arsQueueTop;
            var nextArsQ = main.querySelector('.ars-q-list');
            if (nextArsQ) nextArsQ.scrollTop = savedArsTop;
            if (typeof global.requestAnimationFrame === 'function') {
              global.requestAnimationFrame(function () {
                var rafArsQ = main.querySelector('.ars-q-list');
                if (rafArsQ) rafArsQ.scrollTop = savedArsTop;
              });
            }
          }
        }
      }
    } else if (currentView === 'client-reporting' && Solari.Views.Reporting) {
      main.innerHTML = Solari.Views.Reporting.render(state);
    } else if (currentView === 'client-tools' && Solari.Views.ClientTools) {
      main.innerHTML = Solari.Views.ClientTools.render(state);
    } else if (currentView === 'client-resources' && Solari.Views.ClientTools && Solari.Views.ClientTools.renderWorkflowResourcesView) {
      main.innerHTML = Solari.Views.ClientTools.renderWorkflowResourcesView(state);
    } else if (currentView === 'wfm-timeclock') {
      main.innerHTML = Solari.Views.WFM.renderTimeclock(state);
    } else if (currentView === 'wfm-schedules') {
      main.innerHTML = Solari.Views.WFM.renderSchedules(state);
    } else if (currentView === 'wfm-timesheets') {
      main.innerHTML = Solari.Views.WFM.renderTimesheets(state);
    } else if (currentView === 'approval-timesheets' && Solari.Views.Approvals) {
      main.innerHTML = Solari.Views.Approvals.renderTimesheetBillables(state);
    } else if (currentView === 'approval-leave' && Solari.Views.Approvals) {
      main.innerHTML = Solari.Views.Approvals.renderLeaveAbsence(state);
    } else if (currentView === 'approval-disputes' && Solari.Views.Approvals) {
      main.innerHTML = Solari.Views.Approvals.renderDisputesCorrections(state);
    } else if (currentView === 'dash-headcount' && Solari.Views.Dashboards) {
      main.innerHTML = Solari.Views.Dashboards.renderHeadcount(state);
    } else if (currentView === 'dash-absenteeism' && Solari.Views.Dashboards) {
      main.innerHTML = Solari.Views.Dashboards.renderAbsenteeism(state);
    } else if (currentView === 'emp-directory') {
      main.innerHTML = Solari.Views.Employees.renderDirectory(state);
    } else if (currentView === 'emp-add') {
      main.innerHTML = Solari.Views.Employees.renderAddEmployee(state);
    } else if (currentView === 'emp-recruitment') {
      main.innerHTML = Solari.Views.Employees.renderRecruitment(state);
    } else if (currentView === 'emp-payroll' && Solari.Views.Payroll) {
      main.innerHTML = Solari.Views.Payroll.render(state);
    } else if (currentView === 'emp-chat') {
      var existingRcSlot = document.getElementById('rc-embed-slot');
      var existingRcFrame = document.getElementById('rc-iframe-frame');
      var desiredRcKey = (Solari.Views.Employees && Solari.Views.Employees.getRocketChatRenderKey)
        ? Solari.Views.Employees.getRocketChatRenderKey(state)
        : '';
      if (existingRcSlot && existingRcFrame && prevRenderedView === 'emp-chat' && desiredRcKey && existingRcFrame.getAttribute('data-rc-key') === desiredRcKey) {
        prevRenderedView = currentView;
        updateLiveTicks();
        syncPersistentRocketChat(state);
        return;
      }
      main.innerHTML = Solari.Views.Employees.renderTeamChat(state);
    } else if (currentView === 'client-profiles') {
      main.innerHTML = Solari.Views.Clients.renderClientProfiles(state);
    } else if (currentView === 'crm-pipeline') {
      main.innerHTML = Solari.Views.Clients.renderPipelineCrm(state);
    } else if (currentView === 'client-billables') {
      main.innerHTML = Solari.Views.Clients.renderBillables(state);
    } else if (currentView === 'client-workorders') {
      main.innerHTML = Solari.Views.Clients.renderWorkorders(state);
    } else if (currentView === 'finance-opex' && Solari.Views.OpEx) {
      main.innerHTML = Solari.Views.OpEx.render(state);
    } else if (currentView === 'access') {
      main.innerHTML = Solari.Views.Admin.renderAccessManagement(state);
    } else if (currentView === 'system-control' && Solari.Views.Admin && Solari.Views.Admin.renderSystemControlBox) {
      main.innerHTML = Solari.Views.Admin.renderSystemControlBox(state);
    } else if (currentView === 'notifications') {
      main.innerHTML = Solari.Views.Admin.renderNotifications(state);
    } else if (extraViews[currentView]) {
      main.innerHTML = extraViews[currentView](state);
    }

    if (currentView === 'emp-chat') {
      var nextBox = document.getElementById('chat-thread-box');
      var nextCh = nextBox ? (nextBox.getAttribute('data-channel-key') || '') : '';
      var nextCount = nextBox ? Number(nextBox.getAttribute('data-msg-count') || 0) : 0;
      if (savedDraft && prevRenderedView === 'emp-chat' && nextCh === savedDraft.channel) {
        var restEl = document.getElementById(savedDraft.id);
        if (restEl) {
          restEl.value = savedDraft.value;
          restEl.focus();
          try {
            if (typeof savedDraft.selStart === 'number') {
              restEl.setSelectionRange(savedDraft.selStart, savedDraft.selEnd);
            }
          } catch (e) {}
        }
      }
      var shouldScrollBottom = prevRenderedView !== 'emp-chat' || nextCh !== prevChatCh || nextCount > prevChatCount || wasNearBottom;
      if (shouldScrollBottom) {
        scrollChatToBottom(nextCount > prevChatCount);
      } else if (nextBox) {
        nextBox.scrollTop = prevChatScrollTop;
      }
    }
    prevRenderedView = currentView;
    updateLiveTicks();
    syncPersistentRocketChat(state);
  }

  function updateLiveTicks() {
    var state = Solari.Store.getState();
    var tz = state.selectedTimezone;
    var now = Solari.Time.now();
    var emp = Solari.Store.getActiveEmployee();

    var topClock = document.getElementById('topbar-clock');
    if (topClock) topClock.textContent = Solari.Time.formatTimeInZone(now, tz, true);

    if (currentView === 'home' && Solari.Views.Home) {
      Solari.Views.Home.updateTicks();
    }

    var liveClock = document.querySelector('[data-live-clock]');
    if (liveClock) liveClock.textContent = Solari.Time.formatTimeInZone(now, tz, true);
    var liveDate = document.querySelector('[data-live-date]');
    if (liveDate) liveDate.textContent = Solari.Time.formatDateInZone(now, tz) + ' · ' + tz;

    var openShift = Solari.Store.getOpenShift(emp.id);
    var tcWidgetTick = document.getElementById('topbar-timeclock-widget');
    var tcStatusTick = document.getElementById('topbar-tc-status');
    var tcBreakTimer = document.getElementById('topbar-tc-break-timer');
    if (openShift) {
      var m = Solari.Time.getShiftMetrics(openShift, now);
      var tcTimer = document.getElementById('topbar-tc-timer');
      if (tcTimer) tcTimer.textContent = Solari.Time.formatDuration(now - openShift.clockInMs, true);
      var tickOver = (m.activeBreak && !m.activeBreak.isCoaching && Solari.Time.getBreakOvertimeInfo)
        ? Solari.Time.getBreakOvertimeInfo(m.activeBreak, now)
        : null;
      var isTickOver = Boolean(tickOver && tickOver.isOver);
      if (tcWidgetTick) tcWidgetTick.classList.toggle('overbreak', isTickOver);
      if (tcStatusTick && m.activeBreak && !m.activeBreak.isCoaching && isTickOver) {
        tcStatusTick.className = 'status-pill status-late status-overbreak';
        tcStatusTick.textContent = tickOver.label + ' · ' + m.activeBreak.name;
      }
      if (tcBreakTimer) {
        if (m.activeBreak && !m.activeBreak.isCoaching) {
          var brkMs = Math.max(0, now - m.activeBreak.startMs);
          var expMin = (tickOver && tickOver.expectedMinutes) || Number(m.activeBreak.expectedMinutes) || 0;
          tcBreakTimer.hidden = false;
          tcBreakTimer.textContent = '⏱ ' + Solari.Time.formatDuration(brkMs, true) + (expMin ? (' / ' + expMin + 'm') : '');
          tcBreakTimer.classList.toggle('overtime', isTickOver || (expMin > 0 && brkMs > expMin * 60000));
        } else {
          tcBreakTimer.hidden = true;
        }
      }
      var netEl = document.querySelector('[data-live-session-net]');
      var billEl = document.querySelector('[data-live-session-billable]');
      var brkEl = document.querySelector('[data-live-session-break]');
      var revEl = document.querySelector('[data-live-session-rev]');
      if (netEl) netEl.textContent = Solari.Time.formatDuration(m.netWorkedMs, true);
      if (billEl) billEl.textContent = Solari.Time.formatDuration(m.billableMs, true);
      if (brkEl) brkEl.textContent = Solari.Time.formatDuration(m.totalBreakMs, true);
      if (revEl) revEl.textContent = '$' + m.revenue.toFixed(2);

      var brkTimer = document.querySelector('[data-live-break-timer]');
      if (brkTimer && m.activeBreak) {
        brkTimer.textContent = Solari.Time.formatDuration(now - m.activeBreak.startMs, true);
      }
    }

    var todayNetEl = document.querySelector('[data-live-today-net]');
    if (todayNetEl) {
      var todayKey = Solari.Time.getDateKeyInZone(now, tz);
      var todayShifts = state.shifts.filter(function (sh) {
        return sh.employeeId === emp.id && Solari.Time.getDateKeyInZone(sh.clockInMs, tz) === todayKey;
      });
      var sum = Solari.Time.summarizeShifts(todayShifts, now);
      todayNetEl.textContent = Solari.Time.formatDuration(sum.netWorkedMs, false);
    }

    document.querySelectorAll('[data-tc-live-elapsed]').forEach(function (el) {
      var empId = el.getAttribute('data-tc-live-elapsed');
      if (!empId) return;
      var osh = Solari.Store.getOpenShift(empId);
      el.textContent = osh ? Solari.Time.formatDuration(now - osh.clockInMs, false) : '—';
      var liveBrk = osh && osh.breaks ? osh.breaks.find(function (b) { return !b.endMs; }) : null;
      var liveOver = (liveBrk && !liveBrk.isCoaching && Solari.Time.getBreakOvertimeInfo)
        ? Solari.Time.getBreakOvertimeInfo(liveBrk, now)
        : null;
      var isLiveOver = Boolean(liveOver && liveOver.isOver);
      var rowEl = document.querySelector('[data-tc-live-row="' + empId + '"]');
      if (rowEl) rowEl.classList.toggle('row-overbreak', isLiveOver);
      var stEl = document.querySelector('[data-tc-live-status="' + empId + '"]');
      if (stEl && osh && liveBrk && isLiveOver) {
        stEl.innerHTML = '<span class="status-pill status-late status-overbreak"><span class="dot"></span>' + esc(liveOver.label + ' · ' + liveBrk.name + ' (+' + Solari.Time.formatDuration(liveOver.overMs, false) + ')') + '</span>';
      }
    });
  }

  Solari.UI = {
    getView: getView,
    setView: setView,
    toggleSidebarManual: function () {
      if (isOpsWorkflowOpenNow()) {
        opsManualExpandOverride = !opsManualExpandOverride;
        renderTopControls(Solari.Store.getState());
      } else {
        Solari.Store.toggleSidebarCollapsed();
      }
    },
    isViewAllowed: isViewAllowed,
    isCriticalSentinelBannerAlert: isCriticalSentinelBannerAlert,
    syncRouteFromHash: syncRouteFromHash,
    registerView: registerView,
    renderAll: renderAll,
    updateLiveTicks: updateLiveTicks,
    isNotificationsEnabled: isNotificationsEnabled,
    setNotificationsEnabled: setNotificationsEnabled,
    showMentionFloat: showMentionFloat,
    dismissMentionFloat: dismissMentionFloat,
    scrollChatToBottom: scrollChatToBottom,
    refreshTopAndAlerts: refreshTopAndAlerts,
    notifyDesktop: notifyDesktop,
    getDesktopNotificationPermission: getDesktopNotificationPermission,
    requestDesktopNotificationPermission: requestDesktopNotificationPermission,
    isStandalonePwa: isStandalonePwa,
    buildChatPopoutUrl: buildChatPopoutUrl,
    openChatPopoutWindow: openChatPopoutWindow,
    openChatFloatingWindow: openChatFloatingWindow,
    openRocketChatPopup: openRocketChatPopup,
    closeRocketChatPopup: closeRocketChatPopup,
    toggleRocketChatPopup: toggleRocketChatPopup,
    getRocketChatLiveUnread: function () { return rcLiveUnread; },
    handleRocketChatPostMessage: handleRocketChatPostMessage,
    canInstallDesktopChat: canInstallDesktopChat,
    installDesktopChatApp: installDesktopChatApp,
    openModal: openModal,
    closeModal: closeModal,
    isModalBlocking: isModalBlocking,
    showToast: showToast,
    setAccessTab: function (t) { Solari.Views.Admin.setAccessTab(t); renderAll(); },
    setAccessSearch: function (q) { Solari.Views.Admin.setAccessSearch(q); renderAll(); },
    setShowRevoked: function (v) { Solari.Views.Admin.setShowRevoked(v); renderAll(); },
    selectAccessUser: function (id) { Solari.Views.Admin.selectAccessUser(id); renderAll(); }
  };
})(window);
