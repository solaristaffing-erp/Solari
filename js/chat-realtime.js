(function (global) {
  'use strict';

  var Solari = (global.Solari = global.Solari || {});

  var rtState = {
    ws: null,
    status: 'offline', // 'offline' | 'connecting' | 'connected'
    reconnectAttempts: 0,
    reconnectTimer: null,
    pingTimer: null,
    lastEventAt: 0,
    onlineUserIds: {},
    typingByChannel: {}, // channel -> { userId: { name, expiresAt } }
    lastTypingSentAt: {},
    hasMoreOlderByChannel: {},
    loadingOlderByChannel: {},
    d1SearchQuery: '',
    d1SearchResults: null,
    d1SearchLoading: false,
    manualStopped: false
  };

  function getApiBase() {
    if (global.SOLARI_API_BASE_URL) return String(global.SOLARI_API_BASE_URL).replace(/\/+$/, '');
    if (global.SOLARI_CLERK_CONFIG && global.SOLARI_CLERK_CONFIG.apiBaseUrl) {
      return String(global.SOLARI_CLERK_CONFIG.apiBaseUrl).replace(/\/+$/, '');
    }
    if (global.location && /^https?:/.test(global.location.protocol) && (global.location.hostname === 'erp.solaristaffing.net' || global.location.hostname === 'qa.solaristaffing.net')) {
      return global.location.origin;
    }
    return '';
  }

  function isRealtimeAllowed() {
    if (Solari.Store && typeof Solari.Store.isRocketChatActive === 'function' && Solari.Store.isRocketChatActive()) {
      return false;
    }
    if (global.SOLARI_REQUIRE_AUTH === true && Solari.Store && typeof Solari.Store.isCloudUserSynced === 'function' && !Solari.Store.isCloudUserSynced()) {
      return false;
    }
    return Boolean(getApiBase() && global.WebSocket && global.SOLARI_REQUIRE_AUTH);
  }

  function getAuthToken() {
    if (Solari.Store && typeof Solari.Store.getCloudAuthToken === 'function') {
      return Solari.Store.getCloudAuthToken();
    }
    return Promise.resolve('');
  }

  function apiFetch(path, method, bodyObj) {
    var base = getApiBase();
    if (!base) return Promise.resolve({ ok: false, offline: true });
    return getAuthToken().then(function (tok) {
      if (!tok) return { ok: false, error: 'Missing auth token' };
      var opts = {
        method: method || 'GET',
        headers: {
          Authorization: 'Bearer ' + tok,
          'Content-Type': 'application/json'
        }
      };
      if (bodyObj !== undefined) opts.body = JSON.stringify(bodyObj);
      return fetch(base + path, opts).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            return Object.assign({ ok: false, status: res.status }, data || {});
          }
          return Object.assign({ ok: true, status: res.status }, data || {});
        });
      }).catch(function (err) {
        return { ok: false, error: (err && err.message) || 'Network error' };
      });
    });
  }

  function pruneTyping() {
    var now = Date.now();
    Object.keys(rtState.typingByChannel).forEach(function (ch) {
      var map = rtState.typingByChannel[ch] || {};
      Object.keys(map).forEach(function (uid) {
        if (!map[uid] || map[uid].expiresAt <= now) delete map[uid];
      });
      if (Object.keys(map).length === 0) delete rtState.typingByChannel[ch];
    });
  }

  function getTypingNames(channel) {
    pruneTyping();
    var map = rtState.typingByChannel[channel] || {};
    var active = (Solari.Store && Solari.Store.getActiveEmployee) ? Solari.Store.getActiveEmployee() : null;
    return Object.keys(map).filter(function (uid) {
      return !active || uid !== active.id;
    }).map(function (uid) {
      return (map[uid] && map[uid].name) || 'Teammate';
    });
  }

  function refreshTypingDom(channelHint) {
    if (typeof document === 'undefined') return;
    var bar = document.getElementById('chat-typing-bar');
    if (!bar) return;
    var ch = channelHint || bar.getAttribute('data-channel') || 'general';
    if (bar.getAttribute('data-channel') !== ch) return;
    var names = getTypingNames(ch);
    if (!names.length) {
      bar.innerHTML = '';
      bar.hidden = true;
      return;
    }
    var verb = names.length === 1 ? ' is typing…' : ' are typing…';
    bar.textContent = '⋯ ' + names.slice(0, 3).join(', ') + verb;
    bar.hidden = false;
  }

  function updateWsBadgeDom() {
    if (typeof document === 'undefined') return;
    var badges = document.querySelectorAll('.chat-ws-badge');
    if (!badges.length) return;
    var onlineCnt = Object.keys(rtState.onlineUserIds).length;
    badges.forEach(function (el) {
      el.classList.remove('is-live', 'is-connecting', 'is-offline');
      if (rtState.status === 'connected') {
        el.classList.add('is-live');
        el.textContent = '⚡ Live WS · D1 History' + (onlineCnt ? (' (' + onlineCnt + ' online)') : '');
      } else if (rtState.status === 'connecting') {
        el.classList.add('is-connecting');
        el.textContent = '⟳ Connecting Live WS…';
      } else {
        el.classList.add('is-offline');
        el.textContent = isRealtimeAllowed() ? '○ Reconnecting WS…' : '● Local / Cloud Sync';
      }
    });
  }

  function handleIncomingFrame(evt) {
    if (!evt || typeof evt !== 'object') return;
    rtState.lastEventAt = Date.now();
    var type = evt.type || '';
    var payload = evt.payload || evt.data || evt;

    if (type === 'chat:presence') {
      var list = Array.isArray(payload.onlineUserIds) ? payload.onlineUserIds : [];
      var nextMap = {};
      list.forEach(function (id) { if (id) nextMap[id] = true; });
      rtState.onlineUserIds = nextMap;
      updateWsBadgeDom();
      if (Solari.UI && Solari.UI.getView && Solari.UI.getView() === 'emp-chat') {
        Solari.UI.renderAll();
      }
      return;
    }

    if (type === 'chat:typing') {
      var ch = String(payload.channel || evt.channel || 'general');
      var uid = String(payload.userId || '');
      var uName = String(payload.userName || 'Teammate');
      if (!uid) return;
      rtState.typingByChannel[ch] = rtState.typingByChannel[ch] || {};
      rtState.typingByChannel[ch][uid] = { name: uName, expiresAt: Date.now() + 3500 };
      refreshTypingDom(ch);
      return;
    }

    if (type === 'chat:message') {
      var msg = payload.message || payload;
      if (msg && msg.id && Solari.Store && Solari.Store.applyRealtimeChatMessage) {
        if (msg.channel && msg.fromId && rtState.typingByChannel[msg.channel]) {
          delete rtState.typingByChannel[msg.channel][msg.fromId];
        }
        Solari.Store.applyRealtimeChatMessage(msg);
      }
      return;
    }

    if (type === 'chat:update') {
      var updMsg = payload.message || payload;
      if (updMsg && updMsg.id && Solari.Store && Solari.Store.applyRealtimeChatUpdate) {
        Solari.Store.applyRealtimeChatUpdate(updMsg);
      }
      return;
    }

    if (type === 'chat:delete') {
      var delId = payload.messageId || payload.id || evt.messageId;
      if (delId && Solari.Store && Solari.Store.applyRealtimeChatDelete) {
        Solari.Store.applyRealtimeChatDelete(delId);
      }
      return;
    }

    if (type === 'chat:mention') {
      var notif = payload.notification || payload;
      if (notif && notif.id && Solari.Store && Solari.Store.applyRealtimeMention) {
        Solari.Store.applyRealtimeMention(notif);
      }
    }
  }

  function clearTimers() {
    if (rtState.pingTimer) {
      clearInterval(rtState.pingTimer);
      rtState.pingTimer = null;
    }
    if (rtState.reconnectTimer) {
      clearTimeout(rtState.reconnectTimer);
      rtState.reconnectTimer = null;
    }
  }

  function scheduleReconnect() {
    if (rtState.manualStopped || !isRealtimeAllowed() || rtState.reconnectTimer) return;
    var delay = Math.min(15000, 1000 * Math.pow(2, Math.min(4, rtState.reconnectAttempts)));
    rtState.reconnectAttempts++;
    rtState.reconnectTimer = setTimeout(function () {
      rtState.reconnectTimer = null;
      connect();
    }, delay);
  }

  function connect() {
    if (!isRealtimeAllowed()) return Promise.resolve(false);
    if (rtState.ws && (rtState.ws.readyState === 0 || rtState.ws.readyState === 1)) {
      return Promise.resolve(true);
    }
    rtState.manualStopped = false;
    rtState.status = 'connecting';
    updateWsBadgeDom();

    return getAuthToken().then(function (tok) {
      if (!tok) {
        rtState.status = 'offline';
        updateWsBadgeDom();
        return false;
      }
      var base = getApiBase().replace(/^http/, 'ws');
      var wsUrl = base + '/api/chat/ws?token=' + encodeURIComponent(tok);
      try {
        var ws = new global.WebSocket(wsUrl);
        rtState.ws = ws;
        ws.addEventListener('open', function () {
          rtState.status = 'connected';
          rtState.reconnectAttempts = 0;
          clearTimers();
          rtState.pingTimer = setInterval(function () {
            if (rtState.ws && rtState.ws.readyState === 1) {
              try { rtState.ws.send('ping'); } catch (e) {}
            }
            pruneTyping();
            refreshTypingDom();
          }, 25000);
          updateWsBadgeDom();
          try { ws.send(JSON.stringify({ type: 'chat:presence:sync' })); } catch (e) {}
        });
        ws.addEventListener('message', function (ev) {
          var raw = ev && ev.data;
          if (!raw || raw === 'pong') return;
          try {
            var parsed = JSON.parse(raw);
            handleIncomingFrame(parsed);
          } catch (e) {}
        });
        ws.addEventListener('close', function () {
          rtState.ws = null;
          rtState.status = 'offline';
          clearTimers();
          updateWsBadgeDom();
          scheduleReconnect();
        });
        ws.addEventListener('error', function () {
          updateWsBadgeDom();
        });
        return true;
      } catch (err) {
        rtState.status = 'offline';
        updateWsBadgeDom();
        scheduleReconnect();
        return false;
      }
    });
  }

  function disconnect() {
    rtState.manualStopped = true;
    clearTimers();
    if (rtState.ws) {
      try { rtState.ws.close(1000, 'Client disconnect'); } catch (e) {}
      rtState.ws = null;
    }
    rtState.status = 'offline';
    updateWsBadgeDom();
  }

  function sendTyping(channel) {
    var ch = String(channel || 'general');
    var now = Date.now();
    if (rtState.lastTypingSentAt[ch] && (now - rtState.lastTypingSentAt[ch]) < 1800) return;
    rtState.lastTypingSentAt[ch] = now;
    if (rtState.ws && rtState.ws.readyState === 1) {
      try {
        rtState.ws.send(JSON.stringify({ type: 'chat:typing', channel: ch }));
      } catch (e) {}
    }
  }

  function pushMessage(msg) {
    if (!getApiBase()) return Promise.resolve({ ok: false, offline: true });
    return apiFetch('/api/chat/messages', 'POST', { message: msg });
  }

  function mutateMessage(msgId, patch) {
    if (!getApiBase() || !msgId) return Promise.resolve({ ok: false, offline: true });
    return apiFetch('/api/chat/messages/' + encodeURIComponent(msgId), 'PATCH', patch || {});
  }

  function deleteMessageRemote(msgId) {
    if (!getApiBase() || !msgId) return Promise.resolve({ ok: false, offline: true });
    return apiFetch('/api/chat/messages/' + encodeURIComponent(msgId), 'DELETE');
  }

  function markReadRemote(channel, readAt) {
    if (!getApiBase() || !channel) return Promise.resolve({ ok: false, offline: true });
    return apiFetch('/api/chat/read', 'POST', { channel: channel, readAt: readAt || Date.now() });
  }

  function loadOlderMessages(channel, beforeMs, limit) {
    var ch = String(channel || 'general');
    var lim = Math.min(200, Math.max(20, Number(limit) || 100));
    if (!getApiBase()) return Promise.resolve({ ok: false, offline: true, messages: [], hasMore: false });
    rtState.loadingOlderByChannel[ch] = true;
    if (Solari.UI) Solari.UI.renderAll();
    var q = '/api/chat/messages?channel=' + encodeURIComponent(ch) + '&limit=' + lim + (beforeMs ? ('&before=' + encodeURIComponent(String(beforeMs))) : '');
    return apiFetch(q, 'GET').then(function (res) {
      rtState.loadingOlderByChannel[ch] = false;
      var msgs = (res && Array.isArray(res.messages)) ? res.messages : [];
      rtState.hasMoreOlderByChannel[ch] = Boolean(res && res.hasMore);
      if (msgs.length && Solari.Store && Solari.Store.prependChatHistory) {
        Solari.Store.prependChatHistory(msgs);
      } else if (Solari.UI) {
        Solari.UI.renderAll();
      }
      return res;
    });
  }

  function searchHistory(query, channel) {
    var cleanQ = String(query || '').trim();
    if (!cleanQ) {
      rtState.d1SearchQuery = '';
      rtState.d1SearchResults = null;
      if (Solari.UI) Solari.UI.renderAll();
      return Promise.resolve({ ok: true, results: [] });
    }
    rtState.d1SearchQuery = cleanQ;
    rtState.d1SearchLoading = true;
    if (Solari.UI) Solari.UI.renderAll();
    if (!getApiBase()) {
      var st = Solari.Store ? Solari.Store.getState() : { chatMessages: [] };
      var lq = cleanQ.toLowerCase();
      var localHits = (st.chatMessages || []).filter(function (m) {
        if (!m) return false;
        if (channel && channel !== 'ALL' && m.channel !== channel) return false;
        return String(m.text || '').toLowerCase().indexOf(lq) !== -1 || String(m.fromName || '').toLowerCase().indexOf(lq) !== -1;
      }).slice(-100).reverse();
      rtState.d1SearchLoading = false;
      rtState.d1SearchResults = localHits;
      if (Solari.UI) Solari.UI.renderAll();
      return Promise.resolve({ ok: true, offline: true, results: localHits });
    }
    var path = '/api/chat/search?q=' + encodeURIComponent(cleanQ) + (channel && channel !== 'ALL' ? ('&channel=' + encodeURIComponent(channel)) : '');
    return apiFetch(path, 'GET').then(function (res) {
      rtState.d1SearchLoading = false;
      rtState.d1SearchResults = (res && Array.isArray(res.results)) ? res.results : [];
      if (Solari.UI) Solari.UI.renderAll();
      return res;
    });
  }

  function clearD1Search() {
    rtState.d1SearchQuery = '';
    rtState.d1SearchResults = null;
    rtState.d1SearchLoading = false;
  }

  Solari.ChatRealtime = {
    connect: connect,
    disconnect: disconnect,
    isRealtimeAllowed: isRealtimeAllowed,
    getApiBase: getApiBase,
    isConnected: function () { return rtState.status === 'connected'; },
    getStatus: function () { return rtState.status; },
    isOnlineUser: function (empId) { return Boolean(rtState.onlineUserIds[empId]); },
    getOnlineCount: function () { return Object.keys(rtState.onlineUserIds).length; },
    getTypingNames: getTypingNames,
    refreshTypingDom: refreshTypingDom,
    sendTyping: sendTyping,
    pushMessage: pushMessage,
    mutateMessage: mutateMessage,
    deleteMessageRemote: deleteMessageRemote,
    markReadRemote: markReadRemote,
    loadOlderMessages: loadOlderMessages,
    searchHistory: searchHistory,
    clearD1Search: clearD1Search,
    getSearchState: function () {
      return {
        query: rtState.d1SearchQuery,
        results: rtState.d1SearchResults,
        loading: rtState.d1SearchLoading
      };
    },
    isLoadingOlder: function (ch) { return Boolean(rtState.loadingOlderByChannel[ch]); },
    hasMoreOlder: function (ch) {
      return rtState.hasMoreOlderByChannel[ch] !== false;
    },
    handleSimulatedEvent: handleIncomingFrame
  };
})(window);
