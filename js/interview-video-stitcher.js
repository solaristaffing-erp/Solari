(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var CORE_JS_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js';
  var CORE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.wasm';

  var engineState = {
    worker: null,
    workerBlobUrl: '',
    coreBlobUrl: '',
    wasmBytes: null,
    coreLoaded: false,
    msgSeq: 0,
    pending: {},
    cancelled: false,
    busy: false,
    lastProgressCb: null,
    lastProgressBase: 0,
    lastProgressSpan: 0
  };

  function makeAbortError(msg) {
    var err = new Error(msg || 'Video export cancelled.');
    err.aborted = true;
    return err;
  }

  function sanitizeFilename(name) {
    return String(name || 'Solari_Interview')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'Solari_Interview';
  }

  function formatMmSs(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function buildDirectDownloadUrl(signedPlaybackUrl, filename) {
    var urlStr = String(signedPlaybackUrl || '').trim();
    if (!urlStr) return '';
    var sep = urlStr.indexOf('?') === -1 ? '?' : '&';
    var safe = sanitizeFilename(filename || 'solari_interview.webm');
    return urlStr + sep + 'download=1&filename=' + encodeURIComponent(safe);
  }

  function buildInlineWorkerSource() {
    return [
      "'use strict';",
      'var core = null;',
      'var recentLogs = [];',
      'self.onmessage = async function (ev) {',
      '  var d = ev.data || {};',
      '  var id = d.id;',
      '  var type = d.type;',
      '  var payload = d.payload || {};',
      '  try {',
      "    if (type === 'LOAD') {",
      '      if (!core) {',
      '        importScripts(payload.coreBlobUrl);',
      '        var coreOpts = payload.wasmBinary ? { wasmBinary: payload.wasmBinary } : { mainScriptUrlOrBlob: payload.coreBlobUrl };',
      '        core = await self.createFFmpegCore(coreOpts);',
      '        if (core && typeof core.setLogger === "function") {',
      '          core.setLogger(function (entry) {',
      '            var msg = entry && entry.message ? String(entry.message) : String(entry || "");',
      '            if (msg) {',
      '              recentLogs.push(msg);',
      '              if (recentLogs.length > 15) recentLogs.shift();',
      '            }',
      '          });',
      '        }',
      '        if (core && typeof core.setProgress === "function") {',
      '          core.setProgress(function (p) {',
      '            self.postMessage({ type: "PROGRESS", progress: p && typeof p.progress === "number" ? p.progress : 0 });',
      '          });',
      '        }',
      '      }',
      '      self.postMessage({ id: id, ok: true });',
      '      return;',
      '    }',
      '    if (!core) throw new Error("FFmpeg core is not loaded.");',
      "    if (type === 'WRITE_FILE') {",
      '      core.FS.writeFile(payload.path, payload.data);',
      '      self.postMessage({ id: id, ok: true });',
      '      return;',
      '    }',
      "    if (type === 'EXEC') {",
      '      recentLogs = [];',
      '      if (typeof core.setTimeout === "function") core.setTimeout(payload.timeout || -1);',
      '      core.exec.apply(core, payload.args || []);',
      '      var ret = core.ret;',
      '      var lastLog = recentLogs.length ? recentLogs.slice(-3).join(" | ") : "";',
      '      if (typeof core.reset === "function") core.reset();',
      '      self.postMessage({ id: id, ok: true, ret: ret, lastLog: lastLog });',
      '      return;',
      '    }',
      "    if (type === 'READ_FILE') {",
      '      var raw = core.FS.readFile(payload.path);',
      '      var copy = new Uint8Array(raw.byteLength);',
      '      copy.set(raw);',
      '      self.postMessage({ id: id, ok: true, data: copy }, [copy.buffer]);',
      '      return;',
      '    }',
      "    if (type === 'DELETE_FILE') {",
      '      try { core.FS.unlink(payload.path); } catch (_) {}',
      '      self.postMessage({ id: id, ok: true });',
      '      return;',
      '    }',
      '    throw new Error("Unknown worker command: " + type);',
      '  } catch (err) {',
      '    self.postMessage({ id: id, ok: false, error: (err && err.message) ? err.message : String(err) });',
      '  }',
      '};'
    ].join('\n');
  }

  function resetWorker(reasonError) {
    if (engineState.worker) {
      try { engineState.worker.terminate(); } catch (e) {}
      engineState.worker = null;
    }
    engineState.coreLoaded = false;
    var pendingKeys = Object.keys(engineState.pending);
    for (var i = 0; i < pendingKeys.length; i++) {
      var entry = engineState.pending[pendingKeys[i]];
      delete engineState.pending[pendingKeys[i]];
      if (entry && entry.reject) {
        entry.reject(reasonError || makeAbortError('Video engine stopped.'));
      }
    }
  }

  function ensureWorker() {
    if (engineState.worker) return engineState.worker;
    if (!engineState.workerBlobUrl) {
      var src = buildInlineWorkerSource();
      engineState.workerBlobUrl = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    }
    var w = new Worker(engineState.workerBlobUrl);
    w.onmessage = function (ev) {
      var d = ev.data || {};
      if (d.type === 'LOG') {
        return;
      }
      if (d.type === 'PROGRESS') {
        if (typeof engineState.lastProgressCb === 'function' && engineState.lastProgressSpan > 0) {
          var p = Math.max(0, Math.min(1, Number(d.progress) || 0));
          var pct = Math.min(99, Math.round(engineState.lastProgressBase + p * engineState.lastProgressSpan));
          engineState.lastProgressCb(pct);
        }
        return;
      }
      var id = d.id;
      var entry = engineState.pending[id];
      if (!entry) return;
      delete engineState.pending[id];
      if (d.ok) entry.resolve(d);
      else entry.reject(new Error(d.error || 'FFmpeg worker error'));
    };
    w.onerror = function (err) {
      resetWorker(new Error((err && err.message) || 'FFmpeg worker crashed.'));
    };
    engineState.worker = w;
    return w;
  }

  function sendWorker(type, payload, transfer) {
    if (engineState.cancelled) return Promise.reject(makeAbortError());
    var w = ensureWorker();
    var id = ++engineState.msgSeq;
    return new Promise(function (resolve, reject) {
      engineState.pending[id] = { resolve: resolve, reject: reject };
      try {
        if (transfer && transfer.length) w.postMessage({ id: id, type: type, payload: payload }, transfer);
        else w.postMessage({ id: id, type: type, payload: payload });
      } catch (err) {
        delete engineState.pending[id];
        reject(err);
      }
    });
  }

  function fetchBytesWithProgress(url, onPct) {
    var lastReportedPct = -1;
    var emitPct = function (pct) {
      if (!onPct) return;
      var n = Math.max(0, Math.min(100, Math.round(pct)));
      if (n !== lastReportedPct) {
        lastReportedPct = n;
        onPct(n);
      }
    };
    return fetch(url).then(function (res) {
      if (!res.ok) {
        if (res.status === 403 && String(url || '').indexOf('/api/interviews/media/playback') !== -1) {
          throw new Error('Signed playback URL expired — click "↻ Refresh Playback Links" and try again.');
        }
        throw new Error('Failed to fetch ' + url + ' (HTTP ' + res.status + ')');
      }
      var total = Number(res.headers.get('content-length') || 0);
      if (!res.body || typeof res.body.getReader !== 'function') {
        return res.arrayBuffer().then(function (ab) {
          emitPct(100);
          return new Uint8Array(ab);
        });
      }
      var reader = res.body.getReader();
      var chunks = [];
      var received = 0;
      function pump() {
        if (engineState.cancelled) {
          try { reader.cancel(); } catch (e) {}
          return Promise.reject(makeAbortError());
        }
        return reader.read().then(function (r) {
          if (r.done) {
            var out = new Uint8Array(received);
            var offset = 0;
            for (var i = 0; i < chunks.length; i++) {
              out.set(chunks[i], offset);
              offset += chunks[i].byteLength;
            }
            emitPct(100);
            return out;
          }
          chunks.push(r.value);
          received += r.value.byteLength;
          if (onPct && total > 0) {
            emitPct(Math.min(99, Math.round((received / total) * 100)));
          }
          return pump();
        });
      }
      return pump();
    });
  }

  function ensureCoreLoaded(onProgress) {
    if (engineState.coreLoaded && engineState.worker) {
      return Promise.resolve();
    }
    var chain = Promise.resolve();
    if (!engineState.coreBlobUrl) {
      if (onProgress) onProgress({ stage: 'Downloading video engine…', percent: 2, detail: 'Fetching FFmpeg core script' });
      chain = chain.then(function () {
        return fetchBytesWithProgress(CORE_JS_URL, null).then(function (bytes) {
          engineState.coreBlobUrl = URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' }));
        });
      });
    }
    if (!engineState.wasmBytes) {
      chain = chain.then(function () {
        if (onProgress) onProgress({ stage: 'Downloading video engine (0%)…', percent: 4, detail: 'Cached in your browser for future exports' });
        return fetchBytesWithProgress(CORE_WASM_URL, function (pct) {
          var scaled = 4 + Math.round((pct / 100) * 18);
          if (onProgress) onProgress({ stage: 'Downloading video engine (' + pct + '%)…', percent: scaled, detail: 'Cached in your browser for future exports' });
        }).then(function (bytes) {
          engineState.wasmBytes = bytes;
        });
      });
    }
    return chain.then(function () {
      if (onProgress) onProgress({ stage: 'Initializing video engine…', percent: 23, detail: 'Starting local WebAssembly encoder' });
      var wasmCopy = new Uint8Array(engineState.wasmBytes.byteLength);
      wasmCopy.set(engineState.wasmBytes);
      return sendWorker('LOAD', {
        coreBlobUrl: engineState.coreBlobUrl,
        wasmBinary: wasmCopy
      }, [wasmCopy.buffer]).then(function () {
        engineState.coreLoaded = true;
      });
    });
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    var words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (!words.length) return [];
    var lines = [];
    var current = '';
    for (var i = 0; i < words.length; i++) {
      var word = words[i];
      var candidate = current ? (current + ' ' + word) : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          if (lines.length === maxLines) {
            var last = lines[maxLines - 1];
            while (last.length > 3 && ctx.measureText(last + '…').width > maxWidth) {
              last = last.slice(0, -1).trim();
            }
            lines[maxLines - 1] = last + '…';
            return lines;
          }
          current = word;
        } else {
          var clipped = word;
          while (clipped.length > 3 && ctx.measureText(clipped + '…').width > maxWidth) {
            clipped = clipped.slice(0, -1);
          }
          lines.push(clipped + '…');
          if (lines.length === maxLines) return lines;
          current = '';
        }
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    return lines;
  }

  function drawSolariCardBackground(ctx, w, h) {
    var grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.55, '#1e293b');
    grad.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle geometric accent glow
    var rad = ctx.createRadialGradient(w * 0.85, h * 0.18, 12, w * 0.85, h * 0.18, 220);
    rad.addColorStop(0, 'rgba(99, 102, 241, 0.28)');
    rad.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);

    var rad2 = ctx.createRadialGradient(w * 0.1, h * 0.9, 10, w * 0.1, h * 0.9, 190);
    rad2.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
    rad2.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = rad2;
    ctx.fillRect(0, 0, w, h);

    // Top accent bar
    var barGrad = ctx.createLinearGradient(0, 0, w, 0);
    barGrad.addColorStop(0, '#38bdf8');
    barGrad.addColorStop(0.5, '#6366f1');
    barGrad.addColorStop(1, '#a855f7');
    ctx.fillStyle = barGrad;
    ctx.fillRect(0, 0, w, 5);
  }

  function canvasToPngBytes(canvas) {
    return new Promise(function (resolve, reject) {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(function (blob) {
          if (!blob) return reject(new Error('Failed to render title card image.'));
          blob.arrayBuffer().then(function (ab) {
            resolve(new Uint8Array(ab));
          }, reject);
        }, 'image/png');
      } else {
        try {
          var dataUrl = canvas.toDataURL('image/png');
          var bin = atob(dataUrl.split(',')[1]);
          var arr = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          resolve(arr);
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  function renderIntroCoverCardPng(session, totalQuestions) {
    var w = 640;
    var h = 360;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    drawSolariCardBackground(ctx, w, h);

    // Inner glass frame
    drawRoundedRect(ctx, 28, 28, w - 56, h - 56, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Kicker
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText('SOLARI STAFFING  ·  INITIAL AI INTERVIEW', 56, 56);

    // Candidate Name
    var candName = (session && (session.candidate_name || session.candidateName)) || 'Candidate';
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var nameLines = wrapLines(ctx, candName, w - 112, 2);
    var ny = 92;
    for (var i = 0; i < nameLines.length; i++) {
      ctx.fillText(nameLines[i], 56, ny);
      ny += 38;
    }

    // Role / Client / Level pill
    var roleTxt = (session && (session.role_applied || session.roleApplied)) || 'Initial Screening';
    var clientTxt = (session && session.client) || 'Solari Staffing';
    var lvlTxt = String((session && session.level) || 'agent').toUpperCase();
    var pillLabel = roleTxt + '  ·  ' + clientTxt + '  ·  ' + lvlTxt;
    ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var pillW = Math.min(w - 112, ctx.measureText(pillLabel).width + 28);
    var pillY = Math.max(158, ny + 12);
    drawRoundedRect(ctx, 56, pillY, pillW, 30, 15);
    ctx.fillStyle = 'rgba(99, 102, 241, 0.24)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(129, 140, 248, 0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#e0e7ff';
    var clippedPill = wrapLines(ctx, pillLabel, pillW - 24, 1)[0] || pillLabel;
    ctx.fillText(clippedPill, 70, pillY + 8);

    // Bottom metadata strip
    var dateRaw = (session && (session.completed_at || session.started_at || session.created_at)) || '';
    var dateLabel = '';
    if (dateRaw) {
      var dt = new Date(dateRaw);
      if (!isNaN(dt.getTime())) {
        dateLabel = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
    var metaParts = [];
    if (dateLabel) metaParts.push(dateLabel);
    metaParts.push(totalQuestions + ' Question' + (totalQuestions === 1 ? '' : 's'));
    var score = session && session.overall_score != null ? Number(session.overall_score) : null;
    if (score != null && !isNaN(score)) {
      metaParts.push('AI Score: ' + score.toFixed(1) + ' / 5.0');
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.beginPath();
    ctx.moveTo(56, h - 84);
    ctx.lineTo(w - 56, h - 84);
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(metaParts.join('   •   '), 56, h - 66);

    ctx.fillStyle = '#64748b';
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Full Interview Recording', w - 56, h - 65);
    ctx.textAlign = 'left';

    return canvasToPngBytes(canvas);
  }

  function renderQuestionTitleCardPng(index1Based, totalQuestions, topic, questionText, durationSec) {
    var w = 640;
    var h = 360;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    drawSolariCardBackground(ctx, w, h);

    // Inner glass frame
    drawRoundedRect(ctx, 28, 28, w - 56, h - 56, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // QUESTION X OF N badge
    var badgeTxt = 'QUESTION ' + index1Based + ' OF ' + totalQuestions;
    ctx.font = '800 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var bw = ctx.measureText(badgeTxt).width + 24;
    drawRoundedRect(ctx, 56, 52, bw, 26, 13);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.textBaseline = 'top';
    ctx.fillText(badgeTxt, 68, 59);

    // Topic heading
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var topicLines = wrapLines(ctx, topic || ('Question ' + index1Based), w - 112, 2);
    var ty = 94;
    for (var i = 0; i < topicLines.length; i++) {
      ctx.fillText(topicLines[i], 56, ty);
      ty += 30;
    }

    // Question prompt
    if (questionText) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '400 15.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      var qLines = wrapLines(ctx, questionText, w - 112, 5);
      var qy = ty + 14;
      for (var j = 0; j < qLines.length; j++) {
        ctx.fillText(qLines[j], 56, qy);
        qy += 23;
      }
    }

    // Bottom duration pill
    var durLabel = 'Recorded Answer: ' + formatMmSs(durationSec || 0);
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var dw = ctx.measureText(durLabel).width + 24;
    drawRoundedRect(ctx, 56, h - 78, dw, 28, 14);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(durLabel, 68, h - 70);

    ctx.fillStyle = '#64748b';
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Solari Staffing', w - 56, h - 70);
    ctx.textAlign = 'left';

    return canvasToPngBytes(canvas);
  }

  function renderMissingClipSlatePng(index1Based, totalQuestions, topic, reasonText) {
    var w = 640;
    var h = 360;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    drawSolariCardBackground(ctx, w, h);

    drawRoundedRect(ctx, 28, 28, w - 56, h - 56, 16);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    var badgeTxt = 'RECORDING UNAVAILABLE  ·  Q' + index1Based + ' OF ' + totalQuestions;
    ctx.font = '800 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var bw = ctx.measureText(badgeTxt).width + 24;
    drawRoundedRect(ctx, 56, 56, bw, 26, 13);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.textBaseline = 'top';
    ctx.fillText(badgeTxt, 68, 63);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var topicLines = wrapLines(ctx, topic || ('Question ' + index1Based), w - 112, 2);
    var ty = 104;
    for (var i = 0; i < topicLines.length; i++) {
      ctx.fillText(topicLines[i], 56, ty);
      ty += 30;
    }

    ctx.fillStyle = '#fde68a';
    ctx.font = '500 15.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    var rLines = wrapLines(ctx, reasonText || 'No audio/video was captured for this question. Continuing to next response…', w - 112, 3);
    var ry = ty + 18;
    for (var j = 0; j < rLines.length; j++) {
      ctx.fillText(rLines[j], 56, ry);
      ry += 24;
    }

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 11.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText('Continuing to next question…', 56, h - 72);

    ctx.fillStyle = '#64748b';
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('Solari Staffing', w - 56, h - 72);
    ctx.textAlign = 'left';

    return canvasToPngBytes(canvas);
  }

  function encodeStillPngToTs(pngBytes, pngName, outTsName, durationSec) {
    var dur = String(durationSec || 3);
    return sendWorker('WRITE_FILE', { path: pngName, data: pngBytes }, [pngBytes.buffer])
      .then(function () {
        return sendWorker('EXEC', {
          args: [
            '-loop', '1', '-framerate', '24', '-t', dur, '-i', pngName,
            '-f', 'lavfi', '-t', dur, '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
            '-vf', 'scale=640:360,format=yuv420p',
            '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25', '-r', '24', '-g', '48',
            '-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2',
            '-shortest', '-f', 'mpegts', outTsName
          ]
        });
      })
      .then(function (res) {
        return sendWorker('DELETE_FILE', { path: pngName }).then(function () {
          if (res.ret !== 0) {
            throw new Error('Failed to encode title card (' + outTsName + ', code ' + res.ret + (res.lastLog ? (': ' + res.lastLog) : '') + ')');
          }
        });
      });
  }

  function transcodeClipToTs(clipBytes, inName, outTsName) {
    return sendWorker('WRITE_FILE', { path: inName, data: clipBytes }, [clipBytes.buffer])
      .then(function () {
        return sendWorker('EXEC', {
          args: [
            '-i', inName,
            '-vf', 'scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2:color=#0f172a,fps=24,format=yuv420p',
            '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25', '-r', '24', '-g', '48',
            '-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2',
            '-f', 'mpegts', outTsName
          ]
        });
      })
      .then(function (res) {
        if (res.ret === 0) return res;
        // Fallback for audio-less (video-only) clips: inject silent stereo AAC track
        return sendWorker('EXEC', {
          args: [
            '-i', inName,
            '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
            '-map', '0:v:0', '-map', '1:a:0',
            '-vf', 'scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2:color=#0f172a,fps=24,format=yuv420p',
            '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '25', '-r', '24', '-g', '48',
            '-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2',
            '-shortest', '-f', 'mpegts', outTsName
          ]
        });
      })
      .then(function (res) {
        return sendWorker('DELETE_FILE', { path: inName }).then(function () {
          if (res.ret !== 0) {
            throw new Error('Failed to transcode clip (' + inName + ', code ' + res.ret + (res.lastLog ? (': ' + res.lastLog) : '') + ')');
          }
        });
      });
  }

  function triggerBlobDownload(bytes, filename, mimeType) {
    var blob = new Blob([bytes], { type: mimeType || 'video/mp4' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    global.setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 60000);
    return { filename: filename, sizeBytes: blob.size };
  }

  function cancel() {
    engineState.cancelled = true;
    engineState.busy = false;
    resetWorker(makeAbortError('Video export cancelled.'));
  }

  function stitchAndDownloadInterview(options) {
    if (engineState.busy) {
      return Promise.reject(new Error('Another video export is already in progress.'));
    }
    var opts = options || {};
    var session = opts.session || {};
    var template = opts.template || {};
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};

    var questions = Array.isArray(template.questions) ? template.questions : [];
    var rawResps = Array.isArray(session.responses) ? session.responses : [];
    var playable = rawResps
      .filter(function (r) { return r && r.playback_url; })
      .slice()
      .sort(function (a, b) { return (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0); });

    if (!playable.length) {
      return Promise.reject(new Error('No recorded answer clips available to stitch.'));
    }

    engineState.cancelled = false;
    engineState.busy = true;
    var tempFiles = [];
    var segFiles = [];
    var skippedQuestions = [];
    var safeCand = sanitizeFilename(session.candidate_name || session.candidateName || 'Candidate');
    var outputFilename = safeCand + '_Full_Interview.mp4';

    var report = function (stage, percent, detail) {
      onProgress({
        stage: stage,
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        detail: detail || ''
      });
    };

    var cleanupAll = function () {
      if (!engineState.worker || !engineState.coreLoaded) return Promise.resolve();
      var uniq = tempFiles.concat(segFiles, ['concat.txt', 'full_interview.mp4']);
      var chain = Promise.resolve();
      uniq.forEach(function (f) {
        chain = chain.then(function () {
          return sendWorker('DELETE_FILE', { path: f }).catch(function () {});
        });
      });
      return chain;
    };

    return ensureCoreLoaded(onProgress)
      .then(function () {
        if (engineState.cancelled) throw makeAbortError();
        report('Rendering intro cover card…', 25, 'Solari Staffing branded cover (3s)');
        return renderIntroCoverCardPng(session, playable.length).then(function (pngBytes) {
          var coverTs = 'seg_00_cover.ts';
          segFiles.push(coverTs);
          return encodeStillPngToTs(pngBytes, 'cover.png', coverTs, 3);
        });
      })
      .then(function () {
        var total = playable.length;
        var spanTotal = 66; // 26% -> 92%
        var perItem = spanTotal / total;
        var chain = Promise.resolve();

        playable.forEach(function (resp, idx) {
          chain = chain.then(function () {
            if (engineState.cancelled) throw makeAbortError();
            var num = idx + 1;
            var pad = String(num).padStart(2, '0');
            var basePct = 26 + idx * perItem;
            var qObj = questions.find(function (q) {
              return q && (q.id === resp.question_id || Number(q.sortOrder || q.sort_order) === Number(resp.sort_order));
            }) || null;
            var qTopic = (qObj && qObj.topic) || ('Question ' + (resp.sort_order || num));
            var qText = (qObj && (qObj.questionText || qObj.question_text)) || '';
            var cardTs = 'seg_' + pad + '_card.ts';
            var ansTs = 'seg_' + pad + '_ans.ts';
            var ext = (String(resp.content_type || '').indexOf('mp4') !== -1) ? 'mp4' : 'webm';
            var inName = 'in_' + pad + '.' + ext;

            report(
              'Adding Question ' + num + ' of ' + total + ' title card…',
              basePct,
              qTopic
            );
            return renderQuestionTitleCardPng(
              num,
              total,
              qTopic,
              qText,
              resp.duration_seconds || 0
            ).then(function (pngBytes) {
              segFiles.push(cardTs);
              return encodeStillPngToTs(pngBytes, 'card_' + pad + '.png', cardTs, 3);
            }).then(function () {
              if (engineState.cancelled) throw makeAbortError();
              var knownEmpty = (resp.size_bytes != null && Number(resp.size_bytes) === 0);
              if (knownEmpty) {
                return new Uint8Array(0);
              }
              report(
                'Downloading Question ' + num + ' of ' + total + ' clip…',
                basePct + perItem * 0.2,
                qTopic
              );
              return fetchBytesWithProgress(resp.playback_url, function (pct) {
                report(
                  'Downloading Question ' + num + ' of ' + total + ' (' + pct + '%)…',
                  basePct + perItem * 0.2 + (pct / 100) * perItem * 0.25,
                  qTopic
                );
              });
            }).then(function (clipBytes) {
              if (engineState.cancelled) throw makeAbortError();
              var qLbl = 'Q' + (resp.sort_order || num);
              var encodeFallbackSlate = function (reasonMsg) {
                skippedQuestions.push(qLbl);
                report(
                  'Question ' + num + ' unavailable — inserting notice card…',
                  basePct + perItem * 0.65,
                  qTopic
                );
                return ensureCoreLoaded(onProgress).then(function () {
                  return renderMissingClipSlatePng(num, total, qTopic, reasonMsg);
                }).then(function (slatePng) {
                  return encodeStillPngToTs(slatePng, 'slate_' + pad + '.png', ansTs, 2.5);
                });
              };

              segFiles.push(ansTs);
              if (!clipBytes || clipBytes.byteLength < 512) {
                return encodeFallbackSlate('No audio/video was captured for this question (0 KB). Continuing to next response…');
              }

              report(
                'Encoding Question ' + num + ' of ' + total + '…',
                basePct + perItem * 0.48,
                qTopic + ' · Normalizing to 640×360 H.264/AAC'
              );
              engineState.lastProgressBase = basePct + perItem * 0.48;
              engineState.lastProgressSpan = perItem * 0.48;
              engineState.lastProgressCb = function (pctVal) {
                report('Encoding Question ' + num + ' of ' + total + '…', pctVal, qTopic);
              };
              return transcodeClipToTs(clipBytes, inName, ansTs).then(function () {
                engineState.lastProgressCb = null;
                engineState.lastProgressSpan = 0;
              }).catch(function (err) {
                engineState.lastProgressCb = null;
                engineState.lastProgressSpan = 0;
                if (engineState.cancelled || (err && err.aborted)) throw err;
                if (global.console && typeof global.console.warn === 'function') {
                  global.console.warn('[Solari Video Stitcher] Skipping corrupt clip ' + qLbl + ':', err);
                }
                return sendWorker('DELETE_FILE', { path: inName }).catch(function () {}).then(function () {
                  return encodeFallbackSlate('Recorded clip could not be decoded and was skipped. Continuing to next response…');
                });
              });
            });
          });
        });

        return chain;
      })
      .then(function () {
        if (engineState.cancelled) throw makeAbortError();
        report('Combining all segments into MP4…', 93, 'Lossless MPEG-TS → MP4 muxing');
        var concatContent = segFiles.map(function (f) { return "file '" + f + "'"; }).join('\n') + '\n';
        var concatBytes = new TextEncoder().encode(concatContent);
        return sendWorker('WRITE_FILE', { path: 'concat.txt', data: concatBytes }, [concatBytes.buffer])
          .then(function () {
            return sendWorker('EXEC', {
              args: [
                '-f', 'concat', '-safe', '0', '-i', 'concat.txt',
                '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart',
                'full_interview.mp4'
              ]
            });
          })
          .then(function (res) {
            if (res.ret !== 0) {
              throw new Error('Final MP4 muxing failed (code ' + res.ret + (res.lastLog ? (': ' + res.lastLog) : '') + ').');
            }
          });
      })
      .then(function () {
        if (engineState.cancelled) throw makeAbortError();
        report('Preparing download…', 98, outputFilename);
        return sendWorker('READ_FILE', { path: 'full_interview.mp4' });
      })
      .then(function (readRes) {
        var dlInfo = triggerBlobDownload(readRes.data, outputFilename, 'video/mp4');
        var skipNote = skippedQuestions.length ? (' · Notice cards used for: ' + skippedQuestions.join(', ')) : '';
        report('Complete! Download started.', 100, outputFilename + ' (' + (dlInfo.sizeBytes / (1024 * 1024)).toFixed(1) + ' MB)' + skipNote);
        return Object.assign({}, dlInfo, { skippedQuestions: skippedQuestions.slice() });
      })
      .finally(function () {
        engineState.lastProgressCb = null;
        engineState.lastProgressSpan = 0;
        engineState.busy = false;
        return cleanupAll().catch(function () {});
      });
  }

  Solari.InterviewVideoStitcher = {
    stitchAndDownloadInterview: stitchAndDownloadInterview,
    buildDirectDownloadUrl: buildDirectDownloadUrl,
    sanitizeFilename: sanitizeFilename,
    cancel: cancel
  };
})(window);
