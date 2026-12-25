(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var Seeds = Solari.OnboardingSeeds || {};

  var state = {
    mode: 'loading', // 'loading' | 'error' | 'ready'
    errorMsg: '',
    isDemo: false,
    token: '',
    activeStep: 1, // 1 | 2 | 3 | 4 | 5
    activeMediaSlot: 'welcome_intro',
    showTranscript: false,
    isPlaying: false,
    template: JSON.parse(JSON.stringify(Seeds.DEFAULT_TEMPLATE || {})),
    clientTrack: null,
    session: {
      candidateName: 'Alex Santos (Demo)',
      candidateEmail: 'alex.santos@example.com',
      roleTrack: 'Agent',
      clientTrack: 'ipermit-general',
      clientTrackName: 'iPermit — General Operations',
      startDate: new Date().toISOString().slice(0, 10),
      status: 'invited',
      completedCount: 0,
      mod1: { watched: false, quizPassed: false, quizScore: 0, policyAcknowledged: false, signedName: '', acknowledgedAt: '' },
      requirements: {
        hasIdWithAddress: false,
        idWithAddressName: '',
        idWithAddressStatus: 'pending',
        idWithAddressNote: '',
        hasPhoto2x2: false,
        photo2x2Name: '',
        photo2x2PreviewUrl: '',
        photo2x2Status: 'pending',
        photo2x2Note: '',
        wiseAccount: { handle: '', holderName: '' },
        address: { street: '', barangay: '', city: '', province: '', postalCode: '' },
        activePhone: '',
        backupIspNote: ''
      },
      mod3: { watched: false, quizPassed: false, quizScore: 0 },
      mod4: { watched: false, answers: ['', ''], feedback: '', score: null, completed: false }
    },
    mod1Answers: {},
    mod3Answers: {},
    mod1Err: '',
    mod3Err: '',
    savingReq: false,
    uploadingDoc: '',
    evaluatingMod4: false,
    aiMessages: [
      { role: 'ai', text: 'Hi! I am the Solari Onboarding AI Assistant. Ask me anything about Solari policies, sanctions, ERP timekeeping/OT, or your client expectations.' }
    ],
    aiBusy: false,
    aiOpenMobile: true
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    var host = document.getElementById('ob-portal-toast-container');
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = String(msg || '');
    host.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4000);
  }

  function apiBase() {
    if (global.SOLARI_API_BASE_URL) return String(global.SOLARI_API_BASE_URL).replace(/\/+$/, '');
    if (global.location && global.location.protocol && global.location.protocol.indexOf('http') === 0) {
      return global.location.origin;
    }
    return '';
  }

  function isMod1Done() {
    return Boolean(state.session.mod1 && state.session.mod1.quizPassed && state.session.mod1.policyAcknowledged);
  }

  function isMod2Done() {
    var r = state.session.requirements || {};
    var wise = r.wiseAccount || {};
    var addr = r.address || {};
    return Boolean(
      r.hasIdWithAddress &&
      r.hasPhoto2x2 &&
      String(wise.handle || '').trim() &&
      String(wise.holderName || '').trim() &&
      String(addr.street || '').trim() &&
      String(addr.city || '').trim() &&
      String(r.activePhone || '').trim()
    );
  }

  function isMod3Done() {
    return Boolean(state.session.mod3 && state.session.mod3.quizPassed);
  }

  function isMod4Done() {
    return Boolean(state.session.mod4 && state.session.mod4.completed);
  }

  function completedCount() {
    return (isMod1Done() ? 1 : 0) + (isMod2Done() ? 1 : 0) + (isMod3Done() ? 1 : 0) + (isMod4Done() ? 1 : 0);
  }

  function normalizePhPhone(raw) {
    var cleaned = String(raw || '').replace(/[\s\-()]/g, '');
    if (/^09\d{9}$/.test(cleaned)) return '+63' + cleaned.slice(1);
    if (/^\+639\d{9}$/.test(cleaned)) return cleaned;
    if (/^639\d{9}$/.test(cleaned)) return '+' + cleaned;
    return '';
  }

  function saveProgress(patch) {
    if (state.isDemo || !apiBase() || !state.token) {
      try {
        if (global.localStorage) {
          global.localStorage.setItem('solari_ob_demo_v1', JSON.stringify({
            session: state.session,
            activeStep: state.activeStep
          }));
        }
      } catch (_e) {}
      return Promise.resolve({ ok: true, demo: true, completedCount: completedCount() });
    }
    return fetch(apiBase() + '/api/onboarding/public/' + encodeURIComponent(state.token) + '/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch || {})
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (res && res.status) state.session.status = res.status;
      if (res && res.completedCount != null) state.session.completedCount = res.completedCount;
      return res;
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || 'Save failed' };
    });
  }

  function getMediaForStep(step) {
    var bm = (state.template && state.template.baseMedia) || {};
    if (step === 1) {
      if (state.activeMediaSlot === 'mod1_company_policy' && bm.mod1_company_policy) return bm.mod1_company_policy;
      return bm.welcome_intro || bm.mod1_company_policy || {};
    }
    if (step === 2) return bm.mod2_requirements_intro || {};
    if (step === 3) return bm.mod3_erp_walkthrough || {};
    if (step === 4) {
      var tr = state.clientTrack || ((state.template && state.template.clientTracks && state.template.clientTracks[0]) || {});
      return {
        key: 'mod4_' + (tr.id || 'client'),
        label: 'Module 4 · ' + (tr.name || 'Client Expectations'),
        url: tr.audioUrl || 'assets/onboarding-audio/mod4_client_ipermit.mp3',
        mediaType: tr.mediaType || 'audio/mpeg',
        voice: tr.voice || 'Alnilam',
        script: tr.script || ''
      };
    }
    return bm.outro_complete || {};
  }

  function renderMediaPlayer(step) {
    var media = getMediaForStep(step);
    var url = media.url || '';
    var isVideo = Boolean((media.mediaType && media.mediaType.indexOf('video') === 0) || /\.mp4(\?|$)/i.test(url));
    var step1Toggle = step === 1
      ? '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-xs ' + (state.activeMediaSlot !== 'mod1_company_policy' ? 'btn-primary' : 'btn-secondary') + '" data-ob-action="switch-mod1-clip" data-slot="welcome_intro">1a. Welcome Intro</button>' +
          '<button type="button" class="btn btn-xs ' + (state.activeMediaSlot === 'mod1_company_policy' ? 'btn-primary' : 'btn-secondary') + '" data-ob-action="switch-mod1-clip" data-slot="mod1_company_policy">1b. Company Policy &amp; Sanctions</button>' +
        '</div>'
      : '';

    return '<div class="ob-media-stage' + (state.isPlaying ? ' is-playing' : '') + '" id="ob-media-stage">' +
      '<div class="ob-media-header">' +
        '<div class="ob-host-row">' +
          '<div class="ob-host-orb' + (state.isPlaying ? ' is-speaking' : '') + '" id="ob-host-orb">SOLARI</div>' +
          '<div>' +
            '<div style="font-size:11px; text-transform:uppercase; letter-spacing:0.06em; color:#a5b4fc; font-weight:700;">Solari AI Onboarding Host · ' + esc(media.voice || 'Alnilam') + '</div>' +
            '<div style="font-size:15px; font-weight:700; margin-top:2px;">' + esc(media.label || ('Module ' + step)) + '</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">' +
          '<div class="ob-waveform" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>' +
          step1Toggle +
          '<button type="button" class="btn btn-secondary btn-xs" data-ob-action="toggle-transcript">' + (state.showTranscript ? 'Hide Transcript' : '📝 Transcript') + '</button>' +
        '</div>' +
      '</div>' +
      (isVideo
        ? '<video id="ob-media-el" class="ob-media-video" controls playsinline preload="metadata" src="' + esc(url) + '"></video>'
        : '<audio id="ob-media-el" class="ob-audio-el" controls preload="metadata" src="' + esc(url) + '"></audio>') +
      (state.showTranscript && media.script
        ? '<div class="ob-transcript-box"><strong>Briefing Transcript:</strong><div style="margin-top:4px;">' + esc(media.script) + '</div></div>'
        : '') +
    '</div>';
  }

  function renderModule1() {
    var policies = (state.template && state.template.policyCards) || [];
    var sanctions = (state.template && state.template.sanctionsGrid) || [];
    var quiz = (state.template && state.template.mod1Quiz) || [];
    var m1 = state.session.mod1 || {};

    var policyCardsHtml = policies.map(function (p, idx) {
      return '<details class="ob-policy-details"' + (idx < 2 ? ' open' : '') + '>' +
        '<summary>' + esc(p.title) + '</summary>' +
        '<div class="ob-policy-body">' + esc(p.summary) + '</div>' +
      '</details>';
    }).join('');

    var sanctionsRows = sanctions.map(function (s) {
      var cls = s.color === 'red' ? 'ob-sanction-red' : (s.color === 'orange' ? 'ob-sanction-orange' : 'ob-sanction-amber');
      return '<tr class="' + cls + '">' +
        '<td><strong>' + esc(s.level) + '</strong></td>' +
        '<td>' + esc(s.examples) + '</td>' +
        '<td><strong>' + esc(s.action) + '</strong></td>' +
      '</tr>';
    }).join('');

    var quizHtml = quiz.map(function (q, qIdx) {
      var sel = state.mod1Answers[q.id];
      return '<div class="ob-quiz-q">' +
        '<div style="font-weight:700; font-size:13px;">' + (qIdx + 1) + '. ' + esc(q.question) + '</div>' +
        (q.options || []).map(function (opt, oIdx) {
          return '<label class="ob-quiz-opt">' +
            '<input type="radio" name="m1_' + esc(q.id) + '" value="' + oIdx + '"' + (sel === oIdx ? ' checked' : '') + ' data-ob-quiz="mod1" data-qid="' + esc(q.id) + '" />' +
            '<span>' + esc(opt) + '</span>' +
          '</label>';
        }).join('') +
      '</div>';
    }).join('');

    return renderMediaPlayer(1) +
      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">Module 1 · Company Overview, Essential VA Policies &amp; Sanctions Grid</h2>' +
          (isMod1Done() ? '<span class="status-pill status-in">✓ Completed</span>' : '<span class="status-pill status-break">Required Gate</span>') +
        '</div>' +
        '<div class="ob-policy-list">' + policyCardsHtml + '</div>' +
        '<h3 style="font-size:14px; margin:16px 0 8px;">Escalation &amp; Sanctions Grid (Levels 1 – 3)</h3>' +
        '<div class="table-wrap">' +
          '<table class="ob-sanctions-table">' +
            '<thead><tr><th style="width:22%;">Level</th><th style="width:42%;">Examples</th><th>Action &amp; Due Process</th></tr></thead>' +
            '<tbody>' + sanctionsRows + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="muted" style="font-size:11.5px; margin-top:6px;">All Level 2 and Level 3 sanctions follow documented Due Process (Notice to Explain / NTE) in compliance with Philippine labor &amp; RA 10173 privacy standards.</div>' +
        '<div class="ob-gate-card">' +
          '<h3 style="font-size:14px; margin:0 0 10px;">Module 1 Comprehension Check &amp; Policy Acknowledgment</h3>' +
          quizHtml +
          '<div style="margin-top:12px; padding-top:12px; border-top:1px solid var(--border, #e2e8f0); display:flex; flex-direction:column; gap:10px;">' +
            '<label style="display:flex; align-items:flex-start; gap:8px; font-size:12.5px; cursor:pointer;">' +
              '<input type="checkbox" id="ob-m1-ack"' + (m1.policyAcknowledged ? ' checked' : '') + ' style="margin-top:3px;" />' +
              '<span>I have read, understood, and agree to abide by the <strong>Solari Staffing VA Policies</strong>, <strong>Philippine Data Privacy Act (RA 10173)</strong> guidelines, and the <strong>Level 1–3 Escalation &amp; Sanctions Grid</strong>.</span>' +
            '</label>' +
            '<div class="form-group" style="margin:0; max-width:380px;">' +
              '<label class="form-label" for="ob-m1-signed-name">Typed Full Name (Digital Signature) *</label>' +
              '<input id="ob-m1-signed-name" class="input" type="text" placeholder="Type your full legal name..." value="' + esc(m1.signedName || '') + '" />' +
            '</div>' +
            (state.mod1Err ? '<div style="color:#dc2626; font-size:12.5px; font-weight:600;">⚠ ' + esc(state.mod1Err) + '</div>' : '') +
            '<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-primary" data-ob-action="submit-mod1">' + (isMod1Done() ? '✓ Update &amp; Continue to Module 2 →' : 'Submit Quiz &amp; Unlock Module 2 →') + '</button>' +
              (m1.acknowledgedAt ? '<span class="muted" style="font-size:11.5px;">Signed on ' + esc(new Date(m1.acknowledgedAt).toLocaleString()) + '</span>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderModule2() {
    var r = state.session.requirements || {};
    var wise = r.wiseAccount || {};
    var addr = r.address || {};

    return renderMediaPlayer(2) +
      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">Module 2 · 5 Mandatory Onboarding Requirements</h2>' +
          (isMod2Done() ? '<span class="status-pill status-in">✓ 5/5 Submitted</span>' : '<span class="status-pill status-break">All 5 Required</span>') +
        '</div>' +
        '<p class="muted" style="font-size:12.5px; margin:0 0 12px;">Your documents are stored privately in encrypted Cloudflare R2 storage for HR verification only under RA 10173. Drafts auto-save.</p>' +
        '<div class="ob-req-grid">' +
          '<div class="ob-upload-box' + (r.hasIdWithAddress ? ' is-ready' : '') + '">' +
            '<div style="display:flex; justify-content:space-between; align-items:center;"><strong>1. Valid Government ID with Address *</strong>' + (r.hasIdWithAddress ? '<span class="status-pill status-in" style="font-size:10px;">✓ Uploaded</span>' : '<span class="status-pill status-out" style="font-size:10px;">Required</span>') + '</div>' +
            '<div class="muted" style="font-size:11.5px;">JPG, PNG, or PDF (max 10 MB). Must clearly show your name and current residential address.</div>' +
            (r.idWithAddressName ? '<div style="font-size:12px; font-weight:600; color:#047857;">📎 ' + esc(r.idWithAddressName) + '</div>' : '') +
            (r.idWithAddressNote ? '<div style="font-size:11.5px; color:#dc2626; font-weight:600;">HR Note: ' + esc(r.idWithAddressNote) + '</div>' : '') +
            '<label class="btn btn-secondary btn-xs" style="align-self:flex-start; cursor:pointer;">' + (state.uploadingDoc === 'id_with_address' ? '⏳ Uploading…' : (r.hasIdWithAddress ? '↻ Replace Government ID' : '⬆ Upload Valid ID')) +
              '<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" data-ob-upload="id_with_address" hidden />' +
            '</label>' +
          '</div>' +
          '<div class="ob-upload-box' + (r.hasPhoto2x2 ? ' is-ready' : '') + '">' +
            '<div style="display:flex; justify-content:space-between; align-items:center;"><strong>2. 2x2 ID Picture *</strong>' + (r.hasPhoto2x2 ? '<span class="status-pill status-in" style="font-size:10px;">✓ Uploaded</span>' : '<span class="status-pill status-out" style="font-size:10px;">Required</span>') + '</div>' +
            '<div style="display:flex; gap:12px; align-items:center;">' +
              (r.photo2x2PreviewUrl ? '<img src="' + esc(r.photo2x2PreviewUrl) + '" alt="2x2 preview" class="ob-photo-preview" />' : '<div class="ob-photo-preview" style="display:flex;align-items:center;justify-content:center;font-size:22px;">👤</div>') +
              '<div style="font-size:11.5px; color:var(--text-secondary);">JPG/PNG (max 5 MB). <strong>This photo will be used for your Solari ERP and Rocket.Chat profile.</strong>' +
                (r.photo2x2Name ? '<div style="color:#047857; font-weight:600; margin-top:4px;">📎 ' + esc(r.photo2x2Name) + '</div>' : '') +
                (r.photo2x2Note ? '<div style="color:#dc2626; font-weight:600; margin-top:4px;">HR Note: ' + esc(r.photo2x2Note) + '</div>' : '') +
              '</div>' +
            '</div>' +
            '<label class="btn btn-secondary btn-xs" style="align-self:flex-start; cursor:pointer;">' + (state.uploadingDoc === 'photo_2x2' ? '⏳ Uploading…' : (r.hasPhoto2x2 ? '↻ Replace 2x2 Photo' : '⬆ Upload 2x2 ID Pic')) +
              '<input type="file" accept="image/jpeg,image/png,image/webp" data-ob-upload="photo_2x2" hidden />' +
            '</label>' +
          '</div>' +
        '</div>' +

        '<form id="ob-req-form" style="display:flex; flex-direction:column; gap:12px;">' +
          '<div style="padding:12px; border:1px solid var(--border, #e2e8f0); border-radius:10px;">' +
            '<strong style="font-size:13px;">3. Wise Account (Payout Destination) *</strong>' +
            '<div class="muted" style="font-size:11.5px; margin:2px 0 8px;">For payroll payouts only — <strong>never share your Wise password.</strong></div>' +
            '<div class="grid-2">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-wise-handle">Wise Email or Wise Tag *</label><input id="ob-wise-handle" class="input" required placeholder="name@email.com or @wisetag" value="' + esc(wise.handle || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-wise-holder">Account Holder Full Name *</label><input id="ob-wise-holder" class="input" required placeholder="Exact name on Wise account" value="' + esc(wise.holderName || '') + '" /></div>' +
            '</div>' +
          '</div>' +

          '<div style="padding:12px; border:1px solid var(--border, #e2e8f0); border-radius:10px;">' +
            '<strong style="font-size:13px;">4. Complete Residential Address *</strong>' +
            '<div class="grid-2" style="margin-top:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-street">Street / House No. *</label><input id="ob-addr-street" class="input" required placeholder="House/Unit #, Street Name" value="' + esc(addr.street || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-brgy">Barangay *</label><input id="ob-addr-brgy" class="input" required placeholder="Barangay" value="' + esc(addr.barangay || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-city">City / Municipality *</label><input id="ob-addr-city" class="input" required placeholder="City / Municipality" value="' + esc(addr.city || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-prov">Province *</label><input id="ob-addr-prov" class="input" required placeholder="Province / Metro Manila" value="' + esc(addr.province || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-zip">Postal Code *</label><input id="ob-addr-zip" class="input tabular" required placeholder="e.g. 1600" value="' + esc(addr.postalCode || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-active-phone">5. Active PH Mobile Number *</label><input id="ob-active-phone" class="input tabular" required placeholder="+63 9XX XXX XXXX or 09XX XXX XXXX" value="' + esc(r.activePhone || '') + '" /></div>' +
            '</div>' +
          '</div>' +

          '<div class="form-group" style="margin:0;">' +
            '<label class="form-label" for="ob-backup-isp">Primary ISP &amp; Backup Internet / Power Plan (Optional)</label>' +
            '<input id="ob-backup-isp" class="input" placeholder="e.g. PLDT Fiber 300Mbps + Globe Prepaid Wi-Fi &amp; Power Station" value="' + esc(r.backupIspNote || '') + '" />' +
          '</div>' +

          '<div style="display:flex; gap:10px; justify-content:space-between; flex-wrap:wrap; margin-top:4px;">' +
            '<button type="button" class="btn btn-secondary" data-ob-action="go-step" data-step="1">← Back to Module 1</button>' +
            '<button type="submit" class="btn btn-primary"' + (state.savingReq ? ' disabled' : '') + '>' + (state.savingReq ? '⏳ Saving…' : 'Save 5 Requirements &amp; Unlock Module 3 →') + '</button>' +
          '</div>' +
        '</form>' +
      '</div>';
  }

  function renderModule3() {
    var cards = (state.template && state.template.mod3Cards) || [];
    var quiz = (state.template && state.template.mod3Quiz) || [];

    var cardsHtml = '<div class="grid-2" style="margin-bottom:14px;">' + cards.map(function (c) {
      return '<div style="padding:12px 14px; border:1px solid var(--border, #e2e8f0); border-radius:10px; background:var(--surface-subtle, #f8fafc);">' +
        '<div style="font-weight:700; font-size:13px; margin-bottom:4px;">' + esc(c.title) + '</div>' +
        '<div style="font-size:12.5px; line-height:1.5; color:var(--text-secondary);">' + esc(c.body) + '</div>' +
      '</div>';
    }).join('') + '</div>';

    var quizHtml = quiz.map(function (q, qIdx) {
      var sel = state.mod3Answers[q.id];
      return '<div class="ob-quiz-q">' +
        '<div style="font-weight:700; font-size:13px;">' + (qIdx + 1) + '. ' + esc(q.question) + '</div>' +
        (q.options || []).map(function (opt, oIdx) {
          return '<label class="ob-quiz-opt">' +
            '<input type="radio" name="m3_' + esc(q.id) + '" value="' + oIdx + '"' + (sel === oIdx ? ' checked' : '') + ' data-ob-quiz="mod3" data-qid="' + esc(q.id) + '" />' +
            '<span>' + esc(opt) + '</span>' +
          '</label>';
        }).join('') +
      '</div>';
    }).join('');

    return renderMediaPlayer(3) +
      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">Module 3 · How to Use Solari ERP</h2>' +
          (isMod3Done() ? '<span class="status-pill status-in">✓ Completed</span>' : '<span class="status-pill status-break">4-Q Literacy Check</span>') +
        '</div>' +
        cardsHtml +
        '<div class="ob-gate-card">' +
          '<h3 style="font-size:14px; margin:0 0 10px;">Solari ERP Quick Literacy Check (100% Required · Retakable)</h3>' +
          quizHtml +
          (state.mod3Err ? '<div style="color:#dc2626; font-size:12.5px; font-weight:600; margin-bottom:8px;">⚠ ' + esc(state.mod3Err) + '</div>' : '') +
          '<div style="display:flex; gap:10px; justify-content:space-between; flex-wrap:wrap; margin-top:8px;">' +
            '<button type="button" class="btn btn-secondary" data-ob-action="go-step" data-step="2">← Back to Module 2</button>' +
            '<button type="button" class="btn btn-primary" data-ob-action="submit-mod3">' + (isMod3Done() ? '✓ Continue to Module 4 →' : 'Submit ERP Check &amp; Unlock Module 4 →') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderModule4() {
    var tr = state.clientTrack || ((state.template && state.template.clientTracks && state.template.clientTracks[0]) || {});
    var exps = tr.expectations || [];
    var scenarios = tr.scenarios || [];
    var m4 = state.session.mod4 || {};
    var savedAns = Array.isArray(m4.answers) ? m4.answers : ['', ''];

    return renderMediaPlayer(4) +
      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">Module 4 · Client Expectations (' + esc(tr.name || 'iPermit') + ')</h2>' +
          (isMod4Done() ? '<span class="status-pill status-in">✓ Completed</span>' : '<span class="status-pill status-billable">Final Step</span>') +
        '</div>' +
        '<ul style="margin:0 0 14px 18px; display:flex; flex-direction:column; gap:6px; font-size:13px; line-height:1.55;">' +
          exps.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') +
        '</ul>' +
        '<div class="ob-gate-card">' +
          '<h3 style="font-size:14px; margin:0 0 8px;">Client Readiness Scenarios (Evaluated by Gemini AI)</h3>' +
          '<p class="muted" style="font-size:12px; margin:0 0 12px;">Answer both brief real-world scenarios in your own words. You will receive instant constructive coaching.</p>' +
          scenarios.map(function (sc, idx) {
            return '<div class="form-group" style="margin-bottom:12px;">' +
              '<label class="form-label" for="ob-m4-ans-' + idx + '">Scenario ' + (idx + 1) + ': ' + esc(sc.prompt) + '</label>' +
              '<textarea id="ob-m4-ans-' + idx + '" class="textarea" rows="3" placeholder="Write your step-by-step response...">' + esc(savedAns[idx] || '') + '</textarea>' +
            '</div>';
          }).join('') +
          (m4.feedback
            ? '<div style="padding:10px 12px; border-radius:9px; background:rgba(16,185,129,0.1); border:1px solid rgba(16,185,129,0.35); margin-bottom:10px; font-size:12.5px; line-height:1.5;">' +
                '<strong>✨ Gemini AI Coaching' + (m4.score ? (' (Score: ' + Number(m4.score).toFixed(1) + '/5.0)') : '') + ':</strong> ' + esc(m4.feedback) +
              '</div>'
            : '') +
          '<div style="display:flex; gap:10px; justify-content:space-between; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary" data-ob-action="go-step" data-step="3">← Back to Module 3</button>' +
            '<button type="button" class="btn btn-primary" data-ob-action="submit-mod4"' + (state.evaluatingMod4 ? ' disabled' : '') + '>' +
              (state.evaluatingMod4 ? '⏳ Evaluating with Gemini AI…' : (isMod4Done() ? '✓ Re-evaluate or View Completion →' : 'Submit Scenarios &amp; Complete Onboarding →')) +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderStep5Complete() {
    var st = state.session.status;
    var isActivated = st === 'activated' || st === 'activated_rc_pending';
    return renderMediaPlayer(5) +
      '<div class="card" style="text-align:center; padding:28px 22px;">' +
        '<div style="font-size:42px; margin-bottom:8px;">🎉</div>' +
        '<h2 style="margin:0 0 8px; font-size:21px;">Onboarding Checklist 100% Complete!</h2>' +
        '<div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap; margin:14px 0;">' +
          '<span class="status-pill status-in">✓ 4 / 4 Modules Complete</span>' +
          '<span class="status-pill status-in">✓ 5 / 5 Requirements Submitted</span>' +
          '<span class="status-pill status-in">✓ RA 10173 &amp; Sanctions Signed</span>' +
        '</div>' +
        '<p style="max-width:600px; margin:12px auto; font-size:13.5px; line-height:1.6; color:var(--text-secondary);">' +
          (isActivated
            ? 'Your Solari ERP login and Rocket.Chat workspace have been activated! Check your email (' + esc(state.session.candidateEmail || '') + ') for your Welcome Pack and login links.'
            : 'Your onboarding checklist is complete! HR is verifying your requirements—once approved, your <strong>Solari ERP login</strong> and <strong>Rocket.Chat account</strong> will be activated automatically and sent to your email (' + esc(state.session.candidateEmail || '') + ').') +
        '</p>' +
        (state.isDemo
          ? '<div style="margin-top:16px;"><button type="button" class="btn btn-secondary btn-sm" data-ob-action="reset-demo">↻ Restart Preview Demo</button></div>'
          : '') +
      '</div>';
  }

  function renderAiSidecar() {
    var msgsHtml = state.aiMessages.map(function (m) {
      return '<div class="ob-msg ' + (m.role === 'user' ? 'ob-msg-user' : 'ob-msg-ai') + '">' + esc(m.text) + '</div>';
    }).join('');
    return '<aside class="ob-ai-sidecar">' +
      '<div class="ob-ai-head">' +
        '<div>' +
          '<div style="font-weight:700; font-size:13.5px;">✨ Ask Solari Onboarding AI</div>' +
          '<div style="font-size:11px; opacity:0.88;">Grounded in approved Solari Policy &amp; ERP Guides</div>' +
        '</div>' +
      '</div>' +
      '<div class="ob-ai-messages" id="ob-ai-messages">' + msgsHtml + (state.aiBusy ? '<div class="ob-msg ob-msg-ai">Thinking…</div>' : '') + '</div>' +
      '<form class="ob-ai-form" id="ob-ai-form">' +
        '<input type="text" id="ob-ai-input" class="input" style="flex:1; font-size:12.5px; padding:7px 10px;" placeholder="Ask about OT, breaks, RA 10173, Wise…" autocomplete="off" />' +
        '<button type="submit" class="btn btn-primary btn-xs"' + (state.aiBusy ? ' disabled' : '') + '>Ask</button>' +
      '</form>' +
    '</aside>';
  }

  function render() {
    var root = document.getElementById('ob-portal-root');
    if (!root) return;

    var progPill = document.getElementById('ob-progress-pill');
    if (progPill) progPill.textContent = completedCount() + ' / 4 Complete';
    var subEl = document.getElementById('ob-portal-sub');
    if (subEl && state.session.candidateName) {
      subEl.textContent = state.session.candidateName + ' · ' + (state.session.clientTrackName || 'Solari Staffing');
    }
    var demoBadge = document.getElementById('ob-demo-badge');
    if (demoBadge) demoBadge.hidden = !state.isDemo;

    if (state.mode === 'loading') {
      root.innerHTML = '<div class="room-center-card"><div class="room-spinner"></div><h2 style="margin:12px 0 6px; font-size:18px;">Loading your onboarding portal…</h2></div>';
      return;
    }
    if (state.mode === 'error') {
      root.innerHTML = '<div class="room-center-card" style="max-width:540px;">' +
        '<div style="font-size:34px; margin-bottom:8px;">🔒</div>' +
        '<h2 style="margin:0 0 8px;">Onboarding Link Unavailable</h2>' +
        '<p class="muted" style="font-size:13.5px;">' + esc(state.errorMsg || 'Please open the exact onboarding link emailed by HR, or contact jp@solaristaffing.com.') + '</p>' +
        '<div style="margin-top:14px;"><a href="onboarding.html?demo=agent" class="btn btn-secondary btn-sm">Launch Preview Demo →</a></div>' +
      '</div>';
      return;
    }

    var stepsMeta = [
      { n: 1, label: 'Policy & Sanctions', done: isMod1Done(), unlocked: true },
      { n: 2, label: 'Requirements (5)', done: isMod2Done(), unlocked: isMod1Done() },
      { n: 3, label: 'Solari ERP', done: isMod3Done(), unlocked: isMod1Done() && isMod2Done() },
      { n: 4, label: 'Client Expectations', done: isMod4Done(), unlocked: isMod1Done() && isMod2Done() && isMod3Done() },
      { n: 5, label: 'Complete', done: completedCount() === 4, unlocked: completedCount() === 4 }
    ];

    var stepperHtml = '<nav class="ob-stepper" aria-label="Onboarding progress">' +
      stepsMeta.map(function (st) {
        return '<button type="button" class="ob-step-btn' + (state.activeStep === st.n ? ' is-active' : '') + (st.done ? ' is-done' : '') + '"' +
          (st.unlocked ? '' : ' disabled') + ' data-ob-action="go-step" data-step="' + st.n + '">' +
          '<span class="ob-step-num">' + (st.done ? '✓' : st.n) + '</span>' +
          '<span>' + esc(st.label) + '</span>' +
        '</button>';
      }).join('') +
    '</nav>';

    var mainHtml = state.activeStep === 1 ? renderModule1()
      : (state.activeStep === 2 ? renderModule2()
      : (state.activeStep === 3 ? renderModule3()
      : (state.activeStep === 4 ? renderModule4() : renderStep5Complete())));

    root.innerHTML = stepperHtml +
      '<div class="ob-page-grid">' +
        '<div>' + mainHtml + '</div>' +
        renderAiSidecar() +
      '</div>';

    bindMediaEvents();
    var msgBox = document.getElementById('ob-ai-messages');
    if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;
  }

  function bindMediaEvents() {
    var el = document.getElementById('ob-media-el');
    if (!el) return;
    el.addEventListener('play', function () {
      state.isPlaying = true;
      var stg = document.getElementById('ob-media-stage');
      var orb = document.getElementById('ob-host-orb');
      if (stg) stg.classList.add('is-playing');
      if (orb) orb.classList.add('is-speaking');
    });
    function onStop() {
      state.isPlaying = false;
      var stg = document.getElementById('ob-media-stage');
      var orb = document.getElementById('ob-host-orb');
      if (stg) stg.classList.remove('is-playing');
      if (orb) orb.classList.remove('is-speaking');
    }
    el.addEventListener('pause', onStop);
    el.addEventListener('ended', function () {
      onStop();
      if (state.activeStep === 1 && state.activeMediaSlot === 'welcome_intro') {
        state.activeMediaSlot = 'mod1_company_policy';
        render();
        var nextEl = document.getElementById('ob-media-el');
        if (nextEl) { var p = nextEl.play(); if (p && p.catch) p.catch(function () {}); }
      }
    });
  }

  function handleDocUpload(kind, file) {
    if (!file) return;
    var maxMb = kind === 'photo_2x2' ? 5 : 10;
    if (file.size > maxMb * 1024 * 1024) {
      return showToast('File exceeds ' + maxMb + ' MB limit.');
    }
    if (kind === 'photo_2x2') {
      try {
        state.session.requirements.photo2x2PreviewUrl = URL.createObjectURL(file);
      } catch (_e) {}
    }
    if (state.isDemo || !apiBase() || !state.token) {
      if (kind === 'id_with_address') {
        state.session.requirements.hasIdWithAddress = true;
        state.session.requirements.idWithAddressName = file.name;
      } else {
        state.session.requirements.hasPhoto2x2 = true;
        state.session.requirements.photo2x2Name = file.name;
      }
      saveProgress({});
      showToast('Uploaded ' + file.name + ' (Preview Demo).');
      render();
      return;
    }

    state.uploadingDoc = kind;
    render();
    var fd = new FormData();
    fd.append('kind', kind);
    fd.append('file', file, file.name);
    fetch(apiBase() + '/api/onboarding/public/' + encodeURIComponent(state.token) + '/upload-doc', {
      method: 'POST',
      body: fd
    }).then(function (r) { return r.json(); }).then(function (res) {
      state.uploadingDoc = '';
      if (!res || !res.ok) {
        showToast('Upload failed: ' + ((res && res.error) || 'Please try again.'));
      } else {
        if (kind === 'id_with_address') {
          state.session.requirements.hasIdWithAddress = true;
          state.session.requirements.idWithAddressName = res.fileName || file.name;
          state.session.requirements.idWithAddressNote = '';
        } else {
          state.session.requirements.hasPhoto2x2 = true;
          state.session.requirements.photo2x2Name = res.fileName || file.name;
          state.session.requirements.photo2x2Note = '';
        }
        showToast('Uploaded ' + (res.fileName || file.name) + ' securely!');
      }
      render();
    }).catch(function (err) {
      state.uploadingDoc = '';
      showToast('Upload error: ' + ((err && err.message) || err));
      render();
    });
  }

  function bindGlobalEvents() {
    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.dataset && t.dataset.obQuiz === 'mod1') {
        state.mod1Answers[t.dataset.qid] = Number(t.value);
      } else if (t.dataset && t.dataset.obQuiz === 'mod3') {
        state.mod3Answers[t.dataset.qid] = Number(t.value);
      } else if (t.dataset && t.dataset.obUpload) {
        handleDocUpload(t.dataset.obUpload, t.files && t.files[0]);
      }
    });

    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-ob-action]') : null;
      if (!btn) return;
      var act = btn.dataset.obAction;
      if (act === 'go-step') {
        var stepNum = Number(btn.dataset.step || 1);
        state.activeStep = stepNum;
        state.isPlaying = false;
        render();
      } else if (act === 'switch-mod1-clip') {
        state.activeMediaSlot = btn.dataset.slot || 'welcome_intro';
        state.isPlaying = false;
        render();
      } else if (act === 'toggle-transcript') {
        state.showTranscript = !state.showTranscript;
        render();
      } else if (act === 'submit-mod1') {
        var quiz = (state.template && state.template.mod1Quiz) || [];
        var correct = 0;
        quiz.forEach(function (q) {
          if (state.mod1Answers[q.id] === Number(q.correctIndex)) correct++;
        });
        var ackEl = document.getElementById('ob-m1-ack');
        var sigEl = document.getElementById('ob-m1-signed-name');
        var sigName = sigEl ? sigEl.value.trim() : '';
        if (correct < quiz.length) {
          state.mod1Err = 'You got ' + correct + '/' + quiz.length + ' correct. Review the policy cards above and score 100% to continue.';
          render();
          return;
        }
        if (!ackEl || !ackEl.checked) {
          state.mod1Err = 'Please check the policy & RA 10173 acknowledgment box.';
          render();
          return;
        }
        if (sigName.length < 3) {
          state.mod1Err = 'Please type your full legal name as your digital signature.';
          render();
          return;
        }
        state.mod1Err = '';
        state.session.mod1 = {
          watched: true,
          quizScore: 100,
          quizPassed: true,
          policyAcknowledged: true,
          signedName: sigName,
          acknowledgedAt: new Date().toISOString()
        };
        saveProgress({ mod1: state.session.mod1 }).then(function () {
          state.activeStep = 2;
          state.isPlaying = false;
          showToast('Module 1 complete! Module 2 unlocked.');
          render();
        });
      } else if (act === 'submit-mod3') {
        var q3 = (state.template && state.template.mod3Quiz) || [];
        var ok3 = 0;
        q3.forEach(function (q) {
          if (state.mod3Answers[q.id] === Number(q.correctIndex)) ok3++;
        });
        if (ok3 < q3.length) {
          state.mod3Err = 'You scored ' + ok3 + '/' + q3.length + '. Review the Solari ERP cards above and score 100% to unlock Module 4.';
          render();
          return;
        }
        state.mod3Err = '';
        state.session.mod3 = { watched: true, quizScore: 100, quizPassed: true, completedAt: new Date().toISOString() };
        saveProgress({ mod3: state.session.mod3 }).then(function () {
          state.activeStep = 4;
          state.isPlaying = false;
          showToast('Module 3 complete! Final module unlocked.');
          render();
        });
      } else if (act === 'submit-mod4') {
        var tr = state.clientTrack || ((state.template && state.template.clientTracks && state.template.clientTracks[0]) || {});
        var scs = tr.scenarios || [];
        var ans = scs.map(function (_s, idx) {
          var ta = document.getElementById('ob-m4-ans-' + idx);
          return ta ? ta.value.trim() : '';
        });
        if (ans.some(function (a) { return a.length < 15; })) {
          return showToast('Please write a brief, clear response (at least 15 characters) for both scenarios.');
        }
        state.session.mod4.answers = ans;
        state.evaluatingMod4 = true;
        render();
        var evalEndpoint = apiBase() + '/api/onboarding/public/' + encodeURIComponent(state.isDemo ? 'demo' : state.token) + '/evaluate-scenario';
        var payload = {
          answers: scs.map(function (sc, idx) { return { prompt: sc.prompt, answer: ans[idx] }; })
        };
        var reqProm = apiBase()
          ? fetch(evalEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).then(function (r) { return r.json(); })
          : Promise.resolve({ ok: true, passed: true, score: 4.6, feedback: 'Great job! Your responses align with Solari client expectations, SOP discipline, and rapid escalation.' });
        reqProm.then(function (res) {
          state.evaluatingMod4 = false;
          var passed = !res || res.passed !== false;
          state.session.mod4 = {
            watched: true,
            answers: ans,
            score: (res && res.score) || 4.5,
            feedback: (res && res.feedback) || 'Strong alignment with Solari client expectations!',
            completed: passed,
            completedAt: passed ? new Date().toISOString() : ''
          };
          saveProgress({ mod4: state.session.mod4 }).then(function () {
            if (passed) {
              state.activeStep = 5;
              showToast('All 4 onboarding modules complete!');
            }
            render();
          });
        }).catch(function () {
          state.evaluatingMod4 = false;
          state.session.mod4 = { watched: true, answers: ans, score: 4.5, feedback: 'Responses saved! Thank you for completing the client readiness scenarios.', completed: true, completedAt: new Date().toISOString() };
          saveProgress({ mod4: state.session.mod4 }).then(function () {
            state.activeStep = 5;
            render();
          });
        });
      } else if (act === 'reset-demo') {
        try { if (global.localStorage) global.localStorage.removeItem('solari_ob_demo_v1'); } catch (_e) {}
        global.location.reload();
      }
    });

    document.addEventListener('submit', function (e) {
      if (e.target && e.target.id === 'ob-req-form') {
        e.preventDefault();
        var r = state.session.requirements;
        if (!r.hasIdWithAddress) return showToast('Please upload #1: Valid Government ID with Address.');
        if (!r.hasPhoto2x2) return showToast('Please upload #2: 2x2 ID Picture.');
        var rawPhone = (document.getElementById('ob-active-phone') || {}).value || '';
        var normPhone = normalizePhPhone(rawPhone);
        if (!normPhone) return showToast('Please enter a valid PH mobile number (+63 9XX XXX XXXX or 09XX XXX XXXX).');
        r.wiseAccount = {
          handle: ((document.getElementById('ob-wise-handle') || {}).value || '').trim(),
          holderName: ((document.getElementById('ob-wise-holder') || {}).value || '').trim()
        };
        r.address = {
          street: ((document.getElementById('ob-addr-street') || {}).value || '').trim(),
          barangay: ((document.getElementById('ob-addr-brgy') || {}).value || '').trim(),
          city: ((document.getElementById('ob-addr-city') || {}).value || '').trim(),
          province: ((document.getElementById('ob-addr-prov') || {}).value || '').trim(),
          postalCode: ((document.getElementById('ob-addr-zip') || {}).value || '').trim()
        };
        r.activePhone = normPhone;
        r.backupIspNote = ((document.getElementById('ob-backup-isp') || {}).value || '').trim();
        state.savingReq = true;
        render();
        saveProgress({ requirements: r }).then(function () {
          state.savingReq = false;
          state.activeStep = 3;
          state.isPlaying = false;
          showToast('All 5 requirements saved! Module 3 unlocked.');
          render();
        });
      } else if (e.target && e.target.id === 'ob-ai-form') {
        e.preventDefault();
        var inp = document.getElementById('ob-ai-input');
        var q = inp ? inp.value.trim() : '';
        if (!q || state.aiBusy) return;
        inp.value = '';
        state.aiMessages.push({ role: 'user', text: q });
        state.aiBusy = true;
        render();
        var askUrl = apiBase() + '/api/onboarding/public/' + encodeURIComponent(state.isDemo ? 'demo' : state.token) + '/ask';
        var askProm = apiBase()
          ? fetch(askUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ moduleId: 'module_' + state.activeStep, question: q }) }).then(function (r) { return r.json(); })
          : Promise.resolve({ ok: true, answer: 'Please refer to the policy and ERP guides on screen, or reach out to HR at jp@solaristaffing.com for personal exceptions.' });
        askProm.then(function (res) {
          state.aiBusy = false;
          state.aiMessages.push({ role: 'ai', text: (res && res.answer) || 'Please contact HR at jp@solaristaffing.com if you need additional details.' });
          render();
        }).catch(function () {
          state.aiBusy = false;
          state.aiMessages.push({ role: 'ai', text: 'I could not reach the assistant right now. Please check the policy cards or message HR at jp@solaristaffing.com.' });
          render();
        });
      }
    });
  }

  function boot() {
    bindGlobalEvents();
    var params = new URLSearchParams((global.location && global.location.search) || '');
    var demoParam = params.get('demo');
    var tok = (params.get('token') || '').trim();
    var trackParam = (params.get('track') || 'ipermit-general').trim();

    if (demoParam) {
      state.isDemo = true;
      try {
        var saved = global.localStorage && global.localStorage.getItem('solari_ob_demo_v1');
        if (saved) {
          var parsed = JSON.parse(saved);
          if (parsed && parsed.session) state.session = Object.assign(state.session, parsed.session);
          if (parsed && parsed.activeStep) state.activeStep = parsed.activeStep;
        }
      } catch (_e) {}
      var baseTracks = (state.template && state.template.clientTracks) || [];
      state.clientTrack = baseTracks.find(function (t) { return t.id === trackParam; }) || baseTracks[0] || null;
      if (state.clientTrack) {
        state.session.clientTrack = state.clientTrack.id;
        state.session.clientTrackName = state.clientTrack.name;
      }
      if (apiBase()) {
        fetch(apiBase() + '/api/onboarding/public/demo?track=' + encodeURIComponent(trackParam))
          .then(function (r) { return r.json(); })
          .then(function (res) {
            if (res && res.ok && res.template) state.template = res.template;
            if (res && res.clientTrack) state.clientTrack = res.clientTrack;
            state.mode = 'ready';
            render();
          }).catch(function () {
            state.mode = 'ready';
            render();
          });
      } else {
        state.mode = 'ready';
        render();
      }
      return;
    }

    if (!tok) {
      state.mode = 'error';
      state.errorMsg = 'Missing onboarding token. Please open the personalized onboarding link emailed by Solari Staffing HR.';
      render();
      return;
    }

    state.token = tok;
    fetch(apiBase() + '/api/onboarding/public/' + encodeURIComponent(tok))
      .then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
      .then(function (out) {
        if (!out.data || !out.data.ok || !out.data.session) {
          state.mode = 'error';
          state.errorMsg = (out.data && out.data.error) || 'Invalid onboarding link.';
          render();
          return;
        }
        state.session = Object.assign(state.session, out.data.session);
        if (out.data.template) state.template = out.data.template;
        if (out.data.clientTrack) state.clientTrack = out.data.clientTrack;
        if (completedCount() >= 4) state.activeStep = 5;
        else if (isMod1Done() && isMod2Done() && isMod3Done()) state.activeStep = 4;
        else if (isMod1Done() && isMod2Done()) state.activeStep = 3;
        else if (isMod1Done()) state.activeStep = 2;
        else state.activeStep = 1;
        state.mode = 'ready';
        render();
      }).catch(function (err) {
        state.mode = 'error';
        state.errorMsg = (err && err.message) || 'Could not load onboarding portal.';
        render();
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
