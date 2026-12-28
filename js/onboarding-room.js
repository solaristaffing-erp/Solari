(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var Seeds = Solari.OnboardingSeeds || {};

  var state = {
    mode: 'loading', // 'loading' | 'error' | 'ready'
    portalMode: 'new_hire', // 'new_hire' | 'profile_update'
    errorMsg: '',
    isDemo: false,
    token: '',
    activeStep: 1, // 1 | 2 | 3 | 4 | 5
    activeMediaSlot: 'welcome_intro',
    showTranscript: false,
    showEntryOverlay: true,
    audioUnlocked: false,
    autoPlay: true,
    playbackRate: 1,
    audioBlocked: false,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    template: JSON.parse(JSON.stringify(Seeds.DEFAULT_TEMPLATE || {})),
    clientTrack: null,
    workflowMetrics: null,
    session: {
      candidateName: 'Alex Santos (Demo)',
      candidateEmail: 'alex.santos@example.com',
      roleTrack: 'Agent',
      clientTrack: 'ipermit-final-inspection',
      clientTrackName: 'iPermit — Final Inspections',
      startDate: '2026-12-28',
      status: 'invited',
      completedCount: 0,
      signedPosition: (Seeds.DEMO_SIGNED_POSITIONS && Seeds.DEMO_SIGNED_POSITIONS['ipermit-final-inspection']) || null,
      mod1: { watched: false, quizPassed: false, quizScore: 0, policyAcknowledged: false, signedName: '', acknowledgedAt: '' },
      requirements: {
        hasIdWithAddress: false,
        idWithAddressName: '',
        idWithAddressPreviewUrl: '',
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
        backupIspNote: '',
        emergencyContact: ''
      },
      mod3: { watched: false, slidesViewed: 1, completed: false },
      mod4: { watched: false, acknowledged: false, acknowledgedAt: '', completed: false }
    },
    mod1Answers: {},
    mod1Checked: false,
    mod1Err: '',
    erpSlideIdx: 0,
    erpSlidesVisited: { 0: true },
    savingReq: false,
    verifyingReq: false,
    reqAiErr: '',
    uploadingDoc: '',
    demoUploads: { id_with_address: '', photo_2x2: '' },
    aiMessages: [
      { role: 'ai', text: 'Hi! I am the Solari Onboarding AI Assistant. Ask me anything about our 7 WFH policies, sanctions, requirements, real Solari ERP screens, or your signed role expectations.' }
    ],
    aiBusy: false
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
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 4200);
  }

  function apiBase() {
    if (global.SOLARI_API_BASE_URL) return String(global.SOLARI_API_BASE_URL).replace(/\/+$/, '');
    if (global.location && global.location.protocol && global.location.protocol.indexOf('http') === 0) {
      return global.location.origin;
    }
    return '';
  }

  function fmtSec(sec) {
    var s = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function formatPhp(n) {
    var num = Number(n);
    if (!Number.isFinite(num) || num <= 0) return 'Per Contract';
    return '₱' + num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function getActiveTrack() {
    if (state.clientTrack) return state.clientTrack;
    var list = (state.template && state.template.clientTracks) || Seeds.DEFAULT_CLIENT_TRACKS || [];
    return list.find(function (t) { return t && t.id === state.session.clientTrack; }) || list[0] || {};
  }

  function isProfileUpdateMode() {
    return state.portalMode === 'profile_update' || Boolean(state.session && state.session.mode === 'profile_update');
  }

  function totalSteps() {
    return isProfileUpdateMode() ? 2 : 4;
  }

  function isMod1Done() {
    if (isProfileUpdateMode()) {
      return Boolean(state.session.mod1 && state.session.mod1.policyAcknowledged && String(state.session.mod1.signedName || '').trim().length >= 3);
    }
    return Boolean(state.session.mod1 && state.session.mod1.quizPassed && state.session.mod1.policyAcknowledged);
  }

  function isMod2Done() {
    var r = state.session.requirements || {};
    var wise = r.wiseAccount || {};
    var addr = r.address || {};
    var idReup = r.idWithAddressStatus === 'reupload_requested';
    var phReup = r.photo2x2Status === 'reupload_requested';
    var aiFailed = Boolean(r.aiVerification && r.aiVerification.passed === false);
    return Boolean(
      r.hasIdWithAddress && !idReup &&
      r.hasPhoto2x2 && !phReup &&
      !aiFailed &&
      String(wise.handle || '').trim() &&
      String(wise.holderName || '').trim() &&
      String(addr.street || '').trim() &&
      String(addr.city || '').trim() &&
      String(r.activePhone || '').trim()
    );
  }

  function isMod3Done() {
    return Boolean(state.session.mod3 && (state.session.mod3.completed || state.session.mod3.quizPassed));
  }

  function isMod4Done() {
    return Boolean(state.session.mod4 && (state.session.mod4.completed || state.session.mod4.acknowledged));
  }

  function completedCount() {
    if (isProfileUpdateMode()) {
      return (isMod1Done() ? 1 : 0) + (isMod2Done() ? 1 : 0);
    }
    return (isMod1Done() ? 1 : 0) + (isMod2Done() ? 1 : 0) + (isMod3Done() ? 1 : 0) + (isMod4Done() ? 1 : 0);
  }

  function erpSlidesCount() {
    var slides = (state.template && Array.isArray(state.template.erpWalkthroughSlides) && state.template.erpWalkthroughSlides.length)
      ? state.template.erpWalkthroughSlides
      : (Seeds.ERP_WALKTHROUGH_SLIDES || []);
    return slides.length || 5;
  }

  function erpVisitedCount() {
    var n = 0;
    for (var i = 0; i < erpSlidesCount(); i++) {
      if (state.erpSlidesVisited[i]) n++;
    }
    return n;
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
          var dk = isProfileUpdateMode() ? 'solari_ob_demo_pu_v1' : 'solari_ob_demo_v2';
          global.localStorage.setItem(dk, JSON.stringify({
            session: state.session,
            activeStep: state.activeStep,
            erpSlidesVisited: state.erpSlidesVisited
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

  function goToStep(stepNum, shouldAutoPlay) {
    state.activeStep = Math.max(1, Math.min(5, Number(stepNum || 1)));
    state.isPlaying = false;
    state.currentTime = 0;
    state.duration = 0;
    state.audioBlocked = false;
    render();
    try { global.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_e) { global.scrollTo(0, 0); }
    if (shouldAutoPlay !== false && state.autoPlay && state.audioUnlocked) {
      tryAutoPlayMedia();
    }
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
      var tr = getActiveTrack();
      return {
        key: 'mod4_' + (tr.id || 'client'),
        label: 'Module 4 · ' + (tr.name || 'Role & Client Expectations'),
        url: tr.audioUrl || 'assets/onboarding-audio/mod4_client_ipermit.mp3',
        fallbackUrl: tr.fallbackAudioUrl || 'assets/onboarding-audio/mod4_client_ipermit.mp3',
        mediaType: tr.mediaType || 'audio/mpeg',
        voice: tr.voice || 'Alnilam',
        script: tr.script || ''
      };
    }
    return bm.outro_complete || {};
  }

  function renderMediaStageInner(step) {
    var media = getMediaForStep(step);
    var url = media.url || '';
    var isVideo = Boolean((media.mediaType && media.mediaType.indexOf('video') === 0) || /\.mp4(\?|$)/i.test(url));
    var step1Toggle = step === 1
      ? '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-xs ' + (state.activeMediaSlot !== 'mod1_company_policy' ? 'btn-primary' : 'btn-secondary') + '" data-ob-action="switch-mod1-clip" data-slot="welcome_intro">1a. Welcome Intro</button>' +
          '<button type="button" class="btn btn-xs ' + (state.activeMediaSlot === 'mod1_company_policy' ? 'btn-primary' : 'btn-secondary') + '" data-ob-action="switch-mod1-clip" data-slot="mod1_company_policy">1b. Policies &amp; Sanctions</button>' +
        '</div>'
      : '';

    return '<div class="ob-media-stage' + (state.isPlaying ? ' is-playing' : '') + '" id="ob-media-stage">' +
      '<div class="ob-media-header">' +
        '<div class="ob-host-row">' +
          '<div class="ob-host-orb' + (state.isPlaying ? ' is-speaking' : '') + '" id="ob-host-orb">SOLARI</div>' +
          '<div>' +
            '<div style="font-size:11px; text-transform:uppercase; letter-spacing:0.06em; color:#a5b4fc; font-weight:700;">Solari AI Host · ' + esc(media.voice || 'Alnilam') + '</div>' +
            '<div style="font-size:15px; font-weight:700; margin-top:2px;">' + esc(media.label || ('Module ' + step)) + '</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<div class="ob-waveform" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>' +
          step1Toggle +
          '<button type="button" class="ob-autoplay-btn' + (state.autoPlay ? '' : ' is-off') + '" data-ob-action="toggle-autoplay" title="Auto-play briefing when entering each module">Auto-Play: ' + (state.autoPlay ? 'ON' : 'OFF') + '</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-ob-action="toggle-transcript">' + (state.showTranscript ? 'Hide Transcript' : '📝 Transcript') + '</button>' +
        '</div>' +
      '</div>' +
      (isVideo
        ? '<video id="ob-media-el" class="ob-media-video" controls playsinline preload="metadata" src="' + esc(url) + '"></video>'
        : '<audio id="ob-media-el" preload="metadata" src="' + esc(url) + '" data-fallback-src="' + esc(media.fallbackUrl || '') + '" style="display:none;"></audio>' +
          '<div class="ob-custom-player">' +
            '<button type="button" class="ob-play-btn" id="ob-play-toggle" data-ob-action="toggle-play" aria-label="Play or pause">' + (state.isPlaying ? '⏸' : '▶') + '</button>' +
            '<span class="ob-time-lbl" id="ob-time-cur">' + fmtSec(state.currentTime) + '</span>' +
            '<input type="range" class="ob-scrubber" id="ob-scrubber" min="0" max="100" step="0.1" value="0" aria-label="Audio progress" />' +
            '<span class="ob-time-lbl" id="ob-time-dur">' + fmtSec(state.duration) + '</span>' +
            '<button type="button" class="ob-speed-btn" id="ob-speed-btn" data-ob-action="cycle-speed">' + state.playbackRate + 'x</button>' +
          '</div>') +
      (state.audioBlocked
        ? '<button type="button" class="ob-resume-audio-btn" data-ob-action="resume-audio">▶ Resume Audio Briefing</button>'
        : '') +
      (state.showTranscript && media.script
        ? '<div class="ob-transcript-box"><strong>Briefing Transcript:</strong><div style="margin-top:4px;">' + esc(media.script) + '</div></div>'
        : '') +
    '</div>';
  }

  function renderMediaPlayer(step) {
    return '<div id="ob-media-stage-host">' + renderMediaStageInner(step) + '</div>';
  }

  function renderMediaStageOnly() {
    var host = document.getElementById('ob-media-stage-host');
    if (!host) return;
    host.innerHTML = renderMediaStageInner(state.activeStep);
    bindMediaEvents();
  }

  function updatePlaybackButtons() {
    var stage = document.getElementById('ob-media-stage');
    var orb = document.getElementById('ob-host-orb');
    var pBtn = document.getElementById('ob-play-toggle');
    if (stage) stage.classList.toggle('is-playing', state.isPlaying);
    if (orb) orb.classList.toggle('is-speaking', state.isPlaying);
    if (pBtn) pBtn.textContent = state.isPlaying ? '⏸' : '▶';
  }

  function tryAutoPlayMedia() {
    var el = document.getElementById('ob-media-el');
    if (!el) return;
    try { el.playbackRate = state.playbackRate || 1; } catch (_e) {}
    var p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(function () {
        state.audioBlocked = false;
        state.isPlaying = true;
        updatePlaybackButtons();
        var rb = document.querySelector('.ob-resume-audio-btn');
        if (rb) rb.remove();
      }).catch(function () {
        state.audioBlocked = true;
        state.isPlaying = false;
        renderMediaStageOnly();
      });
    }
  }

  function bindMediaEvents() {
    var el = document.getElementById('ob-media-el');
    if (!el) return;
    try { el.playbackRate = state.playbackRate || 1; } catch (_e) {}

    el.addEventListener('error', function () {
      var fb = el.getAttribute('data-fallback-src');
      if (fb && el.getAttribute('src') !== fb && !el.dataset.triedFallback) {
        el.dataset.triedFallback = '1';
        el.setAttribute('src', fb);
        try { el.load(); } catch (_e) {}
      }
    });
    el.addEventListener('loadedmetadata', function () {
      state.duration = el.duration || 0;
      var durEl = document.getElementById('ob-time-dur');
      if (durEl) durEl.textContent = fmtSec(state.duration);
    });
    el.addEventListener('timeupdate', function () {
      state.currentTime = el.currentTime || 0;
      state.duration = el.duration || state.duration || 0;
      var curEl = document.getElementById('ob-time-cur');
      var durEl = document.getElementById('ob-time-dur');
      var scrub = document.getElementById('ob-scrubber');
      if (curEl) curEl.textContent = fmtSec(state.currentTime);
      if (durEl && state.duration > 0) durEl.textContent = fmtSec(state.duration);
      if (scrub && state.duration > 0) scrub.value = String((state.currentTime / state.duration) * 100);
    });
    el.addEventListener('play', function () {
      state.isPlaying = true;
      state.audioBlocked = false;
      updatePlaybackButtons();
    });
    el.addEventListener('pause', function () {
      state.isPlaying = false;
      updatePlaybackButtons();
    });
    el.addEventListener('ended', function () {
      state.isPlaying = false;
      updatePlaybackButtons();
      if (state.activeStep === 1 && state.activeMediaSlot === 'welcome_intro') {
        state.activeMediaSlot = 'mod1_company_policy';
        state.currentTime = 0;
        state.duration = 0;
        renderMediaStageOnly();
        if (state.autoPlay) tryAutoPlayMedia();
      }
    });

    var scrub = document.getElementById('ob-scrubber');
    if (scrub) {
      scrub.addEventListener('input', function () {
        if (el.duration && Number.isFinite(el.duration)) {
          el.currentTime = (Number(scrub.value || 0) / 100) * el.duration;
        }
      });
    }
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
      var qStateCls = '';
      if (state.mod1Checked) {
        qStateCls = sel === Number(q.correctIndex) ? ' is-correct' : ' is-wrong';
      }
      return '<div class="ob-quiz-q' + qStateCls + '">' +
        '<div style="font-weight:700; font-size:13px;">' + (qIdx + 1) + '. ' + esc(q.question) +
          (state.mod1Checked ? (sel === Number(q.correctIndex) ? ' <span style="color:#059669;">✓</span>' : ' <span style="color:#dc2626;">✕ Review</span>') : '') +
        '</div>' +
        (q.options || []).map(function (opt, oIdx) {
          return '<label class="ob-quiz-opt">' +
            '<input type="radio" name="m1_' + esc(q.id) + '" value="' + oIdx + '"' + (sel === oIdx ? ' checked' : '') + ' data-ob-quiz="mod1" data-qid="' + esc(q.id) + '" />' +
            '<span>' + esc(opt) + '</span>' +
          '</label>';
        }).join('') +
      '</div>';
    }).join('');

    var isPu = isProfileUpdateMode();
    return (isPu ? '' : renderMediaPlayer(1)) +
      '<div class="card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<h2 class="card-title" style="margin:0;">' + (isPu ? 'Step 1 of 2 · Updated WFH &amp; Company Policies + RA 10173 Signature' : 'Module 1 · 7 WFH &amp; Philippine VA Policies + Sanctions Grid') + '</h2>' +
          '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-ghost btn-xs" data-ob-action="expand-all-policies">Expand All</button>' +
            '<button type="button" class="btn btn-ghost btn-xs" data-ob-action="collapse-all-policies">Collapse All</button>' +
            (isMod1Done() ? '<span class="status-pill status-in">✓ Signed</span>' : (isPu ? '<span class="status-pill status-billable">Policy Signature Required</span>' : '<span class="status-pill status-break">Only Quiz Gate</span>')) +
          '</div>' +
        '</div>' +
        '<div class="ob-policy-list" id="ob-policy-list">' + policyCardsHtml + '</div>' +
        '<h3 style="font-size:14px; margin:16px 0 8px;">Escalation &amp; Sanctions Grid (Levels 1 – 3)</h3>' +
        '<div class="table-wrap">' +
          '<table class="ob-sanctions-table">' +
            '<thead><tr><th style="width:22%;">Level</th><th style="width:44%;">Examples</th><th>Action &amp; Due Process</th></tr></thead>' +
            '<tbody>' + sanctionsRows + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="muted" style="font-size:11.5px; margin-top:6px;">All Level 2 and Level 3 sanctions follow documented Due Process (Notice to Explain / NTE) in compliance with Philippine labor &amp; RA 10173 privacy standards.</div>' +
        '<div class="ob-gate-card">' +
          '<h3 style="font-size:14px; margin:0 0 10px;">' + (isPu ? 'RA 10173 Data Privacy &amp; WFH Policy Digital Signature' : 'Module 1 Comprehension Check (100% Required) &amp; RA 10173 Signature') + '</h3>' +
          (isPu ? '' : quizHtml) +
          '<div style="margin-top:' + (isPu ? '4px' : '12px; padding-top:12px; border-top:1px solid var(--border, #e2e8f0);') + ' display:flex; flex-direction:column; gap:10px;">' +
            '<label style="display:flex; align-items:flex-start; gap:8px; font-size:12.5px; cursor:pointer;">' +
              '<input type="checkbox" id="ob-m1-ack"' + (m1.policyAcknowledged ? ' checked' : '') + ' style="margin-top:3px;" />' +
              '<span>I have read, understood, and agree to abide by all <strong>7 Solari Staffing WFH &amp; VA Policies</strong>, <strong>Philippine Data Privacy Act (RA 10173)</strong> &amp; AI safety guidelines, and the <strong>Level 1–3 Escalation &amp; Sanctions Grid</strong>.</span>' +
            '</label>' +
            '<div class="form-group" style="margin:0; max-width:380px;">' +
              '<label class="form-label" for="ob-m1-signed-name">Typed Full Legal Name (Digital Signature) *</label>' +
              '<input id="ob-m1-signed-name" class="input" type="text" placeholder="Type your full legal name..." value="' + esc(m1.signedName || (isPu ? (state.session.candidateName || '') : '')) + '" />' +
            '</div>' +
            (state.mod1Err ? '<div style="color:#dc2626; font-size:12.5px; font-weight:600;">⚠ ' + esc(state.mod1Err) + '</div>' : '') +
            '<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-primary" data-ob-action="submit-mod1">' + (isPu ? (isMod1Done() ? '✓ Update Signature &amp; Continue to Step 2 →' : 'Sign Policy &amp; Continue to Step 2 →') : (isMod1Done() ? '✓ Update &amp; Continue to Module 2 →' : 'Submit Check &amp; Unlock Module 2 →')) + '</button>' +
              (m1.acknowledgedAt ? '<span class="muted" style="font-size:11.5px;">Signed on ' + esc(new Date(m1.acknowledgedAt).toLocaleString()) + '</span>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderAiVerificationPanel(aiVer) {
    if (!aiVer || !Array.isArray(aiVer.checks) || !aiVer.checks.length) return '';
    var cls = aiVer.passed ? (aiVer.overallStatus === 'verified_with_warnings' ? 'is-warn' : 'is-pass') : 'is-fail';
    var badge = aiVer.passed
      ? (aiVer.overallStatus === 'verified_with_warnings'
          ? '<span class="status-pill status-break" style="font-size:10.5px;">⚠ Verified with Notes</span>'
          : '<span class="status-pill status-in" style="font-size:10.5px;">✓ AI Verified</span>')
      : '<span class="status-pill status-late" style="font-size:10.5px;">✕ Action Required</span>';
    var rows = aiVer.checks.map(function (ch) {
      var st = ch.status === 'fail' ? 'fail' : (ch.status === 'warn' ? 'warn' : 'pass');
      var pill = st === 'fail'
        ? '<span class="status-pill status-late" style="font-size:10px; flex-shrink:0;">✕ Fix</span>'
        : (st === 'warn'
            ? '<span class="status-pill status-break" style="font-size:10px; flex-shrink:0;">⚠ Check</span>'
            : '<span class="status-pill status-in" style="font-size:10px; flex-shrink:0;">✓ Pass</span>');
      return '<div class="ob-ai-check-row is-' + st + '">' +
        '<div style="min-width:0;"><strong>' + esc(ch.label || ch.key) + '</strong><div class="muted" style="font-size:11.5px; margin-top:2px;">' + esc(ch.detail || '') + '</div></div>' +
        pill +
      '</div>';
    }).join('');
    return '<div class="ob-ai-verify-panel ' + cls + '" id="ob-ai-verify-panel">' +
      '<div class="ob-ai-verify-head">' +
        '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;"><strong>🤖 AI Requirement Accuracy Check</strong>' + badge + '</div>' +
        (aiVer.verifiedAt ? '<span class="muted" style="font-size:11px;">' + esc(new Date(aiVer.verifiedAt).toLocaleString()) + '</span>' : '') +
      '</div>' +
      (aiVer.summary ? '<div style="font-size:12px; color:var(--text-secondary);">' + esc(aiVer.summary) + '</div>' : '') +
      '<div class="ob-ai-check-grid">' + rows + '</div>' +
    '</div>';
  }

  function renderModule2() {
    var r = state.session.requirements || {};
    var wise = r.wiseAccount || {};
    var addr = r.address || {};
    var idReup = r.idWithAddressStatus === 'reupload_requested';
    var phReup = r.photo2x2Status === 'reupload_requested';
    var idBoxCls = idReup ? ' is-reupload' : (r.hasIdWithAddress ? ' is-ready' : '');
    var phBoxCls = phReup ? ' is-reupload' : (r.hasPhoto2x2 ? ' is-ready' : '');
    var anyReupBanner = (idReup || phReup)
      ? '<div class="ob-reupload-alert">' +
          '<strong>⚠ HR Requested Document Re-upload</strong>' +
          '<div style="margin-top:3px;">' +
            (idReup ? ('<div>• <strong>Valid Government ID:</strong> ' + esc(r.idWithAddressNote || 'Please upload a clearer valid ID with address.') + '</div>') : '') +
            (phReup ? ('<div>• <strong>2x2 ID Picture:</strong> ' + esc(r.photo2x2Note || 'Please upload a clearer front-facing 2x2 photo.') + '</div>') : '') +
          '</div>' +
          '<div style="margin-top:4px; font-size:11.5px;">After uploading the updated file(s), click <strong>AI Verify &amp; Save 5 Requirements</strong> below to notify HR.</div>' +
        '</div>'
      : '';

    var isPu2 = isProfileUpdateMode();
    var hasPrefillData = Boolean(isPu2 && (r.hasIdWithAddress || r.hasPhoto2x2 || r.activePhone || (wise && wise.handle) || (addr && addr.street)));
    var prefillBannerHtml = hasPrefillData
      ? '<div style="padding:10px 13px; border-radius:9px; background:#eff6ff; border:1px solid #bfdbfe; color:#1e3a8a; font-size:12.5px; margin-bottom:12px;">' +
          '<strong>📎 Pre-Filled from Your HR File:</strong> We pre-loaded the details and documents we already have on file. Please verify every field, add any missing details (such as <strong>Emergency Contact</strong> or <strong>Backup ISP</strong>), and replace any outdated ID or 2×2 photo before running AI verification.' +
        '</div>'
      : '';

    return (isPu2 ? '' : renderMediaPlayer(2)) +
      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">' + (isPu2 ? 'Step 2 of 2 · Verify Profile Requirements &amp; Upload ID / 2×2 Photo' : 'Module 2 · 5 Mandatory Onboarding Requirements') + '</h2>' +
          (isMod2Done() ? '<span class="status-pill status-in">✓ Verified 5/5</span>' : '<span class="status-pill status-break">AI Verification Required</span>') +
        '</div>' +
        prefillBannerHtml +
        anyReupBanner +
        '<p class="muted" style="font-size:12.5px; margin:0 0 12px;">' + (isPu2 ? 'Your verified documents are stored privately in encrypted Cloudflare R2 under RA 10173. Your 2×2 photo will sync to both Solari ERP and Rocket.Chat. Your existing hire date, compensation, and schedules remain untouched.' : 'Your documents are stored privately in encrypted Cloudflare R2 storage for HR verification only under RA 10173. Our AI Agent will verify document legibility and form accuracy before unlocking Module 3.') + '</p>' +
        '<div class="ob-req-grid">' +
          '<div class="ob-upload-box' + idBoxCls + '" data-ob-dropzone="id_with_address">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;"><strong>1. Valid Government ID with Address *</strong>' +
              (idReup ? '<span class="status-pill status-late" style="font-size:10px;">⚠ Re-upload Requested</span>'
                : (r.hasIdWithAddress ? '<span class="status-pill status-in" style="font-size:10px;">✓ Uploaded</span>' : '<span class="status-pill status-out" style="font-size:10px;">Required</span>')) +
            '</div>' +
            '<div class="muted" style="font-size:11.5px;">Accepted: <strong>Driver\'s License, UMID, PhilSys ID, Postal ID, or Passport + utility bill/barangay clearance</strong>. JPG/PNG/PDF (max 10 MB).</div>' +
            (r.idWithAddressPreviewUrl ? '<img src="' + esc(r.idWithAddressPreviewUrl) + '" alt="Government ID preview" class="ob-id-thumb" />' : '') +
            (r.idWithAddressName ? '<div style="font-size:12px; font-weight:600; color:' + (idReup ? '#dc2626' : '#047857') + ';">📎 ' + esc(r.idWithAddressName) + '</div>' : '') +
            (r.idWithAddressNote ? '<div style="font-size:11.5px; color:#dc2626; font-weight:700;">HR Note: ' + esc(r.idWithAddressNote) + '</div>' : '') +
            '<label class="btn btn-secondary btn-xs" style="align-self:flex-start; cursor:pointer;">' + (state.uploadingDoc === 'id_with_address' ? '⏳ Uploading…' : (r.hasIdWithAddress || idReup ? '↻ Upload New Valid ID' : '⬆ Upload or Drop Valid ID')) +
              '<input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" data-ob-upload="id_with_address" hidden />' +
            '</label>' +
          '</div>' +

          '<div class="ob-upload-box' + phBoxCls + '" data-ob-dropzone="photo_2x2">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px;"><strong>2. 2x2 ID Picture *</strong>' +
              (phReup ? '<span class="status-pill status-late" style="font-size:10px;">⚠ Re-upload Requested</span>'
                : (r.hasPhoto2x2 ? '<span class="status-pill status-in" style="font-size:10px;">✓ Uploaded</span>' : '<span class="status-pill status-out" style="font-size:10px;">Required</span>')) +
            '</div>' +
            '<div style="display:flex; gap:12px; align-items:center;">' +
              (r.photo2x2PreviewUrl ? '<img src="' + esc(r.photo2x2PreviewUrl) + '" alt="2x2 preview" class="ob-photo-preview" />' : '<div class="ob-photo-preview" style="display:flex;align-items:center;justify-content:center;font-size:22px;">👤</div>') +
              '<div style="font-size:11.5px; color:var(--text-secondary);">Plain white/light background, front-facing, well-lit, no filters. JPG/PNG (max 5 MB). <strong>Used for your Solari ERP &amp; Rocket.Chat profile.</strong>' +
                (r.photo2x2Name ? '<div style="color:' + (phReup ? '#dc2626' : '#047857') + '; font-weight:600; margin-top:4px;">📎 ' + esc(r.photo2x2Name) + '</div>' : '') +
                (r.photo2x2Note ? '<div style="color:#dc2626; font-weight:700; margin-top:4px;">HR Note: ' + esc(r.photo2x2Note) + '</div>' : '') +
              '</div>' +
            '</div>' +
            '<label class="btn btn-secondary btn-xs" style="align-self:flex-start; cursor:pointer;">' + (state.uploadingDoc === 'photo_2x2' ? '⏳ Uploading…' : (r.hasPhoto2x2 || phReup ? '↻ Upload New 2x2 Photo' : '⬆ Upload or Drop 2x2 Pic')) +
              '<input type="file" accept="image/jpeg,image/png,image/webp" data-ob-upload="photo_2x2" hidden />' +
            '</label>' +
          '</div>' +
        '</div>' +

        '<form id="ob-req-form" style="display:flex; flex-direction:column; gap:12px;">' +
          '<div style="padding:12px 14px; border:1px solid var(--border, #e2e8f0); border-radius:10px;">' +
            '<strong style="font-size:13px;">3. Wise Account (Payout Destination) *</strong>' +
            '<div class="muted" style="font-size:11.5px; margin:2px 0 8px;">For payroll payouts only — <strong>never share your Wise password.</strong></div>' +
            '<div class="grid-2">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-wise-handle">Wise Email or Wise Tag *</label><input id="ob-wise-handle" class="input" required placeholder="name@email.com or @wisetag" value="' + esc(wise.handle || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-wise-holder">Account Holder Full Name *</label><input id="ob-wise-holder" class="input" required placeholder="Exact name on Wise account" value="' + esc(wise.holderName || '') + '" /></div>' +
            '</div>' +
          '</div>' +

          '<div style="padding:12px 14px; border:1px solid var(--border, #e2e8f0); border-radius:10px;">' +
            '<strong style="font-size:13px;">4. Complete Residential Address *</strong>' +
            '<div class="grid-2" style="margin-top:8px;">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-street">Street / House No. *</label><input id="ob-addr-street" class="input" required placeholder="House/Unit #, Street Name" value="' + esc(addr.street || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-brgy">Barangay *</label><input id="ob-addr-brgy" class="input" required placeholder="Barangay" value="' + esc(addr.barangay || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-city">City / Municipality *</label><input id="ob-addr-city" class="input" required placeholder="City / Municipality" value="' + esc(addr.city || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-prov">Province *</label><input id="ob-addr-prov" class="input" required placeholder="Province / Metro Manila" value="' + esc(addr.province || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-addr-zip">Postal Code *</label><input id="ob-addr-zip" class="input tabular" required placeholder="e.g. 1600" value="' + esc(addr.postalCode || '') + '" /></div>' +
            '</div>' +
          '</div>' +

          '<div style="padding:12px 14px; border:1px solid var(--border, #e2e8f0); border-radius:10px;">' +
            '<strong style="font-size:13px;">5. Active PH Mobile Number &amp; Contingency Contacts *</strong>' +
            '<div class="muted" style="font-size:11.5px; margin:2px 0 8px;">Used for urgent shift escalations and outage verification (normalized automatically to +63).</div>' +
            '<div class="grid-2">' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-active-phone">Active PH Mobile Number *</label><input id="ob-active-phone" class="input tabular" required placeholder="+63 9XX XXX XXXX or 09XX XXX XXXX" value="' + esc(r.activePhone || '') + '" /></div>' +
              '<div class="form-group" style="margin:0;"><label class="form-label" for="ob-emergency-contact">Emergency Contact (Name &amp; Phone · Optional)</label><input id="ob-emergency-contact" class="input" placeholder="e.g. Maria Santos · 0917 123 4567" value="' + esc(r.emergencyContact || '') + '" /></div>' +
            '</div>' +
            '<div class="form-group" style="margin:10px 0 0;">' +
              '<label class="form-label" for="ob-backup-isp">Primary &amp; Backup ISP / Power Plan (Optional)</label>' +
              '<input id="ob-backup-isp" class="input" placeholder="e.g. PLDT Fiber 300Mbps + Globe Prepaid Wi-Fi &amp; Ecoflow Power Station" value="' + esc(r.backupIspNote || '') + '" />' +
            '</div>' +
          '</div>' +

          renderAiVerificationPanel(r.aiVerification) +
          (state.reqAiErr ? '<div style="color:#dc2626; font-size:12.5px; font-weight:600;">⚠ ' + esc(state.reqAiErr) + '</div>' : '') +
          '<div style="display:flex; gap:10px; justify-content:space-between; flex-wrap:wrap; margin-top:4px;">' +
            '<button type="button" class="btn btn-secondary" data-ob-action="go-step" data-step="1">← Back to ' + (isPu2 ? 'Step 1 (Policies)' : 'Module 1') + '</button>' +
            '<button type="submit" class="btn btn-primary"' + (state.savingReq || state.verifyingReq ? ' disabled' : '') + '>' + (state.verifyingReq ? '🤖 AI Agent Verifying Requirements…' : (state.savingReq ? '⏳ Saving…' : (isPu2 ? '✨ AI Verify &amp; Submit Profile Update →' : (r.aiVerification && r.aiVerification.passed === false ? '✨ Re-Verify &amp; Save 5 Requirements →' : '✨ AI Verify &amp; Save 5 Requirements →')))) + '</button>' +
          '</div>' +
        '</form>' +
      '</div>';
  }

  function renderErpMockupForSlide(slideId) {
    if (slideId === 'home') {
      return '<div class="ob-erp-hero">' +
          '<div><div style="font-size:10px; opacity:0.85;">HOME DASHBOARD</div><div style="font-size:15px; font-weight:800;">Welcome back, Solari Team!</div></div>' +
          '<span style="background:#10b981; color:#fff; padding:5px 11px; border-radius:7px; font-weight:700; font-size:11px;">▶ Select a Workflow &amp; Clock In</span>' +
        '</div>' +
        '<div class="ob-erp-clocks">' +
          '<div class="ob-erp-clock-tile"><strong>PT</strong><div style="font-weight:800;">09:12 AM</div><span style="color:#64748b;">Pacific</span></div>' +
          '<div class="ob-erp-clock-tile"><strong>ET</strong><div style="font-weight:800;">12:12 PM</div><span style="color:#64748b;">Eastern</span></div>' +
          '<div class="ob-erp-clock-tile"><strong>CT</strong><div style="font-weight:800;">11:12 AM</div><span style="color:#64748b;">Central</span></div>' +
          '<div class="ob-erp-clock-tile"><strong>PHT</strong><div style="font-weight:800;">01:12 AM</div><span style="color:#64748b;">Manila</span></div>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">' +
          '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:9px; font-size:11px;"><strong>📢 Announcement Board</strong><div style="color:#64748b; margin-top:3px;">Memos · RecruitCaster · ERP Releases</div></div>' +
          '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:9px; font-size:11px;"><strong>🌴 PTO &amp; SL Credits</strong><div style="color:#047857; margin-top:3px;">PTO: 3h/cycle (max 56h) · SL: 1.5h (max 40h) · <strong>+ Request Leave</strong></div></div>' +
        '</div>';
    }
    if (slideId === 'timeclock') {
      return '<div style="display:flex; gap:14px; flex-wrap:wrap; align-items:flex-start;">' +
          '<div class="ob-erp-tc-menu">' +
            '<div class="ob-erp-tc-item is-hi"><span>Status: Work</span><span>● Active</span></div>' +
            '<div class="ob-erp-tc-item"><span>Status: Training</span><span>Paid</span></div>' +
            '<div class="ob-erp-tc-item"><span>Status: Coaching</span><span>Paid</span></div>' +
            '<div class="ob-erp-tc-item"><span>Status: Huddle</span><span>Paid</span></div>' +
            '<div class="ob-erp-tc-item"><span>Break (10 mins · Paid)</span><span>☕</span></div>' +
            '<div class="ob-erp-tc-item"><span>Lunch Break (1 hr · Unpaid)</span><span>🍽</span></div>' +
            '<div class="ob-erp-tc-item"><span>Lunch Break (1 hr · Billable)</span><span>🍽</span></div>' +
            '<div class="ob-erp-tc-item"><span>Bio Break (5 mins · Paid)</span><span>⏱</span></div>' +
            '<div class="ob-erp-tc-item is-danger"><span>Clock Out (Confirm Modal)</span><span>⏻</span></div>' +
          '</div>' +
          '<div style="flex:1; min-width:190px; display:flex; flex-direction:column; gap:8px;">' +
            '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:10px; font-size:11.5px;"><strong>Normal Break Timer</strong><div style="margin-top:4px; font-family:monospace; font-weight:700;">04:23:58 · ⏱ 00:08:12 / 10m</div><div style="color:#64748b; font-size:10.5px;">Clean &amp; readable in Light + Dark Mode</div></div>' +
            '<div style="background:#fef2f2; border:1px solid #ef4444; border-radius:8px; padding:10px; font-size:11.5px;"><strong>Over-Break Alert</strong><div style="margin-top:4px;"><span style="background:#dc2626; color:#fff; padding:2px 8px; border-radius:999px; font-weight:700;">⏱ 00:12:41 / 10m</span></div><div style="color:#991b1b; font-size:10.5px; margin-top:3px;">Timer blinks red when over limit</div></div>' +
          '</div>' +
        '</div>';
    }
    if (slideId === 'workspace') {
      return '<div style="display:grid; grid-template-columns:1.1fr 0.9fr; gap:8px;">' +
          '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:10px; font-size:11px;">' +
            '<div style="display:flex; justify-content:space-between;"><strong>1. H/O Info · 2. Inspection &amp; Tags · 3. Summary</strong><span style="color:#059669; font-weight:700;">SLA: Active</span></div>' +
            '<div style="margin-top:7px; padding:6px 8px; background:#fef2f2; border-left:3px solid #dc2626; border-radius:5px; font-size:10.5px;"><strong>⚠ Airtable Guidebook Alert:</strong> Split System — Contractor Tech On-Site Required · <em>[⚡ Apply Tag]</em></div>' +
            '<div style="margin-top:7px; display:flex; gap:5px; flex-wrap:wrap; font-size:10px;">' +
              '<span style="background:#ecfdf5; color:#047857; padding:2px 6px; border-radius:5px;">✓ Proof Uploaded</span>' +
              '<span style="background:#ecfdf5; color:#047857; padding:2px 6px; border-radius:5px;">✓ 3-Item Call Log</span>' +
              '<span style="background:#ecfdf5; color:#047857; padding:2px 6px; border-radius:5px;">✓ 6-Item Ext Notes</span>' +
              '<span style="background:#ecfdf5; color:#047857; padding:2px 6px; border-radius:5px;">✓ H/O Notified</span>' +
            '</div>' +
          '</div>' +
          '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:10px; font-size:11px;">' +
            '<strong>Right Sidecar · 5s Live Sync</strong>' +
            '<div style="color:#475569; margin-top:4px;">Tabs: <strong>Follow-Ups</strong> · Overview · Logins &amp; Contacts · Search · Script &amp; SOP</div>' +
            '<div style="margin-top:8px; color:#4f46e5; font-weight:700;">Portals: iPermit Pro ↗ · Airtable ↗ · Zoho ↗ · RingCentral ↗</div>' +
          '</div>' +
        '</div>';
    }
    if (slideId === 'timesheets') {
      return '<div style="display:grid; grid-template-columns:repeat(3,1fr); gap:8px;">' +
          '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:9px; font-size:11px;"><span style="color:#64748b;">Approved Shifts</span><div style="font-size:16px; font-weight:800;">5</div></div>' +
          '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:9px; font-size:11px;"><span style="color:#64748b;">Approved Net Hrs</span><div style="font-size:16px; font-weight:800;">40.00h</div></div>' +
          '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:9px; font-size:11px;"><span style="color:#64748b;">Billable (40h Lock)</span><div style="font-size:16px; font-weight:800; color:#4f46e5;">40.00h</div></div>' +
        '</div>' +
        '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:10px; font-size:11px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">' +
          '<div><strong>Mon–Sun Weekly Cycle</strong> · Excess &gt;8h/day or &gt;40h/wk eligible for OT approval</div>' +
          '<div style="display:flex; gap:6px;"><span style="background:#4f46e5; color:#fff; padding:4px 9px; border-radius:6px; font-weight:700;">+ Apply OT</span><span style="border:1px solid #cbd5e1; padding:4px 9px; border-radius:6px;">Cancel OT Request</span></div>' +
        '</div>';
    }
    return '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">' +
        '<div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:10px; font-size:11px;">' +
          '<strong>Cut-Off Payout Calculation</strong>' +
          '<div style="color:#475569; margin-top:4px;">• Prorated from Training / Start Date<br/>• Approved Regular + Approved OT <strong>only</strong><br/>• Absences &amp; 10–15m lates under Deductions</div>' +
        '</div>' +
        '<div style="background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; padding:10px; font-size:11px;">' +
          '<strong>📧 Auto-Emailed Solari Paystub</strong>' +
          '<div style="color:#065f46; margin-top:4px;">Branded Solari PDF payslip with <strong>RA 10173</strong> privacy footer emailed automatically once Final Approval is clicked.</div>' +
        '</div>' +
      '</div>';
  }

  function renderModule3() {
    var slides = (state.template && Array.isArray(state.template.erpWalkthroughSlides) && state.template.erpWalkthroughSlides.length)
      ? state.template.erpWalkthroughSlides
      : (Seeds.ERP_WALKTHROUGH_SLIDES || []);
    var idx = Math.max(0, Math.min(slides.length - 1, state.erpSlideIdx));
    var sl = slides[idx] || {};
    var visited = erpVisitedCount();
    var allVisited = visited >= slides.length;

    var pillsHtml = slides.map(function (s, i) {
      return '<button type="button" class="ob-erp-pill' + (i === idx ? ' is-active' : '') + (state.erpSlidesVisited[i] ? ' is-visited' : '') + '" data-ob-action="erp-slide" data-slide-idx="' + i + '">' +
        (state.erpSlidesVisited[i] && i !== idx ? '✓ ' : '') + esc(s.pill) +
      '</button>';
    }).join('');

    return renderMediaPlayer(3) +
      '<div class="card">' +
        '<div class="card-header" style="flex-wrap:wrap; gap:8px;">' +
          '<div><h2 class="card-title" style="margin:0;">Module 3 · Interactive Solari ERP Tour (No Quiz!)</h2>' +
          '<div class="muted" style="font-size:12px;">Click through all 5 real ERP screens below to unlock Module 4.</div></div>' +
          '<span class="status-pill ' + (allVisited || isMod3Done() ? 'status-in' : 'status-break') + ' tabular">' + visited + ' / ' + slides.length + ' Explored</span>' +
        '</div>' +
        '<div class="ob-erp-pills">' + pillsHtml + '</div>' +

        '<div class="ob-erp-frame">' +
          '<div class="ob-erp-topbar">' +
            '<div style="display:flex; align-items:center; gap:8px;"><strong style="color:#4f46e5;">☀ Operations Hub</strong><span style="color:#64748b;">PT ▾ · Live</span></div>' +
            '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
              '<span style="background:#f1f5f9; border:1px solid #cbd5e1; padding:2px 8px; border-radius:999px; font-weight:700;">04:23:58 · Status ▾</span>' +
              '<span style="background:#eef2ff; color:#4338ca; padding:2px 8px; border-radius:999px; font-weight:700;">🎯 Select a Workflow</span>' +
              '<span style="color:#64748b;">' + esc(sl.viewPath || '') + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="ob-erp-shell">' +
            '<nav class="ob-erp-sidebar">' +
              '<div class="ob-erp-nav-item' + (sl.id === 'home' ? ' is-on' : '') + '">🏠 Home</div>' +
              '<div class="ob-erp-nav-item' + (sl.id === 'workspace' ? ' is-on' : '') + '">🎯 Agent Workspace</div>' +
              '<div class="ob-erp-nav-item">Client Hub · FI02 Sim</div>' +
              '<div class="ob-erp-nav-item">Client Hub · Quick Links</div>' +
              '<div class="ob-erp-nav-item">Client Hub · Reporting</div>' +
              '<div class="ob-erp-nav-item' + (sl.id === 'timeclock' ? ' is-on' : '') + '">WFM · Timeclock</div>' +
              '<div class="ob-erp-nav-item">WFM · Schedules</div>' +
              '<div class="ob-erp-nav-item' + (sl.id === 'timesheets' ? ' is-on' : '') + '">WFM · Timesheets</div>' +
              '<div class="ob-erp-nav-item' + (sl.id === 'payroll' ? ' is-on' : '') + '">HR Hub · Payroll</div>' +
              '<div class="ob-erp-nav-item">HR Hub · Team Chat</div>' +
            '</nav>' +
            '<div class="ob-erp-body">' +
              (sl.image && !/^\/?assets\/onboarding-erp\/slide\d+\.png$/i.test(sl.image) ? '<img src="' + esc(sl.image) + '" alt="' + esc(sl.title) + '" class="ob-erp-screen-img" onerror="this.style.display=\'none\';" />' : '') +
              renderErpMockupForSlide(sl.id) +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div style="margin-top:12px; padding:12px 14px; border:1px solid var(--border, #e2e8f0); border-radius:10px; background:var(--surface-subtle, #f8fafc);">' +
          '<strong style="font-size:13.5px;">' + esc(sl.title || '') + '</strong>' +
          '<p style="font-size:12.5px; color:var(--text-secondary); margin:4px 0 8px; line-height:1.5;">' + esc(sl.caption || '') + '</p>' +
          '<ul style="margin:0 0 0 18px; font-size:12.5px; line-height:1.5; display:flex; flex-direction:column; gap:3px;">' +
            (sl.highlights || []).map(function (h) { return '<li>' + esc(h) + '</li>'; }).join('') +
          '</ul>' +
        '</div>' +

        '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-top:14px;">' +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-ob-action="erp-slide" data-slide-idx="' + Math.max(0, idx - 1) + '"' + (idx === 0 ? ' disabled' : '') + '>← Previous</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-ob-action="erp-slide" data-slide-idx="' + Math.min(slides.length - 1, idx + 1) + '"' + (idx === slides.length - 1 ? ' disabled' : '') + '>Next Slide →</button>' +
          '</div>' +
          '<div style="display:flex; gap:8px; align-items:center;">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-ob-action="go-step" data-step="2">← Module 2</button>' +
            '<button type="button" class="btn btn-primary" data-ob-action="complete-mod3"' + (!allVisited && !isMod3Done() ? ' disabled title="Click through all 5 ERP slides first"' : '') + '>✓ I Understand Solari ERP — Continue to Module 4 →</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderModule4() {
    var tr = getActiveTrack();
    var pos = state.session.signedPosition || (Seeds.DEMO_SIGNED_POSITIONS && Seeds.DEMO_SIGNED_POSITIONS[tr.id]) || {
      positionTitle: state.session.roleTrack || 'Operations Specialist',
      roleLevel: state.session.roleTrack || 'Agent',
      client: tr.client || 'iPermit',
      workflow: tr.name || 'General Operations',
      manager: 'Solari Operations Lead',
      shiftSchedule: 'US Pacific Time (PT) · Mon–Fri',
      startDate: state.session.startDate || 'TBD',
      monthlyCompensation: 0,
      internetStipendAmount: 0
    };
    var tools = Array.isArray(tr.tools) ? tr.tools : [];
    var kpis = Array.isArray(tr.kpis) ? tr.kpis : [];
    var channels = Array.isArray(state.session.rocketChatChannels) && state.session.rocketChatChannels.length
      ? state.session.rocketChatChannels
      : (tr.channels || ['#general', '#announcements', '#attendance']);
    var m4 = state.session.mod4 || {};

    var wm = state.workflowMetrics;
    var hasLiveMetrics = Boolean(wm && Number(wm.avgPerHour) > 0);
    var hasAnyMetrics = hasLiveMetrics || kpis.length > 0;
    var liveBenchHtml = hasLiveMetrics
      ? '<div class="ob-wf-bench-card">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<strong style="font-size:13px;">📊 Workflow Production Benchmark (Live Solari ERP Data)</strong>' +
            '<span class="status-pill status-billable" style="font-size:10.5px;">' + esc(wm.workflowLabel || tr.name || pos.workflow) + '</span>' +
          '</div>' +
          '<div class="ob-wf-bench-grid">' +
            '<div class="ob-wf-bench-metric">' +
              '<div class="ob-wf-bench-lbl">Avg Work Done / Hour</div>' +
              '<div class="ob-wf-bench-val tabular">' + esc(Number(wm.avgPerHour).toFixed(2)) + ' ' + esc(wm.unitLabel || 'Items / Hr') + '</div>' +
            '</div>' +
            (Number(wm.avgAhtSec) > 0
              ? '<div class="ob-wf-bench-metric">' +
                  '<div class="ob-wf-bench-lbl">Avg Handling Time</div>' +
                  '<div class="ob-wf-bench-val tabular">' + esc(fmtSec(wm.avgAhtSec)) + '</div>' +
                '</div>'
              : '') +
          '</div>' +
          '<div class="muted" style="font-size:11px; margin-top:7px;">Based on <strong>' + Number(wm.totalLogged || 0).toLocaleString() + '</strong> logged items across <strong>' + Number(wm.activeAgentHours || 0).toLocaleString() + '</strong> active agent-hours in Solari ERP.</div>' +
        '</div>'
      : '';

    return renderMediaPlayer(4) +
      '<div class="ob-signed-banner">' +
        '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">' +
          '<div>' +
            '<div style="font-size:11px; text-transform:uppercase; letter-spacing:0.06em; color:#a5b4fc; font-weight:700;">Signed Position from Recruitment Hub</div>' +
            '<div style="font-size:20px; font-weight:800; margin-top:2px;">' + esc(pos.positionTitle || tr.name) + '</div>' +
          '</div>' +
          '<span class="status-pill status-in" style="background:#10b981; color:#fff; border-color:#10b981;">✓ Contracted Role</span>' +
        '</div>' +
        '<div class="ob-signed-grid">' +
          '<div class="ob-signed-cell"><div class="ob-signed-lbl">Client &amp; Workflow</div><strong>' + esc((pos.client || 'Solari') + ' · ' + (pos.workflow || tr.name)) + '</strong></div>' +
          '<div class="ob-signed-cell"><div class="ob-signed-lbl">Role Level</div><strong>' + esc(pos.roleLevel || state.session.roleTrack || 'Agent') + '</strong></div>' +
          '<div class="ob-signed-cell"><div class="ob-signed-lbl">Reporting Manager</div><strong>' + esc(pos.manager || 'Operations Lead') + '</strong></div>' +
          '<div class="ob-signed-cell"><div class="ob-signed-lbl">Shift Schedule</div><strong>' + esc(pos.shiftSchedule || 'PT · Mon–Fri') + '</strong></div>' +
          '<div class="ob-signed-cell"><div class="ob-signed-lbl">Training / Start Date</div><strong>' + esc(pos.startDate || state.session.startDate || 'TBD') + '</strong></div>' +
          '<div class="ob-signed-cell"><div class="ob-signed-lbl">Compensation &amp; Stipend</div><strong>' + esc(formatPhp(pos.monthlyCompensation)) + (Number(pos.internetStipendAmount || 0) > 0 ? (' + ' + esc(formatPhp(pos.internetStipendAmount)) + ' net') : '') + '</strong></div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header"><h2 class="card-title" style="margin:0;">Module 4 · Role Expectations' + (hasAnyMetrics ? ', Benchmarks' : '') + ' &amp; Day-1 Tool Stack</h2>' +
          (isMod4Done() ? '<span class="status-pill status-in">✓ Acknowledged</span>' : '<span class="status-pill status-billable">Final Confirmation</span>') +
        '</div>' +
        '<h3 style="font-size:13.5px; margin:0 0 6px;">Expectations for ' + esc(tr.name || pos.positionTitle) + '</h3>' +
        '<ul style="margin:0 0 14px 18px; display:flex; flex-direction:column; gap:6px; font-size:13px; line-height:1.55;">' +
          (tr.expectations || []).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') +
        '</ul>' +
        liveBenchHtml +
        (kpis.length
          ? '<div style="margin-bottom:14px; display:flex; gap:8px; flex-wrap:wrap;">' +
              kpis.map(function (k) { return '<span class="status-pill status-billable" style="font-size:11.5px;">🎯 ' + esc(k) + '</span>'; }).join('') +
            '</div>'
          : '') +
        '<h3 style="font-size:13.5px; margin:12px 0 8px;">Your Day-1 Tool Stack</h3>' +
        '<div class="ob-tool-grid">' +
          tools.map(function (tl) {
            return '<div class="ob-tool-card"><div style="font-weight:700;">' + esc((tl.icon || '🔧') + ' ' + tl.name) + '</div><div class="muted" style="font-size:11.5px; margin-top:3px;">' + esc(tl.purpose || '') + '</div></div>';
          }).join('') +
        '</div>' +
        '<div style="padding:10px 12px; border:1px solid var(--border, #e2e8f0); border-radius:9px; background:var(--surface-subtle, #f8fafc); margin-bottom:14px; font-size:12.5px;">' +
          '<strong>💬 Auto-Joined Rocket.Chat Channels:</strong> ' +
          channels.map(function (ch) { return '<code style="margin-left:5px;">' + esc(ch) + '</code>'; }).join('') +
        '</div>' +

        '<div class="ob-gate-card">' +
          '<label style="display:flex; align-items:flex-start; gap:8px; font-size:13px; cursor:pointer; margin-bottom:12px;">' +
            '<input type="checkbox" id="ob-m4-ack"' + (m4.acknowledged ? ' checked' : '') + ' style="margin-top:3px;" />' +
            '<span>I confirm that I understand the expectations' + (hasAnyMetrics ? ', production benchmarks' : '') + ', Day-1 tools, and Rocket.Chat channels for my signed position: <strong>' + esc(pos.positionTitle || tr.name) + '</strong>.</span>' +
          '</label>' +
          '<div style="display:flex; gap:10px; justify-content:space-between; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary" data-ob-action="go-step" data-step="3">← Back to Module 3</button>' +
            '<button type="button" class="btn btn-primary" data-ob-action="submit-mod4">✓ Confirm Role Expectations &amp; Complete Onboarding →</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderStep5Complete() {
    var st = state.session.status;
    var isActivated = st === 'activated' || st === 'activated_rc_pending';
    var isPu = isProfileUpdateMode();
    if (isPu) {
      return '<div class="card" style="text-align:center; padding:28px 22px;">' +
        '<div style="font-size:42px; margin-bottom:8px;">✅</div>' +
        '<h2 style="margin:0 0 8px; font-size:21px;">Profile &amp; Policy Update Complete!</h2>' +
        '<div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap; margin:14px 0;">' +
          '<span class="status-pill status-in">✓ Step 1 · WFH Policies &amp; RA 10173 Signed</span>' +
          '<span class="status-pill status-in">✓ Step 2 · Requirements &amp; ID/2×2 AI Verified</span>' +
        '</div>' +
        '<p style="max-width:600px; margin:10px auto; font-size:13.5px; line-height:1.6; color:var(--text-secondary);">' +
          (isActivated
            ? 'Your updated Solari ERP profile, verified R2 documents, RA 10173 policy consent, and Rocket.Chat avatar/display name have been synced! Your existing hire date, compensation, and schedules were preserved untouched.'
            : 'Thank you! Your updated profile details, documents, and RA 10173 signature have been submitted for HR review:') +
        '</p>' +
        '<div class="ob-next-timeline">' +
          '<div class="ob-next-step"><span class="ob-next-num">1</span><div><strong>HR Reviews Valid ID &amp; 2×2 Photo</strong><div class="muted" style="font-size:12px;">HR approves your Valid Government ID, 2×2 headshot, Wise payout handle, and RA 10173 consent in Onboarding Studio.</div></div></div>' +
          '<div class="ob-next-step"><span class="ob-next-num">2</span><div><strong>Safe Profile &amp; Rocket.Chat Avatar Sync</strong><div class="muted" style="font-size:12px;">Once approved, your ERP profile details, private R2 docs, and Rocket.Chat display name &amp; avatar update automatically. Your existing hire date, training date, compensation, and schedules are never altered.</div></div></div>' +
        '</div>' +
        (state.isDemo
          ? '<div style="margin-top:18px;"><button type="button" class="btn btn-secondary btn-sm" data-ob-action="reset-demo">↻ Restart Profile Update Preview</button></div>'
          : '') +
      '</div>';
    }
    return renderMediaPlayer(5) +
      '<div class="card" style="text-align:center; padding:28px 22px;">' +
        '<div style="font-size:42px; margin-bottom:8px;">🎉</div>' +
        '<h2 style="margin:0 0 8px; font-size:21px;">Onboarding Checklist 100% Complete!</h2>' +
        '<div style="display:flex; justify-content:center; gap:10px; flex-wrap:wrap; margin:14px 0;">' +
          '<span class="status-pill status-in">✓ Mod 1 · Policies &amp; RA 10173 Signed</span>' +
          '<span class="status-pill status-in">✓ Mod 2 · 5/5 Requirements Submitted</span>' +
          '<span class="status-pill status-in">✓ Mod 3 · Real Solari ERP Tour (5/5)</span>' +
          '<span class="status-pill status-in">✓ Mod 4 · Role Expectations Confirmed</span>' +
        '</div>' +
        '<p style="max-width:600px; margin:10px auto; font-size:13.5px; line-height:1.6; color:var(--text-secondary);">' +
          (isActivated
            ? 'Your Solari ERP login and Rocket.Chat workspace are activated! Check <strong>' + esc(state.session.candidateEmail || '') + '</strong> for your Welcome Pack and sign-in links.'
            : 'Thank you for completing onboarding! Here is exactly what happens next:') +
        '</p>' +
        '<div class="ob-next-timeline">' +
          '<div class="ob-next-step"><span class="ob-next-num">1</span><div><strong>HR Verifies Your Valid ID &amp; 2x2 Photo</strong><div class="muted" style="font-size:12px;">Our HR team reviews your uploaded Government ID, 2x2 headshot, Wise payout details, and RA 10173 consent.</div></div></div>' +
          '<div class="ob-next-step"><span class="ob-next-num">2</span><div><strong>Automatic Solari ERP + Rocket.Chat Activation</strong><div class="muted" style="font-size:12px;">Once approved, your active Solari ERP profile, Clerk sign-in invite, and Rocket.Chat account + channels are provisioned automatically.</div></div></div>' +
          '<div class="ob-next-step"><span class="ob-next-num">3</span><div><strong>Day 1 Welcome Email &amp; Shift Launch</strong><div class="muted" style="font-size:12px;">You will receive your Welcome email at <strong>' + esc(state.session.candidateEmail || 'your email') + '</strong> with login links and your confirmed Start / Training Date (' + esc(state.session.startDate || 'per contract') + ').</div></div></div>' +
        '</div>' +
        (state.isDemo
          ? '<div style="margin-top:18px;"><button type="button" class="btn btn-secondary btn-sm" data-ob-action="reset-demo">↻ Restart Preview Demo</button></div>'
          : '') +
      '</div>';
  }

  function renderAiMessagesInner() {
    var html = state.aiMessages.map(function (m) {
      return '<div class="ob-msg ' + (m.role === 'user' ? 'ob-msg-user' : 'ob-msg-ai') + '">' + esc(m.text) + '</div>';
    }).join('');
    if (state.aiBusy) html += '<div class="ob-msg ob-msg-ai">Thinking…</div>';
    return html;
  }

  function renderAiMessagesOnly() {
    var msgBox = document.getElementById('ob-ai-messages');
    var submitBtn = document.getElementById('ob-ai-submit-btn');
    if (msgBox) {
      msgBox.innerHTML = renderAiMessagesInner();
      msgBox.scrollTop = msgBox.scrollHeight;
    }
    if (submitBtn) submitBtn.disabled = Boolean(state.aiBusy);
  }

  function renderAiSidecar() {
    var chips = (Seeds.STARTER_QA_CHIPS && Seeds.STARTER_QA_CHIPS[state.activeStep]) || [];
    var chipsHtml = chips.length
      ? '<div class="ob-qa-chips">' + chips.map(function (ch) {
          return '<button type="button" class="ob-qa-chip" data-ob-action="qa-chip" data-q="' + esc(ch) + '">' + esc(ch) + '</button>';
        }).join('') + '</div>'
      : '';
    return '<aside class="ob-ai-sidecar">' +
      '<div class="ob-ai-head">' +
        '<div>' +
          '<div style="font-weight:700; font-size:13.5px;">✨ Ask Solari Onboarding AI</div>' +
          '<div style="font-size:11px; opacity:0.88;">Grounded in approved WFH Policy &amp; ERP Guides</div>' +
        '</div>' +
      '</div>' +
      chipsHtml +
      '<div class="ob-ai-messages" id="ob-ai-messages">' + renderAiMessagesInner() + '</div>' +
      '<form class="ob-ai-form" id="ob-ai-form">' +
        '<input type="text" id="ob-ai-input" class="input" style="flex:1; font-size:12.5px; padding:7px 10px;" placeholder="Ask about outages, PTO, RA 10173, OT…" autocomplete="off" />' +
        '<button type="submit" id="ob-ai-submit-btn" class="btn btn-primary btn-xs"' + (state.aiBusy ? ' disabled' : '') + '>Ask</button>' +
      '</form>' +
    '</aside>';
  }

  function renderDemoPositionSwitcher() {
    var wrap = document.getElementById('ob-demo-position-wrap');
    var sel = document.getElementById('ob-demo-position-select');
    if (!wrap || !sel) return;
    wrap.hidden = !state.isDemo;
    if (!state.isDemo) return;
    var tracks = (state.template && state.template.clientTracks) || Seeds.DEFAULT_CLIENT_TRACKS || [];
    sel.innerHTML = tracks.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (t.id === state.session.clientTrack ? ' selected' : '') + '>' + esc(t.name) + '</option>';
    }).join('');
  }

  function render() {
    var root = document.getElementById('ob-portal-root');
    if (!root) return;

    renderDemoPositionSwitcher();

    var isPu = isProfileUpdateMode();
    var tot = totalSteps();
    var titleEl = document.getElementById('ob-portal-title');
    if (titleEl) titleEl.textContent = isPu ? 'Employee Profile & Policy Update' : 'New-Hire Onboarding Portal';
    try { document.title = isPu ? 'Solari Staffing · Employee Profile & Policy Update' : 'Solari Staffing · New-Hire Onboarding Portal'; } catch (_tErr) {}
    var progPill = document.getElementById('ob-progress-pill');
    if (progPill) progPill.textContent = completedCount() + ' / ' + tot + ' Complete';
    var subEl = document.getElementById('ob-portal-sub');
    if (subEl && state.session.candidateName) {
      subEl.textContent = state.session.candidateName + ' · ' + (isPu ? ('Existing Team Member Compliance & Profile Sync' + (state.session.employeeCode ? (' · ' + state.session.employeeCode) : '')) : ((getActiveTrack() && getActiveTrack().name) || state.session.clientTrackName || 'Solari Staffing'));
    }
    var demoBadge = document.getElementById('ob-demo-badge');
    if (demoBadge) demoBadge.hidden = !state.isDemo;

    if (state.mode === 'loading') {
      root.innerHTML = '<div class="room-center-card"><div class="room-spinner"></div><h2 style="margin:12px 0 6px; font-size:18px;">Loading your portal…</h2></div>';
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

    var stepsMeta = isPu
      ? [
          { n: 1, label: 'WFH Policies & RA 10173 Signature', done: isMod1Done(), unlocked: true },
          { n: 2, label: 'Profile Requirements & AI Check', done: isMod2Done(), unlocked: isMod1Done() },
          { n: 5, label: 'Submitted', done: completedCount() >= 2, unlocked: completedCount() >= 2 }
        ]
      : [
          { n: 1, label: 'Policies & Sanctions', done: isMod1Done(), unlocked: true },
          { n: 2, label: 'Requirements (5)', done: isMod2Done(), unlocked: isMod1Done() },
          { n: 3, label: 'Solari ERP (5 Slides)', done: isMod3Done(), unlocked: isMod1Done() && isMod2Done() },
          { n: 4, label: 'Your Role & Client', done: isMod4Done(), unlocked: isMod1Done() && isMod2Done() && isMod3Done() },
          { n: 5, label: 'Complete', done: completedCount() === 4, unlocked: completedCount() === 4 }
        ];

    var stepperHtml = '<nav class="ob-stepper" aria-label="Onboarding progress">' +
      stepsMeta.map(function (st, stIdx) {
        return '<button type="button" class="ob-step-btn' + (state.activeStep === st.n ? ' is-active' : '') + (st.done ? ' is-done' : '') + '"' +
          (st.unlocked ? '' : ' disabled') + ' data-ob-action="go-step" data-step="' + st.n + '">' +
          '<span class="ob-step-num">' + (st.done ? '✓' : (isPu ? (stIdx + 1) : st.n)) + '</span>' +
          '<span>' + esc(st.label) + '</span>' +
        '</button>';
      }).join('') +
    '</nav>';

    var mainHtml = state.activeStep === 1 ? renderModule1()
      : (state.activeStep === 2 ? renderModule2()
      : (state.activeStep === 3 && !isPu ? renderModule3()
      : (state.activeStep === 4 && !isPu ? renderModule4() : renderStep5Complete())));

    var overlayHtml = state.showEntryOverlay
      ? '<div class="ob-entry-overlay" id="ob-entry-overlay">' +
          '<div class="ob-entry-card">' +
            '<img src="assets/solari-logo.png" alt="Solari Staffing" class="ob-entry-logo" />' +
            '<h2 style="margin:0 0 8px; font-size:21px;">' + (isPu ? ('Welcome back, ' + esc(state.session.candidateName || 'Team Member') + '!') : ('Welcome, ' + esc(state.session.candidateName || 'Team Member') + '!')) + '</h2>' +
            '<p style="font-size:13.5px; color:#475569; margin:0 0 18px; line-height:1.55;">' + (isPu ? 'This quick 2-step compliance portal (~3–5 minutes) lets you sign the updated Solari WFH Policies &amp; RA 10173 Privacy Consent and verify your pre-filled profile details, Valid ID, and 2×2 headshot. Your existing hire date, compensation, and schedules are preserved.' : 'Your guided 4-step Solari Staffing orientation includes voice briefings, WFH policies, 5 required documents, a 5-slide tour of the real Solari ERP, and expectations for your signed role.') + '</p>' +
            (isPu
              ? '<button type="button" class="btn btn-primary" style="width:100%; padding:12px 18px; font-size:14px;" data-ob-action="start-silent">Start 2-Step Profile &amp; Policy Update →</button>'
              : '<button type="button" class="btn btn-primary" style="width:100%; padding:12px 18px; font-size:14px;" data-ob-action="start-orientation">▶ Start My Orientation &amp; Play Audio →</button>' +
                '<button type="button" class="btn btn-ghost btn-xs" style="margin-top:10px; color:#64748b;" data-ob-action="start-silent">Continue without auto-play audio</button>') +
          '</div>' +
        '</div>'
      : '';

    root.innerHTML = overlayHtml + stepperHtml +
      '<div class="ob-page-grid">' +
        '<div>' + mainHtml + '</div>' +
        renderAiSidecar() +
      '</div>';

    bindMediaEvents();
    var msgBox = document.getElementById('ob-ai-messages');
    if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;
  }

  function handleDocUpload(kind, file) {
    if (!file) return;
    var maxMb = kind === 'photo_2x2' ? 5 : 10;
    if (file.size > maxMb * 1024 * 1024) {
      return showToast('File exceeds ' + maxMb + ' MB limit.');
    }
    if (kind === 'photo_2x2') {
      try { state.session.requirements.photo2x2PreviewUrl = URL.createObjectURL(file); } catch (_e) {}
    } else if (kind === 'id_with_address' && String(file.type || '').indexOf('image/') === 0) {
      try { state.session.requirements.idWithAddressPreviewUrl = URL.createObjectURL(file); } catch (_e) {}
    }
    if (state.isDemo || !apiBase() || !state.token) {
      if (file.size <= 3 * 1024 * 1024) {
        try {
          var dr = new FileReader();
          dr.onload = function () { state.demoUploads[kind] = String(dr.result || ''); };
          dr.readAsDataURL(file);
        } catch (_e) {}
      }
      if (kind === 'id_with_address') {
        state.session.requirements.hasIdWithAddress = true;
        state.session.requirements.idWithAddressName = file.name;
        state.session.requirements.idWithAddressStatus = 'uploaded';
        state.session.requirements.idWithAddressNote = '';
      } else {
        state.session.requirements.hasPhoto2x2 = true;
        state.session.requirements.photo2x2Name = file.name;
        state.session.requirements.photo2x2Status = 'uploaded';
        state.session.requirements.photo2x2Note = '';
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
          state.session.requirements.idWithAddressStatus = 'uploaded';
          state.session.requirements.idWithAddressNote = '';
        } else {
          state.session.requirements.hasPhoto2x2 = true;
          state.session.requirements.photo2x2Name = res.fileName || file.name;
          state.session.requirements.photo2x2Status = 'uploaded';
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

  function sendAiQuestion(questionText) {
    var q = String(questionText || '').trim();
    if (!q || state.aiBusy) return;
    state.aiMessages.push({ role: 'user', text: q });
    state.aiBusy = true;
    renderAiMessagesOnly();
    var askUrl = apiBase() + '/api/onboarding/public/' + encodeURIComponent(state.isDemo ? 'demo' : state.token) + '/ask';
    var askProm = apiBase()
      ? fetch(askUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ moduleId: 'module_' + state.activeStep, question: q }) }).then(function (r) { return r.json(); })
      : Promise.resolve({ ok: true, answer: 'Please refer to the policy and ERP guides on screen, or reach out to HR at jp@solaristaffing.com for personal exceptions.' });
    askProm.then(function (res) {
      state.aiBusy = false;
      state.aiMessages.push({ role: 'ai', text: (res && res.answer) || 'Please contact HR at jp@solaristaffing.com if you need additional details.' });
      renderAiMessagesOnly();
    }).catch(function () {
      state.aiBusy = false;
      state.aiMessages.push({ role: 'ai', text: 'I could not reach the assistant right now. Please check the policy cards or message HR at jp@solaristaffing.com.' });
      renderAiMessagesOnly();
    });
  }

  function bindGlobalEvents() {
    // Sync all Module 1 & Module 2 inputs into state live so NO re-render ever wipes user input
    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.id) return;
      var r = state.session.requirements;
      r.wiseAccount = r.wiseAccount || {};
      r.address = r.address || {};
      if (t.id === 'ob-m1-signed-name') state.session.mod1.signedName = t.value;
      else if (t.id === 'ob-wise-handle') r.wiseAccount.handle = t.value;
      else if (t.id === 'ob-wise-holder') r.wiseAccount.holderName = t.value;
      else if (t.id === 'ob-addr-street') r.address.street = t.value;
      else if (t.id === 'ob-addr-brgy') r.address.barangay = t.value;
      else if (t.id === 'ob-addr-city') r.address.city = t.value;
      else if (t.id === 'ob-addr-prov') r.address.province = t.value;
      else if (t.id === 'ob-addr-zip') r.address.postalCode = t.value;
      else if (t.id === 'ob-active-phone') r.activePhone = t.value;
      else if (t.id === 'ob-backup-isp') r.backupIspNote = t.value;
      else if (t.id === 'ob-emergency-contact') r.emergencyContact = t.value;
    });

    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.id === 'ob-m1-ack') {
        state.session.mod1.policyAcknowledged = Boolean(t.checked);
      } else if (t.id === 'ob-m4-ack') {
        state.session.mod4.acknowledged = Boolean(t.checked);
      } else if (t.id === 'ob-demo-position-select') {
        var nextTrackId = t.value;
        var tracks = (state.template && state.template.clientTracks) || Seeds.DEFAULT_CLIENT_TRACKS || [];
        var found = tracks.find(function (tr) { return tr.id === nextTrackId; });
        if (found) {
          state.clientTrack = found;
          state.session.clientTrack = found.id;
          state.session.clientTrackName = found.name;
          state.session.rocketChatChannels = found.channels;
          if (Seeds.DEMO_SIGNED_POSITIONS && Seeds.DEMO_SIGNED_POSITIONS[found.id]) {
            state.session.signedPosition = Seeds.DEMO_SIGNED_POSITIONS[found.id];
            state.session.roleTrack = state.session.signedPosition.roleLevel;
          }
          state.workflowMetrics = null;
          if (apiBase()) {
            fetch(apiBase() + '/api/onboarding/public/demo?track=' + encodeURIComponent(found.id))
              .then(function (r) { return r.json(); })
              .then(function (res) {
                if (res && res.ok) {
                  state.workflowMetrics = res.workflowMetrics || null;
                  if (res.clientTrack) state.clientTrack = res.clientTrack;
                  render();
                }
              }).catch(function () {});
          }
          showToast('Switched Demo Position → ' + found.name);
          render();
        }
      } else if (t.dataset && t.dataset.obQuiz === 'mod1') {
        state.mod1Answers[t.dataset.qid] = Number(t.value);
      } else if (t.dataset && t.dataset.obUpload) {
        handleDocUpload(t.dataset.obUpload, t.files && t.files[0]);
      }
    });

    // Drag & Drop uploads in Module 2
    document.addEventListener('dragover', function (e) {
      var dz = e.target && e.target.closest ? e.target.closest('[data-ob-dropzone]') : null;
      if (!dz) return;
      e.preventDefault();
      dz.classList.add('is-dragover');
    });
    document.addEventListener('dragleave', function (e) {
      var dz = e.target && e.target.closest ? e.target.closest('[data-ob-dropzone]') : null;
      if (dz) dz.classList.remove('is-dragover');
    });
    document.addEventListener('drop', function (e) {
      var dz = e.target && e.target.closest ? e.target.closest('[data-ob-dropzone]') : null;
      if (!dz) return;
      e.preventDefault();
      dz.classList.remove('is-dragover');
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleDocUpload(dz.dataset.obDropzone, file);
    });

    document.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-ob-action]') : null;
      if (!btn) return;
      var act = btn.dataset.obAction;

      if (act === 'start-orientation') {
        state.showEntryOverlay = false;
        state.audioUnlocked = true;
        state.autoPlay = true;
        var ov = document.getElementById('ob-entry-overlay');
        if (ov) ov.remove();
        tryAutoPlayMedia();
      } else if (act === 'start-silent') {
        state.showEntryOverlay = false;
        state.audioUnlocked = true;
        state.autoPlay = false;
        var ov2 = document.getElementById('ob-entry-overlay');
        if (ov2) ov2.remove();
        renderMediaStageOnly();
      } else if (act === 'go-step') {
        goToStep(Number(btn.dataset.step || 1));
      } else if (act === 'switch-mod1-clip') {
        state.activeMediaSlot = btn.dataset.slot || 'welcome_intro';
        state.isPlaying = false;
        state.currentTime = 0;
        state.duration = 0;
        renderMediaStageOnly();
        if (state.autoPlay && state.audioUnlocked) tryAutoPlayMedia();
      } else if (act === 'toggle-transcript') {
        state.showTranscript = !state.showTranscript;
        renderMediaStageOnly();
      } else if (act === 'toggle-autoplay') {
        state.autoPlay = !state.autoPlay;
        renderMediaStageOnly();
      } else if (act === 'toggle-play') {
        var el = document.getElementById('ob-media-el');
        if (!el) return;
        state.audioUnlocked = true;
        if (el.paused) tryAutoPlayMedia();
        else el.pause();
      } else if (act === 'resume-audio') {
        state.audioUnlocked = true;
        tryAutoPlayMedia();
      } else if (act === 'cycle-speed') {
        var speeds = [1, 1.25, 1.5];
        var nextIdx = (speeds.indexOf(state.playbackRate) + 1) % speeds.length;
        state.playbackRate = speeds[nextIdx];
        var mel = document.getElementById('ob-media-el');
        if (mel) { try { mel.playbackRate = state.playbackRate; } catch (_e) {} }
        var sb = document.getElementById('ob-speed-btn');
        if (sb) sb.textContent = state.playbackRate + 'x';
      } else if (act === 'expand-all-policies') {
        Array.prototype.forEach.call(document.querySelectorAll('#ob-policy-list details'), function (d) { d.open = true; });
      } else if (act === 'collapse-all-policies') {
        Array.prototype.forEach.call(document.querySelectorAll('#ob-policy-list details'), function (d) { d.open = false; });
      } else if (act === 'qa-chip') {
        sendAiQuestion(btn.dataset.q || '');
      } else if (act === 'submit-mod1') {
        var isPuSub1 = isProfileUpdateMode();
        var quiz = (state.template && state.template.mod1Quiz) || [];
        var correct = 0;
        if (!isPuSub1) {
          quiz.forEach(function (q) {
            if (state.mod1Answers[q.id] === Number(q.correctIndex)) correct++;
          });
          state.mod1Checked = true;
        }
        var ackEl = document.getElementById('ob-m1-ack');
        var sigEl = document.getElementById('ob-m1-signed-name');
        var sigName = sigEl ? sigEl.value.trim() : (state.session.mod1.signedName || '');
        state.session.mod1.policyAcknowledged = Boolean(ackEl ? ackEl.checked : state.session.mod1.policyAcknowledged);
        state.session.mod1.signedName = sigName;

        if (!isPuSub1 && correct < quiz.length) {
          state.mod1Err = 'You got ' + correct + '/' + quiz.length + ' correct. Check the red-highlighted question(s) above and score 100% to continue.';
          render();
          return;
        }
        if (!state.session.mod1.policyAcknowledged) {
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
        state.session.mod1.watched = true;
        state.session.mod1.quizScore = 100;
        state.session.mod1.quizPassed = true;
        state.session.mod1.acknowledgedAt = state.session.mod1.acknowledgedAt || new Date().toISOString();
        saveProgress({ mod1: state.session.mod1 }).then(function () {
          showToast(isPuSub1 ? 'Step 1 signed! Step 2 unlocked.' : 'Module 1 complete! Module 2 unlocked.');
          goToStep(2, !isPuSub1);
        });
      } else if (act === 'erp-slide') {
        var sIdx = Number(btn.dataset.slideIdx || 0);
        state.erpSlideIdx = Math.max(0, Math.min(erpSlidesCount() - 1, sIdx));
        state.erpSlidesVisited[state.erpSlideIdx] = true;
        state.session.mod3.slidesViewed = erpVisitedCount();
        render();
      } else if (act === 'complete-mod3') {
        if (erpVisitedCount() < erpSlidesCount() && !isMod3Done()) {
          return showToast('Please click through all 5 Solari ERP screens first.');
        }
        state.session.mod3 = {
          watched: true,
          slidesViewed: erpSlidesCount(),
          completed: true,
          completedAt: new Date().toISOString()
        };
        saveProgress({ mod3: state.session.mod3 }).then(function () {
          showToast('Solari ERP tour completed! Module 4 unlocked.');
          goToStep(4);
        });
      } else if (act === 'submit-mod4') {
        var ack4 = document.getElementById('ob-m4-ack');
        if (!ack4 || !ack4.checked) {
          return showToast('Please check the confirmation box to acknowledge your signed position expectations.');
        }
        var nowIso = new Date().toISOString();
        state.session.mod4 = {
          watched: true,
          acknowledged: true,
          acknowledgedAt: nowIso,
          completed: true,
          completedAt: nowIso
        };
        saveProgress({ mod4: state.session.mod4 }).then(function (res) {
          if (res && res.autoActivated) {
            showToast('Onboarding complete & accounts activated automatically!');
          } else {
            showToast('All 4 onboarding modules complete!');
          }
          goToStep(5);
        });
      } else if (act === 'reset-demo') {
        try {
          if (global.localStorage) {
            global.localStorage.removeItem('solari_ob_demo_v2');
            global.localStorage.removeItem('solari_ob_demo_pu_v1');
          }
        } catch (_e) {}
        global.location.reload();
      }
    });

    document.addEventListener('submit', function (e) {
      if (e.target && e.target.id === 'ob-req-form') {
        e.preventDefault();
        var r = state.session.requirements;
        if (!r.hasIdWithAddress || r.idWithAddressStatus === 'reupload_requested') {
          return showToast('Please upload #1: Valid Government ID with Address.');
        }
        if (!r.hasPhoto2x2 || r.photo2x2Status === 'reupload_requested') {
          return showToast('Please upload #2: 2x2 ID Picture.');
        }
        var rawPhone = (document.getElementById('ob-active-phone') || {}).value || r.activePhone || '';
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
        r.emergencyContact = ((document.getElementById('ob-emergency-contact') || {}).value || '').trim();
        r.backupIspNote = ((document.getElementById('ob-backup-isp') || {}).value || '').trim();
        state.reqAiErr = '';
        state.verifyingReq = true;
        render();

        var verifyPayload = {
          candidateName: state.session.candidateName || '',
          wiseAccount: r.wiseAccount,
          address: r.address,
          activePhone: r.activePhone,
          emergencyContact: r.emergencyContact,
          backupIspNote: r.backupIspNote,
          idWithAddressName: r.idWithAddressName || '',
          photo2x2Name: r.photo2x2Name || ''
        };
        if (state.isDemo) {
          if (state.demoUploads.id_with_address) verifyPayload.idPreviewBase64 = state.demoUploads.id_with_address;
          if (state.demoUploads.photo_2x2) verifyPayload.photoPreviewBase64 = state.demoUploads.photo_2x2;
        }
        var verifyUrl = apiBase()
          ? (apiBase() + '/api/onboarding/public/' + encodeURIComponent(state.isDemo ? 'demo' : state.token) + '/verify-requirements')
          : '';
        var verifyProm = verifyUrl
          ? fetch(verifyUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(verifyPayload)
            }).then(function (resp) { return resp.json(); })
          : Promise.resolve({
              ok: true,
              verification: {
                ok: true,
                passed: true,
                overallStatus: 'verified',
                summary: 'Offline check passed.',
                verifiedAt: new Date().toISOString(),
                checks: []
              }
            });

        verifyProm.then(function (vRes) {
          state.verifyingReq = false;
          if (!vRes || !vRes.ok || !vRes.verification) {
            state.reqAiErr = (vRes && vRes.error) || 'Could not run AI verification right now. Please try again.';
            render();
            return;
          }
          r.aiVerification = vRes.verification;
          if (!vRes.verification.passed) {
            state.reqAiErr = 'AI verification flagged item(s) to fix before unlocking Module 3. Review the red items above.';
            saveProgress({ requirements: r });
            render();
            setTimeout(function () {
              var vp = document.getElementById('ob-ai-verify-panel');
              if (vp && vp.scrollIntoView) vp.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 80);
            showToast('AI flagged requirement issue(s) to fix.');
            return;
          }
          state.savingReq = true;
          render();
          saveProgress({ requirements: r }).then(function (saveRes) {
            state.savingReq = false;
            if (isProfileUpdateMode()) {
              showToast(saveRes && saveRes.autoActivated ? 'Profile & Policy Update verified & synced!' : 'Profile & Policy Update verified & submitted for HR sync!');
              goToStep(5, false);
            } else {
              showToast('AI verified all 5 requirements! Module 3 unlocked.');
              goToStep(3);
            }
          });
        }).catch(function (err) {
          state.verifyingReq = false;
          state.reqAiErr = (err && err.message) || 'AI verification request failed. Please retry.';
          render();
        });
      } else if (e.target && e.target.id === 'ob-ai-form') {
        e.preventDefault();
        var inp = document.getElementById('ob-ai-input');
        var q = inp ? inp.value.trim() : '';
        if (!q) return;
        inp.value = '';
        sendAiQuestion(q);
      }
    });
  }

  function boot() {
    bindGlobalEvents();
    var params = new URLSearchParams((global.location && global.location.search) || '');
    var demoParam = params.get('demo');
    var modeParam = (params.get('mode') || '').trim().toLowerCase();
    var tok = (params.get('token') || '').trim();
    var trackParam = (params.get('track') || 'ipermit-final-inspection').trim();
    if (modeParam === 'profile_update' || demoParam === 'profile_update') {
      state.portalMode = 'profile_update';
      state.session.mode = 'profile_update';
      state.autoPlay = false;
    }

    if (demoParam) {
      state.isDemo = true;
      var demoStoreKey = isProfileUpdateMode() ? 'solari_ob_demo_pu_v1' : 'solari_ob_demo_v2';
      try {
        var saved = global.localStorage && global.localStorage.getItem(demoStoreKey);
        if (saved) {
          var parsed = JSON.parse(saved);
          if (parsed && parsed.session) state.session = Object.assign(state.session, parsed.session);
          if (parsed && parsed.activeStep) state.activeStep = parsed.activeStep;
          if (parsed && parsed.erpSlidesVisited) state.erpSlidesVisited = parsed.erpSlidesVisited;
        } else if (isProfileUpdateMode()) {
          state.session.candidateName = 'Johnklof Jover (Demo)';
          state.session.candidateEmail = 'klofjover@gmail.com';
          state.session.employeeCode = 'EMP-2026-0012';
          state.session.requirements.wiseAccount = { handle: '@johnklofarcangelj', holderName: 'Johnklof Jover' };
          state.session.requirements.address = { street: '82-A Dahlia St., Zone 1', barangay: 'Bo. Obrero', city: 'Iloilo City', province: 'Iloilo', postalCode: '5000' };
          state.session.requirements.activePhone = '+639319588636';
        }
      } catch (_e) {}
      var baseTracks = (state.template && state.template.clientTracks) || Seeds.DEFAULT_CLIENT_TRACKS || [];
      state.clientTrack = baseTracks.find(function (t) { return t.id === trackParam; }) || baseTracks[0] || null;
      if (state.clientTrack) {
        state.session.clientTrack = state.clientTrack.id;
        state.session.clientTrackName = state.clientTrack.name;
        if (Seeds.DEMO_SIGNED_POSITIONS && Seeds.DEMO_SIGNED_POSITIONS[state.clientTrack.id]) {
          state.session.signedPosition = Seeds.DEMO_SIGNED_POSITIONS[state.clientTrack.id];
          state.session.roleTrack = state.session.signedPosition.roleLevel;
        }
      }
      if (apiBase()) {
        fetch(apiBase() + '/api/onboarding/public/demo?track=' + encodeURIComponent(trackParam))
          .then(function (r) { return r.json(); })
          .then(function (res) {
            if (res && res.ok && res.template) state.template = res.template;
            if (res && res.clientTrack) state.clientTrack = res.clientTrack;
            state.workflowMetrics = (res && res.workflowMetrics) || null;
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
        if (state.session.mode === 'profile_update') {
          state.portalMode = 'profile_update';
          state.autoPlay = false;
        }
        if (out.data.template) state.template = out.data.template;
        if (out.data.clientTrack) state.clientTrack = out.data.clientTrack;
        state.workflowMetrics = out.data.workflowMetrics || null;
        var rr = state.session.requirements || {};
        var needsReuploadNow = rr.idWithAddressStatus === 'reupload_requested' || rr.photo2x2Status === 'reupload_requested';
        if (isProfileUpdateMode()) {
          if (needsReuploadNow) state.activeStep = 2;
          else if (completedCount() >= 2) state.activeStep = 5;
          else if (isMod1Done()) state.activeStep = 2;
          else state.activeStep = 1;
        } else {
          if (needsReuploadNow) state.activeStep = 2;
          else if (completedCount() >= 4) state.activeStep = 5;
          else if (isMod1Done() && isMod2Done() && isMod3Done()) state.activeStep = 4;
          else if (isMod1Done() && isMod2Done()) state.activeStep = 3;
          else if (isMod1Done()) state.activeStep = 2;
          else state.activeStep = 1;
        }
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
