(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var Seeds = Solari.OnboardingSeeds || {};

  var ui = {
    tab: 'hires', // 'hires' | 'modules' | 'settings' | 'preview'
    search: '',
    statusFilter: 'all',
    modeFilter: 'all', // 'all' | 'new_hire' | 'profile_update'
    sessions: [],
    template: JSON.parse(JSON.stringify(Seeds.DEFAULT_TEMPLATE || {})),
    settings: {
      activationMode: 'hr_verify',
      defaultVoice: 'Alnilam',
      policyVersion: '2026.12-v2',
      hrSupportEmail: 'jp@solaristaffing.com',
      retentionNote: 'Verified HR ID records are retained securely in private R2 under PH Data Privacy Act (RA 10173). Unverified draft uploads are purged after 30 days.',
      clientChannels: {
        'ipermit-final-inspection': ['#general', '#announcements', '#attendance', '#ipermit-ops', '#finalinspection'],
        'ipermit-permitting': ['#general', '#announcements', '#attendance', '#ipermit-ops', '#permitting'],
        'ipermit-invoicing': ['#general', '#announcements', '#attendance', '#ipermit-ops', '#invoicing'],
        'ipermit-mailing': ['#general', '#announcements', '#attendance', '#ipermit-ops', '#mailing'],
        'ipermit-supervisor': ['#general', '#announcements', '#attendance', '#ipermit-ops', '#leaders'],
        'ipermit-general': ['#general', '#announcements', '#attendance', '#ipermit-ops'],
        'solari-general': ['#general', '#announcements', '#attendance']
      }
    },
    activeTrackId: 'ipermit-final-inspection',
    selectedSessionId: '',
    reuploadKind: '',
    reuploadReason: '',
    confirmActivate: false,
    modalError: '',
    showAdvancedJson: false,
    showAddTrackForm: false,
    loading: false,
    cloudSessionsLoaded: false,
    loadError: '',
    busyKey: '',
    accessDenied: false
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    var host = document.getElementById('ob-toast-container');
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = String(msg || '');
    host.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4200);
  }

  function openModal(title, bodyHtml) {
    var bd = document.getElementById('ob-modal-backdrop');
    var ttl = document.getElementById('ob-modal-title');
    var bdy = document.getElementById('ob-modal-body');
    if (ttl) ttl.textContent = title || 'Details';
    if (bdy) bdy.innerHTML = bodyHtml || '';
    if (bd) bd.hidden = false;
  }

  function closeModal() {
    var bd = document.getElementById('ob-modal-backdrop');
    if (bd) bd.hidden = true;
    ui.selectedSessionId = '';
    ui.reuploadKind = '';
    ui.reuploadReason = '';
    ui.confirmActivate = false;
    ui.modalError = '';
  }

  function isProfileUpdateSession(s) {
    return Boolean(s && s.mode === 'profile_update');
  }

  function sessionTotalSteps(s) {
    return isProfileUpdateSession(s) ? 2 : 4;
  }

  function statusBadge(st, completedCount, totalSteps) {
    var tot = Number(totalSteps || 4);
    var isPu = tot === 2;
    if (st === 'activated') return '<span class="status-pill status-in">' + (isPu ? '✓ Synced' : '✓ Activated') + '</span>';
    if (st === 'activated_rc_pending') return '<span class="status-pill status-break">⚠ ' + (isPu ? 'Synced (RC Pending)' : 'Active (RC Pending)') + '</span>';
    if (st === 'ready_for_verification') return '<span class="status-pill status-billable">🔍 Verify Docs (' + tot + '/' + tot + ')</span>';
    if (st === 'in_progress') return '<span class="status-pill status-break">In Progress (' + (completedCount || 0) + '/' + tot + ')</span>';
    return '<span class="status-pill status-out">Invited (0/' + tot + ')</span>';
  }

  function formatPhp(n) {
    var num = Number(n);
    if (!Number.isFinite(num) || num <= 0) return '—';
    return '₱' + num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function loadAll() {
    ui.loading = true;
    render();
    var pTpl = (Solari.Store && Solari.Store.getOnboardingTemplates)
      ? Solari.Store.getOnboardingTemplates()
      : Promise.resolve({ ok: false });
    var pSess = (Solari.Store && Solari.Store.getOnboardingSessions)
      ? Solari.Store.getOnboardingSessions()
      : Promise.resolve({ ok: false });
    return Promise.all([pTpl, pSess]).then(function (arr) {
      ui.loading = false;
      var tRes = arr[0];
      var sRes = arr[1];
      if (tRes && tRes.ok) {
        if (tRes.template) ui.template = tRes.template;
        if (tRes.settings) ui.settings = Object.assign(ui.settings, tRes.settings);
      }
      if (sRes && sRes.ok && Array.isArray(sRes.sessions)) {
        ui.sessions = sRes.sessions;
        ui.cloudSessionsLoaded = true;
        ui.loadError = '';
      } else {
        ui.cloudSessionsLoaded = false;
        ui.loadError = (sRes && sRes.error) || 'Cloud onboarding session data is not loaded yet.';
        if (Solari.Store && Solari.Store.getState) {
          var cands = (Solari.Store.getState().candidates || []).filter(function (c) { return c && c.aiOnboarding && c.aiOnboarding.sessionId; });
          ui.sessions = cands.map(function (c) {
            return Object.assign({
              id: c.aiOnboarding.sessionId,
              candidateName: c.name,
              candidateEmail: c.email,
              roleTrack: c.aiOnboarding.roleTrack || 'Agent',
              clientTrack: c.aiOnboarding.clientTrack || 'ipermit-general',
              clientTrackName: c.aiOnboarding.clientTrackName || c.aiOnboarding.clientTrack || 'iPermit',
              startDate: c.aiOnboarding.startDate || c.trainingStartDate || '',
              signedPosition: c.aiOnboarding.signedPosition || null,
              status: c.aiOnboarding.status || 'invited',
              completedCount: c.aiOnboarding.completedCount || 0,
              inviteUrl: c.aiOnboarding.inviteUrl || ''
            });
          });
        }
      }
      render();
      if (ui.selectedSessionId) {
        var found = ui.sessions.find(function (x) { return x && x.id === ui.selectedSessionId; });
        if (found) openReviewModal(found);
      }
    });
  }

  function getFilteredSessions() {
    var q = ui.search.trim().toLowerCase();
    return (ui.sessions || []).filter(function (s) {
      if (!s) return false;
      if (ui.modeFilter === 'profile_update' && !isProfileUpdateSession(s)) return false;
      if (ui.modeFilter === 'new_hire' && isProfileUpdateSession(s)) return false;
      if (ui.statusFilter !== 'all' && s.status !== ui.statusFilter) return false;
      if (q) {
        var sp = s.signedPosition || {};
        var hay = [s.candidateName, s.candidateEmail, s.clientTrackName, s.roleTrack, s.status, s.mode, s.employeeCode, sp.positionTitle, sp.workflow].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function buildHiresRowsHtml(list) {
    if (!list.length) {
      return '<tr><td colspan="7" class="empty-state">No onboarding or profile update sessions match. Start onboarding from Recruitment Hub or trigger Profile &amp; Policy Update from Employee Directory.</td></tr>';
    }
    return list.map(function (s) {
      var isPu = isProfileUpdateSession(s);
      var tot = sessionTotalSteps(s);
      var req = s.requirements || {};
      var wiseValRow = req.wiseAccount ? (typeof req.wiseAccount === 'string' ? req.wiseAccount : req.wiseAccount.handle) : '';
      var addrValRow = req.address ? (typeof req.address === 'string' ? req.address : (req.address.street || req.address.city)) : '';
      var phoneValRow = req.activePhone || req.phone || '';
      var reqReady = Boolean(req.idWithAddressKey && req.photo2x2Key && wiseValRow && addrValRow && phoneValRow);
      var anyReup = req.idWithAddressStatus === 'reupload_requested' || req.photo2x2Status === 'reupload_requested';
      var prov = s.provisioning || {};
      var provTxt = prov.erp && (prov.erp.status === 'provisioned' || prov.erp.status === 'synced')
        ? ((isPu ? 'Profile Synced ✓' : 'ERP ✓') + ' · RC ' + (prov.rocketchat && (prov.rocketchat.status === 'provisioned' || prov.rocketchat.status === 'synced') ? '✓' : (prov.rocketchat && prov.rocketchat.status === 'skipped_not_found' ? 'Skipped' : 'Pending')))
        : (isPu ? 'Pending Sync' : 'Not Activated');
      var sp = s.signedPosition || {};
      var isActivated = s.status === 'activated' || s.status === 'activated_rc_pending';
      var needsReverifyBadge = s.reverificationStatus === 'pending_reverify' || s.reverificationStatus === 'reupload_requested';
      var modePill = isPu
        ? '<span class="status-pill status-billable" style="font-size:10px; padding:1px 6px; margin-left:4px;">🔄 Profile Update</span>'
        : '<span class="status-pill status-out" style="font-size:10px; padding:1px 6px; margin-left:4px;">🎓 New Hire</span>';
      return '<tr>' +
        '<td><strong>' + esc(s.candidateName) + '</strong>' + modePill + '<div class="muted" style="font-size:11.5px;">' + esc(s.candidateEmail || 'No email') + (s.employeeCode ? (' · ' + esc(s.employeeCode)) : '') + '</div></td>' +
        '<td><div><strong>' + esc(sp.positionTitle || s.clientTrackName || s.clientTrack) + '</strong></div><div class="muted" style="font-size:11px;">' + esc((sp.client || s.roleTrack || 'Solari') + (isPu ? ' · Existing Staff' : (s.startDate ? (' · Start ' + s.startDate) : ''))) + '</div></td>' +
        '<td class="tabular"><strong>' + Number(s.completedCount || 0) + ' / ' + tot + '</strong></td>' +
        '<td>' + statusBadge(s.status, s.completedCount, tot) + (needsReverifyBadge ? ' <span class="status-pill status-break" style="font-size:10px; margin-top:2px;">🔄 Re-Verify</span>' : '') + '</td>' +
        '<td>' + (anyReup ? '<span class="status-pill status-late" style="font-size:10.5px;">⚠ Re-upload Req</span>' : (reqReady ? '<span class="status-pill status-in" style="font-size:10.5px;">5/5 Submitted</span>' : '<span class="status-pill status-out" style="font-size:10.5px;">Incomplete</span>')) + '</td>' +
        '<td style="font-size:11.5px;">' + esc(provTxt) + '</td>' +
        '<td style="text-align:right; white-space:nowrap;">' +
          '<button type="button" class="btn btn-primary btn-xs" data-obs-action="open-review" data-sid="' + esc(s.id) + '">' + (isActivated ? '🔄 Review / Re-Verify' : (isPu ? 'Review &amp; Sync' : 'Review &amp; Activate')) + '</button> ' +
          (s.inviteUrl ? '<button type="button" class="btn btn-secondary btn-xs" data-obs-action="copy-url" data-url="' + esc(s.inviteUrl) + '">📋 Link</button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');
  }

  function renderHiresTab() {
    var all = ui.sessions || [];
    var kInvited = all.filter(function (s) { return s && s.status === 'invited'; }).length;
    var kProg = all.filter(function (s) { return s && s.status === 'in_progress'; }).length;
    var kReady = all.filter(function (s) { return s && s.status === 'ready_for_verification'; }).length;
    var kAct = all.filter(function (s) { return s && (s.status === 'activated' || s.status === 'activated_rc_pending'); }).length;
    var filtered = getFilteredSessions();

    return '<div class="ob-kpi-strip">' +
        '<div class="ob-kpi-card"><div class="ob-kpi-lbl">Invited</div><div class="ob-kpi-val">' + kInvited + '</div></div>' +
        '<div class="ob-kpi-card"><div class="ob-kpi-lbl">In Progress</div><div class="ob-kpi-val" style="color:#d97706;">' + kProg + '</div></div>' +
        '<div class="ob-kpi-card"><div class="ob-kpi-lbl">Ready to Verify</div><div class="ob-kpi-val" style="color:#4f46e5;">' + kReady + '</div></div>' +
        '<div class="ob-kpi-card"><div class="ob-kpi-lbl">Activated</div><div class="ob-kpi-val" style="color:#059669;">' + kAct + '</div></div>' +
      '</div>' +
      '<div class="card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:10px;">' +
          '<div><h2 class="card-title" style="margin:0;">Active New Hires &amp; Verification Queue (<span id="obs-filtered-count">' + filtered.length + '</span>)</h2>' +
          '<div class="muted" style="font-size:12px;">Approve both Valid ID &amp; 2x2 photo to unlock 1-click full ERP Employee + Clerk + Rocket.Chat activation.</div></div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
            '<input type="search" id="obs-search" class="input" style="width:210px; padding:6px 10px;" placeholder="Search new hires..." value="' + esc(ui.search) + '" />' +
            '<select id="obs-mode-filter" class="select" style="width:auto; padding:6px 10px;">' +
              '<option value="all"' + (ui.modeFilter === 'all' ? ' selected' : '') + '>All Types</option>' +
              '<option value="new_hire"' + (ui.modeFilter === 'new_hire' ? ' selected' : '') + '>🎓 New Hires (4-Step)</option>' +
              '<option value="profile_update"' + (ui.modeFilter === 'profile_update' ? ' selected' : '') + '>🔄 Profile Updates (2-Step)</option>' +
            '</select>' +
            '<select id="obs-status-filter" class="select" style="width:auto; padding:6px 10px;">' +
              '<option value="all"' + (ui.statusFilter === 'all' ? ' selected' : '') + '>All Statuses</option>' +
              '<option value="ready_for_verification"' + (ui.statusFilter === 'ready_for_verification' ? ' selected' : '') + '>Ready for Verification</option>' +
              '<option value="in_progress"' + (ui.statusFilter === 'in_progress' ? ' selected' : '') + '>In Progress</option>' +
              '<option value="invited"' + (ui.statusFilter === 'invited' ? ' selected' : '') + '>Invited</option>' +
              '<option value="activated"' + (ui.statusFilter === 'activated' ? ' selected' : '') + '>Activated</option>' +
              '<option value="activated_rc_pending"' + (ui.statusFilter === 'activated_rc_pending' ? ' selected' : '') + '>RC Pending Retry</option>' +
            '</select>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-obs-action="refresh">↻ Refresh</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table class="table"><thead><tr><th>New Hire</th><th>Signed Position</th><th>Progress</th><th>Status</th><th>5 Requirements</th><th>Provisioning</th><th style="text-align:right;">Actions</th></tr></thead><tbody id="obs-hires-tbody">' +
          buildHiresRowsHtml(filtered) +
        '</tbody></table></div>' +
      '</div>';
  }

  function renderModulesTab() {
    var bm = (ui.template && ui.template.baseMedia) || {};
    var voices = Seeds.GEMINI_VOICES || [{ id: 'Alnilam', label: 'Alnilam (Default)' }];
    var baseOrder = ['welcome_intro', 'mod1_company_policy', 'mod2_requirements_intro', 'mod3_erp_walkthrough', 'outro_complete'];
    var policyCards = Array.isArray(ui.template.policyCards) ? ui.template.policyCards : [];
    var sanctionsGrid = Array.isArray(ui.template.sanctionsGrid) ? ui.template.sanctionsGrid : [];

    var voiceOptionsHtml = function (selected) {
      return voices.map(function (v) {
        return '<option value="' + esc(v.id) + '"' + ((selected || ui.settings.defaultVoice || 'Alnilam') === v.id ? ' selected' : '') + '>' + esc(v.label) + '</option>';
      }).join('');
    };

    var baseSlotsHtml = baseOrder.map(function (key) {
      var item = bm[key] || { key: key, label: key, url: '', script: '', voice: 'Alnilam' };
      var isVid = Boolean((item.mediaType && item.mediaType.indexOf('video') === 0) || /\.mp4(\?|$)/i.test(item.url || ''));
      var busy = ui.busyKey === ('tts_' + key) || ui.busyKey === ('up_' + key);
      return '<div class="ob-media-slot-card">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">' +
          '<div><strong>' + esc(item.label || key) + '</strong> <code style="font-size:11px;">' + esc(key) + '</code></div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
            '<select class="select" data-obs-voice="' + esc(key) + '" style="width:auto; font-size:11.5px; padding:4px 8px;">' + voiceOptionsHtml(item.voice) + '</select>' +
            '<button type="button" class="btn btn-primary btn-xs" data-obs-action="gen-tts" data-scope="base" data-slot="' + esc(key) + '"' + (busy ? ' disabled' : '') + '>' + (ui.busyKey === 'tts_' + key ? '⏳ Generating…' : '🎙 Generate AI Voice') + '</button>' +
            '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">' + (ui.busyKey === 'up_' + key ? '⏳ Uploading…' : '⬆ Upload MP3 / MP4') +
              '<input type="file" accept="audio/mpeg,audio/wav,video/mp4,.mp3,.wav,.mp4" data-obs-upload-scope="base" data-obs-upload-slot="' + esc(key) + '" hidden />' +
            '</label>' +
          '</div>' +
        '</div>' +
        '<textarea class="textarea" rows="2" data-obs-script="base:' + esc(key) + '" style="font-size:12px; margin-bottom:8px;" placeholder="Chapter script…">' + esc(item.script || '') + '</textarea>' +
        (item.url
          ? (isVid
              ? '<video controls preload="metadata" style="width:100%; max-height:180px; border-radius:8px;" src="' + esc(item.url) + '"></video>'
              : '<audio controls preload="metadata" style="width:100%; height:34px;" src="' + esc(item.url) + '"></audio>')
          : '<div class="muted" style="font-size:11.5px;">No media assigned yet.</div>') +
      '</div>';
    }).join('');

    var structuredPoliciesHtml = policyCards.map(function (p, i) {
      return '<div style="border:1px solid var(--border); border-radius:9px; padding:10px; margin-bottom:8px;">' +
        '<div style="display:flex; gap:8px; margin-bottom:6px; align-items:center;">' +
          '<input class="input" data-obs-pol-title="' + i + '" style="flex:1; font-weight:700; font-size:12.5px;" value="' + esc(p.title || '') + '" />' +
          '<button type="button" class="btn btn-ghost btn-xs danger-text" data-obs-action="remove-policy" data-idx="' + i + '">✕</button>' +
        '</div>' +
        '<textarea class="textarea" rows="2" data-obs-pol-sum="' + i + '" style="font-size:12px;">' + esc(p.summary || '') + '</textarea>' +
      '</div>';
    }).join('');

    var structuredSanctionsHtml = sanctionsGrid.map(function (sg, i) {
      return '<div style="border:1px solid var(--border); border-radius:9px; padding:10px; margin-bottom:8px;">' +
        '<div class="grid-2" style="gap:8px; margin-bottom:6px;">' +
          '<input class="input" data-obs-sanc-lvl="' + i + '" style="font-weight:700; font-size:12px;" value="' + esc(sg.level || '') + '" />' +
          '<input class="input" data-obs-sanc-act="' + i + '" style="font-size:12px;" placeholder="Sanction / Due Process action" value="' + esc(sg.action || '') + '" />' +
        '</div>' +
        '<textarea class="textarea" rows="2" data-obs-sanc-ex="' + i + '" style="font-size:12px;" placeholder="Examples…">' + esc(sg.examples || '') + '</textarea>' +
      '</div>';
    }).join('');

    var tracks = (ui.template && ui.template.clientTracks) || [];
    var curTrack = tracks.find(function (t) { return t.id === ui.activeTrackId; }) || tracks[0] || {};
    var isTrackVideo = Boolean((curTrack.mediaType && curTrack.mediaType.indexOf('video') === 0) || /\.mp4(\?|$)/i.test(curTrack.audioUrl || ''));
    var trackOpts = tracks.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (t.id === curTrack.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
    }).join('');

    return '<div class="card" style="margin-bottom:16px;">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
        '<div><h2 class="card-title" style="margin:0;">Base Solari Modules (1–3) · Gemini Voice &amp; Structured Policies</h2>' +
        '<div class="muted" style="font-size:12px;">Default voice: <code>' + esc(ui.settings.defaultVoice || 'Alnilam') + '</code> · Policy Version: <code>' + esc(ui.settings.policyVersion || ui.template.policyVersion || '2026.12-v2') + '</code></div></div>' +
        '<button type="button" class="btn btn-emerald btn-sm" data-obs-action="save-base-template"' + (ui.busyKey === 'save_base' ? ' disabled' : '') + '>💾 Save Base Modules</button>' +
      '</div>' +
      baseSlotsHtml +
      '<div style="display:flex; justify-content:space-between; align-items:center; margin:14px 0 8px;">' +
        '<h3 style="margin:0; font-size:14px;">7 WFH Policy Cards (Also Grounds Gemini Q&amp;A)</h3>' +
        '<div style="display:flex; gap:6px;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-obs-action="add-policy">+ Add Policy Card</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-obs-action="toggle-adv-json">' + (ui.showAdvancedJson ? 'Hide Advanced JSON' : 'Advanced JSON') + '</button>' +
        '</div>' +
      '</div>' +
      structuredPoliciesHtml +
      '<h3 style="margin:14px 0 8px; font-size:14px;">Level 1–3 Sanctions Grid</h3>' +
      structuredSanctionsHtml +
      (ui.showAdvancedJson
        ? '<div class="grid-2" style="margin-top:10px;">' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-policy-json">Advanced: Policy Cards JSON</label><textarea id="obs-policy-json" class="textarea tabular" rows="6" style="font-size:11.5px;">' + esc(JSON.stringify(policyCards, null, 2)) + '</textarea></div>' +
            '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-sanctions-json">Advanced: Sanctions Grid JSON</label><textarea id="obs-sanctions-json" class="textarea tabular" rows="6" style="font-size:11.5px;">' + esc(JSON.stringify(sanctionsGrid, null, 2)) + '</textarea></div>' +
          '</div>'
        : '') +
    '</div>' +

    '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
        '<div><h2 class="card-title" style="margin:0;">Module 4 · Modular Client &amp; Role Track Editor</h2></div>' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
          '<select id="obs-track-select" class="select" style="width:auto;">' + trackOpts + '</select>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-obs-action="toggle-add-track">+ Add Client Track</button>' +
          '<select class="select" id="obs-track-voice" style="width:auto; font-size:11.5px; padding:4px 8px;">' + voiceOptionsHtml(curTrack.voice) + '</select>' +
          '<button type="button" class="btn btn-primary btn-xs" data-obs-action="gen-tts" data-scope="track" data-slot="' + esc(curTrack.id || '') + '">🎙 Generate Voice</button>' +
          '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">⬆ Upload MP3 / MP4<input type="file" accept="audio/mpeg,audio/wav,video/mp4,.mp3,.wav,.mp4" data-obs-upload-scope="track" data-obs-upload-slot="' + esc(curTrack.id || '') + '" hidden /></label>' +
          '<button type="button" class="btn btn-emerald btn-xs" data-obs-action="save-track-template">💾 Save Track</button>' +
        '</div>' +
      '</div>' +
      (ui.showAddTrackForm
        ? '<div style="padding:11px 12px; border:1px solid #6366f1; border-radius:9px; background:rgba(99,102,241,0.06); margin-bottom:12px; display:flex; gap:8px; flex-wrap:wrap; align-items:flex-end;">' +
            '<div class="form-group" style="margin:0; flex:1 1 180px;"><label class="form-label" style="font-size:11px;">Track ID (slug)</label><input id="obs-new-track-id" class="input" placeholder="e.g. acme-support" /></div>' +
            '<div class="form-group" style="margin:0; flex:1 1 160px;"><label class="form-label" style="font-size:11px;">Client Name</label><input id="obs-new-track-client" class="input" placeholder="e.g. Acme Corp" /></div>' +
            '<div class="form-group" style="margin:0; flex:2 1 220px;"><label class="form-label" style="font-size:11px;">Display Name</label><input id="obs-new-track-name" class="input" placeholder="e.g. Acme — Customer Support" /></div>' +
            '<button type="button" class="btn btn-primary btn-xs" data-obs-action="create-track">Create Track</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-obs-action="toggle-add-track">Cancel</button>' +
          '</div>'
        : '') +
      (curTrack.audioUrl
        ? (isTrackVideo
            ? '<video controls preload="metadata" style="width:100%; max-height:220px; border-radius:9px; margin-bottom:10px;" src="' + esc(curTrack.audioUrl) + '"></video>'
            : '<audio controls preload="metadata" style="width:100%; height:36px; margin-bottom:10px;" src="' + esc(curTrack.audioUrl) + '"></audio>')
        : '') +
      '<div class="form-group"><label class="form-label" for="obs-track-script">Voiceover Script &amp; Transcript</label><textarea id="obs-track-script" class="textarea" rows="3">' + esc(curTrack.script || '') + '</textarea></div>' +
      '<div class="form-group"><label class="form-label" for="obs-track-exps">Role Expectations (1 bullet per line)</label><textarea id="obs-track-exps" class="textarea" rows="4">' + esc((curTrack.expectations || []).join('\n')) + '</textarea></div>' +
      '<div class="form-group"><label class="form-label" for="obs-track-kpis">KPI Targets (1 per line)</label><textarea id="obs-track-kpis" class="textarea" rows="3">' + esc((curTrack.kpis || []).join('\n')) + '</textarea></div>' +
      '<div class="form-group"><label class="form-label" for="obs-track-tools">Day-1 Tools (1 per line: <code>Icon | Tool Name | Purpose</code>)</label><textarea id="obs-track-tools" class="textarea tabular" rows="4" style="font-size:12px;">' + esc((curTrack.tools || []).map(function (t) { return [t.icon || '🔧', t.name || '', t.purpose || ''].join(' | '); }).join('\n')) + '</textarea></div>' +
      '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-track-channels">Default Rocket.Chat Channels (comma-separated)</label><input id="obs-track-channels" class="input" value="' + esc((curTrack.channels || []).join(', ')) + '" /></div>' +
    '</div>';
  }

  function renderSettingsTab() {
    var cfg = ui.settings || {};
    var chMap = cfg.clientChannels || {};
    var tracks = (ui.template && ui.template.clientTracks) || [];
    var voices = Seeds.GEMINI_VOICES || [{ id: 'Alnilam', label: 'Alnilam (Default)' }];
    return '<div class="card">' +
      '<div class="card-header"><h2 class="card-title" style="margin:0;">Activation &amp; Provisioning Settings</h2>' +
        '<button type="button" class="btn btn-emerald btn-sm" data-obs-action="save-settings">💾 Save Settings</button>' +
      '</div>' +
      '<div class="form-group">' +
        '<label class="form-label">Activation Mode</label>' +
        '<div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:4px;">' +
          '<label style="display:flex; align-items:center; gap:7px; cursor:pointer; font-size:13px;"><input type="radio" name="obs-act-mode" value="hr_verify"' + (cfg.activationMode !== 'auto_activate' ? ' checked' : '') + ' /> <strong>HR Verify &amp; 1-Click Activate</strong> (Recommended)</label>' +
          '<label style="display:flex; align-items:center; gap:7px; cursor:pointer; font-size:13px;"><input type="radio" name="obs-act-mode" value="auto_activate"' + (cfg.activationMode === 'auto_activate' ? ' checked' : '') + ' /> Auto-Activate on 100% Completion</label>' +
        '</div>' +
      '</div>' +
      '<div class="grid-3" style="margin-bottom:12px;">' +
        '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-default-voice">Default Gemini Voice</label><select id="obs-default-voice" class="select">' +
          voices.map(function (v) { return '<option value="' + esc(v.id) + '"' + ((cfg.defaultVoice || 'Alnilam') === v.id ? ' selected' : '') + '>' + esc(v.label) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-policy-version">Policy Version</label><input id="obs-policy-version" class="input tabular" value="' + esc(cfg.policyVersion || ui.template.policyVersion || '2026.12-v2') + '" /></div>' +
        '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-hr-email">HR Support Email</label><input id="obs-hr-email" type="email" class="input" value="' + esc(cfg.hrSupportEmail || 'jp@solaristaffing.com') + '" /></div>' +
      '</div>' +
      '<div class="form-group">' +
        '<label class="form-label">Default Rocket.Chat Channels per Client Track</label>' +
        '<div style="display:flex; flex-direction:column; gap:8px;">' +
          tracks.map(function (t) {
            var chs = chMap[t.id] || t.channels || ['#general', '#announcements', '#attendance'];
            return '<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">' +
              '<span style="width:240px; font-size:12.5px; font-weight:600;">' + esc(t.name) + '</span>' +
              '<input class="input" data-obs-ch-track="' + esc(t.id) + '" style="flex:1; min-width:240px;" value="' + esc(chs.join(', ')) + '" />' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div class="form-group" style="margin:0;">' +
        '<label class="form-label" for="obs-retention-note">R2 Sensitive ID Retention Policy (RA 10173)</label>' +
        '<textarea id="obs-retention-note" class="textarea" rows="2">' + esc(cfg.retentionNote || '') + '</textarea>' +
      '</div>' +
    '</div>';
  }

  function renderPreviewTab() {
    var tracks = (ui.template && ui.template.clientTracks) || [];
    return '<div class="card">' +
      '<div class="card-header"><h2 class="card-title" style="margin:0;">Preview New-Hire Portal (Zero Live Data)</h2></div>' +
      '<p style="font-size:13px; color:var(--text-secondary); margin:0 0 14px;">Launch <code>onboarding.html?demo=agent</code> to test the complete v2.1 flow (Welcome Entry Overlay, auto-play audio, 7 WFH policies, 5-slide real ERP tour, and dynamic Signed Position Module 4).</p>' +
      '<div style="display:flex; gap:10px; flex-wrap:wrap; margin-bottom:14px;">' +
        '<a href="onboarding.html?demo=profile_update&mode=profile_update" target="_blank" rel="noopener noreferrer" class="btn btn-emerald btn-sm">🔄 Preview: Existing Employee Profile &amp; Policy Update (2-Step) ↗</a>' +
      '</div>' +
      '<div style="display:flex; gap:10px; flex-wrap:wrap;">' +
        tracks.map(function (t) {
          return '<a href="onboarding.html?demo=agent&track=' + encodeURIComponent(t.id) + '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">🎓 Preview: ' + esc(t.name) + ' ↗</a>';
        }).join('') +
      '</div>' +
    '</div>';
  }

  function openReviewModal(sess) {
    ui.selectedSessionId = sess.id;
    var req = sess.requirements || {};
    var docs = sess.signedDocs || {};
    var m1 = sess.mod1 || {};
    var m3 = sess.mod3 || {};
    var m4 = sess.mod4 || {};
    var sp = sess.signedPosition || {};
    var prov = sess.provisioning || {};
    var addr = (req.address && typeof req.address === 'object') ? req.address : {};
    var fullAddr = typeof req.address === 'string'
      ? req.address.trim()
      : [addr.street, addr.barangay, addr.city, addr.province, addr.postalCode].filter(Boolean).join(', ');
    var wiseHandle = req.wiseAccount ? (typeof req.wiseAccount === 'string' ? req.wiseAccount : (req.wiseAccount.handle || '')) : '';
    var wiseHolder = (req.wiseAccount && typeof req.wiseAccount === 'object') ? (req.wiseAccount.holderName || '') : '';
    var activePhoneVal = req.activePhone || req.phone || '';
    var backupIspVal = req.backupIspNote || req.backupIsp || '';
    var apiBaseOb = (Solari.Store && Solari.Store.getApiBaseUrl ? Solari.Store.getApiBaseUrl() : '') || (global.SOLARI_API_BASE_URL || '');
    var idDocUrl = docs.idWithAddressUrl || '';
    var photoDocUrl = docs.photo2x2Url || (req.photo2x2Key ? ((apiBaseOb ? apiBaseOb.replace(/\/+$/, '') : '') + '/api/onboarding/assets/avatar/' + encodeURIComponent(sess.id)) : '');
    var isIdPdf = /\.pdf(\?|$)/i.test(String(req.idWithAddressName || '') + ' ' + String(req.idWithAddressKey || ''));
    var rcPending = prov.rocketchat && prov.rocketchat.status === 'pending_retry';
    var idApproved = req.idWithAddressStatus === 'approved';
    var photoApproved = req.photo2x2Status === 'approved';
    var isActivated = sess.status === 'activated' || sess.status === 'activated_rc_pending';
    var hasAnyUploadedDoc = Boolean(idDocUrl || photoDocUrl || req.idWithAddressKey || req.photo2x2Key);
    var bothDocsUploaded = Boolean(req.idWithAddressKey && req.photo2x2Key);
    var aiVer = req.aiVerification || null;
    var isPu = isProfileUpdateSession(sess);
    var totSteps = sessionTotalSteps(sess);
    var canActivate = Number(sess.completedCount || 0) >= totSteps && ((idApproved && photoApproved) || bothDocsUploaded);
    var actBlocker = Number(sess.completedCount || 0) < totSteps
      ? ('Requires ' + totSteps + '/' + totSteps + ' completed steps (currently ' + Number(sess.completedCount || 0) + '/' + totSteps + ')')
      : ((!idApproved || !photoApproved) && !bothDocsUploaded ? 'Requires both Valid ID & 2x2 Photo uploaded' : '');
    var aiVerHtml = '';
    if (aiVer && Array.isArray(aiVer.checks) && aiVer.checks.length) {
      var avCls = aiVer.passed ? (aiVer.overallStatus === 'verified_with_warnings' ? 'is-warn' : 'is-pass') : 'is-fail';
      var avBadge = aiVer.passed
        ? (aiVer.overallStatus === 'verified_with_warnings'
            ? '<span class="status-pill status-break" style="font-size:10px;">⚠ Warnings</span>'
            : '<span class="status-pill status-in" style="font-size:10px;">✓ Passed</span>')
        : '<span class="status-pill status-late" style="font-size:10px;">✕ Needs Fix</span>';
      aiVerHtml = '<div class="ob-ai-verify-panel ' + avCls + '">' +
        '<div class="ob-ai-verify-head">' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;"><strong style="font-size:12.5px;">🤖 AI Requirement Verification</strong>' + avBadge + '</div>' +
          '<span class="muted" style="font-size:10.5px;">' + esc(aiVer.verifiedAt ? new Date(aiVer.verifiedAt).toLocaleString() : '') + (aiVer.model ? (' · ' + esc(aiVer.model)) : '') + '</span>' +
        '</div>' +
        (aiVer.summary ? '<div style="font-size:11.5px; color:var(--text-secondary);">' + esc(aiVer.summary) + '</div>' : '') +
        '<div class="ob-ai-check-grid">' +
          aiVer.checks.map(function (ch) {
            var cs = ch.status === 'fail' ? 'fail' : (ch.status === 'warn' ? 'warn' : 'pass');
            var cp = cs === 'fail' ? '✕ Fix' : (cs === 'warn' ? '⚠ Warn' : '✓ Pass');
            return '<div class="ob-ai-check-row is-' + cs + '" style="padding:6px 9px;">' +
              '<div><strong>' + esc(ch.label || ch.key) + '</strong> <span class="muted">— ' + esc(ch.detail || '') + '</span></div>' +
              '<span class="status-pill ' + (cs === 'fail' ? 'status-late' : (cs === 'warn' ? 'status-break' : 'status-in')) + '" style="font-size:9.5px; flex-shrink:0;">' + cp + '</span>' +
            '</div>';
          }).join('') +
        '</div>' +
      '</div>';
    }
    var reverifyBarHtml = (hasAnyUploadedDoc || isActivated || sess.status === 'ready_for_verification')
      ? '<div class="ob-reverify-bar">' +
          '<div style="font-size:12px;">' +
            '<strong>HR Requirement Re-Verification</strong>' +
            (sess.reverificationStatus ? (' <span class="status-pill ' + (sess.reverificationStatus === 'verified' ? 'status-in' : 'status-break') + '" style="font-size:10px; margin-left:4px;">' + esc(sess.reverificationStatus.replace(/_/g, ' ')) + '</span>') : '') +
            '<div class="muted" style="font-size:11px;">Run AI check or reopen doc approval even after onboarding is completed or activated.</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-primary btn-xs" data-obs-action="reverify-ai" data-sid="' + esc(sess.id) + '"' + (ui.busyKey === ('rv_ai_' + sess.id) ? ' disabled' : '') + '>' + (ui.busyKey === ('rv_ai_' + sess.id) ? '⏳ AI Checking…' : '🤖 Re-Verify with AI') + '</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-obs-action="reverify-reopen" data-sid="' + esc(sess.id) + '">🔄 Re-Open Verification</button>' +
            (isActivated ? '<button type="button" class="btn btn-emerald btn-xs" data-obs-action="reverify-sync" data-sid="' + esc(sess.id) + '">↻ Sync to Employee Profile</button>' : '') +
          '</div>' +
        '</div>'
      : '';

    function inlineReupPanel(kind) {
      if (ui.reuploadKind !== kind) return '';
      return '<div class="ob-inline-panel">' +
        '<div style="font-size:11.5px; font-weight:700; color:#991b1b;">Select reason or enter note for re-upload:</div>' +
        '<div style="display:flex; gap:5px; flex-wrap:wrap;">' +
          '<button type="button" class="ob-reason-chip" data-obs-action="pick-reup-reason" data-reason="Blurry ID — please upload a sharp, glare-free photo.">Blurry ID</button>' +
          '<button type="button" class="ob-reason-chip" data-obs-action="pick-reup-reason" data-reason="Address missing — please upload an ID or supporting bill showing your full address.">Address missing</button>' +
          '<button type="button" class="ob-reason-chip" data-obs-action="pick-reup-reason" data-reason="Background issue — please use a plain light/white background.">Background issue</button>' +
        '</div>' +
        '<input type="text" id="obs-reup-reason-inp" class="input" style="font-size:12px; padding:5px 8px;" placeholder="Enter re-upload reason…" value="' + esc(ui.reuploadReason || '') + '" />' +
        '<div style="display:flex; gap:6px; justify-content:flex-end;">' +
          '<button type="button" class="btn btn-ghost btn-xs" data-obs-action="cancel-reup">Cancel</button>' +
          '<button type="button" class="btn btn-danger btn-xs" data-obs-action="submit-reup" data-sid="' + esc(sess.id) + '" data-kind="' + esc(kind) + '">Send Re-upload Request</button>' +
        '</div>' +
      '</div>';
    }

    var cloudWarnHtml = (!ui.cloudSessionsLoaded && ui.loadError)
      ? '<div style="border:1.5px solid #f59e0b; background:rgba(245,158,11,0.1); color:#92400e; border-radius:9px; padding:9px 12px; font-size:12px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<span><strong>⚠ Live Cloud Session Not Loaded:</strong> ' + esc(ui.loadError) + ' — showing summary fallback only (uploaded ID/2x2 previews &amp; form details require cloud connection).</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-obs-action="refresh">↻ Retry Cloud Load</button>' +
        '</div>'
      : '';

    var modalErrHtml = ui.modalError
      ? '<div style="border:1.5px solid #ef4444; background:rgba(239,68,68,0.1); color:#b91c1c; border-radius:9px; padding:9px 12px; font-size:12px;"><strong>⚠ Action Error:</strong> ' + esc(ui.modalError) + '</div>'
      : '';
    var prefillNoteHtml = req.prefillSource
      ? '<div style="border:1px solid rgba(59,130,246,0.28); background:rgba(59,130,246,0.06); border-radius:8px; padding:8px 10px; font-size:11.5px;"><strong>📎 Pre-fill Source:</strong> ' + esc(req.prefillSource) + '</div>'
      : '';
    var bodyHtml = '<div style="display:flex; flex-direction:column; gap:14px;">' +
      cloudWarnHtml + modalErrHtml + prefillNoteHtml +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:9px; background:var(--surface-subtle);">' +
        '<div><strong>' + esc(sess.candidateName) + '</strong> · ' + esc(sess.candidateEmail || '') + (isPu ? ' <span class="status-pill status-billable" style="font-size:10px;">🔄 Profile &amp; Policy Update (2-Step)</span>' : '') + '<div class="muted" style="font-size:11.5px;">' + esc(sp.positionTitle || sess.clientTrackName || sess.clientTrack) + ' · ' + esc(sp.client || sess.roleTrack || '') + (isPu ? (' · Employee ' + esc(sess.employeeCode || sess.linkedEmployeeId || 'Existing')) : (sess.startDate ? (' · Start: ' + esc(sess.startDate)) : '')) + '</div></div>' +
        statusBadge(sess.status, sess.completedCount, totSteps) +
      '</div>' +

      (sp && sp.positionTitle
        ? '<div style="border:1px solid rgba(79,70,229,0.28); border-radius:10px; padding:10px 12px; background:rgba(79,70,229,0.05); font-size:12px; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px;">' +
            '<div><strong>Signed Position:</strong> ' + esc(sp.positionTitle) + ' (' + esc(sp.roleLevel || 'Agent') + ')</div>' +
            '<div><strong>Workflow:</strong> ' + esc(sp.workflow || sess.clientTrackName || '—') + '</div>' +
            '<div><strong>Manager:</strong> ' + esc(sp.manager || '—') + '</div>' +
            '<div><strong>Shift:</strong> ' + esc(sp.shiftSchedule || '—') + '</div>' +
            '<div><strong>Base Comp:</strong> ' + esc(formatPhp(sp.monthlyCompensation)) + '</div>' +
            '<div><strong>Internet Stipend:</strong> ' + esc(formatPhp(sp.internetStipendAmount)) + '</div>' +
          '</div>'
        : '') +

      reverifyBarHtml +
      aiVerHtml +

      '<div class="grid-2">' +
        '<div style="border:1px solid var(--border); border-radius:10px; padding:10px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;"><strong style="font-size:12.5px;">Valid ID with Address</strong><span class="status-pill ' + (idApproved ? 'status-in' : (req.idWithAddressStatus === 'reupload_requested' ? 'status-late' : (req.idWithAddressStatus === 'reverify_pending' ? 'status-break' : 'status-out'))) + '" style="font-size:10px;">' + esc(req.idWithAddressStatus || 'pending') + '</span></div>' +
          (idDocUrl
            ? (isIdPdf
                ? '<iframe src="' + esc(idDocUrl) + '" style="width:100%; height:240px; border:1px solid var(--border); border-radius:8px; margin-bottom:6px; background:#fff;" title="Uploaded Government ID PDF"></iframe><div style="display:flex; gap:6px; flex-wrap:wrap;"><a href="' + esc(idDocUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">📄 Open Full PDF ↗</a><button type="button" class="btn btn-ghost btn-xs" data-obs-action="reload-doc-url" data-sid="' + esc(sess.id) + '" data-kind="id_with_address" data-key="' + esc(req.idWithAddressKey || '') + '">↻ Reload Preview</button></div>'
                : '<a href="' + esc(idDocUrl) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(idDocUrl) + '" class="ob-doc-thumb" alt="Government ID" onerror="this.style.display=\'none\'; if(this.nextSibling) this.nextSibling.style.display=\'block\';" /><div style="display:none; font-size:11.5px; color:#b45309; padding:8px; border:1px dashed #f59e0b; border-radius:6px;">Preview expired or failed to load — click Reload Preview below.</div></a>')
            : (req.idWithAddressKey
                ? '<div style="font-size:12px; color:#b45309; margin-bottom:6px;">File exists in R2 (<code>' + esc(req.idWithAddressName || 'document') + '</code>) — signed preview missing.</div><button type="button" class="btn btn-secondary btn-xs" data-obs-action="reload-doc-url" data-sid="' + esc(sess.id) + '" data-kind="id_with_address" data-key="' + esc(req.idWithAddressKey) + '">↻ Load Signed Preview</button>'
                : '<div class="muted" style="font-size:12px;">Not uploaded yet.</div>')) +
          ((idDocUrl || req.idWithAddressKey)
            ? '<div style="display:flex; gap:6px; margin-top:8px; flex-wrap:wrap;">' +
                '<button type="button" class="btn btn-emerald btn-xs" data-obs-action="verify-doc" data-sid="' + esc(sess.id) + '" data-kind="id_with_address" data-decision="approved">' + (idApproved ? '✓ Re-Approve ID' : '✓ Approve ID') + '</button>' +
                '<button type="button" class="btn btn-danger btn-xs" data-obs-action="open-reup" data-kind="id_with_address">↺ Request Re-upload</button>' +
                (!isIdPdf && req.idWithAddressKey ? '<button type="button" class="btn btn-ghost btn-xs" data-obs-action="reload-doc-url" data-sid="' + esc(sess.id) + '" data-kind="id_with_address" data-key="' + esc(req.idWithAddressKey) + '">↻ Reload</button>' : '') +
              '</div>' + inlineReupPanel('id_with_address')
            : '') +
        '</div>' +

        '<div style="border:1px solid var(--border); border-radius:10px; padding:10px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;"><strong style="font-size:12.5px;">2x2 ID Picture</strong><span class="status-pill ' + (photoApproved ? 'status-in' : (req.photo2x2Status === 'reupload_requested' ? 'status-late' : (req.photo2x2Status === 'reverify_pending' ? 'status-break' : 'status-out'))) + '" style="font-size:10px;">' + esc(req.photo2x2Status || 'pending') + '</span></div>' +
          (photoDocUrl
            ? '<a href="' + esc(photoDocUrl) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(photoDocUrl) + '" class="ob-doc-thumb" alt="2x2 Photo" onerror="this.style.display=\'none\'; if(this.nextSibling) this.nextSibling.style.display=\'block\';" /><div style="display:none; font-size:11.5px; color:#b45309; padding:8px; border:1px dashed #f59e0b; border-radius:6px;">Photo preview failed — click Reload below.</div></a>'
            : '<div class="muted" style="font-size:12px;">Not uploaded yet.</div>') +
          ((photoDocUrl || req.photo2x2Key)
            ? '<div style="display:flex; gap:6px; margin-top:8px; flex-wrap:wrap;">' +
                '<button type="button" class="btn btn-emerald btn-xs" data-obs-action="verify-doc" data-sid="' + esc(sess.id) + '" data-kind="photo_2x2" data-decision="approved">' + (photoApproved ? '✓ Re-Approve 2x2' : '✓ Approve 2x2') + '</button>' +
                '<button type="button" class="btn btn-danger btn-xs" data-obs-action="open-reup" data-kind="photo_2x2">↺ Request Re-upload</button>' +
                (req.photo2x2Key ? '<button type="button" class="btn btn-ghost btn-xs" data-obs-action="reload-doc-url" data-sid="' + esc(sess.id) + '" data-kind="photo_2x2" data-key="' + esc(req.photo2x2Key) + '">↻ Reload</button>' : '') +
              '</div>' + inlineReupPanel('photo_2x2')
            : '') +
        '</div>' +
      '</div>' +

      '<div style="border:1px solid var(--border); border-radius:10px; padding:11px; font-size:12.5px; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px;">' +
        '<div><strong>Wise Account:</strong> ' + esc(wiseHandle || '—') + (wiseHolder ? (' (' + esc(wiseHolder) + ')') : '') + '</div>' +
        '<div><strong>Active Phone:</strong> ' + esc(activePhoneVal || '—') + '</div>' +
        '<div style="grid-column:1 / -1;"><strong>Complete Address:</strong> ' + esc(fullAddr || '—') + '</div>' +
        '<div><strong>Backup ISP / Power:</strong> ' + esc(backupIspVal || '—') + '</div>' +
        '<div><strong>Emergency Contact:</strong> ' + esc(req.emergencyContact || '—') + '</div>' +
        '<div style="grid-column:1 / -1;"><strong>Policy &amp; RA 10173 Consent:</strong> ' + (m1.policyAcknowledged ? ('Signed by <strong>' + esc(m1.signedName) + '</strong> on ' + esc(m1.acknowledgedAt || '') + ' (v' + esc(m1.policyVersion || '2') + ')') : 'Pending') + '</div>' +
        '<div style="grid-column:1 / -1; color:var(--text-secondary);">' +
          '<strong>Completion Summary:</strong> ' +
          (isPu
            ? ('Step 1 Policies &amp; RA 10173 ' + (m1.policyAcknowledged ? 'Signed ✓' : 'Pending') + ' · Step 2 Requirements &amp; AI Check ' + (Number(sess.completedCount || 0) >= 2 ? 'Verified ✓' : 'Pending') + ' · Preserves existing hire date, salary &amp; schedules')
            : ('Mod 1 Policy Quiz ' + (m1.quizPassed ? '100% &amp; RA 10173 Signed' : 'Pending') + ' · ' +
              'Mod 3 ERP Tour ' + (m3.completed || m3.quizPassed ? '5/5' : ((m3.slidesViewed || 0) + '/5')) + ' · ' +
              'Mod 4 ' + esc(sp.positionTitle || sess.clientTrackName || 'Role') + ' ' + (m4.completed || m4.acknowledged ? 'Acknowledged' : 'Pending'))) +
        '</div>' +
      '</div>' +

      (prov && (prov.erp || prov.clerk || prov.rocketchat)
        ? '<div style="border:1px solid var(--border); border-radius:10px; padding:10px; background:var(--surface-subtle); font-size:12px;">' +
            '<strong>Provisioning Log:</strong> ' +
            'ERP: <code>' + esc((prov.erp && prov.erp.status) || '—') + '</code> · ' +
            'Clerk: <code>' + esc((prov.clerk && prov.clerk.status) || '—') + '</code> · ' +
            'Rocket.Chat: <code>' + esc((prov.rocketchat && prov.rocketchat.status) || '—') + '</code>' +
            (prov.rocketchat && prov.rocketchat.error ? ('<div style="color:#b45309; margin-top:4px;">RC Note: ' + esc(prov.rocketchat.error) + '</div>') : '') +
          '</div>'
        : '') +

      (ui.confirmActivate
        ? '<div class="ob-inline-confirm">' +
            (isPu
              ? '<span><strong>Confirm Profile &amp; Policy Sync:</strong> Sync verified profile fields, avatar, R2 docs, RA 10173 consent, and Rocket.Chat display name/avatar ONLY? Existing <code>hireDate</code>, <code>trainingStartDate</code>, compensation, and schedules are preserved; Clerk/RC creation &amp; Welcome email are skipped.</span>'
              : '<span><strong>Confirm Activation:</strong> Create full ERP employee profile (<code>EMP-2026-XXXX</code>), send Clerk invite, provision Rocket.Chat, and send Welcome Email?</span>') +
            '<div style="display:flex; gap:6px;">' +
              '<button type="button" class="btn btn-ghost btn-xs" data-obs-action="cancel-activate">Cancel</button>' +
              '<button type="button" class="btn btn-emerald btn-xs" data-obs-action="confirm-activate" data-sid="' + esc(sess.id) + '">' + (isPu ? '✓ Yes, Sync Profile Now' : '✓ Yes, Activate Now') + '</button>' +
            '</div>' +
          '</div>'
        : '') +

      '<div class="modal-actions" style="justify-content:space-between; flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-secondary" data-obs-action="close-modal">Close</button>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          (actBlocker ? '<span class="muted" style="font-size:11.5px;">' + esc(actBlocker) + '</span>' : '') +
          (rcPending ? '<button type="button" class="btn btn-secondary" data-obs-action="retry-rc" data-sid="' + esc(sess.id) + '">' + (isPu ? '↻ Retry RC Avatar Sync' : '↻ Retry Rocket.Chat') + '</button>' : '') +
          '<button type="button" class="btn btn-emerald" data-obs-action="prompt-activate" data-sid="' + esc(sess.id) + '"' + (!canActivate ? ' disabled title="' + esc(actBlocker) + '"' : '') + '>' + (isPu ? '🔄 Approve &amp; Sync Profile + RC Avatar' : '🚀 Verify &amp; Activate ERP + Rocket.Chat') + '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    openModal((isPu ? 'Profile & Policy Update · ' : 'New-Hire Verification · ') + (sess.candidateName || ''), bodyHtml);
  }

  function render() {
    var root = document.getElementById('ob-studio-root');
    if (!root) return;
    if (ui.accessDenied) {
      root.innerHTML = '<div class="card" style="text-align:center; padding:32px;"><h2>HR / Manager Access Required</h2><p class="muted">Sign in with a Supervisor, HR, Manager, or Executive account to access AI Onboarding Studio.</p></div>';
      return;
    }

    var tabsHtml = '<div class="ob-studio-tabs">' +
      '<button type="button" class="ob-studio-tab' + (ui.tab === 'hires' ? ' is-active' : '') + '" data-obs-action="set-tab" data-tab="hires">👥 Active New Hires (' + (ui.sessions || []).length + ')</button>' +
      '<button type="button" class="ob-studio-tab' + (ui.tab === 'modules' ? ' is-active' : '') + '" data-obs-action="set-tab" data-tab="modules">🎙 Modules, Policies &amp; Media</button>' +
      '<button type="button" class="ob-studio-tab' + (ui.tab === 'settings' ? ' is-active' : '') + '" data-obs-action="set-tab" data-tab="settings">⚙ Activation &amp; Channels</button>' +
      '<button type="button" class="ob-studio-tab' + (ui.tab === 'preview' ? ' is-active' : '') + '" data-obs-action="set-tab" data-tab="preview">👁 Preview Portal</button>' +
    '</div>';

    var bodyHtml = ui.tab === 'hires' ? renderHiresTab()
      : (ui.tab === 'modules' ? renderModulesTab()
      : (ui.tab === 'settings' ? renderSettingsTab() : renderPreviewTab()));

    var studioWarnHtml = (!ui.cloudSessionsLoaded && ui.loadError && !ui.loading)
      ? '<div style="border:1.5px solid #f59e0b; background:rgba(245,158,11,0.1); color:#92400e; border-radius:9px; padding:10px 14px; margin-bottom:12px; font-size:12.5px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">' +
          '<span><strong>⚠ Live Onboarding API Disconnected:</strong> ' + esc(ui.loadError) + ' — showing cached summary data only.</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-obs-action="refresh">↻ Retry Cloud Load</button>' +
        '</div>'
      : '';

    root.innerHTML = tabsHtml + studioWarnHtml + bodyHtml;
  }

  function syncStructuredPoliciesFromDom() {
    var pList = Array.isArray(ui.template.policyCards) ? ui.template.policyCards : [];
    pList.forEach(function (p, i) {
      var tEl = document.querySelector('[data-obs-pol-title="' + i + '"]');
      var sEl = document.querySelector('[data-obs-pol-sum="' + i + '"]');
      if (tEl) p.title = tEl.value;
      if (sEl) p.summary = sEl.value;
    });
    var sList = Array.isArray(ui.template.sanctionsGrid) ? ui.template.sanctionsGrid : [];
    sList.forEach(function (sg, i) {
      var lEl = document.querySelector('[data-obs-sanc-lvl="' + i + '"]');
      var aEl = document.querySelector('[data-obs-sanc-act="' + i + '"]');
      var eEl = document.querySelector('[data-obs-sanc-ex="' + i + '"]');
      if (lEl) sg.level = lEl.value;
      if (aEl) sg.action = aEl.value;
      if (eEl) sg.examples = eEl.value;
    });
  }

  function bindEvents() {
    var closeBtn = document.getElementById('ob-modal-close');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    var bd = document.getElementById('ob-modal-backdrop');
    if (bd) bd.addEventListener('click', function (e) { if (e.target === bd) closeModal(); });

    document.addEventListener('input', function (e) {
      if (!e.target) return;
      if (e.target.id === 'obs-search') {
        ui.search = e.target.value;
        var filtered = getFilteredSessions();
        var tbody = document.getElementById('obs-hires-tbody');
        var cnt = document.getElementById('obs-filtered-count');
        if (tbody) tbody.innerHTML = buildHiresRowsHtml(filtered);
        if (cnt) cnt.textContent = String(filtered.length);
      } else if (e.target.id === 'obs-reup-reason-inp') {
        ui.reuploadReason = e.target.value;
      }
    });

    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.id === 'obs-status-filter') {
        ui.statusFilter = t.value;
        render();
      } else if (t.id === 'obs-mode-filter') {
        ui.modeFilter = t.value;
        render();
      } else if (t.id === 'obs-track-select') {
        ui.activeTrackId = t.value;
        render();
      } else if (t.dataset && t.dataset.obsUploadScope) {
        var file = t.files && t.files[0];
        if (!file) return;
        var scope = t.dataset.obsUploadScope;
        var slot = t.dataset.obsUploadSlot;
        ui.busyKey = 'up_' + slot;
        render();
        Solari.Store.uploadOnboardingMedia(file, { slotKey: slot }).then(function (res) {
          ui.busyKey = '';
          if (!res || !res.ok || !res.url) {
            showToast('Upload failed: ' + ((res && res.error) || 'Error'));
          } else {
            if (scope === 'base') {
              ui.template.baseMedia[slot] = Object.assign({}, ui.template.baseMedia[slot] || { key: slot }, { url: res.url, mediaType: res.mediaType });
            } else {
              var tr = (ui.template.clientTracks || []).find(function (x) { return x.id === slot; });
              if (tr) { tr.audioUrl = res.url; tr.mediaType = res.mediaType; }
            }
            showToast('Uploaded ' + file.name + ' to R2! Click Save to publish.');
          }
          render();
        });
      }
    });

    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-obs-action]') : null;
      if (!btn) return;
      var act = btn.dataset.obsAction;
      if (act === 'set-tab') {
        ui.tab = btn.dataset.tab || 'hires';
        render();
      } else if (act === 'refresh') {
        loadAll();
      } else if (act === 'close-modal') {
        closeModal();
      } else if (act === 'copy-url') {
        var u = btn.dataset.url || '';
        if (u && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(u).then(function () { showToast('Onboarding link copied!'); }).catch(function () { global.prompt('Copy link:', u); });
        }
      } else if (act === 'open-review') {
        ui.reuploadKind = '';
        ui.reuploadReason = '';
        ui.confirmActivate = false;
        var found = ui.sessions.find(function (x) { return x && x.id === btn.dataset.sid; });
        if (found) openReviewModal(found);
      } else if (act === 'open-reup') {
        ui.reuploadKind = btn.dataset.kind || '';
        ui.reuploadReason = '';
        var fs = ui.sessions.find(function (x) { return x && x.id === ui.selectedSessionId; });
        if (fs) openReviewModal(fs);
      } else if (act === 'cancel-reup') {
        ui.reuploadKind = '';
        ui.reuploadReason = '';
        var fs2 = ui.sessions.find(function (x) { return x && x.id === ui.selectedSessionId; });
        if (fs2) openReviewModal(fs2);
      } else if (act === 'pick-reup-reason') {
        ui.reuploadReason = btn.dataset.reason || '';
        var ri = document.getElementById('obs-reup-reason-inp');
        if (ri) ri.value = ui.reuploadReason;
      } else if (act === 'submit-reup') {
        var rSid0 = btn.dataset.sid;
        var rKind0 = btn.dataset.kind;
        var noteTxt = ((document.getElementById('obs-reup-reason-inp') || {}).value || ui.reuploadReason || '').trim();
        if (!noteTxt) return showToast('Please select a reason chip or type a note.');
        ui.reuploadKind = '';
        ui.reuploadReason = '';
        Solari.Store.verifyOnboardingDoc(rSid0, { kind: rKind0, decision: 'reupload_requested', note: noteTxt }).then(function (res) {
          showToast(res && res.ok ? 'Re-upload requested.' : ('Failed: ' + ((res && res.error) || 'Error')));
          loadAll();
        });
      } else if (act === 'reload-doc-url') {
        var rdSid = btn.dataset.sid;
        var rdKind = btn.dataset.kind;
        var rdKey = btn.dataset.key;
        btn.disabled = true;
        btn.textContent = '⏳ Loading…';
        Solari.Store.getSignedOnboardingDocUrl(rdKey).then(function (res) {
          var sObj = ui.sessions.find(function (x) { return x && x.id === rdSid; });
          if (res && res.ok && res.url && sObj) {
            sObj.signedDocs = sObj.signedDocs || {};
            if (rdKind === 'id_with_address') sObj.signedDocs.idWithAddressUrl = res.url;
            else sObj.signedDocs.photo2x2Url = res.url;
            ui.modalError = '';
            openReviewModal(sObj);
            showToast('Signed preview refreshed!');
          } else {
            ui.modalError = (res && res.error) || 'Could not reload signed document preview.';
            if (sObj) openReviewModal(sObj);
            showToast(ui.modalError);
          }
        });
      } else if (act === 'verify-doc') {
        var sid = btn.dataset.sid;
        var kind = btn.dataset.kind;
        var dec = btn.dataset.decision;
        ui.modalError = '';
        Solari.Store.verifyOnboardingDoc(sid, { kind: kind, decision: dec, note: '' }).then(function (res) {
          if (res && res.ok) {
            if (res.session) {
              var sIdx = ui.sessions.findIndex(function (x) { return x && x.id === sid; });
              if (sIdx !== -1) ui.sessions[sIdx] = Object.assign({}, ui.sessions[sIdx], res.session, { signedDocs: res.session.signedDocs || ui.sessions[sIdx].signedDocs });
            }
            showToast(res.syncedEmployee ? 'Document approved & synced to Employee Profile!' : 'Document approved!');
          } else {
            ui.modalError = (res && res.error) || 'Document approval failed.';
            showToast('Action failed: ' + ui.modalError);
          }
          loadAll();
        });
      } else if (act === 'reverify-ai') {
        var rvSid = btn.dataset.sid;
        ui.busyKey = 'rv_ai_' + rvSid;
        var curSess = ui.sessions.find(function (x) { return x && x.id === rvSid; });
        if (curSess) openReviewModal(curSess);
        Solari.Store.reverifyOnboardingSession(rvSid, { actionMode: 'ai_recheck' }).then(function (res) {
          ui.busyKey = '';
          if (res && res.ok) {
            showToast(res.verification && res.verification.passed ? 'AI Re-Verification passed!' : 'AI Re-Verification flagged items to review.');
          } else {
            showToast('AI Re-Verify failed: ' + ((res && res.error) || 'Error'));
          }
          loadAll();
        });
      } else if (act === 'reverify-reopen') {
        var roSid = btn.dataset.sid;
        btn.disabled = true;
        Solari.Store.reverifyOnboardingSession(roSid, { actionMode: 'reopen' }).then(function (res) {
          showToast(res && res.ok ? 'Verification reopened — you can re-approve or request re-upload.' : ('Failed: ' + ((res && res.error) || 'Error')));
          loadAll();
        });
      } else if (act === 'reverify-sync') {
        var sySid = btn.dataset.sid;
        btn.disabled = true;
        Solari.Store.reverifyOnboardingSession(sySid, { actionMode: 'sync_employee' }).then(function (res) {
          showToast(res && res.ok ? 'Synced updated requirements & avatar to Employee Profile!' : ('Sync failed: ' + ((res && res.error) || 'Error')));
          loadAll();
        });
      } else if (act === 'prompt-activate') {
        ui.confirmActivate = true;
        var fa = ui.sessions.find(function (x) { return x && x.id === btn.dataset.sid; });
        if (fa) openReviewModal(fa);
      } else if (act === 'cancel-activate') {
        ui.confirmActivate = false;
        var fa2 = ui.sessions.find(function (x) { return x && x.id === ui.selectedSessionId; });
        if (fa2) openReviewModal(fa2);
      } else if (act === 'confirm-activate') {
        var aSid = btn.dataset.sid;
        var aSess = ui.sessions.find(function (x) { return x && x.id === aSid; });
        var aIsPu = isProfileUpdateSession(aSess);
        ui.modalError = '';
        btn.disabled = true;
        btn.textContent = aIsPu ? '⏳ Syncing Profile…' : '⏳ Activating…';
        Solari.Store.activateOnboardingSession(aSid, { autoApproveDocs: true }).then(function (res) {
          ui.confirmActivate = false;
          if (res && res.ok) {
            if (res.session) {
              var aIdx = ui.sessions.findIndex(function (x) { return x && x.id === aSid; });
              if (aIdx !== -1) ui.sessions[aIdx] = Object.assign({}, ui.sessions[aIdx], res.session, { signedDocs: res.session.signedDocs || ui.sessions[aIdx].signedDocs });
            }
            showToast(aIsPu ? 'Profile & Policy synced to Employee Directory!' : 'Activated! Full ERP Employee created & Welcome Email dispatched.');
            loadAll();
          } else {
            ui.modalError = (res && res.error) || 'Sync/Activation failed.';
            if (aSess) openReviewModal(aSess);
            showToast((aIsPu ? 'Sync failed: ' : 'Activation failed: ') + ui.modalError);
          }
        });
      } else if (act === 'retry-rc') {
        var rSid = btn.dataset.sid;
        btn.disabled = true;
        Solari.Store.retryOnboardingRocketChat(rSid).then(function (res) {
          showToast(res && res.ok ? 'Rocket.Chat account provisioned!' : ('Rocket.Chat still pending: ' + ((res && res.rocketchat && res.rocketchat.error) || 'Unreachable')));
          loadAll();
        });
      } else if (act === 'add-policy') {
        syncStructuredPoliciesFromDom();
        ui.template.policyCards = ui.template.policyCards || [];
        ui.template.policyCards.push({ id: 'pol_' + Date.now().toString(36), title: (ui.template.policyCards.length + 1) + '. New Policy', summary: '' });
        render();
      } else if (act === 'remove-policy') {
        syncStructuredPoliciesFromDom();
        ui.template.policyCards.splice(Number(btn.dataset.idx), 1);
        render();
      } else if (act === 'toggle-adv-json') {
        syncStructuredPoliciesFromDom();
        ui.showAdvancedJson = !ui.showAdvancedJson;
        render();
      } else if (act === 'toggle-add-track') {
        ui.showAddTrackForm = !ui.showAddTrackForm;
        render();
      } else if (act === 'create-track') {
        var tid = ((document.getElementById('obs-new-track-id') || {}).value || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
        var tClient = ((document.getElementById('obs-new-track-client') || {}).value || '').trim() || 'Client';
        var tName = ((document.getElementById('obs-new-track-name') || {}).value || '').trim() || tid;
        if (!tid) return showToast('Enter a Track ID slug (e.g. acme-support).');
        ui.template.clientTracks = ui.template.clientTracks || [];
        if (ui.template.clientTracks.some(function (x) { return x.id === tid; })) return showToast('Track ID already exists.');
        ui.template.clientTracks.push({
          id: tid,
          client: tClient,
          name: tName,
          audioUrl: 'assets/onboarding-audio/mod4_client_ipermit.mp3',
          mediaType: 'audio/mpeg',
          voice: ui.settings.defaultVoice || 'Alnilam',
          script: 'Welcome to ' + tName + '.',
          channels: ['#general', '#announcements', '#attendance'],
          kpis: [],
          expectations: ['Follow approved SOPs and escalate blockers early.'],
          tools: [{ icon: '🎯', name: 'Solari Operations Hub', purpose: 'Daily queue & timekeeping' }]
        });
        ui.activeTrackId = tid;
        ui.showAddTrackForm = false;
        showToast('Created track "' + tName + '". Click Save Track to persist.');
        render();
      } else if (act === 'gen-tts') {
        var sc = btn.dataset.scope;
        var sl = btn.dataset.slot;
        var scriptEl = sc === 'base'
          ? document.querySelector('[data-obs-script="base:' + sl + '"]')
          : document.getElementById('obs-track-script');
        var voiceEl = sc === 'base'
          ? document.querySelector('[data-obs-voice="' + sl + '"]')
          : document.getElementById('obs-track-voice');
        var scriptTxt = scriptEl ? scriptEl.value.trim() : '';
        var voiceName = (voiceEl && voiceEl.value) || ui.settings.defaultVoice || 'Alnilam';
        if (!scriptTxt) return showToast('Enter a script before generating Gemini AI Voice.');
        ui.busyKey = 'tts_' + sl;
        render();
        Solari.Store.generateOnboardingTts({ slotKey: sl, script: scriptTxt, voice: voiceName }).then(function (res) {
          ui.busyKey = '';
          if (!res || !res.ok || !res.url) {
            showToast('Gemini TTS unavailable: ' + ((res && res.error) || 'Check GEMINI_API_KEY'));
          } else {
            if (sc === 'base') {
              ui.template.baseMedia[sl] = Object.assign({}, ui.template.baseMedia[sl] || { key: sl }, { url: res.url, mediaType: res.mediaType, voice: voiceName, script: scriptTxt });
            } else {
              var tr = (ui.template.clientTracks || []).find(function (x) { return x.id === sl; });
              if (tr) { tr.audioUrl = res.url; tr.mediaType = res.mediaType; tr.voice = voiceName; tr.script = scriptTxt; }
            }
            showToast('Generated Gemini Voice (' + voiceName + ') & saved to R2! Click Save to publish.');
          }
          render();
        });
      } else if (act === 'save-base-template') {
        var bm = ui.template.baseMedia || {};
        Object.keys(bm).forEach(function (k) {
          var ta = document.querySelector('[data-obs-script="base:' + k + '"]');
          var vs = document.querySelector('[data-obs-voice="' + k + '"]');
          if (ta) bm[k].script = ta.value;
          if (vs) bm[k].voice = vs.value;
        });
        if (ui.showAdvancedJson) {
          try {
            var pJson = document.getElementById('obs-policy-json');
            var sJson = document.getElementById('obs-sanctions-json');
            if (pJson) ui.template.policyCards = JSON.parse(pJson.value);
            if (sJson) ui.template.sanctionsGrid = JSON.parse(sJson.value);
          } catch (jErr) {
            return showToast('Invalid JSON: ' + jErr.message);
          }
        } else {
          syncStructuredPoliciesFromDom();
        }
        ui.busyKey = 'save_base';
        render();
        Solari.Store.saveOnboardingTemplate('base', {
          baseMedia: bm,
          policyCards: ui.template.policyCards,
          sanctionsGrid: ui.template.sanctionsGrid,
          mod1Quiz: ui.template.mod1Quiz,
          erpWalkthroughSlides: ui.template.erpWalkthroughSlides,
          policyVersion: ui.settings.policyVersion || ui.template.policyVersion
        }).then(function (res) {
          ui.busyKey = '';
          showToast(res && res.ok ? 'Saved Base Modules & Policies to KV!' : ('Save failed: ' + ((res && res.error) || 'Error')));
          render();
        });
      } else if (act === 'save-track-template') {
        var tr = (ui.template.clientTracks || []).find(function (x) { return x.id === ui.activeTrackId; });
        if (!tr) return;
        tr.voice = (document.getElementById('obs-track-voice') || {}).value || ui.settings.defaultVoice || 'Alnilam';
        tr.script = (document.getElementById('obs-track-script') || {}).value || '';
        tr.expectations = ((document.getElementById('obs-track-exps') || {}).value || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        tr.kpis = ((document.getElementById('obs-track-kpis') || {}).value || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        tr.tools = ((document.getElementById('obs-track-tools') || {}).value || '').split('\n').map(function (line) {
          var parts = line.split('|').map(function (p) { return p.trim(); });
          if (!parts.join('')) return null;
          return { icon: parts[0] || '🔧', name: parts[1] || parts[0] || 'Tool', purpose: parts[2] || '' };
        }).filter(Boolean);
        tr.channels = ((document.getElementById('obs-track-channels') || {}).value || '').split(',').map(function (l) { return l.trim(); }).filter(Boolean);
        Solari.Store.saveOnboardingTemplate(tr.id, tr).then(function (res) {
          showToast(res && res.ok ? ('Saved client track: ' + tr.name) : ('Save failed: ' + ((res && res.error) || 'Error')));
          render();
        });
      } else if (act === 'save-settings') {
        var actModeEl = document.querySelector('input[name="obs-act-mode"]:checked');
        var chMap = {};
        Array.prototype.forEach.call(document.querySelectorAll('[data-obs-ch-track]'), function (inp) {
          chMap[inp.dataset.obsChTrack] = inp.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
        });
        var nextCfg = {
          activationMode: actModeEl ? actModeEl.value : 'hr_verify',
          defaultVoice: (document.getElementById('obs-default-voice') || {}).value || 'Alnilam',
          policyVersion: (document.getElementById('obs-policy-version') || {}).value || '2026.12-v2',
          hrSupportEmail: (document.getElementById('obs-hr-email') || {}).value || 'jp@solaristaffing.com',
          retentionNote: (document.getElementById('obs-retention-note') || {}).value || '',
          clientChannels: chMap
        };
        Solari.Store.saveOnboardingSettings(nextCfg).then(function (res) {
          if (res && res.ok && res.settings) ui.settings = res.settings;
          showToast(res && res.ok ? 'Onboarding settings saved!' : ('Save failed: ' + ((res && res.error) || 'Error')));
          render();
        });
      }
    });
  }

  function startStudio() {
    var envBadge = document.getElementById('studio-env-badge');
    if (envBadge) envBadge.textContent = global.SOLARI_ENV === 'prod' ? 'PRODUCTION' : 'QA SANDBOX';
    var backHref = global.SOLARI_ENV === 'prod' ? 'index.html' : 'qa.html';
    var b1 = document.getElementById('studio-back-link');
    var b2 = document.getElementById('studio-erp-btn');
    if (b1) b1.href = backHref;
    if (b2) b2.href = backHref;

    var params = new URLSearchParams((global.location && global.location.search) || '');
    if (params.get('session')) ui.selectedSessionId = params.get('session');
    if (params.get('tab')) ui.tab = params.get('tab');

    bindEvents();

    function initAfterAuth() {
      var emp = Solari.Store && Solari.Store.getActiveEmployee ? Solari.Store.getActiveEmployee() : null;
      var chip = document.getElementById('studio-user-chip');
      if (chip && emp) { chip.textContent = emp.name; chip.hidden = false; }
      var canAccess = !emp || (Solari.Store.isSupervisorOrUp && Solari.Store.isSupervisorOrUp()) || (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp());
      ui.accessDenied = !canAccess;
      loadAll();
    }

    if (global.SOLARI_REQUIRE_AUTH && Solari.Auth && typeof Solari.Auth.init === 'function') {
      var autoRetriedCloud = false;
      if (Solari.Store && typeof Solari.Store.subscribe === 'function') {
        Solari.Store.subscribe(function () {
          if (!autoRetriedCloud && !ui.cloudSessionsLoaded && !ui.loading && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()) {
            autoRetriedCloud = true;
            initAfterAuth();
          }
        });
      }
      Solari.Auth.init().then(function () {
        var signoutBtn = document.getElementById('btn-studio-signout');
        if (signoutBtn) {
          signoutBtn.hidden = false;
          signoutBtn.onclick = function () { if (Solari.Auth.signOut) Solari.Auth.signOut(); };
        }
        var fetchProm = (Solari.Store && typeof Solari.Store.fetchCloudState === 'function' && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled())
          ? Solari.Store.fetchCloudState()
          : Promise.resolve(null);
        Promise.resolve(fetchProm).then(initAfterAuth).catch(initAfterAuth);
      }).catch(initAfterAuth);
    } else {
      initAfterAuth();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startStudio);
  } else {
    startStudio();
  }
})(window);
