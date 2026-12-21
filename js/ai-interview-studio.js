(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var LOCAL_TPL_KEY = 'solari_ai_interview_templates_v1_' + (global.SOLARI_ENV || 'qa');

  var studioState = {
    tab: 'banks', // 'banks' | 'sessions' | 'reviews'
    activeLevel: 'agent', // 'agent' | 'supervisor' | 'manager'
    templates: [],
    cloudSessions: [],
    loadingTemplates: false,
    loadingSessions: false,
    savingTrack: false,
    uploadingSlot: '',
    previewSlots: {},
    sessionSearch: '',
    sessionLevelFilter: 'all',
    sessionStatusFilter: 'all',
    highlightSessionId: '',
    accessDenied: false,
    ready: false
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    var host = document.getElementById('studio-toast-container');
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = String(msg || '');
    host.appendChild(el);
    global.setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3600);
  }

  function copyText(text, label) {
    var val = String(text || '').trim();
    if (!val) return showToast('Nothing to copy.');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(function () {
        showToast('Copied ' + (label || 'text') + ' to clipboard!');
      }).catch(function () {
        global.prompt('Copy ' + (label || 'value') + ':', val);
      });
    } else {
      global.prompt('Copy ' + (label || 'value') + ':', val);
    }
  }

  function openStudioModal(title, bodyHtml) {
    var bd = document.getElementById('studio-modal-backdrop');
    var tEl = document.getElementById('studio-modal-title');
    var bEl = document.getElementById('studio-modal-body');
    if (tEl) tEl.textContent = title || '';
    if (bEl) bEl.innerHTML = bodyHtml || '';
    if (bd) bd.hidden = false;
  }

  function closeStudioModal() {
    var bd = document.getElementById('studio-modal-backdrop');
    if (bd) bd.hidden = true;
  }

  function loadLocalTemplates() {
    var defaults = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.cloneDefaults)
      ? Solari.AiInterviewSeeds.cloneDefaults()
      : [];
    try {
      var raw = global.localStorage && global.localStorage.getItem(LOCAL_TPL_KEY);
      if (!raw) return defaults;
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || !parsed.length) return defaults;
      return defaults.map(function (def) {
        var found = parsed.find(function (t) { return t && (t.id === def.id || t.level === def.level); });
        return found ? Object.assign({}, def, found) : def;
      });
    } catch (e) {
      return defaults;
    }
  }

  function saveLocalTemplates(list) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(LOCAL_TPL_KEY, JSON.stringify(list || []));
      }
    } catch (e) {}
  }

  function getActiveTemplate() {
    var found = (studioState.templates || []).find(function (t) { return t && t.level === studioState.activeLevel; });
    return found || studioState.templates[0] || null;
  }

  function getSharedClipUrl(tpl, key) {
    if (!tpl) return '';
    if (key === 'welcome') return tpl.welcomeVideoUrl || '';
    if (key === 'listening_loop') return tpl.listeningLoopUrl || '';
    if (key === 'transition_1') return (tpl.transitionVideoUrls && tpl.transitionVideoUrls[0]) || '';
    if (key === 'transition_2') return (tpl.transitionVideoUrls && tpl.transitionVideoUrls[1]) || '';
    if (key === 'transition_3') return (tpl.transitionVideoUrls && tpl.transitionVideoUrls[2]) || '';
    if (key === 'outro') return tpl.outroVideoUrl || '';
    return '';
  }

  function setSharedClipUrlAllTracks(key, url) {
    var clean = String(url || '').trim();
    (studioState.templates || []).forEach(function (tpl) {
      if (!tpl) return;
      if (!Array.isArray(tpl.transitionVideoUrls)) tpl.transitionVideoUrls = ['', '', ''];
      if (key === 'welcome') tpl.welcomeVideoUrl = clean;
      else if (key === 'listening_loop') tpl.listeningLoopUrl = clean;
      else if (key === 'transition_1') tpl.transitionVideoUrls[0] = clean;
      else if (key === 'transition_2') tpl.transitionVideoUrls[1] = clean;
      else if (key === 'transition_3') tpl.transitionVideoUrls[2] = clean;
      else if (key === 'outro') tpl.outroVideoUrl = clean;
    });
  }

  function getMergedSessions() {
    var state = (Solari.Store && Solari.Store.getState) ? Solari.Store.getState() : { candidates: [], requisitions: [] };
    var reqs = state.requisitions || [];
    var cands = state.candidates || [];
    var byId = {};
    var list = [];

    (studioState.cloudSessions || []).forEach(function (s) {
      if (!s || !s.id) return;
      var item = {
        id: s.id,
        candidateId: s.candidate_id || s.candidateId || '',
        candidateName: s.candidate_name || s.candidateName || 'Applicant',
        candidateEmail: s.candidate_email || s.candidateEmail || '',
        roleApplied: s.role_applied || s.roleApplied || 'Open Role',
        client: s.client || 'Solari Staffing',
        level: s.level || 'agent',
        inviteToken: s.invite_token || s.inviteToken || '',
        inviteUrl: s.invite_url || s.inviteUrl || '',
        status: s.status || 'invited',
        createdAt: s.created_at || s.invitedAt || '',
        completedAt: s.completed_at || s.completedAt || null,
        overallScore: s.overall_score != null ? s.overall_score : (s.overallScore != null ? s.overallScore : null),
        recommendation: s.ai_recommendation || s.recommendation || null,
        summary: s.ai_summary || s.summary || '',
        salaryExtracted: s.salary_extracted || s.salaryExtracted || '',
        startDateExtracted: s.start_date_extracted || s.startDateExtracted || '',
        tabSwitchCount: Number(s.tab_switch_count || s.tabSwitchCount || 0),
        emailSent: Boolean(s.email_sent || s.emailSent),
        source: 'cloud'
      };
      byId[item.id] = item;
      list.push(item);
    });

    cands.forEach(function (c) {
      if (!c || !c.aiInterview || !c.aiInterview.sessionId) return;
      var ai = c.aiInterview;
      var req = reqs.find(function (r) { return r && r.id === c.reqId; }) || null;
      var existing = byId[ai.sessionId];
      if (existing) {
        if (!existing.candidateEmail && c.email) existing.candidateEmail = c.email;
        if (ai.emailSent) existing.emailSent = true;
        existing.stage = c.stage || '';
        return;
      }
      var merged = {
        id: ai.sessionId,
        candidateId: c.id,
        candidateName: c.name || 'Applicant',
        candidateEmail: c.email || '',
        roleApplied: (req && req.title) || c.roleApplied || 'General Pool',
        client: (req && req.client) || c.client || 'Solari Staffing',
        level: ai.level || 'agent',
        inviteToken: ai.inviteToken || '',
        inviteUrl: ai.inviteUrl || '',
        status: ai.status || 'invited',
        createdAt: ai.invitedAt || '',
        completedAt: ai.completedAt || null,
        overallScore: ai.overallScore != null ? ai.overallScore : null,
        recommendation: ai.recommendation || null,
        summary: ai.summary || '',
        salaryExtracted: ai.salaryExtracted || '',
        startDateExtracted: ai.startDateExtracted || '',
        tabSwitchCount: Number(ai.tabSwitchCount || 0),
        emailSent: Boolean(ai.emailSent),
        stage: c.stage || '',
        source: 'erp-candidate'
      };
      byId[merged.id] = merged;
      list.push(merged);
    });

    list.sort(function (a, b) {
      return (Date.parse(b.createdAt || '') || 0) - (Date.parse(a.createdAt || '') || 0);
    });
    return list;
  }

  function formatStatusPill(st, score) {
    var low = String(st || 'invited').toLowerCase();
    if (low === 'scored' && score != null) {
      var cls = Number(score) >= 3.5 ? 'status-in' : (Number(score) >= 2.8 ? 'status-break' : 'status-late');
      return '<span class="status-pill ' + cls + '">Scored · ' + Number(score).toFixed(1) + '/5</span>';
    }
    if (low === 'completed') return '<span class="status-pill status-in">Completed</span>';
    if (low === 'in_progress') return '<span class="status-pill status-break">In Progress</span>';
    if (low === 'expired') return '<span class="status-pill status-out">Expired</span>';
    return '<span class="status-pill status-billable">Invited</span>';
  }

  function formatShortDate(iso) {
    if (!iso) return '—';
    var ms = Date.parse(iso);
    if (!ms) return String(iso).slice(0, 10);
    try {
      return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return String(iso).slice(0, 16);
    }
  }

  function canAccessStudio() {
    if (global.SOLARI_REQUIRE_AUTH !== true) return true;
    if (!Solari.Store) return false;
    return Boolean(
      (Solari.Store.hasPermission && (Solari.Store.hasPermission('manage_recruitment') || Solari.Store.hasPermission('add_users'))) ||
      (Solari.Store.isManagerOrUp && Solari.Store.isManagerOrUp()) ||
      (Solari.Store.isAdminOrCeo && Solari.Store.isAdminOrCeo())
    );
  }

  function renderBanksTab() {
    var tpl = getActiveTemplate();
    if (!tpl) return '<div class="card"><div class="empty-state">No interview templates loaded.</div></div>';
    var sharedDefs = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.SHARED_CLIPS) || [];
    var sharedReadyCount = sharedDefs.filter(function (sc) { return Boolean(getSharedClipUrl(tpl, sc.key)); }).length;
    var qReadyCount = (tpl.questions || []).filter(function (q) { return Boolean(q && q.avatarVideoUrl); }).length;
    var totalQ = (tpl.questions || []).length;

    var trackButtonsHtml = (studioState.templates || []).map(function (t) {
      var qCount = (t.questions || []).length;
      var qDone = (t.questions || []).filter(function (q) { return Boolean(q && q.avatarVideoUrl); }).length;
      var lbl = t.level === 'agent' ? 'Agent' : (t.level === 'supervisor' ? 'Supervisor / TL' : 'Manager / Ops Mgr');
      return '<button type="button" class="studio-track-btn' + (t.level === studioState.activeLevel ? ' active' : '') + '" data-action="studio-select-level" data-level="' + esc(t.level) + '">' +
        '<span>' + esc(lbl) + '</span>' +
        '<span class="status-pill ' + (qDone === qCount ? 'status-in' : 'status-out') + '" style="font-size:10px; padding:1px 6px;">' + qDone + '/' + qCount + ' clips</span>' +
      '</button>';
    }).join('');

    var sharedCardsHtml = sharedDefs.map(function (sc) {
      var curUrl = getSharedClipUrl(tpl, sc.key);
      var slotKey = 'shared_' + sc.key;
      var isUploading = studioState.uploadingSlot === slotKey;
      var isPreview = Boolean(studioState.previewSlots[slotKey]);
      return '<div class="studio-clip-card ' + (curUrl ? 'is-ready' : 'is-missing') + '">' +
        '<div class="studio-clip-head">' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<strong style="font-size:13px;">' + esc(sc.label) + '</strong>' +
            '<code style="font-size:11px;">' + esc(sc.filename) + '</code>' +
            '<span class="status-pill status-out" style="font-size:10px;">' + esc(sc.targetLength) + '</span>' +
          '</div>' +
          '<span class="status-pill ' + (curUrl ? 'status-in' : 'status-break') + '" style="font-size:10px;">' + (curUrl ? '✓ Attached' : 'Pending MP4') + '</span>' +
        '</div>' +
        '<div class="studio-script-box">' + esc(sc.spokenScript) + '</div>' +
        '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
          '<input type="url" class="input studio-shared-url-input" data-shared-key="' + esc(sc.key) + '" value="' + esc(curUrl) + '" placeholder="Paste MP4 URL or upload ' + esc(sc.filename) + '..." style="flex:1 1 200px; font-size:11.5px; padding:5px 8px;" />' +
          '<label class="btn btn-secondary btn-xs" style="cursor:pointer; margin:0;">' +
            (isUploading ? '⏳ Uploading…' : '⬆ Upload MP4') +
            '<input type="file" accept="video/mp4,video/webm,video/*" class="studio-clip-file-input" data-slot-kind="shared" data-shared-key="' + esc(sc.key) + '" data-filename="' + esc(sc.filename) + '" hidden' + (isUploading ? ' disabled' : '') + ' />' +
          '</label>' +
          (curUrl ? '<button type="button" class="btn btn-ghost btn-xs" data-action="studio-toggle-preview" data-slot="' + esc(slotKey) + '">' + (isPreview ? 'Hide Video' : '▶ Preview') + '</button>' : '') +
        '</div>' +
        (curUrl && isPreview ? '<video class="studio-video-preview" controls preload="metadata" src="' + esc(curUrl) + '"></video>' : '') +
      '</div>';
    }).join('');

    var questionCardsHtml = (tpl.questions || []).map(function (q, idx) {
      var slotKey = tpl.level + '_' + q.id;
      var isUploading = studioState.uploadingSlot === slotKey;
      var isPreview = Boolean(studioState.previewSlots[slotKey]);
      return '<div class="studio-q-card ' + (q.avatarVideoUrl ? 'is-ready' : '') + '">' +
        '<div class="studio-q-head">' +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<span class="studio-q-num">' + (idx + 1) + '</span>' +
            '<input type="text" class="input studio-q-topic" data-q-idx="' + idx + '" value="' + esc(q.topic) + '" style="font-weight:700; font-size:13px; width:260px; padding:4px 8px;" aria-label="Question Topic" />' +
            '<code style="font-size:11px;">' + esc(q.filename || (q.id + '.mp4')) + '</code>' +
            '<span class="status-pill ' + (q.avatarVideoUrl ? 'status-in' : 'status-out') + '" style="font-size:10px;">' + (q.avatarVideoUrl ? '✓ MP4 Ready' : 'No MP4 Yet') + '</span>' +
          '</div>' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            '<label style="display:inline-flex; align-items:center; gap:4px; font-size:11.5px; color:var(--text-secondary);">Prep (s): <input type="number" min="5" max="120" class="input tabular studio-q-prep" data-q-idx="' + idx + '" value="' + esc(q.prepSeconds) + '" style="width:62px; padding:3px 6px; font-size:12px;" /></label>' +
            '<label style="display:inline-flex; align-items:center; gap:4px; font-size:11.5px; color:var(--text-secondary);">Answer (s): <input type="number" min="15" max="300" class="input tabular studio-q-resp" data-q-idx="' + idx + '" value="' + esc(q.responseSeconds) + '" style="width:66px; padding:3px 6px; font-size:12px;" /></label>' +
          '</div>' +
        '</div>' +
        '<textarea class="textarea studio-q-text" data-q-idx="' + idx + '" rows="2" style="font-size:12.5px;" placeholder="Spoken avatar question script...">' + esc(q.questionText) + '</textarea>' +
        '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
          '<input type="url" class="input studio-q-url" data-q-idx="' + idx + '" value="' + esc(q.avatarVideoUrl || '') + '" placeholder="Paste avatar MP4 URL or upload ' + esc(q.filename || (q.id + '.mp4')) + '..." style="flex:1 1 240px; font-size:11.5px; padding:5px 8px;" />' +
          '<label class="btn btn-secondary btn-xs" style="cursor:pointer; margin:0;">' +
            (isUploading ? '⏳ Uploading…' : '⬆ Upload MP4') +
            '<input type="file" accept="video/mp4,video/webm,video/*" class="studio-clip-file-input" data-slot-kind="question" data-q-idx="' + idx + '" data-filename="' + esc(q.filename || (q.id + '.mp4')) + '" hidden' + (isUploading ? ' disabled' : '') + ' />' +
          '</label>' +
          (q.avatarVideoUrl ? '<button type="button" class="btn btn-ghost btn-xs" data-action="studio-toggle-preview" data-slot="' + esc(slotKey) + '">' + (isPreview ? 'Hide Video' : '▶ Preview') + '</button>' : '') +
        '</div>' +
        (q.avatarVideoUrl && isPreview ? '<video class="studio-video-preview" controls preload="metadata" src="' + esc(q.avatarVideoUrl) + '"></video>' : '') +
      '</div>';
    }).join('');

    var rubricCardsHtml = (tpl.rubricCriteria || []).map(function (rc) {
      return '<div class="studio-rubric-tile">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:4px;">' +
          '<strong style="font-size:12.5px;">' + esc(rc.name) + '</strong>' +
          '<span class="status-pill status-billable tabular" style="font-size:10.5px;">' + esc(rc.weight) + '%</span>' +
        '</div>' +
        '<div style="font-size:11.5px; color:var(--text-secondary); line-height:1.4;">' + esc(rc.description) + '</div>' +
      '</div>';
    }).join('');

    return '' +
      '<div class="card">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px;">' +
          '<div class="studio-track-pills">' + trackButtonsHtml + '</div>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
            '<a href="interview.html?demo=' + esc(tpl.level) + '" target="_blank" rel="noopener noreferrer" class="btn btn-emerald btn-xs">▶ Test Room (' + esc(tpl.level.toUpperCase()) + ' Demo) ↗</a>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="studio-reset-track">↻ Reset Track Defaults</button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="studio-save-track"' + (studioState.savingTrack ? ' disabled' : '') + '>' +
              (studioState.savingTrack ? '⏳ Saving…' : '💾 Save Track &amp; Shared Clips') +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="studio-readiness-bar">' +
          '<div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap; font-size:12.5px;">' +
            '<strong>' + esc(tpl.title) + '</strong>' +
            '<span class="muted">Est. ' + esc(tpl.estimatedMinutes || '10–14 mins') + '</span>' +
            '<span class="status-pill ' + (sharedReadyCount === sharedDefs.length ? 'status-in' : 'status-break') + ' tabular">Shared Clips: ' + sharedReadyCount + ' / ' + sharedDefs.length + '</span>' +
            '<span class="status-pill ' + (qReadyCount === totalQ ? 'status-in' : 'status-break') + ' tabular">Track Questions: ' + qReadyCount + ' / ' + totalQ + '</span>' +
          '</div>' +
          '<span style="font-size:11.5px; color:var(--text-muted);">Recommended: <strong>720p MP4 (H.264 + AAC)</strong> · Keep clips under <strong>5–10 MB</strong> for fast candidate playback.</span>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title" style="margin:0;">🎞 Shared Reusable Avatar Clips (Record Once, Used Across All 3 Tracks)</h2>' +
            '<p style="font-size:12px; color:var(--text-muted); margin:2px 0 0;">Upload once with the same AI avatar so Welcome, Silent Listening Loop, Transitions, and Outro stay seamless across Agent, Supervisor, and Manager interviews.</p>' +
          '</div>' +
        '</div>' +
        '<div class="studio-shared-grid">' + sharedCardsHtml + '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title" style="margin:0;">🎙 ' + esc(tpl.title) + ' — Questions &amp; Timers (' + totalQ + ')</h2>' +
            '<p style="font-size:12px; color:var(--text-muted); margin:2px 0 0;">Customize spoken scripts, prep countdowns, response limits, and upload per-question MP4 clips.</p>' +
          '</div>' +
          '<button type="button" class="btn btn-primary btn-xs" data-action="studio-save-track"' + (studioState.savingTrack ? ' disabled' : '') + '>💾 Save Changes</button>' +
        '</div>' +
        '<div class="studio-q-list">' + questionCardsHtml + '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<div>' +
            '<h2 class="card-title" style="margin:0;">🧠 Gemini 2.5 Flash Scoring Rubric (1–5 Scale)</h2>' +
            '<p style="font-size:12px; color:var(--text-muted); margin:2px 0 0;">Used automatically in Pass 3 to transcribe and score every applicant response on a 1.0–5.0 weighted scale.</p>' +
          '</div>' +
        '</div>' +
        '<div class="studio-rubric-grid">' + rubricCardsHtml + '</div>' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="studio-rubric-prompt">Editable Gemini Rubric Prompt</label>' +
          '<textarea id="studio-rubric-prompt" class="textarea" rows="5" style="font-size:12px;">' + esc(tpl.rubricPrompt || '') + '</textarea>' +
        '</div>' +
      '</div>';
  }

  function renderSessionsTab() {
    var all = getMergedSessions();
    var q = String(studioState.sessionSearch || '').trim().toLowerCase();
    var lvl = studioState.sessionLevelFilter || 'all';
    var stF = studioState.sessionStatusFilter || 'all';
    var filtered = all.filter(function (s) {
      if (lvl !== 'all' && String(s.level || '').toLowerCase() !== lvl) return false;
      if (stF !== 'all' && String(s.status || '').toLowerCase() !== stF) return false;
      if (q) {
        var hay = [s.candidateName, s.candidateEmail, s.roleApplied, s.client, s.id, s.inviteToken].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var rowsHtml = filtered.map(function (s) {
      var isHi = studioState.highlightSessionId && studioState.highlightSessionId === s.id;
      var lvlLbl = s.level === 'manager' ? 'Manager' : (s.level === 'supervisor' ? 'Supervisor' : 'Agent');
      return '<tr class="' + (isHi ? 'studio-session-highlight' : '') + '">' +
        '<td>' +
          '<strong>' + esc(s.candidateName) + '</strong>' +
          '<div class="muted" style="font-size:11px;">' + esc(s.candidateEmail || 'No email') + '</div>' +
          '<div style="font-size:11px; color:var(--text-secondary);">' + esc(s.roleApplied) + ' · ' + esc(s.client) + '</div>' +
        '</td>' +
        '<td><span class="status-pill status-out" style="font-size:10.5px;">' + esc(lvlLbl) + '</span></td>' +
        '<td>' + formatStatusPill(s.status, s.overallScore) +
          (s.emailSent ? '<div style="font-size:10.5px; color:var(--emerald); margin-top:3px;">✉️ Invite Emailed</div>' : '') +
        '</td>' +
        '<td class="tabular" style="font-size:11.5px;">' + esc(formatShortDate(s.createdAt)) + '<div class="muted"><code>' + esc(s.id) + '</code></div></td>' +
        '<td style="max-width:260px;">' +
          '<div style="font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="' + esc(s.inviteUrl) + '"><code>' + esc(s.inviteUrl || '—') + '</code></div>' +
        '</td>' +
        '<td style="text-align:right; white-space:nowrap;">' +
          '<div style="display:flex; gap:5px; justify-content:flex-end; flex-wrap:wrap;">' +
            (s.inviteUrl ? '<a href="' + esc(s.inviteUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">🎥 Open Room ↗</a>' : '') +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="studio-copy-link" data-url="' + esc(s.inviteUrl) + '">📋 Copy Link</button>' +
            (s.candidateId && s.candidateEmail
              ? '<button type="button" class="btn btn-emerald btn-xs" data-action="studio-email-invite" data-cand-id="' + esc(s.candidateId) + '">' + (s.emailSent ? '✉️ Resend' : '✉️ Email') + '</button>'
              : '') +
          '</div>' +
        '</td>' +
      '</tr>';
    }).join('');

    return '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:10px;">' +
        '<div>' +
          '<h2 class="card-title" style="margin:0;">📨 Invites &amp; Active Interview Sessions (' + filtered.length + ' of ' + all.length + ')</h2>' +
          '<p style="font-size:12px; color:var(--text-muted); margin:2px 0 0;">Synced directly with HR Hub → Recruitment Hub candidates. Generate links here or inside any Candidate Details modal after resume review.</p>' +
        '</div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-action="studio-refresh-all">↻ Refresh Sync</button>' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="studio-open-new-invite">+ Generate Applicant Invite</button>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:12px;">' +
        '<input type="search" id="studio-session-search" class="input" style="flex:1 1 220px; padding:6px 10px; font-size:12.5px;" placeholder="Search candidate, email, role, session ID..." value="' + esc(studioState.sessionSearch) + '" />' +
        '<select id="studio-session-level" class="select" style="width:auto; padding:6px 10px; font-size:12px;">' +
          '<option value="all"' + (lvl === 'all' ? ' selected' : '') + '>All Levels</option>' +
          '<option value="agent"' + (lvl === 'agent' ? ' selected' : '') + '>Agent</option>' +
          '<option value="supervisor"' + (lvl === 'supervisor' ? ' selected' : '') + '>Supervisor</option>' +
          '<option value="manager"' + (lvl === 'manager' ? ' selected' : '') + '>Manager</option>' +
        '</select>' +
        '<select id="studio-session-status" class="select" style="width:auto; padding:6px 10px; font-size:12px;">' +
          '<option value="all"' + (stF === 'all' ? ' selected' : '') + '>All Statuses</option>' +
          '<option value="invited"' + (stF === 'invited' ? ' selected' : '') + '>Invited</option>' +
          '<option value="in_progress"' + (stF === 'in_progress' ? ' selected' : '') + '>In Progress</option>' +
          '<option value="completed"' + (stF === 'completed' ? ' selected' : '') + '>Completed</option>' +
          '<option value="scored"' + (stF === 'scored' ? ' selected' : '') + '>Scored</option>' +
          '<option value="expired"' + (stF === 'expired' ? ' selected' : '') + '>Expired</option>' +
        '</select>' +
      '</div>' +
      '<div class="table-wrap">' +
        '<table>' +
          '<thead><tr><th>Candidate &amp; Role</th><th>Track</th><th>Status</th><th>Created / Session</th><th>Interview Link</th><th style="text-align:right;">Actions</th></tr></thead>' +
          '<tbody>' + (rowsHtml || '<tr><td colspan="6" class="empty-state" style="padding:26px;">No AI interview invites generated yet. Click <strong>+ Generate Applicant Invite</strong> above or open any candidate in Recruitment Hub → Details.</td></tr>') + '</tbody>' +
        '</table>' +
      '</div>' +
    '</div>';
  }

  function renderReviewsTab() {
    var completed = getMergedSessions().filter(function (s) {
      return s.status === 'completed' || s.status === 'scored';
    });
    return '<div class="card">' +
      '<div class="card-header">' +
        '<div>' +
          '<h2 class="card-title" style="margin:0;">⭐ Completed Reviews &amp; Gemini Scorecards (' + completed.length + ')</h2>' +
          '<p style="font-size:12px; color:var(--text-muted); margin:2px 0 0;">Full video playback, per-question verbatim transcripts, Gemini 2.5 Flash weighted scoring, and ERP Shortlist/Reject actions activate in Pass 3.</p>' +
        '</div>' +
        '<span class="status-pill status-billable">Pass 3 Ready</span>' +
      '</div>' +
      '<div class="studio-pass3-card">' +
        '<div style="font-size:14px; font-weight:800; margin-bottom:6px;">🎬 Pass 2 Active · Public Interview Room Live (Ready for Pass 3 Gemini Scoring)</div>' +
        '<p style="font-size:12.5px; color:var(--text-secondary); margin:0 0 12px; line-height:1.5;">' +
          'Candidates can now complete full webcam &amp; microphone interviews via <code>interview.html</code> with per-question private R2 recording storage. Completed interviews (' + completed.length + ' ready) will get automated Gemini 2.5 Flash scoring &amp; playback in Pass 3:' +
        '</p>' +
        '<div class="grid-2" style="gap:10px; font-size:12px;">' +
          '<div class="studio-rubric-tile"><strong>📹 Signed-URL Video Playback</strong><div class="muted" style="margin-top:3px;">Stream private per-question applicant recordings securely with 30–60 day R2 lifecycle retention.</div></div>' +
          '<div class="studio-rubric-tile"><strong>🧠 Gemini 2.5 Flash Rubric Scorecard</strong><div class="muted" style="margin-top:3px;">Weighted rubric breakdown, verbatim transcripts, strengths, concerns, and Strong Pass / Pass / Review / Reject badges.</div></div>' +
          '<div class="studio-rubric-tile"><strong>💰 Auto-Extracted Salary &amp; Start Date</strong><div class="muted" style="margin-top:3px;">Highlights Q7 compensation expectations &amp; availability plus silent tab-switch integrity count.</div></div>' +
          '<div class="studio-rubric-tile"><strong>🔄 1-Click ERP Recruitment Sync</strong><div class="muted" style="margin-top:3px;">Shortlist (move to Interview stage), Reject, and sync recruiter notes back into HR Hub → Recruitment Hub.</div></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function renderStudio() {
    var root = document.getElementById('studio-root');
    if (!root) return;

    var envBadge = document.getElementById('studio-env-badge');
    var backLink = document.getElementById('studio-back-link');
    var erpBtn = document.getElementById('studio-erp-btn');
    var isProd = global.SOLARI_ENV === 'prod';
    if (envBadge) {
      envBadge.textContent = isProd ? 'PRODUCTION' : 'QA SANDBOX';
      envBadge.classList.toggle('is-prod', isProd);
    }
    var homeHref = isProd ? 'index.html' : 'qa.html';
    if (backLink) backLink.href = homeHref;
    if (erpBtn) erpBtn.href = homeHref;

    var userChip = document.getElementById('studio-user-chip');
    var signOutBtn = document.getElementById('btn-studio-signout');
    var activeEmp = (Solari.Store && Solari.Store.getActiveEmployee) ? Solari.Store.getActiveEmployee() : null;
    if (userChip && activeEmp) {
      userChip.textContent = activeEmp.name + ' · ' + ((activeEmp.roles && activeEmp.roles[0]) || activeEmp.role || 'Staff');
      userChip.hidden = false;
    }
    if (signOutBtn) {
      signOutBtn.hidden = global.SOLARI_REQUIRE_AUTH !== true;
    }

    if (studioState.accessDenied || !canAccessStudio()) {
      root.innerHTML = '<div class="card" style="max-width:560px; margin:40px auto; text-align:center; padding:28px;">' +
        '<h2 style="margin:0 0 8px;">HR / Manager Access Required</h2>' +
        '<p class="muted" style="font-size:13px; margin:0 0 16px;">Solari AI Interview Studio is restricted to HR, Recruitment Managers, Directors, Executives, and Admins.</p>' +
        '<a href="' + esc(homeHref) + '" class="btn btn-primary btn-sm">← Return to Solari ERP</a>' +
      '</div>';
      return;
    }

    var sessions = getMergedSessions();
    var invitedCount = sessions.filter(function (s) { return s.status === 'invited' || s.status === 'in_progress'; }).length;
    var completedCount = sessions.filter(function (s) { return s.status === 'completed' || s.status === 'scored'; }).length;
    var tpl = getActiveTemplate();
    var sharedDefs = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.SHARED_CLIPS) || [];
    var sharedReady = tpl ? sharedDefs.filter(function (sc) { return Boolean(getSharedClipUrl(tpl, sc.key)); }).length : 0;
    var allQCount = (studioState.templates || []).reduce(function (sum, t) { return sum + ((t && t.questions) ? t.questions.length : 0); }, 0);
    var allQReady = (studioState.templates || []).reduce(function (sum, t) {
      return sum + ((t && t.questions) ? t.questions.filter(function (q) { return Boolean(q && q.avatarVideoUrl); }).length : 0);
    }, 0);

    var tabContent = studioState.tab === 'sessions'
      ? renderSessionsTab()
      : (studioState.tab === 'reviews' ? renderReviewsTab() : renderBanksTab());

    root.innerHTML = '' +
      '<div class="studio-kpi-grid">' +
        '<div class="card kpi-card" style="margin:0;"><div class="kpi-label">Active Tracks</div><div class="kpi-value tabular">' + (studioState.templates || []).length + '</div><div class="kpi-meta">Agent · Supervisor · Manager</div></div>' +
        '<div class="card kpi-card" style="margin:0;"><div class="kpi-label">Avatar Clips Uploaded</div><div class="kpi-value tabular">' + (sharedReady + allQReady) + ' / ' + (sharedDefs.length + allQCount) + '</div><div class="kpi-meta">' + sharedReady + '/6 shared · ' + allQReady + '/' + allQCount + ' questions</div></div>' +
        '<div class="card kpi-card" style="margin:0;"><div class="kpi-label">Active Invites</div><div class="kpi-value tabular">' + invitedCount + '</div><div class="kpi-meta">' + sessions.length + ' total sessions</div></div>' +
        '<div class="card kpi-card" style="margin:0;"><div class="kpi-label">Completed Reviews</div><div class="kpi-value tabular">' + completedCount + '</div><div class="kpi-meta">Pass 3 Gemini Scorecards</div></div>' +
      '</div>' +

      '<div class="studio-nav-bar">' +
        '<div class="am-tabs" style="margin:0;">' +
          '<button type="button" class="am-tab' + (studioState.tab === 'banks' ? ' active' : '') + '" data-action="studio-tab" data-tab="banks">🎬 Question Banks (Agent / Sup / Mgr)</button>' +
          '<button type="button" class="am-tab' + (studioState.tab === 'sessions' ? ' active' : '') + '" data-action="studio-tab" data-tab="sessions">📨 Invites &amp; Active Sessions (' + sessions.length + ')</button>' +
          '<button type="button" class="am-tab' + (studioState.tab === 'reviews' ? ' active' : '') + '" data-action="studio-tab" data-tab="reviews">⭐ Completed Reviews (' + completedCount + ')</button>' +
        '</div>' +
        '<div style="font-size:12px; color:var(--text-muted);">' +
          (Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled()
            ? '🟢 Connected to Solari Cloud API (QA Isolated)'
            : '🟡 Local Sandbox Storage Mode') +
        '</div>' +
      '</div>' +

      tabContent;
  }

  function syncDraftInputsToActiveTemplate() {
    var tpl = getActiveTemplate();
    if (!tpl) return;
    document.querySelectorAll('.studio-shared-url-input').forEach(function (inp) {
      var k = inp.getAttribute('data-shared-key');
      if (k) setSharedClipUrlAllTracks(k, inp.value);
    });
    document.querySelectorAll('.studio-q-topic').forEach(function (inp) {
      var i = Number(inp.getAttribute('data-q-idx'));
      if (tpl.questions[i]) tpl.questions[i].topic = inp.value;
    });
    document.querySelectorAll('.studio-q-prep').forEach(function (inp) {
      var i = Number(inp.getAttribute('data-q-idx'));
      if (tpl.questions[i]) tpl.questions[i].prepSeconds = Math.max(5, Number(inp.value) || 15);
    });
    document.querySelectorAll('.studio-q-resp').forEach(function (inp) {
      var i = Number(inp.getAttribute('data-q-idx'));
      if (tpl.questions[i]) tpl.questions[i].responseSeconds = Math.max(15, Number(inp.value) || 90);
    });
    document.querySelectorAll('.studio-q-text').forEach(function (inp) {
      var i = Number(inp.getAttribute('data-q-idx'));
      if (tpl.questions[i]) tpl.questions[i].questionText = inp.value;
    });
    document.querySelectorAll('.studio-q-url').forEach(function (inp) {
      var i = Number(inp.getAttribute('data-q-idx'));
      if (tpl.questions[i]) tpl.questions[i].avatarVideoUrl = String(inp.value || '').trim();
    });
    var rubEl = document.getElementById('studio-rubric-prompt');
    if (rubEl) tpl.rubricPrompt = rubEl.value;
  }

  function saveActiveTrack() {
    syncDraftInputsToActiveTemplate();
    var tpl = getActiveTemplate();
    if (!tpl) return;
    tpl.updatedAt = new Date().toISOString();
    saveLocalTemplates(studioState.templates);

    if (Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled() && Solari.Store.saveAiInterviewTemplate) {
      studioState.savingTrack = true;
      renderStudio();
      // Save active track (and sync shared clips across all 3 tracks on server)
      Promise.all((studioState.templates || []).map(function (t) {
        return Solari.Store.saveAiInterviewTemplate(t.id, t);
      })).then(function (results) {
        studioState.savingTrack = false;
        var anyOk = results.some(function (r) { return r && r.ok; });
        showToast(anyOk ? ('Saved ' + tpl.title + ' & shared clips to QA Cloud!') : 'Saved locally (cloud API sync pending).');
        renderStudio();
      }).catch(function () {
        studioState.savingTrack = false;
        showToast('Saved locally (could not reach cloud API).');
        renderStudio();
      });
    } else {
      showToast('Saved ' + tpl.title + ' & shared clips locally.');
      renderStudio();
    }
  }

  function openNewInviteModal() {
    var st = (Solari.Store && Solari.Store.getState) ? Solari.Store.getState() : { candidates: [], requisitions: [] };
    var cands = (st.candidates || []).filter(function (c) { return c && !c.archived; });
    var reqs = st.requisitions || [];
    if (!cands.length) {
      return openStudioModal('Generate Applicant Invite', '<div class="empty-state">No active candidates in Recruitment Hub yet. Add a candidate in HR Hub → Recruitment Hub first.</div>');
    }
    var opts = cands.map(function (c) {
      var req = reqs.find(function (r) { return r && r.id === c.reqId; });
      return '<option value="' + esc(c.id) + '">' + esc(c.name + ' · ' + ((req && req.title) || 'General Pool') + ' (' + (c.stage || 'Applied') + ')') + '</option>';
    }).join('');
    var firstReq = reqs.find(function (r) { return r && r.id === cands[0].reqId; });
    var initLvl = (Solari.Store && Solari.Store.inferAiInterviewLevel) ? Solari.Store.inferAiInterviewLevel(cands[0], firstReq) : 'agent';
    openStudioModal('🎥 Generate AI Interview Link', '' +
      '<form id="form-studio-new-invite" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="studio-inv-cand">Recruitment Hub Candidate *</label>' +
          '<select id="studio-inv-cand" class="select" required>' + opts + '</select>' +
        '</div>' +
        '<div class="form-group" style="margin:0;">' +
          '<label class="form-label" for="studio-inv-level">Interview Track / Level</label>' +
          '<select id="studio-inv-level" class="select">' +
            '<option value="agent"' + (initLvl === 'agent' ? ' selected' : '') + '>Agent (7 Qs · ~10–11m)</option>' +
            '<option value="supervisor"' + (initLvl === 'supervisor' ? ' selected' : '') + '>Supervisor / TL (7 Qs · ~12–13m)</option>' +
            '<option value="manager"' + (initLvl === 'manager' ? ' selected' : '') + '>Manager / Ops Mgr (7 Qs · ~13–14m)</option>' +
          '</select>' +
        '</div>' +
        '<label style="display:inline-flex; align-items:center; gap:6px; font-size:12px; cursor:pointer;">' +
          '<input type="checkbox" id="studio-inv-move-screening" checked />' +
          '<span>If candidate is in <strong>Applied</strong> stage, move to <strong>Screening</strong></span>' +
        '</label>' +
        '<div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">' +
          '<button type="button" class="btn btn-secondary btn-sm" id="btn-studio-inv-cancel">Cancel</button>' +
          '<button type="submit" class="btn btn-primary btn-sm">🎥 Generate Interview Link</button>' +
        '</div>' +
      '</form>'
    );
  }

  function refreshCloudStudioData() {
    if (!(Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled())) {
      renderStudio();
      return Promise.resolve();
    }
    studioState.loadingTemplates = true;
    studioState.loadingSessions = true;
    return Promise.all([
      Solari.Store.getAiInterviewTemplates ? Solari.Store.getAiInterviewTemplates() : Promise.resolve(null),
      Solari.Store.getAiInterviewSessions ? Solari.Store.getAiInterviewSessions() : Promise.resolve(null)
    ]).then(function (arr) {
      studioState.loadingTemplates = false;
      studioState.loadingSessions = false;
      var tRes = arr[0];
      var sRes = arr[1];
      if (tRes && tRes.ok && Array.isArray(tRes.templates) && tRes.templates.length) {
        var defs = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.cloneDefaults) ? Solari.AiInterviewSeeds.cloneDefaults() : [];
        studioState.templates = defs.map(function (def) {
          var found = tRes.templates.find(function (t) { return t && (t.id === def.id || t.level === def.level); });
          return found ? Object.assign({}, def, found) : def;
        });
        saveLocalTemplates(studioState.templates);
      }
      if (sRes && sRes.ok && Array.isArray(sRes.sessions)) {
        studioState.cloudSessions = sRes.sessions;
      }
      renderStudio();
    }).catch(function () {
      studioState.loadingTemplates = false;
      studioState.loadingSessions = false;
      renderStudio();
    });
  }

  function bindEvents() {
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (btn) {
        var act = btn.getAttribute('data-action');
        if (act === 'studio-tab') {
          if (studioState.tab === 'banks') syncDraftInputsToActiveTemplate();
          studioState.tab = btn.getAttribute('data-tab') || 'banks';
          renderStudio();
        } else if (act === 'studio-select-level') {
          syncDraftInputsToActiveTemplate();
          studioState.activeLevel = btn.getAttribute('data-level') || 'agent';
          renderStudio();
        } else if (act === 'studio-save-track') {
          saveActiveTrack();
        } else if (act === 'studio-reset-track') {
          if (!global.confirm('Reset this track\'s scripts, timers, and rubric back to the default Solari Script Bank? (Uploaded shared clip URLs will be preserved.)')) return;
          var defs = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.cloneDefaults) ? Solari.AiInterviewSeeds.cloneDefaults() : [];
          var defMatch = defs.find(function (d) { return d.level === studioState.activeLevel; });
          var curTpl = getActiveTemplate();
          if (defMatch && curTpl) {
            defMatch.welcomeVideoUrl = curTpl.welcomeVideoUrl || '';
            defMatch.listeningLoopUrl = curTpl.listeningLoopUrl || '';
            defMatch.transitionVideoUrls = Array.isArray(curTpl.transitionVideoUrls) ? curTpl.transitionVideoUrls.slice() : ['', '', ''];
            defMatch.outroVideoUrl = curTpl.outroVideoUrl || '';
            var idx = studioState.templates.findIndex(function (t) { return t.level === studioState.activeLevel; });
            if (idx !== -1) studioState.templates[idx] = defMatch;
            saveLocalTemplates(studioState.templates);
            showToast('Reset ' + defMatch.title + ' to default scripts & timers.');
            renderStudio();
          }
        } else if (act === 'studio-toggle-preview') {
          syncDraftInputsToActiveTemplate();
          var slot = btn.getAttribute('data-slot') || '';
          if (slot) studioState.previewSlots[slot] = !studioState.previewSlots[slot];
          renderStudio();
        } else if (act === 'studio-copy-link') {
          copyText(btn.getAttribute('data-url') || '', 'AI Interview link');
        } else if (act === 'studio-email-invite') {
          var cid = btn.getAttribute('data-cand-id');
          if (cid && Solari.Store && Solari.Store.sendAiInterviewInviteEmail) {
            btn.disabled = true;
            showToast('Sending AI Interview invitation email...');
            Solari.Store.sendAiInterviewInviteEmail(cid).then(function (res) {
              btn.disabled = false;
              if (res && res.emailSent) {
                showToast('AI Interview invite emailed to applicant!');
                refreshCloudStudioData();
              } else {
                showToast('Email failed: ' + ((res && res.error) || 'Unable to send.'));
              }
            });
          }
        } else if (act === 'studio-open-new-invite') {
          openNewInviteModal();
        } else if (act === 'studio-refresh-all') {
          showToast('Syncing Recruitment Hub & Studio sessions...');
          if (Solari.Store && Solari.Store.fetchCloudState) {
            Solari.Store.fetchCloudState({ full: true }).then(refreshCloudStudioData);
          } else {
            refreshCloudStudioData();
          }
        }
        return;
      }

      if (ev.target && (ev.target.id === 'studio-modal-close' || ev.target.id === 'btn-studio-inv-cancel' || ev.target.id === 'studio-modal-backdrop')) {
        closeStudioModal();
      } else if (ev.target && ev.target.id === 'btn-studio-signout') {
        if (Solari.Auth && Solari.Auth.signOut) Solari.Auth.signOut();
      }
    });

    document.addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t) return;
      if (t.id === 'studio-session-search') {
        studioState.sessionSearch = t.value || '';
        renderStudio();
        var el = document.getElementById('studio-session-search');
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
      }
    });

    document.addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t) return;
      if (t.id === 'studio-session-level') {
        studioState.sessionLevelFilter = t.value || 'all';
        renderStudio();
      } else if (t.id === 'studio-session-status') {
        studioState.sessionStatusFilter = t.value || 'all';
        renderStudio();
      } else if (t.id === 'studio-inv-cand') {
        var st = Solari.Store.getState();
        var cand = (st.candidates || []).find(function (c) { return c && c.id === t.value; });
        var req = cand ? (st.requisitions || []).find(function (r) { return r && r.id === cand.reqId; }) : null;
        var lvlEl = document.getElementById('studio-inv-level');
        if (lvlEl && cand && Solari.Store.inferAiInterviewLevel) {
          lvlEl.value = Solari.Store.inferAiInterviewLevel(cand, req);
        }
      } else if (t.classList && t.classList.contains('studio-clip-file-input')) {
        var file = t.files && t.files[0];
        if (!file) return;
        syncDraftInputsToActiveTemplate();
        var kind = t.getAttribute('data-slot-kind');
        var fname = t.getAttribute('data-filename') || file.name;
        var tpl = getActiveTemplate();
        var sharedKey = t.getAttribute('data-shared-key') || '';
        var qIdx = Number(t.getAttribute('data-q-idx'));
        var slotKey = kind === 'shared' ? ('shared_' + sharedKey) : (tpl.level + '_' + (tpl.questions[qIdx] ? tpl.questions[qIdx].id : qIdx));

        if (Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled() && Solari.Store.uploadAiInterviewAsset) {
          studioState.uploadingSlot = slotKey;
          renderStudio();
          Solari.Store.uploadAiInterviewAsset(file, {
            slotKey: slotKey,
            level: kind === 'shared' ? 'shared' : tpl.level,
            filename: fname
          }).then(function (res) {
            studioState.uploadingSlot = '';
            if (res && res.ok && res.url) {
              if (kind === 'shared') setSharedClipUrlAllTracks(sharedKey, res.url);
              else if (tpl && tpl.questions[qIdx]) tpl.questions[qIdx].avatarVideoUrl = res.url;
              studioState.previewSlots[slotKey] = true;
              saveLocalTemplates(studioState.templates);
              renderStudio();
              // Immediately auto-persist updated template(s) to QA Cloud KV so uploaded MP4s survive page reloads
              if (Solari.Store && Solari.Store.saveAiInterviewTemplate) {
                var targets = kind === 'shared' ? (studioState.templates || []) : (tpl ? [tpl] : []);
                Promise.all(targets.map(function (tItem) {
                  tItem.updatedAt = new Date().toISOString();
                  return Solari.Store.saveAiInterviewTemplate(tItem.id, tItem);
                })).then(function (saveResults) {
                  var okSave = saveResults.some(function (r) { return r && r.ok; });
                  showToast(okSave
                    ? ('Uploaded & saved ' + fname + ' to R2 + Cloud!')
                    : ('Uploaded ' + fname + ' to R2! Click "Save Track & Shared Clips" to finish syncing.'));
                  renderStudio();
                }).catch(function () {
                  showToast('Uploaded ' + fname + ' to R2! Click "Save Track & Shared Clips" to sync.');
                });
              } else {
                showToast('Uploaded ' + fname + ' to R2 storage!');
              }
            } else {
              showToast('Upload failed: ' + ((res && res.error) || 'Unable to upload MP4.'));
              renderStudio();
            }
          });
        } else {
          // Local preview mode via object URL
          var blobUrl = URL.createObjectURL(file);
          if (kind === 'shared') setSharedClipUrlAllTracks(sharedKey, blobUrl);
          else if (tpl && tpl.questions[qIdx]) tpl.questions[qIdx].avatarVideoUrl = blobUrl;
          studioState.previewSlots[slotKey] = true;
          showToast('Loaded local preview for ' + fname + ' (connect on QA hosted domain to upload to R2).');
          renderStudio();
        }
      }
    });

    document.addEventListener('submit', function (ev) {
      var form = ev.target;
      if (form && form.id === 'form-studio-new-invite') {
        ev.preventDefault();
        var candId = (document.getElementById('studio-inv-cand') || {}).value || '';
        var level = (document.getElementById('studio-inv-level') || {}).value || 'agent';
        var moveScr = Boolean((document.getElementById('studio-inv-move-screening') || {}).checked);
        if (!candId) return;
        Solari.Store.createAiInterviewSession(candId, {
          level: level,
          moveAppliedToScreening: moveScr
        }).then(function (res) {
          closeStudioModal();
          if (res && res.ok) {
            studioState.highlightSessionId = (res.aiInterview && res.aiInterview.sessionId) || '';
            studioState.tab = 'sessions';
            showToast('Generated ' + level.toUpperCase() + ' AI Interview link!');
            refreshCloudStudioData();
          } else {
            showToast((res && res.error) || 'Failed to generate interview link.');
          }
        });
      }
    });
  }

  function init() {
    studioState.templates = loadLocalTemplates();
    try {
      var params = new URLSearchParams(global.location.search || '');
      var sessParam = params.get('session') || '';
      if (sessParam) {
        studioState.highlightSessionId = sessParam;
        studioState.tab = 'sessions';
      }
      var tabParam = params.get('tab') || '';
      if (['banks', 'sessions', 'reviews'].indexOf(tabParam) !== -1) {
        studioState.tab = tabParam;
      }
    } catch (e) {}

    if (Solari.Store && Solari.Store.load) {
      Solari.Store.load();
      Solari.Store.subscribe(function () {
        if (studioState.ready) renderStudio();
      });
    }

    bindEvents();

    var authProm = (Solari.Auth && typeof Solari.Auth.init === 'function')
      ? Solari.Auth.init()
      : Promise.resolve({ mode: 'qa-bypass' });

    authProm.then(function () {
      studioState.ready = true;
      renderStudio();
      // Poll briefly after Clerk sign-in completes cloud state sync
      global.setTimeout(function () {
        refreshCloudStudioData();
      }, 650);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
