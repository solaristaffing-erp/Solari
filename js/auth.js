(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});
  var LOCAL_PK_STORAGE_KEY = 'solari_clerk_publishable_key';
  var clerkInstance = null;
  var lastSyncedClerkUserId = null;
  var scriptLoadPromise = null;
  var userButtonMounted = false;
  var signInMounted = false;
  var listenerBound = false;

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
    userButtonMounted = false;
    lastSyncedClerkUserId = null;
    listenerBound = false;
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
    var metaRole = (user.publicMetadata && (user.publicMetadata.role || user.publicMetadata.accessLevel)) || '';
    return {
      clerkUserId: user.id,
      email: email,
      firstName: firstName || fullName.split(/\s+/)[0],
      lastName: lastName || fullName.split(/\s+/).slice(1).join(' ') || '-',
      name: fullName,
      role: metaRole
    };
  }

  function handleSignedInUser(user) {
    var profile = extractClerkProfile(user);
    if (!profile) return;

    if (!isEmailDomainAllowed(profile.email)) {
      lockAppShell();
      showGateSection('error', 'Access restricted: "' + (profile.email || 'unknown account') + '" is not on an approved company email domain.');
      return;
    }

    if (lastSyncedClerkUserId !== profile.clerkUserId) {
      lastSyncedClerkUserId = profile.clerkUserId;
      if (Solari.Store && typeof Solari.Store.syncAuthenticatedUser === 'function') {
        Solari.Store.syncAuthenticatedUser(profile);
      }
    }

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
  }

  function handleSignedOutState(keySource) {
    lastSyncedClerkUserId = null;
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

    var signInEl = document.getElementById('clerk-signin-mount');
    if (signInEl && clerkInstance && typeof clerkInstance.mountSignIn === 'function' && !signInMounted) {
      signInMounted = true;
      clerkInstance.mountSignIn(signInEl, {
        fallbackRedirectUrl: global.location.href.split('#')[0]
      });
    }
  }

  function loadClerkScript(publishableKey) {
    if (global.Clerk) return Promise.resolve(global.Clerk);
    if (scriptLoadPromise) return scriptLoadPromise;

    var fapiHost = decodeClerkFrontendApi(publishableKey);
    var primarySrc = fapiHost
      ? ('https://' + fapiHost + '/npm/@clerk/clerk-js@5/dist/clerk.browser.js')
      : 'https://cdn.jsdelivr.net/npm/@clerk/clerk-js@5/dist/clerk.browser.js';
    var fallbackSrc = 'https://cdn.jsdelivr.net/npm/@clerk/clerk-js@5/dist/clerk.browser.js';

    function inject(src, allowFallback) {
      return new Promise(function (resolve, reject) {
        var existing = document.getElementById('clerk-browser-sdk');
        if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
        var s = document.createElement('script');
        s.id = 'clerk-browser-sdk';
        s.async = true;
        s.crossOrigin = 'anonymous';
        s.setAttribute('data-clerk-publishable-key', publishableKey);
        s.src = src;
        s.onload = function () {
          if (global.Clerk) resolve(global.Clerk);
          else reject(new Error('Clerk browser SDK loaded without window.Clerk.'));
        };
        s.onerror = function () {
          if (allowFallback && src !== fallbackSrc) {
            inject(fallbackSrc, false).then(resolve, reject);
          } else {
            reject(new Error('Unable to download Clerk SDK from CDN. Check network connectivity or Publishable Key.'));
          }
        };
        document.head.appendChild(s);
      });
    }

    scriptLoadPromise = inject(primarySrc, true);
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
  }

  function signOut() {
    if (clerkInstance && typeof clerkInstance.signOut === 'function') {
      return clerkInstance.signOut().then(function () {
        handleSignedOutState(getConfiguredPublishableKey().source);
      });
    }
    return Promise.resolve();
  }

  function init() {
    if (!isAuthRequired()) {
      unlockAppShell();
      return Promise.resolve({ mode: 'qa-bypass' });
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
      .then(function (ClerkObj) {
        clerkInstance = typeof ClerkObj === 'function' ? new ClerkObj(resolved.key) : ClerkObj;
        if (clerkInstance.loaded) return undefined;
        return clerkInstance.load({
          afterSignOutUrl: global.location.href.split('#')[0]
        });
      })
      .then(function () {
        if (!listenerBound && typeof clerkInstance.addListener === 'function') {
          listenerBound = true;
          clerkInstance.addListener(function (resources) {
            var nextUser = resources && resources.user ? resources.user : clerkInstance.user;
            if (nextUser) {
              signInMounted = false;
              handleSignedInUser(nextUser);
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
    isAuthRequired: isAuthRequired,
    isValidPublishableKey: isValidPublishableKey,
    decodeClerkFrontendApi: decodeClerkFrontendApi,
    getConfiguredPublishableKey: getConfiguredPublishableKey,
    setStoredPublishableKey: setStoredPublishableKey,
    clearStoredPublishableKey: clearStoredPublishableKey,
    isEmailDomainAllowed: isEmailDomainAllowed,
    getClerkInstance: function () { return clerkInstance; }
  };
})(window);
