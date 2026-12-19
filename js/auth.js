(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var LOCAL_PK_STORAGE_KEY = 'solari_clerk_publishable_key';
  var clerkInstance = null;
  var lastSyncedClerkUserId = null;
  var scriptLoadPromise = null;
  var userButtonMounted = false;
  var signInMounted = false;
  var signUpMounted = false;
  var authMode = (global.location && global.location.search && global.location.search.indexOf('__clerk_ticket=') !== -1)
    ? 'signup'
    : 'signin';
  var listenerBound = false;
  var syncPollTimer = null;
  var cfCurrentUser = null;
  var signedOutConfirmTimer = null;
  var userInitiatedSignOut = false;
  var lastSignedInProfile = null;
  var wakeListenersBound = false;

  function getAuthProvider() {
    var raw = (global.SOLARI_AUTH_PROVIDER || 'clerk').toString().trim().toLowerCase();
    return raw === 'cloudflare' ? 'cloudflare' : 'clerk';
  }

  function getJwtExpSec(jwt) {
    try {
      var parts = String(jwt || '').split('.');
      if (parts.length !== 3) return 0;
      var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var payload = JSON.parse(global.atob(b64));
      return Number(payload && payload.exp) || 0;
    } catch (e) {
      return 0;
    }
  }

  function getSessionToken(options) {
    if (getAuthProvider() === 'cloudflare') {
      return Promise.resolve(cfCurrentUser ? 'cf-access-cookie' : null);
    }
    if (clerkInstance && clerkInstance.session && typeof clerkInstance.session.getToken === 'function') {
      var force = Boolean(options && options.forceRefresh);
      var prom = force ? clerkInstance.session.getToken({ skipCache: true }) : clerkInstance.session.getToken();
      return Promise.resolve(prom).then(function (tok) {
        var expSec = tok && tok !== 'cf-access-cookie' ? getJwtExpSec(tok) : 0;
        var nowSec = Math.floor(Date.now() / 1000);
        if (force) {
          if (tok && tok !== 'cf-access-cookie' && (!expSec || (expSec - nowSec) >= 10)) {
            return tok;
          }
          var touchProm = typeof clerkInstance.session.touch === 'function'
            ? Promise.resolve(clerkInstance.session.touch()).catch(function () {})
            : Promise.resolve();
          return touchProm.then(function () {
            return new Promise(function (resolve) { global.setTimeout(resolve, 350); });
          }).then(function () {
            return clerkInstance.session.getToken({ skipCache: true });
          }).then(function (freshTok) {
            return freshTok || tok || null;
          }).catch(function () {
            return tok || null;
          });
        }
        if (tok && tok !== 'cf-access-cookie' && expSec && (expSec - nowSec) < 25) {
          return clerkInstance.session.getToken({ skipCache: true }).then(function (freshTok) {
            return freshTok || tok;
          }).catch(function () { return tok; });
        }
        return tok;
      });
    }
    return Promise.resolve(null);
  }

  function stopCloudSyncPolling() {
    if (syncPollTimer) {
      global.clearInterval(syncPollTimer);
      syncPollTimer = null;
    }
  }

  function startCloudSyncPolling() {
    stopCloudSyncPolling();
    if (!wakeListenersBound && typeof document !== 'undefined') {
      wakeListenersBound = true;
      var onWakeOrReconnect = function () {
        var hasSession = getAuthProvider() === 'cloudflare'
          ? Boolean(cfCurrentUser)
          : Boolean(clerkInstance && clerkInstance.user);
        if (!hasSession) return;
        getSessionToken({ forceRefresh: true }).catch(function () {}).then(function () {
          if (Solari.Store) {
            if (typeof Solari.Store.hasPendingCloudMutations === 'function' && Solari.Store.hasPendingCloudMutations() && typeof Solari.Store.pushStateToCloud === 'function') {
              Solari.Store.pushStateToCloud();
            }
            if (typeof Solari.Store.fetchCloudState === 'function') {
              Solari.Store.fetchCloudState();
            }
          }
        });
      };
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') onWakeOrReconnect();
      });
      global.addEventListener('online', onWakeOrReconnect);
    }
    syncPollTimer = global.setInterval(function () {
      var hasSession = getAuthProvider() === 'cloudflare'
        ? Boolean(cfCurrentUser)
        : Boolean(clerkInstance && clerkInstance.user);
      if (hasSession && Solari.Store && typeof Solari.Store.fetchCloudState === 'function') {
        Solari.Store.fetchCloudState();
      }
    }, 5000);
  }

  function isAuthRequired() {
    return global.SOLARI_REQUIRE_AUTH === true;
  }

  function isValidPublishableKey(pk) {
    return /^pk_(test|live)_[A-Za-z0-9+/=_-]{8,}$/.test(String(pk || '').trim());
  }

  function decodeClerkFrontendApi(pk) {
    try {
      var parts = String(pk || '').trim().split('_');
      if (parts.length < 3) return '';
      var b64 = parts.slice(2).join('_').replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var decoded = global.atob(b64).replace(/\$$/, '').trim();
      return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(decoded) ? decoded : '';
    } catch (e) {
      return '';
    }
  }

  function getConfiguredPublishableKey() {
    var cfg = global.SOLARI_CLERK_CONFIG || {};
    if (isValidPublishableKey(cfg.publishableKey)) {
      return { key: String(cfg.publishableKey).trim(), source: 'config' };
    }

    try {
      if (global.location && global.location.search) {
        var params = new global.URLSearchParams(global.location.search);
        var urlPk = params.get('clerk_pk');
        if (isValidPublishableKey(urlPk)) {
          if (global.localStorage) {
            global.localStorage.setItem(LOCAL_PK_STORAGE_KEY, urlPk.trim());
          }
          params.delete('clerk_pk');
          var cleanUrl = global.location.pathname + (params.toString() ? '?' + params.toString() : '') + (global.location.hash || '');
          if (global.history && global.history.replaceState) {
            global.history.replaceState(null, '', cleanUrl);
          }
          return { key: urlPk.trim(), source: 'storage' };
        }
      }
      if (global.localStorage) {
        var stored = global.localStorage.getItem(LOCAL_PK_STORAGE_KEY);
        if (isValidPublishableKey(stored)) {
          return { key: stored.trim(), source: 'storage' };
        }
      }
    } catch (e) {}

    return { key: '', source: 'none' };
  }

  function setStoredPublishableKey(pk) {
    var clean = String(pk || '').trim();
    if (!isValidPublishableKey(clean)) return false;
    try {
      if (global.localStorage) {
        global.localStorage.setItem(LOCAL_PK_STORAGE_KEY, clean);
      }
    } catch (e) {}
    return true;
  }

  function clearStoredPublishableKey() {
    try {
      if (global.localStorage) {
        global.localStorage.removeItem(LOCAL_PK_STORAGE_KEY);
      }
    } catch (e) {}
    clerkInstance = null;
    scriptLoadPromise = null;
    signInMounted = false;
    signUpMounted = false;
    userButtonMounted = false;
    lastSyncedClerkUserId = null;
    listenerBound = false;
    if (Solari.Store && typeof Solari.Store.resetCloudSyncSession === 'function') {
      Solari.Store.resetCloudSyncSession();
    }
    var existingScript = document.getElementById('clerk-browser-sdk');
    if (existingScript && existingScript.parentNode) {
      existingScript.parentNode.removeChild(existingScript);
    }
  }

  function lockAppShell() {
    var shell = document.getElementById('app-shell');
    var gate = document.getElementById('auth-gate');
    var signoutBtn = document.getElementById('btn-clerk-signout');
    if (shell) shell.hidden = true;
    if (gate) gate.hidden = false;
    if (signoutBtn) signoutBtn.hidden = true;
  }

  function unlockAppShell() {
    var shell = document.getElementById('app-shell');
    var gate = document.getElementById('auth-gate');
    var signoutBtn = document.getElementById('btn-clerk-signout');
    if (shell) shell.hidden = false;
    if (gate) gate.hidden = true;
    if (signoutBtn) signoutBtn.hidden = false;
  }

  function showGateSection(sectionId, messageText) {
    var setupEl = document.getElementById('auth-setup-panel');
    var mountWrapEl = document.getElementById('auth-clerk-panel');
    var loadingEl = document.getElementById('auth-loading-panel');
    var errorEl = document.getElementById('auth-error-panel');
    var errorMsgEl = document.getElementById('auth-error-msg');
    if (setupEl) setupEl.hidden = sectionId !== 'setup';
    if (mountWrapEl) mountWrapEl.hidden = sectionId !== 'signin';
    if (loadingEl) loadingEl.hidden = sectionId !== 'loading';
    if (errorEl) errorEl.hidden = sectionId !== 'error';
    if (errorMsgEl && messageText != null) errorMsgEl.textContent = messageText;
  }

  function isEmailDomainAllowed(email) {
    var cfg = global.SOLARI_CLERK_CONFIG || {};
    var domains = Array.isArray(cfg.allowedDomains) ? cfg.allowedDomains : [];
    if (!domains.length) return true;
    var parts = String(email || '').toLowerCase().split('@');
    if (parts.length !== 2) return false;
    return domains.some(function (d) { return String(d || '').toLowerCase() === parts[1]; });
  }

  function extractClerkProfile(user) {
    if (!user) return null;
    var primaryEmailObj = (user.emailAddresses || []).find(function (e) {
      return e.id === user.primaryEmailAddressId;
    }) || (user.emailAddresses && user.emailAddresses[0]) || user.primaryEmailAddress || null;
    var email = primaryEmailObj ? (primaryEmailObj.emailAddress || '') : '';
    var firstName = user.firstName || '';
    var lastName = user.lastName || '';
    var fullName = user.fullName || ((firstName + ' ' + lastName).trim()) || (email ? email.split('@')[0] : 'Solari User');
    var meta = user.publicMetadata || {};
    var metaRole = meta.role || meta.accessLevel || '';
    return {
      clerkUserId: user.id,
      email: email,
      firstName: firstName || fullName.split(/\s+/)[0],
      lastName: lastName || fullName.split(/\s+/).slice(1).join(' ') || '-',
      name: fullName,
      role: metaRole,
      department: meta.department || '',
      location: meta.location || '',
      employeeId: meta.employeeId || '',
      hourlyRate: meta.hourlyRate
    };
  }

  function handleSignedInUser(user) {
    var profile = extractClerkProfile(user);
    if (!profile) return;
    lastSignedInProfile = profile;
    userInitiatedSignOut = false;

    if (!isEmailDomainAllowed(profile.email)) {
      lockAppShell();
      showGateSection('error', 'Access restricted: "' + (profile.email || 'unknown account') + '" is not on an approved company email domain.');
      return;
    }

    var isInitialOrSwitchedUser = lastSyncedClerkUserId !== profile.clerkUserId;
    if (Solari.Store && typeof Solari.Store.configureCloudSync === 'function') {
      Solari.Store.configureCloudSync({
        getToken: getSessionToken,
        profile: profile,
        deferRealtime: isInitialOrSwitchedUser
      });
    }

    function finalizeSignedInSession() {
      unlockAppShell();

      var userBtnEl = document.getElementById('clerk-user-button');
      if (userBtnEl && clerkInstance && typeof clerkInstance.mountUserButton === 'function' && !userButtonMounted) {
        userButtonMounted = true;
        clerkInstance.mountUserButton(userBtnEl, {
          afterSignOutUrl: global.location.href.split('#')[0]
        });
      }

      if (Solari.UI && typeof Solari.UI.renderAll === 'function') {
        Solari.UI.renderAll();
      }
      if (Solari.App && typeof Solari.App.ensureContextGateOnLogin === 'function') {
        Solari.App.ensureContextGateOnLogin();
      }
      startCloudSyncPolling();
    }

    if (lastSyncedClerkUserId === profile.clerkUserId) {
      // Background Clerk token/session refresh for the already-signed-in user:
      // do not re-render or re-trigger the login clock-in gate every ~50 seconds.
      unlockAppShell();
      return;
    }

    lastSyncedClerkUserId = profile.clerkUserId;
    showGateSection('loading');
    if (Solari.Store && typeof Solari.Store.syncUserWithCloud === 'function') {
      Solari.Store.syncUserWithCloud(profile).then(finalizeSignedInSession);
      return;
    }
    if (Solari.Store && typeof Solari.Store.syncAuthenticatedUser === 'function') {
      Solari.Store.syncAuthenticatedUser(profile);
    }

    finalizeSignedInSession();
  }

  function mountClerkAuthView(mode) {
    authMode = mode === 'signup' ? 'signup' : 'signin';
    var signInTab = document.getElementById('auth-tab-signin');
    var signUpTab = document.getElementById('auth-tab-signup');
    if (signInTab) signInTab.classList.toggle('active', authMode === 'signin');
    if (signUpTab) signUpTab.classList.toggle('active', authMode === 'signup');

    var signInEl = document.getElementById('clerk-signin-mount');
    if (!signInEl || !clerkInstance) return;
    var signUpEl = document.getElementById('clerk-signup-mount');
    if (!signUpEl && signInEl.parentNode) {
      signUpEl = document.createElement('div');
      signUpEl.id = 'clerk-signup-mount';
      signUpEl.hidden = true;
      signInEl.parentNode.insertBefore(signUpEl, signInEl.nextSibling);
    }

    signInEl.hidden = authMode !== 'signin';
    if (signUpEl) signUpEl.hidden = authMode !== 'signup';

    var redirectUrl = global.location.href.split('#')[0];
    if (authMode === 'signup' && signUpEl && typeof clerkInstance.mountSignUp === 'function') {
      if (!signUpMounted) {
        clerkInstance.mountSignUp(signUpEl, { fallbackRedirectUrl: redirectUrl });
        signUpMounted = true;
      }
    } else if (typeof clerkInstance.mountSignIn === 'function') {
      if (!signInMounted) {
        clerkInstance.mountSignIn(signInEl, { fallbackRedirectUrl: redirectUrl });
        signInMounted = true;
      }
    }
  }

  function handleSignedOutState(keySource) {
    if (lastSignedInProfile && !userInitiatedSignOut && Solari.Store && typeof Solari.Store.reportSentinelAlert === 'function') {
      var dropped = lastSignedInProfile;
      lastSignedInProfile = null;
      Solari.Store.reportSentinelAlert({
        type: 'auto_sign_out',
        employeeName: dropped.name || dropped.email || 'Unknown User',
        employeeEmail: dropped.email || '',
        clerkUserId: dropped.clerkUserId || '',
        detail: 'User session was automatically signed out without clicking Sign Out.'
      });
    } else {
      lastSignedInProfile = null;
    }
    userInitiatedSignOut = false;
    lastSyncedClerkUserId = null;
    stopCloudSyncPolling();
    if (Solari.Store && typeof Solari.Store.resetCloudSyncSession === 'function') {
      Solari.Store.resetCloudSyncSession();
    }
    if (Solari.UI && typeof Solari.UI.closeModal === 'function') {
      Solari.UI.closeModal();
    }
    if (userButtonMounted) {
      var ubEl = document.getElementById('clerk-user-button');
      if (ubEl && clerkInstance && typeof clerkInstance.unmountUserButton === 'function') {
        try { clerkInstance.unmountUserButton(ubEl); } catch (e) {}
      }
      userButtonMounted = false;
    }

    lockAppShell();
    showGateSection('signin');

    var resetKeyBtn = document.getElementById('btn-auth-reset-key');
    if (resetKeyBtn) resetKeyBtn.hidden = keySource !== 'storage';

    var needsMount = authMode === 'signup' ? !signUpMounted : !signInMounted;
    if (needsMount) {
      mountClerkAuthView(authMode);
    }
  }

  function injectExternalScript(id, primarySrc, fallbackSrc, attrs, checkReadyFn) {
    return new Promise(function (resolve, reject) {
      var existing = document.getElementById(id);
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      function loadFrom(src, allowFallback) {
        var s = document.createElement('script');
        s.id = id;
        s.async = true;
        s.crossOrigin = 'anonymous';
        if (attrs) {
          Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
        }
        s.src = src;
        s.onload = function () {
          var res = checkReadyFn ? checkReadyFn() : true;
          if (res) resolve(res);
          else reject(new Error('Script loaded (' + src + ') without expected global export.'));
        };
        s.onerror = function () {
          if (s.parentNode) s.parentNode.removeChild(s);
          if (allowFallback && fallbackSrc && src !== fallbackSrc) {
            loadFrom(fallbackSrc, false);
          } else {
            reject(new Error('Unable to download Clerk bundle (' + src + '). Check network connectivity.'));
          }
        };
        document.head.appendChild(s);
      }
      loadFrom(primarySrc, true);
    });
  }

  function loadClerkScript(publishableKey) {
    if (global.Clerk && global.__internal_ClerkUICtor) {
      return Promise.resolve({ Clerk: global.Clerk, ClerkUI: global.__internal_ClerkUICtor });
    }
    if (scriptLoadPromise) return scriptLoadPromise;

    var fapiHost = decodeClerkFrontendApi(publishableKey);
    var uiPrimary = fapiHost
      ? ('https://' + fapiHost + '/npm/@clerk/ui@1/dist/ui.browser.js')
      : 'https://cdn.jsdelivr.net/npm/@clerk/ui@1/dist/ui.browser.js';
    var uiFallback = 'https://cdn.jsdelivr.net/npm/@clerk/ui@1/dist/ui.browser.js';

    var jsPrimary = fapiHost
      ? ('https://' + fapiHost + '/npm/@clerk/clerk-js@6/dist/clerk.browser.js')
      : 'https://cdn.jsdelivr.net/npm/@clerk/clerk-js@6/dist/clerk.browser.js';
    var jsFallback = 'https://cdn.jsdelivr.net/npm/@clerk/clerk-js@6/dist/clerk.browser.js';

    var uiPromise = global.__internal_ClerkUICtor
      ? Promise.resolve(global.__internal_ClerkUICtor)
      : injectExternalScript('clerk-ui-sdk', uiPrimary, uiFallback, null, function () {
          return global.__internal_ClerkUICtor || null;
        });

    scriptLoadPromise = uiPromise.then(function (ClerkUI) {
      var jsPromise = global.Clerk
        ? Promise.resolve(global.Clerk)
        : injectExternalScript('clerk-browser-sdk', jsPrimary, jsFallback, {
            'data-clerk-publishable-key': publishableKey
          }, function () {
            return global.Clerk || null;
          });
      return jsPromise.then(function (ClerkObj) {
        return { Clerk: ClerkObj, ClerkUI: ClerkUI };
      });
    });

    return scriptLoadPromise;
  }

  function bindGateControls() {
    var setupForm = document.getElementById('form-clerk-setup');
    if (setupForm && !setupForm.dataset.bound) {
      setupForm.dataset.bound = '1';
      setupForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = document.getElementById('clerk-pk-input');
        var errBox = document.getElementById('auth-setup-err');
        var val = input ? input.value.trim() : '';
        if (!isValidPublishableKey(val)) {
          if (errBox) {
            errBox.textContent = 'Invalid key format. Clerk Publishable Keys start with pk_test_ or pk_live_.';
            errBox.hidden = false;
          }
          return;
        }
        if (errBox) errBox.hidden = true;
        setStoredPublishableKey(val);
        init();
      });
    }

    var resetBtn = document.getElementById('btn-auth-reset-key');
    if (resetBtn && !resetBtn.dataset.bound) {
      resetBtn.dataset.bound = '1';
      resetBtn.addEventListener('click', function () {
        clearStoredPublishableKey();
        init();
      });
    }

    var retryBtn = document.getElementById('btn-auth-retry');
    if (retryBtn && !retryBtn.dataset.bound) {
      retryBtn.dataset.bound = '1';
      retryBtn.addEventListener('click', function () {
        scriptLoadPromise = null;
        init();
      });
    }

    var errResetBtn = document.getElementById('btn-auth-err-reset');
    if (errResetBtn && !errResetBtn.dataset.bound) {
      errResetBtn.dataset.bound = '1';
      errResetBtn.addEventListener('click', function () {
        clearStoredPublishableKey();
        init();
      });
    }

    var signoutBtn = document.getElementById('btn-clerk-signout');
    if (signoutBtn && !signoutBtn.dataset.bound) {
      signoutBtn.dataset.bound = '1';
      signoutBtn.addEventListener('click', signOut);
    }

    var tabIn = document.getElementById('auth-tab-signin');
    if (tabIn && !tabIn.dataset.bound) {
      tabIn.dataset.bound = '1';
      tabIn.addEventListener('click', function () { mountClerkAuthView('signin'); });
    }

    var tabUp = document.getElementById('auth-tab-signup');
    if (tabUp && !tabUp.dataset.bound) {
      tabUp.dataset.bound = '1';
      tabUp.addEventListener('click', function () { mountClerkAuthView('signup'); });
    }
  }

  function executeSignOut() {
    userInitiatedSignOut = true;
    var flushProm = (Solari.Store && typeof Solari.Store.flushPendingTimeclockSync === 'function')
      ? Promise.resolve(Solari.Store.flushPendingTimeclockSync(5000)).catch(function () {})
      : Promise.resolve();
    if (getAuthProvider() === 'cloudflare') {
      return flushProm.then(function () {
        stopCloudSyncPolling();
        cfCurrentUser = null;
        lastSyncedClerkUserId = null;
        global.location.assign('/cdn-cgi/access/logout');
      });
    }
    if (clerkInstance && typeof clerkInstance.signOut === 'function') {
      if (signedOutConfirmTimer) {
        global.clearTimeout(signedOutConfirmTimer);
        signedOutConfirmTimer = null;
      }
      return flushProm.then(function () {
        return clerkInstance.signOut();
      }).then(function () {
        handleSignedOutState(getConfiguredPublishableKey().source);
      });
    }
    return flushProm;
  }

  function signOut(opts) {
    var bypass = Boolean(opts && opts.bypassOpenShiftGuard === true);
    var testGuard = Boolean(opts && opts.testOpenShiftGuard === true);
    var activeEmp = (Solari.Store && typeof Solari.Store.getActiveEmployee === 'function')
      ? Solari.Store.getActiveEmployee()
      : null;
    var openShift = (!bypass && activeEmp && Solari.Store && typeof Solari.Store.getOpenShift === 'function')
      ? Solari.Store.getOpenShift(activeEmp.id)
      : null;
    if (openShift && (!global.SOLARI_QA_RUNNING || testGuard) && Solari.UI && typeof Solari.UI.openModal === 'function') {
      var escS = function (v) {
        return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      };
      var empName = (activeEmp && activeEmp.name) || 'Your account';
      Solari.UI.openModal(
        '⚠️ Active Shift Still Open',
        '<div id="signout-open-shift-guard" style="display:flex; flex-direction:column; gap:12px;">' +
          '<div style="padding:12px 14px; border-radius:8px; background:var(--amber-soft); border:1px solid var(--amber-border); font-size:13px; line-height:1.5;">' +
            '<strong>' + escS(empName) + '</strong> is still clocked in. Signing out without clocking out leaves your shift running in Live Activities and Timesheets.' +
          '</div>' +
          '<p style="margin:0; font-size:12.5px; color:var(--text-secondary);">' +
            'Click <strong>Clock Out &amp; Sign Out</strong> below to save your clock-out to the cloud first before signing out.' +
          '</p>' +
          '<div class="modal-actions" style="flex-wrap:wrap; justify-content:space-between; gap:8px;">' +
            '<button type="button" class="btn btn-ghost btn-xs" id="so-guard-keep-open-btn">Sign Out Without Clocking Out</button>' +
            '<div style="display:flex; gap:8px; flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-secondary btn-sm" id="so-guard-cancel-btn">Cancel</button>' +
              '<button type="button" class="btn btn-emerald btn-sm" id="so-guard-clockout-btn">✓ Clock Out &amp; Sign Out</button>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
      var cancelBtn = document.getElementById('so-guard-cancel-btn');
      var keepOpenBtn = document.getElementById('so-guard-keep-open-btn');
      var clockOutBtn = document.getElementById('so-guard-clockout-btn');
      if (cancelBtn) {
        cancelBtn.addEventListener('click', function () { Solari.UI.closeModal(); });
      }
      if (keepOpenBtn) {
        keepOpenBtn.addEventListener('click', function () {
          Solari.UI.closeModal();
          executeSignOut();
        });
      }
      if (clockOutBtn) {
        clockOutBtn.addEventListener('click', function () {
          clockOutBtn.disabled = true;
          clockOutBtn.textContent = 'Clocking out & syncing...';
          if (cancelBtn) cancelBtn.disabled = true;
          if (keepOpenBtn) keepOpenBtn.disabled = true;
          if (Solari.Store && typeof Solari.Store.clockOut === 'function') {
            Solari.Store.clockOut(activeEmp.id);
          }
          var waitSync = (Solari.Store && typeof Solari.Store.flushPendingTimeclockSync === 'function')
            ? Promise.resolve(Solari.Store.flushPendingTimeclockSync(6000)).catch(function () {})
            : Promise.resolve();
          waitSync.then(function () {
            Solari.UI.closeModal();
            return executeSignOut();
          });
        });
      }
      return Promise.resolve({ guarded: true });
    }
    return executeSignOut();
  }

  function renderCloudflareUserBadge(profile) {
    var badgeEl = document.getElementById('cf-user-badge');
    if (!badgeEl || !profile) return;
    badgeEl.textContent = 'CF Access · ' + (profile.email || profile.name || 'Verified');
    badgeEl.title = 'Authenticated via Cloudflare Zero Trust (' + (profile.email || '') + ')';
    badgeEl.hidden = false;
  }

  function extractCloudflareProfile(user) {
    if (!user) return null;
    var email = String(user.email || '').trim().toLowerCase();
    var rawName = String(user.name || (email ? email.split('@')[0].replace(/[._-]+/g, ' ') : 'Team Member')).trim();
    var fullName = rawName.replace(/\b\w/g, function (m) { return m.toUpperCase(); });
    var parts = fullName.split(/\s+/);
    var firstName = parts[0] || '';
    var lastName = parts.slice(1).join(' ');
    return {
      clerkUserId: String(user.sub || email || 'cf-user'),
      cfUserId: String(user.sub || email || 'cf-user'),
      email: email,
      firstName: firstName,
      lastName: lastName,
      name: fullName,
      role: '',
      department: '',
      location: '',
      employeeId: '',
      hourlyRate: 0
    };
  }

  function initCloudflareAuth() {
    lockAppShell();
    bindGateControls();
    showGateSection('loading');

    var base = typeof global.SOLARI_API_BASE_URL === 'string'
      ? global.SOLARI_API_BASE_URL.replace(/\/+$/, '')
      : '';

    return fetch(base + '/api/cf-whoami', {
      method: 'GET',
      credentials: 'same-origin'
    })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok || !data || !data.ok || !data.user) {
            var err = new Error((data && data.error) || 'Cloudflare Access session required.');
            err.httpStatus = res.status;
            throw err;
          }
          try { if (global.sessionStorage) global.sessionStorage.removeItem('cf_access_redir'); } catch (e) {}
          return data.user;
        });
      })
      .then(function (cfUser) {
        cfCurrentUser = cfUser;
        var profile = extractCloudflareProfile(cfUser);
        if (!profile || !isEmailDomainAllowed(profile.email)) {
          lockAppShell();
          showGateSection('error', 'Access restricted: "' + ((profile && profile.email) || 'unknown') + '" is not on an approved domain.');
          return { mode: 'domain-restricted' };
        }

        if (Solari.Store && typeof Solari.Store.configureCloudSync === 'function') {
          Solari.Store.configureCloudSync({
            getToken: getSessionToken,
            profile: profile
          });
        }

        var syncPromise = (Solari.Store && typeof Solari.Store.syncUserWithCloud === 'function')
          ? Solari.Store.syncUserWithCloud(profile)
          : Promise.resolve(
              (Solari.Store && typeof Solari.Store.syncAuthenticatedUser === 'function')
                ? Solari.Store.syncAuthenticatedUser(profile)
                : null
            );

        return syncPromise.then(function () {
          renderCloudflareUserBadge(profile);
          unlockAppShell();
          if (Solari.UI && typeof Solari.UI.renderAll === 'function') {
            Solari.UI.renderAll();
          }
          if (Solari.App && typeof Solari.App.ensureContextGateOnLogin === 'function') {
            Solari.App.ensureContextGateOnLogin();
          }
          startCloudSyncPolling();
          return { mode: 'cloudflare-authenticated', user: cfUser };
        });
      })
      .catch(function (err) {
        cfCurrentUser = null;
        if (err && err.httpStatus === 401 && typeof global.sessionStorage !== 'undefined' && !global.sessionStorage.getItem('cf_access_redir')) {
          try {
            global.sessionStorage.setItem('cf_access_redir', '1');
            global.location.replace('/cdn-cgi/access/login?redirect_url=' + encodeURIComponent(global.location.pathname || '/'));
            return { mode: 'cloudflare-redirecting' };
          } catch (e) {}
        }
        lockAppShell();
        showGateSection('error', err && err.message ? err.message : 'Cloudflare Zero Trust Access authentication required.');
        return { mode: 'cloudflare-auth-required', error: err };
      });
  }

  function init() {
    if (!isAuthRequired()) {
      unlockAppShell();
      var badgeEl = document.getElementById('cf-user-badge');
      if (badgeEl) badgeEl.hidden = true;
      return Promise.resolve({ mode: 'qa-bypass' });
    }

    if (getAuthProvider() === 'cloudflare') {
      return initCloudflareAuth();
    }

    lockAppShell();
    bindGateControls();

    var resolved = getConfiguredPublishableKey();
    if (!resolved.key) {
      showGateSection('setup');
      return Promise.resolve({ mode: 'awaiting-key' });
    }

    showGateSection('loading');

    return loadClerkScript(resolved.key)
      .then(function (bundles) {
        var ClerkObj = bundles && bundles.Clerk ? bundles.Clerk : bundles;
        var ClerkUI = bundles && bundles.ClerkUI ? bundles.ClerkUI : global.__internal_ClerkUICtor;
        clerkInstance = typeof ClerkObj === 'function' ? new ClerkObj(resolved.key) : ClerkObj;
        if (clerkInstance.loaded) return undefined;
        var loadOpts = {
          afterSignOutUrl: global.location.href.split('#')[0]
        };
        if (ClerkUI) {
          loadOpts.ui = { ClerkUI: ClerkUI };
        }
        return clerkInstance.load(loadOpts);
      })
      .then(function () {
        if (!listenerBound && typeof clerkInstance.addListener === 'function') {
          listenerBound = true;
          clerkInstance.addListener(function (resources) {
            var nextUser = (resources && resources.user) || clerkInstance.user || (resources && resources.session && resources.session.user) || null;
            if (nextUser) {
              if (signedOutConfirmTimer) {
                global.clearTimeout(signedOutConfirmTimer);
                signedOutConfirmTimer = null;
              }
              signInMounted = false;
              handleSignedInUser(nextUser);
            } else if (lastSyncedClerkUserId) {
              if (!signedOutConfirmTimer) {
                signedOutConfirmTimer = global.setTimeout(function () {
                  signedOutConfirmTimer = null;
                  if (!clerkInstance || (!clerkInstance.user && !clerkInstance.session)) {
                    handleSignedOutState(resolved.source);
                  }
                }, 1500);
              }
            } else {
              handleSignedOutState(resolved.source);
            }
          });
        }

        if (clerkInstance.user) {
          handleSignedInUser(clerkInstance.user);
          return { mode: 'authenticated', user: clerkInstance.user };
        }
        handleSignedOutState(resolved.source);
        return { mode: 'sign-in-required' };
      })
      .catch(function (err) {
        lockAppShell();
        showGateSection('error', err && err.message ? err.message : 'Clerk authentication initialization failed.');
        var errReset = document.getElementById('btn-auth-err-reset');
        if (errReset) errReset.hidden = resolved.source !== 'storage';
        return { mode: 'error', error: err };
      });
  }

  Solari.Auth = {
    init: init,
    signOut: signOut,
    getAuthProvider: getAuthProvider,
    isAuthRequired: isAuthRequired,
    isValidPublishableKey: isValidPublishableKey,
    decodeClerkFrontendApi: decodeClerkFrontendApi,
    getConfiguredPublishableKey: getConfiguredPublishableKey,
    setStoredPublishableKey: setStoredPublishableKey,
    clearStoredPublishableKey: clearStoredPublishableKey,
    isEmailDomainAllowed: isEmailDomainAllowed,
    getSessionToken: getSessionToken,
    syncNow: function () {
      return (Solari.Store && typeof Solari.Store.fetchCloudState === 'function')
        ? Solari.Store.fetchCloudState({ forceRender: true })
        : Promise.resolve(null);
    },
    getClerkInstance: function () { return clerkInstance; }
  };
})(window);
