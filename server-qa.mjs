import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

const SLACK_EMOJI_MAP = {
  '+1': '👍',
  thumbsup: '👍',
  '-1': '👎',
  thumbsdown: '👎',
  tada: '🎉',
  heart: '❤️',
  fire: '🔥',
  rocket: '🚀',
  eyes: '👀',
  white_check_mark: '✅',
  heavy_check_mark: '✔️',
  raised_hands: '🙌',
  clap: '👏',
  joy: '😂',
  smile: '😄',
  slightly_smiling_face: '🙂',
  bulb: '💡',
  coffee: '☕',
  warning: '⚠️',
  sparkles: '✨',
  memo: '📝',
  pushpin: '📌',
  wave: '👋',
  100: '💯',
  pray: '🙏',
  thinking_face: '🤔',
  mega: '📣',
  calendar: '📅',
  shield: '🛡️',
};

function mapEmoji(name) {
  const clean = String(name || '').replace(/::skin-tone-\d+/, '').replace(/^:|:$/g, '').toLowerCase();
  return SLACK_EMOJI_MAP[clean] || `:${clean}:`;
}

function formatSlackText(raw, userMap, channelMap) {
  let txt = String(raw || '');
  txt = txt.replace(/<@([A-Z0-9]+)(?:\|([^>]+))?>/g, (_, uid, label) => {
    const u = userMap.get(uid);
    return '@' + (label || (u && (u.realName || u.displayName || u.name)) || uid);
  });
  txt = txt.replace(/<#([A-Z0-9]+)(?:\|([^>]+))?>/g, (_, cid, label) => {
    const c = channelMap.get(cid);
    return '#' + (label || (c && c.name) || cid);
  });
  txt = txt.replace(/<!(channel|here|everyone)>/g, '@$1');
  txt = txt.replace(/<(https?:\/\/[^|>]+)\|([^>]+)>/g, '$2 ($1)');
  txt = txt.replace(/<(https?:\/\/[^>]+)>/g, '$1');
  txt = txt.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return txt.trim();
}

async function slackApi(token, method, params = {}) {
  const url = new URL(`https://slack.com/api/${method}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }
  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
  });
  if (res.status === 429) {
    const retrySec = Math.min(3, Number(res.headers.get('Retry-After') || 1));
    await new Promise((r) => setTimeout(r, retrySec * 1000));
    return slackApi(token, method, params);
  }
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!data.ok) {
    const err = new Error(`Slack API (${method}): ${data.error || 'unknown_error'}`);
    err.slackError = data.error || 'unknown_error';
    throw err;
  }
  return data;
}

async function fetchSlackUsers(token) {
  const users = [];
  let cursor = '';
  for (let page = 0; page < 5; page++) {
    const res = await slackApi(token, 'users.list', { limit: 200, cursor });
    for (const m of res.members || []) {
      if (!m || m.deleted || m.id === 'USLACKBOT') continue;
      const prof = m.profile || {};
      const realName = m.real_name || prof.real_name || m.name || 'Slack User';
      const parts = realName.trim().split(/\s+/);
      users.push({
        id: m.id,
        name: m.name || '',
        realName,
        firstName: prof.first_name || parts[0] || realName,
        lastName: prof.last_name || parts.slice(1).join(' ') || '',
        displayName: prof.display_name || realName,
        email: prof.email || '',
        title: prof.title || '',
        phone: prof.phone || '',
        tz: m.tz || '',
        isAdmin: Boolean(m.is_admin || m.is_owner),
        isBot: Boolean(m.is_bot),
      });
    }
    cursor = (res.response_metadata && res.response_metadata.next_cursor) || '';
    if (!cursor) break;
  }
  return users;
}

async function fetchSlackChannels(token, userMap) {
  const typeCandidates = ['public_channel,private_channel,im', 'public_channel,private_channel', 'public_channel'];
  let rawChannels = [];
  let lastErr = null;

  for (const types of typeCandidates) {
    try {
      rawChannels = [];
      let cursor = '';
      for (let page = 0; page < 5; page++) {
        const res = await slackApi(token, 'conversations.list', {
          types,
          exclude_archived: true,
          limit: 200,
          cursor,
        });
        rawChannels.push(...(res.channels || []));
        cursor = (res.response_metadata && res.response_metadata.next_cursor) || '';
        if (!cursor) break;
      }
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      if (err.slackError !== 'missing_scope') throw err;
    }
  }
  if (lastErr) throw lastErr;

  return rawChannels.map((c) => {
    const isDm = Boolean(c.is_im);
    const peer = isDm && c.user ? userMap.get(c.user) : null;
    return {
      id: c.id,
      name: isDm ? (peer ? peer.realName : `DM ${c.user || c.id}`) : (c.name || c.id),
      isPrivate: Boolean(c.is_private || c.is_group),
      isDm,
      dmPeerSlackId: isDm ? (c.user || '') : '',
      numMembers: c.num_members || 0,
      topic: (c.topic && c.topic.value) || '',
      purpose: (c.purpose && c.purpose.value) || '',
    };
  });
}

async function handleSlackTest(body) {
  const token = String((body && body.token) || '').trim();
  if (!token) throw new Error('Slack OAuth token is required.');
  const auth = await slackApi(token, 'auth.test');
  const users = await fetchSlackUsers(token).catch(() => []);
  const userMap = new Map(users.map((u) => [u.id, u]));
  const channels = await fetchSlackChannels(token, userMap);
  return {
    ok: true,
    workspace: {
      id: auth.team_id || '',
      name: auth.team || 'Slack Workspace',
      url: auth.url || '',
      botUser: auth.user || '',
    },
    users,
    channels,
  };
}

async function handleSlackImport(body) {
  const token = String((body && body.token) || '').trim();
  const channelIds = Array.isArray(body && body.channelIds) ? body.channelIds.filter(Boolean) : [];
  const limitPerChannel = Math.min(500, Math.max(10, Number(body && body.limitPerChannel) || 100));
  const includeThreads = body.includeThreads !== false;
  const includePins = body.includePins !== false;
  const oldestTs = String((body && body.oldestTs) || '').trim();

  if (!token) throw new Error('Slack OAuth token is required.');
  if (!channelIds.length) throw new Error('Select at least one channel to import.');

  const auth = await slackApi(token, 'auth.test');
  const users = await fetchSlackUsers(token).catch(() => []);
  const userMap = new Map(users.map((u) => [u.id, u]));
  const allChannels = await fetchSlackChannels(token, userMap);
  const channelMap = new Map(allChannels.map((c) => [c.id, c]));

  const selectedChannels = channelIds
    .map((id) => channelMap.get(id))
    .filter(Boolean);

  const importedMessages = [];
  const warnings = [];

  for (const ch of selectedChannels) {
    if (!ch.isDm) {
      try {
        const memRes = await slackApi(token, 'conversations.members', { channel: ch.id, limit: 200 });
        ch.memberSlackIds = Array.isArray(memRes.members) ? memRes.members : [];
      } catch {
        ch.memberSlackIds = [];
      }
    }
    const pinnedTsSet = new Set();
    if (includePins) {
      try {
        const pinsRes = await slackApi(token, 'pins.list', { channel: ch.id });
        for (const item of pinsRes.items || []) {
          if (item && item.message && item.message.ts) {
            pinnedTsSet.add(item.message.ts);
          }
        }
      } catch {
        // pins:read is optional
      }
    }

    const rawMsgs = [];
    let cursor = '';
    while (rawMsgs.length < limitPerChannel) {
      try {
        const batchSize = Math.min(200, limitPerChannel - rawMsgs.length);
        const hist = await slackApi(token, 'conversations.history', {
          channel: ch.id,
          limit: batchSize,
          oldest: oldestTs || undefined,
          cursor,
        });
        rawMsgs.push(...(hist.messages || []));
        cursor = (hist.response_metadata && hist.response_metadata.next_cursor) || '';
        if (!cursor || !hist.has_more) break;
      } catch (err) {
        warnings.push(`#${ch.name}: ${err.message}`);
        break;
      }
    }

    const threadParents = [];
    for (const m of rawMsgs) {
      if (!m || !m.ts) continue;
      if (m.subtype && !['file_share', 'me_message', 'thread_broadcast'].includes(m.subtype)) continue;
      const text = formatSlackText(m.text || '', userMap, channelMap);
      if (!text) continue;

      const reactions = Array.isArray(m.reactions)
        ? m.reactions.map((r) => ({
            emoji: mapEmoji(r.name),
            count: Number(r.count || (r.users && r.users.length) || 1),
            userIds: Array.isArray(r.users) ? r.users : [],
          }))
        : [];

      importedMessages.push({
        slackChannelId: ch.id,
        channel: ch.name,
        slackTs: m.ts,
        threadTs: m.thread_ts || '',
        slackUserId: m.user || m.bot_id || '',
        fromName: (m.user && userMap.get(m.user)?.realName) || m.username || 'Slack User',
        text,
        at: Math.round(Number(m.ts) * 1000) || Date.now(),
        isPinned: pinnedTsSet.has(m.ts),
        reactions,
      });

      if (includeThreads && Number(m.reply_count || 0) > 0 && threadParents.length < 40) {
        threadParents.push(m.ts);
      }
    }

    for (const parentTs of threadParents) {
      try {
        const repRes = await slackApi(token, 'conversations.replies', {
          channel: ch.id,
          ts: parentTs,
          limit: 100,
        });
        for (const r of repRes.messages || []) {
          if (!r || !r.ts || r.ts === parentTs) continue;
          const rText = formatSlackText(r.text || '', userMap, channelMap);
          if (!rText) continue;
          const rReactions = Array.isArray(r.reactions)
            ? r.reactions.map((rx) => ({
                emoji: mapEmoji(rx.name),
                count: Number(rx.count || (rx.users && rx.users.length) || 1),
                userIds: Array.isArray(rx.users) ? rx.users : [],
              }))
            : [];
          importedMessages.push({
            slackChannelId: ch.id,
            channel: ch.name,
            slackTs: r.ts,
            threadTs: parentTs,
            slackUserId: r.user || r.bot_id || '',
            fromName: (r.user && userMap.get(r.user)?.realName) || r.username || 'Slack User',
            text: rText,
            at: Math.round(Number(r.ts) * 1000) || Date.now(),
            isPinned: false,
            reactions: rReactions,
          });
        }
      } catch {
        // Skip thread fetch failures silently
      }
    }
  }

  return {
    ok: true,
    workspace: {
      id: auth.team_id || '',
      name: auth.team || 'Slack Workspace',
      url: auth.url || '',
    },
    users,
    channels: selectedChannels,
    messages: importedMessages,
    warnings,
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/health') {
    return sendJson(res, 200, { ok: true, service: 'solari-qa-local', slackProxy: true });
  }

  if (url.pathname === '/api/slack/test' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const data = await handleSlackTest(body);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || 'Slack API test failed' });
    }
  }

  if (url.pathname === '/api/slack/import' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const data = await handleSlackImport(body);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message || 'Slack API import failed' });
    }
  }

  // Static files
  let relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  if (!relPath || relPath === 'qa' || relPath === 'qa/') relPath = 'qa.html';
  const fullPath = path.resolve(__dirname, relPath);
  if (!fullPath.startsWith(__dirname) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Solari QA Local Server (with Slack API proxy) running at http://localhost:${PORT}/qa.html`);
});
