(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var LOCAL_TPL_KEY = 'solari_ai_interview_templates_v1_' + (global.SOLARI_ENV || 'qa');
  var LP_BRIDGE_URL_KEY = 'solari_liveportrait_bridge_url_v1';
  var LP_AVATAR_ID_KEY = 'solari_liveportrait_avatar_id_v1';
  var DEFAULT_LP_BRIDGE_URL = 'http://127.0.0.1:8895';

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
    reviewSearch: '',
    reviewLevelFilter: 'all',
    reviewStatusFilter: 'all',
    reviewRecFilter: 'all',
    selectedReviewId: '',
    reviewDetailById: {},
    loadingReviewId: '',
    scoringSessionId: '',
    savingDecisionId: '',
    stitchingSessionId: '',
    stitchProgress: null,
    openAccordions: {},
    highlightSessionId: '',
    accessDenied: false,
    ready: false,
    lp: {
      bridgeUrl: DEFAULT_LP_BRIDGE_URL,
      online: false,
      checking: false,
      gpu: '',
      cuda: false,
      vramTotalMb: null,
      vramFreeMb: null,
      avatars: [],
      selectedAvatarId: '',
      uploadingAvatar: false,
      sadtalkerReady: false,
      voices: [
        { id: 'en-US-AvaMultilingualNeural', label: 'Ava — Warm Female US Recruiter (Recommended)' },
        { id: 'en-US-EmmaMultilingualNeural', label: 'Emma — Friendly Female US Recruiter' },
        { id: 'en-US-JennyNeural', label: 'Jenny — Clear Corporate Female US' },
        { id: 'en-US-AndrewMultilingualNeural', label: 'Andrew — Warm Male US Recruiter' },
        { id: 'en-US-BrianMultilingualNeural', label: 'Brian — Professional Male US Recruiter' }
      ],
      selectedVoiceId: 'en-US-AvaMultilingualNeural',
      expressionScale: 0.85,
      modalEngineMode: 'tts', // 'tts' (AI Voice + SadTalker) | 'video' (LivePortrait driving MP4)
      cropDriving: true,
      calmEyes: true,
      drivingMultiplier: 0.8,
      scale: 2.3,
      autoUploadR2: true,
      showSetupHelp: false,
      jobsById: {},
      slotJobId: {},
      autoUploadMetaByJob: {},
      uploadedJobIds: {},
      uploadingJobId: '',
      modalSlot: null,
      modalJobId: '',
      modalShowConcat: false,
      pollTimer: 0
    }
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
    studioState.lp.modalSlot = null;
  }

  /* ==================== LivePortrait Local GPU Bridge Integration ==================== */

  function lpGetBridgeBase() {
    var raw = String((studioState.lp && studioState.lp.bridgeUrl) || DEFAULT_LP_BRIDGE_URL).trim();
    return raw.replace(/\/+$/, '') || DEFAULT_LP_BRIDGE_URL;
  }

  function lpLoadSavedPrefs() {
    try {
      if (global.localStorage) {
        var savedUrl = global.localStorage.getItem(LP_BRIDGE_URL_KEY);
        if (savedUrl && /^https?:\/\//i.test(savedUrl)) studioState.lp.bridgeUrl = savedUrl.replace(/\/+$/, '');
        var savedAid = global.localStorage.getItem(LP_AVATAR_ID_KEY);
        if (savedAid) studioState.lp.selectedAvatarId = savedAid;
      }
    } catch (e) {}
  }

  function lpSavePrefs() {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(LP_BRIDGE_URL_KEY, lpGetBridgeBase());
        if (studioState.lp.selectedAvatarId) {
          global.localStorage.setItem(LP_AVATAR_ID_KEY, studioState.lp.selectedAvatarId);
        }
      }
    } catch (e) {}
  }

  function lpGetSelectedAvatar() {
    var list = studioState.lp.avatars || [];
    if (!list.length) return null;
    var found = list.find(function (a) { return a && a.id === studioState.lp.selectedAvatarId; });
    if (found) return found;
    studioState.lp.selectedAvatarId = list[0].id;
    return list[0];
  }

  function isBlockedProdLocalBridge() {
    var env = String(global.SOLARI_ENV || '').toLowerCase();
    if (env !== 'prod') return false;
    var base = lpGetBridgeBase();
    return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(base);
  }

  function lpFetchJson(path, opts) {
    if (isBlockedProdLocalBridge()) {
      return Promise.resolve({
        ok: false,
        offline: true,
        error: 'Local GPU bridge (127.0.0.1) is disabled on Production CSP. Use QA or an HTTPS tunnel URL.'
      });
    }
    var url = lpGetBridgeBase() + path;
    return fetch(url, opts || {}).then(function (res) {
      return res.json().catch(function () { return { ok: false, detail: 'Invalid JSON response' }; }).then(function (data) {
        if (!res.ok) {
          return { ok: false, error: (data && (data.detail || data.error)) || ('HTTP ' + res.status) };
        }
        return data;
      });
    }).catch(function (err) {
      return { ok: false, offline: true, error: (err && err.message) || 'Bridge unreachable' };
    });
  }

  function lpCheckHealth(silent) {
    studioState.lp.checking = true;
    if (!silent && studioState.ready) renderStudio();
    return lpFetchJson('/health').then(function (res) {
      studioState.lp.checking = false;
      if (res && res.ok) {
        studioState.lp.online = true;
        studioState.lp.gpu = res.gpu || 'Local GPU';
        studioState.lp.cuda = Boolean(res.cuda);
        studioState.lp.vramTotalMb = res.vramTotalMb != null ? res.vramTotalMb : null;
        studioState.lp.vramFreeMb = res.vramFreeMb != null ? res.vramFreeMb : null;
        studioState.lp.sadtalkerReady = Boolean(res.sadtalkerReady);
        if (Array.isArray(res.voices) && res.voices.length) studioState.lp.voices = res.voices;
        studioState.lp.avatars = Array.isArray(res.avatars) ? res.avatars : [];
        if (studioState.lp.avatars.length && !studioState.lp.avatars.some(function (a) { return a.id === studioState.lp.selectedAvatarId; })) {
          var avaMatch = studioState.lp.avatars.find(function (a) { return a && String(a.name || '').toLowerCase().indexOf('solari_ai_recruiter_ava') !== -1; });
          studioState.lp.selectedAvatarId = (avaMatch || studioState.lp.avatars[0]).id;
          lpSavePrefs();
        }
        var hasActive = false;
        (res.recentJobs || []).forEach(function (j) {
          if (!j || !j.id) return;
          studioState.lp.jobsById[j.id] = j;
          if (j.slotKey && !studioState.lp.slotJobId[j.slotKey]) {
            studioState.lp.slotJobId[j.slotKey] = j.id;
          }
          if (j.status === 'queued' || j.status === 'running') hasActive = true;
        });
        if (hasActive) lpStartPolling();
        if (!silent) showToast('Connected to LivePortrait Engine (' + studioState.lp.gpu + ')');
      } else {
        studioState.lp.online = false;
        if (!silent) showToast('LivePortrait Bridge offline at ' + lpGetBridgeBase());
      }
      if (studioState.ready) {
        renderStudio();
        if (studioState.lp.modalSlot) renderLpModalContent();
      }
      return studioState.lp.online;
    });
  }

  function lpUploadMasterAvatar(file) {
    if (!file) return;
    if (!studioState.lp.online) {
      showToast('Start the local LivePortrait Bridge first to upload an avatar image.');
      return;
    }
    var fd = new FormData();
    fd.append('file', file, file.name || 'avatar.png');
    studioState.lp.uploadingAvatar = true;
    renderStudio();
    if (studioState.lp.modalSlot) renderLpModalContent();
    lpFetchJson('/api/avatars/upload', { method: 'POST', body: fd }).then(function (res) {
      studioState.lp.uploadingAvatar = false;
      if (res && res.ok && res.avatar) {
        studioState.lp.avatars = Array.isArray(res.avatars) ? res.avatars : studioState.lp.avatars;
        studioState.lp.selectedAvatarId = res.avatar.id;
        lpSavePrefs();
        showToast('Loaded Master Avatar: ' + res.avatar.name + (res.avatar.width ? (' (' + res.avatar.width + '×' + res.avatar.height + ')') : ''));
      } else {
        showToast('Avatar upload failed: ' + ((res && res.error) || 'Unknown error'));
      }
      renderStudio();
      if (studioState.lp.modalSlot) renderLpModalContent();
    });
  }

  function lpStartPolling() {
    if (studioState.lp.pollTimer) return;
    studioState.lp.pollTimer = global.setInterval(function () {
      lpPollJobsOnce();
    }, 2200);
  }

  function lpStopPolling() {
    if (studioState.lp.pollTimer) {
      global.clearInterval(studioState.lp.pollTimer);
      studioState.lp.pollTimer = 0;
    }
  }

  function envCloudName() {
    return global.SOLARI_ENV === 'prod' ? 'Production' : 'QA';
  }

  function lpUploadJobToSlot(jobId, slotMeta) {
    var job = studioState.lp.jobsById[jobId];
    if (!job || job.status !== 'completed' || !job.outputUrl) return Promise.resolve(false);
    var meta = slotMeta || studioState.lp.autoUploadMetaByJob[jobId];
    if (!meta) return Promise.resolve(false);
    if (studioState.lp.uploadingJobId === jobId) return Promise.resolve(false);

    studioState.lp.uploadingJobId = jobId;
    renderStudio();
    if (studioState.lp.modalSlot) renderLpModalContent();

    var mp4Url = lpGetBridgeBase() + job.outputUrl;
    var fname = meta.filename || job.targetFilename || 'avatar_clip.mp4';
    return fetch(mp4Url).then(function (r) {
      if (!r.ok) throw new Error('Could not download rendered MP4 from local bridge (HTTP ' + r.status + ')');
      return r.blob();
    }).then(function (blob) {
      var fileObj;
      try {
        fileObj = new File([blob], fname, { type: 'video/mp4' });
      } catch (e) {
        fileObj = blob;
        fileObj.name = fname;
      }
      var tpl = (studioState.templates || []).find(function (t) { return t && t.level === meta.level; }) || getActiveTemplate();
      if (Solari.Store && Solari.Store.isCloudSyncEnabled && Solari.Store.isCloudSyncEnabled() && Solari.Store.uploadAiInterviewAsset) {
        return Solari.Store.uploadAiInterviewAsset(fileObj, {
          slotKey: meta.slotKey,
          level: meta.kind === 'shared' ? 'shared' : (tpl ? tpl.level : meta.level),
          filename: fname
        }).then(function (res) {
          if (!res || !res.ok || !res.url) {
            throw new Error((res && res.error) || 'R2 upload failed');
          }
          if (meta.kind === 'shared') setSharedClipUrlAllTracks(meta.sharedKey, res.url);
          else if (tpl && tpl.questions && tpl.questions[meta.qIdx]) tpl.questions[meta.qIdx].avatarVideoUrl = res.url;
          studioState.previewSlots[meta.slotKey] = true;
          saveLocalTemplates(studioState.templates);
          studioState.lp.uploadedJobIds[jobId] = res.url;

          if (Solari.Store.saveAiInterviewTemplate) {
            var targets = meta.kind === 'shared' ? (studioState.templates || []) : (tpl ? [tpl] : []);
            return Promise.all(targets.map(function (tItem) {
              tItem.updatedAt = new Date().toISOString();
              return Solari.Store.saveAiInterviewTemplate(tItem.id, tItem);
            })).then(function () {
              showToast('Uploaded & saved AI Avatar clip (' + fname + ') to ' + envCloudName() + ' R2 + Cloud!');
              return true;
            });
          }
          showToast('Uploaded AI Avatar clip (' + fname + ') to ' + envCloudName() + ' R2!');
          return true;
        });
      } else {
        var objUrl = URL.createObjectURL(blob);
        if (meta.kind === 'shared') setSharedClipUrlAllTracks(meta.sharedKey, objUrl);
        else if (tpl && tpl.questions && tpl.questions[meta.qIdx]) tpl.questions[meta.qIdx].avatarVideoUrl = objUrl;
        studioState.previewSlots[meta.slotKey] = true;
        studioState.lp.uploadedJobIds[jobId] = objUrl;
        showToast('Attached local preview for ' + fname + ' (sign in on QA hosted domain to persist to R2).');
        return true;
      }
    }).catch(function (err) {
      showToast('Upload to slot failed: ' + ((err && err.message) || err));
      return false;
    }).finally(function () {
      studioState.lp.uploadingJobId = '';
      renderStudio();
      if (studioState.lp.modalSlot) renderLpModalContent();
    });
  }

  function lpPollJobsOnce() {
    if (!studioState.lp.online) {
      lpStopPolling();
      return;
    }
    lpFetchJson('/api/jobs').then(function (res) {
      if (!res || !res.ok) return;
      var anyActive = false;
      var justCompleted = [];
      (res.jobs || []).forEach(function (j) {
        if (!j || !j.id) return;
        var prev = studioState.lp.jobsById[j.id];
        studioState.lp.jobsById[j.id] = j;
        if (j.slotKey) studioState.lp.slotJobId[j.slotKey] = j.id;
        if (j.status === 'queued' || j.status === 'running') {
          anyActive = true;
        } else if (j.status === 'completed' && (!prev || prev.status !== 'completed')) {
          justCompleted.push(j);
        } else if (j.status === 'failed' && (!prev || prev.status !== 'failed')) {
          showToast('LivePortrait job failed for ' + (j.targetFilename || j.id) + ': ' + (j.error || 'Unknown error'));
        }
      });
      if (!anyActive) lpStopPolling();
      renderStudio();
      if (studioState.lp.modalSlot) renderLpModalContent();

      justCompleted.forEach(function (j) {
        var meta = studioState.lp.autoUploadMetaByJob[j.id];
        if (meta && meta.autoUpload && !studioState.lp.uploadedJobIds[j.id]) {
          lpUploadJobToSlot(j.id, meta);
        } else {
          showToast('LivePortrait finished rendering ' + (j.targetFilename || j.id) + '!');
        }
      });
    });
  }

  function lpSubmitJob(opts) {
    var av = lpGetSelectedAvatar();
    if (!av && !opts.avatarFile) {
      showToast('Select or upload a Master Avatar image first.');
      return Promise.resolve(null);
    }
    var fd = new FormData();
    fd.append('slot_key', opts.slotKey || '');
    fd.append('target_filename', opts.filename || 'avatar_clip.mp4');
    if (opts.avatarFile) {
      fd.append('avatar_file', opts.avatarFile, opts.avatarFile.name || 'avatar.png');
    } else if (av) {
      fd.append('avatar_id', av.id);
    }
    if (opts.drivingFile) {
      fd.append('driving_file', opts.drivingFile, opts.drivingFile.name || 'driving.mp4');
    } else if (opts.drivingUrl) {
      fd.append('driving_url', opts.drivingUrl);
    }
    fd.append('crop_driving', opts.cropDriving ? 'true' : 'false');
    fd.append('driving_multiplier', String(opts.drivingMultiplier != null ? opts.drivingMultiplier : 0.8));
    fd.append('scale', String(opts.scale != null ? opts.scale : 2.3));
    fd.append('eye_motion_scale', String(opts.eyeMotionScale != null ? opts.eyeMotionScale : 0.25));
    fd.append('keep_audio', opts.keepAudio === false ? 'false' : 'true');
    fd.append('normalize_lip', opts.normalizeLip ? 'true' : 'false');

    return lpFetchJson('/api/jobs/generate', { method: 'POST', body: fd }).then(function (res) {
      if (!res || !res.ok || !res.job) {
        showToast('Could not start LivePortrait job: ' + ((res && res.error) || 'Bridge error'));
        return null;
      }
      var job = res.job;
      studioState.lp.jobsById[job.id] = job;
      if (opts.slotKey) studioState.lp.slotJobId[opts.slotKey] = job.id;
      studioState.lp.autoUploadMetaByJob[job.id] = {
        kind: opts.kind,
        sharedKey: opts.sharedKey || '',
        qIdx: opts.qIdx,
        level: opts.level,
        slotKey: opts.slotKey,
        filename: opts.filename,
        autoUpload: Boolean(opts.autoUpload)
      };
      if (studioState.lp.modalSlot && studioState.lp.modalSlot.slotKey === opts.slotKey) {
        studioState.lp.modalJobId = job.id;
        studioState.lp.modalShowConcat = false;
      }
      lpStartPolling();
      renderStudio();
      if (studioState.lp.modalSlot) renderLpModalContent();
      return job;
    });
  }

  function lpSubmitTtsJob(opts) {
    var av = lpGetSelectedAvatar();
    if (!av && !opts.avatarFile) {
      showToast('Select or upload a Master Avatar image first.');
      return Promise.resolve(null);
    }
    var fd = new FormData();
    fd.append('slot_key', opts.slotKey || '');
    fd.append('target_filename', opts.filename || 'avatar_clip.mp4');
    if (opts.avatarFile) {
      fd.append('avatar_file', opts.avatarFile, opts.avatarFile.name || 'avatar.png');
    } else if (av) {
      fd.append('avatar_id', av.id);
    }
    fd.append('script_text', String(opts.scriptText || '').trim());
    fd.append('voice_id', opts.voiceId || studioState.lp.selectedVoiceId || 'en-US-AvaMultilingualNeural');
    fd.append('expression_scale', String(opts.expressionScale != null ? opts.expressionScale : 0.85));
    fd.append('silent_loop', opts.silentLoop ? 'true' : 'false');
    fd.append('loop_seconds', String(opts.loopSeconds || 8));

    return lpFetchJson('/api/jobs/generate-tts', { method: 'POST', body: fd }).then(function (res) {
      if (!res || !res.ok || !res.job) {
        showToast('Could not start AI Voice + Avatar job: ' + ((res && res.error) || 'Bridge error'));
        return null;
      }
      var job = res.job;
      studioState.lp.jobsById[job.id] = job;
      if (opts.slotKey) studioState.lp.slotJobId[opts.slotKey] = job.id;
      studioState.lp.autoUploadMetaByJob[job.id] = {
        kind: opts.kind,
        sharedKey: opts.sharedKey || '',
        qIdx: opts.qIdx,
        level: opts.level,
        slotKey: opts.slotKey,
        filename: opts.filename,
        autoUpload: Boolean(opts.autoUpload)
      };
      if (studioState.lp.modalSlot && studioState.lp.modalSlot.slotKey === opts.slotKey) {
        studioState.lp.modalJobId = job.id;
        studioState.lp.modalShowConcat = false;
      }
      lpStartPolling();
      renderStudio();
      if (studioState.lp.modalSlot) renderLpModalContent();
      return job;
    });
  }

  function lpQueueBatchTtsForActiveTrack() {
    if (!studioState.lp.online) {
      showToast('Start the local GPU Bridge first.');
      return;
    }
    if (!studioState.lp.sadtalkerReady) {
      showToast('Restart the local GPU Bridge to enable AI Voice + Lip-Sync (SadTalker).');
      return;
    }
    var av = lpGetSelectedAvatar();
    if (!av) {
      showToast('Select or upload a Master Avatar image first.');
      return;
    }
    syncDraftInputsToActiveTemplate();
    var tpl = getActiveTemplate();
    if (!tpl) return;

    var sharedDefs = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.SHARED_CLIPS) || [];
    var items = [];
    sharedDefs.forEach(function (sc) {
      items.push({
        kind: 'shared',
        sharedKey: sc.key,
        qIdx: -1,
        level: 'shared',
        slotKey: 'shared_' + sc.key,
        filename: sc.filename,
        scriptText: sc.spokenScript || '',
        silentLoop: sc.key === 'listening_loop',
        loopSeconds: 8
      });
    });
    (tpl.questions || []).forEach(function (q, idx) {
      if (q && q.questionText) {
        items.push({
          kind: 'question',
          sharedKey: '',
          qIdx: idx,
          level: tpl.level,
          slotKey: tpl.level + '_' + q.id,
          filename: q.filename || (q.id + '.mp4'),
          scriptText: q.questionText,
          silentLoop: false
        });
      }
    });

    var voiceObj = (studioState.lp.voices || []).find(function (v) { return v.id === studioState.lp.selectedVoiceId; });
    var voiceLabel = voiceObj ? voiceObj.label : studioState.lp.selectedVoiceId;
    if (!global.confirm('Generate all ' + items.length + ' clips for "' + tpl.title + '" (6 Shared + ' + (tpl.questions || []).length + ' Questions) using:\n\n• Avatar: ' + av.name + '\n• Voice: ' + voiceLabel + '\n\nEach clip will render in 720p HD on your RTX GPU and auto-upload straight to ' + envCloudName() + ' R2 + Cloud!')) {
      return;
    }

    showToast('Queued ' + items.length + ' AI Recruiter clips on your RTX GPU…');
    items.reduce(function (p, item) {
      return p.then(function () {
        return lpSubmitTtsJob({
          kind: item.kind,
          sharedKey: item.sharedKey,
          qIdx: item.qIdx,
          level: item.level,
          slotKey: item.slotKey,
          filename: item.filename,
          scriptText: item.scriptText,
          voiceId: studioState.lp.selectedVoiceId,
          expressionScale: studioState.lp.expressionScale,
          silentLoop: item.silentLoop,
          loopSeconds: item.loopSeconds || 8,
          autoUpload: true
        });
      });
    }, Promise.resolve());
  }

  function lpQueueBatchSwapForActiveTrack() {
    if (!studioState.lp.online) {
      showToast('Start the local LivePortrait GPU Bridge first.');
      return;
    }
    var av = lpGetSelectedAvatar();
    if (!av) {
      showToast('Upload or select a Master Avatar image first.');
      return;
    }
    syncDraftInputsToActiveTemplate();
    var tpl = getActiveTemplate();
    if (!tpl) return;

    var sharedDefs = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.SHARED_CLIPS) || [];
    var items = [];
    sharedDefs.forEach(function (sc) {
      var u = getSharedClipUrl(tpl, sc.key);
      if (u && u.indexOf('/api/interviews/assets/') !== -1) {
        items.push({
          kind: 'shared',
          sharedKey: sc.key,
          qIdx: -1,
          level: 'shared',
          slotKey: 'shared_' + sc.key,
          filename: sc.filename,
          drivingUrl: u,
          keepAudio: sc.key !== 'listening_loop'
        });
      }
    });
    (tpl.questions || []).forEach(function (q, idx) {
      if (q && q.avatarVideoUrl && q.avatarVideoUrl.indexOf('/api/interviews/assets/') !== -1) {
        items.push({
          kind: 'question',
          sharedKey: '',
          qIdx: idx,
          level: tpl.level,
          slotKey: tpl.level + '_' + q.id,
          filename: q.filename || (q.id + '.mp4'),
          drivingUrl: q.avatarVideoUrl,
          keepAudio: true
        });
      }
    });

    if (!items.length) {
      showToast('No uploaded R2 clips found on this track yet. Use 🎭 LivePortrait on individual clips to generate from local MP4s.');
      return;
    }
    if (!global.confirm('Queue LivePortrait avatar swap on ' + items.length + ' existing clip(s) using "' + av.name + '"?\n\nClips will render one-by-one on your local RTX GPU and automatically upload to ' + envCloudName() + ' R2 + save to Cloud.')) {
      return;
    }

    showToast('Queuing ' + items.length + ' LivePortrait avatar swap job(s) on your RTX GPU…');
    items.reduce(function (p, item) {
      return p.then(function () {
        return lpSubmitJob({
          kind: item.kind,
          sharedKey: item.sharedKey,
          qIdx: item.qIdx,
          level: item.level,
          slotKey: item.slotKey,
          filename: item.filename,
          drivingUrl: item.drivingUrl,
          cropDriving: studioState.lp.cropDriving,
          drivingMultiplier: item.sharedKey === 'listening_loop' ? 0.55 : studioState.lp.drivingMultiplier,
          scale: studioState.lp.scale,
          eyeMotionScale: studioState.lp.calmEyes ? (item.sharedKey === 'listening_loop' ? 0.15 : 0.25) : 1.0,
          keepAudio: item.keepAudio,
          autoUpload: true
        });
      });
    }, Promise.resolve());
  }

  function openLpSlotModal(slotMeta) {
    syncDraftInputsToActiveTemplate();
    studioState.lp.modalSlot = slotMeta;
    studioState.lp.modalJobId = studioState.lp.slotJobId[slotMeta.slotKey] || '';
    studioState.lp.modalShowConcat = false;
    studioState.lp.modalEngineMode = studioState.lp.sadtalkerReady ? 'tts' : 'video';
    openStudioModal('🎙️ AI Avatar Generator — ' + (slotMeta.label || slotMeta.filename), '');
    renderLpModalContent();
    if (!studioState.lp.online && !studioState.lp.checking) {
      lpCheckHealth(true);
    }
  }

  function renderLpModalContent() {
    var bEl = document.getElementById('studio-modal-body');
    var slot = studioState.lp.modalSlot;
    if (!bEl || !slot) return;

    var lp = studioState.lp;
    var av = lpGetSelectedAvatar();
    var job = lp.modalJobId ? lp.jobsById[lp.modalJobId] : null;
    var isRunning = Boolean(job && (job.status === 'queued' || job.status === 'running'));
    var isDone = Boolean(job && job.status === 'completed' && job.outputUrl);
    var isUploaded = Boolean(job && lp.uploadedJobIds[job.id]);
    var isUploadingToR2 = Boolean(job && lp.uploadingJobId === job.id);
    var hasExistingR2 = Boolean(slot.existingUrl && slot.existingUrl.indexOf('/api/interviews/assets/') !== -1);
    var isListeningSlot = slot.sharedKey === 'listening_loop';
    var defaultKeepAudio = !isListeningSlot;
    var defaultMult = isListeningSlot ? 0.55 : lp.drivingMultiplier;

    if (!lp.online) {
      bEl.innerHTML = '' +
        '<div class="lp-offline-box">' +
          '<div style="font-weight:800; font-size:14px; margin-bottom:6px;">Local LivePortrait GPU Engine Not Connected</div>' +
          '<p style="margin:0 0 10px; font-size:12.5px; line-height:1.5;">Run the local GPU bridge on your workstation so QA Studio can render avatar clips directly on your RTX GPU:</p>' +
          '<div class="lp-cmd-row">' +
            '<code>powershell -ExecutionPolicy Bypass -File "D:\\Projects\\ai-tools\\LivePortrait\\start_bridge.ps1"</code>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="lp-copy-cmd">📋 Copy</button>' +
          '</div>' +
          '<div style="display:flex; gap:8px; margin-top:12px; align-items:center; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="lp-check-health">' + (lp.checking ? '⏳ Checking…' : '↻ Re-check Connection') + '</button>' +
            '<span class="muted" style="font-size:11.5px;">Endpoint: <code>' + esc(lpGetBridgeBase()) + '</code></span>' +
          '</div>' +
        '</div>';
      return;
    }

    var avatarOptionsHtml = (lp.avatars || []).map(function (a) {
      var dim = (a.width && a.height) ? (' (' + a.width + '×' + a.height + ')') : '';
      return '<option value="' + esc(a.id) + '"' + (av && av.id === a.id ? ' selected' : '') + '>' + esc(a.name + dim) + '</option>';
    }).join('');
    var voiceOptionsHtml = (lp.voices || []).map(function (v) {
      return '<option value="' + esc(v.id) + '"' + (lp.selectedVoiceId === v.id ? ' selected' : '') + '>' + esc(v.label) + '</option>';
    }).join('');
    var isTtsMode = lp.modalEngineMode !== 'video';

    var videoPreviewHtml = '';
    if (isDone) {
      var previewSrc = lpGetBridgeBase() + (lp.modalShowConcat && job.concatUrl ? job.concatUrl : job.outputUrl);
      videoPreviewHtml = '' +
        '<div class="lp-result-box">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">' +
            '<div>' +
              '<strong style="font-size:13px; color:#065f46;">✓ Rendered Successfully</strong>' +
              '<div class="muted" style="font-size:11.5px;">' +
                esc((job.width || '?') + '×' + (job.height || '?')) + ' · ' + esc(job.durationSec || '?') + 's · ' +
                esc(Math.max(0.01, (Number(job.sizeBytes || 0) / (1024 * 1024))).toFixed(2)) + ' MB · ' +
                (job.hasAudio ? '🔊 Audio preserved' : '🔇 Silent clip') +
              '</div>' +
            '</div>' +
            '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
              (job.concatUrl ? '<button type="button" class="btn btn-ghost btn-xs" data-action="lp-toggle-concat">' + (lp.modalShowConcat ? 'Show Avatar Only' : 'Show Side-by-Side') + '</button>' : '') +
              '<button type="button" class="btn btn-emerald btn-xs" data-action="lp-upload-job" data-job-id="' + esc(job.id) + '"' + (isUploadingToR2 ? ' disabled' : '') + '>' +
                (isUploadingToR2 ? ('⏳ Uploading to ' + envCloudName() + ' R2…') : (isUploaded ? ('✓ Saved to ' + envCloudName() + ' R2 (Re-upload)') : ('☁️ Upload to ' + envCloudName() + ' R2 & Save Slot'))) +
              '</button>' +
            '</div>' +
          '</div>' +
          '<video class="lp-modal-video" controls preload="metadata" src="' + esc(previewSrc) + '"></video>' +
        '</div>';
    }

    var progressHtml = '';
    if (job && (isRunning || job.status === 'failed' || job.status === 'cancelled')) {
      var lastLogs = Array.isArray(job.logs) ? job.logs.slice(-4).join('\n') : '';
      progressHtml = '' +
        '<div class="lp-progress-box' + (job.status === 'failed' ? ' is-err' : '') + '">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">' +
            '<strong style="font-size:12.5px;">' + esc(job.phase || job.status) + '</strong>' +
            '<div style="display:flex; align-items:center; gap:8px;">' +
              '<span class="tabular" style="font-size:12px; font-weight:700;">' + esc(job.progressPct || 0) + '%</span>' +
              (isRunning ? '<button type="button" class="btn btn-ghost btn-xs" data-action="lp-cancel-job" data-job-id="' + esc(job.id) + '">Cancel</button>' : '') +
            '</div>' +
          '</div>' +
          '<div class="lp-progress-track"><div class="lp-progress-fill" style="width:' + esc(job.progressPct || 0) + '%;"></div></div>' +
          (job.error ? '<div style="color:#b91c1c; font-size:12px; margin-top:6px;">' + esc(job.error) + '</div>' : '') +
          (lastLogs ? '<pre class="lp-log-tail">' + esc(lastLogs) + '</pre>' : '') +
        '</div>';
    }

    bEl.innerHTML = '' +
      '<form id="form-lp-generate" style="display:flex; flex-direction:column; gap:12px;">' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-xs ' + (isTtsMode ? 'btn-primary' : 'btn-secondary') + '" data-action="lp-modal-mode" data-mode="tts">🎙️ Generic AI Voice + Lip-Sync (Recommended · No Video Needed)</button>' +
          '<button type="button" class="btn btn-xs ' + (!isTtsMode ? 'btn-primary' : 'btn-secondary') + '" data-action="lp-modal-mode" data-mode="video">🎬 Driving Video Swap (LivePortrait)</button>' +
        '</div>' +

        '<div class="lp-modal-avatar-row">' +
          '<div class="lp-avatar-thumb-wrap">' +
            (av ? '<img src="' + esc(lpGetBridgeBase() + av.imageUrl) + '" alt="Avatar" class="lp-avatar-thumb" />' : '<div class="lp-avatar-thumb is-empty">No Image</div>') +
          '</div>' +
          '<div style="flex:1 1 220px; display:flex; flex-direction:column; gap:6px;">' +
            '<label class="form-label" style="margin:0;">1. AI Interviewer Portrait</label>' +
            '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
              '<select id="lp-modal-avatar-select" class="select" style="flex:1 1 180px; font-size:12px; padding:5px 8px;">' + (avatarOptionsHtml || '<option value="">No avatar uploaded yet</option>') + '</select>' +
              '<label class="btn btn-secondary btn-xs" style="cursor:pointer; margin:0;">' +
                (lp.uploadingAvatar ? '⏳ Uploading…' : '⬆ New Portrait') +
                '<input type="file" accept="image/png,image/jpeg,image/webp" class="lp-avatar-file-input" hidden' + (lp.uploadingAvatar ? ' disabled' : '') + ' />' +
              '</label>' +
            '</div>' +
            '<span class="muted" style="font-size:11px;">Using <code>solari_ai_recruiter_ava.png</code> (16:9 studio portrait, no glasses, clean lip-sync &amp; calm eyes).</span>' +
          '</div>' +
        '</div>' +

        (isTtsMode
          ? '<div class="lp-driving-box">' +
              '<label class="form-label" style="margin:0 0 4px;">2. Generic AI Recruiter Voice &amp; Script (' + esc(slot.filename) + ')</label>' +
              (isListeningSlot
                ? '<div style="padding:8px 10px; border-radius:7px; background:#eff6ff; border:1px solid #bfdbfe; font-size:12px; color:#1e3a8a;">' +
                    '<strong>Silent Listening Loop:</strong> Generates an 8-second gentle, silent blinking loop in 720p HD with zero mouth movement and zero eye-bobbing.' +
                  '</div>'
                : '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:6px;">' +
                    '<select id="lp-modal-voice-select" class="select" style="flex:1 1 260px; font-size:12px; padding:5px 8px;">' + voiceOptionsHtml + '</select>' +
                  '</div>' +
                  '<textarea id="lp-tts-script-input" class="textarea" rows="3" style="font-size:12.5px;" placeholder="Enter the exact words the AI recruiter will speak...">' + esc(slot.script || '') + '</textarea>') +
            '</div>' +
            '<div class="lp-opts-grid">' +
              '<label class="lp-check-item"><input type="checkbox" id="lp-opt-auto-upload"' + (lp.autoUploadR2 ? ' checked' : '') + ' /> <span>Auto-upload 720p MP4 to ' + envCloudName() + ' R2 &amp; Save</span></label>' +
              '<label style="display:flex; align-items:center; gap:6px; font-size:12px;"><span>Expression strength:</span><input type="number" id="lp-opt-exp-scale" class="input tabular" min="0.4" max="1.2" step="0.05" value="' + esc(isListeningSlot ? 0.5 : lp.expressionScale) + '" style="width:68px; padding:3px 6px; font-size:12px;" /></label>' +
            '</div>'
          : (slot.script ? '<div class="studio-script-box"><strong>Script for <code>' + esc(slot.filename) + '</code>:</strong> ' + esc(slot.script) + '</div>' : '') +
            '<div class="lp-driving-box">' +
              '<label class="form-label" style="margin:0 0 6px;">2. Driving Talking-Head Video (.mp4)</label>' +
              (hasExistingR2
                ? '<label class="lp-radio-row"><input type="radio" name="lp_driving_mode" value="existing" checked /> <span>Use currently attached QA clip (<code>' + esc(slot.filename) + '</code> from R2) as driving video</span></label>'
                : '') +
              '<label class="lp-radio-row">' +
                '<input type="radio" name="lp_driving_mode" value="file"' + (!hasExistingR2 ? ' checked' : '') + ' /> ' +
                '<span>Upload a local driving <code>.mp4</code> file:</span>' +
              '</label>' +
              '<input type="file" id="lp-modal-driving-file" accept="video/mp4,video/quicktime,video/webm" class="input" style="font-size:12px; padding:5px 8px; margin-top:4px;" />' +
            '</div>' +
            '<div class="lp-opts-grid">' +
              '<label class="lp-check-item"><input type="checkbox" id="lp-opt-calm-eyes"' + (lp.calmEyes ? ' checked' : '') + ' /> <span>👁️ Calm Eyes (prevent eye-roll)</span></label>' +
              '<label class="lp-check-item"><input type="checkbox" id="lp-opt-crop-driving"' + (lp.cropDriving ? ' checked' : '') + ' /> <span>Auto-crop driving video</span></label>' +
              '<label class="lp-check-item"><input type="checkbox" id="lp-opt-keep-audio"' + (defaultKeepAudio ? ' checked' : '') + ' /> <span>Preserve driving audio</span></label>' +
              '<label class="lp-check-item"><input type="checkbox" id="lp-opt-auto-upload"' + (lp.autoUploadR2 ? ' checked' : '') + ' /> <span>Auto-upload to ' + envCloudName() + ' R2 &amp; Save</span></label>' +
              '<label style="display:flex; align-items:center; gap:6px; font-size:12px;"><span>Motion strength:</span><input type="number" id="lp-opt-mult" class="input tabular" min="0.3" max="1.6" step="0.05" value="' + esc(defaultMult) + '" style="width:68px; padding:3px 6px; font-size:12px;" /></label>' +
              '<label style="display:flex; align-items:center; gap:6px; font-size:12px;"><span>Crop scale:</span><input type="number" id="lp-opt-scale" class="input tabular" min="1.8" max="3.0" step="0.05" value="' + esc(lp.scale) + '" style="width:68px; padding:3px 6px; font-size:12px;" /></label>' +
            '</div>') +

        progressHtml +
        videoPreviewHtml +

        '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-top:2px;">' +
          '<span class="muted" style="font-size:11.5px;">🟢 ' + esc(lp.gpu || 'Local RTX GPU') + (isTtsMode ? ' · 720p HD SadTalker + GFPGAN · $0/min' : ' · LivePortrait driving swap') + '</span>' +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="btn btn-secondary btn-sm" id="btn-studio-inv-cancel">Close</button>' +
            '<button type="submit" class="btn btn-primary btn-sm"' + (isRunning ? ' disabled' : '') + '>' +
              (isRunning ? '⏳ Rendering on GPU…' : (isTtsMode ? '✨ Generate AI Recruiter Clip' : '🚀 Generate Avatar Swap')) +
            '</button>' +
          '</div>' +
        '</div>' +
      '</form>';
  }

  function renderLivePortraitEngineCard(tpl) {
    var lp = studioState.lp;
    var av = lpGetSelectedAvatar();
    var allJobs = Object.keys(lp.jobsById || {}).map(function (k) { return lp.jobsById[k]; }).filter(Boolean);
    var runningJob = allJobs.find(function (j) { return j.status === 'running'; }) || null;
    var queuedCount = allJobs.filter(function (j) { return j.status === 'queued'; }).length;

    var avatarOptions = (lp.avatars || []).map(function (a) {
      var dim = (a.width && a.height) ? (' (' + a.width + '×' + a.height + ')') : '';
      return '<option value="' + esc(a.id) + '"' + (av && av.id === a.id ? ' selected' : '') + '>' + esc(a.name + dim) + '</option>';
    }).join('');
    var voiceOptions = (lp.voices || []).map(function (v) {
      return '<option value="' + esc(v.id) + '"' + (lp.selectedVoiceId === v.id ? ' selected' : '') + '>' + esc(v.label) + '</option>';
    }).join('');

    var activeJobBanner = '';
    if (runningJob || queuedCount > 0) {
      var pct = runningJob ? (runningJob.progressPct || 0) : 0;
      var lbl = runningJob ? ('Rendering ' + (runningJob.targetFilename || runningJob.id) + ': ' + (runningJob.phase || 'Running')) : (queuedCount + ' job(s) queued…');
      activeJobBanner = '' +
        '<div class="lp-active-banner">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px; flex-wrap:wrap;">' +
            '<span style="font-size:12px; font-weight:700;">⚡ ' + esc(lbl) + (queuedCount > 0 ? (' · +' + queuedCount + ' queued') : '') + '</span>' +
            '<span class="tabular" style="font-size:12px; font-weight:800;">' + esc(pct) + '%</span>' +
          '</div>' +
          '<div class="lp-progress-track"><div class="lp-progress-fill" style="width:' + esc(pct) + '%;"></div></div>' +
        '</div>';
    }

    return '' +
      '<div class="card lp-engine-card">' +
        '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">' +
          '<div>' +
            '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
              '<h2 class="card-title" style="margin:0;">🎙️ AI Recruiter Avatar Engine (Local RTX GPU · $0/min)</h2>' +
              (lp.online
                ? '<span class="status-pill status-in" style="font-size:10.5px;">🟢 Connected · ' + esc(lp.gpu || 'CUDA GPU') + (lp.sadtalkerReady ? ' · Neural Voice + HD Lip-Sync Ready' : '') + '</span>'
                : '<span class="status-pill status-out" style="font-size:10.5px;">⚪ Local Engine Offline</span>') +
            '</div>' +
            '<p style="font-size:12px; color:var(--text-muted); margin:3px 0 0;">Generate matched <strong>generic AI voice + 720p photorealistic lip-synced clips</strong> straight from your scripts (no driving video, zero eye-bobbing) and auto-upload straight into ' + envCloudName() + ' R2.</p>' +
          '</div>' +
          '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
            '<button type="button" class="btn btn-secondary btn-xs" data-action="lp-check-health">' + (lp.checking ? '⏳ Checking…' : '↻ Check GPU Bridge') + '</button>' +
            (lp.online
              ? '<button type="button" class="btn btn-primary btn-xs" data-action="lp-batch-tts"' + ((runningJob || queuedCount > 0) ? ' disabled' : '') + '>✨ Generate All Track Clips (AI Voice)</button>'
              : '<button type="button" class="btn btn-ghost btn-xs" data-action="lp-toggle-help">' + (lp.showSetupHelp ? 'Hide Setup' : 'How to Start Bridge') + '</button>') +
          '</div>' +
        '</div>' +

        (lp.online
          ? '<div class="lp-master-bar">' +
              '<div class="lp-avatar-thumb-wrap is-sm">' +
                (av ? '<img src="' + esc(lpGetBridgeBase() + av.imageUrl) + '" alt="Master Avatar" class="lp-avatar-thumb" />' : '<div class="lp-avatar-thumb is-empty">None</div>') +
              '</div>' +
              '<div style="flex:1 1 260px; min-width:0;">' +
                '<div style="font-size:11px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:4px;">AI Recruiter Portrait &amp; Neural Voice</div>' +
                '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
                  '<select id="lp-master-avatar-select" class="select" style="width:auto; min-width:200px; max-width:280px; font-size:12px; padding:4px 8px;">' + (avatarOptions || '<option value="">Upload a portrait…</option>') + '</select>' +
                  '<select id="lp-master-voice-select" class="select" style="width:auto; min-width:240px; max-width:340px; font-size:12px; padding:4px 8px;">' + voiceOptions + '</select>' +
                  '<label class="btn btn-secondary btn-xs" style="cursor:pointer; margin:0;">' +
                    (lp.uploadingAvatar ? '⏳ Uploading…' : '⬆ Upload Portrait') +
                    '<input type="file" accept="image/png,image/jpeg,image/webp" class="lp-avatar-file-input" hidden' + (lp.uploadingAvatar ? ' disabled' : '') + ' />' +
                  '</label>' +
                '</div>' +
              '</div>' +
            '</div>'
          : (lp.showSetupHelp
              ? '<div class="lp-offline-box" style="margin-top:10px;">' +
                  '<div style="font-size:12px; margin-bottom:6px;">Start the local LivePortrait GPU Bridge in PowerShell, then click <strong>↻ Check GPU Bridge</strong>:</div>' +
                  '<div class="lp-cmd-row">' +
                    '<code>powershell -ExecutionPolicy Bypass -File "D:\\Projects\\ai-tools\\LivePortrait\\start_bridge.ps1"</code>' +
                    '<button type="button" class="btn btn-secondary btn-xs" data-action="lp-copy-cmd">📋 Copy</button>' +
                  '</div>' +
                '</div>'
              : '')) +

        activeJobBanner +
      '</div>';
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
        expiresAt: s.expires_at || s.expiresAt || '',
        attemptCount: Number(s.attempt_count != null ? s.attempt_count : (s.attemptCount || 0)),
        completedAt: s.completed_at || s.completedAt || null,
        overallScore: s.overall_score != null ? s.overall_score : (s.overallScore != null ? s.overallScore : null),
        recommendation: s.ai_recommendation || s.recommendation || null,
        summary: s.ai_summary || s.summary || '',
        salaryExtracted: s.salary_extracted || s.salaryExtracted || '',
        startDateExtracted: s.start_date_extracted || s.startDateExtracted || '',
        tabSwitchCount: Number(s.tab_switch_count || s.tabSwitchCount || 0),
        recruiterDecision: s.recruiter_decision || s.recruiterDecision || '',
        recruiterNotes: s.recruiter_notes || s.recruiterNotes || '',
        responsesCount: Array.isArray(s.responses) ? s.responses.length : Number(s.responsesCount || 0),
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
        expiresAt: ai.expiresAt || '',
        attemptCount: Number(ai.attemptCount || 0),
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
      var lpJobId = studioState.lp.slotJobId[slotKey];
      var lpJob = lpJobId ? studioState.lp.jobsById[lpJobId] : null;
      var lpBusy = Boolean(lpJob && (lpJob.status === 'queued' || lpJob.status === 'running'));
      return '<div class="studio-clip-card ' + (curUrl ? 'is-ready' : 'is-missing') + '">' +
        '<div class="studio-clip-head">' +
          '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
            '<strong style="font-size:13px;">' + esc(sc.label) + '</strong>' +
            '<code style="font-size:11px;">' + esc(sc.filename) + '</code>' +
            '<span class="status-pill status-out" style="font-size:10px;">' + esc(sc.targetLength) + '</span>' +
          '</div>' +
          '<span class="status-pill ' + (lpBusy ? 'status-billable' : (curUrl ? 'status-in' : 'status-break')) + '" style="font-size:10px;">' +
            (lpBusy ? ('⚡ GPU ' + (lpJob.progressPct || 0) + '%') : (curUrl ? '✓ Attached' : 'Pending MP4')) +
          '</span>' +
        '</div>' +
        '<div class="studio-script-box">' + esc(sc.spokenScript) + '</div>' +
        '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
          '<input type="url" class="input studio-shared-url-input" data-shared-key="' + esc(sc.key) + '" value="' + esc(curUrl) + '" placeholder="Paste MP4 URL or upload ' + esc(sc.filename) + '..." style="flex:1 1 200px; font-size:11.5px; padding:5px 8px;" />' +
          '<button type="button" class="btn btn-secondary btn-xs lp-slot-btn" data-action="lp-open-slot" data-slot-kind="shared" data-shared-key="' + esc(sc.key) + '" data-filename="' + esc(sc.filename) + '">' +
            (lpBusy ? ('⏳ ' + (lpJob.progressPct || 0) + '%') : '🎭 LivePortrait') +
          '</button>' +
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
      var lpJobId = studioState.lp.slotJobId[slotKey];
      var lpJob = lpJobId ? studioState.lp.jobsById[lpJobId] : null;
      var lpBusy = Boolean(lpJob && (lpJob.status === 'queued' || lpJob.status === 'running'));
      return '<div class="studio-q-card ' + (q.avatarVideoUrl ? 'is-ready' : '') + '">' +
        '<div class="studio-q-head">' +
          '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
            '<span class="studio-q-num">' + (idx + 1) + '</span>' +
            '<input type="text" class="input studio-q-topic" data-q-idx="' + idx + '" value="' + esc(q.topic) + '" style="font-weight:700; font-size:13px; width:260px; padding:4px 8px;" aria-label="Question Topic" />' +
            '<code style="font-size:11px;">' + esc(q.filename || (q.id + '.mp4')) + '</code>' +
            '<span class="status-pill ' + (lpBusy ? 'status-billable' : (q.avatarVideoUrl ? 'status-in' : 'status-out')) + '" style="font-size:10px;">' +
              (lpBusy ? ('⚡ GPU ' + (lpJob.progressPct || 0) + '%') : (q.avatarVideoUrl ? '✓ MP4 Ready' : 'No MP4 Yet')) +
            '</span>' +
          '</div>' +
          '<div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">' +
            '<label style="display:inline-flex; align-items:center; gap:4px; font-size:11.5px; color:var(--text-secondary);">Prep (s): <input type="number" min="5" max="120" class="input tabular studio-q-prep" data-q-idx="' + idx + '" value="' + esc(q.prepSeconds) + '" style="width:62px; padding:3px 6px; font-size:12px;" /></label>' +
            '<label style="display:inline-flex; align-items:center; gap:4px; font-size:11.5px; color:var(--text-secondary);">Answer (s): <input type="number" min="15" max="300" class="input tabular studio-q-resp" data-q-idx="' + idx + '" value="' + esc(q.responseSeconds) + '" style="width:66px; padding:3px 6px; font-size:12px;" /></label>' +
          '</div>' +
        '</div>' +
        '<textarea class="textarea studio-q-text" data-q-idx="' + idx + '" rows="2" style="font-size:12.5px;" placeholder="Spoken avatar question script...">' + esc(q.questionText) + '</textarea>' +
        '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
          '<input type="url" class="input studio-q-url" data-q-idx="' + idx + '" value="' + esc(q.avatarVideoUrl || '') + '" placeholder="Paste avatar MP4 URL or upload ' + esc(q.filename || (q.id + '.mp4')) + '..." style="flex:1 1 240px; font-size:11.5px; padding:5px 8px;" />' +
          '<button type="button" class="btn btn-secondary btn-xs lp-slot-btn" data-action="lp-open-slot" data-slot-kind="question" data-q-idx="' + idx + '" data-filename="' + esc(q.filename || (q.id + '.mp4')) + '">' +
            (lpBusy ? ('⏳ ' + (lpJob.progressPct || 0) + '%') : '🎭 LivePortrait') +
          '</button>' +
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

      renderLivePortraitEngineCard(tpl) +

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
      var expMs = s.expiresAt ? Date.parse(s.expiresAt) : ((Date.parse(s.createdAt || '') || 0) + 24 * 60 * 60 * 1000);
      var effStatus = (s.status === 'invited' || s.status === 'in_progress') && expMs && Date.now() > expMs ? 'expired' : s.status;
      var expBadge = '';
      if (effStatus === 'expired') {
        expBadge = '<div style="font-size:10.5px; color:#b91c1c; margin-top:3px;">⛔ Expired (1 try · 24h)</div>';
      } else if (effStatus === 'invited' && expMs) {
        var remHrs = Math.max(1, Math.ceil((expMs - Date.now()) / 3600000));
        expBadge = '<div style="font-size:10.5px; color:#b45309; margin-top:3px;">⏱ ' + remHrs + 'h left · 1 try</div>';
      }
      return '<tr class="' + (isHi ? 'studio-session-highlight' : '') + '">' +
        '<td>' +
          '<strong>' + esc(s.candidateName) + '</strong>' +
          '<div class="muted" style="font-size:11px;">' + esc(s.candidateEmail || 'No email') + '</div>' +
          '<div style="font-size:11px; color:var(--text-secondary);">' + esc(s.roleApplied) + ' · ' + esc(s.client) + '</div>' +
        '</td>' +
        '<td><span class="status-pill status-out" style="font-size:10.5px;">' + esc(lvlLbl) + '</span></td>' +
        '<td>' + formatStatusPill(effStatus, s.overallScore) +
          expBadge +
          (s.emailSent ? '<div style="font-size:10.5px; color:var(--emerald); margin-top:3px;">✉️ Invite Emailed</div>' : '') +
        '</td>' +
        '<td class="tabular" style="font-size:11.5px;">' + esc(formatShortDate(s.createdAt)) + '<div class="muted"><code>' + esc(s.id) + '</code></div></td>' +
        '<td style="max-width:260px;">' +
          '<div style="font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="' + esc(s.inviteUrl) + '"><code>' + esc(s.inviteUrl || '—') + '</code></div>' +
        '</td>' +
        '<td style="text-align:right; white-space:nowrap;">' +
          '<div style="display:flex; gap:5px; justify-content:flex-end; flex-wrap:wrap;">' +
            ((s.status === 'completed' || s.status === 'scored' || s.responsesCount > 0)
              ? '<button type="button" class="btn btn-primary btn-xs" data-action="studio-open-review" data-session-id="' + esc(s.id) + '">⭐ Review</button>'
              : '') +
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

  function formatRecPill(rec) {
    var k = String(rec || '').toLowerCase();
    if (!k) return '<span class="status-pill status-out" style="font-size:10.5px;">Pending Score</span>';
    if (k === 'strong_pass') return '<span class="status-pill status-in" style="font-size:10.5px;">★ Strong Pass</span>';
    if (k === 'pass') return '<span class="status-pill status-billable" style="font-size:10.5px;">✓ Pass</span>';
    if (k === 'review') return '<span class="status-pill status-break" style="font-size:10.5px;">? Review</span>';
    return '<span class="status-pill status-late" style="font-size:10.5px;">✕ Reject</span>';
  }

  function loadReviewDetail(sessionId, force) {
    var sid = String(sessionId || '').trim();
    if (!sid) return;
    studioState.selectedReviewId = sid;
    if (!force && studioState.reviewDetailById[sid]) {
      renderStudio();
      return;
    }
    if (!(Solari.Store && Solari.Store.getAiInterviewSessionDetail)) {
      renderStudio();
      return;
    }
    studioState.loadingReviewId = sid;
    renderStudio();
    Solari.Store.getAiInterviewSessionDetail(sid).then(function (res) {
      studioState.loadingReviewId = '';
      if (res && res.ok && res.session) {
        studioState.reviewDetailById[sid] = res;
        var resps = (res.session && Array.isArray(res.session.responses)) ? res.session.responses : [];
        if (resps.length && !studioState.openAccordions[sid + ':0']) {
          studioState.openAccordions[sid + ':0'] = true;
        }
      } else {
        showToast((res && res.error) || 'Could not load session detail.');
      }
      renderStudio();
    });
  }

  function renderReviewsTab() {
    var allSessions = getMergedSessions();
    var reviewPool = allSessions.filter(function (s) {
      return s.status === 'scored' || s.status === 'completed' || s.status === 'in_progress' || s.responsesCount > 0;
    });

    var q = String(studioState.reviewSearch || '').trim().toLowerCase();
    var lvl = studioState.reviewLevelFilter || 'all';
    var stF = studioState.reviewStatusFilter || 'all';
    var recF = studioState.reviewRecFilter || 'all';

    var filtered = reviewPool.filter(function (s) {
      if (lvl !== 'all' && String(s.level || '').toLowerCase() !== lvl) return false;
      if (stF !== 'all' && String(s.status || '').toLowerCase() !== stF) return false;
      if (recF !== 'all' && String(s.recommendation || '').toLowerCase() !== recF) return false;
      if (q) {
        var hay = [s.candidateName, s.candidateEmail, s.roleApplied, s.client, s.id, s.salaryExtracted, s.startDateExtracted].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort(function (a, b) {
      var sa = a.overallScore != null ? Number(a.overallScore) : -1;
      var sb = b.overallScore != null ? Number(b.overallScore) : -1;
      if (sb !== sa) return sb - sa;
      return (Date.parse(b.completedAt || b.createdAt || '') || 0) - (Date.parse(a.completedAt || a.createdAt || '') || 0);
    });

    if (!studioState.selectedReviewId && filtered.length) {
      studioState.selectedReviewId = filtered[0].id;
      if (!studioState.reviewDetailById[filtered[0].id] && studioState.loadingReviewId !== filtered[0].id) {
        global.setTimeout(function () { loadReviewDetail(filtered[0].id, false); }, 20);
      }
    }

    var listHtml = filtered.map(function (s) {
      var active = studioState.selectedReviewId === s.id;
      var scoreTxt = s.overallScore != null ? Number(s.overallScore).toFixed(1) : '—';
      var scoreCls = s.overallScore != null ? (Number(s.overallScore) >= 4.3 ? 'is-strong' : (Number(s.overallScore) >= 3.5 ? 'is-pass' : (Number(s.overallScore) >= 2.8 ? 'is-review' : 'is-reject'))) : 'is-pending';
      var lvlLbl = s.level === 'manager' ? 'Manager' : (s.level === 'supervisor' ? 'Supervisor' : 'Agent');
      return '<button type="button" class="studio-rev-item' + (active ? ' active' : '') + '" data-action="studio-select-review" data-session-id="' + esc(s.id) + '">' +
        '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">' +
          '<div style="min-width:0; text-align:left;">' +
            '<div style="font-weight:800; font-size:13px; color:var(--text);">' + esc(s.candidateName) + '</div>' +
            '<div class="muted" style="font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(s.roleApplied) + ' · ' + esc(lvlLbl) + '</div>' +
          '</div>' +
          '<div class="studio-score-badge ' + scoreCls + ' tabular">' + esc(scoreTxt) + '</div>' +
        '</div>' +
        '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-top:7px; flex-wrap:wrap;">' +
          formatRecPill(s.recommendation) +
          (s.recruiterDecision ? '<span class="status-pill ' + (s.recruiterDecision === 'shortlisted' ? 'status-in' : 'status-late') + '" style="font-size:10px;">' + esc(s.recruiterDecision === 'shortlisted' ? 'Shortlisted' : 'Rejected') + '</span>' : formatStatusPill(s.status, s.overallScore)) +
        '</div>' +
      '</button>';
    }).join('');

    var selSummary = filtered.find(function (s) { return s.id === studioState.selectedReviewId; }) || reviewPool.find(function (s) { return s.id === studioState.selectedReviewId; }) || null;
    var detailWrap = selSummary ? studioState.reviewDetailById[selSummary.id] : null;
    var isLoadingDetail = Boolean(selSummary && studioState.loadingReviewId === selSummary.id);
    var isScoring = Boolean(selSummary && studioState.scoringSessionId === selSummary.id);
    var isSavingDec = Boolean(selSummary && studioState.savingDecisionId === selSummary.id);

    var detailPanelHtml = '';
    if (!selSummary) {
      detailPanelHtml = '<div class="studio-rev-empty">' +
        '<div style="font-size:28px; margin-bottom:8px;">⭐</div>' +
        '<h3 style="margin:0 0 6px;">No Completed Interviews to Review Yet</h3>' +
        '<p class="muted" style="max-width:440px; margin:0 auto; font-size:13px; line-height:1.55;">Once a candidate submits their AI-hosted screening via <code>interview.html</code>, their recorded answers are automatically transcribed and scored by <strong>Gemini 2.5 Flash</strong> and appear here ranked by overall score.</p>' +
      '</div>';
    } else if (isLoadingDetail && !detailWrap) {
      detailPanelHtml = '<div class="studio-rev-empty"><div style="font-size:14px; font-weight:700;">Loading video recordings &amp; Gemini scorecard…</div></div>';
    } else {
      var dSess = (detailWrap && detailWrap.session) || selSummary;
      var dTpl = (detailWrap && detailWrap.template) || null;
      var dResps = (dSess && Array.isArray(dSess.responses)) ? dSess.responses : [];
      var dQuestions = (dTpl && Array.isArray(dTpl.questions)) ? dTpl.questions : [];
      var overallScore = dSess.overall_score != null ? Number(dSess.overall_score) : (selSummary.overallScore != null ? Number(selSummary.overallScore) : null);
      var recVal = dSess.ai_recommendation || selSummary.recommendation || '';
      var summaryTxt = dSess.ai_summary || selSummary.summary || '';
      var salVal = dSess.salary_extracted || selSummary.salaryExtracted || '';
      var startVal = dSess.start_date_extracted || selSummary.startDateExtracted || '';
      var tabCnt = Number(dSess.tab_switch_count != null ? dSess.tab_switch_count : (selSummary.tabSwitchCount || 0));
      var decVal = dSess.recruiter_decision || selSummary.recruiterDecision || '';
      var recNotes = dSess.recruiter_notes != null ? dSess.recruiter_notes : (selSummary.recruiterNotes || '');
      var scoreHeroCls = overallScore != null ? (overallScore >= 4.3 ? 'is-strong' : (overallScore >= 3.5 ? 'is-pass' : (overallScore >= 2.8 ? 'is-review' : 'is-reject'))) : 'is-pending';
      var stitcher = Solari.InterviewVideoStitcher || null;
      var safeCandFile = stitcher && stitcher.sanitizeFilename
        ? stitcher.sanitizeFilename(selSummary.candidateName || dSess.candidate_name || 'Candidate')
        : String(selSummary.candidateName || dSess.candidate_name || 'Candidate').replace(/[^A-Za-z0-9._-]+/g, '_');
      var hasPlayableClips = dResps.some(function (r) { return r && r.playback_url; });
      var isStitchingThis = Boolean(studioState.stitchingSessionId && studioState.stitchingSessionId === selSummary.id);
      var stitchProg = isStitchingThis ? studioState.stitchProgress : null;
      var fullVidUrl = String(dSess.full_video_playback_url || '');
      var fullVidExt = (String(dSess.full_video_content_type || '').indexOf('mp4') !== -1) ? 'mp4' : 'webm';
      var fullVidDlUrl = fullVidUrl
        ? (stitcher && stitcher.buildDirectDownloadUrl
          ? stitcher.buildDirectDownloadUrl(fullVidUrl, safeCandFile + '_Unedited_Full.' + fullVidExt)
          : fullVidUrl)
        : '';
      var fullVidMetaParts = [];
      if (dSess.full_video_duration_seconds) {
        var fds = Math.max(0, Math.round(Number(dSess.full_video_duration_seconds) || 0));
        fullVidMetaParts.push(Math.floor(fds / 60) + 'm ' + String(fds % 60).padStart(2, '0') + 's');
      }
      if (dSess.full_video_size_bytes) {
        fullVidMetaParts.push((Number(dSess.full_video_size_bytes) / (1024 * 1024)).toFixed(1) + ' MB');
      }
      var fullVidMetaTxt = fullVidMetaParts.join(' · ');

      var accordionHtml = dResps.length
        ? dResps.map(function (r, idx) {
            var qObj = dQuestions.find(function (q) { return q && (q.id === r.question_id || Number(q.sortOrder || q.sort_order) === Number(r.sort_order)); }) || null;
            var qTopic = (qObj && qObj.topic) || ('Question ' + (r.sort_order || (idx + 1)));
            var qText = (qObj && (qObj.questionText || qObj.question_text)) || '';
            var accKey = selSummary.id + ':' + idx;
            var isOpen = Boolean(studioState.openAccordions[accKey]);
            var fb = (r.ai_feedback && typeof r.ai_feedback === 'object') ? r.ai_feedback : {};
            var rubricScores = (fb.rubric_scores && typeof fb.rubric_scores === 'object') ? fb.rubric_scores : {};
            var strengths = Array.isArray(fb.strengths) ? fb.strengths : [];
            var concerns = Array.isArray(fb.concerns) ? fb.concerns : [];
            var rubricChips = Object.keys(rubricScores).map(function (rk) {
              return '<span class="status-pill status-billable tabular" style="font-size:10.5px;">' + esc(rk) + ': <strong>' + Number(rubricScores[rk]).toFixed(1) + '/5</strong></span>';
            }).join('');

            return '<div class="studio-acc-card' + (isOpen ? ' is-open' : '') + '">' +
              '<button type="button" class="studio-acc-head" data-action="studio-toggle-acc" data-acc-key="' + esc(accKey) + '">' +
                '<div style="display:flex; align-items:center; gap:9px; min-width:0;">' +
                  '<span class="studio-q-num">' + esc(r.sort_order || (idx + 1)) + '</span>' +
                  '<div style="text-align:left; min-width:0;">' +
                    '<div style="font-weight:700; font-size:13px; color:var(--text);">' + esc(qTopic) + '</div>' +
                    '<div class="muted" style="font-size:11px;">Duration: ' + esc(r.duration_seconds || 0) + 's' + (r.size_bytes ? (' · ' + Math.max(1, Math.round(r.size_bytes / 1024)) + ' KB') : '') + '</div>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex; align-items:center; gap:8px;">' +
                  (r.ai_score != null ? '<span class="status-pill ' + (Number(r.ai_score) >= 3.5 ? 'status-in' : (Number(r.ai_score) >= 2.8 ? 'status-break' : 'status-late')) + ' tabular">' + Number(r.ai_score).toFixed(1) + ' / 5</span>' : '<span class="status-pill status-out">Unscored</span>') +
                  '<span style="font-size:12px; color:var(--text-muted);">' + (isOpen ? '▾' : '▸') + '</span>' +
                '</div>' +
              '</button>' +
              (isOpen
                ? '<div class="studio-acc-body">' +
                    (qText ? '<div class="studio-script-box" style="margin-bottom:10px;"><strong>Question:</strong> ' + esc(qText) + '</div>' : '') +
                    '<div class="studio-rev-q-grid">' +
                      '<div>' +
                        (r.playback_url
                          ? (function () {
                              var qNumLbl = r.sort_order || (idx + 1);
                              var qExt = (String(r.content_type || '').indexOf('mp4') !== -1) ? 'mp4' : 'webm';
                              var qDlUrl = (stitcher && stitcher.buildDirectDownloadUrl)
                                ? stitcher.buildDirectDownloadUrl(r.playback_url, safeCandFile + '_Q' + qNumLbl + '.' + qExt)
                                : r.playback_url;
                              return '<video class="studio-rev-video" controls preload="metadata" src="' + esc(r.playback_url) + '"></video>' +
                                '<div style="margin-top:6px; display:flex; justify-content:flex-end;">' +
                                  '<a class="btn btn-ghost btn-xs" href="' + esc(qDlUrl) + '" download="' + esc(safeCandFile + '_Q' + qNumLbl + '.' + qExt) + '">⬇ Download Q' + esc(qNumLbl) + ' Clip</a>' +
                                '</div>';
                            })()
                          : '<div class="studio-script-box">Video recording unavailable for playback.</div>') +
                      '</div>' +
                      '<div style="display:flex; flex-direction:column; gap:8px;">' +
                        (rubricChips ? '<div style="display:flex; gap:5px; flex-wrap:wrap;">' + rubricChips + '</div>' : '') +
                        '<div class="studio-transcript-box">' +
                          '<div style="font-size:10.5px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:4px;">Verbatim Transcript</div>' +
                          '<div style="font-size:12.5px; line-height:1.5; white-space:pre-line;">' + esc(r.transcript || 'Click "Re-run AI Score" to transcribe and evaluate this recording with Gemini 2.5 Flash.') + '</div>' +
                        '</div>' +
                        (strengths.length
                          ? '<div class="studio-fb-box is-pro"><strong>Strengths</strong><ul>' + strengths.map(function (st) { return '<li>' + esc(st) + '</li>'; }).join('') + '</ul></div>'
                          : '') +
                        (concerns.length
                          ? '<div class="studio-fb-box is-con"><strong>Concerns / Watchouts</strong><ul>' + concerns.map(function (cn) { return '<li>' + esc(cn) + '</li>'; }).join('') + '</ul></div>'
                          : '') +
                      '</div>' +
                    '</div>' +
                  '</div>'
                : '') +
            '</div>';
          }).join('')
        : '<div class="empty-state" style="padding:20px;">No recorded question blobs uploaded yet for this session.</div>';

      detailPanelHtml = '' +
        '<div class="studio-rev-hero">' +
          '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">' +
            '<div>' +
              '<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
                '<h2 style="margin:0; font-size:20px;">' + esc(selSummary.candidateName) + '</h2>' +
                formatRecPill(recVal) +
                (decVal ? '<span class="status-pill ' + (decVal === 'shortlisted' ? 'status-in' : 'status-late') + '">Recruiter: ' + esc(decVal === 'shortlisted' ? 'Shortlisted' : 'Rejected') + '</span>' : '') +
              '</div>' +
              '<div class="muted" style="font-size:12.5px; margin-top:3px;">' +
                esc(selSummary.roleApplied) + ' · ' + esc(selSummary.client) + ' · ' + esc(String(selSummary.level || 'agent').toUpperCase()) +
                (selSummary.candidateEmail ? (' · ' + esc(selSummary.candidateEmail)) : '') +
              '</div>' +
            '</div>' +
            '<div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">' +
              '<div class="studio-score-hero ' + scoreHeroCls + ' tabular">' +
                '<div style="font-size:10px; font-weight:800; letter-spacing:0.06em; text-transform:uppercase;">OVERALL SCORE</div>' +
                '<div style="font-size:24px; font-weight:900; line-height:1.1;">' + (overallScore != null ? (overallScore.toFixed(1) + '<span style="font-size:12px; opacity:0.75;"> / 5</span>') : '—') + '</div>' +
              '</div>' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="studio-rerun-score" data-session-id="' + esc(selSummary.id) + '"' + (isScoring ? ' disabled' : '') + '>' +
                (isScoring ? '⏳ Scoring with Gemini…' : '🧠 Re-run AI Score') +
              '</button>' +
            '</div>' +
          '</div>' +

          '<div class="studio-q7-strip">' +
            '<div class="studio-q7-tile"><span class="muted">💰 Salary Expectations (Q7)</span><strong>' + esc(salVal || 'Not yet extracted') + '</strong></div>' +
            '<div class="studio-q7-tile"><span class="muted">📅 Earliest Start Date (Q7)</span><strong>' + esc(startVal || 'Not yet extracted') + '</strong></div>' +
            '<div class="studio-q7-tile ' + (tabCnt > 0 ? 'is-flag' : '') + '"><span class="muted">🛡️ Tab-Switch Integrity</span><strong>' + (tabCnt > 0 ? ('⚠️ ' + tabCnt + ' Tab Switch(es) Detected') : '✓ Clean (0 switches)') + '</strong></div>' +
          '</div>' +

          (summaryTxt
            ? '<div class="studio-ai-summary">' +
                '<div style="font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:0.05em; color:#1e3a8a; margin-bottom:4px;">🧠 Gemini 2.5 Flash Executive Summary</div>' +
                '<div style="font-size:12.5px; line-height:1.55; white-space:pre-line;">' + esc(summaryTxt) + '</div>' +
              '</div>'
            : '') +
        '</div>' +

        '<div class="studio-decision-bar">' +
          '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">' +
            '<strong style="font-size:13px;">Recruiter Decision &amp; ERP Recruitment Hub Sync</strong>' +
            '<span class="muted" style="font-size:11.5px;">Syncs stage &amp; notes straight back to HR Hub → Recruitment Hub</span>' +
          '</div>' +
          '<textarea id="studio-recruiter-notes" class="textarea" rows="2" placeholder="Add recruiter evaluation notes, interview highlights, or next steps to sync to Recruitment Hub..." style="font-size:12.5px; margin-bottom:10px;">' + esc(recNotes) + '</textarea>' +
          '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
            '<button type="button" class="btn btn-emerald btn-sm" data-action="studio-decide" data-decision="shortlisted" data-session-id="' + esc(selSummary.id) + '"' + (isSavingDec ? ' disabled' : '') + '>✅ Shortlist (Move to Interview Stage)</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" style="color:#b91c1c; border-color:#fecaca; background:#fef2f2;" data-action="studio-decide" data-decision="rejected" data-session-id="' + esc(selSummary.id) + '"' + (isSavingDec ? ' disabled' : '') + '>✕ Reject (Update ERP Status)</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-action="studio-decide" data-decision="notes_only" data-session-id="' + esc(selSummary.id) + '"' + (isSavingDec ? ' disabled' : '') + '>💾 Save Notes to ERP</button>' +
          '</div>' +
        '</div>' +

        '<div>' +
          '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">' +
            '<h3 style="margin:0; font-size:14px;">📹 Recorded Video Responses &amp; Per-Question Scoring (' + dResps.length + ')</h3>' +
            '<div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">' +
              (hasPlayableClips
                ? '<button type="button" class="btn btn-primary btn-xs" id="btn-studio-stitch" data-action="studio-download-stitched" data-session-id="' + esc(selSummary.id) + '"' + (studioState.stitchingSessionId ? ' disabled' : '') + '>' +
                    (isStitchingThis ? '⏳ Stitching Full Video…' : '🎬 Download Full Interview (With Q Title Cards)') +
                  '</button>'
                : '') +
              (fullVidDlUrl
                ? '<a class="btn btn-secondary btn-xs" href="' + esc(fullVidDlUrl) + '" download="' + esc(safeCandFile + '_Unedited_Full.' + fullVidExt) + '" title="Instant download of continuous unedited session recording">' +
                    '⬇ Download Unedited Full Recording' + (fullVidMetaTxt ? (' <span style="opacity:0.75; font-weight:500;">(' + esc(fullVidMetaTxt) + ')</span>') : '') +
                  '</a>'
                : '') +
              '<button type="button" class="btn btn-ghost btn-xs" data-action="studio-refresh-review" data-session-id="' + esc(selSummary.id) + '">↻ Refresh Playback Links</button>' +
            '</div>' +
          '</div>' +
          '<div id="studio-stitch-progress-card"' + (isStitchingThis ? '' : ' hidden') + ' style="margin-bottom:10px; padding:10px 12px; border-radius:10px; border:1px solid #bfdbfe; background:#eff6ff;">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:6px;">' +
              '<div style="min-width:0;">' +
                '<div id="studio-stitch-stage" style="font-size:12.5px; font-weight:700; color:#1e3a8a;">' + esc((stitchProg && stitchProg.stage) || 'Preparing video export…') + '</div>' +
                '<div id="studio-stitch-detail" style="font-size:11px; color:#3b82f6; margin-top:1px;">' + esc((stitchProg && stitchProg.detail) || '') + '</div>' +
              '</div>' +
              '<div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">' +
                '<span id="studio-stitch-pct" class="tabular" style="font-size:12px; font-weight:800; color:#1e40af;">' + esc((stitchProg && stitchProg.percent != null) ? stitchProg.percent : 0) + '%</span>' +
                '<button type="button" class="btn btn-secondary btn-xs" data-action="studio-cancel-stitch" style="color:#b91c1c; border-color:#fecaca;">Cancel</button>' +
              '</div>' +
            '</div>' +
            '<div style="height:6px; border-radius:999px; background:#dbeafe; overflow:hidden;">' +
              '<div id="studio-stitch-bar" style="height:100%; width:' + esc((stitchProg && stitchProg.percent != null) ? stitchProg.percent : 0) + '%; background:linear-gradient(90deg,#2563eb,#6366f1); transition:width 0.2s ease;"></div>' +
            '</div>' +
          '</div>' +
          '<div class="studio-acc-list">' + accordionHtml + '</div>' +
        '</div>';
    }

    return '<div class="card">' +
      '<div class="card-header" style="flex-wrap:wrap; gap:10px;">' +
        '<div>' +
          '<h2 class="card-title" style="margin:0;">⭐ Recruiter Review &amp; Gemini 2.5 Flash Scorecards (' + filtered.length + ')</h2>' +
          '<p style="font-size:12px; color:var(--text-muted); margin:2px 0 0;">Ranked highest to lowest overall score. Inspect signed-URL video playback, transcripts, Q7 salary/start date, and sync Shortlist/Reject decisions to Recruitment Hub.</p>' +
        '</div>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-action="studio-refresh-all">↻ Refresh Reviews</button>' +
      '</div>' +

      '<div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:14px;">' +
        '<input type="search" id="studio-review-search" class="input" style="flex:1 1 200px; padding:6px 10px; font-size:12.5px;" placeholder="Search candidate, role, salary..." value="' + esc(studioState.reviewSearch) + '" />' +
        '<select id="studio-review-level" class="select" style="width:auto; padding:6px 10px; font-size:12px;">' +
          '<option value="all"' + (lvl === 'all' ? ' selected' : '') + '>All Levels</option>' +
          '<option value="agent"' + (lvl === 'agent' ? ' selected' : '') + '>Agent</option>' +
          '<option value="supervisor"' + (lvl === 'supervisor' ? ' selected' : '') + '>Supervisor</option>' +
          '<option value="manager"' + (lvl === 'manager' ? ' selected' : '') + '>Manager</option>' +
        '</select>' +
        '<select id="studio-review-status" class="select" style="width:auto; padding:6px 10px; font-size:12px;">' +
          '<option value="all"' + (stF === 'all' ? ' selected' : '') + '>All Statuses</option>' +
          '<option value="scored"' + (stF === 'scored' ? ' selected' : '') + '>Scored</option>' +
          '<option value="completed"' + (stF === 'completed' ? ' selected' : '') + '>Completed (Unscored)</option>' +
          '<option value="in_progress"' + (stF === 'in_progress' ? ' selected' : '') + '>In Progress</option>' +
        '</select>' +
        '<select id="studio-review-rec" class="select" style="width:auto; padding:6px 10px; font-size:12px;">' +
          '<option value="all"' + (recF === 'all' ? ' selected' : '') + '>All Recommendations</option>' +
          '<option value="strong_pass"' + (recF === 'strong_pass' ? ' selected' : '') + '>Strong Pass (≥ 4.3)</option>' +
          '<option value="pass"' + (recF === 'pass' ? ' selected' : '') + '>Pass (≥ 3.5)</option>' +
          '<option value="review"' + (recF === 'review' ? ' selected' : '') + '>Review (≥ 2.8)</option>' +
          '<option value="reject"' + (recF === 'reject' ? ' selected' : '') + '>Reject (&lt; 2.8)</option>' +
        '</select>' +
      '</div>' +

      '<div class="studio-review-split">' +
        '<div class="studio-rev-list">' + (listHtml || '<div class="empty-state" style="padding:20px;">No matching interviews.</div>') + '</div>' +
        '<div class="studio-rev-detail">' + detailPanelHtml + '</div>' +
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
            ? ('🟢 Connected to Solari Cloud API (' + (isProd ? 'Production' : 'QA Isolated') + ')')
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
        showToast(anyOk ? ('Saved ' + tpl.title + ' & shared clips to ' + envCloudName() + ' Cloud!') : 'Saved locally (cloud API sync pending).');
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
        '<div style="padding:8px 10px; border-radius:8px; background:#fffbeb; border:1px solid #fde68a; font-size:11.5px; color:#78350f;">' +
          '<strong>Policy:</strong> Interviewee gets <strong>1 attempt only</strong> and must complete within <strong>24 hours</strong>. Expired links prompt them to contact <strong>jp@solaristaffing.com</strong> for consideration.' +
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
      if (studioState.tab === 'reviews' && studioState.selectedReviewId && !studioState.reviewDetailById[studioState.selectedReviewId]) {
        loadReviewDetail(studioState.selectedReviewId, false);
      }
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
        } else if (act === 'studio-open-review') {
          var rSid = btn.getAttribute('data-session-id') || '';
          studioState.tab = 'reviews';
          loadReviewDetail(rSid, true);
        } else if (act === 'studio-select-review') {
          loadReviewDetail(btn.getAttribute('data-session-id') || '', false);
        } else if (act === 'studio-refresh-review') {
          loadReviewDetail(btn.getAttribute('data-session-id') || '', true);
        } else if (act === 'studio-download-stitched') {
          var stSid = btn.getAttribute('data-session-id') || '';
          var stWrap = studioState.reviewDetailById[stSid];
          if (!Solari.InterviewVideoStitcher || !Solari.InterviewVideoStitcher.stitchAndDownloadInterview) {
            showToast('Video stitcher module failed to load. Please refresh the page.');
          } else if (!stWrap || !stWrap.session) {
            showToast('Session details not loaded yet — please wait a moment and try again.');
          } else {
            studioState.stitchingSessionId = stSid;
            studioState.stitchProgress = { stage: 'Starting full interview export…', percent: 1, detail: '' };
            var updateStitchProgressDom = function (p) {
              var safeStage = (p && typeof p.stage === 'string') ? p.stage : 'Processing…';
              var safeDetail = (p && typeof p.detail === 'string') ? p.detail : '';
              var rawPct = (p && p.percent != null) ? Number(p.percent) : 0;
              var safePct = isFinite(rawPct) ? Math.max(0, Math.min(100, Math.round(rawPct))) : 0;
              studioState.stitchProgress = { stage: safeStage, percent: safePct, detail: safeDetail };
              var card = document.getElementById('studio-stitch-progress-card');
              var stgEl = document.getElementById('studio-stitch-stage');
              var dtlEl = document.getElementById('studio-stitch-detail');
              var pctEl = document.getElementById('studio-stitch-pct');
              var barEl = document.getElementById('studio-stitch-bar');
              var btnEl = document.getElementById('btn-studio-stitch');
              if (card) card.hidden = false;
              if (stgEl) stgEl.textContent = safeStage;
              if (dtlEl) dtlEl.textContent = safeDetail;
              if (pctEl) pctEl.textContent = safePct + '%';
              if (barEl) barEl.style.width = safePct + '%';
              if (btnEl) {
                btnEl.disabled = true;
                btnEl.textContent = '⏳ Stitching Full Video…';
              }
            };
            updateStitchProgressDom(studioState.stitchProgress);
            Solari.InterviewVideoStitcher.stitchAndDownloadInterview({
              session: stWrap.session,
              template: stWrap.template || {},
              onProgress: updateStitchProgressDom
            }).then(function (dlInfo) {
              studioState.stitchingSessionId = '';
              studioState.stitchProgress = null;
              var mb = dlInfo && dlInfo.sizeBytes ? (' (' + (dlInfo.sizeBytes / (1024 * 1024)).toFixed(1) + ' MB)') : '';
              var skipped = (dlInfo && Array.isArray(dlInfo.skippedQuestions)) ? dlInfo.skippedQuestions : [];
              var skipMsg = skipped.length
                ? (' · Note: ' + skipped.join(', ') + ' had no playable video and used a placeholder card.')
                : '';
              showToast('Full interview MP4 downloaded!' + mb + skipMsg);
              renderStudio();
            }).catch(function (err) {
              studioState.stitchingSessionId = '';
              studioState.stitchProgress = null;
              if (err && err.aborted) {
                showToast('Full interview export cancelled.');
              } else {
                if (global.console && typeof global.console.error === 'function') {
                  global.console.error('[Solari Video Stitcher]', err);
                }
                showToast('Video export failed: ' + ((err && err.message) || 'Unknown error.'));
              }
              renderStudio();
            });
          }
        } else if (act === 'studio-cancel-stitch') {
          if (Solari.InterviewVideoStitcher && Solari.InterviewVideoStitcher.cancel) {
            Solari.InterviewVideoStitcher.cancel();
          }
          studioState.stitchingSessionId = '';
          studioState.stitchProgress = null;
          showToast('Cancelling video export…');
          renderStudio();
        } else if (act === 'studio-toggle-acc') {
          var ak = btn.getAttribute('data-acc-key') || '';
          if (ak) studioState.openAccordions[ak] = !studioState.openAccordions[ak];
          renderStudio();
        } else if (act === 'studio-rerun-score') {
          var scSid = btn.getAttribute('data-session-id') || '';
          if (scSid && Solari.Store && Solari.Store.scoreAiInterviewSession) {
            studioState.scoringSessionId = scSid;
            renderStudio();
            showToast('Evaluating recorded responses with Gemini 2.5 Flash…');
            Solari.Store.scoreAiInterviewSession(scSid).then(function (res) {
              studioState.scoringSessionId = '';
              if (res && res.ok) {
                showToast('Gemini scoring complete! Overall score: ' + (res.session && res.session.overall_score != null ? Number(res.session.overall_score).toFixed(1) + '/5' : 'Updated'));
                refreshCloudStudioData().then(function () { loadReviewDetail(scSid, true); });
              } else {
                showToast('Scoring failed: ' + ((res && res.error) || 'Unable to score session.'));
                renderStudio();
              }
            });
          }
        } else if (act === 'studio-decide') {
          var dSid = btn.getAttribute('data-session-id') || '';
          var dec = btn.getAttribute('data-decision') || '';
          var notesEl = document.getElementById('studio-recruiter-notes');
          var notesVal = notesEl ? notesEl.value : '';
          if (dSid && Solari.Store && Solari.Store.saveAiInterviewDecision) {
            studioState.savingDecisionId = dSid;
            renderStudio();
            Solari.Store.saveAiInterviewDecision(dSid, {
              decision: dec === 'notes_only' ? '' : dec,
              notes: notesVal,
              updateErpStage: dec !== 'notes_only'
            }).then(function (res) {
              studioState.savingDecisionId = '';
              if (res && res.ok) {
                var lbl = dec === 'shortlisted'
                  ? 'Shortlisted & moved candidate to Interview stage in Recruitment Hub!'
                  : (dec === 'rejected' ? 'Marked Rejected & updated Recruitment Hub!' : 'Saved recruiter notes to Recruitment Hub!');
                showToast(lbl);
                refreshCloudStudioData().then(function () { loadReviewDetail(dSid, true); });
              } else {
                showToast('Save failed: ' + ((res && res.error) || 'Unable to update decision.'));
                renderStudio();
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
        } else if (act === 'lp-check-health') {
          lpCheckHealth(false);
        } else if (act === 'lp-toggle-help') {
          studioState.lp.showSetupHelp = !studioState.lp.showSetupHelp;
          renderStudio();
        } else if (act === 'lp-copy-cmd') {
          copyText('powershell -ExecutionPolicy Bypass -File "D:\\Projects\\ai-tools\\LivePortrait\\start_bridge.ps1"', 'LivePortrait Bridge command');
        } else if (act === 'lp-batch-swap') {
          lpQueueBatchSwapForActiveTrack();
        } else if (act === 'lp-batch-tts') {
          lpQueueBatchTtsForActiveTrack();
        } else if (act === 'lp-modal-mode') {
          studioState.lp.modalEngineMode = btn.getAttribute('data-mode') || 'tts';
          renderLpModalContent();
        } else if (act === 'lp-open-slot') {
          var sKind = btn.getAttribute('data-slot-kind') || 'shared';
          var sKey = btn.getAttribute('data-shared-key') || '';
          var sFname = btn.getAttribute('data-filename') || 'clip.mp4';
          var curTpl = getActiveTemplate();
          if (sKind === 'shared') {
            var sDefs = (Solari.AiInterviewSeeds && Solari.AiInterviewSeeds.SHARED_CLIPS) || [];
            var sDef = sDefs.find(function (x) { return x && x.key === sKey; }) || {};
            openLpSlotModal({
              kind: 'shared',
              sharedKey: sKey,
              qIdx: -1,
              level: 'shared',
              slotKey: 'shared_' + sKey,
              filename: sFname,
              label: sDef.label || sFname,
              script: sDef.spokenScript || '',
              existingUrl: getSharedClipUrl(curTpl, sKey)
            });
          } else {
            var sqIdx = Number(btn.getAttribute('data-q-idx'));
            var sq = (curTpl && curTpl.questions && curTpl.questions[sqIdx]) || {};
            openLpSlotModal({
              kind: 'question',
              sharedKey: '',
              qIdx: sqIdx,
              level: curTpl ? curTpl.level : 'agent',
              slotKey: (curTpl ? curTpl.level : 'agent') + '_' + (sq.id || sqIdx),
              filename: sFname,
              label: 'Q' + (sqIdx + 1) + ': ' + (sq.topic || sFname),
              script: sq.questionText || '',
              existingUrl: sq.avatarVideoUrl || ''
            });
          }
        } else if (act === 'lp-toggle-concat') {
          studioState.lp.modalShowConcat = !studioState.lp.modalShowConcat;
          renderLpModalContent();
        } else if (act === 'lp-upload-job') {
          var uJid = btn.getAttribute('data-job-id') || '';
          if (uJid) lpUploadJobToSlot(uJid, studioState.lp.modalSlot);
        } else if (act === 'lp-cancel-job') {
          var cJid = btn.getAttribute('data-job-id') || '';
          if (cJid) {
            lpFetchJson('/api/jobs/' + encodeURIComponent(cJid) + '/cancel', { method: 'POST' }).then(function () {
              showToast('Cancelled LivePortrait render job.');
              lpPollJobsOnce();
            });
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
      } else if (t.id === 'studio-review-search') {
        studioState.reviewSearch = t.value || '';
        renderStudio();
        var elR = document.getElementById('studio-review-search');
        if (elR) { elR.focus(); elR.setSelectionRange(elR.value.length, elR.value.length); }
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
      } else if (t.id === 'studio-review-level') {
        studioState.reviewLevelFilter = t.value || 'all';
        renderStudio();
      } else if (t.id === 'studio-review-status') {
        studioState.reviewStatusFilter = t.value || 'all';
        renderStudio();
      } else if (t.id === 'studio-review-rec') {
        studioState.reviewRecFilter = t.value || 'all';
        renderStudio();
      } else if (t.id === 'studio-inv-cand') {
        var st = Solari.Store.getState();
        var cand = (st.candidates || []).find(function (c) { return c && c.id === t.value; });
        var req = cand ? (st.requisitions || []).find(function (r) { return r && r.id === cand.reqId; }) : null;
        var lvlEl = document.getElementById('studio-inv-level');
        if (lvlEl && cand && Solari.Store.inferAiInterviewLevel) {
          lvlEl.value = Solari.Store.inferAiInterviewLevel(cand, req);
        }
      } else if (t.id === 'lp-master-avatar-select' || t.id === 'lp-modal-avatar-select') {
        studioState.lp.selectedAvatarId = t.value || '';
        lpSavePrefs();
        renderStudio();
        if (studioState.lp.modalSlot) renderLpModalContent();
      } else if (t.id === 'lp-master-voice-select' || t.id === 'lp-modal-voice-select') {
        studioState.lp.selectedVoiceId = t.value || 'en-US-AvaMultilingualNeural';
        renderStudio();
        if (studioState.lp.modalSlot) renderLpModalContent();
      } else if (t.classList && t.classList.contains('lp-avatar-file-input')) {
        var avFile = t.files && t.files[0];
        if (avFile) lpUploadMasterAvatar(avFile);
      } else if (t.id === 'lp-modal-driving-file') {
        if (t.files && t.files[0]) {
          var fileRadio = document.querySelector('input[name="lp_driving_mode"][value="file"]');
          if (fileRadio) fileRadio.checked = true;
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
      if (form && form.id === 'form-lp-generate') {
        ev.preventDefault();
        var slot = studioState.lp.modalSlot;
        if (!slot) return;
        var autoUp = Boolean((document.getElementById('lp-opt-auto-upload') || {}).checked);
        studioState.lp.autoUploadR2 = autoUp;

        if (studioState.lp.modalEngineMode !== 'video') {
          var isSil = slot.sharedKey === 'listening_loop';
          var scriptEl = document.getElementById('lp-tts-script-input');
          var scriptVal = scriptEl ? String(scriptEl.value || '').trim() : String(slot.script || '').trim();
          if (!isSil && !scriptVal) {
            showToast('Please enter the spoken script text for this clip.');
            return;
          }
          var voiceEl = document.getElementById('lp-modal-voice-select');
          var chosenVoice = (voiceEl && voiceEl.value) || studioState.lp.selectedVoiceId || 'en-US-AvaMultilingualNeural';
          var expVal = Number((document.getElementById('lp-opt-exp-scale') || {}).value) || 0.85;
          studioState.lp.selectedVoiceId = chosenVoice;
          if (!isSil) studioState.lp.expressionScale = expVal;
          lpSubmitTtsJob({
            kind: slot.kind,
            sharedKey: slot.sharedKey,
            qIdx: slot.qIdx,
            level: slot.level,
            slotKey: slot.slotKey,
            filename: slot.filename,
            scriptText: scriptVal,
            voiceId: chosenVoice,
            expressionScale: expVal,
            silentLoop: isSil,
            loopSeconds: 8,
            autoUpload: autoUp
          });
          return;
        }

        var modeEl = form.querySelector('input[name="lp_driving_mode"]:checked');
        var drvMode = modeEl ? modeEl.value : 'file';
        var drvInput = document.getElementById('lp-modal-driving-file');
        var drvFile = drvInput && drvInput.files && drvInput.files[0] ? drvInput.files[0] : null;
        if (drvMode === 'file' && !drvFile) {
          showToast('Please choose a local driving .mp4 video (or select the attached QA clip).');
          return;
        }
        var calmEyes = Boolean((document.getElementById('lp-opt-calm-eyes') || {}).checked);
        var cropDrv = Boolean((document.getElementById('lp-opt-crop-driving') || {}).checked);
        var keepAud = Boolean((document.getElementById('lp-opt-keep-audio') || {}).checked);
        var multVal = Number((document.getElementById('lp-opt-mult') || {}).value) || 0.8;
        var scaleVal = Number((document.getElementById('lp-opt-scale') || {}).value) || 2.3;
        studioState.lp.calmEyes = calmEyes;
        studioState.lp.cropDriving = cropDrv;
        if (slot.sharedKey !== 'listening_loop') studioState.lp.drivingMultiplier = multVal;
        studioState.lp.scale = scaleVal;

        lpSubmitJob({
          kind: slot.kind,
          sharedKey: slot.sharedKey,
          qIdx: slot.qIdx,
          level: slot.level,
          slotKey: slot.slotKey,
          filename: slot.filename,
          drivingFile: drvMode === 'file' ? drvFile : null,
          drivingUrl: drvMode === 'existing' ? slot.existingUrl : '',
          cropDriving: cropDrv,
          drivingMultiplier: multVal,
          scale: scaleVal,
          eyeMotionScale: calmEyes ? (slot.sharedKey === 'listening_loop' ? 0.15 : 0.25) : 1.0,
          keepAudio: keepAud,
          autoUpload: autoUp
        });
        return;
      }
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
    lpLoadSavedPrefs();
    studioState.templates = loadLocalTemplates();
    try {
      var params = new URLSearchParams(global.location.search || '');
      var sessParam = params.get('session') || '';
      if (sessParam) {
        studioState.highlightSessionId = sessParam;
        studioState.selectedReviewId = sessParam;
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
      lpCheckHealth(true);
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
