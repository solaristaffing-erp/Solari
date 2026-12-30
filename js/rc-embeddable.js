/* Solari Staffing ERP — Zero-Install Auto-Activated RingCentral Embeddable Listener
 * Mounts a single persistent RingCentral Embeddable iframe outside #view-container
 * whenever an agent opens Operations Hub so active calls/OAuth survive re-renders.
 * Listens strictly to postMessage events from apps.ringcentral.com / ringcentral.github.io.
 */
(function (global) {
  'use strict';

  var Solari = global.Solari = global.Solari || {};
  var HOST_ID = 'solari-rc-embed-host';
  var IFRAME_ID = 'solari-rc-embed-iframe';
  var ALLOWED_ORIGINS = {
    'https://apps.ringcentral.com': true,
    'https://ringcentral.github.io': true
  };

  var rcState = {
    mounted: false,
    drawerOpen: false,
    loggedIn: false,
    loginNumber: '',
    onCall: false,
    callState: '',
    activeNumber: '',
    direction: '',
    callStartedAt: 0,
    lastEventAt: 0,
    lastHeartbeatSentAt: 0,
    recentCalls: [],
    error: ''
  };

  function getConfig() {
    var st = Solari.Store && Solari.Store.getState ? Solari.Store.getState() : null;
    var cfg = (st && st.integrations && st.integrations.ringCentral) || {};
    return {
      enabled: cfg.enabled !== false,
      autoActivateOnOpsHub: cfg.autoActivateOnOpsHub !== false,
      clientId: String(cfg.clientId || '').trim()
    };
  }

  function buildEmbedUrl() {
    var cfg = getConfig();
    var base = 'https://apps.ringcentral.com/integration/ringcentral-embeddable/latest/app.html';
    var params = [
      'newAdapterUI=1',
      'disableCallWithSoftphone=0',
      'enableFromNumberSetting=1',
      'defaultCallWith=browser',
      'prefix=solari-rc'
    ];
    if (cfg.clientId) {
      params.push('clientId=' + encodeURIComponent(cfg.clientId));
    }
    return base + '?' + params.join('&');
  }

  function escapeHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cleanPhone(num) {
    return String(num || '').replace(/[^\d+]/g, '');
  }

  function extractPhone(obj) {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    return String(obj.phoneNumber || obj.extensionNumber || obj.name || '').trim();
  }

  function syncTelemetry(force, extra) {
    var now = Date.now();
    if (!force && now - rcState.lastHeartbeatSentAt < 12000) return;
    rcState.lastHeartbeatSentAt = now;
    if (Solari.Store && typeof Solari.Store.recordRingCentralTelemetry === 'function') {
      var patch = {
        connected: Boolean(rcState.loggedIn),
        onCall: Boolean(rcState.onCall),
        status: rcState.onCall ? ('On Call' + (rcState.direction ? ' (' + rcState.direction + ')' : '')) : (rcState.loggedIn ? 'Available' : 'Signed Out'),
        loginNumber: rcState.loginNumber || '',
        activeNumber: rcState.activeNumber || '',
        direction: rcState.direction || '',
        callStartedAt: rcState.callStartedAt || 0,
        lastEventAt: rcState.lastEventAt || now
      };
      if (extra && typeof extra === 'object') {
        Object.keys(extra).forEach(function (k) { patch[k] = extra[k]; });
      }
      Solari.Store.recordRingCentralTelemetry(patch);
    }
  }

  function updateDomUi() {
    var host = document.getElementById(HOST_ID);
    if (host) {
      host.classList.toggle('is-open', Boolean(rcState.drawerOpen));
      var hdrStatus = document.getElementById('solari-rc-hdr-status');
      if (hdrStatus) {
        hdrStatus.textContent = rcState.onCall
          ? ('On Call · ' + (rcState.activeNumber || 'Active'))
          : (rcState.loggedIn ? ('Live' + (rcState.loginNumber ? ' · ' + rcState.loginNumber : '')) : 'Sign In Required');
      }
      var dot = document.getElementById('solari-rc-dot');
      if (dot) {
        dot.style.background = rcState.onCall ? '#ef4444' : (rcState.loggedIn ? '#10b981' : '#f59e0b');
      }
      var toggleLabel = document.getElementById('solari-rc-bar-label');
      if (toggleLabel) {
        toggleLabel.textContent = rcState.onCall
          ? ('RC On Call' + (rcState.activeNumber ? ' · ' + rcState.activeNumber : ''))
          : (rcState.loggedIn ? 'RC Listener Live' : 'RingCentral: Sign In to Activate Listener');
      }
    }
    var pills = document.querySelectorAll('[data-rc-pill-live="1"]');
    pills.forEach(function (el) {
      el.classList.toggle('is-live', Boolean(rcState.loggedIn));
      el.classList.toggle('is-oncall', Boolean(rcState.onCall));
      el.classList.toggle('is-signin', !rcState.loggedIn && !rcState.onCall);
      var lbl = el.querySelector('.rc-pill-label');
      if (lbl) {
        lbl.textContent = rcState.onCall
          ? ('RC On Call' + (rcState.activeNumber ? ' · ' + rcState.activeNumber : ''))
          : (rcState.loggedIn ? 'RC Live' : 'Activate RC Login');
      }
    });
  }

  function injectStyles() {
    if (document.getElementById('solari-rc-styles')) return;
    var st = document.createElement('style');
    st.id = 'solari-rc-styles';
    st.textContent = [
      '#' + HOST_ID + ' { position: fixed; left: 78px; bottom: 14px; z-index: 940; display: flex; flex-direction: column; align-items: flex-start; font-family: inherit; pointer-events: none; }',
      '#' + HOST_ID + ' > * { pointer-events: auto; }',
      '#' + HOST_ID + ' .rc-drawer-shell { width: 320px; height: 500px; background: var(--surface, #fff); border: 1px solid var(--border, #d1d5db); border-radius: 12px; box-shadow: 0 18px 42px rgba(15, 23, 42, 0.24); overflow: hidden; display: flex; flex-direction: column; margin-bottom: 8px; transition: opacity .16s ease, transform .16s ease; }',
      '#' + HOST_ID + ':not(.is-open) .rc-drawer-shell { opacity: 0; pointer-events: none; transform: translateY(10px); position: fixed; left: -9999px; bottom: -9999px; }',
      '#' + HOST_ID + ' .rc-drawer-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; background: #0f172a; color: #f8fafc; font-size: 12px; font-weight: 700; }',
      '#' + HOST_ID + ' .rc-drawer-hdr button { background: rgba(255,255,255,.12); color: #fff; border: 0; border-radius: 6px; padding: 2px 8px; font-size: 11px; cursor: pointer; font-weight: 600; }',
      '#' + HOST_ID + ' .rc-drawer-hdr button:hover { background: rgba(255,255,255,.22); }',
      '#' + HOST_ID + ' iframe { width: 100%; height: 100%; border: 0; flex: 1; background: #fff; }',
      '#' + HOST_ID + ' .rc-mini-bar { display: inline-flex; align-items: center; gap: 7px; padding: 6px 12px; border-radius: 999px; border: 1px solid var(--border, #cbd5e1); background: var(--surface, #fff); color: var(--text, #0f172a); font-size: 11.5px; font-weight: 700; box-shadow: 0 4px 16px rgba(15,23,42,.12); cursor: pointer; }',
      '#' + HOST_ID + ' .rc-mini-bar:hover { border-color: #2563eb; }',
      '.rc-live-dot { width: 8px; height: 8px; border-radius: 999px; background: #f59e0b; display: inline-block; flex-shrink: 0; }',
      '.rc-top-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; border: 1px solid #cbd5e1; background: #f8fafc; color: #334155; cursor: pointer; white-space: nowrap; }',
      '.rc-top-pill.is-live { border-color: #6ee7b7; background: #ecfdf5; color: #065f46; }',
      '.rc-top-pill.is-oncall { border-color: #fca5a5; background: #fef2f2; color: #991b1b; }',
      '.rc-top-pill.is-signin { border-color: #fcd34d; background: #fffbeb; color: #92400e; }',
      '.rc-top-pill .rc-dot-sm { width: 7px; height: 7px; border-radius: 999px; background: #f59e0b; display: inline-block; }',
      '.rc-top-pill.is-live .rc-dot-sm { background: #10b981; }',
      '.rc-top-pill.is-oncall .rc-dot-sm { background: #ef4444; }',
      '@media (max-width: 768px) { #' + HOST_ID + ' { left: 12px; bottom: 68px; } #' + HOST_ID + ' .rc-drawer-shell { width: calc(100vw - 24px); max-width: 340px; height: 460px; } }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function handleWindowMessage(e) {
    if (!e || !ALLOWED_ORIGINS[e.origin]) return;
    var data = e.data;
    if (!data || typeof data !== 'object' || !data.type) return;
    var t = String(data.type);
    rcState.lastEventAt = Date.now();

    if (t === 'rc-login-status-notify') {
      rcState.loggedIn = Boolean(data.loggedIn);
      if (data.loginNumber) rcState.loginNumber = String(data.loginNumber);
      if (!rcState.loggedIn) {
        rcState.onCall = false;
        rcState.activeNumber = '';
      }
      updateDomUi();
      syncTelemetry(true);
      if (rcState.loggedIn && Solari.Store && typeof Solari.Store.pingArsRingCentral === 'function') {
        Solari.Store.pingArsRingCentral();
      }
    } else if (t === 'rc-call-ring-notify' || t === 'rc-call-start-notify' || t === 'rc-active-call-notify') {
      var call = data.call || {};
      var dir = String(call.direction || '').trim();
      var num = dir.toLowerCase() === 'inbound'
        ? (extractPhone(call.from) || extractPhone(call.fromNumber))
        : (extractPhone(call.to) || extractPhone(call.toNumber) || extractPhone(call.from));
      rcState.onCall = true;
      rcState.callState = String(call.telephonyStatus || (t === 'rc-call-ring-notify' ? 'Ringing' : 'Connected'));
      rcState.direction = dir;
      rcState.activeNumber = num;
      if (!rcState.callStartedAt) rcState.callStartedAt = Number(call.startTime || Date.now());
      updateDomUi();
      syncTelemetry(true);
      if (Solari.Store && typeof Solari.Store.pingArsRingCentral === 'function') {
        Solari.Store.pingArsRingCentral();
      }
    } else if (t === 'rc-call-end-notify') {
      var endCall = data.call || {};
      var startedAt = Number(endCall.startTime || rcState.callStartedAt || Date.now());
      var endedAt = Date.now();
      var durSec = Math.max(0, Math.round((endedAt - startedAt) / 1000));
      var endDir = String(endCall.direction || rcState.direction || '');
      var endNum = endDir.toLowerCase() === 'inbound'
        ? (extractPhone(endCall.from) || rcState.activeNumber)
        : (extractPhone(endCall.to) || rcState.activeNumber);
      var callRec = {
        id: String(endCall.id || ('rc-' + endedAt)),
        direction: endDir || 'Outbound',
        number: endNum || '',
        startedAt: startedAt,
        endedAt: endedAt,
        durationSec: durSec
      };
      rcState.recentCalls.unshift(callRec);
      if (rcState.recentCalls.length > 25) rcState.recentCalls.length = 25;
      rcState.onCall = false;
      rcState.callState = '';
      rcState.activeNumber = '';
      rcState.direction = '';
      rcState.callStartedAt = 0;
      updateDomUi();
      syncTelemetry(true, { lastCall: callRec });
      if (Solari.Store && typeof Solari.Store.pingArsRingCentral === 'function') {
        Solari.Store.pingArsRingCentral();
      }
    }
  }

  function ensureActive() {
    if (global.SOLARI_CHAT_POPOUT || global.SOLARI_QA_RUNNING) return false;
    var cfg = getConfig();
    if (!cfg.enabled || !cfg.autoActivateOnOpsHub) return false;
    injectStyles();
    if (rcState.mounted && document.getElementById(HOST_ID)) {
      updateDomUi();
      return true;
    }
    var host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('aria-live', 'polite');
      host.innerHTML =
        '<div class="rc-drawer-shell">' +
          '<div class="rc-drawer-hdr">' +
            '<span style="display:flex;align-items:center;gap:6px;"><span class="rc-live-dot" id="solari-rc-dot"></span><span>RingCentral · <span id="solari-rc-hdr-status">Connecting…</span></span></span>' +
            '<button type="button" id="solari-rc-minimize-btn" title="Minimize (keeps listener active)">— Hide</button>' +
          '</div>' +
          '<iframe id="' + IFRAME_ID + '" allow="microphone; autoplay; clipboard-write; display-capture" referrerpolicy="origin" title="RingCentral Phone &amp; Call Listener" src="' + escapeHtml(buildEmbedUrl()) + '"></iframe>' +
        '</div>' +
        '<button type="button" class="rc-mini-bar" id="solari-rc-bar-btn" title="Open RingCentral Embeddable Phone &amp; Call Listener">' +
          '<span>📞</span><span id="solari-rc-bar-label">RingCentral: Sign In to Activate Listener</span>' +
        '</button>';
      document.body.appendChild(host);
      var minBtn = document.getElementById('solari-rc-minimize-btn');
      if (minBtn) minBtn.addEventListener('click', function () { toggleDrawer(false); });
      var barBtn = document.getElementById('solari-rc-bar-btn');
      if (barBtn) barBtn.addEventListener('click', function () { toggleDrawer(); });
    }
    if (!rcState.mounted) {
      global.addEventListener('message', handleWindowMessage);
      rcState.mounted = true;
      // Keep periodic presence heartbeat alive while RC stays logged in
      setInterval(function () {
        if (rcState.loggedIn || rcState.onCall) syncTelemetry(false);
      }, 60000);
    }
    updateDomUi();
    return true;
  }

  function toggleDrawer(forceOpen) {
    ensureActive();
    rcState.drawerOpen = typeof forceOpen === 'boolean' ? forceOpen : !rcState.drawerOpen;
    updateDomUi();
    return rcState.drawerOpen;
  }

  function openLogin() {
    return toggleDrawer(true);
  }

  function dialNumber(rawPhone) {
    var cleaned = cleanPhone(rawPhone);
    ensureActive();
    toggleDrawer(true);
    var frame = document.getElementById(IFRAME_ID);
    if (!frame || !frame.contentWindow) return false;
    if (!cleaned) {
      if (Solari.UI && Solari.UI.showToast) Solari.UI.showToast('Enter a valid phone number before dialing.');
      return false;
    }
    try {
      frame.contentWindow.postMessage({
        type: 'rc-adapter-new-call',
        phoneNumber: cleaned,
        toCall: true
      }, 'https://apps.ringcentral.com');
      if (Solari.UI && Solari.UI.showToast) Solari.UI.showToast('Dialing ' + cleaned + ' in RingCentral…');
      return true;
    } catch (_e) {
      return false;
    }
  }

  function getStatus() {
    return {
      mounted: rcState.mounted,
      drawerOpen: rcState.drawerOpen,
      loggedIn: rcState.loggedIn,
      loginNumber: rcState.loginNumber,
      onCall: rcState.onCall,
      activeNumber: rcState.activeNumber,
      direction: rcState.direction,
      recentCalls: rcState.recentCalls.slice()
    };
  }

  function renderTopPill() {
    var cls = rcState.onCall ? 'is-oncall' : (rcState.loggedIn ? 'is-live' : 'is-signin');
    var label = rcState.onCall
      ? ('RC On Call' + (rcState.activeNumber ? ' · ' + escapeHtml(rcState.activeNumber) : ''))
      : (rcState.loggedIn ? 'RC Live' : 'Activate RC Login');
    return '<button type="button" class="rc-top-pill ' + cls + '" data-action="rc-toggle-drawer" data-rc-pill-live="1" title="Zero-install RingCentral listener (auto-activated in Operations Hub). Click to open/minimize dialer.">' +
      '<span class="rc-dot-sm"></span>' +
      '<span>📞</span>' +
      '<span class="rc-pill-label">' + label + '</span>' +
    '</button>';
  }

  Solari.RingCentral = {
    ensureActive: ensureActive,
    toggleDrawer: toggleDrawer,
    openLogin: openLogin,
    dialNumber: dialNumber,
    getStatus: getStatus,
    renderTopPill: renderTopPill
  };
})(window);
