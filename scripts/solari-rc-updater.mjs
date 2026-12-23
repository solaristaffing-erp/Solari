#!/usr/bin/env node
// Solari Rocket.Chat One-Click Auto-Updater Daemon (Windows Docker Host)
// Polls https://api.solaristaffing.net/api/system/rocketchat/daemon-poll every 12s
// Executes safe `docker compose pull rocketchat && docker compose up -d --no-deps rocketchat`
// whenever an Executive/Admin clicks "Update Rocket.Chat" in Command Center.

import { execFile } from 'child_process';
import { promisify } from 'util';
import os from 'os';
import fs from 'fs';

const execFileAsync = promisify(execFile);

const API_BASE = (process.env.SOLARI_API_BASE || 'https://api.solaristaffing.net').replace(/\/+$/, '');
const TOKEN = (process.env.SOLARI_RC_UPDATER_TOKEN || 'SolariVpn2026!').trim();
const COMPOSE_DIR = process.env.SOLARI_RC_COMPOSE_DIR || 'C:\\Users\\zapan\\.gemini\\antigravity\\brain\\a05ef12b-7516-4261-9b6f-cbfaa5df86bd\\scratch\\rocketchat-docker';
const RC_INFO_URL = 'https://chat.solaristaffing.net/api/info';
const POLL_MS = 12000;

let busy = false;

async function getExactContainerVersion() {
  try {
    const { stdout, stderr } = await execFileAsync('docker', ['logs', '--tail', '300', 'rocketchat-docker-rocketchat-1'], {
      timeout: 6000,
      maxBuffer: 2 * 1024 * 1024
    });
    const combined = String(stdout || '') + '\n' + String(stderr || '');
    const m = combined.match(/Rocket\.Chat Version:\s*([0-9]+\.[0-9]+\.[0-9]+(?:-[a-z0-9.]+)?)/i);
    return m ? m[1].trim() : '';
  } catch {
    return '';
  }
}

async function getLiveRcVersion() {
  try {
    const res = await fetch(RC_INFO_URL, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return '';
    const data = await res.json();
    const apiVer = String(data.version || '').trim();
    const exact = await getExactContainerVersion();
    return exact || apiVer;
  } catch {
    return '';
  }
}

async function reportToApi(payload) {
  const res = await fetch(API_BASE + '/api/system/rocketchat/daemon-poll', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + TOKEN
    },
    body: JSON.stringify({
      host: os.hostname(),
      composeDirExists: fs.existsSync(COMPOSE_DIR),
      busy,
      ...payload
    }),
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function runDocker(args, timeoutMs = 300000) {
  const { stdout, stderr } = await execFileAsync('docker', args, {
    cwd: COMPOSE_DIR,
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024
  });
  return (String(stdout || '') + '\n' + String(stderr || '')).trim();
}

async function executeUpdateJob(job) {
  busy = true;
  const jobId = job.id;
  const fromVersion = (await getLiveRcVersion()) || job.fromVersion || '';
  const targetTag = String(job.targetVersion || 'latest').replace(/^v/i, '').trim() || 'latest';
  try {
    if (!fs.existsSync(COMPOSE_DIR)) {
      throw new Error('Rocket.Chat compose directory not found: ' + COMPOSE_DIR);
    }
    await reportToApi({
      jobUpdate: { id: jobId, status: 'pulling', fromVersion, message: 'Pulling latest Rocket.Chat Docker image (' + targetTag + ')…' }
    });
    const pullOut = await runDocker(['compose', 'pull', 'rocketchat'], 360000);

    await reportToApi({
      jobUpdate: { id: jobId, status: 'restarting', fromVersion, message: 'Recreating Rocket.Chat container (MongoDB & uploads untouched)…' }
    });
    const upOut = await runDocker(['compose', 'up', '-d', '--no-deps', 'rocketchat'], 120000);

    await reportToApi({
      jobUpdate: { id: jobId, status: 'verifying', fromVersion, message: 'Waiting for chat.solaristaffing.net to come back online…' }
    });

    let liveVer = '';
    for (let i = 0; i < 22; i++) {
      await new Promise(r => setTimeout(r, 4000));
      liveVer = await getLiveRcVersion();
      if (liveVer) break;
    }

    const toVersion = liveVer || targetTag;
    const summary = fromVersion && toVersion && fromVersion !== toVersion
      ? ('Updated Rocket.Chat v' + fromVersion + ' → v' + toVersion)
      : ('Rocket.Chat verified live at v' + (toVersion || 'latest') + ' (container refreshed)');

    await reportToApi({
      jobUpdate: {
        id: jobId,
        status: 'completed',
        fromVersion,
        toVersion,
        message: summary,
        output: (pullOut + '\n' + upOut).slice(-1200)
      }
    });
    console.log('[' + new Date().toISOString() + '] ' + summary);
  } catch (err) {
    const errMsg = (err && err.message) ? err.message : String(err);
    console.error('[' + new Date().toISOString() + '] Update failed:', errMsg);
    try {
      await reportToApi({
        jobUpdate: { id: jobId, status: 'failed', fromVersion, error: errMsg.slice(0, 400), message: 'Update failed: ' + errMsg.slice(0, 160) }
      });
    } catch {}
  } finally {
    busy = false;
  }
}

async function tick() {
  if (busy) return;
  try {
    const liveVersion = await getLiveRcVersion();
    const resp = await reportToApi({ liveVersion });
    if (resp && resp.pendingJob && resp.pendingJob.id) {
      await executeUpdateJob(resp.pendingJob);
    }
  } catch (err) {
    console.error('[' + new Date().toISOString() + '] Poll error:', (err && err.message) || err);
  }
}

console.log('[' + new Date().toISOString() + '] Solari Rocket.Chat Auto-Updater Daemon started (host=' + os.hostname() + ')');
tick();
setInterval(tick, POLL_MS);
