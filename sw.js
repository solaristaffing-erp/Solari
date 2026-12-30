/* Solari ERP & Team Chat Service Worker (PWA Offline Shell + Fast Updates) */
var CACHE_NAME = 'solari-chat-pwa-v111-qa';
var SHELL_ASSETS = [
  '/',
  '/chat',
  '/styles.css',
  '/js/data.js',
  '/js/data/invoicing-seed.js',
  '/js/data/fi02-data.js',
  '/js/data/fi-outbound-seed.js',
  '/js/data/fi-ars-outbound.js',
  '/js/data/reporting-workflows.js',
  '/js/time.js',
  '/js/store.js',
  '/js/chat-realtime.js',
  '/js/xlsx.js',
  '/js/auth-config.js',
  '/js/auth.js',
  '/js/views/home.js',
  '/js/views/dashboards.js',
  '/js/rc-embeddable.js',
  '/js/views/qa-pod.js',
  '/js/views/wfm.js',
  '/js/views/approvals.js',
  '/js/views/payroll.js',
  '/js/views/employees.js',
  '/js/views/clients.js',
  '/js/views/opex.js',
  '/js/views/admin.js',
  '/js/views/fi-ars-outbound-view.js',
  '/js/views/workspace.js',
  '/js/views/permit-tools.js',
  '/js/views/fi-simulator-engine.js',
  '/js/views/fi-simulator.js',
  '/js/views/client-tools.js',
  '/js/views/reporting.js',
  '/js/ui.js',
  '/js/app.js',
  '/assets/favicon.png',
  '/assets/solari-logo.png',
  '/assets/chat-icon-192.png',
  '/assets/chat-icon-512.png'
];

function isCacheableStaticPath(pathname) {
  return pathname === '/' ||
    pathname === '/chat' ||
    pathname === '/styles.css' ||
    pathname.indexOf('/js/') === 0 ||
    pathname.indexOf('/assets/') === 0 ||
    pathname.indexOf('/chat-manifest-') === 0;
}

function storeInCache(req, url, networkRes) {
  if (!networkRes || networkRes.status !== 200 || networkRes.type !== 'basic') return;
  var copy = networkRes.clone();
  caches.open(CACHE_NAME).then(function (cache) {
    cache.put(req, copy).catch(function () {});
    if (url.search && (url.pathname.indexOf('/js/') === 0 || url.pathname === '/styles.css')) {
      cache.put(url.pathname, networkRes.clone()).catch(function () {});
    }
  }).catch(function () {});
}

self.addEventListener('install', function (event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(SHELL_ASSETS.map(function (url) {
        return cache.add(url).catch(function () {});
      }));
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (!req || req.method !== 'GET') return;
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.indexOf('/api/') === 0 ||
    url.pathname.indexOf('/cdn-cgi/') === 0 ||
    url.pathname === '/sw.js' ||
    url.pathname === '/releases.json' ||
    url.pathname === '/ai-interview-studio.html' ||
    url.pathname === '/interview.html' ||
    url.pathname === '/ai-interview.css' ||
    url.pathname === '/js/ai-interview-studio.js' ||
    url.pathname === '/js/ai-interview-seeds.js' ||
    url.pathname === '/js/interview-room.js' ||
    url.pathname === '/js/interview-video-stitcher.js' ||
    url.pathname === '/ai-onboarding-studio.html' ||
    url.pathname === '/onboarding.html' ||
    url.pathname === '/ai-onboarding.css' ||
    url.pathname === '/js/ai-onboarding-studio.js' ||
    url.pathname === '/js/ai-onboarding-seeds.js' ||
    url.pathname === '/js/onboarding-room.js' ||
    url.pathname.indexOf('/assets/onboarding-audio/') === 0 ||
    url.pathname.indexOf('/assets/onboarding-erp/') === 0
  ) {
    return;
  }
  if (req.mode !== 'navigate' && !isCacheableStaticPath(url.pathname)) {
    return;
  }

  // Network-first with single clean retry and cache fallback; never emit synthetic 503 Offline
  event.respondWith(
    fetch(req).then(function (networkRes) {
      storeInCache(req, url, networkRes);
      return networkRes;
    }).catch(function (err) {
      if (err && err.name === 'AbortError') {
        throw err;
      }
      return fetch(req.url, { cache: 'no-store', credentials: 'same-origin' }).then(function (retryRes) {
        storeInCache(req, url, retryRes);
        return retryRes;
      }).catch(function () {
        return caches.match(req).then(function (cached) {
          if (cached) return cached;
          return caches.match(req, { ignoreSearch: true });
        }).then(function (matched) {
          if (matched) return matched;
          if (req.mode === 'navigate') {
            return caches.match('/').then(function (rootCached) {
              return rootCached || caches.match('/chat');
            });
          }
          return undefined;
        }).then(function (finalRes) {
          return finalRes || Response.error();
        });
      });
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var targetUrl = '/chat';
  if (event.notification && event.notification.data && event.notification.data.channel) {
    targetUrl = '/chat?channel=' + encodeURIComponent(event.notification.data.channel);
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i];
        if (client.url.indexOf('/chat') !== -1 && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
