(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var room = {
    mode: 'loading', // 'loading' | 'error' | 'completed' | 'lobby' | 'welcome' | 'asking' | 'prep' | 'recording' | 'uploading' | 'outro'
    isDemo: false,
    demoLevel: 'agent',
    token: '',
    attemptToken: '',
    errorCode: '',
    contactEmail: 'jp@solaristaffing.com',
    errorTitle: '',
    errorMessage: '',
    session: null,
    template: null,
    questions: [],
    currentIndex: 0,
    consentChecked: false,
    stream: null,
    camReady: false,
    micReady: false,
    mediaError: '',
    audioCtx: null,
    analyser: null,
    audioRaf: 0,
    micLevelPct: 0,
    timerId: 0,
    secondsLeft: 0,
    totalSeconds: 0,
    recorder: null,
    recordedChunks: [],
    recordStartedMs: 0,
    lastBlob: null,
    lastDurationSec: 0,
    fullRecorder: null,
    fullRecordedChunks: [],
    fullRecordStartedMs: 0,
    fullBlob: null,
    fullDurationSec: 0,
    fullUploadDone: false,
    fullUploadInFlight: false,
    fullUploadStatusText: '',
    outroVideoDone: false,
    uploadAttempt: 0,
    uploadFailed: false,
    uploadErrorMsg: '',
    transitionDone: false,
    uploadDone: false,
    transitionIndex: 0,
    tabSwitchCount: 0,
    uploadedCount: 0
  };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatMmSs(sec) {
    var s = Math.max(0, Math.ceil(Number(sec) || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function showToast(msg) {
    var host = document.getElementById('room-toast-container');
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = String(msg || '');
    host.appendChild(el);
    global.setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3600);
  }

  function getApiBase() {
    if (global.SOLARI_API_BASE_URL) return String(global.SOLARI_API_BASE_URL).replace(/\/$/, '');
    if (global.location && global.location.origin && global.location.origin.indexOf('http') === 0) {
      return global.location.origin.replace(/\/$/, '');
    }
    return '';
  }

  function clearCountdown() {
    if (room.timerId) {
      global.clearInterval(room.timerId);
      room.timerId = 0;
    }
  }

  function stopAudioMeter() {
    if (room.audioRaf) {
      global.cancelAnimationFrame(room.audioRaf);
      room.audioRaf = 0;
    }
    if (room.audioCtx) {
      try { room.audioCtx.close(); } catch (e) {}
      room.audioCtx = null;
    }
    room.analyser = null;
  }

  function stopMediaTracks() {
    stopAudioMeter();
    if (room.fullRecorder && room.fullRecorder.state !== 'inactive') {
      try { room.fullRecorder.onstop = null; room.fullRecorder.stop(); } catch (e) {}
    }
    room.fullRecorder = null;
    if (room.stream) {
      try {
        room.stream.getTracks().forEach(function (tr) { tr.stop(); });
      } catch (e) {}
      room.stream = null;
    }
    room.camReady = false;
    room.micReady = false;
  }

  function updateHeader() {
    var subEl = document.getElementById('room-header-sub');
    var demoEl = document.getElementById('room-demo-badge');
    var progEl = document.getElementById('room-progress-pill');
    if (demoEl) demoEl.hidden = !room.isDemo;
    if (subEl && room.session) {
      subEl.textContent = (room.session.roleApplied || 'Initial Screening') + ' · ' + (room.session.client || 'Solari Staffing');
    }
    if (progEl) {
      var inInterview = ['welcome', 'asking', 'prep', 'recording', 'uploading', 'outro'].indexOf(room.mode) !== -1;
      progEl.hidden = !inInterview || !room.questions.length;
      if (room.mode === 'welcome') {
        progEl.textContent = 'Welcome · ' + room.questions.length + ' Questions';
      } else if (room.mode === 'outro') {
        progEl.textContent = 'Wrapping Up…';
      } else {
        progEl.textContent = 'Question ' + Math.min(room.questions.length, room.currentIndex + 1) + ' of ' + room.questions.length;
      }
    }
  }

  function buildDemoPayload(level, cloudTpl) {
    var lvl = ['agent', 'supervisor', 'manager'].indexOf(String(level || '').toLowerCase()) !== -1
      ? String(level).toLowerCase()
      : 'agent';
    var seeds = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.cloneDefaults)
      ? Solari.AiInterviewSeeds.cloneDefaults()
      : [];
    var defTpl = seeds.find(function (t) { return t && t.level === lvl; }) || seeds[0] || {
      id: 'tpl_' + lvl + '_v1',
      level: lvl,
      title: 'Demo Track',
      estimatedMinutes: '10–12 mins',
      welcomeVideoUrl: '',
      listeningLoopUrl: '',
      transitionVideoUrls: ['', '', ''],
      outroVideoUrl: '',
      questions: []
    };
    var mergedTpl = cloudTpl ? Object.assign({}, defTpl, cloudTpl) : defTpl;
    if (cloudTpl && Array.isArray(cloudTpl.questions) && cloudTpl.questions.length) {
      mergedTpl.questions = cloudTpl.questions;
    }
    return {
      session: {
        id: 'demo_' + lvl,
        candidateName: 'Alex Rivera (Demo Candidate)',
        candidateFirstName: 'Alex',
        roleApplied: lvl === 'manager' ? 'Operations Manager' : (lvl === 'supervisor' ? 'Customer Ops Supervisor' : 'Customer Support Agent'),
        client: 'Solari Staffing (QA Preview)',
        level: lvl,
        status: 'invited',
        currentQuestionIndex: 0,
        estimatedMinutes: mergedTpl.estimatedMinutes || '10–12 mins'
      },
      template: mergedTpl
    };
  }

  function normalizeQuestions(tpl) {
    var list = (tpl && Array.isArray(tpl.questions)) ? tpl.questions : [];
    return list.map(function (q, i) {
      return {
        id: q.id || ('q_' + (i + 1)),
        sortOrder: Number(q.sortOrder || q.sort_order || (i + 1)),
        topic: q.topic || ('Question ' + (i + 1)),
        questionText: q.questionText || q.question_text || '',
        avatarVideoUrl: String(q.avatarVideoUrl || q.avatar_video_url || '').trim(),
        prepSeconds: Math.max(5, Number(q.prepSeconds || q.prep_seconds) || 15),
        responseSeconds: Math.max(15, Number(q.responseSeconds || q.response_seconds) || 90)
      };
    });
  }

  function preloadNextQuestionVideo(nextIdx) {
    var pre = document.getElementById('room-next-preloader');
    if (!pre) return;
    var q = room.questions[nextIdx];
    var url = q && q.avatarVideoUrl ? q.avatarVideoUrl : '';
    if (!url && nextIdx >= room.questions.length && room.template && room.template.outroVideoUrl) {
      url = room.template.outroVideoUrl;
    }
    if (url && pre.getAttribute('src') !== url) {
      pre.src = url;
      try { pre.load(); } catch (e) {}
    }
  }

  function startCameraAndMic() {
    room.mediaError = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      room.mediaError = 'Your browser does not support camera & microphone recording. Please open this link in Chrome, Edge, or Safari.';
      renderRoom();
      return Promise.resolve(false);
    }
    stopMediaTracks();
    return navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    }).then(function (stream) {
      room.stream = stream;
      var vTracks = stream.getVideoTracks();
      var aTracks = stream.getAudioTracks();
      room.camReady = vTracks.length > 0 && vTracks[0].readyState === 'live';
      room.micReady = aTracks.length > 0 && aTracks[0].readyState === 'live';
      room.mediaError = '';
      renderRoom();
      attachStreamToVideo('room-lobby-webcam');
      startMicMeter(stream);
      return true;
    }).catch(function (err) {
      var msg = (err && err.name === 'NotAllowedError')
        ? 'Camera or microphone access was blocked. Please click the camera icon in your browser address bar, allow access, and click Retry Check.'
        : ((err && err.name === 'NotFoundError')
          ? 'No webcam or microphone was detected on this device. Please plug in a headset/webcam and click Retry Check.'
          : ('Unable to access camera/microphone: ' + ((err && err.message) || 'Permission denied.')));
      room.mediaError = msg;
      room.camReady = false;
      room.micReady = false;
      renderRoom();
      return false;
    });
  }

  function attachStreamToVideo(elId) {
    var el = document.getElementById(elId);
    if (!el || !room.stream) return;
    if (el.srcObject !== room.stream) {
      el.srcObject = room.stream;
    }
    el.muted = true;
    var p = el.play();
    if (p && typeof p.catch === 'function') p.catch(function () {});
  }

  function startMicMeter(stream) {
    stopAudioMeter();
    try {
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      var ctx = new AudioCtx();
      var src = ctx.createMediaStreamSource(stream);
      var analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      room.audioCtx = ctx;
      room.analyser = analyser;
      var data = new Uint8Array(analyser.frequencyBinCount);
      var tick = function () {
        if (!room.analyser) return;
        room.analyser.getByteFrequencyData(data);
        var sum = 0;
        for (var i = 0; i < data.length; i++) sum += data[i];
        var avg = sum / (data.length || 1);
        var pct = Math.min(100, Math.round((avg / 85) * 100));
        room.micLevelPct = pct;
        var bar = document.getElementById('room-mic-bar-fill');
        if (bar) bar.style.width = pct + '%';
        var pipBar = document.getElementById('room-pip-mic-fill');
        if (pipBar) pipBar.style.width = pct + '%';
        room.audioRaf = global.requestAnimationFrame(tick);
      };
      room.audioRaf = global.requestAnimationFrame(tick);
    } catch (e) {}
  }

  function renderErrorScreen() {
    var contact = room.contactEmail || 'jp@solaristaffing.com';
    var isExpiredOrUsed = room.errorCode === 'EXPIRED' || room.errorCode === 'ATTEMPT_USED' || Boolean(room.token);
    var mailHref = 'mailto:' + encodeURIComponent(contact) + '?subject=' + encodeURIComponent('AI Interview Link Consideration — Solari Staffing');
    return '<div class="room-center-card">' +
      '<div class="room-status-icon is-warn">!</div>' +
      '<h2 style="margin:10px 0 6px; font-size:20px;">' + esc(room.errorTitle || 'Interview Link Expired') + '</h2>' +
      '<p class="muted" style="margin:0 0 14px; font-size:13.5px; line-height:1.55;">' + esc(room.errorMessage || ('This interview invitation link is valid for 1 attempt within 24 hours and has expired. Please contact ' + contact + ' for consideration.')) + '</p>' +
      '<div style="padding:12px 14px; border-radius:10px; background:#fffbeb; border:1px solid #fde68a; color:#78350f; font-size:13px; line-height:1.55; margin-bottom:16px;">' +
        '<strong>Need Reconsideration?</strong><br/>' +
        'Interview links allow <strong>1 attempt only</strong> and expire after <strong>24 hours</strong>. Please email <a href="' + mailHref + '" style="color:#991b1b; font-weight:800;">' + esc(contact) + '</a> for consideration.' +
      '</div>' +
      '<div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">' +
        '<a href="' + mailHref + '" class="btn btn-primary btn-sm">✉️ Contact ' + esc(contact) + '</a>' +
        (!isExpiredOrUsed ? '<a href="interview.html?demo=agent" class="btn btn-secondary btn-sm">Try Demo Preview Mode</a>' : '') +
      '</div>' +
    '</div>';
  }

  function renderCompletedScreen() {
    var s = room.session || {};
    return '<div class="room-center-card">' +
      '<div class="room-status-icon is-ok">✓</div>' +
      '<h2 style="margin:10px 0 6px; font-size:22px;">Thank You, ' + esc(s.candidateFirstName || s.candidateName || 'Candidate') + '!</h2>' +
      '<p style="margin:0 0 12px; font-size:14px; color:var(--text-secondary); line-height:1.6;">' +
        'Your initial interview for <strong>' + esc(s.roleApplied || 'this position') + '</strong> has been safely received by the Solari Staffing recruitment team.' +
      '</p>' +
      '<div class="room-confirm-box">' +
        '<div><strong>Questions Submitted:</strong> ' + esc(room.questions.length) + ' / ' + esc(room.questions.length) + '</div>' +
        '<div><strong>Next Steps:</strong> Our recruiters will review your responses and reach out via email if your profile is a strong match.</div>' +
        (room.isDemo ? '<div style="margin-top:6px; color:#047857;"><strong>Demo Note:</strong> Recordings in Preview Demo mode are not saved to candidate records.</div>' : '') +
      '</div>' +
      (room.isDemo
        ? '<div style="margin-top:16px;"><button type="button" class="btn btn-primary btn-sm" data-room-action="restart-demo">↻ Restart Demo Interview</button></div>'
        : '') +
    '</div>';
  }

  function renderLobbyScreen() {
    var s = room.session || {};
    var contact = s.contactEmail || room.contactEmail || 'jp@solaristaffing.com';
    var canStart = Boolean(room.camReady && room.micReady && room.consentChecked);
    var startLabel = '▶ Start Initial Interview (Uses 1 of 1 Attempt)';
    var expText = '';
    if (s.expiresAt) {
      var expMs = Date.parse(s.expiresAt);
      if (expMs) {
        var remMin = Math.max(0, Math.round((expMs - Date.now()) / 60000));
        var remH = Math.floor(remMin / 60);
        var remM = remMin % 60;
        var expFormatted = new Date(expMs).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        expText = expFormatted + ' (' + (remH > 0 ? (remH + 'h ' + remM + 'm left') : (remM + 'm left')) + ')';
      }
    }

    return '<div class="room-lobby-grid">' +
      '<div class="room-card">' +
        '<div class="room-welcome-kicker">SOLARI STAFFING · INITIAL SCREENING</div>' +
        '<h1 style="margin:4px 0 8px; font-size:23px; letter-spacing:-0.01em;">Welcome, ' + esc(s.candidateFirstName || s.candidateName || 'Candidate') + '</h1>' +
        '<p style="margin:0 0 14px; font-size:13.5px; color:var(--text-secondary); line-height:1.55;">' +
          'Thank you for applying for <strong>' + esc(s.roleApplied || 'Open Role') + '</strong>' + (s.client ? (' with <strong>' + esc(s.client) + '</strong>') : '') + '. ' +
          'Our AI interviewer will guide you through <strong>' + room.questions.length + ' short questions</strong> (' + esc(s.estimatedMinutes || '10–14 mins') + ').' +
        '</p>' +
        '<div style="padding:10px 12px; border-radius:9px; background:#fffbeb; border:1px solid #fde68a; border-left:4px solid #d97706; margin-bottom:14px; font-size:12.5px; color:#78350f; line-height:1.5;">' +
          '<strong>⚠️ Important Rules — 1 Attempt Only · 24-Hour Expiry:</strong><br/>' +
          '• You have <strong>only 1 try</strong>. Once you click Start, do not close or refresh this tab.<br/>' +
          '• This link expires in 24 hours' + (expText ? (' (<strong>' + esc(expText) + '</strong>)') : '') + '.<br/>' +
          '• If the link expires, please contact <a href="mailto:' + esc(contact) + '" style="color:#991b1b; font-weight:700;">' + esc(contact) + '</a> for consideration.' +
        '</div>' +
        '<div class="room-steps-list">' +
          '<div class="room-step-item"><span class="room-step-num">1</span><div><strong>Listen to the question</strong><div class="muted">The avatar reads each question aloud and displays the prompt on screen.</div></div></div>' +
          '<div class="room-step-item"><span class="room-step-num">2</span><div><strong>Short prep timer</strong><div class="muted">You get 15–25 seconds to gather your thoughts (or click <em>Start Answering Now</em>).</div></div></div>' +
          '<div class="room-step-item"><span class="room-step-num">3</span><div><strong>Record &amp; submit in one sitting</strong><div class="muted">Speak naturally while the countdown runs. Keep this browser tab open until all questions finish uploading.</div></div></div>' +
        '</div>' +
        '<label class="room-consent-box">' +
          '<input type="checkbox" id="room-consent-cb"' + (room.consentChecked ? ' checked' : '') + ' />' +
          '<span><strong>AI &amp; Recording Consent (Required):</strong> I consent to video and audio recording of my responses for recruitment evaluation by Solari Staffing, including automated transcription and AI-assisted scoring.</span>' +
        '</label>' +
        '<div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin-top:14px;">' +
          '<button type="button" class="btn btn-primary" id="btn-room-start" data-room-action="start-interview"' + (canStart ? '' : ' disabled') + ' style="padding:11px 22px; font-size:14px; font-weight:700;">' + esc(startLabel) + '</button>' +
          (!canStart ? '<span style="font-size:12px; color:var(--text-muted);">Confirm camera, microphone, and consent to unlock.</span>' : '') +
        '</div>' +
      '</div>' +

      '<div class="room-card">' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">' +
          '<h2 style="margin:0; font-size:15px;">📷 Camera &amp; Microphone Check</h2>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-room-action="retry-media">' + (room.camReady ? '↻ Re-check' : 'Enable Camera &amp; Mic') + '</button>' +
        '</div>' +
        '<div class="room-lobby-cam-frame">' +
          '<video id="room-lobby-webcam" autoplay muted playsinline></video>' +
          (!room.camReady
            ? '<div class="room-cam-overlay">' +
                '<div style="font-size:28px; margin-bottom:6px;">🎥</div>' +
                '<div style="font-weight:700; font-size:13.5px;">' + (room.mediaError ? 'Camera / Mic Blocked' : 'Click "Enable Camera & Mic" to preview') + '</div>' +
              '</div>'
            : '') +
        '</div>' +
        (room.mediaError
          ? '<div class="room-error-inline">' + esc(room.mediaError) + '</div>'
          : '') +
        '<div class="room-check-pills">' +
          '<span class="status-pill ' + (room.camReady ? 'status-in' : 'status-out') + '">' + (room.camReady ? '✓ Camera Ready' : '○ Camera Pending') + '</span>' +
          '<span class="status-pill ' + (room.micReady ? 'status-in' : 'status-out') + '">' + (room.micReady ? '✓ Microphone Ready' : '○ Mic Pending') + '</span>' +
        '</div>' +
        '<div style="margin-top:10px;">' +
          '<div style="display:flex; justify-content:space-between; font-size:11.5px; color:var(--text-muted); margin-bottom:4px;"><span>Live Microphone Level (say "Hello" to test)</span><span>' + (room.micReady ? 'Active' : 'Waiting') + '</span></div>' +
          '<div class="room-mic-track"><div class="room-mic-fill" id="room-mic-bar-fill" style="width:' + room.micLevelPct + '%;"></div></div>' +
        '</div>' +
        '<div style="margin-top:12px; font-size:11.5px; color:var(--text-muted); line-height:1.5;">' +
          'Tip: Sit in a quiet, well-lit room with your face centered in the frame and keep this browser tab open while answering.' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function ensureStageDom() {
    var root = document.getElementById('room-root');
    if (!root) return false;
    if (document.getElementById('room-stage-shell')) return true;
    var loopUrl = (room.template && room.template.listeningLoopUrl) || '';
    root.innerHTML = '' +
      '<div class="room-stage-shell" id="room-stage-shell">' +
        '<div class="room-stage-grid">' +
          '<div class="room-avatar-stage">' +
            '<video id="room-avatar-loop" class="room-avatar-video" muted loop playsinline preload="auto"' + (loopUrl ? (' src="' + esc(loopUrl) + '"') : '') + '></video>' +
            '<video id="room-avatar-clip" class="room-avatar-video is-hidden" playsinline preload="auto"></video>' +
            '<div class="room-avatar-fallback" id="room-avatar-fallback" hidden>' +
              '<div class="room-avatar-orb"><span>SOLARI</span></div>' +
              '<div class="room-avatar-speaking-label" id="room-avatar-fallback-label">AI Interviewer</div>' +
              '<div class="room-avatar-wave"><i></i><i></i><i></i><i></i><i></i></div>' +
            '</div>' +
            '<div class="room-stage-badge" id="room-stage-badge">Preparing…</div>' +
            '<div class="room-pip-wrap">' +
              '<video id="room-pip-webcam" autoplay muted playsinline></video>' +
              '<div class="room-rec-badge" id="room-rec-badge" hidden><span class="room-rec-dot"></span> REC</div>' +
              '<div class="room-pip-mic-bar"><div id="room-pip-mic-fill" style="width:0%;"></div></div>' +
            '</div>' +
          '</div>' +

          '<div class="room-side-panel">' +
            '<div class="room-side-top">' +
              '<div class="room-q-kicker" id="room-q-kicker">SOLARI AI INTERVIEW</div>' +
              '<h2 class="room-q-topic" id="room-q-topic">Welcome</h2>' +
              '<p class="room-q-text" id="room-q-text"></p>' +
            '</div>' +

            '<div class="room-timer-box" id="room-timer-box">' +
              '<div class="room-timer-label" id="room-timer-label">STATUS</div>' +
              '<div class="room-timer-digits tabular" id="room-timer-digits">--:--</div>' +
              '<div class="room-timer-bar-track"><div class="room-timer-bar-fill" id="room-timer-bar-fill" style="width:100%;"></div></div>' +
            '</div>' +

            '<div class="room-upload-box" id="room-upload-box" hidden>' +
              '<div id="room-upload-status" style="font-size:13px; font-weight:700;">Uploading your answer securely…</div>' +
              '<div id="room-upload-sub" style="font-size:12px; color:var(--text-muted); margin-top:4px;">Please keep this tab open.</div>' +
              '<button type="button" class="btn btn-primary btn-sm" id="btn-room-retry-upload" data-room-action="retry-upload" hidden style="margin-top:10px;">↻ Retry Upload</button>' +
            '</div>' +

            '<div class="room-actions-bar" id="room-actions-bar"></div>' +
          '</div>' +
        '</div>' +
      '</div>';

    attachStreamToVideo('room-pip-webcam');
    var loopEl = document.getElementById('room-avatar-loop');
    if (loopEl && loopUrl) {
      var lp = loopEl.play();
      if (lp && typeof lp.catch === 'function') lp.catch(function () {});
    }
    return true;
  }

  function showListeningLoopVisual(badgeText) {
    var loopEl = document.getElementById('room-avatar-loop');
    var clipEl = document.getElementById('room-avatar-clip');
    var fbEl = document.getElementById('room-avatar-fallback');
    var fbLbl = document.getElementById('room-avatar-fallback-label');
    var badgeEl = document.getElementById('room-stage-badge');
    if (badgeEl) badgeEl.textContent = badgeText || 'Listening…';
    if (clipEl) {
      try { clipEl.pause(); } catch (e) {}
      clipEl.classList.add('is-hidden');
    }
    var hasLoop = Boolean(room.template && room.template.listeningLoopUrl);
    if (hasLoop && loopEl) {
      if (fbEl) fbEl.hidden = true;
      loopEl.classList.remove('is-hidden');
      var p = loopEl.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } else {
      if (loopEl) loopEl.classList.add('is-hidden');
      if (fbEl) fbEl.hidden = false;
      if (fbLbl) fbLbl.textContent = badgeText || 'Solari AI Interviewer is listening…';
    }
  }

  function playAvatarClip(url, fallbackLabel, fallbackDelayMs, onDone) {
    var clipEl = document.getElementById('room-avatar-clip');
    var loopEl = document.getElementById('room-avatar-loop');
    var fbEl = document.getElementById('room-avatar-fallback');
    var fbLbl = document.getElementById('room-avatar-fallback-label');
    var doneCalled = false;
    var finish = function () {
      if (doneCalled) return;
      doneCalled = true;
      if (clipEl) {
        clipEl.onended = null;
        clipEl.onerror = null;
      }
      if (typeof onDone === 'function') onDone();
    };

    if (!url || !clipEl) {
      if (loopEl) loopEl.classList.add('is-hidden');
      if (clipEl) clipEl.classList.add('is-hidden');
      if (fbEl) fbEl.hidden = false;
      if (fbLbl) fbLbl.textContent = fallbackLabel || 'Solari AI Interviewer';
      if (fallbackDelayMs > 0) {
        global.setTimeout(finish, fallbackDelayMs);
      }
      return finish;
    }

    if (fbEl) fbEl.hidden = true;
    clipEl.muted = false;
    clipEl.onended = finish;
    clipEl.onerror = function () {
      showToast('Avatar clip unavailable — continuing smoothly.');
      if (clipEl) clipEl.classList.add('is-hidden');
      if (fbEl) fbEl.hidden = false;
      if (fbLbl) fbLbl.textContent = fallbackLabel || 'Solari AI Interviewer';
      global.setTimeout(finish, 1800);
    };
    clipEl.src = url;
    clipEl.classList.remove('is-hidden');
    var playProm = clipEl.play();
    if (playProm && typeof playProm.catch === 'function') {
      playProm.catch(function () {
        // Autoplay policy fallback: show button to play or continue
        clipEl.muted = true;
        clipEl.play().catch(function () {
          global.setTimeout(finish, fallbackDelayMs || 3500);
        });
      });
    }
    return finish;
  }

  function setTimerUi(label, secondsLeft, totalSeconds, phase) {
    var box = document.getElementById('room-timer-box');
    var lblEl = document.getElementById('room-timer-label');
    var digEl = document.getElementById('room-timer-digits');
    var fillEl = document.getElementById('room-timer-bar-fill');
    if (!box) return;
    box.hidden = false;
    box.classList.remove('is-prep', 'is-recording', 'is-warn', 'is-danger');
    if (phase === 'prep') box.classList.add('is-prep');
    if (phase === 'recording') {
      box.classList.add('is-recording');
      if (secondsLeft <= 5) box.classList.add('is-danger');
      else if (secondsLeft <= 15) box.classList.add('is-warn');
    }
    if (lblEl) lblEl.textContent = label || '';
    if (digEl) digEl.textContent = totalSeconds > 0 ? formatMmSs(secondsLeft) : '--:--';
    if (fillEl) {
      var pct = totalSeconds > 0 ? Math.max(0, Math.min(100, (secondsLeft / totalSeconds) * 100)) : 100;
      fillEl.style.width = pct + '%';
    }
  }

  function setSidePanel(kicker, topic, text, actionsHtml) {
    var kEl = document.getElementById('room-q-kicker');
    var tEl = document.getElementById('room-q-topic');
    var pEl = document.getElementById('room-q-text');
    var aEl = document.getElementById('room-actions-bar');
    if (kEl) kEl.textContent = kicker || '';
    if (tEl) tEl.textContent = topic || '';
    if (pEl) pEl.textContent = text || '';
    if (aEl) aEl.innerHTML = actionsHtml || '';
  }

  function enterWelcomePhase() {
    clearCountdown();
    room.mode = 'welcome';
    updateHeader();
    ensureStageDom();
    startFullSessionRecording();
    var recBadge = document.getElementById('room-rec-badge');
    if (recBadge) recBadge.hidden = true;
    var upBox = document.getElementById('room-upload-box');
    if (upBox) upBox.hidden = true;
    var tBox = document.getElementById('room-timer-box');
    if (tBox) tBox.hidden = true;

    preloadNextQuestionVideo(0);
    var welcomeUrl = (room.template && room.template.welcomeVideoUrl) || '';
    var badgeEl = document.getElementById('room-stage-badge');
    if (badgeEl) badgeEl.textContent = 'Welcome & Instructions';

    var welcomeScript = "Hi there, and welcome to your initial interview with Solari Staffing. I'll be guiding you through " + room.questions.length + " quick questions today. For each question, you'll have a short moment to prepare, and then your camera and microphone will automatically record your answer while a countdown timer runs.";
    setSidePanel(
      'WELCOME · SOLARI STAFFING',
      'Welcome to Your Initial Interview',
      welcomeScript,
      '<button type="button" class="btn btn-primary" data-room-action="skip-welcome">' + (welcomeUrl ? 'Skip Intro &amp; Begin Q1 →' : 'Begin Question 1 →') + '</button>'
    );

    if (welcomeUrl) {
      playAvatarClip(welcomeUrl, 'Welcome to Solari Staffing', 0, function () {
        if (room.mode === 'welcome') enterAskingPhase(0);
      });
    } else {
      playAvatarClip('', 'Welcome to Solari Staffing', 0, null);
    }
  }

  function enterAskingPhase(qIdx) {
    clearCountdown();
    if (qIdx >= room.questions.length) {
      return enterOutroPhase();
    }
    room.currentIndex = qIdx;
    room.mode = 'asking';
    updateHeader();
    ensureStageDom();

    var q = room.questions[qIdx];
    preloadNextQuestionVideo(qIdx + 1);
    var recBadge = document.getElementById('room-rec-badge');
    if (recBadge) recBadge.hidden = true;
    var upBox = document.getElementById('room-upload-box');
    if (upBox) upBox.hidden = true;
    var tBox = document.getElementById('room-timer-box');
    if (tBox) tBox.hidden = true;
    var badgeEl = document.getElementById('room-stage-badge');
    if (badgeEl) badgeEl.textContent = 'Asking Question ' + (qIdx + 1) + ' of ' + room.questions.length;

    var hasClip = Boolean(q.avatarVideoUrl);
    setSidePanel(
      'QUESTION ' + (qIdx + 1) + ' OF ' + room.questions.length,
      q.topic,
      q.questionText,
      '<button type="button" class="btn btn-secondary btn-sm" data-room-action="start-prep-now">' + (hasClip ? 'Skip to Prep Timer →' : 'Continue to Prep Timer (' + q.prepSeconds + 's) →') + '</button>'
    );

    if (hasClip) {
      playAvatarClip(q.avatarVideoUrl, 'Question ' + (qIdx + 1) + ': ' + q.topic, 0, function () {
        if (room.mode === 'asking' && room.currentIndex === qIdx) {
          enterPrepPhase();
        }
      });
    } else {
      // No MP4 uploaded yet: show animated avatar card and auto-advance after 4.5s (or click Continue)
      playAvatarClip('', 'Question ' + (qIdx + 1) + ' · ' + q.topic, 4500, function () {
        if (room.mode === 'asking' && room.currentIndex === qIdx) {
          enterPrepPhase();
        }
      });
    }
  }

  function enterPrepPhase() {
    clearCountdown();
    room.mode = 'prep';
    updateHeader();
    ensureStageDom();

    var q = room.questions[room.currentIndex];
    showListeningLoopVisual('Preparation Time');
    var recBadge = document.getElementById('room-rec-badge');
    if (recBadge) recBadge.hidden = true;
    var upBox = document.getElementById('room-upload-box');
    if (upBox) upBox.hidden = true;

    setSidePanel(
      'PREP TIME · QUESTION ' + (room.currentIndex + 1) + ' OF ' + room.questions.length,
      q.topic,
      q.questionText,
      '<button type="button" class="btn btn-primary" data-room-action="start-recording-now" style="padding:10px 20px; font-weight:700;">● Start Answering Now</button>'
    );

    room.totalSeconds = q.prepSeconds;
    room.secondsLeft = q.prepSeconds;
    setTimerUi('PREP COUNTDOWN', room.secondsLeft, room.totalSeconds, 'prep');

    room.timerId = global.setInterval(function () {
      room.secondsLeft--;
      if (room.secondsLeft <= 0) {
        clearCountdown();
        enterRecordingPhase();
      } else {
        setTimerUi('PREP COUNTDOWN', room.secondsLeft, room.totalSeconds, 'prep');
      }
    }, 1000);
  }

  function pickRecorderOptions(isFullSession) {
    var mimeCandidates = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
      'video/mp4'
    ];
    var chosenMime = '';
    if (global.MediaRecorder && typeof global.MediaRecorder.isTypeSupported === 'function') {
      for (var i = 0; i < mimeCandidates.length; i++) {
        if (global.MediaRecorder.isTypeSupported(mimeCandidates[i])) {
          chosenMime = mimeCandidates[i];
          break;
        }
      }
    }
    var opts = isFullSession
      ? { videoBitsPerSecond: 500000, audioBitsPerSecond: 48000 }
      : { videoBitsPerSecond: 700000, audioBitsPerSecond: 64000 };
    if (chosenMime) opts.mimeType = chosenMime;
    return opts;
  }

  function startFullSessionRecording() {
    if (room.fullRecorder || !room.stream || !global.MediaRecorder) return;
    try {
      room.fullRecordedChunks = [];
      room.fullBlob = null;
      room.fullDurationSec = 0;
      room.fullUploadDone = false;
      room.fullUploadInFlight = false;
      room.fullUploadStatusText = '';
      room.fullRecordStartedMs = Date.now();
      var fullOpts = pickRecorderOptions(true);
      var fmr = new global.MediaRecorder(room.stream, fullOpts);
      fmr.ondataavailable = function (ev) {
        if (ev && ev.data && ev.data.size > 0) room.fullRecordedChunks.push(ev.data);
      };
      fmr.onerror = function () {
        // Non-fatal: per-question recordings remain unaffected
      };
      fmr.start(2000);
      room.fullRecorder = fmr;
    } catch (e) {
      room.fullRecorder = null;
    }
  }

  function setOutroFullUploadStatus(title, sub) {
    var upBox = document.getElementById('room-upload-box');
    var statusEl = document.getElementById('room-upload-status');
    var subEl = document.getElementById('room-upload-sub');
    var retryBtn = document.getElementById('btn-room-retry-upload');
    if (upBox) upBox.hidden = false;
    if (retryBtn) retryBtn.hidden = true;
    if (statusEl) statusEl.textContent = title || '';
    if (subEl) subEl.textContent = sub || '';
  }

  function uploadFullSessionBlobWithRetry(blob, durationSec, attemptNum, onDone) {
    if (room.isDemo || !room.token) {
      var kb = Math.max(1, Math.round(((blob && blob.size) || 0) / 1024));
      setOutroFullUploadStatus('✓ Full-length recording captured (Demo Preview)', 'Size: ' + kb + ' KB · Duration: ' + durationSec + 's');
      if (typeof onDone === 'function') onDone();
      return;
    }
    var ext = (blob && blob.type && blob.type.indexOf('mp4') !== -1) ? 'mp4' : 'webm';
    var fd = new FormData();
    fd.append('file', blob, 'full_interview.' + ext);
    fd.append('durationSeconds', String(durationSec || 1));
    var reqHeaders = {};
    if (room.attemptToken) reqHeaders['X-Interview-Attempt'] = room.attemptToken;

    fetch(getApiBase() + '/api/interviews/public/' + encodeURIComponent(room.token) + '/full-recording', {
      method: 'POST',
      headers: reqHeaders,
      body: fd
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok || !data || data.ok === false) {
          throw new Error((data && data.error) || ('Upload HTTP ' + r.status));
        }
        return data;
      });
    }).then(function () {
      setOutroFullUploadStatus('✓ Full-length recording saved!', 'Your interview is safely stored.');
      if (typeof onDone === 'function') onDone();
    }).catch(function () {
      if (attemptNum < 2) {
        setOutroFullUploadStatus('Saving continuous full-length recording…', 'Connection hiccup — retrying (' + (attemptNum + 1) + '/2)…');
        global.setTimeout(function () {
          uploadFullSessionBlobWithRetry(blob, durationSec, attemptNum + 1, onDone);
        }, 1200);
      } else {
        setOutroFullUploadStatus('Per-question answers saved!', 'Your interview submission is complete.');
        if (typeof onDone === 'function') onDone();
      }
    });
  }

  function stopAndUploadFullRecording(onSettled) {
    var settled = false;
    var finish = function () {
      if (settled) return;
      settled = true;
      room.fullUploadInFlight = false;
      room.fullUploadDone = true;
      if (typeof onSettled === 'function') onSettled();
    };

    if (!room.fullRecorder) {
      finish();
      return;
    }

    room.fullUploadInFlight = true;
    room.fullUploadDone = false;
    setOutroFullUploadStatus('Saving continuous full-length recording…', 'Please keep this tab open for a moment.');

    // Safety cap so a slow connection never traps the candidate on outro
    global.setTimeout(finish, 25000);

    var mr = room.fullRecorder;
    var handleBlobReady = function () {
      var mime = (mr && mr.mimeType) || 'video/webm';
      room.fullBlob = new Blob(room.fullRecordedChunks, { type: mime });
      room.fullDurationSec = Math.max(1, Math.round((Date.now() - (room.fullRecordStartedMs || Date.now())) / 1000));
      room.fullRecorder = null;
      if (!room.fullBlob || room.fullBlob.size === 0) {
        finish();
        return;
      }
      uploadFullSessionBlobWithRetry(room.fullBlob, room.fullDurationSec, 1, finish);
    };

    if (mr.state !== 'inactive') {
      mr.onstop = handleBlobReady;
      try { mr.stop(); } catch (e) { handleBlobReady(); }
    } else {
      handleBlobReady();
    }
  }

  function enterRecordingPhase() {
    clearCountdown();
    room.mode = 'recording';
    updateHeader();
    ensureStageDom();

    var q = room.questions[room.currentIndex];
    showListeningLoopVisual('Recording Your Answer…');
    var recBadge = document.getElementById('room-rec-badge');
    if (recBadge) recBadge.hidden = false;
    var upBox = document.getElementById('room-upload-box');
    if (upBox) upBox.hidden = true;

    setSidePanel(
      'RECORDING · QUESTION ' + (room.currentIndex + 1) + ' OF ' + room.questions.length,
      q.topic,
      q.questionText,
      '<button type="button" class="btn btn-primary" data-room-action="finish-answer" style="background:#dc2626; border-color:#dc2626; padding:10px 22px; font-weight:700;">■ Finish Answer</button>'
    );

    room.recordedChunks = [];
    room.lastBlob = null;
    room.recordStartedMs = Date.now();
    try {
      var opts = pickRecorderOptions();
      var mr = new global.MediaRecorder(room.stream, opts);
      mr.ondataavailable = function (ev) {
        if (ev && ev.data && ev.data.size > 0) room.recordedChunks.push(ev.data);
      };
      mr.onstop = function () {
        var mime = (mr && mr.mimeType) || 'video/webm';
        room.lastBlob = new Blob(room.recordedChunks, { type: mime });
        room.lastDurationSec = Math.max(1, Math.round((Date.now() - room.recordStartedMs) / 1000));
        enterUploadingPhase();
      };
      mr.start(1000);
      room.recorder = mr;
    } catch (err) {
      showToast('Recording error: ' + ((err && err.message) || 'Browser MediaRecorder failed.'));
      room.lastBlob = new Blob([], { type: 'video/webm' });
      room.lastDurationSec = 1;
      enterUploadingPhase();
      return;
    }

    room.totalSeconds = q.responseSeconds;
    room.secondsLeft = q.responseSeconds;
    setTimerUi('RECORDING TIME LEFT', room.secondsLeft, room.totalSeconds, 'recording');

    room.timerId = global.setInterval(function () {
      room.secondsLeft--;
      if (room.secondsLeft <= 0) {
        clearCountdown();
        stopActiveRecording();
      } else {
        setTimerUi('RECORDING TIME LEFT', room.secondsLeft, room.totalSeconds, 'recording');
      }
    }, 1000);
  }

  function stopActiveRecording() {
    clearCountdown();
    if (room.recorder && room.recorder.state !== 'inactive') {
      try { room.recorder.stop(); } catch (e) { enterUploadingPhase(); }
    } else if (room.mode === 'recording') {
      enterUploadingPhase();
    }
  }

  function maybeAdvanceAfterUploadAndTransition() {
    if (room.mode !== 'uploading') return;
    if (!room.uploadDone || !room.transitionDone) return;
    var nextIdx = room.currentIndex + 1;
    if (nextIdx >= room.questions.length) {
      enterOutroPhase();
    } else {
      enterAskingPhase(nextIdx);
    }
  }

  function uploadCurrentResponseWithRetry(attemptNum) {
    room.uploadAttempt = attemptNum;
    room.uploadFailed = false;
    room.uploadErrorMsg = '';
    var statusEl = document.getElementById('room-upload-status');
    var subEl = document.getElementById('room-upload-sub');
    var retryBtn = document.getElementById('btn-room-retry-upload');
    if (retryBtn) retryBtn.hidden = true;
    if (statusEl) statusEl.textContent = attemptNum > 1 ? ('Retrying upload (Attempt ' + attemptNum + ' of 3)…') : 'Uploading your answer securely…';
    if (subEl) subEl.textContent = 'Please keep this tab open while we save Question ' + (room.currentIndex + 1) + '.';

    if (room.isDemo) {
      global.setTimeout(function () {
        room.uploadedCount++;
        room.uploadDone = true;
        if (statusEl) statusEl.textContent = '✓ Answer captured (Demo Preview)';
        if (subEl) subEl.textContent = 'Size: ' + Math.max(1, Math.round(((room.lastBlob && room.lastBlob.size) || 0) / 1024)) + ' KB · Duration: ' + room.lastDurationSec + 's';
        maybeAdvanceAfterUploadAndTransition();
      }, 900);
      return;
    }

    var q = room.questions[room.currentIndex];
    var blob = room.lastBlob || new Blob([], { type: 'video/webm' });
    var ext = (blob.type && blob.type.indexOf('mp4') !== -1) ? 'mp4' : 'webm';
    var fd = new FormData();
    fd.append('file', blob, 'q' + q.sortOrder + '.' + ext);
    fd.append('questionId', q.id);
    fd.append('sortOrder', String(q.sortOrder));
    fd.append('questionIndex', String(room.currentIndex));
    fd.append('durationSeconds', String(room.lastDurationSec || 1));

    var reqHeaders = {};
    if (room.attemptToken) reqHeaders['X-Interview-Attempt'] = room.attemptToken;
    fetch(getApiBase() + '/api/interviews/public/' + encodeURIComponent(room.token) + '/responses', {
      method: 'POST',
      headers: reqHeaders,
      body: fd
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (!r.ok || !data || data.ok === false) {
          throw new Error((data && data.error) || ('Upload HTTP ' + r.status));
        }
        return data;
      });
    }).then(function () {
      room.uploadedCount++;
      room.uploadDone = true;
      if (statusEl) statusEl.textContent = '✓ Answer saved securely!';
      if (subEl) subEl.textContent = 'Moving to the next step…';
      maybeAdvanceAfterUploadAndTransition();
    }).catch(function (err) {
      var msg = (err && err.message) || 'Network error while uploading answer.';
      if (attemptNum < 3) {
        if (subEl) subEl.textContent = 'Connection hiccup (' + msg + ') — retrying automatically…';
        global.setTimeout(function () {
          uploadCurrentResponseWithRetry(attemptNum + 1);
        }, 1200 * attemptNum);
      } else {
        room.uploadFailed = true;
        room.uploadErrorMsg = msg;
        if (statusEl) statusEl.textContent = 'Upload paused — your recording is safe!';
        if (subEl) subEl.textContent = msg + ' Check your internet connection and click Retry Upload below.';
        if (retryBtn) retryBtn.hidden = false;
      }
    });
  }

  function enterUploadingPhase() {
    clearCountdown();
    room.mode = 'uploading';
    room.uploadDone = false;
    room.transitionDone = false;
    updateHeader();
    ensureStageDom();

    var recBadge = document.getElementById('room-rec-badge');
    if (recBadge) recBadge.hidden = true;
    var tBox = document.getElementById('room-timer-box');
    if (tBox) tBox.hidden = true;
    var upBox = document.getElementById('room-upload-box');
    if (upBox) upBox.hidden = false;

    var q = room.questions[room.currentIndex];
    var isLast = (room.currentIndex + 1) >= room.questions.length;
    setSidePanel(
      'SAVING ANSWER ' + (room.currentIndex + 1) + ' OF ' + room.questions.length,
      q ? q.topic : 'Saving Response',
      isLast ? 'Uploading your final response before wrapping up…' : 'Uploading your response while we prepare the next question…',
      ''
    );

    // Pick rotated transition clip if not the very last question
    var transUrls = (room.template && Array.isArray(room.template.transitionVideoUrls))
      ? room.template.transitionVideoUrls.filter(Boolean)
      : [];
    var chosenTrans = (!isLast && transUrls.length)
      ? transUrls[room.transitionIndex++ % transUrls.length]
      : '';

    var badgeEl = document.getElementById('room-stage-badge');
    if (badgeEl) badgeEl.textContent = isLast ? 'Submitting Final Answer…' : 'Saving & Transitioning…';

    if (chosenTrans) {
      playAvatarClip(chosenTrans, 'Thank you — moving on…', 0, function () {
        room.transitionDone = true;
        maybeAdvanceAfterUploadAndTransition();
      });
    } else {
      showListeningLoopVisual(isLast ? 'Saving Final Answer…' : 'Saving Answer…');
      global.setTimeout(function () {
        room.transitionDone = true;
        maybeAdvanceAfterUploadAndTransition();
      }, 1100);
    }

    uploadCurrentResponseWithRetry(1);
  }

  function enterOutroPhase() {
    clearCountdown();
    room.mode = 'outro';
    room.outroVideoDone = false;
    room.fullUploadDone = false;
    updateHeader();
    ensureStageDom();

    var recBadge = document.getElementById('room-rec-badge');
    if (recBadge) recBadge.hidden = true;
    var tBox = document.getElementById('room-timer-box');
    if (tBox) tBox.hidden = true;
    var upBox = document.getElementById('room-upload-box');
    if (upBox) upBox.hidden = true;
    var badgeEl = document.getElementById('room-stage-badge');
    if (badgeEl) badgeEl.textContent = 'Interview Complete';

    setSidePanel(
      'COMPLETE · SOLARI STAFFING',
      'Thank You for Your Time!',
      "That wraps up our initial interview! Your responses have been safely submitted to our recruitment team. If your profile is a strong match for the role, a recruiter will reach out to you shortly.",
      '<button type="button" class="btn btn-primary" data-room-action="finish-outro">Finish &amp; View Confirmation →</button>'
    );

    // Notify server of completion
    if (!room.isDemo && room.token) {
      fetch(getApiBase() + '/api/interviews/public/' + encodeURIComponent(room.token) + '/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tabSwitchCount: room.tabSwitchCount })
      }).catch(function () {});
    }

    var maybeFinishOutro = function () {
      if (room.mode === 'outro' && room.outroVideoDone && room.fullUploadDone) {
        finishInterviewConfirmed();
      }
    };

    stopAndUploadFullRecording(maybeFinishOutro);

    var outroUrl = (room.template && room.template.outroVideoUrl) || '';
    if (outroUrl) {
      playAvatarClip(outroUrl, 'Thank you for interviewing with Solari Staffing!', 0, function () {
        room.outroVideoDone = true;
        maybeFinishOutro();
      });
    } else {
      playAvatarClip('', 'Thank you for interviewing with Solari Staffing!', 4000, function () {
        room.outroVideoDone = true;
        maybeFinishOutro();
      });
    }
  }

  function finishInterviewConfirmed() {
    clearCountdown();
    stopMediaTracks();
    room.mode = 'completed';
    updateHeader();
    renderRoom();
  }

  function handleStartInterviewClick() {
    if (!room.camReady || !room.micReady || !room.consentChecked) return;
    var startBtn = document.getElementById('btn-room-start');
    if (startBtn) {
      startBtn.disabled = true;
      startBtn.textContent = 'Starting…';
    }
    var proceed = function () {
      if (room.currentIndex > 0 && room.currentIndex < room.questions.length) {
        startFullSessionRecording();
        enterAskingPhase(room.currentIndex);
      } else {
        enterWelcomePhase();
      }
    };

    if (room.isDemo || !room.token) {
      proceed();
      return;
    }

    fetch(getApiBase() + '/api/interviews/public/' + encodeURIComponent(room.token) + '/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ acceptedAt: new Date().toISOString() })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        return { ok: r.ok, status: r.status, data: data };
      });
    }).then(function (res) {
      if (!res.ok || !res.data || res.data.ok === false) {
        stopMediaTracks();
        room.mode = 'error';
        room.errorCode = (res.data && res.data.code) || (res.status === 410 ? 'EXPIRED' : 'ERROR');
        room.contactEmail = (res.data && res.data.contactEmail) || 'jp@solaristaffing.com';
        room.errorTitle = room.errorCode === 'ATTEMPT_USED' ? 'Interview Attempt Already Used' : 'Interview Link Expired';
        room.errorMessage = (res.data && res.data.error) || 'This interview link has expired (1 attempt within 24 hours). Please contact jp@solaristaffing.com for consideration.';
        renderRoom();
        return;
      }
      if (res.data && res.data.attemptToken) {
        room.attemptToken = res.data.attemptToken;
      }
      proceed();
    }).catch(function () {
      if (startBtn) {
        startBtn.disabled = false;
        startBtn.textContent = '▶ Start Initial Interview (Uses 1 of 1 Attempt)';
      }
      showToast('Could not connect to interview server. Please check your connection and try again.');
    });
  }

  function renderRoom() {
    updateHeader();
    var root = document.getElementById('room-root');
    if (!root) return;
    if (room.mode === 'error') {
      root.innerHTML = renderErrorScreen();
    } else if (room.mode === 'completed') {
      root.innerHTML = renderCompletedScreen();
    } else if (room.mode === 'lobby') {
      root.innerHTML = renderLobbyScreen();
      if (room.stream) attachStreamToVideo('room-lobby-webcam');
    }
  }

  function bindEvents() {
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-room-action]') : null;
      if (!btn) return;
      var act = btn.getAttribute('data-room-action');
      if (act === 'retry-media') {
        startCameraAndMic();
      } else if (act === 'start-interview') {
        handleStartInterviewClick();
      } else if (act === 'skip-welcome') {
        enterAskingPhase(0);
      } else if (act === 'start-prep-now') {
        enterPrepPhase();
      } else if (act === 'start-recording-now') {
        enterRecordingPhase();
      } else if (act === 'finish-answer') {
        stopActiveRecording();
      } else if (act === 'retry-upload') {
        uploadCurrentResponseWithRetry(1);
      } else if (act === 'finish-outro') {
        room.outroVideoDone = true;
        if (room.fullUploadInFlight && !room.fullUploadDone) {
          btn.disabled = true;
          btn.textContent = 'Saving full recording…';
          showToast('Finishing full-length recording upload…');
        } else {
          finishInterviewConfirmed();
        }
      } else if (act === 'restart-demo') {
        room.currentIndex = 0;
        room.uploadedCount = 0;
        room.tabSwitchCount = 0;
        room.fullRecorder = null;
        room.fullRecordedChunks = [];
        room.fullRecordStartedMs = 0;
        room.fullBlob = null;
        room.fullDurationSec = 0;
        room.fullUploadDone = false;
        room.fullUploadInFlight = false;
        room.outroVideoDone = false;
        room.mode = 'lobby';
        renderRoom();
        startCameraAndMic();
      }
    });

    document.addEventListener('change', function (ev) {
      if (ev.target && ev.target.id === 'room-consent-cb') {
        room.consentChecked = Boolean(ev.target.checked);
        renderRoom();
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && room.mode === 'recording') {
        room.tabSwitchCount++;
        if (!room.isDemo && room.token) {
          fetch(getApiBase() + '/api/interviews/public/' + encodeURIComponent(room.token) + '/tab-switch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ at: new Date().toISOString(), questionIndex: room.currentIndex })
          }).catch(function () {});
        }
      }
    });
  }

  function loadInterviewSession() {
    var params = new URLSearchParams(global.location.search || '');
    var demoParam = params.get('demo');
    var tokenParam = (params.get('token') || '').trim();

    if (demoParam) {
      room.isDemo = true;
      room.demoLevel = String(demoParam).toLowerCase();
      var base = getApiBase();
      var fetchDemo = base
        ? fetch(base + '/api/interviews/public/demo?level=' + encodeURIComponent(room.demoLevel))
            .then(function (r) { return r.ok ? r.json() : null; })
            .catch(function () { return null; })
        : Promise.resolve(null);
      fetchDemo.then(function (cloudRes) {
        var cloudTpl = (cloudRes && cloudRes.ok && cloudRes.template) ? cloudRes.template : null;
        var built = buildDemoPayload(room.demoLevel, cloudTpl);
        room.session = built.session;
        room.template = built.template;
        room.questions = normalizeQuestions(room.template);
        room.currentIndex = 0;
        room.mode = 'lobby';
        renderRoom();
        startCameraAndMic();
      });
      return;
    }

    if (!tokenParam) {
      room.mode = 'error';
      room.errorTitle = 'Missing Interview Invitation Token';
      room.errorMessage = 'Please open the full private interview link sent to your email by Solari Staffing.';
      renderRoom();
      return;
    }

    room.token = tokenParam;
    fetch(getApiBase() + '/api/interviews/public/' + encodeURIComponent(tokenParam))
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (data) {
          return { status: r.status, ok: r.ok, data: data };
        });
      })
      .then(function (res) {
        if (!res.ok || !res.data || !res.data.ok) {
          room.mode = 'error';
          room.errorCode = (res.data && res.data.code) || (res.status === 410 ? 'EXPIRED' : 'NOT_FOUND');
          room.contactEmail = (res.data && res.data.contactEmail) || 'jp@solaristaffing.com';
          room.errorTitle = room.errorCode === 'ATTEMPT_USED'
            ? 'Interview Attempt Already Used'
            : (res.status === 410 ? 'Interview Link Expired' : 'Interview Link Unavailable');
          room.errorMessage = (res.data && res.data.error) || 'This interview link is valid for 1 attempt within 24 hours and has expired. Please contact jp@solaristaffing.com for consideration.';
          renderRoom();
          return;
        }
        room.session = res.data.session;
        room.template = res.data.template;
        room.questions = normalizeQuestions(room.template);
        room.currentIndex = Math.max(0, Number(room.session.currentQuestionIndex) || 0);
        if (room.session.status === 'completed' || room.session.status === 'scored' || room.currentIndex >= room.questions.length) {
          room.mode = 'completed';
          renderRoom();
          return;
        }
        room.mode = 'lobby';
        renderRoom();
        startCameraAndMic();
      })
      .catch(function () {
        room.mode = 'error';
        room.errorTitle = 'Unable to Connect';
        room.errorMessage = 'We could not load your interview session. Please check your internet connection and refresh the page.';
        renderRoom();
      });
  }

  function init() {
    bindEvents();
    loadInterviewSession();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
