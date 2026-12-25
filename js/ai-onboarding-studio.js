(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var Seeds = Solari.OnboardingSeeds || {};

  var ui = {
    tab: 'hires', // 'hires' | 'modules' | 'settings' | 'preview'
    search: '',
    statusFilter: 'all',
    sessions: [],
    template: JSON.parse(JSON.stringify(Seeds.DEFAULT_TEMPLATE || {})),
    settings: {
      activationMode: 'hr_verify',
      defaultVoice: 'Alnilam',
      retentionNote: 'Verified HR ID records are retained securely in private R2 under PH Data Privacy Act (RA 10173). Unverified draft uploads are purged after 30 days.',
      clientChannels: {
        'ipermit-general': ['#general', '#announcements', '#attendance', '#ipermit-ops'],
        'ipermit-permitting': ['#general', '#announcements', '#attendance', '#ipermit-ops', '#permitting'],
        'ipermit-final-inspection': ['#general', '#announcements', '#attendance', '#ipermit-ops', '#finalinspection'],
        'ipermit-invoicing': ['#general', '#announcements', '#attendance', '#ipermit-ops', '#invoicing'],
        'solari-general': ['#general', '#announcements', '#attendance']
      }
    },
    activeTrackId: 'ipermit-general',
    selectedSessionId: '',
    loading: false,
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
  }

  function statusBadge(st, completedCount) {
    if (st === 'activated') return '<span class="status-pill status-in">✓ Activated</span>';
    if (st === 'activated_rc_pending') return '<span class="status-pill status-break">⚠ Active (RC Pending)</span>';
    if (st === 'ready_for_verification') return '<span class="status-pill status-billable">🔍 Verify Docs (4/4)</span>';
    if (st === 'in_progress') return '<span class="status-pill status-break">In Progress (' + (completedCount || 0) + '/4)</span>';
    return '<span class="status-pill status-out">Invited (0/4)</span>';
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
      } else if (Solari.Store && Solari.Store.getState) {
        // Fallback: synthesize from candidates.aiOnboarding if offline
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
            status: c.aiOnboarding.status || 'invited',
            completedCount: c.aiOnboarding.completedCount || 0,
            inviteUrl: c.aiOnboarding.inviteUrl || ''
          });
        });
      }
      render();
      if (ui.selectedSessionId) {
        var found = ui.sessions.find(function (x) { return x && x.id === ui.selectedSessionId; });
        if (found) openReviewModal(found);
      }
    });
  }

  function renderHiresTab() {
    var q = ui.search.trim().toLowerCase();
    var filtered = (ui.sessions || []).filter(function (s) {
      if (!s) return false;
      if (ui.statusFilter !== 'all' && s.status !== ui.statusFilter) return false;
      if (q) {
        var hay = [s.candidateName, s.candidateEmail, s.clientTrackName, s.roleTrack, s.status].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var rowsHtml = filtered.map(function (s) {
      var req = s.requirements || {};
      var reqReady = Boolean(req.idWithAddressKey && req.photo2x2Key && req.wiseAccount && req.wiseAccount.handle && req.address && req.address.street && req.activePhone);
      var prov = s.provisioning || {};
      var provTxt = prov.erp && prov.erp.status === 'provisioned'
        ? ('ERP ✓ · RC ' + (prov.rocketchat && prov.rocketchat.status === 'provisioned' ? '✓' : 'Pending'))
        : 'Not Activated';
      return '<tr>' +
        '<td><strong>' + esc(s.candidateName) + '</strong><div class="muted" style="font-size:11.5px;">' + esc(s.candidateEmail || 'No email') + '</div></td>' +
        '<td><div>' + esc(s.clientTrackName || s.clientTrack) + '</div><div class="muted" style="font-size:11px;">' + esc(s.roleTrack || 'Agent') + (s.startDate ? (' · Start ' + esc(s.startDate)) : '') + '</div></td>' +
        '<td class="tabular"><strong>' + Number(s.completedCount || 0) + ' / 4</strong></td>' +
        '<td>' + statusBadge(s.status, s.completedCount) + '</td>' +
        '<td>' + (reqReady ? '<span class="status-pill status-in" style="font-size:10.5px;">5/5 Submitted</span>' : '<span class="status-pill status-out" style="font-size:10.5px;">Incomplete</span>') + '</td>' +
        '<td style="font-size:11.5px;">' + esc(provTxt) + '</td>' +
        '<td style="text-align:right; white-space:nowrap;">' +
          '<button type="button" class="btn btn-primary btn-xs" data-obs-action="open-review" data-sid="' + esc(s.id) + '">Review &amp; Activate</button> ' +
          (s.inviteUrl ? '<button type="button" class="btn btn-secondary btn-xs" data-obs-action="copy-url" data-url="' + esc(s.inviteUrl) + '">📋 Link</button>' : '') +
        '</td>' +
      '</tr>';
    }).join('');

    return '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:10px;">' +
        '<div><h2 class="card-title" style="margin:0;">Active New Hires &amp; Verification Queue (' + filtered.length + ')</h2>' +
        '<div class="muted" style="font-size:12px;">Inspect submitted Government IDs, 2x2 photos, Wise accounts, RA 10173 signatures, and activate ERP + Rocket.Chat in 1 click.</div></div>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
          '<input type="search" id="obs-search" class="input" style="width:210px; padding:6px 10px;" placeholder="Search new hires..." value="' + esc(ui.search) + '" />' +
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
      '<div class="table-wrap"><table class="table"><thead><tr><th>New Hire</th><th>Track &amp; Start</th><th>Progress</th><th>Status</th><th>5 Requirements</th><th>Provisioning</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' +
        (rowsHtml || '<tr><td colspan="7" class="empty-state">No onboarding sessions yet. Generate an onboarding link from Recruitment Hub → Candidate Details Modal.</td></tr>') +
      '</tbody></table></div>' +
    '</div>';
  }

  function renderModulesTab() {
    var bm = (ui.template && ui.template.baseMedia) || {};
    var voices = Seeds.GEMINI_VOICES || [{ id: 'Alnilam', label: 'Alnilam (Default)' }];
    var baseOrder = ['welcome_intro', 'mod1_company_policy', 'mod2_requirements_intro', 'mod3_erp_walkthrough', 'outro_complete'];

    var voiceOptionsHtml = function (selected) {
      return voices.map(function (v) {
        return '<option value="' + esc(v.id) + '"' + ((selected || 'Alnilam') === v.id ? ' selected' : '') + '>' + esc(v.label) + '</option>';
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
            '<button type="button" class="btn btn-primary btn-xs" data-obs-action="gen-tts" data-scope="base" data-slot="' + esc(key) + '"' + (busy ? ' disabled' : '') + '>' + (ui.busyKey === 'tts_' + key ? '⏳ Generating…' : '🎙 Generate AI Voice (Gemini TTS)') + '</button>' +
            '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">' + (ui.busyKey === 'up_' + key ? '⏳ Uploading…' : '⬆ Upload MP3 / MP4') +
              '<input type="file" accept="audio/mpeg,audio/wav,video/mp4,.mp3,.wav,.mp4" data-obs-upload-scope="base" data-obs-upload-slot="' + esc(key) + '" hidden />' +
            '</label>' +
          '</div>' +
        '</div>' +
        '<textarea class="textarea" rows="2" data-obs-script="base:' + esc(key) + '" style="font-size:12px; margin-bottom:8px;" placeholder="Chapter script (used for Gemini TTS &amp; transcript)…">' + esc(item.script || '') + '</textarea>' +
        (item.url
          ? (isVid
              ? '<video controls preload="metadata" style="width:100%; max-height:180px; border-radius:8px;" src="' + esc(item.url) + '"></video>'
              : '<audio controls preload="metadata" style="width:100%; height:34px;" src="' + esc(item.url) + '"></audio>')
          : '<div class="muted" style="font-size:11.5px;">No media assigned yet.</div>') +
      '</div>';
    }).join('');

    var tracks = (ui.template && ui.template.clientTracks) || [];
    var curTrack = tracks.find(function (t) { return t.id === ui.activeTrackId; }) || tracks[0] || {};
    var trackOpts = tracks.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (t.id === curTrack.id ? ' selected' : '') + '>' + esc(t.name) + '</option>';
    }).join('');

    return '<div class="card" style="margin-bottom:16px;">' +
      '<div class="card-header">' +
        '<div><h2 class="card-title" style="margin:0;">Base Solari Modules (1–3) · Gemini AI Voice &amp; Avatar Media</h2>' +
        '<div class="muted" style="font-size:12px;">All 6 default voiceovers are pre-loaded. Regenerate any chapter with Gemini TTS (<code>Alnilam</code>) or upload custom MP3/MP4 to R2.</div></div>' +
        '<button type="button" class="btn btn-emerald btn-sm" data-obs-action="save-base-template"' + (ui.busyKey === 'save_base' ? ' disabled' : '') + '>💾 Save Base Modules</button>' +
      '</div>' +
      baseSlotsHtml +
      '<div class="grid-2" style="margin-top:12px;">' +
        '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-policy-json">Policy Cards JSON (Also grounds Gemini Q&amp;A)</label><textarea id="obs-policy-json" class="textarea tabular" rows="6" style="font-size:11.5px;">' + esc(JSON.stringify(ui.template.policyCards || [], null, 2)) + '</textarea></div>' +
        '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-sanctions-json">Level 1–3 Sanctions Grid JSON</label><textarea id="obs-sanctions-json" class="textarea tabular" rows="6" style="font-size:11.5px;">' + esc(JSON.stringify(ui.template.sanctionsGrid || [], null, 2)) + '</textarea></div>' +
      '</div>' +
    '</div>' +

    '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
        '<div><h2 class="card-title" style="margin:0;">Module 4 · Modular Client Track Editor</h2></div>' +
        '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
          '<select id="obs-track-select" class="select" style="width:auto;">' + trackOpts + '</select>' +
          '<button type="button" class="btn btn-primary btn-xs" data-obs-action="gen-tts" data-scope="track" data-slot="' + esc(curTrack.id || '') + '">🎙 Generate Client Track Voice</button>' +
          '<label class="btn btn-secondary btn-xs" style="cursor:pointer;">⬆ Upload MP3 / MP4<input type="file" accept="audio/mpeg,audio/wav,video/mp4,.mp3,.wav,.mp4" data-obs-upload-scope="track" data-obs-upload-slot="' + esc(curTrack.id || '') + '" hidden /></label>' +
          '<button type="button" class="btn btn-emerald btn-xs" data-obs-action="save-track-template">💾 Save Client Track</button>' +
        '</div>' +
      '</div>' +
      (curTrack.audioUrl ? '<audio controls preload="metadata" style="width:100%; height:36px; margin-bottom:10px;" src="' + esc(curTrack.audioUrl) + '"></audio>' : '') +
      '<div class="form-group"><label class="form-label" for="obs-track-script">Voiceover Script &amp; Transcript</label><textarea id="obs-track-script" class="textarea" rows="3">' + esc(curTrack.script || '') + '</textarea></div>' +
      '<div class="form-group"><label class="form-label" for="obs-track-exps">Client Expectations (1 bullet per line)</label><textarea id="obs-track-exps" class="textarea" rows="4">' + esc((curTrack.expectations || []).join('\n')) + '</textarea></div>' +
      '<div class="form-group" style="margin:0;"><label class="form-label" for="obs-track-channels">Default Rocket.Chat Channels (comma-separated)</label><input id="obs-track-channels" class="input" value="' + esc((curTrack.channels || []).join(', ')) + '" /></div>' +
    '</div>';
  }

  function renderSettingsTab() {
    var cfg = ui.settings || {};
    var chMap = cfg.clientChannels || {};
    var tracks = (ui.template && ui.template.clientTracks) || [];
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
      '<div class="form-group">' +
        '<label class="form-label">Default Rocket.Chat Channels per Client Track</label>' +
        '<div style="display:flex; flex-direction:column; gap:8px;">' +
          tracks.map(function (t) {
            var chs = chMap[t.id] || t.channels || ['#general', '#announcements', '#attendance'];
            return '<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">' +
              '<span style="width:220px; font-size:12.5px; font-weight:600;">' + esc(t.name) + '</span>' +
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
      '<p style="font-size:13px; color:var(--text-secondary); margin:0 0 14px;">Launch <code>onboarding.html?demo=agent</code> to test the complete 4-module new-hire flow, voice briefings, RA 10173 acknowledgment, 5-requirement form, Gemini Q&amp;A sidecar, and scenario evaluation without creating real employee records.</p>' +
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
    var prov = sess.provisioning || {};
    var addr = req.address || {};
    var fullAddr = [addr.street, addr.barangay, addr.city, addr.province, addr.postalCode].filter(Boolean).join(', ');
    var rcPending = prov.rocketchat && prov.rocketchat.status === 'pending_retry';

    var bodyHtml = '<div style="display:flex; flex-direction:column; gap:14px;">' +
      '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:9px; background:var(--surface-subtle);">' +
        '<div><strong>' + esc(sess.candidateName) + '</strong> · ' + esc(sess.candidateEmail || '') + '<div class="muted" style="font-size:11.5px;">' + esc(sess.clientTrackName || sess.clientTrack) + ' · ' + esc(sess.roleTrack) + (sess.startDate ? (' · Start: ' + esc(sess.startDate)) : '') + '</div></div>' +
        statusBadge(sess.status, sess.completedCount) +
      '</div>' +

      '<div class="grid-2">' +
        '<div style="border:1px solid var(--border); border-radius:10px; padding:10px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;"><strong style="font-size:12.5px;">Valid ID with Address</strong><span class="status-pill ' + (req.idWithAddressStatus === 'approved' ? 'status-in' : 'status-out') + '" style="font-size:10px;">' + esc(req.idWithAddressStatus || 'pending') + '</span></div>' +
          (docs.idWithAddressUrl
            ? (/\.pdf/i.test(req.idWithAddressName || '')
                ? '<a href="' + esc(docs.idWithAddressUrl) + '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs">📄 Open Uploaded PDF ↗</a>'
                : '<a href="' + esc(docs.idWithAddressUrl) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(docs.idWithAddressUrl) + '" class="ob-doc-thumb" alt="Government ID" /></a>')
            : '<div class="muted" style="font-size:12px;">Not uploaded yet.</div>') +
          (docs.idWithAddressUrl
            ? '<div style="display:flex; gap:6px; margin-top:8px;">' +
                '<button type="button" class="btn btn-emerald btn-xs" data-obs-action="verify-doc" data-sid="' + esc(sess.id) + '" data-kind="id_with_address" data-decision="approved">✓ Approve ID</button>' +
                '<button type="button" class="btn btn-danger btn-xs" data-obs-action="verify-doc" data-sid="' + esc(sess.id) + '" data-kind="id_with_address" data-decision="reupload_requested">↺ Request Re-upload</button>' +
              '</div>'
            : '') +
        '</div>' +

        '<div style="border:1px solid var(--border); border-radius:10px; padding:10px;">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;"><strong style="font-size:12.5px;">2x2 ID Picture</strong><span class="status-pill ' + (req.photo2x2Status === 'approved' ? 'status-in' : 'status-out') + '" style="font-size:10px;">' + esc(req.photo2x2Status || 'pending') + '</span></div>' +
          (docs.photo2x2Url
            ? '<a href="' + esc(docs.photo2x2Url) + '" target="_blank" rel="noopener noreferrer"><img src="' + esc(docs.photo2x2Url) + '" class="ob-doc-thumb" alt="2x2 Photo" /></a>'
            : '<div class="muted" style="font-size:12px;">Not uploaded yet.</div>') +
          (docs.photo2x2Url
            ? '<div style="display:flex; gap:6px; margin-top:8px;">' +
                '<button type="button" class="btn btn-emerald btn-xs" data-obs-action="verify-doc" data-sid="' + esc(sess.id) + '" data-kind="photo_2x2" data-decision="approved">✓ Approve 2x2</button>' +
                '<button type="button" class="btn btn-danger btn-xs" data-obs-action="verify-doc" data-sid="' + esc(sess.id) + '" data-kind="photo_2x2" data-decision="reupload_requested">↺ Request Re-upload</button>' +
              '</div>'
            : '') +
        '</div>' +
      '</div>' +

      '<div style="border:1px solid var(--border); border-radius:10px; padding:11px; font-size:12.5px; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px;">' +
        '<div><strong>Wise Account:</strong> ' + esc((req.wiseAccount && req.wiseAccount.handle) || '—') + ' (' + esc((req.wiseAccount && req.wiseAccount.holderName) || '—') + ')</div>' +
        '<div><strong>Active Phone:</strong> ' + esc(req.activePhone || '—') + '</div>' +
        '<div style="grid-column:1 / -1;"><strong>Complete Address:</strong> ' + esc(fullAddr || '—') + '</div>' +
        '<div style="grid-column:1 / -1;"><strong>Policy &amp; RA 10173 Consent:</strong> ' + (m1.policyAcknowledged ? ('Signed by <strong>' + esc(m1.signedName) + '</strong> on ' + esc(m1.acknowledgedAt || '') + ' (v' + esc(m1.policyVersion || '1') + ')') : 'Pending') + '</div>' +
        '<div><strong>Module 1 Quiz:</strong> ' + (m1.quizPassed ? '100% Passed' : 'Pending') + ' · <strong>Module 3 ERP Quiz:</strong> ' + (m3.quizPassed ? '100% Passed' : 'Pending') + '</div>' +
        '<div><strong>Module 4 Scenarios:</strong> ' + (m4.completed ? ('Completed (' + (m4.score || '4.5') + '/5)') : 'Pending') + '</div>' +
        (m4.feedback ? '<div style="grid-column:1 / -1; color:var(--text-secondary);"><strong>Gemini Feedback:</strong> ' + esc(m4.feedback) + '</div>' : '') +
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

      '<div class="modal-actions" style="justify-content:space-between; flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-secondary" data-obs-action="close-modal">Close</button>' +
        '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
          (rcPending
            ? '<button type="button" class="btn btn-secondary" data-obs-action="retry-rc" data-sid="' + esc(sess.id) + '">↻ Retry Rocket.Chat Provisioning</button>'
            : '') +
          '<button type="button" class="btn btn-emerald" data-obs-action="activate-session" data-sid="' + esc(sess.id) + '"' + (Number(sess.completedCount || 0) < 4 ? ' disabled title="Requires 4/4 completed modules"' : '') + '>🚀 Verify &amp; Activate ERP + Rocket.Chat</button>' +
        '</div>' +
      '</div>' +
    '</div>';

    openModal('New-Hire Verification · ' + (sess.candidateName || ''), bodyHtml);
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
      '<button type="button" class="ob-studio-tab' + (ui.tab === 'modules' ? ' is-active' : '') + '" data-obs-action="set-tab" data-tab="modules">🎙 Modules, Gemini Voice &amp; Media</button>' +
      '<button type="button" class="ob-studio-tab' + (ui.tab === 'settings' ? ' is-active' : '') + '" data-obs-action="set-tab" data-tab="settings">⚙ Activation &amp; Channels</button>' +
      '<button type="button" class="ob-studio-tab' + (ui.tab === 'preview' ? ' is-active' : '') + '" data-obs-action="set-tab" data-tab="preview">👁 Preview Portal</button>' +
    '</div>';

    var bodyHtml = ui.tab === 'hires' ? renderHiresTab()
      : (ui.tab === 'modules' ? renderModulesTab()
      : (ui.tab === 'settings' ? renderSettingsTab() : renderPreviewTab()));

    root.innerHTML = tabsHtml + bodyHtml;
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
        render();
        var el = document.getElementById('obs-search');
        if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
      }
    });

    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.id === 'obs-status-filter') {
        ui.statusFilter = t.value;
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
        var found = ui.sessions.find(function (x) { return x && x.id === btn.dataset.sid; });
        if (found) openReviewModal(found);
      } else if (act === 'verify-doc') {
        var sid = btn.dataset.sid;
        var kind = btn.dataset.kind;
        var dec = btn.dataset.decision;
        var note = dec === 'reupload_requested' ? (global.prompt('Reason for re-upload (shown to new hire):', 'Please upload a clearer photo showing your full address.') || '') : '';
        if (dec === 'reupload_requested' && !note) return;
        Solari.Store.verifyOnboardingDoc(sid, { kind: kind, decision: dec, note: note }).then(function (res) {
          if (res && res.ok) {
            showToast(dec === 'approved' ? 'Document approved!' : 'Re-upload requested.');
            loadAll();
          } else {
            showToast('Action failed: ' + ((res && res.error) || 'Error'));
          }
        });
      } else if (act === 'activate-session') {
        var aSid = btn.dataset.sid;
        if (!global.confirm('Promote this new hire to the active Solari ERP Directory, send Clerk invite, provision Rocket.Chat, and send Welcome Email?')) return;
        btn.disabled = true;
        btn.textContent = '⏳ Activating…';
        Solari.Store.activateOnboardingSession(aSid).then(function (res) {
          if (res && res.ok) {
            showToast('Activated! ERP Employee created & Welcome Email dispatched.');
            loadAll();
          } else {
            btn.disabled = false;
            btn.textContent = '🚀 Verify & Activate ERP + Rocket.Chat';
            showToast('Activation failed: ' + ((res && res.error) || 'Error'));
          }
        });
      } else if (act === 'retry-rc') {
        var rSid = btn.dataset.sid;
        btn.disabled = true;
        Solari.Store.retryOnboardingRocketChat(rSid).then(function (res) {
          showToast(res && res.ok ? 'Rocket.Chat account provisioned!' : ('Rocket.Chat still pending: ' + ((res && res.rocketchat && res.rocketchat.error) || 'Unreachable')));
          loadAll();
        });
      } else if (act === 'gen-tts') {
        var sc = btn.dataset.scope;
        var sl = btn.dataset.slot;
        var scriptEl = sc === 'base'
          ? document.querySelector('[data-obs-script="base:' + sl + '"]')
          : document.getElementById('obs-track-script');
        var voiceEl = sc === 'base' ? document.querySelector('[data-obs-voice="' + sl + '"]') : null;
        var scriptTxt = scriptEl ? scriptEl.value.trim() : '';
        var voiceName = (voiceEl && voiceEl.value) || ui.settings.defaultVoice || 'Alnilam';
        if (!scriptTxt) return showToast('Enter a script before generating Gemini AI Voice.');
        ui.busyKey = 'tts_' + sl;
        render();
        Solari.Store.generateOnboardingTts({ slotKey: sl, script: scriptTxt, voice: voiceName }).then(function (res) {
          ui.busyKey = '';
          if (!res || !res.ok || !res.url) {
            showToast('Gemini TTS failed: ' + ((res && res.error) || 'Check GEMINI_API_KEY'));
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
        try {
          var pJson = document.getElementById('obs-policy-json');
          var sJson = document.getElementById('obs-sanctions-json');
          if (pJson) ui.template.policyCards = JSON.parse(pJson.value);
          if (sJson) ui.template.sanctionsGrid = JSON.parse(sJson.value);
        } catch (jErr) {
          return showToast('Invalid JSON in Policy Cards or Sanctions Grid: ' + jErr.message);
        }
        ui.busyKey = 'save_base';
        render();
        Solari.Store.saveOnboardingTemplate('base', {
          baseMedia: bm,
          policyCards: ui.template.policyCards,
          sanctionsGrid: ui.template.sanctionsGrid,
          mod1Quiz: ui.template.mod1Quiz,
          mod3Cards: ui.template.mod3Cards,
          mod3Quiz: ui.template.mod3Quiz
        }).then(function (res) {
          ui.busyKey = '';
          showToast(res && res.ok ? 'Saved Base Modules & Policy Cards to KV!' : ('Save failed: ' + ((res && res.error) || 'Error')));
          render();
        });
      } else if (act === 'save-track-template') {
        var tr = (ui.template.clientTracks || []).find(function (x) { return x.id === ui.activeTrackId; });
        if (!tr) return;
        tr.script = (document.getElementById('obs-track-script') || {}).value || '';
        tr.expectations = ((document.getElementById('obs-track-exps') || {}).value || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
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
          defaultVoice: ui.settings.defaultVoice || 'Alnilam',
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

    if (global.SOLARI_REQUIRE_AUTH && Solari.Auth && Solari.Auth.boot) {
      Solari.Auth.boot({
        onAuthenticated: function () {
          var signoutBtn = document.getElementById('btn-studio-signout');
          if (signoutBtn) {
            signoutBtn.hidden = false;
            signoutBtn.onclick = function () { if (Solari.Auth.signOut) Solari.Auth.signOut(); };
          }
          if (Solari.Store && Solari.Store.fetchCloudState) {
            Solari.Store.fetchCloudState().then(initAfterAuth).catch(initAfterAuth);
          } else {
            initAfterAuth();
          }
        }
      });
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
