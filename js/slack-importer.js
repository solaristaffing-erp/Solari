(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var SLACK_EMOJI_MAP = {
    '+1': '👍',
    thumbsup: '👍',
    '-1': '👎',
    thumbsdown: '👎',
    tada: '🎉',
    heart: '❤️',
    fire: '🔥',
    rocket: '🚀',
    eyes: '👀',
    white_check_mark: '✅',
    heavy_check_mark: '✔️',
    raised_hands: '🙌',
    clap: '👏',
    joy: '😂',
    smile: '😄',
    slightly_smiling_face: '🙂',
    bulb: '💡',
    coffee: '☕',
    warning: '⚠️',
    sparkles: '✨',
    memo: '📝',
    pushpin: '📌',
    wave: '👋',
    100: '💯',
    pray: '🙏',
    thinking_face: '🤔',
    mega: '📣',
    calendar: '📅',
    shield: '🛡️'
  };

  function mapSlackEmoji(name) {
    var clean = String(name || '').replace(/::skin-tone-\d+/, '').replace(/^:|:$/g, '').toLowerCase();
    return SLACK_EMOJI_MAP[clean] || (':' + clean + ':');
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Modal session state (in-memory only — token is NEVER persisted to localStorage or KV)
  var modalState = {
    step: 'connect', // 'connect' | 'select' | 'result'
    token: '',
    loading: false,
    error: '',
    isDemoMode: false,
    workspace: null, // { id, name, url, botUser }
    channels: [],    // [{ id, name, isPrivate, isDm, numMembers, topic, purpose, dmPeerSlackId }]
    users: [],       // [{ id, name, realName, displayName, email }]
    selectedChannelIds: {},
    channelFilter: '',
    limitPerChannel: 100,
    includeThreads: true,
    includePins: true,
    dateRangeDays: '30',
    lastResult: null,
    demoPayload: null
  };

  function buildDemoSlackData() {
    var state = Solari.Store.getState();
    var emps = state.employees || [];
    var emp1 = emps[0] || { id: 'emp-admin', name: 'JP Zapanta', email: 'jp@solaristaffing.com' };
    var emp2 = emps[1] || { id: 'emp-maya', name: 'Abigail Rodrigo', email: 'abigail@solaristaffing.com' };
    var emp3 = emps[2] || { id: 'emp-lead', name: 'Marco Reyes', email: 'marco@solaristaffing.com' };
    var now = Date.now();
    var hr = 3600000;

    var users = [
      { id: 'U_SLK_01', name: 'jp', realName: emp1.name, displayName: emp1.name, email: emp1.email || '' },
      { id: 'U_SLK_02', name: 'abigail', realName: emp2.name, displayName: emp2.name, email: emp2.email || '' },
      { id: 'U_SLK_03', name: 'marco', realName: emp3.name, displayName: emp3.name, email: emp3.email || '' },
      { id: 'U_SLK_04', name: 'claire.ops', realName: 'Claire Mendoza', displayName: 'Claire Mendoza', email: 'claire.ops@solaristaffing.com' }
    ];

    var channels = [
      {
        id: 'C_SLK_IPERMIT',
        name: 'ipermit-ops',
        isPrivate: false,
        isDm: false,
        numMembers: 14,
        topic: 'Daily iPermit queues, Final Inspection handoffs & SLA alerts',
        purpose: 'Operational coordination for iPermit specialists and QA leads'
      },
      {
        id: 'C_SLK_QATRIAGE',
        name: 'qa-triage',
        isPrivate: false,
        isDm: false,
        numMembers: 8,
        topic: 'Solari QA Sandbox test notes & bug tracking',
        purpose: 'QA verification runs, regression findings, and sign-offs'
      },
      {
        id: 'G_SLK_LEADS',
        name: 'shift-leads',
        isPrivate: true,
        isDm: false,
        numMembers: 5,
        topic: 'Private supervisor & operations leadership channel',
        purpose: 'Coverage swaps, escalations, and staffing headcount'
      }
    ];

    var messages = [
      {
        slackChannelId: 'C_SLK_IPERMIT',
        slackTs: '1764800001.000100',
        slackUserId: 'U_SLK_01',
        text: 'Morning team! **iPermit Final Inspection** SLA target is 98% today. Please pin any municipality portal outages here.',
        at: now - 5 * hr,
        isPinned: true,
        reactions: [
          { emoji: '🚀', count: 2, userIds: ['U_SLK_02', 'U_SLK_03'] },
          { emoji: '✅', count: 1, userIds: ['U_SLK_04'] }
        ]
      },
      {
        slackChannelId: 'C_SLK_IPERMIT',
        slackTs: '1764800120.000200',
        slackUserId: 'U_SLK_02',
        text: 'Miami-Dade portal is back online after brief maintenance. Cleared `14` pending permit applications in the morning batch.',
        at: now - 4 * hr,
        isPinned: false,
        reactions: [{ emoji: '🔥', count: 2, userIds: ['U_SLK_01', 'U_SLK_04'] }]
      },
      {
        slackChannelId: 'C_SLK_IPERMIT',
        slackTs: '1764800250.000300',
        threadTs: '1764800120.000200',
        slackUserId: 'U_SLK_04',
        text: 'Awesome turnaround @' + emp2.name + '! Moving the next 8 FI02 inspections into your queue now.',
        at: now - 3.7 * hr,
        isPinned: false,
        reactions: [{ emoji: '🙌', count: 1, userIds: ['U_SLK_02'] }]
      },
      {
        slackChannelId: 'C_SLK_IPERMIT',
        slackTs: '1764800360.000400',
        threadTs: '1764800120.000200',
        slackUserId: 'U_SLK_02',
        text: 'Copy that — picking up FI-2041 through FI-2048 right after my 15-min break.',
        at: now - 3.5 * hr,
        isPinned: false,
        reactions: []
      },
      {
        slackChannelId: 'C_SLK_QATRIAGE',
        slackTs: '1764801000.000100',
        slackUserId: 'U_SLK_03',
        text: 'Completed full QA smoke test on `qa.solaristaffing.net` — Timeclock, Schedules, and FI02 Simulator all green. Ready to verify Slack API chat migration!',
        at: now - 2.2 * hr,
        isPinned: true,
        reactions: [{ emoji: '🎉', count: 3, userIds: ['U_SLK_01', 'U_SLK_02', 'U_SLK_04'] }]
      },
      {
        slackChannelId: 'C_SLK_QATRIAGE',
        slackTs: '1764801180.000200',
        threadTs: '1764801000.000100',
        slackUserId: 'U_SLK_01',
        text: 'Let us confirm re-running the Slack import skips duplicate `slackTs` messages cleanly.',
        at: now - 1.9 * hr,
        isPinned: false,
        reactions: [{ emoji: '👍', count: 1, userIds: ['U_SLK_03'] }]
      },
      {
        slackChannelId: 'G_SLK_LEADS',
        slackTs: '1764802000.000100',
        slackUserId: 'U_SLK_01',
        text: 'Reminder for shift leads: approve pending coverage swaps before the 5th/20th payroll cutoff.',
        at: now - 1.2 * hr,
        isPinned: true,
        reactions: [{ emoji: '👍', count: 2, userIds: ['U_SLK_03', 'U_SLK_04'] }]
      }
    ];

    return {
      workspace: {
        id: 'T_SOLARI_DEMO',
        name: 'Solari Staffing (Slack QA Demo)',
        url: 'https://solaristaffing.slack.com/',
        botUser: 'solari-importer-bot'
      },
      users: users,
      channels: channels,
      messages: messages
    };
  }

  function resetModalState() {
    modalState.step = 'connect';
    modalState.loading = false;
    modalState.error = '';
    modalState.isDemoMode = false;
    modalState.workspace = null;
    modalState.channels = [];
    modalState.users = [];
    modalState.selectedChannelIds = {};
    modalState.channelFilter = '';
    modalState.lastResult = null;
    modalState.demoPayload = null;
  }

  function renderModalContent() {
    var state = Solari.Store.getState();
    var history = (state.slackImportHistory || []).slice(0, 4);
    var employees = state.employees || [];

    if (modalState.step === 'connect') {
      var histHtml = history.length
        ? '<div class="slack-history-box">' +
            '<div class="field-label" style="margin-bottom:6px;">Recent Slack Imports</div>' +
            history.map(function (h) {
              return '<div class="slack-history-row">' +
                '<div><strong>' + esc(h.workspaceName) + '</strong> <span class="muted">· ' + h.messagesImported + ' msgs, ' + h.channelsAdded + ' new channels</span></div>' +
                '<span class="muted tabular">' + esc(Solari.Time.formatTimeInZone(h.importedAt, state.selectedTimezone, false)) + '</span>' +
              '</div>';
            }).join('') +
          '</div>'
        : '';

      return '' +
        '<div class="slack-modal-wrap">' +
          '<div class="slack-banner">' +
            '<div class="slack-banner-icon">⚡</div>' +
            '<div>' +
              '<strong>Migrate Slack History via Slack Web API</strong>' +
              '<div class="muted" style="font-size:12px; margin-top:2px;">Connect a Slack Bot or User OAuth Token to preview channels, match Solari employees, and import messages, threads, reactions, and pins.</div>' +
            '</div>' +
          '</div>' +

          (modalState.error ? '<div class="slack-error-box">' + esc(modalState.error) + '</div>' : '') +

          '<form id="form-slack-connect" class="form-stack">' +
            '<div class="form-group">' +
              '<label class="form-label" for="slack-token-input">Slack OAuth Token (<code>xoxb-...</code> or <code>xoxp-...</code>)</label>' +
              '<input id="slack-token-input" class="input tabular" type="password" placeholder="xoxb-1234567890-..." value="' + esc(modalState.token) + '" autocomplete="off" />' +
              '<div class="field-hint">Your token is sent securely to the Solari QA server proxy for this import session only and is never saved in storage or KV.</div>' +
            '</div>' +

            '<details class="slack-scopes-details">' +
              '<summary>Required Slack App Bot Token Scopes</summary>' +
              '<div class="slack-scopes-body">' +
                '<p>Create an internal app at <strong>api.slack.com/apps</strong> → <em>OAuth &amp; Permissions</em> and add:</p>' +
                '<div class="slack-scope-chips">' +
                  '<code>channels:read</code><code>channels:history</code><code>groups:read</code><code>groups:history</code>' +
                  '<code>im:read</code><code>im:history</code><code>users:read</code><code>users:read.email</code>' +
                  '<code>reactions:read</code><code>pins:read</code>' +
                '</div>' +
                '<p style="margin-top:6px;">Install the app to your workspace, invite the bot to any private channels you want to import (<code>/invite @YourBot</code>), and paste the Bot User OAuth Token above.</p>' +
              '</div>' +
            '</details>' +

            '<div class="slack-connect-actions">' +
              '<button type="submit" class="btn btn-primary" ' + (modalState.loading ? 'disabled' : '') + '>' +
                (modalState.loading ? 'Connecting to Slack API...' : 'Connect & Fetch Channels') +
              '</button>' +
              '<button type="button" class="btn btn-secondary" data-action="slack-load-demo" ' + (modalState.loading ? 'disabled' : '') + '>' +
                'Preview QA Demo Import' +
              '</button>' +
            '</div>' +
          '</form>' +
          histHtml +
        '</div>';
    }

    if (modalState.step === 'select') {
      var filterQ = (modalState.channelFilter || '').trim().toLowerCase();
      var visibleChannels = (modalState.channels || []).filter(function (c) {
        if (!filterQ) return true;
        return String(c.name || '').toLowerCase().indexOf(filterQ) !== -1 ||
          String(c.topic || '').toLowerCase().indexOf(filterQ) !== -1;
      });

      var selectedCount = Object.keys(modalState.selectedChannelIds).filter(function (k) {
        return modalState.selectedChannelIds[k];
      }).length;

      var matchedUsersCount = (modalState.users || []).filter(function (su) {
        var mail = String(su.email || '').trim().toLowerCase();
        var nm = String(su.realName || su.displayName || su.name || '').trim().toLowerCase();
        return employees.some(function (e) {
          return (mail && String(e.email || '').trim().toLowerCase() === mail) ||
            (nm && String(e.name || '').trim().toLowerCase() === nm);
        });
      }).length;

      var channelRows = visibleChannels.map(function (c) {
        var checked = Boolean(modalState.selectedChannelIds[c.id]);
        var badge = c.isDm
          ? '<span class="slack-type-tag dm">DM</span>'
          : (c.isPrivate ? '<span class="slack-type-tag priv">🔒 Private</span>' : '<span class="slack-type-tag pub"># Public</span>');
        return '<label class="slack-channel-pick' + (checked ? ' selected' : '') + '">' +
          '<input type="checkbox" class="slack-ch-chk" data-ch-id="' + esc(c.id) + '" ' + (checked ? 'checked' : '') + ' />' +
          '<div class="slack-ch-info">' +
            '<div class="slack-ch-title"><strong>' + esc(c.isDm ? c.name : ('#' + c.name)) + '</strong> ' + badge + '</div>' +
            '<div class="slack-ch-desc">' + esc(c.topic || c.purpose || (c.numMembers ? (c.numMembers + ' members') : 'Slack conversation')) + '</div>' +
          '</div>' +
        '</label>';
      }).join('');

      return '' +
        '<div class="slack-modal-wrap">' +
          '<div class="slack-ws-summary">' +
            '<div>' +
              '<div class="slack-ws-name">' + esc(modalState.workspace && modalState.workspace.name || 'Slack Workspace') +
                (modalState.isDemoMode ? ' <span class="status-pill status-pending" style="font-size:10px; padding:1px 6px;">QA DEMO</span>' : '') +
              '</div>' +
              '<div class="muted" style="font-size:12px;">' +
                modalState.channels.length + ' channels discovered · ' +
                modalState.users.length + ' Slack users (' + matchedUsersCount + ' matched to Solari Employees)' +
              '</div>' +
            '</div>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="slack-back-connect">← Change Token</button>' +
          '</div>' +

          (modalState.error ? '<div class="slack-error-box">' + esc(modalState.error) + '</div>' : '') +

          '<div class="slack-select-toolbar">' +
            '<input id="slack-ch-filter" class="input" type="text" placeholder="Filter channels..." value="' + esc(modalState.channelFilter) + '" />' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="slack-select-all">Select All</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-action="slack-select-none">Clear</button>' +
          '</div>' +

          '<div class="slack-channel-list">' +
            (channelRows || '<div class="empty-state" style="padding:18px;">No Slack channels matched your filter.</div>') +
          '</div>' +

          '<div class="slack-options-grid">' +
            '<label class="form-group">' +
              '<span class="form-label">Messages / Channel</span>' +
              '<select id="slack-opt-limit" class="select">' +
                [50, 100, 250, 500].map(function (n) {
                  return '<option value="' + n + '"' + (Number(modalState.limitPerChannel) === n ? ' selected' : '') + '>Up to ' + n + '</option>';
                }).join('') +
              '</select>' +
            '</label>' +
            '<label class="form-group">' +
              '<span class="form-label">History Window</span>' +
              '<select id="slack-opt-days" class="select">' +
                '<option value="7"' + (modalState.dateRangeDays === '7' ? ' selected' : '') + '>Last 7 days</option>' +
                '<option value="30"' + (modalState.dateRangeDays === '30' ? ' selected' : '') + '>Last 30 days</option>' +
                '<option value="90"' + (modalState.dateRangeDays === '90' ? ' selected' : '') + '>Last 90 days</option>' +
                '<option value="all"' + (modalState.dateRangeDays === 'all' ? ' selected' : '') + '>All available history</option>' +
              '</select>' +
            '</label>' +
          '</div>' +

          '<div class="slack-check-opts">' +
            '<label><input type="checkbox" id="slack-opt-threads" ' + (modalState.includeThreads ? 'checked' : '') + ' /> Import threaded replies</label>' +
            '<label><input type="checkbox" id="slack-opt-pins" ' + (modalState.includePins ? 'checked' : '') + ' /> Import reactions &amp; pinned status</label>' +
          '</div>' +

          '<div class="slack-connect-actions" style="justify-content:flex-end;">' +
            '<button type="button" class="btn btn-ghost" data-action="slack-close-modal">Cancel</button>' +
            '<button type="button" class="btn btn-primary" data-action="slack-run-import" ' + (modalState.loading || selectedCount === 0 ? 'disabled' : '') + '>' +
              (modalState.loading ? 'Importing from Slack...' : ('Import ' + selectedCount + ' Channel' + (selectedCount === 1 ? '' : 's'))) +
            '</button>' +
          '</div>' +
        '</div>';
    }

    // Result step
    var res = modalState.lastResult || {};
    return '' +
      '<div class="slack-modal-wrap">' +
        '<div class="slack-result-hero">' +
          '<div class="slack-result-check">✓</div>' +
          '<h3>Slack Migration Complete</h3>' +
          '<p class="muted" style="margin:4px 0 0;">Imported from <strong>' + esc(res.workspaceName || 'Slack') + '</strong> into Solari QA Team Chat.</p>' +
        '</div>' +
        '<div class="slack-stats-grid">' +
          '<div class="slack-stat-box"><div class="slack-stat-num tabular">' + (res.messagesImported || 0) + '</div><div class="slack-stat-lbl">Messages Imported</div></div>' +
          '<div class="slack-stat-box"><div class="slack-stat-num tabular">' + ((res.channelsAdded || 0) + (res.channelsUpdated || 0)) + '</div><div class="slack-stat-lbl">Channels Synced</div></div>' +
          '<div class="slack-stat-box"><div class="slack-stat-num tabular">' + (res.threadsLinked || 0) + '</div><div class="slack-stat-lbl">Thread Replies</div></div>' +
          '<div class="slack-stat-box"><div class="slack-stat-num tabular">' + (res.messagesSkipped || 0) + '</div><div class="slack-stat-lbl">Duplicates Skipped</div></div>' +
        '</div>' +
        '<div class="slack-result-note">' +
          'Matched <strong>' + (res.usersMatched || 0) + '</strong> Slack users to Solari employee profiles and imported <strong>' + (res.reactionsImported || 0) + '</strong> reactions. Re-running an import is safe and deduplicated automatically.' +
        '</div>' +
        '<div class="slack-connect-actions" style="justify-content:flex-end;">' +
          '<button type="button" class="btn btn-secondary" data-action="slack-back-select">Import More Channels</button>' +
          '<button type="button" class="btn btn-primary" data-action="slack-finish-open">Open Team Chat</button>' +
        '</div>' +
      '</div>';
  }

  function refreshModal() {
    var body = document.getElementById('modal-body');
    var backdrop = document.getElementById('modal-backdrop');
    if (body && backdrop && !backdrop.hidden) {
      body.innerHTML = renderModalContent();
      bindModalInputs();
    }
  }

  function bindModalInputs() {
    var connectForm = document.getElementById('form-slack-connect');
    if (connectForm) {
      connectForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var inp = document.getElementById('slack-token-input');
        modalState.token = inp ? inp.value.trim() : '';
        connectToSlackApi();
      });
    }
    var filterInput = document.getElementById('slack-ch-filter');
    if (filterInput) {
      filterInput.addEventListener('input', function (e) {
        modalState.channelFilter = e.target.value;
        var pos = e.target.selectionStart || e.target.value.length;
        refreshModal();
        var next = document.getElementById('slack-ch-filter');
        if (next) {
          next.focus();
          if (next.setSelectionRange) next.setSelectionRange(pos, pos);
        }
      });
    }
    document.querySelectorAll('.slack-ch-chk').forEach(function (chk) {
      chk.addEventListener('change', function (e) {
        var cid = e.target.dataset.chId;
        if (cid) {
          modalState.selectedChannelIds[cid] = Boolean(e.target.checked);
          refreshModal();
        }
      });
    });
    var limSel = document.getElementById('slack-opt-limit');
    if (limSel) limSel.addEventListener('change', function (e) { modalState.limitPerChannel = Number(e.target.value) || 100; });
    var daySel = document.getElementById('slack-opt-days');
    if (daySel) daySel.addEventListener('change', function (e) { modalState.dateRangeDays = e.target.value; });
    var thChk = document.getElementById('slack-opt-threads');
    if (thChk) thChk.addEventListener('change', function (e) { modalState.includeThreads = Boolean(e.target.checked); });
    var pinChk = document.getElementById('slack-opt-pins');
    if (pinChk) pinChk.addEventListener('change', function (e) { modalState.includePins = Boolean(e.target.checked); });
  }

  function openModal() {
    resetModalState();
    Solari.UI.openModal('Import Slack Chats (Slack Web API)', renderModalContent());
    bindModalInputs();
  }

  function connectToSlackApi() {
    var tok = String(modalState.token || '').trim();
    if (!tok || (tok.indexOf('xoxb-') !== 0 && tok.indexOf('xoxp-') !== 0)) {
      modalState.error = 'Please enter a valid Slack OAuth token starting with xoxb- (Bot Token) or xoxp- (User Token).';
      refreshModal();
      return;
    }
    modalState.error = '';
    modalState.loading = true;
    modalState.isDemoMode = false;
    refreshModal();

    Solari.Store.callBackendApi('/api/slack/test', 'POST', { token: tok })
      .then(function (data) {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || 'Could not authenticate with Slack API.');
        }
        modalState.workspace = data.workspace || { id: '', name: 'Slack Workspace' };
        modalState.channels = Array.isArray(data.channels) ? data.channels : [];
        modalState.users = Array.isArray(data.users) ? data.users : [];
        modalState.selectedChannelIds = {};
        modalState.channels.slice(0, 10).forEach(function (c) {
          if (c && c.id) modalState.selectedChannelIds[c.id] = true;
        });
        modalState.step = 'select';
        modalState.loading = false;
        refreshModal();
      })
      .catch(function (err) {
        modalState.loading = false;
        modalState.error = (err && err.message) || 'Failed to connect to Slack API proxy. Make sure the Solari QA server or Worker is running.';
        refreshModal();
      });
  }

  function loadDemoPreview() {
    var demo = buildDemoSlackData();
    modalState.isDemoMode = true;
    modalState.demoPayload = demo;
    modalState.workspace = demo.workspace;
    modalState.channels = demo.channels;
    modalState.users = demo.users;
    modalState.selectedChannelIds = {};
    demo.channels.forEach(function (c) { modalState.selectedChannelIds[c.id] = true; });
    modalState.error = '';
    modalState.step = 'select';
    refreshModal();
  }

  function runImport() {
    var chosenIds = Object.keys(modalState.selectedChannelIds).filter(function (k) {
      return modalState.selectedChannelIds[k];
    });
    if (!chosenIds.length) {
      modalState.error = 'Select at least one Slack channel to import.';
      refreshModal();
      return;
    }

    if (modalState.isDemoMode && modalState.demoPayload) {
      var demo = modalState.demoPayload;
      var chosenSet = {};
      chosenIds.forEach(function (id) { chosenSet[id] = true; });
      var filteredChannels = demo.channels.filter(function (c) { return chosenSet[c.id]; });
      var filteredMessages = demo.messages.filter(function (m) {
        if (!chosenSet[m.slackChannelId]) return false;
        if (!modalState.includeThreads && m.threadTs && m.threadTs !== m.slackTs) return false;
        return true;
      }).map(function (m) {
        return {
          slackChannelId: m.slackChannelId,
          slackTs: m.slackTs,
          threadTs: m.threadTs || '',
          slackUserId: m.slackUserId,
          text: m.text,
          at: m.at,
          isPinned: modalState.includePins ? Boolean(m.isPinned) : false,
          reactions: modalState.includePins ? (m.reactions || []) : []
        };
      });
      var result = Solari.Store.importSlackData({
        workspaceName: demo.workspace.name,
        workspaceId: demo.workspace.id,
        users: demo.users,
        channels: filteredChannels,
        messages: filteredMessages
      });
      modalState.lastResult = result;
      modalState.step = 'result';
      if (filteredChannels[0] && Solari.Views && Solari.Views.Employees) {
        Solari.Views.Employees.selectChatChannel(filteredChannels[0].name);
      }
      refreshModal();
      Solari.UI.showToast('Imported ' + result.messagesImported + ' Slack messages into Solari QA Team Chat.');
      return;
    }

    modalState.loading = true;
    modalState.error = '';
    refreshModal();

    var oldestTs = '';
    if (modalState.dateRangeDays !== 'all') {
      var days = Number(modalState.dateRangeDays) || 30;
      oldestTs = String(Math.floor((Date.now() - days * 86400000) / 1000));
    }

    Solari.Store.callBackendApi('/api/slack/import', 'POST', {
      token: modalState.token,
      channelIds: chosenIds,
      limitPerChannel: Number(modalState.limitPerChannel) || 100,
      includeThreads: Boolean(modalState.includeThreads),
      includePins: Boolean(modalState.includePins),
      oldestTs: oldestTs
    })
      .then(function (data) {
        if (!data || !data.ok) {
          throw new Error((data && data.error) || 'Slack import failed.');
        }
        var summary = Solari.Store.importSlackData({
          workspaceName: data.workspace && data.workspace.name,
          workspaceId: data.workspace && data.workspace.id,
          users: data.users || [],
          channels: data.channels || [],
          messages: data.messages || []
        });
        modalState.loading = false;
        modalState.lastResult = summary;
        modalState.step = 'result';
        if (data.channels && data.channels[0] && !data.channels[0].isDm && Solari.Views && Solari.Views.Employees) {
          Solari.Views.Employees.selectChatChannel(data.channels[0].name);
        }
        refreshModal();
        Solari.UI.showToast('Imported ' + summary.messagesImported + ' Slack messages from ' + summary.workspaceName + '.');
      })
      .catch(function (err) {
        modalState.loading = false;
        modalState.error = (err && err.message) || 'Slack API import request failed.';
        refreshModal();
      });
  }

  function handleAction(action) {
    if (action === 'slack-open-modal') {
      openModal();
      return true;
    }
    if (action === 'slack-load-demo') {
      loadDemoPreview();
      return true;
    }
    if (action === 'slack-back-connect') {
      modalState.step = 'connect';
      modalState.error = '';
      refreshModal();
      return true;
    }
    if (action === 'slack-back-select') {
      modalState.step = 'select';
      modalState.error = '';
      refreshModal();
      return true;
    }
    if (action === 'slack-select-all') {
      (modalState.channels || []).forEach(function (c) {
        if (c && c.id) modalState.selectedChannelIds[c.id] = true;
      });
      refreshModal();
      return true;
    }
    if (action === 'slack-select-none') {
      modalState.selectedChannelIds = {};
      refreshModal();
      return true;
    }
    if (action === 'slack-run-import') {
      runImport();
      return true;
    }
    if (action === 'slack-close-modal' || action === 'slack-finish-open') {
      Solari.UI.closeModal();
      Solari.UI.renderAll();
      return true;
    }
    return false;
  }

  Solari.SlackImporter = {
    openModal: openModal,
    handleAction: handleAction,
    mapSlackEmoji: mapSlackEmoji,
    buildDemoSlackData: buildDemoSlackData
  };
})(window);
