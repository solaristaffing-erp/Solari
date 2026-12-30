#!/usr/bin/env node
// Solari Real Antigravity Bug-Fixing Bridge Daemon
// Polls https://erp.solaristaffing.net/api/antigravity/fix-jobs/pending
// Claims queued deep-code-fix jobs, applies verified source patches from Gemini diagnosis,
// runs `node --check`, commits & pushes a REAL commit to `origin main`, and ONLY marks
// completed with the verified new commit SHA (never fakes completion).

import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import os from 'os';

const execFileAsync = promisify(execFile);

const API_BASE = (process.env.SOLARI_ERP_URL || 'https://erp.solaristaffing.net').replace(/\/+$/, '');
const BRIDGE_TOKEN = String(process.env.SOLARI_BRIDGE_TOKEN || process.env.ANTIGRAVITY_BRIDGE_TOKEN || '').trim();
const REPO_DIR = process.env.SOLARI_REPO_DIR || process.cwd();
const HOST_NAME = os.hostname();
const POLL_MS = 15000;

if (!BRIDGE_TOKEN) {
  console.error('[Solari Fixer] Missing SOLARI_BRIDGE_TOKEN / ANTIGRAVITY_BRIDGE_TOKEN environment variable.');
  process.exit(1);
}

let busy = false;

async function bridgeFetch(urlPath, method = 'GET', body = null) {
  const res = await fetch(API_BASE + urlPath, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Solari-Bridge-Token': BRIDGE_TOKEN,
      'Authorization': 'Bearer ' + BRIDGE_TOKEN
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000)
  });
  const txt = await res.text();
  let data = null;
  try { data = txt ? JSON.parse(txt) : null; } catch (_) {}
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(data && data.error) || txt.slice(0, 160)}`);
  return data;
}

async function reportJob(jobId, payload) {
  return bridgeFetch('/api/antigravity/fix-jobs/status', 'POST', {
    jobId,
    host: HOST_NAME,
    ...payload
  });
}

async function runGit(args, timeoutMs = 45000) {
  const { stdout, stderr } = await execFileAsync('git', args, {
    cwd: REPO_DIR,
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024
  });
  return (String(stdout || '') + '\n' + String(stderr || '')).trim();
}

function isSafeRepoPath(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm || norm.includes('..') || norm.startsWith('.git/')) return '';
  if (!/^(js\/|scripts\/|styles\.css$|index\.html$|qa\.html$|sw\.js$|ai-onboarding)/.test(norm)) return '';
  return norm;
}

function bumpSwVersion(filePath) {
  const full = path.join(REPO_DIR, filePath);
  if (!fs.existsSync(full)) return false;
  const raw = fs.readFileSync(full, 'utf8');
  const next = raw.replace(/(CACHE_NAME\s*=\s*['"]solari-chat-pwa-v)(\d+)(['"])/, (_, p, n, q) => `${p}${Number(n) + 1}${q}`);
  if (next === raw) return false;
  fs.writeFileSync(full, next, 'utf8');
  return true;
}

async function processFixJob(job) {
  busy = true;
  const jobId = job.id;
  const diag = job.aiDiagnosis || null;
  console.log(`[${new Date().toISOString()}] Processing fix job ${jobId}: ${job.title}`);
  try {
    await reportJob(jobId, {
      status: 'running',
      appendLog: { phase: 'Bridge', status: 'running', message: `Claimed on ${HOST_NAME}. Inspecting repository & AI patch diagnosis…` }
    });

    const relFile = isSafeRepoPath(diag && diag.filePath);
    const targetSnippet = diag && typeof diag.targetSnippet === 'string' ? diag.targetSnippet : '';
    const replacementSnippet = diag && typeof diag.replacementSnippet === 'string' ? diag.replacementSnippet : '';

    if (!relFile || !targetSnippet || !replacementSnippet || targetSnippet === replacementSnippet) {
      await reportJob(jobId, {
        status: 'needs_real_fix',
        summary: 'No exact auto-applicable source patch available yet. Review the diagnostic console prompt and apply manually.',
        appendLog: { phase: 'Patch Check', status: 'warn', message: 'Missing safe filePath, targetSnippet, or replacementSnippet — refusing to fake completion.' }
      });
      return;
    }

    // Ensure clean main branch synchronized with origin/main
    await runGit(['fetch', 'origin', 'main']);
    const curBranch = (await runGit(['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    const statusOut = (await runGit(['status', '--porcelain', '--untracked-files=no'])).trim();
    if (statusOut) {
      await reportJob(jobId, {
        status: 'needs_real_fix',
        summary: 'Local bridge repo has uncommitted changes; skipped auto-patch to avoid overwriting work.',
        appendLog: { phase: 'Git Check', status: 'warn', message: 'Working tree dirty — refusing to auto-apply patch.' }
      });
      return;
    }
    if (curBranch !== 'main') await runGit(['checkout', 'main']);
    await runGit(['pull', '--ff-only', 'origin', 'main']);

    const fullPath = path.join(REPO_DIR, relFile);
    if (!fs.existsSync(fullPath)) {
      await reportJob(jobId, {
        status: 'needs_real_fix',
        summary: `Target file not found in repo: ${relFile}`,
        appendLog: { phase: 'Patch Check', status: 'error', message: `File missing: ${relFile}` }
      });
      return;
    }

    const rawBytes = fs.readFileSync(fullPath, 'utf8');
    const hasCrlf = rawBytes.includes('\r\n');
    const normContent = rawBytes.replace(/\r\n/g, '\n');
    const normTarget = targetSnippet.replace(/\r\n/g, '\n');
    const normRepl = replacementSnippet.replace(/\r\n/g, '\n');
    const firstIdx = normContent.indexOf(normTarget);

    if (firstIdx === -1) {
      await reportJob(jobId, {
        status: 'needs_real_fix',
        summary: `Proposed patch snippet did not match ${relFile}. Bug remains OPEN.`,
        appendLog: { phase: 'Patch Apply', status: 'warn', message: `targetSnippet not found in ${relFile}. No commit created.` }
      });
      return;
    }
    if (normContent.indexOf(normTarget, firstIdx + 1) !== -1) {
      await reportJob(jobId, {
        status: 'needs_real_fix',
        summary: `Proposed patch snippet matched multiple locations in ${relFile}. Bug remains OPEN for human/agent review.`,
        appendLog: { phase: 'Patch Apply', status: 'warn', message: `Ambiguous targetSnippet in ${relFile} (multiple hits). No commit created.` }
      });
      return;
    }

    let nextContent = normContent.slice(0, firstIdx) + normRepl + normContent.slice(firstIdx + normTarget.length);
    if (hasCrlf) nextContent = nextContent.replace(/\n/g, '\r\n');
    fs.writeFileSync(fullPath, nextContent, 'utf8');

    // Syntax check JS files
    if (/\.(m?js)$/.test(relFile)) {
      try {
        await execFileAsync(process.execPath, ['--check', fullPath], { timeout: 10000 });
      } catch (syntaxErr) {
        await runGit(['checkout', '--', relFile]).catch(() => {});
        await reportJob(jobId, {
          status: 'needs_real_fix',
          summary: `Patch failed node --check syntax verification and was reverted: ${syntaxErr.message.slice(0, 180)}`,
          appendLog: { phase: 'Syntax Check', status: 'error', message: `Reverted ${relFile}: ${syntaxErr.message.slice(0, 220)}` }
        });
        return;
      }
    }

    const bumpedSw = bumpSwVersion('sw.js');
    const filesToAdd = [relFile];
    if (bumpedSw) filesToAdd.push('sw.js');
    await runGit(['add', ...filesToAdd]);
    const shortMsg = `Fix(${relFile}): ${(diag.rootCause || job.title || 'Command Center auto-fix').replace(/\s+/g, ' ').slice(0, 72)}`;
    await runGit(['commit', '-m', shortMsg]);
    const newSha = (await runGit(['rev-parse', 'HEAD'])).trim();
    if (!newSha || (job.appSha && newSha.startsWith(String(job.appSha).slice(0, 7)))) {
      await reportJob(jobId, {
        status: 'needs_real_fix',
        summary: 'No new commit SHA generated after patch attempt.',
        appendLog: { phase: 'Git Push', status: 'error', message: 'HEAD did not advance; refusing to mark completed.' }
      });
      return;
    }

    await runGit(['push', 'origin', 'main']);
    await reportJob(jobId, {
      status: 'completed',
      fixedCommitSha: newSha,
      summary: `Applied verified code fix to ${relFile} and pushed commit ${newSha.slice(0, 7)} to main. Deploy Worker to roll live.`,
      appendLog: { phase: 'Git Push', status: 'ok', message: `Committed & pushed real fix ${newSha.slice(0, 7)} (${relFile}) to origin/main.` }
    });
    console.log(`[${new Date().toISOString()}] Successfully pushed real fix ${newSha.slice(0, 7)} for job ${jobId}`);
  } catch (err) {
    const msg = (err && err.message) || String(err);
    console.error(`[${new Date().toISOString()}] Fix job ${jobId} failed:`, msg);
    await reportJob(jobId, {
      status: 'needs_real_fix',
      summary: `Bridge error while applying patch: ${msg.slice(0, 240)}`,
      appendLog: { phase: 'Bridge Error', status: 'error', message: msg.slice(0, 260) }
    }).catch(() => {});
  } finally {
    busy = false;
  }
}

async function tick() {
  if (busy) return;
  try {
    const resp = await bridgeFetch('/api/antigravity/fix-jobs/pending', 'GET');
    const jobs = (resp && Array.isArray(resp.jobs)) ? resp.jobs : [];
    const nextJob = jobs.find((j) => j && (j.status === 'queued' || j.mode === 'deep-code-fix') && j.status !== 'completed' && j.status !== 'needs_real_fix');
    if (nextJob) await processFixJob(nextJob);
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Poll error:`, (err && err.message) || err);
  }
}

console.log(`[${new Date().toISOString()}] Solari Real Antigravity Fixer Bridge started (host=${HOST_NAME}, repo=${REPO_DIR})`);
tick();
setInterval(tick, POLL_MS);
